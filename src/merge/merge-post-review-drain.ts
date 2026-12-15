import { warnEventBestEffort, TUMWATER_SOURCE } from "../events/events.js";
import type { PostReview } from "../review/post-merge-review.js";
import { shortSha } from "../text/format.js";
import { errorMessage } from "../text/text.js";
import { abortOnShutdown, guardMergeTask, type InFlightMerge, type MergePipeline, type MergePipelineContext } from "./merge-pipeline.js";
import { mergeReviewerFix } from "./merge-post-review-fix.js";
import type { RoleRunner } from "../runner/runner.js";

/** The post-merge review's fix landing (plans/review-as-run.md part 2d): the drain that once
 * started every owed review is gone — the scheduling pass selects the owed reviews
 * (scheduling/scope.ts's owed map, the queue's own `unreviewed` selection) and the launch pass
 * runs each on the author runner's `reviewRun` arm (orchestrator-launch.ts's review arm, part
 * 2a's mechanism). What remains here is the one task a review's settle can start: a `fixed`
 * verdict's reviewer-fix landing, as its own task in the pipeline's fix-landing slot
 * (`MergePipeline.reviewFix`, part 2c's rename). The launch pass wires it as the review run's
 * `mergeFix` settle hook. */

/** Start the reviewer-fix landing a `fixed` verdict's settle asked for, as the one task in
 * `p.reviewFix` — the slot holds no review record anymore (the review run is the author
 * runner's, tracked in the launch pass's in-flight bucket). `mergeReviewerFix` does the whole
 * landing — pin sync, pre-check, merge, merged-tree re-verify and the settle that requeues the
 * fix — in the post-review worktree, holding no permit of its own; its internal runs take the
 * merge tiers as the merge slot's do. A throw inside it is reported best-effort like any
 * task's, and the entry stays as the settle left it. */
export function startReviewerFix(
  ctx: MergePipelineContext,
  p: MergePipeline,
  entry: PostReview,
  fix: string,
  reasons: string[],
  author: RoleRunner,
): void {
  const task: InFlightMerge = { promise: Promise.resolve(), controller: new AbortController(), roles: [entry.role], userAborted: false };
  p.reviewFix = task;
  const detach = abortOnShutdown(ctx.signal, task.controller);
  const run = (async () => {
    try {
      await mergeReviewerFix(ctx, entry, fix, reasons, author.state);
    } catch (err) {
      warnEventBestEffort(ctx.root, TUMWATER_SOURCE, `the reviewer fix of ${shortSha(entry.commit)} could not land: ${errorMessage(err)}`);
    } finally {
      detach();
      if (p.reviewFix === task) p.reviewFix = null;
    }
  })();
  task.promise = guardMergeTask(ctx.root, `reviewer fix of ${shortSha(entry.commit)}`, run);
}
