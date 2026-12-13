import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import {
  acquireCheckSlot,
  checkSlotDir,
  findTeamRoot,
  releaseCheckSlot,
} from "../src/concurrency/check-slots.js";
import { tmpdir, writeConfig } from "./fixtures/repo-fixtures.js";
import { setEnv } from "./helpers/env.js";
import { sleep } from "./helpers/wait.js";

// The slot ledger is files under a temp root's `.tumwater/state`, so every case drives a fresh
// fake root offline. A team root needs the `.tumwater/state` dir before findTeamRoot claims it.
function teamRoot(): string {
  const root = tmpdir();
  fs.mkdirSync(path.join(root, ".tumwater", "state"), { recursive: true });
  return root;
}

test("findTeamRoot finds the ancestor holding .tumwater/state", () => {
  const root = teamRoot();
  const nested = path.join(root, "a", "b");
  fs.mkdirSync(nested, { recursive: true });
  assert.equal(findTeamRoot(nested), root);
  assert.equal(findTeamRoot(tmpdir()), null, "a dir with no .tumwater/state ancestor has no team root");
});

// A stale .tumwater/state at the OS temp ROOT is poison, not a team root (BUGS.md 2026-11-16):
// findTeamRoot's isOsTempRoot guard must ignore it. The guard itself is pinned in
// test/paths.test.ts (the pure isOsTempRoot unit test); the in-process poison variant removed in
// f85f56e5 was fragile because it built the poison with a raw mkdtempSync under os.tmpdir()
// (tripping the tmpdir() convention guard) and asserted null, which a stale .tumwater/state
// further up decides. This one poisons a tmpdir() child (the per-run root sweeps it), redirects
// TMPDIR onto it so it IS the temp root, and asserts only what the guard promises.
test("findTeamRoot never claims a stale .tumwater/state at the OS temp root", () => {
  const poison = tmpdir("temp-root-poison-");
  fs.mkdirSync(path.join(poison, ".tumwater", "state"), { recursive: true });
  const restore = setEnv("TMPDIR", poison); // os.tmpdir() re-reads TMPDIR on each call
  try {
    assert.notEqual(findTeamRoot(poison), poison, "the temp root's own ledger is not a team root");
    const real = path.join(poison, "checkout"); // a team root in a CHILD of the temp root
    fs.mkdirSync(path.join(real, ".tumwater", "state"), { recursive: true });
    const nested = path.join(real, "a", "b");
    fs.mkdirSync(nested, { recursive: true });
    assert.equal(findTeamRoot(nested), real, "the guard is not overbroad: a root below the temp root is still found");
  } finally {
    restore();
  }
});

test("at cap 1 a second acquire waits until the first slot is released", async () => {
  const root = teamRoot();
  const first = await acquireCheckSlot(root, 1, 2_000);
  assert.ok(first !== null, "the first acquire claims the only slot");
  let granted = false;
  const pending = acquireCheckSlot(root, 1, 2_000).then((s) => {
    granted = s !== null;
    return s;
  });
  await sleep(150);
  assert.equal(granted, false, "the second acquire is still waiting while the first holds the only slot");
  releaseCheckSlot(first);
  const second = await pending;
  assert.equal(second, first, "the freed slot is claimed by the waiter");
  releaseCheckSlot(second);
});

test("a slot dir whose pid file names a dead pid is reclaimed", async () => {
  const root = teamRoot();
  const dir = checkSlotDir(root, 0);
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, "pid"), "99999999");
  const slot = await acquireCheckSlot(root, 1, 2_000);
  assert.equal(slot, dir, "the ledger claimed the dead holder's own slot dir");
  releaseCheckSlot(slot);
});

test("releaseCheckSlot leaves a slot dir another pid now owns", async () => {
  const root = teamRoot();
  const slot = await acquireCheckSlot(root, 1, 1_000);
  assert.ok(slot !== null);
  // Simulate the slot being stolen from under us (a successor's claim or a hand-written dir).
  fs.writeFileSync(path.join(slot, "pid"), "12345");
  releaseCheckSlot(slot);
  assert.ok(fs.existsSync(slot), "a robbed holder must not delete its successor's slot dir");
  fs.rmSync(slot, { recursive: true, force: true });
});

test("an all-held ledger returns null once the wait budget is spent", async () => {
  const root = teamRoot();
  const cap = 2;
  assert.ok(await acquireCheckSlot(root, cap, 200));
  assert.ok(await acquireCheckSlot(root, cap, 200));
  const startedAt = Date.now();
  assert.equal(await acquireCheckSlot(root, cap, 150), null, "no slot frees within the budget");
  assert.ok(Date.now() - startedAt >= 100, "the caller actually waited, not a spuriously-null first pass");
});

test("two check-permit.mjs suite runs under a cap of 1 do not overlap on the host", { timeout: 30_000 }, async () => {
  const root = teamRoot();
  writeConfig(root, { maxConcurrentChecks: 1 });
  const startFile = path.join(root, "starts");
  const endFile = path.join(root, "ends");
  // The wrapped suite: record its start, hold ~300 ms so an overlapping run would overlap it, then
  // record its end. It runs AFTER its slot is claimed, so at a cap of 1 the two runs' intervals
  // literally cannot overlap regardless of host load.
  const suite = `const fs=require('fs');const s=Date.now();fs.appendFileSync(process.argv[1],s+'\\n');setTimeout(()=>fs.appendFileSync(process.argv[2],s+'\\n'),300);`;
  const script = path.resolve("scripts/check-permit.mjs");
  const run = () =>
    new Promise<void>((resolve, reject) => {
      const p = spawn(process.execPath, [script, process.execPath, "-e", suite, startFile, endFile], {
        cwd: root,
        stdio: ["ignore", "inherit", "inherit"],
      });
      p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`check-permit.mjs exited ${code}`))));
      p.on("error", reject);
    });
  await Promise.all([run(), run()]);
  const starts = fs.readFileSync(startFile, "utf8").trim().split("\n").map(Number).sort((a, b) => a - b);
  const ends = fs.readFileSync(endFile, "utf8").trim().split("\n").map(Number).sort((a, b) => a - b);
  assert.equal(starts.length, 2, "both suites ran");
  assert.equal(ends.length, 2);
  assert.ok(
    ends[0]! <= starts[1]!,
    `the two suites overlapped (first ended ${ends[0]} after second started ${starts[1]})`,
  );
});

// --- check-permit.mjs wrapper ------------------------------------------------

test("check-permit.mjs with no command prints usage and exits 2", { timeout: 30_000 }, () => {
  const script = path.resolve("scripts/check-permit.mjs");
  // spawnSync (not spawn) so stderr is fully drained before it is asserted on: a child's "exit"
  // can fire before its stdio streams close, truncating a warning written just before exit.
  const { status, stderr } = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.equal(status, 2);
  assert.match(stderr, /usage: node scripts\/check-permit\.mjs <cmd>/);
});

test("check-permit.mjs exits 1 with a failed-to-start warning when the wrapped command cannot be spawned", { timeout: 30_000 }, () => {
  const script = path.resolve("scripts/check-permit.mjs");
  const { status, stderr } = spawnSync(
    process.execPath,
    [script, "tumwater-nonexistent-binary-for-test", "--definitely-not-a-thing"],
    // A fresh cwd with no .tumwater/state ancestor: the wrapper takes no slot and warns. The
    // timeout bounds a host that somehow finds a ledger, since spawnSync blocks the test timeout.
    { cwd: tmpdir(), encoding: "utf8", timeout: 20_000 },
  );
  assert.equal(status, 1);
  assert.match(stderr, /failed to start tumwater-nonexistent-binary-for-test/);
});

test("check-permit.mjs exits 1 and names the signal when the wrapped command is killed by a signal", { timeout: 30_000 }, () => {
  const script = path.resolve("scripts/check-permit.mjs");
  // A fresh cwd with no .tumwater/state ancestor: the wrapper takes no slot, so the kill is
  // the child's own, not the wrapper forwarding a signal it received itself.
  const { status, stderr } = spawnSync(
    process.execPath,
    [script, process.execPath, "-e", "process.kill(process.pid, \"SIGKILL\")"],
    { cwd: tmpdir(), encoding: "utf8", timeout: 20_000 },
  );
  assert.equal(status, 1);
  assert.match(stderr, /the check command was killed by SIGKILL; no exit code to propagate/);
});

// A ledger whose parent dir cannot be created (an unwritable .tumwater/state) must degrade to
// running the suite unpermitted with a one-line warning — the script's header contract: the
// ledger is a throttle, never a gate on the suite. Skipped as root, where chmod cannot deny.
test("check-permit.mjs runs the suite unpermitted with a warning when the slot ledger cannot be created", {
  timeout: 30_000,
  skip: typeof process.getuid === "function" && process.getuid() === 0,
}, () => {
  const root = teamRoot();
  const state = path.join(root, ".tumwater", "state");
  fs.chmodSync(state, 0o555);
  try {
    const script = path.resolve("scripts/check-permit.mjs");
    const { status, stderr } = spawnSync(
      process.execPath,
      [script, process.execPath, "-e", ""],
      { cwd: root, encoding: "utf8", timeout: 20_000 },
    );
    assert.equal(status, 0, "the wrapped suite ran despite the unavailable ledger");
    assert.match(stderr, /check-slot ledger unavailable .*running the suite unpermitted/);
  } finally {
    fs.chmodSync(state, 0o755);
  }
});
