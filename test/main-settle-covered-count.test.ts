import test from "node:test";
import assert from "node:assert/strict";
import { countCovered } from "../src/baseline/main-settle.js";
import { gitRunner, headSha, makeRepo, seedCommit } from "./fixtures/repo-fixtures.js";

// countCovered (src/baseline/main-settle.ts) is the `covered` count on a main_check event: the
// first-parent commits between the previous watched head and the new one, or 1 when there is no
// previous head. It feeds the main-watch-full caller and recordMainCheck, and the floor of 1 keeps
// a re-check of the same head (zero commits) from reading as a check that covered nothing. The
// main-watch tests pin positive counts on a linear chain only; the floor, the --first-parent
// restriction over a merge, and a previous head git cannot resolve were not pinned.

test("countCovered is 1 when there is no previous head, whatever the new head is", async () => {
  const repo = makeRepo();
  seedCommit(repo, "b.txt", "b\n", "B");
  seedCommit(repo, "c.txt", "c\n", "C");
  assert.equal(await countCovered(repo, undefined, headSha(repo)), 1);
});

test("countCovered counts the first-parent commits above the previous head on a linear chain", async () => {
  const repo = makeRepo();
  const previous = headSha(repo);
  seedCommit(repo, "b.txt", "b\n", "B");
  seedCommit(repo, "c.txt", "c\n", "C");
  seedCommit(repo, "d.txt", "d\n", "D");
  assert.equal(await countCovered(repo, previous, headSha(repo)), 3);
});

test("countCovered floors at 1 when the previous head is the new head (zero commits between)", async () => {
  const repo = makeRepo();
  seedCommit(repo, "b.txt", "b\n", "B");
  const head = headSha(repo);
  assert.equal(await countCovered(repo, head, head), 1);
});

test("countCovered counts a merged branch as its first-parent commits only", async () => {
  const repo = makeRepo();
  const git = gitRunner(repo);
  const previous = headSha(repo);
  git("checkout", "-q", "-b", "side");
  seedCommit(repo, "s1.txt", "s1\n", "S1");
  seedCommit(repo, "s2.txt", "s2\n", "S2");
  git("checkout", "-q", "main");
  seedCommit(repo, "m1.txt", "m1\n", "M1");
  git("merge", "-q", "--no-ff", "-m", "merge side", "side");
  // Above `previous` on main's first-parent chain: the mainline commit M1 and the merge commit.
  // The side branch's two commits are reached only through the merge's second parent.
  assert.equal(await countCovered(repo, previous, headSha(repo)), 2);
});

test("countCovered falls back to 1 when git cannot resolve the previous head", async () => {
  const repo = makeRepo();
  seedCommit(repo, "b.txt", "b\n", "B");
  const unknown = "0".repeat(40);
  assert.equal(await countCovered(repo, unknown, headSha(repo)), 1);
});
