/** The `model` config option (Paseo model picker part 1/3, src/acp/acp-model-option.ts): the
 * default tier's model as Paseo's picker names it. Pinned here: the value and name for a string
 * model, a tier map, a tier entry with its own backend, a non-pi team, and pi's saved default;
 * the option's absence when no model can be named or no tumwater.json exists; the session's
 * answers (session/new, set_config_option — which never writes — and the config_option_update a
 * tumwater.json edit sends). Expected values come from the config written in each test, never
 * from the code under test. pi's saved default is read from a settings file the test writes. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  THOUGHT_LEVEL_OPTION_ID,
  modelConfigOptions,
  modelName,
  currentModelValue,
} from "../src/acp/acp-model-option.js";
import type { TeamFacts } from "../src/acp/acp-session-open.js";
import { acpRepo, tmpdir } from "./fixtures/repo-fixtures.js";
import { sessionOpenServerRig, type AcpClient } from "./helpers/acp-client.js";
import { sleep } from "./helpers/wait.js";

const FACTS: TeamFacts = {
  mergeBranch: "main",
  spend: { spentUsd: 0, capUsd: 0 },
  rolesRunning: 0,
  supervisorPid: null,
  openQuestionCount: 0,
};

/** A checkout whose tumwater.json is `config`, and a pi models path beside a settings file
 * holding `piSettings` (none when undefined). */
function checkout(config: unknown, piSettings?: unknown): { root: string; modelsPath: string } {
  const root = acpRepo();
  fs.writeFileSync(path.join(root, "tumwater.json"), JSON.stringify(config));
  const piDir = tmpdir();
  const modelsPath = path.join(piDir, "models.json");
  if (piSettings !== undefined) fs.writeFileSync(path.join(piDir, "settings.json"), JSON.stringify(piSettings));
  return { root, modelsPath };
}

test("a string model names the default tier's model under its backend, value and name split at the provider", () => {
  const { root, modelsPath } = checkout({ model: "anthropic/claude-opus-5-6" });
  const [opt] = modelConfigOptions(root, modelsPath);
  assert.ok(opt);
  assert.equal(opt.id, "model");
  assert.equal(opt.category, "model");
  assert.equal(opt.currentValue, "pi:anthropic/claude-opus-5-6");
  assert.equal(opt.name, "claude-opus-5-6");
  assert.equal(opt.description, "pi:anthropic/claude-opus-5-6");
});

test("a tier map lists small and strong in the description only when they differ from default", () => {
  const { root, modelsPath } = checkout({
    model: { default: "anthropic/model-a", strong: "anthropic/model-b", small: "anthropic/model-a" },
  });
  const [opt] = modelConfigOptions(root, modelsPath);
  assert.equal(opt?.currentValue, "pi:anthropic/model-a");
  assert.equal(opt?.description, "pi:anthropic/model-a; strong: pi:anthropic/model-b");
});

test("a tier entry with its own backend names that backend's model", () => {
  const { root, modelsPath } = checkout({
    model: { default: { backend: "claude", model: "claude-opus-5-6" } },
  });
  assert.equal(modelConfigOptions(root, modelsPath)[0]?.currentValue, "claude:claude-opus-5-6");
});

test("a non-pi team that names no model still names the backend's own default", () => {
  const { root, modelsPath } = checkout({ backend: "claude" });
  const value = modelConfigOptions(root, modelsPath)[0]?.currentValue;
  assert.ok(value?.startsWith("claude:"), `expected a claude value, got ${String(value)}`);
  assert.ok((value ?? "").length > "claude:".length, "the backend's default model id is named");
});

test("a pi team that names no model shows pi's saved default and says so", () => {
  const { root, modelsPath } = checkout({}, { defaultProvider: "openai", defaultModel: "gpt-x", defaultThinkingLevel: "high" });
  const [opt] = modelConfigOptions(root, modelsPath);
  assert.equal(opt?.currentValue, "pi:openai/gpt-x");
  assert.equal(opt?.name, "gpt-x");
  assert.match(opt?.description ?? "", /pi's own saved default/);
  assert.match(opt?.description ?? "", /\(thinking high\)/);
});

test("the thought_level option carries the default tier's thinking and tumwater's levels", () => {
  const { root, modelsPath } = checkout({
    model: { default: { backend: "claude", model: "claude-opus-5-6", thinking: "high" } },
  });
  const thought = modelConfigOptions(root, modelsPath).find((o) => o.id === THOUGHT_LEVEL_OPTION_ID);
  assert.equal(thought?.category, "thought_level");
  assert.equal(thought?.currentValue, "high");
  assert.deepEqual(
    thought?.options.map((o) => o.value),
    ["off", "minimal", "low", "medium", "high", "xhigh", "max"],
  );
});

test("a default tier with no thinking names pi's built-in medium level", () => {
  const { root, modelsPath } = checkout({ model: "anthropic/claude-opus-5-6" });
  const thought = modelConfigOptions(root, modelsPath).find((o) => o.id === THOUGHT_LEVEL_OPTION_ID);
  assert.equal(thought?.currentValue, "medium");
});

test("no nameable model leaves the options out, so Paseo keeps its own label", () => {
  const { root, modelsPath } = checkout({});
  assert.deepEqual(modelConfigOptions(root, modelsPath), []);
  assert.equal(currentModelValue(root, modelsPath), undefined);
});

test("a folder without tumwater.json gets no option", () => {
  const root = tmpdir();
  assert.deepEqual(modelConfigOptions(root, path.join(root, "models.json")), []);
});

test("modelName drops the provider prefix at the first slash only", () => {
  assert.equal(modelName("anthropic/claude-x"), "claude-x");
  assert.equal(modelName("plain-id"), "plain-id");
  assert.equal(modelName("a/b/c"), "b/c");
});

// The session-level answers: the option rides session/new, a pick never writes, and a
// tumwater.json edit during the session sends the new value once.

/** The option lists of every config_option_update the client has received, in arrival order. */
function configUpdates(client: AcpClient): Array<Array<{ id: string; currentValue: string }>> {
  return client.notifications
    .map((n) => n.params as { update?: { sessionUpdate?: string; configOptions?: Array<{ id: string; currentValue: string }> } })
    .filter((p) => p.update?.sessionUpdate === "config_option_update")
    .map((p) => p.update?.configOptions ?? []);
}

test("session/new on an initialized checkout carries the model option in the model category", async () => {
  const dir = acpRepo();
  fs.writeFileSync(path.join(dir, "tumwater.json"), JSON.stringify({ model: "anthropic/claude-opus-5-6" }));
  const rig = sessionOpenServerRig({ states: [{ state: "running", root: dir, pid: 1 }], facts: FACTS });
  const result = await rig.client.request("session/new", { cwd: dir }) as {
    configOptions: Array<{ id: string; category?: string; currentValue: string }>;
  };
  const model = result.configOptions.find((o) => o.id === "model");
  assert.equal(model?.category, "model");
  assert.equal(model?.currentValue, "pi:anthropic/claude-opus-5-6");
  const thought = result.configOptions.find((o) => o.id === THOUGHT_LEVEL_OPTION_ID);
  assert.equal(thought?.category, "thought_level");
  assert.equal(thought?.currentValue, "medium");
});

test("session/new lists thought_level with the default tier's thinking", async () => {
  const dir = acpRepo();
  fs.writeFileSync(
    path.join(dir, "tumwater.json"),
    JSON.stringify({ model: { default: { backend: "claude", model: "claude-opus-5-6", thinking: "high" } } }),
  );
  const rig = sessionOpenServerRig({ states: [{ state: "running", root: dir, pid: 1 }], facts: FACTS });
  const result = await rig.client.request("session/new", { cwd: dir }) as {
    configOptions: Array<{ id: string; category?: string; currentValue: string }>;
  };
  const thought = result.configOptions.find((o) => o.id === THOUGHT_LEVEL_OPTION_ID);
  assert.equal(thought?.category, "thought_level");
  assert.equal(thought?.currentValue, "high");
});

test("set_config_option for thought_level answers the current value and writes nothing", async () => {
  const dir = acpRepo();
  const cfgPath = path.join(dir, "tumwater.json");
  fs.writeFileSync(
    cfgPath,
    JSON.stringify({ model: { default: { backend: "claude", model: "claude-opus-5-6", thinking: "high" } } }, null, 2),
  );
  const before = fs.readFileSync(cfgPath, "utf8");
  const rig = sessionOpenServerRig({ states: [{ state: "running", root: dir, pid: 1 }], facts: FACTS });
  const created = await rig.client.request("session/new", { cwd: dir }) as { sessionId: string };
  const answer = await rig.client.request("session/set_config_option", {
    sessionId: created.sessionId,
    configId: THOUGHT_LEVEL_OPTION_ID,
    value: "low",
  }) as { configOptions: Array<{ id: string; currentValue: string }> };
  assert.equal(answer.configOptions.find((o) => o.id === THOUGHT_LEVEL_OPTION_ID)?.currentValue, "high");
  assert.equal(fs.readFileSync(cfgPath, "utf8"), before);
});

test("session/new on an uninitialized checkout carries no config options at all", async () => {
  const dir = tmpdir();
  const rig = sessionOpenServerRig({ states: [{ state: "down" }], facts: FACTS });
  const result = await rig.client.request("session/new", { cwd: dir }) as { configOptions?: unknown };
  assert.equal(result.configOptions, undefined);
});

test("set_config_option for model answers the current value and leaves tumwater.json byte-identical", async () => {
  const dir = acpRepo();
  const cfgPath = path.join(dir, "tumwater.json");
  fs.writeFileSync(cfgPath, JSON.stringify({ model: "anthropic/claude-opus-5-6" }, null, 2));
  const before = fs.readFileSync(cfgPath, "utf8");
  const rig = sessionOpenServerRig({ states: [{ state: "running", root: dir, pid: 1 }], facts: FACTS });
  const created = await rig.client.request("session/new", { cwd: dir }) as { sessionId: string };
  const answer = await rig.client.request("session/set_config_option", {
    sessionId: created.sessionId,
    configId: "model",
    value: "pi:some/other-model",
  }) as { configOptions: Array<{ id: string; currentValue: string }> };
  assert.equal(answer.configOptions.find((o) => o.id === "model")?.currentValue, "pi:anthropic/claude-opus-5-6");
  assert.equal(fs.readFileSync(cfgPath, "utf8"), before);
});

test("a tumwater.json model edit during a session sends one config_option_update; an unrelated edit sends none", async () => {
  const dir = acpRepo();
  const cfgPath = path.join(dir, "tumwater.json");
  fs.writeFileSync(cfgPath, JSON.stringify({ model: "anthropic/claude-opus-5-6" }));
  const rig = sessionOpenServerRig({
    states: [{ state: "running", root: dir, pid: 1 }],
    facts: FACTS,
    feedIntervalMs: 15,
  });
  await rig.client.request("session/new", { cwd: dir });
  await sleep(40);
  // An edit that leaves the resolved model alone: the feed sends no model update.
  fs.writeFileSync(cfgPath, JSON.stringify({ model: "anthropic/claude-opus-5-6", baseBranch: "main" }));
  await sleep(80);
  assert.equal(configUpdates(rig.client).length, 0);
  // A model edit: one update carrying the new value.
  fs.writeFileSync(cfgPath, JSON.stringify({ model: "anthropic/claude-sonnet-5-6" }));
  await sleep(120);
  const updates = configUpdates(rig.client);
  assert.equal(updates.length, 1, "one update for the model edit");
  assert.equal(updates[0]?.find((o) => o.id === "model")?.currentValue, "pi:anthropic/claude-sonnet-5-6");
});
