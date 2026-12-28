/** The ACP server's session runtime: the AcpSession/AcpServerCtx contract, the session record
 * and deferred-launch lifecycle, the activity feed attach and model watch, the config-option
 * list, and prompt-turn start/cancel. The RPC method handlers in acp-server-handlers.ts call
 * these over the ctx; this module imports no handler code, so the two never cycle. */
import path from "node:path";
import { DIRECTOR_ROLE } from "../roles/roles.js";
import { promptPreview } from "../inbox/inbox.js";
import type { PromptImageInput } from "../inbox/inbox-attachments.js";
import { cardSink, cardsRequested, type TumwaterCard } from "./acp-cards.js";
import { currentModeId, teamMessage, type SessionOpenDeps } from "./acp-session-open.js";
import {
  feedConfigOptions,
  sendToConfigOptions,
  sendToRoleIds,
  type ConfigOption,
} from "./acp-config-options.js";
import { currentModelValue, modelConfigOptions } from "./acp-model-option.js";
import { startActivityFeed, type ActivityFeed } from "./acp-feed.js";
import { startPromptTurn, type PromptTurn } from "./acp-turn.js";
import { agentMessageChunk, configOptionUpdate, currentModeUpdate } from "./acp-updates.js";
import type { SessionStateStore } from "./acp-session-state.js";
import type { TeamControlDeps } from "./acp-commands.js";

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

/** The card sink one session's cards ride (part 6/13), or undefined for a session that did
 * not ask for cards. */
export function sessionCardSink(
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
export function sessionConfigOptions(session: AcpSession): ConfigOption[] {
  const root = session.toplevel ?? session.cwd;
  return [
    ...modelConfigOptions(root),
    ...feedConfigOptions(session.feed?.getLevel() ?? "merges"),
    ...sendToConfigOptions(session.sendTo, sendToRoleIds(root)),
  ];
}

/** The feed's model watch (part 1/3): the mode poll reads the model option's value, and a move
 * sends the session's whole option list again, so Paseo's copy follows a tumwater.json edit. */
export function feedModelWatch(ctx: AcpServerCtx, session: AcpSession, root: string): {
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
export function attachFeed(ctx: AcpServerCtx, session: AcpSession, root: string): void {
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

/** Opens a prompt turn (parts 5a/8) for one text-with-images prompt to `role`'s queue: the
 * yield window a `session/cancel` in the pipe parks in, the session's turn slot, the reattach
 * pending record (part 9, under the prompt's own role), and the stop-on-answer. */
export async function startSessionTurn(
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

export function cancelSession(ctx: AcpServerCtx, sessionId: unknown): void {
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

/** The AcpSession record the session openers — `session/new`, `session/load` and
 * `session/resume` — start from: the project name (the resolved toplevel's basename, falling
 * back to `cwd` when the toplevel carries no name of its own) and the branch (null when no
 * toplevel resolves), derived from the cwd's resolved toplevel; the cards request read from
 * the opener's `_meta`; and the director as the default send-to. One home so the openers
 * cannot drift on the derived names or the record shape; `session/new` reads the derived
 * pair back off the record for the team-open call. */
export async function openSessionRecord(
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
export function armDeferredLaunch(ctx: AcpServerCtx, session: AcpSession): void {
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
export function launchWaits(session: AcpSession): boolean {
  return session.awaitingLaunch === true || session.launch !== undefined;
}

/** Launches a deferred open's stopped team once, then sends its mode update and greeting. Every
 * trigger (a prompt, a `running` or `paused` pick, the grace timer) calls this; the first starts
 * the launch and the rest await it, so the launch runs exactly once. Resolves at once when
 * nothing waits. */
export function settleSessionLaunch(ctx: AcpServerCtx, session: AcpSession): Promise<void> {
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
