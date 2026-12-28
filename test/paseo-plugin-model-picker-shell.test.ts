/** The model picker's shell EXECUTED (paseo-plugin/server/model-lists.ts): the fetch through
 * Paseo's handle or the CLI fallback, and the `discover`/`config` hooks that put the merged list
 * into Paseo's catalog and session config. The pure mapping is pinned in
 * test/paseo-plugin-model-picker.test.ts; this file runs the shell over a fake SDK so the CLI
 * answer's own row shape (`model` and `thinkingOptionIds`), the handle path, and the current
 * model staying in the catalog are checked where a wrong binding would otherwise pass. */

import test from "node:test";
import assert from "node:assert/strict";
import { installFakeSdk, loadPluginSource, pluginSchemaSkip } from "./helpers/plugin-schema-source.js";

/** The shell's transformer surface, typed as the tests call it. */
interface Catalog {
  models: readonly unknown[];
  modes: readonly unknown[];
  defaultModel?: string;
}
interface ConfigState {
  model?: string;
  models: readonly unknown[];
  modes: readonly unknown[];
  thinkingOptions: readonly unknown[];
}
interface Transformer {
  discover(catalog: Catalog): Promise<Catalog>;
  config(state: ConfigState, context: { sessionId: string }): ConfigState;
}
interface LoadedModelLists {
  createModelPickerTransformer(
    getHandle: () => { providers: { listModels(provider: string): Promise<{ models?: readonly unknown[] }> } } | undefined,
  ): Transformer;
}

/** The recording fake SDK's shape, typed as the tests read it. */
interface FakeSdkView {
  resetFakeSdk(): void;
  setReply(stdout: string): void;
  fakeSdkCalls: { command: string; argv: string[] }[];
}

/** The fake SDK: `execCommand` records the call and answers the canned stdout. */
const FAKE_SDK_SOURCE = `
const fakeSdkCalls = [];
let reply = { stdout: "[]" };
async function execCommand(command, argv) {
  fakeSdkCalls.push({ command, argv: [...argv] });
  return reply;
}
function resetFakeSdk() {
  fakeSdkCalls.length = 0;
  reply = { stdout: "[]" };
}
function setReply(stdout) { reply = { stdout }; }
export { execCommand, resetFakeSdk, setReply, fakeSdkCalls };
`;

const FAKE_SDK_URL = installFakeSdk(FAKE_SDK_SOURCE);
const modelLists = await loadPluginSource<LoadedModelLists>("server/model-lists.ts");
const fakeSdk = (await import(FAKE_SDK_URL)) as FakeSdkView;

test("discover falls back to the Paseo CLI's JSON rows and keeps an unlisted current model", { skip: pluginSchemaSkip }, async () => {
  fakeSdk.resetFakeSdk();
  // `paseo provider models <id> --json` prints its list rows with `model` as the label and
  // `thinkingOptionIds` as the levels; every provider is asked, in PICKER_PROVIDERS' order.
  fakeSdk.setReply(
    JSON.stringify([
      {
        model: "M One",
        id: "m1",
        description: "",
        thinkingOptionIds: ["low", "bogus"],
        defaultThinkingOptionId: null,
        thinkingOptions: "low, bogus",
      },
    ]),
  );
  const transformer = modelLists?.createModelPickerTransformer(() => undefined);
  const catalog = { models: [{ id: "pi:old", label: "old" }], modes: [], defaultModel: "pi:old" };
  const discovered = await transformer?.discover(catalog);
  assert.deepEqual(
    fakeSdk.fakeSdkCalls,
    ["pi", "claude", "codex", "opencode"].map((provider) => ({
      command: "paseo",
      argv: ["provider", "models", provider, "--json"],
    })),
  );
  assert.deepEqual(discovered?.models, [
    { id: "pi:m1", label: "pi · M One", thinkingOptions: [{ id: "low", label: "low" }] },
    { id: "claude:m1", label: "Claude · M One", thinkingOptions: [{ id: "low", label: "low" }] },
    { id: "codex:m1", label: "Codex · M One", thinkingOptions: [{ id: "low", label: "low" }] },
    { id: "opencode:m1", label: "OpenCode · M One", thinkingOptions: [{ id: "low", label: "low" }] },
    { id: "pi:old", label: "pi · old", thinkingOptions: [] },
  ]);
});

test("discover reads the handle's list and config keeps the session's unlisted current model", { skip: pluginSchemaSkip }, async () => {
  const handle = {
    providers: {
      listModels: async (provider: string) => ({
        models:
          provider === "claude"
            ? [
                {
                  id: "c1",
                  label: "C One",
                  thinkingOptions: [
                    { id: "high", label: "High" },
                    { id: "turbo", label: "Turbo" },
                  ],
                },
              ]
            : [],
      }),
    },
  };
  const transformer = modelLists?.createModelPickerTransformer(() => handle);
  const discovered = await transformer?.discover({ models: [], modes: [], defaultModel: "claude:c1" });
  assert.deepEqual(discovered?.models, [
    { id: "claude:c1", label: "Claude · C One", thinkingOptions: [{ id: "high", label: "High" }] },
  ]);
  const config = transformer?.config(
    {
      model: "claude:custom",
      models: [{ id: "claude:c1", label: "Claude · C One" }],
      modes: [],
      thinkingOptions: [],
    },
    { sessionId: "s1" },
  );
  assert.deepEqual(config?.models, [
    { id: "claude:c1", label: "Claude · C One", thinkingOptions: [{ id: "high", label: "High" }] },
    { id: "claude:custom", label: "Claude · custom", thinkingOptions: [] },
  ]);
});
