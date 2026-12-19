/** Unit-tier coverage for the orchestrator's launch pass (src/orchestrator/orchestrator-launch.ts):
 * the half of the poll that turns the decision pass's due-runner map into reserved,
 * semaphore-gated, in-flight runs. Until now this wiring ran in no test at any tier:
 * runTimedRoleRun has its own unit tests and the orchestrator's fallback-probe admission
 * is covered end-to-end (orchestrator-probe.test.ts), but the launch mechanics — the
 * parked-waiter/permit-holder bookkeeping, the director's front-of-line admission, the start
 * gate handing a reservation back, the probe claim handed back when the gate turns it
 * away, the wake event, and the duration-sample fold — ran only inside full-repo runs,
 * where a slip in any of them would surface as a hung team, not a red test.
 *
 * The tests drive launchDueRuns directly with stand-in runners (the launch pass touches
 * only `role`, `state.running`, `state.parkedSince`, `resumes`, and `run()` on a RoleRunner),
 * a real Semaphore, and a real breaker; every run — the director's included — parks for a
 * permit, and a zero-capacity semaphore makes the queueing observable (a parked role never
 * gets a permit; plans/director-counts.md part 1/6). */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { launchDueRuns } from "../src/orchestrator/orchestrator-launch.js";
import { addPostReview, settlePostReview, type PostReview } from "../src/review/post-merge-review.js";
import { DIRECTOR_ROLE, OPERATOR_TIER, roleTier } from "../src/roles/roles.js";
import { MERGE_TIER } from "../src/merge/merge-author.js";
import { enqueueRolePrompt } from "../src/inbox/inbox.js";
import { mainRedHealPrompt } from "../src/baseline/main-red.js";
import type { RoleRunner } from "../src/runner/runner.js";
import type { RunnerState } from "../src/runner/runner-state-types.js";
import type { RunOutcome } from "../src/run/run-outcome.js";
import type { TeamGateStates } from "../src/gates/gate-polls.js";
import { IDLE_FALLBACK_BREAKER, rekeyFallbackBreaker } from "../src/budget/fallback-breaker.js";
import { Semaphore } from "../src/concurrency/semaphore.js";
import { readEvents } from "../src/events/event-read.js";
import { eventsLogPath } from "../src/paths.js";
import { eventsOfType } from "./fixtures/log-fixtures.js";
import { emptyGateStates, launchCtx, settleLaunch } from "./fixtures/launch-fixtures.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { waitFor, sleep } from "./helpers/wait.js";
import { captureStderr } from "./helpers/exit-capture.js";

/** A stand-in runner: only what launchDueRuns reads. `config` is what runConfig returns —
 * the run's pair comes from the runner's own config view (part 5c/8), which names the
 * budget-fallback pair when a cap episode is active. */
function fakeRunner(
  role: string,
  run: () => Promise<RunOutcome> = async () => ({ result: "changed" }),
  config: unknown = { roles: {} },
) {
  return {
    role,
    state: {} as RunnerState,
    config,
    resumes: true,
    runConfig: () => config as ReturnType<RoleRunner["runConfig"]>,
    run,
  } as unknown as RoleRunner;
}

test("a due role run parks, holds a permit, releases it, and folds its duration sample", async () => {
  const runner = fakeRunner("organize");
  const c = launchCtx({ reasons: new Map([[runner, "scheduled"]]) });
  launchDueRuns(c);
  // Reserved before the semaphore wait: not double-schedulable while parked.
  assert.equal(runner.state.running, true, "the reservation is held before the permit");
  assert.ok(typeof runner.state.parkedSince === "number", "a role parks while it waits");
  await settleLaunch(c);
  assert.equal(runner.state.parkedSince, undefined, "parking is cleared when the permit arrives");
  assert.equal(runner.state.running, true, "a started run keeps its reservation");
  assert.equal(c.permitHolders.size, 0, "the permit was released at run end");
  assert.equal(c.inFlight.size, 0, "the finished task left the in-flight bucket");
  assert.equal(c.roleRunDurationsMs.length, 1, "one work-bearing run duration was sampled");
});

test("a run that waits for the team slot logs a provider_wait event; an at-once admission stays silent, the director included", async () => {
  // The only permit is held by another lease, so the role's admission waits on the one team
  // total (maxConcurrent). providerWaitMs: 0 is the test seam forcing even a sub-second wait to
  // be named.
  const semaphore = new Semaphore(1);
  const held = await semaphore.acquireLease(0);
  const runner = fakeRunner("feature", undefined, { provider: "omlx", model: "m", agent: "pi" });
  const c = launchCtx({ reasons: new Map([[runner, "scheduled"]]), semaphore, providerWaitMs: 0 });
  launchDueRuns(c);
  held.release(); // free the permit so the role's admission completes
  await settleLaunch(c);
  const waits = eventsOfType(c.root, "provider_wait");
  assert.equal(waits.length, 1, "one provider_wait event for the waiting admission");
  assert.equal(waits[0]!.role, "feature");
  assert.ok(!("key" in waits[0]!), "the wait names no provider key");
  assert.ok(!("cap" in waits[0]!), "the wait carries no cap field");
  assert.ok(!("limit" in waits[0]!), "the wait carries no limit field");
  assert.ok(Number(waits[0]!.waitedMs) >= 0, "the wait is measured, never NaN");

  // An unheld semaphore admits at once: at the default threshold nothing is logged.
  const atOnce = launchCtx({
    reasons: new Map([[fakeRunner("feature", undefined, { provider: "omlx", model: "m", agent: "pi" }), "scheduled"]]),
  });
  launchDueRuns(atOnce);
  await settleLaunch(atOnce);
  assert.equal(eventsOfType(atOnce.root, "provider_wait").length, 0);

  // The director waits like every other run (plans/director-counts.md part 1/6): a held permit
  // parks it and names the wait at the seam threshold, and a free permit admits it at once in
  // silence.
  const dirSemaphore = new Semaphore(1);
  const dirHeld = await dirSemaphore.acquireLease(0);
  const director = fakeRunner(DIRECTOR_ROLE);
  const dc = launchCtx({ reasons: new Map([[director, "prompt"]]), semaphore: dirSemaphore, providerWaitMs: 0 });
  launchDueRuns(dc);
  dirHeld.release();
  await settleLaunch(dc);
  const dirWaits = eventsOfType(dc.root, "provider_wait");
  assert.equal(dirWaits.length, 1, "the waiting director's admission is named");
  assert.equal(dirWaits[0]!.role, DIRECTOR_ROLE);

  const freeDirector = fakeRunner(DIRECTOR_ROLE);
  const fc = launchCtx({ reasons: new Map([[freeDirector, "prompt"]]) });
  launchDueRuns(fc);
  await settleLaunch(fc);
  assert.equal(eventsOfType(fc.root, "provider_wait").length, 0, "a free permit starts the director at once, unnamed");
});

test("the director's admission waits at the front of the line: the first freed permit starts it, not the merge or a role", async () => {
  // plans/director-counts.md part 1/6's acceptance: with maxConcurrent 2, two role runs
  // holding permits, a MERGE_TIER waiter and a tier-0 role waiter parked, an inbox prompt
  // parks the director — and the first release starts the DIRECTOR, ahead of the merge and
  // the role, with the semaphore reading 2 of 2 throughout. The director's run never joins
  // the duration ring (it does not resume), like no other drain-window sample.
  const semaphore = new Semaphore(2);
  const started: string[] = [];
  function gate(): { promise: Promise<void>; open: () => void } {
    let open!: () => void;
    const promise = new Promise<void>((resolve) => (open = resolve));
    return { promise, open };
  }
  const g1 = gate();
  const g2 = gate();
  const g3 = gate();
  const g4 = gate();
  const holder1 = fakeRunner("feature", async () => {
    await g1.promise;
    return { result: "changed" } as const;
  });
  const holder2 = fakeRunner("clean", async () => {
    await g2.promise;
    return { result: "changed" } as const;
  });
  const waiter = fakeRunner("bugfix", async () => {
    started.push("bugfix");
    await g3.promise;
    return { result: "changed" } as const;
  });
  // The director's stand-in never resumes, like the real RoleRunner (plans/director-counts.md
  // part 1/6): its run must not join the drain-window ring.
  const director = {
    ...fakeRunner(DIRECTOR_ROLE, async () => {
      started.push("director");
      await g4.promise; // hold the permit while the test reads it, like the other runs
      return { result: "changed" } as const;
    }),
    resumes: false,
  } as unknown as RoleRunner;
  const reasons = new Map<RoleRunner, string | undefined>();
  reasons.set(holder1, "scheduled");
  reasons.set(holder2, "scheduled");
  const c = launchCtx({ reasons, semaphore });
  launchDueRuns(c);
  await waitFor(() => c.permitHolders.size === 2, "two role runs holding both permits");
  // The merge-tier waiter and the tier-0 role waiter park behind the full team.
  const mergeWait = semaphore.acquireLease(MERGE_TIER);
  await waitFor(() => semaphore.snapshot().waiting.length === 1, "the merge waiter to park");
  reasons.clear(); // the holders are running: a second pass must not re-launch them
  reasons.set(waiter, "scheduled");
  launchDueRuns(c);
  await waitFor(() => semaphore.snapshot().waiting.length === 2, "the tier-0 role waiter to park");
  // The inbox prompt parks the director ahead of both.
  reasons.clear();
  reasons.set(director, "prompt");
  launchDueRuns(c);
  assert.equal(typeof director.state.parkedSince, "number", "the director parks while it waits");
  assert.equal(c.permitHolders.has(director), false, "a parked director holds no permit");
  assert.equal(
    director.state.running,
    true,
    "the parked director still reads busy — the reservation precedes the permit wait, and the automatic director requesters gate on it",
  );
  const parked = semaphore.snapshot();
  assert.deepEqual(
    parked.waiting.map((w) => w.tier),
    [OPERATOR_TIER, MERGE_TIER, 0],
    "the director's OPERATOR_TIER leads the merge tier and the work tier",
  );
  assert.equal(parked.inUse, 2, "the team reads 2 of 2 while the director waits");
  // The first release starts the director — not the merge, not the role.
  g1.open();
  await waitFor(() => started.includes("director"), "the director's run to start");
  assert.equal(started[0], "director", "the freed permit went to the director first");
  assert.equal(c.permitHolders.has(director), true, "the director holds the permit its run took");
  const afterGrant = semaphore.snapshot();
  assert.equal(afterGrant.inUse, 2, "the team still reads 2 of 2 after the grant");
  assert.deepEqual(
    afterGrant.waiting.map((w) => w.tier),
    [MERGE_TIER, 0],
    "the merge and the role waiters are still parked behind the director's run",
  );
  // The second release goes to the merge tier, ahead of the role waiter; only when that
  // permit is handed back does the role run start.
  g2.open();
  let mergeLease: { release(): void } | null = null;
  void mergeWait.then((lease) => {
    mergeLease = lease;
  });
  await waitFor(() => mergeLease !== null, "the merge-tier waiter to take the second permit");
  assert.equal(started.includes("bugfix"), false, "the role waiter stays parked behind the merge tier");
  mergeLease!.release();
  await waitFor(() => started.includes("bugfix"), "the role waiter to start after the merge's permit");
  assert.deepEqual(started, ["director", "bugfix"], "the queue order the grants followed");
  g3.open();
  g4.open();
  await settleLaunch(c);
  assert.equal(c.roleRunDurationsMs.length, 3, "the three role runs sampled their durations; the director's run is not a drain-window sample (it never resumes)");
});

test("a start gate held at permit time hands the reservation back with nothing started", async () => {
  let runCalls = 0;
  const runner = fakeRunner("organize", async () => ((runCalls += 1), { result: "changed" }));
  const c = launchCtx({ reasons: new Map([[runner, "scheduled"]]), startHeld: () => true });
  launchDueRuns(c);
  await settleLaunch(c);
  assert.equal(runCalls, 0, "the held run never started");
  assert.equal(runner.state.running, false, "the unstarted reservation was handed back");
  assert.equal(runner.state.parkedSince, undefined, "the parked-waiter marker was cleared");
  assert.equal(c.roleRunDurationsMs.length, 0, "no duration was sampled for a run that never started");
  assert.equal(c.permitHolders.size, 0, "the permit was released");
});

test("the probe goes to a runner whose tier resolves to the probed pair, one per poll", async () => {
  const cfg = { roles: {}, provider: "free", model: "qwen" };
  const first = fakeRunner("clean", undefined, cfg);
  const second = fakeRunner("organize", undefined, cfg);
  const breaker = rekeyFallbackBreaker(IDLE_FALLBACK_BREAKER, "free/qwen", 10);
  const c = launchCtx({
    reasons: new Map([[first, "scheduled"], [second, "scheduled"]]),
    probePair: "free/qwen",
    probeRoles: new Set(["clean", "organize"]),
    budgetActive: true,
    gateStates: emptyGateStates(breaker),
  });
  launchDueRuns(c);
  await settleLaunch(c);
  assert.ok(c.gateStates.budget.breakers["free/qwen"]?.probing === false, "the probe's evidence closed the probing flag");
  assert.equal(c.gateStates.budget.breakers["free/qwen"]?.failures, 0, "a served probe is not a failure");
  assert.equal(second.state.running ?? false, false, "the second eligible role was never reserved: one claim per poll");
  assert.equal(c.roleRunDurationsMs.length, 1, "only the probe ran");
  assert.equal(c.permitHolders.size, 0);
});

test("a budget-fallback run folds its breaker evidence into the pair runConfig names, not the primary (part 5c/8)", async () => {
  // The runner's installed config would read as the primary (what configForRole returns), but
  // the budget cap's fallback pair is installed into the live config itself, so runConfig —
  // the start pass's read — returns the pair the run actually used. The evidence must end up
  // on the fallback breaker; the primary's must stay untouched.
  const primary = rekeyFallbackBreaker(IDLE_FALLBACK_BREAKER, "paid/gpt", 10);
  const fallback = rekeyFallbackBreaker(IDLE_FALLBACK_BREAKER, "free/qwen", 10);
  const gateStates = {
    budget: { breakers: { "paid/gpt": primary, "free/qwen": fallback }, engaged: "paid/gpt" },
  } as unknown as TeamGateStates;
  const runner = {
    role: "feature",
    state: {} as RunnerState,
    config: { roles: {}, provider: "paid", model: "gpt" },
    resumes: true,
    runConfig: () => ({ roles: {}, provider: "free", model: "qwen" }),
    run: async () => ({ result: "error" }) as RunOutcome,
  } as unknown as RoleRunner;
  const c = launchCtx({ reasons: new Map([[runner, "scheduled"]]), budgetActive: true, gateStates });
  launchDueRuns(c);
  await settleLaunch(c);
  assert.equal(c.gateStates.budget.breakers["free/qwen"]?.failures, 1, "the fallback pair carries the failure");
  assert.equal(c.gateStates.budget.breakers["paid/gpt"]?.failures, 0, "the abandoned primary stays clean");
});

test("a probe with no eligible runner leaves the other due launches alone (part 5c/8)", async () => {
  // The earlier draft continued every non-director runner when the probe's pair could not
  // admit one: a due pair whose tier has no due runner deadlocked the whole pass. Only the
  // pair's own tier's runners wait; everyone else launches normally.
  const other = fakeRunner("organize");
  const breaker = rekeyFallbackBreaker(IDLE_FALLBACK_BREAKER, "free/qwen", 10);
  const c = launchCtx({
    reasons: new Map([[other, "scheduled"]]),
    probePair: "free/qwen",
    probeRoles: new Set(["clean"]),
    gateStates: emptyGateStates(breaker),
  });
  launchDueRuns(c);
  await settleLaunch(c);
  assert.equal(c.gateStates.budget.breakers["free/qwen"]?.probing, false, "no claim was taken");
  assert.equal(c.roleRunDurationsMs.length, 1, "the non-probe role launched normally");
});

test("a probe turned away by the held start gate has its claim handed back", async () => {
  const runner = fakeRunner("clean");
  const breaker = rekeyFallbackBreaker(IDLE_FALLBACK_BREAKER, "free/qwen", 10);
  const c = launchCtx({
    reasons: new Map([[runner, "scheduled"]]),
    probePair: "free/qwen",
    probeRoles: new Set(["clean"]),
    gateStates: emptyGateStates(breaker),
    startHeld: () => true,
  });
  launchDueRuns(c);
  await settleLaunch(c);
  assert.equal(c.gateStates.budget.breakers["free/qwen"]?.probing, false, "the probe claim was abandoned, not left hanging");
  assert.equal(runner.state.running, false, "the probe run never started, so no reservation remains");
});

test("a probe whose run starts after the budget reopened has its claim handed back", async () => {
  // The probe is admitted for the demoted pair (the launch pass reads only the breaker
  // entry), but while it waits for its permit the budget gate reopens (the cap is raised
  // or midnight resets spend), so the run starts with the budget inactive and no evidence
  // is folded into the pair — the claim must still be handed back, or the entry stays
  // probing and no later probe can ever run (the fallback stays demoted past its due probe).
  const runner = fakeRunner("clean");
  const breaker = rekeyFallbackBreaker(IDLE_FALLBACK_BREAKER, "free/qwen", 10);
  const gateStates = emptyGateStates(breaker);
  const c = launchCtx({
    reasons: new Map([[runner, "scheduled"]]),
    probePair: "free/qwen",
    probeRoles: new Set(["clean"]),
    budgetActive: false, // the reopen arrived between admission and run start
    gateStates,
  });
  launchDueRuns(c);
  await settleLaunch(c);
  assert.equal(c.gateStates.budget.breakers["free/qwen"]?.probing, false, "the probe claim was abandoned when no evidence was folded");
});

test("a due reason other than scheduled/startup logs a wake event", async () => {
  const runner = fakeRunner("organize");
  const c = launchCtx({ reasons: new Map([[runner, "operator"]]) });
  launchDueRuns(c);
  await settleLaunch(c);
  const wakes = readEvents(c.root).filter((e) => e.type === "wake");
  assert.equal(wakes.length, 1, "one wake event for the operator reason");
  assert.equal(wakes[0]!.source, "organize");
  const quiet = launchCtx({ reasons: new Map([[fakeRunner("clean"), "scheduled"]]) });
  launchDueRuns(quiet);
  await settleLaunch(quiet);
  assert.equal(readEvents(quiet.root).filter((e) => e.type === "wake").length, 0, "a scheduled run is not a wake");
});

test("an already-aborted signal launches nothing", async () => {
  const runner = fakeRunner("clean");
  const c = launchCtx({ reasons: new Map([[runner, "scheduled"]]), signal: AbortSignal.abort() });
  launchDueRuns(c);
  assert.equal(c.inFlight.size, 0, "no task was started");
  assert.equal(runner.state.running ?? false, false, "no reservation was taken");
});

test("a rejected run task is logged and un-reserved, not an unhandled rejection", async () => {
  // A RoleRunner.run normally folds every failure into an `error` outcome, but a throw
  // before or after runOnce (a finalize-time file write, a bug) rejects the task. The
  // launch pass chains its bucket cleanup off a detached `void task.finally(...)`, so the
  // rejection would surface as an unhandled rejection and kill the whole team. The drain
  // already awaits these with allSettled, so mirror that here.
  const runner = fakeRunner("organize", async () => {
    throw new Error("boom during finalize");
  });
  const c = launchCtx({ reasons: new Map([[runner, "scheduled"]]) });
  launchDueRuns(c);
  await Promise.allSettled([...c.inFlight]);
  await waitFor(() => c.inFlight.size === 0, "the rejected task to leave the bucket");
  assert.equal(runner.state.running, false, "the rejected reservation is handed back");
  const warnings = eventsOfType(c.root, "warning");
  assert.equal(warnings.length, 1, "one warning names the rejection");
  assert.match(String(warnings[0]!.message), /boom during finalize/);
});

test("a warning whose event write throws is reported to stderr, not left as an unhandled rejection", async () => {
  // The rejection handler reports the rejected run through warnEvent, which writes the
  // events log. On a full or unwritable disk that write throws — inside the rejection
  // handler of a detached `void task.catch(...).finally(...)` chain — so the reporting
  // error would become the chain's own rejection, unhandled and team-ending, unless the
  // handler contains it. Sabotage the log (the root becomes a regular file, so
  // ensureParentDir cannot create .tumwater/log under it) and watch where the failure goes.
  const runner = fakeRunner("organize", async () => {
    throw new Error("boom during finalize");
  });
  const c = launchCtx({ reasons: new Map([[runner, "scheduled"]]) });
  const stderr = captureStderr();
  const rejections: unknown[] = [];
  const onRejection = (reason: unknown): void => {
    rejections.push(reason);
  };
  process.on("unhandledRejection", onRejection);
  try {
    launchDueRuns(c);
    fs.rmSync(c.root, { recursive: true, force: true });
    fs.writeFileSync(c.root, "");
    await waitFor(() => c.inFlight.size === 0, "the rejected task to leave the bucket");
    // Give a leaked rejection a turn to surface before the assertions.
    await sleep(20);
  } finally {
    stderr.restore();
    process.off("unhandledRejection", onRejection);
  }
  assert.equal(runner.state.running, false, "the rejected reservation is handed back");
  assert.equal(rejections.length, 0, "no unhandled rejection escaped the detached chain");
  assert.match(
    stderr.err(),
    /boom during finalize/,
    "the rejection is still reported, to stderr, when the event log is unwritable",
  );
});

test("a wake event that cannot be logged still starts the due run", async () => {
  // The launch pass runs inside the orchestrator's catch-less poll loop: a wake for an
  // inbox/resume/main-moved run must not end the team when events.jsonl is unwritable.
  const root = tmpdir("launch-best-effort-wake-");
  const file = eventsLogPath(root);
  fs.rmSync(file, { recursive: true, force: true });
  fs.mkdirSync(file, { recursive: true });
  const runner = fakeRunner("clean");
  const c = launchCtx({ root, reasons: new Map([[runner, "main moved"]]) });
  // Before the fix this threw EISDIR before the reservation; the run must still start.
  launchDueRuns(c);
  assert.equal(runner.state.running, true, "the reservation is taken despite the unwritable feed");
  await settleLaunch(c);
  assert.equal(c.inFlight.size, 0, "the run finished");
});

test("a ci run that carries a heal prompt is admitted ahead of every parked role waiter; one that does not is not", async () => {
  // Healing a red main is work: a ci run whose inbox holds a red-main heal prompt must be
  // admitted ahead of every parked role waiter even though ci otherwise schedules at tier 1
  // (BUGS.md 2026-11-05), the way a post-merge verification already is at VERIFY_TIER. A ci
  // run with no heal prompt keeps its own tier and waits behind the parked waiters.
  //
  // capacity 1, held by another lease, so every due run parks. Poll 1 parks a tier-1
  // maintenance waiter (clean); poll 2 parks a tier-0 work waiter (feature); poll 3 parks ci.
  // The order of run() invocations below is the order the permits are granted, because run()
  // runs only after its own lease is acquired. A heal run that only matched tier 0 would
  // still start after feature, and one that stayed at ci's tier 1 would start last.
  const root = tmpdir("launch-heal-");
  // ci's inbox holds the heal prompt mainRedHealPrompt writes (the one the red-main hand-off
  // queues); it is recognized by its opening, not its SHA.
  enqueueRolePrompt(root, "ci", mainRedHealPrompt("deadbeefdeadbeefdeadbeefdeadbeefdeadbeef"));

  const semaphore = new Semaphore(1);
  const held = await semaphore.acquireLease(0);

  const started: string[] = [];
  const clean = fakeRunner("clean", async () => {
    started.push("clean");
    return { result: "changed" };
  });
  const feature = fakeRunner("feature", async () => {
    started.push("feature");
    return { result: "changed" };
  });
  const ciHeal = fakeRunner("ci", async () => {
    started.push("ci");
    return { result: "changed" };
  });
  assert.equal(roleTier("ci"), 1, "ci otherwise schedules at tier 1, so this is not the role's own tier");

  const c = launchCtx({ root, semaphore });
  // Poll 1: only the maintenance waiter is due; it parks behind the held permit.
  launchDueRuns({ ...c, reasons: new Map([[clean, "scheduled"]]) });
  // Poll 2: a work waiter parks ahead of clean at its own tier 0.
  launchDueRuns({ ...c, reasons: new Map([[feature, "scheduled"]]) });
  // Poll 3: ci with the heal prompt is due; it parks ahead of both (VERIFY_TIER < 0).
  launchDueRuns({ ...c, reasons: new Map([[ciHeal, "scheduled"]]) });
  held.release(); // free the one permit: it goes to the lowest-tier waiter first

  await settleLaunch(c);
  assert.deepEqual(started, ["ci", "feature", "clean"], "the heal run is admitted ahead of the parked work and maintenance waiters");

  // A ci run with an empty inbox (no heal prompt) keeps its own tier-1 slot: it parks behind
  // the parked tier-1 waiter and is admitted FIFO, not ahead of it.
  const root2 = tmpdir("launch-noheal-");
  const semaphore2 = new Semaphore(1);
  const held2 = await semaphore2.acquireLease(0);
  const started2: string[] = [];
  const clean2 = fakeRunner("clean", async () => {
    started2.push("clean");
    return { result: "changed" };
  });
  const ciPlain = fakeRunner("ci", async () => {
    started2.push("ci");
    return { result: "changed" };
  });
  const c2 = launchCtx({ root: root2, semaphore: semaphore2 });
  launchDueRuns({ ...c2, reasons: new Map([[clean2, "scheduled"]]) });
  launchDueRuns({ ...c2, reasons: new Map([[ciPlain, "scheduled"]]) });
  held2.release();
  await settleLaunch(c2);
  assert.deepEqual(started2, ["clean", "ci"], "a heal-less ci run waits behind the parked tier-1 waiter");
});

test("a run that ended undeclared or before any reply suspects the pair it started on; others do not", async () => {
  // The model check's end-of-run trigger (plans/model-check.md): the launch pass hands the pair
  // runConfig named at start to suspectPair, for an undeclared no_change and for a run that
  // failed before its model replied; a plain failure and a declared result say nothing about it.
  const suspected: string[] = [];
  const outcomes: RunOutcome[] = [
    { result: "no_change", undeclared: true },
    { result: "error", unanswered: true },
    { result: "error" },
    { result: "no_change" },
  ];
  const runners = outcomes.map((o, i) =>
    fakeRunner(`r${i}`, async () => o, { roles: {}, provider: "local", model: `m${i}` }),
  );
  const c = launchCtx({
    reasons: new Map(runners.map((r) => [r, "scheduled"])),
    suspectPair: (pair) => suspected.push(pair),
  });
  launchDueRuns(c);
  await settleLaunch(c);
  assert.deepEqual(suspected.sort(), ["local/m0", "local/m1"]);
});

/** A stand-in review runner: the launch pass reads its reservation state and calls reviewRun
 * (the arm the scheduling pass's `review` reason starts, plans/review-as-run.md part 2d). */
function reviewRunner(role: string): RoleRunner & { calls: PostReview[] } {
  const calls: PostReview[] = [];
  return {
    role,
    state: { role, running: false, runs: 0 } as RunnerState,
    reviewRun: async (entry: PostReview) => {
      calls.push(entry);
      return { result: "no_change" } as RunOutcome;
    },
    calls,
  } as unknown as RoleRunner & { calls: PostReview[] };
}

/** The queue entry the review arm re-checks at its permit, written to the root's post-review
 * file so the permit-time "still owed" read sees it. */
function queuedReview(root: string, commit: string, role: string): PostReview {
  const entry: PostReview = { commit, role, summary: "s" };
  addPostReview(root, entry);
  return entry;
}

test("a due review run reserves its runner, runs through reviewRun, and clears its claim", async () => {
  // The part-2d start: the scheduling pass's `review` reason reaches the launch pass with the
  // entry its claim names, and the review runs on the runner's own reviewRun arm — a run of
  // kind `review` in production, here the arm's stub. The claim is cleared when the run begins
  // (`reviewing` supersedes it), and the run's duration does NOT join the authoring ring.
  const root = tmpdir("launch-review-");
  const entry = queuedReview(root, "abc1234", "improve");
  const runner = reviewRunner("improve");
  runner.state.reviewClaim = { commit: entry.commit, role: "improve", at: 1 };
  const c = launchCtx({ root, reasons: new Map([[runner, "review"]]), reviews: new Map([[runner, entry]]) });
  launchDueRuns(c);
  assert.equal(runner.state.running, true, "the review reserves its runner before the permit");
  assert.ok(typeof runner.state.parkedSince === "number", "a review parks while it waits");
  assert.equal(c.inFlight.size, 1, "the review runs in the role-in-flight bucket");
  await settleLaunch(c);
  assert.deepEqual(runner.calls, [entry], "the review ran through the runner's reviewRun arm");
  assert.equal(runner.state.reviewClaim, undefined, "the claim is cleared when the review run begins");
  assert.equal(runner.state.running, true, "a started run keeps its reservation");
  assert.equal(runner.state.parkedSince, undefined, "parking is cleared when the permit arrives");
  assert.equal(c.inFlight.size, 0, "the finished review left the bucket");
  assert.equal(c.roleRunDurationsMs.length, 0, "a review run does not sample the authoring duration ring");
});

test("a review run waits for a busy team's next permit ahead of a queued role run", async () => {
  // The 2026-11-05 healer starvation's review twin: the review parks at VERIFY_TIER, so the
  // next freed permit goes to it ahead of a role run that queued first (the tier the drain's
  // review task rode, plans/review-as-run.md part 2d).
  const root = tmpdir("launch-review-tier-");
  const entry = queuedReview(root, "abc1234", "improve");
  const semaphore = new Semaphore(1);
  const held = await semaphore.acquireLease(0);
  const order: string[] = [];
  const review = reviewRunner("improve");
  review.reviewRun = async (_e: PostReview) => {
    order.push("review");
    return { result: "no_change" };
  };
  const role = fakeRunner("organize", async () => {
    order.push("role");
    return { result: "no_change" };
  });
  const c = launchCtx({
    root,
    semaphore,
    reasons: new Map<RoleRunner, string | undefined>([
      [role, "scheduled"],
      [review, "review"],
    ]),
    reviews: new Map([[review, entry]]),
  });
  launchDueRuns(c);
  await sleep(10);
  assert.deepEqual(order, [], "nothing starts while the only permit is busy");
  held.release();
  await settleLaunch(c);
  assert.deepEqual(order, ["review", "role"], "the freed permit runs the review ahead of the queued role run");
});

test("a review turned away at its permit releases the claim and hands the reservation back", async () => {
  // The reviewer hold (or a restart/disk hold) landing while the review waited: the permit-time
  // gate turns the run away, the claim is released for the next owner, and the entry stays
  // queued — the turn-away must not wedge (the 2026-11-03 park wedge's other half).
  const root = tmpdir("launch-review-turnaway-");
  const entry = queuedReview(root, "abc1234", "improve");
  const runner = reviewRunner("improve");
  runner.state.reviewClaim = { commit: entry.commit, role: "improve", at: 1 };
  const c = launchCtx({
    root,
    reasons: new Map([[runner, "review"]]),
    reviews: new Map([[runner, entry]]),
    reviewStartHeld: () => true,
  });
  launchDueRuns(c);
  await settleLaunch(c);
  assert.equal(runner.calls.length, 0, "the closed gate ran no review");
  assert.equal(runner.state.running, false, "the reservation is handed back");
  assert.equal(runner.state.reviewClaim, undefined, "the claim is released for the next owner");
  assert.equal(c.permitHolders.size, 0, "the turn-away took no permit");
});

test("a review whose entry settled meanwhile turns away at its permit", async () => {
  // `tumwater review --accept` while the review waited: the permit-time re-check reads the
  // queue, sees the entry no longer owed, and runs nothing — the operator's accept is honored
  // at the gate, exactly as the retired drain's admit check honored it.
  const root = tmpdir("launch-review-settled-");
  const entry = queuedReview(root, "abc1234", "improve");
  const semaphore = new Semaphore(1);
  const held = await semaphore.acquireLease(0);
  const runner = reviewRunner("improve");
  runner.state.reviewClaim = { commit: entry.commit, role: "improve", at: 1 };
  const c = launchCtx({ root, semaphore, reasons: new Map([[runner, "review"]]), reviews: new Map([[runner, entry]]) });
  launchDueRuns(c);
  await sleep(10);
  settlePostReview(root, entry.commit, null);
  held.release();
  await settleLaunch(c);
  assert.equal(runner.calls.length, 0, "the settled commit is not reviewed");
  assert.equal(runner.state.reviewClaim, undefined, "the claim is released");
  assert.equal(semaphore.canLeaseAtOnce(0), true, "the permit is free again");
});
