/** The pure half of the tumwater CLI glue (plans/paseo-plugin.md "The contract"): every outcome
 * `runTumwaterPaseoWith` maps to — the parsed answer on success, the install sentence on a
 * missing binary, the answer's own message, the contract-mismatch sentence, and the exit-plus-
 * stderr fallback on a failure that printed nothing readable. The exec is injected (the SDK's
 * `execCommand` does not exist at the repo root), so every arm is driven without a real process.
 * The failure sentences are the contract: the worktree hook and the cards show them verbatim,
 * and the missing-binary sentence names the README's own install command. */

import test from "node:test";
import assert from "node:assert/strict";
import {
  failureAnswer,
  runTumwaterPaseoWith,
  type TumwaterExec,
} from "../paseo-plugin/server/tumwater-answer.js";
import { TUMWATER_CONTRACT, TUMWATER_FLOOR } from "../paseo-plugin/shared/contract.js";

/** A fake exec that resolves the given stdout, recording the argv it was called with. */
function okExec(stdout: string): { exec: TumwaterExec; calls: string[][] } {
  const calls: string[][] = [];
  return {
    calls,
    exec: async (_command: string, argv: string[]) => {
      calls.push(argv);
      return { stdout };
    },
  };
}

/** A fake exec that rejects with the given error object. */
function failingExec(error: unknown): TumwaterExec {
  return async () => {
    throw error;
  };
}

test("runTumwaterPaseoWith: a JSON stdout resolves as the answer, with the contract named in the argv", async () => {
  const { exec, calls } = okExec('{"checkouts":[]}');
  const answer = await runTumwaterPaseoWith(exec, ["paseo", "status", "--cwd", "/repo"]);
  assert.deepEqual(answer, { ok: true, value: { checkouts: [] } });
  assert.deepEqual(calls, [["paseo", "status", "--cwd", "/repo", "--contract", String(TUMWATER_CONTRACT)]]);
});

test("runTumwaterPaseoWith: a missing binary names the install command, not the raw error", async () => {
  const answer = await runTumwaterPaseoWith(failingExec({ code: "ENOENT" }), ["paseo", "status"]);
  assert.deepEqual(answer, {
    ok: false,
    message:
      "tumwater was not found on this machine's PATH — install it with `npm install -g tumwater` (see https://github.com/znation/tumwater#install), then restart Paseo",
  });
});

test("runTumwaterPaseoWith: a non-zero exit that printed a message answers with that message verbatim", async () => {
  const answer = await runTumwaterPaseoWith(
    failingExec({ stdout: '{"message":"no team here"}', stderr: "", message: "Command failed: exit 2" }),
    ["paseo", "prompt"],
  );
  assert.deepEqual(answer, { ok: false, message: "no team here" });
});

test("runTumwaterPaseoWith: the contract error document answers with the contract-mismatch sentence", async () => {
  const answer = await runTumwaterPaseoWith(
    failingExec({ stdout: `{"error":"contract","supported":[1,2]}`, message: "exit 3" }),
    ["paseo", "status"],
  );
  assert.deepEqual(answer, {
    ok: false,
    message: `tumwater does not answer contract ${TUMWATER_CONTRACT} — this build answers 1, 2; update tumwater or the plugin so the two agree`,
  });
});

test("runTumwaterPaseoWith: a non-JSON failure answers with the exit line and the trimmed stderr", async () => {
  const answer = await runTumwaterPaseoWith(
    failingExec({ stdout: "not json", stderr: "  tumwater: unknown command  \n", message: "exit 1" }),
    ["paseo", "status"],
  );
  assert.deepEqual(answer, {
    ok: false,
    message: `tumwater paseo paseo status --contract ${TUMWATER_CONTRACT} failed: tumwater: unknown command`,
  });
});

test("runTumwaterPaseoWith: a failure with no stderr falls back to the rejection's message", async () => {
  const answer = await runTumwaterPaseoWith(failingExec({ message: "Command failed with code 7" }), ["paseo", "stop"]);
  assert.deepEqual(answer, {
    ok: false,
    message: `tumwater paseo paseo stop --contract ${TUMWATER_CONTRACT} failed: Command failed with code 7`,
  });
});

test("runTumwaterPaseoWith: a rejection with no message falls back to the command-failed sentence", async () => {
  // The exec seam's contract: a rejection carries `code`, `stdout`, `stderr`, and `message`
  // "when the platform or child provides them" — a failure object without a message must still
  // answer, with the fallback sentence the caller shows the user verbatim.
  const answer = await runTumwaterPaseoWith(failingExec({ code: "EACCES" }), ["paseo", "status"]);
  assert.deepEqual(answer, {
    ok: false,
    message: `tumwater paseo paseo status --contract ${TUMWATER_CONTRACT} failed: the command failed`,
  });
});

test("runTumwaterPaseoWith: a successful run that printed no JSON says the install may be too old", async () => {
  const answer = await runTumwaterPaseoWith(okExec("Hello from tumwater").exec, ["paseo", "status"]);
  assert.deepEqual(answer, {
    ok: false,
    message: `tumwater paseo paseo status --contract ${TUMWATER_CONTRACT} printed no JSON — the install may be older than tumwater ${TUMWATER_FLOOR}, the first with the \`paseo\` command; update tumwater`,
  });
});

test("failureAnswer: a parsed answer with no message and no contract error falls to the stderr detail", () => {
  assert.deepEqual(
    failureAnswer(["paseo", "status"], '{"ok":false}', "bad exit", "fallback sentence"),
    { ok: false, message: "tumwater paseo paseo status failed: bad exit" },
  );
  assert.deepEqual(
    failureAnswer(["paseo", "status"], '{"ok":false}', "   ", "fallback sentence"),
    { ok: false, message: "tumwater paseo paseo status failed: fallback sentence" },
  );
  assert.deepEqual(
    failureAnswer(["paseo", "status"], `{"error":"contract"}`, "", "fallback sentence"),
    {
      ok: false,
      message: `tumwater does not answer contract ${TUMWATER_CONTRACT} — this build answers ?; update tumwater or the plugin so the two agree`,
    },
  );
  assert.deepEqual(
    failureAnswer(["paseo", "status"], "not json at all", "", "fallback sentence"),
    { ok: false, message: "tumwater paseo paseo status failed: fallback sentence" },
  );
});
