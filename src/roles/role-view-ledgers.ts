/** The role view's per-role observer ledgers — "what did the observer roles record?": the qa
 * flow-coverage block, the feedback filings block and the ci parity block, each guarded to its
 * canonical role id. Split out of role-view.ts so the collector stays a thin spread of named
 * helpers. */

import type { TumwaterConfig } from "../config/config-schema.js";
import { coverageRows, readQaCoverage, type CoverageRow } from "../observer/qa-coverage.js";
import { filingRows, readFeedbackFilings, type FilingRow } from "../observer/feedback-filings.js";
import { ciParityForPoll } from "../status/status-polls.js";
import type { CiParityStatus } from "../status/status-polls.js";

/** The ci parity arm: ciParityForPoll's verdict, or an empty spread when there is no ledger
 * (a never-run ci carries no field). Guarded to the canonical ci id by the caller. */
function ciParityArm(root: string, cfg: TumwaterConfig): { ciParity?: CiParityStatus } {
  const parity = ciParityForPoll(root, cfg);
  return parity === undefined ? {} : { ciParity: parity };
}

/** The per-role observer ledgers (flow coverage, filings, ci parity) in one spread, each
 * guarded to its canonical role id: only qa carries `flowCoverage`, only feedback carries
 * `filings`, and only ci carries `ciParity`, so every other role's payload stays byte-identical. */
export function observerLedgers(
  role: string,
  root: string,
  now: Date,
  cfg: TumwaterConfig,
): {
  flowCoverage?: CoverageRow[];
  filings?: FilingRow[];
  ciParity?: CiParityStatus;
} {
  return {
    // The qa observer's flow-coverage ledger (plans/observer-roles.md 2/2) — each flow's last
    // exercise and result in the prompt block's order (never-exercised first, then
    // stalest-first). Present only for the canonical qa id, so every other role's --json
    // payload and Markdown render stay byte-identical. The ledger read degrades to empty
    // coverage on a missing or torn file exactly as readQaCoverage already does.
    ...(role === "qa" ? { flowCoverage: coverageRows(readQaCoverage(root), now.getTime()) } : {}),
    // The feedback observer's per-install filing ledger (plans/feedback-role.md 2/2), the twin
    // of qa's flowCoverage block above: each issue this install already filed, newest-first via
    // the one filingRows ordering the prompt block and the operator read share. Present only for
    // the canonical feedback id, so every other role's --json payload and Markdown render stay
    // byte-identical. The ledger read degrades to an empty list on a missing or torn file
    // exactly as readFeedbackFilings already does.
    ...(role === "feedback" ? { filings: filingRows(readFeedbackFilings(root)) } : {}),
    // The ci observer's parity ledger (plans/observer-roles.md 1/2) — the same ciParityForPoll
    // the status badge and the doctor row read, so the three surfaces answer with one verdict.
    // Present only for the canonical ci id, so every other role's payload stays byte-identical.
    ...(role === "ci" ? ciParityArm(root, cfg) : {}),
  };
}
