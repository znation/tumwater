/** The trailing-window half of the usage report's Markdown render: turn a collected `SinceReport`
 * (src/report/report-since-data.ts) into the bounded Markdown the CLI's `report --since` and the
 * usage pane print. Split out of src/report/report-render.ts (which keeps the per-day
 * `ReportData` renderer), mirroring the collection split (report-data.ts / report-since-data.ts),
 * so each window's renderer owns its own `pushSince*`/`pushReport*` assembly. The shared
 * formatting voice — the ranked lines, the totals/notional/scope summary, the cost-per-commit
 * core — stays in src/report/report-render.ts, and both renderers call the same helpers so the
 * day report and the --since window cannot drift. Pure function of SinceReport: no I/O, no clock
 * reads (the window line's local time is rendered from the collector's captured cutoff, so the
 * printed window matches the aggregated one). */
import type { ReportTotals, SinceReport } from "./report-types.js";
import { compactTokens, wholePercent, usd } from "../text/format.js";
import { durationLabel, spanLabel, trailingWindowLine } from "../text/duration.js";
import { SPARSE_WINDOW_NOTE } from "../events/event-window.js";
import { foldBaseRoles } from "./report-fold.js";
import {
  rankedRoleMap,
  rankedRoleLine,
  promptTokensLine,
  pushRankedRoleLine,
  pushPresentRankedLine,
  pushCostAndNotionalLines,
  pushReportSummary,
  costPerCommitPairsFrom,
  costPerCommitLine,
} from "./report-render.js";

/** Render a trailing-window totals report as Markdown — the aggregate sibling of the
 * `logs --since` raw stream ("how much" here, "what exactly" there). Pure function of
 * SinceReport: no I/O, no clock reads (the window line's local time is rendered from the
 * collector's captured cutoff, so the printed window matches the aggregated one). */
export function renderSinceReportMarkdown(data: SinceReport): string {
  const lines: string[] = [];
  pushSinceWindowHeader(lines, data);
  pushSinceSummary(lines, data);
  pushSinceRoleLines(lines, data);
  pushSinceProviderModelLines(lines, data);
  pushSinceMainRedLines(lines, data);
  pushSinceFrictionLines(lines, data);
  pushSinceDeferralLines(lines, data);
  pushSinceCommitLines(lines, data);
  pushSinceGithubIssueLines(lines, data);
  pushSinceCostLines(lines, data);
  pushSinceCoverageLines(lines, data);
  return lines.join("\n");
}

/** The window header: the title, the bounded-or-since window line and the role scope line. */
function pushSinceWindowHeader(lines: string[], data: SinceReport): void {
  lines.push("# tumwater usage report");
  lines.push("");
  lines.push(trailingWindowLine(data.sinceMs, data.fromIso, data.untilMs, data.toIso));
  if (data.role !== undefined) lines.push(`role: ${data.role}`);
  lines.push("");
}

/** The shared totals voice (minus features/bugs/filing cells, stated at the tail), gated
 * to the team report like the day sibling's. */
function pushSinceSummary(lines: string[], data: SinceReport): void {
  const t = data.totals;
  // Same totals voice as the day report, minus the features/bugs and filing cells: those tallies
  // come from day-granular backlog-file dates that cannot subdivide a sub-day window, so the
  // final line below states the omission instead of showing a day-rounded number.
  pushReportSummary(lines, t, "", data.role !== undefined, comparisonLine(data));
  lines.push("");
}

/** The prior-window comparison line, printed directly under the `**Totals:**` line when the
 * collector carried the equal-length prior window's totals (absent when the retained log cannot
 * cover the whole prior span). Uses the totals line's own `compactTokens`/`usd` formatting and
 * `durationLabel` for the span; names the output-token, prompt-token and cache-share and
 * pre-edit share, runs, commits and cost pairs, the merge-failure pair and both windows'
 * notional (subscription API-equivalent) spend pair. */
function comparisonLine(data: SinceReport): string | undefined {
  if (data.priorTotals === undefined) return undefined;
  const prior = data.priorTotals;
  const cur = data.totals;
  const priorLength = data.sinceMs - (data.untilMs ?? 0);
  const prompt = promptComparisonCell(prior, cur);
  const failed = failedComparisonCell(prior, cur);
  const merge = mergeFailureComparisonCell(prior, cur);
  return `**Compared with the ${durationLabel(priorLength)} before:** ${compactTokens(prior.tokensOut)} → ${compactTokens(cur.tokensOut)} output tokens${prompt} · ${prior.runs} → ${cur.runs} runs${failed} · ${prior.commits} → ${cur.commits} commits${merge} · ${usd(prior.costUsd)} → ${usd(cur.costUsd)}${estimatedComparisonCell(prior, cur)}`;
}

/** The failed-run clause of the comparison line: ` · 1 → 2 failed runs` after the runs pair
 * and before the commits pair. Empty when both windows had none, keeping a failure-free window
 * byte-identical to the line that goes runs → commits directly. */
function failedComparisonCell(prior: ReportTotals, cur: ReportTotals): string {
  const priorFailed = prior.failedRuns ?? 0;
  const curFailed = cur.failedRuns ?? 0;
  if (priorFailed <= 0 && curFailed <= 0) return "";
  return ` · ${priorFailed} → ${curFailed} failed runs`;
}

/** The merge-failure clause of the comparison line: ` · 1 → 2 merge failures` after the
 * commits pair and before the real-cost pair. Empty when both windows had none, keeping a
 * merge-failure-free window byte-identical to the line that goes commits → cost directly. */
function mergeFailureComparisonCell(prior: ReportTotals, cur: ReportTotals): string {
  const priorMerge = prior.mergeFailed ?? 0;
  const curMerge = cur.mergeFailed ?? 0;
  if (priorMerge <= 0 && curMerge <= 0) return "";
  return ` · ${priorMerge} → ${curMerge} merge failures`;
}

/** The estimated (subscription API-equivalent) spend clause of the comparison line: ` ·
 * $0.42 → $0.63 estimated` after the real-cost pair. Empty when both windows reported no
 * positive notional figure, keeping a notional-free window byte-identical to the line that ends
 * at the real-cost pair. */
function estimatedComparisonCell(prior: ReportTotals, cur: ReportTotals): string {
  const priorNotional = prior.notionalCostUsd ?? 0;
  const curNotional = cur.notionalCostUsd ?? 0;
  if (priorNotional <= 0 && curNotional <= 0) return "";
  return ` · ${usd(priorNotional)} → ${usd(curNotional)} estimated`;
}

/** The prompt-token clause of the comparison line: ` · 40.0k → 60.0k prompt tokens` plus, when
 * both windows reported a prompt and at least one side reported a cache read, the per-window
 * cache share clamped to that window's prompt total, and the same for the pre-edit share. Empty
 * when neither window reported a prompt, keeping a prompt-free window byte-identical to the
 * output/runs/commits/cost line. */
function promptComparisonCell(prior: ReportTotals, cur: ReportTotals): string {
  const priorPrompt = prior.promptTokens ?? 0;
  const curPrompt = cur.promptTokens ?? 0;
  if (priorPrompt <= 0 && curPrompt <= 0) return "";
  const clamped = (prompt: number, value: number | undefined): number =>
    value !== undefined && value > 0 && prompt > 0 ? Math.min(value, prompt) : 0;
  const priorCache = clamped(priorPrompt, prior.cacheReadTokens);
  const curCache = clamped(curPrompt, cur.cacheReadTokens);
  const priorPreEdit = clamped(priorPrompt, prior.preEditPromptTokens);
  const curPreEdit = clamped(curPrompt, cur.preEditPromptTokens);
  let cell = ` · ${compactTokens(priorPrompt)} → ${compactTokens(curPrompt)} prompt tokens`;
  if (priorPrompt > 0 && curPrompt > 0) {
    const pairs: string[] = [];
    if (priorCache > 0 || curCache > 0) {
      pairs.push(`${wholePercent(priorCache, priorPrompt)}% → ${wholePercent(curCache, curPrompt)}% cached`);
    }
    if (priorPreEdit > 0 || curPreEdit > 0) {
      pairs.push(`${wholePercent(priorPreEdit, priorPrompt)}% → ${wholePercent(curPreEdit, curPrompt)}% before first edit`);
    }
    if (pairs.length > 0) cell += ` (${pairs.join(" · ")})`;
  }
  return cell;
}

/** Runs / tokens / prompt-tokens / cost breakdowns by role. */
function pushSinceRoleLines(lines: string[], data: SinceReport): void {
  lines.push(rankedRoleLine("Runs by role", rankedRoleMap(data.runsByRole), String));
  // Same breakdown for token spend: ranked by tokens desc then name asc, zero-token roles
  // omitted — an all-zero window renders "-" like the other lines. Output tokens are the
  // resource the budget charges, so this is the line an operator reads to find which role's
  // prompt loop burned the window's tokens.
  pushRankedRoleLine(lines, "Tokens by role", rankedRoleMap(data.tokensByRole), compactTokens);
  // The prompt side of the same breakdown, straight after the output-token line: how many
  // prompt tokens each role sent and the share of them its backend served from cache — the
  // input side of the bill an operator cannot see from Tokens by role. Zero-prompt roles are
  // omitted, and an all-zero window renders "-" like the sibling lines.
  lines.push(
    promptTokensLine(
      rankedRoleMap(data.promptTokensByRole ?? {}),
      rankedRoleMap(data.cacheReadTokensByRole ?? {}),
      rankedRoleMap(data.preEditPromptTokensByRole ?? {}),
    ),
  );
  // Same breakdown for spend: ranked by spend desc then name asc, zero-spend roles omitted —
  // an all-zero window renders "-" like the runs line.
  pushRankedRoleLine(lines, "Cost by role", rankedRoleMap(data.costByRole), usd);
}

/** The provider cost lines and the per-model line, gated to the team report. */
function pushSinceProviderModelLines(lines: string[], data: SinceReport): void {
  // The same breakdown per PROVIDER (plans: per-provider spend), gated to the team report
  // like its day sibling. SinceReport.costByProvider is always present (empty when none), so
  // the zero-means-absent gate prints no line for a window with no provider spend.
  if (data.role === undefined) {
    pushCostAndNotionalLines(lines, () => rankedRoleMap(data.costByProvider), () => rankedRoleMap(data.notionalByProvider));
    // The same breakdown per MODEL (each run_start's agent-qualified selector — the model a
    // team mixing providers, per-role overrides and fallbacks actually ran on), gated to the
    // team report like the provider lines: a model is not a role, so a role-scoped window
    // omits it. SinceReport.runsByModel is always present, so a window with no modelled
    // start prints no line (keeping a model-less day's output unchanged), exactly as the
    // provider lines stay absent when no provider spent.
    pushPresentRankedLine(lines, "Runs by model", rankedRoleMap(data.runsByModel));
    // The error-class subset of the runs line above (the model twin of the role line).
    pushPresentRankedLine(lines, "Failed runs by model", rankedRoleMap(data.failedRunsByModel));
    // The token twin of the line above: each model's share of the window's output tokens
    // (each run's tokens attributed to the model its run_start named), beside the runs line
    // so a mixed team sees which exact selector burned the window's tokens. Gated to the
    // team report like the runs line; a window whose modelled runs reported no tokens
    // prints no line (zero means absent), and compactTokens formats it like Tokens by role.
    pushPresentRankedLine(lines, "Tokens by model", rankedRoleMap(data.tokensByModel), compactTokens);
    // The prompt twin of the token line above, gated the same way.
    const promptPairs = rankedRoleMap(data.promptTokensByModel ?? {});
    if (promptPairs.some(([, n]) => n > 0)) {
      lines.push(
        promptTokensLine(
          promptPairs,
          rankedRoleMap(data.cacheReadTokensByModel ?? {}),
          rankedRoleMap(data.preEditPromptTokensByModel ?? {}),
          "Prompt tokens by model",
        ),
      );
    }
    // The spend twins of the model lines above: each run's real and notional spend attributed
    // to the model it started on, beside the runs/tokens lines so a mixed team sees which
    // exact selector cost the window, not just its tokens. Gated to the team report like the
    // lines above; a window whose modelled runs spent nothing prints no line (zero means
    // absent), and usd formats it like Cost by role.
    pushCostAndNotionalLines(
      lines,
      () => rankedRoleMap(data.costByModel),
      () => rankedRoleMap(data.notionalByModel),
      { cost: "Cost by model", notional: "Estimated by model" },
    );
    // The cut-off twin of the model lines above, after Estimated by model, same zero-means-absent.
    pushPresentRankedLine(lines, "Cut-off runs by model", rankedRoleMap(data.cutOffRunsByModel));
    // The model twin of the role line below, after Cut-off runs by model, same zero-means-absent.
    pushPresentRankedLine(lines, "Self-check reverted runs by model", rankedRoleMap(data.selfCheckRevertedRunsByModel));
    // The per-model twin of the Compactions by role line below, same zero-means-absent.
    pushPresentRankedLine(lines, "Compactions by model", rankedRoleMap(data.compactionsByModel));
    // The per-model twin of the Checkpoint compactions by role line below, same zero-means-absent.
    pushPresentRankedLine(lines, "Checkpoint compactions by model", rankedRoleMap(data.checkpointCompactionsByModel));
  }
}

/** Main's red time and the test/merge culprits behind it, gated like the day sibling. */
function pushSinceMainRedLines(lines: string[], data: SinceReport): void {
  // Main's red wall-clock over the window (main's own, not any role's — a role-scoped
  // collector carries 0, so this never prints for a scoped window). Zero-absent: no line for
  // a window main was never red.
  if (data.mainRedMs > 0) lines.push(`**Main red:** ${spanLabel(data.mainRedMs)}`);
  // The same "what kept main red" detail named by failing test — which tests main's own red
  // checks named over the window. Team-only like main's red time, so a role-scoped window
  // omits it; zero-absent: no line when the window's red checks named no test.
  if (data.role === undefined) {
    pushPresentRankedLine(lines, "Main red by test", rankedRoleMap(data.mainRedByTest ?? {}));
    // The same "what kept main red" detail named by merge — the landed merges the watch's
    // own main_culprit events blamed, mirroring the failing-test line right above. Team-only
    // like main's red time and zero-absent: no line when the window blamed no merge.
    pushPresentRankedLine(lines, "Main red by merge", rankedRoleMap(data.mainRedByCulprit ?? {}));
  }
}

/** The review-friction and failed-run breakdowns by role. */
function pushSinceFrictionLines(lines: string[], data: SinceReport): void {
  // The same breakdown for review friction: rejections per role from review_rejected events;
  // a window with none renders "-" like the other lines. The post-merge line is the
  // afterMerge: true subset — rejections that reached an already-merged commit.
  pushRankedRoleLine(lines, "Rejections by role", rankedRoleMap(data.rejectionsByRole));
  pushRankedRoleLine(lines, "Post-merge rejections by role", rankedRoleMap(data.postMergeRejectionsByRole));
  pushPresentRankedLine(lines, "Dropped post-merge reviews by role", rankedRoleMap(data.droppedReviewsByRole ?? {}));
  pushRankedRoleLine(lines, "Revisions by role", rankedRoleMap(data.revisionsByRole));
  pushRankedRoleLine(lines, "Refusals by role", rankedRoleMap(data.refusalsByRole));
  // The window's compaction count per role, from each run_end's `compactions` field — the
  // --since twin of the day render's line, so a role whose sessions keep being rewritten over
  // several days is visible there too. Zero-means-absent like the day line: a window with no
  // compaction prints no line, so an older log's --since output is unchanged.
  pushPresentRankedLine(lines, "Compactions by role", rankedRoleMap(data.compactionsByRole));
  // The checkpoint-driven share of that total, from each run_end's `checkpointCompactions`
  // field — the --since twin of the day render's line. Pi backend only, and zero-means-absent
  // like the line above it, so an automatic-only window prints exactly what it printed before.
  pushPresentRankedLine(lines, "Checkpoint compactions by role", rankedRoleMap(data.checkpointCompactionsByRole));
  // The same breakdown for outright failures: error-class run_ends per role under the
  // digest's OUTCOME_CLASS — the runs that burned agent time and merged nothing without
  // going through review, which rejections/revisions would miss entirely. A window with
  // none renders "-" like the other lines.
  pushRankedRoleLine(lines, "Failed runs by role", rankedRoleMap(data.failedRunsByRole));
  pushPresentRankedLine(lines, "Cut-off runs by role", rankedRoleMap(data.cutOffRunsByRole ?? {}));
  pushPresentRankedLine(lines, "Self-check reverted runs by role", rankedRoleMap(data.selfCheckRevertedRunsByRole ?? {}));
  pushRankedRoleLine(lines, "Image reroutes by role", rankedRoleMap(data.imageReroutesByRole));
}

/** Deferred maintenance runs by reason code, gated to the team report. */
function pushSinceDeferralLines(lines: string[], data: SinceReport): void {
  // Deferred maintenance runs per reason code, the --since twin of the day render's line:
  // how many due maintenance runs stood down and why (backlog / no-work / plans-full).
  // Gated to the team report — a reason is not a role, so a role-scoped window omits it.
  // Zero-means-absent: a window with no deferral prints no line.
  if (data.role === undefined) {
    pushPresentRankedLine(lines, "Deferred runs by reason", rankedRoleMap(data.deferredByReason ?? {}));
  }
}

/** Commits by role and the merged/merge-failure split, gated to the team report. */
function pushSinceCommitLines(lines: string[], data: SinceReport): void {
  // The merged-commits split by base role, matching the day render's unfiltered line: the
  // window's totals.commits carries the count; this line says which role's commits it was.
  lines.push(rankedRoleLine("Commits by role", rankedRoleMap(data.commitsByRole), String));
  // The merged-outcomes split by base role, mirroring the day render's line: which roles'
  // changes reach main and which bounce off the gate (merge_failed). Gated to the team
  // report — a role-scoped window omits merge (ROLE_SCOPE_NOTE), so the per-role
  // attribution would contradict it. Zero-means-absent: the failures line prints only when
  // some role has one; a merge-free window renders `-` like the other lines.
  if (data.role === undefined) {
    lines.push(rankedRoleLine("Merged by role", rankedRoleMap(data.mergedByRole), String));
    pushPresentRankedLine(lines, "Merge failures by role", rankedRoleMap(data.mergeFailedByRole));
    // WHY the window's merges failed, from each merge_failed's result code — the day
    // report's reason twin of the role line above, so an operator can tell a review
    // rejection (fix the change) from a conflict/block (rebase) from a shutdown abort
    // (capacity). Ranked the same way (count desc then code asc), reason-free only.
    pushPresentRankedLine(lines, "Merge failures by reason", rankedRoleMap(data.mergeFailedByReason ?? {}));
  }
}

/** The GitHub-issues outcome tally, gated to the team report — the --since twin of the day
 * render's line after its merge block. */
function pushSinceGithubIssueLines(lines: string[], data: SinceReport): void {
  // What the team did about the issue tracker over the window: issues queued, closed by their
  // fix, declined, and lost upstream (the word `tumwater issues --lost` prints). Ranked count
  // desc then outcome asc, from the window map the collector folds — the same one fold and the
  // day series read, so the two windows cannot disagree (INV-R5). Gated to the team report: an
  // outcome has no role. Zero-means-absent: an issue-free window prints no line.
  if (data.role === undefined) {
    pushPresentRankedLine(lines, "GitHub issues by outcome", rankedRoleMap(data.githubIssuesByOutcome ?? {}));
  }
}

/** Cost/estimated per commit and the notional Estimated by role lines. */
function pushSinceCostLines(lines: string[], data: SinceReport): void {
  // Spend per merged commit, the --since twin of the day render's `Cost per commit:` line:
  // costByRole is keyed by role id (instances not folded, so `feature-2` joins `feature`),
  // commitsByRole is already base-role keyed. Prints for a spend-free window as `-` and for a
  // role-scoped window from its scoped maps, matching the day render.
  lines.push(costPerCommitLine("Cost per commit", costPerCommitPairsFrom(foldBaseRoles(data.costByRole), data.commitsByRole)));
  // Subscription spend is notional: its own line, only when the window has any — the same
  // conditional/filtered `usd` form the day render's "Estimated by role" uses.
  if (data.notionalByRole !== undefined) {
    pushRankedRoleLine(lines, "Estimated by role", rankedRoleMap(data.notionalByRole), usd);
    // The day render's `Estimated per commit:` twin, after `Estimated by role`, from the same
    // notionalByRole source folded to base roles and the base-keyed commitsByRole.
    lines.push(costPerCommitLine("Estimated per commit", costPerCommitPairsFrom(foldBaseRoles(data.notionalByRole), data.commitsByRole)));
  }
}

/** The trailing blank and the exactly-one coverage/backlog-omission note. */
function pushSinceCoverageLines(lines: string[], data: SinceReport): void {
  lines.push("");
  // Exactly one final line, chosen by the collector's coverage proof: either a hedged note
  // that stays true whenever it prints (the oldest retained event lies inside the window —
  // whether from rotation or a log born inside the window), or the one-time statement of the
  // backlog-tally omission. A flat "rotated out" claim would be false for a log that never
  // had the older events, so the wording names only what is provably the case. A role-scoped
  // report already states the omission in ROLE_SCOPE_NOTE, so it does not repeat the --days
  // pointer, which would imply a scoped day report shows the tallies it too omits.
  if (!data.coversFullWindow) lines.push(SPARSE_WINDOW_NOTE);
  else if (data.role === undefined)
    lines.push("backlog tallies (features done / bugs fixed / plans added / bugs filed) need the day report (--days)");
}
