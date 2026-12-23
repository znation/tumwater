import fs from "node:fs";
import path from "node:path";
import { dirEntryNames, ensureParentDir, readRegularTextIfExists, writeTextAtomic } from "../files/files.js";
import { listQueueFiles, queueFileName, queueFileStamp, queueFileStamps, removeQueueFile } from "../files/file-queue.js";
import { cachedByStat, type StatKeyedValue } from "../files/stat-cache.js";
import { errCode } from "../errno.js";
import { inboxDir, roleInboxDir } from "../paths.js";
import { DIRECTOR_ROLE } from "../roles/roles.js";
import { roleLabel } from "../roles/role-labels.js";
import { knownRoleIdsCached } from "../config/config.js";
import { humanAgo, humanSeconds, secondsUntil } from "../text/datetime.js";
import { validPositionRange } from "../text/phrases.js";
import { errorMessage, truncate } from "../text/text.js";
import { warnEvent } from "../events/events.js";
import { imageReferencePaths, isPromptImageSibling } from "./inbox-attachments.js";

/** File-based queues of user prompts. Any process can enqueue; the orchestrator pops. Ordering
 * comes from the timestamped filenames. Every role — the director included — has its own
 * subdirectory (roleInboxDir), so `tumwater prompt --role <id>` queues a request only that
 * role's next run sees; the director's historical root-level queue migrates into
 * `inbox/director/` (migrateRootInboxPrompts below).
 *
 * This module is the store: enqueueing, listing, peeking, and dequeuing, plus the shared
 * takeQueuedFile race policy. The cancel half — position-, list-, and file-addressed removal
 * and its event pairing — lives in inbox-cancel.ts; the in-place edit of one queued
 * prompt's text (`prompt --edit`, position-addressed like cancel and sharing its
 * resolveListedQueue) lives in inbox-edit.ts; moving one queued prompt to its queue's
 * head (`prompt --top`, position-addressed like cancel) lives in inbox-top.ts; the
 * submission pipeline that validates and
 * logs a user-submitted prompt lives in inbox-submit.ts; the image side of a submission in
 * inbox-attachments.ts. The not-before marker vocabulary for deferred prompts lives in
 * prompt-not-before.ts (compose, parse, strip, and the deliverableNow predicate this module
 * filters on). */

import { deliverableAt, deliverableNow, notBeforeMarker, notBeforeMs, promptIdFromText, promptIdMarker, stripNotBeforeMarker, stripPromptIdMarker } from "./prompt-not-before.js";

/** Cap on a queued prompt's one-line preview, so an over-long prompt cannot bloat an event
 * log line, the dashboard payload, or the CLI output. */
const PROMPT_PREVIEW_MAX = 80;

/** One-line preview of a queued prompt — the single width shared by the prompt_enqueued
 * event preview (this module) and the prompt_cancelled preview (inbox-cancel.ts),
 * the dashboards' inboxPrompts (status/status-data.ts), and the CLI's cancel output (cli.ts).
 * Surrogate-safe via truncate: an over-long prompt is marked with an ellipsis like every other
 * label and never carries a lone surrogate at the cut point. */
export function promptPreview(text: string): string {
  // The queued preview never shows the marker line — plumbing, not content.
  return truncate(stripNotBeforeMarker(text), PROMPT_PREVIEW_MAX);
}

let seq = 0;

/** Append a prompt to a role's queue as one timestamped file (creating the queue dir if needed)
 * and return its path. The filename orders prompts across processes by wall-clock time; the
 * per-process counter and pid break ties within one process. No event is logged —
 * inbox-submit.ts's submitPrompt and submitRolePrompt are the user-facing wrappers that add the
 * prompt_enqueued line, and PendingPrompt's re-queue of an unfulfilled prompt calls this directly.
 * The write is atomic (writeTextAtomic) because the queue's readers — the dashboards' 1 s poll,
 * `tumwater prompt --list`, and the dequeuing role — run in other processes, and a read that
 * raced a plain writeFileSync could see a truncated prompt and run a run on a half user request.
 * The optional decorate hook runs before that one write with the file's path and may return the
 * final text instead — submitPromptWithImages uses it to save the prompt's images beside the
 * queue file and append their reference lines, so the queue file is born complete and no
 * reader can ever see a prompt whose image lines point at not-yet-written files. An optional
 * `notBeforeMs` defers the prompt (PLANS.md "tumwater prompt --at <duration>"): its queue file
 * is born with the `tumwater:not-before <iso-utc>` marker line in that same single atomic
 * write, so no reader can ever see the text without the marker that hides it. Every queue file
 * is born with the `tumwater:prompt-id <id>` marker line above it (the prompt's stable id —
 * "Paseo ACP, part 3/10"): by default the file's own stem, or the `promptId` a re-queue copies
 * from the prompt it returns, so one id follows the prompt across every rename and re-queue. */
export function enqueueRolePrompt(
  root: string,
  role: string,
  prompt: string,
  notBeforeMs?: number,
  decorate?: (file: string) => string,
  promptId?: string,
): string {
  const dir = roleInboxDir(root, role);
  // Timestamp orders across processes; the counter orders within one; pid breaks ties.
  const name = queueFileName(Date.now(), seq++, ".md");
  const file = path.join(dir, name);
  // The decorate hook may write files beside the queue file (submitPromptWithImages's
  // images), so the directory must exist before it runs — not only at the write below.
  ensureParentDir(file);
  // The id marker rides above the not-before marker and the content in the one atomic write —
  // a re-queued prompt passes the id its first file gave it; a fresh one takes its own stem.
  const idMarker = promptIdMarker(promptId ?? path.basename(file, ".md"));
  const text = idMarker + (notBeforeMs !== undefined ? notBeforeMarker(notBeforeMs) : "") + (decorate ? decorate(file) : prompt);
  writeTextAtomic(file, text);
  return file;
}

/** A queue file's stable prompt id — the marker line when the file carries one (every file
 * this build writes does; a re-queued copy carries its first file's id), else the file's own
 * stem (a file an older build queued, whose id is the name it was born with). `text` is the
 * queue file's raw text (markers included); `file` may be null when the text came from a peek
 * with no recorded file, which reads as a null id — the overload for a non-null `file` types the
 * return as string, so a call site with a file address never carries a null id or a cast. */
export function promptIdFor(text: string, file: string): string;
export function promptIdFor(text: string, file: string | null): string | null;
export function promptIdFor(text: string, file: string | null): string | null {
  const marked = promptIdFromText(text);
  if (marked !== null) return marked;
  return file === null ? null : path.basename(file, ".md");
}

/** Every queued prompt file for one role as a path joined onto the role's inbox dir, oldest
 * first (listQueueFiles over the role's inbox dir, .md entries only). Prompts still deferred by
 * a not-before marker are included — deliverability filtering is the callers' job
 * (deliverablePredicate, deliverablePromptCount) — and a missing inbox dir reads as an empty
 * queue. */
export function queuedFiles(root: string, role: string): string[] {
  return listQueueFiles(roleInboxDir(root, role), ".md");
}

/** Resolve the 1-based position `tumwater prompt --list`'s per-role numbering shows into one
 * queue file — the shared range-check-and-pick half of cancelRolePrompt (inbox-cancel.ts)
 * and editRolePrompt (inbox-edit.ts), so the two cannot drift on the error or the numbering.
 * Throws for out-of-range positions with no side effects. The undefined-pick check folds into
 * the same condition as the range check (the pick is undefined exactly when out of range), so
 * the error is thrown from one place and the array-index narrowing is satisfied. */
export function queuedFileAtPosition(root: string, role: string, position: number): string {
  const files = queuedFiles(root, role);
  const file = files[position - 1];
  if (position < 1 || position > files.length || !file) {
    // Name the role this queue belongs to (the sibling movePromptToTop "already first" refusal
    // names it too) so a --role-scoped cancel/edit/top that misses says which queue it meant;
    // the valid-range tail (empty queue: no range) comes from the shared validPositionRange.
    const range = validPositionRange(files.length);
    throw new Error(`no prompt at position ${position} for ${roleLabel(role)} (${files.length} in the inbox)${range}`);
  }
  return file;
}

/** Number of prompts currently queued for one role and deliverable now — a directory listing
 * plus, per file, one stat-cached content read (the prompt cache below; an unchanged file
 * costs one stat). Scheduling passes the role so a queued prompt makes its role due by
 * itself. A prompt deferred by the not-before marker (its time still in the future) stays
 * excluded, so a deferred prompt alone never makes its role due; once due, the marker falls
 * out of the count naturally. A missing inbox dir reads as 0, like queuedRolePrompts and
 * dequeueRolePrompt. */
export function inboxSize(root: string, role: string): number {
  return deliverablePromptCount(root, role);
}

/** The shared deliverability predicate over one queue file (the prompt cache's read, plus the
 * not-before check): the callers are deliverablePromptCount's count and dequeueRolePrompt's
 * oldest-first find, and nothing else. */
function deliverablePredicate(now: number): (f: string) => boolean {
  return (f) => {
    const text = cachedPromptText(f);
    return text !== null && deliverableNow(text, now);
  };
}

/** The shared body of the two deliverable-prompt counters (inboxSize, queuedRolePromptCount):
 * a directory listing plus one stat-cached content read per file (the prompt cache above),
 * counting only files whose text is readable and deliverable now. */
function deliverablePromptCount(root: string, role: string): number {
  return queuedFiles(root, role).filter(deliverablePredicate(Date.now())).length;
}

/** The enqueue-time millisecond stamps (queueFileStamp) of the prompts in the role's queue that
 * are deliverable now — the same deliverable subset that counts toward a run. The director gate
 * uses this to tell a self-requeued prompt (re-enqueued at the end of the run that just ended,
 * so its stamp is at or before lastRunEndedAt) from a fresh one an operator submitted since.
 * Hand-placed names with no parseable stamp are omitted. */
export function deliverablePromptStamps(root: string, role: string, now: number): number[] {
  const deliverable = deliverablePredicate(now);
  return queueFileStamps(queuedFiles(root, role).filter((file) => deliverable(file)));
}

// Per-poll prompt-content cache (stat-cache.cachedByStat): both dashboards poll snapshot() every
// second and read every queued prompt in full — to show an 80-char preview — but each file is
// written once by enqueueRolePrompt and only deleted on dequeue/cancel, never rewritten. Serve
// an unchanged file from the stat-keyed cache: one stat per file per poll instead of re-reading a
// (possibly long) prompt in its entirety every second until the director consumes it. Capped
// inside cachedByStat so many short-lived roots in tests cannot grow it unbounded.
const promptCache = new Map<string, StatKeyedValue<string>>();

/** One cached read of a queue file's text through the stat cache above — the single reader
 * both the listing passes and the deliverability filters (inboxSize, queuedRolePromptCount,
 * dequeueRolePrompt) go through, so an unchanged file costs one stat wherever it is touched. */
function cachedPromptText(file: string): string | null {
  return cachedByStat(promptCache, file, file, () => readRegularTextIfExists(file), (t) => t);
}

/** One queued prompt paired with the queue-file basename that addresses it: the file name is
 * what the dashboard's per-row cancel affordance sends (/api/prompt-cancel) — addressed by
 * file, not by list position, so a 1 s-stale poll can never cancel the wrong entry. The stamp
 * is the enqueue time parsed from that filename (queueFileStamp), null for a hand-placed
 * name — the age the `prompt --list` CLI and the dashboard's Queued tab render. */
interface QueuedPromptEntry {
  file: string;
  preview: string;
  queuedAtMs: number | null;
  notBeforeMs: number | null;
  /** The prompt text's length in UTF-16 code units (stripNotBeforeMarker(text).length —
   * not UTF-8 bytes, and not the raw queue file: a deferred prompt's marker line is
   * plumbing, not content), with its not-before marker excluded like `prompt --list`:
   * the same measurement promptLengthProblem and `prompt --list` use. */
  chars: number;
}

/** The one read pass over a role's queue that serves every list-shaped consumer: each queued
 * file paired with its basename, full text, and the enqueue stamp parsed from the filename
 * (queueFileStamp; null for a hand-placed name). Same listing order and race policy as
 * queuedRolePrompts (a file that vanishes mid-listing is skipped, not thrown), and the same
 * stat-keyed cache, so an unchanged file still costs one stat per poll. Exported so the CLI's
 * `prompt --list` (prompt-commands.ts) reads text and stamp from the same pass the snapshot's
 * entries do — the two views of one queue cannot disagree. Each record also carries the
 * prompt's not-before time parsed from its marker line (notBeforeMs; null when absent or
 * malformed) — deferred entries are listed and cancellable, only not deliverable. */
export function queuedRolePromptRecords(
  root: string,
  role: string,
): Array<{ file: string; text: string; queuedAtMs: number | null; notBeforeMs: number | null }> {
  const out: Array<{ file: string; text: string; queuedAtMs: number | null; notBeforeMs: number | null }> = [];
  for (const f of queuedFiles(root, role)) {
    // Strings are immutable — no copy needed; a file that vanished mid-listing reads null.
    const text = cachedPromptText(f);
    if (text !== null) {
      const name = path.basename(f);
      out.push({ file: name, text, queuedAtMs: queueFileStamp(name), notBeforeMs: notBeforeMs(text) });
    }
  }
  return out;
}

/** Full text of every prompt queued for one role, in execution order (oldest first) — the same
 * filename sort dequeueRolePrompt pops by. A not-yet-deliverable prompt (the not-before marker
 * still in the future) is not part of the execution order: it is skipped here, so peek and
 * dequeue can never hand a run a prompt its time has not reached. A missing queue directory
 * reads as an empty queue, like inboxSize and dequeueRolePrompt; a file that vanishes between
 * listing and reading (a concurrent dequeue or cancel) is skipped rather than throwing, so a
 * polled snapshot can never crash on it. Unchanged files are served from the stat-keyed cache
 * above — fresh content requires an actual write to the path, which enqueueRolePrompt never
 * does for an existing file. */
export function queuedRolePrompts(root: string, role: string): string[] {
  const now = Date.now();
  return queuedRolePromptRecords(root, role)
    .filter((e) => deliverableAt(e.notBeforeMs, now))
    // The prompt-id marker is plumbing ("Paseo ACP, part 3/10"): the listing hands the
    // content shape, id marker stripped, exactly like the dequeue path — the not-before
    // marker (when present) rides on as it always has.
    .map((e) => stripPromptIdMarker(e.text));
}

/** Every queued prompt of one role with the queue-file basename that addresses it and its
 * enqueue stamp, in execution order — the snapshot's cancel-addressable payload
 * (StatusSnapshot.inboxFiles and roleInboxPrompts). Same pass, order, race policy, and stat
 * cache as queuedRolePrompts. */
export function queuedRolePromptEntries(root: string, role: string): QueuedPromptEntry[] {
  return queuedRolePromptRecords(root, role).map((e) => ({
    file: e.file,
    preview: promptPreview(e.text),
    queuedAtMs: e.queuedAtMs,
    notBeforeMs: e.notBeforeMs,
    // Measure the content, not the raw file: a deferred prompt's marker line is plumbing,
    // not content, so it must not inflate the length against the prefill cap.
    chars: stripNotBeforeMarker(e.text).length,
  }));
}

/** The role order a list-wide position (`--cancel`/`--edit` with no `--role`) resolves across:
 * the director first, then the remaining cached catalog ids — the per-role sections `prompt
 * --list` prints, each numbered from 1. The single home of that scope,
 * shared by the cancel and edit branches so neither can drift from what the list showed. */
export function listWideScope(root: string): string[] {
  return [DIRECTOR_ROLE, ...knownRoleIdsCached(root).filter((r) => r !== DIRECTOR_ROLE)];
}

/** One row of the list-shaped queue view (`prompt --list`'s prose and --json): `position` is
 * the 1-based per-role number the prose prints and `--cancel` consumes;
 * `text` is the full verbatim prompt; `queuedAtMs` is the enqueue stamp parsed from the queue
 * filename (null for a hand-placed name), which the prose turns into a `queued <age> ago`
 * suffix; `notBeforeMs` is the prompt's not-before time parsed from its queue file's marker
 * line (null when absent or malformed), which the prose turns into a `delivers in <duration>`
 * countdown instead of the age — and `--json` carries both as-is. `chars` is `text.length`
 * (UTF-16 code units, the unit `promptLengthProblem` caps — not UTF-8 bytes), surfaced so
 * `--list` can name each prompt's size against the 4096-character prefill cap. `promptId` is
 * the prompt's stable id (promptIdFor: the marker line's id, else the queue file's stem for an
 * older build's file) — the identity the `--expect-id` guards take, which `--list --json`
 * carries additively; `renderQueuedList` ignores it, so the prose row never shows the plumbing. */
export interface QueuedListRow {
  role: string;
  position: number;
  chars: number;
  /** The prompt's stable id — see the interface doc above. */
  promptId: string;
  /** The queue-file basename that addresses this entry, so a list-shaped surface can read and
   * rewrite the exact file the row names instead of
   * a position a concurrent dequeue could invalidate — the same file-addressed policy the
   * dashboard's Edit uses. `renderQueuedList` ignores it; `--json` carries it additively. */
  file: string;
  text: string;
  queuedAtMs: number | null;
  notBeforeMs: number | null;
}

/** One traversal of the queues behind the list-shaped queue views: with `role`, that role's
 * queue alone; otherwise the director first (its queue is inbox/director/, the migrated home
 * of the shared pre-1/2 root), then the remaining catalog ids in order, empty queues skipped
 * — exactly the sections the prose prints. */
export function queuedListRows(root: string, role: string | null, validIds: string[]): QueuedListRow[] {
  const prompts: QueuedListRow[] = [];
  const record = (r: string, position: number, e: { file: string; text: string; queuedAtMs: number | null; notBeforeMs: number | null }) => {
    // The marker is stripped from the text both shapes print (stripNotBeforeMarker): the
    // prose and --json are the operator's view of what a role will run, and the marker is
    // plumbing, not content. Full verbatim prompt text minus plumbing, still not a preview.
    const text = stripNotBeforeMarker(e.text);
    // The id rides the raw record (marker included) and the basename — promptIdFor takes the
    // marker's id, else the stem, the one identity the writers' events and --expect-id share.
    prompts.push({ role: r, position, file: e.file, text, chars: text.length, promptId: promptIdFor(e.text, e.file), queuedAtMs: e.queuedAtMs, notBeforeMs: e.notBeforeMs });
  };
  if (role !== null) {
    queuedRolePromptRecords(root, role).forEach((e, i) => record(role, i + 1, e));
    return prompts;
  }
  queuedRolePromptRecords(root, DIRECTOR_ROLE).forEach((e, i) => record(DIRECTOR_ROLE, i + 1, e));
  for (const r of validIds) {
    if (r === DIRECTOR_ROLE) continue;
    queuedRolePromptRecords(root, r).forEach((e, i) => record(r, i + 1, e));
  }
  return prompts;
}

/** The ` (queued <age> ago)` suffix a prose list line carries when its queue filename stamps
 * the enqueue time (queueFileStamp) — omitted when the stamp is unparseable, so a hand-placed
 * file renders exactly as it did before the age existed. Age buckets through humanSeconds, the
 * same phrasing every other relative time in the harness prints.
 * A deferred prompt (the not-before marker still in the future) shows its countdown instead
 * — ` (delivers in <duration>)` from the same humanSeconds — since the age of a prompt that
 * has not been delivered yet is not the fact an operator scanning the list needs. Exported
 * so `prompt --show`'s header (`<role> #<n>` + suffix) reuses the exact wording the list
 * prints — the two views cannot drift on the age or the countdown. */
export function queuedAgeSuffix(queuedAtMs: number | null, notBeforeMs: number | null, now: number): string {
  if (notBeforeMs !== null && notBeforeMs > now) {
    const seconds = secondsUntil(notBeforeMs, now);
    return ` (delivers in ${humanSeconds(seconds)})`;
  }
  if (queuedAtMs === null) return "";
  return ` (queued ${humanAgo(queuedAtMs, now)})`;
}

/** Keep the rows whose prompt text contains `grep`, case-insensitively, each row still carrying
 * its unfiltered per-role `position`. A null grep keeps every row. The filter behind
 * `prompt --list --grep`. */
export function queuedRowsMatching(rows: readonly QueuedListRow[], grep: string | null): QueuedListRow[] {
  if (grep === null) return [...rows];
  const needle = grep.toLowerCase();
  return rows.filter((row) => row.text.toLowerCase().includes(needle));
}

/** Render the list-shaped queue view as the prose `prompt --list` prints: consecutive rows
 * grouped by role, one `<role>:` section per role holding
 * `"<position>. <text><queuedAgeSuffix> [<chars> of <maxChars> chars]"` lines, sections joined
 * by `\n`; `maxChars` is the prefill cap each row's `chars` is measured against. Empty rows
 * render the empty string, so the caller keeps its own empty-state note. One renderer so
 * `prompt --list` cannot drift on order, numbering, the age/countdown wording, or the size
 * bracket. */
export function renderQueuedList(rows: readonly QueuedListRow[], now: number, maxChars: number): string {
  const sections: string[] = [];
  let currentRole: string | null = null;
  let lines: string[] = [];
  for (const p of rows) {
    if (p.role !== currentRole) {
      if (currentRole !== null) sections.push(`${currentRole}:\n${lines.join("\n")}`);
      currentRole = p.role;
      lines = [];
    }
    lines.push(`${p.position}. ${p.text}${queuedAgeSuffix(p.queuedAtMs, p.notBeforeMs, now)} [${p.chars} of ${maxChars} chars]`);
  }
  if (currentRole !== null) sections.push(`${currentRole}:\n${lines.join("\n")}`);
  return sections.join("\n");
}

/** How many prompts are queued for one role and deliverable now, without re-reading unchanged
 * contents — the snapshot's per-role counts poll every role
 * every second, so the count stays a listing plus one stat-cached read per file (the prompt
 * cache above keeps an unchanged file at one stat). A deferred prompt (its not-before time
 * still in the future) stays excluded, like inboxSize. A missing queue directory reads as an
 * empty queue, like queuedRolePrompts. */
export function queuedRolePromptCount(root: string, role: string): number {
  return deliverablePromptCount(root, role);
}

/** Read a queued prompt and remove its file, treating either half of the concurrent-cancel
 * race as "the prompt is gone": null when the file has already vanished before the read
 * (ENOENT — a cancel or a prior dequeue won) or when the removal itself finds it gone (a
 * concurrent cancel won after our read). Any other read error propagates — it is not a race.
 * Shared by inbox-cancel.ts's cancel paths (position- and file-addressed), dequeueRolePrompt
 * (oldest-first pop), and PendingPrompt's resume reclaim — which calls this for one exact
 * queue file instead of popping oldest-first, so the prompt recorded at requeue time is the
 * one reclaimed, whatever else was enqueued or cancelled meanwhile — so the race policy lives
 * once. A path that is not a regular file (a symlink squatting in the queue directory) reads
 * as gone and is never followed, the lstat policy INV-G3 pins for prompt-input readers. */
export function takeQueuedFile(file: string): string | null {
  const text = readRegularTextIfExists(file);
  if (text === null) return null; // Vanished mid-listing, or not a regular file — never followed.
  if (!removeQueueFile(file)) return null; // A concurrent cancel won the race — do not run a cancelled prompt.
  return text;
}

/** Remove the image files a queued prompt's [image attached: …] lines pointed at — the
 * same-stem siblings savePromptImages wrote beside the queue file — the exact shapes it
 * produces: `<stem>.<image extension>` and the same-extension dedup suffix `<stem>-<n>.<ext>`
 * (n a digit run), checked against inbox-attachments.ts's PROMPT_IMAGE_EXTENSIONS. A bare
 * prefix match is never enough: a hand-placed sibling prompt's file may share the stem followed
 * by a hyphen (`a-notes.md` beside `a.md`), and deleting it would take another prompt with
 * this one — files like that are left alone. ENOENT-tolerant through removeQueueFile, and a
 * queue directory that is already gone leaves nothing to clean. Called by the cancel paths
 * (inbox-cancel.ts's takeCancelledPrompt) and by a fulfilled run's settle sweep
 * (src/inbox/pending-prompt.ts's settleImages): a cancelled or consumed prompt takes its
 * attachments with it. A DEQUEUE does not call this — the run's agent still reads the
 * referenced files, so they must survive until the prompt is fulfilled or cancelled, and a
 * requeue first moves them to the new queue file's stem (movePromptImages) so this sweep
 * finds them under the stem the requeued file actually names.
 * Best-effort: the prompt file is already off the queue by the time this runs, so a sibling
 * that cannot be removed (EACCES, a directory standing where an image should be, EBUSY) must
 * not throw — that would lose the taken text, with no queue entry left to retry it. Each
 * failure is warned so the orphaned file stays visible. */
export function removeSameStemSiblings(root: string, role: string, file: string): void {
  const dir = path.dirname(file);
  const stem = path.basename(file, ".md");
  for (const entry of dirEntryNames(dir)) {
    if (entry === path.basename(file) || !isPromptImageSibling(stem, entry)) continue;
    try {
      removeQueueFile(path.join(dir, entry));
    } catch (err) {
      // Warn, but never let even the warning cost the caller the prompt: if the event log is
      // unwritable too, the dequeued text is still the state that must survive.
      try {
        warnEvent(root, role, `could not remove a queued prompt's attachment ${entry}: ${errorMessage(err)}`);
      } catch {
        // Cleanup must not throw; the prompt is already taken.
      }
    }
  }
}

/** What one migration pass did: what it moved, what it kept (a name the target already
 * holds), and what failed for the next pass to retry. The shape a startup-migration step's
 * notes carry, spelled here so the store module imports no orchestrator type. */
interface MigrationPassNotes {
  moved: string[];
  kept: string[];
  failed: string[];
}

/** The director-queue migration (plans/director-counts.md 6/6): the director's queue used to be
 * the inbox root itself; every role now waits in its own subdirectory (roleInboxDir), and this
 * pass moves the root's historical prompts into `inbox/director/`. Each root-level queued `.md`
 * file moves with its same-stem image siblings, keeping its name and so the queue's order, and
 * the moved prompt's `[image attached: …]` lines are rebased onto the attachments' new paths,
 * so a moved prompt still carries reachable images. Cheap and idempotent — a root with nothing
 * to move reads as empty notes — and race-safe through takeQueuedFile's policy: a file that
 * vanishes mid-pass (a dequeue or a cancel won it) is skipped, never thrown, and a name the
 * target directory already holds stays at the root rather than being overwritten. The
 * orchestrator runs it at startup (src/orchestrator/startup-migration-steps.ts) and at the top
 * of every poll (src/orchestrator/orchestrator-poll.ts), so a prompt an older installed CLI
 * still drops at the root joins the queue on the next poll instead of stranding there. It never
 * throws: a failed entry is named in `failed` for the next pass to retry. */
export function migrateRootInboxPrompts(root: string): MigrationPassNotes {
  const notes: MigrationPassNotes = { moved: [], kept: [], failed: [] };
  const dir = inboxDir(root);
  const target = roleInboxDir(root, DIRECTOR_ROLE);
  let entries: string[];
  try {
    entries = fs.readdirSync(dir);
  } catch (err) {
    if (errCode(err) === "ENOENT") return notes; // No inbox directory yet — nothing to migrate.
    notes.failed.push(`the inbox root is unreadable: ${errorMessage(err)}`);
    return notes;
  }
  for (const name of entries.filter((entry) => entry.endsWith(".md")).sort()) {
    const from = path.join(dir, name);
    try {
      if (!fs.lstatSync(from).isFile()) continue; // A directory or symlink named like a prompt is not one.
    } catch {
      continue; // Vanished before the stat.
    }
    const stem = name.slice(0, -".md".length);
    if (!moveMigratedFile(from, path.join(target, name), notes)) continue;
    notes.moved.push(`moved ${name} into the director inbox`);
    // The image siblings travel with the prompt; each keeps its name in the new directory.
    for (const sibling of entries.filter((entry) => isPromptImageSibling(stem, entry))) {
      moveMigratedFile(path.join(dir, sibling), path.join(target, sibling), notes);
    }
    rebaseMigratedImageReferences(path.join(target, name), dir, notes);
  }
  return notes;
}

/** Move one file of a migrating prompt into the director inbox directory, keeping its name.
 * A name the target already holds is kept at the root rather than overwritten; a file that
 * vanished mid-pass (a dequeue or a cancel won it) is skipped. Returns whether the file moved;
 * a non-ENOENT failure is named in the notes for the next pass to retry. */
function moveMigratedFile(from: string, to: string, notes: MigrationPassNotes): boolean {
  const name = path.basename(from);
  try {
    if (fs.existsSync(to)) {
      notes.kept.push(`kept ${name}: ${path.dirname(to)} already holds it`);
      return false;
    }
    ensureParentDir(to);
    fs.renameSync(from, to);
    return true;
  } catch (err) {
    if (errCode(err) !== "ENOENT") notes.failed.push(`${name}: ${errorMessage(err)}`);
    return false;
  }
}

/** Rebase a migrated prompt's `[image attached: …]` lines onto its new directory: a reference
 * naming a same-stem image sibling of the queue file at the inbox root now names that sibling
 * under `inbox/director/`. Only lines the writer's shape marks as references, and only siblings
 * that actually reached the target directory, are rebased — a hand-typed reference pointing
 * elsewhere is content, as is a body mention of the path; a sibling that could not move leaves
 * its line naming the root path where the file still is. The rewrite is one atomic write, and
 * only when a line changed; a prompt whose file vanished mid-pass reads as null and is left
 * alone. */
function rebaseMigratedImageReferences(movedFile: string, fromDir: string, notes: MigrationPassNotes): void {
  const text = readRegularTextIfExists(movedFile);
  if (text === null) return; // The prompt vanished mid-pass — nothing left to rebase.
  const toDir = path.dirname(movedFile);
  const stem = path.basename(movedFile, ".md");
  const rootDir = path.resolve(fromDir);
  // Line by line, the way movePromptImages rewrites: a whole-text replace would let a body
  // mention of the path — content, not a reference — absorb the substitution and leave the
  // writer's reference line naming a file that has already moved.
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    const referenced = imageReferencePaths(line)[0]; // one line: the writer's shape or content
    if (referenced === undefined) return;
    const resolved = path.resolve(referenced);
    if (path.dirname(resolved) !== rootDir || !isPromptImageSibling(stem, path.basename(resolved))) return;
    const moved = path.join(toDir, path.basename(resolved));
    if (!fs.existsSync(moved)) return; // The sibling stayed at the root; the line still names it.
    lines[i] = line.replace(referenced, moved);
  });
  const out = lines.join("\n");
  if (out === text) return;
  try {
    writeTextAtomic(movedFile, out);
  } catch (err) {
    notes.failed.push(`${path.basename(movedFile)}: image references could not be rebased: ${errorMessage(err)}`);
  }
}

/** Remove and return the oldest queued prompt, or null when empty — including when a
 * concurrent `tumwater prompt --cancel` removes it between listing and reading (or between
 * reading and removal): the module's race policy is that a vanished file is skipped rather
 * than throwing, so the director sees an empty inbox and skips its run instead of failing
 * with a raw ENOENT. When the removal itself hits ENOENT the cancel won after our read —
 * the prompt was cancelled, so it must not be executed: null (skip), never the text we
 * already read. Non-ENOENT errors (e.g. EACCES) are rethrown — they are not a race with a
 * cancel. A caller that must clean the prompt's attachments afterwards (a run's
 * pending-prompt bookkeeping) needs the file's stem too, so dequeueRolePromptEntry also
 * returns the queue file it took, and the prompt's stable id ("Paseo ACP, part 3/10") —
 * parsed from the raw file before the id marker is stripped from the delivered text — for the
 * prompt_taken event and the re-queue that carries the id forward. */
export function dequeueRolePromptEntry(root: string, role: string): { text: string; file: string; promptId: string } | null {
  const oldest = queuedFiles(root, role).find(deliverablePredicate(Date.now()));
  if (!oldest) return null;
  const raw = takeQueuedFile(oldest);
  if (raw === null) return null;
  return { text: stripPromptIdMarker(raw), file: oldest, promptId: promptIdFor(raw, oldest) };
}

/** Remove and return the oldest prompt queued for one role; see dequeueRolePromptEntry. */
export function dequeueRolePrompt(root: string, role: string): string | null {
  return dequeueRolePromptEntry(root, role)?.text ?? null;
}

/** Full text of the oldest prompt queued for one role, read WITHOUT consuming it — the
 * preview seam behind `tumwater role <id>`'s next-prompt view. Same reader, listing order,
 * and race policy as queuedRolePrompts (a file that vanishes mid-listing is skipped, not
 * thrown), but the queue file is never unlinked: a preview can never cost a queued prompt
 * its run, which is the property test/run-prompt.test.ts pins through the preview seam.
 * A missing queue directory reads as null, like dequeueRolePrompt. */
export function peekRolePrompt(root: string, role: string): string | null {
  return queuedRolePrompts(root, role)[0] ?? null;
}

/** Deferred prompts queued for one role whose not-before time is still in the future (now),
 * as `{ count, nextAt }` — the count and the earliest deferred delivery time, or null when
 * nothing is deferred. Reads through the same stat-keyed prompt cache the other listing passes
 * use, so a poll adds no file reads. Not part of the execution order: a deferred prompt is
 * still not deliverable. */
export function deferredRolePrompts(root: string, role: string, now: number): { count: number; nextAt: number } | null {
  let count = 0;
  let nextAt = Infinity;
  for (const e of queuedRolePromptRecords(root, role)) {
    if (typeof e.notBeforeMs === "number" && Number.isFinite(e.notBeforeMs) && e.notBeforeMs > now) {
      count++;
      if (e.notBeforeMs < nextAt) nextAt = e.notBeforeMs;
    }
  }
  if (count === 0) return null;
  return { count, nextAt };
}
