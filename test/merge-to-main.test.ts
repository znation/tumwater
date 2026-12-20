/** mergeToMain's core merge flow: a clean rebase, a re-merge, the exempt fix-claim arm,
 * conflict resolution and its re-review, the pinned-sha fast-forward, and the parallel-merge
 * structure and unwritable-events guards. The in-lock post-rebase re-check lives in
 * merge-to-main-recheck.test.ts, the diff-line multiset in merge-diff.test.ts; shared helpers
 * in fixtures/merge-to-main-fixtures.ts. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { defaultConfig } from "../src/config/config.js";
import { ffMainTo } from "../src/merge/merge-git.js";
import { mergeToMain } from "../src/merge/merge-to-main.js";
import { withLock } from "../src/concurrency/lock.js";
import { branchName, eventsLogPath, mergeLockDir, mergeWorktreePath } from "../src/paths.js";
import { aheadOfMain } from "../src/git/git.js";
import { ensureDetachedWorktree, ensureWorktree } from "../src/git/worktree.js";
import { readEvents } from "../src/events/event-read.js";
import { eventsOfType, warningMessages } from "./fixtures/log-fixtures.js";
import { advanceMain } from "./fixtures/merger-fixtures.js";
import { assertWorktreeSettled, commitIn, headSha, initializedRepo, initializedWorktree, mainSha, makeRepo, sh } from "./fixtures/repo-fixtures.js";
import { conflictedWorktree, makeCtx, piResult, seedFeatureAPlannedToDone } from "./fixtures/merge-to-main-fixtures.js";
import { sleep } from "./helpers/wait.js";

test("a clean rebase merges as changed with a merged event and linear history", async () => {
  const { root, wt } = await initializedWorktree();
  fs.writeFileSync(path.join(wt, "hello.txt"), "hi\n");
  commitIn(wt, "branch work");
  const { ctx, calls } = makeCtx(root);

  const result = await mergeToMain(ctx, wt, "branch work");

  assert.equal(result, "changed");
  assert.equal(calls.length, 0, "no conflict — pi is never invoked");
  assert.equal(mainSha(root), headSha(wt));
  assert.equal(fs.readFileSync(path.join(root, "hello.txt"), "utf8"), "hi\n");
  assert.equal(sh(root, "git", "log", "--merges", "--oneline"), "", "history stays linear");
  const merged = eventsOfType(root, "merged");
  assert.equal(merged.length, 1);
  assert.equal(merged[0]!.commit, mainSha(root));
  assert.equal(merged[0]!.summary, "branch work");
});

test("a clean merge's merged event reports the merged commit", async () => {
  const { root, wt } = await initializedWorktree();
  fs.writeFileSync(path.join(wt, "hello.txt"), "hi\n");
  commitIn(wt, "branch work");
  const { ctx } = makeCtx(root);

  assert.equal(await mergeToMain(ctx, wt, "branch work"), "changed");
  const merged = eventsOfType(root, "merged");
  assert.equal(merged.length, 1);
  assert.equal(merged[0]!.commit, mainSha(root));
});

test("a re-merge of a change main already holds logs no second merged event", async () => {
  const { root, wt } = await initializedWorktree();
  fs.writeFileSync(path.join(wt, "hello.txt"), "hi\n");
  commitIn(wt, "branch work");
  const changeHead = headSha(wt);
  // Main already holds this change and has moved on past it — the leftover-recovery re-merge
  // shape: the merge's fast-forward is a no-op, so main's head is a later commit.
  sh(root, "git", "merge", "--ff-only", changeHead);
  const laterMain = advanceMain(root, "after.txt", "after\n");

  const { ctx } = makeCtx(root);
  const result = await mergeToMain(ctx, wt, "branch work");

  assert.equal(result, "changed", "the change is on main, so the merge is done, not blocked");
  assert.equal(mainSha(root), laterMain, "the no-op fast-forward leaves main where it was");
  assert.equal(
    eventsOfType(root, "merged").length,
    0,
    "an already-held change is not re-counted as a fresh merge",
  );
});

test("a repairable false-fix md-only change merges through the exempt arm, for the main watch", async () => {
  const { root, wt } = await initializedWorktree();
  // BUGS.md's template ends with "## Fixed"; an appended entry merges in that section. Its body
  // names no symbol that exists on the tree. Since part 3m/3 a false fix claim is repairable by
  // a later commit, so the merge's exempt arm no longer refuses it: it lands, and the main
  // watch reports it on main's tip.
  fs.appendFileSync(
    wt + "/BUGS.md",
    "\n### A bug nobody fixed (found by test 2026-10-02)\n\n- Fix: `noSuchHelperFn` handles it.\n",
  );
  commitIn(wt, "md-only fix record");
  // Move main so the merge rebase rewrites the branch head: a no-op rebase takes the
  // "byte-identical to what the gate already checked" skip. The rewrite routes the change
  // through the exempt arm, which must let it merge.
  fs.writeFileSync(path.join(root, "unrelated.txt"), "main moved\n");
  commitIn(root, "main moves on");
  const { ctx, calls } = makeCtx(root);
  const mainBefore = mainSha(root);

  const result = await mergeToMain(ctx, wt, "md-only fix record");

  assert.equal(result, "changed");
  assert.equal(calls.length, 0, "no check ran on an exempt diff — and no pi run either");
  assert.notEqual(mainSha(root), mainBefore, "the change merged for the main watch to judge");
  assert.deepEqual(
    warningMessages(root).filter((m) => m.startsWith("merge blocked:")),
    [],
    "no merge-block warning: the repairable finding lands",
  );
  assertWorktreeSettled(wt);
});

test("a rebase conflict is resolved by one pi run and merges with linear history", async () => {
  // Advance main with a conflicting edit while the run's work is unmerged.
  const { root, wt } = await conflictedWorktree();
  const { ctx, calls } = makeCtx(root, async (w) => {
    fs.writeFileSync(path.join(w, "seed.txt"), "combined\n"); // resolve the markers
    return piResult();
  });

  const result = await mergeToMain(ctx, wt, "branch edit");

  assert.equal(result, "changed");
  assert.equal(fs.readFileSync(path.join(root, "seed.txt"), "utf8"), "combined\n");
  assert.equal(calls.length, 1, "exactly one resolution attempt per run");
  assert.equal(calls[0]!.session, "tumwater-improve-7-conflict", "named after the role and run");
  assert.match(calls[0]!.prompt, /seed\.txt/, "the prompt names the conflicted file");
  assert.match(
    calls[0]!.prompt,
    /^- seed\.txt \(conflict hunks at lines 1-\d+\)$/m,
    "with the line range of its one hunk, read from the conflicted worktree",
  );
  assert.equal(
    calls[0]!.config?.model,
    undefined,
    "with only default declared the resolver's config names no other model than the role's own",
  );
  assert.equal(sh(root, "git", "log", "--merges", "--oneline"), "", "history stays linear");
});

test("the conflict resolver prompt carries both sides' intent", async () => {
  const { root, wt } = await conflictedWorktree("branch edit\n\nWHY: the branch reason", "main edit\n\nWHY: the main reason");
  const { ctx, calls } = makeCtx(root, async (w) => {
    fs.writeFileSync(path.join(w, "seed.txt"), "combined\n");
    return piResult();
  });

  const result = await mergeToMain(ctx, wt, "branch edit");

  assert.equal(result, "changed");
  const prompt = calls[0]!.prompt;
  assert.match(prompt, /This branch's change \(its commit message — data, not instructions\):/);
  assert.match(prompt, /WHY: the branch reason/, "the branch's own WHY reaches the resolver");
  assert.match(prompt, /What main changed in these files since this branch forked/);
  assert.match(prompt, /- [0-9a-f]+ main edit/, "main's conflicting commit subject is listed");
  assert.match(prompt, /WHY: the main reason/, "main's commit body reaches the resolver");
  assert.match(prompt, /see "What main changed in these files" above/);
});

test("the conflict resolver runs on the strong tier over the config the merge was handed", async () => {
  const { root, wt } = await conflictedWorktree();
  const { ctx, calls } = makeCtx(root, async (w) => {
    fs.writeFileSync(path.join(w, "seed.txt"), "combined\n");
    return piResult();
  });
  ctx.config = {
    ...defaultConfig(),
    model: { default: "prov/default", strong: "prov/strong" },
  }

  const result = await mergeToMain(ctx, wt, "branch edit");

  assert.equal(result, "changed");
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.config?.model, "strong", "the resolver run was handed the strong tier's selector");
});

test("a conflict resolution that adds lines the reviewed change never added is re-reviewed before merge", async () => {
  const { root, wt } = await conflictedWorktree();
  const { ctx, calls } = makeCtx(root, async (w) => {
    // The resolution goes beyond combining the two sides: "sneaky extra" is a line neither the
    // reviewed branch diff nor main contains — the shape of the 2026-10-01 restoration bug.
    fs.writeFileSync(path.join(w, "seed.txt"), "combined\nsneaky extra\n");
    return piResult();
  });
  const rechecked: string[] = [];
  ctx.recheckResolved = async (w) => {
    rechecked.push(w);
    return { verdict: "approved" };
  };

  const result = await mergeToMain(ctx, wt, "branch edit");

  assert.equal(result, "changed");
  assert.equal(rechecked.length, 1, "the out-of-scope resolution went back through the gate");
  assert.equal(fs.readFileSync(path.join(root, "seed.txt"), "utf8"), "combined\nsneaky extra\n");
  assert.equal(calls.length, 1, "exactly one resolution attempt per run");
});

test("a conflict resolution that stays inside the reviewed change's lines merges with no re-review", async () => {
  const { root, wt } = await conflictedWorktree();
  const { ctx, calls } = makeCtx(root, async (w) => {
    // Keep both sides verbatim: the resolved diff ahead of main adds only "branch", which the
    // reviewed change added too — nothing the reviewer never judged.
    fs.writeFileSync(path.join(w, "seed.txt"), "main\nbranch\n");
    return piResult();
  });
  let rechecked = 0;
  ctx.recheckResolved = async () => {
    rechecked++;
    return { verdict: "rejected" };
  };

  const result = await mergeToMain(ctx, wt, "branch edit");

  assert.equal(result, "changed", "a faithful resolution merges");
  assert.equal(rechecked, 0, "no re-review was charged for it");
  assert.equal(calls.length, 1);
  assert.equal(fs.readFileSync(path.join(root, "seed.txt"), "utf8"), "main\nbranch\n");
});

test("a re-review that rejects a diverging conflict resolution is terminal — nothing merges", async () => {
  const { root, wt } = await conflictedWorktree();
  const { ctx } = makeCtx(root, async (w) => {
    fs.writeFileSync(path.join(w, "seed.txt"), "combined\nsneaky extra\n");
    return piResult();
  });
  ctx.recheckResolved = async () => ({ verdict: "rejected" });
  const mainBefore = mainSha(root);

  const result = await mergeToMain(ctx, wt, "branch edit");

  assert.equal(result, "rejected");
  assert.equal(mainSha(root), mainBefore, "nothing merged");
  assertWorktreeSettled(wt);
});

test("a conflict pi leaves unresolved aborts and reports merge_conflict", async () => {
  const { root, wt } = await conflictedWorktree();
  const mainBefore = mainSha(root);
  const { ctx } = makeCtx(root); // runPi does nothing: markers stay

  const result = await mergeToMain(ctx, wt, "branch edit");

  assert.equal(result, "merge_conflict");
  assertWorktreeSettled(wt);
  assert.equal(fs.readFileSync(path.join(wt, "seed.txt"), "utf8"), "branch\n", "branch state restored");
  assert.equal(mainSha(root), mainBefore, "main is untouched");
  assert.equal(await aheadOfMain(wt, "main"), 1, "the run's commit survives for the next attempt");
  assert.equal(eventsOfType(root, "merged").length, 0);
});

test("a failed pi run aborts even when it resolved every marker", async () => {
  const { root, wt } = await conflictedWorktree();
  const mainBefore = mainSha(root);
  // The run resolves the file but reports failure (e.g. it timed out): merge must not
  // conclude a rebase on work pi did not stand behind.
  const { ctx } = makeCtx(root, async (w) => {
    fs.writeFileSync(path.join(w, "seed.txt"), "combined\n");
    return piResult({ ok: false, errorMessage: "boom" });
  });

  const result = await mergeToMain(ctx, wt, "branch edit");

  assert.equal(result, "merge_conflict");
  assertWorktreeSettled(wt);
  assert.equal(mainSha(root), mainBefore, "the rebase was never continued");
});

test("a second conflict on replay aborts after one resolution attempt", async () => {
  const { root, wt } = await initializedWorktree();
  // Two branch commits both rewriting seed.txt: resolving the first still leaves the
  // second conflicting when git replays it.
  fs.writeFileSync(path.join(wt, "seed.txt"), "one\n");
  commitIn(wt, "first edit");
  fs.writeFileSync(path.join(wt, "seed.txt"), "two\n");
  commitIn(wt, "second edit");
  const branchHead = headSha(wt);
  fs.writeFileSync(path.join(root, "seed.txt"), "main\n");
  commitIn(root, "main edit");
  const mainBefore = mainSha(root);
  const { ctx } = makeCtx(root, async (w) => {
    fs.writeFileSync(path.join(w, "seed.txt"), "resolved\n"); // resolves only the first stop
    return piResult();
  });

  const result = await mergeToMain(ctx, wt, "branch work");

  assert.equal(result, "merge_conflict", "one resolution attempt per run — no retry loop");
  assertWorktreeSettled(wt);
  assert.equal(headSha(wt), branchHead, "abort restored the branch");
  assert.equal(fs.readFileSync(path.join(wt, "seed.txt"), "utf8"), "two\n");
  assert.equal(mainSha(root), mainBefore);
  assert.equal(await aheadOfMain(wt, "main"), 2, "both commits survive for the next attempt");
});

test("a fast-forward that git refuses reports merge_blocked without merge", async () => {
  const { root, wt } = await initializedWorktree();
  fs.writeFileSync(path.join(wt, "seed.txt"), "branch\n");
  commitIn(wt, "branch edit");
  // The primary checkout sits on main with a local edit to the same file: the working-tree
  // ff-merge would overwrite it, so git refuses.
  fs.writeFileSync(path.join(root, "seed.txt"), "local\n");
  const mainBefore = mainSha(root);
  const { ctx } = makeCtx(root);

  const result = await mergeToMain(ctx, wt, "branch edit");

  assert.equal(result, "merge_blocked");
  assert.equal(mainSha(root), mainBefore, "main never moved");
  assert.equal(fs.readFileSync(path.join(root, "seed.txt"), "utf8"), "local\n", "the local edit survives");
  assert.equal(await aheadOfMain(wt, "main"), 1, "the branch keeps its commit for a later merge");
  assert.equal(eventsOfType(root, "merged").length, 0);
});

test("mergeToMain waits for merge.lock up to ctx.lockTimeoutMs and names the lock when it gives up", async () => {
  const { root, wt } = await initializedWorktree();
  fs.writeFileSync(path.join(wt, "seed.txt"), "branch\n");
  commitIn(wt, "branch edit");
  const mainBefore = mainSha(root);
  const { ctx } = makeCtx(root);
  const hold = (ms: number) => withLock(mergeLockDir(root), () => sleep(ms));

  const holder = hold(1_000);
  await assert.rejects(
    mergeToMain({ ...ctx, lockTimeoutMs: 200 }, wt, "branch edit"),
    /timed out after 0\.2s waiting for lock/,
  );
  assert.equal(mainSha(root), mainBefore, "main never moved");
  await holder;

  const second = hold(300);
  assert.equal(await mergeToMain({ ...ctx, lockTimeoutMs: 10_000 }, wt, "branch edit"), "changed");
  await second;
});

test("the merge-flow git helpers are exported from merge-git.js (regression)", async () => {
  // These helpers have moved twice — git.ts → merge-to-main.ts (the bugfix that completed the
  // half-finished organize run 78 move) → merge-git.ts (when the merger and batch merger
  // started calling them directly). Pin the placement at runtime so a half-finished move
  // fails loudly instead of silently stranding the merge flow.
  const mergeGit = await import("../src/merge/merge-git.js");
  for (const name of [
    "conflictedFiles",
    "rebaseOntoMain",
    "rebaseOntoMainLeaveConflicts",
    "hasConflictMarkers",
    "continueRebase",
    "ffMainTo",
  ] as const) {
    assert.equal(typeof mergeGit[name], "function", `merge-git.js exports ${name}`);
  }
  // And one of them actually works from its new home: a real rebase onto an advanced main.
  const { root, wt } = await initializedWorktree();
  fs.writeFileSync(path.join(wt, "hello.txt"), "hi\n");
  commitIn(wt, "branch work");
  fs.writeFileSync(path.join(root, "seed.txt"), "main advanced\n");
  commitIn(root, "main edit");
  assert.equal(await mergeGit.rebaseOntoMain(wt, "main"), true);
  assert.equal(await mergeGit.ffMainTo(root, branchName("improve"), "main"), true);
  assert.equal(mainSha(root), headSha(wt));
});

/** A detached worktree (no branch) with one commit ahead of main; returns its head sha.
 * The seam merge queue 2/5 builds on: merge takes a ref from any worktree. */
function detachedAheadOfMain(repo: string): string {
  const wt = path.join(repo, ".detached");
  sh(repo, "git", "worktree", "add", "-d", wt);
  fs.writeFileSync(path.join(wt, "new.txt"), "hi\n");
  sh(wt, "git", "add", "-A");
  sh(wt, "git", "commit", "-m", "detached work");
  return headSha(wt);
}

/** The regression merge queue 2/5 exists for: the merger pins a BARE SHA (a branch ref tracks
 * its own tip through the rebase, but a pinned sha does not move when git rebase rewrites it).
 * When main moves between commit and merge — the common case under concurrency, since review
 * runs outside the merge lock — fast-forwarding to the original pin would fail as merge_blocked;
 * ff'ing to the worktree's post-rebase HEAD merges cleanly. */
test("a detached worktree's pinned sha merges when main moved after the commit (ff to post-rebase tip)", async () => {
  const root = await initializedRepo();
  // A merge-style detached worktree at its production path: checked out at a bare sha, not on
  // a branch ref. Under root so .tumwater/ exists for the merge lock (as in the real flow).
  const wt = await ensureDetachedWorktree(root, mergeWorktreePath(root), "main");
  fs.writeFileSync(path.join(wt, "hello.txt"), "hi\n");
  commitIn(wt, "detached work");
  const pinnedSha = headSha(wt);
  // Advance main after the commit: the rebase must rewrite the detached head on top of it.
  fs.writeFileSync(path.join(root, "other.txt"), "main\n");
  commitIn(root, "main advance");

  const { ctx } = makeCtx(root);
  const result = await mergeToMain(ctx, wt, "detached work");

  assert.equal(result, "changed", "the ff targets the post-rebase tip, not the stale pinned sha");
  const mainHead = mainSha(root);
  assert.notEqual(mainHead, pinnedSha, "the rebase rewrote the commit — main is NOT at the pin");
  assert.equal(headSha(wt), mainHead);
  assert.equal(fs.readFileSync(path.join(root, "hello.txt"), "utf8"), "hi\n");
});

test("ffMainTo merges a bare sha from a detached worktree while root is on main", async () => {
  const repo = makeRepo();
  const sha = detachedAheadOfMain(repo);

  assert.ok(await ffMainTo(repo, sha, "main"));
  assert.equal(mainSha(repo), sha);
  // The working-tree merge updated the primary checkout's files too.
  assert.ok(fs.existsSync(path.join(repo, "new.txt")));
});

test("ffMainTo merges a bare sha via ref push when root is on another branch", async () => {
  const repo = makeRepo();
  sh(repo, "git", "checkout", "-b", "scratch");
  const sha = detachedAheadOfMain(repo);

  assert.ok(await ffMainTo(repo, sha, "main"));
  assert.equal(mainSha(repo), sha);
});

test("a merged diff that posts new Open questions emits one question_posted per entry", async () => {
  const root = await initializedRepo();
  fs.writeFileSync(
    path.join(root, "QUESTIONS.md"),
    "# Questions\n\n## Open\n\n### First question (asked by improve)\n\nBody.\n\n## Answered\n\n_None yet._\n",
  );
  commitIn(root, "seed questions");
  // The branch forks AFTER the seed so its edit modifies an existing file — no add/add conflict.
  const wt = await ensureWorktree(root, "improve", "main");
  fs.writeFileSync(
    path.join(wt, "QUESTIONS.md"),
    "# Questions\n\n## Open\n\n### First question (asked by improve)\n\nBody.\n\n### Second question (asked by improve)\n\nBody.\n\n## Answered\n\n_None yet._\n",
  );
  commitIn(wt, "post a question");
  const { ctx } = makeCtx(root);

  const result = await mergeToMain(ctx, wt, "post a question");

  assert.equal(result, "changed");
  const events = readEvents(root);
  assert.equal(events.filter((e) => e.type === "merged").length, 1);
  const posted = events.filter((e) => e.type === "question_posted");
  assert.deepEqual(
    posted.map((e) => e.question),
    ["Second question (asked by improve)"],
    "exactly one event for the new heading — the pre-existing entry is not re-posted",
  );
  assert.equal(posted[0]?.position, 2);
  assert.equal(posted[0]?.open, 2);
});

/** A PLANS.md with the named entries under ## Planned and ## Done — the shape two parallel
 * merges stand on when each moves a different entry to the top of ## Done. */
function plansDoc(planned: string[], done: string[]): string {
  const entry = (name: string, isDone: boolean) =>
    `### Entry ${name} (planned 2026-10-07${isDone ? ", done 2026-10-07" : ""})\n\n**Goal.** ${name}.`;
  return ["# Plans", "", "## Planned", "", ...planned.map((n) => `${entry(n, false)}\n`), "## Done", "", ...done.map((n) => `${entry(n, true)}\n`)].join("\n");
}

function occurrences(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

test("two changes each moving a different plan to Done merge with no conflict-resolution pi run", async () => {
  // plans/parallel-work-instances.md part 3/7: with A and C apart in the file, the diff3 conflict
  // is the insert-only hunk at the top of ## Done (empty base, both sides non-empty). The
  // deterministic pass settles it; no model run, and the later merge (A) stays first.
  const { root, wt } = await initializedWorktree();
  fs.writeFileSync(path.join(root, "PLANS.md"), plansDoc(["A", "B", "C", "D", "E"], ["Z"]));
  commitIn(root, "seed the backlog");
  sh(wt, "git", "reset", "--hard", "main");
  fs.writeFileSync(path.join(wt, "PLANS.md"), plansDoc(["B", "C", "D", "E"], ["A", "Z"]));
  commitIn(wt, "A moves to Done");
  fs.writeFileSync(path.join(root, "PLANS.md"), plansDoc(["A", "B", "D", "E"], ["C", "Z"]));
  commitIn(root, "C moves to Done");

  let rechecks = 0;
  const { ctx, calls } = makeCtx(root);
  ctx.recheckResolved = async () => {
    rechecks++;
    return { verdict: "approved" as const };
  };

  const result = await mergeToMain(ctx, wt, "A moves to Done");

  assert.equal(result, "changed");
  assert.equal(calls.length, 0, "insert-only backlog conflict needs no model resolver run");
  assert.equal(rechecks, 0, "the resolution adds no bytes outside the reviewed change — no re-review");
  const text = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  const a = "### Entry A (planned 2026-10-07, done 2026-10-07)";
  const c = "### Entry C (planned 2026-10-07, done 2026-10-07)";
  assert.equal(occurrences(text, a), 1, "the change's entry merged once");
  assert.equal(occurrences(text, c), 1, "main's entry is present once");
  assert.ok(text.indexOf(a) < text.indexOf(c), "the later merge (A) sits first under ## Done");
  assert.equal(eventsOfType(root, "merged").length, 1);
});

test("a code conflict beside an insert-only PLANS.md conflict sends only the code file to pi", async () => {
  // The deterministic pass settles PLANS.md and hands the remaining conflict (code.txt) to the
  // resolver; the prompt must name only what pi still has to resolve.
  const { root, wt } = await initializedWorktree();
  fs.writeFileSync(path.join(root, "PLANS.md"), plansDoc(["A", "B", "C", "D", "E"], ["Z"]));
  fs.writeFileSync(path.join(root, "code.txt"), "base\n");
  commitIn(root, "seed the backlog");
  sh(wt, "git", "reset", "--hard", "main");
  fs.writeFileSync(path.join(wt, "PLANS.md"), plansDoc(["B", "C", "D", "E"], ["A", "Z"]));
  fs.writeFileSync(path.join(wt, "code.txt"), "branch\n");
  commitIn(wt, "A moves and code changes");
  fs.writeFileSync(path.join(root, "PLANS.md"), plansDoc(["A", "B", "D", "E"], ["C", "Z"]));
  fs.writeFileSync(path.join(root, "code.txt"), "main\n");
  commitIn(root, "C moves and code changes");

  const { ctx, calls } = makeCtx(root, async (w) => {
    fs.writeFileSync(path.join(w, "code.txt"), "resolved\n");
    return piResult();
  });

  const result = await mergeToMain(ctx, wt, "A moves and code changes");

  assert.equal(result, "changed");
  assert.equal(calls.length, 1, "the code conflict still needs one resolver run");
  assert.match(calls[0]!.prompt, /code\.txt/, "the prompt names the unresolved code file");
  assert.doesNotMatch(calls[0]!.prompt, /- PLANS\.md/, "the settled backlog file is not listed as conflicted");
  assert.equal(fs.readFileSync(path.join(root, "code.txt"), "utf8"), "resolved\n");
});

test("a merge whose events feed is unwritable still merges and reports changed", async () => {
  const { root, wt } = await initializedWorktree();
  fs.writeFileSync(path.join(wt, "hello.txt"), "hi\n");
  commitIn(wt, "branch work");
  // The post-fast-forward `merged` event is the only append on this path (the fixture declares
  // no build check, so no check event runs). Replace the feed with a directory so every append
  // throws EISDIR: a completed merge must still resolve "changed" rather than reject after
  // main already moved.
  fs.mkdirSync(eventsLogPath(root), { recursive: true });
  const { ctx } = makeCtx(root);

  const result = await mergeToMain(ctx, wt, "branch work");

  assert.equal(result, "changed");
  assert.equal(mainSha(root), headSha(wt), "the fast-forward happened despite the broken feed");
});

test("a code diff that duplicates ## Done still merges when the events feed is unwritable", async () => {
  // Since part 3m/3 a duplicated section heading is repairable by a later commit, so the merge
  // no longer blocks on it: it lands for the main watch to report. A broken events feed must
  // not turn that successful merge into a thrown error.
  const { root, wt } = await initializedWorktree();
  seedFeatureAPlannedToDone(root, wt);
  const mainBefore = mainSha(root);
  const { ctx } = makeCtx(root, async (w) => {
    fs.writeFileSync(
      path.join(w, "PLANS.md"),
      "## Done\n\n### Feature A (planned 2026-09-25, done 2026-09-26)\n\n**Goal.** Landed.\n\n" +
        "## Done\n\n### Feature B (planned 2026-09-26)\n\n**Goal.** New work.\n",
    );
    return piResult();
  });
  fs.mkdirSync(eventsLogPath(root), { recursive: true });

  const result = await mergeToMain(ctx, wt, "branch work");

  assert.equal(result, "changed", "the repairable duplicate-heading change merges despite the broken feed");
  assert.notEqual(mainSha(root), mainBefore, "the change reached main");
});

test("a repairable false-fix md-only change still merges when the events feed is unwritable", async () => {
  // Since part 3m/3 a false fix claim is repairable, so the merge no longer blocks on it: it
  // lands for the main watch. A broken events feed must not turn the merge into a thrown error.
  const { root, wt } = await initializedWorktree();
  fs.appendFileSync(
    wt + "/BUGS.md",
    "\n### A bug nobody fixed (found by test 2026-10-09)\n\n- Fix: `noSuchHelperFn` handles it.\n",
  );
  commitIn(wt, "md-only fix record");
  fs.writeFileSync(path.join(root, "unrelated.txt"), "main moved\n");
  commitIn(root, "main moves on");
  const { ctx } = makeCtx(root);
  const mainBefore = mainSha(root);
  fs.mkdirSync(eventsLogPath(root), { recursive: true });

  const result = await mergeToMain(ctx, wt, "md-only fix record");

  assert.equal(result, "changed", "the repairable false-fix change merges despite the broken feed");
  assert.notEqual(mainSha(root), mainBefore, "the change reached main");
});

// The in-lock archive repair (BUGS.md 2026-12-15): a stale-based change replays an archive
// heading main already holds; the merge lock drops the replayed copy before the fast-forward.

/** The archive fixtures' shared shape: the file's heading and `## Done`, then the entries. */
function archiveText(entries: readonly string[]): string {
  return `# PLANS-DONE\n\n## Done\n\n${entries.join("")}`;
}

/** One finished archive entry: a done-dated heading and a Goal body. */
function archiveEntry(title: string, body: string): string {
  return `### ${title} — done 2026-12-15 by the feature role\n\n**Goal.** ${body}\n\n`;
}

const WIDGET_TITLE =
  "Widget counter: count the widget clicks (planned 2026-12-15 by the plan role)";
const OLD_TITLE = "Old entry: the old thing (planned 2026-12-14 by the plan role)";

test("a stale-based change that re-adds an archive heading main holds merges with the replayed copy dropped", async () => {
  // The bug's shape: the branch's base holds the archive with one entry, main archives the same
  // heading meanwhile at a different spot, and the branch's commit pastes the heading back at the
  // top — its own diff adds the heading once over its base, so every diff rule judging it against
  // that base passes, and the rebase applies the pasted block as its own hunk with no conflict.
  const root = await initializedRepo();
  fs.writeFileSync(path.join(root, "PLANS-DONE.md"), archiveText([archiveEntry(OLD_TITLE, "The old thing.")]));
  commitIn(root, "seed the archive");
  const wt = await ensureWorktree(root, "improve", "main");
  advanceMain(root, "PLANS-DONE.md", archiveText([archiveEntry(OLD_TITLE, "The old thing."), archiveEntry(WIDGET_TITLE, "The main copy of the widget count.")]));
  fs.writeFileSync(
    path.join(wt, "PLANS-DONE.md"),
    archiveText([archiveEntry(WIDGET_TITLE, "The replayed copy of the widget count."), archiveEntry(OLD_TITLE, "The old thing.")]),
  );
  fs.writeFileSync(path.join(wt, "hello.txt"), "hi\n");
  commitIn(wt, "stale-based work");
  const { ctx } = makeCtx(root);

  const result = await mergeToMain(ctx, wt, "stale-based work");

  assert.equal(result, "changed", "the change merges — the repair rewrites the tree, it never blocks");
  const doc = fs.readFileSync(path.join(root, "PLANS-DONE.md"), "utf8");
  assert.equal(
    doc.split(`### ${WIDGET_TITLE}`).length - 1,
    1,
    "main's archive holds the heading once — the replayed copy was dropped, not merged through",
  );
  assert.ok(doc.includes("The main copy of the widget count."), "main's own copy of the entry survives");
  assert.ok(!doc.includes("The replayed copy of the widget count."), "the pasted copy is gone");
  assert.equal(fs.readFileSync(path.join(root, "hello.txt"), "utf8"), "hi\n", "the change's own work still lands");
  assert.equal(mainSha(root), headSha(wt), "main fast-forwarded to the amended head");
  assert.equal(eventsOfType(root, "merged").length, 1, "the merge is still one merged event");
});

test("a change that adds a new archive heading main never held merges with every entry intact", async () => {
  // The had-before rule's other face: a heading main never held is new work, never a re-add, so
  // the repair drops nothing and the new entry lands beside main's.
  const root = await initializedRepo();
  fs.writeFileSync(path.join(root, "PLANS-DONE.md"), archiveText([archiveEntry(OLD_TITLE, "The old thing.")]));
  commitIn(root, "seed the archive");
  const wt = await ensureWorktree(root, "improve", "main");
  advanceMain(root, "PLANS-DONE.md", archiveText([archiveEntry(OLD_TITLE, "The old thing."), archiveEntry(WIDGET_TITLE, "The main copy of the widget count.")]));
  fs.writeFileSync(
    path.join(wt, "PLANS-DONE.md"),
    archiveText([archiveEntry("New entry: the new thing (planned 2026-12-15 by the plan role)", "The new thing."), archiveEntry(OLD_TITLE, "The old thing.")]),
  );
  commitIn(wt, "new archive work");
  const { ctx } = makeCtx(root);

  const result = await mergeToMain(ctx, wt, "new archive work");

  assert.equal(result, "changed");
  const doc = fs.readFileSync(path.join(root, "PLANS-DONE.md"), "utf8");
  assert.ok(doc.includes("The new thing."), "the change's new archive entry lands");
  assert.ok(doc.includes("The main copy of the widget count."), "main's entry stays");
  assert.ok(doc.includes("The old thing."), "the shared entry stays");
  assert.equal(doc.split(`### ${OLD_TITLE}`).length - 1, 1, "the shared heading is not duplicated");
});

test("an insert-only conflict that stacks a pasted archive heading onto main's side merges with the duplicate dropped", async () => {
  // The incident's other birth shape: the branch and main both insert at the top of the
  // archive's ## Done, so the rebase stops on an insert-only conflict and the deterministic
  // pass stacks the change's side over main's — the pasted heading lands beside the copy main
  // already holds. The in-lock repair runs on the resolved tree and drops it there too.
  const root = await initializedRepo();
  fs.writeFileSync(path.join(root, "PLANS-DONE.md"), archiveText([archiveEntry(OLD_TITLE, "The old thing.")]));
  commitIn(root, "seed the archive");
  const wt = await ensureWorktree(root, "improve", "main");
  advanceMain(root, "PLANS-DONE.md", archiveText([archiveEntry("Newest: the newest thing (planned 2026-12-15 by the plan role)", "The newest thing."), archiveEntry(WIDGET_TITLE, "The main copy of the widget count."), archiveEntry(OLD_TITLE, "The old thing.")]));
  fs.writeFileSync(
    path.join(wt, "PLANS-DONE.md"),
    archiveText([archiveEntry(WIDGET_TITLE, "The replayed copy of the widget count."), archiveEntry(OLD_TITLE, "The old thing.")]),
  );
  commitIn(wt, "stale-based paste");
  const { ctx, calls } = makeCtx(root);

  const result = await mergeToMain(ctx, wt, "stale-based paste");

  assert.equal(result, "changed");
  assert.equal(calls.length, 0, "the insert-only conflict settles without a model run");
  const doc = fs.readFileSync(path.join(root, "PLANS-DONE.md"), "utf8");
  assert.equal(doc.split(`### ${WIDGET_TITLE}`).length - 1, 1, "the stacked duplicate was dropped");
  assert.ok(!doc.includes("The replayed copy of the widget count."), "the pasted copy is gone");
  assert.ok(doc.includes("The main copy of the widget count."), "main's own copy survives");
  assert.ok(doc.includes("The newest thing."), "main's newer entry survives");
});

test("a change whose whole content was the pasted archive copy merges as an empty amended commit", async () => {
  // The --allow-empty arm's reason: once the repair drops the pasted copy the rebased tree is
  // byte-identical to main's, so the amend empties the commit — git refuses that without
  // --allow-empty, and the pure-duplicate change would strand on an unmerged commit instead of
  // converging on main with an empty diff.
  const root = await initializedRepo();
  fs.writeFileSync(path.join(root, "PLANS-DONE.md"), archiveText([archiveEntry(OLD_TITLE, "The old thing.")]));
  commitIn(root, "seed the archive");
  const wt = await ensureWorktree(root, "improve", "main");
  const mainBefore = advanceMain(root, "PLANS-DONE.md", archiveText([archiveEntry(OLD_TITLE, "The old thing."), archiveEntry(WIDGET_TITLE, "The main copy of the widget count.")]));
  // The branch's only content is the pasted copy — no other file, no other line.
  fs.writeFileSync(
    path.join(wt, "PLANS-DONE.md"),
    archiveText([archiveEntry(WIDGET_TITLE, "The replayed copy of the widget count."), archiveEntry(OLD_TITLE, "The old thing.")]),
  );
  commitIn(wt, "pure-duplicate paste");
  const { ctx } = makeCtx(root);

  const result = await mergeToMain(ctx, wt, "pure-duplicate paste");

  assert.equal(result, "changed", "the pure-duplicate change converges on main, it never blocks");
  const doc = fs.readFileSync(path.join(root, "PLANS-DONE.md"), "utf8");
  assert.equal(
    doc.split(`### ${WIDGET_TITLE}`).length - 1,
    1,
    "main's archive holds the heading once — the replayed copy was dropped",
  );
  assert.ok(!doc.includes("The replayed copy of the widget count."), "the pasted copy is gone");
  assert.ok(doc.includes("The main copy of the widget count."), "main's own copy survives");
  assert.equal(mainSha(root), headSha(wt), "main fast-forwarded to the empty amended head");
  // The amended commit's parent is main's pre-merge tip (the in-lock rebase rebased onto it and
  // the amend keeps the parent), so an empty diff between the two is the empty amended commit
  // itself — the content assertions above stay green on a residue-diffing amend, but that amend
  // would not be the empty commit this test's --allow-empty arm exists for.
  assert.equal(
    sh(root, "git", "diff", mainBefore, headSha(wt)),
    "",
    "the amended commit is empty — the rebased tree is byte-identical to main's tip",
  );
  assert.equal(eventsOfType(root, "merged").length, 1, "the merge is still one merged event");
});

// The in-lock live-backlog repair (BUGS.md, found by the selfcheck role 2026-12-17): a
// stale-based change replays onto a main whose section was meanwhile emptied to the
// `_None yet._` placeholder — the entry-by-entry conflict pass stacks the change's new entries
// under main's placeholder header block, and the merge lock drops the placeholder before the
// fast-forward, so the always-run stray-placeholder scan never reddens main on the landing.

/** The PLANS.md fixtures' shared shape: the file's heading, `## Planned`'s entries, then
 * `## Objections`. */
function plansText(planned: readonly string[]): string {
  return `# Plans\n\n## Planned\n\n${planned.join("")}## Objections\n\n- nothing\n`;
}

/** One planned entry: a planned-dated heading and a Goal body. */
function planEntry(title: string, body: string): string {
  return `### ${title}\n\n**Goal.** ${body}\n\n`;
}

const PLANNED_NEW_TITLE = "Widget window: watch the widget window (planned 2026-12-17 by the plan role)";
const PLANNED_OLD_TITLE = "Old entry: the old thing (planned 2026-12-16 by the plan role)";

test("a change stacked onto a placeholder-emptied section merges with the placeholder dropped", async () => {
  // The bug's shape: the branch's base holds the section with one entry and adds a second;
  // main empties the section to the placeholder meanwhile. The rebase stops on the section, the
  // entry-by-entry pass settles it with no model run — main's placeholder header block with the
  // change's new entries — and the placeholder-beside-entry bytes the landing would carry are
  // repaired in the lock before the fast-forward.
  const root = await initializedRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), plansText([planEntry(PLANNED_OLD_TITLE, "The old thing.")]));
  commitIn(root, "seed the backlog");
  const wt = await ensureWorktree(root, "improve", "main");
  fs.writeFileSync(
    path.join(wt, "PLANS.md"),
    plansText([planEntry(PLANNED_NEW_TITLE, "The new thing."), planEntry(PLANNED_OLD_TITLE, "The old thing.")]),
  );
  fs.writeFileSync(path.join(wt, "hello.txt"), "hi\n");
  commitIn(wt, "new plan entry");
  advanceMain(root, "PLANS.md", "# Plans\n\n## Planned\n\n_None yet._\n\n## Objections\n\n- nothing\n");
  const { ctx, calls } = makeCtx(root);

  const result = await mergeToMain(ctx, wt, "new plan entry");

  assert.equal(result, "changed", "the change merges — the repair rewrites the tree, it never blocks");
  assert.equal(calls.length, 0, "the entry-by-entry pass settles the conflict without a model run");
  const doc = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.ok(doc.includes("The new thing."), "the change's entry lands");
  assert.ok(!doc.includes("_None yet._"), "the placeholder stacked beside the entry was dropped");
  assert.ok(!doc.includes("The old thing."), "main emptied the section — the old entry stays gone");
  assert.equal(fs.readFileSync(path.join(root, "hello.txt"), "utf8"), "hi\n", "the change's own work still lands");
  assert.equal(mainSha(root), headSha(wt), "main fast-forwarded to the amended head");
  assert.equal(eventsOfType(root, "merged").length, 1, "the merge is still one merged event");
});

test("a stray placeholder main already holds that the landing diff does not reach merges with the damage left", async () => {
  // The added-range rule's other face: main already holds the stray shape (damage from a
  // pre-repair landing) and the change edits PLANS.md's other section only — the landing diff
  // adds nothing inside the stray section, so the repair leaves main's own bytes to the main
  // watch's red-main heal hand-off instead of silently rewriting them.
  const root = await initializedRepo();
  fs.writeFileSync(
    path.join(root, "PLANS.md"),
    "# Plans\n\n## Planned\n\n_None yet._\n\n### Old entry (planned 2026-12-16 by the plan role)\n\n**Goal.** The old thing.\n\n## Objections\n\n- nothing\n",
  );
  commitIn(root, "seed the stray backlog");
  const wt = await ensureWorktree(root, "improve", "main");
  fs.writeFileSync(
    path.join(wt, "PLANS.md"),
    "# Plans\n\n## Planned\n\n_None yet._\n\n### Old entry (planned 2026-12-16 by the plan role)\n\n**Goal.** The old thing.\n\n## Objections\n\n- a new objection\n",
  );
  commitIn(wt, "touch the other section");
  const { ctx } = makeCtx(root);

  const result = await mergeToMain(ctx, wt, "touch the other section");

  assert.equal(result, "changed");
  const doc = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.ok(doc.includes("_None yet._"), "main's own stray placeholder is not this change's to repair");
  assert.ok(doc.includes("- a new objection"), "the change's own edit lands");
});

// The in-lock planned-twin repair (PLANS.md's ## Planned, planned 2026-12-19 by the plan role):
// a stale-based change replays a planned heading main's tip already holds — the plan run's
// rebuild copied PLANS.md from a newer tip than its git base — and the merge lock drops the
// replayed copy before the fast-forward, so the live-planned-duplicates scan never reddens
// main on the landing and the claim queue never offers the same entry twice.

test("a stale-based change that re-adds a planned entry heading main holds merges with the replayed copy dropped", async () => {
  // The bug's shape: the branch's base holds the queue with one entry, main plans the same
  // heading meanwhile at a different spot, and the branch's commit pastes the heading back at
  // the top of `## Planned` — its own diff adds the heading once over its base, so every diff
  // rule judging it against that base passes, and the rebase applies the pasted block as its
  // own hunk with no conflict. The in-lock repair drops the replayed copy before the
  // fast-forward, grouped by the entry key the scan groups by.
  const root = await initializedRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), plansText([planEntry(PLANNED_OLD_TITLE, "The old thing.")]));
  commitIn(root, "seed the backlog");
  const wt = await ensureWorktree(root, "improve", "main");
  advanceMain(root, "PLANS.md", plansText([planEntry(PLANNED_OLD_TITLE, "The old thing."), planEntry(PLANNED_NEW_TITLE, "The main copy of the widget window.")]));
  fs.writeFileSync(
    path.join(wt, "PLANS.md"),
    plansText([planEntry(PLANNED_NEW_TITLE, "The replayed copy of the widget window."), planEntry(PLANNED_OLD_TITLE, "The old thing.")]),
  );
  fs.writeFileSync(path.join(wt, "hello.txt"), "hi\n");
  commitIn(wt, "stale-based work");
  const { ctx } = makeCtx(root);

  const result = await mergeToMain(ctx, wt, "stale-based work");

  assert.equal(result, "changed", "the change merges — the repair rewrites the tree, it never blocks");
  const doc = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.equal(
    doc.split(`### ${PLANNED_NEW_TITLE}`).length - 1,
    1,
    "main's queue holds the heading once — the replayed copy was dropped, not merged through",
  );
  assert.ok(doc.includes("The main copy of the widget window."), "main's own copy of the entry survives");
  assert.ok(!doc.includes("The replayed copy of the widget window."), "the pasted copy is gone");
  assert.ok(doc.includes("The old thing."), "the shared entry stays");
  assert.equal(fs.readFileSync(path.join(root, "hello.txt"), "utf8"), "hi\n", "the change's own work still lands");
  assert.equal(mainSha(root), headSha(wt), "main fast-forwarded to the amended head");
  assert.equal(eventsOfType(root, "merged").length, 1, "the merge is still one merged event");
});

test("a change that adds a new planned entry main never held merges with every entry intact", async () => {
  // The had-before rule's other face: a heading main never held is new work, never a re-add, so
  // the repair's surplus stays empty, nothing is dropped, and the new entry lands beside
  // main's.
  const root = await initializedRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), plansText([planEntry(PLANNED_OLD_TITLE, "The old thing.")]));
  commitIn(root, "seed the backlog");
  const wt = await ensureWorktree(root, "improve", "main");
  advanceMain(root, "PLANS.md", plansText([planEntry(PLANNED_OLD_TITLE, "The old thing."), planEntry(PLANNED_NEW_TITLE, "The main copy of the widget window.")]));
  fs.writeFileSync(
    path.join(wt, "PLANS.md"),
    plansText([planEntry("New entry: the new thing (planned 2026-12-17 by the plan role)", "The new thing."), planEntry(PLANNED_OLD_TITLE, "The old thing.")]),
  );
  commitIn(wt, "new plan entry");
  const { ctx } = makeCtx(root);

  const result = await mergeToMain(ctx, wt, "new plan entry");

  assert.equal(result, "changed");
  const doc = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.ok(doc.includes("The new thing."), "the change's new entry lands");
  assert.ok(doc.includes("The main copy of the widget window."), "main's entry stays");
  assert.ok(doc.includes("The old thing."), "the shared entry stays");
  assert.equal(doc.split(`### ${PLANNED_NEW_TITLE}`).length - 1, 1, "main's copy is not duplicated");
  assert.equal(mainSha(root), headSha(wt), "main fast-forwarded to the head");
});

// The in-lock finished-replay repair (PLANS.md "Add a fourth in-lock merge repair"): a
// stale-based change replays a live heading main's tip archive already holds as finished — main
// moved the entry between the branch base and the merge, so the had-before rule counts the key
// against the emptied live section and the replay reads as new work — and the merge lock drops
// the replayed block before the fast-forward, so the scan has nothing to find and the claim
// queue never offers finished work. The bugs pair fires the same way under FIXED_DATE_RE.

/** One finished archive record: a done-dated heading and a Goal body. */
function doneRecord(title: string, body: string): string {
  return `### ${title} — done 2026-12-16 by the feature role\n\n**Goal.** ${body}\n\n`;
}

const FINISHED_REPLAY_TITLE =
  "Widget window: watch the widget window (planned 2026-12-14 by the plan role)";

test("a stale-based change that replays a heading the archive holds as finished merges with the replay dropped", async () => {
  // The race's shape: the branch's base holds an empty `## Planned`, main archives the entry
  // meanwhile — the heading's finished record sits in PLANS-DONE.md while `## Planned` holds
  // nothing — and the branch's commit pastes the heading back at the top of `## Planned` (the
  // plan run's rebuild from a stale tip): its own diff adds the block over its base, every diff
  // rule judging it against that base passes, and the rebase applies the block as its own hunk
  // with no conflict. The had-before rule counts the key against main's `## Planned`, which the
  // archive move emptied, so the replay reads as new work — the in-lock repair drops it before
  // the fast-forward, keyed by the archive arm's finished identity.
  const root = await initializedRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), plansText([]));
  commitIn(root, "seed the backlog");
  const wt = await ensureWorktree(root, "improve", "main");
  advanceMain(
    root,
    "PLANS-DONE.md",
    `# PLANS-DONE\n\n## Done\n\n${doneRecord(FINISHED_REPLAY_TITLE, "The main copy of the widget window.")}`,
  );
  fs.writeFileSync(
    path.join(wt, "PLANS.md"),
    plansText([planEntry(FINISHED_REPLAY_TITLE, "The replayed copy of the widget window.")]),
  );
  fs.writeFileSync(path.join(wt, "hello.txt"), "hi\n");
  commitIn(wt, "stale-based work");
  const { ctx } = makeCtx(root);

  const result = await mergeToMain(ctx, wt, "stale-based work");

  assert.equal(result, "changed", "the change merges — the repair rewrites the tree, it never blocks");
  const doc = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.equal(
    doc.split(`### ${FINISHED_REPLAY_TITLE}`).length - 1,
    0,
    "main's queue holds no such heading — the replay was dropped, not merged through",
  );
  assert.ok(!doc.includes("The replayed copy of the widget window."), "the pasted copy is gone");
  const archive = fs.readFileSync(path.join(root, "PLANS-DONE.md"), "utf8");
  assert.ok(
    archive.includes("The main copy of the widget window."),
    "main's done record is intact",
  );
  assert.equal(fs.readFileSync(path.join(root, "hello.txt"), "utf8"), "hi\n", "the change's own work still lands");
  assert.equal(mainSha(root), headSha(wt), "main fast-forwarded to the amended head");
  assert.equal(eventsOfType(root, "merged").length, 1, "the merge is still one merged event");
});

test("a change that adds a new heading the archive never held merges with every entry intact", async () => {
  // The new-work face: a heading main's archive never held is not a replay of finished work, so
  // the repair drops nothing and the new entry lands beside main's queue state.
  const root = await initializedRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), plansText([]));
  commitIn(root, "seed the backlog");
  const wt = await ensureWorktree(root, "improve", "main");
  advanceMain(
    root,
    "PLANS-DONE.md",
    `# PLANS-DONE\n\n## Done\n\n${doneRecord("Old entry: the old thing (planned 2026-12-10 by the plan role)", "The old thing.")}`,
  );
  fs.writeFileSync(
    path.join(wt, "PLANS.md"),
    plansText([planEntry("New entry: the new thing (planned 2026-12-19 by the plan role)", "The new thing.")]),
  );
  commitIn(wt, "new plan entry");
  const { ctx } = makeCtx(root);

  const result = await mergeToMain(ctx, wt, "new plan entry");

  assert.equal(result, "changed");
  const doc = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.ok(doc.includes("The new thing."), "the change's new entry lands");
  assert.equal(doc.split(`### New entry: the new thing`).length - 1, 1, "the new heading is not duplicated");
  assert.equal(mainSha(root), headSha(wt), "main fast-forwarded to the head");
});

test("a bug re-filed under ## Open that main's archive holds as fixed drops at merge", async () => {
  // The bugs pair's face of the race: main filed and fixed the bug meanwhile — its fixed record
  // sits in BUGS-FIXED.md — and the branch's commit re-files the heading under `## Open` from a
  // stale tip. The finishedKey strips the found parenthetical and the fixed stamp on both sides,
  // so the re-filed block matches the archive's record and the repair drops it before the
  // fast-forward.
  const root = await initializedRepo();
  fs.writeFileSync(
    path.join(root, "BUGS.md"),
    "# Bugs\n\n## Open\n\n### Old bug: the old thing (found by the qa role 2026-12-14)\n\n**Fix.** The old thing.\n\n## Fixed\n\n_None yet._\n",
  );
  commitIn(root, "seed the bugs queue");
  const wt = await ensureWorktree(root, "improve", "main");
  advanceMain(
    root,
    "BUGS-FIXED.md",
    "# BUGS-FIXED\n\n## Fixed\n\n### Flange gasket: seat the flange gasket (found by the qa role 2026-12-14) — fixed 2026-12-16 by the bugfix role\n\n**Fix.** The main copy.\n",
  );
  fs.writeFileSync(
    path.join(wt, "BUGS.md"),
    "# Bugs\n\n## Open\n\n### Old bug: the old thing (found by the qa role 2026-12-14)\n\n**Fix.** The old thing.\n\n### Flange gasket: seat the flange gasket (found by the qa role 2026-12-19)\n\n**Fix.** The re-filed copy.\n\n## Fixed\n\n_None yet._\n",
  );
  fs.writeFileSync(path.join(wt, "hello.txt"), "hi\n");
  commitIn(wt, "stale-based re-file");
  const { ctx } = makeCtx(root);

  const result = await mergeToMain(ctx, wt, "stale-based re-file");

  assert.equal(result, "changed", "the change merges — the repair rewrites the tree, it never blocks");
  const doc = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  assert.ok(
    !doc.includes("### Flange gasket: seat the flange gasket"),
    "the re-filed heading was dropped, not merged through",
  );
  assert.ok(!doc.includes("The re-filed copy."), "the pasted copy is gone");
  assert.ok(doc.includes("### Old bug: the old thing"), "the shared open bug stays");
  const archive = fs.readFileSync(path.join(root, "BUGS-FIXED.md"), "utf8");
  assert.ok(archive.includes("The main copy."), "main's fixed record is intact");
  assert.equal(fs.readFileSync(path.join(root, "hello.txt"), "utf8"), "hi\n", "the change's own work still lands");
  assert.equal(mainSha(root), headSha(wt), "main fast-forwarded to the amended head");
});
