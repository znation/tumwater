/** Fifth slice of the runner e2e suite (after runner.test.ts, runner-2.test.ts, runner-3.test.ts
 * and runner-4.test.ts) — split so node --test runs the slices in parallel processes: top-level
 * tests within one file run sequentially, while each test FILE gets its own process (and its
 * own PATH, which fakePi's global PATH swap requires). The slices are balanced by measured
 * per-test duration (~51 s and ~43 s at 2026-09-25); keep them roughly equal when moving
 * tests between the files. The merge-conflict tests live in their own topic file,
 * runner-merge-conflicts.test.ts (2026-09-29). */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { defaultConfig } from "../src/config/config.js";
import { dequeueRolePrompt, enqueueRolePrompt, inboxSize } from "../src/inbox/inbox.js";
import { DIRECTOR_ROLE } from "../src/roles/roles.js";
import { refSha } from "../src/git/git.js";
import { freshRunnerState, saveRunnerState } from "../src/runner/runner-state.js";
import { loadRunnerState } from "../src/runner/runner-state-load.js";
import { mergeRefName } from "../src/paths.js";
import { readSlotsState } from "../src/git/slots-state.js";
import { ensureWorktree } from "../src/git/worktree.js";
import { queueDepth } from "../src/merge/merge-queue.js";
import { eventsOfType } from "./fixtures/log-fixtures.js";
import { makeRoleRunner, roleWt, runAbortedDirectorMerge, waitForRoleFile } from "./fixtures/runner-fixtures.js";
import { assertClean, headSha, initializedRepo, mainSha, sh, tmpdir, writeConfig } from "./fixtures/repo-fixtures.js";
import { fakePi, logFlagsTo, logPromptsTo, readRunBlocks, TOUCH_SESSION, withPi } from "./fakes/fake-pi.js";
import { assistantLine } from "./fixtures/pi-events.js";

// The pin write can fail too: a stale lock file (a crash between lock and rename) blocks
// update-ref, so adoption cannot pin the tip. Recovery must fail the run naming the commit,
// leave the work on the branch for the next run, and run no model — a bookkeeping failure is
// no evidence about the backend.
test("a leftover whose pin cannot be written ends the run in error and stays on the branch", async () => {
  const repo = await initializedRepo();
  // Same crash shape as above: a commit on the role branch, no merge ref written.
  const wt = await ensureWorktree(repo, "improve", "main");
  fs.writeFileSync(path.join(wt, "unpinned.txt"), "committed but unpinned\n");
  sh(wt, "git", "add", "-A");
  sh(wt, "git", "commit", "-m", "the pin write fails");
  const sha = headSha(wt);

  // Block the adoption: a leftover lock file makes update-ref fail without touching the ref.
  const lockDir = path.join(repo, ".git", "refs", "tumwater", "merge");
  fs.mkdirSync(lockDir, { recursive: true });
  fs.writeFileSync(path.join(lockDir, "improve.lock"), "");

  const ran = path.join(tmpdir(), "ran-pin");
  await withPi(`touch "${ran}"`, async () => {
    const runner = makeRoleRunner(repo, "improve");
    const outcome = await runner.run();
    assert.equal(outcome.result, "error", "a failed pin adoption fails the run");
    assert.match(
      String(outcome.summary),
      new RegExp(`failed to pin leftover ${sha.slice(0, 8)}`),
      "the error names the commit it could not pin",
    );
    assert.equal(outcome.recoveredLeftover, true, "the error is recovery bookkeeping, not the model's");
    assert.ok(!fs.existsSync(ran), "no pi run: the run ended before any authoring run");
    // The commit stays on the branch (invariant 1: nothing lost) and nothing was queued —
    // the pin never took, so no merge entry can hold it.
    assert.equal(sh(repo, "git", "rev-list", "--count", "main..tumwater/improve"), "1");
    assert.equal(await refSha(repo, mergeRefName("improve")), null, "no pin was written");
    assert.equal(queueDepth(repo), 0, "nothing was queued without a pin");
  });
});

test("resume falls back to a fresh run when there is no session to continue", async () => {
  const repo = await initializedRepo();
  const argsFile = path.join(tmpdir(), "argv.log");
  await withPi(
    [logFlagsTo(argsFile), `printf '%s\n' '${assistantLine("TUMWATER_NOTHING_TO_DO")}'`].join("\n"),
    async () => {
      const runner = makeRoleRunner(repo, "improve");
      runner.state.resumePending = true; // e.g. the sessions were pruned since the abort
      assert.equal((await runner.run()).result, "no_change");
      const run = fs.readFileSync(argsFile, "utf8").trim();
      assert.ok(!run.includes("--continue"), "nothing to resume: a fresh session is started");
      assert.ok(run.includes(" -n"));
      assert.equal(runner.state.resumePending, false, "the flag is still consumed");
      assert.equal(eventsOfType(repo, "resume").length, 0);
    },
  );
});

test("a crashed process (stale running flag) resumes like a graceful abort", async () => {
  const repo = await initializedRepo();
  const s = freshRunnerState("improve");
  s.running = true; // Persisted at run start; a crash never cleared it.
  saveRunnerState(repo, s);
  const runner = makeRoleRunner(repo, "improve");
  assert.equal(runner.state.resumePending, true, "a crash mid-run is resumed too");
  assert.equal(runner.state.running, false);

  // The director never resumes: its recovery is re-queuing the user prompt.
  const d = freshRunnerState("director");
  d.running = true;
  saveRunnerState(repo, d);
  const director = makeRoleRunner(repo, "director");
  assert.ok(!director.state.resumePending);
});

test("a persisted running flag resumes only a run that never ended, never an ended run's reservation", async () => {
  const repo = await initializedRepo();
  // A crash mid-run: beginRun stamped the run's start, the process died before any end.
  const crash = freshRunnerState("improve");
  crash.running = true;
  crash.lastRunStartedAt = 5_000;
  crash.lastRunEndedAt = 4_000; // the PREVIOUS run's end — before this run started
  saveRunnerState(repo, crash);
  assert.equal(makeRoleRunner(repo, "improve").state.resumePending, true, "a crash mid-run resumes");

  // A launch-pass reservation of an ENDED run: the last run ended cleanly after it started,
  // and a poll-time save persisted the launch pass's running=true while the run waited.
  const reserved = freshRunnerState("improve");
  reserved.running = true;
  reserved.lastRunStartedAt = 1_000;
  reserved.lastRunEndedAt = 2_000; // the run ENDED after it started — nothing was interrupted
  saveRunnerState(repo, reserved);
  const fresh = makeRoleRunner(repo, "improve");
  assert.ok(!fresh.state.resumePending, "an ended run is not an interruption: no resume");
  assert.equal(fresh.state.running, false);
});

test("an aborted director run re-queues the user prompt", async () => {
  const repo = await initializedRepo();
  await withPi(`exec sleep 30`, async () => {
    enqueueRolePrompt(repo, DIRECTOR_ROLE, "important request");
    assert.equal(inboxSize(repo, DIRECTOR_ROLE), 1);
    const controller = new AbortController();
    const runner = makeRoleRunner(repo, "director", defaultConfig(), "main", controller.signal);
    setTimeout(() => controller.abort(), 300);
    const outcome = await runner.run();
    assert.equal(outcome.result, "aborted");
    assert.equal(inboxSize(repo, DIRECTOR_ROLE), 1, "prompt is back in the inbox");
    assert.equal(dequeueRolePrompt(repo, DIRECTOR_ROLE), "important request");
    assert.ok(!runner.state.resumePending, "the director recovers via the re-queued prompt, not a resume");
    // The aborted run's slot is released unpinned (Director counts part 4/6): a director run
    // never resumes, so nothing would ever claim a pin — and the run happened on a pooled
    // `_slot-<n>`, never the retired dedicated checkout.
    const slot = readSlotsState(repo).slots.find((record) => record.lastRole === DIRECTOR_ROLE);
    assert.ok(slot, "no slot record for the director run");
    assert.equal(slot.lease, null, "the slot is still leased after the run");
    assert.equal(slot.pinnedFor, null, "an aborted director run pinned its slot");
    assert.match(path.basename(slot.dir), /^_slot-\d+$/, "the director did not run on a pooled slot");
    assert.ok(
      !fs.existsSync(path.join(repo, ".tumwater", "worktrees", "director")),
      "the director keeps a dedicated checkout",
    );
  });
});

// User-initiated abort (tumwater abort --role <id>) vs harness shutdown: both kill the pi
// child, but a deliberate stop discards the half-done work and backs off like an unproductive
// run instead of leaving it resumable. The marker-file plumbing that reaches here is covered
// by the orchestrator tests; these pin RoleRunner's own contract (the abort plan's runner e2e
// acceptance criterion).
test("a user-aborted run discards work, backs off, and does not resume", async () => {
  const repo = await initializedRepo();
  // Writes a half-done change, then hangs until killed. `exec` so SIGTERM reaches sleep.
  await withPi(`echo partial > partial.txt\nexec sleep 30`, async () => {
    const config = defaultConfig();
    const runner = makeRoleRunner(repo, "improve", config);
    const before = mainSha(repo);
    const runDone = runner.run();
    // Abort only once the half-done edit has landed: a fixed timer can fire before the
    // fake pi even starts under parallel load.
    try {
      await waitForRoleFile(repo, "improve", "partial.txt");
    } catch (err) {
      runner.abortRun(); // don't leave the hung fake pi running after a wait timeout
      throw err;
    }
    runner.abortRun();
    const outcome = await runDone;
    assert.equal(outcome.result, "user_aborted");

    // The work is discarded: nothing merges on main and the planted dirty file is gone from
    // the worktree (reset --hard + clean -fd), so the next run's leftover recovery finds
    // nothing to salvage.
    assert.equal(mainSha(repo), before, "nothing merges on main");
    const wt = roleWt(repo, "improve");
    assert.ok(!fs.existsSync(path.join(wt, "partial.txt")), "the half-done edit is discarded");
    assertClean(wt, "no uncommitted edits remain");

    // A deliberate stop is not an interruption: no resume flag, and the runner backs off like
    // an unproductive run instead of retrying immediately.
    const s = loadRunnerState(repo, "improve");
    assert.ok(!s.resumePending, "nothing to resume — the work was discarded");
    assert.equal(s.backoffSeconds, config.idleBackoff.initialSeconds);
    assert.ok(s.nextRunAt > Date.now(), "backed off, not immediate");

    // The outcome is observable in the event feed.
    const ends = eventsOfType(repo, "run_end");
    assert.equal(ends.length, 1);
    assert.equal(ends[0]?.result, "user_aborted");
  });
});

test("a user-aborted director run drops the prompt instead of re-queueing it", async () => {
  const repo = await initializedRepo();
  // Hangs until killed; writes a marker first so the test can wait for the run to be in flight.
  await withPi(`echo partial > partial.txt\nexec sleep 30`, async () => {
    enqueueRolePrompt(repo, DIRECTOR_ROLE, "important request");
    assert.equal(inboxSize(repo, DIRECTOR_ROLE), 1);
    const runner = makeRoleRunner(repo, "director");
    const runDone = runner.run();
    try {
      await waitForRoleFile(repo, DIRECTOR_ROLE, "partial.txt");
    } catch (err) {
      runner.abortRun(); // don't leave the hung fake pi running after a wait timeout
      throw err;
    }
    runner.abortRun();
    const outcome = await runDone;
    assert.equal(outcome.result, "user_aborted");

    // Contrast with a shutdown abort (which re-queues): an explicit stop IS the answer to
    // that request — the prompt is deliberately dropped, not retried.
    assert.equal(inboxSize(repo, DIRECTOR_ROLE), 0, "the aborted prompt was not re-queued");
    const s = loadRunnerState(repo, "director");
    assert.ok(!s.resumePending, "the director never resumes an author session");

    // The discard is explicit, not accidental: the dequeued prompt is cleared on the live
    // runner (item (a)) rather than left to be overwritten by the next run's dequeue.
    assert.equal(
      (runner as unknown as { pending: { get(): string | null } }).pending.get(),
      null,
      "the dequeued prompt was discarded from the runner",
    );
  });
});

test("a user-abort mid-review discards the committed work too", async () => {
  const repo = await initializedRepo();
  // Author run (the run prompt): make a change and finish. Review run (its prompt contains
  // VERDICT): hang until the abort kills it — simulating `tumwater abort` while under review.
  // Since merge queue 3/5 the gate runs in the MERGE, not the run: the abort below hits
  // the merge's signal (the same wiring the orchestrator's pipeline hands its verifications). At
  // the runner level an aborted merge KEEPS the pin — the drain adds the deliberate-stop ref
  // deletion on top (pinned in the orchestrator tests). The queue entry itself is dropped:
  // retry rides the pin, never the queue.
  await runAbortedDirectorMerge(repo);
});

test("a failing director run re-queues the user prompt (regression)", async () => {
  const repo = await initializedRepo();
  // pi fails hard: non-zero exit, no assistant text, and no file changes.
  await withPi(`echo 'pi exploded' >&2\nexit 1`, async () => {
    enqueueRolePrompt(repo, DIRECTOR_ROLE, "please do the thing");
    const runner = makeRoleRunner(repo, "director");
    const outcome = await runner.run();
    assert.equal(outcome.result, "error");
    assert.equal(inboxSize(repo, DIRECTOR_ROLE), 1, "the unfulfilled prompt is back in the inbox");
    assert.equal(dequeueRolePrompt(repo, DIRECTOR_ROLE), "please do the thing");
  });
});

test("a timed-out director run re-queues the user prompt (regression)", async () => {
  const repo = await initializedRepo();
  await withPi(`exec sleep 30`, async () => {
    enqueueRolePrompt(repo, DIRECTOR_ROLE, "important request");
    const config = defaultConfig();
    config.runTimeoutSeconds = 1;
    const runner = makeRoleRunner(repo, "director", config);
    const outcome = await runner.run();
    assert.equal(outcome.result, "error");
    assert.match(runner.state.lastError ?? "", /timed out/);
    assert.equal(inboxSize(repo, DIRECTOR_ROLE), 1, "the unfulfilled prompt is back in the inbox");
    assert.equal(dequeueRolePrompt(repo, DIRECTOR_ROLE), "important request");
  });
});

test("a director run that handles a prompt with no file changes does not re-queue it", async () => {
  const repo = await initializedRepo();
  // pi answers the question in its reply and changes nothing: that IS fulfillment.
  await withPi(`printf '%s\n' '${assistantLine("The answer is 42.")}'`, async () => {
    enqueueRolePrompt(repo, DIRECTOR_ROLE, "what is the answer?");
    const runner = makeRoleRunner(repo, "director");
    assert.equal((await runner.run()).result, "no_change");
    assert.equal(inboxSize(repo, DIRECTOR_ROLE), 0, "a handled prompt must not loop back into the inbox");
  });
});

test("a timed-out run reports an error and never commits partial work", async () => {
  const repo = await initializedRepo();
  await withPi(`echo partial > partial.txt\nexec sleep 30`, async () => {
    const config = defaultConfig();
    config.runTimeoutSeconds = 1;
    const runner = makeRoleRunner(repo, "improve", config);
    const before = mainSha(repo);
    const outcome = await runner.run();
    assert.equal(outcome.result, "error");
    assert.match(runner.state.lastError ?? "", /timed out/);
    assert.equal(mainSha(repo), before);
    assert.ok(runner.state.backoffSeconds > 0);
  });
});

// A deadline that fires on a run still making progress killed a slow run, not a hung one —
// the case where discarding costs the most (BUGS.md 2026-09-29: 97 timeouts in 8 hours,
// ~55 agent-hours discarded). It is handled the way a quiet kill is handled.

test("a run timeout that fires on a run still making progress is resumed like a quiet kill (regression)", async () => {
  const repo = await initializedRepo();
  // Writes an edit and keeps speaking progress events through the deadline: a slow run that
  // is still progressing, not one whose last progress predates the final `progressWindowMs`.
  // Contrast the zero-byte fixture above, whose timeout still discards.
  await withPi(
    [
      `printf '%s\\n' '${assistantLine("still working")}'`,
      `echo partial > partial.txt`,
      `while true; do sleep 0.1; printf '%s\\n' '${assistantLine("still working")}'; done`,
    ].join("\n"),
    async () => {
      const config = defaultConfig();
      config.runTimeoutSeconds = 2;
      const runner = makeRoleRunner(repo, "improve", config);
      const before = mainSha(repo);
      const outcome = await runner.run();
      // The result assertion carries `lastError` so a flake names its branch: the discard
      // path sets plain "timed out after 2s", the resumable path "…while still making
      // progress", and a spawn/parse failure sets something else again — a failed run reads
      // out which verdict fired instead of an opaque 'error'.
      assert.equal(outcome.result, "quiet_killed", String(runner.state.lastError ?? ""));
      assert.match(runner.state.lastError ?? "", /timed out .* making progress/);
      assert.equal(mainSha(repo), before, "nothing merged on main");
      assert.equal(runner.state.resumePending, true, "the slow run's session is resumed, not discarded");
      assert.equal(runner.state.resumeCause, "timeout");
      assert.ok(
        fs.existsSync(path.join(roleWt(repo, "improve"), "partial.txt")),
        "the slow run's half-done edit survives for its resume",
      );
    },
  );
});

test("a timed-out run that emitted bytes but no progress event still discards (regression)", async () => {
  const repo = await initializedRepo();
  // Plain text on stdout: bytes without a single structured event are not progress (the same
  // rule that keeps zombie-stream keepalives from feeding the quiet watchdog), so the run has
  // not demonstrably begun and keeps today's discard path.
  await withPi(`echo just bytes\nexec sleep 30`, async () => {
    const config = defaultConfig();
    config.runTimeoutSeconds = 1;
    const runner = makeRoleRunner(repo, "improve", config);
    const before = mainSha(repo);
    const outcome = await runner.run();
    assert.equal(outcome.result, "error");
    assert.match(runner.state.lastError ?? "", /^timed out after 1s$/);
    assert.equal(mainSha(repo), before);
    assert.ok(runner.state.backoffSeconds > 0);
  });
});

// The budget handback (PLANS.md 2026-09-30): when the budget gate reopens, the orchestrator
// hands the in-flight runs still on the fallback back to the primary. handBackRun aborts
// WITHOUT the user-abort flag, so the run ends `aborted` with its session and worktree edits
// kept (the shutdown branch, not the discard), and the resume carries its own cause so the
// bridge prompt says the model moved. Contrast with the user-abort test above: same kill
// plumbing, opposite fate for the work.
test("a budget handback ends the run resumably; the resume continues the session on the primary", async () => {
  const repo = await initializedRepo();
  const promptsFile = path.join(tmpdir(), "handback-prompts.log");
  const script = (body: string) => [TOUCH_SESSION, logPromptsTo(promptsFile), body].join("\n");
  // Run 1 runs on the fallback view's pair (what the orchestrator assigns while the gate
  // holds), writes a half-done edit, then hangs until the handback kills it.
  let restore = fakePi(script(`echo partial > partial.txt\nexec sleep 30`));
  try {
    const fallback = defaultConfig();
    fallback.provider = "local";
    fallback.model = "local-free";
    const runner = makeRoleRunner(repo, "improve", fallback);
    const runDone = runner.run();
    try {
      await waitForRoleFile(repo, "improve", "partial.txt");
    } catch (err) {
      runner.abortRun(); // don't leave the hung fake pi running after a wait timeout
      throw err;
    }
    // The runner reports what the in-flight run runs on — the pair the orchestrator matches
    // against the fallback pair it just left.
    assert.deepEqual(runner.runModelPair(), { provider: "local", model: "local-free" });
    runner.handBackRun();
    const outcome = await runDone;
    assert.equal(outcome.result, "aborted");
    assert.equal(outcome.resumeCause, "budget-resumed");

    // Session and worktree edits kept, resume pending with the handback's own cause, and the
    // runner scheduled to run again immediately — an interruption, not a verdict to back off on.
    const s = loadRunnerState(repo, "improve");
    assert.ok(s.resumePending, "the interrupted session is kept for a resume");
    assert.equal(s.resumeCause, "budget-resumed");
    assert.ok(
      fs.existsSync(path.join(roleWt(repo, "improve"), "partial.txt")),
      "the half-done edit is kept",
    );
    assert.ok((s.nextRunAt ?? 0) <= Date.now() + 50, "resumes promptly, no backoff");

    // Idle: runModelPair is null and a handback is a no-op.
    assert.equal(runner.runModelPair(), null);
    runner.handBackRun();

    // The resume run continues the SAME session (--continue) on the primary's pair — the
    // orchestrator assigns the live config before calling handBackRun; mirrored here.
    restore();
    restore = fakePi(script(`printf '%s\n' '${assistantLine("TUMWATER_NOTHING_TO_DO")}'`));
    const primary = defaultConfig();
    primary.provider = "paid";
    primary.model = "big-paid";
    runner.config = primary;
    const outcome2 = await runner.run();
    // The kept half-done edit is committed by the resume run like any resumed session's
    // leftover work — the point is the session and the model, not the file's fate.
    assert.equal(outcome2.result, "queued");
    const s2 = loadRunnerState(repo, "improve");
    assert.ok(!s2.resumePending, "the resume consumed the pending flag");
    assert.equal(s2.resumeCause, undefined, "the cause rode the resume and was consumed");
    const runs = readRunBlocks(promptsFile);
    assert.ok(runs.length >= 2, JSON.stringify(runs).slice(0, 400));
    // readRunBlocks joins each run's argv with newlines, so the pair matches with \s+.
    assert.match(runs[0] ?? "", /--provider\s+local\s+--model\s+local-free/, "the first run was on the fallback");
    assert.doesNotMatch(runs[0] ?? "", /--continue/, "the first run started fresh");
    // The resume (and its SUMMARY follow-up, if the fake reply lacks the block): every
    // post-handback run continues the session and carries the primary's pair.
    assert.match(runs[1] ?? "", /--continue/, "the resume continues the interrupted session");
    for (const run of runs.slice(1)) {
      assert.match(run, /--continue/);
      assert.match(run, /--provider\s+paid\s+--model\s+big-paid/, "the resume runs on the primary");
      assert.doesNotMatch(run, /local-free/, "the fallback pair is gone from the resume");
    }
  } finally {
    restore();
  }
});

// plans/worktree-pool.md part 4b: a non-director run leases a pooled `_slot-<n>` instead of
// creating its own `.tumwater/worktrees/<role>`, and the slot budget is `worktreeSlots`. Since
// Director counts part 4/6 the director leases the pool too — no dedicated checkout.
test("role runs lease pooled slots; no legacy role worktree is created", async () => {
  const repo = await initializedRepo();
  writeConfig(repo, { maxConcurrent: 2, worktreeSlots: 2 });
  await withPi(`printf '%s\n' '${assistantLine("TUMWATER_NOTHING_TO_DO")}'`, async () => {
    const roles = ["improve", "clean", "perf"];
    for (const role of roles) {
      const runner = makeRoleRunner(repo, role);
      const outcome = await runner.run();
      assert.equal(outcome.result, "no_change", `${role}: ${runner.state.lastError ?? ""}`);
    }
    const wtDir = path.join(repo, ".tumwater", "worktrees");
    const slots = fs.readdirSync(wtDir).filter((name) => name.startsWith("_slot-"));
    assert.ok(slots.length <= 2, `at most two slots for worktreeSlots 2, got ${slots.join(", ")}`);
    for (const role of roles) {
      assert.ok(!fs.existsSync(path.join(wtDir, role)), `no legacy worktree for ${role}`);
      assert.equal(
        sh(repo, "git", "rev-parse", "--verify", `tumwater/${role}`).trim().length,
        40,
        `the ${role} branch holds its work`,
      );
    }
    // The director leases the pool too (Director counts part 4/6): no dedicated checkout, its
    // branch holds its work, and the run happened on a pooled slot.
    enqueueRolePrompt(repo, DIRECTOR_ROLE, "say hello");
    assert.equal((await makeRoleRunner(repo, "director").run()).result, "no_change");
    assert.ok(!fs.existsSync(path.join(wtDir, "director")), "the director keeps a dedicated worktree");
    assert.equal(
      sh(repo, "git", "rev-parse", "--verify", "tumwater/director").trim().length,
      40,
      "the director branch holds its work",
    );
    assert.match(
      path.basename(roleWt(repo, DIRECTOR_ROLE)),
      /^_slot-\d+$/,
      "the director did not run on a pooled slot",
    );
  });
});
