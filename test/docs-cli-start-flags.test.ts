// Pins docs/cli.md's "Start the team" fenced block's `tumwater start` flag claims — and the
// init flags the done init pin left open — to the code that emits them, so a changed guard
// sentence, cap, exit code, log path, badge phrase or init rule breaks a test instead of
// drifting the doc. Measured 2026-12-13 against: `cmdStart`'s pre-boot guards in
// src/cli/cli-start.ts (`assertDashboardOnlyFlags`, `assertDetachRivals`, `assertJsonMode`,
// driven in-process through the exported command), `guiChildPlan`/`dashboardChildEnv` in
// src/cli/cli-start-supervisor.ts (the dashboard-child forwarding), `DEFAULT_DASHBOARD_PORT`
// in src/gui/gui-command.ts, `parseRunWindow`/`inheritedWindowStart`/`onceReport`/
// `windowReport`/`windowSummary` in src/cli/cli-start-summary.ts with `PAUSE_FOR_MAX_MS` in
// src/operator/pause-cap.ts and `failOverDurationCap`'s cap sentence in src/cli/cli-args.ts,
// `ONCE_FAILED_EXIT_CODE`/`RUN_WINDOW_START_ENV` in src/process/supervisor.ts, `startLogPath`
// in src/paths.ts, `runWindowBadge` in src/ui/badges.ts, `startTeamDetached`'s child-flag
// filter in src/cli/cli-start-detach.ts, `runStartupCheck`'s branch resolution in
// src/gates/startup-gates.ts, and `parseInitArgs` in src/cli/cli-command-args.ts with
// `initProject`'s validation jobs in src/init/init.ts. test/docs-cli-start.test.ts pins the
// block's `init --json` claims; test/cli-start.test.ts, test/cli-start-guards.test.ts,
// test/cli-start-once.test.ts, test/cli-start-window.test.ts, test/start-detach.test.ts and
// test/cli-logs-start-log.test.ts pin the behavior without reading the doc. Tests only; no
// behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { EventEmitter } from "node:events";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { expectFail, expectFailAsync, expectOk } from "./helpers/exit-capture.js";
import { oneLine } from "./helpers/oracles.js";
import { makeRepo, sh, tmpdir, writeConfig } from "./fixtures/repo-fixtures.js";
import { withPi } from "./fakes/fake-pi.js";
import { writeOrchestratorMarker } from "./fixtures/log-fixtures.js";
import { initProject } from "../src/init/init.js";
import { parseInitArgs } from "../src/cli/cli-command-args.js";
import { cmdStart } from "../src/cli/cli-start.js";
import { dashboardChildEnv, guiChildPlan } from "../src/cli/cli-start-supervisor.js";
import { GUI_TOKEN_ENV, parseRoleListFlag } from "../src/cli/cli-args.js";
import { DEFAULT_DASHBOARD_PORT } from "../src/gui/gui-command.js";
import { PAUSE_FOR_MAX_MS } from "../src/operator/pause-cap.js";
import { DAY_MS, humanUntil } from "../src/text/datetime.js";
import { durationLabel } from "../src/text/duration.js";
import { ONCE_FAILED_EXIT_CODE, RUN_WINDOW_START_ENV } from "../src/process/supervisor.js";
import {
  inheritedWindowStart,
  onceReport,
  parseRunWindow,
  windowReport,
  windowSummary,
} from "../src/cli/cli-start-summary.js";
import { startLogPath } from "../src/paths.js";
import { runWindowBadge } from "../src/ui/badges.js";
import { runStartupCheck } from "../src/gates/startup-gates.js";
import { defaultConfig, knownRoleIds } from "../src/config/config.js";
import { runnerIds } from "../src/roles/runner-ids.js";
import { freshRunnerState, saveRunnerState } from "../src/runner/runner-state.js";
import { startTeamDetached, type DetachSpawn } from "../src/cli/cli-start-detach.js";
import { PROMPT_START } from "../src/brief/brief.js";
import { BRIEF_MARKER_REFUSAL } from "../src/text/phrases.js";
import type { HistorySummaryRow } from "../src/history/history-data.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));
const DOC_PATH = `${ROOT}/docs/cli.md`;

/** The Start-the-team block: from its heading to the next `##` heading. */
function startBlock(): string {
  const doc = fs.readFileSync(DOC_PATH, "utf8");
  const start = doc.indexOf("## Start the team");
  assert.notEqual(start, -1, "docs/cli.md no longer has a `## Start the team` section");
  const rest = doc.slice(start + "## Start the team".length);
  const end = rest.indexOf("\n## ");
  assert.notEqual(end, -1, "the `## Start the team` section never ends with a `##` heading");
  return rest.slice(0, end);
}

/** The block's text with each bash-comment `#` marker and the line breaks removed, and every
 * whitespace run collapsed to one space, so a claim that wraps across comment lines reads as
 * one flowing sentence whatever the comment's indentation. */
function blockText(): string {
  return oneLine(
    startBlock()
      .split("\n")
      .map((line) => line.replace(/^\s*#\s?/, ""))
      .join(" "),
  );
}

/** A source file's text, for the wiring claims no exported seam carries. */
function srcText(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

// --- the --gui dashboard flags ---

test("docs-cli-start-flags: the --gui dashboard address is http://127.0.0.1:<DEFAULT_DASHBOARD_PORT>", () => {
  assert.equal(DEFAULT_DASHBOARD_PORT, 7180, "the dashboard's default port is 7180");
  assert.ok(
    blockText().includes(`http://127.0.0.1:${DEFAULT_DASHBOARD_PORT}`),
    `the block must claim the dashboard at http://127.0.0.1:${DEFAULT_DASHBOARD_PORT}, ` +
      "the port DEFAULT_DASHBOARD_PORT names",
  );
});

test("docs-cli-start-flags: --port without --gui is refused naming the tumwater gui --port <n> twin the block claims", async () => {
  const dir = tmpdir();
  const stderr = await expectFailAsync(() => cmdStart(dir, ["--port", "8080"]));
  assert.match(stderr, /--port is only valid with --gui/);
  // The guard's own sentence names the standalone twin; the block's parenthetical must name
  // the same form, so the doc's twin claim cannot drift from the guard's.
  assert.ok(
    stderr.includes("the standalone dashboard is `tumwater gui --port <n>`"),
    `the --port guard must name the tumwater gui --port <n> twin: ${stderr}`,
  );
  assert.ok(
    blockText().includes("(the `tumwater gui --port <n>` twin)"),
    "the block must claim --port <n> as the `tumwater gui --port <n>` twin",
  );
});

test("docs-cli-start-flags: --all-interfaces without --gui is refused naming its tumwater gui twin", async () => {
  const dir = tmpdir();
  const stderr = await expectFailAsync(() => cmdStart(dir, ["--all-interfaces"]));
  assert.match(stderr, /--all-interfaces is only valid with --gui/);
  assert.ok(
    stderr.includes("the standalone dashboard is `tumwater gui --all-interfaces`"),
    `the --all-interfaces guard must name the tumwater gui --all-interfaces twin: ${stderr}`,
  );
  assert.ok(
    blockText().includes("the `tumwater gui` twins"),
    "the block must claim --all-interfaces/--token as the `tumwater gui` twins",
  );
});

test("docs-cli-start-flags: --token without --gui is refused naming its tumwater gui twin", async () => {
  const dir = tmpdir();
  const stderr = await expectFailAsync(() => cmdStart(dir, ["--token", "s3cret"]));
  assert.match(stderr, /--token is only valid with --gui/);
  assert.ok(
    stderr.includes("the standalone dashboard is `tumwater gui --token <secret>`"),
    `the --token guard must name the tumwater gui --token <secret> twin: ${stderr}`,
  );
  assert.ok(
    blockText().includes("--token <secret>"),
    "the block must claim --token <secret> as a dashboard flag",
  );
});

test("docs-cli-start-flags: the dashboard flags forward onto the dashboard child", () => {
  // The block claims --all-interfaces and --token "forward onto the dashboard child":
  // guiChildPlan is the plan the supervisor spawns the dashboard child from — --port and
  // --all-interfaces ride the child's args, the token rides its env (never argv), and the
  // supervized orchestrator generation gets none of them.
  const plan = guiChildPlan(["--gui", "--port", "9000", "--all-interfaces", "--token", "s3cret"]);
  assert.equal(plan.spawnGui, true, "--gui spawns the dashboard child");
  assert.deepEqual(
    plan.guiArgs,
    ["--port", "9000", "--all-interfaces"],
    "the valued and bare dashboard flags forward onto the child's args",
  );
  assert.equal(plan.guiToken, "s3cret", "the token reaches the child through its env");
  assert.ok(
    !plan.guiArgs.includes("--token"),
    "the token must never ride the child's argv (world-readable process table)",
  );
  assert.deepEqual(plan.orchestratorArgs, [], "the orchestrator generation gets no dashboard flags");
  const env = dashboardChildEnv("CHILD_MARKER", "s3cret", 4242);
  assert.equal(env["CHILD_MARKER"], "4242");
  assert.equal(env[GUI_TOKEN_ENV], "s3cret", "the gate token rides the child's env");
  assert.equal(
    dashboardChildEnv("CHILD_MARKER", undefined, 4242)[GUI_TOKEN_ENV],
    undefined,
    "no token, no env entry",
  );
  assert.ok(
    blockText().includes("both forward onto the dashboard child"),
    "the block must claim the dashboard flags forward onto the dashboard child",
  );
});

// --- the --for window ---

test("docs-cli-start-flags: the --for cap is PAUSE_FOR_MAX_MS, which the block spells 90d", () => {
  assert.equal(PAUSE_FOR_MAX_MS, 90 * DAY_MS, "the cap is 90 days");
  assert.equal(durationLabel(PAUSE_FOR_MAX_MS), "90d", "the cap's label is 90d");
  assert.ok(
    blockText().includes(`capped at ${durationLabel(PAUSE_FOR_MAX_MS)}`),
    `the block must claim the window is capped at ${durationLabel(PAUSE_FOR_MAX_MS)}`,
  );
  // The block's own example: `tumwater start --for 2h` parses to the duration it names.
  assert.equal(expectOk(() => parseRunWindow(["--for", "2h"], false)), 2 * 60 * 60 * 1000);
  assert.ok(blockText().includes("tumwater start --for 2h --json"), "the block's --json example");
});

test("docs-cli-start-flags: an over-cap --for is refused naming both bounds", () => {
  const over = expectFail(() => parseRunWindow(["--for", "91d"], false));
  assert.equal(over.code, 1);
  const expected =
    `tumwater: start --for is capped at ${durationLabel(PAUSE_FOR_MAX_MS)} ` +
    `(got ${durationLabel(91 * DAY_MS)})\n`;
  assert.equal(over.stderr, expected, "the cap sentence names the command, the cap and the value");
});

test("docs-cli-start-flags: the window prints a per-role summary, and --json the same as one JSON object", () => {
  const row = (role: string, over: Partial<HistorySummaryRow> = {}): HistorySummaryRow => ({
    role,
    runs: 0,
    changes: 0,
    none: 0,
    refused: 0,
    problems: 0,
    tokens: 0,
    costUsd: 0,
    lastChangeTs: null,
    ...over,
  });
  const clean = row("clean", { runs: 1, changes: 1 });
  const total = row("(all)", { runs: 1, changes: 1 });
  const summary = { roles: [clean], total };
  // The --json object: one document carrying the window label, the per-role rows and the total.
  const report = windowReport("2h", summary, true);
  assert.deepEqual(Object.keys(report), ["window", "covered", "roles", "total"]);
  assert.deepEqual(report, { window: "2h", covered: true, roles: [clean], total });
  // The prose: the window line first, then the per-role table (a run-count window renders one).
  const text = windowSummary("2h", summary, true);
  const lines = text.split("\n");
  assert.equal(
    lines[0],
    `for 2h: ${total.runs} run — ${total.changes} changes, ${total.none} none, ` +
      `${total.refused} refused, ${total.problems} problems`,
    "the window line carries the label and the total's counts",
  );
  assert.ok(lines.length > 1, "a window with runs prints the per-role table after the window line");
  const block = blockText();
  assert.ok(
    block.includes("print a per-role summary of the window, and exit"),
    "the block must claim the window prints a per-role summary and exits",
  );
  assert.ok(
    block.includes("add --json to print that summary as one JSON object"),
    "the block must claim --json prints the summary as one JSON object",
  );
});

test("docs-cli-start-flags: one window across updates — generations inherit the supervisor's window start", () => {
  // The block claims "(one window across updates)": a self-redeploy's child generation adopts
  // the supervisor's RUN_WINDOW_START_ENV mark instead of starting a new window, and the
  // deadline arms from the inherited start, so the window spans every generation.
  assert.equal(RUN_WINDOW_START_ENV, "TUMWATER_RUN_WINDOW_START");
  assert.equal(inheritedWindowStart("1000", 5000), 1000, "a valid past mark is adopted");
  assert.equal(inheritedWindowStart(undefined, 5000), 5000, "no mark starts the window now");
  assert.equal(inheritedWindowStart("9999", 5000), 5000, "a future mark reads as now");
  assert.equal(inheritedWindowStart("0x10", 5000), 5000, "a malformed mark reads as now");
  assert.match(
    srcText("src/cli/cli-start-supervisor.ts"),
    /windowEnv = forMs !== null \? \{ \[RUN_WINDOW_START_ENV\]: String\(Date\.now\(\)\) \} : \{\}/,
    "the supervisor stamps the window start for a windowed run",
  );
  assert.match(
    srcText("src/cli/cli-start.ts"),
    /inheritedWindowStart\(process\.env\[RUN_WINDOW_START_ENV\], Date\.now\(\)\)/,
    "the generation reads the supervisor's window-start mark",
  );
  assert.match(
    srcText("src/cli/cli-start.ts"),
    /armDeadlineTimer\(Math\.max\(0, windowStart \+ forMs - Date\.now\(\)\)/,
    "the deadline arms from the inherited window start plus the window",
  );
  assert.ok(blockText().includes("(one window across updates)"), "the block's one-window claim");
});

test("docs-cli-start-flags: the window shows as `stops in …` on status and the dashboard", () => {
  const now = 1_700_000_000_000;
  const ahead = runWindowBadge(now + 3_600_000, now);
  assert.equal(ahead, ` · stops in ${humanUntil(now + 3_600_000, now)}`, "the badge's phrase");
  assert.ok(ahead.startsWith(" · stops in "), "the badge reads `stops in <duration>`");
  assert.equal(runWindowBadge(now - 1000, now), " · stopping", "a passed deadline reads stopping");
  assert.equal(runWindowBadge(undefined, now), "", "an unwindowed team carries no badge");
  // Both surfaces the block names render the one badge: the CLI status header and the
  // dashboard's team card (fed through the status payload's preformatted field).
  assert.match(srcText("src/ui/status-render.ts"), /runWindowBadge\(/, "status renders the badge");
  assert.match(
    srcText("src/ui/status-payload.ts"),
    /runWindowBadge: runWindowBadge\(/,
    "the status payload carries the badge to the dashboard",
  );
  assert.match(
    srcText("src/ui/gui/gui-client-team.ts"),
    /d\.runWindowBadge/,
    "the dashboard renders the payload's badge",
  );
  assert.ok(blockText().includes("stops in …"), "the block claims the `stops in …` badge");
});

// --- the --once round ---

test("docs-cli-start-flags: a failed run exits with ONCE_FAILED_EXIT_CODE, which the block spells", () => {
  assert.equal(ONCE_FAILED_EXIT_CODE, 3, "the once-failure exit code is 3");
  assert.ok(
    blockText().includes(`exits ${ONCE_FAILED_EXIT_CODE} if a run failed`),
    `the block must claim it exits ${ONCE_FAILED_EXIT_CODE} if a run failed`,
  );
});

test("docs-cli-start-flags: the --json round object carries totals, per-result counts, skipped roles and failures", () => {
  // The block claims --json prints "the round's totals, per-result counts, skipped roles and
  // failures as one JSON object". onceReport is the object's builder; seed one role that ran
  // once and ended in error, one that never ran, and read the four fields back.
  const repo = makeRepo();
  saveRunnerState(repo, { ...freshRunnerState("clean"), runs: 1, lastResult: "error" });
  const report = onceReport(repo, ["clean", "dedupe"], new Map([["clean", 0], ["dedupe", 0]]), undefined);
  assert.deepEqual(
    Object.keys(report),
    ["runs", "outcomes", "skipped", "failures"],
    "the round object's four fields, in the block's order",
  );
  assert.equal(report.runs, 1, "the totals: the round's run count");
  assert.deepEqual(report.outcomes, { error: 1 }, "per-result counts: each ran role's last result");
  assert.deepEqual(
    report.skipped,
    [{ role: "dedupe", reason: "idle" }],
    "skipped roles: each role that made no run, with its settle reason",
  );
  assert.deepEqual(
    report.failures,
    [{ role: "clean", result: "error" }],
    "failures: the ran roles whose last result is a failure class",
  );
  assert.ok(
    blockText().includes("the round's totals, per-result counts, skipped roles and failures"),
    "the block's --json round-object claim",
  );
});

test("docs-cli-start-flags: --role scoping keeps only the listed enabled roles", async () => {
  // The block claims --role scopes the round "to the listed roles (enabled roles only)".
  const cfg = defaultConfig();
  assert.ok(runnerIds(cfg).includes("clean"), "an enabled role has a runner");
  cfg.roles.clean!.enabled = false;
  assert.ok(
    !runnerIds(cfg).some((id) => id === "clean" || id.startsWith("clean-")),
    "a disabled role has no runner, listed or not",
  );
  assert.deepEqual(
    parseRoleListFlag(["--role", "clean,dedupe"], knownRoleIds(cfg)),
    ["clean", "dedupe"],
    "the flag parses to the listed ids",
  );
  // The enabled-only rule fires in the round's own parse: a listed disabled role is named as
  // disabled before any generation spawns.
  const repo = makeRepo();
  await initProject(repo, "start flags role scope");
  writeConfig(repo, cfg);
  await withPi("exit 0", async () => {
    const stderr = await expectFailAsync(() => cmdStart(repo, ["--once", "--role", "clean"]));
    assert.match(stderr, /clean is disabled, so a --once round cannot run it/);
  });
  assert.ok(
    blockText().includes("scope the round to the listed roles (enabled roles only)"),
    "the block's --role scoping claim",
  );
});

test("docs-cli-start-flags: --json is only valid with --once, --for or --detach, the rival the block names", async () => {
  const repo = makeRepo();
  await initProject(repo, "start flags json rival");
  await withPi("exit 0", async () => {
    const stderr = await expectFailAsync(() => cmdStart(repo, ["--json"]));
    assert.equal(
      stderr,
      "tumwater: --json is only valid with --once, --for or --detach\n",
      "the guard's own sentence",
    );
  });
  assert.ok(
    blockText().includes("(only with --once, --for or --detach)"),
    "the block must claim --json applies only with --once, --for or --detach",
  );
});

// --- the --branch target ---

test("docs-cli-start-flags: start --branch merges into the named branch and is refused when it does not exist", async () => {
  // The block claims --branch <name> merges "into that branch instead of baseBranch in
  // tumwater.json or the checked-out branch; it must exist". runStartupCheck's branch
  // resolution is the one answer cmdStart fails on: branchArg wins, then baseBranch, then the
  // checked-out branch — and an explicit name that does not exist is refused, naming it.
  const repo = makeRepo();
  await initProject(repo, "start flags branch");
  sh(repo, "git", "branch", "base-x");
  sh(repo, "git", "branch", "feature-x");
  const cfg = defaultConfig();
  cfg.baseBranch = "base-x";
  writeConfig(repo, cfg);
  await withPi("exit 0", async () => {
    const named = await runStartupCheck(repo, "feature-x");
    assert.ok(!("problem" in named), JSON.stringify(named));
    assert.equal(named.mainBranch, "feature-x", "branchArg wins over baseBranch");
    const configured = await runStartupCheck(repo, null);
    assert.ok(!("problem" in configured), JSON.stringify(configured));
    assert.equal(
      configured.mainBranch,
      "base-x",
      "baseBranch wins over the checked-out branch (main)",
    );
    const missing = await runStartupCheck(repo, "no-such-branch");
    assert.ok("problem" in missing, "a branch that does not exist refuses startup");
    assert.match(
      missing.problem,
      /^branch no-such-branch does not exist \(branches: /,
      "the refusal names the branch and the branches that do exist",
    );
    assert.ok(missing.problem.includes("main"), "the existing branches are listed");
  });
  assert.ok(
    blockText().includes("merge into that branch instead of baseBranch in tumwater.json or the checked-out branch; it must exist"),
    "the block's --branch claim",
  );
});

// --- the --detach launcher ---

test("docs-cli-start-flags: the detach log is .tumwater/log/start.log, the path the block quotes", () => {
  const repo = makeRepo();
  const log = startLogPath(repo);
  assert.equal(
    path.relative(repo, log),
    path.join(".tumwater", "log", "start.log"),
    "the log lives at .tumwater/log/start.log under the repo",
  );
  assert.ok(
    blockText().includes(".tumwater/log/start.log"),
    "the block must quote the same path the code writes",
  );
});

test("docs-cli-start-flags: --detach refuses --once and --role, the rivals the block names", async () => {
  // The guards fire before any boot, so no repo is needed: a one-round run leaves no
  // background team to detach, and --role scopes a --once round a background team never runs.
  const dir = tmpdir();
  const once = await expectFailAsync(() => cmdStart(dir, ["--detach", "--once"]));
  assert.match(once, /--detach refuses --once/);
  const role = await expectFailAsync(() => cmdStart(dir, ["--detach", "--role", "clean"]));
  assert.match(role, /--detach refuses --role/);
  assert.ok(
    blockText().includes("refuses --once and --role"),
    "the block must claim --detach refuses --once and --role",
  );
});

test("docs-cli-start-flags: --detach combines with --gui and the dashboard flags, spawning them onto the child", async () => {
  // The block claims --detach "combines with --gui and the dashboard flags": the launcher
  // consumes --detach (and --json) and spawns the child as a plain `start` carrying the rest —
  // --gui, --port and --all-interfaces ride the child's args, the token the child's env.
  const repo = makeRepo();
  await initProject(repo, "start flags detach compose");
  // A live orchestrator marker (this process's pid) so the launch wait reads the team as
  // running and the fake child need never exit.
  writeOrchestratorMarker(repo, []);
  const spawned: { args: string[]; env: NodeJS.ProcessEnv }[] = [];
  const spawnImpl: DetachSpawn = (_command, args, options) => {
    spawned.push({ args, env: options.env ?? {} });
    return Object.assign(new EventEmitter(), { unref() {} });
  };
  const outcome = await startTeamDetached(
    repo,
    ["--detach", "--gui", "--port", "9000", "--all-interfaces", "--token", "s3cret"],
    spawnImpl,
  );
  assert.equal(outcome.status, "started", "the team reads running, so the launch started");
  assert.equal(spawned.length, 1, "the launcher spawned the child once");
  const childArgs = spawned[0]!.args;
  assert.ok(
    childArgs[0]!.endsWith(path.join("dist", "src", "cli.js")),
    `the child re-runs the CLI entry, got ${childArgs[0]}`,
  );
  assert.equal(childArgs[1], "start", "the child re-runs the CLI's start command");
  assert.deepEqual(
    childArgs.slice(2),
    ["--gui", "--port", "9000", "--all-interfaces"],
    "--detach is consumed; --gui and the dashboard flags combine onto the child",
  );
  assert.equal(spawned[0]!.env[GUI_TOKEN_ENV], "s3cret", "the token rides the child's env");
  assert.ok(
    !childArgs.includes("--token"),
    "the token never rides the child's argv",
  );
  assert.ok(
    blockText().includes("combines with --gui and the dashboard flags"),
    "the block's --detach composition claim",
  );
});

// --- the init flags the done pin left open ---

test("docs-cli-start-flags: init --branch seeds a new repo only, refused on an existing one", async () => {
  assert.equal(parseInitArgs(["--branch", "trunk", "Build a thing."]).branch, "trunk");
  // On an existing repo the refusal names the rule and the runtime twin; nothing is written.
  const repo = makeRepo();
  await assert.rejects(
    () => initProject(repo, "Build a thing.", "trunk"),
    /--branch only seeds a new repository.*tumwater start --branch trunk/,
  );
  assert.ok(!fs.existsSync(path.join(repo, "README.md")), "the refusal wrote nothing");
  // On a new directory the branch is the one the repo is seeded on.
  const dir = tmpdir();
  const result = await initProject(dir, "Build a thing.", "trunk");
  assert.equal(result.repoInitialized, true, "init seeded a repository");
  assert.equal(result.branch, "trunk", "the new repo starts on the named branch");
  assert.ok(
    blockText().includes("(it seeds a new repo only)"),
    "the block must claim init --branch seeds a new repo only",
  );
});

test("docs-cli-start-flags: init --file reads the brief from the file", () => {
  const dir = tmpdir();
  const file = path.join(dir, "brief.md");
  const brief = "Build a tiny markdown-to-html converter CLI.";
  fs.writeFileSync(file, brief);
  const args = parseInitArgs(["--file", file]);
  assert.equal(args.prompt, brief, "the file's exact contents are the brief");
  assert.equal(args.branch, null);
  assert.ok(
    blockText().includes("add --file <path> to read the brief from a file"),
    "the block must claim --file <path> reads the brief from a file",
  );
});

test("docs-cli-start-flags: init --adopt adopts an existing repo as-is", async () => {
  assert.equal(parseInitArgs(["--adopt"]).adopt, true);
  const repo = makeRepo();
  const readme = "# Project\n\nThe project's own README, left untouched.\n";
  fs.writeFileSync(path.join(repo, "README.md"), readme);
  const result = await initProject(repo, "Build a thing.", undefined, { adopt: true });
  assert.equal(result.wasRepo, true, "the repo already existed");
  assert.equal(result.adopted, true, "--adopt adopts it");
  assert.equal(
    fs.readFileSync(path.join(repo, "README.md"), "utf8"),
    readme,
    "the repo's README is left byte-identical",
  );
  assert.ok(
    fs.readFileSync(path.join(repo, "TUMWATER.md"), "utf8").includes("Build a thing."),
    "the brief goes to TUMWATER.md instead",
  );
  assert.ok(
    blockText().includes("add --adopt to adopt an existing repo as-is"),
    "the block must claim --adopt adopts an existing repo as-is",
  );
});

test("docs-cli-start-flags: a brief carrying a tumwater:prompt marker is refused before anything is written", async () => {
  const dir = tmpdir();
  await assert.rejects(
    () => initProject(dir, `Build a ${PROMPT_START} converter.`),
    /the brief contains a tumwater:prompt marker.*reword it/s,
  );
  // The refusal precedes every side effect: the directory holds nothing at all.
  assert.deepEqual(fs.readdirSync(dir), [], "nothing was written before the refusal");
  assert.ok(
    blockText().includes("tumwater:prompt marker is refused, before anything is written"),
    "the block must claim the marker refusal precedes any write",
  );
  assert.ok(
    BRIEF_MARKER_REFUSAL.includes("contains a tumwater:prompt marker"),
    "the shared refusal wording names the marker",
  );
});
