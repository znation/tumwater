/** The trailing-window half of the usage report's collection: read the harness's event log
 * over the `sinceMs` window and distill it into a `SinceReport` — run/token/commit/cost
 * totals plus features-done/cost maps and main-red tallies. Split out of
 * src/report/report-data.ts (which keeps the per-day `ReportData` series collector) so each
 * window collector owns its own helpers and its own shape: the day collector's zero-filled
 * series and backlog-file reads have no place in a window totals view, and the two change
 * for different reasons. The event-log folding both collectors share lives in
 * src/report/report-usage-fold.ts (foldUsageEvent) and src/report/report-fold.ts (the windowed
 * cache and scope helpers), the shapes they produce in src/report/report-types.ts, and the
 * Markdown rendering in src/report/report-since-render.ts (which imports the shared formatting
 * voice from src/report/report-render.ts). */
import { assertReportSinceMs, eventWindowCovers, readWindowEvents, sinceWindowTiming } from "../events/event-window.js";
import { applyRunStartModel } from "../events/event-read.js";
import { dayKey } from "../text/datetime.js";
import { addTo } from "../collections.js";
import {
  nonemptyObj,
  roleSum,
  scopeBases,
  scopedByRole,
  zeroMergeCounts,
} from "./report-fold.js";
import { foldUsageEvent, zeroUsageFold } from "./report-usage-fold.js";
import type { UsageFold } from "./report-usage-types.js";
import { mainRedCulpritsByDay, mainRedFailingTestsByDay, mainRedMinutesByDay } from "./report-main-red.js";
import { gateHeldMs, roleCapHeldMs } from "./report-holds.js";
import type { ReportTotals, SinceReport } from "./report-types.js";

/** Aggregate team usage over the trailing `sinceMs` window ending now (or `untilMs` ago, which
 * drops events at or after that end; `coversFullWindow` still judges the far edge
 * only), from the event log only (run_end/merged — see SinceReport for why the backlog files
 * are not read). Kept a
 * separate function rather than a `collectReport` variant flag: the day collector's
 * zero-filled series and backlog-file reads have no place in a window totals view. */
export function collectReportSince(
  root: string,
  sinceMs: number,
  role?: string | readonly string[],
  untilMs?: number,
): SinceReport {
  assertReportSinceMs(sinceMs);
  const { now, cutoff, end, slice } = sinceWindowTiming(sinceMs, untilMs);
  const { raw, acc } = foldSinceWindow(root, cutoff, now, end, untilMs);
  const coversFullWindow = eventWindowCovers(raw, cutoff);
  const bases = scopeBases(role);
  // The prior span is the equal-length window immediately before the reported one:
  // `[cutoff - length, cutoff)`, where `cutoff` is the reported window's start (`now - sinceMs`)
  // and `length` is that window's own length (`sinceMs - untilMs`, or `sinceMs` without
  // `--until`). One more window read, through the same fold, no new read path.
  const priorLength = sinceMs - (untilMs ?? 0);
  const priorCutoff = cutoff - priorLength;
  const prior = foldSinceWindow(root, priorCutoff, now, cutoff, now - cutoff);
  // The prior comparison line names only tokens/runs/commits/cost, so its totals keep the
  // pre-feature shape even though the reported window's totals gained prompt keys.
  const priorTotals = eventWindowCovers(prior.raw, priorCutoff)
    ? sinceScopedTotals(prior.acc, bases, false)
    : undefined;
  // The empty-window branch of the shared proof matters here: with no retained events nothing
  // can have rotated away, and printing a rotation note over a fresh install would claim a
  // history that never existed. When neither proof holds, the oldest retained event lies inside
  // the window and the render notes the possible truncation.
  // Role scope: every map and total below derives from the fold's per-role maps for the named
  // base roles alone — merge usage (the merge slot's, not the role's) and the team-only
  // fields stay out, so a scoped --since report sums exactly the same events the scoped day
  // report would. The scope is the base roles, so instances (`feature-2`) aggregate into their
  // group as the cap does.
  // Team-only: gate holds are team-wide. A hold whose opener lies before the cutoff is not
  // counted — the same rule report-main-red.ts documents for an open red spell — so the
  // window's held wall-clock is measured only over events inside [cutoff, end).
  const sinceTotals: ReportTotals = {
    ...sinceScopedTotals(acc, bases),
    ...(bases === undefined
      ? (() => {
          const held = gateHeldMs(raw.events, cutoff, end);
          return Object.keys(held).length > 0 ? { heldByGateMs: held } : {};
        })()
      : {}),
    ...(() => {
      const held = scopedByRole(roleCapHeldMs(raw.events, cutoff, end), bases);
      return Object.keys(held).length > 0 ? { heldByRoleCapMs: held } : {};
    })(),
  };
  return {
    ...slice,
    ...(bases === undefined ? {} : { role: bases.join(",") }),
    totals: sinceTotals,
    ...(priorTotals !== undefined ? { priorTotals } : {}),
    ...sinceRoleMaps(acc, bases),
    // Main's red time is main's own (G1's rule), not any role's, so a role-scoped window
    // carries 0 — the type's always-present default for the team-only field.
    mainRedMs:
      bases === undefined
        ? [...mainRedMinutesByDay(raw.events, cutoff, end).values()].reduce((a, b) => a + b, 0)
        : 0,
    ...nonemptyObj<SinceReport>("mainRedByTest", sinceMainRedByTest(raw, cutoff, end, bases)),
    ...nonemptyObj<SinceReport>("mainRedByCulprit", sinceMainRedByCulprit(raw, cutoff, end, bases)),
    coversFullWindow,
  };
}

/** The window's event read and fold, one function so the read happens exactly once per window
 * and every downstream builder — the coverage proof and the main-red by-test/by-culprit maps
 * — consumes the same `raw`. `raw` is the one day-keyed log read the whole report is built on
 * (its `events` feed both the `acc` fold below and the red maps), so its retention-backed
 * coverage and its event set cannot disagree across the builders. */
function foldSinceWindow(
  root: string,
  cutoff: number,
  now: number,
  end: number,
  untilMs: number | undefined,
): { raw: ReturnType<typeof readWindowEvents>; acc: UsageFold } {
  // The window key is the cutoff's local calendar day, from the shared dayKey helper
  // eventDayKey buckets events with, so the read's day keys cannot disagree with the ts
  // filter below; the day-keyed read may include earlier hours of that day, which the ts
  // filter removes (over-read is at most one day's events). Future-dated events are dropped
  // here too, matching collectReport (its day map only holds the window's days).
  const fromKey = dayKey(cutoff);
  const raw = readWindowEvents(root, fromKey);
  // runs: 0 — the window counts its total runs, so the target opts into the fold's
  // optional run total (zeroUsageFold leaves it out for targets that keep none).
  const acc: UsageFold = { ...zeroUsageFold(), runs: 0 };
  // The run_start→model pairing for this window, grown as the fold walks the stream (the
  // same single-pass rule the day fold's foldEventInto applies), so a run_end appended
  // after its start attributes its output tokens to the model that start named.
  const runModels = new Map<string, string>();
  for (const ev of raw.events) {
    if (typeof ev.ts !== "number" || ev.ts < cutoff || ev.ts > now || (untilMs !== undefined && ev.ts >= end)) continue;
    // Grow the pairing with applyRunStartModel — runStartModelMap's rule, the same one the
    // day fold's foldEventInto applies: the last start for a key decides, including a
    // model-less one, so a run number reused after `reset-counters` must not inherit the
    // earlier run's model.
    applyRunStartModel(runModels, ev);
    foldUsageEvent(acc, ev, runModels);
  }
  return { raw, acc };
}

/** The window's `totals` group under both scope rules, named so the team-vs-role branch reads
 * as one function instead of a ternary buried in the return: the team figure sums the merge-slot
 * fields in (the merge slot's dash tokens/cost are the same team spend the budget charges), while
 * the role branch sums just the base roles through `roleSum` and zeroes the merge counts — a
 * role's merge usage is the merge slot's, not the role's. `withPrompt` is false for the prior
 * window's totals, whose comparison line names only tokens/runs/commits/cost. */
function sinceScopedTotals(
  acc: UsageFold,
  bases: string[] | undefined,
  withPrompt = true,
): ReportTotals {
  const prompt = !withPrompt
    ? 0
    : bases === undefined
      ? Object.values(acc.promptTokensByRole).reduce((sum, n) => sum + n, 0)
      : roleSum(acc.promptTokensByRole, bases);
  const cache = !withPrompt
    ? 0
    : bases === undefined
      ? Object.values(acc.cacheReadTokensByRole).reduce((sum, n) => sum + n, 0)
      : roleSum(acc.cacheReadTokensByRole, bases);
  const preEdit =
    bases === undefined
      ? Object.values(acc.preEditPromptTokensByRole).reduce((sum, n) => sum + n, 0)
      : roleSum(acc.preEditPromptTokensByRole, bases);
  const promptCell =
    prompt > 0
      ? {
          promptTokens: prompt,
          ...(cache > 0 ? { cacheReadTokens: Math.min(cache, prompt) } : {}),
          ...(preEdit > 0 ? { preEditPromptTokens: Math.min(preEdit, prompt) } : {}),
        }
      : {};
  return bases === undefined
    ? {
        tokensOut: acc.tokensOut + (acc.mergeTokens ?? 0),
        runs: acc.runs ?? 0,
        commits: acc.commits,
        costUsd: acc.costUsd + (acc.mergeCostUsd ?? 0),
        ...(acc.notionalCostUsd > 0 ? { notionalCostUsd: acc.notionalCostUsd } : {}),
        ...nonemptyObj<ReportTotals>("notionalByBackend", acc.notionalByBackend),
        mergeRuns: acc.mergeRuns ?? 0,
        mergeTokens: acc.mergeTokens ?? 0,
        mergeCostUsd: acc.mergeCostUsd ?? 0,
        ...((acc.mergeFailed ?? 0) > 0 ? { mergeFailed: acc.mergeFailed } : {}),
        ...promptCell,
      }
    : (() => {
        // The role's own notional spend, from its run_end events; the merge slot's
        // notional is team-wide and stays out like its cost.
        const notional = roleSum(acc.notionalByRole, bases);
        return {
          tokensOut: roleSum(acc.tokensByRole, bases),
          runs: roleSum(acc.runsByRole, bases),
          commits: roleSum(acc.commitsByRole, bases),
          costUsd: roleSum(acc.costByRole, bases),
          ...(notional > 0 ? { notionalCostUsd: notional } : {}),
          ...zeroMergeCounts(),
          ...promptCell,
        };
      })();
}

/** Flatten a per-day main-red record map (day → label → count) into one flat label→count map,
 * the shared body of sinceMainRedByTest and sinceMainRedByCulprit. Main's red state is main's
 * own, not any role's, so a role-scoped window carries none — the empty map `nonemptyObj` then
 * omits from the JSON, keeping a red-free --since byte-identical to today. */
function flattenMainRedByDay(
  perDay: ReadonlyMap<string, Record<string, number>>,
  bases: string[] | undefined,
): Record<string, number> {
  if (bases !== undefined) return {};
  const flat: Record<string, number> = {};
  for (const record of perDay.values()) {
    for (const [label, n] of Object.entries(record)) addTo(flat, label, n);
  }
  return flat;
}

/** Main's red failing tests over the window, flattened across the per-day records of the same
 * red `main_check` events the red time uses (G1's rule) into one map. Main's failing tests are
 * main's own, not any role's, so a role-scoped window carries none (see flattenMainRedByDay). */
function sinceMainRedByTest(
  raw: ReturnType<typeof readWindowEvents>,
  cutoff: number,
  end: number,
  bases: string[] | undefined,
): Record<string, number> {
  return flattenMainRedByDay(mainRedFailingTestsByDay(raw.events, cutoff, end), bases);
}

/** Main's red culprits over the window, flattened across the per-day records of the same red
 * `main_culprit` events into one map. Main's own blame, not any role's, so a role-scoped window
 * carries none (see flattenMainRedByDay). */
function sinceMainRedByCulprit(
  raw: ReturnType<typeof readWindowEvents>,
  cutoff: number,
  end: number,
  bases: string[] | undefined,
): Record<string, number> {
  return flattenMainRedByDay(mainRedCulpritsByDay(raw.events, cutoff, end), bases);
}

/** The `SinceReport` return's role-scoped map group — every field a reader names when asking
 * "which fields are team-only?": each `scopedByRole` call applies the base-role scope (the
 * rule `collectReportSince`'s `bases` comment spells), so a role-scoped window shows exactly
 * the maps the scoped day report would, and the team-only fields (providers, backends, models,
 * deferred reasons) carry full maps for the team or empty maps for a scoped role. */
function sinceRoleMaps(
  acc: UsageFold,
  bases: string[] | undefined,
): Pick<
  SinceReport,
  | "runsByRole"
  | "costByRole"
  | "rejectionsByRole"
  | "postMergeRejectionsByRole"
  | "revisionsByRole"
  | "refusalsByRole"
  | "failedRunsByRole"
  | "imageReroutesByRole"
  | "compactionsByRole"
  | "checkpointCompactionsByRole"
  | "tokensByRole"
  | "commitsByRole"
  | "mergedByRole"
  | "mergeFailedByRole"
  | "mergeFailedByReason"
  | "costByProvider"
  | "notionalByProvider"
  | "runsByModel"
  | "tokensByModel"
  | "costByModel"
  | "notionalByModel"
  | "cutOffRunsByModel"
  | "selfCheckRevertedRunsByModel"
  | "compactionsByModel"
  | "checkpointCompactionsByModel"
> &
  Partial<
    Pick<
      SinceReport,
      | "promptTokensByRole"
      | "promptTokensByModel"
      | "cacheReadTokensByModel"
      | "preEditPromptTokensByRole"
      | "preEditPromptTokensByModel"
      | "cutOffRunsByRole"
      | "selfCheckRevertedRunsByRole"
      | "cacheReadTokensByRole"
      | "notionalByRole"
      | "notionalByBackend"
      | "deferredByReason"
      | "githubIssuesByOutcome"
      | "droppedReviewsByRole"
    >
  > {
  // The --since render/JSON's Notional by role line is conditional on the window's own
  // notional spend, scoped to base when a role is given — the same conditional the day
  // collector applies to ReportDay.notionalByRole (line ~573), so a role-scoped window
  // whose role spent no notional carries no notionalByRole instead of an empty map.
  const notionalByRole = scopedByRole(acc.notionalByRole, bases);
  // Deferred runs are bucketed by a reason code (not a role), so a role-scoped window
  // carries no entries — the same team-only rule runsByModel follows. Only set when the
  // window actually deferred (zero means absent), so a deferral-free --since JSON omits it.
  const deferred = scopedByRole(acc.deferredByReason, bases);
  // GitHub-issues outcomes are keyed by outcome, not role (these events' source is `tumwater`),
  // so a role-scoped window carries no entries — the same team-only rule deferredByReason
  // follows — and the window map is only set when nonzero, so an issue-free --since JSON omits it.
  const issues = scopedByRole(acc.githubIssuesByOutcome, bases);
  return {
    runsByRole: scopedByRole(acc.runsByRole, bases),
    costByRole: scopedByRole(acc.costByRole, bases),
    rejectionsByRole: scopedByRole(acc.rejectionsByRole, bases),
    postMergeRejectionsByRole: scopedByRole(acc.postMergeRejectionsByRole, bases),
    revisionsByRole: scopedByRole(acc.revisionsByRole, bases),
    refusalsByRole: scopedByRole(acc.refusalsByRole, bases),
    ...nonemptyObj<SinceReport>("cutOffRunsByRole", scopedByRole(acc.cutOffRunsByRole, bases)),
    ...nonemptyObj<SinceReport>("selfCheckRevertedRunsByRole", scopedByRole(acc.selfCheckRevertedRunsByRole, bases)),
    failedRunsByRole: scopedByRole(acc.failedRunsByRole, bases),
    imageReroutesByRole: scopedByRole(acc.imageReroutesByRole, bases),
    compactionsByRole: scopedByRole(acc.compactionsByRole, bases),
    checkpointCompactionsByRole: scopedByRole(acc.checkpointCompactionsByRole, bases),
    tokensByRole: scopedByRole(acc.tokensByRole, bases),
    ...nonemptyObj<SinceReport>("promptTokensByRole", scopedByRole(acc.promptTokensByRole, bases)),
    ...nonemptyObj<SinceReport>("cacheReadTokensByRole", scopedByRole(acc.cacheReadTokensByRole, bases)),
    ...nonemptyObj<SinceReport>("preEditPromptTokensByRole", scopedByRole(acc.preEditPromptTokensByRole, bases)),
    commitsByRole: scopedByRole(acc.commitsByRole, bases),
    mergedByRole: scopedByRole(acc.mergedByRole, bases),
    mergeFailedByRole: scopedByRole(acc.mergeFailedByRole, bases),
    // A result code is not a role, so a role-scoped window carries an empty map (a code
    // never baseRoleOf to the role) — the render gates the reason line to the team report.
    mergeFailedByReason: scopedByRole(acc.mergeFailedByReason, bases),
    ...nonemptyObj<SinceReport>("notionalByRole", notionalByRole),
    // Provider spend is a team attribution (a provider is not a role), so a role-scoped
    // window carries empty maps — providers never baseRoleOf to the role — and the render
    // gates the provider lines to the team report anyway. Always present, empty when none.
    costByProvider: scopedByRole(acc.costByProvider, bases),
    notionalByProvider: scopedByRole(acc.notionalByProvider, bases),
    // Backend spend is a team attribution (a backend is not a role), so a role-scoped window
    // omits it — the same absent-when-empty rule the day collector applies.
    ...nonemptyObj<SinceReport>("notionalByBackend", scopedByRole(acc.notionalByBackend, bases)),
    // Model attribution is team-only (a model is not a role, so no model folds to the
    // scoped role), the same full-map-for-team / empty-for-scoped rule costByProvider
    // follows. Always present so the render can gate on the window's own events.
    runsByModel: scopedByRole(acc.runsByModel, bases),
    // Output tokens attributed to the model each run started on — the token twin of the
    // runsByModel line above, the same team-only / always-present rule.
    tokensByModel: scopedByRole(acc.tokensByModel, bases),
    ...nonemptyObj<SinceReport>("promptTokensByModel", scopedByRole(acc.promptTokensByModel, bases)),
    ...nonemptyObj<SinceReport>("cacheReadTokensByModel", scopedByRole(acc.cacheReadTokensByModel, bases)),
    ...nonemptyObj<SinceReport>("preEditPromptTokensByModel", scopedByRole(acc.preEditPromptTokensByModel, bases)),
    // The spend twins of the model lines above: each run's real and notional spend
    // attributed to the model it started on, the same team-only / always-present rule.
    costByModel: scopedByRole(acc.costByModel, bases),
    notionalByModel: scopedByRole(acc.notionalByModel, bases),
    // The cut-off twin of the model lines above, same team-only / always-present rule.
    cutOffRunsByModel: scopedByRole(acc.cutOffRunsByModel, bases),
    selfCheckRevertedRunsByModel: scopedByRole(acc.selfCheckRevertedRunsByModel, bases),
    // The model twin of the compactions line, same team-only / always-present rule.
    compactionsByModel: scopedByRole(acc.compactionsByModel, bases),
    // The model twin of the compactions line, same team-only / always-present rule.
    checkpointCompactionsByModel: scopedByRole(acc.checkpointCompactionsByModel, bases),
    ...nonemptyObj<SinceReport>("deferredByReason", deferred),
    ...nonemptyObj<SinceReport>("githubIssuesByOutcome", issues),
    ...nonemptyObj<SinceReport>("droppedReviewsByRole", scopedByRole(acc.droppedReviewsByRole, bases)),
  };
}
