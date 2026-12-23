import path from "node:path";
import { logEventBestEffort, warnEventBestEffort } from "../events/events.js";
import { highestStampName, lowestStampName, queueFileStamps, removeQueueFile } from "../files/file-queue.js";
import { readRegularTextIfExists, writeTextAtomic } from "../files/files.js";
import { roleInboxDir } from "../paths.js";
import { roleLabel } from "../roles/role-labels.js";
import { assertQueueFileName } from "./inbox-cancel.js";
import { promptIdFor, promptPreview, queuedFileAtPosition, queuedFiles } from "./inbox.js";
import { movePromptImages, movePromptImagesBack, stripVanishedImageReferences } from "./inbox-attachments.js";

/** The reorder half of the prompt queues: moving one queued prompt to the head of its role's
 * inbox (`tumwater prompt --top <n>` and, addressed by queue-file basename, the dashboard's
 * per-row Move to top) or to its back (`tumwater prompt --bottom <n>`). Mirrors inbox-cancel.ts
 * (the position-, list-, and file-addressed removal) and inbox-edit.ts (the in-place rewrite): the
 * store — enqueue, list, peek,
 * dequeue, and the shared queuedFileAtPosition resolution and race policy — stays in
 * inbox.ts, and this verb's rename-and-event pairing lives beside the only code that does it. */

/** Outcome of movePromptToTop: `topped` carries the moved prompt's one-line preview (via
 * promptPreview, like the enqueue/cancel/edit siblings), `gone` when the role dequeued it
 * between listing and rename (a concurrent pop is a normal race, not an error), or `moved`
 * when an `--expect-id` guard found a different prompt's id at the position — refuse-as-data:
 * the shell fails with the shared moved sentence and nothing is renamed. */
type TopOutcome = { status: "topped"; preview: string } | { status: "gone" } | { status: "moved"; promptId: string };

/** Outcome of movePromptToBottom: `bottomed` carries the moved prompt's preview, or `gone` when
 * the role dequeued it between listing and rename, the same race policy as TopOutcome — and the
 * same `moved` guard refusal. */
type BottomOutcome = { status: "bottomed"; preview: string } | { status: "gone" } | { status: "moved"; promptId: string };

/** Outcome of topQueuedFile: TopOutcome's `topped`/`gone`, or `already_first` when the named
 * file is already the queue head — a no-op, never a write, so the first row's absent button
 * is the common case and a race onto the head needs no reorder. */
type FileTopOutcome = TopOutcome | { status: "already_first" };

/** Outcome of bottomQueuedFile: BottomOutcome's `bottomed`/`gone`, or `already_last` when the
 * named file is already the queue's last entry — a no-op, never a write, the mirror of
 * FileTopOutcome's `already_first`. */
type FileBottomOutcome = BottomOutcome | { status: "already_last" };

/** The outcome of either file-addressed reorder — the union a caller answering both from names
 * instead of mirroring the two shapes (reader: src/gui/gui-prompt-commands.ts's respondPromptMove,
 * the shared reply builder behind /api/prompt-top and /api/prompt-bottom). */
export type FileMoveOutcome = FileTopOutcome | FileBottomOutcome;

/** The rename-and-event pairing behind every reorder, given a resolved queue file and the stem
 * it moves to: the file's text (and its `tumwater:not-before` marker, which rides in the text)
 * byte-for-byte to the new stem, its image attachments moving to that new stem too
 * (movePromptImages, with stripVanishedImageReferences dropping any already-gone reference),
 * and one event of `type` is logged under the role. Returns { status: "gone" } when the file
 * disappears between the caller's listing and the read here (a concurrent pop is a normal race,
 * never an error), sharing the store's takeQueuedFile convention; otherwise `status` names the
 * outcome the caller reports. An optional `expectId` is the seen-identity guard: the comparison
 * rides this read — the same one that computes the event's promptId — and a mismatch answers
 * { status: "moved", promptId } carrying the position's current id before any attachment moves
 * or any file is written. A failed write of the new queue file, or a failed removal of the
 * old one, takes the new copy back out, moves the attachments back, and rethrows, so the prompt
 * stays queued once, at its old position, with its images. */
function moveFileToStem<T extends "topped" | "bottomed">(
  root: string,
  role: string,
  file: string,
  newFile: string,
  type: "prompt_topped" | "prompt_bottomed",
  status: T,
  expectId?: string,
): { status: T; preview: string } | { status: "gone" } | { status: "moved"; promptId: string } {
  const text = readRegularTextIfExists(file);
  if (text === null) return { status: "gone" }; // Dequeued or cancelled mid-listing.
  // The prompt's stable id (its marker — which rides byte-for-byte to the new stem — or the
  // old file's stem) is read from the pre-move text and names the event, so the reorder keeps
  // the observer's thread across the rename.
  const promptId = promptIdFor(text, file);
  // The guard, on the same read: a position now holding a different id refuses before the
  // attachments move or a byte is written, naming the prompt that is there now.
  if (expectId !== undefined && promptId !== expectId) return { status: "moved", promptId };
  // The attachments travel with the prompt to the new stem, so the fulfil/cancel sweep finds
  // them; a move that could not carry one attachment is warned but never fails the reorder.
  const moved = movePromptImages(file, newFile, text);
  if (moved.problem !== null) warnEventBestEffort(root, role, moved.problem);
  const carried = stripVanishedImageReferences(moved.text).text;
  try {
    writeTextAtomic(newFile, carried);
    removeQueueFile(file);
  } catch (err) {
    // Undo the whole move, so the prompt is never queued twice: when the old file cannot be
    // removed, the new copy is taken back out, and the attachments go back under the old stem
    // so the prompt still queued there keeps its images. Each step is best effort — one failure
    // must not stop the others or mask the error the caller sees.
    try {
      removeQueueFile(newFile);
    } catch {
      // Best effort: the original error is the one the caller sees.
    }
    movePromptImagesBack(moved.moves);
    throw err;
  }
  logEventBestEffort(root, { source: role, type, promptId, preview: promptPreview(carried) });
  return { status, preview: promptPreview(carried) };
}

/** The head-move rename: one stamp below the queue's minimum makes the file the oldest (first)
 * entry; a queue with no parseable stamps falls back to now (it is before every hand-placed
 * name). Shared by movePromptToTop and topQueuedFile through moveFileToStem. */
function moveFileToTop(root: string, role: string, file: string, expectId?: string): TopOutcome {
  // A concurrent writer may have just taken a name we computed — lowestStampName steps one lower
  // rather than overwrite it; the pid in queueFileName keeps two concurrent tops' names apart too.
  const newFile = lowestStampName(queueFileStamps(queuedFiles(root, role)), path.dirname(file), ".md");
  return moveFileToStem(root, role, file, newFile, "prompt_topped", "topped", expectId);
}

/** The back-move rename: one stamp above the queue's maximum (never below now, so a message
 * enqueued in a later millisecond still sorts after it) makes the file the newest (last) entry.
 * The mirror of moveFileToTop. */
function moveFileToBottom(root: string, role: string, file: string, expectId?: string): BottomOutcome {
  const newFile = highestStampName(queueFileStamps(queuedFiles(root, role)), path.dirname(file), ".md");
  return moveFileToStem(root, role, file, newFile, "prompt_bottomed", "bottomed", expectId);
}

/** Move the Nth prompt queued for one role — 1-based, as shown by `tumwater prompt --list` —
 * to the head of its queue, so the role dequeues it next. Inbox order is the queue-file name
 * (`queueFileName`'s timestamp stamp), so the only way to make one prompt next is to give it a
 * stamp one below the queue's minimum; the file's text (and its `tumwater:not-before` marker,
 * which rides in the text) is carried byte-for-byte to the new stem, its image attachments
 * move to that new stem too (movePromptImages, with stripVanishedImageReferences dropping any
 * already-gone reference), and one `prompt_topped` event is logged under the role.
 *
 * Throws for out-of-range positions and for position 1 ("already first"), both with no side
 * effects — the moveEntryToTop precedent. Returns { status: "gone" } when the file disappears
 * between listing and rename instead of throwing. The race policy and event live here,
 * sharing the store's takeQueuedFile convention: a vanished file is a normal race, never an
 * error. An optional `expectId` is the prompt's stable id the caller read: a position now
 * holding a different id answers { status: "moved" } and renames nothing — the comparison
 * rides the read moveFileToStem already performs. The "already first" refusal stays ahead of
 * the guard: position 1 moves nothing either way, so it answers as it always has. */
export function movePromptToTop(root: string, role: string, position: number, expectId?: string): TopOutcome {
  const file = queuedFileAtPosition(root, role, position);
  if (position === 1) throw new Error(`prompt ${position} for ${roleLabel(role)} is already first`);
  return moveFileToTop(root, role, file, expectId);
}

/** Move the Nth prompt queued for one role — 1-based, as shown by `tumwater prompt --list` — to
 * the back of its queue, the reverse of movePromptToTop, so the role dequeues it after every
 * other queued prompt. The file's text, `tumwater:not-before` marker and attachments carry over
 * as they do for --top, and one `prompt_bottomed` event is logged under the role.
 *
 * Throws for out-of-range positions (the shared queuedFileAtPosition error) and for the last
 * position ("already last"), both with no side effects. Returns { status: "gone" } when the file
 * disappears between listing and rename instead of throwing. An optional `expectId` guards the
 * position like movePromptToTop's: a position now holding a different id answers
 * { status: "moved" } and renames nothing. */
export function movePromptToBottom(root: string, role: string, position: number, expectId?: string): BottomOutcome {
  const file = queuedFileAtPosition(root, role, position);
  if (position === queuedFiles(root, role).length) throw new Error(`prompt ${position} for ${roleLabel(role)} is already last`);
  return moveFileToBottom(root, role, file, expectId);
}

/** Move one queued prompt addressed by its queue-file basename to the head of its role's
 * queue — the file-addressed twin of movePromptToTop, for the dashboard's per-row Move to
 * top affordance: the address is the file itself, so a stale poll can never reorder the
 * wrong prompt. Throws for a name failing queueFileNameProblem (re-checked through
 * assertQueueFileName, so a caller that skips the guard fails closed); a file the role
 * already dequeued answers "gone", and the queue head answers "already_first" with no write.
 * Reuses moveFileToTop's rename-and-event pairing, so both address forms cannot drift. */
export function topQueuedFile(root: string, role: string, name: string): FileTopOutcome {
  assertQueueFileName(name);
  const target = path.join(roleInboxDir(root, role), name);
  const index = queuedFiles(root, role).indexOf(target);
  if (index === -1) return { status: "gone" };
  if (index === 0) return { status: "already_first" };
  return moveFileToTop(root, role, target);
}

/** Move one queued prompt addressed by its queue-file basename to the back of its role's
 * queue — the file-addressed twin of movePromptToBottom, for the dashboard's per-row Move to
 * back affordance, with the same address guard and gone answer as topQueuedFile. The queue's
 * last file answers "already_last" with no write. Reuses moveFileToBottom's rename-and-event
 * pairing, so both address forms cannot drift. */
export function bottomQueuedFile(root: string, role: string, name: string): FileBottomOutcome {
  assertQueueFileName(name);
  const target = path.join(roleInboxDir(root, role), name);
  const files = queuedFiles(root, role);
  const index = files.indexOf(target);
  if (index === -1) return { status: "gone" };
  if (index === files.length - 1) return { status: "already_last" };
  return moveFileToBottom(root, role, target);
}
