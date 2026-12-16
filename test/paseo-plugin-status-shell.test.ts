/** The shell half of the plugin's status glue (plans/paseo-plugin.md "Status at a glance",
 * part 4/13): `fetchStatusRows` and the `checkRow` it reads its answer with, in
 * server/status.ts — the module that binds the real `runTumwaterPaseo` (the tumwater-cli
 * shell's exec binding) and the real `statusRowSchema` into the pure answer reading in
 * status-rows.ts. No test reaches the composition: the status-rows test drives
 * `fetchStatusRowsWith` with an injected runner and an injected `{ cwd }` row check, the
 * status-schema test runs the schema over rows alone, and the shell's two callers inject
 * past it — the server-entry test runs index.server.ts but never invokes its status RPC
 * handler (its handshake fails on a shim that refuses `paseo status`, which runs
 * `runTumwaterPaseo` directly), and usage.ts's test injects a fake
 * `env.fetchRows`. A shell that wired the wrong runner, dropped or reordered the cwds, or
 * checked rows against a permissive reading would pass all of them. This file loads the
 * shell through the plugin-source helper with a fake SDK whose `execCommand` records the
 * call and answers the canned stdout — the way the tumwater-cli shell test does — and pins
 * the composed wire contract: one `tumwater paseo status` call for all the cwds asked, and
 * the answer's rows through the real schema. */

import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { loadPluginSource, pluginSchemaSkip } from "./helpers/plugin-schema-source.js";
import { TUMWATER_CONTRACT } from "../paseo-plugin/shared/contract.js";

/** The loaded shell's exports, typed by hand the way the shell tests type theirs. */
interface LoadedStatus {
  fetchStatusRows(
    cwds: readonly string[],
  ): Promise<{ ok: true; rows: unknown[] } | { ok: false; message: string }>;
}

/** The recording fake SDK's shape, typed as the tests read it. */
interface FakeSdkView {
  resetFakeSdk(): void;
  setReply(stdout: string): void;
  fakeSdkCalls: { command: string; argv: string[] }[];
}

/** The fake SDK: the one server API the shell's chain imports as a value — `execCommand`
 * (records the call, resolves the canned stdout). It rides a trailing export list, the way
 * the tumwater-cli test's fake does, so the unused-export scan reads no declaration here. */
const FAKE_SDK_SOURCE = `
const fakeSdkCalls = [];
let reply = { stdout: "{}" };
async function execCommand(command, argv) {
  fakeSdkCalls.push({ command, argv: [...argv] });
  return reply;
}
function resetFakeSdk() {
  fakeSdkCalls.length = 0;
  reply = { stdout: "{}" };
}
function setReply(stdout) { reply = { stdout }; }
export { execCommand, resetFakeSdk, setReply, fakeSdkCalls };
`;

const FAKE_SDK_URL = `data:text/javascript;charset=utf-8,${encodeURIComponent(FAKE_SDK_SOURCE)}`;

// Registered after the helper's hook (the helper is imported above, so its hook is registered
// first and node runs the last-registered hook first): this one short-circuits the SDK's server
// entry to the fake and defers everything else — including the bare `@getpaseo/plugin` and
// `zod` the shared status module imports — to the helper's resolve hook.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@getpaseo/plugin/server")
      return { url: FAKE_SDK_URL, format: "module", shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const status = await loadPluginSource<LoadedStatus>("server/status.ts");
const fakeSdk = (await import(FAKE_SDK_URL)) as FakeSdkView;

/** A status row the real schema accepts: every required field of shared/status.ts's
 * `statusRowSchema`, so the composed answer's rows come back unchanged. */
function statusRow(cwd: string, branch: string): Record<string, unknown> {
  return {
    cwd,
    toplevel: cwd,
    state: "running",
    branch,
    paused: false,
    questions: 0,
    mainRed: false,
    budget: { spentUsd: 1.5, capUsd: 25, resetsAt: 1_765_000_000_000 },
    dashboardUrl: "http://127.0.0.1:7180",
    badges: [{ icon: "bolt", label: "running", tone: "success", accessibilityLabel: "running" }],
    usage: { windows: [], balances: [], details: [] },
  };
}

test("fetchStatusRows runs one tumwater paseo status call for every asked cwd and answers the schema-parsed rows in order", { skip: pluginSchemaSkip }, async () => {
  fakeSdk.resetFakeSdk();
  const rowA = statusRow("/repo/a", "main");
  const rowB = statusRow("/repo/b", "feature/x");
  // The CLI's answer document (server/status.ts's doc): the contract number, the version, and
  // one checkouts row per --cwd, in the order asked.
  fakeSdk.setReply(
    JSON.stringify({ contract: TUMWATER_CONTRACT, tumwaterVersion: "0.20.1", checkouts: [rowA, rowB] }),
  );
  const answer = await status?.fetchStatusRows(["/repo/a", "/repo/b"]);
  // The composed wire contract: the real runTumwaterPaseo ran the program `tumwater` once with
  // the status argv for both cwds plus the contract number (status-rows.ts's statusArgs and
  // tumwater-answer.ts's contract suffix) — not some other runner, and not one call per cwd.
  assert.deepEqual(fakeSdk.fakeSdkCalls, [
    {
      command: "tumwater",
      argv: [
        "paseo",
        "status",
        "--cwd",
        "/repo/a",
        "--cwd",
        "/repo/b",
        "--contract",
        String(TUMWATER_CONTRACT),
      ],
    },
  ]);
  // The rows come back through the real statusRowSchema, in the order asked — the schema's own
  // fields, unchanged.
  assert.deepEqual(answer, { ok: true, rows: [rowA, rowB] });
});

test("fetchStatusRows with no cwds answers no rows and never calls the CLI", { skip: pluginSchemaSkip }, async () => {
  fakeSdk.resetFakeSdk();
  const answer = await status?.fetchStatusRows([]);
  // The pure half's rule (status-rows.ts): asking about nothing is not an ask — no call, no rows.
  assert.deepEqual(answer, { ok: true, rows: [] });
  assert.equal(fakeSdk.fakeSdkCalls.length, 0);
});

test("a row the real schema rejects reads as a failed call naming the plugin/CLI disagreement", { skip: pluginSchemaSkip }, async () => {
  fakeSdk.resetFakeSdk();
  // The second row drifts: a `state` the schema's enum does not carry — what schema drift
  // between the CLI and the plugin looks like.
  const drifted = { ...statusRow("/repo/b", "feature/x"), state: "bogus" };
  fakeSdk.setReply(
    JSON.stringify({
      contract: TUMWATER_CONTRACT,
      tumwaterVersion: "0.20.1",
      checkouts: [statusRow("/repo/a", "main"), drifted],
    }),
  );
  const answer = await status?.fetchStatusRows(["/repo/a", "/repo/b"]);
  // The call still ran; the failure is the answer's own — a row the schema does not understand
  // reads as a failed call, not a half-row (status-rows.ts's parseStatusAnswer, reached here
  // through the shell's real checkRow: a permissive check would answer ok with the raw row).
  assert.equal(fakeSdk.fakeSdkCalls.length, 1);
  assert.deepEqual(answer, {
    ok: false,
    message:
      "tumwater paseo status answered a row this plugin does not understand — update tumwater and the plugin so the two agree",
  });
});
