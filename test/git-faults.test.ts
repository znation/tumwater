import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { makeRepo, sh } from "./fixtures/repo-fixtures.js";
import { withUnreadableIndex } from "./helpers/git-faults.js";

// withUnreadableIndex's restore captures the index's original mode instead of hardcoding 0o644:
// the index's mode is whatever the environment wrote it, and a hardcoded restore would silently
// change it for later tests sharing the repo. 0o600 is chosen so the old hardcoded 0o644
// restoration fails this pin.

test("withUnreadableIndex restores the index's exact original mode", async () => {
  const dir = makeRepo();
  const index = path.resolve(dir, sh(dir, "git", "rev-parse", "--git-path", "index"));
  fs.chmodSync(index, 0o600);
  const result = await withUnreadableIndex(dir, async () => "ok");
  assert.equal(result, "ok", "the body's result passes through");
  assert.equal(fs.statSync(index).mode & 0o7777, 0o600, "the exact original mode is not restored");
});

test("withUnreadableIndex restores the index's exact mode when the body rejects", async () => {
  const dir = makeRepo();
  const index = path.resolve(dir, sh(dir, "git", "rev-parse", "--git-path", "index"));
  fs.chmodSync(index, 0o600);
  await assert.rejects(
    async () =>
      withUnreadableIndex(dir, async () => {
        throw new Error("body failed");
      }),
    /body failed/,
  );
  assert.equal(fs.statSync(index).mode & 0o7777, 0o600, "a rejecting body must not leak the unreadable mode");
});
