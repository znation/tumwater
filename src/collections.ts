/** Generic collection shaping shared across the harness — pure, no I/O, no domain types, so
 * any layer may import it: grouping, counter seeding, and the deterministic count/key ranking.
 * Small by design: the harness prefers one named home for a repeated shape over a grab-bag
 * utilities module. */

/** Group items by a key, preserving first-seen key order and input order within each group.
 * The single home of the "append to a Map of arrays" step, shared by the event bucketers
 * (history-queued.ts's bucketMergeEvents and failure/failure-time-spend.ts's rejected-by-role
 * pass) and the team-hold poll's observations-by-provider grouping (team-polls.ts's
 * pollTeamHold), so those sites cannot drift on how a missing key is seeded. Returns a fresh
 * Map; the input is never mutated. */
export function groupBy<T, K>(items: Iterable<T>, key: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    getOrCreate(groups, key(item), () => []).push(item);
  }
  return groups;
}

/** The distinct items of an iterable, in first-seen order — the single home of the
 * `seen.includes -> push` dedupe, shared by the report
 * scope fold (report/report-fold.ts's scopeBases), and the rest of the harness's
 * `[...new Set(...)]` dedupes (cli-completion.ts's commands/config keys, cli-operator-commands.ts's
 * role lists, text.ts's splitCommaListUnique/pathTokens, startup-gates.ts's backendsInUse,
 * failure-data.ts's delta roles, doctor-backlog.ts's watched set, doctor-orphans.ts's pid
 * list, main-known-failures.ts's knownMainFailures, cli-help.ts's suggestCommand candidates),
 * so those sites cannot drift on how a repeat is skipped. Returns a fresh array; the input
 * is never mutated. (The dashboard's
 * role-scope builder in ui/gui/gui-client-report.ts keeps its own copy by design: it runs
 * in the browser, where harness modules cannot be imported.) */
export function distinctOrdered<T>(items: Iterable<T>): T[] {
  const seen: T[] = [];
  for (const item of items) if (!seen.includes(item)) seen.push(item);
  return seen;
}

/** Return `map`'s value for `key`, creating and storing `make()`'s result first when the key is
 * absent — the single home of the `map.get(key) ?? fresh; …; map.set(key, value)` step, shared
 * by the failure digest's per-role stats, outcome, and prompt-token accumulators
 * (failure-data.ts and failure-prompt-stats.ts),
 * its time-and-spend per-role row (failure-time-spend.ts), the team hold's provider+kind grouping
 * (team-hold.ts), the error-storm reducer's roles-by-key set (src/team/team-error-storm.ts), and
 * `groupBy` above, so those sites cannot drift on how a missing key is seeded. `make` runs only
 * when the key is absent. A stored value of `undefined` reads as absent, matching the `??` idiom
 * this replaces; the callers above never store one. */
export function getOrCreate<K, V>(map: Map<K, V>, key: K, make: () => V): V {
  const existing = map.get(key);
  if (existing !== undefined) return existing;
  const created = make();
  map.set(key, created);
  return created;
}

/** Filter a list by a keep predicate, returning the kept items and each kept item's 1-based
 * position in the original list — the single home of the "keep some, but number by the whole
 * list" step, shared by `scopePostReviews` (src/review/post-merge-review-render.ts), so
 * `tumwater reviews --role` keeps the same whole-queue positions a later
 * position-addressed verb (`--accept`) still addresses. The predicate runs
 * once per item, in input order; positions run 1..length, not a kept-only renumbering. */
export function filterKeepPositions<T>(items: readonly T[], keep: (item: T) => boolean): { kept: T[]; positions: number[] } {
  const positions: number[] = [];
  const kept = items.filter((item, i) => {
    const isKept = keep(item);
    if (isKept) positions.push(i + 1);
    return isKept;
  });
  return { kept, positions };
}

/** Increment a Map counter, seeding a missing key at 1 — the single home of the
 * `map.set(k, (map.get(k) ?? 0) + 1)` step, shared by the failure-spread kind tally
 * (src/team/team-failure-spread.ts), the diff multiset's line tally (merge/merge-diff.ts), the
 * section-title tally (backlog/backlog-structure.ts), the logs' per-type tally
 * (cli/cli-log-commands.ts), the flaky-check tally
 * (doctor/doctor-project-checks.ts), the multi-runner base tally
 * (orchestrator/orchestrator-scheduling.ts), the running/idle per-base permit tallies
 * (scheduling/claims.ts), the live-series first-word tally
 * (prompt/notes-backlog.ts), the post-merge review rejections' per-role tally
 * (review/post-merge-review.ts), the issues mirror's fix-walk issue tally
 * (github/issue-close.ts's groupFixWalk), and the prompt anchor's changed-file rank tally
 * (prompt/since-last-run.ts's rankedFiles) — so those sites cannot drift on how a missing
 * key is seeded. */
export function increment<K>(map: Map<K, number>, key: K): void {
  map.set(key, (map.get(key) ?? 0) + 1);
}

/** Add `amount` to a plain-object counter, seeding a missing key at `amount` — the record
 * sibling of `increment`, the single home of the `record[key] = (record[key] ?? 0) + n`
 * step (the seed matters because `noUncheckedIndexedAccess` reads every entry as possibly
 * undefined), shared by the failure digest's outcome tally per role (failure-data.ts) and its
 * per-cell notional row (failure-time-spend.ts), the usage report's window role totals
 * (report-render.ts), its per-day fold's run, cost and merge-outcome tallies
 * (report-usage-fold.ts), the day report's backlog counts and series-total roll-up
 * (report-data.ts), the hold-time fold's per-key sums (report-holds.ts), the history
 * summary's row tally (history-data.ts), the merge usage's notional totals and per-backend
 * tally (merge-slot.ts), the runner state's error streak (run-apply.ts), and the
 * exit-summary round's outcome tally (cli/cli-start-summary.ts), so those sites cannot
 * drift on how a missing key is seeded. The test duration reporter
 * (test/test-durations-reporter.ts) keeps its own copy: it imports no tumwater module by
 * design, since node --test loads it into its own parent process.
 *
 * The seed reads an OWN property (Object.hasOwn), not a bare `record[key] ?? 0`: the
 * custom-role name charset admits "constructor", an Object.prototype key, whose inherited
 * function would otherwise be the seed — storing `function Object() …5` and turning every
 * later `roleSum`/report total into string concatenation (BUGS.md 2026-10-10). The write is
 * an `Object.defineProperty`, not a plain `record[key] = …`: the latter assignment to
 * `__proto__` (another Object.prototype key, reachable through a failing-test name) would
 * trigger the inherited setter and create no own key, silently dropping the count. A
 * defineProperty with the default attribute flags (writable, enumerable, configurable)
 * writes every other key exactly as plain assignment would, so an own `__proto__` key is
 * the only behavior this changes. */
export function addTo<K extends string>(
  record: Partial<Record<K, number>>,
  key: K,
  amount: number,
): void {
  const current = Object.hasOwn(record, key) ? record[key] : 0;
  Object.defineProperty(record, key, {
    value: (current ?? 0) + amount,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

/** Set `key` to `value` in a bounded memo `cache`, moving an existing key to the LRU tail
 * (delete + re-set, so a re-read at the cap does not evict itself) and, when the map would
 * exceed `max` entries, dropping the oldest (first-inserted) one. The single home of the
 * bounded-memo discipline — the `delete(key); set(key, …)` refresh and the
 * `keys().next().value` oldest-eviction — shared by the report fold (report-fold.ts's
 * reportFoldCache), the failure digest (failure-data.ts's failureDigestCache), the baseline
 * verdict cache (main-baseline.ts's baselineCache), the rebase memo
 * (merge-git.ts's rebaseMemo), and the redeploy walk cache (redeploy-target.ts's
 * redeployWalkCache), so those sites cannot drift on
 * how a hit is refreshed or an over-cap cache drained. After any call the map holds at most
 * `max` entries. */
export function memoSetLru<K, V>(cache: Map<K, V>, key: K, value: V, max: number): void {
  if (cache.has(key)) cache.delete(key);
  if (cache.size >= max) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

/** Trim `arr` in place so it holds at most `max` elements, keeping only the newest (last) `max`
 * and dropping the whole overflow from the front in one splice — the single home of the
 * "keep the newest capped buffer" discipline that src/ui/transcript.ts's feedEntries and
 * src/history/history.ts's `logs --follow` buffer both hand-rolled before, so those sites
 * cannot drift on how an over-cap buffer is drained. Batch appends may overflow by more than
 * one at a time, so the whole excess is dropped rather than a single element; an `arr` already
 * at or under `max` is untouched. Mutates `arr` in place and returns nothing. (Deliberately
 * unlike the per-element ring drains of src/scheduling/backoff.ts and src/orchestrator/
 * orchestrator-launch.ts, which shift one entry at a time as they push — each is a different
 * shape and keeps its own copy.) */
export function trimToLast<T>(arr: T[], max: number): void {
  if (arr.length > max) arr.splice(0, arr.length - max);
}

/** One deterministic ranking rule: count descending, then key ascending, so equal counts always
 * order the same way. These two helpers are the single home of that rule; every surface that
 * ranks counters by count calls one of them rather than re-implementing the comparator —
 * `rankCountEntries` serves the `[key, count]` entry shape (src/report/report-render.ts's
 * rankedRoleMap, src/team/team-failure-spread.ts's strongest-kind pick) and `rankByCount` serves
 * callers whose counts are fields or computations on other shapes (src/failure/failure-cluster.ts's
 * clusters and src/team/team-error-storm.ts's strongest-cause pick; failure-data.ts's outcome
 * table and failure-time-spend.ts's time-and-spend table). `sortByValueDesc` is the deliberate
 * sibling for the same value-descending shape that wants a code-unit tiebreak
 * instead of localeCompare, and unlike these two it sorts its input array in place. The one
 * deliberate exception to both orderings is ui/gui/gui-client-report-chart.ts's reportRoleOrder,
 * which keeps its own copy by design: it runs in the browser, where harness modules cannot be
 * imported.
 * These two helpers return a fresh sorted array; their input is never mutated. */
export function rankByCount<T>(
  items: Iterable<T>,
  count: (item: T) => number,
  key: (item: T) => string,
): T[] {
  return [...items].sort((a, b) => count(b) - count(a) || key(a).localeCompare(key(b)));
}

/** Split a list into its first `top` entries and how many were cut off — the pairing five call
 * sites built by hand as `items.slice(0, N)` beside `Math.max(0, items.length - N)`. `visible`
 * aliases `items` when it already fits; `hidden` is `max(0, items.length - top)`, which the
 * slice-length arithmetic yields without the explicit clamp (a slice never returns more than
 * `top` even when the list is shorter). Shared by the merge-intent and conflict-hunk caps
 * (merge-git.ts), the failure digest's loss-cause and message-cluster tops (failure-time-spend.ts
 * and failure-cluster.ts), and the answered-questions cap (backlog-question-answer.ts), so those
 * cuts cannot drift on how the remainder is counted. */
export function topAndHidden<T>(items: readonly T[], top: number): { visible: T[]; hidden: number } {
  const visible = items.slice(0, top);
  return { visible, hidden: items.length - visible.length };
}

/** The lower median of a non-empty numeric list: the middle value, or the smaller of the
 * middle two for an even count. Returns a fresh sorted copy; the input is never mutated.
 * Shared by report-data.ts's per-day medians, doctor-project-checks.ts's and doctor-backlog.ts's
 * 24 h phrase medians. (failure-prompt-stats.ts's `median` is deliberately different: the mean of
 * the middle two for an even count.) An empty list is refused by name: the index read would
 * hand back undefined as a number and silently poison a caller's field, and every caller in
 * the tree guards, so the guard stands for the future and direct callers the single home
 * invites — the same policy as events/event-window.ts's assertReportSinceMs. */
export function lowerMedian(values: number[]): number {
  if (values.length === 0)
    throw new Error("lowerMedian needs at least one value (an empty list has no median)");
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)] as number;
}

/** The lower median and the maximum of a positive-value set, or null when it is empty: the
 * shared reduction every doctor "how long did X take" row performs on its positive samples
 * (doctor-project-checks.ts's durationPhrase and doctor-backlog.ts's mergeWaitPhrase each
 * spelled the empty-guard then lowerMedian + Math.max by hand), so the median/max pair and the
 * nothing-to-report rule cannot drift between them. */
export function medianAndMax(values: readonly number[]): { median: number; max: number } | null {
  if (values.length === 0) return null;
  return { median: lowerMedian([...values]), max: Math.max(...values) };
}

/** Ascending string comparator by UTF-16 code unit — the locale-independent order a bare `.sort()`
 * uses, unlike `localeCompare` (which `rankByCount` uses for its tiebreak). Used directly by
 * src/cli/cli-start-summary.ts, src/cli/cli-completion.ts, src/cli/cli-log-commands.ts,
 * src/history/history-data.ts, src/review/post-merge-review.ts, src/review/quarantine-render.ts,
 * src/budget/budget.ts and src/change/change-data.ts, and by `sortByValueDesc` for its tiebreak. */
export function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Rank `[key, value, …]` pairs by value descending, breaking ties in code-unit order
 * (compareCodeUnits — the locale-independent order, unlike rankByCount's localeCompare), so
 * equal values always order the same way. The single home of that comparator, which
 * src/cli/cli-log-commands.ts's per-type event-count lines and src/report/report-render.ts's
 * mergeDone sort hand-rolled before; `…rest` lets a site carry extra trailing fields
 * (report-render's third column) through the sort untouched. Mutates and returns the input
 * array, matching the `.sort()` the call sites replaced. */
export function sortByValueDesc<K extends string, Rest extends unknown[]>(
  entries: Array<[K, number, ...Rest]>,
): Array<[K, number, ...Rest]> {
  return entries.sort((a, b) => b[1] - a[1] || compareCodeUnits(a[0], b[0]));
}

/** Sort `[key, …]` entry pairs by their string key ascending — the single home of the
 * `entries.sort(([a], [b]) => a.localeCompare(b))` step, shared by the budget check's
 * capped-role rows (doctor-holds.ts's checkBudget) and the doctor's provider standing-holds
 * rows (doctor-holds.ts's checkProviderHolds), so those sites cannot drift on how a possibly
 * `undefined` key (a rate-limit hold recorded with no provider) orders. A missing key sorts
 * first: the `(a ?? "")` guard exists for the holds site alone, and on a defined string it is
 * a no-op, so the budget site orders identically. Returns a fresh sorted
 * array; the input is never mutated. (Deliberately unlike the value-descending `sortByValueDesc`
 * and the count-then-key `rankCountEntries` above, which sort by a different axis. Also used to
 * stabilize a Map's insertion order before an assertion in test/once-round.test.ts.) */
export function sortEntriesByKey<K extends string | undefined, T>(
  entries: Array<[K, T]>,
): Array<[K, T]> {
  return [...entries].sort(([a], [b]) => (a ?? "").localeCompare(b ?? ""));
}

/** Sort objects with a `role` string field ascending by role — the single home of the
 * `(a, b) => a.role.localeCompare(b.role)` step that just-sorts by role alone, shared by the
 * runner-state rows (doctor-holds.ts's loadRunnerStates) and the per-role prompt summary
 * (failure-prompt-stats.ts's promptStatsFor), so those sites cannot drift on how roles order. This
 * is the plain single-key form; the multi-key comparators that carry role as a secondary
 * tiebreak (status-model.ts's sortRolesByState, failure-data.ts's deltaRows, and
 * the GUI page's browser copy gui-client-model.ts) sort by a different axis and are
 * deliberately not routed through it. Returns a fresh sorted array; the input is never mutated. */
export function sortByRoleAscending<T extends { role: string }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => a.role.localeCompare(b.role));
}

/** rankByCount for `[key, count]` entry pairs (count first): src/report/report-render.ts's
 * rankedRoleMap, src/team/team-failure-spread.ts's strongest-kind pick, and
 * src/doctor/doctor-contention-checks.ts's check-wait and provider-wait rankings. */
export function rankCountEntries<K extends string>(
  entries: Iterable<[K, number]>,
): [K, number][] {
  return rankByCount(entries, (e) => e[1], (e) => e[0]);
}

/** Sum a plain-object counter's values — the single home of the
 * `Object.values(map).reduce((sum, n) => sum + n, 0)` step. Shared by the per-day total fold,
 * the `--since` window's prompt/cache/pre-edit cell, the day table's runs column, and the
 * failure digest's count tally, and the report tests' per-day/per-role sums. Reads with
 * `Object.values` and adds whatever the own values are; a missing map is the caller's job
 * to pass as `{}`. */
export function sumValues(record: Partial<Record<string, number>>): number {
  let sum = 0;
  for (const n of Object.values(record)) sum += n ?? 0;
  return sum;
}
