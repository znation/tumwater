/** Rendering half of `tumwater history`: format a `RunRow[]`/summary — collected by
 * history-data.ts — into the aligned table or `--summary` text `cmdHistory` (history.ts)
 * prints. The sibling observing view report does the same (src/report/report.ts prints
 * src/report/report-render.ts's Markdown), and this split keeps the same separation
 * "what happened / how it prints" that report and failure draw: the command owns argument
 * parsing and stdout, this module owns column widths and cell wording. The rows themselves
 * live in history-data.ts because the grep haystack shares the row line. */
import { formatTimestamp, humanSeconds } from "../text/datetime.js";
import { roleLabel } from "../roles/role-labels.js";
import { displayWidth, padToWidth } from "../text/text-width.js";
import { compactTokens, usd, wholePercent } from "../text/format.js";
import { runRowCells, runRowLine, type HistoryModelSummaryRow, type HistorySummaryRow, type RunRow, type RunRowCells } from "./history-data.js";

/** Each RunRowCells column's measured width in terminal display columns. A mapped type on
 * purpose: adding a column to RunRowCells cannot leave it without a width. */
type RowWidths = { [K in keyof RunRowCells]: number };

/** Each column's width from its unpadded cell. Text cells measure terminal display columns
 * (displayWidth), not UTF-16 code units: a role name holding CJK or emoji renders two columns
 * per code point, and a code-unit padEnd lets that row's later columns drift right of its
 * ASCII neighbors. The run cell measures before its "#" prefix is added (the prefix rides
 * outside the pad), and duration is ASCII, so both take plain length. */
function widthsOf(cells: RunRowCells): RowWidths {
  return {
    role: displayWidth(cells.role),
    run: cells.run.length,
    result: displayWidth(cells.result),
    model: displayWidth(cells.model),
    duration: cells.duration.length,
    usage: displayWidth(cells.usage),
  };
}

/** The per-column maxima over every row the table shows — the widths derive from the rows
 * actually shown, so a single-row table has no padding gap. */
export function widestWidths(rows: RunRow[]): RowWidths {
  const widths = { role: 0, run: 0, result: 0, model: 0, duration: 0, usage: 0 };
  for (const row of rows) {
    const w = widthsOf(runRowCells(row));
    widths.role = Math.max(widths.role, w.role);
    widths.run = Math.max(widths.run, w.run);
    widths.result = Math.max(widths.result, w.result);
    widths.model = Math.max(widths.model, w.model);
    widths.duration = Math.max(widths.duration, w.duration);
    widths.usage = Math.max(widths.usage, w.usage);
  }
  return widths;
}

/** The column-wise maximum of two width sets: the running widths of a follow, which only grow. */
export function widenWidths(a: RowWidths, b: RowWidths): RowWidths {
  return {
    role: Math.max(a.role, b.role),
    run: Math.max(a.run, b.run),
    result: Math.max(a.result, b.result),
    model: Math.max(a.model, b.model),
    duration: Math.max(a.duration, b.duration),
    usage: Math.max(a.usage, b.usage),
  };
}

/** One aligned table line: fixed-width columns over the row set, then the free-text detail.
 * Every cell is padded to its column's width even when empty — usage is the one cell that can
 * be empty (a run with neither tokens nor cost), and dropping it would pull the detail left,
 * misaligning that row against its neighbors; runRowLine strips only the trailing pad. The
 * row's column order rides history-data.ts's runRowLine, shared with the grep haystack so the
 * two cannot disagree about which field sits where. */
export function renderRow(row: RunRow, widths: RowWidths): string {
  return runRowLine(row, (column, value) => padToWidth(value, widths[column]));
}

/** The `--summary` text: a header, one line per role, then the total line. The role column pads to
 * display width; each number column right-aligns under its header; the `time` column is the sum of
 * each role's run spans, `—` when none of the role's rows carried a span; the last column,
 * `last change`, is the newest change's timestamp (`—` when none) and is left-aligned, unpadded. */
export function renderSummary(summary: { roles: HistorySummaryRow[]; total: HistorySummaryRow }): string {
  return renderSummaryTable("role", [...summary.roles, summary.total].map((row) => ({ label: roleLabel(row.role), row })));
}

/** The `--summary --by model` text: renderSummary's table with one line per model (`(unknown)` for
 * the null bucket), then the total line. */
export function renderModelSummary(summary: { models: HistoryModelSummaryRow[]; total: HistorySummaryRow }): string {
  return renderSummaryTable("model", [
    ...summary.models.map((row) => ({ label: row.model ?? "(unknown)", row })),
    { label: "total", row: summary.total },
  ]);
}

/** The `--summary` table's single home of column order, labels and the absent-value text.
 * `SUMMARY_COLUMNS` lists every column in display order; `est. cost` is conditionally inserted
 * between `cost` and `time` when a row carries positive notional. `widths` and `line` read the
 * same table, so a column added here cannot drift from its label or its `—` fallback. */
function renderSummaryTable(header: string, all: { label: string; row: HistorySummaryRow | HistoryModelSummaryRow }[]): string {
  const roleWidth = Math.max(...[header, ...all.map((r) => r.label)].map(displayWidth));
  const showNotional = all.some(({ row }) => (row.notionalCostUsd ?? 0) > 0);
  type Col = "runs" | "changes" | "none" | "cutoff" | "reverted" | "highFriction" | "refused" | "problems" | "tokens" | "prompt" | "preedit" | "cached" | "peak" | "compactions" | "checkpoint" | "cost" | "notional" | "time" | "median";
  type Row = HistorySummaryRow | HistoryModelSummaryRow;
  const dashWhenAbsent = (value: string | undefined): string => value === undefined ? "—" : value;
  const countCell = (value: number | undefined): string => dashWhenAbsent(value === undefined ? undefined : String(value));
  const SUMMARY_COLUMNS: { key: Col; label: string; cell: (r: Row) => string }[] = [
    { key: "runs", label: "runs", cell: (r) => String(r.runs) },
    { key: "changes", label: "changes", cell: (r) => String(r.changes) },
    { key: "none", label: "none", cell: (r) => String(r.none) },
    { key: "cutoff", label: "cut off", cell: (r) => countCell(r.cutOffRuns) },
    { key: "reverted", label: "self-check reverted", cell: (r) => countCell(r.selfCheckRevertedRuns) },
    { key: "highFriction", label: "high friction", cell: (r) => countCell(r.highFrictionRuns) },
    { key: "refused", label: "refused", cell: (r) => String(r.refused) },
    { key: "problems", label: "problems", cell: (r) => String(r.problems) },
    { key: "tokens", label: "tokens", cell: (r) => compactTokens(r.tokens) },
    { key: "prompt", label: "prompt tok", cell: (r) => dashWhenAbsent(r.promptTokens === undefined ? undefined : compactTokens(r.promptTokens)) },
    { key: "preedit", label: "pre-edit", cell: (r) => dashWhenAbsent(r.preEditPromptTokens === undefined || r.promptTokens === undefined ? undefined : `${wholePercent(r.preEditPromptTokens, r.promptTokens)}%`) },
    { key: "cached", label: "cached", cell: (r) => dashWhenAbsent(r.cacheReadTokens === undefined || r.promptTokens === undefined ? undefined : `${wholePercent(r.cacheReadTokens, r.promptTokens)}%`) },
    { key: "peak", label: "peak ctx", cell: (r) => dashWhenAbsent(r.peakContextTokens === undefined ? undefined : compactTokens(r.peakContextTokens)) },
    { key: "compactions", label: "compactions", cell: (r) => countCell(r.compactions) },
    { key: "checkpoint", label: "checkpoint compactions", cell: (r) => countCell(r.checkpointCompactions) },
    { key: "cost", label: "cost", cell: (r) => usd(r.costUsd) },
    { key: "notional", label: "est. cost", cell: (r) => dashWhenAbsent(r.notionalCostUsd === undefined ? undefined : usd(r.notionalCostUsd)) },
    { key: "time", label: "time", cell: (r) => dashWhenAbsent(r.durationMs === undefined ? undefined : humanSeconds(r.durationMs / 1000)) },
    { key: "median", label: "median time", cell: (r) => dashWhenAbsent(r.medianDurationMs === undefined ? undefined : humanSeconds(r.medianDurationMs / 1000)) },
  ];
  // The est. cost column is conditional: shown only when a row carries positive notional,
  // inserted between `cost` and `time` exactly where baseCols.flatMap placed it.
  const baseCols = SUMMARY_COLUMNS.filter((c) => c.key !== "notional");
  const cols = showNotional ? baseCols.flatMap((c) => (c.key === "time" ? [SUMMARY_COLUMNS.find((x) => x.key === "notional")!, c] : [c])) : baseCols;
  const widths = cols.map((c) => Math.max(c.label.length, ...all.map(({ row }) => c.cell(row).length)));
  const line = (role: string, cells: string[], lastChange: string): string =>
    [padToWidth(role, roleWidth), ...cells.map((c, i) => c.padStart(widths[i] ?? 0)), lastChange].join("  ").trimEnd();
  return [
    line(header, cols.map((c) => c.label), "last change"),
    ...all.map(({ label, row }) => line(label, cols.map((c) => c.cell(row)), row.lastChangeTs === null ? "—" : formatTimestamp(row.lastChangeTs))),
  ].join("\n");
}
