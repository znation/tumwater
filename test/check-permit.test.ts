import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { CHECK_TIER, checkPermitSnapshot, withCheckPermit } from "../src/concurrency/check-permit.js";
import { runScopedBuildCheck } from "../src/build/build-check-scoped.js";
import { readEvents } from "../src/events/event-read.js";
import { buildCheckFixture } from "./fixtures/runner-fixtures.js";
import { flushImmediate, sleep, waitFor, within } from "./helpers/wait.js";

// A held permit is module-global state, so every test must let its work finish (and any
// rejected run hand its permit back) before the next one starts — a leaked permit would
// park every later acquire in this file.

// Drive `n` checks through withCheckPermit at once and report the peak number that ran
// together. The sleep holds each check in flight long enough to overlap its siblings.
async function peakConcurrency(config: Parameters<typeof withCheckPermit>[0], n: number): Promise<number> {
  let running = 0;
  let peak = 0;
  await Promise.all(
    Array.from({ length: n }, () =>
      withCheckPermit(config, CHECK_TIER.other, async () => {
        running += 1;
        peak = Math.max(peak, running);
        await sleep(15);
        running -= 1;
      }),
    ),
  );
  return peak;
}

test("withCheckPermit bounds concurrency to the configured cap", async () => {
  assert.equal(await peakConcurrency({ maxConcurrentChecks: 2 }, 6), 2);
});

test("withCheckPermit calls its wait hooks only when the permit is not free", async () => {
  const cfg = { maxConcurrentChecks: 1 };
  const calls: string[] = [];
  let parkedBehind: unknown;
  const hooks = {
    waiting: () => calls.push("waiting"),
    granted: () => calls.push("granted"),
    waited: (ms: number, parked: unknown) => {
      parkedBehind = parked;
      calls.push(typeof ms === "number" && ms >= 0 ? "waited" : "bad-waited");
    },
  };
  // A free permit: no wait, no hooks.
  await withCheckPermit(cfg, CHECK_TIER.other, async () => calls.push("ran-free"), hooks);
  assert.deepEqual(calls, ["ran-free"]);
  calls.length = 0;
  // A held permit: the second caller announces its wait, then the grant, then runs.
  let releaseFirst!: () => void;
  const first = withCheckPermit(cfg, CHECK_TIER.other, () => new Promise<void>((r) => (releaseFirst = r)), undefined, "feature merge");
  await flushImmediate();
  const second = withCheckPermit(cfg, CHECK_TIER.other, async () => calls.push("ran"), hooks);
  await flushImmediate();
  assert.deepEqual(calls, ["waiting"], "parked behind the held permit");
  releaseFirst();
  await Promise.all([first, second]);
  assert.deepEqual(calls, ["waiting", "granted", "waited", "ran"]);
  assert.deepEqual(parkedBehind, { heldBy: ["feature merge"], limit: 1 });
});

test("withCheckPermit names every holder, labeled or not, to a parked caller", async () => {
  const cfg = { maxConcurrentChecks: 2 };
  let parked: unknown;
  const release: Array<() => void> = [];
  const hold = (label?: string) =>
    withCheckPermit(cfg, CHECK_TIER.other, () => new Promise<void>((r) => release.push(r)), undefined, label);
  const a = hold();
  const b = hold("main baseline");
  await flushImmediate();
  const c = withCheckPermit(cfg, CHECK_TIER.other, async () => {}, {
    waiting: () => {},
    granted: () => {},
    waited: (_ms, p) => (parked = p),
  });
  await flushImmediate();
  release[0]!();
  await Promise.all([a, c]);
  release[1]!();
  await b;
  assert.deepEqual(parked, { heldBy: ["a check", "main baseline"], limit: 2 });
  let hooked = false;
  const mark = () => (hooked = true);
  await withCheckPermit(cfg, CHECK_TIER.other, async () => {}, { waiting: mark, granted: mark, waited: mark });
  assert.equal(hooked, false);
});

test("a valid config raises the cap for the next checks", async () => {
  // The default cap is 2; three concurrent checks can only all run if the config's
  // maxConcurrentChecks was applied to the shared semaphore at acquire time.
  assert.equal(await peakConcurrency({ maxConcurrentChecks: 3 }, 3), 3);
});

test("an invalid or missing config falls back to the default cap", async () => {
  // Raise the shared cap to 3 first so the fallback (default 2) is actually observable:
  // without the fallback these three checks would all run at once.
  await withCheckPermit({ maxConcurrentChecks: 3 }, CHECK_TIER.other, async () => {});
  // Missing, sub-one, and non-integer caps must all take the default, never a value the
  // semaphore could not grant under.
  assert.equal(await peakConcurrency(undefined, 3), 2);

  await Promise.all([
    withCheckPermit({ maxConcurrentChecks: 0 }, CHECK_TIER.other, () => sleep(15)),
    withCheckPermit({ maxConcurrentChecks: 1.5 }, CHECK_TIER.other, () => sleep(15)),
    withCheckPermit({ maxConcurrentChecks: -2 }, CHECK_TIER.other, () => sleep(15)),
  ]);
});

test("a failing check still releases its permit", async () => {
  const cfg = { maxConcurrentChecks: 1 };
  await assert.rejects(
    withCheckPermit(cfg, CHECK_TIER.other, async () => {
      throw new Error("boom");
    }),
    /boom/,
  );
  // If the permit leaked, this acquire would hang forever — race it against a timeout so
  // the regression fails the test instead of hanging the suite.
  let released = false;
  await Promise.race([
    withCheckPermit(cfg, CHECK_TIER.other, async () => {
      released = true;
    }),
    sleep(1000).then(() => {
      throw new Error("permit was not released after a failing check");
    }),
  ]);
  assert.equal(released, true);
});

test("a check under an already-fired abort signal never waits for a permit, but runs on a free one", async () => {
  const cfg = { maxConcurrentChecks: 1 };
  const abort = { signal: AbortSignal.abort(), outcome: () => "aborted" };
  const calls: string[] = [];
  const hooks = { waiting: () => calls.push("waiting"), granted: () => calls.push("granted") };
  // A free permit: only the wait listens to the signal, so the check runs and reaches its own
  // verdict (review-precheck.test.ts pins the gate's two attempts under a shutdown).
  assert.equal(await withCheckPermit(cfg, CHECK_TIER.other, async () => "ran", hooks, undefined, abort), "ran");
  // No free permit: it returns the abort outcome without parking at all.
  let releaseHolder!: () => void;
  const holder = withCheckPermit(cfg, CHECK_TIER.other, () => new Promise<void>((r) => (releaseHolder = r)));
  await flushImmediate();
  assert.equal(await withCheckPermit(cfg, CHECK_TIER.other, async () => "ran", hooks, undefined, abort), "aborted");
  assert.deepEqual(calls, [], "it never parked, so no wait hooks");
  assert.equal(checkPermitSnapshot().waiting, 0, "nothing queued behind the holder");
  releaseHolder();
  await holder;
});

test("a nested withCheckPermit runs under the permit already held", async () => {
  // At a cap of 1 a non-reentrant inner call could never be granted: the only permit is
  // held by the very call waiting for it. Reentrancy is what keeps this from deadlocking.
  let innerRan = false;
  await withCheckPermit({ maxConcurrentChecks: 1 }, CHECK_TIER.other, async () => {
    await withCheckPermit({ maxConcurrentChecks: 1 }, CHECK_TIER.other, async () => {
      innerRan = true;
    });
    assert.equal(innerRan, true, "the nested call ran inside the held permit");
  });
});

test("a merge-tier waiter is granted ahead of an earlier other-tier waiter", async () => {
  // A merge-scope check runs inside the merge lock, so every check it waits behind is lock-hold
  // time for every other merge — the merge tier must jump the queue. The holder parks on a
  // test-controlled gate, not a timer: a timer can expire under load before both waiters are
  // queued, and the release then hands the permit to the only waiter present (the other-tier one) —
  // the queue-jump the test asserts on never gets a chance to happen. With the gate, the holder
  // cannot release until both waiters are parked, so the grant order is observable by construction.
  const cfg = { maxConcurrentChecks: 1 };
  const granted: string[] = [];
  let releaseHolder: () => void = () => {};
  const holderGate = new Promise<void>((r) => {
    releaseHolder = r;
  });
  const holder = withCheckPermit(cfg, CHECK_TIER.other, async () => {
    await holderGate;
    granted.push("holder");
  });
  await flushImmediate(); // holder now holds the only permit
  const other = withCheckPermit(cfg, CHECK_TIER.other, async () => {
    granted.push("other");
  });
  await flushImmediate(); // other is parked in the queue first
  const merge = withCheckPermit(cfg, CHECK_TIER.merge, async () => {
    granted.push("merge");
  });
  await flushImmediate(); // merge is parked behind it, at the better tier
  releaseHolder(); // only now can the permit change hands — both waiters are queued
  await Promise.all([holder, other, merge]);
  assert.deepEqual(granted, ["holder", "merge", "other"]);
});

test("at a cap of 1 a parked gate check does not overtake a queued merge-tier check after a merge grant", { timeout: 10_000 }, async () => {
  // A merge-tier grant advances the semaphore's cap-1 work-run count while a gate check is
  // parked. The maintenance share must stay off in the check pool: a tier-1 gate check is not
  // maintenance, and CHECK_TIER promises the merge tier leads every queued gate/baseline check.
  const one = { maxConcurrentChecks: 1 };
  const order: string[] = [];
  let releaseHolder!: () => void;
  let releaseMerge1!: () => void;
  const holderGate = new Promise<void>((r) => (releaseHolder = r));
  const merge1Gate = new Promise<void>((r) => (releaseMerge1 = r));
  const holder = withCheckPermit(one, CHECK_TIER.other, () => holderGate);
  await flushImmediate(); // holder owns the only permit
  const gate = withCheckPermit(one, CHECK_TIER.other, async () => void order.push("gate"));
  await flushImmediate(); // gate parks at tier 1
  const merge1 = withCheckPermit(one, CHECK_TIER.merge, async () => {
    await merge1Gate;
    order.push("merge1");
  });
  await flushImmediate(); // merge1 parks ahead of gate
  releaseHolder();
  await flushImmediate(); // merge1 holds the permit, advancing the work-run count
  const merge2 = withCheckPermit(one, CHECK_TIER.merge, async () => void order.push("merge2"));
  await flushImmediate(); // merge2 parks ahead of gate
  releaseMerge1();
  await Promise.all([holder, gate, merge1, merge2]);
  assert.deepEqual(order, ["merge1", "merge2", "gate"]);
});

// ── Process-wide check cap: every full suite takes one permit from a single semaphore sized by
// config.maxConcurrentChecks, so a burst of merges cannot stack suites on the host. The cap lives
// in src/concurrency/check-permit.ts; these tests drive it through runScopedBuildCheck (the checks'
// real entry point) as well as withCheckPermit directly.

const ROLE = "improve";

test("at the default cap of 2, a third concurrent check starts only after one of the first two finishes", async () => {
  const { root, wt } = buildCheckFixture();
  // The sleep keeps the first two in flight long enough that an uncapped third would start beside
  // them. Every timing below is the harness's own: each build_check event carries the run's
  // spawnedAt/settledAt, stamped as the permit holder spawns and reaps its check — not stamps the
  // check's shell writes, whose node startup a loaded host delays by seconds, so a first-wave run's
  // "start" could arrive after the other's end and misname the waiter.
  const results = await Promise.all(
    [1, 2, 3].map(() => runScopedBuildCheck(root, ROLE, "gate", wt, { check: { command: "sleep 1" } }, 30_000)),
  );
  const finishedAt = Date.now();
  for (const r of results) assert.equal(r!.outcome.status, "passed");
  const events = readEvents(root)
    .filter((ev) => ev.type === "build_check")
    .map((ev) => ({ spawnedAt: Number(ev.spawnedAt), settledAt: Number(ev.settledAt), durationMs: Number(ev.durationMs) }))
    .sort((x, y) => x.spawnedAt - y.spawnedAt);
  assert.equal(events.length, 3, "the third still runs once a permit frees");
  // The waiter is the last to spawn; it must have spawned only after a first-wave run settled.
  const [first, second, waiter] = events as [(typeof events)[0], (typeof events)[0], (typeof events)[0]];
  const firstFreed = Math.min(first.settledAt, second.settledAt);
  assert.ok(second.spawnedAt < firstFreed, "two run at once");
  assert.ok(waiter.spawnedAt >= firstFreed, "the third check waited for a permit");
  // The event prices the run, not the wait: the waiter's run began no earlier than the first
  // freed permit, so its duration fits between then and the end. A wait-inclusive duration
  // would exceed that by the whole first-wave run (≥ the 1 s sleep), however loaded the host.
  const bound = finishedAt - firstFreed;
  assert.ok(
    waiter.durationMs <= bound,
    `waiter durationMs ${waiter.durationMs} > ${bound}ms since the first permit freed — it includes the permit wait`,
  );
});

test("a check that fails or times out still releases its permit", { timeout: 30_000 }, async () => {
  // At a cap of 1 a leaked permit parks every later check forever — the test timeout is the
  // backstop that turns that hang into a failure.
  const { root, wt } = buildCheckFixture();
  const one = { maxConcurrentChecks: 1 };
  const failed = await runScopedBuildCheck(root, ROLE, "gate", wt, { ...one, check: { command: "exit 1" } }, 30_000);
  assert.equal(failed!.outcome.status, "failed");
  for (const scope of ["gate", "merge"] as const) {
    const timedOut = await runScopedBuildCheck(
      root,
      ROLE,
      scope,
      wt,
      { ...one, check: { command: "sleep 5", timeoutSeconds: 0.4 } },
      30_000,
    );
    assert.equal(timedOut!.outcome.status, scope === "gate" ? "skipped" : "failed", `${scope}: timed out`);
  }
  const passed = await runScopedBuildCheck(root, ROLE, "gate", wt, { ...one, check: { command: "true" } }, 30_000);
  assert.equal(passed!.outcome.status, "passed", "the permit came back after every failure and timeout");
});

test("a check aborted while it waits for a permit settles aborted at once and never runs (regression)", { timeout: 30_000 }, async () => {
  // A merge aborted (a user abort, a lapsed restart hand-off, a shutdown) while its check queued
  // behind a running suite used to take the permit once it freed and run its whole check anyway —
  // minutes under load for a merge that no longer existed, holding a permit the gate checks and
  // merges need (found 2026-11-01: an aborted e2e merge check ran its `sleep 60` out). The holder
  // parks on a release file the test controls, so the queued check can only settle on its abort.
  const { root, wt } = buildCheckFixture();
  const one = { maxConcurrentChecks: 1 };
  const release = path.join(root, "release-holder");
  const ran = path.join(root, "queued-check-ran");
  const holder = runScopedBuildCheck(
    root,
    ROLE,
    "gate",
    wt,
    { ...one, check: { command: `while [ ! -f '${release}' ]; do sleep 0.05; done` } },
    30_000,
  );
  try {
    await waitFor(() => checkPermitSnapshot().inUse === 1, "the holder to take the only permit", 20_000);
    const controller = new AbortController();
    const queued = runScopedBuildCheck(
      root,
      "feature",
      "gate",
      wt,
      { ...one, check: { command: `touch '${ran}'` } },
      30_000,
      undefined,
      undefined,
      undefined,
      undefined,
      controller.signal,
    );
    await waitFor(() => checkPermitSnapshot().waiting === 1, "the second check to queue for the permit", 20_000);
    controller.abort();
    assert.ok(await within(queued, 10_000), "the aborted check settles while the holder still runs");
    const r = await queued;
    assert.equal(r!.outcome.status, "skipped");
    assert.equal(r!.outcome.skipReason, "aborted");
    assert.equal(r!.outcome.run, undefined, "it never spawned");
  } finally {
    fs.writeFileSync(release, "");
  }
  assert.equal((await holder)!.outcome.status, "passed");
  // The permit the aborted wait was queued for is granted as the holder finishes, and handed
  // straight back: a later check finds the pool empty and free.
  await flushImmediate();
  assert.deepEqual(checkPermitSnapshot(), { inUse: 0, limit: 1, waiting: 0 });
  assert.ok(!fs.existsSync(ran), "the aborted check's command never ran");
});

test("the check cap resizes from each caller's live config without preempting a running check", { timeout: 10_000 }, async () => {
  const one = { maxConcurrentChecks: 1 };
  const started: string[] = [];
  let releaseA!: () => void;
  const a = withCheckPermit(one, CHECK_TIER.other, () => new Promise<void>((resolve) => (releaseA = resolve)));
  const b = withCheckPermit(one, CHECK_TIER.other, async () => void started.push("b"));
  await flushImmediate();
  assert.equal(started.length, 0, "at a cap of 1, b waits behind the running a");
  // A live edit to 2 applies at the next acquire: the parked b is admitted beside a, then c.
  const c = withCheckPermit({ maxConcurrentChecks: 2 }, CHECK_TIER.other, async () => void started.push("c"));
  await Promise.all([b, c]);
  assert.deepEqual(started, ["b", "c"]);
  // Shrinking back to 1 never preempts a: the next check waits until a finishes.
  const d = withCheckPermit(one, CHECK_TIER.other, async () => void started.push("d"));
  await flushImmediate();
  assert.deepEqual(started, ["b", "c"], "a shrink caps new grants while a still runs");
  releaseA();
  await Promise.all([a, d]);
  assert.deepEqual(started, ["b", "c", "d"]);
});

test("a queued merge-scope check is granted the next permit ahead of queued gate checks", { timeout: 10_000 }, async () => {
  // A merge's check runs inside the merge lock, so every check it waited behind would be lock-hold
  // time for every other merge.
  const one = { maxConcurrentChecks: 1 };
  const order: string[] = [];
  let release!: () => void;
  const held = withCheckPermit(one, CHECK_TIER.other, () => new Promise<void>((resolve) => (release = resolve)));
  const gate = withCheckPermit(one, CHECK_TIER.other, async () => void order.push("gate"));
  const mergeCheck = withCheckPermit(one, CHECK_TIER.merge, async () => void order.push("mergeCheck"));
  await flushImmediate();
  release();
  await Promise.all([held, gate, mergeCheck]);
  assert.deepEqual(order, ["mergeCheck", "gate"]);
});

test("at a cap of 3 a merge-scope check is granted ahead of earlier-queued gate checks", { timeout: 10_000 }, async () => {
  // The plan's audit scenario (plans/check-permit-priority.md): 3 permits held, gate checks queued
  // behind them, then a merge-scope check arrives. It runs inside the merge lock, so it takes a
  // freed permit ahead of every earlier-queued gate check; the gates keep FIFO among themselves.
  // A granted check that finishes immediately releases, handing its permit to the next waiter, so
  // the order they all finish in still shows the merge jumped the queue (without priority, FIFO
  // would finish gate1, gate2, then merge).
  const cfg = { maxConcurrentChecks: 3 };
  const order: string[] = [];
  const release: Array<() => void> = [];
  const held = Array.from({ length: 3 }, () =>
    withCheckPermit(cfg, CHECK_TIER.other, () => new Promise<void>((resolve) => release.push(resolve))),
  );
  const gate1 = withCheckPermit(cfg, CHECK_TIER.other, async () => void order.push("gate1"));
  await flushImmediate(); // gate1 parks behind the three holders
  const gate2 = withCheckPermit(cfg, CHECK_TIER.other, async () => void order.push("gate2"));
  const mergeCheck = withCheckPermit(cfg, CHECK_TIER.merge, async () => void order.push("merge"));
  // The merge parked ahead of gate1/gate2, at the better tier.
  release.shift()!();
  release.shift()!();
  release.shift()!();
  await Promise.all([...held, gate1, gate2, mergeCheck]);
  assert.deepEqual(order, ["merge", "gate1", "gate2"]);
});

test("a check-permit request from inside a held permit runs under it instead of deadlocking", { timeout: 10_000 }, async () => {
  // At a cap of 1 a second wait from the holder could never be granted — its own holder is the
  // one blocking it. No call path nests today; this pins that a future one cannot wedge checks.
  const one = { maxConcurrentChecks: 1 };
  const inner = await withCheckPermit(one, CHECK_TIER.merge, () =>
    withCheckPermit(one, CHECK_TIER.other, async () => "nested"),
  );
  assert.equal(inner, "nested");
  // And the outer permit came back: a fresh request is granted at once.
  assert.equal(await withCheckPermit(one, CHECK_TIER.other, async () => "after"), "after");
});

test("checkPermitSnapshot reports the checks holding a permit and the checks waiting for one", async () => {
  const cfg = { maxConcurrentChecks: 1 };
  let releaseFirst!: () => void;
  const first = withCheckPermit(cfg, CHECK_TIER.other, () => new Promise<void>((r) => (releaseFirst = r)));
  await flushImmediate();
  const second = withCheckPermit(cfg, CHECK_TIER.other, async () => {});
  await flushImmediate();
  assert.deepEqual(checkPermitSnapshot(), { inUse: 1, limit: 1, waiting: 1 });
  releaseFirst();
  await Promise.all([first, second]);
  const after = checkPermitSnapshot();
  assert.equal(after.inUse, 0);
  assert.equal(after.waiting, 0);
});
