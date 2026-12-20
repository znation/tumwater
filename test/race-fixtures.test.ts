import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  collisionPinnedCommit,
  holdChildUnderSaturation,
  RACE_COLLISION_STAMP,
  slowFirstCallShim,
  type SaturationHold,
} from "./fixtures/race-fixtures.js";
import { makeRepo, sh, tmpdir } from "./fixtures/repo-fixtures.js";

// Contract tests for test/fixtures/race-fixtures.ts, the shared reproducers for the
// time/load-window race family. Each expected value is derived from the inputs (the hold
// the caller imposed, the delay the caller named, the stamp the pinner exports) — never
// by calling the code under test to compute it.

test("a child held past a 1 s deadline observes elapsed at or above the hold on resume", async () => {
  const holdMs = 1_000;
  const hold: SaturationHold = await holdChildUnderSaturation({ holdMs, childBudgetMs: 300 });
  const { pid, elapsedMs } = hold;
  assert.ok(pid > 0, "the stand-in reports the child's pid");
  // The child's own clock spans the stop: without the hold it would report ~300 ms, so a
  // reading at or above the imposed hold is the pause, proven from inside the child.
  assert.ok(elapsedMs >= holdMs, `observed elapsed ${elapsedMs} ms covers the ${holdMs} ms hold`);
});

test("the stand-in's hard timeout reaps the child by pid instead of outliving it", async () => {
  // A child that never answers (here: held far past the leash) must not outlive the
  // helper — the bar BUGS-FIXED.md:439's throwaway probe had to hand-roll.
  const err = await holdChildUnderSaturation({ holdMs: 60_000, hardTimeoutMs: 200 }).then(
    () => null,
    (e: unknown) => e as Error & { pid?: number },
  );
  assert.ok(err instanceof Error, "the wedged hold rejects");
  assert.match(err.message, /hard timeout/);
  const pid = (err as Error & { pid?: number }).pid;
  assert.ok(typeof pid === "number" && pid > 0, "the rejection names the child's pid");
  assert.throws(() => process.kill(pid as number, 0), "the child is reaped, by its pid");
});

test("the shim slows exactly the first call and leaves later calls unslowed", () => {
  const dir = tmpdir();
  const delayMs = 1_200;
  const shim = slowFirstCallShim(dir, "probe", delayMs);
  const run = (): number => {
    const started = Date.now();
    execFileSync(shim, ["--version"], { encoding: "utf8" });
    return Date.now() - started;
  };
  const first = run();
  const second = run();
  const third = run();
  assert.ok(first >= delayMs, `the first call slept its ${delayMs} ms delay, observed ${first} ms`);
  assert.ok(second < delayMs / 2, `the second call ran unslowed, observed ${second} ms`);
  assert.ok(third < delayMs / 2, `the third call ran unslowed, observed ${third} ms`);
  const calls = fs.readFileSync(path.join(dir, ".probe.calls"), "utf8").trim();
  assert.equal(calls, "3", "the counter beside the shim counts every call");
});

test("two commits pinned by the pinner share one exact author and committer stamp", () => {
  const dir = makeRepo();
  fs.writeFileSync(path.join(dir, "a.txt"), "a\n");
  collisionPinnedCommit(dir, "pinned one");
  fs.writeFileSync(path.join(dir, "b.txt"), "b\n");
  collisionPinnedCommit(dir, "pinned two");
  // Epoch seconds from the exported stamp — the input's own instant, read back through
  // git rather than recomputed by anything the fixture does.
  const expected = String(Math.floor(Date.parse(RACE_COLLISION_STAMP) / 1000));
  const rows = sh(dir, "git", "log", "-2", "--format=%at %ct").split("\n");
  assert.equal(rows.length, 2, "the log shows exactly the two pinned commits");
  for (const row of rows) {
    assert.equal(row, `${expected} ${expected}`, `both stamps read back as the pinned instant: ${row}`);
  }
});
