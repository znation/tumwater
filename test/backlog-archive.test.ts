import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  archiveAtTeamStart,
  archiveFinishedOnMain,
  archiveFinishedText,
  archiveNewFinishedEntries,
  archiveTemplate,
  dirtyBacklogFilesReason,
  liveFinishedHistory,
  previewArchiveOnMain,
} from "../src/backlog/backlog-archive.js";
import { fileBugsOnMain, fileQuarantineBugsOnMain } from "../src/backlog/backlog-file-bugs.js";
import { readEvents } from "../src/events/event-read.js";
import { finishedArchiveOf } from "../src/backlog/backlog-md.js";
import { donePlanEntries, donePlans, fixedBugEntries } from "../src/backlog/backlog.js";
import { conflictedFiles, rebaseOntoMainLeaveConflicts } from "../src/merge/merge-git.js";
import { resolveBacklogInsertConflicts, resolveInsertOnlyText } from "../src/merge/merge-backlog-conflicts.js";
import { falseFixReason } from "../src/verdict/fix-claim.js";
import { backlogStructureReason, strandedPlanEntries } from "../src/backlog/backlog-structure.js";
import { checkLiveFinished } from "../src/doctor/doctor-backlog-plans.js";
import { helpTopic } from "../src/cli/cli-help.js";
import { makeRepo, seedCommit, sh, initializedRepo, tmpdir } from "./fixtures/repo-fixtures.js";
import { cli } from "./helpers/cli-harness.js";
import { assertFieldListDrift } from "./helpers/field-list-drift.js";
import { parseHelpBraceList } from "./helpers/help-brace-lists.js";
import { oneLine } from "./helpers/oracles.js";
import { errnoError, failRenameSyncOn, patchFsMethod } from "./helpers/fs-faults.js";

// The backlog archive (plans/backlog-archive.md): finished entries move from the live files'
// `## Done` / `## Fixed` to PLANS-DONE.md / BUGS-FIXED.md — a commit-time sweep of the entries a
// change added, and a bulk archive committed on main — and every reader reads both.

const PLANS = finishedArchiveOf("PLANS.md");
const BUGS = finishedArchiveOf("BUGS.md");

/** Create `.tumwater/` (the merge lock's parent) and keep it, and `patterns`, out of git status. */
function ignoreInRepo(root: string, ...patterns: string[]): void {
  fs.mkdirSync(path.join(root, ".tumwater"), { recursive: true });
  fs.mkdirSync(path.join(root, ".git", "info"), { recursive: true });
  fs.appendFileSync(path.join(root, ".git", "info", "exclude"), patterns.map((p) => `${p}\n`).join(""));
}

const plans = (done: string): string => `# Plans\n\nIntro.\n\n## Planned\n\n### Open plan (planned 2026-10-01)\n\nBody.\n\n## Done\n\n${done}`;

test("the commit-time sweep moves only the entries the change added, newest first, into a new archive", () => {
  const live = plans("### New B (planned 2026-10-02, done 2026-10-18)\n\nB.\n\n### New A (planned 2026-10-01, done 2026-10-18)\n\nA.\n");
  const move = archiveFinishedText(live, null, PLANS, { baseKeys: new Set() });
  assert.ok(move);
  assert.deepEqual(move.titles, ["New B (planned 2026-10-02, done 2026-10-18)", "New A (planned 2026-10-01, done 2026-10-18)"]);
  assert.equal(move.live, plans("").replace(/\n\n$/, "\n"), "the live section keeps its bare heading");
  assert.ok(move.archive.startsWith(archiveTemplate(PLANS)), "a new archive starts from the template");
  assert.match(move.archive, /## Done\n\n### New B[^]*\n\nB\.\n\n### New A[^]*\n\nA\.\n$/);
});

test("the sweep prepends to an existing archive and leaves entries the base already had", () => {
  const archive = `${archiveTemplate(PLANS)}\n### Old (planned 2026-09-01, done 2026-09-02)\n\nOld.\n`;
  const live = plans("### Fresh (planned 2026-10-01, done 2026-10-18)\n\nF.\n\n### Kept (planned 2026-09-30, done 2026-10-17)\n\nK.\n");
  const move = archiveFinishedText(live, archive, PLANS, {
    baseKeys: new Set(["Kept (planned 2026-09-30, done 2026-10-17)"]),
  });
  assert.ok(move);
  assert.deepEqual(move.titles, ["Fresh (planned 2026-10-01, done 2026-10-18)"]);
  assert.match(move.live, /## Done\n\n### Kept[^]*\n\nK\.\n$/);
  assert.doesNotMatch(move.live, /Fresh/);
  assert.match(move.archive, /## Done\n\n### Fresh[^]*\n\nF\.\n\n### Old[^]*\n\nOld\.\n$/);
});

test("the sweep moves nothing while legacy entries sit in the live section and no archive exists", () => {
  const live = plans("### Fresh (planned 2026-10-01, done 2026-10-18)\n\nF.\n\n### Legacy (planned 2026-09-01, done 2026-09-02)\n\nL.\n");
  assert.equal(archiveFinishedText(live, null, PLANS, { baseKeys: new Set(["Legacy (planned 2026-09-01, done 2026-09-02)"]) }), null);
  assert.equal(archiveFinishedText(plans("_None yet._\n"), null, PLANS, { baseKeys: new Set() }), null, "a placeholder is not an entry");
});

test("the sweep keeps a placeholder in the live section and a following section's heading intact", () => {
  const live = "## Open\n\n_None yet._\n\n## Fixed\n\n_None yet._\n\n### Bug (found 2026-10-01; fixed 2026-10-18)\n\nFix.\n\n## Verified\n\n- note\n";
  const move = archiveFinishedText(live, null, BUGS, { baseKeys: new Set() });
  assert.ok(move);
  assert.equal(move.live, "## Open\n\n_None yet._\n\n## Fixed\n\n_None yet._\n\n## Verified\n\n- note\n");
  assert.match(move.archive, /# Fixed bugs[^]*## Fixed\n\n### Bug[^]*Fix\.\n$/);
});

test("the bulk archive moves the whole body, one-line records included, or all but the newest kept entries", () => {
  const body = "### D1 (planned 2026-10-02, done 2026-10-03)\n\nOne.\n\n### D2 (planned 2026-10-01, done 2026-10-02)\n\nTwo.\n- Old record (planned 2026-09-01, done 2026-09-02; commit abc12345)\n";
  const all = archiveFinishedText(plans(body), null, PLANS, { keep: 0 });
  assert.ok(all);
  assert.deepEqual(all.titles.length, 2);
  assert.match(all.live, /## Done\n$/);
  assert.match(all.archive, /## Done\n\n### D1[^]*### D2[^]*- Old record[^]*\n$/);
  const kept = archiveFinishedText(plans(body), null, PLANS, { keep: 1 });
  assert.ok(kept);
  assert.deepEqual(kept.titles, ["D2 (planned 2026-10-01, done 2026-10-02)"]);
  assert.match(kept.live, /## Done\n\n### D1 [^]*One\.\n$/);
  assert.doesNotMatch(kept.archive, /### D1/);
  assert.match(kept.archive, /### D2[^]*- Old record/);
  assert.equal(archiveFinishedText(plans("### Only (planned 2026-10-01, done 2026-10-02)\n"), null, PLANS, { keep: 1 }), null);
});

// An entry whose heading the archive already holds is never archived twice (2026-10-19: a conflict
// hand-back of a change written before the archive re-pasted the old history under the live
// headings, and the sweep prepended all 383 + 310 entries to the archives again).

const oldEntry = "### Old (planned 2026-09-01, done 2026-09-02)\n\nOld.\n";
const keptEntry = "### Kept (planned 2026-09-03, done 2026-09-04)\n\nKept.\n";
const newEntry = "### New (planned 2026-10-01, done 2026-10-19)\n\nNew.\n";
const keptEdited = keptEntry.replace("Kept.", "Kept, edited.");
const archiveOf = (body: string): string => `${archiveTemplate(PLANS)}\n${body}`;

test("the sweep drops an added entry the archive holds verbatim and leaves an edited copy in the live section", () => {
  const archive = archiveOf(`${oldEntry}\n${keptEntry}`);
  // Trailing whitespace on a line is no difference.
  const live = plans(`${newEntry}\n${oldEntry.replace("Old.", "Old.  ")}\n${keptEdited}`);
  const move = archiveFinishedText(live, archive, PLANS, { baseKeys: new Set() });
  assert.ok(move);
  assert.deepEqual(move.titles, ["New (planned 2026-10-01, done 2026-10-19)"]);
  assert.deepEqual(move.dropped, ["Old (planned 2026-09-01, done 2026-09-02)"]);
  assert.equal(move.live, plans(keptEdited), "the edited copy stays where the author put it");
  assert.equal(move.archive, archiveOf(`${newEntry}\n${oldEntry}\n${keptEntry}`), "each heading once, the new one on top");
});

test("a sweep that only finds re-pasted entries empties the live section and leaves the archive as it was", () => {
  const archive = archiveOf(`${oldEntry}\n${keptEntry}`);
  const move = archiveFinishedText(plans(`${oldEntry}\n${keptEntry}`), archive, PLANS, { baseKeys: new Set() });
  assert.ok(move);
  assert.deepEqual(move.titles, []);
  assert.equal(move.dropped.length, 2);
  assert.match(move.live, /## Done\n$/);
  assert.equal(move.archive, archive);
  assert.equal(archiveFinishedText(plans(keptEdited), archive, PLANS, { baseKeys: new Set() }), null, "an edited copy alone moves nothing");
});

test("the bulk archive skips entries the archive already holds, whatever it keeps", () => {
  const archive = archiveOf(`${oldEntry}\n${keptEntry}`);
  const body = `${newEntry}\n${oldEntry}\n${keptEdited}- One-line record (planned 2026-08-01, done 2026-08-02)\n`;
  const all = archiveFinishedText(plans(body), archive, PLANS, { keep: 0 });
  assert.ok(all);
  assert.deepEqual(all.titles, ["New (planned 2026-10-01, done 2026-10-19)"]);
  assert.deepEqual(all.dropped, ["Old (planned 2026-09-01, done 2026-09-02)"]);
  // The record line is part of the edited entry's body, so it stays with it.
  assert.equal(all.live, plans(`${keptEdited}- One-line record (planned 2026-08-01, done 2026-08-02)\n`));
  assert.equal(all.archive, archiveOf(`${newEntry}\n${oldEntry}\n${keptEntry}`));
  const kept = archiveFinishedText(plans(body), archive, PLANS, { keep: 1 });
  assert.ok(kept);
  assert.deepEqual(kept.titles, []);
  assert.deepEqual(kept.dropped, ["Old (planned 2026-09-01, done 2026-09-02)"]);
  assert.equal(kept.live, plans(`${newEntry}\n${keptEdited}- One-line record (planned 2026-08-01, done 2026-08-02)\n`));
  assert.equal(kept.archive, archive);
});

test("a change that re-pastes archived history under ## Done archives only its new entry, and passes the structure check", async () => {
  const root = makeRepo();
  const history = Array.from({ length: 3 }, (_, i) => `### D${i} (planned 2026-09-0${i + 1}, done 2026-09-1${i})\n\nBody ${i}.\n`).join("\n");
  seedCommit(root, "PLANS.md", plans(""), "seed plans");
  seedCommit(root, "PLANS-DONE.md", archiveOf(history), "seed archive");
  sh(root, "git", "checkout", "-q", "-b", "work");
  // The hand-back's shape: the whole old history pasted back under the live heading, the
  // change's own finished entry on top.
  fs.writeFileSync(path.join(root, "PLANS.md"), plans(`${newEntry}\n${history}`));
  const moved = await archiveNewFinishedEntries(root, "main");
  assert.deepEqual(moved, [
    {
      file: "PLANS.md",
      archive: "PLANS-DONE.md",
      titles: ["New (planned 2026-10-01, done 2026-10-19)"],
      dropped: ["D0 (planned 2026-09-01, done 2026-09-10)", "D1 (planned 2026-09-02, done 2026-09-11)", "D2 (planned 2026-09-03, done 2026-09-12)"],
    },
  ]);
  assert.match(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), /## Done\n$/);
  assert.equal(fs.readFileSync(path.join(root, "PLANS-DONE.md"), "utf8"), archiveOf(`${newEntry}\n${history}`));
  assert.equal(await backlogStructureReason(root, "main", ["PLANS.md", "PLANS-DONE.md"]), undefined);
  // What the sweep wrote before the guard — every pasted entry prepended again — is rejected.
  fs.writeFileSync(path.join(root, "PLANS-DONE.md"), archiveOf(`${newEntry}\n${history}\n${history}`));
  assert.match(
    (await backlogStructureReason(root, "main", ["PLANS.md", "PLANS-DONE.md"])) ?? "",
    /^PLANS-DONE\.md adds 3 "### " headings it already carries \(first: "D0 \(planned 2026-09-01, done 2026-09-10\)"\)/,
  );
});

test("archiveFinishedOnMain drops a hand commit's re-pasted entries instead of archiving them twice", async () => {
  const root = makeRepo();
  seedCommit(root, "PLANS-DONE.md", archiveOf(`${oldEntry}\n${keptEntry}`), "seed archive");
  seedCommit(root, "PLANS.md", plans(`${newEntry}\n${oldEntry}`), "a hand commit re-pastes Old");
  ignoreInRepo(root, ".tumwater/");
  assert.deepEqual(liveFinishedHistory(root).map((l) => [l.file, l.entries]), [["PLANS.md", 2]]);
  const done = await archiveFinishedOnMain(root);
  assert.equal(done.status, "archived");
  assert.match(
    sh(root, "git", "log", "-1", "--format=%s"),
    /^tumwater\(operator\): Archive 1 finished entry to PLANS-DONE\.md; drop 1 already-archived entry$/,
  );
  assert.equal(fs.readFileSync(path.join(root, "PLANS-DONE.md"), "utf8"), archiveOf(`${newEntry}\n${oldEntry}\n${keptEntry}`));
  assert.match(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), /## Done\n$/);
  // A re-paste alone is dropped with its own subject, the archive untouched.
  seedCommit(root, "PLANS.md", plans(keptEntry), "a hand commit re-pastes Kept");
  assert.equal((await archiveFinishedOnMain(root)).status, "archived");
  assert.match(sh(root, "git", "log", "-1", "--format=%s"), /^tumwater\(operator\): Drop 1 already-archived entry from PLANS\.md$/);
  assert.equal(sh(root, "git", "diff", "--name-only", "HEAD~1", "HEAD"), "PLANS.md");
});

test("archiveNewFinishedEntries writes the move in a worktree against its merge-base", async () => {
  const root = makeRepo();
  seedCommit(root, "PLANS.md", plans("_None yet._\n").replace("## Done\n\n_None yet._\n", "## Done\n"), "seed plans");
  sh(root, "git", "checkout", "-q", "-b", "work");
  fs.writeFileSync(
    path.join(root, "PLANS.md"),
    "# Plans\n\nIntro.\n\n## Planned\n\n_None yet._\n\n## Done\n\n### Open plan (planned 2026-10-01, done 2026-10-18)\n\nBody.\n",
  );
  const moved = await archiveNewFinishedEntries(root, "main");
  assert.deepEqual(moved, [
    { file: "PLANS.md", archive: "PLANS-DONE.md", titles: ["Open plan (planned 2026-10-01, done 2026-10-18)"], dropped: [] },
  ]);
  assert.equal(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), "# Plans\n\nIntro.\n\n## Planned\n\n_None yet._\n\n## Done\n");
  assert.match(fs.readFileSync(path.join(root, "PLANS-DONE.md"), "utf8"), /## Done\n\n### Open plan[^]*Body\.\n$/);
  assert.deepEqual(await archiveNewFinishedEntries(root, "main"), [], "a second sweep finds nothing new");
});

test("the commit-time sweep leaves a Done plan with no done date in PLANS.md instead of archiving a form the gate rejects", async () => {
  const root = makeRepo();
  seedCommit(root, "PLANS.md", plans(""), "seed plans");
  sh(root, "git", "checkout", "-q", "-b", "work");
  // An author pastes a finished plan whose `### ` heading lacks the `done YYYY-MM-DD` stamp. The
  // gate's part 4/4 rule rejects that entry's archived form, and the author may not edit
  // PLANS-DONE.md, so the sweep must leave it in PLANS.md — the file the stage self-check, the
  // fix-up turn and the gate all name (BUGS.md 2026-10-21).
  fs.writeFileSync(path.join(root, "PLANS.md"), plans("### Brand new (planned 2026-10-18)\n\nBody.\n"));
  const moved = await archiveNewFinishedEntries(root, "main");
  assert.deepEqual(moved, [], "a Done plan without a done date is not archived");
  assert.equal(fs.existsSync(path.join(root, "PLANS-DONE.md")), false, "the archive is not created");
  assert.match(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), /### Brand new \(planned 2026-10-18\)/);
  // The gate still names PLANS.md, the file the author can fix.
  assert.match(
    (await backlogStructureReason(root, "main", ["PLANS.md", "PLANS-DONE.md"])) ?? "",
    /^PLANS\.md files "Brand new \(planned 2026-10-18\)"/,
  );
});

test("a stranded Done plan the sweep parked is left in PLANS.md, never shipped stranded to the archive by the bulk archive", async () => {
  // The commit-time sweep (archiveNewFinishedEntries) parks a Done plan without a done stamp in
  // the live PLANS.md — its archived form is rejected by the merge gate's part 4/4 rule, and the
  // author may not edit PLANS-DONE.md. The bulk archive (archiveFinishedOnMain, at team start
  // and from `tumwater archive`) must apply the SAME park rule: before the fix it moved the whole
  // Done section by `keep` count with no guard, shipping the parked, un-stamped entry stranded
  // into PLANS-DONE.md — where the self-referential guardrail trips and Planned readers see
  // nothing. Reproduce the park by seeding the un-stamped entry committed, then archive.
  const root = makeRepo();
  seedCommit(root, "PLANS.md", plans("### Stamped (planned 2026-10-01, done 2026-10-02)\n\nS.\n\n### Parked (planned 2026-10-05)\n\nP.\n"), "seed plans");
  ignoreInRepo(root, ".tumwater/");
  // The un-stamped entry is stranded exactly as the commit-time sweep parks it.
  assert.deepEqual(strandedPlanEntries(fs.readFileSync(path.join(root, "PLANS.md"), "utf8")).map((s) => s.title), ["Parked (planned 2026-10-05)"]);
  const done = await archiveFinishedOnMain(root);
  assert.equal(done.status, "archived");
  // The archived form the guardrail reads is left clean: no un-stamped copy shipped.
  assert.deepEqual(strandedPlanEntries(fs.readFileSync(path.join(root, "PLANS-DONE.md"), "utf8")), []);
  // The parked entry stays in the live section where the author and the doctor can fix its stamp,
  // and the stamped one moved.
  assert.match(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), /### Parked \(planned 2026-10-05\)/);
  assert.doesNotMatch(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), /### Stamped/);
  assert.match(fs.readFileSync(path.join(root, "PLANS-DONE.md"), "utf8"), /### Stamped[^]*S\./);
  assert.doesNotMatch(fs.readFileSync(path.join(root, "PLANS-DONE.md"), "utf8"), /### Parked/);
});

test("readers list the live section's finished entries first, then the archive's", () => {
  const root = makeRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), plans("### Live (planned 2026-10-01, done 2026-10-18)\n\nL.\n"));
  fs.writeFileSync(path.join(root, "PLANS-DONE.md"), `${archiveTemplate(PLANS)}\n### Archived (planned 2026-09-01, done 2026-09-02)\n\nA.\n`);
  fs.writeFileSync(path.join(root, "BUGS-FIXED.md"), `${archiveTemplate(BUGS)}\n### Bug (found 2026-10-01; fixed 2026-10-02)\n\nF.\n`);
  assert.deepEqual(donePlans(root), ["Live (planned 2026-10-01, done 2026-10-18)", "Archived (planned 2026-09-01, done 2026-09-02)"]);
  assert.equal(donePlanEntries(root)[1]!.body, "A.");
  assert.deepEqual(fixedBugEntries(root).map((e) => e.title), ["Bug (found 2026-10-01; fixed 2026-10-02)"]);
});

test("a capped finished read returns only the newest maxCopy across the live section and archive", () => {
  const root = makeRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), plans("### Live (planned 2026-10-01, done 2026-10-20)\n\nL.\n"));
  fs.writeFileSync(
    path.join(root, "PLANS-DONE.md"),
    `${archiveTemplate(PLANS)}\n### Archived newest (planned 2026-09-01, done 2026-10-05)\n\nN.\n\n### Archived older (planned 2026-08-01, done 2026-08-02)\n\nO.\n`,
  );
  const capped = donePlanEntries(root, 2);
  assert.deepEqual(capped.map((e) => e.title), [
    "Live (planned 2026-10-01, done 2026-10-20)",
    "Archived newest (planned 2026-09-01, done 2026-10-05)",
  ]);
  // The capped read is only a view: the cache still holds the whole archive for a cold reader.
  assert.deepEqual(donePlanEntries(root).map((e) => e.title), [
    "Live (planned 2026-10-01, done 2026-10-20)",
    "Archived newest (planned 2026-09-01, done 2026-10-05)",
    "Archived older (planned 2026-08-01, done 2026-08-02)",
  ]);
});

test("archiveFinishedOnMain commits the bulk move on the base branch, and refuses dirty files", async () => {
  const root = makeRepo();
  seedCommit(root, "PLANS.md", plans("### D1 (planned 2026-10-02, done 2026-10-03)\n\nOne.\n"), "seed plans");
  seedCommit(root, "BUGS.md", "# Bugs\n\n## Open\n\n_None yet._\n\n## Fixed\n\n### B1 (found 2026-10-01; fixed 2026-10-02)\n\nFix.\n", "seed bugs");
  ignoreInRepo(root, ".tumwater/");
  assert.equal(checkLiveFinished(root).level, "warn");
  assert.deepEqual(liveFinishedHistory(root).map((l) => [l.file, l.entries]), [["PLANS.md", 1], ["BUGS.md", 1]]);

  fs.appendFileSync(path.join(root, "BUGS.md"), "\nstray edit\n");
  const refused = await archiveFinishedOnMain(root);
  assert.equal(refused.status, "skipped");
  assert.match(refused.status === "skipped" ? refused.reason : "", /BUGS\.md has uncommitted changes/);
  assert.equal(fs.existsSync(path.join(root, "PLANS-DONE.md")), false, "a refusal writes nothing");
  sh(root, "git", "checkout", "--", "BUGS.md");

  const done = await archiveFinishedOnMain(root);
  assert.equal(done.status, "archived");
  assert.equal(sh(root, "git", "status", "--porcelain"), "", "everything it wrote is committed");
  assert.match(sh(root, "git", "log", "-1", "--format=%s"), /^tumwater\(operator\): Archive 2 finished entries to PLANS-DONE\.md and BUGS-FIXED\.md$/);
  assert.match(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), /## Done\n$/);
  assert.match(fs.readFileSync(path.join(root, "BUGS-FIXED.md"), "utf8"), /### B1[^]*Fix\.\n$/);
  assert.equal(checkLiveFinished(root).level, "ok");
  assert.deepEqual(await archiveFinishedOnMain(root), { status: "nothing" });
});

test("tumwater archive dispatches through the CLI to archive finished entries and commit, then finds nothing", async () => {
  // cli.ts's `cmdArchiveCase` glue (arg rejection, ready-repo gate, cmdArchive dispatch) was
  // reached only through the archiveFinishedOnMain unit tests, never by a spawned `tumwater`
  // command; a dispatch regression (a wrong import or gate) would pass those yet break the CLI.
  const root = await initializedRepo();
  ignoreInRepo(root, ".tumwater/");
  fs.writeFileSync(path.join(root, "PLANS.md"), plans("### D1 (planned 2026-10-02, done 2026-10-03)\n\nOne.\n"));
  fs.writeFileSync(path.join(root, "BUGS.md"), "# Bugs\n\n## Open\n\n_None yet._\n\n## Fixed\n\n### B1 (found 2026-10-01; fixed 2026-10-02)\n\nFix.\n");
  sh(root, "git", "add", "-A");
  sh(root, "git", "commit", "-m", "seed finished entries");

  const moved = await cli(root, "archive");
  assert.equal(moved.code, 0, moved.stderr);
  assert.match(moved.stdout, /PLANS\.md → .*PLANS-DONE\.md: 1 entry/);
  assert.match(moved.stdout, /BUGS\.md → .*BUGS-FIXED\.md: 1 entry/);
  assert.match(sh(root, "git", "log", "-1", "--format=%s"), /^tumwater\(operator\): Archive 2 finished entries/);

  const again = await cli(root, "archive");
  assert.equal(again.code, 0, again.stderr);
  assert.match(again.stdout, /nothing to archive/);
});

test("tumwater archive --json prints what moved and the full commit sha, then archived false", async () => {
  const root = await initializedRepo();
  ignoreInRepo(root, ".tumwater/");
  fs.writeFileSync(path.join(root, "PLANS.md"), plans("### D1 (planned 2026-10-02, done 2026-10-03)\n\nOne.\n"));
  fs.writeFileSync(path.join(root, "BUGS.md"), "# Bugs\n\n## Open\n\n_None yet._\n\n## Fixed\n\n### B1 (found 2026-10-01; fixed 2026-10-02)\n\nFix.\n");
  sh(root, "git", "add", "-A");
  sh(root, "git", "commit", "-m", "seed finished entries");

  const stat = await cli(root, "archive", "--stat");
  assert.equal(stat.code, 1);
  assert.match(stat.stderr, /unknown/i);

  const moved = await cli(root, "archive", "--json");
  assert.equal(moved.code, 0, moved.stderr);
  const data = JSON.parse(moved.stdout);
  assert.equal(data.archived, true);
  assert.equal(data.commit, sh(root, "git", "rev-parse", "HEAD").trim());
  assert.deepEqual(data.moved.map((f: { file: string; archive: string }) => [f.file, f.archive]), [
    ["PLANS.md", "PLANS-DONE.md"],
    ["BUGS.md", "BUGS-FIXED.md"],
  ]);
  for (const f of data.moved) {
    assert.equal(f.titles.length, 1);
    assert.match(f.titles[0], /D1|B1/);
    assert.deepEqual(f.dropped, []);
  }

  const again = await cli(root, "archive", "--json");
  assert.equal(again.code, 0, again.stderr);
  assert.deepEqual(JSON.parse(again.stdout), { archived: false, commit: null, moved: [] });
});

test("previewArchiveOnMain names the moves without writing, and reports nothing or skipped as the real command would", async () => {
  const root = await initializedRepo();
  ignoreInRepo(root, ".tumwater/");
  fs.writeFileSync(path.join(root, "PLANS.md"), plans("### D1 (planned 2026-10-02, done 2026-10-03)\n\nOne.\n"));
  fs.writeFileSync(path.join(root, "BUGS.md"), "# Bugs\n\n## Open\n\n_None yet._\n\n## Fixed\n\n### B1 (found 2026-10-01; fixed 2026-10-02)\n\nFix.\n");
  sh(root, "git", "add", "-A");
  sh(root, "git", "commit", "-m", "seed finished entries");
  const headBefore = sh(root, "git", "rev-parse", "HEAD").trim();
  const plansBefore = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");

  const preview = await previewArchiveOnMain(root);
  assert.equal(preview.status, "would-archive");
  if (preview.status === "would-archive") {
    assert.deepEqual(preview.moved.map((f) => [f.file, f.archive, f.titles.length, f.dropped.length]), [
      ["PLANS.md", "PLANS-DONE.md", 1, 0],
      ["BUGS.md", "BUGS-FIXED.md", 1, 0],
    ]);
    assert.equal(preview.moved[0]!.titles[0], "D1 (planned 2026-10-02, done 2026-10-03)");
    assert.equal(preview.moved[1]!.titles[0], "B1 (found 2026-10-01; fixed 2026-10-02)");
  }
  assert.equal(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), plansBefore, "the preview leaves the live files alone");
  assert.equal(fs.existsSync(path.join(root, "PLANS-DONE.md")), false, "the preview creates no archive file");
  assert.equal(fs.existsSync(path.join(root, "BUGS-FIXED.md")), false);
  assert.equal(sh(root, "git", "rev-parse", "HEAD").trim(), headBefore, "the preview makes no commit");
  assert.equal(sh(root, "git", "status", "--porcelain"), "");

  // An empty finished section is "nothing".
  fs.writeFileSync(path.join(root, "PLANS.md"), plans(""));
  fs.writeFileSync(path.join(root, "BUGS.md"), "# Bugs\n\n## Open\n\n_None yet._\n\n## Fixed\n\n_None yet._\n");
  sh(root, "git", "add", "-A");
  sh(root, "git", "commit", "-m", "seed empty finished sections");
  assert.deepEqual(await previewArchiveOnMain(root), { status: "nothing" });

  // Off the base branch: skipped with the real command's reason, nothing written.
  fs.writeFileSync(path.join(root, "PLANS.md"), plans("### D1 (planned 2026-10-02, done 2026-10-03)\n\nOne.\n"));
  sh(root, "git", "add", "-A");
  sh(root, "git", "commit", "-m", "seed finished entry again");
  sh(root, "git", "checkout", "--detach");
  const offBase = await previewArchiveOnMain(root);
  assert.equal(offBase.status, "skipped");
  assert.match(offBase.status === "skipped" ? offBase.reason : "", /your checkout is on a detached HEAD, not main/);
  assert.equal(fs.existsSync(path.join(root, "PLANS-DONE.md")), false);

  // A dirty finished file: skipped with the real command's reason, nothing written.
  sh(root, "git", "checkout", "main");
  const headAtDirty = sh(root, "git", "rev-parse", "HEAD").trim();
  fs.appendFileSync(path.join(root, "PLANS.md"), "\nstray edit\n");
  const dirty = await previewArchiveOnMain(root);
  assert.equal(dirty.status, "skipped");
  assert.match(dirty.status === "skipped" ? dirty.reason : "", /PLANS\.md has uncommitted changes/);
  assert.equal(sh(root, "git", "status", "--porcelain", "--", "PLANS.md"), " M PLANS.md", "the skip restores nothing: the edit stays");
  assert.equal(fs.existsSync(path.join(root, "PLANS-DONE.md")), false);
  assert.equal(sh(root, "git", "rev-parse", "HEAD").trim(), headAtDirty, "the preview makes no commit");
});

test("tumwater archive --dry-run previews the would-be moves and writes nothing; --json carries the real move rows", async () => {
  const root = await initializedRepo();
  ignoreInRepo(root, ".tumwater/");
  fs.writeFileSync(path.join(root, "PLANS.md"), plans("### D1 (planned 2026-10-02, done 2026-10-03)\n\nOne.\n"));
  fs.writeFileSync(path.join(root, "BUGS.md"), "# Bugs\n\n## Open\n\n_None yet._\n\n## Fixed\n\n### B1 (found 2026-10-01; fixed 2026-10-02)\n\nFix.\n");
  sh(root, "git", "add", "-A");
  sh(root, "git", "commit", "-m", "seed finished entries");
  const headBefore = sh(root, "git", "rev-parse", "HEAD").trim();
  const plansBefore = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  const bugsBefore = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");

  // --stat and other unknown flags are still refused.
  const stat = await cli(root, "archive", "--stat");
  assert.equal(stat.code, 1);
  assert.match(stat.stderr, /unknown/i);

  const preview = await cli(root, "archive", "--dry-run");
  assert.equal(preview.code, 0, preview.stderr);
  assert.match(preview.stdout, /would move PLANS\.md → PLANS-DONE\.md: 1 entry/);
  assert.match(preview.stdout, /would move BUGS\.md → BUGS-FIXED\.md: 1 entry/);
  assert.match(preview.stdout, /dry run — nothing archived/);
  assert.equal(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), plansBefore, "the preview leaves the live files alone");
  assert.equal(fs.readFileSync(path.join(root, "BUGS.md"), "utf8"), bugsBefore);
  assert.equal(fs.existsSync(path.join(root, "PLANS-DONE.md")), false, "the preview creates no archive file");
  assert.equal(fs.existsSync(path.join(root, "BUGS-FIXED.md")), false);
  assert.equal(sh(root, "git", "rev-parse", "HEAD").trim(), headBefore, "the preview makes no commit");
  assert.equal(sh(root, "git", "status", "--porcelain"), "", "the preview leaves the tree clean");

  const js = await cli(root, "archive", "--dry-run", "--json");
  assert.equal(js.code, 0, js.stderr);
  const previewData = JSON.parse(js.stdout);
  assert.equal(previewData.dryRun, true);
  assert.equal(previewData.archived, false);
  assert.equal(previewData.commit, null);
  assert.equal(sh(root, "git", "rev-parse", "HEAD").trim(), headBefore, "--json preview writes nothing");
  assert.equal(sh(root, "git", "status", "--porcelain"), "");

  // The preview's moved rows are exactly the real archive's.
  const moved = await cli(root, "archive", "--json");
  assert.equal(moved.code, 0, moved.stderr);
  const real = JSON.parse(moved.stdout);
  assert.equal(real.archived, true);
  assert.deepEqual(previewData.moved, real.moved);
});

test("tumwater archive --dry-run on an empty backlog prints nothing to archive, both text and --json", async () => {
  const root = await initializedRepo();
  ignoreInRepo(root, ".tumwater/");
  fs.writeFileSync(path.join(root, "PLANS.md"), plans(""));
  fs.writeFileSync(path.join(root, "BUGS.md"), "# Bugs\n\n## Open\n\n_None yet._\n\n## Fixed\n\n_None yet._\n");
  sh(root, "git", "add", "-A");
  sh(root, "git", "commit", "-m", "seed empty finished sections");
  const headBefore = sh(root, "git", "rev-parse", "HEAD").trim();

  const preview = await cli(root, "archive", "--dry-run");
  assert.equal(preview.code, 0, preview.stderr);
  assert.match(preview.stdout, /nothing to archive/);
  const js = await cli(root, "archive", "--dry-run", "--json");
  assert.equal(js.code, 0, js.stderr);
  assert.deepEqual(JSON.parse(js.stdout), { dryRun: true, archived: false, commit: null, moved: [] });
  assert.equal(sh(root, "git", "rev-parse", "HEAD").trim(), headBefore);
  assert.equal(sh(root, "git", "status", "--porcelain"), "");
});

test("tumwater archive --dry-run on a dirty finished file fails with nothing would be archived and writes nothing", async () => {
  const root = await initializedRepo();
  ignoreInRepo(root, ".tumwater/");
  fs.writeFileSync(path.join(root, "PLANS.md"), plans("### D1 (planned 2026-10-02, done 2026-10-03)\n\nOne.\n"));
  fs.writeFileSync(path.join(root, "BUGS.md"), "# Bugs\n\n## Open\n\n_None yet._\n\n## Fixed\n\n_None yet._\n");
  sh(root, "git", "add", "-A");
  sh(root, "git", "commit", "-m", "seed finished entries");
  const headBefore = sh(root, "git", "rev-parse", "HEAD").trim();
  fs.appendFileSync(path.join(root, "PLANS.md"), "\nstray edit\n");

  const preview = await cli(root, "archive", "--dry-run");
  assert.equal(preview.code, 1);
  assert.match(preview.stderr, /nothing would be archived: PLANS\.md has uncommitted changes/);
  assert.equal(fs.existsSync(path.join(root, "PLANS-DONE.md")), false, "a skipped preview writes nothing");
  assert.equal(fs.existsSync(path.join(root, "BUGS-FIXED.md")), false);
  assert.equal(sh(root, "git", "rev-parse", "HEAD").trim(), headBefore);
});

// The archive --json section (the keys-only family's archive topic): the four payload arms —
// the dry-run forms (moves held, nothing to move) and the real forms (archived, nothing to
// move) — measured through the cli() child runs the file's archive tests already use, and the
// help topic's single brace list deepEqualed against each arm's measured payload keys in
// insertion order, the family's drift check. The measurement is a child run, not the
// operator-acks section's in-process capture: these arms' await windows span git subprocess
// spawns, and node --test's frames flush into a global stdout stub across an await, so the
// captured stream carried frame bytes where the payload belonged (a JSON.parse of it failed on
// them); the child's stdout is exactly the command's own output. The fixture carries one
// finished plan entry the archive lacks (it moves) and one already-archived duplicate (it
// drops), so a moved row shows file, archive, titles and dropped at once on both the dry-run
// and the real form. No src behavior changes: cmdArchive, previewArchiveOnMain and
// archiveFinishedOnMain are untouched, and docs/cli.md's archive prose stays keyless — its pin
// test never reads the help text.

/** The archive --json fixture: an initialized repo on the base branch whose PLANS.md ## Done
 * holds one finished plan entry the archive lacks and one it already holds verbatim, BUGS.md's
 * finished section empty, everything committed — the bulk archive's one moved row then carries
 * titles and dropped at once. */
async function archiveJsonFixture(): Promise<string> {
  const root = await initializedRepo();
  ignoreInRepo(root, ".tumwater/");
  const moving = "### D1 (planned 2026-10-02, done 2026-10-03)\n\nOne.\n";
  const duplicate = "### D2 (planned 2026-10-04, done 2026-10-05)\n\nTwo.\n";
  fs.writeFileSync(path.join(root, "PLANS.md"), plans(`${moving}\n${duplicate}`));
  fs.writeFileSync(path.join(root, "BUGS.md"), "# Bugs\n\n## Open\n\n_None yet._\n\n## Fixed\n\n_None yet._\n");
  fs.writeFileSync(path.join(root, "PLANS-DONE.md"), `${archiveTemplate(PLANS)}\n${duplicate}`);
  sh(root, "git", "add", "-A");
  sh(root, "git", "commit", "-m", "seed a finished entry and an archived duplicate");
  return root;
}

/** One archive --json arm's parsed payload: the top-level keys and the moved rows' shape. */
interface ArchiveJsonPayload {
  dryRun?: boolean;
  archived: boolean;
  commit: string | null;
  moved: { file: string; archive: string; titles: string[]; dropped: string[] }[];
}

test("the archive --json arms print the four-key payload on every reachable form", async () => {
  const root = await archiveJsonFixture();
  const headBefore = sh(root, "git", "rev-parse", "HEAD").trim();
  const plansBefore = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");

  // The dry-run with moves held: dryRun true, nothing archived, a null commit, and the real
  // move rows — file, archive, titles and dropped — with the tree left untouched.
  const preview = await cli(root, "archive", "--dry-run", "--json");
  assert.equal(preview.code, 0, preview.stderr);
  const previewData = JSON.parse(preview.stdout) as ArchiveJsonPayload;
  assert.deepEqual(previewData, {
    dryRun: true,
    archived: false,
    commit: null,
    moved: [
      {
        file: "PLANS.md",
        archive: "PLANS-DONE.md",
        titles: ["D1 (planned 2026-10-02, done 2026-10-03)"],
        dropped: ["D2 (planned 2026-10-04, done 2026-10-05)"],
      },
    ],
  });
  for (const row of previewData.moved) assert.deepEqual(Object.keys(row), ["file", "archive", "titles", "dropped"]);
  assert.equal(sh(root, "git", "rev-parse", "HEAD").trim(), headBefore, "the dry run makes no commit");
  assert.equal(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), plansBefore, "the dry run writes nothing");

  // The real archived form: archived true, the full sha of the commit it just made, and the
  // rows the preview named, each carrying the four row fields.
  const real = await cli(root, "archive", "--json");
  assert.equal(real.code, 0, real.stderr);
  const realData = JSON.parse(real.stdout) as ArchiveJsonPayload;
  assert.equal(realData.archived, true);
  assert.equal(realData.commit, sh(root, "git", "rev-parse", "HEAD").trim());
  assert.match(realData.commit ?? "", /^[0-9a-f]{40}$/, "commit is the full sha");
  assert.deepEqual(realData.moved, previewData.moved);
  for (const row of realData.moved) assert.deepEqual(Object.keys(row), ["file", "archive", "titles", "dropped"]);

  // The real nothing-to-move form: the second archive finds the live sections empty.
  const again = await cli(root, "archive", "--json");
  assert.equal(again.code, 0, again.stderr);
  assert.deepEqual(JSON.parse(again.stdout), { archived: false, commit: null, moved: [] });

  // The dry-run nothing-to-move form: the same empty payload with the dryRun slot.
  const emptyPreview = await cli(root, "archive", "--dry-run", "--json");
  assert.equal(emptyPreview.code, 0, emptyPreview.stderr);
  assert.deepEqual(JSON.parse(emptyPreview.stdout), { dryRun: true, archived: false, commit: null, moved: [] });
});

test("the archive topic's single help brace list deepEquales the four arms' payload keys", async () => {
  const lists = [...oneLine(helpTopic("archive")!).matchAll(/\{([^{}]*)\}/g)].map((match) => parseHelpBraceList(match[1]!));
  assert.ok(lists.length === 1, `help archive carries ${lists.length} brace lists, expected exactly one`);
  const list = lists[0]!;
  const root = await archiveJsonFixture();

  // Each arm measured through its own cli() child run, in the order the forms reach a script:
  // the dry-run forms against the list as written, the real arms against it minus the
  // conditional dryRun slot.
  const measured = async (...args: string[]): Promise<string[]> => {
    const run = await cli(root, "archive", ...args);
    assert.equal(run.code, 0, run.stderr);
    return Object.keys(JSON.parse(run.stdout));
  };
  const arms: [string, string[], boolean][] = [
    ["the dry-run moves-held arm", await measured("--dry-run", "--json"), true],
    ["the real archived arm", await measured("--json"), false],
    ["the real nothing-to-move arm", await measured("--json"), false],
    ["the dry-run nothing-to-move arm", await measured("--dry-run", "--json"), true],
  ];
  for (const [arm, keys, dryRunForm] of arms) {
    assertFieldListDrift(
      "help archive's --json field list",
      `${arm}'s payload keys`,
      dryRunForm ? list.keys : list.keys.filter((key) => !list.conditional.includes(key)),
      keys,
    );
  }
});

test("a change committed before the archive rebases onto it: its new entry stays, the history it sat above does not return", async () => {
  // The migration shape (plans/backlog-archive.md): a branch pasted an entry at the top of a
  // long live ## Done, and main has since moved that history to the archive.
  const root = makeRepo();
  const history = Array.from({ length: 3 }, (_, i) => `### D${i} (planned 2026-09-0${i + 1}, done 2026-09-1${i})\n\nBody ${i}.\n`).join("\n");
  seedCommit(root, "PLANS.md", plans(history), "seed plans");
  sh(root, "git", "worktree", "add", "-q", "-b", "work", path.join(root, "wt"));
  const wt = path.join(root, "wt");
  seedCommit(wt, "PLANS.md", plans(`### X (planned 2026-10-01, done 2026-10-18)\n\nNew.\n\n${history}`), "finish X");
  ignoreInRepo(root, ".tumwater/", "wt/");
  assert.equal((await archiveFinishedOnMain(root)).status, "archived");

  assert.equal(await rebaseOntoMainLeaveConflicts(wt, "main"), "conflict");
  assert.deepEqual(await resolveBacklogInsertConflicts(wt, await conflictedFiles(wt)), []);
  const resolved = fs.readFileSync(path.join(wt, "PLANS.md"), "utf8");
  assert.match(resolved, /## Done\n\n### X [^]*New\.\n/);
  assert.doesNotMatch(resolved, /### D\d/, "the archived history is not restored");
  assert.doesNotMatch(resolved, /^(<{7}|>{7})/m);
});

test("the settler keeps a change's new entries above a finished section main rewrote, and only there", () => {
  const hunk = (ours: string[], base: string[], theirs: string[]): string =>
    ["<<<<<<< HEAD", ...ours, "||||||| parent of abc", ...base, "=======", ...theirs, ">>>>>>> abc"].join("\n");
  const base = ["### D1 (done 2026-09-01)", "", "Old."];
  const doc = `## Done\n\n${hunk([], base, ["### X (done 2026-10-18)", "", "New.", "", ...base])}\n`;
  assert.equal(resolveInsertOnlyText(doc), "## Done\n\n### X (done 2026-10-18)\n\nNew.\n\n");
  // Against a main side that rewrote those lines rather than archiving them, the change's
  // entries stack on main's rewrite, and the same hunk under an open section is the resolver's.
  // (Main's deletion settles in any section — test/merge-backlog-conflicts.test.ts.)
  const rewritten = `## Done\n\n${hunk(["### D1 (done 2026-09-01)", "", "Reworded."], base, ["### X (done 2026-10-18)", "", "New.", "", ...base])}\n`;
  assert.equal(resolveInsertOnlyText(rewritten), "## Done\n\n### X (done 2026-10-18)\n\nNew.\n\n### D1 (done 2026-09-01)\n\nReworded.\n");
  assert.equal(resolveInsertOnlyText(rewritten.replace("## Done", "## Planned")), null);
  // A change side that edits the base lines rather than only adding above them is not this shape.
  assert.equal(resolveInsertOnlyText(`## Done\n\n${hunk([], base, ["### X", "", "### D1 (done 2026-09-01)", "", "Edited."])}\n`), null);
  // Lines that are not whole entries are not this shape either.
  assert.equal(resolveInsertOnlyText(`## Done\n\n${hunk([], base, ["stray prose", ...base])}\n`), null);
});

test("the false-fix check reads the archive: an intact archived entry is no claim, a new phantom one is", async () => {
  const root = makeRepo();
  const fixed = "### Old bug (found 2026-09-01; fixed 2026-09-02)\n\n**Fix:** `phantomSymbolNowhere` was added.\n";
  seedCommit(root, "BUGS.md", `# Bugs\n\n## Open\n\n_None yet._\n\n## Fixed\n\n${fixed}`, "seed bugs");
  sh(root, "git", "checkout", "-q", "-b", "work");
  // The bulk archive's shape: the entry moves to BUGS-FIXED.md with its body intact.
  fs.writeFileSync(path.join(root, "BUGS.md"), "# Bugs\n\n## Open\n\n_None yet._\n\n## Fixed\n");
  fs.writeFileSync(path.join(root, "BUGS-FIXED.md"), `${archiveTemplate(BUGS)}\n${fixed}`);
  const files = ["BUGS.md", "BUGS-FIXED.md"];
  assert.equal(await falseFixReason(root, "main", files), undefined);
  // A fix claimed straight into the archive faces the symbol check like one under ## Fixed.
  fs.writeFileSync(
    path.join(root, "BUGS-FIXED.md"),
    `${archiveTemplate(BUGS)}\n### New bug (found 2026-10-01; fixed 2026-10-18)\n\n**Fix:** \`anotherPhantomName\` handles it.\n\n${fixed}`,
  );
  assert.match((await falseFixReason(root, "main", ["BUGS-FIXED.md"])) ?? "", /"New bug[^"]*" to Fixed.*anotherPhantomName/);
});

test("the structure check rejects a new plan with no done date filed into PLANS-DONE.md, and passes an archived move", async () => {
  const root = makeRepo();
  seedCommit(root, "PLANS.md", plans(""), "seed plans");
  sh(root, "git", "checkout", "-q", "-b", "work");
  fs.writeFileSync(path.join(root, "PLANS.md"), "# Plans\n\nIntro.\n\n## Planned\n\n_None yet._\n\n## Done\n");
  fs.writeFileSync(path.join(root, "PLANS-DONE.md"), `${archiveTemplate(PLANS)}\n### Open plan (planned 2026-10-01, done 2026-10-18)\n\nBody.\n`);
  assert.equal(await backlogStructureReason(root, "main", ["PLANS.md", "PLANS-DONE.md"]), undefined);
  fs.writeFileSync(
    path.join(root, "PLANS-DONE.md"),
    `${archiveTemplate(PLANS)}\n### Brand new (planned 2026-10-18)\n\nX.\n\n### Open plan (planned 2026-10-01, done 2026-10-18)\n\nBody.\n`,
  );
  const reason = (await backlogStructureReason(root, "main", ["PLANS.md", "PLANS-DONE.md"])) ?? "";
  assert.match(reason, /PLANS-DONE\.md files "Brand new \(planned 2026-10-18\)" directly under "## Done" with no done date/);
  // The archived-entry fault is a missing done token only — the fix must name adding it and not
  // send the author back to ## Planned (BUGS.md 2026-10-21).
  assert.match(reason, /the only fix is to add \`done YYYY-MM-DD\` to its "### " heading/);
  assert.doesNotMatch(reason, /file it under "## Planned"/, "the archive form must not send the author back to ## Planned");
});

test("archiveFinishedOnMain restores the checkout when a file write fails, and archives on the next call", async () => {
  const root = makeRepo();
  seedCommit(root, "PLANS.md", plans("### D1 (planned 2026-10-02, done 2026-10-03)\n\nOne.\n"), "seed plans");
  seedCommit(root, "BUGS.md", "# Bugs\n\n## Open\n\n_None yet._\n\n## Fixed\n\n### B1 (found 2026-10-01; fixed 2026-10-02)\n\nFix.\n", "seed bugs");
  ignoreInRepo(root, ".tumwater/");
  const commits = sh(root, "git", "rev-list", "--count", "HEAD");
  const restore = failRenameSyncOn(path.join(root, "BUGS.md"), "disk full");
  let failed;
  try {
    failed = await archiveFinishedOnMain(root);
  } finally {
    restore();
  }
  assert.equal(failed.status, "skipped");
  assert.match(failed.status === "skipped" ? failed.reason : "", /disk full/);
  assert.equal(sh(root, "git", "status", "--porcelain"), "");
  assert.equal(fs.existsSync(path.join(root, "PLANS-DONE.md")), false);
  assert.equal(fs.existsSync(path.join(root, "BUGS-FIXED.md")), false);
  assert.match(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), /### D1/);
  assert.equal(sh(root, "git", "rev-list", "--count", "HEAD"), commits);

  assert.equal((await archiveFinishedOnMain(root)).status, "archived");
  assert.equal(sh(root, "git", "status", "--porcelain"), "");
});

test("fileQuarantineBugsOnMain restores BUGS.md when a second entry's write fails, and files both on the next call", async () => {
  const root = makeRepo();
  const seeded = "# Bugs\n\n## Open\n\n## Fixed\n";
  seedCommit(root, "BUGS.md", seeded, "seed");
  ignoreInRepo(root, ".tumwater/");
  const commits = sh(root, "git", "rev-list", "--count", "HEAD");
  const prefix = `${path.join(root, "BUGS.md")}.tmp-`;
  let writes = 0;
  const undo = patchFsMethod("renameSync", (orig) => (a, b) => {
    if (typeof a === "string" && a.startsWith(prefix) && ++writes === 2) throw new Error("disk full");
    return orig(a, b);
  });
  let failed;
  try {
    failed = await fileQuarantineBugsOnMain(root, [{ test: "flaky one" }, { test: "flaky two" }]);
  } finally {
    undo();
  }
  assert.equal(failed.status, "skipped");
  assert.match(failed.status === "skipped" ? failed.reason : "", /disk full/);
  assert.equal(sh(root, "git", "status", "--porcelain"), "");
  assert.equal(fs.readFileSync(path.join(root, "BUGS.md"), "utf8"), seeded);
  assert.equal(sh(root, "git", "rev-list", "--count", "HEAD"), commits);

  const filed = await fileQuarantineBugsOnMain(root, [{ test: "flaky one" }, { test: "flaky two" }]);
  assert.equal(filed.status, "filed");
  assert.deepEqual(filed.status === "filed" ? [...filed.bugs.keys()] : [], ["flaky one", "flaky two"]);
  const text = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  assert.equal(text.split("failed, then passed on the same tree (quarantined by tumwater").length - 1, 2);
  assert.equal(Number(sh(root, "git", "rev-list", "--count", "HEAD")), Number(commits) + 1);
  assert.equal(sh(root, "git", "status", "--porcelain"), "");
});

/** Make `fs.readFileSync` of exactly `file` throw EMFILE until the returned undo runs. */
function emfileOnRead(file: string): () => void {
  return patchFsMethod("readFileSync", (orig) => (p, ...rest) => {
    if (p === file) throw errnoError("EMFILE");
    return orig(p, ...rest);
  });
}

test("fileQuarantineBugsOnMain skips and leaves BUGS.md in place when BUGS.md cannot be read", async () => {
  const root = makeRepo();
  const seeded = "# Bugs\n\n## Open\n\n## Fixed\n";
  seedCommit(root, "BUGS.md", seeded, "seed");
  ignoreInRepo(root, ".tumwater/");
  const commits = sh(root, "git", "rev-list", "--count", "HEAD");
  const undo = emfileOnRead(path.join(root, "BUGS.md"));
  let skipped;
  try {
    skipped = await fileQuarantineBugsOnMain(root, [{ test: "flaky one" }]);
  } finally {
    undo();
  }
  assert.equal(skipped.status, "skipped");
  assert.match(skipped.status === "skipped" ? skipped.reason : "", /BUGS\.md could not be read: EMFILE/);
  assert.equal(fs.readFileSync(path.join(root, "BUGS.md"), "utf8"), seeded);
  assert.equal(sh(root, "git", "status", "--porcelain"), "");
  assert.equal(sh(root, "git", "rev-list", "--count", "HEAD"), commits);
  assert.equal((await fileQuarantineBugsOnMain(root, [{ test: "flaky one" }])).status, "filed");
});

test("fileBugsOnMain files an arbitrary entry and commits it under the operator subject", async () => {
  const root = makeRepo();
  const seeded = "# Bugs\n\n## Open\n\n## Fixed\n";
  seedCommit(root, "BUGS.md", seeded, "seed");
  ignoreInRepo(root, ".tumwater/");
  const commits = sh(root, "git", "rev-list", "--count", "HEAD");
  const outcome = await fileBugsOnMain(
    root,
    [{ title: "an arbitrary heading", body: "an arbitrary body" }],
    () => "File an arbitrary entry",
  );
  assert.equal(outcome.status, "filed");
  assert.deepEqual(outcome.status === "filed" ? outcome.headings : [], ["an arbitrary heading"]);
  const text = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  assert.match(text, /### an arbitrary heading/);
  assert.match(text, /an arbitrary body/);
  assert.equal(sh(root, "git", "log", "-1", "--format=%s"), "tumwater(operator): File an arbitrary entry");
  assert.equal(Number(sh(root, "git", "rev-list", "--count", "HEAD")), Number(commits) + 1);
  assert.equal(sh(root, "git", "status", "--porcelain"), "");
});

test("a mixed already-open/new quarantine batch files only the new entries and sizes the subject by them", async () => {
  const root = makeRepo();
  const seeded =
    "# Bugs\n\n## Open\n\n### `flaky one` failed, then passed on the same tree (quarantined by tumwater 2026-10-24)\n\nAlready here.\n\n## Fixed\n";
  seedCommit(root, "BUGS.md", seeded, "seed");
  ignoreInRepo(root, ".tumwater/");
  const commits = sh(root, "git", "rev-list", "--count", "HEAD");
  const filed = await fileQuarantineBugsOnMain(root, [{ test: "flaky one" }, { test: "flaky two" }]);
  assert.equal(filed.status, "filed");
  assert.equal(sh(root, "git", "log", "-1", "--format=%s"), "tumwater(operator): File 1 quarantined flaky test in BUGS.md");
  const text = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  assert.equal(text.split("(quarantined by tumwater").length - 1, 2, "flaky one stays as its single existing entry; only flaky two is appended");
  assert.equal(Number(sh(root, "git", "rev-list", "--count", "HEAD")), Number(commits) + 1);
});

test("one parametrized flake filed in one call stamps one entry, not one per variant", async () => {
  const root = makeRepo();
  seedCommit(root, "BUGS.md", "# Bugs\n\n## Open\n\n## Fixed\n", "seed");
  ignoreInRepo(root, ".tumwater/");
  const commits = sh(root, "git", "rev-list", "--count", "HEAD");
  const a = "test_the_keypad_cells_pin_the_raised_frames (test_render_surface.TestRender.test_the_keypad_cells_pin_the_raised_frames) (cell=(10, 83, 62, 26))";
  const b = "test_the_keypad_cells_pin_the_raised_frames (test_render_surface.TestRender.test_the_keypad_cells_pin_the_raised_frames) (cell=(76, 83, 63, 26))";
  const filed = await fileQuarantineBugsOnMain(root, [{ test: a }, { test: b }]);
  assert.equal(filed.status, "filed");
  const text = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  assert.equal(text.split("(quarantined by tumwater").length - 1, 1, "both variants collapse to one entry");
  assert.match(text, /\(cell=\(10, 83, 62, 26\)\)/, "the first variant's full id is kept in the filed title");
  assert.equal(Number(sh(root, "git", "rev-list", "--count", "HEAD")), Number(commits) + 1);
});

test("a variant whose parametrize group nests parens still dedupes to one entry", async () => {
  const root = makeRepo();
  seedCommit(root, "BUGS.md", "# Bugs\n\n## Open\n\n## Fixed\n", "seed");
  ignoreInRepo(root, ".tumwater/");
  const commits = sh(root, "git", "rev-list", "--count", "HEAD");
  const a = "test_cells (the test) (cell=(10, (1, 2)))";
  const b = "test_cells (the test) (cell=(76, (3, 4)))";
  const filed = await fileQuarantineBugsOnMain(root, [{ test: a }, { test: b }]);
  assert.equal(filed.status, "filed");
  const text = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  assert.equal(text.split("(quarantined by tumwater").length - 1, 1, "both nested-paren variants collapse to one entry");
  assert.match(text, /\(cell=\(10, \(1, 2\)\)\)/, "the first variant's full id is kept in the filed title");
  assert.equal(Number(sh(root, "git", "rev-list", "--count", "HEAD")), Number(commits) + 1);
});

test("a lone parametrize group that nests parens dedupes to one entry", async () => {
  const root = makeRepo();
  seedCommit(root, "BUGS.md", "# Bugs\n\n## Open\n\n## Fixed\n", "seed");
  ignoreInRepo(root, ".tumwater/");
  const a = "test_cells (cell=(10, (1, 2)))";
  const b = "test_cells (cell=(76, (3, 4)))";
  const filed = await fileQuarantineBugsOnMain(root, [{ test: a }, { test: b }]);
  assert.equal(filed.status, "filed");
  const text = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  assert.equal(text.split("(quarantined by tumwater").length - 1, 1, "both variants of the lone nested group collapse to one entry");
  assert.match(text, /\(cell=\(10, \(1, 2\)\)\)/, "the first variant's full id is kept in the filed title");
});

test("a parenthesized group followed by more text is not a trailing parametrize group", async () => {
  const root = makeRepo();
  seedCommit(root, "BUGS.md", "# Bugs\n\n## Open\n\n## Fixed\n", "seed");
  ignoreInRepo(root, ".tumwater/");
  const a = "test_alpha (a) (b) extra one";
  const b = "test_alpha (a) (b) extra two";
  const filed = await fileQuarantineBugsOnMain(root, [{ test: a }, { test: b }]);
  assert.equal(filed.status, "filed");
  const text = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  assert.equal(text.split("(quarantined by tumwater").length - 1, 2, "ids whose last group is not trailing stay distinct");
});

test("a later variant of a flake reuses the earlier entry instead of appending a second", async () => {
  const root = makeRepo();
  seedCommit(root, "BUGS.md", "# Bugs\n\n## Open\n\n## Fixed\n", "seed");
  ignoreInRepo(root, ".tumwater/");
  const commits = sh(root, "git", "rev-list", "--count", "HEAD");
  const a = "test_the_keypad_cells_pin_the_raised_frames (test_render_surface.TestRender.test_the_keypad_cells_pin_the_raised_frames) (cell=(10, 83, 62, 26))";
  const b = "test_the_keypad_cells_pin_the_raised_frames (test_render_surface.TestRender.test_the_keypad_cells_pin_the_raised_frames) (cell=(76, 83, 63, 26))";
  const first = await fileQuarantineBugsOnMain(root, [{ test: a }]);
  assert.equal(first.status, "filed");
  const second = await fileQuarantineBugsOnMain(root, [{ test: b }]);
  assert.equal(second.status, "filed");
  const text = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  assert.equal(text.split("(quarantined by tumwater").length - 1, 1, "the second variant reuses the first entry");
  assert.equal(Number(sh(root, "git", "rev-list", "--count", "HEAD")), Number(commits) + 1);
  assert.doesNotMatch(text, /\(cell=\(76, 83, 63, 26\)\)/, "a reused entry is not rewritten without a wait to lift");
});

test("a test id that only prefixes another test's id does not reuse that test's quarantine entry", async () => {
  const root = makeRepo();
  seedCommit(root, "BUGS.md", "# Bugs\n\n## Open\n\n## Fixed\n", "seed");
  ignoreInRepo(root, ".tumwater/");
  const longer = "test_alpha_beta";
  const parenthesized = "test_alpha (a phrase)";
  const shorter = "test_alpha";
  const filed = await fileQuarantineBugsOnMain(root, [{ test: longer }, { test: parenthesized }, { test: shorter }]);
  assert.equal(filed.status, "filed");
  const text = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  assert.equal(text.split("(quarantined by tumwater").length - 1, 3, "each test gets its own entry");
  assert.match(text, /### `test_alpha` failed/, "the shorter test is filed under its own title, not a longer one's");
  assert.match(text, /### `test_alpha \(a phrase\)` failed/, "the single parenthesized phrase keeps its own id");
});

test("a prose heading quoting one parametrize variant covers another variant of the same test", async () => {
  const root = makeRepo();
  const heading = "`test_cells (mod.Cls.test_cells) (cell=(10, 1))` fails on some runs";
  seedCommit(root, "BUGS.md", `# Bugs\n\n## Open\n\n### ${heading}\n\nBody.\n\n## Fixed\n`, "seed");
  ignoreInRepo(root, ".tumwater/");
  const filed = await fileQuarantineBugsOnMain(root, [{ test: "test_cells (mod.Cls.test_cells) (cell=(76, 2))" }]);
  assert.equal(filed.status, "filed");
  const text = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  assert.equal(text.split("(quarantined by tumwater").length - 1, 0, "the variant reuses the open bug instead of filing a quarantine entry");
  assert.equal(filed.status === "filed" ? filed.bugs.get("test_cells (mod.Cls.test_cells) (cell=(76, 2))") : "", heading);
});

test("a nested base id does not reuse a shorter distinct test's quarantine entry", async () => {
  const root = makeRepo();
  seedCommit(root, "BUGS.md", "# Bugs\n\n## Open\n\n### `test_the_shape` fails on some runs\n\nBody.\n\n## Fixed\n", "seed");
  ignoreInRepo(root, ".tumwater/");
  const filed = await fileQuarantineBugsOnMain(root, [{ test: "test_the_shape (a (b)) (cell=1)" }]);
  assert.equal(filed.status, "filed");
  const text = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  assert.equal(text.split("(quarantined by tumwater").length - 1, 1, "the variant files its own entry instead of reusing the shorter test's");
  assert.match(text, /### `test_the_shape \(a \(b\)\) \(cell=1\)` failed/, "the full variant id is filed");
});

test("archiveFinishedOnMain skips and leaves the archive intact when an archive file cannot be read", async () => {
  const root = makeRepo();
  seedCommit(root, "PLANS.md", plans("### D1 (planned 2026-10-02, done 2026-10-03)\n\nOne.\n"), "seed plans");
  const archive = "# Plans done\n\n## Done\n\n### Old (planned 2026-09-01, done 2026-09-02)\n\nOld body.\n";
  seedCommit(root, "PLANS-DONE.md", archive, "seed archive");
  ignoreInRepo(root, ".tumwater/");
  const plansBefore = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  const commits = sh(root, "git", "rev-list", "--count", "HEAD");
  const undo = emfileOnRead(path.join(root, "PLANS-DONE.md"));
  let skipped;
  try {
    skipped = await archiveFinishedOnMain(root);
  } finally {
    undo();
  }
  assert.equal(skipped.status, "skipped");
  assert.match(skipped.status === "skipped" ? skipped.reason : "", /could not be read: EMFILE/);
  assert.equal(fs.readFileSync(path.join(root, "PLANS-DONE.md"), "utf8"), archive);
  assert.equal(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), plansBefore);
  assert.equal(sh(root, "git", "status", "--porcelain"), "");
  assert.equal(sh(root, "git", "rev-list", "--count", "HEAD"), commits);
});

test("archiveNewFinishedEntries rejects and writes nothing when the archive file cannot be read", async () => {
  const root = makeRepo();
  seedCommit(root, "PLANS.md", plans("_None yet._\n").replace("## Done\n\n_None yet._\n", "## Done\n"), "seed plans");
  const archive = "# Plans done\n\n## Done\n\n### Old (planned 2026-09-01, done 2026-09-02)\n\nOld body.\n";
  seedCommit(root, "PLANS-DONE.md", archive, "seed archive");
  sh(root, "git", "checkout", "-q", "-b", "work");
  const edited =
    "# Plans\n\nIntro.\n\n## Planned\n\n_None yet._\n\n## Done\n\n### Open plan (planned 2026-10-01, done 2026-10-18)\n\nBody.\n";
  fs.writeFileSync(path.join(root, "PLANS.md"), edited);
  const undo = emfileOnRead(path.join(root, "PLANS-DONE.md"));
  try {
    await assert.rejects(archiveNewFinishedEntries(root, "main"), /EMFILE/);
  } finally {
    undo();
  }
  assert.equal(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), edited);
  assert.equal(fs.readFileSync(path.join(root, "PLANS-DONE.md"), "utf8"), archive);
});

// archiveAtTeamStart is the team-start sweep (src/orchestrator/orchestrator.ts) — a real
// behavioural entry point that the archiveFinishedOnMain unit tests reached only through the
// inner function, never its own event/warn contract. It logs one `state_migrated` event naming
// the move on success, warns and writes nothing when the sweep is skipped, and never throws.

test("archiveAtTeamStart archives finished entries and logs one state_migrated event naming the move", async () => {
  const root = makeRepo();
  seedCommit(root, "PLANS.md", plans("### D1 (planned 2026-10-02, done 2026-10-03)\n\nOne.\n"), "seed plans");
  seedCommit(root, "BUGS.md", "# Bugs\n\n## Open\n\n_None yet._\n\n## Fixed\n\n### B1 (found 2026-10-01; fixed 2026-10-02)\n\nFix.\n", "seed bugs");
  ignoreInRepo(root, ".tumwater/");
  await archiveAtTeamStart(root);
  assert.match(sh(root, "git", "log", "-1", "--format=%s"), /Archive 2 finished entries to PLANS-DONE\.md and BUGS-FIXED\.md/);
  const evs = readEvents(root).filter((e) => e.type === "state_migrated" && e.step === "backlogArchive");
  assert.equal(evs.length, 1);
  assert.equal(evs[0]?.moved, 2);
  assert.match(String(evs[0]?.detail), /PLANS\.md → PLANS-DONE\.md: 1 entry/);
  assert.match(String(evs[0]?.detail), /BUGS\.md → BUGS-FIXED\.md: 1 entry/);
  // A second team start finds nothing new and logs nothing more.
  await archiveAtTeamStart(root);
  assert.equal(readEvents(root).filter((e) => e.type === "state_migrated" && e.step === "backlogArchive").length, 1);
});

test("archiveAtTeamStart warns on a dirty finished file without throwing and writes nothing", async () => {
  const root = makeRepo();
  seedCommit(root, "PLANS.md", plans("### D1 (planned 2026-10-02, done 2026-10-03)\n\nOne.\n"), "seed plans");
  seedCommit(root, "BUGS.md", "# Bugs\n\n## Open\n\n_None yet._\n\n## Fixed\n\n### B1 (found 2026-10-01; fixed 2026-10-02)\n\nFix.\n", "seed bugs");
  ignoreInRepo(root, ".tumwater/");
  fs.appendFileSync(path.join(root, "BUGS.md"), "\nstray edit\n");
  await archiveAtTeamStart(root);
  assert.equal(fs.existsSync(path.join(root, "PLANS-DONE.md")), false, "a refusal writes nothing");
  const warns = readEvents(root).filter((e) => e.type === "warning" && String(e.message).includes("finished backlog entries were not archived"));
  assert.equal(warns.length, 1);
  assert.match(String(warns[0]?.message), /BUGS\.md has uncommitted changes/);
  assert.match(String(warns[0]?.message), /fix that, then run `tumwater archive`/);
});

test("dirtyBacklogFilesReason names dirty tracked files has/have, counts an untracked copy by default and reads it clean with ignoreUntracked, and fails soft when git status is unreadable", async () => {
  const root = makeRepo();
  seedCommit(root, "BUGS.md", "# Bugs\n", "seed bugs");
  seedCommit(root, "PLANS.md", "# Plans\n", "seed plans");
  assert.equal(await dirtyBacklogFilesReason(root, ["BUGS.md", "PLANS.md"]), null, "a clean tree names nothing");
  fs.appendFileSync(path.join(root, "BUGS.md"), "\nstray\n");
  assert.equal(await dirtyBacklogFilesReason(root, ["BUGS.md", "PLANS.md"]), "BUGS.md has uncommitted changes", "one dirty tracked file reads as has");
  fs.appendFileSync(path.join(root, "PLANS.md"), "\nstray\n");
  assert.equal(
    await dirtyBacklogFilesReason(root, ["BUGS.md", "PLANS.md"]),
    "BUGS.md, PLANS.md have uncommitted changes",
    "two dirty tracked files join with have",
  );
  sh(root, "git", "checkout", "--", "BUGS.md", "PLANS.md");
  fs.writeFileSync(path.join(root, "PLANS-DONE.md"), "# Done plans\n");
  assert.equal(
    await dirtyBacklogFilesReason(root, ["PLANS-DONE.md"]),
    "PLANS-DONE.md has uncommitted changes",
    "the bulk archive counts an untracked copy of a listed file as dirty",
  );
  assert.equal(
    await dirtyBacklogFilesReason(root, ["PLANS-DONE.md"], { ignoreUntracked: true }),
    null,
    "filing and close read an untracked-only copy of a file as clean",
  );
  const plain = tmpdir("tumwater-dirty-reason-");
  assert.equal(await dirtyBacklogFilesReason(plain, ["BUGS.md"]), "could not read git status", "an unreadable git status fails soft");
});

test("archiveFinishedOnMain refuses an untracked finished file, naming it — the bulk archive does not pass ignoreUntracked", async () => {
  const root = makeRepo();
  seedCommit(root, "PLANS.md", plans("### D1 (planned 2026-10-02, done 2026-10-03)\n\nOne.\n"), "seed plans");
  seedCommit(root, "BUGS.md", "# Bugs\n\n## Open\n\n_None yet._\n\n## Fixed\n\n### B1 (found 2026-10-01; fixed 2026-10-02)\n\nFix.\n", "seed bugs");
  ignoreInRepo(root, ".tumwater/");
  fs.writeFileSync(path.join(root, "PLANS-DONE.md"), "# Done plans\n\nstray untracked copy\n");
  const refused = await archiveFinishedOnMain(root);
  assert.equal(refused.status, "skipped");
  assert.match(refused.status === "skipped" ? refused.reason : "", /PLANS-DONE\.md has uncommitted changes/);
  assert.equal(fs.readFileSync(path.join(root, "PLANS-DONE.md"), "utf8"), "# Done plans\n\nstray untracked copy\n", "the refusal leaves the untracked copy untouched");
  assert.match(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), /## Done\n\n### D1/, "the live file keeps its entry");
});
