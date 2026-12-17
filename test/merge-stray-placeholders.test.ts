/** The pure half of the in-lock live-backlog repair (src/merge/merge-stray-placeholders.ts):
 * which placeholder lines the landing diff's added ranges make the repair drop, and the
 * blank-line and fence shapes it leaves behind. The merge-path behavior — the recorded shape
 * landing clean on main — lives in merge-to-main.test.ts's repair section. */
import test from "node:test";
import assert from "node:assert/strict";
import { repairStrayPlaceholders } from "../src/merge/merge-stray-placeholders.js";
import { placeholderSections } from "../src/stage/stage-backlog-checks.js";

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
