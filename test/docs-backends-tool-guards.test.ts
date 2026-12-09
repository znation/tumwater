// Pins docs/backends.md's "**The tool guards.**" paragraph to the code it cites, so the prose
// cannot quote a dead fact: dropping a PreToolUse group or renaming a matcher in
// writeGuardSettings fails the groups check, moving a cited rule file fails the paths check, and
// dropping pi-extension's import of the shared kill rule fails the shared-rule check. The hook
// behavior itself is tested in test/write-guard.test.ts and test/claude-args.test.ts; this file
// only pins the doc. Fail-open is not re-pinned here: test/write-guard.test.ts's
// `runHook(settings, "not json")` case already covers "a broken hook lets the call through".
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { backendsParagraph, backendsCodeSpans } from "./helpers/backends-doc.js";
import { writeGuardSettings } from "../src/agent/claude/claude-write-guard.js";
import { patternKillRefusal, PATTERN_KILL_REFUSAL } from "../src/agent/kill-guard.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));

test("docs-backends-tool-guards: the tool guards paragraph's two PreToolUse groups match writeGuardSettings", () => {
  const text = backendsParagraph("**The tool guards.**");
  const spans = backendsCodeSpans(text);

  const settings = JSON.parse(writeGuardSettings(tmpdir())) as {
    hooks?: { PreToolUse?: { matcher?: string }[] };
  };
  const groups = settings.hooks?.PreToolUse;
  assert.ok(Array.isArray(groups), "writeGuardSettings must produce a hooks.PreToolUse array");
  assert.equal(
    groups.length,
    2,
    `docs/backends.md says claude's --settings carries two PreToolUse hook groups, but writeGuardSettings emits ${groups.length}`,
  );
  assert.deepEqual(
    groups.map((g) => g.matcher),
    ["Edit|Write", "Bash"],
    "docs/backends.md's tool guards paragraph describes the write guard's `Edit|Write` group and the kill guard's `Bash` group, in that order",
  );

  for (const matcher of ["Edit|Write", "Bash"]) {
    assert.ok(
      spans.includes(matcher),
      `docs/backends.md's tool guards paragraph must name the \`${matcher}\` matcher the settings carry`,
    );
  }
});

test("docs-backends-tool-guards: the tool guards paragraph's cited src paths exist", () => {
  const text = backendsParagraph("**The tool guards.**");
  const srcPaths = backendsCodeSpans(text).filter((s) => s.startsWith("src/") && s.endsWith(".ts"));
  assert.ok(srcPaths.length >= 3, `the tool guards paragraph must cite the three rule-home paths, found ${srcPaths.length}`);
  for (const p of srcPaths) {
    assert.ok(
      fs.existsSync(path.join(ROOT, p)),
      `docs/backends.md's tool guards paragraph cites \`${p}\`, but no such file exists in the repo`,
    );
  }
});

test("docs-backends-tool-guards: pi's kill-guard extension carries the same rule as claude's", () => {
  const source = fs.readFileSync(path.join(ROOT, "src/pi-extension/kill-guard.ts"), "utf8");
  assert.ok(
    source.includes('from "../agent/kill-guard.js"'),
    "docs/backends.md says pi's kill-guard extension carries the shared rule in src/agent/kill-guard.ts, but src/pi-extension/kill-guard.ts no longer imports it",
  );
  assert.ok(
    source.includes("patternKillRefusal") && source.includes("PATTERN_KILL_REFUSAL"),
    "src/pi-extension/kill-guard.ts must import patternKillRefusal and PATTERN_KILL_REFUSAL from the shared rule",
  );
  // The shared rule the doc points at really exports both names.
  assert.equal(typeof patternKillRefusal, "function");
  assert.equal(typeof PATTERN_KILL_REFUSAL, "string");
});
