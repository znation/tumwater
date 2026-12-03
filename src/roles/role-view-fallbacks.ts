/** The role view's fallback story — "what does this role fall back to, and is it free?" plus
 * the pi seam's saved default — extracted from role-view.ts so the collector stays a thin
 * spread of named helpers. */

import type { FallbackModelConfig, TumwaterConfig } from "../config/config-schema.js";
import type { ResolvedModelConfig } from "../config/config-views.js";
import { fallbackPair } from "../config/config-fallbacks.js";
import { fallbackModelPair } from "../pi/pi-models.js";
import { formatModelSelector } from "../config/config-model-selector.js";
import { piSettingsPath, readPiDefaultModel } from "../pi/pi-settings.js";
import { readOpencodeCache } from "../agent/opencode/opencode-catalog.js";
import { readClaudeAccount } from "../agent/claude/claude-account.js";

/** The pi-seam saved default — "what does a model-less pi run use?": pi's own saved default
 * model, read only for a pi seam that resolves neither a provider nor a model. The config's
 * `thinking` wins over the default's because tumwater passes it to pi as `--thinking`,
 * mirroring the snapshot's modelFromPi rule; any other seam stays unchanged and carries no
 * `piDefault`. The read lives beside the models catalog this collector already takes as a seam
 * (piSettingsPath). */
export function resolvePiDefault(
  root: string,
  modelsPath: string,
  effective: ResolvedModelConfig,
): {
  piDefault?: string;
} {
  // pi's own saved default for a pi seam that resolves no model, read once beside the models
  // catalog this collector already takes as a seam (piSettingsPath). The config's `thinking`
  // wins over the default's because tumwater passes it to pi as `--thinking`, mirroring the
  // snapshot's modelFromPi rule. Any other seam stays unchanged and carries no `piDefault`.
  const runsPiWithoutAModel =
    (effective.agent === undefined || effective.agent === "pi") &&
    effective.provider === undefined &&
    effective.model === undefined;
  const piDefaultRaw = runsPiWithoutAModel ? readPiDefaultModel(piSettingsPath(modelsPath), root) : null;
  const piDefault = piDefaultRaw
    ? formatModelSelector({ ...piDefaultRaw, thinking: effective.thinking ?? piDefaultRaw.thinking })
    : undefined;
  return { piDefault };
}

/** The budget-gate fallback story — "what does this role fall back to, and is it free?": the
 * declared pair, but the price-resolved pair when one exists (a map with no `default` entry
 * borrows another tier's free pair) and the freeness verdict, priced through the same
 * always-read opencode/claude answers the budget gate reads so the view and the gate stay on
 * one answer. `fallbackFree` false keeps the declared pair visible so a refused fallback is
 * still named. */
export function resolveFallbackStory(cfg: TumwaterConfig, modelsPath: string, root: string): {
  fallback: FallbackModelConfig | null;
  fallbackFree: boolean;
} {
  // The fallback story the operator sees: the declared pair, but the price-resolved pair when
  // one exists (a map with no `default` entry borrows another tier's free pair) and the
  // freeness verdict from the same read. `fallbackFree` false keeps the declared pair visible
  // so a refused fallback is still named.
  const declaredFallback = fallbackPair(cfg);
  // The opencode catalog answer (part 6b/7), read the way the budget gate reads it — always,
  // from the same team-global cache the startup gate seeds — so the fallback free-ness verdict
  // prices opencode pairs against the same snapshot as the gate. A conditional read cannot
  // decide up front which pair the verdict will price: `fallbackModelPair` may resolve to a
  // free pair BORROWED from another tier (a map whose `default` entry is priced borrows a
  // free pair elsewhere), which routes to opencode even when the role's own seam, the declared
  // default pair, and the review gate are not opencode. A null catalog would read that borrowed
  // opencode pair NOT free, so this view and the gate would disagree; reading always (as the
  // gate does) keeps them on one answer. OpenCode's `catalog` is threaded the way claude's
  // `account` is: absent, an opencode pair reads NOT free.
  const opencodeCatalog = readOpencodeCache(root);
  // The claude account answer (6a/7), read the way the budget gate reads it — always, so the
  // fallback price verdict sees the subscription even when claude is not this role's own seam
  // (a pi role may still fall back to claude). The lookup returns it only for "claude" (part
  // 2a/9) — no caller asks for another backend yet.
  const claudeFallbackAccount = readClaudeAccount(root);
  const accounts = (b: string) => (b === "claude" ? claudeFallbackAccount : null);
  const freeFallback = declaredFallback ? fallbackModelPair(cfg, modelsPath, accounts, opencodeCatalog) : null;
  const fallback = freeFallback ?? declaredFallback;
  return { fallback, fallbackFree: freeFallback !== null };
}
