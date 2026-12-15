/** The windowed event-log fold backing the usage report: read the harness's event log over a
 * local-day window, memoize the day-keyed read per (root, fromKey) so a dashboard polling
 * /api/report only folds appended lines instead of re-reading the window, and group events
 * into per-day `DayFold` accumulators plus the base-role scoping helpers the day and failure
 * reports share. The two window collectors — collectReport (src/report/report-data.ts) and
 * collectReportSince (src/report/report-since-data.ts) — fold through this layer, each parsed
 * event through the shared single-event core in src/report/report-usage-fold.ts
 * (`foldUsageEvent`), so the --since and day windows present cannot drift apart; it lives here
 * matching its own test (test/report-fold-cache.test.ts). Zero incidental runtime
 * dependencies: node built-ins and the app's own modules only. */
import { sameStatIdentity, statIdentityOrZero, statOrNull } from "../files/files.js";
import { readWindowEvents } from "../events/event-window.js";
import { applyRunStartModel, eventDayKey, parseEventLine } from "../events/event-read.js";
import { readCompleteLines } from "../files/tail.js";
import { eventsLogPath } from "../paths.js";
import type { HarnessEvent } from "../events/events.js";
import { isPassingMainCheck, isRedMain } from "../baseline/main-guardrails.js";
import { addTo, distinctOrdered, memoSetLru, sumValues } from "../collections.js";
import { asList } from "../text/text.js";
import { baseRoleOf } from "../roles/runner-ids.js";
import { GATE_HOLD_PAIRS } from "./report-holds.js";
import {
  foldUsageEvent,
  zeroCommitCounts,
  zeroMergeCounts,
  zeroUsageFold,
} from "./report-usage-fold.js";
import type { DayFold } from "./report-usage-types.js";
const GATE_OPENER_TYPES = new Set<string>(GATE_HOLD_PAIRS.map((p) => p.opener));
const GATE_CLOSER_TYPES = new Set<string>(GATE_HOLD_PAIRS.flatMap((p) => p.closers));
// role_cap_paused/resumed are kept for roleCapHeldMs (report-holds.ts): gateHeldMs ignores
// types outside its pair map, so one trace array serves both lines and the day collector needs
// no second log read.
const ROLE_CAP_TYPES = new Set<string>(["role_cap_paused", "role_cap_resumed"]);
// rate_limit_hold/resumed are kept for providerHoldMs (report-holds.ts) the same way: one
// trace array serves the held lines and the day collector needs no second log read.
const RATE_LIMIT_TYPES = new Set<string>(["rate_limit_hold", "rate_limit_resumed"]);

// Re-exported for the day/window total builders, which start from the same empty commit and
// merge counter groups: their one home is now beside the fold that writes them.
export { zeroCommitCounts, zeroMergeCounts };

/** The event-log half of a windowed report, memoized per (root, fromKey). `offset` is how
 * many live-log bytes the folds already cover; the log is append-only (events.ts appends
 * whole lines, rotation replaces the file whole), so appends after `offset` are the only
 * bytes a repeat request has not folded. `fileCovers` is the day-keyed read's own coverage
 * proof (readWindowEvents's coversFullWindow) — a property of the retained bytes and the
 * fromKey, both of which the cache key pins, so it cannot go stale the way a proof carried
 * across window changes would. `hadEvents`/`firstEventTs` mirror raw.events[0]'s role in
 * eventWindowCovers: the first in-window event's ts (undefined when it has no numeric ts). */
interface ReportFoldEntry {
  root: string;
  fromKey: string;
  offset: number;
  mtimeMs: number;
  // The log file's identity. Size/mtime alone cannot tell a replaced file from a grown one:
  // rotation renames events.jsonl away and a fresh log grows in its place, and a fresh file
  // whose size already exceeds the cached offset would be read from that offset and fold a
  // different log's bytes into the old folds. The inode pins the file the folds cover.
  dev: number;
  ino: number;
  fileCovers: boolean;
  hadEvents: boolean;
  firstEventTs?: number;
  days: Map<string, DayFold>;
  /** The run_start pairing (the pairing's `${role}#${run}` keys → the start's model) for this
   * window, grown as
   * run_start lines fold in, so a run_end appended after its start still attributes its
   * output tokens to a model across the memo's append path — the foldUsageEvent third
   * argument both the append and the full re-read path hand it. */
  runModels: Map<string, string>;
  /** The main is-red / passing-check / culprit events folded so far, in fold order — the
   * retained input the report's per-day main-red walk (src/report/report-main-red.ts)
   * reads. Only the three shapes it needs are kept, so the list stays tiny across the
   * append-only fold. */
  redEvents: HarnessEvent[];
  /** The hold events folded so far, in fold order — openers/closers of the four team-wide
   * gates, plus `role_cap_paused`/`role_cap_resumed` for the per-role cap walk; the retained
   * input both report hold walks read. Same retention rule as `redEvents`: only the events
   * the walks need are kept. */
  holdEvents: HarnessEvent[];
}

/** Bounded memo of window folds. Eight entries cover a dashboard flipping among a few day
 * counts plus the midnight rollover's new fromKey; oldest-insertion eviction (Map preserves
 * insertion order) keeps the memory bound to a handful of per-day accumulator maps. */
const reportFoldCache = new Map<string, ReportFoldEntry>();
const REPORT_FOLD_CACHE_MAX = 8;

/** The `Record<string, number>`-valued field names of a report shape `S` — its map cells.
 * Derived from the shape the same way report-data.ts's `DayMapKey` derives `ReportDay`'s, so
 * a key that names no cell the shape declares is a compile error at its spread site, not a
 * stray key in the report JSON. */
type ShapeMapKeys<S extends object> = {
  [K in keyof S]-?: NonNullable<S[K]> extends Record<string, number> ? K : never;
}[keyof S];

/** Build one object-literal spread cell for a per-slice role/product map only when the map has
 * entries (`map` non-empty), so an entry-free window omits the field instead of carrying an
 * empty map. The single home of that guard for both window collectors — the day report's and
 * the trailing-window totals object-literal spreads all followed it inline before. The first
 * type argument is the shape the cell spreads into, which pins `key` to that shape's map
 * cells (`ShapeMapKeys`). */
export function nonemptyObj<S extends object, K extends ShapeMapKeys<S> = ShapeMapKeys<S>>(
  key: K,
  map: Record<string, number>,
): Partial<Record<K, Record<string, number>>> {
  return Object.keys(map).length > 0 ? ({ [key]: map } as Record<K, Record<string, number>>) : {};
}

/** The base roles a report scope names: undefined and an empty list mean no scope (the team
 * report); otherwise each id folded through `baseRoleOf`, deduplicated in first-seen order, so
 * `feature-2,feature` is one base. */
export function scopeBases(role: string | readonly string[] | undefined): string[] | undefined {
  if (role === undefined) return undefined;
  const ids = asList(role);
  if (ids.length === 0) return undefined;
  return distinctOrdered(ids.map((id) => baseRoleOf(id)));
}

/** Fold every key of a per-role-id count/cost map through its base role, so `feature-2` joins
 * `feature` and the map is keyed by base role. The single home of the fold — the day
 * renderer's cost-per-commit path folds each day's raw map and then folds it once (previously
 * inline per entry), and the --since renderer folds an already-aggregated window map — so the
 * two cannot drift on what an instance key joins into. Addition is associative and
 * `baseRoleOf` is deterministic, so accumulating per-id then folding once (or per entry) is
 * identical; the helper takes an already-aggregated map either way. */
export function foldBaseRoles(map: Record<string, number>): Record<string, number> {
  const folded: Record<string, number> = {};
  for (const [id, c] of Object.entries(map)) addTo(folded, baseRoleOf(id), c);
  return folded;
}

/** Sum a per-role-id count/cost map over the scoped base roles: instance keys (`feature-2`)
 * fold into their base (`feature`), so a scoped report aggregates a whole role group exactly
 * as the per-role cap's group does. Runs/tokens/cost are keyed by exact role id while commits are
 * already base-role keyed; running every key through `baseRoleOf` reads both shapes the same
 * and returns 0 when nothing matches. */
export function roleSum(record: Record<string, number>, bases: string | readonly string[]): number {
  const list = asList(bases);
  let sum = 0;
  for (const [key, n] of Object.entries(record)) {
    if (list.includes(baseRoleOf(key))) sum += n;
  }
  return sum;
}

/** Narrow a per-role-id count/cost map to the scoped base roles, one entry per base keyed by
 * that base; a role absent from the map (no runs, or no nonzero cost) yields no entry, never
 * a zero one — the same zero-means-absent rule the team render applies. Used by the
 * role-scoped collectors so a scoped series derives from the fold's per-role maps without
 * inventing entries. */
export function narrowToRole(
  record: Record<string, number>,
  bases: string | readonly string[],
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const base of asList(bases)) {
    const n = roleSum(record, base);
    if (n !== 0) out[base] = n;
  }
  return out;
}

/** A per-role map scoped to the base roles of a report: the full map as-is when no scope is
 * set (a team report), else the same map narrowed to `bases` — narrowToRole's zero-means-absent
 * rule, so a scoped report never invents a zero entry. The one home of the "keep everything,
 * or keep only the named base role" rule: all 21 per-role, reason-keyed, and team-attribution
 * fields of the `--since` report's output shape through it — the four team maps
 * (costByProvider, notionalByProvider, notionalByBackend, runsByModel) narrow to empty in a
 * scoped window (a provider/backend/model is not a role) but still shape through it — so the
 * scoping rule cannot drift between them. */
export function scopedByRole(
  record: Record<string, number>,
  bases: readonly string[] | undefined,
): Record<string, number> {
  return bases === undefined ? record : narrowToRole(record, bases);
}

/** The scalar twin of scopedByRole: the same "team sums the whole map, a scope sums only
 * the base roles" rule for one number — the full map's sum for a team report, else roleSum
 * over the bases. The four totals sums (prompt, cache-read, pre-edit, failed runs) in
 * report-since-data.ts's sinceScopedTotals read it, so the scalar and map sides of the
 * scope rule cannot drift apart. */
export function scopedSum(
  record: Record<string, number>,
  bases: readonly string[] | undefined,
): number {
  return bases === undefined ? sumValues(record) : roleSum(record, bases);
}

function dayFoldFor(entry: ReportFoldEntry, dayKey: string): DayFold {
  let fold = entry.days.get(dayKey);
  if (!fold) {
    // zeroUsageFold's shared shape minus the window totals DayFold keeps none of: no `runs`
    // (the series derives runs from runsByRole) and no `mergeFailed` (absent until the
    // first merge_failed).
    fold = { ...zeroUsageFold() };
    entry.days.set(dayKey, fold);
  }
  return fold;
}

/** Fold one already-parsed event into a cache entry: only in-window events (a non-null day
 * on or after fromKey) count, matching readWindowEvents's event list; the first such event
 * seen takes firstEventTs. The one home of the fold body, shared by the incremental append
 * path (foldLineInto) and the full re-read path, so the two can never drift. */
function foldEventInto(entry: ReportFoldEntry, ev: HarnessEvent): void {
  const dayKey = eventDayKey(ev);
  if (dayKey === null || dayKey < entry.fromKey) return;
  if (!entry.hadEvents) {
    entry.hadEvents = true;
    entry.firstEventTs = typeof ev.ts === "number" ? ev.ts : undefined;
  }
  if (isRedMain(ev) || isPassingMainCheck(ev) || ev.type === "main_culprit") entry.redEvents.push(ev);
  if (
    GATE_OPENER_TYPES.has(ev.type) ||
    GATE_CLOSER_TYPES.has(ev.type) ||
    ROLE_CAP_TYPES.has(ev.type) ||
    RATE_LIMIT_TYPES.has(ev.type)
  ) {
    entry.holdEvents.push(ev);
  }
  // Grow the start→model pairing before folding the event, so a run_end folded here can
  // already see a run_start that preceded it in the same stream. applyRunStartModel is
  // runStartModelMap's rule spelled against one event: a later start for the same key
  // replaces the earlier one even when it names no model (a model-less rerun after
  // `reset-counters` reuses a run number and must not inherit the previous run's model).
  applyRunStartModel(entry.runModels, ev);
  foldUsageEvent(dayFoldFor(entry, dayKey), ev, entry.runModels);
}

/** Parse one appended log line and fold it; a torn or non-event line folds nothing. */
function foldLineInto(entry: ReportFoldEntry, line: string): void {
  const ev = parseEventLine(line);
  if (ev) foldEventInto(entry, ev);
}

/** The event-log half of collectReport, memoized: a dashboard re-fetching /api/report every
 * poll re-read and re-parsed the whole window's log bytes each time (~6.8 MB and tens of ms
 * on this repo's own day log, growing toward the 16 MB rotation cap). Now a request whose
 * log has not changed costs one stat; growth folds only the appended complete lines
 * (readCompleteLines holds back a torn trailing write, so it is folded whole next call).
 * Same size with a changed mtime, a shrunken file (rotation or rewrite), or a new fromKey
 * falls back to the full readWindowEvents pass — the fallback re-derives everything, so a
 * mis-fold can only come from the append assumption, and rotation's whole-file replace
 * always hits the shrink arm. The entry's coverage parts are pinned by the cache key:
 * fromKey and file bytes decide them, so an advancing window re-derives fresh instead of
 * carrying yesterday's proof forward. */
export function foldWindowEvents(root: string, fromKey: string): ReportFoldEntry {
  const key = `${root}\0${fromKey}`;
  const { size, mtimeMs, dev, ino } = statIdentityOrZero(statOrNull(eventsLogPath(root)));
  const cached = reportFoldCache.get(key);
  if (
    cached &&
    sameStatIdentity(
      { dev, ino, mtimeMs, size },
      { dev: cached.dev, ino: cached.ino, mtimeMs: cached.mtimeMs, size: cached.offset },
    )
  ) {
    memoSetLru(reportFoldCache, key, cached, REPORT_FOLD_CACHE_MAX);
    return cached;
  }
  if (cached && size > cached.offset && dev === cached.dev && ino === cached.ino) {
    const { lines, end } = readCompleteLines(eventsLogPath(root), cached.offset, size);
    if (end > cached.offset) {
      for (const line of lines) foldLineInto(cached, line);
      cached.offset = end;
      cached.mtimeMs = mtimeMs;
      return cached;
    }
    // Grown but no complete line yet (a torn write in flight): reuse the folds; the next
    // request sees the completed line and folds it then.
    return cached;
  }
  const raw = readWindowEvents(root, fromKey);
  const entry: ReportFoldEntry = {
    root,
    fromKey,
    // The scan's own end, not the outer `size`: an event appended between that stat and the
    // read is already folded, and seeding the offset from the stale size would fold it again
    // on the next append (readTailTextWithEnd's coveredEnd is exactly where the scan stopped).
    offset: raw.liveEnd,
    mtimeMs,
    dev,
    ino,
    fileCovers: raw.coversFullWindow,
    hadEvents: false,
    days: new Map(),
    redEvents: [],
    holdEvents: [],
    runModels: new Map(),
  };
  for (const ev of raw.events) foldEventInto(entry, ev);
  memoSetLru(reportFoldCache, key, entry, REPORT_FOLD_CACHE_MAX);
  return entry;
}
