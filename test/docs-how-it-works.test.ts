import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { BUILD_CHECK_TIMEOUT_MS } from "../src/build/build-check-detect.js";
import { REVIEW_TIMEOUT_S, FALLBACK_REVIEW_TIMEOUT_S } from "../src/config/config-views.js";
import { defaultConfig } from "../src/config/config.js";
import { QUARANTINE_AGE_MS, QUARANTINE_WARN_COUNT } from "../src/baseline/main-guardrails.js";
import { QUARANTINE_MAX } from "../src/review/known-flakes.js";
import { FALLBACK_BREAKER_POLICY } from "../src/budget/fallback-breaker.js";
import {
  ROLE_NOTES_MAX_BYTES,
  ROLE_LESSONS_MAX_COUNT,
  ROLE_LESSON_MAX_BYTES,
  ROLE_LESSONS_MAX_BYTES,
} from "../src/roles/role-notes-write.js";
import { FULL_INTERVAL_DEFAULT_MINUTES } from "../src/baseline/main-watch-full.js";

/** docs/how-it-works.md's quoted numeric defaults — the guard that keeps the guide's figures
 * from going stale. Each test extracts the figure from the prose with a named regex and
 * compares it against the exported constant it cites, converting units where the doc quotes
 * derived values (ms->s, ms->days, bytes->KB). A failure names the doc phrase it pinned, so
 * the stale sentence points at itself. */

const DOC = fileURLToPath(new URL("../../docs/how-it-works.md", import.meta.url));
const docText = fs.readFileSync(DOC, "utf8");
const DAY_MS = 24 * 60 * 60 * 1000;

/** Pin one quoted figure: the regex must match the prose (capture group 1 is the figure)
 * and the figure must equal the constant, both as strings. `label` names the doc phrase
 * so a mismatch or a moved sentence fails pointing at it. */
function pinned(label: string, re: RegExp, expected: number): void {
  const match = docText.match(re);
  assert.ok(match, `${label}: the doc does not quote a figure here — the sentence moved`);
  assert.equal(match[1], String(expected), `${label}: doc quotes ${match[1]}, code says ${expected}`);
}

test("check.timeoutSeconds (default 300) matches BUILD_CHECK_TIMEOUT_MS in seconds", () => {
  pinned(
    "docs/how-it-works.md: `check.timeoutSeconds` (default 300) bounds every check",
    /`check\.timeoutSeconds` \(default (\d+)\) bounds every check/,
    BUILD_CHECK_TIMEOUT_MS / 1000,
  );
});

test("review.timeoutSeconds (default 900) and the free-model floor 3600 match their constants", () => {
  pinned(
    "docs/how-it-works.md: `review.timeoutSeconds` (default 900, never above",
    /`review\.timeoutSeconds` \(default (\d+), never above/,
    REVIEW_TIMEOUT_S,
  );
  pinned(
    "docs/how-it-works.md: at least 3600 while the reviewer's own model is a free one",
    /at least (\d+) while the reviewer's own model is a free one/,
    FALLBACK_REVIEW_TIMEOUT_S,
  );
});

test("diskHoldGB (default 10) matches defaultConfig().diskHoldGB", () => {
  pinned(
    "docs/how-it-works.md: `diskHoldGB` (default 10; 0 disables)",
    /`diskHoldGB` \(default (\d+); 0 disables\)/,
    defaultConfig().diskHoldGB,
  );
});

test("the quarantine figures (newest 100, 3 days, 10 tests) match their constants", () => {
  pinned(
    "docs/how-it-works.md: quarantine.json (newest 100)",
    /quarantine\.json` \(newest (\d+)\)/,
    QUARANTINE_MAX,
  );
  pinned(
    "docs/how-it-works.md: age passes 3 days",
    /age passes (\d+) days/,
    QUARANTINE_AGE_MS / DAY_MS,
  );
  pinned(
    "docs/how-it-works.md: holds more than 10 tests",
    /holds more than (\d+) tests/,
    QUARANTINE_WARN_COUNT,
  );
});

test("the fallback cool-down (5 minutes doubling to at most 30) matches FALLBACK_BREAKER_POLICY", () => {
  pinned(
    "docs/how-it-works.md: a cool-down of 5 minutes doubling to at most 30",
    /a cool-down of (\d+) minutes doubling to at most (\d+)/,
    FALLBACK_BREAKER_POLICY.cooldownMs / 60_000,
  );
  pinned(
    "docs/how-it-works.md: doubling to at most 30 (cap)",
    /a cool-down of \d+ minutes doubling to at most (\d+)/,
    FALLBACK_BREAKER_POLICY.maxCooldownMs / 60_000,
  );
});

test("the note cap (4 KB) and lessons store (12 lessons, 300 bytes each, 2 KB) match their constants", () => {
  pinned(
    "docs/how-it-works.md: The note is capped at 4 KB",
    /The note is capped at (\d+) KB/,
    ROLE_NOTES_MAX_BYTES / 1024,
  );
  pinned(
    "docs/how-it-works.md: at most 12 lessons",
    /at most (\d+) lessons of at most (\d+) bytes each \((\d+) KB whole file\)/,
    ROLE_LESSONS_MAX_COUNT,
  );
  pinned(
    "docs/how-it-works.md: of at most 300 bytes each",
    /at most \d+ lessons of at most (\d+) bytes each \(\d+ KB whole file\)/,
    ROLE_LESSON_MAX_BYTES,
  );
  pinned(
    "docs/how-it-works.md: (2 KB whole file)",
    /at most \d+ lessons of at most \d+ bytes each \((\d+) KB whole file\)/,
    ROLE_LESSONS_MAX_BYTES / 1024,
  );
});

test("check.fullIntervalMinutes — default 60 — matches FULL_INTERVAL_DEFAULT_MINUTES", () => {
  pinned(
    "docs/how-it-works.md: `check.fullIntervalMinutes` — default 60",
    /`check\.fullIntervalMinutes` — default (\d+)/,
    FULL_INTERVAL_DEFAULT_MINUTES,
  );
});
