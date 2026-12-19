/** Fixtures around a role's runner and the build/baseline shapes its gates need: the constructor
 * call every runner test repeats, the counter-seeding and counter-reading pair, and the two
 * scratch-project shapes the build check and the main-baseline gate expect. The live
 * orchestrator tier has its own scaffolding in orchestrator-fixtures.ts; the fake toolchain
 * scripts these fixtures install come from fake-commands.ts. */
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { defaultConfig } from "../../src/config/config.js";
import { RoleRunner } from "../../src/runner/runner.js";
import { freshRunnerState, saveRunnerState } from "../../src/runner/runner-state.js";
import type { RunnerState } from "../../src/runner/runner-state-types.js";
import { loadRunnerState } from "../../src/runner/runner-state-load.js";
import { recordDailyCost } from "../../src/budget/budget.js";
import { DIRECTOR_ROLE } from "../../src/roles/roles.js";
import type { TumwaterConfig } from "../../src/config/config-schema.js";
import { gitInit, sh, tmpdir } from "./repo-fixtures.js";
import { pathPrepend, projManifest, writeScript } from "../fakes/fake-commands.js";
import { ensureParentDir } from "../../src/files/files.js";
import { readSlotsState, updateSlotsState } from "../../src/git/slots-state.js";
import { mergeRefName, worktreePath } from "../../src/paths.js";
import { headMerge, queueDepth } from "../../src/merge/merge-queue.js";
import { refSha } from "../../src/git/git.js";
import { enqueueRolePrompt, inboxSize } from "../../src/inbox/inbox.js";
import { mergeHead } from "./orchestrator-fixtures.js";
import { declareCheck, parkUntil } from "./merger-fixtures.js";
import { withPi } from "../fakes/fake-pi.js";
import { assistantLine } from "./pi-events.js";
import { waitFor, waitForFile } from "../helpers/wait.js";

/** A real role runner for one role — the constructor call every runner test repeats with the
 * same `defaultConfig()` and `"main"` trailing arguments, so those stay implied here and a
 * test states only what differs (config, base branch, abort signal). Cheap by design: the
 * constructor only loads runner state from disk and starts no processes. */
export function makeRoleRunner(
  repo: string,
  role: string,
  config: TumwaterConfig = defaultConfig(),
  mainBranch = "main",
  signal?: AbortSignal,
  sleep?: (ms: number) => Promise<void>,
): RoleRunner {
  return new RoleRunner(repo, role, config, mainBranch, signal, sleep);
}

/** The directory a role's run runs (or ran) in, resolving the pooled layout: the slot leased
 * for the role, else the slot pinned for it, else the free slot it released most recently,
 * else the legacy `.tumwater/worktrees/<role>` path. Non-director runs lease a slot since
 * plans/worktree-pool.md part 4b, so a test that reads a role's checkout resolves it here
 * instead of assuming the legacy path. */
export function roleWt(root: string, role: string): string {
  const slots = readSlotsState(root).slots;
  const leased = slots.find((slot) => slot.lease?.role === role && slot.lease.purpose === "run");
  if (leased !== undefined) return leased.dir;
  const pinned = slots.find((slot) => slot.pinnedFor === role);
  if (pinned !== undefined) return pinned.dir;
  const released = slots.find((slot) => slot.lease === null && slot.lastRole === role);
  if (released !== undefined) return released.dir;
  return worktreePath(root, role);
}

/** Poll until `name` exists in `role`'s checkout (bounded like waitForFile). The path is
 * resolved on every poll, not once up front: a run leases its slot a few awaits after `run()`
 * returns, so a `roleWt` taken right after the call reads the legacy fallback path and waits
 * on a file that never appears there. */
export async function waitForRoleFile(root: string, role: string, name: string): Promise<void> {
  await waitFor(() => fs.existsSync(path.join(roleWt(root, role), name)), `${role}'s ${name}`, 30_000);
}

/** Drive a director run whose merge gate is aborted while it runs: the run commits and pins
 * (result "queued"), the merge runs under its own AbortSignal, and the abort lands on the
 * merge's deterministic gate check — the fixture declares a build check that parks until
 * released, the same deterministic-check park the merge-series tests abort on, so the abort
 * needs no reviewer run and survives the pre-merge reviewer's removal. Asserts the fail-closed
 * shape a shutdown and `tumwater abort` share at the runner level — nothing merged, the pin
 * survives for next-start recovery, the queue entry is dropped, and the completed run consumed
 * the prompt — so the user-abort (runner-5.test.ts) and shutdown
 * (runner-leftover-recovery.test.ts) tests state only their framing. Only meaningful for a
 * director run, whose merge carries the gate. */
export async function runAbortedDirectorMerge(repo: string): Promise<void> {
  // The merge's gate is the one place a director run pays a check; declare a check that parks
  // (touches `started`, then waits for `release`) so the test can abort mid-gate deterministically.
  const started = path.join(repo, ".merge-check-started");
  const release = path.join(repo, ".merge-check-release");
  declareCheck(repo, `#!/bin/sh\n${parkUntil(started, release)}\necho ok\n`);
  await withPi(
    [`printf '%s\n' '${assistantLine("done\nSUMMARY: add hello file")}'`, `echo hello > hello.txt`].join("\n"),
    async () => {
      const controller = new AbortController();
      try {
        enqueueRolePrompt(repo, DIRECTOR_ROLE, "ship the hello file");
        const runner = makeRoleRunner(repo, "director");
        const outcome = await runner.run();
        assert.equal(outcome.result, "queued", "the run ends at the pin; the gate is the merge's");
        const head = headMerge(repo);
        assert.ok(head || (await refSha(repo, mergeRefName("director"))), "the merge is queued or pinned");
        const merge = mergeHead(repo, runner, defaultConfig(), "director", "main", controller.signal);
        // Abort only once the merge's gate check is parked: an earlier abort hits nothing.
        await waitForFile(started);
        controller.abort();
        fs.writeFileSync(release, "");
        assert.equal(await merge, "aborted", "an abort mid-gate is an abort, not a failed review");

        // Fail closed: nothing merged — the role worktree is clean at main and the pin survives
        // the abort for next-start recovery. The queue entry is dropped; the prompt was consumed
        // by the completed run, so recovery rides the pin, never a re-queued prompt.
        assert.equal(sh(repo, "git", "rev-list", "--count", "main..tumwater/director"), "0");
        const pinned = sh(repo, "git", "rev-parse", "--verify", mergeRefName("director")).trim();
        assert.ok(pinned.length === 40, "the pin survived the aborted merge");
        assert.ok(!fs.existsSync(path.join(repo, "hello.txt")), "nothing merged on main");
        assert.equal(queueDepth(repo), 0, "the entry is dropped after the aborted merge");
        assert.equal(inboxSize(repo, DIRECTOR_ROLE), 0);
        const s = loadRunnerState(repo, "director");
        assert.equal(s.lastResult, "aborted");
        assert.ok(!s.resumePending, "the director never resumes an author session");
        assert.ok(s.nextRunAt > Date.now(), "recovery runs at the role's normal cadence");
      } finally {
        // Release any still-parked check and kill any in-flight fake pi before PATH is restored.
        fs.writeFileSync(release, "");
        controller.abort();
      }
    },
  );
}

/** Register an existing checkout as a slot pinned for `role`: the shape an interrupted run
 * leaves behind (its slot pinned with the branch checked out and its edits uncommitted), so a
 * test can seed that state without depending on the legacy path. The lease with
 * `{ keep: true }` then chooses it and preserves it. */
export function pinWorktreeAsSlot(root: string, role: string, dir: string): void {
  updateSlotsState(root, (state) => {
    state.slots.push({ dir, lease: null, pinnedFor: role, lastRole: null, lastReleasedAt: null });
  });
}

/** Scratch project for the build-check tests (build-check.test.ts and review.test.ts's gate
 * integration): `root` has package.json + a fake toolchain in node_modules/.bin; `wt` sits
 * INSIDE it at the real worktree location (`.tumwater/worktrees/improve`) with its own tracked
 * package.json and no install — so root is an ancestor, as detectBuildCheck requires. */
export function buildCheckFixture(): { root: string; wt: string } {
  const base = tmpdir("buildcheck-");
  const root = path.join(base, "project");
  const binDir = path.join(root, "node_modules", ".bin");
  fs.mkdirSync(binDir, { recursive: true });
  fs.writeFileSync(
    path.join(root, "package.json"),
    projManifest({ build: "buildcheck-tool --ok" }),
  );
  writeScript(path.join(binDir, "buildcheck-tool"), "echo buildcheck-ok");

  const wt = path.join(root, ".tumwater", "worktrees", "improve");
  fs.mkdirSync(wt, { recursive: true });
  fs.writeFileSync(
    path.join(wt, "package.json"),
    projManifest({ build: "buildcheck-tool --ok" }),
  );
  return { root, wt };
}

/** A git repo whose main is "installed" (package.json + node_modules at root) with a linked
 * worktree checked out to it — the shape checkMainBaseline expects (a pristine main HEAD) —
 * shared by main-red.test.ts and the main-baseline*.test.ts slices. `testScript` is committed
 * to main so the worktree's checkout carries it; node_modules stays untracked — the install
 * marker detectBuildCheck walks up to, gitignored in real projects. Each fixture gets its own temp
 * dir, hence its own SHA: the gate's verdict cache and red-SHA warning state are module-level,
 * so tests must never share a HEAD. */
/** A fake `npm` executable at the front of PATH for the duration of a test (the repo's real
 * npm must never run in unit tests) — writeScript + pathPrepend assembled into the one shape
 * the baseline-gate tests need: a body script, a restore function. Shared by the main-red and
 * attribute-red-check suites, which both stage their gate scenarios over baselineFixture. */
export function fakeNpm(script: string): () => void {
  const dir = tmpdir("fake-npm-");
  writeScript(path.join(dir, "npm"), script);
  return pathPrepend(dir);
}

export function baselineFixture(role: string, testScript: string): { root: string; wt: string } {
  const dir = tmpdir("baseline-");
  const root = path.join(dir, "project");
  fs.mkdirSync(root, { recursive: true });
  gitInit(root);
  fs.writeFileSync(
    path.join(root, "package.json"),
    projManifest({ test: testScript }),
  );
  fs.mkdirSync(path.join(root, "node_modules")); // untracked install marker
  sh(root, "git", "add", "-A");
  // The seed's subject carries this fixture's own temp dir name: two fixtures built in the same
  // wall-clock second commit the same tree with the same identity and the same message, so git
  // gives them the SAME seed sha — and the process-wide baseline verdict cache, keyed by SHA
  // alone, then answers one fixture with the other's verdict (BUGS.md 2026-11-23). The nonce
  // makes every fixture's whole commit chain its own; the tree and every later subject are
  // unchanged, so nothing that reads a commit subject or a diff sees it.
  sh(root, "git", "commit", "-m", `seed ${path.basename(dir)}`);
  const wt = path.join(root, ".tumwater", "worktrees", role);
  ensureParentDir(wt);
  sh(root, "git", "worktree", "add", "-b", `tumwater/${role}`, wt, "main");
  return { root, wt };
}

/** A fresh `role` state already carrying `usd` of today's spend, recorded at `at` (the real
 * clock by default, matching the gates' own Date.now() read) — the shared home of the
 * freshRunnerState + recordDailyCost pair used by the gate-poll, budget-gate, role-cap-gate,
 * gate-event-best-effort, runner-id, and status-snapshot suites. A test that needs the state
 * persisted calls saveRunnerState(root, state) itself; a suite whose subject is recordDailyCost
 * itself still calls it directly. */
export function spentRunnerState(role: string, usd: number, at?: number): RunnerState {
  const state = freshRunnerState(role);
  recordDailyCost(state, usd, at);
  return state;
}

/** A minimal stand-in for a role runner under the budget gate's wiring (readers:
 * test/budget-wiring.test.ts and test/gate-polls.test.ts): the gate reads the runner's role
 * and state, assigns `config` and `budgetFallbackActive` every poll, stamps the provider via
 * runProvider(), and — on a budget reopen — matches runModelPair() against the fallback pair
 * and calls handBackRun(). Recorded handbacks stand in for the resumable abort the
 * orchestrator's runners perform. */
export function budgetFakeRunner(
  role: string,
  state: RunnerState,
  runPair: { provider?: string; model?: string } | null,
  handbacks: string[],
  provider = "paid",
): RoleRunner {
  const runner = {
    role,
    state,
    runProvider: () => provider,
    runModelPair: () => (state.running ? runPair : null),
    handBackRun: () => {
      handbacks.push(role);
    },
    config: {},
    budgetFallbackActive: false,
  };
  return runner as unknown as RoleRunner;
}

/** The budget gate's reopen scenario's runner set (readers: test/budget-wiring.test.ts and
 * test/gate-polls.test.ts — twin tests of the same wiring body through applyBudgetGateWiring
 * and pollTeamGates): feature is in flight on the fallback pair, docs on the primary, and the
 * director in flight on the fallback but exempt from the handback. The spend figures pair
 * with the tests' `paidFallbackConfig(10)` cap; the returned handbacks list names the roles
 * the gate hands back. */
export function budgetHandbackRig(): { runners: RoleRunner[]; handbacks: string[] } {
  const handbacks: string[] = [];
  const featureState = spentRunnerState("feature", 10);
  featureState.running = true;
  const docsState = spentRunnerState("docs", 5);
  docsState.running = true;
  const directorState = freshRunnerState(DIRECTOR_ROLE);
  directorState.running = true;
  const runners = [
    // In flight on the fallback pair: exactly the run a reopen hands back.
    budgetFakeRunner("feature", featureState, { provider: "free", model: "qwen-free" }, handbacks),
    // In flight on the primary: a reopen must not touch it.
    budgetFakeRunner("docs", docsState, { provider: "paid", model: "gpt-x" }, handbacks),
    // In flight on the fallback but the director: exempt from the handback, as from the gate.
    budgetFakeRunner(DIRECTOR_ROLE, directorState, { provider: "free", model: "qwen-free" }, handbacks),
  ];
  return { runners, handbacks };
}

/** Seed each role's state file with non-zero counters plus scheduling fields. Variadic so a
 * multi-role test seeds all its runners through this one home (the reset tests do). */
export function seedCounters(repo: string, ...roles: string[]): void {
  for (const role of roles) seedOneCounter(repo, role);
}

function seedOneCounter(repo: string, role: string): void {
  const s = freshRunnerState(role);
  s.runs = 7;
  s.commits = 3;
  s.generatedTokens = 424242;
  s.totalCostUsd = 1.5;
  s.peakContextTokens = 65536; // last run's peak — cleared by the reset
  s.nextRunAt = Date.now() + 60_000;
  s.backoffSeconds = 15;
  s.lastMainHead = "deadbeef";
  saveRunnerState(repo, s);
}

/** How many times a fixture's test script actually ran (its appends to `counter`). Zero when
 * the counter was never written — an environmental skip ran nothing. */
export function runsOf(counter: string): number {
  try {
    return fs.readFileSync(counter, "utf8").trim().split("\n").length;
  } catch {
    return 0;
  }
}
