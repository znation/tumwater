/** The structured cards a card-asking ACP client receives (plans/paseo-plugin.md "Cards",
 * Paseo plugin part 6/13): when `session/new`, `session/load` or `session/resume` carries
 * `_meta["tumwater.cards"] === 1`, the session sends each card-eligible item as the ACP
 * extension notification `_tumwater/card` with params `{ sessionId, card }`, in place of the
 * generic `tool_call` / `tool_call_update` it would otherwise send for that item (ACP requires
 * clients to ignore unknown `_`-prefixed notifications, and only a client that asked gets
 * them). Every card is `{ id, kind, version, data }`; `id` is the tool-call id the session
 * already uses for the same item (for example `run:<source>#<run>@<run_start ts>`), so a card
 * the watcher appended while the agent was closed (part 8/13) and the live one are the same
 * row. The kinds and their `data` mirror the table in plans/paseo-plugin.md "Cards" — part
 * 7/13's plugin schemas mirror them one by one. */

import type { HarnessEvent } from "../events/events.js";

/** The ACP extension notification method that carries one card. */
export const CARD_METHOD = "_tumwater/card";

/** The card format's version: 1 for every kind; it moves only when a `data` shape changes in
 * a way a renderer must branch on. */
export const CARD_VERSION = 1;

/** A prompt's place in its turn (part 5a/10's lifecycle, in card words): queued at submit,
 * taken when a run reads it, requeued when the run returns it, withdrawn by a pre-take
 * cancel, done at the run's end. */
export type PromptCardState = "queued" | "taken" | "requeued" | "withdrawn" | "done";

/** One prompt's progress card: its state, its queue position, the role whose queue holds it,
 * and the reading run once one has taken it. */
interface PromptCard {
  id: string;
  kind: "tumwater-prompt";
  version: number;
  data: { state: PromptCardState; position: number; role: string; source?: string; run?: number };
}

/** One run's card states, the tool-card vocabulary the feed's run cards use. */
type RunCardState = "in_progress" | "completed" | "failed";

/** The optional fields a run card's closing payload carries beyond its source, number and
 * state: the result, its summary or error, and the run's cost and span when the event
 * recorded them. One home for the shape: the live feed's run_end and the closed-agent
 * watcher's run_end card both build their closing card from it (acp-feed.ts's
 * runCardExtras/runEndCardFor), so the two paths cannot drift apart field by field. */
export interface RunCardExtras {
  result?: string;
  summary?: string;
  costUsd?: number;
  durationMs?: number;
  error?: string;
}

/** One run, updated in place: it opens at the run's start and closes at its end. */
interface RunCard {
  id: string;
  kind: "tumwater-run";
  version: number;
  data: {
    source: string;
    run: number;
    state: RunCardState;
  } & RunCardExtras;
}

/** The reviewer's verdict values the gate card carries (`parseVerdict`'s own pair), or null
 * while the gate segment is still working. */
type ReviewCardVerdict = "approve" | "reject" | null;

/** The collapsed review gate: the verdict and the reasons the reviewer stated. */
interface ReviewCard {
  id: string;
  kind: "tumwater-review";
  version: number;
  data: { verdict: ReviewCardVerdict; reasons: string[] };
}

/** A merged change. */
interface MergeCard {
  id: string;
  kind: "tumwater-merge";
  version: number;
  data: { sha: string; role: string; summary?: string; ts: number };
}

/** The team's state values a team card names (plans/paseo-plugin.md "Cards"). */
type TeamCardState = "running" | "paused" | "stopped" | "restarted" | "down" | "budget_cap";

/** A team state change, with the sentence every client reads as its message text. */
interface TeamCard {
  id: string;
  kind: "tumwater-team";
  version: number;
  data: { state: TeamCardState; sentence: string };
}

/** An open question: the number `/answer` takes, its heading, the role that asked it (null
 * when the heading names none), and whether it has been answered — false when the merge
 * posted it, and true on the update that says so. */
interface QuestionCard {
  id: string;
  kind: "tumwater-question";
  version: number;
  data: { number: number; title: string; asker: string | null; answered: boolean };
}

/** Any card the session sends. */
export type TumwaterCard = PromptCard | RunCard | ReviewCard | MergeCard | TeamCard | QuestionCard;

/** The merged-change card: the full sha, the merger's role, the change's summary and the
 * event's timestamp. The id is the merge tool card's id (`merge:<sha>@<ts>`). */
export function mergeCard(fields: { sha: string; role: string; summary?: string; ts: number }): MergeCard {
  return {
    id: `merge:${fields.sha}@${fields.ts}`,
    kind: "tumwater-merge",
    version: CARD_VERSION,
    data: {
      sha: fields.sha,
      role: fields.role,
      ...(fields.summary !== undefined ? { summary: fields.summary } : {}),
      ts: fields.ts,
    },
  };
}

/** One run's card. The caller supplies the id: the feed's run tool-card id, so the card and
 * the card-less session name the same run the same way (`run:<source>#<run>@<ts>`). */
export function runCard(fields: {
  id: string;
  source: string;
  run: number;
  state: RunCardState;
} & RunCardExtras): RunCard {
  return {
    id: fields.id,
    kind: "tumwater-run",
    version: CARD_VERSION,
    data: {
      source: fields.source,
      run: fields.run,
      state: fields.state,
      ...(fields.result !== undefined ? { result: fields.result } : {}),
      ...(fields.summary !== undefined ? { summary: fields.summary } : {}),
      ...(fields.costUsd !== undefined ? { costUsd: fields.costUsd } : {}),
      ...(fields.durationMs !== undefined ? { durationMs: fields.durationMs } : {}),
      ...(fields.error !== undefined ? { error: fields.error } : {}),
    },
  };
}

/** The prompt turn's card: the queue position at submit (kept across the later states — a
 * re-queue's new position is not re-read), the role, and the taken run's source and number.
 * The caller supplies the id — the turn's prompt tool-card id (`turn:<promptId>`), stable
 * across the turn's updates. */
export function promptCard(fields: {
  id: string;
  state: PromptCardState;
  position: number;
  role: string;
  source?: string;
  run?: number;
}): PromptCard {
  return {
    id: fields.id,
    kind: "tumwater-prompt",
    version: CARD_VERSION,
    data: {
      state: fields.state,
      position: fields.position,
      role: fields.role,
      ...(fields.source !== undefined ? { source: fields.source } : {}),
      ...(fields.run !== undefined ? { run: fields.run } : {}),
    },
  };
}

/** The review gate's card, updated in place under one id: the verdict null while the gate
 * segment works, then the verdict and its reasons. */
export function reviewCard(fields: { id: string; verdict: ReviewCardVerdict; reasons?: string[] }): ReviewCard {
  return {
    id: fields.id,
    kind: "tumwater-review",
    version: CARD_VERSION,
    data: { verdict: fields.verdict, reasons: fields.reasons ?? [] },
  };
}

/** A team state change, carrying the same sentence the session's message says. */
export function teamCard(fields: { id: string; state: TeamCardState; sentence: string }): TeamCard {
  return {
    id: fields.id,
    kind: "tumwater-team",
    version: CARD_VERSION,
    data: { state: fields.state, sentence: fields.sentence },
  };
}

/** A newly posted question, answered false: the card turns answered on the update that says
 * so (the plugin's Answer field answers through `tumwater paseo control`, not this session). */
export function questionCard(fields: {
  id: string;
  number: number;
  title: string;
  asker: string | null;
  answered: boolean;
}): QuestionCard {
  return {
    id: fields.id,
    kind: "tumwater-question",
    version: CARD_VERSION,
    data: { number: fields.number, title: fields.title, asker: fields.asker, answered: fields.answered },
  };
}

/** The team state an event moves the team to, or null for an event that is not a team state
 * change: a pause, a resume or a start reads running/paused, an orchestrator stop reads
 * "restarted" when its cause is a restart onto a new build and "stopped" otherwise, a
 * supervisor exit reads down, and a budget cap reads budget_cap. Role pauses and resumes are
 * the roles' own business, not the team's state. Exported for the closed-agent watcher
 * (part 8/13), which classifies the same events into the same cards. */
export function teamStateOf(ev: HarnessEvent): TeamCardState | null {
  switch (ev.type) {
    case "team_paused":
      return "paused";
    case "team_resumed":
    case "orchestrator_start":
      return "running";
    case "orchestrator_stop":
      return ev.cause === "restart" ? "restarted" : "stopped";
    case "supervisor_exit":
      return "down";
    case "budget_paused":
    case "budget_fallback":
      return "budget_cap";
    default:
      return null;
  }
}

/** Whether the request's `_meta` asked for cards: `_meta["tumwater.cards"] === 1`, the one
 * value the design names (plans/paseo-plugin.md "Cards"). */
export function cardsRequested(meta: unknown): boolean {
  if (typeof meta !== "object" || meta === null) return false;
  return (meta as Record<string, unknown>)["tumwater.cards"] === 1;
}

/** The emitter one session's cards ride: wraps the transport's notification sender so a card
 * goes out as `_tumwater/card` with `{ sessionId, card }`. The server hands one per session
 * to the feed and the turn when the session asked for cards. */
export function cardSink(
  sessionId: string,
  sendNotification: (method: string, params: unknown) => void,
): (card: TumwaterCard) => void {
  return (card) => sendNotification(CARD_METHOD, { sessionId, card });
}
