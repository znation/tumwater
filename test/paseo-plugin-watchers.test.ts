/** The watch spawn glue EXECUTED. test/paseo-plugin-watch-streams.test.ts drives the pure half
 * (server/watch-streams.ts's watchArgs and wireWatchChild) with fake streams; this file runs the
 * SDK shell's `spawnTumwaterWatch` — the one module that touches the SDK's process APIs — over a
 * fake SDK, pinning what only the shell decides: the child is started as `tumwater` with the
 * watch argv and piped stdio, the record's resume stamp rides as `--since`, the child's bytes
 * are handed to the spawn's handlers, and `stop()` force-stops the very child the spawn started.
 *
 * The real SDK's `spawnProcess` would start a real `tumwater paseo watch` child, so this file
 * resolves `@getpaseo/plugin/server` to a recording fake: a resolve hook registered here, after
 * the helper's (node runs the registered hooks in reverse order, so this one sees the specifier
 * first and short-circuits it), while the helper's `.js`→`.ts` fallback stays in place for the
 * rest of the chain. The fake child satisfies the `WatchChildStreams` shape server/watch-streams.ts
 * documents, so `wireWatchChild` runs against it unmodified. Like the other plugin-source tests,
 * this one loads the plugin's SOURCE through test/helpers/plugin-schema-source.ts and skips where
 * the plugin's deps are absent or node cannot strip types. */

import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { loadPluginSource, pluginSchemaSkip } from "./helpers/plugin-schema-source.js";

/** The exports the tests execute from server/watchers.ts, typed as the tests use them. */
interface WatchSpawnHandlers {
  cwd: string;
  sinceIso?: string;
  onLine(raw: string): void;
  onStderr(text: string): void;
  onExit(ranMs: number, code: number | null): void;
}
interface WatchersModule {
  spawnTumwaterWatch(spawn: WatchSpawnHandlers): { stop(): Promise<void> };
}

/** The recording fake SDK's shape, typed as the tests read it. */
interface FakeSpawnRecord {
  program: string;
  args: string[];
  options: { stdio: string };
  child: FakeChild;
}
interface FakeChild {
  emitStdout(chunk: string): void;
  emitStderr(chunk: string): void;
  emitExit(code: number | null): void;
}
interface FakeSdkView {
  fakeSdkState: { spawned: FakeSpawnRecord[]; terminated: unknown[] };
  resetFakeSdk(): void;
}

/** The fake SDK module: records every `spawnProcess` call and returns a child whose streams and
 * exit listener the tests drive; `terminateProcess` records the child it was handed. The child
 * satisfies the two-encoded-streams-and-exit shape server/watch-streams.ts documents, so the
 * shell's `wireWatchChild` call runs against it unmodified. The fake declares its four members
 * through a trailing `export { … }` list, not `export function`/`export const` lines:
 * test/exports.test.ts's declaration scan reads those lines anywhere in a file — template string
 * included — and would flag the fake's internals as exports with no user outside this file. */
const FAKE_SDK_SOURCE = `
const spawned = [];
const terminated = [];
function makeStream() {
  const listeners = [];
  return {
    setEncoding() {},
    on(event, listener) { if (event === "data") listeners.push(listener); },
    emit(chunk) { for (const listener of listeners) listener(chunk); },
  };
}
function makeChild() {
  const handlers = {};
  const child = {
    stdout: makeStream(),
    stderr: makeStream(),
    on(event, listener) { handlers[event] = listener; },
  };
  child.emitStdout = (chunk) => child.stdout.emit(chunk);
  child.emitStderr = (chunk) => child.stderr.emit(chunk);
  child.emitExit = (code) => handlers.exit?.(code);
  return child;
}
function spawnProcess(program, args, options) {
  const child = makeChild();
  spawned.push({ program, args, options, child });
  return child;
}
function terminateProcess(child) {
  terminated.push(child);
  return Promise.resolve();
}
function resetFakeSdk() {
  spawned.length = 0;
  terminated.length = 0;
}
const fakeSdkState = { spawned, terminated };
export { spawnProcess, terminateProcess, resetFakeSdk, fakeSdkState };
`;
const FAKE_SDK_URL = `data:text/javascript;charset=utf-8,${encodeURIComponent(FAKE_SDK_SOURCE)}`;

// Registered after the helper's hook (the helper is imported above, so its hook is registered
// first and node runs the last-registered hook first): this one short-circuits the SDK's process
// APIs to the fake and defers everything else to the helper's resolve hook.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@getpaseo/plugin/server")
      return { url: FAKE_SDK_URL, format: "module", shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const watchersModule = await loadPluginSource<WatchersModule>("server/watchers.ts");
const fakeSdk = (await import(FAKE_SDK_URL)) as FakeSdkView;

/** A spawn whose handler calls are recorded, over a directory the tests name. */
function recordingSpawn(overrides: Partial<WatchSpawnHandlers> = {}): WatchSpawnHandlers & {
  lines: string[];
  stderr: string[];
  exits: { ranMs: number; code: number | null }[];
} {
  const lines: string[] = [];
  const stderr: string[] = [];
  const exits: { ranMs: number; code: number | null }[] = [];
  return {
    cwd: "/repos/alpha",
    onLine: (raw) => lines.push(raw),
    onStderr: (text) => stderr.push(text),
    onExit: (ranMs, code) => exits.push({ ranMs, code }),
    lines,
    stderr,
    exits,
    ...overrides,
  };
}

test("spawnTumwaterWatch starts the watch child as tumwater with the contract argv and piped stdio", { skip: pluginSchemaSkip }, () => {
  fakeSdk.resetFakeSdk();
  const spawn = recordingSpawn();
  watchersModule?.spawnTumwaterWatch(spawn);
  // The shell's doc: it starts `tumwater paseo watch --contract <n> --cwd <dir>` with the SDK's
  // spawnProcess and piped stdio — the contract number shared/contract.ts declares.
  assert.equal(fakeSdk.fakeSdkState.spawned.length, 1);
  const [record] = fakeSdk.fakeSdkState.spawned;
  assert.equal(record?.program, "tumwater");
  assert.deepEqual(record?.args, ["paseo", "watch", "--contract", "1", "--cwd", "/repos/alpha"]);
  assert.deepEqual(record?.options, { stdio: "pipe" });
});

test("spawnTumwaterWatch carries the record's resume stamp as --since", { skip: pluginSchemaSkip }, () => {
  fakeSdk.resetFakeSdk();
  const spawn = recordingSpawn({ sinceIso: "2026-12-14T09:30:00.000Z" });
  watchersModule?.spawnTumwaterWatch(spawn);
  const [record] = fakeSdk.fakeSdkState.spawned;
  assert.deepEqual(record?.args, [
    "paseo",
    "watch",
    "--contract",
    "1",
    "--cwd",
    "/repos/alpha",
    "--since",
    "2026-12-14T09:30:00.000Z",
  ]);
});

test("spawnTumwaterWatch hands the child's bytes to the spawn's handlers", { skip: pluginSchemaSkip }, () => {
  fakeSdk.resetFakeSdk();
  const spawn = recordingSpawn();
  watchersModule?.spawnTumwaterWatch(spawn);
  const [record] = fakeSdk.fakeSdkState.spawned;
  // stdout arrives in arbitrary chunks: a line split across chunks is delivered whole, and a
  // trailing partial line waits for its newline (the wiring server/watch-streams.ts documents).
  record?.child.emitStdout('{"event":"line-a"}\n{"event":"b');
  assert.deepEqual(spawn.lines, ['{"event":"line-a"}']);
  record?.child.emitStdout('"}\n');
  assert.deepEqual(spawn.lines, ['{"event":"line-a"}', '{"event":"b"}']);
  // stderr forwards each chunk exactly as it arrives.
  record?.child.emitStderr("watching /repos/alpha\n");
  assert.deepEqual(spawn.stderr, ["watching /repos/alpha\n"]);
  // The exit reports the child's code and how long it ran — a non-negative elapsed time.
  record?.child.emitExit(0);
  assert.equal(spawn.exits.length, 1);
  assert.equal(spawn.exits[0]?.code, 0);
  assert.ok(
    typeof spawn.exits[0]?.ranMs === "number" && spawn.exits[0].ranMs >= 0,
    `the exit reported ranMs ${String(spawn.exits[0]?.ranMs)}`,
  );
});

test("spawnTumwaterWatch's stop force-stops the child the spawn started", { skip: pluginSchemaSkip }, async () => {
  fakeSdk.resetFakeSdk();
  const spawn = recordingSpawn();
  const handle = watchersModule?.spawnTumwaterWatch(spawn);
  const [record] = fakeSdk.fakeSdkState.spawned;
  await handle?.stop();
  // The handle stops the very child spawnProcess returned — not some other one.
  assert.deepEqual(fakeSdk.fakeSdkState.terminated, [record?.child]);
});
