#!/usr/bin/env node
/** The `tumwater-notes` command — the second bin entry (dist/src/notes-cli.js), the one
 * carrier for writing a role's note on every backend (plans/notes-command.md "The
 * `tumwater-notes` command"). A run finds it on its PATH (src/agent/notes-shim.ts) and hands
 * it only the note `TUMWATER_NOTES_PATH` names — the path comes from the environment tumwater
 * set, never from an argument. It replaces the three legacy carriers (the pi extension, and
 * the MCP server for Claude Code and OpenCode), validating and writing through the same
 * validateRoleNote / writeRoleNote as those, so the 4 KB cap and atomic write cannot drift.
 *
 * Subcommands:
 *   write            replace the note with stdin (refuses empty input)
 *   write --file <p> replace the note with the file at <p>
 *   show             print the lessons, the lessons usage line, the note's usage line, then the
 *                   note (nothing when there is none)
 *   clear            empty the note
 *   lesson add       read one lesson from stdin and store it, printing its id
 *   lesson replace <id>  replace a lesson's text from stdin (keeps the id, takes today)
 *   lesson retire <id>   drop it from the store
 *   lesson list      print the stored entries and a lessons-store usage line
 *   (nothing when there are none)
 *   lessons --all    the steward's team view: every store in the lessons/ directory, grouped by
 *                   store name, each under its usage line and its lesson lines
 *   lesson replace --role <store> <id>   the steward's cross-role replace: edit another role's
 *   lesson retire --role <store> <id>    store (plans/shared-lessons.md "Shared design")
 *
 * The lessons file is the note's typed twin (plans/typed-role-notes.md): the durable lessons
 * a role keeps verbatim, in `<dirname(TUMWATER_NOTES_PATH)>/lessons/<basename>`. The path is
 * derived from the note's, never taken from an argument, so a run can only ever touch its own
 * store — the steward's `--role` forms being the one exception, naming another store inside
 * that same lessons/ directory (plans/shared-lessons.md "Shared design"). `write` and `clear`
 * touch only the note; `show` prints the lessons,
 * the usage line, the note's usage line, then the note.
 *
 * Exits 0 on success, 1 on a refusal (empty input, over-cap note or lesson, a lessons store
 * that is full or over its byte cap, an unknown lesson id, or a note/lessons file that cannot
 * be written or read, or no TUMWATER_NOTES_PATH), and 2 with usage for an unknown subcommand
 * (a known subcommand with bad arguments refuses with usage and exit 1). */

import fs from "node:fs";
import path from "node:path";
import { readTextIfExists } from "./files/files.js";
import { formatDate, daysBetween, pad2 } from "./text/datetime.js";
import { errCode } from "./errno.js";
import { logEventBestEffort, TUMWATER_SOURCE } from "./events/events.js";
import { STATE_DIR } from "./paths.js";
import { errorMessage, stripTerminalControls } from "./text/text.js";
import {
  validateRoleNote,
  writeRoleNote,
  readRoleLessons,
  parseRoleLessonsText,
  addRoleLesson,
  replaceRoleLesson,
  retireRoleLesson,
  roleLessonListLine,
  roleLessonUsage,
  lessonsUsagePhrase,
  ROLE_NOTES_MAX_BYTES,
  type RoleLesson,
} from "./roles/role-notes-write.js";

/** The lessons file beside the note: `<dirname(note)>/lessons/<basename>`. Derived, never an
 * argument (plans/typed-role-notes.md "Commands"). */
function lessonsPath(notesPath: string): string {
  return path.join(path.dirname(notesPath), "lessons", path.basename(notesPath));
}

const USAGE = [
  "usage: tumwater-notes <write [--file <path>] | show | clear | lesson add | lesson replace <id> | lesson retire <id> | lesson list | lessons --all>",
  "  write replaces the note with stdin, clear empties it, show prints the lessons, the lessons usage line, the note's usage line, then the note (--file reads <path> instead of stdin)",
  "  lesson add | replace <id> | retire <id> | list manage the role's lessons file beside the note",
  "  lesson replace --role <store> <id> and lesson retire --role <store> <id> edit another role's store — the steward's alone; a lesson dated within the last 3 days is not groomed, and each edit logs a lesson_groomed event",
  "  lessons --all prints every store in the lessons/ directory, grouped by store name, each with its usage line — the steward's alone",
  "  the note and its lessons are the files TUMWATER_NOTES_PATH names (the lessons file sits in a lessons/ subdirectory)",
].join("\n");

/** The guard span of a cross-role lesson edit, in days (plans/shared-lessons.md "Shared
 * design"): a lesson dated within the last GROOM_GUARD_DAYS days is not retired or replaced by
 * another role, so the steward cannot undo what a role has just learned. */
const GROOM_GUARD_DAYS = 3;

/** The store the team view and the cross-role edits belong to: the basename of the caller's
 * notes file — the caller's identity, so no new environment variable (plans/shared-lessons.md
 * "Shared design"). */
const STEWARD_NOTES_BASENAME = "steward.md";

/** The refusal for a caller whose own notes file is not the steward's: reading every store and
 * editing another role's store belong to the steward alone. */
function stewardRule(notesPath: string): string | null {
  const store = path.basename(notesPath);
  if (store === STEWARD_NOTES_BASENAME) return null;
  return `only the steward reads every lessons store or edits another role's lessons — the caller's notes file is ${store}, not ${STEWARD_NOTES_BASENAME}`;
}

/** The project root a lesson_groomed event belongs to, or null when the notes path does not
 * sit at the shape roleNotesPath writes (`<root>/.tumwater/state/notes/<role>.md`). The event
 * log lives under the root and the notes path is the command's only handle on it, so the root
 * is derived from the path's own directory shape — never an argument, never a new variable. */
function eventsRoot(notesPath: string): string | null {
  const notesDir = path.dirname(notesPath);
  if (path.basename(notesDir) !== "notes") return null;
  const stateDir = path.dirname(notesDir);
  if (path.basename(stateDir) !== "state") return null;
  const teamDir = path.dirname(stateDir);
  if (path.basename(teamDir) !== STATE_DIR) return null;
  return path.dirname(teamDir);
}

/** Another role's lessons store: the same lessons/ sibling the caller's own store sits in,
 * under the `--role` name. */
function lessonsStorePath(notesPath: string, store: string): string {
  return path.join(path.dirname(notesPath), "lessons", `${store}.md`);
}

/** Why a `--role` store name cannot address a store: empty, a flag that went where the name
 * belongs, or a path — the name is a basename inside the lessons/ directory, never a route
 * out of it. */
function storeNameError(store: string): string | null {
  if (store === "") return "--role needs a store name (got an empty name) — a name like feature, not a path";
  if (store.startsWith("--")) {
    return `--role needs a store name (the next token ${JSON.stringify(store)} is a flag, not a value)`;
  }
  if (store.includes("/") || store.includes("\\")) {
    return `--role needs a store name (got ${JSON.stringify(store)}) — a name like feature, not a path`;
  }
  return null;
}

/** The 3-day guard of a cross-role edit (plans/shared-lessons.md "Shared design"): a lesson
 * dated within the last GROOM_GUARD_DAYS days is not retired or replaced by another role, so
 * the steward cannot undo what a role has just learned. The refusal names the lesson's date
 * and the day it becomes editable. Pure, so the boundary is testable without a clock. The
 * `--role` paths run it twice: here as a fail-fast refusal on their unlocked pre-read, and
 * again inside the store's lock at write time (RoleLessonGuard) — the owning role can amend
 * the lesson between the two reads, and the write must judge the lesson as stored, not as
 * the pre-read saw it. */
function groomGuard(lesson: RoleLesson, today: string): string | null {
  const ageDays = daysBetween(lesson.date, today);
  if (ageDays >= GROOM_GUARD_DAYS) return null;
  return (
    `${lesson.id} is dated ${lesson.date} — within the last ${GROOM_GUARD_DAYS} days, so the steward ` +
    `does not retire or replace it; it becomes editable ${dayKeyAfter(lesson.date, GROOM_GUARD_DAYS)}`
  );
}

/** The `YYYY-MM-DD` key `days` calendar days after a key — the day a guarded lesson becomes
 * editable. Whole days added on a UTC midnight make the month/year edges exact; formatDate
 * cannot render this instant (a UTC midnight is the previous local day west of UTC), so the
 * key is re-rendered from the UTC parts. */
function dayKeyAfter(key: string, days: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const t = new Date(Date.UTC(y!, m! - 1, d! + days));
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}`;
}

/** Log one `lesson_groomed` event for a cross-role edit (plans/shared-lessons.md "Shared
 * design"): store, id, action and by — the stores live in untracked state, so the event log is
 * the only record of the edit. Best-effort: an unwritable log warns on stderr instead of
 * failing an edit that already landed. A notes path outside `<root>/.tumwater/state/notes/`
 * has no log to name, and the warning says the edit stands without the event. */
function logGroomed(notesPath: string, store: string, id: string, action: "retired" | "replaced"): void {
  const root = eventsRoot(notesPath);
  if (root === null) {
    process.stderr.write(
      `could not log the lesson_groomed event: ${notesPath} is not a <root>/${STATE_DIR}/state/notes notes path — the edit stands, the event does not\n`,
    );
    return;
  }
  logEventBestEffort(root, {
    source: TUMWATER_SOURCE,
    type: "lesson_groomed",
    store,
    id,
    action,
    by: path.basename(notesPath, ".md"),
  });
}

/** Read the child's stdin to EOF as UTF-8. Throws a clean Error naming the read's role
 * when the fd cannot be read (a pipe error, an fd opened on a directory, a TTY with no
 * input), so the callers can refuse with one message instead of letting a raw ENOENT/
 * EISDIR/EAGAIN escape as a stack trace — the same rule the --file stdin branch applies
 * to its own read (cli/cli-prompt-file.ts). */
function readStdin(what: string): string {
  try {
    return fs.readFileSync(0, "utf8");
  } catch (err) {
    throw new Error(`cannot read ${what} from stdin: ${errorMessage(err)}`);
  }
}

/** Both replace forms (`lesson replace`, `lesson replace --role`) refuse empty input with the
 * same remedy wording — one home so the two cannot drift. */
const REPLACE_LESSON_REFUSAL = "nothing to replace — pipe the lesson's full replacement text";

/** The lesson-text stdin preamble the three lesson commands share: read the lesson from stdin
 * and trim it, refusing a read failure with the underlying error's message and empty input with
 * `emptyRefusal`, each command's own remedy wording. Returns the lesson's text, or the exit code
 * of the refusal the command returns. */
function readLessonInput(emptyRefusal: string): { text: string } | { code: number } {
  let text: string;
  try {
    text = readStdin("the lesson").trim();
  } catch (err) {
    return { code: refuse(errorMessage(err)) };
  }
  if (text === "") return { code: refuse(emptyRefusal) };
  return { text };
}

/** Read the note's current text; a missing note reads as empty (show prints no note usage line
 * and no note). Any other read failure (EACCES, EISDIR) throws, never mistaken for empty. */
function readNote(notesPath: string): string {
  return readTextIfExists(notesPath) ?? "";
}

/** Read the lessons' current text; a missing or empty store reads as the empty string (show
 * prints no lessons section). Any other read failure throws, like readNote. Returns the rendered
 * lesson lines (each naming its own text size) plus, when the store holds at least one lesson,
 * the lessons-store usage line — the same live count/bytes line `lesson list` prints. */
function readLessonsText(notesPath: string): { text: string; usage: string | null } {
  const text = readTextIfExists(lessonsPath(notesPath));
  if (text === null) return { text: "", usage: null };
  const store = parseRoleLessonsText(text);
  // The next-id marker is internal bookkeeping, not a lesson: render only the lesson lines,
  // each on its own line. An empty store renders nothing, so show prints no lessons section.
  if (store.lessons.length === 0) return { text: "", usage: null };
  const rendered = store.lessons.map(roleLessonListLine).join("\n") + "\n";
  const usage = roleLessonUsage(store.lessons, store.nextId);
  return {
    text: rendered,
    usage: `lessons store: ${lessonsUsagePhrase(usage)}`,
  };
}

/** Print a lessons store's text as the show's lessons section: each lesson's line verbatim
 * (each naming its own text size),
 * then the generated usage line, then a blank line separating the section from the note
 * that follows. The lessons are model-authored, so the text is stripped of terminal controls
 * at this display boundary, exactly as the note is, so a prompt-injected lesson cannot drive
 * the terminal. The usage line is generated text, not model-authored, so it is not stripped. */
function writeLessonsSection(text: string, usage: string | null): void {
  if (text === "") return;
  process.stdout.write(stripTerminalControls(text));
  if (usage !== null) process.stdout.write(`${usage}\n`);
  // The stored text already ends in a newline; add one blank line to separate the lessons
  // section from the note that follows.
  process.stdout.write("\n");
}

/** Refuse with `message` on stderr and exit 1 — the exit code for every expected refusal. */
function refuse(message: string): number {
  process.stderr.write(`${message}\n`);
  return 1;
}

/** Write a non-empty note and announce it; main() has already checked TUMWATER_NOTES_PATH
 * is set. Returns the exit code. */
function writeNote(notesPath: string, text: string): number {
  if (text === "") {
    return refuse("nothing to write — use `tumwater-notes clear` to empty the note");
  }
  const error = validateRoleNote(text);
  if (error) return refuse(error);
  try {
    writeRoleNote(notesPath, text);
  } catch (err) {
    return refuse(`could not save the note: ${errorMessage(err)}`);
  }
  process.stdout.write(`notes saved (${Buffer.byteLength(text, "utf8")} bytes)\n`);
  return 0;
}

function cmdWrite(args: string[], notesPath: string): number {
  const [, flag, flagArg] = args;
  if (flag === undefined) {
    let text: string;
    try {
      text = readStdin("the note");
    } catch (err) {
      return refuse(errorMessage(err));
    }
    return writeNote(notesPath, text);
  }
  if (flag === "--file") {
    if (flagArg === undefined || args.length > 3) return refuse(USAGE);
    // A flag-shaped path (`write --file --json`) is a flag that went where the path belongs,
    // not a file — refuse with the shared "is a flag" shape instead of a read failure about a
    // path nobody intended.
    if (flagArg.startsWith("--")) return refuse(`--file needs a path (the next token ${JSON.stringify(flagArg)} is a flag, not a value)`);
    let text: string;
    try {
      text = fs.readFileSync(flagArg, "utf8");
    } catch (err) {
      return refuse(`cannot read ${JSON.stringify(flagArg)}: ${errorMessage(err)}`);
    }
    return writeNote(notesPath, text);
  }
  return refuse(USAGE);
}

function cmdShow(flag: string | undefined, notesPath: string): number {
  if (flag !== undefined) return refuse(USAGE);
  let lessons: { text: string; usage: string | null };
  try {
    lessons = readLessonsText(notesPath);
  } catch (err) {
    return refuse(`could not read the lessons: ${errorMessage(err)}`);
  }
  let note: string;
  try {
    note = readNote(notesPath);
  } catch (err) {
    return refuse(`could not read the note: ${errorMessage(err)}`);
  }
  // The lessons are model-authored text, so strip terminal controls at this display
  // boundary — the same treatment say()/fail() give every untrusted
  // string, so a prompt-injected lesson with an ANSI escape (cursor move, title set,
  // OSC 52 clipboard write, carriage-return overwrite) cannot drive the operator's
  // terminal when they run `tumwater-notes show`.
  writeLessonsSection(lessons.text, lessons.usage);
  // The note's usage line: generated text, not model-authored, so it is not stripped;
  // measured on the raw note text, the same figure `write` announces and the role surfaces
  // show. A missing or empty note prints no usage line at all.
  if (note !== "") {
    process.stdout.write(`note: ${Buffer.byteLength(note, "utf8")} of ${ROLE_NOTES_MAX_BYTES} bytes\n\n`);
  }
  // The note is model-authored text, so strip terminal controls at this display
  // boundary — the same treatment as the lessons above.
  process.stdout.write(stripTerminalControls(note));
  return 0;
}

function cmdClear(flag: string | undefined, notesPath: string): number {
  if (flag !== undefined) return refuse(USAGE);
  try {
    writeRoleNote(notesPath, "");
  } catch (err) {
    return refuse(`could not clear the note: ${errorMessage(err)}`);
  }
  process.stdout.write("notes cleared\n");
  return 0;
}

/** `lesson add` [verbatim add branch]: an id refuses (arity 1 — the guard moves with its
 * mode); then read stdin, refuse empty input, write the lesson, and print the id the store
 * assigned, exit 0. `args` is the command's own (the helper reads its arity off it); the
 * lessons path and today's date are computed once in cmdLesson and passed in. */
function lessonAdd(args: string[], lp: string, date: string): number {
  const id = args[2];
  if (id !== undefined) return refuse(USAGE);
  const input = readLessonInput("nothing to add — pipe one lesson, or `tumwater-notes lesson list` to see the stored ones");
  if ("code" in input) return input.code;
  let newId: string;
  try {
    newId = addRoleLesson(lp, input.text, date);
  } catch (err) {
    return refuse(errorMessage(err));
  }
  process.stdout.write(`${newId}\n`);
  return 0;
}

/** `lesson replace <id>` [verbatim replace branch]: require exactly one id (arity 2, the
 * guard moves with its mode); then read stdin, refuse empty input, rewrite the lesson keeping
 * its id and today's date, print `<id> replaced`, exit 0. The `--role` form moves the edit to
 * another role's store under the steward rule and the 3-day guard (lessonReplaceRole). */
function lessonReplace(args: string[], lp: string, date: string, notesPath: string): number {
  if (args[2] === "--role") return lessonReplaceRole(args, notesPath, date);
  const id = args[2];
  if (id === undefined || args.length > 3) return refuse(USAGE);
  const input = readLessonInput(REPLACE_LESSON_REFUSAL);
  if ("code" in input) return input.code;
  try {
    replaceRoleLesson(lp, id, input.text, date);
  } catch (err) {
    return refuse(errorMessage(err));
  }
  process.stdout.write(`${id} replaced\n`);
  return 0;
}

/** `lesson replace --role <store> <id>` [the steward's cross-role replace]: the shared
 * preamble (groomTarget), the 3-day guard, then the replacement text from stdin — the same
 * validation and locked write the role's own replace runs through — and the lesson_groomed
 * event (plans/shared-lessons.md "Shared design"). */
function lessonReplaceRole(args: string[], notesPath: string, date: string): number {
  const groom = groomTarget(args, notesPath);
  if (groom === null) return 1;
  const guard = groomGuard(groom.lesson, date);
  if (guard !== null) return refuse(guard);
  const input = readLessonInput(REPLACE_LESSON_REFUSAL);
  if ("code" in input) return input.code;
  try {
    // The guard runs again inside the locked write: the role can amend the lesson while this
    // command waits on stdin, and the stale pre-read above must not carry that past the write.
    replaceRoleLesson(groom.target, groom.lesson.id, input.text, date, (lesson) => groomGuard(lesson, date));
  } catch (err) {
    return refuse(errorMessage(err));
  }
  logGroomed(notesPath, groom.store, groom.lesson.id, "replaced");
  process.stdout.write(`${groom.lesson.id} replaced\n`);
  return 0;
}

/** `lesson retire <id>` [verbatim retire branch]: require exactly one id (arity 2, the guard
 * moves with its mode); then drop the lesson and print `<id> retired`, exit 0. The `--role`
 * form moves the edit to another role's store under the steward rule and the 3-day guard
 * (lessonRetireRole). */
function lessonRetire(args: string[], lp: string, date: string, notesPath: string): number {
  if (args[2] === "--role") return lessonRetireRole(args, notesPath, date);
  const id = args[2];
  if (id === undefined || args.length > 3) return refuse(USAGE);
  try {
    retireRoleLesson(lp, id);
  } catch (err) {
    return refuse(errorMessage(err));
  }
  process.stdout.write(`${id} retired\n`);
  return 0;
}

/** `lesson retire --role <store> <id>` [the steward's cross-role retire]: the shared preamble
 * (groomTarget), the 3-day guard, then the locked drop the role's own retire runs through —
 * and the lesson_groomed event (plans/shared-lessons.md "Shared design"). */
function lessonRetireRole(args: string[], notesPath: string, date: string): number {
  const groom = groomTarget(args, notesPath);
  if (groom === null) return 1;
  const guard = groomGuard(groom.lesson, date);
  if (guard !== null) return refuse(guard);
  try {
    // The guard runs again inside the locked write, against the lesson as stored at that
    // moment — the pre-read above can go stale while the command waits on its own path.
    retireRoleLesson(groom.target, groom.lesson.id, (lesson) => groomGuard(lesson, date));
  } catch (err) {
    return refuse(errorMessage(err));
  }
  logGroomed(notesPath, groom.store, groom.lesson.id, "retired");
  process.stdout.write(`${groom.lesson.id} retired\n`);
  return 0;
}

/** One store a `--role` edit addresses: the store name, its file, and the lesson to groom. */
interface GroomTarget {
  store: string;
  target: string;
  lesson: RoleLesson;
}

/** The shared preamble of the two `--role` forms: arity, the steward rule, the store-name
 * check, the target store's read, and the lesson's existence. Refuses on the first failure
 * (returning null — the callers exit 1 with the refusal already on stderr); returns the groom
 * target when every guard passes. The 3-day guard and the write itself stay with the callers,
 * which differ in what they do with the lesson. */
function groomTarget(args: string[], notesPath: string): GroomTarget | null {
  const store = args[3];
  const id = args[4];
  if (store === undefined || id === undefined || args.length > 5) {
    refuse(USAGE);
    return null;
  }
  const rule = stewardRule(notesPath);
  if (rule !== null) {
    refuse(rule);
    return null;
  }
  const nameError = storeNameError(store);
  if (nameError !== null) {
    refuse(nameError);
    return null;
  }
  const target = lessonsStorePath(notesPath, store);
  let found: RoleLesson | undefined;
  try {
    found = readRoleLessons(target).lessons.find((l) => l.id === id);
  } catch (err) {
    refuse(`could not read the ${store} lessons: ${errorMessage(err)}`);
    return null;
  }
  if (found === undefined) {
    refuse(`no lesson ${id} in the ${store} store — tumwater-notes lessons --all shows the stored ids`);
    return null;
  }
  return { store, target, lesson: found };
}

/** `lessons --all` [the steward's team view]: every store in the notes directory's lessons/
 * subdirectory, in name order, each under its usage line (the same lessonsUsagePhrase figures
 * `lesson list` and the run prompt print) with its lesson lines — terminal controls stripped
 * at the display boundary, as `show` and `lesson list` strip them. A missing lessons/
 * directory reads as no stores recorded, printing nothing; a symlink or other non-regular file
 * at a `.md` name is not a store to list (readRoleLessons never follows it, INV-G3); a
 * malformed store refuses the whole view, like `lesson list` refuses its own read. */
function cmdLessonsAll(args: string[], notesPath: string): number {
  if (args.length !== 2 || args[1] !== "--all") return refuse(USAGE);
  const rule = stewardRule(notesPath);
  if (rule !== null) return refuse(rule);
  const dir = path.join(path.dirname(notesPath), "lessons");
  let names: string[];
  try {
    names = fs.readdirSync(dir).filter((name) => name.endsWith(".md")).sort();
  } catch (err) {
    // No lessons/ directory yet is no stores recorded, not a failure.
    if (errCode(err) === "ENOENT") return 0;
    return refuse(`could not read the lessons directory: ${errorMessage(err)}`);
  }
  for (const name of names) {
    const file = path.join(dir, name);
    let st: fs.Stats;
    try {
      st = fs.lstatSync(file);
    } catch {
      continue; // Raced away between the readdir and the stat.
    }
    if (!st.isFile()) continue;
    const store = name.slice(0, -".md".length);
    let read: { nextId: number; lessons: RoleLesson[] };
    try {
      read = readRoleLessons(file);
    } catch (err) {
      return refuse(`could not read the ${store} lessons: ${errorMessage(err)}`);
    }
    const usage = roleLessonUsage(read.lessons, read.nextId);
    process.stdout.write(`${store}: lessons store: ${lessonsUsagePhrase(usage)}\n`);
    for (const l of read.lessons) {
      process.stdout.write(stripTerminalControls(`${roleLessonListLine(l)}\n`));
    }
  }
  return 0;
}

/** `lesson list` [verbatim list branch]: an id refuses (arity 1, the guard moves with its
 * mode); then read the store and print each stored lesson line (terminal controls stripped at
 * the display boundary, the same as `show`), in file order, then — when the store holds at
 * least one lesson — one usage line built from roleLessonUsage so the figure matches the run
 * prompt's; each listed lesson also names its own text size; an empty store prints nothing;
 * exit 0. */
function lessonList(args: string[], lp: string): number {
  const id = args[2];
  if (id !== undefined) return refuse(USAGE);
  let store: { nextId: number; lessons: RoleLesson[] };
  try {
    store = readRoleLessons(lp);
  } catch (err) {
    return refuse(`could not read the lessons: ${errorMessage(err)}`);
  }
  for (const l of store.lessons) {
    process.stdout.write(stripTerminalControls(`${roleLessonListLine(l)}\n`));
  }
  if (store.lessons.length > 0) {
    const usage = roleLessonUsage(store.lessons, store.nextId);
    process.stdout.write(`lessons store: ${lessonsUsagePhrase(usage)}\n`);
  }
  return 0;
}

/** The `lesson` subcommands dispatch: `lesson <sub> <id?>`; `add` and `replace` read the
 * lesson's text from stdin. The lessons file and today's date are computed once and passed to
 * the mode helper each, which carries its own arity guard, IO, and print. */
function cmdLesson(args: string[], notesPath: string): number {
  const [, sub] = args;
  const lp = lessonsPath(notesPath);
  const date = formatDate(new Date());
  if (sub === "add") return lessonAdd(args, lp, date);
  if (sub === "replace") return lessonReplace(args, lp, date, notesPath);
  if (sub === "retire") return lessonRetire(args, lp, date, notesPath);
  if (sub === "list") return lessonList(args, lp);
  return refuse(USAGE);
}

function main(): number {
  const notesPath = process.env.TUMWATER_NOTES_PATH;
  if (!notesPath) {
    return refuse("this run keeps no notes");
  }

  const args = process.argv.slice(2);
  const [command, flag] = args;
  switch (command) {
    case "write":
      return cmdWrite(args, notesPath);
    case "show":
      return cmdShow(flag, notesPath);
    case "clear":
      return cmdClear(flag, notesPath);
    case "lesson":
      return cmdLesson(args, notesPath);
    case "lessons":
      return cmdLessonsAll(args, notesPath);
    default:
      process.stderr.write(`${USAGE}\n`);
      return 2;
  }
}

process.exit(main());
