/**
 * The dashboard's POST prompt-queueing command handlers (barrelled into
 * gui/gui-endpoint-commands.ts, which routes to them from src/gui/gui-routes.ts): prompt,
 * prompt-role, prompt-cancel, prompt-edit, prompt-top, and prompt-bottom — the
 * `checkedPromptImages` / `checkedPromptDefer` / `checkedPromptFields` validators they share
 * ride with them. Each handler adapts HTTP onto the domain work one layer down (inbox-submit,
 * inbox-cancel, inbox-edit, inbox-top, operator-intent) and touches no socket beyond its own `res`.
 */
import { submitPrompt } from "../inbox/inbox-submit.js";
import { imagePromptGuidance } from "../inbox/inbox-submit.js";
import { promptImagesProblem, type PromptImageInput } from "../inbox/inbox-attachments.js";
import { promptPreview } from "../inbox/inbox.js";
import { cancelQueuedFile } from "../inbox/inbox-cancel.js";
import { editQueuedFile, type PromptDeferralEdit } from "../inbox/inbox-edit.js";
import { bottomQueuedFile, topQueuedFile, type FileMoveOutcome } from "../inbox/inbox-top.js";
import { durationLabel, durationSlipClause, parseDurationMs } from "../text/duration.js";
import { PAUSE_FOR_MAX_MS, submitRolePromptAndWake } from "../operator/operator-intent.js";
import { DIRECTOR_ROLE } from "../roles/roles.js";
import { requireQueueFileName, requireRole, requirePromptText } from "./gui-args.js";
import { badRequest, OK_GONE, outcomeOrBadRequest, sendJson } from "./gui-http-body.js";
import { gotSuffix, joinParts } from "../text/text.js";
import { readPostBody, readRoleBody } from "./gui-endpoint-common.js";
import type http from "node:http";

/** Handle POST /api/prompt: queue a director prompt. An over-long prompt
 * (DIRECTOR_PROMPT_MAX_CHARS) is a user-input error, not a server fault: the shared length
 * rule answers 400 — an unexpected submit failure (EACCES) still reaches the server's outer
 * catch as the 500 its gui-server-transport test pins. An optional images array (the composer's
 * dropped/pasted attachments) is validated before anything is queued: a bad image — wrong
 * extension, too many, undecodable, oversized — answers 400 naming the rule, with no queue
 * file and no image written. */
export async function handlePrompt(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const body = await readPostBody(req, res, '{"text": "..."}');
  if (!body) return;
  const fields = checkedPromptFields(res, body);
  if (!fields) return;
  submitPrompt(root, fields.text, fields.images, fields.notBeforeMs);
  sendJson(res, 200, { ok: true });
}

/** The images field of a prompt endpoint's body, validated before anything touches the disk.
 * Three outcomes, deliberately distinct: `undefined` — no images field, a text-only submit,
 * continue without attachments; an array — the field was present and valid, attach it (a
 * present-but-empty array is fine and saves nothing); `null` — the field was present and
 * invalid, the 400 naming the rule is already sent, stop. The absent and invalid cases must
 * not share a value: a text-only POST is the common path and must proceed. */
function checkedPromptImages(res: http.ServerResponse, body: Record<string, unknown>): PromptImageInput[] | undefined | null {
  if (body.images === undefined) return undefined;
  const problem = promptImagesProblem(body.images);
  if (problem) {
    badRequest(res, problem);
    return null;
  }
  return body.images as PromptImageInput[];
}

/** The defer field of a prompt endpoint's body, validated before anything touches the disk.
 * Three outcomes, deliberately distinct like checkedPromptImages: `undefined` — no defer
 * field, a prompt that runs as soon as its turn comes; a number — the epoch ms the prompt is
 * deliverable from (`Date.now() + ms`); `null` — the field was present but not a duration
 * this grammar accepts, or its duration is over the 90d cap, and the 400 naming the rule is
 * already sent, so stop. The grammar is text/duration.ts's parseDurationMs — the same one
 * `tumwater prompt --at` and `pause --for` accept — so a deferral spelled here computes the
 * same `tumwater:not-before` marker the CLI writes. */
function checkedPromptDefer(res: http.ServerResponse, body: Record<string, unknown>): number | undefined | null {
  if (body.defer === undefined) return undefined;
  const ms = typeof body.defer === "string" ? parseDurationMs(body.defer) : null;
  if (ms === null) {
    badRequest(
      res,
      `defer needs a duration like 45s, 90m, 1h30m, or 2d${gotSuffix(body.defer)}${durationSlipClause(
        typeof body.defer === "string" ? body.defer : "",
      )}`,
    );
    return null;
  }
  if (ms > PAUSE_FOR_MAX_MS) {
    badRequest(res, `defer is capped at ${durationLabel(PAUSE_FOR_MAX_MS)}${gotSuffix(body.defer)}`);
    return null;
  }
  return Date.now() + ms;
}

/** The prompt endpoints' shared body tail: requirePromptText (400 on a null return) then
 * checkedPromptImages then checkedPromptDefer (400 on a null return from either), so
 * /api/prompt and /api/prompt-role read the same three fields in the same order and a body
 * wrong in several still answers the text problem first. Null means a 400 is already sent;
 * callers keep their own `if (!fields) return` bail. */
function checkedPromptFields(
  res: http.ServerResponse,
  body: Record<string, unknown>,
  role: string = DIRECTOR_ROLE,
): { text: string; images: PromptImageInput[] | undefined; notBeforeMs: number | undefined } | null {
  const text = requirePromptText(res, body, role);
  if (text === null) return null;
  const images = checkedPromptImages(res, body);
  if (images === null) return null;
  const notBeforeMs = checkedPromptDefer(res, body);
  if (notBeforeMs === null) return null;
  return { text, images, notBeforeMs };
}

/** The GUI prompt handlers' shared image-input gate (plans/image-input.md "Attachments",
 * part 5/5): when the body carries images, refuse (400) an attachment the target role
 * cannot read and that no tier reroutes — the same gate submitRolePrompt enforces, surfaced
 * as a user-input error rather than the server's 500 — and return the notice a blinder's
 * reroute should flash, or "" when there is nothing to say (image-less, or a rerouted role).
 * Callers answer 400 and stop when it returns null. The role-queue submit and file-edit
 * handlers share this one gate so their refusal text cannot drift from each other's. */
function promptImageGate(
  res: http.ServerResponse,
  root: string,
  role: string,
  hasImages: boolean,
): string | null {
  if (!hasImages) return "";
  const guidance = imagePromptGuidance(root, role);
  if (guidance.refusal) {
    badRequest(res, guidance.refusal);
    return null;
  }
  return guidance.notice ?? "";
}

/** Handle POST /api/prompt-role: queue a prompt for one role — the dashboard's per-row
 * prompt affordance submits here, calling the same path `tumwater prompt --role <id>` uses
 * (submitRolePrompt enqueues into that role's own queue and logs under it, then a single-role
 * wake brings the live role in within one poll; the wake message rides back for the flash).
 * The role validates exactly like /api/transcript (the shared requireRole wording), and the
 * body discipline is /api/prompt's: readJsonObject → 400 malformed/non-object, 413 oversized,
 * text a non-empty string within the shared length rule → 400 otherwise — plus the same
 * optional images array and its validate-before-anything-is-written discipline. */
export async function handlePromptRole(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const read = await readRoleBody(req, res, '{"role": "feature", "text": "..."}', root);
  if (!read) return;
  const { body, role } = read;
  const fields = checkedPromptFields(res, body, role);
  if (!fields) return;
  // Image-input submit gate (plans/image-input.md "Attachments", part 5/5): an attachment the
  // target role cannot read (and that no tier reroutes) answers 400 naming the fix before
  // anything is queued — the same gate submitRolePrompt enforces, surfaced as a user-input
  // error rather than the server's 500. A role that reroutes a blind read is not refused; its
  // notice rides in the confirmation the composer flashes.
  const notice = promptImageGate(res, root, role, (fields.images?.length ?? 0) > 0);
  if (notice === null) return;
  const message = joinParts(
    [
      submitRolePromptAndWake(root, role, fields.text, fields.images, fields.notBeforeMs),
      notice,
    ],
    "\n",
  );
  sendJson(res, 200, { ok: true, message });
}

/** The file-addressed prompt handlers' shared role+file prologue: the optional role (400 on
 * a present-but-invalid one, absent defaulting to the director's queue) and the queue-file
 * name (400 on a bad one) validate exactly like /api/transcript and /api/prompt-cancel,
 * with nothing read on disk, and return the resolved role and file — or null when a 400 was
 * sent (the caller stops). handlePromptCancel, handlePromptEdit, handlePromptTop and
 * handlePromptBottom state the guard-plus-default pair once here instead of at each call site,
 * so the four endpoints cannot drift on which role or file they accept. */
function promptFileTarget(
  body: Record<string, unknown>,
  res: http.ServerResponse,
  root: string,
): { role: string; file: string } | null {
  const role = body.role === undefined ? DIRECTOR_ROLE : requireRole(root, res, body.role);
  if (role === null || role === undefined) return null;
  const file = requireQueueFileName(res, body.file);
  if (file === null) return null;
  return { role, file };
}

/** Handle POST /api/prompt-cancel: retract one queued prompt addressed by its queue file —
 * the dashboard's per-row cancel affordance, the file-addressed twin of the CLI's
 * position-addressed `prompt --cancel`. The role is optional (absent cancels from the
 * director's queue) and validates exactly like /api/transcript; a file name failing the
 * shared requireQueueFileName guard is a user-input error answered 400 with
 * nothing touched on disk. A vanished file answers 200 { status: "gone" } — the role already
 * dequeued the prompt, which is data for the flash line, not a server fault. Same body
 * discipline as /api/prompt (readJsonObject → 400 malformed/non-object, 413 oversized). */
export async function handlePromptCancel(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const body = await readPostBody(req, res, '{"role": "feature", "file": "<stamp>-<seq>-<pid>.md"}');
  if (!body) return;
  const target = promptFileTarget(body, res, root);
  if (target === null) return;
  const outcome = cancelQueuedFile(root, target.role, target.file);
  sendJson(
    res,
    200,
    outcome.status === "cancelled"
      ? { ok: true, status: "cancelled", preview: promptPreview(outcome.text) }
      : OK_GONE,
  );
}

/** The deferral an edit applies, from its body's `defer` field (the CLI's `prompt --edit --at`
 * rule): "now" delivers the prompt at once, a duration re-defers it, and no field keeps the
 * queued prompt's deferral. The field is validated by checkedPromptDefer, so `defer` here is
 * either absent, "now", or a duration. */
function editDeferralOf(body: Record<string, unknown>, notBeforeMs: number | undefined): PromptDeferralEdit | undefined {
  if (body.defer === "now") return { mode: "deliver" };
  if (notBeforeMs === undefined) return undefined;
  return { mode: "defer", atMs: notBeforeMs };
}

/** The edit reply's `notBefore`, present only when the body carried `defer` (deferral is then
 * defined): the epoch ms a re-deferred prompt delivers from, or null for "now". */
function editNotBefore(deferral: PromptDeferralEdit | undefined): { notBefore?: number | null } {
  if (deferral === undefined) return {};
  return { notBefore: deferral.mode === "defer" ? deferral.atMs : null };
}

/** Handle POST /api/prompt-edit: rewrite one queued prompt addressed by its queue file — the
 * dashboard's per-row edit affordance, the file-addressed twin of the CLI's position-addressed
 * `prompt --edit`. The role is optional (absent edits the director's queue) and validates
 * exactly like /api/prompt-cancel; a file name failing the shared requireQueueFileName
 * guard is a user-input error answered 400 with nothing touched on disk. Text
 * and images validate through the same checkedPromptFields /api/prompt and /api/prompt-role
 * use; editQueuedFile throws for a bad name or an over-cap text — both user-input errors
 * answered 400 (a filesystem failure reads as 400 like handleConfigSet's failed write). An
 * optional `defer` field follows the CLI's `--at` rule: a duration re-defers the queued prompt,
 * "now" delivers it at once, and no field keeps its deferral; an edit that carried `defer`
 * answers with `notBefore` (epoch ms, or null for "now"). A
 * vanished file answers 200 { ok: true, status: "gone" } — the role already dequeued the
 * prompt, which is data for the flash line, not a server error; an edit answers 200 with the
 * old and new operator-facing text the client flashes. Same body discipline as /api/prompt
 * (readJsonObject → 400 malformed/non-object, 413 oversized). */
export async function handlePromptEdit(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const body = await readPostBody(req, res, '{"role": "qa", "file": "<stamp>.md", "text": "..."}');
  if (!body) return;
  const target = promptFileTarget(body, res, root);
  if (target === null) return;
  // "now" is not a duration: strip it before the shared validator, which would 400 on it.
  const { defer: _defer, ...fieldBody } = body;
  const fields = checkedPromptFields(res, body.defer === "now" ? fieldBody : body, target.role);
  if (!fields) return;
  const deferral = editDeferralOf(body, fields.notBeforeMs);
  // Image-input gate (plans/image-input.md "Attachments", part 5/5): an image edited into
  // the queued prompt answers 400 naming the fix when the target role cannot read it (and no
  // tier reroutes it) — the same gate submitRolePrompt enforces — before anything is written.
  // The edit handler does not flash a reroute notice, so it ignores the helper's return.
  if (promptImageGate(res, root, target.role, (fields.images?.length ?? 0) > 0) === null) return;
  const outcome = outcomeOrBadRequest(res, () => editQueuedFile(root, target.role, target.file, fields.text, fields.images, deferral));
  if (outcome === null) return;
  sendJson(
    res,
    200,
    outcome.status === "edited"
      ? { ok: true, status: "edited", oldText: outcome.oldText, newText: outcome.newText, ...editNotBefore(deferral) }
      : OK_GONE,
  );
}

/** The shared body of /api/prompt-top and /api/prompt-bottom, which differ only in the mover
 * they run: the same role+file prologue (promptFileTarget), the same 400 for a mover that
 * throws (outcomeOrBadRequest), and one reply shape — the mover's `topped`/`bottomed` status
 * with its preview, the no-op `already_first`/`already_last`, or OK_GONE for a file the role
 * already dequeued — so the two endpoints cannot drift on the guards or the reply. */
async function respondPromptMove(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  root: string,
  move: (root: string, role: string, file: string) => FileMoveOutcome,
): Promise<void> {
  const body = await readPostBody(req, res, '{"role": "qa", "file": "<stamp>.md"}');
  if (!body) return;
  const target = promptFileTarget(body, res, root);
  if (target === null) return;
  const outcome = outcomeOrBadRequest(res, () => move(root, target.role, target.file));
  if (outcome === null) return;
  sendJson(
    res,
    200,
    "preview" in outcome
      ? { ok: true, status: outcome.status, preview: outcome.preview }
      : outcome.status === "gone"
        ? OK_GONE
        : { ok: true, status: outcome.status },
  );
}

/** Handle POST /api/prompt-top: move one queued prompt to the head of its role's queue,
 * addressed by its queue file — the dashboard's per-row Move to top affordance, the
 * file-addressed twin of the CLI's position-addressed `prompt --top`. The role is optional
 * (absent moves in the director's queue) and validates exactly like /api/prompt-cancel; a
 * file name failing the shared requireQueueFileName guard is a user-input error answered
 * 400 with nothing touched on disk. A vanished file answers 200 { status: "gone" } and the
 * queue head answers 200 { status: "already_first" } — both data for the flash line, not
 * server faults, so a stale poll can never reorder the wrong prompt. Same body discipline
 * as /api/prompt (readJsonObject → 400 malformed/non-object, 413 oversized). */
export async function handlePromptTop(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  return respondPromptMove(req, res, root, topQueuedFile);
}

/** Handle POST /api/prompt-bottom: move one queued prompt to the back of its role's queue,
 * addressed by its queue file — the dashboard's per-row Move to back affordance, the
 * file-addressed twin of the CLI's position-addressed `prompt --bottom`. The body, role and
 * file guards, and the 400 for a bad name, are handlePromptTop's. A vanished file answers 200
 * { status: "gone" } and the queue's last prompt answers 200 { status: "already_last" }, both
 * data for the flash line rather than server faults. */
export async function handlePromptBottom(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  return respondPromptMove(req, res, root, bottomQueuedFile);
}
