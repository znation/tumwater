/** The shell half of the plugin's tumwater CLI glue (plans/paseo-plugin.md "The contract"):
 * `runTumwaterPaseo` in server/tumwater-cli.ts — the one function that binds the Paseo SDK's
 * `execCommand` to the pure outcome mapping in tumwater-answer.ts. The mapping is driven with an
 * injected exec in paseo-plugin-tumwater-answer.test.ts, and every caller (index.server.ts,
 * status.ts, worktree.ts, agent-tools.ts, control.ts) injects `runTumwaterPaseo` as its own runner
 * seam, so no test executes the shell: a binding that ran the wrong program, dropped the caller's
 * args, or threw at the caller would pass both. This file loads the shell through the plugin-source
 * helper with a fake SDK whose `execCommand` records the call and answers the canned stdout — the
 * way the agent-tools shell test (paseo-plugin-agent-tools.test.ts) does. The argv is the wire
 * contract src/cli's `paseo` subcommand reads; the contract number is the one shared/contract.ts
 * declares and test/paseo-plugin.test.ts pins to PASEO_CONTRACT. */

import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { loadPluginSource, pluginSchemaSkip } from "./helpers/plugin-schema-source.js";
import { TUMWATER_CONTRACT } from "../paseo-plugin/shared/contract.js";

/** The loaded shell's exports, typed by hand the way the schema-source tests type theirs. */
interface LoadedCli {
  runTumwaterPaseo(
    args: readonly string[],
  ): Promise<{ ok: true; value: unknown } | { ok: false; message: string }>;
}

/** The recording fake SDK's shape, typed as the tests read it. */
interface FakeSdkView {
  resetFakeSdk(): void;
  setReply(stdout: string): void;
  setFailure(error: { code?: string; message?: string; stderr?: string }): void;
  fakeSdkCalls: { command: string; argv: string[] }[];
}

/** The fake SDK: the one server API the shell imports as a value — `execCommand` (records the
 * call, resolves the canned stdout, or rejects when a failure was armed). The state helpers ride
 * a trailing export list, the way the agent-tools test's fake does, so the unused-export scan
 * reads no declaration here. */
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

const FAKE_SDK_URL = `data:text/javascript;charset=utf-8,${encodeURIComponent(FAKE_SDK_SOURCE)}`;

// Registered after the helper's hook (the helper is imported above, so its hook is registered
// first and node runs the last-registered hook first): this one short-circuits the SDK's server
// entry to the fake and defers everything else to the helper's resolve hook.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@getpaseo/plugin/server")
      return { url: FAKE_SDK_URL, format: "module", shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const cli = await loadPluginSource<LoadedCli>("server/tumwater-cli.ts");
const fakeSdk = (await import(FAKE_SDK_URL)) as FakeSdkView;

test("runTumwaterPaseo runs tumwater with the caller's args plus the contract and resolves the parsed answer", { skip: pluginSchemaSkip }, async () => {
  fakeSdk.resetFakeSdk();
  fakeSdk.setReply(JSON.stringify({ state: "running", spend: 1.5 }));
  const answer = await cli?.runTumwaterPaseo(["paseo", "status", "--cwd", "/repo"]);
  // The wire contract (runTumwaterPaseoWith builds [...args, "--contract", n] and runs the
  // program `tumwater`): the caller's argv passes through unchanged with the contract appended,
  // and the SDK is the thing invoked — not some other runner.
  assert.deepEqual(fakeSdk.fakeSdkCalls, [
    { command: "tumwater", argv: ["paseo", "status", "--cwd", "/repo", "--contract", String(TUMWATER_CONTRACT)] },
  ]);
  // The stdout's single JSON value resolves as the answer's value under ok true.
  assert.deepEqual(answer, { ok: true, value: { state: "running", spend: 1.5 } });
});

test("runTumwaterPaseo resolves a failed CLI call as ok false and never throws at the caller", { skip: pluginSchemaSkip }, async () => {
  fakeSdk.resetFakeSdk();
  // A non-zero exit rejects the SDK's exec with the child's stderr; the shell's contract (its doc
  // comment) is that nothing here throws — the failure comes back as an answer the caller shows.
  fakeSdk.setFailure({ code: "ERR_CHILD", message: "Command failed with code 3", stderr: "tumwater: bad flag" });
  const answer = await cli?.runTumwaterPaseo(["paseo", "stop", "--cwd", "/repo"]);
  assert.equal(answer?.ok, false);
  // The mapping's sentence for a non-zero exit with no parsed message names the argv and the stderr
  // detail (tumwater-answer.ts's failureAnswer): the shell passes it through, unchanged.
  assert.equal(
    (answer as { ok: false; message: string }).message,
    `tumwater paseo paseo stop --cwd /repo --contract ${TUMWATER_CONTRACT} failed: tumwater: bad flag`,
  );
});
