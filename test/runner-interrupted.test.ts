/** The runner e2e suite's interrupted-run slice — runs that end without a normal commit:
 * cut-offs at the context ceiling (and their resume-streak limit), aborted runs, the resumes
 * that continue their sessions, and quiet-killed hangs. Extracted from runner.test.ts
 * (2026-09-30) so the topic has a name instead of a row in a grab-bag. The suite's slices run
 * one test FILE per process (each file gets its own process and PATH, which fakePi's global
 * PATH swap requires — see runner.test.ts's header), so this file runs in parallel with the
 * others. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { defaultConfig } from "../src/config/config.js";
import { dequeueRolePrompt, enqueueRolePrompt, inboxSize } from "../src/inbox/inbox.js";
import { DIRECTOR_ROLE } from "../src/roles/roles.js";
import { nextIssuePrompt } from "../src/github/issue-queue.js";
import { ISSUE_RETRY_HOLD_MS, readGithubIssues, writeGithubIssues } from "../src/github/github-issues-state.js";
import { piLogPath, rejectedRefName, sessionDir, mergeRefName } from "../src/paths.js";
import { recordSession } from "../src/agent/session-ledger.js";
import { setRef } from "../src/git/git.js";
import { revisionRoundOf } from "../src/run/commit-message.js";
import { eventsOfType } from "./fixtures/log-fixtures.js";
import { makeRoleRunner, roleWt, waitForRoleFile } from "./fixtures/runner-fixtures.js";
import { mergeHead } from "./fixtures/orchestrator-fixtures.js";
import { initializedRepo, mainSha, pinOffMain, tmpdir, sh } from "./fixtures/repo-fixtures.js";
import { fakePi, logFlagsTo, logPromptsTo, readRunBlocks, withPi } from "./fakes/fake-pi.js";
import { waitForLogLines, watchdogClock } from "./helpers/wait.js";
import { APPROVE_PI, assistantLine, thinkingOnlyLine } from "./fixtures/pi-events.js";

/** One "improve" run against a fake pi that writes `partial.txt` then hangs: wait for the
 * edit to land, abort the run, and assert it settled as `"aborted"`. The fake pi is stopped
 * before return, so the caller can install its next one. The abort waits for the edit rather
 * than a fixed timer: under parallel load a timer can fire before the fake pi even starts,
 * leaving no edits for the following run to keep. */
async function abortHungImproveRun(repo: string): Promise<void> {
  const restore = fakePi(`echo partial > partial.txt\nexec sleep 30`);
  try {
    const controller = new AbortController();
    const runner = makeRoleRunner(repo, "improve", defaultConfig(), "main", controller.signal);
    const pendingRun = runner.run();
    try {
      await waitForRoleFile(repo, "improve", "partial.txt");
    } catch (err) {
      controller.abort(); // don't leave the hung fake pi running after a wait timeout
      throw err;
    }
    controller.abort();
    assert.equal((await pendingRun).result, "aborted");
  } finally {
    restore();
  }
}

/** Plant the aborted "improve" run's pi session file — the fake pi writes none, so the
 * resume/handoff check has one to find. Returns the session dir for the handoff seed. */
function seedInterruptedPiSession(repo: string): string {
  const dir = sessionDir(repo, "improve");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "interrupted.jsonl"), "{}\n");
  return dir;
}

/** Seed that interrupted session and then record a NEWER author ledger line from another
 * agent (claude), so the newest author session is not the run's to --continue and the run
 * hands off to a fresh session instead. */
function seedInterruptedHandoffSession(repo: string): void {
  const dir = seedInterruptedPiSession(repo);
  recordSession(dir, {
    agent: "claude",
    id: "c",
    kind: "author",
    name: "n",
    cwd: roleWt(repo, "improve"),
    at: Date.now(),
  });
}

test("a run cut off at the context ceiling warns, skips backoff, and resumes", async () => {
  const repo = await initializedRepo();
  // Replays the observed incident: mid-run text, then a thinking-only final message
  // (generation truncated by an output clamp but reported as a normal stop), then pi
  // compacting the session at end of run. No changes, no sentinel.
  await withPi(
    `printf '%s\n' '${assistantLine("Now git.ts:")}'\n` +
      `printf '%s\n' '${thinkingOnlyLine("git.ts looks clean. Next", { output: 16 })}'\n` +
      `printf '%s\n' '${JSON.stringify({ type: "compaction_start", reason: "threshold" })}'\n` +
      `printf '%s\n' '${JSON.stringify({ type: "compaction_end", reason: "threshold", result: { summary: "compacted" }, aborted: false })}'`,
    async () => {
      const runner = makeRoleRunner(repo, "clean");
      assert.equal((await runner.run()).result, "no_change");
      const [warning] = eventsOfType(repo, "warning");
      assert.ok(warning, "expected exactly one warning");
      assert.match(String(warning.message), /cut off at the context ceiling/);
      assert.match(String(warning.message), /auto-compacted/);
      assert.doesNotMatch(String(warning.message), /no assistant text/);
      // The work survives in the compacted session: resume it promptly, no idle backoff.
      assert.equal(runner.state.resumePending, true, "the next run resumes the compacted session");
      assert.equal(runner.state.backoffSeconds, 0, "a cut-off is not idleness");
      assert.equal(runner.state.cutOffStreak, 1);
    },
  );
});

test("cut-off resumes stop after the streak limit and fall back to backoff", async () => {
  const repo = await initializedRepo();
  // Every run gets cut off; a session file exists so resumes are actually attempted.
  const argsFile = path.join(tmpdir(), "argv.log");
  await withPi(
    [logFlagsTo(argsFile), `printf '%s\n' '${thinkingOnlyLine("cut off again", { output: 16 })}'`].join(
      "\n",
    ),
    async () => {
      fs.mkdirSync(sessionDir(repo, "perf"), { recursive: true });
      fs.writeFileSync(path.join(sessionDir(repo, "perf"), "s.jsonl"), "{}\n");
      const runner = makeRoleRunner(repo, "perf");
      for (let i = 1; i <= 3; i++) {
        assert.equal((await runner.run()).result, "no_change");
        assert.equal(runner.state.resumePending, true, `cut-off ${i} still resumes`);
        assert.equal(runner.state.cutOffStreak, i);
        assert.equal(runner.state.backoffSeconds, 0);
      }
      // Fourth consecutive cut-off: the task is not converging — give up and back off.
      assert.equal((await runner.run()).result, "no_change");
      assert.equal(runner.state.resumePending, false, "past the limit the role stops resuming");
      assert.ok(runner.state.backoffSeconds > 0, "and backs off normally");
      const runs = fs.readFileSync(argsFile, "utf8").trim().split("\n");
      assert.ok(!runs[0]?.includes("--continue"), "first run was fresh");
      for (const later of runs.slice(1)) assert.ok(later.includes("--continue"), "resumes continued the session");
    },
  );
});

test("a checkpoint abort whose compaction never completed is not a cut-off and arms no resume", async () => {
  const repo = await initializedRepo();
  // The shape pi 1.5.2 really produces (BUGS.md 2026-11-18): the accepted checkpoint aborts
  // the running turn (a contentless assistant message, stopReason "aborted"), pi's
  // fire-and-forget compact() emits a lone compaction_start, and pi exits before any
  // compaction_end — so no compaction entry was ever written and the session must NOT be
  // resumed as compacted. Before the fix the parser marked the run compacted on the start,
  // the warning blamed the context ceiling, and the resume bridge claimed a summary that
  // does not exist.
  const abortedTurn = JSON.stringify({
    type: "message_end",
    message: {
      role: "assistant",
      content: [{ type: "thinking", thinking: "checkpoint recorded" }],
      usage: { totalTokens: 5000, output: 12, cost: { total: 0 } },
      stopReason: "aborted",
    },
  });
  await withPi(
    `printf '%s\n' '${abortedTurn}'\n` +
      `printf '%s\n' '${JSON.stringify({ type: "compaction_start", reason: "manual" })}'`,
    async () => {
      const runner = makeRoleRunner(repo, "clean");
      assert.equal((await runner.run()).result, "no_change");
      const [warning] = eventsOfType(repo, "warning");
      assert.ok(warning, "expected exactly one warning");
      assert.match(String(warning.message), /checkpoint abort/);
      assert.doesNotMatch(String(warning.message), /cut off at the context ceiling/);
      assert.doesNotMatch(String(warning.message), /auto-compacted/);
      assert.ok(!runner.state.resumePending, "a session that was never compacted is not resumed");
    },
  );
});

test("a checkpoint-aborted director run on an issue prompt returns it and shortens the mirror's hold", async () => {
  const repo = await initializedRepo();
  // BUGS.md 2026-11-22, both halves. The mirror queued this issue prompt and recorded the
  // issue in the ledger; the run dequeued it and died on a checkpoint abort with no reply.
  // Before the fix the prompt was gone (no re-queue on the checkpoint-abort path) and the
  // ledger's 24 h `queued` record held the issue out of the next offer for a full day.
  const prompt = "GitHub issue #12 on o/r is open and no backlog entry mirrors it";
  const now = Date.now();
  writeGithubIssues(repo, {
    repo: "o/r",
    branch: "main",
    checkedAt: now,
    gh: "ok",
    open: [
      {
        number: 12,
        title: "Crash on start",
        url: "https://github.com/o/r/issues/12",
        author: "maintainer",
        trusted: true,
        mirrored: false,
        labels: [],
        updatedAt: "2026-11-20T00:00:00Z",
      },
    ],
    queued: { "12": { at: now - 3 * 60 * 60 * 1000, updatedAt: "2026-11-20T00:00:00Z" } },
  });
  const abortedTurn = JSON.stringify({
    type: "message_end",
    message: {
      role: "assistant",
      content: [{ type: "thinking", thinking: "checkpoint recorded" }],
      usage: { totalTokens: 40000, output: 8, cost: { total: 0 } },
      stopReason: "aborted",
    },
  });
  await withPi(
    `printf '%s\n' '${abortedTurn}'\n` +
      `printf '%s\n' '${JSON.stringify({ type: "compaction_start", reason: "manual" })}'`,
    async () => {
      enqueueRolePrompt(repo, DIRECTOR_ROLE, prompt);
      const runner = makeRoleRunner(repo, "director");
      assert.equal((await runner.run()).result, "no_change");
      assert.equal(inboxSize(repo, DIRECTOR_ROLE), 1, "the unfulfilled issue prompt is back in the inbox");
      assert.equal(dequeueRolePrompt(repo, DIRECTOR_ROLE), prompt, "and it is the same prompt, rerun fresh");
      assert.ok(!runner.state.resumePending, "an uncompacted session is never resumed");
      // The mirror's hold restarts at the release and shortens to one retry interval: not the
      // 24 h default, and not immediately either — the returned prompt is being retried, so
      // re-offering now would queue a second copy of the same issue.
      const held = readGithubIssues(repo)?.queued?.["12"];
      assert.equal(held?.recheckAfterMs, ISSUE_RETRY_HOLD_MS);
      assert.ok(held !== undefined && held.at >= now, "the hold restarts at the release");
      assert.equal(
        nextIssuePrompt(readGithubIssues(repo)!, new Set(), [], held!.at),
        null,
        "the issue waits the retry interval",
      );
      assert.equal(
        nextIssuePrompt(readGithubIssues(repo)!, new Set(), [], held!.at + ISSUE_RETRY_HOLD_MS)?.issue,
        12,
        "then the next poll can re-offer it",
      );
    },
  );
});

test("a director run that commits without an ISSUE line keeps the mirror's timed hold", async () => {
  const repo = await initializedRepo();
  // The other arm of the same release: a director run that committed its mirroring entry but
  // wrote no `ISSUE:` line must NOT be re-offered while that change is still waiting to merge,
  // or the same issue gets mirrored twice. Its pinned result restores the record's timed hold —
  // here a retry release from an earlier unsettled run has already shortened it, so the plain
  // shortened span would re-offer the issue within the hour.
  const now = Date.now();
  writeGithubIssues(repo, {
    repo: "o/r",
    branch: "main",
    checkedAt: now,
    gh: "ok",
    open: [
      {
        number: 12,
        title: "Crash on start",
        url: "https://github.com/o/r/issues/12",
        author: "maintainer",
        trusted: true,
        mirrored: false,
        labels: [],
        updatedAt: "2026-11-20T00:00:00Z",
      },
    ],
    queued: {
      "12": {
        at: now - 10 * 60 * 1000,
        updatedAt: "2026-11-20T00:00:00Z",
        recheckAfterMs: ISSUE_RETRY_HOLD_MS,
      },
    },
  });
  const script = [
    APPROVE_PI,
    `printf '%s\n' '${assistantLine("ok\nSUMMARY: mirror the issue")}'`,
    `echo entry > entry.txt`,
  ].join("\n");
  await withPi(script, async () => {
    enqueueRolePrompt(repo, DIRECTOR_ROLE, "GitHub issue #12 on o/r is open and no backlog entry mirrors it");
    const runner = makeRoleRunner(repo, "director");
    assert.equal((await runner.run()).result, "queued", "the run pinned a change");
    const held = readGithubIssues(repo)?.queued?.["12"];
    assert.equal(held?.recheckAfterMs, undefined, "the shortened retry hold is gone");
    assert.ok(held !== undefined && held.at >= now, "the timed hold restarts at the pinned run");
    assert.equal(
      nextIssuePrompt(readGithubIssues(repo)!, new Set(), [], now + ISSUE_RETRY_HOLD_MS),
      null,
      "and the issue is still held past the shortened span",
    );
  });
});

test("a cut-off director run re-queues the user prompt instead of resuming", async () => {
  const repo = await initializedRepo();
  await withPi(`printf '%s\n' '${thinkingOnlyLine("was routing the request", { output: 16 })}'`, async () => {
    enqueueRolePrompt(repo, DIRECTOR_ROLE, "add a widget");
    const runner = makeRoleRunner(repo, "director");
    assert.equal((await runner.run()).result, "no_change");
    assert.equal(inboxSize(repo, DIRECTOR_ROLE), 1, "the truncated prompt was not fulfilled: back in the inbox");
    assert.equal(dequeueRolePrompt(repo, DIRECTOR_ROLE), "add a widget");
    assert.ok(!runner.state.resumePending, "the director reruns the prompt fresh");
    assert.equal(runner.resumes, false, "the director never resumes: the restart drain waits it out");
  });
});

test("an aborted run merges nothing, does not back off, and marks itself resumable", async () => {
  const repo = await initializedRepo();
  // Writes a half-done change, then hangs until killed. `exec` so SIGTERM reaches sleep.
  await withPi(`echo partial > partial.txt\nexec sleep 30`, async () => {
    const controller = new AbortController();
    const runner = makeRoleRunner(repo, "improve", defaultConfig(), "main", controller.signal);
    const before = mainSha(repo);
    setTimeout(() => controller.abort(), 300);
    const outcome = await runner.run();
    assert.equal(outcome.result, "aborted");
    assert.equal(mainSha(repo), before, "nothing merges on main");
    assert.ok(!fs.existsSync(path.join(repo, "partial.txt")));
    assert.equal(runner.state.backoffSeconds, 0);
    assert.ok(runner.state.nextRunAt <= Date.now(), "resumes promptly on restart");
    assert.equal(runner.state.resumePending, true, "the next run will resume this one");
    assert.equal(runner.resumes, true, "a role run is the drain's abortable kind");
  });
});

test("a resumed run continues the interrupted session and keeps the worktree edits", async () => {
  const repo = await initializedRepo();
  const argsFile = path.join(tmpdir(), "argv.log");
  await abortHungImproveRun(repo);
  let restore = () => {};
  try {
    // The aborted run's pi session is on disk (the fake pi writes none, so seed one).
    seedInterruptedPiSession(repo);

    // Next launch: a new runner (state comes from disk) resumes and finishes the task.
    restore = fakePi(
      [
        // The resumed run's commit goes through the review gate before merging.
        APPROVE_PI,
        logFlagsTo(argsFile),
        `printf '%s\n' '${assistantLine("done\nSUMMARY: finish the partial work")}'`,
      ].join("\n"),
    );
    const resumed = makeRoleRunner(repo, "improve");
    assert.equal(resumed.state.resumePending, true, "the flag survives the restart");
    const outcome = await resumed.run();
    assert.equal(outcome.result, "queued");
    assert.equal(await mergeHead(repo, resumed, defaultConfig(), "improve"), "changed");
    const run = fs.readFileSync(argsFile, "utf8").trim();
    assert.ok(run.includes("--continue"), "the resume continues the interrupted session");
    assert.ok(!run.includes(" -n"), "no fresh session is started");
    assert.ok(fs.existsSync(path.join(repo, "partial.txt")), "the interrupted edits merged on main");
    assert.equal(resumed.state.resumePending, false, "the flag is consumed");
    assert.equal(eventsOfType(repo, "resume").length, 1);
  } finally {
    restore();
  }
});

// plans/agent-backends.md "Sessions": when the newest author session in the dir belongs to
// another agent, pi's --continue would reach a session that is not this run's. The run must
// run a FRESH session over the same unreset worktree, and the bridge must point it at the
// interrupted edits so a fresh context does not silently overwrite or abandon them.
test("a cross-agent handoff runs fresh and keeps the interrupted worktree edits", async () => {
  const repo = await initializedRepo();
  const argsFile = path.join(tmpdir(), "argv.log");
  await abortHungImproveRun(repo);
  let restore = () => {};
  try {
    // The aborted run wrote its own pi session and ledger line; append a NEWER author line for
    // another agent. The newest author session is now not this run's to --continue.
    seedInterruptedHandoffSession(repo);

    // The handoff runs a fresh session and finishes the task; it must not --continue, and its
    // prompt must carry the handoff bridge.
    restore = fakePi(
      [
        APPROVE_PI,
        logPromptsTo(argsFile),
        `printf '%s\n' '${assistantLine("done\nSUMMARY: finish the partial work")}'`,
      ].join("\n"),
    );
    const resumed = makeRoleRunner(repo, "improve");
    assert.equal(resumed.state.resumePending, true, "the flag survives the restart");
    const outcome = await resumed.run();
    assert.equal(outcome.result, "queued");
    assert.equal(await mergeHead(repo, resumed, defaultConfig(), "improve"), "changed");
    const run = readRunBlocks(argsFile).join("\n");
    assert.ok(!run.includes("--continue"), "the handoff starts a fresh session");
    assert.match(
      run,
      /uncommitted edits are in your worktree/,
      "the bridge points the fresh run at the kept edits",
    );
    assert.ok(fs.existsSync(path.join(repo, "partial.txt")), "the kept edit merged on main");
    assert.equal(resumed.state.resumePending, false, "the flag is consumed");
  } finally {
    restore();
  }
});

// plans/agent-backends.md "Sessions" + plans/revise-rejected.md: a handoff over an interrupted
// revision already holds the applied rejected diff in its kept worktree. Re-cherry-picking it
// collides with those edits, fails, and resets the worktree to main — destroying the revision.
// The handoff must instead carry the round the way a resume does, with no re-apply.
test("a cross-agent handoff over an interrupted revision keeps its edits and carries the round", async () => {
  const repo = await initializedRepo();
  const argsFile = path.join(tmpdir(), "argv.log");
  await abortHungImproveRun(repo);
  let restore = () => {};
  try {
    // The rejected diff adds the very path the kept edit left untracked, so a re-apply
    // collides and resets the worktree — the exact regression this test pins.
    const sha = pinOffMain(
      repo,
      (d) => fs.writeFileSync(path.join(d, "partial.txt"), "rejected\n"),
      "the rejected work",
    );
    await setRef(repo, rejectedRefName("improve"), sha);
    // The aborted run's session, then a NEWER author line for another agent: the newest author
    // session is not this run's to --continue, so the run hands off.
    seedInterruptedHandoffSession(repo);

    restore = fakePi(
      [
        APPROVE_PI,
        logPromptsTo(argsFile),
        `printf '%s\n' '${assistantLine("done\nSUMMARY: finish the interrupted revision")}'`,
      ].join("\n"),
    );
    const resumed = makeRoleRunner(repo, "improve");
    resumed.state.resumePending = true;
    resumed.state.revision = { sha, round: 1, at: Date.now() };
    resumed.state.lastReview = { verdict: "reject", reasons: ["fix it"], head: sha, at: Date.now() };
    assert.equal((await resumed.run()).result, "queued");
    assert.equal(eventsOfType(repo, "revision").length, 0, "no re-apply runs on a handoff");
    // The handoff is a FRESH session and run-prompt suppresses the rejected-review note while
    // state.revision is set, so the revision note must ride this run's prompt.
    const run = readRunBlocks(argsFile).join("\n");
    assert.match(run, /is revision 1\b/, "the fresh handoff is told it is revising the rejected change");
    assert.match(run, /fix it/, "the fresh handoff receives the review objections");
    assert.equal(
      revisionRoundOf(sh(repo, "git", "log", "-1", "--format=%B", sh(repo, "git", "rev-parse", mergeRefName("improve")))),
      1,
      "the handoff's commit carries the round a pin-only merge reads back",
    );
    assert.equal(await mergeHead(repo, resumed, defaultConfig(), "improve"), "changed");
    assert.ok(
      fs.existsSync(path.join(repo, "partial.txt")),
      "the handoff must not reset the interrupted revision's edits",
    );
  } finally {
    restore();
  }
});

// The conflict-hand-back block is guarded by !resuming so a resume does not re-apply a merged
// diff onto its kept worktree; a handoff keeps the worktree too, so it must be guarded the same
// way — re-applying collides with the kept edits, fails, and resets them.
test("a cross-agent handoff does not re-apply a pending conflict hand-back", async () => {
  const repo = await initializedRepo();
  await abortHungImproveRun(repo);
  let restore = () => {};
  try {
    const sha = pinOffMain(
      repo,
      (d) => fs.writeFileSync(path.join(d, "partial.txt"), "handed back\n"),
      "the handed-back work",
    );
    seedInterruptedHandoffSession(repo);

    restore = fakePi(
      [APPROVE_PI, `printf '%s\n' '${assistantLine("done\nSUMMARY: finish the interrupted work")}'`].join("\n"),
    );
    const resumed = makeRoleRunner(repo, "improve");
    resumed.state.resumePending = true;
    resumed.state.conflictHandback = { sha, at: Date.now(), reason: "merge", applied: false };
    assert.equal((await resumed.run()).result, "queued");
    assert.equal(
      resumed.state.conflictHandback?.applied,
      false,
      "the pending hand-back is left for a fresh run",
    );
    assert.equal(
      eventsOfType(repo, "conflict_handback").length,
      0,
      "the handoff does not touch the pending hand-back",
    );
    assert.equal(await mergeHead(repo, resumed, defaultConfig(), "improve"), "changed");
    assert.ok(
      fs.existsSync(path.join(repo, "partial.txt")),
      "the handoff must not reset the kept edits by re-applying the hand-back",
    );
  } finally {
    restore();
  }
});

// BUGS.md (fixed 2026-10-09): a handoff runs a FRESH session, so an already-applied conflict
// hand-back must be re-explained — the fresh run meets the marker-bearing files in its kept
// worktree with none of the interrupted session's context that carried the note.
test("a cross-agent handoff re-sends an already-applied merge hand-back note", async () => {
  const repo = await initializedRepo();
  const argsFile = path.join(tmpdir(), "argv.log");
  await abortHungImproveRun(repo);
  let restore = () => {};
  try {
    const sha = pinOffMain(
      repo,
      (d) => fs.writeFileSync(path.join(d, "partial.txt"), "handed back\n"),
      "the handed-back work",
    );
    // The interrupted run had already applied the hand-back: the markers are in the kept
    // worktree as ordinary edits (applyWithConflicts reset the index).
    fs.writeFileSync(
      path.join(roleWt(repo, "improve"), "partial.txt"),
      "<<<<<<< HEAD\npartial\n=======\nhanded back\n>>>>>>> abc\n",
    );
    seedInterruptedHandoffSession(repo);

    restore = fakePi(
      [
        APPROVE_PI,
        logPromptsTo(argsFile),
        `printf '%s\n' '${assistantLine("done\nSUMMARY: resolve the hand-back")}'`,
      ].join("\n"),
    );
    const resumed = makeRoleRunner(repo, "improve");
    resumed.state.resumePending = true;
    resumed.state.conflictHandback = { sha, at: Date.now(), reason: "merge", applied: true };
    assert.equal((await resumed.run()).result, "queued");
    const run = readRunBlocks(argsFile).join("\n");
    assert.match(run, /<conflict-handback>/, "the fresh handoff is told about the hand-back");
    assert.match(run, /could not be merged/, "the note names the merge hand-back");
    assert.match(run, /partial\.txt/, "the note names the marker-bearing file");
  } finally {
    restore();
  }
});

// The revision-with-conflicts variant: the interrupted run applied a revision hand-back, so a
// fresh handoff must carry BOTH the revision note and the conflict-handback note.
test("a cross-agent handoff over an applied revision conflict carries both notes", async () => {
  const repo = await initializedRepo();
  const argsFile = path.join(tmpdir(), "argv.log");
  await abortHungImproveRun(repo);
  let restore = () => {};
  try {
    const sha = pinOffMain(
      repo,
      (d) => fs.writeFileSync(path.join(d, "partial.txt"), "rejected\n"),
      "the rejected work",
    );
    fs.writeFileSync(
      path.join(roleWt(repo, "improve"), "partial.txt"),
      "<<<<<<< HEAD\npartial\n=======\nrejected\n>>>>>>> abc\n",
    );
    seedInterruptedHandoffSession(repo);

    restore = fakePi(
      [
        APPROVE_PI,
        logPromptsTo(argsFile),
        `printf '%s\n' '${assistantLine("done\nSUMMARY: resolve the revision conflict")}'`,
      ].join("\n"),
    );
    const resumed = makeRoleRunner(repo, "improve");
    resumed.state.resumePending = true;
    resumed.state.revision = { sha, round: 1, at: Date.now() };
    resumed.state.lastReview = { verdict: "reject", reasons: ["fix it"], head: sha, at: Date.now() };
    resumed.state.conflictHandback = {
      sha,
      at: Date.now(),
      reason: "revision",
      round: 1,
      applied: true,
    };
    assert.equal((await resumed.run()).result, "queued");
    const run = readRunBlocks(argsFile).join("\n");
    assert.match(run, /is revision 1\b/, "the fresh handoff is told it is revising");
    assert.match(run, /<conflict-handback>/, "the fresh handoff is told about the markers too");
    assert.match(run, /no longer applies cleanly/, "the note names the revision hand-back");
    assert.equal(
      revisionRoundOf(sh(repo, "git", "log", "-1", "--format=%B", sh(repo, "git", "rev-parse", mergeRefName("improve")))),
      1,
      "the handoff's commit carries the round a pin-only merge reads back",
    );
  } finally {
    restore();
  }
});

// BUGS.md 2026-09-12 (fixed 2026-09-13): a hung tool call used to land as a timeout error
// whose next-run reset discarded the run's work. The kill must now preserve session + edits,
// resume them promptly, and name the real cause in the bridge so the session does not re-run
// the hung command unchanged.
test("a quiet-killed run keeps its edits and resumes promptly instead of discarding", async (t) => {
  const repo = await initializedRepo();
  const config = defaultConfig();
  // The shim sleeps 30 so the watchdog owns the kill, and the kill waits (on logical time,
  // watchdogClock) until the shell has written kept.txt and spoken — at a real-time 2s window
  // it could fire first under concurrent suites, and the test measured scheduling rather
  // than the kill's non-destructiveness (BUGS.md).
  config.quietTimeoutSeconds = 5;
  const clock = watchdogClock(t);
  const argsFile = path.join(tmpdir(), "argv.log");
  let restore = fakePi(
    [
      `echo work > kept.txt`, // half-done edit the kill must not destroy
      `printf '%s\n' '${JSON.stringify({ type: "tool_execution_start", toolName: "bash" })}'`,
      `exec sleep 30`,
    ].join("\n"),
  );
  try {
    const runner = makeRoleRunner(repo, "improve", config);
    const pendingRun = runner.run();
    // Wait for the half-done edit to land: a fixed timer can fire before the fake pi even
    // starts under parallel load. The watchdog kills the run itself — no abort controller.
    await waitForRoleFile(repo, "improve", "kept.txt");
    await waitForLogLines(piLogPath(repo, "improve"), "tool_execution_start");
    clock.advance(20_000);
    assert.equal((await pendingRun).result, "quiet_killed");
    assert.ok(
      fs.existsSync(path.join(roleWt(repo, "improve"), "kept.txt")),
      "the edits survive the kill",
    );
    assert.equal(runner.state.resumePending, true, "the next run resumes this one");
    assert.ok(runner.state.nextRunAt <= Date.now(), "the resume is scheduled promptly, not backed off");
    // Real time again for the resume: if its bridge regressed, the fake pi below stalls and the
    // watchdog's real 5 s window ends the run, instead of a hang on a clock nobody advances.
    clock.release();

    // The killed run's pi session is on disk (the fake pi writes none, so seed one).
    seedInterruptedPiSession(repo);

    // Next launch resumes the session and finishes the task; the bridge names the hang
    // watchdog. If it did not (regression), the fake pi stalls again and the assertions fail.
    restore = fakePi(
      [
        APPROVE_PI,
        logFlagsTo(argsFile),
        `for a in "$@"; do case "$a" in *"hang watchdog"*) printf '%s\n' '${assistantLine("done\nSUMMARY: finish the partial work")}'; exit 0;; esac; done`,
        `exec sleep 30`,
      ].join("\n"),
    );
    const resumed = makeRoleRunner(repo, "improve", config);
    assert.equal(resumed.state.resumePending, true, "the flag survives the restart");
    const outcome = await resumed.run();
    assert.equal(outcome.result, "queued");
    assert.equal(await mergeHead(repo, resumed, config, "improve"), "changed");
    const run = fs.readFileSync(argsFile, "utf8").trim();
    assert.ok(run.includes("--continue"), "the resume continues the interrupted session");
    assert.ok(fs.existsSync(path.join(repo, "kept.txt")), "the kept edits merged on main");
    assert.equal(resumed.state.resumePending, false, "the flag is consumed");
  } finally {
    restore();
  }
});
