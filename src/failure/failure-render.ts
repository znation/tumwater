/** Rendering half of the failure digest: turn a collected `FailureReportData` (failure-data.ts)
 * into the bounded Markdown the CLI's `--failures` report, the GUI failures tab, and the
 * selfcheck role's run evidence all print. Pure function of the data — no I/O, no clock
 * reads — so the byte bound argued at collection holds here unchanged. The selfcheck role's
 * evidence wrapper (selfcheckDigest, SELFCHECK_DIGEST_MS) lives in observer/selfcheck-digest.ts. */
import type { RunResult } from "../run/run-outcome.js";
import type { ClusterSection, FailureReportData, OutcomeRow } from "./failure-types.js";
import type { LossCause, SpendCell } from "./failure-time-spend.js";
import { agree, plural } from "../text/phrases.js";
import { shortSha, usd } from "../text/format.js";
import { HOUR_MS, clockHm, dayKey, dayLabel, monthDay, reportWindow } from "../text/datetime.js";
import { durationLabel, spanLabel, trailingWindowLine } from "../text/duration.js";
import { eventsRotationLabel } from "../events/events.js";
import { eventTypeLabel } from "../events/event-labels.js";
import { markdownTable, type ColumnAlign } from "../text/markdown.js";
import { rankCountEntries } from "../collections.js";
import { EVENTS_LOG_BASENAME } from "../paths.js";

/** A cluster's role list shows at most this many names before a "+N more" remainder. */
const ROLES_SHOWN = 4;

/** Each ranked `RunResult`'s display/column rank. Typed as a `Partial`, so a result added to
 * src/run/run-outcome.ts and not ranked here is not a compile error — the columns sort places
 * it after every ranked result, alphabetical among the unranked. The ranked order runs from
 * "made progress" through "did not" to the operator/shutdown outcomes. */
const RESULT_ORDER: Readonly<Partial<Record<RunResult, number>>> = {
  changed: 0,
  queued: 1,
  no_change: 2,
  refused: 3,
  skipped: 4,
  rejected: 5,
  review_error: 6,
  merge_conflict: 7,
  merge_blocked: 8,
  error: 10,
  quiet_killed: 11,
  aborted: 12,
  user_aborted: 13,
  withdrawn: 14,
};

/** The digest table's columns: every RunResult that at least one role logged in the window, ranked
 * by RESULT_ORDER (ties alphabetical), so the table's shape follows the window's evidence instead
 * of the whole fixed vocabulary — a team with no errors gets no error column. */
function columns(outcomes: OutcomeRow[]): RunResult[] {
  const present = new Set<RunResult>();
  for (const row of outcomes) {
    for (const k of Object.keys(row.counts)) present.add(k as RunResult);
  }
  // An unranked result sorts after every ranked one; the alphabetical tie-break then orders the
  // unranked among themselves (and can never see a NaN from a missing rank).
  return [...present].sort(
    (a, b) => (RESULT_ORDER[a] ?? Number.MAX_SAFE_INTEGER) - (RESULT_ORDER[b] ?? Number.MAX_SAFE_INTEGER) || a.localeCompare(b),
  );
}

/** A delta cell: `prev → cur`, with "—" on a side where the role had no runs (the "new role"
 * case for the preceding window), so an absence is never rendered as an infinite increase.
 * The displayed halves may be raw counts (stringified here) or pre-rendered rate strings —
 * the run-count halves exist only to decide the "—", not to be printed. */
function deltaCell(prevRuns: number, prev: string | number, runs: number, cur: string | number): string {
  return `${prevRuns === 0 ? "—" : prev} → ${runs === 0 ? "—" : cur}`;
}

/** The rejections column's cell. It cannot reuse deltaCell: a rejection is logged by the
 * merge slot, so its authoring run_end can fall in the other window — a role with a
 * rejection must show it even when its run count is 0. Presence is judged on the rejection
 * count itself (the role is "absent" from the column only with neither runs nor rejections). */
function rejectionCell(prevRuns: number, prevRejections: number, runs: number, rejections: number): string {
  const prev = prevRuns === 0 && prevRejections === 0 ? "—" : String(prevRejections);
  const cur = runs === 0 && rejections === 0 ? "—" : String(rejections);
  return `${prev} → ${cur}`;
}

/** A ratio as a whole percent — but whole-percent rounding must not erase a real
 * difference, the same argument spendCell makes for one-decimal hours: a nonzero ratio
 * below half a percent would render "0%" (a role that had an error read as error-free),
 * and a partial ratio above 99.5% would render "100%". In those two windows it keeps one
 * decimal, and if even that rounds away (`0.0%`/`100.0%`) it says `<0.1%`/`>99.9%` rather
 * than claim an impossible exactness. Every other ratio rounds to the nearest whole percent. */
function percent(part: number, whole: number): string {
  const pct = (100 * part) / whole;
  const rounded = Math.round(pct);
  // A nonzero ratio at the 0/100 edges must not round away to "0%"/"100%": both arms keep
  // one decimal the same way, so they share one helper — the two calls differ only in the
  // edge they guard ("0.0"/"<0.1%" vs "100.0"/">99.9%").
  if (rounded === 0 && part > 0) return edgePercent(pct, "0.0", "<0.1%");
  if (rounded === 100 && part < whole) return edgePercent(pct, "100.0", ">99.9%");
  return `${rounded}%`;
}

/** A near-edge one-decimal percent: `${n.d}%`, or the `edge` literal when even one decimal
 * rounds back to the edge (`"0.0"` → "<0.1%", `"100.0"` → ">99.9%"). Shared by percent's two
 * boundary windows so the formula cannot drift between them. */
function edgePercent(pct: number, edgeWhole: string, edge: string): string {
  const oneDecimal = pct.toFixed(1);
  return oneDecimal === edgeWhole ? edge : `${oneDecimal}%`;
}

/** An error rate as a whole percent, or "—" when the role ran no runs (an absence is not
 * a 0% rate, for the same reason deltaCell says "—"). */
function rate(errors: number, runs: number): string {
  if (runs === 0) return "—";
  return percent(errors, runs);
}

/** One time-and-spend cell: `x.x h · $y.yy`, or "—" when the role ended no run on that
 * class — an absence is not a zero cost, for the same reason the Deltas cells say "—".
 * Hours carry one decimal: the digest prices agent-hours, and whole-hour rounding would
 * erase the difference between ten 200-ms errors and one 30-minute timeout. */
function spendCell(cell: SpendCell): string {
  if (cell.runs === 0) return "—";
  return `${hoursPhrase(cell.ms)} · ${usd(cell.costUsd)}${estimatedSuffix(cell.notionalCostUsd)}${medianSuffix(cell.medianMs)}`;
}

/** ` · <duration> median` after the spend when the cell attested at least one span — never
 * added to the summed hours. */
function medianSuffix(medianMs: number | undefined): string {
  return medianMs !== undefined ? ` · ${spanLabel(medianMs)} median` : "";
}

/** The estimated-spend suffix (` · $0.42 est.`) — the per-run usage cell's `est.` voice,
 * empty when the figure is absent or non-positive, so an API-only cell keeps today's exact
 * text and only a present positive reading adds the suffix (a sub-cent sum rounds through
 * `usd` like every other amount). */
function estimatedSuffix(notional: number | undefined): string {
  return notional !== undefined && notional > 0 ? ` · ${usd(notional)} est.` : "";
}

/** A wall-clock span as agent-hours with one decimal — the digest's own time unit, distinct
 * from shortSpanPhrase's minutes-or-seconds (an event-feed phrase), because a summed 8-hour
 * timeout episode must not read as "480m". */
function hoursPhrase(ms: number): string {
  return `${(ms / HOUR_MS).toFixed(1)} h`;
}

/** Render the digest as bounded Markdown. Byte bound: for a given team the tables grow only with
 * the number of configured roles (fixed by config), the RESULT_ORDER vocabulary (fixed by
 * src/run/run-outcome.ts), and the time-and-spend section's LOSS_TOP loss-cause lines (fixed by
 * the cut), the merge-failure section's MERGE_FAILURE_TOP clusters (src/failure/failure-data.ts),
 * and every free string is capped — cluster examples at 120 chars (plus a `… (+N
 * chars)` cut marker when truncated, so a marked cut can never read as a complete message —
 * BUGS.md 2026-09-30), merged summaries at 100 under the same rule, a cluster's role list at 4
 * names plus a remainder count, and any role id sliced to 32 chars (config validation already
 * refuses longer custom-role ids, so the slice is a guard rather than the real bound). Cluster
 * counts are capped at top-N, and the Team state changes section is capped at STATE_CHANGE_TOP
 * lines with each payload at STATE_CHANGE_MAX and each free field at STATE_CHANGE_FIELD_MAX; the
 * merged list at MERGED_TOP lines, each capped section closing with one remainder line when its cut
 * dropped anything. Nothing here grows with how bad the window was: measured 6,017 bytes at the
 * CLI's default 14 days on the live team, and the worst-case byte-bound fixture in
 * test/failure-render.test.ts covers transition events too. Pure function of FailureReportData: no
 * I/O, no clock reads. */
export function renderFailureMarkdown(data: FailureReportData): string {
  const lines: string[] = [];
  pushDigestHeader(lines, data);
  pushStateChanges(lines, data);
  pushOutcomeTable(lines, data);
  pushFailedRunsByModel(lines, data);
  pushTimeAndSpend(lines, data);
  pushPromptStats(lines, data);
  pushPromptModelStats(lines, data);
  pushDeltas(lines, data);
  pushClusterSections(lines, data);
  pushMergedSection(lines, data);
  return lines.join("\n");
}

/** The digest's title, blank line, window line, optional role line, and evidence-state lines.
 * Computes the shared `bounded` const once and passes it to both helpers below — since both
 * read it, the since-vs-day split stays in one place. */
function pushDigestHeader(lines: string[], data: FailureReportData): void {
  lines.push("# tumwater failure digest");
  lines.push("");
  // The since shape prints the same sections as the day shape but labels its window as an
  // instant span (the wording renderSinceReportMarkdown uses); the day shape keeps its
  // day-window line. The evidence lines follow the same split so neither claims the other's
  // unit.
  const bounded = data.sinceMs !== undefined && data.untilMs !== undefined && data.toIso !== undefined;
  lines.push(digestWindowLine(data, bounded));
  if (data.role !== undefined) lines.push(`role: ${data.role}`);
  lines.push(...digestEvidenceLines(data, bounded));
}

/** The digest's window line with its shared run-count suffix: a bounded `--since`/`--until`
 * span, a trailing `--since`, or a calendar day. The since shape uses the instant-span wording
 * renderSinceReportMarkdown uses; the day shape keeps its `reportWindow` line. `bounded` is
 * the caller's const, computed once in `pushDigestHeader`. */
function digestWindowLine(data: FailureReportData, bounded: boolean): string {
  const window = bounded
    ? trailingWindowLine(data.sinceMs!, data.fromIso!, data.untilMs, data.toIso)
    : data.sinceMs !== undefined
      ? trailingWindowLine(data.sinceMs, data.fromIso!)
      : reportWindow(data.from, data.to, data.days, EVENTS_LOG_BASENAME, eventsRotationLabel());
  return `${window} · ${data.runs} runs`;
}

/** The digest's evidence-state lines — one when a state fires, none otherwise: a present-
 * but-unreadable feed, an empty log, a window that retained no events (its since-vs-day
 * wording follows the window line's `bounded` split), or a partial log. */
function digestEvidenceLines(data: FailureReportData, bounded: boolean): string[] {
  if (data.logState === "unreadable") return ["log unreadable — evidence missing"];
  if (data.emptyLog) return ["no events retained"];
  if (!data.hasEvents) {
    return [
      bounded
        ? `no events from ${durationLabel(data.sinceMs!)} to ${durationLabel(data.untilMs!)} ago`
        : data.sinceMs !== undefined
          ? `no events in the last ${durationLabel(data.sinceMs)}`
          : `no events in the last ${dayLabel(data.days)}`,
    ];
  }
  if (data.partial) return [`partial: retained log starts ${data.oldestEventDate ?? "?"}`];
  return [];
}

/** The causal frame before the counts: what the team DID in the window, so the reader can ask
 * whether the harness's response was right. Omitted entirely when the window held none. When
 * the newest-N cap cut the window's transitions, the remainder is named — a quiet window (no
 * line) and a truncated one must not look the same. */
function pushStateChanges(lines: string[], data: FailureReportData): void {
  if (data.stateChanges.length > 0) {
    lines.push("");
    // A scoped digest retitles the section: its transitions are the named role's, so the
    // team-wide "Team" claim would overreach.
    lines.push(data.role !== undefined ? "## State changes" : "## Team state changes");
    for (const s of data.stateChanges) {
      lines.push(`- ${stateChangeStamp(s.ts)} ${roleCell(s.role)} — ${s.description}`);
    }
    const hidden = data.stateChangesTotal - data.stateChanges.length;
    if (hidden > 0) lines.push(`+${hidden} older transitions hidden`);
  }
}

/** The outcome table: the column set derived from the window's evidence, then the role × result
 * table, or its placeholder when no run finished. */
function pushOutcomeTable(lines: string[], data: FailureReportData): void {
  const cols = columns(data.outcomes);
  lines.push("");
  lines.push("## Outcome by role");
  if (data.outcomes.length === 0) {
    lines.push("_no finished runs in the window_");
  } else {
    // markdownTable derives the separator from the header, so the two rows cannot disagree on
    // their cell count (the BUGS.md 2026-09-21 plain-text collapse). `---:` right-aligns the
    // counts.
    lines.push(
      ...markdownTable(
        ["role", ...cols.map(eventTypeLabel)],
        data.outcomes.map((row) => [
          roleCell(row.role),
          ...cols.map((c) => String(row.counts[c] ?? 0)),
        ]),
        ["left", ...cols.map((): ColumnAlign => "right")],
      ),
    );
  }
}

/** The model attribution beside the Outcome table: each model selector's error-class runs,
 * ranked by count descending and model ascending. Team digest only — a model is not a role,
 * so a role-scoped digest never carries the field and prints no line. The line lists every
 * model with a failing run, so it needs no remainder line; a digest whose error runs carry
 * no known start model leaves the field absent and prints nothing. */
function pushFailedRunsByModel(lines: string[], data: FailureReportData): void {
  if (data.failedRunsByModel === undefined) return;
  const ranked = rankCountEntries(Object.entries(data.failedRunsByModel)).filter(([, n]) => n > 0);
  if (ranked.length === 0) return;
  lines.push("");
  lines.push(`**Failed runs by model:** ${ranked.map(([m, n]) => `${m} — ${n}`).join(" · ")}`);
}

/** The same runs priced by what they cost, so a 30-minute timeout outranks ten 200-ms
 * errors that the Outcome table above weighs equally. Two parts: the role × class table of
 * hours and dollars, then the two loss rankings — by time, then by real plus estimated spend —
 * of the window's loss causes (an error cluster, a role's no_change total — the quiet loss no
 * cluster names, a review-rejected authoring span, a merge-conflict/merge-blocked authoring
 * span, a refused run's objection, a context cut-off (a run truncated at its model's ceiling,
 * a cost of length the harness resumes rather than quiet idleness), or discarded authoring the
 * pre-queue self-check's fix-up reverted whole).
 * Grows only with the role catalog (fixed by config) and the two LOSS_TOP cuts, so the byte
 * bound argued above holds. */
function pushTimeAndSpend(lines: string[], data: FailureReportData): void {
  lines.push("");
  lines.push("## Time and spend by outcome");
  if (data.timeSpend.length === 0) {
    lines.push("_no finished runs in the window_");
    return;
  }
  pushTimeSpendRows(lines, data);
  pushLossCauses(lines, data);
  pushLossCausesBySpend(lines, data);
}

/** The role × class table of hours and dollars. */
function pushTimeSpendRows(lines: string[], data: FailureReportData): void {
  lines.push(
    ...markdownTable(
      ["role", "merged", "no change", "error or blocked"],
      data.timeSpend.map((row) => [
        roleCell(row.role),
        spendCell(row.classes.merged),
        spendCell(row.classes.no_change),
        spendCell(row.classes.error),
      ]),
    ),
  );
}

/** One ranked loss cause's bullet line — the shared body of the by-time and by-spend sections,
 * which render the same cause fields and differ only in their heading, empty policy, and axis
 * label. */
function lossCauseLine(c: LossCause): string {
  return `- ${hoursPhrase(c.ms)} · ${usd(c.costUsd)}${estimatedSuffix(c.notionalCostUsd)} — ${plural(c.runs, "run")}: ${lossCauseText(c)}`;
}

/** A capped ranking's remainder marker, shared by the by-time and by-spend sections and marked
 * the way the cluster sections mark theirs: a capped ranking that stays silent reads as a
 * complete itemization of the window's loss (BUGS.md 2026-10-01). `axis` is the section's
 * label ("by time"/"by spend"). */
function lossRemainderLine(hidden: number, axis: string): string {
  const noun = agree(hidden, "cause", "causes");
  return `_+${hidden} more loss ${noun} ${axis} not listed_`;
}

/** The top loss causes by time, capped at the LOSS_TOP cut; a refused cause's text (and the
 * empty ranking's placeholder) lives in `lossCauseText`/`pushLossCauses` here. */
function pushLossCauses(lines: string[], data: FailureReportData): void {
  lines.push("");
  lines.push("**Top loss causes by time:**");
  if (data.lossCauses.length === 0) {
    lines.push("_no loss to rank_");
    return;
  }
  for (const c of data.lossCauses) {
    lines.push(lossCauseLine(c));
  }
  if (data.lossCausesHidden > 0) {
    lines.push(lossRemainderLine(data.lossCausesHidden, "by time"));
  }
}

/** The top loss causes by real plus estimated spend, capped at the same LOSS_TOP cut. Returns
 * without printing when no cause reports positive real or estimated spend, so a free team's
 * digest stays byte-identical to the by-time one. */
function pushLossCausesBySpend(lines: string[], data: FailureReportData): void {
  if (data.lossCausesBySpend.length === 0) return;
  const anySpent = data.lossCausesBySpend.some((c) => c.costUsd + (c.notionalCostUsd ?? 0) > 0);
  if (!anySpent) return;
  lines.push("");
  lines.push("**Top loss causes by spend:**");
  for (const c of data.lossCausesBySpend) {
    lines.push(lossCauseLine(c));
  }
  if (data.lossCausesBySpendHidden > 0) {
    lines.push(lossRemainderLine(data.lossCausesBySpendHidden, "by spend"));
  }
}

/** One loss cause's bullet text. */
function lossCauseText(c: LossCause): string {
  switch (c.kind) {
    case "no_change":
      return `no change on ${roleCell(c.roles[0] ?? "?")}`;
    case "review-rejected":
      return `review-rejected authoring on ${roleCell(c.roles[0] ?? "?")}${c.example ? ` — ${c.example}` : ""}`;
    case "refused":
      return `refused on ${roleCell(c.roles[0] ?? "?")}${c.example ? ` — ${c.example}` : ""}`;
    case "merge-conflict":
    case "merge-blocked":
      return `${c.kind} authoring on ${roleCell(c.roles[0] ?? "?")}${c.example ? ` — ${c.example}` : ""}`;
    case "cutoff":
      return `context cut-off on ${roleCell(c.roles[0] ?? "?")}`;
    case "self-check-reverted":
      return `self-check-reverted authoring on ${roleCell(c.roles[0] ?? "?")}`;
    default:
      return `${c.example} (${roleList(c.roles)})`;
  }
}

/** One prompt-stats line — the shared shape of the role and model tables' rows: the row's
 * label (a role cell or a start model), its median prompt tokens, the share of those sent
 * before the run's first edit, and the cache-read clause only when the row reported one. */
function promptStatLine(
  label: string,
  row: { medianPromptTokens: number; preEditShare: number; cacheReadShare?: number },
): string {
  const share = percent(row.preEditShare, 1);
  let line = `- ${label}: median ${row.medianPromptTokens} prompt tokens/run · ${share} before first edit`;
  if (row.cacheReadShare !== undefined) {
    line += ` · ${percent(row.cacheReadShare, 1)} cache reads`;
  }
  return line;
}

/** Prompt-token telemetry: the per-role median prompt
 * send and how much of the prompt budget goes out before a run's first edit, plus each
 * role's cache-read share of its prompt bill when some run reported cache reads. Omitted
 * entirely when no run_end in the window carries the fields, so old logs and their golden
 * digests render unchanged. */
function pushPromptStats(lines: string[], data: FailureReportData): void {
  if (data.promptStats.length === 0) return;
  lines.push("");
  lines.push("## Prompt tokens by role");
  for (const row of data.promptStats) {
    lines.push(promptStatLine(roleCell(row.role), row));
  }
}

/** The model twin of pushPromptStats: one line per start model, the heaviest first. Absent
 * (or empty) when the team digest carries no prompt-model rows, e.g. a role-scoped digest. */
function pushPromptModelStats(lines: string[], data: FailureReportData): void {
  if (data.promptStatsByModel === undefined || data.promptStatsByModel.length === 0) return;
  lines.push("");
  lines.push("## Prompt tokens by model");
  for (const row of data.promptStatsByModel) {
    lines.push(promptStatLine(row.model, row));
  }
}

/** The deltas table: this window's runs/rates vs the preceding one, or its placeholder. */
function pushDeltas(lines: string[], data: FailureReportData): void {
  lines.push("");
  lines.push(
    `## Deltas vs the preceding ${data.sinceMs !== undefined ? durationLabel(data.sinceMs - (data.untilMs ?? 0)) : dayLabel(data.days)}`,
  );
  if (data.deltas.length === 0) {
    lines.push("_no runs in either window_");
  } else {
    lines.push(
      ...markdownTable(
        ["role", "runs", "error rate", "stalls", "rejections"],
        data.deltas.map((d) => [
          roleCell(d.role),
          deltaCell(d.prevRuns, d.prevRuns, d.runs, d.runs),
          deltaCell(d.prevRuns, rate(d.prevErrors, d.prevRuns), d.runs, rate(d.errors, d.runs)),
          deltaCell(d.prevRuns, d.prevQuietKills, d.runs, d.quietKills),
          rejectionCell(d.prevRuns, d.prevRejections, d.runs, d.rejections),
        ]),
      ),
    );
  }
}

/** The five cluster sections in their current order, plus the post-merge-rejection line between
 * the review/rejection clusters and the merge-failure section. */
function pushClusterSections(lines: string[], data: FailureReportData): void {
  renderClusters(lines, "Top error clusters", data.errors, "run errors");
  renderClusters(lines, "Top warning clusters", data.warnings, "warnings");
  renderClusters(lines, "Top review failure clusters", data.reviewFailures, "review failures");
  renderClusters(lines, "Top rejection clusters", data.rejections, "rejections");
  if (data.postMergeRejections > 0) {
    lines.push(`_${plural(data.postMergeRejections, "post-merge rejection", "post-merge rejections")} — the commit already reached main, so it stays there with the reviewer's recorded reasons (never re-reviewed — Forward, never back)_`);
  }
  renderClusters(lines, "Merge failures", data.mergeFailures, "merge failures");
}

/** The merged list, with its remainder line when the newest-N cut dropped anything. */
function pushMergedSection(lines: string[], data: FailureReportData): void {
  lines.push("");
  lines.push("## Merged in the window");
  if (data.merged.length === 0) {
    lines.push("_nothing merged in the window_");
  } else {
    for (const c of data.merged) lines.push(`- ${shortSha(c.commit)} — ${c.summary}`);
    // Like the transitions' remainder line: a cut list says so, so a busy window's newest ten
    // are not mistaken for everything that merged.
    const hidden = data.mergedTotal - data.merged.length;
    if (hidden > 0) lines.push(`+${hidden} older merges not listed`);
  }
}

/** Push one "Top … clusters" section: each cluster as a `**N×** roles · first → last —
 * example` line (the collector supplies the order and the top-N cut), or a single `no <noun> in the
 * window` placeholder when the section is empty. */
function renderClusters(lines: string[], title: string, section: ClusterSection, noun: string): void {
  lines.push("");
  lines.push(`## ${title}`);
  if (section.clusters.length === 0) {
    lines.push(`_no ${noun} in the window_`);
    return;
  }
  for (const c of section.clusters) {
    lines.push(
      `- **${c.count}×** ${roleList(c.roles)} · ${monthDay(dayKey(c.firstSeen))} → ${monthDay(dayKey(c.lastSeen))} — ${c.example}`,
    );
  }
  // Mark the top-N cut the way roleList marks its own: a capped section that stays silent
  // reads as a full itemization, and an operator cross-checking the Deltas table above sees
  // counts this section never shows (BUGS.md 2026-09-22).
  const itemized = section.clusters.reduce((n, c) => n + c.count, 0);
  if (section.total > itemized) {
    const remaining = section.total - itemized;
    const clusters = agree(section.hiddenClusters, "cluster", "clusters");
    const noun1 = agree(remaining, noun.replace(/s$/, ""), noun);
    lines.push(`_+${section.hiddenClusters} more ${clusters} holding ${remaining} ${noun1}_`);
  }
}

/** The cluster's roles, capped so a team-wide cluster cannot blow the byte bound; the count of
 * the omitted remainder is kept so the cluster's reach stays legible. */
function roleList(roles: string[]): string {
  const shown = roles.slice(0, ROLES_SHOWN).map(roleCell).join(", ");
  const rest = roles.length - ROLES_SHOWN;
  return rest > 0 ? `${shown} +${rest} more` : shown;
}

/** Config validation caps custom-role ids at 32 chars; this slice keeps the render's byte bound
 * true even for a hand-edited state file or a future catalog id. */
function roleCell(role: string): string {
  return role.slice(0, 32);
}

/** A transition line's local `MM-DD HH:MM` stamp — the year is redundant inside the window and
 * the seconds add bytes without adding causality. */
function stateChangeStamp(ts: number): string {
  return `${monthDay(dayKey(ts))} ${clockHm(ts)}`;
}
