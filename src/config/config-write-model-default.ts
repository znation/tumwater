/** The team's default model pick — `tumwater paseo set-model`'s writer. It sets `model.default`
 * to `{ backend, model, thinking? }` in tumwater.json and nothing else: `small`, `strong` and the
 * per-role overrides keep their values. It runs on writeConfigMutation, so the write holds the
 * config lock and validateConfig decides; a refusal writes nothing and returns the validator's
 * message. The entry is built fresh from the pick, so a `thinking` the old default held goes
 * unless the pick names one again. */
import { modelTierMap, type ModelSelectorEntry, type TumwaterConfig } from "./config-schema.js";
import {
  preservingFileRoles,
  rawConfigObject,
  writeConfigMutation,
  type ConfigRecord,
} from "./config-write-core.js";

/** One pick from the model picker: the backend id, the model id, and an optional thinking level. */
export interface DefaultModelPick {
  backend: string;
  model: string;
  thinking?: string;
}

/** Set `model.default` in the tumwater.json at `root` to the pick. A string `model` is promoted
 * to the tier map first, so the other tiers survive. Returns `{ ok: true }` after the atomic
 * write, or `{ ok: false, error }` with the validator's message and the file untouched. */
export function setDefaultModelPick(
  root: string,
  pick: DefaultModelPick,
): { ok: true } | { ok: false; error: string } {
  return writeConfigMutation(root, () => {
    const record = rawConfigObject(root) as ConfigRecord;
    const tiers = modelTierMap(record.model);
    const entry: ModelSelectorEntry = { backend: pick.backend, model: pick.model };
    if (pick.thinking !== undefined) entry.thinking = pick.thinking;
    const next = { ...record, model: { ...tiers, default: entry } } as unknown as TumwaterConfig;
    return preservingFileRoles(root, next);
  });
}
