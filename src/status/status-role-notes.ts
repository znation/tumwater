import fs from "node:fs";
import path from "node:path";
import { readRegularTextOrNull } from "../files/files.js";
import { cachedByStat, type StatKeyedValue } from "../files/stat-cache.js";
import { roleLessonsPath, roleNotesPath } from "../paths.js";
import { ROLE_LESSONS_MAX_BYTES, ROLE_LESSONS_MAX_COUNT, ROLE_NOTES_MAX_BYTES } from "../roles/role-notes-write.js";

/** One role's notes file that the run prompt would truncate on read: the role's id and the
 * file's length in UTF-16 *characters* (the unit truncateWithNote cuts on, so this can never
 * disagree with the doctor `role notes` row — see below). */
export interface RoleNoteOverCap {
  role: string;
  chars: number;
}

/** The per-file over-cap facts, keyed by absolute path. One stat per unchanged file per poll
 * (the same stat-keyed contract status-inbox.ts relies on for the inbox's prompt cache), so
 * the dashboards' once-a-second poll never re-reads an unchanged notes file. */
const noteLengthCache = new Map<string, StatKeyedValue<RoleNoteOverCap>>();

/** The notes directory's listing, keyed by the directory's own stat. A notes file appears,
 * vanishes, or is renamed only when a note is first written, cleared, or a role is added or
 * retired — asynchronous events the next poll's stat observes — so an unchanged directory
 * costs one stat per poll instead of re-readdir'ing it every second (the same stat-keyed
 * listing cache liveClaimRunnerIds keeps for the runner-state directory). A note's CONTENT
 * changing in place does not touch the directory's mtime/size (only the file's own stat),
 * so the entry set stays served while the per-file fact cache below still sees the new
 * bytes; the atomic tmp+rename write path bumps the dir mtime transiently, which invalidates
 * the listing like any add/remove — both correct and cheap. Bounded inside cachedByStat. */
const notesDirListingCache = new Map<string, StatKeyedValue<string[]>>();

/** The over-cap walk both arms of the doctor `role notes` row share: a directory's stat-keyed
 * listing → its `.md` entries → each one's stat-keyed fact (loaded through `loadFact` off a
 * regular-file read, so a symlink is never followed — INV-G3) → the over-cap ones, heaviest
 * first. The notes and lessons arms differ only in their fact shape, their cap, and the sort
 * key, so the readdir + try/catch + copy listing scaffold, the `.md` filter, the role-id
 * derivation (`<role>.md` → role), and the per-file stat-keyed fact cache live here. A file
 * whose text cannot be read loads null and is skipped, never counted. Returns null when the
 * directory is missing or unreadable — the notes arm keeps that null as its "nothing recorded
 * yet" reading, the lessons arm maps it to []. Never throws. */
function walkOverCapMdFiles<T extends object>(
  dir: string,
  listingCache: Map<string, StatKeyedValue<string[]>>,
  fileCache: Map<string, StatKeyedValue<T>>,
  loadFact: (role: string, file: string) => T | null,
  isOverCap: (fact: T) => boolean,
  heaviestFirst: (fact: T) => number,
): T[] | null {
  const names = cachedByStat(
    listingCache,
    dir,
    dir,
    () => {
      try {
        return fs.readdirSync(dir);
      } catch {
        // Missing or unreadable directory: the caller's "nothing recorded yet" reading.
        return null;
      }
    },
    (ns) => [...ns], // A copy: callers may treat the result as their own.
  );
  if (names === null) return null;
  const over: T[] = [];
  for (const name of names) {
    if (!name.endsWith(".md")) continue; // The lessons/ subdirectory is no role's file.
    const file = path.join(dir, name);
    const fact = cachedByStat(
      fileCache,
      file,
      file,
      () => loadFact(name.slice(0, -3), file),
      (f) => ({ ...f }), // A copy: callers may treat the result as their own.
    );
    if (fact !== null && isOverCap(fact)) over.push(fact);
  }
  over.sort((a, b) => heaviestFirst(b) - heaviestFirst(a));
  return over;
}

/** Every role whose notes file runs past the read bound, in descending-char order — the
 * single home of the role-notes over-cap walk, shared by the status snapshot's
 * `collectRoleNotesOverCap` and the doctor `role notes` row
 * (src/doctor/doctor-role-notes.ts's checkRoleNotes), so the alert and the doctor row cannot
 * disagree about which notes are over the bound. `readRoleNote` (src/run/run-prompt.ts) cuts
 * every notes file at ROLE_NOTES_MAX_BYTES *characters* on read, but every operator surface
 * reads the file whole — so a hand-edited or old-build note past the bound reaches that role's
 * run prompt as only its head plus a truncation marker while `tumwater status` looks green.
 * Returns null when the notes dir is missing or unreadable (the write path creates it on first
 * write), whose callers each map to their own "nothing recorded yet" reading. Never throws. */
export function readRoleNotesOverCap(root: string): RoleNoteOverCap[] | null {
  return walkOverCapMdFiles(
    path.dirname(roleNotesPath(root, "role")),
    notesDirListingCache,
    noteLengthCache,
    (role, file) => {
      const text = readRegularTextOrNull(file);
      return text === null ? null : { role, chars: text.length };
    },
    (fact) => fact.chars > ROLE_NOTES_MAX_BYTES,
    (fact) => fact.chars,
  );
}

/** The role-notes slice of a status snapshot as a plain array for the dashboard payloads:
 * every over-cap note in descending-char order, or [] when the notes dir is missing (the same
 * "nothing recorded yet" degrade the doctor's checkRoleNotes treats as a pass). */
export function collectRoleNotesOverCap(root: string): RoleNoteOverCap[] {
  return readRoleNotesOverCap(root) ?? [];
}

/** One role's lessons file that has grown past its store caps (roles/role-notes-write.ts): the
 * role's id, the file's UTF-8 byte length, and its lesson count. A hand-edited lessons file
 * that exceeds the 2 KB whole-file or 12-lesson cap is named so the doctor can tell the
 * operator the role's write path will now refuse to grow it (a missing lessons dir or file
 * simply means no lessons — nothing to report). */
export interface RoleLessonOverCap {
  role: string;
  bytes: number;
  lessons: number;
}

/** The lessons directory's listing, keyed by the directory's own stat — the same contract the
 * notes arm's listing cache keeps (see notesDirListingCache above): a fresh readdir only when a
 * lesson file was added, removed, or renamed, one stat per poll otherwise. A missing or
 * unreadable directory reads [] — the same "nothing recorded yet" the notes arm reads via
 * cachedByStat. Bounded inside cachedByStat. */
const lessonsDirListingCache = new Map<string, StatKeyedValue<string[]>>();

/** The per-file lesson facts, keyed by absolute path — the same stat-keyed contract the notes
 * arm's per-file fact cache keeps: one stat per unchanged file per poll, a re-read only when
 * the file changed. Every readable file is cached (not just over-cap ones), so a healthy store
 * still serves from one stat; the caps only gate which entries the caller keeps. */
const lessonsFileCache = new Map<string, StatKeyedValue<RoleLessonOverCap>>();
/** Every role whose lessons file has grown past the 12-lesson or 2 KB store caps, in
 * descending-byte order — the data source for the doctor `role notes` row's lessons arm
 * (src/doctor/doctor-role-notes.ts) and for the status snapshot's `collectRoleLessonsOverCap`,
 * so a hand-edited lessons store the write path will now refuse is surfaced on both surfaces
 * rather than left to silently stop learning. The walk reads each .md file through the same
 * stat-keyed cache the notes arm uses, so a steady-state poll costs one stat per file instead
 * of re-reading and re-scanning every lesson's bytes. A lessons dir that is missing or unreadable
 * reads [] (no lessons recorded yet); a file whose text cannot be read is skipped rather than
 * counted. Never throws, like every check's reads. */
export function readRoleLessonsOverCap(root: string): RoleLessonOverCap[] {
  return (
    walkOverCapMdFiles(
      path.dirname(roleLessonsPath(root, "role")),
      lessonsDirListingCache,
      lessonsFileCache,
      (role, file) => {
        const text = readRegularTextOrNull(file);
        if (text === null) return null;
        return {
          role,
          bytes: Buffer.byteLength(text, "utf8"),
          lessons: (text.match(/^- L\d+ \(/gm) || []).length,
        };
      },
      (fact) => fact.bytes > ROLE_LESSONS_MAX_BYTES || fact.lessons > ROLE_LESSONS_MAX_COUNT,
      (fact) => fact.bytes,
    ) ?? []
  );
}

/** The role-lessons slice of a status snapshot as a plain array for the dashboard payloads:
 * every over-cap lessons file in descending-byte order — the twin of collectRoleNotesOverCap
 * for the notes half of the same doctor `role notes` row. A missing or unreadable lessons dir
 * already reads [] in readRoleLessonsOverCap, so there is no null state to map here. */
export function collectRoleLessonsOverCap(root: string): RoleLessonOverCap[] {
  return readRoleLessonsOverCap(root);
}
