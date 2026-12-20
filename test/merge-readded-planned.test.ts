/** The pure half of the in-lock planned-twin repair (src/merge/merge-readded-planned.ts):
 * which `## Planned` entry blocks the landing diff's added ranges make the repair drop, keyed
 * by the one identity `duplicatePlannedEntries` uses — the entry key and the series part label
 * — plus the async half's read gate: a symlinked PLANS.md reads as absent, never followed out
 * of the worktree. The merge-path behavior — the recorded shape landing clean on main — lives
 * in merge-to-main.test.ts's repair section. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  dropReaddedPlannedCopies,
  repairReaddedPlannedCopies,
} from "../src/merge/merge-readded-planned.js";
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

const WIDGET_TITLE = "Widget window: watch the widget window (planned 2026-12-15 by the plan role)";
const REPLAYED_BODY = "The replayed copy of the widget window.";
const MAIN_BODY = "The main copy of the widget window.";

test("the repair drops the replayed copy of a planned heading main holds and keeps main's copy", () => {
  // The 2026-12-15 incident's shape: main's tip holds the entry once, the rebased tree holds
  // it twice — the replayed block pasted at the top of `## Planned` — and the landing diff
  // (main tip → HEAD) adds the replayed block's lines (5-8, the entry the diff pasted).
  const mainText = plansText([planEntry(WIDGET_TITLE, MAIN_BODY)]);
  const headText = plansText([planEntry(WIDGET_TITLE, REPLAYED_BODY), planEntry(WIDGET_TITLE, MAIN_BODY)]);
  const repair = repairReaddedPlannedCopies(headText, mainText, [[5, 8]]);
  assert.notEqual(repair, null, "the replayed copy is this change's to drop");
  assert.deepEqual(repair!.titles, [WIDGET_TITLE], "the dropped entry's heading is named");
  assert.equal(
    repair!.text,
    mainText,
    "the repaired tree is main's text — the replayed block gone, main's copy intact",
  );
  assert.ok(!repair!.text.includes(REPLAYED_BODY), "the pasted copy is gone");
  assert.ok(repair!.text.includes(MAIN_BODY), "main's own copy survives");
});

test("a re-add under a drifted stamp groups by the entry key and drops", () => {
  // The stamp-drifted twin: the replayed copy carries a later planned date than main's copy,
  // so the two headings differ as text — but entryKey strips the stamp, the identity
  // duplicatePlannedEntries groups by, and the surplus it opens is the replayed block's.
  const driftedTitle =
    "Widget window: watch the widget window (planned 2026-12-19 by the plan role)";
  const mainText = plansText([planEntry(WIDGET_TITLE, MAIN_BODY)]);
  const headText = plansText([planEntry(driftedTitle, REPLAYED_BODY), planEntry(WIDGET_TITLE, MAIN_BODY)]);
  const repair = repairReaddedPlannedCopies(headText, mainText, [[5, 8]]);
  assert.notEqual(repair, null, "the drifted re-add groups with main's copy by the entry key");
  assert.deepEqual(repair!.titles, [driftedTitle], "the dropped copy is the replayed one");
  assert.ok(!repair!.text.includes(REPLAYED_BODY), "the pasted copy is gone");
  assert.ok(repair!.text.includes(MAIN_BODY), "main's own copy survives");
});

test("two copies sharing one series part label under different titles group by the label and the replayed copy drops", () => {
  // The 11-03 split-while-unmerged shape: main holds the series part, the rebased tree holds a
  // second copy of the same part label under a different heading — the two entry keys differ,
  // so only the part label (seriesPart → partKey) groups them, exactly as the scan groups.
  const partTitle = "Widget window, part 1/2: watch the widget window (planned 2026-12-15 by the plan role)";
  const splitTitle = "Widget window, part 1/2: split the window instead (planned 2026-12-19 by the plan role)";
  const mainText = plansText([planEntry(partTitle, "The main part of the window.")]);
  const headText = plansText([planEntry(partTitle, "The main part of the window."), planEntry(splitTitle, "The split copy.")]);
  // The landing diff added the split copy's block (lines 9-12); main's copy at 5-8 stays.
  const repair = repairReaddedPlannedCopies(headText, mainText, [[9, 12]]);
  assert.notEqual(repair, null, "the part label groups the two differently-titled copies");
  assert.deepEqual(repair!.titles, [splitTitle], "the replayed copy is the one dropped");
  assert.equal(repair!.text, mainText, "the repaired tree is main's text");
  assert.ok(!repair!.text.includes("The split copy."), "the pasted copy is gone");
  assert.ok(repair!.text.includes("The main part of the window."), "main's part survives");
});

test("at most the surplus per identity drops, so a key main already duplicates keeps its copy", () => {
  // The spend's reason: main holds the entry once, the rebased tree holds it three times, and
  // the landing diff's added ranges cover all three blocks — the surplus is 2, so the first two
  // blocks drop and the third, the copy main already holds, stays. Without the one-block-at-a-
  // time spend every overlapping block would drop, taking main's copy with them.
  const mainText = plansText([planEntry(WIDGET_TITLE, MAIN_BODY)]);
  const headText = plansText([
    planEntry(WIDGET_TITLE, "The first replayed copy."),
    planEntry(WIDGET_TITLE, "The second replayed copy."),
    planEntry(WIDGET_TITLE, MAIN_BODY),
  ]);
  // All three blocks' lines are added: lines 5-16, one pasted run.
  const repair = repairReaddedPlannedCopies(headText, mainText, [[5, 16]]);
  assert.notEqual(repair, null);
  assert.equal(repair!.titles.length, 2, "only the surplus's worth of blocks drops");
  assert.ok(repair!.text.includes(MAIN_BODY), "main's copy survives the spend");
  assert.ok(!repair!.text.includes("The first replayed copy."), "the pasted copies are gone");
});

test("a duplicate the landing diff does not reach stays for the main watch", () => {
  // The had-before rule's other face: the change adds a genuinely new entry main never held —
  // a new entry key, with no series part label to group it — so the surplus stays empty and
  // the repair drops nothing; damage main already holds is likewise left to the scan and the
  // main watch's red-main hand-off. The repair only ever drops what this change's diff added.
  const mainText = plansText([planEntry(WIDGET_TITLE, MAIN_BODY)]);
  const headText = plansText([
    planEntry(WIDGET_TITLE, MAIN_BODY),
    planEntry("New entry: the new thing (planned 2026-12-19 by the plan role)", "The new thing."),
  ]);
  // The diff added the new entry's block (lines 9-12) — but no identity of it is over main's
  // count, so the surplus gate opens nothing and the new entry lands intact.
  assert.equal(repairReaddedPlannedCopies(headText, mainText, [[9, 12]]), null);
  // The mirror: main already holds the twin (damage from a pre-repair landing) and the change
  // edits only the objections section — the diff adds nothing inside `## Planned`, so the
  // counts agree, the surplus is empty, and main's own duplicate stays for the scan.
  const damaged = plansText([planEntry(WIDGET_TITLE, REPLAYED_BODY), planEntry(WIDGET_TITLE, MAIN_BODY)]);
  const edited = damaged.replace("- nothing", "- a new objection");
  // The edit lands at the objections line (15); the twin's lines are untouched by the diff.
  assert.equal(repairReaddedPlannedCopies(edited, damaged, [[15, 15]]), null);
});

test("a symlinked PLANS.md reads as absent — the planned-twin repair never follows it out of the worktree", async () => {
  // The target lives OUTSIDE the worktree and holds the twin shape the landing diff would
  // repair. The symlink sits uncommitted, so the diff (main tip → HEAD) still shows the
  // branch's regular-file replay — the added ranges a link-following reader would overlap. A
  // reader that followed the link (readTextOrNull) would read the outside file, find the
  // surplus, and write the repaired text back over the worktree path — replacing the symlink —
  // into the amended commit that lands on main. The lstat-guarded reader (INV-G3) reads the
  // link as absent, so nothing is repaired and nothing is touched.
  const { root, wt } = await initializedWorktree("improve");
  // main moves ahead of the branch's base, holding the entry once — the stale-base shape.
  fs.writeFileSync(path.join(root, "PLANS.md"), plansText([planEntry(WIDGET_TITLE, MAIN_BODY)]));
  commitIn(root, "main holds the entry once");
  // The branch replays the heading main's tip already holds — the twin paste.
  fs.writeFileSync(
    path.join(wt, "PLANS.md"),
    plansText([planEntry(WIDGET_TITLE, REPLAYED_BODY), planEntry(WIDGET_TITLE, MAIN_BODY)]),
  );
  commitIn(wt, "stale-based twin paste");
  const target = path.join(root, "planned-twin-target.txt");
  fs.writeFileSync(
    target,
    plansText([planEntry(WIDGET_TITLE, REPLAYED_BODY), planEntry(WIDGET_TITLE, MAIN_BODY)]),
  );
  const link = path.join(wt, "PLANS.md");
  fs.rmSync(link);
  fs.symlinkSync(target, link);

  const dropped = await dropReaddedPlannedCopies(wt, mainSha(root));

  assert.deepEqual(dropped, [], "a symlinked queue file reads as absent, never repaired");
  assert.equal(fs.readlinkSync(link), target, "the symlink is untouched");
});
