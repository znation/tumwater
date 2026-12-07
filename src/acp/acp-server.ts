/** The `tumwater acp` method table over the JSON-RPC transport: `initialize`, `session/new`,
 * `session/prompt`, `session/cancel` and `session/set_mode` (plans/paseo-acp.md part 1, session
 * opening in part 4a, the slash commands and the mode picker's wiring in part 6). The server
 * takes injected streams plus the repo resolver, branch reader, config probe, id generator and
 * version, so tests drive it in-process without a git repo, a filesystem or a clock. An
 * uninitialized checkout opens with the `/init` offer and no modes (D10); an initialized one
 * attaches to the checkout's team, starts one, or refuses when the repository's team runs
 * elsewhere (src/acp/acp-session-open.ts), answers the mode picker, the two session config
 * options — `feed` and `send to`, both built in src/acp/acp-config-options.ts — and the command
 * table. Plain text in an initialized session opens the prompt turn (part 5a,
 * src/acp/acp-turn.ts): the `send to` role's queue takes it (the director's until the session
 * picks another), the turn follows the event log, and a
 * `session/cancel` withdraws the prompt before the take or reports the live run after. An
 * advertising `session.resume` capability: after Paseo recycles an idle process, `session/resume`
 * reloads the saved state (src/acp/acp-session-state.ts) and opens with one catch-up message for
 * the gap (src/acp/acp-catch-up.ts) without ever starting a team. Part 8: `/prompt <role> <text>`
 * opens the same turn against that role's queue, and `image` blocks (src/acp/acp-images.ts)
 * ride a plain message to the director or a `/prompt` to its role — other commands refuse them. */

import path from "node:path";
import crypto from "node:crypto";
import fs from "node:fs";
import { currentBranch, repoToplevel } from "../git/git.js";
import { PACKAGE_JSON, packageVersion } from "../version.js";
import { errorMessage } from "../text/text.js";
import {
  INVALID_PARAMS_CODE,
  startRpcServer,
  methodNotFound,
  RpcError,
  type RpcServer,
} from "./acp-rpc.js";
import {
  AGENT_MODES,
  defaultSessionOpenDeps,
  elsewhereError,
  currentModeId,
  openTeamSession,
  type SessionOpenDeps,
} from "./acp-session-open.js";
import {
  SEND_TO_OPTION_ID,
  feedConfigOptions,
  sendToConfigOptions,
  sendToRoleIds,
  sendToFallbackMessage,
  type ConfigOption,
} from "./acp-config-options.js";
import { startActivityFeed, isFeedLevel, type ActivityFeed } from "./acp-feed.js";
import { startPromptTurn, type PromptTurn } from "./acp-turn.js";
import {
  agentMessageChunk,
  availableCommandsUpdate,
  configOptionUpdate,
  currentModeUpdate,
} from "./acp-updates.js";
import {
  applyAcpMode,
  availableCommandNames,
  availableCommands,
  defaultTeamControlDeps,
  parsePromptCommand,
  resolveAcpPromptRole,
  runAcpCommand,
  type CommandContext,
  type TeamControlDeps,
} from "./acp-commands.js";
import {
  initialState,
  isAcpSessionId,
  loadSessionState,
  openSessionStateStore,
  pruneSessionStates,
  type SessionStateStore,
} from "./acp-session-state.js";
import { buildCatchUp } from "./acp-catch-up.js";
import { imageDataBlocks, imageDataToInputs } from "./acp-images.js";
import { cardSink, cardsRequested, type TumwaterCard } from "./acp-cards.js";
import type { PromptImageInput } from "../inbox/inbox-attachments.js";
import { promptPreview } from "../inbox/inbox.js";
import { DIRECTOR_ROLE } from "../roles/roles.js";

/** The ACP protocol version the agent answers `initialize` with (ACP v1). */
export const PROTOCOL_VERSION = 1;

/** The agent's initialize result: capabilities the later parts grow into. */
export function agentInfo(): { name: string; version: string } {
  const { version } = packageVersion(PACKAGE_JSON);
  return { name: "tumwater", version: version ?? "0.0.0" };
}

/** The capabilities the agent advertises in its `initialize` result: no session loading, the
 * `session.resume` capability (plans/paseo-acp.md part 9, fact 10 — what lets Paseo reconnect a
 * recycled process with `session/resume` instead of opening a new session), and image prompt
 * attachments (part 8: ACP `image` blocks ride the prompt into the inbox's image pipeline);
 * audio and embedded context stay out. */
export function agentCapabilities(): Record<string, unknown> {
  return {
    loadSession: false,
    sessionCapabilities: { resume: {} },
    promptCapabilities: { image: true, audio: false, embeddedContext: false },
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
  /** The session's reattach state writer (part 9): persisted on cursor advances, feed-level
   * switches and prompt start/end, so a resumed process reloads the session. */
  state?: SessionStateStore;
  /** True when the open request asked for cards (`_meta["tumwater.cards"] === 1`, Paseo
   * plugin part 6/13): the feed and the turns send their card-eligible items as
   * `_tumwater/card` notifications instead of tool-call frames. */
  cards: boolean;
  /** The role a plain message follows (part 12/13's `send to` picker): `director` until the
   * session picks another, and back to `director` when the picked role stops being enabled. */
  sendTo: string;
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
  /** The team-control cores the slash commands and the mode picker drive (part 6); tests
   * inject fakes per key so no command reaches a real team. */
  controls?: Partial<TeamControlDeps>;
}

/** The one-line refusal for prompt text that cannot run: an empty prompt has nothing to
 * submit, and an uninitialized session's plain text waits for `/init` (part 6, D10) before the
 * director queue takes it. */
export const NOT_SUPPORTED_TEXT =
  "Not yet supported: this prompt has nothing to submit — /help lists what works now.";

/** The first message of an uninitialized session's session/new: the checkout opens, but the
 * team cannot run in it until it is initialized — `/init` (part 6, D10) does it from here. */
function notInitializedMessage(session: AcpSession): string {
  const where = session.toplevel === null
    ? `${session.project}, which is not a git repository`
    : connectedWhere(session);
  return `Tumwater ACP is connected to ${where}. The checkout is not initialized — send ` +
    "`/init <brief>`, `/init --adopt` or `/init --copy` to set it up.";
}

/** `project` or `project (branch)`: the connected session's checkout, named the same way in
 * both first messages. */
function connectedWhere(session: AcpSession): string {
  return session.branch === null || session.branch === ""
    ? session.project
    : `${session.project} (${session.branch})`;
}

/** The text blocks of a session/prompt, concatenated; the `image` blocks ride beside it as the
 * inbox's image input (part 8, src/acp/acp-images.ts). */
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
  const controls: TeamControlDeps = { ...defaultTeamControlDeps(), ...(options.controls ?? {}) };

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

  /** The slash-command context a session presents: its root (the toplevel, or the cwd until
   * `/init` seeds a repository there) and its initialized flag. */
  const commandContext = (session: AcpSession): CommandContext => ({
    root: session.toplevel ?? session.cwd,
    initialized: session.initialized,
  });

  /** Folds a command run's context back into the session: `/init` flips `initialized`, and a
   * seeded repository's toplevel is the cwd the init ran in. */
  const syncFromContext = (session: AcpSession, ctx: CommandContext): void => {
    session.initialized = ctx.initialized;
    if (session.initialized && session.toplevel === null) session.toplevel = session.cwd;
  };

  /** The card sink one session's cards ride (part 6/13), or undefined for a session that did
   * not ask for cards. */
  const sessionCardSink = (session: AcpSession): ((card: TumwaterCard) => void) | undefined =>
    session.cards
      ? cardSink(session.sessionId, (method, params) => server.sendNotification(method, params))
      : undefined;

  /** The session's whole config-option list at its current values (part 12/13): the feed
   * level the live feed reports and `send to` at the session's picked role, with the choices
   * re-read from tumwater.json so a config change lands on the next answer. */
  const sessionConfigOptions = (session: AcpSession): ConfigOption[] => [
    ...feedConfigOptions(session.feed?.getLevel() ?? "merges"),
    ...sendToConfigOptions(session.sendTo, sendToRoleIds(session.toplevel ?? session.cwd)),
  ];

  /** Part 4b's activity feed: tails the event log from its end and sends mode updates. Called
   * at open on an initialized checkout and again after `/init` initializes one. */
  const attachFeed = (session: AcpSession, root: string): void => {
    if (session.feed !== undefined) return;
    session.feed = startActivityFeed({
      root,
      send: (update) => {
        server.sendNotification("session/update", { sessionId: session.sessionId, update });
      },
      sendCard: sessionCardSink(session),
      readMode: () => currentModeId(sessionOpen.readLiveness(root), sessionOpen.readPaused(root)),
      intervalMs: options.feedIntervalMs,
      // The session's own open prompt turn (part 5a) shows its run's cards and its prompt
      // events; the feed never repeats them. Another session's feed is unaffected.
      isOwnTurn: (ev) => session.turn?.isOwnEvent(ev) ?? false,
      // Part 9: when the session opened its reattach state file, every delivered batch
      // advances the persisted cursor, so the process Paseo recycles later resumes from here.
      onCursor: session.state === undefined ? undefined : (cursor) => session.state?.saveCursor(cursor),
    });
  };

  /** The sentence an `image` block on a command that takes no attachments gets: images ride a
   * plain message (the director's queue) or a `/prompt <role> <text>` turn (part 8). */
  const IMAGES_ON_COMMAND_REPLY =
    "images attach to a plain message or `/prompt <role> <text>` — this command takes text only";

  /** Opens a prompt turn (parts 5a/8) for one text-with-images prompt to `role`'s queue: the
   * yield window a `session/cancel` in the pipe parks in, the session's turn slot, the reattach
   * pending record (part 9, under the prompt's own role), and the stop-on-answer. */
  const startSessionTurn = async (
    session: AcpSession,
    role: string,
    text: string,
    images?: PromptImageInput[],
  ): Promise<{ stopReason: string }> => {
    // Yield one loop pass so a session/cancel already in the peer's pipe is read before the
    // turn exists; a cancel in the window answers `cancelled` without queueing.
    inPrompt.add(session.sessionId);
    await new Promise<void>((resolve) => setImmediate(resolve));
    inPrompt.delete(session.sessionId);
    if (pendingCancels.delete(session.sessionId)) return { stopReason: "cancelled" };
    const turn = startPromptTurn({
      root: session.toplevel ?? session.cwd,
      role,
      text,
      images,
      send: (update) => {
        server.sendNotification("session/update", { sessionId: session.sessionId, update });
      },
      sendCard: sessionCardSink(session),
    });
    session.turn = turn;
    // Part 9: record the pending prompt so the next process can report its fate; the record
    // leaves when the turn answers.
    const pendingId = turn.promptId();
    if (pendingId !== null) {
      session.state?.addPending({ promptId: pendingId, role, preview: promptPreview(text) });
    }
    // The turn stays on the session after it answers: the feed's skip hook keeps saying
    // nothing about the run this turn showed, and the next prompt replaces it.
    try {
      const result = await turn.done;
      if (pendingId !== null) session.state?.removePending(pendingId);
      return result;
    } finally {
      turn.stop();
    }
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
          cards: cardsRequested(args._meta),
          sendTo: DIRECTOR_ROLE,
        };
        if (!initialized) {
          sessions.set(session.sessionId, session);
          const message = notInitializedMessage(session);
          // D10: an uninitialized session offers only /help, /init and /status (part 6).
          sendUpdatesAfterResponse(session.sessionId, [
            agentMessageChunk(message),
            availableCommandsUpdate(availableCommands(commandContext(session), controls)),
          ]);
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
        // Part 9: the reattach state file opens here — old sessions' state pruned, the new
        // one seeded and written before the response; the feed's seed cursor lands in it.
        pruneSessionStates(toplevel, Date.now());
        session.state = openSessionStateStore(toplevel, session.sessionId, initialState(cwd, { offset: 0, ts: 0 }, "merges"));
        // Part 4b: the activity feed attaches at open and tails the event log from its end —
        // no history replay. The mode reads ride the same injected session-open deps, so a
        // pause marker or lease written by any process answers a current_mode_update.
        attachFeed(session, toplevel);
        session.state?.flush();
        // Same ordering as above: the response writes first, then the title update and the
        // one greeting, then the command table this session offers (part 6).
        sendUpdatesAfterResponse(session.sessionId, [
          ...opened.updates,
          availableCommandsUpdate(availableCommands(commandContext(session), controls)),
        ]);
        return {
          sessionId: session.sessionId,
          modes: opened.modes,
          // Both session options (part 12/13): the `feed` select and the `send to` role
          // picker beside it, default director.
          configOptions: sessionConfigOptions(session),
        };
      }
      case "session/resume": {
        // Part 9: Paseo recycles an idle process and the next open resumes the same session.
        // The saved state answers (an unknown id asks for a new agent), the part-4a liveness
        // read re-runs — the elsewhere refusal included — but never starts a team: only
        // session/new starts one (plans/paseo-acp.md "Reattach after idle cleanup").
        const sessionId = args.sessionId;
        const cwd = args.cwd;
        if (typeof sessionId !== "string" || typeof cwd !== "string" || cwd === "") {
          throw new RpcError(INVALID_PARAMS_CODE, "session/resume needs a session id and a cwd directory");
        }
        if (!isAcpSessionId(sessionId)) {
          throw new RpcError(
            INVALID_PARAMS_CODE,
            `unknown session ${sessionId}: no saved session state in this checkout — open a new agent instead`,
          );
        }
        const toplevel = await resolveToplevel(cwd);
        const root = toplevel ?? cwd;
        const state = loadSessionState(root, sessionId);
        if (state === null) {
          throw new RpcError(
            INVALID_PARAMS_CODE,
            `unknown session ${sessionId}: no saved session state in this checkout — open a new agent instead`,
          );
        }
        const liveness = sessionOpen.readLiveness(root);
        if (liveness.state === "elsewhere") throw elsewhereError(liveness);
        const paused = sessionOpen.readPaused(root);
        const project = path.basename(toplevel ?? cwd) || cwd;
        const branch = toplevel === null ? null : await readBranch(toplevel);
        const session: AcpSession = { sessionId, cwd, toplevel, initialized: true, project, branch, cards: cardsRequested(args._meta), sendTo: DIRECTOR_ROLE };
        sessions.set(sessionId, session);
        pruneSessionStates(root, Date.now());
        // The catch-up reports the saved pending prompts once: this process follows no turn for
        // them, so the state file reopens without them (a later reattach asks the queue, not the
        // stale record).
        const store = openSessionStateStore(root, sessionId, { ...state, pendingPrompts: [] });
        session.state = store;
        // One catch-up message for the gap: the counts, the team state changes and the pending
        // prompts' fates; the resumed feed seeds at the gap's end, so no card repeats.
        const catchUp = buildCatchUp(root, state);
        const level = isFeedLevel(state.feed) ? state.feed : "merges";
        session.feed = startActivityFeed({
          root,
          send: (update) => {
            server.sendNotification("session/update", { sessionId, update });
          },
          sendCard: sessionCardSink(session),
          readMode: () => currentModeId(sessionOpen.readLiveness(root), sessionOpen.readPaused(root)),
          intervalMs: options.feedIntervalMs,
          seedCursor: catchUp.cursor,
          onCursor: (cursor) => store.saveCursor(cursor),
        });
        session.feed.setLevel(level);
        sendUpdatesAfterResponse(sessionId, [agentMessageChunk(catchUp.message)]);
        return {
          sessionId,
          modes: { currentModeId: currentModeId(liveness, paused), availableModes: AGENT_MODES },
          // Both options again; the resumed session's `send to` starts at the director (the
          // state file persists the feed level, not the pick).
          configOptions: sessionConfigOptions(session),
        };
      }
      case "session/set_config_option": {
        const sessionId = args.sessionId;
        const session = typeof sessionId === "string" ? sessions.get(sessionId) : undefined;
        if (session === undefined)
          throw new RpcError(INVALID_PARAMS_CODE, `unknown session: ${String(sessionId)}`);
        if (session.feed === undefined)
          throw new RpcError(INVALID_PARAMS_CODE, "this session has no config options");
        if (args.optionId === SEND_TO_OPTION_ID) {
          // Part 12/13: the role picker. The value must be one of the roles `send to` offers
          // now; the session keeps the pick until the role stops being enabled or the process
          // is recycled.
          const root = session.toplevel ?? session.cwd;
          if (typeof args.value !== "string" || !sendToRoleIds(root).includes(args.value))
            throw new RpcError(INVALID_PARAMS_CODE, `unknown send-to role: ${String(args.value)}`);
          session.sendTo = args.value;
          // The answer carries the whole option list at the new values (part 4b's shape).
          return configOptionUpdate(sessionConfigOptions(session));
        }
        if (args.optionId !== "feed")
          throw new RpcError(INVALID_PARAMS_CODE, `unknown config option: ${String(args.optionId)}`);
        if (!isFeedLevel(args.value))
          throw new RpcError(INVALID_PARAMS_CODE, `unknown feed level: ${String(args.value)}`);
        session.feed.setLevel(args.value);
        // Part 9: the level persists, so a resumed session reopens at it.
        session.state?.setFeed(args.value);
        // The answer carries the updated options at the new level (plans/paseo-acp.md part 4b).
        return configOptionUpdate(sessionConfigOptions(session));
      }
      case "session/set_mode": {
        // D12's power switch (part 6): stopped stops now, running launches when down and
        // resumes when paused, paused pauses and is refused while the team is stopped. The
        // part 4b watch answers any change with its own current_mode_update; this one sends
        // the picker's move right after the answer.
        const sessionId = args.sessionId;
        const session = typeof sessionId === "string" ? sessions.get(sessionId) : undefined;
        if (session === undefined)
          throw new RpcError(INVALID_PARAMS_CODE, `unknown session: ${String(sessionId)}`);
        const modeId = args.modeId;
        if (typeof modeId !== "string" || !AGENT_MODES.some((m) => m.id === modeId))
          throw new RpcError(INVALID_PARAMS_CODE, `unknown mode: ${String(modeId)}`);
        const ctx = commandContext(session);
        const applied = await applyAcpMode(modeId, ctx, controls);
        syncFromContext(session, ctx);
        sendUpdatesAfterResponse(session.sessionId, [currentModeUpdate(applied.currentModeId)]);
        return { currentModeId: applied.currentModeId };
      }
      case "session/prompt": {
        const sessionId = args.sessionId;
        const session = typeof sessionId === "string" ? sessions.get(sessionId) : undefined;
        if (session === undefined)
          throw new RpcError(INVALID_PARAMS_CODE, `unknown session: ${String(sessionId)}`);
        const text = promptText(args.prompt);
        // The attached images (part 8): data-carrying `image` blocks, in the inbox's input
        // shape. They ride a plain message to the director or a `/prompt` to its role.
        const attachments = imageDataToInputs(imageDataBlocks(args.prompt));
        const trimmed = text.trim();
        if (trimmed.startsWith("/")) {
          // Part 6: a slash command runs its core and replies once; a bad argument answers
          // with the CLI's own wording, and a command that moves availability (e.g. /start,
          // /init) re-answers `available_commands_update` right after the reply.
          const ctx = commandContext(session);
          // Part 8: a complete, offered `/prompt <role> <text>` opens a prompt turn against
          // that role's queue instead of a one-line reply; the images (if any) ride it. An
          // image on any other command — or on an incomplete `/prompt` — is refused with the
          // one sentence; everything else falls through to runAcpCommand, whose offer check
          // and shape error answer the partial `/prompt`.
          const target = parsePromptCommand(trimmed);
          const promptTurn = target !== null && target.roleWord !== "" && target.body !== "" &&
            availableCommandNames(ctx, controls).includes("prompt") ? target : null;
          if (attachments.length > 0 && promptTurn === null) {
            server.sendNotification("session/update", {
              sessionId: session.sessionId,
              update: agentMessageChunk(IMAGES_ON_COMMAND_REPLY),
            });
            return { stopReason: "end_turn" };
          }
          if (promptTurn !== null) {
            // An unknown role answers with the CLI's suggestion wording and queues nothing.
            let role: string;
            try {
              role = await resolveAcpPromptRole(ctx.root, promptTurn.roleWord, controls);
            } catch (err) {
              server.sendNotification("session/update", {
                sessionId: session.sessionId,
                update: agentMessageChunk(errorMessage(err)),
              });
              return { stopReason: "end_turn" };
            }
            return startSessionTurn(
              session, role, promptTurn.body,
              attachments.length > 0 ? attachments : undefined,
            );
          }
          const before = availableCommands(ctx, controls).map((c) => c.name).join(",");
          let replyText: string;
          try {
            replyText = await runAcpCommand(trimmed, ctx, controls);
          } catch (err) {
            replyText = errorMessage(err);
          }
          syncFromContext(session, ctx);
          if (session.initialized && session.toplevel !== null) attachFeed(session, session.toplevel);
          const after = availableCommands(ctx, controls).map((c) => c.name).join(",");
          const offerUpdate = before === after
            ? null
            : availableCommandsUpdate(availableCommands(ctx, controls));
          server.sendNotification("session/update", {
            sessionId: session.sessionId,
            update: agentMessageChunk(replyText),
          });
          if (offerUpdate !== null)
            sendUpdatesAfterResponse(session.sessionId, [offerUpdate]);
          return { stopReason: "end_turn" };
        }
        // An uninitialized session and an empty prompt keep the one-line refusal; plain text
        // in an initialized session is a director prompt (part 5a).
        if (!session.initialized || trimmed === "") {
          server.sendNotification("session/update", {
            sessionId: session.sessionId,
            update: agentMessageChunk(NOT_SUPPORTED_TEXT),
          });
          return { stopReason: "end_turn" };
        }
        // Plain text in an initialized session is a prompt to the `send to` role (part 12/13;
        // `director` until the session picks another) whose images, if any, ride to that
        // role's queue (part 8); the turn submits it, follows the event log, and answers when
        // the run does. A picked role that tumwater.json has disabled or removed since the
        // pick falls back to the director with one agent message, and the config_option_update
        // re-sends the choices at the fallback. `/prompt <role>` overrides the pick for one
        // message and never changes it.
        const allowed = sendToRoleIds(session.toplevel ?? session.cwd);
        let role = session.sendTo;
        if (!allowed.includes(role)) {
          const lost = role;
          session.sendTo = DIRECTOR_ROLE;
          role = DIRECTOR_ROLE;
          server.sendNotification("session/update", {
            sessionId: session.sessionId,
            update: agentMessageChunk(sendToFallbackMessage(lost)),
          });
          server.sendNotification("session/update", {
            sessionId: session.sessionId,
            update: configOptionUpdate(sessionConfigOptions(session)),
          });
        }
        return startSessionTurn(session, role, text, attachments.length > 0 ? attachments : undefined);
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
    // The yield-window park checks first: a finished turn stays on the session after it
    // answers (the feed's skip hook needs it), so a turn check ahead of this would swallow
    // the cancel of every prompt after the session's first. One between prompts is a
    // no-op, as part 1 had it.
    if (inPrompt.has(sessionId)) {
      pendingCancels.add(sessionId);
      return;
    }
    sessions.get(sessionId)?.turn?.cancel();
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
      // Part 9: the final cursor and pending set reach the state file before the process goes.
      s.state?.close();
    }
  };
  options.input.once("end", stopFeeds);
  options.input.once("close", stopFeeds);
  return server;
}
