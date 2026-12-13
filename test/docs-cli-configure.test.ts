// Pins docs/cli.md's "Configure" table row's machine-checkable claims to the code that emits
// them, so a changed ack field, status word, refusal sentence, diff naming, curated key, route
// or row sentence breaks a test instead of silently stale-ing the doc. Measured 2026-12-13
// against: cmdConfig's dispatcher and the configDump/configGet/configSet/configUnset/
// configEdit/configDiff verbs with peelConfigJson, reportSetResult, reportUnsetResult,
// screenOperableKey and resolvedConfigValue in src/cli/cli-config-commands.ts; cmdNotify,
// testNotifyHook and runNotifyHook in src/events/notify-test.ts; replaceConfigText in
// src/config/config-write-whole.ts and editInEditor in src/editor.ts; EDITABLE_CONFIG_KEYS in
// src/config/config-editable-keys.ts; handleConfigDiff in src/gui/gui-admin-endpoints.ts and
// handleConfigSet/handleConfigUnset/handleNotifyTest in src/gui/gui-config-commands.ts behind
// the GET /api/config-diff, POST /api/config-set and POST /api/notify-test routes in
// src/gui/gui-routes.ts; and the Settings view's "Changed from defaults" card, curated key
// rows, "Agent backends (JSON)" label and Notify row's Send test in
// src/ui/gui/gui-client-settings.ts. The behavior is already pinned by
// test/cli-config-commands.test.ts, test/config-write.test.ts, test/notify-test.test.ts,
// test/cli.test.ts's config-edit editor form and the test/gui-*.test.ts route files; this file
// pins the doc side of the same contract — what the row says about it — so every case asserts
// the row's claim, never the behavior again. The editor run and the notify timeout's behavior
// stay with those existing tests; the row's sentences about them are tied to the emitters'
// source here. Tests only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { cliDocRowText } from "./helpers/doc-claims.js";
import { attemptAsync } from "./helpers/exit-capture.js";
import { waitFor } from "./helpers/wait.js";
import { readJson } from "./helpers/json-read.js";
import { tmpdir, writeConfig } from "./fixtures/repo-fixtures.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { cmdConfig } from "../src/cli/cli-config-commands.js";
import { cmdNotify, NOTIFY_TEST_TYPE } from "../src/events/notify-test.js";
import { EDITABLE_CONFIG_KEYS } from "../src/config/config-editable-keys.js";
import { defaultConfig, loadConfig } from "../src/config/config.js";
import { CONFIG_BASENAME, configPath } from "../src/paths.js";
import { handleConfigDiff } from "../src/gui/gui-endpoints.js";
import { handleConfigSet, handleConfigUnset, handleNotifyTest } from "../src/gui/gui-endpoint-commands.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));
const CLI_CONFIG_COMMANDS_TS = `${ROOT}/src/cli/cli-config-commands.ts`;
const CONFIG_WRITE_WHOLE_TS = `${ROOT}/src/config/config-write-whole.ts`;
const EDITOR_TS = `${ROOT}/src/editor.ts`;
const NOTIFY_TEST_TS = `${ROOT}/src/events/notify-test.ts`;
const GUI_ROUTES_TS = `${ROOT}/src/gui/gui-routes.ts`;
const GUI_CONFIG_COMMANDS_TS = `${ROOT}/src/gui/gui-config-commands.ts`;
const GUI_CLIENT_SETTINGS_TS = `${ROOT}/src/ui/gui/gui-client-settings.ts`;

/** The row, read with the family's row reader (whitespace-collapsed, fails by name when the
 * row is gone). */
function configureRow(): string {
  return cliDocRowText("Configure");
}

function readSource(file: string): string {
  return fs.readFileSync(file, "utf8");
}

/** The config file's bytes — the fixture's own record for the byte-identical claims. */
function configFileBytes(root: string): string {
  return fs.readFileSync(configPath(root), "utf8");
}

/** One parsed JSON document from a command's captured stdout. Under `node --test` the runner's
 * own frames flush to stdout inside a stub window held across an await (see
 * test/helpers/exit-capture.ts), so the capture can carry binary frame bytes around the
 * command's document — walk back from the last `{` to the one document that parses. */
function parsedJson(stdout: string): Record<string, unknown> {
  // The `i > 0` guard: lastIndexOf("{", -1) clamps to position 0, so a capture that opens with
  // `{` and never parses would re-test index 0 forever — the guard ends the walk-back at 0.
  for (let i = stdout.lastIndexOf("{"); i >= 0; i = i > 0 ? stdout.lastIndexOf("{", i - 1) : -1) {
    try {
      const value: unknown = JSON.parse(stdout.slice(i));
      if (value !== null && typeof value === "object" && !Array.isArray(value))
        return value as Record<string, unknown>;
    } catch {
      // Frame bytes, not the document's start — keep walking back.
    }
  }
  assert.fail("the captured stdout holds no JSON document");
}

/** The whole-file writer's serialization — replaceConfigText's documented form (two-space
 * JSON with a trailing newline): the seed an unchanged edit must reproduce byte-for-byte. */
function writerText(value: unknown): string {
  return JSON.stringify(value, null, 2) + "\n";
}

/** The field names of one acknowledgement field list the row prints inside braces, in the
 * row's order: `{ "command", "action": "set", … }` reads as command, action, … — the colon
 * entries keep the name before the colon, the quotes come off. Fails by name when the row no
 * longer prints the list. */
function ackFields(row: string, pattern: RegExp): string[] {
  const match = pattern.exec(row);
  assert.ok(match, `the row no longer contains /${pattern.source}/`);
  return match[1]!
    .split(",")
    .map((item) => item.trim().split(":")[0]!.trim().replace(/"/g, ""));
}

const SET_ACK_FIELDS = /`set` answers `\{([^}]*)\}`/;
const UNSET_ACK_FIELDS = /`unset` `\{([^}]*)\}`/;
const NOTIFY_ACK_FIELDS = /answers one `\{([^}]*)\}` object/;

test("docs-cli-configure: parsedJson extracts the document and fails cleanly on brace-first noise", () => {
  assert.deepEqual(parsedJson('{"command":"config","status":"ok"}'), { command: "config", status: "ok" });
  // A capture that opens with `{` but never parses (a torn write, frame noise) must reach the
  // assertion below: lastIndexOf("{", -1) clamps to position 0, so an unguarded walk-back
  // re-tests index 0 forever and the run hangs instead of failing.
  assert.throws(() => parsedJson("{ frame noise, never valid json"), /no JSON document/);
});

// --- the config verbs: bare dump, get, set, unset ---

test("docs-cli-configure: bare config prints the effective config as JSON", async () => {
  const row = configureRow();
  assert.ok(
    row.includes("`tumwater config` prints the effective config as JSON"),
    "the row must claim `tumwater config` prints the effective config as JSON",
  );
  const root = tmpdir();
  writeConfig(root, { model: "m1" });
  const out = await attemptAsync(() => cmdConfig(root, []));
  assert.ok(!out.exited, "a valid config never fails the dump");
  const parsed = parsedJson(out.stdout);
  assert.equal(parsed.model, "m1", "the dump carries the file's own value");
  // "Effective" means defaults merged in: a key the file never sets still answers its default.
  assert.equal(
    parsed.maxDailyCostUsd,
    defaultConfig().maxDailyCostUsd,
    "the dump is the resolved config, defaults merged in",
  );
  assert.deepEqual(parsed, loadConfig(root), "the dump is exactly what loadConfig resolves");
});

test("docs-cli-configure: get prints one key's resolved value", async () => {
  const row = configureRow();
  assert.ok(
    row.includes(
      "`tumwater config get <key>`, `tumwater config set <key> <value> [--json]`, and " +
        "`tumwater config unset <key> [--json]` read, write, and remove one key",
    ),
    "the row must claim get/set/unset read, write, and remove one key",
  );
  const root = tmpdir();
  writeConfig(root, { model: "m1" });
  // The file never sets maxDailyCostUsd: get answers its resolved (default) value, the
  // same merge the no-arg dump prints.
  const out = await attemptAsync(() => cmdConfig(root, ["get", "maxDailyCostUsd"]));
  assert.ok(!out.exited);
  assert.equal(
    out.stdout,
    `${defaultConfig().maxDailyCostUsd}\n`,
    "get prints the key's resolved value as JSON",
  );
});

test("docs-cli-configure: set --json answers the row's field list with status set", async () => {
  const row = configureRow();
  const fields = ackFields(row, SET_ACK_FIELDS);
  assert.deepEqual(
    fields,
    ["command", "action", "key", "value", "status"],
    "the row's set ack field list is the one the case measures",
  );
  const root = tmpdir();
  writeConfig(root, { model: "m1" });
  const out = await attemptAsync(() => cmdConfig(root, ["set", "model", "gpt-5", "--json"]));
  assert.ok(!out.exited);
  const ack = parsedJson(out.stdout);
  assert.deepEqual(Object.keys(ack), fields, "the ack carries exactly the row's fields, in order");
  assert.equal(ack.command, "config");
  assert.equal(ack.action, "set");
  assert.equal(ack.key, "model");
  assert.equal(ack.value, "gpt-5", "the value the row's `value` field names");
  assert.equal(ack.status, "set", "a changed file answers status set");
  assert.doesNotMatch(out.stdout, /set model to/, "the ack replaces the confirmation prose");
  const onDisk = readJson(configPath(root)) as { model?: string };
  assert.equal(onDisk.model, "gpt-5", "the write reached tumwater.json");
});

test("docs-cli-configure: an already-resolved set reports already and writes nothing", async () => {
  const row = configureRow();
  assert.ok(
    row.includes(
      "a `set` of the value the key already resolves to is reported as `already` and " +
        "nothing is written",
    ),
    "the row must claim an already-resolved set is reported as `already` and writes nothing",
  );
  const root = tmpdir();
  writeConfig(root, { model: "m1" });
  const before = configFileBytes(root);
  const out = await attemptAsync(() => cmdConfig(root, ["set", "model", "m1"]));
  assert.ok(!out.exited);
  assert.equal(
    out.stdout,
    'model is already "m1", so tumwater.json was not written\n',
    "the prose report names `already` and the skipped write",
  );
  assert.equal(configFileBytes(root), before, "nothing is written: the bytes are identical");
});

test("docs-cli-configure: an already-resolved set --json answers status unchanged with no note", async () => {
  const row = configureRow();
  assert.ok(
    row.includes("`status` `set` or `unchanged`"),
    "the row must claim the set status words `set` or `unchanged`",
  );
  const fields = ackFields(row, SET_ACK_FIELDS);
  const root = tmpdir();
  writeConfig(root, { model: "m1" });
  const before = configFileBytes(root);
  const out = await attemptAsync(() => cmdConfig(root, ["set", "model", "m1", "--json"]));
  assert.ok(!out.exited);
  const ack = parsedJson(out.stdout);
  assert.deepEqual(Object.keys(ack), fields, "the unchanged ack keeps the row's field list");
  assert.equal(ack.status, "unchanged");
  assert.equal("note" in ack, false, "a plain write carries no note, so the ack has none");
  assert.equal(configFileBytes(root), before, "an unchanged write rewrites no bytes");
});

test("docs-cli-configure: a roles set --json carries the note the write carries", async () => {
  const row = configureRow();
  assert.ok(
    row.includes("(plus a `note` when the write carries one)"),
    "the row must claim the set ack carries a note when the write carries one",
  );
  const fields = ackFields(row, SET_ACK_FIELDS);
  const root = tmpdir();
  writeConfig(root, { model: "m1" });
  const out = await attemptAsync(() =>
    cmdConfig(root, ["set", "roles", '{"feature":{"enabled":true}}', "--json"]),
  );
  assert.ok(!out.exited);
  const ack = parsedJson(out.stdout);
  assert.deepEqual(
    Object.keys(ack),
    [...fields, "note"],
    "the roles write carries a note, appended after the row's fields",
  );
  assert.equal(typeof ack.note, "string");
  assert.match(ack.note as string, /role catalog/, "the note names the catalog merge it warns of");
});

test("docs-cli-configure: unset --json of a key the file held answers removed with oldValue", async () => {
  const row = configureRow();
  assert.ok(
    row.includes("adding `oldValue` when the file held the key"),
    "the row must claim the unset ack adds oldValue when the file held the key",
  );
  const fields = ackFields(row, UNSET_ACK_FIELDS);
  assert.deepEqual(
    fields,
    ["command", "action", "key", "status"],
    "the row's unset ack field list is the one the case measures",
  );
  const root = tmpdir();
  writeConfig(root, { model: "m1" });
  const out = await attemptAsync(() => cmdConfig(root, ["unset", "model", "--json"]));
  assert.ok(!out.exited);
  const ack = parsedJson(out.stdout);
  assert.deepEqual(
    Object.keys(ack),
    [...fields, "oldValue"],
    "the held key's ack adds oldValue and nothing else",
  );
  assert.equal(ack.status, "removed");
  assert.equal(ack.oldValue, "m1", "oldValue is the value the file held");
  const onDisk = readJson(configPath(root)) as Record<string, unknown>;
  assert.equal("model" in onDisk, false, "the key is gone from the file");
});

test("docs-cli-configure: unset --json of a key the file never held answers not_set", async () => {
  const row = configureRow();
  assert.ok(
    row.includes("`status` `removed` or `not_set`"),
    "the row must claim the unset status words `removed` or `not_set`",
  );
  const fields = ackFields(row, UNSET_ACK_FIELDS);
  const root = tmpdir();
  writeConfig(root, { model: "m1" });
  const before = configFileBytes(root);
  const out = await attemptAsync(() => cmdConfig(root, ["unset", "notify", "--json"]));
  assert.ok(!out.exited);
  const ack = parsedJson(out.stdout);
  assert.deepEqual(
    Object.keys(ack),
    fields,
    "a key the file never held and that resolves to nothing carries no oldValue or resolved",
  );
  assert.equal(ack.status, "not_set");
  assert.equal(configFileBytes(root), before, "a no-op unset rewrites no bytes");
});

test("docs-cli-configure: unset --json of a default-carrying key adds resolved", async () => {
  const row = configureRow();
  assert.ok(
    row.includes("`resolved` when it still resolves after removal"),
    "the row must claim the unset ack adds resolved when the key still resolves",
  );
  const fields = ackFields(row, UNSET_ACK_FIELDS);
  const root = tmpdir();
  writeConfig(root, { maxConcurrent: 5 });
  const out = await attemptAsync(() => cmdConfig(root, ["unset", "maxConcurrent", "--json"]));
  assert.ok(!out.exited);
  const ack = parsedJson(out.stdout);
  assert.deepEqual(
    Object.keys(ack),
    [...fields, "oldValue", "resolved"],
    "the still-resolving key's ack adds oldValue and resolved",
  );
  assert.equal(ack.status, "removed");
  assert.equal(ack.oldValue, 5);
  assert.equal(
    ack.resolved,
    defaultConfig().maxConcurrent,
    "resolved is what the key answers once the file's override is gone",
  );
});

test("docs-cli-configure: an unknown key fails with the same wording and no JSON with or without --json", async () => {
  const row = configureRow();
  assert.ok(
    row.includes(
      "while an unknown key or a flag-looking value still fails with the same wording and " +
        "no JSON",
    ),
    "the row must claim an unknown key still fails with the same wording and no JSON",
  );
  const root = tmpdir();
  writeConfig(root, { model: "m1" });
  const plain = await attemptAsync(() => cmdConfig(root, ["set", "modle", "x"]));
  const json = await attemptAsync(() => cmdConfig(root, ["set", "modle", "x", "--json"]));
  assert.ok(plain.exited && plain.code === 1);
  assert.ok(json.exited && json.code === 1);
  assert.equal(json.stderr, plain.stderr, "the --json form fails with the same wording");
  assert.equal(json.stdout, "", "the failed --json form prints no JSON");
  assert.equal(plain.stdout, "");
  assert.match(json.stderr, /modle/, "the wording names the unknown key");
});

test("docs-cli-configure: a flag-looking value fails with the same wording and no JSON with or without a trailing --json", async () => {
  const row = configureRow();
  assert.ok(
    row.includes("a flag-looking value still fails with the same wording and no JSON"),
    "the row must claim a flag-looking value still fails with the same wording and no JSON",
  );
  const root = tmpdir();
  writeConfig(root, { model: "m1" });
  const before = configFileBytes(root);
  const plain = await attemptAsync(() => cmdConfig(root, ["set", "model", "--verbose"]));
  const json = await attemptAsync(() =>
    cmdConfig(root, ["set", "model", "--verbose", "--json"]),
  );
  assert.ok(plain.exited && plain.code === 1);
  assert.ok(json.exited && json.code === 1);
  assert.equal(json.stderr, plain.stderr, "the peeled --json form fails with the same wording");
  assert.equal(json.stdout, "", "the failed --json form prints no JSON");
  assert.match(json.stderr, /flag-looking value/, "the wording names the flag-looking value");
  assert.equal(configFileBytes(root), before, "the refusal writes nothing");
});

// --- config edit: the whole-file replacement ---

test("docs-cli-configure: edit --file replaces the whole file and answers the edit ack", async () => {
  const row = configureRow();
  assert.ok(
    row.includes("`tumwater config edit [--file <path>] [--json]` rewrites the whole file"),
    "the row must claim edit [--file <path>] [--json] rewrites the whole file",
  );
  const root = tmpdir();
  // Seed the writer's own serialization directly: writeConfig serializes compact, and the
  // unchanged-edit case below compares against the writer's two-space form.
  fs.writeFileSync(configPath(root), writerText({ model: "m1" }));
  const replacement = path.join(tmpdir(), "replacement.json");
  fs.writeFileSync(replacement, JSON.stringify({ model: "m2" }));
  const out = await attemptAsync(() => cmdConfig(root, ["edit", "--file", replacement, "--json"]));
  assert.ok(!out.exited);
  const ack = parsedJson(out.stdout);
  assert.deepEqual(
    Object.keys(ack),
    ["command", "action", "file", "status"],
    "the edit ack carries the entry's four fields",
  );
  assert.equal(ack.command, "config");
  assert.equal(ack.action, "edit");
  assert.equal(ack.file, CONFIG_BASENAME, "the ack names the config file");
  assert.equal(ack.status, "set", "a changed replacement answers status set");
  assert.equal(
    configFileBytes(root),
    writerText({ model: "m2" }),
    "the file holds the replacement, in the writer's serialization",
  );
});

test("docs-cli-configure: edit --file of unchanged text leaves the file byte-identical", async () => {
  const row = configureRow();
  assert.ok(
    row.includes("leaves the file byte-identical when the saved text is unchanged"),
    "the row must claim edit leaves the file byte-identical when the saved text is unchanged",
  );
  const root = tmpdir();
  const seed = writerText({ model: "m1" });
  fs.writeFileSync(configPath(root), seed);
  const replacement = path.join(tmpdir(), "replacement.json");
  fs.writeFileSync(replacement, seed);
  const out = await attemptAsync(() => cmdConfig(root, ["edit", "--file", replacement, "--json"]));
  assert.ok(!out.exited);
  const ack = parsedJson(out.stdout);
  assert.equal(ack.status, "unchanged", "an unchanged replacement answers status unchanged");
  assert.equal(configFileBytes(root), seed, "the file is byte-identical");
});

test("docs-cli-configure: edit refuses malformed JSON, a non-object, and an invalid value, leaving the file untouched", async () => {
  const row = configureRow();
  assert.ok(
    row.includes(
      "refuses malformed JSON, a non-object, or an invalid value, leaving the file untouched",
    ),
    "the row must claim edit refuses malformed JSON, a non-object, or an invalid value",
  );
  const root = tmpdir();
  const seed = writerText({ model: "m1" });
  fs.writeFileSync(configPath(root), seed);
  const shapes: [string, RegExp][] = [
    ["{ not json", /is not valid JSON/],
    ["[1,2]", /must hold a JSON object/],
    ['{"maxConcurrent": "many"}', /maxConcurrent/],
  ];
  for (const [text, pattern] of shapes) {
    const replacement = path.join(tmpdir(), "replacement.json");
    fs.writeFileSync(replacement, text);
    const out = await attemptAsync(() => cmdConfig(root, ["edit", "--file", replacement]));
    assert.ok(out.exited && out.code === 1, `${text} must fail the edit`);
    assert.equal(out.stdout, "", "a refused edit prints no JSON");
    assert.match(out.stderr, pattern, `the refusal names the problem in ${text}`);
    assert.equal(configFileBytes(root), seed, `the file is untouched after ${text}`);
  }
});

test("docs-cli-configure: edit opens the file in $VISUAL/$EDITOR when no --file is given", () => {
  const row = configureRow();
  assert.ok(
    row.includes("opening it in `$VISUAL`/`$EDITOR` or taking its replacement from `--file`"),
    "the row must claim edit opens the file in $VISUAL/$EDITOR or takes --file",
  );
  // The editor run itself (the spawn, the buffer read-back, the refusals) is pinned child-level
  // by test/cli.test.ts's config-edit editor form; this case ties the row's sentence to the
  // two emitters that make it true.
  const cliSource = readSource(CLI_CONFIG_COMMANDS_TS);
  assert.match(
    cliSource,
    /editInEditor\(current, CONFIG_BASENAME/,
    "configEdit must open the current file in the editor via editInEditor",
  );
  const editorSource = readSource(EDITOR_TS);
  assert.match(
    editorSource,
    /process\.env\.VISUAL \|\| process\.env\.EDITOR/,
    "editInEditor must read $VISUAL first, then $EDITOR",
  );
});

test("docs-cli-configure: edit validates the way a load does and writes atomically", () => {
  const row = configureRow();
  assert.ok(
    row.includes("validating it the way a load does and writing it atomically"),
    "the row must claim edit validates the way a load does and writes atomically",
  );
  // loadConfig's documented two-pass validation: the raw file first, then the merged
  // candidate — replaceConfigText runs the same two passes on the replacement text.
  const source = readSource(CONFIG_WRITE_WHOLE_TS);
  assert.match(
    source,
    /validateConfig\(collapsed, CONFIG_BASENAME, true\)/,
    "replaceConfigText must run the raw pass validateConfig, as a load does",
  );
  assert.match(
    source,
    /validateConfig\(overlayDefaults\(defaultConfig\(\), collapsed\)\)/,
    "replaceConfigText must run the merged pass, as a load does",
  );
  assert.match(
    source,
    /writeJsonAtomic\(file, collapsed, true\)/,
    "replaceConfigText must write through the atomic writer",
  );
});

// --- config --diff and the Settings view's diff card ---

test("docs-cli-configure: --diff prints only the settings that differ from the defaults, naming a changed role", async () => {
  const row = configureRow();
  assert.ok(
    row.includes(
      "prints only the resolved settings that differ from the built-in defaults, naming a " +
        "changed role as `roles.<id>`",
    ),
    "the row must claim --diff prints only the non-default settings, roles named roles.<id>",
  );
  const root = tmpdir();
  writeConfig(root, {
    model: "m1",
    maxDailyCostUsd: defaultConfig().maxDailyCostUsd, // at its default: must not appear
    roles: { readme: { enabled: false } },
  });
  const out = await attemptAsync(() => cmdConfig(root, ["--diff"]));
  assert.ok(!out.exited);
  const diff = parsedJson(out.stdout);
  assert.deepEqual(
    Object.keys(diff),
    ["model", "roles.readme"],
    "only the non-default settings appear, the changed role named roles.<id>",
  );
  assert.equal(diff.model, "m1");
  assert.equal((diff["roles.readme"] as { enabled: boolean }).enabled, false);
  assert.equal("maxDailyCostUsd" in diff, false, "a default-valued setting is not printed");
});

test("docs-cli-configure: GET /api/config-diff answers the list the Changed from defaults card shows", async () => {
  const row = configureRow();
  assert.ok(
    row.includes(
      'shows the same list in its "Changed from defaults" card, read through GET ' +
        "`/api/config-diff`",
    ),
    "the row must claim the card shows the same list, read through GET /api/config-diff",
  );
  const root = tmpdir();
  writeConfig(root, {
    model: "m1",
    roles: { readme: { enabled: false } },
  });
  const { captured, data } = await captureJson((res) => handleConfigDiff(res, root));
  assert.equal(captured.status, 200);
  const entries = (data as { entries: Array<{ key: string; value: unknown }> }).entries;
  // The same list `tumwater config --diff` prints, in the same order.
  const cli = await attemptAsync(() => cmdConfig(root, ["--diff"]));
  assert.ok(!cli.exited);
  assert.deepEqual(
    entries.map((entry) => entry.key),
    Object.keys(parsedJson(cli.stdout)),
    "the route answers exactly the CLI's diff list",
  );
  assert.equal(entries[0]!.value, "m1", "the entry carries the resolved value");
  assert.equal((entries[1]!.value as { enabled: boolean }).enabled, false);
  // The route and the card's read are the ones the row names.
  const routes = readSource(GUI_ROUTES_TS);
  assert.match(routes, /"GET \/api\/config-diff"/, "gui-routes.ts must route GET /api/config-diff");
  const view = readSource(GUI_CLIENT_SETTINGS_TS);
  assert.match(view, /Changed from defaults/, "the Settings view must hold the diff card");
  assert.match(
    view,
    /getJson\("\/api\/config-diff"\)/,
    "the card must read through GET /api/config-diff",
  );
});

// --- the Settings view's curated subset and routes ---

test("docs-cli-configure: the row's curated key list agrees with EDITABLE_CONFIG_KEYS", () => {
  const row = configureRow();
  assert.ok(
    row.includes(
      "the dashboard's Settings view edits the curated subset through the same routes",
    ),
    "the row must claim the Settings view edits the curated subset through the same routes",
  );
  // The row's key list, between the routes phrase and the Agent backends parenthetical.
  const start = row.indexOf("through the same routes — ");
  const end = row.indexOf(" (the dashboard's `Agent backends");
  assert.ok(start >= 0 && end > start, "the row no longer lists the curated keys");
  const spans = row.slice(start + "through the same routes — ".length, end).match(/`[^`]+`/g) ?? [];
  const keys = spans.map((span) => span.slice(1, -1));
  assert.equal(
    new Set(keys).size,
    keys.length,
    "the row's key list names each curated key once",
  );
  assert.deepEqual(
    [...keys].sort(),
    [...EDITABLE_CONFIG_KEYS].sort(),
    "the row's curated keys are exactly EDITABLE_CONFIG_KEYS",
  );
});

test("docs-cli-configure: backends surfaces as the Agent backends (JSON) field", () => {
  const row = configureRow();
  assert.ok(
    row.includes("(the dashboard's `Agent backends (JSON)` field)"),
    "the row must claim backends is the dashboard's `Agent backends (JSON)` field",
  );
  const view = readSource(GUI_CLIENT_SETTINGS_TS);
  assert.match(
    view,
    /\["backends", "Agent backends \(JSON\)"/,
    "the Settings view must label the backends row `Agent backends (JSON)`",
  );
});

test("docs-cli-configure: the view's edits go through the config-set and config-unset routes", async () => {
  const row = configureRow();
  assert.ok(
    row.includes("edits the curated subset through the same routes"),
    "the row must claim the view edits the curated subset through the same routes",
  );
  const root = tmpdir();
  writeConfig(root, { model: "m1" });
  const set = await captureJson((res) => handleConfigSet(fakeReq(JSON.stringify({ key: "model", value: "gpt-5" })), res, root));
  assert.equal(set.captured.status, 200);
  assert.equal((readJson(configPath(root)) as { model?: string }).model, "gpt-5", "the write reached the file");
  const unset = await captureJson((res) => handleConfigUnset(fakeReq(JSON.stringify({ key: "model" })), res, root));
  assert.equal(unset.captured.status, 200);
  assert.equal("model" in (readJson(configPath(root)) as Record<string, unknown>), false, "the clear reached the file");
  // The routes the row names exist, the browser posts to them, and the handlers write through
  // the same setConfigKey/unsetConfigKey the CLI verbs use.
  const routes = readSource(GUI_ROUTES_TS);
  assert.match(routes, /"POST \/api\/config-set"/, "gui-routes.ts must route POST /api/config-set");
  assert.match(routes, /"POST \/api\/config-unset"/, "gui-routes.ts must route POST /api/config-unset");
  const view = readSource(GUI_CLIENT_SETTINGS_TS);
  assert.match(view, /postJson\("\/api\/config-set"/, "the Settings rows must post to /api/config-set");
  assert.match(view, /postJson\("\/api\/config-unset"/, "the Settings rows must post to /api/config-unset");
  const handlers = readSource(GUI_CONFIG_COMMANDS_TS);
  assert.match(
    handlers,
    /setConfigKey\(root, key, JSON\.stringify\(body\.value\)\)/,
    "handleConfigSet must write through setConfigKey, the CLI's writer",
  );
  assert.match(
    handlers,
    /unsetConfigKey\(root, key\)/,
    "handleConfigUnset must write through unsetConfigKey, the CLI's writer",
  );
});

// --- notify --test and the Settings Notify row's Send test ---

test("docs-cli-configure: notify --test runs the hook once with the synthetic event", async () => {
  const row = configureRow();
  assert.ok(
    row.includes("runs the configured notify hook once with a synthetic event"),
    "the row must claim notify --test runs the hook once with a synthetic event",
  );
  const root = tmpdir();
  const out = path.join(root, "notify-events.txt");
  writeConfig(root, { notify: `echo "$TUMWATER_EVENT_TYPE" >> ${out}` });
  const ran = await attemptAsync(() => cmdNotify(root, ["--test"]));
  assert.ok(!ran.exited, "a passing hook never fails the command");
  // The recorder appends in a spawned shell; poll so a slow host cannot race the read.
  await waitFor(() => {
    try {
      return fs.readFileSync(out, "utf8").trim() !== "";
    } catch {
      return false;
    }
  }, "the recorder file", 10_000);
  const lines = fs.readFileSync(out, "utf8").split("\n").filter((line) => line !== "");
  assert.deepEqual(
    lines,
    [NOTIFY_TEST_TYPE],
    "the hook ran exactly once, with the synthetic event type",
  );
});

test("docs-cli-configure: notify --test --json answers the row's field list with failed and the hook's code, ignoring its output", async () => {
  const row = configureRow();
  assert.ok(
    row.includes(
      'answers one `{ "command", "status", "exitCode", "timedOut" }` object instead of prose',
    ),
    "the row must claim the notify --json ack answers one object instead of prose",
  );
  assert.ok(
    row.includes("`status` `passed` or `failed`"),
    "the row must claim the notify status words `passed` or `failed`",
  );
  assert.ok(
    row.includes("`exitCode` the hook's own code"),
    "the row must claim exitCode is the hook's own code",
  );
  assert.ok(
    row.includes("and ignores the hook's own output"),
    "the row must claim the --json form ignores the hook's own output",
  );
  const fields = ackFields(row, NOTIFY_ACK_FIELDS);
  assert.deepEqual(
    fields,
    ["command", "status", "exitCode", "timedOut"],
    "the row's notify ack field list is the one the case measures",
  );
  const root = tmpdir();
  writeConfig(root, { notify: "echo noisy; exit 3" });
  const prevExitCode = process.exitCode;
  try {
    const ran = await attemptAsync(() => cmdNotify(root, ["--test", "--json"]));
    assert.ok(!ran.exited, "the --json ack is not a fail() path");
    const ack = parsedJson(ran.stdout);
    assert.deepEqual(Object.keys(ack), fields, "the ack carries exactly the row's fields");
    assert.equal(ack.status, "failed");
    assert.equal(ack.exitCode, 3, "exitCode is the hook's own code");
    assert.equal(ack.timedOut, false);
    assert.doesNotMatch(ran.stdout, /noisy/, "the hook's own output is ignored under --json");
  } finally {
    process.exitCode = prevExitCode;
  }
});

test("docs-cli-configure: notify --test --json of a passing hook answers passed", async () => {
  const row = configureRow();
  assert.ok(
    row.includes("`status` `passed` or `failed`"),
    "the row must claim the notify status words `passed` or `failed`",
  );
  const fields = ackFields(row, NOTIFY_ACK_FIELDS);
  const root = tmpdir();
  writeConfig(root, { notify: "exit 0" });
  const ran = await attemptAsync(() => cmdNotify(root, ["--test", "--json"]));
  assert.ok(!ran.exited);
  const ack = parsedJson(ran.stdout);
  assert.deepEqual(Object.keys(ack), fields);
  assert.equal(ack.status, "passed");
  assert.equal(ack.exitCode, 0);
  assert.equal(ack.timedOut, false);
});

test("docs-cli-configure: the notify timeout answers a null exitCode and sets timedOut", () => {
  const row = configureRow();
  assert.ok(
    row.includes("`null` on a timeout, which sets `timedOut`"),
    "the row must claim a timeout answers a null exitCode and sets timedOut",
  );
  // The behavior (a killed hook reported as failed with a null exit code) is pinned by
  // test/notify-test.test.ts's timeout case at the production 10 s bound; this case ties the
  // row's sentence to the two emitter branches that produce the ack's timeout shape.
  const source = readSource(NOTIFY_TEST_TS);
  assert.match(
    source,
    /exitCode: null,\s*timedOut: true/,
    "testNotifyHook's timeout branch must answer a null exitCode and timedOut",
  );
  assert.match(
    source,
    /exitCode: outcome\.exitCode, timedOut: outcome\.timedOut/,
    "cmdNotify's --json ack must pass the outcome's exitCode and timedOut through",
  );
});

test("docs-cli-configure: a missing notify setting fails with the same wording and no JSON", async () => {
  const row = configureRow();
  assert.ok(
    row.includes("a missing `notify` setting still fails with the same wording and no JSON"),
    "the row must claim a missing notify setting fails with the same wording and no JSON",
  );
  const root = tmpdir();
  writeConfig(root, { model: "m1" }); // a valid config with no notify setting
  const plain = await attemptAsync(() => cmdNotify(root, ["--test"]));
  const json = await attemptAsync(() => cmdNotify(root, ["--test", "--json"]));
  assert.ok(plain.exited && plain.code === 1);
  assert.ok(json.exited && json.code === 1);
  assert.equal(json.stderr, plain.stderr, "the --json form fails with the same wording");
  assert.equal(json.stdout, "", "the failed --json form prints no JSON");
  assert.equal(plain.stdout, "");
  assert.match(json.stderr, /notify is not configured/, "the wording names the missing setting");
});

test("docs-cli-configure: the Settings Notify row's Send test runs the same test", async () => {
  const row = configureRow();
  assert.ok(
    row.includes(
      'the dashboard\'s Settings view runs the same test from its Notify hook row, "Send test"',
    ),
    "the row must claim the Settings view runs the same test from its Notify row",
  );
  const configured = tmpdir();
  writeConfig(configured, { notify: "exit 0" });
  const ran = await captureJson((res) => handleNotifyTest(fakeReq("{}"), res, configured));
  assert.equal(ran.captured.status, 200);
  const ranData = ran.data as { ok: boolean; passed: boolean };
  assert.equal(ranData.ok, true);
  assert.equal(ranData.passed, true, "a passing hook answers passed");
  const bare = tmpdir();
  writeConfig(bare, { model: "m1" });
  const missing = await captureJson((res) => handleNotifyTest(fakeReq("{}"), res, bare));
  assert.equal(missing.captured.status, 409);
  assert.equal(
    (missing.data as { error: string }).error,
    "notify is not configured (set `notify` in tumwater.json)",
    "the missing-hook refusal carries the CLI's own wording",
  );
  // The route, the Notify row's button, and the shared testNotifyHook both surfaces run.
  const routes = readSource(GUI_ROUTES_TS);
  assert.match(routes, /"POST \/api\/notify-test"/, "gui-routes.ts must route POST /api/notify-test");
  const handlers = readSource(GUI_CONFIG_COMMANDS_TS);
  assert.match(
    handlers,
    /testNotifyHook\(root, "ignore"\)/,
    "handleNotifyTest must run testNotifyHook, the same test the CLI runs",
  );
  const cliSource = readSource(NOTIFY_TEST_TS);
  assert.match(
    cliSource,
    /testNotifyHook\(root, json \? "ignore" : undefined\)/,
    "cmdNotify must run the same testNotifyHook",
  );
  const view = readSource(GUI_CLIENT_SETTINGS_TS);
  assert.match(view, /data-action='notify-test'/, "the Notify row must carry the Send test button");
  assert.match(view, /Send test/, "the button must be labeled Send test");
  assert.match(
    view,
    /postJson\("\/api\/notify-test"/,
    "the Send test button must post to /api/notify-test",
  );
});
