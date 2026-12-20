import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { makeRepo, sh } from "./fixtures/repo-fixtures.js";
import { noteUpstreamClosedMirrors } from "../src/backlog/mirror-upstream-note.js";
import { newPollState, pollMirrorNote } from "../src/orchestrator/orchestrator-poll.js";
import { REFUSAL_HEAL_INTERVAL_MS } from "../src/backlog/backlog-self-heal.js";
import { githubIssuesPath } from "../src/paths.js";
import { ledgerRow } from "./fixtures/github-issue-fixtures.js";

// The mirror's own loss note: an open entry mirroring an issue GitHub closed upstream gains one
// dated line under its heading, lifted when the issue is listed open again. The doctor row keeps
// the count; this module only writes onto the stranded entry.

const NOTE_RE =
  /^\*\*Mirror note \d{4}-\d{2}-\d{2}: GitHub closed (?:issue|issues) #\d+(?:, #\d+)* upstream while this entry was open — retire the entry or reopen the issue\.\*\*$/;

/** A row as the closer writes it, for the mirror note's ledger fixtures: the shared factory's
 * shape, with this file's author and updatedAt riding as overrides. */
const row = (number: number) =>
  ledgerRow(number, { author: "someone", mirrored: true, updatedAt: "2026-12-01T00:00:00Z" });

function seed(repo: string, plans: string, bugs = ""): void {
  fs.writeFileSync(path.join(repo, "PLANS.md"), plans);
  if (bugs !== "") fs.writeFileSync(path.join(repo, "BUGS.md"), bugs);
  // The ledger fixture lives under .tumwater/, runtime state the fixture repo never tracks.
  fs.mkdirSync(path.join(repo, ".git", "info"), { recursive: true });
  fs.appendFileSync(path.join(repo, ".git", "info", "exclude"), ".tumwater/\n");
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "seed backlog");
}

function writeLedger(repo: string, ledger: unknown): void {
  fs.mkdirSync(path.dirname(githubIssuesPath(repo)), { recursive: true });
  fs.writeFileSync(githubIssuesPath(repo), JSON.stringify(ledger));
}

const ledger = (upstreamClosed: unknown) => ({
  repo: "o/r",
  branch: "main",
  checkedAt: Date.now(),
  gh: "ok",
  open: [],
  ...(upstreamClosed === undefined ? {} : { upstreamClosed }),
});

const PLANS = (planned: string[], done: string[]) =>
  `# Plans\n\n## Planned\n\n${planned.map((p) => `### ${p}\n\n**Goal.** Body text.\n`).join("\n")}\n\n## Done\n\n${done.map((d) => `### ${d}\n\n**Goal.** Body.\n`).join("\n")}`;

test("an open plan entry mirroring a lost issue gains the note line under its heading, committed", async () => {
  const repo = makeRepo();
  seed(
    repo,
    PLANS(
      ["Fence the garden, mirrors GitHub issue #7 (planned 2026-12-01 by the plan role)"],
      ["Soil the bed, mirrors GitHub issue #9 (planned 2026-11-30 by the plan role) — done 2026-12-01 by the feature role"],
    ),
  );
  writeLedger(repo, ledger([row(7)]));
  const noted = await noteUpstreamClosedMirrors(repo);
  assert.deepEqual(noted.map((n) => [n.file, n.title]), [
    ["PLANS.md", "Fence the garden, mirrors GitHub issue #7 (planned 2026-12-01 by the plan role)"],
  ]);
  const after = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  const lines = after.split("\n");
  const heading = lines.findIndex((l) => l.startsWith("### Fence the garden"));
  assert.match(lines[heading + 1] ?? "", NOTE_RE);
  assert.match(lines[heading + 1] ?? "", /issue #7/);
  assert.equal(sh(repo, "git", "status", "--porcelain"), "", "checkout clean");
  assert.match(sh(repo, "git", "log", "-1", "--format=%s"), /Note upstream-closed issues on stranded mirrors/);
  assert.deepEqual(
    sh(repo, "git", "show", "--name-only", "--format=", "HEAD").split("\n").filter(Boolean),
    ["PLANS.md"],
  );
});

test("the note line for two lost issues is the plural form, pinned in full", async () => {
  const repo = makeRepo();
  seed(
    repo,
    PLANS(["Fence the garden, mirrors GitHub issues #7, #9 (planned 2026-12-01 by the plan role)"], []),
  );
  writeLedger(repo, ledger([row(7), row(9)]));
  assert.equal((await noteUpstreamClosedMirrors(repo)).length, 1);
  const after = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  const line = after.split("\n").find((l) => NOTE_RE.test(l)) ?? "";
  const date = /Mirror note (\d{4}-\d{2}-\d{2}):/.exec(line)?.[1];
  assert.ok(date, "a dated note line exists");
  // The shared regex admits "issue" or "issues" for any count, so this full-line equal is
  // the only pin tying the plural noun and the ", " list to a count of two.
  assert.equal(
    line,
    `**Mirror note ${date}: GitHub closed issues #7, #9 upstream while this entry was open — retire the entry or reopen the issue.**`,
  );
});

test("a second pass adds no second line and commits nothing", async () => {
  const repo = makeRepo();
  seed(repo, PLANS(["Fence the garden, mirrors GitHub issue #7 (planned 2026-12-01 by the plan role)"], []));
  writeLedger(repo, ledger([row(7)]));
  assert.equal((await noteUpstreamClosedMirrors(repo)).length, 1);
  const after = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  const commits = sh(repo, "git", "log", "--format=%s").trim().split("\n").length;
  assert.deepEqual(await noteUpstreamClosedMirrors(repo), [], "nothing newly noted");
  assert.equal(fs.readFileSync(path.join(repo, "PLANS.md"), "utf8"), after, "byte-identical");
  assert.equal(after.split("\n").filter((l) => NOTE_RE.test(l)).length, 1, "exactly one note line");
  assert.equal(
    sh(repo, "git", "log", "--format=%s").trim().split("\n").length,
    commits,
    "no commit added",
  );
});

test("an entry mirroring a non-lost issue and an entry in Done are untouched", async () => {
  const repo = makeRepo();
  const openTitle = "Water the beds, mirrors GitHub issue #8 (planned 2026-12-01 by the plan role)";
  const doneTitle = "Soil the bed, mirrors GitHub issue #9 (planned 2026-11-30 by the plan role) — done 2026-12-01 by the feature role";
  seed(repo, PLANS([openTitle], [doneTitle]));
  writeLedger(repo, ledger([row(7)]));
  const before = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  assert.deepEqual(await noteUpstreamClosedMirrors(repo), []);
  assert.equal(fs.readFileSync(path.join(repo, "PLANS.md"), "utf8"), before, "byte-identical");
});

test("a null ledger, an absent list and a hand-edited non-list change nothing and commit nothing", async () => {
  for (const upstreamClosed of [undefined, "yes"]) {
    const repo = makeRepo();
    seed(repo, PLANS(["Fence the garden, mirrors GitHub issue #7 (planned 2026-12-01 by the plan role)"], []));
    if (upstreamClosed !== undefined) writeLedger(repo, ledger(upstreamClosed));
    const before = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
    assert.deepEqual(await noteUpstreamClosedMirrors(repo), []);
    assert.equal(fs.readFileSync(path.join(repo, "PLANS.md"), "utf8"), before, "byte-identical");
    assert.equal(sh(repo, "git", "status", "--porcelain"), "", "checkout clean");
  }
  const noLedger = makeRepo();
  seed(noLedger, PLANS(["Fence the garden, mirrors GitHub issue #7 (planned 2026-12-01 by the plan role)"], []));
  const before = fs.readFileSync(path.join(noLedger, "PLANS.md"), "utf8");
  assert.deepEqual(await noteUpstreamClosedMirrors(noLedger), []);
  assert.equal(fs.readFileSync(path.join(noLedger, "PLANS.md"), "utf8"), before, "byte-identical");
});

test("a reopened issue is dropped from the line keeping its date, and the line goes when none is lost", async () => {
  const repo = makeRepo();
  const title = "Fence the garden, mirrors GitHub issues #7, #9 (planned 2026-12-01 by the plan role)";
  seed(repo, PLANS([title], []));
  // First pass: both issues lost.
  writeLedger(repo, ledger([row(7), row(9)]));
  assert.equal((await noteUpstreamClosedMirrors(repo)).length, 1);
  const first = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  const dateLine = first.split("\n").find((l) => NOTE_RE.test(l)) ?? "";
  const date = /Mirror note (\d{4}-\d{2}-\d{2}):/.exec(dateLine)?.[1];
  assert.ok(date, "a dated note line exists");
  // Second ledger: #9 came back, only #7 is lost — the line keeps its date and drops #9.
  writeLedger(repo, ledger([row(7)]));
  assert.equal((await noteUpstreamClosedMirrors(repo)).length, 1, "the lift notes the entry");
  const second = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  const lifted = second.split("\n").find((l) => NOTE_RE.test(l)) ?? "";
  assert.match(lifted, new RegExp(`Mirror note ${date}:`), "the original date is kept");
  assert.match(lifted, /#7/);
  assert.equal(lifted.includes("#9"), false, "the reopened issue is dropped");
  // Third ledger: nothing lost — the line is removed entirely.
  writeLedger(repo, ledger([]));
  assert.equal((await noteUpstreamClosedMirrors(repo)).length, 1, "the removal notes the entry");
  const third = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  assert.equal(third.split("\n").some((l) => NOTE_RE.test(l)), false, "the note line is gone");
  assert.equal(third.includes("### Fence the garden"), true, "the entry itself stands");
});

test("an open bug mirroring a lost issue is noted in BUGS.md, and a failed commit restores the file", async () => {
  const repo = makeRepo();
  const bugTitle = "Gate leaks at the hose, mirrors GitHub issue #7 (reported 2026-12-01 by the qa role)";
  seed(
    repo,
    PLANS([], []),
    `# Bugs\n\n## Open\n\n### ${bugTitle}\n\n**What happens.** It leaks.\n\n## Fixed\n\n### Old leak (reported 2026-11-30 by the qa role) — fixed 2026-12-01 by the bugfix role\n`,
  );
  writeLedger(repo, ledger([row(7)]));
  // A failing pre-commit hook forces the commit to fail so the restore path runs.
  fs.mkdirSync(path.join(repo, ".git", "hooks"), { recursive: true });
  fs.writeFileSync(path.join(repo, ".git", "hooks", "pre-commit"), "#!/bin/sh\nexit 1\n");
  fs.chmodSync(path.join(repo, ".git", "hooks", "pre-commit"), 0o755);
  const before = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  const noted = await noteUpstreamClosedMirrors(repo);
  assert.deepEqual(noted.map((n) => [n.file, n.title]), [["BUGS.md", bugTitle]]);
  assert.equal(fs.readFileSync(path.join(repo, "BUGS.md"), "utf8"), before, "the file is restored");
});

test("newPollState starts lastMirrorNoteAt at 0 and pollMirrorNote runs once per interval", async () => {
  const repo = makeRepo();
  const calls: number[] = [];
  const note = async (_root: string) => { calls.push(1); return []; };
  const state = newPollState();
  assert.equal(state.lastMirrorNoteAt, 0);
  await pollMirrorNote(repo, state, note);
  assert.equal(calls.length, 1);
  assert.ok(state.lastMirrorNoteAt > 0, "stamped");
  await pollMirrorNote(repo, state, note);
  assert.equal(calls.length, 1, "not again inside the interval");
  state.lastMirrorNoteAt -= 2 * REFUSAL_HEAL_INTERVAL_MS;
  await pollMirrorNote(repo, state, note);
  assert.equal(calls.length, 2, "runs again past the interval");
});
