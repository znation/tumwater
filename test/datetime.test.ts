import test from "node:test";
import assert from "node:assert/strict";
import { DAY_MS, HOUR_MS, boundedWindowLine, clockHm, dateStamp, daysBetween, dayAt, dayKey, dayLabel, dayWindow, formatAge, formatClock, formatDate, formatTime, formatTimestamp, humanAgo, humanSeconds, humanUntil, monthDay, nextRunPhrase, pad2, prunePhrase, reportWindow, secondsSince, secondsUntil, secondsUntilUnixStamp, sinceWindowLine, stampAtOrBefore } from "../src/text/datetime.js";
import { clockOf, dateOf } from "./helpers/oracles.js";

// datetime.ts is the single home of local date/time formatting and calendar-day arithmetic
// (the transcript run separators, status table's last-run cell, daily-budget day stamps,
// and both reports' day windows render through it). These tests pin the documented contract
// directly instead of only through one indirect case per consumer.

test("HOUR_MS / DAY_MS are the canonical hour and day in ms, day composed from hour", () => {
  // Pin the two exported constants the window/retention constants across the tree derive
  // through, so a single spelling of "an hour/day in ms" is the one source of truth.
  assert.equal(HOUR_MS, 60 * 60 * 1000);
  assert.equal(HOUR_MS, 3_600_000);
  assert.equal(DAY_MS, 24 * HOUR_MS);
  assert.equal(DAY_MS, 86_400_000);
});

test("dayAt returns local midnight offset from the given instant, rolling month/year edges", () => {
  const now = new Date(2026, 2, 1, 14, 30, 5); // 2026-03-01 14:30 local
  assert.equal(dateOf(dayAt(0, now)), "2026-03-01");
  assert.equal(dateOf(dayAt(1, now)), "2026-02-28"); // crosses the month edge
  assert.equal(dateOf(dayAt(3, now)), "2026-02-26");
  // The time of day of `now` is discarded (midnight), so day-key arithmetic is stable.
  assert.equal(dayAt(0, now).getHours(), 0);
  assert.equal(dayAt(0, now).getMinutes(), 0);
  assert.equal(dayAt(0, now).getSeconds(), 0);
});

test("formatDate renders the local calendar date, zero-padded, from date parts alone", () => {
  // Direct pin against literal local dates (built from year/month/day parts, never via
  // dayAt): this is the independent oracle for the day-key format itself, complementing the
  // dayAt test above, which checks day arithmetic through this same format.
  assert.equal(formatDate(new Date(2026, 2, 1, 14, 30, 5)), "2026-03-01"); // time of day ignored
  assert.equal(formatDate(new Date(2026, 0, 5)), "2026-01-05"); // single-digit month and day pad
  assert.equal(formatDate(new Date(2026, 11, 31)), "2026-12-31");
});

test("dayWindow bounds a trailing window of `days` local calendar days ending today", () => {
  const now = new Date(2026, 2, 1, 14, 30, 5); // 2026-03-01 14:30 local
  assert.deepEqual(dayWindow(1, now), { from: "2026-03-01", to: "2026-03-01" });
  // The far edge crosses the month/year edge through dayAt's midnight arithmetic.
  assert.deepEqual(dayWindow(3, now), { from: "2026-02-27", to: "2026-03-01" });
});

test("dayLabel is singular at one day and plural otherwise", () => {
  assert.equal(dayLabel(1), "1 day");
  assert.equal(dayLabel(2), "2 days");
  assert.equal(dayLabel(14), "14 days");
});

test("reportWindow renders one shared header line, singular at one day", () => {
  assert.equal(
    reportWindow("2026-08-29", "2026-09-11", 14, "events.jsonl", "rotated at 16 MB"),
    "Window: 2026-08-29 → 2026-09-11 (14 days) · source: events.jsonl (rotated at 16 MB)",
  );
  assert.equal(
    reportWindow("2026-09-11", "2026-09-11", 1, "events.jsonl", "rotated at 16 MB"),
    "Window: 2026-09-11 → 2026-09-11 (1 day) · source: events.jsonl (rotated at 16 MB)",
  );
});

test("pad2 zero-pads to two digits and leaves longer numbers alone", () => {
  assert.equal(pad2(0), "00");
  assert.equal(pad2(5), "05");
  assert.equal(pad2(9), "09");
  assert.equal(pad2(10), "10");
  assert.equal(pad2(59), "59");
  assert.equal(pad2(100), "100", "already two digits wide is not truncated");
});

test("formatTime renders the zero-padded local wall clock from date parts alone", () => {
  assert.equal(formatTime(new Date(2026, 2, 1, 14, 30, 5)), "14:30:05");
  assert.equal(formatTime(new Date(2026, 2, 1, 3, 7, 9)), "03:07:09", "single-digit parts pad");
  // Direct pin against the raw-local-parts clock oracle (never a UTC-derived readback) so a
  // drift to UTC rendering fails here rather than matching the constructor's own timezone.
  const d = new Date(2026, 2, 1, 23, 59, 59);
  assert.equal(formatTime(d), clockOf(d));
});

test("formatClock is the epoch-ms form of formatTime, from one local Date", () => {
  const oracle = (ms: number) => formatTime(new Date(ms));
  const at = new Date(2026, 2, 1, 14, 30, 5).getTime();
  assert.equal(formatClock(at), "14:30:05");
  assert.equal(formatClock(at), oracle(at));
});

test("dayKey is the LOCAL calendar day of the instant, never the UTC date", () => {
  // Pin the local-day rule at both edges of the local day, where a UTC-based implementation
  // disagrees in every non-UTC timezone: late evening reads as the next UTC date west of
  // UTC, just after midnight reads as the previous UTC date east of it. Whichever side the
  // runner's timezone is on, at least one of the two pins a UTC drift.
  const oracle = (ms: number) => formatDate(new Date(ms));
  const evening = new Date(2026, 2, 1, 23, 30, 0).getTime();
  const justAfterMidnight = new Date(2026, 2, 1, 0, 30, 0).getTime();
  assert.equal(dayKey(evening), "2026-03-01");
  assert.equal(dayKey(evening), oracle(evening), "evening edge stays the local date");
  assert.equal(dayKey(justAfterMidnight), "2026-03-01");
  assert.equal(dayKey(justAfterMidnight), oracle(justAfterMidnight), "post-midnight edge stays the local date");
});

test("formatTimestamp renders date and clock from ONE Date, so its halves cannot disagree", () => {
  // The documented invariant: the date half and the time half come from the same instant.
  // Both edges here sit either side of local midnight, where a timestamp assembled from two
  // Date reads (or a UTC-based date half) would show a date/time pair no clock ever displayed.
  const justBeforeMidnight = new Date(2026, 2, 1, 23, 59, 59).getTime();
  const justAfterMidnight = new Date(2026, 2, 2, 0, 0, 1).getTime();
  assert.equal(formatTimestamp(justBeforeMidnight), "2026-03-01 23:59:59");
  assert.equal(formatTimestamp(justAfterMidnight), "2026-03-02 00:00:01");
  // One-instant consistency: the halves always join into the parts' own date and time.
  const at = (h: number, m: number, s: number) => new Date(2026, 4, 15, h, m, s).getTime();
  for (const ms of [at(0, 0, 0), at(9, 5, 3), at(23, 59, 59)]) {
    const d = new Date(ms);
    const dateHalf = formatDate(d);
    const timeHalf = formatTime(d);
    assert.equal(formatTimestamp(ms), `${dateHalf} ${timeHalf}`);
  }
});

test("formatTimestamp renders a non-finite instant as the em dash, never NaN", () => {
  // A corrupt event `ts` reaches these surfaces through the real read paths, and new Date(NaN)
  // would print "NaN-NaN-NaN NaN:NaN:NaN" from every one. The em dash is the project's "no
  // value" marker (history's unpaired duration), so a stamp that cannot be known reads so.
  for (const bad of [NaN, Infinity, -Infinity]) {
    assert.equal(formatTimestamp(bad), "—");
  }
  // Finite but past Date's ±8.64e15 ms range: JSON's `1e16` parses to a finite number whose
  // Date is Invalid Date, and the getters would print "NaN-NaN-NaN NaN:NaN:NaN".
  assert.equal(formatTimestamp(1e16), "—");
  assert.equal(formatTimestamp(-1e16), "—");
  // The boundary values Date CAN represent still render — the expectation from the Date's own
  // getters (the local-time oracle the other formatTimestamp test uses), not a fixed string.
  for (const edge of [8.64e15, -8.64e15]) {
    const d = new Date(edge);
    assert.equal(formatTimestamp(edge), `${formatDate(d)} ${formatTime(d)}`);
  }
});

test("humanSeconds buckets sub-second-to-day spans compactly", () => {
  // Each value sits well inside its bucket so the rounding edge cannot flip it.
  assert.equal(humanSeconds(45), "45s", "sub-minute reads seconds");
  assert.equal(humanSeconds(120), "2m", "sub-hour reads minutes");
  assert.equal(humanSeconds(3 * 3600), "3h", "sub-day reads hours");
  assert.equal(humanSeconds(90 * 86400), "90d", "days read days, not an hour count");
  // A day-plus-a-few-hours span rounds to whole days.
  assert.equal(humanSeconds(3 * 86400 + 2 * 3600), "3d");
  // A rounding carry rolls into the next bucket instead of printing "60m" or "24h".
  assert.equal(humanSeconds(3599), "1h", "59m59s rounds up into the hour bucket");
  assert.equal(humanSeconds(86399), "1d", "23h59m59s rounds up into the day bucket");
});

test("humanUntil renders how-long-until an instant in one call", () => {
  const now = new Date(2026, 9, 4, 12, 0, 0).getTime();
  // Future instant reads the same compact span humanSeconds gives from secondsUntil.
  assert.equal(humanUntil(now + 120_000, now), "2m");
  assert.equal(humanUntil(now + 3 * 3600_000, now), "3h");
  assert.equal(humanUntil(now + 90 * 86400_000, now), "90d");
  // A past instant clamps to 0s, matching secondsUntil's no-negative guarantee.
  assert.equal(humanUntil(now - 1000, now), "0s");
});

test("prunePhrase names the next prune pass instead of a 0s countdown for a cutoff just ahead", () => {
  const now = new Date(2026, 9, 4, 12, 0, 0).getTime();
  assert.equal(prunePhrase(now - DAY_MS - 1000, 1, now), "prune deadline passed, goes at the next prune pass");
  assert.equal(
    prunePhrase(now - DAY_MS + 400, 1, now),
    "prune deadline imminent, goes at the next prune pass",
    "under half a second ahead rounds to a 0s countdown otherwise",
  );
  assert.equal(prunePhrase(now - DAY_MS + 60_000, 1, now), "prune deadline in 1m");
  assert.equal(prunePhrase(now, 0, now), "retention is off, so this patch is never pruned");
});

test("daysBetween counts whole calendar days, across DST and in either direction", () => {
  assert.equal(daysBetween("2026-10-16", "2026-10-16"), 0);
  assert.equal(daysBetween("2026-03-01", "2026-04-01"), 31);
  assert.equal(daysBetween("2026-10-20", "2026-10-16"), -4);
});

test('secondsSince and secondsUntil round to whole seconds and never go negative, and humanAgo reads the same span with the ago suffix', () => {
  const now = new Date(2026, 9, 4, 12, 0, 0).getTime();
  assert.equal(secondsSince(now - 1499, now), 1);
  assert.equal(secondsSince(now - 1500, now), 2);
  // A future instant clamps to zero.
  assert.equal(secondsSince(now + 5000, now), 0);
  assert.equal(secondsUntil(now + 120_000, now), 120);
  assert.equal(secondsUntil(now - 1000, now), 0);
  // secondsUntilUnixStamp folds a unix-seconds stamp (×1000) into the same clamp/round.
  assert.equal(secondsUntilUnixStamp(now / 1000 + 120, now), 120);
  assert.equal(secondsUntilUnixStamp(now / 1000 - 1, now), 0);
  assert.equal(humanAgo(now - 120_000, now), "2m ago");
  assert.equal(humanAgo(now - 3 * 3600_000, now), "3h ago");
  assert.equal(humanAgo(now + 60_000, now), "0s ago");
});

test("clockHm renders the local HH:MM wall clock, zero-padded", () => {
  assert.equal(clockHm(new Date(2026, 2, 1, 14, 30, 45).getTime()), "14:30");
  assert.equal(clockHm(new Date(2026, 2, 1, 3, 7, 9).getTime()), "03:07", "single-digit hour/minutes pad");
  assert.equal(clockHm(new Date(2026, 2, 1, 23, 59, 59).getTime()), "23:59");
  // Direct pin against the raw-local-parts clock (never a UTC readback), so a drift to UTC
  // rendering fails here rather than matching a timezone-dependent constructor.
  const d = new Date(2026, 2, 1, 9, 5, 0);
  assert.equal(clockHm(d.getTime()), `${pad2(d.getHours())}:${pad2(d.getMinutes())}`);
});

test("clockHm and formatClock render a corrupt instant as the em dash, never NaN", () => {
  // The finiteNumber floors these renderers' callers with let JSON's `1e16` through — finite,
  // but past Date's ±8.64e15 range, whose getters print NaN. The em dash is the project's "no
  // value" marker, the same contract formatTimestamp holds; isDateInstant is the one range test.
  for (const bad of [NaN, Infinity, -Infinity, 1e16, -1e16]) {
    assert.equal(clockHm(bad), "—", `clockHm(${bad})`);
    assert.equal(formatClock(bad), "—", `formatClock(${bad})`);
  }
  // The boundary values Date CAN represent still render — the local-parts oracle the tests
  // above compose, never a fixed string.
  for (const edge of [8.64e15, -8.64e15]) {
    const d = new Date(edge);
    assert.equal(clockHm(edge), `${pad2(d.getHours())}:${pad2(d.getMinutes())}`);
    assert.equal(formatClock(edge), `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`);
  }
});

test("monthDay drops the redundant year from a day key", () => {
  assert.equal(monthDay("2026-09-11"), "09-11");
  assert.equal(monthDay("2026-12-31"), "12-31");
  assert.equal(monthDay("2026-01-05"), "01-05", "single-digit month/day keep their zero-pads");
});

test("formatAge floors to whole units, clamps at zero, and skips the seconds bucket", () => {
  assert.equal(formatAge(0), "0m");
  assert.equal(formatAge(30_000), "0m", "a sub-minute age floors to 0m, never Ns");
  assert.equal(formatAge(-5_000), "0m", "an age never reads negative");
  assert.equal(formatAge(45 * 60_000), "45m");
  assert.equal(formatAge(90 * 60_000), "1h", "a floor to a whole hour drops the half hour");
  assert.equal(formatAge(23 * 3600_000), "23h");
  assert.equal(formatAge(24 * 3600_000), "1d", "a full day reads days, not 24h");
  assert.equal(formatAge(2 * 86400_000 + 12 * 3600_000), "2d");
});

test("nextRunPhrase names the due case, a bare/Sleeping/in durations, and their combinations", () => {
  // The due case wins whatever the backoff/withIn flags say once the schedule is due.
  assert.equal(nextRunPhrase(0, false, "due", false), "due");
  assert.equal(nextRunPhrase(-10, true, "due now", true), "due now");
  // A future schedule renders the humanSeconds span, choosing between the cell's bare label
  // and the role view's `in <duration>` prose, and the wake-added `sleeping ` prefix.
  assert.equal(nextRunPhrase(120, false, "due", false), "2m");
  assert.equal(nextRunPhrase(120, true, "due", false), "sleeping 2m");
  assert.equal(nextRunPhrase(120, false, "due", true), "in 2m");
  assert.equal(nextRunPhrase(120, true, "due", true), "sleeping in 2m");
  assert.equal(nextRunPhrase(90 * 86400, false, "due", false), "90d");
});

test("sinceWindowLine renders the trailing window header with the start instant in local time", () => {
  // A timezone-less ISO parses as local and formatTimestamp renders the same local wall clock,
  // so the literal is deterministic on any host.
  assert.equal(sinceWindowLine("7d", "2026-09-01T10:00:00"), "window: last 7d (since 2026-09-01 10:00:00)");
  assert.equal(sinceWindowLine("90m", "2026-08-29T23:05:00"), "window: last 90m (since 2026-08-29 23:05:00)");
});

test("boundedWindowLine renders the since/until span header with both instant ends in local time", () => {
  assert.equal(
    boundedWindowLine("12h", "2d", "2026-09-01T10:00:00", "2026-09-03T14:30:00"),
    "window: 12h to 2d ago (since 2026-09-01 10:00:00, until 2026-09-03 14:30:00)",
  );
});

test("dateStamp's range test is inclusive at Date's exact max instant and rejects one step past it", () => {
  // The registry's past-range reader test used to carry this pin indirectly (its `edge`
  // record held Date's exact max instant); a future-stamp horizon now drops that instant at
  // the record level, so the boundary is pinned here directly instead: the max instant
  // (year 275760) is a usable Date and passes, one step past it is not. The floor, the
  // non-number shapes, and Infinity — the hand editor's `1e999`, which JSON.stringify
  // cannot write — read as the fallback too.
  assert.equal(dateStamp(8640000000000000, -1), 8640000000000000, "Date's exact max instant is in range");
  assert.equal(dateStamp(8640000000000001, -1), -1, "one step past the max instant is past Date's range");
  assert.equal(dateStamp(-1, -1), -1, "a negative stamp reads as the fallback");
  assert.equal(dateStamp("1700000000000", -1), -1, "a non-number stamp reads as the fallback");
  assert.equal(dateStamp(Number.POSITIVE_INFINITY, -1), -1, "Infinity reads as the fallback");
});

test("stampAtOrBefore keeps stamps at or before now and drops an in-range future stamp to the fallback", () => {
  // The future-record-stamp class: dateStamp's range test admits an in-range future stamp, so
  // every event-stamp reader added its own `<= now` guard; this pins the shared one directly.
  const now = 1_700_000_000_000;
  assert.equal(stampAtOrBefore(now - 1000, undefined, now), now - 1000, "a past stamp is kept");
  assert.equal(stampAtOrBefore(now, null, now), now, "a stamp exactly at now is kept (<=, not <)");
  assert.equal(
    stampAtOrBefore(now + 1, undefined, now),
    undefined,
    "one step into the future reads as the fallback",
  );
  assert.equal(
    stampAtOrBefore(8640000000000000, null, now),
    null,
    "a past-Date-range stamp reads as the fallback via dateStamp",
  );
  assert.equal(stampAtOrBefore("x", 0, now), 0, "a non-number stamp reads as the fallback");
  // The default horizon is the clock: without `now`, a future stamp still drops.
  assert.equal(stampAtOrBefore(Date.now() + 60_000, null), null, "the default now drops a future stamp");
});
