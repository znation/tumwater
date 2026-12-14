/** The usage report's per-event folding shapes: the `UsageFold` accumulator both collectors
 * fold events into, plus `DayFold` (the day-slot shape). Kept apart from the fold that writes
 * them (src/report/report-usage-fold.ts, the pure per-event rule) so the shapes can be
 * imported without dragging the folding logic — the day collector, the window collector, and
 * the cache all pin the same contract. */
/** The fields both usage collectors fold events into: per-role run counts, per-role cost,
 * and the totals each render prints. `runs` is counted only where a consumer needs a window
 * total (the trailing-window report); the per-day series derives it later by summing
 * runsByRole, so a day carries no redundant counter. The merge fields mirror that split
 * for the merge slot's own pi runs (reviewer + conflict resolution): their tokens/cost
 * always accumulate into `mergeTokens`/`mergeCostUsd` — never into `tokensOut`/`costUsd`
 * here, so each collector decides once how the merge share joins its surfaced totals (the
 * budget charges these same events, so the totals must include it) — and `mergeRuns` counts
 * `merge_done`/`merge_failed` events on every target: unlike runs there is no per-role map a day
 * could derive a run count from, so the day must fold it for the totals to sum. */
export interface UsageFold {
  runs?: number;
  runsByRole: Record<string, number>;
  /** review_rejected events per role id — the review gate's turn-backs, split by role so a
   * role whose every change draws a new objection is visible alongside its runs/cost. */
  rejectionsByRole: Record<string, number>;
  /** The `review_rejected` events whose `afterMerge` is true, per role id — a subset of
   * `rejectionsByRole`, kept apart because a post-merge rejection judges an already-merged
   * commit (or withholds the reviewer's fix of one): the commit stays on main with the
   * reviewer's recorded reasons (Forward, never back), unlike a change the gate held. */
  postMergeRejectionsByRole: Record<string, number>;
  /** `review_dropped` events per source role — a post-merge review dropped after the
   * verdict-less-run limit; the commit stays on main unreviewed. */
  droppedReviewsByRole: Record<string, number>;
  /** revision events per role id — the rework rounds a rejected change is re-applied through,
   * split by role so a role whose every iteration is a fresh rework is visible (the author-side
   * share of the rejection, where the reviewer's objection cost is the merge slot's). */
  revisionsByRole: Record<string, number>;
  /** run_end events per role id whose result is `refused` — runs that deliberately declined
   * their entry and merged nothing. The one deliberate per-role outcome the report used to
   * leave out, counted on the same already-computed role as the other usage lines, a parallel
   * tally never subtracted from runsByRole. `refused` is not error-class, so this is an
   * explicit check, not OUTCOME_CLASS. */
  refusalsByRole: Record<string, number>;
  /** run_end events per role id whose `cutOff` is true — runs truncated at the model's
   * context ceiling. A parallel tally to runsByRole (never subtracted), the same shape as
   * refusalsByRole; the failure digest's loss ranking is the other reader of the same field. */
  cutOffRunsByRole: Record<string, number>;
  /** run_end events per role id whose `selfCheckReverted` is true — the discarded-work
   * subset of the no-change runs (a one-turn fix-up reverted the whole change). A parallel
   * tally never subtracted from runsByRole, like cutOffRunsByRole. */
  selfCheckRevertedRunsByRole: Record<string, number>;
  /** run_end events per role id whose `highFriction` is true — changed runs whose authoring
   * burned past both thrash thresholds (turns and wall clock). A parallel tally never
   * subtracted from runsByRole, like cutOffRunsByRole. */
  highFrictionRunsByRole: Record<string, number>;
  /** Wall-clock ms of each passing full-suite build_check (isPassingFullCheck), unsorted. */
  checkDurationsMs: number[];
  /** Count of failed full-suite build_check events (isRedFullCheck), so a day whose checks went
   * red before passing is visible beside its passing-check median. */
  checkFailures: number;
  /** Enqueue-to-outcome ms of each merge_done that carries queuedMs, unsorted. */
  mergeWaitsMs: number[];
  /** Verification-start-to-outcome ms of each merge_done that carries positive durationMs
   * (writeMergeOutcome), unsorted — how long the merge slot itself held each change it landed,
   * the day report's merge-slot median beside its merge-wait median. */
  mergeDurationsMs: number[];
  /** ms of each run_end that carried a positive durationMs, unsorted — the day report's
   * run-duration median beside its merge-wait median. */
  runDurationsMs: number[];
  /** ms of each provider_wait event that carries a positive waitedMs (a role run whose
   * semaphore admission waited PROVIDER_WAIT_EVENT_MS or more for its provider/team slot),
   * unsorted. */
  providerWaitsMs: number[];
  /** ms of each slot_wait event that carries a positive waitedMs (a pooled workspace lease
   * that waited SLOT_WAIT_EVENT_MS or more for a free slot), unsorted. */
  slotWaitsMs: number[];
  /** ms of each check_wait event that carries a positive waitedMs (a scoped check's wait for a
   * check permit), unsorted. */
  checkWaitsMs: number[];
  /** ms of each reviewer run that reached a verdict that day (a `review_verdict` approval or a
   * `review_rejected` that carried a positive durationMs — the times the review gate actually
   * ran), unsorted. */
  reviewDurationsMs: number[];
  /** run_end events whose result is error-class under the digest's shared OUTCOME_CLASS —
   * runs that burned agent time and merged nothing without going through review. Split by role,
   * a parallel tally to runsByRole (never subtracted from it). */
  failedRunsByRole: Record<string, number>;
  /** error-class run_end events per model selector — the model twin of failedRunsByRole
   * (each error-class run attributed to the model its `run_start` named). A start-less or
   * model-less run still counts in failedRunsByRole; team-only; never subtracted from
   * anything. */
  failedRunsByModel: Record<string, number>;
  /** image_reroute events per role id, so a role whose model keeps being handed images it
   * can't read is visible beside its runs and cost. */
  imageReroutesByRole: Record<string, number>;
  /** run_end `compactions` summed per role id — how many times each role's session was
   * rewritten mid-run (a completed pi compaction or a checkpoint's boundary-draft compaction
   * entry). A parallel tally, never subtracted from runsByRole: a role that compacted twice
   * in one run still counts as one run. */
  compactionsByRole: Record<string, number>;
  /** run_end `checkpointCompactions` summed per role id — how many of each role's compactions
   * the operator's own checkpoints drove (pi backend only: a claude run names no origin). A
   * parallel tally of the map above, never larger than it: an event that carries no
   * `checkpointCompactions` — every run_end an older build wrote and every automatic-only run —
   * contributes nothing. */
  checkpointCompactionsByRole: Record<string, number>;
  tokensByRole: Record<string, number>;
  /** Prompt tokens per role id — the input side of the bill `tokensByRole` (output tokens)
   * hides, so the same report that says who burned output tokens also says whose prompts a
   * backend served. Zero-means-absent like tokensByRole: a role whose runs never reported a
   * prompt leaves no key. */
  promptTokensByRole: Record<string, number>;
  /** The per-role subset of `promptTokensByRole` its backend served from cache (the
   * `run_end.cacheReadTokens` share run-finalize.ts rides), so an operator sees whose prompts
   * are cached and whose are not. Never larger than the prompt total (foldUsageEvent clamps
   * it), zero-means-absent like its sibling. */
  cacheReadTokensByRole: Record<string, number>;
  /** The per-role share of `promptTokensByRole` sent before the role's first edit (the
   * `run_end.preEditPromptTokens` share) — the pre-edit twin of cacheReadTokensByRole. The
   * positive-only sum of each group's `run_end.preEditPromptTokens`, clamped to never exceed
   * the group's prompt total, zero-means-absent like its siblings. */
  preEditPromptTokensByRole: Record<string, number>;
  costByRole: Record<string, number>;
  tokensOut: number;
  commits: number;
  commitsByRole: Record<string, number>;
  workCommits: number;
  maintenanceCommits: number;
  costUsd: number;
  /** Subscription spend (plans/agent-backends.md part 6a): API-equivalent, never in costUsd. */
  notionalCostUsd: number;
  /** The notional share per role, so a role-scoped report can carry a role's own
   * subscription spend (the merge slot's notional is team-wide like its cost). */
  notionalByRole: Record<string, number>;
  mergeRuns?: number;
  mergeTokens?: number;
  mergeCostUsd?: number;
  mergeFailed?: number; // of those runs, the merge_failed events (absent when none)
  /** The merged outcomes keyed by base authoring role, so a report can name which roles'
   * changes reach main through the merge slot (the same base-role keying as commitsByRole,
   * so `feature-2` aggregates into `feature`). A parallel tally, never subtracted from the
   * team totals. */
  mergedByRole: Record<string, number>;
  /** The merge_failed outcomes keyed by base authoring role — the changes that bounced off
   * the merge gate (review rejection, under-cap review, a conflict, a blocked fast-forward,
   * a shutdown abort), so an operator can see whether gate failures concentrate in one role. */
  mergeFailedByRole: Record<string, number>;
  /** The merge_failed outcomes keyed by their event's `result` (the RunResult
   * writeMergeOutcome logs — `rejected` for a review rejection, `merge_conflict`, a
   * `merge_blocked` failed fast-forward, an `aborted` shutdown, …), so a report can say
   * WHY a day's merges failed (fix the change vs rebase vs capacity), not just how many and
   * by which role. A legacy event with no `result` folds under `unknown`. A parallel tally,
   * never subtracted from mergeFailedByRole or mergeFailed. */
  mergeFailedByReason: Record<string, number>;
  /** Per-provider spend folded from the events' `providerCost` maps (run_end's own runs and
   * merge_done/merge_failed's reviewer seam): real cost per provider, a parallel tally to
   * costByRole that is never subtracted from it or from costUsd. A provider with no real
   * spend leaves no key. */
  costByProvider: Record<string, number>;
  /** The notional share per provider (a subscription seam's API-equivalent spend), the same
   * parallel age as costByProvider but on the notional line. */
  notionalByProvider: Record<string, number>;
  /** The notional share per backend (a subscription seam's API-equivalent spend), keyed by
   * the run_end event's `agent` — the backend whose runs spent it — the same parallel age as
   * notionalByProvider but on the notional line. Team-only like a provider: a backend is not
   * a role. Absent when empty. */
  notionalByBackend: Record<string, number>;
  /** run_start events per model selector (the agent-qualified name every run starts on —
   * `run #N started on <model>`), a parallel tally to runsByRole keyed by model instead of
   * role. A run_start whose `model` is absent or empty contributes no key. Team-only: a
   * model is not a role, so a role-scoped report carries an empty map. */
  runsByModel: Record<string, number>;
  /** run_end output tokens per model selector — each run's `tokens` attributed to the model
   * its `run_start` named (the fold's runModels pairing), a parallel attribution to
   * tokensByRole keyed by model instead of role. A run whose start is absent or named no
   * model contributes no entry, and a run that reported zero tokens leaves none (a model
   * whose runs all reported zero stays absent). Team-only: a model is not a role, so a
   * role-scoped report carries an empty map. Never subtracted from tokensOut or
   * tokensByRole — the model is an attribution, not a partition. */
  tokensByModel: Record<string, number>;
  /** run_end prompt tokens per model selector — each run's `promptTokens` attributed to the
   * model its `run_start` named (the fold's runModels pairing), the model twin of
   * promptTokensByRole: team-only, zero means absent, never larger than the prompt total. */
  promptTokensByModel: Record<string, number>;
  /** The per-model subset of `promptTokensByModel` its backend served from cache (the
   * `run_end.cacheReadTokens` share), the model twin of cacheReadTokensByRole; never larger
   * than the prompt total (foldUsageEvent clamps it), zero means absent. */
  cacheReadTokensByModel: Record<string, number>;
  /** The per-model subset of `promptTokensByModel` sent before the model's first edit (the
   * `run_end.preEditPromptTokens` share), the model twin of preEditPromptTokensByRole; never
   * larger than the prompt total (foldUsageEvent clamps it), zero means absent. */
  preEditPromptTokensByModel: Record<string, number>;
  /** run_end real cost per model selector (the `costUsd` each run_end carried) — each run's
   * spend attributed to the model its `run_start` named (the fold's runModels pairing), a
   * parallel attribution to costByRole keyed by model instead of role. A run whose start is
   * absent or named no model contributes no entry, and a run that reported zero cost leaves
   * none (a model whose runs all cost zero stays absent). Team-only: a model is not a role,
   * so a role-scoped report carries an empty map. Never subtracted from costUsd or
   * costByRole — the model is an attribution, not a partition. */
  costByModel: Record<string, number>;
  /** run_end events per model selector whose `cutOff` is true — each cut-off run attributed
   * to the model its `run_start` named (the fold's runModels pairing), a parallel attribution
   * to cutOffRunsByRole keyed by model instead of role. A run whose start is absent or named
   * no model contributes no entry (it still counts in cutOffRunsByRole), and unlike the
   * token/cost maps a cut-off run reports no usage and still adds an entry — one cut-off run
   * is one count. Team-only: a model is not a role, so a role-scoped report carries an empty
   * map. Never subtracted from cutOffRunsByRole. */
  cutOffRunsByModel: Record<string, number>;
  /** run_end events per model selector whose `selfCheckReverted` is true — each reverted
   * run attributed to the model its `run_start` named (the same fold pairing as
   * cutOffRunsByModel). A start-less or model-less run still counts in
   * selfCheckRevertedRunsByRole. Team-only: a model is not a role, so a role-scoped
   * report carries an empty map. Never subtracted from selfCheckRevertedRunsByRole. */
  selfCheckRevertedRunsByModel: Record<string, number>;
  /** run_end `compactions` summed per model selector — the model twin of `compactionsByRole`
   * (each run's compactions attributed to the model its `run_start` named). Team-only like the
   * other model maps; zero-means-absent. */
  compactionsByModel: Record<string, number>;
  /** run_end `checkpointCompactions` summed per model selector — the model twin of
   * `checkpointCompactionsByRole` (each run's checkpoint count attributed to the model its
   * `run_start` named). Team-only like the other model maps; zero-means-absent. */
  checkpointCompactionsByModel: Record<string, number>;
  /** run_end notional (subscription, API-equivalent) cost per model selector — the same
   * `run_start` attribution as costByModel on the notional line: a run whose start named no
   * model contributes no entry, and a run that reported no notional spend leaves none.
   * Team-only and never subtracted from notionalCostUsd or notionalByRole, like costByModel. */
  notionalByModel: Record<string, number>;
  /** run_deferred events per reason code (a maintenance run that stood down — `DeferReason`
   * in src/scheduling/scheduling.ts: "backlog", "no-work" or "plans-full"), so a day's
   * deferred maintenance runs are tallied by why they stood down instead of reading as
   * idle. A missing, foreign or torn reason folds as "no-work" — the same fallback
   * deferredReasonText applies in the feed — so the tally and the feed agree. Team-only: a
   * reason is not a role, so a role-scoped report carries an empty map. */
  deferredByReason: Record<string, number>;
  /** The GitHub-issues mirror's outcomes keyed by outcome (`queued`, `closed`, `declined`,
   * `lost`), so a window says what the team did about the issue tracker instead of leaving the
   * operator to count log lines. `github_issue_queued` counts the team taking an issue up; the
   * other three spellings count how it ended. `lost` is the word the CLI already prints for an
   * upstream-closed row (`IssueState`'s third state, `tumwater issues --lost`), so one word
   * names one outcome on both surfaces. The events carry no role — their `source` names the
   * emitter (`tumwater`) — so this is a team attribution keyed by outcome, the stance
   * `mergeFailedByReason` documents: a role-scoped report carries no map. A parallel tally,
   * never subtracted from anything. */
  githubIssuesByOutcome: Record<string, number>;
}
/** One day's worth of folded events — the event-log half of a ReportDay: every field
 * `foldUsageEvent` accumulates for a single local day, stated as `UsageFold` plus the two
 * day-slot rules instead of a second field list a new counter had to be added to by hand: no
 * `runs` (the per-day series derives it by summing `runsByRole`), and the merge trio required
 * rather than optional as in `UsageFold` — a day slot is seeded from `zeroUsageFold()`, so it
 * always carries the zeros, where a bare window accumulator may carry no merge fields at all.
 * `mergeFailed` stays optional (absent until the first `merge_failed`). `zeroUsageFold()` in
 * src/report/report-usage-fold.ts returns this shape minus that one optional field, so the per-day
 * slot and the trailing-window accumulator cannot drift. `src/report/report-fold.ts` keeps the
 * day-keyed cache of these. */
export type DayFold = Omit<UsageFold, "runs"> &
  Required<Pick<UsageFold, "mergeRuns" | "mergeTokens" | "mergeCostUsd">>;

