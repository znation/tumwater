import test from "node:test";
import assert from "node:assert/strict";
import { isCalendarDay } from "../src/review/post-merge-review-requeue.js";

// isCalendarDay (src/review/post-merge-review-requeue.ts) gates the --since day of
// `tumwater reviews --requeue-dropped` and its dashboard twin: a YYYY-MM-DD string naming a real
// Gregorian date. Its calendar rules (leap years, month lengths) decide which days an operator may
// requeue from, and it is exported for the two callers, so the leap-year edges are pinned here
// rather than only through the callers' generic "not a day" refusals.

test("isCalendarDay accepts real Gregorian days, including leap days the calendar keeps", () => {
  for (const day of ["2026-12-27", "2026-01-31", "2026-04-30", "2028-02-29", "2000-02-29"]) {
    assert.equal(isCalendarDay(day), true, day);
  }
});

test("isCalendarDay refuses days the Gregorian calendar does not have", () => {
  // 2026 is not a leap year; 1900 is a century year not divisible by 400, so it has no Feb 29.
  for (const day of ["2026-02-29", "1900-02-29", "2026-02-30", "2026-04-31", "2026-13-01", "2026-12-00", "2026-00-10"]) {
    assert.equal(isCalendarDay(day), false, day);
  }
});

test("isCalendarDay refuses anything not written exactly as YYYY-MM-DD", () => {
  for (const day of ["2026-1-05", "2026-12-7", "20261227", "2026/12/27", "2026-12-27 ", " 2026-12-27", "2026-12-27T00:00", "yesterday", ""]) {
    assert.equal(isCalendarDay(day), false, JSON.stringify(day));
  }
});
