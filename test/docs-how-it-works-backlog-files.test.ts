/** docs/how-it-works.md's "The backlog files" section pins — the guard that keeps the operator
 * guide's archive-lifecycle, retired-shape, duplicate-plan and close-class claims from drifting
 * from the code that emits them. Each test extracts the quoted claim from the section prose with
 * a named regex and compares it against the emitting function's own output over a fixture (the
 * fixture's backlog files, the fixture's merge sides, the fixture's refusal note) or against the
 * charter/source text that carries the claim, never by recomputing an expected value from the
 * code under test. Anchors: FINISHED_ARCHIVES and archiveTemplate/archiveFinishedText
 * (src/backlog/backlog-archive.ts, src/backlog/backlog-md.ts), the run-stage sweep-before-commit
 * order (src/run/run-stage.ts), the team-start and CLI archive wiring (src/orchestrator/
 * orchestrator.ts, src/cli.ts, src/cli/cli-backlog.ts), checkLiveFinished
 * (src/doctor/doctor-backlog-plans.ts), the finished readers (src/backlog/backlog.ts), the
 * entry-level conflict merge (src/merge/merge-backlog-conflicts.ts), the retired stamp and
 * stranded rules (src/backlog/backlog-structure.ts), the retire writer
 * (src/backlog/backlog-write-retire.ts), the dependency graph (src/backlog/backlog-parts.ts),
 * the duplicate-plans builders (src/backlog/backlog-structure.ts), the stale-refusal self-heal
 * and its poll wiring (src/backlog/backlog-self-heal.ts, src/orchestrator/orchestrator-poll.ts),
 * the release holds (src/backlog/backlog-release.ts), the refused alert
 * (src/ui/team-alert-backlog.ts), and the role charters and shared scope rule (src/roles/
 * role-catalog.ts, src/roles/role-guidance.ts, src/prompt/prompt.ts). A failure names the doc
 * phrase it pinned, so the stale sentence points at itself. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  archiveFinishedOnMain,
  archiveFinishedText,
  archiveTemplate,
} from "../src/backlog/backlog-archive.js";
import { BACKLOG_FILES, FINISHED_ARCHIVES, finishedArchiveOf, sectionSpan } from "../src/backlog/backlog-md.js";
import {
  DONE_DATE_RE,
  FINISHED_PLAN_RE,
  RETIRED_DATE_RE,
  donePlanEntries,
  fixedBugEntries,
  finishedFiles,
  isRetiredTitle,
  sectionCompletionDates,
} from "../src/backlog/backlog.js";
import {
  duplicatePlannedEntries,
  renderDuplicatePlansBlock,
  strandedPlanEntries,
} from "../src/backlog/backlog-structure.js";
import { entryKey, partKey, planDependencyProblems } from "../src/backlog/backlog-parts.js";
import { checkLiveFinished } from "../src/doctor/doctor-backlog-plans.js";
import { mergeBacklogEntries, resolveInsertOnlyText } from "../src/merge/merge-backlog-conflicts.js";
import { releaseStaleRefusals } from "../src/backlog/backlog-self-heal.js";
import { newPollState, pollRefusalHeal } from "../src/orchestrator/orchestrator-poll.js";
import { liftedNotePhrase, tryReleaseEntry } from "../src/backlog/backlog-release.js";
import { refusedEntries } from "../src/backlog/backlog-eligibility.js";
import { buildBacklogAlerts } from "../src/ui/team-alert-backlog.js";
import { retirePlan } from "../src/backlog/backlog-write-retire.js";
import { PLAN_DEFECT_MARKER, PLAN_DEFECT_NOTE, RETIRED_NOTE } from "../src/roles/role-guidance.js";
import { ROLES } from "../src/roles/role-catalog.js";
import { makeRepo, seedCommit, sh, tmpdir } from "./fixtures/repo-fixtures.js";
import { quotedClaim } from "./helpers/doc-claims.js";
import { fileUnder } from "./helpers/repo-root.js";

const DOC = fileURLToPath(new URL("../../docs/how-it-works.md", import.meta.url));
const REPO = fileURLToPath(new URL("../..", import.meta.url));

/** The "The backlog files" subsection's prose — from its `### The backlog files` heading to the
 * next `## ` heading, whitespace-collapsed so a sentence wrapped across lines still matches one
 * regex. The guard fails the file (not silently passes) when the heading moved or the section
 * is gone. */
const raw = fs.readFileSync(DOC, "utf8");
const section = /^### The backlog files\n([\s\S]*?)(?=^## )/m.exec(raw)?.[1] ?? "";
test("the `### The backlog files` section exists in docs/how-it-works.md", () => {
  assert.notEqual(section, "", "docs/how-it-works.md: the `### The backlog files` section is gone — the heading moved");
});
const text = section.replace(/\s+/g, " ");

/** Find one quoted claim in the section prose; the failure names the phrase so a moved sentence
 * fails pointing at itself. */
function quoted(label: string, re: RegExp): RegExpMatchArray {
  return quotedClaim(text, label, re);
}

/** Whitespace-collapsed text: the charters and the shared scope rule are template literals that
 * wrap their sentences across lines, so a phrase check must not depend on the wrap points. */
const flat = (s: string): string => s.replace(/\s+/g, " ");

/** A role's charter (its `find` text), whitespace-collapsed for phrase checks. */
const charter = (id: string): string => flat(ROLES.find((r) => r.id === id)!.find);

/** A PLANS.md fixture whose ## Done holds `done` (an entry block list joined by blank lines). */
const plansDoc = (done: string): string =>
  `# Plans\n\nIntro.\n\n## Planned\n\n### Open plan (planned 2026-12-01)\n\nBody.\n\n## Done\n\n${done}`;

test("the section's archive files and headings are FINISHED_ARCHIVES' rows, newest first", () => {
  const match = quoted(
    "docs/how-it-works.md backlog files: the archive-files sentence",
    /Finished plans and fixed bugs live in ([A-Z-]+\.md) and ([A-Z-]+\.md), newest first, under the same `## ([A-Za-z]+)` and `## ([A-Za-z]+)` headings/,
  );
  assert.deepEqual(FINISHED_ARCHIVES.map((a) => a.archive), [match[1], match[2]],
    "the doc's archive file names drifted from FINISHED_ARCHIVES");
  assert.deepEqual(FINISHED_ARCHIVES.map((a) => a.section), [match[3], match[4]],
    "the doc's archive headings drifted from FINISHED_ARCHIVES' sections");
  assert.deepEqual(FINISHED_ARCHIVES.map((a) => a.file), ["PLANS.md", "BUGS.md"],
    "the archives' live files drifted from the doc's first sentence");
  // "newest first" and "the same headings": a fresh archive template says so and carries the
  // section heading, and a moved entry lands above the archive's existing ones.
  const spec = finishedArchiveOf("PLANS.md");
  const template = archiveTemplate(spec);
  assert.ok(template.includes("newest first"), "the archive template no longer says newest first");
  assert.ok(sectionSpan(template.split("\n"), spec.section) !== null,
    "the archive template no longer carries the section heading its entries sit under");
  const archive = `${template}\n### Old (planned 2026-11-01, done 2026-11-02)\n\nOld.\n`;
  const live = plansDoc("### Fresh (planned 2026-12-01, done 2026-12-13)\n\nF.\n");
  const move = archiveFinishedText(live, archive, spec, { baseKeys: new Set() });
  assert.ok(move, "the fixture's finished entry no longer moves");
  assert.deepEqual(move.titles, ["Fresh (planned 2026-12-01, done 2026-12-13)"]);
  assert.ok(move.archive.indexOf("### Fresh") < move.archive.indexOf("### Old"),
    "the moved entry no longer sits above the archive's existing ones — not newest first");
});

test("the section's commit-time move is wired right before the run's commit", () => {
  quoted(
    "docs/how-it-works.md backlog files: the commit-time sweep sentence",
    /tumwater moves the entries a change added there into the archive right before that change commits/,
  );
  const stage = fileUnder(REPO, "src/run/run-stage.ts");
  const sweep = stage.indexOf("await archiveNewFinishedEntries(ctx.wt, ctx.mainBranch)");
  const commit = stage.indexOf("const commit = await commitAll(ctx.wt, message)");
  assert.ok(sweep >= 0, "run-stage.ts no longer runs the commit-time archive sweep");
  assert.ok(commit >= 0 && sweep < commit,
    "run-stage.ts no longer sweeps the archive right before the run's commit");
  // "the entries a change added": an entry its base did not hold moves; one the base held stays.
  // The archive already exists, so the sweep may leave the base's entry in the live section.
  const spec = finishedArchiveOf("PLANS.md");
  const live = plansDoc(
    "### Added (planned 2026-12-02, done 2026-12-13)\n\nA.\n\n### Held (planned 2026-11-01, done 2026-11-02)\n\nH.\n",
  );
  const move = archiveFinishedText(live, archiveTemplate(spec), spec, {
    baseKeys: new Set(["Held (planned 2026-11-01, done 2026-11-02)"]),
  });
  assert.ok(move);
  assert.deepEqual(move.titles, ["Added (planned 2026-12-02, done 2026-12-13)"],
    "the sweep no longer moves exactly the entries its base did not hold");
  assert.ok(move.live.includes("### Held") && !move.live.includes("### Added"),
    "the sweep no longer leaves the base's entry in the live section");
});

test("the section's paste-then-move guidance matches the feature charter's move steps", () => {
  quoted(
    "docs/how-it-works.md backlog files: the roles-paste sentence",
    /Roles still paste a finished entry under the live file's heading/,
  );
  const feature = charter("feature");
  assert.ok(feature.includes("paste it as the first entry under the file's existing `## Done` heading"),
    "the feature charter no longer tells the role to paste under the live file's heading");
  assert.ok(feature.includes("tumwater moves the pasted entry to the top of PLANS-DONE.md"),
    "the feature charter no longer tells the role that tumwater moves the pasted entry");
});

test("the section's start and archive commands are wired to the bulk archive", () => {
  quoted(
    "docs/how-it-works.md backlog files: the start-and-archive sentence",
    /`tumwater start` moves anything else still there in one commit on main, such as legacy history or a hand commit's move, and so does `tumwater archive`/,
  );
  assert.ok(fileUnder(REPO, "src/orchestrator/orchestrator.ts").includes("await archiveAtTeamStart(root)"),
    "team start no longer calls the bulk archive");
  const cli = fileUnder(REPO, "src/cli.ts");
  assert.ok(cli.includes('archive: (root, _command, args) => cmdArchiveCase(root, args)'),
    "the CLI command table no longer dispatches `archive`");
  assert.ok(cli.includes("cmdArchive(root, args)"),
    "the archive command no longer reaches cmdArchive");
  assert.ok(fileUnder(REPO, "src/cli/cli-backlog.ts").includes("await archiveFinishedOnMain(root, { lockTimeoutMs: MERGE_LOCK_WAIT_MS })"),
    "cmdArchive no longer runs the committed bulk archive");
});

test("the bulk archive moves the live section's remaining history in one commit on main", async () => {
  const root = makeRepo();
  fs.mkdirSync(path.join(root, ".tumwater"), { recursive: true });
  seedCommit(
    root,
    "PLANS.md",
    plansDoc("### Old A (planned 2026-11-01, done 2026-11-02)\n\nA.\n\n### Old B (planned 2026-11-03, done 2026-11-04)\n\nB.\n"),
    "legacy history",
  );
  const before = sh(root, "git", "rev-parse", "HEAD");
  const outcome = await archiveFinishedOnMain(root);
  assert.ok(outcome.status === "archived", `the bulk archive no longer archives the fixture: ${JSON.stringify(outcome)}`);
  assert.equal(outcome.commit, sh(root, "git", "rev-parse", "HEAD"), "the outcome's commit is not HEAD");
  assert.equal(sh(root, "git", "rev-list", "--count", `${before}..HEAD`), "1",
    "the bulk archive no longer moves the live section in one commit on main");
  const touched = sh(root, "git", "diff", "--name-only", before, "HEAD").split("\n").sort();
  assert.deepEqual(touched, ["PLANS-DONE.md", "PLANS.md"], "the one commit no longer touches the live file and its archive");
  const live = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.ok(!live.includes("### Old A") && !live.includes("### Old B"),
    "the bulk archive no longer moves anything else still in the live section");
  const archived = fs.readFileSync(path.join(root, "PLANS-DONE.md"), "utf8");
  assert.ok(archived.includes("### Old A") && archived.includes("### Old B"),
    "the moved history is not in the archive file");
});

test("the section's doctor warning names tumwater archive while a live file holds finished entries", () => {
  quoted(
    "docs/how-it-works.md backlog files: the doctor sentence",
    /`tumwater doctor` warns while a live file still holds finished entries/,
  );
  const root = tmpdir();
  fs.writeFileSync(path.join(root, "PLANS.md"), plansDoc("### Held (planned 2026-11-01, done 2026-11-02)\n\nH.\n"));
  const out = checkLiveFinished(root);
  assert.equal(out.level, "warn", "checkLiveFinished no longer warns while a live file holds a finished entry");
  assert.ok(out.detail.includes("`tumwater archive`"),
    `the doctor warning no longer names tumwater archive: ${out.detail}`);
  // The row counts the fixture's own entry: one finished entry under PLANS.md's ## Done.
  assert.ok(out.detail.includes("PLANS.md ## Done holds 1 finished entry"),
    `the doctor warning no longer counts the fixture's finished entry: ${out.detail}`);
  const clean = tmpdir();
  fs.writeFileSync(path.join(clean, "PLANS.md"), plansDoc(""));
  assert.equal(checkLiveFinished(clean).level, "ok",
    "checkLiveFinished no longer reports ok when no live file holds finished entries");
});

test("the section's readers read the live section and then the archive, never the archive whole", () => {
  const sentence = quoted(
    "docs/how-it-works.md backlog files: the readers sentence",
    /Nothing reads an archive file whole: the dashboards, the report and `plan\|bug --list --done` read the live section and then the archive, and roles search the archives or read one entry by its line range/,
  );
  assert.ok(sentence, "the readers sentence moved");
  const spec = finishedArchiveOf("PLANS.md");
  const template = archiveTemplate(spec);
  assert.ok(template.includes("Never read it whole"),
    "the archive template no longer tells readers never to read it whole");
  assert.ok(template.includes("read one entry by its line range"),
    "the archive template no longer offers reading one entry by its line range");
  // The `--done` reader's order over a fixture: the live section's entries first, then the
  // archive's, and a capped (dashboard) read stays capped with the live section's entry first.
  const root = tmpdir();
  fs.writeFileSync(
    path.join(root, "PLANS.md"),
    "# Plans\n\n## Planned\n\n_None yet._\n\n## Done\n\n### Live (planned 2026-12-01, done 2026-12-10 by the feature role)\n\nL.\n",
  );
  fs.writeFileSync(
    path.join(root, "PLANS-DONE.md"),
    `${template}\n### Old (planned 2026-11-01, done 2026-11-02)\n\nO.\n\n### Retired (planned 2026-11-03, retired 2026-11-04 by the plan role)\n\nR.\n`,
  );
  assert.deepEqual(
    donePlanEntries(root).map((e) => e.title),
    [
      "Live (planned 2026-12-01, done 2026-12-10 by the feature role)",
      "Old (planned 2026-11-01, done 2026-11-02)",
      "Retired (planned 2026-11-03, retired 2026-11-04 by the plan role)",
    ],
    "the finished reader no longer reads the live section and then the archive",
  );
  assert.deepEqual(donePlanEntries(root, 1).map((e) => e.title),
    ["Live (planned 2026-12-01, done 2026-12-10 by the feature role)"],
    "the capped finished read no longer bounds the archive clone");
  // The bug twin reads BUGS.md's live section then BUGS-FIXED.md.
  fs.writeFileSync(
    path.join(root, "BUGS.md"),
    "# Bugs\n\n## Open\n\n_None yet._\n\n## Fixed\n\n### Live bug (found by the qa role 2026-12-01) — fixed 2026-12-10 by the bugfix role\n\nL.\n",
  );
  fs.writeFileSync(
    path.join(root, "BUGS-FIXED.md"),
    `${archiveTemplate(finishedArchiveOf("BUGS.md"))}\n### Old bug (found by the qa role 2026-11-01) — fixed 2026-11-02 by the bugfix role\n\nO.\n`,
  );
  assert.deepEqual(
    fixedBugEntries(root).map((e) => e.title),
    [
      "Live bug (found by the qa role 2026-12-01) — fixed 2026-12-10 by the bugfix role",
      "Old bug (found by the qa role 2026-11-01) — fixed 2026-11-02 by the bugfix role",
    ],
    "the fixed-bug reader no longer reads the live section and then the archive",
  );
  // The report walks the live file then its archive, per file, counting completion dates.
  assert.deepEqual(finishedFiles("PLANS.md"), ["PLANS.md", "PLANS-DONE.md"],
    "the report's finished-file walk no longer pairs the live file with its archive");
  assert.deepEqual(finishedFiles("BUGS.md"), ["BUGS.md", "BUGS-FIXED.md"],
    "the report's finished-file walk no longer pairs the live file with its archive");
});

test("the section's report features-done counts only built plans, retired stamps excluded", () => {
  quoted(
    "docs/how-it-works.md backlog files: the features-done sentence",
    /`done` keeps meaning built — the report's features-done counts only built plans/,
  );
  const root = tmpdir();
  fs.writeFileSync(
    path.join(root, "PLANS.md"),
    "# Plans\n\n## Planned\n\n_None yet._\n\n## Done\n\n### Built (planned 2026-12-01, done 2026-12-10 by the feature role)\n\nB.\n",
  );
  fs.writeFileSync(
    path.join(root, "PLANS-DONE.md"),
    `${archiveTemplate(finishedArchiveOf("PLANS.md"))}\n### Retired (planned 2026-11-03, retired 2026-11-04 by the plan role)\n\nR.\n\n### Older (planned 2026-10-01, done 2026-10-02 by the feature role)\n\nO.\n`,
  );
  // The live file's built entry first, then the archive's built entry; the retired stamp is not
  // a done date, so features-done never counts it.
  const dates = finishedFiles("PLANS.md").flatMap((f) => sectionCompletionDates(root, f, "Done", DONE_DATE_RE));
  assert.deepEqual(dates, ["2026-12-10", "2026-10-02"],
    "the report's completion read no longer counts built plans only, live section then archive");
});

test("the section's finished-vs-open readers accept retired, and a retired part dangles", () => {
  quoted(
    "docs/how-it-works.md backlog files: the retired-acceptance sentence",
    /but every reader that tells finished entries from open ones accepts `retired`: a `## Done` entry with a retired stamp is not stranded, and a `requires … landed` clause naming a retired part counts as dangling, so the change that retires a part must point its dependents at the survivor/,
  );
  // The finished-from-open keying accepts both stamps with their dates.
  assert.ok(FINISHED_PLAN_RE.test("T (planned 2026-12-01, done 2026-12-05 by the feature role)"),
    "FINISHED_PLAN_RE no longer accepts a done stamp");
  assert.ok(FINISHED_PLAN_RE.test("T (planned 2026-12-01, retired 2026-12-05 by the plan role)"),
    "FINISHED_PLAN_RE no longer accepts a retired stamp");
  assert.equal(RETIRED_DATE_RE.exec("T (planned 2026-12-01, retired 2026-12-05 by the plan role)")?.[1], "2026-12-05",
    "RETIRED_DATE_RE no longer extracts the retired stamp's date");
  assert.ok(isRetiredTitle("T (planned 2026-12-01, retired 2026-12-05 by the plan role)"),
    "isRetiredTitle no longer accepts the , retired … form");
  assert.ok(!isRetiredTitle("T (planned 2026-12-01, done 2026-12-05 by the feature role)"),
    "isRetiredTitle now accepts a done heading");
  // A retired-stamped ## Done entry is not stranded; an un-stamped planned-dated one is. The
  // retired copy carries the doc's `; retired …` form, so the stranding rule's own delimiter
  // class is measured, not just the readers'.
  const md = "# Plans\n\n## Planned\n\n_None yet._\n\n## Done\n\n" +
    "### Retired copy (planned 2026-12-01 by the plan role; retired 2026-12-05 by the plan role)\n\nbody\n\n" +
    "### Unstamped (planned 2026-12-06 by the plan role)\n\nbody\n";
  assert.deepEqual(
    strandedPlanEntries(md).map((s) => s.title),
    ["Unstamped (planned 2026-12-06 by the plan role)"],
    "the stranded rule no longer spares a retired-stamped ## Done entry",
  );
  // A requires clause naming a retired part dangles; naming a built part does not.
  const planned = [{
    title: "Garden, part 2/2: Hierarchical Light (planned 2026-12-01 by the plan role; requires Garden part 1/2 landed)",
    body: "",
  }];
  const retired = planDependencyProblems(
    planned,
    ["Garden, part 1/2: Soil (planned 2026-11-30 by the plan role, retired 2026-12-01 by the plan role)"],
  );
  assert.equal(retired.dangling.length, 1, "a requires clause naming a retired part no longer counts as dangling");
  assert.equal(retired.dangling[0]?.title, planned[0]!.title);
  const built = planDependencyProblems(
    planned,
    ["Garden, part 1/2: Soil (planned 2026-11-30 by the plan role) — done 2026-12-02 by the feature role"],
  );
  assert.equal(built.dangling.length, 0, "a requires clause naming a built part now counts as dangling");
  // The retiring change points its dependents at the survivor — the plan charter says so.
  assert.ok(charter("plan").includes("at the survivor"),
    "the plan charter no longer tells the plan role to point requires clauses at the survivor");
});

test("the section's duplicate-plans block is the markdown-only duplicate rule's output", () => {
  quoted(
    "docs/how-it-works.md backlog files: the duplicate-plans sentence",
    /Duplicate `## Planned` entries — two copies sharing an entry key or a series part label, found by reading the markdown alone — are shown to the plan role in its prompt's `<duplicate-plans>` block, which it retires before planning anything new/,
  );
  // Two copies sharing an entry key (the same heading, different stamps): one group, found by
  // reading the markdown string alone — no root, no git.
  const keyMd = "# Plans\n\n## Planned\n\n" +
    "### Standalone plan (planned 2026-12-01 by the plan role)\n\nA.\n\n" +
    "### Standalone plan (planned 2026-12-03 by the plan role)\n\nB.\n";
  const keyGroups = duplicatePlannedEntries(keyMd);
  assert.equal(keyGroups.length, 1, "the entry-key duplicate rule no longer finds the fixture's pair");
  assert.equal(keyGroups[0]?.key, entryKey("Standalone plan"), "the group's key is no longer the shared entry key");
  assert.deepEqual(keyGroups[0]?.titles, [
    "Standalone plan (planned 2026-12-01 by the plan role)",
    "Standalone plan (planned 2026-12-03 by the plan role)",
  ], "the group's copies are no longer listed in file order");
  // Two copies sharing a series part label under different headings: the part-label identity.
  const partMd = "# Plans\n\n## Planned\n\n" +
    "### Garden, part 2/2: Light (planned 2026-12-02 by the plan role)\n\nC.\n\n" +
    "### Garden, part 2/2: Beam (planned 2026-12-04 by the plan role)\n\nD.\n";
  const partGroups = duplicatePlannedEntries(partMd);
  assert.equal(partGroups.length, 1, "the series-part-label rule no longer finds the fixture's pair");
  assert.equal(partGroups[0]?.key, partKey("Garden", "2"), "the group's key is no longer the shared part label");
  // The plan role's block carries the copies and the retire-before-planning rule.
  const root = tmpdir();
  fs.writeFileSync(path.join(root, "PLANS.md"), partMd);
  const block = renderDuplicatePlansBlock(root);
  assert.ok(block !== undefined, "renderDuplicatePlansBlock no longer renders a block for the fixture's duplicates");
  assert.ok(block.includes("<duplicate-plans>") && block.includes("</duplicate-plans>"),
    "the duplicate block no longer carries the <duplicate-plans> tags the doc names");
  assert.ok(block.includes("found by reading") && block.includes("markdown alone"),
    "the duplicate block no longer says the duplicates are found by reading the markdown alone");
  assert.ok(
    block.includes("Garden, part 2/2: Light (planned 2026-12-02 by the plan role)") &&
      block.includes("Garden, part 2/2: Beam (planned 2026-12-04 by the plan role)"),
    "the duplicate block no longer lists the fixture's copies",
  );
  const plan = charter("plan");
  assert.ok(plan.includes("Retire every other copy"),
    "the plan charter no longer tells the plan role to retire every extra copy");
  assert.ok(plan.includes("before planning anything new"),
    "the plan charter no longer says the duplicate retire happens before planning anything new");
});

test("the section's entry-level conflict merge settles different-entry sides and bails on the same entry", () => {
  quoted(
    "docs/how-it-works.md backlog files: the conflict-merge sentence",
    /When a merge or a revision conflicts in one of the three live files and each side only added, removed or edited different `### ` entries, tumwater merges the entries itself; the same entry edited on both sides still goes to the conflict resolver/,
  );
  const block = (planned: string): string => `# Plans\n\n## Planned\n\n${planned}`;
  const entry = (title: string, body: string): string => `### ${title}\n\n${body}\n`;
  // Each side edited or added different entries: the merge settles entry by entry.
  const base = block(entry("A (planned 2026-12-01)", "Original."));
  const ours = block(entry("A (planned 2026-12-01)", "Edited by main.") + entry("B (planned 2026-12-02)", "New from main."));
  const theirs = block(entry("A (planned 2026-12-01)", "Edited by main.") + entry("C (planned 2026-12-03)", "New from the change."));
  const merged = mergeBacklogEntries(base, ours, theirs);
  assert.ok(merged !== null, "the entry-level merge no longer settles different-entry sides");
  assert.ok(merged.includes("Edited by main.") && merged.includes("### B") && merged.includes("### C"),
    "the settled merge no longer keeps both sides' edits and additions");
  assert.ok(!merged.includes("Original."), "the settled merge no longer drops the base text both sides replaced");
  // One side removed an entry, the other edited a different one: the removal stands.
  const removed = mergeBacklogEntries(
    block(entry("A (planned 2026-12-01)", "A.") + entry("B (planned 2026-12-02)", "B.")),
    block(entry("B (planned 2026-12-02)", "B.")),
    block(entry("B (planned 2026-12-02)", "Edited by the change.")),
  );
  assert.ok(removed !== null && !removed.includes("### A") && removed.includes("Edited by the change."),
    "the entry-level merge no longer keeps one side's removal beside the other's edit");
  // The same entry edited on both sides: null — the file goes to the conflict resolver.
  assert.equal(
    mergeBacklogEntries(
      block(entry("A (planned 2026-12-01)", "Original.")),
      block(entry("A (planned 2026-12-01)", "Edited by main.")),
      block(entry("A (planned 2026-12-01)", "Edited by the change.")),
    ),
    null,
    "a same-entry conflict no longer goes to the conflict resolver",
  );
  // The insert-only hunk shape settles too: both sides' entries at one spot, no markers left.
  const hunk = "## Done\n\n<<<<<<<\n### Ours (planned 2026-12-01)\n\nbody\n|||||||\n=======\n### Theirs (planned 2026-12-02)\n\nbody\n>>>>>>>\n";
  const resolved = resolveInsertOnlyText(hunk);
  assert.ok(resolved !== null, "the insert-only hunk no longer settles");
  assert.ok(resolved.includes("### Ours") && resolved.includes("### Theirs") && !resolved.includes("<<<<<<<"),
    "the settled insert-only hunk no longer keeps both sides without markers");
  // "one of the three live files": the resolver's file set carries the doc's three, and the
  // entry-level merge never touches the archive files.
  for (const file of ["PLANS.md", "BUGS.md", "QUESTIONS.md"]) {
    assert.ok(BACKLOG_FILES.has(file), `BACKLOG_FILES no longer carries ${file}, one of the doc's three live files`);
  }
  assert.ok(
    fileUnder(REPO, "src/merge/merge-backlog-conflicts.ts").includes("if (FINISHED_ARCHIVES.some((a) => a.archive === file)) return null;"),
    "the entry-level merge no longer excludes the archive files",
  );
});

test("the section's retired shape is the stamp forms the rule accepts and the writer leaves", () => {
  const match = quoted(
    "docs/how-it-works.md backlog files: the retired-shape sentence",
    /A plan closed without being built is retired: it moves to `## Done` with a `retired YYYY-MM-DD` heading stamp \(`, retired …`, `; retired …` or `…\) — retired …\)`\) and a first body line reading `([^`]+)`/,
  );
  assert.equal(match[1], RETIRED_NOTE,
    "the doc's quoted first body line drifted from the shared RETIRED_NOTE template");
  // The doc's three stamp forms each carry a retired date the rule accepts, introduced by the
  // doc's own delimiter (comma, semicolon, or the em dash after a closed parenthetical).
  for (const form of [
    "T (planned 2026-12-01 by the plan role, retired 2026-12-05 by the plan role)",
    "T (planned 2026-12-01 by the plan role; retired 2026-12-05 by the plan role)",
    "T (planned 2026-12-01 by the plan role) — retired 2026-12-05 by the plan role",
  ]) {
    assert.ok(isRetiredTitle(form), `the retired-stamp rule no longer accepts the doc's form: ${form}`);
  }
  // A prose mention without a structural delimiter is not a stamp.
  assert.ok(!isRetiredTitle("T (planned 2026-12-01 by the plan role) — see the retired 2026-12-05 discussion above"),
    "isRetiredTitle now accepts a prose mention");
  // The retire writer leaves exactly that shape: the entry moves to ## Done, the heading carries
  // the `, retired …` stamp, and the first body line reads the writer's Retired note.
  const root = makeRepo();
  const file = path.join(root, "PLANS.md");
  fs.writeFileSync(
    file,
    "# Plans\n\n## Planned\n\n### Dup (planned 2026-12-01 by the plan role)\n\nbody dup\n\n## Done\n\n_None yet._\n",
  );
  const retired = retirePlan(root, 1, 'duplicate of "Kept"');
  const lines = fs.readFileSync(file, "utf8").split("\n");
  const at = lines.findIndex((l) => l.startsWith("### Dup"));
  assert.ok(at >= 0, "the retired entry is gone from the file");
  assert.ok(lines.slice(0, at).some((l) => l === "## Done"), "the retired entry no longer sits under ## Done");
  assert.ok(isRetiredTitle(lines[at]!), "the writer's heading no longer carries a stamp the rule accepts");
  assert.equal(RETIRED_DATE_RE.exec(lines[at]!)?.[1], retired.retiredOn,
    "the writer's stamp date drifted from its returned retiredOn");
  const note = lines.slice(at + 1).find((l) => l.trim() !== "");
  assert.equal(note, `**Retired ${retired.retiredOn} by the user: duplicate of "Kept"**`,
    "the writer's first body line drifted from the shape the doc quotes");
});

test("the section's plan-defect close is the feature charter's hand-back, not a refusal", () => {
  quoted(
    "docs/how-it-works.md backlog files: the plan-defect sentence",
    /A plan with nothing to build — its deliverable already exists, another entry already carries it, or a measurement disproves it — is a plan defect: the feature role hands it back to the plan role with the plan-defect note naming the evidence, and the plan role checks the evidence and retires the entry/,
  );
  const feature = charter("feature");
  for (const phrase of [
    "a plan with nothing to build",
    "deliverable already exists",
    "another entry already carries",
    "measurement disproves",
  ]) {
    assert.ok(feature.includes(phrase), `the feature charter no longer names the plan-defect trigger: ${phrase}`);
  }
  assert.ok(feature.includes(PLAN_DEFECT_NOTE),
    "the feature charter no longer carries the plan-defect note template the doc describes");
  assert.equal(PLAN_DEFECT_MARKER, "plan defect", "the plan-defect marker drifted");
  // The shared role-prompt rules carry the hand-back and the Refused reservation; the common
  // rules' template is private, so the claim is pinned on the source that emits every prompt.
  const promptSrc = flat(fileUnder(REPO, "src/prompt/prompt.ts"));
  assert.ok(promptSrc.includes("is a plan defect, not a refusal: hand it back to the plan role"),
    "the shared prompt rules no longer route a nothing-to-build plan back as a plan defect");
  assert.ok(promptSrc.includes("is reserved for a product or design decision that is the user's to make"),
    "the shared prompt rules no longer reserve Refused for the user's product or design decision");
  const plan = charter("plan");
  assert.ok(plan.includes(PLAN_DEFECT_MARKER), "the plan charter no longer reads the plan-defect marker");
  assert.ok(plan.includes("check that first with grep"),
    "the plan charter no longer tells the plan role to check the evidence first");
  assert.ok(plan.includes("retire the entry"), "the plan charter no longer tells the plan role to retire the entry");
  assert.ok(plan.includes(RETIRED_NOTE), "the plan charter no longer carries the retired note template");
});

test("the section's refused set is covered by the refused-entries alert and the release holds", () => {
  quoted(
    "docs/how-it-works.md backlog files: the refused-set sentence",
    /A `Refused` note is reserved for a product or design decision that is the user's to make; the refused-entries alert and `plan\|bug --release` cover that set/,
  );
  const root = makeRepo();
  fs.writeFileSync(
    path.join(root, "PLANS.md"),
    "# Plans\n\n## Planned\n\n" +
      "### One (planned 2026-12-01 by the plan role)\n\n**Refused 2026-12-01 by feature: a product decision is the user's**\n\n" +
      "### Two (planned 2026-12-02 by the plan role)\n\n**Needs review 2026-12-02 by feature: anchors stale**\n\n" +
      "### Three (planned 2026-12-03 by the plan role)\n\nplain\n\n## Done\n\n_None yet._\n",
  );
  const refused = refusedEntries(root);
  assert.deepEqual(refused.map((r) => r.title), ["One (planned 2026-12-01 by the plan role)"],
    "refusedEntries no longer collects exactly the fixture's Refused-noted entry");
  const alerts = buildBacklogAlerts({ questions: [], refused });
  const alert = alerts.find((a) => a.key === "refused");
  assert.ok(alert, "buildBacklogAlerts no longer emits the refused-entries alert the doc names");
  // `plan --release` lifts the refused hold and the needs-review hold, and refuses a plain entry.
  const liftedRefused = tryReleaseEntry(root, "plan", 1, "One (planned 2026-12-01 by the plan role)");
  assert.ok(liftedRefused.status === "released", "the fixture's Refused entry no longer releases");
  assert.equal(liftedRefused.lifted, "refused", "the release no longer reports the lifted hold kind");
  const liftedReview = tryReleaseEntry(root, "plan", 2, "Two (planned 2026-12-02 by the plan role)");
  assert.ok(liftedReview.status === "released", "the fixture's Needs-review entry no longer releases");
  assert.equal(liftedReview.lifted, "needs-review", "the release no longer reports the needs-review hold kind");
  const plain = tryReleaseEntry(root, "plan", 3, "Three (planned 2026-12-03 by the plan role)");
  assert.equal(plain.status, "not_refused", "a plain entry no longer refuses the release");
  assert.equal(liftedNotePhrase("refused"), "the Refused notes", "the refused lifted-phrase drifted");
  assert.equal(liftedNotePhrase("needs-review"), "the Needs review notes", "the needs-review lifted-phrase drifted");
});

test("the section's next-poll lift is the poll's interval-gated stale-refusal self-heal", async () => {
  quoted(
    "docs/how-it-works.md backlog files: the self-heal sentence",
    /a refusal whose own note names a `part N\/M` prerequisite that has since landed lifts itself on the next poll \(the team's stale-refusal self-heal\), so the entry becomes claimable without a person reading a stale question/,
  );
  // The poll heals at most once per interval — "on the next poll", not on every poll.
  const root = makeRepo();
  let calls = 0;
  const state = newPollState();
  await pollRefusalHeal(root, state, async () => { calls += 1; });
  assert.equal(calls, 1, "a fresh poll state no longer heals on its first poll");
  await pollRefusalHeal(root, state, async () => { calls += 1; });
  assert.equal(calls, 1, "the poll heal is no longer gated to once per interval");
  assert.ok(
    fileUnder(REPO, "src/orchestrator/orchestrator-poll.ts").includes("heal: (root: string) => Promise<unknown> = releaseStaleRefusals"),
    "the poll's default heal is no longer the stale-refusal release",
  );
  // The doc's trigger, measured through the self-heal itself: a note naming a part prerequisite
  // that has since landed lifts; a note that names a part token without prerequisite wording,
  // and a Needs-review note, stay for a person.
  const stalePlans = (note: string): string =>
    "# Plans\n\n## Planned\n\n" +
    "### Garden, part 2/2: Hierarchical Light (planned 2026-12-01 by the plan role; requires Garden part 1/2 landed)\n\n" +
    `${note}\n\n` +
    "## Done\n\n### Garden, part 1/2: Soil (planned 2026-11-30 by the plan role) — done 2026-12-02 by the feature role\n";
  const lifting = makeRepo();
  fs.writeFileSync(path.join(lifting, "PLANS.md"), stalePlans("**Refused 2026-12-01 by feature: prerequisite part 1/2 has not landed**"));
  const released = await releaseStaleRefusals(lifting);
  assert.deepEqual(released.map((r) => [r.file, r.title]), [
    ["PLANS.md", "Garden, part 2/2: Hierarchical Light (planned 2026-12-01 by the plan role; requires Garden part 1/2 landed)"],
  ], "the self-heal no longer lifts the doc's stale-refusal shape");
  assert.ok(!fs.readFileSync(path.join(lifting, "PLANS.md"), "utf8").includes("**Refused"),
    "the lifted entry's Refused note is still in the file — it never became claimable");
  const tokenOnly = makeRepo();
  const tokenInput = stalePlans("**Refused 2026-12-01 by feature: see part 1/2**");
  fs.writeFileSync(path.join(tokenOnly, "PLANS.md"), tokenInput);
  assert.deepEqual(await releaseStaleRefusals(tokenOnly), [],
    "the self-heal now lifts a note that names no prerequisite, only a part token");
  assert.equal(fs.readFileSync(path.join(tokenOnly, "PLANS.md"), "utf8"), tokenInput,
    "the self-heal touched a file whose refusal waits for a person");
  const needsReview = makeRepo();
  const reviewInput = stalePlans("**Needs review 2026-12-01 by feature: anchors stale**");
  fs.writeFileSync(path.join(needsReview, "PLANS.md"), reviewInput);
  assert.deepEqual(await releaseStaleRefusals(needsReview), [],
    "the self-heal now lifts a Needs-review note — the doc says it waits for a person");
});
