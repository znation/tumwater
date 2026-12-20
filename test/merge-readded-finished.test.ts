/** The pure half of the in-lock finished-replay repair (src/merge/merge-readded-finished.ts):
 * which live backlog entry blocks the landing diff's added ranges make the repair drop when
 * main's tip archive already holds the finished identity — the finishedKey the scan's archive arm
 * matches — plus the async half's read gates: a symlinked live file reads as absent, an archive
 * missing from main's tip fires nothing, and a repair that cannot complete restores the tree.
 * The merge-path behavior — the recorded shape landing clean on main — lives in
 * merge-to-main.test.ts's repair section. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { FINISHED_PLAN_RE, FIXED_DATE_RE } from "../src/backlog/backlog.js";
import {
  dropReaddedFinishedCopies,
  repairReaddedFinishedCopies,
} from "../src/merge/merge-readded-finished.js";
import { commitIn, initializedWorktree, mainSha } from "./fixtures/repo-fixtures.js";

/** The PLANS.md fixtures' shared shape: the file's heading, `## Planned`'s entries, then
 * `## Objections` — the same shape merge-to-main.test.ts's repair fixtures build. */
function plansText(planned: readonly string[]): string {
  return `# Plans\n\n## Planned\n\n${planned.join("")}## Objections\n\n- nothing\n`;
}

/** One planned entry: a planned-dated heading and a Goal body. */
function planEntry(title: string, body: string): string {
  return `### ${title}\n\n**Goal.** ${body}\n\n`;
}

/** The BUGS.md fixtures' shared shape: the file's heading and `## Open`'s entries. */
function bugsText(open: readonly string[]): string {
  return `# Bugs\n\n## Open\n\n${open.join("")}`;
}

/** One open bug entry: a found-dated heading and a Fix body. */
function bugEntry(title: string, body: string): string {
  return `### ${title}\n\n**Fix.** ${body}\n\n`;
}

/** One finished archive record: the heading with its done stamp and a Goal body. */
function doneRecord(title: string, body: string): string {
  return `### ${title} — done 2026-12-16 by the feature role\n\n**Goal.** ${body}\n\n`;
}

/** One finished bug record: the heading with its fixed stamp and a Fix body. */
function fixedRecord(title: string, body: string): string {
  return `### ${title} — fixed 2026-12-16 by the bugfix role\n\n**Fix.** ${body}\n\n`;
}

const WIDGET_TITLE = "Widget window: watch the widget window (planned 2026-12-15 by the plan role)";
const REPLAYED_BODY = "The replayed copy of the widget window.";
const FLANGE_TITLE = "Flange gasket: seat the flange gasket (found by the qa role 2026-12-14)";

test("the repair drops the finished heading the archive holds when the landing diff pastes it", () => {
  // The race's shape at the seam: main's tip archive holds the heading as done, the rebased tree
  // holds it under `## Planned`, and the landing diff (main tip → HEAD) adds the block's lines
  // (5-8, the entry the diff pasted) — the replay of finished work this pass drops.
  const live = plansText([planEntry(WIDGET_TITLE, REPLAYED_BODY)]);
  const archive = `# PLANS-DONE\n\n## Done\n\n${doneRecord(WIDGET_TITLE, "The main copy.")}`;
  const repair = repairReaddedFinishedCopies(live, archive, FINISHED_PLAN_RE, [[5, 8]]);
  assert.notEqual(repair, null, "the replayed finished heading is this change's to drop");
  assert.deepEqual(repair!.titles, [WIDGET_TITLE], "the dropped entry's heading is named");
  assert.equal(repair!.text, plansText([]), "the repaired tree is the queue without the block");
  assert.ok(!repair!.text.includes(REPLAYED_BODY), "the pasted copy is gone");
});

test("the bugs pair fires the same way under FIXED_DATE_RE", () => {
  // The pair table keys by the completion-date regex: the bugs row reads `## Open` against
  // `## Fixed`, and a re-filed bug the archive holds fixed drops the same way at merge.
  const live = bugsText([bugEntry(FLANGE_TITLE, "The replayed copy of the fix.")]);
  const archive = `# BUGS-FIXED\n\n## Fixed\n\n${fixedRecord(FLANGE_TITLE, "The main copy.")}`;
  const repair = repairReaddedFinishedCopies(live, archive, FIXED_DATE_RE, [[5, 8]]);
  assert.notEqual(repair, null, "the re-filed bug is finished work re-listed");
  assert.deepEqual(repair!.titles, [FLANGE_TITLE], "the dropped entry's heading is named");
  assert.equal(repair!.text, bugsText([]), "the repaired tree is the section without the block");
});

test("a live heading whose only archive twin is retired stays", () => {
  // A retired plan was never built, so re-planning it is a reconsideration, not finished work
  // re-added — the rule duplicatePlanFinding's archive arm and the scan apply: the retired
  // record never joins the held set, and the replayed heading lands intact.
  const live = plansText([planEntry(WIDGET_TITLE, REPLAYED_BODY)]);
  const archive = `# PLANS-DONE\n\n## Done\n\n### ${WIDGET_TITLE} — retired 2026-12-16 by the steward role\n\n**Goal.** Never built.\n\n`;
  assert.equal(
    repairReaddedFinishedCopies(live, archive, FINISHED_PLAN_RE, [[5, 8]]),
    null,
    "a retired twin is a reconsideration, not a replay",
  );
});

test("a replay under a drifted done date still matches and drops", () => {
  // The 786c49b2 stamp-drift variant: the archive record's done date differs from the live
  // heading's planned date, but finishedKey strips the completion stamp and the `(planned …)`
  // parenthetical on both sides, so the drifted pair shares one finished identity and drops.
  const live = plansText([
    planEntry("Widget window: watch the widget window (planned 2026-12-19 by the plan role)", REPLAYED_BODY),
  ]);
  const archive = `# PLANS-DONE\n\n## Done\n\n${doneRecord(
    "Widget window: watch the widget window (planned 2026-12-13 by the plan role)",
    "The main copy.",
  )}`;
  const repair = repairReaddedFinishedCopies(live, archive, FINISHED_PLAN_RE, [[5, 8]]);
  assert.notEqual(repair, null, "the drifted pair matches by finished identity");
  assert.ok(!repair!.text.includes(REPLAYED_BODY), "the pasted copy is gone");
});

test("a heading the archive never held is new work, and a twin the diff does not reach stays", () => {
  // The had-before rule's other face, in the overlap's terms: a heading the archive never held
  // is new work the change adds, so nothing drops and it merges intact. The mirror: main already
  // holds the twin (damage from a pre-repair landing) and the change edits only the objections
  // section — the diff adds nothing inside `## Planned`, so the replay stays for the main watch;
  // this pass repairs only what the change's own diff pastes.
  const live = plansText([planEntry(WIDGET_TITLE, REPLAYED_BODY)]);
  const emptyArchive = "# PLANS-DONE\n\n## Done\n\n_None yet._\n";
  assert.equal(
    repairReaddedFinishedCopies(live, emptyArchive, FINISHED_PLAN_RE, [[5, 8]]),
    null,
    "a heading the archive never held is new work",
  );
  const archive = `# PLANS-DONE\n\n## Done\n\n${doneRecord(WIDGET_TITLE, "The main copy.")}`;
  const damaged = plansText([planEntry(WIDGET_TITLE, REPLAYED_BODY)]);
  const edited = damaged.replace("- nothing", "- a new objection");
  // The edit lands at the objections line (11); the twin's lines are untouched by the diff.
  assert.equal(
    repairReaddedFinishedCopies(edited, archive, FINISHED_PLAN_RE, [[11, 11]]),
    null,
    "a twin the landing diff does not reach stays for the main watch",
  );
});

test("a symlinked live queue file reads as absent — the finished replay never follows it out of the worktree", async () => {
  // The target lives OUTSIDE the worktree and holds the replay shape the landing diff would
  // repair. The symlink sits uncommitted, so the diff (main tip → HEAD) still shows the
  // branch's regular-file replay. A reader that followed the link would read the outside file
  // and write the repaired text back over the worktree path — replacing the symlink — into the
  // amended commit that lands on main. The lstat-guarded reader (INV-G3) reads the link as
  // absent, so nothing is repaired and nothing is touched.
  const { root, wt } = await initializedWorktree("improve");
  fs.writeFileSync(path.join(root, "PLANS.md"), plansText([]));
  fs.writeFileSync(
    path.join(root, "PLANS-DONE.md"),
    `# PLANS-DONE\n\n## Done\n\n${doneRecord(WIDGET_TITLE, "The main copy.")}`,
  );
  commitIn(root, "main archives the entry");
  // The branch replays the heading the archive holds as finished.
  fs.writeFileSync(path.join(wt, "PLANS.md"), plansText([planEntry(WIDGET_TITLE, REPLAYED_BODY)]));
  commitIn(wt, "stale-based replay");
  const target = path.join(root, "finished-replay-target.txt");
  fs.writeFileSync(target, plansText([planEntry(WIDGET_TITLE, REPLAYED_BODY)]));
  const link = path.join(wt, "PLANS.md");
  fs.rmSync(link);
  fs.symlinkSync(target, link);

  const dropped = await dropReaddedFinishedCopies(wt, mainSha(root));

  assert.deepEqual(dropped, [], "a symlinked queue file reads as absent, never repaired");
  assert.equal(fs.readlinkSync(link), target, "the symlink is untouched");
});

test("an archive missing from main's tip fires nothing", async () => {
  // The read gate's other face: main's tip never held the archive, so every heading in the tree
  // is new work — the repair reads no diff and touches nothing.
  const { root, wt } = await initializedWorktree("improve");
  fs.writeFileSync(path.join(root, "PLANS.md"), plansText([planEntry(WIDGET_TITLE, "The main copy.")]));
  commitIn(root, "main holds the queue, no archive");
  fs.writeFileSync(path.join(wt, "PLANS.md"), plansText([planEntry(WIDGET_TITLE, REPLAYED_BODY)]));
  commitIn(wt, "stale-based replay");

  const dropped = await dropReaddedFinishedCopies(wt, mainSha(root));

  assert.deepEqual(dropped, [], "no archive at main's tip: every heading is new work");
  assert.ok(
    fs.readFileSync(path.join(wt, "PLANS.md"), "utf8").includes(REPLAYED_BODY),
    "the tree is untouched",
  );
});

test("a repair that cannot complete restores the tree and lets the merge proceed", async () => {
  // The shared tail's failure guarantee, on this pass's own path: a failing pre-commit hook
  // makes the amend throw, the repaired write is restored over, and the replay lands for the
  // scan to backstop — a failed repair never blocks the merge.
  const { root, wt } = await initializedWorktree("improve");
  fs.writeFileSync(
    path.join(root, "PLANS.md"),
    plansText([planEntry(WIDGET_TITLE, "The main copy.")]),
  );
  fs.writeFileSync(
    path.join(root, "PLANS-DONE.md"),
    `# PLANS-DONE\n\n## Done\n\n${doneRecord(WIDGET_TITLE, "The main copy.")}`,
  );
  commitIn(root, "main holds the queue and the archive");
  fs.writeFileSync(path.join(wt, "PLANS.md"), plansText([planEntry(WIDGET_TITLE, REPLAYED_BODY)]));
  commitIn(wt, "stale-based replay");
  // A planted git-commit failure (a pre-commit hook that exits nonzero) after the write: the
  // repair's amend throws and the restore path runs. The fixture template's .git holds no hooks
  // dir, so plant it first.
  fs.mkdirSync(path.join(root, ".git", "hooks"), { recursive: true });
  fs.writeFileSync(path.join(root, ".git", "hooks", "pre-commit"), "#!/bin/sh\nexit 1\n");
  fs.chmodSync(path.join(root, ".git", "hooks", "pre-commit"), 0o755);

  const dropped = await dropReaddedFinishedCopies(wt, mainSha(root));

  assert.deepEqual(dropped, [], "the failed repair reports no dropped titles instead of throwing");
  assert.ok(
    fs.readFileSync(path.join(wt, "PLANS.md"), "utf8").includes(REPLAYED_BODY),
    "the tree is restored to the post-rebase head — the replay stays for the scan",
  );
});
