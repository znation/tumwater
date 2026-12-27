/** The pure half of the in-lock live-backlog repair (src/merge/merge-stray-placeholders.ts):
 * which placeholder lines the landing diff's added ranges make the repair drop, and the
 * blank-line and fence shapes it leaves behind — plus the async half's read gate: a symlinked
 * backlog file reads as absent, never followed out of the worktree. The merge-path behavior —
 * the recorded shape landing clean on main — lives in merge-to-main.test.ts's repair section. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { dropStrayPlaceholders, repairStrayPlaceholders } from "../src/merge/merge-stray-placeholders.js";
import { placeholderSections } from "../src/stage/stage-backlog-checks.js";
import { syncPinToMain } from "../src/merge/merge-core.js";
import { headOf } from "../src/git/git.js";
import { ensureWorktree } from "../src/git/worktree.js";
import { mergeRefName } from "../src/paths.js";
import { commitIn, initializedRepo, initializedWorktree, mainSha } from "./fixtures/repo-fixtures.js";

/** The recorded damage shape: a `## Planned` section main emptied to the placeholder, with a
 * change's new entry stacked under it — the bytes the 2026-12-17 landing put on main. */
const STRAY = [
  "# Plans",
  "",
  "## Planned",
  "",
  "_None yet._",
  "",
  "### Join the widget window (planned 2026-12-17 by the plan role)",
  "",
  "**Goal.** The widget window is watched.",
  "",
  "## Objections",
  "",
  "- nothing",
  "",
].join("\n");

test("the repair drops the placeholder the added ranges stacked beside entries, with one of the pair of blanks", () => {
  // The entry block sits at new-file lines 7-9 (1-based); the placeholder at line 5.
  const repair = repairStrayPlaceholders(STRAY, [[7, 9]]);
  assert.notEqual(repair, null, "the stray section is the change's to repair");
  assert.deepEqual(repair!.titles, ["Planned"], "the repaired section is named");
  assert.equal(
    repair!.text,
    [
      "# Plans",
      "",
      "## Planned",
      "",
      "### Join the widget window (planned 2026-12-17 by the plan role)",
      "",
      "**Goal.** The widget window is watched.",
      "",
      "## Objections",
      "",
      "- nothing",
      "",
    ].join("\n"),
    "the placeholder line and one blank of its pair go; the section keeps its one-blank shape",
  );
  assert.equal(placeholderSections(repair!.text).size, 0, "the repaired text reads clean to the scan");
});

test("a stray section the added ranges do not reach is main's own damage and stays", () => {
  // The landing diff added a line under ## Objections only — nothing inside the stray
  // section — so the repair leaves the tree alone (the had-before rule the archive repair
  // applies: damage main already holds is the main watch's to heal, not this change's).
  assert.equal(repairStrayPlaceholders(STRAY, [[13, 13]]), null);
});

test("a placeholder quoted inside a fenced block is quoted content, never the marker", () => {
  const fenced = [
    "## Planned",
    "",
    "### Quote the placeholder (planned 2026-12-17 by the plan role)",
    "",
    "**Goal.** The entry shows what a placeholder looks like.",
    "",
    "```text",
    "_None yet._",
    "```",
    "",
  ].join("\n");
  // The whole file is one hunk's added lines, yet the only placeholder is fenced: the scan's
  // own rule (placeholderSections reads fence-stripped body lines) sees no stray section.
  assert.equal(repairStrayPlaceholders(fenced, [[1, 11]]), null);
});

test("a placeholder at the file's end leaves the trailing-newline shape", () => {
  const tailStray = [
    "## Planned",
    "",
    "### Join the widget window (planned 2026-12-17 by the plan role)",
    "",
    "**Goal.** The widget window is watched.",
    "",
    "_None yet._",
    "",
  ].join("\n");
  const repair = repairStrayPlaceholders(tailStray, [[1, 8]]);
  assert.notEqual(repair, null);
  assert.ok(repair!.text.endsWith("watched.\n"), "the file still ends in exactly one newline");
  assert.ok(!repair!.text.endsWith("\n\n"), "no trailing blank line is left behind");
  assert.equal(placeholderSections(repair!.text).size, 0);
});

test("every stray section the added ranges reach is repaired in file order", () => {
  const twoStray = [
    "## Planned",
    "",
    "_None yet._",
    "",
    "### A entry (planned 2026-12-17 by the plan role)",
    "",
    "**Goal.** A.",
    "",
    "## Fixed",
    "",
    "_None yet._",
    "",
    "### B entry (found 2026-12-17 by the qa role)",
    "",
    "**Symptom.** B.",
    "",
  ].join("\n");
  const repair = repairStrayPlaceholders(twoStray, [[1, 16]]);
  assert.notEqual(repair, null);
  assert.deepEqual(repair!.titles, ["Planned", "Fixed"], "both sections are named, in file order");
  assert.ok(!repair!.text.includes("_None yet._"), "both placeholder lines are gone");
  assert.equal(placeholderSections(repair!.text).size, 0);
});

test("a symlinked PLANS.md reads as absent — the repair never follows it out of the worktree", async () => {
  // The target lives OUTSIDE the worktree and holds the recorded stray shape, with the
  // section heading on its first line. A repair that followed the link (readTextOrNull)
  // would read that host file, find the stray section the typechange diff's added line
  // reaches, and write the outside file's text back over the worktree path — replacing the
  // symlink — into the amended commit that lands on main. The lstat-guarded reader (INV-G3)
  // reads the link as absent, so nothing is repaired and nothing is touched.
  const { root, wt } = await initializedWorktree("improve");
  const target = path.join(root, "stray-placeholder-target.txt");
  const targetText = [
    "## Planned",
    "",
    "_None yet._",
    "",
    "### Join the widget window (planned 2026-12-17 by the plan role)",
    "",
    "**Goal.** The widget window is watched.",
    "",
    "## Objections",
    "",
    "- nothing",
    "",
  ].join("\n");
  fs.writeFileSync(target, targetText);
  const link = path.join(wt, "PLANS.md");
  fs.rmSync(link);
  fs.symlinkSync(target, link);
  commitIn(wt, "symlink the plans file");

  const dropped = await dropStrayPlaceholders(wt, mainSha(root));

  assert.deepEqual(dropped, [], "a symlinked backlog file reads as absent, never repaired");
  assert.equal(fs.readlinkSync(link), target, "the symlink is untouched");
});

test("the gate judges the rebased tree: a queued change that empties ## Planned to the placeholder beside a plan's new entry is repaired before the review", async () => {
  // The 2026-12-26 rejections (BUGS.md): the change took the only Planned entry and left the
  // placeholder; main then gained a plan entry. The gate's rebase stacks the placeholder beside
  // that entry, and the repair ran only in the merge lock, after the gate had judged the tree.
  // syncPinToMain must repair the rebased tree before the pin takes its synced head.
  const root = await initializedRepo();
  const X = "### Join the widget window (planned 2026-12-17 by the plan role)";
  const Y = "### Stack the gadget window (planned 2026-12-20 by the plan role)";
  const plans = (planned: string[]) =>
    ["# Plans", "", "## Planned", "", ...planned, "## Objections", "", "- nothing", ""].join("\n");
  const base = plans([X, "", "**Goal.** The widget window is watched.", ""]);
  fs.writeFileSync(path.join(root, "PLANS.md"), base);
  commitIn(root, "plans with one entry");
  const wt = await ensureWorktree(root, "improve", "main");
  // The queued change: its authored commit takes the entry and leaves the placeholder.
  fs.writeFileSync(path.join(wt, "PLANS.md"), plans(["_None yet._", ""]));
  commitIn(wt, "take the only planned entry");
  // Main moves: the plan role adds an entry after X.
  fs.writeFileSync(
    path.join(root, "PLANS.md"),
    plans([X, "", "**Goal.** The widget window is watched.", "", Y, "", "**Goal.** The gadget window is stacked.", ""]),
  );
  commitIn(root, "plan role adds an entry");
  const sha = await headOf(wt, "HEAD");
  const req = { role: "improve", sha, runNumber: 1, summary: "take the entry" };

  const synced = await syncPinToMain({ root, mainBranch: "main" }, wt, req);

  const rebased = fs.readFileSync(path.join(wt, "PLANS.md"), "utf8");
  assert.equal(placeholderSections(rebased).size, 0, "the rebased tree holds no stray placeholder");
  assert.ok(rebased.includes(Y), "the plan role's entry is kept");
  assert.equal(synced.sha, await headOf(wt, "HEAD"), "the request takes the repaired head");
  assert.equal(await headOf(root, mergeRefName("improve")), synced.sha, "the pin ref moves to the repaired head");
});
