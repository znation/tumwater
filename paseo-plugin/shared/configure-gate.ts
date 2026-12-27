/** The early-or-real rule for ACP transformer `configure` hooks (Paseo model picker part 2/3 and
 * the Paseo mode re-send bug): Paseo applies a session's saved config values before it calls a
 * transformer's `config` hook for the first time, then sends real picks afterwards. A configure
 * call for a session whose config hook has not run yet is a re-send; answer it handled and write
 * nothing. The rule takes any option ids and keeps a separate record per session, so one
 * session's config hook does not let another session's early re-send through. Pure, with no SDK
 * or zod imports, so the root suite drives it directly. */

/** How one configure call classifies for the gate. */
type ConfigureDecision = "early" | "real" | "other";

/** A gate over a set of option targets (ACP `change.target` ids such as `model`, `thinking` or
 * `mode`), recording which sessions have had their first `config` hook. */
interface ConfigureGate {
  /** Record that the session's config hook ran (the first snapshot Paseo saw). */
  noteConfig(sessionId: string): void;
  /** Classify a configure call for `optionId` in `sessionId`: `other` when this gate does not own
   * the option, `early` before the session's config hook has run, `real` after it. */
  classify(sessionId: string, optionId: string): ConfigureDecision;
}

/** Build a gate over `optionIds` with one record per session. */
export function createConfigureGate(optionIds: readonly string[]): ConfigureGate {
  const owned = new Set(optionIds);
  const configured = new Set<string>();
  return {
    noteConfig(sessionId) {
      configured.add(sessionId);
    },
    classify(sessionId, optionId) {
      if (!owned.has(optionId)) return "other";
      return configured.has(sessionId) ? "real" : "early";
    },
  };
}
