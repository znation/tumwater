/** The between-prompt activity feed (plans/paseo-acp.md "The activity feed", part 4b): the
 * team's events, as they land in `.tumwater/log/events.jsonl`, become `session/update` payloads
 * at the level the session's `feed` config option picks — `quiet` (team state changes, budget
 * cap hits, new questions), `merges` (plus each merge, each problem run end and each director
 * run as compact cards), `all` (plus every run as one card that opens `in_progress` at
 * `run_start` and closes at `run_end`). The follow seeds at the log's end at open — history is
 * never replayed — and rides src/files/tail.ts's followFile, which drains a rotation's unread
 * tail so a rotated log loses nothing. A burst cap (20 updates per 10 s) folds the excess into
 * one "N more events — /status" message, and a mode-relevant event re-reads the team's liveness
 * and pause marker so a change made by any process answers a `current_mode_update`. */

import { eventsLogPath } from "../paths.js";
import { eventRole, eventRun, parseEventLine, readEventsTailWithEnd } from "../events/event-read.js";
import { questionAsker } from "../backlog/backlog-question-answer.js";
import { followFile } from "../files/tail.js";
import { teamLiveness } from "../team/team-liveness.js";
import { isTeamPaused } from "../team/team-state.js";
import type { HarnessEvent } from "../events/events.js";
import { shortSha } from "../text/format.js";
import { textOr } from "../text/text.js";
import {
  orchestratorStopPhrase,
  rolePausePhrase,
  roleResumePhrase,
  teamPausePhrase,
  teamResumePhrase,
} from "../text/phrases.js";
import { eventTypeLabel } from "../events/event-labels.js";
import { currentModeId } from "./acp-session-open.js";
import { agentMessageChunk, currentModeUpdate, toolCall, toolCallUpdate } from "./acp-updates.js";
import { mergeCard, questionCard, runCard, teamCard, teamStateOf, type RunCardExtras, type TumwaterCard } from "./acp-cards.js";

/** The `feed` option's levels, quietest first. Exported for the reattach state store
 * (src/acp/acp-session-state.ts), which persists the level verbatim. */
export type FeedLevel = "quiet" | "merges" | "all";

/** The levels the `feed` select option offers. */
const FEED_LEVELS: readonly FeedLevel[] = ["quiet", "merges", "all"];

/** True when `value` is one of the feed levels. */
export function isFeedLevel(value: unknown): value is FeedLevel {
  return typeof value === "string" && (FEED_LEVELS as readonly string[]).includes(value);
}

/** The burst cap: at most this many feed updates per window, then one folded message. */
export const FEED_BURST_MAX = 20;
/** The burst window in ms. */
export const FEED_BURST_WINDOW_MS = 10_000;

/** The open-run map's bound: a team runs a few dozen roles at once, so this is headroom over
 * any real concurrency. A run that dies without a `run_end` (a SIGKILL'd generation, the
 * crash-loop guard's own exit) would otherwise keep its entry forever in a session that can
 * live weeks; at the bound the oldest-inserted entry is evicted, and its `run_end` (if one
 * ever arrives) closes through the never-opened card id below — the same degrade a run the
 * feed joined mid-flight shows. Exported for the bounding test. */
export const OPEN_RUNS_MAX = 128;

/** The run_end results that read as a problem (the merges level cards them; the `all` level
 * fails the run's card on them, and the prompt turn's own card fails on the same set through
 * isProblemResult below). */
const PROBLEM_RESULTS = new Set(["error", "rejected", "review_error", "merge_conflict", "merge_blocked"]);

/** An event's `result` as a string, or undefined when the event carries none (or a non-string).
 * Deliberately narrower than event-format-fragments' eventResult, which also falls back to a
 * merge's or build check's `status`: the run cards, the feed's run_end line and the prompt
 * turn's own card read the run's result alone. */
export function resultOf(ev: HarnessEvent): string | undefined {
  return typeof ev.result === "string" ? ev.result : undefined;
}

/** Whether the event carries one of PROBLEM_RESULTS — the run cards' failed state, the merges
 * level's run_end gate and the prompt turn's card failure all key off it. */
export function isProblemResult(ev: HarnessEvent): boolean {
  const result = resultOf(ev);
  return result !== undefined && PROBLEM_RESULTS.has(result);
}

/** The events whose occurrence can move the mode picker (liveness or the pause marker). Exported
 * for the reattach catch-up (src/acp/acp-catch-up.ts), which reports the gap's team state
 * changes with the same wording the live feed uses. */
export const MODE_EVENTS = new Set(["team_paused", "team_resumed", "orchestrator_start", "orchestrator_stop", "supervisor_exit"]);

/** The injected reads and sink the feed needs; the server supplies the team reads from the
 * same session-open deps, so the tests drive every outcome without a team or a clock. */
interface FeedDeps {
  /** The checkout root whose event log is followed. */
  root: string;
  /** One `session/update` payload to send. */
  send: (update: Record<string, unknown>) => void;
  /** The team's current mode id (liveness + pause marker); defaults to the product's reads. */
  readMode?: () => string;
  /** The follow's poll interval in ms (tests shrink it). */
  intervalMs?: number;
  /** The clock for the burst window (tests freeze it). */
  now?: () => number;
  /** Skip hook (part 5a): when it returns true for an event, the feed shows nothing for it —
   * the session's own open prompt turn is already showing that run's cards or those prompt
   * events, and the feed never repeats them. */
  isOwnTurn?: (ev: HarnessEvent) => boolean;
  /** The cursor the follow seeds at (part 9): a resumed session seeds at the end of its
   * catch-up gap instead of the log's end, so the gap is counted once and never re-shown.
   * When set, the opening seed read is skipped and `onCursor` fires once with this cursor. */
  seedCursor?: { offset: number; ts: number };
  /** Cursor advance hook (part 9): called with the follow's byte offset and the last event's
   * timestamp after each delivered batch, and once with the seed cursor at start — the
   * server persists it (throttled) so the next process resumes from here. */
  onCursor?: (cursor: { offset: number; ts: number }) => void;
  /** The card sink (Paseo plugin part 6/13): set when the session opened with
   * `_meta["tumwater.cards"] === 1`. With it, the merge and run tool cards go out as
   * `_tumwater/card` notifications instead of `tool_call`/`tool_call_update` frames, and the
   * team state changes and new questions also go out as their own cards beside the messages
   * every client reads. Without it, the output is byte-identical to the card-less feed. */
  sendCard?: (card: TumwaterCard) => void;
  /** The model option's current value (Paseo model picker, part 1/3), read on the mode poll.
   * When it moves, `onModelChange` fires once: the session re-sends its option list. The poll
   * is the feed's own, so no timer is added. */
  readModel?: () => string | undefined;
  onModelChange?: () => void;
}

/** A running activity feed: switch its level, stop following. */
export interface ActivityFeed {
  setLevel(level: FeedLevel): void;
  getLevel(): FeedLevel;
  stop(): void;
}

/** One open run's card, keyed `source#run` until its `run_end` closes it. */
interface OpenRun {
  cardId: string;
}

/** The message for a team state change, budget cap hit or new open question — the `quiet`
 * level's events, which every level shows — or undefined for any other event. Exported for the
 * reattach catch-up, which words the gap's state changes the same way. */
export function stateChangeText(ev: HarnessEvent): string | undefined {
  switch (ev.type) {
    case "team_paused":
      return `${teamPausePhrase()}${ev.reason === undefined ? "" : `: ${textOr(ev.reason)}`}`;
    case "team_resumed":
      return teamResumePhrase();
    case "role_paused":
      return rolePausePhrase(textOr(ev.role, "?"));
    case "role_resumed":
      return roleResumePhrase(textOr(ev.role, "?"));
    case "orchestrator_start":
      return `team started${ev.pid === undefined ? "" : ` (pid ${String(ev.pid)})`}`;
    case "orchestrator_stop":
      // `cause: restart` reads as "restarted onto a new build", the wording the dashboard
      // and the failure digest share (orchestratorStopPhrase).
      return orchestratorStopPhrase(ev.cause);
    case "supervisor_exit":
      return `team down — supervisor exited${ev.reason === undefined ? "" : `: ${textOr(ev.reason)}`}`;
    case "budget_paused":
      return "budget cap reached — roles stop starting runs";
    case "budget_fallback":
      return "budget cap reached — roles continue on a cost-free fallback";
    case "question_posted":
      return `new open question: ${textOr(ev.question)}`;
    default:
      return undefined;
  }
}

/** The id a run's card carries, from the run's source, number and a timestamp: the live feed
 * names a run at its `run_start` ts and closes its card at `run_end` under the same id. */
function runCardId(ev: HarnessEvent, ts: number): string {
  return `run:${textOr(ev.source, "?")}#${ev.run === undefined ? "?" : String(ev.run)}@${ts}`;
}

/** The run card's closing payload: the result, its summary or error, and the run's cost and
 * span when the event recorded them. The live feed's run_end branches and the closed-agent
 * watcher's run_end card both carry it, so a run's closing card reads the same on either path. */
function runCardExtras(ev: HarnessEvent, result: string | undefined): RunCardExtras {
  return {
    ...(result !== undefined ? { result } : {}),
    ...(ev.summary !== undefined ? { summary: textOr(ev.summary) } : {}),
    ...(typeof ev.costUsd === "number" ? { costUsd: ev.costUsd } : {}),
    ...(typeof ev.durationMs === "number" ? { durationMs: ev.durationMs } : {}),
    ...(ev.error !== undefined ? { error: textOr(ev.error) } : {}),
  };
}

/** The sha a merged event records ("?" when it records none): the merge card and the card-less
 * merge tool call's id both name it (`merge:<sha>@<ts>`). */
function mergedShaOf(ev: HarnessEvent): string {
  return typeof ev.commit === "string" ? ev.commit : "?";
}

/** The merged event's card: the full sha, the merger's role, the event's summary and timestamp.
 * The live feed and the closed-agent watcher both emit it for a `merged` event. */
function mergedCardFor(ev: HarnessEvent) {
  return mergeCard({
    sha: mergedShaOf(ev),
    role: eventRole(ev),
    ...(ev.summary !== undefined ? { summary: textOr(ev.summary) } : {}),
    ts: ev.ts,
  });
}

/** The run_end event's card at the given id: the run's source and number, failed on a problem
 * result and completed otherwise, plus the extras. The live feed passes the id it named the run
 * at `run_start` (or `runCardId` when the run was never opened); the closed-agent watcher passes
 * the id its own run cards carry. */
function runEndCardFor(ev: HarnessEvent, cardId: string) {
  return runCard({
    id: cardId,
    source: eventRole(ev),
    run: eventRun(ev),
    state: isProblemResult(ev) ? "failed" : "completed",
    ...runCardExtras(ev, resultOf(ev)),
  });
}

/** The state-change card a card-asking session gets beside the message every client reads: the
 * team state change as `tumwater-team`, a new open question as `tumwater-question`, or null for
 * an event that shows neither. Shared by the live feed and the closed-agent watcher so both
 * name the card the same way (`team:<type>@<ts>`, `question:<position>@<ts>`). */
function stateCardFor(ev: HarnessEvent): TumwaterCard | null {
  const state = stateChangeText(ev);
  if (state === undefined) return null;
  const teamState = teamStateOf(ev);
  if (teamState !== null) {
    return teamCard({ id: `team:${ev.type}@${ev.ts}`, state: teamState, sentence: state });
  }
  if (ev.type === "question_posted") {
    const title = textOr(ev.question);
    const position = typeof ev.position === "number" ? ev.position : 0;
    return questionCard({
      id: `question:${position}@${ev.ts}`,
      number: position,
      title,
      asker: questionAsker(title),
      answered: false,
    });
  }
  return null;
}

/** Classify a single event into the cards the `merges` feed level produces (part 8/13). Returns
 * an array of zero or more cards for the event at the "merges" level: team state changes as
 * `tumwater-team`, new questions as `tumwater-question`, merges as `tumwater-merge`, problem run
 * ends and director run ends as `tumwater-run`. The card builders it calls (stateCardFor,
 * mergedCardFor, runEndCardFor) are the ones the live feed emits through, so the watcher's cards
 * and the feed's cards carry the same fields for the same event; `paseo watch` uses this
 * function to emit `{ kind: "card", card }` lines for the plugin to append to closed agents
 * (plans/paseo-plugin.md "The timeline while the agent is closed", part 8/13). */
export function watchCardsForEvent(ev: HarnessEvent): TumwaterCard[] {
  const cards: TumwaterCard[] = [];
  const type = ev.type;
  // Team state changes and new questions show at every level.
  const stateCard = stateCardFor(ev);
  if (stateCard !== null) cards.push(stateCard);
  // "merges" level: merges, problem run ends, director run ends.
  switch (type) {
    case "merged": {
      cards.push(mergedCardFor(ev));
      break;
    }
    case "run_end": {
      const isDirector = ev.source === "director";
      if (!isProblemResult(ev) && !isDirector) break;
      cards.push(runEndCardFor(ev, `run:${eventRole(ev)}#${eventRun(ev)}@${ev.ts}`));
      break;
    }
    default:
      break;
  }
  return cards;
}

/** Starts the activity feed for one session. The follow begins at the log's end — events
 * written before open are never replayed — and every event the level admits becomes updates
 * through `deps.send`. Returns the switch surface `session/set_config_option` drives. */
export function startActivityFeed(deps: FeedDeps): ActivityFeed {
  let level: FeedLevel = "merges";
  const now = deps.now ?? (() => Date.now());
  const readMode = deps.readMode ?? (() => currentModeId(teamLiveness(deps.root), isTeamPaused(deps.root)));
  let lastMode = readMode();
  let lastModel = deps.readModel?.();
  const openRuns = new Map<string, OpenRun>();
  /** Send timestamps inside the burst window. */
  let sent: number[] = [];
  /** The timestamp of the last event the follow delivered — the reattach cursor's `ts`. */
  let lastTs = 0;

  /** The burst cap's gate: runs `send` when the batch is under the cap (or the payload is
   * exempt), and returns whether it went — a folded payload counts against the batch. */
  const gated = (counts: boolean, send: () => void): boolean => {
    if (!counts) {
      send();
      return true;
    }
    const t = now();
    sent = sent.filter((at) => t - at < FEED_BURST_WINDOW_MS);
    if (sent.length >= FEED_BURST_MAX) return false;
    sent.push(t);
    send();
    return true;
  };

  const emit = (update: Record<string, unknown>, counts: boolean): boolean =>
    gated(counts, () => deps.send(update));

  /** One card through the same cap (part 6/13): a no-op without the session's card sink. */
  const emitCard = (card: TumwaterCard, counts: boolean): boolean => {
    const sendCard = deps.sendCard;
    if (sendCard === undefined) return false;
    return gated(counts, () => sendCard(card));
  };

  const message = (text: string): boolean => emit(agentMessageChunk(text), true);

  /** The run_end line's words: the result label plus its explaining payload, the same shape
   * the event feed prints (`run #N merged — summary` / `— error`). */
  const runEndText = (ev: HarnessEvent): string => {
    const result = resultOf(ev);
    const label = result === undefined ? "?" : eventTypeLabel(result);
    const extra = ev.summary !== undefined ? ` — ${textOr(ev.summary)}` : ev.error !== undefined ? ` — ${textOr(ev.error)}` : "";
    return `run #${ev.run === undefined ? "?" : String(ev.run)} ${label}${extra}`;
  };

  /** Maps one event to the updates its level admits. Returns the number of updates the burst
   * cap folded away, so the batch can answer one "N more events — /status" message. */
  const handleEvent = (ev: HarnessEvent): number => {
    let folded = 0;
    const count = (ok: boolean): void => {
      if (!ok) folded++;
    };
    const type = ev.type;
    // A mode-relevant event re-reads the team immediately; the poll timer catches the rest.
    if (MODE_EVENTS.has(type)) checkMode();
    // Team state, budget caps and new questions show at every level: each level adds to the
    // one below it (plans/paseo-acp.md "The activity feed").
    const state = stateChangeText(ev);
    if (state !== undefined) count(message(state));
    // Part 6/13: a card-asking session also gets the state change as its own card — the team
    // state changes as `tumwater-team` and a new question as `tumwater-question` — beside the
    // message every client reads. The message itself never changes.
    if (deps.sendCard !== undefined) {
      const stateCard = stateCardFor(ev);
      if (stateCard !== null) count(emitCard(stateCard, true));
    }
    if (level === "quiet") return folded;
    switch (type) {
      case "merged": {
        if (deps.sendCard !== undefined) {
          count(emitCard(mergedCardFor(ev), true));
          break;
        }
        const sha = mergedShaOf(ev);
        count(emit(toolCall({
          toolCallId: `merge:${sha}@${ev.ts}`,
          status: "completed",
          title: `merged ${shortSha(sha)}${ev.summary === undefined ? "" : `: ${textOr(ev.summary)}`}`,
        }), true));
        break;
      }
      case "run_start": {
        if (level !== "all") break;
        const cardId = runCardId(ev, ev.ts);
        // Bound the map before inserting: evict the oldest-inserted entry (Map iteration is
        // insertion order) so runs that never log a run_end cannot grow it without limit.
        while (openRuns.size >= OPEN_RUNS_MAX) {
          const oldest = openRuns.keys().next().value;
          if (oldest === undefined) break;
          openRuns.delete(oldest);
        }
        openRuns.set(`${textOr(ev.source, "?")}#${ev.run === undefined ? "?" : String(ev.run)}`, { cardId });
        if (deps.sendCard !== undefined) {
          count(emitCard(runCard({ id: cardId, source: eventRole(ev), run: eventRun(ev), state: "in_progress" }), true));
          break;
        }
        count(emit(toolCall({
          toolCallId: cardId,
          status: "in_progress",
          title: `run #${ev.run === undefined ? "?" : String(ev.run)} ${textOr(ev.source, "?")}`,
        }), true));
        break;
      }
      case "run_end": {
        const problem = isProblemResult(ev);
        if (level === "all") {
          const key = `${textOr(ev.source, "?")}#${ev.run === undefined ? "?" : String(ev.run)}`;
          const open = openRuns.get(key);
          openRuns.delete(key);
          const cardId = open?.cardId ?? runCardId(ev, ev.ts);
          if (deps.sendCard !== undefined) {
            count(emitCard(runEndCardFor(ev, cardId), true));
            break;
          }
          count(emit(toolCallUpdate({
            toolCallId: cardId,
            status: problem ? "failed" : "completed",
            title: runEndText(ev),
          }), true));
          break;
        }
        // merges level: problem run ends and director runs are compact cards; other runs
        // stay quiet.
        const isDirector = ev.source === "director";
        if (!problem && !isDirector) break;
        if (deps.sendCard !== undefined) {
          count(emitCard(runEndCardFor(ev, runCardId(ev, ev.ts)), true));
          break;
        }
        count(emit(toolCall({
          toolCallId: runCardId(ev, ev.ts),
          status: problem ? "failed" : "completed",
          title: isDirector ? `director ${runEndText(ev)}` : runEndText(ev),
        }), true));
        break;
      }
      default:
        break;
    }
    return folded;
  };

  const onLines = (lines: string[], end: number | undefined): void => {
    let folded = 0;
    for (const line of lines) {
      const ev = parseEventLine(line);
      if (ev === null) continue;
      lastTs = ev.ts;
      if (deps.isOwnTurn?.(ev) === true) continue;
      folded += handleEvent(ev);
    }
    if (folded > 0) {
      // The fold message itself is exempt from the cap — it IS the cap's answer.
      emit(agentMessageChunk(`${folded} more events — /status`), false);
    }
    // The reattach cursor follows every delivered batch — including the events the session's
    // own turn skipped, which are seen and accounted for even though no card shows them.
    if (deps.onCursor !== undefined && end !== undefined) deps.onCursor({ offset: end, ts: lastTs });
  };

  /** Re-read the mode and answer a `current_mode_update` when it moved — whoever moved it:
   * the event batch checks on mode-relevant events, and the poll below catches a pause marker
   * or lease written by a process that logs no event. */
  const checkMode = (): void => {
    const mode = readMode();
    if (mode !== lastMode) {
      lastMode = mode;
      emit(currentModeUpdate(mode), false);
    }
    if (deps.readModel !== undefined) {
      const model = deps.readModel();
      if (model !== lastModel) {
        lastModel = model;
        deps.onModelChange?.();
      }
    }
  };

  const file = eventsLogPath(deps.root);
  // Seed at the log's end at open: no history replay. A missing log seeds 0 and followFile
  // tolerates the file appearing later. A resumed session (part 9) seeds at its catch-up gap's
  // end instead, and the opening seed read is skipped.
  const seed = deps.seedCursor ?? (() => {
    const { coveredEnd, events } = readEventsTailWithEnd(deps.root, 1);
    const last = events[events.length - 1];
    return { offset: coveredEnd, ts: last === undefined ? 0 : last.ts };
  })();
  deps.onCursor?.(seed);
  // Both timers are unref'd: the feed is watched by the session's peer stream, and a follow
  // must never be the reason a process (or a test run) stays alive on its own.
  const stopFollow = followFile(file, seed.offset, onLines, deps.intervalMs ?? 500, true);
  const modeTimer = setInterval(checkMode, deps.intervalMs ?? 500);
  modeTimer.unref();

  return {
    setLevel(next: FeedLevel): void {
      level = next;
    },
    getLevel(): FeedLevel {
      return level;
    },
    stop(): void {
      stopFollow();
      clearInterval(modeTimer);
    },
  };
}
