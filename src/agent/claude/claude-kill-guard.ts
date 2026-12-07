/** claude's half of the kill guard (src/agent/kill-guard.ts holds the rule): a PreToolUse hook on
 * the Bash tool, passed to each run through `--settings` (claude-write-guard.ts builds the two
 * groups together), refuses a command that kills processes by pattern — `pkill`/`killall` as a
 * command word, and `ps`/`pgrep` output fed into `kill`. A claude run that answers a timed-out
 * check with such a command would take down the team's own in-flight checks (the 2026-10-28
 * incident the rule module's header records); the deny decision reaches the model as the tool's
 * error. The entry point is claude-kill-guard-hook.ts beside this file. */

import { patternKillRefusal } from "../kill-guard.js";

/** The refusal for one PreToolUse payload (claude's hook stdin, parsed), or null to let the call
 * run. Only a `Bash` tool's `tool_input.command` is read; anything else — a non-Bash tool, a
 * missing or malformed field, a broken payload — passes, the same fail-open shape as the write
 * guard's hook (claude-write-guard.ts). */
export function claudeKillRefusal(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null) return null;
  const { tool_name: tool, tool_input: input } = payload as Record<string, unknown>;
  if (tool !== "Bash") return null;
  if (typeof input !== "object" || input === null) return null;
  return patternKillRefusal((input as Record<string, unknown>).command);
}
