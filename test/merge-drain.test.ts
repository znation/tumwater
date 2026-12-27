import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { drainMergeQueue, mergeTaskStarts, resetMergeTaskStarts } from "../src/merge/merge-drain.js";
import { abortableMerges, mergeTasks, settleMergeOutcome } from "../src/merge/merge-pipeline.js";
import { consumeAbortRequests } from "../src/operator/operator-requests.js";
import { writeJsonFile } from "../src/files/json-files.js";
import { enqueueMerge, queueDepth } from "../src/merge/merge-queue.js";
import { readEvents } from "../src/events/event-read.js";
import { readPostReviews, settlePostReview } from "../src/review/post-merge-review.js";
import { freshRunnerState } from "../src/runner/runner-state.js";
import { abortRequestPath, mergeRefName, reviewFixRef } from "../src/paths.js";
import { enqueueRolePrompt } from "../src/inbox/inbox.js";
import { DIRECTOR_ROLE } from "../src/roles/roles.js";
import { refAbsentFromFiles, refSha, setRef } from "../src/git/git.js";
import { APPROVE, allTasks, makePipeline, pinChanges, pinDrained, pinnedCommit, pump, pumpUntil, runnersFor } from "./fixtures/merge-fixtures.js";
import { fakePi, withPi } from "./fakes/fake-pi.js";
import { defaultConfig } from "../src/config/config.js";
import { headSha, mainSha, makeRepo, pinOffMain, sh, tmpdir } from "./fixtures/repo-fixtures.js";
import { execFileSync } from "node:child_process";

// pinChanges seeds every role's merge pin without a queue file — the drain's kept-pin path —
// and pinDrained (the ref files plus the tasks) stands in for the queue depth it replaces. A
// case that must assert on its OWN commit's sha pins directly with setRef instead, because
// pinChanges computes the sha itself.

/** First slice of the merge-drain suite (merge-pipeline.test.ts and merge-pipeline-2.test.ts
 * carry the rest) — split so
 * node --test runs the slices in parallel processes: top-level tests within one file run
 * sequentially, while each test FILE gets its own process. The slices are balanced by measured
 * per-test duration (~10.6s vs ~6.9s at 2026-10-04); keep the files roughly equal when moving
 * tests between them. */
// Unit coverage for src/merge/merge-drain.ts — the scheduler seam between the merge queue and
// the merge pipeline: this slice drives every merge from a role's merge pin (part 1d/5) — the
// kept-pin path the pin-only writers of parts 3e/7 and 3i/7 leave behind, with no queue file —
// covering the one serial gate-then-merge task per kept pin (a change is gated and merged by
// the one task) and the one task per poll across overlapping drains, with the review and
// post-merge review the task settles. The queue-file cases the pin-only writers replaced (a
// torn head, an entry main already holds, the dedupe-cache eviction) are the queue's own
// story; the drain still reads the pins. The review gate's pi runs are real subprocesses
// behind the fake shim, exactly as merger.test.ts drives mergeApprovedChange directly.

test("an empty queue and no pins drain nothing", async () => {
  const root = makeRepo();
  const { ctx, pipeline } = makePipeline(root, runnersFor(root, ["improve"]));
  await drainMergeQueue(ctx, pipeline);
  assert.equal(mergeTasks(pipeline).length, 0, "no gate-then-merge task started");
  assert.equal(await refSha(root, mergeRefName("improve")), null, "nothing was pinned");
});

test("overlapping merge drains start at most one task for the same kept pin (single-flight)", async () => {
  // INV-G6 / the 2026-11-09 drain race: a test (or the poll loop) that runs a background pump
  // and a pumpUntil overlaps two drainMerge calls. Both pass the drain's first slot check while
  // the slot is still null — the slot is assigned by the drain only after the awaits ahead of
  // startMerge, and startMerge launches the task in the background — so on the unfixed code both
  // start a gate-then-merge task for the SAME kept pin. The gate's check blocks on a release
  // file this test never writes until cleanup, so neither task settles: the duplicate-start count
  // is observable the whole time. The fix re-checks the slot synchronously right before each
  // startMerge, so the second drain backs off and exactly one task starts.
  const root = makeRepo();
  await pinChanges(root, ["alpha"]);
  const flags = tmpdir("drain-single-flight-");
  const config = {
    ...defaultConfig(),
    check: {
      command:
        `if [ -f alpha.txt ]; then touch '${path.join(flags, "alpha-blocking")}'; ` +
        `i=0; while [ ! -f '${path.join(flags, "alpha-release")}' ] && [ $i -lt 600 ]; do sleep 0.1; i=$((i+1)); done; fi`,
    },
  };
  const restore = fakePi(APPROVE());
  const { ctx, pipeline } = makePipeline(root, runnersFor(root, ["alpha"], undefined, config), { cap: 3, config });
  resetMergeTaskStarts();
  const bg = pump(ctx, pipeline); // a second, background drain overlapping the pumpUntil below
  try {
    // Drive a first drain (pumpUntil's loop) until alpha's gate is in flight. Its check is
    // blocked on the release file, so the task — and the slot — are held open while we read the
    // start count. On unfixed code both drains started alpha here (count 2); fixed code starts
    // it exactly once.
    await pumpUntil(ctx, pipeline, () => fs.existsSync(path.join(flags, "alpha-blocking")), "alpha's gate to be in flight", 5_000);
    assert.ok(pipeline.merge, "a gate-then-merge task is in flight");
    assert.equal(mergeTaskStarts(), 1, "the one kept pin started exactly one gate-then-merge task");
  } finally {
    fs.writeFileSync(path.join(flags, "alpha-release"), "");
    await bg.stop();
    // allTasks, not just the merge: a post-merge review the background drain started must finish
    // under the fake pi, never outlive the restore against the real one.
    await Promise.allSettled(allTasks(pipeline));
    restore();
  }
});

test("a merged change's pin is deleted — the ref files settle drained", async () => {
  // The queue depth stood in for the pin before part 1d/5: the pin is the waiting state now, so
  // pinDrained reads the role's ref files instead — false while the pin resolves, true once the
  // merge consumes it and its task settles.
  const root = makeRepo();
  await pinChanges(root, ["alpha"]);
  const { ctx, pipeline } = makePipeline(root, runnersFor(root, ["alpha"]));
  const done = pinDrained(root, pipeline, ["alpha"]);
  assert.equal(queueDepth(root), 0, "no queue file was written");
  assert.equal(done(), false, "a kept pin is not drained even with no queue file");
  // The merge queues a post-merge review, which the next drain starts: under the fake pi, and
  // awaited before the fake leaves PATH. Without it the review ran the real pi binary past the
  // test's end and held this file's worker open ~25 s after its last test (2026-11-29).
  await withPi(APPROVE(), async () => {
    try {
      await pumpUntil(ctx, pipeline, done, "alpha's merge");
    } finally {
      await Promise.allSettled(allTasks(pipeline));
    }
  });
  assert.equal(await refSha(root, mergeRefName("alpha")), null, "a merged change deletes its pin");
});

/** Pin a change for `role` whose commit carries committer date `secs` (unix seconds) — the
 * pin's age the drain orders by (pinOffMain stamps one fixed date on every pin). */
async function pinAged(root: string, role: string, secs: number): Promise<string> {
  sh(root, "git", "checkout", "--detach");
  sh(root, "git", "reset", "--hard", "main");
  fs.writeFileSync(path.join(root, `${role}.txt`), `work by ${role}\n`);
  sh(root, "git", "add", "-A");
  execFileSync("git", ["commit", "-m", `work by ${role}`], {
    cwd: root,
    env: { ...process.env, GIT_COMMITTER_DATE: `@${secs} +0000` },
  });
  const sha = headSha(root);
  sh(root, "git", "checkout", "main");
  await setRef(root, mergeRefName(role), sha);
  return sha;
}

test("the drain merges the oldest pin first, not the first role in runner order", async () => {
  // 2026-11-22: the drain took the first pinned runner in role order, so the director (last of
  // 27 roles) lost every free slot to a newer pin from an earlier role and waited 3 h.
  // Only the drain's pick is asserted: the task it starts is aborted and awaited right away, so
  // the case never waits out a gate, a merge or a post-merge review under a loaded suite.
  const root = makeRepo();
  await pinAged(root, "alpha", 1_800_000_000); // first in runner order, pinned later
  await pinAged(root, "beta", 1_750_000_000);
  await pinAged(root, "omega", 1_700_000_000); // last in runner order, waiting longest
  const shutdown = new AbortController();
  const roles = ["alpha", "beta", "omega"];
  const { ctx, pipeline } = makePipeline(root, runnersFor(root, roles, shutdown.signal), { signal: shutdown.signal });
  try {
    await drainMergeQueue(ctx, pipeline);
    assert.deepEqual(pipeline.merge?.roles, ["omega"], "the oldest pin takes the free slot");
  } finally {
    shutdown.abort();
    await Promise.allSettled(mergeTasks(pipeline).map((t) => t.promise));
  }
});

/** One drain over `roles` (the runners' pins already seeded), returning the roles of the one
 * task it starts. The task is aborted and awaited, as the oldest-first case does. */
async function firstDrainedRoles(root: string, roles: string[]): Promise<string[] | undefined> {
  const shutdown = new AbortController();
  const { ctx, pipeline } = makePipeline(root, runnersFor(root, roles, shutdown.signal), { signal: shutdown.signal });
  try {
    await drainMergeQueue(ctx, pipeline);
    return pipeline.merge?.roles;
  } finally {
    shutdown.abort();
    await Promise.allSettled(mergeTasks(pipeline).map((t) => t.promise));
  }
}

test("a queued director prompt puts the director's pin first in the drain", async () => {
  // The director's queued prompt waits for its own pin (skip.ts ownPinDraining), so the pin
  // leads the drain even when it is the newest of the pins.
  const root = makeRepo();
  await pinAged(root, "alpha", 1_700_000_000); // oldest pin
  await pinAged(root, "director", 1_800_000_000); // newest pin
  enqueueRolePrompt(root, DIRECTOR_ROLE, "ship the fix");
  assert.deepEqual(await firstDrainedRoles(root, ["alpha", DIRECTOR_ROLE]), [DIRECTOR_ROLE]);
});

test("an empty director inbox keeps the oldest pin first, the director's included", async () => {
  const root = makeRepo();
  await pinAged(root, "alpha", 1_700_000_000); // oldest pin
  await pinAged(root, "director", 1_800_000_000); // newest pin
  assert.deepEqual(await firstDrainedRoles(root, ["alpha", DIRECTOR_ROLE]), ["alpha"]);
});

test("a director prompt deferred past now does not move the director's pin ahead", async () => {
  // inboxSize counts only prompts that are due, so a not-before marker in the future leaves
  // the date order as it is.
  const root = makeRepo();
  await pinAged(root, "alpha", 1_700_000_000); // oldest pin
  await pinAged(root, "director", 1_800_000_000); // newest pin
  enqueueRolePrompt(root, DIRECTOR_ROLE, "later", Date.now() + 90 * 60_000);
  assert.deepEqual(await firstDrainedRoles(root, ["alpha", DIRECTOR_ROLE]), ["alpha"]);
});

test("every merged role queues a post-landing review, whatever its role", async () => {
  // A "changed" merge from improve queues a PostReview for its commit — part 3g makes
  // review-after-landing a property of every change, whatever the role.
  const root = makeRepo();
  const sha = pinOffMain(root, (d) => fs.writeFileSync(path.join(d, "code.txt"), "work\n"), "work by improve", { reset: true });
  await setRef(root, mergeRefName("improve"), sha);
  const shutdown = new AbortController();
  const { ctx, pipeline } = makePipeline(root, runnersFor(root, ["improve"], shutdown.signal), { signal: shutdown.signal });
  await withPi(APPROVE(), async () => {
    try {
      // Stop the instant the review is queued, so the queued review is what is asserted.
      await pumpUntil(ctx, pipeline, () => readPostReviews(root).length > 0, "the unlisted role's post-landing review to queue");
    } finally {
      // The drain only queues the PostReview — since part 2d it starts no review (the owed
      // review's start is the scheduling pass's), so no reviewer run rides behind the fake pi
      // here. Abort and await the merge tasks before withPi restores the real pi, whatever
      // their settled state (the offline principle).
      shutdown.abort();
      await Promise.allSettled(mergeTasks(pipeline).map((t) => t.promise));
    }
  });
  const queued = readPostReviews(root);
  assert.equal(queued.length, 1, "a merged role queues a PostReview for its commit");
  assert.equal(queued[0]!.role, "improve");
  assert.equal(queued[0]!.commit, sha, "the review names the merged commit");

  // An exempt-only diff (NOTES.md) queues none for the same role.
  const exempt = makeRepo();
  const shaExempt = pinOffMain(exempt, (d) => fs.writeFileSync(path.join(d, "NOTES.md"), "work\n"), "work by improve", { reset: true });
  await setRef(exempt, mergeRefName("improve"), shaExempt);
  await withPi(APPROVE(), async () => {
    const { ctx, pipeline } = makePipeline(exempt, runnersFor(exempt, ["improve"]));
    await pumpUntil(ctx, pipeline, pinDrained(exempt, pipeline, ["improve"]), "the exempt merge");
  });
  assert.equal(readPostReviews(exempt).length, 0, "an exempt-only diff queues no post-merge review");
});

test("a null-file settle writes the outcome, drops no file and keeps the pin", async () => {
  // A pin-only merge (part 3h/7) settles with file null: the outcome must still be written
  // (merge_failed + the role's state), nothing is dropped (there is no queue file), and the
  // retriable result must NOT re-queue — the pin is the waiting state and the next poll
  // retries it under MERGE_CONFLICT_LIMIT.
  const root = makeRepo();
  const sha = pinOffMain(root, (d) => fs.writeFileSync(path.join(d, "no-file.txt"), "no-file work\n"), "no-file work", { reset: true });
  await setRef(root, mergeRefName("improve"), sha);
  const state = freshRunnerState("improve");
  const noFile = { role: "improve", sha, run: 7, summary: "the work", enqueuedAt: Date.now() };

  await settleMergeOutcome(root, noFile, state, "merge_blocked", 5, { tokens: 0, cost: 0, providerCost: {} }, null);

  assert.equal(state.lastResult, "merge_blocked", "the outcome was written to the role's state");
  assert.ok(
    readEvents(root).some((e) => e.type === "merge_failed" && e.result === "merge_blocked"),
    "merge_failed fired with the result",
  );
  assert.equal(await refSha(root, mergeRefName("improve")), sha, "the pin survives — nothing dropped it");
  assert.equal(queueDepth(root), 0, "no retry entry was queued");
});

test("two overlapping drains of one pipeline start one merge task, not two", async () => {
  // drainMerge checks p.merge before its first await and re-checks it synchronously right before
  // each startMerge, so two overlapping drains of the SAME pipeline (the pump + pumpUntil shape)
  // cannot both start a task for the same kept pin: whichever reaches the re-check first assigns
  // the slot and the other sees it taken. If that guard regressed, a duplicate task would run the
  // change's check a second time. Each task runs the change's check exactly once, so the change's
  // check runs a second time iff a duplicate task started — that is the decisive, timing-
  // independent signal the flaky abort tests left (a green-fast check against a worktree a sibling
  // task reset, a duplicate merged event).
  const root = makeRepo();
  const counters = tmpdir("drain-single-flight-");
  const counter = path.join(counters, "check-count");
  fs.writeFileSync(counter, "");
  const config = {
    ...defaultConfig(),
    review: { enabled: true, exemptPaths: ["*.md", "docs/**"] },
    // One atomic append per check, so two duplicate tasks running their checks concurrently (the
    // default check cap is 2) cannot lose an increment to a read-modify-write and hide the
    // duplicate-start signal this regression reads.
    check: { command: `echo x >> '${counter}'; exit 0` },
  };
  await pinChanges(root, ["alpha"]);
  const restore = fakePi("VERDICT: approve\nok");
  const { ctx, pipeline } = makePipeline(root, runnersFor(root, ["alpha"], undefined, config), { config });
  const bg = pump(ctx, pipeline);
  try {
    // pump (background) + pumpUntil (foreground) overlap on the same pipeline — the exact shape
    // that double-started the flaky test. Drive until the one pinned change fully drains.
    await pumpUntil(ctx, pipeline, pinDrained(root, pipeline, ["alpha"]), "the one change to fully drain", 45_000);
  } finally {
    await bg.stop().catch(() => {});
    await Promise.allSettled(allTasks(pipeline));
    restore();
  }
  const runs = fs.readFileSync(counter, "utf8").split("\n").filter((line) => line !== "").length;
  assert.equal(await refSha(root, mergeRefName("alpha")), null, "the merged change's pin was consumed");
  assert.equal(runs, 1, `the one pinned change's check ran exactly once (one task); observed ${runs}`);
});

test("a queue file with no live merge ref starts no merge at the drain", async () => {
  // Part 1b/3: a queue file an older build left starts no merge — the drain reads only the
  // live merge pins. A queue file with no resolvable ref for its role must start no task and
  // log no merge outcome: the queue file alone is not waiting state the drain merges.
  const root = makeRepo();
  const sha = mainSha(root);
  // A queue file for the role, but no merge ref: the drain has nothing to merge.
  enqueueMerge(root, { role: "clean", sha, run: 1, summary: "stale", enqueuedAt: Date.now() });
  const { ctx, pipeline } = makePipeline(root, runnersFor(root, ["clean"]));
  await drainMergeQueue(ctx, pipeline);
  assert.equal(mergeTasks(pipeline).length, 0, "a queue file with no live ref starts no task");
  assert.equal(
    readEvents(root).some((e) => e.type === "merge_done" || e.type === "merge_failed"),
    false,
    "a queue file with no live ref logs no merge outcome",
  );
  assert.equal(await refSha(root, mergeRefName("clean")), null, "the queue file left no pin");
});

test("a reviewer's fix lands as an ordinary pin beside its runner's authored change, and both merge", async () => {
  // plans/review-as-run.md part 3: the review run commits the repair in its slot and leaves it
  // at its review-fix ref, and the drain lists that ref as a pin beside the role's merge ref —
  // the fix gets the same gate and merge as any authored change, and one runner may hold one of
  // each at once. The entry settles `fixed` with the sha that actually landed, and the fix is
  // re-queued for its own review.
  const root = makeRepo();
  fs.appendFileSync(path.join(root, "seed.txt"), "change\n");
  sh(root, "git", "add", "--", "seed.txt");
  sh(root, "git", "commit", "-m", "the reviewed change");
  const reviewed = headSha(root);
  // Both pins first: the fixture's pinOffMain commits with `git add -A`, which would swallow
  // the review queue file (an untracked .tumwater in a repo with no .gitignore) and a later
  // `git checkout main` would delete it from the tree — the queue must not exist yet.
  // The review run's repair: one commit on top of C, off main, at the review-fix ref.
  const fix = pinOffMain(root, (d) => fs.writeFileSync(path.join(d, "fix.txt"), "repair\n"), `tumwater(reviewer): Fix ${reviewed.slice(0, 8)} — a finding`, { reset: true });
  sh(root, "git", "checkout", "main");
  // The same runner's own authored change, pinned at its merge ref.
  const authored = pinnedCommit(root, "improve");
  await setRef(root, mergeRefName("improve"), authored);
  // The review entry, as the review run's settle leaves it: the finding recorded and the repair
  // pinned at the review-fix ref (the ref names the REVIEWED commit whatever sha it holds).
  await setRef(root, reviewFixRef(reviewed), fix);
  settlePostReview(root, reviewed, { commit: reviewed, role: "improve", summary: "the reviewed change", finding: ["a finding"], fixed: fix });
  const { ctx, pipeline } = makePipeline(root, runnersFor(root, ["improve"]));
  // An ancestor check through git itself: `merge-base --is-ancestor` exits 1 when the sha is not
  // on main, and the fixture's sh() throws on a nonzero exit.
  const onMain = (sha: string): boolean => {
    try {
      sh(root, "git", "merge-base", "--is-ancestor", sha, "main");
      return true;
    } catch {
      return false;
    }
  };
  // The fix may land as itself (it merges onto the reviewed commit) or rebased onto the authored
  // change that merged first — so the drain is done when both pins are gone, no task is still
  // settling, and the entry records the fix that actually landed.
  await pumpUntil(
    ctx,
    pipeline,
    () => {
      const settledEntry = readPostReviews(root).find((e) => e.commit === reviewed);
      return (
        mergeTasks(pipeline).length === 0 &&
        refAbsentFromFiles(root, mergeRefName("improve")) &&
        refAbsentFromFiles(root, reviewFixRef(reviewed)) &&
        settledEntry?.fixed !== undefined
      );
    },
    "both the review-fix pin and the authored pin to merge",
  );
  // Both pins are gone: the merged fix's ref (the settle deleted it) and the authored ref (the
  // merge deleted it), and no task is still settling.
  assert.ok(refAbsentFromFiles(root, mergeRefName("improve")), "the authored pin is deleted once it merges");
  assert.ok(refAbsentFromFiles(root, reviewFixRef(reviewed)), "the review-fix ref is deleted once the fix merges");
  assert.deepEqual(mergeTasks(pipeline), [], "no task is still settling");
  // The entry settles `fixed` naming the sha that actually landed — the fix's own when it
  // merged onto the reviewed commit — and the fix is re-queued for its own review.
  const settled = readPostReviews(root).find((e) => e.commit === reviewed)!;
  assert.ok(settled.fixed !== undefined, "the entry names the landed fix");
  assert.ok(onMain(settled.fixed!), "the recorded sha is on main");
  const subject = sh(root, "git", "log", "-1", "--format=%s", settled.fixed!).trim();
  assert.match(subject, /^tumwater\(reviewer\): Fix /, "the recorded sha is the reviewer's repair");
  const requeued = readPostReviews(root).find((e) => e.commit === settled.fixed)!;
  assert.ok(requeued !== undefined, "the landed fix is re-queued for its own review");
  assert.equal(
    requeued.summary,
    `tumwater(reviewer): Fix ${reviewed.slice(0, 8)} — a finding`,
    "the re-queued fix carries the fix's own subject, not the reviewed change's summary (BUGS.md 2026-12-15)",
  );
  assert.equal(requeued.repairs, reviewed, "the re-queued fix names the commit its repair answers");
  assert.equal(requeued.rejected, undefined, "the re-queued fix is pending, not settled");
});

test("a user abort of a reviewer-fix task discards the fix's ref alone — the role's authored pin survives", async () => {
  // plans/review-as-run.md part 3, the repair's finding: `tumwater abort --role <role>` reaches
  // the review-fix task through the role it merges for (the task's roles are [entry.role]), and
  // the stop throws the fix away — committed work at the review-fix ref — but the role's merge
  // ref is a DIFFERENT, authored change the runner may hold beside the fix. The task's finally
  // must discard the fix's ref alone: discarding the role's merge ref with it would throw away
  // the runner's own authored work on a stop that never touched it.
  const root = makeRepo();
  fs.appendFileSync(path.join(root, "seed.txt"), "change\n");
  sh(root, "git", "add", "--", "seed.txt");
  sh(root, "git", "commit", "-m", "the reviewed change");
  const reviewed = headSha(root);
  // The repair, off main — at a committer date OLD enough to sort ahead of the authored pin:
  // equal dates keep the candidate list's order (authored pins first), and this test needs the
  // fix's task to be the one in flight when the abort lands.
  sh(root, "git", "checkout", "--detach");
  sh(root, "git", "reset", "--hard", "main");
  fs.writeFileSync(path.join(root, "fix.txt"), "repair\n");
  sh(root, "git", "add", "-A");
  execFileSync("git", ["commit", "-m", `tumwater(reviewer): Fix ${reviewed.slice(0, 8)} — a finding`], {
    cwd: root,
    env: { ...process.env, GIT_COMMITTER_DATE: "2000-01-01T00:00:00 -0700" },
  });
  const fix = headSha(root);
  sh(root, "git", "checkout", "main");
  // The same runner's own authored change, pinned at its merge ref — the pin the abort must NOT
  // discard (pinnedCommit stamps 2001, after the fix's 2000).
  const authored = pinnedCommit(root, "improve");
  await setRef(root, mergeRefName("improve"), authored);
  await setRef(root, reviewFixRef(reviewed), fix);
  settlePostReview(root, reviewed, { commit: reviewed, role: "improve", summary: "the reviewed change", finding: ["a finding"], fixed: fix });
  const flags = tmpdir("abort-review-fix-");
  const config = {
    ...defaultConfig(),
    check: {
      command:
        `if [ -f fix.txt ]; then touch '${path.join(flags, "fix-blocking")}'; ` +
        `i=0; while [ ! -f '${path.join(flags, "fix-release")}' ] && [ $i -lt 600 ]; do sleep 0.1; i=$((i+1)); done; fi`,
    },
  };
  const restore = fakePi(APPROVE());
  const { ctx, pipeline } = makePipeline(root, runnersFor(root, ["improve"], undefined, config), { config });
  try {
    // The oldest pin is the fix's: its task gates the fix ref and blocks the check on the
    // release file, while the authored pin waits behind the held slot.
    await pumpUntil(ctx, pipeline, () => fs.existsSync(path.join(flags, "fix-blocking")), "the fix task's gate to be in flight", 30_000);
    const merge = pipeline.merge;
    assert.ok(merge, "the review-fix task is in flight");
    // `tumwater abort --role improve` reaches the task through the role it merges for.
    writeJsonFile(abortRequestPath(root, "improve"), { at: Date.now() });
    consumeAbortRequests(root, [], abortableMerges(pipeline));
    fs.writeFileSync(path.join(flags, "fix-release"), "");
    const [settled] = await Promise.allSettled([merge.promise]);
    assert.equal(settled?.status, "fulfilled", "the aborted task's settle resolves");
    assert.equal(pipeline.merge, null, "the merge slot freed");
    // The fix is committed work the stop throws away: its ref is discarded.
    assert.ok(refAbsentFromFiles(root, reviewFixRef(reviewed)), "the aborted fix's ref is discarded");
    // The role's merge ref is a different change the runner holds beside the fix: the fix
    // task's stop must not discard it.
    assert.equal(await refSha(root, mergeRefName("improve")), authored, "the role's authored pin survives the fix task's abort");
  } finally {
    fs.writeFileSync(path.join(flags, "fix-release"), "");
    await Promise.allSettled(allTasks(pipeline));
    restore();
  }
});

test("a post-merge fix whose content main already holds settles repaired, not as a failed merge", async () => {
  // BUGS.md 2026-12-26: the rebase drops a repair main already carries, so the fast-forward moves
  // nothing ("changed" with no merged commit) and the pin's ref is already gone. The entry settles
  // `fixed` by main's tip — counting no failure, warning nothing, queueing no review of a commit
  // that never landed — and never records the unmerged pin's sha as merged.
  const root = makeRepo();
  fs.appendFileSync(path.join(root, "seed.txt"), "change\n");
  sh(root, "git", "add", "--", "seed.txt");
  sh(root, "git", "commit", "-m", "the reviewed change");
  const reviewed = headSha(root);
  const fix = pinOffMain(root, (d) => fs.writeFileSync(path.join(d, "fix.txt"), "repair\n"), `tumwater(reviewer): Fix ${reviewed.slice(0, 8)} — a finding`, { reset: true });
  // Main lands the same repair as its own commit, so the pinned fix rebases to nothing.
  fs.writeFileSync(path.join(root, "fix.txt"), "repair\n");
  sh(root, "git", "add", "-A");
  sh(root, "git", "commit", "-m", "the repair, landed directly");
  await setRef(root, reviewFixRef(reviewed), fix);
  settlePostReview(root, reviewed, { commit: reviewed, role: "improve", summary: "the reviewed change", finding: ["a finding"], fixed: fix });
  const restore = fakePi(APPROVE());
  const { ctx, pipeline } = makePipeline(root, runnersFor(root, ["improve"]));
  try {
    await pumpUntil(
      ctx,
      pipeline,
      () => mergeTasks(pipeline).length === 0 && refAbsentFromFiles(root, reviewFixRef(reviewed)),
      "the review-fix pin to settle",
    );
    const settled = readPostReviews(root);
    assert.equal(settled.length, 1, "no review is queued for a fix that never landed");
    const entry = settled[0]!;
    assert.equal(entry.failures, undefined, "no failed merge is counted");
    assert.equal(entry.lastFailure, undefined, "no failure detail is recorded");
    assert.notEqual(entry.fixed, fix, "the unmerged pin's sha is not recorded as merged");
    // The recorded sha is main's tip — on main by definition; `merge-base --is-ancestor` exits 0.
    sh(root, "git", "merge-base", "--is-ancestor", entry.fixed!, "main");
    assert.equal(
      readEvents(root).some((e) => e.type === "warning" && String(e.message).includes("could not merge")),
      false,
      "no could-not-merge warning is logged",
    );
  } finally {
    await Promise.allSettled(allTasks(pipeline));
    restore();
  }
});
