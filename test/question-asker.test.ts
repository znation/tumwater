import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { initProject } from "../src/init/init.js";
import { makeRepo, sh, writeConfig } from "./fixtures/repo-fixtures.js";
import { cli } from "./helpers/cli-harness.js";
import { loadConfig } from "../src/config/config.js";
import { questionAsker } from "../src/backlog/backlog-question-answer.js";
import { wakeQuestionAsker } from "../src/operator/operator-intent.js";
import { loadRunnerState } from "../src/runner/runner-state-load.js";
import { wakeRequestPath } from "../src/paths.js";
import { dateOf } from "./helpers/oracles.js";

// Answering a question wakes the role named in the heading's `(asked by <role> …)` clause.

test("questionAsker reads the role id after `asked by`, or null", () => {
  assert.equal(questionAsker("Ship X? (asked by plan 2026-10-12)"), "plan");
  assert.equal(questionAsker("Ship X? (asked by feature-2 2026-10-12)"), "feature-2");
  assert.equal(questionAsker("Ship X?"), null);
});

test("wakeQuestionAsker wakes a known asker and no one else", async () => {
  const repo = makeRepo();
  await initProject(repo, "question asker");
  const text = wakeQuestionAsker(repo, "Q? (asked by plan 2026-10-12)");
  assert.equal(typeof text, "string");
  assert.ok((loadRunnerState(repo, "plan").nextRunAt ?? 0) <= Date.now());
  fs.rmSync(wakeRequestPath(repo), { force: true });
  assert.equal(wakeQuestionAsker(repo, "Q? (asked by nobody 2026-10-12)"), null);
  assert.equal(wakeQuestionAsker(repo, "Q? no clause"), null);
  assert.equal(fs.existsSync(wakeRequestPath(repo)), false);
});

test("questions answer wakes the asker in both modes and prints the wake line only in prose", async () => {
  const repo = makeRepo();
  await initProject(repo, "question asker cli");
  const write = (): void =>
    fs.writeFileSync(
      path.join(repo, "QUESTIONS.md"),
      "# Questions\n\n## Open\n\n### Ship X? (asked by plan 2026-10-12)\n\nbody\n\n## Answered\n\n_None._\n",
    );
  write();
  // The prose answer lands and wakes its asker.
  const r = await cli(repo, "questions", "answer", "1", "first decision");
  assert.equal(r.code, 0);
  const lines = r.stdout.trim().split("\n");
  assert.match(lines[0] as string, /^answered question 1: Ship X\?/);
  assert.ok(lines.length >= 2, r.stdout);
  // Clear the prose arm's marker so the json arm's wake is the one this asserts. The json
  // arm's decision differs from the prose arm's so the answered file differs from HEAD — a
  // byte-identical answer leaves git nothing to commit, and a failed commit rolls the write
  // back (the wake rides a landed commit).
  fs.rmSync(wakeRequestPath(repo), { force: true });
  write();
  // The json answer differs from the landed prose one ("no" vs "first decision"), so its
  // commit is a real one: the ack is the data reply alone (a re-answer with the same decision
  // would commit nothing and roll back).
  const j = await cli(repo, "questions", "answer", "--json", "1", "no");
  assert.equal(j.code, 0);
  // The stdout stays the pure json reply — and the wake rides the landed commit just as in
  // prose: the asker's marker is queued even though nothing wake-shaped prints.
  assert.deepEqual(Object.keys(JSON.parse(j.stdout)).sort(), ["answered", "decision", "question"]);
  assert.ok(fs.existsSync(wakeRequestPath(repo)), "the --json answer wakes the asker");
  const marker = JSON.parse(fs.readFileSync(wakeRequestPath(repo), "utf8")) as { roles: string[] };
  assert.deepEqual(marker.roles, ["plan"]);
});

test("a rolled-back answer wakes no asker", async () => {
  const repo = makeRepo();
  await initProject(repo, "rolled-back answer");
  // Off the base branch the answer's commit fails and QUESTIONS.md rolls back (the wake rides
  // the landed commit only: a discarded answer leaves the question open and wakes no one).
  sh(repo, "git", "checkout", "-q", "-b", "side");
  const cfg = loadConfig(repo);
  cfg.baseBranch = "main";
  writeConfig(repo, cfg);
  const write = (): void =>
    fs.writeFileSync(
      path.join(repo, "QUESTIONS.md"),
      "# Questions\n\n## Open\n\n### Ship X? (asked by plan 2026-10-12)\n\nbody\n\n## Answered\n\n_None._\n",
    );
  write();
  const r = await cli(repo, "questions", "answer", "1", "yes");
  assert.equal(r.code, 0, r.stderr);
  assert.match(
    r.stderr,
    /warning: the QUESTIONS\.md write was rolled back — the commit failed and the file is back at its committed state; the write is gone, redo it/,
  );
  assert.ok(
    !fs.readFileSync(path.join(repo, "QUESTIONS.md"), "utf8").includes("Ship X?"),
    "the answer and the question rolled back to HEAD",
  );
  assert.ok(!fs.existsSync(wakeRequestPath(repo)), "a rolled-back answer wakes no asker");
  // The --json arm takes the same path: the answer is written, the commit fails off the base
  // branch, the file rolls back, and no role wakes.
  write();
  const j = await cli(repo, "questions", "answer", "--json", "1", "yes");
  assert.equal(j.code, 0, j.stderr);
  assert.ok(
    !fs.readFileSync(path.join(repo, "QUESTIONS.md"), "utf8").includes("Ship X?"),
    "the json answer and the question rolled back to HEAD",
  );
  assert.ok(!fs.existsSync(wakeRequestPath(repo)), "a rolled-back --json answer wakes no asker");
});

test("questions answer records and commits an unknown asker's answer, waking no role", async () => {
  const repo = makeRepo();
  await initProject(repo, "unknown asker wake");
  // A question whose `(asked by …)` clause names a role the team does not know — a hand-filed
  // question, or one asked by a role since dropped from the catalog.
  fs.writeFileSync(
    path.join(repo, "QUESTIONS.md"),
    "# Questions\n\n## Open\n\n### Ship X? (asked by nobody 2026-10-12)\n\nbody\n\n## Answered\n\n_None yet._\n",
  );
  const r = await cli(repo, "questions", "answer", "1", "yes");
  assert.equal(r.code, 0, r.stderr);
  // The answer still records and the commit lands: the dated operator paragraph is in the file —
  // a rolled-back write would leave QUESTIONS.md at HEAD, without it.
  const md = fs.readFileSync(path.join(repo, "QUESTIONS.md"), "utf8");
  const stamp = dateOf(new Date());
  assert.ok(md.includes(`**Answered ${stamp} by the user:** yes`), md);
  // The asker is not a known role, so the wake resolves to no one: no marker is queued, and the
  // prose stdout is only the answered line — no wake confirmation follows it.
  assert.ok(!fs.existsSync(wakeRequestPath(repo)), "an unknown asker queues no wake marker");
  const lines = r.stdout.trim().split("\n");
  assert.equal(
    lines[0],
    "answered question 1: Ship X? (asked by nobody 2026-10-12) — moved to ## Answered",
  );
  assert.equal(lines.length, 1, "an unknown asker prints no wake line");
});

test("a wake write that fails leaves the answer recorded and warns instead of failing the command", async () => {
  const repo = makeRepo();
  await initProject(repo, "wake write failure");
  const write = (): void =>
    fs.writeFileSync(
      path.join(repo, "QUESTIONS.md"),
      "# Questions\n\n## Open\n\n### Ship X? (asked by plan 2026-10-12)\n\nbody\n\n## Answered\n\n_None._\n",
    );
  write();
  // The marker path holds a directory: the wake's tmp+rename onto it fails — the answer is
  // already recorded and committed by then, so the command warns on stderr instead of exiting
  // with the raw write error (and the --json arm keeps its stdout the pure data reply).
  fs.mkdirSync(wakeRequestPath(repo), { recursive: true });
  try {
    const r = await cli(repo, "questions", "answer", "1", "yes");
    assert.equal(r.code, 0, r.stderr);
    const lines = r.stdout.trim().split("\n");
    assert.match(lines[0] as string, /^answered question 1: Ship X\?/);
    assert.equal(lines.length, 1, "a failed wake prints no wake confirmation line");
    assert.match(r.stderr, /warning: the answer is recorded, but the wake request failed/);
    assert.match(r.stderr, /tumwater wake plan/);
    const md = fs.readFileSync(path.join(repo, "QUESTIONS.md"), "utf8");
    assert.ok(md.includes("**Answered"), "the answer is still recorded");
    // The --json arm: stdout stays the pure data reply; the failure rides stderr only.
    fs.rmSync(wakeRequestPath(repo), { recursive: true, force: true });
    write();
    fs.mkdirSync(wakeRequestPath(repo), { recursive: true });
    const j = await cli(repo, "questions", "answer", "--json", "1", "no");
    assert.equal(j.code, 0, j.stderr);
    assert.deepEqual(Object.keys(JSON.parse(j.stdout)).sort(), ["answered", "decision", "question"]);
    assert.match(j.stderr, /warning: the answer is recorded, but the wake request failed/);
  } finally {
    fs.rmSync(wakeRequestPath(repo), { recursive: true, force: true });
  }
});
