/**
 * The one write path for a role's notes, shared by every surface that touches it: the
 * `tumwater-notes` command (src/notes-cli.ts), `tumwater role --notes-file` /
 * `--clear-notes` (cli-role-command.ts), the dashboard drawer (gui-operator-commands.ts)
 * and the notes editors. Kept backend-neutral —
 * no pi, claude or opencode types — so every surface quotes the SAME 4 KB cap, the SAME
 * validation, and the SAME validate-then-atomic-write execution, and cannot drift on what
 * a valid note is or what a rejected write does.
 */

import fs from "node:fs";
import path from "node:path";
import { readTextIfExists, writeTextAtomic } from "../files/files.js";
import { withStateLock } from "../concurrency/lock.js";
import { errCode } from "../errno.js";
import { errorMessage, gotSuffix } from "../text/text.js";
import { didYouMean, suggestClosest } from "../text/suggest.js";
import { INSTANCE_ID_SOURCE } from "./runner-ids.js";

/** The cap on a role's note, in UTF-8 bytes. Small enough to cost little on every turn, large
 * enough for the codebase facts a role wants to keep. */
export const ROLE_NOTES_MAX_BYTES = 4096;

/** Validate note text against the byte cap. Returns null when the text is acceptable, or an
 * error naming the byte count and the fix — the same "shorten it to at most" wording
 * text/text.ts's tooLongMessage gives every other bounded text, so the model that overran
 * learns what to do, not just what went wrong. Pure, so the boundary is testable without pi. */
export function validateRoleNote(text: string): string | null {
  const bytes = Buffer.byteLength(text, "utf8");
  if (bytes > ROLE_NOTES_MAX_BYTES) {
    return `note is ${bytes} bytes — shorten it to at most ${ROLE_NOTES_MAX_BYTES} bytes`;
  }
  return null;
}

/** Replace the note file at `notesPath` with `text` through src/files/files.ts's
 * writeTextAtomic — the one home of the parent-dir creation, tmp+rename, and
 * no-remnant-on-failure contract, so a role's notes cannot litter `.tumwater/state/notes/`
 * with a temp file that nothing prunes. Callers validate first; this does not. */
export function writeRoleNote(notesPath: string, text: string): void {
  writeTextAtomic(notesPath, text);
}

/** Validate and write one note's text, returning the success message surfaces show. `text` is
 * `unknown` because a caller may hand it a malformed value (a malformed heredoc, a stray
 * argument) without having enforced the string contract: coercing a malformed `text` to ""
 * would clear the notes, the destructive reading of a typo the writer never sees, so a bad
 * value throws instead and the caller renders it as an error. Shared so every surface
 * rejects the same inputs with the same wording and the same no-write-on-failure behavior. */
export function saveRoleNote(notesPath: string, text: unknown): string {
  if (typeof text !== "string") {
    throw new Error(
      `a note must be a string, not ${typeof text}${gotSuffix(text)} — pass the full replacement note, or "" to clear it`,
    );
  }
  const error = validateRoleNote(text);
  if (error) throw new Error(error);
  writeRoleNote(notesPath, text);
  return text === "" ? "notes cleared" : `notes saved (${Buffer.byteLength(text, "utf8")} bytes)`;
}

/** The cap on one role's lessons store: at most this many lessons, each at most this many
 * UTF-8 bytes, for at most this many bytes in the whole file. A full store refuses `add` and
 * names the curation commands, so the cap forces curation instead of silently dropping
 * lessons (plans/typed-role-notes.md "Lessons file"). */
export const ROLE_LESSONS_MAX_COUNT = 12;

/** The cap on one lesson's text, in UTF-8 bytes — one short paragraph. */
export const ROLE_LESSON_MAX_BYTES = 300;

/** The cap on the whole lessons file, in UTF-8 bytes. */
export const ROLE_LESSONS_MAX_BYTES = 2048;

/** The first line of a lessons file: `<!-- next: L<n> -->` holds the next id so ids increase
 * and are never reused, even after a retire. */
const NEXT_ID_RE = /^<!-- next: L(\d+) -->$/;

/** One stored lesson: its id, its date, and its text. */
export interface RoleLesson {
  id: string;
  date: string;
  text: string;
}

/** How full one role's lessons store stands, as the run prompt reports it: `lessons` is the
 * lessons it holds and `bytes` is its file's size in UTF-8 bytes exactly as renderRoleLessons
 * writes it — each measured the way the write path compares it (`addRoleLesson`'s count check,
 * `writeRoleLessons`'s whole-file byte check), so the prompt's figures and a refusal's cannot
 * disagree. */
export interface RoleLessonUsage {
  lessons: number;
  bytes: number;
}

/** The usage of one lessons store, against the caps above: the lessons it holds and the rendered
 * file's UTF-8 byte length (the marker line included, since that is the text the whole-file cap
 * is checked against). A role that has never written a lesson holds none, so the count is 0. The
 * byte figure is a re-render, never a raw file read: `tumwater doctor`'s `role notes` row reports
 * the raw file's bytes (src/status/status-role-notes.ts), so a hand-edited store's two figures can
 * differ by the stray lines the next write normalizes away. */
export function roleLessonUsage(lessons: readonly RoleLesson[], nextId: number): RoleLessonUsage {
  return { lessons: lessons.length, bytes: Buffer.byteLength(renderRoleLessons(nextId, lessons), "utf8") };
}

/** The shared "N of <max-count> lessons, B of <max-bytes> bytes" figures clause every
 * lessons-store usage line renders, so the two cap constants and the wording cannot drift per
 * consumer. The whole-store refusals (this module's lessonsUsageLine), src/notes-cli.ts's
 * `show` usage field and `lesson list` line, and src/roles/role-render.ts's italic
 * `_Lessons store: …_` Lessons section each wrap it in their own prefix. The GUI dashboard's
 * drawer keeps its own browser-side copy in gui-client-drawer.ts's String.raw region — a
 * separate runtime that cannot import this module. */
export function lessonsUsagePhrase(usage: RoleLessonUsage): string {
  return (
    `${usage.lessons} of ${ROLE_LESSONS_MAX_COUNT} lessons, ` +
    `${usage.bytes} of ${ROLE_LESSONS_MAX_BYTES} bytes`
  );
}

/** Parse a lessons file's text into its id, its next-id counter, and its lessons in file
 * order. A missing file is the empty store. A malformed file — a next-id line that is not
 * the first line, a line that is neither the next-id marker nor a `- L<n> (date): text` lesson,
 * or an out-of-sequence or duplicate id — throws, so a hand-corrupted store is surfaced rather
 * than silently dropped or renumbered. Pure, so the parse is testable without a file. */
export function parseRoleLessons(text: string): { nextId: number; lessons: RoleLesson[] } {
  const lines = text.split("\n");
  // A trailing newline leaves one empty tail line; the file is otherwise expected to end with a
  // newline, so drop exactly one trailing empty line (never interior blanks, which a lesson
  // paragraph must not contain).
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  let nextId = 1;
  if (lines.length > 0) {
    const first = lines[0]!;
    const m = NEXT_ID_RE.exec(first);
    if (!m) {
      throw new Error(
        `lessons file must begin with a next-id marker like "<!-- next: L${nextId} -->" (got ${first.slice(0, 40)})`,
      );
    }
    nextId = Number(m[1]!);
    // A digit run past Number.MAX_SAFE_INTEGER coerces to a float the render round-trip
    // would rewrite as scientific notation (`L1e+21`) — unparseable by this same parser,
    // bricking the store on the next write. Refuse the corrupt marker instead.
    if (!Number.isSafeInteger(nextId)) {
      throw new Error(
        `the lessons file's next id is not a whole number this size can hold (got L${m[1]!.slice(0, 40)}) — fix or clear the marker line`,
      );
    }
  }
  const lessons: RoleLesson[] = [];
  let prev = 0;
  // File order: the next-id marker is line 0, then one lesson per line with strictly
  // increasing ids. Validating in file order surfaces a store whose ids descend or repeat, and
  // the lessons are kept in the order the file holds them (render re-emits that order).
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]!;
    const m = /^- L(\d+) \((\d{4}-\d{2}-\d{2})\): (.*)$/.exec(line);
    if (!m) {
      throw new Error(
        `a lessons line must be "- L<n> (YYYY-MM-DD): text" (got ${line.slice(0, 40)})`,
      );
    }
    const idNum = Number(m[1]!);
    if (!Number.isSafeInteger(idNum)) {
      throw new Error(
        `a lessons id is not a whole number this size can hold (got L${m[1]!.slice(0, 40)}) — fix or clear the lessons file`,
      );
    }
    if (idNum <= prev) {
      throw new Error(`a lessons id is reused or out of order (L${idNum} follows L${prev})`);
    }
    prev = idNum;
    lessons.push({ id: `L${idNum}`, date: m[2]!, text: m[3]! });
  }
  if (nextId <= prev) {
    throw new Error(`a lessons file's next id (L${nextId}) is not past its highest id (L${prev})`);
  }
  return { nextId, lessons };
}

/** One lesson's display line: `- L<n> (YYYY-MM-DD): <text>` — the one home of the shape every
 * surface renders a lesson in. parseRoleLessons reads back exactly this line, so the store
 * file (renderRoleLessons) and each display surface — the run prompt, the role view, and
 * `tumwater-notes lesson list`/`show`, whose listing adds the text's byte count — all share
 * this format and cannot drift on what a lesson looks like. */
export function roleLessonLine(l: RoleLesson): string {
  return `- ${l.id} (${l.date}): ${l.text}`;
}

/** The display-only listing form the notes commands and the role view share:
 * `roleLessonLine`'s canonical
 * line plus the lesson text's own UTF-8 byte count — the per-lesson cap's unit, not the
 * rendered line or the store total — so a role at the cap sees which lesson to retire.
 * The stored file and the other surfaces keep the canonical line. */
export function roleLessonListLine(l: RoleLesson): string {
  return `${roleLessonLine(l)} (${Buffer.byteLength(l.text, "utf8")} bytes)`;
}

/** A role's lessons as their display lines joined by newlines, one lesson per line — the
 * text the run prompt shows for the role's lessons (the role view and the notes command's
 * `lesson list`/`show` add each lesson's byte count). Empty for an empty store. The next-id
 * marker is internal bookkeeping, so it is dropped here (the file's renderRoleLessons is the
 * one surface that keeps it). */
export function roleLessonsText(lessons: RoleLesson[]): string {
  return lessons.map((l) => roleLessonLine(l)).join("\n");
}

/** Serialize a lessons store to its file text: the next-id marker, then one line per lesson
 * (roleLessonLine), each ending in a newline. The inverse of parseRoleLessons. */
export function renderRoleLessons(nextId: number, lessons: readonly RoleLesson[]): string {
  const lines = [`<!-- next: L${nextId} -->`];
  for (const l of lessons) lines.push(roleLessonLine(l));
  return lines.join("\n") + "\n";
}

/** Validate one lesson's text against the per-lesson bounds: it must be non-empty, a single
 * paragraph (no line break), and at most ROLE_LESSON_MAX_BYTES. Returns null when it is
 * acceptable, or an error naming the overage and the fix — the same "at most" wording
 * validateRoleNote uses, so the model that overran learns what to do. The whole-file 2 KB cap
 * is checked separately, against the rendered store, by writeRoleLessons, because it depends
 * on the other lessons, not on this one in isolation. */
export function validateRoleLesson(text: string): string | null {
  if (text.trim() === "") return `a lesson must not be empty — pass one lesson, or none`;
  if (text.includes("\n") || text.includes("\r")) {
    return `a lesson must be a single paragraph (no line break) — it contains a line break`;
  }
  const lessonBytes = Buffer.byteLength(text, "utf8");
  if (lessonBytes > ROLE_LESSON_MAX_BYTES) {
    return `a lesson is ${lessonBytes} bytes — shorten it to at most ${ROLE_LESSON_MAX_BYTES} bytes`;
  }
  return null;
}

/** One provenance entry a promoted lesson's tag names: the basename of the store file the
 * lesson was promoted from (a role id with its instance suffix, e.g. `feature-2`) and the
 * lesson's id in that store. Part 2's steward digest reads these tags to decide which store
 * copies its promotions on main license to retire (plans/tracked-lessons.md "The decision"). */
interface TeamLessonProvenance {
  store: string;
  id: string;
}

/** One lesson of the tracked LESSONS.md: the stored form — id, date, text, the text WITHOUT
 * the provenance tag — plus the tags its line ended with. The prompt render drops the tags;
 * the part 2 digest reads them. */
interface TeamLesson extends RoleLesson {
  provenance: TeamLessonProvenance[];
}

/** One base-role section of LESSONS.md: a `## <role>` heading and the lessons under it. The
 * all-roles lessons (the file's lessons before the first heading) are not a section — they ride
 * in TeamLessonsFile.allRoles, since every run reads them. */
interface TeamLessonSection {
  role: string;
  lessons: TeamLesson[];
}

/** A parsed LESSONS.md: the file-wide next-id marker, the all-roles lessons, and the base-role
 * sections in file order (plans/tracked-lessons.md "Shared design"). */
interface TeamLessonsFile {
  nextId: number;
  allRoles: TeamLesson[];
  sections: TeamLessonSection[];
}

/** A section heading's shape: `## <role id>`, the id in the custom-role shape (a lowercase
 * letter or digit, then at most 31 more of [a-z0-9_-]). The gate checks the id's shape and
 * that it is not an instance id — a section for a role the team does not run never rides into
 * a prompt, so the heading needs no membership check beyond that; an instance-shaped heading
 * (`## feature-2`) names no base role and could never be looked up, so it is refused rather
 * than blessed. */
const TEAM_SECTION_RE = /^## ([a-z0-9][a-z0-9_-]{0,31})$/;

/** The instance-id shape (runner-ids.ts's one source, built here from the source string as
 * gui-client-labels.ts does): `feature-2`, `bugfix-10`, … — an id the prompt reader's lookup
 * (`baseRoleOf(role)`, which folds exactly these to the base) never yields, so a section under
 * one could never ride into a prompt. */
const INSTANCE_ID_RE = new RegExp(INSTANCE_ID_SOURCE);

/** The optional provenance tag at a lesson's end: ` [from <store> L<n>, …]`, naming the store
 * file basenames and lesson ids a promotion came from. It does not count toward the per-lesson
 * byte cap or the rendered section's 2 KB, and the prompt render removes it. A trailing bracket
 * that does not match this grammar is lesson text, not a tag. */
const PROVENANCE_TAG_RE = / \[from ((?:[a-z0-9][a-z0-9_-]{0,31} L\d+)(?:, [a-z0-9][a-z0-9_-]{0,31} L\d+)*)\]$/;

/** Parse the tracked LESSONS.md's text into its next-id marker, its all-roles lessons, and its
 * base-role sections (plans/tracked-lessons.md "Shared design"). The shipped format — a file
 * with no headings — parses exactly as before: every lesson is an all-roles lesson. Headings
 * and provenance tags are LESSONS.md-only; the role store's own parser (parseRoleLessons) stays
 * as it is. A malformed file throws — a next-id marker that is not the first line, a heading
 * that is not `## <role id>`, a heading that is an instance id (`## feature-2` — instances
 * share their base's section, so no lookup ever yields one), a heading that appears twice, a
 * blank line anywhere but before a heading, a lesson line that is not the stored form, an id
 * reused across the file, an id out of order within its section, or a next-id marker not past
 * the file's highest id — so a hand-corrupted file is surfaced rather than silently dropped.
 * Pure, so the parse is testable without a file. */
export function parseTeamLessonsFile(text: string): TeamLessonsFile {
  const lines = text.split("\n");
  // One trailing newline leaves one empty tail line; drop exactly it (the role store's rule).
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  let nextId = 1;
  if (lines.length > 0) {
    const first = lines[0]!;
    const m = NEXT_ID_RE.exec(first);
    if (!m) {
      throw new Error(
        `LESSONS.md must begin with a next-id marker like "<!-- next: L${nextId} -->" (got ${first.slice(0, 40)})`,
      );
    }
    nextId = Number(m[1]!);
    // The same safe-integer guard the role store's parser gives its marker: a digit run the
    // render round-trip would rewrite as scientific notation bricks the file on the next write.
    if (!Number.isSafeInteger(nextId)) {
      throw new Error(
        `the lessons file's next id is not a whole number this size can hold (got L${m[1]!.slice(0, 40)}) — fix or clear the marker line`,
      );
    }
  }
  const allRoles: TeamLesson[] = [];
  const sections: TeamLessonSection[] = [];
  let current = allRoles;
  const seenRoles = new Set<string>();
  const seenIds = new Set<number>();
  let highest = 0;
  let prevInSection = 0;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (line === "") {
      // A blank line may precede a heading and nowhere else: it separates a section from the
      // lessons above it, and nothing else in the file may break a line.
      const next = lines[i + 1];
      if (next === undefined || !TEAM_SECTION_RE.test(next)) {
        throw new Error(
          `a blank line may precede a "## <role>" heading and nowhere else (one follows line ${i})`,
        );
      }
      continue;
    }
    if (line.startsWith("##")) {
      const m = TEAM_SECTION_RE.exec(line);
      if (!m) {
        throw new Error(
          `a section heading must be "## <role id>" — a lowercase letter or digit, then at most 31 more of [a-z0-9_-] (got ${line.slice(0, 40)})`,
        );
      }
      const role = m[1]!;
      if (INSTANCE_ID_RE.test(role)) {
        throw new Error(
          `a section heading must be a base role id — "## ${role}" is an instance id, and instances share their base's section (got ${line.slice(0, 40)})`,
        );
      }
      if (seenRoles.has(role)) {
        throw new Error(`the section heading "## ${role}" appears more than once — each heading appears at most once`);
      }
      seenRoles.add(role);
      const section: TeamLessonSection = { role, lessons: [] };
      sections.push(section);
      current = section.lessons;
      prevInSection = 0;
      continue;
    }
    const m = /^- L(\d+) \((\d{4}-\d{2}-\d{2})\): (.*)$/.exec(line);
    if (!m) {
      throw new Error(
        `a lessons line must be "- L<n> (YYYY-MM-DD): text" (got ${line.slice(0, 40)})`,
      );
    }
    const idNum = Number(m[1]!);
    if (!Number.isSafeInteger(idNum)) {
      throw new Error(
        `a lessons id is not a whole number this size can hold (got L${m[1]!.slice(0, 40)}) — fix or clear the lessons file`,
      );
    }
    if (seenIds.has(idNum)) {
      throw new Error(`a lessons id is reused across the file (L${idNum} appears in more than one section)`);
    }
    if (idNum <= prevInSection) {
      throw new Error(`a lessons id is reused or out of order (L${idNum} follows L${prevInSection})`);
    }
    seenIds.add(idNum);
    prevInSection = idNum;
    if (idNum > highest) highest = idNum;
    // The optional provenance tag at the line's end, split out: the stored text is the lesson's
    // own (the byte caps measure it) and the tags ride separately for part 2's digest.
    let lessonText = m[3]!;
    let provenance: TeamLessonProvenance[] = [];
    const tag = PROVENANCE_TAG_RE.exec(lessonText);
    if (tag) {
      provenance = tag[1]!.split(",").map((entry) => {
        const [store, id] = entry.trim().split(" ");
        return { store: store!, id: id! };
      });
      lessonText = lessonText.slice(0, tag.index);
    }
    current.push({ id: `L${idNum}`, date: m[2]!, text: lessonText, provenance });
  }
  if (nextId <= highest) {
    throw new Error(`a lessons file's next id (L${nextId}) is not past its highest id (L${highest})`);
  }
  return { nextId, allRoles, sections };
}

/** Render one tracked lesson's stored line: roleLessonLine plus the provenance tag re-attached
 * when the lesson carries tags — the inverse of the parse's tag split, so a sectioned file
 * round-trips. */
function renderTeamLessonLine(l: TeamLesson): string {
  const line = roleLessonLine(l);
  if (l.provenance.length === 0) return line;
  return `${line} [from ${l.provenance.map((p) => `${p.store} ${p.id}`).join(", ")}]`;
}

/** Serialize a parsed LESSONS.md back to its file text: the next-id marker, the all-roles
 * lessons, then each section under its `## <role>` heading preceded by a blank line, every line
 * ending in a newline. The inverse of parseTeamLessonsFile — the shape the part 2 steward
 * promotion writes. */
export function renderTeamLessonsFile(store: TeamLessonsFile): string {
  const lines = [`<!-- next: L${store.nextId} -->`];
  for (const l of store.allRoles) lines.push(renderTeamLessonLine(l));
  for (const section of store.sections) {
    lines.push("", `## ${section.role}`);
    for (const l of section.lessons) lines.push(renderTeamLessonLine(l));
  }
  return lines.join("\n") + "\n";
}

/** The rendered byte size of one section's lessons for the per-section cap: the lesson lines,
 * provenance tags excluded (a tag does not count toward the cap), joined one per line. The
 * heading and the file-wide marker are bookkeeping, not section content, so neither counts —
 * the file has no total cap, since a prompt reads at most two sections. */
function teamSectionRenderedBytes(lessons: readonly TeamLesson[]): number {
  if (lessons.length === 0) return 0;
  return Buffer.byteLength(lessons.map((l) => roleLessonLine(l)).join("\n") + "\n", "utf8");
}

/** Validate the tracked LESSONS.md's text — the shared store at the repo root — against the
 * sectioned format and the per-section caps (parseTeamLessonsFile, ROLE_LESSONS_MAX_COUNT,
 * ROLE_LESSON_MAX_BYTES, ROLE_LESSONS_MAX_BYTES), so the merge gate's refusal and the prompt
 * reader cannot drift on what a valid store is. `file` names the file in the message (LESSONS.md
 * for the tracked store). The caps apply per section, the all-roles lessons included: 12
 * lessons, 300 bytes per lesson (provenance tags excluded), 2 KB rendered per section. Returns
 * null when the text parses and every section stands under every cap, or the refusal naming the
 * section and the cap it broke — the gate refuses a LESSONS.md change on that refusal, so a
 * malformed or over-cap file never merges and never rides into a prompt. An empty text is the
 * empty store, not a refusal: the file may be missing, empty, or hold only the next-id marker. */
export function validateLessonsFile(file: string, text: string): string | null {
  let store: TeamLessonsFile;
  try {
    store = parseTeamLessonsFile(text);
  } catch (err) {
    return `${file} does not parse as a lessons store — ${errorMessage(err)} — fix it before it rides into a prompt`;
  }
  const sections: { label: string; lessons: TeamLesson[] }[] = [
    { label: "all-roles", lessons: store.allRoles },
    ...store.sections.map((s) => ({ label: s.role, lessons: s.lessons })),
  ];
  for (const { label, lessons } of sections) {
    if (lessons.length > ROLE_LESSONS_MAX_COUNT) {
      return `${file}'s ${label} section holds ${lessons.length} lessons — at most ${ROLE_LESSONS_MAX_COUNT} lessons; retire one first`;
    }
    for (const l of lessons) {
      if (l.text.trim() === "") return `${file}'s ${label} lesson ${l.id} is empty — drop it or give it text`;
      const bytes = Buffer.byteLength(l.text, "utf8");
      if (bytes > ROLE_LESSON_MAX_BYTES) {
        return `${file}'s ${label} lesson ${l.id} is ${bytes} bytes — at most ${ROLE_LESSON_MAX_BYTES} bytes per lesson; shorten it`;
      }
    }
    const bytes = teamSectionRenderedBytes(lessons);
    if (bytes > ROLE_LESSONS_MAX_BYTES) {
      return `${file}'s ${label} section is ${bytes} bytes — at most ${ROLE_LESSONS_MAX_BYTES} bytes; retire or replace a lesson first`;
    }
  }
  return null;
}

/** Remove every leading copy of a rendered lesson label — an optional `- ` followed by
 * `L<digits> (YYYY-MM-DD): ` — so a role that pipes back the line the prompt showed it (or an
 * earlier amendment that kept a label) stores text, not nested labels. Text that does not start
 * with that shape, and a label in the middle of the text, is left unchanged. Pure, so the
 * stripping is testable without a file; applied by addRoleLesson, replaceRoleLesson (before
 * validation, so the per-lesson byte cap measures the stripped text), and writeRoleLessons (so a
 * store with old labels heals on its next write of any kind). */
export function stripLessonLabel(text: string): string {
  const label = /^(?:- )?L\d{1,9} \(\d{4}-\d{2}-\d{2}\): /;
  let stripped = text;
  for (;;) {
    const m = label.exec(stripped);
    if (!m) break;
    stripped = stripped.slice(m[0].length);
  }
  return stripped === text ? text : stripped.trim();
}

/** The usage line the whole-store refusals append, worded exactly as `lesson list` prints it,
 * so the refusal and the listing cannot disagree on the wording. */
function lessonsUsageLine(lessons: readonly RoleLesson[], nextId: number): string {
  return `lessons store: ${lessonsUsagePhrase(roleLessonUsage(lessons, nextId))}`;
}

/** The whole-file byte bound as a refusal, naming the overage, the curation fix, and the
 * attempted store's usage. Enforced by writeRoleLessons against the rendered store — its
 * one home. */
function lessonsTooBig(bytes: number, usageLine: string): string {
  return `the lessons file is ${bytes} bytes — shorten it to at most ${ROLE_LESSONS_MAX_BYTES} ` +
    `bytes (retire or replace one first) — ${usageLine}`;
}

/** The one write path for a role's lessons store, shared by every surface that touches it:
 * the `tumwater-notes lesson` commands (src/notes-cli.ts) and, later, the operator surfaces
 * (plans/typed-role-notes.md part 3/3). It renders the store to its file text
 * (renderRoleLessons), enforces the whole-file byte cap against that text, and writes
 * atomically through src/files/files.ts's writeTextAtomic — the one home of the parent-dir
 * creation, tmp+rename, and no-remnant-on-failure contract — so the lessons dir cannot be
 * littered with a temp file nothing prunes. The whole-file cap is a property of the serialized
 * file, so this is its one home: the cap is checked here, before any write, and add and
 * replace do not re-check it. Callers validate the per-lesson text (validateRoleLesson); the
 * file-size bound is this writer's. */
export function writeRoleLessons(lessonsPath: string, nextId: number, lessons: RoleLesson[]): void {
  // Heal pasted labels on every write: strip each lesson's leading label copies before the
  // render and the whole-file byte check, so a store full of stale labels frees its bytes.
  // A lesson whose text would be empty after stripping keeps its text — a heal never deletes a
  // lesson.
  const healed = lessons.map((l) => {
    const stripped = stripLessonLabel(l.text);
    return stripped === "" ? l : { ...l, text: stripped };
  });
  const rendered = renderRoleLessons(nextId, healed);
  if (Buffer.byteLength(rendered, "utf8") > ROLE_LESSONS_MAX_BYTES) {
    throw new Error(lessonsTooBig(Buffer.byteLength(rendered, "utf8"), lessonsUsageLine(lessons, nextId)));
  }
  writeTextAtomic(lessonsPath, rendered);
}

/** Read and parse a lessons file, or the empty store when it is missing. An unreadable or
 * malformed file throws, so a corrupted store is surfaced rather than read as empty: clearing
 * it from a mistaken read would lose every lesson. A symlink at the path reads as the empty
 * store (its target is never followed, INV-G3): a checkout file a run's Bash tool can place —
 * the write guard allows in-checkout writes — is read into every later run's model prompt
 * (readPromptNotes) and listed by the run's own `tumwater-notes lesson list`, so a link to an
 * arbitrary host path would otherwise pull that host file's text into a model's prompt. The
 * lstat distinguishes a non-regular file (symlink/dir/gitlink/FIFO → empty store) from an
 * unreadable regular file (EACCES, which readTextIfExists rethrows, so a permission-denied
 * store is surfaced, not read as empty and cleared from a mistaken read). */
export function readRoleLessons(lessonsPath: string): { nextId: number; lessons: RoleLesson[] } {
  const st = lstatOrNull(lessonsPath);
  if (st !== null && !st.isFile()) return { nextId: 1, lessons: [] }; // not a regular file: never followed
  const text = readTextIfExists(lessonsPath);
  if (text === null) return { nextId: 1, lessons: [] };
  return parseRoleLessonsText(text);
}

/** lstat of the lessons file, or null when it does not exist. Any other error propagates — an
 * unreadable file must not read as an empty store. */
function lstatOrNull(p: string): fs.Stats | null {
  try {
    return fs.lstatSync(p);
  } catch (err) {
    if (errCode(err) === "ENOENT") return null;
    throw err;
  }
}

/** Parse a lessons file's text, or the empty store for an empty string — the text sibling of
 * readRoleLessons, for callers that already hold the bytes. A malformed text throws, like
 * readRoleLessons. */
export function parseRoleLessonsText(text: string): { nextId: number; lessons: RoleLesson[] } {
  if (text === "") return { nextId: 1, lessons: [] };
  return parseRoleLessons(text);
}

/** The per-store lock every lessons-store write takes (plans/shared-lessons.md "Shared
 * design"): `<lessons dir>/<basename>.lock`, beside the store it guards. A store now has two
 * writers — the role that owns it and the steward grooming it across roles — so every
 * read-modify-write, the role's own included, runs under this lock and the two cannot lose
 * each other's edit. withStateLock is src/concurrency/lock.ts's sync state-file mutex (the
 * literal-protocol twin of withLock) and creates the lock's parent first, so the first writer
 * needs no pre-created directory. The lock directory sits in the lessons/ subdirectory whose
 * `.md`-only walk (status-role-notes.ts) never mistakes it for a store. */
function lessonsLockPath(lessonsPath: string): string {
  return path.join(path.dirname(lessonsPath), `${path.basename(lessonsPath)}.lock`);
}

/** Add one lesson with the store's next id, validated against the count cap and the per-lesson
 * byte cap (validateRoleLesson). The whole-file byte cap is enforced by writeRoleLessons when
 * the store is written, so this method does not re-check it. The read-modify-write runs under
 * the store's per-store lock (lessonsLockPath). The file is rewritten atomically.
 * Returns the new lesson's id. Throws with the count, per-lesson, or whole-file wording on
 * refusal; the file is left untouched. */
export function addRoleLesson(lessonsPath: string, text: string, date: string): string {
  return withStateLock(lessonsLockPath(lessonsPath), () => {
    const { nextId, lessons } = readRoleLessons(lessonsPath);
    if (lessons.length >= ROLE_LESSONS_MAX_COUNT) {
      throw new Error(`lessons full (${lessons.length}/${ROLE_LESSONS_MAX_COUNT}): retire or replace one first — ${lessonsUsageLine(lessons, nextId)}`);
    }
    const stripped = stripLessonLabel(text);
    const error = validateRoleLesson(stripped);
    if (error) throw new Error(error);
    const id = `L${nextId}`;
    const after = [...lessons, { id, date, text: stripped }];
    writeRoleLessons(lessonsPath, nextId + 1, after);
    return id;
  });
}

/** A refusal check a cross-role edit runs against the lesson as stored at write time, inside
 * the store's lock: the caller's own pre-read can go stale — the owning role can amend the
 * lesson between that read and this write — so the guard protecting freshly learned lessons
 * (plans/shared-lessons.md "Shared design") must see the store at the moment of the write,
 * not at the caller's. Returns the refusal message, or null to let the edit stand. */
export type RoleLessonGuard = (lesson: RoleLesson) => string | null;

/** Replace one lesson's text, keeping its id and taking `date` as its new date. Refuses an
 * unknown id, and — when a guard is given — whatever the guard returns against the lesson as
 * stored at this moment, checked inside the lock so a stale pre-read cannot defeat it. The
 * read-modify-write runs under the store's per-store lock (lessonsLockPath). The file is
 * rewritten atomically. */
export function replaceRoleLesson(lessonsPath: string, id: string, text: string, date: string, guard?: RoleLessonGuard): void {
  withStateLock(lessonsLockPath(lessonsPath), () => {
    const { nextId, lessons } = readRoleLessons(lessonsPath);
    const i = lessons.findIndex((l) => l.id === id);
    if (i === -1) {
      throw new Error(`no lesson ${id} to replace — tumwater-notes lesson list shows the stored ids${didYouMean(suggestClosest(id, lessons.map((l) => l.id)))}`);
    }
    const refusal = guard?.(lessons[i]!);
    if (refusal !== null && refusal !== undefined) throw new Error(refusal);
    const stripped = stripLessonLabel(text);
    const error = validateRoleLesson(stripped);
    if (error) throw new Error(error);
    const next = [...lessons];
    next[i] = { id, date, text: stripped };
    writeRoleLessons(lessonsPath, nextId, next);
  });
}

/** Empty a role's lessons store: every lesson is dropped, but the next-id counter is kept so
 * a later add takes a fresh id, never a retired one (the same id-never-reused rule retire
 * keeps). A missing file is already empty: this is a no-op that still writes the empty store,
 * so the caller can rely on "the file exists and is empty" afterwards. The file is rewritten
 * atomically. */
export function clearRoleLessons(lessonsPath: string): void {
  withStateLock(lessonsLockPath(lessonsPath), () => {
    const { nextId } = readRoleLessons(lessonsPath);
    writeRoleLessons(lessonsPath, nextId, []);
  });
}

/** Retire one lesson, dropping it. Its id is never reused: the next-id counter is untouched,
 * so a later add takes a fresh id, not the retired one's. The read-modify-write runs under
 * the store's per-store lock (lessonsLockPath); a given guard runs inside that lock against
 * the lesson as stored at write time, the same re-check replaceRoleLesson gives. */
export function retireRoleLesson(lessonsPath: string, id: string, guard?: RoleLessonGuard): void {
  withStateLock(lessonsLockPath(lessonsPath), () => {
    const { nextId, lessons } = readRoleLessons(lessonsPath);
    const i = lessons.findIndex((l) => l.id === id);
    if (i === -1) {
      throw new Error(`no lesson ${id} to retire — tumwater-notes lesson list shows the stored ids${didYouMean(suggestClosest(id, lessons.map((l) => l.id)))}`);
    }
    const refusal = guard?.(lessons[i]!);
    if (refusal !== null && refusal !== undefined) throw new Error(refusal);
    writeRoleLessons(lessonsPath, nextId, lessons.filter((l) => l.id !== id));
  });
}
