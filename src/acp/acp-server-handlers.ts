/** The `tumwater acp` request and notification handlers, one module function per RPC method
 * (src/acp/acp-server.ts wires them over the JSON-RPC transport). Every handler takes the
 * resolved `AcpServerCtx` — the injected dependencies, the mutable session state, and the send
 * path wrapping the server's `sendNotification` — and the parsed args, returning the same value
 * or throwing the same `RpcError` the inline switch cases returned before the split. The
 * session runtime (session record, deferred launch, feed attach, config options, prompt-turn
 * start/cancel) lives in acp-session-runtime.ts; the handlers call it over the ctx. */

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
} from "./acp-session-open.js";
import {
  SEND_TO_OPTION_ID,
  sendToRoleIds,
  sendToFallbackMessage,
} from "./acp-config-options.js";
import { startActivityFeed, isFeedLevel } from "./acp-feed.js";
import { MODEL_OPTION_ID, THOUGHT_LEVEL_OPTION_ID } from "./acp-model-option.js";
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
} from "./acp-commands.js";
import { parsePromptCommand, resolveAcpPromptRole } from "./acp-inbox-commands.js";
import {
  initialState,
  isAcpSessionId,
  loadSessionState,
  openSessionStateStore,
  pruneSessionStates,
} from "./acp-session-state.js";
import { buildCatchUp } from "./acp-catch-up.js";
import { imageDataBlocks, imageDataToInputs } from "./acp-images.js";
import type { PromptImageInput } from "../inbox/inbox-attachments.js";
import { DIRECTOR_ROLE } from "../roles/roles.js";
import { PACKAGE_JSON, packageVersion } from "../version.js";
import {
  attachFeed,
  armDeferredLaunch,
  cancelSession,
  cancelSessionLaunch,
  feedModelWatch,
  launchWaits,
  openSessionRecord,
  sessionCardSink,
  sessionConfigOptions,
  settleSessionLaunch,
  startSessionTurn,
  type AcpServerCtx,
  type AcpSession,
} from "./acp-session-runtime.js";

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

/** `initialize`: the protocol version, the capabilities, and the agent's identity at its
 * resolved version. */
function handleInitialize(ctx: AcpServerCtx): unknown {
  return {
    protocolVersion: PROTOCOL_VERSION,
    agentCapabilities: agentCapabilities(),
    agentInfo: { ...agentInfo(), version: ctx.version },
  };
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

/** The sentence an `image` block on a command that takes no attachments gets: images ride a
 * plain message (the director's queue) or a `/prompt <role> <text>` turn (part 8). */
const IMAGES_ON_COMMAND_REPLY =
  "images attach to a plain message or `/prompt <role> <text>` — this command takes text only";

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
