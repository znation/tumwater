import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { cmdConfig, CONFIG_USAGE } from "../src/cli/cli-config-commands.js";
import { attemptAsync } from "./helpers/exit-capture.js";
import { readJson } from "./helpers/json-read.js";
import { makeRepo, tmpdir, writeConfig } from "./fixtures/repo-fixtures.js";
import { helpTopic } from "../src/cli/cli-help.js";
import { oneLine } from "./helpers/oracles.js";
import { assertFieldListDrift } from "./helpers/field-list-drift.js";

// cmdConfig is the `tumwater config` command's CLI shell around loadConfigSafe and
// setConfigKey. cli.test.ts drives it end-to-end through the CLI child; these tests pin the
// shell's own branches in-process — the ones the child-level runs only skim (the defensive
// usage tail cli.ts's arity gate normally intercepts, the fail paths of get/set, and the
// malformed-config surface both verbs share). cmdConfig spawns nothing, so the in-process
// exit/stream capture is safe for it (exit-capture.ts's scope note).

test("bare config prints the whole resolved config as pretty JSON", async () => {
  const root = makeRepo();
  writeConfig(root, { model: "m1" });
  const out = await attemptAsync(() => cmdConfig(root, []));
  assert.ok(!out.exited, "a valid config never fails the dump");
  const parsed = JSON.parse(out.stdout) as { model?: string };
  assert.equal(parsed.model, "m1", "the dump is the resolved merged config");
  assert.match(out.stdout, /\n  "/, "sayJson's two-space pretty print, for humans");
});

test("get prints one key's resolved value as JSON", async () => {
  const root = makeRepo();
  writeConfig(root, { model: "m1", maxDailyCostUsd: 5 });
  const s = await attemptAsync(() => cmdConfig(root, ["get", "model"]));
  assert.ok(!s.exited);
  assert.equal(s.stdout, '"m1"\n', "a string value prints as its JSON form");
  const n = await attemptAsync(() => cmdConfig(root, ["get", "maxDailyCostUsd"]));
  assert.ok(!n.exited);
  assert.equal(n.stdout, "5\n", "a number value prints as its JSON form");
});

test("get of an absent optional key prints JSON null, not the word undefined", async () => {
  const root = makeRepo();
  const out = await attemptAsync(() => cmdConfig(root, ["get", "fallbackModel"]));
  assert.ok(!out.exited);
  assert.equal(out.stdout, "null\n", "JSON.stringify(undefined) would be unparseable for scripts");
});

test("get of an unknown key fails with the valid-keys message and the suggestion", async () => {
  const root = makeRepo();
  const out = await attemptAsync(() => cmdConfig(root, ["get", "modle"]));
  assert.ok(out.exited && out.code === 1);
  assert.match(out.stderr, /unknown config key "modle"/);
  assert.match(out.stderr, /did you mean `model`/);
  assert.match(out.stderr, /valid top-level keys:/);
  assert.equal(out.stdout, "", "a failed get prints no JSON");
});

test("set of a flag-looking value fails without writing", async () => {
  const root = makeRepo();
  writeConfig(root, { model: "m1" });
  // `config set model --json` — a dropped `--` in front of what was meant to be a command
  // or a flag — must not silently write the literal string "--json" as the model.
  const before = fs.readFileSync(path.join(root, "tumwater.json"), "utf8");
  const out = await attemptAsync(() => cmdConfig(root, ["set", "model", "--json"]));
  assert.ok(out.exited && out.code === 1);
  assert.match(out.stderr, /flag-looking value "--json"/);
  assert.equal(out.stdout, "", "a failed set prints no confirmation");
  assert.equal(
    fs.readFileSync(path.join(root, "tumwater.json"), "utf8"),
    before,
    "the file stays byte-identical",
  );
});

test("set writes one top-level key and confirms with the parsed value", async () => {
  const root = makeRepo();
  writeConfig(root, { model: "m1" });
  const out = await attemptAsync(() => cmdConfig(root, ["set", "model", "gpt-5"]));
  assert.ok(!out.exited);
  assert.equal(out.stdout, 'set model to "gpt-5"\n', "the confirmation names key and new value");
  const onDisk = readJson(path.join(root, "tumwater.json")) as { model?: string };
  assert.equal(onDisk.model, "gpt-5", "the write reached tumwater.json");
});

test("set of a JSON-literal value stores the parsed type", async () => {
  const root = makeRepo();
  writeConfig(root, {});
  const out = await attemptAsync(() => cmdConfig(root, ["set", "maxDailyCostUsd", "20"]));
  assert.ok(!out.exited);
  assert.equal(out.stdout, "set maxDailyCostUsd to 20\n", "JSON-parseable text keeps its type");
});

test("set of an exponent spelling of a plain-integer key fails without writing", async () => {
  const root = makeRepo();
  writeConfig(root, {});
  // "4e1" is itself the JSON number 40 — the silent misread the shape screen refuses — so
  // `config set maxConcurrent 4e1` must not write 40; the plain-integer team keys share the
  // guard (maxConcurrent, worktreeSlots, maxConcurrentChecks, plus the team-scope
  // roles.<id>.instances and the bootstrap.untilPlansDone section field) so a fingerprint
  // non-numeric key (maxDailyCostUsd) is untouched.
  const before = fs.readFileSync(path.join(root, "tumwater.json"), "utf8");
  for (const [key, val] of [
    ["maxConcurrent", "4e1"],
    ["worktreeSlots", "3e1"],
    ["maxConcurrentChecks", "1e2"],
    ["roles.feature.instances", "2e1"],
    ["bootstrap.untilPlansDone", "4e1"],
    ["githubIssues.scanIntervalMinutes", "6e1"],
  ] as const) {
    const out = await attemptAsync(() => cmdConfig(root, ["set", key, val]));
    assert.ok(out.exited && out.code === 1, `${key}: an exponent spelling is refused`);
    assert.match(out.stderr, new RegExp(`${key} must be a plain integer`), `${key}: the message names the key`);
  }
  assert.equal(
    fs.readFileSync(path.join(root, "tumwater.json"), "utf8"),
    before,
    "the file stays byte-identical after every refused exponent spelling",
  );
});

test("set of an exponent spelling of a plain-second-count key fails without writing", async () => {
  const root = makeRepo();
  writeConfig(root, {});
  // "1e2" is itself the JSON number 100 — the same silent misread the shape screen refuses
  // for the plain-integer keys — so `config set minRunIntervalSeconds 1e2` must not write
  // 100; the duration-typed team keys share the guard (the top-level second-count knobs,
  // the review/check timeoutSeconds and idleBackoff second fields as section fields, and
  // the per-role roles.<id>.minRunIntervalSeconds). idleBackoff.factor is a multiplier, not
  // a second count, so a plain-decimal write of it is untouched.
  const before = fs.readFileSync(path.join(root, "tumwater.json"), "utf8");
  for (const [key, val] of [
    ["minRunIntervalSeconds", "1e2"],
    ["runTimeoutSeconds", "1e2"],
    ["quietTimeoutSeconds", "1e2"],
    ["toolCallStallSeconds", "1e2"],
    ["roles.feature.minRunIntervalSeconds", "1e2"],
    ["review.timeoutSeconds", "1e2"],
    ["check.timeoutSeconds", "1e2"],
    ["idleBackoff.initialSeconds", "1e2"],
    ["idleBackoff.maxSeconds", "1e2"],
  ] as const) {
    const out = await attemptAsync(() => cmdConfig(root, ["set", key, val]));
    assert.ok(out.exited && out.code === 1, `${key}: an exponent spelling is refused`);
    assert.match(
      out.stderr,
      new RegExp(`${key} must be a plain second count`),
      `${key}: the message names the key and the plain-second-count rule`,
    );
  }
  assert.equal(
    fs.readFileSync(path.join(root, "tumwater.json"), "utf8"),
    before,
    "the file stays byte-identical after every refused exponent spelling",
  );
  // A plain decimal still writes — the refusal is the exponent shape, not the key.
  const ok = await attemptAsync(() => cmdConfig(root, ["set", "minRunIntervalSeconds", "300"]));
  assert.ok(!ok.exited, "a plain second count still writes");
  const written = JSON.parse(fs.readFileSync(path.join(root, "tumwater.json"), "utf8"));
  assert.equal(written.minRunIntervalSeconds, 300, "the plain-decimal write lands as the number 300");
});

test("set of an exponent spelling of a dollar key fails without writing", async () => {
  const root = makeRepo();
  writeConfig(root, {});
  // "1e2" is itself the JSON number 100 — a cap no one means when typing a USD amount — so
  // `config set maxDailyCostUsd 1e2` must not write 100 past checkDailyBudgetUsd's
  // non-negative check; the dollar-typed keys share the guard (the team-wide cap and the
  // per-role maxDailyCostUsdPerRole.<id> map entries). The
  // CLI's `role --cap`, and the GUI cap drawer already refuse the shape; `config set` and
  // the GUI /api/config-set (which rides setConfigKey) now do too.
  const before = fs.readFileSync(path.join(root, "tumwater.json"), "utf8");
  for (const [key, val] of [
    ["maxDailyCostUsd", "1e2"],
    ["maxDailyCostUsdPerRole.feature", "1e2"],
  ] as const) {
    const out = await attemptAsync(() => cmdConfig(root, ["set", key, val]));
    assert.ok(out.exited && out.code === 1, `${key}: an exponent spelling is refused`);
    assert.match(
      out.stderr,
      new RegExp(`${key} must be a plain dollar amount`),
      `${key}: the message names the key and the plain-dollar rule`,
    );
  }
  assert.equal(
    fs.readFileSync(path.join(root, "tumwater.json"), "utf8"),
    before,
    "the file stays byte-identical after every refused exponent spelling",
  );
  // A plain decimal still writes — the refusal is the exponent shape, not the key.
  const ok = await attemptAsync(() => cmdConfig(root, ["set", "maxDailyCostUsd", "25.5"]));
  assert.ok(!ok.exited, "a plain dollar amount still writes");
  const written = JSON.parse(fs.readFileSync(path.join(root, "tumwater.json"), "utf8"));
  assert.equal(written.maxDailyCostUsd, 25.5, "the plain-decimal write lands as the number 25.5");
});

test("set of a type-invalid value fails and leaves the file byte-identical", async () => {
  const root = makeRepo();
  writeConfig(root, { model: "m1", maxDailyCostUsd: 5 });
  const before = fs.readFileSync(path.join(root, "tumwater.json"), "utf8");
  const out = await attemptAsync(() => cmdConfig(root, ["set", "maxDailyCostUsd", '"20"']));
  assert.ok(out.exited && out.code === 1);
  assert.match(out.stderr, /maxDailyCostUsd/);
  assert.equal(fs.readFileSync(path.join(root, "tumwater.json"), "utf8"), before);
});

test("set of an unknown key fails without writing", async () => {
  const root = makeRepo();
  writeConfig(root, { model: "m1" });
  const before = fs.readFileSync(path.join(root, "tumwater.json"), "utf8");
  const out = await attemptAsync(() => cmdConfig(root, ["set", "modle", "x"]));
  assert.ok(out.exited && out.code === 1);
  assert.match(out.stderr, /unknown config key "modle"/);
  assert.equal(fs.readFileSync(path.join(root, "tumwater.json"), "utf8"), before);
});

test("set of a malformed quietHours fails with the key's own validator message", async () => {
  const root = makeRepo();
  writeConfig(root, {});
  const before = fs.readFileSync(path.join(root, "tumwater.json"), "utf8");
  const out = await attemptAsync(() => cmdConfig(root, ["set", "quietHours", "not-a-window"]));
  assert.ok(out.exited && out.code === 1);
  assert.ok(out.stderr.length > 0, "the per-key validator's actionable message surfaces");
  assert.equal(fs.readFileSync(path.join(root, "tumwater.json"), "utf8"), before);
});

test("a malformed tumwater.json fails the dump with no JSON printed", async () => {
  const root = makeRepo();
  fs.writeFileSync(path.join(root, "tumwater.json"), "{not json");
  const out = await attemptAsync(() => cmdConfig(root, []));
  assert.ok(out.exited && out.code === 1);
  assert.ok(out.stderr.length > 0, "the load error surfaces as a fail() message");
  assert.equal(out.stdout, "");
});

// --- config --diff: the non-default subset ---

test("config --diff with a default-valued config prints the empty object", async () => {
  const root = makeRepo();
  writeConfig(root, {});
  const out = await attemptAsync(() => cmdConfig(root, ["--diff"]));
  assert.ok(!out.exited, "a valid config never fails the diff");
  assert.equal(out.stdout, "{}\n", "no default-valued key is named");
});

test("config --diff names the changed settings and each changed role as roles.<id>", async () => {
  const root = makeRepo();
  writeConfig(root, {
    maxConcurrent: 3,
    sessionRetentionDays: 4,
    roles: { feature: { enabled: false } },
  });
  const out = await attemptAsync(() => cmdConfig(root, ["--diff"]));
  assert.ok(!out.exited);
  assert.deepEqual(
    JSON.parse(out.stdout),
    { maxConcurrent: 3, sessionRetentionDays: 4, "roles.feature": { enabled: false } },
    "the changed top-level keys and the changed role entry are the whole output",
  );
  // The skip-set keys show even though the live-reload event skips them, and the per-role
  // entry is spelled roles.<id> with its whole effective value, not nested under roles.
  assert.match(out.stdout, /"maxConcurrent": 3/);
  assert.match(out.stdout, /"sessionRetentionDays": 4/);
  assert.match(out.stdout, /"roles\.feature"/);
});

test("config --diff names a custom role as customRoles and roles.<id>", async () => {
  const root = makeRepo();
  writeConfig(root, { customRoles: [{ name: "docs", task: "keep the docs current" }] });
  const out = await attemptAsync(() => cmdConfig(root, ["--diff"]));
  assert.ok(!out.exited);
  assert.deepEqual(JSON.parse(out.stdout), {
    customRoles: [{ name: "docs", task: "keep the docs current" }],
    "roles.docs": { enabled: true },
  });
});

test("config --diff ignores a roles entry the file keeps at its default value", async () => {
  const root = makeRepo();
  // A roles section naming only default values is kept by the overlay, but nothing differs
  // from the defaults, so the diff names nothing — the same rule as the empty config.
  writeConfig(root, { roles: { feature: { enabled: true } } });
  const out = await attemptAsync(() => cmdConfig(root, ["--diff"]));
  assert.ok(!out.exited);
  assert.equal(out.stdout, "{}\n");
});

test("config --diff fails a malformed tumwater.json with no JSON", async () => {
  const root = makeRepo();
  fs.writeFileSync(path.join(root, "tumwater.json"), "{not json");
  const out = await attemptAsync(() => cmdConfig(root, ["--diff"]));
  assert.ok(out.exited && out.code === 1);
  assert.ok(out.stderr.length > 0, "the load error surfaces as a fail() message");
  assert.equal(out.stdout, "");
});

test("config --diff with an extra argument fails with CONFIG_USAGE", async () => {
  const root = makeRepo();
  const out = await attemptAsync(() => cmdConfig(root, ["--diff", "extra"]));
  assert.ok(out.exited && out.code === 1);
  assert.match(out.stderr, new RegExp(CONFIG_USAGE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.equal(out.stdout, "");
});

test("a malformed tumwater.json fails get the same way, with no JSON printed", async () => {
  const root = makeRepo();
  fs.writeFileSync(path.join(root, "tumwater.json"), "{not json");
  const out = await attemptAsync(() => cmdConfig(root, ["get", "model"]));
  assert.ok(out.exited && out.code === 1);
  assert.ok(out.stderr.length > 0);
  assert.equal(out.stdout, "");
});

test("the defensive usage tail fails an unrecognized subcommand", async () => {
  const root = makeRepo();
  // cli.ts's arity gate rejects a malformed subcommand before cmdConfig runs; this branch is
  // the tail behind it (CONFIG_USAGE), pinned here so the two sites cannot drift apart.
  const out = await attemptAsync(() => cmdConfig(root, ["frobnicate"]));
  assert.ok(out.exited && out.code === 1);
  assert.match(out.stderr, new RegExp(CONFIG_USAGE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});

// Dotted per-role keys: get indexes the resolved map/role entry (null when absent); set
// merges one entry through setConfigKey's dotted path, preserving the other roles.
test("get resolves a dotted key: map entry, role field, and absent-key null", async () => {
  const root = makeRepo();
  writeConfig(root, {
    maxDailyCostUsdPerRole: { qa: 2, feature: 1.5 },
    roles: { qa: { model: "m-qa" } },
  });
  const f = await attemptAsync(() => cmdConfig(root, ["get", "maxDailyCostUsdPerRole.feature"]));
  assert.ok(!f.exited);
  assert.equal(f.stdout, "1.5\n");
  const m = await attemptAsync(() => cmdConfig(root, ["get", "roles.qa.model"]));
  assert.ok(!m.exited);
  assert.equal(m.stdout, '"m-qa"\n');
  const miss = await attemptAsync(() => cmdConfig(root, ["get", "maxDailyCostUsdPerRole.clean"]));
  assert.ok(!miss.exited);
  assert.equal(miss.stdout, "null\n", "an unset role prints JSON null, like a bare absent key");
});

test("get of a dotted key naming an unknown role or role field fails, not null", async () => {
  const root = makeRepo();
  writeConfig(root, { maxDailyCostUsdPerRole: { qa: 2 }, roles: { qa: { model: "m-qa" } } });
  // A role the catalog does not know can never resolve: null would read as an unset entry.
  const badMapRole = await attemptAsync(() => cmdConfig(root, ["get", "maxDailyCostUsdPerRole.featur"]));
  assert.ok(badMapRole.exited && badMapRole.code === 1);
  assert.match(badMapRole.stderr, /unknown role: featur/);
  assert.match(badMapRole.stderr, /did you mean `feature`/);
  const badRoleEntry = await attemptAsync(() => cmdConfig(root, ["get", "roles.qqq.model"]));
  assert.ok(badRoleEntry.exited && badRoleEntry.code === 1);
  assert.match(badRoleEntry.stderr, /unknown role: qqq/);
  // The role field is refused with the same wording setConfigKey uses, not a silent null.
  const badField = await attemptAsync(() => cmdConfig(root, ["get", "roles.qa.colour"]));
  assert.ok(badField.exited && badField.code === 1);
  assert.match(badField.stderr, /unknown role field "colour" for roles\.qa/);
  assert.match(badField.stderr, /valid fields:/);
  assert.equal(badField.stdout, "", "a failed get prints no JSON");
});

test("config set/get/unset of maxConcurrentPerProvider is refused naming the key", async () => {
  // The subtract plan removed the per-provider map: `config set` refuses the dotted key as
  // an unknown config key, naming it, and writes nothing.
  const root = makeRepo();
  writeConfig(root, {});
  const before = fs.readFileSync(path.join(root, "tumwater.json"), "utf8");
  const set = await attemptAsync(() => cmdConfig(root, ["set", "maxConcurrentPerProvider.deepinfra", "4"]));
  assert.ok(set.exited && set.code === 1);
  assert.match(set.stderr, /maxConcurrentPerProvider/);
  assert.equal(fs.readFileSync(path.join(root, "tumwater.json"), "utf8"), before, "nothing is written");

  const get = await attemptAsync(() => cmdConfig(root, ["get", "maxConcurrentPerProvider.deepinfra"]));
  assert.ok(get.exited && get.code === 1);
  assert.match(get.stderr, /maxConcurrentPerProvider/);

  const unset = await attemptAsync(() => cmdConfig(root, ["unset", "maxConcurrentPerProvider.deepinfra"]));
  assert.ok(unset.exited && unset.code === 1);
  assert.match(unset.stderr, /maxConcurrentPerProvider/);
});

test("get rejects a dotted key outside the supported shapes", async () => {
  const root = makeRepo();
  const out = await attemptAsync(() => cmdConfig(root, ["get", "review.enabled.x"]));
  assert.ok(out.exited && out.code === 1);
  assert.match(out.stderr, /dotted keys/);
});

test("set of a dotted map key merges without touching the other roles' entries", async () => {
  const root = makeRepo();
  writeConfig(root, { maxDailyCostUsdPerRole: { qa: 2 } });
  assert.ok((readJson(path.join(root, "tumwater.json")) as { maxDailyCostUsdPerRole?: Record<string, number> }).maxDailyCostUsdPerRole?.qa === 2, "fixture holds qa's entry");
  const out = await attemptAsync(() => cmdConfig(root, ["set", "maxDailyCostUsdPerRole.feature", "1.5"]));
  assert.ok(!out.exited);
  assert.equal(out.stdout, "set maxDailyCostUsdPerRole.feature to 1.5\n", "the confirmation names the dotted key");
  const raw = readJson(path.join(root, "tumwater.json")) as Record<string, unknown>;
  assert.deepEqual(raw.maxDailyCostUsdPerRole, { qa: 2, feature: 1.5 }, "merge, not replace");
});

test("set of a dotted role field merges the entry; a bad field fails naming the valid ones", async () => {
  const root = makeRepo();
  writeConfig(root, { roles: { qa: { model: "m-qa", instructions: "test things" } } });
  const out = await attemptAsync(() => cmdConfig(root, ["set", "roles.qa.model", "m-new"]));
  assert.ok(!out.exited);
  const raw = readJson(path.join(root, "tumwater.json")) as { roles: Record<string, Record<string, unknown>> };
  assert.equal(raw.roles.qa!.model, "m-new");
  assert.equal(raw.roles.qa!.instructions, "test things", "the entry's other fields preserved");

  const bad = await attemptAsync(() => cmdConfig(root, ["set", "roles.qa.colour", "x"]));
  assert.ok(bad.exited && bad.code === 1);
  assert.match(bad.stderr, /unknown role field "colour" for roles\.qa/);
  assert.match(bad.stderr, /valid fields:/);
});

test("set of a bare roles section confirms and names the dotted disable verb", async () => {
  const root = makeRepo();
  writeConfig(root, { model: "m1" });
  const out = await attemptAsync(() => cmdConfig(root, ["set", "roles", '{"feature":{"enabled":true}}']));
  assert.ok(!out.exited);
  assert.match(out.stdout, /^set roles to \{"feature":\{"enabled":true\}\}\n/);
  assert.match(out.stdout, /note: the built-in role catalog still merges per entry/);
  assert.match(out.stdout, /roles\.<id>\.enabled false/);
  const raw = readJson(path.join(root, "tumwater.json")) as { roles?: unknown };
  assert.deepEqual(raw.roles, { feature: { enabled: true } }, "the file's section is the replacement");
});

// unset — the inverse of set: remove one value and confirm, or fail with the same screens
// get/set run. The verbose shell wording is pinned here so a reviewer sees the exact contract.
test("unset removes a top-level key and confirms the removed value; get then reads null", async () => {
  const root = makeRepo();
  writeConfig(root, { quietHours: "23:00-07:00" });
  const out = await attemptAsync(() => cmdConfig(root, ["unset", "quietHours"]));
  assert.ok(!out.exited);
  assert.equal(out.stdout, 'unset quietHours (was "23:00-07:00")\n');
  assert.ok(
    !("quietHours" in (readJson(path.join(root, "tumwater.json")) as Record<string, unknown>)),
    "the key is gone from the file",
  );
  const get = await attemptAsync(() => cmdConfig(root, ["get", "quietHours"]));
  assert.ok(!get.exited);
  assert.equal(get.stdout, "null\n", "the removed value now reads as JSON null");
});

test("unset removes a dotted role field, preserving the entry's other fields, and a no-op prints no value", async () => {
  const root = makeRepo();
  writeConfig(root, { roles: { qa: { model: "m-qa", instructions: "test things" } } });
  const out = await attemptAsync(() => cmdConfig(root, ["unset", "roles.qa.model"]));
  assert.ok(!out.exited);
  assert.equal(out.stdout, 'unset roles.qa.model (was "m-qa")\n');
  const raw = readJson(path.join(root, "tumwater.json")) as { roles: Record<string, Record<string, unknown>> };
  assert.equal(raw.roles.qa!.instructions, "test things", "the entry's other fields preserved");
  const afterFirstUnset = fs.readFileSync(path.join(root, "tumwater.json"), "utf8");

  const miss = await attemptAsync(() => cmdConfig(root, ["unset", "roles.qa.model"]));
  assert.ok(!miss.exited);
  assert.equal(miss.stdout, "roles.qa.model is not set in tumwater.json, so nothing was removed\n", "an absent field is a no-op that says so");
  assert.equal(
    fs.readFileSync(path.join(root, "tumwater.json"), "utf8"),
    afterFirstUnset,
    "the no-op left the file byte-identical rather than rewriting it",
  );
});

test("unset of a default-carrying key or a default-seeded role field the file never set is a true no-op", async () => {
  const root = makeRepo();
  // Minimal raw file: no trailing newline, no defaults expanded, so any write at all changes
  // the bytes. maxConcurrent and quietHours live only in the merged defaults; roles.qa seeds
  // minRunIntervalSeconds 7200. None is in the file, so none is anything to remove.
  writeConfig(root, { maxDailyCostUsdPerRole: { qa: 2 } });
  const file = path.join(root, "tumwater.json");
  const before = fs.readFileSync(file, "utf8");

  const expected: Record<string, string> = { maxConcurrent: " (it resolves to 6)", quietHours: "" };
  for (const key of ["maxConcurrent", "quietHours"]) {
    const out = await attemptAsync(() => cmdConfig(root, ["unset", key]));
    assert.ok(!out.exited, `${key}: ${out.stderr}`);
    assert.equal(out.stdout, `${key} is not set in tumwater.json, so nothing was removed${expected[key]}\n`, `${key}: an absent top-level key says nothing was removed`);
    assert.equal(fs.readFileSync(file, "utf8"), before, `${key}: the no-op left the file byte-identical`);
  }

  const seeded = await attemptAsync(() => cmdConfig(root, ["unset", "roles.qa.minRunIntervalSeconds"]));
  assert.ok(!seeded.exited, seeded.stderr);
  assert.equal(
    seeded.stdout,
    "roles.qa.minRunIntervalSeconds is not set in tumwater.json, so nothing was removed (it resolves to 7200)\n",
    "a default the operator never wrote reports no removed value",
  );
  assert.equal(fs.readFileSync(file, "utf8"), before, "the seeded-field no-op left the file byte-identical");
});

test("unset of an unknown key, role, or role field fails with the shared wording and writes nothing", async () => {
  const root = makeRepo();
  writeConfig(root, { roles: { qa: { model: "m-qa" } } });
  const file = path.join(root, "tumwater.json");
  const before = fs.readFileSync(file, "utf8");

  const badKey = await attemptAsync(() => cmdConfig(root, ["unset", "modle"]));
  assert.ok(badKey.exited && badKey.code === 1);
  assert.match(badKey.stderr, /unknown config key "modle"/);

  const badRole = await attemptAsync(() => cmdConfig(root, ["unset", "roles.qqq.model"]));
  assert.ok(badRole.exited && badRole.code === 1);
  assert.match(badRole.stderr, /unknown role: qqq/);

  const badField = await attemptAsync(() => cmdConfig(root, ["unset", "roles.qa.colour"]));
  assert.ok(badField.exited && badField.code === 1);
  assert.match(badField.stderr, /unknown role field "colour" for roles\.qa/);

  assert.equal(fs.readFileSync(file, "utf8"), before, "all three failures left the file byte-identical");
});

test("the defensive tail fails unset with no key using CONFIG_USAGE", async () => {
  const root = makeRepo();
  const out = await attemptAsync(() => cmdConfig(root, ["unset"]));
  assert.ok(out.exited && out.code === 1);
  assert.match(out.stderr, new RegExp(CONFIG_USAGE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});

test("unset of a key whose file value equals its default says what it now resolves to", async () => {
  const root = makeRepo();
  const idle = { initialSeconds: 120, factor: 2, maxSeconds: 3600 };
  writeConfig(root, { maxConcurrent: 6, idleBackoff: idle });
  const one = await attemptAsync(() => cmdConfig(root, ["unset", "maxConcurrent"]));
  assert.equal(one.stdout, "unset maxConcurrent (was 6; now resolves to 6)\n");
  const two = await attemptAsync(() => cmdConfig(root, ["unset", "idleBackoff"]));
  assert.equal(
    two.stdout,
    `unset idleBackoff (was ${JSON.stringify(idle)}; now resolves to ${JSON.stringify(idle)})\n`,
  );
});

test("get reads one field of a fixed-shape section and refuses a typo'd field", async () => {
  const root = makeRepo();
  writeConfig(root, { bootstrap: { untilPlansDone: 5 } });
  const ok = await attemptAsync(() => cmdConfig(root, ["get", "bootstrap.untilPlansDone"]));
  assert.equal(ok.stdout.trim(), "5");
  const idle = await attemptAsync(() => cmdConfig(root, ["get", "idleBackoff.factor"]));
  assert.equal(idle.stdout.trim(), "2", "the default shows when the file is silent");
  const bad = await attemptAsync(() => cmdConfig(root, ["get", "review.modle"]));
  assert.ok(bad.exited && bad.code === 1);
  assert.match(bad.stderr, /unknown review field "modle"/);
  assert.match(bad.stderr, /did you mean `model`\?/);
});

test("set of the value a key already resolves to says already and writes nothing", async () => {
  const root = makeRepo();
  writeConfig(root, { model: "m1", maxDailyCostUsdPerRole: { qa: 3 } });
  const file = path.join(root, "tumwater.json");
  const before = fs.readFileSync(file);
  const top = await attemptAsync(() => cmdConfig(root, ["set", "model", "m1"]));
  assert.ok(!top.exited);
  assert.equal(top.stdout, 'model is already "m1", so tumwater.json was not written\n');
  const field = await attemptAsync(() => cmdConfig(root, ["set", "roles.selfcheck.enabled", "false"]));
  assert.ok(!field.exited);
  assert.match(field.stdout, /^roles\.selfcheck\.enabled is already false, /);
  const map = await attemptAsync(() => cmdConfig(root, ["set", "maxDailyCostUsdPerRole.qa", "3"]));
  assert.ok(!map.exited);
  assert.match(map.stdout, /^maxDailyCostUsdPerRole\.qa is already 3, /);
  assert.deepEqual(fs.readFileSync(file), before, "no write: the bytes are identical");
  const changed = await attemptAsync(() => cmdConfig(root, ["set", "model", "m2"]));
  assert.equal(changed.stdout, 'set model to "m2"\n');
  assert.equal((readJson(file) as { model?: string }).model, "m2");
});

// --- `set` / `unset` with `--json`: one compact acknowledgement object, whole stdout ---

test("set --json prints one set ack as the whole stdout and writes the file", async () => {
  const root = makeRepo();
  writeConfig(root, {});
  const out = await attemptAsync(() => cmdConfig(root, ["set", "maxDailyCostUsd", "12", "--json"]));
  assert.ok(!out.exited);
  assert.equal(
    out.stdout,
    '{"command":"config","action":"set","key":"maxDailyCostUsd","value":12,"status":"set"}\n',
  );
  const onDisk = readJson(path.join(root, "tumwater.json")) as { maxDailyCostUsd?: number };
  assert.equal(onDisk.maxDailyCostUsd, 12, "the write reached tumwater.json");
});

test("set --json of a dotted role field prints a boolean ack with the canonical key", async () => {
  const root = makeRepo();
  writeConfig(root, {});
  const out = await attemptAsync(() => cmdConfig(root, ["set", "roles.qa.enabled", "false", "--json"]));
  assert.ok(!out.exited);
  assert.equal(
    out.stdout,
    '{"command":"config","action":"set","key":"roles.qa.enabled","value":false,"status":"set"}\n',
  );
  const raw = readJson(path.join(root, "tumwater.json")) as {
    roles: Record<string, { enabled?: boolean }>;
  };
  assert.equal(raw.roles.qa?.enabled, false, "the file holds the disabled role");
});

test("repeating a set --json with the same value prints status unchanged and leaves the file byte-identical", async () => {
  const root = makeRepo();
  const file = path.join(root, "tumwater.json");
  writeConfig(root, { model: "gpt-5" });
  const before = fs.readFileSync(file, "utf8");
  const out = await attemptAsync(() => cmdConfig(root, ["set", "model", "gpt-5", "--json"]));
  assert.ok(!out.exited);
  assert.equal(
    out.stdout,
    '{"command":"config","action":"set","key":"model","value":"gpt-5","status":"unchanged"}\n',
  );
  assert.equal(fs.readFileSync(file, "utf8"), before, "an unchanged write rewrites no bytes");
});

test("unset --json of a removed key prints status removed with oldValue, and the key is gone", async () => {
  const root = makeRepo();
  writeConfig(root, { model: "gpt-5" });
  const out = await attemptAsync(() => cmdConfig(root, ["unset", "model", "--json"]));
  assert.ok(!out.exited);
  assert.equal(
    out.stdout,
    '{"command":"config","action":"unset","key":"model","status":"removed","oldValue":"gpt-5"}\n',
  );
  assert.ok(
    !("model" in (readJson(path.join(root, "tumwater.json")) as Record<string, unknown>)),
    "the key is gone from the file",
  );
});

test("unset --json of a default-carrying key carries resolved, equal to a separate config get", async () => {
  const root = makeRepo();
  writeConfig(root, { maxConcurrent: 5 });
  const out = await attemptAsync(() => cmdConfig(root, ["unset", "maxConcurrent", "--json"]));
  assert.ok(!out.exited);
  assert.equal(
    out.stdout,
    '{"command":"config","action":"unset","key":"maxConcurrent","status":"removed","oldValue":5,"resolved":6}\n',
  );
  const get = await attemptAsync(() => cmdConfig(root, ["get", "maxConcurrent"]));
  assert.ok(!get.exited);
  assert.equal(get.stdout, "6\n", "the ack's resolved matches a separately read config get");
});

test("unset --json of a key the file never set prints status not_set, no oldValue, and leaves the file byte-identical", async () => {
  const root = makeRepo();
  const file = path.join(root, "tumwater.json");
  writeConfig(root, {});
  const before = fs.readFileSync(file, "utf8");
  const out = await attemptAsync(() => cmdConfig(root, ["unset", "provider", "--json"]));
  assert.ok(!out.exited);
  assert.equal(
    out.stdout,
    '{"command":"config","action":"unset","key":"provider","status":"not_set"}\n',
  );
  assert.equal(fs.readFileSync(file, "utf8"), before, "a no-op unset rewrites no bytes");
});

test("unknown key with --json exits 1 with the shared wording and prints nothing on stdout", async () => {
  const root = makeRepo();
  const file = path.join(root, "tumwater.json");
  writeConfig(root, {});
  const before = fs.readFileSync(file, "utf8");
  const s = await attemptAsync(() => cmdConfig(root, ["set", "modle", "x", "--json"]));
  assert.ok(s.exited && s.code === 1, "an unknown top-level key fails the set");
  assert.equal(s.stdout, "", "a failed --json set prints no JSON on stdout");
  assert.match(s.stderr, /modle/);
  const u = await attemptAsync(() => cmdConfig(root, ["unset", "modle", "--json"]));
  assert.ok(u.exited && u.code === 1, "an unknown top-level key fails the unset too");
  assert.equal(u.stdout, "", "a failed --json unset prints no JSON on stdout");
  assert.match(u.stderr, /modle/);
  assert.equal(fs.readFileSync(file, "utf8"), before, "neither a failed set nor unset rewrites the file");
});

test("a bare set with a --json value is not peeled and fails as the flag-looking value", async () => {
  const root = makeRepo();
  const file = path.join(root, "tumwater.json");
  writeConfig(root, {});
  const before = fs.readFileSync(file, "utf8");
  const out = await attemptAsync(() => cmdConfig(root, ["set", "model", "--json"]));
  assert.ok(out.exited && out.code === 1);
  assert.equal(out.stdout, "", "the flag-looking value is refused before any write");
  assert.match(out.stderr, /flag-looking value "--json"/);
  assert.equal(fs.readFileSync(file, "utf8"), before);
});

// config edit — the whole-file replacement behind `tumwater config edit --file`. The --file
// path reads a file and locks the config (no child process), so the in-process capture is safe
// (exit-capture.ts's scope note); the editor form (which spawns $EDITOR) is covered
// child-level in cli.test.ts.
function replacementFile(obj: unknown): string {
  const p = path.join(tmpdir(), "replacement.json");
  fs.writeFileSync(p, JSON.stringify(obj, null, 2) + "\n");
  return p;
}

test("config edit --file replaces the whole config, prints updated, and get reads each new value", async () => {
  const root = makeRepo();
  writeConfig(root, { maxConcurrent: 3 });
  const file = path.join(root, "tumwater.json");
  const rep = replacementFile({ maxConcurrent: 7, model: "gpt-5" });
  const out = await attemptAsync(() => cmdConfig(root, ["edit", "--file", rep]));
  assert.ok(!out.exited, "a valid replacement succeeds");
  assert.equal(out.stdout, `config updated in tumwater.json\n`);
  assert.equal(fs.readFileSync(file, "utf8"), JSON.stringify({ maxConcurrent: 7, model: "gpt-5" }, null, 2) + "\n", "the file is the serialized replacement");
  const m = await attemptAsync(() => cmdConfig(root, ["get", "model"]));
  assert.equal(m.stdout, '"gpt-5"\n');
  const c = await attemptAsync(() => cmdConfig(root, ["get", "maxConcurrent"]));
  assert.equal(c.stdout, "7\n");
});

test("config edit --file --json prints one acknowledgement object with no prose", async () => {
  const root = makeRepo();
  writeConfig(root, { maxConcurrent: 3 });
  const file = path.join(root, "tumwater.json");
  const rep = replacementFile({ maxConcurrent: 5, model: "gpt-5" });
  const out = await attemptAsync(() => cmdConfig(root, ["edit", "--file", rep, "--json"]));
  assert.ok(!out.exited);
  assert.equal(
    out.stdout,
    '{"command":"config","action":"edit","file":"tumwater.json","status":"set"}\n',
    "the ack object is the whole stdout",
  );
  assert.equal(fs.readFileSync(file, "utf8"), JSON.stringify({ maxConcurrent: 5, model: "gpt-5" }, null, 2) + "\n");
  // Re-running the identical replacement is unchanged and leaves the file byte-identical.
  const before = fs.readFileSync(file, "utf8");
  const again = await attemptAsync(() => cmdConfig(root, ["edit", "--file", rep, "--json"]));
  assert.ok(!again.exited);
  assert.equal(again.stdout, '{"command":"config","action":"edit","file":"tumwater.json","status":"unchanged"}\n');
  assert.equal(fs.readFileSync(file, "utf8"), before, "the file stays byte-identical on a no-op re-run");
});

test("config edit --file of an unreadable path fails naming it, leaving the file byte-identical", async () => {
  const root = makeRepo();
  writeConfig(root, { maxConcurrent: 3 });
  const file = path.join(root, "tumwater.json");
  const before = fs.readFileSync(file, "utf8");
  const missing = path.join(tmpdir(), "does-not-exist.json");
  const out = await attemptAsync(() => cmdConfig(root, ["edit", "--file", missing]));
  assert.ok(out.exited && out.code === 1);
  assert.match(out.stderr, /cannot read config file/);
  assert.match(out.stderr, new RegExp(missing.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.equal(out.stdout, "", "a failed edit prints no JSON or prose");
  assert.equal(fs.readFileSync(file, "utf8"), before);
});

test("config edit --file of an invalid replacement fails with the validation problem, leaving the file byte-identical", async () => {
  const root = makeRepo();
  writeConfig(root, { maxConcurrent: 3 });
  const file = path.join(root, "tumwater.json");
  const before = fs.readFileSync(file, "utf8");
  const bad = replacementFile({ maxConcurrent: 0 });
  const out = await attemptAsync(() => cmdConfig(root, ["edit", "--file", bad, "--json"]));
  assert.ok(out.exited && out.code === 1);
  assert.match(out.stderr, /maxConcurrent/);
  assert.equal(out.stdout, "", "a failed edit prints no JSON");
  assert.equal(fs.readFileSync(file, "utf8"), before, "the file stays byte-identical");
});

test("config edit --file refuses a flag-looking path", async () => {
  const root = makeRepo();
  const out = await attemptAsync(() => cmdConfig(root, ["edit", "--file", "--bogus"]));
  assert.ok(out.exited && out.code === 1);
  assert.match(out.stderr, /--file needs a value/);
  assert.match(out.stderr, /--bogus/);
});
// The no-`--file` (editor) form is covered end-to-end through the CLI child in cli.test.ts
// (with a controlled $EDITOR); it must not run in-process, because editInEditor spawns the
// real editor with stdio inherited, which a $EDITOR set in the host environment would turn into
// an interactive TTY under this runner (exit-capture.ts's scope limit).

// Re-assert the no-`--file` guard at the unit level with a fake $EDITOR set to a program that
// exits cleanly without a TTY, so the no-editor path is pinned without launching a real editor.
test("config edit with no --file and no editor fails with the no-editor hint", async () => {
  const root = makeRepo();
  writeConfig(root, { maxConcurrent: 3 });
  const file = path.join(root, "tumwater.json");
  const before = fs.readFileSync(file, "utf8");
  const savedVisual = process.env.VISUAL;
  const savedEditor = process.env.EDITOR;
  delete process.env.VISUAL;
  delete process.env.EDITOR;
  try {
    const out = await attemptAsync(() => cmdConfig(root, ["edit"]));
    assert.ok(out.exited && out.code === 1);
    assert.match(out.stderr, /no editor: set \$VISUAL or \$EDITOR, or pass --file <path>/);
    assert.equal(fs.readFileSync(file, "utf8"), before);
  } finally {
    if (savedVisual !== undefined) process.env.VISUAL = savedVisual;
    if (savedEditor !== undefined) process.env.EDITOR = savedEditor;
  }
});

// The config command's --json acks are the contract a script reads when it steers config from
// a terminal, and the help topic named them only in prose — the stanza's closing sentence
// described set's and unset's acks, edit's was named nowhere — so nothing on the help side
// tied any ack to the objects cmdConfig actually emits: a top-level key added to or renamed
// in an ack shipped silent on the help side, the drift class the keys-only family was built
// to stop. The check parses the stanza's three brace lists out of oneLine(helpTopic("config")!)
// with the operator-topics check's extraction — every item reduced to its leading identifier,
// (...) annotation groups stripped while the conditional key each names rides — and deepEquals
// the lists against Object.keys of acks measured in-process through cmdConfig on the tmpdir
// roots the file's fixtures provide, in the insertion order the emitters write: the plain set
// ack against the base list, the roles write's note-carrying ack against the annotation-
// extended list, the removed unset's oldValue-and-resolved ack against the full list, the
// not_set ack against the base, and the edit ack on both the changed and unchanged arms. The
// measurement calls are the section's own ack tests' calls. No src behavior changes — the
// emitters are untouched, and the amended stanza names keys the acks already carry.

/** One parsed brace list: `keys` in list order with the annotation groups stripped, and
 * `conditional` naming the keys the (...) groups carry (set's note, unset's oldValue and
 * resolved). */
interface ConfigHelpList {
  keys: string[];
  conditional: string[];
}

/** Reduce one brace-list item to its leading identifier: the text before the first `:`, quote
 * or whitespace, so `status:"set"|"unchanged"` yields `status` and spaced items still yield
 * bare names. */
function configItemKey(item: string): string {
  return item.trim().split(/[\s:"]/)[0]!;
}

/** Parse one brace list's content: (...) annotation groups are stripped while the key each
 * names rides `conditional`; the remainder splits on commas and every item reduces to its
 * leading identifier. */
function parseConfigHelpList(content: string): ConfigHelpList {
  const conditional: string[] = [];
  const bare = content.replace(/\(([^)]*)\)/g, (_all: string, group: string) => {
    const named = configItemKey(group);
    if (named.length > 0) conditional.push(named);
    return " ";
  });
  const keys = bare.split(",").map(configItemKey).filter((key) => key.length > 0);
  return { keys, conditional };
}

/** The config topic's brace lists in help order, loud on a count other than three — a stanza
 * rewording that breaks the extraction fails here, never passing silently. */
function configHelpLists(): ConfigHelpList[] {
  const topic = helpTopic("config");
  assert.ok(topic !== null, "the config help topic is missing");
  const lists = [...oneLine(topic).matchAll(/\{([^{}]*)\}/g)]
    .map((match) => parseConfigHelpList(match[1]!));
  assert.ok(
    lists.length === 3,
    `help config carries ${lists.length} brace lists, expected 3`,
  );
  return lists;
}

/** The config check's drift message, naming the ack whose list moved. */
function assertConfigAckFields(ack: string, helpFields: string[], codeFields: string[]): void {
  assertFieldListDrift(
    `help config's ${ack} --json ack`,
    "the ack object's keys",
    helpFields,
    codeFields,
  );
}

test("the config topic's help field lists deepEqual the ack objects cmdConfig emits", async () => {
  const lists = configHelpLists();
  const setList = lists[0]!;
  const unsetList = lists[1]!;
  const editList = lists[2]!;
  // The base names each conditional-carrying list without its annotation keys; the full list
  // carries them — the abort/stop pattern the operator-topics check established.
  const setBase = setList.keys.filter((key) => !setList.conditional.includes(key));
  const unsetBase = unsetList.keys.filter((key) => !unsetList.conditional.includes(key));
  // set: the plain write's ack against the base (no note), and the roles write's against the
  // annotation-extended list — the roles-catalog-merge note rides last after status.
  {
    const root = makeRepo();
    writeConfig(root, {});
    const out = await attemptAsync(() => cmdConfig(root, ["set", "model", "gpt-5", "--json"]));
    assert.ok(!out.exited);
    assertConfigAckFields("set", setBase, Object.keys(JSON.parse(out.stdout)));
  }
  {
    const root = makeRepo();
    writeConfig(root, { model: "m1" });
    const out = await attemptAsync(() =>
      cmdConfig(root, ["set", "roles", '{"feature":{"enabled":true}}', "--json"]),
    );
    assert.ok(!out.exited);
    assertConfigAckFields("set roles", setList.keys, Object.keys(JSON.parse(out.stdout)));
  }
  // unset: the removed ack's oldValue plus the resolved a default-carrying key still resolves
  // to against the full list, and the not_set ack against the base — no oldValue, no resolved.
  {
    const root = makeRepo();
    writeConfig(root, { maxConcurrent: 5 });
    const out = await attemptAsync(() => cmdConfig(root, ["unset", "maxConcurrent", "--json"]));
    assert.ok(!out.exited);
    assertConfigAckFields("unset removed", unsetList.keys, Object.keys(JSON.parse(out.stdout)));
  }
  {
    const root = makeRepo();
    writeConfig(root, {});
    const out = await attemptAsync(() => cmdConfig(root, ["unset", "provider", "--json"]));
    assert.ok(!out.exited);
    assertConfigAckFields("unset not_set", unsetBase, Object.keys(JSON.parse(out.stdout)));
  }
  // edit: the four-key list against both the changed and the unchanged arm's acks.
  {
    const root = makeRepo();
    writeConfig(root, { maxConcurrent: 3 });
    const rep = replacementFile({ maxConcurrent: 5, model: "gpt-5" });
    const out = await attemptAsync(() => cmdConfig(root, ["edit", "--file", rep, "--json"]));
    assert.ok(!out.exited);
    assertConfigAckFields("edit", editList.keys, Object.keys(JSON.parse(out.stdout)));
    const again = await attemptAsync(() => cmdConfig(root, ["edit", "--file", rep, "--json"]));
    assert.ok(!again.exited);
    assertConfigAckFields("edit unchanged", editList.keys, Object.keys(JSON.parse(again.stdout)));
  }
});
