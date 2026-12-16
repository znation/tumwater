import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { BRIEF_TEXT_MAX_CHARS, PROMPT_END, PROMPT_START } from "../src/brief/brief.js";
import { assertClean, initializedRepo, makeRepo, sh, tmpdir } from "./fixtures/repo-fixtures.js";
import { cli, cliWithEnv } from "./helpers/cli-harness.js";
import { editorStub } from "./helpers/editor-stub.js";
import { helpTopic } from "../src/cli/cli-help.js";
import { oneLine } from "./helpers/oracles.js";
import { assertFieldListDrift } from "./helpers/field-list-drift.js";
import { topicBraceLists } from "./helpers/help-brace-lists.js";

// INV-B5: `tumwater brief --file` commits the brief file on main.

const subject = (repo: string) => sh(repo, "git", "log", "-1", "--format=%s");

function promptFile(text: string): string {
  const file = path.join(tmpdir(), "p.md");
  fs.writeFileSync(file, text);
  return file;
}

test("brief --file replaces the prompt, commits on main, and a repeat is a no-op", async () => {
  const repo = await initializedRepo();
  const file = promptFile("Build a better thing.\n");
  const r = await cli(repo, "brief", "--file", file);
  assert.equal(r.code, 0);
  assertClean(repo);
  assert.equal(subject(repo), "tumwater(operator): Edit brief");
  const shown = await cli(repo, "brief");
  assert.match(shown.stdout, /Build a better thing\./);
  const json = JSON.parse((await cli(repo, "brief", "--json")).stdout);
  assert.deepEqual(json, { file: "README.md", prompt: "Build a better thing.", chars: 21, maxChars: BRIEF_TEXT_MAX_CHARS });
  const head = sh(repo, "git", "rev-parse", "HEAD");
  const again = await cli(repo, "brief", "--file", file);
  assert.equal(again.code, 0);
  assert.match(again.stdout, /brief unchanged/);
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), head);
});

test("brief --file --json names the successful edit with changed and committed", async () => {
  const repo = await initializedRepo();
  const r = await cli(repo, "brief", "--file", promptFile("Fresh prompt.\n"), "--json");
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), { file: "README.md", changed: true, committed: true, branch: "main" });
  assertClean(repo);
  // A repeat with the same file is an unchanged edit, reported as such in JSON.
  const again = await cli(repo, "brief", "--file", promptFile("Fresh prompt.\n"), "--json");
  assert.equal(again.code, 0);
  assert.deepEqual(JSON.parse(again.stdout), { file: "README.md", changed: false, committed: false, branch: null });
});

// The brief command's two --json payloads are the steer surface the help text was
// half-silent about: the read stanza named its four keys in prose, while the --file and
// --edit stanzas carried [--json] with no clause naming the edit form's keys, so nothing
// on the help side tied any payload to the emitters. The amended stanzas now carry the
// topic's two brace lists — the read form's and the edit acknowledgement both --file and
// --edit print — and this check parses them out of oneLine(helpTopic("brief")!) with the
// keys-only family's annotation-aware extraction, loud on a count other than two (the
// topic's first lists — this check owns the count), and deepEquals each list against the
// measured payloads' keys in the emitters' insertion order through the same cli() child
// runs the section's payload tests use: the read form through `brief --json`, the edit
// list against a changed `brief --file` run and the unchanged repeat over the same text.
// No conditional slots — the unchanged repeat prints branch null, the key present.

test("the brief topic's two help field lists deepEqual the payloads cmdBrief's --json arms emit", async () => {
  const topic = helpTopic("brief");
  assert.ok(topic !== null, "the brief help topic is missing");
  const lists = topicBraceLists(oneLine(topic), 2, "help brief");
  const repo = await initializedRepo();
  // The read form: brief --json's top-level keys against the read stanza's list, in the
  // emitter's insertion order.
  const read = await cli(repo, "brief", "--json");
  assert.equal(read.code, 0);
  assertFieldListDrift(
    "help brief's read --json form",
    "the read payload's keys",
    lists[0]!.keys,
    Object.keys(JSON.parse(read.stdout)),
  );
  // The edit form: a changed brief --file run against the --file stanza's list, and the
  // unchanged repeat over the same text — the repeat's changed/committed false and branch
  // null ride at their slots (branch present and null when nothing committed; no
  // conditional slot).
  const file = promptFile("Drift-check prompt.\n");
  const changed = await cli(repo, "brief", "--file", file, "--json");
  assert.equal(changed.code, 0);
  assertFieldListDrift(
    "help brief's --file --json acknowledgement",
    "the changed edit payload's keys",
    lists[1]!.keys,
    Object.keys(JSON.parse(changed.stdout)),
  );
  const repeat = await cli(repo, "brief", "--file", file, "--json");
  assert.equal(repeat.code, 0);
  const repeatPayload = JSON.parse(repeat.stdout) as Record<string, unknown>;
  assert.equal(repeatPayload.changed, false);
  assert.equal(repeatPayload.committed, false);
  assert.equal(repeatPayload.branch, null);
  assertFieldListDrift(
    "help brief's --file --json acknowledgement",
    "the unchanged repeat payload's keys",
    lists[1]!.keys,
    Object.keys(repeatPayload),
  );
});

test("brief --file on a head off the base branch rolls the edit back and reports it uncommitted", async () => {
  const repo = await initializedRepo();
  const before = fs.readFileSync(path.join(repo, "README.md"), "utf8");
  // On a detached HEAD the primary is not the base branch, so editBriefText writes the
  // new prompt but commitOperatorBacklogEdit declines (never touching git) and rolls the file
  // back to its committed state — the brief must not claim "(committed to main)", and the
  // checkout must not be left dirty to block merges.
  sh(repo, "git", "checkout", "--detach");
  const r = await cli(repo, "brief", "--file", promptFile("Off main prompt.\n"));
  assert.equal(r.code, 0);
  assert.match(r.stdout, /brief unchanged/);
  assert.doesNotMatch(r.stdout, /committed to main/);
  // The write was rolled back: the checkout is clean and the brief is unchanged.
  assert.equal(sh(repo, "git", "status", "--porcelain"), "");
  assert.equal(fs.readFileSync(path.join(repo, "README.md"), "utf8"), before);
});

test("brief --file --json refuses the slipped flag instead of reading it as a path", async () => {
  const repo = await initializedRepo();
  const before = fs.readFileSync(path.join(repo, "README.md"), "utf8");
  const head = sh(repo, "git", "rev-parse", "HEAD");
  // A -- token in the --file value slot is a slipped flag (the operator meant --json, not a
  // file named --json): refuse it with the shared flag-shaped-value wording, not a deep
  // "cannot read prompt file "--json"", matching every other --file-taking command. The
  // brief file must stay untouched either way.
  const r = await cli(repo, "brief", "--file", "--json");
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /--file needs a value \(the next token "--json" is a flag, not a value\)/);
  assert.equal(fs.readFileSync(path.join(repo, "README.md"), "utf8"), before);
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), head);
});

test("brief --file refuses empty, over-long, and marker-bearing text without touching the brief", async () => {
  const repo = await initializedRepo();
  const before = fs.readFileSync(path.join(repo, "README.md"), "utf8");
  const head = sh(repo, "git", "rev-parse", "HEAD");
  for (const text of ["  \n", "x".repeat(BRIEF_TEXT_MAX_CHARS + 1), `a ${PROMPT_START} b`]) {
    const r = await cli(repo, "brief", "--file", promptFile(text));
    assert.notEqual(r.code, 0);
  }
  assert.equal(fs.readFileSync(path.join(repo, "README.md"), "utf8"), before);
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), head);
});

test("brief edits TUMWATER.md when it owns the block, and refuses a positional", async () => {
  const repo = await initializedRepo();
  const readme = fs.readFileSync(path.join(repo, "README.md"), "utf8");
  fs.writeFileSync(path.join(repo, "TUMWATER.md"), readme);
  sh(repo, "git", "add", "TUMWATER.md");
  sh(repo, "git", "commit", "-q", "-m", "adopt");
  assert.equal((await cli(repo, "brief", "--file", promptFile("Other.\n"))).code, 0);
  assert.match(fs.readFileSync(path.join(repo, "TUMWATER.md"), "utf8"), /Other\./);
  assert.equal(fs.readFileSync(path.join(repo, "README.md"), "utf8"), readme);
  assertClean(repo);
  assert.notEqual((await cli(repo, "brief", "extra")).code, 0);
});

test("editBriefText refuses a repo with no brief and trims the text it writes", async () => {
  const { editBriefText } = await import("../src/brief/brief-edit.js");
  const none = await editBriefText(makeRepo(), "Anything.");
  assert.equal(none.ok, false);
  assert.match(none.ok ? "" : none.error, /no project brief with a prompt block found/);
  const repo = await initializedRepo();
  const done = await editBriefText(repo, "  Fresh text.  ");
  assert.equal(done.ok, true);
  const readme = fs.readFileSync(path.join(repo, "README.md"), "utf8");
  assert.match(readme, /\nFresh text\.\n/);
  assert.doesNotMatch(readme, / {2}Fresh text\./);
  assertClean(repo);
});

test("brief --edit saves the edited buffer as --file would; unchanged writes nothing", async () => {
  const repo = await initializedRepo();
  const before = (JSON.parse((await cli(repo, "brief", "--json")).stdout) as { prompt: string }).prompt;
  const same = editorStub("same", "");
  const head = sh(repo, "git", "rev-parse", "HEAD");
  let r = await cliWithEnv(repo, same.env, ["brief", "--edit"]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /brief unchanged/);
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), head);
  r = await cliWithEnv(repo, same.env, ["brief", "--edit", "--json"]);
  assert.deepEqual(JSON.parse(r.stdout), { file: "README.md", changed: false, committed: false, branch: null });
  const s = editorStub("new", `fs.writeFileSync(file, "Edited in editor.\\n");`);
  r = await cliWithEnv(repo, s.env, ["brief", "--edit"]);
  assert.equal(r.code, 0);
  assert.equal(fs.readFileSync(s.received, "utf8").trim(), before);
  assert.equal(subject(repo), "tumwater(operator): Edit brief");
  assert.match((await cli(repo, "brief")).stdout, /Edited in editor\./);
});

test("brief --edit --json reports a changed edit with changed and committed", async () => {
  const repo = await initializedRepo();
  const s = editorStub("jsonedit", `fs.writeFileSync(file, "Json-edited brief.\\n");`);
  const r = await cliWithEnv(repo, s.env, ["brief", "--edit", "--json"]);
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), { file: "README.md", changed: true, committed: true, branch: "main" });
  assertClean(repo);
});

test("brief on a ready repo with no prompt block fails with the init hint", async () => {
  const repo = await initializedRepo();
  const readme = fs.readFileSync(path.join(repo, "README.md"), "utf8");
  const start = readme.indexOf(PROMPT_START);
  const end = readme.indexOf(PROMPT_END);
  assert.ok(start >= 0 && end > start, "the template carries a managed prompt block");
  // Strip the whole managed block so no candidate file carries a well-formed one: readBrief
  // then reports null and cmdBrief must say to run init — the gate (tumwater.json, commits)
  // still passes, so this is the no-brief branch, not the not-initialized one.
  fs.writeFileSync(path.join(repo, "README.md"), readme.slice(0, start) + readme.slice(end + PROMPT_END.length));
  sh(repo, "git", "add", "README.md");
  sh(repo, "git", "commit", "-q", "-m", "drop the brief block");
  const r = await cli(repo, "brief");
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /no project brief with a prompt block found/);
});

test("brief --edit refuses an empty buffer, a failing editor, no editor, and --file", async () => {
  const repo = await initializedRepo();
  const readme = fs.readFileSync(path.join(repo, "README.md"), "utf8");
  let r = await cliWithEnv(repo, editorStub("empty", `fs.writeFileSync(file, "");`).env, ["brief", "--edit"]);
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /the new brief is empty/);
  r = await cliWithEnv(repo, editorStub("bad", "process.exit(1);").env, ["brief", "--edit"]);
  assert.match(r.stderr, /editor exited with status 1; nothing changed/);
  r = await cliWithEnv(repo, { VISUAL: "", EDITOR: "" }, ["brief", "--edit"]);
  assert.match(r.stderr, /no editor: set \$VISUAL or \$EDITOR, or pass --file <path>/);
  r = await cliWithEnv(repo, editorStub("nf", "").env, ["brief", "--edit", "--file", "x"]);
  assert.match(r.stderr, /pass --edit or --file, not both/);
  assert.equal(fs.readFileSync(path.join(repo, "README.md"), "utf8"), readme);
});

test("brief prints the file, the usage line, and the prompt", async () => {
  const repo = await initializedRepo();
  const file = promptFile("Build a better thing.\n");
  const r = await cli(repo, "brief", "--file", file);
  assert.equal(r.code, 0);
  const shown = await cli(repo, "brief");
  assert.equal(shown.code, 0);
  assert.equal(shown.stdout, `README.md\nbrief: 21 of 4096 chars\nBuild a better thing.\n`);
});

test("brief prints the usage line for a prompt with a non-ASCII char and astral emoji", async () => {
  const repo = await initializedRepo();
  await cli(repo, "brief", "--file", promptFile("é\n"));
  let shown = await cli(repo, "brief");
  assert.match(shown.stdout, /brief: 1 of 4096 chars/);
  await cli(repo, "brief", "--file", promptFile("😀\n"));
  shown = await cli(repo, "brief");
  assert.match(shown.stdout, /brief: 2 of 4096 chars/);
});

test("brief --file prints the prose updated line naming the committed file", async () => {
  const repo = await initializedRepo();
  const r = await cli(repo, "brief", "--file", promptFile("Fresh prose.\n"));
  assert.equal(r.code, 0);
  assert.match(r.stdout, /brief updated in README\.md \(committed to main\)\n?$/);
});

test("brief --file on a feature branch names the branch it committed to, not main", async () => {
  const repo = await initializedRepo();
  // A fresh init carries no baseBranch, so the target is whichever branch the primary checkout
  // holds (docs/config.md): the commit lands on the feature branch and main stays put. The
  // confirmation must name that branch instead of claiming main.
  sh(repo, "git", "checkout", "-b", "steering");
  const r = await cli(repo, "brief", "--file", promptFile("Steered from a feature branch.\n"));
  assert.equal(r.code, 0);
  assert.match(r.stdout, /brief updated in README\.md \(committed to steering\)\n?$/);
  assert.doesNotMatch(r.stdout, /committed to main/);
  assert.equal(subject(repo), "tumwater(operator): Edit brief");
  assert.ok(!sh(repo, "git", "show", "main:README.md").includes("Steered from a feature branch."));
  const json = JSON.parse((await cli(repo, "brief", "--file", promptFile("Again from steering.\n"), "--json")).stdout);
  assert.deepEqual(json, { file: "README.md", changed: true, committed: true, branch: "steering" });
});
