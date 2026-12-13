import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EXAMPLE_CONFIG_BASENAME, exampleConfigPath } from "../src/paths.js";
import { CONFIG_USAGE } from "../src/cli/cli-config-commands.js";
import { EVENT_TYPE_LABELS } from "../src/events/event-labels.js";
import { buildStandingAlerts } from "../src/ui/team-alert-standings.js";
import { GUI_CLIENT_ROLES_JS } from "../src/ui/gui/gui-client-roles.js";
import { TOP_LEVEL_KEYS } from "../src/config/config-schema.js";
import { resolveBackendBin, backendBinConfigKey } from "../src/agent/backend-bin.js";
import { piBackend } from "../src/pi/pi-backend.js";
import { claudeBackend } from "../src/agent/claude/claude-backend.js";
import { codexBackend } from "../src/agent/codex/codex-backend.js";
import { opencodeBackend } from "../src/agent/opencode/opencode-backend.js";
import { newLiveConfigReload } from "../src/orchestrator/config-live.js";
import { readEvents } from "../src/events/event-read.js";
import { defaultConfig } from "../src/config/config.js";
import { setConfigKey } from "../src/config/config-write.js";
import { replaceConfigText } from "../src/config/config-write-whole.js";
import { configStateForStatus } from "../src/status/status-polls.js";
import { POLL_MS } from "../src/orchestrator/orchestrator.js";
import { makeRepo, tmpdir, writeConfig } from "./fixtures/repo-fixtures.js";
import { repoRoot } from "./helpers/repo-root.js";
import { makeRoleRunner } from "./fixtures/runner-fixtures.js";
import { Semaphore } from "../src/concurrency/semaphore.js";
import type { TumwaterConfig } from "../src/config/config-schema.js";
import { quotedClaim } from "./helpers/doc-claims.js";

/** docs/how-it-works.md's "Configuration" section — the guard that keeps the section's quoted
 * event name, CLI verb wording, example-file name, standing alert key, status field, dashboard
 * tag, shared write path, backend resolution order, and apply figure from drifting from the code
 * that emits them. Names are extracted from the section text and matched against the constants
 * and builders the surfaces read; the apply figure is matched against the orchestrator's poll
 * interval (POLL_MS), the one mechanism that implements it — the live reloader is polled once
 * per scheduler cycle, so an edit is applied on the next poll, within POLL_MS. */

const DOC = fileURLToPath(new URL("../../docs/how-it-works.md", import.meta.url));

/** The section between `## Configuration` and the next `##` heading, whitespace-collapsed so
 * a wrapped sentence still matches one regex; a moved heading fails the file, not silently. */
function sectionText(): string {
  const doc = fs.readFileSync(DOC, "utf8");
  const start = doc.indexOf("## Configuration");
  assert.ok(start >= 0, "docs/how-it-works.md no longer has a `## Configuration` heading");
  const next = doc.indexOf("\n## ", start + 5);
  assert.ok(next > start, "the Configuration section runs to the end of the file — no next heading");
  const section = doc.slice(start, next).replace(/\s+/g, " ");
  assert.ok(section.length > 200, "the Configuration section is nearly empty — the slice looks wrong");
  return section;
}

const ALL_BACKENDS = [piBackend, claudeBackend, codexBackend, opencodeBackend];

test("the section's `config_changed` claim names the event the live reloader emits and labels", () => {
  const section = sectionText();
  const claimed = quotedClaim(section, "docs configuration: the config_changed event claim", /log(?:s|ged)? a `([^`]+)` event/)[1];
  assert.ok(claimed, "the config_changed claim no longer matches");
  // The label map is the union-keyed home: a renamed event type renames its key here and the
  // section's quoted name stops matching.
  assert.ok(
    Object.hasOwn(EVENT_TYPE_LABELS, claimed),
    `event-labels.ts no longer labels "${claimed}", which the section still quotes as the logged event`,
  );
  // And the emitter: the live reloader is the one site that logs it, with the changed keys.
  const liveSrc = fs.readFileSync(fileURLToPath(new URL("../../src/orchestrator/config-live.ts", import.meta.url)), "utf8");
  assert.ok(
    liveSrc.includes(`type: "${claimed}"`),
    `config-live.ts no longer emits type "${claimed}", which the section still says each edit logs`,
  );
});

test("the section's config verb claims match CONFIG_USAGE's wording, verbs, and flags", () => {
  const section = sectionText();
  // The four verbs the section quotes, in the order the section introduces them.
  for (const verb of ["get", "set", "unset", "edit"]) {
    assert.ok(
      section.includes(`tumwater config ${verb}`),
      `the section no longer quotes the \`tumwater config ${verb}\` verb the entry pinned`,
    );
    assert.ok(
      new RegExp(`\\b${verb}\\b`).test(CONFIG_USAGE),
      `CONFIG_USAGE no longer carries the \`${verb}\` verb the section still documents`,
    );
  }
  // The editor env vars and the --file flag the section quotes for `edit`.
  assert.ok(section.includes("`$VISUAL`/`$EDITOR`"), "the section no longer quotes `$VISUAL`/`$EDITOR`");
  assert.ok(CONFIG_USAGE.includes("$VISUAL/$EDITOR"), "CONFIG_USAGE no longer names $VISUAL/$EDITOR");
  assert.ok(section.includes("`--file <path>`"), "the section no longer quotes `--file <path>`");
  assert.ok(CONFIG_USAGE.includes("--file <path>"), "CONFIG_USAGE no longer names --file <path>");
  // The verbs are wired to the shared writers: the CLI imports set/unset from config-write.js
  // and the whole-file writer from config-write-whole.js, and `edit` opens the editor.
  const cliSrc = fs.readFileSync(fileURLToPath(new URL("../../src/cli/cli-config-commands.ts", import.meta.url)), "utf8");
  assert.ok(cliSrc.includes('from "../config/config-write.js"'), "cli-config-commands.ts no longer imports the keyed writers");
  assert.ok(cliSrc.includes('from "../config/config-write-whole.js"'), "cli-config-commands.ts no longer imports the whole-file writer");
  assert.ok(cliSrc.includes("editInEditor"), "cli-config-commands.ts no longer opens the editor for `config edit`");
  const editorSrc = fs.readFileSync(fileURLToPath(new URL("../../src/editor.ts", import.meta.url)), "utf8");
  assert.ok(editorSrc.includes("process.env.VISUAL || process.env.EDITOR"), "editor.ts no longer reads $VISUAL then $EDITOR");
});

test("the section's example-file claim is EXAMPLE_CONFIG_BASENAME, which init seeds from", () => {
  const section = sectionText();
  const claimed = quotedClaim(section, "docs configuration: the example-file claim", /tracked `([^`]+)`/)[1];
  assert.ok(claimed, "the example-file claim no longer matches");
  assert.equal(claimed, EXAMPLE_CONFIG_BASENAME, `paths.ts names ${EXAMPLE_CONFIG_BASENAME}, not the ${claimed} the doc quotes`);
  // The seeding concern reads the template through exampleConfigPath, which joins that basename.
  const exampleSrc = fs.readFileSync(fileURLToPath(new URL("../../src/config/config-example.ts", import.meta.url)), "utf8");
  assert.ok(exampleSrc.includes("exampleConfigPath"), "config-example.ts no longer seeds through exampleConfigPath");
  assert.ok(exampleConfigPath("/repo").endsWith(EXAMPLE_CONFIG_BASENAME), "exampleConfigPath no longer ends with the example basename");
  // The template the section calls tracked really ships at the repo root.
  assert.ok(fs.existsSync(exampleConfigPath(repoRoot(fileURLToPath(import.meta.url)))), `the tracked ${claimed} is missing from the repo root`);
  // The seeded file itself is untracked, as the section says: the ignore rule covers it.
  const ignore = fs.readFileSync(fileURLToPath(new URL("../../.gitignore", import.meta.url)), "utf8");
  assert.ok(/^tumwater\.json/m.test(ignore), ".gitignore no longer ignores tumwater.json, which the section calls untracked");
});

test("the section's config-problem alert and configProblem field are raised together", () => {
  const section = sectionText();
  const alertKey = quotedClaim(section, "docs configuration: the config-problem alert claim", /standing amber `([^`]+)` alert/)[1];
  const field = quotedClaim(section, "docs configuration: the configProblem field claim", /status `([^`]+)` field/)[1];
  assert.ok(alertKey && field, "the alert/field claims no longer match");
  // The standing builder raises the alert off the snapshot field: one trigger, one render.
  // (The literal field name is a compile-time pin: renaming it in status-types.ts breaks this
  // file's typecheck; the doc-name pin below breaks when the doc and code disagree.)
  const root = tmpdir();
  const alerts = buildStandingAlerts({ snap: { configProblem: "boom" }, config: defaultConfig(), root });
  const raised = alerts.find((a) => a.key === alertKey);
  assert.ok(raised, `buildStandingAlerts no longer raises the "${alertKey}" alert off the configProblem field`);
  assert.equal(raised.tone, "amber", `the ${alertKey} alert is no longer amber, which the section promises`);
  assert.ok(raised.detail.includes("boom"), `the ${alertKey} alert no longer renders the configProblem text`);
  // The doc's field name is the one status-types.ts declares and status-payload.ts carries.
  assert.equal(field, "configProblem", "the section no longer quotes the configProblem field name");
  const typesSrc = fs.readFileSync(fileURLToPath(new URL("../../src/status/status-types.ts", import.meta.url)), "utf8");
  assert.ok(typesSrc.includes(`${field}?: string;`), `status-types.ts no longer declares the ${field} field`);
  const payloadSrc = fs.readFileSync(fileURLToPath(new URL("../../src/ui/status-payload.ts", import.meta.url)), "utf8");
  assert.ok(payloadSrc.includes(field), `status-payload.ts no longer carries ${field} into the payload`);
});

test("the section's custom-tag claim is the dashboard's tag span, over a real config key", () => {
  const section = sectionText();
  const tag = quotedClaim(section, "docs configuration: the custom tag claim", /marks them with a `([^`]+)` tag/)[1];
  const key = quotedClaim(section, "docs configuration: the customRoles key claim", /add `([^`]+)` entries/)[1];
  assert.ok(tag && key, "the tag/key claims no longer match");
  assert.ok(
    GUI_CLIENT_ROLES_JS.includes(`class='tag' title='A custom role from tumwater.json'>${tag}<`),
    `gui-client-roles.ts no longer renders the "${tag}" tag the section promises`,
  );
  assert.ok((TOP_LEVEL_KEYS as readonly string[]).includes(key), `config-schema.ts no longer lists ${key} as a top-level key`);
});

test("every config write the section names shares the lock, validation, and atomic write", () => {
  const section = sectionText();
  assert.ok(section.includes("same lock, validation, and atomic write"), "the section no longer promises the shared write path");
  // The shared idiom: one locked load → mutate → validate → atomic-write home.
  const coreSrc = fs.readFileSync(fileURLToPath(new URL("../../src/config/config-write-core.ts", import.meta.url)), "utf8");
  assert.ok(coreSrc.includes("withConfigLock"), "config-write-core.ts no longer provides the shared lock");
  assert.ok(coreSrc.includes("validateConfig"), "config-write-core.ts no longer validates the merged candidate");
  assert.ok(coreSrc.includes("writeJsonAtomic"), "config-write-core.ts no longer writes atomically");
  // The keyed verbs (set/unset) route through it, and the whole-file writer locks + validates too.
  const keyedSrc = fs.readFileSync(fileURLToPath(new URL("../../src/config/config-write.ts", import.meta.url)), "utf8");
  assert.ok(keyedSrc.includes("writeConfigMutation"), "config-write.ts no longer routes set/unset through the shared write idiom");
  const wholeSrc = fs.readFileSync(fileURLToPath(new URL("../../src/config/config-write-whole.ts", import.meta.url)), "utf8");
  assert.ok(wholeSrc.includes("withConfigLock"), "config-write-whole.ts no longer takes the shared lock");
  assert.ok(wholeSrc.includes("validateConfig"), "config-write-whole.ts no longer validates before landing");
  assert.ok(wholeSrc.includes("writeJsonAtomic"), "config-write-whole.ts no longer writes atomically");
});

test("the section's backend resolution sentence matches the env → config → default chain", () => {
  const section = sectionText();
  // The order the section quotes: env override, then the config key, then the default binary.
  const order = quotedClaim(section, "docs configuration: the resolution-order claim", /resolves its own: `([^`]+)`, then `([^`]+)`/);
  assert.equal(order[1], "TUMWATER_<ID>_BIN", "the section no longer quotes the TUMWATER_<ID>_BIN env override first");
  assert.equal(order[2], "backends.<id>.bin", "the section no longer quotes backends.<id>.bin second");
  assert.ok(section.includes("legacy top-level `agentBin`"), "the section no longer quotes pi's legacy agentBin alias");
  // The config key is the legacy alias for pi and backends.<id>.bin for every other backend.
  assert.equal(backendBinConfigKey("pi"), "agentBin");
  for (const backend of ALL_BACKENDS.slice(1)) {
    assert.equal(backendBinConfigKey(backend.id), `backends.${backend.id}.bin`);
  }
  // Each backend's env var follows the TUMWATER_<ID>_BIN convention the section quotes.
  for (const backend of ALL_BACKENDS) {
    assert.equal(backend.binEnv, `TUMWATER_${backend.id.toUpperCase()}_BIN`, `${backend.id} no longer follows the env convention`);
  }
  // The chain itself: env beats config beats the PATH default (resolveBackendBin is precedence
  // only — resolvability is the preflight sites' job). The pi env name is saved so a stray
  // TUMWATER_PI_BIN on the machine cannot leak into the default-source assertion.
  const saved = process.env.TUMWATER_TEST_BIN;
  const savedPi = process.env.TUMWATER_PI_BIN;
  try {
    process.env.TUMWATER_TEST_BIN = "/env/bin";
    assert.deepEqual(resolveBackendBin({}, "pi", { binEnv: "TUMWATER_TEST_BIN", defaultBin: "pi" }), { bin: "/env/bin", source: "env" });
    delete process.env.TUMWATER_TEST_BIN;
    delete process.env.TUMWATER_PI_BIN; // the config source must win over any machine-set pi override
    assert.deepEqual(resolveBackendBin({ agentBin: "/cfg/bin" }, "pi"), { bin: "/cfg/bin", source: "config" });
    assert.deepEqual(resolveBackendBin({}, "pi"), { bin: "pi", source: "default" });
    // The section's default-binary parenthetical names every backend's default binary.
    const defaults = quotedClaim(section, "docs configuration: the default-binary claim", /default binary \(([^)]+)\)/)[1];
    assert.ok(defaults, "the default-binary parenthetical no longer matches");
    for (const backend of ALL_BACKENDS) {
      assert.ok(
        defaults.includes(`\`${backend.defaultBin}\``),
        `the section's default list (${defaults}) omits ${backend.id}'s default binary \`${backend.defaultBin}\``,
      );
    }
  } finally {
    if (saved === undefined) delete process.env.TUMWATER_TEST_BIN;
    else process.env.TUMWATER_TEST_BIN = saved;
    if (savedPi === undefined) delete process.env.TUMWATER_PI_BIN;
    else process.env.TUMWATER_PI_BIN = savedPi;
  }
});

test("the section's ~2 s apply figure is the orchestrator poll interval the reloader rides", () => {
  const section = sectionText();
  const claimed = quotedClaim(section, "docs configuration: the apply figure claim", /apply within ~(\d+) s/)[1];
  assert.ok(claimed, "the apply figure no longer matches");
  // The mechanism: the live reloader is polled once per scheduler cycle, and the cycle sleeps
  // POLL_MS between polls — so an edit is applied on the next poll, within POLL_MS of the edit.
  assert.equal(
    Number(claimed),
    POLL_MS / 1000,
    `the section promises ~${claimed} s, but the orchestrator polls every ${POLL_MS} ms — the figure has drifted`,
  );
});

test("a live edit is applied on the next poll and logs one config_changed naming the keys", () => {
  // The section's behavior promise, end to end over the real reloader: a written edit is live
  // after one poll and logs exactly one config_changed event naming the changed keys.
  const root = makeRepo();
  const config = defaultConfig();
  writeConfig(root, config);
  const runners = [makeRoleRunner(root, "improve", config)];
  const live = newLiveConfigReload({
    root,
    config,
    mainBranch: "main",
    runnerSignal: new AbortController().signal,
    runners,
    semaphore: new Semaphore(1),
  });
  live.poll(); // baseline: the first poll of an unchanged file logs nothing.
  const edited = JSON.parse(JSON.stringify(config)) as TumwaterConfig;
  edited.provider = "another-provider";
  writeConfig(root, edited);
  const applied = live.poll();
  assert.equal(applied.provider, "another-provider", "the edit is not live after one poll");
  assert.equal(runners[0]?.config.provider, "another-provider", "the runner did not pick up the live config");
  const logged = readEvents(root).filter((e) => e.type === "config_changed") as { keys?: string[] }[];
  assert.equal(logged.length, 1, `expected exactly one config_changed, got ${logged.length}`);
  assert.deepEqual(logged[0]?.keys, ["provider"], "config_changed does not name the changed key");
});

test("a bad bulk edit is refused the way a load is, leaving the file untouched", () => {
  // The section's "even a bulk multi-key edit is validated the way a load does before it lands":
  // replaceConfigText refuses invalid bytes, and a type-invalid keyed write fails validation and
  // leaves the file byte-identical.
  const root = tmpdir();
  writeConfig(root, { provider: "p" });
  const before = fs.readFileSync(path.join(root, "tumwater.json"), "utf8");
  const bad = replaceConfigText(root, "{ not json");
  assert.equal(bad.ok, false, "replaceConfigText accepted invalid JSON");
  assert.equal(fs.readFileSync(path.join(root, "tumwater.json"), "utf8"), before, "a refused bulk edit changed the file");
  const invalid = setConfigKey(root, "maxDailyCostUsd", '"20"');
  assert.equal(invalid.ok, false, "setConfigKey accepted a string where a number is required");
  assert.equal(fs.readFileSync(path.join(root, "tumwater.json"), "utf8"), before, "a failed keyed write changed the file");
});

test("a broken or missing tumwater.json keeps the last good config and carries the problem text", () => {
  // The section's broken/missing promise: the status surface keeps the last known-good config and
  // carries the load error (or the missing-file sentence) as the configProblem field the
  // config-problem alert renders.
  const root = tmpdir();
  writeConfig(root, { provider: "kept" });
  assert.equal(configStateForStatus(root).config.provider, "kept");
  fs.writeFileSync(path.join(root, "tumwater.json"), "{ not json");
  const broken = configStateForStatus(root);
  assert.equal(broken.config.provider, "kept", "a broken file did not keep the last known-good config");
  assert.ok(broken.problem, "a broken file carries no problem text for the configProblem field");
  fs.rmSync(path.join(root, "tumwater.json"));
  const missing = configStateForStatus(root);
  assert.equal(missing.config.provider, "kept", "a missing file did not keep the last known-good config");
  assert.match(missing.problem ?? "", /missing/, "the missing-file problem is not the sentence the section promises");
});
