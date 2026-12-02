import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { resetProcessCaches } from "../src/process/process-caches.js";
import { defaultConfig } from "../src/config/config.js";
import { buildCheckForPoll } from "../src/build/build-check-poll.js";

// build-check-poll.ts: buildCheckForPoll is the one throttled reader of a project's declared
// check (feeds status's noDeclaredCheck flag and the check-declaration request). It keys its
// cache on the root AND the config's check slice, and reuses within 15 s; these tests pin the
// arms that decide what a caller sees.

test("a root inside the throttle window reuses the first value even when the tree changed", () => {
  resetProcessCaches();
  const root = tmpdir("tumwater-bcp-");
  const cfg = defaultConfig();
  const before = buildCheckForPoll(root, cfg);
  assert.equal(before, null, "a root with no ancestor install reads as no check");
  // The tree gains an installed project under that root; the throttled reader still answers
  // with the first value instead of re-detecting.
  fs.mkdirSync(path.join(root, "node_modules"));
  fs.writeFileSync(
    path.join(root, "package.json"),
    JSON.stringify({ name: "proj", version: "1.0.0", scripts: { test: "vitest" } }),
  );
  const after = buildCheckForPoll(root, cfg);
  assert.equal(after, null, "the second call inside the window stays cached");
});

test("a changed check slice bypasses the throttle and lands within the window", () => {
  resetProcessCaches();
  const root = tmpdir("tumwater-bcp-");
  const first = buildCheckForPoll(root, { ...defaultConfig(), check: { command: "make a" } });
  assert.deepEqual(first, { kind: "command", command: "make a", cwd: root, timeoutMs: 300_000 });
  const second = buildCheckForPoll(root, { ...defaultConfig(), check: { command: "make b" } });
  assert.equal(second?.kind, "command");
  if (second?.kind === "command") {
    assert.equal(second.command, "make b", "the changed check re-detects immediately");
  }
  const again = buildCheckForPoll(root, { ...defaultConfig(), check: { command: "make b" } });
  assert.equal(again, second, "same check slice reuses the cached value");
});

test("a root absent from the throttle cache detects even when a sibling was just cached", () => {
  resetProcessCaches();
  const rootA = tmpdir("tumwater-bcp-");
  const rootB = tmpdir("tumwater-bcp-");
  buildCheckForPoll(rootA, { ...defaultConfig(), check: { command: "make a" } });
  buildCheckForPoll(rootB, { ...defaultConfig(), check: { command: "make b" } });
  const a = buildCheckForPoll(rootA, { ...defaultConfig(), check: { command: "make a" } });
  const b = buildCheckForPoll(rootB, { ...defaultConfig(), check: { command: "make b" } });
  assert.equal(a?.kind, "command");
  assert.equal(b?.kind, "command");
  if (a?.kind === "command" && b?.kind === "command") {
    assert.equal(a.command, "make a");
    assert.equal(b.command, "make b");
  }
});
