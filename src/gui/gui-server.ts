/** The dashboard HTTP server: the socket, the pre-routing gates (gui-gates.ts), the route table
 * (gui-routes.ts) and the self-reload watch. The per-domain handlers live in gui/gui-endpoints.ts
 * and gui/gui-endpoint-commands.ts — this module owns the connection, not the data. The
 * `tumwater gui` CLI entry (cmdGui) lives in gui/gui-command.ts, which imports startGui from
 * here, so the server and the command that boots it stay adjacent. */
import http from "node:http";
import fs from "node:fs";
import {
  captureStartupBuild,
  createReloadWatch,
  reexecSelf,
  type ReloadWatchSeams,
  type SupervisorWatchSeams,
  watchReloadSupervisor,
} from "../redeploy/self-reload.js";
import { warnEvent, TUMWATER_SOURCE } from "../events/events.js";
import { errorMessage } from "../text/text.js";
import { readJsonFile, writeJsonAtomic } from "../files/json-files.js";
import { guiAddressPath } from "../paths.js";
import { sendJson } from "./gui-http-body.js";
import {
  guiBindHost,
  loopbackHostAllowed,
  parseRequestTarget,
  refuseGuiRequest,
} from "./gui-gates.js";

// Re-export the pure gate helpers so the existing test imports from gui-server.js keep
// working and callers keep one local name.
export { guiBindHost, loopbackHostAllowed };
import { buildGuiRoutes } from "./gui-routes.js";

/** Record a post-listen dashboard server error without letting the recording itself take the
 * dashboard down. warnEvent appends to the event log, which can fail (ENOSPC, EACCES under
 * disk pressure); a throw out of a Node 'error' listener is an uncaught exception that kills
 * the process, turning a recoverable socket error into a dead dashboard — the opposite of this
 * handler's purpose. The warning is best-effort, the same policy the cleanup warn sites apply. */
function recordServerError(root: string, err: unknown): void {
  try {
    warnEvent(root, TUMWATER_SOURCE, `dashboard server error: ${errorMessage(err)}`);
  } catch {
    // The log is another process's to fix; the dashboard stays up either way.
  }
}

/** The `watch` seams startGui's reload wiring accepts: the self-reload watch's injectables
 * (ReloadWatchSeams), the re-exec itself, and the supervised child's supervisor watch plus
 * its exit — startGui's `watch` parameter, and the shape armGuiReloadWatches consumes. */
type GuiWatchSeams = ReloadWatchSeams & {
  reexec?: () => void;
  supervisor?: SupervisorWatchSeams;
  exit?: (code: number) => void;
  /** The server's request/headers/keep-alive timeouts in ms, threaded to the http server.
   * Tests inject a short bound so a stalled request is released inside the test's own
   * timeout instead of the defaults' five minutes — the one knob startGui threads in
   * through the watch seams. Undefined means the production defaults below. */
  timeouts?: { requestTimeout: number; headersTimeout: number; keepAliveTimeout: number };
};

/** Bounds the dashboard server puts on a connection so a stalled client cannot pin a
 * handler's socket for minutes. Set explicitly rather than left to Node's defaults: the
 * 5-minute request timeout and 60-second headers timeout are not in the server's source,
 * so a reader of this module cannot tell the bound is a deliberate choice unless it is
 * named here. Headers are the stricter half — a client that sends partial headers never
 * finishes the request, and is cut within `headersTimeout`. Keep-alive is short so an idle
 * pooled socket does not accumulate sockets. */
const GUI_REQUEST_TIMEOUT_MS = 60_000;
const GUI_HEADERS_TIMEOUT_MS = 30_000;
const GUI_KEEP_ALIVE_TIMEOUT_MS = 5_000;

/** Publishes the dashboard's bind record (`.tumwater/state/gui.json`): the bound host ("*" for
 * the all-interfaces bind, the loopback address otherwise), the port, whether a token gates the
 * routes, and this process's pid — so a stale record (a SIGKILL'd dashboard) stays detectable.
 * Best-effort: the record is a convenience for observers (`tumwater paseo status`), never part
 * of serving, so a failed write takes neither the listen nor the dashboard down. */
function writeGuiAddressRecord(root: string, host: string, port: number, hasToken: boolean): void {
  try {
    writeJsonAtomic(guiAddressPath(root), { host, port, token: hasToken, pid: process.pid });
  } catch {
    // The state directory may be unwritable; the dashboard serves either way.
  }
}

/** Removes this process's bind record, and only it: the pid guard keeps a reloaded child's
 * record (written under the child's own pid) from being deleted by the parent's late server
 * close. Best-effort like the write — cleanup never fails the close. */
export function removeGuiAddressRecord(root: string): void {
  try {
    const record = readJsonFile<{ pid?: unknown }>(guiAddressPath(root));
    if (record?.pid !== process.pid) return;
    fs.rmSync(guiAddressPath(root), { force: true });
  } catch {
    // The record is already gone or unreadable; there is nothing left to remove.
  }
}

/** The listen contract: resolve once the server is listening, reject once on a bind error,
 * and replace the one-shot rejection listener with the post-listen recorder so a socket
 * error after the listen is visible in the event feed instead of a rejected settled
 * promise. A successful listen also publishes the bind record (writeGuiAddressRecord) and
 * arms its removal on the server's close — the reload and self-exit paths all close the
 * server, and a bind error writes nothing. One name answers "how does the server bind and
 * resolve once listening?". */
function startGuiListener(
  server: http.Server,
  port: number,
  allInterfaces: boolean,
  root: string,
  hasToken: boolean,
): Promise<http.Server> {
  return new Promise((resolve, reject) => {
    const onListenError = (err: Error): void => reject(err);
    server.once("error", onListenError);
    const onListening = (): void => {
      // The listen-time listener must not outlive the listen: an 'error' after this point
      // would call reject on a settled promise and be swallowed. Replace it with a handler
      // that records the failure, so a post-listen socket error (EMFILE on accept, …) is
      // visible in the event feed instead of silently leaving a dead dashboard.
      server.removeListener("error", onListenError);
      server.on("error", (err) => recordServerError(root, err));
      writeGuiAddressRecord(root, allInterfaces ? "*" : "127.0.0.1", port, hasToken);
      server.once("close", () => removeGuiAddressRecord(root));
      resolve(server);
    };
    const host = guiBindHost(allInterfaces);
    if (host === undefined) server.listen(port, onListening);
    else server.listen(port, host, onListening);
  });
}

/** The reload and supervisor watches that outlive the listen, armed once and stopped together:
 * the self-reload watch (close the server, then re-exec) and the supervisor watch that stops
 * the reload watch, frees the port and exits when the reload supervisor dies without a
 * respawn — one name answers "which reload watches outlive the listen?". */
function armGuiReloadWatches(
  root: string,
  startupBuild: ReturnType<typeof captureStartupBuild>,
  server: http.Server,
  watch: GuiWatchSeams,
): void {
  // Reload onto a newer compiled tree: close the server, then re-exec. The page's own poll sees
  // the new process's changed serverBuildSha and reloads; failed polls while the port is down
  // are swallowed by its existing catch.
  const reloadWatch = createReloadWatch({
    root,
    startupInfo: startupBuild,
    ...watch,
    onTrigger: () => {
      server.close();
      (watch.reexec ?? reexecSelf)();
    },
  });
  void reloadWatch.start();
  // A reloaded child whose reload supervisor died outright: nothing will respawn or stop it,
  // so it frees the port and exits instead of serving on at PPID 1.
  const stopSupervisorWatch = watchReloadSupervisor(() => {
    reloadWatch.stop();
    server.close();
    (watch.exit ?? process.exit)(0);
  }, watch.supervisor);
  server.once("close", stopSupervisorWatch);
}

/** Start the dashboard server. Binds to 127.0.0.1 by default; with `allInterfaces` it
 * binds the unspecified address (every interface, IPv4 and IPv6), making the dashboard —
 * including the director prompt box, which anyone reaching it can use to steer the team —
 * available to the whole network. There is no authentication by default — exposing it is
 * the caller's deliberate choice — and an optional shared token (`gui --token <secret>`,
 * passed as `token`) gates every route: requests must carry it as `Authorization: Bearer
 * <token>` or `?token=`, anything else gets a 401 JSON error. An empty token means no
 * check — byte-for-byte the open server. Resolves once it is listening.
 *
 * `watch` overrides the self-reload watch's seams (self-reload.ts's injectables) plus the
 * re-exec itself, and the supervised child's supervisor watch plus its exit; production
 * callers omit it and get the real disk-stamp poll, reexecSelf and process.exit — tests
 * inject fakes so the wiring (close, then re-exec, at most once; close, then exit, once the
 * reload supervisor is gone) is assertable without launching a process or touching this
 * dist's own stamp. */
export function startGui(
  root: string,
  port: number,
  allInterfaces = false,
  token = "",
  watch: GuiWatchSeams = {},
): Promise<http.Server> {
  const timeouts = watch.timeouts ?? {
    requestTimeout: GUI_REQUEST_TIMEOUT_MS,
    headersTimeout: GUI_HEADERS_TIMEOUT_MS,
    keepAliveTimeout: GUI_KEEP_ALIVE_TIMEOUT_MS,
  };
  // The serving process's own startup stamp: added to every /api/status payload so the page can
  // notice a newer server (a redeploy or manual build re-execs this process) and reload itself.
  const startupBuild = captureStartupBuild();
  const guiRoutes = buildGuiRoutes(root, startupBuild?.sha ?? null);
  const server = http.createServer(
    {
      requestTimeout: timeouts.requestTimeout,
      headersTimeout: timeouts.headersTimeout,
      keepAliveTimeout: timeouts.keepAliveTimeout,
      // Check for a stalled request/headers every interval so a short test bound is not
      // waited out at the old 30-second default — with the default check interval a sub-second
      // test bound would not fire either.
      connectionsCheckingInterval: 100,
    },
    async (req, res) => {
    try {
      const target = parseRequestTarget(req);
      const pathname = target?.pathname ?? null;
      if (refuseGuiRequest(req, res, target, allInterfaces, token)) return;
      const route = guiRoutes[`${req.method ?? ""} ${pathname ?? ""}`];
      if (route) await route(req, res, target!);
      else {
        // Unknown path: a bare "not found" hides which path failed, so name the offending
        // target, JSON.stringify-quoted like every sibling error-answer (the quote-the-
        // offending-value convention). Plain text, not sendJson's {error}, on purpose: this
        // also answers non-/api requests (a stale /api route, a proxy's /favicon.ico), and the
        // client's apiError treats a plain-text 404 body as a bare message. `pathname` is null
        // only for a target the URL parser rejected, so fall back to the raw url. No "no such
        // route" claim: a known path with a wrong method lands here too (GET /api/stop-schedule).
        res.writeHead(404, { "content-type": "text/plain" });
        res.end(`not found: ${JSON.stringify(pathname ?? req.url ?? "/")}`);
      }
    } catch (err) {
      sendJson(res, 500, { error: errorMessage(err) });
    }
    },
  );
  // Attaching a 'clientError' listener disables Node's default socket close, and a
  // request cut off by the request/headers timeouts is how the server bounds a stalled
  // client — so the listener destroys the socket, which is the refusal itself. No event is
  // logged: a stalled client (a browser retrying, a half-sent probe) is not a server fault
  // worth a warning line, and the dashboard must not fill the event log with one per scrape.
  server.on("clientError", (_err, socket) => {
    try {
      socket.destroy();
    } catch {
      // The socket is already gone.
    }
  });
  armGuiReloadWatches(root, startupBuild, server, watch);
  return startGuiListener(server, port, allInterfaces, root, token !== "");
}
