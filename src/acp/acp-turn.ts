/** The prompt turn (plans/paseo-acp.md "The prompt turn", part 5a/10): a message typed in
 * Paseo becomes a director prompt via submitRolePromptAndWake, and the turn stays open while
 * the prompt is queued and while the director's run that reads it works. The turn follows the
 * checkout's event log from its end at submit — the same follow the activity feed rides — and
 * walks the prompt through its lifecycle events: `prompt_taken` opens the run's card,
 * `run_end` closes it with the run's result as the final agent message, `prompt_requeued` puts
 * the card back to pending, a discard or a cancel from elsewhere names the drop, a team-down
 * event (`supervisor_exit`, a non-restart `orchestrator_stop`) answers the queued prompt with
 * the team-stopped wording instead of following a dead log forever, and
 * `session/cancel` withdraws the queue file before the take or reports the live run after.
 * Part 5b hangs the run's output streaming off the take: from `prompt_taken` the run's pi log
 * is followed (startRunStream) and its author segment's text, thinking and tool calls stream
 * into the open turn; the matching `run_end`, a re-queue, a cancel and the peer stream's end
 * each stop it, so nothing after those reaches the session. The feed's `isOwnTurn` skip keeps
 * the between-prompt feed from repeating the cards this session's open turn is already
 * showing. Part 8 turns the same lifecycle against any role (`/prompt <role> <text>`): the
 * queue, the cards and the wording name the role, and the turn's images (ACP `image` blocks,
 * already converted to `PromptImageInput`) ride the submit — refused with the inbox's own
 * wording (the problem or the guide's refusal) before anything queues, the reroute notice
 * passed on after. */

import { eventsLogPath } from "../paths.js";
import { parseEventLine, readEventsTailWithEnd } from "../events/event-read.js";
import { followFile } from "../files/tail.js";
import { teamLiveness } from "../team/team-liveness.js";
import { queuedFiles } from "../inbox/inbox.js";
import { cancelQueuedPrompt } from "../inbox/inbox-cancel.js";
import { submitRolePromptAndWake } from "../operator/operator-intent.js";
import { DIRECTOR_ROLE } from "../roles/roles.js";
import { promptImagesProblem, type PromptImageInput } from "../inbox/inbox-attachments.js";
import { imagePromptGuidance } from "../inbox/inbox-submit.js";
import type { HarnessEvent } from "../events/events.js";
import { eventTypeLabel } from "../events/event-labels.js";
import { shortSha } from "../text/format.js";
import { errorMessage, textOr } from "../text/text.js";
import { PROBLEM_RESULTS } from "./acp-feed.js";
import { startRunStream, type RunStream } from "./acp-run-stream.js";
import { agentMessageChunk, toolCall, toolCallUpdate } from "./acp-updates.js";
import { promptCard, type PromptCardState, type TumwaterCard } from "./acp-cards.js";

/** The turn's stop reasons: the run's answer (`end_turn`, ACP having no failed stop) or a
 * `session/cancel` (`cancelled`). */
type TurnStopReason = "end_turn" | "cancelled";

/** The wording a turn ends with when the team is stopped with a prompt still queued — the
 * same situation whether liveness read `down` at submit or the team went down mid-turn
 * (`supervisor_exit`, or an `orchestrator_stop` whose cause is not a restart): the prompt
 * stays queued and the wake marker rides to the next start. One wording for one situation,
 * sent by both paths so they cannot drift apart. */
const TEAM_STOPPED_MESSAGE = "the team is stopped; pick running or /start to start it";

/** The turn's callback points, part 5b's seam: `taken` fires when the run reads the prompt
 * (the run's source, number and the event's timestamp), `ended` when the turn answers. Both
 * default to no-ops. */
interface PromptTurnHooks {
  taken?(source: string, run: number, takenAtMs: number): void;
  ended?(): void;
}

/** The turn's inputs: the checkout whose director queue takes the prompt, the prompt's text,
 * the update sink, and the injectable liveness read and poll interval the tests shrink. */
interface PromptTurnDeps {
  root: string;
  text: string;
  send: (update: Record<string, unknown>) => void;
  /** The role whose queue takes the prompt (part 8's `/prompt`); defaults to the director. */
  role?: string;
  /** The prompt's images (part 8), already in the inbox's input shape. */
  images?: PromptImageInput[];
  /** The team's liveness state at submit; defaults to the product's teamLiveness read. */
  readLiveness?: () => { state: string };
  /** The event-log follow's poll interval in ms (tests shrink it). */
  intervalMs?: number;
  /** Part 5b's streaming seam; defaults to no-ops. */
  hooks?: PromptTurnHooks;
  /** The card sink (Paseo plugin part 6/13): set when the session opened with
   * `_meta["tumwater.cards"] === 1`. With it, the prompt's card goes out as a
   * `tumwater-prompt` `_tumwater/card` notification at every state instead of the
   * `tool_call`/`tool_call_update` frames, and the sink rides to the run stream's gate card.
   * Without it, the output is byte-identical to the card-less turn. */
  sendCard?: (card: TumwaterCard) => void;
}

/** A running prompt turn: `done` resolves with the stop reason when the turn answers,
 * `cancel` answers a `session/cancel` at once, `isOwnEvent` says whether the session's feed
 * must skip an event (the turn is showing it), and `stop` ends the follow when the session's
 * peer stream ends. */
export interface PromptTurn {
  done: Promise<{ stopReason: TurnStopReason }>;
  cancel(): void;
  isOwnEvent(ev: HarnessEvent): boolean;
  /** The prompt's queue id once the submit succeeded (null when the submit was refused and
   * nothing queued): the reattach state records it so the next process can report what became
   * of the prompt (plans/paseo-acp.md part 9). */
  promptId(): string | null;
  stop(): void;
}

/** Starts the prompt turn for one plain-text prompt: submit it to the director's queue, show
 * the queued card, and follow the event log until the run answers or a cancel lands. A submit
 * refusal (the shared length cap, an image problem) sends the core's own wording and ends the
 * turn without queueing anything. */
export function startPromptTurn(deps: PromptTurnDeps): PromptTurn {
  const role = deps.role ?? DIRECTOR_ROLE;
  // The card and message wording: the director is "the director", a role is itself (the design
  // table's "Queued for the director · position N", generalized).
  const roleWord = role === DIRECTOR_ROLE ? "the director" : role;
  const images = deps.images !== undefined && deps.images.length > 0 ? deps.images : undefined;
  let stopReason: TurnStopReason | null = null;
  let resolveDone: ((result: { stopReason: TurnStopReason }) => void) | null = null;
  const done = new Promise<{ stopReason: TurnStopReason }>((resolve) => { resolveDone = resolve; });
  let promptId: string | null = null;
  /** The run currently reading the prompt, or null while it is queued (and again after a
   * re-queue, until the next take). */
  let takenRun: { source: string; run: number } | null = null;
  /** The commit of this turn's prompt once the run pinned it for merge (`merge_queued`). */
  let queuedSha: string | undefined;
  let stopFollow = (): void => {};
  /** The taken run's output stream (part 5b), from prompt_taken until finish, a re-queue or
   * the peer stream's end — whichever lands first. */
  let stream: RunStream | null = null;

  const cardId = (): string => `turn:${promptId ?? "submit"}`;

  /** The prompt's card at one state (part 6/13): the queue position at submit, kept across
   * the later states, and the taken run once one reads the prompt. */
  const cardState = (state: PromptCardState, extra?: { source?: string; run?: number }): void => {
    if (deps.sendCard !== undefined) {
      deps.sendCard(promptCard({ id: cardId(), state, position, role, ...extra }));
    }
  };

  /** The reply a refusal answers with: the core's own wording, then the turn ends with
   * nothing queued. */
  const refuse = (message: string): void => {
    deps.send(agentMessageChunk(message));
    finish("end_turn");
  };

  const finish = (reason: TurnStopReason): void => {
    if (stopReason !== null) return; // The turn answers exactly once.
    stopReason = reason;
    stopFollow();
    stream?.stop();
    stream = null;
    deps.hooks?.ended?.();
    resolveDone?.({ stopReason: reason });
  };

  /** The final agent message a `run_end` answers with: the result label, its summary, the
   * run's cost, and for a `queued` result the pinned commit with the feed's pointer. */
  const runEndMessage = (ev: HarnessEvent): string => {
    const result = typeof ev.result === "string" ? ev.result : "?";
    let text = `run #${ev.run === undefined ? "?" : String(ev.run)} ${eventTypeLabel(result)}`;
    // The summary, or the error when the run ended without one — the feed's run_end wording.
    if (ev.summary !== undefined) text += ` — ${textOr(ev.summary)}`;
    else if (ev.error !== undefined) text += ` — ${textOr(ev.error)}`;
    if (result === "queued" && queuedSha !== undefined)
      text += ` — queued for merge as ${shortSha(queuedSha)}; the merge shows in the feed`;
    const cost = typeof ev.costUsd === "number" ? ev.costUsd : 0;
    if (cost > 0) text += ` · cost $${cost.toFixed(2)}`;
    return text;
  };

  const onEvent = (ev: HarnessEvent): void => {
    if (stopReason !== null) return;
    const id = typeof ev.promptId === "string" ? ev.promptId : null;
    switch (ev.type) {
      case "prompt_taken": {
        // Strict id match: another prompt taken by the same director run is not this one.
        if (id !== promptId) return;
        const run = typeof ev.run === "number" ? ev.run : -1;
        takenRun = { source: ev.source, run };
        if (deps.sendCard === undefined) {
          deps.send(toolCallUpdate({
            toolCallId: cardId(),
            status: "in_progress",
            title: `run #${run} ${ev.source} is reading it`,
          }));
        } else {
          cardState("taken", { source: ev.source, run });
        }
        // Part 5b: follow the run's pi log from the take — its author segment's text,
        // thinking and tool calls stream into the open turn until finish or a re-queue.
        stream = startRunStream({
          root: deps.root,
          source: ev.source,
          send: deps.send,
          sendCard: deps.sendCard,
          intervalMs: deps.intervalMs,
        });
        deps.hooks?.taken?.(ev.source, run, ev.ts);
        return;
      }
      case "run_end": {
        if (takenRun === null) return;
        if (ev.source !== takenRun.source || ev.run !== takenRun.run) return;
        const result = typeof ev.result === "string" ? ev.result : undefined;
        const problem = result !== undefined && PROBLEM_RESULTS.has(result);
        if (deps.sendCard === undefined) {
          deps.send(toolCallUpdate({
            toolCallId: cardId(),
            status: problem ? "failed" : "completed",
            title: `run #${takenRun.run} ${result === undefined ? "?" : eventTypeLabel(result)}`,
          }));
        } else {
          cardState("done", { source: takenRun.source, run: takenRun.run });
        }
        deps.send(agentMessageChunk(runEndMessage(ev)));
        finish("end_turn");
        return;
      }
      case "prompt_requeued": {
        if (id !== promptId) return;
        takenRun = null;
        // The run that was reading is over (aborted or failed): its stream stops with the
        // take, and the next take opens a fresh one.
        stream?.stop();
        stream = null;
        const reason = ev.reason === undefined ? "" : `: ${textOr(ev.reason)}`;
        if (deps.sendCard === undefined) {
          deps.send(toolCallUpdate({
            toolCallId: cardId(),
            status: "pending",
            title: `Queued for ${roleWord} — re-queued${reason}`,
          }));
        } else {
          cardState("requeued");
        }
        return;
      }
      case "prompt_discarded": {
        if (id !== promptId) return;
        const reason = ev.reason === undefined ? "" : `: ${textOr(ev.reason)}`;
        deps.send(agentMessageChunk(`${roleWord} discarded your prompt${reason}`));
        finish("end_turn");
        return;
      }
      case "prompt_cancelled": {
        // From elsewhere (another surface cancelled the queue file): name the drop. This
        // turn's own cancel withdraw finishes the turn before this event can arrive.
        if (id !== promptId) return;
        deps.send(agentMessageChunk("your queued prompt was cancelled"));
        finish("end_turn");
        return;
      }
      case "supervisor_exit": {
        // The supervisor gave up: the team is down and nothing will respawn it. The follow
        // would poll a log no generation appends to again and the turn would never answer —
        // the session's request would hang forever. The prompt stays queued for the next
        // start, so answer with the team-stopped wording instead.
        deps.send(agentMessageChunk(TEAM_STOPPED_MESSAGE));
        finish("end_turn");
        return;
      }
      case "orchestrator_stop": {
        // A restart swaps in the next generation, which reads the queued prompt: the turn
        // keeps following. Every other cause — once, signal, error — ends the team for good,
        // the same situation as supervisor_exit. (A restart that then fails logs a
        // supervisor_exit, which the case above answers.)
        if (ev.cause === "restart") return;
        deps.send(agentMessageChunk(TEAM_STOPPED_MESSAGE));
        finish("end_turn");
        return;
      }
      case "merge_queued": {
        if (ev.source === role && typeof ev.commit === "string") queuedSha = ev.commit;
        return;
      }
      default:
        return;
    }
  };

  /** session/cancel: before the take, withdraw the queue file and answer `cancelled` with the
   * card failed "withdrawn"; after it, report the live run (Paseo kills an agent that answers
   * a cancel late, so both arms answer at once). Writes no abort request either way. */
  const cancel = (): void => {
    if (stopReason !== null) return;
    if (takenRun === null) {
      if (promptId !== null) cancelQueuedPrompt(deps.root, role, promptId);
      if (deps.sendCard === undefined) {
        deps.send(toolCallUpdate({ toolCallId: cardId(), status: "failed", title: "withdrawn" }));
      } else {
        cardState("withdrawn");
      }
      finish("cancelled");
      return;
    }
    deps.send(agentMessageChunk(`the run continues; /abort ${role} stops it`));
    finish("cancelled");
  };

  /** Whether the session's activity feed must skip an event: the run cards and the prompt
   * lifecycle events this session's turn is showing. It keeps matching its own prompt id and
   * taken run after the turn answers — the feed's next poll may read the same lines the turn
   * just finished on, and the run's cards must not appear twice. The server replaces the turn
   * at the next prompt; the keys each fire once, so a finished turn never skips another run. */
  const isOwnEvent = (ev: HarnessEvent): boolean => {
    if (
      takenRun !== null &&
      (ev.type === "run_start" || ev.type === "run_end") &&
      ev.source === takenRun.source &&
      ev.run === takenRun.run
    ) return true;
    const id = typeof ev.promptId === "string" ? ev.promptId : null;
    return (
      id !== null && id === promptId &&
      (ev.type === "prompt_taken" || ev.type === "prompt_requeued" ||
        ev.type === "prompt_discarded" || ev.type === "prompt_cancelled")
    );
  };

  // The image gate (part 8, the CLI's `runPromptImageGate` twin): the inbox's own problem
  // wording first, then the guide's refusal — a blind role with no reroute queues nothing —
  // and the reroute notice, which the surface shows instead of refusing (the CLI says it on
  // the way in; here it rides just after the queued card).
  let imageNotice: string | undefined;
  if (images !== undefined) {
    const problem = promptImagesProblem(images);
    if (problem !== null) {
      refuse(problem);
      return { done, cancel, isOwnEvent, promptId: () => promptId, stop: () => {} };
    }
    const guidance = imagePromptGuidance(deps.root, role);
    if (guidance.refusal !== undefined) {
      refuse(guidance.refusal);
      return { done, cancel, isOwnEvent, promptId: () => promptId, stop: () => {} };
    }
    imageNotice = guidance.notice;
  }

  // The submit: the core enqueues into the role's queue (length-capped) and wakes it; a
  // refusal throws the core's wording before anything is queued.
  const idOut: { promptId?: string } = {};
  try {
    submitRolePromptAndWake(deps.root, role, deps.text, images, undefined, idOut);
  } catch (err) {
    refuse(errorMessage(err));
    return { done, cancel, isOwnEvent, promptId: () => promptId, stop: () => {} };
  }
  promptId = idOut.promptId ?? null;

  // The queued card, at the position the queue now holds (the prompt appended last).
  const position = queuedFiles(deps.root, role).length;
  if (deps.sendCard === undefined) {
    deps.send(toolCall({
      toolCallId: cardId(),
      status: "pending",
      title: `Queued for ${roleWord} · position ${position}`,
    }));
  } else {
    cardState("queued");
  }
  // The reroute notice, after the card: the prompt is queued, and the message says where its
  // run will read it.
  if (imageNotice !== undefined) deps.send(agentMessageChunk(imageNotice));

  // Team down: the prompt stays queued (the wake marker rides to the next start), but nothing
  // will read it now — say so and end the turn at once.
  const liveness = (deps.readLiveness ?? (() => teamLiveness(deps.root)))();
  if (liveness.state === "down") {
    deps.send(agentMessageChunk(TEAM_STOPPED_MESSAGE));
    finish("end_turn");
    return { done, cancel, isOwnEvent, promptId: () => promptId, stop: () => {} };
  }

  // Follow the event log from its end at submit — no history replay — with the same follow
  // and parse the activity feed rides (unref'd: the peer stream owns the turn's lifetime).
  const file = eventsLogPath(deps.root);
  const { coveredEnd } = readEventsTailWithEnd(deps.root, 1);
  stopFollow = followFile(file, coveredEnd, (lines) => {
    for (const line of lines) {
      const ev = parseEventLine(line);
      if (ev !== null) onEvent(ev);
    }
  }, deps.intervalMs ?? 500, true);

  return {
    done,
    cancel,
    isOwnEvent,
    promptId: () => promptId,
    stop(): void {
      stopFollow();
      stream?.stop();
      stream = null;
    },
  };
}
