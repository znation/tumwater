import test from "node:test";
import assert from "node:assert/strict";
import { ctxCwd } from "../src/pi-extension/ctx-cwd.js";

// The extensions' one shared reader of a pi handler ctx's cwd (src/pi-extension/ctx-cwd.ts):
// write-guard's `tool_call` guard and checkpoint's `turn_end` and `session_before_compact`
// handlers each git-read or path-check against the worktree the run is in, and pi hands
// handlers a ctx whose `cwd` is unvalidated — a torn or foreign wire shape can carry a
// non-string or no ctx at all. The rule is a string `ctx.cwd` passes through untouched (the
// helper checks typeof and nothing else), else `process.cwd()` — the run's own directory, the
// same value the three pre-helper sites hand-spelled — and it never throws: the callers' tests
// all pass a string cwd, so this file pins the fallback arm's consequence directly.

test("ctxCwd returns a string ctx.cwd as-is, empty string included", () => {
  assert.equal(ctxCwd({ cwd: "/w" }), "/w");
  // The rule is the typeof check, so the empty string is a cwd like any other — it is not
  // treated as missing (the claude hook's separate "" rule lives in claude-write-guard.ts).
  assert.equal(ctxCwd({ cwd: "" }), "");
});

test("ctxCwd falls back to the run's directory when the ctx or its cwd is torn, and never throws", () => {
  // Every shape pi could hand a handler without a usable string cwd — no ctx, no cwd key, a
  // number, null, an object, an array, a boolean — reads as process.cwd(), the run's own
  // directory. Any throw on a torn shape would fail here: the iteration itself is the
  // never-throws pin, and each result must equal the contract's fallback.
  const torn = [
    undefined,
    {},
    { cwd: 42 },
    { cwd: null },
    { cwd: {} },
    { cwd: { path: "/w" } },
    { cwd: ["x"] },
    { cwd: true },
  ];
  for (const ctx of torn) {
    assert.equal(ctxCwd(ctx), process.cwd(), `torn shape ${JSON.stringify(ctx)} falls back to the run's directory`);
  }
});
