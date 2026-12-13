/** The fold-and-warn wrapper of src/run/run-summary-recovery.ts: `foldAgentCommitsSince` is the
 * one home of the INV-H1 fold warning's wording, shared by the authoring run (runner-run.ts) and
 * the recovery module's own follow-up turns. The git layer beneath it (foldCommitsSince) is
 * pinned in agent-commit-fold.test.ts; the end-to-end fold tests only assert the warning's tail
 * ("folded into tumwater's commit"), so the count prefix and its singular/plural boundary —
 * `agent made ${plural(folded, "commit")} during the run; ` — and the zero-fold silence are
 * pinned here, where the text is the contract (the operator reads it in the run log). */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { foldAgentCommitsSince } from "../src/run/run-summary-recovery.js";
import { headOf } from "../src/git/git.js";
import { commitIn, initializedRepo, sh } from "./fixtures/repo-fixtures.js";

/** A ctx that only records warnings — the wrapper's whole interface. */
function warnCtx(): { warnings: string[]; warn(message: string): void } {
  const warnings: string[] = [];
  return { warnings, warn: (message: string) => void warnings.push(message) };
}

test("foldAgentCommitsSince folds the commits and warns with the plural count", async () => {
  const repo = await initializedRepo();
  const base = await headOf(repo, "HEAD");
  fs.writeFileSync(path.join(repo, "one.txt"), "1");
  commitIn(repo, "one");
  fs.writeFileSync(path.join(repo, "two.txt"), "2");
  commitIn(repo, "two");

  const ctx = warnCtx();
  await foldAgentCommitsSince(ctx, repo, base);

  assert.deepEqual(ctx.warnings, [
    "agent made 2 commits during the run; folded into tumwater's commit",
  ]);
  assert.equal(await headOf(repo, "HEAD"), base, "the fold returned HEAD to the base");
  assert.deepEqual(
    sh(repo, "git", "diff", "--cached", "--name-only").split("\n").sort(),
    ["one.txt", "two.txt"],
    "the folded commits' content stays as staged edits",
  );
});

test("foldAgentCommitsSince warns with the singular count for one agent commit", async () => {
  const repo = await initializedRepo();
  const base = await headOf(repo, "HEAD");
  fs.writeFileSync(path.join(repo, "one.txt"), "1");
  commitIn(repo, "one");

  const ctx = warnCtx();
  await foldAgentCommitsSince(ctx, repo, base);

  assert.deepEqual(ctx.warnings, [
    "agent made 1 commit during the run; folded into tumwater's commit",
  ]);
  assert.equal(await headOf(repo, "HEAD"), base);
});

test("foldAgentCommitsSince is silent when the agent made no commits", async () => {
  const repo = await initializedRepo();
  const base = await headOf(repo, "HEAD");
  fs.writeFileSync(path.join(repo, "dirty.txt"), "x");

  const ctx = warnCtx();
  await foldAgentCommitsSince(ctx, repo, base);

  assert.deepEqual(ctx.warnings, [], "no warning when nothing was folded");
  assert.equal(await headOf(repo, "HEAD"), base, "HEAD never moved");
  assert.ok(fs.existsSync(path.join(repo, "dirty.txt")), "the uncommitted edit is untouched");
});
