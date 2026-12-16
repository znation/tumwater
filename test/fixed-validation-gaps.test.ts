/** Guards the live tree's newest Fixed records against the validation-gap convention: every
 * record the doctor's validation-gaps check selects — fixedRecordsToCheck, the newest ten
 * non-retired Fixed records across BUGS.md's `## Fixed` and BUGS-FIXED.md — must carry a
 * `**Validation gap:**` line whose tag is in the closed vocabulary. The 2026-12-16 incident:
 * a Fixed record archived without the line left the doctor's `validation gaps` row warning
 * every run, and a warn is operator signal by design — nothing on main reddened, and the
 * standing warn stayed until a role happened to settle it. This scan reads the same selection
 * through the same fence-aware reader (validationGapTag) the doctor's classification uses, so
 * it cannot disagree with the check it mirrors, and fails whenever a record carries no line
 * or one outside VALIDATION_GAP_TAGS. The doctor's informational `unclear-invariant`-without-
 * a-pinned-section class stays the doctor's alone — the check's own docs call it spurious-
 * prone, so the gate must not fail on it. Green once the incident's record carries its line.
 * It reads the backlog files, never writing them, so it ranks as a scanner and joins
 * POLICY_SCANS in test/affected-tests.ts and the pin's scans list in test/affected-tests.test.ts
 * (INV-DB1). */
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { policyOffenderLine, reportPolicyOffenders } from "../src/build/policy-offenders.js";
import { fixedRecordsToCheck } from "../src/doctor/doctor-backlog.js";
import { validationGapTag, type BacklogEntry } from "../src/backlog/backlog-md.js";
import { VALIDATION_GAP_TAGS } from "../src/roles/role-guidance.js";
import { truncate } from "../src/text/text.js";
import { repoRoot } from "./helpers/repo-root.js";

/** The validation-gap suspects among the given Fixed records: each record whose body carries
 * no `**Validation gap:**` line, or one the closed vocabulary does not know, named by its
 * title (truncated to the citation bound the archive-heading scan uses). Pure, so a test can
 * feed it planted records. */
function validationGapFindings(records: readonly BacklogEntry[]): string[] {
  const hits: string[] = [];
  for (const { title, body } of records) {
    const tag = validationGapTag(body);
    if (tag === null) hits.push(`record "${truncate(title, 120)}" carries no **Validation gap:** line`);
    else if (!VALIDATION_GAP_TAGS.includes(tag)) {
      hits.push(`record "${truncate(title, 120)}" names unrecognized Validation gap tag "${tag}"`);
    }
  }
  return hits;
}

/** A record that carries the line with a known tag: the clean shape. */
const PLANTED_TAGGED: BacklogEntry = {
  title: "Tagged record",
  body: "**Fix:** settled.\n\n**Validation gap:** none — said plainly.\n",
};

/** A record that ends with its Fix paragraph and no line: the incident's shape. */
const PLANTED_UNTAGGED: BacklogEntry = {
  title: "Untagged record",
  body: "**Fix:** settled.\n",
};

/** A record whose line names a tag the closed vocabulary does not know. */
const PLANTED_TYPO: BacklogEntry = {
  title: "Typo record",
  body: "**Fix:** settled.\n\n**Validation gap:** no-reprod — a typo.\n",
};

/** A record whose only line sits inside a fenced block: quoted content, never a trace. */
const PLANTED_FENCED: BacklogEntry = {
  title: "Fenced record",
  body: "**Fix:** settled.\n\n```\n**Validation gap:** none — quoted\n```\n",
};

const POLICY_TITLE = "no newest Fixed record lacks a known Validation gap tag";

const MISSING_OFFENDER = 'record "Untagged record" carries no **Validation gap:** line';

test("this scan reports each offender on a machine-readable policy-offender line", () => {
  const line = policyOffenderLine(POLICY_TITLE, MISSING_OFFENDER);
  assert.ok(line.startsWith(`tumwater-policy-offender\t${POLICY_TITLE}\t`), `contracted line: ${line}`);
  assert.ok(line.endsWith(MISSING_OFFENDER), `contracted line: ${line}`);
});

test("the findings name a record with no line, one with an unknown tag, and a fenced quote", () => {
  const hits = validationGapFindings([PLANTED_TAGGED, PLANTED_UNTAGGED, PLANTED_TYPO, PLANTED_FENCED]);
  assert.deepEqual(hits, [
    MISSING_OFFENDER,
    'record "Typo record" names unrecognized Validation gap tag "no-reprod"',
    'record "Fenced record" carries no **Validation gap:** line',
  ]);
});

test(POLICY_TITLE, () => {
  const root = repoRoot(path.dirname(fileURLToPath(import.meta.url)));
  const hits = validationGapFindings(fixedRecordsToCheck(root));
  reportPolicyOffenders(
    POLICY_TITLE,
    hits,
    "write the record's one **Validation gap:** line with a tag from the closed vocabulary " +
      `(${VALIDATION_GAP_TAGS.join(", ")})`,
  );
  assert.deepEqual(
    hits,
    [],
    `newest Fixed records missing a known Validation gap tag (write the record's line; see\n` +
      `plans/repair-traces.md):\n${hits.join("\n")}`,
  );
});
