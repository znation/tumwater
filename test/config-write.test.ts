// Tests for src/config/config-write.ts's key-editing engine (setConfigKey) and
// the module-wide invariants the shared write machinery in src/config/config-write-core.ts
// upholds (the file's own roles section, one pi spelling, cross-process locking). The whole-config
// verbs (setDailyBudgetUsd, setRoleModelFields, replaceConfigText) live in
// src/config/config-write-whole.ts, the per-key engine in src/config/config-write.ts, and
// parseConfigKey in src/config/config-keys.ts.
// The budget setter is in test/config-budget.test.ts, the
// config request in test/config-request.test.ts, and unsetConfigKey in
// test/config-unset-key.test.ts. Tests for src/config/config.ts itself live in
// test/config.test.ts and for src/config/config-validation.ts in test/config-validation.test.ts.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { readJson } from "./helpers/json-read.js";
import { spawnLockHolder, stopChild } from "./helpers/child-process.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { setConfigKey, unsetConfigKey } from "../src/config/config-write.js";
import { setDailyBudgetUsd, setRoleModelFields, replaceConfigText } from "../src/config/config-write-whole.js";
import { completionConfigKeys, configValueWords } from "../src/cli/cli-completion.js";
import { parseConfigKey } from "../src/config/config-keys.js";
import { helpTopic } from "../src/cli/cli-help.js";
import { ghUnreadableSentence } from "../src/github/gh.js";
import { defaultConfig, loadConfig, saveConfig } from "../src/config/config.js";

// setConfigKey — `tumwater config set`'s engine: one top-level key, the value JSON-parsed
// when parseable and the literal string otherwise, the whole merged candidate validated
// before any write.
test("setConfigKey parses JSON values, keeps literal strings, and preserves other keys", () => {
  const dir = tmpdir();
  const base = defaultConfig();
  base.maxConcurrent = 3;
  saveConfig(dir, base);

  // A JSON-parseable value keeps its parsed type: numbers stay numbers, quoted text strings.
  let r = setConfigKey(dir, "minRunIntervalSeconds", "45");
  assert.deepEqual(r, { ok: true, value: 45, oldValue: defaultConfig().minRunIntervalSeconds });
  let raw = readJson(path.join(dir, "tumwater.json")) as Record<string, unknown>;
  assert.equal(raw.minRunIntervalSeconds, 45, "config set minRunIntervalSeconds=45 persists the parsed number 45");
  assert.equal(raw.maxConcurrent, 3, "other keys preserved");

  r = setConfigKey(dir, "model", '"gpt-5"');
  assert.ok(r.ok && r.value === "gpt-5");

  // A non-JSON value lands as the literal string — `set model gpt-5` needs no quotes.
  r = setConfigKey(dir, "model", "gpt-5");
  assert.ok(r.ok && r.value === "gpt-5" && r.oldValue === "gpt-5");
  raw = readJson(path.join(dir, "tumwater.json")) as Record<string, unknown>;
  assert.equal(raw.model, "gpt-5", "config set model gpt-5 (unquoted) persists the literal string gpt-5");
});

// The `tumwater help config` example lists settable top-level keys (BUGS.md 2026-10-11): it
// named the legacy `fallbackModel`, which `config set` refuses to add to a fresh config, so
// the usage text pointed a first-time user at a key the command then rejected. The example's
// keys are read from the help text itself and run through the writer, so help cannot name a
// legacy-only key the writer refuses absent a prior value again.
test("the config help example names no key the writer refuses as legacy-only", () => {
  const dir = tmpdir();
  saveConfig(dir, defaultConfig());

  const stanza = helpTopic("config")!;
  const match = /top-level key — ([\s\S]*?), among others/.exec(stanza);
  assert.ok(match, "the config help still describes its settable-key example");
  const keys = match![1]!.split(",").map((s) => /^\s*([A-Za-z][A-Za-z0-9]*)/.exec(s)![1]!);
  assert.ok(keys.includes("fallback"), "the example names the current fallback key");
  assert.ok(!keys.includes("fallbackModel"), "the example drops the legacy-only fallbackModel");
  for (const key of keys) {
    const r = setConfigKey(dir, key, "{}");
    if (!r.ok) assert.doesNotMatch(r.error, /writer never adds legacy/, `help example key ${key} is refused as legacy`);
  }
});

test("setConfigKey rejects an unknown key and a type-invalid value, leaving the file untouched", () => {
  const dir = tmpdir();
  saveConfig(dir, defaultConfig());
  const file = path.join(dir, "tumwater.json");
  const before = fs.readFileSync(file, "utf8");

  // An unknown key: the error names the valid keys (the same list checkKnownKeys enforces)
  // and points a typo at its real spelling, like the unknown-command error does.
  let r = setConfigKey(dir, "modle", "x");
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.match(r.error, /unknown config key "modle" \(valid top-level keys: .+\)/);
    assert.match(r.error, /— did you mean `model`\?/);
  }

  // A type-invalid value fails with validateConfig's own message.
  r = setConfigKey(dir, "minRunIntervalSeconds", '"45"');
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /minRunIntervalSeconds must be a number of 0 or more/);

  // Both failures left tumwater.json byte-identical.
  assert.equal(fs.readFileSync(file, "utf8"), before);
});

test("setConfigKey screens autoDecide to a boolean and refuses anything else untouched", () => {
  const dir = tmpdir();
  saveConfig(dir, defaultConfig());
  const file = path.join(dir, "tumwater.json");

  // The JSON literal round-trips to the boolean the Settings row's field text holds.
  let r = setConfigKey(dir, "autoDecide", "true");
  assert.ok(r.ok && r.value === true, "config set autoDecide true stores the boolean");
  assert.equal((readJson(file) as Record<string, unknown>).autoDecide, true);
  const before = fs.readFileSync(file, "utf8");

  // A non-boolean fails the per-key screen with validateConfig's own wording, untouched.
  r = setConfigKey(dir, "autoDecide", "yes");
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /autoDecide must be true or false \(got "yes"\)/);
  assert.equal(fs.readFileSync(file, "utf8"), before, "the refusal leaves the file byte-identical");
});

test("setConfigKey writes and clears quietHours; a malformed window fails untouched", () => {
  const dir = tmpdir();
  saveConfig(dir, defaultConfig());
  const file = path.join(dir, "tumwater.json");

  // A valid window persists as the literal string (no JSON quotes needed).
  let r = setConfigKey(dir, "quietHours", "23:00-07:00");
  assert.ok(r.ok && r.value === "23:00-07:00");
  let raw = readJson(file) as Record<string, unknown>;
  assert.equal(raw.quietHours, "23:00-07:00", "a valid quietHours persists as the literal string");

  // An empty string is the documented off.
  r = setConfigKey(dir, "quietHours", "");
  assert.ok(r.ok && r.value === "");
  raw = readJson(file) as Record<string, unknown>;
  assert.equal(raw.quietHours, "", "an empty quietHours persists as the documented off value");

  // A malformed window fails with checkQuietHours's own actionable message, and the file is
  // byte-identical — the per-key validator screens it before writeConfigMutation runs.
  const before = fs.readFileSync(file, "utf8");
  r = setConfigKey(dir, "quietHours", "25:00-07:00");
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /quietHours times must be 24-hour/);
  assert.equal(fs.readFileSync(file, "utf8"), before);
});

// Dotted per-role keys (parseConfigKey via setConfigKey): `<map>.<role>` and
// `roles.<id>.<field>` MERGE one entry into the existing map/section, so steering one role
// never requires re-typing the others; bare keys keep their whole-value semantics.
test("setConfigKey merges one dotted map entry, preserving the other roles' entries", () => {
  const dir = tmpdir();
  const base = defaultConfig();
  base.maxDailyCostUsdPerRole = { qa: 2 };
  base.quietHoursPerRole = { qa: "23:00-07:00" };
  saveConfig(dir, base);
  const file = path.join(dir, "tumwater.json");

  // A dotted dollar-cap entry merges: qa's value stays byte-identical in the file.
  const before = fs.readFileSync(file, "utf8");
  let r = setConfigKey(dir, "maxDailyCostUsdPerRole.feature", "1.5");
  assert.ok(r.ok && r.value === 1.5 && r.oldValue === undefined, JSON.stringify(r));
  const raw = readJson(file) as Record<string, unknown>;
  assert.deepEqual(raw.maxDailyCostUsdPerRole, { qa: 2, feature: 1.5 }, "merge, not replace");
  assert.ok(before.includes('"qa": 2') && fs.readFileSync(file, "utf8").includes('"qa": 2'), "qa's entry survives verbatim");

  // A second write to the same dotted key reports the previous value.
  r = setConfigKey(dir, "maxDailyCostUsdPerRole.feature", "3");
  assert.ok(r.ok && r.value === 3 && r.oldValue === 1.5, JSON.stringify(r));

  // quietHoursPerRole.<role> merges too, and an invalid window fails untouched.
  r = setConfigKey(dir, "quietHoursPerRole.clean", "01:00-06:00");
  assert.ok(r.ok && r.value === "01:00-06:00");
  assert.deepEqual(
    (readJson(file) as Record<string, unknown>).quietHoursPerRole,
    { qa: "23:00-07:00", clean: "01:00-06:00" },
  );
  const untouched = fs.readFileSync(file, "utf8");
  r = setConfigKey(dir, "quietHoursPerRole.clean", "25:00-07:00");
  assert.equal(r.ok, false);
  // The error names the key the operator set, not the team-wide `quietHours`.
  if (!r.ok) assert.match(r.error, /quietHoursPerRole\.clean times must be 24-hour/);
  assert.equal(fs.readFileSync(file, "utf8"), untouched, "a rejected dotted value changes nothing");

  // A non-numeric dollar cap fails with checkDailyBudgetUsd's message, before the write —
  // named for the dotted key set, not the team-wide `maxDailyCostUsd`.
  r = setConfigKey(dir, "maxDailyCostUsdPerRole.feature", '"lots"');
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /maxDailyCostUsdPerRole\.feature must be a number of 0 or more/);
  assert.equal(fs.readFileSync(file, "utf8"), untouched);
});

test("maxConcurrentPerProvider.<provider> is refused naming the key", () => {
  const dir = tmpdir();
  saveConfig(dir, defaultConfig());
  const file = path.join(dir, "tumwater.json");
  const untouched = fs.readFileSync(file, "utf8");
  const r = setConfigKey(dir, "maxConcurrentPerProvider.anthropic", "2");
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /maxConcurrentPerProvider\.anthropic/);
  assert.equal(fs.readFileSync(file, "utf8"), untouched, "a refused key changes nothing");
});

test("setConfigKey merges one roles.<id>.<field> entry; bad fields and role ids fail", () => {
  const dir = tmpdir();
  const base = defaultConfig();
  base.roles.qa!.model = "m-qa";
  base.roles.qa!.instructions = "test things";
  saveConfig(dir, base);
  const file = path.join(dir, "tumwater.json");

  // The field write merges: the entry's other fields survive.
  let r = setConfigKey(dir, "roles.qa.model", "m-new");
  assert.ok(r.ok && r.value === "m-new" && r.oldValue === "m-qa", JSON.stringify(r));
  const roles = (readJson(file) as { roles: Record<string, Record<string, unknown>> }).roles;
  assert.equal(roles.qa!.model, "m-new");
  assert.equal(roles.qa!.instructions, "test things", "the entry's other fields preserved");

  // The per-role instances field (parallel work instances 5a/7) writes and loads like any
  // other entry.
  r = setConfigKey(dir, "roles.feature.instances", "3");
  assert.ok(r.ok && r.value === 3, JSON.stringify(r));
  const feat = (readJson(file) as { roles: Record<string, Record<string, unknown>> }).roles.feature!;
  assert.equal(feat.instances, 3);
  assert.equal(loadConfig(dir).roles.feature!.instances, 3, "the written count survives load");

  // A field outside ROLE_ENTRY_KEYS fails with the nearest-key suggestion, file untouched.
  const before = fs.readFileSync(file, "utf8");
  r = setConfigKey(dir, "roles.qa.colour", "x");
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.match(r.error, /unknown role field "colour" for roles\.qa/);
    assert.match(r.error, /did you mean `model`|did you mean `provider`|valid fields:/);
  }

  // A typo'd role id is left for validateConfig's known-roles message.
  r = setConfigKey(dir, "roles.qqq.model", "x");
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /roles\.qqq|unknown role/i);
  assert.equal(fs.readFileSync(file, "utf8"), before, "both failures left the file byte-identical");

  // A type-invalid field value fails with validateConfig's own message.
  r = setConfigKey(dir, "roles.qa.minRunIntervalSeconds", '"fast"');
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /minRunIntervalSeconds must be a number of 0 or more/);
  assert.equal(fs.readFileSync(file, "utf8"), before);
});

// A whole-config write must not re-expand the file's own `roles` section to the catalog:
// `roles` merges per-entry at load, so a partial section is the operator's bytes, not a
// disable verb. Regression: `config set roles '{"feature":{}}'` followed by any other
// `config set` silently rewrote tumwater.json's roles to every built-in (BUGS.md 2026-10-11).
test("a whole-config write preserves the file's own roles section", () => {
  const dir = tmpdir();
  const file = path.join(dir, "tumwater.json");
  // The operator narrowed the section: only feature, with just the one field.
  fs.writeFileSync(file, JSON.stringify({ roles: { feature: { enabled: true }, qa: { enabled: false } } }));

  // An unrelated top-level set leaves the section byte-for-byte as written.
  assert.ok(setConfigKey(dir, "maxConcurrent", "4").ok);
  let raw = readJson(file) as Record<string, unknown>;
  assert.deepEqual(
    raw.roles,
    { feature: { enabled: true }, qa: { enabled: false } },
    "the file's roles section survives an unrelated set",
  );
  assert.equal(raw.maxConcurrent, 4);
  // Omission still does not disable qa: the catalog merges per entry at load (the documented
  // behavior the confirmation and README now name), so the file edit is not a disable verb.
  assert.equal(loadConfig(dir).roles.qa?.enabled, false, "the file's explicit disable applies");
  assert.equal(loadConfig(dir).roles.bugfix?.enabled, true, "a role absent from the file keeps its default");

  // `config set roles` replaces the file's section, and the next unrelated set keeps that
  // replacement instead of re-expanding it.
  assert.ok(setConfigKey(dir, "roles", '{"feature":{"enabled":true}}').ok);
  assert.ok(setConfigKey(dir, "maxConcurrent", "5").ok);
  raw = readJson(file) as Record<string, unknown>;
  assert.deepEqual(raw.roles, { feature: { enabled: true } }, "the replaced section is durable");
  assert.equal(raw.maxConcurrent, 5);

  // An unrelated unset is a whole-config write too.
  assert.ok(unsetConfigKey(dir, "maxConcurrent").ok);
  raw = readJson(file) as Record<string, unknown>;
  assert.deepEqual(raw.roles, { feature: { enabled: true } }, "an unrelated unset leaves roles written");

  // The budget setter behind both dashboards is the same whole-config write.
  assert.ok(setDailyBudgetUsd(dir, 12).ok);
  raw = readJson(file) as Record<string, unknown>;
  assert.deepEqual(raw.roles, { feature: { enabled: true } }, "the budget set leaves roles written");
});

test("a whole-config write does not add a roles section the file never had", () => {
  const dir = tmpdir();
  const file = path.join(dir, "tumwater.json");
  fs.writeFileSync(file, JSON.stringify({ maxConcurrent: 3 }));
  assert.ok(setConfigKey(dir, "maxConcurrent", "4").ok);
  const raw = readJson(file) as Record<string, unknown>;
  assert.ok(!("roles" in raw), "an unrelated set does not write the catalog into the file");
  assert.equal(loadConfig(dir).roles.feature?.enabled, true, "the loaded config still merges the catalog");
});

// The same guarantee must hold for the DOTTED write branches (map, tier, agent, role): they
// build their candidate on the merged config too, so before the fix each re-expanded the
// file's partial roles section to the whole catalog.
test("dotted writes preserve the file's own roles section", () => {
  const dir = tmpdir();
  const file = path.join(dir, "tumwater.json");
  const narrowed = { feature: { enabled: true }, qa: { enabled: false } };
  fs.writeFileSync(file, JSON.stringify({ roles: narrowed }));

  // A dotted per-role map entry, a model tier, and an agent field each leave roles written.
  for (const [key, value] of [
    ["maxDailyCostUsdPerRole.clean", "1.5"],
    ["model.small", "m-small"],
    ["backends.pi.bin", "/bin/pi"],
  ] as const) {
    const r = setConfigKey(dir, key, value);
    assert.ok(r.ok, `${key}: ${JSON.stringify(r)}`);
    assert.deepEqual(
      (readJson(file) as Record<string, unknown>).roles,
      { feature: { enabled: true }, qa: { enabled: false } },
      `${key} leaves the file's roles section as written`,
    );
  }

  // A dotted roles field merges into the FILE's own section: qa gains the field, feature stays,
  // and no built-in role the file never held is added.
  assert.ok(setConfigKey(dir, "roles.qa.model", "m-qa").ok);
  const merged = { feature: { enabled: true }, qa: { enabled: false, model: "m-qa" } };
  assert.deepEqual(
    (readJson(file) as Record<string, unknown>).roles,
    merged,
    "a roles field merges into the file's own entries",
  );

  // A dotted unset preserves the same section.
  assert.ok(unsetConfigKey(dir, "maxDailyCostUsdPerRole.clean").ok);
  assert.deepEqual(
    (readJson(file) as Record<string, unknown>).roles,
    merged,
    "a dotted unset leaves roles written",
  );
});

// setRoleModelFields — the dashboard role drawer's Model overrides editor — rebuilds
// roles.<base> from the FILE's own roles section in one writeConfigMutation, never storing an
// empty string, all-or-nothing through validateConfig (a bad thinking level writes nothing),
// refuses an unknown base even on the no-op path, drops an entry (and the section) when its
// last override is cleared, and no-ops when nothing actually changes (the file bytes stay
// identical).
test("setRoleModelFields sets, clears, and no-ops the model triple against the file's own section", () => {
  const dir = tmpdir();
  const file = path.join(dir, "tumwater.json");
  const narrowed = { feature: { enabled: true }, qa: { enabled: false } };
  fs.writeFileSync(file, JSON.stringify({ roles: narrowed }));

  // A set rebuilds roles.feature from the file's own entry, preserving its other fields and
  // the file's other entries (never re-expanding the section to the catalog).
  let r = setRoleModelFields(dir, "feature", { provider: "huggingface", model: "claude-opus-5", thinking: "high" });
  assert.deepEqual(r, { ok: true });
  let raw = readJson(file) as Record<string, unknown>;
  assert.deepEqual(raw.roles, {
    feature: { enabled: true, provider: "huggingface", model: "claude-opus-5", thinking: "high" },
    qa: { enabled: false },
  });
  assert.equal(loadConfig(dir).roles.feature?.provider, "huggingface");
  assert.equal(loadConfig(dir).roles.feature?.thinking, "high");

  // "" clears each named field; clearing keys the file never had is a no-op that leaves the
  // file bytes identical.
  r = setRoleModelFields(dir, "feature", { provider: "", model: "", thinking: "" });
  assert.deepEqual(r, { ok: true });
  raw = readJson(file) as Record<string, unknown>;
  assert.deepEqual(
    (raw.roles as { feature: Record<string, unknown> }).feature,
    { enabled: true },
    "all three overrides cleared, the entry's other fields kept",
  );
  // Re-clearing (the keys are already gone) is a no-op: the file bytes stay identical.
  const afterClear = fs.readFileSync(file, "utf8");
  r = setRoleModelFields(dir, "feature", { provider: "", model: "", thinking: "" });
  assert.deepEqual(r, { ok: true, unchanged: true });
  assert.equal(fs.readFileSync(file, "utf8"), afterClear, "clearing a never-set field leaves the file byte-identical");

  // undefined leaves that field as the file has it.
  r = setRoleModelFields(dir, "feature", { model: "opus" });
  assert.deepEqual(r, { ok: true });
  raw = readJson(file) as Record<string, unknown>;
  assert.deepEqual((raw.roles as { feature: Record<string, unknown> }).feature, { enabled: true, model: "opus" });
});

test("setRoleModelFields refuses an unknown base on a no-op and drops an entry whose last override is cleared", () => {
  const dir = tmpdir();
  const file = path.join(dir, "tumwater.json");
  // A no-op (clearing fields a role the file never held) on an unknown base must not answer
  // ok: validateConfig is skipped on that path, so the up-front known-role guard refuses the
  // phantom role instead of a false "updated", writing nothing (no file created).
  const fresh = tmpdir();
  let r = setRoleModelFields(fresh, "nope", { provider: "", model: "", thinking: "" });
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /unknown role: nope/);
  if (!r.ok) assert.doesNotMatch(r.error, /did you mean/);
  // A near-miss base names its match — the same hint unknownRoleMessage prints elsewhere.
  r = setRoleModelFields(fresh, "featur", { provider: "", model: "", thinking: "" });
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /unknown role: featur/);
  if (!r.ok) assert.match(r.error, /did you mean `feature`/);
  assert.equal(fs.existsSync(path.join(fresh, "tumwater.json")), false, "a refused no-op never creates the file");

  // Clearing the entry's only overrides removes roles.<base> entirely — no empty object kept.
  fs.writeFileSync(file, JSON.stringify({ roles: { feature: { provider: "huggingface", model: "opus", thinking: "high" } } }));
  r = setRoleModelFields(dir, "feature", { provider: "", model: "", thinking: "" });
  assert.deepEqual(r, { ok: true });
  let raw = readJson(file) as Record<string, unknown>;
  assert.equal("roles" in raw, false, "the section emptied by dropping its last entry is removed, not kept as {}");
  // A role with other fields keeps them when only the triple is cleared.
  fs.writeFileSync(file, JSON.stringify({ roles: { feature: { provider: "huggingface", enabled: true, model: "opus" } } }));
  r = setRoleModelFields(dir, "feature", { provider: "", model: "" });
  assert.deepEqual(r, { ok: true });
  raw = readJson(file) as Record<string, unknown>;
  assert.deepEqual((raw.roles as { feature: Record<string, unknown> }).feature, { enabled: true }, "the other fields survive a triple clear");
});

test("setRoleModelFields is all-or-nothing: a bad thinking level or unknown role writes nothing", () => {
  const dir = tmpdir();
  const file = path.join(dir, "tumwater.json");
  fs.writeFileSync(file, JSON.stringify({ roles: { feature: { enabled: true, provider: "huggingface" } } }));

  // A bad thinking level names roles.feature.thinking and leaves the whole entry untouched
  // (the provider set alongside it is not written either — the candidate failed validation).
  const before = fs.readFileSync(file, "utf8");
  let r = setRoleModelFields(dir, "feature", { provider: "huggingface", thinking: "bogus" });
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /roles\.feature\.thinking/);
  assert.equal(fs.readFileSync(file, "utf8"), before, "a rejected candidate never touches the file");
  const raw = readJson(file) as Record<string, unknown>;
  assert.equal((raw.roles as { feature: Record<string, unknown> }).feature.provider, "huggingface", "the prior provider value is kept");

  // An unknown base id is refused by validateConfig, writing nothing (no file is created).
  const fresh = tmpdir();
  r = setRoleModelFields(fresh, "nope", { provider: "huggingface" });
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /unknown role|nope/i);
  assert.equal(fs.existsSync(path.join(fresh, "tumwater.json")), false, "a refused write never creates the file");
});

test("parseConfigKey rejects dotted shapes outside the per-role maps and roles entries", () => {
  // A bare key stays top-level; the dotted forms parse; anything else is an error naming
  // the supported dotted shapes.
  assert.deepEqual(parseConfigKey("model"), { kind: "top", key: "model" });
  assert.deepEqual(parseConfigKey("maxDailyCostUsdPerRole.feature"), {
    kind: "map",
    map: "maxDailyCostUsdPerRole",
    role: "feature",
  });
  assert.deepEqual(parseConfigKey("quietHoursPerRole.qa"), { kind: "map", map: "quietHoursPerRole", role: "qa" });
  assert.deepEqual(parseConfigKey("roles.qa.model"), { kind: "role", id: "qa", field: "model" });
  for (const key of ["review.enabled.x", "roles.qa", "roles.", "maxDailyCostUsdPerRole.", "roles.qa.model.x"]) {
    const parsed = parseConfigKey(key);
    assert.equal(parsed.kind, "error", key);
    if (parsed.kind === "error") assert.match(parsed.error, /dotted keys/);
  }
  // A typo'd head gets the shared did-you-mean; a valid head with a wrong shape does not
  // (the typo there is the shape, so suggesting the head back would mislead).
  const mapTypo = parseConfigKey("maxDailyCostUsdPerRoll.feature");
  assert.equal(mapTypo.kind, "error");
  if (mapTypo.kind === "error") assert.match(mapTypo.error, /— did you mean `maxDailyCostUsdPerRole`\?/);
  const headTypo = parseConfigKey("modle.small");
  assert.equal(headTypo.kind, "error");
  if (headTypo.kind === "error") assert.match(headTypo.error, /— did you mean `model`\?/);
  const wrongShape = parseConfigKey("roles.qa");
  assert.equal(wrongShape.kind, "error");
  if (wrongShape.kind === "error") assert.doesNotMatch(wrongShape.error, /did you mean/);
});

// Model tiers part 8/8 — `model.<tier>` merges one entry of the tier map, the way
// `roles.<id>.<field>` merges one role entry. A string `model` is shorthand for
// `{ default: <string> }`, so the first dotted set promotes it without losing the string.
test("setConfigKey merges model.<tier> into the model map, promoting a string model", () => {
  const dir = tmpdir();
  const base = defaultConfig();
  base.model = "old-model";
  saveConfig(dir, base);

  let r = setConfigKey(dir, "model.strong", "strong-model");
  assert.ok(r.ok);
  let raw = readJson(path.join(dir, "tumwater.json")) as { model: Record<string, string> };
  assert.deepEqual(raw.model, { default: "old-model", strong: "strong-model" });

  // A second tier merges without re-typing the entries already present.
  r = setConfigKey(dir, "model.small", "small-model");
  assert.ok(r.ok);
  raw = readJson(path.join(dir, "tumwater.json")) as { model: Record<string, string> };
  assert.deepEqual(raw.model, { default: "old-model", strong: "strong-model", small: "small-model" });

  // Re-setting one tier replaces only that entry.
  r = setConfigKey(dir, "model.strong", "strong-2");
  assert.ok(r.ok);
  raw = readJson(path.join(dir, "tumwater.json")) as { model: Record<string, string> };
  assert.deepEqual(raw.model, { default: "old-model", strong: "strong-2", small: "small-model" });
});

test("setConfigKey rejects an unknown tier and a non-string tier model, leaving the file untouched", () => {
  const dir = tmpdir();
  saveConfig(dir, defaultConfig());
  const file = path.join(dir, "tumwater.json");
  const before = fs.readFileSync(file, "utf8");

  const unknown = setConfigKey(dir, "model.turbo", "x");
  assert.equal(unknown.ok, false);
  if (!unknown.ok) assert.match(unknown.error, /unknown model tier "turbo"/);

  const notString = setConfigKey(dir, "model.strong", '""');
  assert.equal(notString.ok, false);
  if (!notString.ok) assert.match(notString.error, /model\.strong must be a model id/);

  assert.equal(fs.readFileSync(file, "utf8"), before, "rejected tier sets change nothing");
});

test("setConfigKey merges backends.<id>.bin/.args, dropping the legacy alias for pi", () => {
  const dir = tmpdir();
  saveConfig(dir, defaultConfig());
  const file = path.join(dir, "tumwater.json");

  // args writes the array and bin the string, each merging one field of one backend and
  // preserving the others — the same one-entry-merge contract as the per-role maps.
  let r = setConfigKey(dir, "backends.claude.args", '["--debug"]');
  assert.ok(r.ok && Array.isArray(r.value) && r.oldValue === undefined, JSON.stringify(r));
  r = setConfigKey(dir, "backends.claude.bin", "/opt/claude");
  assert.ok(r.ok && r.value === "/opt/claude" && r.oldValue === undefined, JSON.stringify(r));
  assert.ok(setConfigKey(dir, "backends.pi.bin", "/opt/pi").ok);
  assert.deepEqual((readJson(file) as { backends: unknown }).backends, {
    claude: { args: ["--debug"], bin: "/opt/claude" },
    pi: { bin: "/opt/pi" },
  });

  // Re-setting one field reports the previous value and leaves the sibling alone.
  r = setConfigKey(dir, "backends.claude.args", '["--debug"]');
  assert.ok(r.ok && r.oldValue !== undefined, JSON.stringify(r));
  assert.deepEqual((readJson(file) as { backends: Record<string, Record<string, unknown>> }).backends.claude, {
    args: ["--debug"],
    bin: "/opt/claude",
  });

  // A type-invalid value fails validation and leaves the file untouched.
  const before = fs.readFileSync(file, "utf8");
  const bad = setConfigKey(dir, "backends.claude.bin", "42");
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.match(bad.error, /backends\.claude\.bin must be a string/);
  assert.equal(fs.readFileSync(file, "utf8"), before, "a rejected agent set changes nothing");

  // Legacy alias: a new-form pi set drops piArgs so the file never holds both spellings.
  const legacy = tmpdir();
  const withLegacy = defaultConfig();
  withLegacy.piArgs = ["--old"];
  saveConfig(legacy, withLegacy);
  const legacyFile = path.join(legacy, "tumwater.json");
  assert.ok(setConfigKey(legacy, "backends.pi.args", '["--new"]').ok);
  const rawLegacy = readJson(legacyFile) as Record<string, unknown>;
  assert.ok(!("piArgs" in rawLegacy), "the legacy piArgs key is gone");
  assert.deepEqual((rawLegacy.backends as Record<string, Record<string, unknown>>).pi, { args: ["--new"] });
  assert.doesNotThrow(() => loadConfig(legacy), "the written file passes the alias rule");
});

// The other direction of the one-spelling rule: setting a LEGACY top-level key drops the
// new-form backends.pi field it would collide with in the file, rather than relying on
// collapseBackendAliases (which drops the legacy side, so the value just set would vanish).
test("setConfigKey's legacy top-level pi keys replace the new-form field they collide with", () => {
  const dir = tmpdir();
  const base = defaultConfig();
  base.backends = { pi: { bin: "/opt/pi", args: ["--new"] } };
  saveConfig(dir, base);
  const file = path.join(dir, "tumwater.json");

  // piArgs set drops backends.pi.args but keeps the entry's surviving bin field.
  let r = setConfigKey(dir, "piArgs", '["--legacy"]');
  assert.ok(r.ok && Array.isArray(r.value), JSON.stringify(r));
  assert.deepEqual(r.oldValue, [], "the merged default piArgs is the reported previous value");
  let raw = readJson(file) as Record<string, unknown>;
  assert.deepEqual(raw.piArgs, ["--legacy"]);
  assert.deepEqual((raw.backends as Record<string, Record<string, unknown>>).pi, { bin: "/opt/pi" });
  assert.doesNotThrow(() => loadConfig(dir), "piArgs beside backends.pi.bin passes the alias rule");

  // agentBin set drops the entry's last remaining field, so the emptied pi entry is removed.
  r = setConfigKey(dir, "agentBin", "/legacy/pi");
  assert.ok(r.ok && r.oldValue === undefined, JSON.stringify(r));
  raw = readJson(file) as Record<string, unknown>;
  assert.equal(raw.agentBin, "/legacy/pi");
  assert.ok(!("pi" in ((raw.backends as Record<string, unknown>) ?? {})), "the emptied backends.pi entry is gone");
  assert.doesNotThrow(() => loadConfig(dir), "the legacy-only spelling reloads");
});

test("whole-config writes keep one pi spelling: backends.pi.args survives an unrelated set", () => {
  const dir = tmpdir();
  const withNew = defaultConfig();
  withNew.backends = { pi: { args: ["--new"] } };
  // saveConfig itself collapses the default piArgs the merged config always carries.
  saveConfig(dir, withNew);
  const file = path.join(dir, "tumwater.json");
  assert.ok(!("piArgs" in (readJson(file) as Record<string, unknown>)), "saveConfig drops the default piArgs");
  assert.doesNotThrow(() => loadConfig(dir), "the saved file reloads");

  // Any later whole-config write (an unrelated top-level key) re-derives the merged config
  // and must not reintroduce the default piArgs beside backends.pi.args.
  assert.ok(setConfigKey(dir, "maxConcurrent", "4").ok);
  const raw = readJson(file) as Record<string, unknown>;
  assert.ok(!("piArgs" in raw), "the unrelated set did not reintroduce piArgs");
  assert.deepEqual((raw.backends as Record<string, Record<string, unknown>>).pi, { args: ["--new"] });
  assert.doesNotThrow(() => loadConfig(dir), "the config still reloads");
});

test("setConfigKey whole-section backends drops the legacy aliases (the GUI Save path)", () => {
  const dir = tmpdir();
  const legacy = defaultConfig();
  legacy.piArgs = ["--old"];
  saveConfig(dir, legacy);
  const file = path.join(dir, "tumwater.json");
  const r = setConfigKey(dir, "backends", '{"pi":{"bin":"/opt/pi","args":["--new"]}}');
  assert.ok(r.ok, JSON.stringify(r));
  const raw = readJson(file) as Record<string, unknown>;
  assert.ok(!("piArgs" in raw), "the legacy piArgs alias is gone");
  assert.ok(!("agentBin" in raw), "no agentBin alias was written");
  assert.deepEqual((raw.backends as Record<string, Record<string, unknown>>).pi, { bin: "/opt/pi", args: ["--new"] });
  assert.doesNotThrow(() => loadConfig(dir), "the written file passes the alias rule");
});

// The new-form writers emit `model` and `fallback`; the legacy keys stay accepted to FIX an
// existing value but are never introduced into a config that lacks them.
test("setConfigKey never adds legacy provider or fallbackModel to a config that lacks them", () => {
  const dir = tmpdir();
  saveConfig(dir, defaultConfig());
  const file = path.join(dir, "tumwater.json");
  const before = fs.readFileSync(file, "utf8");

  for (const key of ["provider", "fallbackModel"]) {
    const r = setConfigKey(dir, key, "x");
    assert.equal(r.ok, false, key);
    if (!r.ok) assert.match(r.error, /writer never adds legacy/);
  }
  assert.equal(fs.readFileSync(file, "utf8"), before, "a refused legacy add changes nothing");
});

// A broken on-disk config takes the legacy-key closure's load catch: it cannot decide the key
// is "absent", so the refusal comes from writeConfigMutation's own load error rather than the
// misleading "writer never adds legacy" message.
test("setConfigKey reports the load error, not a legacy-add refusal, on a broken config", () => {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, "tumwater.json"), "{ still editing");
  for (const key of ["provider", "fallbackModel"]) {
    const r = setConfigKey(dir, key, "x");
    assert.equal(r.ok, false, key);
    if (!r.ok) {
      assert.match(r.error, /not valid JSON/, key);
      assert.doesNotMatch(r.error, /writer never adds legacy/, key);
    }
  }
});

test("setConfigKey updates legacy provider on a config that already has it", () => {
  const dir = tmpdir();
  const base = defaultConfig();
  base.provider = "old-provider";
  saveConfig(dir, base);

  const r = setConfigKey(dir, "provider", "new-provider");
  assert.ok(r.ok);
  const raw = readJson(path.join(dir, "tumwater.json")) as { provider: string };
  assert.equal(raw.provider, "new-provider");
});

// parseConfigKey's new `model.<tier>` shape (the get/set key), separate from the write path.
test("parseConfigKey names model.<tier> and rejects a bogus tier", () => {
  assert.deepEqual(parseConfigKey("model.strong"), { kind: "tier", map: "model", tier: "strong" });
  assert.deepEqual(parseConfigKey("model.default"), { kind: "tier", map: "model", tier: "default" });
  const bad = parseConfigKey("model.turbo");
  assert.equal(bad.kind, "error");
  if (bad.kind === "error") {
    assert.match(bad.error, /unknown model tier "turbo"/);
    assert.doesNotMatch(bad.error, /did you mean/); // no near miss in the tier list
  }
  // A near miss gets the shared did-you-mean hint every sibling unknown-X site appends.
  const typo = parseConfigKey("model.stong");
  assert.equal(typo.kind, "error");
  if (typo.kind === "error") assert.match(typo.error, /did you mean `strong`/);
  // backends.<id>.<field> names one backend field; a typo'd field names the valid ones.
  assert.deepEqual(parseConfigKey("backends.claude.bin"), { kind: "agent", id: "claude", field: "bin" });
  assert.deepEqual(parseConfigKey("backends.pi.args"), { kind: "agent", id: "pi", field: "args" });
  // codex's configDir is CLI-addressable, like claude's (part 4/9): a
  // `config set backends.codex.configDir` must be writable, not refused as an unknown field.
  assert.deepEqual(parseConfigKey("backends.codex.configDir"), { kind: "agent", id: "codex", field: "configDir" });
  assert.deepEqual(parseConfigKey("backends.codex.args"), { kind: "agent", id: "codex", field: "args" });
  const badField = parseConfigKey("backends.claude.binary");
  assert.equal(badField.kind, "error");
  if (badField.kind === "error")
    assert.match(badField.error, /unknown backend field "binary" for backends\.claude \(valid fields: bin, args, configDir\)/);
});

// segmentAt's one observable site: a present-but-empty segment reads as "" (not a missing one),
// so `backends.<id>.` is refused as a backend field naming the valid ones, never falling
// through to the generic dotted-shape rejection a missing segment would draw.
test("parseConfigKey refuses a present-but-empty backends field by naming the valid ones", () => {
  const pi = parseConfigKey("backends.pi.");
  assert.equal(pi.kind, "error");
  if (pi.kind === "error")
    assert.equal(pi.error, 'unknown backend field "" for backends.pi (valid fields: bin, args)');
  const claude = parseConfigKey("backends.claude.");
  assert.equal(claude.kind, "error");
  if (claude.kind === "error")
    assert.equal(claude.error, 'unknown backend field "" for backends.claude (valid fields: bin, args, configDir)');
});

// The cross-process read-modify-write race (BUGS.md 2026-10-07): `tumwater config set` (CLI),
// a standalone dashboard server, and the running team are separate processes. Without a lock,
// two writers each load the same snapshot and the later whole-file write drops the earlier one.
// The child holds the config lock while it snapshots, waits to see whether the parent's write
// lands (an unlocked writer's does; a locked one's waits), then writes its own key from the
// snapshot. The fix serializes the parent's read→write, so both keys survive.
test("a concurrent config write cannot drop another process's update", async () => {
  const dir = tmpdir();
  saveConfig(dir, defaultConfig());
  const stateDir = path.join(dir, ".tumwater", "state");
  const lock = path.join(stateDir, "config.lock");
  const ready = path.join(dir, "child-ready");
  const configFile = path.join(dir, "tumwater.json");
  const holder = spawnLockHolder({
    lock,
    ready,
    withLock: "withSyncLock",
    outside: `fs.mkdirSync(${JSON.stringify(stateDir)}, { recursive: true });`,
    before: `const snapshot = JSON.parse(fs.readFileSync(${JSON.stringify(configFile)}, "utf8"));`,
    until: `JSON.parse(fs.readFileSync(${JSON.stringify(configFile)}, "utf8")).maxDailyCostUsd === 42`,
    after: `snapshot.quietHours = "22:00-06:00";
       fs.writeFileSync(${JSON.stringify(configFile)}, JSON.stringify(snapshot, null, 2) + "\\n");`,
    missingMessage: "the holder child never took the config lock",
  });
  try {
    await holder.ready;
    const result = setConfigKey(dir, "maxDailyCostUsd", "42");
    assert.ok(result.ok, result.ok ? "" : result.error);
    await holder.exited;
    const cfg = readJson(configFile) as { maxDailyCostUsd?: number; quietHours?: string };
    assert.equal(cfg.maxDailyCostUsd, 42, "the parent's update survives");
    assert.equal(cfg.quietHours, "22:00-06:00", "the child's update survives");
  } finally {
    await stopChild(holder);
  }
});

test("setConfigKey writes maintenancePerWorkMerge and rejects a negative value untouched", () => {
  const dir = tmpdir();
  saveConfig(dir, defaultConfig());
  assert.deepEqual(setConfigKey(dir, "maintenancePerWorkMerge", "3"), {
    ok: true,
    value: 3,
    oldValue: 2,
  });
  assert.equal(loadConfig(dir).maintenancePerWorkMerge, 3);
  const rejected = setConfigKey(dir, "maintenancePerWorkMerge", "-1");
  assert.equal(rejected.ok, false);
  if (!rejected.ok) assert.match(rejected.error, /maintenancePerWorkMerge must be a number of 0 or more/);
  assert.equal(loadConfig(dir).maintenancePerWorkMerge, 3, "the failed write left the file untouched");
});


test("setConfigKey model.<tier> over an object entry replaces it and names the dropped backend", () => {
  const dir = tmpdir();
  const base = defaultConfig();
  (base as { model?: unknown }).model = {
    default: "qwenrunner/qwen3.8-27b",
    strong: { backend: "claude", model: "claude-opus-5-5" },
  };
  saveConfig(dir, base);
  const r = setConfigKey(dir, "model.strong", "qwenrunner/qwen3.8-27b");
  assert.ok(r.ok);
  assert.match(r.note ?? "", /model\.strong was an object entry.*dropping backend "claude"/);
  const raw = readJson(path.join(dir, "tumwater.json")) as { model: Record<string, unknown> };
  assert.equal(raw.model.strong, "qwenrunner/qwen3.8-27b");
});

test("a whole-config write round-trips a fallback step with backend and a spend cap", () => {
  const dir = tmpdir();
  const config = defaultConfig();
  config.fallback = [{ backend: "pi", model: "qwenrunner/qwen3.8-27b", maxDailyCostUsd: 2 }];
  saveConfig(dir, config);
  assert.deepEqual(loadConfig(dir).fallback, config.fallback);
});

test("section keys set, unset and parse one field of a fixed-shape section", () => {
  const dir = tmpdir();
  saveConfig(dir, defaultConfig());
  const file = path.join(dir, "tumwater.json");
  const rawFile = () => readJson(file) as Record<string, Record<string, unknown>>;

  assert.ok(setConfigKey(dir, "idleBackoff.factor", "3").ok);
  assert.equal(rawFile().idleBackoff?.factor, 3);
  assert.equal(rawFile().idleBackoff?.initialSeconds, 120, "the other fields keep their values");

  const before = fs.readFileSync(file, "utf8");
  const bad = setConfigKey(dir, "idleBackoff.factor", "abc");
  assert.ok(!bad.ok && bad.error.includes("idleBackoff.factor"), bad.ok ? "" : bad.error);
  assert.equal(fs.readFileSync(file, "utf8"), before, "a rejected value leaves the file byte-identical");

  const seeded = defaultConfig();
  (seeded as unknown as Record<string, unknown>).review = { enabled: true };
  saveConfig(dir, seeded);
  assert.ok(setConfigKey(dir, "review.model", "x").ok);
  assert.deepEqual(
    { e: rawFile().review?.enabled, m: rawFile().review?.model },
    { e: true, m: "x" },
  );

  const b = defaultConfig();
  (b as unknown as Record<string, unknown>).bootstrap = { untilPlansDone: 5 };
  saveConfig(dir, b);
  assert.ok(setConfigKey(dir, "bootstrap.untilPlansDone", "3").ok);
  assert.deepEqual(rawFile().bootstrap, { untilPlansDone: 3 });
  assert.deepEqual(unsetConfigKey(dir, "bootstrap.untilPlansDone"), { ok: true, oldValue: 3 });
  assert.ok(!("bootstrap" in rawFile()), "the emptied section leaves the file");

  const typo = parseConfigKey("review.modle");
  assert.ok(typo.kind === "error" && typo.error.startsWith('unknown review field "modle"') && typo.error.endsWith("did you mean `model`?"), JSON.stringify(typo));
  const head = parseConfigKey("bootstarp.untilPlansDone");
  assert.ok(head.kind === "error" && head.error.endsWith("did you mean `bootstrap`?"), JSON.stringify(head));
});

// The GitHub mirror's section is a fixed-shape section like review and bootstrap, so a dotted
// key names one of its fields. The status banner and the `github issues` doctor row both tell
// the operator to `set githubIssues.enabled to false`; that sentence's own command had to work
// (BUGS.md 2026-11-22), and the sentence is a third surface over the same key list.
test("githubIssues keys set, unset, parse and complete one field of the mirror section", () => {
  const dir = tmpdir();
  saveConfig(dir, defaultConfig());
  const file = path.join(dir, "tumwater.json");
  const rawFile = () => readJson(file) as Record<string, Record<string, unknown>>;

  // A sub-key write merges one field into the section: the sibling the section row documents
  // survives, and the value lands with its type (the string "false" is not the boolean).
  let r = setConfigKey(dir, "githubIssues.enabled", "false");
  assert.ok(r.ok && r.value === false, JSON.stringify(r));
  assert.equal(rawFile().githubIssues?.enabled, false);
  assert.equal(rawFile().githubIssues?.close, true, "the section's other fields keep their values");
  assert.equal(loadConfig(dir).githubIssues!.enabled, false, "the written flag survives load");

  // The other sub-keys the docs/config.md row documents write the same way, each validated:
  // a too-short scan interval and a bad authors value fail with validateConfig's own message,
  // byte-identical.
  r = setConfigKey(dir, "githubIssues.scanIntervalMinutes", "30");
  assert.ok(r.ok && r.value === 30, JSON.stringify(r));
  const untouched = fs.readFileSync(file, "utf8");
  r = setConfigKey(dir, "githubIssues.scanIntervalMinutes", "5");
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /githubIssues\.scanIntervalMinutes must be a whole number of minutes, at least 15 \(got 5\)/);
  r = setConfigKey(dir, "githubIssues.authors", "everyone");
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /githubIssues\.authors must be "collaborators" or "anyone" \(got "everyone"\)/);
  assert.equal(fs.readFileSync(file, "utf8"), untouched, "a rejected mirror value changes nothing");

  // Unset is the inverse: one field leaves the file, the section keeps the rest.
  const ur = unsetConfigKey(dir, "githubIssues.enabled");
  assert.ok(ur.ok && ur.oldValue === false, JSON.stringify(ur));
  assert.ok(!("enabled" in (rawFile().githubIssues ?? {})), "only the named field is removed");
  assert.equal(rawFile().githubIssues?.scanIntervalMinutes, 30, "the other fields survive");
  assert.equal(loadConfig(dir).githubIssues!.enabled, true, "the default applies again");

  // parseConfigKey takes the head now, so a typo'd field names the valid ones and a typo'd
  // head suggests the real head instead of the generic dotted-shape lecture. (The positive
  // parse is read off JSON so the assertion holds its shape across the section-name union.)
  const parsed = parseConfigKey("githubIssues.enabled") as { kind: string; section?: string; field?: string };
  assert.deepEqual([parsed.kind, parsed.section, parsed.field], ["section", "githubIssues", "enabled"], JSON.stringify(parsed));
  const typo = parseConfigKey("githubIssues.enabledd");
  assert.ok(typo.kind === "error" && typo.error.startsWith('unknown githubIssues field "enabledd"') && typo.error.includes("valid fields: enabled, close, scanIntervalMinutes, authors, mirrorLabel") && typo.error.endsWith("did you mean `enabled`?"), JSON.stringify(typo));
  const head = parseConfigKey("githubIssue.enabled");
  assert.ok(head.kind === "error" && head.error.endsWith("did you mean `githubIssues`?"), JSON.stringify(head));

  // Completion is derived from the same list, so the sentence's command is also TAB-able and
  // its `.enabled` completes the boolean vocabulary.
  const keys = completionConfigKeys(dir);
  for (const k of ["githubIssues.enabled", "githubIssues.close", "githubIssues.scanIntervalMinutes", "githubIssues.authors", "githubIssues.mirrorLabel"])
    assert.ok(keys.includes(k), k);
  assert.deepEqual(configValueWords("githubIssues.enabled"), ["true", "false"]);
});

// The cross-surface half of the same fact: the mirror's remedy sentence is advice about a
// config key, so every dotted key it names must be one parseConfigKey accepts. A sentence
// naming a key the parser refuses tells the operator to do a thing the CLI refuses to do.
test("the gh-unreadable sentence names a config key the key parser accepts", () => {
  const sentence = ghUnreadableSentence("missing", "acme/widgets");
  assert.ok(sentence.includes("githubIssues.enabled"), sentence);
  // URLs are not config keys, so the doc link is out of the scan before the dotted shapes are.
  for (const match of sentence.replace(/https?:\/\/\S+/g, "").matchAll(/\b([A-Za-z][A-Za-z0-9]*(?:\.[A-Za-z][A-Za-z0-9]*)+)\b/g))
    assert.notEqual(parseConfigKey(match[1]!).kind, "error", `the sentence names ${match[1]}, which parseConfigKey refuses`);
});

// Fast merge "Defaults" (parts 6/14, 14/14): the mergeCommand default — fall back to the gate
// command — is a reading-time fallback in mergeCommandOf, never a key in the file, so an
// absent mergeCommand stays absent because it is not a default at all. An unrelated-key write
// must therefore leave an absent check.mergeCommand out.
test("an unrelated-key write leaves an absent check.mergeCommand absent", () => {
  const dir = tmpdir();
  saveConfig(dir, {
    ...defaultConfig(),
    check: { command: "npm test", gateCommand: "npm run test:gate" },
  });
  const file = path.join(dir, "tumwater.json");
  assert.ok(setConfigKey(dir, "minRunIntervalSeconds", "45").ok);
  const raw = readJson(file) as Record<string, { mergeCommand?: unknown }>;
  assert.ok(!("mergeCommand" in (raw.check ?? {})), "mergeCommand stays absent from the file");
});

// replaceConfigText — the whole-file writer behind `config edit`: parse, validate, and
// atomically replace the whole tumwater.json, so a multi-key change goes through the same lock
// and validation as the per-key verbs instead of a hand edit. It writes exactly the object
// supplied, so a partial `roles` section is preserved verbatim (INV-B3) rather than
// re-expanded, and a write is byte-exact (two-space JSON + trailing newline) or a no-op.
const canonical = (value: unknown) => JSON.stringify(value, null, 2) + "\n";

test("replaceConfigText writes canonical two-space JSON with a trailing newline and reports changed", () => {
  const dir = tmpdir();
  saveConfig(dir, defaultConfig());
  const file = path.join(dir, "tumwater.json");
  const replacement = { maxConcurrent: 7, model: "gpt-5" };
  const r = replaceConfigText(dir, canonical(replacement));
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal((r as { changed: boolean }).changed, true);
  assert.equal(fs.readFileSync(file, "utf8"), canonical(replacement), "the file is the serialized replacement");
  const back = readJson(file) as Record<string, unknown>;
  assert.equal(back.maxConcurrent, 7);
  assert.equal(back.model, "gpt-5");
});

test("re-supplying replaceConfigText the same content (whitespace-only apart) reports unchanged and leaves the bytes identical", () => {
  const dir = tmpdir();
  const file = path.join(dir, "tumwater.json");
  // Seed the file as the canonical (two-space) serialization of a small object — known bytes.
  fs.writeFileSync(file, JSON.stringify({ maxConcurrent: 3 }, null, 2) + "\n");
  const before = fs.readFileSync(file, "utf8");
  // Re-serialize the SAME object with different whitespace (a hand-edited file) — it is
  // byte-different from `before` but canonical-equal, so the accepted serialization matches.
  const resupplied = JSON.stringify({ maxConcurrent: 3 }, null, 4) + "\n";
  const r = replaceConfigText(dir, resupplied);
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal((r as { changed: boolean }).changed, false, "a whitespace-only difference folds away");
  assert.equal(fs.readFileSync(file, "utf8"), before, "the file stays byte-identical");
});

test("replaceConfigText names the JSONC spelling in a rejected whole-file write", () => {
  // `tumwater config edit` hands this text to the same parser loadConfig uses, so a rejected
  // candidate has to point at the spelling as precisely as a load failure does — the operator is
  // holding the text that contains it.
  const dir = tmpdir();
  saveConfig(dir, { ...defaultConfig(), maxConcurrent: 3 });
  const file = path.join(dir, "tumwater.json");
  const before = fs.readFileSync(file, "utf8");
  const comment = replaceConfigText(dir, '{\n  // raise concurrency\n  "maxConcurrent": 5\n}');
  assert.equal(comment.ok, false);
  if (!comment.ok) assert.match(comment.error, /strict JSON allows no comments: one starts at line 2 column 3/);
  const comma = replaceConfigText(dir, '{\n  "maxConcurrent": 5,\n}');
  assert.equal(comma.ok, false);
  if (!comma.ok) assert.match(comma.error, /strict JSON allows no trailing comma before the closing \} at line 3 column 1/);
  assert.equal(fs.readFileSync(file, "utf8"), before, "the file stays byte-identical after each");
});

test("replaceConfigText refuses malformed JSON, a non-object, and an invalid value, each leaving the bytes identical", () => {
  const dir = tmpdir();
  saveConfig(dir, { ...defaultConfig(), maxConcurrent: 3 });
  const file = path.join(dir, "tumwater.json");
  const before = fs.readFileSync(file, "utf8");
  const cases: Array<[string, RegExp]> = [
    ["{ not json", /is not valid JSON/],
    ["42", /must hold a JSON object \(got number\)/],
    ["[1, 2]", /must hold a JSON object \(got an array\)/],
    ["null", /must hold a JSON object \(got null\)/],
    [canonical({ maxConcurrent: 0 }), /maxConcurrent/],
  ];
  for (const [text, pattern] of cases) {
    const r = replaceConfigText(dir, text);
    assert.equal(r.ok, false, `expected a failure for ${text}`);
    if (!r.ok) assert.match(r.error, pattern, `the error for ${text} names the problem`);
    assert.equal(fs.readFileSync(file, "utf8"), before, `the file stays byte-identical after ${text}`);
  }
});

test("a whole-config replaceConfigText keeps the file's own roles section verbatim", () => {
  const dir = tmpdir();
  saveConfig(dir, { ...defaultConfig(), maxConcurrent: 3, roles: { qa: { enabled: false, minRunIntervalSeconds: 3600 } } });
  const file = path.join(dir, "tumwater.json");
  // A multi-key replacement that keeps the file's partial roles section (a custom id the file
  // holds) and adds a new key: the writer writes exactly the object supplied, so the partial
  // roles section is preserved verbatim (INV-B3) instead of re-expanded from the catalog.
  const replacement = {
    maxConcurrent: 5,
    roles: { qa: { enabled: false, minRunIntervalSeconds: 3600 }, selfcheck: { enabled: true } },
  };
  const r = replaceConfigText(dir, canonical(replacement));
  assert.ok(r.ok, JSON.stringify(r));
  const back = readJson(file) as { roles?: Record<string, Record<string, unknown>> };
  assert.deepEqual(back.roles, replacement.roles, "the file's roles section round-trips verbatim");
});

test("setConfigKey refuses an exponent spelling of a plain-number key, leaving the file untouched", () => {
  const dir = tmpdir();
  saveConfig(dir, defaultConfig());
  const file = path.join(dir, "tumwater.json");
  const before = fs.readFileSync(file, "utf8");
  // The plain-number keys validate as NON_NEGATIVE / POSITIVE / NON_NEGATIVE_OR_DISABLED /
  // AT_LEAST_ONE, so "4e1" → 40 would sail past their >= 0 check; the same is true for the
  // integer-bound dotted-section fields. Each refusal names the key the operator typed.
  for (const [key, val, clause] of [
    ["logMaxBytes", "1e2", "plain number"],
    ["sessionRetentionDays", "4e1", "plain number"],
    ["maintenancePerWorkMerge", "1e1", "plain number"],
    ["diskHoldGB", "1e1", "plain number"],
    ["diskReclaimGB", "1e1", "plain number"],
    ["worktreeIdleReclaimHours", "1e1", "plain number"],
    ["thrashTurns", "1e1", "plain number"],
    ["thrashMinutes", "1e1", "plain number"],
    ["idleBackoff.factor", "1e1", "plain number"],
    ["check.fullIntervalMinutes", "1e1", "plain integer"],
  ] as const) {
    const r = setConfigKey(dir, key, val);
    assert.equal(r.ok, false, `${key}: an exponent spelling is refused`);
    if (!r.ok) assert.match(r.error, new RegExp(`${key} must be a ${clause}`), `${key}: the message names the key`);
  }
  assert.equal(fs.readFileSync(file, "utf8"), before, "the file stays byte-identical after every refused exponent spelling");
  // A plain decimal still writes — the refusal is the exponent shape, not the key.
  const ok = setConfigKey(dir, "logMaxBytes", "100");
  assert.ok(ok.ok, ok.ok ? "" : ok.error);
  assert.equal(loadConfig(dir).logMaxBytes, 100);
});
