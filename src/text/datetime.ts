/** Local date/time formatting and calendar-day arithmetic — the zero-padded clock and
 * calendar parts, local-midnight day math, and the report-window header every display and
 * report surface (transcript run separators, the status table's last-run cell, daily-budget
 * day stamps, the usage report's and failure digest's per-day buckets and headers) render
 * through, so what counts as one day and how a timestamp prints cannot drift per consumer.
 * Split out of text.ts — which keeps the one-line text shaping — because calendar
 * arithmetic (dayAt's midnight truncation, month/year edges) is a different concern from
 * string cutting, with its own tests. Presentation only: it owns no filesystem or log facts of
 * its own, so every path- or log-derived word it prints arrives as an argument — that is why
 * reportWindow takes its source filename instead of importing it from paths.ts, which would send
 * a formatting module back up into the layer that formats it. */

import { nonNegativeNumber } from "../files/json-object.js";
import { plural } from "./phrases.js";

/** Milliseconds in an hour — the shared unit for this repo's window and timeout
 * constants (reclaim's idle threshold, the doctor's merge/stale-pin/wait checks, the
 * claim/review/queue expiry, the scheduling defer cap, redeploy's cooldowns, the
 * provider-hold window), so no two of them can spell the hour multiplier differently
 * (`60 * 60 * 1000` vs `60 * 60_000` vs `3600_000`). Day-sized spans use `DAY_MS`
 * (or `N * DAY_MS`) below. */
export const HOUR_MS = 60 * 60 * 1000;

/** Milliseconds in a day — the sibling of `HOUR_MS`: the shared day unit for the
 * day-sized retention and lookback constants (the opencode-catalog TTL,
 * the doctor's stale-pin/merge/prompt/wait checks, the known-flake and selfcheck
 * windows, the dashboard-history since bound, the retention prune, the claude-window
 * lookback) so one day cannot mean slightly different spans per consumer. */
export const DAY_MS = 24 * HOUR_MS;

/** Zero-pad an integer to two digits — the clock and calendar components every local-time
 * display in the harness renders through (transcript run separators, the status table's last-
 * run cell, the daily-budget day stamp), so zero-padding cannot drift per consumer. */
export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** The local wall-clock `HH:MM` of an instant, the hours/minutes-only shape the burn-rate
 * forecast, the window badge, the role view's fallback line, and the failure digest's
 * transition stamps (failure-render.ts's stateChangeStamp) share. A stamp `new Date` cannot
 * represent — non-finite, or finite but past Date's ±8.64e15 range (JSON's `1e16`, which the
 * callers' finiteNumber floors let through) — reads as the em dash, the project's "no value"
 * marker formatTimestamp holds, never "NaN:NaN". */
export function clockHm(ms: number): string {
  if (!isDateInstant(ms)) return "—";
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Whole seconds between two epoch-ms instants, rounded to the nearest second: `secondsSince`
 * clamps at zero (an age never goes negative when the clock skews), `secondsUntil` clamps at
 * zero the same way for the future direction (a countdown never reads negative once its
 * deadline has passed). The one home of the clamp + rounding behind every elapsed age and
 * countdown — status-render.ts's lastRunCell and nextRunCell, the queued-prompt age and
 * deliver-in suffix, the team pause's auto-resume countdown, and status-model.ts's sleeping
 * phase label (which re-floors at 1s) all render through. The GUI page's browser
 * script keeps its own one-line twins (gui-client.ts's ageSec and its inline countdown
 * rounding — a separate runtime that cannot import TypeScript), pinned by its marked regions'
 * tests, so the copies cannot disagree on the clamp or the rounding. */
export function secondsSince(sinceMs: number, now: number): number {
  return Math.max(0, Math.round((now - sinceMs) / 1000));
}

/** `secondsSince` mirrored: whole seconds from `now` to a future epoch-ms instant, clamped at
 * zero once the instant has passed. */
export function secondsUntil(atMs: number, now: number): number {
  return Math.max(0, Math.round((atMs - now) / 1000));
}

/** Whole seconds from `now` to a unix-seconds instant (stamps providers emit as whole seconds,
 * not millis), clamped at zero — the secondsUntil ×1000 fold shared by the claude and codex
 * stream translators' rate-limit retry-after computations (both carry a `resetsAt`/`resets_at`
 * unix-seconds stamp), so the unix-seconds-to-epoch-ms conversion lives in one place. */
export function secondsUntilUnixStamp(seconds: number, now: number): number {
  return secondsUntil(seconds * 1000, now);
}

/** Calendar date as `YYYY-MM-DD` in local time — shared by the transcript run separators,
 * the daily-budget day stamp (todayStamp), and the usage report's per-day buckets, which must
 * all agree on what counts as one day. */
export function formatDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Wall-clock time as zero-padded `HH:MM:SS` in local time — the clock half formatTimestamp
 * builds, and the direct rendering of the status table's last-run cell (status-render.ts's
 * lastRunCell), and operator-intent's pause/deadline wording, so a local time of day reads
 * the same shape at every surface. */
export function formatTime(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/** Epoch ms as a local `HH:MM:SS` wall-clock string — the epoch-ms form of formatTime, the
 * dayKey-to-formatDate sibling. It shares the clock-instant rendering every event renderer's
 * pause/reset/resume suffix needs (event-format-fragments.ts's pauseSuffix and windowResetPhrase,
 * failure-state-change.ts's team/role pause untils, doctor-fallback-checks.ts's probe time), so no
 * site re-derives `formatTime(new Date(ms))`. A stamp `new Date` cannot represent — non-finite,
 * or finite but past Date's ±8.64e15 range (JSON's `1e16`, which the callers' finiteNumber
 * floors let through) — reads as the em dash, the project's "no value" marker formatTimestamp
 * holds, never a NaN clock. */
export function formatClock(ms: number): string {
  if (!isDateInstant(ms)) return "—";
  return formatTime(new Date(ms));
}

/** Epoch ms as a local calendar-day key (`YYYY-MM-DD`) — the epoch-ms form of formatDate:
 * the day-bucketing rule the event log's day key (eventDayKey), the windowed readers' window
 * keys, the daily-budget stamp, and the failure digest's cluster dates all render through, so
 * what counts as one day cannot drift per consumer (local, never UTC — the same rule
 * formatDate holds). */
export function dayKey(ms: number): string {
  return formatDate(new Date(ms));
}

/** Whole days from one `YYYY-MM-DD` key to another (negative when `toKey` is earlier). Parsed with
 * Date.UTC so a DST shift cannot move the count by one. */
export function daysBetween(fromKey: string, toKey: string): number {
  const utc = (key: string): number => {
    const [y = 0, m = 1, d = 1] = key.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((utc(toKey) - utc(fromKey)) / DAY_MS);
}

/** The `MM-DD` half of a `YYYY-MM-DD` day key (dayKey/formatDate): the redundant year
 * dropped for a line whose date lies inside the current window. Shared by the failure
 * digest's cluster ranges and transition stamps (failure-render.ts) and the usage report's
 * per-day rows (report-render.ts), so the column shape cannot drift. (The GUI's browser
 * report keeps its own `date.slice(5)`: a separate runtime that cannot import TypeScript.) */
export function monthDay(dayKey: string): string {
  return dayKey.slice(5);
}

/** Epoch ms as a local `YYYY-MM-DD HH:MM:SS` stamp — date and wall-clock time in one string,
 * built from one Date so the two halves cannot disagree across a midnight crossing. Shared by
 * the transcript's run separators, the history table's time cell, and the review-gate prompt's
 * rejection context, so a timestamp reads identically at every surface. A `ms` the Date
 * constructor cannot represent (a corrupt event `ts` — non-finite, or finite but past Date's
 * ±8.64e15 range, which JSON's `1e16` spells; a Date.parse of a malformed ISO match) renders as
 * the em dash — the same "no value" marker the history table uses for a run with no reported
 * duration, so a corrupt stamp reads as unknowable instead of printing `new Date(NaN)`'s
 * `NaN-NaN-NaN NaN:NaN:NaN` through every surface that renders events or rows. */
export function formatTimestamp(ms: number): string {
  if (!isDateInstant(ms)) return "—";
  const d = new Date(ms);
  return `${formatDate(d)} ${formatTime(d)}`;
}

/** Whether `new Date(ms)` yields a real instant: the stamp is finite AND inside Date's
 * ±8.64e15 ms range. A finiteness check alone is not enough — JSON parses `1e16` to a finite
 * number whose Date is Invalid Date, and every surface that renders it through `new Date`'s
 * getters prints `NaN`. The one home of the range test, shared by the stamp and day-key
 * renderers so they cannot disagree about what counts as a usable instant. */
export function isDateInstant(ms: number): boolean {
  return Number.isFinite(ms) && !Number.isNaN(new Date(ms).getTime());
}

/** True when `value` is a number within Date's instant range — the type-guard form of the
 * "typeof X === 'number' && isDateInstant(X)" check every untrusted-JSON validator spells out
 * by hand (the observer ledgers' entry gates, the opencode catalog's billedAt, the declaration
 * record's at). Narrows to `number` so the caller's subsequent field reads stay type-safe.
 * The call sites, by the field each gates: observer/ci-parity.ts's isParityEntry (`lastRunAt`),
 * observer/qa-coverage.ts's readQaCoverage (`lastRunAt`), observer/feedback-filings.ts's
 * isFiling (`filedAt`), observer/remote-ci.ts's isRemoteCiEntry (`checkedAt`),
 * agent/opencode/opencode-catalog.ts's entry gate (`billedAt`), and
 * prompt/check-declaration-request.ts's record read (`at`). */
export function isTimestamp(value: unknown): value is number {
  return typeof value === "number" && isDateInstant(value);
}

/** Read an untrusted persisted epoch-ms stamp: `nonNegativeNumber`'s non-negative finite
 * floor plus this file's `isDateInstant` range test, returning `fallback` when the stamp is
 * absent, not a number, negative, non-finite, or past Date's ±8.64e15 range. The stamp
 * counterpart of json-object.ts's `finiteNumber`: finiteness alone lets a finite past-range
 * stamp through (JSON's `1e16` — a fat-fingered extra digit, year 318870, whose `new Date`
 * is Invalid), and it then wins or loses every `now - stamp` comparison its consumers fold —
 * a pin no stale-check can age past, a worktree never idle-reclaimed, a role gated out of
 * every scheduled run — and renders as Invalid wherever a `Date` is built from it. The call
 * sites, by the fallback each passes: git/slots-state.ts's isSlotLease (a lease's `since` →
 * null, making the claim incomplete so the slot frees); runner/runner-state-load.ts's
 * nextRunAt read (→ 0 — the one stamp that loader keeps on dateStamp: a deadline, not an
 * event); model-check/model-check.ts's `parseModelCheckEntry` (a held entry's `probeAt` → 0,
 * overdue, a verified one's → null); team/team-state.ts's pause-marker reads (the
 * team and paused-roles markers' `until`, and `scheduledStopAt`'s deadline → undefined, a
 * corrupt deadline reading as an indefinite pause or no stop rather than an unreachable
 * one); operator/operator-requests.ts's wakeDeadlineMs (the scheduled-wake marker's
 * `notBeforeMs` → undefined, the immediate reading a non-finite stamp already gets — a
 * past-range deadline would otherwise strand the wake for ~115M years, reachable only by a
 * hand edit since the CLI caps `--in` at 90 days); agent/subscription-account.ts — readAccount
 * (the file's top-level `observedAt` → NaN, the torn-file rule: a past-range stamp reads as no
 * subscription), readWindow (the per-window `observedAt` → the file's, and `resetsAt` → NaN,
 * the field absent so the window keeps its reported status with no countdown rather than a
 * "reset" that hides a limit or a 300,000-year "resets in" no clock reaches), and windowFromRun
 * (the run-reported `resetsAt`'s epoch-ms conversion → dropped, never saved). This
 * module's stampAtOrBefore is the shared wrapper for readers that also drop in-range future
 * stamps: it calls dateStamp and adds the horizon. */
export function dateStamp<T>(value: unknown, fallback: T): number | T {
  const n = nonNegativeNumber(value, null);
  return typeof n === "number" && isDateInstant(n) ? n : fallback;
}

/** Read an untrusted persisted EVENT stamp — one that records when something happened, never a
 * deadline — with the reader's own horizon: `dateStamp`'s gates plus an in-range future check.
 * Every writer stamps `Date.now()` at the write, so a stamp ahead of `now` was not written
 * within any interval and reads as `fallback`: `dateStamp`'s range test admits an in-range
 * future stamp, which would otherwise anchor a cooldown or cadence past every clock after
 * every restart, or keep `now - stamp` negative below any idle window. `now` defaults to
 * `Date.now()`; pass one shared instant when a reader derives several stamps from one clock
 * read. Call sites, by the fallback each passes: git/worktree-use.ts's readWorktreeRecord
 * (`lastUsedAt`, `reclaimedAt` → undefined, dropping the record — a never-seen worktree the
 * reclaim pass reseeds — or the field); git/slots-state.ts's readSlotRecord (`pinnedAt`,
 * `lastReleasedAt` → null, the file's absent form — a future pin never ages and a future
 * release sorts the slot as released after everything forever);
 * model-check/model-check.ts's parseModelCheckEntry
 * (`checkedAt` → undefined, the field absent so suspicion still re-probes) and
 * readModelCheckStore (`savedAt` → null, not fresh); runner/runner-state-load.ts's
 * healStamp/healOptionalStamp (the load's event stamps → 0, scalars and nested `.at` alike —
 * `nextRunAt` keeps its dateStamp read, a deadline not an event);
 * redeploy/redeploy.ts's autoRestartRecord (`at` → null, no completed restart yet);
 * baseline/main-baseline.ts's
 * restoreGreenVerdict/restoreRedVerdict (`checkedAt` → undefined, the hourly full check reads
 * as due now). model-check's `probeAt` is a deadline-like back-off anchor with its own horizon
 * (`now + maxRetryMs`, the earned back-off cap) and keeps its `dateStamp` read, deliberately. */
export function stampAtOrBefore<T>(value: unknown, fallback: T, now: number = Date.now()): number | T {
  const stamp = dateStamp(value, fallback);
  return typeof stamp === "number" && stamp <= now ? stamp : fallback;
}

/** Local midnight of the day `offsetFromToday` days before `now` (0 = today): the day-count
 * arithmetic the usage report and the failure digest share, so their windows select the same
 * calendar days. The Date constructor handles month/year edges; `now` is passed explicitly so
 * every day in one window derives from the same instant. */
export function dayAt(offsetFromToday: number, now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - offsetFromToday);
}

/** The inclusive day-key bounds of a trailing window of `days` local calendar days ending
 * today, derived from one captured `now` instant — the window rule both report collectors
 * (the usage report's collectReport and the failure digest's collectFailureReport) share, so
 * their windows select the same calendar days from the same instant. */
export function dayWindow(days: number, now: Date): { from: string; to: string } {
  return { from: formatDate(dayAt(days - 1, now)), to: formatDate(dayAt(0, now)) };
}

/** Compact whole-second duration: `45s`, `12m`, `3h`, or `2d` — the phrasing every relative
 * time renders through (ago labels, sleeping-remaining countdowns, `prompt --list`'s queued
 * age, the team pause's auto-resume countdown), so the s/m/h/d bucketing and rounding cannot
 * drift per consumer. A day or more reads days, not an hour count (`pause --for 90d`'s
 * countdown reads `90d`, not `2160h`). Lives here, beside the other time phrasing, so core
 * modules (which may not import src/ui) share the same bucketing too. */
export function humanSeconds(s: number): string {
  if (s < 60) return `${s}s`;
  if (s < 3600) {
    // A minute count that rounds up to 60 belongs to the hour bucket below, not a "60m" label.
    const minutes = Math.round(s / 60);
    if (minutes < 60) return `${minutes}m`;
  }
  if (s < 86400) {
    // Likewise an hour count that rounds up to 24 belongs to the day bucket below.
    const hours = Math.round(s / 3600);
    if (hours < 24) return `${hours}h`;
  }
  return `${Math.round(s / 86400)}d`;
}

/** Humanized duration from `now` until a future epoch-ms instant — the "how long until it
 * happens" phrase (a scheduled wake, a timed pause's auto-resume, a hold's re-open):
 * humanSeconds over secondsUntil in one call, collapsing the ten sites that spelled the
 * two-step composition out, so the s/m/h/d bucketing and the past-deadline zero-clamp for
 * the future direction have one home. Reads `0s` once the instant has passed (secondsUntil
 * clamps at zero), matching every countdown's existing behavior. */
export function humanUntil(atMs: number, now: number): string {
  return humanSeconds(secondsUntil(atMs, now));
}

/** Human duration since a past epoch-ms instant, as a bare span — "how long ago" without
 * the ` ago` wording: the `humanUntil` past-direction twin, collapsing the sites that
 * spelled the two-step `humanSeconds(secondsSince(...))` composition out (doctor-backlog.ts's
 * stale-queue and inbox-prompt waits and the status-label elapseds), so the
 * s/m/h/d bucketing cannot drift per consumer. Lives here beside the other time phrasing. */
export function humanSince(sinceMs: number, now: number): string {
  return humanSeconds(secondsSince(sinceMs, now));
}

/** `humanSince`'s past-direction phrase with the ` ago` suffix: how long since an epoch-ms
 * instant, as `NS ago` — the phrase five renderers each built as
 * `{humanSeconds(secondsSince(...))} ago` (status-render.ts's ago against the real clock,
 * role-render.ts's last-run age, inbox.ts's queued-age
 * suffix, and doctor-notify.ts's latest-failed-page age, which had inlined the clamp itself),
 * so the clamp, the rounding,
 * and the " ago" wording cannot drift per consumer. Lives here beside the other time
 * phrasing so core modules (which may not import src/ui) share the same form. */
export function humanAgo(sinceMs: number, now: number): string {
  return `${humanSince(sinceMs, now)} ago`;
}

/** The kept-patch prune-deadline phrase the `tumwater salvage` list and the dashboard's
 * "Salvaged patches" card print in each row, so an operator learns from the patch's own row
 * when the session pruner may delete it — the file that set the window is itself a prunable
 * log. `savedAt`/`now` are epoch ms and `retentionDays` is `sessionRetentionDays` as the
 * pruner reads it: 0 means retention is off and no patch is ever pruned, so the row says so
 * rather than naming a deadline. `humanUntil` in one call so the s/m/h/d bucketing and the
 * past-deadline clamp have one home, shared with every other countdown. A deadline under half
 * a second ahead reads the next-pass wording too, never a `0s` countdown. */
export function prunePhrase(savedAt: number, retentionDays: number, now: number): string {
  if (retentionDays <= 0) return "retention is off, so this patch is never pruned";
  const due = savedAt + retentionDays * DAY_MS;
  if (due <= now) return "prune deadline passed, goes at the next prune pass";
  if (secondsUntil(due, now) === 0) return "prune deadline imminent, goes at the next prune pass";
  return `prune deadline in ${humanUntil(due, now)}`;
}

/** A compact age clamped at zero and floored to whole units — `12m`, `4h`, `6d` — the bare
 * (no `ago`) parenthetical the `qa` coverage block and the `feedback` "previously filed" block
 * render for each ledger entry, which each defined as their own local `formatAge`. Kept
 * distinct from humanSeconds on purpose: this floors (a sub-minute age reads `0m`, never
 * `Ns`) and skips the seconds bucket, so the two units/rounding rules cannot drift per
 * consumer. Lives here beside the other time phrasing. */
export function formatAge(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

/** The shared "when may this role next act" phrase — the `next run` cell (status-render.ts's
 * nextRunCell) and the `Next run` line (role-render.ts's scheduleLine) render their schedule
 * through it, so the two surfaces cannot drift on the backoff prefix or the humanSeconds
 * bucketing. `remainSeconds` is the seconds until the next run (non-positive = due); `backoff`
 * adds the `backoff ` prefix the wake action clears; `dueWord` names the due case and `withIn`
 * selects the prose `in <duration>` form (the role view) over the cell's bare `<duration>`.
 * Callers keep their own surrounding logic on either side — the status cell's in-flight `-`
 * and its yield-scaled `×N` suffix, the role view's `not scheduled yet`. */
export function nextRunPhrase(
  remainSeconds: number,
  backoff: boolean,
  dueWord: string,
  withIn: boolean,
): string {
  if (remainSeconds <= 0) return dueWord;
  const label = humanSeconds(remainSeconds);
  const base = withIn ? `in ${label}` : label;
  return backoff ? `sleeping ${base}` : base;
}

/** `N days`, singular at 1 — the window label both report headers render, so a one-day window
 * reads the same on either surface. Rendered through text/phrases.ts's plural, like every other
 * count-plus-noun phrase in the harness. */
export function dayLabel(days: number): string {
  return plural(days, "day");
}

/** The report header both renderers print: the window's day-key bounds, its length in days
 * (singular at 1), and the event log it was read from. The failure digest appends its own run
 * count. The rotation phrase is a required argument — eventsRotationLabel() supplies it from
 * events.ts's EVENTS_MAX_BYTES, so this header cannot keep claiming "16 MB" after the actual
 * threshold moves (this module stays presentation-only, owning no log facts of its own). The
 * source filename is a required argument for the same reason: the callers pass paths.ts's
 * EVENTS_LOG_BASENAME, the same name the log's path is built from — not a second copy that a
 * rename would leave behind, and not an import that would tie this module to the path layer. */
export function reportWindow(from: string, to: string, days: number, source: string, rotation: string): string {
  return `Window: ${from} → ${to} (${dayLabel(days)}) · source: ${source} (${rotation})`;
}

/** The trailing-window sibling of reportWindow above: the `window: last <duration>` header the
 * two `--since` reports print (renderSinceReportMarkdown and the failure digest's since shape),
 * with the window's start instant in local time. `duration` is the window length already phrased
 * by text/duration.ts's durationLabel (this helper supplies the leading `last `) — taken as a
 * string because duration.ts builds on this module's units, so importing it back would be a
 * cycle; the failure digest appends its own run count. One home so the two reports' window
 * wording cannot drift. */
export function sinceWindowLine(duration: string, fromIso: string): string {
  return `window: last ${duration} (since ${formatTimestamp(new Date(fromIso).getTime())})`;
}

/** The bounded sibling of `sinceWindowLine`: the window line for a `--since`/`--until` span that
 * ends before now. */
export function boundedWindowLine(since: string, until: string, fromIso: string, toIso: string): string {
  return `window: ${since} to ${until} ago (since ${formatTimestamp(new Date(fromIso).getTime())}, until ${formatTimestamp(new Date(toIso).getTime())})`;
}
