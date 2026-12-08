// Pins docs/backends.md's codex "**The write guard.**" and "**The kill guard.**" paragraphs to the
// code they cite, so the prose cannot quote a dead fact: a renamed matcher, a second `hooks.*` `-c`
// value, a moved `patternKillRefusal`, a renamed trust-cache file or a dropped all-or-none trust
// gate fails the case that names it, with the claim and both sides in the message. The behavior
// itself is tested in test/codex-write-guard.test.ts, test/codex-kill-guard.test.ts,
// test/codex-hook-trust.test.ts and test/codex-run.test.ts; this file only pins the doc.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { patternKillRefusal, PATTERN_KILL_REFUSAL } from "../src/agent/kill-guard.js";
import {
  codexHookArg,
  codexHookTrustArg,
  codexWriteGuardDefinition,
} from "../src/agent/codex/codex-write-guard.js";
import { codexKillGuardDefinition } from "../src/agent/codex/codex-kill-guard.js";
import { codexArgs, HARNESS_CODEX_FLAGS, isHarnessCodexConfigKey } from "../src/agent/codex/codex-args.js";
import { codexHookTrustPath } from "../src/paths.js";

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

/** A repo file's text, read from the source tree (the doc cites `.ts` paths, not the build). */
function source(rel: string): string {
  const file = path.join(ROOT, rel);
  assert.ok(fs.existsSync(file), `${rel} must exist — docs/backends.md and this file cite it`);
  return fs.readFileSync(file, "utf8");
}

/** Where `rel`'s import of `name` resolves, repo-relative, or null when it does not import it.
 * A `.js` specifier is read as its `.ts` source, which is what the doc's cited paths name. */
function importHome(rel: string, name: string): string | null {
  const from = path.dirname(path.join(ROOT, rel));
  for (const m of source(rel).matchAll(/import\s*\{([^}]*)\}\s*from\s*"(\.[^"]+)"/g)) {
    const names = (m[1] ?? "").split(",").map((s) => s.trim()).filter((s) => s !== "");
    if (!names.includes(name)) continue;
    const spec = (m[2] ?? "").replace(/\.js$/, ".ts");
    return path.relative(ROOT, path.resolve(from, spec));
  }
  return null;
}

/** A file's text with every run of whitespace collapsed to one space, so a pin survives a rewrap
 * without giving up on naming the exact line it pins. */
function flat(rel: string): string {
  return source(rel).replace(/\s+/g, " ");
}

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

test("docs-backends-codex-guards: the write guard paragraph's hook, matcher and cache file match the code", () => {
  const text = paragraph("**The write guard.**");
  const spans = codeSpans(text);

  // The paragraph's three quoted facts: the tool, the flag that installs the hook, the cache file.
  for (const span of ["apply_patch", "-c", "codex-hook-trust.json"]) {
    assert.ok(
      spans.includes(span),
      `docs/backends.md's write guard paragraph must quote \`${span}\`, but its code spans are ${JSON.stringify(spans)}`,
    );
  }

  // The matcher the PreToolUse hook is registered with (codex-write-guard.ts's HOOK_MATCHER, read
  // through the definition the backend installs).
  assert.equal(
    codexWriteGuardDefinition().matcher,
    "^apply_patch$",
    "docs/backends.md says codex's write guard is a PreToolUse hook on `apply_patch`, but the installed definition's matcher is not ^apply_patch$",
  );

  // The hook codex runs, and the rule behind it: both codex hook entry points reach their shared
  // rule home, and the write rule's home is the one pi, claude and OpenCode also import.
  assert.equal(
    importHome("src/agent/codex/codex-write-guard-hook.ts", "codexWriteRefusal"),
    "src/agent/codex/codex-write-guard.ts",
    "docs/backends.md says the write guard is a hook codex runs, but codex-write-guard-hook.ts no longer calls codex-write-guard.ts's codexWriteRefusal",
  );
  for (const rel of [
    "src/agent/codex/codex-write-guard.ts",
    "src/agent/claude/claude-write-guard.ts",
    "src/pi-extension/write-guard.ts",
    "src/agent/opencode/write-guard-plugin/index.ts",
  ]) {
    assert.equal(
      importHome(rel, "strayWriteRefusal"),
      "src/agent/write-guard.ts",
      `docs/backends.md says codex's apply_patch rides "the same write guard pi, claude and OpenCode runs carry", but ${rel} no longer imports strayWriteRefusal from src/agent/write-guard.ts`,
    );
  }

  // The trust layer: the cache file the doc names is the one src/paths.ts builds, and the hash is
  // the one codex reports through its own `hooks/list` (never computed here).
  assert.equal(
    importHome("src/agent/codex/codex-hook-trust.ts", "codexHookTrustPath"),
    "src/paths.ts",
    "docs/backends.md names `codex-hook-trust.json` as the trust cache, but codex-hook-trust.ts no longer takes its path from src/paths.ts",
  );
  assert.equal(
    path.basename(codexHookTrustPath(ROOT)),
    "codex-hook-trust.json",
    `docs/backends.md names the trust cache \`codex-hook-trust.json\`, but src/paths.ts's codexHookTrustPath builds ${path.basename(codexHookTrustPath(ROOT))}`,
  );
  // The hash is read from codex's own reply, not computed here: the lookup sends `hooks/list` and
  // takes the `currentHash` of the `sessionFlags` hook whose command is the definition's.
  const trust = source("src/agent/codex/codex-hook-trust.ts");
  for (const code of ['method: "hooks/list"', 'h.source !== "sessionFlags"', "h.currentHash"]) {
    assert.ok(
      trust.includes(code),
      `docs/backends.md says the hook is trusted by "a hash of its definition that Codex itself reports", but src/agent/codex/codex-hook-trust.ts no longer reads it from codex (missing ${code})`,
    );
  }
});

test("docs-backends-codex-guards: the kill guard paragraph's cited rule, matcher and shapes match the code", () => {
  const text = paragraph("**The kill guard.**");
  const spans = codeSpans(text);

  for (const span of ["Bash", "src/agent/kill-guard.ts", "hooks.PreToolUse", "hooks/list"]) {
    assert.ok(
      spans.includes(span),
      `docs/backends.md's kill guard paragraph must quote \`${span}\`, but its code spans are ${JSON.stringify(spans)}`,
    );
  }

  // The cited rule file exists and still exports the rule both codex and claude ask.
  assert.ok(
    fs.existsSync(path.join(ROOT, "src/agent/kill-guard.ts")),
    "docs/backends.md cites `src/agent/kill-guard.ts` as the shared kill rule, but no such file exists",
  );
  assert.equal(typeof patternKillRefusal, "function", "src/agent/kill-guard.ts must export patternKillRefusal");
  assert.ok(
    PATTERN_KILL_REFUSAL.length > 0,
    "src/agent/kill-guard.ts must export a non-empty PATTERN_KILL_REFUSAL",
  );
  for (const rel of ["src/agent/codex/codex-kill-guard.ts", "src/agent/claude/claude-kill-guard.ts"]) {
    assert.equal(
      importHome(rel, "patternKillRefusal"),
      "src/agent/kill-guard.ts",
      `docs/backends.md says the kill guard's rule is shared in src/agent/kill-guard.ts, but ${rel} no longer imports patternKillRefusal from it`,
    );
  }
  assert.equal(
    importHome("src/agent/codex/codex-kill-guard-hook.ts", "codexKillRefusal"),
    "src/agent/codex/codex-kill-guard.ts",
    "docs/backends.md says every codex run carries the kill guard hook, but codex-kill-guard-hook.ts no longer calls codex-kill-guard.ts's codexKillRefusal",
  );

  // The group's matcher (codex-kill-guard.ts's HOOK_MATCHER, read through the definition the
  // backend installs).
  assert.equal(
    codexKillGuardDefinition().matcher,
    "^Bash$",
    "docs/backends.md says the kill guard is a second PreToolUse group on `Bash`, but the installed definition's matcher is not ^Bash$",
  );

  // The shapes the paragraph names are the ones the rule refuses, and other shell writes pass.
  assert.equal(patternKillRefusal("pkill -f npm"), PATTERN_KILL_REFUSAL, "the paragraph names `pkill`");
  assert.equal(
    patternKillRefusal("ps aux | grep test-runner | xargs kill"),
    PATTERN_KILL_REFUSAL,
    "the paragraph names `ps`/`pgrep` output fed into `kill`",
  );
  assert.equal(
    patternKillRefusal("rm -rf ./dist"),
    null,
    "docs/backends.md says shell writes other than pattern kills stay unchecked, but the rule refuses that command",
  );
});

test("docs-backends-codex-guards: both definitions ride ONE hooks.PreToolUse -c value", () => {
  const text = paragraph("**The kill guard.**");
  assert.ok(
    text.includes("Both definitions ride ONE `hooks.PreToolUse` `-c` value"),
    "docs/backends.md's kill guard paragraph must state that both definitions ride ONE `hooks.PreToolUse` `-c` value",
  );

  // The built values: one `hooks.PreToolUse=` key holding both matcher groups, and one
  // `hooks.state=` table trusting both.
  const definitions = [codexWriteGuardDefinition(), codexKillGuardDefinition()];
  const hookArg = codexHookArg(definitions);
  assert.equal(count(hookArg, "hooks.PreToolUse="), 1, `codexHookArg must emit one hooks.PreToolUse= key, got: ${hookArg}`);
  assert.equal(count(hookArg, "matcher="), 2, `codexHookArg must carry both matcher groups, got: ${hookArg}`);
  assert.ok(
    hookArg.indexOf('matcher="^apply_patch$"') < hookArg.indexOf('matcher="^Bash$"'),
    `the write guard's group must ride first in the one value, got: ${hookArg}`,
  );
  const trustArg = codexHookTrustArg([
    { key: "/<session-flags>/config.toml:pre_tool_use:0:0", hash: "sha256:aaa" },
    { key: "/<session-flags>/config.toml:pre_tool_use:1:0", hash: "sha256:bbb" },
  ]);
  assert.equal(count(trustArg, "hooks.state="), 1, `codexHookTrustArg must emit one hooks.state= table, got: ${trustArg}`);
  assert.equal(count(trustArg, "trusted_hash="), 2, `both trusts must ride the one table, got: ${trustArg}`);

  // The backend installs that pair once, from both guards' definitions, and nothing else adds a
  // second `hooks.*` value (codex is last-wins on the same key).
  const backend = flat("src/agent/codex/codex-backend.ts");
  assert.equal(
    count(source("src/agent/codex/codex-backend.ts"), "codexHookArg("),
    1,
    "docs/backends.md says both definitions ride ONE `-c` value, but codex-backend.ts calls codexHookArg more than once",
  );
  assert.ok(
    backend.includes("[codexWriteGuardDefinition(), codexKillGuardDefinition()]"),
    `codex-backend.ts must install the write guard's and the kill guard's definitions together, got: ${backend.slice(backend.indexOf("codexGuardDefinitions"), backend.indexOf("codexGuardDefinitions") + 200)}`,
  );
  assert.ok(
    backend.includes('["-c", codexHookArg(definitions), "-c", codexHookTrustArg(trustArgs)]'),
    "codex-backend.ts must pass the hook value and the trust value as the one `-c` pair",
  );
  for (const key of ["hooks.PreToolUse", "hooks.state"]) {
    assert.equal(
      isHarnessCodexConfigKey(key),
      true,
      `docs/backends.md says a second \`${key}\` \`-c\` value would replace the first, so tumwater reserves that key against an operator passthrough, but isHarnessCodexConfigKey says otherwise`,
    );
  }
  // The paragraph's closing claim: no argv ever bypasses hook trust.
  assert.ok(
    HARNESS_CODEX_FLAGS.has("--dangerously-bypass-hook-trust"),
    "docs/backends.md says tumwater never passes `--dangerously-bypass-hook-trust`, but codex-args.ts does not reserve that flag",
  );
  assert.ok(
    !codexArgs({ model: "gpt-6.2-sol", prompt: "do it" }).args.includes("--dangerously-bypass-hook-trust"),
    "docs/backends.md says tumwater never passes `--dangerously-bypass-hook-trust`, but codexArgs emits it",
  );
});

test("docs-backends-codex-guards: the failed-lookup sentence points at the behavior that proves it", () => {
  const text = paragraph("**The kill guard.**");
  const sentence = "a lookup that fails for either definition leaves the run carrying neither";
  assert.ok(
    text.includes(sentence),
    `docs/backends.md's kill guard paragraph must state "${sentence}", but it reads: ${text}`,
  );

  // One batch lookup resolves the whole set (the doc's "one batch trust lookup resolves both from
  // Codex's own `hooks/list`"), and the invocation is all-or-none: one definition whose lookup
  // failed leaves the run carrying neither guard.
  const backend = flat("src/agent/codex/codex-backend.ts");
  assert.ok(
    backend.includes("codexHookTrusts(root,") && backend.includes("definitions,"),
    "codex-backend.ts must resolve the whole definition set in one codexHookTrusts batch, as docs/backends.md says",
  );
  assert.ok(
    backend.includes('state?.kind !== "trust"') && backend.includes("allTrusted = false"),
    "docs/backends.md says a failed lookup for either definition leaves the run carrying neither guard, but codex-backend.ts no longer gates the `-c` pair on every definition being trusted",
  );

  // The prose is pinned to the test that exercises that gate, so the sentence cannot drift away
  // from a behavior nobody checks.
  const runTest = source("test/codex-run.test.ts");
  assert.ok(
    runTest.includes('test("a codex run whose trust lookup fails carries neither guard -c value'),
    `docs/backends.md's "${sentence}" is covered by test/codex-run.test.ts, which no longer declares that case`,
  );
});
