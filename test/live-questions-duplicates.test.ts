/** Guards live QUESTIONS.md `## Open` against duplicate groups: two or more open questions
 * sharing one entry key (stamp-removed, whitespace-collapsed, lowercased title) or one
 * series part label. Every role's charter (the shared block at src/prompt/prompt.ts) says
 * "Append a question to QUESTIONS.md under ## Open" and "do not re-ask an open one" —
 * guidance no gate reads — so a run that hits a fork another run already posted carries a
 * QUESTIONS.md `## Open` hunk, a stale-base merge replays the heading, and nothing refuses
 * it: the merge-lock repair family covers the two backlog archives and questions archive
 * in-file at `## Answered`, the write door guards the two backlog files only, and the scan
 * family's live-vs-live read covered `## Planned` and BUGS.md `## Open` only until this
 * scan. The answer flow is position-keyed — src/merge/merge-questions.ts's `question_posted`
 * event records each new question's `position` — so two open copies of one fork get answered
 * twice, once by the operator and once by the director's no-decision sweep, recording two
 * decisions for one fork while `tumwater questions` lists the fork twice. This scan makes
 * the gate the detector for the questions corner: any tree whose `## Open` holds a duplicate
 * group fails, so a twin reddens the gate that merges it within the hour and the author
 * fixes it — no repair pass, the scan-first rhythm the bugs corner keeps. The findings
 * function calls the exported duplicateOpenQuestions (src/backlog/backlog-structure.ts),
 * the questions-side twin of duplicateOpenBugEntries, so the gate groups by the one
 * file-agnostic identity, fence-aware through the same section walk: a `### ` line quoted
 * inside a fenced block is body text, never an entry. The asked-by stamp folds — the stamp
 * regex names "asked", so stripEntryStamp removes the trailing "(asked by …)" and a re-add
 * under a drifted asker or date groups. The live assertion reads QUESTIONS.md through
 * repoRoot/fileUnder (test/helpers/repo-root.ts) and fails on any group, each offender
 * naming the file, the section, the shared key and every copy's heading text. It reads the
 * tree, never writing it, so it ranks as a scanner and joins POLICY_SCANS in
 * test/affected-tests.ts and the pin's scans list in test/affected-tests.test.ts (INV-DB1). */
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { policyOffenderLine, reportPolicyOffenders } from "../src/build/policy-offenders.js";
import { duplicateOpenQuestions } from "../src/backlog/backlog-structure.js";
import { truncate } from "../src/text/text.js";
import { fileUnder, repoRoot } from "./helpers/repo-root.js";

const POLICY_TITLE = "no two `## Open` questions share one entry key or series part label";

/** The findings for one QUESTIONS.md markdown: every duplicate group it holds, naming the
 * file, the section, the shared key (truncated to 120 code points) and every copy's heading
 * text (likewise truncated). A part key joins series and part with NUL (partKey,
 * src/backlog/backlog-parts.ts); the line shows it as " part " so the offender stays
 * printable. Pure, so a test can feed it planted markdown. */
function questionDuplicateFindings(md: string, file: string): string[] {
  const hits: string[] = [];
  for (const g of duplicateOpenQuestions(md)) {
    const key = truncate(g.key.replaceAll("\u0000", " part "), 120);
    const titles = g.titles.map((t) => `"${truncate(t, 120)}"`).join(", ");
    hits.push(`${file} "## Open" holds ${g.titles.length} entries sharing "${key}": ${titles}`);
  }
  return hits;
}

/** Planted QUESTIONS.md markdown: one `## Open` holding the same heading twice under two
 * asked-by stamps — the stale-base twin, one fork asked twice by two runs on stale bases,
 * the asker and the date both drifting. */
const PLANTED_STALE_TWIN = [
  "# Questions",
  "",
  "## Open",
  "",
  "### Should the log feed keep --role exact-match? (asked by the plan role 2026-12-15)",
  "",
  "**Context.** The feed cannot scope by role.",
  "",
  "### Should the log feed keep --role exact-match? (asked by plan 2026-12-16)",
  "",
  "**Context.** The feed cannot scope by role.",
  "",
  "## Answered",
  "",
].join("\n");

/** The same doc with the second copy quoted inside a fenced block: fence syntax, never
 * structure, so the walk sees one entry and reports nothing. */
const PLANTED_FENCED = [
  "# Questions",
  "",
  "## Open",
  "",
  "### Should the log feed keep --role exact-match? (asked by the plan role 2026-12-15)",
  "",
  "The posting reads:",
  "",
  "```",
  "### Should the log feed keep --role exact-match? (asked by plan 2026-12-16)",
  "```",
  "",
  "## Answered",
  "",
].join("\n");

/** Two entries sharing one series part label under different titles — the split-while-
 * unmerged shape two branches land when the first split is unmerged. */
const PLANTED_PART_LABEL = [
  "# Questions",
  "",
  "## Open",
  "",
  "### Logging revamp, part 2m/3: the feed flag (asked by the plan role 2026-12-15)",
  "",
  "**Context.** The flag shape is undecided.",
  "",
  "### Logging revamp, part 2m/3: the filter flag (asked by plan 2026-12-16)",
  "",
  "**Context.** The flag shape is undecided.",
  "",
  "## Answered",
  "",
].join("\n");

/** Two entries whose wording drifted apart: they share neither entry key nor part label, so
 * no duplicate group forms and the scan passes on them. */
const PLANTED_DRIFTED = [
  "# Questions",
  "",
  "## Open",
  "",
  "### Should the log feed keep --role exact-match? (asked by the plan role 2026-12-15)",
  "",
  "**Context.** The feed cannot scope by role.",
  "",
  "### Which flag should scope the log feed? (asked by plan 2026-12-16)",
  "",
  "**Context.** The feed cannot scope by role.",
  "",
  "## Answered",
  "",
].join("\n");

/** QUESTIONS.md markdown holding two distinct open questions: the clean shape. */
const PLANTED_CLEAN = [
  "# Questions",
  "",
  "## Open",
  "",
  "### Should the log feed keep --role exact-match? (asked by the plan role 2026-12-15)",
  "",
  "**Context.** The feed cannot scope by role.",
  "",
  "### Should the history view cap its rows? (asked by plan 2026-12-16)",
  "",
  "**Context.** The view grows without bound.",
  "",
  "## Answered",
  "",
].join("\n");

/** An entry under `## Answered` whose title matches the single open entry: the finished
 * section is not the scan's, so nothing groups and the scan passes. */
const PLANTED_ANSWERED_TWIN = [
  "# Questions",
  "",
  "## Open",
  "",
  "### Should the log feed keep --role exact-match? (asked by the plan role 2026-12-15)",
  "",
  "**Context.** The feed cannot scope by role.",
  "",
  "## Answered",
  "",
  "### Should the log feed keep --role exact-match? (asked by the plan role 2026-10-12)",
  "",
  "**Context.** The feed cannot scope by role.",
  "",
].join("\n");

/** The live QUESTIONS.md shape: an empty `## Open` holding `_None yet._`, so no group can
 * form. A placeholder or note line is body text and fires nothing. */
const PLANTED_EMPTY = [
  "# Questions",
  "",
  "## Open",
  "",
  "_None yet._",
  "",
  "## Answered",
  "",
].join("\n");

/** The finding the stale-base twin reports: the file, the section, the shared entry key and
 * both copies' heading texts. */
const TWIN_OFFENDER =
  'QUESTIONS.md "## Open" holds 2 entries sharing "should the log feed keep --role exact-match?": ' +
  '"Should the log feed keep --role exact-match? (asked by the plan role 2026-12-15)", ' +
  '"Should the log feed keep --role exact-match? (asked by plan 2026-12-16)"';

/** The finding the part-label pair reports: the same shape, keyed by the part label
 * ("logging revamp" + NUL + "2m", shown as "logging revamp part 2m"). */
const PART_OFFENDER =
  'QUESTIONS.md "## Open" holds 2 entries sharing "logging revamp part 2m": ' +
  '"Logging revamp, part 2m/3: the feed flag (asked by the plan role 2026-12-15)", ' +
  '"Logging revamp, part 2m/3: the filter flag (asked by plan 2026-12-16)"';

test("this scan reports each offender on a machine-readable policy-offender line", () => {
  const line = policyOffenderLine(POLICY_TITLE, TWIN_OFFENDER);
  assert.ok(line.startsWith(`tumwater-policy-offender\t${POLICY_TITLE}\t`), `contracted line: ${line}`);
  assert.ok(line.endsWith(TWIN_OFFENDER), `contracted line: ${line}`);
});

test(POLICY_TITLE, () => {
  const root = repoRoot(path.dirname(fileURLToPath(import.meta.url)));
  const hits = questionDuplicateFindings(fileUnder(root, "QUESTIONS.md"), "QUESTIONS.md");
  reportPolicyOffenders(
    POLICY_TITLE,
    hits,
    "retire the extra copies (or retitle them) so no entry key or series part label is " +
      "held twice in QUESTIONS.md's ## Open section",
  );
  assert.deepEqual(
    hits,
    [],
    "QUESTIONS.md ## Open holds duplicate entries (the author who posted the extra copy " +
      `retires it, keeping the file-order survivor):\n${hits.join("\n")}`,
  );
});

test("two ## Open questions sharing one stamp-removed title fire, naming the file, the section, the shared key and both copies' heading texts", () => {
  assert.deepEqual(questionDuplicateFindings(PLANTED_STALE_TWIN, "QUESTIONS.md"), [TWIN_OFFENDER]);
});

test("two ## Open questions sharing one series part label under different titles fire, keyed by the part label", () => {
  assert.deepEqual(questionDuplicateFindings(PLANTED_PART_LABEL, "QUESTIONS.md"), [PART_OFFENDER]);
});

test("distinct ## Open questions fire nothing", () => {
  assert.deepEqual(questionDuplicateFindings(PLANTED_CLEAN, "QUESTIONS.md"), []);
});

test("a duplicate heading quoted inside a fenced block fires nothing", () => {
  assert.deepEqual(questionDuplicateFindings(PLANTED_FENCED, "QUESTIONS.md"), []);
});

test("an entry under ## Answered sharing the open entry's key fires nothing", () => {
  assert.deepEqual(questionDuplicateFindings(PLANTED_ANSWERED_TWIN, "QUESTIONS.md"), []);
});

test("an empty ## Open section reports nothing", () => {
  assert.deepEqual(questionDuplicateFindings(PLANTED_EMPTY, "QUESTIONS.md"), []);
});

test("the scan's groups are duplicateOpenQuestions' groups exactly", () => {
  // The stale-base twin is a pair the finder groups; the drifted pair shares neither identity
  // and stays ungrouped. The findings cover exactly the groups the one function returns — a
  // pair it groups, the scan fails on; a pair it does not group, the scan passes — so no third
  // identity can drift in.
  assert.equal(duplicateOpenQuestions(PLANTED_STALE_TWIN).length, 1);
  assert.equal(questionDuplicateFindings(PLANTED_STALE_TWIN, "QUESTIONS.md").length, 1);
  assert.equal(duplicateOpenQuestions(PLANTED_DRIFTED).length, 0);
  assert.deepEqual(questionDuplicateFindings(PLANTED_DRIFTED, "QUESTIONS.md"), []);
});
