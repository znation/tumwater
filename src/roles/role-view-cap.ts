/** The role view's daily-cap helper — "what is this role's cap and where is it hit?": the
 * per-role daily cap and its forecast hit instant, answered by the verdict the scheduler's gate
 * shares (roleCapVerdicts) over the base role's instances, so the page cannot disagree with the
 * hold. Split out of role-view.ts so the collector stays a thin spread of named helpers. */

import type { TumwaterConfig } from "../config/config-schema.js";
import type { RoleViewPayload } from "./role-view-types.js";
import { loadRunnerState } from "../runner/runner-state-load.js";
import type { RunnerState } from "../runner/runner-state-types.js";
import { baseRoleOf, runnerIds } from "./runner-ids.js";
import { roleCapVerdicts } from "../gates/role-cap-gates.js";
import { projectCapHit } from "../budget/budget.js";
import { DIRECTOR_ROLE } from "./roles.js";

/** The status wording for whether a role's daily cap holds it right now: an over-cap role reads
 * the holding phrase, everyone else "not holding". One home for the wording so the status
 * table's footnote (status-render.ts), the role view's Daily cap line (role-render.ts), and the
 * dashboard's role drawer (gui-client-drawer-config.ts — browser code, which takes the two
 * strings through String.raw interpolation) cannot drift apart. */
export const CAP_HOLDING_PHRASE = "holding now — no new runs until local midnight";
export const CAP_NOT_HOLDING_PHRASE = "not holding";

/** The parenthetical of a daily-cap line: the role is holding (over cap) or not (see
 * CAP_HOLDING_PHRASE / CAP_NOT_HOLDING_PHRASE above). */
export function capHoldPhrase(over: boolean): string {
  return over ? CAP_HOLDING_PHRASE : CAP_NOT_HOLDING_PHRASE;
}

/** The per-role daily cap — "what is this role's cap and where is it hit?": the per-role
 * daily cap and its forecast hit instant, answered by the verdict the scheduler's gate shares
 * (roleCapVerdicts) over the base role's instances (the extra sibling loadRunnerState reads
 * living here), so the page cannot disagree with the hold. The role's OWN state file read (for
 * the cap's sibling set) is the one `state` already loaded by the preview helper — no second
 * read for the role itself. */
export function dailyCapOf(
  root: string,
  cfg: TumwaterConfig,
  role: string,
  now: Date,
  state: RunnerState,
): {
  dailyCap: RoleViewPayload["dailyCap"];
  dailyCapHitAt?: number;
} {
  // The per-role daily cap, answered by the verdict the scheduler's gate shares (roleCapVerdicts)
  // over the base role's instances, so the page cannot disagree with the hold. A cap of 0
  // disables (roleCapPaused's rule) and the director is exempt, so neither carries the field.
  const base = baseRoleOf(role);
  const capUsd = cfg.maxDailyCostUsdPerRole?.[base];
  let dailyCap: RoleViewPayload["dailyCap"];
  let dailyCapHitAt: number | undefined;
  if (role !== DIRECTOR_ROLE && typeof capUsd === "number" && Number.isFinite(capUsd) && capUsd > 0) {
    const ids = runnerIds(cfg).filter((id) => baseRoleOf(id) === base);
    if (!ids.includes(role)) ids.push(role);
    // Sibling loads share the payload's `now` as their future-stamp horizon, the same instant
    // the cap verdict below folds ages against.
    const runners = ids.map((id) => ({ role: id, state: id === role ? state : loadRunnerState(root, id, now.getTime()) }));
    const verdict = roleCapVerdicts(runners, cfg.maxDailyCostUsdPerRole, now.getTime()).get(base);
    if (verdict) {
      dailyCap = { capUsd, spentUsd: verdict.spentUsd, over: verdict.over, roleIds: verdict.roleIds };
      const hitAt = projectCapHit({ spentUsd: verdict.spentUsd, capUsd }, now.getTime());
      if (hitAt !== null) dailyCapHitAt = hitAt;
    }
  }
  return { dailyCap, dailyCapHitAt };
}
