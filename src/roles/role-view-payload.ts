/** The role view's payload builders — the "what does the role look like" half of the collector:
 * the named per-concern field builders (identity, model seam, overrides, context, schedule,
 * claim, usage) and `assemblePayload`, which spreads them in the payload's key order. Split
 * from role-view.ts so the collector (the one read of the team) and the assembly that renders
 * it stay separate: the builder half is pure over its `AssemblePayloadParams`, while the
 * collector does the I/O. `RoleScheduleView` and `AssemblePayloadParams` live here too; the
 * payload's contract shape lives in role-view-types.ts. */

import type { FallbackModelConfig, TumwaterConfig } from "../config/config-schema.js";
import type { RoleViewPayload } from "./role-view-types.js";
import { enabledRoleIds, isCustomRole } from "../config/config.js";
import { DIRECTOR_ROLE, roleTier } from "./roles.js";
import { pausedRoles } from "../team/team-state.js";
import { baseRoleOf, runnerPaused } from "./runner-ids.js";
import { resolvedModelFields, roleSeamTier, type ResolvedModelConfig } from "../config/config-views.js";
import { roleImageInfo } from "../agent/image-input.js";
import { readPiListedModels } from "../pi/pi-listed-models.js";
import type { RoleLessonUsage } from "./role-notes-write.js";
import type { CoverageRow } from "../observer/qa-coverage.js";
import type { RunnerState } from "../runner/runner-state-types.js";
import type { FilingRow } from "../observer/feedback-filings.js";
import type { CiParityStatus } from "../status/status-polls.js";
import type { ClaudeBilling } from "../agent/claude/claude-account.js";
import { queuedRolePromptCount } from "../inbox/inbox.js";
import type { ChainTierInfo } from "../team/team-orchestrator-info-types.js";

/** The role's persisted schedule (runner-state-types.ts) surfaced read-only in the payload: the
 * epoch-ms instant before which it must not run again, the backoff it is currently serving
 * (0 when not), the yield multiplier its recent-yield ring earns right now, and — absent until
 * the role has run — when its last run ended. One shape, shared by `previewRun`'s return and
 * `AssemblePayloadParams`, so the two read the same four fields. */
export interface RoleScheduleView {
  nextRunAt: number;
  backoffSeconds: number;
  yieldMultiplier: number;
  lastRunEndedAt?: number;
}

/** The pieces `rolePayload`'s collectors resolve, passed whole to the payload builders. */
interface AssemblePayloadParams {
  role: string;
  resolved: { title: string; find: string };
  cfg: TumwaterConfig;
  root: string;
  effective: ResolvedModelConfig;
  piDefault?: string;
  backend: string;
  fallback: FallbackModelConfig | null;
  fallbackFree: boolean;
  account: { billing: ClaudeBilling } | null;
  billingBackend?: string;
  billingWindow?: string;
  chainStep: ChainTierInfo | null;
  modelsPath: string;
  minRunIntervalOverride?: number;
  providerOverride?: string;
  modelOverride?: string;
  thinkingOverride?: string;
  backendOverride?: string;
  base: string;
  note: string | null;
  noteSavedAt: number | null;
  noteBytes: number | null;
  lessons: string | null;
  lessonsUsage?: RoleLessonUsage | null;
  flowCoverage?: CoverageRow[];
  filings?: FilingRow[];
  ciParity?: CiParityStatus;
  contextWindow: number | null;
  nextPrompt: string | null;
  deferredInbox: { count: number; nextAt: number } | null;
  schedule: RoleScheduleView;
  claim: RunnerState["claim"] | undefined;
  quietHours: NonNullable<RoleViewPayload["quietHours"]>;
  recentOutcomes: NonNullable<RoleViewPayload["recentOutcomes"]>;
  usage: NonNullable<RoleViewPayload["usage"]>;
  dailyCap: RoleViewPayload["dailyCap"];
  dailyCapHitAt?: number;
}

// The payload's identity: who the role is and where it sits in the config.
function identityFields(p: AssemblePayloadParams): Partial<RoleViewPayload> {
  const { role, resolved, cfg, root } = p;
  return {
    id: role,
    title: resolved.title,
    custom: isCustomRole(cfg, role),
    enabled: enabledRoleIds(cfg).includes(role),
    paused: runnerPaused(new Set(pausedRoles(root)), role),
    tier: roleTier(role),
    modelTier: roleSeamTier(cfg, role),
  };
}

// The payload's model seam: the resolved seam and its fallback, billing, and image story.
function modelFields(p: AssemblePayloadParams): Partial<RoleViewPayload> {
  const { effective, piDefault, backend, fallback, fallbackFree, account, billingBackend, billingWindow, chainStep, cfg, role, modelsPath, root } = p;
  return {
    ...resolvedModelFields(effective.provider, effective.model, effective.thinking),
    ...(piDefault ? { piDefault } : {}),
    backend,
    fallback,
    fallbackFree,
    ...(account !== null ? { billing: account.billing, billingBackend } : {}),
    ...(billingWindow !== undefined ? { billingWindow } : {}),
    chainStep,
    ...roleImageInfo(cfg, role, modelsPath, readPiListedModels(root)),
    minRunIntervalSeconds: effective.minRunIntervalSeconds,
  };
}

// The payload's role overrides: the per-role knobs and the base role's instances and
// instructions, each present only when the config sets it.
function overrideFields(p: AssemblePayloadParams): Partial<RoleViewPayload> {
  const { minRunIntervalOverride, providerOverride, modelOverride, thinkingOverride, backendOverride, cfg, base, role } = p;
  return {
    ...(minRunIntervalOverride !== undefined ? { minRunIntervalOverride } : {}),
    ...(providerOverride !== undefined ? { providerOverride } : {}),
    ...(modelOverride !== undefined ? { modelOverride } : {}),
    ...(thinkingOverride !== undefined ? { thinkingOverride } : {}),
    ...(backendOverride !== undefined ? { backendOverride } : {}),
    // The configured parallel-runner count (roles.<base>.instances), present only when the
    // config sets it — unlike minRunIntervalSeconds no catalog seed fills built-ins' counts,
    // so the merged cfg tells presence exactly. Resolved through the base role like the
    // instructions and min-run-interval override.
    ...(cfg.roles[base]?.instances !== undefined ? { instances: cfg.roles[base].instances } : {}),
    // The roles.<base>.instructions override verbatim — resolved through the base role like
    // the cap and quiet hours, so an instance id shows (and can edit) the override its runs
    // carry (run-prompt reads config.roles[base]); null when unset.
    instructions: cfg.roles[baseRoleOf(role)]?.instructions ?? null,
  };
}

// The payload's role context: the search text, notes, observer ledgers, and the next-run
// preview seam.
function contextFields(p: AssemblePayloadParams): Partial<RoleViewPayload> {
  const { role, resolved, note, noteSavedAt, noteBytes, lessons, lessonsUsage, flowCoverage, filings, ciParity, contextWindow, nextPrompt, deferredInbox, root } = p;
  return {
    find: role === DIRECTOR_ROLE ? null : resolved.find,
    notes: note,
    noteSavedAt,
    noteBytes,
    lessons,
    ...(lessonsUsage ? { lessonsUsage } : {}),
    ...(flowCoverage !== undefined ? { flowCoverage } : {}),
    ...(filings !== undefined ? { filings } : {}),
    ...(ciParity !== undefined ? { ciParity } : {}),
    inboxCount: queuedRolePromptCount(root, role),
    // The resolved primary seam's declared context window in tokens, or null when it cannot
    // be known (a non-pi seam, an unresolvable provider/model pair, or a model with no
    // declared window) — the same seam `- Next run:` previews. Independent of the fallback.
    contextWindow,
    // The preview seam: the queued prompt (if any) is read, not consumed, so an inspection
    // never costs the role its queued work — the property the run-prompt test pins.
    nextPrompt,
    // Deferred inbox prompts (still not deliverable): named so an idle-looking role with
    // a message waiting until tomorrow does not read as empty. Spread only when non-null.
    ...(deferredInbox ? { deferredInbox } : {}),
  };
}

// The payload's schedule: the role's persisted run schedule and its quiet hours.
function scheduleFields(p: AssemblePayloadParams): Partial<RoleViewPayload> {
  const { schedule, quietHours } = p;
  return {
    // The role's schedule — surfaced read-only from the same persisted state rolePayload
    // already loaded for the next-run preview, so no new read path exists and the collector
    // stays one loadRunnerState per role. `lastRunEndedAt`
    // is omitted (JSON unchanged) until the role has actually run.
    ...schedule,
    ...(quietHours.length > 0 ? { quietHours } : {}),
  };
}

// The payload's claim: the backlog entry the role currently holds, or an empty spread when it
// holds none (a claim-less role renders no Claim line).
function claimFields(p: AssemblePayloadParams): Partial<RoleViewPayload> {
  const claim = p.claim;
  if (!claim) return {};
  return { claim: { title: claim.title, file: claim.file, at: claim.at } };
}

// The payload's usage: the run-outcome history, the token/cost fold, and the daily cap.
function usageFields(p: AssemblePayloadParams): Partial<RoleViewPayload> {
  const { recentOutcomes, usage, dailyCap, dailyCapHitAt } = p;
  return {
    ...(recentOutcomes.length > 0 ? { recentOutcomes } : {}),
    ...(usage.tokens !== 0 || usage.costUsd !== 0 || usage.notionalCostUsd !== 0 ? { usage } : {}),
    ...(dailyCap ? { dailyCap } : {}),
    ...(dailyCapHitAt !== undefined ? { dailyCapHitAt } : {}),
  };
}

// The payload's identity: who the role is and where it sits in the config.
/** Assemble the returned `RoleViewPayload` object literal in today's key order, so the `--json`
 * document and the Markdown renderer (one shape, two surfaces) stay byte-identical. Every field
 * is spread from the named builders' results in exactly the order `rolePayload` produces today:
 * `identityFields`, `modelFields`, `overrideFields`, `contextFields`, `scheduleFields`,
 * `claimFields`, and `usageFields`; nothing moves or disappears, so the split never
 * changes a payload. */
export function assemblePayload(p: AssemblePayloadParams): RoleViewPayload {
  return {
    ...identityFields(p),
    ...modelFields(p),
    ...overrideFields(p),
    ...contextFields(p),
    ...scheduleFields(p),
    ...claimFields(p),
    ...usageFields(p),
  } as RoleViewPayload;
}
