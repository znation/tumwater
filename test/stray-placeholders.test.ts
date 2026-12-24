/** Guards the live backlog against a stray empty-section placeholder: a `## ` section of
 * PLANS.md, BUGS.md or QUESTIONS.md holding both the `_None yet._` line and at least one
 * `### ` entry tells anyone steering the backlog the section is empty while it holds work.
 * The rule is the one `strayPlaceholderFinding` stages — the `placeholderSections` helper
 * of src/stage/stage-backlog-checks.ts, exported so the scan and the staging finding read
 * one rule: a fence-aware section holding the placeholder outside a fence and entries
 * counted by parseEntryDetails. The staging finding compares a change's head against its
 * base, so damage already on the base stays silent there (test/stage-check.test.ts's
 * base-exemption case pins that), and nothing read the rule repo-wide: a rebuild left
 * `_None yet._` above PLANS.md's `## Planned` entries after the steward's 2026-12-08
 * removal and no check reddened. This scan closes the gap: it reads the three live
 * backlog files and fails whenever any section holds both, so base-inherited damage
 * reddens the budgeted gate that merges the next change and main's full check. Green on
 * the tree today — the change adding this scan deletes that placeholder line, and
 * BUGS.md's and QUESTIONS.md's placeholders sit in empty sections the helper skips. It
 * reads the backlog files, never writing them, so it ranks as a scanner and joins
 * POLICY_SCANS in test/affected-tests.ts and the pin's scans list in
 * test/affected-tests.test.ts (INV-DB1). A second policy test in this file covers the
 * 2026-12-23 bug's other hole: the malformed placeholder `_None yet.` — the canonical line
 * with its closing underscore dropped — matches no placeholder rule (the section scanner
 * keeps it as content, the archive filter would move it, the scan above never sees it), so a
 * hand-written miss rides in with the suite green; malformedPlaceholderSections flags it in
 * any `## ` section, fenced blocks exempt, and the live scan reddens until the line is
 * deleted or restored to the canonical form. */
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { policyOffenderLine, reportPolicyOffenders } from "../src/build/policy-offenders.js";
import {
  MALFORMED_PLACEHOLDER_LINE,
  PLACEHOLDER_FILES,
  malformedPlaceholderSections,
  placeholderSections,
} from "../src/stage/stage-backlog-checks.js";
import { plural } from "../src/text/phrases.js";
import { fileUnder, repoRoot } from "./helpers/repo-root.js";

/** The findings for one live backlog file: every `## ` section that holds both the
 * empty-section placeholder and entries, naming the file, the section and the entry count.
 * Pure — the rule is placeholderSections' — so a test can feed it planted markdown. */
function strayPlaceholderFindings(file: string, md: string): string[] {
  return [...placeholderSections(md)].map(
    ([title, count]) =>
      `${file}'s "## ${title}" section holds ${plural(count, "entry", "entries")} and the ` +
      "empty-section placeholder _None yet._ — delete that line",
  );
}

/** The findings for one live backlog file's malformed placeholder lines: every `## ` section
 * whose body holds `_None yet.` — the canonical placeholder minus its closing underscore —
 * which no placeholder rule recognizes, so it is neither the marker nor an entry and the
 * scan above never saw it (BUGS.md, found by the plan role 2026-12-23). Pure — the rule is
 * malformedPlaceholderSections' — so a test can feed it planted markdown. */
function malformedPlaceholderFindings(file: string, md: string): string[] {
  return [...malformedPlaceholderSections(md)].map(
    ([title, count]) =>
      `${file}'s "## ${title}" section holds ${plural(count, "malformed empty-section placeholder", "malformed empty-section placeholders")} — ` +
      `${MALFORMED_PLACEHOLDER_LINE} is missing its closing underscore; delete it where the section holds ` +
      "entries, or restore the canonical _None yet._ where it holds none",
  );
}

/** Planted PLANS.md markdown: a `## Planned` section holding the placeholder and one entry
 * — the shape of the live damage this scan was built for. */
const PLANTED_ONE = [
  "## Planned",
  "",
  "_None yet._",
  "",
  "### Widget scan: watch the widget window (planned 2026-12-13 by the plan role)",
  "",
  "**Goal.** The widget window is watched.",
  "",
].join("\n");

/** The same section holding two entries: the finding names the count 2. */
const PLANTED_TWO = [
  "## Planned",
  "",
  "_None yet._",
  "",
  "### Widget scan: watch the widget window (planned 2026-12-13 by the plan role)",
  "",
  "**Goal.** The widget window is watched.",
  "",
  "### Gadget counter: count the gadget clicks (planned 2026-12-13 by the plan role)",
  "",
  "**Goal.** The gadget clicks are counted.",
  "",
].join("\n");

/** A section holding only the placeholder: empty, as the placeholder claims. */
const PLANTED_EMPTY = ["## Planned", "", "_None yet._", ""].join("\n");

/** A section holding entries and no placeholder: healthy. */
const PLANTED_CLEAN = [
  "## Planned",
  "",
  "### Widget scan: watch the widget window (planned 2026-12-13 by the plan role)",
  "",
  "**Goal.** The widget window is watched.",
  "",
].join("\n");

/** A placeholder inside a fenced code block in an entry body: quoted content, never the
 * marker (the fence-awareness the staging finding's fenced case pins). */
const PLANTED_FENCED = [
  "## Planned",
  "",
  "### Widget scan: watch the widget window (planned 2026-12-13 by the plan role)",
  "",
  "The backlog reads:",
  "",
  "```",
  "_None yet._",
  "```",
  "",
].join("\n");

/** The malformed placeholder alone in an empty section: the bug's own shape — a role's
 * hand-written completion line missing its closing underscore, in a section with no entries. */
const PLANTED_MALFORMED_EMPTY = ["## Planned", "", "_None yet.", ""].join("\n");

/** The malformed placeholder beside an entry: PLANS.md's live state when the bug was filed —
 * the line rode in as a planned entry merged, and the rule never depends on emptiness. */
const PLANTED_MALFORMED_ENTRIES = [
  "## Planned",
  "",
  "_None yet.",
  "",
  "### Widget scan: watch the widget window (planned 2026-12-13 by the plan role)",
  "",
  "**Goal.** The widget window is watched.",
  "",
].join("\n");

/** The malformed placeholder inside a fenced block in an entry body: quoted content, never
 * the marker — the fence-awareness the canonical scan's fenced case pins. */
const PLANTED_MALFORMED_FENCED = [
  "## Planned",
  "",
  "### Widget scan: watch the widget window (planned 2026-12-13 by the plan role)",
  "",
  "The backlog reads:",
  "",
  "```",
  "_None yet.",
  "```",
  "",
].join("\n");

/** The finding the one-entry fixture reports: the file, the section and the entry count. */
const ONE_OFFENDER =
  'PLANS.md\'s "## Planned" section holds 1 entry and the empty-section placeholder ' +
  "_None yet._ — delete that line";

/** The finding the two-entry fixture reports: the count names both entries. */
const TWO_OFFENDER =
  'PLANS.md\'s "## Planned" section holds 2 entries and the empty-section placeholder ' +
  "_None yet._ — delete that line";

const POLICY_TITLE = "no live backlog section holds the empty-section placeholder beside entries";

/** The malformed rule's own policy title: one scan, two rules, each finding named for what it
 * caught — a stray canonical placeholder beside entries, or a malformed placeholder anywhere. */
const MALFORMED_POLICY_TITLE = "no live backlog section holds a malformed empty-section placeholder";

/** The finding the malformed-empty fixture reports: the file, the section, the count, and the
 * repair the line needs. */
const MALFORMED_EMPTY_OFFENDER =
  'PLANS.md\'s "## Planned" section holds 1 malformed empty-section placeholder — ' +
  "_None yet. is missing its closing underscore; delete it where the section holds " +
  "entries, or restore the canonical _None yet._ where it holds none";

/** The finding the malformed-with-entries fixture reports: same rule, count still 1. */
const MALFORMED_ENTRIES_OFFENDER = MALFORMED_EMPTY_OFFENDER;

test("this scan reports each offender on a machine-readable policy-offender line", () => {
  const line = policyOffenderLine(POLICY_TITLE, ONE_OFFENDER);
  assert.ok(line.startsWith(`tumwater-policy-offender\t${POLICY_TITLE}\t`), `contracted line: ${line}`);
  assert.ok(line.endsWith(ONE_OFFENDER), `contracted line: ${line}`);
});

test(POLICY_TITLE, () => {
  const root = repoRoot(path.dirname(fileURLToPath(import.meta.url)));
  const hits: string[] = [];
  for (const file of PLACEHOLDER_FILES) {
    hits.push(...strayPlaceholderFindings(file, fileUnder(root, file)));
  }
  reportPolicyOffenders(
    POLICY_TITLE,
    hits,
    "delete the _None yet._ line from the named section — it belongs only in a section that " +
      "holds no entries",
  );
  assert.deepEqual(
    hits,
    [],
    `live backlog sections holding the empty-section placeholder beside entries (delete the ` +
      `placeholder line):\n${hits.join("\n")}`,
  );
});

test("a planted section holding the placeholder and one entry fires, naming file, section and count", () => {
  assert.deepEqual(strayPlaceholderFindings("PLANS.md", PLANTED_ONE), [ONE_OFFENDER]);
});

test("a planted section holding the placeholder and two entries names the count 2", () => {
  assert.deepEqual(strayPlaceholderFindings("PLANS.md", PLANTED_TWO), [TWO_OFFENDER]);
});

test("a section holding only the placeholder reports nothing", () => {
  assert.deepEqual(strayPlaceholderFindings("PLANS.md", PLANTED_EMPTY), []);
});

test("a section holding entries and no placeholder reports nothing", () => {
  assert.deepEqual(strayPlaceholderFindings("PLANS.md", PLANTED_CLEAN), []);
});

test("a placeholder inside a fenced code block in an entry body reports nothing", () => {
  assert.deepEqual(strayPlaceholderFindings("PLANS.md", PLANTED_FENCED), []);
});

test("the malformed placeholder alone in an empty section fires, naming file, section and count", () => {
  assert.deepEqual(malformedPlaceholderFindings("PLANS.md", PLANTED_MALFORMED_EMPTY), [
    MALFORMED_EMPTY_OFFENDER,
  ]);
});

test("the malformed placeholder beside an entry fires too — the rule never depends on emptiness", () => {
  assert.deepEqual(malformedPlaceholderFindings("PLANS.md", PLANTED_MALFORMED_ENTRIES), [
    MALFORMED_ENTRIES_OFFENDER,
  ]);
});

test("the malformed placeholder inside a fenced code block reports nothing", () => {
  assert.deepEqual(malformedPlaceholderFindings("PLANS.md", PLANTED_MALFORMED_FENCED), []);
});

test("the canonical placeholder never fires the malformed rule", () => {
  assert.deepEqual(malformedPlaceholderFindings("PLANS.md", PLANTED_EMPTY), []);
  assert.deepEqual(malformedPlaceholderFindings("PLANS.md", PLANTED_ONE), []);
  assert.deepEqual(malformedPlaceholderFindings("PLANS.md", PLANTED_FENCED), []);
});

test("this scan reports a malformed offender on a machine-readable policy-offender line", () => {
  const line = policyOffenderLine(MALFORMED_POLICY_TITLE, MALFORMED_EMPTY_OFFENDER);
  assert.ok(line.startsWith(`tumwater-policy-offender\t${MALFORMED_POLICY_TITLE}\t`), `contracted line: ${line}`);
  assert.ok(line.endsWith(MALFORMED_EMPTY_OFFENDER), `contracted line: ${line}`);
});

test(MALFORMED_POLICY_TITLE, () => {
  const root = repoRoot(path.dirname(fileURLToPath(import.meta.url)));
  const hits: string[] = [];
  for (const file of PLACEHOLDER_FILES) {
    hits.push(...malformedPlaceholderFindings(file, fileUnder(root, file)));
  }
  reportPolicyOffenders(
    MALFORMED_POLICY_TITLE,
    hits,
    "delete the line where the section holds entries, or restore it as the canonical " +
      "_None yet._ where it holds none",
  );
  assert.deepEqual(
    hits,
    [],
    `live backlog sections holding a malformed empty-section placeholder:\n${hits.join("\n")}`,
  );
});
