/** Assertion oracles and normalizers: implementation-independent expectations tests compare
 * against (local-time renders and day keys built from raw date parts, never through
 * datetime.ts, so a drift in the production formatter fails an assertion instead of matching
 * its own output) plus the whitespace normalizer hard-wrapped prose assertions need. Pure
 * functions — no fs, no fixtures; the file-writing fixtures live in log-fixtures.ts. */

/** Collapse all whitespace runs to single spaces: prompts are hard-wrapped and formatting
 * runs reflow them, so assertions match content with whitespace collapsed — a phrase wrapped
 * across lines must not break a contract check (the first merge of these tests did exactly
 * that: four red unit tests on main). The prompt tests and the docs prose-pin family — the
 * docs-cli, docs-how-it-works, help and feature-doctor pins, and the doc-claims/backends-doc
 * read helpers — share it as their whitespace normalizer. */
export function oneLine(s: string): string {
  return s.replace(/\s+/g, " ");
}

/** Local-calendar timestamp `daysAgo` days before today, at local `hour` (default 12 — noon
 * keeps a fixture from straddling midnight between seeding and the reader's own clock read).
 * The report/event-window/digest readers bucket by LOCAL day, so fixtures build timestamps
 * from local date parts (never UTC strings) the same way they do. */
export function atLocalTs(daysAgo: number, hour = 12): number {
  const d = new Date();
  d.setHours(hour, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return d.getTime();
}

/** A timestamp `agoMs` back from now but never before today's local midnight, so it stays in the
 * past (inside a `--since` window) and on today's day at any time of day — unlike `atLocalTs(0)`
 * (noon, in the future before noon) and `ago(HOUR)` (yesterday between 00:00 and 01:00). */
export function todayTs(agoMs = HOUR): number {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  return Math.max(midnight.getTime(), Date.now() - agoMs);
}

/** Local calendar date `YYYY-MM-DD` from a Date's own local parts — the raw-parts date builder
 * dayKey and expectedTimestamp are made of (never datetime.ts's formatDate — a test-local
 * oracle, so a drift in the production formatter fails an assertion instead of matching its
 * own output). Its other callers are datetime.test.ts's dayAt cases,
 * cli-question-commands.test's operator-answer stamp, question-asker.test's unknown-asker
 * stamp, question-age.test's four-days-ago stamp, paseo-control.test's answered stamp,
 * cli-backlog-expect-title.test's retire-stamp today() helper, and the today()/daysAgoStamp
 * helpers in docs-cli-steer-backlog-mutate, docs-cli-steer-backlog-drawer, doctor-backlog,
 * and docs-cli-audit-doctor-checks. */
export function dateOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Local wall clock `HH:MM:SS` from a Date's own local parts — the raw-parts clock half of
 * expectedTimestamp (never datetime.ts's formatTime). Its other users are datetime.test.ts's
 * formatTime pin, the status fixtures' stampOf and gui.test.ts's fmtLastRun oracle, so those
 * repeated HH:MM:SS stamps pad the same. */
export function clockOf(d: Date): string {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
}

/** The local-day key `YYYY-MM-DD` the report/digest collectors bucket by, built from raw
 * local date parts as a test-local oracle — never through datetime.ts's formatDate — so a drift
 * in the collector's day keying fails an assertion instead of matching its own format. */
export function dayKey(ms: number): string {
  return dateOf(new Date(ms));
}

/** The local-day key `n` days before today, from raw date parts (this module's rule) — the
 * day-key oracle the doc-pin assertions that name a past day's key build their expectations
 * from.
 * Readers: test/docs-cli-audit-report-tallies.test.ts,
 * test/docs-cli-audit-report-usage.test.ts. */
export function daysAgoKey(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return dayKey(d.getTime());
}

/** The UTC day key `YYYY-MM-DD` n days before `now` (default: now), via raw toISOString —
 * the UTC day-key oracle the wait-note stamps pin to, kept off datetime.ts so a drift in the
 * emitter's keying fails an assertion instead of matching itself.
 * Readers: test/backlog-write-list.test.ts, test/bug-waits.test.ts,
 * test/docs-cli-steer-backlog-list.test.ts. */
export function utcDaysAgoKey(n: number, now: number = Date.now()): string {
  return new Date(now - n * 86_400_000).toISOString().slice(0, 10);
}

/** One hour in ms — the unit the --since window fixtures measure in (6h windows, hour-old
 * events). Shared by the report test files that seed relative timestamps. */
export const HOUR = 3_600_000;

/** Epoch-ms timestamp `ms` before now — the relative-clock oracle the --since fixtures seed
 * with (absolute timestamps would drift past the window cutoff as the test runs). */
export function ago(ms: number): number {
  return Date.now() - ms;
}

/** Local wall-clock rendering of an epoch-ms timestamp as `YYYY-MM-DD HH:MM:SS` — the same
 * shape the transcript's run separators print. Test-local oracle: built from raw local date
 * parts, never through datetime.ts's formatDate/formatTime, so the transcript renderers stay
 * pinned against an implementation-independent expectation. */
export function expectedTimestamp(ts: number): string {
  const d = new Date(ts);
  return `${dateOf(d)} ${clockOf(d)}`;
}

/** True when `s` carries a lone UTF-16 surrogate unit: a high one not followed by a low, or a
 * low one not preceded by a high. The truncation and clipping tests assert on this — a cut
 * between an astral character's two units leaves a replacement box on a terminal. Test-local,
 * built from raw code-unit ranges rather than text.ts's pairing helpers, so a drift in the
 * production rule fails an assertion instead of matching its own predicate. */
export function hasLoneSurrogate(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = s.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i++; // the low half is consumed; a later lone low is still caught below
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

/** The commit-age suffix `diff` appends to a commit line (` · 4s ago`) — two child-process
 * CLI runs of the same tree read `Date.now()` at different moments, so the suffix can tick
 * over under load; normalize it away when comparing two runs' stdout byte-for-byte. */
export function stripDiffAgeSuffix(s: string): string {
  return s.replace(/ · \d+[smhd] ago/g, "");
}
