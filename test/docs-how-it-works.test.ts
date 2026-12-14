import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { BUILD_CHECK_TIMEOUT_MS } from "../src/build/build-check-detect.js";
import { REVIEW_TIMEOUT_S, FALLBACK_REVIEW_TIMEOUT_S } from "../src/config/config-views.js";
import { defaultConfig } from "../src/config/config.js";
import { maintenanceFloorCount } from "../src/concurrency/semaphore.js";
import { RESTART_COOLDOWN_MS } from "../src/redeploy/redeploy-policy.js";
import { HOUR_MS } from "../src/text/datetime.js";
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
import { BRIEF_TEXT_MAX_CHARS } from "../src/brief/brief.js";
import { BUDGET_WARNING_FRACTION } from "../src/budget/budget.js";
import { ERROR_STREAK_BREAKER } from "../src/run/run-apply.js";
import { SLOT_WAIT_EVENT_MS } from "../src/git/worktree-pool.js";
import { PROVIDER_WAIT_EVENT_MS } from "../src/orchestrator/orchestrator-launch.js";
import { CHECK_WAIT_EVENT_MS } from "../src/build/build-check-events.js";
import {
  SLOT_WAIT_WARN_TOTAL_MS,
  PROVIDER_WAIT_WARN_TOTAL_MS,
  CHECK_WAIT_WARN_TOTAL_MS,
} from "../src/doctor/doctor-contention-checks.js";
import { buildBadge } from "../src/ui/badges.js";
import { sectionText } from "./helpers/doc-claims.js";

/** docs/how-it-works.md's quoted numeric defaults — the guard that keeps the guide's figures
 * from going stale. Each test extracts the figure from the prose with a named regex and
 * compares it against the exported constant it cites, converting units where the doc quotes
 * derived values (ms->s, ms->days, bytes->KB). A failure names the doc phrase it pinned, so
 * the stale sentence points at itself. The last two tests extend the same guard to the
 * Updates section's prose: its quoted build-status strings must be the lowercase fragments
 * buildBadge emits, checked against the doc and against the code both. */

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

test("maxConcurrentChecks (default 2) matches defaultConfig", () => {
  pinned(
    "docs/how-it-works.md: `maxConcurrentChecks` (default 2) caps",
    /`maxConcurrentChecks` \(default (\d+)\) caps/,
    defaultConfig().maxConcurrentChecks,
  );
});

test("maintenance permit floor (2 at the default maxConcurrent of 6) matches maintenanceFloorCount", () => {
  const doc2 = /so (\d+) at the default (\d+)/.exec(docText);
  assert.ok(doc2, "maintenance permit floor: the doc does not quote a figure here — the sentence moved");
  assert.equal(doc2[1], String(maintenanceFloorCount(defaultConfig().maxConcurrent)),
    `maintenance permit floor: doc quotes ${doc2[1]}, code says ${maintenanceFloorCount(defaultConfig().maxConcurrent)}`);
  assert.equal(doc2[2], String(defaultConfig().maxConcurrent),
    `maintenance permit floor default maxConcurrent: doc quotes ${doc2[2]}, code says ${defaultConfig().maxConcurrent}`);
});

test("diskReclaimGB (default 40) matches defaultConfig", () => {
  pinned(
    "docs/how-it-works.md: `diskReclaimGB` (default 40; 0 disables)",
    /`diskReclaimGB` \(default (\d+); 0 disables\)/,
    defaultConfig().diskReclaimGB,
  );
});

test("worktreeIdleReclaimHours (default 24) matches defaultConfig", () => {
  pinned(
    "docs/how-it-works.md: `worktreeIdleReclaimHours` (default 24; 0 disables)",
    /`worktreeIdleReclaimHours` \(default (\d+); 0 disables\)/,
    defaultConfig().worktreeIdleReclaimHours,
  );
});

test("self-redeploy restart cooldown (4 hours) matches RESTART_COOLDOWN_MS", () => {
  pinned(
    "docs/how-it-works.md: at most once every 4 hours",
    /at most once every (\d+) hours/,
    RESTART_COOLDOWN_MS / HOUR_MS,
  );
});

test("dashboard daily-cap default (50) matches defaultConfig.maxDailyCostUsd", () => {
  pinned(
    "docs/how-it-works.md: `maxDailyCostUsd` (default $50; 0 disables)",
    /`maxDailyCostUsd` \(default \$(\d+); 0 disables\)/,
    defaultConfig().maxDailyCostUsd,
  );
});

test("the brief-prompt cap (4096 characters) matches BRIEF_TEXT_MAX_CHARS", () => {
  pinned(
    "docs/how-it-works.md: The prompt is capped at 4096 characters",
    /capped at (\d+) characters because it rides into every run/,
    BRIEF_TEXT_MAX_CHARS,
  );
});

test("the fixed 80% budget and per-role-cap warning threshold match BUDGET_WARNING_FRACTION", () => {
  pinned(
    "docs/how-it-works.md: spend crosses a fixed 80% of the cap",
    /crosses a fixed (\d+)% of the cap/,
    BUDGET_WARNING_FRACTION * 100,
  );
  pinned(
    "docs/how-it-works.md: crosses the same fixed 80% while it is still running",
    /same\s+fixed (\d+)% while it is still running/,
    BUDGET_WARNING_FRACTION * 100,
  );
});

test("the consecutive-failure pause (10) matches ERROR_STREAK_BREAKER", () => {
  pinned(
    "docs/how-it-works.md: after 10 consecutive failed runs a role is paused",
    /after\s+(\d+) consecutive failed runs a role is paused/,
    ERROR_STREAK_BREAKER,
  );
});

test("the three 30 s wait-event thresholds match their constants", () => {
  pinned(
    "docs/how-it-works.md: a lease that waits 30 s or more logs a `slot_wait`",
    /waits (\d+) s or more\s+logs a `slot_wait`/,
    SLOT_WAIT_EVENT_MS / 1000,
  );
  pinned(
    "docs/how-it-works.md: admission waits 30 s or more logs a `provider_wait`",
    /admission waits\s+(\d+) s or more because the team is busy logs a `provider_wait`/,
    PROVIDER_WAIT_EVENT_MS / 1000,
  );
  pinned(
    "docs/how-it-works.md: permit wait reaches 30 s logs a `check_wait`",
    /permit wait reaches (\d+) s logs a `check_wait`/,
    CHECK_WAIT_EVENT_MS / 1000,
  );
});

test("the three 10-minute doctor contention warn totals match their constants", () => {
  pinned(
    "docs/how-it-works.md: the workspaces row warns once they total 10 minutes",
    /warns once they total (\d+)\s+minutes/,
    SLOT_WAIT_WARN_TOTAL_MS / 60_000,
  );
  pinned(
    "docs/how-it-works.md: the provider contention row warns at 10 minutes",
    /row sums the last 24 h and warns at (\d+) minutes/,
    PROVIDER_WAIT_WARN_TOTAL_MS / 60_000,
  );
  pinned(
    "docs/how-it-works.md: the check contention row warns at 10 minutes",
    /warns at\s+(\d+) minutes, naming `maxConcurrentChecks`/,
    CHECK_WAIT_WARN_TOTAL_MS / 60_000,
  );
});

test("the min-run clock (20 s by default) matches defaultConfig().minRunIntervalSeconds", () => {
  pinned(
    "docs/how-it-works.md: min-run clock (20 s by default)",
    /min-run clock \((\d+) s\s+by default\)/,
    defaultConfig().minRunIntervalSeconds,
  );
});

/** The Updates section's prose — the shared sectionText (helpers/doc-claims.ts) from its
 * `## Updates` heading to the next `##` heading; sectionText fails the file, naming the heading,
 * when the heading is gone. The status-string checks read its backtick quotes against what
 * buildBadge emits. */
const UPDATES_SECTION = sectionText(DOC, "Updates");

/** The build-status strings the Updates section quotes, in the form the code emits. */
const STATUS_STRINGS = ["update available", "update waiting", "restart blocked"];

test("the Updates section quotes each build-status string in exactly the lowercase form the code emits", () => {
  const quoted = [...UPDATES_SECTION.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? "");
  for (const status of STATUS_STRINGS) {
    const variants = quoted.filter((q) => q.toLowerCase() === status);
    assert.ok(variants.length > 0,
      `docs/how-it-works.md Updates: the quoted \`${status}\` is missing — the sentence moved or the quote was dropped`);
    for (const variant of variants) {
      assert.equal(variant, status,
        `docs/how-it-works.md Updates quotes \`${variant}\`, but the code emits \`${status}\` — the doc quote drifted`);
    }
  }
});

test("buildBadge emits the status fragments the Updates section quotes, from fixtures built the way test/badges.test.ts builds them", () => {
  const base = { sha: "a".repeat(40), builtAt: 1 };
  // The doc's `update available` claim is the stale fragment's lead:
  // `update available (` + the behind-count phrase + `)`.
  const stale = buildBadge({ ...base, stale: true, aheadCommits: 4 });
  assert.ok(stale.includes(" — update available (4 commits behind)"),
    `src/ui/badges.ts buildBadge's stale fragment no longer carries the doc's quoted \`update available\`: it reads "${stale}"`);
  // The doc's `update waiting` quote is the waiting fragment's prefix:
  // `update waiting: main is ` + the ahead count + ` ahead at `.
  const waiting = buildBadge({ ...base, waitingForCheck: { head: "c".repeat(40), aheadCommits: 6 } });
  assert.ok(waiting.includes(" — update waiting: main is 6 commits ahead at cccccccc"),
    `src/ui/badges.ts buildBadge's waiting fragment no longer carries the doc's quoted \`update waiting\`: it reads "${waiting}"`);
  // The doc's `restart blocked` quote opens the refusal fragment:
  // `; restart blocked: ` plus the reason.
  const blocked = buildBadge({ ...base, restartBlocked: "main cccccccc is red" });
  assert.ok(blocked.includes("; restart blocked: main cccccccc is red"),
    `src/ui/badges.ts buildBadge's restart-blocked fragment no longer carries the doc's quoted \`restart blocked\`: it reads "${blocked}"`);
});
