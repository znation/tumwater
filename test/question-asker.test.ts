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

test("questions answer prints the wake line in prose and leaves --json alone", async () => {
  const repo = makeRepo();
  await initProject(repo, "question asker cli");
  const write = (): void =>
    fs.writeFileSync(
      path.join(repo, "QUESTIONS.md"),
      "# Questions\n\n## Open\n\n### Ship X? (asked by plan 2026-10-12)\n\nbody\n\n## Answered\n\n_None._\n",
    );
  write();
  const r = await cli(repo, "questions", "answer", "1", "yes");
  assert.equal(r.code, 0);
  const lines = r.stdout.trim().split("\n");
  assert.match(lines[0] as string, /^answered question 1: Ship X\?/);
  assert.ok(lines.length >= 2, r.stdout);
  write();
  const j = await cli(repo, "questions", "answer", "--json", "1", "yes");
  assert.equal(j.code, 0);
  assert.deepEqual(Object.keys(JSON.parse(j.stdout)).sort(), ["answered", "decision", "question"]);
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
  fs.writeFileSync(
    path.join(repo, "QUESTIONS.md"),
    "# Questions\n\n## Open\n\n### Ship X? (asked by plan 2026-10-12)\n\nbody\n\n## Answered\n\n_None._\n",
  );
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
});
