import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { eventsLogPath, accountPath, claudeAccountPath, statePath } from "../src/paths.js";
import { finalizeRun } from "../src/run/run-finalize.js";
import { branchHead } from "../src/git/git.js";
import { defaultConfig } from "../src/config/config.js";
import { freshRunnerState, zeroCounters } from "../src/runner/runner-state.js";
import { loadRunnerState } from "../src/runner/runner-state-load.js";
import { RunUsage } from "../src/run/run-usage.js";
import type { RunOutcome } from "../src/run/run-outcome.js";
import {
  CUT_OFF_RESUME_LIMIT,
  applyMergeOutcome,
  ERROR_STREAK_WARN,
  QUIET_KILL_RESUME_LIMIT,
} from "../src/run/run-apply.js";
import type { RunnerState } from "../src/runner/runner-state-types.js";
import { initializedRepo, mainSha, mergeWork } from "./fixtures/repo-fixtures.js";
import { eventsOfType, warningMessages } from "./fixtures/log-fixtures.js";
import { failRenameSyncOn } from "./helpers/fs-faults.js";
import { piRunResult } from "./fakes/fake-pi.js";

/** Run finalizeRun with the standard shape: an initialized repo, a fresh-ish role state
 * reserved for a run that started 50ms ago, and the project's default config. Tests override
 * only what they exercise. */
async function run(
  root: string,
  role: string,
  state: RunnerState,
  outcome: RunOutcome,
  opts: {
    runNumber?: number;
    usage?: RunUsage;
    recoveryFailure?: string;
    mainBranch?: string;
    startHead?: string | null;
  } = {},
): Promise<RunOutcome> {
  const runNumber = opts.runNumber ?? 1;
  const mainBranch = opts.mainBranch ?? "main";
  // The head the run started from: main's head now unless a test sets it, as runPhase does.
  const startHead = opts.startHead !== undefined ? opts.startHead : await branchHead(root, mainBranch);
  state.lastRunStartedAt = Date.now() - 50;
  state.running = true;
  return finalizeRun({
    root,
    role,
    mainBranch,
    config: defaultConfig(),
    state,
    outcome,
    runNumber,
    runStartedAt: state.lastRunStartedAt,
    startHead,
    usage: opts.usage ?? new RunUsage(),
    ...(opts.recoveryFailure !== undefined ? { recoveryFailure: opts.recoveryFailure } : {}),
  });
}

test("finalizeRun folds the outcome onto the state, persists it, and logs run_end", async () => {
  const root = await initializedRepo();
  const s = freshRunnerState("organize");
  const returned = await run(root, "organize", s, {
    result: "no_change",
    summary: "nothing to do",
  });
  assert.equal(returned.result, "no_change");
  // The state was folded and saved: the run is no longer running, the main head the
  // finalize read while the run was reserved is persisted, and the completed pair is set.
  const saved = loadRunnerState(root, "organize");
  assert.equal(saved.running, false);
  assert.notEqual(saved.lastMainHead, "");
  assert.equal(saved.lastResult, "no_change");
  assert.equal(saved.lastSummary, "nothing to do");
  assert.equal(saved.phase, undefined);
  // run_end carries the run's own span.
  const ends = eventsOfType(root, "run_end");
  assert.equal(ends.length, 1);
  const end = ends[0]!;
  assert.equal(end.source, "organize");
  assert.equal(end.result, "no_change");
  assert.equal(end.summary, "nothing to do");
  assert.equal(typeof end.durationMs, "number");
  assert.ok((end.durationMs as number) >= 50);
  // Zero usage rides on nothing: the fields are omitted, not zero.
  assert.equal(end.tokens, undefined);
  assert.equal(end.costUsd, undefined);
  // A non-cut-off finish logs no cutOff key.
  assert.equal(end.cutOff, undefined);
  // A finish without a self-check revert logs no selfCheckReverted key.
  assert.equal(end.selfCheckReverted, undefined);
});

test("finalizeRun rides a self-check revert on run_end", async () => {
  const root = await initializedRepo();
  const s = freshRunnerState("organize");
  await run(root, "organize", s, { result: "no_change", selfCheckReverted: true });
  const end = eventsOfType(root, "run_end")[0]!;
  assert.equal(end.selfCheckReverted, true);
});

test("finalizeRun rides a context cut-off on run_end", async () => {
  const root = await initializedRepo();
  const s = freshRunnerState("organize");
  await run(root, "organize", s, { result: "no_change", cutOff: true });
  const end = eventsOfType(root, "run_end")[0]!;
  assert.equal(end.cutOff, true);
});

test("finalizeRun rides kind and commit on run_end for a review outcome", async () => {
  // A post-merge review run (plans/review-as-run.md part 2a) names itself and the merged
  // commit it reviewed; authoring runs carry neither field, so their lines render unchanged.
  const root = await initializedRepo();
  const s = freshRunnerState("organize");
  const reviewed = "0123456789abcdef0123456789abcdef01234567";
  await run(root, "organize", s, { result: "no_change", reviewCommit: reviewed });
  const end = eventsOfType(root, "run_end")[0]!;
  assert.equal(end.kind, "review");
  assert.equal(end.commit, reviewed);
  await run(root, "organize", s, { result: "no_change" });
  const plain = eventsOfType(root, "run_end")[1]!;
  assert.equal(plain.kind, undefined);
  assert.equal(plain.commit, undefined);
});

test("a review outcome never ends the role's claim", async () => {
  // A `no_change` result releases a claim on an authoring run; a review run reviews a merged
  // commit, not the claim's entry, so however it ends the claim stands.
  const root = await initializedRepo();
  const s = freshRunnerState("organize");
  s.claim = { file: "PLANS.md", key: "Build the widget", title: "Build the widget", at: Date.now(), source: "assigned" };
  const reviewed = "0123456789abcdef0123456789abcdef01234567";
  await run(root, "organize", s, { result: "no_change", reviewCommit: reviewed });
  assert.ok(s.claim !== undefined, "the claim survives the review run");
  assert.equal(eventsOfType(root, "claim").length, 0);
});

test("a review outcome at the error-streak bar raises no warning — it folds no streaks", async () => {
  // The warn belongs to the outcome that did the incrementing; a review run folds no streaks
  // (run-apply.ts's review arm), so a crossing read at its end would describe the prior
  // authoring episode, not the review.
  const root = await initializedRepo();
  const s = freshRunnerState("organize");
  s.consecutiveErrors = ERROR_STREAK_WARN;
  const reviewed = "0123456789abcdef0123456789abcdef01234567";
  await run(root, "organize", s, { result: "error", reviewCommit: reviewed });
  assert.equal(eventsOfType(root, "warning").length, 0, "the crossing belongs to the authoring episode");
  assert.equal(s.consecutiveErrors, ERROR_STREAK_WARN, "the review outcome folds no streaks");
});

test("finalizeRun logs the run number it was handed, not a re-read of state.runs", async () => {
  const root = await initializedRepo();
  const s = freshRunnerState("organize");
  // resetCounters zeroes state.runs in place mid-run; finalize must still announce the
  // run number run_start announced (deps.runNumber), never the zeroed counter.
  Object.assign(s, zeroCounters(s));
  await run(root, "organize", s, { result: "no_change" }, { runNumber: 7 });
  assert.equal(eventsOfType(root, "run_end")[0]!.run, 7);
});

test("finalizeRun rides nonzero per-run usage on run_end", async () => {
  const root = await initializedRepo();
  const s = freshRunnerState("organize");
  s.generatedTokens = 4321;
  const usage = new RunUsage();
  usage.costUsd = 0.0125;
  await run(root, "organize", s, { result: "no_change" }, { usage });
  const end = eventsOfType(root, "run_end")[0]!;
  assert.equal(end.tokens, 4321);
  assert.equal(end.costUsd, 0.0125);
});

test("finalizeRun rides per-run prompt-token telemetry on run_end", async () => {
  const root = await initializedRepo();
  const s = freshRunnerState("organize");
  const usage = new RunUsage();
  usage.promptTokens = 1000;
  usage.cacheReadTokens = 800;
  usage.preEditPromptTokens = 250;
  await run(root, "organize", s, { result: "no_change" }, { usage });
  const end = eventsOfType(root, "run_end")[0]!;
  assert.equal(end.promptTokens, 1000);
  assert.equal(end.cacheReadTokens, 800);
  assert.equal(end.preEditPromptTokens, 250);
});

test("finalizeRun rides a run's compaction count on run_end and omits it when zero", async () => {
  // The count travels on the same event as the prompt-token telemetry, omitted when zero so a
  // compaction-free run — and every run_end written before this field existed — renders
  // byte-identically.
  const withCompactions = await initializedRepo();
  const s1 = freshRunnerState("organize");
  const usage1 = new RunUsage();
  usage1.compactions = 2;
  await run(withCompactions, "organize", s1, { result: "no_change" }, { usage: usage1 });
  assert.equal(eventsOfType(withCompactions, "run_end")[0]!.compactions, 2);

  const none = await initializedRepo();
  const s2 = freshRunnerState("organize");
  await run(none, "organize", s2, { result: "no_change" });
  const end = eventsOfType(none, "run_end")[0]!;
  assert.equal(end.compactions, undefined, "a compaction-free run carries no key at all");
});

test("finalizeRun rides the checkpoint-driven compaction share on run_end, omitted when zero", async () => {
  // The split travels beside the total and obeys the same omit-when-zero rule, so a run whose
  // compactions were all pi's own — and every run_end written before this field existed — renders
  // byte-identically. Omitting only the total while the split survived a zero would put a stray
  // `checkpointCompactions: 0` on every older-shaped event.
  const root = await initializedRepo();
  const s = freshRunnerState("organize");
  const usage = new RunUsage();
  usage.compactions = 3;
  usage.checkpointCompactions = 2;
  await run(root, "organize", s, { result: "no_change" }, { usage });
  const end = eventsOfType(root, "run_end")[0]!;
  assert.equal(end.compactions, 3, "the total keeps its field");
  assert.equal(end.checkpointCompactions, 2, "and the split rides beside it");

  const automatic = await initializedRepo();
  const s2 = freshRunnerState("organize");
  const usage2 = new RunUsage();
  usage2.compactions = 1;
  await run(automatic, "organize", s2, { result: "no_change" }, { usage: usage2 });
  const automaticEnd = eventsOfType(automatic, "run_end")[0]!;
  assert.equal(automaticEnd.compactions, 1, "an automatic-only run still logs its total");
  assert.equal(automaticEnd.checkpointCompactions, undefined, "and no split key at all");
});

test("finalizeRun rides a nonzero peak context on run_end", async () => {
  const root = await initializedRepo();
  const s = freshRunnerState("organize");
  s.peakContextTokens = 96_000;
  await run(root, "organize", s, { result: "no_change" });
  const end = eventsOfType(root, "run_end")[0]!;
  assert.equal(end.peakContextTokens, 96_000);
});

test("finalizeRun omits the peak context on run_end when the peak is 0", async () => {
  // A run that reported no context — and every run_end written by an older build — omits
  // the field, matching the existing generatedTokens/promptTokens omit-when-zero convention.
  const root = await initializedRepo();
  const s = freshRunnerState("organize");
  await run(root, "organize", s, { result: "no_change" });
  const end = eventsOfType(root, "run_end")[0]!;
  assert.equal(end.peakContextTokens, undefined);
});

test("finalizeRun rides the per-provider spend split on run_end", async () => {
  const root = await initializedRepo();
  const s = freshRunnerState("organize");
  const usage = new RunUsage();
  usage.fold(s, piRunResult({ costUsd: 0.25, billing: "api" }), true, "deepinfra");
  usage.fold(s, piRunResult({ costUsd: 2, billing: "subscription" }), true, "claude");
  await run(root, "organize", s, { result: "no_change" }, { usage });
  const end = eventsOfType(root, "run_end")[0]!;
  assert.deepEqual(end.providerCost, {
    deepinfra: { costUsd: 0.25, notionalCostUsd: 0 },
    claude: { costUsd: 0, notionalCostUsd: 2 },
  });
});

test("finalizeRun omits providerCost when the agent runs carried no provider", async () => {
  const root = await initializedRepo();
  const s = freshRunnerState("organize");
  const usage = new RunUsage();
  usage.fold(s, piRunResult({ costUsd: 0.25, billing: "api" })); // no provider
  await run(root, "organize", s, { result: "no_change" }, { usage });
  const end = eventsOfType(root, "run_end")[0]!;
  assert.equal(end.providerCost, undefined, "an empty provider split renders no field");
});

test("finalizeRun writes the reporting backend's own account file, not claude's", async () => {
  // A codex run (plans/codex-backend.md "Groundwork: the subscription account is per
  // backend", item 1) must not write its rate-window reading into claude's account file: the
  // fold lands in .tumwater/state/codex-account.json. A claude run keeps writing claude's.
  const codexRoot = await initializedRepo();
  const usage = new RunUsage();
  usage.fold(freshRunnerState("organize"), piRunResult({
    agent: "codex",
    billing: "subscription",
    rateWindows: [{ type: "five_hour", status: "allowed", utilization: 0.4 }],
  }));
  await run(codexRoot, "organize", freshRunnerState("organize"), { result: "no_change" }, { usage });
  assert.equal(fs.existsSync(accountPath(codexRoot, "codex")), true, "codex's account file is written");
  assert.equal(fs.existsSync(claudeAccountPath(codexRoot)), false, "claude's file is untouched");

  const claudeRoot = await initializedRepo();
  const claudeUsage = new RunUsage();
  claudeUsage.fold(freshRunnerState("organize"), piRunResult({
    agent: "claude",
    billing: "subscription",
    rateWindows: [{ type: "five_hour", status: "allowed", utilization: 0.4 }],
  }));
  await run(claudeRoot, "organize", freshRunnerState("organize"), { result: "no_change" }, { usage: claudeUsage });
  assert.equal(fs.existsSync(claudeAccountPath(claudeRoot)), true, "claude's account file is written as today");
  assert.equal(fs.existsSync(accountPath(claudeRoot, "codex")), false, "no codex file for a claude run");
});

test("a model-load failure stamps its pair beside the provider, so the hold can scope to the model", () => {
  // PLANS.md "One unavailable model pair stops only the roles on that pair", part 2/2:
  // fold already receives the run's pair (the one the run resolved); stamping it on the
  // backend-failure observation is what lets the team hold scope a model-load failure to
  // the model that failed to load rather than the whole provider. A run that ended on a
  // 429 stamps lastRateLimit, not lastBackendFailure, so the pair rides the backend stamp.
  const usage = new RunUsage();
  usage.fold(freshRunnerState("organize"), piRunResult({ ok: false, transientBackend: true, backendKind: "model-load" }), true, "omlx", "omlx/tiny");
  const stamp = usage.lastBackendFailure!;
  assert.equal(stamp.kind, "model-load");
  assert.equal(stamp.provider, "omlx", "the provider the run resolved");
  assert.equal(stamp.pair, "omlx/tiny", "the pair the run resolved — the model the hold scopes to");
  // A run that resolved no pair stamps none, so the observation falls back to the
  // conservative provider-wide scope.
  const noPair = new RunUsage();
  noPair.fold(freshRunnerState("organize"), piRunResult({ ok: false, transientBackend: true, backendKind: "model-load" }), true, "omlx");
  assert.equal(noPair.lastBackendFailure!.pair, undefined, "no pair on a run that resolved none");
});

test("finalizeRun warns once at the error-streak crossing and re-arms after a healthy run", async () => {
  const root = await initializedRepo();
  const s = freshRunnerState("organize");
  const error = (n: number): RunOutcome => ({ result: "error", summary: `fail ${n}`, error: `boom ${n}` });
  for (let n = 1; n < ERROR_STREAK_WARN; n++) {
    await run(root, "organize", s, error(n));
    assert.equal(eventsOfType(root, "warning").length, 0, `no warning at streak ${n}`);
  }
  // The crossing: streak === ERROR_STREAK_WARN exactly once per episode, naming lastError.
  await run(root, "organize", s, error(ERROR_STREAK_WARN));
  const warnings = eventsOfType(root, "warning");
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0]!.source, "organize");
  assert.match(warnings[0]!.message as string, /^3 runs failed in a row: boom 3$/);
  // Past the crossing the streak keeps counting without re-warning.
  await run(root, "organize", s, error(ERROR_STREAK_WARN + 1));
  assert.equal(eventsOfType(root, "warning").length, 1);
  // A healthy run resets the streak, re-arming the episode.
  await run(root, "organize", s, { result: "no_change" });
  await run(root, "organize", s, error(1));
  await run(root, "organize", s, error(2));
  await run(root, "organize", s, error(3));
  assert.equal(eventsOfType(root, "warning").length, 2);
});

test("a queued run preserving the streak at the bar does not re-warn — the merge resolves the episode", async () => {
  // BUGS.md 2026-09-30: with review rejections feeding the streak, an authoring run ends
  // `queued` while the streak stands at the bar — the old `=== ERROR_STREAK_WARN` gate would
  // re-warn on every such run's end. The warn belongs to the outcome that did the
  // incrementing; the rejection's own crossing warns from the merge side
  // (writeMergeOutcome, pinned in the merge-slot tests).
  const root = await initializedRepo();
  const s = freshRunnerState("organize");
  const error = (n: number): RunOutcome => ({ result: "error", summary: `fail ${n}`, error: `boom ${n}` });
  await run(root, "organize", s, error(1));
  await run(root, "organize", s, error(2));
  await run(root, "organize", s, error(3));
  assert.equal(eventsOfType(root, "warning").length, 1);
  // The authoring run succeeds and enqueues: the streak stands preserved at the bar, and the
  // queued run's end must not re-warn on it.
  await run(root, "organize", s, { result: "queued", commit: "a".repeat(40) });
  assert.equal(s.consecutiveErrors, ERROR_STREAK_WARN, "the queued run preserves the streak");
  assert.equal(eventsOfType(root, "warning").length, 1, "no re-warn from the preserved streak");
  // The merge rejects: the streak climbs past the bar, still one episode, one warning.
  applyMergeOutcome(s, "rejected", { sha: "a".repeat(40), summary: "x" });
  assert.equal(s.consecutiveErrors, ERROR_STREAK_WARN + 1);
  assert.equal(eventsOfType(root, "warning").length, 1);
  // A merged change ends the episode (the merge is its clean verdict); the next one
  // re-arms from scratch and warns again at its own crossing.
  applyMergeOutcome(s, "changed", { sha: "b".repeat(40), summary: "y" });
  assert.equal(s.consecutiveErrors, 0);
  await run(root, "organize", s, error(1));
  await run(root, "organize", s, error(2));
  await run(root, "organize", s, error(3));
  assert.equal(eventsOfType(root, "warning").length, 2, "the next episode warns again");
});

test("finalizeRun warns once at the quiet-kill streak crossing", async () => {
  const root = await initializedRepo();
  const s = freshRunnerState("organize");
  const killed = (n: number): RunOutcome => ({ result: "quiet_killed", summary: `kill ${n}` });
  for (let n = 1; n < QUIET_KILL_RESUME_LIMIT; n++) {
    await run(root, "organize", s, killed(n));
    assert.equal(eventsOfType(root, "warning").length, 0, `no warning at streak ${n}`);
  }
  await run(root, "organize", s, killed(QUIET_KILL_RESUME_LIMIT));
  const warnings = eventsOfType(root, "warning");
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0]!.message as string, "3 consecutive stalls (no progress): unknown hang");
  // Past the crossing: no re-warning while the episode continues.
  await run(root, "organize", s, killed(QUIET_KILL_RESUME_LIMIT + 1));
  assert.equal(eventsOfType(root, "warning").length, 1);
});

test("finalizeRun warns once at the cut-off streak crossing", async () => {
  const root = await initializedRepo();
  const s = freshRunnerState("organize");
  const cutOff = (n: number): RunOutcome => ({ result: "no_change", cutOff: true, summary: `cut ${n}` });
  for (let n = 1; n < CUT_OFF_RESUME_LIMIT; n++) {
    await run(root, "organize", s, cutOff(n));
    assert.equal(eventsOfType(root, "warning").length, 0, `no warning at streak ${n}`);
  }
  await run(root, "organize", s, cutOff(CUT_OFF_RESUME_LIMIT));
  const warnings = eventsOfType(root, "warning");
  assert.equal(warnings.length, 1);
  assert.equal(
    warnings[0]!.message as string,
    "3 consecutive runs cut off at the context ceiling; give the role a smaller task or a longer context window",
  );
  // Past the crossing: no re-warning while the episode continues.
  await run(root, "organize", s, cutOff(CUT_OFF_RESUME_LIMIT + 1));
  assert.equal(eventsOfType(root, "warning").length, 1);
  // A healthy run resets the streak, and a fresh three-cut-off episode warns again.
  await run(root, "organize", s, { result: "changed", summary: "x" });
  assert.equal(eventsOfType(root, "warning").length, 1);
  for (let n = 1; n <= CUT_OFF_RESUME_LIMIT; n++) {
    await run(root, "organize", s, cutOff(n));
  }
  const again = eventsOfType(root, "warning");
  assert.equal(again.length, 2);
  assert.equal(
    again[1]!.message as string,
    "3 consecutive runs cut off at the context ceiling; give the role a smaller task or a longer context window",
  );
  // A run without cutOff never produces the warning even when the streak would otherwise sit.
  await run(root, "organize", s, { result: "no_change", summary: "plain" });
  assert.equal(eventsOfType(root, "warning").length, 2);
});

test("a leftover recovery failure feeds the error streak but never rides the run's run_end", async () => {
  const root = await initializedRepo();
  const s = freshRunnerState("organize");
  // The run itself ends `queued`; the re-queued pin's merge failure rides recoveryFailure.
  await run(root, "organize", s, { result: "queued", summary: "retried the pin" }, {
    recoveryFailure: "review gate errored",
  });
  const end = eventsOfType(root, "run_end")[0]!;
  // The failure must not latch onto lastError: runOnce cleared it so run_end carries no
  // foreign error, yet the streak still counts the failure.
  assert.equal(end.error, undefined);
  assert.equal(end.result, "queued");
  const saved = loadRunnerState(root, "organize");
  assert.equal(saved.consecutiveErrors, 1);
  // And the episode's warning, when the streak crosses, names the recovery failure.
  await run(root, "organize", s, { result: "queued" }, { recoveryFailure: "review gate errored" });
  await run(root, "organize", s, { result: "queued" }, { recoveryFailure: "review gate errored" });
  const warnings = eventsOfType(root, "warning");
  assert.equal(warnings.length, 1);
  assert.match(warnings[0]!.message as string, /3 runs failed in a row: review gate errored$/);
});

test("finalizeRun restores a mid-run wake instead of making it wait out the interval", async () => {
  const root = await initializedRepo();
  // Control: no mid-run wake — the outcome schedules the next run an interval out.
  const plain = freshRunnerState("organize");
  await run(root, "organize", plain, { result: "no_change" });
  assert.ok(plain.nextRunAt > Date.now(), "a plain run schedules an interval out");
  // A wake consumed while the run ran stamped wokenAt past the run's start; the outcome
  // schedule overwrote it, so finalize must re-apply the demand: next run now, no backoff.
  const woken = freshRunnerState("organize");
  // A minute ahead, so it reads as stamped after lastRunStartedAt (run() sets that to now-50)
  // however long the host stalls between the two reads.
  woken.wokenAt = Date.now() + 60_000;
  await run(root, "organize", woken, { result: "no_change" });
  const after = Date.now();
  assert.equal(woken.backoffSeconds, 0);
  // The restore stamps nextRunAt at its own now, floored just past the end-save's stamp (a
  // same-millisecond tie would swallow the demand) — never an interval out: that is the
  // silent-wait the restore exists to prevent. Bounded by a read taken after the run, not by
  // the end stamp: a stall of over a millisecond between the end-save and the restore is
  // ordinary under load (BUGS.md 2026-09-30).
  assert.ok(woken.nextRunAt > (woken.lastRunEndedAt ?? 0), "the wake reads newer than the run's end");
  assert.ok(woken.nextRunAt <= after + 1, "the wake was restored to now");
  // The restored wake persists with the state.
  assert.equal(loadRunnerState(root, "organize").nextRunAt, woken.nextRunAt);
});

test("finalizeRun keeps the previous main head when main's head cannot be resolved", async () => {
  // The contract the ?? fallback encodes: branchHead returning null (a branch name that
  // resolves nowhere) must NOT wake the role on "main moved" to nowhere — the previous head
  // stands. Driven with a mainBranch that resolves to nothing.
  const root = await initializedRepo();
  const s = freshRunnerState("organize");
  s.lastMainHead = "0123456789abcdef0123456789abcdef01234567";
  await run(root, "organize", s, { result: "no_change", summary: "nothing to do" }, {
    mainBranch: "no-such-branch",
  });
  assert.equal(loadRunnerState(root, "organize").lastMainHead, "0123456789abcdef0123456789abcdef01234567",
    "the unresolvable head must not overwrite the previous one");
  // The run still ended normally — the missing head is not an error.
  assert.equal(eventsOfType(root, "run_end").length, 1);
});

test("a work merge that lands while a no-change run is in flight is not folded into the head", async () => {
  // The race: the run starts on H0, a work merge lands on main after the agent exits, and
  // finalize runs. The head must stay H0, so the next poll sees "main moved" and does not defer
  // the role as no-work. Before the fix, finalize read the head and recorded the merge.
  const root = await initializedRepo();
  const startHead = mainSha(root);
  const s = freshRunnerState("organize");
  mergeWork(root);
  const mergedHead = mainSha(root);
  assert.notEqual(mergedHead, startHead);
  await run(root, "organize", s, { result: "no_change" }, { startHead });
  const saved = loadRunnerState(root, "organize");
  assert.equal(saved.lastMainHead, startHead, "the run's start head, not the merge that landed mid-run");
  assert.notEqual(saved.lastMainHead, mergedHead);
});

test("a changed run records the head its own merge left main at, not its start head", async () => {
  // A run that merged moved main itself: recording its start head would wake it on its own
  // merge, so the head read at finalize (after its merge) is the one that stands.
  const root = await initializedRepo();
  const startHead = mainSha(root);
  const s = freshRunnerState("organize");
  mergeWork(root);
  const mergedHead = mainSha(root);
  await run(root, "organize", s, { result: "changed" }, { startHead });
  assert.equal(loadRunnerState(root, "organize").lastMainHead, mergedHead);
});

test("a refused run whose note did not merge keeps its start head when work lands mid-run", async () => {
  // Not every refused run moves main: a refusal with no markdown note (or whose note merge
  // failed) leaves main alone. It must record its start head, exactly as a no-change run does,
  // or a work merge that landed while it ran is folded in and its wake is lost.
  const root = await initializedRepo();
  const startHead = mainSha(root);
  const s = freshRunnerState("organize");
  mergeWork(root);
  const mergedHead = mainSha(root);
  await run(root, "organize", s, { result: "refused", summary: "no note" }, { startHead });
  const saved = loadRunnerState(root, "organize");
  assert.equal(saved.lastMainHead, startHead, "a refusal that merged nothing keeps the run's start head");
  assert.notEqual(saved.lastMainHead, mergedHead);
});

test("a refused run whose own note merged records the head its merge left main at", async () => {
  // A refusal whose objection note merged did move main itself: as for a changed run, recording
  // its start head would wake it on its own note merge.
  const root = await initializedRepo();
  const startHead = mainSha(root);
  const s = freshRunnerState("organize");
  mergeWork(root);
  const mergedHead = mainSha(root);
  await run(root, "organize", s, { result: "refused", summary: "note", mainMoved: true }, { startHead });
  assert.equal(loadRunnerState(root, "organize").lastMainHead, mergedHead);
});

test("the error-streak warning falls back to 'unknown error' when no cause is recorded", async () => {
  // An error outcome whose own error field is empty (and no leftover recovery failure riding
  // it): the crossing warning still fires, naming the fallback rather than printing blank.
  const root = await initializedRepo();
  const s = freshRunnerState("organize");
  for (let n = 1; n <= ERROR_STREAK_WARN; n++)
    await run(root, "organize", s, { result: "error", summary: `fail ${n}` });
  const warnings = eventsOfType(root, "warning");
  assert.equal(warnings.length, 1);
  assert.match(warnings[0]!.message as string, /^3 runs failed in a row: unknown error$/);
});

test("the quiet-kill warning names the recorded error when the crossing run carries one", async () => {
  // The quiet-kill message prefers the state's lastError (folded from this run's outcome)
  // over the 'unknown hang' fallback: a kill whose outcome says why reports that reason.
  const root = await initializedRepo();
  const s = freshRunnerState("organize");
  const killed = (n: number): RunOutcome => ({ result: "quiet_killed", summary: `kill ${n}` });
  await run(root, "organize", s, killed(1));
  await run(root, "organize", s, killed(2));
  await run(root, "organize", s, { ...killed(3), error: "watchdog killed the session" });
  const warnings = eventsOfType(root, "warning");
  assert.equal(warnings.length, 1);
  assert.match(
    warnings[0]!.message as string,
    /^3 consecutive stalls \(no progress\): watchdog killed the session$/,
  );
});

test("a cut-off outcome keeps resumePending's delay against a mid-run wake", async () => {
  const root = await initializedRepo();
  const s = freshRunnerState("organize");
  s.wokenAt = Date.now() + 1;
  await run(root, "organize", s, { result: "no_change", cutOff: true });
  // restoreMidRunWake deliberately does not restore under resumePending: the next run waits
  // one interval from the compacted context, so nextRunAt stays an interval out.
  assert.ok(s.nextRunAt > Date.now());
});

test("a claim is released on a terminal result and kept while the change merges", async () => {
  const root = await initializedRepo();
  const claim = {
    file: "PLANS.md" as const,
    key: "plan a",
    title: "Plan A",
    at: Date.now(),
    source: "assigned" as const,
  };
  // no_change: the run produced nothing, so the instance drops the entry.
  const s = freshRunnerState("feature-2");
  s.claim = { ...claim };
  await run(root, "feature-2", s, { result: "no_change", summary: "nothing" });
  assert.equal(s.claim, undefined);
  const released = eventsOfType(root, "claim");
  assert.equal(released.length, 1);
  assert.equal(released[0]!.action, "released");

  // queued: the change is in flight, so the claim is held for the merge.
  const held = freshRunnerState("feature-2");
  held.claim = { ...claim };
  await run(root, "feature-2", held, { result: "queued", summary: "did it" });
  assert.equal(held.claim?.key, "plan a");
});

test("an unwritable events feed cannot reject finalizeRun — the outcome still folds and saves", async () => {
  const root = await initializedRepo();
  // A directory where events.jsonl belongs makes every append throw EISDIR while the state
  // file still writes. The run's post-run events are bookkeeping, not its result: a throw
  // from one must not turn a completed run into a rejected one, and must not skip the save
  // that persists the claim release and the next-run schedule (every raw logEvent/warnEvent
  // here ran after an irreversible fold).
  const feed = eventsLogPath(root);
  fs.rmSync(feed, { recursive: true, force: true });
  fs.mkdirSync(feed, { recursive: true });

  const claim = {
    file: "PLANS.md" as const,
    key: "plan a",
    title: "Plan A",
    at: Date.now(),
    source: "assigned" as const,
  };
  const s = freshRunnerState("feature-2");
  s.claim = { ...claim };
  // This run reaches the claim-release event and then the run_end event; both must survive.
  const returned = await run(root, "feature-2", s, { result: "no_change", summary: "nothing" });
  assert.equal(returned.result, "no_change");
  assert.equal(s.claim, undefined, "the claim release happened despite the unwritable feed");
  const saved = loadRunnerState(root, "feature-2");
  assert.equal(saved.running, false, "the end-of-run save still ran");
  assert.equal(saved.lastResult, "no_change");
  assert.equal(saved.claim, undefined, "the release was persisted, not lost to the feed failure");
});

test("a failed role-state save cannot reject finalizeRun — run_end still logs and the run warns", async () => {
  const root = await initializedRepo();
  const s = freshRunnerState("feature-2");
  const undo = failRenameSyncOn(statePath(root, "feature-2"), "EACCES fake");
  let returned: RunOutcome;
  try {
    returned = await run(root, "feature-2", s, { result: "queued", summary: "queued it" });
  } finally {
    undo();
  }
  assert.equal(returned.result, "queued");
  assert.equal(s.running, false, "the fold happened in memory");
  const ends = eventsOfType(root, "run_end");
  assert.equal(ends.length, 1);
  assert.equal(ends[0]?.result, "queued");
  const warnings = warningMessages(root).filter((m) => m.includes("could not save the role's state: EACCES fake"));
  assert.equal(warnings.length, 1);
});
