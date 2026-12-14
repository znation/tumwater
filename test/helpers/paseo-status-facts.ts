/** The single home of the fabricated PaseoStatusFacts the status-row tests build from: enough
 * for buildStatusRow's pure builder (src/paseo/paseo-status.ts), with a fixed `now` so the
 * resetsAt figures it drives (budget.resetsAt, the spend balance) are deterministic. Two of
 * the three former copies used this date; the third (paseo-plugin-overview) used 2026-11-13
 * but read no resetsAt, so the shared date changes nothing there. A test that needs another
 * clock passes it in `over`. Readers: test/paseo-status.test.ts (as NOW and facts),
 * test/paseo-plugin.test.ts and test/paseo-plugin-overview.test.ts (as statusFacts). */
import type { PaseoStatusFacts } from "../../src/paseo/paseo-status.js";

/** The fixture's fixed clock: 2026-11-07 noon, local. */
export const PASEO_STATUS_FACTS_NOW = new Date(2026, 11, 7, 12, 0, 0);

export function statusFacts(over: Partial<PaseoStatusFacts> = {}): PaseoStatusFacts {
  return {
    cwd: "/repo",
    toplevel: "/repo",
    state: "down",
    liveness: null,
    branch: "main",
    paused: false,
    questions: 0,
    mainRed: false,
    spentUsd: 0,
    capUsd: 0,
    subscriptionWindows: [],
    now: PASEO_STATUS_FACTS_NOW,
    ...over,
  };
}
