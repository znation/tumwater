/** The failure digest's collected-evidence contract: the shape every section below fills and
 * the renderer (failure-render.ts) reads. Moved out of failure-data.ts, which owns the
 * collection logic — the one home of this type so the render and the collectors cannot drift. */
import type { RunResult } from "../run/run-outcome.js";
import type { EventLogState } from "../events/event-window.js";
import type { LossCause, TimeSpendRow } from "./failure-time-spend.js";
import type { Cluster } from "./failure-cluster.js";

/** One clustered section of the digest: the top-N clusters it itemizes, plus what the cut
 * hides — `total` counts every event the section owns in the current window (for rejections,
 * every `review_rejected`, matching the Deltas column even when an event carries no reasons),
 * and `hiddenClusters` is how many distinct clusters the top-N slice dropped. The render uses
 * both to print a remainder line, so a capped section says so instead of reading as a full
 * itemization (BUGS.md 2026-09-22). */
export interface ClusterSection {
  clusters: Cluster[];
  total: number;
  hiddenClusters: number;
}

/** One `run_end` result tally, per role. */
export interface OutcomeRow {
  role: string;
  counts: Partial<Record<RunResult, number>>;
}

/** One start model's prompt-token telemetry over the window: the median prompt tokens a run
 * sent on that selector, the share of those sent before the run's first edit, and (when some
 * run reported cache reads) the share read from cache. The model twin of PromptStatRow. */
export interface PromptModelStatRow {
  model: string;
  runs: number; // run_end events with a promptTokens reading
  medianPromptTokens: number;
  preEditShare: number; // sum(preEditPromptTokens) / sum(promptTokens), in [0, 1]
  cacheReadShare?: number; // sum(cacheReadTokens) / sum(promptTokens), in [0, 1]; absent when no run reported a cache read
}

/** One role's prompt-token telemetry over the window:
 * the median prompt tokens a run sent, and the share of those sent before the run's first
 * edit. Built only from run_end events that carry `promptTokens`; a log written before the
 * field existed yields no rows, so old digests render unchanged. */
export interface PromptStatRow {
  role: string;
  runs: number; // run_end events with a promptTokens reading
  medianPromptTokens: number;
  preEditShare: number; // sum(preEditPromptTokens) / sum(promptTokens), in [0, 1]
  cacheReadShare?: number; // sum(cacheReadTokens) / sum(promptTokens), in [0, 1]; absent when no run in the role reported a cache read
}

/** One role's current-vs-preceding-window metrics. A zero side means the role had no runs
 * there ("new" for a role absent from the preceding window). */
export interface DeltaRow {
  role: string;
  prevRuns: number;
  runs: number;
  prevErrors: number;
  errors: number;
  prevQuietKills: number;
  quietKills: number;
  prevRejections: number;
  rejections: number;
}

/** A commit that merged (a `merged` event) inside the window. */
export interface MergedCommit {
  ts: number;
  commit: string;
  summary: string;
}

/** One harness decision (a transition event) in the window, pre-described for the digest's
 * Team state changes section. */
export interface StateChange {
  ts: number;
  role: string;
  description: string;
}

/** One role's window metrics, used for the delta row: runs/errors/quiet kills from
 * `run_end`, rejections from `review_rejected` (the merge slot logs it after the run). */
export interface RoleStats {
  runs: number;
  errors: number;
  quietKills: number;
  rejections: number;
}

/** The digest's collected evidence — a pure function of the event log plus a clock; the
 * render step below is a pure function of this. */
export interface FailureReportData {
  role?: string; // the scoped base roles, comma-joined; set by the role-scoped collector; absent on the team digest
  days: number;
  from: string; // current window start, local day key
  to: string; // today
  sinceMs?: number; // trailing-window length; set only by collectFailureReportSince
  fromIso?: string; // cutoff instant as ISO; set only by collectFailureReportSince
  untilMs?: number; // the --until bound; absent when the window ends now
  toIso?: string; // window end as ISO; set only with untilMs
  runs: number; // run_end events in the current window
  hasEvents: boolean; // any event in either window (a day-key read can reach past them)
  emptyLog: boolean; // the retained log holds no parseable events reaching the window
  logState: EventLogState; // the read outcome: "ok" (parseable events), "empty", or "unreadable"
  partial: boolean; // the read window (both halves) starts before the retained log does
  oldestEventDate: string | null; // when partial/empty: the oldest retained event's local date
  outcomes: OutcomeRow[];
  failedRunsByModel?: Record<string, number>; // the current window's error-class runs per start model; team digest only, absent when empty
  deltas: DeltaRow[];
  timeSpend: TimeSpendRow[]; // per role × outcome class: runs, summed wall-clock ms, cost
  lossCauses: LossCause[]; // top LOSS_TOP causes by time: error clusters, no_change, context cut-off, self-check-reverted, review-rejected, refused and merge-conflict/merge-blocked authoring
  lossCausesHidden: number; // distinct causes the LOSS_TOP cut dropped — the render marks the cut
  lossCausesBySpend: LossCause[]; // the same causes ranked by real plus estimated spend
  lossCausesBySpendHidden: number; // distinct causes the LOSS_TOP spend slice dropped
  promptStats: PromptStatRow[]; // per-role prompt-token medians, empty when no run_end carries them
  promptStatsByModel?: PromptModelStatRow[]; // per-start-model prompt-token medians; team digest only, absent when empty
  errors: ClusterSection;
  warnings: ClusterSection;
  reviewFailures: ClusterSection;
  rejections: ClusterSection;
  postMergeRejections: number; // the window's `review_rejected` events with `afterMerge: true` that are NOT a withheld reviewer fix (`withheldFix`), counted before any cluster filter, so it equals the subset `tumwater report`'s `postMergeRejectionsByRole` sums
  mergeFailures: ClusterSection; // blocked or conflicted merge_failed clusters (top MERGE_FAILURE_TOP), by result and role, with the role's nearest preceding warning as the reason
  merged: MergedCommit[];
  mergedTotal: number; // all merges in the window, before the newest-MERGED_TOP cut
  stateChanges: StateChange[];
  stateChangesTotal: number; // all transitions in the window, before the newest-N cut
}
