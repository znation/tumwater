// The suite-rerun tripwire guard (BUGS.md 2026-12-07, coverage role): the reviewer's
// suite-rerun detection (src/review/suite-rerun.ts) was deleted along with its last production
// caller in 919489e3e's cleanup, but its module, its tests, and comments claiming live wiring
// outlived it — 100% line-covered and green while nothing invoked it. This guard pins the
// retirement: the module stays deleted, and the PiStreamParser's now-unused `onToolCallStart`
// hook does not come back dressed as live wiring. If a future change genuinely re-wires suite-
// rerun counting, it must land with a pipeline-level test that replaces this guard.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";

const srcRoot = path.join(repoRoot(path.dirname(fileURLToPath(import.meta.url))), "src");

function srcFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...srcFiles(full));
    else if (entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

test("the suite-rerun tripwire stays retired: module gone, no live-wiring claims in src", () => {
  assert.ok(!fs.existsSync(path.join(srcRoot, "review", "suite-rerun.ts")), "the orphan module stays deleted");
  const hits = srcFiles(srcRoot).filter(
    (f) => /suite-rerun|suiteRerunWarning|onToolCallStart/.test(fs.readFileSync(f, "utf8")),
  );
  assert.deepEqual(
    hits,
    [],
    `no src file may name the tripwire or its hook — stale claims are how the wiring died unnoticed; ${hits.join(", ")}`,
  );
});
