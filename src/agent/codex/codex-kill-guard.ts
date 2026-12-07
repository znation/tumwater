/** codex's half of the kill guard (src/agent/kill-guard.ts holds the rule, the same rule
 * claude's Bash hook carries): a PreToolUse hook on `Bash`, installed beside the write guard's
 * `apply_patch` hook by codex-backend.ts, refuses a shell command that kills processes by
 * pattern — `pkill`/`killall` as a command word, and `ps`/`pgrep` output fed into `kill`. A codex
 * run that answers a timed-out check with such a command would take down the team's own
 * in-flight checks (the 2026-10-28 incident the rule module's header records); the deny decision
 * reaches the model as the tool's error. The entry point is codex-kill-guard-hook.ts beside this
 * file.
 *
 * Like the write guard, the hook takes no argument: codex trusts a hook by a hash of its whole
 * definition, so a command constant per build needs one trust lookup, and the rule reads only
 * the command's text. */

import { fileURLToPath } from "node:url";
import { HOOK_TIMEOUT_SECONDS, nodeFallbackExec } from "../write-guard.js";
import { patternKillRefusal } from "../kill-guard.js";

/** The tool a codex PreToolUse hook sees for shell calls; anything else is not this hook's
 * business (the write guard owns `apply_patch`). */
const BASH = "Bash";

/** The matcher the PreToolUse hook is registered with; codex sends only `Bash` here. */
const HOOK_MATCHER = "^Bash$";

/** The refusal for one codex PreToolUse payload (the hook's stdin, parsed), or null to let the
 * command run. Only a `Bash` tool's `tool_input.command` is read; anything else — an
 * `apply_patch` payload, a non-Bash tool, a missing or malformed field, a broken payload —
 * passes, the same fail-open shape as the write guard's hook. */
export function codexKillRefusal(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null) return null;
  const { tool_name: tool, tool_input: input } = payload as Record<string, unknown>;
  if (tool !== BASH) return null;
  if (typeof input !== "object" || input === null) return null;
  return patternKillRefusal((input as Record<string, unknown>).command);
}

/** The codex kill guard's definition: the PreToolUse hook on `Bash` that runs the compiled
 * codex-kill-guard-hook.js with this process's node, falling back to `node` on PATH when that
 * binary has moved — the same shape as codexWriteGuardDefinition. The hook path resolves from
 * this module, so a staged build (.tumwater/build/<sha>) runs its own copy and gets its own
 * hash. */
export function codexKillGuardDefinition(nodeBin: string = process.execPath): {
  matcher: string;
  command: string;
  timeout: number;
} {
  const hook = fileURLToPath(new URL("./codex-kill-guard-hook.js", import.meta.url));
  const command = nodeFallbackExec(nodeBin, hook);
  return { matcher: HOOK_MATCHER, command, timeout: HOOK_TIMEOUT_SECONDS };
}
