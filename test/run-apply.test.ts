import test from "node:test";
import assert from "node:assert/strict";
import {
  applyMergeOutcome,
  applyRunOutcome,
  ERROR_STREAK_WARN,
  onErrorStreak,
  QUIET_KILL_RESUME_LIMIT,
} from "../src/run/run-apply.js";
import type { RunOutcome } from "../src/run/run-outcome.js";
import {
  clearBackoff,
  ERROR_BACKOFF,
  nextBackoffSeconds,
  restoreMidRunWake,
  YIELD_RING,
  yieldMultiplier,
} from "../src/scheduling/backoff.js";
import { freshRunnerState } from "../src/runner/runner-state.js";
import type { RunnerState } from "../src/runner/runner-state-types.js";
import type { TumwaterConfig } from "../src/config/config-schema.js";
import { defaultConfig } from "../src/config/config.js";
import { DIRECTOR_ROLE, OBSERVER_ROLES } from "../src/roles/roles.js";
import { todayStamp } from "../src/budget/budget.js";

/** The per-role scheduling policy's tests (src/run/run-apply.ts for the outcome application,
 * src/scheduling/backoff.ts for the clock): what a finished run or merge does to the role's
 * state and
 * clock — the wake semantics, the backoff ladders, the bounded cut-off/quiet-kill resume
 * streaks — and the review-verdict record. Moved out of
 * runner-state.test.ts when the policy split out of runner-state.ts, whose own tests (load/save,
 * zeroCounters) stayed there. */

test("clearBackoff zeroes the backoff and pulls nextRunAt to now, preserving everything else", () => {
  const s = freshRunnerState("clean");
  s.runs = 12;
  s.commits = 5;
  s.generatedTokens = 987654;
  s.totalCostUsd = 3.14;
  s.nextRunAt = 1_700_000_000_000; // two hours out — deep backoff
  s.backoffSeconds = 7680;
  s.lastMainHead = "abc123";
  s.lastResult = "no_change";
  s.lastSummary = "found nothing";
  s.dayStamp = todayStamp(); // daily budget window — must survive a wake
  s.dayCostUsd = 12.5;

  const now = 1_700_000_001_000;
  const w = clearBackoff(s, now);
  assert.equal(w.backoffSeconds, 0);
  assert.equal(w.nextRunAt, now);
  // Waking is a scheduling operation, not an observation-window reset: counters, wake
  // tracking, last-result fields, and the daily budget window are untouched.
  assert.equal(w.runs, 12);
  assert.equal(w.commits, 5);
  assert.equal(w.generatedTokens, 987654);
  assert.equal(w.totalCostUsd, 3.14);
  assert.equal(w.lastMainHead, "abc123");
  assert.equal(w.lastResult, "no_change");
  assert.equal(w.lastSummary, "found nothing");
  assert.equal(w.dayStamp, s.dayStamp);
  assert.equal(w.dayCostUsd, 12.5);
  // Pure: the input is unchanged and the result is a new object.
  assert.equal(s.backoffSeconds, 7680);
  assert.notEqual(w, s);
});

test("restoreMidRunWake re-applies a wake that was consumed while the run was in flight", () => {
  // The residual race the queue-due-ness fix leaves (BUGS.md 2026-09-25): a plain
  // `tumwater wake --role` with an empty queue consumed mid-run is clobbered by the
  // end-save — applyRunOutcome re-stamps lastRunEndedAt past wokenAt and schedules
  // nextRunAt a fresh interval out, so the demand silently waits out qa's two-hour clock.
  // restoreMidRunWake, called by the run's end-save after applyRunOutcome, re-applies the
  // demand exactly like a wake arriving one poll after the run ended.
  const s = freshRunnerState("qa");
  const start = Date.now() - 2000; // the run began two seconds ago and is still running
  s.lastRunStartedAt = start;
  s.running = true;
  s.nextRunAt = start + 2 * 3600 * 1000;
  // One second into the run, the operator wakes the role — what consumeWakeRequest's
  // r.wake() does to the in-memory state the in-flight run holds.
  Object.assign(s, clearBackoff(s, start + 1000));
  assert.equal(s.wokenAt, start + 1000);
  // The run ends: the outcome's own schedule overwrites the wake.
  applyRunOutcome(s, testConfig(), "qa", { result: "no_change" });
  assert.ok(s.nextRunAt > (s.lastRunEndedAt ?? 0), "the outcome's fresh gap clock is armed");
  assert.ok((s.wokenAt ?? 0) < (s.lastRunEndedAt ?? 0), "wokenAt no longer exempts the fresh gap");
  // The end-save path re-applies the mid-run wake.
  assert.equal(restoreMidRunWake(s), true);
  assert.equal(s.backoffSeconds, 0);
  assert.ok(s.nextRunAt <= Date.now() + 1, "due now, like a wake arriving after the run (the +1 floors a same-ms wokenAt tie)");
  assert.ok((s.wokenAt ?? 0) > (s.lastRunEndedAt ?? 0), "the min-gap exemption is re-armed");
});

test("restoreMidRunWake leaves a wake older than the run's start alone", () => {
  // Self-clearing must hold: a wake honored by the run that just ran (stamped before its
  // start, e.g. an old wokenAt carried in state) must not re-arm itself at every end-save.
  const s = freshRunnerState("qa");
  const now = Date.now();
  s.lastRunStartedAt = now - 60_000;
  s.wokenAt = now - 120_000;
  s.nextRunAt = now + 2 * 3600 * 1000;
  applyRunOutcome(s, testConfig(), "qa", { result: "no_change" });
  const scheduled = s.nextRunAt;
  assert.equal(restoreMidRunWake(s), false);
  assert.equal(s.nextRunAt, scheduled, "the outcome's own schedule stands");
});

test("restoreMidRunWake does not pull a cut-off resume past its deliberate wait", () => {
  // A cut-off outcome deliberately waits one interval before resuming the compacted session;
  // a mid-run wake must not shortcut that wait (the resume is the role acting on a demand
  // already — isEligible's resume gate is documented as intentional).
  const s = freshRunnerState("qa");
  const start = Date.now();
  s.lastRunStartedAt = start;
  s.running = true;
  Object.assign(s, clearBackoff(s, start + 1000));
  applyRunOutcome(s, testConfig(), "qa", { result: "no_change", cutOff: true });
  assert.equal(s.resumePending, true);
  const scheduled = s.nextRunAt;
  assert.equal(restoreMidRunWake(s), false);
  assert.equal(s.nextRunAt, scheduled, "the resume's deliberate wait stands");
});

test("nextBackoffSeconds caps an initial above max and treats non-positive current as first", () => {
  const ladder = { initialSeconds: 100, factor: 2, maxSeconds: 30 };
  assert.equal(nextBackoffSeconds(0, ladder), 30); // min(initial, max)
  assert.equal(nextBackoffSeconds(-5, ladder), 30); // current <= 0 → initial (capped)
  assert.equal(nextBackoffSeconds(29, ladder), 30); // growth still capped at max
});

// --- Yield-scaled clocks: the ring and the multiplier it feeds ---

test("yieldMultiplier: ten consecutive empty runs double the gap, and it caps at 8", () => {
  // Below ten empties the plain gap stands — the ring has to say something before it
  // stretches anything.
  assert.equal(yieldMultiplier([]), 1);
  assert.equal(yieldMultiplier("n".repeat(9).split("")), 1);
  assert.equal(yieldMultiplier("n".repeat(10).split("")), 2);
  // Doubling per five further empties: 15 → 4, 20 → 8, and the cap holds past it.
  assert.equal(yieldMultiplier("n".repeat(14).split("")), 2);
  assert.equal(yieldMultiplier("n".repeat(15).split("")), 4);
  assert.equal(yieldMultiplier("n".repeat(19).split("")), 4);
  assert.equal(yieldMultiplier("n".repeat(20).split("")), 8);
  assert.equal(yieldMultiplier("n".repeat(30).split("")), 8);
});

test("yieldMultiplier: one merge in the last ten counted runs resets it to 1", () => {
  // A merge anywhere in the recent window is the evidence the clock trusts — even with
  // nine empties stacked in front of it.
  assert.equal(yieldMultiplier("nnnnnnnnnL".split("")), 1);
  assert.equal(yieldMultiplier(("n".repeat(19) + "L").split("")), 1);
  // But a merge older than the last ten does not: it has aged out of the recent window,
  // and the empties since it are what the clock now answers for (nineteen empties → ×4).
  assert.equal(yieldMultiplier(("L" + "n".repeat(19)).split("")), 4);
  // A merge exactly ten runs back is still inside the recent window — the tenth entry.
  assert.equal(yieldMultiplier(("nnnnnnnnnnL" + "n".repeat(9)).split("")), 1);
});

test("applyRunOutcome maintains the yield ring: merges and empties recorded, the error class skipped", () => {
  const s = freshRunnerState("perf");
  // Read through a fresh call each time: the assertions below must see the ring as
  // applyRunOutcome left it, not a narrowed snapshot of an earlier value.
  const ringOf = (): string => s.recentOutcomes ?? "";
  applyRunOutcome(s, testConfig(), "perf", { result: "no_change" });
  assert.equal(s.recentOutcomes, "n");
  applyRunOutcome(s, testConfig(), "perf", { result: "refused" });
  applyRunOutcome(s, testConfig(), "perf", { result: "rejected" });
  assert.equal(s.recentOutcomes, "nnn", "every non-merge counted result is an empty");
  applyRunOutcome(s, testConfig(), "perf", { result: "error" });
  applyRunOutcome(s, testConfig(), "perf", { result: "aborted" });
  applyRunOutcome(s, testConfig(), "perf", { result: "quiet_killed" });
  assert.equal(s.recentOutcomes, "nnn", "the error class is no yield evidence — neither raises nor resets");
  applyRunOutcome(s, testConfig(), "perf", { result: "queued" });
  applyRunOutcome(s, testConfig(), "perf", { result: "changed" });
  assert.equal(s.recentOutcomes, "nnnLL", "a merge (changed or queued) records L");
  // The ring is bounded: past YIELD_RING the oldest entries fall off.
  for (let i = 0; i < YIELD_RING; i++) applyRunOutcome(s, testConfig(), "perf", { result: "no_change" });
  assert.equal(ringOf().length, YIELD_RING);
  assert.equal(ringOf(), "n".repeat(YIELD_RING));
  // And a full ring of empties is exactly the cap-earning state the multiplier reads.
  assert.equal(yieldMultiplier(ringOf().split("")), 8);
});

// --- Post-run outcome recording + next-run scheduling (extracted from RoleRunner.run) ---

/** A queued run's pinned commit — the key its stashed summary is filed under. */
const PINNED = "a".repeat(40);

/** A config with a small idle backoff so the assertions below stay readable. */
function testConfig(): TumwaterConfig {
  const cfg = defaultConfig(); // minRunIntervalSeconds: 20
  cfg.idleBackoff = { initialSeconds: 30, factor: 2, maxSeconds: 3600 };
  return cfg;
}

test("applyRunOutcome records the outcome and schedules a changed run at the role's minimum interval", () => {
  const s = freshRunnerState("feature");
  s.running = true;
  s.phase = "review"; // set around the gate's run — must not linger after the run
  s.commits = 4;
  const cfg = testConfig();
  const before = Date.now();
  applyRunOutcome(s, cfg, "feature", { result: "changed", summary: "did it" });
  assert.equal(s.running, false);
  assert.equal(s.phase, undefined);
  assert.equal(s.lastResult, "changed");
  assert.equal(s.lastSummary, "did it");
  const endedAt = s.lastRunEndedAt;
  assert.ok(endedAt !== undefined && endedAt >= before && endedAt <= Date.now(), "lastRunEndedAt stamped");
  assert.equal(s.commits, 5);
  assert.equal(s.backoffSeconds, 0);
  assert.ok(
    s.nextRunAt >= before + 20_000 && s.nextRunAt <= Date.now() + 20_000,
    "waits at least the minimum interval",
  );
});

test("a review outcome leaves the authoring record alone; an authoring outcome in the same state still updates it", () => {
  // A post-merge review run is not an authoring outcome (plans/review-as-run.md part 2a): the
  // review neither pushes back the role's next authoring run nor reads as one in the "last
  // result" cell. lastRunEndedAt, every streak, the yield ring, lastResult and lastSummary keep
  // their authoring values, no schedule helper runs, and the review-run markers (phase,
  // reviewing) clear — aborted included (the arm's abort test, post-merge-review.test.ts).
  const REVIEWED = "0123456789abcdef0123456789abcdef01234567";
  const seeded = (outcome: RunOutcome): RunnerState => {
    const s = freshRunnerState("feature");
    s.running = true;
    s.phase = "review";
    s.reviewing = REVIEWED;
    s.lastRunEndedAt = 1_700_000_000_000;
    s.lastResult = "changed";
    s.lastSummary = "did the thing";
    s.noChangeStreak = 2;
    s.consecutiveErrors = 1;
    s.recentOutcomes = "LLn";
    s.nextRunAt = 1_700_000_900_000;
    applyRunOutcome(s, testConfig(), "feature", outcome);
    return s;
  };
  const review = seeded({ result: "no_change", reviewCommit: REVIEWED });
  assert.equal(review.running, false, "the run is over");
  assert.equal(review.phase, undefined);
  assert.equal(review.reviewing, undefined);
  assert.equal(review.lastRunEndedAt, 1_700_000_000_000, "the authoring end stamp stands");
  assert.equal(review.lastResult, "changed");
  assert.equal(review.lastSummary, "did the thing");
  assert.equal(review.noChangeStreak, 2, "the no-change streak is untouched");
  assert.equal(review.consecutiveErrors, 1, "the error streak is untouched");
  assert.equal(review.recentOutcomes, "LLn", "the yield ring keeps its authoring record");
  assert.equal(review.nextRunAt, 1_700_000_900_000, "the authoring clock is untouched");
  assert.equal(review.commits, 0);
  // The same state under an authoring outcome still updates every field the review leaves alone.
  const authoring = seeded({ result: "no_change", summary: "nothing to do" });
  assert.ok((authoring.lastRunEndedAt ?? 0) > 1_700_000_000_000, "lastRunEndedAt re-stamped");
  assert.equal(authoring.lastResult, "no_change");
  assert.equal(authoring.lastSummary, "nothing to do");
  assert.equal(authoring.noChangeStreak, 3, "the no-change streak grows");
  assert.equal(authoring.consecutiveErrors, 0, "a completed non-error result resets the error streak");
  assert.equal(authoring.recentOutcomes, "LLnn", "the ring records the empty");
  assert.notEqual(authoring.nextRunAt, 1_700_000_900_000, "the schedule helper ran");
  assert.equal(authoring.phase, undefined);
});

test("applyRunOutcome: rejected runs and a director's skipped run wait the minimum interval without counting a commit", () => {
  for (const result of ["rejected", "skipped"] as const) {
    const s = freshRunnerState(result === "rejected" ? "feature" : "director");
    s.commits = 2;
    applyRunOutcome(s, testConfig(), s.role, { result });
    assert.equal(s.lastResult, result);
    assert.equal(s.commits, 2, `${result} merges nothing on main`);
    assert.equal(s.backoffSeconds, 0);
    assert.ok(
      s.nextRunAt >= Date.now() - 1_000 && s.nextRunAt <= Date.now() + 21_000,
      `next run is due after the minimum interval (${result})`,
    );
  }
});

test("applyRunOutcome: consecutive skipped runs climb the idle ladder, capped, and a real run resets it", () => {
  // A skipped outcome used to reschedule on minRunIntervalSeconds alone — "no backoff
  // bookkeeping" — so a role that declines to run over and over (nothing worth doing, a
  // deferral, a skip gate) woke on the fixed minimum forever while an idle role climbed the
  // idle ladder. It now advances the same ladder, so its wake is bounded by idleBackoff.max.
  // The schedule is the sum of TWO wall-clock reads — this test's and scheduleBackoff's inside
  // the call — so it is bracketed, never pinned: a clock that advances across the call (the
  // 1 ms the merge gate saw on 2026-11-23) made the old strict equality fail on a green tree.
  const cfg = testConfig(); // idleBackoff: 30 s base, ×2, cap 3600 s
  const s = freshRunnerState("ci");
  const ladders: number[] = [];
  for (let i = 0; i < 8; i++) {
    const before = Date.now();
    applyRunOutcome(s, cfg, s.role, { result: "skipped" });
    const after = Date.now();
    ladders.push(s.backoffSeconds);
    assert.equal(s.skippedStreak, i + 1, `skip ${i + 1} counts the streak`);
    assert.ok(
      s.backoffSeconds <= cfg.idleBackoff.maxSeconds,
      `skip ${i + 1} never passes the idle cap`,
    );
    assert.ok(
      s.nextRunAt !== null &&
        s.nextRunAt >= before + s.backoffSeconds * 1000 &&
        s.nextRunAt <= after + s.backoffSeconds * 1000,
      `skip ${i + 1} wakes one ladder step after a clock read taken around the call`,
    );
  }
  // 30, 60, 120, 240, 480, 960, 1920, then the cap holds at 3600.
  assert.deepEqual(ladders, [30, 60, 120, 240, 480, 960, 1920, 3600]);
  // A run that does real work re-arms the ladder from the bottom, so the next skip is one
  // base step out, not the continuation of the skip streak.
  applyRunOutcome(s, cfg, s.role, { result: "changed", commit: "abc1234" });
  assert.equal(s.skippedStreak, 0, "a changed run clears the skip streak");
  assert.equal(s.backoffSeconds, 0, "and the shared ladder");
  applyRunOutcome(s, cfg, s.role, { result: "skipped" });
  assert.equal(s.skippedStreak, 1);
  const afterSkip = Date.now();
  assert.ok(
    s.nextRunAt !== null &&
      s.nextRunAt >= afterSkip &&
      s.nextRunAt - afterSkip <= cfg.idleBackoff.initialSeconds * 1000 + 500,
    "the skip after real work is back at the ladder's first step",
  );
  // A rejected run resets it too — the entry names that arm.
  s.skippedStreak = 4;
  applyRunOutcome(s, cfg, s.role, { result: "rejected" });
  assert.equal(s.skippedStreak, 0, "a rejected run clears the skip streak");
});

test("applyRunOutcome: a skipped run's wake is bracketed when the clock ticks inside the call", (t) => {
  // The 2026-11-23 flake, made deterministic. The skip arm's wake is the sum of TWO wall-clock
  // reads: this test's `before` and scheduleBackoff's own `Date.now()` inside applyRunOutcome. On
  // a fast machine the two reads return the same millisecond, so
  // the old strict equality held; when the clock advanced by 1 ms across the call it could not —
  // the gate's actual 1795492341992 against expected 1795492341991. A clock that advances one
  // millisecond per read reproduces that every time, which is why the arm's wake is bracketed
  // above rather than pinned to one read.
  const cfg = testConfig();
  const BASE = 1_795_492_341_000; // a fixed epoch: this test never reads the live wall clock
  let clock = BASE;
  const stepper = t.mock.method(Date, "now", () => clock++);
  try {
    const s = freshRunnerState("ci");
    s.backoffSeconds = 30; // so the next skip climbs to the second rung — the rung that flaked
    const before = Date.now();
    applyRunOutcome(s, cfg, s.role, { result: "skipped" });
    const after = Date.now();
    assert.equal(s.backoffSeconds, 60, "the second skip is one doubling off the base");
    assert.ok(
      s.nextRunAt !== null &&
        s.nextRunAt >= before + s.backoffSeconds * 1000 &&
        s.nextRunAt <= after + s.backoffSeconds * 1000,
      "the wake sits one rung out from a clock read taken around the call",
    );
  } finally {
    stepper.mock.restore();
  }
});

test("applyRunOutcome: the director's skipped run still schedules at exactly the minimum interval", () => {
  // The director runs on inbox demand; escalating its clock would park a queued operator
  // request behind an idle backoff of up to an hour, so its skip arm stays on the minimum.
  const cfg = testConfig();
  const s = freshRunnerState(DIRECTOR_ROLE);
  for (let i = 0; i < 3; i++) {
    const before = Date.now();
    applyRunOutcome(s, cfg, s.role, { result: "skipped" });
    assert.equal(s.backoffSeconds, 0, `director skip ${i + 1} raises no ladder`);
    assert.ok(
      s.nextRunAt >= before + cfg.minRunIntervalSeconds * 1000 &&
        s.nextRunAt <= Date.now() + cfg.minRunIntervalSeconds * 1000 + 500,
      `director skip ${i + 1} waits the minimum interval`,
    );
  }
});

test("applyRunOutcome: a queued run schedules like a change without counting a commit", () => {
  // Merge queue 3/5: the run committed and enqueued — productive work, so the minimum-interval
  // schedule applies — but `commits` keeps meaning "merged to main": applyMergeOutcome
  // increments it when the merge slot actually merges.
  const s = freshRunnerState("feature");
  s.commits = 4;
  s.phase = "review"; // any marker from around the pin — must not linger after the run
  s.lastResult = "refused";
  s.lastSummary = "objected to the plan";
  applyRunOutcome(s, testConfig(), "feature", { result: "queued", summary: "did it", commit: PINNED });
  // `queued` is in-flight work, not a completed result (BUGS.md 2026-09-23): the last-result
  // pair keeps the prior outcome WITH its own summary — the queued run's summary must not be
  // shown beside a result it did not produce — and the summary is stashed, keyed by the pinned
  // sha, for the merge to pair with its result.
  assert.equal(s.lastResult, "refused", "the prior completed result stays while the change is pending");
  assert.equal(s.lastSummary, "objected to the plan", "…next to its own summary");
  assert.deepEqual(s.queuedSummary, { sha: PINNED, summary: "did it" });
  assert.ok(s.lastRunEndedAt !== undefined, "the run itself did end");
  assert.equal(s.commits, 4, "the commit is not counted until it merges");
  assert.equal(s.backoffSeconds, 0);
  assert.ok(
    s.nextRunAt >= Date.now() - 1_000 && s.nextRunAt <= Date.now() + 21_000,
    "next run is due after the minimum interval",
  );
});

test("applyMergeOutcome folds the merge's result into the authoring state", () => {
  const change = { sha: PINNED, summary: "did it" };
  // A merged change counts the commit the run queued and clears the gate's phase marker.
  const s = freshRunnerState("feature");
  s.phase = "review";
  applyMergeOutcome(s, "changed", change);
  assert.equal(s.lastResult, "changed");
  assert.equal(s.commits, 1);
  assert.ok(s.lastMergedAt !== undefined && s.lastMergedAt <= Date.now(), "a changed merge stamps lastMergedAt");
  assert.equal(s.phase, undefined);

  // A fresh role starts with no last-merged stamp: the age reads "never" until it merges.
  assert.equal(freshRunnerState("feature").lastMergedAt, undefined);

  // Non-terminal outcomes record the failure, count no commit, and clear the marker — the
  // retry rides next-run leftover recovery, so the state just has to show the failure.
  for (const result of ["rejected", "review_error", "merge_conflict", "merge_blocked", "error"] as const) {
    const n = freshRunnerState("feature");
    n.lastMergedAt = 12345; // a prior merge's stamp
    applyMergeOutcome(n, result, change);
    assert.equal(n.lastResult, result);
    assert.equal(n.commits, 0, `${result} merges nothing on main`);
    assert.equal(n.lastMergedAt, 12345, `${result} leaves the prior last-merged stamp`);
    assert.equal(n.phase, undefined);
  }

  // An aborted merge keeps the marker: a shutdown mid-review must re-review the pinned work
  // fresh on the next launch, and the dashboard shows the merge as interrupted, not done.
  const a = freshRunnerState("feature");
  a.phase = "review";
  applyMergeOutcome(a, "aborted", change);
  assert.equal(a.lastResult, "aborted");
  assert.equal(a.commits, 0);
  assert.equal(a.phase, "review");
});

test("a withdrawn merge ends the change's life without a strike against its author", () => {
  // merge-withdrawn.ts dropped the change because main no longer lists its backlog entry: not a
  // verdict about the author, so no streak, no backoff and no merged commit; the pin is gone,
  // so the conflict streak and any hand-back for it end with it.
  const change = { sha: PINNED, summary: "implement beta" };
  const s = freshRunnerState("feature-2");
  s.consecutiveErrors = 1;
  s.mergeConflicts = { sha: PINNED, count: 1 };
  s.conflictHandback = { sha: PINNED, at: 1, reason: "merge", applied: true };
  applyMergeOutcome(s, "withdrawn", change);
  assert.equal(s.lastResult, "withdrawn");
  assert.equal(s.commits, 0);
  assert.equal(s.consecutiveErrors, 1, "the streak neither grows nor resets");
  assert.equal(s.backoffSeconds, 0);
  assert.equal(s.mergeConflicts, undefined);
  assert.equal(s.conflictHandback, undefined);
});

// A stale reject must not outlive the merge that supersedes it: a review-exempt (or
// review-disabled) merge records no verdict, so before this fix lastReview stayed "reject"
// and run-prompt.ts injected the rejected note on every later run, long after main had moved
// past the objection (BUGS.md 2026-10-07). The clear is conditional on no revision being owed:
// a merge that left a rejected change's revision pending did not resolve it, so its next
// revision run still needs the objections.
test("a merged change clears a stale review rejection unless a revision is still owed", () => {
  const change = { sha: PINNED, summary: "did it" };

  const s = freshRunnerState("feature");
  s.lastReview = { verdict: "reject", reasons: ["md-only edit"], head: PINNED, at: 1 };
  applyMergeOutcome(s, "changed", change);
  assert.equal(s.lastReview, undefined, "the merged change supersedes the rejection");

  // A per-role user-request run can merge an unrelated change while the rejected change still
  // owes a revision (merge-core.ts sets `state.revision` for it): the objections must survive.
  const pending = freshRunnerState("feature");
  pending.lastReview = { verdict: "reject", reasons: ["md-only edit"], head: PINNED, at: 1 };
  pending.revision = { sha: PINNED, round: 1, at: 2 };
  applyMergeOutcome(pending, "changed", change);
  assert.equal(pending.lastReview?.verdict, "reject", "a pending revision keeps the rejection");

  // A non-merge outcome must keep it: the objection still stands until a change merges.
  const n = freshRunnerState("feature");
  n.lastReview = { verdict: "reject", reasons: ["md-only edit"], head: PINNED, at: 1 };
  applyMergeOutcome(n, "merge_conflict", change);
  assert.equal(n.lastReview?.verdict, "reject", "an unmerged change leaves the rejection standing");
});

test("a rejection past the warn bar backs the re-author off on the error ladder", () => {
  // BUGS.md 2026-09-30: the rejection episode's accumulation point is applyMergeOutcome's
  // rejected branch — the authoring run ends `queued`, which only preserves the streak — so
  // the ladder the run-side errors climb must be reachable from here too. The rung derives
  // from the streak, because every queued run zeroes backoffSeconds on its way out (a rung
  // read from backoffSeconds would be pinned at its first value); below the warn bar the fast
  // first retries keep the queued run's minimum-interval schedule untouched.
  const cfg = testConfig();
  const change = { sha: PINNED, summary: "did it" };
  const s = freshRunnerState("feature");
  const rungs: number[] = [];
  for (let i = 1; i <= 10; i++) {
    applyRunOutcome(s, cfg, "feature", { result: "queued", commit: PINNED });
    assert.equal(s.backoffSeconds, 0, `queued run ${i} zeroes the ladder on its way out`);
    const scheduledAt = s.nextRunAt!;
    applyMergeOutcome(s, "rejected", change);
    assert.equal(s.consecutiveErrors, i, `rejection ${i} feeds the streak`);
    rungs.push(s.backoffSeconds);
    if (i < ERROR_STREAK_WARN) {
      assert.equal(s.backoffSeconds, 0, `rejection ${i} sits below the warn bar`);
      assert.equal(s.nextRunAt, scheduledAt, `rejection ${i} keeps the min-interval schedule`);
    } else {
      const rung = Math.min(
        ERROR_BACKOFF.initialSeconds * 2 ** (i - ERROR_STREAK_WARN),
        ERROR_BACKOFF.maxSeconds,
      );
      assert.equal(s.backoffSeconds, rung, `rejection ${i} sits on the error-ladder rung`);
      assert.ok(s.nextRunAt! >= scheduledAt, `rejection ${i} never pulls the next run earlier`);
      assert.ok(
        s.nextRunAt! >= Date.now() + rung * 1000 - 1_000,
        `rejection ${i} waits out its rung`,
      );
    }
  }
  // Same ladder the run-side errors climb (30 → 600 cap), just entered at the warn bar.
  assert.deepEqual(rungs, [0, 0, 30, 60, 120, 240, 480, 600, 600, 600]);
});

test("a revision-round rejection leaves the error streak unchanged; only a final one counts", () => {
  // BUGS.md 2026-10-14: recordRejectedChange sets `state.revision` while a rejected change
  // goes back for another round and clears it when the chain is exhausted. The streak counts
  // only the FINAL rejection, so ONE change's revision chain (however many rounds) never
  // crosses the warn bar by itself — the exhausted third round of a chain is streak 1, not
  // streak 3. A clear revision ever after stands for the director (it never revises) and a
  // deterministic merge-check reject, which have no revision to begin with.
  const cfg = testConfig();
  const change = { sha: PINNED, summary: "did it" };

  // Round 1 and 2 of one change: recordRejectedChange leaves `revision` set, so neither the
  // streak nor the re-author's fast schedule moves.
  const s = freshRunnerState("feature");
  for (const round of [1, 2]) {
    applyRunOutcome(s, cfg, "feature", { result: "queued", commit: PINNED });
    s.revision = { sha: PINNED, round, at: Date.now() };
    const scheduledAt = s.nextRunAt!;
    applyMergeOutcome(s, "rejected", change);
    assert.equal(s.consecutiveErrors ?? 0, 0, `round ${round} rejection does not feed the streak`);
    assert.equal(s.backoffSeconds, 0, `round ${round} rejection keeps the fast retry`);
    assert.equal(s.nextRunAt, scheduledAt, `round ${round} rejection keeps the min-interval schedule`);
  }

  // The exhausted (final) rejection clears the revision and counts once — so a chain that
  // exhausts its rounds reads streak 1, not streak 3, and does not cross the warn bar.
  s.revision = undefined;
  applyMergeOutcome(s, "rejected", change);
  assert.equal(s.consecutiveErrors, 1, "the exhausted chain's final rejection counts once");
  assert.equal(s.backoffSeconds, 0, "a single final rejection sits below the warn bar");
  assert.match(s.lastError!, /^review rejected:/, "the final rejection records its reason");
});

// A hand-back record must live exactly as long as the resolution it encodes: a merge
// hand-back run that ends without committing its edits (no_change, user_aborted, a spent
// quiet-kill resume) abandons them, and a stale record would make a later change's cap
// conflict be discarded as "already handed back" instead of handed back (PLANS.md
// "Robust conflict landing, part 2/2", review objection). It survives a queued resolution, a
// pending revision, and a resumable session.
test("a hand-back record is cleared when the run abandons its edits", () => {
  const cfg = testConfig();
  const hb = { sha: PINNED, at: 1, reason: "merge" as const, applied: true };

  const abandoned = freshRunnerState("feature");
  abandoned.conflictHandback = { ...hb };
  applyRunOutcome(abandoned, cfg, "feature", { result: "no_change" });
  assert.equal(abandoned.conflictHandback, undefined, "no_change abandons the marker edits");

  const aborted = freshRunnerState("feature");
  aborted.conflictHandback = { ...hb };
  applyRunOutcome(aborted, cfg, "feature", { result: "user_aborted" });
  assert.equal(aborted.conflictHandback, undefined, "a deliberate abort abandons them too");

  const queued = freshRunnerState("feature");
  queued.conflictHandback = { ...hb };
  applyRunOutcome(queued, cfg, "feature", { result: "queued", commit: PINNED });
  assert.notEqual(queued.conflictHandback, undefined, "a queued resolution keeps the bound");

  const resumed = freshRunnerState("feature");
  resumed.conflictHandback = { ...hb };
  applyRunOutcome(resumed, cfg, "feature", { result: "aborted" });
  assert.notEqual(resumed.conflictHandback, undefined, "a resumable session still holds the edits");

  const revision = freshRunnerState("feature");
  revision.conflictHandback = { ...hb };
  revision.revision = { sha: PINNED, round: 1, at: 2 };
  applyRunOutcome(revision, cfg, "feature", { result: "no_change" });
  assert.notEqual(revision.conflictHandback, undefined, "an owed revision still needs it");
});

// A pin that keeps failing to merge used to re-queue forever (merge-queue speed 3c made recovery
// re-queue instead of the next authored commit dropping it): the streak leftover recovery caps
// counts consecutive merge_conflict merges of ONE sha.
test("applyMergeOutcome counts consecutive merge conflicts per pinned sha", () => {
  const s = freshRunnerState("feature");
  applyMergeOutcome(s, "merge_conflict", { sha: "aaa", summary: "x" });
  applyMergeOutcome(s, "merge_conflict", { sha: "aaa", summary: "x" });
  assert.deepEqual(s.mergeConflicts, { sha: "aaa", count: 2 });
  // Outcomes that keep the pin as it was leave the count standing.
  for (const result of ["review_error", "merge_blocked", "aborted"] as const) {
    applyMergeOutcome(s, result, { sha: "aaa", summary: "x" });
  }
  assert.deepEqual(s.mergeConflicts, { sha: "aaa", count: 2 });
  applyMergeOutcome(s, "merge_conflict", { sha: "aaa", summary: "x" });
  assert.deepEqual(s.mergeConflicts, { sha: "aaa", count: 3 });
  // A different sha (the pin rebased cleanly onto a moved main) is a new attempt.
  applyMergeOutcome(s, "merge_conflict", { sha: "bbb", summary: "x" });
  assert.deepEqual(s.mergeConflicts, { sha: "bbb", count: 1 });
  // Merge or rejection ends the pin's life, and the streak with it.
  for (const result of ["changed", "rejected"] as const) {
    const n = freshRunnerState("feature");
    n.mergeConflicts = { sha: "aaa", count: 2 };
    applyMergeOutcome(n, result, { sha: "aaa", summary: "x" });
    assert.equal(n.mergeConflicts, undefined, `${result} clears the streak`);
  }
});

test("the conflict-discard note is cleared once the role queues or merges its next change", () => {
  for (const result of ["queued", "changed"] as const) {
    const s = freshRunnerState("feature");
    s.conflictDiscard = { sha: "aaa", summary: "old work", attempts: 3, at: 1 };
    applyRunOutcome(s, testConfig(), "feature", { result, summary: "new work", commit: "ccc" });
    assert.equal(s.conflictDiscard, undefined, `${result} delivers the note`);
  }
  // A run that produced nothing keeps it for the next prompt.
  const s = freshRunnerState("feature");
  s.conflictDiscard = { sha: "aaa", summary: "old work", attempts: 3, at: 1 };
  applyRunOutcome(s, testConfig(), "feature", { result: "error", summary: "pi died" });
  assert.deepEqual(s.conflictDiscard, { sha: "aaa", summary: "old work", attempts: 3, at: 1 });
});

test("a resolved merge pairs its result with the summary of the change it merged", () => {
  // BUGS.md 2026-09-23, the second window: the queued run held its summary back, so the
  // merge's result must arrive with THAT summary — never beside the prior run's.
  for (const result of ["changed", "rejected", "merge_conflict", "aborted"] as const) {
    const s = freshRunnerState("feature");
    applyRunOutcome(s, testConfig(), "feature", { result: "no_change", summary: "found nothing" });
    applyRunOutcome(s, testConfig(), "feature", {
      result: "queued",
      summary: "did it (high friction: 90 turns / 45m)",
      commit: PINNED,
    });
    applyMergeOutcome(s, result, { sha: PINNED, summary: "did it" });
    assert.equal(s.lastResult, result);
    assert.equal(
      s.lastSummary,
      "did it (high friction: 90 turns / 45m)",
      `the run's own summary — annotation included — pairs with ${result}`,
    );
    assert.equal(s.queuedSummary, undefined, "the stash is consumed by the merge");
  }

  // No stash for this sha — a crash between enqueue and the run's state save, or a merge
  // that resolved before its run's outcome was applied: the entry's own summary names the
  // change, so the prior run's summary still never pairs with the merge's result.
  const lost = freshRunnerState("feature");
  lost.lastResult = "no_change";
  lost.lastSummary = "found nothing";
  applyMergeOutcome(lost, "changed", { sha: PINNED, summary: "did it" });
  assert.equal(lost.lastSummary, "did it");
  const other = freshRunnerState("feature");
  other.queuedSummary = { sha: "c".repeat(40), summary: "some other change" };
  applyMergeOutcome(other, "changed", { sha: PINNED, summary: "did it" });
  assert.equal(other.lastSummary, "did it", "a stash naming another sha is not this change's");
  assert.equal(other.queuedSummary, undefined);
});

test("a completed run keeps the waiting change's stash; a held run never replaces it", () => {
  // No merge interlock: the role keeps running while its change waits, and leftover recovery
  // reads the stash to tell that change's pin from leftover work (BUGS.md 2026-11-15
  // recovery-spin). A completed run records its own pair and leaves the stash for the merge.
  const s = freshRunnerState("feature");
  s.queuedSummary = { sha: PINNED, summary: "did it" };
  applyRunOutcome(s, testConfig(), "feature", { result: "no_change", summary: "found nothing" });
  assert.equal(s.lastResult, "no_change");
  assert.equal(s.lastSummary, "found nothing");
  assert.deepEqual(s.queuedSummary, { sha: PINNED, summary: "did it" }, "the waiting change keeps its stash");

  // A held run's commit sits on the branch with no pin: it is not the change that is waiting.
  applyRunOutcome(s, testConfig(), "feature", {
    result: "queued",
    commit: "d".repeat(40),
    summary: "held work",
    heldOnBranch: true,
  });
  assert.deepEqual(s.queuedSummary, { sha: PINNED, summary: "did it" }, "a held commit does not replace the stash");

  applyMergeOutcome(s, "changed", { sha: PINNED, summary: "did it" });
  assert.equal(s.queuedSummary, undefined, "the merge outcome clears it");
});

test("applyRunOutcome: an aborted run resumes promptly — role via resumePending, director via re-queue", () => {
  const s = freshRunnerState("feature");
  s.phase = "review"; // interruption hit mid-review: the next launch must recover + re-review
  const before = Date.now();
  applyRunOutcome(s, testConfig(), "feature", { result: "aborted" });
  const after = Date.now();
  assert.equal(s.resumePending, true);
  assert.equal(s.phase, "review", "kept so recovery re-reviews instead of resuming the author session");
  assert.ok(s.nextRunAt >= before && s.nextRunAt <= after, "due immediately on restart");

  const d = freshRunnerState("director");
  applyRunOutcome(d, testConfig(), "director", { result: "aborted" });
  assert.equal(d.resumePending, undefined, "the director reruns its re-queued prompt fresh");
});

test("applyRunOutcome: a user-aborted run backs off like an unproductive one and sets no resume", () => {
  // A deliberate stop is not an interruption: the worktree was already reset to main, so there
  // is nothing to recover or re-review — idle backoff applies instead of prompt resume.
  const s = freshRunnerState("feature");
  s.phase = "review"; // set around the gate's run — must not linger after a user-abort either
  applyRunOutcome(s, testConfig(), "feature", { result: "user_aborted" });
  assert.equal(s.lastResult, "user_aborted");
  assert.equal(s.resumePending, undefined, "a deliberate stop leaves nothing to resume");
  assert.equal(s.phase, undefined);
  assert.equal(s.backoffSeconds, 30, "initial idle backoff, like an unproductive run");
  assert.ok(
    s.nextRunAt >= Date.now() - 1_000 && s.nextRunAt <= Date.now() + 31_000,
    "due after the backoff, not immediately",
  );

  // A second user-abort grows the backoff like any other unproductive run.
  const s2 = freshRunnerState("feature");
  s2.backoffSeconds = 30;
  applyRunOutcome(s2, testConfig(), "feature", { result: "user_aborted" });
  assert.equal(s2.backoffSeconds, 60); // 30 × factor 2
});

test("applyRunOutcome: cut-off runs resume the compacted session until the streak limit, then back off", () => {
  const cfg = testConfig();
  // Under the limit (3): each consecutive cut-off resumes promptly and grows the streak.
  for (let streak = 0; streak < 3; streak++) {
    const s = freshRunnerState("feature");
    s.cutOffStreak = streak;
    applyRunOutcome(s, cfg, "feature", { result: "no_change", cutOff: true });
    assert.equal(s.resumePending, true, `cut-off ${streak + 1} resumes`);
    assert.equal(s.cutOffStreak, streak + 1);
    assert.equal(s.backoffSeconds, 0, "a cut-off is not idleness");
    assert.ok(s.nextRunAt <= Date.now() + 21_000);
  }
  // Past the limit: give up on the task — normal backoff, no resume. The streak keeps counting
  // (only a non-cut-off run clears it): the next fresh run's prompt names how many attempts
  // the window has eaten (buildCutOffNote), and the next cut-off also backs off.
  const s = freshRunnerState("feature");
  s.cutOffStreak = 3;
  applyRunOutcome(s, cfg, "feature", { result: "no_change", cutOff: true });
  assert.equal(s.resumePending, undefined);
  assert.equal(s.backoffSeconds, 30); // initial backoff
  assert.equal(s.cutOffStreak, 4);
});

test("applyRunOutcome: quiet kills resume the starved session until the streak limit, then back off", () => {
  const cfg = testConfig();
  // Under the limit (3): each consecutive kill resumes promptly and grows the streak.
  for (let streak = 0; streak < 3; streak++) {
    const s = freshRunnerState("feature");
    s.quietKillStreak = streak;
    applyRunOutcome(s, cfg, "feature", { result: "quiet_killed" });
    assert.equal(s.resumePending, true, `quiet kill ${streak + 1} resumes`);
    assert.equal(s.resumeCause, "hung-tool");
    assert.equal(s.quietKillStreak, streak + 1);
    assert.equal(s.backoffSeconds, 0, "a quiet kill is not idleness");
    assert.ok(s.nextRunAt <= Date.now() + 1_000, "resumes promptly");
  }
  // Past the limit: abandon the starved session and take a fresh run on the idle ladder
  // (BUGS.md 2026-09-18). Before the fix the branch resumed forever with no backoff.
  const s = freshRunnerState("feature");
  s.quietKillStreak = 3;
  applyRunOutcome(s, cfg, "feature", { result: "quiet_killed" });
  assert.equal(s.resumePending, false, "no resume — the next run starts fresh");
  assert.equal(s.resumeCause, undefined);
  assert.equal(s.backoffSeconds, 30); // idle initial
  assert.equal(s.quietKillStreak, 4, "the streak keeps counting for the warning note");
});

test("applyRunOutcome: a stalled-tool quiet kill resumes with the stalled-tool cause preserved", () => {
  const s = freshRunnerState("feature");
  applyRunOutcome(s, testConfig(), "feature", { result: "quiet_killed", resumeCause: "stalled-tool" });
  assert.equal(s.resumePending, true, "the intact session resumes");
  assert.equal(s.resumeCause, "stalled-tool", "the named cause wins over the hung-tool default");
  assert.equal(s.quietKillStreak, 1, "a repeatedly-re-hanging call is bounded by the same streak");
  assert.ok(s.nextRunAt <= Date.now() + 1_000, "resumes promptly");
});

test("applyRunOutcome: a quiet-killed director never resumes and never backs off, at any streak", () => {
  const cfg = testConfig();
  // The director skips both role arms of the quiet-kill branch: its prompt was re-queued
  // fresh (there is no session to resume), and — unlike a role past the limit — the abandoned
  // session must not put the director on the idle ladder either: the team's steering role
  // re-runs promptly at every streak, while the streak itself keeps counting for the warning.
  for (const streak of [0, QUIET_KILL_RESUME_LIMIT]) {
    const s = freshRunnerState(DIRECTOR_ROLE);
    s.quietKillStreak = streak;
    applyRunOutcome(s, cfg, DIRECTOR_ROLE, { result: "quiet_killed" });
    assert.equal(s.resumePending, undefined, `streak ${streak}: no resume is armed`);
    assert.equal(s.resumeCause, undefined, `streak ${streak}: no resume cause is named`);
    assert.equal(s.backoffSeconds, 0, `streak ${streak}: the director takes no idle backoff`);
    assert.ok(s.nextRunAt <= Date.now() + 1_000, `streak ${streak}: re-runs promptly`);
    assert.equal(s.quietKillStreak, streak + 1, "the streak keeps counting for the warning note");
  }
});

test("applyRunOutcome: any non-quiet-kill outcome resets the quiet-kill streak", () => {
  const cfg = testConfig();
  const s = freshRunnerState("feature");
  s.quietKillStreak = 2;
  applyRunOutcome(s, cfg, "feature", { result: "no_change" });
  assert.equal(s.quietKillStreak, 0);
  // The error streak and the quiet-kill streak stay independent: an error resets one
  // without arming the other.
  applyRunOutcome(s, cfg, "feature", { result: "error" });
  assert.equal(s.quietKillStreak, 0);
  assert.equal(s.consecutiveErrors, 1);
});

test("applyRunOutcome: a reverted run grows the reverted streak; any other outcome resets it", () => {
  const cfg = testConfig();
  const s = freshRunnerState("feature");
  applyRunOutcome(s, cfg, "feature", { result: "no_change", selfCheckReverted: true });
  assert.equal(s.revertedStreak, 1);
  applyRunOutcome(s, cfg, "feature", { result: "no_change", selfCheckReverted: true });
  assert.equal(s.revertedStreak, 2);
  // A plain no_change (no flag) does not count: only the discarded-work subset does.
  const p = freshRunnerState("feature");
  p.revertedStreak = 2;
  applyRunOutcome(p, cfg, "feature", { result: "no_change" });
  assert.equal(p.revertedStreak, 0);
  for (const result of ["changed", "queued", "error", "skipped"] as const) {
    const r = freshRunnerState("feature");
    r.revertedStreak = 2;
    applyRunOutcome(r, cfg, "feature", { result });
    assert.equal(r.revertedStreak, 0, `${result} resets the reverted streak`);
  }
  const c = freshRunnerState("feature");
  c.revertedStreak = 2;
  applyRunOutcome(c, cfg, "feature", { result: "no_change", cutOff: true });
  assert.equal(c.revertedStreak, 0, "a cut-off-only no_change resets it");
});

test("applyRunOutcome: a high-friction run grows the friction streak; any outcome without the flag resets it", () => {
  const cfg = testConfig();
  // The flag is true-only whatever the run's result (frictionSnapshot sets it past both
  // thrash thresholds), so a friction run that ends `changed` grows the streak — unlike
  // noChangeStreak, which only a `no_change` result grows.
  const s = freshRunnerState("feature");
  applyRunOutcome(s, cfg, "feature", { result: "changed", highFriction: true });
  assert.equal(s.frictionStreak, 1);
  applyRunOutcome(s, cfg, "feature", { result: "changed", highFriction: true });
  assert.equal(s.frictionStreak, 2);
  // An outcome without the flag resets it to 0 — a streak that only `no_change` grew, or
  // that a friction run reset, fails this pin.
  const p = freshRunnerState("feature");
  p.frictionStreak = 2;
  applyRunOutcome(p, cfg, "feature", { result: "no_change" });
  assert.equal(p.frictionStreak, 0);
  for (const result of ["changed", "queued", "error", "skipped"] as const) {
    const r = freshRunnerState("feature");
    r.frictionStreak = 2;
    applyRunOutcome(r, cfg, "feature", { result });
    assert.equal(r.frictionStreak, 0, `${result} without the flag resets the friction streak`);
  }
  // The flag rides alongside the other outcome flags: a friction run that also cut off
  // still grows it (the cut-off arm and this one read different fields).
  const c = freshRunnerState("feature");
  applyRunOutcome(c, cfg, "feature", { result: "no_change", cutOff: true, highFriction: true });
  assert.equal(c.frictionStreak, 1);
  assert.equal(c.cutOffStreak, 1);
});

test("applyRunOutcome: a no_change run grows the no-change streak; any other result resets it", () => {
  const cfg = testConfig();
  // A no_change run increments the streak, from absent or from a prior count.
  const s = freshRunnerState("feature");
  applyRunOutcome(s, cfg, "feature", { result: "no_change" });
  assert.equal(s.noChangeStreak, 1);
  applyRunOutcome(s, cfg, "feature", { result: "no_change" });
  assert.equal(s.noChangeStreak, 2, "consecutive no_change runs grow the streak");
  // Every completed result other than no_change resets it, so a role that merges between
  // no-ops never shows a stale streak.
  for (const result of ["changed", "queued", "error", "aborted", "quiet_killed", "user_aborted", "skipped", "refused"] as const) {
    const r = freshRunnerState("feature");
    r.noChangeStreak = 3;
    applyRunOutcome(r, cfg, "feature", { result });
    assert.equal(r.noChangeStreak, 0, `${result} resets the no-change streak`);
  }
});

test("applyRunOutcome: other unproductive outcomes grow the idle backoff and clear the cut-off streak", () => {
  const cfg = testConfig();
  const s = freshRunnerState("feature");
  s.backoffSeconds = 30;
  s.cutOffStreak = 2; // a prior cut-off — this run finished normally, so it resets
  applyRunOutcome(s, cfg, "feature", { result: "merge_conflict" });
  assert.equal(s.lastResult, "merge_conflict");
  assert.equal(s.backoffSeconds, 60); // 30 × factor 2
  assert.ok(
    s.nextRunAt >= Date.now() - 1_000 && s.nextRunAt <= Date.now() + 61_000,
    "due after the grown backoff",
  );
  assert.equal(s.cutOffStreak, 0);

  // A summary-less completed outcome CLEARS the previous lastSummary: the pair must describe
  // ONE run, so a no_change run never renders beside another run's work description
  // (BUGS.md 2026-09-30: both dashboards read "No change — <prior run's summary>" beside
  // work that had already merged; the retention the old code kept is gone).
  const s2 = freshRunnerState("feature");
  s2.lastResult = "changed";
  s2.lastSummary = "previous";
  applyRunOutcome(s2, cfg, "feature", { result: "no_change" });
  assert.equal(s2.lastResult, "no_change");
  assert.equal(s2.lastSummary, undefined, "the stale pair is wiped, not retained");
});

test("applyRunOutcome: an observer's no_change schedules at its interval without climbing the idle ladder", () => {
  // plans/observer-roles.md 1/2: qa's no_change means "checked, all well", so it must not be
  // punished with a doubling sleep. The interval is the only cadence knob left for it.
  const cfg = testConfig(); // minRunIntervalSeconds: 20
  for (const role of OBSERVER_ROLES) {
    const s = freshRunnerState(role);
    s.backoffSeconds = 300; // a grown backoff from an earlier episode — must reset, not build on it
    const before = Date.now();
    applyRunOutcome(s, cfg, role, { result: "no_change" });
    assert.equal(s.backoffSeconds, 0, `${role}: a passing check leaves no backoff`);
    assert.ok(
      s.nextRunAt >= before + 20_000 && s.nextRunAt <= Date.now() + 20_000,
      `${role}: scheduled at minRunIntervalSeconds, not the idle ladder`,
    );
  }
  // A non-observer's no_change still climbs the idle ladder, byte-identical to before.
  const s = freshRunnerState("organize");
  s.backoffSeconds = 30;
  applyRunOutcome(s, cfg, "organize", { result: "no_change" });
  assert.equal(s.backoffSeconds, 60);
});

test("applyRunOutcome: an observer still climbs the error ladder and idles on a user-abort", () => {
  // The idle branch is the only one the observer predicate reaches: a broken toolchain and a
  // deliberate operator stop keep the ordinary backoff (invariant 1 of plans/observer-roles.md).
  const cfg = testConfig();
  for (const role of OBSERVER_ROLES) {
    const err = freshRunnerState(role);
    applyRunOutcome(err, cfg, role, { result: "error", summary: "git is broken" });
    assert.equal(err.backoffSeconds, 30, `${role}: a broken toolchain still parks it`);
    assert.ok(err.nextRunAt <= Date.now() + 31_000, `${role}: retries on the short error ladder`);

    const aborted = freshRunnerState(role);
    applyRunOutcome(aborted, cfg, role, { result: "user_aborted" });
    assert.equal(aborted.backoffSeconds, 30, `${role}: a deliberate stop still backs off`);
  }
});

// --- Error ladder: a failed run retries in minutes, never the idle ladder's cap
// (BUGS.md 2026-09-15: one broken `git` parked the whole team for hours) ---

test("applyRunOutcome: consecutive error runs climb a short ladder capped in minutes", () => {
  const cfg = testConfig();
  const s = freshRunnerState("bugfix");
  const seen: number[] = [];
  for (let i = 0; i < 10; i++) {
    applyRunOutcome(s, cfg, "bugfix", { result: "error", summary: "git is broken" });
    seen.push(s.backoffSeconds);
  }
  // 30 → 60 → 120 → 240 → 480, then pinned at the error cap — free failures must never
  // reach the idle ladder's 10-hour sleep.
  assert.deepEqual(seen, [30, 60, 120, 240, 480, 600, 600, 600, 600, 600]);
  assert.ok(s.backoffSeconds <= 600, "a minute-order cap, not the idle ladder's 10 h");
  assert.ok(
    s.nextRunAt >= Date.now() - 1_000 && s.nextRunAt <= Date.now() + 601_000,
    "the next retry is due within the error cap",
  );
  assert.equal(s.lastResult, "error");
  assert.equal(s.lastSummary, "git is broken", "the failure is observable in state");
});

test("applyRunOutcome: the error streak counts consecutive failures and resets on any other result", () => {
  const cfg = testConfig();
  const s = freshRunnerState("clean");
  applyRunOutcome(s, cfg, "clean", { result: "no_change" });
  assert.equal(s.consecutiveErrors, 0, "a healthy run leaves the streak at zero");
  applyRunOutcome(s, cfg, "clean", { result: "error", summary: "git is broken" });
  applyRunOutcome(s, cfg, "clean", { result: "error", summary: "git is broken" });
  assert.equal(s.consecutiveErrors, 2, "two consecutive failures");
  applyRunOutcome(s, cfg, "clean", { result: "no_change" });
  assert.equal(s.consecutiveErrors, 0, "one healthy run breaks the episode");
  applyRunOutcome(s, cfg, "clean", { result: "error" });
  assert.equal(s.consecutiveErrors, 1, "the next episode re-arms from scratch");
});

test("applyRunOutcome: a recovery merge failure feeds the error streak on a healthy run", () => {
  // BUGS.md 2026-09-21: a dead reviewer backend leaves every leftover pin failing to merge
  // while the run's own authoring run succeeds (`no_change`/`queued`). The streak must count
  // that merge failure, or it resets every run and the alarm never fires.
  const cfg = testConfig();
  const s = freshRunnerState("clean");
  applyRunOutcome(s, cfg, "clean", {
    result: "no_change",
    recoveryFailure: "review failed: no parseable VERDICT",
  });
  assert.equal(s.consecutiveErrors, 1, "the merge failure arms the streak");
  applyRunOutcome(s, cfg, "clean", {
    result: "queued",
    recoveryFailure: "review failed: no parseable VERDICT",
  });
  assert.equal(s.consecutiveErrors, 2, "a queued run that also failed recovery keeps counting");
  // A run with no recovery failure at all is healthy and breaks the episode.
  applyRunOutcome(s, cfg, "clean", { result: "no_change" });
  assert.equal(s.consecutiveErrors, 0, "a healthy run with no merge failure resets the streak");
});

test("applyRunOutcome: no_change laddering is unchanged by the error ladder", () => {
  const cfg = testConfig();
  const s = freshRunnerState("feature");
  applyRunOutcome(s, cfg, "feature", { result: "no_change" });
  assert.equal(s.backoffSeconds, 30, "the first no-change run takes the idle initial");
  applyRunOutcome(s, cfg, "feature", { result: "no_change" });
  assert.equal(s.backoffSeconds, 60, "the second doubles it, as before the fix");
  // The idle cap is still reachable for the case it was written for: an idle role can
  // reach its full 3600 s ceiling, an error role cannot.
  for (let i = 0; i < 20; i++) applyRunOutcome(s, cfg, "feature", { result: "no_change" });
  assert.equal(s.backoffSeconds, 3600);
});

test("applyRunOutcome: an error after idle backoff caps at the error ceiling, and productive runs zero it", () => {
  const cfg = testConfig();
  // A role deep in idle backoff that then fails its run retries within the error cap,
  // not the idle cap — the ladders share backoffSeconds and each caps the step it takes.
  const s = freshRunnerState("feature");
  s.backoffSeconds = 3600;
  applyRunOutcome(s, cfg, "feature", { result: "error" });
  assert.equal(s.backoffSeconds, 600); // min(3600 × 2, error cap 600)
  // A no-change run after the error streak resumes the idle ladder from the current
  // value: backoff never shrinks below what the streak earned.
  applyRunOutcome(s, cfg, "feature", { result: "no_change" });
  assert.equal(s.backoffSeconds, 1200); // min(600 × 2, idle cap 3600)

  // A productive run zeroes the backoff regardless of which ladder fed it.
  for (const result of ["changed", "rejected"] as const) {
    const z = freshRunnerState("feature");
    z.backoffSeconds = 600;
    applyRunOutcome(z, cfg, "feature", { result });
    assert.equal(z.backoffSeconds, 0, `${result} zeroes the backoff`);
  }
});

test("onErrorStreak: the failing tell fires at either threshold and at neither below them", () => {
  const base = { lastResult: "no_change" as const, consecutiveErrors: 0, quietKillStreak: 0 };
  assert.equal(onErrorStreak(base), false, "a healthy role is not failing");
  assert.equal(
    onErrorStreak({ ...base, consecutiveErrors: ERROR_STREAK_WARN }),
    true,
    "an error streak at the warn bar fires",
  );
  assert.equal(
    onErrorStreak({ ...base, consecutiveErrors: ERROR_STREAK_WARN - 1 }),
    false,
    "an error streak one below the warn bar does not",
  );
  assert.equal(
    onErrorStreak({ ...base, lastResult: "quiet_killed", quietKillStreak: QUIET_KILL_RESUME_LIMIT }),
    true,
    "a quiet-kill streak at the give-up threshold fires",
  );
  assert.equal(
    onErrorStreak({ ...base, lastResult: "quiet_killed", quietKillStreak: QUIET_KILL_RESUME_LIMIT - 1 }),
    false,
    "a quiet-kill streak one below the threshold does not",
  );
  assert.equal(
    onErrorStreak({ ...base, lastResult: "error", quietKillStreak: QUIET_KILL_RESUME_LIMIT }),
    false,
    "a quiet-kill streak without a quiet_killed last result does not fire",
  );
});
