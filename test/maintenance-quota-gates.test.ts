import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  MAINTENANCE_DAILY_FLOOR,
  countMaintenanceWindow,
  maintenanceQuota,
  newMaintenanceQuotaGateState,
  newMaintenanceWindowCounter,
  pollMaintenanceQuotaGate,
} from "../src/gates/maintenance-quota-gates.js";
import { readEvents } from "../src/events/event-read.js";
import { eventsLogPath } from "../src/paths.js";
import { writeEvents } from "./fixtures/log-fixtures.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { HOUR } from "./helpers/oracles.js";

// Tests for src/gates/maintenance-quota-gates.ts (Work ratio 1a/4): the pure allowance verdict and
// the rolling-24 h merged-count memo behind it. The window is instant-shaped, so fixtures seed
// timestamps relative to Date.now() (ago-style) rather than local days.

test("maintenanceQuota computes the allowance, used, and held verdict", () => {
  assert.deepEqual(
    maintenanceQuota({ work: 10, maint: 32, inFlight: 0, perWorkMerge: 2 }),
    { allowance: 32, used: 32, held: true },
  );
  // One below the allowance is not held; the boundary is `used >= allowance`.
  assert.deepEqual(
    maintenanceQuota({ work: 10, maint: 31, inFlight: 0, perWorkMerge: 2 }),
    { allowance: 32, used: 31, held: false },
  );
});

test("the floor keeps the allowance at 12 when no work merged", () => {
  assert.equal(
    maintenanceQuota({ work: 0, maint: 11, inFlight: 0, perWorkMerge: 2 }).allowance,
    MAINTENANCE_DAILY_FLOOR,
  );
  assert.equal(MAINTENANCE_DAILY_FLOOR, 12);
});

test("an in-flight maintenance count adds to the used figure", () => {
  assert.deepEqual(
    maintenanceQuota({ work: 5, maint: 20, inFlight: 2, perWorkMerge: 2 }),
    { allowance: 22, used: 22, held: true },
  );
});

test("countMaintenanceWindow counts merged events by tier inside the last 24 h", () => {
  const root = tmpdir();
  const now = Date.now();
  const inside = now - 2 * HOUR;
  const outside = now - 25 * HOUR;
  writeEvents(root, [
    ...Array.from({ length: 3 }, (_, i) => ({ ts: inside, loop: "feature", type: "merged", commit: `f${i}` })), // retired-name-ok: legacy event field in a fixture
    { ts: inside, loop: "director", type: "merged", commit: "d" }, // retired-name-ok: legacy event field in a fixture
    ...Array.from({ length: 5 }, (_, i) => ({ ts: inside, loop: "clean", type: "merged", commit: `c${i}` })), // retired-name-ok: legacy event field in a fixture
    ...Array.from({ length: 2 }, (_, i) => ({ ts: inside, loop: "readme", type: "merged", commit: `r${i}` })), // retired-name-ok: legacy event field in a fixture
    // steward and plan are neither tier, so they are ignored.
    { ts: inside, loop: "steward", type: "merged", commit: "s" }, // retired-name-ok: legacy event field in a fixture
    ...Array.from({ length: 2 }, (_, i) => ({ ts: inside, loop: "plan", type: "merged", commit: `p${i}` })), // retired-name-ok: legacy event field in a fixture
    // older than 24 h: excluded.
    ...Array.from({ length: 4 }, (_, i) => ({ ts: outside, loop: "clean", type: "merged", commit: `oc${i}` })), // retired-name-ok: legacy event field in a fixture
    // a non-merged event inside the window is not a merge.
    { ts: inside, loop: "clean", type: "run_end", tokens: 1 }, // retired-name-ok: legacy event field in a fixture
    // a tier-counted merge with no timestamp contributes nothing.
    { loop: "clean", type: "merged", commit: "nots" }, // retired-name-ok: legacy event field in a fixture
  ]);
  assert.deepEqual(countMaintenanceWindow(root, newMaintenanceWindowCounter(), now), { work: 4, maint: 7 });
});

test("a second count folds only the appended bytes and sees the new merge", () => {
  const root = tmpdir();
  const now = Date.now();
  writeEvents(root, [{ ts: now - 2 * HOUR, loop: "clean", type: "merged", commit: "a" }]); // retired-name-ok: legacy event field in a fixture
  const counter = newMaintenanceWindowCounter();
  assert.deepEqual(countMaintenanceWindow(root, counter, now), { work: 0, maint: 1 });
  const before = counter.offset;
  const line = JSON.stringify({ ts: now - 1 * HOUR, loop: "feature", type: "merged", commit: "b" }) + "\n"; // retired-name-ok: legacy event field in a fixture
  fs.appendFileSync(eventsLogPath(root), line);
  assert.deepEqual(countMaintenanceWindow(root, counter, now), { work: 1, maint: 1 });
  assert.equal(
    counter.offset,
    before + Buffer.byteLength(line),
    "the append branch must advance the folded offset by exactly the appended bytes",
  );
});

test("a rotated log is reseeded from the live file and its archive, not folded from the old offset", () => {
  const root = tmpdir();
  const now = Date.now();
  writeEvents(root, [{ ts: now - 2 * HOUR, loop: "feature", type: "merged", commit: "a" }]); // retired-name-ok: legacy event field in a fixture
  const counter = newMaintenanceWindowCounter();
  assert.deepEqual(countMaintenanceWindow(root, counter, now), { work: 1, maint: 0 });
  // Rotation renames the live log away and a fresh one grows in its place (a new inode). The
  // reseed reads the new live file together with the archive generation that holds the old
  // merge — the merge is still inside the window, so it still counts.
  fs.renameSync(eventsLogPath(root), eventsLogPath(root) + ".1");
  writeEvents(root, [
    { ts: now - 1 * HOUR, loop: "clean", type: "merged", commit: "x" }, // retired-name-ok: legacy event field in a fixture
    { ts: now, loop: "clean", type: "merged", commit: "y" }, // retired-name-ok: legacy event field in a fixture
  ]);
  assert.deepEqual(countMaintenanceWindow(root, counter, now), { work: 1, maint: 2 });
});

test("a missing events log counts zero and seeds an empty memo", () => {
  const root = tmpdir();
  const counter = newMaintenanceWindowCounter();
  assert.deepEqual(countMaintenanceWindow(root, counter, Date.now()), { work: 0, maint: 0 });
  assert.equal(counter.seeded, true);
});

test("an unchanged poll reuses the memo without reseeding", () => {
  const root = tmpdir();
  const now = Date.now();
  writeEvents(root, [{ ts: now - HOUR, loop: "clean", type: "merged", commit: "a" }]); // retired-name-ok: legacy event field in a fixture
  const counter = newMaintenanceWindowCounter();
  assert.deepEqual(countMaintenanceWindow(root, counter, now), { work: 0, maint: 1 });
  const offset = counter.offset;
  assert.deepEqual(countMaintenanceWindow(root, counter, now), { work: 0, maint: 1 });
  assert.equal(counter.offset, offset, "an unchanged file must not move the folded offset");
});

test("appended lines that are torn, non-merged, tierless, or timestamp-less are ignored", () => {
  const root = tmpdir();
  const now = Date.now();
  writeEvents(root, [{ ts: now - 2 * HOUR, loop: "clean", type: "merged", commit: "a" }]); // retired-name-ok: legacy event field in a fixture
  const counter = newMaintenanceWindowCounter();
  assert.deepEqual(countMaintenanceWindow(root, counter, now), { work: 0, maint: 1 });
  const appended = [
    "{ torn",
    JSON.stringify({ ts: now - HOUR, loop: "clean", type: "run_end", tokens: 1 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: now - HOUR, loop: "steward", type: "merged", commit: "s" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ loop: "feature", type: "merged", commit: "x" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: now - HOUR / 2, loop: "feature", type: "merged", commit: "b" }), // retired-name-ok: legacy event field in a fixture
  ];
  fs.appendFileSync(eventsLogPath(root), appended.join("\n") + "\n");
  assert.deepEqual(countMaintenanceWindow(root, counter, now), { work: 1, maint: 1 });
});

test("records that age past the rolling window are dropped from the memo", () => {
  const root = tmpdir();
  const now = Date.now();
  writeEvents(root, [{ ts: now - 23 * HOUR, loop: "clean", type: "merged", commit: "a" }]); // retired-name-ok: legacy event field in a fixture
  const counter = newMaintenanceWindowCounter();
  assert.deepEqual(countMaintenanceWindow(root, counter, now), { work: 0, maint: 1 });
  // Two hours later the same, unchanged record sits 25 h back — outside the window.
  assert.deepEqual(countMaintenanceWindow(root, counter, now + 2 * HOUR), { work: 0, maint: 0 });
  assert.equal(counter.records.length, 0);
});

test("a merged line whose ts is finite but past the Date range contributes nothing", () => {
  const root = tmpdir();
  const now = Date.now();
  writeEvents(root, [{ ts: now - 2 * HOUR, loop: "clean", type: "merged", commit: "a" }]); // retired-name-ok: legacy event field in a fixture
  const counter = newMaintenanceWindowCounter();
  assert.deepEqual(countMaintenanceWindow(root, counter, now), { work: 0, maint: 1 });
  // A corrupt append whose ts parses as a finite number past Date's ±8.64e15 ms range:
  // finiteness alone let it through, and 1e16 sits past every cutoff, so it counted as a
  // merge forever and never aged out of the memo. The fold path (not the seed read, whose
  // day-keyed window scan already drops it) is the hole this pins.
  fs.appendFileSync(
    eventsLogPath(root),
    JSON.stringify({ ts: 1e16, loop: "feature", type: "merged", commit: "far" }) + "\n", // retired-name-ok: legacy event field in a fixture
  );
  assert.deepEqual(countMaintenanceWindow(root, counter, now), { work: 0, maint: 1 });
  assert.equal(counter.records.length, 1, "the corrupt stamp must never enter the memo");
});

test("a torn trailing merged line is counted once, not again when its newline arrives", () => {
  const root = tmpdir();
  const now = Date.now();
  writeEvents(root, [{ ts: now - 2 * HOUR, loop: "feature", type: "merged", commit: "a" }]); // retired-name-ok: legacy event field in a fixture
  // A write in flight: the merged event's JSON is fully on disk, its newline is not. The windowed
  // seed read parses that trailing fragment as an event; a fold resumed from the last complete line
  // would re-read it once the newline arrives and count it twice.
  fs.appendFileSync(
    eventsLogPath(root),
    JSON.stringify({ ts: now - 1 * HOUR, loop: "clean", type: "merged", commit: "torn" }), // retired-name-ok: legacy event field in a fixture
  );
  const counter = newMaintenanceWindowCounter();
  assert.deepEqual(countMaintenanceWindow(root, counter, now), { work: 1, maint: 1 });
  fs.appendFileSync(eventsLogPath(root), "\n");
  assert.deepEqual(countMaintenanceWindow(root, counter, now), { work: 1, maint: 1 });
});

test("a torn partial merged line is not counted until it completes, then counted once", () => {
  const root = tmpdir();
  const now = Date.now();
  writeEvents(root, [{ ts: now - 2 * HOUR, loop: "feature", type: "merged", commit: "a" }]); // retired-name-ok: legacy event field in a fixture
  const full = JSON.stringify({ ts: now - 1 * HOUR, loop: "clean", type: "merged", commit: "torn" }); // retired-name-ok: legacy event field in a fixture
  const split = Math.floor(full.length / 2);
  fs.appendFileSync(eventsLogPath(root), full.slice(0, split)); // mid-JSON, not an event yet
  const counter = newMaintenanceWindowCounter();
  assert.deepEqual(countMaintenanceWindow(root, counter, now), { work: 1, maint: 0 });
  fs.appendFileSync(eventsLogPath(root), full.slice(split) + "\n");
  assert.deepEqual(countMaintenanceWindow(root, counter, now), { work: 1, maint: 1 });
});

test("pollMaintenanceQuotaGate computes the allowance verdict and logs one hold per transition", () => {
  const root = tmpdir();
  const now = Date.now();
  writeEvents(root, [
    ...Array.from({ length: 10 }, (_, i) => ({ ts: now - HOUR, loop: "feature", type: "merged", commit: `f${i}` })), // retired-name-ok: legacy event field in a fixture
    ...Array.from({ length: 32 }, (_, i) => ({ ts: now - HOUR, loop: "clean", type: "merged", commit: `c${i}` })), // retired-name-ok: legacy event field in a fixture
  ]);
  const state = newMaintenanceQuotaGateState();
  const observers = [
    { role: "clean", enabled: true, running: false },
    { role: "dedupe", enabled: true, running: false },
    { role: "readme", enabled: true, running: false },
    { role: "feature", enabled: true, running: false },
    { role: "plan", enabled: true, running: false },
    { role: "clean-2", enabled: false, running: false },
  ];
  // allowance = 2 * 10 + 12 = 32, maint = 32, inFlight = 0 -> held at the boundary. The
  // disabled clean-2 and the work/neither feature and plan do not move `used`.
  assert.deepEqual(pollMaintenanceQuotaGate(root, state, observers, 2, now), {
    allowance: 32,
    used: 32,
    held: true,
  });
  // Still held on the next poll: the verdict did not change, so no second event.
  pollMaintenanceQuotaGate(root, state, observers, 2, now);
  assert.deepEqual(
    readEvents(root, 200).filter((e) => e.type === "maintenance_quota_hold").length,
    1,
  );
  // 25 h later every merge has aged out of the rolling window: the gate re-opens with the
  // floor allowance, logs one resume, and holds nobody.
  const later = now + 25 * HOUR;
  assert.deepEqual(pollMaintenanceQuotaGate(root, state, observers, 2, later), {
    allowance: 12,
    used: 0,
    held: false,
  });
  assert.deepEqual(
    readEvents(root, 200).filter((e) => e.type === "maintenance_quota_resumed").length,
    1,
  );
});

test("running maintenance roles count as in flight toward the used figure", () => {
  const root = tmpdir();
  const now = Date.now();
  // allowance = 0 * work + 12; 10 merged + 2 in flight = 12 -> held at the boundary.
  // A queued merge is not an in-flight run: only a running role counts.
  writeEvents(
    root,
    Array.from({ length: 10 }, (_, i) => ({ ts: now - HOUR, loop: "clean", type: "merged", commit: `c${i}` })), // retired-name-ok: legacy event field in a fixture
  );
  const state = newMaintenanceQuotaGateState();
  const observers = [
    { role: "clean", enabled: true, running: true },
    { role: "dedupe", enabled: true, running: true },
  ];
  assert.deepEqual(pollMaintenanceQuotaGate(root, state, observers, 0, now), {
    allowance: 12,
    used: 12,
    held: true,
  });
});
