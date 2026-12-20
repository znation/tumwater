/** Guards live PLANS.md `## Planned` against duplicate groups: two or more entries sharing one
 * entry key (stamp-removed, whitespace-collapsed, lowercased title) or one series part label,
 * both live (neither archived). The 2026-12-15 incident's twin shape: a plan run rebuilt
 * PLANS.md from a newer tip than its git base, the commit re-added a heading main already held,
 * the merge kept both copies, and no gate read live headings — main stayed green while the
 * claim queue offered the same entry twice and two feature runs could both build the same file.
 * The only detector was the plan prompt's duplicate block (renderDuplicatePlansBlock), which
 * fires on the next plan run; the staging check compares a run's head against main at staging
 * time, so a stale-base rebuild passes staging and re-adds the heading at merge time, and the
 * in-lock repair covers the archives only. This scan makes the gate the detector: it reads the
 * live tree's PLANS.md and fails on any group, so a twin reddens the gate that merges it within
 * the hour instead of waiting for a plan run to notice. The findings function calls the
 * exported duplicatePlannedEntries (src/backlog/backlog-structure.ts) — the plan prompt's own
 * finder — so the gate and the prompt's duplicate block group and retire by the one identity,
 * fence-aware through the same section walk: a `### ` line quoted inside a fenced block is body
 * text, never an entry. The live assertion reads PLANS.md through repoRoot/fileUnder
 * (test/helpers/repo-root.ts) and fails on any group, each offender naming the file, the
 * section, the shared key and every copy's heading text. It reads the tree, never writing it,
 * so it ranks as a scanner and joins POLICY_SCANS in test/affected-tests.ts and the pin's scans
 * list in test/affected-tests.test.ts (INV-DB1). */
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { policyOffenderLine, reportPolicyOffenders } from "../src/build/policy-offenders.js";
import { duplicatePlannedEntries } from "../src/backlog/backlog-structure.js";
import { truncate } from "../src/text/text.js";
import { fileUnder, repoRoot } from "./helpers/repo-root.js";

const POLICY_TITLE = "no two `## Planned` entries share one entry key or series part label";

/** The findings for one PLANS.md markdown: every duplicate group it holds, naming the file, the
 * section, the shared key (truncated to 120 code points) and every copy's heading text
 * (likewise truncated). A part key joins series and part with NUL (partKey, src/backlog/
 * backlog-parts.ts); the line shows it as " part " so the offender stays printable. Pure, so a
 * test can feed it planted markdown. */
function plannedDuplicateFindings(md: string, file: string): string[] {
  const hits: string[] = [];
  for (const g of duplicatePlannedEntries(md)) {
    const key = truncate(g.key.replaceAll("\u0000", " part "), 120);
    const titles = g.titles.map((t) => `"${truncate(t, 120)}"`).join(", ");
    hits.push(`${file} "## Planned" holds ${g.titles.length} entries sharing "${key}": ${titles}`);
  }
  return hits;
}

/** Planted PLANS.md markdown: one `## Planned` holding the same heading twice under two stamps —
 * the stale-base twin, the same work filed twice by a rebuild from a newer tip. */
const PLANTED_STALE_TWIN = [
  "## Planned",
  "",
  "### Widget watch: the window is watched (planned 2026-12-15 by the plan role)",
  "",
  "**Goal.** The widget window is watched.",
  "",
  "### Widget watch: the window is watched (planned 2026-12-16 by the plan role)",
  "",
  "**Goal.** The widget window is watched.",
  "",
  "## Done",
  "",
  "_None yet._",
  "",
].join("\n");

/** The same stale-base twin shape with the large entry's stamps holding a nested paren: the
 * stamp quotes a group of its own, so the flat `[^)]*` pattern left the stamps in the keys and
 * the date-drifted pair grouped as none — the nesting-aware strip keys the copies together
 * and the scan fires on them. */
const PLANTED_NESTED_TWIN = [
  "## Planned",
  "",
  "### Widget watch: the window is watched (planned 2026-12-15 by the plan role; groups (the 11-03 shape) all)",
  "",
  "**Goal.** The widget window is watched.",
  "",
  "### Widget watch: the window is watched (planned 2026-12-16 by the plan role; groups (the 11-03 shape) all)",
  "",
  "**Goal.** The widget window is watched.",
  "",
  "## Done",
  "",
  "_None yet._",
  "",
].join("\n");

/** The same doc with the second copy quoted inside a fenced block: fence syntax, never
 * structure, so the walk sees one entry and reports nothing. */
const PLANTED_FENCED = [
  "## Planned",
  "",
  "### Widget watch: the window is watched (planned 2026-12-15 by the plan role)",
  "",
  "The backlog reads:",
  "",
  "```",
  "### Widget watch: the window is watched (planned 2026-12-16 by the plan role)",
  "```",
  "",
  "## Done",
  "",
  "_None yet._",
  "",
].join("\n");

/** Two entries sharing one series part label under different titles — the split-while-unmerged
 * shape two plan runs land when the first split is unmerged. */
const PLANTED_PART_LABEL = [
  "## Planned",
  "",
  "### Widget scan, part 2m/3: the window (planned 2026-12-15 by the plan role)",
  "",
  "**Goal.** The widget window is watched.",
  "",
  "### Widget scan, part 2m/3: the panel (planned 2026-12-16 by the plan role)",
  "",
  "**Goal.** The widget panel is scanned.",
  "",
  "## Done",
  "",
  "_None yet._",
  "",
].join("\n");

/** Two entries whose wording drifted apart: they share neither entry key nor part label, so the
 * plan prompt's duplicate block does not group them and the scan passes on them. */
const PLANTED_DRIFTED = [
  "## Planned",
  "",
  "### Widget watch: the window is watched (planned 2026-12-15 by the plan role)",
  "",
  "**Goal.** The widget window is watched.",
  "",
  "### Watch the widget window (planned 2026-12-16 by the plan role)",
  "",
  "**Goal.** The widget window is watched.",
  "",
  "## Done",
  "",
  "_None yet._",
  "",
].join("\n");

/** PLANS.md markdown holding two distinct entries: the clean shape. */
const PLANTED_CLEAN = [
  "## Planned",
  "",
  "### Widget watch: the window is watched (planned 2026-12-15 by the plan role)",
  "",
  "**Goal.** The widget window is watched.",
  "",
  "### Widget scan: the panel is scanned (planned 2026-12-16 by the plan role)",
  "",
  "**Goal.** The widget panel is scanned.",
  "",
  "## Done",
  "",
  "_None yet._",
  "",
].join("\n");

/** An empty `## Planned` holding the placeholder: the skeleton shape, no entries. */
const PLANTED_EMPTY = [
  "## Planned",
  "",
  "_None yet._",
  "",
  "## Done",
  "",
  "_None yet._",
  "",
].join("\n");

/** The finding the stale-base twin reports: the file, the section, the shared entry key and
 * both copies' heading texts. */
const TWIN_OFFENDER =
  'PLANS.md "## Planned" holds 2 entries sharing "widget watch: the window is watched": ' +
  '"Widget watch: the window is watched (planned 2026-12-15 by the plan role)", ' +
  '"Widget watch: the window is watched (planned 2026-12-16 by the plan role)"';

/** The finding the part-label pair reports: the same shape, keyed by the part label
 * ("widget scan" + NUL + "2m", shown as "widget scan part 2m"). */
const PART_OFFENDER =
  'PLANS.md "## Planned" holds 2 entries sharing "widget scan part 2m": ' +
  '"Widget scan, part 2m/3: the window (planned 2026-12-15 by the plan role)", ' +
  '"Widget scan, part 2m/3: the panel (planned 2026-12-16 by the plan role)"';

test("this scan reports each offender on a machine-readable policy-offender line", () => {
  const line = policyOffenderLine(POLICY_TITLE, TWIN_OFFENDER);
  assert.ok(line.startsWith(`tumwater-policy-offender\t${POLICY_TITLE}\t`), `contracted line: ${line}`);
  assert.ok(line.endsWith(TWIN_OFFENDER), `contracted line: ${line}`);
});

test(POLICY_TITLE, () => {
  const root = repoRoot(path.dirname(fileURLToPath(import.meta.url)));
  const hits = plannedDuplicateFindings(fileUnder(root, "PLANS.md"), "PLANS.md");
  reportPolicyOffenders(
    POLICY_TITLE,
    hits,
    "retire the extra copies (or retitle them) so no entry key or series part label is " +
      "held twice in PLANS.md's ## Planned section",
  );
  assert.deepEqual(
    hits,
    [],
    "PLANS.md ## Planned holds duplicate entries (the plan role retires every extra copy, " +
      `keeping the file-order survivor):\n${hits.join("\n")}`,
  );
});

test("two ## Planned entries sharing one stamp-removed title fire, naming the file, the section, the shared key and both copies' heading texts", () => {
  assert.deepEqual(plannedDuplicateFindings(PLANTED_STALE_TWIN, "PLANS.md"), [TWIN_OFFENDER]);
});

test("two ## Planned entries whose nested-paren stamps drift by date fire, keyed stamp-free", () => {
  const hits = plannedDuplicateFindings(PLANTED_NESTED_TWIN, "PLANS.md");
  assert.equal(hits.length, 1, `one group, naming both copies: ${hits.join(" | ")}`);
  const line = hits[0]!;
  assert.ok(line.includes("PLANS.md \"## Planned\" holds 2 entries"), line);
  assert.ok(line.includes("\"widget watch: the window is watched\""), line);
  assert.ok(line.includes("(planned 2026-12-15 by the plan role; groups (the 11-03 shape) all)"), line);
  assert.ok(line.includes("(planned 2026-12-16 by the plan role; groups (the 11-03 shape) all)"), line);
});

test("two ## Planned entries sharing one series part label under different titles fire, keyed by the part label", () => {
  assert.deepEqual(plannedDuplicateFindings(PLANTED_PART_LABEL, "PLANS.md"), [PART_OFFENDER]);
});

test("distinct ## Planned entries fire nothing", () => {
  assert.deepEqual(plannedDuplicateFindings(PLANTED_CLEAN, "PLANS.md"), []);
});

test("a duplicate heading quoted inside a fenced block fires nothing", () => {
  assert.deepEqual(plannedDuplicateFindings(PLANTED_FENCED, "PLANS.md"), []);
});

test("an empty ## Planned holding the placeholder reports nothing", () => {
  assert.deepEqual(plannedDuplicateFindings(PLANTED_EMPTY, "PLANS.md"), []);
});

test("the scan's groups are duplicatePlannedEntries' groups exactly", () => {
  // The stale-base twin is a pair the plan prompt's duplicate block groups; the drifted pair
  // shares neither identity and stays ungrouped. The findings cover exactly the groups the one
  // function returns — a pair it groups, the scan fails on; a pair it does not group, the scan
  // passes — so no third identity can drift in.
  assert.equal(duplicatePlannedEntries(PLANTED_STALE_TWIN).length, 1);
  assert.equal(plannedDuplicateFindings(PLANTED_STALE_TWIN, "PLANS.md").length, 1);
  assert.equal(duplicatePlannedEntries(PLANTED_DRIFTED).length, 0);
  assert.deepEqual(plannedDuplicateFindings(PLANTED_DRIFTED, "PLANS.md"), []);
});
