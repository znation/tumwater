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

/** The per-file lengths, keyed by absolute path. One stat per unchanged file per poll (the
 * same stat-keyed contract status-inbox.ts relies on for the inbox's prompt cache), so the
 * dashboards' once-a-second poll never re-reads an unchanged notes file. */
const noteLengthCache = new Map<string, StatKeyedValue<number>>();

/** The notes directory's listing, keyed by the directory's own stat. A notes file appears,
 * vanishes, or is renamed only when a note is first written, cleared, or a role is added or
 * retired — asynchronous events the next poll's stat observes — so an unchanged directory
 * costs one stat per poll instead of re-readdir'ing it every second (the same stat-keyed
 * listing cache liveClaimRunnerIds keeps for the runner-state directory). A note's CONTENT
 * changing in place does not touch the directory's mtime/size (only the file's own stat),
 * so the entry set stays served while the per-file length cache below still sees the new
 * bytes; the atomic tmp+rename write path bumps the dir mtime transiently, which invalidates
 * the listing like any add/remove — both correct and cheap. Bounded inside cachedByStat. */
const notesDirListingCache = new Map<string, StatKeyedValue<string[]>>();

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
  const notesDir = path.dirname(roleNotesPath(root, "role"));
  // The notes dir's listing from the stat-keyed cache: a fresh readdir only when a note file
  // was added, removed, or renamed (the same contract the queue and runner-state listings
  // keep), one stat otherwise. A missing or unreadable directory loads null — and, like every
  // cachedByStat caller, a dir that cannot be stat'd reads null too — so the "nothing recorded
  // yet" reading is preserved exactly (an existing EMPTY dir loads []).
  const entries = cachedByStat(
    notesDirListingCache,
    notesDir,
    notesDir,
    () => {
      try {
        return fs.readdirSync(notesDir);
      } catch {
        // Missing or unreadable notes dir: nothing recorded yet (the write path creates it).
        return null;
      }
    },
    (names) => [...names], // A copy: callers may treat the result as their own.
  );
  if (entries === null) return null;
  const over: RoleNoteOverCap[] = [];
  for (const name of entries) {
    if (!name.endsWith(".md")) continue;
    const file = path.join(notesDir, name);
    const chars = cachedByStat(
      noteLengthCache,
      file,
      file,
      () => {
        const text = readRegularTextOrNull(file);
        return text === null ? null : text.length;
      },
      (n) => n,
    );
    if (chars === null) continue;
    if (chars > ROLE_NOTES_MAX_BYTES) over.push({ role: name.slice(0, -3), chars });
  }
  over.sort((a, b) => b.chars - a.chars);
  return over;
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
 * cachedByStat (dirEntryNames' missing-is-empty policy). Bounded inside cachedByStat. */
const lessonsDirListingCache = new Map<string, StatKeyedValue<string[]>>();

/** The per-file lesson facts, keyed by absolute path — the same stat-keyed contract the notes
 * arm's per-file length cache keeps: one stat per unchanged file per poll, a re-read only when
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
  const lessonsDir = path.dirname(roleLessonsPath(root, "role"));
  // The listing from the stat-keyed cache: a fresh readdir only when a lessons file was
  // added, removed, or renamed (the atomic tmp+rename write path bumps the dir mtime, so an
  // in-place rewrite invalidates it like any add/remove — correct and cheap). A missing or
  // unreadable directory loads null, which the `?? []` maps to the same "nothing recorded yet"
  // reading the old dirEntryNames gave.
  const names = (
    cachedByStat(
      lessonsDirListingCache,
      lessonsDir,
      lessonsDir,
      () => {
        try {
          return fs.readdirSync(lessonsDir);
        } catch {
          return null;
        }
      },
      (ns) => [...ns], // A copy: callers may treat the result as their own.
    ) ?? []
  ).filter((name) => name.endsWith(".md"));
  const over: RoleLessonOverCap[] = [];
  for (const name of names) {
    const file = path.join(lessonsDir, name);
    const fact = cachedByStat(
      lessonsFileCache,
      file,
      file,
      () => {
        const text = readRegularTextOrNull(file);
        if (text === null) return null;
        return {
          role: name.slice(0, -3),
          bytes: Buffer.byteLength(text, "utf8"),
          lessons: (text.match(/^- L\d+ \(/gm) || []).length,
        };
      },
      (f) => ({ ...f }), // A copy: callers may treat the result as their own.
    );
    if (fact !== null && (fact.bytes > ROLE_LESSONS_MAX_BYTES || fact.lessons > ROLE_LESSONS_MAX_COUNT)) over.push(fact);
  }
  over.sort((a, b) => b.bytes - a.bytes);
  return over;
}

/** The role-lessons slice of a status snapshot as a plain array for the dashboard payloads:
 * every over-cap lessons file in descending-byte order — the twin of collectRoleNotesOverCap
 * for the notes half of the same doctor `role notes` row. A missing or unreadable lessons dir
 * already reads [] in readRoleLessonsOverCap, so there is no null state to map here. */
export function collectRoleLessonsOverCap(root: string): RoleLessonOverCap[] {
  return readRoleLessonsOverCap(root);
}
