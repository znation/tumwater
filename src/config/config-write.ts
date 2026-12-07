/** Harness-mediated config WRITES — the keyed operator-editor mutators behind the operator
 * surfaces (the GUI's `config set`/`unset`, the CLI, `role --min-run-interval`), addressed by
 * key through config-keys.ts. The shared write MACHINERY these verbs run on — the load →
 * validate → atomic-write idiom, the cross-process lock, and the raw/preserve-role helpers —
 * lives in config-write-core.ts, which the director's staged request (config-request.ts) also
 * consumes; every writer here loads fresh (bypassing config.ts's stat cache), validates before
 * writing, and writes atomically, because readers poll tumwater.json every ~2 s. The read side —
 * defaults, loading, saving, and the role-selection helpers — lives in config.ts, the per-run
 * model derivations in config-views.ts, and the config KEY language — how keys are parsed,
 * addressed and given per-key value screeners — lives in config-keys.ts (both the write verbs
 * here and the read side / doctor share it). The whole-config verbs — replaceConfigText,
 * setDailyBudgetUsd and setRoleModelFields — live in config-write-whole.ts, and the plain-number
 * shape screen lives in config-write-exponent.ts. */
import { isDeepStrictEqual } from "node:util";
import { modelTierMap, type TumwaterConfig } from "./config-schema.js";
import { isJsonObject, objectOrEmpty } from "../files/json-object.js";
import { show } from "./config-field-checks.js";
import { canonicalConfigKey } from "./config-aliases.js";
import {
  loadConfig,
  collapseBackendAliases,
} from "./config.js";
import {
  checkDailyBudgetUsd,
  checkQuietHours,
  parseConfigKey,
  PER_KEY_VALIDATORS,
  unknownConfigKeyError,
  unknownRoleFieldError,
} from "./config-keys.js";
import {
  writeConfigMutation,
  fail,
  rawConfigObject,
  without,
  preservingFileRoles,
  preserveFileRoles,
  withSectionOrDropped,
  type ConfigRecord,
} from "./config-write-core.js";
import { exponentRefusal } from "./config-write-exponent.js";

/** True when the config file at `root` lacks the legacy top-level `key` (`provider` /
 * `fallbackModel`). The read is fresh — bypasses the stat cache on purpose. A broken file reads
 * as present (false): writeConfigMutation fails it with its own message. */
function legacyKeyAbsent(root: string, key: string): boolean {
  try {
    const c = loadConfig(root);
    return (c as unknown as Record<string, unknown>)[key] === undefined;
  } catch {
    return false;
  }
}

/** Drop `field` from the `backends.<backend>` entry of the config `next`, dropping the whole
 * backend entry when it empties. The one home of the "remove a nested backend field, drop the
 * backend when empty" step the legacy `agentBin`/`piArgs` collapse uses. */
function dropNestedBackendField(
  next: TumwaterConfig,
  backend: string,
  field: string,
): TumwaterConfig {
  const record = next as unknown as { backends?: Record<string, Record<string, unknown>> };
  const backends = { ...(record.backends ?? {}) };
  const entry = { ...(backends[backend] ?? {}) };
  delete entry[field];
  if (Object.keys(entry).length === 0) delete backends[backend];
  else backends[backend] = entry;
  return { ...next, backends: backends };
}

// The result union the config-write verbs return: either the parsed value and the previous
// one (so a caller can confirm the change; a value equal to the resolved one is a no-op and
// the result carries `unchanged`), or a failure that left the file untouched. Shared by
// setConfigKey and its per-key dispatches (writeDottedKey / writeTopLevelKey) below.
type SetConfigKeyResult =
  | { ok: true; value: unknown; oldValue: unknown; note?: string; unchanged?: true }
  | { ok: false; error: string };
/** Set ONE top-level key of tumwater.json from its raw CLI text (`tumwater config set`'s
 * engine): the key must be a member of TOP_LEVEL_KEYS — the same protection checkKnownKeys
 * gives the file itself, so `config set modle x` cannot write a dead key the runtime would
 * silently ignore — and the value is JSON.parse(rawValue) when that parses, else the literal
 * string (so `set maxDailyCostUsd 20` is the number 20 and `set model gpt-5` is the string
 * "gpt-5"; the whole merged candidate is then validated, so a type mismatch like
 * `set maxDailyCostUsd "20"` fails with validateConfig's own message and the file stays
 * byte-identical). Top-level keys are replaced wholesale; a DOTTED key
 * (`maxDailyCostUsdPerRole.<role>`, `quietHoursPerRole.<role>`, `roles.<id>.<field>` —
 * parseConfigKey) merges ONE entry into the existing map/section, so an operator steers one
 * role at a time without re-typing the others. A dotted role field must be a member of
 * ROLE_ENTRY_KEYS (a did-you-mean suggestion otherwise, via text/suggest.ts's typoSuffix); a
 * typo'd role id and a type-invalid value are left for validateConfig to reject with its own
 * actionable message. Returns the parsed value and the previous one so the caller can
 * confirm the change; on any failure the file is untouched
 * (see writeConfigMutation). A value equal to the resolved one is a no-op: nothing is written and
 * the result carries `unchanged`. */
export function setConfigKey(
  root: string,
  key: string,
  rawValue: string,
): SetConfigKeyResult {
  // The helpers are declared here — above the body — so they close over `root`; the two
  // write dispatches (writeDottedKey / writeTopLevelKey) each own one writeConfigMutation
  // and the per-kind merge groups close over that call's `value`/`unchanged`/`oldValue`.
  // One named handler per parsed dotted-key kind: the shape/validator screen, then one
  // writeConfigMutation whose callback is the `switch (parsed.kind)` over the merge helpers.
  const writeDottedKey = (
    parsed: Exclude<ReturnType<typeof parseConfigKey>, { kind: "top" } | { kind: "error" }>,
    value: unknown,
  ): SetConfigKeyResult => {
    const fieldError =
      parsed.kind === "role" ? unknownRoleFieldError(parsed.id, parsed.field) : null;
    if (fieldError) return fail(fieldError);
    if (parsed.kind === "map") {
      // Name the key the operator actually typed (`maxDailyCostUsdPerRole.qa`), not the
      // team-wide field the shared validator's message would otherwise default to.
      const label = `${parsed.map}.${parsed.role}`;
      const validator =
        parsed.map === "maxDailyCostUsdPerRole"
          ? checkDailyBudgetUsd
          : checkQuietHours;
      const problem = validator(value, label);
      if (problem) return fail(problem);
    }
    if (parsed.kind === "tier" && (typeof value !== "string" || value === "")) {
      return fail(`model.${parsed.tier} must be a model id (e.g. \`config set model.strong huggingface/zai-org/GLM-5.3-Flash:together:low\`) — got ${show(value)}`);
    }
    // The two merge groups close over these locals of the one writeConfigMutation below.
    let oldValue: unknown;
    let unchanged: true | undefined;
    // The map and section arms each merge one entry/field into a loaded object section, keeping
    // its other fields — the two read/merge/preserve bodies are identical apart from the section
    // name and the entry key, so one helper holds that shared read (with the unchanged
    // early-return), the one-key merge, and the roles-preserving write. validateConfig in
    // writeConfigMutation owns the value type, so a bad value fails there and writes nothing.
    const mergeIntoSection = (
      record: ConfigRecord,
      section: string,
      entry: string,
    ): TumwaterConfig => {
      const existing = (record[section] as Record<string, unknown> | undefined) ?? {};
      oldValue = existing[entry];
      if (isDeepStrictEqual(oldValue, value)) {
        unchanged = true;
        return record as unknown as TumwaterConfig;
      }
      const next = { ...record, [section]: { ...existing, [entry]: value } } as unknown as TumwaterConfig;
      return preservingFileRoles(root, next);
    };
    const mergeMapEntry = (
      record: ConfigRecord,
      parsed: Extract<ReturnType<typeof parseConfigKey>, { kind: "map" }>,
    ): TumwaterConfig => mergeIntoSection(record, parsed.map, parsed.role);
    const mergeTier = (
      record: ConfigRecord,
      parsed: Extract<ReturnType<typeof parseConfigKey>, { kind: "tier" }>,
    ): TumwaterConfig => {
      // Setting a tier on a string `model` promotes it to the map form rather than
      // overwriting the bare string — the other tiers' models survive (modelTierMap owns
      // that reading). validateConfig in writeConfigMutation owns the
      // type truth of the merged map, so the cast is safe: a type-invalid merge fails
      // there and nothing is written.
      const existing = modelTierMap(record.model);
      oldValue = existing[parsed.tier];
      if (isDeepStrictEqual(oldValue, value)) {
        unchanged = true;
        return record as unknown as TumwaterConfig;
      }
      const next = { ...record, model: { ...existing, [parsed.tier]: value } } as unknown as TumwaterConfig;
      return preservingFileRoles(root, next);
    };
    const mergeSection = (
      record: ConfigRecord,
      parsed: Extract<ReturnType<typeof parseConfigKey>, { kind: "section" }>,
    ): TumwaterConfig => mergeIntoSection(record, parsed.section, parsed.field);
    const mergeAgent = (
      record: ConfigRecord,
      parsed: Extract<ReturnType<typeof parseConfigKey>, { kind: "agent" }>,
    ): TumwaterConfig => {
      // Merge one field of one backend's entry, preserving the other field and the other
      // backends. validateConfig in writeConfigMutation owns the value type, so a bad
      // value fails there and nothing is written.
      const backends = { ...(record.backends as Record<string, Record<string, unknown>> | undefined) };
      const entry = { ...(backends[parsed.id] ?? {}) };
      oldValue = entry[parsed.field];
      if (isDeepStrictEqual(oldValue, value)) {
        unchanged = true;
        return record as unknown as TumwaterConfig;
      }
      entry[parsed.field] = value;
      backends[parsed.id] = entry;
      const next = { ...record, backends: backends } as unknown as TumwaterConfig;
      // Writers keep one spelling: the new pi form drops its legacy alias so the file can
      // never hold both (validateConfig's raw pass rejects a file that does).
      if (parsed.id === "pi") {
        const nextRecord = next as unknown as Record<string, unknown>;
        if (parsed.field === "bin") delete nextRecord.agentBin;
        else delete nextRecord.piArgs;
      }
      return preservingFileRoles(root, next);
    };
    const mergeRoleEntry = (
      record: ConfigRecord,
      parsed: Extract<ReturnType<typeof parseConfigKey>, { kind: "role" }>,
    ): TumwaterConfig => {
      // Base the merge on the FILE's own roles, not the loaded (catalog-merged) map: an
      // unrelated dotted write must not re-expand the operator's partial section to every
      // built-in (see preserveFileRoles). A role absent from the file gets a fresh entry with
      // just this field; the catalog still fills its other defaults at load.
      const rawRolesCandidate = rawConfigObject(root).roles;
      const rawRoles = objectOrEmpty(rawRolesCandidate) as Record<string, Record<string, unknown>>;
      const rawEntryCandidate = rawRoles[parsed.id];
      const rawEntry = objectOrEmpty(rawEntryCandidate);
      oldValue = record.roles?.[parsed.id]?.[parsed.field];
      if (isDeepStrictEqual(oldValue, value)) {
        unchanged = true;
        return record as unknown as TumwaterConfig;
      }
      const roles = {
        ...rawRoles,
        [parsed.id]: { ...rawEntry, [parsed.field]: value },
      };
      // The merged entry is only partially typed here (the value is unknown until
      // validation); validateConfig below owns the type truth, so the cast is safe —
      // a type-invalid merge fails there and nothing is written.
      return { ...record, roles } as unknown as TumwaterConfig;
    };
    const result = writeConfigMutation(root, (cfg) => {
      const record = cfg as unknown as ConfigRecord;
      switch (parsed.kind) {
        case "map":
          return mergeMapEntry(record, parsed);
        case "tier":
          return mergeTier(record, parsed);
        case "section":
          return mergeSection(record, parsed);
        case "agent":
          return mergeAgent(record, parsed);
        case "role":
          return mergeRoleEntry(record, parsed);
      }
    });
    if (!result.ok) return result;
    if (unchanged) return { ok: true, value, oldValue, unchanged: true };
    // A string replaces a whole object tier entry, so its `backend` goes with it.
    if (parsed.kind === "tier" && isJsonObject(oldValue)) {
      const dropped =
        typeof oldValue.backend === "string" ? `backend ${show(oldValue.backend)}` : "its other keys";
      return {
        ok: true,
        value,
        oldValue,
        note: `model.${parsed.tier} was an object entry — the string replaces it, dropping ${dropped}`,
      };
    }
    return { ok: true, value, oldValue };
  };

  // One named handler for a top-level key: the unknown-key refusal, the legacy
  // provider/fallbackModel absence refusal, the per-key validator, then one writeConfigMutation
  // whose callback applies the legacy/whole-section spelling collapses.
  const writeTopLevelKey = (key: string, value: unknown): SetConfigKeyResult => {
    const unknown = unknownConfigKeyError(key);
    if (unknown) return fail(unknown);
    // Legacy `provider` / `fallbackModel` are accepted to FIX an existing value (a config
    // that already has one keeps the old meaning), but `config set` never adds them to a
    // config that lacks them — the new-form writers emit `model` and `fallback` only.
    if (key === "provider" || key === "fallbackModel") {
      const absent = legacyKeyAbsent(root, key);
      if (absent)
        return fail(`config set ${key}: this config has no ${key}, and a writer never adds legacy ${key} — set \`${key === "provider" ? "model" : "fallback"}\` instead`);
    }
    const perKeyValidator = PER_KEY_VALIDATORS[key];
    if (perKeyValidator) {
      const problem = perKeyValidator(value);
      if (problem) return fail(problem);
    }
    let oldValue: unknown;
    let unchanged: true | undefined;
    // Writers keep one spelling: a legacy top-level set drops the matching backends.pi field, so
    // the file can never hold both (validateConfig's raw pass rejects a file that does).
    const dropLegacyPiAlias = (next: TumwaterConfig, key: string): TumwaterConfig =>
      dropNestedBackendField(next, "pi", key === "agentBin" ? "bin" : "args");
    const result = writeConfigMutation(root, (cfg) => {
      oldValue = (cfg as unknown as Record<string, unknown>)[key];
      if (isDeepStrictEqual(oldValue, value)) {
        unchanged = true;
        return cfg;
      }
      const next = { ...cfg, [key]: value };
      // `roles` merges per-entry at load (overlayDefaults seeds the catalog and lets the file
      // override one entry), so an unrelated whole-config write must not re-expand the file's
      // own roles section to the catalog — that would silently rewrite what the operator wrote.
      // When the key IS `roles` the value is the replacement, so it is left alone.
      if (key !== "roles") preserveFileRoles(root, next);
      // Writers keep one spelling: a whole-section `backends` set (the GUI Save path) drops the
      // legacy agentBin/piArgs aliases the new pi form now carries, so the file can never hold
      // both — the same collapseBackendAliases rule the whole-config writers (above and in
      // config.ts) use, so the alias policy cannot drift between the per-key arm and the others.
      if (key === "backends") return collapseBackendAliases(next);
      if (key === "agentBin" || key === "piArgs") return dropLegacyPiAlias(next, key);
      return next;
    });
    if (!result.ok) return result;
    if (unchanged) return { ok: true, value, oldValue, unchanged: true };
    return { ok: true, value, oldValue };
  };

  key = canonicalConfigKey(key);
  const parsed = parseConfigKey(key);
  if (parsed.kind === "error") return fail(parsed.error);
  // Shape, before the JSON.parse, for every plain-positive-integer, plain-second-count,
  // plain-dollar or plain-number key this verb can write — the top-level run-concurrency knobs
  // and legacy merge batch cap, the integer-bound team-scope keys that arrive as a dotted key
  // (`roles.<id>.instances`, the `bootstrap.untilPlansDone`, `githubIssues.scanIntervalMinutes`
  // and `check.fullIntervalMinutes` section fields), the duration-typed keys (the top-level
  // second-count knobs plus `review`/`check`/`idleBackoff`'s second fields and
  // `roles.<id>.minRunIntervalSeconds`), the dollar-typed keys (`maxDailyCostUsd`, the
  // `maxDailyCostUsdPerRole.<role>` map entry), and the plain-number knobs (the top-level
  // session/log/disk/maintenance/thrash fields plus `idleBackoff.factor`): refuse an exponent
  // spelling ("4e1" → 40, "1e2" → 100) that JSON.parse would read past the key's numeric
  // check and silently write, naming the key and writing nothing — the twin of the per-role
  // guards and the GUI Settings rows and cap drawer.
  // A non-exponent invalid falls through for validateConfig (whose message names the key).
  // Empty clears the key below.
  const trimmed = rawValue.trim();
  const refusal = exponentRefusal(parsed, key, trimmed);
  if (refusal) return fail(refusal);
  let value: unknown;
  try {
    value = JSON.parse(rawValue);
  } catch {
    value = rawValue; // not JSON: the literal string, so `set model gpt-5` needs no quotes
  }
  if (parsed.kind !== "top") return writeDottedKey(parsed, value);
  return writeTopLevelKey(key, value);
}
/** Unset the top-level key `parsed.key` from the raw file, reverting it to its default or to
 * absence (a whole-config write). Absent from the file (only a default carries it): nothing to
 * remove — return the config unchanged so writeConfigMutation skips the write. */
function unsetTopKey(
  root: string,
  cfg: TumwaterConfig,
  raw: ConfigRecord,
  parsed: Extract<ReturnType<typeof parseConfigKey>, { kind: "top" }>,
): { cfg: TumwaterConfig; oldValue: unknown } {
  // Absent from the file (only a default carries it): nothing to remove.
  if (!Object.hasOwn(raw, parsed.key)) return { cfg, oldValue: undefined };
  const oldValue = raw[parsed.key];
  const record = cfg as unknown as ConfigRecord;
  const next = without(record, parsed.key) as unknown as TumwaterConfig;
  // An unrelated unset is a whole-config write too: keep the file's own roles section.
  if (parsed.key !== "roles") preserveFileRoles(root, next);
  return { cfg: next, oldValue };
}

/** Unset ONE dotted-map entry (`maxDailyCostUsdPerRole.<role>` / `quietHoursPerRole.<role>`),
 * preserving its siblings; the `parsed.map` section is dropped when it empties. An absent file
 * entry is a no-op success that leaves the config unchanged. */
function unsetMapEntry(
  root: string,
  cfg: TumwaterConfig,
  raw: ConfigRecord,
  parsed: Extract<ReturnType<typeof parseConfigKey>, { kind: "map" }>,
): { cfg: TumwaterConfig; oldValue: unknown } {
  const rawMap = objectOrEmpty(raw[parsed.map]);
  if (!Object.hasOwn(rawMap, parsed.role)) return { cfg, oldValue: undefined }; // absent file entry: a no-op success
  const oldValue = rawMap[parsed.role];
  const record = cfg as unknown as ConfigRecord;
  const existing = (record[parsed.map] as Record<string, unknown> | undefined) ?? {};
  const next = without(existing, parsed.role);
  return { cfg: withSectionOrDropped(root, cfg, parsed.map, next), oldValue };
}

/** Unset one `model.<tier>`; a string `model` resolves to { default } (modelTierMap), so unsetting
 * a tier the FILE does not hold is a no-op that leaves the string untouched. The `model` section
 * is dropped when it empties. */
function unsetModelTier(
  root: string,
  cfg: TumwaterConfig,
  raw: ConfigRecord,
  parsed: Extract<ReturnType<typeof parseConfigKey>, { kind: "tier" }>,
): { cfg: TumwaterConfig; oldValue: unknown } {
  // A string `model` resolves to { default } (modelTierMap); unsetting a tier the FILE
  // does not hold is a no-op that leaves the string untouched.
  const rawTiers = modelTierMap(raw.model);
  if (!Object.hasOwn(rawTiers, parsed.tier)) return { cfg, oldValue: undefined };
  const oldValue = rawTiers[parsed.tier];
  const existing = modelTierMap(cfg.model);
  const next = without(existing, parsed.tier);
  return { cfg: withSectionOrDropped(root, cfg, "model", next), oldValue };
}

/** Unset ONE dotted section field (`backoff.<field>` / `bootstrap.<field>` …), preserving its
 * siblings; the section is dropped when it empties. Presence is judged against the FILE: a field
 * only the default carries is a no-op success. */
function unsetSectionField(
  root: string,
  cfg: TumwaterConfig,
  raw: ConfigRecord,
  parsed: Extract<ReturnType<typeof parseConfigKey>, { kind: "section" }>,
): { cfg: TumwaterConfig; oldValue: unknown } {
  // Presence is judged against the FILE: a field only the default carries is a no-op
  // success, and an emptied section leaves the file.
  const rawSection = objectOrEmpty(raw[parsed.section]);
  if (!Object.hasOwn(rawSection, parsed.field)) return { cfg, oldValue: undefined };
  const oldValue = rawSection[parsed.field];
  const record = cfg as unknown as ConfigRecord;
  const existing = (record[parsed.section] as Record<string, unknown> | undefined) ?? {};
  return { cfg: withSectionOrDropped(root, cfg, parsed.section, without(existing, parsed.field)), oldValue };
}

/** Unset ONE `backends.<id>` field (`bin`/`args`/`configDir`); the entry and the `backends`
 * section are dropped when they empty, so the file never keeps an empty object. Presence is
 * judged against the FILE, so a field only the default (or the legacy alias's resolved view)
 * carries is a no-op success. */
function unsetBackendField(
  root: string,
  cfg: TumwaterConfig,
  raw: ConfigRecord,
  parsed: Extract<ReturnType<typeof parseConfigKey>, { kind: "agent" }>,
): { cfg: TumwaterConfig; oldValue: unknown } {
  // Presence is judged against the FILE, so unsetting a field only the default (or the
  // legacy alias's resolved view) carries is a no-op success. The entry and the `backends`
  // section are dropped when they empty, so the file never keeps an empty object.
  const rawBackends = objectOrEmpty(raw.backends);
  const rawEntry = objectOrEmpty(rawBackends[parsed.id]);
  if (!Object.hasOwn(rawEntry, parsed.field)) return { cfg, oldValue: undefined }; // absent file field: a no-op success
  const oldValue = rawEntry[parsed.field];
  const record = cfg as unknown as ConfigRecord;
  const backends = { ...(record.backends as Record<string, Record<string, unknown>> | undefined) };
  const entry = { ...(backends[parsed.id] ?? {}) };
  delete entry[parsed.field];
  if (Object.keys(entry).length === 0) delete backends[parsed.id];
  else backends[parsed.id] = entry;
  return { cfg: withSectionOrDropped(root, cfg, "backends", backends), oldValue };
}

/** Unset ONE `roles.<id>` field, based on the FILE's own roles — not the loaded (catalog-merged)
 * map — so the write must not re-expand the operator's partial section to every built-in. The
 * entry is dropped when it empties, and the whole `roles` section when it was the last one. */
function unsetRoleField(
  cfg: TumwaterConfig,
  raw: ConfigRecord,
  parsed: Extract<ReturnType<typeof parseConfigKey>, { kind: "role" }>,
): { cfg: TumwaterConfig; oldValue: unknown } {
  const rawRoles = objectOrEmpty(raw.roles);
  const rawEntry = objectOrEmpty(rawRoles[parsed.id]);
  if (!Object.hasOwn(rawEntry, parsed.field)) return { cfg, oldValue: undefined }; // absent file field: a no-op success
  const oldValue = rawEntry[parsed.field];
  // Base the removal on the FILE's own roles, not the loaded (catalog-merged) map: the
  // write must not re-expand the operator's partial section to every built-in.
  const record = cfg as unknown as ConfigRecord;
  const nextEntry = without(rawEntry, parsed.field); // the file's own entry (its field was present, checked above)
  if (Object.keys(nextEntry).length > 0)
    return { cfg: { ...cfg, roles: { ...rawRoles, [parsed.id]: nextEntry } } as unknown as TumwaterConfig, oldValue };
  // The entry emptied: drop it, and the whole `roles` section when it was the last one.
  const nextRoles = without(rawRoles, parsed.id);
  if (Object.keys(nextRoles).length === 0) return { cfg: without(record, "roles") as unknown as TumwaterConfig, oldValue };
  return { cfg: { ...cfg, roles: nextRoles } as unknown as TumwaterConfig, oldValue };
}

/** Remove ONE value of tumwater.json from its raw CLI text (`tumwater config unset <key>`):
 * the inverse of setConfigKey. A bare top-level key is deleted (reverting to its default or
 * to absence); a dotted key (`maxDailyCostUsdPerRole.<role>`, `quietHoursPerRole.<role>`,
 * `model.<tier>`, `roles.<id>.<field>` — parseConfigKey) deletes that one entry or field,
 * preserving its siblings, so an operator retracts one role's override without re-typing the
 * rest. The containing map/`model` key is dropped when it empties, so the file never keeps an
 * empty object (a `roles.<id>` entry cannot empty through the CLI: loadConfig always seeds
 * `enabled`/`minRunIntervalSeconds`). Presence is judged against the raw FILE, not the merged
 * config: a key the file never set but the defaults fill in (a top-level `quietHours`/
 * `maxConcurrent`, a seeded `roles.<id>.minRunIntervalSeconds`) is nothing to remove, so the
 * mutation returns the loaded config unchanged and writeConfigMutation skips the write — the
 * file's bytes stay identical rather than being re-serialized with the defaults expanded.
 * Legacy `provider`/`fallbackModel` unset normally — only
 * `set` refuses to add them. Everything runs through writeConfigMutation (see there): the
 * cross-process lock, validateConfig over the whole merged candidate, and the atomic write
 * still own truth, so a rejected candidate leaves the file byte-identical. oldValue is the
 * file's own value removed, or `undefined` when the file never held it. */
export function unsetConfigKey(
  root: string,
  key: string,
): { ok: true; oldValue: unknown } | { ok: false; error: string } {
  key = canonicalConfigKey(key);
  const parsed = parseConfigKey(key);
  if (parsed.kind === "error") return fail(parsed.error);
  if (parsed.kind === "role") {
    const fieldError = unknownRoleFieldError(parsed.id, parsed.field);
    if (fieldError) return fail(fieldError);
  }
  if (parsed.kind === "top") {
    const unknown = unknownConfigKeyError(key);
    if (unknown) return fail(unknown);
  }
  let oldValue: unknown;
  const result = writeConfigMutation(root, (cfg) => {
    const raw = rawConfigObject(root); // the file's own keys, before defaults fill them in
    let moved: { cfg: TumwaterConfig; oldValue: unknown };
    switch (parsed.kind) {
      case "top":
        moved = unsetTopKey(root, cfg, raw, parsed);
        break;
      case "map":
        moved = unsetMapEntry(root, cfg, raw, parsed);
        break;
      case "tier":
        moved = unsetModelTier(root, cfg, raw, parsed);
        break;
      case "section":
        moved = unsetSectionField(root, cfg, raw, parsed);
        break;
      case "agent":
        moved = unsetBackendField(root, cfg, raw, parsed);
        break;
      case "role":
        moved = unsetRoleField(cfg, raw, parsed);
        break;
    }
    oldValue = moved.oldValue;
    return moved.cfg;
  });
  if (!result.ok) return result;
  return { ok: true, oldValue };
}
