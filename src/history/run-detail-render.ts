/** Rendering half of `tumwater history <role> <n>`: one completed run's full event block
 * printed as a short summary header followed by the run's events through the shared
 * formatEvent, plus the pinned-commit stat/patch and the --transcript text. The payload
 * itself is collected by run-detail-data.ts (the collector-in-core convention beside
 * history-data.ts / history.ts), the CLI command and not-found wording live in run-detail.ts;
 * this module renders the shared payload for both the terminal and the GUI's pre-rendered
 * /api/run, so the CLI and the browser cannot drift on one run's block. Read-only over the
 * event log, stdout only. */
import type { RunDetail } from "./run-detail-data.js";
import { runCommitSha } from "./run-detail-data.js";
import { formatEvent } from "../events/event-format.js";
import { eventTypeLabel } from "../events/event-labels.js";
import { roleLabel } from "../roles/role-labels.js";
import { shortSpanPhrase, firstReason, plural } from "../text/phrases.js";
import { shortSha, contextShareLabel, compactTokens, wholePercent } from "../text/format.js";
import { piLogPath } from "../paths.js";
import { readRunTranscript } from "../ui/transcript-run.js";
import { gitTry } from "../git/git-run.js";

/** The `git show --stat` summary or full `--patch` of a run's pinned commit. The sha is the
 * authored commit the run pinned: a merge that rebased gives main a different sha with the
 * same changes, so this describes what the run changed. */
async function runCommitShow(root: string, sha: string | null, what: "--stat" | "--patch"): Promise<string> {
  if (sha === null) return "(no commit: this run sent nothing to merge)";
  const out = await gitTry(root, "show", what, "--format=", sha);
  if (out === null) return `(commit ${shortSha(sha)} is not in this repository)`;
  return out.trimEnd();
}

/** The pinned commit's stat text for a run, shared by `run --stat` and GET /api/run so both
 * apply one rule for the sha and the "(no commit …)" / "(commit … is not in this repository)"
 * texts. */
export function runDetailStat(root: string, d: RunDetail): Promise<string> {
  return runCommitShow(root, runCommitSha(d), "--stat");
}

/** The pinned commit's full patch for a run, for `history --patch`. Like runDetailStat it
 * shows the commit the run pinned (runCommitSha), not the `merged as` sha, so the stat and
 * the patch describe the same commit; the placeholder texts are the stat's. GET /api/run is its
 * second caller (the dashboard's "Show patch" button). */
export function runDetailPatch(root: string, d: RunDetail): Promise<string> {
  return runCommitShow(root, runCommitSha(d), "--patch");
}

/** The run's result cell, always present: the outcome label when the run finished, the
 * in-flight/unpaired marker when it has not. Owns the first summary cell. */
function runResultCell(d: RunDetail): string {
  if (d.endTs === null) return d.startTs === null ? "unpaired" : "in flight";
  return d.result ? eventTypeLabel(d.result) : "?";
}

/** The run's cut-off cell, the ceiling-truncation marker straight after the result cell. It
 * only rides a completed end (cutOff is set from the run_end), so it can never follow in
 * flight/unpaired. */
function runCutOffCell(d: RunDetail): string | null {
  // The ceiling-truncation marker, straight after the result cell. It only rides a
  // completed end (cutOff is set from the run_end), so it can never follow in flight/unpaired.
  if (d.cutOff !== true) return null;
  return "cut off at the context ceiling";
}

/** The run's self-check-reverted cell, the marker for a run whose pre-queue self-check's
 * one-turn fix-up reverted the whole change. It only rides a completed end (the flag is set
 * from the run_end), so it can never follow in flight/unpaired. */
function runSelfCheckRevertedCell(d: RunDetail): string | null {
  if (d.selfCheckReverted !== true) return null;
  return "change reverted by the pre-queue self-check";
}

/** The run's duration cell. */
function runDurationCell(d: RunDetail): string | null {
  if (d.durationMs === null) return null;
  return shortSpanPhrase(d.durationMs);
}

/** The run's usage cell. */
function runUsageCell(d: RunDetail): string | null {
  if (d.usage === "") return null;
  return d.usage;
}

/** The run's prompt cell: the prompt-token total and the share the backend served from cache,
 * the input side a cost-only header hides. The `${n}% cached` wording and rounding are the
 * usage report's `Prompt tokens by role` share; a run with prompt tokens but no cache reads
 * shows no parenthetical, and a run that reported neither keeps today's header byte-identical
 * (the omit-when-zero convention). */
function runPromptCell(d: RunDetail): string | null {
  // The run's prompt-token total and the share the backend served from cache, the input
  // side a cost-only header hides. The `${n}% cached` wording and rounding are the usage
  // report's `Prompt tokens by role` share; a run with prompt tokens but no cache reads
  // shows no parenthetical, and a run that reported neither keeps today's header
  // byte-identical (the omit-when-zero convention).
  const prompt = d.promptTokens ?? 0;
  const cached = Math.min(d.cacheReadTokens ?? 0, prompt);
  if (prompt <= 0) return null;
  return cached > 0 ? `prompt ${compactTokens(prompt)} tok (${wholePercent(cached, prompt)}% cached)` : `prompt ${compactTokens(prompt)} tok`;
}

/** The run's pre-edit prompt-token share, the `… before first edit` signal a cost-only header
 * hides: how much of the prompt budget went out before the run made its first edit. Clamped
 * to the total (run-detail-data.ts), written after the prompt cell and before the
 * peak-context cell; a run that reported no pre-edit reading — and an in-flight run — keeps
 * today's header byte-identical. */
function runPreEditCell(d: RunDetail): string | null {
  // The run's pre-edit prompt-token share, the `… before first edit` signal a cost-only
  // header hides: how much of the prompt budget went out before the run made its first
  // edit. Clamped to the total (run-detail-data.ts), written after the prompt cell and
  // before the peak-context cell; a run that reported no pre-edit reading — and an
  // in-flight run — keeps today's header byte-identical.
  const prompt = d.promptTokens ?? 0;
  const preEdit = Math.min(d.preEditPromptTokens ?? 0, prompt);
  if (preEdit <= 0) return null;
  return `pre-edit ${compactTokens(preEdit)} tok`;
}

/** The run's peak-context cell against the seam's declared window, the one header every surface
 * renders. Omitted when the run reported no peak (byte-identical to today's header). */
function runPeakContextCell(d: RunDetail): string | null {
  // The run's peak context against the seam's declared window, the one header every surface
  // renders. Omitted when the run reported no peak (byte-identical to today's header).
  if ((d.peakContextTokens ?? 0) <= 0) return null;
  return `peak ctx ${contextShareLabel(d.peakContextTokens ?? 0, d.contextWindow)}`;
}

/** The run's compaction cell: how many completed compactions the session wrote, and, when any
 * were the operator's own checkpoints', that share. Omitted when the run reported none
 * (byte-identical to today's header). */
function runCompactionCell(d: RunDetail): string | null {
  const compactions = d.compactions ?? 0;
  if (compactions <= 0) return null;
  const checkpoint = d.checkpointCompactions ?? 0;
  return checkpoint > 0 ? `compactions ${compactions} (${checkpoint} checkpoint-driven)` : `compactions ${compactions}`;
}

/** The run's billing cell: the mode the backend reported (`billing subscription` / `billing API`),
 * omitted when the run reported none. The model cell already names the backend-qualified selector,
 * so the cell does not repeat the agent. */
function runBillingCell(d: RunDetail): string | null {
  if (d.billing === undefined) return null;
  return d.billing === "subscription" ? "billing subscription" : "billing API";
}

/** The run's model cell, the model the run started on. */
function runModelCell(d: RunDetail): string | null {
  if (d.model === null) return null;
  return d.model;
}

/** The summary cells in today's push order — result, cut-off, self-check-reverted,
 * duration, usage, billing,
 * prompt, pre-edit, peak-context, compactions, model — each present only
 * when its guard omits nothing. */
function runSummaryCells(d: RunDetail): string[] {
  return [runResultCell(d), runCutOffCell(d), runSelfCheckRevertedCell(d), runDurationCell(d), runUsageCell(d), runBillingCell(d), runPromptCell(d), runPreEditCell(d), runPeakContextCell(d), runCompactionCell(d), runModelCell(d)].filter((cell): cell is string => cell !== null);
}

/** The post-merge review cell: the live queue entry's state for the run's landed commit, so
 * one run's header names a turned-back or stuck review without checking `tumwater reviews`
 * by hand. Absent when the queue holds no entry for it. */
function postReviewCell(d: RunDetail): string | null {
  if (d.postReview === undefined) return null;
  const { state, failures, reasons, fixed } = d.postReview;
  if (state === "waiting") return "post-merge review pending";
  if (state === "failing") return `post-merge review failing (${plural(failures, "failed review run")})`;
  if (state === "rejected") return reasons.length > 0 ? `post-merge review rejected — ${firstReason(reasons)}` : "post-merge review rejected";
  return `post-merge review fixed as ${shortSha(fixed)}`;
}

/** The header's ` · `-separated suffix cells after the summary: the pinned commit, `merged
 * as`, end-of-run landing latency, the deliberate-revert verdict, and the post-merge review. */
function runHeaderSuffixCells(d: RunDetail): string[] {
  const sha = runCommitSha(d);
  const cells: string[] = [];
  if (sha !== null) cells.push(`commit ${shortSha(sha)}`);
  if (d.mergedSha !== null && d.mergedSha !== sha) cells.push(`merged as ${shortSha(d.mergedSha)}`);
  // The end-of-run → on-main landing latency, the per-change twin of the day report's `Merge
  // wait median`. shortSpanPhrase is the duration cell's renderer, so both spans read alike; a
  // run without the field (rejected/failed merge, in flight, landing rotated out, no-op
  // fast-forward) keeps today's header byte-identical.
  if (d.mergeAfterRunMs !== undefined) cells.push(`merged ${shortSpanPhrase(d.mergeAfterRunMs)} after the run`);
  if (d.reverted !== null) {
    cells.push(`reverted ${shortSha(d.reverted.sha)} (by operator)`); // vocabulary-ok: the deliberate-revert writer this header names
  }
  const review = postReviewCell(d);
  if (review !== null) cells.push(review);
  return cells;
}

/** The trail lines: the run's events through the shared formatEvent, with the merge outcome
 * line placed before the first event when it predates it (a leftover-recovery run) and after
 * the last otherwise, keeping the trail in time order. */
function runTrailLines(d: RunDetail): string[] {
  const trail = d.events.map(formatEvent);
  if (d.merge !== null) {
    const first = d.events[0];
    if (first !== undefined && d.merge.ts < first.ts) trail.unshift(formatEvent(d.merge));
    else trail.push(formatEvent(d.merge));
  }
  return trail;
}

/** The human view of a RunDetail: one summary line assembled from the per-cell and
 * per-trail-step helpers — the result (or in-flight/unpaired marker), cut-off,
 * self-check-reverted, duration,
 * usage, billing, prompt, pre-edit, peak-context and model cells, then the
 * committed sha, `merged as`,
 * merge-latency and reverted suffix cells — and each event through formatEvent. A queued run
 * whose merge has finished shows that verdict in the header and ends with the merge's outcome
 * line; a leftover-recovery run's verdict is the failed attempt it re-queued
 * (resolveQueuedResult), logged before the run began, so that outcome line leads the trail
 * instead — the trail stays in time order. */
export function renderRunDetail(d: RunDetail): string {
  const header = [`${roleLabel(d.role)} run #${d.run} — ${runSummaryCells(d).join(" · ")}`, ...runHeaderSuffixCells(d)].join(" · ");
  return [header, ...runTrailLines(d)].join("\n");
}

/** The transcript block of `--transcript`: the rendered lines of the agent runs that started in the
 * run's window, or `found: []` plus the `note` the text view prints in their place. The
 * dashboard's `/api/run?transcript` serves the same text. */
export function runTranscriptLines(
  root: string,
  role: string,
  runNumber: number,
  detail: RunDetail,
  opts: { includePrompts?: boolean; grep?: string } = {},
): { found: string[]; note: string } {
  if (detail.startTs === null) {
    return { found: [], note: `(no transcript: run ${runNumber}'s start rotated out of the event log)` };
  }
  return {
    found: readRunTranscript(piLogPath(root, role), detail.startTs, detail.endTs, {
      includePrompts: opts.includePrompts,
      grep: opts.grep?.toLowerCase(),
    }),
    note:
      opts.grep !== undefined
        ? `(no transcript entries matching "${opts.grep}" in ${role} run ${runNumber})`
        : `(no transcript for ${role} run ${runNumber}: rotated out of .tumwater/log/${role}.pi.jsonl, or the run started no agent)`,
  };
}
