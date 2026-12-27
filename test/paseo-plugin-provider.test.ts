/** The SDK shell half of the plugin's provider registration (plans/paseo-plugin.md "Setup"):
 * `buildTumwaterProvider`, `inspectTumwater` and `checkTumwaterForUpdates` in server/provider.ts —
 * the module that binds the Paseo SDK's `execCommand` and `runAcpProvider` into the pure version
 * logic in shared/provider-update.ts. That pure half is driven with an injected runner in
 * paseo-plugin-provider-update.test.ts, and index.server.ts only calls `buildTumwaterProvider()`,
 * so no test executes the shell: a binding that ran the wrong program, dropped the timeout or the
 * args, misread the installation context, or wired a wrong install URL would pass both. This file
 * loads the shell through the plugin-source helper with a fake SDK — `execCommand` and
 * `runAcpProvider` record the call and answer the canned result — the way the tumwater-cli shell
 * test (paseo-plugin-tumwater-cli.test.ts) does. The argv and the registration's shape are the
 * wire contract Paseo's provider list and install section read. */

import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { loadPluginSource, pluginSchemaSkip } from "./helpers/plugin-schema-source.js";

/** The loaded shell's exports, typed by hand the way the schema-source tests type theirs. */
interface LoadedProvider {
  TUMWATER_INSTALL_URL: string;
  buildTumwaterProvider(): ProviderRegistration;
}

/** The registration shape the shell assembles, typed as the tests read it: the ACP provider's own
 * fields plus the installation section Paseo shows. */
interface ProviderRegistration {
  installation: {
    installUrl: string;
    updateUrl: string;
    inspect(context: unknown): Promise<unknown>;
    checkForUpdates(context: { installedVersion?: string }): Promise<unknown>;
    update?: unknown;
  };
  [key: string]: unknown;
}

/** The recording fake SDK's shape, typed as the tests read it. */
interface FakeSdkView {
  resetFakeSdk(): void;
  setReply(stdout: string): void;
  fakeSdkCalls: { command: string; argv: string[]; options: { timeout: number } }[];
  acpCalls: Record<string, unknown>[];
}

/** The fake SDK: the two server APIs the shell imports as values — `execCommand` (records the call,
 * resolves the canned stdout) and `runAcpProvider` (records the config, returns a sentinel) — plus
 * the state helpers. They ride a trailing export list, the way the tumwater-cli test's fake does,
 * so the unused-export scan reads no declaration here. Both SDK specifiers resolve to this one
 * module; each importer reads only the names it imports. */
const FAKE_SDK_SOURCE = `
const fakeSdkCalls = [];
const acpCalls = [];
let reply = { stdout: "{}" };
async function execCommand(command, argv, options) {
  fakeSdkCalls.push({ command, argv: [...argv], options: { ...options } });
  return reply;
}
function runAcpProvider(config) {
  acpCalls.push(config);
  return { __acpProvider: true };
}
function resetFakeSdk() {
  fakeSdkCalls.length = 0;
  acpCalls.length = 0;
  reply = { stdout: "{}" };
}
function setReply(stdout) { reply = { stdout }; }
export { execCommand, runAcpProvider, resetFakeSdk, setReply, fakeSdkCalls, acpCalls };
`;

const FAKE_SDK_URL = `data:text/javascript;charset=utf-8,${encodeURIComponent(FAKE_SDK_SOURCE)}`;

// Registered after the helper's hook (the helper is imported above, so its hook is registered
// first and node runs the last-registered hook first): this one short-circuits the two SDK server
// entries the shell imports as values to the fake and defers everything else — including the bare
// `@getpaseo/plugin` and `zod` the shared card modules import — to the helper's resolve hook.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@getpaseo/plugin/server" || specifier === "@getpaseo/plugin/server/acp")
      return { url: FAKE_SDK_URL, format: "module", shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const provider = await loadPluginSource<LoadedProvider>("server/provider.ts");
const fakeSdk = (await import(FAKE_SDK_URL)) as FakeSdkView;

test("buildTumwaterProvider registers the tumwater ACP provider with the README install section", { skip: pluginSchemaSkip }, () => {
  fakeSdk.resetFakeSdk();
  const registration = provider?.buildTumwaterProvider();
  // The SDK's runAcpProvider got the tumwater ACP config: the program Paseo runs is `tumwater acp`.
  assert.equal(fakeSdk.acpCalls.length, 1);
  const config = fakeSdk.acpCalls[0];
  assert.equal(config?.["id"], "tumwater");
  assert.equal(config?.["label"], "Tumwater");
  assert.deepEqual(config?.["command"], ["tumwater", "acp"]);
  assert.equal(config?.["icon"], "assets/provider.svg");
  assert.equal(Array.isArray(config?.["transformers"]) && (config?.["transformers"] as unknown[]).length, 3);
  // The registration spreads the ACP provider and adds the installation section on top.
  assert.equal(registration?.["__acpProvider"], true);
  const installation = registration?.installation;
  assert.ok(installation, "the registration carries an installation section");
  // Both install links point at the README's Install section, and the plugin never installs
  // software, so there is no `update` member.
  assert.equal(installation?.installUrl, provider?.TUMWATER_INSTALL_URL);
  assert.equal(installation?.updateUrl, provider?.TUMWATER_INSTALL_URL);
  assert.equal(typeof installation?.inspect, "function");
  assert.equal(typeof installation?.checkForUpdates, "function");
  assert.ok(!("update" in (installation as object)), "the installation has no update member");
  // The install URL is the contract Paseo shows: the README's Install anchor on GitHub.
  assert.equal(provider?.TUMWATER_INSTALL_URL, "https://github.com/znation/tumwater#install");
});

test("the early-config transformer handles changes before a session's first snapshot and passes later ones", { skip: pluginSchemaSkip }, async () => {
  fakeSdk.resetFakeSdk();
  provider?.buildTumwaterProvider();
  const transformers = fakeSdk.acpCalls[0]?.["transformers"] as {
    config?(state: unknown, context: { sessionId: string }): unknown;
    configure?(change: unknown, context: { sessionId: string }): Promise<string>;
  }[];
  const early = transformers[2];
  assert.ok(early?.config && early.configure, "the third transformer supplies config and configure hooks");
  assert.equal(await early.configure({ target: "mode", value: "stopped" }, { sessionId: "session-1" }), "handled");
  assert.equal(await early.configure({ target: "model", value: "m" }, { sessionId: "session-1" }), "handled");
  const state = { mode: "running" };
  assert.equal(early.config(state, { sessionId: "session-1" }), state);
  assert.equal(await early.configure({ target: "mode", value: "running" }, { sessionId: "session-1" }), "pass");
  assert.equal(await early.configure({ target: "mode", value: "paused" }, { sessionId: "session-2" }), "handled");
});

test("the provider's inspect runs tumwater --version through the SDK and reports the installed version", { skip: pluginSchemaSkip }, async () => {
  fakeSdk.resetFakeSdk();
  fakeSdk.setReply("0.20.1\n");
  const registration = provider?.buildTumwaterProvider();
  const inspection = await registration?.installation.inspect({});
  // The version runner binds the SDK's execCommand: `tumwater --version` with a 20s timeout, and
  // the answer's stdout trims to the installed version.
  assert.deepEqual(fakeSdk.fakeSdkCalls, [
    { command: "tumwater", argv: ["--version"], options: { timeout: 20_000 } },
  ]);
  assert.deepEqual(inspection, { status: "installed", version: "0.20.1" });
});

test("the provider's checkForUpdates asks npm for the newest version and compares it to the installed one", { skip: pluginSchemaSkip }, async () => {
  fakeSdk.resetFakeSdk();
  // `npm view tumwater version --json` answers the newest version as a JSON string.
  fakeSdk.setReply('"0.21.0"');
  const registration = provider?.buildTumwaterProvider();
  const check = await registration?.installation.checkForUpdates({ installedVersion: "0.20.1" });
  // The runner binds the SDK's execCommand with a 30s timeout; 0.21.0 is newer than 0.20.1, so an
  // update is available naming the newest version.
  assert.deepEqual(fakeSdk.fakeSdkCalls, [
    { command: "npm", argv: ["view", "tumwater", "version", "--json"], options: { timeout: 30_000 } },
  ]);
  assert.deepEqual(check, { status: "available", versions: ["0.21.0"] });
});
