/** The SDK shell of the plugin's worktree hook EXECUTED. test/paseo-plugin-worktree-hook.test.ts
 * drives the pure half (shared/worktree-hook.ts's argv and log-and-return cascade); this file runs
 * server/worktree.ts's `registerWorktreeCopyHook` — the shell that wires Paseo's hook registration
 * to the real CLI runner — over a fake SDK's `execCommand`, pinning what only the shell decides:
 * the hook registers under the name `worktree.create.after`, addHook's unregistrant passes through
 * untouched, the handler pulls the request's `worktree` fields out for the runner, the runner is
 * the real `tumwater` CLI with the contract argv, a successful copy stays silent, and a failed
 * copy reaches `console.error` behind the hook's log prefix without the promise ever rejecting.
 *
 * The real SDK's `execCommand` would spawn a real `tumwater` process, so this file resolves
 * `@getpaseo/plugin/server` to a recording fake: a resolve hook registered here, after the
 * helper's (node runs the registered hooks in reverse order, so this one sees the specifier
 * first and short-circuits it), while the helper's `.js`→`.ts` fallback stays in place for the
 * rest of the chain. Like the other plugin-source tests, this one loads the plugin's SOURCE
 * through test/helpers/plugin-schema-source.ts and skips where the plugin's deps are absent or
 * node cannot strip types. */

import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { loadPluginSource, pluginSchemaSkip } from "./helpers/plugin-schema-source.js";

/** The export the tests execute from server/worktree.ts, typed as the tests use it. */
interface HookRequest {
  worktree: { sourceCheckout: string; path: string };
  /** An extra field the shell must not read: only `worktree` reaches the runner. */
  id?: string;
}
interface RegisteredHook {
  name: string;
  handler: (request: HookRequest) => Promise<void>;
}
interface WorktreeShellModule {
  registerWorktreeCopyHook(server: {
    addHook(name: string, handler: RegisteredHook["handler"]): () => void;
  }): () => void;
}

/** The recording fake SDK's shape, typed as the tests read it. */
type FakeSdkMode = { kind: "stdout"; stdout: string } | { kind: "reject"; error: unknown };
interface FakeSdkView {
  setFakeSdkMode(mode: FakeSdkMode): void;
  resetFakeSdk(): void;
  fakeSdkState: { calls: { command: string; argv: string[] }[] };
}

/** The fake SDK module: records every `execCommand` call and answers with the mode the tests set
 * — a stdout to resolve with, or a rejection the runner must map. The fake declares its members
 * through a trailing `export { … }` list, not `export function`/`export const` lines:
 * test/exports.test.ts's declaration scan reads those lines anywhere in a file — template string
 * included — and would flag the fake's internals as exports with no user outside this file. */
const FAKE_SDK_SOURCE = `
const calls = [];
let mode = { kind: "stdout", stdout: "{}" };
function execCommand(command, argv) {
  calls.push({ command, argv: [...argv] });
  if (mode.kind === "reject") return Promise.reject(mode.error);
  return Promise.resolve({ stdout: mode.stdout });
}
function setFakeSdkMode(next) { mode = next; }
function resetFakeSdk() {
  calls.length = 0;
  mode = { kind: "stdout", stdout: "{}" };
}
const fakeSdkState = { calls };
export { execCommand, setFakeSdkMode, resetFakeSdk, fakeSdkState };
`;
const FAKE_SDK_URL = `data:text/javascript;charset=utf-8,${encodeURIComponent(FAKE_SDK_SOURCE)}`;

// Registered after the helper's hook (the helper is imported above, so its hook is registered
// first and node runs the last-registered hook first): this one short-circuits the SDK's
// execCommand to the fake and defers every other specifier to the helper's resolve hook.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@getpaseo/plugin/server")
      return { url: FAKE_SDK_URL, format: "module", shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const shellModule = await loadPluginSource<WorktreeShellModule>("server/worktree.ts");
const fakeSdk = (await import(FAKE_SDK_URL)) as FakeSdkView;

interface FakeServer {
  registered: RegisteredHook[];
  unregistrant: () => void;
  addHook(name: string, handler: RegisteredHook["handler"]): () => void;
}

/** A fake server context that records what the shell registered and hands back a sentinel
 * unregistrant, so the tests can prove the shell returns it untouched. */
function fakeServer(): FakeServer {
  const registered: RegisteredHook[] = [];
  const unregistrant = () => {};
  return {
    registered,
    unregistrant,
    addHook: (name, handler) => {
      registered.push({ name, handler });
      return unregistrant;
    },
  };
}

/** Capture console.error for the duration of `run`, restoring it afterwards. */
async function withCapturedError(run: () => Promise<void>): Promise<string[]> {
  const logged: string[] = [];
  const original = console.error;
  console.error = ((message: unknown) => {
    logged.push(String(message));
  }) as typeof console.error;
  try {
    await run();
  } finally {
    console.error = original;
  }
  return logged;
}

/** Register the shell over a fake server and hand back its one registered handler. */
function registeredHandler(server: FakeServer) {
  shellModule?.registerWorktreeCopyHook(server);
  const handler = server.registered[0]?.handler;
  assert.ok(handler, "the shell registered exactly one hook handler");
  return handler;
}

test("registerWorktreeCopyHook registers worktree.create.after and returns addHook's unregistrant", { skip: pluginSchemaSkip }, () => {
  const server = fakeServer();
  const unregistrant = shellModule?.registerWorktreeCopyHook(server);
  assert.equal(server.registered.length, 1);
  assert.equal(server.registered[0]?.name, "worktree.create.after");
  // The shell's doc: it returns the unregistrant — the sentinel addHook handed back passes
  // through untouched, so Paseo's teardown reaches the real removal.
  assert.equal(unregistrant, server.unregistrant);
});

test("the hook handler runs the tumwater CLI with the request's worktree fields and the contract argv", { skip: pluginSchemaSkip }, async () => {
  fakeSdk.resetFakeSdk();
  const server = fakeServer();
  const handler = registeredHandler(server);
  await handler({ worktree: { sourceCheckout: "/repo/main", path: "/repo/slots/5" }, id: "hook-call-1" });
  // The shell wires the real CLI runner: `tumwater` with worktreeCreatedArgv's argv plus the
  // contract number shared/contract.ts declares (TUMWATER_CONTRACT = 1, pinned to
  // src/paseo/paseo-contract.ts by test/paseo-plugin.test.ts). The request's extra `id` field
  // stays out: the handler reads only `worktree`.
  assert.deepEqual(fakeSdk.fakeSdkState.calls, [
    {
      command: "tumwater",
      argv: [
        "paseo",
        "worktree-created",
        "--source",
        "/repo/main",
        "--worktree",
        "/repo/slots/5",
        "--contract",
        "1",
      ],
    },
  ]);
});

test("a copied tumwater.json stays silent: the handler resolves and console.error hears nothing", { skip: pluginSchemaSkip }, async () => {
  fakeSdk.resetFakeSdk();
  fakeSdk.setFakeSdkMode({ kind: "stdout", stdout: '{"contract":1,"copied":["tumwater.json"]}' });
  const server = fakeServer();
  const handler = registeredHandler(server);
  const logged = await withCapturedError(() =>
    handler({ worktree: { sourceCheckout: "/repo/main", path: "/repo/slots/5" } }),
  );
  assert.deepEqual(logged, []);
});

test("a failed copy is logged through console.error with the worktree path, and the handler still resolves", { skip: pluginSchemaSkip }, async () => {
  fakeSdk.resetFakeSdk();
  // A spawn failure with no code: the runner maps it to its own failure sentence (pinned in
  // test/paseo-plugin-tumwater-answer.test.ts); the shell's claim is only that the sentence
  // reaches console.error behind the hook's log prefix naming the worktree path, and that the
  // promise still resolves — a failed copy must not reject into Paseo's worktree.
  fakeSdk.setFakeSdkMode({ kind: "reject", error: new Error("spawn tumwater ENOENT") });
  const server = fakeServer();
  const handler = registeredHandler(server);
  const logged = await withCapturedError(() =>
    handler({ worktree: { sourceCheckout: "/repo/main", path: "/repo/slots/5" } }),
  );
  assert.equal(logged.length, 1);
  assert.match(logged[0] ?? "", /^\[tumwater\] no tumwater\.json copy into \/repo\/slots\/5: \S/);
});
