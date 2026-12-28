import { dayKey, isDateInstant } from "../text/datetime.js";
import { shortSha } from "../text/format.js";
import { isNonEmptyString, nonEmptyLines, textOr } from "../text/text.js";
import { finiteNumber, nonNegativeNumber, parseJsonObject } from "../files/json-object.js";
import { eventsLogPath } from "../paths.js";
import { cachedByStat, type StatKeyedValue } from "../files/stat-cache.js";
import { readTailTextWithEnd } from "../files/tail.js";
import { normalizeLegacyEvent } from "./event-legacy.js";
import type { HarnessEvent } from "./events.js";

/** The READ side of the event feed: everything that consumes events.jsonl after the fact —
 * parseEventLine's skip-without-failing rule, the per-event query conventions (eventDayKey,
 * eventRole, eventUsage, runStartMap/runSpanMs) the reports and history share, and the
 * stat-cached backwards tail scan readEvents is built on. The WRITE side — logEvent/warnEvent,
 * the append path with its torn-tail repair, rotation, and the subscriber list — and the
 * HarnessEvent shape itself live beside it in events.ts; the split keeps the append path's
 * fs machinery (and its stat-memo cache) apart from the read path's parse-and-scan machinery
 * (and its own stat-keyed cache), so each cache and each failure mode has one home. Human-
 * facing formatting lives in event-format.ts; the windowed reader in event-window.ts. */

/** Parse one line of the event log into a HarnessEvent, or null when it is torn or corrupt
 * (a crash mid-append leaves a partial final line without its newline). The single home of
 * the skip-without-failing policy every consumer of events.jsonl applies — readEvents here,
 * report.ts's window scan, and `tumwater logs -f`'s follow branch all parse through it instead
 * of repeating the try/catch per reader. A valid-JSON scalar, `null`, or array is not an event
 * object either: the log is one JSON object per line, so anything else is corrupt (or foreign)
 * and reads as no data — the same object check readJsonFile applies to the harness's state
 * files. Without it, `readEvents` pushes the truthy non-object into the feed and `formatEvent`
 * renders it as an `Invalid Date undefined` line. An old line comes back under today's names
 * (normalizeLegacyEvent, event-legacy.ts). */
export function parseEventLine(line: string): HarnessEvent | null {
  const parsed = parseJsonObject(line);
  return parsed ? normalizeLegacyEvent(parsed as HarnessEvent) : null;
}

/** An event's `ts` as a usable epoch-ms instant, or null when it carries no usable one: absent,
 * not a finite number, or finite but past Date's ±8.64e15 ms range. The one home of the
 * usable-instant test the event feed's readers apply. Bare `typeof Infinity === "number"` once
 * let a JSON `1e999` through to dayKey, whose `new Date(Infinity)` rendered the bucket key
 * "NaN-NaN-NaN" and filed the event under a day no window can name — and finiteness alone is
 * not enough either, because JSON's `1e16` parses to a finite number past Date's range whose
 * Date is likewise Invalid: the quota window's fold counted such a stamp as a merge inside the
 * window forever, since `ts >= cutoff` holds for any `now` and the record never ages out.
 * isDateInstant is the one home of the range test; eventDayKey, the run pairing's timestamp
 * reads (runStartEvents' filter and runSpanMs' end guard), the maintenance quota's window, and
 * the paseo watch's replay window and cursor seed — its reads are raw log lines, not the
 * windowed reader (event-window.ts, whose scan drops stamps with no usable day) — all read
 * through here, so a corrupt stamp reads as no data everywhere. */
export function eventTs(ev: HarnessEvent): number | null {
  const ts = finiteNumber(ev.ts, null);
  return ts === null || !isDateInstant(ts) ? null : ts;
}

/** The local calendar-day key ("YYYY-MM-DD") of an event's `ts`, or null when the event
 * carries no usable instant (eventTs). The one day-bucketing rule the windowed reader
 * (event-window.ts) and the usage/failure reports all apply, so they agree on what counts as
 * one day. */
export function eventDayKey(ev: HarnessEvent): string | null {
  const ts = eventTs(ev);
  return ts === null ? null : dayKey(ts);
}

/** The role id an event is filed under, or "?" when absent or empty — the guard the usage
 * report and the failure digest both apply when grouping by role. */
export function eventRole(ev: HarnessEvent): string {
  return isNonEmptyString(ev.source) ? ev.source : "?";
}

/** Whether a `review_rejected` event records a REVIEWER fix that its own pre-check withheld, not
 * a verdict on the author's commit. Such an event carries `withheldFix: <fix sha>` beside
 * `afterMerge: true` (merge-review-fix.ts's checkReviewFixMergedTree, the merged-tree check over a
 * reviewer's fix): the fix never landed, so
 * the review is still open and will be re-run (INV-BT8). One home for the discriminator so every
 * observer — the failure digest, the doctor's post-merge churn row, and the usage report's
 * post-merge subset — settle the same way on what counts as a post-merge rejection of the
 * author. A non-string value (a torn or hand-edited line) is not a withholding. */
export function eventWithheldFix(ev: HarnessEvent): boolean {
  return isNonEmptyString(ev.withheldFix);
}

/** The run number an event names, or 0 when it is absent or non-finite. The one guard every
 * display surface applies to the loosened `run` field: an event log is read without a shape
 * filter, so a torn or hand-edited line can carry no run (String(undefined) printed "#undefined"
 * in the feed) or a non-numeric one (String(Number(…)) printed "#NaN" in history). Runs are
 * 1-based — the role increments state.runs before logging its first run — so 0 is visibly not
 * a real run, the same corrupt-value-reads-as-0 rule gigabytes and the failure digest's
 * aheadCommits apply, kept finite so a JSON consumer never sees NaN's null stand-in. */
export function eventRun(ev: HarnessEvent): number {
  return finiteNumber(ev.run, 0);
}

/** The usage numbers an event records (`run_end`'s own run, `merge_done`'s merge slot):
 * `tokens` and `costUsd` arrive `unknown` through the event's index signature, so they are
 * coerced to numbers here, with an absent, non-numeric, or non-finite value reading as 0 —
 * the one convention every usage consumer applies (the event feed's usage fragment,
 * `tumwater history`'s rows and --json, the usage report's fold), so the field rule —
 * including what a corrupt value contributes — lives beside the consumers, not re-spelled
 * per consumer. `notionalCostUsd` (subscription spend, plans/agent-backends.md part 6a) is
 * coerced the same way. The three prompt readings — `promptTokens`, `cacheReadTokens` and
 * `preEditPromptTokens` — are read with the non-negative guard, so a torn, non-numeric or
 * negative reading contributes 0 rather than poisoning a share. */
export function eventUsage(ev: HarnessEvent): { tokens: number; costUsd: number; notionalCostUsd: number; promptTokens: number; cacheReadTokens: number; preEditPromptTokens: number } {
  const tokens = finiteNumber(ev.tokens, 0);
  const costUsd = finiteNumber(ev.costUsd, 0);
  const notionalCostUsd = finiteNumber(ev.notionalCostUsd, 0);
  const promptTokens = nonNegativeNumber(ev.promptTokens, 0);
  const cacheReadTokens = nonNegativeNumber(ev.cacheReadTokens, 0);
  const preEditPromptTokens = nonNegativeNumber(ev.preEditPromptTokens, 0);
  return { tokens, costUsd, notionalCostUsd, promptTokens, cacheReadTokens, preEditPromptTokens };
}

/** The run_end's prompt total and its two shares with the clamp every share-rendering consumer
 * applies: cacheReadTokens and preEditPromptTokens capped at promptTokens, on top of
 * eventUsage's guarded reads, so a torn or hand-edited line never renders a share above 100%.
 * Readers: runUsageText (events/event-format-fragments.ts), promptCacheFor
 * (report/report-usage-fold.ts), foldPromptRuns (failure/failure-prompt-stats.ts),
 * runRowFromEnd (history/history-data.ts) and runPromptFields (history/run-detail-data.ts).
 * The role view's per-role totals (roles/role-view-history.ts) sum the raw shares and do not
 * clamp; the compaction-count clamp (checkpointCompactions under compactions) is a different
 * field family and stays at its two sites. */
export function clampedPromptUsage(ev: HarnessEvent): {
  promptTokens: number;
  cacheReadTokens: number;
  preEditPromptTokens: number;
} {
  const { promptTokens, cacheReadTokens, preEditPromptTokens } = eventUsage(ev);
  return {
    promptTokens,
    cacheReadTokens: Math.min(cacheReadTokens, promptTokens),
    preEditPromptTokens: Math.min(preEditPromptTokens, promptTokens),
  };
}

/** Pair the run_start events of `events` by run, keyed `${role}#${run}` → the start event
 * itself — the one home of that pairing and its key format, shared by the timestamps
 * (runStartMap), the models (runStartModelMap), and the run drill-down's duration
 * (history/run-detail-data.ts uses runSpanMs' key). A run_start whose `ts` carries no usable
 * instant (eventTs — absent, non-finite, or a finite past Date's ±8.64e15 ms range, like a
 * hand edit's `1e16`) is as unusable as an absent one and adds no entry either (the same "a
 * torn or hand-edited line carries no usable timestamp" policy eventRun/eventUsage apply to
 * their fields), so every entry is a real start the projections below can trust. Private: external
 * consumers read one of the projections, not this raw pairing. */
function runStartEvents(events: HarnessEvent[]): Map<string, HarnessEvent> {
  const starts = new Map<string, HarnessEvent>();
  for (const e of events) {
    const ts = eventTs(e);
    if (e.type === "run_start" && ts !== null) starts.set(runStartKey(e), e);
  }
  return starts;
}

/** The run_start pairing's key, `${role}#${run}` — the one home of that format: runStartEvents
 * writes it, runStartModel and runStartTs read it, so the writer and the lookups cannot drift
 * into two notions of which end belongs to which start. Unexported: every reader outside this
 * file goes through one of those projections. */
function runStartKey(ev: HarnessEvent): string {
  return `${ev.source}#${ev.run}`;
}

/** The `run_start` timestamp paired with the end event `ev` in a runStartMap pairing, or
 * undefined when the start is missing (log rotation cut it, or the run started before the read
 * began). The keyed lookup, spelled once so no consumer re-formats the key — runSpanMs and
 * history-queued.ts's queued-row floor guard both read through it. */
export function runStartTs(ev: HarnessEvent, starts: Map<string, number>): number | undefined {
  return starts.get(runStartKey(ev));
}

/** The run_start pairing's start epoch ms: `${role}#${run}` → start epoch ms, the projection
 * of runStartEvents onto each event's `ts` — shared by `tumwater history`'s row spans
 * (history-data.ts), the failure digest's time-and-spend fold (failure-time-spend.ts), and the
 * run drill-down's duration (history/run-detail-data.ts), so those consumers cannot drift into
 * different notions of a run's span. A run_end whose start is not in `events` (log rotation
 * cut it, or the run was skipped before any start logged) has no entry; callers decide what an
 * unpaired end costs. Lives in the read module, not in a ui module, so core collectors can
 * share it without a core→ui import. Every entry arrives pre-filtered: runStartEvents pairs
 * only starts whose `ts` passed eventTs, the usable-instant home, so this floor only guards
 * the extraction. */
export function runStartMap(events: HarnessEvent[]): Map<string, number> {
  const starts = new Map<string, number>();
  for (const [key, e] of runStartEvents(events)) starts.set(key, finiteNumber(e.ts, 0));
  return starts;
}

/** Grow one run_start→model pairing with a single event — the one-home spelling of the pairing
 * rule the batch read (runStartModelMap) and the report's streaming folds share: a `run_start`
 * whose `model` is a non-empty string sets the key to it, and any other `run_start` for that key
 * clears it, so the LAST start for a run number decides and a run number reused after
 * `reset-counters` never inherits the earlier run's model. Every other event type leaves the map
 * untouched. Mutates `models`; no return. Takes no `ts` guard: the batch read filters starts
 * whose `ts` is not a usable instant through runStartEvents, and each streaming caller applies
 * its own window filter before calling, so the guard would be spelled twice here. */
export function applyRunStartModel(models: Map<string, string>, ev: HarnessEvent): void {
  if (ev.type !== "run_start") return;
  const key = runStartKey(ev);
  if (isNonEmptyString(ev.model)) models.set(key, ev.model);
  else models.delete(key);
}

/** The run_start pairing's model selectors: `${role}#${run}` → the run's model when its
 * run_start carries a non-empty string `model` (the agent-qualified selector string — a
 * per-role override, a fallback, or the primary — that the status rows carry; see
 * config-views.ts's backendQualifiedSelector). A run_start with no `model`, or an empty or
 * non-string one, leaves no entry, so `tumwater history`'s model cell renders empty for a start
 * that named none — exactly the empty-usage convention applied to cells. The pairing rule itself
 * is applyRunStartModel's; this is the whole-list read of it. The usable-instant guard (eventTs)
 * rides runStartEvents, the one home of the pairing. */
export function runStartModelMap(events: HarnessEvent[]): Map<string, string> {
  const models = new Map<string, string>();
  for (const e of runStartEvents(events).values()) applyRunStartModel(models, e);
  return models;
}

/** The model of the run_end event `ev` against `models` (runStartModelMap's pairing): the
 * `${role}#${run}` lookup, in one place beside the map it indexes, so the key format and the
 * "no model is null" rule are spelled once — the model twin of runSpanMs. null when the
 * start is missing (rotation cut it) or carried no model; callers decide what an empty model
 * costs — history renders it as an empty cell. */
export function runStartModel(ev: HarnessEvent, models: Map<string, string>): string | null {
  return models.get(runStartKey(ev)) ?? null;
}

/** The start→end span of the `run_end` event `ev` against `starts` (runStartMap's pairing):
 * the `${role}#${run}` lookup and the clamp to non-negative, in one place beside the map
 * they index, so the key format and the span rule are spelled once. null when the start is
 * missing (rotation cut it) or when `ev.ts` carries no usable instant (eventTs — absent,
 * non-finite, or finite but past Date's ±8.64e15 ms range: a corrupt end stamp reads as no
 * end, never as a fabricated span); callers decide what an unpaired end costs — the failure
 * digest prices it as 0, history renders it as "—", run detail omits the duration. The end's
 * guard is the same usable-instant test eventTs holds for every event stamp: finiteness alone
 * once let a JSON `1e16` through to the span arithmetic, where `Math.max(0, 1e16 - start)`
 * priced a corrupt line as a 317,000-year run, and the bare `Math.max(0, undefined - start)`
 * NaN folded into the digest's `runDurationMs` agent-hour totals — `NaN ?? 0` is still NaN. */
export function runSpanMs(ev: HarnessEvent, starts: Map<string, number>): number | null {
  const startTs = runStartTs(ev, starts);
  const endTs = eventTs(ev);
  return startTs === undefined || endTs === null ? null : Math.max(0, endTs - startTs);
}

/** How many recent events the merged-event owner lookup reads; an older `merged` event counts
 * as none. */
const MERGED_EVENT_TAIL = 2000;

/** The role whose `merged` event named `commit` — the owner of a main head, read by the main
 * watch's red-tip naming and its per-commit diff-rule attribution (src/baseline/main-settle.ts
 * and src/baseline/main-watch-rules.ts). undefined when no recent merged event names the head.
 * Lives here on the event READ side so every reader shares one definition without importing the
 * events module (docs/code-metrics.md records "no runtime import cycles"). */
export function mergingRoleOf(root: string, commit: string): string | undefined {
  return readEvents(root, MERGED_EVENT_TAIL)
    .reverse()
    .find((ev) => ev.type === "merged" && ev.commit === commit)?.source;
}

/** How many recent `merged` events the `Last merges:` lines show. */
const LAST_MERGES_COUNT = 3;

/** The `Last merges:` lines shared by ACP `/status` and the Paseo `tumwater_status` tool: the
 * newest three `merged` events with a string commit, newest-first (for equal stamps the
 * later-appended leads, the log's order reversed), each as `<shortSha> — <summary>` with a
 * missing summary read as "?" via textOr; or the one line saying none are logged. A missing or
 * unreadable log reads as none. */
export function lastMergesLines(root: string): string[] {
  const merges = readEvents(root, MERGED_EVENT_TAIL)
    .reverse()
    .filter((ev) => ev.type === "merged" && typeof ev.commit === "string")
    .slice(0, LAST_MERGES_COUNT);
  if (merges.length === 0) return ["Last merges: none yet."];
  return ["Last merges:", ...merges.map((ev) => `${shortSha(ev.commit)} — ${textOr(ev.summary)}`)];
}

/** The event-tail size readEvents falls back to when a caller omits `limit` — a working
 * handful of a busy team's recent activity, small enough that the per-poll tail read stays
 * cheap. Exported so a caller that starts a scan at the default (status-main-check.ts's
 * mainCheckForPoll ladder) grows from the same value instead of re-spelling the literal. */
export const DEFAULT_EVENT_TAIL = 200;

/** Read the last `limit` events (best-effort; skips malformed lines).
 * A limit that is not a positive number reads as an empty window — `[]` — matching
 * readTranscriptTail's zero-boundary semantics (the raw `lines.slice(-limit)` below would not:
 * `slice(-0)` is `slice(0)`, which returns the whole scanned window, and a negative limit
 * makes `slice` positive-started, returning the window minus its first `-limit` lines).
 * Observers poll this every second and only ever need the tail, so for logs past the small-file
 * threshold we read just enough bytes from the end of the file to cover `limit` lines instead of
 * rescanning the whole log: per-poll I/O is bounded by what `limit` lines occupy, not by how far
 * the log has grown (the backwards chunk scan lives in tail.readTailText). The parsed tail is
 * also stat-keyed cached (stat-cache.cachedByStat, like the other per-poll readers): the log is
 * append-only, so an unchanged stat means unchanged tail bytes, and a steady-state poll costs
 * one stat instead of open + read + `limit` JSON.parse calls. Rotation swaps the inode and every
 * append changes size, so both invalidate through the same freshness check. */
export function readEvents(root: string, limit = DEFAULT_EVENT_TAIL): HarnessEvent[] {
  // A non-positive guard (`limit <= 0`) passes NaN — every comparison with NaN is false —
  // and slice(-NaN) is slice(0), the whole scanned window; the sibling readTranscriptTail
  // and readTranscript guards are `limit > 0` positives-checks for exactly this reason.
  if (!(limit > 0)) return []; // NaN, 0, negatives: none — and the guard must precede the scan and the slice.
  const file = eventsLogPath(root);
  return (
    cachedByStat(
      tailCache,
      `${file}\u0000${limit}`, // Per (file, limit): observers ask for different tail sizes.
      file,
      () => scanEventTail(file, limit), // A missing/unreadable log scans to [] — cached like an empty one.
      (events) => events.map((e) => ({ ...e })), // A copy: callers may treat the result as their own.
    ) ?? []
  );
}

/** Parsed tails keyed by file + limit (a future reader of a second window size from the same
 * log must not collide with the first). Bounded inside cachedByStat so many short-lived roots
 * in tests cannot grow it unbounded. */
const tailCache = new Map<string, StatKeyedValue<HarnessEvent[]>>();

/** The backwards tail scan readEvents caches: read just enough bytes from the end to cover
 * `limit` lines, parse them, keep the newest `limit` complete ones. Also reports the byte end
 * the scan covered through (tail.readTailTextWithEnd — the last complete line's boundary) for
 * callers that seed a follow from the same read. */
function scanEventTailWithEnd(file: string, limit: number): { events: HarnessEvent[]; coveredEnd: number } {
  let newlines = 0;
  const { text, coveredEnd } = readTailTextWithEnd(file, (chunk) => {
    for (let i = 0; i < chunk.length; i++) if (chunk[i] === 10) newlines++;
    // limit+1 newlines guarantees `limit` complete lines after the first one
    // (the partial leading line, if any, is unparseable and skipped below).
    return newlines >= limit + 1;
  });

  const lines = nonEmptyLines(text);
  // A torn trailing line (no final \n — a write in flight, or between a crash and the next
  // event) would occupy one of the `limit` slots below and fail to parse: hold it back until
  // its newline lands, the same policy as readCompleteLines.
  if (lines.length > 0 && !text.endsWith("\n")) lines.pop();
  const tail = lines.slice(-limit);
  const events: HarnessEvent[] = [];
  for (const line of tail) {
    const ev = parseEventLine(line);
    if (ev) events.push(ev);
  }
  return { events, coveredEnd };
}

/** The cached scan's uncached twin, for one-shot callers that also need the covered byte end:
 * `tumwater logs -f` seeds its follow from the read that produced the printed window, so an
 * event appended between that read and the follow's start is delivered by the follow's first
 * poll instead of falling into the both-neither gap a fresh stat seed leaves. It skips the
 * stat-keyed cache because the cache carries only the parsed events — the covered end is not
 * part of the cached value — and this runs once per command invocation, not per poll. */
export function readEventsTailWithEnd(root: string, limit: number): { events: HarnessEvent[]; coveredEnd: number } {
  if (!(limit > 0)) return { events: [], coveredEnd: 0 }; // Same non-positive guard as readEvents.
  return scanEventTailWithEnd(eventsLogPath(root), limit);
}

/** The cached tail scan readEvents builds on: identical result, end dropped. */
function scanEventTail(file: string, limit: number): HarnessEvent[] {
  return scanEventTailWithEnd(file, limit).events;
}
