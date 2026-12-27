/** The model picker's shell, part 2b/3: fetch Paseo's model list for each tumwater backend and
 * hand the merged list to Paseo through an ACP transformer. The pure mapping lives in
 * ../shared/model-picker.ts. The lists come from the Paseo handle when a hook or handler has
 * supplied one, and from `paseo provider models <id> --json` before the first one has. A provider
 * that is disabled or fails to list adds nothing, and the picker still shows the rest. */

import { execCommand } from "@getpaseo/plugin/server";
import type { AcpTransformer } from "@getpaseo/plugin/server/acp";
import type { ProviderModel } from "@getpaseo/plugin/server/provider";
import {
  mergePickerModels,
  readPaseoModels,
  type PaseoModel,
  type PaseoModelListing,
  type PickerModel,
} from "../shared/model-picker.js";

/** The Paseo providers the picker reads: tumwater's backends. Each one's list comes from Paseo. */
const PICKER_PROVIDERS: readonly string[] = ["pi", "claude", "codex", "opencode"];

/** The part of Paseo's handle the lists come from: `paseo.providers.listModels(<id>)`. */
export interface ModelListHandle {
  providers: {
    listModels(provider: string): Promise<{ models?: readonly PaseoModel[] }>;
  };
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
    return readPaseoModels(JSON.parse(stdout) as unknown);
  } catch {
    return undefined;
  }
}

/** Every tumwater backend's list that Paseo answered, in PICKER_PROVIDERS' order. A failed
 * provider is left out; an empty one stays, with no models. The handle is read per provider, so
 * a handle that arrives mid-fetch is used for the rest. */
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

/** The transformer that replaces the one-entry `model` option with the full picker list. Its
 * `discover` hook fetches the lists, and its `config` hook answers the merged list from the
 * latest fetch, with the session's current model kept in it. Before the first discovery the
 * config snapshot passes through unchanged. `configure` is left alone, so a pick still answers
 * the current options and writes nothing (part 2/3 adds the write). `perModelThinkingOptions`
 * stays unset: Paseo would select every model in turn while it discovers the list. */
export function createModelPickerTransformer(
  getHandle: () => ModelListHandle | undefined,
  fetchListings: (getHandle: () => ModelListHandle | undefined) => Promise<PaseoModelListing[]> = fetchPickerListings,
): AcpTransformer {
  let listings: PaseoModelListing[] | undefined;
  return {
    async discover(catalog) {
      listings = await fetchListings(getHandle);
      return { ...catalog, models: toProviderModels(mergePickerModels(listings)) };
    },
    config(state) {
      if (listings === undefined) return state;
      return { ...state, models: toProviderModels(mergePickerModels(listings, state.model)) };
    },
  };
}
