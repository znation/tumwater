import test from "node:test";
import assert from "node:assert/strict";
import { drainInFlightWork, MERGE_ABORT_SETTLE_FLOOR_MS } from "../src/run/run-timing.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { warningMessages } from "./fixtures/log-fixtures.js";
import { flushImmediate, scriptedTimers } from "./helpers/wait.js";
import { standInMerge } from "./fixtures/merge-fixtures.js";
import { errnoError, patchFsMethod } from "./helpers/fs-faults.js";

// A run-timing guarantee the neighbouring files do not catch breaking: a restart's hand-off
// folds every merge task into one wait that names all their roles.

test("a restart's hand-off waits for every merge task and names all their roles", async () => {
  const root = tmpdir();
  let resolve1!: () => void;
  let resolve2!: () => void;
  const t1 = new Promise<void>((r) => (resolve1 = r));
  const t2 = new Promise<void>((r) => (resolve2 = r));
  const timers = scriptedTimers();
  let aborts = 0;
  let returned = false;
  const drain = drainInFlightWork(
    root,
    new Set(),
    new Set(),
    [standInMerge(t1, ["clean"]), standInMerge(t2, ["dedupe"])],
    true,
    5_000,
    () => void aborts++,
    timers.after,
  ).then(() => (returned = true));
  assert.deepEqual(timers.delays, [5_000]);
  resolve1();
  await flushImmediate();
  assert.equal(returned, false, "one merge task finishing does not end the hand-off");
  assert.equal(timers.pending(), 1, "the window stays armed for the second task");
  resolve2();
  await drain;
  assert.equal(aborts, 0);
  assert.equal(timers.pending(), 0);
  const w = warningMessages(root);
  assert.equal(w.length, 1);
  assert.match(w[0]!, /^restart waiting on the merge in progress for clean, dedupe \(deadline 5s\)$/);
});

test("a restart waits an in-flight review task inside its hand-off window like any task", async () => {
  // The review split is gone (plans/review-as-run.md part 2c): a post-merge review is a run of
  // its author's runner, so its record in the pipeline is no longer a review-only stop at the
  // hand-off's start — it waits inside the one announced window like any in-flight task, and the
  // caller's internal stop is what ends it at the deadline. Its abort path keeps its entry queued
  // with its session for the next attempt (INV-BT9, pinned by the permit tests), which is the
  // guarantee the old at-once stop existed to deliver.
  const root = tmpdir();
  let resolveReview!: () => void;
  let resolveMerge!: () => void;
  const review = standInMerge(new Promise<void>((r) => (resolveReview = r)), ["improve"]);
  const mergeTask = standInMerge(new Promise<void>((r) => (resolveMerge = r)), ["clean"]);
  const timers = scriptedTimers();
  let aborts = 0;
  let returned = false;
  const drain = drainInFlightWork(root, new Set(), new Set(), [review, mergeTask], true, 5_000, () => void aborts++, timers.after).then(() => (returned = true));
  assert.deepEqual(timers.delays, [5_000], "the review task gets the hand-off window like any task — no review-only floor");
  assert.equal(review.controller.signal.aborted, false, "the review is not stopped at the hand-off's start");
  assert.equal(mergeTask.controller.signal.aborted, false, "the merge is not aborted before its window");
  assert.equal(aborts, 0);
  resolveReview();
  await flushImmediate();
  assert.equal(returned, false, "one task finishing does not end the hand-off");
  resolveMerge();
  await drain;
  assert.equal(timers.pending(), 0, "the window was cleared on settle");
  const w = warningMessages(root);
  assert.equal(w.length, 1, "the one merge wait is announced once, naming both roles");
  assert.match(w[0]!, /^restart waiting on the merge in progress for improve, clean \(deadline 5s\)$/);
});

test("a wedged review task gets the hand-off window and the settle floor like any task", async () => {
  // The split's review-only stop is gone: a review task wedged past its abort is the wedged-merge
  // case — the hand-off window first, the caller's internal stop at its lapse, the abort-settle
  // floor after, and the hand-off goes ahead without it. The review run's own abort path settles
  // its entry queued with resume (the permit tests pin that); nothing here is review-specific.
  const root = tmpdir();
  const review = standInMerge(new Promise<void>(() => {}), ["feature"]);
  const timers = scriptedTimers();
  let aborts = 0;
  const drain = drainInFlightWork(root, new Set(), new Set(), [review], true, 5_000, () => void aborts++, timers.after);
  assert.deepEqual(timers.delays, [5_000], "the wedged review task gets the hand-off window, not a review-only settle floor");
  assert.equal(aborts, 0, "nothing is aborted before the window lapses");
  timers.fire(); // the window lapses with the task still wedged
  await flushImmediate();
  assert.equal(aborts, 1, "the window's lapse stops the task through the caller's internal stop");
  assert.deepEqual(timers.delays, [5_000, MERGE_ABORT_SETTLE_FLOOR_MS], "the abort's settle window is the floor, not the tiny deadline");
  timers.fire(); // the floor lapses with the run still wedged
  await drain;
  assert.equal(timers.pending(), 0, "the hand-off armed nothing else behind the wedged task");
});

/** Make every append to an events feed fail with ENOSPC; returns the undo. */
function unwritableEventsFeed(): () => void {
  return patchFsMethod("appendFileSync", (orig) => (file, ...rest) => {
    if (typeof file === "string" && file.endsWith("events.jsonl")) throw errnoError("ENOSPC");
    return (orig as (...a: unknown[]) => unknown)(file, ...rest);
  });
}

test("an operator stop with an unwritable events feed still waits out the merge before it returns", async () => {
  const root = tmpdir();
  let resolveTask!: () => void;
  const task = new Promise<void>((r) => (resolveTask = r));
  const undo = unwritableEventsFeed();
  try {
    let settled = false;
    const drain = drainInFlightWork(root, new Set(), new Set(), [standInMerge(task, ["clean"])], false, 5_000, () => {}).then(
      () => (settled = true),
    );
    await flushImmediate();
    assert.equal(settled, false, "the unwritable feed did not end the drain before the merge settled");
    resolveTask();
    await drain;
  } finally {
    undo();
  }
});

test("a restart's hand-off with an unwritable events feed still aborts past its window and resolves", async () => {
  const root = tmpdir();
  let resolveTask!: () => void;
  const task = new Promise<void>((r) => (resolveTask = r));
  const timers = scriptedTimers();
  let aborts = 0;
  const undo = unwritableEventsFeed();
  try {
    const drain = drainInFlightWork(
      root,
      new Set(),
      new Set(),
      [standInMerge(task, ["clean"])],
      true,
      50,
      () => void aborts++,
      timers.after,
    );
    timers.fire();
    await flushImmediate();
    assert.equal(aborts, 1);
    resolveTask();
    await drain;
  } finally {
    undo();
  }
});
