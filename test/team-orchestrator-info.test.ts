import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import {
  orchestratorAlive,
  readOrchestratorInfo,
  writeOrchestratorInfo,
} from "../src/team/team-orchestrator-info.js";
import type { ModelCheckInfo, OrchestratorInfo } from "../src/team/team-orchestrator-info-types.js";
import { orchestratorStatePath } from "../src/paths.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { dieMidWrite } from "./helpers/fs-faults.js";
import { ensureParentDir } from "../src/files/files.js";

/** The orchestrator info file's own tests (src/team/team-orchestrator-info.ts): the tolerant read,
 * the atomic write, and the pid-liveness check. The operator pause markers read and written
 * through team-state.ts have their tests in team-state.test.ts. */

test("readOrchestratorInfo returns null for missing, torn, and non-object files", () => {
  const root = tmpdir();
  const file = orchestratorStatePath(root);
  assert.equal(readOrchestratorInfo(root), null, "no file reads null");

  ensureParentDir(file);
  fs.writeFileSync(file, '{"pid": 1, "start'); // torn write
  assert.equal(readOrchestratorInfo(root), null, "torn JSON reads null, never throws");

  fs.writeFileSync(file, "null"); // JSON.parse succeeds but yields null
  assert.equal(readOrchestratorInfo(root), null, "a null body reads null");

  fs.writeFileSync(file, "[1, 2, 3]"); // an array is not a state object
  assert.equal(readOrchestratorInfo(root), null, "an array body reads null");
});

test("readOrchestratorInfo parses a valid info file", () => {
  const root = tmpdir();
  const file = orchestratorStatePath(root);
  ensureParentDir(file);
  const info: OrchestratorInfo = { pid: 42, startedAt: 1234, roles: ["feature", "qa"] };
  fs.writeFileSync(file, JSON.stringify(info));
  assert.deepEqual(readOrchestratorInfo(root), info);
});

test("writeOrchestratorInfo leaves the previous file intact when a write is killed mid-flight", () => {
  const root = tmpdir("orchestrator-info-atomic-");
  const first: OrchestratorInfo = { pid: 1, startedAt: 1, roles: ["docs"] };
  writeOrchestratorInfo(root, first);
  assert.deepEqual(readOrchestratorInfo(root), first, "the seed is on disk");

  // Model a process killed between write and close (SIGKILL, ENOSPC, EIO): the writer leaves a
  // partial prefix of the JSON, then throws. The atomic seam must surface the failure without
  // replacing the good file, so `tumwater run`'s liveness read still sees the running team
  // instead of booting a second one.
  const restore = dieMidWrite();
  try {
    assert.throws(
      () => writeOrchestratorInfo(root, { pid: 2, startedAt: 2, roles: ["qa"] }),
      /killed mid-write/,
    );
  } finally {
    restore();
  }
  assert.deepEqual(readOrchestratorInfo(root), first, "the torn write never replaced the good file");
});

test("orchestratorAlive is false with no info and reflects pid liveness otherwise", () => {
  const root = tmpdir();
  assert.equal(orchestratorAlive(root), false, "no info file means no live orchestrator");

  const live: OrchestratorInfo = { pid: process.pid, startedAt: 1, roles: [] };
  assert.equal(orchestratorAlive(root, live), true, "our own pid is alive");
  assert.equal(orchestratorAlive(root), false, "still false when read from disk (none written)");

  // A child that has exited and been reaped is a pid that is not alive.
  const dead = spawnSync("true"); // exits immediately; spawnSync reaps before returning
  assert.equal(orchestratorAlive(root, { ...live, pid: dead.pid }), false, "an exited pid reads dead");

  // Callers that already loaded the info may persist it; the disk path then agrees with it.
  const file = orchestratorStatePath(root);
  ensureParentDir(file);
  fs.writeFileSync(file, JSON.stringify({ ...live, pid: dead.pid }));
  assert.equal(orchestratorAlive(root), false, "disk-loaded dead pid reads dead");
  fs.writeFileSync(file, JSON.stringify(live));
  assert.equal(orchestratorAlive(root), true, "disk-loaded live pid reads alive");
});

// The nested fields cross the same hand-editable boundary as the file body: a foreign shape
// must read as absent rather than be trusted because the annotation says so. A scalar
// `fallbackDemotions` throws `Cannot use 'in' operator` in the snapshot's `usable`, and a
// `disk` whose numbers are missing throws `undefined.toFixed` in `formatGB`; both are polled
// every second by the GUI and `tumwater status`. `build` is included too, so the module's
// "each known field is validated" read has one test pinning all five.
test("readOrchestratorInfo drops nested fields with a foreign shape and keeps well-formed ones", () => {
  const root = tmpdir();
  const file = orchestratorStatePath(root);
  ensureParentDir(file);
  fs.writeFileSync(
    file,
    JSON.stringify({
      pid: process.pid,
      startedAt: 1,
      roles: [],
      fallbackDemotions: "oops",
      build: "oops",
      budget: { spentUsd: "5", capUsd: 10 },
      disk: { freeGB: "lots", holdGB: 10, reclaimGB: 40, held: true },
      providerHolds: "oops",
    }),
  );
  const info = readOrchestratorInfo(root);
  assert.equal(info?.build, undefined, "a scalar build drops");
  assert.equal(info?.fallbackDemotions, undefined, "a scalar demotion map drops");
  assert.equal(info?.budget, undefined, "a string spend drops");
  assert.equal(info?.disk, undefined, "a disk missing its numbers drops");
  assert.equal(info?.providerHolds, undefined, "a non-array providerHolds drops");
  assert.equal(info?.pid, process.pid, "the required fields survive");

  const demoted = { pair: "local/local-free", failures: 3, probeAt: 123 };
  const build = {
    sha: "abcdef012345",
    builtAt: 100,
    stale: true,
    aheadCommits: 2,
    checkedHead: "0123456789ab",
  };
  const disk = {
    freeGB: 8.2,
    holdGB: 10,
    reclaimGB: 40,
    held: true,
    lastReclaim: { at: 1, mode: "manual", freedGB: 2 },
  };
  fs.writeFileSync(
    file,
    JSON.stringify({
      pid: process.pid,
      startedAt: 1,
      roles: [],
      build,
      fallbackDemoted: demoted,
      fallbackDemotions: { "local/local-free": demoted },
      budget: { spentUsd: 1.5, capUsd: 10 },
      disk,
      providerHolds: "oops",
    }),
  );
  const ok = readOrchestratorInfo(root);
  assert.deepEqual(ok?.build, build, "a well-formed build stays");
  assert.deepEqual(ok?.fallbackDemoted, demoted, "a well-formed demotion stays");
  assert.deepEqual(ok?.fallbackDemotions, { "local/local-free": demoted }, "a well-formed map stays");
  assert.deepEqual(ok?.budget, { spentUsd: 1.5, capUsd: 10 }, "a well-formed budget stays");
  assert.deepEqual(ok?.disk, disk, "a well-formed disk stays");
  assert.equal(ok?.providerHolds, undefined, "a non-array providerHolds drops");
});

test("readOrchestratorInfo keeps a well-formed restartHold and drops a foreign one", () => {
  // BuildStatus.restartHold (2026-10-30): the step a self-redeploy's hold is in. A foreign stage
  // or since drops the hold; a foreign run count drops only the count (the render reads
  // "current runs").
  const root = tmpdir();
  const file = orchestratorStatePath(root);
  ensureParentDir(file);
  const build = { sha: "abcdef012345", builtAt: 100, stale: true, aheadCommits: 2, checkedHead: "0123456789ab", restartPending: true };
  const read = (restartHold: unknown) => {
    fs.writeFileSync(file, JSON.stringify({ pid: process.pid, startedAt: 1, roles: [], build: { ...build, restartHold } }));
    return readOrchestratorInfo(root)?.build;
  };
  assert.deepEqual(read({ stage: "finishing", since: 5, runs: 2 })?.restartHold, { stage: "finishing", since: 5, runs: 2 });
  assert.deepEqual(read({ stage: "checking", since: 5 })?.restartHold, { stage: "checking", since: 5 });
  assert.deepEqual(read({ stage: "finishing", since: 5, runs: "two" })?.restartHold, { stage: "finishing", since: 5 });
  assert.equal(read({ stage: "napping", since: 5 })?.restartHold, undefined, "an unknown stage drops");
  assert.equal(read({ stage: "checking", since: "now" })?.restartHold, undefined, "a foreign since drops");
  assert.equal(read("checking")?.restartHold, undefined, "a scalar drops");
  assert.equal(read("checking")?.restartPending, true, "the rest of the build stays");
});

test("readOrchestratorInfo keeps a string build release and drops a foreign one", () => {
  // BuildStatus.release (part 1/3 of the release-version display): the npm version the build was
  // compiled from, published so every observer can name the release. A foreign or empty value
  // drops without dropping the build.
  const root = tmpdir();
  const file = orchestratorStatePath(root);
  ensureParentDir(file);
  const build = { sha: "abcdef012345", builtAt: 100, stale: false };
  const read = (release: unknown) => {
    fs.writeFileSync(file, JSON.stringify({ pid: process.pid, startedAt: 1, roles: [], build: { ...build, release } }));
    return readOrchestratorInfo(root)?.build;
  };
  assert.deepEqual(read("0.8.1"), { ...build, release: "0.8.1" });
  assert.deepEqual(read(7), build, "a non-string release drops, the build stays");
  assert.deepEqual(read(""), build, "an empty release drops, the build stays");
});

test("readOrchestratorInfo round-trips a well-formed providerHolds and drops foreign entries", () => {
  const root = tmpdir();
  const file = orchestratorStatePath(root);
  ensureParentDir(file);
  const holds = [
    { provider: "deepinfra", until: 1_700_000_000_000, kind: "rate-limit" },
    { until: 1_700_000_100_000, kind: "connection" },
  ];
  writeOrchestratorInfo(root, { pid: process.pid, startedAt: 1, roles: [], providerHolds: holds });
  assert.deepEqual(readOrchestratorInfo(root)?.providerHolds, holds, "a well-formed list round-trips");

  // A foreign entry (a non-finite until, a missing kind, a non-string provider) drops while a
  // well-formed sibling stays; the guarded list is kept, not dropped wholesale. Written raw to
  // the file (bypassing writeOrchestratorInfo's type signature) to model a hand-edited or
  // future-format block crossing the boundary.
  fs.writeFileSync(
    file,
    JSON.stringify({
      pid: process.pid,
      startedAt: 1,
      roles: [],
      providerHolds: [
        { provider: "deepinfra", until: "soon", kind: "rate-limit" },
        { provider: "deepinfra", kind: "rate-limit" },
        { provider: 7, until: 1_700_000_000_000, kind: "rate-limit" },
        { provider: "openai", until: 1_700_000_000_000, kind: "rate-limit" },
        "nope",
      ],
    }),
  );
  assert.deepEqual(readOrchestratorInfo(root)?.providerHolds, [
    { provider: "openai", until: 1_700_000_000_000, kind: "rate-limit" },
  ]);
});

test("readOrchestratorInfo keeps a model check's display label and reads an older row without one", () => {
  const root = tmpdir();
  const checks: ModelCheckInfo[] = [
    { pair: "?/?", label: "pi default", status: "failed", seams: ["feature"] },
    { pair: "hf/deepseek", status: "verified", seams: [] },
  ];
  writeOrchestratorInfo(root, { pid: 1, startedAt: 1, roles: [], modelChecks: checks });
  // The label rides the published info file to the alert and the doctor row; the older row
  // without one still reads, and its surfaces fall back to `pair`.
  assert.deepEqual(readOrchestratorInfo(root)?.modelChecks, checks);
});

test("readOrchestratorInfo keeps a numeric stopsAt and drops a string one", () => {
  const root = tmpdir();
  const file = orchestratorStatePath(root);
  ensureParentDir(file);
  fs.writeFileSync(file, JSON.stringify({ pid: process.pid, startedAt: 1, roles: ["a"], stopsAt: 123 }));
  assert.equal(readOrchestratorInfo(root)?.stopsAt, 123);
  fs.writeFileSync(file, JSON.stringify({ pid: process.pid, startedAt: 1, roles: ["a"], stopsAt: "soon" }));
  const info = readOrchestratorInfo(root);
  assert.equal(info?.stopsAt, undefined);
  assert.deepEqual(info?.roles, ["a"]);
});

test("readOrchestratorInfo keeps a well-formed checkPermits and drops a malformed one", () => {
  const root = tmpdir();
  const file = orchestratorStatePath(root);
  ensureParentDir(file);
  const checkPermits = { inUse: 2, limit: 2, waiting: 1 };
  fs.writeFileSync(file, JSON.stringify({ pid: process.pid, startedAt: 1, roles: ["a"], checkPermits }));
  assert.deepEqual(readOrchestratorInfo(root)?.checkPermits, checkPermits);
  fs.writeFileSync(file, JSON.stringify({ pid: process.pid, startedAt: 1, roles: ["a"], checkPermits: { inUse: "2", limit: 2, waiting: 0 } }));
  const info = readOrchestratorInfo(root);
  assert.equal(info?.checkPermits, undefined);
  assert.deepEqual(info?.roles, ["a"]);
});

test("readOrchestratorInfo keeps a well-formed slotPool and drops a malformed one", () => {
  const root = tmpdir();
  const file = orchestratorStatePath(root);
  ensureParentDir(file);
  const base = { pid: 42, startedAt: 1234, roles: ["feature"] };
  fs.writeFileSync(file, JSON.stringify({ ...base, slotPool: { leased: 8, limit: 8, waiting: 2 } }));
  assert.deepEqual(readOrchestratorInfo(root)?.slotPool, { leased: 8, limit: 8, waiting: 2 });
  fs.writeFileSync(file, JSON.stringify({ ...base, slotPool: { leased: "8", limit: 8, waiting: 0 } }));
  const info = readOrchestratorInfo(root);
  assert.equal(info?.slotPool, undefined);
  assert.equal(info?.pid, 42);
});
