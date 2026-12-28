/** The `tumwater acp` request and notification handlers, one module function per RPC method
 * (src/acp/acp-server.ts wires them over the JSON-RPC transport). Every handler takes the
 * resolved `AcpServerCtx` — the injected dependencies, the mutable session state, and the send
 * path wrapping the server's `sendNotification` — and the parsed args, returning the same value
 * or throwing the same `RpcError` the inline switch cases returned before the split. The eight
 * helper closures (`sendUpdatesAfterResponse`, `commandContext`, `syncFromContext`,
 * `sessionCardSink`, `sessionConfigOptions`, `attachFeed`, `startSessionTurn`,
 * `requireSession`) live here too, as module functions over the ctx. */

import path from "node:path";
import { errorMessage } from "../text/text.js";
import { objectOrEmpty } from "../files/json-object.js";
import {
  INVALID_PARAMS_CODE,
  methodNotFound,
  RpcError,
} from "./acp-rpc.js";
import {
  AGENT_MODES,
  elsewhereError,
  currentModeId,
  openTeamSession,
  teamMessage,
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
import { MODEL_OPTION_ID, THOUGHT_LEVEL_OPTION_ID, currentModelValue, modelConfigOptions } from "./acp-model-option.js";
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
  runAcpCommand,
  type CommandContext,
  type TeamControlDeps,
} from "./acp-commands.js";
import { parsePromptCommand, resolveAcpPromptRole } from "./acp-inbox-commands.js";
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
import { PACKAGE_JSON, packageVersion } from "../version.js";

/** The ACP protocol version the agent answers `initialize` with (ACP v1). */
export const PROTOCOL_VERSION = 1;

/** The agent's name and package version, the identity half of the `initialize` result. */
export function agentInfo(): { name: string; version: string } {
  const { version } = packageVersion(PACKAGE_JSON);
  return { name: "tumwater", version: version ?? "0.0.0" };
}

/** The capabilities the agent advertises in its `initialize` result: `loadSession` (what Paseo
 * requires to reopen a closed agent through `session/load`), the `session.resume` capability
 * (plans/paseo-acp.md part 9, fact 10 — what lets other clients reconnect a recycled process with
 * `session/resume` instead of opening a new session), and image prompt attachments (part 8: ACP
 * `image` blocks ride the prompt into the inbox's image pipeline); audio and embedded context stay
 * out. */
export function agentCapabilities(): Record<string, unknown> {
  return {
    loadSession: true,
    sessionCapabilities: { resume: {} },
    promptCapabilities: { image: true, audio: false, embeddedContext: false },
  };
}

/** One open session: its checkout, whether that checkout is initialized, and the names the
 * first message renders. Later parts hang the team attachment and the turn state off it. */
export interface AcpSession {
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
  /** Set when the open left a stopped team unlaunched (no `_meta` ask): the first prompt, a
   * `running` or `paused` mode pick or the grace timer launches it once (plans/paseo-acp.md
   * part 4a). */
  awaitingLaunch?: boolean;
  launchTimer?: ReturnType<typeof setTimeout>;
  /** The deferred launch once started; a later trigger awaits it instead of launching again. */
  launch?: Promise<void>;
  /** The role a plain message follows (part 12/13's `send to` picker): `director` until the
   * session picks another, and back to `director` when the picked role stops being enabled. */
  sendTo: string;
}

/** Everything a handler may touch, built once by `runAcpServer` (src/acp/acp-server.ts): the
 * resolved dependencies (each an injected fake in tests), the mutable session state, and the
 * send path — `send` posts one `session/update` for a session, `sendRaw` posts any
 * notification the transport carries (the card sink's `_tumwater/card`). */
export interface AcpServerCtx {
  resolveToplevel: (dir: string) => Promise<string | null>;
  readBranch: (root: string) => Promise<string | null>;
  hasConfig: (toplevel: string) => boolean;
  newSessionId: () => string;
  version: string;
  sessionOpen: SessionOpenDeps;
  controls: TeamControlDeps;
  /** The activity feed's poll interval in ms; tests shrink it. */
  feedIntervalMs?: number;
  /** How long a deferred open waits before launching a stopped team; tests shrink it. */
  launchGraceMs: number;
  sessions: Map<string, AcpSession>;
  inPrompt: Set<string>;
  pendingCancels: Set<string>;
  send: (sessionId: string, update: unknown) => void;
  sendRaw: (method: string, params: unknown) => void;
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

/** The live session `args.sessionId` names, or the one `unknown session` RpcError the
 * handlers that take a session id (set_config_option, set_mode, prompt) all answered with. */
function requireSession(ctx: AcpServerCtx, args: Record<string, unknown>): AcpSession {
  const sessionId = args.sessionId;
  const session = typeof sessionId === "string" ? ctx.sessions.get(sessionId) : undefined;
  if (session === undefined)
    throw new RpcError(INVALID_PARAMS_CODE, `unknown session: ${String(sessionId)}`);
  return session;
}

/** The resume path's one refusal, built for both of its miss arms: a malformed id and a state
 * load that finds no readable file. One wording is the contract — loadSessionState's doc
 * (acp-session-state.ts) names it: every "no saved state" case answers this same JSON-RPC
 * error, never a corrupt-file variant, so the two arms cannot drift apart. */
function unknownSessionStateError(sessionId: string): RpcError {
  return new RpcError(
    INVALID_PARAMS_CODE,
    `unknown session ${sessionId}: no saved session state in this checkout — open a new agent instead`,
  );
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

// The session/new response writes first; the updates follow as session/updates the peer
// translates into timeline cards (plans/paseo-acp.md fact 2 — between turns are shown).
// The handler returns on a promise-resolution microtask so the transport writes the
// response, then the setImmediate macrotask sends the notification strictly after it —
// awaiting here instead would hold the response until after the notification, reversing
// the order.
function sendUpdatesAfterResponse(ctx: AcpServerCtx, sessionId: string, updates: unknown[]): void {
  setImmediate(() => {
    for (const update of updates) ctx.send(sessionId, update);
  });
}

/** The slash-command context a session presents: its root (the toplevel, or the cwd until
 * `/init` seeds a repository there) and its initialized flag. */
function commandContext(session: AcpSession): CommandContext {
  return {
    root: session.toplevel ?? session.cwd,
    initialized: session.initialized,
  };
}

/** Folds a command run's context back into the session: `/init` flips `initialized`, and a
 * seeded repository's toplevel is the cwd the init ran in. */
function syncFromContext(session: AcpSession, commandCtx: CommandContext): void {
  session.initialized = commandCtx.initialized;
  if (session.initialized && session.toplevel === null) session.toplevel = session.cwd;
}

/** The card sink one session's cards ride (part 6/13), or undefined for a session that did
 * not ask for cards. */
function sessionCardSink(
  ctx: AcpServerCtx,
  session: AcpSession,
): ((card: TumwaterCard) => void) | undefined {
  return session.cards
    ? cardSink(session.sessionId, (method, params) => ctx.sendRaw(method, params))
    : undefined;
}

/** The session's whole config-option list at its current values (part 12/13): the feed
 * level the live feed reports and `send to` at the session's picked role, with the choices
 * re-read from tumwater.json so a config change lands on the next answer. */
function sessionConfigOptions(session: AcpSession): ConfigOption[] {
  const root = session.toplevel ?? session.cwd;
  return [
    ...modelConfigOptions(root),
    ...feedConfigOptions(session.feed?.getLevel() ?? "merges"),
    ...sendToConfigOptions(session.sendTo, sendToRoleIds(root)),
  ];
}

/** The feed's model watch (part 1/3): the mode poll reads the model option's value, and a move
 * sends the session's whole option list again, so Paseo's copy follows a tumwater.json edit. */
function feedModelWatch(ctx: AcpServerCtx, session: AcpSession, root: string): {
  readModel: () => string | undefined;
  onModelChange: () => void;
} {
  return {
    readModel: () => currentModelValue(root),
    onModelChange: () => ctx.send(session.sessionId, configOptionUpdate(sessionConfigOptions(session))),
  };
}

/** Part 4b's activity feed: tails the event log from its end and sends mode updates. Called
 * at open on an initialized checkout and again after `/init` initializes one. */
function attachFeed(ctx: AcpServerCtx, session: AcpSession, root: string): void {
  if (session.feed !== undefined) return;
  session.feed = startActivityFeed({
    root,
    send: (update) => ctx.send(session.sessionId, update),
    sendCard: sessionCardSink(ctx, session),
    readMode: () => currentModeId(ctx.sessionOpen.readLiveness(root), ctx.sessionOpen.readPaused(root)),
    intervalMs: ctx.feedIntervalMs,
    // The session's own open prompt turn (part 5a) shows its run's cards and its prompt
    // events; the feed never repeats them. Another session's feed is unaffected.
    isOwnTurn: (ev) => session.turn?.isOwnEvent(ev) ?? false,
    // Part 9: when the session opened its reattach state file, every delivered batch
    // advances the persisted cursor, so the process Paseo recycles later resumes from here.
    onCursor: session.state === undefined ? undefined : (cursor) => session.state?.saveCursor(cursor),
    ...feedModelWatch(ctx, session, root),
  });
}

/** The sentence an `image` block on a command that takes no attachments gets: images ride a
 * plain message (the director's queue) or a `/prompt <role> <text>` turn (part 8). */
const IMAGES_ON_COMMAND_REPLY =
  "images attach to a plain message or `/prompt <role> <text>` — this command takes text only";

/** Opens a prompt turn (parts 5a/8) for one text-with-images prompt to `role`'s queue: the
 * yield window a `session/cancel` in the pipe parks in, the session's turn slot, the reattach
 * pending record (part 9, under the prompt's own role), and the stop-on-answer. */
async function startSessionTurn(
  ctx: AcpServerCtx,
  session: AcpSession,
  role: string,
  text: string,
  images?: PromptImageInput[],
): Promise<{ stopReason: string }> {
  // Yield one loop pass so a session/cancel already in the peer's pipe is read before the
  // turn exists; a cancel in the window answers `cancelled` without queueing.
  ctx.inPrompt.add(session.sessionId);
  await new Promise<void>((resolve) => setImmediate(resolve));
  ctx.inPrompt.delete(session.sessionId);
  if (ctx.pendingCancels.delete(session.sessionId)) return { stopReason: "cancelled" };
  const turn = startPromptTurn({
    root: session.toplevel ?? session.cwd,
    role,
    text,
    images,
    send: (update) => ctx.send(session.sessionId, update),
    sendCard: sessionCardSink(ctx, session),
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
}

function cancelSession(ctx: AcpServerCtx, sessionId: unknown): void {
  if (typeof sessionId !== "string") return;
  // The yield-window park checks first: a finished turn stays on the session after it
  // answers (the feed's skip hook needs it), so a turn check ahead of this would swallow
  // the cancel of every prompt after the session's first. One between prompts is a
  // no-op, as part 1 had it.
  if (ctx.inPrompt.has(sessionId)) {
    ctx.pendingCancels.add(sessionId);
    return;
  }
  ctx.sessions.get(sessionId)?.turn?.cancel();
}

/** `initialize`: the protocol version, the capabilities, and the agent's identity at its
 * resolved version. */
function handleInitialize(ctx: AcpServerCtx): unknown {
  return {
    protocolVersion: PROTOCOL_VERSION,
    agentCapabilities: agentCapabilities(),
    agentInfo: { ...agentInfo(), version: ctx.version },
  };
}

/** The AcpSession record both session openers — `session/new` and `session/resume` — start
 * from: the project name (the resolved toplevel's basename, falling back to `cwd` when the
 * toplevel carries no name of its own) and the branch (null when no toplevel resolves),
 * derived from the cwd's resolved toplevel; the cards request read from the opener's `_meta`;
 * and the director as the default send-to. One home so the two openers cannot drift on the
 * derived names or the record shape; `session/new` reads the derived pair back off the record
 * for the team-open call. */
async function openSessionRecord(
  ctx: AcpServerCtx,
  args: Record<string, unknown>,
  sessionId: string,
  cwd: string,
  toplevel: string | null,
  initialized: boolean,
): Promise<AcpSession> {
  const project = path.basename(toplevel ?? cwd) || cwd;
  const branch = toplevel === null ? null : await ctx.readBranch(toplevel);
  return {
    sessionId,
    cwd,
    toplevel,
    initialized,
    project,
    branch,
    cards: cardsRequested(args._meta),
    sendTo: DIRECTOR_ROLE,
  };
}

/** The launch a deferred open waited for: starts the stopped team, then answers the mode
 * update and the greeting the open would have sent had it launched at once. */
async function launchDeferredTeam(
  deps: SessionOpenDeps,
  s: { toplevel: string; branch: string | null },
): Promise<{ sessionUpdate: string; [key: string]: unknown }[]> {
  const outcome = await deps.launchTeam(s.toplevel, []);
  const liveness = deps.readLiveness(s.toplevel);
  const paused = deps.readPaused(s.toplevel);
  const facts = deps.readTeamFacts(s.toplevel, { branch: s.branch, state: liveness.state });
  return [
    currentModeUpdate(currentModeId(liveness, paused)),
    agentMessageChunk(teamMessage(liveness, outcome, facts)),
  ];
}

/** Arms the grace timer of a deferred open: a session still connected after `launchGraceMs`
 * is real, so it launches. The timer is unref'd so it never keeps the process alive alone. */
function armDeferredLaunch(ctx: AcpServerCtx, session: AcpSession): void {
  session.awaitingLaunch = true;
  session.launchTimer = setTimeout(() => void settleSessionLaunch(ctx, session), ctx.launchGraceMs);
  session.launchTimer.unref();
}

/** Drops a deferred open's pending launch: the peer closed or chose stopped before the session
 * proved real. A launch already started is left to finish. */
export function cancelSessionLaunch(session: AcpSession): void {
  if (session.launchTimer !== undefined) clearTimeout(session.launchTimer);
  session.launchTimer = undefined;
  session.awaitingLaunch = false;
}

/** Whether a deferred launch is pending or in flight: only then does a trigger wait, so an
 * ordinary prompt keeps its turn's timing (an extra tick would let a queued cancel land early). */
function launchWaits(session: AcpSession): boolean {
  return session.awaitingLaunch === true || session.launch !== undefined;
}

/** Launches a deferred open's stopped team once, then sends its mode update and greeting. Every
 * trigger (a prompt, a `running` or `paused` pick, the grace timer) calls this; the first starts
 * the launch and the rest await it, so the launch runs exactly once. Resolves at once when
 * nothing waits. */
function settleSessionLaunch(ctx: AcpServerCtx, session: AcpSession): Promise<void> {
  if (session.launch === undefined && session.awaitingLaunch === true && session.toplevel !== null) {
    cancelSessionLaunch(session);
    const toplevel = session.toplevel;
    session.launch = launchDeferredTeam(ctx.sessionOpen, { toplevel, branch: session.branch }).then(
      (updates) => {
        for (const update of updates) ctx.send(session.sessionId, update);
      },
      // The grace timer awaits nothing, so a throw must not escape as an unhandled rejection
      // and take the ACP process down: report it, as a failed launch at open would be.
      (err: unknown) => {
        const reason = err instanceof Error ? err.message : String(err);
        ctx.send(session.sessionId, agentMessageChunk(`Could not start the Tumwater team: ${reason}`));
      },
    );
  }
  return session.launch ?? Promise.resolve();
}

/** `session/new`: opens the session — attach, start or refuse on an initialized checkout
 * (part 4a), or the `/init` offer with no modes on an uninitialized one (D10) — then writes
 * the response first and the updates after it. */
async function handleSessionNew(ctx: AcpServerCtx, args: Record<string, unknown>): Promise<unknown> {
  const cwd = args.cwd;
  if (typeof cwd !== "string" || cwd === "")
    throw new RpcError(INVALID_PARAMS_CODE, "session/new needs a cwd directory");
  const toplevel = await ctx.resolveToplevel(cwd);
  const initialized = toplevel !== null && ctx.hasConfig(toplevel);
  const session = await openSessionRecord(ctx, args, ctx.newSessionId(), cwd, toplevel, initialized);
  if (!initialized) {
    ctx.sessions.set(session.sessionId, session);
    const message = notInitializedMessage(session);
    // D10: an uninitialized session offers only /help, /init and /status (part 6).
    sendUpdatesAfterResponse(ctx, session.sessionId, [
      agentMessageChunk(message),
      availableCommandsUpdate(availableCommands(commandContext(session), ctx.controls)),
    ]);
    return { sessionId: session.sessionId };
  }
  // Part 4a: attach, start or refuse before the session exists — an elsewhere refusal
  // leaves no session behind, and a failed launch still opens one. Without the plugin's
  // `_meta` ask the open may be a discovery read, so a stopped team waits for proof.
  const opened = await openTeamSession(
    ctx.sessionOpen,
    { toplevel, project: session.project, branch: session.branch },
    { deferLaunch: !session.cards },
  );
  ctx.sessions.set(session.sessionId, session);
  if (opened.pendingLaunch === true) armDeferredLaunch(ctx, session);
  // Part 9: the reattach state file opens here — old sessions' state pruned, the new
  // one seeded and written before the response; the feed's seed cursor lands in it.
  pruneSessionStates(toplevel, Date.now());
  session.state = openSessionStateStore(toplevel, session.sessionId, initialState(cwd, { offset: 0, ts: 0 }, "merges"));
  // Part 4b: the activity feed attaches at open and tails the event log from its end —
  // no history replay. The mode reads ride the same injected session-open deps, so a
  // pause marker or lease written by any process answers a current_mode_update.
  attachFeed(ctx, session, toplevel);
  session.state?.flush();
  // Same ordering as above: the response writes first, then the title update and the
  // one greeting, then the command table this session offers (part 6).
  sendUpdatesAfterResponse(ctx, session.sessionId, [
    ...opened.updates,
    availableCommandsUpdate(availableCommands(commandContext(session), ctx.controls)),
  ]);
  return {
    sessionId: session.sessionId,
    modes: opened.modes,
    // Both session options (part 12/13): the `feed` select and the `send to` role
    // picker beside it, default director.
    configOptions: sessionConfigOptions(session),
  };
}

/** `session/load` and `session/resume` (part 9): Paseo reopens a closed agent through
 * `session/load` (it requires `loadSession`), other clients reconnect a recycled process through
 * `session/resume` — the saved state answers, the liveness read re-runs (the elsewhere refusal
 * included), and one catch-up message covers the gap. Never starts a team. */
async function handleSessionResume(
  ctx: AcpServerCtx,
  args: Record<string, unknown>,
  method: string,
): Promise<unknown> {
  const sessionId = args.sessionId;
  const cwd = args.cwd;
  if (typeof sessionId !== "string" || typeof cwd !== "string" || cwd === "") {
    throw new RpcError(INVALID_PARAMS_CODE, `${method} needs a session id and a cwd directory`);
  }
  if (!isAcpSessionId(sessionId)) throw unknownSessionStateError(sessionId);
  const toplevel = await ctx.resolveToplevel(cwd);
  const root = toplevel ?? cwd;
  const state = loadSessionState(root, sessionId);
  if (state === null) throw unknownSessionStateError(sessionId);
  const liveness = ctx.sessionOpen.readLiveness(root);
  if (liveness.state === "elsewhere") throw elsewhereError(liveness);
  const paused = ctx.sessionOpen.readPaused(root);
  const session = await openSessionRecord(ctx, args, sessionId, cwd, toplevel, true);
  ctx.sessions.set(sessionId, session);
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
    send: (update) => ctx.send(sessionId, update),
    sendCard: sessionCardSink(ctx, session),
    readMode: () => currentModeId(ctx.sessionOpen.readLiveness(root), ctx.sessionOpen.readPaused(root)),
    intervalMs: ctx.feedIntervalMs,
    seedCursor: catchUp.cursor,
    onCursor: (cursor) => store.saveCursor(cursor),
    ...feedModelWatch(ctx, session, root),
  });
  session.feed.setLevel(level);
  sendUpdatesAfterResponse(ctx, sessionId, [agentMessageChunk(catchUp.message)]);
  return {
    sessionId,
    modes: { currentModeId: currentModeId(liveness, paused), availableModes: AGENT_MODES },
    // Both options again; the resumed session's `send to` starts at the director (the
    // state file persists the feed level, not the pick).
    configOptions: sessionConfigOptions(session),
  };
}

/** `session/set_config_option` (part 12/13): the `send to` role picker or the `feed` level;
 * the answer carries the whole option list at the new values. */
async function handleSessionSetConfigOption(ctx: AcpServerCtx, args: Record<string, unknown>): Promise<unknown> {
  const session = requireSession(ctx, args);
  if (session.feed === undefined)
    throw new RpcError(INVALID_PARAMS_CODE, "this session has no config options");
  if (args.configId === SEND_TO_OPTION_ID) {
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
  // Part 1/3: the model and thought-level options never write. Paseo re-sends the saved values on
  // every open and resume, so any value answers the current list and leaves tumwater.json alone.
  if (args.configId === MODEL_OPTION_ID || args.configId === THOUGHT_LEVEL_OPTION_ID)
    return configOptionUpdate(sessionConfigOptions(session));
  if (args.configId !== "feed")
    throw new RpcError(INVALID_PARAMS_CODE, `unknown config option: ${String(args.configId)}`);
  if (!isFeedLevel(args.value))
    throw new RpcError(INVALID_PARAMS_CODE, `unknown feed level: ${String(args.value)}`);
  session.feed.setLevel(args.value);
  // Part 9: the level persists, so a resumed session reopens at it.
  session.state?.setFeed(args.value);
  // The answer carries the updated options at the new level (plans/paseo-acp.md part 4b).
  return configOptionUpdate(sessionConfigOptions(session));
}

/** `session/set_mode` (D12's power switch, part 6): stopped stops now, running launches when
 * down and resumes when paused, paused pauses and is refused while the team is stopped. */
async function handleSessionSetMode(ctx: AcpServerCtx, args: Record<string, unknown>): Promise<unknown> {
  const session = requireSession(ctx, args);
  const modeId = args.modeId;
  if (typeof modeId !== "string" || !AGENT_MODES.some((m) => m.id === modeId))
    throw new RpcError(INVALID_PARAMS_CODE, `unknown mode: ${String(modeId)}`);
  // A pick of running or paused proves the session real: the deferred launch runs first, so
  // the mode applies to the team it started. A pick of stopped means no start is wanted any more.
  if (modeId === "stopped") cancelSessionLaunch(session);
  else if (launchWaits(session)) await settleSessionLaunch(ctx, session);
  const commandCtx = commandContext(session);
  const applied = await applyAcpMode(modeId, commandCtx, ctx.controls);
  syncFromContext(session, commandCtx);
  sendUpdatesAfterResponse(ctx, session.sessionId, [currentModeUpdate(applied.currentModeId)]);
  return { currentModeId: applied.currentModeId };
}

/** A session/prompt slash command (part 6): a complete, offered `/prompt <role> <text>` opens
 * a prompt turn against that role's queue (part 8's images ride it); an image on any other
 * command is refused with the one sentence; otherwise the command runs its core, replies once,
 * and re-answers `available_commands_update` when it moved availability. */
async function runSlashCommand(
  ctx: AcpServerCtx,
  session: AcpSession,
  trimmed: string,
  attachments: PromptImageInput[],
): Promise<{ stopReason: string }> {
  const commandCtx = commandContext(session);
  const target = parsePromptCommand(trimmed);
  const promptTurn = target !== null && target.roleWord !== "" && target.body !== "" &&
    availableCommandNames(commandCtx, ctx.controls).includes("prompt") ? target : null;
  if (attachments.length > 0 && promptTurn === null) {
    ctx.send(session.sessionId, agentMessageChunk(IMAGES_ON_COMMAND_REPLY));
    return { stopReason: "end_turn" };
  }
  if (promptTurn !== null) {
    // An unknown role answers with the CLI's suggestion wording and queues nothing.
    let role: string;
    try {
      role = await resolveAcpPromptRole(commandCtx.root, promptTurn.roleWord, ctx.controls);
    } catch (err) {
      ctx.send(session.sessionId, agentMessageChunk(errorMessage(err)));
      return { stopReason: "end_turn" };
    }
    return startSessionTurn(
      ctx,
      session, role, promptTurn.body,
      attachments.length > 0 ? attachments : undefined,
    );
  }
  const before = availableCommands(commandCtx, ctx.controls).map((c) => c.name).join(",");
  let replyText: string;
  try {
    replyText = await runAcpCommand(trimmed, commandCtx, ctx.controls);
  } catch (err) {
    replyText = errorMessage(err);
  }
  syncFromContext(session, commandCtx);
  if (session.initialized && session.toplevel !== null) attachFeed(ctx, session, session.toplevel);
  const after = availableCommands(commandCtx, ctx.controls).map((c) => c.name).join(",");
  const offerUpdate = before === after
    ? null
    : availableCommandsUpdate(availableCommands(commandCtx, ctx.controls));
  ctx.send(session.sessionId, agentMessageChunk(replyText));
  if (offerUpdate !== null)
    sendUpdatesAfterResponse(ctx, session.sessionId, [offerUpdate]);
  return { stopReason: "end_turn" };
}

/** `session/prompt` (parts 5a/8/12): a slash command runs its core, plain text in an
 * initialized session is a prompt to the `send to` role whose images ride to that role's
 * queue, and an uninitialized session or an empty prompt keeps the one-line refusal. */
async function handleSessionPrompt(ctx: AcpServerCtx, args: Record<string, unknown>): Promise<unknown> {
  const session = requireSession(ctx, args);
  // A prompt proves the session is real: a deferred open's team launches before it runs.
  if (launchWaits(session)) await settleSessionLaunch(ctx, session);
  const text = promptText(args.prompt);
  // The attached images (part 8): data-carrying `image` blocks, in the inbox's input
  // shape. They ride a plain message to the director or a `/prompt` to its role.
  const attachments = imageDataToInputs(imageDataBlocks(args.prompt));
  const trimmed = text.trim();
  if (trimmed.startsWith("/")) return runSlashCommand(ctx, session, trimmed, attachments);
  // An uninitialized session and an empty prompt keep the one-line refusal; plain text
  // in an initialized session is a director prompt (part 5a).
  if (!session.initialized || trimmed === "") {
    ctx.send(session.sessionId, agentMessageChunk(NOT_SUPPORTED_TEXT));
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
    ctx.send(session.sessionId, agentMessageChunk(sendToFallbackMessage(lost)));
    ctx.send(session.sessionId, configOptionUpdate(sessionConfigOptions(session)));
  }
  return startSessionTurn(ctx, session, role, text, attachments.length > 0 ? attachments : undefined);
}

/** One request: the per-method handlers above; an unknown method throws the transport's
 * method-not-found error. */
export async function handleRequest(ctx: AcpServerCtx, method: string, params: unknown): Promise<unknown> {
  const args = objectOrEmpty(params);
  switch (method) {
    case "initialize":
      return handleInitialize(ctx);
    case "session/new":
      return handleSessionNew(ctx, args);
    case "session/resume":
    case "session/load":
      return handleSessionResume(ctx, args, method);
    case "session/set_config_option":
      return handleSessionSetConfigOption(ctx, args);
    case "session/set_mode":
      return handleSessionSetMode(ctx, args);
    case "session/prompt":
      return handleSessionPrompt(ctx, args);
    case "session/cancel": {
      // The plan calls cancel a notification; a client may still send it as a request, so
      // both shapes land here and the request form answers null at once (fact 4: Paseo
      // stops a process that does not answer its cancel).
      cancelSession(ctx, args.sessionId);
      return null;
    }
    default:
      throw methodNotFound(method);
  }
}

/** One notification: the client's post-initialize `initialized` (nothing to do in part 1)
 * and the notification form of `session/cancel`. */
export function handleNotify(ctx: AcpServerCtx, method: string, params: unknown): void {
  const args = objectOrEmpty(params);
  switch (method) {
    case "session/cancel":
      cancelSession(ctx, args.sessionId);
      return;
    case "initialized":
      // The client's post-initialize notification; nothing to do in part 1.
      return;
    default:
      throw methodNotFound(method);
  }
}
