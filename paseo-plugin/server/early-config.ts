/** The ACP transformer that ignores Paseo's re-sent config (BUGS.md "Opening a Tumwater agent in
 * Paseo applies the mode Paseo remembered"): before a session's first config snapshot, every
 * `configure` change is a saved value Paseo re-sends on open, so it is answered "handled" and
 * never reaches tumwater. The rule lives in `shared/early-config.ts`; this shell supplies the
 * SDK hooks and the session id from each hook's context. */

import type { AcpConfigChange, AcpConfigureContext, AcpTransformer } from "@getpaseo/plugin/server/acp";
import { createEarlyConfigGate } from "../shared/early-config.js";

/** The transformer that answers early config changes "handled" and records each session's first
 * config snapshot. Each call builds its own gate, so the record belongs to one provider. */
export function createEarlyConfigTransformer(): AcpTransformer {
  const gate = createEarlyConfigGate();
  return {
    /** Mark the session as snapshotted: changes after this point are real picks. The snapshot
     * itself passes through unchanged. */
    config(state, context) {
      gate.noteConfig(context.sessionId);
      return state;
    },

    /** Answer a change "handled" while the session has not yet emitted its first snapshot. */
    configure(
      _change: AcpConfigChange,
      context: AcpConfigureContext,
    ): Promise<"handled" | "pass"> {
      return Promise.resolve(gate.decide(context.sessionId));
    },
  };
}
