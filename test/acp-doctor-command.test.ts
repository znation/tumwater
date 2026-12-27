/** The `/doctor` ACP command: handler calls and refusals over a fake doctorReport dep, and the
 * default dep's seam over a fixture repo against the CLI's own `tumwater doctor` output. */
import test from "node:test";
import assert from "node:assert/strict";
import { availableCommandNames, defaultTeamControlDeps, helpText, runAcpCommand, type CommandContext, type TeamControlDeps } from "../src/acp/acp-commands.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { cli } from "./helpers/cli-harness.js";

const ctx = (over?: Partial<CommandContext>): CommandContext => ({ root: "/repo", initialized: true, ...over });

/** The default deps with a recording doctorReport. */
function fakeDeps(): { deps: TeamControlDeps; calls: unknown[][] } {
  const calls: unknown[][] = [];
  const deps: TeamControlDeps = {
    ...defaultTeamControlDeps(),
    doctorReport: async (root, only, problems) => {
      calls.push([root, only === undefined ? undefined : [...only], problems]);
      return "doctor report text";
    },
  };
  return { deps, calls };
}

test("/doctor answers every check's report, and /doctor --problems the problems-only one", async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(await runAcpCommand("/doctor", ctx(), deps), "doctor report text");
  assert.equal(await runAcpCommand("/doctor --problems", ctx(), deps), "doctor report text");
  assert.deepEqual(calls, [
    ["/repo", undefined, false],
    ["/repo", undefined, true],
  ]);
});

test("/doctor passes the named checks in the order given, and a multi-word name stays one name", async () => {
  const { deps, calls } = fakeDeps();
  await runAcpCommand("/doctor provider contention init", ctx(), deps);
  await runAcpCommand("/doctor NODE binary node", ctx(), deps);
  await runAcpCommand("/doctor init --problems init", ctx(), deps);
  assert.deepEqual(calls, [
    ["/repo", ["provider contention", "init"], false],
    ["/repo", ["node binary", "node"], false],
    ["/repo", ["init"], true],
  ]);
});

test("/doctor refusals call no dep and answer the CLI's own wording", async () => {
  const cases: [string, RegExp][] = [
    ["/doctor contention", /unknown check "contention" — \/doctor with no check names lists every check by name/],
    ["/doctor provder contention", /unknown check "provder" — \/doctor with no check names lists every check by name/],
    ["/doctor --kill-orphans", /doctor takes check names and --problems/],
    ["/doctor --json", /doctor takes check names and --problems/],
    ["/doctor -f", /doctor takes check names and --problems/],
    ["/doctor --list-checks", /doctor takes check names and --problems/],
    ["/doctor --grep x", /doctor takes check names and --problems/],
    ["/doctor --problems --problems", /--problems may only be given once/],
  ];
  for (const [text, pattern] of cases) {
    const { deps, calls } = fakeDeps();
    await assert.rejects(runAcpCommand(text, ctx(), deps), pattern, text);
    assert.deepEqual(calls, [], `${text} must not call doctorReport`);
  }
});

test("/help lists /doctor, and an uninitialized session still offers only help, init and status", () => {
  const { deps } = fakeDeps();
  assert.ok(availableCommandNames(ctx(), deps).includes("doctor"));
  assert.ok(helpText(ctx(), deps).includes("/doctor [<check>...] [--problems] — the health report"));
  assert.deepEqual(availableCommandNames(ctx({ initialized: false }), deps).sort(), ["help", "init", "status"]);
});

test("/doctor init brief text equals the CLI's doctor for the same checks, minus the trailing newline", async () => {
  const root = makeRepo();
  const deps = defaultTeamControlDeps();
  const expected = async (args: string[]) => (await cli(root, "doctor", ...args)).stdout.replace(/\n$/, "");
  assert.equal(await runAcpCommand("/doctor init brief", ctx({ root }), deps), await expected(["init", "brief"]));
  assert.equal(
    await runAcpCommand("/doctor init brief --problems", ctx({ root }), deps),
    await expected(["init", "brief", "--problems"]),
  );
  // An ok row makes --problems hide it, so the seam covers both render choices; init and
  // brief alone are both non-ok, so they render the same either way.
  assert.equal(await runAcpCommand("/doctor config key names", ctx({ root }), deps), await expected(["config key names"]));
  assert.equal(
    await runAcpCommand("/doctor config key names --problems", ctx({ root }), deps),
    await expected(["config key names", "--problems"]),
  );
});
