import { seamsInUse } from "../config/config-fallbacks.js";
import { isJsonObject } from "../files/json-object.js";
import { readJsonFile } from "../files/json-files.js";
import { piModelsPath } from "../pi/pi-models.js";
import { piSettingsPath, readPiDefaultModel, readPiThinkingLevel } from "../pi/pi-settings.js";
import { agree } from "../text/phrases.js";
import { isNonEmptyString } from "../text/text.js";
import { isLocalUrl } from "./doctor-fallback-checks.js";
import { loadConfigForCheck } from "./doctor-model-checks.js";
import { okOutcome, warnOutcome, type CheckOutcome } from "./doctor-outcome.js";
import type { TumwaterConfig } from "../config/config-schema.js";

/** The doctor's `thinking budget` row: does every local reasoning model a pi seam runs get its
 * thinking capped? pi (1.8) caps thinking on an OpenAI-compatible endpoint by sending a budget
 * field, and sends one only when the model's `compat` (merged over its provider's) names it —
 * `thinkingTokenBudgetField`, the `supportsThinkingTokenBudget` alias, or a `thinking.budget`
 * variable in the chat-template kwargs. Without it pi sends only `reasoning_effort`, which local
 * servers such as oMLX ignore for Qwen-family models, so a run at `:low` can think without
 * limit and nothing reports it. The default local Qwen tier ran that way for weeks (found
 * 2026-12-10, when an A/B showed its `:low` cap had been a no-op), hence this row. */
type JsonObject = Record<string, unknown>;

/** pi's built-in thinking level (`DEFAULT_THINKING_LEVEL` in pi's dist/core/defaults.js): what a
 * run gets when neither tumwater nor pi's settings name a level. */
const PI_DEFAULT_THINKING = "medium";

/** The model's effective compat, merged as pi's provider-composer `mergeCompat` does: the
 * model's keys spread over its provider's, and the chat-template kwargs/args objects merged one
 * level deeper, so a model can add a kwarg without dropping its provider's. */
function mergedCompat(provider: JsonObject, model: JsonObject): JsonObject {
  const base = isJsonObject(provider.compat) ? provider.compat : {};
  const override = isJsonObject(model.compat) ? model.compat : {};
  const merged: JsonObject = { ...base, ...override };
  for (const key of ["chatTemplateKwargs", "chatTemplateArgs"]) {
    const [b, o] = [base[key], override[key]];
    if (isJsonObject(b) || isJsonObject(o))
      merged[key] = { ...(isJsonObject(b) ? b : {}), ...(isJsonObject(o) ? o : {}) };
  }
  return merged;
}

/** The request field pi puts the thinking budget in for this provider + model, or null when it
 * sends none. Mirrors pi-ai's openai-completions `resolveThinkingTokenBudgetField` and its
 * chat-template `$var: "thinking.budget"` values, read off the merged compat. */
function budgetField(provider: JsonObject, model: JsonObject): string | null {
  const compat = mergedCompat(provider, model);
  const field = compat.thinkingTokenBudgetField;
  if (isNonEmptyString(field)) return field;
  if (compat.supportsThinkingTokenBudget === true) return "thinking_token_budget";
  const format = compat.thinkingFormat;
  const [templateKey, sent] =
    format === "chat-template"
      ? ["chatTemplateKwargs", "chat_template_kwargs"]
      : format === "baseten"
        ? ["chatTemplateArgs", "chat_template_args"]
        : [null, null];
  const template = templateKey === null ? undefined : compat[templateKey];
  if (!isJsonObject(template)) return null;
  for (const [name, value] of Object.entries(template)) {
    if (isJsonObject(value) && value.$var === "thinking.budget") return `${sent}.${name}`;
  }
  return null;
}

/** One local reasoning model in use: its levels and the field its budget goes in (null: none). */
interface LocalReasoningModel {
  levels: Set<string>;
  field: string | null;
}

/** The provider and model definitions `provider/model` resolves to, when the pair is a local
 * reasoning model pi talks to over openai-completions — the only case where pi's thinking cap
 * hangs on a compat field. Null for anything else: an unknown pair (the `models for each tier`
 * row reports it), a model not declared `reasoning: true` (pi sends no thinking fields at all),
 * another API (Anthropic, Google and Responses carry their own budget), or a hosted endpoint,
 * where a budget field the server does not know can be refused, so the row stays silent. */
function localReasoningDefs(
  providers: JsonObject,
  provider: string,
  model: string,
): { provider: JsonObject; model: JsonObject } | null {
  if (!Object.hasOwn(providers, provider)) return null;
  const pdef = providers[provider];
  if (!isJsonObject(pdef) || !Array.isArray(pdef.models)) return null;
  const mdef: unknown = pdef.models.find((m) => isJsonObject(m) && m.id === model);
  if (!isJsonObject(mdef) || mdef.reasoning !== true) return null;
  if ((mdef.api ?? pdef.api) !== "openai-completions") return null;
  const baseUrl = mdef.baseUrl ?? pdef.baseUrl;
  if (typeof baseUrl !== "string" || !isLocalUrl(baseUrl)) return null;
  return { provider: pdef, model: mdef };
}

/** Every local reasoning model a pi seam runs with thinking on, keyed `provider/model`. A seam
 * that names no model runs on pi's saved default (readPiDefaultModel), as the run would; one
 * that names a model but no provider is the tier row's to flag. The level is the seam's own,
 * else pi's saved level for the pair, else pi's built-in default; `off` asks for no budget. */
function localReasoningModels(
  root: string,
  modelsPath: string,
  providers: JsonObject,
  config: TumwaterConfig,
): Map<string, LocalReasoningModel> {
  const settingsPath = piSettingsPath(modelsPath);
  const found = new Map<string, LocalReasoningModel>();
  for (const seam of seamsInUse(config)) {
    if (seam.agent !== "pi") continue;
    let { provider, model } = seam;
    if (model === undefined) {
      const piDefault = readPiDefaultModel(settingsPath, root);
      provider = piDefault?.provider;
      model = piDefault?.model;
    }
    if (provider === undefined || model === undefined) continue;
    const key = `${provider}/${model}`;
    const level = seam.thinking ?? readPiThinkingLevel(settingsPath, key) ?? PI_DEFAULT_THINKING;
    if (level === "off") continue;
    const defs = localReasoningDefs(providers, provider, model);
    if (defs === null) continue;
    const entry = found.get(key) ?? { levels: new Set<string>(), field: budgetField(defs.provider, defs.model) };
    entry.levels.add(level);
    found.set(key, entry);
  }
  return found;
}

/** `provider/model (low, high)` for each named model, joined. */
function describe(models: [string, LocalReasoningModel][]): string {
  return models.map(([key, m]) => `${key} (${[...m.levels].sort().join(", ")})`).join(", ");
}

/** The `thinking budget` row (see the module comment). Null — no row — when no pi seam runs a
 * local reasoning model with thinking on, or pi's models.json cannot be read (the `models for
 * each tier` row already says so). Warns naming each model pi would send no budget, and the
 * compat field to add per server; ok naming the field each one gets. `modelsPath` is injectable
 * so tests point at a fixture catalog; settings.json is read beside it, as pi does. */
export function checkThinkingBudget(root: string, modelsPath: string = piModelsPath()): CheckOutcome | null {
  const config = loadConfigForCheck(root);
  if ("level" in config) return config;
  const doc = readJsonFile<JsonObject>(modelsPath);
  if (!doc || !isJsonObject(doc.providers)) return null;
  const models = [...localReasoningModels(root, modelsPath, doc.providers, config)];
  if (models.length === 0) return null;
  const uncapped = models.filter(([, m]) => m.field === null);
  if (uncapped.length > 0) {
    const n = uncapped.length;
    return warnOutcome(
      `${describe(uncapped)} ${agree(n, "gets", "get")} no thinking budget — pi sends only reasoning_effort, which local servers can ignore, so a run may think without limit. Add "compat": { "thinkingTokenBudgetField": … } to ${agree(n, "its", "each")} entry in ${modelsPath}: "thinking_budget" for oMLX or SGLang, "thinking_token_budget" for vLLM, "thinking_budget_tokens" for llama.cpp`,
    );
  }
  return okOutcome(
    models.map(([key, m]) => `${describe([[key, m]])} sends ${m.field ?? ""}`).join("; "),
  );
}
