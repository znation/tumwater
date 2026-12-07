// The codex kill-guard hook (src/agent/codex/codex-kill-guard.ts, codex-kill-guard-hook.ts;
// PLANS.md "Pattern-kill guard beyond pi, part 2/2"): the hook a codex run calls before every
// `Bash` call refuses a command that kills processes by pattern with PATTERN_KILL_REFUSAL's
// text, and stays silent for any other call or when it cannot read its input. Plus the two
// definition argv shapes the backend installs: one `hooks.PreToolUse` value whose array holds
// both matcher groups, and one `hooks.state` value trusting both definitions.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PATTERN_KILL_REFUSAL } from "../src/agent/kill-guard.js";
import { codexKillRefusal, codexKillGuardDefinition } from "../src/agent/codex/codex-kill-guard.js";
import { codexHookArg, codexHookTrustArg, codexWriteGuardDefinition } from "../src/agent/codex/codex-write-guard.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";

/** A codex PreToolUse payload for a `Bash` call running `command`. */
function bashPayload(command: string): Record<string, unknown> {
  return { tool_name: "Bash", tool_input: { command } };
}

test("codexKillRefusal denies a pattern kill and passes every other payload", () => {
  assert.equal(codexKillRefusal(bashPayload("pkill -f npm")), PATTERN_KILL_REFUSAL);
  assert.equal(
    codexKillRefusal(bashPayload("kill -9 $(pgrep -f test-runner)")),
    PATTERN_KILL_REFUSAL,
    "a pgrep substitution feeding kill is the incident's shape",
  );
  assert.equal(codexKillRefusal(bashPayload("kill $! 123")), null, "a specific-PID kill passes");
  assert.equal(codexKillRefusal(bashPayload("ps aux")), null, "a bare process-table read passes");
  assert.equal(
    codexKillRefusal({ tool_name: "apply_patch", tool_input: { command: "pkill x" }, cwd: "/tmp" }),
    null,
    "an apply_patch payload is the write guard's, not this hook's",
  );
  assert.equal(codexKillRefusal({ tool_name: "Read", tool_input: {} }), null);
  assert.equal(codexKillRefusal({ tool_name: "Bash", tool_input: { command: 42 } }), null, "a non-string command passes");
  assert.equal(codexKillRefusal("not an object"), null, "a broken payload fails open");
});

test("the hook codex runs denies a Bash pattern kill with the refusal as its reason and stays silent otherwise", () => {
  const hook = fileURLToPath(new URL("../src/agent/codex/codex-kill-guard-hook.js", import.meta.url));
  const denied = spawnSync("node", [hook], { input: JSON.stringify(bashPayload("pkill -f npm")), encoding: "utf8" });
  assert.equal(denied.status, 0);
  assert.deepEqual(JSON.parse(denied.stdout), {
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: PATTERN_KILL_REFUSAL },
  });
  const passed = spawnSync("node", [hook], { input: JSON.stringify(bashPayload("kill $!")), encoding: "utf8" });
  assert.deepEqual({ status: passed.status, stdout: passed.stdout }, { status: 0, stdout: "" });
  const bad = spawnSync("node", [hook], { input: "not json", encoding: "utf8" });
  assert.deepEqual({ status: bad.status, stdout: bad.stdout }, { status: 0, stdout: "" }, "a hook that cannot read its input lets the command run");
});

test("codexKillGuardDefinition's command round-trips a tricky nodeBin through sh -c and still denies a pattern kill", () => {
  // A node binary reached through a path with a space, a single quote and a double quote;
  // its definition's command must quote each so `sh -c` still runs the hook.
  const dir = path.join(tmpdir(), "node 'bin' \"dir\"");
  fs.mkdirSync(dir, { recursive: true });
  const fakeBin = path.join(dir, "node");
  fs.symlinkSync(process.execPath, fakeBin);
  const def = codexKillGuardDefinition(fakeBin);
  assert.equal(def.matcher, "^Bash$");
  assert.equal(def.timeout, 30);
  const run = spawnSync("sh", ["-c", def.command], {
    input: JSON.stringify(bashPayload("killall -9 checker")),
    encoding: "utf8",
  });
  assert.equal(run.status, 0);
  assert.deepEqual(JSON.parse(run.stdout), {
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: PATTERN_KILL_REFUSAL },
  });
});

test("codexHookArg carries both definitions in ONE hooks.PreToolUse value and codexHookTrustArg both trusts (part 2/2)", () => {
  // Codex is last-wins on the same config key, so the write guard's and the kill guard's
  // groups cannot ride two `-c` values: both matchers must sit in one inline array, and both
  // trust entries in one `hooks.state` table.
  const write = codexWriteGuardDefinition("/bin/node");
  const kill = codexKillGuardDefinition("/bin/node");
  const arg = codexHookArg([write, kill]);
  assert.equal(arg.startsWith("hooks.PreToolUse=["), true);
  assert.equal(arg.match(/hooks\.PreToolUse=/g)?.length, 1, "one value, not two");
  assert.ok(arg.includes(`matcher="^apply_patch$"`), "the write guard's group rides first");
  assert.ok(arg.includes(`matcher="^Bash$"`), "the kill guard's group rides beside it");
  assert.ok(arg.indexOf(`matcher="^apply_patch$"`) < arg.indexOf(`matcher="^Bash$"`), "write guard first, kill guard second");
  assert.ok(arg.includes("n='/bin/node'"), "the command goes through nodeFallbackExec's quoting");
  assert.equal(codexHookTrustArg([{ key: "k0", hash: "h0" }, { key: "k1", hash: "h1" }]), 'hooks.state={"k0"={trusted_hash="h0"},"k1"={trusted_hash="h1"}}');
});
