import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { withCountedReads, withReadOnlyDir } from "./helpers/fs-faults.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";

// The helper's contract: the readFileSync patch it plants lasts only for `body` — a body
// that throws synchronously must restore the entry before the throw reaches the test, or the
// patch leaks into every later test in the same process.

test("withCountedReads restores fs.readFileSync when the body throws synchronously", () => {
  const fsx = fs as unknown as { readFileSync: unknown };
  const before = fsx.readFileSync;
  assert.throws(
    () =>
      withCountedReads(() => {
        throw new Error("body failed");
      }),
    /body failed/,
  );
  assert.equal(fsx.readFileSync, before, "the patched readFileSync leaked past a synchronous throw");
});

test("withCountedReads restores fs.readFileSync when the body rejects", async () => {
  const fsx = fs as unknown as { readFileSync: unknown };
  const before = fsx.readFileSync;
  await assert.rejects(
    async () => {
      await withCountedReads(async () => {
        throw new Error("body failed");
      });
    },
    /body failed/,
  );
  assert.equal(fsx.readFileSync, before, "the patched readFileSync leaked past a rejected body");
});

// withReadOnlyDir's restore captures the dir's original mode instead of hardcoding one: the
// fixtures land on mkdtemp's 0o700, so a hardcoded 0o755 restore would leave every dir it
// touched at a different mode than the caller set. 0o750 is chosen so all three plausible
// restorations (the exact mode, a hardcoded 0o755, or mkdtemp's 0o700) differ from each other.

test("withReadOnlyDir restores the dir's exact original mode", () => {
  const dir = tmpdir();
  fs.chmodSync(dir, 0o750);
  withReadOnlyDir(dir, () => {
    assert.equal(fs.statSync(dir).mode & 0o7777, 0o555, "the body runs read-only");
  });
  assert.equal(fs.statSync(dir).mode & 0o7777, 0o750, "the exact original mode is not restored");
});

test("withReadOnlyDir restores the exact mode when the body throws", () => {
  const dir = tmpdir();
  fs.chmodSync(dir, 0o750);
  assert.throws(
    () =>
      withReadOnlyDir(dir, () => {
        throw new Error("body failed");
      }),
    /body failed/,
  );
  assert.equal(fs.statSync(dir).mode & 0o7777, 0o750, "a synchronous throw must not leak the read-only mode");
});

test("withReadOnlyDir restores the exact mode when an async body rejects", async () => {
  const dir = tmpdir();
  fs.chmodSync(dir, 0o750);
  await assert.rejects(
    async () =>
      withReadOnlyDir(dir, async () => {
        throw new Error("body failed");
      }),
    /body failed/,
  );
  assert.equal(fs.statSync(dir).mode & 0o7777, 0o750, "a rejected async body must not leak the read-only mode");
});
