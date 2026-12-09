/** The repository-wide team lease and `teamLiveness` (src/team/team-liveness.ts): the four
 * readings from fixture records with live and dead pids, the supervisor's take/release, the
 * start guard's respawn exemption, and the two live lease lifecycles (a running team's lease and
 * its removal on the supervisor's exit) plus the elsewhere refusal in a second checkout. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { initProject } from "../src/init/init.js";
import { orchestratorStatePath, teamLeasePath } from "../src/paths.js";
import {
  elsewhereRefusal,
  readTeamLease,
  releaseTeamLease,
  takeTeamLease,
  teamLiveness,
  type TeamLease,
} from "../src/team/team-liveness.js";
import { assertNoRunningOrchestrator } from "../src/cli/cli-start.js";
import { withTeamLease } from "../src/cli/cli-start-supervisor.js";
import { SUPERVISOR_PID_ENV } from "../src/process/supervisor.js";
import { writeJsonFile } from "../src/files/json-files.js";
import { expectFail, expectFailAsync, expectOk } from "./helpers/exit-capture.js";
import { makeRepo, sh, tmpdir, worktreeAt, writeConfig } from "./fixtures/repo-fixtures.js";
import { fastConfig } from "./fixtures/orchestrator-fixtures.js";
import { fakePi, withIdlePi } from "./fakes/fake-pi.js";
import { cli, exitCode } from "./helpers/cli-harness.js";
import { onlyCleanRole, withRunningTeam } from "./helpers/start-live-harness.js";

/** A pid that is definitely dead: a child we spawned and waited for, re-checked with signal 0
 * so a reused pid in the microsecond between exit and check cannot pose as live. */
function deadPid(): number {
  for (;;) {
    const r = spawnSync(process.execPath, ["-e", "process.exit(0)"]);
    const pid = r.pid!;
    try {
      process.kill(pid, 0);
    } catch {
      return pid; // ESRCH — the pid is gone.
    }
  }
}

function seedLease(root: string, lease: Partial<TeamLease> & { root: string }): void {
  const file = teamLeasePath(root);
  assert.notEqual(file, undefined, "a makeRepo'd repo has a shared git dir");
  writeJsonFile(file!, {
    branch: "main",
    supervisorPid: process.pid,
    startedAt: Date.now(),
    ...lease,
  });
}

// --- teamLiveness: the four readings -----------------------------------------------

test("teamLiveness reads down with no lease and no orchestrator info", () => {
  const repo = makeRepo();
  assert.deepEqual(teamLiveness(repo), { state: "down" });
});

test("teamLiveness reads running when this checkout's orchestrator.json pid is alive", () => {
  const repo = makeRepo();
  writeJsonFile(orchestratorStatePath(repo), { pid: process.pid });
  const live = teamLiveness(repo);
  assert.equal(live.state, "running");
  assert.equal(live.pid, process.pid);
});

test("teamLiveness reads restarting when a live lease names this checkout", () => {
  const repo = makeRepo();
  seedLease(repo, { root: repo });
  const live = teamLiveness(repo);
  assert.equal(live.state, "restarting");
  assert.equal(live.branch, "main");
  assert.equal(live.pid, process.pid);
});

test("teamLiveness reads elsewhere when a live lease names another linked worktree of the repo", () => {
  const repo = makeRepo();
  const wt = worktreeAt(repo, "lease-elsewhere");
  seedLease(wt, { root: wt, branch: "tumwater/lease-elsewhere" });
  // The lease lives in the SHARED git dir: both checkouts answer the same file (the worktree's
  // commondir names it through the realpath'd primary .git).
  assert.equal(fs.realpathSync(teamLeasePath(repo)!), fs.realpathSync(teamLeasePath(wt)!));
  const live = teamLiveness(repo);
  assert.equal(live.state, "elsewhere");
  assert.equal(live.root, wt);
  assert.equal(live.branch, "tumwater/lease-elsewhere");
  assert.equal(live.pid, process.pid);
  // And the refusal sentence names the other checkout, its branch and the live pid.
  assert.equal(
    elsewhereRefusal(live),
    `this repository's team is already running in ${wt} on tumwater/lease-elsewhere (pid ${process.pid}) — stop it there first`,
  );
});

test("a lease whose supervisor pid is dead is stale: down, and taken over", () => {
  const repo = makeRepo();
  seedLease(repo, { root: repo, supervisorPid: deadPid() });
  // A dead pid reads as absence on both records: a stale lease is no team, and so is an
  // orchestrator info file whose pid died with its process.
  writeJsonFile(orchestratorStatePath(repo), { pid: deadPid() });
  assert.equal(teamLiveness(repo).state, "down");
  const take = takeTeamLease(repo, "main");
  assert.equal(take.ok, true);
  const lease = readTeamLease(repo);
  assert.notEqual(lease, null);
  assert.equal(lease!.supervisorPid, process.pid);
  assert.equal(lease!.branch, "main");
});

// --- take/release -------------------------------------------------------------------

test("takeTeamLease refuses a live lease naming another checkout", () => {
  const repo = makeRepo();
  const other = makeRepo();
  seedLease(repo, { root: other });
  const take = takeTeamLease(repo, "main");
  if (take.ok) assert.fail("the elsewhere refusal must come back as a refused take");
  assert.equal(take.existing.root, other);
});

test("releaseTeamLease removes only the lease that names its pid", () => {
  const repo = makeRepo();
  seedLease(repo, { root: repo, supervisorPid: 424242 });
  releaseTeamLease(repo, process.pid); // Not ours: the file stays.
  assert.notEqual(readTeamLease(repo), null);
  releaseTeamLease(repo, 424242);
  assert.equal(readTeamLease(repo), null);
});

// --- the start guard's respawn exemption (assertNoRunningOrchestrator) ---------------

test("an unsupervised start refuses while a live lease names this checkout (restarting)", () => {
  const repo = makeRepo();
  seedLease(repo, { root: repo });
  const r = expectFail(() => assertNoRunningOrchestrator(repo));
  assert.equal(r.code, 1);
  assert.match(r.stderr, /a team is restarting onto a new build \(supervisor pid \d+\)/);
});

test("a supervised generation with the matching supervisor pid passes the restarting refusal", () => {
  const repo = makeRepo();
  seedLease(repo, { root: repo });
  const saved = process.env[SUPERVISOR_PID_ENV];
  process.env[SUPERVISOR_PID_ENV] = String(process.pid);
  try {
    expectOk(() => assertNoRunningOrchestrator(repo));
  } finally {
    if (saved === undefined) delete process.env[SUPERVISOR_PID_ENV];
    else process.env[SUPERVISOR_PID_ENV] = saved;
  }
});

test("the start guard refuses elsewhere whatever the supervisor mark says", () => {
  const repo = makeRepo();
  const other = makeRepo();
  seedLease(repo, { root: other, branch: "feature-x" });
  const saved = process.env[SUPERVISOR_PID_ENV];
  process.env[SUPERVISOR_PID_ENV] = String(process.pid);
  try {
    const r = expectFail(() => assertNoRunningOrchestrator(repo));
    assert.equal(r.code, 1);
    assert.match(r.stderr, /already running in .* on feature-x \(pid \d+\) — stop it there first/);
  } finally {
    if (saved === undefined) delete process.env[SUPERVISOR_PID_ENV];
    else process.env[SUPERVISOR_PID_ENV] = saved;
  }
});

test("the start guard keeps its running refusal and passes a down team", () => {
  const repo = makeRepo();
  writeJsonFile(orchestratorStatePath(repo), { pid: process.pid });
  assert.match(expectFail(() => assertNoRunningOrchestrator(repo)).stderr,
    /an orchestrator is already running for this repo \(pid \d+\)/);
  const quiet = makeRepo();
  expectOk(() => assertNoRunningOrchestrator(quiet));
});

// --- withTeamLease: take, refuse, release -------------------------------------------

test("withTeamLease takes the lease while the run works and releases it on return", async () => {
  const repo = makeRepo();
  let seen: TeamLease | null = null;
  const code = await withTeamLease(repo, "main", async () => {
    seen = readTeamLease(repo);
    return 7;
  });
  assert.equal(code, 7);
  assert.equal(seen!.root, repo);
  assert.equal(seen!.branch, "main");
  assert.equal(seen!.supervisorPid, process.pid);
  assert.equal(readTeamLease(repo), null, "the lease is gone once the run returned");
});

test("withTeamLease refuses while a live lease names another checkout, running nothing", async () => {
  const repo = makeRepo();
  const other = makeRepo();
  seedLease(repo, { root: other });
  let ran = false;
  const stderr = await expectFailAsync(() =>
    withTeamLease(repo, "main", async () => {
      ran = true;
      return 0;
    }),
  );
  assert.equal(ran, false);
  assert.match(stderr, /already running in .* — stop it there first/);
});

test("withTeamLease releases the lease even when the run throws", async () => {
  const repo = makeRepo();
  await assert.rejects(
    withTeamLease(repo, "main", async () => {
      throw new Error("boom");
    }),
    /boom/,
  );
  assert.equal(readTeamLease(repo), null);
});

// --- live lease lifecycle ------------------------------------------------------------

test("a supervised start leaves the lease while the team runs and removes it when the supervisor exits", async () => {
  const repo = makeRepo();
  await initProject(repo, "lease lifecycle");
  onlyCleanRole(repo);
  await withRunningTeam(repo, fakePi("exit 0"), async (s) => {
    const lease = readTeamLease(repo);
    assert.notEqual(lease, null, `the lease names the checkout while the team runs:\n${s.out()}`);
    assert.equal(fs.realpathSync(lease!.root), fs.realpathSync(repo));
    assert.equal(lease!.branch, "main");
    assert.equal(lease!.supervisorPid, s.child.pid, "the lease names the supervisor process");
    // A signal exit: the lease must be gone once the supervisor has exited.
    s.child.kill("SIGTERM");
    const code = await exitCode(s.child);
    assert.equal(code, 0, `clean exit after SIGTERM; output so far:\n${s.out()}`);
    assert.equal(readTeamLease(repo), null, "the signal exit removed the lease");
  });
});

test("the lease is gone after a `run --once` round ends the supervisor normally", async () => {
  const repo = makeRepo();
  await initProject(repo, "lease once");
  writeConfig(repo, fastConfig(["clean"]));
  await withIdlePi(async () => {
    const r = await cli(repo, "run", "--once");
    assert.equal(r.code, 0, `exit 0 on its own (stderr: ${r.stderr})`);
    assert.equal(readTeamLease(repo), null, "the normal end removed the lease");
  });
});

test("a second checkout refuses while a live lease names the first", async () => {
  const repo = makeRepo();
  await initProject(repo, "lease elsewhere host");
  // The second checkout lives OUTSIDE the first repo's .tumwater (a directory there is a team
  // workspace, which init refuses): a linked worktree in its own temp dir.
  const wt = path.join(tmpdir(), "lease-guest");
  sh(repo, "git", "worktree", "add", "-b", "lease-guest", wt, "main");
  // The refusal fires before anything boots, so the guest only needs a config to pass its
  // startup gate (initProject on a linked checkout trips the brief-parity guard).
  writeConfig(wt, fastConfig(["clean"]));
  seedLease(repo, { root: repo }); // A live supervisor in the first checkout (this pid).
  // The startup gate's agent-binary check runs before the lease guard, so a host with no `pi`
  // on PATH (CI) would refuse with "pi not found" instead: put the idle fake pi on PATH.
  const r = await withIdlePi(() => cli(wt, "run", "--once"));
  assert.equal(r.code, 1, `the second checkout refuses (stdout: ${r.stdout})`);
  assert.match(r.stderr, /already running in .* on main \(pid \d+\) — stop it there first/);
  assert.equal(readTeamLease(repo)!.supervisorPid, process.pid, "the first checkout's lease stands");
});
