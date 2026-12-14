/** Collection half of `tumwater history`: read the event log and distill the last N completed
 * runs into RunRow — one row per run, newest first, with the paired duration and the raw
 * usage numbers. The Markdown/table rendering of this data lives in history.ts, a pure
 * function of it; the split mirrors the usage report's (src/report/report-data.ts /
 * src/report/report-render.ts) and keeps "what happened" (run pairing, role filtering,
 * scan windows) apart from "how it prints" (column widths, terminal display padding),
 * which change for different reasons — and keeps core data collection out of the
 * presentation layer, so a core consumer (as the GUI's /api/history already is) never
 * forces a core→ui import. */
import { eventRole, eventRun, eventUsage, readEvents, runSpanMs, runStartMap, runStartModel, runStartModelMap } from "../events/event-read.js";
import type { HarnessEvent } from "../events/events.js";
import { readEventsSinceJoined } from "../events/event-window.js";
import { formatTimestamp, HOUR_MS } from "../text/datetime.js";
import { eventTypeLabel } from "../events/event-labels.js";
import { roleLabel } from "../roles/role-labels.js";
import { roleInScope } from "../roles/runner-ids.js";
import { asList, squash, textOr } from "../text/text.js";
import { shortSpanPhrase } from "../text/phrases.js";
import { outcomeText, runUsageText } from "../events/event-format.js";
import { compareCodeUnits, lowerMedian } from "../collections.js";
import { bucketMergeEvents, resolveQueuedResult } from "./history-queued.js";
import { nonNegativeNumber } from "../files/json-object.js";

/** `history`'s default row count and ceiling. The default shows a working hour of a quiet
 * team; the ceiling bounds how much log one ask re-reads — more rows only re-read more log
 * with no added signal, so an explicit flag above it fails fast (the report's --days pattern). */
export const HISTORY_DEFAULT_RUNS = 20;
/** Upper bound for `history -n <count>`: the ceiling of how many rows one ask can re-read. */
export const HISTORY_MAX_RUNS = 200;

/** The outcome classes `tumwater history --result` and the dashboard's History filter both
 * speak: Changes (the run merged or queued work), No change (it did nothing on purpose, or
 * the operator aborted it), Refused (a run that deliberately declined its entry), Problems
 * (everything else, e.g. error/rejected). The one canonical
 * rule; the browser's copy in gui-client-history.ts is pinned to it by
 * test/gui-client-history.test.ts, so the two cannot drift. */
export const HISTORY_RESULT_CLASSES = ["changes", "none", "refused", "problems"] as const;

/** One outcome class, derived from the list above so the two cannot disagree. */
export type HistoryResultClass = (typeof HISTORY_RESULT_CLASSES)[number];

/** The spelling each class has on `--result`: `changes` reads `merged`. */
export const HISTORY_RESULT_FLAG_NAMES: Readonly<Record<HistoryResultClass, string>> = { changes: "merged", none: "none", refused: "refused", problems: "problems" };

/** Parse a `--result` value: a flag name, or a class name (so `changes` stays a hidden alias). */
export function parseHistoryResultClass(raw: string): HistoryResultClass | null {
  return HISTORY_RESULT_CLASSES.find((c) => raw === c || raw === HISTORY_RESULT_FLAG_NAMES[c]) ?? null;
}

/** Which outcome class a run result falls in (the HISTORY_RESULT_CLASSES rule): `changed` and
 * `queued` are `changes`; `no_change`, `skipped`, and `user_aborted` are `none`; `refused` is
 * `refused`; every other result is `problems`. Pure; the canonical home the dashboard's
 * client-side filter mirrors. */
export function historyClass(result: string): HistoryResultClass {
  if (result === "changed" || result === "queued") return "changes";
  if (result === "no_change" || result === "skipped" || result === "user_aborted") return "none";
  if (result === "refused") return "refused";
  return "problems";
}

/** One role's run tally by outcome class (the HISTORY_RESULT_CLASSES buckets); `runs` is their
 * sum. `lastChangeTs` is the newest changes-class row's `ts`, or null when the role had none among
 * the rows. The `total` line of a summary uses the role name "total". */
export interface HistorySummaryRow {
  role: string;
  runs: number;
  changes: number;
  none: number;
  refused: number;
  problems: number;
  tokens: number;
  costUsd: number;
  /** The largest `peakContextTokens` among the summarized rows — a max, not a sum (a role
   * group has no one declared window to divide by, the same reason the status table's totals
   * row shows an absolute max). Optional and zero-absent like the event's own
   * omit-when-zero convention: the key appears only when at least one contributing row
   * carried a peak, so a group whose rows reported none keeps today's exact JSON shape. */
  peakContextTokens?: number;
  /** The sum of the summarized rows' `durationMs` (ms of agent wall-clock those runs consumed).
   * Optional and zero-absent, like the report's summable fields: the key appears only when at
   * least one contributing row carried a timed span, so an untimed window keeps today's exact
   * JSON shape. Absent for a role whose rows all carried a null span (their starts sat outside
   * the scanned window). */
  durationMs?: number;
  /** The lower median of the group's non-null `RunRow.durationMs` spans (the same `lowerMedian`
   * the day report's medians use). Optional and zero-absent like `durationMs`: the key appears only
   * when at least one contributing row carried a span, so a group whose rows are all untimed keeps
   * the absent-key shape. A zero is a real span (an instant run prints `0s`). */
  medianDurationMs?: number;
  /** Count of the group's rows with `cutOff: true` (truncated at the model's context
   * ceiling). Optional and zero-absent like the sibling optional fields: the key appears only
   * when at least one contributing row carried the flag, so a group with none keeps today's
   * exact JSON shape. Counted in `none` as well — this column only names the subset. */
  cutOffRuns?: number;
  /** Count of the group's rows with `selfCheckReverted: true` (the pre-queue self-check's
   * one-turn fix-up reverted the whole change). Optional and zero-absent like the sibling
   * optional fields: the key appears only when at least one contributing row carried the flag,
   * so a group with none keeps today's exact JSON shape. Counted in `none` as well — this
   * column only names the subset. */
  selfCheckRevertedRuns?: number;
  /** Count of the group's rows with `highFriction: true` (the run's authoring burned past
   * both thrash thresholds — turns and wall clock). Optional and zero-absent like the sibling
   * optional fields: the key appears only when at least one contributing row carried the flag,
   * so a group with none keeps today's exact JSON shape. Counted in `changes` as well — this
   * column only names the subset (the flag rides a changed run). */
  highFrictionRuns?: number;
  /** The sum of the summarized rows' `compactions`. Unlike `peakContextTokens`, a sum: each
   * run's completed-session-compaction count is a count, not a peak. Optional and
   * positive-only like the sibling summable fields: the key appears only when at least one
   * contributing row carried a positive count, so a group with none keeps today's exact JSON
   * shape. */
  compactions?: number;
  /** The sum of the summarized rows' `checkpointCompactions`, each already clamped to that
   * row's `compactions`, positive-only and zero-absent like the sibling summable fields. */
  checkpointCompactions?: number;
  /** The sum of the summarized rows' `promptTokens`, positive-only like the sibling summable
   * fields: the key appears only when at least one contributing row carried a positive prompt
   * total, so a group whose rows reported none keeps today's exact JSON shape. */
  promptTokens?: number;
  /** The sum of the summarized rows' `preEditPromptTokens`, positive-only like the sibling
   * summable fields. */
  preEditPromptTokens?: number;
  /** The sum of the summarized rows' `cacheReadTokens`, also clamped per-row to the row's
   * `promptTokens`, positive-only like the sibling summable fields. */
  cacheReadTokens?: number;
  /** The sum of the summarized rows' `notionalCostUsd` (the subscription-equivalent API spend),
   * positive-only like the sibling optional fields: the key appears only when at least one
   * contributing row carried a notional, so a group whose rows reported none keeps today's
   * exact JSON shape. */
  notionalCostUsd?: number;
  lastChangeTs: number | null;
}

/** Tally rows into groups by `keyOf`, each row counted once; the key lands in the group row's
 * `role` field. Groups come back in plain string order (not localeCompare) so the order is
 * deterministic; `total` sums every row. Pure. */
function tallyRows(rows: RunRow[], keyOf: (row: RunRow) => string): { groups: HistorySummaryRow[]; total: HistorySummaryRow } {
  const blank = (role: string): HistorySummaryRow => ({ role, runs: 0, changes: 0, none: 0, refused: 0, problems: 0, tokens: 0, costUsd: 0, lastChangeTs: null });
  const byKey = new Map<string, HistorySummaryRow>();
  const spansByKey = new Map<string, number[]>();
  const totalSpans: number[] = [];
  const total = blank("total");
  for (const row of rows) {
    const key = keyOf(row);
    let entry = byKey.get(key);
    if (!entry) byKey.set(key, (entry = blank(key)));
    const cls = historyClass(row.result);
    for (const t of [entry, total]) {
      t.runs += 1;
      t[cls] += 1;
      t.tokens += row.tokens;
      t.costUsd += row.costUsd;
      if (row.durationMs !== null) t.durationMs = (t.durationMs ?? 0) + row.durationMs;
      if (row.durationMs !== null) {
        (spansByKey.get(key) ?? spansByKey.set(key, []).get(key)!).push(row.durationMs);
        totalSpans.push(row.durationMs);
      }
      if (row.peakContextTokens !== undefined) t.peakContextTokens = Math.max(t.peakContextTokens ?? 0, row.peakContextTokens);
      if (row.cutOff === true) t.cutOffRuns = (t.cutOffRuns ?? 0) + 1;
      if (row.selfCheckReverted === true) t.selfCheckRevertedRuns = (t.selfCheckRevertedRuns ?? 0) + 1;
      if (row.highFriction === true) t.highFrictionRuns = (t.highFrictionRuns ?? 0) + 1;
      if (row.notionalCostUsd !== undefined) t.notionalCostUsd = (t.notionalCostUsd ?? 0) + row.notionalCostUsd;
      if (row.compactions !== undefined) t.compactions = (t.compactions ?? 0) + row.compactions;
      if (row.checkpointCompactions !== undefined) t.checkpointCompactions = (t.checkpointCompactions ?? 0) + row.checkpointCompactions;
      if (row.promptTokens !== undefined) t.promptTokens = (t.promptTokens ?? 0) + row.promptTokens;
      if (row.preEditPromptTokens !== undefined) t.preEditPromptTokens = (t.preEditPromptTokens ?? 0) + row.preEditPromptTokens;
      if (row.cacheReadTokens !== undefined) t.cacheReadTokens = (t.cacheReadTokens ?? 0) + row.cacheReadTokens;
      if (cls === "changes") t.lastChangeTs = Math.max(t.lastChangeTs ?? row.ts, row.ts);
    }
  }
  for (const [key, spans] of spansByKey) {
    const entry = byKey.get(key)!;
    if (spans.length > 0) entry.medianDurationMs = lowerMedian(spans);
  }
  if (totalSpans.length > 0) total.medianDurationMs = lowerMedian(totalSpans);
  const groups = [...byKey.values()].sort((a, b) => compareCodeUnits(a.role, b.role));
  return { groups, total };
}

/** Tally rows per role by historyClass, each row counted once. Roles come back in plain string
 * order (not localeCompare) so the order is deterministic; `total` sums every role. Pure. */
export function summarizeRunRows(rows: RunRow[]): { roles: HistorySummaryRow[]; total: HistorySummaryRow } {
  const { groups, total } = tallyRows(rows, (r) => r.role);
  return { roles: groups, total };
}

/** What `history --summary --by` accepts: the default per-role grouping or per-model. */
export const HISTORY_SUMMARY_GROUPS = ["role", "model"] as const;

/** One model's tally: HistorySummaryRow's counts keyed by `model` instead of `role`. `null`
 * is the bucket of rows with no model (their start sat outside the scanned window or carried
 * none). */
export type HistoryModelSummaryRow = Omit<HistorySummaryRow, "role"> & { model: string | null };

/** Sentinel group key for rows whose model is null; no model selector can equal it. */
const NO_MODEL_KEY = "\u0000";

/** summarizeRunRows grouped by the model each run started on instead of by role. Models come back
 * in plain string order with the null bucket last; `total` equals summarizeRunRows's. Pure. */
export function summarizeRunRowsByModel(rows: RunRow[]): { models: HistoryModelSummaryRow[]; total: HistorySummaryRow } {
  const { groups, total } = tallyRows(rows, (r) => r.model ?? NO_MODEL_KEY);
  const models = groups.map(({ role, ...counts }): HistoryModelSummaryRow => ({ model: role === NO_MODEL_KEY ? null : role, ...counts }));
  models.sort((a, b) => (a.model === null ? 1 : b.model === null ? -1 : compareCodeUnits(a.model, b.model)));
  return { models, total };
}

/** How much of a run's summary or error a row keeps. Long enough to name the work, short
 * enough that the row stays one terminal line next to its other columns. */
const DETAIL_MAX = 72;

/** The hard ceiling on one ask's scan window (events, not rows): the growth loop below
 * re-reads with a larger window only while the filtered rows fall short and the log may hold
 * more, and this bounds the worst case — readTailText reads bytes proportional to the limit's
 * line count, so the cap is also the largest byte read one command can cost. Comfortably
 * above the dilution a whole role catalog can impose on HISTORY_MAX_RUNS rows. Exported as
 * the one ceiling every read-only view's single ask scans under: run-detail-data.ts's
 * readRunDetail reads the same bound, so no ask can re-read more log than any other and the
 * cap cannot drift per consumer. */
export const HISTORY_SCAN_MAX_EVENTS = 20_000;

/** How far behind a since-shaped scan's cutoff the queued-row join reads its evidence: the
 * row set is ts-filtered to the cutoff, but a queued run whose run SPANS the cutoff logged
 * its `merge_queued` pin before it (the pin is logged during the run, the run_end after it)
 * — so the join evidence needs its own read reaching further back. Six hours outlasts any
 * run the harness runs (every stage inside a run is timeout-bounded); a run that somehow
 * queued later than that keeps the raw label, the conservative fallback. The wider read shares
 * one bounded backwards scan with the rows' own window (readEventsSinceJoined), and its
 * day-keyed scan never reaches past its own window's first day. */
const RUN_ROW_JOIN_BACKSLACK_MS = 6 * HOUR_MS;

/** Wider join evidence for a row set whose own window cut events the queued-row join needs
 * (the `--since` path; the tail-count path needs none — see readRunRows). `events` is the
 * cutoff-unfiltered read (a strict superset of the row set's events, oldest first);
 * `floorTs` is that read's requested lower bound (epoch ms): a queued row whose run_start
 * sits before `floorTs` cannot trust the read around its pin (the day-keyed over-read can
 * hold older runs' pins below the floor while the row's own pin is gone), so it keeps the
 * raw label rather than risk claiming another run's pin — only the row's own run block
 * being whole above the floor makes the newest-pin-at-or-before-the-end rule pick the right
 * one (resolveQueuedResult spells out why a missing start needs no guard). */
interface RunRowJoin {
  events: HarnessEvent[];
  floorTs: number;
}

/** One completed run, rendered. `durationMs` is null when the run's `run_start` is not in
 * the scanned window (log rotation, or a skipped run that never started) — the row shows a
 * dash rather than a fabricated duration. `usage` is "" when the event carries neither tokens
 * nor cost, matching the payload's omit-when-zero convention. `ts` is the raw run_end instant
 * (epoch ms) the rendered `time` string is derived from, and `tokens`/`costUsd` the raw usage
 * numbers `usage` folds into one string (0 when the event carries none — eventUsage's
 * loose-typing coercion, shared with the event feed's fragment): the three fields
 * `tumwater history --json` and the GUI's /api/history serve so a script gets the
 * numbers, not the table's rendering of them. `usage` also names the prompt total and its
 * cache-read and pre-edit shares (`46.5k prompt tok (67% cached · 26% pre-edit)`) when the
 * run reported them, between the output tokens and the cost — the same cell the dashboard's
 * History table prints. `model`
 * is the selector string the run's run_start named (the agent-qualified selector — a
 * per-role override, a fallback, or the primary), or null when the start is outside the
 * scanned window or carried no model — the same absent-start rule durationMs uses, so a
 * run whose start sits outside a `--since` cutoff still names its model whenever the log
 * holds the start. */
export interface RunRow {
  ts: number;
  time: string;
  role: string;
  run: number;
  result: string;
  model: string | null;
  durationMs: number | null;
  tokens: number;
  costUsd: number;
  /** The run's largest single-request context, from the `run_end`'s `peakContextTokens`
   * (runner-state-types.ts's peakContextTokens, written when the run reported one), positive-only
   * like the event's own omit-when-zero convention: the key is absent when the run_end
   * carried none (or zero), so an older run_end or one that reported no peak keeps today's
   * exact row and `history --json` shape. */
  peakContextTokens?: number;
  /** The `run_end`'s completed-session-compaction count, positive-only and zero-absent like
   * the peak field: the key is absent when the end carried none (or zero). */
  compactions?: number;
  /** The `run_end`'s checkpoint-driven share of that count, clamped to `compactions` and
   * positive-only and zero-absent like `compactions`: the key is absent when the end carried
   * none (or zero). */
  checkpointCompactions?: number;
  /** The `run_end`'s ceiling-truncation flag (`cutOff: true` when the run was cut off at
   * its model's context ceiling), true-only like the sibling peak field: the key is absent
   * when the end carried no such flag, so an older run_end or a deliberate no-op keeps
   * today's exact row and `history --json` shape. */
  cutOff?: boolean;
  /** The `run_end`'s self-check-reverted flag (`selfCheckReverted: true` when the pre-queue
   * self-check's one-turn fix-up reverted the whole change, ending the run `no_change`),
   * true-only like cutOff: absent when the end carried no such flag. */
  selfCheckReverted?: boolean;
  /** The `run_end`'s high-friction flag (`highFriction: true` when the run's authoring
   * burned past both thrash thresholds — turns and wall clock), true-only like cutOff:
   * absent when the end carried no such flag. */
  highFriction?: boolean;
  /** The `run_end`'s prompt-token total, positive-only and zero-absent like the peak field. */
  promptTokens?: number;
  /** The `run_end`'s pre-edit prompt-token reading, clamped to `promptTokens` and positive-only
   * like the peak field. */
  preEditPromptTokens?: number;
  /** The `run_end`'s cache-read token count, clamped to `promptTokens` and positive-only
   * like the peak field. */
  cacheReadTokens?: number;
  /** The run_end's subscription-equivalent API spend, positive-only like the peak field: the key
   * is absent when the end carried none (or zero), so an older run_end keeps today's exact row. */
  notionalCostUsd?: number;
  /** The row's rendered Usage cell: output tokens and cost, plus the prompt total and its
   * cache-read and pre-edit shares when the run reported them (`46.5k prompt tok (67% cached ·
   * 26% pre-edit)`), else exactly `usageText(e)`. Served to `--json` and the dashboard's
   * History table unchanged. */
  usage: string;
  detail: string;
}

/** The five unpadded cell strings of one run row, the one home for the column values. The CLI
 * table (history-render.ts's renderRow, which pads) builds its lines from these;
 * runRowGrepHaystack below joins them too, so the surfaces that
 * render or search a run row cannot disagree about what a row's fields say. `run` is the
 * unpadded number (the caller adds the `#` prefix), and a null `durationMs` (the run's start
 * sits outside the scanned window) shows the em dash rather than a fabricated duration. */
export interface RunRowCells {
  role: string;
  run: string;
  result: string;
  model: string;
  duration: string;
  usage: string;
}

/** One run row's rendered cells — the label each column shows, including the `(cut off)`,
 * `(self-check reverted)` and `(high friction)` suffixes on a flagged result, the em dash for
 * a run with no duration, and the preformatted usage. The one home of those renderings;
 * history-render.ts's row writers lay the cells out. */
export function runRowCells(row: RunRow): RunRowCells {
  return {
    role: roleLabel(row.role),
    run: String(row.run),
    result: [
      eventTypeLabel(row.result),
      row.cutOff === true ? "(cut off)" : null,
      row.selfCheckReverted === true ? "(self-check reverted)" : null,
      row.highFriction === true ? "(high friction)" : null,
    ].filter((x) => x !== null).join(" "),
    model: row.model ?? "",
    duration: row.durationMs === null ? "—" : shortSpanPhrase(row.durationMs),
    usage: row.usage,
  };
}

/** One run row's line: its timestamp, the six runRowCells values (the model cell between
 * the result and the duration), then the free-text detail, joined by two spaces and stripped
 * of trailing padding. This is the one home for the row's column order and separator;
 * renderRow (history-render.ts) passes a per-column padding function to align the CLI table,
 * while runRowGrepHaystack below passes none. The run cell's "#" prefix rides outside the
 * padding, so its column width measures the number alone. */
export function runRowLine(
  row: RunRow,
  pad: (column: keyof RunRowCells, value: string) => string = (_c, v) => v,
): string {
  const c = runRowCells(row);
  return [
    row.time,
    pad("role", c.role), // vocabulary-ok: column key, not shown
    `#${pad("run", c.run)}`,
    pad("result", c.result),
    pad("model", c.model),
    pad("duration", c.duration),
    pad("usage", c.usage),
    row.detail,
  ]
    .join("  ")
    .trimEnd();
}

/** The `--grep` haystack for one rendered history row: runRowLine's canonical unpadded row
 * line prefixed with the raw event type so stable ids (`run_end`) are greppable the way logs
 * --grep's haystack carries `e.type`, and followed by the raw role id and result code, which
 * the row shows as `feature #2` and `no change`, so a script's grep on the code still
 * matches. Built per row because the filter runs before the widths of the rows actually shown
 * are known, and reached only through runRowsMatchingGrep below, which `tumwater history --grep`
 * and the dashboard's /api/history?grep both apply, so the two cannot disagree on the rule. The
 * row's cells and column order come from runRowCells and runRowLine, the one home for each. */
function runRowGrepHaystack(row: RunRow): string {
  return `run_end ${runRowLine(row)} ${row.role} ${row.result}`;
}

/** The shared run-grep rule: a case-insensitive substring match over runRowGrepHaystack.
 * Applied by `tumwater history --grep` and /api/history's window and count
 * shapes, so the surfaces cannot disagree on what a match
 * means. The pattern is lowercased once here, not per row. */
export function runRowsMatchingGrep(rows: RunRow[], pattern: string): RunRow[] {
  const needle = pattern.toLowerCase();
  return rows.filter((r) => runRowGrepHaystack(r).toLowerCase().includes(needle));
}

/** The shared model filter: keeps the rows whose run_start named exactly one of `models`
 * (case-sensitive, the strings `history --summary --by model` prints); a null-model row never
 * matches. Applied by `tumwater history --model`, /api/history?model, and newestRunRow's
 * `--last` model filter, so the surfaces cannot disagree on what a model selector matches. */
export function runRowsOnModels(rows: RunRow[], models: string[]): RunRow[] {
  return rows.filter((r) => r.model !== null && models.includes(r.model));
}

/** A role filter: one id, a list of ids (any listed role's events are kept), or null for all.
 * The object form `{ withInstances }` keeps each listed base id's instances too (roleInScope),
 * so a team's `feature` scope also keeps `feature-2`'s events. */
type RoleScope = string | readonly string[] | { withInstances: readonly string[] } | null;

/** The run rows for the last `limit` completed runs in `events` (oldest-first, as
 * readEvents returns them), filtered to `role` when given, newest first. Pure: the CLI, the
 * GUI, and the tests share this collector, and none of them writes anything. */
export function runRows(
  events: HarnessEvent[],
  limit: number,
  role: RoleScope,
  join?: RunRowJoin,
): RunRow[] {
  const wanted = roleMatch(role);
  const scoped = scopedEvents(events, wanted);
  const evidence = runRowEvidence(scoped, join, wanted);
  const rows: RunRow[] = [];
  for (let i = scoped.length - 1; i >= 0 && rows.length < limit; i--) {
    const e = scoped[i];
    if (e?.type !== "run_end") continue;
    rows.push(runRowFromEnd(e, evidence));
  }
  return rows;
}

/** The source test a role filter applies: null means no filter (every event is wanted). */
type RoleMatch = ((source: string) => boolean) | null;

/** The role filter as a predicate on an event's source: a string or list keeps the exact ids
 * (a Set lookup), the `withInstances` form keeps a source roleInScope admits — the base id or
 * its instance ids. Both the row scan and the merge-join read test through it, so they agree. */
function roleMatch(role: RoleScope): RoleMatch {
  if (role === null) return null;
  if (typeof role === "object" && "withInstances" in role) {
    const bases = role.withInstances;
    return (source) => roleInScope(source, bases);
  }
  const ids = new Set(asList(role));
  return (source) => ids.has(source);
}

/** The `events` held by the scan: all of them when `wanted` is null (no role filter), else
 * those whose `source` the role test keeps — the one role filter, used for both the row scan
 * and the join read, so the two cannot drift. */
function scopedEvents(events: HarnessEvent[], wanted: RoleMatch): HarnessEvent[] {
  return wanted === null ? events : events.filter((e) => wanted(e.source));
}

/** The evidence one row scan collects before walking `run_end` lines: the start pairing and
 * model maps for the scoped rows, the wider merge-join read's maps and floor when a
 * `--since` scan handed one (else the scoped maps and a null floor), the merge bookkeeping
 * resolveQueuedResult joins over, and the per-call claim cursor. */
interface RunRowEvidence {
  starts: Map<string, number>;
  joinStarts: Map<string, number>;
  joinModels: Map<string, string>;
  floorTs: number | null;
  mergeQueuedByRunner: Map<string, HarnessEvent[]>;
  outcomeByRunner: Map<string, HarnessEvent[]>;
  claimTop: Map<string, number>;
}

/** Build the row scan's evidence from the scoped events and an optional wider join read. The
 * start pairing is the shared helper (events.ts), so history's dash-on-unpaired rule and the
 * digest's fold cannot drift into different notions of a run's span. The merge bookkeeping
 * resolveQueuedResult joins over: per role, the merge_queued pins (oldest first) and the
 * merge_done/merge_failed outcomes (oldest first). Both ride the role filter with their run,
 * so the scoped events hold them exactly when they hold the row.
 * A since-shaped scan hands a WIDER join read instead (readRunRowsSince): its cutoff cut the
 * pins of runs that span it, so the maps read the unfiltered-by-cutoff evidence and
 * resolveQueuedResult guards each claim on the row's run_start being whole in that read. */
function runRowEvidence(
  scoped: HarnessEvent[],
  join: RunRowJoin | undefined,
  wanted: RoleMatch,
): RunRowEvidence {
  const starts = runStartMap(scoped);
  const models = runStartModelMap(scoped);
  const joinScoped = join ? scopedEvents(join.events, wanted) : scoped;
  const { mergeQueuedByRunner, outcomeByRunner } = bucketMergeEvents(joinScoped);
  return {
    starts,
    joinStarts: join ? runStartMap(joinScoped) : starts,
    joinModels: join ? runStartModelMap(joinScoped) : models,
    floorTs: join ? join.floorTs : null,
    mergeQueuedByRunner,
    outcomeByRunner,
    claimTop: new Map<string, number>(),
  };
}

/** One run_end's result label: the run's own unless it is `queued`, in which case the queued
 * row is resolved through its change's merge evidence (resolveQueuedResult's conservative
 * rule) and falls back to the raw `queued` label when the merge is still in the pipeline or
 * the evidence is untrustworthy. */
function queuedRowResult(e: HarnessEvent, rawResult: string, evidence: RunRowEvidence): string {
  if (rawResult !== "queued") return rawResult;
  return (
    resolveQueuedResult(
      e,
      evidence.mergeQueuedByRunner,
      evidence.outcomeByRunner,
      evidence.claimTop,
      evidence.joinStarts,
      evidence.floorTs,
    )?.result ?? rawResult
  );
}

/** Assemble one row from its `run_end` and the shared evidence: the raw usage numbers folded
 * into the payload, the positive-only peak and the true-only cut-off, self-check-reverted
 * and high-friction flags, the join-or-plain model map, the paired duration, and the detail
 * squash. */
function runRowFromEnd(e: HarnessEvent, evidence: RunRowEvidence): RunRow {
  const usage = eventUsage(e);
  const peak = nonNegativeNumber(e.peakContextTokens, 0);
  const compactions = nonNegativeNumber(e.compactions, 0);
  const checkpointCompactions = Math.min(nonNegativeNumber(e.checkpointCompactions, 0), compactions);
  const promptTokens = nonNegativeNumber(e.promptTokens, 0);
  const preEditPromptTokens = Math.min(nonNegativeNumber(e.preEditPromptTokens, 0), promptTokens);
  const cacheReadTokens = Math.min(nonNegativeNumber(e.cacheReadTokens, 0), promptTokens);
  return {
    ts: e.ts,
    time: formatTimestamp(e.ts),
    tokens: usage.tokens,
    costUsd: usage.costUsd,
    ...(peak > 0 ? { peakContextTokens: peak } : {}),
    ...(compactions > 0 ? { compactions } : {}),
    ...(checkpointCompactions > 0 ? { checkpointCompactions } : {}),
    ...(promptTokens > 0 ? { promptTokens } : {}),
    ...(preEditPromptTokens > 0 ? { preEditPromptTokens } : {}),
    ...(cacheReadTokens > 0 ? { cacheReadTokens } : {}),
    ...(e.cutOff === true ? { cutOff: true } : {}),
    ...(e.selfCheckReverted === true ? { selfCheckReverted: true } : {}),
    ...(e.highFriction === true ? { highFriction: true } : {}),
    ...(usage.notionalCostUsd > 0 ? { notionalCostUsd: usage.notionalCostUsd } : {}),
    role: eventRole(e),
    run: eventRun(e),
    result: queuedRowResult(e, outcomeText(e), evidence),
    model: runStartModel(e, evidence.joinModels),
    durationMs: runSpanMs(e, evidence.starts),
    usage: runUsageText(e),
    detail: squash(textOr(e.summary, textOr(e.error, "")), DETAIL_MAX),
  };
}

/** The last `limit` completed runs read from root's event log, filtered to `role` when
 * given (newest first) — the scan cmdHistory and the GUI's handleHistory share, so the two
 * surfaces cannot drift. A window twice the ask plus slack: run_start lines and unrelated
 * events interleave with the run_end rows scanned for, and a skipped run's end rides a start
 * that may sit outside any smaller window. Two shortfalls grow the window (and re-read) while
 * the scan filled it — `events.length >= window` means the log may hold older events — under
 * the same HISTORY_SCAN_MAX_EVENTS bound so one ask cannot scan without end:
 * - Rows fall short. A role filter dilutes the window (every other role's events occupy it
 *   too), so a quiet role in a busy team must still get its last `limit` runs whenever the
 *   retained log holds them — never a bare "no runs yet" for a role whose runs sit just
 *   past the first window.
 * - A row's run_start went unpaired. The window boundary can cut inside a run's own event
 *   block: every run_end of the ask sits within the window but the oldest one's run_start
 *   sits just before it, so the row renders a dash though the log holds the start. Every
 *   run_end the harness logs follows its run_start (run() logs the start before runOnce,
 *   skipped results included), so an unpaired start is either just past the window or lost
 *   to rotation — growing re-pairs the former, and the latter only costs the bounded scan.
 *   (A queued row's merge verdict needs no growth: the merge_done/merge_failed event sits
 *   after its run_end, so any tail window holding the row holds the verdict too — or there
 *   is none yet, the genuinely-pending case that keeps the raw label.) */
export function readRunRows(root: string, limit: number, role: RoleScope): RunRow[] {
  const key = `${root}\u0000${roleMemoKey(role)}\u0000${limit}`;
  // A repeated ask's steady state starts where the last one ended, not back at the base window: the
  // GUI drawer's history panel re-issues this ask every second while events flow, and each poll's
  // ladder re-parsed every intermediate window (base → ×4 → …) before the one that satisfied
  // it — window sizes the previous poll had already proven too small. Rows are a pure function of
  // the window's events, and a larger tail window is a superset of a smaller one's, so starting
  // higher changes nothing the ask can see: a window that satisfied last poll still satisfies now
  // (events only accumulate), and if it no longer does — a rotation shrank the live log, or the
  // ask itself changed — the loop below keeps growing exactly as before. In-memory only; a stale
  // note costs one larger first read, never a wrong row.
  let window = runRowWindowMemo.get(key) ?? limit * 2 + 50;
  let events = readEvents(root, window);
  let rows = runRows(events, limit, role);
  while (
    (rows.length < limit || rows.some((r) => r.durationMs === null)) &&
    events.length >= window &&
    window < HISTORY_SCAN_MAX_EVENTS
  ) {
    window = Math.min(window * 4, HISTORY_SCAN_MAX_EVENTS);
    events = readEvents(root, window);
    rows = runRows(events, limit, role);
  }
  if (runRowWindowMemo.size >= RUN_ROW_WINDOW_MEMO_MAX) runRowWindowMemo.clear();
  runRowWindowMemo.set(key, window);
  return rows;
}

/** Per (root, role, limit): the window readRunRows' last ask ended on — the first window that
 * satisfied it, or the cap when the ladder ran out (the next poll then skips the ladder's
 * proven-too-small windows, the same steady-state note mainCheckForPoll's grewFull carries).
 * Bounded so many short-lived roots in tests cannot grow it unbounded. */
const runRowWindowMemo = new Map<string, number>();
const RUN_ROW_WINDOW_MEMO_MAX = 256;

/** The role scope's window-memo key: the object form carries a `+` so it never shares a slot
 * with the exact ids of the same names (`+feature` keeps the instances, `feature` does not). */
function roleMemoKey(role: RoleScope): string {
  if (role === null) return "";
  if (typeof role === "string") return role;
  if ("withInstances" in role) return `+${role.withInstances.join(",")}`;
  return role.join(",");
}

/** The window-shaped sibling of readRunRows: the completed runs of the last `sinceMs`, not
 * the last N — the collector behind `history --since`. The window read itself (cutoff, the
 * rotation-spanning day-keyed read with its at-most-one-day over-read, the ts filter, and the
 * exact coverage predicate cmdLogs consults) is event-window.ts's readEventsSinceJoined — one
 * backwards scan serves both this view and the wider join read, with the narrow view's events
 * and coverage derived from the wide scan, so neither windowed surface can claim coverage the
 * other would hedge or key its read differently. The rows read the cutoff-filtered events, but
 * their queued-row join reads WIDER evidence (RUN_ROW_JOIN_BACKSLACK_MS): a queued run whose
 * run spans the cutoff logged its merge_queued pin before the cutoff, and without the wider
 * read the row would either keep "Queued to land" after its change merged or misclaim an older
 * run's pin (BUGS.md 2026-09-30). The rows reuse the pure runRows with limit =
 * events.length, so pairing, role filtering, and the dash-on-unpaired rule stay exactly the
 * count view's. `untilMs`, when given, ends the window that long ago. Pure over root: reads the
 * event log, writes nothing. */
export function readRunRowsSince(
  root: string,
  sinceMs: number,
  role: RoleScope,
  untilMs: number | null = null,
): { rows: RunRow[]; covered: boolean } {
  // One backwards scan serves both the rows' window and the wider join read (see
  // readEventsSinceJoined): two readEventsSince calls re-scanned and re-parsed the same
  // log bytes — a whole duplicate window scan per `history --since`.
  const { cutoff, events, join, covered } = readEventsSinceJoined(root, sinceMs, RUN_ROW_JOIN_BACKSLACK_MS);
  const rows = runRows(events, events.length, role, { events: join.events, floorTs: join.cutoff });
  // `untilMs` ends the window that long ago, on the same `now` as the lower edge (cutoff +
  // sinceMs - untilMs). It filters rows, not events, so the queued-row join and the run_start
  // pairing read the same evidence as without it; `covered` is the far edge's and unchanged.
  const upperTs = untilMs === null ? null : cutoff + sinceMs - untilMs;
  return { rows: upperTs === null ? rows : rows.filter((r) => r.ts < upperTs), covered };
}
