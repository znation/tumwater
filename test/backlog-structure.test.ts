import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  backlogStructureReason,
  doubleBlockFixedEntries,
  duplicateHeadings,
  strandedPlanEntries,
  renderBacklogStructureBlock,
  readdedHeadings,
  duplicatePlannedEntries,
  duplicateOpenBugEntries,
  duplicateOpenQuestions,
  malformedNeedsReviewFinding,
  renderDuplicatePlansBlock,
  type StrandedPlanEntry,
} from "../src/backlog/backlog-structure.js";
import {
  finishedTitle,
  stripEntryStamp,
} from "../src/backlog/backlog-md.js";
import { entryKey } from "../src/backlog/backlog-parts.js";
import {
  actionableEntryRanges,
  actionableEntryRangesBySections,
  groupBlockedSeries,
} from "../src/backlog/backlog-index-data.js";
import { renderBacklogIndexBlock } from "../src/backlog/backlog-index.js";
import { FINISHED_PLAN_RE, isRetiredTitle, DONE_DATE_RE, FIXED_DATE_RE } from "../src/backlog/backlog.js";
import { finishedKey } from "../src/stage/stage-backlog-checks.js";
import { ensureWorktree } from "../src/git/worktree.js";
import { saveRunnerState } from "../src/runner/runner-state.js";
import { loadRunnerState } from "../src/runner/runner-state-load.js";
import { makeRepo, sh, tmpdir } from "./fixtures/repo-fixtures.js";

/** Unit coverage for src/backlog/backlog-structure.ts — the stranded-plan detector (plans, part
 * 3/4):
 * a `### ` heading with plan dates filed under the wrong `## ` section of PLANS.md is invisible
 * to every section-scoped reader, so the detector re-reads the whole document fence-aware and
 * reports the misplaced headings with the section each sits in. The stripEntryStamp and
 * finishedTitle cases here pin the heading stamp-suffix helpers, which live in the pure markdown
 * layer src/backlog/backlog-md.ts and feed this gate through entryKey/seriesPart. */
function plansDoc(body: string): string {
  return `# Plans\n\nPlanned features, written by the plan loop.\n\n${body}`;
}

/** The BUGS.md counterpart of plansDoc: the same wrapper over a planted body, so the
 * duplicateOpenBugEntries pins below plant `## Open`/`## Fixed`/`## Verified` sections the way
 * the live bugs file carries them. */
function bugsDoc(body: string): string {
  return `# Bugs\n\nKnown bugs, recorded by any loop and fixed by the bugfix loop.\n\n${body}`;
}

/** The QUESTIONS.md counterpart of bugsDoc: the same wrapper over a planted body, so the
 * duplicateOpenQuestions pins below plant `## Open`/`## Answered` sections the way the live
 * questions file carries them. */
function questionsDoc(body: string): string {
  return `# Questions\n\nOpen questions posted for a human decision.\n\n${body}`;
}

test("a (planned …) entry directly under the only ## Done — the 2026-09-25 shape — is stranded", () => {
  const md = plansDoc(`## Done

### Timed pause support (planned 2026-09-25)

**Goal.** It waited here for hours.

## Planned

_None yet._`);
  assert.deepEqual(strandedPlanEntries(md), [
    { title: "Timed pause support (planned 2026-09-25)", section: "Done" },
  ]);
});

test("a Done entry whose heading carries its done date is not stranded", () => {
  const md = plansDoc(`## Done

### Timed pause support (planned 2026-09-25, done 2026-09-26)

**Goal.** Merged.

## Planned

_None yet._`);
  assert.deepEqual(strandedPlanEntries(md), []);
});

test("a done date on a wrapped second heading line is matched", () => {
  const md = plansDoc(`## Done

### Timed pause support (planned 2026-09-02, done
2026-09-03)

**Goal.** Merged, wrapped heading.

## Planned

_None yet._`);
  assert.deepEqual(strandedPlanEntries(md), []);
});

test("an entry under ## Planned that already carries a done date is stranded", () => {
  const md = plansDoc(`## Planned

### Already built twice (planned 2026-09-01, done 2026-09-02)

**Goal.** The feature loop may implement this again.

## Done

_None yet._`);
  assert.deepEqual(strandedPlanEntries(md), [
    { title: "Already built twice (planned 2026-09-01, done 2026-09-02)", section: "Planned" },
  ]);
});

test("a ## Planned heading that mentions a done date in its own stamp's prose is not stranded", () => {
  // Mirrors the real 4f9dfd1e heading: a `## Planned` entry whose own `(planned …)`
  // parenthetical describes the prior merged key-handling series with a prose participle
  // "both done 2026-10-16" — that is not this entry's completion.
  const md = plansDoc(`## Planned

### Split the prompt-line editor monolith \`src/roles/role-view.ts\` into per-editor modules beside a shared prompt-line session (planned 2026-10-17 by the organize role; the natural second half of the landed "split the dashboard key-handling monolith" series — part 1/2 made \`prompt-editors\` the prompt-line editors and part 2/2 split the pane state into \`pane-state\`, both done 2026-10-16, so the single largest source file left is this one factory closure)

**Goal.** Still in flight; not finished.

## Done

_None yet._`);
  assert.deepEqual(strandedPlanEntries(md), []);
});

test("a ## Planned heading that cites another plan as '<name>, done DATE' inside its parenthetical is not stranded", () => {
  // The live trust-gate pin that triggered this: its `(planned …)` parenthetical names a prior
  // plan as `PLANS-DONE.md, done 2026-10-28` — a citation, not this entry's completion. The
  // old unanchored stamp matched the comma before `done`, stranding the live entry and reding
  // the repo-checks test; the fix anchors a completion stamp to the entry's OWN trailing clause,
  // so a mid-parenthetical citation no longer counts. (Regression: fails without the fix.)
  const md = plansDoc(`## Planned

### A live pin (planned 2026-11-14 by the plan role; independent of the sibling pin, which the archive records as split from PLANS-DONE.md, done 2026-10-28, so feature may take either)

**Goal.** Still in flight; not finished.

## Done

_None yet._`);
  assert.deepEqual(strandedPlanEntries(md), []);
});

test("a ## Planned heading whose own parenthetical carries the completion as ', done DATE' (the (planned …, done …) shape) is still stranded", () => {
  // Guards the anchor from over-firing: the fix reads the trailing suffix off the stamp-stripped
  // heading, so a heading whose stripped text ENDS in a comma (the parenthetical's trailing
  // `…, done …` shape) still exposes its own `done` stamp in that suffix and is stranded-done.
  const md = plansDoc(`## Planned

### A finished plan (planned 2026-11-01 by the plan role, done 2026-11-03 by the feature role)

**Goal.** Finished and never moved.

## Done

_None yet._`);
  assert.deepEqual(strandedPlanEntries(md), [
    { title: "A finished plan (planned 2026-11-01 by the plan role, done 2026-11-03 by the feature role)", section: "Planned" },
  ]);
});

test("a ## Planned heading stamped '— done DATE' as its own completion is stranded", () => {
  const md = plansDoc(`## Planned

### Build a quick queue (planned 2026-10-01 by the x role) — done 2026-10-02 by the feature role

**Goal.** The feature loop may implement this again.

## Done

_None yet._`);
  assert.deepEqual(strandedPlanEntries(md), [
    { title: "Build a quick queue (planned 2026-10-01 by the x role) — done 2026-10-02 by the feature role", section: "Planned" },
  ]);
});

test("a ## Planned heading stamped '; done DATE' (the (planned …; done …) shape) is stranded", () => {
  const md = plansDoc(`## Planned

### Build a quick queue (planned 2026-10-01 by the x role; done 2026-10-02 by the feature role)

**Goal.** The feature loop may implement this again.

## Done

_None yet._`);
  assert.deepEqual(strandedPlanEntries(md), [
    { title: "Build a quick queue (planned 2026-10-01 by the x role; done 2026-10-02 by the feature role)", section: "Planned" },
  ]);
});

test("a ## Done entry with a retired stamp is finished and not stranded", () => {
  const md = plansDoc(`## Done

### No duplicate plans, part 9/9: retired copy (planned 2026-11-01 by the plan role, retired 2026-11-04 by the plan role)

**Retired 2026-11-04 by the plan role: duplicate of the surviving part 9/9 built in 0a1b2c3.

## Planned

_None yet._`);
  assert.deepEqual(strandedPlanEntries(md), []);
});

test("a ## Planned entry with a retired stamp was retired and never moved — it is stranded", () => {
  const md = plansDoc(`## Planned

### No duplicate plans, part 9/9: retired copy (planned 2026-11-01 by the plan role; retired 2026-11-04 by the plan role)

**Goal.** It was retired and never moved to ## Done.

## Done

_None yet._`);
  assert.deepEqual(strandedPlanEntries(md), [
    { title: "No duplicate plans, part 9/9: retired copy (planned 2026-11-01 by the plan role; retired 2026-11-04 by the plan role)", section: "Planned" },
  ]);
});

// --- duplicate ## Planned detection (plans, "No duplicate plans" part 4/6) ---

test("two ## Planned entries sharing a series part label are one duplicate group", () => {
  const md = plansDoc(`## Planned

### No duplicate plans, part 4m/3: X (planned 2026-11-04 by the plan role)

body

### No duplicate plans, part 4m/3: Y (planned 2026-11-04 by the plan role)

body

## Done

_None yet._`);
  assert.deepEqual(duplicatePlannedEntries(md), [
    {
      key: "no duplicate plans\u00004m",
      titles: [
        "No duplicate plans, part 4m/3: X (planned 2026-11-04 by the plan role)",
        "No duplicate plans, part 4m/3: Y (planned 2026-11-04 by the plan role)",
      ],
    },
  ]);
});

test("two ## Planned entries with the same heading but different stamps are one duplicate group", () => {
  const md = plansDoc(`## Planned

### Z (planned 2026-11-01 by the plan role)

body

### Z (planned 2026-11-02 by the plan role)

body

## Done

_None yet._`);
  assert.deepEqual(duplicatePlannedEntries(md), [
    { key: "z", titles: ["Z (planned 2026-11-01 by the plan role)", "Z (planned 2026-11-02 by the plan role)"] },
  ]);
});

test("different part labels of one series are not grouped, and a lone entry is no group", () => {
  const md = plansDoc(`## Planned

### S, part 4m/3: a (planned 2026-11-01)

body

### S, part 4n/3: b (planned 2026-11-01)

body

## Done

_None yet._`);
  assert.deepEqual(duplicatePlannedEntries(md), []);
});

test("a ### heading inside a fenced block under ## Planned is not a duplicate", () => {
  const md = plansDoc(`## Planned

### Z (planned 2026-11-01)

body quoting the template:

\`\`\`md
### Z (planned 2026-11-02)
\`\`\`

## Done

_None yet._`);
  assert.deepEqual(duplicatePlannedEntries(md), []);
});

test("entries under ## Done never group, even with a shared key", () => {
  const md = plansDoc(`## Done

### Z (planned 2026-11-01, done 2026-11-02)

body

### Z (planned 2026-11-01, done 2026-11-02)

body

## Planned

_None yet._`);
  assert.deepEqual(duplicatePlannedEntries(md), []);
});

// --- duplicate ## Open bug detection (the bugs-side twin of the finder above) ---

test("two ## Open bugs sharing a series part label are one duplicate group", () => {
  const md = bugsDoc(`## Open

### No duplicate filings, part 4m/3: X (found by the qa role 2026-12-10)

body

### No duplicate filings, part 4m/3: Y (found by the ci role 2026-12-11)

body

## Fixed

## Verified`);
  assert.deepEqual(duplicateOpenBugEntries(md), [
    {
      key: "no duplicate filings\u00004m",
      titles: [
        "No duplicate filings, part 4m/3: X (found by the qa role 2026-12-10)",
        "No duplicate filings, part 4m/3: Y (found by the ci role 2026-12-11)",
      ],
    },
  ]);
});

test("two ## Open bugs with the same heading but different stamps are one duplicate group", () => {
  const md = bugsDoc(`## Open

### Z (found by the qa role 2026-12-10)

body

### Z (found by the ci role 2026-12-11)

body

## Fixed

## Verified`);
  assert.deepEqual(duplicateOpenBugEntries(md), [
    { key: "z", titles: ["Z (found by the qa role 2026-12-10)", "Z (found by the ci role 2026-12-11)"] },
  ]);
});

test("two ## Open bugs whose wording drifted share neither identity and do not group", () => {
  const md = bugsDoc(`## Open

### Widget watch: the window is watched (found by the qa role 2026-12-10)

body

### Watch the widget window (found by the ci role 2026-12-11)

body

## Fixed

## Verified`);
  assert.deepEqual(duplicateOpenBugEntries(md), []);
});

test("different part labels of one bug series are not grouped, and a lone entry is no group", () => {
  const md = bugsDoc(`## Open

### S, part 4m/3: a (found by the qa role 2026-12-10)

body

### S, part 4n/3: b (found by the ci role 2026-12-10)

body

## Fixed

## Verified`);
  assert.deepEqual(duplicateOpenBugEntries(md), []);
});

test("a ### heading inside a fenced block under ## Open is not a duplicate", () => {
  const md = bugsDoc(`## Open

### Z (found by the qa role 2026-12-10)

body quoting the filing template:

\`\`\`md
### Z (found by the ci role 2026-12-11)
\`\`\`

## Fixed

## Verified`);
  assert.deepEqual(duplicateOpenBugEntries(md), []);
});

test("entries under ## Fixed or ## Verified never group, even with a shared key", () => {
  const md = bugsDoc(`## Open

### Z (found by the qa role 2026-12-10)

body

## Fixed

### Z (found by the qa role 2026-12-01)

body

## Verified

### Z (found by the qa role 2026-11-30)

body`);
  assert.deepEqual(duplicateOpenBugEntries(md), []);
});

test("two ## Open questions sharing a series part label are one duplicate group", () => {
  const md = questionsDoc(`## Open

### Logging revamp, part 2m/3: the feed flag (asked by the plan role 2026-12-15)

body

### Logging revamp, part 2m/3: the filter flag (asked by plan 2026-12-16)

body

## Answered`);
  assert.deepEqual(duplicateOpenQuestions(md), [
    {
      key: "logging revamp\u00002m",
      titles: [
        "Logging revamp, part 2m/3: the feed flag (asked by the plan role 2026-12-15)",
        "Logging revamp, part 2m/3: the filter flag (asked by plan 2026-12-16)",
      ],
    },
  ]);
});

test("two ## Open questions with the same heading but different asked-by stamps are one group", () => {
  const md = questionsDoc(`## Open

### Should the feed keep --role exact-match? (asked by the plan role 2026-12-15)

body

### Should the feed keep --role exact-match? (asked by plan 2026-12-16)

body

## Answered`);
  assert.deepEqual(duplicateOpenQuestions(md), [
    {
      key: "should the feed keep --role exact-match?",
      titles: [
        "Should the feed keep --role exact-match? (asked by the plan role 2026-12-15)",
        "Should the feed keep --role exact-match? (asked by plan 2026-12-16)",
      ],
    },
  ]);
});

test("two ## Open questions whose wording drifted share neither identity and do not group", () => {
  const md = questionsDoc(`## Open

### Should the log feed keep --role exact-match? (asked by the plan role 2026-12-15)

body

### Which flag should scope the log feed? (asked by plan 2026-12-16)

body

## Answered`);
  assert.deepEqual(duplicateOpenQuestions(md), []);
});

test("a ### heading inside a fenced block under ## Open is not a question duplicate", () => {
  const md = questionsDoc(`## Open

### Z? (asked by the plan role 2026-12-15)

body quoting the posting template:

\`\`\`md
### Z? (asked by plan 2026-12-16)
\`\`\`

## Answered`);
  assert.deepEqual(duplicateOpenQuestions(md), []);
});

test("entries under ## Answered never group with an open question, even with a shared key", () => {
  const md = questionsDoc(`## Open

### Z? (asked by the plan role 2026-12-15)

body

## Answered

### Z? (asked by the plan role 2026-10-12)

body`);
  assert.deepEqual(duplicateOpenQuestions(md), []);
});

test("the plan block lists each group in file order and marks a claimed copy", () => {
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    plansDoc(`## Planned

### S, part 2/3: a (planned 2026-11-01)

body

### S, part 2/3: b (planned 2026-11-01)

body

## Done

_None yet._`),
  );
  const owner = {
    ...loadRunnerState(dir, "feature-2"),
    claim: { file: "PLANS.md", key: "s, part 2/3: b", title: "S, part 2/3: b", at: 1, source: "assigned" } as const,
  };
  saveRunnerState(dir, owner);
  const block = renderDuplicatePlansBlock(dir);
  assert.ok(block);
  assert.match(block, /<duplicate-plans>\nS, part 2\/3: a \(planned 2026-11-01\)\nS, part 2\/3: b \(planned 2026-11-01\) \[claimed by feature-2\]\n<\/duplicate-plans>/);
  // No duplicate: no block at all, so the plan prompt stays byte-identical in the common case.
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    plansDoc("## Planned\n\n### S, part 2/3: a (planned 2026-11-01)\n\nbody\n\n## Done\n\n_None yet._"),
  );
  assert.equal(renderDuplicatePlansBlock(dir), undefined);
});

test("renderDuplicatePlansBlock gives no block for a missing PLANS.md", () => {
  assert.equal(renderDuplicatePlansBlock(tmpdir()), undefined);
});

test("isRetiredTitle matches both delimiter shapes and not a prose mention", () => {
  assert.equal(isRetiredTitle("X (planned 2026-11-01 by the plan role, retired 2026-11-04 by the plan role)"), true);
  assert.equal(isRetiredTitle("X (planned 2026-11-01 by the plan role) — retired 2026-11-04"), true);
  assert.equal(isRetiredTitle("Re-read the retired 2026-10-30 entry (planned 2026-11-01)"), false);
  assert.equal(isRetiredTitle("X (planned 2026-11-01 by the plan role, done 2026-11-04 by the feature role)"), false);
});

test("stripEntryStamp drops a (…, retired …) stamp suffix; finishedKey shares the done/retired key", () => {
  const t = "No duplicate plans, part 9/9: retired copy (planned 2026-11-01 by the plan role, retired 2026-11-04 by the plan role)";
  assert.equal(stripEntryStamp(t), "No duplicate plans, part 9/9: retired copy");
  // finishedKey carries no date: a done copy and a retired copy of one heading key equal under
  // FINISHED_PLAN_RE, whether or not the (planned …) parenthetical is present.
  assert.equal(
    finishedKey("S, part 1/2: a (planned 2026-11-01, done 2026-11-02)", FINISHED_PLAN_RE),
    finishedKey("S, part 1/2: a (planned 2026-11-01, retired 2026-11-03)", FINISHED_PLAN_RE),
  );
  assert.equal(
    finishedKey("S, part 1/2: a (planned 2026-11-01, done 2026-11-02)", FINISHED_PLAN_RE),
    finishedKey("S, part 1/2: a — retired 2026-11-03 by the plan role", FINISHED_PLAN_RE),
  );
});

test("stripEntryStamp strips a nested-paren stamp; date-drifted nested copies key equal", () => {
  // The 2026-12-19 miss: a large entry's stamp quotes a group of its own, so the stamp's
  // parenthetical holds a nested closer the flat pattern could not cross — the stamp stayed
  // in the key and two live copies of one title under drifted dates grouped as none.
  const nested = "(planned 2026-12-19 by the plan role; groups (the 11-03 shape) all)";
  assert.equal(stripEntryStamp(`Widget review ${nested}`), "Widget review");
  assert.equal(
    entryKey(`Widget review (planned 2026-12-18 by the plan role; groups (the 11-03 shape) all)`),
    entryKey(`Widget review ${nested}`),
  );
  // Not a stamp, or an unbalanced tail: the text stays — a stray trailing closer does not
  // end the heading on the stamp group, so the read keeps it (finishedTitle drops those first).
  assert.equal(stripEntryStamp("No note here (really)"), "No note here (really)");
  assert.equal(stripEntryStamp("Widget review (planned 2026-12-19 groups (the shape) all"), "Widget review (planned 2026-12-19 groups (the shape) all");
  assert.equal(stripEntryStamp("Widget review (planned 2026-12-19 by the plan role; groups (the 11-03 shape) all))"), "Widget review (planned 2026-12-19 by the plan role; groups (the 11-03 shape) all))");
});

test("finishedTitle drops a trailing `)` that closes nothing — a drifted archive record keys to its live copy", () => {
  // The 2026-12-19 shape: the live heading's stamp parenthetical holds a nested `)` the
  // stamp strip cannot cross, so the parenthetical stays in the key, and the hand-
  // transcribed archive record lost one of the heading's two trailing `)` — keys must meet.
  assert.equal(
    finishedKey("Widget review (planned 2026-12-19 by the plan role; groups (the 11-03 shape) all))", FINISHED_PLAN_RE),
    finishedKey("Widget review (planned 2026-12-19 by the plan role; groups (the 11-03 shape) all) — done 2026-12-19 by the feature role", FINISHED_PLAN_RE),
  );
});

test("a stranded-looking heading inside a fenced block is ignored", () => {
  const md = plansDoc(`## Done

Example merge note:

\`\`\`md
### Not a real entry (planned 2026-09-25)
\`\`\`

## Planned

_None yet._`);
  assert.deepEqual(strandedPlanEntries(md), []);
});

test("other sections and sectionless content are out of scope; dates in bodies never match", () => {
  const md = plansDoc(`## Planned

### A real plan (planned 2026-09-20)

**Goal.** References (done 2026-09-21) in body prose are metadata of no heading.

## Done

### Merged work (planned 2026-09-10, done 2026-09-11)

## Verified

### Not a plans section — a planned-looking heading here is not the detector's business (planned 2026-09-25)`);
  assert.deepEqual(strandedPlanEntries(md), []);
});

test("this repo's current PLANS.md and PLANS-DONE.md yield nothing", () => {
  // ../../ from test/ (or dist/test/): the repo root, whichever tree the suite runs from. Finished
  // plans are archived in PLANS-DONE.md (plans/backlog-archive.md), under the same `## Done`.
  for (const url of [new URL("../../PLANS.md", import.meta.url), new URL("../../PLANS-DONE.md", import.meta.url)]) {
    const file = fileURLToPath(url);
    if (!fs.existsSync(file)) continue;
    const stranded: StrandedPlanEntry[] = strandedPlanEntries(fs.readFileSync(file, "utf8"));
    assert.deepEqual(stranded, [], file);
  }
});

test("the clean run's block lists each stranded heading with its section; a clean file gives none", () => {
  const dir = tmpdir("backlog-structure-block-");
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    plansDoc(`## Done

### Timed pause support (planned 2026-09-25)

## Planned

### Already built twice (planned 2026-09-01, done 2026-09-02)`),
  );
  const block = renderBacklogStructureBlock(dir);
  assert.ok(block);
  assert.match(block, /<backlog-structure>/);
  assert.match(block, /\(now under ## Done\) Timed pause support \(planned 2026-09-25\)/);
  assert.match(block, /\(now under ## Planned\) Already built twice \(planned 2026-09-01, done 2026-09-02\)/);
  // A clean file: no block at all, so the prompt is unchanged in the common case.
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    plansDoc(`## Done

### Merged (planned 2026-09-10, done 2026-09-11)

## Planned

_None yet._`),
  );
  assert.equal(renderBacklogStructureBlock(dir), undefined);
});

test("a missing PLANS.md gives no block instead of throwing", () => {
  assert.equal(renderBacklogStructureBlock(tmpdir("backlog-structure-missing-")), undefined);
});

test("renderBacklogStructureBlock re-reads PLANS.md whose stat changed", () => {
  const dir = tmpdir();
  const plans = path.join(dir, "PLANS.md");
  fs.writeFileSync(plans, plansDoc(`## Done\n\n### Merged (planned 2026-09-10, done 2026-09-11)`));
  assert.equal(renderBacklogStructureBlock(dir), undefined);
  // A larger rewrite guarantees a new size (and mtime) even on a filesystem with coarse
  // clocks, so the stat-keyed cache must miss and re-read.
  fs.writeFileSync(
    plans,
    plansDoc(`## Done\n\n### Timed pause support (planned 2026-09-25)\n\nBody.`),
  );
  assert.match(renderBacklogStructureBlock(dir) ?? "", /\(now under ## Done\) Timed pause support/);
});

// ── backlogStructureReason — the heading-set check at the gate and the merge re-check ──
// (plans: "Backlog structure check at the review gate and the in-lock landing re-check", part 2/4)
// A change that duplicates or drops a `## ` section heading must not reach main.

/** A repo whose main carries `base` as a backlog file, plus the improve worktree whose HEAD
 * commit replaces it with `head` — the shape backlogStructureReason measures: the diff's
 * merge-base is main's tip, so the two contents compare directly. */
async function structureFixture(file: string, base: string, head: string): Promise<string> {
  const root = makeRepo();
  fs.writeFileSync(path.join(root, file), base);
  sh(root, "git", "add", "-A");
  sh(root, "git", "commit", "-m", "base backlog");
  const wt = await ensureWorktree(root, "improve", "main");
  fs.writeFileSync(path.join(wt, file), head);
  sh(wt, "git", "add", "-A");
  // An unchanged head is a legitimate fixture (an unchanged backlog file among touched ones);
  // git refuses an empty commit, so commit only when the tree actually differs.
  if (sh(wt, "git", "status", "--porcelain")) sh(wt, "git", "commit", "-m", "head backlog");
  return wt;
}

test("backlogStructureReason rejects a head that adds a second ## Done where the base had one", async () => {
  const wt = await structureFixture(
    "PLANS.md",
    "## Planned\n\n### A (planned 2026-09-25)\n",
    "## Done\n\n### A (planned 2026-09-25, done 2026-09-26)\n\n## Done\n\n### B (planned 2026-09-26)\n",
  );
  const reason = await backlogStructureReason(wt, "main", ["PLANS.md"]);
  assert.match(reason!, /^PLANS.md /);
  assert.match(reason!, /## Done/);
});

test("backlogStructureReason rejects a head that drops a section the base had", async () => {
  const wt = await structureFixture(
    "PLANS.md",
    "## Planned\n\n### A (planned 2026-09-25)\n\n## Done\n\n### B (planned 2026-09-01, done 2026-09-02)\n",
    "## Planned\n\n### A (planned 2026-09-25)\n",
  );
  const reason = await backlogStructureReason(wt, "main", ["PLANS.md"]);
  assert.match(reason!, /^PLANS.md /);
  assert.match(reason!, /drops the "## Done" section/);
});

test("backlogStructureReason rejects a head that adds a spliced ## heading onto a known section name", async () => {
  const wt = await structureFixture(
    "PLANS.md",
    "## Planned\n\n### A (planned 2026-09-25)\n\n## Done\n",
    "## Planned\n\n### A (planned 2026-09-25)\n\n## Planned), and bugfix (claims, fixes, and refuses `## Open`)\n\n## Done\n",
  );
  const reason = await backlogStructureReason(wt, "main", ["PLANS.md"]);
  assert.match(reason!, /^PLANS\.md adds the "## Planned/);
  assert.match(reason!, /starts with the known section "Planned"/);
});

test("backlogStructureReason passes a genuinely new ## Notes heading added to a base with only known sections", async () => {
  const wt = await structureFixture(
    "PLANS.md",
    "## Planned\n\n### A (planned 2026-09-25)\n\n## Done\n",
    "## Planned\n\n### A (planned 2026-09-25)\n\n## Notes\n\n### B\n\n## Done\n",
  );
  assert.equal(await backlogStructureReason(wt, "main", ["PLANS.md"]), undefined);
});

test("backlogStructureReason passes an unchanged base that already carries a spliced heading", async () => {
  const base = "## Planned\n\n### A (planned 2026-09-25)\n\n## Planned), and bugfix (claims, fixes, and refuses `## Open`)\n\n## Done\n";
  const head = base.replace("## Planned\n\n", "## Planned\n\n### C (planned 2026-09-26)\n\n");
  const wt = await structureFixture("PLANS.md", base, head);
  assert.equal(await backlogStructureReason(wt, "main", ["PLANS.md"]), undefined);
});

test("backlogStructureReason ignores a heading quoted inside a fenced block", async () => {
  const wt = await structureFixture(
    "PLANS.md",
    "## Planned\n",
    "## Planned\n\n### A (planned 2026-09-25)\n\n```md\n## Done\n## Done\n```\n",
  );
  assert.equal(await backlogStructureReason(wt, "main", ["PLANS.md"]), undefined);
});

test("backlogStructureReason passes when the base already had the duplicate and it stays", async () => {
  // The new entry carries a done date deliberately: a planned-only entry under ## Done is the
  // new-plan rule's (part 4/4) rejection now, and this test pins the heading-set rule only.
  const wt = await structureFixture(
    "PLANS.md",
    "## Done\n\n### A\n\n## Done\n\n### B\n",
    "## Done\n\n### A\n\n## Done\n\n### B\n\n### C (planned 2026-09-25, done 2026-09-26)\n",
  );
  assert.equal(await backlogStructureReason(wt, "main", ["PLANS.md"]), undefined);
});

test("backlogStructureReason passes a change that removes a duplicate", async () => {
  const wt = await structureFixture(
    "PLANS.md",
    "## Done\n\n### A\n\n## Done\n\n### B\n",
    "## Done\n\n### A\n\n### B\n",
  );
  assert.equal(await backlogStructureReason(wt, "main", ["PLANS.md"]), undefined);
});

test("backlogStructureReason passes an unchanged BUGS.md with sections this repo's template lacks", async () => {
  const bugs = "## Open\n\n_Nothing yet._\n\n## Fixed\n\n_Nothing yet._\n\n## Verified\n\n_Nothing yet._\n";
  const wt = await structureFixture("BUGS.md", bugs, bugs);
  assert.equal(await backlogStructureReason(wt, "main", ["BUGS.md"]), undefined);
});

test("backlogStructureReason never follows a symlinked backlog file out of the worktree", async () => {
  const root = makeRepo();
  fs.writeFileSync(path.join(root, "BUGS.md"), "## Open\n\n### Base entry\n");
  sh(root, "git", "add", "-A");
  sh(root, "git", "commit", "-m", "base backlog");
  const wt = await ensureWorktree(root, "improve", "main");
  // A host file OUTSIDE the worktree carrying a heading-set fault (a doubled ## Open) the base
  // lacks: if the gate followed the symlink it would read this outside file and quote its
  // headings in a rejection. It must instead treat the symlink as holding no headings of its own.
  const hostDir = tmpdir();
  const outside = path.join(hostDir, "host.txt");
  fs.writeFileSync(outside, "## Open\n\n### Outside\n\n## Open\n\n### Invalid\n");
  const wtBugs = path.join(wt, "BUGS.md");
  fs.rmSync(wtBugs);
  fs.symlinkSync(outside, wtBugs);
  sh(wt, "git", "add", "-A");
  sh(wt, "git", "commit", "-m", "replace BUGS.md with a symlink");
  const reason = (await backlogStructureReason(wt, "main", ["BUGS.md"])) ?? "";
  // The gate must never follow the symlink out of the worktree: had it read the outside file
  // it would surface that file's doubled "## Open" as an "adds another" finding. It instead
  // treats the symlink as holding no headings of its own, so the head reads as empty against
  // the committed base — and the gate fails closed with the safe dropped-section rejection it
  // gives an empty head, never the outside file's content.
  assert.equal(reason.includes('adds another "## Open"'), false);
  assert.equal(reason.includes("Invalid"), false);
  assert.equal(reason, 'BUGS.md drops the "## Open" section the base had — entries filed under it would ' +
    'be invisible to every section reader; restore "## Open"');
});

// ── doubleBlockFixedEntries — a headingless Fixed record cannot hide in its neighbor ─────
// (BUGS.md 2026-10-08) parseEntryDetails opens an entry only at a `### ` line, so a record
// that lost its heading is absorbed into the entry above it; the false-fix guard then reads
// the merged body as one record and no section reader lists the hidden one.

test("doubleBlockFixedEntries names a Fixed body that absorbed a headingless record", () => {
  const md =
    "## Fixed\n\n### A (fixed 2026-10-01)\n\n" +
    "**Symptom:** x.\n\n**Fix:** `a` does it.\n\n" +
    "**Symptom:** hidden record.\n\n**Fix:** `b` does it.\n";
  assert.deepEqual(doubleBlockFixedEntries(md), ["A (fixed 2026-10-01)"]);
  // A quoted `**Symptom:**`/`**Fix:**` inside a fenced block is body content, never a block.
  const fenced =
    "## Fixed\n\n### B (fixed 2026-10-01)\n\n" +
    "**Symptom:** x.\n\n**Fix:** `a` does it.\n\n" +
    "```md\n**Symptom:** quoted\n\n**Fix:** `b` does it.\n```\n";
  assert.deepEqual(doubleBlockFixedEntries(fenced), []);
});

test("backlogStructureReason rejects a head Fixed body that absorbed a headingless record", async () => {
  const base =
    "## Open\n\n_None._\n\n## Fixed\n\n### A (fixed 2026-10-01)\n\n" +
    "**Symptom:** x.\n\n**Fix:** `a` does it.\n";
  const head =
    base + "\n**Symptom:** hidden record.\n\n**Fix:** `b` does it.\n";
  const wt = await structureFixture("BUGS.md", base, head);
  const reason = await backlogStructureReason(wt, "main", ["BUGS.md"]);
  assert.match(reason!, /^BUGS\.md's Fixed entry/);
  assert.match(reason!, /more than one/);
});

test("backlogStructureReason passes when the multi-block Fixed body was already in the base", async () => {
  const shared =
    "## Open\n\n_None._\n\n## Fixed\n\n### A (fixed 2026-10-01)\n\n" +
    "**Symptom:** x.\n\n**Fix:** `a` does it.\n\n" +
    "**Symptom:** an already-merged record.\n\n**Fix:** `b` does it.\n";
  // A code-only edit elsewhere in BUGS.md; the pre-existing absorbed record stays put.
  const wt = await structureFixture("BUGS.md", shared, shared + "\n- an unrelated tail line\n");
  assert.equal(await backlogStructureReason(wt, "main", ["BUGS.md"]), undefined);
});

test("backlogStructureReason passes a first-time backlog file whose headings the base never had", async () => {
  const wt = await structureFixture(
    "PLANS.md",
    "seed\n",
    "## Planned\n\n### A (planned 2026-09-25)\n",
  );
  assert.equal(await backlogStructureReason(wt, "main", ["PLANS.md"]), undefined);
});

test("backlogStructureReason passes demoting an unknown ## heading to ### under a known section", async () => {
  // The repair the rejected-merge cycle needs: a base whose unknown `## Split` heading (already
  // on main, invisible to every reader) is demoted to a `### ` entry at the end of ## Planned,
  // so the unknown section is dropped and its content becomes readable. The known-section guard
  // on rule (b) must not reject the drop (BUGS.md 2026-10-23).
  const wt = await structureFixture(
    "PLANS.md",
    "## Planned\n\n### A (planned 2026-09-25)\n\n## Split some rules (planned 2026-09-26)\n\n### B (planned 2026-09-27)\n\n## Done\n",
    "## Planned\n\n### A (planned 2026-09-25)\n\n### Split some rules (planned 2026-09-26)\n\n### B (planned 2026-09-27)\n\n## Done\n",
  );
  assert.equal(await backlogStructureReason(wt, "main", ["PLANS.md"]), undefined);
});

test("backlogStructureReason keeps rejecting a head that drops a known section the base had", async () => {
  const wt = await structureFixture(
    "PLANS.md",
    "## Planned\n\n### A (planned 2026-09-25)\n\n## Done\n\n### B (planned 2026-09-01, done 2026-09-02)\n",
    "## Planned\n\n### A (planned 2026-09-25)\n",
  );
  const reason = await backlogStructureReason(wt, "main", ["PLANS.md"]);
  assert.match(reason!, /drops the "## Done" section/);
});

test("backlogStructureReason ignores files outside the backlog set", async () => {
  assert.equal(await backlogStructureReason(".", "main", ["docs/notes.md", "src/foo.ts"]), undefined);
});

// ── backlogStructureReason — an archive file only grows by new headings ──────────────────
// (plans/backlog-archive.md; 2026-10-19: a conflict hand-back re-pasted 383 + 310 archived
// entries and the commit-time sweep prepended them to PLANS-DONE.md and BUGS-FIXED.md again.)

const archivedA = "### A (planned 2026-09-01, done 2026-09-02)\n\nA.\n";
const archivedB = "### B (planned 2026-09-03, done 2026-09-04)\n\nB.\n";
const doneArchive = (body: string): string => `# Done plans\n\nIntro.\n\n## Done\n\n${body}`;

test("backlogStructureReason rejects a PLANS-DONE.md that adds copies of headings the base archive carries", async () => {
  const fresh = "### C (planned 2026-10-01, done 2026-10-19)\n\nC.\n";
  // The second copy of A spells its heading with a double space: the same entry all the same.
  const wt = await structureFixture(
    "PLANS-DONE.md",
    doneArchive(`${archivedA}\n${archivedB}`),
    doneArchive(`${fresh}\n${archivedA.replace("A (", "A  (")}\n${archivedB}\n${archivedA}\n${archivedB}`),
  );
  const reason = await backlogStructureReason(wt, "main", ["PLANS-DONE.md"]);
  assert.match(
    reason ?? "",
    /^PLANS-DONE\.md adds 2 "### " headings it already carries \(first: "A {2}\(planned 2026-09-01, done 2026-09-02\)"\)/,
  );
});

test("backlogStructureReason rejects one re-added BUGS-FIXED.md heading and names it", async () => {
  const fixed = "### Old bug (found 2026-09-01; fixed 2026-09-02)\n\n**Fix:** done.\n";
  const archive = (body: string): string => `# Fixed bugs\n\nIntro.\n\n## Fixed\n\n${body}`;
  const wt = await structureFixture("BUGS-FIXED.md", archive(fixed), archive(`${fixed}\n${fixed}`));
  assert.match(
    (await backlogStructureReason(wt, "main", ["BUGS-FIXED.md"])) ?? "",
    /^BUGS-FIXED\.md adds 1 "### " heading it already carries \(first: "Old bug \(found 2026-09-01; fixed 2026-09-02\)"\)/,
  );
});

test("backlogStructureReason passes a new archived entry, an in-place edit and a duplicate the base already had", async () => {
  const fresh = "### C (planned 2026-10-01, done 2026-10-19)\n\nC.\n";
  const wt = await structureFixture(
    "PLANS-DONE.md",
    doneArchive(`${archivedA}\n${archivedB}\n${archivedB}`),
    doneArchive(`${fresh}\n${archivedA.replace("A.", "A, edited.")}\n${archivedB}\n${archivedB}`),
  );
  assert.equal(await backlogStructureReason(wt, "main", ["PLANS-DONE.md"]), undefined);
});

test("readdedHeadings counts each added copy once and ignores headings quoted in a fence", () => {
  const base = `${archivedA}\n${archivedB}`;
  assert.deepEqual(readdedHeadings(base, `${archivedA}\n${archivedA}\n${archivedA}\n${archivedB}`), [
    "A (planned 2026-09-01, done 2026-09-02)",
    "A (planned 2026-09-01, done 2026-09-02)",
  ]);
  assert.deepEqual(readdedHeadings(base, `${archivedA}\n${archivedB}\n\`\`\`md\n${archivedA}\`\`\`\n`), []);
  assert.deepEqual(readdedHeadings("", `${archivedA}\n${archivedA}`), [], "a heading the base never had is not re-added");
});

// ── backlogStructureReason — the new-plan-under-Done rule (plans, part 4/4) ─────────────
// A change that ADDS a plan entry directly under the only `## Done` — the most common stranding
// (PLANS.md 9eaae5ac) — is rejected at the gate and the merge re-check alike.

test("backlogStructureReason rejects a head that files a new plan directly under the only ## Done", async () => {
  const wt = await structureFixture(
    "PLANS.md",
    "## Planned\n",
    "## Planned\n\n## Done\n\n### Feature B (planned 2026-09-26)\n\n**Goal.** New work.\n",
  );
  const reason = await backlogStructureReason(wt, "main", ["PLANS.md"]);
  assert.match(reason!, /^PLANS\.md files "Feature B \(planned 2026-09-26\)"/);
  assert.match(reason!, /file it under "## Planned"/);
});

test("backlogStructureReason tells an archived finished plan to add a done date, not move back under ## Planned", async () => {
  // The finished-plan-in-the-archive shape: a kept `— fixed` stamp (no `done` token) leaves the
  // plan in PLANS-DONE.md with no done date, and telling its author to "file it under ## Planned"
  // is the opposite of the fix — the entry is finished and archived and must keep its done date.
  const wt = await structureFixture(
    "PLANS.md",
    "## Planned\n\n### Older plan (planned 2026-09-01)\n",
    "## Planned\n\n### Older plan (planned 2026-09-01)\n",
  );
  fs.writeFileSync(
    path.join(wt, "PLANS-DONE.md"),
    "# Plans (done)\n\n## Done\n\n### Feature B (planned 2026-09-26) — fixed 2026-09-27 by the feature role\n\n**Goal.** Merged.\n",
  );
  sh(wt, "git", "add", "-A");
  sh(wt, "git", "commit", "-m", "head archive");
  const reason = await backlogStructureReason(wt, "main", ["PLANS-DONE.md"]);
  assert.match(reason!, /^PLANS-DONE\.md files "Feature B/);
  assert.match(reason!, /add \`done YYYY-MM-DD\` to its "### " heading/);
  assert.doesNotMatch(reason!, /file it under "## Planned"/);
});

test("backlogStructureReason passes the same new plan filed under ## Planned", async () => {
  const wt = await structureFixture(
    "PLANS.md",
    "## Planned\n",
    "## Planned\n\n### Feature B (planned 2026-09-26)\n\n**Goal.** New work.\n",
  );
  assert.equal(await backlogStructureReason(wt, "main", ["PLANS.md"]), undefined);
});

test("backlogStructureReason rejects a Planned → Done demotion that keeps only its (planned …) date", async () => {
  // The 1a07283f shape (BUGS.md 2026-12-13): an unfinished entry moved from ## Planned to
  // ## Done with no done stamp is a misfiling, not a stranding exemption — the old
  // key-in-ANY-section base exemption let it through and reddened main's repo-structure test.
  // Only the base's Done-section keys exempt; a legitimate move stamps the entry (next test).
  const wt = await structureFixture(
    "PLANS.md",
    "## Planned\n\n### Pre-flight environment check (planned 2026-09-05)\n",
    "## Planned\n\n## Done\n\n### Pre-flight environment check (planned 2026-09-05)\n",
  );
  const reason = await backlogStructureReason(wt, "main", ["PLANS.md"]);
  assert.match(
    reason!,
    /^PLANS\.md files "Pre-flight environment check \(planned 2026-09-05\)"/,
  );
  assert.match(reason!, /file it under "## Planned"/);
});

test("backlogStructureReason passes a Planned → Done move that stamps the entry done", async () => {
  // The legitimate move: the feature role appends its done stamp as it moves the entry, so
  // strandedPlanEntries never flags it and the gate passes the move.
  const wt = await structureFixture(
    "PLANS.md",
    "## Planned\n\n### Pre-flight environment check (planned 2026-09-05)\n",
    "## Planned\n\n## Done\n\n### Pre-flight environment check (planned 2026-09-05, done 2026-09-06)\n",
  );
  assert.equal(await backlogStructureReason(wt, "main", ["PLANS.md"]), undefined);
});

test("backlogStructureReason rejects a base-live Planned entry demoted into the archive unstamped", async () => {
  // The archive-side path of the same demotion (BUGS.md 2026-12-13): the base carried the key
  // under ## Planned and the head files it under the archive's ## Done with no done date —
  // the archive newcomer message (add the done date) is the gate's verdict there.
  const wt = await structureFixture(
    "PLANS.md",
    "## Planned\n\n### Pre-flight environment check (planned 2026-09-05)\n",
    "## Planned\n\n### Pre-flight environment check (planned 2026-09-05)\n",
  );
  fs.writeFileSync(
    path.join(wt, "PLANS-DONE.md"),
    "# Plans (done)\n\n## Done\n\n### Pre-flight environment check (planned 2026-09-05)\n\n**Goal.** Dropped.\n",
  );
  sh(wt, "git", "add", "-A");
  sh(wt, "git", "commit", "-m", "head archive");
  const reason = await backlogStructureReason(wt, "main", ["PLANS-DONE.md"]);
  assert.match(
    reason!,
    /^PLANS-DONE\.md files "Pre-flight environment check \(planned 2026-09-05\)"/,
  );
  assert.match(reason!, /add `done YYYY-MM-DD` to its "### " heading/);
});

test("backlogStructureReason passes a new Done entry whose done date wraps to the heading's second line", async () => {
  const wt = await structureFixture(
    "PLANS.md",
    "## Planned\n",
    "## Planned\n\n## Done\n\n### Feature B (planned 2026-09-26,\ndone 2026-09-27)\n",
  );
  assert.equal(await backlogStructureReason(wt, "main", ["PLANS.md"]), undefined);
});

test("backlogStructureReason passes a new entry filed directly as done", async () => {
  const wt = await structureFixture(
    "PLANS.md",
    "## Planned\n",
    "## Planned\n\n## Done\n\n### Feature B (planned 2026-09-26, done 2026-09-27)\n",
  );
  assert.equal(await backlogStructureReason(wt, "main", ["PLANS.md"]), undefined);
});

test("backlogStructureReason passes a heading quoted inside a fenced block", async () => {
  const wt = await structureFixture(
    "PLANS.md",
    "## Planned\n",
    "## Planned\n\n```md\n## Done\n\n### Feature B (planned 2026-09-26)\n```\n",
  );
  assert.equal(await backlogStructureReason(wt, "main", ["PLANS.md"]), undefined);
});

test("backlogStructureReason passes a pre-existing stranded entry — the clean role's repair owns those", async () => {
  const wt = await structureFixture(
    "PLANS.md",
    "## Planned\n\n## Done\n\n### Old plan (planned 2026-09-01)\n",
    "## Planned\n\n### Fresh (planned 2026-09-26)\n\n## Done\n\n### Old plan (planned 2026-09-01)\n",
  );
  assert.equal(await backlogStructureReason(wt, "main", ["PLANS.md"]), undefined);
});

test("duplicateHeadings lists each title that appears more than once, fence-aware", () => {
  assert.deepEqual(
    duplicateHeadings("## Done\n\n## Planned\n\n## Done\n\n```md\n## Done\n```\n"),
    ["Done"],
  );
  assert.deepEqual(duplicateHeadings("## Open\n\n## Fixed\n\n## Verified\n"), []);
});

test("actionableEntryRanges reports each entry's 1-based line range under the named section", () => {
  const md = [
    "# BUGS", // 1
    "", // 2
    "## Open", // 3
    "", // 4
    "### First bug", // 5
    "body line", // 6
    "", // 7
    "### Second bug", // 8
    "more", // 9
    "", // 10
    "## Fixed", // 11
    "", // 12
    "### Old bug", // 13
    "old body", // 14
  ].join("\n");
  assert.deepEqual(actionableEntryRanges(md, "Open"), [
    { title: "First bug", start: 5, end: 7 },
    { title: "Second bug", start: 8, end: 10 },
  ]);
  assert.deepEqual(actionableEntryRanges(md, "Fixed"), [{ title: "Old bug", start: 13, end: 14 }]);
});

test("actionableEntryRanges ignores ### headings inside fenced code and ends at EOF", () => {
  // lines: 1 ## Open, 2 blank, 3 ### Real, 4 ```md, 5 ### quoted, 6 ```, 7 body
  const md = "## Open\n\n### Real\n```md\n### quoted\n```\nbody\n";
  assert.deepEqual(actionableEntryRanges(md, "Open"), [{ title: "Real", start: 3, end: 7 }]);
});

test("actionableEntryRangesBySections gives every section the ranges actionableEntryRanges gives it", () => {
  // One walk, keyed by section: the same fence-aware entry ranges the per-section walk returns,
  // with a section that holds no live entry left out entirely (the mirror reader's `?? []`).
  const md = [
    "# Bugs", // 1
    "", // 2
    "## Open", // 3
    "", // 4
    "### First bug", // 5
    "body line", // 6
    "", // 7
    "### Second bug", // 8
    "more", // 9
    "", // 10
    "## Fixed", // 11
    "", // 12
    "### Old bug", // 13
    "old body", // 14
  ].join("\n");
  const grouped = actionableEntryRangesBySections(md, ["Open", "Fixed", "Verified"]);
  assert.deepEqual(grouped.get("Open"), actionableEntryRanges(md, "Open"));
  assert.deepEqual(grouped.get("Fixed"), actionableEntryRanges(md, "Fixed"));
  assert.equal(grouped.has("Verified"), false, "a section the file does not have gets no key");
  assert.deepEqual(
    grouped.get("Open"),
    [
      { title: "First bug", start: 5, end: 7 },
      { title: "Second bug", start: 8, end: 10 },
    ],
    "the grouped ranges match the 1-based boundaries the index promises",
  );
});

test("actionableEntryRangesBySections keeps fenced headings out of every section and keeps a repeated section in file order", () => {
  // lines: 1 ## Open, 2 ### Real, 3 ```md, 4 ### quoted, 5 ```, 6 ## Fixed, 7 ### Fixed one
  const md = "## Open\n### Real\n```md\n### quoted\n```\n## Fixed\n### Fixed one\n";
  const grouped = actionableEntryRangesBySections(md, ["Open", "Fixed"]);
  assert.deepEqual(grouped.get("Open"), [{ title: "Real", start: 2, end: 5 }]);
  assert.deepEqual(grouped.get("Fixed"), [{ title: "Fixed one", start: 7, end: 7 }]);
  const twice = "## Open\n### A\n## Done\n### D\n## Open\n### B\n";
  assert.deepEqual(
    actionableEntryRangesBySections(twice, ["Open"]).get("Open"),
    [
      { title: "A", start: 2, end: 2 },
      { title: "B", start: 6, end: 6 },
    ],
    "a section that appears twice keeps its entries under one key, in file order",
  );
});

test("renderBacklogIndexBlock lists actionable entries with ranges and strips stamp suffixes", () => {
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    "# Plans\n## Planned\n### Ship it (planned 2026-10-01)\nDo the thing.\n## Done\n_None._\n",
  );
  fs.writeFileSync(
    path.join(dir, "BUGS.md"),
    "# Bugs\n## Open\n### Broken (reported 2026-10-02)\nRepro.\n## Fixed\n_None._\n",
  );
  fs.writeFileSync(path.join(dir, "QUESTIONS.md"), "# Questions\n## Open\n_None yet._\n");
  const block = renderBacklogIndexBlock(dir);
  assert.ok(block);
  assert.match(block, /<backlog-index>/);
  assert.match(block, /PLANS\.md ## Planned\n- 3-4: Ship it/);
  assert.match(block, /BUGS\.md ## Open\n- 3-4: Broken/);
  assert.doesNotMatch(block, /## Done/);
  assert.doesNotMatch(block, /## Fixed/);
});

test("renderBacklogIndexBlock marks an entry carrying a final-round-rejection Needs-review note", () => {
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    "# Plans\n## Planned\n### One (planned 2026-10-01)\nbody\n### Two (planned 2026-10-02)\n" +
      "**Needs review 2026-10-07 by feature: rejected after 2 review rounds**\n## Done\n_None._\n",
  );
  const block = renderBacklogIndexBlock(dir);
  assert.ok(block);
  assert.match(block, /- 3-4: One\n/);
  assert.match(block, /- 5-6: Two \[blocked: needs review\]/);
});

test("renderBacklogIndexBlock marks a held entry as blocked, refused or needing review", () => {
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    [
      "# Plans",
      "## Planned",
      "### Base, part 1/2: x (planned 2026-10-01)",
      "body",
      "### Later, part 2/2: y (planned 2026-10-02; requires Base 1/2 landed)",
      "body",
      "### Refused one (planned 2026-10-03)",
      "**Refused 2026-10-07 by feature: no**",
      "### Review one (planned 2026-10-04)",
      "**Needs review 2026-10-07 by feature: too large for one run**",
      "## Done",
      "_None._",
    ].join("\n"),
  );
  const block = renderBacklogIndexBlock(dir) ?? "";
  assert.match(block, /- 3-4: Base, part 1\/2: x\n/);
  assert.match(block, /- 5-6: Later, part 2\/2: y \[blocked: requires Base 1\/2\]/);
  assert.match(block, /- 7-8: Refused one \[blocked: refused\]/);
  assert.match(block, /- 9-10: Review one \[blocked: needs review\]/);
});

test("renderBacklogIndexBlock blocks a BUGS.md entry whose prerequisite plan is unmerged", () => {
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    "# Plans\n## Planned\n### Base, part 1/2: x (planned 2026-10-01)\nbody\n## Done\n_None._\n",
  );
  fs.writeFileSync(
    path.join(dir, "BUGS.md"),
    "# Bugs\n## Open\n### Bug (reported 2026-10-02; requires Base 1/2 landed)\nrepro\n## Fixed\n_None._\n",
  );
  const block = renderBacklogIndexBlock(dir) ?? "";
  // The eligibility gate (eligibleEntries) and `tumwater backlog`'s holds judge a bug against
  // the still-planned set too, so the prompt index must word the same hold: a bugfix role must
  // not read this entry as eligible.
  assert.match(block, /BUGS\.md ## Open\n- 3-4: Bug \[blocked: requires Base 1\/2\]/);
});

test("renderBacklogIndexBlock re-reads a backlog file whose stat changed", () => {
  const dir = tmpdir();
  const bugs = path.join(dir, "BUGS.md");
  fs.writeFileSync(bugs, "# Bugs\n## Open\n### First (reported 2026-10-02)\nRepro.\n## Fixed\n_None._\n");
  assert.match(renderBacklogIndexBlock(dir) ?? "", /BUGS\.md ## Open\n- 3-4: First/);
  // A larger rewrite guarantees a new size (and mtime) even on a filesystem with coarse
  // clocks, so the stat-keyed section cache must miss and re-read.
  fs.writeFileSync(bugs, "# Bugs\n## Open\n### Second (reported 2026-10-03)\nA longer repro line.\n## Fixed\n_None._\n");
  const block = renderBacklogIndexBlock(dir) ?? "";
  assert.match(block, /BUGS\.md ## Open\n- 3-4: Second/);
  assert.doesNotMatch(block, /First/);
});

function doneDoc(n: number): string {
  let out = "# Plans\n## Planned\n_None yet._\n## Done\n";
  for (let i = 1; i <= n; i++) out += `### D${i} (done 2026-10-0${i}; planned 2026-09-01 by plan)\nbody ${i}\n`;
  return out;
}

test("renderBacklogIndexBlock lists the newest five Done entries with stripped stamps", () => {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, "PLANS.md"), doneDoc(7));
  const block = renderBacklogIndexBlock(dir) ?? "";
  assert.match(block, /PLANS\.md ## Done \(newest 5\)\n- 5-6: D1\n- 7-8: D2\n- 9-10: D3\n- 11-12: D4\n- 13-14: D5\n/);
  assert.doesNotMatch(block, /D6|D7|done 2026/);
});

test("renderBacklogIndexBlock lists Fixed entries after the QUESTIONS.md Open lines", () => {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, "PLANS.md"), "# Plans\n## Planned\n_None yet._\n## Done\n_None._\n");
  fs.writeFileSync(
    path.join(dir, "BUGS.md"),
    "# Bugs\n## Open\n_None._\n## Fixed\n### F1 (found by bug 2026-10-02)\nx\n### F2 (found by bug 2026-10-01)\ny\n",
  );
  fs.writeFileSync(path.join(dir, "QUESTIONS.md"), "# Q\n## Open\n### Q1\nask\n## Answered\n_None._\n");
  const block = renderBacklogIndexBlock(dir) ?? "";
  assert.match(block, /BUGS\.md ## Fixed \(newest 2\)\n- 5-6: F1\n- 7-8: F2\n/);
  assert.ok(block.indexOf("QUESTIONS.md ## Open") < block.indexOf("BUGS.md ## Fixed"));
});

test("renderBacklogIndexBlock returns a block for a lone Done entry and ignores fenced headings", () => {
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    "# Plans\n## Planned\n_None yet._\n## Done\n### Only (done 2026-10-01)\n```\n### Fake\n```\n",
  );
  const block = renderBacklogIndexBlock(dir) ?? "";
  assert.match(block, /PLANS\.md ## Done \(newest 1\)\n- 5-8: Only\n/);
  assert.doesNotMatch(block, /Fake/);
});

test("renderBacklogIndexBlock re-reads a Done section whose stat changed", () => {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, "PLANS.md"), doneDoc(1));
  assert.match(renderBacklogIndexBlock(dir) ?? "", /newest 1\)/);
  fs.writeFileSync(path.join(dir, "PLANS.md"), doneDoc(3));
  assert.match(renderBacklogIndexBlock(dir) ?? "", /newest 3\)/);
});

test("renderBacklogIndexBlock marks an entry another role has claimed as in flight", () => {
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    "# Plans\n## Planned\n### Volume slider (planned 2026-10-09)\nbody\n## Done\n_None._\n",
  );
  fs.writeFileSync(path.join(dir, "BUGS.md"), "# Bugs\n## Open\n_None yet._\n## Fixed\n_None._\n");
  // `feature` claimed the plan and its merge is queued (the move to Done merges later), so every
  // other role's shared index must read it as taken rather than list it as open work.
  const owner = {
    ...loadRunnerState(dir, "feature"),
    claim: { file: "PLANS.md", key: "volume slider", title: "Volume slider", at: 1, source: "assigned" } as const,
  };
  saveRunnerState(dir, owner);
  const block = renderBacklogIndexBlock(dir) ?? "";
  assert.match(block, /- 3-4: Volume slider \[in flight by feature\]/);
});

test("renderBacklogIndexBlock marks an entry a parallel-work instance has claimed as in flight by that instance", () => {
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    "# Plans\n## Planned\n### Volume slider (planned 2026-10-09)\nbody\n## Done\n_None._\n",
  );
  fs.writeFileSync(path.join(dir, "BUGS.md"), "# Bugs\n## Open\n_None yet._\n## Fixed\n_None._\n");
  // A parallel-work instance's claim lives at .tumwater/state/feature-2.json, which the
  // built-in catalog never names; the shared index must still read it as taken by that
  // instance rather than list the plan as open for every other base to re-implement.
  const owner = {
    ...loadRunnerState(dir, "feature-2"),
    claim: { file: "PLANS.md", key: "volume slider", title: "Volume slider", at: 1, source: "assigned" } as const,
  };
  saveRunnerState(dir, owner);
  const block = renderBacklogIndexBlock(dir) ?? "";
  assert.match(block, /- 3-4: Volume slider \[in flight by feature-2\]/);
});

test("renderBacklogIndexBlock collapses a multi-part series' blocked parts to one line", () => {
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    [
      "# Plans",
      "## Planned",
      "### S, part 1/4: ready (planned 2026-10-01)",
      "body",
      "### S, part 2/4: b (planned 2026-10-02; requires S 1/4 landed)",
      "body",
      "### S, part 3/4: c (planned 2026-10-03; requires S 2/4 landed)",
      "body",
      "### S, part 4/4: d (planned 2026-10-04; requires S 3/4 landed)",
      "body",
      "## Done",
      "_None._",
    ].join("\n"),
  );
  const block = renderBacklogIndexBlock(dir) ?? "";
  // part 1/4 stays eligible on its own line; the three blocked parts collapse to one line that
  // spans from part 2's start (5) to part 4's end (10).
  assert.match(block, /- 3-4: S, part 1\/4: ready\n/);
  assert.match(block, /- 5-10: S, 3 blocked parts \(2\/4–4\/4\) \[blocked: each waits on an earlier part\]/);
  assert.doesNotMatch(block, /part 2\/4: b/);
  assert.doesNotMatch(block, /part 3\/4: c/);
  assert.doesNotMatch(block, /part 4\/4: d/);
});

test("renderBacklogIndexBlock joins non-contiguous blocked parts into separate ranges", () => {
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    [
      "# Plans",
      "## Planned",
      "### S, part 1/5: a (planned 2026-10-01)",
      "body",
      "### S, part 2/5: b (planned 2026-10-02; requires S 1/5 landed)",
      "body",
      "### S, part 3/5: c (planned 2026-10-03)",
      "body",
      "### S, part 4/5: d (planned 2026-10-04; requires S 3/5 landed)",
      "body",
      "### S, part 5/5: e (planned 2026-10-05; requires S 4/5 landed)",
      "body",
      "## Done",
      "_None._",
    ].join("\n"),
  );
  const block = renderBacklogIndexBlock(dir) ?? "";
  assert.match(block, /- 3-4: S, part 1\/5: a\n/);
  assert.match(block, /- 7-8: S, part 3\/5: c\n/);
  assert.match(block, /- 5-12: S, 3 blocked parts \(2\/5, 4\/5–5\/5\) \[blocked: each waits on an earlier part\]/);
});

test("renderBacklogIndexBlock keeps a refused and a claimed blocked part out of the collapsed line", () => {
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    [
      "# Plans",
      "## Planned",
      "### T, part 1/6: a (planned 2026-10-01)",
      "body",
      "### T, part 2/6: b (planned 2026-10-02; requires T 1/6 landed)",
      "**Refused 2026-10-07 by feature: no**",
      "### T, part 3/6: c (planned 2026-10-03; requires T 2/6 landed)",
      "body",
      "### T, part 4/6: d (planned 2026-10-04; requires T 3/6 landed)",
      "body",
      "### T, part 5/6: e (planned 2026-10-05; requires T 4/6 landed)",
      "body",
      "### T, part 6/6: f (planned 2026-10-06; requires T 5/6 landed)",
      "body",
      "## Done",
      "_None._",
    ].join("\n"),
  );
  fs.writeFileSync(path.join(dir, "BUGS.md"), "# Bugs\n## Open\n_None yet._\n## Fixed\n_None._\n");
  // The parallel-work instance `feature` owns part 3/6, so it must keep its own in-flight line
  // instead of being swallowed by the collapsed series.
  const owner = {
    ...loadRunnerState(dir, "feature"),
    claim: { file: "PLANS.md", key: "t, part 3/6: c", title: "T, part 3/6: c", at: 1, source: "assigned" } as const,
  };
  saveRunnerState(dir, owner);
  const block = renderBacklogIndexBlock(dir) ?? "";
  assert.match(block, /- 3-4: T, part 1\/6: a\n/);
  // The refused part and the claimed part keep their own lines and are not counted.
  assert.match(block, /- 5-6: T, part 2\/6: b \[blocked: refused\]/);
  assert.match(block, /- 7-8: T, part 3\/6: c \[blocked: requires T 2\/6\] \[in flight by feature\]/);
  assert.match(block, /- 9-14: T, 3 blocked parts \(4\/6–6\/6\) \[blocked: each waits on an earlier part\]/);
});

test("renderBacklogIndexBlock does not collapse a BUGS.md entry blocked by a plan", () => {
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    "# Plans\n## Planned\n### Base, part 1/2: x (planned 2026-10-01)\nbody\n## Done\n_None._\n",
  );
  fs.writeFileSync(
    path.join(dir, "BUGS.md"),
    [
      "# Bugs",
      "## Open",
      "### SomeBug, part 1/2: b (reported 2026-10-02; requires Base 1/2 landed)",
      "repro",
      "### SomeBug, part 2/2: c (reported 2026-10-03; requires Base 1/2 landed)",
      "repro",
      "## Fixed",
      "_None._",
    ].join("\n"),
  );
  const block = renderBacklogIndexBlock(dir) ?? "";
  assert.match(block, /BUGS\.md ## Open\n- 3-4: SomeBug, part 1\/2: b \[blocked: requires Base 1\/2\]/);
  assert.match(block, /- 5-6: SomeBug, part 2\/2: c \[blocked: requires Base 1\/2\]/);
});

test("renderBacklogIndexBlock returns undefined when the actionable sections are empty", () => {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, "PLANS.md"), "# Plans\n## Planned\n_None yet._\n");
  assert.equal(renderBacklogIndexBlock(dir), undefined);
});

test("groupBlockedSeries groups a series' blocked parts and leaves other rows alone", () => {
  const blocked = { blockedBy: ["x"] };
  const row = (title: string, hold: unknown = blocked, claimer?: string) => ({
    title,
    hold: hold as never,
    claimer,
  });
  const rows = [
    row("S, part 1/4: a", null),
    row("S, part 2/4: b"),
    row("S, part 3/4: c"),
    row("S, part 4/4: d"),
    row("T, part 2/3: lone"),
    row("U, part 2/3: claimed", blocked, "feature-2"),
  ];
  const groups = groupBlockedSeries(rows);
  assert.equal(groups.length, 4);
  assert.deepEqual(groups[0], { kind: "row", row: rows[0] });
  assert.deepEqual(groups[1], { kind: "series", series: "S", rows: rows.slice(1, 4) });
  assert.deepEqual(groups[2], { kind: "row", row: rows[4] });
  assert.deepEqual(groups[3], { kind: "row", row: rows[5] });
});

test("finishedTitle strips the completion stamp from every heading shape", () => {
  const cases: [string, RegExp, string][] = [
    ["X (planned 2026-10-01 by plan; touches src/x) — done 2026-10-03", DONE_DATE_RE, "X"],
    ["P (planned 2026-10-01 by plan; done 2026-10-02)", DONE_DATE_RE, "P"],
    ["Y (found by bugfix 2026-10-01) — fixed 2026-10-02", FIXED_DATE_RE, "Y"],
    ["Y2 (found by bugfix 2026-10-01; fixed 2026-10-02 by bugfix loop)", FIXED_DATE_RE, "Y2"],
    ["Z (split 2026-10-01 from W, now under ## Fixed); fixed 2026-10-04 by bugfix loop)", FIXED_DATE_RE, "Z (split 2026-10-01 from W, now under ## Fixed)"],
    ['V (observed 2026-10-04: status read "npm"), fixed 2026-10-04 by bugfix loop)', FIXED_DATE_RE, 'V (observed 2026-10-04: status read "npm")'],
    ["R (found 2026-10-01) — fixed 2026-10-02, re-landed 2026-10-05", FIXED_DATE_RE, "R"],
    ["U (planned 2026-10-01 by plan)", DONE_DATE_RE, "U"],
    ["T with no stamp", FIXED_DATE_RE, "T with no stamp"],
  ];
  for (const [input, re, want] of cases) {
    const got = finishedTitle(input, re);
    assert.equal(got, want, input);
    assert.equal(re.test(got), false, `dateRe matches the result for ${input}`);
  }
});

test("backlogStructureReason passes a deletion of a genuinely new ## Notes section", async () => {
  const wt = await structureFixture(
    "PLANS.md",
    "## Planned\n\n### A (planned 2026-09-25)\n\n## Notes\n\n### B\n\n## Done\n",
    "## Planned\n\n### A (planned 2026-09-25)\n\n## Done\n",
  );
  assert.equal(await backlogStructureReason(wt, "main", ["PLANS.md"]), undefined);
});

// malformedNeedsReviewFinding is the write-time validator for a `Needs review` hold note
// dropped without its **bold span**. The stage-check integration pins only that a span-less
// note yields a finding; these unit pins cover the branches that check never reaches: the
// fence walk, the non-date skip, the base-line skip, the file guard, the (+N more) tail, and
// the finding's full wording (L7: coverage counts lines executed, not asserted consequences).

test("malformedNeedsReviewFinding flags the span-less note a change adds, naming file and note", () => {
  const base = "# Bugs\n\n## Open\n\n### A bug: details (found by qa 2026-09-30)\n";
  const note = "Needs review 2026-12-22 by coverage: too large for one run";
  const head = `${base}\n${note}\n`;
  assert.equal(
    malformedNeedsReviewFinding("BUGS.md", head, base),
    'BUGS.md adds a "Needs review" hold note without the **bold span** its template requires' +
      ' — the note is written the one way a model can miss the reader.' +
      ' Write it as **Needs review <date> by <role>: <why>**.' +
      ` The note: ${note}`,
  );
});

test("malformedNeedsReviewFinding never flags a span-less note quoted inside a fenced block", () => {
  const base = "# Bugs\n\n## Open\n";
  const head = `${base}\n\`\`\`\nNeeds review 2026-12-22 by coverage: too large for one run\n\`\`\`\n`;
  assert.equal(malformedNeedsReviewFinding("BUGS.md", head, base), undefined);
});

test("malformedNeedsReviewFinding skips a Needs-review mention whose word is not a date", () => {
  const base = "# Plans\n\n## Planned\n";
  const head = `${base}\nNeeds review soon by the director\n`;
  assert.equal(malformedNeedsReviewFinding("PLANS.md", head, base), undefined);
});

test("malformedNeedsReviewFinding skips a note the base already held and guards the file name", () => {
  const note = "Needs review 2026-12-22 by coverage: too large for one run";
  // A file this validator does not guard is never flagged, whatever it holds.
  assert.equal(malformedNeedsReviewFinding("QUESTIONS.md", `## Open\n\n${note}\n`, ""), undefined);
  // A note the merge-base already held is carried by the change, not added by it.
  const bugsBase = `# Bugs\n\n## Open\n\n${note}\n`;
  const bugsHead = `# Bugs\n\n## Open\n\n${note}\n\n**Symptom:** it broke.\n`;
  assert.equal(malformedNeedsReviewFinding("BUGS.md", bugsHead, bugsBase), undefined);
});

test("malformedNeedsReviewFinding names the first three span-less notes and counts the rest", () => {
  const base = "# Bugs\n\n## Open\n";
  const notes = [
    "Needs review 2026-12-01 by coverage: one",
    "Needs review 2026-12-02 by coverage: two",
    "Needs review 2026-12-03 by coverage: three",
    "Needs review 2026-12-04 by coverage: four",
  ];
  const head = `${base}\n${notes.join("\n")}\n`;
  assert.equal(
    malformedNeedsReviewFinding("BUGS.md", head, base),
    'BUGS.md adds a "Needs review" hold note without the **bold span** its template requires' +
      ' — the note is written the one way a model can miss the reader.' +
      ' Write it as **Needs review <date> by <role>: <why>**.' +
      ` The note: ${notes[0]}; ${notes[1]}; ${notes[2]} (+1 more)`,
  );
});
