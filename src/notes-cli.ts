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
 *
 * The lessons file is the note's typed twin (plans/typed-role-notes.md): the durable lessons
 * a role keeps verbatim, in `<dirname(TUMWATER_NOTES_PATH)>/lessons/<basename>`. The path is
 * derived from the note's, never taken from an argument, so a run can only ever touch its own
 * store. `write` and `clear` touch only the note; `show` prints the lessons,
 * the usage line, the note's usage line, then the note.
 *
 * Exits 0 on success, 1 on a refusal (empty input, over-cap note or lesson, a lessons store
 * that is full or over its byte cap, an unknown lesson id, or a note/lessons file that cannot
 * be written or read, or no TUMWATER_NOTES_PATH), and 2 with usage for an unknown subcommand
 * (a known subcommand with bad arguments refuses with usage and exit 1). */

import fs from "node:fs";
import path from "node:path";
import { readTextIfExists } from "./files/files.js";
import { formatDate } from "./text/datetime.js";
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
  ROLE_LESSONS_MAX_BYTES,
  ROLE_LESSONS_MAX_COUNT,
  ROLE_NOTES_MAX_BYTES,
  type RoleLesson,
} from "./roles/role-notes-write.js";

/** The lessons file beside the note: `<dirname(note)>/lessons/<basename>`. Derived, never an
 * argument (plans/typed-role-notes.md "Commands"). */
function lessonsPath(notesPath: string): string {
  return path.join(path.dirname(notesPath), "lessons", path.basename(notesPath));
}

const USAGE = [
  "usage: tumwater-notes <write [--file <path>] | show | clear | lesson add | lesson replace <id> | lesson retire <id> | lesson list>",
  "  write replaces the note with stdin, clear empties it, show prints the lessons, the lessons usage line, the note's usage line, then the note (--file reads <path> instead of stdin)",
  "  lesson add | replace <id> | retire <id> | list manage the role's lessons file beside the note",
  "  the note and its lessons are the files TUMWATER_NOTES_PATH names (the lessons file sits in a lessons/ subdirectory)",
].join("\n");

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
    usage: `lessons store: ${usage.lessons} of ${ROLE_LESSONS_MAX_COUNT} lessons, ${usage.bytes} of ${ROLE_LESSONS_MAX_BYTES} bytes`,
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
  let text: string;
  try {
    text = readStdin("the lesson").trim();
  } catch (err) {
    return refuse(errorMessage(err));
  }
  if (text === "") return refuse("nothing to add — pipe one lesson, or `tumwater-notes lesson list` to see the stored ones");
  let newId: string;
  try {
    newId = addRoleLesson(lp, text, date);
  } catch (err) {
    return refuse(errorMessage(err));
  }
  process.stdout.write(`${newId}\n`);
  return 0;
}

/** `lesson replace <id>` [verbatim replace branch]: require exactly one id (arity 2, the
 * guard moves with its mode); then read stdin, refuse empty input, rewrite the lesson keeping
 * its id and today's date, print `<id> replaced`, exit 0. */
function lessonReplace(args: string[], lp: string, date: string): number {
  const id = args[2];
  if (id === undefined || args.length > 3) return refuse(USAGE);
  let text: string;
  try {
    text = readStdin("the lesson").trim();
  } catch (err) {
    return refuse(errorMessage(err));
  }
  if (text === "") return refuse("nothing to replace — pipe the lesson's full replacement text");
  try {
    replaceRoleLesson(lp, id, text, date);
  } catch (err) {
    return refuse(errorMessage(err));
  }
  process.stdout.write(`${id} replaced\n`);
  return 0;
}

/** `lesson retire <id>` [verbatim retire branch]: require exactly one id (arity 2, the guard
 * moves with its mode); then drop the lesson and print `<id> retired`, exit 0. */
function lessonRetire(args: string[], lp: string): number {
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
    process.stdout.write(`lessons store: ${usage.lessons} of ${ROLE_LESSONS_MAX_COUNT} lessons, ${usage.bytes} of ${ROLE_LESSONS_MAX_BYTES} bytes\n`);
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
  if (sub === "replace") return lessonReplace(args, lp, date);
  if (sub === "retire") return lessonRetire(args, lp);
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
    default:
      process.stderr.write(`${USAGE}\n`);
      return 2;
  }
}

process.exit(main());
