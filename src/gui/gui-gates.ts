/** The dashboard's pre-routing gates: the DNS-rebinding Host check, the shared-token gate,
 * and the cross-origin POST check — the refusal sequence `startGui` runs before dispatch,
 * one gate ahead of every route. Exported helpers (parseRequestTarget, guiBindHost,
 * loopbackHostAllowed, refuseGuiRequest) are pure enough to test without a socket. */
import type http from "node:http";
import crypto from "node:crypto";
import { sendJson } from "./gui-http-body.js";

/** Constant-time credential comparison for the shared-token gate: `timingSafeEqual` throws
 * on unequal lengths, so the length equality is the guard. A naive `===` string compare
 * would leak the token's length and prefix byte by byte. */
function tokenMatches(expected: string, provided: string): boolean {
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(provided, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** The request target parsed once (path, query, and the token gate all read the same
 * object), or null when `req.url` is not a parseable URL — such requests fall through to
 * 404 instead of throwing into the handler's 500 catch, token gate included: the gate reads
 * the same parsed target rather than re-parsing, so a malformed target answers 401 there
 * like the 404 it earns on the token-less server, never a 500 for a bad request.
 * Routing compares the exact pathname, never the raw target: a startsWith on req.url
 * answered ANY path prefixing a route (e.g. /api/transcripts?role=… returned 200 transcript
 * data), and an equality check on the raw target would miss query strings on exact routes
 * (/api/status?x → 404). */
export function parseRequestTarget(req: http.IncomingMessage): URL | null {
  try {
    return new URL(req.url ?? "", "http://localhost");
  } catch {
    return null; // Unparseable target — not a route.
  }
}

/** True when a request's Origin header names a server other than this one — the browser's
 * cross-origin signal. Browsers attach Origin to every cross-site POST (fetch and form
 * alike) and to same-origin POSTs too, so a POST from the dashboard carries this server's
 * own Host authority, while curl and scripts send no Origin at all. `Origin: null`
 * (sandboxed frames, data: redirects) is the hostile shape and is refused too. Pure header
 * reading, so the router can gate every POST route through it in one place. */
function crossOriginRequest(req: http.IncomingMessage): boolean {
  const raw = req.headers.origin;
  if (raw === undefined) return false; // no Origin: not a browser — allow
  // A `typeof` guard narrows to a concrete `string[]` (so `raw[0]` is `string | undefined`
  // under noUncheckedIndexedAccess) instead of `Array.isArray`'s `any[]`, whose `[0]` is `any`;
  // an empty array would be undefined either way, so `?? ""` only spells the first value out.
  const origin = typeof raw === "string" ? raw : (raw[0] ?? "");
  if (origin === "null") return true;
  try {
    return new URL(origin).host.toLowerCase() !== (req.headers.host ?? "").toLowerCase();
  } catch {
    return true; // unparseable Origin — refuse a signal we cannot verify
  }
}

/** The address `startGui` binds for a given `allInterfaces` choice: loopback-only by default,
 * the unspecified address (`undefined` — every interface, IPv4 and IPv6) on request. Pure and
 * host-independent, so the mapping is testable without a live socket or this host's address
 * family. */
export function guiBindHost(allInterfaces: boolean): string | undefined {
  return allInterfaces ? undefined : "127.0.0.1";
}

/** Whether a request's `Host` header names the loopback-bound server itself — `localhost`,
 * `127.0.0.1`, or `::1`, each with or without its port (`[::1]:7180` bracketed). The check
 * exists for a loopback-bound server only (see startGui): a browser that resolves an
 * attacker-controlled name to 127.0.0.1 (DNS rebinding) reaches a loopback socket while its
 * page's origin and the request's Host both name the attacker's domain, so crossOriginRequest's
 * Origin/Host comparison calls the forged request same-origin. The Host is the one header the
 * rebinding browser must set to that domain, so refusing a non-loopback Host closes both the
 * read endpoints and the state-changing POSTs to a server reachable only from this machine.
 * A non-bracketed IPv6 literal is malformed per RFC 7230 and is not accepted. Pure, so the
 * parsing is testable without a socket. */
export function loopbackHostAllowed(hostHeader: string): boolean {
  let host = hostHeader.trim().toLowerCase();
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    if (end === -1) return false;
    host = host.slice(1, end);
  } else {
    const colon = host.lastIndexOf(":");
    if (colon !== -1) host = host.slice(0, colon);
  }
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

/** The pre-routing refusal sequence `startGui` runs before dispatch, one gate ahead of every
 * route: a rebinding Host on a loopback-bound server, a missing or wrong bearer/query token
 * on a token-gated server, and a state-changing cross-origin POST — in that order. Writes
 * each gate's JSON refusal itself and returns true when the request is refused, false when
 * it may route, so one name answers "which requests are refused before routing, and in what
 * order?". */
export function refuseGuiRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  target: URL | null,
  allInterfaces: boolean,
  token: string,
): boolean {
  // DNS-rebinding gate, ahead of every route on a loopback-bound server: a hostile page
  // whose domain resolves to 127.0.0.1 is same-origin with this server, so the
  // cross-origin gate below cannot tell its requests from the dashboard's — but its
  // Host header must name the attacker's domain, which a request to the loopback
  // dashboard never legitimately does. Refusing that Host blocks the read endpoints
  // (status, config, transcripts) and the state-changing POSTs together. An
  // all-interfaces server is deliberately network-facing, so it keeps accepting every
  // Host (the operator's exposure choice); a token, if set, still gates it.
  if (!allInterfaces && !loopbackHostAllowed(req.headers.host ?? "")) {
    sendJson(res, 403, {
      error: "request Host is not this loopback dashboard's — a rebinding name is refused",
    });
    return true;
  }
  // Opt-in shared-token gate, ahead of every route: with a token set, the page and all
  // /api endpoints require it as `Authorization: Bearer <token>` or `?token=`; anything
  // else — including `GET /` — gets the same JSON 401 every handler uses, deliberately
  // no HTML login form: the CLI prints the token-bearing URL, and a bare 401 body is the
  // honest signal that the URL needs `?token=`. The body splits on whether a credential
  // arrived at all: an operator reopening a stale printed URL HAS a token, so telling
  // them a token is required sends them to the CLI instead of to the mismatch. Neither
  // arm says anything about the token itself — the caller already knows whether it sent
  // one, and no length or prefix is revealed either way.
  if (token) {
    const auth = req.headers.authorization ?? "";
    const bearer = auth.startsWith("Bearer ") ? auth.slice("Bearer ".length) : "";
    const provided = bearer || target?.searchParams.get("token") || "";
    if (!tokenMatches(token, provided)) {
      sendJson(res, 401, {
        error: provided
          ? "the token this dashboard was given does not match this server's — open the URL `tumwater gui` prints"
          : "token required — open the URL `tumwater gui` prints, which carries ?token=, or send Authorization: Bearer <token>",
      });
      return true;
    }
  }
  // Cross-origin gate, ahead of every state-changing route: a hostile webpage can POST
  // to the open localhost server with a CORS-safelisted text/plain body (no preflight,
  // no readable response) and the side effect alone is the payload — a forged director
  // prompt, a team pause, an abort. Browsers mark every cross-site POST with an Origin
  // naming the hostile server, so one header check here refuses the forgery while the
  // dashboard's own POSTs (same-host Origin) and non-browser clients (no Origin) pass.
  if (req.method === "POST" && crossOriginRequest(req)) {
    sendJson(res, 403, {
      error: "cross-origin request rejected — dashboard POSTs must come from this dashboard's own origin",
    });
    return true;
  }
  return false;
}
