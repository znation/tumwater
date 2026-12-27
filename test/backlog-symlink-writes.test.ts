/** The backlog read-modify-write paths never follow a symlink at a backlog file out of the
 * checkout (INV-G3): a hostile or corrupt checkout that swaps PLANS.md, BUGS.md, QUESTIONS.md or
 * an archive for a symlink to an outside host file must not pull that file's text into a backlog
 * write, a committed backlog entry, or a model-facing file. Each writer reads through the
 * lstat-guarded readRegularText* reader, so a symlink reads as absent and its target's text stays
 * out of the written file. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { initializedRepo, makeRepo, seedCommit, sh, tmpdir } from "./fixtures/repo-fixtures.js";
import { fileBug } from "../src/backlog/backlog-write.js";
import { tryAnswerQuestion } from "../src/backlog/backlog-question-answer.js";
import { archiveFinishedOnMain, archiveNewFinishedEntries } from "../src/backlog/backlog-archive.js";
import { fileBugsOnMain } from "../src/backlog/backlog-file-bugs.js";

const OUTSIDE_MARKER = "OUTSIDE-HOST-SECRET-MARKER";

/** Put an outside file in a scratch dir and link `target` to it. */
function symlinkToOutside(target: string): { outside: string; body: string } {
  const dir = tmpdir();
  const outside = path.join(dir, "outside.txt");
  const body = `${OUTSIDE_MARKER}\n# Bugs\n\n## Open\n\n### outside question\n\nOutside body.\n\n## Fixed\n\n## Done\n\n### Outside done (planned 2026-01-01, done 2026-01-02)\n\nOutside.\n`;
  fs.writeFileSync(outside, body);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.rmSync(target, { force: true });
  fs.symlinkSync(outside, target);
  return { outside, body };
}

/** Keep `.tumwater/` out of git status in a makeRepo fixture. */
function ignoreInRepo(root: string, ...patterns: string[]): void {
  fs.mkdirSync(path.join(root, ".tumwater"), { recursive: true });
  fs.mkdirSync(path.join(root, ".git", "info"), { recursive: true });
  fs.appendFileSync(path.join(root, ".git", "info", "exclude"), patterns.map((p) => `${p}\n`).join(""));
}

test("fileBug never pulls a symlinked BUGS.md's outside target into the written file", async () => {
  const root = await initializedRepo();
  const bugs = path.join(root, "BUGS.md");
  const { outside, body } = symlinkToOutside(bugs);
  fileBug(root, "a new symptom", 'tumwater bug "<symptom>"');
  const written = fs.readFileSync(bugs, "utf8");
  assert.equal(written.includes(OUTSIDE_MARKER), false, "outside target text never lands in BUGS.md");
  assert.equal(fs.readFileSync(outside, "utf8"), body, "outside target is untouched");
  assert.equal(fs.lstatSync(bugs).isFile(), true, "the symlink is replaced by a real backlog file");
  assert.match(written, /### a new symptom/);
});

test("fileBugsOnMain never commits a symlinked BUGS.md's outside target text", async () => {
  const root = makeRepo();
  seedCommit(root, "BUGS.md", "# Bugs\n\n## Open\n\n_None yet._\n\n## Fixed\n", "seed");
  const bugs = path.join(root, "BUGS.md");
  const { outside, body } = symlinkToOutside(bugs);
  sh(root, "git", "add", "-A");
  sh(root, "git", "commit", "-m", "replace BUGS.md with a symlink");
  ignoreInRepo(root, ".tumwater/");
  const outcome = await fileBugsOnMain(
    root,
    [{ title: "filed after symlink", body: "Body." }],
    () => "File an entry",
  );
  assert.equal(outcome.status, "filed");
  const written = fs.readFileSync(bugs, "utf8");
  assert.equal(written.includes(OUTSIDE_MARKER), false, "outside target text never lands in BUGS.md");
  assert.equal(fs.readFileSync(outside, "utf8"), body, "outside target is untouched");
  assert.match(written, /### filed after symlink/);
});

test("tryAnswerQuestion reads a symlinked QUESTIONS.md as absent and never answers from outside text", async () => {
  const root = await initializedRepo();
  const questions = path.join(root, "QUESTIONS.md");
  const { outside, body } = symlinkToOutside(questions);
  const outcome = tryAnswerQuestion(root, 1, "yes");
  assert.equal(outcome.status, "missing");
  assert.equal(fs.readFileSync(outside, "utf8"), body, "outside target is untouched");
  assert.equal(fs.lstatSync(questions).isSymbolicLink(), true, "nothing was written over the link");
});

test("archiveFinishedOnMain reads a symlinked PLANS.md as absent and moves nothing", async () => {
  const root = makeRepo();
  seedCommit(root, "PLANS.md", "# Plans\n\n## Planned\n\n_None yet._\n\n## Done\n", "seed");
  const plans = path.join(root, "PLANS.md");
  const { outside, body } = symlinkToOutside(plans);
  sh(root, "git", "add", "-A");
  sh(root, "git", "commit", "-m", "replace PLANS.md with a symlink");
  ignoreInRepo(root, ".tumwater/");
  assert.equal((await archiveFinishedOnMain(root)).status, "nothing");
  assert.equal(fs.existsSync(path.join(root, "PLANS-DONE.md")), false, "no archive is created from outside text");
  assert.equal(fs.readFileSync(outside, "utf8"), body, "outside target is untouched");
  assert.equal(fs.lstatSync(plans).isSymbolicLink(), true, "nothing was written over the link");
});

test("archiveNewFinishedEntries never archives a symlinked worktree PLANS.md's outside target", async () => {
  const root = makeRepo();
  seedCommit(root, "PLANS.md", "# Plans\n\n## Planned\n\n_None yet._\n\n## Done\n", "seed plans");
  sh(root, "git", "checkout", "-q", "-b", "work");
  const plans = path.join(root, "PLANS.md");
  const { outside, body } = symlinkToOutside(plans);
  assert.deepEqual(await archiveNewFinishedEntries(root, "main"), []);
  assert.equal(fs.existsSync(path.join(root, "PLANS-DONE.md")), false, "no archive is created from outside text");
  assert.equal(fs.readFileSync(outside, "utf8"), body, "outside target is untouched");
  assert.equal(fs.lstatSync(plans).isSymbolicLink(), true, "nothing was written over the link");
});
