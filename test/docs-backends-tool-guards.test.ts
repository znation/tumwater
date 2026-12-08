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
import { writeGuardSettings } from "../src/agent/claude/claude-write-guard.js";
import { patternKillRefusal, PATTERN_KILL_REFUSAL } from "../src/agent/kill-guard.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));

/** The text of the docs/backends.md paragraph that starts with `lead`, up to the first blank
 * line (the file separates paragraphs with blank lines). */
function paragraph(lead: string): string {
  const lines = fs.readFileSync(path.join(ROOT, "docs/backends.md"), "utf8").split("\n");
  const anchor = lines.findIndex((l) => l.startsWith(lead));
  assert.ok(anchor >= 0, `docs/backends.md must contain the ${JSON.stringify(lead)} paragraph`);
  const body: string[] = [lines[anchor] ?? ""];
  for (let i = anchor + 1; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (line.trim() === "") break;
    body.push(line);
  }
  return body.join(" ");
}

/** The inline code spans (backtick fragments) of a paragraph, in order. */
function codeSpans(text: string): string[] {
  return [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? "");
}

test("docs-backends-tool-guards: the tool guards paragraph's two PreToolUse groups match writeGuardSettings", () => {
  const text = paragraph("**The tool guards.**");
  const spans = codeSpans(text);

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
  const text = paragraph("**The tool guards.**");
  const srcPaths = codeSpans(text).filter((s) => s.startsWith("src/") && s.endsWith(".ts"));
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
