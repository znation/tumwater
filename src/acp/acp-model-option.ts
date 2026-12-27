/** The `model` config option (Paseo model picker, part 1/3): the model the team's default tier
 * runs, advertised in session/new, session/resume and config_option_update so Paseo names it
 * in its New Agent form and its session picker instead of "Default". Read-only here: a pick
 * never writes tumwater.json (part 2/3 adds the write). The tier's resolution reuses the config
 * helpers the seams use (topTierSelector, topTierBackend, routeModel, readPiDefaultModel), so
 * the name cannot drift from the model a role actually starts on. */

import { loadConfigCached } from "../config/config.js";
import { topTierBackend, topTierSelector } from "../config/config-views.js";
import { routeModel } from "../config/config-model-selector.js";
import { THINKING_LEVELS, type ModelTier, type TumwaterConfig } from "../config/config-schema.js";
import { piModelsPath } from "../pi/pi-models.js";
import { piSettingsPath, readPiDefaultModel } from "../pi/pi-settings.js";
import type { ConfigOption } from "./acp-config-options.js";

/** The config option's id; Paseo's category for its own model picker is `model`. */
export const MODEL_OPTION_ID = "model";

/** The thinking-level option's id; Paseo's category for its thinking picker is `thought_level`. */
export const THOUGHT_LEVEL_OPTION_ID = "thought_level";

/** pi's built-in thinking level when no level is named (doctor's budget row uses the same). */
const DEFAULT_THINKING = "medium";

/** The model one tier resolves to: the backend it runs and the model id that backend takes,
 * with the thinking level the tier's entry carries, and whether the id is pi's own saved
 * default (no model named in tumwater.json). */
interface TierModel {
  backend: string;
  model: string;
  thinking?: string;
  fromPi: boolean;
}

/** One tier's model, or null when no model can be named: a pi team with no named model and no
 * readable saved default, or a backend with no default for the tier. The backend is the tier's
 * explicit `backend`, else the config's, else pi (the seam's own rule). A pi id keeps its
 * provider as `provider/model`, the spelling pi's CLI takes. */
function resolveTierModel(
  config: TumwaterConfig,
  tier: ModelTier,
  root: string,
  modelsPath: string,
): TierModel | null {
  const sel = topTierSelector(config, tier);
  const routed = routeModel(sel?.provider, sel?.model, config.backend ?? "pi", tier, topTierBackend(config, tier));
  if (routed.model !== undefined) {
    const named = routed.agent === "pi" && sel?.provider !== undefined ? `${sel.provider}/${routed.model}` : routed.model;
    return { backend: routed.agent, model: named, ...(sel?.thinking !== undefined ? { thinking: sel.thinking } : {}), fromPi: false };
  }
  if (routed.agent !== "pi") return null;
  const piDefault = readPiDefaultModel(piSettingsPath(modelsPath), root);
  if (piDefault === null) return null;
  const model = piDefault.provider === undefined ? piDefault.model : `${piDefault.provider}/${piDefault.model}`;
  const thinking = sel?.thinking ?? piDefault.thinking;
  return { backend: "pi", model, ...(thinking !== undefined ? { thinking } : {}), fromPi: true };
}

/** The option's value for a model: `<backend>:<model id>`, split at the first colon when read
 * back (backend ids hold none; model ids may). */
function modelValue(m: TierModel): string {
  return `${m.backend}:${m.model}`;
}

/** The name Paseo shows: the model id without its provider prefix (text before the first `/`). */
export function modelName(model: string): string {
  const slash = model.indexOf("/");
  return slash === -1 ? model : model.slice(slash + 1);
}

/** The model option's description: the full backend-qualified selector, when the model is pi's
 * own saved default, and the `small` and `strong` models when they differ from `default`. */
function modelDescription(config: TumwaterConfig, dflt: TierModel, root: string, modelsPath: string): string {
  const parts = [modelValue(dflt) + (dflt.thinking !== undefined ? ` (thinking ${dflt.thinking})` : "")];
  if (dflt.fromPi) parts.push("pi's own saved default");
  for (const tier of ["small", "strong"] as const) {
    const m = resolveTierModel(config, tier, root, modelsPath);
    if (m !== null && (m.backend !== dflt.backend || m.model !== dflt.model))
      parts.push(`${tier}: ${modelValue(m)}`);
  }
  return parts.join("; ");
}

/** The `model` and `thought_level` options for the checkout at `root`: the current default-tier
 * model and its thinking level. Empty when there is no readable tumwater.json or no model can be
 * named, so Paseo keeps its "Default" label for that folder. */
export function modelConfigOptions(root: string, modelsPath: string = piModelsPath()): ConfigOption[] {
  const { config } = loadConfigCached(root);
  if (config === undefined) return [];
  const dflt = resolveTierModel(config, "default", root, modelsPath);
  if (dflt === null) return [];
  const value = modelValue(dflt);
  const thinking = dflt.thinking ?? DEFAULT_THINKING;
  return [
    {
      id: MODEL_OPTION_ID,
      category: "model",
      name: modelName(dflt.model),
      description: modelDescription(config, dflt, root, modelsPath),
      type: "select",
      currentValue: value,
      options: [{ value, name: modelName(dflt.model), description: "" }],
    },
    {
      id: THOUGHT_LEVEL_OPTION_ID,
      category: "thought_level",
      name: "Thinking",
      description: `thinking level for ${modelName(dflt.model)}`,
      type: "select",
      currentValue: thinking,
      options: [...THINKING_LEVELS].map((level) => ({ value: level, name: level, description: "" })),
    },
  ];
}

/** The current value of the model option, or undefined when none is advertised; the feed's
 * poll compares it to decide whether to send a config_option_update. */
export function currentModelValue(root: string, modelsPath: string = piModelsPath()): string | undefined {
  return modelConfigOptions(root, modelsPath)[0]?.currentValue;
}
