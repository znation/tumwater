// The shared passthrough helper and the effort map in src/agent/agent-args.ts, pinned directly:
// the claude, codex and opencode builders each reach it through their own argv, so their tests
// do not show the error's module prefix, the exact reserved-flag match, or the effort map's
// full key set. The doc comments are the contract here.
import test from "node:test";
import assert from "node:assert/strict";
import { appendPassthroughArgs, EFFORT_BY_THINKING } from "../src/agent/agent-args.js";

const RESERVED: ReadonlySet<string> = new Set(["--model", "-m"]);

test("appendPassthroughArgs appends passthrough args after the existing argv, in order", () => {
  const args = ["claude", "-p"];
  appendPassthroughArgs(args, ["--debug", "--zzz-custom"], RESERVED, "claudeArgs");
  assert.deepEqual(args, ["claude", "-p", "--debug", "--zzz-custom"]);
});

test("appendPassthroughArgs treats an absent passthrough as no args", () => {
  const args = ["claude"];
  appendPassthroughArgs(args, undefined, RESERVED, "claudeArgs");
  appendPassthroughArgs(args, [], RESERVED, "claudeArgs");
  assert.deepEqual(args, ["claude"]);
});

test("appendPassthroughArgs refuses a reserved flag in both its bare and --flag=value spellings", () => {
  for (const arg of ["--model", "--model=x", "-m", "-m=x"]) {
    assert.throws(
      () => appendPassthroughArgs([], [arg], RESERVED, "codexArgs"),
      (err: unknown) =>
        err instanceof Error &&
        err.message ===
          `codexArgs: passthrough arg ${JSON.stringify(arg)} repeats a flag tumwater sets ` +
            `(${arg.split("=", 1)[0]} is reserved) — drop it from your passthrough args`,
      arg,
    );
  }
});

test("appendPassthroughArgs matches the whole flag, not a prefix or a value that mentions it", () => {
  // A flag that merely starts with a reserved name, or carries one in its value, is not a repeat.
  const args: string[] = [];
  appendPassthroughArgs(args, ["--model-tier", "--label=--model", "-mx"], RESERVED, "claudeArgs");
  assert.deepEqual(args, ["--model-tier", "--label=--model", "-mx"]);
});

test("appendPassthroughArgs names the module that blocked the arg in the error", () => {
  assert.throws(
    () => appendPassthroughArgs([], ["-m"], RESERVED, "opencodeArgs"),
    (err: unknown) => err instanceof Error && err.message.startsWith("opencodeArgs: passthrough arg "),
  );
});

test("EFFORT_BY_THINKING maps each thinking level to the effort word, and omits ultra", () => {
  // off and minimal clamp to low (the backends' lowest setting); low through max are 1:1.
  assert.deepEqual(EFFORT_BY_THINKING, {
    off: "low",
    minimal: "low",
    low: "low",
    medium: "medium",
    high: "high",
    xhigh: "xhigh",
    max: "max",
  });
  assert.equal(Object.hasOwn(EFFORT_BY_THINKING, "ultra"), false);
});
