/**
 * Bundled pi extension: refuse a `bash` call that kills processes by pattern, next to the write
 * guard (src/pi-extension/write-guard.ts). Loaded on every pi run via `-e <this file>` from
 * src/pi/pi-args.ts.
 *
 * The rule lives in src/agent/kill-guard.ts (`patternKillRefusal` and `PATTERN_KILL_REFUSAL`),
 * shared with claude's Bash hook (src/agent/claude/claude-kill-guard.ts) — the same staging as
 * the write guard's rule reaching every backend from src/agent/write-guard.ts. This file is the
 * thin adapter over pi's `tool_call` event: the same event pi fires for `edit`/`write` fires for
 * `bash`; blocking a call when a handler returns `{ block: true, reason }` shows the model the
 * reason as the tool's error. The 2026-10-28 incident that motivated the guard is recorded in the
 * rule module's header.
 *
 * The guard fails open through the envelope the write guard shares (failOpenGuard in
 * tool-call-guard.ts): an unexpected failure lets the call through rather than stopping every
 * bash command of the run (a broken guard cannot block the team's own checks), and the run
 * prompt's kill-by-PID rule (KILL_BY_PID_RULE, src/prompt/prompt-rules.ts) and its
 * process-group sweep stay as the backstops.
 */

import { PATTERN_KILL_REFUSAL, patternKillRefusal } from "../agent/kill-guard.js";
import { failOpenGuard } from "./tool-call-guard.js";
import type { ToolCallApi, ToolCallLikeEvent } from "./tool-call-types.js";

export { PATTERN_KILL_REFUSAL, patternKillRefusal };

/** The refusal for one `tool_call` event, or undefined to let it run. Exported for tests. */
export function guardKillToolCall(event: ToolCallLikeEvent): { block: true; reason: string } | undefined {
  if (event.toolName !== "bash") return undefined;
  return failOpenGuard(event, (input) => patternKillRefusal(input.command));
}

/** The pi extension entry point. */
export default function killGuard(pi: ToolCallApi): void {
  pi.on("tool_call", guardKillToolCall);
}
