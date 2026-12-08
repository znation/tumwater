/** The pure half of the status RPC glue (plans/paseo-plugin.md part 4/13): the argv
 * `fetchStatusRows` puts on the CLI, and what `parseStatusAnswer` makes of the answer the CLI
 * resolves to. The runner is injected the way the suite injects every CLI seam, and the row
 * check stands in for `statusRowSchema.safeParse` (zod lives only under paseo-plugin/); the
 * schema's own keys stay pinned to what src/paseo emits by test/paseo-plugin.test.ts's text
 * check, and this file pins the branches around it: the no-call handshake, the argv shape, the
 * runner's failure passthrough, and the three ways a disagreeing answer must fail the whole
 * call. */

import test from "node:test";
import assert from "node:assert/strict";
import {
  fetchStatusRowsWith,
  parseStatusAnswer,
  statusArgs,
  type RowCheck,
  type StatusRunner,
} from "../paseo-plugin/server/status-rows.js";

/** A row check that stands in for the schema: a row is understood when it is an object whose
 * `cwd` is a string, and the row it returns is what the shell would push through. */
const checkCwdRow: RowCheck<{ cwd: string }> = (entry) => {
  if (typeof entry === "object" && entry !== null && typeof (entry as { cwd?: unknown })["cwd"] === "string")
    return { ok: true, row: { cwd: (entry as { cwd: string })["cwd"] } };
  return { ok: false };
};

/** A runner that answers what the test hands it and records the argv it was asked with. */
function fakeRunner(answer: { ok: true; value: unknown } | { ok: false; message: string }): {
  run: StatusRunner;
  argvs: readonly (readonly string[])[];
} {
  const argvs: (readonly string[])[] = [];
  return {
    argvs,
    run: async (argv) => {
      argvs.push(argv);
      return answer;
    },
  };
}

test("no cwds: no call, and the answer carries no rows", async () => {
  const { run, argvs } = fakeRunner({ ok: false, message: "the runner must not be called" });
  const answer = await fetchStatusRowsWith<{ cwd: string }>([], run, checkCwdRow);
  assert.deepEqual(answer, { ok: true, rows: [] });
  assert.deepEqual(argvs, []);
});

test("statusArgs: one --cwd per directory, in order; the handshake names none", () => {
  // The CLI parses `--cwd` as repeatable with one value per occurrence (src/cli/cli-paseo.ts),
  // and with no `--cwd` it answers the `{ contract, tumwaterVersion, checkouts: [] }` handshake.
  assert.deepEqual(statusArgs(["/repo/a", "/repo/b"]), ["paseo", "status", "--cwd", "/repo/a", "--cwd", "/repo/b"]);
  assert.deepEqual(statusArgs([]), ["paseo", "status"]);
});

test("the call asks for every directory in one argv", async () => {
  const { run, argvs } = fakeRunner({ ok: true, value: { checkouts: [] } });
  const answer = await fetchStatusRowsWith<{ cwd: string }>(["/repo/a", "/repo/b"], run, checkCwdRow);
  assert.deepEqual(answer, { ok: true, rows: [] });
  assert.deepEqual(argvs, [["paseo", "status", "--cwd", "/repo/a", "--cwd", "/repo/b"]]);
});

test("a failed CLI answer surfaces its message unchanged", async () => {
  const { run } = fakeRunner({ ok: false, message: "tumwater was not found on this machine's PATH" });
  const answer = await fetchStatusRowsWith<{ cwd: string }>(["/repo"], run, checkCwdRow);
  assert.deepEqual(answer, { ok: false, message: "tumwater was not found on this machine's PATH" });
});

test("an answer that is not an object fails the call", () => {
  for (const value of [null, "text", 42]) {
    const answer = parseStatusAnswer(value, checkCwdRow);
    assert.deepEqual(answer, {
      ok: false,
      message: "tumwater paseo status answered something other than an object",
    });
  }
});

test("an answer without a checkouts array fails the call", () => {
  for (const value of [{}, { checkouts: "x" }, { checkout: [] }]) {
    const answer = parseStatusAnswer(value, checkCwdRow);
    assert.deepEqual(answer, {
      ok: false,
      message: "tumwater paseo status answered no checkouts list",
    });
  }
});

test("a row the check rejects fails the whole call, with no partial rows", () => {
  const answer = parseStatusAnswer(
    { checkouts: [{ cwd: "/repo" }, 42] },
    checkCwdRow,
  );
  assert.deepEqual(answer, {
    ok: false,
    message:
      "tumwater paseo status answered a row this plugin does not understand — update tumwater and the plugin so the two agree",
  });
});

test("rows come back in the CLI's order, exactly as the row check parsed them", () => {
  // The shell pushes the schema's parsed row (`parsed.data`), not the raw entry — pin that the
  // rows here are whatever the check returned, and in the answer's order.
  const answer = parseStatusAnswer(
    { checkouts: [{ cwd: "/repo/b" }, { cwd: "/repo/a" }] },
    checkCwdRow,
  );
  assert.deepEqual(answer, { ok: true, rows: [{ cwd: "/repo/b" }, { cwd: "/repo/a" }] });
});
