import path from "node:path";
import { logEventBestEffort } from "../events/events.js";
import { readRegularTextIfExists } from "../files/files.js";
import { roleInboxDir } from "../paths.js";
import { DIRECTOR_ROLE } from "../roles/roles.js";
import { gotSuffix } from "../text/text.js";
import { promptIdFor, promptPreview, queuedFileAtPosition, queuedFiles, removeSameStemSiblings, takeQueuedFile } from "./inbox.js";
import { stripPromptIdMarker } from "./prompt-not-before.js";

/** The cancel half of the prompt queues: removing a queued prompt by per-role position
 * (`tumwater prompt --cancel`), by list-wide position numbering, by queue-file basename
 * (the dashboard's per-row cancel affordance), and the race policy both share. Split out
 * of inbox.ts — which keeps the store (enqueue, list, peek, dequeue) and the shared
 * takeQueuedFile race policy — so the store module carries no cancel vocabulary and the
 * cancel paths' event/preview pairing lives beside the only code that pairs them. */

/** Outcome of cancelPrompt: the cancelled prompt's text, "gone" when the director dequeued
 * it between listing and removal (a concurrent pop is a normal race, not an error), or "moved"
 * when an `--expect-id` guard found a different prompt's id at the position — refuse-as-data:
 * the shell fails with the shared moved sentence and the queue file is untouched. */
export type CancelOutcome = { status: "cancelled"; text: string } | { status: "gone" } | { status: "moved"; promptId: string };

/** Read one addressed queue file and turn it into a cancel outcome — the one home of the
 * race-policy-and-event pairing both cancel paths go through: { status: "gone" } when the
 * role already dequeued or another cancel removed the file (takeQueuedFile's race policy,
 * a normal race, never an error), else one prompt_cancelled event under that role (preview
 * via promptPreview, exactly like the prompt_enqueued sibling) logged, best-effort, only
 * after a successful removal — the removal is the durable effect, so an unwritable feed must
 * not report the cancel as failed;
 * { status: "cancelled", text }. Shared by cancelRolePrompt (position-addressed) and
 * cancelQueuedFile (file-addressed), so the two cannot drift on the event, its preview
 * width, or what counts as gone.
 *
 * An optional `expectId` runs the seen-identity guard on the same file the take reads: the
 * file is read once and its id (promptIdFor — the marker, else the stem) compared before the
 * take runs, so a mismatch answers { status: "moved", promptId } with the take's read-then-
 * remove never running and the file byte-identical, and a file already gone answers the same
 * { status: "gone" } the take would. The guard's read is the position's own file — a queue
 * file's id never changes under its path (an edit rewrites the text and carries the marker
 * over; a new enqueue or a reorder takes a fresh name), so checking before the take cannot
 * pass a different prompt's id to the removal. */
function takeCancelledPrompt(root: string, role: string, file: string, expectId?: string): CancelOutcome {
  if (expectId !== undefined) {
    const raw = readRegularTextIfExists(file);
    if (raw === null) return { status: "gone" };
    const currentId = promptIdFor(raw, file);
    if (currentId !== expectId) return { status: "moved", promptId: currentId };
  }
  const text = takeQueuedFile(file);
  if (text === null) return { status: "gone" };
  // A cancelled prompt's image attachments go with it; a dequeue leaves them for the run to
  // read and they are removed on fulfillment (src/inbox/pending-prompt.ts).
  removeSameStemSiblings(root, role, file);
  // The event carries the prompt's stable id (its marker, or the file's stem) so an observer
  // following "my prompt" sees where it went — read before the take in cancelQueuedPrompt's
  // search; here the text is already in hand and the file is the address it came from.
  const promptId = promptIdFor(text, file);
  logEventBestEffort(root, { source: role, type: "prompt_cancelled", promptId, preview: promptPreview(text) });
  // The outcome reports the content shape: the id marker is plumbing, not text the caller shows.
  return { status: "cancelled", text: stripPromptIdMarker(text) };
}

/** Remove the Nth prompt queued for one role — 1-based, as shown by `tumwater prompt --list` —
 * and log one prompt_cancelled event under that role (preview via promptPreview, exactly like
 * its prompt_enqueued sibling). Throws for out-of-range positions with no side effects; returns
 * { status: "gone" } when the file disappears between listing and removal instead of throwing.
 * The race policy and event live in takeCancelledPrompt. An optional `expectId` is the prompt's
 * stable id the caller read: a position now holding a different id answers { status: "moved" }
 * and removes nothing. */
export function cancelRolePrompt(root: string, role: string, position: number, expectId?: string): CancelOutcome {
  return takeCancelledPrompt(root, role, queuedFileAtPosition(root, role, position), expectId);
}

/** The miss half of a list-wide position outcome — an ambiguity (several roles hold the
 * position) or a miss (none does, carrying the largest queue length for the error's count) —
 * exactly the two shapes resolveListedQueue returns when it finds no single role, restated
 * once so the three outcome types (ListedQueueResolution, ListedCancelOutcome,
 * ListedEditOutcome) and their two forwarders cannot drift on the miss fields. */
export type ListedQueueMiss =
  | { status: "ambiguous"; roles: string[] }
  | { status: "missing"; queued: number };

/** Forward a resolution to a list-wide command's outcome: a miss shape returns verbatim, a
 * found one calls `found` with the resolved role (so the command's own side-effecting queue
 * action stays lazy — it runs only for the single role that holds the position). Both
 * list-wide commands — cancelListedPrompt and editListedPrompt — are the call sites. */
export function listedQueueOutcome<T>(
  resolved: ListedQueueResolution,
  found: (role: string) => T,
): T | ListedQueueMiss {
  switch (resolved.status) {
    case "ambiguous":
    case "missing":
      return resolved;
    case "found":
      return found(resolved.role);
  }
}

/** Outcome of cancelListedPrompt: a resolved cancel (naming the role it landed in, since the
 * caller scoped nothing), an ambiguity, or a miss across every role it scoped. */
export type ListedCancelOutcome =
  | { status: "cancelled"; role: string; outcome: CancelOutcome }
  | ListedQueueMiss;

/** Resolve a list-wide position to the one role whose queue holds it — the shared half of
 * cancelListedPrompt and editListedPrompt (inbox-edit.ts), so the two cannot drift on how
 * `--list`'s numbering resolves: its per-role sections, each numbered from 1, in `scope`
 * order (the director first, then the roles). Only roles whose queue is long enough to hold
 * the position are candidates — exactly one resolves, several are an ambiguity the caller
 * reports with a --role escape hatch (the list itself shows two "N." lines there, so no
 * silent default), and none is a miss carrying the largest queue length for the error's
 * count. Sizes only — no queue content is read — so a resolution that finds nothing touches
 * no file. */
type ListedQueueResolution =
  | { status: "found"; role: string }
  | ListedQueueMiss;

/** Resolve a list-wide 1-based position (a `prompt --cancel`/`--edit` with no --role) to the
 * one role whose queue is long enough to hold it, in `scope` order — the semantics the
 * ListedQueueResolution doc above specifies. Sizes only: no queue content is read. */
export function resolveListedQueue(root: string, scope: string[], position: number): ListedQueueResolution {
  const candidates = scope.filter((role) => queuedFiles(root, role).length >= position);
  if (candidates.length === 0) {
    return { status: "missing", queued: Math.max(0, ...scope.map((role) => queuedFiles(root, role).length)) };
  }
  if (candidates.length > 1) return { status: "ambiguous", roles: candidates };
  const role = candidates[0];
  if (!role) return { status: "missing", queued: 0 }; // Unreachable: candidates.length is 1.
  return { status: "found", role };
}

/** Cancel by the position numbering `tumwater prompt --list` prints with no --role: the
 * position resolves through the shared resolveListedQueue (above), then one role's queue
 * takes the cancel (cancelRolePrompt's race policy and event). An optional `expectId` rides
 * through to cancelRolePrompt's guard, so a list-wide cancel refuses a moved position the
 * same way a scoped one does. */
export function cancelListedPrompt(root: string, scope: string[], position: number, expectId?: string): ListedCancelOutcome {
  const resolved = resolveListedQueue(root, scope, position);
  return listedQueueOutcome(resolved, (role) => ({
    status: "cancelled",
    role,
    outcome: cancelRolePrompt(root, role, position, expectId),
  }));
}

/** The queue-file-name guard for a file-addressed cancel: a name arriving over HTTP is
 * trusted only as a plain basename inside the role's queue directory — anything containing a
 * path separator or equal to `..` could name a file elsewhere on disk, a NUL byte is not a
 * character any filename can hold (the fs layer throws on it rather than answering ENOENT,
 * so the endpoint's 400 contract needs it rejected before anything touches the disk), and a
 * non-`.md` name cannot be a queued prompt at all (enqueueRolePrompt writes nothing else).
 * Returns null when the name is safe to join onto roleInboxDir, else the reason the
 * /api/prompt-cancel endpoint sends as its 400. cancelQueuedFile re-checks it, so a caller
 * that skips the guard fails closed. The two detailed refusals echo the rejected name
 * through the shared got-value suffix (text/text.ts's gotSuffix), like every sibling
 * validator, so a dashboard or script sees what the endpoint saw; the required-field refusal
 * carries no suffix, matching the other surfaces' "<name> required" wording. */
export function queueFileNameProblem(name: unknown): string | null {
  if (typeof name !== "string" || name === "") return "file required";
  if (name.includes("/") || name.includes("\\") || name.includes("\0") || name === "..") {
    return `file must be a plain queue-file basename${gotSuffix(name)} — send just the name, not a path`;
  }
  if (!name.endsWith(".md")) return `file must name an inbox message's .md file${gotSuffix(name)}`;
  return null;
}

/** The file-addressed queue functions' shared entry guard: throw the reason a name fails
 * queueFileNameProblem, so cancelQueuedFile, editQueuedFile, readQueuedPromptBody, and
 * topQueuedFile all fail closed with the same error before touching disk. The callers run
 * the guard anyway; naming it in one place keeps the throw contract from drifting between
 * them. */
export function assertQueueFileName(name: string): void {
  const problem = queueFileNameProblem(name);
  if (problem) throw new Error(problem);
}

/** Remove one queued prompt addressed by its queue-file basename — the file-addressed twin of
 * cancelRolePrompt, for the dashboard's per-row cancel affordance (PLANS.md 2026-09-29): the
 * address is the file itself, so a stale poll's snapshot can never cancel the wrong entry.
 * Same race policy and event as cancelRolePrompt, through the shared takeCancelledPrompt.
 * Throws for a name failing queueFileNameProblem — the GUI endpoint pre-checks the same
 * guard and answers 400 before anything is touched on disk. */
export function cancelQueuedFile(root: string, role: string, name: string): CancelOutcome {
  assertQueueFileName(name);
  return takeCancelledPrompt(root, role, path.join(roleInboxDir(root, role), name));
}

/** Remove the Nth queued director prompt; see cancelPrompt. */
export function cancelPrompt(root: string, position: number): CancelOutcome {
  return cancelRolePrompt(root, DIRECTOR_ROLE, position);
}

/** Outcome of cancelQueuedPrompt: CancelOutcome, or `not_found` when the role's queue holds no
 * prompt with that id — a distinct answer from `gone` (the file existed and vanished under the
 * cancel): nothing was ever addressed. */
type CancelByIdOutcome = CancelOutcome | { status: "not_found" };

/** Remove one queued prompt addressed by its stable prompt id — the id-addressed twin of
 * cancelRolePrompt and cancelQueuedFile ("Paseo ACP, part 3/10"): the id a session recorded
 * when the prompt was enqueued, so the cancel targets "my prompt" whatever the queue looks like
 * now (a top/bottom rename or a re-queue keeps the id; a position may not). The first queue
 * file whose id matches (its marker line, or its stem for a file an older build queued) is
 * taken through the shared takeCancelledPrompt — same race policy and event, which now carries
 * the id. Returns { status: "not_found" } when no file in the role's queue carries the id. */
export function cancelQueuedPrompt(root: string, role: string, promptId: string): CancelByIdOutcome {
  for (const file of queuedFiles(root, role)) {
    const text = readRegularTextIfExists(file);
    if (text === null) continue; // Vanished mid-search: a normal race, skip it.
    if (promptIdFor(text, file) !== promptId) continue;
    return takeCancelledPrompt(root, role, file);
  }
  return { status: "not_found" };
}
