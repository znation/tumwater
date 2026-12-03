/** The whole-file write behind the operator's edit surfaces: `replaceConfigText` (`config
 * edit`'s raw-bytes writer), `setDailyBudgetUsd` (the dashboard's budget endpoint and
 * `config set maxDailyCostUsd`'s dedicated cap verb) and `setRoleModelFields` (the dashboard
 * role drawer's Model overrides editor). The per-key verbs — `setConfigKey` and
 * `unsetConfigKey` — live in config-write.ts, split off so this module is the "whole config"
 * family rather than everything in config-write.ts. */
import { isJsonObject, objectOrEmpty } from "../files/json-object.js";
import { typeName } from "./config-field-checks.js";
import { jsonSlipSuffix } from "../files/json-syntax.js";
import { errorMessage } from "../text/text.js";
import { configPath, CONFIG_BASENAME } from "../paths.js";
import { writeJsonAtomic } from "../files/json-files.js";
import { readTextOrNull } from "../files/files.js";
import type { TumwaterConfig } from "./config-schema.js";
import { validateConfig } from "./config-validation.js";
import { collapseBackendAliases, overlayDefaults, defaultConfig, knownRoleIdsCached } from "./config.js";
import { checkDailyBudgetUsd } from "./config-keys.js";
import { fail, rawConfigObject, withConfigLock, preserveFileRoles, without, writeConfigMutation } from "./config-write-core.js";
import { unknownRoleMessage } from "../roles/roles.js";

/** Set the daily cost budget cap in tumwater.json through the shared writer idiom (see
 * writeConfigMutation), after checkDailyBudgetUsd has screened the value with its own
 * actionable message — the one both dashboards flash. A cap the config already resolves to
 * (an omitted key resolves to the default) returns `unchanged: true` and writes nothing. */
export function setDailyBudgetUsd(
  root: string,
  value: number,
): { ok: true; unchanged?: true } | { ok: false; error: string } {
  const problem = checkDailyBudgetUsd(value);
  if (problem) return fail(problem);
  let unchanged = false;
  const result = writeConfigMutation(root, (cfg) => {
    if (cfg.maxDailyCostUsd === value) {
      unchanged = true;
      return cfg; // the loaded config itself: writeConfigMutation skips the write
    }
    const next = { ...cfg, maxDailyCostUsd: value };
    // A whole-config write: keep the file's own roles section (see preserveFileRoles).
    preserveFileRoles(root, next);
    return next;
  });
  return result.ok && unchanged ? { ok: true, unchanged: true } : result;
}

/** Set a role's provider/model/thinking/backend override set in tumwater.json (`roles.<base>`),
 * the write behind the dashboard role drawer's Model overrides editor: one writeConfigMutation
 * rebuilds `roles.<base>` from the FILE's own `roles` section (the `rawConfigObject(root).roles` /
 * `objectOrEmpty` idiom setConfigKey's role branch uses, so the write never re-expands the
 * operator's partial section), and validateConfig's `roles.<id>` check (checkModelTriple,
 * modelShape "tier-name") owns the whole candidate, so a bad `thinking` level writes nothing.
 * An unknown base id writes nothing too — refused up front, because validateConfig is skipped
 * on the no-op path (a clear of fields a role the file never held changes nothing) and the
 * writer must not answer a phantom role "updated". `undefined` leaves that field as the file
 * has it; `""` deletes it (never stores an empty string, which checkStringField rejects), and
 * clearing the entry's last override removes `roles.<base>` entirely rather than leaving an
 * empty object (the file-wide no-empty-object invariant unsetConfigKey's `without` keeps).
 * An all-no-op call (every named field already absent-or-equal) returns the loaded config
 * unchanged and writeConfigMutation skips the write, so clearing keys the file never held
 * leaves its bytes identical. */
export function setRoleModelFields(
  root: string,
  base: string,
  fields: { provider?: string; model?: string; thinking?: string; backend?: string },
): { ok: true; unchanged?: true } | { ok: false; error: string } {
  // An unknown base id writes nothing. validateConfig owns the refusal when the write changes
  // the candidate, but it is skipped on the no-op path (clearing fields a role the file never
  // held changes nothing), so refuse the phantom role up front — the same knownRoleIds guard
  // the CLI's unsetConfigKey clear paths and the GUI's rejectBadRole use — rather than answer
  // a bogus id "updated".
  if (!knownRoleIdsCached(root).includes(base)) return fail(unknownRoleMessage(base, knownRoleIdsCached(root)));
  let unchanged: true | undefined; // set when no field differs from the file
  const result = writeConfigMutation(root, (cfg) => {
    const rawRolesCandidate = rawConfigObject(root).roles;
    const rawRoles = objectOrEmpty(rawRolesCandidate) as Record<string, Record<string, unknown>>;
    const rawEntryCandidate = rawRoles[base];
    const rawEntry = objectOrEmpty(rawEntryCandidate);
    const nextEntry = { ...rawEntry };
    let changed = false;
    for (const [key, value] of Object.entries(fields)) {
      if (value === undefined) continue; // leave that field as the file has it
      if (value === "") {
        if (Object.prototype.hasOwnProperty.call(nextEntry, key)) {
          delete nextEntry[key];
          changed = true;
        }
      } else if (nextEntry[key] !== value) {
        nextEntry[key] = value;
        changed = true;
      }
    }
    if (!changed) {
      unchanged = true;
      return cfg; // writeConfigMutation skips the write — file bytes identical
    }
    const nextRoles = { ...rawRoles };
    // Clearing the entry's last override empties it — never leave an empty `roles.<base>: {}`
    // (the file-wide no-empty-object invariant unsetConfigKey's `without` keeps); an emptied
    // entry falls back to the catalog's defaults at load. When the section empties entirely,
    // drop the `roles` key too, exactly as unsetConfigKey's role branch does.
    if (Object.keys(nextEntry).length === 0) delete nextRoles[base];
    else nextRoles[base] = nextEntry;
    if (Object.keys(nextRoles).length === 0)
      return without(cfg as unknown as Record<string, unknown>, "roles") as unknown as TumwaterConfig;
    return { ...cfg, roles: nextRoles } as unknown as TumwaterConfig;
  });
  if (result.ok && unchanged) return { ok: true, unchanged: true };
  return result;
}

/** Replace the whole tumwater.json from its replacement `text` (the raw bytes an editor or a
 * `--file` supplied), the bulk twin of the per-key `config set`/`unset` verbs: `edit` is the
 * command that takes the whole file, so a multi-key change goes through this same lock,
 * validation and atomic write instead of a hand edit that is not validated until the next ~2 s
 * poll. The write is all-or-nothing and byte-exact when it lands: the `text` must parse as JSON
 * and be an object (a scalar or array is refused), then it passes the same two-pass validation a
 * load runs (the raw file first, so its own errors keep their precise messages, then the merged
 * candidate, so cross-field defaults still apply); the accepted object is serialized as
 * two-space JSON with a trailing newline and written atomically under the config lock, or not
 * written at all when that serialization is already byte-identical to the current file. A whole
 * write like this cannot re-expand the file's roles section — it writes exactly the object the
 * caller supplied — so INV-B3 stays true: a partial `roles` section is preserved verbatim
 * because it is the file's own bytes. The writer writes exactly the supplied file text and never
 * commits (the config is untracked); every failure returns `{ ok: false, error }` and leaves the
 * file byte-identical, the same contract as `writeConfigMutation`.
 *
 * `changed` reports whether the file's bytes changed on disk: `false` when the accepted
 * serialization equals the current file (including a whitespace-only difference, which the
 * two-space re-serialization folds away), `true` after a real write. A missing file is the bare
 * defaults, so its `current` reads as empty and any accepted object writes as `changed: true`.
 */
export function replaceConfigText(
  root: string,
  text: string,
): { ok: true; changed: boolean } | { ok: false; error: string } {
  const file = configPath(root);
  try {
    return withConfigLock(root, (): { ok: true; changed: boolean } | { ok: false; error: string } => {
      let raw: unknown;
      try {
        raw = JSON.parse(text);
      } catch (err) {
        return fail(`${CONFIG_BASENAME} is not valid JSON: ${errorMessage(err)}${jsonSlipSuffix(text)}`);
      }
      if (!isJsonObject(raw)) return fail(`${CONFIG_BASENAME} must hold a JSON object (got ${typeName(raw)})`);
      // Collapse legacy/new pi spellings so an editor that wrote both forms never lands them;
      // the collapse is idempotent, so it cannot alter a file that held one spelling.
      const collapsed = collapseBackendAliases(raw as unknown as TumwaterConfig);
      try {
        validateConfig(collapsed, CONFIG_BASENAME, true); // raw pass — the file's own message wins
      } catch (err) {
        return fail(errorMessage(err));
      }
      try {
        validateConfig(overlayDefaults(defaultConfig(), collapsed)); // merged pass — cross-field defaults
      } catch (err) {
        return fail(errorMessage(err));
      }
      const candidate = JSON.stringify(collapsed, null, 2) + "\n";
      const current = readTextOrNull(file) ?? ""; // absent file — the bare defaults; a write always changes something
      if (candidate === current) return { ok: true, changed: false };
      try {
        writeJsonAtomic(file, collapsed, true); // writes exactly `candidate` (2-space + newline)
      } catch (err) {
        return fail(errorMessage(err));
      }
      return { ok: true, changed: true };
    });
  } catch (err) {
    return fail(errorMessage(err)); // lock acquire timeout/failure — nothing written
  }
}
