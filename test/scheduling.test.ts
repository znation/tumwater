import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { DEFER_MAX_MS, deferRun, deferRunReason, fairOrder, isEligible, workMerged } from "../src/scheduling/scheduling.js";
import { deliverablePromptStamps } from "../src/inbox/inbox.js";
import { configForRole, scheduleConfigForRole } from "../src/config/config-views.js";
import { applyRunOutcome } from "../src/run/run-apply.js";
import { OBSERVER_ROLES, ROLES } from "../src/roles/roles.js";
import type { RoleRunner } from "../src/runner/runner.js";
import { defaultConfig } from "../src/config/config.js";
import { freshRunnerState } from "../src/runner/runner-state.js";
import { clearBackoff } from "../src/scheduling/backoff.js";
import { makeRoleRunner } from "./fixtures/runner-fixtures.js";
import { makeRepo, tmpdir } from "./fixtures/repo-fixtures.js";
import { ensureParentDir, writeTextAtomic } from "../src/files/files.js";
import { roleInboxDir } from "../src/paths.js";
import { queueFileName } from "../src/files/file-queue.js";

/** Unit tests for the pure run-scheduling policy in src/scheduling/scheduling.ts — eligibility,
 * fair
 * order, and work-merged/deferral. Moved out of
 * orchestrator.e2e.test.ts, which now covers only the orchestrator runtime, so the policy module
 * has the module-named test file the rest of src/ follows and its pure tests run in their own
 * parallel process. */
function runner(role: string): RoleRunner {
  return makeRoleRunner(makeRepo(), role);
}

test("a fresh role is eligible at startup", () => {
  const r = runner("clean");
  assert.equal(isEligible(r, Date.now(), "abc", 0).run, true);
});

test("eligibility follows the base role, and an extra instance stays off until part 5/7", () => {
  // Pinned to one feature instance: at the shipped default the base role runs extra instances,
  // so this test states the single-runner config it is about.
  const one = defaultConfig();
  one.roles.feature = { ...(one.roles.feature ?? { enabled: true }), instances: 1 };
  assert.equal(
    isEligible(makeRoleRunner(makeRepo(), "feature-2", one), Date.now(), "abc", 0).run,
    false,
    "instances: 1 means feature-2 is not admitted",
  );
  assert.equal(
    isEligible(runner("feature-2"), Date.now(), "abc", 0).run,
    true,
    "the default instance count admits feature-2",
  );
  const disabled = defaultConfig();
  disabled.roles.feature = { ...(disabled.roles.feature ?? { enabled: true }), enabled: false };
  assert.equal(
    isEligible(makeRoleRunner(makeRepo(), "feature", disabled), Date.now(), "abc", 0).run,
    false,
    "a disabled base role disables its bare id",
  );
});

test("a running or recently-finished role is not eligible", () => {
  const r = runner("clean");
  r.state.running = true;
  assert.equal(isEligible(r, Date.now(), "abc", 0).run, false);
  r.state.running = false;
  r.state.lastRunEndedAt = Date.now();
  r.state.nextRunAt = 0;
  assert.equal(isEligible(r, Date.now(), "abc", 0).run, false);
});

test("a sleeping role wakes when main moves, respecting the min gap", () => {
  const r = runner("clean");
  const now = Date.now();
  const gap = r.config.minRunIntervalSeconds * 1000;
  r.state.runs = 1;
  r.state.lastRunEndedAt = now - gap - 1000;
  r.state.nextRunAt = now + 60_000;
  r.state.lastMainHead = "old";
  assert.equal(isEligible(r, now, "old", 0).run, false);
  const woken = isEligible(r, now, "new", 0);
  assert.equal(woken.run, true);
  assert.equal(woken.reason, "main moved");
  // But not if it just finished a run.
  r.state.lastRunEndedAt = now - 1000;
  assert.equal(isEligible(r, now, "new", 0).run, false);
});

test("yield scaling stretches a quiet search role's gap — including the main-moved wake", () => {
  // Yield-scaled clocks (PLANS.md): sixteen consecutive counted empties earn ×4, so a
  // role with a 20 s clock must not run — on schedule or on a main move — until 80 s
  // have passed since its last run, even though nextRunAt is long past.
  const r = runner("clean");
  const now = Date.now();
  const gap = configForRole(r.config, "clean").minRunIntervalSeconds * 1000; // 20 s
  r.state.runs = 1;
  r.state.lastRunEndedAt = now - 3 * gap; // past the plain gap, inside the stretched one
  r.state.nextRunAt = now + 60_000; // the main-moved branch is only reached past nextRunAt
  r.state.lastMainHead = "old";
  r.state.recentOutcomes = "n".repeat(16);
  assert.equal(isEligible(r, now, "abc", 0).run, false, "held inside the stretched gap");
  assert.equal(isEligible(r, now, "abc", 0).skip, "yield-gap", "a due runner held in the stretched gap records the yield-gap skip");
  assert.equal(isEligible(r, now, "new", 0).run, false, "a main move does not cut the stretch");
  // Past the stretched gap the wake fires again.
  r.state.lastRunEndedAt = now - (4 * gap + 1);
  const due = isEligible(r, now, "new", 0);
  assert.equal(due.run, true);
  assert.equal(due.reason, "main moved");
});

test("yield scaling: a wake and a queued prompt bypass the stretch; observers scale too", () => {
  const r = runner("clean");
  const now = Date.now();
  r.state.runs = 1;
  r.state.lastRunEndedAt = now - 1000; // deep inside any stretched gap
  r.state.nextRunAt = now + 60_000;
  r.state.recentOutcomes = "n".repeat(20); // ×8
  assert.equal(isEligible(r, now, "abc", 0).run, false);
  // A queued per-role prompt never reaches the gap check at all.
  assert.equal(isEligible(r, now, "abc", 1).run, true, "inbox bypasses the stretch");
  // An operator wake is an explicit demand: it overrides the gap exactly as it overrides
  // the plain one (the gap exemption alone does not make the role due — the wake test
  // above pairs it with a past nextRunAt, and so does this one).
  r.state.wokenAt = now;
  r.state.nextRunAt = now - 1000;
  assert.equal(isEligible(r, now, "abc", 0).run, true);
  r.state.wokenAt = undefined;
  // The observers are scalable: qa's two-hour clock stretches to sixteen hours at ×8.
  const q = runner("qa");
  q.state.runs = 1;
  q.state.lastRunEndedAt = now - 2 * 3600_000; // past qa's plain clock
  q.state.nextRunAt = now + 3600_000;
  q.state.recentOutcomes = "n".repeat(20);
  assert.equal(isEligible(q, now, "abc", 0).run, false, "qa's stretched clock holds");
});


test("yield scaling never applies to feature, plan, or the director", () => {
  const now = Date.now();
  for (const role of ["feature", "plan"]) {
    const r = runner(role);
    const gap = configForRole(r.config, role).minRunIntervalSeconds * 1000;
    r.state.runs = 1;
    r.state.lastRunEndedAt = now - gap - 1000; // past the PLAIN gap
    r.state.nextRunAt = now - 1000;
    r.state.recentOutcomes = "n".repeat(20); // would be ×8 if the role scaled
    assert.equal(isEligible(r, now, "abc", 0).run, true, `${role} keeps its plain gap`);
  }
});

test("an operator wake newer than the last run overrides the min gap", () => {
  // qa's default clock is two hours: a role that ran five minutes ago is inside its own
  // gap window even with backoffSeconds 0 — exactly the state `tumwater wake --role qa`
  // (and a queued per-role prompt's auto-wake) must be able to pull out of.
  const r = runner("qa");
  const now = Date.now();
  r.state.runs = 1;
  r.state.lastRunEndedAt = now - 5 * 60 * 1000;
  r.state.nextRunAt = now + 2 * 3600 * 1000;
  r.state.backoffSeconds = 0;
  r.state.lastMainHead = "abc";
  assert.equal(isEligible(r, now, "abc", 0).run, false, "asleep inside its own gap");
  // What requestWake and runner.wake() both do:
  Object.assign(r.state, clearBackoff(r.state, now));
  const woken = isEligible(r, now, "abc", 0);
  assert.equal(woken.run, true, "the wake brings the runner in within one poll");
  assert.equal(woken.reason, "scheduled");
});

test("a wake older than the last run restores the ordinary min gap", () => {
  // Self-clearing: the run the wake caused re-stamps lastRunEndedAt past wokenAt, so a
  // stale wake must not keep exempting every later gap window.
  const r = runner("qa");
  const now = Date.now();
  r.state.runs = 2;
  r.state.wokenAt = now - 10 * 60 * 1000;
  r.state.lastRunEndedAt = now - 5 * 60 * 1000;
  r.state.nextRunAt = now + 2 * 3600 * 1000;
  r.state.backoffSeconds = 0;
  r.state.lastMainHead = "abc";
  assert.equal(isEligible(r, now, "abc", 0).run, false);
});

test("a queued per-role prompt is due by itself, past every schedule gate", () => {
  // The durable form of wake due-ness: the queue file, not the wake marker, carries the
  // demand. A wake consumed while a run is in flight is clobbered by that run's end-save
  // (wokenAt and nextRunAt both overwritten), but the prompt it enqueued survives — so a
  // role inside a fresh min-gap, hours from its clock, even backing off, must run the
  // queued request on the first poll after its current run ends.
  const r = runner("qa");
  const now = Date.now();
  r.state.runs = 1;
  r.state.lastRunEndedAt = now - 5 * 60 * 1000;
  r.state.nextRunAt = now + 2 * 3600 * 1000;
  r.state.lastMainHead = "abc";
  assert.equal(isEligible(r, now, "abc", 0).run, false, "asleep inside its own gap");
  const due = isEligible(r, now, "abc", 1);
  assert.equal(due.run, true, "the queued prompt pulls the runner in");
  assert.equal(due.reason, "inbox");
  // A raised backoff ladder does not hold a user request either — the director's inbox
  // never waited for one.
  r.state.backoffSeconds = 900;
  assert.equal(isEligible(r, now, "abc", 1).run, true, "backoff does not gate a queued prompt");
});

test("a queued per-role prompt does not preempt a pending resume's deliberate wait", () => {
  // A resuming run assembles buildResumePrompt and never dequeues the per-role queue, so
  // letting the inbox check fire here would only resume sooner than its cut-off wait while
  // still not running the prompt. It stays queued for the fresh run the resume's end makes
  // due immediately.
  const r = runner("qa");
  const now = Date.now();
  r.state.resumePending = true;
  r.state.nextRunAt = now + 2 * 3600 * 1000;
  assert.equal(isEligible(r, now, "abc", 1).run, false);
  assert.equal(isEligible(r, now, "abc", 1).reason, undefined);
});

test("isEligible gates on the role's own interval, not the global knob", () => {
  const now = Date.now();

  // Large per-role override over a small global: the role stays ineligible inside its own
  // (long) window even though nextRunAt has passed AND main moved. If isEligible read
  // config.minRunIntervalSeconds directly (20s), it would have woken here — sinceLast is
  // 21s, past the global gap.
  const slow = defaultConfig();
  slow.minRunIntervalSeconds = 20;
  slow.roles.steward!.minRunIntervalSeconds = 3600;
  const r1 = makeRoleRunner(makeRepo(), "steward", slow);
  r1.state.runs = 1;
  r1.state.lastRunEndedAt = now - 21_000; // past the global gap, deep inside the role's own
  r1.state.nextRunAt = now - 1000; // its schedule has passed too
  r1.state.lastMainHead = "old";
  assert.equal(
    isEligible(r1, now, "new", 0).run,
    false,
    "the per-role gap must gate main-moved wakes",
  );

  // The inverse: a small override over a large global wakes at the shorter value. If
  // isEligible read config.minRunIntervalSeconds directly (3600s), it would still be
  // asleep here — sinceLast is only 21s.
  const fast = defaultConfig();
  fast.minRunIntervalSeconds = 3600;
  fast.roles.qa!.minRunIntervalSeconds = 20;
  const r2 = makeRoleRunner(makeRepo(), "qa", fast);
  r2.state.runs = 1;
  r2.state.lastRunEndedAt = now - 21_000; // past the role's own gap, deep inside the global
  r2.state.nextRunAt = now + 60_000; // schedule NOT passed — only a main-moved wake can run it
  r2.state.lastMainHead = "old";
  const woken = isEligible(r2, now, "new", 0);
  assert.equal(woken.run, true, "the shorter per-role gap must allow the wake");
  assert.equal(woken.reason, "main moved");
});

test("plan schedules on a zero gap while PLANS.md has planning room, idle backoff otherwise", () => {
  const cfg = defaultConfig(); // global 20 s, plan's per-role 3600 s, idleBackoff.initialSeconds 120
  assert.equal(
    scheduleConfigForRole(cfg, "plan", true).minRunIntervalSeconds,
    0,
    "an open plan backlog schedules plan on a zero gap",
  );
  assert.equal(
    scheduleConfigForRole(cfg, "plan", false).minRunIntervalSeconds,
    configForRole(cfg, "plan").minRunIntervalSeconds,
    "a full plan backlog leaves plan on its per-role clock",
  );
  assert.equal(
    scheduleConfigForRole(cfg, "feature", true).minRunIntervalSeconds,
    configForRole(cfg, "feature").minRunIntervalSeconds,
    "the open flag leaves a non-plan role's interval unchanged",
  );

  const t0 = Date.now();
  const r = makeRoleRunner(makeRepo(), "plan", cfg);
  r.state.runs = 1;
  r.state.lastMainHead = ""; // no main-moved wake to confuse the case

  // A productive plan run under planBacklogOpen schedules nextRunAt at now.
  applyRunOutcome(r.state, scheduleConfigForRole(cfg, "plan", true), "plan", {
    result: "changed",
  });
  assert.ok(r.state.nextRunAt - Date.now() < 1000, "plan schedules at now under the zero gap");
  const afterChanged = Date.now();
  const due = isEligible(r, afterChanged + 1, "", 0, { planBacklogOpen: true });
  assert.equal(due.run, true, "a just-productive plan is admitted immediately");
  assert.equal(due.reason, "scheduled");

  // A no_change run drops to the idle backoff ladder rather than the zero gap.
  applyRunOutcome(r.state, scheduleConfigForRole(cfg, "plan", true), "plan", {
    result: "no_change",
  });
  assert.ok(
    r.state.nextRunAt - Date.now() >= cfg.idleBackoff.initialSeconds * 1000 - 1000,
    "a no_change plan run schedules the idle backoff out",
  );
  assert.equal(
    isEligible(r, t0 + 2, r.state.lastMainHead, 0, { planBacklogOpen: true }).run,
    false,
    "with lastMainHead unchanged the burst has ended",
  );

  // Closed case: without planBacklogOpen a just-productive plan holds on its 3600 s clock.
  applyRunOutcome(r.state, scheduleConfigForRole(cfg, "plan", false), "plan", {
    result: "changed",
  });
  assert.ok(
    r.state.nextRunAt - Date.now() > 3_000_000,
    "plan schedules an hour out when the backlog is full",
  );
  assert.equal(isEligible(r, t0 + 21_000, "", 0).run, false, "without the flag, plan waits out its 3600 s clock");
});

test("an interrupted run resumes promptly on restart despite the min gap", () => {
  const r = runner("clean");
  const now = Date.now();
  // Aborted (or crashed) moments ago — far inside the role's min gap, which would otherwise
  // hold its half-finished work for a full interval (e.g. the steward's ~6 h).
  r.state.runs = 5;
  r.state.lastRunEndedAt = now - 1000;
  r.state.nextRunAt = now - 1000; // aborted runs schedule at "now"
  r.state.resumePending = true;
  const eligible = isEligible(r, now, "abc", 0);
  assert.equal(eligible.run, true, "the min gap must not hold an interrupted run");
  assert.equal(eligible.reason, "resume");
});

test("a cut-off resume still waits out its interval even with the min-gap bypass", () => {
  const r = runner("clean");
  const now = Date.now();
  r.state.runs = 5;
  r.state.lastRunEndedAt = now - 1000; // inside the min gap
  r.state.nextRunAt = now + 60_000; // cut-off runs schedule one interval out
  r.state.resumePending = true;
  assert.equal(isEligible(r, now, "abc", 0).run, false);
});

test("the director only runs when the inbox has work", () => {
  const r = runner("director");
  assert.equal(isEligible(r, Date.now(), "abc", 0).run, false);
  const eligible = isEligible(r, Date.now(), "abc", 2);
  assert.equal(eligible.run, true);
  assert.equal(eligible.reason, "inbox");
});

test("a promptless director is never due on a clock: no startup, no scheduled, no main-moved wake", () => {
  // plans/director-counts.md part 5/6: RoleRunner.scheduled is false for the director, so the
  // chain's clock gates decline — the promptless director runs only on a queued prompt or a
  // kept merge pin (its state never carries a resumePending).
  const r = runner("director");
  const now = Date.now();
  // Never run (runs 0, nextRunAt 0): the startup arm would fire for any clock role.
  assert.equal(isEligible(r, now, "abc", 0).run, false);
  // A later poll past an elapsed clock: the scheduled arm would fire.
  r.state.runs = 3;
  r.state.nextRunAt = now - 1;
  assert.equal(isEligible(r, now, "abc", 0).run, false);
  // Once mode's clock override admits a productive role at backoffSeconds 0; not the director.
  assert.equal(isEligible(r, now, "abc", 0, { once: true }).run, false);
  // A main move wakes every clock role; the director's lastMainHead differs.
  r.state.lastMainHead = "abc";
  assert.equal(isEligible(r, now, "def", 0).run, false);
});

test("a director holding a kept merge pin is due on the min-run clock, never before it", () => {
  const r = runner("director");
  const now = Date.now();
  r.state.nextRunAt = now + 5000;
  assert.deepEqual(isEligible(r, now, "abc", 0, { leftoverPending: true }), { run: false });
  assert.deepEqual(isEligible(r, now + 5000, "abc", 0, { leftoverPending: true }), { run: true, reason: "leftover" });
  assert.deepEqual(isEligible(r, now + 9000, "abc", 0, { leftoverPending: true }), { run: true, reason: "leftover" });
  r.state.nextRunAt = 0;
  assert.deepEqual(isEligible(r, now, "abc", 0, { leftoverPending: false }), { run: false });
  // A queued prompt never waits the clock, whatever the pin says.
  r.state.nextRunAt = now + 5000;
  assert.deepEqual(isEligible(r, now, "abc", 1, { leftoverPending: true }), { run: true, reason: "inbox" });
  assert.deepEqual(isEligible(r, now, "abc", 1, { leftoverPending: false }), { run: true, reason: "inbox" });
});

test("a director whose own change still drains holds its inbox until the merge settles", () => {
  // 2026-11-22: while the director's queued change waited for the merge slot, every inbox wake
  // admitted a promptless recovery run that could only end `skipped` — ~180 no-op runs an hour.
  const r = runner("director");
  const now = Date.now();
  assert.deepEqual(isEligible(r, now, "abc", 1, { ownPinDraining: true }), { run: false });
  // A self-requeued inbox whose min clock has turned is held too: the pin, not the clock, decides.
  r.state.nextRunAt = now - 1;
  assert.deepEqual(isEligible(r, now, "abc", 1, { ownPinDraining: true, inboxSelfRequeued: true }), { run: false });
  // Once the merge settles (the stash clears), the same inbox runs.
  assert.deepEqual(isEligible(r, now, "abc", 1, { ownPinDraining: false }), { run: true, reason: "inbox" });
  // The hold is an input, not a role check: skip.ts computes ownPinDraining for the director
  // only, but the arm holds whichever role carries it.
  assert.deepEqual(isEligible(runner("feature"), now, "abc", 1, { ownPinDraining: true }), { run: false });
});

test("the director ignores the min gap and backoff: queued prompts run back to back", () => {
  const r = runner("director");
  const now = Date.now();
  r.state.lastRunEndedAt = now - 1000; // Just finished — a runner would be gated.
  r.state.nextRunAt = now + 3600_000; // Even a (stale) backoff must not block prompts.
  assert.equal(isEligible(r, now, "abc", 1).run, true);
  assert.equal(isEligible(r, now, "abc", 0).run, false);
});

test("a director whose inbox holds only its own self-requeue is due on the min clock, not back to back", () => {
  // Regression for the 2 s hot loop (BUGS.md): a recovery run re-queues its unfulfillable user
  // prompt at the end of the run (requeueUnfulfilled), which sets inboxCount to 1. Left ungated,
  // the inbox arm then fires on the next ~2 s poll and the run re-queues again — a persistent
  // 2 s cycle. The discriminator (skipRunner) is the enqueue stamp: a prompt the director re-
  // queued for itself was written at or before the run that just ended, so its file stamp is at
  // or before lastRunEndedAt; a prompt an operator submitted since is stamped after it.
  const r = runner("director");
  const inboxRoot = tmpdir("tw-discriminator-");
  const inboxDir = roleInboxDir(inboxRoot, "director");
  {
    const runEnd = Date.now();
    // The self-requeued prompt is written mid-run, so its stamp precedes the run end. A control
    // stamp gives a deterministic gap to the run end (wall-clock enqueue can land on the same
    // millisecond, which would blur the very discriminator this regression guards).
    ensureParentDir(path.join(inboxDir, "f"));
    writeTextAtomic(path.join(inboxDir, queueFileName(runEnd - 1000, 0, ".md")), "unfulfillable request");
    // The real discriminator skipRunner computes: every deliverable prompt stamped at or before
    // lastRunEndedAt means the inbox is all self-requeue, not fresh demand.
    r.state.lastRunEndedAt = runEnd;
    const stamps = deliverablePromptStamps(inboxRoot, "director", Date.now());
    const selfRequeued = stamps.every((stamp) => stamp <= runEnd);
    assert.equal(selfRequeued, true, "a prompt re-queued mid-run stamps at or before the run end");
    // A `queued` (recovery) run schedules the min-interval clock (director = 20 s).
    r.state.nextRunAt = runEnd + 20_000;
    const now = runEnd + 1_000; // the next poll, well before the min clock
    // Before the fix this returned { run: true, reason: "inbox" } — the eager re-fire.
    assert.deepEqual(isEligible(r, now, "abc", 1, { inboxSelfRequeued: selfRequeued }), { run: false });
    // Once the min-interval clock turns, the pending prompt is finally attempted again.
    assert.deepEqual(isEligible(r, runEnd + 21_000, "abc", 1, { inboxSelfRequeued: selfRequeued }), { run: true, reason: "inbox" });
    // A fresh operator request stamped after the run end must still run immediately — the fix
    // only cools the self-requeue, never real demand.
    writeTextAtomic(path.join(inboxDir, queueFileName(runEnd + 5000, 1, ".md")), "a fresh operator request");
    const laterStamps = deliverablePromptStamps(inboxRoot, "director", runEnd + 60_000);
    const stillSelfRequeued = laterStamps.every((stamp) => stamp <= runEnd);
    assert.equal(stillSelfRequeued, false, "a prompt submitted after the run reads as fresh");
    assert.deepEqual(isEligible(r, runEnd + 1_000, "abc", 2, { inboxSelfRequeued: stillSelfRequeued }), { run: true, reason: "inbox" });
  }
});

test("a director wake admits a self-requeued mirror inbox at the first poll, not the min clock", () => {
  // The issues mirror stamps its prompt when the orchestrator enqueues it — often while a
  // director run is in flight — so after that run ends the inbox reads as self-requeued and
  // would wait out the min-interval clock the ended run scheduled. queueOneIssue now wakes
  // the director (src/github/issue-scan.ts), and the wake's clearBackoff pulls nextRunAt to
  // now, so dueOnMinInterval admits the prompt at the first poll. The hot-loop guard itself
  // is unchanged: without the wake the deferral stands (pinned by the test above).
  const r = runner("director");
  const realNow = Date.now();
  r.state.lastRunEndedAt = realNow - 60_000;
  r.state.nextRunAt = realNow + 20_000; // the min-interval clock a just-ended run scheduled
  const selfRequeued = { inboxSelfRequeued: true };
  assert.deepEqual(isEligible(r, realNow, "abc", 1, selfRequeued), { run: false }, "without the wake the clock holds");
  r.wake(); // what consumeWakeRequest does for the mirror's wake request
  const afterWake = Date.now(); // read after wake(): it stamps nextRunAt with its own Date.now()
  assert.deepEqual(isEligible(r, afterWake, "abc", 1, selfRequeued), { run: true, reason: "inbox" }, "the wake admits it at the first poll");
});

test("a work role's self-requeued inbox waits its min-run clock; a fresh prompt does not", () => {
  // Regression for the relief_wait spin (BUGS.md, mirrors GitHub issue #2): a work-role runner
  // that ends `skipped` for want of its own merge pin re-queues its prompt (requeueUnfulfilled),
  // and the next ~2 s poll read that queue file as fresh demand. The inbox arm cooled only the
  // director; a work role fell through the arm entirely. A self-requeued inbox is due only on the
  // runner's own min-run clock (`nextRunAt`), whatever that clock is.
  const end = 1_000_000_000;
  const r = runner("ci");
  r.state.runs = 1;
  r.state.lastRunEndedAt = end;
  r.state.nextRunAt = end + 7_200_000; // an arbitrary future next-run clock (a skipped run now schedules the shorter idle ladder)
  const selfRequeued = { inboxSelfRequeued: true };
  assert.deepEqual(isEligible(r, end + 1_000, "abc", 1, selfRequeued), { run: false }, "the next poll");
  assert.deepEqual(isEligible(r, end + 7_200_000, "abc", 1, selfRequeued), { run: true, reason: "inbox" }, "on the clock");
  // Real demand is never cooled: a prompt an operator stamped after the run that re-queued
  // (skipRunner reads inboxSelfRequeued false) still starts on the next poll.
  assert.deepEqual(isEligible(r, end + 1_000, "abc", 1, { inboxSelfRequeued: false }), { run: true, reason: "inbox" });
  // Nor is a held prompt starved: `tumwater wake --role <id>` reaches the runner through
  // RoleRunner.wake, whose clearBackoff stamps nextRunAt = now, so the same held inbox is due.
  // Real clock here, because wake() stamps Date.now(), not the fixture's fixed instant.
  const realNow = Date.now();
  r.state.lastRunEndedAt = realNow - 60_000;
  r.state.nextRunAt = realNow + 7_200_000;
  r.wake();
  // Read the clock after wake(), not realNow: wake() stamps nextRunAt with its own Date.now()
  // (and saves), so realNow can be earlier than the stamp. Any later read is at or past it.
  const afterWake = Date.now();
  assert.deepEqual(isEligible(r, afterWake, "abc", 1, selfRequeued), { run: true, reason: "inbox" }, "an operator wake starts it");
});

test("fairOrder puts the director first even when it ran most recently", () => {
  const director = runner("director");
  director.state.lastRunEndedAt = 9999;
  const feature = runner("feature");
  feature.state.lastRunEndedAt = 1;
  const fresh = runner("clean");
  // No clause names the director: roleTier gives it OPERATOR_TIER (-3), below the work tier
  // (feature) and maintenance (clean) whatever their recency (plans/director-counts.md).
  assert.deepEqual(
    fairOrder([fresh, feature, director]).map((r) => r.role),
    ["director", "feature", "clean"],
  );
});

test("role catalog puts shipping work before hygiene", () => {
  const ids = ROLES.map((r) => r.id);
  assert.deepEqual(ids.slice(0, 4), ["feature", "bugfix", "plan", "readme"]);
  for (const hygiene of ["organize", "coverage", "clean", "dedupe"]) {
    assert.ok(ids.indexOf(hygiene) > ids.indexOf("readme"), `${hygiene} should rank below readme`);
  }
});

test("fairOrder orders the work tier ahead of maintenance; LRU (catalog order for fresh ties) within a tier", () => {
  const staleFeature = runner("feature");
  staleFeature.state.lastRunEndedAt = 1000; // A long-idle feature still outranks…
  const freshOrganize = runner("organize"); // …a never-ran maintenance role.
  const recentClean = runner("clean");
  recentClean.state.lastRunEndedAt = 2000;
  const olderDedupe = runner("dedupe");
  olderDedupe.state.lastRunEndedAt = 1500; // Within-tier LRU: dedupe before clean.
  const freshImprove = runner("improve"); // Fresh tie with organize: input order decides.
  assert.deepEqual(
    fairOrder([staleFeature, recentClean, freshOrganize, olderDedupe, freshImprove]).map((r) => r.role),
    ["feature", "organize", "improve", "dedupe", "clean"],
  );
});

// --- Need-based prioritization (workMerged / deferRun) ---

test("workMerged: feature/bugfix/director, operator and human subjects count; other roles do not", () => {
  assert.equal(workMerged(["tumwater(feature): merge a plan"]), true);
  assert.equal(workMerged(["tumwater(bugfix): fix the crash"]), true);
  // A director commit is user-directed work: after a pure-director burst the maintenance
  // roles must resync, so it counts like feature/bugfix.
  assert.equal(workMerged(["tumwater(director): implement the request"]), true);
  // Markdown/hygiene merges are not work for a maintenance role to react to.
  assert.equal(
    workMerged([
      "tumwater(plan): write a plan",
      "tumwater(readme): sync status",
      "tumwater(steward): curate PLANS.md",
      "tumwater(organize): move module",
    ]),
    false,
  );
  // A human commit (no tumwater( prefix) is work: the world changed in a way the team
  // cannot generate itself.
  assert.equal(workMerged(["fix the flaky test by hand"]), true);
  assert.equal(workMerged(["tumwater(operator): Edit brief"]), true);
  assert.equal(workMerged(["tumwater(operator): File plan: x"]), true);
  assert.equal(
    workMerged(["tumwater(readme): sync", "tumwater(bugfix): fix it"]),
    true,
  );
  assert.equal(workMerged([]), false); // nothing merged since
});

test("deferRunReason: an operator commit admits an idle readme; a readme commit alone does not", () => {
  const NOW = Date.now();
  const s = freshRunnerState("readme");
  s.lastResult = "no_change";
  s.lastMainHead = "abc123";
  assert.equal(deferRunReason(s, "readme", workMerged(["tumwater(operator): Edit brief"]), false, false, NOW), null);
  assert.equal(deferRunReason(s, "readme", workMerged(["tumwater(readme): sync"]), false, false, NOW), "no-work");
});

test("deferRunReason: a no_change role that owes a revision or a resume runs its follow-up", () => {
  // The orchestrator-3 e2e race (BUGS.md 2026-12-02): clean's change was rejected while its
  // no-change run was still in flight, so the run ended `no_change` with the revision already
  // recorded, and every later poll deferred the fix run as "no-work" until work merged.
  const NOW = Date.now();
  const idle = freshRunnerState("clean");
  idle.lastResult = "no_change";
  idle.lastMainHead = "abc123";
  assert.equal(deferRunReason(idle, "clean", false, false, false, NOW), "no-work", "control: idle defers");
  assert.equal(deferRunReason(idle, "clean", false, true, false, NOW), "backlog", "control: open backlog defers");
  const revising = { ...idle, revision: { sha: "d".repeat(40), round: 1, at: NOW } };
  assert.equal(deferRunReason(revising, "clean", false, false, false, NOW), null, "a revision is not idle");
  assert.equal(deferRunReason(revising, "clean", false, true, false, NOW), null, "an open backlog cannot hold it");
  const resuming = { ...idle, resumePending: true };
  assert.equal(deferRunReason(resuming, "clean", false, false, false, NOW), null, "a resume is not idle");
  // bugfix in search mode takes the same predicate.
  const bugfix = { ...freshRunnerState("bugfix"), lastResult: "no_change" as const, lastMainHead: "abc123" };
  assert.equal(deferRunReason(bugfix, "bugfix", false, false, false, NOW), "no-work", "control: search bugfix defers");
  assert.equal(deferRunReason({ ...bugfix, revision: revising.revision }, "bugfix", false, false, false, NOW), null);
});

test("deferRun: only a deferrable no_change role that has seen main and got no work defers", () => {
  const NOW = Date.now();
  const base = freshRunnerState("organize");
  base.lastResult = "no_change";
  base.lastMainHead = "abc123";
  assert.equal(deferRun(base, "organize", false, false, false, NOW), true);

  // Each condition flipped → no deferral.
  const workMergedSinceLast = { ...base };
  assert.equal(deferRun(workMergedSinceLast, "organize", true, false, false, NOW), false); // work merged
  const changed = { ...base, lastResult: "changed" as const };
  assert.equal(deferRun(changed, "organize", false, false, false, NOW), false);
  for (const result of ["rejected", "error", "refused", "merge_conflict"] as const) {
    assert.equal(deferRun({ ...base, lastResult: result }, "organize", false, false, false, NOW), false);
  }
  const unseen = { ...base, lastMainHead: "" };
  assert.equal(deferRun(unseen, "organize", false, false, false, NOW), false); // never ran → its first run goes ahead

  // Work-tier roles and unknown/custom roles never defer, even with no_change + no work.
  // bugfix is the work-tier exception: it defers only while its backlog is empty (the tests
  // below), so with an open bug it sits in this list too.
  for (const role of ["feature", "plan", "director", "my-custom-role"]) {
    assert.equal(deferRun(base, role, false, false, false, NOW), false);
  }
  assert.equal(deferRun(base, "bugfix", false, false, true, NOW), false);
});

test("deferRun: observers never defer, under every input", () => {
  // plans/observer-roles.md 1/2: an observer's input is the running product or the event log,
  // neither a function of whether main moved, so deferral's premise does not hold.
  const NOW = Date.now();
  for (const role of OBSERVER_ROLES) {
    const s = freshRunnerState(role);
    s.lastResult = "no_change";
    s.lastMainHead = "abc123";
    for (const work of [false, true]) {
      for (const backlog of [false, true]) {
        for (const openBugs of [false, true]) {
          assert.equal(
            deferRun(s, role, work, backlog, openBugs, NOW),
            false,
            `${role} (work=${work}, backlog=${backlog}, openBugs=${openBugs}) never defers`,
          );
        }
      }
    }
  }
});

test("deferRun: an open backlog defers idle maintenance even when work merged; pending business never defers", () => {
  const NOW = Date.now();
  const base = freshRunnerState("organize");
  base.lastResult = "no_change";
  base.lastMainHead = "abc123";
  // Backlog open → deferred regardless of the work-merged verdict.
  assert.equal(deferRun(base, "organize", true, true, false, NOW), true);
  assert.equal(deferRun(base, "organize", false, true, false, NOW), true);

  // Pending business (any non-no_change outcome) never defers, backlog open or not — a role's
  // own unfinished work must not stall behind the team's.
  for (const result of ["changed", "rejected", "error", "refused", "merge_conflict"] as const) {
    assert.equal(deferRun({ ...base, lastResult: result }, "organize", true, true, false, NOW), false);
    assert.equal(deferRun({ ...base, lastResult: result }, "organize", false, true, false, NOW), false);
  }

  // Never-ran roles and work/custom roles are unaffected by the backlog.
  assert.equal(deferRun({ ...base, lastMainHead: "" }, "organize", true, true, false, NOW), false);
  for (const role of ["feature", "plan", "director", "my-custom-role"]) {
    assert.equal(deferRun(base, role, true, true, false, NOW), false);
  }
});

test("deferRunReason: names the clause that deferred — open backlog, else no work merged", () => {
  const NOW = Date.now();
  const base = freshRunnerState("organize");
  base.lastResult = "no_change";
  base.lastMainHead = "abc123";
  // Backlog open → "backlog", with or without work merged (the caller short-circuits the query).
  assert.equal(deferRunReason(base, "organize", true, true, false, NOW), "backlog");
  assert.equal(deferRunReason(base, "organize", false, true, false, NOW), "backlog");
  // No backlog: the clause is the work-merged verdict — no work → "no-work", work → admitted.
  assert.equal(deferRunReason(base, "organize", false, false, false, NOW), "no-work");
  assert.equal(deferRunReason(base, "organize", true, false, false, NOW), null);
  // bugfix in search mode drops the backlog clause, so open plans still read "no-work".
  const search = freshRunnerState("bugfix");
  search.lastResult = "no_change";
  search.lastMainHead = "abc123";
  assert.equal(deferRunReason(search, "bugfix", false, true, false, NOW), "no-work");
  assert.equal(deferRunReason(search, "bugfix", true, true, false, NOW), null);
  // Not a deferral at all → null (no clause to report).
  assert.equal(
    deferRunReason({ ...base, lastResult: "changed" as const }, "organize", false, true, false, NOW),
    null,
  );
});

test("deferRun: bugfix with no open bugs defers like a maintenance role", () => {
  const NOW = Date.now();
  const base = freshRunnerState("bugfix");
  base.lastResult = "no_change";
  base.lastMainHead = "abc123";
  // Its backlog is empty by precondition (openBugsNow false), so the backlog-open clause is
  // dropped: it defers exactly while no feature/bugfix/director/human commit merged since its
  // last run — including while PLANS.md has open plans (a backlog open elsewhere does not
  // stand in for the work-merged verdict, and a feature merge is exactly what creates bugs).
  assert.equal(deferRun(base, "bugfix", false, false, false, NOW), true);
  assert.equal(deferRun(base, "bugfix", false, true, false, NOW), true);
  assert.equal(deferRun(base, "bugfix", true, true, false, NOW), false); // work merged

  // Each shared condition still applies: a productive run, pending business, a never-ran
  // role, an unknown role, and the DEFER_MAX_MS cap all behave as for a maintenance role.
  assert.equal(deferRun({ ...base, lastResult: "changed" as const }, "bugfix", false, false, false, NOW), false);
  assert.equal(deferRun({ ...base, lastResult: "rejected" as const }, "bugfix", false, false, false, NOW), false);
  assert.equal(deferRun({ ...base, lastMainHead: "" }, "bugfix", false, false, false, NOW), false);
  const latch = { ...base, nextRunAt: 1_000_000 };
  assert.equal(deferRun(latch, "bugfix", false, false, false, 1_000_000 + DEFER_MAX_MS), false);

  // A fresh operator wake overrides the deferral, as for any deferrable role.
  base.lastRunEndedAt = NOW - 2000;
  const woken = clearBackoff(base, NOW - 500);
  woken.nextRunAt = NOW - 1000;
  assert.equal(deferRun(woken, "bugfix", false, false, false, NOW), false);
});

test("deferRun: bugfix with an open bug never defers, under any input", () => {
  const NOW = Date.now();
  const s = freshRunnerState("bugfix");
  s.lastResult = "no_change";
  s.lastMainHead = "abc123";
  for (const work of [false, true]) {
    for (const backlog of [false, true]) {
      assert.equal(
        deferRun(s, "bugfix", work, backlog, true, NOW),
        false,
        `bugfix with an open bug (work=${work}, backlog=${backlog}) never defers`,
      );
    }
  }
});

test("deferRun: a deferral that outlasts DEFER_MAX_MS stops deferring (the latch)", () => {
  const base = freshRunnerState("organize");
  base.lastResult = "no_change";
  base.lastMainHead = "abc123";
  base.nextRunAt = 1_000_000;
  // Just due: deferred (backlog open, no work merged).
  assert.equal(deferRun(base, "organize", false, true, false, 1_000_000), true);
  // Still inside the window: deferred.
  assert.equal(deferRun(base, "organize", false, true, false, 1_000_000 + DEFER_MAX_MS - 1), true);
  // Past the window: the due run runs regardless, refreshing lastResult and breaking the
  // no_change → defer → no_change cycle. This is the regression for the permanent latch.
  assert.equal(deferRun(base, "organize", false, true, false, 1_000_000 + DEFER_MAX_MS), false);
  assert.equal(deferRun(base, "organize", true, true, false, 1_000_000 + DEFER_MAX_MS), false);
  // A never-scheduled role (nextRunAt 0) is never expired by the cap.
  assert.equal(deferRun({ ...base, nextRunAt: 0 }, "organize", false, true, false, 1_000_000 + DEFER_MAX_MS), true);
});

test("deferRun: a fresh operator wake overrides the need-based deferral (an explicit demand runs)", () => {
  const NOW = Date.now();
  const base = freshRunnerState("clean");
  base.lastResult = "no_change";
  base.lastMainHead = "abc123";
  // A completed idle run: the gap window opened 2 s ago.
  base.lastRunEndedAt = NOW - 2000;
  // The operator's wake, stamped 0.5 s ago by requestWake's clearBackoff — newer than the gap
  // window's opening run, the same predicate isEligible's min-gap exemption keys on. This is
  // the exact state a consumed `tumwater wake --role clean` leaves (BUGS.md 2026-09-25):
  // without the wake honored here, the explicit "try again now" defers for up to DEFER_MAX_MS.
  const woken = clearBackoff(base, NOW - 500);
  woken.nextRunAt = NOW - 1000; // due on the clock too (the wake pulled it to now)
  assert.equal(deferRun(woken, "clean", false, false, false, NOW), false);
  // An open backlog does not keep the demanded run parked either.
  assert.equal(deferRun(woken, "clean", false, true, false, NOW), false);
  // A wake older than the last run's end was already consumed by the run that ran after it:
  // that state is idle maintenance again, and still defers.
  const stale = clearBackoff(base, NOW - 5000);
  assert.equal(deferRun(stale, "clean", false, false, false, NOW), true);
});

test("once mode overrides the scheduled clock, not just the min gap", () => {
  const r = runner("clean");
  const now = Date.now();
  // State left by a productive daemon run seconds ago: the min-interval clock is fresh —
  // scheduleAtMinInterval wrote nextRunAt a full interval away and left backoffSeconds 0.
  // Once mode exists for exactly this (`run --once` right after a daemon run), so the clock
  // must not gate the round: overriding only the gap check would leave the same interval
  // enforced through nextRunAt and the round would do nothing.
  Object.assign(r.state, {
    runs: 1,
    lastResult: "changed",
    lastRunEndedAt: now - 5_000,
    lastMainHead: "abc",
    nextRunAt: now + 30 * 60 * 1000,
    backoffSeconds: 0,
  });
  assert.equal(isEligible(r, now, "abc", 0, { once: true }).run, true);
  // Without once the clock still gates: the daemon's own cadence is untouched.
  assert.equal(isEligible(r, now, "abc", 0).run, false);
});

test("once mode still honors a raised backoff, which shares nextRunAt with the clock", () => {
  const r = runner("clean");
  const now = Date.now();
  // A backed-off role (error or idle ladder): nextRunAt in the future AND backoffSeconds
  // raised — the only way to tell a backoff deadline from the scheduled clock.
  Object.assign(r.state, {
    runs: 3,
    lastResult: "error",
    lastRunEndedAt: now - 5_000,
    nextRunAt: now + 60_000,
    backoffSeconds: 60,
  });
  assert.equal(isEligible(r, now, "abc", 0, { once: true }).run, false);
});

test("deferRunReason: a due plan run defers only while the plan backlog is full", () => {
  const NOW = Date.now();
  const s = freshRunnerState("plan");
  s.lastResult = "changed";
  s.lastMainHead = "abc123";
  assert.equal(deferRunReason(s, "plan", true, true, false, NOW, true), "plans-full");
  assert.equal(deferRunReason(s, "plan", true, true, false, NOW, false), null);
  assert.equal(deferRunReason(s, "plan", true, true, false, NOW), null);
  assert.equal(
    deferRunReason({ ...s, wokenAt: NOW, lastRunEndedAt: NOW - 1000 }, "plan", true, true, false, NOW, true),
    null,
    "a fresh wake runs",
  );
  assert.equal(deferRunReason({ ...s, resumePending: true }, "plan", true, true, false, NOW, true), null);
  assert.equal(
    deferRunReason({ ...s, nextRunAt: NOW - DEFER_MAX_MS - 1 }, "plan", true, true, false, NOW, true),
    null,
    "the cap forces a re-check",
  );
  assert.equal(deferRunReason({ ...s, lastMainHead: "" }, "plan", true, true, false, NOW, true), null);
});
