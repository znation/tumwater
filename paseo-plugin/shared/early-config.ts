/** The early-or-real rule for ACP config changes (BUGS.md "Opening a Tumwater agent in Paseo
 * applies the mode Paseo remembered"): Paseo re-sends a session's saved mode or model when the
 * session opens, before the session's first config snapshot. A change that arrives before that
 * snapshot is such a re-send, so the shell answers it "handled" and sends nothing to tumwater; a
 * change after it is a real pick and passes on. The rule keeps one record per session and takes
 * any config target, so the model picker's changes follow the same rule. This module touches
 * neither the SDK nor zod, so the root suite drives it directly; server/early-config.ts is the
 * shell that feeds it the SDK's hooks. */

/** The answer the SDK's `configure` hook reads: "handled" stops the change, "pass" lets it on. */
type ConfigChangeAnswer = "handled" | "pass";

/** One session's early-or-real record: `noteConfig` marks the session's first config snapshot,
 * and `decide` answers a change for that session. */
interface EarlyConfigGate {
  /** Record that the session has emitted its first config snapshot. Later calls change nothing. */
  noteConfig(sessionId: string): void;
  /** "handled" for a change that arrives before the session's first snapshot (a re-send), "pass"
   * for one after it (a real pick). Each session has its own record. */
  decide(sessionId: string): ConfigChangeAnswer;
}

/** A fresh gate with no session recorded: every change is early until its session's first
 * snapshot arrives. */
export function createEarlyConfigGate(): EarlyConfigGate {
  const snapshotted = new Set<string>();
  return {
    noteConfig(sessionId) {
      snapshotted.add(sessionId);
    },
    decide(sessionId) {
      return snapshotted.has(sessionId) ? "pass" : "handled";
    },
  };
}
