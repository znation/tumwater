/** The tracked team LESSONS.md store: the shared file at the repo root that holds the team's
 * lessons — the all-roles lessons and each base role's `## <role>` section — parsed, rendered,
 * and validated here so the merge gate's refusal (src/review/protected-edits.ts) and the prompt
 * reader (src/run/run-prompt.ts) cannot drift on what a valid store is. Split from
 * role-notes-write.ts, which keeps the per-role lessons store and the role note; the two stores
 * share the stored line's shape (roleLessonLine) and the caps, not their parse or their files.
 * The per-role store's own parser (parseRoleLessons) stays in role-notes-write.ts as it is. */

import { errorMessage } from "../text/text.js";
import { INSTANCE_ID_SOURCE } from "./runner-ids.js";
import {
  NEXT_ID_RE,
  ROLE_LESSON_MAX_BYTES,
  ROLE_LESSONS_MAX_BYTES,
  ROLE_LESSONS_MAX_COUNT,
  roleLessonLine,
  type RoleLesson,
} from "./role-notes-write.js";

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
