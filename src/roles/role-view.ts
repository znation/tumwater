/** One role's read-only inspection payload — the collector behind `tumwater role <id>`:
 * what the role IS (catalog entry or custom, enabled, paused, tier), what it RUNS ON
 * (resolved provider/model, the budget fallback pair), what it CARRIES (the instructions
 * override and the role's own find text verbatim), and what its NEXT run's prompt will
 * read like, assembled through the preview seam so nothing queued is consumed. Split out
 * of cli.ts like backlogPayload and status/status-data.ts's snapshot so the collector is testable
 * without the CLI and one renderer consumes exactly this shape. Every read degrades like
 * backlogPayload does — a missing tumwater.json is the defaults, a missing state file a
 * fresh state, a missing queue directory an empty inbox — so the command works with the
 * team stopped and never throws on a torn repo. The payload's shape lives in
 * role-view-types.ts; this module owns only the collection that fills it. */

import type { RoleViewPayload } from "./role-view-types.js";
import { assemblePayload } from "./role-view-payload.js";
import { historyOf } from "./role-view-history.js";
import { dailyCapOf } from "./role-view-cap.js";
import { resolveRoleConfig, overrideFieldsOf } from "./role-view-config.js";
import { resolvePiDefault, resolveFallbackStory } from "./role-view-fallbacks.js";
import { notesAndWindowsOf } from "./role-view-notes.js";
import { previewRun } from "./role-view-preview.js";
import { observerLedgers } from "./role-view-ledgers.js";
import { defaultConfig, loadConfigSafe } from "../config/config.js";
import { piModelsPath } from "../pi/pi-models.js";
import { pausedRoles } from "../team/team-state.js";
import { runnerPaused } from "./runner-ids.js";
import { roleImageInfo } from "../agent/image-input.js";
import { readPiListedModels } from "../pi/pi-listed-models.js";
import { queuedRolePromptCount } from "../inbox/inbox.js";

/** Collect one role's inspection payload. `modelsPath` overrides pi's model definitions location
 * — a test seam, like status/status-data.ts's snapshot — consulted only when a fallback pair is
 * configured (the freeness verdict needs the definitions; nothing else does). The collector is a
 * thin spread of named helpers, one per concern: identity/config resolution, the pi seam's saved
 * default, the fallback story, the run-history fold, the daily cap, the notes/windows read, the
 * raw override fields, the next-run preview, and the observer ledgers, assembled by
 * `assemblePayload`. Each read happens exactly once (one loadConfigSafe, one readEvents, one
 * loadRunnerState for the role), and the helpers return exactly the pieces the assembly spread
 * needs. */
export function rolePayload(
  root: string,
  typedRole: string,
  modelsPath = piModelsPath(),
  now: Date = new Date(),
): RoleViewPayload {
  const { config } = loadConfigSafe(root);
  const cfg = config ?? defaultConfig();
  const identity = resolveRoleConfig(root, typedRole, cfg);
  const { role, resolved, effective, billingBackend, account, billingWindow, chainStep, base } = identity;
  const { piDefault } = resolvePiDefault(root, modelsPath, effective);
  const { fallback, fallbackFree } = resolveFallbackStory(cfg, modelsPath, root);
  const preview = previewRun(root, cfg, role, now.getTime());
  const { state, nextPrompt, schedule, deferredInbox } = preview;
  const { recentOutcomes, usage } = historyOf(root, role);
  const { dailyCap, dailyCapHitAt } = dailyCapOf(root, cfg, role, now, state);
  const { note, noteSavedAt, noteBytes, lessons, lessonsUsage, quietHours, contextWindow } = notesAndWindowsOf(root, cfg, role, now, modelsPath);
  const overrides = overrideFieldsOf(root, base);
  const { minRunIntervalOverride, providerOverride, modelOverride, thinkingOverride, backendOverride } = overrides;
  const { flowCoverage, filings, ciParity } = observerLedgers(role, root, now, cfg);
  const paused = runnerPaused(new Set(pausedRoles(root)), role);
  const imageInfo = roleImageInfo(cfg, role, modelsPath, readPiListedModels(root));
  const inboxCount = queuedRolePromptCount(root, role);
  return assemblePayload({
    role,
    resolved,
    cfg,
    effective,
    piDefault,
    backend: effective.agent ?? "pi",
    fallback,
    fallbackFree,
    account,
    billingBackend,
    billingWindow,
    chainStep,
    minRunIntervalOverride,
    providerOverride,
    modelOverride,
    thinkingOverride,
    backendOverride,
    base,
    paused,
    imageInput: imageInfo.imageInput,
    imageReroute: imageInfo.imageReroute,
    inboxCount,
    note,
    noteSavedAt,
    noteBytes,
    lessons,
    lessonsUsage,
    flowCoverage,
    filings,
    ciParity,
    contextWindow,
    nextPrompt,
    deferredInbox,
    schedule,
    claim: state.claim,
    quietHours,
    recentOutcomes,
    usage,
    dailyCap,
    dailyCapHitAt,
  });
}
