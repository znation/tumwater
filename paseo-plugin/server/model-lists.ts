/** The model picker's shell, part 2b/3 and part 2/3: fetch Paseo's model list for each tumwater
 * backend, hand the merged list to Paseo through an ACP transformer, and save a real pick through
 * `tumwater paseo set-model`. The pure mapping lives in ../shared/model-picker.ts and the
 * early-or-real rule in ../shared/configure-gate.ts. The lists come from the Paseo handle when a
 * hook or handler has supplied one, and from `paseo provider models <id> --json` before the first
 * one has. A provider that is disabled or fails to list adds nothing, and the picker still shows
 * the rest. A configure call before the session's first config hook is Paseo re-sending its saved
 * values: it answers handled and writes nothing. A refused set-model shows its message and leaves
 * the picker on the current value. */

import { execCommand } from "@getpaseo/plugin/server";
import type { AcpConfigChange, AcpConfigureContext, AcpTransformer } from "@getpaseo/plugin/server/acp";
import type { ProviderModel } from "@getpaseo/plugin/server/provider";
import { createConfigureGate } from "../shared/configure-gate.js";
import {
  mergePickerModels,
  readPaseoModels,
  type PaseoModel,
  type PaseoModelListing,
  type PickerModel,
} from "../shared/model-picker.js";
import { runTumwaterPaseo, type TumwaterAnswer } from "./tumwater-cli.js";

/** The Paseo providers the picker reads: tumwater's backends. Each one's list comes from Paseo. */
const PICKER_PROVIDERS: readonly string[] = ["pi", "claude", "codex", "opencode"];

/** The part of Paseo's handle the picker reads: `paseo.providers.listModels(<id>)` for the
 * lists, and `paseo.agents.ref(<id>)` for a session's checkout directory. */
export interface ModelListHandle {
  providers: {
    listModels(provider: string): Promise<{ models?: readonly PaseoModel[] }>;
  };
  agents?: {
    ref(agentId: string): {
      current(): { cwd?: string | null } | null;
      refresh(): Promise<{ agent?: { cwd?: string | null } } | null>;
    };
  };
}

/** The models from `paseo provider models <id> --json`: CLI rows name the label `model` and
 * the thinking levels `thinkingOptionIds`, unlike the handle's `{ models: [{ label,
 * thinkingOptions }] }`. Accepts either shape, so a future CLI change to the handle shape still
 * reads. */
function readCliModels(value: unknown): PaseoModel[] {
  if (!Array.isArray(value)) return readPaseoModels(value);
  return readPaseoModels(
    value.map((entry) => {
      if (entry === null || typeof entry !== "object") return entry;
      const record = entry as {
        label?: unknown;
        model?: unknown;
        thinkingOptions?: unknown;
        thinkingOptionIds?: unknown;
      };
      const thinkingOptions = Array.isArray(record.thinkingOptions)
        ? record.thinkingOptions
        : Array.isArray(record.thinkingOptionIds)
          ? record.thinkingOptionIds.map((id) => ({ id, label: id }))
          : undefined;
      return {
        ...record,
        label: typeof record.label === "string" ? record.label : record.model,
        ...(thinkingOptions !== undefined ? { thinkingOptions } : {}),
      };
    }),
  );
}

/** One provider's list through the handle, or the CLI when no handle exists yet. Undefined when
 * the list could not be read, so the caller leaves that provider out. */
async function listProvider(provider: string, handle: ModelListHandle | undefined): Promise<readonly PaseoModel[] | undefined> {
  try {
    if (handle !== undefined) {
      const payload = await handle.providers.listModels(provider);
      return readPaseoModels(payload);
    }
    const { stdout } = await execCommand("paseo", ["provider", "models", provider, "--json"]);
    return readCliModels(JSON.parse(stdout) as unknown);
  } catch {
    return undefined;
  }
}

/** Every tumwater backend's list that Paseo answered, in PICKER_PROVIDERS' order. A failed
 * provider is left out; an empty one stays, with no models. The handle is read for every
 * provider before the first await yields, so all providers use the same source. */
async function fetchPickerListings(getHandle: () => ModelListHandle | undefined): Promise<PaseoModelListing[]> {
  const answers = await Promise.all(
    PICKER_PROVIDERS.map(async (provider) => {
      const models = await listProvider(provider, getHandle());
      return models === undefined ? undefined : { provider, models };
    }),
  );
  return answers.filter((listing): listing is PaseoModelListing => listing !== undefined);
}

/** The Paseo provider model list for the picker's models: the value is the option id, the label
 * is the name, and the thinking levels are the ones tumwater keeps. */
function toProviderModels(models: readonly PickerModel[]): ProviderModel[] {
  return models.map((model) => ({
    id: model.value,
    label: model.label,
    thinkingOptions: model.thinkingOptions.map((option) => ({ ...option })),
  }));
}

/** A session's checkout directory from Paseo's handle: the current snapshot when it carries one,
 * else a refresh. Undefined when the handle or the agent is unavailable. */
async function sessionCwd(handle: ModelListHandle | undefined, sessionId: string): Promise<string | undefined> {
  const ref = handle?.agents?.ref(sessionId);
  if (ref === undefined) return undefined;
  const current = ref.current();
  if (typeof current?.cwd === "string" && current.cwd !== "") return current.cwd;
  try {
    const refreshed = await ref.refresh();
    const cwd = refreshed?.agent?.cwd;
    return typeof cwd === "string" && cwd !== "" ? cwd : undefined;
  } catch {
    return undefined;
  }
}

/** A `<backend>:<model>` value split at its first colon. Undefined when either half is empty. */
function splitModelValue(value: string): { backend: string; model: string } | undefined {
  const colon = value.indexOf(":");
  if (colon <= 0 || colon === value.length - 1) return undefined;
  return { backend: value.slice(0, colon), model: value.slice(colon + 1) };
}

/** The refusal sentence a set-model answer carries, or undefined on success. A validator refusal
 * exits zero with `{ ok: false, message }`, while a failed CLI call is `ok: false` itself. */
function setModelRefusal(answer: TumwaterAnswer): string | undefined {
  if (!answer.ok) return answer.message;
  const value = answer.value;
  if (value === null || typeof value !== "object") return undefined;
  const record = value as { ok?: unknown; message?: unknown };
  if (record.ok === false)
    return typeof record.message === "string" ? record.message : "set-model refused";
  return undefined;
}

/** Save a real pick through `tumwater paseo set-model`, then apply the change so tumwater answers
 * the option list at the new value and Paseo's copy follows. A refusal throws its message, which
 * Paseo shows, and applies nothing so the picker stays on the current value. */
async function configurePick(
  change: AcpConfigChange,
  context: AcpConfigureContext,
  getHandle: () => ModelListHandle | undefined,
): Promise<"handled"> {
  const handle = getHandle();
  const cwd = await sessionCwd(handle, context.sessionId);
  if (cwd === undefined)
    throw new Error("cannot save the model: the session's checkout could not be found");
  let backend: string;
  let model: string;
  let thinking: string | undefined;
  if (change.target === "model") {
    if (typeof change.value !== "string")
      throw new Error("cannot save the model: the pick carried no model value");
    const parts = splitModelValue(change.value);
    if (parts === undefined)
      throw new Error(`the picked model must be <backend>:<model> (got ${change.value})`);
    backend = parts.backend;
    model = parts.model;
  } else {
    const current = context.catalog().defaultModel;
    const parts = current === undefined ? undefined : splitModelValue(current);
    if (parts === undefined)
      throw new Error("cannot set thinking: the session has no current model");
    if (typeof change.value !== "string")
      throw new Error("cannot set thinking: the pick carried no thinking level");
    backend = parts.backend;
    model = parts.model;
    thinking = change.value;
  }
  const args = ["paseo", "set-model", "--cwd", cwd, "--backend", backend, "--model", model];
  if (thinking !== undefined) args.push("--thinking", thinking);
  const refusal = setModelRefusal(await runTumwaterPaseo(args));
  if (refusal !== undefined) throw new Error(refusal);
  await context.apply(change);
  return "handled";
}

/** The transformer that replaces the one-entry `model` option with the full picker list and saves
 * a real pick. Its `discover` hook fetches the lists; its `config` hook answers the merged list
 * from the latest fetch, keeps the session's current model in it, narrows the thinking choices to
 * the current model's kept levels when Paseo lists them, and records that the session's first
 * config snapshot ran. A `configure` call before that snapshot is Paseo's re-send: answered
 * handled, writing nothing. After it, a `model` or `thinking` pick runs set-model and applies.
 * `perModelThinkingOptions` stays unset: Paseo would select every model in turn while it discovers
 * the list. */
export function createModelPickerTransformer(
  getHandle: () => ModelListHandle | undefined,
  fetchListings: (getHandle: () => ModelListHandle | undefined) => Promise<PaseoModelListing[]> = fetchPickerListings,
): AcpTransformer {
  let listings: PaseoModelListing[] | undefined;
  const gate = createConfigureGate(["model", "thinking"]);
  return {
    async discover(catalog) {
      listings = await fetchListings(getHandle);
      return { ...catalog, models: toProviderModels(mergePickerModels(listings, catalog.defaultModel)) };
    },
    config(state, context) {
      gate.noteConfig(context.sessionId);
      if (listings === undefined) return state;
      const models = mergePickerModels(listings, state.model);
      const current = models.find((model) => model.value === state.model);
      const thinkingOptions =
        current !== undefined && current.thinkingOptions.length > 0
          ? current.thinkingOptions.map((option) => ({ id: option.id, label: option.label }))
          : state.thinkingOptions;
      return { ...state, models: toProviderModels(models), thinkingOptions };
    },
    async configure(change, context) {
      const decision = gate.classify(context.sessionId, change.target);
      if (decision === "other") return "pass";
      if (decision === "early") return "handled";
      return configurePick(change, context, getHandle);
    },
  };
}
