/** The `tumwater:` marker vocabulary for queue-file plumbing (PLANS.md "tumwater prompt --at
 * <duration>" and "Paseo ACP, part 3/10"). A queue file may start with a `tumwater:prompt-id`
 * marker line (every prompt's stable id — the first queue file's stem — see promptIdMarker)
 * followed by, for a deferred prompt, a `tumwater:not-before <iso-utc>` marker line plus a blank
 * line, then the prompt text. Everything downstream treats queue-file text opaquely, so the
 * markers ride in the content and no queue format migrates. Composed by promptIdMarker and
 * notBeforeMarker, parsed by promptIdFromText and notBeforeMs — the writers and parsers live
 * together so format and parser cannot drift. inbox.ts (the prompt-queue store) writes the
 * markers into enqueueRolePrompt's single atomic write and filters on deliverableNow; the
 * display surfaces (prompt-commands.ts, run-prompt.ts, inbox.ts's previews) strip them with
 * stripNotBeforeMarker. */

/** The prompt-id marker line every queue file is born with: `tumwater:prompt-id <id>\n`, the
 * one line above any not-before marker. The id is the first queue file's stem
 * (`<epochMs>-<seq6>-<pid>`, queueFileName's shape); re-queues copy the marker so the id — and
 * with it the observer's thread from "my prompt" to the run that read it — survives the rename.
 * Files an older build queued carry no marker; their id is their own stem (promptIdFor in
 * inbox.ts). */
const PROMPT_ID_PREFIX = "tumwater:prompt-id ";

/** The marker line (no blank separator — the not-before marker below it carries its own) that
 * gives a queue file its stable prompt id. */
export function promptIdMarker(id: string): string {
  return `${PROMPT_ID_PREFIX}${id}\n`;
}

/** A queue file's stable prompt id parsed from its leading marker line, or null when the file
 * carries no writer-shaped marker (an older build's file — its id is its stem) or content that
 * merely starts with the prefix without the writer's one-token-plus-newline shape. */
const PROMPT_ID_MARKER = /^tumwater:prompt-id (\S+)\n/;

/** Parse the prompt-id marker's id, or null. Only the writer's exact shape — one non-blank
 * token then a newline — counts as plumbing, so promptIdFromText, stripPromptIdMarker and
 * stripNotBeforeMarker can never disagree about what is plumbing. */
export function promptIdFromText(text: string): string | null {
  return PROMPT_ID_MARKER.exec(text)?.[1] ?? null;
}

/** The queue-file text without its prompt-id marker — the content shape the store's read
 * paths (dequeue, listing) hand consumers: the id is plumbing, so no dequeued text, preview or
 * list ever shows it, while the not-before marker (when present) rides on exactly as it always
 * has. Plumbing paths that must parse the id (cancel, reorder, edit, the take itself) read the
 * raw text before this strip. */
export function stripPromptIdMarker(text: string): string {
  return text.replace(PROMPT_ID_MARKER, "");
}

/** The marker line a deferred prompt's queue file starts with. */
const NOT_BEFORE_PREFIX = "tumwater:not-before ";

/** The marker line (plus the blank separator) that defers a queue file to `at` epoch ms.
 * enqueueRolePrompt composes it in the same single atomic write that births the queue file. */
export function notBeforeMarker(at: number): string {
  return `${NOT_BEFORE_PREFIX}${new Date(at).toISOString()}\n\n`;
}

/** The exact stamp shape notBeforeMarker writes — Date.prototype.toISOString()'s
 * `YYYY-MM-DDTHH:MM:SS.sssZ`. Only a marker carrying the writer's full shape — the stamp line
 * plus the blank separator notBeforeMarker appends — counts as plumbing; anything else
 * after the prefix is the prompt's own content (e.g. a queued prompt that begins with a
 * marker-like line asking a role to fix the marker itself, or a hand-edited file that lost
 * the blank line), not a deferral. The stamp and separator are checked together so this
 * parser and stripNotBeforeMarker — which strips exactly this shape — can never disagree
 * about what is plumbing. */
const NOT_BEFORE_MARKER = /^(?:tumwater:prompt-id \S+\n)?tumwater:not-before (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)\n\n/;

/** A queued prompt's not-before time (epoch ms) parsed from the marker at the top of its
 * queue-file text, or null when the prompt carries no marker or a malformed one. Only the
 * writer's exact marker shape (NOT_BEFORE_MARKER — stamp line plus blank separator) reads as
 * a marker, so operator content that merely starts with the prefix stays content; an ISO
 * stamp that fails to parse reads as null (deliverable) so a hand-edited file can never
 * strand a prompt forever. A past or present stamp reads as itself — deliverable now, like
 * null. */
export function notBeforeMs(text: string): number | null {
  const m = NOT_BEFORE_MARKER.exec(text);
  if (!m) return null;
  const stamp = Date.parse(m[1] ?? "");
  return Number.isNaN(stamp) ? null : stamp;
}

/** The prompt text without its plumbing markers — the operator-facing shape (the CLI
 * list's text, the previews, the text a run receives): the prompt-id and not-before markers are
 * plumbing, not content, so no display surface or run sees them. A text without the writer's
 * marker shapes passes through unchanged. */
export function stripNotBeforeMarker(text: string): string {
  // Only writer-shaped markers (the same shapes notBeforeMs and promptIdFromText accept) are
  // plumbing: a prompt whose own first line merely starts with a prefix passes through whole.
  let out = text.replace(PROMPT_ID_MARKER, "");
  // After the id marker falls away the not-before marker (if any) is at the top again, so the
  // writer-shaped NOT_BEFORE_MARKER match still holds.
  if (notBeforeMs(out) !== null) out = out.replace(NOT_BEFORE_MARKER, "");
  return out;
}

/** Deliverable now from an already-parsed not-before time (notBeforeMs): no marker (`null`),
 * or its time has arrived. The one home for the predicate's `at === null || at <= now` body,
 * shared by deliverableNow (which parses the text first) and the two callers that already
 * hold the parsed value — inbox.ts's queuedRolePrompts and status-data.ts's per-role inbox
 * count — instead of re-spelling the comparison. */
export function deliverableAt(at: number | null, now: number): boolean {
  return at === null || at <= now;
}

/** Deliverable now: parse the queue-file text's not-before marker, then apply deliverableAt.
 * The predicate the text-reading deliverability filters (dequeue, peek) share. */
export function deliverableNow(text: string, now: number): boolean {
  return deliverableAt(notBeforeMs(text), now);
}
