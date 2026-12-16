/** Guards plans/terminology.md's Glossary table against drift from the shipped glossary: the
 * design doc mirrors docs/glossary.md's Terms table, and the two drifted silently — the
 * 2026-11-08 redefinition of approved to a gate verdict reached the glossary (reviewer fix
 * 10ffb8c0b) but never the design doc, whose `approved` row still carried the retired
 * approved-wait wording, whose `update` row still predated the restart cooldown, and whose
 * merging.json row still named the `"approved"` status `MergeChangeStatus` no longer carries.
 * No generator keeps the tables equal — the design doc's prose once claimed docs/glossary.md
 * was generated from it — so this scan is the pin: it reads both files' tables and fails when
 * either drifts from the other, row for row — same term count, same order, and every meaning
 * and older-names cell byte-equal. The design doc's `Replaces` column and the glossary's
 * `Older names` column keep their own header names; only data rows are compared, never header
 * or delimiter rows. It reads the two files, never writing them, so it ranks as a scanner and
 * joins POLICY_SCANS in test/affected-tests.ts and the pin's scans list in
 * test/affected-tests.test.ts (INV-DB1). Green on the tree today: the change adding this scan
 * syncs the design doc's rows to the shipped Terms table. */
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { policyOffenderLine, reportPolicyOffenders } from "../src/build/policy-offenders.js";
import { plural } from "../src/text/phrases.js";
import { fileUnder, repoRoot } from "./helpers/repo-root.js";

/** The two tables' names as the findings carry them. */
const DESIGN_NAME = "plans/terminology.md's Glossary table";
const SHIPPED_NAME = "docs/glossary.md's Terms table";

const POLICY_TITLE = "the design doc's Glossary table matches the shipped glossary's Terms table row for row";

/** The data rows of the one markdown table in a `## ` section: the pipe-leading lines after the
 * header row and its GFM delimiter row, each row split on its pipes and its cells trimmed.
 * Throws when the section is missing, holds no table, or the table's second row is not a
 * delimiter row — a missing table is drift the scan must not pass over. */
function sectionTableRows(md: string, title: string): string[][] {
  const lines = md.split("\n");
  const start = lines.indexOf(`## ${title}`);
  assert.notEqual(start, -1, `no "## ${title}" section in the markdown`);
  const end = lines.findIndex((line, i) => i > start && line.startsWith("## "));
  const rows = lines
    .slice(start + 1, end === -1 ? lines.length : end)
    .filter((line) => line.startsWith("|"));
  const second = rows[1];
  assert.ok(second !== undefined, `the "## ${title}" section holds no table`);
  const delimiter = second.slice(1, -1).split("|").map((cell) => cell.trim());
  assert.ok(
    delimiter.length > 0 && delimiter.every((cell) => cell.length > 0 && [...cell].every((c) => "-:".includes(c))),
    `the table's second row is not a delimiter row: ${second}`,
  );
  return rows.slice(2).map((row) => row.slice(1, -1).split("|").map((cell) => cell.trim()));
}

/** The findings for one table pair: the count mismatch when the tables hold a different number
 * of terms, then a walk row for row — a term one table holds and the other lacks, terms out of
 * order, and meaning or older-names cells that differ. Pure: the real-file test feeds it the
 * two live tables and the planted cases feed it fixtures. A cell finding names the term and
 * both cells; every finding names the term it is about. */
function glossaryTableDrift(
  leftName: string,
  leftRows: readonly (readonly string[])[],
  rightName: string,
  rightRows: readonly (readonly string[])[],
): string[] {
  const hits: string[] = [];
  if (leftRows.length !== rightRows.length) {
    hits.push(
      `${leftName} holds ${plural(leftRows.length, "term")} and ${rightName} holds ` +
        `${plural(rightRows.length, "term")} — both tables must hold the same terms in the same order`,
    );
  }
  for (let i = 0; i < Math.max(leftRows.length, rightRows.length); i++) {
    const left = leftRows[i];
    const right = rightRows[i];
    if (left === undefined || right === undefined) {
      const row = left ?? right;
      assert.ok(row !== undefined, "the walk reaches a position both tables lack");
      const inName = left === undefined ? rightName : leftName;
      const missingFrom = left === undefined ? leftName : rightName;
      hits.push(`term "${row[0]}" is in ${inName} but missing from ${missingFrom} — add its row`);
      continue;
    }
    if (left.length !== right.length) {
      hits.push(
        `term "${left[0]}": ${leftName} holds ${left.length} cells and ${rightName} holds ` +
          `${right.length} — every row holds the term, meaning and older-names cells`,
      );
      continue;
    }
    if (left[0] !== right[0]) {
      hits.push(
        `row ${i + 1}: ${leftName} has "${left[0]}" and ${rightName} has "${right[0]}" — ` +
          "the two tables must hold the same terms in the same order",
      );
      continue;
    }
    if (left[1] !== right[1]) {
      hits.push(
        `term "${left[0]}": the meaning cell differs — ${leftName} says "${left[1]}" and ` +
          `${rightName} says "${right[1]}"`,
      );
    }
    if (left[2] !== right[2]) {
      hits.push(
        `term "${left[0]}": the older-names cell differs — ${leftName} says "${left[2]}" and ` +
          `${rightName} says "${right[2]}"`,
      );
    }
  }
  return hits;
}

/** The healthy fixture pair: two terms whose cells are equal row for row. */
const TEAM: readonly string[] = ["team", "All the roles running on a project, together.", "fleet"];
const RUN: readonly string[] = ["run", "One pass of a role.", "tick"];
const BASE: readonly (readonly string[])[] = [TEAM, RUN];

test("this scan reports each offender on a machine-readable policy-offender line", () => {
  const line = policyOffenderLine(POLICY_TITLE, `term "run" is in ${SHIPPED_NAME} but missing from ${DESIGN_NAME}`);
  assert.ok(line.startsWith(`tumwater-policy-offender\t${POLICY_TITLE}\t`), `contracted line: ${line}`);
  assert.ok(line.endsWith("but missing from plans/terminology.md's Glossary table"), `contracted line: ${line}`);
});

test(POLICY_TITLE, () => {
  const root = repoRoot(path.dirname(fileURLToPath(import.meta.url)));
  const design = sectionTableRows(fileUnder(root, "plans/terminology.md"), "Glossary");
  const shipped = sectionTableRows(fileUnder(root, "docs/glossary.md"), "Terms");
  const hits = glossaryTableDrift(DESIGN_NAME, design, SHIPPED_NAME, shipped);
  reportPolicyOffenders(
    POLICY_TITLE,
    hits,
    "sync the two tables: plans/terminology.md's Glossary and docs/glossary.md's Terms must " +
      "hold the same terms in the same order with matching meaning and older-names cells",
  );
  assert.deepEqual(
    hits,
    [],
    `the design doc's Glossary table drifted from docs/glossary.md's Terms table (sync the ` +
      `design doc's data rows to the glossary's terms table):\n${hits.join("\n")}`,
  );
});

test("a changed meaning cell fires, naming the term and both cells", () => {
  const hits = glossaryTableDrift(
    DESIGN_NAME,
    BASE,
    SHIPPED_NAME,
    [TEAM, ["run", "One pass of a role, run twice.", "tick"]],
  );
  assert.deepEqual(hits, [
    `term "run": the meaning cell differs — ${DESIGN_NAME} says "One pass of a role." and ` +
      `${SHIPPED_NAME} says "One pass of a role, run twice."`,
  ]);
});

test("a dropped row fires, naming the missing term and both tables' counts", () => {
  const hits = glossaryTableDrift(DESIGN_NAME, [TEAM], SHIPPED_NAME, BASE);
  assert.deepEqual(hits, [
    `${DESIGN_NAME} holds 1 term and ${SHIPPED_NAME} holds 2 terms — both tables must hold the ` +
      "same terms in the same order",
    `term "run" is in ${SHIPPED_NAME} but missing from ${DESIGN_NAME} — add its row`,
  ]);
});

test("a reordered row fires, naming the terms the two tables hold at each position", () => {
  const hits = glossaryTableDrift(DESIGN_NAME, [RUN, TEAM], SHIPPED_NAME, BASE);
  assert.deepEqual(hits, [
    `row 1: ${DESIGN_NAME} has "run" and ${SHIPPED_NAME} has "team" — the two tables must hold ` +
      "the same terms in the same order",
    `row 2: ${DESIGN_NAME} has "team" and ${SHIPPED_NAME} has "run" — the two tables must hold ` +
      "the same terms in the same order",
  ]);
});

test("a differing older-names cell fires, naming the term and both cells", () => {
  const hits = glossaryTableDrift(
    DESIGN_NAME,
    [TEAM, ["run", "One pass of a role.", "cycle"]],
    SHIPPED_NAME,
    BASE,
  );
  assert.deepEqual(hits, [
    `term "run": the older-names cell differs — ${DESIGN_NAME} says "cycle" and ` +
      `${SHIPPED_NAME} says "tick"`,
  ]);
});

test("two tables equal row for row report nothing", () => {
  assert.deepEqual(glossaryTableDrift(DESIGN_NAME, BASE, SHIPPED_NAME, [...BASE]), []);
});

test("the section reader takes the data rows after the header and its delimiter row", () => {
  const md = [
    "## Terms",
    "",
    "| Term | Meaning | Older names |",
    "| --- | --- | --- |",
    "| team | All the roles running on a project, together. | fleet |",
    "",
  ].join("\n");
  assert.deepEqual(sectionTableRows(md, "Terms"), [TEAM]);
});

test("a section holding no table fails the scan instead of passing over it", () => {
  assert.throws(() => sectionTableRows("## Terms\n\nProse only.\n", "Terms"), /holds no table/);
});
