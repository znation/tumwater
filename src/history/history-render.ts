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

function renderSummaryTable(header: string, all: { label: string; row: HistorySummaryRow | HistoryModelSummaryRow }[]): string {
  const roleWidth = Math.max(...[header, ...all.map((r) => r.label)].map(displayWidth));
  const showNotional = all.some(({ row }) => (row.notionalCostUsd ?? 0) > 0);
  type Col = "runs" | "changes" | "none" | "cutoff" | "reverted" | "refused" | "problems" | "tokens" | "prompt" | "preedit" | "cached" | "peak" | "compactions" | "checkpoint" | "cost" | "notional" | "time";
  const baseCols: Col[] = ["runs", "changes", "none", "cutoff", "reverted", "refused", "problems", "tokens", "prompt", "preedit", "cached", "peak", "compactions", "checkpoint", "cost", "time"];
  const cols: Col[] = showNotional ? baseCols.flatMap((c) => (c === "time" ? ["notional", "time"] : [c])) : baseCols;
  const colLabel: Record<Col, string> = { runs: "runs", changes: "changes", none: "none", cutoff: "cut off", reverted: "self-check reverted", refused: "refused", problems: "problems", tokens: "tokens", prompt: "prompt tok", preedit: "pre-edit", cached: "cached", peak: "peak ctx", compactions: "compactions", checkpoint: "checkpoint compactions", cost: "cost", notional: "est. cost", time: "time" };
  const cell = (r: HistorySummaryRow | HistoryModelSummaryRow, c: Col): string =>
    c === "tokens"
      ? compactTokens(r.tokens)
      : c === "prompt"
        ? r.promptTokens === undefined
          ? "—"
          : compactTokens(r.promptTokens)
        : c === "preedit"
          ? r.preEditPromptTokens === undefined || r.promptTokens === undefined
            ? "—"
            : `${wholePercent(r.preEditPromptTokens, r.promptTokens)}%`
        : c === "cached"
          ? r.cacheReadTokens === undefined || r.promptTokens === undefined
            ? "—"
            : `${wholePercent(r.cacheReadTokens, r.promptTokens)}%`
        : c === "peak"
        ? r.peakContextTokens === undefined
          ? "—"
          : compactTokens(r.peakContextTokens)
        : c === "compactions"
          ? r.compactions === undefined
            ? "—"
            : String(r.compactions)
        : c === "checkpoint"
          ? r.checkpointCompactions === undefined
            ? "—"
            : String(r.checkpointCompactions)
        : c === "cost"
          ? usd(r.costUsd)
          : c === "notional"
            ? r.notionalCostUsd === undefined
              ? "—"
              : usd(r.notionalCostUsd)
            : c === "time"
              ? r.durationMs === undefined
                ? "—"
                : humanSeconds(r.durationMs / 1000)
              : c === "cutoff"
                ? r.cutOffRuns === undefined
                  ? "—"
                  : String(r.cutOffRuns)
                : c === "reverted"
                  ? r.selfCheckRevertedRuns === undefined
                    ? "—"
                    : String(r.selfCheckRevertedRuns)
                : String(c === "runs" ? r.runs : r[c]);
  const widths = cols.map((c) => Math.max(colLabel[c].length, ...all.map((r) => cell(r.row, c).length)));
  const line = (role: string, cells: string[], lastChange: string): string =>
    [padToWidth(role, roleWidth), ...cells.map((c, i) => c.padStart(widths[i] ?? 0)), lastChange].join("  ").trimEnd();
  return [
    line(header, cols.map((c) => colLabel[c]), "last change"),
    ...all.map(({ label, row }) => line(label, cols.map((c) => cell(row, c)), row.lastChangeTs === null ? "—" : formatTimestamp(row.lastChangeTs))),
  ].join("\n");
}
