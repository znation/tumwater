/** Guards live BUGS.md `## Open` against duplicate groups: two or more open bugs sharing one
 * entry key (stamp-removed, whitespace-collapsed, lowercased title) or one series part label.
 * The claim queue reads BUGS.md `## Open` by the same identity it reads PLANS.md `## Planned`
 * (roleSection maps every bugfix instance to that section, and the group's eligible list walks
 * it through actionableEntryRangesFor and entryKey), so a twin there lands green and stays for
 * a role to retire by hand: a part-label twin carries two distinct claim keys no instance's
 * hold ties together, so two bugfix instances can claim and build the same fix at once, and a
 * same-key twin's second copy is offered again the moment the first is archived. Staging's
 * duplicatePlanFinding and the write door's same-title rule read PLANS.md only, the write
 * door's BUGS arm runs the archive-comparison findings only, and the scan family's live-vs-live
 * read covered PLANS.md `## Planned` only until this scan. It makes the gate the detector for
 * the bugs corner too: any tree whose `## Open` holds a duplicate group fails, so a twin
 * reddens the gate that merges it within the hour. The findings function calls the exported
 * duplicateOpenBugEntries (src/backlog/backlog-structure.ts) — the bugs-side twin of the plan
 * prompt's own finder — so the gate and the claim queue group by the one identity, fence-aware
 * through the same section walk: a `### ` line quoted inside a fenced block is body text, never
 * an entry. The live assertion reads BUGS.md through repoRoot/fileUnder
 * (test/helpers/repo-root.ts) and fails on any group, each offender naming the file, the
 * section, the shared key and every copy's heading text. It reads the tree, never writing it,
 * so it ranks as a scanner and joins POLICY_SCANS in test/affected-tests.ts and the pin's scans
 * list in test/affected-tests.test.ts (INV-DB1). */
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { policyOffenderLine, reportPolicyOffenders } from "../src/build/policy-offenders.js";
import { duplicateOpenBugEntries } from "../src/backlog/backlog-structure.js";
import { truncate } from "../src/text/text.js";
import { fileUnder, repoRoot } from "./helpers/repo-root.js";

const POLICY_TITLE = "no two `## Open` bugs share one entry key or series part label";

/** The findings for one BUGS.md markdown: every duplicate group it holds, naming the file, the
 * section, the shared key (truncated to 120 code points) and every copy's heading text
 * (likewise truncated). A part key joins series and part with NUL (partKey, src/backlog/
 * backlog-parts.ts); the line shows it as " part " so the offender stays printable. Pure, so a
 * test can feed it planted markdown. */
function bugDuplicateFindings(md: string, file: string): string[] {
  const hits: string[] = [];
  for (const g of duplicateOpenBugEntries(md)) {
    const key = truncate(g.key.replaceAll("\u0000", " part "), 120);
    const titles = g.titles.map((t) => `"${truncate(t, 120)}"`).join(", ");
    hits.push(`${file} "## Open" holds ${g.titles.length} entries sharing "${key}": ${titles}`);
  }
  return hits;
}

/** Planted BUGS.md markdown: one `## Open` holding the same heading twice under two found-by
 * stamps — the stale-base twin, the same bug filed twice by two roles on stale bases. */
const PLANTED_STALE_TWIN = [
  "# Bugs",
  "",
  "## Open",
  "",
  "### Widget watch: the window is watched (found by the qa role 2026-12-15)",
  "",
  "**Symptom.** The widget window is not watched.",
  "",
  "### Widget watch: the window is watched (found by the ci role 2026-12-16)",
  "",
  "**Symptom.** The widget window is not watched.",
  "",
  "## Fixed",
  "",
  "## Verified",
  "",
].join("\n");

/** The same doc with the second copy quoted inside a fenced block: fence syntax, never
 * structure, so the walk sees one entry and reports nothing. */
const PLANTED_FENCED = [
  "# Bugs",
  "",
  "## Open",
  "",
  "### Widget watch: the window is watched (found by the qa role 2026-12-15)",
  "",
  "The filing reads:",
  "",
  "```",
  "### Widget watch: the window is watched (found by the ci role 2026-12-16)",
  "```",
  "",
  "## Fixed",
  "",
  "## Verified",
  "",
].join("\n");

/** Two entries sharing one series part label under different titles — the split-while-unmerged
 * shape two bugfix branches land when the first split is unmerged. */
const PLANTED_PART_LABEL = [
  "# Bugs",
  "",
  "## Open",
  "",
  "### Widget scan, part 2m/3: the window (found by the qa role 2026-12-15)",
  "",
  "**Symptom.** The widget window is not watched.",
  "",
  "### Widget scan, part 2m/3: the panel (found by the ci role 2026-12-16)",
  "",
  "**Symptom.** The widget panel is not scanned.",
  "",
  "## Fixed",
  "",
  "## Verified",
  "",
].join("\n");

/** Two entries whose wording drifted apart: they share neither entry key nor part label, so no
 * duplicate group forms and the scan passes on them. */
const PLANTED_DRIFTED = [
  "# Bugs",
  "",
  "## Open",
  "",
  "### Widget watch: the window is watched (found by the qa role 2026-12-15)",
  "",
  "**Symptom.** The widget window is not watched.",
  "",
  "### Watch the widget window (found by the ci role 2026-12-16)",
  "",
  "**Symptom.** The widget window is not watched.",
  "",
  "## Fixed",
  "",
  "## Verified",
  "",
].join("\n");

/** BUGS.md markdown holding two distinct open bugs: the clean shape. */
const PLANTED_CLEAN = [
  "# Bugs",
  "",
  "## Open",
  "",
  "### Widget watch: the window is watched (found by the qa role 2026-12-15)",
  "",
  "**Symptom.** The widget window is not watched.",
  "",
  "### Widget scan: the panel is scanned (found by the ci role 2026-12-16)",
  "",
  "**Symptom.** The widget panel is not scanned.",
  "",
  "## Fixed",
  "",
  "## Verified",
  "",
].join("\n");

/** An entry under `## Fixed` (and one under `## Verified`) whose title matches the single open
 * entry: the finished sections are not the scan's, so nothing groups and the scan passes. */
const PLANTED_FIXED_TWIN = [
  "# Bugs",
  "",
  "## Open",
  "",
  "### Widget watch: the window is watched (found by the qa role 2026-12-15)",
  "",
  "**Symptom.** The widget window is not watched.",
  "",
  "## Fixed",
  "",
  "### Widget watch: the window is watched (found by the qa role 2026-12-10)",
  "",
  "**Symptom.** The widget window is not watched.",
  "",
  "## Verified",
  "",
  "### Widget watch: the window is watched (found by the qa role 2026-12-09)",
  "",
  "**Symptom.** The widget window is not watched.",
  "",
].join("\n");

/** The live BUGS.md shape: an empty `## Open` holding no entries, so no group can form. A
 * placeholder or note line, had the section carried one, is body text and fires nothing too. */
const PLANTED_EMPTY = [
  "# Bugs",
  "",
  "## Open",
  "",
  "## Fixed",
  "",
  "## Verified",
  "",
].join("\n");

/** The finding the stale-base twin reports: the file, the section, the shared entry key and
 * both copies' heading texts. */
const TWIN_OFFENDER =
  'BUGS.md "## Open" holds 2 entries sharing "widget watch: the window is watched": ' +
  '"Widget watch: the window is watched (found by the qa role 2026-12-15)", ' +
  '"Widget watch: the window is watched (found by the ci role 2026-12-16)"';

/** The finding the part-label pair reports: the same shape, keyed by the part label
 * ("widget scan" + NUL + "2m", shown as "widget scan part 2m"). */
const PART_OFFENDER =
  'BUGS.md "## Open" holds 2 entries sharing "widget scan part 2m": ' +
  '"Widget scan, part 2m/3: the window (found by the qa role 2026-12-15)", ' +
  '"Widget scan, part 2m/3: the panel (found by the ci role 2026-12-16)"';

test("this scan reports each offender on a machine-readable policy-offender line", () => {
  const line = policyOffenderLine(POLICY_TITLE, TWIN_OFFENDER);
  assert.ok(line.startsWith(`tumwater-policy-offender\t${POLICY_TITLE}\t`), `contracted line: ${line}`);
  assert.ok(line.endsWith(TWIN_OFFENDER), `contracted line: ${line}`);
});

test(POLICY_TITLE, () => {
  const root = repoRoot(path.dirname(fileURLToPath(import.meta.url)));
  const hits = bugDuplicateFindings(fileUnder(root, "BUGS.md"), "BUGS.md");
  reportPolicyOffenders(
    POLICY_TITLE,
    hits,
    "retire the extra copies (or retitle them) so no entry key or series part label is " +
      "held twice in BUGS.md's ## Open section",
  );
  assert.deepEqual(
    hits,
    [],
    "BUGS.md ## Open holds duplicate entries (the bugfix role retires every extra copy, " +
      `keeping the file-order survivor):\n${hits.join("\n")}`,
  );
});

test("two ## Open bugs sharing one stamp-removed title fire, naming the file, the section, the shared key and both copies' heading texts", () => {
  assert.deepEqual(bugDuplicateFindings(PLANTED_STALE_TWIN, "BUGS.md"), [TWIN_OFFENDER]);
});

test("two ## Open bugs sharing one series part label under different titles fire, keyed by the part label", () => {
  assert.deepEqual(bugDuplicateFindings(PLANTED_PART_LABEL, "BUGS.md"), [PART_OFFENDER]);
});

test("distinct ## Open bugs fire nothing", () => {
  assert.deepEqual(bugDuplicateFindings(PLANTED_CLEAN, "BUGS.md"), []);
});

test("a duplicate heading quoted inside a fenced block fires nothing", () => {
  assert.deepEqual(bugDuplicateFindings(PLANTED_FENCED, "BUGS.md"), []);
});

test("an entry under ## Fixed or ## Verified sharing the open entry's key fires nothing", () => {
  assert.deepEqual(bugDuplicateFindings(PLANTED_FIXED_TWIN, "BUGS.md"), []);
});

test("an empty ## Open section reports nothing", () => {
  assert.deepEqual(bugDuplicateFindings(PLANTED_EMPTY, "BUGS.md"), []);
});

test("the scan's groups are duplicateOpenBugEntries' groups exactly", () => {
  // The stale-base twin is a pair the finder groups; the drifted pair shares neither identity
  // and stays ungrouped. The findings cover exactly the groups the one function returns — a
  // pair it groups, the scan fails on; a pair it does not group, the scan passes — so no third
  // identity can drift in.
  assert.equal(duplicateOpenBugEntries(PLANTED_STALE_TWIN).length, 1);
  assert.equal(bugDuplicateFindings(PLANTED_STALE_TWIN, "BUGS.md").length, 1);
  assert.equal(duplicateOpenBugEntries(PLANTED_DRIFTED).length, 0);
  assert.deepEqual(bugDuplicateFindings(PLANTED_DRIFTED, "BUGS.md"), []);
});
