import test from "node:test";
import { writePiListedModels } from "../src/pi/pi-listed-models.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { resolveRunVerdict } from "../src/run/run-verdict.js";
import { DIRECTOR_ROLE } from "../src/roles/roles.js";
import { PendingPrompt } from "../src/inbox/pending-prompt.js";
import { queuedRolePrompts } from "../src/inbox/inbox.js";
import { freshRunnerState } from "../src/runner/runner-state.js";
import type { RunnerState } from "../src/runner/runner-state-types.js";
import { loadConfig } from "../src/config/config.js";
import { configRequestPath, directorRequestPath, qaCoveragePath, feedbackFilingsPath, ciParityPath, remoteCiPath } from "../src/paths.js";
import { readQaCoverage } from "../src/observer/qa-coverage.js";
import { readCiParity } from "../src/observer/ci-parity.js";
import { readRemoteCi } from "../src/observer/remote-ci.js";
import { readFeedbackFilings } from "../src/observer/feedback-filings.js";
import { failRenameSyncOn, patchFsMethod } from "./helpers/fs-faults.js";
import { writeConfig } from "./fixtures/repo-fixtures.js";
import type { PiRunResult } from "../src/pi/pi-run-result.js";
import { piRunResult } from "./fakes/fake-pi.js";
import { initializedWorktree } from "./fixtures/repo-fixtures.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";

/** A RunVerdictContext for a finished, uneventful run: pi declared nothing-to-do on a clean
 * worktree, so the normal classification is a fulfilled no_change. Tests override only what
 * they exercise. resolveRunVerdict's context interface is module-private, so this is an
 * untyped builder mirroring the real shape. */
function makeCtx(root: string, wt: string, role: string, over: Record<string, unknown> = {}) {
  const warns: string[] = [];
  const merges: Array<{ wt: string; summary: string }> = [];
  const state: RunnerState = freshRunnerState(role);
  const pending = new PendingPrompt(root, role);
  const ctx = {
    root,
    wt,
    role,
    mainBranch: "main",
    state,
    pending,
    turns: 1,
    userPrompt: null,
    pi: piRunResult({ nothingToDo: true }),
    flow: null,
    filed: null,
    ci: null,
    remote: null,
    warn: (m: string) => warns.push(m),
    merge: async (w: string, summary: string) => {
      merges.push({ wt: w, summary });
      return "changed" as const;
    },
    finishAbortedRun: async () => ({ result: "aborted" as const }),
    ...over,
  };
  return { ctx, warns, merges, state, pending };
}

// resolveRunVerdict's config-request block: the director's worktree request is consumed
// before every staging path; every other role's is left untouched. Each test puts a REAL
// request file on disk (or proves the absence of one matters), so removing the
// role === DIRECTOR_ROLE guard fails the stray-file test — the guard itself is exercised,
// not just the happy path around it.

test("the director's config request is applied to the live config and deleted", async () => {
  const { root, wt } = await initializedWorktree(DIRECTOR_ROLE);
  fs.writeFileSync(
    configRequestPath(wt),
    JSON.stringify({ customRoles: [{ name: "docs", task: "Keep the examples current." }] }),
  );

  const { ctx, warns } = makeCtx(root, wt, DIRECTOR_ROLE);
  const outcome = await resolveRunVerdict(ctx);

  // The request was applied: the custom role is live in the root config.
  assert.deepEqual(loadConfig(root).customRoles.map((c) => c.name), ["docs"]);
  // The request file is gone — it can never enter a diff or a review prompt.
  assert.ok(!fs.existsSync(configRequestPath(wt)));
  // A clean application is silent; only rejection paths warn.
  assert.deepEqual(warns, []);
  // The verdict classification itself is unaffected by the consumption.
  assert.equal(outcome?.result, "no_change");
});

test("a malformed config request is rejected with a warning and still deleted", async () => {
  const { root, wt } = await initializedWorktree(DIRECTOR_ROLE);
  const before = loadConfig(root).customRoles;
  fs.writeFileSync(configRequestPath(wt), JSON.stringify({ customRoles: "not an array" }));

  const { ctx, warns } = makeCtx(root, wt, DIRECTOR_ROLE);
  await resolveRunVerdict(ctx);

  assert.equal(warns.length, 1, "exactly one warning event");
  assert.match(warns[0]!, /config request rejected: /);
  assert.ok(!fs.existsSync(configRequestPath(wt)), "the rejected request is deleted too");
  assert.deepEqual(loadConfig(root).customRoles, before, "a rejected request changes nothing");
});

test("a feature worktree's config request is applied too", async () => {
  // An instanced feature runner (`feature-8`), not the bare id: the gate is
  // ctx.role === DIRECTOR_ROLE || baseRoleOf(ctx.role) === "feature", and only an instanced
  // id exercises the baseRoleOf arm — reverting that fix to a bare-id comparison fails here.
  const { root, wt } = await initializedWorktree("feature-8");
  fs.writeFileSync(
    configRequestPath(wt),
    JSON.stringify({ customRoles: [{ name: "docs", task: "Keep the examples current." }] }),
  );

  const { ctx, warns } = makeCtx(root, wt, "feature-8");
  const outcome = await resolveRunVerdict(ctx);

  // The feature role is a consumer of the request file too (part 1/2: it declares check.command).
  assert.deepEqual(loadConfig(root).customRoles.map((c) => c.name), ["docs"]);
  assert.ok(!fs.existsSync(configRequestPath(wt)));
  assert.deepEqual(warns, []);
  assert.equal(outcome?.result, "no_change");
});

test("a rejected check request warns and declares nothing", async () => {
  const { root, wt } = await initializedWorktree("feature-8");
  const before = fs.readFileSync(path.join(root, "tumwater.json"), "utf8");
  // A command that fails in the worktree must never be written — it would park the queue
  // behind a red main no role can repair. `false` exits 1 deterministically. An instanced
  // runner exercises the baseRoleOf arm of the consumer gate.
  fs.writeFileSync(configRequestPath(wt), JSON.stringify({ check: { command: "false" } }));

  const { ctx, warns } = makeCtx(root, wt, "feature-8");
  const outcome = await resolveRunVerdict(ctx);

  assert.match(warns[0] ?? "", /config request rejected: check\.command not declared/);
  assert.equal(fs.readFileSync(path.join(root, "tumwater.json"), "utf8"), before, "nothing declared");
  assert.ok(!fs.existsSync(configRequestPath(wt)), "the rejected request is still deleted");
  assert.equal(outcome?.result, "no_change");
});

test("a stray config request in a non-director worktree is left alone", async () => {
  const { root, wt } = await initializedWorktree("improve");
  fs.writeFileSync(
    configRequestPath(wt),
    JSON.stringify({ customRoles: [{ name: "docs", task: "injected" }] }),
  );

  const { ctx, warns } = makeCtx(root, wt, "improve");
  const outcome = await resolveRunVerdict(ctx);

  // Only the director and the feature role consume config requests: the file survives this
  // verdict untouched, the config is unchanged, and nothing warns. Remove the role guard and
  // applyConfigRequest consumes the file here — both assertions below fail.
  assert.ok(fs.existsSync(configRequestPath(wt)), "the stray request file was not consumed");
  assert.deepEqual(loadConfig(root).customRoles, []);
  assert.deepEqual(warns, []);
  // The stray file itself leaves the worktree dirty (status --porcelain sees it), so the
  // verdict is "fulfillable" — staging takes over, exactly as for any other leftover edit.
  assert.equal(outcome, null);
});

// resolveRunVerdict's director-request block (INV-B8): a bugfix run's cannot-reproduce
// handoff file is consumed — queued as one director prompt — before every staging path, while
// every other role's run leaves the file untouched.

test("a bugfix run's director request is queued and deleted before the staging paths", async () => {
  const { root, wt } = await initializedWorktree("bugfix");
  fs.writeFileSync(directorRequestPath(wt), "entry heading; attempted repro; failure message");

  const { ctx, warns } = makeCtx(root, wt, "bugfix");
  const outcome = await resolveRunVerdict(ctx);

  // The request was queued as one director prompt and the file is gone before staging — it
  // can never enter a diff or a review prompt.
  assert.equal(queuedRolePrompts(root, "director").length, 1);
  assert.ok(queuedRolePrompts(root, "director")[0]!.includes("failure message"), "the body rides into the prompt");
  assert.ok(!fs.existsSync(directorRequestPath(wt)), "the request file is deleted before staging");
  // A clean consumption is silent; only rejection paths warn.
  assert.deepEqual(warns, []);
  // The verdict classification itself is unaffected by the consumption.
  assert.equal(outcome?.result, "no_change");
});

test("a bugfix run's empty director request warns and is still deleted", async () => {
  const { root, wt } = await initializedWorktree("bugfix");
  fs.writeFileSync(directorRequestPath(wt), "  \n ");

  const { ctx, warns } = makeCtx(root, wt, "bugfix");
  await resolveRunVerdict(ctx);

  assert.equal(warns.length, 1, "exactly one warning event");
  assert.match(warns[0]!, /director request rejected: /);
  assert.ok(!fs.existsSync(directorRequestPath(wt)), "the rejected request is deleted too");
});

test("a feature run's director request file is left alone", async () => {
  const { root, wt } = await initializedWorktree("feature-8");
  fs.writeFileSync(directorRequestPath(wt), "a feature run never consumes this");

  const { ctx, warns } = makeCtx(root, wt, "feature-8");
  await resolveRunVerdict(ctx);

  // Only a bugfix instance consumes the file (baseRoleOf guard): the file survives and
  // nothing was queued under director.
  assert.ok(fs.existsSync(directorRequestPath(wt)), "the file was not consumed");
  assert.equal(queuedRolePrompts(root, "director").length, 0);
  assert.deepEqual(warns, []);
});

test("a clean nothing-to-do run classifies as a fulfilled no_change without requeueing", async () => {
  const { root, wt } = await initializedWorktree("improve");
  const pi: PiRunResult = piRunResult({ nothingToDo: true, finalText: "TUMWATER_FLOW: tests pass" });

  const { ctx, pending } = makeCtx(root, wt, "improve", { pi });
  const outcome = await resolveRunVerdict(ctx);

  assert.equal(outcome?.result, "no_change");
  assert.equal(outcome?.cutOff, undefined);
  assert.equal(pending.get(), null, "a fulfilled no_change requeues nothing");
});

test("a director question answered in prose ends no_change carrying the answer as its summary", async () => {
  const { root, wt } = await initializedWorktree(DIRECTOR_ROLE);
  const pi: PiRunResult = piRunResult({
    nothingToDo: true,
    finalText: "Not a bug. The merge slot is busy.\n\nTUMWATER_NOTHING_TO_DO",
  });

  // userPrompt non-null marks a prompt-driven director run: a question-type prompt needs no
  // change, but its prose reply must survive as the run's summary (BUGS.md 2026-10-14).
  const { ctx } = makeCtx(root, wt, DIRECTOR_ROLE, { pi, userPrompt: "Is this a bug?" });
  const outcome = await resolveRunVerdict(ctx);

  assert.equal(outcome?.result, "no_change");
  assert.equal(outcome?.summary, "Not a bug. The merge slot is busy.");
});

test("a role runner's prompt-less nothing-to-do is not treated as an answer", async () => {
  const { root, wt } = await initializedWorktree("improve");
  // Prose above the sentinel, but no user prompt driving the run: only a director question
  // promotes the reply to a summary; a role runner's bare nothing-to-do stays summary-less.
  const pi: PiRunResult = piRunResult({
    nothingToDo: true,
    finalText: "Nothing to do today.\n\nTUMWATER_NOTHING_TO_DO",
  });

  const { ctx } = makeCtx(root, wt, "improve", { pi });
  const outcome = await resolveRunVerdict(ctx);

  assert.equal(outcome?.result, "no_change");
  assert.equal(outcome?.summary, undefined);
});

test("a checkpoint-abort no_change is not a cut-off and its warning names the real cause", async () => {
  const { root, wt } = await initializedWorktree("improve");
  // BUGS.md 2026-11-16: a checkpoint's fire-and-forget compact() aborts the running turn, so
  // the run ends contentless with stopReason "aborted" and no compaction. noChangeArm must not
  // read that contentless final as a context-ceiling cut-off — the pre-fix code did — so the
  // run is an ordinary no_change and its warning names the abort, not the ceiling.
  const pi: PiRunResult = piRunResult({
    nothingToDo: false,
    finalText: "",
    finalMessageContentless: true,
    stopReason: "aborted",
    // compacted stays false: the abort means no compaction was ever written.
  });
  const { ctx, warns } = makeCtx(root, wt, "improve", { pi });
  const outcome = await resolveRunVerdict(ctx);

  assert.equal(outcome?.result, "no_change");
  assert.equal(outcome?.cutOff, undefined, "a checkpoint abort is not a context-ceiling cut-off");
  assert.equal(outcome?.undeclared, true, "the run declared no sentinel, so the warning stands");
  assert.equal(warns.length, 1);
  assert.match(warns[0]!, /checkpoint abort/, "the warning names the real cause");
  assert.doesNotMatch(warns[0]!, /likely cut off/, "...and does not blame the context ceiling");
});

test("a checkpoint-abort director run puts its issue prompt back in the queue and arms no resume", async () => {
  const { root, wt } = await initializedWorktree(DIRECTOR_ROLE);
  // BUGS.md 2026-11-22: the issues mirror queued this prompt, the run dequeued it, and a
  // checkpoint abort ended the run with no reply. A checkpoint abort is not a cut-off, so
  // noChangeArm used to re-queue nothing and the prompt was simply gone — the mirror then held
  // the issue out of its next offer. The prompt must come back, and it must come back for a
  // FRESH rerun: the session was never compacted, so no resume may be armed.
  const pi: PiRunResult = piRunResult({
    nothingToDo: false,
    finalText: "",
    finalMessageContentless: true,
    stopReason: "aborted",
  });
  const prompt = "GitHub issue #7 on o/r is open and no backlog entry mirrors it";
  const { ctx, state } = makeCtx(root, wt, DIRECTOR_ROLE, { pi, userPrompt: prompt });
  const outcome = await resolveRunVerdict(ctx);

  assert.equal(outcome?.result, "no_change");
  assert.equal(outcome?.cutOff, undefined, "still not classified as a context-ceiling cut-off");
  assert.deepEqual(queuedRolePrompts(root, DIRECTOR_ROLE), [prompt], "the prompt is back in the inbox");
  assert.ok(!state.resumePending, "an uncompacted session is never resumed");
  assert.equal(state.resumePromptFile, undefined, "and no resume prompt is recorded");
});

test("a checkpoint-abort role run returns its per-role prompt without arming a resume", async () => {
  const { root, wt } = await initializedWorktree("improve");
  // A role runner CAN carry a per-role user prompt (`tumwater prompt --role improve`). A
  // checkpoint abort is still unfulfilled work, so the prompt must come back — but the
  // session was never compacted, so it goes through the plain re-queue: no resume flag and no
  // resumePromptFile tying it to a session that must never be resumed.
  const pi: PiRunResult = piRunResult({
    nothingToDo: false,
    finalText: "",
    finalMessageContentless: true,
    stopReason: "aborted",
  });
  const prompt = "fix the flaky gate";
  const { ctx, state } = makeCtx(root, wt, "improve", { pi, userPrompt: prompt });
  const outcome = await resolveRunVerdict(ctx);

  assert.equal(outcome?.result, "no_change");
  assert.deepEqual(queuedRolePrompts(root, "improve"), [prompt], "the prompt is back in the role's queue");
  assert.ok(!state.resumePending, "an uncompacted session is never resumed");
  assert.equal(state.resumePromptFile, undefined, "and no resume prompt file is recorded");
});

test("a context-ceiling cut-off no_change arms a cut-off resume and blames the ceiling", async () => {
  const { root, wt } = await initializedWorktree("improve");
  // The opposite arm of the same fix: a ceiling cut-off ALSO ends contentless, but stops
  // normally and pi compacts it — so noChangeArm reads it as real, unfulfilled work (cutOff)
  // and its warning blames the ceiling. Same contentless final as a checkpoint abort; the two
  // arms differ only in cause, and a flip of the checkpointAborted test in diagnoseNoChange
  // would merge them into one wrong classification here.
  const pi: PiRunResult = piRunResult({
    nothingToDo: false,
    finalText: "",
    finalMessageContentless: true,
    stopReason: "length",
    compacted: true,
  });
  const { ctx, warns } = makeCtx(root, wt, "improve", { pi });
  const outcome = await resolveRunVerdict(ctx);

  assert.equal(outcome?.result, "no_change");
  assert.equal(outcome?.cutOff, true, "a ceiling cut-off is real, unfulfilled work");
  assert.equal(warns.length, 1);
  assert.match(warns[0]!, /likely cut off at the context ceiling/);
  assert.match(warns[0]!, /auto-compacted/);
  assert.doesNotMatch(warns[0]!, /checkpoint abort/);
});

test("a no_change run records its qa flow", async () => {
  const { root, wt } = await initializedWorktree("qa");
  const pi: PiRunResult = piRunResult({ nothingToDo: true, finalText: "TUMWATER_NOTHING_TO_DO" });

  const { ctx } = makeCtx(root, wt, "qa", { pi, flow: { flow: "status", result: "passed" } });
  const outcome = await resolveRunVerdict(ctx);

  assert.equal(outcome?.result, "no_change");
  assert.equal(readQaCoverage(root).status?.result, "passed");
});

test("a failed qa coverage write warns and the no_change run stands", async () => {
  const { root, wt } = await initializedWorktree("qa");
  const pi: PiRunResult = piRunResult({ nothingToDo: true, finalText: "TUMWATER_NOTHING_TO_DO" });

  const { ctx, warns } = makeCtx(root, wt, "qa", { pi, flow: { flow: "status", result: "passed" } });
  const undo = failRenameSyncOn(qaCoveragePath(root), "EACCES fake");
  let outcome;
  try {
    outcome = await resolveRunVerdict(ctx);
  } finally {
    undo();
  }

  assert.equal(outcome?.result, "no_change");
  assert.deepEqual(readQaCoverage(root), {});
  assert.equal(warns.length, 1);
  assert.match(warns[0]!, /qa flow "status" not recorded: EACCES fake/);
});

test("a no_change feedback run with filed records the ledger entry", async () => {
  const { root, wt } = await initializedWorktree("feedback");
  const pi: PiRunResult = piRunResult({ nothingToDo: true, finalText: "TUMWATER_NOTHING_TO_DO" });

  const { ctx } = makeCtx(root, wt, "feedback", { pi, filed: { issue: 12, title: "a bug" } });
  const outcome = await resolveRunVerdict(ctx);

  assert.equal(outcome?.result, "no_change");
  const filings = readFeedbackFilings(root);
  assert.equal(filings.length, 1);
  assert.equal(filings[0]!.issue, 12);
  assert.equal(filings[0]!.title, "a bug");
});

test("a no_change ci run with a CI line records its parity coverage", async () => {
  const { root, wt } = await initializedWorktree("ci");
  const pi: PiRunResult = piRunResult({ nothingToDo: true, finalText: "TUMWATER_NOTHING_TO_DO" });

  const { ctx } = makeCtx(root, wt, "ci", { pi, ci: { sha: "abc1234", result: "passed" } });
  const outcome = await resolveRunVerdict(ctx);

  assert.equal(outcome?.result, "no_change");
  const entry = readCiParity(root);
  assert.ok(entry, "the ci run's declared coverage is recorded");
  assert.equal(entry!.tip, "abc1234");
  assert.equal(entry!.result, "passed");
  assert.ok(fs.existsSync(ciParityPath(root)), "the ledger lives under .tumwater/state");
});

test("a cut-off ci run's CI line records nothing", async () => {
  const { root, wt } = await initializedWorktree("ci");
  // The run was truncated before declaring its outcome, so its mid-stream CI line must not
  // advance the coverage — the same guard qa's FLOW line carries.
  const pi: PiRunResult = piRunResult({
    nothingToDo: false,
    finalMessageContentless: true,
    finalText: "CI: abc1234 — passed",
  });
  const { ctx } = makeCtx(root, wt, "ci", { pi, ci: { sha: "abc1234", result: "passed" } });
  await resolveRunVerdict(ctx);
  assert.equal(readCiParity(root), null, "truncation is not a coverage the run declared");
});

test("a failed ci parity write warns and the no_change run stands", async () => {
  const { root, wt } = await initializedWorktree("ci");
  const pi: PiRunResult = piRunResult({ nothingToDo: true, finalText: "TUMWATER_NOTHING_TO_DO" });

  const { ctx, warns } = makeCtx(root, wt, "ci", { pi, ci: { sha: "abc1234", result: "passed" } });
  const undo = failRenameSyncOn(ciParityPath(root), "EACCES fake");
  let outcome;
  try {
    outcome = await resolveRunVerdict(ctx);
  } finally {
    undo();
  }

  assert.equal(outcome?.result, "no_change");
  assert.equal(readCiParity(root), null, "the ledger write failed");
  assert.equal(warns.length, 1);
  assert.match(warns[0]!, /ci parity not recorded: EACCES fake/);
});

test("a no_change ci run with a REMOTE line records its remote-CI verdict", async () => {
  const { root, wt } = await initializedWorktree("ci");
  const pi: PiRunResult = piRunResult({ nothingToDo: true, finalText: "TUMWATER_NOTHING_TO_DO" });

  const { ctx } = makeCtx(root, wt, "ci", {
    pi,
    remote: { repo: "znation/tumwater", sha: "3e450b0c4", result: "passed" },
  });
  const outcome = await resolveRunVerdict(ctx);

  assert.equal(outcome?.result, "no_change");
  const entry = readRemoteCi(root);
  assert.ok(entry, "the ci run's declared remote verdict is recorded");
  assert.equal(entry!.repo, "znation/tumwater");
  assert.equal(entry!.sha, "3e450b0c4");
  assert.equal(entry!.result, "passed");
  assert.ok(fs.existsSync(remoteCiPath(root)), "the ledger lives under .tumwater/state");
});

test("a cut-off ci run's REMOTE line records nothing", async () => {
  const { root, wt } = await initializedWorktree("ci");
  // Truncation is not a verdict the run declared, so the REMOTE line it left mid-stream must not
  // advance the ledger (the same guard the CI line carries).
  const pi: PiRunResult = piRunResult({
    nothingToDo: false,
    finalMessageContentless: true,
    finalText: "REMOTE: 3e450b0c4 — passed",
  });
  const { ctx } = makeCtx(root, wt, "ci", {
    pi,
    remote: { repo: "znation/tumwater", sha: "3e450b0c4", result: "passed" },
  });
  await resolveRunVerdict(ctx);
  assert.equal(readRemoteCi(root), null, "a cut-off run records no remote verdict");
});

test("a failed remote-CI ledger write warns and the no_change run stands", async () => {
  const { root, wt } = await initializedWorktree("ci");
  const pi: PiRunResult = piRunResult({ nothingToDo: true, finalText: "TUMWATER_NOTHING_TO_DO" });

  const { ctx, warns } = makeCtx(root, wt, "ci", {
    pi,
    remote: { repo: "znation/tumwater", sha: "3e450b0c4", result: "passed" },
  });
  const undo = failRenameSyncOn(remoteCiPath(root), "EACCES fake");
  let outcome;
  try {
    outcome = await resolveRunVerdict(ctx);
  } finally {
    undo();
  }

  assert.equal(outcome?.result, "no_change");
  assert.equal(readRemoteCi(root), null, "the ledger write failed");
  assert.equal(warns.length, 1);
  assert.match(warns[0]!, /remote CI result not recorded: EACCES fake/);
});

test("a cut-off feedback run with filed records nothing", async () => {
  const { root, wt } = await initializedWorktree("feedback");
  // A cut-off run was truncated before declaring its outcome: the FILED line it left mid-stream
  // is not a filing the run declared, exactly like the FLOW line (BUGS.md 2026-09-23).
  const pi: PiRunResult = piRunResult({
    nothingToDo: false,
    finalMessageContentless: true,
    finalText: "FILED: #12 — a bug",
  });
  const { ctx } = makeCtx(root, wt, "feedback", { pi, filed: { issue: 12, title: "a bug" } });
  const outcome = await resolveRunVerdict(ctx);

  assert.equal(outcome?.result, "no_change");
  assert.deepEqual(readFeedbackFilings(root), [], "a cut-off run records no filing");
});

test("a failed feedback ledger write warns and the no_change run stands", async () => {
  const { root, wt } = await initializedWorktree("feedback");
  const pi: PiRunResult = piRunResult({ nothingToDo: true, finalText: "TUMWATER_NOTHING_TO_DO" });

  const { ctx, warns } = makeCtx(root, wt, "feedback", { pi, filed: { issue: 12, title: "a bug" } });
  const undo = failRenameSyncOn(feedbackFilingsPath(root), "EACCES fake");
  let outcome;
  try {
    outcome = await resolveRunVerdict(ctx);
  } finally {
    undo();
  }

  assert.equal(outcome?.result, "no_change");
  assert.deepEqual(readFeedbackFilings(root), []);
  assert.equal(warns.length, 1);
  assert.match(warns[0]!, /feedback filing #12 not recorded: EACCES fake/);
});

test("a blind image read fails the run with an error naming the file and the model", async () => {
  const { root, wt } = await initializedWorktree("improve");
  // The runner killed the authoring run the moment its agent read an image its model cannot
  // see (plans/image-input.md "Failing the tick"): pi strips such images, so the run must
  // fail rather than let the agent answer about a picture it never saw.
  const pi: PiRunResult = piRunResult({
    ok: false,
    imageBlind: { path: "/x/shot.png" },
    errorMessage: "read /x/shot.png, but some-model cannot read images",
  });

  const { ctx, state, pending } = makeCtx(root, wt, "improve", { pi });
  const outcome = await resolveRunVerdict(ctx);

  assert.equal(outcome?.result, "error");
  assert.match(state.lastError ?? "", /\/x\/shot\.png/, "lastError names the image file");
  assert.match(state.lastError ?? "", /cannot read images/, "lastError names the model gap");
  assert.equal(pending.get(), null, "an imageBlind run is not resume-armed (nothing to resume)");
});

// Image-input reroute (plans/image-input.md part 4/5): when the role's tier is text-only but
// another configured tier (here strong) can read images, a blind read stops routing its work
// to that tier instead of failing. The verdict ends `aborted` with the `image-reroute` resume
// cause and records a one-shot marker the next run's model choice reads. These unit tests
// exercise the pure verdict decision with a fake pi; the role e2e (test/runner-2.test.ts) covers
// the next run actually running on the target.

test("a blind read on a text-only tier with a vision reroute target aborts as image-reroute", async () => {
  const { root, wt } = await initializedWorktree("feature");
  // The feature role rides the default tier (text-only local/text); strong reads images
  // (local/vision). The models.json sits in the suite's scratch pi-agent dir.
  writeConfig(root, { model: { default: "local/text", strong: "local/vision" } });
  const config = loadConfig(root);
  const models = path.join(process.env.PI_CODING_AGENT_DIR ?? "", "models.json");
  writeFileDeep(models,
    JSON.stringify({ providers: { local: { models: [{ id: "text" }, { id: "vision", input: ["text", "image"] }] } } }),
  );

  const pi: PiRunResult = piRunResult({
    ok: false,
    imageBlind: { path: "/x/s.png" },
    errorMessage: "read /x/s.png, but local/text cannot read images",
  });
  const { ctx, state } = makeCtx(root, wt, "feature", {
    pi,
    config,
    runModel: "local/text",
    rerouteRegime: "primary",
  });
  const outcome = await resolveRunVerdict(ctx);

  assert.equal(outcome?.result, "aborted");
  assert.equal(outcome?.resumeCause, "image-reroute");
  assert.equal(state.imageReroute?.tier, "strong");
  assert.equal(state.imageReroute?.model, "vision");
  assert.equal(state.imageReroute?.from, "local/text");
  assert.equal(state.imageReroute?.path, "/x/s.png");
  assert.match(state.lastError ?? "", /rerouting to strong/);
  // The verdict re-queues the prompt for a prompt-driven reroute; a bare role runner has none.
  // (applyRunOutcome, exercised in the role e2e, arms the prompt resume + nextRunAt.)
});

test("a blind read during an already-rerouted run fails instead of rerouting a second time", async () => {
  const { root, wt } = await initializedWorktree("feature");
  writeConfig(root, { model: { default: "local/text", strong: "local/vision" } });
  const config = loadConfig(root);
  const models = path.join(process.env.PI_CODING_AGENT_DIR ?? "", "models.json");
  writeFileDeep(models,
    JSON.stringify({ providers: { local: { models: [{ id: "text" }, { id: "vision", input: ["text", "image"] }] } } }),
  );

  const pi: PiRunResult = piRunResult({
    ok: false,
    imageBlind: { path: "/x/s.png" },
    errorMessage: "read /x/s.png, but local/vision cannot read images",
  });
  const { ctx, state } = makeCtx(root, wt, "feature", {
    pi,
    config,
    runModel: "local/vision",
  });
  // The run already started on the target (runPhase set this when it routed the reroute).
  state.imageRerouteActive = true;
  const outcome = await resolveRunVerdict(ctx);

  assert.equal(outcome?.result, "error", "a rerouted run's blind read fails, no second hop");
  assert.equal(state.imageReroute, undefined, "no new reroute marker is set");
  assert.match(state.lastError ?? "", /cannot read images/);
});

test("a blind read onto a built-in vision tier that pi lists as reading images aborts as image-reroute", async () => {
  const { root, wt } = await initializedWorktree("feature");
  // strong names a pair models.json does not define; only the saved `pi --list-models`
  // listing says it reads images.
  writeConfig(root, { model: { default: "local/text", strong: "builtin/vision-x" } });
  const config = loadConfig(root);
  const models = path.join(process.env.PI_CODING_AGENT_DIR ?? "", "models.json");
  writeFileDeep(models, JSON.stringify({ providers: { local: { models: [{ id: "text" }] } } }));
  const pi: PiRunResult = piRunResult({
    ok: false,
    imageBlind: { path: "/x/s.png" },
    errorMessage: "read /x/s.png, but local/text cannot read images",
  });
  const run = async () => {
    const { ctx, state } = makeCtx(root, wt, "feature", { pi, config, runModel: "local/text", rerouteRegime: "primary" });
    return { outcome: await resolveRunVerdict(ctx), state };
  };

  const unlisted = await run();
  assert.equal(unlisted.outcome?.result, "error", "no listing: no reroute target");
  assert.equal(unlisted.state.imageReroute, undefined);

  writePiListedModels(root, { "builtin/vision-x": true });
  const listed = await run();
  assert.equal(listed.outcome?.result, "aborted");
  assert.equal(listed.outcome?.resumeCause, "image-reroute");
  assert.equal(listed.state.imageReroute?.tier, "strong");
  assert.equal(listed.state.imageReroute?.model, "vision-x");
});
// The two kill flags the quiet watchdog sets (src/pi/pi-watchdogs.ts), read back from the run
// result, both end `quiet_killed` so applyRunOutcome resumes the intact session and worktree
// edits promptly. The per-call stall-kill names its cause ("stalled-tool") because that run
// WAS making progress (PLANS.md 2026-11-11); the total-silence quiet kill leaves the cause
// unset, so the runner falls back to its "hung-tool" default.
test("a stalled-tool-call run ends quiet_killed carrying the stalled-tool cause", async () => {
  const { root, wt } = await initializedWorktree("improve");
  const pi = piRunResult({
    ok: false,
    stallKilled: true,
    stallKilledLabel: "sleep 999",
    errorMessage: "killed as stalled tool call sleep 999: no activity for over 3600s",
  });
  const { ctx } = makeCtx(root, wt, "improve", { pi });
  const outcome = await resolveRunVerdict(ctx);
  assert.equal(outcome?.result, "quiet_killed");
  assert.equal(outcome?.resumeCause, "stalled-tool", "the progressing run names its own cause");
});
test("a total-silence quiet-killed run ends quiet_killed with no cause (the hung-tool default)", async () => {
  const { root, wt } = await initializedWorktree("improve");
  const pi = piRunResult({ ok: false, quietKilled: true });
  const { ctx } = makeCtx(root, wt, "improve", { pi });
  const outcome = await resolveRunVerdict(ctx);
  assert.equal(outcome?.result, "quiet_killed");
  assert.equal(outcome?.resumeCause, undefined, "no named cause: the runner uses its hung-tool default");
});

// The no-decision question sweep (PLANS.md's No-decision mode part 3/3): resolveRunVerdict's
// queueNoDecisionSweep call — beside the request consumers, before every staging path — queues
// one director prompt when a role run's worktree left more open QUESTIONS.md questions than
// main's copy, and only with autoDecide on. Each test puts a REAL question file on disk, so
// removing the autoDecide gate or the director-role exclusion fails the test.

const ONE_OPEN_QUESTION = `# Questions

## Open

### Should the widget ship blue? (asked 2026-12-19 by the qa role)
The options and the asker's recommendation.

## Answered

_None yet._
`;

test("with autoDecide on, a role run that added an open question queues one director sweep prompt", async () => {
  const { root, wt } = await initializedWorktree("improve");
  fs.writeFileSync(path.join(wt, "QUESTIONS.md"), ONE_OPEN_QUESTION);

  const { ctx } = makeCtx(root, wt, "improve", { config: { ...loadConfig(root), autoDecide: true } });
  const outcome = await resolveRunVerdict(ctx);
  assert.equal(outcome, null, "the verdict is unaffected — the run stays fulfillable for staging");
  const queued = queuedRolePrompts(root, "director");
  assert.equal(queued.length, 1, "exactly one director prompt");
  assert.ok(queued[0]!.includes("Should the widget ship blue?"), "the prompt names the new question");
});

test("with autoDecide off or absent, the same run queues nothing", async () => {
  const { root, wt } = await initializedWorktree("improve");
  fs.writeFileSync(path.join(wt, "QUESTIONS.md"), ONE_OPEN_QUESTION);

  const off = makeCtx(root, wt, "improve", { config: { ...loadConfig(root), autoDecide: false } });
  await resolveRunVerdict(off.ctx);
  assert.deepEqual(queuedRolePrompts(root, "director"), []);

  // The unit harness's ctx carries no config at all: the optional read gates the sweep too.
  const bare = makeCtx(root, wt, "improve");
  await resolveRunVerdict(bare.ctx);
  assert.deepEqual(queuedRolePrompts(root, "director"), []);
});

test("a director run that added a question never queues a sweep prompt for itself", async () => {
  const { root, wt } = await initializedWorktree(DIRECTOR_ROLE);
  fs.writeFileSync(path.join(wt, "QUESTIONS.md"), ONE_OPEN_QUESTION);

  const { ctx } = makeCtx(root, wt, DIRECTOR_ROLE, { config: { ...loadConfig(root), autoDecide: true } });
  await resolveRunVerdict(ctx);
  assert.deepEqual(queuedRolePrompts(root, "director"), [], "the director role is excluded at the call site");
});

test("a failed sweep queue warns and never blocks the verdict", async () => {
  const { root, wt } = await initializedWorktree("improve");
  fs.writeFileSync(path.join(wt, "QUESTIONS.md"), ONE_OPEN_QUESTION);
  const { ctx, warns } = makeCtx(root, wt, "improve", { config: { ...loadConfig(root), autoDecide: true } });

  // The queue write is the verdict's only rename: fail it for the duration and the sweep's
  // catch turns the throw into the warning — the verdict itself stands.
  const undo = patchFsMethod("renameSync", () => () => {
    throw new Error("inbox broken");
  });
  let outcome: unknown = null;
  try {
    outcome = await resolveRunVerdict(ctx);
  } finally {
    undo();
  }
  assert.equal(outcome, null, "staging is never blocked by a failed sweep queue");
  assert.equal(warns.length, 1, "exactly one warning");
  assert.match(warns[0]!, /no-decision sweep failed: inbox broken/);
  assert.deepEqual(queuedRolePrompts(root, "director"), []);
});
