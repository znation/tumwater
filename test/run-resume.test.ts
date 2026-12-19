import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { planRunStart, takesSalvagedWork } from "../src/run/run-resume.js";
import { PendingPrompt } from "../src/inbox/pending-prompt.js";
import { enqueueRolePrompt, queuedRolePrompts } from "../src/inbox/inbox.js";
import { freshRunnerState } from "../src/runner/runner-state.js";
import type { RunnerState } from "../src/runner/runner-state-types.js";
import { sessionDir } from "../src/paths.js";
import { recordSession } from "../src/agent/session-ledger.js";
import { registerAgentBackend } from "../src/agent/agent-backend.js";
import { runAgent } from "../src/agent/agent-run.js";
import { resolveRunVerdict } from "../src/run/run-verdict.js";
import { applyRunOutcome } from "../src/run/run-apply.js";
import { slotPinnedForResume } from "../src/runner/runner-run.js";
import { defaultConfig } from "../src/config/config.js";
import { piBackend } from "../src/pi/pi-backend.js";
import { claudeBackend, claudeTranscriptPath } from "../src/agent/claude/claude-backend.js";
import { initializedWorktree, tmpdir } from "./fixtures/repo-fixtures.js";
import { withClaudeReplay } from "./fakes/fake-claude.js";
import { piRunResult } from "./fakes/fake-pi.js";
import { claudeAssistant, claudeInit, claudeRateLimit, claudeResult, claudeToolUse } from "./fixtures/claude-events.js";
import { setEnv } from "./helpers/env.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";

// The resume guard dispatches to the registered backend, so this process must register the two
// real adapters exactly as src/agent/agent-run.ts does when the harness loads.
registerAgentBackend(piBackend);
registerAgentBackend(claudeBackend);

// run-resume.ts owns planRunStart — the decision every run starts with: whether it resumes
// the interrupted session (and under which cause), what prompt it runs, and which side effects
// (flag consumption, lastError capture, prompt reclaim) happen even on the paths that skip the
// work. runner.ts consumes the plan verbatim, so a wrong decision here misroutes whole runs.
// These tests pin the decision table directly, against a real session dir and a real prompt
// queue, the way pending-prompt.test.ts pins the requeue policy.

function state(overrides: Partial<RunnerState> = {}): RunnerState {
  return { role: "feature", phase: "pi", ...overrides } as unknown as RunnerState;
}

/** Plant one pi session file in the role's session dir, so hasResumableSession finds it. */
function withSession(root: string, role: string): void {
  const dir = sessionDir(root, role);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "session-abc.jsonl"), "{}\n");
}

/** Record one claude author run and plant the transcript its resume check reads, under the
 * caller's temp HOME. A claude resume is id-based, so no pi session file is needed. */
function withClaudeAuthor(root: string, cwd: string, id = "c1"): void {
  recordSession(sessionDir(root, "feature"), {
    agent: "claude",
    id,
    kind: "author",
    name: "n",
    cwd,
    at: Date.now(),
  });
  const transcript = claudeTranscriptPath(cwd, id);
  writeFileDeep(transcript, "");
}

function plan(
  root: string,
  s: RunnerState,
  opts: {
    runPrompt?: (backend?: string, compact?: boolean) => string | null;
    pending?: PendingPrompt;
    agent?: string;
    recoveryOnly?: boolean;
  } = {},
) {
  return planRunStart({
    root,
    role: s.role,
    state: s,
    pending: opts.pending ?? new PendingPrompt(root, s.role),
    runPrompt: opts.runPrompt ?? (() => "assembled run prompt"),
    agent: opts.agent,
    recoveryOnly: opts.recoveryOnly,
  });
}

test("a fresh run takes the assembled prompt and derives the restart cause", () => {
  const dir = tmpdir();
  const s = state();
  const p = plan(dir, s);
  assert.ok(p);
  assert.equal(p.resuming, false);
  assert.equal(p.handoff, false);
  assert.equal(p.resumeCause, "restart");
  assert.equal(String(p.prompt), "assembled run prompt");
  assert.equal(p.userPrompt, null);
  assert.equal(p.priorMergeFailure, undefined);
  // The flags are consumed even on the fresh path, so a stale record never survives.
  assert.equal(s.resumePending, false);
  assert.equal(s.resumeCause, undefined);
  assert.equal(s.lastError, undefined);
});

test("a recoveryOnly run with a queued prompt returns a promptless plan without invoking runPrompt", () => {
  // BUGS.md 2026-11-11: a director holding a kept merge pin that recovery will END on (the
  // pinned arm) must not dequeue a queued user prompt — the ending recovery would re-queue it
  // unrun in a starvation churn while the pin cannot clear. recoveryOnly admits the run but
  // buildRunStartPrompt declines the dequeue, so runPrompt is never called.
  const dir = tmpdir();
  const s = state();
  let assembled = false;
  const p = plan(dir, s, {
    recoveryOnly: true,
    runPrompt: () => {
      assembled = true;
      return "assembled";
    },
  });
  assert.ok(p);
  assert.equal(p.prompt, null, "a recovery-only run carries no prompt");
  assert.equal(p.userPrompt, null, "nothing was dequeued");
  assert.equal(assembled, false, "runPrompt is never invoked when recoveryOnly holds");
});

test("a fresh run hands the effective agent to the prompt assembly", () => {
  // plans/agent-backends.md, part 5/7: the run's prompt dialect must match the backend the
  // run actually uses. planRunStart receives the effective `cfg.agent` (the config the run
  // resolves — a budget cap's fallback pair while a cap episode is active, else the role's
  // own) and passes it to the fresh-run assembly; deriving the dialect from the role's
  // primary instead would speak claude's MCP dialect to a pi run.
  const dir = tmpdir();
  const s = state();
  let seen: string | undefined = "unset";
  const p = plan(dir, s, {
    agent: "claude",
    runPrompt: (backend) => {
      seen = backend;
      return "assembled";
    },
  });
  assert.ok(p);
  assert.equal(seen, "claude", "the effective agent reaches the fresh prompt assembly");
});

test("a resumable session resumes with the restart bridge and skips the assembled prompt", () => {
  const dir = tmpdir();
  const s = state({ resumePending: true });
  withSession(dir, "feature");
  let assembled = false;
  const p = plan(dir, s, { runPrompt: () => { assembled = true; return "assembled"; } });
  assert.ok(p);
  assert.equal(assembled, false, "a resume must not assemble a fresh prompt");
  assert.equal(p.resuming, true);
  assert.equal(p.resumeCause, "restart");
  assert.match(String(p.prompt), /the "feature" role/);
  assert.match(String(p.prompt), /was restarted/);
  // Consumed: the next run must not resume again unless another shutdown sets the flag.
  assert.equal(s.resumePending, false);
  assert.equal(s.resumeCause, undefined);
});

test("a cut-off streak derives the cut-off bridge", () => {
  const dir = tmpdir();
  const s = state({ resumePending: true, cutOffStreak: 2 });
  withSession(dir, "feature");
  const p = plan(dir, s);
  assert.ok(p);
  assert.equal(p.resumeCause, "cut-off");
  assert.match(String(p.prompt), /ran out of context/);
});

test("a named resumeCause wins over the derived one and reaches the bridge", () => {
  const dir = tmpdir();
  const s = state({ resumePending: true, resumeCause: "hung-tool" });
  withSession(dir, "feature");
  const p = plan(dir, s);
  assert.ok(p);
  assert.equal(p.resumeCause, "hung-tool");
  assert.match(String(p.prompt), /do not re-run it unchanged/);
});

test("a review-phase interruption never resumes — the author's work is already committed", () => {
  const dir = tmpdir();
  const s = state({ resumePending: true, phase: "review" });
  withSession(dir, "feature");
  const p = plan(dir, s);
  assert.ok(p);
  assert.equal(p.resuming, false, "a review-phase flag must fall back to a fresh run");
  assert.equal(p.handoff, false, "a review-phase flag never hands off either");
  assert.equal(String(p.prompt), "assembled run prompt");
  assert.equal(s.resumePending, false);
});

test("a resume whose newest author line names another agent hands off with the bridge", () => {
  const dir = tmpdir();
  const s = state({ resumePending: true });
  withSession(dir, "feature");
  recordSession(sessionDir(dir, "feature"), {
    agent: "claude",
    id: "c",
    kind: "author",
    name: "n",
    cwd: "/wt",
    at: Date.now(),
  });
  const p = plan(dir, s);
  assert.ok(p);
  assert.equal(p.resuming, false, "a cross-agent resume must not --continue another agent's session");
  assert.equal(p.handoff, true);
  assert.equal(p.resumeCause, "handoff");
  assert.match(String(p.prompt), /assembled run prompt/, "the handoff carries the assembled run prompt");
  assert.match(String(p.prompt), /uncommitted edits are in your worktree/);
  assert.equal(s.resumePending, false);
});

test("a newer gate session in the author dir hands off instead of resuming the resolver", () => {
  const dir = tmpdir();
  const s = state({ resumePending: true });
  withSession(dir, "feature");
  const base = { id: "i", name: "n", cwd: "/wt", at: 0 };
  recordSession(sessionDir(dir, "feature"), { agent: "pi", kind: "author", ...base, at: 1000 });
  recordSession(sessionDir(dir, "feature"), { agent: "pi", kind: "gate", ...base, at: 2000 });
  const p = plan(dir, s);
  assert.ok(p);
  assert.equal(p.resuming, false, "the newest file is the resolver's, so a continue would reach it");
  assert.equal(p.handoff, true);
  assert.match(String(p.prompt), /uncommitted edits are in your worktree/);
});

// PLANS.md part 4d/7 ("Mixed seams"): the resolver is routed to another agent, so its ledger
// line is claude's while the author stays pi. pi's --continue reaches the newest FILE whichever
// agent wrote it, so the author's own-agent resume must still hand off.
test("a gate ledger line from another agent hands off the author's own-agent resume", () => {
  const dir = tmpdir();
  const s = state({ resumePending: true });
  withSession(dir, "feature");
  const base = { id: "i", name: "n", cwd: "/wt", at: 0 };
  recordSession(sessionDir(dir, "feature"), { agent: "pi", kind: "author", ...base, at: 1000 });
  recordSession(sessionDir(dir, "feature"), { agent: "claude", kind: "gate", ...base, at: 2000 });
  const p = plan(dir, s);
  assert.ok(p);
  assert.equal(p.resuming, false, "the claude resolver's file is newest, so a pi continue would reach it");
  assert.equal(p.handoff, true);
  assert.equal(p.resumeCause, "handoff");
});

test("a claude author resumes its recorded session when the transcript exists", () => {
  const root = tmpdir();
  const cwd = fs.realpathSync(root);
  const restoreHome = setEnv("HOME", tmpdir());
  try {
    const s = state({ resumePending: true });
    withClaudeAuthor(root, cwd);
    const p = plan(root, s, { agent: "claude" });
    assert.ok(p);
    assert.equal(p.resuming, true, "a claude ledger id with a transcript resumes");
    assert.equal(p.handoff, false);
    assert.equal(p.resumeCause, "restart");
    assert.equal(s.resumePending, false);
  } finally {
    restoreHome();
  }
});

test("a claude author resumes its id even when a newer gate line shares the dir", () => {
  const root = tmpdir();
  const cwd = fs.realpathSync(root);
  const restoreHome = setEnv("HOME", tmpdir());
  try {
    const s = state({ resumePending: true });
    withClaudeAuthor(root, cwd);
    // claude resumes by id, not by newest file, so a newer gate run does not shadow it
    // (unlike pi's --continue).
    recordSession(sessionDir(root, "feature"), {
      agent: "claude",
      id: "g1",
      kind: "gate",
      name: "n",
      cwd,
      at: Date.now() + 1,
    });
    const p = plan(root, s, { agent: "claude" });
    assert.ok(p);
    assert.equal(p.resuming, true);
    assert.equal(p.handoff, false);
  } finally {
    restoreHome();
  }
});

// plans/agent-backends.md "Sessions", PLANS.md part 3d: a `--resume` whose id no longer has
// a transcript fails with `resumeMissing`; the verdict keeps the worktree and arms
// `resumePending`, so the next run sees our own author line as unresumable. That is a
// handoff, not a reset: the interrupted edits survive into a FRESH session that carries the
// assembled run prompt plus the bridge.
test("a claude author whose transcript is gone handoffs over the kept worktree", () => {
  const root = tmpdir();
  const restoreHome = setEnv("HOME", tmpdir());
  try {
    const s = state({ resumePending: true });
    recordSession(sessionDir(root, "feature"), {
      agent: "claude",
      id: "gone",
      kind: "author",
      name: "n",
      cwd: root,
      at: Date.now(),
    });
    const p = plan(root, s, { agent: "claude" });
    assert.ok(p);
    assert.equal(p.resuming, false, "there is no session left to continue");
    assert.equal(p.handoff, true, "the interrupted edits deserve a handoff, not a reset");
    assert.equal(p.resumeCause, "handoff");
    assert.match(String(p.prompt), /assembled run prompt/, "the handoff carries the assembled task");
    assert.match(String(p.prompt), /uncommitted edits are in your worktree/);
  } finally {
    restoreHome();
  }
});

// PLANS.md part 3d: the resume-missing run itself, not just the hand-constructed state. A
// real fake-claude `--resume` run that answers "No conversation found" yields
// `resumeMissing`; fed through resolveRunVerdict against a dirty worktree, the failed turn
// must arm `resumePending`; the next run then hands off over the kept worktree instead of
// resetting it. This is the verdict half the part-3d acceptance criterion calls out.
test("a fake-claude resumeMissing run arms resumePending, and the next run hands off", async () => {
  const { root, wt } = await initializedWorktree("feature");
  const cwd = fs.realpathSync(wt);
  const logs = tmpdir();
  await withClaudeReplay([
    claudeInit({ sessionId: "gone" }),
    claudeResult({ isError: true, text: "No conversation found with session ID gone" }),
  ], async () => {
    // A recorded claude author lets the run resume by id; the fake replays the "no
    // conversation" error a pruned transcript would produce.
    withClaudeAuthor(root, cwd, "c1");
    const run = await runAgent({
      cwd,
      prompt: "p",
      config: { ...defaultConfig(), agent: "claude", model: "claude-sonnet-5-5" },
      sessionDir: sessionDir(root, "feature"),
      sessionName: "t",
      rawLogFile: path.join(logs, "raw.jsonl"),
      nativeLogFile: path.join(logs, "native.jsonl"),
      kind: "author",
      continueSession: true,
    });
    assert.equal(run.resumeMissing, true, "the translator parsed the resume-missing result");
    assert.equal(run.ok, false);
    assert.equal(run.producedAssistantContent, false, "the error turn carries no content");

    // The interrupted run's edits are on disk, so the verdict keeps the worktree.
    fs.writeFileSync(path.join(wt, "wip.txt"), "half-done\n");
    const s = freshRunnerState("feature");
    const outcome = await resolveRunVerdict({
      root,
      wt,
      role: "feature",
      mainBranch: "main",
      state: s,
      pending: new PendingPrompt(root, "feature"),
      turns: 1,
      userPrompt: null,
      pi: run,
      flow: null,
      filed: null,
      ci: null,
      remote: null,
      warn: () => {},
      merge: async () => "changed" as const,
      finishAbortedRun: async () => ({ result: "aborted" as const }),
    });
    assert.equal(outcome?.result, "error", "a failed run with no content is an error outcome");
    assert.equal(s.resumePending, true, "the failed dirty resume armed the next resume");

    // The resume-missing verdict, not the filesystem, is what makes the session
    // gone — a transcript lingering under claude's project dir must not re-arm a
    // resume the backend just rejected. The transcript the fake planted (and the
    // resume run refreshed) is still present, yet the next run must hand off.
    assert.ok(fs.existsSync(claudeTranscriptPath(cwd, "c1")), "the transcript lingers");
    const p = plan(root, s, { agent: "claude" });
    assert.ok(p);
    assert.equal(p.resuming, false, "a resumeMissing session is not resumable");
    assert.equal(p.handoff, true, "the kept worktree is handed off, not reset");
    assert.equal(p.resumeCause, "handoff");
    assert.match(String(p.prompt), /uncommitted edits are in your worktree/);
  });
});

// BUGS.md 2026-10-09: the resume-missing verdict must be remembered on every path that arms
// the next resume, not just the failed-dirty one. An aborted (shutdown) run keeps the session
// and worktree and resumes; when that run had already answered "No conversation found", the
// record must survive so the next run hands off instead of re-resuming a dead session whose
// transcript file still exists.
test("an aborted resumeMissing run records the missing session for the next run's handoff", async () => {
  const root = tmpdir();
  const wt = tmpdir();
  const restoreHome = setEnv("HOME", tmpdir());
  try {
    withClaudeAuthor(root, fs.realpathSync(wt), "c1");
    const s = freshRunnerState("feature");
    const outcome = await resolveRunVerdict({
      root,
      wt,
      role: "feature",
      mainBranch: "main",
      state: s,
      pending: new PendingPrompt(root, "feature"),
      turns: 1,
      userPrompt: null,
      pi: piRunResult({ aborted: true, ok: false, resumeMissing: true, errorMessage: "aborted" }),
      flow: null,
      filed: null,
      ci: null,
      remote: null,
      warn: () => {},
      merge: async () => "changed" as const,
      finishAbortedRun: async () => ({ result: "aborted" as const }),
    });
    assert.equal(outcome?.result, "aborted");
    assert.equal(s.resumeMissing, true, "the killed run's missing-session verdict is remembered");
    // applyRunOutcome arms the resume for an aborted run (run-apply.ts); the next run must
    // hand off over the kept worktree rather than re-resume the session claude just rejected.
    s.resumePending = true;
    assert.ok(fs.existsSync(claudeTranscriptPath(fs.realpathSync(wt), "c1")), "the transcript lingers");
    const p = plan(root, s, { agent: "claude" });
    assert.ok(p);
    assert.equal(p.resuming, false, "a resumeMissing session is not resumable");
    assert.equal(p.handoff, true, "the kept worktree is handed off, not reset");
  } finally {
    restoreHome();
  }
});

test("a claude resume whose only ledger line names another agent hands off", () => {
  const root = tmpdir();
  const restoreHome = setEnv("HOME", tmpdir());
  try {
    const s = state({ resumePending: true });
    recordSession(sessionDir(root, "feature"), {
      agent: "pi",
      id: "p1",
      kind: "author",
      name: "n",
      cwd: root,
      at: Date.now(),
    });
    const p = plan(root, s, { agent: "claude" });
    assert.ok(p);
    assert.equal(p.resuming, false);
    assert.equal(p.handoff, true, "another agent's session is not claude's to resume");
    assert.match(String(p.prompt), /uncommitted edits are in your worktree/);
  } finally {
    restoreHome();
  }
});

test("resumePending without a session file falls back to a fresh run", () => {
  const dir = tmpdir();
  const s = state({ resumePending: true });
  const p = plan(dir, s);
  assert.ok(p);
  assert.equal(p.resuming, false);
  assert.equal(String(p.prompt), "assembled run prompt");
  assert.equal(s.resumePending, false);
});

test("a retriable merge failure feeds the error streak; other lastResults do not", () => {
  const dir = tmpdir();
  const s = state({ lastResult: "merge_conflict", lastError: "conflict in src/x.ts" });
  const p = plan(dir, s);
  assert.ok(p);
  assert.equal(p.priorMergeFailure, "conflict in src/x.ts");
  assert.equal(s.lastError, undefined, "lastError must be cleared once captured");

  const noDetail = state({ lastResult: "review_error" });
  assert.equal(plan(dir, noDetail)?.priorMergeFailure, "merge failed: review_error");

  const merged = state({ lastResult: "changed", lastError: "stale" });
  assert.equal(plan(dir, merged)?.priorMergeFailure, undefined);
  assert.equal(merged.lastError, undefined);
});

test("a null assembled prompt skips the run — but the flags are still consumed", () => {
  const dir = tmpdir();
  const s = state({ resumePending: true, resumeCause: "hung-tool" });
  const p = plan(dir, s, { runPrompt: () => null });
  assert.equal(p, null);
  assert.equal(s.resumePending, false);
  assert.equal(s.resumeCause, undefined);
});

test("a resume reclaims its re-queued prompt; a fresh run clears the stale record", () => {
  const dir = tmpdir();
  const resumeState = state({ resumePending: true });
  const pending = new PendingPrompt(dir, "feature");
  pending.requeueForResume(resumeState, "retry the task");
  const file = resumeState.resumePromptFile;
  assert.ok(file, "a role-role requeue-for-resume must record the queue file");
  withSession(dir, "feature");

  const p = plan(dir, resumeState, { pending });
  assert.ok(p);
  assert.equal(p.resuming, true);
  assert.equal(p.userPrompt, "retry the task", "the resumed run must own the reclaimed request");
  assert.equal(pending.get(), "retry the task");
  assert.equal(resumeState.resumePromptFile, undefined, "the reclaim record is consumed");
  assert.deepEqual(queuedRolePrompts(dir, "feature"), [], "the reclaim takes the exact file");

  // A fresh fallback clears the stale record without consuming the queue: the prompt stays
  // queued for the fresh run's ordinary dequeue instead of vanishing with the record.
  const freshState = state({ resumePromptFile: file });
  const freshPending = new PendingPrompt(dir, "feature");
  enqueueRolePrompt(dir, "feature", "still queued");
  const fresh = plan(dir, freshState, { pending: freshPending });
  assert.ok(fresh);
  assert.equal(fresh.resuming, false);
  assert.equal(freshState.resumePromptFile, undefined);
  assert.deepEqual(queuedRolePrompts(dir, "feature"), ["still queued"]);
  assert.equal(freshPending.get(), null);
});

// PLANS.md part 6e/7: a subscription claude run cut off by a rejected usage window keeps its
// session and worktree edits and resumes after the window resets, instead of committing partial
// work or taking a fresh run that resets the worktree. The rejected-window reading (not a bare
// 429) is the signal, so a pi 429 keeps the existing within-run retry.
test("a subscription claude rejected-window run resumes over the kept worktree once the window resets", async () => {
  const { root, wt } = await initializedWorktree("feature");
  const cwd = fs.realpathSync(wt);
  const logs = tmpdir();
  const resetsAt = Math.floor(Date.now() / 1000) + 3600;
  await withClaudeReplay([
    claudeInit({ sessionId: "c1", apiKeySource: "none" }),
    claudeAssistant({ blocks: [claudeToolUse("t1", "Edit", { file_path: "wip.txt" })], stopReason: "tool_use" }),
    claudeRateLimit({ type: "five_hour", status: "rejected", resetsAt }),
    claudeResult({ isError: true, apiErrorStatus: 429, text: "Claude usage limit reached" }),
  ], async () => {
    withClaudeAuthor(root, cwd, "c1");
    const run = await runAgent({
      cwd,
      prompt: "p",
      config: { ...defaultConfig(), agent: "claude", model: "claude-sonnet-5-5" },
      sessionDir: sessionDir(root, "feature"),
      sessionName: "t",
      rawLogFile: path.join(logs, "raw.jsonl"),
      nativeLogFile: path.join(logs, "native.jsonl"),
      kind: "author",
      continueSession: true,
    });
    assert.equal(run.billing, "subscription");
    assert.equal(run.transientRateLimit, true, "a rejected window is a transient rate limit");
    assert.equal(run.ok, false);

    // The interrupted run's half-done edits are on disk and must survive the hold.
    fs.writeFileSync(path.join(wt, "wip.txt"), "half-done\n");
    const s = freshRunnerState("feature");
    const outcome = await resolveRunVerdict({
      root,
      wt,
      role: "feature",
      mainBranch: "main",
      state: s,
      pending: new PendingPrompt(root, "feature"),
      turns: 1,
      userPrompt: null,
      pi: run,
      flow: null,
      filed: null,
      ci: null,
      remote: null,
      warn: () => {},
      merge: async () => "changed" as const,
      finishAbortedRun: async () => ({ result: "aborted" as const }),
    });
    assert.equal(outcome?.result, "error", "the window rejection is a hold, not a merge");
    // The lease release evaluates the pin condition right after the verdict, before
    // applyRunOutcome runs; if the arm has not armed resumePending by then the slot is
    // detached and the half-done edits are lost.
    assert.equal(s.resumePending, true, "the verdict arms the resume before the lease pins the slot");
    assert.equal(
      slotPinnedForResume(s, outcome, true),
      true,
      "the lease keeps the slot pinned across the hold",
    );
    applyRunOutcome(s, defaultConfig(), "feature", outcome!);
    assert.equal(s.resumePending, true, "the next eligible run resumes the session");
    assert.equal(s.resumeCause, "rate-limit", "the resume names the held window");
    assert.equal(fs.readFileSync(path.join(wt, "wip.txt"), "utf8"), "half-done\n", "the edits survive");

    // After the hold lifts (resetsAt passes), the same claude session resumes — not a fresh
    // run, and not a handoff, since the agent never changed.
    const p = plan(root, s, { agent: "claude" });
    assert.ok(p);
    assert.equal(p.resuming, true, "the same claude session resumes");
    assert.equal(p.handoff, false);
    assert.equal(p.resumeCause, "rate-limit");
    assert.match(String(p.prompt), /usage window/);
  });
});

// PLANS.md part 7a/7: an API-billed claude run cut off at its per-run `--max-budget-usd` cap
// keeps its worktree and session and hands off to the fallback seam. The handoff is forced even
// when the capped session's transcript is still resumable, because the fallback may be a
// different backend and claude keeps no flags across --resume.
test("a budgetCapped claude run keeps the worktree and hands off to the fallback", async () => {
  const { root, wt } = await initializedWorktree("feature");
  const cwd = fs.realpathSync(wt);
  const restoreHome = setEnv("HOME", tmpdir());
  try {
    withClaudeAuthor(root, cwd, "c1");
    fs.writeFileSync(path.join(wt, "wip.txt"), "half-done\n");
    const s = freshRunnerState("feature");
    const outcome = await resolveRunVerdict({
      root,
      wt,
      role: "feature",
      mainBranch: "main",
      state: s,
      pending: new PendingPrompt(root, "feature"),
      turns: 1,
      userPrompt: null,
      pi: piRunResult({
        ok: false,
        budgetCapped: true,
        errorMessage: "Reached maximum budget",
        producedAssistantContent: true,
      }),
      flow: null,
      filed: null,
      ci: null,
      remote: null,
      warn: () => {},
      merge: async () => "changed" as const,
      finishAbortedRun: async () => ({ result: "aborted" as const }),
    });
    // A budget cap is a handback, not a failed run: the verdict arms the resume before the
    // lease release reads it, and nothing resets the kept edits.
    assert.equal(outcome?.result, "aborted", "a cap ends the run as an interruption");
    assert.equal(s.resumePending, true, "the verdict arms the next resume before the lease pins the slot");
    assert.equal(slotPinnedForResume(s, outcome, true), true, "the lease keeps the worktree for the resume");
    applyRunOutcome(s, defaultConfig(), "feature", outcome!);
    assert.equal(s.resumeCause, "budget-capped", "the resume names the cap");
    assert.equal(fs.readFileSync(path.join(wt, "wip.txt"), "utf8"), "half-done\n", "the edits survive");

    // The claude session is still resumable (its transcript exists), yet the cap forces a fresh
    // session over the kept worktree: a handoff, not a resume.
    assert.ok(fs.existsSync(claudeTranscriptPath(cwd, "c1")), "the capped session's transcript lingers");
    const p = plan(root, s, { agent: "claude" });
    assert.ok(p);
    assert.equal(p.resuming, false, "a budget-capped session is not resumed");
    assert.equal(p.handoff, true, "the kept worktree is handed off");
    assert.equal(p.resumeCause, "budget-capped");
    assert.match(String(p.prompt), /per-run budget cap/);
  } finally {
    restoreHome();
  }
});

// takesSalvagedWork is the one home of "does this run's plan carry salvaged work" the resume path
// (src/run/run-resume.ts) and the run gate (src/runner/runner-run.ts) both branch on. The
// consumer test (test/runner-salvage.test.ts) drives only the true arm end-to-end, so the two
// false arms are pinned here, directly, against a minimal plan stub: a flip of either false arm
// (say the && becoming ||) would let planWithSalvagedWork run on a plan with no salvaged work.
test("takesSalvagedWork is true only for an authoring run: a prompt with no user request", () => {
  // Hand-computed from the source (plan.prompt !== null && plan.userPrompt === null).
  const authoring = { prompt: "some text", userPrompt: null } as Parameters<typeof takesSalvagedWork>[0];
  assert.equal(takesSalvagedWork(authoring), true, "an authoring run of the role's own work takes back the patch");

  // A user request: the edits are not about it, so the patch waits for a later run.
  const userRequest = { prompt: null, userPrompt: "some text" } as Parameters<typeof takesSalvagedWork>[0];
  assert.equal(takesSalvagedWork(userRequest), false, "a user's request leaves the patch waiting");

  // A promptless recovery run: it authors nothing, so the patch waits.
  const promptless = { prompt: null, userPrompt: null } as Parameters<typeof takesSalvagedWork>[0];
  assert.equal(takesSalvagedWork(promptless), false, "a promptless recovery run authors nothing");
});
