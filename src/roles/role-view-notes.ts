/** The role view's notes/windows read — "what does this role carry in notes, when is it quiet,
 * and how large is its context window?": the note read with its save instant, the persisted
 * lessons, the quiet-hours windows the scheduler applies, and the resolved primary seam's
 * declared context window. Split out of role-view.ts so the collector stays a thin spread of
 * named helpers. */

import type { TumwaterConfig } from "../config/config-schema.js";
import type { RoleViewPayload } from "./role-view-types.js";
import { DIRECTOR_ROLE } from "./roles.js";
import { baseRoleOf } from "./runner-ids.js";
import { quietHoursStatus } from "../scheduling/quiet-hours.js";
import { seamContextWindowForRole } from "../pi/pi-models.js";
import { roleLessonsPath, roleNotesPath } from "../paths.js";
import { parseRoleLessonsText, roleLessonListLine, roleLessonUsage, type RoleLessonUsage } from "./role-notes-write.js";
import { readRegularTextOrNull, statOrNull } from "../files/files.js";

/** The role's note for the operator surface, read whole, and the instant it was last saved:
 * "what note does this role's inspection carry, and when was it last saved?" The note text is
 * read through readRegularTextOrNull (lstat-guarded: a symlink dropped at the notes path reads
 * as absent, so an outside file's text is never pulled in — INV-G3), then a missing, empty, or
 * whitespace-only file is "no note yet" (null) rather than an error. The same path is stat'd
 * once for the save instant (mtimeMs), null when there is no note. The director carries none. */
function roleNoteAndSavedAt(root: string, role: string): { note: string | null; noteSavedAt: number | null; noteBytes: number | null } {
  if (role === DIRECTOR_ROLE) return { note: null, noteSavedAt: null, noteBytes: null };
  const notesPath = roleNotesPath(root, role);
  const text = readRegularTextOrNull(notesPath);
  const note = text !== null && text.trim() !== "" ? text : null;
  const noteSavedAt = note !== null ? statOrNull(notesPath)?.mtimeMs ?? null : null;
  const noteBytes = note !== null ? Buffer.byteLength(note, "utf8") : null;
  return { note, noteSavedAt, noteBytes };
}

/** The role's persisted lessons, rendered whole for display — one sized line per lesson,
 * the same lines `tumwater-notes lesson list` prints, each ending with its text's own
 * UTF-8 byte count — "what lessons does the role carry, and does a corrupted store degrade
 * to null?" Read through readRegularTextOrNull
 * (lstat-guarded: a symlink dropped at the lessons path reads as absent, so an outside file's
 * text is never pulled into the operator surface — INV-G3). A missing or empty store is "no
 * lessons" (null); a corrupted file degrades to null rather than failing the inspection, the
 * same tolerance the note read gives a torn note. The director carries none. */
function roleLessons(root: string, role: string): { text: string; usage: RoleLessonUsage } | null {
  if (role === DIRECTOR_ROLE) return null;
  const lessonsText = readRegularTextOrNull(roleLessonsPath(root, role));
  try {
    const store = parseRoleLessonsText(lessonsText ?? "");
    if (store.lessons.length === 0) return null;
    return { text: store.lessons.map(roleLessonListLine).join("\n"), usage: roleLessonUsage(store.lessons, store.nextId) };
  } catch {
    return null;
  }
}

/** The quiet-hours windows the scheduler applies for this role (gates/gate-polls.ts): the role's
 * own (looked up by base role as the gate does) first, then the team-wide window, through the
 * same parser and predicate. The director is exempt from both gates and carries none. */
function roleQuietHours(
  cfg: TumwaterConfig,
  role: string,
  now: Date,
): NonNullable<RoleViewPayload["quietHours"]> {
  const quietHours: NonNullable<RoleViewPayload["quietHours"]> = [];
  if (role !== DIRECTOR_ROLE) {
    const own = quietHoursStatus(cfg.quietHoursPerRole?.[baseRoleOf(role)], now);
    if (own.window !== null) quietHours.push({ scope: "role", window: own.window, inWindow: own.inWindow });
    const team = quietHoursStatus(cfg.quietHours, now);
    if (team.window !== null) quietHours.push({ scope: "fleet", window: team.window, inWindow: team.inWindow }); // vocabulary-ok: persisted --json scope value
  }
  return quietHours;
}

/** The role view's note, lessons, quiet hours and context window in one read: the saved
 * note and its byte/timestamp, the lessons file text and usage, the same quiet windows
 * `roleQuietHours` renders, and the primary seam's declared context window. */
export function notesAndWindowsOf(
  root: string,
  cfg: TumwaterConfig,
  role: string,
  now: Date,
  modelsPath: string,
): {
  note: string | null;
  noteSavedAt: number | null;
  noteBytes: number | null;
  lessons: string | null;
  lessonsUsage: RoleLessonUsage | null;
  quietHours: NonNullable<RoleViewPayload["quietHours"]>;
  contextWindow: number | null;
} {
  const { note, noteSavedAt, noteBytes } = roleNoteAndSavedAt(root, role);
  const lessonsRead = roleLessons(root, role);
  const lessons = lessonsRead === null ? null : lessonsRead.text;
  const lessonsUsage = lessonsRead === null ? null : lessonsRead.usage;
  const quietHours = roleQuietHours(cfg, role, now);
  // The resolved primary seam's declared context window. A run currently on the model
  // fallback may use a different window, which is the fallback's own documented state.
  const contextWindow = seamContextWindowForRole(cfg, role, root, modelsPath);
  return { note, noteSavedAt, noteBytes, lessons, lessonsUsage, quietHours, contextWindow };
}
