// Pins BUGS.md's 2026-12-23 entry — every --json ack for an operator backlog write names the
// commit outcome: a landed ack keeps its base shape (no committed key), and a write whose commit
// failed and rolled back carries committed: false — so a script steering the backlog through the
// machine surface can tell a landed write from a discarded one. The rollback arm stands on the
// off-base-branch rig test/backlog-commit.test.ts uses (initialized repo, baseBranch "main",
// git checkout -b side): commitOperatorBacklogEdit's base-branch check fails, the file rolls back
// to HEAD, and the command still exits 0 with its prose warning on stderr. Emitters measured:
// sayFiled and the seven *AndAnnounce shells in src/cli/cli-backlog.ts (commitBacklogEditOnMain's
// boolean), sayAnswered and commitAndReportAnswer in src/cli/cli-question-commands.ts. The landed
// shapes stay pinned without the rollback by test/backlog-write.test.ts,
// test/backlog-write-cancel.test.ts, test/backlog-write-retire.test.ts and
// test/question-asker.test.ts; this file pins the committed field's two arms for all eight acks.
// Tests only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { cli } from "./helpers/cli-harness.js";
import { commitIn, initializedRepo, sh, writeBacklogFile, writeConfig } from "./fixtures/repo-fixtures.js";
import { loadConfig } from "../src/config/config.js";

// INV-B5: a rolled-back write is reported as rolled back on every surface, the --json acks in.

/** Move the repo off the base branch and pin baseBranch to main, so the next operator write's
 * commit fails and the file rolls back — the rig the rollback arms run on. */
function offBaseBranch(repo: string): void {
  sh(repo, "git", "checkout", "-q", "-b", "side");
  const cfg = loadConfig(repo);
  cfg.baseBranch = "main";
  writeConfig(repo, cfg);
}

/** The rolled-back arm's ack: exit 0, the prose rollback warning on stderr, and the parsed
 * stdout object — the ack a script reads for a write that never landed. */
async function rolledBackAck(
  repo: string,
  file: string,
  args: string[],
): Promise<Record<string, unknown>> {
  const r = await cli(repo, ...args);
  assert.equal(r.code, 0, r.stderr);
  assert.match(
    r.stderr,
    new RegExp(`warning: the ${file} write was rolled back — the commit failed`),
  );
  return JSON.parse(r.stdout) as Record<string, unknown>;
}

/** Seed BUGS.md with one open bug, commit it, and return the seeder so a test can re-seed on
 * the side branch between its two arms. */
async function repoWithOpenBug(): Promise<{ repo: string; seed: () => void }> {
  const repo = await initializedRepo();
  const seed = (): void =>
    writeBacklogFile(repo, "BUGS.md", [
      {
        heading: "## Open",
        body: "### Alpha bug (reported by the operator 2026-12-01)\n\nbody",
      },
      { heading: "## Fixed" },
    ]);
  seed();
  commitIn(repo, "seed the open bug");
  return { repo, seed };
}

const BUG_TITLE = "Alpha bug (reported by the operator 2026-12-01)";

test("a filed plan's --json ack keeps its { file, title, stamp } keys landed and adds committed: false rolled back", async () => {
  const repo = await initializedRepo();
  const onMain = await cli(repo, "plan", "--json", "Alpha entry");
  assert.equal(onMain.code, 0, onMain.stderr);
  const onMainAck = JSON.parse(onMain.stdout) as Record<string, unknown>;
  assert.deepEqual(Object.keys(onMainAck).sort(), ["file", "stamp", "title"]);
  assert.equal(onMainAck.file, "PLANS.md");
  assert.equal(onMainAck.title, "Alpha entry");
  offBaseBranch(repo);
  const rolled = await rolledBackAck(repo, "PLANS.md", ["plan", "--json", "Beta entry"]);
  assert.equal(rolled.committed, false);
  assert.equal(rolled.file, "PLANS.md");
  assert.equal(rolled.title, "Beta entry");
  const plans = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  assert.ok(plans.includes("Alpha entry"), "the landed entry stands");
  assert.ok(!plans.includes("Beta entry"), "the rolled-back filing is gone");
});

test("a cancelled bug's --json ack keeps its { file, title } keys landed and adds committed: false rolled back", async () => {
  const { repo, seed } = await repoWithOpenBug();
  const onMain = await cli(repo, "bug", "--cancel", "1", "--json");
  assert.equal(onMain.code, 0, onMain.stderr);
  assert.deepEqual(JSON.parse(onMain.stdout), { file: "BUGS.md", title: BUG_TITLE });
  offBaseBranch(repo);
  seed();
  commitIn(repo, "reseed on the side branch");
  const rolled = await rolledBackAck(repo, "BUGS.md", ["bug", "--cancel", "1", "--json"]);
  assert.equal(rolled.committed, false);
  assert.equal(rolled.file, "BUGS.md");
  assert.equal(rolled.title, BUG_TITLE);
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.match(bugs, /## Open\n\n### Alpha bug/, "the entry stands — the cancel rolled back");
});

test("a retired bug's --json ack keeps its keys landed and adds committed: false rolled back", async () => {
  const { repo, seed } = await repoWithOpenBug();
  const onMain = await cli(repo, "bug", "--retire", "1", "--json");
  assert.equal(onMain.code, 0, onMain.stderr);
  const onMainAck = JSON.parse(onMain.stdout) as Record<string, unknown>;
  assert.deepEqual(Object.keys(onMainAck).sort(), ["file", "retiredOn", "title"]);
  // The retire's returned title is the stamp-stripped one (backlog-write-retire.ts's contract).
  assert.equal(onMainAck.title, "Alpha bug");
  offBaseBranch(repo);
  seed();
  commitIn(repo, "reseed on the side branch");
  const rolled = await rolledBackAck(repo, "BUGS.md", ["bug", "--retire", "1", "--json"]);
  assert.equal(rolled.committed, false);
  assert.equal(rolled.title, "Alpha bug");
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.match(bugs, /## Open\n\n### Alpha bug/, "the entry stands in Open — the retire rolled back");
  assert.ok(!bugs.includes("retired"), "nothing carries a retired stamp");
});

test("a released bug's --json ack keeps its keys landed and adds committed: false rolled back", async () => {
  const repo = await initializedRepo();
  const seed = (): void =>
    writeBacklogFile(repo, "BUGS.md", [
      {
        heading: "## Open",
        body: "### Alpha bug (reported by the operator 2026-12-01)\n\n**Refused 2026-12-05 by bugfix: not reproducible**\n\nbody",
      },
      { heading: "## Fixed" },
    ]);
  seed();
  commitIn(repo, "seed the held bug");
  const onMain = await cli(repo, "bug", "--release", "1", "--json");
  assert.equal(onMain.code, 0, onMain.stderr);
  const onMainAck = JSON.parse(onMain.stdout) as Record<string, unknown>;
  assert.deepEqual(Object.keys(onMainAck).sort(), ["file", "lifted", "title"]);
  assert.equal(onMainAck.lifted, "refused");
  assert.ok(
    !fs.readFileSync(path.join(repo, "BUGS.md"), "utf8").includes("**Refused"),
    "the landed release lifted the note",
  );
  offBaseBranch(repo);
  seed();
  commitIn(repo, "reseed on the side branch");
  const rolled = await rolledBackAck(repo, "BUGS.md", ["bug", "--release", "1", "--json"]);
  assert.equal(rolled.committed, false);
  assert.equal(rolled.title, "Alpha bug (reported by the operator 2026-12-01)");
  assert.equal(rolled.lifted, "refused");
  // The rolled-back release leaves the note in place, so the entry is still held — the ack says so.
  assert.ok("hold" in rolled, "the restored hold rides the ack");
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(bugs.includes("**Refused"), "the note stands — the release rolled back");
});

test("a prioritized plan's --json ack keeps its { file, title } keys landed and adds committed: false rolled back", async () => {
  const repo = await initializedRepo();
  const seed = (): void =>
    writeBacklogFile(repo, "PLANS.md", [
      {
        heading: "## Planned",
        body: "### Alpha (planned 2026-12-01 by operator)\n\nbody\n\n### Beta (planned 2026-12-02 by operator)\n\nbody",
      },
      { heading: "## Done" },
    ]);
  seed();
  commitIn(repo, "seed the two plans");
  const onMain = await cli(repo, "plan", "--top", "2", "--json");
  assert.equal(onMain.code, 0, onMain.stderr);
  assert.deepEqual(JSON.parse(onMain.stdout), {
    file: "PLANS.md",
    title: "Beta (planned 2026-12-02 by operator)",
  });
  offBaseBranch(repo);
  seed();
  commitIn(repo, "reseed on the side branch");
  const rolled = await rolledBackAck(repo, "PLANS.md", ["plan", "--top", "2", "--json"]);
  assert.equal(rolled.committed, false);
  assert.equal(rolled.title, "Beta (planned 2026-12-02 by operator)");
  const plans = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  assert.match(plans, /## Planned\n\n### Alpha/, "Alpha still leads — the reorder rolled back");
});

test("a deferred plan's --json ack keeps its { file, title } keys landed and adds committed: false rolled back", async () => {
  const repo = await initializedRepo();
  const seed = (): void =>
    writeBacklogFile(repo, "PLANS.md", [
      {
        heading: "## Planned",
        body: "### Alpha (planned 2026-12-01 by operator)\n\nbody\n\n### Beta (planned 2026-12-02 by operator)\n\nbody",
      },
      { heading: "## Done" },
    ]);
  seed();
  commitIn(repo, "seed the two plans");
  const onMain = await cli(repo, "plan", "--bottom", "1", "--json");
  assert.equal(onMain.code, 0, onMain.stderr);
  assert.deepEqual(JSON.parse(onMain.stdout), {
    file: "PLANS.md",
    title: "Alpha (planned 2026-12-01 by operator)",
  });
  offBaseBranch(repo);
  seed();
  commitIn(repo, "reseed on the side branch");
  const rolled = await rolledBackAck(repo, "PLANS.md", ["plan", "--bottom", "1", "--json"]);
  assert.equal(rolled.committed, false);
  assert.equal(rolled.title, "Alpha (planned 2026-12-01 by operator)");
  const plans = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  assert.match(plans, /## Planned\n\n### Alpha/, "Alpha still leads — the deferral rolled back");
});

test("an edited bug's --json ack keeps its { file, title } keys landed and adds committed: false rolled back", async () => {
  const { repo, seed } = await repoWithOpenBug();
  const onMain = await cli(repo, "bug", "--edit", "1", "replaced symptom", "--json");
  assert.equal(onMain.code, 0, onMain.stderr);
  assert.deepEqual(JSON.parse(onMain.stdout), { file: "BUGS.md", title: "replaced symptom" });
  offBaseBranch(repo);
  seed();
  commitIn(repo, "reseed on the side branch");
  const rolled = await rolledBackAck(repo, "BUGS.md", ["bug", "--edit", "1", "replaced symptom", "--json"]);
  assert.equal(rolled.committed, false);
  assert.equal(rolled.file, "BUGS.md");
  assert.equal(rolled.title, "replaced symptom");
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.match(bugs, /## Open\n\n### Alpha bug/, "the old text stands — the edit rolled back");
});

test("a landed question answer's --json ack keeps its keys and adds committed: false rolled back", async () => {
  const repo = await initializedRepo();
  const seed = (): void =>
    writeBacklogFile(repo, "QUESTIONS.md", [
      { heading: "## Open", body: "### Ship X? (asked by plan 2026-12-12)\n\nbody" },
      { heading: "## Answered" },
    ]);
  seed();
  commitIn(repo, "seed the open question");
  const onMain = await cli(repo, "questions", "answer", "--json", "1", "yes");
  assert.equal(onMain.code, 0, onMain.stderr);
  const onMainAck = JSON.parse(onMain.stdout) as Record<string, unknown>;
  assert.deepEqual(Object.keys(onMainAck).sort(), ["answered", "decision", "question"]);
  assert.equal(onMainAck.answered, 1);
  assert.equal(onMainAck.question, "Ship X? (asked by plan 2026-12-12)");
  assert.equal(onMainAck.decision, "yes");
  offBaseBranch(repo);
  seed();
  commitIn(repo, "reseed on the side branch");
  const rolled = await rolledBackAck(repo, "QUESTIONS.md", ["questions", "answer", "--json", "1", "yes"]);
  assert.equal(rolled.committed, false);
  assert.equal(rolled.answered, 1);
  assert.equal(rolled.question, "Ship X? (asked by plan 2026-12-12)");
  assert.equal(rolled.decision, "yes");
  const questions = fs.readFileSync(path.join(repo, "QUESTIONS.md"), "utf8");
  assert.match(questions, /## Open\n\n### Ship X\?/, "the question stands open — the answer rolled back");
});
