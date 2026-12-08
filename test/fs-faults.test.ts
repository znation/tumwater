import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { withCountedReads } from "./helpers/fs-faults.js";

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
