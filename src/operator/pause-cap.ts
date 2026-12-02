import { DAY_MS } from "../text/datetime.js";

/** The `tumwater pause --for <duration>` cap: 90 days. A timed pause is meant to answer "step
 * away for a while and come back to a resumed team" — the same bound the report's day windows
 * enforce (REPORT_MAX_DAYS in event-window.ts), and comfortably past any absence a deadline
 * should encode. Beyond it the deadline stops being a timed pause and becomes a standing one:
 * bare `pause` (lifted with `resume`) is that, and it says so instead of silently accepting a
 * value whose wall-clock resume time no `Date` can even hold (a `--for 100000000d` once printed
 * "resumes automatically at NaN:NaN:NaN"). Moved out of operator-intent.ts so flag parsing need
 * not load the operator's intent module; every surface shares this one cap, so no new `--for`
 * consumer can outgrow it unnoticed. */
export const PAUSE_FOR_MAX_MS = 90 * DAY_MS;
