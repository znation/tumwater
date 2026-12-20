// The write-door check (writeDoorFinding in src/backlog/backlog-write.ts) and the operator
// hooks that run it inside the primary-worktree lock: the staging backlog findings reused
// against the candidate text (a requires clause nothing resolves, a plan re-filed over its
// archived copy, a bug re-filed over a fixed record, a stray placeholder, a finished copy the
// archive already holds), the write-door-only same-title rule (the copy a filing adds, never a
// pre-existing duplicate or a brand-new filing), and each surface's refusal channel — the CLI's
// fail() through filePlan/editPlanFromText, the dashboard/ACP core's problem sentence through
// fileBacklogEntry, and tryEditEntry's refused outcome. The system writers stay untouched: the
// quarantine's locked append (appendBugEntryLocked) files whatever the check would say.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  appendBugEntryLocked,
  fileBug,
  filePlan,
  writeDoorFinding,
} from "../src/backlog/backlog-write.js";
import { editPlanFromText, tryEditEntry } from "../src/backlog/backlog-write-edit.js";
import { withPrimaryWorktreeLock } from "../src/concurrency/lock.js";
import { CliExit, runInCliIo } from "../src/terminal.js";
import { queuedTexts } from "./helpers/queued-prompts.js";
import { tmpdir, writeBacklogFile } from "./fixtures/repo-fixtures.js";

const USAGE_PLAN = 'tumwater plan "<title>" [body...]';

/** A refusal sentence fail() produced: run fn inside a CLI io scope and capture the line. */
async function refusalSentence(fn: () => unknown): Promise<string> {
  const lines: string[] = [];
  const io = { cwd: process.cwd(), out: () => {}, err: (text: string) => lines.push(text) };
  await assert.rejects(() => runInCliIo(io, fn), CliExit);
  return lines.join("");
}

/** A PLANS.md document with one Planned entry and an empty Done section. */
function plansDoc(plannedBody: string): string {
  return `# Plans\n\n## Planned\n\n${plannedBody}\n\n## Done\n\n_None yet._\n`;
}

/** A BUGS.md document with the given ## Open body and an empty Fixed section. */
function bugsDoc(openBody: string): string {
  return `# Bugs\n\n## Open\n\n${openBody}\n\n## Fixed\n\n_None yet._\n`;
}

test("the same-title rule refuses the copy a filing adds, naming the entry PLANS.md already holds", () => {
  const root = tmpdir();
  const base = plansDoc("### X (planned 2026-12-14 by the plan role)\n\nBody.");
  const head = plansDoc(
    "### X (planned 2026-12-14 by the plan role)\n\nBody.\n\n### X (reported by the user 2026-12-15)",
  );
  const finding = writeDoorFinding(root, "PLANS.md", base, head);
  assert.ok(finding !== undefined);
  assert.match(finding!, /PLANS\.md already holds "X \(planned 2026-12-14 by the plan role\)"/);
  assert.match(finding!, /## Planned/);
});

test("a pre-existing duplicate left untouched and a brand-new filing both pass the door", () => {
  const root = tmpdir();
  // Two copies of W already in the file: the filing adds Z and leaves them alone.
  const base = plansDoc(
    "### W (planned 2026-12-10 by the plan role)\n\nOne.\n\n### W (planned 2026-12-11 by the plan role)\n\nTwo.",
  );
  const head = plansDoc(
    "### W (planned 2026-12-10 by the plan role)\n\nOne.\n\n### W (planned 2026-12-11 by the plan role)\n\n" +
      "Two.\n\n### Z (reported by the user 2026-12-15)\n\nThree.",
  );
  assert.equal(writeDoorFinding(root, "PLANS.md", base, head), undefined);
  // A brand-new filing into a file that holds nothing under ## Planned.
  const emptyBase = plansDoc("_None yet._");
  const emptyHead = plansDoc("### Z (reported by the user 2026-12-15)\n\nThree.");
  assert.equal(writeDoorFinding(root, "PLANS.md", emptyBase, emptyHead), undefined);
});

test("the door refuses a bug whose stamp-insensitive identity a fixed record already holds", () => {
  const root = tmpdir();
  fs.writeFileSync(
    path.join(root, "BUGS-FIXED.md"),
    "# Bugs fixed\n\n## Fixed\n\n### Y — fixed 2026-12-01 by the bugfix role\n\n**Fix:** done.\n",
  );
  const base = "# Bugs\n\n## Open\n\n_None yet._\n\n## Fixed\n";
  const head = "# Bugs\n\n## Open\n\n### Y (reported by the user 2026-12-15)\n\n## Fixed\n";
  const finding = writeDoorFinding(root, "BUGS.md", base, head);
  assert.ok(finding !== undefined);
  assert.match(finding!, /already closed/);
  assert.match(finding!, /BUGS-FIXED\.md/);
});

test("the door refuses the bug copy a filing adds, naming the bug BUGS.md already holds", () => {
  const root = tmpdir();
  const base = bugsDoc("### Y (reported by the user 2026-12-14)\n\nSymptom.");
  const head = bugsDoc(
    "### Y (reported by the user 2026-12-14)\n\nSymptom.\n\n### Y (reported by the user 2026-12-15)",
  );
  const finding = writeDoorFinding(root, "BUGS.md", base, head);
  assert.ok(finding !== undefined);
  assert.match(finding!, /BUGS\.md already holds "Y \(reported by the user 2026-12-14\)"/);
  assert.match(finding!, /## Open/);
});

test("a brand-new bug filing and a filing leaving a pre-existing twin untouched pass the door", () => {
  const root = tmpdir();
  // Two copies of W already in the file: the filing adds Y and leaves them alone.
  const base = bugsDoc(
    "### W (reported by the user 2026-12-10)\n\nOne.\n\n### W (reported by the user 2026-12-11)\n\nTwo.",
  );
  const head = bugsDoc(
    "### W (reported by the user 2026-12-10)\n\nOne.\n\n### W (reported by the user 2026-12-11)\n\n" +
      "Two.\n\n### Y (reported by the user 2026-12-15)\n\nThree.",
  );
  assert.equal(writeDoorFinding(root, "BUGS.md", base, head), undefined);
  // A brand-new filing into a file that holds nothing under ## Open.
  const emptyBase = bugsDoc("_None yet._");
  const emptyHead = bugsDoc("### Y (reported by the user 2026-12-15)\n\nThree.");
  assert.equal(writeDoorFinding(root, "BUGS.md", emptyBase, emptyHead), undefined);
});

test("the door refuses a candidate that strands the placeholder beside entries", () => {
  const root = tmpdir();
  const base = "# Plans\n\n## Planned\n\n### W (planned 2026-12-10 by the plan role)\n";
  const head = "# Plans\n\n## Planned\n\n_None yet._\n\n### W (planned 2026-12-10 by the plan role)\n";
  const finding = writeDoorFinding(root, "PLANS.md", base, head);
  assert.ok(finding !== undefined);
  assert.match(finding!, /placeholder/);
});

test("the door refuses a requires clause no heading or archive resolves", () => {
  const root = tmpdir();
  const base = "# Plans\n\n## Planned\n\n### S, part 1/2: a\n";
  const head =
    "# Plans\n\n## Planned\n\n### S, part 1/2: a\n\n### S, part 2/2: b (requires part 3/2 landed)\n";
  const finding = writeDoorFinding(root, "PLANS.md", base, head);
  assert.ok(finding !== undefined);
  assert.match(finding!, /requires/);
  assert.match(finding!, /S 3\/2/);
});

test("the door refuses a finished copy the archive already holds under another body", () => {
  const root = tmpdir();
  fs.writeFileSync(
    path.join(root, "PLANS-DONE.md"),
    "# Plans done\n\n## Done\n\n### D — done 2026-12-14 by the feature role\n\nOriginal body.\n",
  );
  const base = "# Plans\n\n## Planned\n\n_None yet._\n\n## Done\n";
  const head =
    "# Plans\n\n## Planned\n\n_None yet._\n\n## Done\n\n### D — done 2026-12-14 by the feature role\n\n" +
    "Copy body.\n";
  const finding = writeDoorFinding(root, "PLANS.md", base, head);
  assert.ok(finding !== undefined);
  assert.match(finding!, /already archived/);
});

test("filePlan refuses a same-title refile: the file is unchanged and no role is woken", async () => {
  const root = tmpdir();
  writeBacklogFile(root, "PLANS.md", [{ heading: "## Planned" }, { heading: "## Done" }]);
  const first = filePlan(root, "X", "", USAGE_PLAN);
  assert.equal(first.file, "PLANS.md");
  const before = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  const sentence = await refusalSentence(() => filePlan(root, "X", "", USAGE_PLAN));
  assert.match(sentence, /PLANS\.md already holds/);
  assert.match(sentence, /X/);
  assert.equal(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), before);
  assert.deepEqual(queuedTexts(root, "feature"), []);
});

test("fileBug refuses a re-file over a fixed record: BUGS.md is unchanged", async () => {
  const root = tmpdir();
  writeBacklogFile(root, "BUGS.md", [{ heading: "## Open" }, { heading: "## Fixed" }]);
  fs.writeFileSync(
    path.join(root, "BUGS-FIXED.md"),
    "# Bugs fixed\n\n## Fixed\n\n### Y — fixed 2026-12-01 by the bugfix role\n\n**Fix:** done.\n",
  );
  const before = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  const sentence = await refusalSentence(() => fileBug(root, "Y", 'tumwater bug "<symptom>"'));
  assert.match(sentence, /already closed/);
  assert.match(sentence, /BUGS-FIXED\.md/);
  assert.equal(fs.readFileSync(path.join(root, "BUGS.md"), "utf8"), before);
});

test("fileBug refuses a same-title refile: BUGS.md is unchanged and no role is woken", async () => {
  const root = tmpdir();
  writeBacklogFile(root, "BUGS.md", [{ heading: "## Open" }, { heading: "## Fixed" }]);
  const first = fileBug(root, "Y", 'tumwater bug "<symptom>"');
  assert.equal(first.file, "BUGS.md");
  const before = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  const sentence = await refusalSentence(() => fileBug(root, "Y", 'tumwater bug "<symptom>"'));
  assert.match(sentence, /BUGS\.md already holds/);
  assert.match(sentence, /Y \(reported by the user \d{4}-\d{2}-\d{2}\)/);
  assert.equal(fs.readFileSync(path.join(root, "BUGS.md"), "utf8"), before);
  assert.deepEqual(queuedTexts(root, "bugfix"), []);
});

test("a well-formed filing lands in a file that already carries a structural finding", () => {
  const root = tmpdir();
  writeBacklogFile(root, "PLANS.md", [
    {
      heading: "## Planned",
      body: "### W (planned 2026-12-10 by the plan role)\n\nOne.\n\n### W (planned 2026-12-11 by the plan role)\n\nTwo.",
    },
    { heading: "## Done" },
  ]);
  const filed = filePlan(root, "Z", "Three.", USAGE_PLAN);
  assert.equal(filed.title, "Z");
  assert.match(
    fs.readFileSync(path.join(root, "PLANS.md"), "utf8"),
    /### Z \(reported by the user \d{4}-\d{2}-\d{2}\)/,
  );
});

test("tryEditEntry refuses a replacement heading that re-adds a finished plan, writing nothing", () => {
  const root = tmpdir();
  writeBacklogFile(root, "PLANS.md", [
    { heading: "## Planned", body: "### Q (planned 2026-12-14 by the plan role)\n\nBody." },
    { heading: "## Done" },
  ]);
  fs.writeFileSync(
    path.join(root, "PLANS-DONE.md"),
    "# Plans done\n\n## Done\n\n### Q — done 2026-12-14 by the feature role\n\nBuilt.\n",
  );
  const before = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  const outcome = tryEditEntry(
    root,
    "plan",
    1,
    "Q (planned 2026-12-14 by the plan role)",
    "Q — done 2026-12-15 by the feature role",
    "Done text.",
  );
  assert.equal(outcome.status, "refused");
  if (outcome.status !== "refused") return;
  assert.match(outcome.problem, /already finished/);
  assert.match(outcome.problem, /PLANS-DONE\.md/);
  assert.equal(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), before);
});

test("tryEditEntry refuses a bug title rewrite into another open bug's copy, and a plain body edit passes", () => {
  const root = tmpdir();
  writeBacklogFile(root, "BUGS.md", [
    {
      heading: "## Open",
      body:
        "### A (reported by the user 2026-12-14)\n\nBody A.\n\n" +
        "### B (reported by the user 2026-12-15)\n\nBody B.",
    },
    { heading: "## Fixed" },
  ]);
  const before = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  const outcome = tryEditEntry(
    root,
    "bug",
    2,
    "B (reported by the user 2026-12-15)",
    "A (reported by the user 2026-12-14)",
    "Renamed body.",
  );
  assert.equal(outcome.status, "refused");
  if (outcome.status !== "refused") return;
  assert.match(outcome.problem, /BUGS\.md already holds/);
  assert.match(outcome.problem, /A \(reported by the user 2026-12-14\)/);
  assert.match(outcome.problem, /## Open/);
  assert.equal(fs.readFileSync(path.join(root, "BUGS.md"), "utf8"), before);
  // A plain body edit on the same position passes the door and lands.
  const edited = tryEditEntry(
    root,
    "bug",
    2,
    "B (reported by the user 2026-12-15)",
    "B (reported by the user 2026-12-15)",
    "New body.",
  );
  assert.equal(edited.status, "edited");
  assert.match(fs.readFileSync(path.join(root, "BUGS.md"), "utf8"), /New body\./);
});

test("editPlanFromText refuses the same stranded shape through the CLI's fail channel", async () => {
  const root = tmpdir();
  writeBacklogFile(root, "PLANS.md", [
    { heading: "## Planned", body: "### Q (planned 2026-12-14 by the plan role)\n\nBody." },
    { heading: "## Done" },
  ]);
  fs.writeFileSync(
    path.join(root, "PLANS-DONE.md"),
    "# Plans done\n\n## Done\n\n### Q — done 2026-12-14 by the feature role\n\nBuilt.\n",
  );
  const before = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  const sentence = await refusalSentence(() =>
    editPlanFromText(root, 1, "# Q — done 2026-12-15 by the feature role\n\nDone text.\n", USAGE_PLAN),
  );
  assert.match(sentence, /already finished/);
  assert.equal(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), before);
});

test("the quarantine's locked append files over a fixed record: the write door does not run there", () => {
  const root = tmpdir();
  writeBacklogFile(root, "BUGS.md", [{ heading: "## Open" }, { heading: "## Fixed" }]);
  fs.writeFileSync(
    path.join(root, "BUGS-FIXED.md"),
    "# Bugs fixed\n\n## Fixed\n\n### Y — fixed 2026-12-01 by the bugfix role\n\n**Fix:** done.\n",
  );
  const title = withPrimaryWorktreeLock(root, () => appendBugEntryLocked(root, "Y", ""));
  assert.equal(title, "Y");
  assert.match(
    fs.readFileSync(path.join(root, "BUGS.md"), "utf8"),
    /### Y\n/,
  );
});
