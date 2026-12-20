/** The in-lock repairs' shared tail (src/merge/merge-repair.ts): the amend's success arm's
 * rewritten head and clean tree, the failure arm's never-throws contract, and the two re-add
 * passes' shared pure steps — surplusOverMain's had-before rule and removeBlocks's block
 * removal. The end-to-end repairs (the placeholder dropped, the replayed copy dropped, the
 * empty amended commit) live in merge-to-main.test.ts's repair section. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  amendRepairedFile,
  removeBlocks,
  surplusOverMain,
} from "../src/merge/merge-repair.js";
import {
  assertClean,
  gitInit,
  gitRunner,
  headSha,
  initializedWorktree,
  tmpdir,
} from "./fixtures/repo-fixtures.js";

test("the amend writes the repaired text, rewrites the head in place, and leaves the tree clean", async () => {
  const { wt } = await initializedWorktree("improve");
  const git = gitRunner(wt);
  const shaBefore = headSha(wt);
  const countBefore = git("rev-list", "--count", "HEAD");
  const plansBefore = fs.readFileSync(path.join(wt, "PLANS.md"), "utf8");

  const amended = await amendRepairedFile(wt, "PLANS.md", "# Plans\n\nrepaired\n");

  assert.equal(amended, true, "the write, the add and the amend all completed");
  assert.equal(
    fs.readFileSync(path.join(wt, "PLANS.md"), "utf8"),
    "# Plans\n\nrepaired\n",
    "the worktree holds the repaired text",
  );
  assert.notEqual(headSha(wt), shaBefore, "the head commit was rewritten");
  assert.equal(
    git("rev-list", "--count", "HEAD"),
    countBefore,
    "the rewrite amended the head in place, not appended a commit",
  );
  assert.notEqual(plansBefore, "# Plans\n\nrepaired\n", "the fixture's plans file really changed");
  assertClean(wt, "the amended head and the worktree agree");
});

test("an amend that cannot complete reports false and never throws", async () => {
  // A repo with no commit: git refuses --amend ("nothing to amend"), so the write and the add
  // succeed and the commit step throws — the helper's contract is to report false, leaving the
  // merge unblocked, never to throw at the repair pass.
  const dir = tmpdir();
  gitInit(dir);
  const amended = await amendRepairedFile(dir, "seed.txt", "repaired\n");
  assert.equal(amended, false, "the failed repair reports false instead of throwing");
});

test("surplusOverMain keeps only the copies past main's, and only keys main already holds", () => {
  const head = new Map([
    ["a", 2],
    ["b", 1],
    ["new", 3],
  ]);
  const main = new Map([
    ["a", 1],
    ["b", 1],
  ]);
  const surplus = surplusOverMain(head, main);
  assert.equal(surplus.get("a"), 1, "the key the tree holds twice and main once has one surplus");
  assert.equal(surplus.has("b"), false, "equal counts hold no surplus");
  assert.equal(surplus.has("new"), false, "a key main never held is new work, never a re-add");
});

test("removeBlocks drops each block's lines and keeps the file's shape", () => {
  // Ranges as actionableEntryRanges reports them: 1-based, inclusive, ending at the line
  // before the next heading — the blank line before `## Second` leaves with the block.
  const text = "intro\n\n## First\n\nbody one\n\n## Second\n\nbody two\n";
  const blocks = [{ title: "First", start: 3, end: 6 }];
  assert.equal(
    removeBlocks(text, blocks),
    "intro\n\n## Second\n\nbody two\n",
    "the block's lines drop and the trailing newline survives",
  );
});
