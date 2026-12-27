import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { stageRunMerge } from "../src/run/run-stage.js";
import { stageCheckFindings } from "../src/stage/stage-check.js";
import { assembleRunPrompt } from "../src/run/run-prompt.js";
import { commitIn, initializedRepo, initializedWorktree, pinOffMain, sh, twoPlansDoc } from "./fixtures/repo-fixtures.js";
import { unwritableEvents } from "./fixtures/log-fixtures.js";
import { ensureWorktree } from "../src/git/worktree.js";
import { freshRunnerState } from "../src/runner/runner-state.js";
import { defaultConfig } from "../src/config/config.js";
import { readQaCoverage } from "../src/observer/qa-coverage.js";
import { readRemoteCi } from "../src/observer/remote-ci.js";
import { readFeedbackFilings } from "../src/observer/feedback-filings.js";
import { qaCoveragePath, feedbackFilingsPath, remoteCiPath } from "../src/paths.js";
import { failRenameSyncOn } from "./helpers/fs-faults.js";
import { queueDepth } from "../src/merge/merge-queue.js";
import { claimOf, priorReviewOf, revisionRoundOf } from "../src/run/commit-message.js";
import { setRef, refSha } from "../src/git/git.js";
import { mergeRefName } from "../src/paths.js";
import type { RunOutcome } from "../src/run/run-outcome.js";
import type { PiRunResult } from "../src/pi/pi-run-result.js";
import type { StagedDescription } from "../src/prompt/gate-prompts.js";
import type { RunnerState } from "../src/runner/runner-state-types.js";
import type { TumwaterConfig } from "../src/config/config-schema.js";
import type { FiledResult, FlowResult, RemoteResult } from "../src/verdict/reply-contract.js";
import { truncate } from "../src/text/text.js";
import { readEvents } from "../src/events/event-read.js";
import { readRevertRecords } from "../src/run/self-check-reverts.js";
import { piRunResult } from "./fakes/fake-pi.js";

/** A fresh initialized repo plus the improve role's worktree with one changed file — the
 * staged change stageRunMerge commits in these tests. */
async function setup(): Promise<{ root: string; wt: string }> {
  const { root, wt } = await initializedWorktree();
  fs.writeFileSync(path.join(wt, "feature.ts"), "export const feature = true;\n");
  return { root, wt };
}

/** A successful pi run result; tests override only what they exercise. */
function okPi(over: Partial<PiRunResult> = {}): PiRunResult {
  return piRunResult({ turns: 3, ...over });
}

interface CtxOverrides {
  config?: (config: TumwaterConfig) => void;
  runTurns?: number;
  piStartedAt?: number;
  userPrompt?: string | null;
  revisionRound?: number;
  modelLine?: string;
  mainBranch?: string;
  /** The role id the stage runs as; defaults to the improve role. */
  role?: string;
  finalText?: string;
  flow?: FlowResult | null;
  filed?: FiledResult | null;
  remote?: RemoteResult | null;
  followUp?: PiRunResult | null;
  /** When true, requestSummary commits every change in the worktree before it replies. */
  followUpCommits?: boolean;
  /** Successive stageCheck results; the last one repeats. Defaults to a clean check. */
  stageChecks?: string[][];
  stageFix?: PiRunResult | null;
  /** When true, requestStageFix deletes the run's only changed file, so the fix-up leaves a
   * clean worktree. */
  stageFixDrops?: boolean;
  /** When true, requestStageFix makes the worktree's index unreadable, so the harness's next git
   * call there fails, as every spawn did in the 2026-10-21 process-table wedge. */
  stageFixBreaksGit?: boolean;
  /** When true, stageCheck runs the real stageCheckFindings (which stages the change and
   * restores the index) instead of returning canned findings. */
  realStageCheck?: boolean;
  pinResult?: boolean;
  abortedOutcome?: RunOutcome;
}

interface CtxCalls {
  warnings: string[];
  summaryRequests: string[];
  summaryOverLengths: (number | undefined)[];
  stageChecks: string[];
  stageFixRequests: { wt: string; findings: string[]; change?: StagedDescription }[];
  pins: { wt: string; sha: string }[];
  abortedFinalized: number;
}

/** A RunStageContext for role "improve" over `state`, recording every callback call and
 * defaulting to: no follow-up, pins succeed, friction thresholds unreachable. */
function makeCtx(
  root: string,
  wt: string,
  state: RunnerState,
  over: CtxOverrides = {},
): { ctx: ReturnType<typeof buildCtx>; calls: CtxCalls } {
  const calls: CtxCalls = {
    warnings: [],
    summaryRequests: [],
    summaryOverLengths: [],
    stageChecks: [],
    stageFixRequests: [],
    pins: [],
    abortedFinalized: 0,
  };
  const config = defaultConfig();
  config.thrashTurns = 100;
  config.thrashMinutes = 1_000;
  if (over.config) over.config(config);
  const ctx = buildCtx(root, wt, state, config, calls, over);
  return { ctx, calls };
}

function buildCtx(
  root: string,
  wt: string,
  state: RunnerState,
  config: TumwaterConfig,
  calls: CtxCalls,
  over: CtxOverrides,
) {
  return {
    root,
    role: over.role ?? "improve",
    state,
    config,
    runTurns: over.runTurns ?? 4,
    userPrompt: over.userPrompt ?? null,
    revisionRound: over.revisionRound,
    modelLine: over.modelLine,
    mainBranch: over.mainBranch ?? "main",
    wt,
    finalText: over.finalText ?? "",
    piStartedAt: over.piStartedAt ?? Date.now(),
    flow: over.flow ?? null,
    filed: over.filed ?? null,
    remote: over.remote ?? null,
    warn: (message: string) => calls.warnings.push(message),
    requestSummary: async (requestWt: string, overLength?: number) => {
      calls.summaryRequests.push(requestWt);
      calls.summaryOverLengths.push(overLength);
      if (over.followUpCommits) {
        sh(requestWt, "git", "add", "-A");
        sh(requestWt, "git", "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "pi commit");
      }
      return over.followUp ?? null;
    },
    stageCheck: async (checkWt: string) => {
      calls.stageChecks.push(checkWt);
      if (over.realStageCheck) {
        return stageCheckFindings(checkWt, "main", "feature");
      }
      const results = over.stageChecks ?? [[]];
      const result = results[Math.min(calls.stageChecks.length - 1, results.length - 1)] ?? [];
      return result;
    },
    requestStageFix: async (fixWt: string, findings: string[], change: StagedDescription) => {
      calls.stageFixRequests.push({ wt: fixWt, findings, change });
      if (over.stageFixDrops) {
        fs.rmSync(path.join(fixWt, "feature.ts"), { force: true });
      }
      if (over.stageFixBreaksGit) fs.chmodSync(path.join(sh(fixWt, "git", "rev-parse", "--absolute-git-dir"), "index"), 0);
      return over.stageFix ?? null;
    },
    pinAndReset: async (pinWt: string, sha: string) => {
      calls.pins.push({ wt: pinWt, sha });
      return over.pinResult ?? true;
    },
    finishAbortedRun: async () => {
      calls.abortedFinalized++;
      return over.abortedOutcome ?? { result: "aborted", summary: "aborted by the user" };
    },
  };
}

const STAGE_PLANS = twoPlansDoc();

test("an unassigned run that moves a plan records a staged claim", async () => {
  const root = await initializedRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), STAGE_PLANS);
  commitIn(root, "plans");
  const wt = await ensureWorktree(root, "improve", "main");
  // The run implements Alpha and moves it into Done, and leaves its code change too.
  const moved = STAGE_PLANS.replace(/### Alpha[^\n]*\n\nBody\.\n\n/, "").replace(
    "## Done",
    "## Done\n\n### Alpha (planned 2026-01-01 by operator; done 2026-01-02 by improve)",
  );
  fs.writeFileSync(path.join(wt, "PLANS.md"), moved);
  fs.writeFileSync(path.join(wt, "feature.ts"), "export const feature = true;\n");
  const state = freshRunnerState("feature-2");
  const { ctx } = makeCtx(root, wt, state, {
    role: "feature-2",
    mainBranch: "main",
    config: (c) => {
      (c.roles as Record<string, { enabled?: boolean; instances?: number }>).feature = {
        enabled: true,
        instances: 2,
      };
    },
    finalText: "Done.\nSUMMARY: implement alpha\nVERIFIED: npm test\n",
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  assert.equal(state.claim?.source, "staged");
  assert.equal(state.claim?.key, "alpha");
  assert.equal(state.claim?.file, "PLANS.md");
});

test("an unassigned run still records its staged claim when the events feed is unwritable", async () => {
  const root = await initializedRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), STAGE_PLANS);
  commitIn(root, "plans");
  const wt = await ensureWorktree(root, "improve", "main");
  const moved = STAGE_PLANS.replace(/### Alpha[^\n]*\n\nBody\.\n\n/, "").replace(
    "## Done",
    "## Done\n\n### Alpha (planned 2026-01-01 by operator; done 2026-01-02 by improve)",
  );
  fs.writeFileSync(path.join(wt, "PLANS.md"), moved);
  fs.writeFileSync(path.join(wt, "feature.ts"), "export const feature = true;\n");
  const state = freshRunnerState("feature-2");
  const { ctx } = makeCtx(root, wt, state, {
    role: "feature-2",
    mainBranch: "main",
    config: (c) => {
      (c.roles as Record<string, { enabled?: boolean; instances?: number }>).feature = {
        enabled: true,
        instances: 2,
      };
    },
    finalText: "Done.\nSUMMARY: implement alpha\nVERIFIED: npm test\n",
  });
  // Put a directory where the append-only events log belongs: the claim event throws EISDIR
  // while every other file under the root still writes.
  unwritableEvents(root);

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  assert.equal(state.claim?.key, "alpha", "the claim is assigned despite the unwritable feed");
});

// A single-runner base has no sibling to hold the entry from, so its unassigned run stages
// no claim — and the next run's prompt is the same as before claims existed (part 4/7's
// "Single runner: prompts and scheduling are unchanged").
test("a bare feature run that moves a plan stages no claim and leaves the next prompt unchanged", async () => {
  const root = await initializedRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), STAGE_PLANS);
  commitIn(root, "plans");
  const wt = await ensureWorktree(root, "feature", "main");
  const moved = STAGE_PLANS.replace(/### Alpha[^\n]*\n\nBody\.\n\n/, "").replace(
    "## Done",
    "## Done\n\n### Alpha (planned 2026-01-01 by operator; done 2026-01-02 by feature)",
  );
  fs.writeFileSync(path.join(wt, "PLANS.md"), moved);
  fs.writeFileSync(path.join(wt, "feature.ts"), "export const feature = true;\n");
  const state = freshRunnerState("feature");
  const { ctx } = makeCtx(root, wt, state, {
    role: "feature",
    mainBranch: "main",
    // Pinned to one instance: stagedMovedEntries only runs for a base with configuredInstances
    // above 1, so at the shipped default this base WOULD take a claim — this test is the
    // single-runner half of that rule.
    config: (c) => {
      c.roles.feature!.instances = 1;
    },
    finalText: "Done.\nSUMMARY: implement alpha\nVERIFIED: npm test\n",
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  assert.equal(state.claim, undefined, "a single-runner base is never assigned a claim");
  const next = assembleRunPrompt({ root, config: defaultConfig(), role: "feature", state });
  assert.ok(next);
  assert.doesNotMatch(next.prompt, /<assigned-entry>/, "the next prompt carries no assignment note");
});

test("a run's finished plan is archived in its own commit: PLANS-DONE.md gains it, PLANS.md keeps open work", async () => {
  // plans/backlog-archive.md: the commit-time sweep runs right before the commit, so the commit
  // the review and the merge see carries the archived form.
  const root = await initializedRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), STAGE_PLANS);
  commitIn(root, "plans");
  const wt = await ensureWorktree(root, "feature", "main");
  const moved = STAGE_PLANS.replace(/### Alpha[^\n]*\n\nBody\.\n\n/, "").replace(
    "## Done",
    "## Done\n\n### Alpha (planned 2026-01-01 by operator; done 2026-01-02 by feature)",
  );
  fs.writeFileSync(path.join(wt, "PLANS.md"), moved);
  fs.writeFileSync(path.join(wt, "feature.ts"), "export const feature = true;\n");
  const { ctx } = makeCtx(root, wt, freshRunnerState("feature"), {
    role: "feature",
    mainBranch: "main",
    finalText: "Done.\nSUMMARY: implement alpha\nVERIFIED: npm test\n",
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  const plans = sh(wt, "git", "show", `${outcome.commit}:PLANS.md`);
  assert.doesNotMatch(plans, /### Alpha/, "the live file holds only open work");
  assert.match(plans, /## Done$/, "the live file keeps its finished heading");
  assert.match(sh(wt, "git", "show", `${outcome.commit}:PLANS-DONE.md`), /## Done\n\n### Alpha \(planned 2026-01-01 by operator; done 2026-01-02 by feature\)/);
});

test("an assigned run that moves a different plan gets a stage-check finding", async () => {
  const root = await initializedRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), STAGE_PLANS);
  commitIn(root, "plans");
  const wt = await ensureWorktree(root, "feature-2", "main");
  // The run was assigned Alpha but moved Beta out of Planned instead.
  const moved = STAGE_PLANS.replace(/### Beta[^\n]*\n\nBody\.\n\n/, "").replace(
    "## Done",
    "## Done\n\n### Beta (planned 2026-01-01 by operator; done 2026-01-02 by feature-2)",
  );
  fs.writeFileSync(path.join(wt, "PLANS.md"), moved);
  fs.writeFileSync(path.join(wt, "feature.ts"), "export const feature = true;\n");
  const state = freshRunnerState("feature-2");
  state.claim = {
    file: "PLANS.md",
    key: "alpha",
    title: "Alpha (planned 2026-01-01 by operator)",
    at: Date.now(),
    source: "assigned",
  };
  const { ctx, calls } = makeCtx(root, wt, state, {
    role: "feature-2",
    mainBranch: "main",
    config: (c) => {
      (c.roles as Record<string, { enabled?: boolean; instances?: number }>).feature = {
        enabled: true,
        instances: 2,
      };
    },
    finalText: "Done.\nSUMMARY: implement\nVERIFIED: npm test\n",
  });

  await stageRunMerge(ctx);

  assert.equal(calls.stageFixRequests.length, 1, "the move costs one fix-up turn");
  assert.match(calls.stageFixRequests[0]!.findings.join("\n"), /moved a different one/);
});

/** A feature-2 worktree over STAGE_PLANS whose uncommitted change moved `names` into Done and
 * wrote feature.ts — the shape of an unassigned primary's run at staging. */
async function movedPlansRun(names: string[]): Promise<{ root: string; wt: string }> {
  const root = await initializedRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), STAGE_PLANS);
  commitIn(root, "plans");
  const wt = await ensureWorktree(root, "feature-2", "main");
  let doc = STAGE_PLANS;
  for (const name of names) {
    doc = doc
      .replace(new RegExp(`### ${name}[^\\n]*\\n\\nBody\\.\\n\\n`), "")
      .replace("## Done", `## Done\n\n### ${name} (planned 2026-01-01 by operator; done 2026-01-02 by feature-2)`);
  }
  fs.writeFileSync(path.join(wt, "PLANS.md"), doc);
  fs.writeFileSync(path.join(wt, "feature.ts"), "export const feature = true;\n");
  return { root, wt };
}

const twoFeatureInstances = (c: TumwaterConfig): void => {
  (c.roles as Record<string, { enabled?: boolean; instances?: number }>).feature = { enabled: true, instances: 2 };
};

// BUGS.md 2026-10-12: an unassigned primary re-authored the entries its siblings held (24 of 29
// staged claims). The held titles ride its prompt; staging is the deterministic backstop.
test("an unassigned run that moves a plan a sibling holds gets a finding, not a second claim", async () => {
  const { root, wt } = await movedPlansRun(["Alpha"]);
  const state = freshRunnerState("feature-2");
  state.heldElsewhere = ["Alpha (planned 2026-01-01 by operator)"];
  const { ctx, calls } = makeCtx(root, wt, state, {
    role: "feature-2",
    config: twoFeatureInstances,
    finalText: "Done.\nSUMMARY: implement alpha\nVERIFIED: npm test\n",
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(state.claim, undefined, "the sibling's entry is not claimed a second time");
  assert.equal(calls.stageFixRequests.length, 1, "the duplicate costs one fix-up turn");
  assert.match(calls.stageFixRequests[0]!.findings.join("\n"), /another instance of this role is working on: "Alpha/);
  // The fix-up turn left the change as it was: it still queues, and the gate has the final say.
  assert.equal(outcome.result, "queued");
});

test("a fix-up that drops a sibling's held entry leaves nothing to merge", async () => {
  const { root, wt } = await movedPlansRun(["Alpha"]);
  const state = freshRunnerState("feature-2");
  state.heldElsewhere = ["Alpha (planned 2026-01-01 by operator)"];
  const { ctx, calls } = makeCtx(root, wt, state, {
    role: "feature-2",
    config: twoFeatureInstances,
    finalText: "Done.\nSUMMARY: implement alpha\nVERIFIED: npm test\n",
  });
  // The author takes the finding: it reverts the entry's move and the work done for it.
  ctx.requestStageFix = async (fixWt: string, findings: string[]) => {
    calls.stageFixRequests.push({ wt: fixWt, findings });
    sh(fixWt, "git", "checkout", "--", "PLANS.md");
    fs.rmSync(path.join(fixWt, "feature.ts"));
    return null;
  };

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "no_change", "no duplicate reaches the gate, the review, or the merge slot");
  assert.equal(calls.pins.length, 0, "nothing was pinned");
  assert.ok(
    readEvents(root, 50).some((e) => e.type === "warning" && String(e.message).includes("nothing to land")),
  );
});

test("an unassigned run that moves a held plan and a free one claims the free one", async () => {
  const { root, wt } = await movedPlansRun(["Alpha", "Beta"]);
  const state = freshRunnerState("feature-2");
  state.heldElsewhere = ["Alpha (planned 2026-01-01 by operator)"];
  const { ctx, calls } = makeCtx(root, wt, state, {
    role: "feature-2",
    config: twoFeatureInstances,
    finalText: "Done.\nSUMMARY: implement both\nVERIFIED: npm test\n",
  });

  await stageRunMerge(ctx);

  assert.equal(state.claim?.key, "beta", "the free entry is this run's claim");
  assert.equal(state.claim?.source, "staged");
  const findings = calls.stageFixRequests[0]?.findings.join("\n") ?? "";
  assert.match(findings, /another instance of this role is working on: "Alpha/);
  assert.doesNotMatch(findings, /moved a different one/, "the staged claim's own move is not a finding");
});

test("a run with a SUMMARY commits, pins, and enqueues the merge", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = { ...freshRunnerState("improve"), runs: 3 };
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: "Work done.\nSUMMARY: add the feature\nWHY: it was missing\nVERIFIED: npm test\n",
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  assert.equal(outcome.summary, "add the feature");
  assert.ok(outcome.commit, "the commit sha is reported");
  assert.equal(calls.summaryRequests.length, 0, "no follow-up when the reply carries a SUMMARY");
  assert.deepEqual(calls.warnings, [], "no warnings on the happy path");

  // The commit carries the derived subject and the harness-stamped trailer.
  const log = sh(wt, "git", "log", "-1", "--format=%s%n%b");
  assert.equal(log.split("\n")[0], "tumwater(improve): add the feature");
  assert.match(log, /Run: improve #3 · turns 4/);

  // The commit was pinned by the merge ref before the worktree was freed.
  assert.equal(calls.pins.length, 1);
  assert.equal(calls.pins[0]!.wt, wt);
  assert.equal(calls.pins[0]!.sha, outcome.commit);

  // A changed fresh run writes no queue file: the merge ref pin IS the waiting state (part 3e/7),
  // and the poll's drain merges it. The fake pinAndReset records the pin; a real one points the
  // ref at the commit the run pinned.
  assert.equal(queueDepth(root), 0, "a changed fresh run writes no queue file");
  assert.equal(calls.pins.length, 1, "the commit is pinned as the waiting state");
  assert.equal(calls.pins[0]!.sha, outcome.commit);
});

test("a run with a SUMMARY still pins its merge when the events feed is unwritable", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = { ...freshRunnerState("improve"), runs: 3 };
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: "Work done.\nSUMMARY: add the feature\nWHY: it was missing\nVERIFIED: npm test\n",
  });
  // Put a directory where the append-only events log belongs: the merge_queued event throws
  // EISDIR while every other file under the root still writes.
  unwritableEvents(root);

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  assert.equal(calls.pins.length, 1, "the merge is pinned despite the unwritable feed");
  assert.equal(calls.pins[0]!.sha, outcome.commit);
});

test("a revision run's queued merge carries the prior review's objections", async () => {
  const { root, wt } = await setup();
  const rejected = "a".repeat(40);
  const state: RunnerState = {
    ...freshRunnerState("improve"),
    lastReview: { verdict: "reject", reasons: ["fix the bug", "add a test"], head: rejected, at: Date.now() },
    revision: { sha: rejected, round: 1, at: Date.now() },
  };
  const { ctx } = makeCtx(root, wt, state, {
    revisionRound: 1,
    finalText: "SUMMARY: revise the feature\n",
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  // The revision rides the commit's trailers (a pin-only merge reads them back off the commit),
  // not a queue entry: its round and prior review survive the wait.
  assert.equal(revisionRoundOf(sh(wt, "git", "log", "-1", "--format=%B")), 1);
  // The revision's commit carries the same prior review as a whole Prior-review trailer line
  // (a pin-only merge reads it back off the commit).
  assert.deepEqual(priorReviewOf(sh(wt, "git", "log", "-1", "--format=%B")), {
    sha: rejected,
    reasons: ["fix the bug", "add a test"],
  });
  assert.equal(state.revision, undefined, "the revision is now in flight");
});

test("a revision commits under the rejected commit's subject and WHY, with its own lines as notes", async () => {
  const { root, wt } = await initializedWorktree();
  // The rejected change: a real commit the revision's prior review names as its head.
  fs.writeFileSync(path.join(wt, "prior.ts"), "export const prior = 1;\n");
  commitIn(wt, "tumwater(improve): Give ACP narrowing\n\nWHY: the original reason\n\nVERIFIED: test:gate");
  const rejected = sh(wt, "git", "rev-parse", "HEAD");
  // The revision edits the worktree and its reply describes only its fix, as an author's reply
  // to one objection does.
  fs.writeFileSync(path.join(wt, "feature.ts"), "export const feature = true;\n");
  const state: RunnerState = {
    ...freshRunnerState("improve"),
    lastReview: { verdict: "reject", reasons: ["fix the bug"], head: rejected, at: Date.now() },
    revision: { sha: rejected, round: 1, at: Date.now() },
  };
  const { ctx } = makeCtx(root, wt, state, {
    revisionRound: 1,
    finalText:
      "SUMMARY: fix the one objection\nWHY: fixes the objection only\nRISK: none\nVERIFIED: ran the test\nObjection 1: done\n",
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  const message = sh(wt, "git", "log", "-1", "--format=%B");
  assert.equal(message.split("\n")[0], "tumwater(improve): Give ACP narrowing");
  // The revision's SUMMARY differs from the subject, so it rides WHY as a note: a purpose change
  // stays visible to the reviewer without renaming the commit.
  assert.match(message, /^WHY: the original reason \(revision 1: fix the one objection\)$/m);
  assert.match(message, /^VERIFIED: test:gate \(revision 1: ran the test\)$/m);
  assert.match(message, /^Objection 1: done$/m, "the revision's Objection line is kept");
  assert.doesNotMatch(message, /fixes the objection only/, "the revision's WHY describes the fix, not the change");
});

test("a queued merge records the claim its run worked, so the merge can drop it once main deletes the entry", async () => {
  // The poll releases a claim whose entry left main while the change waits in the queue
  // (claims.ts), so the merge reads this copy (merge-withdrawn.ts).
  const claim = { file: "PLANS.md" as const, key: "alpha", title: "Alpha (planned 2026-01-01 by operator)", at: 5, source: "assigned" as const };
  const worked = await setup();
  const state: RunnerState = { ...freshRunnerState("feature-2"), claim: { ...claim } };
  const { ctx } = makeCtx(worked.root, worked.wt, state, { role: "feature-2", finalText: "SUMMARY: implement alpha\n" });
  assert.equal((await stageRunMerge(ctx)).result, "queued");
  // The commit carries the backlog entry its run worked as a whole Claim trailer line
  // (part 3e/7's pin-only merge reads it back off the commit); the queue entry keeps it too.
  assert.deepEqual(claimOf(sh(worked.wt, "git", "log", "-1", "--format=%B")), {
    file: "PLANS.md",
    key: "alpha",
    title: claim.title,
  });
  assert.equal(queueDepth(worked.root), 0, "a changed fresh run writes no queue file");

  // A run executing a user request keeps its claim for a later run and works something else:
  // its commit stamps no Claim line.
  const request = await setup();
  const requestState: RunnerState = { ...freshRunnerState("feature-2"), claim: { ...claim } };
  const { ctx: requestCtx } = makeCtx(request.root, request.wt, requestState, {
    role: "feature-2",
    userPrompt: "rename the flag",
    finalText: "SUMMARY: rename the flag\n",
  });
  assert.equal((await stageRunMerge(requestCtx)).result, "queued");
  assert.equal(claimOf(sh(request.wt, "git", "log", "-1", "--format=%B")), undefined);
  assert.equal(queueDepth(request.root), 0, "a changed fresh run writes no queue file");
});

test("a prompt run stamps the claim it staged itself, but not an assigned claim it carries", async () => {
  // A run started by a queued prompt that staged its own claim (source "staged") must put the
  // Claim trailer on its commit, or the queued change never releases that claim.
  const staged = await setup();
  const stagedClaim = { file: "PLANS.md" as const, key: "alpha", title: "Alpha (planned 2026-01-01 by operator)", at: 2_000 };
  const stagedState: RunnerState = { ...freshRunnerState("feature-2"), claim: { ...stagedClaim, source: "staged" as const } };
  const { ctx: stagedCtx } = makeCtx(staged.root, staged.wt, stagedState, {
    role: "feature-2",
    userPrompt: "fix alpha",
    finalText: "SUMMARY: implement alpha\n",
    piStartedAt: 1_000,
  });
  assert.equal((await stageRunMerge(stagedCtx)).result, "queued");
  assert.deepEqual(claimOf(sh(staged.wt, "git", "log", "-1", "--format=%B")), {
    file: "PLANS.md",
    key: "alpha",
    title: stagedClaim.title,
  });

  // A staged claim left over from an earlier run (staged before this run's pi started), and an
  // assigned claim the prompt run carries, are entries this run did not work: no Claim line.
  for (const [source, at] of [["staged", 500], ["assigned", 2_000]] as const) {
    const other = await setup();
    const otherState: RunnerState = { ...freshRunnerState("feature-2"), claim: { ...stagedClaim, at, source } };
    const { ctx: otherCtx } = makeCtx(other.root, other.wt, otherState, {
      role: "feature-2",
      userPrompt: "rename the flag",
      finalText: "SUMMARY: rename the flag\n",
      piStartedAt: 1_000,
    });
    assert.equal((await stageRunMerge(otherCtx)).result, "queued");
    assert.equal(claimOf(sh(other.wt, "git", "log", "-1", "--format=%B")), undefined, `${source} claim at ${at}`);
  }
});

test("a missing SUMMARY is recovered with one follow-up turn", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: "changed some files but the message was cut off",
    followUp: okPi({ finalText: "SUMMARY: recovered summary\n" }),
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  assert.equal(outcome.summary, "recovered summary");
  assert.equal(calls.summaryRequests.length, 1);
  assert.equal(calls.summaryRequests[0], wt, "the follow-up runs in the run's worktree");
  assert.match(calls.warnings[0]!, /recovered it with a follow-up turn/);
  assert.equal(sh(wt, "git", "log", "-1", "--format=%s"), "tumwater(improve): recovered summary");
});

test("an over-long SUMMARY is shortened with one follow-up turn", async () => {
  const { root, wt } = await setup();
  const { ctx, calls } = makeCtx(root, wt, freshRunnerState("improve"), {
    finalText: `SUMMARY: ${"x".repeat(140)}\nWHY: because\n`,
    followUp: okPi({ finalText: "SUMMARY: short form\n" }),
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  assert.equal(outcome.summary, "short form");
  assert.deepEqual(calls.summaryOverLengths, [140]);
  assert.equal(sh(wt, "git", "log", "-1", "--format=%s"), "tumwater(improve): short form");
  assert.ok(calls.warnings.some((w) => w.includes("shortened with a follow-up turn")));
});

test("a follow-up that stays over the cap keeps the truncated subject", async () => {
  for (const followUp of [okPi({ finalText: `SUMMARY: ${"y".repeat(150)}\n` }), null]) {
    const { root, wt } = await setup();
    const original = "x".repeat(140);
    const { ctx, calls } = makeCtx(root, wt, freshRunnerState("improve"), {
      finalText: `SUMMARY: ${original}\n`,
      followUp,
    });

    const outcome = await stageRunMerge(ctx);

    assert.equal(outcome.summary, truncate(original, 100));
    assert.ok(outcome.summary!.endsWith("…"));
    assert.ok(calls.warnings.some((w) => w.includes("subject truncated")));
  }
});

test("a SUMMARY within the cap asks no follow-up", async () => {
  const { root, wt } = await setup();
  const { ctx, calls } = makeCtx(root, wt, freshRunnerState("improve"), {
    finalText: `SUMMARY: ${"z".repeat(80)}\n`,
  });
  await stageRunMerge(ctx);
  assert.equal(calls.summaryRequests.length, 0);
});

test("a follow-up that yields no SUMMARY falls back to the changed files", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: "no summary anywhere",
    followUp: okPi({ finalText: "still nothing" }),
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  assert.match(outcome.summary!, /feature\.ts/, "the subject names what actually changed");
  assert.match(calls.warnings[0]!, /follow-up gave none; subject derived from the changed files/);
  assert.match(sh(wt, "git", "log", "-1", "--format=%s"), /feature\.ts/);
});

test("a follow-up that failed names its error instead of claiming 'gave none'", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: "no summary anywhere",
    followUp: okPi({
      ok: false,
      errorMessage: "400 model_not_supported: the provider or policy is not valid",
    }),
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued", "the run still commits with a derived subject");
  assert.match(outcome.summary!, /feature\.ts/);
  assert.match(calls.warnings[0]!, /the follow-up run failed/);
  assert.match(calls.warnings[0]!, /400 model_not_supported/);
  assert.doesNotMatch(calls.warnings[0]!, /gave none/, "the failure is not reported as an empty reply");
});

test("a missing SUMMARY with no follow-up session says so", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: "no summary anywhere",
    followUp: null,
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  assert.match(outcome.summary!, /feature\.ts/);
  assert.match(calls.warnings[0]!, /no follow-up session was available/);
});

test("an aborted follow-up finalizes through the role and queues nothing", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: "cut off",
    followUp: okPi({ aborted: true }),
    abortedOutcome: { result: "aborted", summary: "aborted mid-summary" },
  });

  const outcome = await stageRunMerge(ctx);

  assert.deepEqual(outcome, { result: "aborted", summary: "aborted mid-summary" });
  assert.equal(calls.abortedFinalized, 1, "the runner's abort finalizer ran");
  assert.equal(calls.pins.length, 0, "nothing was pinned");
  assert.equal(queueDepth(root), 0);
  assert.equal(sh(wt, "git", "log", "-1", "--format=%s").includes("tumwater(improve)"), false,
    "no commit was made");
});

test("a run past both friction thresholds is flagged, warned, and marked in the merge", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = { ...freshRunnerState("improve"), runs: 5 };
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: "SUMMARY: hard work\n",
    config: (c) => {
      c.thrashTurns = 2;
      c.thrashMinutes = 5;
    },
    runTurns: 5,
    piStartedAt: Date.now() - 6.5 * 60_000,
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  assert.equal(outcome.highFriction, true);
  assert.match(outcome.summary!, /\(high friction: 5 turns \/ \d+m\)/);
  assert.match(calls.warnings[0]!, /high-friction run: 5 turns in \d+ min/);
  assert.match(sh(wt, "git", "log", "-1", "--format=%b"), /^Friction: high \(5 turns \/ \d+m\)$/m);
  assert.equal(queueDepth(root), 0, "a changed fresh run writes no queue file");
});

test("burning turns alone is not friction — the wall clock must pass too", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: "SUMMARY: fast work\n",
    config: (c) => {
      c.thrashTurns = 2;
      c.thrashMinutes = 5;
    },
    runTurns: 5,
    piStartedAt: Date.now(),
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.highFriction, false, "a fast high-turn run is ordinary work");
  assert.deepEqual(calls.warnings, []);
  assert.doesNotMatch(sh(wt, "git", "log", "-1", "--format=%b"), /Friction:/);
  assert.equal(queueDepth(root), 0, "a changed fresh run writes no queue file");
});

test("a failed pin reports an error, records lastError, and queues nothing", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: "SUMMARY: add the feature\n",
    pinResult: false,
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "error");
  assert.equal(outcome.summary, "failed to pin the merge ref; left for the next run's recovery");
  assert.equal(state.lastError, "failed to pin the merge ref; left for the next run's recovery");
  assert.equal(queueDepth(root), 0);
  assert.equal(calls.pins.length, 1, "the pin was attempted once");
  assert.match(sh(wt, "git", "log", "-1", "--format=%s"), /tumwater\(improve\): add the feature/,
    "the commit itself still exists on the branch");
});

test("a qa flow record from the reply is written into the coverage file", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx } = makeCtx(root, wt, state, {
    finalText: "SUMMARY: fixed the bug\n",
    flow: { flow: "unit tests", result: "bug" },
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  const coverage = readQaCoverage(root);
  assert.deepEqual(coverage["unit tests"], {
    lastRunAt: coverage["unit tests"]!.lastRunAt,
    result: "bug",
    summary: "fixed the bug",
  }, "a bug flow records the run's summary");
});

test("a passed qa flow records no summary", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx } = makeCtx(root, wt, state, {
    finalText: "SUMMARY: green suite\n",
    flow: { flow: "unit tests", result: "passed" },
  });

  await stageRunMerge(ctx);

  const coverage = readQaCoverage(root);
  assert.deepEqual(coverage["unit tests"], {
    lastRunAt: coverage["unit tests"]!.lastRunAt,
    result: "passed",
  });
});

test("a changed-branch feedback run still records its filing", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("feedback");
  const { ctx } = makeCtx(root, wt, state, {
    role: "feedback",
    finalText: "SUMMARY: still changed files\n",
    filed: { issue: 12, title: "a bug" },
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  const filings = readFeedbackFilings(root);
  assert.equal(filings.length, 1);
  assert.deepEqual(filings[0], { issue: 12, title: "a bug", filedAt: filings[0]!.filedAt });
});

test("a changed-branch ci run still records its remote-CI verdict", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("ci");
  const { ctx } = makeCtx(root, wt, state, {
    role: "ci",
    finalText: "SUMMARY: fixed the remote red\n",
    remote: { repo: "znation/tumwater", sha: "3e450b0c4", result: "failed" },
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  // Unlike parity, the remote record is filed on the changed path too: it records what GitHub
  // reported on a pushed sha, which the run's own diff cannot make false.
  const entry = readRemoteCi(root);
  assert.ok(entry, "a run that changed the tree still advances the remote ledger");
  assert.equal(entry!.repo, "znation/tumwater");
  assert.equal(entry!.sha, "3e450b0c4");
  assert.equal(entry!.result, "failed");
});

test("a failed remote-CI ledger write warns and the run still ends queued", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("ci");
  const { ctx, calls } = makeCtx(root, wt, state, {
    role: "ci",
    finalText: "SUMMARY: fixed the remote red\n",
    remote: { repo: "znation/tumwater", sha: "3e450b0c4", result: "failed" },
  });
  const undo = failRenameSyncOn(remoteCiPath(root), "EACCES fake");
  let outcome;
  try {
    outcome = await stageRunMerge(ctx);
  } finally {
    undo();
  }

  assert.equal(outcome.result, "queued");
  assert.equal(readRemoteCi(root), null, "the ledger write failed");
  assert.equal(calls.warnings.length, 1);
  assert.match(calls.warnings[0]!, /remote CI result not recorded: EACCES fake/);
});

test("a failed feedback ledger write warns and the run still ends queued", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("feedback");
  const { ctx, calls } = makeCtx(root, wt, state, {
    role: "feedback",
    finalText: "SUMMARY: still changed files\n",
    filed: { issue: 12, title: "a bug" },
  });
  const undo = failRenameSyncOn(feedbackFilingsPath(root), "EACCES fake");
  let outcome;
  try {
    outcome = await stageRunMerge(ctx);
  } finally {
    undo();
  }

  assert.equal(outcome.result, "queued");
  assert.deepEqual(readFeedbackFilings(root), []);
  assert.equal(calls.warnings.length, 1);
  assert.match(calls.warnings[0]!, /feedback filing #12 not recorded: EACCES fake/);
});

test("a failed qa coverage write warns and the run still ends queued", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: "SUMMARY: fixed the bug\n",
    flow: { flow: "unit tests", result: "bug" },
  });

  const undo = failRenameSyncOn(qaCoveragePath(root), "EACCES fake");
  let outcome;
  try {
    outcome = await stageRunMerge(ctx);
  } finally {
    undo();
  }

  assert.equal(outcome.result, "queued");
  assert.equal(queueDepth(root), 0, "a changed fresh run writes no queue file");
  assert.deepEqual(readQaCoverage(root), {});
  assert.equal(calls.warnings.length, 1);
  assert.match(calls.warnings[0]!, /qa flow "unit tests" not recorded: EACCES fake/);
});

// ── The pre-queue self-check follow-up (PLANS.md "Pre-queue self-check, part 1/2") ──
// A changed run's deterministic gate faults get one bounded follow-up turn on the author's
// own session before the commit; the change commits and queues either way.

test("a self-check finding triggers one follow-up and queues with the fixed warning", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: "SUMMARY: add the feature\n",
    stageChecks: [["md-only BUGS.md edit moves X to Fixed, but none of its symbols exist"], []],
    stageFix: okPi({ finalText: "SUMMARY: add the feature\nWHY: fixed the symbol claim\n" }),
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  assert.equal(calls.stageChecks.length, 2, "the check runs before and after the fix-up");
  assert.equal(calls.stageFixRequests.length, 1, "exactly one follow-up run");
  assert.equal(calls.stageFixRequests[0]!.wt, wt);
  assert.deepEqual(calls.stageFixRequests[0]!.findings, [
    "md-only BUGS.md edit moves X to Fixed, but none of its symbols exist",
  ]);
  assert.deepEqual(calls.warnings, []);
  const outcomes = readEvents(root, 50).filter((e) => e.type === "warning");
  assert.equal(outcomes.length, 1);
  assert.equal(outcomes[0]!.message, "stage self-check: 1 finding — fixed by the follow-up turn");
  assert.equal(outcomes[0]!.source, "improve");
  assert.deepEqual(outcomes[0]!.findings, ["md-only BUGS.md edit moves X to Fixed, but none of its symbols exist"]);
  assert.equal("open" in outcomes[0]!, false);
  assert.equal(queueDepth(root), 0, "a changed fresh run writes no queue file");
  assert.equal(sh(wt, "git", "log", "-1", "--format=%s"), "tumwater(improve): add the feature");
});

test("a self-check fix-up reply never becomes the change's summary; its RISK/VERIFIED are appended", async () => {
  // BUGS.md 2026-10-21: the fix-up turn's closing block replaced the change's, so a finished
  // feature queued as "No change — the finding is wrong" and review rejected it as claims-vs-diff.
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText:
      "SUMMARY: add the feature\nWHY: original why\nRISK: original risk\nVERIFIED: original verified\n",
    stageChecks: [["a finding"], ["a finding"]],
    stageFix: okPi({
      finalText:
        "SUMMARY: No change — the finding is wrong\nWHY: the self-check over-flagged it\n" +
        "RISK: No code changed\nVERIFIED: read the cited lines\n",
    }),
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  assert.equal(outcome.summary, "add the feature");
  // The fix-up turn was shown the description it must leave alone.
  assert.deepEqual(calls.stageFixRequests[0]!.change, {
    summary: "add the feature",
    body: "WHY: original why\nRISK: original risk\nVERIFIED: original verified",
  });
  assert.equal(sh(wt, "git", "log", "-1", "--format=%s"), "tumwater(improve): add the feature");
  const expectedBody =
    "WHY: original why\n" +
    "RISK: original risk (self-check: No code changed)\n" +
    "VERIFIED: original verified (self-check: read the cited lines)";
  const body = sh(wt, "git", "log", "-1", "--format=%b");
  assert.ok(body.startsWith(`${expectedBody}\n`), body);
  // The commit body carries what the reviewer checks against the diff; the event, what the
  // feed shows. No queue file is written — the commit (and its body) IS the waiting state.
  const event = readEvents(root, 50).find((e) => e.type === "merge_queued");
  assert.equal(event?.summary, "add the feature");
});

test("a fix-up SUMMARY replaces only a subject derived from the changed paths", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: "WHY: original why\n",
    followUp: null,
    stageChecks: [["a finding"], []],
    stageFix: okPi({ finalText: "SUMMARY: add the feature flag\nRISK: fixed the link\n" }),
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  assert.deepEqual(calls.stageFixRequests[0]!.change, { summary: null, body: "WHY: original why" });
  assert.equal(sh(wt, "git", "log", "-1", "--format=%s"), "tumwater(improve): add the feature flag");
  const body = sh(wt, "git", "log", "-1", "--format=%b");
  assert.ok(body.startsWith("WHY: original why\nRISK: self-check: fixed the link\n"), body);
});

test("a finding the follow-up leaves unfixed still queues, with the still-open warning", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: "SUMMARY: add the feature\n",
    stageChecks: [["a finding"], ["a finding"]],
    stageFix: okPi({ finalText: "RISK: the finding is wrong\n" }),
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  assert.equal(calls.stageChecks.length, 2);
  assert.equal(calls.stageFixRequests.length, 1);
  assert.deepEqual(calls.warnings, []);
  const outcomes = readEvents(root, 50).filter((e) => e.type === "warning");
  assert.equal(outcomes.length, 1);
  assert.equal(outcomes[0]!.message, "stage self-check: 1 finding; 1 still open, queued for the gate");
  assert.deepEqual(outcomes[0]!.findings, ["a finding"]);
  assert.deepEqual(outcomes[0]!.open, ["a finding"]);
  assert.equal(queueDepth(root), 0, "the change is pinned, not queued");
});

test("the self-check outcome warning caps the logged findings and their length", async () => {
  const { root, wt } = await setup();
  const { ctx } = makeCtx(root, wt, freshRunnerState("improve"), {
    finalText: "SUMMARY: add the feature\n",
    stageChecks: [Array.from({ length: 15 }, (_, i) => `finding ${i} ` + "x".repeat(400)), []],
    stageFix: okPi({ finalText: "WHY: fixed\n" }),
  });

  await stageRunMerge(ctx);

  const outcomes = readEvents(root, 50).filter((e) => e.type === "warning");
  assert.equal(outcomes.length, 1);
  const logged = outcomes[0]!.findings as string[];
  assert.equal(logged.length, 12);
  for (const f of logged) {
    assert.ok(f.length <= 300);
    assert.ok(f.endsWith("…"));
  }
  assert.ok(logged[0]!.startsWith("finding 0 "));
});

test("a clean self-check runs no follow-up turn", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: "SUMMARY: add the feature\n",
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  assert.equal(calls.stageChecks.length, 1);
  assert.equal(calls.stageFixRequests.length, 0);
  assert.deepEqual(calls.warnings, []);
});

test("no follow-up session leaves the finding for the gate and still queues", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: "SUMMARY: add the feature\n",
    stageChecks: [["a finding"], ["a finding"]],
    stageFix: null,
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  assert.equal(calls.stageFixRequests.length, 1, "the fix-up was attempted once");
  assert.deepEqual(calls.warnings, []);
  const outcomes = readEvents(root, 50).filter((e) => e.type === "warning");
  assert.equal(outcomes.length, 1);
  assert.equal(outcomes[0]!.message, "stage self-check: 1 finding; 1 still open, queued for the gate");
  assert.deepEqual(outcomes[0]!.findings, ["a finding"]);
  assert.deepEqual(outcomes[0]!.open, ["a finding"]);
});

test("an aborted self-check follow-up finalizes through the role and queues nothing", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: "SUMMARY: add the feature\n",
    stageChecks: [["a finding"]],
    stageFix: okPi({ aborted: true }),
    abortedOutcome: { result: "aborted", summary: "aborted mid-fix" },
  });

  const outcome = await stageRunMerge(ctx);

  assert.deepEqual(outcome, { result: "aborted", summary: "aborted mid-fix" });
  assert.equal(calls.abortedFinalized, 1, "the runner's abort finalizer ran");
  assert.equal(calls.pins.length, 0, "nothing was pinned");
  assert.equal(queueDepth(root), 0);
});

test("a fix-up that reverts the whole change ends no_change with nothing queued", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: "SUMMARY: add the feature\n",
    stageChecks: [["a finding"]],
    stageFix: okPi({ finalText: "RISK: the change should not exist; reverted\n" }),
    stageFixDrops: true,
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "no_change");
  assert.equal(
    outcome.selfCheckReverted,
    true,
    "the reverted authoring is flagged so the digest prices the discard, not an idle run",
  );
  assert.equal(calls.stageFixRequests.length, 1);
  assert.equal(calls.pins.length, 0, "a clean worktree is never pinned");
  assert.equal(queueDepth(root), 0, "nothing is queued");
  assert.deepEqual(calls.warnings, []);
  const outcomes = readEvents(root, 50).filter((e) => e.type === "warning");
  assert.equal(outcomes.length, 1);
  assert.equal(
    outcomes[0]!.message,
    "stage self-check: the follow-up turn left no change; nothing to land",
  );
  assert.deepEqual(outcomes[0]!.findings, ["a finding"]);
});

/** The options of a run whose one self-check finding (`finding`) the fix-up closes by deleting
 * the whole change: the run ends no_change flagged selfCheckReverted. */
function revertingRun(finding: string | string[]): CtxOverrides {
  return {
    finalText: "SUMMARY: add the feature\n",
    stageChecks: [Array.isArray(finding) ? finding : [finding]],
    stageFix: okPi({ finalText: "RISK: the change should not exist; reverted\n" }),
    stageFixDrops: true,
  };
}

/** Re-create the change a reverting run deleted, so the next run stages it again. */
function recreateChange(wt: string): void {
  fs.writeFileSync(path.join(wt, "feature.ts"), "export const feature = true;\n");
}

// 2026-12-15: one reverted feature run filed six BUGS.md entries whose only "fix" was deleting
// live code on main, and the bugfix role refused each. A stage finding describes the reverted
// change, so one revert is no bugfix work.
test("a first reverted finding outside a plan files nothing and records the revert", async () => {
  const { root, wt } = await setup();
  const headBefore = sh(root, "git", "rev-parse", "HEAD");
  const { ctx, calls } = makeCtx(root, wt, freshRunnerState("improve"), revertingRun("src/feature.ts:3 (trailing whitespace)"));

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "no_change");
  assert.equal(outcome.selfCheckReverted, true);
  assert.equal(calls.pins.length, 0);
  assert.equal(queueDepth(root), 0);
  assert.equal(sh(root, "git", "rev-parse", "HEAD"), headBefore, "nothing is committed on main");
  assert.doesNotMatch(sh(root, "git", "show", "HEAD:BUGS.md"), /stage self-check finding/);
  const records = readRevertRecords(root);
  assert.equal(records.length, 1, "the revert is recorded so a second one is recognized");
  assert.equal(records[0]!.role, "improve");
  assert.deepEqual(calls.warnings, []);
});

test("a finding that reverts a second change files one BUGS.md entry naming both runs", async () => {
  const { root, wt } = await setup();

  await stageRunMerge(makeCtx(root, wt, freshRunnerState("improve"), revertingRun("src/feature.ts:3 (trailing whitespace)")).ctx);
  recreateChange(wt);
  // An edit above the named line moves it between runs; the finding is still the same one.
  const { ctx, calls } = makeCtx(root, wt, freshRunnerState("clean"), {
    ...revertingRun("src/feature.ts:7 (trailing whitespace)"),
    role: "clean",
  });
  await stageRunMerge(ctx);

  const bugs = sh(root, "git", "show", "HEAD:BUGS.md");
  assert.match(
    bugs,
    /^### the stage self-check finding "src\/feature.ts:7 \(trailing whitespace\)" reverted 2 changes \(filed by tumwater /m,
  );
  assert.match(bugs, /raised this finding on 2 runs' changes \(improve \d{4}-\d{2}-\d{2}, clean \d{4}-\d{2}-\d{2}\)/);
  // The singular arm's own body line, pinned in full: the plural test pins `- **Findings:**`,
  // but nothing pinned this arm's label, backtick wrap, or the finding text it renders.
  assert.match(bugs, /^- \*\*Finding:\*\* `src\/feature\.ts:7 \(trailing whitespace\)`$/m);
  assert.match(bugs, /Do not edit main to make the finding go away/);
  assert.equal(
    sh(root, "git", "log", "-1", "--format=%s"),
    "tumwater(operator): File a recurring stage self-check revert in BUGS.md",
  );
  assert.deepEqual(calls.warnings, [], "the filing never warns on success");
});

test("a third revert on the same finding reuses its filed entry", async () => {
  const { root, wt } = await setup();
  const finding = "src/feature.ts:3 (trailing whitespace)";

  await stageRunMerge(makeCtx(root, wt, freshRunnerState("improve"), revertingRun(finding)).ctx);
  recreateChange(wt);
  await stageRunMerge(makeCtx(root, wt, freshRunnerState("improve"), revertingRun(finding)).ctx);
  const filedAt = sh(root, "git", "rev-parse", "HEAD");
  recreateChange(wt);
  await stageRunMerge(makeCtx(root, wt, freshRunnerState("improve"), revertingRun(finding)).ctx);

  const bugs = sh(root, "git", "show", "HEAD:BUGS.md");
  assert.equal(bugs.split("### the stage self-check finding").length - 1, 1, "one entry, not one per revert");
  assert.equal(sh(root, "git", "rev-parse", "HEAD"), filedAt, "the third revert committed nothing");
});

test("several findings recurring in one run file one entry, not one per finding", async () => {
  const { root, wt } = await setup();
  const findings = ["`alpha` was removed by this change but is still named at: a.md:1", "`beta` was removed by this change but is still named at: b.md:2"];

  await stageRunMerge(makeCtx(root, wt, freshRunnerState("improve"), revertingRun(findings)).ctx);
  recreateChange(wt);
  await stageRunMerge(makeCtx(root, wt, freshRunnerState("improve"), revertingRun(findings)).ctx);

  const bugs = sh(root, "git", "show", "HEAD:BUGS.md");
  assert.equal(bugs.split("### the stage self-check finding").length - 1, 1);
  assert.match(bugs, /^### the stage self-check finding "`alpha` was removed .*" \(\+1 more\) reverted 2 changes/m);
  assert.match(bugs, /^- \*\*Findings:\*\*$/m);
  assert.match(bugs, /`beta` was removed by this change/);
});

/** A repo whose PLANS.md holds Alpha and Beta, and a feature run that claimed Alpha. */
async function planClaimSetup(): Promise<{ root: string; wt: string; state: RunnerState }> {
  const root = await initializedRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), STAGE_PLANS);
  commitIn(root, "plans");
  const wt = await ensureWorktree(root, "feature", "main");
  recreateChange(wt);
  const state = freshRunnerState("feature");
  state.claim = { file: "PLANS.md", key: "alpha", title: "Alpha (planned 2026-01-01 by operator)", at: Date.now(), source: "assigned" };
  return { root, wt, state };
}

test("a reverted run that worked a plan hands the plan back to the plan role and files no bug", async () => {
  const { root, wt, state } = await planClaimSetup();
  const findings = ["`drainPostReviews` was removed by this change but is still named at: docs/invariants.md:5410", "two", "three", "four"];
  const { ctx, calls } = makeCtx(root, wt, state, { ...revertingRun(findings), role: "feature" });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "no_change");
  assert.equal(outcome.selfCheckReverted, true);
  const plans = sh(root, "git", "show", "HEAD:PLANS.md");
  const alpha = plans.slice(plans.indexOf("### Alpha"), plans.indexOf("### Beta"));
  assert.match(
    alpha,
    /^\*\*Needs review \d{4}-\d{2}-\d{2} by feature: plan defect — the stage self-check reverted this plan's change after the fix-up turn could not close: "`drainPostReviews` was removed .*"; "two"; "three" \(\+1 more\)\. Rewrite the plan .*\*\*$/m,
    "the hold sits under the claimed entry, quoting the findings",
  );
  assert.doesNotMatch(plans.slice(plans.indexOf("### Beta")), /Needs review/, "the other plan is untouched");
  assert.equal(sh(root, "git", "log", "-1", "--format=%s"), "tumwater(operator): Hold plan after a self-check revert: alpha");
  assert.doesNotMatch(sh(root, "git", "show", "HEAD:BUGS.md"), /stage self-check finding/);
  assert.deepEqual(readRevertRecords(root), [], "a plan hold records no revert");
  assert.deepEqual(calls.warnings, []);
});

test("a reverted run whose claimed plan is gone falls back to the revert ledger", async () => {
  const { root, wt, state } = await planClaimSetup();
  state.claim = { ...state.claim!, key: "gamma" };
  const headBefore = sh(root, "git", "rev-parse", "HEAD");
  const { ctx, calls } = makeCtx(root, wt, state, { ...revertingRun("a finding"), role: "feature" });

  await stageRunMerge(ctx);

  assert.equal(sh(root, "git", "rev-parse", "HEAD"), headBefore, "no hold and no filing");
  assert.equal(readRevertRecords(root).length, 1);
  assert.deepEqual(calls.warnings, []);
});

test("a git failure after the fix-up throws instead of reading as a reverted change", async () => {
  // 2026-10-21: in the spawn wedge this check's `git status` failed, read as "nothing left",
  // and ended a 17-minute run no_change with its edits released in an unpinned slot. Thrown,
  // the run ends unsettled and its next run gets the edits back (src/git/slot-salvage.ts).
  const { root, wt } = await setup();
  const { ctx } = makeCtx(root, wt, freshRunnerState("improve"), {
    finalText: "SUMMARY: add the feature\n",
    stageChecks: [["a finding"]],
    stageFix: okPi({ finalText: "WHY: fixed\n" }),
    stageFixBreaksGit: true,
  });
  const index = path.join(sh(wt, "git", "rev-parse", "--absolute-git-dir"), "index");
  try {
    await assert.rejects(stageRunMerge(ctx), /git status --porcelain failed/);
  } finally {
    fs.chmodSync(index, 0o644);
  }
  assert.equal(queueDepth(root), 0, "nothing is queued");
  assert.notEqual(sh(wt, "git", "status", "--porcelain"), "", "the edits are still in the worktree");
});

test("the real staging self-check leaves the index clean, so a full revert still ends no_change", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  // Drop the run's only change's final newline so the real git-level self-check raises a
  // finding and the follow-up turn runs. Unlike the canned-findings case above, this exercises
  // stageCheckFindings' own `git add -A`, whose staging must not survive into the guard's
  // changedFiles read: a stale staged addition would make the revert look like a live change.
  fs.writeFileSync(path.join(wt, "feature.ts"), "export const feature = true;");
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: "SUMMARY: add the feature\n",
    realStageCheck: true,
    stageFix: okPi({ finalText: "RISK: the change should not exist; reverted\n" }),
    stageFixDrops: true,
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "no_change");
  assert.equal(calls.stageFixRequests.length, 1, "the real finding triggered the fix-up");
  assert.equal(calls.pins.length, 0, "a clean worktree is never pinned");
  assert.equal(queueDepth(root), 0, "nothing is queued");
  assert.deepEqual(calls.warnings, []);
  const outcomes = readEvents(root, 50).filter((e) => e.type === "warning");
  assert.equal(outcomes.length, 1);
  assert.equal(
    outcomes[0]!.message,
    "stage self-check: the follow-up turn left no change; nothing to land",
  );
  assert.equal((outcomes[0]!.findings as string[]).length, 1);
});

for (const [label, finalText] of [
  ["missing-SUMMARY", "changed some files but the message was cut off"],
  ["over-long-SUMMARY", `SUMMARY: ${"x".repeat(140)}\nWHY: because\n`],
] as const) {
  test(`a commit made in the ${label} follow-up folds into the harness commit`, async () => {
    const { root, wt } = await setup();
    const base = sh(wt, "git", "rev-parse", "HEAD");
    const { ctx, calls } = makeCtx(root, wt, freshRunnerState("improve"), {
      finalText,
      followUp: okPi({ finalText: "SUMMARY: short form\n" }),
      followUpCommits: true,
    });

    const outcome = await stageRunMerge(ctx);

    assert.equal(outcome.result, "queued");
    assert.equal(sh(wt, "git", "rev-list", "--count", `${base}..${calls.pins[0]!.sha}`), "1");
    assert.match(sh(wt, "git", "log", "-1", "--format=%s", calls.pins[0]!.sha), /^tumwater\(improve\): /);
    assert.ok(calls.warnings.some((w) => w.includes("folded into tumwater's commit")));
  });
}

test("a staged commit carries the Model line the run started on", async () => {
  const { root, wt } = await setup();
  const modelLine = "Model: claude-opus-5-5 · backend claude";
  const { ctx } = makeCtx(root, wt, freshRunnerState("improve"), {
    modelLine,
    finalText: "Done.\nSUMMARY: add feature\nVERIFIED: npm test\n",
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  const lines = sh(wt, "git", "log", "-1", "--format=%B").trimEnd().split("\n");
  assert.match(lines[lines.length - 2]!, /^Run: improve #/);
  assert.equal(lines[lines.length - 1], modelLine);
});

// ── Interlock relief, part 1/4 (plans/interlock-relief.md) ──
// A role the scheduler admits while it already has a queued change (part 3/4) or an unmerged
// pin holds its new commit on the branch instead of queueing it: the queue's one-entry-per-role
// cap must hold, and a second pin would fight the first for the same merge ref. The run still
// ends "queued" and marks heldOnBranch so its run_end never joins the earlier change's verdict.

test("with a live unmerged pin already present, stageRunMerge holds the new commit on the branch", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  // A prior change the role already left unmerged: a real commit ahead of main, pinned.
  // The interlock now reads the pin (a run writes no queue file), so a live pin is the signal.
  const pinSha = pinOffMain(root, (d) => fs.writeFileSync(path.join(d, "prior.ts"), "export const prior = true;\n"), "prior");
  await setRef(root, mergeRefName("improve"), pinSha);
  const { ctx, calls } = makeCtx(root, wt, state, { finalText: "SUMMARY: add the feature\n" });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  assert.equal(outcome.heldOnBranch, true);
  assert.equal(outcome.summary, "add the feature");
  assert.equal(calls.pins.length, 0, "nothing was pinned or reset");
  assert.equal(queueDepth(root), 0, "a changed fresh run writes no queue file");
  assert.equal(await refSha(root, mergeRefName("improve")), pinSha, "the prior live pin is untouched");
  // The commit stays on the branch, ahead of main.
  assert.equal(sh(wt, "git", "log", "-1", "--format=%s"), "tumwater(improve): add the feature");
  assert.equal(sh(wt, "git", "rev-parse", "HEAD"), outcome.commit);
});

test("with an unmerged pin and no queue entry, stageRunMerge holds the new commit on the branch", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const base = sh(wt, "git", "rev-parse", "HEAD");
  await setRef(root, mergeRefName("improve"), base);
  const { ctx, calls } = makeCtx(root, wt, state, { finalText: "SUMMARY: add the feature\n" });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  assert.equal(outcome.heldOnBranch, true);
  assert.equal(calls.pins.length, 0, "nothing was pinned or reset");
  assert.equal(queueDepth(root), 0, "nothing was queued");
  assert.equal(await refSha(root, mergeRefName("improve")), base, "the existing pin is untouched");
  assert.equal(sh(wt, "git", "log", "-1", "--format=%s"), "tumwater(improve): add the feature");
});

test("a run with no waiting change pins its commit as the waiting state and writes no queue entry", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx, calls } = makeCtx(root, wt, state, { finalText: "SUMMARY: add the feature\n" });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  assert.equal(outcome.heldOnBranch, undefined);
  assert.equal(calls.pins.length, 1, "the run pins and resets as before");
  assert.equal(calls.pins[0]!.sha, outcome.commit);
  assert.equal(queueDepth(root), 0, "a changed fresh run writes no queue file");
});

// ── The author's declared red (BUGS.md 2026-11-20) ──
// A RISK or VERIFIED line that declares the change incomplete or the suite red gets one fix-up
// turn; a declaration that survives the turn reverts the change instead of queuing it.

const DECLARED_RED_RISK = "the change is NOT complete — the flip leaves the suite red";

test("a declared-red RISK gets one fix-up naming its phrase; a reply that clears it is queued", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: `SUMMARY: add the feature\nRISK: ${DECLARED_RED_RISK}\n`,
    stageFix: okPi({ finalText: "RISK: none; the suite passes\nVERIFIED: ran the suite, green\n" }),
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  assert.equal(calls.stageFixRequests.length, 1, "exactly one follow-up run");
  assert.equal(calls.stageFixRequests[0]!.findings.length, 1);
  assert.match(calls.stageFixRequests[0]!.findings[0]!, /"NOT complete"/);
  assert.equal(calls.pins.length, 1, "the cleared change is pinned as today");
  assert.equal(queueDepth(root), 0, "a changed fresh run writes no queue file");
});

test("a declared-red change whose fix-up reply retracts the declaration while quoting its phrase is queued", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: `SUMMARY: add the feature\nRISK: ${DECLARED_RED_RISK}\n`,
    stageFix: okPi({
      finalText:
        "RISK: finding 4 — the INCOMPLETE declaration stood while tsc was red; the two test files are rewritten and tsc is green now\n" +
        "VERIFIED: ran the suite, exit 0\n",
    }),
  });

  const outcome = await stageRunMerge(ctx);

  // The reply answered the declared-red finding and cleared it; quoting the phrase it cleared
  // is not a declaration, so the completed change queues instead of being reverted.
  assert.equal(outcome.result, "queued");
  assert.equal(outcome.selfCheckReverted, undefined);
  assert.equal(calls.stageFixRequests.length, 1, "exactly one follow-up run");
  assert.match(calls.stageFixRequests[0]!.findings[0]!, /"NOT complete"/);
  assert.equal(calls.pins.length, 1, "the completed change is pinned, not reset to main");
  assert.equal(sh(wt, "git", "status", "--porcelain"), "", "the worktree is committed clean");
});

test("a declared-red change whose fix-up reply still declares red is reverted, not queued", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: `SUMMARY: add the feature\nRISK: ${DECLARED_RED_RISK}\n`,
    stageFix: okPi({ finalText: "RISK: still NOT complete; the suite is red in claims\n" }),
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "no_change");
  assert.equal(outcome.selfCheckReverted, true);
  assert.equal(calls.pins.length, 0, "no merge ref is pinned");
  assert.equal(queueDepth(root), 0, "no merge is queued");
  assert.equal(fs.existsSync(path.join(wt, "feature.ts")), false, "the change is reset off the worktree");
  assert.equal(sh(wt, "git", "status", "--porcelain"), "", "the worktree is clean");
  // A first revert outside a plan files nothing; the revert ledger records its finding.
  assert.doesNotMatch(sh(root, "git", "show", "HEAD:BUGS.md"), /stage self-check finding/);
  assert.match(readRevertRecords(root)[0]?.key ?? "", /NOT complete/);
});

test("a declared-red change with no fix-up reply is reverted, the authored declaration standing", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: `SUMMARY: add the feature\nRISK: ${DECLARED_RED_RISK}\n`,
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(calls.stageFixRequests.length, 1);
  assert.equal(outcome.result, "no_change");
  assert.equal(outcome.selfCheckReverted, true);
  assert.equal(calls.pins.length, 0);
  assert.equal(queueDepth(root), 0);
});

test("a VERIFIED line the fix-up reply leaves out still stands as authored", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: "SUMMARY: add the feature\nVERIFIED: not suite-green\n",
    stageFix: okPi({ finalText: "RISK: fixed the default\n" }),
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "no_change", "the authored VERIFIED is committed, so it must not queue");
  assert.equal(outcome.selfCheckReverted, true);
  assert.equal(calls.pins.length, 0);
});

test("a conditional RISK gets no declared-red finding and no fix-up turn", async () => {
  const { root, wt } = await setup();
  const state: RunnerState = freshRunnerState("improve");
  const { ctx, calls } = makeCtx(root, wt, state, {
    finalText: "SUMMARY: add the feature\nRISK: a wrong field would make the status test fail\n",
  });

  const outcome = await stageRunMerge(ctx);

  assert.equal(outcome.result, "queued");
  assert.equal(calls.stageFixRequests.length, 0, "no finding, so no follow-up turn");
  assert.equal(calls.pins.length, 1);
});
