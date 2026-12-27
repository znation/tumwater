import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { initProject } from "../src/init/init.js";
import { entryKey } from "../src/backlog/backlog-parts.js";
import { openBugs, plannedPlans, entryAgeSuffix } from "../src/backlog/backlog.js";
import { renderBacklogListText, renderShownBacklogText } from "../src/cli/cli-backlog-view.js";
import { helpTopic } from "../src/cli/cli-help.js";
import { saveRunnerState } from "../src/runner/runner-state.js";
import { loadRunnerState } from "../src/runner/runner-state-load.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { cli } from "./helpers/cli-harness.js";
import { expectFailAsync } from "./helpers/exit-capture.js";
import { oneLine, utcDaysAgoKey } from "./helpers/oracles.js";
import { assertFieldListDrift } from "./helpers/field-list-drift.js";

// The list half (`tumwater plan/bug --list`): the numbered read counterpart of the
// --edit/--cancel writes, sharing one fixture shape (a plan blocked by a still-planned
// prerequisite, a bug held by a Refused note) so a printed position can be pinned against the
// entry the write half actually acts on.

/** A PLANS.md with two `## Planned` entries in one series: part 1 eligible, part 2 blocked by
 * the still-planned part 1 through its heading's `requires … landed` clause. */
function seededPlansForList(): string {
  return [
    "# Plans",
    "",
    "## Planned",
    "",
    "### Export series, part 1/2: add export (planned 2026-10-01)",
    "",
    "body one",
    "",
    "### Export series, part 2/2: add import (planned 2026-10-02) (requires Export series 1/2 landed)",
    "",
    "body two",
    "",
    "## Done",
    "",
    "_None yet._",
    "",
  ].join("\n");
}

/** A BUGS.md with two `## Open` entries: position 1 is held by a Refused note, position 2 is
 * eligible. */
function seededBugsForList(): string {
  return [
    "# Bugs",
    "",
    "## Open",
    "",
    "### held bug (reported by the operator 2026-10-01)",
    "",
    "**Refused 2026-10-01 by bugfix: not reproducible.**",
    "",
    "### open bug (reported by the operator 2026-10-02)",
    "",
    "body two",
    "",
    "## Fixed",
    "",
    "_None yet._",
    "",
  ].join("\n");
}

test("plan|bug --list --ready keeps the claimable entries under their unfiltered numbers", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), seededPlansForList());
  fs.writeFileSync(path.join(repo, "BUGS.md"), seededBugsForList());
  const p1 = "Export series, part 1/2: add export (planned 2026-10-01)";
  const b2 = "open bug (reported by the operator 2026-10-02)";
  let r = await cli(repo, "plan", "--list", "--ready");
  assert.equal(r.code, 0);
  assert.equal(
    r.stdout,
    `planned features in PLANS.md:\n1. ${p1}${entryAgeSuffix(p1)}\n(1 held entry hidden; run \`tumwater plan --list\` to see them)\n`,
  );
  r = await cli(repo, "bug", "--list", "--ready");
  assert.equal(
    r.stdout,
    `open bugs in BUGS.md:\n2. ${b2}${entryAgeSuffix(b2)}\n(1 held entry hidden; run \`tumwater bug --list\` to see them)\n`,
  );
  r = await cli(repo, "bug", "--list", "--ready", "--json");
  const parsed = JSON.parse(r.stdout) as { entries: { position: number; hold: unknown }[] };
  assert.equal(parsed.entries.length, 1);
  assert.equal(parsed.entries[0]!.position, 2);
  assert.equal(parsed.entries[0]!.hold, null);
  r = await cli(repo, "plan", "--list", "--ready", "--grep", "add import");
  assert.equal(r.stdout, "no planned features ready (1 held; run `tumwater plan --list` to see them)\n");
});

test("plan|bug --list --held keeps the held entries under their unfiltered numbers", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), seededPlansForList());
  fs.writeFileSync(path.join(repo, "BUGS.md"), seededBugsForList());
  const p2 = "Export series, part 2/2: add import (planned 2026-10-02) (requires Export series 1/2 landed)";
  const b1 = "held bug (reported by the operator 2026-10-01)";
  let r = await cli(repo, "plan", "--list", "--held");
  assert.equal(r.code, 0);
  assert.equal(
    r.stdout,
    `planned features in PLANS.md:\n2. ${p2} [blocked: requires Export series 1/2]${entryAgeSuffix(p2)}\n(1 unheld entry hidden; run \`tumwater plan --list\` to see them)\n`,
  );
  r = await cli(repo, "bug", "--list", "--held");
  assert.equal(r.code, 0);
  assert.equal(
    r.stdout,
    `open bugs in BUGS.md:\n1. ${b1} [blocked: refused]${entryAgeSuffix(b1)}\n(1 unheld entry hidden; run \`tumwater bug --list\` to see them)\n`,
  );
  // --held --json lists only the held entries with their holds and original positions.
  r = await cli(repo, "bug", "--list", "--held", "--json");
  let parsed = JSON.parse(r.stdout) as { entries: { position: number; hold: unknown }[] };
  assert.equal(parsed.entries.length, 1);
  assert.equal(parsed.entries[0]!.position, 1);
  assert.equal(parsed.entries[0]!.hold, "refused");
  r = await cli(repo, "plan", "--list", "--held", "--json");
  parsed = JSON.parse(r.stdout) as { entries: { position: number; hold: unknown }[] };
  assert.equal(parsed.entries.length, 1);
  assert.equal(parsed.entries[0]!.position, 2);
  assert.deepEqual(parsed.entries[0]!.hold, { blockedBy: ["Export series 1/2"] });
});

test("plan|bug --list --held composes with --grep, prints the empty-held line, and refuses --done and --ready", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "BUGS.md"), [
    "# Bugs", "", "## Open", "",
    "### held bug (reported by the operator 2026-10-01)", "",
    "**Refused 2026-10-01 by bugfix: not reproducible.**", "",
    "### waiting bug (reported by the operator 2026-10-02)", "",
    "**Needs review 2026-11-01 by bugfix: waiting for the next failure**", "",
    "### open bug (reported by the operator 2026-10-03)", "",
    "body three", "",
    "## Fixed", "", "_None yet._", "",
  ].join("\n"));
  // A refused bug and a bugfix awaiting-recurrence bug are both kept; the plain bug is hidden.
  let r = await cli(repo, "bug", "--list", "--held");
  assert.equal(r.code, 0);
  const b1 = "held bug (reported by the operator 2026-10-01)";
  const b2 = "waiting bug (reported by the operator 2026-10-02)";
  assert.equal(
    r.stdout,
    [
      "open bugs in BUGS.md:",
      `1. ${b1} [blocked: refused]${entryAgeSuffix(b1)}`,
      `2. ${b2} [blocked: waiting for a recurrence] (closes now unless it recurs)${entryAgeSuffix(b2)}`,
      "(1 unheld entry hidden; run `tumwater bug --list` to see them)",
      "",
    ].join("\n"),
  );
  // --held --grep keeps only held entries whose heading or body matches.
  r = await cli(repo, "bug", "--list", "--held", "--grep", "waiting");
  assert.match(r.stdout, /^open bugs in BUGS\.md:\n2\. waiting bug/);
  assert.doesNotMatch(r.stdout, /held bug/);
  r = await cli(repo, "bug", "--list", "--held", "--grep", "open bug");
  assert.equal(r.stdout, 'no open bugs held matching "open bug"\n');
  // No held bug at all prints the plain empty-held line and no hidden count.
  fs.writeFileSync(path.join(repo, "BUGS.md"), [
    "# Bugs", "", "## Open", "", "### open bug (reported by the operator 2026-10-03)", "", "body", "", "## Fixed", "", "_None yet._", "",
  ].join("\n"));
  r = await cli(repo, "bug", "--list", "--held");
  assert.equal(r.stdout, "no open bugs held\n");
  // Both commands refuse --held --done and --held --ready, and --held appears once.
  r = await cli(repo, "plan", "--list", "--held", "--done");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--held needs the active list/);
  r = await cli(repo, "bug", "--list", "--held", "--done");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--held needs the active list/);
  r = await cli(repo, "plan", "--list", "--held", "--ready");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--ready and --held are mutually exclusive/);
  r = await cli(repo, "bug", "--list", "--held", "--ready");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--ready and --held are mutually exclusive/);
  r = await cli(repo, "bug", "--list", "--held", "--held");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--held may only be given once/);
});

test("--ready appears once and does not combine with --done", async () => {
  const repo = makeRepo();
  let r = await cli(repo, "plan", "--list", "--ready", "--ready");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--ready/);
  r = await cli(repo, "bug", "--list", "--done", "--ready");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--ready needs the active list/);
});

test("plan --list prints the Planned entries numbered with their eligibility marks and age", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), seededPlansForList());
  const r = await cli(repo, "plan", "--list");
  assert.equal(r.code, 0);
  const p1 = "Export series, part 1/2: add export (planned 2026-10-01)";
  const p2 = "Export series, part 2/2: add import (planned 2026-10-02) (requires Export series 1/2 landed)";
  assert.equal(
    r.stdout,
    [
      "planned features in PLANS.md:",
      `1. ${p1}${entryAgeSuffix(p1)}`,
      `2. ${p2} [blocked: requires Export series 1/2]${entryAgeSuffix(p2)}`,
      "",
    ].join("\n"),
  );
});

test("bug --list prints the Open entries numbered with their eligibility marks and age", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "BUGS.md"), seededBugsForList());
  const r = await cli(repo, "bug", "--list");
  assert.equal(r.code, 0);
  const b1 = "held bug (reported by the operator 2026-10-01)";
  const b2 = "open bug (reported by the operator 2026-10-02)";
  assert.equal(
    r.stdout,
    [
      "open bugs in BUGS.md:",
      `1. ${b1} [blocked: refused]${entryAgeSuffix(b1)}`,
      `2. ${b2}${entryAgeSuffix(b2)}`,
      "",
    ].join("\n"),
  );
});

test("plan/bug --list --json carries positions, verbatim bodies, and holds", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), seededPlansForList());
  fs.writeFileSync(path.join(repo, "BUGS.md"), seededBugsForList());
  const plans = JSON.parse((await cli(repo, "plan", "--list", "--json")).stdout) as {
    entries: { position: number; title: string; body: string; hold: unknown }[];
  };
  assert.deepEqual(plans.entries.map((e) => e.position), [1, 2]);
  assert.equal(plans.entries[0]!.title, "Export series, part 1/2: add export (planned 2026-10-01)");
  assert.equal(plans.entries[0]!.body, "body one");
  assert.equal(plans.entries[0]!.hold, null);
  assert.equal(plans.entries[1]!.body, "body two");
  assert.deepEqual(plans.entries[1]!.hold, { blockedBy: ["Export series 1/2"] });
  const bugs = JSON.parse((await cli(repo, "bug", "--list", "--json")).stdout) as {
    entries: { position: number; title: string; body: string; hold: unknown }[];
  };
  assert.deepEqual(bugs.entries.map((e) => e.position), [1, 2]);
  assert.equal(bugs.entries[0]!.title, "held bug (reported by the operator 2026-10-01)");
  assert.equal(bugs.entries[0]!.hold, "refused");
  assert.equal(bugs.entries[1]!.hold, null);
});

test("plan --list --json keeps DEL/C1 bytes that the prose list strips", async () => {
  const repo = makeRepo();
  // DEL and a C1 control are legal JSON string bytes but terminal controls: the prose list
  // sanitizes them at say(), while --json is a data surface that must stay byte-exact. The
  // prose lists print titles only, so the controls must sit in each title for the prose
  // assertions to exercise say() at all; the bodies carry them too, for the JSON body check.
  const del = "\u007f";
  const c1 = "\u0085";
  const controls = `${del}${c1}`;
  fs.writeFileSync(
    path.join(repo, "PLANS.md"),
    [
      "# Plans",
      "",
      "## Planned",
      "",
      `### Active plan (planned 2026-10-01) ${controls}`,
      "",
      `active body ${controls} tail`,
      "",
      "## Done",
      "",
      `### Done plan (done 2026-10-02) ${controls}`,
      "",
      `done body ${controls} tail`,
      "",
    ].join("\n"),
  );
  const activeProse = await cli(repo, "plan", "--list");
  assert.equal(activeProse.code, 0);
  assert.match(activeProse.stdout, /Active plan \(planned 2026-10-01\)/, "the prose list renders the entry");
  assert.ok(!activeProse.stdout.includes(del), "prose strips DEL");
  assert.ok(!activeProse.stdout.includes(c1), "prose strips C1");
  const activeJson = await cli(repo, "plan", "--list", "--json");
  assert.equal(activeJson.code, 0);
  assert.ok(activeJson.stdout.includes(controls), "the JSON document keeps the raw bytes");
  assert.equal((JSON.parse(activeJson.stdout) as { entries: { body: string }[] }).entries[0]!.body, `active body ${controls} tail`);
  const doneProse = await cli(repo, "plan", "--list", "--done");
  assert.equal(doneProse.code, 0);
  assert.match(doneProse.stdout, /Done plan \(done 2026-10-02\)/, "the done prose list renders the entry");
  assert.ok(!doneProse.stdout.includes(del), "the done prose strips DEL");
  assert.ok(!doneProse.stdout.includes(c1), "the done prose strips C1");
  const doneJson = await cli(repo, "plan", "--list", "--done", "--json");
  assert.equal(doneJson.code, 0);
  assert.ok(doneJson.stdout.includes(controls), "the done JSON document keeps the raw bytes");
  assert.equal((JSON.parse(doneJson.stdout) as { entries: { body: string }[] }).entries[0]!.body, `done body ${controls} tail`);
});

test("a --list position is the entry --cancel and --edit act on", async () => {
  const repo = makeRepo();
  await initProject(repo, "list position cancel edit");
  fs.writeFileSync(path.join(repo, "PLANS.md"), seededPlansForList());
  // Position 2 is the blocked part 2; --cancel 2 removes exactly it.
  const cancelled = await cli(repo, "plan", "--cancel", "2");
  assert.equal(cancelled.code, 0);
  assert.match(cancelled.stdout, /cancelled plan in PLANS\.md: Export series, part 2\/2/);
  assert.deepEqual(plannedPlans(repo), ["Export series, part 1/2: add export (planned 2026-10-01)"]);
  // Position 1 is now the surviving part 1; --edit 1 rewrites it in place.
  const edited = await cli(repo, "plan", "--edit", "1", "Rewritten", "new body");
  assert.equal(edited.code, 0);
  const rewritten = "Rewritten (planned 2026-10-01)";
  assert.equal(
    (await cli(repo, "plan", "--list")).stdout,
    ["planned features in PLANS.md:", `1. ${rewritten}${entryAgeSuffix(rewritten)}`, ""].join("\n"),
  );
  // And for bugs: --cancel 2 removes the entry --list numbered 2.
  const brepo = makeRepo();
  await initProject(brepo, "list position bug cancel");
  fs.writeFileSync(path.join(brepo, "BUGS.md"), seededBugsForList());
  const bcancel = await cli(brepo, "bug", "--cancel", "2");
  assert.equal(bcancel.code, 0);
  assert.match(bcancel.stdout, /cancelled bug in BUGS\.md: open bug/);
  assert.deepEqual(openBugs(brepo), ["held bug (reported by the operator 2026-10-01)"]);
});

test("plan/bug --list prints the no-entries line for an empty or missing file", async () => {
  const repo = makeRepo();
  // Missing files: makeRepo seeds only seed.txt.
  assert.equal((await cli(repo, "plan", "--list")).stdout, "no planned features\n");
  assert.equal((await cli(repo, "bug", "--list")).stdout, "no open bugs\n");
  // Present but empty sections.
  fs.writeFileSync(
    path.join(repo, "PLANS.md"),
    ["# Plans", "", "## Planned", "", "_None yet._", "", "## Done", "", "_None yet._", ""].join("\n"),
  );
  fs.writeFileSync(
    path.join(repo, "BUGS.md"),
    ["# Bugs", "", "## Open", "", "_None yet._", "", "## Fixed", "", "_None yet._", ""].join("\n"),
  );
  assert.equal((await cli(repo, "plan", "--list")).stdout, "no planned features\n");
  assert.equal((await cli(repo, "bug", "--list")).stdout, "no open bugs\n");
  // --json still prints the document, with an empty entries array.
  const r = await cli(repo, "plan", "--list", "--json");
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), { entries: [] });
});

test("plan --list refuses a positional, an unknown flag, and repeated flags", async () => {
  const repo = makeRepo();
  let r = await cli(repo, "plan", "--list", "extra");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /tumwater plan takes no arguments/);
  r = await cli(repo, "plan", "--list", "--bogus");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /takes no arguments \(got "--bogus"\)/);
  r = await cli(repo, "plan", "--list", "--list");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--list may only be given once/);
  r = await cli(repo, "bug", "--list", "--json", "--json");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--json may only be given once/);
});

test("help topics name the --list forms", async () => {
  const repo = makeRepo();
  let r = await cli(repo, "help", "bug");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /tumwater bug --list \[-f\/--follow\] \[--ready\] \[--held\] \[--older-than <days>\] \[--grep <text>\] \[--json\]/);
  r = await cli(repo, "help", "plan");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /tumwater plan --list \[-f\/--follow\] \[--ready\] \[--held\] \[--older-than <days>\] \[--grep <text>\] \[--json\]/);
  assert.match(r.stdout, /tumwater plan --list --done \[-f\/--follow\]/);
  r = await cli(repo, "help", "bug");
  assert.match(r.stdout, /tumwater bug --list --done \[-f\/--follow\]/);
  assert.match(r.stdout, /--grep <text>/);
  assert.match((await cli(repo, "help", "plan")).stdout, /--grep <text>/);
  assert.match((await cli(repo, "help", "questions")).stdout, /--grep <text>/);
});

test("plan|bug --list --done --grep keeps matches under their unfiltered numbers", async () => {
  const repo = makeRepo();
  fs.writeFileSync(
    path.join(repo, "PLANS.md"),
    "# Plans\n\n## Planned\n\n## Done\n\n### Alpha (done 2026-10-05)\n\nuses Widget here\n\n### Beta (done 2026-10-04)\n\nnothing\n\n### Gamma (done 2026-10-03)\n\nthe WIDGET again\n\n### Delta widget (done 2026-10-02)\n",
  );
  let r = await cli(repo, "plan", "--list", "--done", "--grep", "widget");
  assert.equal(r.code, 0);
  assert.equal(
    r.stdout,
    'done plans in PLANS.md matching "widget", newest first:\n1. Alpha (done 2026-10-05)\n3. Gamma (done 2026-10-03)\n4. Delta widget (done 2026-10-02)\n',
  );
  const shown = await cli(repo, "plan", "--show", "3", "--done");
  assert.match(shown.stdout, /Gamma/);
  r = await cli(repo, "plan", "--list", "--done", "--grep", "widget", "-n", "1");
  assert.match(r.stdout, /^done plans in PLANS\.md matching "widget", newest first:\n1\. Alpha.*\n\(2 older; -n 3 shows more\)\n$/);
  const doc = JSON.parse((await cli(repo, "plan", "--list", "--done", "--grep", "widget", "--json")).stdout) as {
    entries: { position: number }[];
    older: number;
  };
  assert.deepEqual(doc.entries.map((e) => e.position), [1, 3, 4]);
  assert.equal(doc.older, 0);
  assert.equal((await cli(repo, "plan", "--list", "--done", "--grep", "zzz")).stdout, 'no done plans match "zzz"\n');
  fs.writeFileSync(path.join(repo, "BUGS.md"), "# Bugs\n\n## Open\n\n## Fixed\n\n### Crash (fixed 2026-10-01)\n\nNull Deref\n\n### Hang (fixed 2026-09-30)\n");
  r = await cli(repo, "bug", "--list", "--done", "--grep", "deref");
  assert.equal(r.stdout, 'fixed bugs in BUGS.md matching "deref", newest first:\n1. Crash (fixed 2026-10-01)\n');
});

test("--grep needs a value and appears once, on the active list too", async () => {
  const repo = makeRepo();
  let r = await cli(repo, "plan", "--list", "--grep", "x", "--grep", "y");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--grep may only be given once/);
  r = await cli(repo, "plan", "--list", "--grep");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--grep needs text/);
  r = await cli(repo, "plan", "--list", "--done", "--grep", "x", "--grep", "y");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--grep may only be given once/);
  r = await cli(repo, "plan", "--list", "--done", "--grep");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--grep needs text/);
});

test("plan|bug --list --grep searches the active entries under their unfiltered numbers", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), seededPlansForList());
  fs.writeFileSync(path.join(repo, "BUGS.md"), seededBugsForList());
  let r = await cli(repo, "plan", "--list", "--grep", "import");
  assert.equal(r.code, 0);
  const p2 = "Export series, part 2/2: add import (planned 2026-10-02) (requires Export series 1/2 landed)";
  assert.equal(
    r.stdout,
    ["planned features in PLANS.md:", `2. ${p2} [blocked: requires Export series 1/2]${entryAgeSuffix(p2)}`, ""].join("\n"),
  );
  // A printed position still reaches --show.
  assert.match((await cli(repo, "plan", "--show", "2")).stdout, /Export series, part 2\/2: add import/);
  // Case-insensitive, and a no-match pattern prints no-match prose without exiting 1.
  r = await cli(repo, "plan", "--list", "--grep", "NOPE");
  assert.equal(r.code, 0);
  assert.equal(r.stdout, 'no planned features match "NOPE"\n');
  // --json keeps each match's original position and its parallel hold.
  const doc = JSON.parse((await cli(repo, "plan", "--list", "--grep", "import", "--json")).stdout) as {
    entries: { position: number; hold: unknown }[];
  };
  assert.deepEqual(doc.entries.map((e) => e.position), [2]);
  assert.deepEqual(doc.entries[0]!.hold, { blockedBy: ["Export series 1/2"] });
  // Bugs search too, likewise number-keeping.
  r = await cli(repo, "bug", "--list", "--grep", "open bug");
  const b2 = "open bug (reported by the operator 2026-10-02)";
  assert.equal(r.stdout, ["open bugs in BUGS.md:", `2. ${b2}${entryAgeSuffix(b2)}`, ""].join("\n"));
});

test("a --show in --grep's value slot is the pattern, so plan|bug --list --grep --show filters instead of entering the detail view", async () => {
  const repo = makeRepo();
  await initProject(repo, "flag-shaped grep test");
  // The bodies spelling the runbook's literal "--show" are the pattern the list greps for.
  fs.writeFileSync(
    path.join(repo, "PLANS.md"),
    [
      "# Plans", "", "## Planned", "",
      "### Grepable plan (planned 2026-10-01)", "",
      "follow tumwater plan --show 2 from the guide", "",
      "## Done", "", "_None yet._", "",
    ].join("\n"),
  );
  fs.writeFileSync(
    path.join(repo, "BUGS.md"),
    [
      "# Bugs", "", "## Open", "",
      "### grepable bug (reported by the operator 2026-10-02)", "",
      "the CLI --show half never paints", "",
      "## Fixed", "", "_None yet._", "",
    ].join("\n"),
  );
  const plan = "Grepable plan (planned 2026-10-01)";
  const bug = "grepable bug (reported by the operator 2026-10-02)";
  // The token --grep consumes is the pattern: a --show right after it lists, it does not
  // claim the detail mode (previously this exited 1 with --show's missing-position error).
  let r = await cli(repo, "plan", "--list", "--grep", "--show");
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout, ["planned features in PLANS.md:", `1. ${plan}${entryAgeSuffix(plan)}`, ""].join("\n"));
  r = await cli(repo, "bug", "--list", "--grep", "--show");
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout, ["open bugs in BUGS.md:", `1. ${bug}${entryAgeSuffix(bug)}`, ""].join("\n"));
  // A no-match --show pattern prints the no-match prose, never --show's missing-position error.
  fs.writeFileSync(
    path.join(repo, "PLANS.md"),
    ["# Plans", "", "## Planned", "", "### Other plan (planned 2026-10-01)", "", "no flags here", "", "## Done", "", "_None yet._", ""].join("\n"),
  );
  r = await cli(repo, "plan", "--list", "--grep", "--show");
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout, 'no planned features match "--show"\n');
  // The flag-shaped pattern composes with --json: the filtered document, not the detail view.
  const doc = JSON.parse((await cli(repo, "plan", "--list", "--grep", "--show", "--json")).stdout) as {
    entries: { position: number }[];
  };
  assert.deepEqual(doc.entries.map((e) => e.position), []);
  // A real --show still enters the detail view and refuses the --grep beside it by name,
  // for the plan and bug twins alike.
  r = await cli(repo, "plan", "--show", "2", "--grep", "x");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--grep/);
  r = await cli(repo, "bug", "--show", "1", "--grep", "x");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--grep/);
  // And a real --show 2 / --cancel 2 arm still runs, unchanged by the guard.
  fs.writeFileSync(path.join(repo, "PLANS.md"), seededPlansForList());
  assert.match((await cli(repo, "plan", "--show", "2")).stdout, /Export series, part 2\/2: add import/);
  r = await cli(repo, "plan", "--cancel", "2");
  assert.equal(r.code, 0, r.stderr);
  assert.ok(!fs.readFileSync(path.join(repo, "PLANS.md"), "utf8").includes("part 2/2: add import"), r.stdout);
});

test("plan --list --grep compresses a matching blocked series as one line", async () => {
  const repo = makeRepo();
  fs.writeFileSync(
    path.join(repo, "PLANS.md"),
    [
      "# Plans", "", "## Planned", "",
      "### Unrelated plan (planned 2026-10-01)", "", "b", "",
      "### S, part 1/3: one (planned 2026-10-01)", "", "b", "",
      "### S, part 2/3: two (planned 2026-10-01) (requires S 1/3 landed)", "", "b", "",
      "### S, part 3/3: three (planned 2026-10-01) (requires S 2/3 landed)", "", "b", "",
      "### Final plan (planned 2026-10-01)", "", "b", "", "",
      "## Done", "", "_None yet._", "",
    ].join("\n"),
  );
  const r = await cli(repo, "plan", "--list", "--grep", "S,");
  assert.equal(r.code, 0);
  const lines = r.stdout.split("\n");
  assert.match(lines[1]!, /^2\. S, part 1\/3: one/);
  assert.equal(lines[2], "3–4. S, 2 blocked parts (2/3–3/3) [blocked: each waits on an earlier part]");
  assert.equal(lines[3], "(each blocked series is one line; --show <n> prints a part, --json lists every entry)");
});

test("plan --list --done lists the newest done plans, and bug --list --done an empty Fixed", async () => {
  const repo = makeRepo();
  const done = Array.from({ length: 12 }, (_, i) => `### Done ${i + 1} (done 2026-10-${String(i + 1).padStart(2, "0")})\n`);
  fs.writeFileSync(
    path.join(repo, "PLANS.md"),
    `# Plans\n\n## Planned\n\n### Still planned\n\n## Done\n\n${done.join("\n")}`,
  );
  let r = await cli(repo, "plan", "--list", "--done");
  assert.equal(r.code, 0);
  const lines = r.stdout.trimEnd().split("\n");
  assert.equal(lines[0], "done plans in PLANS.md, newest first:");
  assert.equal(lines[1], "1. Done 1 (done 2026-10-01)");
  assert.equal(lines[10], "10. Done 10 (done 2026-10-10)");
  assert.equal(lines[11], "(2 older; -n 12 shows more)");
  assert.doesNotMatch(r.stdout, /Still planned/);
  r = await cli(repo, "plan", "--list", "--done", "-n", "12");
  assert.doesNotMatch(r.stdout, /older/);
  assert.match(r.stdout, /Done 12/);
  r = await cli(repo, "plan", "--list", "--done", "--json");
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.entries.length, 10);
  assert.equal(doc.older, 2);
  assert.equal(doc.entries[0].completedOn, "2026-10-01");
  fs.writeFileSync(path.join(repo, "BUGS.md"), "# Bugs\n\n## Open\n\n## Fixed\n\n_None yet._\n");
  assert.equal((await cli(repo, "bug", "--list", "--done")).stdout, "no fixed bugs\n");
});

test("--list -n needs --done, and --done refuses repeats and stands only with --list", async () => {
  const repo = makeRepo();
  let r = await cli(repo, "plan", "--list", "-n", "3");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /-n needs --done/);
  r = await cli(repo, "plan", "--list", "--done", "--done");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--done may only be given once/);
  r = await cli(repo, "plan", "--done");
  assert.equal(r.code, 1);
});

test("plan --list --done -n refuses a count above the cap like the sibling count flags", async () => {
  const repo = makeRepo();
  fs.writeFileSync(
    path.join(repo, "PLANS.md"),
    ["# Plans", "", "## Planned", "", "### Still planned", "", "## Done", "", "### Done 1 (done 2026-10-01)", "", ""].join("\n"),
  );
  const over = await cli(repo, "plan", "--list", "--done", "-n", "100001");
  assert.equal(over.code, 1);
  assert.match(over.stderr, /-n must be between 1 and 100000 \(got \"100001\"\)/);
  const ok = await cli(repo, "plan", "--list", "--done", "-n", "100000");
  assert.equal(ok.code, 0);
});


test("plan --list marks the entry a role is working on, and --json carries inProgress", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), seededPlansForList());
  const p1 = "Export series, part 1/2: add export (planned 2026-10-01)";
  saveRunnerState(repo, {
    ...loadRunnerState(repo, "feature-2"),
    claim: { file: "PLANS.md", key: entryKey(p1), title: p1, at: 1, source: "assigned" },
  });
  const r = await cli(repo, "plan", "--list");
  assert.ok(r.stdout.includes(`1. ${p1} [working on it: feature #2]${entryAgeSuffix(p1)}`), r.stdout);
  const j = JSON.parse((await cli(repo, "plan", "--list", "--json")).stdout) as {
    entries: { inProgress: string | null }[];
  };
  assert.deepEqual(j.entries.map((e) => e.inProgress), ["feature-2", null]);
});

test("plan --cancel on a claimed entry names the role and its abort; unclaimed adds nothing", async () => {
  const repo = makeRepo();
  await initProject(repo, "cancel claim note");
  fs.writeFileSync(path.join(repo, "PLANS.md"), seededPlansForList());
  const p1 = "Export series, part 1/2: add export (planned 2026-10-01)";
  saveRunnerState(repo, {
    ...loadRunnerState(repo, "feature-2"),
    claim: { file: "PLANS.md", key: entryKey(p1), title: p1, at: 1, source: "assigned" },
  });
  const r = await cli(repo, "plan", "--cancel", "1");
  assert.equal(r.code, 0, r.stderr);
  assert.ok(!fs.readFileSync(path.join(repo, "PLANS.md"), "utf8").includes(p1));
  assert.ok(r.stdout.includes("cancelled plan in PLANS.md:"), r.stdout);
  assert.ok(r.stdout.includes("tumwater abort --role feature-2"), r.stdout);
  const plain = await cli(repo, "plan", "--cancel", "1", "--json");
  assert.equal(plain.code, 0, plain.stderr);
  assert.ok(!("workingOn" in JSON.parse(plain.stdout)), plain.stdout);
});

test("plan --cancel --json carries workingOn for a claimed entry", async () => {
  const repo = makeRepo();
  await initProject(repo, "cancel claim note");
  fs.writeFileSync(path.join(repo, "PLANS.md"), seededPlansForList());
  const p1 = "Export series, part 1/2: add export (planned 2026-10-01)";
  saveRunnerState(repo, {
    ...loadRunnerState(repo, "feature-2"),
    claim: { file: "PLANS.md", key: entryKey(p1), title: p1, at: 1, source: "assigned" },
  });
  const r = await cli(repo, "plan", "--cancel", "1", "--json");
  assert.equal(JSON.parse(r.stdout).workingOn, "feature-2");
});

test("plan --cancel names the planned parts that required the cancelled part", async () => {
  const repo = makeRepo();
  await initProject(repo, "cancel released note");
  fs.writeFileSync(path.join(repo, "PLANS.md"), seededPlansForList());
  const json = await cli(repo, "plan", "--cancel", "1", "--json");
  const released = JSON.parse(json.stdout).released;
  assert.equal(released.length, 1);
  assert.equal(released[0].position, 1);
  assert.match(released[0].title, /^Export series, part 2\/2: add import/);

  fs.writeFileSync(path.join(repo, "PLANS.md"), seededPlansForList());
  const prose = await cli(repo, "plan", "--cancel", "1");
  assert.match(prose.stdout, /plan #1 required it/);
  assert.match(prose.stdout, /part 2\/2/);

  fs.writeFileSync(path.join(repo, "PLANS.md"), seededPlansForList());
  const dependent = await cli(repo, "plan", "--cancel", "2", "--json");
  assert.ok(!("released" in JSON.parse(dependent.stdout)), dependent.stdout);
});

test("plan --list shows a blocked series as one line with its positions", async () => {
  const repo = makeRepo();
  fs.writeFileSync(
    path.join(repo, "PLANS.md"),
    [
      "# Plans",
      "",
      "## Planned",
      "",
      "### Unrelated plan (planned 2026-10-01)",
      "",
      "b",
      "",
      "### S, part 1/3: one (planned 2026-10-01)",
      "",
      "b",
      "",
      "### S, part 2/3: two (planned 2026-10-01) (requires S 1/3 landed)",
      "",
      "b",
      "",
      "### S, part 3/3: three (planned 2026-10-01) (requires S 2/3 landed)",
      "",
      "b",
      "",
      "### Final plan (planned 2026-10-01)",
      "",
      "b",
      "",
      "## Done",
      "",
      "_None yet._",
      "",
    ].join("\n"),
  );
  const r = await cli(repo, "plan", "--list");
  assert.equal(r.code, 0);
  const lines = r.stdout.split("\n");
  assert.match(lines[1]!, /^1\. Unrelated plan/);
  assert.match(lines[2]!, /^2\. S, part 1\/3: one/);
  assert.equal(lines[3], "3–4. S, 2 blocked parts (2/3–3/3) [blocked: each waits on an earlier part]");
  assert.match(lines[4]!, /^5\. Final plan/);
  assert.equal(
    lines[5],
    "(each blocked series is one line; --show <n> prints a part, --json lists every entry)",
  );
  assert.match((await cli(repo, "plan", "--show", "4")).stdout, /S, part 3\/3: three/);
  const json = JSON.parse((await cli(repo, "plan", "--list", "--json")).stdout) as {
    entries: { position: number }[];
  };
  assert.deepEqual(json.entries.map((e) => e.position), [1, 2, 3, 4, 5]);
});

test("bug --list names the recurrence wait's days left, and --json carries waitClosesInDays only for it", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "BUGS.md"), [
    "# Bugs", "", "## Open", "",
    "### waiting one (reported by the operator 2026-10-01)", "",
    `**Needs review ${utcDaysAgoKey(6)} by bugfix: waiting for the next failure**`, "",
    "### waiting two (reported by the operator 2026-10-02)", "",
    `**Needs review ${utcDaysAgoKey(7)} by bugfix: waiting for the next failure**`, "",
    "### refused bug (reported by the operator 2026-10-03)", "",
    "**Refused 2026-10-03 by bugfix: not reproducible.**", "",
    "### open bug (reported by the operator 2026-10-04)", "",
    "body four", "",
    "## Fixed", "", "_None yet._", "",
  ].join("\n"));
  const b1 = "waiting one (reported by the operator 2026-10-01)";
  const b2 = "waiting two (reported by the operator 2026-10-02)";
  const b3 = "refused bug (reported by the operator 2026-10-03)";
  const b4 = "open bug (reported by the operator 2026-10-04)";
  const r = await cli(repo, "bug", "--list");
  assert.equal(r.code, 0);
  assert.equal(
    r.stdout,
    [
      "open bugs in BUGS.md:",
      `1. ${b1} [blocked: waiting for a recurrence] (closes in 1 d unless it recurs)${entryAgeSuffix(b1)}`,
      `2. ${b2} [blocked: waiting for a recurrence] (closes now unless it recurs)${entryAgeSuffix(b2)}`,
      `3. ${b3} [blocked: refused]${entryAgeSuffix(b3)}`,
      `4. ${b4}${entryAgeSuffix(b4)}`,
      "",
    ].join("\n"),
  );
  const j = await cli(repo, "bug", "--list", "--json");
  const parsed = JSON.parse(j.stdout) as { entries: { position: number; hold: unknown; waitClosesInDays?: number }[] };
  assert.equal(parsed.entries[0]!.waitClosesInDays, 1);
  assert.equal(parsed.entries[1]!.waitClosesInDays, 0);
  assert.equal("waitClosesInDays" in parsed.entries[2]!, false);
  assert.equal("waitClosesInDays" in parsed.entries[3]!, false);
});

// The ACP `/plan --list`/`/bug --list` and `/plan --show <n>`/`/bug --show <n>` seams:
// renderBacklogListText and renderShownBacklogText are the exports the ACP handler answers
// through, so their text must equal what `tumwater plan/bug --list`/`--show` print for the
// same fixture — the one-renderer contract — marks, tails and stamps and all.

test("renderBacklogListText prints the plan queue with hold and claim marks, as the CLI does", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), seededPlansForList());
  const p1 = "Export series, part 1/2: add export (planned 2026-10-01)";
  const p2 = "Export series, part 2/2: add import (planned 2026-10-02) (requires Export series 1/2 landed)";
  saveRunnerState(repo, {
    ...loadRunnerState(repo, "feature-2"),
    claim: { file: "PLANS.md", key: entryKey(p1), title: p1, at: 1, source: "assigned" },
  });
  const expected = [
    "planned features in PLANS.md:",
    `1. ${p1} [working on it: feature #2]${entryAgeSuffix(p1)}`,
    `2. ${p2} [blocked: requires Export series 1/2]${entryAgeSuffix(p2)}`,
  ].join("\n");
  assert.equal(renderBacklogListText(repo, "plan"), expected);
  assert.equal((await cli(repo, "plan", "--list")).stdout, `${expected}\n`);
});

test("renderBacklogListText prints the bug queue with the recurrence-wait tail, as the CLI does", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "BUGS.md"), [
    "# Bugs", "", "## Open", "",
    "### waiting bug (reported by the operator 2026-10-01)", "",
    `**Needs review ${utcDaysAgoKey(6)} by bugfix: waiting for the next failure**`, "",
    "### open bug (reported by the operator 2026-10-02)", "",
    "body two", "",
    "## Fixed", "", "_None yet._", "",
  ].join("\n"));
  const b1 = "waiting bug (reported by the operator 2026-10-01)";
  const b2 = "open bug (reported by the operator 2026-10-02)";
  const expected = [
    "open bugs in BUGS.md:",
    `1. ${b1} [blocked: waiting for a recurrence] (closes in 1 d unless it recurs)${entryAgeSuffix(b1)}`,
    `2. ${b2}${entryAgeSuffix(b2)}`,
  ].join("\n");
  assert.equal(renderBacklogListText(repo, "bug"), expected);
  assert.equal((await cli(repo, "bug", "--list")).stdout, `${expected}\n`);
});

test("renderBacklogListText answers the CLI's empty lines for a missing or empty section", () => {
  const repo = makeRepo();
  assert.equal(renderBacklogListText(repo, "plan"), "no planned features");
  assert.equal(renderBacklogListText(repo, "bug"), "no open bugs");
  fs.writeFileSync(
    path.join(repo, "PLANS.md"),
    ["# Plans", "", "## Planned", "", "_None yet._", "", "## Done", "", "_None yet._", ""].join("\n"),
  );
  assert.equal(renderBacklogListText(repo, "plan"), "no planned features");
});

// The ACP arm's filter route: renderBacklogListText's optional flags argument runs the CLI's own
// list scan, so a filtered reply keeps the CLI's numbering, marks and age suffixes (pinned
// against the CLI's stdout for the same args), and the refusals keep the CLI's wording or the
// seam's own sentences for the forms a one-shot prose reply cannot honour.

test("renderBacklogListText's --grep keeps matching rows under unfiltered numbers, as the CLI does", async () => {
  const repo = makeRepo();
  const staleKey = utcDaysAgoKey(60);
  fs.writeFileSync(path.join(repo, "PLANS.md"), [
    "# Plans", "", "## Planned", "",
    "### fresh doctor plan (planned 2026-12-01)", "", "body one", "",
    `### stale export plan (planned ${staleKey})`, "", "body two", "",
    "## Done", "", "_None yet._", "",
  ].join("\n"));
  const stale = `stale export plan (planned ${staleKey})`;
  // The match is the second entry, so the printed number proves the unfiltered numbering.
  const expected = [
    "planned features in PLANS.md:",
    `2. ${stale}${entryAgeSuffix(stale)}`,
  ].join("\n");
  assert.equal(renderBacklogListText(repo, "plan", ["--grep", "stale"]), expected);
  assert.equal((await cli(repo, "plan", "--list", "--grep", "stale")).stdout, `${expected}\n`);
});

test("renderBacklogListText's --older-than keeps the aged and the undated, as the CLI does", async () => {
  const repo = makeRepo();
  const oldKey = utcDaysAgoKey(30);
  const todayKey = utcDaysAgoKey(0);
  fs.writeFileSync(path.join(repo, "BUGS.md"), [
    "# Bugs", "", "## Open", "",
    `### old reported bug (reported by the operator ${oldKey})`, "", "body one", "",
    `### today reported bug (reported by the operator ${todayKey})`, "", "body two", "",
    "### undated open bug", "", "body three", "",
    "## Fixed", "", "_None yet._", "",
  ].join("\n"));
  const old = `old reported bug (reported by the operator ${oldKey})`;
  const expected = [
    "open bugs in BUGS.md:",
    `1. ${old}${entryAgeSuffix(old)}`,
    "3. undated open bug",
  ].join("\n");
  assert.equal(renderBacklogListText(repo, "bug", ["--older-than", "14"]), expected);
  assert.equal((await cli(repo, "bug", "--list", "--older-than", "14")).stdout, `${expected}\n`);
});

test("renderBacklogListText's --ready and --held keep the eligible and held rows", () => {
  const repo = makeRepo();
  const heldKey = utcDaysAgoKey(30);
  fs.writeFileSync(path.join(repo, "PLANS.md"), [
    "# Plans", "", "## Planned", "",
    `### held stale plan (planned ${heldKey})`, "",
    "**Refused 2026-12-01 by feature: not reproducible.**", "",
    "### eligible fresh plan (planned 2026-12-01)", "", "body two", "",
    "## Done", "", "_None yet._", "",
  ].join("\n"));
  const held = `held stale plan (planned ${heldKey})`;
  const eligible = "eligible fresh plan (planned 2026-12-01)";
  assert.equal(renderBacklogListText(repo, "plan", ["--ready"]), [
    "planned features in PLANS.md:",
    `2. ${eligible}${entryAgeSuffix(eligible)}`,
    "(1 held entry hidden; run `tumwater plan --list` to see them)",
  ].join("\n"));
  assert.equal(renderBacklogListText(repo, "plan", ["--held"]), [
    "planned features in PLANS.md:",
    `1. ${held} [blocked: refused]${entryAgeSuffix(held)}`,
    "(1 unheld entry hidden; run `tumwater plan --list` to see them)",
  ].join("\n"));
});

test("renderBacklogListText's flag refusals keep the CLI's wording and the seam's sentences", async () => {
  const repo = makeRepo();
  const refusals: [string[], RegExp][] = [
    [["--grep"], /--grep needs text \(usage: tumwater plan --list --grep <text>\)/],
    [["--grep", "a", "--grep", "b"], /--grep may only be given once/],
    [["-n", "5"], /-n needs --done \(it limits the finished entries listed\)/],
    [["--ready", "--held"], /--ready and --held are mutually exclusive: each keeps the entries the other hides/],
    [["--done", "--ready"], /--ready needs the active list \(finished entries carry no holds\)/],
    [["--done", "--older-than", "3"], /--older-than needs the active list \(finished entries carry no waiting age\)/],
    [["--json"], /--json answers a data document — the ACP list reply is one prose snapshot/],
    [["-f"], /-f\/--follow repaints a live view — the ACP list reply is one prose snapshot/],
    [["extra"], /--list takes --grep <text>, --ready, --held, --older-than <days> or --done \[-n <count>\] — file with \/plan <title> \+ body lines/],
  ];
  for (const [flags, re] of refusals) {
    const stderr = await expectFailAsync(async () => renderBacklogListText(repo, "plan", flags));
    assert.match(stderr, re, flags.join(" "));
  }
});

// The `--show` seam: renderShownBacklogText answers the CLI's own show lines for the same
// fixture — heading, blank line, body — the heading alone when the body is empty, the
// not-found sentence past the active list, empty or missing section included; and its position
// is the number the list prose and the CLI's `--show` consume.

test("renderShownBacklogText prints the nth entry as the CLI's --show does — heading, blank line, body", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), seededPlansForList());
  // The second entry's heading ends in a `requires …` clause, not a stamp verb, so the CLI's
  // strip keeps the whole heading; the first entry's trailing stamp strips to its bare title.
  const second = "Export series, part 2/2: add import (planned 2026-10-02) (requires Export series 1/2 landed)\n\nbody two";
  assert.equal(renderShownBacklogText(repo, "plan", 2), second);
  assert.equal((await cli(repo, "plan", "--show", "2")).stdout, `${second}\n`);
  const first = "Export series, part 1/2: add export\n\nbody one";
  assert.equal(renderShownBacklogText(repo, "plan", 1), first);
  assert.equal((await cli(repo, "plan", "--show", "1")).stdout, `${first}\n`);
});

test("renderBacklogListText --done and renderShownBacklogText done answer the CLI's finished prose", async () => {
  const repo = makeRepo();
  const done = Array.from({ length: 3 }, (_, i) => `### Done ${i + 1} (done 2026-10-0${i + 1})\n\nbody ${i + 1}\n`);
  fs.writeFileSync(path.join(repo, "PLANS.md"), `# Plans\n\n## Planned\n\n### Still planned\n\n## Done\n\n${done.join("\n")}`);
  const listed = (await cli(repo, "plan", "--list", "--done", "-n", "2")).stdout;
  assert.equal(renderBacklogListText(repo, "plan", ["--done", "-n", "2"]), listed.trimEnd());
  assert.equal(listed.split("\n")[0], "done plans in PLANS.md, newest first:");
  assert.equal(listed.split("\n")[1], "1. Done 1 (done 2026-10-01)");
  assert.equal(listed.split("\n").at(-2), "(1 older; -n 3 shows more)");
  const shown = (await cli(repo, "plan", "--show", "2", "--done")).stdout;
  assert.equal(renderShownBacklogText(repo, "plan", 2, true), shown.trimEnd());
  assert.equal(shown, "Done 2 (done 2026-10-02)\n\nbody 2\n");
  assert.equal(renderShownBacklogText(repo, "plan", 9, true), "No done plan at position 9 — /plan --list --done lists the numbers.");
});

test("renderShownBacklogText prints the bug queue's entries the same way", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "BUGS.md"), seededBugsForList());
  const held = "held bug\n\n**Refused 2026-10-01 by bugfix: not reproducible.**";
  assert.equal(renderShownBacklogText(repo, "bug", 1), held);
  assert.equal((await cli(repo, "bug", "--show", "1")).stdout, `${held}\n`);
  const second = "open bug\n\nbody two";
  assert.equal(renderShownBacklogText(repo, "bug", 2), second);
  assert.equal((await cli(repo, "bug", "--show", "2")).stdout, `${second}\n`);
});

test("renderShownBacklogText shows the heading alone when the body is empty", async () => {
  const repo = makeRepo();
  fs.writeFileSync(
    path.join(repo, "PLANS.md"),
    ["# Plans", "", "## Planned", "", "### no body entry (planned 2026-10-01)", "", "## Done", "", "_None yet._", ""].join("\n"),
  );
  assert.equal(renderShownBacklogText(repo, "plan", 1), "no body entry");
  assert.equal((await cli(repo, "plan", "--show", "1")).stdout, "no body entry\n");
});

test("renderShownBacklogText answers the not-found sentence past the active list, empty or missing section included", () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), seededPlansForList());
  assert.equal(
    renderShownBacklogText(repo, "plan", 3),
    "No planned feature at position 3 — /plan --list lists the numbers.",
  );
  // No BUGS.md at all: the missing file is an empty section, never a seed.
  assert.equal(
    renderShownBacklogText(repo, "bug", 1),
    "No open bug at position 1 — /bug --list lists the numbers.",
  );
  fs.writeFileSync(
    path.join(repo, "PLANS.md"),
    ["# Plans", "", "## Planned", "", "_None yet._", "", "## Done", "", "_None yet._", ""].join("\n"),
  );
  assert.equal(
    renderShownBacklogText(repo, "plan", 1),
    "No planned feature at position 1 — /plan --list lists the numbers.",
  );
});

test("renderShownBacklogText's position is the number renderBacklogListText's prose carries by title", () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), seededPlansForList());
  const listed = renderBacklogListText(repo, "plan").split("\n");
  const shownTitle = renderShownBacklogText(repo, "plan", 2).split("\n")[0]!;
  assert.ok(listed[2]!.startsWith("2. "));
  assert.ok(listed[2]!.includes(shownTitle));
});

// The help topics' --json field lists and the payloads the CLI actually prints: the four list
// shapes' keys, measured through `cli()` against a fixture repo. The row builders are
// module-private, so — unlike the init/questions checks in test/help.test.ts, which compare
// against exported builders — this check measures the payloads through CLI runs and deepEquals
// each measured key list against the list the command's own help topic enumerates: a payload
// field added without its help list growing fails here instead of shipping silent.

/** The keys every active row carries unconditionally; the help's condition clause names when
 * the rest appear — since/ageDays on a heading that carries a filing stamp, waitClosesInDays
 * on an awaiting-recurrence bug. */
const BASE_ROW_KEYS = ["position", "title", "body", "hold", "inProgress"];

/** One field list out of a help topic: the pattern anchors the list on its surrounding wording,
 * and the captured list splits on commas like the init check's, each item one field name. */
function topicFieldList(topic: string, pattern: RegExp): string[] {
  const match = pattern.exec(topic);
  assert.ok(match, `the help topic no longer carries ${pattern}`);
  return match[1]!
    .split(",")
    .map((word) => word.trim())
    .filter((word) => word.length > 0);
}

/** The init check's drift message, naming the surface whose list moved. */
function assertKeysOnlyFields(surface: string, helpFields: string[], codeFields: string[]): void {
  assertFieldListDrift(
    `the ${surface}`,
    "the payload's keys",
    helpFields,
    codeFields,
  );
}

test("bug|plan help's --json field lists deepEqual the payloads' measured keys", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "BUGS.md"), [
    "# Bugs", "", "## Open", "",
    "### waiting one (reported by the operator 2026-10-01)", "",
    `**Needs review ${utcDaysAgoKey(6)} by bugfix: waiting for the next failure**`, "",
    "### open bug", "", "body two", "",
    "## Fixed", "",
    "### done bug (fixed 2026-10-05 by the bugfix role)", "", "body three", "",
  ].join("\n"));
  fs.writeFileSync(path.join(repo, "PLANS.md"), [
    "# Plans", "", "## Planned", "",
    "### dated plan (planned 2026-10-02)", "", "body one", "",
    "### undated plan", "", "body two", "",
    "## Done", "",
    "### done plan (done 2026-10-06)", "", "body three", "",
  ].join("\n"));

  for (const command of ["bug", "plan"] as const) {
    const topic = oneLine(helpTopic(command)!);

    // --list: the {entries} array's field list against the rows it enumerates — position 1
    // carries every conditional key (a filed awaiting-recurrence bug for bug, a filed plan
    // for plan), position 2 the base five an undated, unheld entry keeps.
    const listFields = topicFieldList(topic, /the \{entries\} array — (.+?) — as data/);
    const list = JSON.parse((await cli(repo, command, "--list", "--json")).stdout) as {
      entries: Record<string, unknown>[];
    };
    assertKeysOnlyFields(`${command} --list's all-fields row`, listFields, Object.keys(list.entries[0]!));
    assertKeysOnlyFields(`${command} --list's undated row`, BASE_ROW_KEYS, Object.keys(list.entries[1]!));

    // --list --done: the {entries, older} document and its rows' keys.
    const done = JSON.parse((await cli(repo, command, "--list", "--done", "--json")).stdout) as {
      entries: Record<string, unknown>[];
      older: number;
    };
    assertKeysOnlyFields(
      `${command} --list --done's document`,
      topicFieldList(topic, /--json prints \{((?:\w+, )*?\w+)\}, each entry with/),
      Object.keys(done),
    );
    assertKeysOnlyFields(
      `${command} --list --done's rows`,
      topicFieldList(topic, /each entry with ((?:\w+, )*?\w+) --grep/),
      Object.keys(done.entries[0]!),
    );

    // --show and --show --done: the single objects, each list parsed from its own anchor.
    const shown = JSON.parse((await cli(repo, command, "--show", "1", "--json")).stdout) as Record<string, unknown>;
    assertKeysOnlyFields(
      `${command} --show's object`,
      topicFieldList(topic, /indentation kept\); --json prints \{((?:\w+, )*?\w+)\}/),
      Object.keys(shown),
    );
    const shownDone = JSON.parse(
      (await cli(repo, command, "--show", "1", "--done", "--json")).stdout,
    ) as Record<string, unknown>;
    assertKeysOnlyFields(
      `${command} --show --done's object`,
      topicFieldList(topic, /in full; --json prints \{((?:\w+, )*?\w+)\}/),
      Object.keys(shownDone),
    );
  }
});
