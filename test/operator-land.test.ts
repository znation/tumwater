import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { steerToMain, previewSteer } from "../src/operator/operator-land.js";
import { mergeLockDir } from "../src/paths.js";
import { withLock } from "../src/concurrency/lock.js";
import { sleep } from "./helpers/wait.js";
import { makeRepo, seedCommit, sh, tmpdir, mainSha } from "./fixtures/repo-fixtures.js";

// Coverage for `tumwater land` (PLANS.md, Operator steering, part 1/5): put the operator's own
// commit(s) on main under the team's merge lock. The primary checkout stays on main; the
// operator's branch is a separate worktree, so baseBranch resolves to main without a config file.
// The deterministic insert-only backlog resolver is pinned in merge-backlog-conflicts.test.ts;
// here the cherry-pick loop is exercised through the fast-forward, the clean replay, the
// code-conflict refusal (the loop calls the resolver and refuses on a non-backlog file), and
// the dry-run previews.

/** A repo on main plus a second worktree on branch `feat`, checked out at main's head. The
 * `.tumwater/` state dir is created untracked (a real root always has it) so the merge lock
 * acquire, whose atomic rename lands in that parent, has a parent to rename into. */
function repoWithFeat(root: string): { feat: string } {
  const state = path.join(root, ".tumwater");
  fs.mkdirSync(state, { recursive: true });
  fs.mkdirSync(path.join(root, ".git", "info"), { recursive: true }); // a fresh template repo may not carry info/
  fs.appendFileSync(path.join(root, ".git", "info", "exclude"), ".tumwater/\n"); // a real root gitignores it
  const feat = path.join(root, "..", `feat-${path.basename(root)}`);
  sh(root, "git", "worktree", "add", "-b", "feat", feat, "main");
  return { feat };
}

test("land fast-forwards main when main is behind the ref", async () => {
  const root = makeRepo(tmpdir());
  const { feat } = repoWithFeat(root);
  seedCommit(feat, "feat.txt", "feat\n", "feat edit");
  const before = mainSha(root);
  const result = await steerToMain(root, "feat");
  assert.equal(result.ok, true, JSON.stringify(result));
  if (result.ok) {
    assert.equal(result.replayed, false);
    assert.equal(result.headSha, sh(feat, "git", "rev-parse", "feat"));
    assert.notEqual(result.headSha, before);
  }
  assert.equal(mainSha(root), sh(feat, "git", "rev-parse", "feat"));
  assert.equal(sh(root, "git", "show", "main:feat.txt"), "feat");
});

test("land moves a local branch that is checked out nowhere to the landed tip", async () => {
  const root = makeRepo(tmpdir());
  const { feat } = repoWithFeat(root);
  seedCommit(feat, "feat.txt", "feat\n", "feat edit");
  const featTip = sh(root, "git", "rev-parse", "feat");
  seedCommit(root, "main.txt", "main\n", "main edit"); // diverge: the land replays, so the landed tip is a new commit
  sh(root, "git", "worktree", "remove", feat); // leave `feat` a local branch with no checkout anywhere
  const result = await steerToMain(root, "feat");
  assert.equal(result.ok, true, JSON.stringify(result));
  if (result.ok)
    // The head pins the landed tip's shortSha (first 8 chars, INV-AA2) as git observes it.
    assert.equal(
      result.refNote,
      `main is now ${mainSha(root).slice(0, 8)}; the feat branch was moved to it`,
    );
  assert.notEqual(mainSha(root), featTip);
  assert.equal(sh(root, "git", "rev-parse", "refs/heads/feat"), mainSha(root));
});

test("land names the failed ref move and the retry when no checkout holds the branch", async () => {
  const root = makeRepo(tmpdir());
  const { feat } = repoWithFeat(root);
  seedCommit(feat, "feat.txt", "feat\n", "feat edit");
  const featTip = sh(root, "git", "rev-parse", "feat");
  seedCommit(root, "main.txt", "main\n", "main edit"); // diverge: the land replays onto a moved main
  sh(root, "git", "worktree", "remove", feat); // `feat` is a local branch checked out nowhere
  // A stale lock file makes `git branch -f` fail (git refuses to lock the ref): the arm where
  // the move failed for a reason other than a checkout — the old fallback called the branch
  // checked out and advised `git reset --hard`, which would not move it.
  fs.writeFileSync(path.join(root, ".git", "refs", "heads", "feat.lock"), "");
  const result = await steerToMain(root, "feat");
  assert.equal(result.ok, true, JSON.stringify(result));
  if (result.ok)
    assert.match(
      result.refNote,
      /^main is now [0-9a-f]+ — the feat branch could not be moved; retry with `git branch -f feat [0-9a-f]+`$/,
    );
  assert.equal(sh(root, "git", "rev-parse", "refs/heads/feat"), featTip, "the branch did not move");
});

test("land names a ref that is no local branch and moves no branch", async () => {
  const root = makeRepo(tmpdir());
  const { feat } = repoWithFeat(root);
  seedCommit(feat, "feat.txt", "feat\n", "feat edit");
  const featTip = sh(root, "git", "rev-parse", "feat");
  // A tag resolves as a ref (steerRange reads it through `rev-parse --verify <ref>^{commit}`) but
  // names no local branch: the arm that reports the ref as no branch and moves nothing, instead of
  // claiming a checkout holds it or retrying a move of a ref that does not exist.
  sh(root, "git", "tag", "v-feat", featTip);
  sh(root, "git", "worktree", "remove", feat);
  const result = await steerToMain(root, "v-feat");
  assert.equal(result.ok, true, JSON.stringify(result));
  if (result.ok) {
    assert.equal(result.replayed, false);
    assert.match(
      result.refNote,
      /^main is now [0-9a-f]+ — `v-feat` is not a local branch, so nothing else was moved$/,
    );
  }
  assert.equal(mainSha(root), featTip, "main fast-forwarded to the tag's commit");
  assert.equal(sh(root, "git", "branch", "--list", "v-feat"), "", "no branch was created for the tag");
  assert.equal(sh(root, "git", "rev-parse", "refs/heads/feat"), featTip, "feat stayed put");
});

test("land replays the ref's commits onto a moved main when the two have diverged", async () => {
  const root = makeRepo(tmpdir());
  const { feat } = repoWithFeat(root);
  seedCommit(feat, "feat.txt", "feat\n", "feat edit"); // diverges: A -> feat
  seedCommit(root, "main.txt", "main\n", "main edit"); // A -> main (different file: clean replay)
  const before = mainSha(root);
  const result = await steerToMain(root, "feat");
  assert.equal(result.ok, true, JSON.stringify(result));
  if (result.ok) {
    assert.equal(result.replayed, true);
    assert.equal(result.headSha, mainSha(root));
    assert.notEqual(result.headSha, before);
  }
  // Both the operator's commit and main's move are on main now.
  assert.equal(sh(root, "git", "show", "main:feat.txt"), "feat");
  assert.equal(sh(root, "git", "show", "main:main.txt"), "main");
});

// The acceptance criterion "a branch whose base is behind main, adding a `### ` entry at the top
// of a section while main added a different entry at the same spot, lands with both entries
// present" — the replay's one deterministic conflict path, and the reason the cherry-pick runs
// with merge.conflictStyle=diff3: PLANS-DONE.md is a finished archive, so the entry-by-entry
// merge declines it and only the diff3-hunk insert-only pass can settle it. Expected content is
// spelled from the seeded fixtures, never read back from the code under test.
test("land replays both sides' backlog inserts when main moved under the same section top", async () => {
  const root = makeRepo(tmpdir());
  seedCommit(root, "PLANS.md", "# PLANS\n\n## Planned\n\n### base plan\n\nbase body\n", "seed plans");
  seedCommit(root, "PLANS-DONE.md", "# PLANS DONE\n\n## Done\n\n### base done\n\nbase done body\n", "seed done");
  const { feat } = repoWithFeat(root);
  seedCommit(
    feat,
    "PLANS.md",
    "# PLANS\n\n## Planned\n\n### feat plan\n\nfeat body\n\n### base plan\n\nbase body\n",
    "feat plans",
  );
  seedCommit(
    feat,
    "PLANS-DONE.md",
    "# PLANS DONE\n\n## Done\n\n### feat done\n\nfeat done body\n\n### base done\n\nbase done body\n",
    "feat done",
  );
  seedCommit(
    root,
    "PLANS.md",
    "# PLANS\n\n## Planned\n\n### main plan\n\nmain body\n\n### base plan\n\nbase body\n",
    "main plans",
  );
  seedCommit(
    root,
    "PLANS-DONE.md",
    "# PLANS DONE\n\n## Done\n\n### main done\n\nmain done body\n\n### base done\n\nbase done body\n",
    "main done",
  );
  const before = mainSha(root);
  const result = await steerToMain(root, "feat");
  assert.equal(result.ok, true, JSON.stringify(result));
  if (result.ok) assert.equal(result.replayed, true);
  // Both inserts are on main, and main's own entries and ordering survive around them.
  assert.notEqual(mainSha(root), before);
  const plans = sh(root, "git", "show", "main:PLANS.md");
  for (const heading of ["### feat plan", "### main plan", "### base plan"]) {
    assert.ok(plans.includes(heading), `PLANS.md lost ${heading}:\n${plans}`);
  }
  assert.equal(plans.split("\n").filter((l) => l.startsWith("### ")).length, 3, `PLANS.md duplicated an entry:\n${plans}`);
  assert.ok(plans.indexOf("### base plan") > plans.indexOf("### main plan"), `main's order changed:\n${plans}`);
  const done = sh(root, "git", "show", "main:PLANS-DONE.md");
  for (const heading of ["### feat done", "### main done", "### base done"]) {
    assert.ok(done.includes(heading), `PLANS-DONE.md lost ${heading}:\n${done}`);
  }
  assert.equal(done.split("\n").filter((l) => l.startsWith("### ")).length, 3, `PLANS-DONE.md duplicated an entry:\n${done}`);
  assert.ok(!done.includes("<<<<<<<") && !plans.includes("<<<<<<<"), "a conflict marker reached main");
});

// The in-lock backlog repairs on the land arm (src/merge/merge-to-main.ts's repair family):
// a stale-based operator range whose replay re-adds an archive heading main's tip already holds,
// stacks entries onto a placeholder-emptied section, or replays a planned twin reaches main
// with those copies dropped and the head amended, the way the team merge's in-lock passes do.
// The pins mirror test/merge-to-main.test.ts's repair pins, against the repoWithFeat rig.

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

/** The PLANS.md fixtures' shared shape: the file's heading, `## Planned`'s entries, then
 * `## Objections`. */
function plansText(planned: readonly string[]): string {
  return `# Plans\n\n## Planned\n\n${planned.join("")}## Objections\n\n- nothing\n`;
}

/** One planned entry: a heading and a Goal body. */
function planEntry(title: string, body: string): string {
  return `### ${title}\n\n**Goal.** ${body}\n\n`;
}

/** The BUGS-FIXED fixtures' shared shape: the file's heading and `## Fixed`, then the records. */
function fixedText(records: readonly string[]): string {
  return `# Fixed bugs\n\n## Fixed\n\n${records.join("")}`;
}

/** One fixed-bug record: a fixed-dated heading and a Symptom body. */
function fixedRecord(title: string, body: string): string {
  return `### ${title} — fixed 2026-12-15 by the bugfix role\n\n**Symptom.** ${body}\n\n`;
}

test("land replays an archive heading main's archive holds with the replayed copy dropped", async () => {
  // The stale-base shape on the land arm: feat's base holds the archive with one entry, main
  // archives the same heading meanwhile at a different spot, and feat's commit pastes the
  // heading back at the top — the cherry-pick applies the pasted block as its own hunk with no
  // conflict — and the replay arm's in-lock repair drops the replayed copy and amends the head
  // before the fast-forward, the way the team merge's repair passes do.
  const root = makeRepo(tmpdir());
  seedCommit(root, "PLANS-DONE.md", archiveText([archiveEntry(OLD_TITLE, "The old thing.")]), "seed the archive");
  const { feat } = repoWithFeat(root);
  seedCommit(
    feat,
    "PLANS-DONE.md",
    archiveText([archiveEntry(WIDGET_TITLE, "The replayed copy of the widget count."), archiveEntry(OLD_TITLE, "The old thing.")]),
    "stale-based paste",
  );
  seedCommit(feat, "hello.txt", "hi\n", "feat work");
  seedCommit(
    root,
    "PLANS-DONE.md",
    archiveText([archiveEntry(OLD_TITLE, "The old thing."), archiveEntry(WIDGET_TITLE, "The main copy of the widget count.")]),
    "main archives the widget count",
  );
  const before = mainSha(root);
  const result = await steerToMain(root, "feat");
  assert.equal(result.ok, true, JSON.stringify(result));
  if (result.ok) assert.equal(result.replayed, true);
  assert.notEqual(mainSha(root), before, "main moved");
  const doc = sh(root, "git", "show", "main:PLANS-DONE.md");
  assert.equal(
    doc.split(`### ${WIDGET_TITLE}`).length - 1,
    1,
    "main's archive holds the heading once — the replayed copy was dropped, not landed",
  );
  assert.ok(doc.includes("The main copy of the widget count."), "main's own copy of the entry survives");
  assert.ok(!doc.includes("The replayed copy of the widget count."), "the pasted copy is gone");
  assert.equal(sh(root, "git", "show", "main:hello.txt"), "hi", "the change's own work still lands");
  assert.equal(result.ok ? result.headSha : "", mainSha(root), "main fast-forwarded to the amended head");
});

test("land replays a fixed-bug heading main's archive holds with the replayed copy dropped", async () => {
  // The archive pair's BUGS side fires symmetrically: a replayed bug heading main's tip
  // BUGS-FIXED.md already holds drops the same way at land as the PLANS-DONE side above.
  const root = makeRepo(tmpdir());
  const OLD_BUG = "Old bug: the old crash (found by the qa role 2026-12-14)";
  const CRASH_BUG = "Widget crash: the widget crashes on close (found by the qa role 2026-12-15)";
  seedCommit(root, "BUGS-FIXED.md", fixedText([fixedRecord(OLD_BUG, "The old crash.")]), "seed the fixed archive");
  const { feat } = repoWithFeat(root);
  seedCommit(
    feat,
    "BUGS-FIXED.md",
    fixedText([fixedRecord(CRASH_BUG, "The replayed copy of the crash."), fixedRecord(OLD_BUG, "The old crash.")]),
    "stale-based paste",
  );
  seedCommit(
    root,
    "BUGS-FIXED.md",
    fixedText([fixedRecord(OLD_BUG, "The old crash."), fixedRecord(CRASH_BUG, "The main copy of the crash.")]),
    "main fixes the widget crash",
  );
  const before = mainSha(root);
  const result = await steerToMain(root, "feat");
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.notEqual(mainSha(root), before, "main moved");
  const doc = sh(root, "git", "show", "main:BUGS-FIXED.md");
  assert.equal(
    doc.split(`### ${CRASH_BUG}`).length - 1,
    1,
    "the fixed-bug heading is held once — the replayed copy was dropped",
  );
  assert.ok(doc.includes("The main copy of the crash."), "main's own record survives");
  assert.ok(!doc.includes("The replayed copy of the crash."), "the pasted record is gone");
});

test("land replays a heading main's archive holds as finished with the replayed copy dropped", async () => {
  // The fourth pass's shape on the land arm: feat's base holds an empty `## Planned`, main
  // meanwhile records the heading's finished entry in PLANS-DONE.md `## Done`, and feat's commit
  // pastes the heading back at the top of `## Planned` — the had-before rule counts the key
  // against main's emptied live section, so the replay reads as new work — and the arm's fourth
  // repair drops the replayed block before the fast-forward, keyed by the archive arm's finished
  // identity, the way the team merge's call does.
  const root = makeRepo(tmpdir());
  const FINISHED_TITLE = "Widget window: watch the widget window (planned 2026-12-14 by the plan role)";
  seedCommit(root, "PLANS.md", plansText([]), "seed the backlog");
  const { feat } = repoWithFeat(root);
  seedCommit(
    feat,
    "PLANS.md",
    plansText([planEntry(FINISHED_TITLE, "The replayed copy of the widget window.")]),
    "stale-based paste",
  );
  seedCommit(feat, "hello.txt", "hi\n", "feat work");
  seedCommit(
    root,
    "PLANS-DONE.md",
    archiveText([archiveEntry(FINISHED_TITLE, "The main copy of the widget window.")]),
    "main archives the finished entry",
  );
  const before = mainSha(root);
  const result = await steerToMain(root, "feat");
  assert.equal(result.ok, true, JSON.stringify(result));
  if (result.ok) assert.equal(result.replayed, true);
  assert.notEqual(mainSha(root), before, "main moved");
  const doc = sh(root, "git", "show", "main:PLANS.md");
  assert.equal(
    doc.split(`### ${FINISHED_TITLE}`).length - 1,
    0,
    "main's queue holds no such heading — the replay was dropped, not merged through",
  );
  assert.ok(!doc.includes("The replayed copy of the widget window."), "the pasted copy is gone");
  const archive = sh(root, "git", "show", "main:PLANS-DONE.md");
  assert.ok(archive.includes("The main copy of the widget window."), "main's done record is intact");
  assert.equal(sh(root, "git", "show", "main:hello.txt"), "hi", "the change's own work still lands");
  assert.equal(result.ok ? result.headSha : "", mainSha(root), "main fast-forwarded to the amended head");
});

test("land drops the pasted archive heading its insert-only conflict stacked onto main's side", async () => {
  // The incident's other birth shape on the land arm: feat and main both insert at the top of
  // the archive's ## Done, so the cherry-pick stops on an insert-only conflict and the
  // deterministic pass stacks the replayed side over main's — the pasted heading lands beside
  // the copy main already holds. The replay arm's repair runs on the resolved tree and drops it
  // there too; with the paste the range's whole content, the amended head is empty and the
  // fast-forward still carries it.
  const root = makeRepo(tmpdir());
  seedCommit(root, "PLANS-DONE.md", archiveText([archiveEntry(OLD_TITLE, "The old thing.")]), "seed the archive");
  const { feat } = repoWithFeat(root);
  seedCommit(
    feat,
    "PLANS-DONE.md",
    archiveText([archiveEntry(WIDGET_TITLE, "The replayed copy of the widget count."), archiveEntry(OLD_TITLE, "The old thing.")]),
    "stale-based paste",
  );
  seedCommit(
    root,
    "PLANS-DONE.md",
    archiveText([
      archiveEntry("Newest: the newest thing (planned 2026-12-15 by the plan role)", "The newest thing."),
      archiveEntry(WIDGET_TITLE, "The main copy of the widget count."),
      archiveEntry(OLD_TITLE, "The old thing."),
    ]),
    "main inserts at the section top",
  );
  const before = mainSha(root);
  const result = await steerToMain(root, "feat");
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.notEqual(mainSha(root), before, "the empty amended head still fast-forwards");
  const doc = sh(root, "git", "show", "main:PLANS-DONE.md");
  assert.equal(doc.split(`### ${WIDGET_TITLE}`).length - 1, 1, "the stacked duplicate was dropped");
  assert.ok(!doc.includes("The replayed copy of the widget count."), "the pasted copy is gone");
  assert.ok(doc.includes("The main copy of the widget count."), "main's own copy survives");
  assert.ok(doc.includes("The newest thing."), "main's newer entry survives");
});

test("land replays a planned twin main's queue holds with the replayed copy dropped", async () => {
  // The third pass's shape on the land arm: feat's commit pastes a `## Planned` heading main's
  // tip already holds back at the top of the section — under a drifted planned stamp, which the
  // entry key strips — and the replay arm's repair drops the replayed copy, grouped by the
  // identity duplicatePlannedEntries uses, before the fast-forward.
  const root = makeRepo(tmpdir());
  const WINDOW_TITLE = "Widget window: watch the widget window";
  const MAIN_STAMP = " (planned 2026-12-17 by the plan role)";
  const DRIFTED_STAMP = " (planned 2026-12-19 by the plan role)";
  const PLANNED_OLD = "Old entry: the old thing (planned 2026-12-16 by the plan role)";
  seedCommit(root, "PLANS.md", plansText([planEntry(PLANNED_OLD, "The old thing.")]), "seed the backlog");
  const { feat } = repoWithFeat(root);
  seedCommit(
    feat,
    "PLANS.md",
    plansText([planEntry(WINDOW_TITLE + DRIFTED_STAMP, "The replayed copy of the widget window."), planEntry(PLANNED_OLD, "The old thing.")]),
    "stale-based paste",
  );
  seedCommit(feat, "hello.txt", "hi\n", "feat work");
  seedCommit(
    root,
    "PLANS.md",
    plansText([planEntry(PLANNED_OLD, "The old thing."), planEntry(WINDOW_TITLE + MAIN_STAMP, "The main copy of the widget window.")]),
    "main plans the widget window",
  );
  const before = mainSha(root);
  const result = await steerToMain(root, "feat");
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.notEqual(mainSha(root), before, "main moved");
  const doc = sh(root, "git", "show", "main:PLANS.md");
  assert.equal(
    doc.split(`### ${WINDOW_TITLE}`).length - 1,
    1,
    "main's queue holds the heading once — the drifted-stamp twin was dropped by the entry key",
  );
  assert.ok(doc.includes("The main copy of the widget window."), "main's own copy survives");
  assert.ok(!doc.includes("The replayed copy of the widget window."), "the pasted twin is gone");
  assert.ok(doc.includes("The old thing."), "the shared entry stays");
  assert.equal(sh(root, "git", "show", "main:hello.txt"), "hi", "the change's own work still lands");
});

test("land replays entries onto a placeholder-emptied section with the placeholder dropped", async () => {
  // The second pass's shape on the land arm: main empties the section to the `_None yet._`
  // placeholder meanwhile; the cherry-pick stops on the section and the entry-by-entry pass
  // stacks the change's entries under main's placeholder header — the replay arm's repair
  // drops the placeholder before the fast-forward, so the stray-placeholder scan has nothing
  // to find on the landing.
  const root = makeRepo(tmpdir());
  const PLANNED_NEW = "Widget window: watch the widget window (planned 2026-12-17 by the plan role)";
  const PLANNED_OLD = "Old entry: the old thing (planned 2026-12-16 by the plan role)";
  seedCommit(root, "PLANS.md", plansText([planEntry(PLANNED_OLD, "The old thing.")]), "seed the backlog");
  const { feat } = repoWithFeat(root);
  seedCommit(
    feat,
    "PLANS.md",
    plansText([planEntry(PLANNED_NEW, "The new thing."), planEntry(PLANNED_OLD, "The old thing.")]),
    "new plan entry",
  );
  seedCommit(feat, "hello.txt", "hi\n", "feat work");
  seedCommit(
    root,
    "PLANS.md",
    "# Plans\n\n## Planned\n\n_None yet._\n\n## Objections\n\n- nothing\n",
    "main empties the section",
  );
  const before = mainSha(root);
  const result = await steerToMain(root, "feat");
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.notEqual(mainSha(root), before, "main moved");
  const doc = sh(root, "git", "show", "main:PLANS.md");
  assert.ok(doc.includes("The new thing."), "the change's entry lands");
  assert.ok(!doc.includes("_None yet._"), "the placeholder stacked beside the entry was dropped");
  assert.ok(!doc.includes("The old thing."), "main emptied the section — the old entry stays gone");
  assert.equal(sh(root, "git", "show", "main:hello.txt"), "hi", "the change's own work still lands");
});

test("land replays new entries main never held with every entry intact", async () => {
  // The had-before rule's other face on the land arm: a heading main never held is new work,
  // never a re-add, so all three passes drop nothing and every entry lands beside main's.
  const root = makeRepo(tmpdir());
  const NEW_ARCHIVE = "New entry: the new thing (planned 2026-12-15 by the plan role)";
  const MAIN_ARCHIVE = "Main entry: the main thing (planned 2026-12-15 by the plan role)";
  const NEW_PLAN = "New plan: the new thing (planned 2026-12-17 by the plan role)";
  const MAIN_PLAN = "Main plan: the main thing (planned 2026-12-17 by the plan role)";
  seedCommit(root, "PLANS-DONE.md", archiveText([archiveEntry(OLD_TITLE, "The old thing.")]), "seed the archive");
  seedCommit(root, "PLANS.md", plansText([planEntry(OLD_TITLE, "The old thing.")]), "seed the backlog");
  const { feat } = repoWithFeat(root);
  seedCommit(
    feat,
    "PLANS-DONE.md",
    archiveText([archiveEntry(NEW_ARCHIVE, "The new thing."), archiveEntry(OLD_TITLE, "The old thing.")]),
    "new archive entry",
  );
  seedCommit(
    feat,
    "PLANS.md",
    plansText([planEntry(NEW_PLAN, "The new thing."), planEntry(OLD_TITLE, "The old thing.")]),
    "new plan entry",
  );
  seedCommit(
    root,
    "PLANS-DONE.md",
    archiveText([archiveEntry(OLD_TITLE, "The old thing."), archiveEntry(MAIN_ARCHIVE, "The main thing.")]),
    "main archives its entry",
  );
  seedCommit(
    root,
    "PLANS.md",
    plansText([planEntry(OLD_TITLE, "The old thing."), planEntry(MAIN_PLAN, "The main thing.")]),
    "main plans its entry",
  );
  const result = await steerToMain(root, "feat");
  assert.equal(result.ok, true, JSON.stringify(result));
  const done = sh(root, "git", "show", "main:PLANS-DONE.md");
  assert.ok(done.includes("The new thing."), "the change's new archive entry lands");
  assert.ok(done.includes("The main thing."), "main's archive entry stays");
  assert.ok(done.includes("The old thing."), "the shared archive entry stays");
  assert.equal(done.split(`### ${NEW_ARCHIVE}`).length - 1, 1, "the new archive heading is not duplicated");
  const plans = sh(root, "git", "show", "main:PLANS.md");
  assert.ok(plans.includes("The new thing."), "the change's new plan entry lands");
  assert.ok(plans.includes("The main thing."), "main's plan entry stays");
  assert.ok(plans.includes("The old thing."), "the shared plan entry stays");
  assert.equal(plans.split(`### ${NEW_PLAN}`).length - 1, 1, "the new plan heading is not duplicated");
});

test("land leaves a stray placeholder main already holds that the replay's diff does not reach", async () => {
  // The added-range rule's other face: main already holds the stray shape (damage from a
  // pre-repair landing) and the range edits PLANS.md's other section only — the replay's
  // landing diff adds nothing inside the stray section, so the repair leaves main's own bytes
  // to the main watch instead of silently rewriting them.
  const root = makeRepo(tmpdir());
  seedCommit(
    root,
    "PLANS.md",
    "# Plans\n\n## Planned\n\n_None yet._\n\n### Old entry (planned 2026-12-16 by the plan role)\n\n**Goal.** The old thing.\n\n## Objections\n\n- nothing\n",
    "seed the stray backlog",
  );
  const { feat } = repoWithFeat(root);
  seedCommit(
    feat,
    "PLANS.md",
    "# Plans\n\n## Planned\n\n_None yet._\n\n### Old entry (planned 2026-12-16 by the plan role)\n\n**Goal.** The old thing.\n\n## Objections\n\n- a new objection\n",
    "touch the other section",
  );
  seedCommit(root, "main.txt", "main\n", "main moves on");
  const result = await steerToMain(root, "feat");
  assert.equal(result.ok, true, JSON.stringify(result));
  const doc = sh(root, "git", "show", "main:PLANS.md");
  assert.ok(doc.includes("_None yet._"), "main's own stray placeholder is not this change's to repair");
  assert.ok(doc.includes("- a new objection"), "the change's own edit lands");
});

test("land waits for a merge lock another holder owns and lands after it releases", async () => {
  const root = makeRepo(tmpdir());
  const { feat } = repoWithFeat(root);
  seedCommit(feat, "feat.txt", "feat\n", "feat edit");
  const before = mainSha(root);
  // A team merge holding the lock: an awaited gate the test opens only after the land is
  // already waiting on the lock, so the land cannot have slipped past the claim.
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const held = withLock(mergeLockDir(root), async () => {
    await gate;
  });
  for (let waited = 0; !fs.existsSync(mergeLockDir(root)); waited++) {
    assert.ok(waited < 200, "the merge lock never published");
    await sleep(10);
  }
  const steering = steerToMain(root, "feat");
  await sleep(400); // longer than one withLock retry backoff: a steer that ignored the lock was done
  assert.equal(mainSha(root), before, "main moved while the merge lock was held");
  release();
  const result = await steering;
  await held;
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(mainSha(root), sh(feat, "git", "rev-parse", "feat"));
});

test("land refuses when the ref is already on main", async () => {
  const root = makeRepo(tmpdir());
  const before = mainSha(root);
  const result = await steerToMain(root, "main");
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /already on main/);
  assert.equal(mainSha(root), before); // main untouched
});

test("land refuses and leaves main unchanged when the replay hits a code conflict", async () => {
  const root = makeRepo(tmpdir());
  const { feat } = repoWithFeat(root);
  seedCommit(feat, "shared.txt", "feat version\n", "feat edit"); // A -> feat: shared.txt
  seedCommit(root, "shared.txt", "main version\n", "main edit"); // A -> main: same file, differs
  const before = mainSha(root);
  const result = await steerToMain(root, "feat");
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /code file/);
  assert.equal(mainSha(root), before); // main untouched on refusal
});

test("land skips a range commit whose change main already carries, and lands the rest", async () => {
  const root = makeRepo(tmpdir());
  const { feat } = repoWithFeat(root);
  seedCommit(feat, "feat.txt", "feat\n", "feat edit"); // A -> feat: feat.txt
  seedCommit(feat, "rest.txt", "rest\n", "rest edit"); // the range's next commit: replayed after the skip
  seedCommit(root, "feat.txt", "feat\n", "same edit on main"); // A -> main: the same change, a different commit
  seedCommit(root, "main.txt", "main\n", "main edit"); // main moves on: the replay is not a fast-forward
  const result = await steerToMain(root, "feat");
  assert.equal(result.ok, true, JSON.stringify(result));
  if (result.ok) assert.equal(result.replayed, true);
  // The already-applied change is skipped (git empties the pick); main keeps its content.
  assert.equal(sh(root, "git", "show", "main:feat.txt"), "feat");
  assert.equal(sh(root, "git", "show", "main:main.txt"), "main");
  assert.equal(sh(root, "git", "show", "main:rest.txt"), "rest"); // the commit after the skip still lands
});

test("land refuses a merge commit in the range, leaving main unchanged", async () => {
  const root = makeRepo(tmpdir());
  const { feat } = repoWithFeat(root);
  seedCommit(feat, "feat.txt", "feat\n", "feat edit");
  // A second branch off feat, merged back into it: the range then holds a merge commit.
  sh(feat, "git", "checkout", "-q", "-b", "side");
  seedCommit(feat, "side.txt", "side\n", "side edit");
  sh(feat, "git", "checkout", "-q", "feat");
  sh(feat, "git", "merge", "--no-ff", "-q", "-m", "merge side", "side");
  const before = mainSha(root);
  const result = await steerToMain(root, "feat");
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /merge commit/);
  assert.equal(mainSha(root), before); // main untouched
});

test("land refuses a range that touches tumwater's own state dir", async () => {
  const root = makeRepo(tmpdir());
  const { feat } = repoWithFeat(root);
  // .tumwater/ is gitignored by the fixture (as in a real root), so the commit needs -f.
  fs.mkdirSync(path.join(feat, ".tumwater", "notes"), { recursive: true });
  fs.writeFileSync(path.join(feat, ".tumwater", "notes", "stuck.md"), "hand-written state\n");
  sh(feat, "git", "add", "-f", ".tumwater/notes/stuck.md");
  sh(feat, "git", "commit", "-q", "-m", "state edit");
  const before = mainSha(root);
  const result = await steerToMain(root, "feat");
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /state dir/);
  assert.equal(mainSha(root), before); // main untouched
});

test("land refuses a dirty primary checkout, leaving it and main untouched", async () => {
  const root = makeRepo(tmpdir());
  const { feat } = repoWithFeat(root);
  seedCommit(feat, "feat.txt", "feat\n", "feat edit");
  fs.writeFileSync(path.join(root, "stray.txt"), "uncommitted\n"); // dirty primary checkout
  const before = mainSha(root);
  const result = await steerToMain(root, "feat");
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /uncommitted/);
  assert.equal(mainSha(root), before); // main untouched
  assert.equal(fs.existsSync(path.join(root, "stray.txt")), true); // the operator's work is still there
});

test("land --dry-run reports a fast-forward and writes nothing", async () => {
  const root = makeRepo(tmpdir());
  const { feat } = repoWithFeat(root);
  seedCommit(feat, "feat.txt", "feat\n", "feat edit");
  const before = mainSha(root);
  const preview = await previewSteer(root, "feat");
  assert.equal(preview.ok, true, JSON.stringify(preview));
  if (preview.ok) {
    assert.equal(preview.replay, false);
    assert.equal(preview.applies, true);
    assert.deepEqual(preview.paths, ["feat.txt"]);
  }
  assert.equal(mainSha(root), before); // a preview moves nothing
  assert.equal(sh(root, "git", "log", "--oneline", "-1", "main"), sh(root, "git", "log", "--oneline", "-1", "HEAD"));
});

test("land --dry-run on a diverged, cleanly-replayable range reports replay and applies", async () => {
  const root = makeRepo(tmpdir());
  const { feat } = repoWithFeat(root);
  seedCommit(feat, "feat.txt", "feat\n", "feat edit");
  seedCommit(root, "main.txt", "main\n", "main edit");
  const before = mainSha(root);
  const preview = await previewSteer(root, "feat");
  assert.equal(preview.ok, true, JSON.stringify(preview));
  if (preview.ok) {
    assert.equal(preview.replay, true);
    assert.equal(preview.applies, true);
  }
  assert.equal(mainSha(root), before); // a preview moves nothing
});
