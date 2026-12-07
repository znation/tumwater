// The kill guard on claude's Bash tool (src/agent/claude/claude-kill-guard.ts): the run's
// `--settings` carries a second PreToolUse group, on Bash, running the compiled
// claude-kill-guard-hook.js; a Bash payload whose command is a pattern kill is denied with
// PATTERN_KILL_REFUSAL as its reason, and a specific-PID kill, a bare table read, a non-Bash tool
// or a broken payload passes. The rule itself (src/agent/kill-guard.ts) is pinned by
// test/kill-guard.test.ts.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { claudeArgs, type ClaudeArgOptions } from "../src/agent/claude/claude-args.js";
import { claudeKillRefusal } from "../src/agent/claude/claude-kill-guard.js";
import { PATTERN_KILL_REFUSAL } from "../src/agent/kill-guard.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";

function opts(overrides: Partial<ClaudeArgOptions> = {}): ClaudeArgOptions {
  return { cwd: tmpdir(), model: "claude-sonnet-5-5", sessionId: "sid", prompt: "do it", ...overrides };
}

test("a claude run's --settings carries the write guard's group and a Bash kill-guard group", () => {
  const { args } = claudeArgs(opts());
  const settings = JSON.parse(args[args.indexOf("--settings") + 1] as string) as {
    hooks: { PreToolUse: { matcher: string; hooks: { type: string; command: string; timeout: number }[] }[] };
  };
  const groups = settings.hooks.PreToolUse;
  assert.equal(groups.length, 2);
  const write = groups[0];
  assert.ok(write);
  assert.equal(write.matcher, "Edit|Write");
  const writeHook = write.hooks[0];
  assert.ok(writeHook);
  assert.ok(writeHook.command.includes("claude-write-guard-hook.js"), writeHook.command);
  const kill = groups[1];
  assert.ok(kill);
  assert.equal(kill.matcher, "Bash");
  assert.equal(kill.hooks.length, 1);
  const killHook = kill.hooks[0];
  assert.ok(killHook);
  assert.equal(killHook.type, "command");
  // The kill rule reads only the command, so the hook takes no worktree argument: the command
  // ends at the compiled hook's path.
  assert.match(killHook.command, /claude-kill-guard-hook\.js'$/);
  assert.ok(killHook.timeout > 0);
});

test("a Bash payload that pattern-kills is denied with the refusal as its reason", () => {
  // The settings' Bash group, run as claude does: through the shell, with the payload on stdin.
  const { args } = claudeArgs(opts());
  const settings = JSON.parse(args[args.indexOf("--settings") + 1] as string) as {
    hooks: { PreToolUse: { matcher: string; hooks: { command: string }[] }[] };
  };
  const kill = settings.hooks.PreToolUse.find((group) => group.matcher === "Bash");
  assert.ok(kill);
  const killHook = kill.hooks[0];
  assert.ok(killHook);
  const runHook = (stdin: string): { status: number | null; stdout: string } => {
    const out = spawnSync("sh", ["-c", killHook.command], { input: stdin, encoding: "utf8" });
    return { status: out.status, stdout: out.stdout };
  };
  const denied = runHook(JSON.stringify({ tool_name: "Bash", tool_input: { command: `pkill -f "dist/test/test-runner.js"` } }));
  assert.equal(denied.status, 0);
  assert.deepEqual(JSON.parse(denied.stdout), {
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: PATTERN_KILL_REFUSAL },
  });
  for (const command of ["kill $! 123", "ps aux", "echo pkill test"]) {
    assert.deepEqual(
      runHook(JSON.stringify({ tool_name: "Bash", tool_input: { command } })),
      { status: 0, stdout: "" },
      command,
    );
  }
  // A payload too broken to read fails open, as the write guard's hook does.
  assert.deepEqual(runHook("not json"), { status: 0, stdout: "" });
});

test("the kill-guard refusal reads only a Bash tool's command", () => {
  assert.equal(
    claudeKillRefusal({ tool_name: "Bash", tool_input: { command: `pkill -f "dist/test/test-runner.js"` } }),
    PATTERN_KILL_REFUSAL,
  );
  assert.equal(claudeKillRefusal({ tool_name: "Bash", tool_input: { command: "kill $! 123" } }), null);
  assert.equal(claudeKillRefusal({ tool_name: "Bash", tool_input: { command: "ps aux" } }), null);
  assert.equal(claudeKillRefusal({ tool_name: "Read", tool_input: { file_path: "a.ts" } }), null, "non-Bash tool");
  assert.equal(claudeKillRefusal({ tool_name: "Bash" }), null, "no tool_input");
  assert.equal(claudeKillRefusal({ tool_name: "Bash", tool_input: { command: 7 } }), null, "non-string command");
  for (const broken of [null, "not an object", 42, undefined]) {
    assert.equal(claudeKillRefusal(broken), null);
  }
});
