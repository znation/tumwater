/** The `tumwater acp` server: wiring over the JSON-RPC transport plus the initialize identity.
 * `initialize`, `session/new`, `session/prompt`, `session/cancel` and `session/set_mode`
 * (plans/paseo-acp.md part 1, session opening in part 4a, the slash commands and the mode
 * picker's wiring in part 6) are handled per method in src/acp/acp-server-handlers.ts, which
 * this module imports — never the reverse — over an `AcpServerCtx` of resolved dependencies,
 * mutable session state, and the send path; the session runtime (record, deferred launch, feed
 * attach, turn start/cancel) lives in src/acp/acp-session-runtime.ts. The server takes injected
 * streams plus the repo resolver, branch reader, config probe, id generator and version, so
 * tests drive it in-process without a git repo, a filesystem or a clock. An uninitialized
 * checkout opens with the `/init` offer and no modes (D10); an initialized one attaches to the
 * checkout's team, starts one, or refuses when the repository's team runs elsewhere
 * (src/acp/acp-session-open.ts), answers the mode picker, the two session config options —
 * `feed` and `send to`, both built in src/acp/acp-config-options.ts — and the command table.
 * Plain text in an initialized session opens the prompt turn (part 5a, src/acp/acp-turn.ts):
 * the `send to` role's queue takes it (the director's until the session picks another), the
 * turn follows the event log, and a `session/cancel` withdraws the prompt before the take or
 * reports the live run after. Advertising `loadSession` and the `session.resume` capability:
 * after Paseo closes or recycles an idle process, `session/load` (or `session/resume` from other
 * clients) reloads the saved state (src/acp/acp-session-state.ts) and opens with one catch-up
 * message for the gap (src/acp/acp-catch-up.ts) without ever starting a team. Part 8:
 * `/prompt <role> <text>` opens the same turn against that role's queue, and
 * `image` blocks (src/acp/acp-images.ts) ride a plain message to the director or a `/prompt`
 * to its role — other commands refuse them. */

import path from "node:path";
import crypto from "node:crypto";
import fs from "node:fs";
import { currentBranch, repoToplevel } from "../git/git.js";
import { startRpcServer, type RpcServer } from "./acp-rpc.js";
import { defaultSessionOpenDeps, LAUNCH_GRACE_MS, type SessionOpenDeps } from "./acp-session-open.js";
import { defaultTeamControlDeps, type TeamControlDeps } from "./acp-commands.js";
import { agentInfo, handleNotify, handleRequest } from "./acp-server-handlers.js";
import {
  cancelSessionLaunch,
  type AcpServerCtx,
  type AcpSession,
} from "./acp-session-runtime.js";

// The initialize identity and the method handlers' exported pieces live in
// acp-server-handlers.ts (so the two modules never cycle); this module re-exports the pieces
// the tests and any transport-level caller read, and imports agentInfo for its own version
// default when options carry none.
export {
  agentCapabilities,
  NOT_SUPPORTED_TEXT,
  PROTOCOL_VERSION,
} from "./acp-server-handlers.js";

interface AcpServerOptions {
  input: NodeJS.ReadableStream;
  output: NodeJS.WritableStream;
  /** Defaults to git's own toplevel probe (a linked worktree resolves like the main checkout). */
  resolveToplevel?: (dir: string) => Promise<string | null>;
  /** Defaults to git.ts's currentBranch (HEAD file first, then symbolic-ref). */
  readBranch?: (root: string) => Promise<string | null>;
  /** Defaults to fs.existsSync: does this toplevel hold a tumwater.json? */
  hasConfig?: (toplevel: string) => boolean;
  /** Defaults to `tw-` plus 16 random hex characters. */
  newSessionId?: () => string;
  /** Defaults to the installed package's version. */
  version?: string;
  /** Where a notification handler's throw goes (defaults to the transport's stderr report). */
  onNotifyError?: (err: unknown) => void;
  /** The session-open reads (part 4a); defaults to the product's own team reads, tests inject
   * fakes per key. */
  sessionOpen?: Partial<SessionOpenDeps>;
  /** The activity feed's poll interval in ms (part 4b); tests shrink it. */
  feedIntervalMs?: number;
  /** How long a deferred open waits before launching a stopped team (part 4a); tests shrink it. */
  launchGraceMs?: number;
  /** The team-control cores the slash commands and the mode picker drive (part 6); tests
   * inject fakes per key so no command reaches a real team. */
  controls?: Partial<TeamControlDeps>;
}

/** Starts the ACP server over one stream pair and returns its send surface: resolve the
 * dependencies, build the session state and the handler ctx, and dispatch every request and
 * notification to src/acp/acp-server-handlers.ts. */
export function runAcpServer(options: AcpServerOptions): RpcServer {
  const resolveToplevel = options.resolveToplevel ?? repoToplevel;
  const readBranch = options.readBranch ?? currentBranch;
  const hasConfig = options.hasConfig ?? ((toplevel: string) => fs.existsSync(path.join(toplevel, "tumwater.json")));
  const newSessionId = options.newSessionId ??
    (() => `tw-${crypto.randomBytes(8).toString("hex")}`);
  const version = options.version ?? agentInfo().version;
  const sessionOpen: SessionOpenDeps = { ...defaultSessionOpenDeps(), ...(options.sessionOpen ?? {}) };
  const controls: TeamControlDeps = { ...defaultTeamControlDeps(), ...(options.controls ?? {}) };

  const sessions = new Map<string, AcpSession>();
  const inPrompt = new Set<string>();
  const pendingCancels = new Set<string>();

  const server = startRpcServer(options.input, options.output, {
    request: (method, params) => handleRequest(ctx, method, params),
    notify: (method, params) => {
      try {
        handleNotify(ctx, method, params);
      } catch (err) {
        if (options.onNotifyError !== undefined) options.onNotifyError(err);
        else throw err;
      }
    },
  });

  const ctx: AcpServerCtx = {
    resolveToplevel,
    readBranch,
    hasConfig,
    newSessionId,
    version,
    sessionOpen,
    controls,
    feedIntervalMs: options.feedIntervalMs,
    launchGraceMs: options.launchGraceMs ?? LAUNCH_GRACE_MS,
    sessions,
    inPrompt,
    pendingCancels,
    send: (sessionId, update) => server.sendNotification("session/update", { sessionId, update }),
    sendRaw: (method, params) => server.sendNotification(method, params),
  };

  // The peer's stream ending ends the process's reason to keep following: stop every feed so
  // its poll timers do not outlive the session (an in-process test would otherwise hang), and
  // drop any deferred launch, since a peer that closed never proved the session real.
  const stopFeeds = (): void => {
    for (const s of sessions.values()) {
      cancelSessionLaunch(s);
      s.feed?.stop();
      s.turn?.stop();
      // Part 9: the final cursor and pending set reach the state file before the process goes.
      s.state?.close();
    }
  };
  options.input.once("end", stopFeeds);
  options.input.once("close", stopFeeds);
  return server;
}
