/** The fail-open envelope the two bundled pi `tool_call` guards share. pi blocks a tool when a
 * handler throws, so an unexpected failure inside a guard must let the call through rather than
 * stop the run's tools — a broken guard cannot block the team's own checks (each guard's header
 * records the incident-shaped rule it serves). The envelope owns that contract: the event's
 * input must be an object (anything else passes before the rule runs), the rule's reason blocks
 * the call when it is non-null, and any throw inside the rule passes. The tool-name gate stays
 * with each guard — the two refuse different tools — and the rule lives in the agent-side module
 * that owns it (src/agent/kill-guard.ts, src/agent/write-guard.ts). The guards' structural types
 * are tool-call-types.ts's, erased at compile; pi loads the guard files by path (pi-args.ts's
 * bundledExtensionPaths) and resolves this module beside them — pi never loads it directly. */

import type { ToolCallLikeEvent } from "./tool-call-types.js";

/** The block result for one `tool_call` event, or undefined to let it run: `refuse` receives the
 * input as a record and returns the refusal's reason, or null to pass. Exported for the two
 * guards' guard functions (and through them, their tests). */
export function failOpenGuard(
  event: ToolCallLikeEvent,
  refuse: (input: Record<string, unknown>) => string | null,
): { block: true; reason: string } | undefined {
  const input = event.input;
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const reason = refuse(input as Record<string, unknown>);
    return reason === null ? undefined : { block: true, reason };
  } catch {
    return undefined;
  }
}
