/** The worktree-use registry (src/git/worktree-use.ts, plans/disk-floor.md part 2/4): the
 * in-process in-use count, the durable last-used record, and the claim/release handshake that
 * keeps a `useWorktree` from starting in a half-cleaned tree. Candidate ordering built on the
 * registry is pinned in test/team-reclaim.test.ts. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnLockHolder, stopChild } from "./helpers/child-process.js";

import {
  beginWorktreeUse,
  claimForReclaim,
  isReclaimInProgress,
  isWorktreeInUse,
  readWorktreeUse,
  releaseReclaim,
  useWorktree,
} from "../src/git/worktree-use.js";
import { worktreeUsePath, worktreesDir } from "../src/paths.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";

/** A throwaway worktree-shaped directory, distinct per test so the process-global live map
 * never carries state across tests. */
function useDir(prefix: string): string {
  const dir = path.join(worktreesDir(tmpdir(prefix)), "feature");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

test("useWorktree runs fn, releases once, and records lastUsedAt durably", async () => {
  const root = tmpdir("wt-use-record-");
  const dir = useDir("wt-use-record-wt-");
  const release = await beginWorktreeUse(root, dir);
  assert.equal(isWorktreeInUse(dir), true);
  release();
  release(); // idempotent
  assert.equal(isWorktreeInUse(dir), false);
  const registry = readWorktreeUse(root);
  assert.equal(typeof registry["feature"]?.lastUsedAt, "number");

  let ran = false;
  const value = await useWorktree(root, dir, () => {
    ran = true;
    return 7;
  });
  assert.equal(ran, true);
  assert.equal(value, 7);
  assert.equal(isWorktreeInUse(dir), false);
});

test("claimForReclaim refuses while in use and marks the worktree reclaiming", async () => {
  const root = tmpdir("wt-use-claim-");
  const dir = useDir("wt-use-claim-wt-");
  const release = await beginWorktreeUse(root, dir);
  assert.equal(claimForReclaim(dir), false, "in use");
  release();
  assert.equal(claimForReclaim(dir), true);
  assert.equal(isReclaimInProgress(dir), true);
  assert.equal(claimForReclaim(dir), false, "already claimed");
  releaseReclaim(root, dir, 1_700_000_000_000);
  assert.equal(isReclaimInProgress(dir), false);
  const registry = readWorktreeUse(root);
  assert.equal(registry["feature"]?.reclaimedAt, 1_700_000_000_000);
});

// The cross-process read-modify-write race: the orchestrator records a use release in-process while
// `tumwater reclaim` runs as a separate CLI process that seeds the same worktree-use registry.
// Without the lock, the later whole-file write drops the other's field. The child holds the
// worktree-use lock, snapshots the registry, waits to see whether the parent's release arrives (an
// unlocked writer's does; a locked one's waits for the lock), then writes its own stale snapshot.
// The fix serializes the parent's read→write, so both records survive.
test("a concurrent worktree-use write cannot drop another process's update", async () => {
  const root = tmpdir("wt-use-race-");
  const dir = useDir("wt-use-race-wt-");
  const stateDir = path.join(root, ".tumwater", "state");
  const lock = path.join(stateDir, "worktree-use.lock");
  const ready = path.join(root, "child-ready");
  const registryFile = path.join(stateDir, "worktree-use.json");
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(registryFile, "{}");
  const holder = spawnLockHolder({
    lock,
    ready,
    withLock: "withSyncLock",
    before: `const snapshot = JSON.parse(fs.readFileSync(${JSON.stringify(registryFile)}, "utf8"));`,
    until: `JSON.parse(fs.readFileSync(${JSON.stringify(registryFile)}, "utf8")).feature?.lastUsedAt !== undefined`,
    after: `snapshot.other = { lastUsedAt: 1 };
       fs.writeFileSync(${JSON.stringify(registryFile)}, JSON.stringify(snapshot));`,
    missingMessage: "the holder child never took the worktree-use lock",
  });
  try {
    await holder.ready;
    releaseReclaim(root, dir, 1_700_000_000_000);
    await holder.exited;
    const registry = readWorktreeUse(root);
    assert.equal(typeof registry["feature"]?.lastUsedAt, "number", "the parent's release survives");
    assert.equal(typeof registry["other"]?.lastUsedAt, "number", "the child's seeding survives");
  } finally {
    await stopChild(holder);
  }
});

test("a failed registry write on a release warns instead of failing the operation", async () => {
  const root = tmpdir("wt-use-write-fail-");
  const dir = useDir("wt-use-write-fail-wt-");
  // Occupy the durable registry's path with a non-empty directory so writeJsonAtomic's
  // tmp+rename fails (EISDIR). The registry only orders reclaim, so both release paths must
  // warn and let the work they wrapped stand instead of turning it into a failure.
  fs.mkdirSync(worktreeUsePath(root), { recursive: true });
  fs.writeFileSync(path.join(worktreeUsePath(root), "occupied"), "x");
  const value = await useWorktree(root, dir, () => "ok");
  assert.equal(value, "ok");
  assert.equal(isWorktreeInUse(dir), false, "the release still decrements the in-use count");
  assert.equal(claimForReclaim(dir), true);
  releaseReclaim(root, dir, 1_700_000_000_000); // must not throw despite the unwritable registry
  assert.equal(isReclaimInProgress(dir), false);
});

test("a use starting during a reclaim waits for the release before running", async () => {
  const root = tmpdir("wt-use-wait-");
  const dir = useDir("wt-use-wait-wt-");
  assert.equal(claimForReclaim(dir), true);
  let ran = false;
  const pending = useWorktree(root, dir, () => {
    ran = true;
    return "done";
  });
  // Let the microtask queue drain: fn must still not run while the reclaim holds the tree.
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(ran, false);
  releaseReclaim(root, dir, Date.now());
  assert.equal(await pending, "done");
  assert.equal(ran, true);
  assert.equal(isWorktreeInUse(dir), false);
});

test("a past-Date-range registry stamp reads as absent, not as used-forever", () => {
  const root = tmpdir("wt-use-stamp-");
  const file = worktreeUsePath(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // A hand edit's `1e16` (year 318870) parses to a FINITE number past Date's ±8.64e15
  // range, so a finiteness-only gate let it through — and `now - lastUsedAt` then goes
  // hugely negative, below any idle window, so the worktree could never be idle-reclaimed,
  // while a huge `reclaimedAt` reads as reclaimed after every use and blocks the same
  // reclaim. Each reads as absent: the record drops (a never-seen worktree the reclaim pass
  // reseeds with `now`) or the field. Date's exact max instant is in range — and future,
  // dropped by the reader's horizon — so the future-stamp test below covers it.
  fs.writeFileSync(
    file,
    `{"stale":{"lastUsedAt":1e16},` +
      `"half":{"lastUsedAt":1700000000000,"reclaimedAt":1e16}}`,
  );
  const registry = readWorktreeUse(root);
  assert.equal(registry["stale"], undefined, "a past-Date-range lastUsedAt drops the record");
  assert.deepEqual(
    registry["half"],
    { lastUsedAt: 1700000000000 },
    "a past-Date-range reclaimedAt drops the field, the record stays",
  );
});

test("an in-range future registry stamp reads as absent too: a future lastUsedAt never idle-reclaims", () => {
  const root = tmpdir("wt-use-future-");
  const file = worktreeUsePath(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // dateStamp's range test admits any instant inside ±8.64e15, so a hand editor's in-range
  // future stamp passes it — and both stamps here record when something happened, never a
  // deadline, so one ahead of the reading clock was not written within any interval. A
  // future `lastUsedAt` keeps `now - lastUsedAt` negative, below any idle window, so the
  // worktree could never be idle-reclaimed; a future `reclaimedAt` (≥ `lastUsedAt`) fails
  // `(reclaimedAt ?? 0) < lastUsedAt`, blocking the same reclaim. The reader's own horizon
  // catches them: the record drops (the reclaim pass reseeds a never-seen worktree with
  // `now`) or the field. Date's exact max instant is in range — and future — so it drops too.
  const far = Date.now() + 100 * 60 * 60_000;
  fs.writeFileSync(
    file,
    `{"future":{"lastUsedAt":${far}},` +
      `"half":{"lastUsedAt":1700000000000,"reclaimedAt":${far}},` +
      `"edge":{"lastUsedAt":8640000000000000,"reclaimedAt":8640000000000000}}`,
  );
  const registry = readWorktreeUse(root);
  assert.equal(registry["future"], undefined, "an in-range future lastUsedAt drops the record");
  assert.deepEqual(
    registry["half"],
    { lastUsedAt: 1700000000000 },
    "an in-range future reclaimedAt drops the field, the record stays",
  );
  assert.equal(registry["edge"], undefined, "Date's exact max instant is in range, and future");
});
