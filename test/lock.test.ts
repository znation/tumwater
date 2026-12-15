import { sleep } from "./helpers/wait.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { classifyLock, readLockPid, releaseOwnedLockDir, tryClaimLockDir, withLock, withPrimaryWorktreeLock, withSyncLock, withYieldedPrimaryWorktreeLockAsync } from "../src/concurrency/lock.js";
import { primaryWorktreeLockPath } from "../src/paths.js";
import { runningAsRoot, tmpdir } from "./fixtures/repo-fixtures.js";
import { errnoError, patchFsMethod, withReadOnlyDir } from "./helpers/fs-faults.js";
import { backdate } from "./helpers/backdate.js";
import { spawnReadyChild } from "./helpers/child-process.js";

/** Run `withLock` on an already-prepared lock and report whether its critical section ran. */
async function ranWithLock(lock: string, timeoutMs = 5000): Promise<boolean> {
  let ran = false;
  await withLock(
    lock,
    async () => {
      ran = true;
    },
    timeoutMs,
  );
  return ran;
}

/** Run `withLock` on an already-prepared lock, assert it rejects with `expected`, and report
 *  whether its critical section ran (a rejected acquire never should). */
async function rejectedWithLock(lock: string, expected: RegExp, message?: string): Promise<boolean> {
  let ran = false;
  await assert.rejects(
    withLock(
      lock,
      async () => {
        ran = true;
      },
      700,
    ),
    expected,
    message,
  );
  return ran;
}

test("readLockPid accepts plain-decimal pids and rejects torn or foreign content", () => {
  const dir = path.join(tmpdir(), "pid-read.lock");
  fs.mkdirSync(dir);
  const write = (content: string) => fs.writeFileSync(path.join(dir, "pid"), content);

  write("12345");
  assert.equal(readLockPid(dir), 12345);
  write(" 12345\n"); // Surrounding whitespace is tolerated (a foreign writer may add a newline).
  assert.equal(readLockPid(dir), 12345);

  // parseInt would read each of these as a number (123, 1, -5, 16, 0); only the last two are
  // also non-positive, so the first three are the latch pidAlive's guards cannot catch.
  for (const bad of ["123abc", "1.9", "-5", "0x10", "0", "", "  ", "12 34"]) {
    write(bad);
    assert.equal(readLockPid(dir), null, `expected ${JSON.stringify(bad)} to be unreadable`);
  }

  fs.rmSync(path.join(dir, "pid"));
  assert.equal(readLockPid(dir), null, "a missing pid file is unreadable");
});

test("classifyLock places each lock shape in absent/live/stale directly", () => {
  // The verdict withLock acts on and doctor reports is asserted here on its own, so the
  // four-way branch matrix cannot drift without this test failing — the withLock tests
  // below only see its consequences through steal-or-wait outcomes.

  // No dir at all — nothing held, nothing stale.
  assert.equal(classifyLock(path.join(tmpdir(), "classify-absent.lock")), "absent");

  // Fresh dir, live pid (ours): a holder we must not steal from.
  const live = path.join(tmpdir(), "classify-live.lock");
  fs.mkdirSync(live);
  fs.writeFileSync(path.join(live, "pid"), String(process.pid));
  assert.equal(classifyLock(live), "live");

  // Fresh dir, dead pid: safe to break.
  const dead = path.join(tmpdir(), "classify-dead.lock");
  fs.mkdirSync(dead);
  fs.writeFileSync(path.join(dead, "pid"), "999999999");
  assert.equal(classifyLock(dead), "stale");

  // Old dir with a still-live pid: age alone must win, so a reused pid cannot latch
  // a dead holder as live.
  const old = path.join(tmpdir(), "classify-old.lock");
  fs.mkdirSync(old);
  fs.writeFileSync(path.join(old, "pid"), String(process.pid));
  backdate(old, 11 * 60 * 1000);
  assert.equal(classifyLock(old), "stale");

  // No readable pid: live within the NO_PID_GRACE_MS grace (the creator may still be
  // between mkdir and the pid write), stale once past it.
  const freshOrphan = path.join(tmpdir(), "classify-fresh-orphan.lock");
  fs.mkdirSync(freshOrphan);
  assert.equal(classifyLock(freshOrphan), "live");
  const orphan = path.join(tmpdir(), "classify-orphan.lock");
  fs.mkdirSync(orphan);
  backdate(orphan, 6 * 1000);
  assert.equal(classifyLock(orphan), "stale");

  // A torn pid file reads as no pid at all, so it falls into the same grace path:
  // fresh means live, past the grace means stale.
  const torn = path.join(tmpdir(), "classify-torn.lock");
  fs.mkdirSync(torn);
  fs.writeFileSync(path.join(torn, "pid"), "12 34");
  assert.equal(classifyLock(torn), "live");
  backdate(torn, 6 * 1000);
  assert.equal(classifyLock(torn), "stale");
});

test("withLock serializes critical sections", async () => {
  const lock = path.join(tmpdir(), "x.lock");
  const order: number[] = [];
  await Promise.all([
    withLock(lock, async () => {
      order.push(1);
      await sleep(100);
      order.push(2);
    }),
    (async () => {
      await sleep(10);
      await withLock(lock, async () => {
        order.push(3);
      });
    })(),
  ]);
  assert.deepEqual(order, [1, 2, 3]);
  assert.ok(!fs.existsSync(lock), "lock is released");
});

test("withLock releases on exceptions", async () => {
  const lock = path.join(tmpdir(), "x.lock");
  await assert.rejects(
    withLock(lock, async () => {
      throw new Error("boom");
    }),
    /boom/,
  );
  assert.ok(!fs.existsSync(lock));
});

test("withLock steals a lock held by a dead pid", async () => {
  const lock = path.join(tmpdir(), "x.lock");
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, "pid"), "999999999");
  assert.ok(await ranWithLock(lock));
});

test("withLock steals an old lock even when its pid is still alive", async () => {
  // A SIGKILLed harness leaves the lock dir behind; if that pid was later reused by
  // another live process, only the age check can break the deadlock.
  const lock = path.join(tmpdir(), "x.lock");
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, "pid"), String(process.pid)); // alive on purpose
  backdate(lock, 11 * 60 * 1000);
  assert.ok(await ranWithLock(lock), "stale-by-age lock is stolen despite a live pid");
});

test("withLock breaks an orphaned lock whose holder died before writing its pid", async () => {
  // A crash between mkdir and the pid write leaves a dir with no pid file. Before the fix
  // such a lock could never be broken (the pid read threw before the age check ran), so
  // every merge timed out after 120s forever; now it is stolen once past the grace.
  const lock = path.join(tmpdir(), "orphan.lock");
  fs.mkdirSync(lock);
  backdate(lock, 6 * 1000);
  assert.ok(await ranWithLock(lock), "orphaned lock past the grace is stolen");
});

test("withLock does not break a fresh lock that has no pid file yet", async () => {
  // The creator may still be between mkdir and the pid write: within the grace we must
  // wait rather than steal, so two live processes never hold the lock at once.
  const lock = path.join(tmpdir(), "fresh-orphan.lock");
  fs.mkdirSync(lock);
  const ran = await rejectedWithLock(lock, /timed out after 0\.7s waiting for lock/);
  assert.ok(!ran, "must not enter the critical section of a fresh no-pid lock");
  assert.ok(fs.existsSync(lock), "the foreign lock is left untouched");
});

test("withLock swallows a failed cleanup of a stale lock and waits instead of crashing", async () => {
  // Skip under root, where chmod cannot stop the removal and removeTree would succeed.
  if (runningAsRoot()) return;

  // A stale lock whose dir cannot be removed (the parent is read-only, so removeTree's rmdir
  // fails with EACCES): rmLockDir must ignore that error and fall back to the ordinary wait,
  // not abort the acquire path with the cleanup error. A crash here would wedge every merge on
  // a lock nobody can delete.
  const root = tmpdir();
  const lock = path.join(root, "unremovable.lock");
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, "pid"), "999999999"); // dead holder: stale by pid
  backdate(lock, 11 * 60 * 1000);
  // No write on the parent: the stale dir cannot be removed.
  const ran = await withReadOnlyDir(root, () => rejectedWithLock(
    lock,
    /timed out after 0\.7s waiting for lock/,
    "the cleanup failure surfaces as the ordinary wait timeout, not the rmdir error",
  ));
  assert.ok(!ran, "never entered the critical section");
  assert.ok(fs.existsSync(lock), "the unremovable lock is left in place");
});

test("withLock fails fast on a filesystem error that waiting cannot fix", async () => {
  // Skip under root, where chmod cannot make the parent unwritable.
  if (runningAsRoot()) return;

  // A lock path whose PARENT is read-only and whose dir does NOT exist: mkdir fails EACCES,
  // not the contention EEXIST. Waiting cannot help, so the acquire must report the real error
  // immediately instead of spinning to the deadline and blaming a phantom holder.
  const root = tmpdir();
  const lock = path.join(root, "blocked.lock");
  await withReadOnlyDir(root, () => assert.rejects(
    withLock(lock, async () => {}, 700),
    /cannot acquire lock .*blocked\.lock: EACCES/,
  ));
  assert.ok(!fs.existsSync(lock), "no lock dir is left behind");
});

test("withLock retries an acquire that loses the publish race", async () => {
  // A lock published between our existsSync(dir) and our rename makes the rename fail with
  // EEXIST/ENOTEMPTY. Waiting is the fix — the holder may finish and release — so the acquire
  // must retry instead of surfacing the rename error to the caller.
  const lock = path.join(tmpdir(), "race-publish.lock");
  let hit = false;
  const restoreRename = patchFsMethod("renameSync", (orig) => (a, b) => {
    if (!hit && String(b) === lock) {
      hit = true;
      throw errnoError("EEXIST", "simulated publish race");
    }
    return orig(a, b);
  });
  let ran = false;
  try {
    ran = await ranWithLock(lock);
  } finally {
    restoreRename();
  }
  assert.ok(hit, "the simulated publish race fired");
  assert.ok(ran, "the acquire retried after losing the publish race and entered the section");
  assert.ok(!fs.existsSync(lock), "the lock is released after the retried acquire");
});

test("withLock sweeps stale acquiring temps but keeps fresh or unrelated ones", async () => {
  // Atomic publication can leave a `.acquiring-*` temp behind when a creator crashes before
  // its rename. The sweep reclaims only temps past STALE_MS, far beyond any scheduling stall,
  // so a live creator's in-flight temp is never removed.
  const root = tmpdir();
  const lock = path.join(root, "sweep.lock");
  const stale = `${lock}.acquiring-999999991`;
  const fresh = `${lock}.acquiring-999999992`;
  const unrelated = `${lock}.not-a-temp`;
  fs.mkdirSync(stale);
  fs.mkdirSync(fresh);
  fs.mkdirSync(unrelated);
  backdate(stale, 11 * 60 * 1000);

  let ran = false;
  await withLock(lock, async () => {
    ran = true;
  });

  assert.ok(ran, "the acquire proceeds after the sweep");
  assert.ok(!fs.existsSync(stale), "a stale acquiring temp is removed");
  assert.ok(fs.existsSync(fresh), "a fresh acquiring temp (a live creator) is kept");
  assert.ok(fs.existsSync(unrelated), "an unrelated sibling is never touched");
});

test("withLock reports a missing lock parent and survives a temp that vanishes mid-sweep", async () => {
  // No parent directory: sweepStaleTemps's readdir fails, and the acquire's own mkdir then
  // reports the real cause (ENOENT) instead of spinning to the deadline blaming a phantom
  // holder.
  const missing = path.join(tmpdir(), "no-such-parent", "x.lock");
  await assert.rejects(withLock(missing, async () => {}, 700), /cannot acquire lock .*ENOENT/);

  // A `.acquiring-*` temp that vanishes (or turns unreadable) between readdir and stat: the
  // sweep must swallow the stat error and let the acquire proceed rather than crash.
  const root = tmpdir();
  const lock = path.join(root, "race.lock");
  const vanished = `${lock}.acquiring-999999993`;
  fs.mkdirSync(vanished);
  const restoreStat = patchFsMethod("statSync", (orig) => (p, ...rest) => {
    if (p === vanished) throw errnoError("ENOENT", "simulated sweep race");
    return orig(p, ...rest);
  });
  try {
    assert.equal(withSyncLock(lock, () => "acquired"), "acquired");
  } finally {
    restoreStat();
  }
});

test("withLock removes its own temp dir when the pid write fails", async () => {
  const lock = path.join(tmpdir(), "pid-fail.lock");

  // A wedged fs (ENOSPC, EACCES, …) can fail the pid write after the temp dir exists. The
  // acquire must rethrow AND take its own temp dir with it — a remnant the dead holder owns
  // would be swept only after the 10-minute stale timeout, and if it had been published, an
  // orphan lock dir would wedge every future acquirer until that same timeout.
  let hit = false;
  const restoreWrite = patchFsMethod("writeFileSync", (orig) => (p, ...rest) => {
    if (!hit && String(p).startsWith(lock) && String(p).endsWith("/pid")) {
      hit = true;
      throw errnoError("EACCES", "simulated pid write failure");
    }
    return orig(p, ...rest);
  });
  let ran = false;
  try {
    ran = await rejectedWithLock(lock, /simulated pid write failure/);
  } finally {
    restoreWrite();
  }
  assert.ok(hit, "the pid write was attempted once");
  assert.ok(!ran, "never entered the critical section");
  assert.ok(!fs.existsSync(lock), "the failed acquire left no published lock dir behind");
  const prefix = `${path.basename(lock)}.acquiring-`;
  assert.ok(
    !fs.readdirSync(path.dirname(lock)).some((n) => n.startsWith(prefix)),
    "the failed acquire left no temp dir behind",
  );
});

test("withLock times out instead of breaking a fresh lock held by a live pid", async () => {
  const lock = path.join(tmpdir(), "x.lock");
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, "pid"), String(process.pid)); // alive + fresh mtime
  // The message reports the wait budget (0.7s here) — it surfaces as a run's lastError,
  // where "gave up after N s" is what distinguishes a slow holder from a wedged one.
  const ran = await rejectedWithLock(lock, /timed out after 0\.7s waiting for lock/);
  assert.ok(!ran, "must not enter the critical section of a live holder");
  assert.ok(fs.existsSync(lock), "the foreign lock is left untouched");
});

test("the lock timeout names the holder: its pid, or that no pid was readable", async () => {
  // The timeout is a run's lastError. Naming the pid is what lets an operator go look at the
  // holder (or see that an orphan dir has no pid to look for) instead of hunting by hand.
  const root = tmpdir();

  const live = path.join(root, "live.lock");
  fs.mkdirSync(live);
  fs.writeFileSync(path.join(live, "pid"), String(process.pid));
  await assert.rejects(
    withLock(live, async () => {}, 700),
    new RegExp(`waiting for lock .*live\\.lock \\(held by pid ${process.pid}\\)$`),
  );

  const orphan = path.join(root, "orphan.lock");
  fs.mkdirSync(orphan); // fresh, no pid file: inside the no-pid grace, so it is not broken
  await assert.rejects(
    withLock(orphan, async () => {}, 700),
    /waiting for lock .*orphan\.lock \(no readable pid file\)$/,
  );
});

test("withSyncLock excludes a second writer and releases on the way out", () => {
  const lock = path.join(tmpdir(), "x.lock");
  assert.equal(
    withSyncLock(lock, () => {
      assert.ok(fs.existsSync(lock), "the lock dir exists while held");
      // A second acquire while held must time out, not enter: the exclusion is the point.
      assert.throws(() => withSyncLock(lock, () => {}, 200), /timed out after 0\.2s waiting for lock/);
      return "inside";
    }),
    "inside",
  );
  assert.ok(!fs.existsSync(lock), "the lock is released after the section");
  assert.equal(withSyncLock(lock, () => "again"), "again", "a released lock is acquirable again");
});

test("withSyncLock waits out a live holder in another process and then proceeds", async () => {
  const lock = path.join(tmpdir(), "held.lock");
  const module = fileURLToPath(new URL("../src/concurrency/lock.js", import.meta.url));
  const holder = spawnReadyChild(
    `import(${JSON.stringify(module)}).then(({ withSyncLock }) =>
      withSyncLock(${JSON.stringify(lock)}, () =>
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300)));`,
    () => readLockPid(lock) !== null,
    "the holder child never took the lock",
    200,
  );
  try {
    // The child needs a moment to take the lock; once its pid file reads back, the parent
    // must wait out the remaining hold (300ms, far inside the 5s budget) rather than steal.
    await holder.ready;
    assert.equal(readLockPid(lock), holder.child.pid!, "the child process holds the lock");
    assert.equal(withSyncLock(lock, () => "after", 5000), "after", "a live holder is waited for");
  } finally {
    await holder.exited;
  }
});

test("a creator starved before publishing its pid is waited for, not stolen", async () => {
  // Regression (BUGS.md 2026-10-07): the acquire used to mkdir the lock path and write its
  // pid in a second call. A loaded host can starve the creator between the two past
  // NO_PID_GRACE_MS; a waiter then read the pid-less dir as a crashed writer's remnant, broke
  // it, and both writers ran the guarded section at once — one read-modify-write lost. The
  // hook below freezes exactly that pid write, so the old protocol lets the waiter steal and
  // overlap with certainty; the rename-published dir is never visible without its pid, so the
  // waiter waits it out instead.
  const root = tmpdir();
  const lock = path.join(root, "slow-publish.lock");
  const inside = path.join(root, "inside");
  const overlap = path.join(root, "overlap");
  const module = fileURLToPath(new URL("../src/concurrency/lock.js", import.meta.url));
  const section = `() => {
      const fs = require("node:fs");
      if (fs.existsSync(${JSON.stringify(inside)})) fs.writeFileSync(${JSON.stringify(overlap)}, String(process.pid));
      fs.writeFileSync(${JSON.stringify(inside)}, String(process.pid));
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2400);
      fs.rmSync(${JSON.stringify(inside)}, { force: true });
    }`;
  const slow = spawn(
    process.execPath,
    [
      "-e",
      `const fs = require("node:fs");
      const lock = ${JSON.stringify(lock)};
      const realWrite = fs.writeFileSync;
      let delayed = false;
      fs.writeFileSync = function (p, ...rest) {
        if (!delayed && String(p).startsWith(lock) && String(p).endsWith("/pid")) {
          delayed = true;
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 6000);
        }
        return realWrite.call(fs, p, ...rest);
      };
      import(${JSON.stringify(module)}).then(({ withSyncLock }) =>
        withSyncLock(lock, ${section}, 20000));`,
    ],
  );
  slow.stderr?.resume();
  const slowExit = new Promise((resolve) => slow.on("exit", resolve));
  // Wait until the creator has made its lock dir or its atomic-publish temp, i.e. it is
  // inside the frozen pid window; only then race the waiter.
  const tempPrefix = `${path.basename(lock)}.acquiring-`;
  for (let i = 0; !fs.existsSync(lock) && !fs.readdirSync(root).some((n) => n.startsWith(tempPrefix)); i++) {
    if (i > 500) throw new Error("the slow creator never reached its pid write");
    await sleep(10);
  }
  const waiter = spawn(
    process.execPath,
    [
      "-e",
      `import(${JSON.stringify(module)}).then(({ withSyncLock }) =>
        withSyncLock(${JSON.stringify(lock)}, ${section}, 20000));`,
    ],
  );
  waiter.stderr?.resume();
  const waiterExit = new Promise((resolve) => waiter.on("exit", resolve));
  await Promise.all([slowExit, waiterExit]);
  assert.ok(!fs.existsSync(overlap), "the waiter never entered while the creator was inside");
  assert.ok(!fs.existsSync(inside), "both sections cleaned up after themselves");
  assert.ok(!fs.existsSync(lock), "the lock is released after both writers");
});

test("withSyncLock steals a crashed writer's lock: a dead pid, or an empty pid past the grace", () => {
  const root = tmpdir();
  // Crash after mkdir but before the pid write: unreadable pid falls back to the no-pid
  // grace, and a dir backdated past it is stolen at once — the exact case the replaced
  // wx-lockfile protocol left unstealable (an empty body parsed as live forever).
  const empty = path.join(root, "empty.lock");
  fs.mkdirSync(empty);
  fs.writeFileSync(path.join(empty, "pid"), "");
  backdate(empty, 6 * 1000);
  assert.equal(withSyncLock(empty, () => "empty", 5000), "empty", "an empty-pid orphan is stolen");

  // Crash after the pid write: the recorded pid is dead, so the lock is stale immediately.
  const dead = path.join(root, "dead.lock");
  fs.mkdirSync(dead);
  fs.writeFileSync(path.join(dead, "pid"), "999999999");
  assert.equal(withSyncLock(dead, () => "dead", 5000), "dead", "a dead-pid lock is stolen at once");
});

/** A pid that is alive but not ours — a real spawned sleeper, because pidAlive treats a
 * permission error as dead and no fixed pid (init's included) is reliably "alive" here. */
function sleeperPid(): Promise<number> {
  const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 500)"]);
  child.unref();
  return new Promise((resolve) => child.on("spawn", () => resolve(child.pid!)));
}

test("a holder robbed mid-section does not delete its successor's lock on release", async () => {
  // The age rule can break a live-but-stalled holder's lock; the successor then takes a lock
  // of its own. The robbed holder's release must leave that lock alone — deleting it would
  // let a third writer in while the successor is mid-section, the lost-update the lock
  // exists to prevent. Simulated here by a section that swaps the pid file for another live
  // process's, exactly what a thief-and-successor pair leaves behind.
  const pid = await sleeperPid();
  const syncLock = path.join(tmpdir(), "robbed-sync.lock");
  withSyncLock(syncLock, () => {
    fs.writeFileSync(path.join(syncLock, "pid"), String(pid)); // the successor now "holds" it
  });
  assert.ok(fs.existsSync(syncLock), "the robbed sync holder left the successor's lock in place");
  assert.equal(readLockPid(syncLock), pid, "the successor's pid file is untouched");

  const asyncLock = path.join(tmpdir(), "robbed-async.lock");
  await withLock(asyncLock, async () => {
    fs.writeFileSync(path.join(asyncLock, "pid"), String(pid)); // still alive: 500ms sleeper
  });
  assert.ok(fs.existsSync(asyncLock), "the robbed async holder left the successor's lock in place");
  assert.equal(readLockPid(asyncLock), pid, "the successor's pid file is untouched");
});

// The ledger-facing one-shot primitives check-slots.ts reuses. tryClaimLockDir is a
// non-throwing single attempt: it claims an absent dir and returns false on a held one without
// touching it, and releaseOwnedLockDir must not delete a dir a successor now owns — exactly the
// robbed-holder guard that governs the mutex releases above.
test("tryClaimLockDir claims an absent dir and returns false on an already-held one, leaving it in place", () => {
  const dir = path.join(tmpdir(), "claim-held.lock");
  assert.equal(tryClaimLockDir(dir), true, "an absent dir is claimed");
  assert.equal(readLockPid(dir), process.pid, "the claim wrote this process's pid");
  assert.equal(tryClaimLockDir(dir), false, "an already-held dir is not re-claimed");
  assert.ok(fs.existsSync(dir), "the held dir is left in place for its holder");
  assert.equal(readLockPid(dir), process.pid, "the first holder's pid file is untouched");
});

test("releaseOwnedLockDir leaves a dir carrying another pid", async () => {
  // The successor must be a real alive process: pidAlive treats a permission error as dead, so
  // no hand-picked pid is reliably "alive" on every host.
  const pid = await sleeperPid();
  const dir = path.join(tmpdir(), "claim-foreign.lock");
  assert.equal(tryClaimLockDir(dir), true);
  fs.writeFileSync(path.join(dir, "pid"), String(pid)); // a successor now "owns" the slot
  releaseOwnedLockDir(dir);
  assert.ok(fs.existsSync(dir), "a robbed holder must not delete its successor's slot dir");
  assert.equal(readLockPid(dir), pid, "the successor's pid file is untouched");
});

/** Publish a successor's lock at `lock` the way acquireStep does — a temp dir holding `pid`,
 * renamed onto the lock path — and report whether the rename landed. */
function publishSuccessor(lock: string, pid: number): boolean {
  const tmp = `${lock}.acquiring-${pid}`;
  fs.mkdirSync(tmp);
  fs.writeFileSync(path.join(tmp, "pid"), String(pid));
  try {
    fs.renameSync(tmp, lock);
    return true;
  } catch {
    fs.rmSync(tmp, { recursive: true, force: true });
    return false;
  }
}

test("a release never empties the lock in place, so a waiter publishing mid-release keeps its lock", async () => {
  // BUGS.md 2026-10-23 (`simultaneous cross-process pauseRole calls all survive in the marker`):
  // the release deleted the lock dir where it stood. A recursive remove empties the dir first,
  // and rename(2) replaces an EMPTY directory, so a waiter's publish could land in that window
  // — and the remove then deleted the waiter's live lock, letting a third writer in mid-section.
  // Replayed here by emptying whichever pid-holding dir a remove targets, then publishing a
  // waiter's lock at the lock path, before the real remove runs.
  const pid = await sleeperPid();
  const lock = path.join(tmpdir(), "release-window.lock");
  let published = false;
  const undo = patchFsMethod("rmSync", (orig) => ((target: string, opts: unknown) => {
    const pidFile = path.join(target, "pid");
    if (!published && fs.existsSync(pidFile)) {
      fs.unlinkSync(pidFile); // the remove's first step: the dir is now empty
      published = publishSuccessor(lock, pid);
    }
    return orig(target, opts);
  }) as never);
  try {
    withSyncLock(lock, () => {});
  } finally {
    undo();
  }
  assert.ok(published, "the waiter's publish landed during the release");
  assert.equal(readLockPid(lock), pid, "the waiter's lock survives the release that raced it");
});

test("a stale break spares a successor that took the lock after the stale read", async () => {
  // The same bug's other half: a waiter read a holder's pid, the holder released and exited
  // (a one-shot CLI pause does), a successor published, and the waiter's dead-pid verdict then
  // deleted the successor's live lock. Replayed by publishing the successor at the moment the
  // waiter probes the dead pid. The successor must outlive the waiter's whole timeout, or its
  // own pid would read dead and be broken fairly.
  const successor = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"]);
  const pid = await new Promise<number>((resolve) => successor.on("spawn", () => resolve(successor.pid!)));
  const lock = path.join(tmpdir(), "break-window.lock");
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, "pid"), "999999999"); // a holder that has since exited
  const realKill = process.kill;
  let swapped = false;
  process.kill = ((target: number, signal?: string | number) => {
    if (target === 999999999 && !swapped) {
      swapped = true;
      fs.rmSync(lock, { recursive: true, force: true }); // the dead holder's own release
      publishSuccessor(lock, pid);
    }
    return realKill.call(process, target, signal);
  }) as typeof process.kill;
  let ran = false;
  try {
    assert.throws(() => withSyncLock(lock, () => {
      ran = true;
    }, 300), /timed out after 0\.3s waiting for lock/);
  } finally {
    process.kill = realKill;
    successor.kill();
  }
  assert.ok(swapped, "the successor published between the stale read and the break");
  assert.ok(!ran, "the waiter never entered while the successor held the lock");
  assert.equal(readLockPid(lock), pid, "the successor's lock survives the stale break");
  const leftovers = fs.readdirSync(path.dirname(lock)).filter((n) => n !== path.basename(lock));
  assert.deepEqual(leftovers, [], "the moved-aside instance went back, leaving no remnant");
});

test("withYieldedPrimaryWorktreeLockAsync yields before it locks: a synchronous re-writer started right after takes the lock first", async () => {
  const root = tmpdir();
  const lock = primaryWorktreeLockPath(root);
  // The documented scenario: a synchronous caller starts the async section and re-writes right
  // after, the re-write taking the same lock synchronously. With the yield in place the section
  // has not locked yet at that synchronous moment, so the re-writer acquires without waiting;
  // a lock-first shape would publish the lock across the section's awaits and time this
  // re-writer out instead (its busy-wait blocks the loop the section needs to release).
  let heldInsideSection = false;
  const yielded = withYieldedPrimaryWorktreeLockAsync(root, async () => {
    heldInsideSection = fs.existsSync(lock);
  });
  let rewriterRan = false;
  withPrimaryWorktreeLock(root, () => {
    rewriterRan = true;
  });
  assert.ok(rewriterRan, "the synchronous re-writer acquires the lock without waiting");
  await yielded;
  assert.ok(heldInsideSection, "the section ran under the lock, after the yield");
  assert.ok(!fs.existsSync(lock), "the lock is released after the section");
});
