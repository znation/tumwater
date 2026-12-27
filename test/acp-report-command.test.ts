/** The `/report` ACP command: handler calls and refusals over a fake usageReport and
 * usageReportSince dep pair, and the default dep's seam over a fixture repo against the CLI's
 * own `tumwater report` output. */
import test from "node:test";
import assert from "node:assert/strict";
import { availableCommandNames, defaultTeamControlDeps, runAcpCommand, type CommandContext, type TeamControlDeps } from "../src/acp/acp-commands.js";
import { ago, atLocalTs as at } from "./helpers/oracles.js";
import { writeEvents } from "./fixtures/log-fixtures.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { cli } from "./helpers/cli-harness.js";

const ctx = (over?: Partial<CommandContext>): CommandContext => ({ root: "/repo", initialized: true, ...over });

/** The default deps with a recording usageReport/usageReportSince pair and a fixed role list. */
function fakeDeps(): { deps: TeamControlDeps; calls: unknown[][] } {
  const calls: unknown[][] = [];
  const deps: TeamControlDeps = {
    ...defaultTeamControlDeps(),
    knownRoleIds: () => ["director", "feature", "qa"],
    usageReport: (root, days, roles, failures) => {
      calls.push(["usageReport", root, days, roles, failures]);
      return "usage report text";
    },
    usageReportSince: (root, sinceMs, untilMs, roles, failures) => {
      calls.push(["usageReportSince", root, sinceMs, untilMs, roles, failures]);
      return "windowed report text";
    },
  };
  return { deps, calls };
}

test("/report answers the usage report for the last 14 days, unscoped", async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(await runAcpCommand("/report", ctx(), deps), "usage report text");
  assert.deepEqual(calls, [["usageReport", "/repo", 14, null, false]]);
});

test("/report --days 7 --role feature,qa --failures passes the parsed flags, in any order", async () => {
  const { deps, calls } = fakeDeps();
  await runAcpCommand("/report --days 7 --role feature,qa --failures", ctx(), deps);
  await runAcpCommand("/report --failures --role feature,qa --days 7", ctx(), deps);
  assert.deepEqual(calls, [
    ["usageReport", "/repo", 7, ["feature", "qa"], true],
    ["usageReport", "/repo", 7, ["feature", "qa"], true],
  ]);
});

test("/report --since 6h answers the windowed report and does not call usageReport", async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(await runAcpCommand("/report --since 6h", ctx(), deps), "windowed report text");
  assert.deepEqual(calls, [["usageReportSince", "/repo", 6 * 60 * 60 * 1000, null, null, false]]);
});

test("/report --failures --role feature,qa --since 2d --until 1d passes the window in any order", async () => {
  const { deps, calls } = fakeDeps();
  await runAcpCommand("/report --failures --role feature,qa --since 2d --until 1d", ctx(), deps);
  await runAcpCommand("/report --since 2d --until 1d --role feature,qa --failures", ctx(), deps);
  assert.deepEqual(calls, [
    ["usageReportSince", "/repo", 2 * 24 * 60 * 60 * 1000, 24 * 60 * 60 * 1000, ["feature", "qa"], true],
    ["usageReportSince", "/repo", 2 * 24 * 60 * 60 * 1000, 24 * 60 * 60 * 1000, ["feature", "qa"], true],
  ]);
});

test("/report refusals call no dep and answer the CLI's own wording", async () => {
  const cases: [string, RegExp][] = [
    ["/report --days 0", /--days needs a positive integer/],
    ["/report --days 91", /--days must be between 1 and 90/],
    ["/report --days", /--days needs a value/],
    ["/report --role nosuch", /unknown role: nosuch/],
    ["/report --days 3 --days 4", /--days may only be given once/],
    ["/report --since 8d", /report --since is capped at 7d \(got 8d\)/],
    ["/report --since abc", /report --since needs a duration like/],
    ["/report --since", /report --since needs a value/],
    ["/report --until 1h", /report --until requires --since/],
    ["/report --since 1h --until 2h", /report --until \(2h\) must be shorter than --since \(1h\)/],
    ["/report --since 1h --days 3", /report --since cannot be combined with --days \(--days counts whole local days; --since totals a trailing window\)/],
    ["/report --since 1h --since 2h", /--since may only be given once/],
    ["/report --json", /report takes --days <n>, --since <duration>, --until <duration>, --role <id>\[,<id>\.\.\.\] and --failures — --json and -f\/--follow stay on the CLI's tumwater report/],
    ["/report -f", /report takes --days <n>/],
    ["/report extra", /report takes --days <n>/],
  ];
  for (const [text, pattern] of cases) {
    const { deps, calls } = fakeDeps();
    await assert.rejects(runAcpCommand(text, ctx(), deps), pattern, text);
    assert.deepEqual(calls, [], `${text} must not call a report dep`);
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

test("/report --since text equals the CLI's windowed report for the same flags, minus the trailing newline", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(30 * 60_000), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 500, costUsd: 0.5 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(45 * 60_000), loop: "feature", type: "run_end", run: 2, result: "error", error: "boom", tokens: 42 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(90 * 60_000), loop: "qa", type: "run_end", run: 3, result: "changed", tokens: 80 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const deps = defaultTeamControlDeps();
  // Both sides render the trailing-window line from "now" at slightly different moments, so
  // normalize ISO timestamps before comparing the rest of the text verbatim.
  const normalized = (text: string) => text.replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, "<ts>");
  const expected = async (args: string[]) => normalized((await cli(root, "report", ...args)).stdout.replace(/\n$/, ""));
  const actual = async (command: string) => normalized(await runAcpCommand(command, ctx({ root }), deps));
  assert.equal(await actual("/report --since 6h"), await expected(["--since", "6h"]));
  assert.equal(await actual("/report --since 6h --role feature"), await expected(["--since", "6h", "--role", "feature"]));
  assert.equal(await actual("/report --since 6h --failures"), await expected(["--since", "6h", "--failures"]));
});
