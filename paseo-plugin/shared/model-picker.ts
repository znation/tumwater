/** The pure half of the Paseo model picker, part 2b/3 (plans/paseo-plugin.md): the picker of a
 * Tumwater agent lists the models Paseo knows for tumwater's backends. Paseo's own lists supply
 * the choices. This module maps them to tumwater's `<backend>:<model>` values (the form part
 * 1/3's `modelValue` writes), labels them, keeps the thinking levels tumwater uses, and merges in
 * the current model when Paseo does not list it. It touches neither the SDK nor zod, so the root
 * suite drives it directly; server/model-lists.ts is the thin shell that fetches the lists. */

/** Paseo provider ids tumwater has a backend for, with the label the picker shows. Each backend
 * has the same id as its provider. `omp` has no tumwater backend, and a custom Paseo provider
 * would bring its own environment and login, so neither is listed. */
const BACKEND_LABELS: ReadonlyMap<string, string> = new Map([
  ["pi", "pi"],
  ["claude", "Claude"],
  ["codex", "Codex"],
  ["opencode", "OpenCode"],
]);

/** The thinking levels tumwater uses. The plugin cannot import src/, so this is its own copy of
 * src/config/config-schema.ts's THINKING_LEVELS; the root suite pins the two equal. */
export const PICKER_THINKING_LEVELS: readonly string[] = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];

/** One thinking option a Paseo model lists. */
interface PaseoThinkingOption {
  id: string;
  label: string;
}

/** One model in a Paseo provider's list, as far as the picker reads it. */
export interface PaseoModel {
  id: string;
  label: string;
  isSelectable?: boolean;
  thinkingOptions?: readonly PaseoThinkingOption[];
}

/** One provider's list as Paseo answered it. */
export interface PaseoModelListing {
  provider: string;
  models: readonly PaseoModel[];
}

/** One model the picker lists: its tumwater value, its label and the thinking levels it keeps. */
export interface PickerModel {
  value: string;
  label: string;
  thinkingOptions: PaseoThinkingOption[];
}

/** The backend a Paseo provider id stands for, or undefined when tumwater has none. */
function pickerBackend(provider: string): string | undefined {
  return BACKEND_LABELS.has(provider) ? provider : undefined;
}

/** The option value for one model: `<backend>:<model id>`, the form part 1/3 advertises. */
function pickerValue(backend: string, model: string): string {
  return `${backend}:${model}`;
}

/** The label the picker shows: the backend's name, a middle dot, then the model's label. An
 * unknown backend shows its own id. */
function pickerLabel(backend: string, modelLabel: string): string {
  return `${BACKEND_LABELS.get(backend) ?? backend} · ${modelLabel}`;
}

/** A value split at its first colon, the way the read-back side splits it (backend ids hold no
 * colon, model ids may). Undefined when the value has no backend before a colon. */
function splitValue(value: string): { backend: string; model: string } | undefined {
  const colon = value.indexOf(":");
  if (colon <= 0) return undefined;
  return { backend: value.slice(0, colon), model: value.slice(colon + 1) };
}

/** The thinking levels a model lists that tumwater keeps, in Paseo's order. */
function keptThinking(model: PaseoModel): PaseoThinkingOption[] {
  return (model.thinkingOptions ?? [])
    .filter((option) => PICKER_THINKING_LEVELS.includes(option.id))
    .map((option) => ({ id: option.id, label: option.label }));
}

/** The models Paseo's answer names, read from an unknown value: a list, or an object with a
 * `models` list. An entry without a string id and label is dropped, and so is one Paseo marks
 * unselectable. Anything else reads as no models. */
export function readPaseoModels(value: unknown): PaseoModel[] {
  const list = Array.isArray(value)
    ? value
    : value !== null && typeof value === "object"
      ? (value as { models?: unknown })["models"]
      : undefined;
  if (!Array.isArray(list)) return [];
  const models: PaseoModel[] = [];
  for (const entry of list) {
    if (entry === null || typeof entry !== "object") continue;
    const record = entry as { id?: unknown; label?: unknown; isSelectable?: unknown; thinkingOptions?: unknown };
    if (typeof record.id !== "string" || typeof record.label !== "string") continue;
    if (record.isSelectable === false) continue;
    const thinkingOptions: PaseoThinkingOption[] = [];
    if (Array.isArray(record.thinkingOptions)) {
      for (const option of record.thinkingOptions as unknown[]) {
        const o = option as { id?: unknown; label?: unknown } | null;
        if (o !== null && typeof o === "object" && typeof o.id === "string" && typeof o.label === "string")
          thinkingOptions.push({ id: o.id, label: o.label });
      }
    }
    models.push({ id: record.id, label: record.label, thinkingOptions });
  }
  return models;
}

/** The picker's models: every listed model of every provider tumwater has a backend for, in
 * listing order. A provider with no backend adds nothing; a provider with no models adds
 * nothing, and the others stay. A value listed twice keeps its first entry. When `current` is
 * a value no listing carries (Paseo does not know that model), it stays, last, with no thinking
 * levels. */
export function mergePickerModels(listings: readonly PaseoModelListing[], current?: string): PickerModel[] {
  const byValue = new Map<string, PickerModel>();
  for (const listing of listings) {
    const backend = pickerBackend(listing.provider);
    if (backend === undefined) continue;
    for (const model of listing.models) {
      if (model.id === "" || model.isSelectable === false) continue;
      const value = pickerValue(backend, model.id);
      if (byValue.has(value)) continue;
      byValue.set(value, {
        value,
        label: pickerLabel(backend, model.label === "" ? model.id : model.label),
        thinkingOptions: keptThinking(model),
      });
    }
  }
  if (current !== undefined && !byValue.has(current)) {
    const parts = splitValue(current);
    if (parts !== undefined) {
      byValue.set(current, {
        value: current,
        label: pickerLabel(parts.backend, parts.model),
        thinkingOptions: [],
      });
    }
  }
  return [...byValue.values()];
}
