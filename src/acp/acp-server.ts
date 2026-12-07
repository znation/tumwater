/** The `tumwater acp` method table over the JSON-RPC transport: `initialize`, `session/new`,
 * `session/prompt` and `session/cancel` (plans/paseo-acp.md part 1, session opening in part
 * 4a). The server takes injected streams plus the repo resolver, branch reader, config probe,
 * id generator and version, so tests drive it in-process without a git repo, a filesystem or a
 * clock. An uninitialized checkout opens as part 1 left it — no team, no modes; an initialized
 * one attaches to the checkout's team, starts one, or refuses when the repository's team runs
 * elsewhere (src/acp/acp-session-open.ts), and answers the mode picker and the `feed` config
 * option. Every turn is still one step long — a cancel that has already landed when the turn
 * checks wins, and anything after the reply is a no-op. */

import path from "node:path";
import crypto from "node:crypto";
import fs from "node:fs";
import { currentBranch, repoToplevel } from "../git/git.js";
import { PACKAGE_JSON, packageVersion } from "../version.js";
import {
  INVALID_PARAMS_CODE,
  startRpcServer,
  methodNotFound,
  RpcError,
  type RpcServer,
} from "./acp-rpc.js";
import {
  defaultSessionOpenDeps,
  feedConfigOptions,
  currentModeId,
  openTeamSession,
  type SessionOpenDeps,
} from "./acp-session-open.js";
import { startActivityFeed, isFeedLevel, type ActivityFeed } from "./acp-feed.js";
import { agentMessageChunk, configOptionUpdate } from "./acp-updates.js";

/** The ACP protocol version the agent answers `initialize` with (ACP v1). */
export const PROTOCOL_VERSION = 1;

/** The agent's initialize result: capabilities the later parts grow into. */
export function agentInfo(): { name: string; version: string } {
  const { version } = packageVersion(PACKAGE_JSON);
  return { name: "tumwater", version: version ?? "0.0.0" };
}

/** The capabilities the agent advertises in its `initialize` result: no session loading, and no
 * image/audio/embedded-context prompt capabilities — a text-in, text-out agent. */
export function agentCapabilities(): Record<string, unknown> {
  return {
    loadSession: false,
    promptCapabilities: { image: false, audio: false, embeddedContext: false },
  };
}

/** One open session: its checkout, whether that checkout is initialized, and the names the
 * first message renders. Later parts hang the team attachment and the turn state off it. */
interface AcpSession {
  sessionId: string;
  cwd: string;
  /** The git toplevel of `cwd`, or null when `cwd` is not inside a git repository. */
  toplevel: string | null;
  /** True when the toplevel holds a tumwater.json: the team can run here (D9/D10). */
  initialized: boolean;
  project: string;
  branch: string | null;
  /** The between-prompt activity feed (part 4b); set once the session opens on an initialized
   * checkout, and switched by `session/set_config_option`. */
  feed?: ActivityFeed;
}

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
}

/** The /help listing: what works in part 1, and what the later parts add. */
export const HELP_TEXT = [
  "Commands this build knows:",
  "  /help — show this list",
  "",
  "Plain-text prompts and the team controls arrive in later releases.",
].join("\n");

/** The one-line refusal for any prompt text that is not /help. */
export const NOT_SUPPORTED_TEXT =
  "Not yet supported: prompts arrive in a later release — /help lists what works now.";

/** The first message of an uninitialized session's session/new: the checkout opens, but the
 * team cannot run in it until `tumwater init` has run there (/init arrives in part 6, D10). */
function notInitializedMessage(session: AcpSession): string {
  const where = session.toplevel === null
    ? `${session.project}, which is not a git repository`
    : connectedWhere(session);
  return `Tumwater ACP is connected to ${where}. The checkout is not initialized — run ` +
    "`tumwater init` there for now. /help lists what works now.";
}

/** `project` or `project (branch)`: the connected session's checkout, named the same way in
 * both first messages. */
function connectedWhere(session: AcpSession): string {
  return session.branch === null || session.branch === ""
    ? session.project
    : `${session.project} (${session.branch})`;
}

/** The text blocks of a session/prompt, concatenated: part 1 reads text only (images and
 * embedded context are refused by the capabilities it advertises). */
function promptText(prompt: unknown): string {
  if (!Array.isArray(prompt)) return "";
  return prompt
    .filter((block): block is { type: string; text?: string } =>
      typeof block === "object" && block !== null && (block as { type?: unknown }).type === "text")
    .map((block) => (typeof block.text === "string" ? block.text : ""))
    .join("");
}

/** One in-flight session/prompt. `cancelled` is set by a session/cancel that lands while the
 * turn is open; part 1's turn checks it once, so a cancel already in the pipe wins and a later
 * one finds the turn gone. Later parts replace this with the run-following turn (D3). */
interface Turn {
  cancelled: boolean;
}

/** Starts the ACP server over one stream pair and returns its send surface. */
export function runAcpServer(options: AcpServerOptions): RpcServer {
  const resolveToplevel = options.resolveToplevel ?? repoToplevel;
  const readBranch = options.readBranch ?? currentBranch;
  const hasConfig = options.hasConfig ?? ((toplevel: string) => fs.existsSync(path.join(toplevel, "tumwater.json")));
  const newSessionId = options.newSessionId ??
    (() => `tw-${crypto.randomBytes(8).toString("hex")}`);
  const version = options.version ?? agentInfo().version;
  const sessionOpen: SessionOpenDeps = { ...defaultSessionOpenDeps(), ...(options.sessionOpen ?? {}) };

  const sessions = new Map<string, AcpSession>();
  const turns = new Map<string, Turn>();

  // The session/new response writes first; the updates follow as session/updates the peer
  // translates into timeline cards (plans/paseo-acp.md fact 2 — between turns are shown).
  // The handler returns on a promise-resolution microtask so the transport writes the
  // response, then the setImmediate macrotask sends the notification strictly after it —
  // awaiting here instead would hold the response until after the notification, reversing
  // the order.
  const sendUpdatesAfterResponse = (sessionId: string, updates: unknown[]): void => {
    setImmediate(() => {
      for (const update of updates) {
        server.sendNotification("session/update", {
          sessionId,
          update,
        });
      }
    });
  };

  const handleRequest = async (method: string, params: unknown): Promise<unknown> => {
    const args = (typeof params === "object" && params !== null ? params : {}) as Record<string, unknown>;
    switch (method) {
      case "initialize":
        return {
          protocolVersion: PROTOCOL_VERSION,
          agentCapabilities: agentCapabilities(),
          agentInfo: { ...agentInfo(), version },
        };
      case "session/new": {
        const cwd = args.cwd;
        if (typeof cwd !== "string" || cwd === "")
          throw new RpcError(INVALID_PARAMS_CODE, "session/new needs a cwd directory");
        const toplevel = await resolveToplevel(cwd);
        const project = path.basename(toplevel ?? cwd) || cwd;
        const initialized = toplevel !== null && hasConfig(toplevel);
        const branch = toplevel === null ? null : await readBranch(toplevel);
        const session: AcpSession = {
          sessionId: newSessionId(),
          cwd,
          toplevel,
          initialized,
          project,
          branch,
        };
        if (!initialized) {
          sessions.set(session.sessionId, session);
          const message = notInitializedMessage(session);
          sendUpdatesAfterResponse(session.sessionId, [agentMessageChunk(message)]);
          return { sessionId: session.sessionId };
        }
        // Part 4a: attach, start or refuse before the session exists — an elsewhere refusal
        // leaves no session behind, and a failed launch still opens one.
        const opened = await openTeamSession(sessionOpen, {
          toplevel,
          project,
          branch,
        });
        sessions.set(session.sessionId, session);
        // Part 4b: the activity feed attaches at open and tails the event log from its end —
        // no history replay. The mode reads ride the same injected session-open deps, so a
        // pause marker or lease written by any process answers a current_mode_update.
        session.feed = startActivityFeed({
          root: toplevel,
          send: (update) => {
            server.sendNotification("session/update", { sessionId: session.sessionId, update });
          },
          readMode: () => currentModeId(sessionOpen.readLiveness(toplevel), sessionOpen.readPaused(toplevel)),
          intervalMs: options.feedIntervalMs,
        });
        // Same ordering as above: the response writes first, then the title update and the
        // one greeting, both after it, in send order.
        sendUpdatesAfterResponse(session.sessionId, opened.updates);
        return {
          sessionId: session.sessionId,
          modes: opened.modes,
          configOptions: opened.configOptions,
        };
      }
      case "session/set_config_option": {
        const sessionId = args.sessionId;
        const session = typeof sessionId === "string" ? sessions.get(sessionId) : undefined;
        if (session === undefined)
          throw new RpcError(INVALID_PARAMS_CODE, `unknown session: ${String(sessionId)}`);
        if (session.feed === undefined)
          throw new RpcError(INVALID_PARAMS_CODE, "this session has no config options");
        if (args.optionId !== "feed")
          throw new RpcError(INVALID_PARAMS_CODE, `unknown config option: ${String(args.optionId)}`);
        if (!isFeedLevel(args.value))
          throw new RpcError(INVALID_PARAMS_CODE, `unknown feed level: ${String(args.value)}`);
        session.feed.setLevel(args.value);
        // The answer carries the updated options at the new level (plans/paseo-acp.md part 4b).
        return configOptionUpdate(feedConfigOptions(args.value));
      }
      case "session/prompt": {
        const sessionId = args.sessionId;
        const session = typeof sessionId === "string" ? sessions.get(sessionId) : undefined;
        if (session === undefined)
          throw new RpcError(INVALID_PARAMS_CODE, `unknown session: ${String(sessionId)}`);
        const turn: Turn = { cancelled: false };
        turns.set(session.sessionId, turn);
        // Yield one loop pass so a session/cancel already in the peer's pipe is read before
        // the turn decides; part 1's turn is one step long, so that check is the whole race.
        await new Promise<void>((resolve) => setImmediate(resolve));
        turns.delete(session.sessionId);
        if (turn.cancelled) return { stopReason: "cancelled" };
        const text = promptText(args.prompt);
        const replyText = text.trim() === "/help" ? HELP_TEXT : NOT_SUPPORTED_TEXT;
        server.sendNotification("session/update", {
          sessionId: session.sessionId,
          update: agentMessageChunk(replyText),
        });
        return { stopReason: "end_turn" };
      }
      case "session/cancel": {
        // The plan calls cancel a notification; a client may still send it as a request, so
        // both shapes land here and the request form answers null at once (fact 4: Paseo
        // stops a process that does not answer its cancel).
        cancelSession(args.sessionId);
        return null;
      }
      default:
        throw methodNotFound(method);
    }
  };

  const cancelSession = (sessionId: unknown): void => {
    if (typeof sessionId !== "string") return;
    const turn = turns.get(sessionId);
    if (turn !== undefined) turn.cancelled = true;
  };

  const handleNotify = (method: string, params: unknown): void => {
    const args = (typeof params === "object" && params !== null ? params : {}) as Record<string, unknown>;
    switch (method) {
      case "session/cancel":
        cancelSession(args.sessionId);
        return;
      case "initialized":
        // The client's post-initialize notification; nothing to do in part 1.
        return;
      default:
        throw methodNotFound(method);
    }
  };

  const server = startRpcServer(options.input, options.output, {
    request: handleRequest,
    notify: (method, params) => {
      try {
        handleNotify(method, params);
      } catch (err) {
        if (options.onNotifyError !== undefined) options.onNotifyError(err);
        else throw err;
      }
    },
  });
  // The peer's stream ending ends the process's reason to keep following: stop every feed so
  // its poll timers do not outlive the session (an in-process test would otherwise hang).
  const stopFeeds = (): void => {
    for (const s of sessions.values()) s.feed?.stop();
  };
  options.input.once("end", stopFeeds);
  options.input.once("close", stopFeeds);
  return server;
}
