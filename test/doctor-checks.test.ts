import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  checkBackendBinary,
  checkBootstrap,
  checkBrief,
  checkExecPath,
  checkClaudeTranscripts,
  checkFunes,
  checkPiExtensions,
  checkGitBinary,
  checkInit,
  checkNodeVersion,
  checkOpencodeVersion,
  checkRepo,
} from "../src/doctor/doctor-checks.js";
import { checkPrinciples } from "../src/doctor/doctor-principles.js";
import { PRINCIPLES_MAX_CHARS } from "../src/prompt/principles.js";
import {
  checkBuild,
  checkBuildCheck,
  checkCleanBlockers,
  durationPhrase,
  checkDiskSpace,
  diskReclaimPhrase,
  checkEmptyRootFiles,
  checkEventLog,
  checkFlakyChecks,
  checkPostMergeChurn,
  checkStateDir,
  checkTrackedAndIgnored,
} from "../src/doctor/doctor-project-checks.js";
import {
  checkCiParity,
  checkDroppedPostMergeReviews,
  checkGithubIssues,
  checkMainDiffRules,
  checkQaCoverage,
  checkRemoteCi,
} from "../src/doctor/doctor-activity-checks.js";
import {
  checkCheckContention,
  checkLeftoverRoleBranches,
  checkMergeLock,
  checkProviderContention,
  checkTumwaterPins,
  checkWorkInstances,
  checkWorktreePool,
  smallPoolProblems,
  staleWorkspacePins,
  brokenPinDropLines,
  dropBrokenPins,
  leftoverRetireLines,
  retireLeftovers,
  retirableLeftoverRoles,
} from "../src/doctor/doctor-contention-checks.js";
import {
  checkCodexAccount,
  checkCodexAuth,
  checkCodexHome,
  checkCodexLeaks,
  checkCodexModels,
  checkCodexSessions,
  checkCodexVersion,
  checkCodexWriteGuard,
} from "../src/doctor/doctor-codex-checks.js";
import { GIT_MISSING_MESSAGE } from "../src/git/git-run.js";
import { CI_PARITY_STALE_MS, recordParity } from "../src/observer/ci-parity.js";
import { recordRemoteCi } from "../src/observer/remote-ci.js";
import { QA_COVERAGE_STALE_MS, recordFlow } from "../src/observer/qa-coverage.js";
import { DAY_MS } from "../src/text/datetime.js";
import { checkFeedbackFiling } from "../src/doctor/doctor-model-checks.js";
import { checkRoleNotes } from "../src/doctor/doctor-role-notes.js";
import { checkSalvagePatches } from "../src/doctor/doctor-salvage.js";
import { ROLE_NOTES_MAX_BYTES, ROLE_LESSONS_MAX_BYTES, ROLE_LESSONS_MAX_COUNT } from "../src/roles/role-notes-write.js";
import { githubIssuesPath, roleNotesPath, roleLessonsPath, salvageDir, salvagePendingDir } from "../src/paths.js";
import { countUpstreamClosed, githubIssuesSummary, githubUpstreamClosedSentence, readGithubIssues } from "../src/github/github-issues-state.js";
import { buildGithubScanAlerts } from "../src/ui/team-alert-status.js";
import { writeOrchestratorInfo } from "../src/team/team-orchestrator-info.js";
import { BRIEF_TEXT_MAX_CHARS } from "../src/brief/brief.js";
import { fakeGh } from "./fakes/fake-gh.js";
import { fakeCodexAppServer } from "./fakes/fake-codex.js";
import { initProject } from "../src/init/init.js";
import { defaultConfig, loadConfig } from "../src/config/config.js";
import { envPath } from "../src/files/files.js";
import { allRoleIds } from "../src/roles/roles.js";
import type { TumwaterConfig } from "../src/config/config-schema.js";
import { teamWorkspaceMessage } from "../src/gates/readiness-gates.js";
import { headSha, teamWorkspace, makeRepo, runningAsRoot, sh, skipIfRoot, tmpdir, twoPlansDoc, writeConfig, writeMalformedJson } from "./fixtures/repo-fixtures.js";
import { resolvedGitBin } from "../src/git/git-run.js";
import { writeScript } from "./fakes/fake-commands.js";
import { freshRunnerState, saveRunnerState } from "../src/runner/runner-state.js";
import { TUMWATER_SOURCE, logEvent, type HarnessEvent } from "../src/events/events.js";
import { writeSlotsState } from "../src/git/slots-state.js";
import { bootstrapLatchPath, quarantinePath, slotWorktreePath, worktreesDir } from "../src/paths.js";
import { FLAKY_WARNING_PREFIX } from "../src/review/known-flakes.js";
import { backdate } from "./helpers/backdate.js";
import { atLocalTs as tsDaysAgo, dayKey } from "./helpers/oracles.js";
import { withEnv, setEnv } from "./helpers/env.js";
import { fakeBins, noProcesses, readyRepo } from "./fixtures/doctor-fixtures.js";
import { runDoctor } from "../src/doctor/doctor.js";
import { patchFsMethod, withReadOnlyDir } from "./helpers/fs-faults.js";
import { writeEvents, writeLogLines } from "./fixtures/log-fixtures.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";

// Unit coverage for the pre-flight environment and repo checks, the project's on-disk
// state/build checks (src/doctor/doctor-project-checks.ts), the team-ledger rows
// (src/doctor/doctor-activity-checks.ts), and the contention checks
// (src/doctor/doctor-contention-checks.ts):
// every check's ok/fail/warn branches. The binary checks take an
// explicit PATH so the missing branch is exercised by passing "" — no PATH mutation, no
// spawning. Report composition, rendering, and the CLI wiring (`tumwater doctor` exit codes
// through main()) are pinned in test/doctor.test.ts; the model-readiness checks' own coverage
// lives in test/doctor-model-checks.test.ts, the orphan check's in
// test/doctor-orphans.test.ts, and the fixtures these files share live in
// test/fixtures/doctor-fixtures.ts and test/fixtures/repo-fixtures.ts.
test("checkNodeVersion reports this runtime as ok and warns below the declared floor", () => {
  const current = checkNodeVersion();
  assert.equal(current.level, "ok");
  assert.equal(current.detail, `v${process.versions.node}`);

  const old = checkNodeVersion("18.20.4");
  assert.equal(old.level, "warn");
  assert.match(old.detail, /v18\.20\.4 is below the >=20\.3 Node floor/);
  assert.match(old.detail, /upgrade Node/);

  // The floor is the engines spec, compared component-wise: a runtime the old major-only
  // check blessed (20.0.0) now warns, because the gate below the engines floor refuses it.
  const belowPatchFloor = checkNodeVersion("20.2.0");
  assert.equal(belowPatchFloor.level, "warn");
  const atFloor = checkNodeVersion("20.3.0");
  assert.equal(atFloor.level, "ok");

  // An unparseable version string is a warning, never a thrown failure.
  const odd = checkNodeVersion("not-a-version");
  assert.equal(odd.level, "warn");
  assert.match(odd.detail, /unrecognized Node version/);

  // A string that parses fine but to a non-positive major (a "0.x" runtime) is unrecognized
  // too — the integer check alone would bless it and then compare 0 against the floor.
  const zero = checkNodeVersion("0.1.0");
  assert.equal(zero.level, "warn");
  assert.match(zero.detail, /unrecognized Node version "0\.1\.0"/);
});

test("checkGitBinary resolves git from the given PATH and fails with the shared message when absent", () => {
  const ok = checkGitBinary(envPath());
  assert.equal(ok.level, "ok");
  assert.ok(fs.statSync(ok.detail).isFile(), `detail is a resolved file: ${ok.detail}`);

  const missing = checkGitBinary("");
  assert.deepEqual(missing, { level: "fail", detail: GIT_MISSING_MESSAGE });
});

test("checkExecPath warns when the running team's node binary no longer exists", () => {
  const live = checkExecPath(process.execPath);
  assert.equal(live.level, "ok");

  const dead = path.join(tmpdir("doctor-dead-node-"), "bin", "node");
  const warned = checkExecPath(dead);
  assert.equal(warned.level, "warn");
  assert.match(warned.detail, /node was upgraded under it/);
});

test("checkBackendBinary resolves the default pi from the given PATH and fails with the install hint when absent", () => {
  const root = readyRepo();
  const binDir = fakeBins("pi");
  const ok = checkBackendBinary(root, binDir);
  assert.equal(ok.level, "ok");
  assert.equal(ok.detail, path.join(binDir, "pi"));

  const missing = checkBackendBinary(root, "");
  assert.equal(missing.level, "fail");
  assert.match(missing.detail, /install it/);
});

// The PATH parameter defaults to `envPath()` (the process PATH, or "") — a PATH deleted
// from the environment entirely must hit the same empty-PATH fail as an explicitly empty
// one, not read `undefined` as a search path.
test("checkGitBinary and checkBackendBinary treat an unset PATH as empty", () => {
  withEnv("PATH", undefined, () => {
    assert.deepEqual(checkGitBinary(), { level: "fail", detail: GIT_MISSING_MESSAGE });
    const agent = checkBackendBinary(readyRepo());
    assert.equal(agent.level, "fail");
    assert.match(agent.detail, /install it/);
  });
});

// plans/portability.md §5/7: a configured agent binary must be reported with its source, so
// a configured binary is never mistaken for the ambient one — and a wrong one must not read
// as "pi is not installed".
test("checkBackendBinary names the resolved path and TUMWATER_PI_BIN as its source", () => {
  const root = readyRepo();
  const binDir = fakeBins("wrapped-pi");
  const bin = path.join(binDir, "wrapped-pi");
  process.env.TUMWATER_PI_BIN = bin;
  try {
    const ok = checkBackendBinary(root, ""); // PATH deliberately empty: only the override resolves
    assert.equal(ok.level, "ok");
    assert.equal(ok.detail, `${bin} — resolved from TUMWATER_PI_BIN`);
  } finally {
    delete process.env.TUMWATER_PI_BIN;
  }

  process.env.TUMWATER_PI_BIN = path.join(binDir, "no-such-bin");
  try {
    const missing = checkBackendBinary(root, "");
    assert.equal(missing.level, "fail");
    assert.match(missing.detail, new RegExp(`${binDir}/no-such-bin[^ ]* from TUMWATER_PI_BIN`));
    assert.match(missing.detail, /install it/);
  } finally {
    delete process.env.TUMWATER_PI_BIN;
  }
});

test("checkBackendBinary resolves agentBin from tumwater.json — bare name via PATH, path via accessSync", () => {
  const binDir = fakeBins("pi-stub");

  // A bare name resolves through the same PATH lookup the git check uses, and the ok
  // detail names both the resolved path and the config source.
  const bareRepo = readyRepo();
  writeConfig(bareRepo, { agentBin: "pi-stub" });
  const bareOk = checkBackendBinary(bareRepo, binDir);
  assert.equal(bareOk.level, "ok");
  assert.equal(bareOk.detail, `${path.join(binDir, "pi-stub")} — resolved from agentBin in tumwater.json`);
  const bareMissing = checkBackendBinary(bareRepo, "");
  assert.equal(bareMissing.level, "fail");
  assert.match(bareMissing.detail, /"pi-stub" from agentBin in tumwater\.json/);

  // A path-shaped value is tested directly: an existing executable is ok, a missing one
  // fails naming the value, its source, and the install hint.
  const pathRepo = readyRepo();
  writeConfig(pathRepo, { agentBin: path.join(binDir, "pi-stub") });
  const pathOk = checkBackendBinary(pathRepo, "");
  assert.equal(pathOk.level, "ok");
  assert.equal(pathOk.detail, `${path.join(binDir, "pi-stub")} — resolved from agentBin in tumwater.json`);

  const goneRepo = readyRepo();
  const gone = path.join(binDir, "gone-pi");
  writeConfig(goneRepo, { agentBin: gone });
  const goneOut = checkBackendBinary(goneRepo, "");
  assert.equal(goneOut.level, "fail");
  assert.match(goneOut.detail, new RegExp(`"${gone}" from agentBin in tumwater\\.json`));
  assert.match(goneOut.detail, /install it/);
});

test("checkBackendBinary falls back to the default when tumwater.json is malformed", () => {
  // A broken config must not throw inside a check: checkInit reports it separately, and the
  // pi check still stands on its own default resolution.
  const root = makeRepo();
  writeMalformedJson(path.join(root, "tumwater.json"));
  const out = checkBackendBinary(root, fakeBins("pi"));
  assert.equal(out.level, "ok");
  assert.match(out.detail, /pi$/);
});

// A claude-only team must not fail on a missing pi: the check follows the enabled seams'
// agents (the startup gate's backendsInUse), not always pi.
test("checkBackendBinary checks the enabled seams' agents, not always pi", () => {
  const root = readyRepo();
  writeConfig(root, { backend: "claude" });

  const present = checkBackendBinary(root, fakeBins("claude"));
  assert.equal(present.level, "ok");
  assert.match(present.detail, /claude/);

  const missing = checkBackendBinary(root, "");
  assert.equal(missing.level, "fail");
  assert.match(missing.detail, /claude not found/);
});

test("checkBackendBinary joins each agent's verdict for a mixed pi and claude team", () => {
  const root = readyRepo();
  writeConfig(root, { backend: "claude", roles: { coverage: { backend: "pi", model: "omlx/some-model" } } });

  const both = checkBackendBinary(root, fakeBins("claude", "pi"));
  assert.equal(both.level, "ok");
  assert.match(both.detail, /^claude: .*claude; pi: .*pi$/);

  // One missing agent fails the whole check, naming that agent.
  const onlyClaude = checkBackendBinary(root, fakeBins("claude"));
  assert.equal(onlyClaude.level, "fail");
  assert.match(onlyClaude.detail, /pi not found/);
});

// A registered backend an enabled seam routes to that has no installed binary must fail: an
// opencode model with no `opencode` on PATH reads "opencode not found on PATH" rather than
// falling through to pi. The no-registered-adapter guard this test originally stood in for
// (a build with no adapter for a configured backend) now has no reachable trigger — pi,
// claude and opencode are all registered and no provider maps to any other id.
test("checkBackendBinary fails on a registered opencode seam with no installed binary, naming it", () => {
  const root = readyRepo();
  writeConfig(root, { backend: "opencode", model: "deepseek-v4.1-flash-free" });
  const out = checkBackendBinary(root, fakeBins("pi"));
  assert.equal(out.level, "fail");
  assert.match(
    out.detail,
    /opencode not found on PATH/,
  );
});

test("checkRepo reports not-a-repo, no-commits-yet, and detached HEAD as distinct failures", async () => {
  const notRepo = await checkRepo(tmpdir());
  assert.equal(notRepo.level, "fail");
  assert.match(notRepo.detail, /not a git repository/);

  const empty = tmpdir();
  sh(empty, "git", "init", "-b", "main");
  const noCommits = await checkRepo(empty);
  assert.equal(noCommits.level, "fail");
  assert.match(noCommits.detail, /no commits yet/);

  const detached = makeRepo();
  sh(detached, "git", "checkout", "--detach");
  const det = await checkRepo(detached);
  assert.equal(det.level, "fail");
  assert.match(det.detail, /detached/);

  const ok = await checkRepo(makeRepo());
  assert.equal(ok.level, "ok");
  assert.match(ok.detail, /repo at \S+ — on branch main$/);
});

test("checkRepo reports the toplevel and honors a configured baseBranch", async () => {
  // A configured baseBranch that exists is the target, whatever is checked out.
  const repo = makeRepo();
  sh(repo, "git", "branch", "integration");
  sh(repo, "git", "checkout", "integration");
  const targeting = await checkRepo(repo, { baseBranch: "main" } as TumwaterConfig);
  assert.equal(targeting.level, "ok");
  assert.match(targeting.detail, /repo at \S+ — targeting branch main$/);

  // A configured branch that does not exist fails, listing what does — at doctor time, not
  // at the first run.
  const missing = await checkRepo(repo, { baseBranch: "ghost" } as TumwaterConfig);
  assert.equal(missing.level, "fail");
  assert.match(missing.detail, /configured baseBranch ghost does not exist/);
  assert.match(missing.detail, /branches: .*integration/);

  // A name git's own rule rejects fails as a name, not as a missing branch: the existence
  // verdict's "(branches: …)" tail would send the operator hunting for a typo when the
  // shape is the problem — the same preflight start/run apply to --branch/baseBranch.
  const invalid = await checkRepo(repo, { baseBranch: "not a branch" } as TumwaterConfig);
  assert.equal(invalid.level, "fail");
  assert.match(invalid.detail, /not a valid git branch name/);
  assert.doesNotMatch(invalid.detail, /does not exist/);

  // No config (the standalone check) falls back to the checked-out branch, as before.
  const checkedOut = await checkRepo(repo);
  assert.match(checkedOut.detail, /on branch integration$/);
});

test("checkInit fails when uninitialized and reports the enabled role count for a valid config", () => {
  const notInit = checkInit(makeRepo());
  assert.equal(notInit.level, "fail");
  assert.match(notInit.detail, /not initialized/);

  // An empty config enables every catalog role but the opt-in selfcheck and feedback by default.
  const defaults = checkInit(readyRepo());
  const enabledByDefault = Object.values(defaultConfig().roles).filter((r) => r.enabled).length;
  assert.equal(enabledByDefault, allRoleIds().length - 2);
  assert.deepEqual(defaults, { level: "ok", detail: `${enabledByDefault} roles enabled` });

  // The count reflects only the enabled entries: disable every role but one.
  const oneEnabled = makeRepo();
  const roles: Record<string, { enabled: boolean }> = {};
  for (const id of allRoleIds()) roles[id] = { enabled: id === "feature" };
  writeConfig(oneEnabled, { roles });
  assert.deepEqual(checkInit(oneEnabled), { level: "ok", detail: "1 role enabled" });
});

test("checkFeedbackFiling omits its row when feedback is disabled, ok when gh is present and authenticated", async () => {
  const dir = makeRepo(); // feedback disabled by default
  assert.equal(await checkFeedbackFiling(dir, envPath(), fakeGh().probe), null);

  // Enable feedback: the check runs gh and reports a usable install.
  const enabled = makeRepo();
  writeConfig(enabled, { roles: { feedback: { enabled: true } } });
  const okGh = fakeGh();
  const ok = await checkFeedbackFiling(enabled, envPath(), okGh.probe);
  assert.equal(ok?.level, "ok");
  assert.match(ok!.detail, /gh present and authenticated/);
  assert.deepEqual(okGh.calls, [["--version"], ["auth", "status", "--hostname", "github.com"]]);
});

test("checkFeedbackFiling fails with actionable text when gh is missing or unauthenticated", async () => {
  const enabled = makeRepo();
  writeConfig(enabled, { roles: { feedback: { enabled: true } } });

  const missing = fakeGh({ version: false });
  const missOutcome = await checkFeedbackFiling(enabled, envPath(), missing.probe);
  assert.equal(missOutcome?.level, "fail");
  assert.match(missOutcome!.detail, /install GitHub CLI/);
  // A missing gh never reaches the auth probe.
  assert.deepEqual(missing.calls, [["--version"]]);

  const unauth = fakeGh({ auth: false });
  const authOutcome = await checkFeedbackFiling(enabled, envPath(), unauth.probe);
  assert.equal(authOutcome?.level, "fail");
  assert.match(authOutcome!.detail, /gh auth login/);
  assert.deepEqual(unauth.calls, [["--version"], ["auth", "status", "--hostname", "github.com"]]);
});

/** The `github issues` row's config: the defaults, with the mirror switched off when asked. */
function githubConfig(enabled = true): TumwaterConfig {
  const config = defaultConfig() as TumwaterConfig;
  config.githubIssues = { ...config.githubIssues, enabled };
  return config;
}

test("checkGithubIssues is omitted with no GitHub remote or a non-GitHub remote, and calls no gh", async () => {
  const noRemote = readyRepo();
  const noRemoteGh = fakeGh();
  assert.equal(await checkGithubIssues(noRemote, defaultConfig() as TumwaterConfig, envPath(), noRemoteGh.probe), null);
  assert.deepEqual(noRemoteGh.calls, []);

  const gitlab = readyRepo();
  sh(gitlab, "git", "remote", "add", "origin", "https://gitlab.com/znation/tumwater.git");
  const gitlabGh = fakeGh();
  assert.equal(await checkGithubIssues(gitlab, defaultConfig() as TumwaterConfig, envPath(), gitlabGh.probe), null);
  assert.deepEqual(gitlabGh.calls, []);
});

test("checkGithubIssues is omitted when githubIssues.enabled is false, and calls no gh", async () => {
  const repo = githubRepoFixture();
  const gh = fakeGh();
  assert.equal(await checkGithubIssues(repo, githubConfig(false), envPath(), gh.probe), null);
  assert.deepEqual(gh.calls, []);
});

test("checkGithubIssues warns when gh is missing, naming the repo and the way out", async () => {
  const repo = githubRepoFixture();
  const missing = fakeGh({ version: false });
  const outcome = await checkGithubIssues(repo, githubConfig(), envPath(), missing.probe);
  assert.equal(outcome?.level, "warn");
  assert.match(outcome!.detail, /^gh is missing — install GitHub CLI \(https:\/\/cli\.github\.com\) so tumwater can read znation\/tumwater's issues, or set githubIssues\.enabled to false$/);
  assert.deepEqual(missing.calls, [["--version"]]);
});

test("checkGithubIssues warns when gh is not logged in", async () => {
  const repo = githubRepoFixture();
  const unauth = fakeGh({ auth: false });
  const outcome = await checkGithubIssues(repo, githubConfig(), envPath(), unauth.probe);
  assert.equal(outcome?.level, "warn");
  assert.match(outcome!.detail, /^gh is not logged in — run `gh auth login` so tumwater can read znation\/tumwater's issues, or set githubIssues\.enabled to false$/);
});

test("checkGithubIssues is ok naming the repo when gh is present and logged in", async () => {
  const repo = githubRepoFixture();
  const gh = fakeGh();
  const outcome = await checkGithubIssues(repo, githubConfig(), envPath(), gh.probe);
  assert.deepEqual(outcome, { level: "ok", detail: "gh ready — tumwater mirrors znation/tumwater's open issues" });
  assert.deepEqual(gh.calls, [["--version"], ["auth", "status", "--hostname", "github.com"]]);
});

/** Write the mirror's ledger into a fixture with the given `checkedAt`, the shape the hourly scan
 * leaves behind (empty `open`, `gh` ok). The row's age-independence reads only `checkedAt`. */
function writeIssuesLedger(repo: string, checkedAt: number): void {
  writeFileDeep(githubIssuesPath(repo), JSON.stringify({
    repo: "znation/tumwater",
    branch: "main",
    checkedAt,
    gh: "ok",
    open: [],
  }));
}

/** The same ledger with the scan's upstream-close record (issue-scan.ts `recordUpstreamCloses`):
 * `count` lost rows, each the last listing's row plus the `closedAt` instant of that listing. */
function writeIssuesLedgerWithLosses(repo: string, checkedAt: number, count: number): void {
  writeFileDeep(githubIssuesPath(repo), JSON.stringify({
    repo: "znation/tumwater",
    branch: "main",
    checkedAt,
    gh: "ok",
    open: [],
    upstreamClosed: Array.from({ length: count }, (_unused, i) => ({
      number: 400 + i,
      title: `Lost issue ${400 + i}`,
      url: `https://github.com/o/r/issues/${400 + i}`,
      author: "someone",
      trusted: true,
      mirrored: false,
      labels: [],
      updatedAt: "2026-11-20T00:00:00Z",
      closedAt: checkedAt,
    })),
  }));
}

test("checkGithubIssues names the upstream closes on its ok row over a fresh ledger", async () => {
  const now = 1_764_000_000_000;
  const repo = githubRepoFixture();
  writeIssuesLedgerWithLosses(repo, now - 60 * 60 * 1000, 2);
  const gh = fakeGh();
  const outcome = await checkGithubIssues(repo, githubConfig(), envPath(), gh.probe);
  assert.deepEqual(outcome, {
    level: "ok",
    detail:
      "gh ready — tumwater mirrors znation/tumwater's open issues · " +
      githubUpstreamClosedSentence("znation/tumwater", 2),
  });
  // The clause is a read of .tumwater/, not a gh call: the probe count stays the readiness pair.
  assert.deepEqual(gh.calls, [["--version"], ["auth", "status", "--hostname", "github.com"]]);
});

test("a month-old ledger stays ok and keeps its upstream-close clause", async () => {
  const now = 1_764_000_000_000;
  const repo = githubRepoFixture();
  writeIssuesLedgerWithLosses(repo, now - 30 * DAY_MS, 2);
  const outcome = await checkGithubIssues(repo, githubConfig(), envPath(), fakeGh().probe);
  assert.deepEqual(outcome, {
    level: "ok",
    detail:
      "gh ready — tumwater mirrors znation/tumwater's open issues · " +
      githubUpstreamClosedSentence("znation/tumwater", 2),
  });
});

test("checkGithubIssues drops the clause for an empty or absent upstreamClosed list", async () => {
  const now = 1_764_000_000_000;
  const ok = { level: "ok", detail: "gh ready — tumwater mirrors znation/tumwater's open issues" };

  const empty = githubRepoFixture();
  writeIssuesLedgerWithLosses(empty, now - 60 * 60 * 1000, 0);
  assert.deepEqual(await checkGithubIssues(empty, githubConfig(), envPath(), fakeGh().probe), ok);

  // The list key present but not an array (a hand-edited ledger) is 0, never a guessed count.
  const malformed = githubRepoFixture();
  writeFileDeep(githubIssuesPath(malformed), JSON.stringify({
    repo: "znation/tumwater", branch: "main", checkedAt: now - 60 * 60 * 1000, gh: "ok",
    open: [], upstreamClosed: "yes",
  }));
  assert.deepEqual(await checkGithubIssues(malformed, githubConfig(), envPath(), fakeGh().probe), ok);
});

test("checkGithubIssues stays ok on an old, a fresh or no ledger file", async () => {
  const now = 1_764_000_000_000;
  const ok = { level: "ok", detail: "gh ready — tumwater mirrors znation/tumwater's open issues" };

  // A ledger 30 days old is not a fault: the scan's age only says the team was not running.
  const old = githubRepoFixture();
  writeIssuesLedger(old, now - 30 * DAY_MS);
  assert.deepEqual(await checkGithubIssues(old, githubConfig(), envPath(), fakeGh().probe), ok);

  // A fresh ledger reads the same detail as no ledger at all — no age, no extra clause.
  const fresh = githubRepoFixture();
  writeIssuesLedger(fresh, now - 60 * 60 * 1000);
  assert.deepEqual(await checkGithubIssues(fresh, githubConfig(), envPath(), fakeGh().probe), ok);

  // No ledger file: the readiness-only row.
  const never = githubRepoFixture();
  assert.equal(fs.existsSync(githubIssuesPath(never)), false);
  assert.deepEqual(await checkGithubIssues(never, githubConfig(), envPath(), fakeGh().probe), ok);
});

test("the doctor row and the alert band count one written ledger the same way", async () => {
  const now = 1_764_000_000_000;
  const repo = githubRepoFixture();
  writeIssuesLedgerWithLosses(repo, now - 60 * 60 * 1000, 3);
  const outcome = await checkGithubIssues(repo, githubConfig(), envPath(), fakeGh().probe);
  const ledger = readGithubIssues(repo)!;
  const summary = githubIssuesSummary(ledger, "tumwater");
  const banner = buildGithubScanAlerts({
    snap: { githubIssues: summary },
    now,
  }).find((a) => a.key === "github-upstream-closes");
  // INV-DG2: both surfaces render the one sentence over the one count — no second count source.
  assert.equal(summary.upstreamClosed, countUpstreamClosed(ledger));
  assert.equal(banner?.detail, githubUpstreamClosedSentence("znation/tumwater", summary.upstreamClosed));
  assert.equal(outcome!.detail.endsWith(` · ${banner!.detail}`), true);
});

test("checkInit carries the config error verbatim — invalid JSON and validation problems alike", () => {
  const badJson = makeRepo();
  writeMalformedJson(path.join(badJson, "tumwater.json"));
  assert.match(checkInit(badJson).detail, /not valid JSON/);

  const unknownKey = readyRepo();
  writeConfig(unknownKey, { bogusKey: 1 });
  const fail = checkInit(unknownKey);
  assert.equal(fail.level, "fail");
  assert.match(fail.detail, /unknown key "bogusKey" in tumwater\.json/);
});

test("checkBrief reports which file holds the managed sections, and warns when none does", () => {
  // No brief at all: a warn (a repo between clone and init is legitimate but blind).
  const bare = makeRepo();
  assert.deepEqual(checkBrief(bare), { level: "warn", detail: "no brief file — run `tumwater init <prompt>` to seed one" });

  // README.md without markers: warn, naming what is missing — this is what 7b's adopt path
  // fixes by writing TUMWATER.md instead.
  const readmeOnly = makeRepo();
  fs.writeFileSync(path.join(readmeOnly, "README.md"), "# mine\n");
  const readmeWarn = checkBrief(readmeOnly);
  assert.equal(readmeWarn.level, "warn");
  assert.match(readmeWarn.detail, /README\.md carries no tumwater:prompt markers/);

  // A marked README.md — the compatibility path every tumwater-created repo has — is ok.
  const marked = makeRepo();
  fs.writeFileSync(
    path.join(marked, "README.md"),
    `# p\n\n<!-- tumwater:prompt:start -->\nbrief\n<!-- tumwater:prompt:end -->\n`,
  );
  assert.deepEqual(checkBrief(marked), { level: "ok", detail: "brief in README.md" });

  // A marked TUMWATER.md outranks it: the resolution order is visible in the report.
  fs.writeFileSync(
    path.join(marked, "TUMWATER.md"),
    `# p\n\n<!-- tumwater:prompt:start -->\nbrief\n<!-- tumwater:prompt:end -->\n`,
  );
  assert.deepEqual(checkBrief(marked), { level: "ok", detail: "brief in TUMWATER.md" });

  // A marked block with no text between its markers warns, naming the file and the fix.
  const empty = makeRepo();
  fs.writeFileSync(
    path.join(empty, "README.md"),
    `# p\n\n<!-- tumwater:prompt:start -->\n<!-- tumwater:prompt:end -->\n`,
  );
  const emptyWarn = checkBrief(empty);
  assert.equal(emptyWarn.level, "warn");
  assert.match(emptyWarn.detail, /README\.md/);
  assert.match(emptyWarn.detail, /empty/);
  assert.match(emptyWarn.detail, /tumwater:prompt/);
  assert.match(emptyWarn.detail, /tumwater init/);

  // A marked TUMWATER.md with an empty block outranks a marked non-empty README.md, and the
  // warn names TUMWATER.md — resolution order is unchanged; only the meaning of a resolved
  // empty block changes.
  const emptyTumwater = makeRepo();
  fs.writeFileSync(
    path.join(emptyTumwater, "README.md"),
    `# p\n\n<!-- tumwater:prompt:start -->\nbrief\n<!-- tumwater:prompt:end -->\n`,
  );
  fs.writeFileSync(
    path.join(emptyTumwater, "TUMWATER.md"),
    `# p\n\n<!-- tumwater:prompt:start -->\n<!-- tumwater:prompt:end -->\n`,
  );
  const emptyTumwaterWarn = checkBrief(emptyTumwater);
  assert.equal(emptyTumwaterWarn.level, "warn");
  assert.match(emptyTumwaterWarn.detail, /TUMWATER\.md/);
});

test("checkBrief warns when the brief block is over the read cap", () => {
  // A hand-edited brief can exceed BRIEF_TEXT_MAX_CHARS: readBrief truncates it for every
  // run with a visible note, and the brief row must warn instead of silently reporting ok.
  const over = makeRepo();
  fs.writeFileSync(
    path.join(over, "README.md"),
    `# p\n\n<!-- tumwater:prompt:start -->\n${`x`.repeat(BRIEF_TEXT_MAX_CHARS + 50)}\n<!-- tumwater:prompt:end -->\n`,
  );
  const overWarn = checkBrief(over);
  assert.equal(overWarn.level, "warn");
  assert.match(overWarn.detail, /README\.md/);
  assert.match(overWarn.detail, new RegExp(`${BRIEF_TEXT_MAX_CHARS + 50} characters`));
  assert.match(overWarn.detail, new RegExp(`${BRIEF_TEXT_MAX_CHARS}-character`));
  assert.match(overWarn.detail, /hand-edit/);

  // Exactly at the cap, and one under it, stay ok.
  const exact = makeRepo();
  fs.writeFileSync(
    path.join(exact, "README.md"),
    `# p\n\n<!-- tumwater:prompt:start -->\n${`y`.repeat(BRIEF_TEXT_MAX_CHARS)}\n<!-- tumwater:prompt:end -->\n`,
  );
  assert.deepEqual(checkBrief(exact), { level: "ok", detail: "brief in README.md" });

  const under = makeRepo();
  fs.writeFileSync(
    path.join(under, "README.md"),
    `# p\n\n<!-- tumwater:prompt:start -->\n${`z`.repeat(BRIEF_TEXT_MAX_CHARS - 1)}\n<!-- tumwater:prompt:end -->\n`,
  );
  assert.deepEqual(checkBrief(under), { level: "ok", detail: "brief in README.md" });

  // An over-cap TUMWATER.md outranks a short marked README.md, and the warn names it.
  const marked = makeRepo();
  fs.writeFileSync(
    path.join(marked, "README.md"),
    `# p\n\n<!-- tumwater:prompt:start -->\nbrief\n<!-- tumwater:prompt:end -->\n`,
  );
  fs.writeFileSync(
    path.join(marked, "TUMWATER.md"),
    `# p\n\n<!-- tumwater:prompt:start -->\n${`x`.repeat(BRIEF_TEXT_MAX_CHARS + 50)}\n<!-- tumwater:prompt:end -->\n`,
  );
  const markedWarn = checkBrief(marked);
  assert.equal(markedWarn.level, "warn");
  assert.match(markedWarn.detail, /TUMWATER\.md/);
});

test("checkBrief reports a brief file that exists but cannot be read as a failure, not a crash", () => {
  // A directory at the README.md path makes existsSync true and readFileSync fail with
  // EISDIR, user-independently. briefFile throws (the message is brief.ts's, naming the
  // file and the fix), and the check must turn that throw into a fail outcome — a crashed
  // doctor would hide why every role is about to run without its project brief.
  const dirReadme = makeRepo();
  fs.mkdirSync(path.join(dirReadme, "README.md"));
  const readmeFail = checkBrief(dirReadme);
  assert.equal(readmeFail.level, "fail");
  assert.match(readmeFail.detail, /cannot read the project brief "README\.md"/);
  assert.match(readmeFail.detail, /EISDIR/, "the underlying errno rides along");

  // The candidates are scanned TUMWATER.md first, and the failure names whichever one is
  // unreadable — a directory at the TUMWATER.md path (no README.md) reports that file.
  const dirTumwater = makeRepo();
  fs.mkdirSync(path.join(dirTumwater, "TUMWATER.md"));
  const tumwaterFail = checkBrief(dirTumwater);
  assert.equal(tumwaterFail.level, "fail");
  assert.match(tumwaterFail.detail, /cannot read the project brief "TUMWATER\.md"/);
});

test("checkPrinciples warns only when the prompt would truncate PRINCIPLES.md", () => {
  // Over the cap: warn, naming the file, the trimmed count, and the cap.
  const over = makeRepo();
  fs.writeFileSync(path.join(over, "PRINCIPLES.md"), "x".repeat(PRINCIPLES_MAX_CHARS + 1));
  const overWarn = checkPrinciples(over);
  assert.equal(overWarn.level, "warn");
  assert.match(overWarn.detail, /PRINCIPLES\.md/);
  assert.match(overWarn.detail, /4001/);
  assert.match(overWarn.detail, /4000/);

  // Exactly the cap: ok, naming the file and the cap.
  const exact = makeRepo();
  fs.writeFileSync(path.join(exact, "PRINCIPLES.md"), "x".repeat(PRINCIPLES_MAX_CHARS));
  const exactOk = checkPrinciples(exact);
  assert.equal(exactOk.level, "ok");
  assert.match(exactOk.detail, /PRINCIPLES\.md/);
  assert.match(exactOk.detail, /4000/);

  // Excess whitespace only: the check trims like readPrinciples, so still ok.
  const padded = makeRepo();
  fs.writeFileSync(
    path.join(padded, "PRINCIPLES.md"),
    `\n\n${"x".repeat(PRINCIPLES_MAX_CHARS)}\n\n`,
  );
  assert.equal(checkPrinciples(padded).level, "ok");

  // No PRINCIPLES.md at all: ok with the exact degradation readPrinciples already handles.
  const absent = makeRepo();
  assert.deepEqual(checkPrinciples(absent), { level: "ok", detail: "no PRINCIPLES.md" });
});

test("checkStateDir accepts an absent dir and proves writability without leaving a trace", () => {
  const root = makeRepo();
  assert.deepEqual(checkStateDir(root), { level: "ok", detail: "absent — created on first run" });

  const stateDir = path.join(root, ".tumwater");
  fs.mkdirSync(stateDir);
  fs.writeFileSync(path.join(stateDir, "keep.txt"), "x\n");
  assert.deepEqual(checkStateDir(root), { level: "ok", detail: "writable" });
  assert.deepEqual(fs.readdirSync(stateDir).sort(), ["keep.txt"], "the probe file is deleted again");
});

test("checkStateDir sweeps a stale probe a killed prior run left behind", () => {
  const root = makeRepo();
  const stateDir = path.join(root, ".tumwater");
  fs.mkdirSync(stateDir);
  fs.writeFileSync(path.join(stateDir, "keep.txt"), "x\n");
  // A probe from a run killed between its write and delete: a pid no live process owns.
  fs.writeFileSync(path.join(stateDir, ".doctor-probe-99999"), "");

  const outcome = checkStateDir(root);

  assert.equal(outcome.level, "ok");
  assert.deepEqual(
    fs.readdirSync(stateDir).sort(),
    ["keep.txt"],
    "the stale probe is swept along with the fresh one",
  );
});

test("checkStateDir fails with the OS error when .tumwater is not writable", () => {
  // Skip under root, where chmod cannot stop the write and the probe would succeed.
  if (runningAsRoot()) return;

  const root = makeRepo();
  const stateDir = path.join(root, ".tumwater");
  fs.mkdirSync(stateDir);
  withReadOnlyDir(stateDir, () => {
    const fail = checkStateDir(root);
    assert.equal(fail.level, "fail");
    assert.match(fail.detail, /not writable/);
  });
});

test("checkRoleNotes warns only when the prompt would truncate a role's note", () => {
  const absent = makeRepo();
  assert.deepEqual(checkRoleNotes(absent), { level: "ok", detail: "no role notes recorded yet" });

  // A notes dir whose only note is exactly at the read bound: ok, naming no role.
  const okRoot = makeRepo();
  const notesDir = path.dirname(roleNotesPath(okRoot, "clean"));
  fs.mkdirSync(notesDir, { recursive: true });
  fs.writeFileSync(roleNotesPath(okRoot, "clean"), "x".repeat(ROLE_NOTES_MAX_BYTES));
  const ok = checkRoleNotes(okRoot);
  assert.equal(ok.level, "ok");
  assert.doesNotMatch(ok.detail, /clean/);

  // One character over the bound: the row warns, naming the role and the truncated count.
  fs.writeFileSync(roleNotesPath(okRoot, "planner"), "x".repeat(ROLE_NOTES_MAX_BYTES + 1));
  const warn = checkRoleNotes(okRoot);
  assert.equal(warn.level, "warn");
  assert.match(warn.detail, /exceeds the/);
  assert.match(warn.detail, /planner \(4097\)/);
  assert.doesNotMatch(warn.detail, /clean/, "an at-cap note is not named");

  // A multibyte note the prompt reads in full stays ok: the read bound is characters, so an
  // emoji note at exactly the cap (here 2048 emoji = 4096 chars, far more bytes) must not
  // false-positive the way a byte-counting check would.
  const emojiRoot = makeRepo();
  fs.mkdirSync(path.dirname(roleNotesPath(emojiRoot, "feature")), { recursive: true });
  fs.writeFileSync(roleNotesPath(emojiRoot, "feature"), "\u{1F600}".repeat(ROLE_NOTES_MAX_BYTES / 2));
  assert.equal(checkRoleNotes(emojiRoot).level, "ok");

  // Non-notes files are ignored rather than counted as roles.
  fs.writeFileSync(path.join(notesDir, "scratch.txt"), "y".repeat(ROLE_NOTES_MAX_BYTES + 1));
  assert.equal(checkRoleNotes(okRoot).level, "warn", "still warns on the oversized role note");
});

test("checkRoleNotes warns on a lessons file grown past its store caps, and the director's absence leaves a clean role ok", () => {
  const absent = makeRepo();
  assert.deepEqual(checkRoleNotes(absent), { level: "ok", detail: "no role notes recorded yet" });

  // A healthy lessons store (well under the caps): ok, no warning.
  const okRoot = makeRepo();
  const lessonsDir = path.dirname(roleLessonsPath(okRoot, "feature"));
  fs.mkdirSync(lessonsDir, { recursive: true });
  fs.writeFileSync(roleLessonsPath(okRoot, "feature"), "<!-- next: L2 -->\n- L1 (2026-11-12): keep this\n");
  const ok = checkRoleNotes(okRoot);
  assert.equal(ok.level, "ok");
  assert.match(ok.detail, /within the/);

  // 13 lessons (over the 12-lesson count cap): the row warns, naming the role and its lesson count.
  fs.writeFileSync(roleLessonsPath(okRoot, "planner"),
    "<!-- next: L14 -->\n" + Array.from({ length: ROLE_LESSONS_MAX_COUNT + 1 }, (_, i) => `- L${i + 1} (2026-11-12): x`).join("\n") + "\n");
  const warn = checkRoleNotes(okRoot);
  assert.equal(warn.level, "warn");
  assert.match(warn.detail, /planner/);
  assert.match(warn.detail, /13 lessons/);
  assert.doesNotMatch(warn.detail, /feature/, "the healthy role is not named");
});

test("checkRoleNotes names the three heaviest oversized notes then appends 'and N more'", () => {
  const root = makeRepo();
  const notesDir = path.dirname(roleNotesPath(root, "clean"));
  fs.mkdirSync(notesDir, { recursive: true });
  // Four roles past the read bound, so the row's cap-3 named list and its tail are exercised:
  // the walk sorts descending by chars, so feature (5000) leads and bugfix (4100) is the tail.
  fs.writeFileSync(roleNotesPath(root, "feature"), "x".repeat(5000));
  fs.writeFileSync(roleNotesPath(root, "planner"), "x".repeat(4500));
  fs.writeFileSync(roleNotesPath(root, "qa"), "x".repeat(4200));
  fs.writeFileSync(roleNotesPath(root, "bugfix"), "x".repeat(4100));
  const out = checkRoleNotes(root);
  assert.equal(out.level, "warn");
  assert.equal(
    out.detail,
    `4 notes across 4 roles exceed the ${ROLE_NOTES_MAX_BYTES}-character read bound: feature (5000), planner (4500), qa (4200) and 1 more — each role's prompt shows only the truncated head, so rewrite the note under the cap (tumwater role <id> --notes-file <path> or the tumwater-notes shim)`,
  );
});

test("checkRoleNotes names the three heaviest over-cap lessons files then appends 'and N more'", () => {
  const root = makeRepo();
  const lessonsDir = path.dirname(roleLessonsPath(root, "feature"));
  fs.mkdirSync(lessonsDir, { recursive: true });
  // Four lessons files past the 12-lesson cap, each a different byte size so the descending-
  // by-bytes order is deterministic: feature's store is the heaviest, bugfix's the lightest.
  const store = (role: string, fill: string): string => {
    const text =
      Array.from({ length: ROLE_LESSONS_MAX_COUNT + 1 }, (_, i) => `- L${i + 1} (2026-11-12): ${fill}`).join("\n") + "\n";
    fs.writeFileSync(roleLessonsPath(root, role), text);
    return text;
  };
  const texts: Record<string, string> = {
    feature: store("feature", "aaaaaaaa"),
    planner: store("planner", "bbbbbbb"),
    qa: store("qa", "cccccc"),
    bugfix: store("bugfix", "ddddd"),
  };
  const out = checkRoleNotes(root);
  assert.equal(out.level, "warn");
  assert.equal(
    out.detail,
    `4 lessons files across 4 roles exceed the ${ROLE_LESSONS_MAX_COUNT}-lesson / ${ROLE_LESSONS_MAX_BYTES}-byte store caps: feature (13 lessons, ${Buffer.byteLength(texts.feature!)} bytes), planner (13 lessons, ${Buffer.byteLength(texts.planner!)} bytes), qa (13 lessons, ${Buffer.byteLength(texts.qa!)} bytes) and 1 more — a role's own lesson add will now be refused until one is retired (tumwater role <id> --retire-lesson L<n>, or --clear-lessons to empty the store)`,
  );
});

test("checkSalvagePatches ok with no direct patch, warn naming count and age for one, and pending-only ok", () => {
  const now = Date.now();
  // Missing salvage dir: ok, naming nothing kept.
  const absent = makeRepo();
  assert.deepEqual(checkSalvagePatches(absent, 7), { level: "ok", detail: "no salvaged workspace patches are kept for you" });

  // A patch waiting for a role's next run under pending/ is deliberately out of scope: ok.
  const pending = makeRepo();
  fs.mkdirSync(salvagePendingDir(pending, "feature"), { recursive: true });
  fs.writeFileSync(path.join(salvagePendingDir(pending, "feature"), "a.patch"), "pending");
  assert.equal(checkSalvagePatches(pending, 7).level, "ok");
  assert.equal(
    checkSalvagePatches(pending, 7).detail,
    "no salvaged workspace patches are kept for you",
    "the ok sentence is byte-identical whatever the retention window is",
  );

  // One direct patch: warn naming the count, the oldest patch's age, the patch under its
  // whole-list number, and the `tumwater salvage` remedy.
  const warn = makeRepo();
  fs.mkdirSync(salvageDir(warn), { recursive: true });
  const file = path.join(salvageDir(warn), "a.patch");
  fs.writeFileSync(file, "patch body");
  fs.utimesSync(file, new Date(now - 3_600_000), new Date(now - 3_600_000));
  const out = checkSalvagePatches(warn, 7, now);
  assert.equal(out.level, "warn");
  assert.match(out.detail, /1 salvaged workspace patch kept for you/);
  assert.match(out.detail, /oldest 1h/);
  assert.match(out.detail, /1\. a\.patch/);
  assert.match(out.detail, /tumwater salvage --apply/);
  assert.match(out.detail, /tumwater salvage --show/);
  assert.match(out.detail, /tumwater salvage --drop/);
  assert.doesNotMatch(out.detail, /apply one by hand/, "the remedy names --apply, not a hand git apply");

  // Two patches name each under its oldest-first position, so a printed name is directly
  // addressable by the `--show <n>` / `--drop <n>` the remedy names.
  const two = makeRepo();
  fs.mkdirSync(salvageDir(two), { recursive: true });
  const older = path.join(salvageDir(two), "a.patch");
  fs.writeFileSync(older, "older patch body");
  fs.utimesSync(older, new Date(now - 7_200_000), new Date(now - 7_200_000));
  const newer = path.join(salvageDir(two), "b.patch");
  fs.writeFileSync(newer, "newer patch body");
  fs.utimesSync(newer, new Date(now - 1_800_000), new Date(now - 1_800_000));
  const twoOut = checkSalvagePatches(two, 7, now);
  assert.equal(twoOut.level, "warn");
  assert.match(twoOut.detail, /2 salvaged workspace patches kept for you/);
  assert.match(twoOut.detail, /oldest 2h/);
  assert.match(twoOut.detail, /1\. a\.patch, 2\. b\.patch/);
});

test("checkSalvagePatches names the three oldest patches under their whole-list numbers then appends 'and N more'", () => {
  const now = Date.now();
  const root = makeRepo();
  fs.mkdirSync(salvageDir(root), { recursive: true });
  // Four kept patches, oldest first: a (4h), b (3h), c (2h), d (1h). The row names the three
  // oldest under their whole-list 1-based positions — the numbers the `tumwater salvage` list
  // prints and `--show <n>` / `--drop <n>` address — and tails the count of the rest.
  for (const [file, hoursAgo] of [["a.patch", 4], ["b.patch", 3], ["c.patch", 2], ["d.patch", 1]] as const) {
    const full = path.join(salvageDir(root), file);
    fs.writeFileSync(full, "patch body");
    fs.utimesSync(full, new Date(now - hoursAgo * 3_600_000), new Date(now - hoursAgo * 3_600_000));
  }
  const out = checkSalvagePatches(root, 7, now);
  assert.equal(out.level, "warn");
  assert.match(
    out.detail,
    /4 salvaged workspace patches kept for you \(oldest 4h, a\.patch\): 1\. a\.patch, 2\. b\.patch, 3\. c\.patch and 1 more; session retention prunes a patch older than 7d/,
  );
  assert.doesNotMatch(out.detail, /d\.patch/, "the newest patch is past the cap and unnamed");
});

// The row names the window it prunes on, not just that a deadline exists (the follow-up the
// dashboard salvage-View plan recorded): one clause, phrased once, that `tumwater status`'s
// standing alert copies whole.
test("checkSalvagePatches names the retention window — a countdown ahead of the deadline, the next prune pass once it is due, and never pruned when the window is off", () => {
  const now = Date.now();
  const HOUR = 3_600_000;
  /** A repo whose salvage dir holds one `a.patch` saved `savedAgo` ms before `now` — the mtime
   * is the field both this row and the prune pass read. */
  const onePatch = (savedAgo: number) => {
    const root = makeRepo();
    fs.mkdirSync(salvageDir(root), { recursive: true });
    const file = path.join(salvageDir(root), "a.patch");
    fs.writeFileSync(file, "patch body");
    fs.utimesSync(file, new Date(now - savedAgo), new Date(now - savedAgo));
    return root;
  };

  // A live window with the deadline ahead: the window in days plus a countdown for the oldest.
  // A 1 h-old patch under a 1 d window has 23 h left, and the clause sits between the named
  // patches and the remedy.
  const ahead = checkSalvagePatches(onePatch(HOUR), 1, now);
  assert.equal(ahead.level, "warn");
  for (const phrase of [
    "1 salvaged workspace patch kept for you",
    "oldest 1h",
    "1. a.patch",
    "; session retention prunes a patch older than 1d, so the oldest goes in 23h",
    "tumwater salvage --apply <n>",
  ]) {
    assert.ok(ahead.detail.includes(phrase), `the detail names ${phrase}`);
  }
  const ordered = [
    "1 salvaged workspace patch kept for you",
    "oldest 1h",
    "1. a.patch",
    "; session retention prunes a patch older than 1d, so the oldest goes in 23h",
    "tumwater salvage --apply <n>",
  ].map((p) => ahead.detail.indexOf(p));
  assert.deepEqual(ordered, [...ordered].sort((a, b) => a - b), "the clause sits after the named patches, before the remedy");

  // A disabled window states the threat is off outright, still as a warn, with no countdown.
  const off = checkSalvagePatches(onePatch(HOUR), 0, now);
  assert.equal(off.level, "warn", "a disabled window is information, not a new warning");
  assert.match(off.detail, /; session retention is off, so these patches are never pruned/);
  assert.doesNotMatch(off.detail, /goes in /, "a disabled window names no countdown");
  assert.doesNotMatch(off.detail, /older than 0d/);

  // A window the oldest patch has already outlived (a stopped team, a failed pass): the same
  // window and "at the next prune pass" — never the 0s countdown humanUntil would clamp to.
  const past = checkSalvagePatches(onePatch(48 * HOUR), 1, now);
  assert.equal(past.level, "warn");
  assert.match(past.detail, /; session retention prunes a patch older than 1d, so the oldest goes at the next prune pass/);
  assert.doesNotMatch(past.detail, /goes in 0s/);
  assert.doesNotMatch(past.detail, /goes in -/);

  // The boundary: a patch exactly `retentionDays` days old sits at the pass's cutoff — the very
  // next pass reaches it — so it reads the next-pass wording, never a `0s` countdown.
  const due = checkSalvagePatches(onePatch(24 * HOUR), 1, now);
  assert.match(due.detail, /goes at the next prune pass/);
  assert.doesNotMatch(due.detail, /goes in 0s/);

  // Just ahead of the cutoff, but under half a second: secondsUntil rounds it to 0, so the
  // clause takes the next-pass wording rather than a `0s` countdown.
  const imminent = checkSalvagePatches(onePatch(24 * HOUR - 400), 1, now);
  assert.match(imminent.detail, /goes at the next prune pass/);
  assert.doesNotMatch(imminent.detail, /goes in 0s/);
});

// The row takes the window the team actually runs: the doctor passes the loaded config's
// sessionRetentionDays, the same last-good/default fallback the contention rows use for
// maxConcurrentChecks.
test("the doctor salvage patches row reads the configured sessionRetentionDays and falls back to the default on an unloadable config", async () => {
  const root = readyRepo();
  const now = Date.now();
  fs.mkdirSync(salvageDir(root), { recursive: true });
  const file = path.join(salvageDir(root), "a.patch");
  fs.writeFileSync(file, "patch body");
  fs.utimesSync(file, new Date(now - 3_600_000), new Date(now - 3_600_000));
  const rowOf = async (report: Awaited<ReturnType<typeof runDoctor>>) =>
    report.checks.find((c) => c.name === "salvage patches");

  writeConfig(root, { sessionRetentionDays: 0 });
  const off = await rowOf(await runDoctor(root, fakeBins("git", "pi"), noProcesses, ["salvage patches"]));
  assert.equal(off?.level, "warn");
  assert.match(off?.detail ?? "", /; session retention is off, so these patches are never pruned/);
  assert.doesNotMatch(off?.detail ?? "", /older than 7d/, "the configured 0 window, not the default 7d");

  // A config that will not load is the `init` row's and the standing config-problem alert's to
  // name; this row still answers with the default window rather than skipping itself.
  writeMalformedJson(path.join(root, "tumwater.json"));
  const fallback = await rowOf(await runDoctor(root, fakeBins("git", "pi"), noProcesses, ["salvage patches"]));
  assert.match(fallback?.detail ?? "", /; session retention prunes a patch older than 7d, so the oldest goes in 7d/);
});

test("checkEventLog fails an events.jsonl whose permissions deny reading", { skip: runningAsRoot() }, () => {
  const root = makeRepo();
  writeEvents(root, [{ ts: Date.now(), loop: "feature", type: "run_end" }]); // retired-name-ok: legacy event field in a fixture
  const log = path.join(root, ".tumwater", "log", "events.jsonl");
  fs.chmodSync(log, 0o000);
  try {
    const out = checkEventLog(root);
    assert.equal(out.level, "fail");
    assert.match(out.detail, /^unreadable: .*events\.jsonl/);
  } finally {
    fs.chmodSync(log, 0o644);
  }
});

test("checkEventLog passes an absent log, fails an unreadable one, and passes a readable one", () => {
  const absent = makeRepo();
  assert.deepEqual(checkEventLog(absent), { level: "ok", detail: "no events yet" });

  const blank = makeRepo();
  writeEvents(blank, []);
  assert.equal(checkEventLog(blank).level, "ok", "a newline-only log is a young project, not damage");

  const empty = makeRepo();
  writeEvents(empty, []);
  fs.truncateSync(path.join(empty, ".tumwater", "log", "events.jsonl"), 0); // a genuinely zero-byte file
  assert.equal(checkEventLog(empty).level, "ok", "a zero-byte log is a young project, not damage");

  const corrupt = makeRepo();
  writeEvents(corrupt, ["{not json"]);
  const bad = checkEventLog(corrupt);
  assert.equal(bad.level, "fail");
  assert.match(bad.detail, /unreadable/);

  // The class of filesystem damage a crash can leave: a directory at the log path. A readable
  // rotated archive must not mask it — rotation is the steady state.
  const damaged = makeRepo();
  fs.mkdirSync(path.join(damaged, ".tumwater", "log", "events.jsonl"), { recursive: true });
  writeLogLines(path.join(damaged, ".tumwater", "log", "events.jsonl.1"), [
    { ts: Date.now(), loop: "feature", type: "run_end" }, // retired-name-ok: legacy event field in a fixture
  ]);
  assert.equal(checkEventLog(damaged).level, "fail");

  const good = makeRepo();
  writeEvents(good, [{ ts: Date.now(), loop: "feature", type: "run_end" }]); // retired-name-ok: legacy event field in a fixture
  assert.equal(checkEventLog(good).level, "ok");
});

test("checkEventLog's ok detail names the oldest generation's first day and the file count", () => {
  const root = makeRepo();
  // Live file plus two rotated generations: the oldest (.2) names how far back history reaches.
  writeEvents(root, [{ ts: tsDaysAgo(1), loop: "feature", type: "run_end" }]); // retired-name-ok: legacy event field in a fixture
  writeLogLines(path.join(root, ".tumwater", "log", "events.jsonl.1"), [
    { ts: tsDaysAgo(3), loop: "feature", type: "run_end" }, // retired-name-ok: legacy event field in a fixture
  ]);
  writeLogLines(path.join(root, ".tumwater", "log", "events.jsonl.2"), [
    { ts: tsDaysAgo(7), loop: "feature", type: "run_end" }, // retired-name-ok: legacy event field in a fixture
  ]);
  const out = checkEventLog(root);
  assert.equal(out.level, "ok");
  assert.match(out.detail, new RegExp(`history from ${dayKey(tsDaysAgo(7))}, 3 files`));
});

test("checkEventLog's history phrase reads an oldest generation written under a legacy event name", () => {
  const root = makeRepo();
  writeEvents(root, [{ ts: tsDaysAgo(1), loop: "feature", type: "run_end" }]); // retired-name-ok: legacy event field in a fixture
  // The oldest generation's first line predates the type rename: the doctor's first-line read
  // goes through parseEventLine like every other reader, so the legacy name still names a day.
  writeLogLines(path.join(root, ".tumwater", "log", "events.jsonl.1"), [
    JSON.stringify({ ts: tsDaysAgo(4), source: "feature", type: "tick_end" }), // vocabulary-ok: legacy event name read from old logs // retired-name-ok: legacy name
  ]);
  const out = checkEventLog(root);
  assert.equal(out.level, "ok");
  assert.match(out.detail, new RegExp(`history from ${dayKey(tsDaysAgo(4))}, 2 files`));
});

test("checkEventLog's history phrase reads no history from a first line that carries no timestamp", () => {
  const root = makeRepo();
  // A first line that parses as an event object but carries no usable timestamp names no
  // history — the ok row stays readable rather than day-bucketing an unusable `ts`.
  writeLogLines(path.join(root, ".tumwater", "log", "events.jsonl.1"), [
    { source: "feature", type: "team_started" },
  ]);
  const out = checkEventLog(root);
  assert.equal(out.level, "ok");
  assert.doesNotMatch(out.detail, /history from/);
});

test("checkEventLog's history phrase names no history from a first line whose ts is past Date's range", () => {
  // JSON's `1e999` parses to Infinity and `1e16` stays finite but past Date's ±8.64e15 ms
  // range: both pass a bare `typeof ts === "number"` guard, and dayKey of either renders the
  // NaN day key. The phrase must go through eventDayKey's finite-and-in-range test — the one
  // home the event feed's day bucketing applies — so an unusable ts reads as no history.
  for (const ts of ["1e999", "1e16"]) {
    const root = makeRepo();
    writeLogLines(path.join(root, ".tumwater", "log", "events.jsonl.1"), [
      `{"source":"feature","type":"team_started","ts":${ts}}`,
    ]);
    const out = checkEventLog(root);
    assert.equal(out.level, "ok");
    assert.doesNotMatch(out.detail, /history from/);
  }
});
// checkEmptyRootFiles resolves git through the harness's own resolvedGitBin, so the fixtures
// commit through the same resolution to stay honest about which binary the check will read.
function commitVia(root: string, ...args: string[]): void {
  spawnSync(resolvedGitBin(), ["-c", "user.name=t", "-c", "user.email=t@e.c", ...args], { cwd: root, stdio: "ignore" });
}
/** A makeRepo'd repo with a zero-byte file committed at the root (and, when given, in a dir). */
function repoWithEmptyRootFile(root: string, name: string, inDir?: string): string {
  const p = inDir ? path.join(root, inDir, name) : path.join(root, name);
  if (inDir) fs.mkdirSync(path.join(root, inDir), { recursive: true });
  fs.writeFileSync(p, "");
  commitVia(root, "add", "-A");
  commitVia(root, "commit", "-m", "empty");
  return root;
}
test("checkEmptyRootFiles fails naming a tracked zero-byte root file", () => {
  const root = repoWithEmptyRootFile(makeRepo(), "junk");
  const out = checkEmptyRootFiles(root);
  assert.equal(out.level, "fail");
  assert.match(out.detail, /1 empty tracked root file: junk/);
  assert.match(out.detail, /git rm/);
});
test("checkEmptyRootFiles passes a root with no empty tracked file, and ignores subdirectory empties", () => {
  const clean = makeRepo();
  assert.equal(checkEmptyRootFiles(clean).level, "ok");
  // A zero-byte file below the root (a .gitkeep, an intentionally-empty marker) is legitimate.
  const sub = repoWithEmptyRootFile(makeRepo(), "keep.txt", "notes");
  assert.equal(checkEmptyRootFiles(sub).level, "ok");
});
test("checkEmptyRootFiles names every leaked root file and the extras count", () => {
  const root = makeRepo();
  for (const name of ["a", "b", "c", "d", "e", "f", "g", "h", "i"])
    fs.writeFileSync(path.join(root, name), "");
  commitVia(root, "add", "-A");
  commitVia(root, "commit", "-m", "leak");
  const out = checkEmptyRootFiles(root);
  assert.equal(out.level, "fail");
  assert.match(out.detail, /9 empty tracked root files/);
  assert.match(out.detail, /a, b, c, d, e, f, g, h/);
  assert.match(out.detail, /\(and 1 more\)/);
});
test("checkEmptyRootFiles reads ok for a directory that is not a git checkout", () => {
  const out = checkEmptyRootFiles(tmpdir());
  assert.deepEqual(out, { level: "ok", detail: "not a git checkout — no tracked root files to scan" });
});
// The check's `git ls-files -z` probe is a synchronous spawnSync, so a wedged git (an unmounted
// volume, a locked index) would block the whole event loop with no timer or watchdog able to
// run until it returned — hanging the doctor the operator ran. This pins the bound: a fake
// git that never exits is abandoned at its timeout (SIGKILL) and the row fails loudly naming
// the deadline. Before the fix the probe had no timeout, so the call waited out the fake.
test("a wedged git cannot hang the empty-files row: the probe is bounded and the row fails", () => {
  const root = makeRepo(); // a real checkout (its .git is what makes the probe run)
  const scratch = tmpdir("tw-wedged-git-");
  const bin = path.join(scratch, "bin");
  fs.mkdirSync(bin);
  const fake = path.join(bin, "git");
  fs.writeFileSync(fake, "#!/bin/sh\nexec sleep 30\n");
  fs.chmodSync(fake, 0o755);
  try {
    const started = Date.now();
    const out = checkEmptyRootFiles(root, { gitBin: () => fake, timeoutMs: 500 });
    const elapsed = Date.now() - started;
    assert.equal(out.level, "fail");
    assert.match(out.detail, /did not finish within 0\.5 s/);
    assert.ok(
      elapsed < 5000, // timing-bound-ok: boundedness contract — the 0.5 s probe bound
      `the probe was not bounded: it took ${elapsed}ms`,
    );
  }
  finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});

// The tracked-and-ignored row (BUGS.md 2026-12-13): a file git tracks while an ignore rule
// covers it — a runtime artifact that slipped into version control (`git add -f` or a blanket
// `git add -A` before the rule existed). The row exists so the next models.json-class stray
// surfaces as a standing doctor row instead of a dirty tree or an accidental re-commit. The
// fixtures seed the stray the way f23930a82 swept models.json in: an ignore rule committed,
// then the matching file force-added.
/** A makeRepo'd repo whose committed .gitignore rule covers a file committed with `git add -f`. */
function repoWithTrackedIgnoredFile(root: string, rule: string, name: string): string {
  fs.writeFileSync(path.join(root, ".gitignore"), `${rule}\n`);
  commitVia(root, "add", "-A");
  commitVia(root, "commit", "-m", "ignore");
  fs.writeFileSync(path.join(root, name), "runtime artifact\n");
  commitVia(root, "add", "-f", name);
  commitVia(root, "commit", "-m", "stray");
  return root;
}
test("checkTrackedAndIgnored fails naming a tracked file an ignore rule covers", () => {
  const root = repoWithTrackedIgnoredFile(makeRepo(), "*.pid", "app.pid");
  const out = checkTrackedAndIgnored(root);
  assert.equal(out.level, "fail");
  assert.match(out.detail, /1 tracked-but-ignored file: app\.pid/);
  assert.match(out.detail, /git rm --cached/);
});
test("checkTrackedAndIgnored passes a root with no tracked-but-ignored file", () => {
  const clean = makeRepo();
  assert.equal(checkTrackedAndIgnored(clean).level, "ok");
  // The rule working as intended — a matching file that stays untracked — is not a stray:
  // only tracked matches fail the row.
  const untracked = makeRepo();
  fs.writeFileSync(path.join(untracked, ".gitignore"), "*.pid\n");
  commitVia(untracked, "add", "-A");
  commitVia(untracked, "commit", "-m", "ignore");
  fs.writeFileSync(path.join(untracked, "app.pid"), "");
  assert.equal(checkTrackedAndIgnored(untracked).level, "ok");
});
test("checkTrackedAndIgnored names every tracked-but-ignored file and the extras count", () => {
  const root = makeRepo();
  fs.writeFileSync(path.join(root, ".gitignore"), "*.pid\n");
  commitVia(root, "add", "-A");
  commitVia(root, "commit", "-m", "ignore");
  const names = ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9"].map((n) => `${n}.pid`);
  for (const name of names) fs.writeFileSync(path.join(root, name), "");
  commitVia(root, "add", "-f", ...names);
  commitVia(root, "commit", "-m", "strays");
  const out = checkTrackedAndIgnored(root);
  assert.equal(out.level, "fail");
  assert.match(out.detail, /9 tracked-but-ignored files/);
  assert.match(out.detail, /p1\.pid, p2\.pid, p3\.pid, p4\.pid, p5\.pid, p6\.pid, p7\.pid, p8\.pid/);
  assert.match(out.detail, /\(and 1 more\)/);
});
test("checkTrackedAndIgnored reads ok for a directory that is not a git checkout", () => {
  const out = checkTrackedAndIgnored(tmpdir());
  assert.deepEqual(out, { level: "ok", detail: "not a git checkout — no tracked files to scan" });
});
// The bound mirrors the empty-files probe's: the synchronous spawnSync blocks the whole event
// loop until the child returns, so a wedged git must be killed at the timeout and the row fail
// loudly naming the deadline rather than hang the doctor the operator ran.
test("a wedged git cannot hang the tracked-and-ignored row: the probe is bounded and the row fails", () => {
  const root = makeRepo(); // a real checkout (its .git is what makes the probe run)
  const scratch = tmpdir("tw-wedged-git-ti-");
  const bin = path.join(scratch, "bin");
  fs.mkdirSync(bin);
  const fake = path.join(bin, "git");
  fs.writeFileSync(fake, "#!/bin/sh\nexec sleep 30\n");
  fs.chmodSync(fake, 0o755);
  try {
    const started = Date.now();
    const out = checkTrackedAndIgnored(root, { gitBin: () => fake, timeoutMs: 500 });
    const elapsed = Date.now() - started;
    assert.equal(out.level, "fail");
    assert.match(out.detail, /did not finish within 0\.5 s/);
    assert.ok(
      elapsed < 5000, // timing-bound-ok: boundedness contract — the 0.5 s probe bound
      `the probe was not bounded: it took ${elapsed}ms`,
    );
  }
  finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});
test("checkTrackedAndIgnored fails naming the read error when the listing cannot be read", () => {
  const root = makeRepo();
  const scratch = tmpdir("tw-bad-listing-ti-");
  const bin = path.join(scratch, "bin");
  fs.mkdirSync(bin);
  const fake = path.join(bin, "git");
  fs.writeFileSync(fake, "#!/bin/sh\necho 'fatal: unable to read index' >&2\nexit 128\n");
  fs.chmodSync(fake, 0o755);
  try {
    const out = checkTrackedAndIgnored(root, { gitBin: () => fake });
    assert.equal(out.level, "fail");
    assert.match(out.detail, /could not read the tracked-but-ignored file list: fatal: unable to read index/);
  }
  finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});

// The clean-blockers row (BUGS.md 2026-12-08, companion to the run-start clean's self-heal in
// src/git/worktree-clean.ts): a dry-run `git clean -nd` per slot worktree, ahead of the run,
// naming the untracked paths the current user cannot delete. The real-git tests pin the
// permission wall the way test/worktree-clean.test.ts does (mode 555, skipped as root, where
// chmod cannot stop the process); the fake-git tests pin the parse and the probe-failure arm
// without needing a wall.

/** A leased-slot-shaped worktree under root's worktrees dir. Returns the worktree dir. */
function slotWorktree(root: string, name = "_slot-9"): string {
  const wt = path.join(root, ".tumwater", "worktrees", name);
  fs.mkdirSync(path.dirname(wt), { recursive: true });
  sh(root, "git", "worktree", "add", "--detach", wt, "HEAD");
  return wt;
}

test("checkCleanBlockers warns naming an untracked directory the current user cannot delete", (t) => {
  if (skipIfRoot(t, "root ignores the permission wall this reproduces behind")) return;
  const root = makeRepo();
  const wt = slotWorktree(root);
  fs.mkdirSync(path.join(wt, ".build", "sub"), { recursive: true });
  fs.writeFileSync(path.join(wt, ".build", "sub", "a.o"), "obj");
  fs.writeFileSync(path.join(wt, "junk.txt"), "junk"); // deletable: not named
  fs.chmodSync(path.join(wt, ".build"), 0o555);
  const out = checkCleanBlockers(root);
  assert.equal(out.level, "warn");
  assert.match(out.detail, /1 untracked path git clean cannot delete: _slot-9: \.build/);
  assert.match(out.detail, /sudo chown -R/);
  assert.doesNotMatch(out.detail, /junk\.txt/, "a deletable untracked file is not a blocker");
  fs.chmodSync(path.join(wt, ".build"), 0o755); // teardown can delete it
});

test("checkCleanBlockers warns when an untracked file sits in a directory it cannot write", (t) => {
  if (skipIfRoot(t, "root ignores the permission wall this reproduces behind")) return;
  const root = makeRepo();
  // A tracked file keeps `.build` itself out of the clean's listing, so the dry run names the
  // untracked file inside it — and deleting that file needs write on the locked parent. The
  // commit lands before the worktree is cut so the slot's detached HEAD carries it.
  fs.mkdirSync(path.join(root, ".build"));
  fs.writeFileSync(path.join(root, ".build", "keep.txt"), "keep");
  sh(root, "git", "add", ".build/keep.txt");
  sh(root, "git", "-c", "user.name=t", "-c", "user.email=t@e.c", "commit", "-m", "keep");
  const wt = slotWorktree(root);
  fs.writeFileSync(path.join(wt, ".build", "fresh.o"), "obj");
  fs.chmodSync(path.join(wt, ".build"), 0o555);
  const out = checkCleanBlockers(root);
  assert.equal(out.level, "warn");
  assert.match(out.detail, /_slot-9: \.build\/fresh\.o/);
  fs.chmodSync(path.join(wt, ".build"), 0o755); // teardown can delete it
});

test("checkCleanBlockers passes a slot worktree whose untracked paths are all deletable", () => {
  const root = makeRepo();
  const wt = slotWorktree(root);
  fs.mkdirSync(path.join(wt, ".build"), { recursive: true });
  fs.writeFileSync(path.join(wt, ".build", "a.o"), "obj");
  fs.writeFileSync(path.join(wt, "junk.txt"), "junk");
  const out = checkCleanBlockers(root);
  assert.deepEqual(out, {
    level: "ok",
    detail: "1 slot worktree probed — no untracked path the current user cannot delete",
  });
});

test("checkCleanBlockers reads ok when no canonical slot worktree exists", () => {
  // The worktrees dir exists but holds only non-slot dirs (a gate mirror, a legacy role
  // checkout): nothing to probe, and the row must not reach for git at all.
  const root = makeRepo();
  fs.mkdirSync(path.join(root, ".tumwater", "worktrees", "_gate-main"), { recursive: true });
  fs.mkdirSync(path.join(root, ".tumwater", "worktrees", "bugfix"), { recursive: true });
  assert.deepEqual(checkCleanBlockers(root), { level: "ok", detail: "no slot worktrees to probe" });
  // No worktrees dir at all reads the same.
  assert.deepEqual(checkCleanBlockers(makeRepo()), { level: "ok", detail: "no slot worktrees to probe" });
});

test("checkCleanBlockers parses the dry-run listing through a fake git", (t) => {
  // The fake lists two paths; the real filesystem decides deletability — `locked/` is a
  // directory the probe cannot write, `free.txt`'s parent is writable. Pins the `Would
  // remove` parse (trailing slash on directories included) without a permission fixture.
  if (skipIfRoot(t, "root ignores the permission wall this reproduces behind")) return;
  const root = makeRepo();
  const wt = slotWorktree(root);
  fs.mkdirSync(path.join(wt, "locked"));
  fs.writeFileSync(path.join(wt, "free.txt"), "x");
  fs.chmodSync(path.join(wt, "locked"), 0o555);
  const dir = tmpdir("doctor-clean-fake-");
  const fake = path.join(dir, "git");
  fs.writeFileSync(fake, "#!/bin/sh\necho 'Would remove locked/'\necho 'Would remove free.txt'\n");
  fs.chmodSync(fake, 0o755);
  const out = checkCleanBlockers(root, { gitBin: () => fake });
  assert.equal(out.level, "warn");
  assert.match(out.detail, /_slot-9: locked/);
  assert.doesNotMatch(out.detail, /free\.txt/);
  fs.chmodSync(path.join(wt, "locked"), 0o755); // teardown can delete it
});

test("checkCleanBlockers warns when the probe cannot run in a slot worktree", () => {
  const root = makeRepo();
  slotWorktree(root);
  const dir = tmpdir("doctor-clean-fail-");
  const fake = path.join(dir, "git");
  fs.writeFileSync(fake, "#!/bin/sh\necho 'fatal: not a git repository' >&2\nexit 128\n");
  fs.chmodSync(fake, 0o755);
  const out = checkCleanBlockers(root, { gitBin: () => fake });
  assert.equal(out.level, "warn");
  assert.match(out.detail, /could not probe 1 slot worktree with git clean -nd: _slot-9: fatal: not a git repository/);
});

test("checkCleanBlockers caps the blocked list at eight and counts the rest", (t) => {
  // Cap+1 past the row's slice(0, 8): nine undeletable directories, the fake git listing them
  // in dry-run order so the pin reads which eight are named and what the tail counts. The count
  // and its plural read the blocked total; the ninth path is counted, never named.
  if (skipIfRoot(t, "root ignores the permission wall this reproduces behind")) return;
  const root = makeRepo();
  const wt = slotWorktree(root);
  for (let i = 0; i < 9; i++) {
    fs.mkdirSync(path.join(wt, `locked${i}`));
    fs.chmodSync(path.join(wt, `locked${i}`), 0o555);
  }
  const dir = tmpdir("doctor-clean-cap-");
  const fake = path.join(dir, "git");
  const lines = Array.from({ length: 9 }, (_, i) => `echo 'Would remove locked${i}/'`).join("\n");
  fs.writeFileSync(fake, `#!/bin/sh\n${lines}\n`);
  fs.chmodSync(fake, 0o755);
  const out = checkCleanBlockers(root, { gitBin: () => fake });
  assert.equal(out.level, "warn");
  assert.match(out.detail, /9 untracked paths git clean cannot delete: /);
  const named = Array.from({ length: 8 }, (_, i) => `_slot-9: locked${i}/`).join(", ");
  assert.ok(out.detail.includes(named), "the first eight blocked paths are named in dry-run order");
  assert.doesNotMatch(out.detail, /locked8/, "the ninth path is counted, not named");
  assert.match(out.detail, /\(and 1 more\)/);
  for (let i = 0; i < 9; i++) fs.chmodSync(path.join(wt, `locked${i}`), 0o755); // teardown can delete them
});

test("checkDiskSpace fails below the floor, warns in the reclaim band, passes above it, and warns when unmeasurable", () => {
  // plans/disk-floor.md parts 1/4 and 2/4: the check shares the gate's floor, so doctor and
  // the running team agree on when the disk is a problem, and warns while pressure reclaim
  // will run but new work still starts.
  const root = tmpdir("doctor-disk-");
  const below = checkDiskSpace(root, 10, 40, () => 9_000_000_000);
  assert.equal(below.level, "fail");
  assert.match(below.detail, /9\.0 GB free/);
  assert.match(below.detail, /10 GB diskHoldGB floor/);
  const reclaiming = checkDiskSpace(root, 10, 40, () => 20_000_000_000);
  assert.equal(reclaiming.level, "warn");
  assert.match(reclaiming.detail, /40 GB diskReclaimGB threshold/);
  assert.equal(checkDiskSpace(root, 10, 40, () => 50_000_000_000).level, "ok");
  assert.equal(
    checkDiskSpace(root, 0, 0, () => 1).level,
    "ok",
    "0 disables the hold and reclaim, so the check always passes",
  );
  const unmeasurable = checkDiskSpace(root, 10, 40, () => null);
  assert.equal(unmeasurable.level, "warn");
  assert.match(unmeasurable.detail, /cannot measure free space/);
});

test("diskReclaimPhrase sums freed space and counts pressure passes", () => {
  const pass = (mode: string, freedGB: unknown) =>
    ({ ts: Date.now(), source: "reclaim", type: "disk_reclaim", message: "", mode, freedGB }) as HarnessEvent;
  assert.equal(
    diskReclaimPhrase([pass("pressure", 4.0), pass("idle", 2.4), pass("pressure", 6.0), buildEvent({ durationMs: 1000 })]),
    "reclaim in the last 24h freed 12.4 GB over 3 passes, 2 under pressure",
  );
  assert.equal(diskReclaimPhrase([pass("idle", 2.4)]), "reclaim in the last 24h freed 2.4 GB over 1 pass");
  assert.equal(diskReclaimPhrase([]), undefined);
  assert.equal(
    diskReclaimPhrase([pass("idle", "lots")]),
    "reclaim in the last 24h freed 0.0 GB over 1 pass",
  );
});

test("checkDiskSpace appends the last 24h of reclaim passes", () => {
  const root = tmpdir("doctor-disk-reclaim-");
  logEvent(root, { source: "reclaim", type: "disk_reclaim", message: "p", mode: "pressure", freedGB: 3 } as never);
  logEvent(root, { ts: Date.now() - 48 * 3_600_000, source: "reclaim", type: "disk_reclaim", message: "old", mode: "pressure", freedGB: 50 } as never);
  const out = checkDiskSpace(root, 10, 40, () => 50_000_000_000);
  assert.equal(out.level, "ok");
  assert.match(out.detail, /· reclaim in the last 24h freed 3\.0 GB over 1 pass, 1 under pressure$/);
});

test("checkMergeLock classifies absent, live (with and without pid), and stale locks", () => {
  const root = makeRepo();
  assert.deepEqual(checkMergeLock(root), { level: "ok", detail: "not held" });

  const lockDir = path.join(root, ".tumwater", "merge.lock");
  fs.mkdirSync(lockDir, { recursive: true });
  try {
    // Fresh dir with no pid file yet: the holder may be mid-creation — live, not stale.
    assert.deepEqual(checkMergeLock(root), { level: "ok", detail: "held (pid not yet written)" });

    fs.writeFileSync(path.join(lockDir, "pid"), String(process.pid));
    const live = checkMergeLock(root);
    assert.equal(live.level, "ok");
    assert.match(live.detail, new RegExp(`held by running role \\(pid ${process.pid}\\)`));

    // A dead pid makes the lock stale — a warning, never a failure (it self-heals on next merge).
    fs.writeFileSync(path.join(lockDir, "pid"), "999999999");
    assert.deepEqual(checkMergeLock(root), { level: "warn", detail: "stale — will be broken on next merge" });

    // Age alone breaks a lock even when its pid is still alive (a reused pid).
    fs.writeFileSync(path.join(lockDir, "pid"), String(process.pid));
    backdate(lockDir, 11 * 60 * 1000);
    assert.deepEqual(checkMergeLock(root), { level: "warn", detail: "stale — will be broken on next merge" });
  } finally {
    fs.rmSync(lockDir, { recursive: true, force: true });
  }
});

test("checkBuildCheck names the declared script and walks up from a worktree to the installed root", () => {
  const none = checkBuildCheck(makeRepo());
  // The no-check case is an ok row (2026-11-21): tumwater declares the check itself
  // (check-declaration-request.ts), so the row says the gates stay off until that merges.
  assert.deepEqual(none, {
    level: "ok",
    detail: "none declared yet — tumwater is declaring one: the director finds this project's test, typecheck or build command and declares it, and the review gate's build pre-check, the red-main baseline and redeploy's green check turn on once it merges",
  });

  const root = makeRepo();
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ scripts: { test: "node --test" } }));
  fs.mkdirSync(path.join(root, "node_modules"));
  // No gate command set: the merge lock runs the full check.
  assert.deepEqual(checkBuildCheck(root), { level: "ok", detail: "npm test · full check in the merge lock" });

  // The real worktree layout: the install lives at the repo root, three levels above the worktree.
  const wt = path.join(root, ".tumwater", "worktrees", "cov");
  fs.mkdirSync(wt, { recursive: true });
  assert.deepEqual(checkBuildCheck(wt), { level: "ok", detail: "npm test in ../../.. · full check in the merge lock" });

  // A configured command wins over npm detection and is named verbatim; its cwd (resolved
  // against the start dir) shows when it is not the root itself.
  const configured = makeRepo();
  fs.writeFileSync(path.join(configured, "package.json"), JSON.stringify({ scripts: { test: "node --test" } }));
  fs.mkdirSync(path.join(configured, "node_modules"));
  assert.deepEqual(checkBuildCheck(configured, { check: { command: "pytest -q" } }), {
    level: "ok",
    detail: "pytest -q · full check in the merge lock",
  });
  assert.deepEqual(checkBuildCheck(configured, { check: { command: "pytest -q", cwd: "sub" } }), {
    level: "ok",
    detail: `pytest -q (cwd ${path.join("sub")}) · full check in the merge lock`,
  });

  // With a gate command set (and no mergeCommand), the row names the in-lock command and that
  // the full check runs after merging (Fast merge "Defaults").
  assert.deepEqual(checkBuildCheck(configured, { check: { command: "pytest -q", gateCommand: "npm run test:gate" } }), {
    level: "ok",
    detail: "pytest -q · merge lock runs npm run test:gate, full check after merging",
  });
});

// Build provenance check (src/build/build-info.ts): does dist/ hold the code main describes? The
// stamp and head are injected so every branch runs without compiling anything.
test("checkBuild reports an unstamped dist, a foreign harness, a matching build, and a stale one", async () => {
  const repo = makeRepo();
  const head = headSha(repo);
  const here = { sha: head, builtAt: 1, root: path.resolve(repo) };

  const unstamped = await checkBuild(repo, null);
  assert.equal(unstamped.level, "ok");
  assert.match(unstamped.detail, /no build stamp/);

  // A tumwater installed elsewhere and pointed at this project: its build is never stale here.
  const foreign = await checkBuild(repo, { ...here, root: "/somewhere/else" });
  assert.equal(foreign.level, "ok");
  assert.match(foreign.detail, /not tumwater itself/);
  // The foreign stamp is the harness install's own build — it must not read as this project's
  // dist/, which a non-harness project does not even have.
  assert.match(foreign.detail, /^tumwater version [0-9a-f]{8} /);
  assert.doesNotMatch(foreign.detail, /dist\//);

  const fresh = await checkBuild(repo, here, head);
  assert.equal(fresh.level, "ok");
  assert.match(fresh.detail, /matches main/);

  // A main head that cannot be resolved (git failed, or the caller had none) is not evidence
  // of staleness: the check stays ok and reports the build it did see.
  const noHead = await checkBuild(repo, here, null);
  assert.equal(noHead.level, "ok");
  assert.match(noHead.detail, /^dist\/ from [0-9a-f]{8}$/);

  // Two commits later, one touching src/: stale — a warning (the team runs, just old code),
  // never a fail.
  fs.writeFileSync(path.join(repo, "README.md"), "docs\n");
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-q", "-m", "docs");
  fs.mkdirSync(path.join(repo, "src"));
  fs.writeFileSync(path.join(repo, "src/x.ts"), "export {};\n");
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-q", "-m", "src");
  const stale = await checkBuild(repo, here); // head resolved from the repo itself
  assert.equal(stale.level, "warn");
  assert.match(stale.detail, /is stale — main has 2 later commits touching src, package\.json, tsconfig\.json/);
  assert.match(stale.detail, /npm run build/);

  // With a team up, doctor reports what auto-restart is actually doing rather than the advice
  // that it will handle this — a refused restart never retries until main moves (BUGS.md).
  const running = { sha: head, builtAt: 1, stale: true, aheadCommits: 2, checkedHead: head };
  const pending = await checkBuild(repo, here, undefined, { ...running, restartPending: true });
  assert.match(pending.detail, /auto-restart is under way/);
  assert.doesNotMatch(pending.detail, /npm run build/);
  // A held team: doctor names the step the hold is in, like the build badge (2026-10-30).
  const held = await checkBuild(repo, here, undefined, {
    ...running,
    restartPending: true,
    restartHold: { stage: "checking", since: Date.now() - 6 * 60_000 },
  });
  assert.match(
    held.detail,
    new RegExp(`auto-restart is under way — holding new runs: checking main ${head.slice(0, 8)} before restarting \\(6m\\)$`),
  );
  const blocked = await checkBuild(repo, here, undefined, { ...running, restartBlocked: "main deadbeef is red" });
  assert.equal(blocked.level, "warn");
  assert.match(blocked.detail, /auto-restart is BLOCKED \(main deadbeef is red\) and will not retry until main moves/);
  // A team whose redeploy target is still the running build — no newer commit has passed main's
  // check — must not be told auto-restart will handle it (BUGS.md 2026-10-29).
  const waiting = await checkBuild(repo, here, undefined, {
    sha: head, builtAt: 1, stale: false, aheadCommits: 0, checkedHead: head, waitingForCheck: { head: "f".repeat(40), aheadCommits: 2 },
  });
  assert.equal(waiting.level, "warn");
  assert.match(waiting.detail, /auto-restart waits for a commit that passes main's check — none newer than [0-9a-f]{8} has yet/);
  assert.doesNotMatch(waiting.detail, /npm run build/);
});

test("checkInit warns naming drifted template keys, never rewrites, and its remedy works", async () => {
  const root = readyRepo();
  fs.writeFileSync(
    path.join(root, "tumwater.example.json"),
    JSON.stringify({ minRunIntervalSeconds: 45, mergeBatchMax: 2 }),
  );
  const before = fs.readFileSync(path.join(root, "tumwater.json"), "utf8");
  const warn = checkInit(root);
  assert.equal(warn.level, "warn");
  assert.match(warn.detail, /minRunIntervalSeconds, mergeBatchMax/);
  assert.match(warn.detail, /re-run `tumwater init`/);
  // Read-only: the warning never touches the local file.
  assert.equal(fs.readFileSync(path.join(root, "tumwater.json"), "utf8"), before);

  // The remedy is a real path, not a no-op: init skips an existing config, so reseeding means
  // deleting it first — and then the drift is gone because the seed is the full template merge.
  fs.rmSync(path.join(root, "tumwater.json"));
  await initProject(root, "prompt");
  const ok = checkInit(root);
  assert.equal(ok.level, "ok");
  assert.match(ok.detail, /roles enabled/);
  assert.equal(loadConfig(root).minRunIntervalSeconds, 45);
});

test("checkInit warns on a template that cannot serve as one, naming the file and the fix", async () => {
  const root = readyRepo();
  // Unparseable template: seedConfig would silently seed bare defaults and exampleDrift would
  // report no drift — this warn is the broken template's only signal.
  writeMalformedJson(path.join(root, "tumwater.example.json"));
  const warn = checkInit(root);
  assert.equal(warn.level, "warn");
  assert.match(warn.detail, /broken template: tumwater\.example\.json is not valid JSON/);
  assert.match(warn.detail, /fix the file/);

  // An invalid (but parseable) template warns under the example's name too, listing the
  // actual problems so one edit fixes them all.
  fs.writeFileSync(path.join(root, "tumwater.example.json"), JSON.stringify({ noSuchKey: true }));
  const invalid = checkInit(root);
  assert.equal(invalid.level, "warn");
  assert.match(invalid.detail, /invalid tumwater\.example\.json/);

  // The template problem outranks drift: the drift parse has already failed.
  fs.writeFileSync(path.join(root, "tumwater.example.json"), JSON.stringify({ noSuchKey: true, minRunIntervalSeconds: 45 }));
  const both = checkInit(root);
  assert.equal(both.level, "warn");
  assert.doesNotMatch(both.detail, /template drift/);

  // A valid template restores the ordinary paths: no warn, drift wording again.
  fs.writeFileSync(path.join(root, "tumwater.example.json"), JSON.stringify({ minRunIntervalSeconds: 45 }));
  const healthy = checkInit(root);
  assert.equal(healthy.level, "warn"); // drift reappears: tumwater.json lacks the key again
  assert.match(healthy.detail, /template drift/);
});

test("checkWorktreePool reports the pool, warns on a 25 h pin and on leftover legacy checkouts", () => {
  const root = readyRepo();
  assert.deepEqual(checkWorktreePool(root), { level: "ok", detail: "0 workspaces, 0 leased, 0 pinned" });

  const now = Date.now();
  // A stale pin — a paused role holding a checkout — is the doctor's stuck-pin warning.
  writeSlotsState(root, {
    slots: [
      {
        dir: slotWorktreePath(root, 1),
        lease: null,
        pinnedFor: "feature",
        pinnedAt: now - 25 * 3_600_000,
        lastRole: null,
        lastReleasedAt: null,
      },
    ],
  });
  const pinned = checkWorktreePool(root, now);
  assert.equal(pinned.level, "warn");
  assert.match(pinned.detail, /feature pinned on _slot-1 for 25h/);

  // A fresh pin is ordinary: ok.
  writeSlotsState(root, {
    slots: [
      {
        dir: slotWorktreePath(root, 1),
        lease: null,
        pinnedFor: "feature",
        pinnedAt: now - 1_000,
        lastRole: null,
        lastReleasedAt: null,
      },
    ],
  });
  assert.equal(checkWorktreePool(root, now).level, "ok");

  // A legacy per-role checkout — the retired director's included since Director counts part
  // 4/6 — and a `_land-*` checkout still present warn; the `_slot-<n>` checkouts do not.
  fs.mkdirSync(path.join(worktreesDir(root), "clean"), { recursive: true });
  fs.mkdirSync(path.join(worktreesDir(root), "_land-feature"), { recursive: true });
  fs.mkdirSync(path.join(worktreesDir(root), "director"), { recursive: true });
  fs.mkdirSync(path.join(worktreesDir(root), "_slot-1"), { recursive: true });
  const leftover = checkWorktreePool(root, now);
  assert.equal(leftover.level, "warn");
  assert.match(leftover.detail, /legacy worktrees still present: .*clean/);
  assert.match(leftover.detail, /_land-feature/);
  assert.match(leftover.detail, /director/);
  assert.doesNotMatch(leftover.detail, /_slot-1/);
});

test("staleWorkspacePins is the doctor row's stale-pin selector", () => {
  const root = readyRepo();
  const now = Date.now();
  // The 25 h pin the row's case writes: staleWorkspacePins names the same selection the doctor
  // renders, so the alert and the row cannot drift on what a stale pin is.
  writeSlotsState(root, {
    slots: [
      {
        dir: slotWorktreePath(root, 1),
        lease: null,
        pinnedFor: "feature",
        pinnedAt: now - 25 * 3_600_000,
        lastRole: null,
        lastReleasedAt: null,
      },
      {
        dir: slotWorktreePath(root, 2),
        lease: null,
        pinnedFor: "feature",
        pinnedAt: now - 1_000,
        lastRole: null,
        lastReleasedAt: null,
      },
      {
        dir: slotWorktreePath(root, 3),
        lease: null,
        pinnedFor: null,
        lastRole: null,
        lastReleasedAt: null,
      },
    ],
  });
  assert.deepEqual(staleWorkspacePins(root, now), [
    { role: "feature", dir: "_slot-1", ageMs: 25 * 3_600_000 },
  ]);
  // A fresh pin and an unpinned slot yield no stale pins.
  writeSlotsState(root, {
    slots: [
      {
        dir: slotWorktreePath(root, 1),
        lease: null,
        pinnedFor: "feature",
        pinnedAt: now - 1_000,
        lastRole: null,
        lastReleasedAt: null,
      },
      {
        dir: slotWorktreePath(root, 2),
        lease: null,
        pinnedFor: null,
        lastRole: null,
        lastReleasedAt: null,
      },
    ],
  });
  assert.deepEqual(staleWorkspacePins(root, now), []);
});

// Parallel work instances, part 6/7: the work-instance doctor check — ok with no claims,
// warns on a claim whose entry left the section, on one idle past the release window, and on
// instances sharing a pool smaller than maxConcurrent.
test("checkWorkInstances warns on a gone claim, a stale claim, and too few slots", () => {
  const root = readyRepo();
  assert.deepEqual(checkWorkInstances(root, loadConfig(root)), { level: "ok", detail: "no claimed plans or bugs" });

  // A listed PLANS.md entry, held for 25 h: stale past CLAIM_IDLE_MAX_MS.
  writeConfig(root, { roles: { feature: { instances: 2 } } });
  fs.writeFileSync(path.join(root, "PLANS.md"), twoPlansDoc());
  const now = Date.now();
  saveRunnerState(root, {
    ...freshRunnerState("feature-2"),
    claim: { file: "PLANS.md", key: "alpha", title: "Alpha", at: now - 25 * 3_600_000, source: "assigned" },
  });
  const stale = checkWorkInstances(root, loadConfig(root), now);
  assert.equal(stale.level, "warn");
  assert.match(stale.detail, /claimed plan "Alpha" \(feature-2\) has been idle 25h/);

  // A claim whose key is no longer listed under ## Planned.
  saveRunnerState(root, {
    ...freshRunnerState("feature-2"),
    claim: { file: "PLANS.md", key: "gone", title: "Gone", at: now, source: "assigned" },
  });
  assert.match(checkWorkInstances(root, loadConfig(root), now).detail, /claimed plan "Gone" \(feature-2\) names an entry no longer listed/);

  // A multi-instance feature with a pool below maxConcurrent.
  writeConfig(root, { roles: { feature: { instances: 2 } }, worktreeSlots: 1 });
  const tiny = checkWorkInstances(root, loadConfig(root), now);
  assert.match(tiny.detail, /worktreeSlots 1 is below maxConcurrent/);
});

test("checkWorkInstances names each claim by its file and counts plans and bugs apart", () => {
  const root = readyRepo();
  writeConfig(root, { roles: { feature: { instances: 2 }, bugfix: { instances: 2 } } });
  fs.writeFileSync(path.join(root, "PLANS.md"), twoPlansDoc());
  fs.writeFileSync(path.join(root, "BUGS.md"), "# Bugs\n\n## Open\n\n### An open bug\n\n## Fixed\n\n_None yet._\n");
  const now = Date.now();
  saveRunnerState(root, {
    ...freshRunnerState("feature-2"),
    claim: { file: "PLANS.md", key: "alpha", title: "Alpha", at: now, source: "assigned" },
  });
  const bugClaim = (at: number) =>
    saveRunnerState(root, {
      ...freshRunnerState("bugfix-2"),
      claim: { file: "BUGS.md", key: "an open bug", title: "An open bug", at, source: "assigned" },
    });
  bugClaim(now);
  assert.deepEqual(checkWorkInstances(root, loadConfig(root), now), { level: "ok", detail: "1 claimed plan, 1 claimed bug" });
  bugClaim(now - 25 * 3_600_000);
  assert.match(checkWorkInstances(root, loadConfig(root), now).detail, /claimed bug ".*" \(bugfix-2\) has been idle 25h/);
});

// A disabled role runs no instances, so its `instances` count cannot contend for the checkout
// pool: the work-instance check must stay silent for it rather than warn about a role that is
// not running.
test("checkWorkInstances does not warn about a disabled instance role's pool", () => {
  const root = readyRepo();
  // bugfix pinned to 1: at the shipped default it runs 3 instances and would itself raise the
  // pool clause, hiding what this test is about — the DISABLED feature role must stay silent.
  writeConfig(root, {
    roles: { feature: { enabled: false, instances: 2 }, bugfix: { instances: 1 } },
    worktreeSlots: 1,
  });
  assert.deepEqual(checkWorkInstances(root, loadConfig(root)), { level: "ok", detail: "no claimed plans or bugs" });
});

// The pool-mismatch clause is shared with the always-on instance-pool alert, so the doctor
// row and the alert cannot drift on the trigger, the role list, or the wording.
// smallPoolProblems returns the row's one clause for an enabled multi-instance role when the
// pool is below maxConcurrent, and [] when the pool is at least maxConcurrent, when
// worktreeSlots is unset (default maxConcurrent + 1), or for a disabled instance role.
test("smallPoolProblems returns the row's pool-mismatch clause", () => {
  const root = readyRepo();
  // Every fixture pins bugfix to 1 so the clause names feature alone; the default (unset =
  // DEFAULT_INSTANCES 3) makes both instance roles contend, checked by the last case.
  writeConfig(root, { roles: { feature: { instances: 2 }, bugfix: { instances: 1 } }, worktreeSlots: 1 });
  const small = smallPoolProblems(loadConfig(root)!);
  assert.equal(small.length, 1);
  assert.match(small[0]!, /feature run instances but worktreeSlots 1 is below maxConcurrent 6/);

  // worktreeSlots unset (default maxConcurrent + 1) and at/above maxConcurrent: no problem.
  writeConfig(root, { roles: { feature: { instances: 2 }, bugfix: { instances: 1 } } });
  assert.deepEqual(smallPoolProblems(loadConfig(root)!), []);
  writeConfig(root, { roles: { feature: { instances: 2 }, bugfix: { instances: 1 } }, worktreeSlots: 8 });
  assert.deepEqual(smallPoolProblems(loadConfig(root)!), []);

  // A disabled instance role runs none of its instances, so it never contends.
  writeConfig(root, {
    roles: { feature: { enabled: false, instances: 2 }, bugfix: { instances: 1 } },
    worktreeSlots: 1,
  });
  assert.deepEqual(smallPoolProblems(loadConfig(root)!), []);

  // An unset count means DEFAULT_INSTANCES: with both instance roles left at the default, a
  // small pool names both, in config.roles order.
  writeConfig(root, { worktreeSlots: 1 });
  const both = smallPoolProblems(loadConfig(root)!);
  assert.equal(both.length, 1);
  assert.match(both[0]!, /feature, bugfix run instances but worktreeSlots 1 is below maxConcurrent 6/);
});

// claude transcript disk (plans/agent-backends.md "Sessions" retention, part 4e/7): doctor
// reports the total size for a claude team and reads nothing for a pi-only one.
test("checkClaudeTranscripts totals the transcript dirs for a claude team", () => {
  const home = tmpdir("doctor-claude-home-");
  const projects = path.join(home, ".claude", "projects");
  fs.mkdirSync(path.join(projects, "-slot-one"), { recursive: true });
  fs.mkdirSync(path.join(projects, "-slot-two"), { recursive: true });
  fs.writeFileSync(path.join(projects, "-slot-one", "a.jsonl"), "x".repeat(1500));
  fs.writeFileSync(path.join(projects, "-slot-two", "b.jsonl"), "y".repeat(500));

  const root = readyRepo();
  writeConfig(root, { backend: "claude" });
  const claudeConfig = loadConfig(root);
  const outcome = checkClaudeTranscripts(claudeConfig, home);
  assert.equal(outcome.level, "ok");
  assert.match(outcome.detail, /2\.0 KB across 2 projects/);

  // A pi-only team reads no claude state at all.
  writeConfig(root, {});
  assert.deepEqual(checkClaudeTranscripts(loadConfig(root), home), {
    level: "ok",
    detail: "no model jobs run on claude",
  });

  // A missing transcript dir is informational, not a warning.
  assert.match(
    checkClaudeTranscripts(claudeConfig, tmpdir("doctor-empty-home-")).detail,
    /no transcript dir/,
  );
});

test("checkClaudeTranscripts follows CLAUDE_CONFIG_DIR when it is set", () => {
  const home = tmpdir("doctor-claude-home-");
  const reloc = tmpdir("doctor-claude-reloc-");
  const projects = path.join(reloc, "projects");
  fs.mkdirSync(path.join(projects, "-slot"), { recursive: true });
  fs.writeFileSync(path.join(projects, "-slot", "a.jsonl"), "x".repeat(1500));

  // The default `~/.claude` tree stays empty so a two-arg call must not pick it up.
  fs.mkdirSync(path.join(home, ".claude", "projects"), { recursive: true });

  const root = readyRepo();
  writeConfig(root, { backend: "claude" });
  const outcome = checkClaudeTranscripts(loadConfig(root), home, { CLAUDE_CONFIG_DIR: reloc });
  assert.equal(outcome.level, "ok");
  assert.match(outcome.detail, /^1\.5 KB across 1 project in /);
  assert.ok(outcome.detail.includes(reloc), "the relocated dir is named");

  // Without the env var the default `~/.claude` tree is read (empty here).
  assert.match(checkClaudeTranscripts(loadConfig(root), home).detail, /0 B across 0 projects in /);
});

test("checkPiExtensions names what a team run skips and stands down without a pi seam", () => {
  const home = tmpdir("doctor-pi-home-");
  fs.mkdirSync(path.join(home, ".pi", "agent", "extensions"), { recursive: true });
  fs.writeFileSync(path.join(home, ".pi", "agent", "extensions", "my-tool.js"), "");
  fs.writeFileSync(
    path.join(home, ".pi", "agent", "mcp.json"),
    JSON.stringify({ mcpServers: { funes: { command: "funes" }, aux: { command: "aux" } } }),
  );
  const root = readyRepo();
  // A model on pi makes the row appear.
  writeConfig(root, { model: "local/free-model" });
  const piCfg = loadConfig(root);
  const outcome = checkPiExtensions(piCfg, home, ""); // empty PATH: no `pi list` subprocess
  assert.equal(outcome?.level, "ok");
  assert.match(outcome!.detail, /mcp\.json servers: funes, aux/);
  assert.match(outcome!.detail, /\.pi\/agent\/extensions: my-tool\.js/);

  // No pi seam: the row is omitted entirely (doctor would not reach this host ~/.pi).
  writeConfig(root, { backend: "claude" });
  assert.equal(checkPiExtensions(loadConfig(root), home, ""), null);
});

test("checkPiExtensions keeps only source lines from `pi list` and shows for a default pi team", () => {
  const home = tmpdir("doctor-pi-home2-");
  // A `pi list` that is NOT line-per-package: each package is a two-space source line ("(filtered)"
  // marks a filtered source) optionally followed by its installed path at four spaces, under the
  // bold `User packages:` / `Project packages:` headers.
  const bins = tmpdir("doctor-pi-list-bins-");
  writeScript(path.join(bins, "pi"),
    [
      "echo 'User packages:'",
      "echo '  @goose/one (filtered)'",
      "echo '    /Users/zach/.pi/packages/@goose/one'",
      "echo '  locals'",
      "echo ''",
      "echo 'Project packages:'",
      "echo '  ops-tool'",
      "echo '    /work/.pi/agent/packages/ops-tool'",
      "exit 0",
    ].join("\n"),
  );
  const root = readyRepo();
  // A default pi team — no explicit model — is the feature's main scenario: the run routes to
  // pi and installs pi's own default model, so the row must appear rather than be silently
  // omitted because no model was declared in the config.
  const outcome = checkPiExtensions(loadConfig(root), home, bins);
  assert.equal(outcome?.level, "ok");
  assert.match(outcome!.detail, /packages: @goose\/one \(filtered\), locals, ops-tool/);
  // The headers and the installed paths are never mistaken for packages.
  assert.doesNotMatch(outcome!.detail, /User packages|Project packages|\.pi\/packages|agent\/packages/);
});

test("checkFunes warns for a Claude Code team without a config dir and is ok once one is set", () => {
  const home = tmpdir("doctor-funes-home-");
  fs.mkdirSync(path.join(home, ".funes", "integrations", "claude-plugin"), { recursive: true });
  const funesBin = fakeBins("funes");
  const root = readyRepo();

  // A Claude Code team with no backends.claude.configDir while funes's hook is installed.
  writeConfig(root, { backend: "claude" });
  const claudeCfg = loadConfig(root);
  const warn = checkFunes(claudeCfg, funesBin, home);
  assert.equal(warn?.level, "warn");
  assert.match(warn!.detail, /set backends\.claude\.configDir and log in there once/);

  // Once a team config dir is set, the row is ok (the hook can no longer index team runs).
  writeConfig(root, { backend: "claude", backends: { claude: { configDir: "/team/claude" } } });
  const ok = checkFunes(loadConfig(root), funesBin, home);
  assert.equal(ok?.level, "ok");
  assert.match(ok!.detail, /no team reach/);

  // No funes on PATH: the row is omitted entirely.
  assert.equal(checkFunes(claudeCfg, "", home), null);
});

test("checkClaudeTranscripts reports a sub-KB tree in plain bytes", () => {
  const home = tmpdir("doctor-claude-tiny-");
  const slug = path.join(home, ".claude", "projects", "-tiny");
  fs.mkdirSync(slug, { recursive: true });
  fs.writeFileSync(path.join(slug, "t.jsonl"), "x".repeat(100));
  const root = readyRepo();
  writeConfig(root, { backend: "claude" });
  assert.match(checkClaudeTranscripts(loadConfig(root), home).detail, /^100 B across 1 project in /);
});

test("checkClaudeTranscripts walks nested dirs, skips an unreadable one, and scales to MB", () => {
  const home = tmpdir("doctor-claude-nested-");
  const slug = path.join(home, ".claude", "projects", "-only-slot");
  fs.mkdirSync(path.join(slug, "sub", "deep"), { recursive: true });
  fs.writeFileSync(path.join(slug, "top.jsonl"), "x".repeat(1024 ** 2));
  fs.writeFileSync(path.join(slug, "sub", "deep", "d.jsonl"), "y".repeat(1024 ** 2 / 2));
  // A stray file beside the slug dirs is not a project.
  fs.writeFileSync(path.join(home, ".claude", "projects", "stray.txt"), "z");
  const locked = path.join(slug, "locked");
  fs.mkdirSync(locked);
  fs.writeFileSync(path.join(locked, "hidden.jsonl"), "h".repeat(4096));
  const lockable = !runningAsRoot();
  if (lockable) fs.chmodSync(locked, 0o000);
  try {
    const root = readyRepo();
    writeConfig(root, { backend: "claude" });
    const outcome = checkClaudeTranscripts(loadConfig(root), home);
    assert.equal(outcome.level, "ok");
    assert.match(outcome.detail, /^1\.5 MB across 1 project in /);
  } finally {
    if (lockable) fs.chmodSync(locked, 0o755);
  }
});

// checkBootstrap is informational: it reports the gate's state without writing the latch.
test("checkBootstrap reports an active bootstrap, and stands down without config, entry, or with the latch", () => {
  const root = readyRepo();
  assert.deepEqual(checkBootstrap(root, undefined), { level: "ok", detail: "not bootstrapping" });

  writeConfig(root, {});
  assert.equal(checkBootstrap(root, loadConfig(root)).detail, "not bootstrapping");

  writeConfig(root, { bootstrap: { untilPlansDone: 3 } });
  const config = loadConfig(root);
  const active = checkBootstrap(root, config);
  assert.equal(active.level, "ok");
  assert.match(active.detail, /^bootstrapping: \d+\/3 plans done — plan, feature and director runs$/);

  writeFileDeep(bootstrapLatchPath(root), "");
  assert.equal(checkBootstrap(root, config).detail, "not bootstrapping");
});

test("checkWorktreePool sums the last day of slot_wait events and warns at ten minutes", () => {
  const root = readyRepo();
  const wait = (role: string, purpose: string, waitedMs: number) =>
    logEvent(root, { source: TUMWATER_SOURCE, type: "slot_wait", message: "waited", role, purpose, waitedMs });
  wait("feature", "run", 45_000);
  wait("clean", "verify", 90_000);
  const quiet = checkWorktreePool(root);
  assert.equal(quiet.level, "ok");
  assert.match(quiet.detail, /2 waits to start in the last 24h, 2m total, longest 90s \(clean check\)/);

  wait("feature", "run", 600_000);
  const busy = checkWorktreePool(root);
  assert.equal(busy.level, "warn");
  assert.match(busy.detail, /raise worktreeSlots above 0/);

  const later = checkWorktreePool(root, Date.now() + 48 * 3_600_000);
  assert.equal(later.level, "ok");
  assert.doesNotMatch(later.detail, /wait to start/);
});

test("checkProviderContention sums the last day of provider_wait events and warns at ten minutes", () => {
  const root = readyRepo();
  const wait = (role: string, key: string | undefined, waitedMs: number) =>
    logEvent(root, { source: TUMWATER_SOURCE, type: "provider_wait", role, key, waitedMs });
  wait("feature", "omlx", 240_000);
  wait("clean", undefined, 60_000);
  const quiet = checkProviderContention(root, undefined);
  assert.equal(quiet.level, "ok");
  assert.match(quiet.detail, /2 waits for a provider slot in the last 24h, 5m total, longest 4m \(the omlx slot 4m, also the run cap 60s\)/);

  wait("feature", "omlx", 600_000);
  const cfg = defaultConfig();
  const busy = checkProviderContention(root, cfg);
  assert.equal(busy.level, "warn");
  assert.match(busy.detail, /raise maxConcurrent above 6/);

  const later = checkProviderContention(root, cfg, Date.now() + 48 * 3_600_000);
  assert.equal(later.level, "ok");
  assert.equal(later.detail, "no provider waits");
});

test("checkProviderContention files team-cap waits under the run cap and advises maxConcurrent", () => {
  const root = readyRepo();
  for (let i = 0; i < 2; i++) {
    logEvent(root, { source: TUMWATER_SOURCE, type: "provider_wait", role: "feature", key: "omlx", cap: "team", limit: 3, waitedMs: 600_000 });
  }
  const out = checkProviderContention(root, { ...defaultConfig(), maxConcurrent: 3 });
  assert.equal(out.level, "warn");
  assert.match(out.detail, /\(the run cap\)/);
  assert.match(out.detail, /raise maxConcurrent above 3/);
  assert.doesNotMatch(out.detail, /omlx/);
});

test("checkProviderContention judges the cap only on waits since it last changed", () => {
  // Long waits under the old cap of 2, then a raise to 5 thirty minutes ago and no waits since:
  // the row must not advise raising the cap that was just raised.
  const root = readyRepo();
  const now = Date.now();
  const cfg = { ...defaultConfig(), maxConcurrent: 5 };
  const wait = (ts: number, waitedMs: number) =>
    logEvent(root, { source: TUMWATER_SOURCE, type: "provider_wait", role: "feature", cap: "team", waitedMs, ts });
  wait(now - 90 * 60_000, 600_000);
  wait(now - 80 * 60_000, 600_000);
  logEvent(root, { source: TUMWATER_SOURCE, type: "max_concurrent_changed", from: 2, to: 5, ts: now - 30 * 60_000 });
  const quiet = checkProviderContention(root, cfg, now);
  assert.equal(quiet.level, "ok");
  assert.equal(quiet.detail, "no provider waits since maxConcurrent last changed 30m ago");

  // A wait recorded after the change is judged alone, against the new cap, and the row says so.
  wait(now - 10 * 60_000, 600_000);
  const after = checkProviderContention(root, cfg, now);
  assert.equal(after.level, "warn");
  assert.match(after.detail, /^1 wait for a provider slot since maxConcurrent last changed 30m ago, 10m total, longest 10m \(the run cap\)/);
  assert.match(after.detail, /raise maxConcurrent above 5$/);
});

test("checkCheckContention sums the last day of check_wait events and warns at ten minutes", () => {
  const root = readyRepo();
  const cool = () => ({ load1: 1, cpus: 8 });
  assert.equal(checkCheckContention(root, undefined, Date.now(), cool).detail, "no check waits");
  const wait = (waitedMs: number) =>
    logEvent(root, { source: "feature", type: "check_wait", role: "feature", scope: "gate", waitedMs });
  wait(240_000);
  wait(60_000);
  const quiet = checkCheckContention(root, undefined, Date.now(), cool);
  assert.equal(quiet.level, "ok");
  assert.match(quiet.detail, /2 waits for a check slot in the last 24h, 5m total, longest 4m$/);

  wait(600_000);
  const busy = checkCheckContention(root, undefined, Date.now(), cool);
  assert.equal(busy.level, "warn");
  assert.match(busy.detail, /15m total, longest 10m — raise maxConcurrentChecks above 2/);
  const capped = checkCheckContention(root, { ...defaultConfig(), maxConcurrentChecks: 5 }, Date.now(), cool);
  assert.match(capped.detail, /raise maxConcurrentChecks above 5/);

  const later = checkCheckContention(root, undefined, Date.now() + 48 * 3_600_000, cool);
  assert.equal(later.detail, "no check waits");
});

test("checkCheckContention suppresses the raise-cap advice on a saturated host instead", () => {
  const root = readyRepo();
  const hot = () => ({ load1: 16, cpus: 8 });
  const wait = (waitedMs: number) =>
    logEvent(root, { source: "feature", type: "check_wait", role: "feature", scope: "gate", waitedMs });
  wait(600_000);
  wait(240_000);
  const out = checkCheckContention(root, undefined, Date.now(), hot);
  assert.equal(out.level, "warn");
  // The waits still cross the threshold (warn stays), but the saturated host names the load
  // instead of telling an overloaded host to admit even more concurrent checks.
  assert.match(out.detail, /host load average 16 on 8 cores: saturated, so raising maxConcurrentChecks is not the lever$/);
  assert.doesNotMatch(out.detail, /raise maxConcurrentChecks above/);
});

test("checkCheckContention names what the waits sat behind, busiest first", () => {
  const root = readyRepo();
  const wait = (waitedMs: number, heldBy?: string[]) =>
    logEvent(root, { source: "feature", type: "check_wait", role: "feature", scope: "gate", waitedMs, ...(heldBy ? { heldBy } : {}) });
  wait(240_000, ["feature merge", "dedupe merge"]);
  wait(120_000, ["main baseline", "clean gate"]);
  wait(60_000);
  const quiet = checkCheckContention(root, undefined, Date.now(), () => ({ load1: 1, cpus: 8 }));
  assert.equal(quiet.level, "ok");
  assert.equal(
    quiet.detail,
    "3 waits for a check slot in the last 24h, 7m total, longest 4m (behind merge checks 4m, gate checks 2m, the main baseline 2m)",
  );
  wait(600_000, ["a check"]);
  const busy = checkCheckContention(root, undefined, Date.now(), () => ({ load1: 1, cpus: 8 }));
  assert.equal(busy.level, "warn");
  assert.match(busy.detail, /\(behind other checks 10m, .*\) — raise maxConcurrentChecks above 2$/);
});

test("checkProviderContention surfaces a live semaphore wait that has no finished event yet", () => {
  // The doctor's event fold sums only provider_wait events, which are logged when a wait ENDS.
  // A tier-1 waiter still parked under the starve bound (BUGS.md 2026-11-08) should be visible
  // in the row before it ends via the orchestrator's published `permits.waiting`.
  const root = readyRepo();
  // No finished wait at all — everything comes from the live waiters.
  assert.equal(checkProviderContention(root, defaultConfig()).detail, "no provider waits");

  writeOrchestratorInfo(root, {
    pid: process.pid,
    startedAt: 1,
    roles: ["feature"],
    permits: { inUse: 6, limit: 6, reserve: 0, waiting: [{ tier: 1, waitingMs: 3 * 3_600_000 }] },
  });
  const live = checkProviderContention(root, defaultConfig());
  assert.equal(live.level, "warn"); // a single 3h live wait crosses the ten-minute threshold
  assert.match(live.detail, /1 slot wait in progress now \(tier 1\) — oldest so far 180m/);
  assert.doesNotMatch(live.detail, /no provider waits/);

  // A crashed orchestrator's last file still lists its parked waiters, but no wait is in
  // progress: the live half must not report one forever.
  writeOrchestratorInfo(root, {
    pid: 2 ** 22 + 7,
    startedAt: 1,
    roles: ["feature"],
    permits: { inUse: 6, limit: 6, reserve: 0, waiting: [{ tier: 1, waitingMs: 3 * 3_600_000 }] },
  });
  assert.equal(checkProviderContention(root, defaultConfig()).detail, "no provider waits");
});

test("checkProviderContention ranks keyed providers busiest first", () => {
  const root = readyRepo();
  const wait = (role: string, key: string | undefined, waitedMs: number) =>
    logEvent(root, { source: TUMWATER_SOURCE, type: "provider_wait", role, key, waitedMs });
  // omlx is busier but entered second; rank must still put it first.
  wait("clean", "acme", 400_000);
  wait("feature", "omlx", 800_000);
  const cfg = defaultConfig();
  const out = checkProviderContention(root, cfg);
  assert.equal(out.level, "warn");
  assert.match(out.detail, /\(the omlx slot 13m, also the acme slot 7m\)/);
  // Keyed-only waits (no team-cap wait) have no knob to name in the advice.
  assert.doesNotMatch(out.detail, /raise/);
});

test("checkProviderContention keeps single-bucket wording and names maxConcurrent only for a team-cap wait", () => {
  const root = readyRepo();
  const wait = (role: string, key: string | undefined, cap: string | undefined, waitedMs: number) =>
    logEvent(root, { source: TUMWATER_SOURCE, type: "provider_wait", role, key, cap, waitedMs });
  wait("feature", "omlx", undefined, 700_000); // keyed wait, no team-cap bucket
  const keyedOnly = checkProviderContention(root, defaultConfig());
  assert.equal(keyedOnly.level, "warn");
  assert.match(keyedOnly.detail, /\(the omlx slot\)/);
  assert.doesNotMatch(keyedOnly.detail, /also/);
  assert.doesNotMatch(keyedOnly.detail, /raise/);

  // A team-cap wait files under "the run cap" and names maxConcurrent in the advice.
  const root2 = readyRepo();
  const wait2 = (role: string, key: string | undefined, waitedMs: number) =>
    logEvent(root2, { source: TUMWATER_SOURCE, type: "provider_wait", role, key, cap: "team", waitedMs });
  wait2("feature", "omlx", 700_000);
  const team = checkProviderContention(root2, defaultConfig());
  assert.equal(team.level, "warn");
  assert.match(team.detail, /\(the run cap\)/);
  assert.match(team.detail, /raise maxConcurrent above 6/);

  // With no config there is no knob name to advise.
  const root3 = readyRepo();
  const wait3 = (role: string, key: string | undefined, waitedMs: number) =>
    logEvent(root3, { source: TUMWATER_SOURCE, type: "provider_wait", role, key, waitedMs });
  wait3("feature", "omlx", 700_000);
  const noCap = checkProviderContention(root3, undefined);
  assert.equal(noCap.level, "warn");
  assert.doesNotMatch(noCap.detail, /raise/);
});

test("checkFlakyChecks stays quiet for no flake and for a single one-off flake", () => {
  const quiet = readyRepo();
  assert.deepEqual(checkFlakyChecks(quiet), { level: "ok", detail: "no check flapped more than once in the last 24h" });

  const one = readyRepo();
  logEvent(one, { source: "review", type: "warning", message: `${FLAKY_WARNING_PREFIX}test failed on flaky network` });
  assert.deepEqual(checkFlakyChecks(one), { level: "ok", detail: "no check flapped more than once in the last 24h" });
});

test("checkFlakyChecks warns naming a check that flapped twice and aggregates across a duration difference", () => {
  const root = readyRepo();
  const flake = (headline: string) =>
    logEvent(root, { source: "review", type: "warning", message: `${FLAKY_WARNING_PREFIX}${headline}` });
  // Same normalized check, different durations: two firings must read as one check's count of 2.
  flake("test failed after 3s");
  flake("test failed after 9s");
  const out = checkFlakyChecks(root);
  assert.equal(out.level, "warn");
  assert.match(out.detail, /flapped more than once in the last 24h: "test failed after <dur>" ×2/);
});

test("checkFlakyChecks warns naming both when two distinct checks flapped, most frequent first", () => {
  const root = readyRepo();
  const flake = (headline: string) =>
    logEvent(root, { source: "review", type: "warning", message: `${FLAKY_WARNING_PREFIX}${headline}` });
  flake("network test failed");
  flake("network test failed");
  flake("database test failed");
  flake("database test failed");
  flake("database test failed");
  const out = checkFlakyChecks(root);
  assert.equal(out.level, "warn");
  assert.match(out.detail, /checks flapped more than once in the last 24h: "database test failed" ×3 \(and 1 more: "network test failed" ×2\)/);
});

test("checkFlakyChecks ignores flake warnings older than the window", () => {
  const root = readyRepo();
  // An old event outside the 24h window, stamped directly with writeEvents so its ts is ancient.
  writeEvents(root, [
    { ts: Date.now() - 48 * 3_600_000, loop: "review", type: "warning", message: `${FLAKY_WARNING_PREFIX}old test failed` }, // retired-name-ok: legacy event field in a fixture
  ]);
  assert.deepEqual(checkFlakyChecks(root), { level: "ok", detail: "no check flapped more than once in the last 24h" });
});

test("checkFlakyChecks warns on an old quarantined test and keeps its flake results", () => {
  const root = readyRepo();
  const now = Date.now();
  fs.mkdirSync(path.dirname(quarantinePath(root)), { recursive: true });
  fs.writeFileSync(
    quarantinePath(root),
    JSON.stringify({ tests: [{ test: "test/old.test.ts", firstSeen: now - 4 * 24 * 3_600_000, lastSeen: now, count: 1, bug: "A hidden flake" }] }),
  );
  const flake = (headline: string) =>
    logEvent(root, { source: "review", type: "warning", message: `${FLAKY_WARNING_PREFIX}${headline}` });
  flake("network test failed");
  flake("network test failed");
  const out = checkFlakyChecks(root, now);
  assert.equal(out.level, "warn");
  assert.match(out.detail, /flapped more than once in the last 24h/);
  assert.match(out.detail, /A hidden flake/);
  assert.match(out.detail, /4d ago/);
  assert.match(out.detail, /tumwater quarantine/);
});

test("checkPostMergeChurn warns on a day's post-merge rejection burst and stays quiet below the bar", () => {
  const root = readyRepo();
  const now = Date.now();
  writeEvents(root, [
    { ts: now - 60_000, source: "bugfix", type: "review_rejected", afterMerge: true },
    { ts: now - 60_000, source: "clean", type: "review_rejected", afterMerge: true },
    { ts: now - 60_000, source: "coverage", type: "review_rejected" }, // pre-merge: absent afterMerge
    { ts: now - 25 * 3_600_000, source: "bugfix", type: "review_rejected", afterMerge: true }, // outside the day window
  ]);
  const out = checkPostMergeChurn(root);
  assert.equal(out.level, "warn");
  assert.match(out.detail, /2 post-merge review rejections in the last day/);
  assert.match(out.detail, /bugfix/);
  assert.match(out.detail, /clean/);
  assert.doesNotMatch(out.detail, /coverage/);
  assert.doesNotMatch(out.detail, /review\.afterMerge/, "the churn remedy no longer names the retired key");

  // One post-merge rejection stays under POST_MERGE_REJECT_WARN.
  const single = readyRepo();
  writeEvents(single, [{ ts: Date.now() - 60_000, source: "bugfix", type: "review_rejected", afterMerge: true }]);
  assert.deepEqual(checkPostMergeChurn(single), { level: "ok", detail: "no post-merge rejection burst in the last day" });

  // BUGS.md 2026-11-22: two withheld reviewer fixes are two lint slips in REVIEWER-authored
  // bytes, not an author whose landed changes keep coming back — the row stays quiet.
  const withheld = readyRepo();
  writeEvents(withheld, [
    { ts: Date.now() - 60_000, source: "bugfix", type: "review_rejected", afterMerge: true, withheldFix: "f".repeat(40), reasons: ["check failed: ✖ comment width"], finding: ["breaks the contract"] },
    { ts: Date.now() - 60_000, source: "feature", type: "review_rejected", afterMerge: true, withheldFix: "e".repeat(40), reasons: ["check failed: ✖ comment width"] },
  ]);
  assert.deepEqual(checkPostMergeChurn(withheld), { level: "ok", detail: "no post-merge rejection burst in the last day" });
});

test("checkDroppedPostMergeReviews warns on a day's dropped post-merge reviews and names the commit", () => {
  const root = readyRepo();
  const now = Date.now();
  writeEvents(root, [
    { ts: now - 120_000, source: "review", type: "warning", message: "dropping the post-merge review of ab12cd3e after 3 failed runs; it stays on main unreviewed" },
    { ts: now - 60_000, source: "review", type: "warning", message: "could not file the dropped post-merge review of ab12cd3e in BUGS.md (dirty working tree)" },
    { ts: now - 30_000, source: "main", type: "main_check", message: "main's tip ab12cd3e passes" },
    { ts: now - 10_000, source: "review", type: "warning", message: "dropping the post-merge review of ef5678ab after 3 failed fix merges; the fix stays unreviewed" },
    { ts: now - 25 * 3_600_000, source: "review", type: "warning", message: "dropping the post-merge review of 99999999 after 3 failed runs; it stays on main unreviewed" },
  ]);
  const out = checkDroppedPostMergeReviews(root);
  assert.equal(out.level, "warn");
  assert.match(out.detail, /post-merge reviews were dropped/);
  assert.match(out.detail, /ef5678ab/, "the fix-merge drop's different wording is still caught");
  assert.match(out.detail, /stays unreviewed/);
  assert.doesNotMatch(out.detail, /99999999/, "the 25h-old drop is outside the day window");

  // A clean day reads ok.
  const clean = readyRepo();
  assert.deepEqual(checkDroppedPostMergeReviews(clean), { level: "ok", detail: "no post-merge review was dropped in the last day" });
});

test("checkMainDiffRules warns on a day's diff-rule warnings and names the tip and rule", () => {
  const root = readyRepo();
  const now = Date.now();
  writeEvents(root, [
    { ts: now - 120_000, source: "main", type: "warning", message: "main's tip ab12cd3e fails the diff rules: conflict markers in src/a.ts" },
    { ts: now - 60_000, source: "main", type: "main_check", message: "main's tip ab12cd3e fails the diff rules: conflict markers in src/a.ts" },
    { ts: now - 30_000, source: "main", type: "warning", message: "main watch could not check main" },
    { ts: now - 25 * 3_600_000, source: "main", type: "warning", message: "main's tip 99999999 fails the diff rules: conflict markers in src/b.ts" },
  ]);
  const out = checkMainDiffRules(root);
  assert.equal(out.level, "warn");
  assert.match(out.detail, /diff-rule failure on main/);
  assert.match(out.detail, /ab12cd3e/);
  assert.match(out.detail, /conflict markers in src\/a\.ts/);
  assert.doesNotMatch(out.detail, /99999999/, "the 25h-old match is outside the day window");
  assert.match(out.detail, /tumwater revert/);

  // A clean day reads ok.
  const clean = readyRepo();
  assert.deepEqual(checkMainDiffRules(clean), { level: "ok", detail: "no diff-rule failure on main in the last day" });
});

test("checkCiParity reads current, stale and failed parities", () => {
  // A passing record matching the current tip and lock reads `current`.
  const current = readyRepo();
  const lock = JSON.stringify({ lockfileVersion: 3, packages: {} });
  fs.writeFileSync(path.join(current, "package-lock.json"), lock);
  recordParity(current, headSha(current), "passed");
  const ok = checkCiParity(current);
  assert.equal(ok.level, "ok");
  assert.match(ok.detail, /^current — CI covered main at /);

  // Moving main's head makes the same record read stale and name both tips.
  fs.writeFileSync(path.join(current, "new.txt"), "x\n");
  sh(current, "git", "add", "-A");
  sh(current, "git", "commit", "-m", "move main");
  const stale = checkCiParity(current);
  assert.equal(stale.level, "ok");
  assert.match(stale.detail, /^stale — the last run covered /);
  assert.match(stale.detail, /main is now /);

  // Changing the lock alone also makes the same record read stale.
  const lockRepo = readyRepo();
  fs.writeFileSync(path.join(lockRepo, "package-lock.json"), lock);
  recordParity(lockRepo, headSha(lockRepo), "passed");
  fs.writeFileSync(path.join(lockRepo, "package-lock.json"), lock + "\n// changed");
  const staleLock = checkCiParity(lockRepo);
  assert.equal(staleLock.level, "ok");
  assert.match(staleLock.detail, /^stale — the last run covered /);

  // A failed record is a warn naming the covered tip and lock and the verdict.
  const failed = readyRepo();
  fs.writeFileSync(path.join(failed, "package-lock.json"), lock);
  recordParity(failed, headSha(failed), "failed");
  const warn = checkCiParity(failed);
  assert.equal(warn.level, "warn");
  assert.match(warn.detail, /failed/);
  assert.match(warn.detail, /@ lock /);

  // A repo with no ledger gives the "no CI parity recorded yet" ok row.
  assert.deepEqual(checkCiParity(readyRepo()), {
    level: "ok",
    detail: "no CI parity recorded yet — the ci role has not completed a workflow run",
  });
});

test("checkCiParity warns once a passing record is stale past the stall window", () => {
  const now = Date.now();
  const lock = JSON.stringify({ lockfileVersion: 3, packages: {} });
  // A stale record still inside the stall window keeps the friendly ok stale row.
  const fresh = readyRepo();
  fs.writeFileSync(path.join(fresh, "package-lock.json"), lock);
  recordParity(fresh, headSha(fresh), "passed", now - CI_PARITY_STALE_MS);
  sh(fresh, "git", "add", "-A");
  sh(fresh, "git", "commit", "-m", "move main");
  const freshStale = checkCiParity(fresh, undefined, now);
  assert.equal(freshStale.level, "ok");
  assert.match(freshStale.detail, /^stale — the last run covered /);

  // The same record past the window is a warn naming both tips and the stall.
  const stalled = readyRepo();
  fs.writeFileSync(path.join(stalled, "package-lock.json"), lock);
  recordParity(stalled, headSha(stalled), "passed", now - CI_PARITY_STALE_MS - 60_000);
  sh(stalled, "git", "add", "-A");
  sh(stalled, "git", "commit", "-m", "move main");
  const warn = checkCiParity(stalled, undefined, now);
  assert.equal(warn.level, "warn");
  assert.match(warn.detail, /stalled/);
  assert.match(warn.detail, /main is now /);
  assert.match(warn.detail, /disabled, paused, or unable to record/);
});

test("checkQaCoverage reads ok for a missing or fresh ledger and warns once stale past the window", () => {
  const now = Date.now();
  // A repo with no ledger gives the friendly "no qa flow coverage recorded yet" ok row.
  assert.deepEqual(checkQaCoverage(readyRepo(), now), {
    level: "ok",
    detail: "no qa flow coverage recorded yet — the qa role has not completed a flow",
  });
  // A fresh ledger names its newest flow and age, ok.
  const fresh = readyRepo();
  recordFlow(fresh, "status", "passed", undefined, now - 3600_000);
  const freshOut = checkQaCoverage(fresh, now);
  assert.equal(freshOut.level, "ok");
  assert.match(freshOut.detail, /status/);
  // A newest exercise exactly at the window boundary is still ok.
  const boundary = readyRepo();
  recordFlow(boundary, "logs", "passed", undefined, now - QA_COVERAGE_STALE_MS);
  assert.equal(checkQaCoverage(boundary, now).level, "ok");
  // A ledger past the window warns naming the newest flow, its age and the stall.
  const stalled = readyRepo();
  recordFlow(stalled, "status", "passed", undefined, now - QA_COVERAGE_STALE_MS - 60_000);
  const warn = checkQaCoverage(stalled, now);
  assert.equal(warn.level, "warn");
  assert.match(warn.detail, /status/);
  assert.match(warn.detail, /disabled, paused, or unable to record/);
});

/** A readyRepo fixture with a hosted-CI target: a workflow file and a GitHub origin, so
 * remoteCiTarget resolves (the same shape remote-ci.test.ts's fixture builds). */
function githubRepoFixture(): string {
  const repo = readyRepo();
  const workflows = path.join(repo, ".github", "workflows");
  fs.mkdirSync(workflows, { recursive: true });
  fs.writeFileSync(path.join(workflows, "ci.yml"), "name: ci\n");
  sh(repo, "git", "remote", "add", "origin", "https://github.com/znation/tumwater.git");
  return repo;
}

test("checkRemoteCi omits the row without a hosted-CI target", async () => {
  // No workflow file, no GitHub remote, or an opted-out config: the row is omitted (null),
  // the way checkFeedbackFiling omits its row.
  const now = Date.now();
  assert.equal(await checkRemoteCi(readyRepo(), loadConfig(readyRepo()), now), null);
  // A workflow file but no remote at all: detection still reads no GitHub target.
  const noRemote = makeRepo();
  const workflows = path.join(noRemote, ".github", "workflows");
  fs.mkdirSync(workflows, { recursive: true });
  fs.writeFileSync(path.join(workflows, "ci.yml"), "name: ci\n");
  assert.equal(await checkRemoteCi(noRemote, loadConfig(noRemote), now), null, "a workflow file but no GitHub remote omits the row");
  const repo = githubRepoFixture();
  const config = loadConfig(repo);
  config.roles = { ...(config.roles ?? {}), ci: { enabled: true, remote: false } };
  assert.equal(await checkRemoteCi(repo, config, now), null, "roles.ci.remote false omits the row");
  config.roles = { ...(config.roles ?? {}), ci: { enabled: false, remote: true } };
  assert.equal(await checkRemoteCi(repo, config, now), null, "a disabled ci role omits the row");
  assert.equal(await checkRemoteCi(repo, undefined, now), null, "an unreadable config omits the row");
});

test("checkRemoteCi reads every remote-CI ledger state and warns stalled over the window", async () => {
  const now = Date.now();
  const repo = githubRepoFixture();
  const config = loadConfig(repo);
  // The fixture resolves a target, so every record state below renders a row: this asserts
  // the row is present and returns the outcome, so the verdict assertions read off it.
  const row = async () => {
    const outcome = await checkRemoteCi(repo, config, now);
    assert.ok(outcome !== null, "a GitHub-remote fixture always renders a row");
    return outcome;
  };
  // No record yet: the friendly ok row naming the repo.
  assert.deepEqual(await checkRemoteCi(repo, config, now), {
    level: "ok",
    detail: "no remote CI result recorded yet — the ci role reads GitHub Actions on znation/tumwater on its next run",
  });
  // A fresh record reads its verdict: passed and pending are ok, failed is a warn.
  recordRemoteCi(repo, "znation/tumwater", "passed", now - 3_600_000, "3e450b0c4d");
  const passed = await row();
  assert.equal(passed.level, "ok");
  assert.equal(
    passed.detail,
    "GitHub CI passed at 3e450b0c on znation/tumwater (checked 1h ago)",
  );
  recordRemoteCi(repo, "znation/tumwater", "pending", now - 3_600_000, "3e450b0c4d");
  const pending = await row();
  assert.equal(pending.level, "ok");
  assert.equal(pending.detail, "GitHub CI was still running on 3e450b0c (checked 1h ago)");
  recordRemoteCi(repo, "znation/tumwater", "failed", now - 3_600_000, "3e450b0c4d");
  const failed = await row();
  assert.equal(failed.level, "warn");
  assert.equal(
    failed.detail,
    "GitHub CI failed at 3e450b0c on znation/tumwater (checked 1h ago) — the ci role fixes or files it; it stays failed until a newer push passes",
  );
  // An unavailable record is ok information: the operator never opted in, so a missing gh is
  // not a fault (plans/remote-ci.md decision 3).
  recordRemoteCi(repo, "znation/tumwater", "unavailable", now - 3_600_000, undefined, "gh is not logged in");
  const unavailable = await row();
  assert.equal(unavailable.level, "ok");
  assert.equal(
    unavailable.detail,
    "the ci role could not read GitHub Actions: gh is not logged in — run gh auth login, or set roles.ci.remote to false",
  );
  // A record checked over the window is a stall for EVERY result: checked before the failed
  // branch, so a stale failed record reads as stalled, not as a failure.
  recordRemoteCi(repo, "znation/tumwater", "failed", now - CI_PARITY_STALE_MS - 4 * 3_600_000, "3e450b0c4d");
  const stalled = await row();
  assert.equal(stalled.level, "warn");
  assert.equal(
    stalled.detail,
    "no remote CI check recorded in over 3 days — the ci role is disabled, paused, or not reporting its REMOTE line",
  );
  // Exactly at the window the record is not yet stalled: the verdict wording stands.
  recordRemoteCi(repo, "znation/tumwater", "failed", now - CI_PARITY_STALE_MS, "3e450b0c4d");
  const boundary = await row();
  assert.equal(boundary.level, "warn");
  assert.match(boundary.detail, /^GitHub CI failed at 3e450b0c/);
});

test("checkLeftoverRoleBranches names disabled roles' branches and unknown ones, skipping enabled roles and the director", async () => {
  const root = readyRepo();
  const ok = { level: "ok", detail: "no branches left by disabled roles" };
  assert.deepEqual(await checkLeftoverRoleBranches(root, loadConfig(root)), ok);
  sh(root, "git", "branch", "tumwater/feature");
  sh(root, "git", "branch", "tumwater/director");
  assert.deepEqual(await checkLeftoverRoleBranches(root, loadConfig(root)), ok);
  sh(root, "git", "branch", "tumwater/selfcheck");
  const warn = await checkLeftoverRoleBranches(root, loadConfig(root));
  assert.equal(warn.level, "warn");
  assert.match(warn.detail, /selfcheck is disabled but still has a branch — `tumwater retire --role <id>`/);
  assert.doesNotMatch(warn.detail, /feature|director/);
  sh(root, "git", "branch", "tumwater/ghost");
  const ghost = await checkLeftoverRoleBranches(root, loadConfig(root));
  assert.match(ghost.detail, /(selfcheck, ghost|ghost, selfcheck) are disabled but still have a branch/);
  sh(root, "git", "branch", "tumwater/old.role");
  assert.match((await checkLeftoverRoleBranches(root, loadConfig(root))).detail, /; tumwater\/old\.role names no role retire accepts/);
  sh(root, "git", "branch", "tumwater/feature-2");
  writeConfig(root, { roles: { feature: { instances: 2 } } });
  assert.doesNotMatch((await checkLeftoverRoleBranches(root, loadConfig(root))).detail, /feature-2/);
  // Pinned to instances: 1 — at the shipped default the config DOES run feature-2, so it is no
  // leftover; only a count that leaves the id unrunned makes it one.
  writeConfig(root, { roles: { feature: { instances: 1 } } });
  assert.match((await checkLeftoverRoleBranches(root, loadConfig(root))).detail, /feature-2/);
  assert.deepEqual(await checkLeftoverRoleBranches(root, null), { level: "ok", detail: "no readable tumwater.json — nothing to verify" });
});

test("retireLeftovers retires each retirable role and reports a rail refusal", async () => {
  const root = readyRepo();
  // `feature`: a disabled role whose branch sits at main — retires, `removed` naming its branch.
  // `clean`: a disabled role with unmerged work on its branch — the rail refuses to delete it.
  writeConfig(root, {
    diskHoldGB: 0,
    diskReclaimGB: 0,
    roles: { feature: { enabled: false }, clean: { enabled: false } },
  });
  sh(root, "git", "branch", "tumwater/feature");
  sh(root, "git", "checkout", "-b", "tumwater/clean");
  fs.writeFileSync(path.join(root, "clean.txt"), "x\n");
  sh(root, "git", "add", "clean.txt");
  sh(root, "git", "commit", "-m", "clean leftover");
  sh(root, "git", "checkout", "-");
  const config = loadConfig(root);
  assert.deepEqual(
    (await retirableLeftoverRoles(root, config)).retirable.sort(),
    ["clean", "feature"],
  );
  const report = await retireLeftovers(root, config);
  // feature retires (its branch is gone); clean is refused and left exactly as it was.
  const retiredFeature = report.retired.find((r) => r.role === "feature");
  assert.ok(retiredFeature, "feature is retired");
  assert.deepEqual(retiredFeature.removed, ["branch"]);
  assert.equal(sh(root, "git", "branch").includes("tumwater/feature"), false, "feature's branch is gone");
  const failedClean = report.failed.find((f) => f.role === "clean");
  assert.ok(failedClean, "clean is reported failed");
  assert.match(failedClean.reason, /unmerged commit/);
  assert.ok(sh(root, "git", "branch").includes("tumwater/clean"), "clean's unmerged branch survives");
  const lines = leftoverRetireLines(report);
  assert.ok(lines.some((l) => l.startsWith("retired feature: the branch")), lines.join("; "));
  assert.ok(lines.some((l) => l.startsWith("failed to retire clean:")), lines.join("; "));
  // A clean repo is unchanged end to end: nothing retirable, nothing reported, no lines.
  const root2 = readyRepo();
  const config2 = loadConfig(root2);
  assert.deepEqual(await retirableLeftoverRoles(root2, config2), { retirable: [], unknown: [] });
  assert.deepEqual(await retireLeftovers(root2, config2), { retired: [], failed: [] });
  assert.deepEqual(leftoverRetireLines({ retired: [], failed: [] }), []);
});

test("checkTumwaterPins fails naming a pin whose commit is gone and reads ok for live pins", async () => {
  const root = readyRepo();
  assert.deepEqual(await checkTumwaterPins(root), { level: "ok", detail: "no tumwater pins" });
  sh(root, "git", "update-ref", "refs/tumwater/rejected/bugfix", "HEAD");
  assert.deepEqual(await checkTumwaterPins(root), { level: "ok", detail: "1 tumwater pin, each naming a commit that exists" });
  const refFile = path.join(root, ".git", "refs", "tumwater", "merge", "feature-5");
  writeFileDeep(refFile, `${"1".repeat(40)}\n`);
  const out = await checkTumwaterPins(root);
  assert.equal(out.level, "fail");
  assert.match(out.detail, /refs\/tumwater\/merge\/feature-5 names \w+, which is gone — git gc and a detached checkout abort on it; `git update-ref -d <ref>` drops each/);
  assert.doesNotMatch(out.detail, /refs\/tumwater\/rejected\/bugfix/);
  assert.equal(fs.existsSync(refFile), true);
});

test("dropBrokenPins drops only pins whose commit is gone", async () => {
  const root = readyRepo();
  // A healthy pin (its commit exists) and a broken pin (a ref naming a nonexistent sha).
  sh(root, "git", "update-ref", "refs/tumwater/merge/feature", "HEAD");
  const brokenRef = path.join(root, ".git", "refs", "tumwater", "rejected", "clean");
  writeFileDeep(brokenRef, `${"2".repeat(40)}\n`);
  const drop = await dropBrokenPins(root);
  // Only the rejected pin is dropped, with the same { ref, sha } the walk found; the live
  // merge pin is absent from dropped and still exists.
  assert.deepEqual(drop.dropped, [{ ref: "refs/tumwater/rejected/clean", sha: "2".repeat(40) }]);
  assert.deepEqual(drop.failed, []);
  assert.equal(fs.existsSync(brokenRef), false);
  assert.deepEqual(await checkTumwaterPins(root), { level: "ok", detail: "1 tumwater pin, each naming a commit that exists" });
  // When only a broken pin exists, the drop clears it and the row reads no tumwater pins.
  const rootOnly = readyRepo();
  const onlyRef = path.join(rootOnly, ".git", "refs", "tumwater", "rejected", "clean");
  writeFileDeep(onlyRef, `${"2".repeat(40)}\n`);
  await dropBrokenPins(rootOnly);
  assert.equal(fs.existsSync(onlyRef), false);
  assert.deepEqual(await checkTumwaterPins(rootOnly), { level: "ok", detail: "no tumwater pins" });
});

test("brokenPinDropLines pluralizes dropped and failed counts and stays empty when both are", () => {
  const sha = "2".repeat(40);
  assert.deepEqual(brokenPinDropLines({ dropped: [], failed: [] }), []);
  assert.deepEqual(
    brokenPinDropLines({ dropped: [{ ref: "refs/tumwater/a", sha }], failed: [] }),
    [`1 dropped broken pin: refs/tumwater/a names ${sha.slice(0, 8)}`],
  );
  assert.deepEqual(
    brokenPinDropLines({ dropped: [], failed: [{ ref: "refs/tumwater/b", reason: "still gone" }] }),
    ["1 pin could not be dropped: refs/tumwater/b — still gone"],
  );
  assert.deepEqual(
    brokenPinDropLines({
      dropped: [{ ref: "refs/tumwater/a", sha }],
      failed: [
        { ref: "refs/tumwater/b", reason: "r1" },
        { ref: "refs/tumwater/c", reason: "r2" },
      ],
    }),
    [
      `1 dropped broken pin: refs/tumwater/a names ${sha.slice(0, 8)}`,
      "2 pins could not be dropped: refs/tumwater/b — r1, refs/tumwater/c — r2",
    ],
  );
});

const buildEvent = (fields: Record<string, unknown>): HarnessEvent =>
  ({ ts: Date.now(), source: "merge", type: "build_check", status: "passed", scope: "merge", durationMs: 1000, ...fields }) as HarnessEvent;

test("durationPhrase reports the lower median and slowest of passing full-suite runs", () => {
  assert.equal(
    durationPhrase([
      buildEvent({ scope: "merge", durationMs: 60_000 }),
      buildEvent({ scope: "batch", durationMs: 125_000 }),
      buildEvent({ scope: "baseline", durationMs: 90_000 }),
    ]),
    "passing merge checks in the last 24h took 90s median, 2m slowest (3 runs)",
  );
  assert.match(
    durationPhrase([buildEvent({ durationMs: 40_000 }), buildEvent({ durationMs: 100_000 })])!,
    /took 40s median, 100s slowest \(2 runs\)/,
  );
});

test("durationPhrase skips gate, failed, untimed, and non-check events", () => {
  assert.equal(
    durationPhrase([
      buildEvent({ scope: "gate" }),
      buildEvent({ status: "failed" }),
      buildEvent({ durationMs: undefined }),
      buildEvent({ type: "warning" }),
    ]),
    undefined,
  );
});

test("checkBuildCheck appends the passing merge check timing from the last 24h", () => {
  const root = makeRepo();
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ scripts: { test: "node --test" } }));
  fs.mkdirSync(path.join(root, "node_modules"));
  for (const durationMs of [30_000, 50_000])
    logEvent(root, { source: "merge", type: "build_check", scope: "merge", status: "passed", script: "test", durationMs });
  const out = checkBuildCheck(root);
  assert.equal(out.level, "ok");
  assert.match(out.detail, /^npm test · full check in the merge lock · passing merge checks in the last 24h took .*\(2 runs\)$/);
});

// --- OpenCode version readiness (part 7/7) --------------------------------------------------
// The team targets OpenCode V2 at 2.0.32 (the H1-verified version). checkOpencodeVersion fails
// an older CLI — a 1.x binary included — naming the install command, and stands down without an
// opencode seam.
test("checkOpencodeVersion fails a 1.x or too-old opencode and passes at the floor", async () => {
  const root = readyRepo();
  writeConfig(root, { backend: "opencode", model: "deepseek-v4.1-flash-free" });
  const bin = tmpdir("doctor-opencode-version-");

  writeScript(path.join(bin, "opencode"), 'echo "opencode v1.19.3"');
  const v1 = await checkOpencodeVersion(root, bin);
  assert.equal(v1.level, "fail");
  assert.match(v1.detail, /opencode 1\.19\.3 is older than 2\.0\.32 — run `brew install opencode`/);

  writeScript(path.join(bin, "opencode"), 'echo "opencode v2.0.31"');
  const old = await checkOpencodeVersion(root, bin);
  assert.equal(old.level, "fail");
  assert.match(old.detail, /is older than 2\.0\.32/);

  writeScript(path.join(bin, "opencode"), 'echo "opencode v2.0.32"');
  const ok = await checkOpencodeVersion(root, bin);
  assert.equal(ok.level, "ok");
  assert.match(ok.detail, /opencode 2\.0\.32 \(>= 2\.0\.32\)/);

  writeScript(path.join(bin, "opencode"), "exit 3");
  const unreadable = await checkOpencodeVersion(root, bin);
  assert.equal(unreadable.level, "warn");
  assert.match(unreadable.detail, /could not check/);
});

test("checkOpencodeVersion stands down without an opencode seam", async () => {
  const root = readyRepo();
  writeConfig(root, { model: "local/free-model" });
  assert.deepEqual(await checkOpencodeVersion(root, fakeBins("pi")), {
    level: "ok",
    detail: "no model jobs run on opencode",
  });
});

test("checkInit in a team workspace names the owning team root", () => {
  const { root, slot } = teamWorkspace();
  assert.deepEqual(checkInit(slot), { level: "fail", detail: teamWorkspaceMessage(root) });
});

// The doctor's codex rows (src/doctor/doctor-codex-checks.ts, part 9a/9,
// plans/codex-backend.md §4, §7, "Hand steps"). Each returns null (omitting its row) without
// a codex seam, and every row runs against a fake binary or a shaped temp CODEX_HOME, never a
// real codex.
test("codex rows omit their row without a codex seam", async () => {
  const root = readyRepo();
  writeConfig(root, { model: "local/free-model" });
  for (const fn of [
    checkCodexVersion,
    checkCodexAuth,
    checkCodexHome,
    checkCodexModels,
    checkCodexAccount,
    checkCodexLeaks,
    checkCodexSessions,
    checkCodexWriteGuard,
  ]) {
    assert.equal(await fn(root), null);
  }
});

// A codex-routed config with a temp CODEX_HOME and a fake `codex` that answers the probes.
function codexRowFixture(overrides: Record<string, unknown> = {}): { root: string; home: string } {
  const root = readyRepo();
  const home = tmpdir("doctor-codex-");
  fs.mkdirSync(home, { recursive: true });
  writeConfig(root, { backend: "codex", model: "gpt-6-luna", backends: { codex: { configDir: home } }, ...overrides });
  return { root, home };
}

test("checkCodexVersion fails below the floor and passes at it", async () => {
  const { root } = codexRowFixture();
  const bin = tmpdir("doctor-codex-version-");
  writeScript(path.join(bin, "codex"), 'echo "0.169.1"');
  const old = (await checkCodexVersion(root, bin))!;
  assert.equal(old.level, "fail");
  assert.match(old.detail, /codex 0\.169\.1 is older than 0\.170\.0 — upgrade the codex CLI/);
  writeScript(path.join(bin, "codex"), 'echo "0.170.0"');
  const ok = (await checkCodexVersion(root, bin))!;
  assert.equal(ok.level, "ok");
  assert.match(ok.detail, /codex 0\.170\.0 \(>= 0\.170\.0\)/);
  writeScript(path.join(bin, "codex"), "exit 3");
  const unreadable = (await checkCodexVersion(root, bin))!;
  assert.equal(unreadable.level, "warn");
  assert.match(unreadable.detail, /could not check/);
});

test("checkCodexAuth: ChatGPT passes, an API key and a logged-out home fail", async () => {
  const { root, home } = codexRowFixture();
  const bin = tmpdir("doctor-codex-login-");
  writeScript(path.join(bin, "codex"), 'printf "Logged in using ChatGPT\\n"');
  const sub = (await checkCodexAuth(root, bin))!;
  assert.equal(sub.level, "ok");
  assert.match(sub.detail, /logged in using ChatGPT — billing: subscription/);
  writeScript(path.join(bin, "codex"), 'printf "Logged in using an API key\\n"');
  const api = (await checkCodexAuth(root, bin))!;
  assert.equal(api.level, "fail");
  assert.match(api.detail, /Codex is logged in with an API key/);
  assert.ok(api.detail.includes(`CODEX_HOME=${home} codex login --device-auth`));
  writeScript(path.join(bin, "codex"), 'printf "Not logged in\\n"');
  const loggedOut = (await checkCodexAuth(root, bin))!;
  assert.equal(loggedOut.level, "fail");
  assert.ok(loggedOut.detail.includes("codex is not logged in"));
  assert.ok(loggedOut.detail.includes(`CODEX_HOME=${home} codex login --device-auth`));
  // An unreadable reply (neither a ChatGPT login, an API key, nor an explicit
  // not-logged-in) warns rather than failing as logged-out, so a reply this cannot
  // read is never guessed to be a logout.
  writeScript(path.join(bin, "codex"), 'printf "some other message\\n"');
  const unreadable = (await checkCodexAuth(root, bin))!;
  assert.equal(unreadable.level, "warn");
  assert.match(unreadable.detail, /reply was unreadable/);
});

test("checkCodexHome defaults unset configDir to the team home and names it when set", async () => {
  const root = readyRepo();
  writeConfig(root, { backend: "codex", model: "gpt-6-luna" });
  const unset = (await checkCodexHome(root))!;
  assert.equal(unset.level, "ok", "an unset configDir is isolated under the team home, not the operator's ~/.codex");
  assert.match(unset.detail, /unset/);
  assert.match(unset.detail, /codex-home/);
  const home = tmpdir("doctor-codex-home-");
  fs.mkdirSync(home, { recursive: true });
  writeConfig(root, { backend: "codex", model: "gpt-6-luna", backends: { codex: { configDir: home } } });
  const set = (await checkCodexHome(root))!;
  assert.equal(set.level, "ok");
  assert.equal(set.detail, `team codex home: ${home}`);
});

test("checkCodexHome warns when a configured configDir resolves to the operator's own ~/.codex", async () => {
  const root = readyRepo();
  const personal = path.join(os.homedir(), ".codex");
  writeConfig(root, { backend: "codex", model: "gpt-6-luna", backends: { codex: { configDir: personal } } });
  const shared = (await checkCodexHome(root))!;
  assert.equal(shared.level, "warn");
  assert.match(shared.detail, /user's own ~\/\.codex/);
  assert.match(shared.detail, /shared, not isolated/);
  // A trailing slash names the same directory, so it warns too.
  writeConfig(root, { backend: "codex", model: "gpt-6-luna", backends: { codex: { configDir: "~/.codex/" } } });
  assert.equal((await checkCodexHome(root))!.level, "warn");
});

test("checkCodexModels warns a missing catalog model and a dropped thinking level", async () => {
  const { root, home } = codexRowFixture();
  const missing = (await checkCodexModels(root))!;
  assert.equal(missing.level, "warn");
  assert.match(missing.detail, /gpt-6-luna is not in the codex catalog/);
  fs.writeFileSync(
    path.join(home, "models_cache.json"),
    JSON.stringify({
      models: [
        { slug: "gpt-6-luna", context_window: 272000, effective_context_window_percent: 95, supported_reasoning_levels: [{ effort: "low" }], input_modalities: ["text", "image"] },
      ],
    }),
  );
  const dropped = (await checkCodexModels(root))!; // no thinking configured -> no drop
  assert.equal(dropped.level, "ok");
  writeConfig(root, { backend: "codex", model: "gpt-6-luna", thinking: "high", backends: { codex: { configDir: home } } });
  const high = (await checkCodexModels(root))!;
  assert.equal(high.level, "warn");
  assert.match(high.detail, /gpt-6-luna has no high thinking level/);
  // `minimal` maps to the `low` effort the catalog lists, so the run path sends it and the row
  // must not warn — unlike the naive `levels.includes(thinking)` reading, which would warn
  // because "minimal" is not itself in the catalog.
  writeConfig(root, { backend: "codex", model: "gpt-6-luna", thinking: "minimal", backends: { codex: { configDir: home } } });
  const clamped = (await checkCodexModels(root))!;
  assert.equal(clamped.level, "ok");
  assert.doesNotMatch(clamped.detail, /no minimal thinking level/);
});

test("checkCodexAccount warns when the account has credits and reads ok otherwise", async () => {
  const { root, home } = codexRowFixture();
  const none = (await checkCodexAccount(root))!;
  assert.equal(none.level, "ok");
  assert.match(none.detail, /no credit reading yet/);
  fs.mkdirSync(path.join(home, "sessions", "2026-10-21"), { recursive: true });
  fs.writeFileSync(
    path.join(home, "sessions", "2026-10-21", "rollout-0000-x.jsonl"),
    '{"payload":{"type":"token_count","rate_limits":{"credits":{"has_credits":true}}}}',
  );
  const warn = (await checkCodexAccount(root))!;
  assert.equal(warn.level, "warn");
  assert.match(warn.detail, /has_credits: true/);
});

test("checkCodexAccount reads the newest rollout by mtime, not readdir order", async () => {
  const { root, home } = codexRowFixture();
  const sessions = path.join(home, "sessions", "2026-10-22");
  fs.mkdirSync(sessions, { recursive: true });
  // Created first but made the OLDEST by mtime: a has_credits:true capture that must lose to the
  // newer no-credits one. readdir returns them in creation order (true first), so any first-match
  // reader would warn here — the row must sort by mtime and let the newest win.
  const creditsOld = path.join(sessions, "rollout-aaa.jsonl");
  fs.writeFileSync(creditsOld, '{"payload":{"type":"token_count","rate_limits":{"credits":{"has_credits":true}}}}');
  const noneNew = path.join(sessions, "rollout-zzz.jsonl");
  fs.writeFileSync(noneNew, '{"payload":{"type":"token_count","rate_limits":{"credits":{"has_credits":false}}}}');
  const now = Date.now();
  fs.utimesSync(creditsOld, new Date(now - 60_000), new Date(now - 60_000));
  fs.utimesSync(noneNew, new Date(now), new Date(now));
  const none = (await checkCodexAccount(root))!;
  assert.equal(none.level, "ok");
  assert.match(none.detail, /no credits/);
  // Flip the mtimes: the has_credits capture is now the newest, so the row warns again.
  fs.utimesSync(creditsOld, new Date(now + 60_000), new Date(now + 60_000));
  const credits = (await checkCodexAccount(root))!;
  assert.equal(credits.level, "warn");
  assert.match(credits.detail, /has_credits: true/);
});

test("checkCodexAccount reads has_credits from a grown rollout's tail, never the file whole", async () => {
  const { root, home } = codexRowFixture();
  const sessions = path.join(home, "sessions", "2026-10-23");
  fs.mkdirSync(sessions, { recursive: true });
  // A rollout is Codex's own record of a thread and grows without bound — a real home holds
  // files of hundreds of MB, and decoding one whole is what put tumwater out of memory. The
  // credit reading sits at the file's end, so a bounded tail read finds it; the patch forbids
  // the whole-file read outright, so a reader that regressed to one fails here.
  const file = path.join(sessions, "rollout-grown.jsonl");
  const filler = Array.from({ length: 5000 }, (_, i) =>
    JSON.stringify({ timestamp: "2026-10-23T00:00:00.000Z", type: "response_item", payload: { type: "reasoning", id: `r-${i}`, pad: "p".repeat(60) } }),
  ).join("\n");
  fs.writeFileSync(file, `${filler}\n{"payload":{"type":"token_count","rate_limits":{"credits":{"has_credits":true}}}}\n`);
  const undo = patchFsMethod("readFileSync", (orig) => (...args: unknown[]) => {
    if (String(args[0]) === file) throw new Error("checkCodexAccount read the rollout whole");
    return orig(...args);
  });
  try {
    const credits = (await checkCodexAccount(root))!;
    assert.equal(credits.level, "warn");
    assert.match(credits.detail, /has_credits: true/);
  } finally {
    undo();
  }
});

test("checkCodexLeaks names each leaked path and ignores .system", async () => {
  const { root, home } = codexRowFixture();
  fs.writeFileSync(path.join(home, "AGENTS.md"), "instructions");
  fs.mkdirSync(path.join(home, "skills", "custom"), { recursive: true });
  fs.mkdirSync(path.join(home, "skills", ".system", "builtin"), { recursive: true });
  fs.mkdirSync(path.join(home, "hooks"), { recursive: true });
  fs.writeFileSync(path.join(home, "hooks", "pre-command.sh"), "");
  fs.mkdirSync(path.join(root, ".codex"), { recursive: true });
  fs.writeFileSync(path.join(root, ".codex", "config.toml"), '[mcp_servers.foo]\ncommand = "bar"\n');
  const leak = (await checkCodexLeaks(root))!;
  assert.equal(leak.level, "warn");
  assert.match(leak.detail, /AGENTS\.md still loads/);
  assert.match(leak.detail, /skills\/custom/);
  assert.doesNotMatch(leak.detail, /skills\/\.system/);
  assert.match(leak.detail, /hooks\/pre-command\.sh/);
  assert.match(leak.detail, /MCP server foo/);
});

test("checkCodexSessions reports the home sessions size", async () => {
  const { root, home } = codexRowFixture();
  const none = (await checkCodexSessions(root))!;
  assert.equal(none.level, "ok");
  assert.match(none.detail, /no sessions dir/);
  fs.mkdirSync(path.join(home, "sessions", "2026-10-21"), { recursive: true });
  fs.writeFileSync(path.join(home, "sessions", "2026-10-21", "rollout-0000-x.jsonl"), "abc");
  const some = (await checkCodexSessions(root))!;
  assert.equal(some.level, "ok");
  assert.match(some.detail, /codex sessions: 3 B/);
});

test("checkCodexWriteGuard: a fake that lists the hook gives the pass row with the hash prefix", async () => {
  const { root } = codexRowFixture();
  const fake = fakeCodexAppServer();
  const restore = setEnv("TUMWATER_CODEX_BIN", fake.bin);
  try {
    const out = (await checkCodexWriteGuard(root))!;
    assert.equal(out.level, "ok");
    assert.match(out.detail, /^trusted \(sha256:[0-9a-f]{12}\)$/);
  } finally {
    restore();
    fake.restore();
  }
});

test("checkCodexWriteGuard warns off with the reason when no hook matches", async () => {
  const { root } = codexRowFixture();
  const fake = fakeCodexAppServer({ mismatch: true });
  const restore = setEnv("TUMWATER_CODEX_BIN", fake.bin);
  try {
    const out = (await checkCodexWriteGuard(root))!;
    assert.equal(out.level, "warn");
    assert.match(out.detail, /^off: .*codex runs edit without the worktree check$/);
  } finally {
    restore();
    fake.restore();
  }
});

test("checkGithubIssues warns when an open plan still mirrors a lost issue, naming the entry and remedy", async () => {
  const now = 1_764_000_000_000;
  const repo = githubRepoFixture();
  writeIssuesLedgerWithLosses(repo, now - 60 * 60 * 1000, 1);
  fs.writeFileSync(path.join(repo, "PLANS.md"), "# Plans\n\n## Planned\n\n### Fix the widget (mirrors GitHub issue #400)\n\nBody.\n\n## Done\n\n_None yet._\n");
  const gh = fakeGh();
  const outcome = await checkGithubIssues(repo, githubConfig(), envPath(), gh.probe);
  assert.equal(outcome?.level, "warn");
  assert.equal(
    outcome?.detail,
    "gh ready — tumwater mirrors znation/tumwater's open issues · " +
      githubUpstreamClosedSentence("znation/tumwater", 1) +
      " · 1 open backlog entry still mirrors a lost issue: \"Fix the widget (mirrors GitHub issue #400)\" (PLANS.md) — retire the entry or reopen the issue on GitHub",
  );
  // The stranded walk reads the backlog, not gh: the probe count stays the readiness pair.
  assert.deepEqual(gh.calls, [["--version"], ["auth", "status", "--hostname", "github.com"]]);
});

test("checkGithubIssues warns when an open bug still mirrors a lost issue, naming the file", async () => {
  const now = 1_764_000_000_000;
  const repo = githubRepoFixture();
  writeIssuesLedgerWithLosses(repo, now - 60 * 60 * 1000, 1);
  fs.writeFileSync(path.join(repo, "BUGS.md"), "# Bugs\n\n## Open\n\n### Fix the thing (mirrors GitHub issue #400)\n\nBody.\n\n## Fixed\n\n_None yet._\n");
  const outcome = await checkGithubIssues(repo, githubConfig(), envPath(), fakeGh().probe);
  assert.equal(outcome?.level, "warn");
  assert.match(outcome!.detail, /1 open backlog entry still mirrors a lost issue: "Fix the thing \(mirrors GitHub issue #400\)" \(BUGS\.md\)/);
});

test("checkGithubIssues names the plan first and the bug through andMore when both mirror a lost issue", async () => {
  const now = 1_764_000_000_000;
  const repo = githubRepoFixture();
  writeIssuesLedgerWithLosses(repo, now - 60 * 60 * 1000, 1);
  fs.writeFileSync(path.join(repo, "PLANS.md"), "# Plans\n\n## Planned\n\n### Fix the plan (mirrors GitHub issue #400)\n\nBody.\n\n## Done\n\n_None yet._\n");
  fs.writeFileSync(path.join(repo, "BUGS.md"), "# Bugs\n\n## Open\n\n### Fix the bug (mirrors GitHub issue #400)\n\nBody.\n\n## Fixed\n\n_None yet._\n");
  const outcome = await checkGithubIssues(repo, githubConfig(), envPath(), fakeGh().probe);
  assert.equal(outcome?.level, "warn");
  assert.match(outcome!.detail, /2 open backlog entries still mirror lost issues: "Fix the plan \(mirrors GitHub issue #400\)" \(PLANS\.md\) \(and 1 more: "Fix the bug \(mirrors GitHub issue #400\)" \(BUGS\.md\)\)/);
});

test("checkGithubIssues adds nothing for a heading mirroring a non-lost issue, and stays ok over lost issues with no mirroring entry", async () => {
  const now = 1_764_000_000_000;
  const repo = githubRepoFixture();
  writeIssuesLedgerWithLosses(repo, now - 60 * 60 * 1000, 1);
  fs.writeFileSync(path.join(repo, "PLANS.md"), "# Plans\n\n## Planned\n\n### Unrelated (mirrors GitHub issue #7)\n\nBody.\n\n## Done\n\n_None yet._\n");
  const outcome = await checkGithubIssues(repo, githubConfig(), envPath(), fakeGh().probe);
  assert.equal(outcome?.level, "ok");
  assert.match(outcome!.detail, /^gh ready/);
  assert.doesNotMatch(outcome!.detail, /mirrors a lost issue/);

  const noMirror = githubRepoFixture();
  writeIssuesLedgerWithLosses(noMirror, now - 60 * 60 * 1000, 1);
  const okOutcome = await checkGithubIssues(noMirror, githubConfig(), envPath(), fakeGh().probe);
  assert.equal(okOutcome?.level, "ok");
  assert.deepEqual(okOutcome?.detail,
    "gh ready — tumwater mirrors znation/tumwater's open issues · " +
    githubUpstreamClosedSentence("znation/tumwater", 1));
});
