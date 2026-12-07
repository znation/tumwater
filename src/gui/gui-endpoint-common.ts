/**
 * The request-body helpers shared by the dashboard's per-domain POST command modules
 * (gui-prompt-commands, gui-backlog-commands, gui-config-commands, gui-team-commands,
 * gui-operator-commands, and gui-quarantine-commands, all barrelled into
 * gui/gui-endpoint-commands.ts): readPostBody /
 * readRoleBody — the body-discipline-and-role-check pair each mutating handler guards its
 * inputs with — and sendRequestResult, the shared boolean-claiming marker reply. The
 * per-domain `checked*` validators live with their domain's module, not here.
 */
import { requireRole, requireRoleField, requireSha } from "./gui-args.js";
import { readJsonObject, sendJson } from "./gui-http-body.js";
import type { RequestResult } from "../operator/operator-intent.js";
import type http from "node:http";

/** Every POST handler's shared opening: readJsonObject reads the body and — when it is
 * oversized, malformed, or not a JSON object — has already written the 413/400 itself. Its
 * null return therefore means the response is sent and the handler must stop without touching
 * it again; each handler used to restate that contract in its own inline comment, and this is
 * the one home for it. Handlers keep their own `if (!body) return` bail so the stop stays
 * visible in their flow. */
export async function readPostBody(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  example: string,
): Promise<Record<string, unknown> | null> {
  const body = await readJsonObject(req, res, example);
  if (body === null) return null; // 4xx already sent — oversized or not a JSON object
  return body;
}

/** The role-targeting POST handlers' shared prologue: readPostBody (400/413 sent on a null
 * return) plus requireRole's shared role validation (400 sent on a null return), so the
 * wake/abort/prompt-role/pause-role family states the body-discipline-and-role-check pairing
 * once instead of two guard lines per handler. Its null return means the response is already
 * written and the handler must stop; callers keep their own `if (!body) return` bail. Exactly
 * ten call sites — handlePromptRole, handleWake, handleWakeCancel and handleResetCounters
 * (allowMissing, the {} → all-roles default), handleAbort, handlePauseRole,
 * handleRoleNotes, handleRoleLessons, handleRoleLessonRetire, and handleRetire; handlePromptCancel
 * deliberately does not ride it, since its role is optional and validates only when present.
 * Like readShaBody it returns the body plus the validated role, so a caller never casts
 * `body.role` after the check; the role is `string | undefined` only under `allowMissing`,
 * where undefined is the ride-through of a truly absent id. */
export async function readRoleBody(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  example: string,
  root: string,
): Promise<{ body: Record<string, unknown>; role: string } | null>;
export async function readRoleBody(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  example: string,
  root: string,
  allowMissing: true,
): Promise<{ body: Record<string, unknown>; role: string | undefined } | null>;
export async function readRoleBody(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  example: string,
  root: string,
  allowMissing = false,
): Promise<{ body: Record<string, unknown>; role: string | undefined } | null> {
  const body = await readPostBody(req, res, example);
  if (body === null) return null; // 4xx already sent — oversized, malformed, or not an object
  const role = requireRole(root, res, body.role, allowMissing);
  if (role === null) return null; // 400 already sent
  return { body, role };
}

/** The role-field config POST handlers' shared prologue: readPostBody (400/413 sent on a null
 * return) plus requireRoleField's non-blank-string role check (400 sent on a null return) —
 * the pairing the seven role-cap/interval/instances/model/instructions/enable-disable/
 * quiet-hours handlers in gui-config-commands.ts each open with. Unlike readRoleBody it does
 * not validate the id against the catalog: these writers accept an instance id (`feature-2`)
 * and defer the unknown-role check to validateConfig. Its null return means the response is
 * already written and the handler must stop; callers keep their own `if (!input) return` bail. */
export async function readRoleFieldBody(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  example: string,
): Promise<{ body: Record<string, unknown>; role: string } | null> {
  const body = await readPostBody(req, res, example);
  if (body === null) return null; // 4xx already sent — oversized, malformed, or not an object
  const role = requireRoleField(res, body);
  if (role === null) return null; // 400 already sent
  return { body, role };
}

/** The sha-addressed POST handlers' shared prologue: readPostBody (400/413 sent on a null
 * return) plus requireSha's hex-commit-id validation (400 sent on a null return), so the
 * post-review-accept/revert family states the body-discipline-and-sha
 * check pair once instead of two guard lines per handler. Its null return means the response
 * is already written and the handler must stop; callers keep their own `if (!read) return`
 * bail. Exactly two call sites — handleRevert and
 * handlePostReviewAccept — returning the body too so handleRevert can read its optional
 * dryRun; the other caller uses only the sha. A caller that needs neither the body nor
 * the example can read just `{ sha }` from the result. */
export async function readShaBody(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<{ body: Record<string, unknown>; sha: string } | null> {
  const body = await readPostBody(req, res, '{"sha": "1a2b3c4"}');
  if (body === null) return null; // 4xx already sent — oversized, malformed, or not an object
  const sha = requireSha(res, body.sha);
  if (sha === null) return null; // 400 already sent
  return { body, sha };
}

/** Reply for a boolean-claiming marker request (RequestResult): success maps to 200 with its
 * message, refusal to 409 — the request is valid but nothing can act on it, the same conflict
 * reading requestAbort's not-live error uses. /api/restart and /api/abort share it. */
export function sendRequestResult(res: http.ServerResponse, result: RequestResult): void {
  if (!result.ok) {
    sendJson(res, 409, { error: result.error });
    return;
  }
  sendJson(res, 200, { ok: true, message: result.message });
}
