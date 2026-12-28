import { flushImmediate, sleep } from "./helpers/wait.js";
import test from "node:test";
import assert from "node:assert/strict";
import { Semaphore, maintenanceFloorCount } from "../src/concurrency/semaphore.js";

test("semaphore bounds concurrency", async () => {
  const sem = new Semaphore(2);
  let running = 0;
  let peak = 0;
  const tasks = Array.from({ length: 6 }, async () => {
    await sem.acquire(0);
    running += 1;
    peak = Math.max(peak, running);
    await sleep(20);
    running -= 1;
    sem.release();
  });
  await Promise.all(tasks);
  assert.equal(peak, 2);
  assert.equal(running, 0);
});

test("release wakes waiters in FIFO order", async () => {
  // The orchestrator relies on this: fairOrder queues eligible roles by priority, and the
  // semaphore's wake order is what actually hands out freed slots. LIFO (pop instead of
  // shift) would let a role that keeps re-queueing every poll beat roles waiting longer.
  const sem = new Semaphore(1);
  await sem.acquire(0); // hold the only slot so everything below queues
  const order: string[] = [];
  for (const name of ["a", "b", "c"]) {
    void sem.acquire(0).then(() => order.push(name));
  }
  await flushImmediate(); // all three are now queued, in this order
  assert.deepEqual(order, [], "nothing runs while the slot is held");
  assert.equal(sem.waiting, 3, "every queued acquirer is counted as waiting");

  sem.release();
  await flushImmediate();
  assert.deepEqual(order, ["a"], "first release wakes the first waiter");

  sem.release();
  await flushImmediate();
  assert.deepEqual(order, ["a", "b"]);

  sem.release();
  await flushImmediate();
  assert.deepEqual(order, ["a", "b", "c"], "waiters run in queue order");
  assert.equal(sem.waiting, 0, "a woken waiter no longer counts as waiting");
});

test("capacity fully restores after a burst: no slot leak", async () => {
  // Five tasks through two slots means the last releases happen with NO waiters queued,
  // exercising release()'s capacity-restore branch. If that branch leaked a slot, the
  // post-burst acquires would hang — each is raced against a timeout so a regression fails
  // the test instead of hanging it (node --test has no per-test default timeout).
  const sem = new Semaphore(2);
  const tasks = Array.from({ length: 5 }, async () => {
    await sem.acquire(0);
    await sleep(10);
    sem.release();
  });
  await Promise.all(tasks);

  for (let i = 1; i <= 2; i++) {
    const got = await Promise.race([
      sem.acquire(0).then(() => true),
      new Promise((r) => setTimeout(() => r(false), 200)),
    ]);
    assert.ok(got, `post-burst acquire ${i} hung: a slot leaked`);
    sem.release();
  }
});

// --- Live capacity changes (setCapacity — a mid-run tumwater.json edit) ---

test("growing capacity wakes queued acquirers up to the new headroom, never beyond it", async () => {
  const sem = new Semaphore(2);
  await sem.acquire(0); // holder A (this test)
  await sem.acquire(0); // holder B — at capacity
  let holders = 2;
  let peak = 2;
  const woken: number[] = [];
  for (let i = 0; i < 4; i++) {
    void sem.acquire(0).then(() => {
      holders += 1;
      peak = Math.max(peak, holders);
      woken.push(i);
    });
  }
  await flushImmediate(); // all four queued — no headroom at capacity 2
  assert.deepEqual(woken, [], "nothing proceeds while at capacity");

  sem.setCapacity(5); // new headroom is 3 → wakes exactly three of the four waiters
  await flushImmediate();
  assert.deepEqual(woken, [0, 1, 2], "one permit per woken waiter, bounded by the new headroom");
  assert.equal(holders, 5);
  assert.equal(peak, 5, "never more than capacity hold permits at once");

  // The fourth waiter still queues; a release hands it the freed permit.
  holders -= 1;
  sem.release();
  await flushImmediate();
  assert.deepEqual(woken, [0, 1, 2, 3], "the last waiter wakes on the next release");
});

test("shrinking below current in-use admits no new work until releases drain under the cap", async () => {
  const sem = new Semaphore(2);
  await sem.acquire(0); // holder A (this test)
  await sem.acquire(0); // holder B — at capacity, both in flight
  let lateArriverRan = false;
  void sem.acquire(0).then(() => (lateArriverRan = true)); // queues: no headroom
  await flushImmediate();

  sem.setCapacity(1); // shrink below the two in-flight holders
  assert.equal(lateArriverRan, false, "a pure shrink wakes nothing");

  // First release brings in-use to 1 — still AT the cap, so no new grant yet. In-flight work
  // is never preempted; it simply drains.
  sem.release();
  await flushImmediate();
  assert.equal(lateArriverRan, false, "no new acquire while in-use sits at the shrunken cap");

  // Second release brings in-use to 0 < 1: now the queued acquire may proceed.
  sem.release();
  await flushImmediate();
  assert.equal(lateArriverRan, true, "a release that drains under the cap admits the waiter");
});

test("release hands a permit straight to a queued waiter without double-granting", async () => {
  const sem = new Semaphore(1);
  await sem.acquire(0); // hold the only slot
  let wokenCount = 0;
  void sem.acquire(0).then(() => (wokenCount += 1));
  void sem.acquire(0).then(() => (wokenCount += 1));
  await flushImmediate();

  sem.release(); // must wake exactly ONE waiter, not both
  await flushImmediate();
  assert.equal(wokenCount, 1, "one release wakes one waiter");

  sem.release();
  await flushImmediate();
  assert.equal(wokenCount, 2, "the second release wakes the second waiter");
});

test("repeated grow/shrink cycles leak no permits and starve no waiter", async () => {
  const sem = new Semaphore(1);
  for (let cycle = 0; cycle < 5; cycle++) {
    const cap = cycle % 2 === 0 ? 3 : 1; // alternate grow and shrink
    sem.setCapacity(cap);

    // Fill to the current capacity.
    for (let i = 0; i < cap; i++) await sem.acquire(0);

    // Queue a waiter: no grant while at full capacity.
    let waiterRan = false;
    void sem.acquire(0).then(() => (waiterRan = true));
    await flushImmediate();
    assert.equal(waiterRan, false, `cycle ${cycle}: nothing proceeds at full capacity`);

    if (cap === 1) {
      // Grow: the queued waiter is admitted immediately.
      sem.setCapacity(2);
      await flushImmediate();
      assert.equal(waiterRan, true, "the grow wakes the queued waiter");
      for (let i = 0; i < 2; i++) sem.release(); // drain both holders
    } else {
      // Shrink below in-use: no new grant until releases drain under the cap.
      sem.setCapacity(1);
      for (let i = 0; i < cap - 1; i++) {
        sem.release();
        await flushImmediate();
        assert.equal(waiterRan, false, `cycle ${cycle}: still at/over the shrunken cap`);
      }
      sem.release(); // final release drains under the cap → admits the waiter
      await flushImmediate();
      assert.equal(waiterRan, true, "draining under the shrunken cap admits the waiter");
      sem.release(); // the waiter's own permit
    }
  }

  // Fully drained after five cycles: no leaked permits (a leak would hang this acquire).
  const got = await Promise.race([
    sem.acquire(0).then(() => true),
    new Promise((r) => setTimeout(() => r(false), 200)),
  ]);
  assert.ok(got, "post-cycle acquire hung: a permit leaked");
});

// --- Tier-ordered waiting (BUGS.md 2026-09-12: cross-poll slot inversion) ---

test("a lower-tier arrival jumps ahead of parked higher-tier waiters, FIFO within a tier", async () => {
  // The orchestrator passes roleTier so the documented "work roles ahead of maintenance"
  // order holds for runs WAITING on a slot across polls, not just within one kickoff batch.
  const sem = new Semaphore(1);
  await sem.acquire(1); // holder: the only slot is busy
  const order: string[] = [];
  // Snapshot before asserting: node:assert/strict's deepEqual carries an `asserts actual is T`
  // signature, which would narrow `order` to the asserted literal and reject later pushes.
  const snap = () => [...order];

  void sem.acquire(1).then(() => order.push("maint-early")); // parked in an earlier poll
  await flushImmediate();
  void sem.acquire(0).then(() => order.push("work-late")); // work role becomes due later
  await flushImmediate();
  assert.deepEqual(snap(), [], "nothing runs while the slot is held");

  sem.release();
  await flushImmediate();
  assert.deepEqual(
    snap(),
    ["work-late"],
    "the tier-0 arrival jumps ahead of the parked tier-1 waiter",
  );

  // The jumped-over maintenance waiter still gets its turn — and a same-tier arrival parks
  // BEHIND it (stable FIFO within a tier), not in front.
  void sem.acquire(1).then(() => order.push("maint-late"));
  await flushImmediate();
  sem.release();
  await flushImmediate();
  assert.deepEqual(snap(), ["work-late", "maint-early"], "the jumped-over waiter runs next");

  sem.release();
  await flushImmediate();
  assert.deepEqual(
    snap(),
    ["work-late", "maint-early", "maint-late"],
    "same-tier waiters stay FIFO",
  );
});

test("tier ordering never starves a higher tier: once no lower-tier waiter is parked, it drains FIFO", async () => {
  // A work role that keeps re-queueing every poll must not wedge the maintenance queue
  // forever — while its arrival holds the slot nothing else runs, but once it finishes and
  // no lower-tier waiter is parked, releases go to the oldest higher-tier waiters in order.
  const sem = new Semaphore(1);
  await sem.acquire(0); // holder (this test)
  const order: string[] = [];
  const snap = () => [...order]; // see the sibling test for why not a bare `order`

  void sem.acquire(1).then(() => order.push("maint-1"));
  void sem.acquire(1).then(() => order.push("maint-2"));
  await flushImmediate();

  // A tier-0 arrival jumps ahead of both parked maintenance waiters.
  const late = (async () => {
    await sem.acquire(0);
    order.push("work"); // holds the slot for the rest of this test
  })();
  await flushImmediate();
  assert.deepEqual(snap(), [], "the tier-0 arrival is still parked while the holder keeps its slot");

  sem.release(); // hands the slot to the queue head: the tier-0 arrival
  await late;
  await flushImmediate();
  assert.deepEqual(snap(), ["work"], "tier 0 ran first, ahead of both maintenance waiters");

  // No lower-tier waiter is parked now: the maintenance waiters drain in FIFO order.
  sem.release(); // work's slot frees up
  await flushImmediate();
  assert.deepEqual(snap(), ["work", "maint-1"]);
  sem.release();
  await flushImmediate();
  assert.deepEqual(
    snap(),
    ["work", "maint-1", "maint-2"],
    "higher tier drains FIFO once unblocked",
  );
});

test("a reserve keeps a permit free for a work acquirer while maintenance sits at its cap", async () => {
  const sem = new Semaphore(6);
  for (let i = 0; i < 4; i++) await sem.acquire(1); // four maintenance permit holders
  sem.setReserve(2);
  let maintenanceGranted = false;
  void sem.acquire(1).then(() => {
    maintenanceGranted = true;
  });
  await flushImmediate();
  assert.equal(maintenanceGranted, false, "the fifth maintenance acquirer is held by the reserve");
  assert.equal(sem.waiting, 1);
  // The work tier ignores the reserve and takes the permit at once, no queue wait.
  let workGranted = false;
  void sem.acquire(0).then(() => {
    workGranted = true;
  });
  await flushImmediate();
  assert.equal(workGranted, true, "a work acquirer takes the reserved permit at once");
  assert.equal(sem.waiting, 1, "the parked maintenance waiter is still waiting");
});

test("lowering the reserve admits a parked maintenance waiter", async () => {
  const sem = new Semaphore(2);
  await sem.acquire(1);
  sem.setReserve(1);
  let granted = false;
  void sem.acquire(1).then(() => {
    granted = true;
  });
  await flushImmediate();
  assert.equal(granted, false, "the reserve withholds the second permit");
  sem.setReserve(0);
  await flushImmediate();
  assert.equal(granted, true, "the freed reserve admits the parked maintenance waiter");
});

test("the verify and merge tiers ignore the reserve", async () => {
  const sem = new Semaphore(2);
  await sem.acquire(1);
  await sem.acquire(1); // capacity full
  sem.setReserve(1);
  sem.release(); // one permit free, but a reserve of 1 would withhold it from tier >= 1
  let verifyGranted = false;
  void sem.acquire(-1).then(() => {
    verifyGranted = true;
  });
  await flushImmediate();
  assert.equal(verifyGranted, true, "a negative-tier (verify/merge) acquirer is never held by the reserve");
});

test("canLeaseAtOnce reports false when the floor's waiter, a queued tier, or the reserve takes the headroom", async () => {
  // merge-drain's waiting hook fires on false: it must agree with acquireLease's own decision.
  // Three ways a lease would park, each from the module's contract, on fresh semaphores.

  // The reserve: cap 2 with one work holder leaves one free permit, and the reserve withholds
  // it from tier >= 1 — a maintenance arrival parks, a work arrival takes it at once.
  const reserved = new Semaphore(2);
  reserved.setReserve(1);
  const workHolder = await reserved.acquireLease(0);
  assert.equal(reserved.canLeaseAtOnce(1), false, "in-use == capacity - reserve: tier 1 has no headroom");
  assert.equal(reserved.canLeaseAtOnce(0), true, "and the reserve never withholds from a work arrival");
  workHolder.release();

  // A queued tier: the same state plus a tier-1 waiter already parked. A fresh tier-1 arrival
  // queues behind it (its tier is not greater), and the headroom is gone — it would park too.
  const queued = new Semaphore(2);
  queued.setReserve(1);
  const holder = await queued.acquireLease(0);
  let maintGranted = false;
  const maint = queued.acquireLease(1).then((lease) => {
    maintGranted = true;
    return lease;
  });
  await flushImmediate();
  assert.equal(maintGranted, false, "the first maintenance waiter parks behind the reserve");
  assert.equal(queued.canLeaseAtOnce(1), false, "a second tier-1 arrival queues behind it with no headroom left");
  holder.release();
  (await maint).release();

  // The floor: cap 1 with the floor open. A work holder owns the only permit and a tier-1
  // waiter parks, so the floor's waiter leads — the first free permit is its, and a work
  // arrival would queue behind it rather than take a permit at once.
  const floored = new Semaphore(1);
  floored.setFloor(1);
  const owner = await floored.acquireLease(0);
  const floorWaiter = floored.acquireLease(1);
  await flushImmediate();
  assert.equal(floored.canLeaseAtOnce(0), false, "the floor's waiter takes the next permit ahead of a work arrival");
  owner.release();
  (await floorWaiter).release();
  assert.equal(floored.waiting, 0, "every parked waiter drained");
});

// --- Tier order and the snapshot's live wait view (the two-hour age bound that used to sit
// here was subtracted: PLANS.md 2026-12-19, the floor covers what it decided) ---

test("snapshot publishes each live waiter's tier and age, then clears it when admitted", async () => {
  let clock = 1_000;
  const sem = new Semaphore(1, { now: () => clock });
  const holder = await sem.acquireLease(0);
  const waiter = sem.acquireLease(1);
  await flushImmediate();

  clock = 4_000;
  assert.deepEqual(sem.snapshot().waiting, [{ tier: 1, waitingMs: 3_000 }], "the parked tier and its age");

  clock = 12_000; // age no longer promotes a tier: the snapshot reports the tier asked for
  assert.deepEqual(sem.snapshot().waiting, [{ tier: 1, waitingMs: 11_000 }], "an aged waiter reports its own tier");

  holder.release();
  const admitted = await waiter;
  assert.deepEqual(sem.snapshot().waiting, [], "an admitted waiter leaves the published list");
  admitted.release();
});

test("a tier-1 waiter is passed over by a fresh tier-0 arrival no matter how long it parks (floor 0)", async () => {
  // The age bound is gone and the floor is 0, so tier order is all there is: a tier-0 arrival
  // queues ahead of a tier-1 waiter parked for any length of time, and the tier-1 waiter is
  // granted only when no tier-0 waiter is parked.
  let clock = 0;
  const sem = new Semaphore(1, { now: () => clock });
  const order: string[] = [];
  const snap = () => [...order];
  await sem.acquire(0); // holder
  void sem.acquire(1).then(() => order.push("maint"));
  await flushImmediate();
  clock = 20_000; // a long park: age no longer promotes the tier-1 waiter
  void sem.acquire(0).then(() => order.push("work"));
  await flushImmediate();
  assert.deepEqual(snap(), [], "nothing runs while the holder keeps the slot");

  sem.release();
  await flushImmediate();
  assert.deepEqual(snap(), ["work"], "a fresh tier-0 arrival jumps ahead of the tier-1 waiter");
  sem.release();
  await flushImmediate();
  assert.deepEqual(snap(), ["work", "maint"], "with no tier-0 waiter parked, the tier-1 waiter is granted");
});


// --- Pause/resume (part 5i/6): a lease hands its team permit back for an idle wait ---

test("a paused lease hands its permit to a parked waiter, and resume queues for the next free one", async () => {
  const sem = new Semaphore(1);
  const holder = await sem.acquireLease(0);
  let waiterGranted = false;
  const waiter = sem.acquireLease(0).then((l) => {
    waiterGranted = true;
    return l;
  });
  await flushImmediate();
  assert.equal(waiterGranted, false, "the waiter parks while the holder holds the only permit");

  holder.pause();
  const parked = await waiter;
  assert.equal(waiterGranted, true, "pause hands the team permit to the waiter");
  assert.equal(sem.snapshot().inUse, 1, "the waiter now holds the permit");

  let resumed = false;
  const resume = holder.resume().then(() => (resumed = true));
  await flushImmediate();
  assert.equal(resumed, false, "resume waits like any admission waiter while the permit is taken");
  parked.release();
  await resume;
  assert.equal(sem.snapshot().inUse, 1, "the holder has it back");
  holder.release();
  assert.equal(sem.snapshot().inUse, 0);
});

test("releasing a paused lease, or one whose resume is still queued, owes nothing", async () => {
  const sem = new Semaphore(1);
  const idle = await sem.acquireLease(0);
  idle.pause();
  idle.pause(); // a second pause is a no-op, never a second give-back
  idle.release();
  assert.equal(sem.snapshot().inUse, 0, "a paused lease held nothing to free");

  const holder = await sem.acquireLease(0);
  holder.pause();
  const other = await sem.acquireLease(0);
  let resumed = false;
  const resume = holder.resume().then(() => (resumed = true));
  await flushImmediate();
  holder.release(); // the aborted verification's finally, while its resume is queued
  await resume;
  assert.equal(resumed, true, "the cancelled resume settles");
  assert.equal(sem.waiting, 0, "and leaves the queue");
  other.release();
  assert.equal(sem.snapshot().inUse, 0, "no count goes negative or leaks");
  await holder.resume(); // a released lease never takes a permit back
  assert.equal(sem.snapshot().inUse, 0);
});

// --- Maintenance permit floor (PLANS.md 2026-11-19: work runs hold every permit for hours and
// maintenance roles wait behind them; the two-hour age bound proved not enough — subtracted
// 2026-12-19, the floor bounds a maintenance wait by the next release) ---

test("the maintenance floor hands the next free permit to the parked maintenance waiter ahead of a parked work waiter", async () => {
  // Cap 3, floor 1: three work holders fill the team; a maintenance waiter and then a work
  // waiter park; the one freed permit goes to maintenance, and the work waiter stays parked.
  const sem = new Semaphore(3);
  sem.setFloor(1);
  const order: string[] = [];
  const snap = () => [...order];
  const a = await sem.acquireLease(0);
  const b = await sem.acquireLease(0);
  const c = await sem.acquireLease(0); // at capacity
  const maint = sem.acquireLease(1).then((lease) => {
    order.push("maint");
    return lease;
  });
  await flushImmediate();
  const work = sem.acquireLease(0).then((lease) => {
    order.push("work");
    return lease;
  });
  await flushImmediate();
  assert.deepEqual(snap(), [], "nothing runs while all three permits are held");
  assert.equal(sem.waiting, 2, "both waiters parked");

  a.release(); // the one freed permit: the floor gives it to maintenance, not to the queue head
  await flushImmediate();
  assert.deepEqual(snap(), ["maint"], "the floor waiter takes the next free permit ahead of work");
  assert.equal(sem.waiting, 1, "the work waiter is still parked — the floor admits one");

  (await maint).release();
  await flushImmediate();
  assert.deepEqual(snap(), ["maint", "work"], "work takes the permit maintenance gave back");
  (await work).release();
  b.release();
  c.release();
  assert.equal(sem.snapshot().inUse, 0, "every lease gave its permit back");
});

test("a held maintenance permit fills the floor, so the next free one goes to the work waiter", async () => {
  // The same shape with one maintenance lease already held: the floor is filled, so ordering is
  // exactly the old tier-then-FIFO order and the work waiter wins.
  const sem = new Semaphore(3);
  sem.setFloor(1);
  const order: string[] = [];
  const snap = () => [...order];
  const a = await sem.acquireLease(0);
  const b = await sem.acquireLease(0);
  const maintHeld = await sem.acquireLease(1); // fills the floor
  const maint2 = sem.acquireLease(1).then((lease) => {
    order.push("maint2");
    return lease;
  });
  await flushImmediate();
  const work = sem.acquireLease(0).then((lease) => {
    order.push("work");
    return lease;
  });
  await flushImmediate();
  assert.deepEqual(snap(), [], "nothing runs at capacity");

  a.release();
  await flushImmediate();
  assert.deepEqual(snap(), ["work"], "maintenance already holds the floor, so work takes the freed permit");

  (await work).release();
  await flushImmediate();
  assert.deepEqual(snap(), ["work", "maint2"], "the parked maintenance waiter takes the next one");
  (await maint2).release();
  maintHeld.release();
  b.release();
  assert.equal(sem.snapshot().inUse, 0);
});

test("the floor grants through the reserve, and the reserve still withholds a second maintenance waiter", async () => {
  // Reserve 1, floor 1, cap 3: two work holders leave one permit, reserved for work. The open
  // floor admits a maintenance arrival through the reserve at once — a free permit never sits
  // idle while the floor waiter parks — and once the floor is filled the reserve applies again.
  const sem = new Semaphore(3);
  sem.setFloor(1);
  sem.setReserve(1);
  const w1 = await sem.acquireLease(0);
  const w2 = await sem.acquireLease(0); // in-use 2 == capacity - reserve: no tier-1 headroom
  assert.equal(sem.canLeaseAtOnce(1), true, "the open floor admits a maintenance arrival through the reserve");
  const maint = await sem.acquireLease(1); // resolves at once: the floor ignores the reserve
  assert.equal(sem.snapshot().inUse, 3, "the floor took the reserved permit");
  maint.pause(); // the floor reopens with only the reserved permit free
  await maint.resume(); // resolves at once: a resume takes the floor through the reserve too
  assert.equal(sem.snapshot().inUse, 3, "the resumed lease took the reserved permit back");

  w1.release(); // one permit free again, and maintenance now holds the floor
  let secondGranted = false;
  const second = sem.acquireLease(1).then((lease) => {
    secondGranted = true;
    return lease;
  });
  await flushImmediate();
  assert.equal(secondGranted, false, "the filled floor leaves the reserve withholding the second waiter");
  assert.equal(sem.canLeaseAtOnce(0), true, "a work arrival still finds the reserved permit");

  maint.release(); // the floor reopens, and the second waiter takes the freed permit
  await flushImmediate();
  assert.equal(secondGranted, true, "the reopened floor admits the parked maintenance waiter");
  (await second).release();
  w2.release();
  assert.equal(sem.snapshot().inUse, 0, "no permit leaked through the floor grant");
});

test("a filled floor leaves the reserve in force against a later maintenance waiter", async () => {
  // Reserve 1, floor 1, cap 2: maintenance already holds its one floor permit, so a second
  // maintenance waiter is withheld while a work acquirer takes the free permit at once.
  const sem = new Semaphore(2);
  sem.setFloor(1);
  sem.setReserve(1);
  const maintHeld = await sem.acquireLease(1); // fills the floor: in-use 1 == capacity - reserve
  let secondGranted = false;
  const second = sem.acquireLease(1).then((lease) => {
    secondGranted = true;
    return lease;
  });
  await flushImmediate();
  assert.equal(secondGranted, false, "the floor is filled, so the reserve still withholds the second waiter");
  let workGranted = false;
  const work = sem.acquireLease(0).then((lease) => {
    workGranted = true;
    return lease;
  });
  await flushImmediate();
  assert.equal(workGranted, true, "work still takes the reserved permit at once");
  assert.equal(secondGranted, false, "and the second maintenance waiter stays parked behind it");
  (await work).release();
  await flushImmediate();
  assert.equal(secondGranted, false, "a work release still leaves the filled floor and the reserve");
  maintHeld.release(); // frees the floor's permit
  await flushImmediate();
  assert.equal(secondGranted, true, "the freed floor permit goes to the parked maintenance waiter");
  (await second).release();
  assert.equal(sem.snapshot().inUse, 0, "every lease gave its permit back");
});

test("a parked verify-tier waiter is granted ahead of the floor waiter", async () => {
  // A red-main heal or a landing never waits behind the floor: the negative tier leads it.
  const sem = new Semaphore(1);
  sem.setFloor(1);
  const order: string[] = [];
  const snap = () => [...order];
  const holder = await sem.acquireLease(0); // the only permit
  const maint = sem.acquireLease(1).then((lease) => {
    order.push("maint");
    return lease;
  });
  await flushImmediate();
  const verify = sem.acquireLease(-1).then((lease) => {
    order.push("verify");
    return lease;
  });
  await flushImmediate();
  assert.equal(sem.waiting, 2, "both parked, the verify-tier waiter at the queue head");

  holder.release();
  await flushImmediate();
  assert.deepEqual(snap(), ["verify"], "the verify tier is granted before the floor waiter");
  (await verify).release();
  await flushImmediate();
  assert.deepEqual(snap(), ["verify", "maint"], "then the floor waiter takes the next permit");
  (await maint).release();
  assert.equal(sem.snapshot().inUse, 0);
});

test("pause drops the floor's maintenance count and resume restores it, exactly", async () => {
  // Cap 2, floor 1. The count the floor compares against follows a maintenance lease's permit:
  // pausing one opens the floor again (its waiter beats a parked work waiter), a second pause is
  // a no-op, the resumed lease refills the floor, a work release leaves the count alone, and the
  // tier-1 release reopens the floor.
  let clock = 0;
  const sem = new Semaphore(2, { now: () => clock });
  sem.setFloor(1);
  const order: string[] = [];
  const snap = () => [...order];
  const maintLease = await sem.acquireLease(1); // fills the floor: maintenanceInUse 1
  const work = await sem.acquireLease(0); // at capacity
  const maint2 = sem.acquireLease(1).then((lease) => {
    order.push("maint2");
    return lease;
  });
  await flushImmediate();
  clock = 1_000;
  const work2 = sem.acquireLease(0).then((lease) => {
    order.push("work2");
    return lease;
  });
  await flushImmediate();
  assert.deepEqual(snap(), [], "the floor is filled, so both waiters park");

  maintLease.pause(); // hands its permit back and opens the floor again
  maintLease.pause(); // a second pause is a no-op, never a second give-back
  await flushImmediate();
  assert.deepEqual(snap(), ["maint2"], "the opened floor beats the parked work waiter");
  assert.equal(sem.snapshot().inUse, 2, "one permit back, one permit granted");

  (await maint2).release(); // a maintenance release: the count drops, the queue head takes it
  await flushImmediate();
  assert.deepEqual(snap(), ["maint2", "work2"], "work takes the freed permit");

  const resume = maintLease.resume(); // re-admits at tier 1, so it must park
  await flushImmediate();
  assert.equal(sem.waiting, 1, "the resume queues like any admission waiter");
  await maintLease.resume(); // a second resume while queued is a no-op, never a second waiter
  assert.equal(sem.waiting, 1, "and leaves exactly one waiter parked");
  work.release();
  await resume;
  assert.equal(sem.snapshot().inUse, 2, "the resumed lease took its permit back at tier 1");

  clock = 2_000;
  const maint3 = sem.acquireLease(1).then((lease) => {
    order.push("maint3");
    return lease;
  });
  await flushImmediate();
  const work3 = sem.acquireLease(0).then((lease) => {
    order.push("work3");
    return lease;
  });
  await flushImmediate();
  assert.deepEqual(snap(), ["maint2", "work2"], "the resumed lease refills the floor: both park");

  (await work2).release(); // a work release must leave the maintenance count alone
  await flushImmediate();
  assert.deepEqual(
    snap(),
    ["maint2", "work2", "work3"],
    "the floor stays filled, so the queue head (work) wins over the maintenance waiter",
  );

  maintLease.release(); // the tier-1 release drops the count and reopens the floor
  await flushImmediate();
  assert.deepEqual(snap(), ["maint2", "work2", "work3", "maint3"], "the floor admits the maintenance waiter");
  (await maint3).release();
  (await work3).release();
  assert.equal(sem.snapshot().inUse, 0, "no count went negative or leaked");
});

test("the floor gives the next permit to the maintenance waiter that parked first, not the queue head", async () => {
  // A waiter's queue position is fixed when it inserts, so the longest-parked tier >= 1 waiter is
  // not the deepest one: a tier-2 waiter parked first sits behind a later tier-1 arrival, and the
  // floor must scan for it.
  let clock = 0;
  const sem = new Semaphore(1, { now: () => clock });
  sem.setFloor(1);
  const order: string[] = [];
  const snap = () => [...order];
  const holder = await sem.acquireLease(0); // the only permit
  const first = sem.acquireLease(2).then((lease) => {
    order.push("first");
    return lease;
  });
  await flushImmediate();
  clock = 5_000; // parked later, and its tier sorts ahead of the first
  const second = sem.acquireLease(1).then((lease) => {
    order.push("second");
    return lease;
  });
  await flushImmediate();

  holder.release();
  await flushImmediate();
  assert.deepEqual(snap(), ["first"], "the longest-parked maintenance waiter is the floor waiter");
  (await first).release();
  await flushImmediate();
  assert.deepEqual(snap(), ["first", "second"], "the next freed permit goes by tier order again");
  (await second).release();
  assert.equal(sem.snapshot().inUse, 0);
});

test("floor 0 keeps the old order: a fresh work arrival still jumps ahead of a young maintenance waiter", async () => {
  // The default floor is 0, so every pre-floor ordering rule is unchanged.
  const sem = new Semaphore(1);
  const order: string[] = [];
  const snap = () => [...order];
  const holder = await sem.acquireLease(0);
  const maint = sem.acquireLease(1).then((lease) => {
    order.push("maint");
    return lease;
  });
  await flushImmediate();
  const work = sem.acquireLease(0).then((lease) => {
    order.push("work");
    return lease;
  });
  await flushImmediate();
  holder.release();
  await flushImmediate();
  assert.deepEqual(snap(), ["work"], "no floor: the queue head (the work arrival) wins");
  (await work).release();
  await flushImmediate();
  assert.deepEqual(snap(), ["work", "maint"]);
  (await maint).release();
});

test("at cap 1 a parked tier-1 waiter is granted after a bounded run of work grants", async () => {
  // At cap 1 the floor is 0, so tier order alone would let a fresh tier-0 arrival jump ahead of
  // a parked tier-1 waiter on every release. The bounded share gives maintenance the next free
  // permit after one work run in a row.
  const sem = new Semaphore(1);
  const order: string[] = [];
  const snap = () => [...order];
  const holder = await sem.acquireLease(0); // the only permit
  const maint = sem.acquireLease(1).then((lease) => {
    order.push("maint");
    return lease;
  });
  await flushImmediate();
  const work0 = sem.acquireLease(0).then((lease) => {
    order.push("work0");
    return lease;
  });
  await flushImmediate();

  holder.release(); // first free permit: work runs ahead of the parked maintenance waiter
  await flushImmediate();
  assert.deepEqual(snap(), ["work0"], "the fresh tier-0 arrival takes the first permit");

  const work1 = sem.acquireLease(0).then((lease) => {
    order.push("work1");
    return lease;
  });
  await flushImmediate();
  (await work0).release(); // a second fresh tier-0 arrival is parked, but the share is due
  await flushImmediate();
  assert.deepEqual(snap(), ["work0", "maint"], "the parked tier-1 waiter is granted within the bounded share");

  (await maint).release();
  await flushImmediate();
  assert.deepEqual(snap(), ["work0", "maint", "work1"], "the waiting work run takes the permit maintenance gave back");
  (await work1).release();
  assert.equal(sem.snapshot().inUse, 0, "every lease gave its permit back");
});

test("at cap 1 back-to-back maintenance waiters do not starve tier-0 work", async () => {
  // After maintenance takes its bounded share, the work-run count resets, so a parked work
  // waiter wins the next permit even while another maintenance waiter is queued.
  const sem = new Semaphore(1);
  const order: string[] = [];
  const snap = () => [...order];
  await sem.acquire(0); // holder
  void sem.acquire(1).then(() => order.push("maint1"));
  await flushImmediate();
  void sem.acquire(0).then(() => order.push("work1"));
  await flushImmediate();

  sem.release(); // work1 runs first, advancing the work-run count to the share bound
  await flushImmediate();
  assert.deepEqual(snap(), ["work1"], "work takes the first permit");

  void sem.acquire(1).then(() => order.push("maint2"));
  await flushImmediate();
  sem.release(); // the share is due: maint1 runs, resetting the work-run count
  await flushImmediate();
  assert.deepEqual(snap(), ["work1", "maint1"], "the share grants the longest-parked maintenance waiter");

  void sem.acquire(0).then(() => order.push("work2"));
  await flushImmediate();
  sem.release(); // maint2 is parked too, but the reset count lets work2 take the permit
  await flushImmediate();
  assert.deepEqual(snap(), ["work1", "maint1", "work2"], "work is not starved by back-to-back maintenance waiters");

  sem.release(); // maint2 takes the permit with no work waiter parked
  await flushImmediate();
  assert.deepEqual(snap(), ["work1", "maint1", "work2", "maint2"], "the second maintenance waiter still drains");
  sem.release();
  assert.equal(sem.snapshot().inUse, 0, "no permit leaked");
});

test("at cap 1 a negative-tier grant does not advance the bounded maintenance share", async () => {
  // A verify/merge grant is neither work nor maintenance: it must not count as the one work run
  // that lets the parked maintenance waiter lead the next free permit.
  const sem = new Semaphore(1);
  const order: string[] = [];
  const holder = await sem.acquireLease(0);
  const maint = sem.acquireLease(1).then((lease) => {
    order.push("maint");
    return lease;
  });
  await flushImmediate();
  const work = sem.acquireLease(0).then((lease) => {
    order.push("work");
    return lease;
  });
  await flushImmediate();
  const verify = sem.acquireLease(-1).then((lease) => {
    order.push("verify");
    return lease;
  });
  await flushImmediate();
  holder.release();
  await flushImmediate();
  assert.deepEqual([...order], ["verify"], "the negative-tier waiter leads the free permit");
  (await verify).release();
  await flushImmediate();
  assert.deepEqual([...order], ["verify", "work"], "the verify grant did not advance the share");
  (await work).release();
  await flushImmediate();
  assert.deepEqual(
    [...order],
    ["verify", "work", "maint"],
    "the maintenance waiter follows after one real work run",
  );
  (await maint).release();
  assert.equal(sem.snapshot().inUse, 0, "every lease gave its permit back");
});

test("a cap-1 maintenance waiter's share survives an auto-restart", async () => {
  // The first generation parks a maintenance waiter behind a work holder; its share state is
  // persisted while parked. A restarted semaphore seeded from that state must still grant the
  // re-parked maintenance waiter ahead of fresh work after one work grant.
  const before = new Semaphore(1);
  const holder = await before.acquireLease(0);
  const parked = before.acquireLease(1);
  await flushImmediate();
  const saved = before.shareState();
  assert.equal(saved.workRunsWhileMaintenanceParked, 0);
  assert.equal(typeof saved.maintenanceWaitSince, "number");
  holder.release();
  const parkedLease = await parked;
  parkedLease.release();

  const after = new Semaphore(1, { shareState: saved });
  const order: string[] = [];
  const work0 = await after.acquireLease(0); // the restarted generation's first work run
  const maint = after.acquireLease(1).then((lease) => {
    order.push("maint");
    return lease;
  });
  await flushImmediate();
  const work1 = after.acquireLease(0).then((lease) => {
    order.push("work1");
    return lease;
  });
  await flushImmediate();
  work0.release(); // the restored share is due: maintenance leads the fresh work arrival
  await flushImmediate();
  assert.deepEqual(order, ["maint"], "the parked maintenance waiter keeps its place across a restart");
  (await maint).release();
  await flushImmediate();
  assert.deepEqual(order, ["maint", "work1"]);
  (await work1).release();
});

test("a maintenance waiter turned away at the start gate keeps its place", async () => {
  // The orchestrator hands a parked maintenance waiter's place back when a restart hold turns
  // its grant away at the permit; the returned place still leads the share after one work grant.
  const sem = new Semaphore(1);
  const order: string[] = [];
  const holder = await sem.acquireLease(0);
  const maint = sem.acquireLease(1).then((lease) => {
    order.push("maint");
    return lease;
  });
  await flushImmediate();
  const work1 = sem.acquireLease(0).then((lease) => {
    order.push("work1");
    return lease;
  });
  await flushImmediate();
  holder.release();
  await flushImmediate();
  assert.deepEqual(order, ["work1"]);
  (await work1).release();
  const turnedAway = await maint;
  await flushImmediate();
  assert.deepEqual(order, ["work1", "maint"]);
  turnedAway.release();
  sem.restoreMaintenanceWait(1_000_000);

  const holder2 = await sem.acquireLease(0);
  const maint2 = sem.acquireLease(1).then((lease) => {
    order.push("maint2");
    return lease;
  });
  await flushImmediate();
  const work2 = sem.acquireLease(0).then((lease) => {
    order.push("work2");
    return lease;
  });
  await flushImmediate();
  holder2.release();
  await flushImmediate();
  assert.deepEqual(order, ["work1", "maint", "maint2"], "the returned place still leads the share");
  (await maint2).release();
  await flushImmediate();
  assert.deepEqual(order, ["work1", "maint", "maint2", "work2"]);
  (await work2).release();
});

test("raising the floor admits a parked maintenance waiter without a release", async () => {
  // setFloor re-runs the hand-off like setReserve: raising it re-runs drive, lowering it never
  // preempts a maintenance run already holding a permit.
  const sem = new Semaphore(2);
  sem.setReserve(1);
  const holder = await sem.acquireLease(0); // in-use 1 == capacity - reserve
  let granted = false;
  const maint = sem.acquireLease(1).then((lease) => {
    granted = true;
    return lease;
  });
  await flushImmediate();
  assert.equal(granted, false, "the reserve withholds the free permit while the floor is 0");
  sem.setFloor(1);
  await flushImmediate();
  assert.equal(granted, true, "raising the floor admits the parked maintenance waiter");
  sem.setFloor(0);
  assert.equal(sem.snapshot().inUse, 2, "lowering the floor preempts nothing");
  (await maint).release();
  holder.release();
  assert.equal(sem.snapshot().inUse, 0);
});

test("maintenanceFloorCount sizes the floor as a third of the cap, at least 1 from cap 2 up", () => {
  // The same floor(maxConcurrent / 3) the work reserve is capped at, so neither side can claim
  // more than a third of the team; 0 at cap 1, where a floor would be the whole team.
  assert.equal(maintenanceFloorCount(1), 0);
  assert.equal(maintenanceFloorCount(2), 1);
  assert.equal(maintenanceFloorCount(3), 1);
  assert.equal(maintenanceFloorCount(4), 1);
  assert.equal(maintenanceFloorCount(5), 1);
  assert.equal(maintenanceFloorCount(6), 2);
  assert.equal(maintenanceFloorCount(9), 3);
});

test("at cap 1 a negative-tier grant does not advance the bounded maintenance share", async () => {
  // A verify/merge run leads the queue but is not a work run: granting it must not count toward
  // the cap-1 share, so the parked work run still goes before the parked maintenance waiter.
  const sem = new Semaphore(1);
  const order: string[] = [];
  const snap = () => [...order];
  const holder = await sem.acquireLease(0);
  const maint = sem.acquireLease(1).then((lease) => {
    order.push("maint");
    return lease;
  });
  await flushImmediate();
  const work = sem.acquireLease(0).then((lease) => {
    order.push("work");
    return lease;
  });
  await flushImmediate();
  const verify = sem.acquireLease(-1).then((lease) => {
    order.push("verify");
    return lease;
  });
  await flushImmediate();

  holder.release();
  await flushImmediate();
  assert.deepEqual(snap(), ["verify"], "the negative-tier run leads ahead of the parked waiters");
  (await verify).release();
  await flushImmediate();
  assert.deepEqual(
    snap(),
    ["verify", "work"],
    "its grant did not advance the share, so the parked work run goes next",
  );
  (await work).release();
  await flushImmediate();
  assert.deepEqual(
    snap(),
    ["verify", "work", "maint"],
    "one work run then grants the parked maintenance waiter",
  );
  (await maint).release();
  assert.equal(sem.snapshot().inUse, 0, "every lease gave its permit back");
});
