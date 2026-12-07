/** The `tumwater acp` method table over the JSON-RPC transport: `initialize`, `session/new`,
 * `session/prompt` and `session/cancel` (plans/paseo-acp.md part 1, session opening in part
 * 4a). The server takes injected streams plus the repo resolver, branch reader, config probe,
 * id generator and version, so tests drive it in-process without a git repo, a filesystem or a
 * clock. An uninitialized checkout opens as part 1 left it — no team, no modes; an initialized
 * one attaches to the checkout's team, starts one, or refuses when the repository's team runs
 * elsewhere (src/acp/acp-session-open.ts), and answers the mode picker and the `feed` config
 * option. Plain text in an initialized session opens the prompt turn (part 5a,
 * src/acp/acp-turn.ts): the director queue takes it, the turn follows the event log, and a
 * `session/cancel` withdraws the prompt before the take or reports the live run after. */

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
import { startPromptTurn, type PromptTurn } from "./acp-turn.js";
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
  /** The session's prompt turn (part 5a): a `session/cancel` cancels it while it is open, the
   * feed skips the events it is showing, and the next prompt replaces it. */
  turn?: PromptTurn;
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

/** The /help listing: what works in this build, and the plain-text-is-a-director-prompt rule
 * (part 5a). */
export const HELP_TEXT = [
  "Commands this build knows:",
  "  /help — show this list",
  "",
  "Plain text is a prompt for the director — the turn stays open while its run works.",
].join("\n");

/** The one-line refusal for prompt text that is not /help and not a plain-text prompt: the
 * other slash commands arrive in part 6/10, and an empty prompt has nothing to submit. */
export const NOT_SUPPORTED_TEXT =
  "Not yet supported: these commands arrive in a later release — /help lists what works now.";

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
  const inPrompt = new Set<string>();
  const pendingCancels = new Set<string>();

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
          // The session's own open prompt turn (part 5a) shows its run's cards and its prompt
          // events; the feed never repeats them. Another session's feed is unaffected.
          isOwnTurn: (ev) => session.turn?.isOwnEvent(ev) ?? false,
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
        const text = promptText(args.prompt);
        const trimmed = text.trim();
        if (trimmed === "/help") {
          server.sendNotification("session/update", {
            sessionId: session.sessionId,
            update: agentMessageChunk(HELP_TEXT),
          });
          return { stopReason: "end_turn" };
        }
        // An uninitialized session and the other slash commands keep the part-1 refusal (the
        // commands arrive in part 6/10); an empty prompt has nothing to submit.
        if (!session.initialized || trimmed === "" || trimmed.startsWith("/")) {
          server.sendNotification("session/update", {
            sessionId: session.sessionId,
            update: agentMessageChunk(NOT_SUPPORTED_TEXT),
          });
          return { stopReason: "end_turn" };
        }
        // Yield one loop pass so a session/cancel already in the peer's pipe is read before
        // the turn exists; a cancel in the window answers `cancelled` without queueing.
        inPrompt.add(session.sessionId);
        await new Promise<void>((resolve) => setImmediate(resolve));
        inPrompt.delete(session.sessionId);
        if (pendingCancels.delete(session.sessionId)) return { stopReason: "cancelled" };
        // Plain text in an initialized session is a director prompt (part 5a): the turn
        // submits it, follows the event log, and answers when the run does. Part 5b hangs the
        // run's streaming off the hooks; an empty set keeps today's no-op seams.
        const turn = startPromptTurn({
          root: session.toplevel ?? session.cwd,
          text,
          send: (update) => {
            server.sendNotification("session/update", {
              sessionId: session.sessionId,
              update,
            });
          },
        });
        session.turn = turn;
        // The turn stays on the session after it answers: the feed's skip hook keeps saying
        // nothing about the run this turn showed, and the next prompt replaces it.
        try {
          return await turn.done;
        } finally {
          turn.stop();
        }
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
    const session = sessions.get(sessionId);
    if (session?.turn !== undefined) {
      session.turn.cancel();
      return;
    }
    // A cancel that lands while the prompt handler waits for its turn (the yield window)
    // parks until the handler reads it; one between prompts is a no-op, as part 1 had it.
    if (inPrompt.has(sessionId)) pendingCancels.add(sessionId);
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
    for (const s of sessions.values()) {
      s.feed?.stop();
      s.turn?.stop();
    }
  };
  options.input.once("end", stopFeeds);
  options.input.once("close", stopFeeds);
  return server;
}
