/**
 * The request-argument validators behind the dashboard's /api endpoints (gui/gui-endpoints.ts's
 * GET handlers and gui/gui-endpoint-commands.ts's POST handlers call them): role-targeting role
 * validation, integer query parsing, the report
 * endpoints' days window, and the body-field checks the paired operator endpoints
 * (/api/prompt and /api/prompt-role, /api/pause and /api/pause-role) must answer with
 * identical 400 wording. Pure
 * HTTP-argument adaptation — each helper either returns the parsed value or sends the 400
 * itself and returns null/false, so a handler is one guard line per argument.
 */
import { knownRoleIdsCached, loadConfigSafe } from "../config/config.js";
import { EDITABLE_CONFIG_KEYS } from "../config/config-editable-keys.js";
import { REPORT_DEFAULT_DAYS, REPORT_MAX_DAYS } from "../events/event-window.js";
import { promptLengthProblem } from "../inbox/inbox-submit.js";
import { queueFileNameProblem } from "../inbox/inbox-cancel.js";
import { allRoleIds, DIRECTOR_ROLE } from "../roles/roles.js";
import { oneOfMessage, typoSuffix } from "../text/suggest.js";
import { decimalSlipClause, gotSuffix, parseNonNegativeInt, parsePositiveInt, splitCommaListUnique } from "../text/text.js";
import { badRequest, sendJson } from "./gui-http-body.js";
import type http from "node:http";

/** The role ids a role-targeting endpoint accepts: when tumwater.json parses, catalog +
 * customRoles (knownRoleIds); a transiently broken file falls back to the built-in catalog
 * rather than refusing every id — the rule config.knownRoleIdsCached owns. Shared by
 * /api/transcript and the two operator endpoints so their validation and 400 wording cannot
 * drift. */
export function validRoleIds(root: string): string[] {
  return knownRoleIdsCached(root);
}

/** The all-roles default of the dashboard's write-side operator endpoints (POST /api/wake and
 * /api/reset-counters with a `{}` body): the ids tumwater.json's `roles` section names — the base
 * ids, never their instance ids — which is exactly what `tumwater wake` targets with no `--role`
 * (cli-operator-commands.ts's targetRoles; bare `tumwater reset-counters` adds the runner ids).
 * A marker naming a base role reaches every instance of it when the team is live
 * (operator-requests.ts's roleRequestTargets matches on baseRole), and an immediate wake also
 * clears each named id's state file — so listing the extras there would only create sleep state
 * for runners that never ran. Unlike validRoleIds this is deliberately the WRITER's list, not the
 * read-only accepted-id list; a broken tumwater.json has no configured list to write, so it
 * answers with the built-in catalog (loadConfigSafe, never a throw out of the endpoint). */
export function configuredRoleIds(root: string): string[] {
  const { config } = loadConfigSafe(root);
  return config ? Object.keys(config.roles) : allRoleIds();
}

/** Validate one request's role-targeting role against validRoleIds and return the validated id —
 * the role twin of requireQueueFileName below, and the same validated-value-or-null shape
 * requireSha and intQuery use, so a caller never casts the id after the check. A miss sends the
 * shared 400 and returns null: an absent id reads "role required (valid ids: …)" — unless
 * `allowMissing`, the wake endpoint's `{}` → all-roles default, which only a truly absent
 * `undefined` may ride (returning undefined, never null); an explicit null is always rejected —
 * and a present-but-unknown one reads "unknown role X (valid ids: …)", with a "did you mean"
 * hint when the id is a string and a near miss of a valid one (text/suggest.ts's typoSuffix —
 * the same hint unknownRoleMessage arms the CLI's unknown-role errors with, so both surfaces
 * correct the same typos). /api/transcript and the wake/abort operator endpoints share it so
 * their validation and 400 wording cannot drift. */
export function requireRole(
  root: string,
  res: http.ServerResponse,
  role: unknown,
  allowMissing = false,
): string | undefined | null {
  // The all-roles default rides only a truly absent id — check it first, so the wake path
  // (allowMissing with `{}`) never computes the id list it will not validate against.
  if (role === undefined && allowMissing) return undefined;
  const validIds = validRoleIds(root);
  if (role === undefined || role === null) {
    badRequest(res, `role required (valid ids: ${validIds.join(", ")})`);
    return null;
  }
  if (typeof role !== "string" || !validIds.includes(role)) {
    badRequest(res, `unknown role ${JSON.stringify(role)} (valid ids: ${validIds.join(", ")})${
      typeof role === "string" ? typoSuffix(role, validIds) : ""
    }`);
    return null;
  }
  return role;
}

/** The boolean form of requireRole above — whether the request should stop (a 400 was sent) —
 * for the guard sites that need no validated value: roleListQuery, and the clear-arm guards
 * gui-config-commands passes to writeRoleJsonKey. Same wording, same allowMissing rule. */
export function rejectBadRole(root: string, res: http.ServerResponse, role: unknown, allowMissing = false): boolean {
  return requireRole(root, res, role, allowMissing) === null;
}

/** Parse the GET endpoints' `?role=` comma-separated list (each id trimmed, deduplicated, and
 * validated by rejectBadRole; an empty list or unknown id → 400). Returns undefined when
 * `role` is absent and null once a 400 is sent. Shared by /api/diff and the report endpoints'
 * reportScope so the role-list rule cannot drift between them. */
export function roleListQuery(q: URLSearchParams, res: http.ServerResponse, root: string): string[] | undefined | null {
  const raw = q.get("role");
  if (raw === null) return undefined;
  const roles = splitCommaListUnique(raw);
  if (roles.length === 0) {
    rejectBadRole(root, res, raw);
    return null;
  }
  for (const r of roles) if (rejectBadRole(root, res, r)) return null;
  return roles;
}

/** Validate one request's file-addressed queue name (a queued prompt's basename) through
 * inbox-cancel.ts's queueFileNameProblem: return the validated name, or null once the reason
 * has been sent as the shared 400 — the file twin of rejectBadRole above, and the same
 * validated-value-or-null shape requireSha and intQuery use, so a caller never casts the
 * name after the check. The file-addressed endpoints (/api/prompt-text, /api/prompt-cancel,
 * /api/prompt-edit) share it so their validation and 400 wording cannot drift. */
export function requireQueueFileName(res: http.ServerResponse, name: unknown): string | null {
  const problem = queueFileNameProblem(name);
  if (problem !== null) {
    badRequest(res, problem);
    return null;
  }
  // queueFileNameProblem's null answer already proves `name` a string (its first check is
  // `typeof name !== "string"`), but TypeScript cannot see that through the checker, so the
  // narrowing re-derives it rather than casting the unvalidated parameter.
  return typeof name === "string" ? name : null;
}

/** Pull a required `sha` commit id out of a POST body by the rule the History revert, the
 * merge-queue cancel/top, and the post-review accept endpoints share: a value that is not a
 * 4-64 hex-digit commit id (so never a flag or a ref name) is refused as a 400 naming the
 * value. Returns the validated commit id, or null once the 400 is sent — the body-sha twin of
 * requireStringField / requirePausedFlag, so the four operators' validation and 400 wording
 * cannot drift. */
export function requireSha(res: http.ServerResponse, sha: unknown): string | null {
  if (typeof sha === "string" && /^[0-9a-f]{4,64}$/i.test(sha)) return sha;
  badRequest(res, `"sha" must be a hex commit id of 4-64 digits${gotSuffix(sha)}`);
  return null;
}

/** Read an integer query parameter with the GUI's established discipline for an explicit
 * count: absent → `fallback` (or, when no fallback is given, the parameter is required and
 * its absence is its own 400 — "<name> required"); present but not a plain decimal integer
 * of the requested kind → 400 with the shared wording ("<name> must be a … integer (got
 * …)"), carrying the same decimalSlipClause hint the CLI's count/position/port parsers
 * append, so a GUI operator sees which slip named their value. The transcript's n,
 * the backlog's index, and history's n all ride it, so their 400 wording and their
 * absent-vs-malformed split cannot drift. windowDays deliberately
 * does not come through here — a report URL typo degrades to the default window instead of
 * erroring. Returns the parsed value, or null once the 400 is sent. */
export function intQuery(
  q: URLSearchParams,
  res: http.ServerResponse,
  name: string,
  kind: "positive" | "non-negative",
  fallback?: number,
): number | null {
  const raw = q.get(name);
  if (raw === null) {
    if (fallback !== undefined) return fallback;
    badRequest(res, `${name} required`);
    return null;
  }
  const parsed = kind === "positive" ? parsePositiveInt(raw) : parseNonNegativeInt(raw);
  if (parsed === null) {
    sendJson(
      res,
      400,
      {
        error: `${name} must be a ${kind === "positive" ? "positive" : "non-negative"} integer${gotSuffix(raw)}${decimalSlipClause(raw, kind)}`,
      },
    );
    return null;
  }
  return parsed;
}

/** Clamp a parsed count into 1..max: the bound every GUI count query (`n`, `days`) applies after
 * its parse, so a request never asks for zero or more than the endpoint's cap. */
export function clampCount(n: number, max: number): number {
  return Math.min(max, Math.max(1, n));
}

/** The window both report endpoints serve, from ?days=N on the request. One exact rule,
 * shared so /api/report and /api/failures cannot drift: missing or non-decimal →
 * REPORT_DEFAULT_DAYS, out-of-range clamped to 1..REPORT_MAX_DAYS (the same bounds the CLI's
 * --days enforces, shared in report.ts) — never an error (a URL typo must degrade to the
 * default window, deliberately unlike handleTranscript's parsePositiveInt→400 idiom).
 * "Non-decimal" is the shared plain-digit rule (text.parseNonNegativeInt):
 * hex/scientific/signed/padded spellings are not counts and get the default instead of a
 * coerced value — raw Number.parseInt would read "1e3" as 1, "0x10" as 0, and "-5" as -5. */
export function windowDays(q: URLSearchParams): number {
  const n = parseNonNegativeInt(q.get("days") ?? "");
  return n === null ? REPORT_DEFAULT_DAYS : clampCount(n, REPORT_MAX_DAYS);
}

/** Pull the prompt text out of a prompt endpoint's body — the shared validator for
 * /api/prompt and /api/prompt-role, which must reject a non-string, blank, or over-long text
 * with the same 400 wording: both dashboards' prompt bars sit behind the same length rule
 * (inbox-submit.ts's promptLengthProblem) and a retried request must get identical answers from
 * either surface. Returns the validated text, or null once the 400 is sent. */
export function requirePromptText(
  res: http.ServerResponse,
  body: Record<string, unknown>,
  role: string = DIRECTOR_ROLE,
): string | null {
  const text = body.text;
  if (typeof text !== "string") {
    sendJson(
      res,
      400,
      { error: `text must be a string${gotSuffix(text)}` },
    );
    return null;
  }
  if (!text.trim()) {
    badRequest(res, "text required");
    return null;
  }
  const tooLong = promptLengthProblem(text, role);
  if (tooLong) {
    badRequest(res, tooLong);
    return null;
  }
  return text;
}

/** Pull the required, non-blank `?grep=<text>` off a URL query and return it trimmed — the shared
 * 400 (`grep required`) for the two body-match search endpoints (/api/backlog-match and
 * /api/reviews-match), so both dashboard cards answer identically on a missing or blank grep.
 * The optional-grep readers (handleTranscript, runPayload) deliberately stay out: blank grep
 * filters nothing there. Returns the needle, or null once the 400 is sent. */
export function requireGrep(q: URLSearchParams, res: http.ServerResponse): string | null {
  const needle = (q.get("grep") ?? "").trim();
  if (needle === "") {
    badRequest(res, "grep required");
    return null;
  }
  return needle;
}

/** Parse and cap a dashboard `?sinceMs=` trailing-window length. The caller branches on the
 * parameter's presence, so only a present one reaches here: the value rides intQuery's
 * positive-integer rule (malformed → the shared 400), and a value above `maxMs` is a 400 built
 * by `overCap` rather than a silent clamp — an explicit window typo must not shrink to some
 * other window. Shared by the report endpoints (through reportSinceMs, event-window.ts's
 * REPORT_SINCE_MAX_MS and its "must be between 1 and …" wording) and /api/history
 * (LOGS_SINCE_MAX_MS, the CLI's "is capped at …" wording), so the parse-and-cap discipline
 * cannot drift between them; each caller keeps its own wording through `overCap`. Returns the
 * parsed length, or null once the 400 is sent. */
export function sinceMsQuery(
  q: URLSearchParams,
  res: http.ServerResponse,
  maxMs: number,
  overCap: (sinceMs: number) => string,
): number | null {
  const sinceMs = intQuery(q, res, "sinceMs", "positive");
  if (sinceMs === null) return null;
  if (sinceMs > maxMs) {
    badRequest(res, overCap(sinceMs));
    return null;
  }
  return sinceMs;
}

/** Parse the report, failures, history and logs endpoints' optional `?untilMs=` window end — how
 * long ago a `sinceMs` window stops, the twin of the CLI's `--until`. Absent → undefined (the
 * window ends now). Present without a `sinceMs` → 400 (the CLI's "--until requires --since"),
 * so the count and day shapes never ignore it silently; otherwise the value rides intQuery's
 * positive-integer rule, and one not shorter than `sinceMs` is a 400 (the CLI's "must be
 * shorter than --since"; sinceMs is already capped, so this bounds untilMs too). Returns the
 * parsed length, undefined when absent, or null once the 400 is sent. */
export function untilMsQuery(
  q: URLSearchParams,
  res: http.ServerResponse,
  sinceMs: number | undefined,
): number | undefined | null {
  if (q.get("untilMs") === null) return undefined;
  if (sinceMs === undefined) {
    badRequest(res, "untilMs requires sinceMs (it ends a sinceMs window that long ago)");
    return null;
  }
  const untilMs = intQuery(q, res, "untilMs", "positive");
  if (untilMs === null) return null;
  if (untilMs >= sinceMs) {
    badRequest(res, `untilMs (${untilMs}) must be shorter than sinceMs (${sinceMs})`);
    return null;
  }
  return untilMs;
}

/** Pull the required curated config key out of a config endpoint's body — the shared validator
 * for /api/config-set and /api/config-unset, which must reject a missing or uncurated key with
 * the same 400 wording: the panel's reach stays exactly EDITABLE_CONFIG_KEYS, and the browser and
 * a retried request must get identical answers from both surfaces. An absent key reads as no
 * value (the gotSuffix convention: append only a value the request actually carried). Returns
 * the validated key, or null once the 400 is sent. */
export function requireConfigKey(
  res: http.ServerResponse,
  body: Record<string, unknown>,
): string | null {
  const key = body.key;
  if (typeof key !== "string" || !(EDITABLE_CONFIG_KEYS as readonly string[]).includes(key)) {
    badRequest(res, `key ${oneOfMessage(EDITABLE_CONFIG_KEYS)(key)}`);
    return null;
  }
  return key;
}

/** Pull the required, non-blank string `role` out of a config POST body — the shared 400
 * (`role required`) for the role-cap, min-run-interval, instances, model, instructions,
 * role-enable/disable, and quiet-hours handlers in gui-config-commands.ts. Returns the role
 * as sent (untrimmed, not yet validated against the role list), or null once the 400 is sent. */
export function requireRoleField(res: http.ServerResponse, body: Record<string, unknown>): string | null {
  const role = body.role;
  if (typeof role !== "string" || role.trim() === "") {
    badRequest(res, "role required");
    return null;
  }
  return role;
}

/** Pull a required string field out of a POST body — the shared 400 for the editors whose body
 * carries a full replacement text that may be "" to clear it (role instructions, quiet-hours
 * window, role notes, the brief, and the model handler's optional provider/model/thinking
 * fields). `meaning` completes the message after the em dash. Returns the string as sent, or
 * null once the 400 is sent. */
export function requireStringField(
  res: http.ServerResponse,
  body: Record<string, unknown>,
  key: string,
  meaning: string,
): string | null {
  const value = body[key];
  if (typeof value !== "string") {
    badRequest(res, `"${key}" must be a string — ${meaning}${gotSuffix(value)}`);
    return null;
  }
  return value;
}

/** Pull a present field out of a POST body — the shared 400 (`<key> required`) for the config
 * editors that screen the value themselves (a check* rule, or a null/blank clear path), so
 * presence is all this guard decides. Returns the field as sent, or undefined once the 400 is
 * sent: a JSON body never carries undefined, so undefined can only mean that path, while a
 * present null is a value the caller's own screen reads. */
export function requireField(
  res: http.ServerResponse,
  body: Record<string, unknown>,
  key: string,
): unknown {
  const value = body[key];
  if (value === undefined) {
    badRequest(res, `${key} required`);
  }
  return value;
}

/** Pull the required `paused` boolean out of a pause endpoint's body — the shared validator
 * for /api/pause and /api/pause-role, which must reject a missing or non-boolean target state
 * with the same 400 wording: the target state is explicit (`paused: true|false`), so a retried
 * request is idempotent only if both surfaces agree on what counts as an explicit state.
 * Returns null once the 400 is sent. */
export function requirePausedFlag(res: http.ServerResponse, body: Record<string, unknown>): boolean | null {
  const value = body.paused;
  if (typeof value !== "boolean") {
    sendJson(
      res,
      400,
      { error: `paused must be a boolean${gotSuffix(value)}` },
    );
    return null;
  }
  return value;
}
