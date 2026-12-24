import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ageInDays, entryAgeSuffix, filingDate } from "../src/backlog/backlog.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { cli } from "./helpers/cli-harness.js";
import { utcDaysAgoKey } from "./helpers/oracles.js";

/** Unit coverage for the waiting-entry age surface (src/backlog/backlog.ts's filingDate /
 * ageInDays / entryAgeSuffix, and their consumers in listAndAnnounce, cli-backlog-view.ts):
 * `plan|bug --list` names how long each waiting entry has been open — a
 * ` · since <date> (<N>d)` tail on the
 * numbered prose line and a `since`/`ageDays` pair on the `--json` objects — parsed from the
 * `(planned …)`/`(reported …)`/`(found by …)` stamp every eligible heading already carries, and
 * `--older-than <days>` narrows either list to the entries whose stamp is at least that many
 * days old (an undated entry always kept — it carries no age to fail the bound). */

test("filingDate reads the first date after a planned/reported/found-by stamp, else null", () => {
  assert.equal(filingDate("Export part 1 (planned 2026-10-10 by plan)"), "2026-10-10");
  assert.equal(filingDate("Bug (found by director 2026-10-12)"), "2026-10-12");
  assert.equal(filingDate("Bug (reported 2026-10-02)"), "2026-10-02");
  // A heading with no stamp clause yields null, even though the body names a date.
  assert.equal(filingDate("Undated plan"), null);
  // The stamp's own date wins over a date the body-only text would otherwise tempt with.
  assert.equal(filingDate("Thing (planned 2026-10-10; body would mention 2026-09-01)"), "2026-10-10");
});

test("ageInDays floors at 0 for a future date and counts whole days otherwise", () => {
  const now = Date.parse("2026-10-13");
  assert.equal(ageInDays("2026-10-10", now), 3);
  assert.equal(ageInDays("2026-10-13", now), 0);
  assert.equal(ageInDays("2026-10-20", now), 0);
});

test("ageInDays reads a stamp-shaped but invalid date as 0, never NaN", () => {
  const now = Date.parse("2026-10-13");
  // Date-shaped stamps the regexes admit but Date.parse refuses (month 13, day 45):
  // Math.max(0, NaN) is NaN, so the floor must guard parse, not just the subtraction.
  assert.equal(ageInDays("2026-13-01", now), 0);
  assert.equal(ageInDays("2026-10-45", now), 0);
  // The suffix renders (today), not (NaNd).
  assert.equal(
    entryAgeSuffix("Bug (found by director 2026-13-01)", now),
    " · since 2026-13-01 (today)",
  );
});

test("entryAgeSuffix words the age, with (today) for a zero-day entry and '' when unstamped", () => {
  assert.equal(
    entryAgeSuffix("Export part 1 (planned 2026-10-10 by plan)", Date.parse("2026-10-13")),
    " · since 2026-10-10 (3d)",
  );
  assert.equal(
    entryAgeSuffix("Export part 1 (planned 2026-10-10)", Date.parse("2026-10-10")),
    " · since 2026-10-10 (today)",
  );
  assert.equal(entryAgeSuffix("Undated plan", Date.parse("2026-10-13")), "");
});

/** A PLANS.md with one dated and one undated `## Planned` entry. */
function seededPlans(): string {
  return [
    "# Plans",
    "",
    "## Planned",
    "",
    "### Dated one (planned 2026-10-10 by plan)",
    "",
    "body one",
    "",
    "### Undated plan",
    "",
    "body two",
    "",
    "## Done",
    "",
    "_None yet._",
    "",
  ].join("\n");
}

test("plan --list shows the dated line's age suffix and leaves an undated line bare", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), seededPlans());
  const r = await cli(repo, "plan", "--list");
  assert.equal(r.code, 0);
  const [header, line1, line2] = r.stdout.split("\n");
  assert.equal(header, "planned features in PLANS.md:");
  const dated = "Dated one (planned 2026-10-10 by plan)";
  assert.equal(line1, `1. ${dated}${entryAgeSuffix(dated)}`);
  assert.match(line1 as string, / · since 2026-10-10 \(\d+d\)$/);
  assert.equal(line2, "2. Undated plan");
});

test("plan --list --json carries since and ageDays only for a dated entry", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), seededPlans());
  const json = JSON.parse((await cli(repo, "plan", "--list", "--json")).stdout) as {
    entries: Record<string, unknown>[];
  };
  assert.deepEqual(json.entries.map((e) => e.title), [
    "Dated one (planned 2026-10-10 by plan)",
    "Undated plan",
  ]);
  assert.equal(json.entries[0]!.since, "2026-10-10");
  assert.equal(json.entries[0]!.ageDays, ageInDays("2026-10-10"));
  assert.equal("since" in (json.entries[1] as object), false);
  assert.equal("ageDays" in (json.entries[1] as object), false);
});

test("bug --list names the age from a found-by stamp too", async () => {
  const repo = makeRepo();
  fs.writeFileSync(
    path.join(repo, "BUGS.md"),
    [
      "# Bugs",
      "",
      "## Open",
      "",
      "### Found bug (found by director 2026-10-12)",
      "",
      "body",
      "",
      "## Fixed",
      "",
      "_None yet._",
      "",
    ].join("\n"),
  );
  const r = await cli(repo, "bug", "--list");
  assert.equal(r.code, 0);
  const title = "Found bug (found by director 2026-10-12)";
  assert.ok(
    r.stdout.includes(`1. ${title} · since 2026-10-12`),
    `expected a found-by stamp to name its age in: ${r.stdout}`,
  );
});

test("ageText words the age without the tail prefix, today/Nd choice, and future-dated reads today", async () => {
  const { ageText } = await import("../src/backlog/backlog.js");
  const now = Date.parse("2026-10-15");
  assert.equal(ageText("2026-10-10", now), "since 2026-10-10 (5d)");
  assert.equal(ageText("2026-10-15", now), "since 2026-10-15 (today)");
  assert.equal(ageText("2026-10-20", now), "since 2026-10-20 (today)");
  assert.equal(entryAgeSuffix("Export part 1 (planned 2026-10-10 by plan)", now), ` · ${ageText("2026-10-10", now)}`);
});

/** A PLANS.md whose `## Planned` holds a today-dated entry, a 30-day-dated one, a 10-day-dated
 * one and an undated entry, in that file order — the `--older-than` narrowing fixtures, each
 * age derived from the day-key oracle so the stamps stay whole days old whenever the test runs. */
function agedPlans(): string {
  return [
    "# Plans",
    "",
    "## Planned",
    "",
    `### Fresh one (planned ${utcDaysAgoKey(0)} by plan)`,
    "",
    "body fresh",
    "",
    `### Old one (planned ${utcDaysAgoKey(30)} by plan)`,
    "",
    "body old",
    "",
    `### Mid one (planned ${utcDaysAgoKey(10)} by plan)`,
    "",
    "body mid",
    "",
    "### Undated plan",
    "",
    "body undated",
    "",
    "## Done",
    "",
    "_None yet._",
    "",
  ].join("\n");
}

/** The numbered prose rows of a list output, in print order. */
function numberedRows(stdout: string): string[] {
  return stdout.split("\n").filter((l) => /^\d+\./.test(l));
}

test("plan --list --older-than 14 keeps the aged and undated entries under their whole-list positions", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), agedPlans());
  const r = await cli(repo, "plan", "--list", "--older-than", "14");
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(
    numberedRows(r.stdout).map((l) => l.split(" ")[0]),
    ["2.", "4."],
    `expected positions 2 and 4 only, in: ${r.stdout}`,
  );
  assert.ok(!r.stdout.includes("Fresh one") && !r.stdout.includes("Mid one"), r.stdout);
  assert.ok(!r.stdout.includes("hidden"), `an age-only list carries no hidden note: ${r.stdout}`);
});

test("plan --list --older-than 0 keeps every entry, dated or undated", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), agedPlans());
  const r = await cli(repo, "plan", "--list", "--older-than", "0");
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(
    numberedRows(r.stdout).map((l) => l.split(" ")[0]),
    ["1.", "2.", "3.", "4."],
    r.stdout,
  );
});

test("plan --list --older-than 5 keeps the 10-day and 30-day entries and the undated one", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), agedPlans());
  const r = await cli(repo, "plan", "--list", "--older-than", "5");
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(
    numberedRows(r.stdout).map((l) => l.split(" ")[0]),
    ["2.", "3.", "4."],
    r.stdout,
  );
});

test("plan --list --older-than keeps an entry exactly at the bound — the bound is inclusive", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), agedPlans());
  const r = await cli(repo, "plan", "--list", "--older-than", "10");
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(
    numberedRows(r.stdout).map((l) => l.split(" ")[0]),
    ["2.", "3.", "4."],
    `the 10-day entry sits exactly at the bound and must stay: ${r.stdout}`,
  );
});

test("plan --list --ready --older-than 14 composes the two narrows", async () => {
  const repo = makeRepo();
  fs.writeFileSync(
    path.join(repo, "PLANS.md"),
    [
      "# Plans",
      "",
      "## Planned",
      "",
      `### Aged ready (planned ${utcDaysAgoKey(30)} by plan)`,
      "",
      "body",
      "",
      `### Aged held (planned ${utcDaysAgoKey(30)} by plan)`,
      "",
      "**Needs review 2026-12-23 by feature: too large for one run**",
      "",
      `### Fresh ready (planned ${utcDaysAgoKey(0)} by plan)`,
      "",
      "body",
      "",
      "## Done",
      "",
      "_None yet._",
      "",
    ].join("\n"),
  );
  const r = await cli(repo, "plan", "--list", "--ready", "--older-than", "14");
  assert.equal(r.code, 0, r.stderr);
  assert.ok(r.stdout.includes("1. Aged ready"), r.stdout);
  assert.ok(!r.stdout.includes("Aged held"), `the hold narrows the aged set: ${r.stdout}`);
  assert.ok(!r.stdout.includes("Fresh ready"), `the age narrows the ready set: ${r.stdout}`);
});

test("plan --list --ready --older-than 14 with only fresh matches names the age bound, not a hold", async () => {
  const repo = makeRepo();
  fs.writeFileSync(
    path.join(repo, "PLANS.md"),
    [
      "# Plans",
      "",
      "## Planned",
      "",
      `### Fresh ready (planned ${utcDaysAgoKey(0)} by plan)`,
      "",
      "body",
      "",
      "## Done",
      "",
      "_None yet._",
      "",
    ].join("\n"),
  );
  const r = await cli(repo, "plan", "--list", "--ready", "--older-than", "14");
  assert.equal(r.code, 0, r.stderr);
  // The age filter emptied the list and the holds filter dropped nothing (hidden is 0), so the
  // ready line's "(0 held; … see them)" would point the operator at held entries that do not
  // exist — the age bound is the cause and must be the line that names it.
  assert.ok(r.stdout.includes("no planned features older than 14 days"), r.stdout);
  assert.ok(!r.stdout.includes("held"), `the age filter emptied the list, not a hold: ${r.stdout}`);
});

test("plan --list --held --older-than 14 with only fresh held matches names the age bound, not the hold", async () => {
  const repo = makeRepo();
  fs.writeFileSync(
    path.join(repo, "PLANS.md"),
    [
      "# Plans",
      "",
      "## Planned",
      "",
      `### Fresh held (planned ${utcDaysAgoKey(0)} by plan)`,
      "",
      "**Needs review 2026-12-23 by feature: too large for one run**",
      "",
      "## Done",
      "",
      "_None yet._",
      "",
    ].join("\n"),
  );
  const r = await cli(repo, "plan", "--list", "--held", "--older-than", "14");
  assert.equal(r.code, 0, r.stderr);
  // The held shape reached the same misattribution the ready shape had: its pre-fix line
  // "no planned features held" pointed at held entries that do not exist, because the age
  // bound dropped the only match. The age line must name the cause here too.
  assert.ok(r.stdout.includes("no planned features older than 14 days"), r.stdout);
  assert.ok(!r.stdout.includes("held"), `the age filter emptied the list, not a hold: ${r.stdout}`);
});

test("plan --list --older-than 14 with only fresh matches names the age bound with no holds flag", async () => {
  const repo = makeRepo();
  fs.writeFileSync(
    path.join(repo, "PLANS.md"),
    [
      "# Plans",
      "",
      "## Planned",
      "",
      `### Fresh one (planned ${utcDaysAgoKey(0)} by plan)`,
      "",
      "body",
      "",
      "## Done",
      "",
      "_None yet._",
      "",
    ].join("\n"),
  );
  const r = await cli(repo, "plan", "--list", "--older-than", "14");
  assert.equal(r.code, 0, r.stderr);
  // The empty-line contract's "an --older-than list no entry reaches" clause: with neither
  // --ready nor --held the age line still names the cause, never an empty prose body.
  assert.ok(r.stdout.includes("no planned features older than 14 days"), r.stdout);
});

test("bug --list --older-than 14 with only fresh open bugs names the age bound under the bug noun", async () => {
  const repo = makeRepo();
  fs.writeFileSync(
    path.join(repo, "BUGS.md"),
    [
      "# Bugs",
      "",
      "## Open",
      "",
      `### Fresh bug (found by director ${utcDaysAgoKey(0)})`,
      "",
      "body",
      "",
      "## Fixed",
      "",
      "_None yet._",
      "",
    ].join("\n"),
  );
  const r = await cli(repo, "bug", "--list", "--older-than", "14");
  assert.equal(r.code, 0, r.stderr);
  // The noun interpolation on the bug side: the Open section's noun is "open bug", so the
  // line reads "no open bugs" — never the plan list's "planned features" wording.
  assert.ok(r.stdout.includes("no open bugs older than 14 days"), r.stdout);
});

test("plan --list --ready --older-than 14 with aged held matches still names the hold count", async () => {
  const repo = makeRepo();
  fs.writeFileSync(
    path.join(repo, "PLANS.md"),
    [
      "# Plans",
      "",
      "## Planned",
      "",
      `### Aged held (planned ${utcDaysAgoKey(30)} by plan)`,
      "",
      "**Needs review 2026-12-23 by feature: too large for one run**",
      "",
      `### Fresh ready (planned ${utcDaysAgoKey(0)} by plan)`,
      "",
      "body",
      "",
      "## Done",
      "",
      "_None yet._",
      "",
    ].join("\n"),
  );
  const r = await cli(repo, "plan", "--list", "--ready", "--older-than", "14");
  assert.equal(r.code, 0, r.stderr);
  // One aged match, held: the age filter kept it and the holds filter dropped it, so the hold
  // is the cause and its count must still be reported.
  assert.ok(r.stdout.includes("no planned features ready (1 held;"), r.stdout);
  assert.ok(!r.stdout.includes("older than 14 days"), `the hold is the cause here: ${r.stdout}`);
});

test("plan --list --older-than composes with --grep under the grep matches' positions", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), agedPlans());
  const r = await cli(repo, "plan", "--list", "--older-than", "14", "--grep", "body");
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(
    numberedRows(r.stdout).map((l) => l.split(" ")[0]),
    ["2.", "4."],
    r.stdout,
  );
});

test("bug --list --older-than 14 narrows the open bugs by their found-by age too", async () => {
  const repo = makeRepo();
  fs.writeFileSync(
    path.join(repo, "BUGS.md"),
    [
      "# Bugs",
      "",
      "## Open",
      "",
      `### Aged bug (found by director ${utcDaysAgoKey(20)})`,
      "",
      "body",
      "",
      `### Fresh bug (found by director ${utcDaysAgoKey(2)})`,
      "",
      "body",
      "",
      "## Fixed",
      "",
      "_None yet._",
      "",
    ].join("\n"),
  );
  const r = await cli(repo, "bug", "--list", "--older-than", "14");
  assert.equal(r.code, 0, r.stderr);
  assert.ok(r.stdout.includes("1. Aged bug"), r.stdout);
  assert.ok(!r.stdout.includes("Fresh bug"), r.stdout);
});

test("plan --list --older-than refuses a malformed value with the non-negative-integer wording", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), agedPlans());
  for (const bad of ["abc", "-1", "2.5", "1,000"]) {
    const r = await cli(repo, "plan", "--list", "--older-than", bad);
    assert.notEqual(r.code, 0, `--older-than ${bad} should fail`);
    assert.match(r.stderr, /--older-than needs a non-negative integer/);
    assert.equal(r.stdout, "", `--older-than ${bad} printed no list`);
  }
});

test("plan --list --older-than guards the flag: a repeat, a missing value and a flag-looking value each refuse", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), agedPlans());
  const repeat = await cli(repo, "plan", "--list", "--older-than", "5", "--older-than", "3");
  assert.match(repeat.stderr, /--older-than may only be given once/);
  const missing = await cli(repo, "plan", "--list", "--older-than");
  assert.match(missing.stderr, /--older-than needs a value/);
  const flagValue = await cli(repo, "plan", "--list", "--older-than", "--json");
  assert.match(flagValue.stderr, /--older-than needs a value \(the next token "--json" is a flag, not a value\)/);
});

test("plan --list --done --older-than refuses: finished entries carry no waiting age", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), agedPlans());
  const r = await cli(repo, "plan", "--list", "--done", "--older-than", "14");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--older-than needs the active list \(finished entries carry no waiting age\)/);
});

test("plan --list --older-than 14 --json keeps only the aged entries, each dated one with its since/ageDays pair", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), agedPlans());
  const json = JSON.parse((await cli(repo, "plan", "--list", "--older-than", "14", "--json")).stdout) as {
    entries: Record<string, unknown>[];
  };
  assert.deepEqual(json.entries.map((e) => e.title), [
    `Old one (planned ${utcDaysAgoKey(30)} by plan)`,
    "Undated plan",
  ]);
  const old30 = utcDaysAgoKey(30);
  assert.equal(json.entries[0]!.position, 2);
  assert.equal(json.entries[0]!.since, old30);
  assert.equal(json.entries[0]!.ageDays, ageInDays(old30));
  assert.equal("since" in (json.entries[1] as object), false);
});
