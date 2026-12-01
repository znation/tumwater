import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { defaultConfig, loadConfig, saveConfig } from "../../src/config/config.js";
import { initProject } from "../../src/init/init.js";
import { makeRepo, sh, tmpdir } from "./repo-fixtures.js";
import { runOrchestrator } from "../../src/orchestrator/orchestrator.js";
import { drainMergeQueue } from "../../src/merge/merge-drain.js";
import { RETRIABLE_MERGE_RESULTS } from "../../src/merge/merge-core.js";
import { newMergePipeline, type MergePipelineContext } from "../../src/merge/merge-pipeline.js";
import { mergeRefName } from "../../src/paths.js";
import { refSha } from "../../src/git/git.js";
import { Semaphore } from "../../src/concurrency/semaphore.js";
import { loadRunnerState } from "../../src/runner/runner-state-load.js";
import { logEvent } from "../../src/events/events.js";
import { readEvents } from "../../src/events/event-read.js";
import type { HarnessEvent } from "../../src/events/events.js";
import type { RedeployDeps } from "../../src/redeploy/redeploy-policy.js";
import { Redeployer } from "../../src/redeploy/redeployer.js";
import type { RoleRunner } from "../../src/runner/runner.js";
import { fakePi, fakePiIdle } from "../fakes/fake-pi.js";
import { assistantLine } from "./pi-events.js";
import { writeModelsFile } from "./models-fixtures.js";
import { waitFor } from "../helpers/wait.js";
import type { WaitClock } from "../helpers/wait.js";
import type { TumwaterConfig } from "../../src/config/config-schema.js";
import type { RunResult } from "../../src/run/run-outcome.js";

/** The live-orchestrator tier's test scaffolding — the helpers that drive a running
 * orchestrator or its merge pipeline: fast configs and repos, a start/stop wrapper around
 * runOrchestrator, and a one-entry driver for the merge pipeline. Split from the
 * runner-level fixtures (runner-fixtures.ts) so the e2e tier's machinery lives beside its tier,
 * mirroring repo-fixtures.ts / merger-fixtures.ts / status-fixtures.ts. */

/** Fast poll interval for live-orchestrator tests whose assertions don't depend on the real
 * 2s cadence: multi-cycle behavior (config reloads, marker consumption, wake events) resolves
 * in ~100ms instead of seconds. Tests that verify timing margins against the real cadence —
 * shutdown latency vs POLL_MS, and maxConcurrent's hold < poll boundary — keep the default.
 * Safe because idle runs back off 1s (fastConfig), so no assertion relies on a >=2s gap
 * between polls to prevent back-to-back runs. */
export const FAST_POLL_MS = 100;

/** Does `role`'s pinned merge ref still exist? `git rev-parse --verify` exits nonzero once
 * the ref is gone, so its absence is the postcondition the rejection, abort, and
 * successful-merge tests assert. Waiting on the outcome alone races the discard: a
 * deliberate stop's `discardPinnedRefs` runs in the merge slot's `finally`, AFTER
 * `writeMergeOutcome` has already recorded `lastResult` (the load-sensitive-test class in
 * BUGS.md, 2026-09-18). Single home of that try/rev-parse/catch probe: the runner-tier suites
 * (runner-3.test.ts, runner-leftover-recovery.test.ts) each held an inline copy before this was
 * extracted, and orchestrator-3.e2e.test.ts a file-local one. */
export function mergeRefExists(repo: string, role: string): boolean {
  try {
    sh(repo, "git", "rev-parse", "--verify", mergeRefName(role));
    return true;
  } catch {
    return false; // a missing ref makes rev-parse --verify exit nonzero
  }
}

/** The in-flight counts a concurrency-recording fake pi wrote, one per run start (empty before
 * any run). */
export function readSamples(runDir: string): number[] {
  try {
    return fs.readFileSync(path.join(runDir, "samples.log"), "utf8").trim().split("\n").map(Number);
  } catch {
    return [];
  }
}

/** Shell fragment for a concurrency fake's census: leaves `$n` (this run's per-provider
 * in-flight count) and `$t` (the whole-team count) on the shell for the caller's
 * `printf >> samples.log`. In the default start mode the counts are AT START, never mid-run,
 * so a cap-2-era run records its overlap at launch
 * (before the shrink boundary) and a post-shrink cap-1 run always records only itself, keeping
 * the negative "no new concurrent run" assertions deterministic. The hold is what makes the
 * positive overlap deterministic: a joining run's start sample reads `2` the moment it files
 * beside a still-holding first run, rather than depending on real scheduling to line the two
 * shims' wall-clock windows up at the instant either spawns (PLANS.md 2026-10-26). `steps`
 * bounds the hold for a run no partner ever joins (each step sleeps 0.1s). With `ongoing`
 * false (the resize tests, whose post-shrink negative needs the sample to be the count at
 * launch) the exposed `$n`/`$t` stay the START counts and the hold only keeps the run's file
 * alive so a later-joining run's start sample reads it; with `ongoing` true (the permits
 * tests, which have no shrink boundary and need a cross-provider partner observed) `$n`/`$t`
 * become the max in-flight counts seen during the hold. `providerGlob` is the
 * `run.<provider>.*` suffix under `${runDir}/runs` to count as this run's own provider
 * (empty to count all files, when the census has no per-provider dimension). */
export function censusHoldFragment(runDir: string, providerGlob: string, steps = 15, ongoing = false): string {
  const all = `"${runDir}/runs"/run.*`;
  const own = providerGlob ? `"${runDir}/runs"/run.${providerGlob}.*` : all;
  // The hold loop is identical; the two modes differ in whether the hold updates n/t (ongoing
  // true: the max observed during the hold) or leaves them as the launch-time counts (ongoing
  // false: the hold only persists the file so a joining run's start can read it).
  const hold = [
    `i=0`,
    `while [ $i -lt ${steps} ]; do`,
    `  sleep 0.1`,
    `  c=0; for x in ${all}; do c=$((c+1)); done`,
    `  if [ $c -ge 2 ]; then break; fi`,
    `  i=$((i+1))`,
    `done`,
  ];
  const init = [
    `c=0; for x in ${all}; do c=$((c+1)); done; t=$c`,
    `c=0; for x in ${own}; do c=$((c+1)); done; n=$c`,
  ];
  const ongoingUpdate = [
    `  if [ $c -gt $t ]; then t=$c; fi`,
    `  p=0; for x in ${own}; do p=$((p+1)); done`,
    `  if [ $p -gt $n ]; then n=$p; fi`,
  ];
  if (!ongoing) return [...init, ...hold].join("\n");
  const holdWithUpdate = [
    `i=0`,
    `while [ $i -lt ${steps} ]; do`,
    `  sleep 0.1`,
    `  c=0; for x in ${all}; do c=$((c+1)); done`,
    ...ongoingUpdate,
    `  if [ $c -ge 2 ]; then break; fi`,
    `  i=$((i+1))`,
    `done`,
  ];
  return [...init, ...holdWithUpdate].join("\n");
}

/** A config where only the given roles run quickly (no min gap, 1s backoff) so several
 * runs merge within a few poll cycles. The per-role clocks defaultConfig seeds (organize
 * 3600s, plan 3600s, readme 1800s, steward/qa/selfcheck) are zeroed too: a role entry
 * inherits them through overlayDefaults even when the test rewrites `roles.<id>`
 * wholesale, and configForRole prefers the per-role value — leaving them would put a
 * `fastConfig(["organize"])` team on a 1 h run clock (2026-10-06 CI regression). Only
 * the SEEDED clocks are cleared, so a role without a default clock still inherits the
 * global `minRunIntervalSeconds` a caller sets afterwards (the verify-abort test's 300 s
 * freeze relies on that). */
export function fastConfig(roles: string[], model?: string): TumwaterConfig {
  const c = defaultConfig();
  if (model) c.model = model;
  c.minRunIntervalSeconds = 0;
  // A declared check stops the orchestrator queuing the director its automatic check-declaration
  // prompt (src/prompt/check-declaration-request.ts), which would give every director a
  // run the test did not ask for.
  c.check = { command: "true" };
  // Most of these e2e tests drive a role through a review held in flight; the retired
  // review.afterMerge tier is gone (part 3d/3), so there is no list to opt out of.
  // The disk floor reads the host's real free space (sampleFreeBytes), and the defaults
  // (10 GB hold, 40 GB reclaim) would hold every role run on a hosted runner with little
  // disk — the fixed 30 s/60 s waits below then time out and the 30-minute suite ceiling
  // kills the run (CI's ubuntu-26.04 image, 2026-10-22). These e2e repos are not about the
  // disk gate; the disk tests inject their samples. 0 disables the hold, and the reclaim
  // check only warns when reclaimGB > 0, so both off leaves the gate host-independent.
  c.diskHoldGB = 0;
  c.diskReclaimGB = 0;
  c.idleBackoff = { initialSeconds: 1, factor: 1, maxSeconds: 1 };
  for (const id of Object.keys(c.roles)) {
    c.roles[id]!.enabled = roles.includes(id);
    if (c.roles[id]!.minRunIntervalSeconds !== undefined) c.roles[id]!.minRunIntervalSeconds = 0;
  }
  return c;
}

/** The standard opening of a live-orchestrator e2e test in one call: a fresh repo, run through
 * initProject, configured so the given roles run quickly (see fastConfig; `model` forwards to
 * it for tests that pin the model). Returns the repo path. */
export async function makeFastRepo(label: string, roles: string[], model?: string): Promise<string> {
  const repo = makeRepo();
  await initProject(repo, label);
  saveConfig(repo, fastConfig(roles, model));
  return repo;
}

/** The dead-free-fallback scenario the breaker and probe tests both stage: a models.json
 * resolving only the free `model`, and a fake pi that serves the primary a $10
 * nothing-to-do and exits nonzero the moment the fallback pair runs — the dead backend the
 * breaker exists to trip and the probe to re-test. Returns the staged models path, the argv
 * log the fake pi appends each run to, and the fake pi's restore. Orchestrator-fallback and
 * orchestrator-probe each hand-rolled this scenario before; sharing it keeps the fallback
 * pair and the failure shape from drifting between them. */
export function deadFallbackScenario(label: string, model = "qwen-free"): {
  modelsPath: string;
  argsFile: string;
  restore: () => void;
} {
  const modelsPath = writeModelsFile(
    tmpdir(`${label}-models-`),
    JSON.stringify({ providers: { free: { models: [{ id: model }] } } }),
  );
  const argsFile = path.join(tmpdir(`${label}-args-`), "argv.log");
  const restore = fakePi(
    `echo "$@" >> '${argsFile}'\n` +
      `for a in "$@"; do case "$a" in ${model}) echo 'fallback backend dead' >&2; exit 1;; esac; done\n` +
      `printf '%s\\n' '${assistantLine("TUMWATER_NOTHING_TO_DO", { cost: 10 })}'`,
  );
  return { modelsPath, argsFile, restore };
}

/** Start a run over `repo` with the fields every in-process test start repeats — the repo's
 * on-disk config (loadConfig), main, a fresh abort signal — leaving the rest (pollMs, once,
 * redeploy, modelsPath, …) to `overrides`. Returns runOrchestrator's exit promise unchanged.
 * The one home of the root/config/mainBranch/signal literal the live-run tests each carried
 * as a copy: a new RunOptions seam now reaches every test start through one edit. Tests that
 * abort mid-run keep their own AbortController and pass its signal; startLiveOrchestrator,
 * onceRound, and startRedeployRun build on this instead of repeating the literal. */
export function runRepoOrchestrator(
  repo: string,
  overrides: Partial<Parameters<typeof runOrchestrator>[0]> = {},
): ReturnType<typeof runOrchestrator> {
  const { signal = new AbortController().signal, ...rest } = overrides;
  return runOrchestrator({
    root: repo,
    config: loadConfig(repo),
    mainBranch: "main",
    signal,
    ...rest,
  });
}

/** Start a live orchestrator on `repo` with the config currently on disk, for tests that
 * drive it while running. Returns its exit promise plus `stop`, which aborts the run and
 * awaits its exit — swallowing shutdown noise so the test's own failure (if any) stays
 * visible; call `stop` from finally after other cleanup (e.g. restoring a fake pi). */
export function startLiveOrchestrator(
  repo: string,
  pollMs?: number,
  modelsPath?: string,
): { done: Promise<unknown>; stop: () => Promise<void> } {
  const controller = new AbortController();
  const done = runRepoOrchestrator(repo, {
    signal: controller.signal,
    pollMs,
    // pi's model definitions, for the budget gate's fallback check (plans/fallback-model.md):
    // tests that exercise it write their own catalog instead of reading the real ~/.pi one.
    ...(modelsPath ? { modelsPath } : {}),
  });
  return {
    done,
    async stop() {
      controller.abort();
      try {
        await done;
      } catch {
        // The test's own failure (if any) takes precedence over shutdown noise.
      }
    },
  };
}

/** Race `promise` against an unref'd timeout that rejects with `message` — a hang becomes a
 * test failure instead of a stalled suite. `timeoutMs` defaults to 30 s; `onceRound` passes a
 * robust budget because a once round that re-queues `merge_blocked` (a pre-check, the
 * reviewer-moves-main rebase, the in-lock merge check, the re-queue, the re-merge) is far
 * heavier than the redeploy rounds this guard was first written to bound, and under host load
 * it can exceed 30 s without hanging (BUGS.md's once requeue flake). The one home of the
 * guard `onceRound` and the redeploy tests each spelled out inline. */
export function withHangGuard<T>(
  promise: Promise<T>,
  message: string,
  timeoutMs = 30_000,
): Promise<T> {
  const timeout = new Promise<never>((_, reject) => {
    const t = setTimeout(() => reject(new Error(message)), timeoutMs);
    t.unref();
  });
  return Promise.race([promise, timeout]);
}

/** The once round's hang-guard budget. A once round that only re-queues a `merge_blocked`
 * change (a pre-check, the reviewer-moves-main rebase, the in-lock merge check, the re-queue,
 * the re-merge) is heavier than the ordinary idle round, and under host load it has exceeded
 * the original 30 s guard without hanging (BUGS.md's once requeue e2e flake). 150 s matches
 * the robust grow-wait budgets the deterministic e2e plan deliberately kept, and the guard's
 * timer is unref'd, so a round that finishes early never holds the suite open. */
const ONCE_ROUND_HANG_GUARD_MS = 150_000;

/** Run one once round in-process with the repo's on-disk config, failing loudly if the round
 * does not exit on its own — a once round that hangs is the bug `--once` exists to avoid, so
 * the race against a 30s unref'd timeout turns a hang into a test failure. `roleFilter`
 * scopes the round to one role (`run --once --role <id>`, PLANS.md 2026-09-25). The one home
 * of this dance, which the once-mode tests (orchestrator-once.test.ts, orchestrator-defer.test.ts,
 * orchestrator-once.e2e.test.ts) each carried as a near-identical local copy. */
export function onceRound(
  repo: string,
  roleFilter?: string,
): Promise<{ restart: boolean; settled?: ReadonlyMap<string, string>; runsDone?: ReadonlyMap<string, number> }> {
  const done = runRepoOrchestrator(repo, {
    pollMs: FAST_POLL_MS,
    once: true,
    roleFilter: roleFilter !== undefined ? [roleFilter] : undefined,
  });
  return withHangGuard(done, "once round did not exit on its own", ONCE_ROUND_HANG_GUARD_MS);
}

/** The idle-pi orchestrator prelude the e2e tests shared as a copy-pasted pair: install the
 * fake pi that prints TUMWATER_NOTHING_TO_DO forever and start a live orchestrator over it at
 * FAST_POLL_MS, returning both halves so the `restore()` in the test's finally and the `orch`
 * it drives cannot be wired to different runs. Tests whose pi must say something else use
 * fakePi/recordingFakePi plus startLiveOrchestrator directly, and tests that drive
 * runOrchestrator inline keep their own AbortController. */
export function startIdleOrchestrator(repo: string): {
  restore: () => void;
  orch: ReturnType<typeof startLiveOrchestrator>;
} {
  const restore = fakePiIdle();
  const orch = startLiveOrchestrator(repo, FAST_POLL_MS);
  return { restore, orch };
}

/** The shutdown tail every live-orchestrator test runs from its finally: put the fake pi's
 * PATH shim away (restore) and stop the orchestrator it drove — in that order, exactly as the
 * 45 copy-pasted `restore(); await orch.stop();` pairs ran, so the teardown contract (always
 * both halves, restore first, and the stop swallowing shutdown noise — startLiveOrchestrator)
 * lives in one place instead of drifting per file. `orch` is the start/startIdle return, so
 * the call sites cannot stop a different run than the one whose shim they restore. */
export async function stopOrchestrator(
  orch: ReturnType<typeof startLiveOrchestrator>,
  restore: () => void,
): Promise<void> {
  restore();
  await orch.stop();
}

/** Poll until `role`'s persisted runner state has completed at least `n` runs and is idle
 * (not mid-run) — the live-orchestrator e2e tests' shared "a run finished" gate, the
 * `waitFor(() => loadRunnerState(repo, role).runs >= n && !loadRunnerState(repo, role).running,
 * what)` idiom that recurred verbatim across the suite. Reads the state file fresh each
 * poll, exactly like the inline form; `ms` forwards to waitFor's deadline (default when
 * omitted). Tests that wait for the run to start but not finish, or that assert on the
 * state between the two conditions, keep their explicit waitFor calls. */
export async function awaitSettledRun(
  repo: string,
  role: string,
  n: number,
  what: string,
  ms?: number,
): Promise<void> {
  await waitFor(
    () => {
      const s = loadRunnerState(repo, role);
      return s.runs >= n && !s.running;
    },
    what,
    ms,
  );
}

/** The role's latest merge-queue settle event, or undefined while its merge is still queued.
 * Source-keyed (INV-F3): a merge event's `source` is the role whose change is merging, so another
 * role's settle never answers. It returns the role's latest settle, so a caller that could see an
 * earlier same-role settle must not mistake it for the current merge's. */
function mergeSettlement(repo: string, role: string): HarnessEvent | undefined {
  return readEvents(repo)
    .filter((e) => (e.type === "merge_done" || e.type === "merge_failed") && e.source === role)
    .at(-1);
}

/** Waits for `role`'s merge of a change to settle and returns the settle's terminal event — the
 * one seam the live-orchestrator tests hand off on (INV-F3). A role's run ends and releases its
 * permit before the merge it queued lands, and the merge's pin delete (for a landed change) and
 * runner-state save reach disk before `settleMergeOutcome` appends the `merge_done` /
 * `merge_failed` event — so a caller that waits on a ref- or state-shaped effect and then counts
 * merge events reads them short; that window is today's merge-queue flake. (The queue entry's drop
 * follows the event, so waiting on it is already past the settle.) Wait on the settle itself: this
 * polls the log for the role's latest `merge_done`/`merge_failed` event, so the hand-off costs one
 * poll interval and the assertions after it read a settled event log. Read the
 * event's `result` (the RunResult the merge reached — `"changed"` landed, `"aborted"` was
 * stopped, `"rejected"` failed the gate) and its `type` off the returned event, so an exact
 * count and a field pin come from one read. Pass `clock` (test/fakes/time.ts) to unit-test the
 * timeout without spending real time. */
export async function awaitMergeSettled(
  repo: string,
  role: string,
  what: string,
  ms = 90_000,
  clock?: WaitClock,
): Promise<HarnessEvent> {
  // waitFor answers void, so the settle it polled for is captured beside the predicate and
  // handed back — reaching the return means the predicate held, so the capture is set.
  let settle: HarnessEvent | undefined;
  await waitFor(
    () => {
      settle = mergeSettlement(repo, role);
      return settle !== undefined;
    },
    `the ${role} role's merge of ${what} to settle`,
    ms,
    clock,
  );
  assert.ok(settle !== undefined, "waitFor held the settle predicate, so the settle is set");
  return settle;
}

/** Drive the expected role's merge pin through the orchestrator's own merge pipeline
 * (merge-drain.ts). The pin is the change's whole waiting state — a changed fresh run pins its
 * commit and writes no queue file (part 3e/7), and leftover recovery adopts a leftover into the
 * same pin — so this driver resolves the role's pin by its merge ref, throws when the ref is
 * absent (there is nothing to drive), and runs the drain's one gate-then-merge task for it on a
 * one-permit semaphore. The task builds the pin-only entry from the commit's trailers. After the
 * task settles the driver checks the pin against the outcome — a retriable outcome (the engine's
 * RETRIABLE_MERGE_RESULTS) leaves the pin, a terminal one does not, except a review_error,
 * whose strike cap can turn it terminal and delete the pin — so a test's own pin assertions are
 * honest against it. An `aborted` merge is a shutdown, not a verdict, and the pin can survive it
 * either way, so the driver skips the check and the test asserts the pin directly. `signal`
 * stands in for harness shutdown (the orchestrator's stop signal). Returns the merge's outcome
 * as folded into `runner`'s state. */
export async function mergeHead(
  repo: string,
  runner: RoleRunner,
  config: TumwaterConfig,
  role: string,
  branch = "main",
  signal: AbortSignal = new AbortController().signal,
): Promise<RunResult> {
  assert.equal(runner.role, role, "the merge folds into its own role's runner");
  // The role's merge ref is the waiting state; a changed run or leftover recovery pins the
  // commit by it and writes no queue file, so a missing ref means there is nothing to drive.
  const sha = await refSha(repo, mergeRefName(role));
  if (!sha) throw new Error(`expected a pinned merge for ${role}`);
  const ctx: MergePipelineContext = {
    root: repo,
    mainBranch: branch,
    signal,
    semaphore: new Semaphore(1),
    runners: [runner],
    liveConfig: config,
    roleConfig: config,
    directorConfig: config,
    startHeld: () => false,
  };
  const pipeline = newMergePipeline();
  // The drain starts the expected role's one gate-then-merge task for its pin; awaiting the
  // slot settles it. It must have started exactly one.
  await drainMergeQueue(ctx, pipeline);
  const merge = pipeline.merge;
  if (!merge) throw new Error(`the drain started no merge for ${role}`);
  await merge.promise;
  // The settled task left the pin as the outcome says: merge_conflict and merge_blocked keep it
  // for the next attempt; changed, rejected and withdrawn delete it. A review_error keeps it
  // under the strike cap, while a strike-capped one is as final as a rejection and deletes it,
  // so either state is valid for that outcome. An `aborted` merge is a shutdown, not a verdict
  // about the change, so its pin survives for next-start recovery either way and the test
  // asserts it directly; the driver does not check it.
  const result = runner.state.lastResult;
  if (result === undefined) throw new Error(`the merge of ${role} recorded no result`);
  if (result !== "aborted") {
    const pinLeft = (await refSha(repo, mergeRefName(role)).catch(() => null)) !== null;
    const pinMayVanish = result === "review_error";
    if (!pinMayVanish && (RETRIABLE_MERGE_RESULTS.has(result) ? !pinLeft : pinLeft))
      throw new Error(`the merge of ${role} left its pin ${pinLeft ? "present" : "gone"}`);
  }
  return result;
}

/** A Redeployer whose effects are scripted: main is always stale and green, the compile succeeds
 * at once, and the swap only records itself — so the orchestrator's half of the contract (hold,
 * drain, abort, exit) is what these tests pin. `mainGreen` replaces the instant green verdict,
 * for a test that needs the hold to last until something happens and then lift. */
export function scriptedRedeployer(
  repo: string,
  opts: { drainMaxMs?: number; compileOk?: boolean; stale?: () => boolean; mainGreen?: () => Promise<boolean> } = {},
) {
  const swaps: string[] = [];
  const deps: RedeployDeps = {
    staleness: async () => ({ stale: opts.stale ? opts.stale() : true, aheadCommits: 4 }),
    mainGreen: opts.mainGreen ?? (async () => true),
    compile: async () => ({ ok: opts.compileOk ?? true, detail: opts.compileOk === false ? "tsc exited 2" : "" }),
    swap: (h) => {
      swaps.push(h);
    },
    bootProblem: async () => null,
    buildRed: async () => false,
  };
  // Events go to the repo's log exactly as cmdStart wires them, so the assertions below read the
  // same events.jsonl an operator would.
  const redeployer = new Redeployer(
    { sha: "0".repeat(40), builtAt: 1, root: "/proj" },
    true,
    deps,
    (e) => logEvent(repo, e),
    opts.drainMaxMs,
  );
  return { redeployer, swaps };
}

/** The file's eight scripted-redeploy orchestrator runs in one place: the AbortController
 * (armed with a hard self-abort deadline so a stalled drain cannot hang the suite — absent
 * when the test stops the run itself and no fixed deadline fits its waits) plus the
 * runOrchestrator call with this file's fixed seam values (config from disk, main, the fast
 * poll, the redeployer). `stop` ends the run in finally — aborting (a no-op once the run has
 * returned) and swallowing shutdown noise; the fake-pi restore stays at the call site, since
 * each test's script differs. */
export function startRedeployRun(
  repo: string,
  redeployer: Redeployer,
  opts: { timeoutMs?: number; handoffMergeWindowMs?: number } = {},
) {
  const controller = new AbortController();
  const timeout = opts.timeoutMs === undefined ? null : setTimeout(() => controller.abort(), opts.timeoutMs);
  const run = runRepoOrchestrator(repo, {
    signal: controller.signal,
    pollMs: FAST_POLL_MS,
    redeploy: redeployer,
    ...(opts.handoffMergeWindowMs ? { handoffMergeWindowMs: opts.handoffMergeWindowMs } : {}),
  });
  return {
    run,
    signal: controller.signal,
    async stop() {
      if (timeout !== null) clearTimeout(timeout);
      controller.abort();
      await run.catch(() => undefined);
    },
  };
}
