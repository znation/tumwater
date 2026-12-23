import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { backlogPayload } from "../src/backlog/backlog.js";
import { readyBacklog, heldBacklog, grepBacklog, positionBacklog, renderBacklogMarkdown, type BacklogView } from "../src/backlog/backlog-render.js";
import { helpTopic } from "../src/cli/cli-help.js";
import { saveRunnerState } from "../src/runner/runner-state.js";
import { loadRunnerState } from "../src/runner/runner-state-load.js";
import { makeRepo, tmpdir } from "./fixtures/repo-fixtures.js";
import { cli, runCli } from "./helpers/cli-harness.js";
import { oneLine } from "./helpers/oracles.js";
import { assertFieldListDrift } from "./helpers/field-list-drift.js";

const PLANS_MD = `# Plans

## Planned

### Show open bugs in the GUI (planned 2026-09-25)

**Goal.** The dashboard surfaces project status.

**Approach.**
- read PLANS.md
- render it

### Timestamp of last result (planned 2026-09-24)

## Done

### An old finished plan (done 2026-09-20)

Done entries must never appear in the Planned section.
`;

const BUGS_MD = `# Bugs

## Open

### Logs rotate too often (reported 2026-09-25)

**Symptom.** The log file shrinks every minute.

## Fixed

### A fixed bug (fixed 2026-09-24)

Fixed entries must never appear in the Open section.
`;

const QUESTIONS_MD = `# Questions

## Open

_None yet._

## Answered

### Which backend? (answered 2026-09-24)

_pi's default._
`;

test("renderBacklogMarkdown lists the three sections with verbatim titles and indented bodies", () => {
  const root = tmpdir();
  fs.writeFileSync(path.join(root, "PLANS.md"), PLANS_MD);
  fs.writeFileSync(path.join(root, "BUGS.md"), BUGS_MD);
  fs.writeFileSync(path.join(root, "QUESTIONS.md"), QUESTIONS_MD);
  const md = renderBacklogMarkdown(backlogPayload(root));
  // The h1 plus the three section headings, in order.
  assert.match(md, /^# tumwater backlog\n/);
  assert.ok(md.indexOf("## Planned features") < md.indexOf("## Open bugs"));
  assert.ok(md.indexOf("## Open bugs") < md.indexOf("## Open questions"));
  // Titles verbatim, including the (planned …)/(reported …) suffix the dashboards show.
  assert.match(md, /^### Show open bugs in the GUI \(planned 2026-09-25\)$/m);
  assert.match(md, /^### Timestamp of last result \(planned 2026-09-24\)$/m);
  assert.match(md, /^### Logs rotate too often \(reported 2026-09-25\)$/m);
  // Bodies verbatim but indented two spaces under their heading.
  assert.match(md, /^  \*\*Goal\.\*\* The dashboard surfaces project status\.$/m);
  assert.match(md, /^  - read PLANS\.md$/m);
  assert.match(md, /^  \*\*Symptom\.\*\* The log file shrinks every minute\.$/m);
  // Done/Fixed entries never leak in.
  assert.ok(!md.includes("old finished plan"));
  assert.ok(!md.includes("A fixed bug"));
  // The placeholder question section renders _(none)_, not the placeholder text.
  assert.match(md, /## Open questions\n\n_\(none\)_/m);
  assert.ok(!md.includes("None yet"));
  assert.ok(!md.includes("Which backend"));
});

test("renderBacklogMarkdown renders three explicit empties on a bare root", () => {
  const md = renderBacklogMarkdown(backlogPayload(tmpdir())); // No backlog files at all — never throws.
  assert.equal(md.match(/_\(none\)_/g)?.length, 3);
  for (const section of ["Planned features", "Open bugs", "Open questions"]) {
    assert.match(md, new RegExp(`## ${section}\\n\\n_\\(none\\)_`));
  }
});

test("tumwater backlog prints the backlog and rejects flags; works outside a ready repo", async () => {
  const root = makeRepo();
  fs.writeFileSync(path.join(root, "BUGS.md"), BUGS_MD);
  const ok = await runCli(root, "backlog");
  assert.equal(ok.code, 0);
  assert.match(ok.out, /^# tumwater backlog$/m);
  assert.match(ok.out, /### Logs rotate too often \(reported 2026-09-25\)/);
  assert.match(ok.out, /## Planned features\n\n_\(none\)_/);

  // --json, --ready, --held, --grep, --done, -n and --follow are the command's flags: an
  // unknown one still fails fast like every other command, whether alone or beside a valid one.
  const bad = await runCli(root, "backlog", "--nope");
  assert.notEqual(bad.code, 0);
  assert.match(bad.out, /unknown argument: --nope \(valid flags for tumwater backlog: --json, --ready, --held, --grep <text>, -f\/--follow, -n <count>, --done\)/);
  const badPair = await runCli(root, "backlog", "--json", "--nope");
  assert.notEqual(badPair.code, 0);
  assert.match(badPair.out, /unknown argument: --nope/);

  // No requireReadyRepo gate: a plain directory (no tumwater.json, no .git) still prints the
  // three empty sections instead of a startup error.
  const bare = await runCli(tmpdir(), "backlog");
  assert.equal(bare.code, 0);
  assert.equal(bare.out.match(/_\(none\)_/g)?.length, 3);
});

test("tumwater backlog --json prints the three entry arrays the Markdown view renders", async () => {
  const root = makeRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), PLANS_MD);
  fs.writeFileSync(path.join(root, "BUGS.md"), BUGS_MD);
  fs.writeFileSync(path.join(root, "QUESTIONS.md"), QUESTIONS_MD);
  const ok = await runCli(root, "backlog", "--json");
  assert.equal(ok.code, 0);
  const payload = JSON.parse(ok.out) as {
    plans: Array<{ position: number; title: string; body: string; since?: string; ageDays?: number }>;
    bugs: Array<{ position: number; title: string; body: string; since?: string; ageDays?: number }>;
    questions: Array<{ position: number; title: string; body: string }>;
  };
  // Same order and verbatim text as the Markdown render of these fixtures (the render test
  // above pins the titles it lists, so the two forms cannot drift apart), each row carrying
  // its 1-based position in its section's file order beside the existing title and body.
  assert.deepEqual(payload.plans.map((p) => ({ position: p.position, title: p.title, body: p.body })), [
    {
      position: 1,
      title: "Show open bugs in the GUI (planned 2026-09-25)",
      body: "**Goal.** The dashboard surfaces project status.\n\n**Approach.**\n- read PLANS.md\n- render it",
    },
    { position: 2, title: "Timestamp of last result (planned 2026-09-24)", body: "" },
  ]);
  assert.equal(payload.plans[0]!.since, "2026-09-25");
  assert.equal(payload.plans[1]!.since, "2026-09-24");
  assert.ok(Number.isInteger(payload.plans[0]!.ageDays) && payload.plans[0]!.ageDays! >= 0);
  assert.ok(Number.isInteger(payload.plans[1]!.ageDays) && payload.plans[1]!.ageDays! >= 0);
  assert.deepEqual(payload.bugs.map((b) => ({ position: b.position, title: b.title, body: b.body })), [
    { position: 1, title: "Logs rotate too often (reported 2026-09-25)", body: "**Symptom.** The log file shrinks every minute." },
  ]);
  assert.equal(payload.bugs[0]!.since, "2026-09-25");
  assert.ok(Number.isInteger(payload.bugs[0]!.ageDays) && payload.bugs[0]!.ageDays! >= 0);
  // The questions fixture's Open section holds only the _None yet._ placeholder — no entries.
  assert.deepEqual(payload.questions, []);
  // Done/Fixed/Answered entries and the placeholder never leak in.
  assert.ok(!ok.out.includes("old finished plan"));
  assert.ok(!ok.out.includes("A fixed bug"));
  assert.ok(!ok.out.includes("Which backend"));
  assert.ok(!ok.out.includes("None yet"));

  // A directory with no backlog files prints the pretty-printed all-empty object, exits 0 —
  // a JSON document in every exit-0 case, never prose.
  const bare = await runCli(tmpdir(), "backlog", "--json");
  assert.equal(bare.code, 0);
  assert.deepEqual(JSON.parse(bare.out), {
    plans: [],
    bugs: [],
    questions: [],
    holds: { plans: [], bugs: [] },
    inProgress: { plans: [], bugs: [] },
  });
  assert.match(bare.out, /\n  "plans": \[\]/);
});

test("renderBacklogMarkdown appends holds to headings; no holds leaves the document unchanged", () => {
  const root = tmpdir();
  fs.writeFileSync(path.join(root, "PLANS.md"), PLANS_MD);
  fs.writeFileSync(path.join(root, "BUGS.md"), BUGS_MD);
  const payload = backlogPayload(root);
  const held = renderBacklogMarkdown({
    ...payload,
    holds: { plans: [{ blockedBy: ["Prereq 1/2"] }, "needs-review"], bugs: ["refused"] },
  });
  assert.match(held, /^### Show open bugs in the GUI \(planned 2026-09-25\) \[blocked: requires Prereq 1\/2\]$/m);
  assert.match(held, /^### Timestamp of last result \(planned 2026-09-24\) \[blocked: needs review\]$/m);
  assert.match(held, /^### Logs rotate too often \(reported 2026-09-25\) \[blocked: refused\]$/m);
  // The payload alone (no holds) renders the same document as a view whose holds are absent.
  const plain = renderBacklogMarkdown(payload);
  assert.equal(plain, renderBacklogMarkdown({ ...payload }));
  assert.match(plain, /^### Show open bugs in the GUI \(planned 2026-09-25\)$/m);
  assert.ok(!plain.includes("[blocked"), "a no-holds render carries no hold marks");
});

test("tumwater backlog marks holds in Markdown and shapes holds arrays in --json", async () => {
  const root = makeRepo();
  fs.writeFileSync(
    path.join(root, "PLANS.md"),
    [
      "# Plans",
      "## Planned",
      "### Prereq, part 1/2: base (planned 2026-10-01)",
      "body",
      "### Later, part 2/2: x (planned 2026-10-02; requires Prereq 1/2 landed)",
      "body",
      "### Refused plan (planned 2026-10-03)",
      "**Refused 2026-10-07 by feature: no**",
      "### Ready (planned 2026-10-04)",
      "body",
      "## Done",
      "_None._",
    ].join("\n"),
  );
  fs.writeFileSync(
    path.join(root, "BUGS.md"),
    [
      "# Bugs",
      "## Open",
      "### Refused bug (reported 2026-10-02)",
      "**Refused 2026-10-07 by bugfix: no**",
      "### Real bug (reported 2026-10-02)",
      "repro",
      "## Fixed",
      "_None._",
    ].join("\n"),
  );
  const human = await runCli(root, "backlog");
  assert.equal(human.code, 0);
  assert.match(human.out, /^### Prereq, part 1\/2: base \(planned 2026-10-01\)$/m);
  assert.match(
    human.out,
    /^### Later, part 2\/2: x \(planned 2026-10-02; requires Prereq 1\/2 landed\) \[blocked: requires Prereq 1\/2\]$/m,
  );
  assert.match(human.out, /^### Refused plan \(planned 2026-10-03\) \[blocked: refused\]$/m);
  assert.match(human.out, /^### Refused bug \(reported 2026-10-02\) \[blocked: refused\]$/m);
  assert.match(human.out, /^### Ready \(planned 2026-10-04\)$/m);
  assert.match(human.out, /^### Real bug \(reported 2026-10-02\)$/m);

  const asJson = await runCli(root, "backlog", "--json");
  assert.equal(asJson.code, 0);
  const payload = JSON.parse(asJson.out) as {
    plans: Array<{ title: string }>;
    bugs: Array<{ title: string }>;
    holds: { plans: unknown[]; bugs: unknown[] };
  };
  assert.deepEqual(payload.holds.plans, [null, { blockedBy: ["Prereq 1/2"] }, "refused", null]);
  assert.deepEqual(payload.holds.bugs, ["refused", null]);
  // Holds are parallel to the entry arrays, which carry position beside their unchanged fields.
  assert.equal(payload.holds.plans.length, payload.plans.length);
  assert.equal(payload.holds.bugs.length, payload.bugs.length);
  assert.equal(payload.plans.length, 4);
  assert.equal(payload.bugs.length, 2);
  assert.deepEqual(Object.keys(payload.plans[0]!), ["position", "title", "body", "hold", "inProgress", "since", "ageDays"]);
});

test("tumwater help lists the backlog command", async () => {
  const help = await runCli(makeRepo(), "help");
  assert.match(help.out, /^  tumwater backlog \[--ready\] \[--held\] \[--grep <text>\] \[--done\] \[-f\/--follow\] \[--json\]\n {35}Show planned features, open bugs/m);
});

/** The `backlog --done` fixture: a PLANS.md whose `## Done` holds four finished plans (newest
 * first in file order, two bodies matching "widget") and a BUGS.md whose `## Fixed` holds two. */
const DONE_BACKLOG_PLANS = `# Plans

## Planned

_None yet._

## Done

### Alpha plan (done 2026-10-05)

widget work

### Beta plan (done 2026-10-04)

### Gamma plan (done 2026-10-03)

the WIDGET again

### Delta plan (done 2026-10-02)
`;

const DONE_BACKLOG_BUGS = `# Bugs

## Open

_None yet._

## Fixed

### Deref crash (fixed 2026-10-06)

repro

### Log noise (fixed 2026-10-05)
`;

test("tumwater backlog --done lists the newest done plans and fixed bugs in two labeled sections", async () => {
  const root = makeRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), DONE_BACKLOG_PLANS);
  fs.writeFileSync(path.join(root, "BUGS.md"), DONE_BACKLOG_BUGS);
  const out = await cli(root, "backlog", "--done");
  assert.equal(out.code, 0, out.stderr);
  // The two sections, plans first (the active view's order), each numbered within itself and
  // the empty sections' sibling lines the bare-directory case prints.
  assert.equal(
    out.stdout,
    [
      "done plans in PLANS-DONE.md, newest first:",
      "1. Alpha plan (done 2026-10-05)",
      "2. Beta plan (done 2026-10-04)",
      "3. Gamma plan (done 2026-10-03)",
      "4. Delta plan (done 2026-10-02)",
      "",
      "fixed bugs in BUGS-FIXED.md, newest first:",
      "1. Deref crash (fixed 2026-10-06)",
      "2. Log noise (fixed 2026-10-05)",
      "",
    ].join("\n"),
  );
  const bare = await cli(tmpdir(), "backlog", "--done");
  assert.equal(bare.code, 0, bare.stderr);
  assert.equal(bare.stdout, "no done plans\n\nno fixed bugs\n");
});

test("tumwater backlog --done --grep keeps matches under their unfiltered numbers in both sections", async () => {
  const root = makeRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), DONE_BACKLOG_PLANS);
  fs.writeFileSync(path.join(root, "BUGS.md"), DONE_BACKLOG_BUGS);
  const grepped = await cli(root, "backlog", "--done", "--grep", "widget");
  assert.equal(grepped.code, 0, grepped.stderr);
  // Case-insensitive heading-or-body matches ("widget work" and "the WIDGET again"), each
  // under its unfiltered position; the bugs section has no match and prints its own line.
  assert.equal(
    grepped.stdout,
    [
      'done plans in PLANS-DONE.md matching "widget", newest first:',
      "1. Alpha plan (done 2026-10-05)",
      "3. Gamma plan (done 2026-10-03)",
      "",
      'no fixed bugs match "widget"',
      "",
    ].join("\n"),
  );
  const bare = await cli(tmpdir(), "backlog", "--done", "--grep", "widget");
  assert.equal(bare.code, 0, bare.stderr);
  assert.equal(bare.stdout, 'no done plans match "widget"\n\nno fixed bugs match "widget"\n');
});

test("tumwater backlog --done -n caps each section and the default ten names the older", async () => {
  const root = makeRepo();
  // Twelve done plans, newest first in file order: the default cap shows ten and names two.
  const done = Array.from({ length: 12 }, (_, i) => `### Done plan ${i + 1} (done 2026-11-${String(12 - i).padStart(2, "0")})`);
  fs.writeFileSync(path.join(root, "PLANS.md"), ["# Plans", "", "## Planned", "", "_None yet._", "", "## Done", "", ...done, ""].join("\n"));
  const capped = await cli(root, "backlog", "--done", "-n", "2");
  assert.equal(capped.code, 0, capped.stderr);
  assert.equal(
    capped.stdout,
    [
      "done plans in PLANS-DONE.md, newest first:",
      "1. Done plan 1 (done 2026-11-12)",
      "2. Done plan 2 (done 2026-11-11)",
      "(10 older; -n 12 shows more)",
      "",
      "no fixed bugs",
      "",
    ].join("\n"),
  );
  const defaulted = await cli(root, "backlog", "--done");
  const rows = Array.from({ length: 10 }, (_, i) => `${i + 1}. Done plan ${i + 1} (done 2026-11-${String(12 - i).padStart(2, "0")})`);
  assert.equal(
    defaulted.stdout,
    ["done plans in PLANS-DONE.md, newest first:", ...rows, "(2 older; -n 12 shows more)", "", "no fixed bugs", ""].join("\n"),
  );
});

test("tumwater backlog --done --json prints the two-key document with the sibling's row shape", async () => {
  const root = makeRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), DONE_BACKLOG_PLANS);
  fs.writeFileSync(path.join(root, "BUGS.md"), DONE_BACKLOG_BUGS);
  interface DoneDoc {
    donePlans: { entries: { position: number; title: string; body: string; completedOn: string | null }[]; older: number };
    fixedBugs: { entries: { position: number; title: string; body: string; completedOn: string | null }[]; older: number };
  }
  const doc = JSON.parse((await cli(root, "backlog", "--done", "--json")).stdout) as DoneDoc;
  assert.deepEqual(Object.keys(doc), ["donePlans", "fixedBugs"]);
  assert.deepEqual(doc.donePlans.entries, [
    { position: 1, title: "Alpha plan (done 2026-10-05)", body: "widget work", completedOn: "2026-10-05" },
    { position: 2, title: "Beta plan (done 2026-10-04)", body: "", completedOn: "2026-10-04" },
    { position: 3, title: "Gamma plan (done 2026-10-03)", body: "the WIDGET again", completedOn: "2026-10-03" },
    { position: 4, title: "Delta plan (done 2026-10-02)", body: "", completedOn: "2026-10-02" },
  ]);
  assert.equal(doc.donePlans.older, 0);
  assert.deepEqual(
    doc.fixedBugs.entries.map((e) => ({ position: e.position, completedOn: e.completedOn })),
    [
      { position: 1, completedOn: "2026-10-06" },
      { position: 2, completedOn: "2026-10-05" },
    ],
  );
  // --grep keeps the matches under their unfiltered positions; -n caps and counts the older.
  const grepped = JSON.parse((await cli(root, "backlog", "--done", "--grep", "widget", "--json")).stdout) as DoneDoc;
  assert.deepEqual(grepped.donePlans.entries.map((e) => e.position), [1, 3]);
  assert.deepEqual(grepped.fixedBugs.entries, []);
  assert.equal(grepped.fixedBugs.older, 0);
  const capped = JSON.parse((await cli(root, "backlog", "--done", "-n", "1", "--json")).stdout) as DoneDoc;
  assert.deepEqual(capped.donePlans.entries.map((e) => e.position), [1]);
  assert.equal(capped.donePlans.older, 3);
  assert.equal(capped.fixedBugs.older, 1);
});

test("tumwater backlog --done refuses -n without it and --ready/--held beside it, in the siblings' sentences", async () => {
  const root = makeRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), DONE_BACKLOG_PLANS);
  const noDone = await cli(root, "backlog", "-n", "5");
  assert.equal(noDone.code, 1);
  assert.match(noDone.stderr, /-n needs --done \(it limits the finished entries listed\)/);
  const readyDone = await cli(root, "backlog", "--ready", "--done");
  assert.equal(readyDone.code, 1);
  assert.match(readyDone.stderr, /--ready needs the active list \(finished entries carry no holds\)/);
  const heldDone = await cli(root, "backlog", "--done", "--held");
  assert.equal(heldDone.code, 1);
  assert.match(heldDone.stderr, /--held needs the active list \(finished entries carry no holds\)/);
});

test("tumwater backlog --done refuses an over-range -n with the sibling's between-1-and-cap rebuke", async () => {
  const root = makeRepo();
  // The sibling list shells bound `-n` at BACKLOG_MAX_LISTED (parseCountArg's max); the
  // unified view's finished sections share that ceiling, so one over it rebukes with the
  // shared wording and the ceiling itself still lists (empty archives → the two no-lines).
  const over = await cli(root, "backlog", "--done", "-n", "100001");
  assert.equal(over.code, 1);
  assert.match(over.stderr, /-n must be between 1 and 100000 \(got "100001"\)/);
  const atCap = await cli(root, "backlog", "--done", "-n", "100000");
  assert.equal(atCap.code, 0, atCap.stderr);
  assert.equal(atCap.stdout, "no done plans\n\nno fixed bugs\n");
});

test("renderBacklogMarkdown puts the working-on-it mark after the hold mark", () => {
  const root = tmpdir();
  fs.writeFileSync(path.join(root, "PLANS.md"), PLANS_MD);
  fs.writeFileSync(path.join(root, "BUGS.md"), BUGS_MD);
  const payload = backlogPayload(root);
  const md = renderBacklogMarkdown({
    ...payload,
    holds: { plans: [null, "needs-review"], bugs: [null] },
    inProgress: { plans: [null, "feature-2"], bugs: [null] },
  });
  assert.match(md, /^### Timestamp of last result \(planned 2026-09-24\) \[blocked: needs review\] \[working on it: feature #2\]$/m);
  assert.match(md, /^### Show open bugs in the GUI \(planned 2026-09-25\)$/m);
});

test("tumwater backlog shows the working-on-it mark and --json carries inProgress arrays", async () => {
  const root = makeRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), PLANS_MD);
  fs.writeFileSync(path.join(root, "BUGS.md"), BUGS_MD);
  saveRunnerState(root, {
    ...loadRunnerState(root, "feature-2"),
    claim: { file: "PLANS.md", key: "show open bugs in the gui", title: "Show open bugs in the GUI", at: 1, source: "assigned" },
  });
  const md = await runCli(root, "backlog");
  assert.match(md.out, /^### Show open bugs in the GUI \(planned 2026-09-25\) \[working on it: feature #2\]$/m);
  const doc = JSON.parse((await runCli(root, "backlog", "--json")).out) as {
    plans: unknown[];
    bugs: unknown[];
    inProgress: { plans: (string | null)[]; bugs: (string | null)[] };
  };
  assert.equal(doc.inProgress.plans.length, doc.plans.length);
  assert.equal(doc.inProgress.bugs.length, doc.bugs.length);
  assert.deepEqual(doc.inProgress.plans.filter((x) => x !== null), ["feature-2"]);
});

test("readyBacklog keeps only unheld entries and their parallel arrays", () => {
  const e = (title: string) => ({ title, body: "b" });
  const view = {
    plans: [e("A"), e("B"), e("C")],
    bugs: [e("X"), e("Y")],
    questions: [e("Q")],
    holds: { plans: ["refused" as const, null, { blockedBy: ["Foo 1/2"] }], bugs: [null, "needs-review" as const] },
    inProgress: { plans: [null, "feature-2", null], bugs: [null, null] },
  };
  const out = readyBacklog(view);
  assert.deepEqual(out.plans.map((p) => p.title), ["B"]);
  assert.deepEqual(out.holds?.plans, [null]);
  assert.deepEqual(out.inProgress?.plans, ["feature-2"]);
  assert.deepEqual(out.bugs.map((b) => b.title), ["X"]);
  assert.deepEqual(out.holds?.bugs, [null]);
  assert.deepEqual(out.questions, view.questions);
  const bare = { plans: [e("A")], bugs: [], questions: [] };
  assert.deepEqual(readyBacklog(bare), bare);
});

test("heldBacklog keeps only held entries and their parallel arrays, emptying an all-eligible view", () => {
  const e = (title: string) => ({ title, body: "b" });
  const view = {
    plans: [e("A"), e("B"), e("C")],
    bugs: [e("X"), e("Y")],
    questions: [e("Q")],
    holds: { plans: ["refused" as const, null, { blockedBy: ["Foo 1/2"] }], bugs: [null, "needs-review" as const] },
    inProgress: { plans: [null, "feature-2", null], bugs: [null, null] },
  };
  const out = heldBacklog(view);
  assert.deepEqual(out.plans.map((p) => p.title), ["A", "C"]);
  assert.deepEqual(out.holds?.plans, ["refused", { blockedBy: ["Foo 1/2"] }]);
  assert.deepEqual(out.inProgress?.plans, [null, null]);
  assert.deepEqual(out.bugs.map((b) => b.title), ["Y"]);
  assert.deepEqual(out.holds?.bugs, ["needs-review"]);
  assert.deepEqual(out.inProgress?.bugs, [null]);
  assert.deepEqual(out.questions, view.questions);
  const bare = { plans: [e("A")], bugs: [], questions: [] };
  assert.deepEqual(heldBacklog(bare), bare);
  // An all-eligible view (no holds) empties under --held: every plan and bug is dropped.
  const allEligible = { ...view, holds: { plans: [null, null, null], bugs: [null, null] } };
  const emptied = heldBacklog(allEligible);
  assert.deepEqual(emptied.plans, []);
  assert.deepEqual(emptied.bugs, []);
  assert.deepEqual(emptied.holds?.plans, []);
  assert.deepEqual(emptied.questions, view.questions);
});

test("grepBacklog keeps a matched question's askedBy on the row", () => {
  const e = (title: string) => ({ title, body: "b" });
  const view: BacklogView = {
    plans: [],
    bugs: [],
    questions: [e("Q one (asked by director 2026-10-01)"), e("Widget Q (asked by plan 2026-10-02)")],
    holds: { plans: [], bugs: [] },
    inProgress: { plans: [], bugs: [] },
  };
  const out = grepBacklog(positionBacklog(view), "Widget");
  assert.equal(out.questions.length, 1);
  assert.equal(out.questions[0]!.position, 2);
  assert.equal(out.questions[0]!.askedBy, "plan");
});

test("grepBacklog keeps only entries matching the pattern, with parallel arrays", () => {
  const e = (title: string, body = "b") => ({ title, body });
  const view = {
    plans: [e("One widget"), e("Two"), e("Widget three", "body with widget")],
    bugs: [e("Widget bug"), e("Other")],
    questions: [e("Q?"), e("Widget Q")],
    holds: { plans: ["refused" as const, null, null], bugs: [null, null] },
    inProgress: { plans: [null, "feature-2", null], bugs: [null, null] },
  };
  const out = grepBacklog(view, "widget");
  assert.deepEqual(out.plans.map((p) => p.title), ["One widget", "Widget three"]);
  assert.deepEqual(out.holds?.plans, ["refused", null]);
  assert.deepEqual(out.inProgress?.plans, [null, null]);
  assert.deepEqual(out.bugs.map((b) => b.title), ["Widget bug"]);
  assert.deepEqual(out.questions.map((q) => q.title), ["Widget Q"]);
  const bare = { plans: [e("No match")], bugs: [], questions: [] };
  assert.deepEqual(grepBacklog(bare, "widget").plans, []);
  assert.deepEqual(grepBacklog(bare, "No match"), bare);
});

test("positionBacklog numbers each section 1-based and the filters keep the kept objects' positions", () => {
  const e = (title: string) => ({ title, body: "b" });
  // Three open plans, the first held; each title is distinct so the grep below is
  // discriminating. Works the expected positions from the fixture order and each filter,
  // not from any command output.
  const view: BacklogView = {
    plans: [e("One"), e("Two widget"), e("Three")],
    bugs: [e("X"), e("Y")],
    questions: [e("Q one"), e("Q two widget")],
    holds: { plans: ["refused", null, null], bugs: [null, null] },
    inProgress: { plans: [null, null, null], bugs: [null, null] },
  };
  const numbered = positionBacklog(view);
  assert.deepEqual(numbered.plans.map((p) => p.position), [1, 2, 3]);
  assert.deepEqual(numbered.bugs.map((b) => b.position), [1, 2]);
  assert.deepEqual(numbered.questions.map((q) => q.position), [1, 2]);
  // --ready drops the held first plan; the survivors keep their unfiltered positions.
  const ready = readyBacklog(numbered);
  assert.deepEqual(ready.plans.map((p) => p.title), ["Two widget", "Three"]);
  assert.deepEqual(ready.plans.map((p) => p.position), [2, 3]);
  assert.deepEqual(ready.holds?.plans, [null, null]);
  // --held keeps only the held first plan, at its own position.
  const held = heldBacklog(numbered);
  assert.deepEqual(held.plans.map((p) => p.position), [1]);
  assert.deepEqual(held.holds?.plans, ["refused"]);
  // --grep keeps a match's unfiltered position: only the second plan, second question match.
  const grepped = grepBacklog(numbered, "widget");
  assert.deepEqual(grepped.plans.map((p) => p.position), [2]);
  assert.deepEqual(grepped.bugs.map((b) => b.position), []);
  assert.deepEqual(grepped.questions.map((q) => q.position), [2]);
});

test("tumwater backlog --ready hides held entries and counts them", async () => {
  const root = makeRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), [
    "# Plans", "## Planned",
    "### Refused plan (planned 2026-10-03)", "**Refused 2026-10-07 by feature: no**",
    "### Ready plan (planned 2026-10-04)", "body",
    "## Done", "_None._",
  ].join("\n"));
  fs.writeFileSync(path.join(root, "BUGS.md"), [
    "# Bugs", "## Open", "### Real bug (reported 2026-10-02)", "repro", "## Fixed", "_None._",
  ].join("\n"));
  const ok = await runCli(root, "backlog", "--ready");
  assert.equal(ok.code, 0);
  assert.match(ok.out, /### Ready plan/);
  assert.match(ok.out, /### Real bug/);
  assert.doesNotMatch(ok.out, /Refused plan/);
  assert.ok(ok.out.trimEnd().endsWith("_(1 held entry hidden; run `tumwater backlog` to see them)_"));
  const json = JSON.parse((await runCli(root, "backlog", "--ready", "--json")).out);
  assert.equal(json.plans.length, 1);
  // The kept ready plan keeps its unfiltered position (the held first plan took 1); a payload
  // that renumbered the filtered array would hand it 1.
  assert.equal(json.plans[0]!.position, 2);
  assert.equal(json.plans[0]!.title, "Ready plan (planned 2026-10-04)");
  assert.deepEqual(json.holds.plans, [null]);
  assert.equal(json.bugs.length, 1);
  assert.equal(json.bugs[0]!.position, 1);
  fs.writeFileSync(path.join(root, "PLANS.md"), "# Plans\n## Planned\n### Ready plan (planned 2026-10-04)\nbody\n## Done\n_None._\n");
  const none = await runCli(root, "backlog", "--ready");
  assert.doesNotMatch(none.out, /hidden/);
});

test("tumwater backlog --grep keeps only matching entries and composes with --ready and --json", async () => {
  const root = makeRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), [
    "# Plans", "## Planned",
    "### Refused plan (planned 2026-10-03)", "**Refused 2026-10-07 by feature: no**",
    "### Ready plan with widget (planned 2026-10-04)", "body",
    "## Done", "_None._",
  ].join("\n"));
  fs.writeFileSync(path.join(root, "BUGS.md"), [
    "# Bugs", "## Open",
    "### Real bug (reported 2026-10-02)", "repro",
    "### Widget bug (reported 2026-10-03)", "repro",
    "## Fixed", "_None._",
  ].join("\n"));
  fs.writeFileSync(path.join(root, "QUESTIONS.md"), [
    "# Questions", "## Open",
    "### Widget question (planned 2026-10-05)", "q",
    "## Answered", "_None._",
  ].join("\n"));
  const md = await runCli(root, "backlog", "--grep", "widget");
  assert.equal(md.code, 0);
  assert.match(md.out, /### Ready plan with widget/);
  assert.match(md.out, /### Widget bug/);
  assert.match(md.out, /### Widget question/);
  assert.doesNotMatch(md.out, /Refused plan/);
  assert.doesNotMatch(md.out, /Real bug/);
  const doc = JSON.parse((await runCli(root, "backlog", "--grep", "widget", "--json")).out) as {
    plans: { position: number; title: string }[]; bugs: { position: number; title: string }[]; questions: { position: number; title: string }[];
  };
  assert.deepEqual(doc.plans.map((p) => p.title), ["Ready plan with widget (planned 2026-10-04)"]);
  // The surviving second plan keeps its unfiltered position (a renumbering payload gives it 1).
  assert.deepEqual(doc.plans.map((p) => p.position), [2]);
  assert.deepEqual(doc.bugs.map((b) => b.title), ["Widget bug (reported 2026-10-03)"]);
  assert.deepEqual(doc.bugs.map((b) => b.position), [2]);
  assert.deepEqual(doc.questions.map((q) => q.title), ["Widget question (planned 2026-10-05)"]);
  assert.deepEqual(doc.questions.map((q) => q.position), [1]);
  // --grep composes with --ready: only the unheld match stays, and the hidden count counts it.
  fs.writeFileSync(path.join(root, "PLANS.md"), [
    "# Plans", "## Planned",
    "### Refused widget (planned 2026-10-03)", "**Refused 2026-10-07 by feature: no**",
    "### Ready widget (planned 2026-10-04)", "body",
    "## Done", "_None._",
  ].join("\n"));
  const ready = await runCli(root, "backlog", "--grep", "widget", "--ready");
  assert.equal(ready.code, 0);
  assert.match(ready.out, /### Ready widget/);
  assert.doesNotMatch(ready.out, /Refused widget/);
  assert.ok(ready.out.trimEnd().endsWith("_(1 held entry hidden; run `tumwater backlog` to see them)_"));
  // No value, a repeat, and an unknown flag each fail; the unknown names --grep in the list.
  const noValue = await runCli(root, "backlog", "--grep");
  assert.equal(noValue.code, 1);
  assert.match(noValue.out, /backlog --grep needs text/);
  const repeat = await runCli(root, "backlog", "--grep", "a", "--grep", "b");
  assert.equal(repeat.code, 1);
  assert.match(repeat.out, /--grep may only be given once/);
  assert.match((await runCli(root, "backlog", "--bogus")).out, /--grep/);
  // `tumwater help backlog` names --ready, --held, --grep, --done and --follow.
  assert.match((await runCli(root, "help", "backlog")).out, /backlog \[--ready\] \[--held\] \[--grep <text>\] \[--done\] \[-f\/--follow\] \[--json\]/);
});

test("renderBacklogMarkdown prints a blocked series as one heading", () => {
  const plan = (title: string) => ({ title, body: `body of ${title}` });
  const base = { bugs: [], questions: [] } as unknown as Parameters<typeof renderBacklogMarkdown>[0];
  const view = (titles: string[], holds: unknown[], inProgress?: (string | null)[]) =>
    renderBacklogMarkdown({
      ...base,
      plans: titles.map(plan),
      holds: { plans: holds, bugs: [] },
      ...(inProgress ? { inProgress: { plans: inProgress, bugs: [] } } : {}),
    } as never);
  const titles = ["Ready", "S, part 1/3: a", "S, part 2/3: b", "S, part 3/3: c", "Other"];
  const holds = [null, null, { blockedBy: ["S 1/3"] }, { blockedBy: ["S 2/3"] }, null];
  const out = view(titles, holds);
  const heading = "### S, 2 blocked parts (2/3–3/3) [blocked: each waits on an earlier part]";
  assert.equal(out.split(heading).length, 2);
  assert.ok(out.includes("  body of Ready") && out.includes("  body of S, part 1/3: a") && out.includes("  body of Other"));
  assert.ok(!out.includes("body of S, part 2/3") && !out.includes("body of S, part 3/3"));
  assert.ok(out.indexOf("body of S, part 1/3") < out.indexOf(heading));
  assert.ok(out.indexOf(heading) < out.indexOf("### Other"));
  assert.match(out, /_\(each blocked series is one heading; /);

  // A claimed part stays a full entry with its mark.
  const claimed = view(titles, holds, [null, null, "feature #2", null, null]);
  assert.match(claimed, /^### S, part 2\/3: b \[blocked: requires S 1\/3\] \[working on it: feature #2\]$/m);
  // A lone blocked part, or a refused second part, groups nothing and adds no footer.
  for (const h of [[null, null, { blockedBy: ["S 1/3"] }, null, null], [null, null, "refused", { blockedBy: ["S 2/3"] }, null]]) {
    const o = view(titles, h);
    assert.ok(!o.includes("blocked parts"));
    assert.ok(!o.includes("each blocked series"));
    assert.ok(o.includes("body of S, part 3/3"));
  }
});

test("tumwater backlog prints a blocked series once; --json still lists every part", async () => {
  const root = makeRepo();
  fs.writeFileSync(
    path.join(root, "PLANS.md"),
    [
      "# Plans", "## Planned",
      "### Ser, part 1/3: a (planned 2026-10-01)", "body1",
      "### Ser, part 2/3: b (planned 2026-10-01; requires Ser 1/3 landed)", "body2",
      "### Ser, part 3/3: c (planned 2026-10-01; requires Ser 2/3 landed)", "body3",
      "## Done", "_None._",
    ].join("\n"),
  );
  const human = await runCli(root, "backlog");
  assert.equal(human.code, 0);
  assert.equal(human.out.split("### Ser, 2 blocked parts (2/3–3/3)").length, 2);
  assert.ok(!human.out.includes("body2"));
  const asJson = await runCli(root, "backlog", "--json");
  const payload = JSON.parse(asJson.out) as { plans: unknown[]; holds: { plans: unknown[] } };
  assert.equal(payload.plans.length, 3);
  assert.equal(payload.holds.plans.length, 3);
});

test("positionBacklog adds since/ageDays from each heading's filing stamp", () => {
  const now = Date.parse("2026-12-02T00:00:00Z");
  const e = (title: string) => ({ title, body: "b" });
  const view: BacklogView = {
    plans: [e("Show open bugs (planned 2026-09-25)"), e("Undated plan")],
    bugs: [e("Logs rotate (reported 2026-09-25)")],
    questions: [e("Which backend? (asked by director 2026-10-01)"), e("Undated question")],
  };
  const out = positionBacklog(view, now);
  assert.equal(out.plans[0]!.position, 1);
  assert.equal(out.plans[0]!.since, "2026-09-25");
  assert.equal(out.plans[0]!.ageDays, 68);
  assert.equal("since" in out.plans[1]!, false);
  assert.equal("ageDays" in out.plans[1]!, false);
  assert.equal(out.bugs[0]!.since, "2026-09-25");
  assert.equal(out.bugs[0]!.ageDays, 68);
  assert.equal(out.questions[0]!.since, "2026-10-01");
  assert.equal(out.questions[0]!.ageDays, 62);
  assert.equal("since" in out.questions[1]!, false);
  assert.equal(out.questions[0]!.askedBy, "director");
  assert.equal(out.questions[1]!.askedBy, null);
  assert.equal("askedBy" in out.plans[0]!, false);
  assert.equal("askedBy" in out.bugs[0]!, false);
  // Filters keep the pair on each kept row and drop it with the rows they drop.
  const grepped = grepBacklog(out, "Logs");
  assert.deepEqual(grepped.bugs.map((b) => b.since), ["2026-09-25"]);
  assert.equal(grepped.plans.length, 0);
});

test("positionBacklog puts each plan/bug row's own hold and inProgress on the row", () => {
  const e = (title: string) => ({ title, body: "b" });
  const view: BacklogView = {
    plans: [e("Ready plan"), e("Refused plan")],
    bugs: [e("Claimed bug")],
    questions: [e("Q one")],
    holds: { plans: [null, "refused" as const], bugs: [null] },
    inProgress: { plans: [null, null], bugs: ["bugfix-2"] },
  };
  const out = positionBacklog(view);
  assert.equal(out.plans[0]!.hold, null);
  assert.equal(out.plans[0]!.inProgress, null);
  assert.equal(out.plans[1]!.hold, "refused");
  assert.equal(out.plans[1]!.inProgress, null);
  assert.equal(out.bugs[0]!.hold, null);
  assert.equal(out.bugs[0]!.inProgress, "bugfix-2");
  // Question rows carry askedBy; plan/bug rows carry neither key.
  assert.deepEqual(Object.keys(out.questions[0]!), ["position", "title", "body", "askedBy"]);
  assert.equal(out.questions[0]!.askedBy, null);
  assert.equal("askedBy" in out.plans[0]!, false);
  assert.equal("askedBy" in out.bugs[0]!, false);
  // A bare view yields nulls on each plan/bug row.
  const bare = positionBacklog({ plans: [e("A")], bugs: [e("B")], questions: [] });
  assert.equal(bare.plans[0]!.hold, null);
  assert.equal(bare.plans[0]!.inProgress, null);
  assert.equal(bare.bugs[0]!.hold, null);
  assert.equal(bare.bugs[0]!.inProgress, null);
});

test("filtered rows keep their own hold/inProgress and unfiltered position", () => {
  const e = (title: string) => ({ title, body: "b" });
  const view: BacklogView = {
    plans: [e("Refused plan"), e("Ready plan")],
    bugs: [e("Claimed bug"), e("Plain bug")],
    questions: [e("Q")],
    holds: { plans: ["refused" as const, null], bugs: [null, null] },
    inProgress: { plans: [null, null], bugs: ["bugfix-2", null] },
  };
  const numbered = positionBacklog(view);
  const grepped = grepBacklog(numbered, "Claimed");
  assert.equal(grepped.bugs.length, 1);
  assert.equal(grepped.bugs[0]!.position, 1);
  assert.equal(grepped.bugs[0]!.inProgress, "bugfix-2");
  assert.equal(grepped.bugs[0]!.hold, null);
  const ready = readyBacklog(numbered);
  // The refused plan is dropped; the kept ready plan carries hold: null on its own row.
  assert.deepEqual(ready.plans.map((p) => p.title), ["Ready plan"]);
  assert.equal(ready.plans[0]!.position, 2);
  assert.equal(ready.plans[0]!.hold, null);
  assert.equal(ready.plans[0]!.inProgress, null);
  assert.deepEqual(ready.bugs.map((b) => b.inProgress), ["bugfix-2", null]);
});

// The backlog stanza's three --json field lists and the positioned payload behind them:
// positionBacklog's rows and the document it returns are the payload `tumwater backlog --json`
// prints (cmdBacklog positions the view once), so the stanza's lists deepEqual the builders'
// actual keys in insertion order — the contract the init and questions keys checks in
// help.test.ts pin — and a row key added to positionBacklog without the stanza growing fails
// here naming the extra key.

/** The keys-check view: an undated plan and bug (the base row keys), a dated plan and bug
 * (the filing stamp's since/ageDays pair), and questions — one carrying an `(asked by …)`
 * clause with a filing stamp, one undated — with holds and inProgress passed so every plan/bug
 * row carries both keys. */
const BACKLOG_KEYS_VIEW: BacklogView = {
  plans: [
    { title: "Show open bugs (planned 2026-09-25)", body: "b" },
    { title: "Undated plan", body: "b" },
  ],
  bugs: [
    { title: "Logs rotate (reported 2026-09-25)", body: "b" },
    { title: "Undated bug", body: "b" },
  ],
  questions: [
    { title: "Which backend? (asked by feature-1 2026-10-01)", body: "b" },
    { title: "Undated question", body: "b" },
  ],
  holds: { plans: [null, null], bugs: [null, null] },
  inProgress: { plans: [null, null], bugs: ["bugfix-1", null] },
};

/** One field list out of the backlog topic: the pattern quotes the amended stanza wording, and
 * the captured list splits on commas like the init and questions checks'. */
function backlogFieldList(topic: string, pattern: RegExp): string[] {
  const match = pattern.exec(topic);
  assert.ok(match, `the backlog topic no longer carries ${pattern}`);
  return match[1]!.split(",").map((word) => word.trim()).filter((word) => word.length > 0);
}

/** The init check's drift message, naming the surface whose list moved. */
function assertBacklogFields(surface: string, helpFields: string[], codeFields: string[]): void {
  assertFieldListDrift(
    `help backlog's ${surface}`,
    "the builder's keys",
    helpFields,
    codeFields,
  );
}

test("backlog help's --json field lists deepEqual the positioned payload's keys", () => {
  const topic = oneLine(helpTopic("backlog")!);
  const out = positionBacklog(BACKLOG_KEYS_VIEW, Date.parse("2026-12-14T00:00:00Z"));

  // The document's top-level keys: the three entry arrays plus holds and inProgress.
  assertBacklogFields(
    "document's",
    backlogFieldList(topic, /backlog data — the ((?:\w+, )+\w+) keys:/),
    Object.keys(out),
  );

  // Plan/bug rows: the base five on an undated row; the dated row adds the clause's pair.
  const rowList = backlogFieldList(topic, /plan and bug rows carry ((?:\w+, )+\w+), plus/);
  assertBacklogFields("plan rows'", rowList, Object.keys(out.plans[1]!));
  assertBacklogFields("bug rows'", rowList, Object.keys(out.bugs[1]!));
  assert.deepEqual(Object.keys(out.plans[0]!), [...rowList, "since", "ageDays"]);
  assert.deepEqual(Object.keys(out.bugs[0]!), [...rowList, "since", "ageDays"]);

  // Question rows: the base four on an undated row; the dated asker row adds the same pair.
  const questionList = backlogFieldList(topic, /question rows carry ((?:\w+, )+\w+), plus/);
  assertBacklogFields("question rows'", questionList, Object.keys(out.questions[1]!));
  assert.deepEqual(Object.keys(out.questions[0]!), [...questionList, "since", "ageDays"]);
});
