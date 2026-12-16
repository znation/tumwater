/** Guards the finished archives against a within-file duplicate `### ` heading: one archive
 * section holding the same heading key twice. The 2026-12-15 stale-base merges (9a7a3d55,
 * adf1e310f and the older re-adds) replayed archive records onto main's tip, and 12 heading
 * keys ended up held twice across PLANS-DONE.md and BUGS-FIXED.md. The merge lock's repair
 * (dropReaddedArchiveCopies, INV-DJ1) drops a replayed copy at merge time — it compares the
 * rebased tree against main's tip — but it cannot retire a copy already on main, and the
 * doctor's `main diff rules` row warns for 24 h and then goes quiet. This scan reads the two
 * finished archives (FINISHED_ARCHIVES) and fails whenever one holds a `### ` heading key more
 * than once, keyed by the whitespace-collapsed entry title — the identity the shared
 * actionableEntryRanges walk and dropReaddedArchiveCopies' headingKeyCounts use — so the next
 * re-add, from a path the merge-lock repair does not cover, reddens the gate that merges it.
 * Fence-aware through the shared walk: a heading inside a code block is quoted content, never
 * structure. The 12 copies this scan was filed against are dropped on main by the bugfix role
 * (2026-12-15); the scan is green on the tree today and needs no exemption list. It reads the
 * archive files, never writing them, so it ranks as a scanner and joins POLICY_SCANS in
 * test/affected-tests.ts and the pin's scans list in test/affected-tests.test.ts (INV-DB1). */
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { policyOffenderLine, reportPolicyOffenders } from "../src/build/policy-offenders.js";
import { FINISHED_ARCHIVES } from "../src/backlog/backlog-md.js";
import { actionableEntryRanges } from "../src/backlog/backlog-index-data.js";
import { collapseWhitespace, truncate } from "../src/text/text.js";
import { fileUnder, repoRoot } from "./helpers/repo-root.js";

/** The heading keys one archive file's finished section holds, in first-appearance order: the
 * whitespace-collapsed entry title (the identity `dropReaddedArchiveCopies` drops with) to the
 * 1-based line of every copy. Pure, so a test can feed it planted markdown. */
function headingKeyLines(md: string, section: string): Map<string, number[]> {
  const byKey = new Map<string, number[]>();
  for (const e of actionableEntryRanges(md, section)) {
    const key = collapseWhitespace(e.title);
    const lines = byKey.get(key);
    if (lines === undefined) byKey.set(key, [e.start]);
    else lines.push(e.start);
  }
  return byKey;
}

/** The findings for one archive file: every heading key its finished section holds more than
 * once, naming the file, the section, the key (truncated to 120 code points) and the line of
 * each copy. Pure, so a test can feed it planted markdown. */
function duplicateHeadingFindings(md: string, file: string, section: string): string[] {
  const hits: string[] = [];
  for (const [key, lines] of headingKeyLines(md, section)) {
    if (lines.length < 2) continue;
    hits.push(
      `${file} "## ${section}" holds the heading key "${truncate(key, 120)}" ` +
        `${lines.length} times (lines ${lines.join(", ")})`,
    );
  }
  return hits;
}

/** Planted archive markdown: one `## Done` section holding the same `### ` heading key twice —
 * the shape the stale-base merges left on main. */
const PLANTED_ARCHIVE = [
  "## Done",
  "",
  "### Widget watch: the window is watched (planned 2026-12-13 by the plan role) — done 2026-12-13 by the feature role",
  "",
  "**Goal.** The widget window is watched.",
  "",
  "### Widget watch: the window is watched (planned 2026-12-13 by the plan role) — done 2026-12-13 by the feature role",
  "",
  "**Goal.** The widget window is watched.",
  "",
].join("\n");

/** The same archive with the second copy quoted inside a fenced block: fence syntax, never
 * structure, so the walk sees one entry and reports nothing. */
const PLANTED_FENCED = [
  "## Done",
  "",
  "### Widget watch: the window is watched (planned 2026-12-13 by the plan role) — done 2026-12-13 by the feature role",
  "",
  "~~~~",
  "### Widget watch: the window is watched (planned 2026-12-13 by the plan role) — done 2026-12-13 by the feature role",
  "~~~~",
  "",
].join("\n");

/** An archive section with one entry: the clean shape. */
const PLANTED_CLEAN = [
  "## Done",
  "",
  "### Widget watch: the window is watched (planned 2026-12-13 by the plan role) — done 2026-12-13 by the feature role",
  "",
  "**Goal.** The widget window is watched.",
  "",
].join("\n");

/** An empty `## Done`: the skeleton placeholder, no entries. */
const PLANTED_EMPTY = ["## Done", "", "_None yet._", ""].join("\n");

/** The finding the planted duplicate reports: the file, the section, the key it holds twice and
 * the line of each copy. */
const DUPLICATE_OFFENDER =
  'PLANS-DONE.md "## Done" holds the heading key "Widget watch: the window is watched ' +
  '(planned 2026-12-13 by the plan role) — done 2026-12-13 by the feature role" 2 times (lines 3, 7)';

const POLICY_TITLE = "no finished archive holds one `### ` heading key more than once";

test("this scan reports each offender on a machine-readable policy-offender line", () => {
  const line = policyOffenderLine(POLICY_TITLE, DUPLICATE_OFFENDER);
  assert.ok(line.startsWith(`tumwater-policy-offender\t${POLICY_TITLE}\t`), `contracted line: ${line}`);
  assert.ok(line.endsWith(DUPLICATE_OFFENDER), `contracted line: ${line}`);
});

test(POLICY_TITLE, () => {
  const root = repoRoot(path.dirname(fileURLToPath(import.meta.url)));
  const hits: string[] = [];
  for (const spec of FINISHED_ARCHIVES) {
    hits.push(...duplicateHeadingFindings(fileUnder(root, spec.archive), spec.archive, spec.section));
  }
  reportPolicyOffenders(
    POLICY_TITLE,
    hits,
    "delete one copy or retitle the repeat so each ### heading key appears once in the " +
      "archive's section",
  );
  assert.deepEqual(
    hits,
    [],
    `finished archives holding one heading key twice (drop the replayed copy, keep the record\n` +
      `that best represents the entry):\n${hits.join("\n")}`,
  );
});

test("a finished archive holding one `### ` heading key twice fires, naming the file, the key and both lines", () => {
  assert.deepEqual(duplicateHeadingFindings(PLANTED_ARCHIVE, "PLANS-DONE.md", "Done"), [DUPLICATE_OFFENDER]);
});

test("an archive whose headings are all distinct fires nothing", () => {
  assert.deepEqual(duplicateHeadingFindings(PLANTED_CLEAN, "PLANS-DONE.md", "Done"), []);
});

test("a heading quoted inside a fenced block fires nothing", () => {
  assert.deepEqual(duplicateHeadingFindings(PLANTED_FENCED, "PLANS-DONE.md", "Done"), []);
});

test("an empty `## Done` reports nothing", () => {
  assert.deepEqual(duplicateHeadingFindings(PLANTED_EMPTY, "PLANS-DONE.md", "Done"), []);
});
