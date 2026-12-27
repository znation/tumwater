/** The `/history` ACP command: handler calls and refusals over a fake historyReport dep, the
 * default dep's seam over a fixture repo against the CLI's own `tumwater history` output, and
 * the docs/help pins for the row. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { availableCommandNames, defaultTeamControlDeps, helpText, runAcpCommand, type CommandContext, type TeamControlDeps } from "../src/acp/acp-commands.js";
import { renderHistoryText } from "../src/history/history.js";
import { initProject } from "../src/init/init.js";
import { writeEvents } from "./fixtures/log-fixtures.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { cli } from "./helpers/cli-harness.js";
import { repoRoot } from "./helpers/repo-root.js";

const ctx = (over?: Partial<CommandContext>): CommandContext => ({ root: "/repo", initialized: true, ...over });

/** The default deps with a recording historyReport and a fixed role list. */
function fakeDeps(): { deps: TeamControlDeps; calls: unknown[][] } {
  const calls: unknown[][] = [];
  const deps: TeamControlDeps = {
    ...defaultTeamControlDeps(),
    knownRoleIds: () => ["director", "feature", "qa"],
    historyReport: (root, args) => {
      calls.push([root, [...args]]);
      return "history report text";
    },
  };
  return { deps, calls };
}

test("/history passes the rest unchanged for the table, window and model-tally forms", async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(await runAcpCommand("/history --role feature -n 5", ctx(), deps), "history report text");
  assert.equal(await runAcpCommand("/history --result problems --since 2h", ctx(), deps), "history report text");
  assert.equal(await runAcpCommand("/history --summary --by model", ctx(), deps), "history report text");
  assert.deepEqual(calls, [
    ["/repo", ["--role", "feature", "-n", "5"]],
    ["/repo", ["--result", "problems", "--since", "2h"]],
    ["/repo", ["--summary", "--by", "model"]],
  ]);
});

test("/history refuses --json, -f and --follow with the usage sentence and calls no dep", async () => {
  for (const text of ["/history --json", "/history -f", "/history --follow", "/history --summary --json"]) {
    const { deps, calls } = fakeDeps();
    await assert.rejects(runAcpCommand(text, ctx(), deps), /history takes --role <id>\[,<id>\.\.\.\], -n <count>/, text);
    assert.deepEqual(calls, [], `${text} must not call historyReport`);
  }
});

test("/history --grep --json treats --json as the pattern and calls the dep", async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(await runAcpCommand("/history --grep --json", ctx(), deps), "history report text");
  assert.deepEqual(calls, [["/repo", ["--grep", "--json"]]]);
});

test("/history handler refusals call no dep and answer the CLI's own wording", async () => {
  const cases: [string, RegExp][] = [
    ["/history -n 0", /-n needs a positive integer/],
    ["/history --nope", /unknown argument: --nope/],
    ["/history extra", /unknown argument: extra/],
    ["/history --role feature --role qa", /--role may only be given once/],
    ["/history --grep", /history --grep needs a pattern/],
  ];
  for (const [text, pattern] of cases) {
    const { deps, calls } = fakeDeps();
    await assert.rejects(runAcpCommand(text, ctx(), deps), pattern, text);
    assert.deepEqual(calls, [], `${text} must not call historyReport`);
  }
});

test("/history parser refusals answer the CLI's own wording verbatim", async () => {
  const root = makeRepo();
  await initProject(root, "acp history refusals");
  const deps = defaultTeamControlDeps();
  const cases: [string[], RegExp][] = [
    [["--result", "bogus"], /merged, none, refused, problems/],
    [["--by", "model"], /history --by needs --summary \(it picks how the summary groups runs\)/],
    [["--since", "8d"], /history --since is capped at 7d \(got 8d\)/],
    [["--until", "1h"], /history --until requires --since/],
  ];
  for (const [args, pattern] of cases) {
    const cliText = (await cli(root, "history", ...args)).stderr.replace(/^tumwater: /, "").replace(/\n$/, "");
    assert.match(cliText, pattern, `CLI wording for ${args.join(" ")}`);
    await assert.rejects(
      runAcpCommand(`/history ${args.join(" ")}`, ctx({ root }), deps),
      (err: Error) => {
        assert.equal(err.message, cliText, `ACP refusal for ${args.join(" ")}`);
        return true;
      },
      args.join(" "),
    );
  }
});

test("/help lists /history, an uninitialized session still offers only help, init and status, and docs/paseo.md names the same row", () => {
  const { deps } = fakeDeps();
  assert.ok(availableCommandNames(ctx(), deps).includes("history"));
  const hint = "[--role <id>[,<id>...]] [-n <count>] [--since <duration> [--until <duration>]] [--grep <text>] [--result <class>[,<class>...]] [--model <selector>[,...]] [--summary] [--by role|model]";
  assert.ok(helpText(ctx(), deps).includes(`/history ${hint} — completed runs, newest first`));
  assert.deepEqual(availableCommandNames(ctx({ initialized: false }), deps).sort(), ["help", "init", "status"]);
  const doc = fs.readFileSync(path.join(repoRoot(fileURLToPath(import.meta.url)), "docs/paseo.md"), "utf8");
  const docHint = hint.replace("role|model", "role\\|model");
  assert.ok(doc.includes(`| \`/history ${docHint}\` | completed runs, newest first`), "docs/paseo.md names /history with the same input hint");
});

test("/history text equals the CLI's history for the same flags, minus the trailing newline, and renderHistoryText agrees", async () => {
  const root = makeRepo();
  await initProject(root, "acp history");
  const now = Date.now();
  writeEvents(root, [
    { ts: now - 30 * 60_000, loop: "feature", type: "run_end", run: 7, result: "changed", summary: "added a widget", tokens: 2400, costUsd: 0.02 }, // retired-name-ok: legacy event field in a fixture
    { ts: now - 20 * 60_000, loop: "qa", type: "run_end", run: 2, result: "no_change", summary: "tidied docs" }, // retired-name-ok: legacy event field in a fixture
    { ts: now - 10 * 60_000, loop: "feature", type: "run_end", run: 8, result: "error", summary: "failed run", error: "pi unreachable" }, // retired-name-ok: legacy event field in a fixture
  ]);
  const deps = defaultTeamControlDeps();
  const expected = async (args: string[]) => (await cli(root, "history", ...args)).stdout.replace(/\n$/, "");
  const cases: string[][] = [
    [],
    ["--role", "feature"],
    ["--result", "problems"],
    ["--grep", "widget"],
    ["--summary"],
    ["--summary", "--by", "model"],
  ];
  for (const args of cases) {
    const cliText = await expected(args);
    const acpText = await runAcpCommand(`/history ${args.join(" ")}`.trim(), ctx({ root }), deps);
    assert.equal(acpText, cliText, `ACP /history ${args.join(" ")} differs from tumwater history`);
    assert.equal(renderHistoryText(root, args), cliText, `renderHistoryText(${args.join(" ")}) differs from tumwater history`);
  }
});
