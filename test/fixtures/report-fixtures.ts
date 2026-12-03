/** Fixtures for the report data shape (src/report/report-types.ts's `ReportData` / `ReportTotals`),
 * shared by the report test files so the all-zero window totals live in one place. */
import type { ReportData, ReportDay } from "../../src/report/report-types.js";

/** A fresh all-zero `ReportData["totals"]` — every required field zero, the optional fields
 * absent. Returned as a new object each call so a test mutating it cannot leak into another.
 * The report test files' one home of the all-zero window totals: gui-client-report.test.ts,
 * gui-report.test.ts and report.test.ts each build their stand-in days/ReportData with it. A
 * totals that also carries a real value (a window with spend, or an extra field such as
 * plansAdded / a conditional notionalCostUsd spread) is a value, not a stand-in, and stays an
 * inline literal. */
export function zeroReportTotals(): ReportData["totals"] {
  return {
    tokensOut: 0,
    runs: 0,
    commits: 0,
    costUsd: 0,
    featuresDone: 0,
    bugsFixed: 0,
    mergeRuns: 0,
    mergeTokens: 0,
    mergeCostUsd: 0,
  };
}

/** A stand-in report day with zeroed required fields plus any extra fields the test passes
 * through (a map under a test-specific key, a scalar, etc.). The `extra` fields land last so
 * a test can set a required field to a non-zero value. */
export function mkReportDay(date: string, extra: Partial<ReportDay> = {}): ReportDay {
  return {
    date,
    tokensOut: 0,
    runsByRole: {},
    costByRole: {},
    commits: 0,
    costUsd: 0,
    featuresDone: 0,
    bugsFixed: 0,
    ...extra,
  };
}

/** A `days`-day window of stand-in days — `from`/`to` follow the day count (the window is
 * always 2026-09-01 plus [0, days)), so `to` is derived from `days` rather than hardcoded to
 * one window length. Each call returns a fresh `totals` so a test mutating it cannot leak into
 * another; `series` is the caller's array. */
export function mkReport(series: ReportDay[], days: number): ReportData {
  const from = "2026-09-01";
  const to = new Date(Date.UTC(2026, 8, 1) + (days - 1) * 86_400_000).toISOString().slice(0, 10);
  return { days, from, to, series, totals: zeroReportTotals(), coversFullWindow: true };
}
