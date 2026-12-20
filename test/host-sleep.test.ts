import fs from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import {
  hostLoadStarved,
  sampleSleepClock,
  sleptMsBetween,
  type SleepSample,
} from "../src/build/host-sleep.js";
import { sleep } from "./helpers/wait.js";

/** Pin the platform for one test and restore it, the same pattern test/process.test.ts uses:
 * the real clocks differ per OS, but the branch logic under test runs wherever the platform
 * says it does. */
async function withPlatform<T>(platform: string, run: () => Promise<T>): Promise<T> {
  const original = Object.getOwnPropertyDescriptor(process, "platform");
  Object.defineProperty(process, "platform", { value: platform });
  try {
    return await run();
  } finally {
    if (original) Object.defineProperty(process, "platform", original);
  }
}

// Unit coverage for the measured host sleep (src/build/host-sleep.ts): the two measurement paths
// —
// Linux's boottime-vs-monotonic divergence and macOS's sleep-start→wake span — driven by
// synthetic samples, because no test can suspend the host. The regression these pin is
// BUGS.md 2026-09-30: a sleep inside a check's run must leave a measured trace, not only the
// deadlineLateMs a late timer leaves.

const wake = (lastWakeMs: number, lastSleepMs?: number): SleepSample => ({ lastWakeMs, lastSleepMs });
const boot = (bootMs: number, monoMs: number): SleepSample => ({ bootMs, monoNs: BigInt(monoMs) * 1_000_000n });

test("sleptMsBetween measures Linux suspended time as the boottime clock's divergence", () => {
  // 8 s of boottime (CLOCK_BOOTTIME) elapsed while the monotonic clock moved 2 s: 6 s asleep.
  assert.equal(sleptMsBetween(boot(1_000, 1_000), boot(9_000, 3_000)), 6_000);
});

test("sleptMsBetween reads zero when a Linux host stayed awake", () => {
  assert.equal(sleptMsBetween(boot(1_000, 1_000), boot(4_000, 4_000)), 0);
});

test("sleptMsBetween measures the macOS newest sleep's span when a wake fell inside the window", () => {
  // The host woke at 61 s mid-window; that sleep began at 5 s. 56 s suspended.
  assert.equal(sleptMsBetween(wake(1_000), wake(61_000, 5_000)), 56_000);
});

test("sleptMsBetween reads zero on macOS when no new wake fell inside the window", () => {
  assert.equal(sleptMsBetween(wake(1_000), wake(1_000)), 0);
});

test("sleptMsBetween falls back to the opening sample when the sleep stamp is missing", () => {
  // kern.sleeptime unreadable: the wake still proves sleep; the span degrades to the whole
  // window rather than dropping the evidence.
  assert.equal(sleptMsBetween(wake(1_000), wake(1_000)), 0, "no new wake is still no sleep");
  assert.equal(sleptMsBetween(wake(1_000, 500), wake(61_000, undefined)), 60_000);
});

test("sleptMsBetween returns undefined when either sample has no sleep clock", () => {
  assert.equal(sleptMsBetween({}, {}), undefined);
  assert.equal(sleptMsBetween(boot(1_000, 1_000), {}), undefined);
  assert.equal(sleptMsBetween(wake(1_000), boot(1_000, 1_000)), undefined);
});

test("sampleSleepClock reads the macOS sleep clocks", { skip: process.platform !== "darwin" }, async () => {
  const sample = await sampleSleepClock();
  // The kernel's last wake is in the past and near the current wall clock on an awake host.
  assert.ok(sample.lastWakeMs !== undefined && Number.isFinite(sample.lastWakeMs));
  assert.ok(sample.lastWakeMs! <= Date.now());
  assert.ok(sample.lastSleepMs === undefined || sample.lastSleepMs <= sample.lastWakeMs!);
});

test("sampleSleepClock on Linux reads /proc/uptime's boottime clock beside the monotonic clock", async (t) => {
  // The Linux branch reads /proc/uptime — the dev box is a Mac and never takes it, so pin the
  // platform and fake the kernel's file. The contract under test: the first field (CLOCK_BOOTTIME
  // seconds, which advances through suspend) is scaled to ms and paired with the monotonic
  // hrtime taken at the same instant, so sleptMsBetween can difference the two clocks.
  const read = t.mock.method(fs, "readFileSync", (path: fs.PathOrFileDescriptor) => {
    assert.equal(path, "/proc/uptime");
    return "12345.5 4021.8\n";
  });
  const sample = await withPlatform("linux", sampleSleepClock);
  assert.equal(read.mock.calls.length, 1);
  assert.equal(sample.bootMs, 12_345_500);
  assert.equal(typeof sample.monoNs, "bigint");
  assert.ok(sample.monoNs! > 0n, "the monotonic clock is past boot");
});

test("sampleSleepClock on Linux yields an empty sample when /proc/uptime is unreadable", async (t) => {
  // A container or a hardened kernel can hide /proc/uptime; the contract is that a missing
  // clock reads as an empty sample — no sleep evidence, never a wrong number.
  t.mock.method(fs, "readFileSync", () => {
    throw Object.assign(new Error("ENOENT: no such file or directory"), { code: "ENOENT" });
  });
  const sample = await withPlatform("linux", sampleSleepClock);
  assert.deepEqual(sample, {});
});

test("sampleSleepClock on Linux yields an empty sample when /proc/uptime is not a number", async (t) => {
  // A first field Number() cannot parse (a changed format, an empty file) fails the finite
  // guard and degrades to an empty sample rather than NaN downstream.
  t.mock.method(fs, "readFileSync", () => "n/a 0.0\n");
  const sample = await withPlatform("linux", sampleSleepClock);
  assert.deepEqual(sample, {});
});

test("sampleSleepClock yields an empty sample on a platform with neither clock", async () => {
  // Neither darwin's sysctl pair nor Linux's /proc/uptime: no readable clock at all.
  const sample = await withPlatform("sunos", sampleSleepClock);
  assert.deepEqual(sample, {});
});

// Unit coverage for the shared "starved host" bar (hostLoadStarved in src/build/host-sleep.ts):
// the deadline stretch (build-check-events.ts), the on-time-kill note, and the doctor's
// contention advice all read the host through this one predicate, so the bar and its
// degenerate-sample guard are pinned here rather than scattered across those surfaces.
test("hostLoadStarved reads the bar as the load strictly above the core count", () => {
  // The bar is strictly above: load equal to the core count is not starved.
  assert.equal(hostLoadStarved({ load1: 8, cpus: 8 }), false);
  assert.equal(hostLoadStarved({ load1: 0, cpus: 8 }), false);
  assert.equal(hostLoadStarved({ load1: 9, cpus: 8 }), true);
});

test("hostLoadStarved reads a core count of zero or below as not starved at any load", () => {
  // The cpus > 0 guard: a sample with no usable core count has no denominator for the ratio to
  // exceed, so it must not read as saturated — a regression to the bare `load1 > cpus` would
  // stretch deadlines and suppress the doctor's raise-cap advice on such a sample.
  assert.equal(hostLoadStarved({ load1: 90, cpus: 0 }), false, "zero cores is not starved");
  assert.equal(hostLoadStarved({ load1: 0, cpus: -1 }), false, "a negative core count is not starved");
  assert.equal(hostLoadStarved({ load1: -1, cpus: 0 }), false);
});

// Part 4/10: one sysctl spawn per host-sleep sample, shared across concurrent callers.
test("sampleSleepClock on darwin runs one sysctl with both keys", async () => {
  const calls: string[][] = [];
  const { setSysctlExecForTest } = await import("../src/build/host-sleep.js");
  setSysctlExecForTest(async (argv) => {
    calls.push([...argv]);
    return "{ sec = 1790801674, usec = 520348 }\n{ sec = 1790800000, usec = 100 }\n";
  });
  try {
    const sample = await withPlatform("darwin", sampleSleepClock);
    assert.deepEqual(calls, [["-n", "kern.waketime", "kern.sleeptime"]]);
    assert.equal(sample.lastWakeMs, 1790801674_520);
    assert.equal(sample.lastSleepMs, 1790800000_000);
  } finally {
    setSysctlExecForTest(null);
  }
});

test("concurrent sampleSleepClock calls share one sysctl", async () => {
  let count = 0;
  const { setSysctlExecForTest } = await import("../src/build/host-sleep.js");
  setSysctlExecForTest(async () => {
    count += 1;
    // Defer so the second call lands inside the first's in-flight window.
    await sleep(20);
    return "{ sec = 1, usec = 0 }\n{ sec = 2, usec = 0 }\n";
  });
  try {
    const [a, b] = await withPlatform("darwin", async () => {
      const p1 = sampleSleepClock();
      const p2 = sampleSleepClock();
      return Promise.all([p1, p2]);
    });
    assert.equal(count, 1);
    assert.deepEqual(a, b);
    // After it settles, a new call runs a new sysctl.
    await withPlatform("darwin", sampleSleepClock);
    assert.equal(count, 2);
  } finally {
    setSysctlExecForTest(null);
  }
});

test("sysctl output with only one parseable line falls back to the single-key reads", async () => {
  const calls: string[][] = [];
  const { setSysctlExecForTest } = await import("../src/build/host-sleep.js");
  setSysctlExecForTest(async (argv) => {
    calls.push([...argv]);
    if (argv.length > 2) return "{ sec = 5, usec = 0 }\nnonsense\n";
    return argv[1] === "kern.waketime" ? "{ sec = 5, usec = 0 }\n" : "{ sec = 7, usec = 0 }\n";
  });
  try {
    const sample = await withPlatform("darwin", sampleSleepClock);
    assert.deepEqual(calls, [
      ["-n", "kern.waketime", "kern.sleeptime"],
      ["-n", "kern.waketime"],
      ["-n", "kern.sleeptime"],
    ]);
    assert.equal(sample.lastWakeMs, 5_000);
    assert.equal(sample.lastSleepMs, 7_000);
  } finally {
    setSysctlExecForTest(null);
  }
});

test("sampleHostLoad uses availableParallelism, not os.cpus", async (t) => {
  const os = (await import("node:os")).default;
  const cpusMock = t.mock.method(os, "cpus", () => { throw new Error("os.cpus must not be called"); });
  const { sampleHostLoad } = await import("../src/build/host-sleep.js");
  const sample = sampleHostLoad();
  assert.equal(typeof sample.cpus, "number");
  assert.ok(sample.cpus >= 1);
  assert.equal(cpusMock.mock.calls.length, 0);
});
