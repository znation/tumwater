/** The `/report` ACP command: handler calls and refusals over a fake usageReport dep, and the
 * default dep's seam over a fixture repo against the CLI's own `tumwater report` output. */
import test from "node:test";
import assert from "node:assert/strict";
import { availableCommandNames, defaultTeamControlDeps, runAcpCommand, type CommandContext, type TeamControlDeps } from "../src/acp/acp-commands.js";
import { atLocalTs as at } from "./helpers/oracles.js";
import { writeEvents } from "./fixtures/log-fixtures.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { cli } from "./helpers/cli-harness.js";

const ctx = (over?: Partial<CommandContext>): CommandContext => ({ root: "/repo", initialized: true, ...over });

/** The default deps with a recording usageReport and a fixed role list. */
function fakeDeps(): { deps: TeamControlDeps; calls: unknown[][] } {
  const calls: unknown[][] = [];
  const deps: TeamControlDeps = {
    ...defaultTeamControlDeps(),
    knownRoleIds: () => ["director", "feature", "qa"],
    usageReport: (root, days, roles, failures) => {
      calls.push([root, days, roles, failures]);
      return "usage report text";
    },
  };
  return { deps, calls };
}

test("/report answers the usage report for the last 14 days, unscoped", async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(await runAcpCommand("/report", ctx(), deps), "usage report text");
  assert.deepEqual(calls, [["/repo", 14, null, false]]);
});

test("/report --days 7 --role feature,qa --failures passes the parsed flags, in any order", async () => {
  const { deps, calls } = fakeDeps();
  await runAcpCommand("/report --days 7 --role feature,qa --failures", ctx(), deps);
  await runAcpCommand("/report --failures --role feature,qa --days 7", ctx(), deps);
  assert.deepEqual(calls, [
    ["/repo", 7, ["feature", "qa"], true],
    ["/repo", 7, ["feature", "qa"], true],
  ]);
});

test("/report refusals call no dep and answer the CLI's own wording", async () => {
  const cases: [string, RegExp][] = [
    ["/report --days 0", /--days needs a positive integer/],
    ["/report --days 91", /--days must be between 1 and 90/],
    ["/report --days", /--days needs a value/],
    ["/report --role nosuch", /unknown role: nosuch/],
    ["/report --days 3 --days 4", /--days may only be given once/],
    ["/report --since 2h", /report takes --days <n>/],
    ["/report --json", /report takes --days <n>/],
    ["/report -f", /report takes --days <n>/],
    ["/report extra", /report takes --days <n>/],
  ];
  for (const [text, pattern] of cases) {
    const { deps, calls } = fakeDeps();
    await assert.rejects(runAcpCommand(text, ctx(), deps), pattern, text);
    assert.deepEqual(calls, [], `${text} must not call usageReport`);
  }
});

test("/help lists /report, and an uninitialized session still offers only help, init and status", () => {
  const { deps } = fakeDeps();
  assert.ok(availableCommandNames(ctx(), deps).includes("report"));
  assert.deepEqual(availableCommandNames(ctx({ initialized: false }), deps).sort(), ["help", "init", "status"]);
});

test("/report text equals the CLI's report for the same flags, minus the trailing newline", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: at(1), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 500, costUsd: 0.5 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "qa", type: "run_end", run: 2, result: "no_change", tokens: 42 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const deps = defaultTeamControlDeps();
  const expected = async (args: string[]) => (await cli(root, "report", ...args)).stdout.replace(/\n$/, "");
  assert.equal(await runAcpCommand("/report --days 3", ctx({ root }), deps), await expected(["--days", "3"]));
  assert.equal(await runAcpCommand("/report --days 3 --role feature", ctx({ root }), deps), await expected(["--days", "3", "--role", "feature"]));
  assert.equal(await runAcpCommand("/report --days 3 --failures", ctx({ root }), deps), await expected(["--days", "3", "--failures"]));
});
