import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { cli, cliWithEnv, inProcessEligible, inProcessCallCount } from "./helpers/cli-harness.js";
import { SUPERVISED_ENV } from "../src/process/supervisor.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { initProject } from "../src/init/init.js";
import { sleep } from "./helpers/wait.js";

// Test CPU part 2/4: the harness runs eligible CLI commands in-process through src/cli.ts's
// runCli, and everything else spawns the child as before. This file is the parity guard the
// allowlist rule leans on (DEVELOPMENT.md): every allowlisted command the suite uses runs BOTH
// ways on one seeded repo — child first, then in-process — and the two must agree byte for byte
// on code, stdout and stderr, and the in-process calls must leave no new live handles behind.
// It always runs both modes: the child pass toggles TUMWATER_TEST_CLI=child itself, whatever
// the environment says, so the guard cannot be disabled by accident.

interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** The command forms the suite's call sites use, per allowlisted command: at least the plain
 * view and the --json twin each. Every entry runs in both modes. */
const PARITY_FORMS: readonly (readonly string[])[] = [
  ["role"],
  ["role", "--json"],
  ["plan", "--list"],
  ["plan", "--list", "--json"],
  ["bug", "--list"],
  ["bug", "--list", "--json"],
  ["prompt", "--list"],
  ["prompt", "--list", "--json"],
  ["questions"],
  ["questions", "--json"],
  ["history"],
  ["history", "--json"],
  ["logs"],
  ["logs", "--json"],
  ["report"],
  ["report", "--json"],
  ["reviews"],
  ["reviews", "--json"],
  ["issues"],
  ["issues", "--json"],
  ["diff"],
  ["diff", "--json"],
  // A failing form too: the fail() path (CliExit -> code 1 + a tumwater: stderr line) must
  // agree between the modes, not just the success path.
  ["plan", "--list", "--nope"],
];

/** One initialized repo seeded with a few plans, bugs, questions and events, so every view
 * prints real rows rather than only the empty-state lines. Seeded by writing the backlog files
 * directly: the files are the commands' input, and the writes are the same bytes in both modes. */
async function seededRepo(): Promise<string> {
  const repo = makeRepo();
  await initProject(repo, "parity seed");
  fs.appendFileSync(
    path.join(repo, "PLANS.md"),
    "\n## Planned\n\n### First parity plan (planned 2026-12-01 by the plan role)\n\nA plan body the --list and --show views read.\n",
  );
  fs.appendFileSync(
    path.join(repo, "BUGS.md"),
    "\n## Open\n\n### First parity bug (found by the feature role 2026-12-01)\n\nA bug body the --list view reads.\n",
  );
  fs.appendFileSync(
    path.join(repo, "QUESTIONS.md"),
    "\n## Open\n\n### First parity question (asked by the director 2026-12-01)\n\nWhich mode should the suite default to?\n",
  );
  fs.mkdirSync(path.join(repo, ".tumwater", "log"), { recursive: true });
  fs.writeFileSync(
    path.join(repo, ".tumwater", "log", "events.jsonl"),
    `${JSON.stringify({ type: "run_start", role: "feature", time: "2026-12-01T10:00:00.000Z" })}\n${JSON.stringify({ type: "run_end", role: "feature", result: "merged", time: "2026-12-01T10:05:00.000Z" })}\n`,
  );
  return repo;
}

/** Run one form the child way: TUMWATER_TEST_CLI=child is set for the call, so the harness's
 * own switch — not a second code path here — sends it to a spawn. */
async function runChild(repo: string, args: readonly string[]): Promise<CliResult> {
  const previous = process.env.TUMWATER_TEST_CLI;
  process.env.TUMWATER_TEST_CLI = "child";
  try {
    return await cliWithEnv(repo, {}, [...args]);
  } finally {
    if (previous === undefined) delete process.env.TUMWATER_TEST_CLI;
    else process.env.TUMWATER_TEST_CLI = previous;
  }
}

/** Run one form the in-process way, asserting the harness took the in-process path. The switch
 * is cleared for the call: this file always runs both modes, whatever TUMWATER_TEST_CLI says. */
async function runInProcess(repo: string, args: readonly string[]): Promise<CliResult> {
  const before = inProcessCallCount();
  const previous = process.env.TUMWATER_TEST_CLI;
  delete process.env.TUMWATER_TEST_CLI;
  try {
    const result = await cli(repo, ...args);
    assert.equal(inProcessCallCount(), before + 1, `${args.join(" ")} must have run in-process`);
    return result;
  } finally {
    if (previous !== undefined) process.env.TUMWATER_TEST_CLI = previous;
  }
}

test("every allowlisted command form agrees byte for byte between the child and in-process modes", async () => {
  const repo = await seededRepo();
  // A git read inside a command spawns a child whose ProcessWrap outlives the call by a tick;
  // settle first so the baseline counts settled resources only.
  await sleep(150);
  const handlesBefore = process.getActiveResourcesInfo().length;
  for (const args of PARITY_FORMS) {
    const child = await runChild(repo, args);
    const inProc = await runInProcess(repo, args);
    const label = args.join(" ");
    assert.equal(inProc.code, child.code, `exit code differs for \`${label}\`: child ${child.code}, in-process ${inProc.code}\nchild stderr:\n${child.stderr}\nin-process stderr:\n${inProc.stderr}`);
    assert.equal(inProc.stdout, child.stdout, `stdout differs for \`${label}\``);
    assert.equal(inProc.stderr, child.stderr, `stderr differs for \`${label}\``);
  }
  // The in-process runs must not leak a handle: no more live resources after them than before
  // (again after a settle, so a git child's bookkeeping has been reaped).
  await sleep(150);
  const handlesAfter = process.getActiveResourcesInfo().length;
  assert.ok(handlesAfter <= handlesBefore, `the in-process calls left ${handlesAfter - handlesBefore} live resource(s) behind`);
});

test("the harness switch routes as the plan's guards say: env, PATH, --edit, follow and unlisted commands spawn", () => {
  // The switch itself is off for the guard reading: this file runs both modes whatever the
  // environment says, and the eligibility baseline below is the switch-off one.
  const switchBackup = process.env.TUMWATER_TEST_CLI;
  delete process.env.TUMWATER_TEST_CLI;
  try {
  // The plain eligible call.
  assert.ok(inProcessEligible({}, ["report", "--json"]));
  // An env override merges into the child's env: spawn.
  assert.ok(!inProcessEligible({ TUMWATER_TEST_MODE: "x" }, ["report"]));
  // A fake dir prepended to PATH (a fake git/npm/agent first): spawn. The capture is at import,
  // so a live PATH change is exactly what the guard reads.
  const realPath = process.env.PATH;
  const fakeBin = path.dirname(fs.realpathSync(process.execPath));
  process.env.PATH = `${fakeBin}:${realPath}`;
  try {
    assert.ok(!inProcessEligible({}, ["report"]));
  } finally {
    process.env.PATH = realPath;
  }
  // The switch: TUMWATER_TEST_CLI=child sends every call to a child.
  process.env.TUMWATER_TEST_CLI = "child";
  try {
    assert.ok(!inProcessEligible({}, ["report"]));
  } finally {
    if (switchBackup === undefined) delete process.env.TUMWATER_TEST_CLI;
    else process.env.TUMWATER_TEST_CLI = switchBackup;
  }
  // Commands that change process-wide state, serve, follow or edit: spawn.
  for (const args of [
    ["gui"],
    ["start"],
    ["run"],
    ["tick"],
    ["restart"],
    ["stop"],
    ["notify"],
    ["salvage"],
    ["revert"],
    ["land"],
    ["doctor"],
    ["status"],
    ["role", "-f"],
    ["role", "--follow"],
    ["plan", "--edit", "1"],
    ["bug", "--edit", "1"],
    ["prompt", "--edit", "1"],
    ["prompt", "--file", "-"],
    // Bare `questions answer <n>` opens $VISUAL/$EDITOR with no `--edit` flag to catch it, and the
    // in-process path cannot strip the test process's VISUAL/EDITOR: a bare form hangs on the
    // developer's editor, so every bare form spawns (a trailing --json included).
    ["questions", "answer", "1"],
    ["questions", "answer", "1", "--json"],
    ["questions", "--json", "answer", "2"],
  ]) {
    assert.ok(!inProcessEligible({}, args), `${args.join(" ")} must spawn`);
  }
  // The other answer forms name their decision (words or --file), so they never open an editor and
  // stay on the fast in-process path.
  assert.ok(inProcessEligible({}, ["questions", "answer", "1", "keep", "the", "cap"]));
  assert.ok(inProcessEligible({}, ["questions", "answer", "1", "go with option B"]));
  assert.ok(inProcessEligible({}, ["questions", "--json", "answer", "1", "go with option B"]));
  assert.ok(inProcessEligible({}, ["questions", "answer", "1", "--file", "decision.md"]));
  } finally {
    if (switchBackup !== undefined) process.env.TUMWATER_TEST_CLI = switchBackup;
  }
});

test("a supervised marker in the test process's env forces every call to spawn", () => {
  // The spawn path strips SUPERVISED_ENV from the child's env (hermeticity); the in-process
  // path reads the test process's own env, so a marker present there — a hand-run of this file
  // in a supervised shell; the project's suite runner strips it via suiteEnv, but a direct
  // `node --test` does not — would leak into runCli. The guard reads the live marker, so a
  // supervised test process keeps the in-process path off entirely, not just for `run`.
  const backup = process.env[SUPERVISED_ENV];
  const switchBackup = process.env.TUMWATER_TEST_CLI;
  delete process.env.TUMWATER_TEST_CLI; // read the guard with the switch off: the marker alone decides
  try {
    assert.ok(inProcessEligible({}, ["report", "--json"]), "the marker-free baseline must be eligible");
    process.env[SUPERVISED_ENV] = "1";
    assert.ok(!inProcessEligible({}, ["report", "--json"]), "a supervised marker must refuse the in-process path");
    delete process.env[SUPERVISED_ENV];
    assert.ok(inProcessEligible({}, ["report", "--json"]), "removing the marker must restore eligibility");
  } finally {
    delete process.env[SUPERVISED_ENV];
    if (backup !== undefined) process.env[SUPERVISED_ENV] = backup;
    if (switchBackup === undefined) delete process.env.TUMWATER_TEST_CLI;
    else process.env.TUMWATER_TEST_CLI = switchBackup;
  }
});
