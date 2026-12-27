/** The shell half of the model picker's save path (Paseo model picker part 2/3):
 * `createModelPickerTransformer` in paseo-plugin/server/model-lists.ts. It runs the ACP
 * transformer's `config` and `configure` hooks against a fake Paseo handle and a fake SDK
 * `execCommand`, pinning the early-or-real split, the `tumwater paseo set-model` argv, the
 * follow-up `apply(change)`, and that a refused write throws its message and applies nothing. */

import test from "node:test";
import assert from "node:assert/strict";
import { installFakeSdk, loadPluginSource, pluginSchemaSkip } from "./helpers/plugin-schema-source.js";
import { TUMWATER_CONTRACT } from "../paseo-plugin/shared/contract.js";

interface FakeHandle {
  providers: { listModels(provider: string): Promise<{ models?: unknown[] }> };
  agents: {
    ref(agentId: string): {
      current(): { cwd?: string | null } | null;
      refresh(): Promise<{ agent?: { cwd?: string | null } } | null>;
    };
  };
}

interface ConfigState {
  model?: string;
  models: unknown[];
  modes: unknown[];
  thinkingOptions: { id: string; label: string }[];
}

interface ConfigContext {
  sessionId: string;
}

interface ConfigureContext {
  sessionId: string;
  config: { read(): Promise<Record<string, unknown>>; set(id: string, value: unknown): Promise<void> };
  request: (method: string, params: unknown) => Promise<unknown>;
  catalog(): { models: unknown[]; modes: unknown[]; defaultModel?: string };
  apply(change: unknown): Promise<void>;
}

type Change =
  | { target: "model"; value: string | null }
  | { target: "thinking"; value: string | null }
  | { target: "mode"; value: string | null };

interface Transformer {
  config(state: ConfigState, context: ConfigContext): ConfigState;
  configure(change: Change, context: ConfigureContext): Promise<"handled" | "pass">;
  discover(catalog: { models: unknown[]; modes: unknown[] }): Promise<{ models: unknown[]; modes: unknown[] }>;
}

interface LoadedModelLists {
  createModelPickerTransformer(
    getHandle: () => FakeHandle | undefined,
    fetchListings?: (getHandle: () => FakeHandle | undefined) => Promise<Array<{ provider: string; models: unknown[] }>>,
  ): Transformer;
}

interface FakeSdkView {
  resetFakeSdk(): void;
  setReply(stdout: string): void;
  setFailure(error: { code?: string; message?: string; stderr?: string }): void;
  fakeSdkCalls: { command: string; argv: string[] }[];
}

const FAKE_SDK_SOURCE = `
const fakeSdkCalls = [];
let reply = { stdout: "{}" };
let failure = null;
async function execCommand(command, argv) {
  fakeSdkCalls.push({ command, argv: [...argv] });
  if (failure !== null) throw failure;
  return reply;
}
function resetFakeSdk() {
  fakeSdkCalls.length = 0;
  reply = { stdout: "{}" };
  failure = null;
}
function setReply(stdout) { reply = { stdout }; }
function setFailure(error) { failure = error; }
export { execCommand, resetFakeSdk, setReply, setFailure, fakeSdkCalls };
`;

const FAKE_SDK_URL = installFakeSdk(FAKE_SDK_SOURCE);
const modelLists = await loadPluginSource<LoadedModelLists>("server/model-lists.ts");
const fakeSdk = (await import(FAKE_SDK_URL)) as FakeSdkView;

const CWD = "/repo";
const OK_ANSWER = JSON.stringify({ contract: TUMWATER_CONTRACT, ok: true, message: "default model set" });

function handleWithCwd(cwd = CWD): FakeHandle {
  return {
    providers: { listModels: async () => ({ models: [] }) },
    agents: {
      ref: () => ({
        current: () => ({ cwd }),
        refresh: async () => ({ agent: { cwd } }),
      }),
    },
  };
}

function configState(model?: string): ConfigState {
  return { ...(model !== undefined ? { model } : {}), models: [], modes: [], thinkingOptions: [] };
}

function configureContext(sessionId: string, defaultModel?: string): ConfigureContext {
  return {
    sessionId,
    config: { read: async () => ({}), set: async () => undefined },
    request: async () => null,
    catalog: () => ({ models: [], modes: [], ...(defaultModel !== undefined ? { defaultModel } : {}) }),
    apply: async () => undefined,
  };
}

test("a model or thinking configure before the session's first config hook is handled and writes nothing", { skip: pluginSchemaSkip }, async () => {
  fakeSdk.resetFakeSdk();
  fakeSdk.setReply(OK_ANSWER);
  const transformer = modelLists?.createModelPickerTransformer(() => handleWithCwd());
  assert.ok(transformer);
  const applies: unknown[] = [];
  const ctx = (sessionId: string): ConfigureContext => ({
    ...configureContext(sessionId, "claude:opus"),
    apply: async (change) => { applies.push(change); },
  });
  const model = { target: "model", value: "claude:opus" } as const;
  const thinking = { target: "thinking", value: "high" } as const;
  assert.equal(await transformer.configure(model, ctx("session-a")), "handled");
  assert.equal(await transformer.configure(thinking, ctx("session-a")), "handled");
  assert.deepEqual(fakeSdk.fakeSdkCalls, []);
  assert.deepEqual(applies, []);
});

test("after the session's first config hook a model pick runs set-model and applies the change", { skip: pluginSchemaSkip }, async () => {
  fakeSdk.resetFakeSdk();
  fakeSdk.setReply(OK_ANSWER);
  const transformer = modelLists?.createModelPickerTransformer(() => handleWithCwd());
  assert.ok(transformer);
  transformer.config(configState("claude:opus"), { sessionId: "session-a" });
  const applies: unknown[] = [];
  const change = { target: "model", value: "claude:sonnet" } as const;
  const result = await transformer.configure(change, {
    ...configureContext("session-a"),
    apply: async (applied) => { applies.push(applied); },
  });
  assert.equal(result, "handled");
  assert.deepEqual(fakeSdk.fakeSdkCalls, [
    {
      command: "tumwater",
      argv: [
        "paseo", "set-model", "--cwd", CWD, "--backend", "claude", "--model", "sonnet",
        "--contract", String(TUMWATER_CONTRACT),
      ],
    },
  ]);
  assert.deepEqual(applies, [change]);
});

test("a thinking pick after the config hook runs set-model with the current backend and model", { skip: pluginSchemaSkip }, async () => {
  fakeSdk.resetFakeSdk();
  fakeSdk.setReply(OK_ANSWER);
  const transformer = modelLists?.createModelPickerTransformer(() => handleWithCwd());
  assert.ok(transformer);
  transformer.config(configState("claude:opus"), { sessionId: "session-a" });
  const applies: unknown[] = [];
  const change = { target: "thinking", value: "high" } as const;
  const result = await transformer.configure(change, {
    ...configureContext("session-a", "claude:opus"),
    apply: async (applied) => { applies.push(applied); },
  });
  assert.equal(result, "handled");
  assert.deepEqual(fakeSdk.fakeSdkCalls, [
    {
      command: "tumwater",
      argv: [
        "paseo", "set-model", "--cwd", CWD, "--backend", "claude", "--model", "opus",
        "--thinking", "high", "--contract", String(TUMWATER_CONTRACT),
      ],
    },
  ]);
  assert.deepEqual(applies, [change]);
});

test("a refused set-model throws its message and leaves the picker on the current value", { skip: pluginSchemaSkip }, async () => {
  fakeSdk.resetFakeSdk();
  const refusal = "model.default.backend must be one of pi, claude, codex, opencode (got bogus)";
  fakeSdk.setReply(JSON.stringify({ contract: TUMWATER_CONTRACT, ok: false, message: refusal }));
  const transformer = modelLists?.createModelPickerTransformer(() => handleWithCwd());
  assert.ok(transformer);
  transformer.config(configState("claude:opus"), { sessionId: "session-a" });
  const applies: unknown[] = [];
  await assert.rejects(
    transformer.configure({ target: "model", value: "bogus:opus" }, {
      ...configureContext("session-a"),
      apply: async (applied) => { applies.push(applied); },
    }),
    (error: unknown) => error instanceof Error && error.message === refusal,
  );
  assert.equal(fakeSdk.fakeSdkCalls.length, 1);
  assert.deepEqual(applies, []);
});

test("one session's config hook does not let another session's early re-send through", { skip: pluginSchemaSkip }, async () => {
  fakeSdk.resetFakeSdk();
  fakeSdk.setReply(OK_ANSWER);
  const transformer = modelLists?.createModelPickerTransformer(() => handleWithCwd());
  assert.ok(transformer);
  transformer.config(configState("claude:opus"), { sessionId: "session-a" });
  assert.equal(
    await transformer.configure({ target: "model", value: "claude:opus" }, configureContext("session-b")),
    "handled",
  );
  assert.deepEqual(fakeSdk.fakeSdkCalls, []);
});

test("an option the picker does not own passes through and writes nothing", { skip: pluginSchemaSkip }, async () => {
  fakeSdk.resetFakeSdk();
  fakeSdk.setReply(OK_ANSWER);
  const transformer = modelLists?.createModelPickerTransformer(() => handleWithCwd());
  assert.ok(transformer);
  transformer.config(configState("claude:opus"), { sessionId: "session-a" });
  assert.equal(
    await transformer.configure({ target: "mode", value: "running" }, configureContext("session-a")),
    "pass",
  );
  assert.deepEqual(fakeSdk.fakeSdkCalls, []);
});

test("the config hook narrows thinking choices to the current model's kept levels", { skip: pluginSchemaSkip }, async () => {
  fakeSdk.resetFakeSdk();
  const transformer = modelLists?.createModelPickerTransformer(
    () => handleWithCwd(),
    async () => [
      {
        provider: "claude",
        models: [
          {
            id: "opus",
            label: "Opus",
            thinkingOptions: [
              { id: "high", label: "High" },
              { id: "turbo", label: "Turbo" },
              { id: "off", label: "Off" },
            ],
          },
        ],
      },
    ],
  );
  assert.ok(transformer);
  await transformer.discover({ models: [], modes: [] });
  const state = transformer.config(
    { model: "claude:opus", models: [], modes: [], thinkingOptions: [{ id: "medium", label: "medium" }] },
    { sessionId: "session-a" },
  );
  assert.deepEqual(state.thinkingOptions, [
    { id: "high", label: "High" },
    { id: "off", label: "Off" },
  ]);
});
