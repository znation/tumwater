/** test/cli-paseo-set-model.test.ts — `tumwater paseo set-model`: a pick sets `model.default` to
 * `{ backend, model, thinking? }` so configForRole reads the picked backend, model and thinking
 * for a default-tier role; `small`, `strong` and the file's other keys stay; a refusal writes
 * nothing and answers its message; a bad `--contract` or a missing flag is the usage error. The
 * CLI is spawned like the other paseo tests, and the expected values are the pick's own inputs. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { cli } from "./helpers/cli-harness.js";
import { tmpdir, initializedRepo } from "./fixtures/repo-fixtures.js";
import { loadConfig } from "../src/config/config.js";
import { configForRole } from "../src/config/config-views.js";
import { configPath } from "../src/paths.js";

/** Write `body` as the checkout's tumwater.json, as the file the picker's writer reads. */
function writeConfigFile(root: string, body: unknown): void {
  fs.writeFileSync(configPath(root), JSON.stringify(body, null, 2) + "\n");
}

/** Run `set-model` for one pick in `root` and return the spawned CLI result. */
function setModel(root: string, backend: string, model: string, thinking?: string) {
  const args = ["paseo", "set-model", "--contract", "1", "--cwd", root, "--backend", backend, "--model", model];
  if (thinking !== undefined) args.push("--thinking", thinking);
  return cli(root, ...args);
}

/** Each backend's pick, with what configForRole must read back. pi takes a
 * `provider/id` selector, so the provider is the text before the first slash and the model id
 * the rest; claude, codex and opencode take the id as written. */
const BACKENDS: ReadonlyArray<{
  backend: string;
  model: string;
  provider: string | undefined;
  modelId: string;
}> = [
  { backend: "pi", model: "huggingface/zai-org/GLM-5.3-Flash:together", provider: "huggingface", modelId: "zai-org/GLM-5.3-Flash:together" },
  { backend: "claude", model: "claude-opus-5-6", provider: undefined, modelId: "claude-opus-5-6" },
  { backend: "codex", model: "gpt-5.4", provider: undefined, modelId: "gpt-5.4" },
  { backend: "opencode", model: "anthropic/claude-sonnet-5-6", provider: undefined, modelId: "anthropic/claude-sonnet-5-6" },
];

for (const { backend, model, provider, modelId } of BACKENDS) {
  test(`set-model ${backend}: configForRole reads the pick for a default-tier role`, async () => {
    const root = await initializedRepo();
    writeConfigFile(root, { model: "huggingface/a/b:off" });
    const res = await setModel(root, backend, model, "high");
    assert.equal(res.code, 0);
    assert.equal(JSON.parse(res.stdout).ok, true);
    const resolved = configForRole(loadConfig(root), "plan");
    assert.equal(resolved.agent, backend);
    assert.equal(resolved.provider, provider);
    assert.equal(resolved.model, modelId);
    assert.equal(resolved.thinking, "high");
  });
}

test("set-model over a map keeps small and strong and replaces only default", async () => {
  const root = await initializedRepo();
  const small = { backend: "claude", model: "claude-haiku-5-5" };
  const strong = "huggingface/zai-org/GLM-5.3-Flash:together:low";
  writeConfigFile(root, { model: { small, default: "huggingface/a/b", strong } });
  const res = await setModel(root, "codex", "gpt-5.4");
  assert.equal(res.code, 0);
  const raw = JSON.parse(fs.readFileSync(configPath(root), "utf8")) as { model: Record<string, unknown> };
  assert.deepEqual(raw.model.small, small);
  assert.equal(raw.model.strong, strong);
  assert.deepEqual(raw.model.default, { backend: "codex", model: "gpt-5.4" });
});

test("set-model with no --thinking drops the thinking the old default held", async () => {
  const root = await initializedRepo();
  writeConfigFile(root, { model: { default: { backend: "claude", model: "claude-opus-5-6", thinking: "max" } } });
  const res = await setModel(root, "claude", "claude-opus-5-6");
  assert.equal(res.code, 0);
  const raw = JSON.parse(fs.readFileSync(configPath(root), "utf8")) as { model: { default: object } };
  assert.deepEqual(raw.model.default, { backend: "claude", model: "claude-opus-5-6" });
});

test("set-model with no model key at all writes the default tier", async () => {
  const root = await initializedRepo();
  writeConfigFile(root, {});
  const res = await setModel(root, "opencode", "anthropic/claude-sonnet-5-6", "low");
  assert.equal(res.code, 0);
  const resolved = configForRole(loadConfig(root), "plan");
  assert.equal(resolved.agent, "opencode");
  assert.equal(resolved.model, "anthropic/claude-sonnet-5-6");
  assert.equal(resolved.thinking, "low");
});

test("a refused pick writes nothing and answers the validator's message", async () => {
  const root = await initializedRepo();
  writeConfigFile(root, { model: "huggingface/a/b:off" });
  const before = fs.readFileSync(configPath(root));
  const unknownBackend = await setModel(root, "nosuch", "m1");
  assert.equal(unknownBackend.code, 0);
  const refusal = JSON.parse(unknownBackend.stdout) as { ok: boolean; message: string };
  assert.equal(refusal.ok, false);
  assert.match(refusal.message, /nosuch/);
  const badThinking = await setModel(root, "claude", "claude-opus-5-6", "ultra");
  assert.equal((JSON.parse(badThinking.stdout) as { ok: boolean }).ok, false);
  assert.deepEqual(fs.readFileSync(configPath(root)), before);
});

test("a legacy top-level provider refuses the pick and leaves the file byte-identical", async () => {
  const root = await initializedRepo();
  writeConfigFile(root, { provider: "huggingface", model: "a/b" });
  const before = fs.readFileSync(configPath(root));
  const res = await setModel(root, "claude", "claude-opus-5-6");
  assert.equal((JSON.parse(res.stdout) as { ok: boolean }).ok, false);
  assert.deepEqual(fs.readFileSync(configPath(root)), before);
});

test("a missing --model exits 2 with the usage error and writes nothing", async () => {
  const root = await initializedRepo();
  writeConfigFile(root, { model: "huggingface/a/b:off" });
  const before = fs.readFileSync(configPath(root));
  const res = await cli(root, "paseo", "set-model", "--contract", "1", "--cwd", root, "--backend", "claude");
  assert.equal(res.code, 2);
  assert.match(JSON.parse(res.stdout).message, /set-model needs --model/);
  assert.deepEqual(fs.readFileSync(configPath(root)), before);
});

test("a wrong --contract exits 2 with the contract error document", async () => {
  const root = await initializedRepo();
  const res = await cli(root, "paseo", "set-model", "--contract", "2", "--cwd", root, "--backend", "claude", "--model", "m");
  assert.equal(res.code, 2);
  assert.equal(JSON.parse(res.stdout).contract !== undefined, true);
});

test("set-model outside a git checkout answers ok: false and writes nothing", async () => {
  const plain = tmpdir("paseo-setmodel-plain-");
  const res = await setModel(plain, "claude", "claude-opus-5-6");
  const value = JSON.parse(res.stdout) as { ok: boolean };
  assert.equal(value.ok, false);
  assert.equal(fs.existsSync(configPath(plain)), false);
});
