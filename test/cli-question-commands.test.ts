import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnLockHolder, stopChild } from "./helpers/child-process.js";
import { execFileSync, spawnSync } from "node:child_process";
import { answerQuestion, sayAnswered } from "../src/cli/cli-question-commands.js";
import { tryAnswerQuestion, openQuestionList, questionListPayload, answeredQuestionList, answeredQuestionAt, answeredQuestionPayload, answeredQuestionSummaries } from "../src/backlog/backlog-question-answer.js";
import { openQuestionEntries } from "../src/backlog/backlog.js";
import { writeTextAtomic } from "../src/files/files.js";
import { primaryWorktreeLockPath } from "../src/paths.js";
import { initProject } from "../src/init/init.js";
import { CLI, cli } from "./helpers/cli-harness.js";
import { makeRepo, tmpdir } from "./fixtures/repo-fixtures.js";
import { attempt } from "./helpers/exit-capture.js";
import { dateOf } from "./helpers/oracles.js";

/** The QUESTIONS.md core's tests: list numbering, the answer move (one block, verbatim, with the
 * dated operator paragraph), the out-of-range error wording, the --json payloads, and the
 * missing-file degradation — exercised in-process against a seeded QUESTIONS.md in a temp
 * project root. The core reads/writes QUESTIONS.md
 * (src/backlog/backlog-question-answer.ts) and the CLI
 * jacket that maps refusals to exit-1 `fail` (src/cli/cli-question-commands.ts) both feature here.
 * cmdQuestion's paths only read or write QUESTIONS.md, so attempt's in-process exit capture is
 * safe for them (see test/helpers/exit-capture.ts's scope limit). */
const SKELETON = `# Questions

Open questions loops have posted for a human decision — each with context, the options, and the
loop's recommendation. Answer by moving an entry to ## Answered with your decision (or tell the
director). Loops never block on their own questions; they check here at the start of each run.

## Open

_None yet._

## Answered
`;

function seed(root: string, text: string): string {
  const file = path.join(root, "QUESTIONS.md");
  writeTextAtomic(file, text);
  return file;
}

function twoQuestionFile(): string {
  return `# Questions

## Open

### First: which renderer? (asked by director 2026-10-01)

The user reported flicker. Options and a recommendation follow.

- **Option A (recommended):** fix in place.
- **Option B:** adopt a framework.

### Second: which backend? (asked by bugfix 2026-10-03)

Any OpenAI-compatible model works.

## Answered
`;
}

test("the list numbers open questions 1..N in file order with an ellipsized body line", () => {
  const root = tmpdir();
  seed(root, twoQuestionFile());
  const rendered = openQuestionList(root);
  const lines = rendered.split("\n");
  assert.equal(lines.length, 2);
  // A dated heading carries its wait-age suffix — ` · since <stamp> (<n>d)` — between the
  // title and its body preview; the exact day count drifts with the run date, so it is matched
  // loosely while the stamp and the body preview stay pinned.
  assert.match(lines[0]!, /^1\. First: which renderer\? \(asked by director 2026-10-01\) · since 2026-10-01 \(\d+d\) — The user reported flicker/);
  assert.match(lines[1]!, /^2\. Second: which backend\? \(asked by bugfix 2026-10-03\) · since 2026-10-03 \(\d+d\) — Any OpenAI-compatible model works\.$/);
});

test("a file with no open questions renders the empty line, not an error", () => {
  const root = tmpdir();
  seed(root, SKELETON);
  assert.equal(openQuestionList(root), "no open questions");
});

test("a missing QUESTIONS.md degrades to the empty list", () => {
  const root = tmpdir();
  assert.equal(openQuestionList(root), "no open questions");
  assert.deepEqual(questionListPayload(root), { questions: [] });
});

test("the --json payload numbers entries with verbatim titles and bodies", () => {
  const root = tmpdir();
  seed(root, twoQuestionFile());
  const payload = questionListPayload(root);
  assert.deepEqual(
    payload.questions.map((q) => [q.position, q.title]),
    [
      [1, "First: which renderer? (asked by director 2026-10-01)"],
      [2, "Second: which backend? (asked by bugfix 2026-10-03)"],
    ],
  );
  assert.match(payload.questions[0]!.body, /Option A \(recommended\)/);
});

test("answering question 1 moves only its block to ## Answered with the dated decision", () => {
  const root = tmpdir();
  const file = seed(root, twoQuestionFile());
  const { title } = answerQuestion(root, 1, "use ink");
  assert.equal(title, "First: which renderer? (asked by director 2026-10-01)");
  const md = read(file);
  // The Open section holds exactly the second question, renumbered 1 by the readers.
  assert.deepEqual(openQuestionEntries(root).map((q) => q.title), ["Second: which backend? (asked by bugfix 2026-10-03)"]);
  // The moved block is verbatim, in ## Answered, followed by the dated operator paragraph.
  assert.ok(md.includes("## Answered\n\n### First: which renderer? (asked by director 2026-10-01)"));
  const today = new Date();
  const stamp = dateOf(today);
  assert.ok(md.includes(`**Answered ${stamp} by the user:** use ink`));
  // The decision is the last content in the Answered section.
  assert.ok(md.trimEnd().endsWith(`**Answered ${stamp} by the user:** use ink`));
  // The first question's body travelled with its heading, intact.
  assert.ok(md.includes("- **Option A (recommended):** fix in place."));
  // The Open section did not leak its old position numbering or a stray placeholder.
  assert.ok(!md.includes("_None._"));
});

test("a multi-line decision folds to one line, so no line of it can start a new section", () => {
  const root = tmpdir();
  const file = seed(root, twoQuestionFile());
  const sectionsBefore = read(file).split("\n").filter((l) => l.startsWith("## ")).length;
  answerQuestion(root, 1, "use ink\n## phantom section\n### decoy entry");
  const md = read(file);
  // The file's `## ` sections are exactly what went in — no phantom section grew out of the
  // decision, and no `### ` line of the decision became an entry any reader would number.
  const sectionsAfter = md.split("\n").filter((l) => l.startsWith("## ")).length;
  assert.equal(sectionsAfter, sectionsBefore);
  assert.ok(!md.split("\n").some((l) => l.startsWith("## phantom section")));
  assert.ok(!md.split("\n").some((l) => l.startsWith("### decoy entry")));
  // A plain multi-line decision cannot split the stamp paragraph across lines either.
  answerQuestion(root, 1, "answer line one\nanswer line two");
  const md2 = read(file);
  const stamps = md2.split("\n").filter((l) => l.startsWith("**Answered "));
  assert.equal(stamps.length, 2);
  assert.ok(stamps[1]!.includes("answer line one") && stamps[1]!.includes("answer line two"));
});

test("answering the last question restores the skeleton's _None yet._ placeholder, not other text", () => {
  const root = tmpdir();
  seed(root, twoQuestionFile());
  answerQuestion(root, 1, "use ink");
  answerQuestion(root, 1, "any OpenAI-compatible one");
  const md = read(path.join(root, "QUESTIONS.md"));
  assert.ok(md.includes("## Open\n\n_None yet._"));
  assert.ok(!md.includes("_None._"));
  assert.deepEqual(openQuestionEntries(root), []);
});

test("answering the last question keeps the blank line between the restored placeholder and the next heading", () => {
  const root = tmpdir();
  seed(root, twoQuestionFile());
  answerQuestion(root, 1, "use ink");
  answerQuestion(root, 1, "any OpenAI-compatible one");
  const md = read(path.join(root, "QUESTIONS.md"));
  // The placeholder is its own paragraph: `## Answered` follows a blank line, not the text.
  assert.ok(md.includes("_None yet._\n\n## Answered"), md);
});

test("an out-of-range position fails with the prompt --cancel wording and exit 1", () => {
  const root = tmpdir();
  seed(root, twoQuestionFile());
  const o = attempt(() => answerQuestion(root, 9, "x"));
  if (!o.exited) assert.fail("expected process.exit, but the call returned");
  assert.equal(o.code, 1);
  assert.match(o.stderr, /^tumwater: no question at position 9 \(2 open\) — valid: 1-2\n$/);
});

test("answering in a file with no ## Answered section grows one at the end", () => {
  const root = tmpdir();
  seed(root, `# Questions\n\n## Open\n\n### Only: ship it? (asked by feature 2026-10-04)\n\nYes or no.\n`);
  answerQuestion(root, 1, "ship it");
  const md = read(path.join(root, "QUESTIONS.md"));
  assert.ok(md.includes("## Answered\n\n### Only: ship it? (asked by feature 2026-10-04)"));
  assert.ok(md.includes("Yes or no."));
  assert.ok(md.includes("by the user:** ship it"));
  assert.deepEqual(openQuestionEntries(root), []);
});

test("answering strips the Answered section's _None yet._ placeholder when an entry lands there", () => {
  // A first answer left the skeleton's placeholder above the real entry, so ## Answered
  // claimed to be empty while holding an answered question.
  const root = tmpdir();
  seed(root, "# Questions\n\n## Open\n\n### Which database?\n\nsqlite or postgres\n\n## Answered\n\n_None yet._\n");
  answerQuestion(root, 1, "sqlite");
  const md = read(path.join(root, "QUESTIONS.md"));
  assert.ok(md.includes("### Which database?\n\nsqlite or postgres\n\n**Answered"), md);
  assert.ok(!md.includes("## Answered\n\n_None yet._"), md);
  assert.ok(md.includes("## Open\n\n_None yet._"), md);
});

test("answering keeps a quoted _None yet._ inside an Answered fence", () => {
  const root = tmpdir();
  seed(root, "# Questions\n\n## Open\n\n### Which database?\n\nsqlite or postgres\n\n## Answered\n\nnotes:\n\n```\n_None yet._\n```\n");
  answerQuestion(root, 1, "sqlite");
  const md = read(path.join(root, "QUESTIONS.md"));
  assert.ok(md.includes("### Which database?\n\nsqlite or postgres\n\n**Answered"), md);
  assert.ok(md.includes("```\n_None yet._\n```"), md);
});

test("answering works when a fence after ## Answered runs unclosed to EOF", () => {
  // scanQuestions walks the file twice with one tracker; a tracker left inside an unclosed
  // fence at EOF made the second walk quote every Open heading, so the list showed the
  // question while `answer` refused it with "0 open".
  const root = tmpdir();
  seed(root, '# Questions\n\n## Open\n\n### Which database?\n\nsqlite or postgres\n\n## Answered\n\n_None yet._\n\nfenced tail:\n\n```\nnever closed\n');
  assert.match(openQuestionList(root), /^1\. Which database\?/);
  const { title } = answerQuestion(root, 1, "sqlite");
  assert.equal(title, "Which database?");
  const md = read(path.join(root, "QUESTIONS.md"));
  assert.ok(md.includes("### Which database?\n\nsqlite or postgres\n\n**Answered"));
  assert.ok(md.includes("## Open\n\n_None yet._"));
  assert.ok(md.includes("```\nnever closed"));
});

test("sayAnswered renders the prose confirmation or the answer-result JSON", async () => {
  const prose = attempt(() => sayAnswered(2, "Second: which backend?", false, "openai", true)).stdout.trimEnd();
  assert.equal(prose, "answered question 2: Second: which backend? — moved to ## Answered");
  const json = attempt(() => sayAnswered(2, "Second: which backend?", true, "openai", true)).stdout.trimEnd();
  assert.deepEqual(JSON.parse(json), { answered: 2, question: "Second: which backend?", decision: "openai" });
});

test("answering lands the block at the end of ## Answered when another section follows it", () => {
  // ## Answered is not always the file's last section: the moved block must go before the
  // next ## heading, and a _None yet._ scan that walks past ## Answered must stop there —
  // a placeholder belonging to the later section is another section's, not one to strip.
  const root = tmpdir();
  const file = seed(
    root,
    `# Questions

## Open

### Which renderer?

fix in place

## Answered

_None yet._

## Archive

_None yet._
`,
  );
  const { title } = answerQuestion(root, 1, "use ink");
  assert.equal(title, "Which renderer?");
  const md = read(file);
  // The answered question sits at the end of ## Answered, before ## Archive.
  assert.ok(md.includes("## Answered\n\n### Which renderer?\n\nfix in place\n\n**Answered"), md);
  assert.ok(md.includes("by the user:** use ink\n\n## Archive"), md);
  // The later section is untouched, placeholder included.
  assert.ok(md.includes("## Archive\n\n_None yet._\n"), md);
  assert.deepEqual(openQuestionEntries(root).map((q) => q.title), []);
});

test("answering a missing QUESTIONS.md fails with the (0 open) wording", () => {
  const root = tmpdir();
  const o = attempt(() => answerQuestion(root, 1, "x"));
  if (!o.exited) assert.fail("expected process.exit, but the call returned");
  assert.equal(o.code, 1);
  assert.match(o.stderr, /^tumwater: no question at position 1 \(0 open\)\n$/);
});

test("an open entry with no body lists without a body suffix", () => {
  const root = tmpdir();
  seed(root, "# Questions\n\n## Open\n\n### Which database?\n\n## Answered\n");
  assert.equal(openQuestionList(root), "1. Which database?");
  assert.deepEqual(questionListPayload(root).questions[0]!.body, "");
});

// --- helpers -------------------------------------------------------------

test("an intermediate ## section between Open and Answered survives an answer untouched", () => {
  // sectionLines (the --list reader) ends ## Open at the next ## heading of any title;
  // scanQuestions must use the same boundary, or one answer moves another section's
  // entries (and its heading) into ## Answered and out of the file.
  const root = tmpdir();
  const file = seed(
    root,
    `# Questions

## Open

### Which color?
blue or red

## Notes

internal notes live here

### decoy heading in notes

## Answered

_None yet._
`,
  );
  const { title } = answerQuestion(root, 1, "blue");
  assert.equal(title, "Which color?");
  const md = read(file);
  // The Notes section keeps its heading, body, and decoy entry, exactly where they were.
  assert.ok(md.includes("## Notes\n\ninternal notes live here\n\n### decoy heading in notes"), md);
  assert.deepEqual(openQuestionEntries(root).map((q) => q.title), []);
  // The emptied Open section regains its placeholder.
  assert.ok(md.includes("## Open\n\n_None yet._\n\n## Notes"), md);
  // The answered block carries only the question, not the Notes content.
  const answered = md.slice(md.indexOf("## Answered"));
  assert.ok(!answered.includes("decoy"), answered);
  assert.ok(answered.includes("### Which color?\nblue or red"), answered);
});

test("answering refuses when a fence inside ## Open runs unclosed to EOF", () => {
  // An unclosed fence in Open (CommonMark: runs to EOF) makes every reader quote the rest of
  // the file as that entry's body — the real ## Answered heading reads as quoted content, so
  // the answer move would corrupt the file. The chosen invariant: answer refuses on a
  // fence-degraded Open read instead of moving anything (BUGS.md, found 2026-10-04).
  const root = tmpdir();
  seed(root, '# Questions\n\n## Open\n\n### Question A\n\nbody\n\n```\nunclosed fence\n\n## Answered\n\n### Question B\n');
  // The list still numbers the entry the degraded read sees; answer is the surface that acts.
  assert.match(openQuestionList(root), /^1\. Question A/);
  const err = attempt(() => answerQuestion(root, 1, "yes"));
  assert.match(err.stderr, /unclosed code fence/, err.stderr);
  // Nothing moved: the file is byte-identical to the seeded one.
  const md = read(path.join(root, "QUESTIONS.md"));
  assert.ok(md.includes("```\nunclosed fence\n\n## Answered\n\n### Question B"), md);
  assert.ok(!md.includes("**Answered"), md);
});

test("answering refuses when an entry-body fence is unclosed before a populated ## Answered", () => {
  // The bug's own repro shape: the open entry's body ends with an unclosed fence, so the
  // populated ## Answered section reads as quoted content of the still-open entry — the old
  // answer moved the whole tail (original Answered content inside the fence) and grew a
  // second ## Answered at the file's end, leaving the question listed as open.
  const root = tmpdir();
  seed(root, '# Questions\n\n## Open\n\n### Which renderer?\n\nfix in place\n\n```md\ntemplate never closed\n\n## Answered\n\n### Earlier decision\n\nuse sqlite\n');
  assert.match(openQuestionList(root), /^1\. Which renderer?/);
  const err = attempt(() => answerQuestion(root, 1, "done"));
  assert.match(err.stderr, /unclosed code fence/, err.stderr);
  const md = read(path.join(root, "QUESTIONS.md"));
  assert.ok(md.includes("```md\ntemplate never closed"), md);
  assert.ok(md.includes("use sqlite"), md);
  assert.ok(!md.includes("**Answered"), md);
});

test("answering still works when a fence inside ## Open is closed before the section ends", () => {
  // A well-formed quoted fence must not trip the refusal: the fence closes inside the entry,
  // so the Open read is not degraded and the answer proceeds.
  const root = tmpdir();
  seed(root, '# Questions\n\n## Open\n\n### Question A\n\nbody:\n\n```\nquoted\n```\n\n## Answered\n\n_None yet._\n');
  const { title } = answerQuestion(root, 1, "yes");
  assert.equal(title, "Question A");
  const md = read(path.join(root, "QUESTIONS.md"));
  assert.ok(md.includes("## Open\n\n_None yet._"), md);
});

// The same primary-worktree race as `tumwater bug`'s (test/backlog-write.test.ts), for the
// QUESTIONS.md writer: `tumwater questions answer` rewrites the file while a merge
// fast-forwards it in the primary checkout. The child holds the shared lock, snapshots the
// pre-answer file, and writes the stale snapshot back once it has seen the answer (an unlocked
// writer's lands immediately; a locked one waits). The fix makes both live in the file.
test("an answered question cannot be clobbered by a merge that fast-forwards the same file", async () => {
  const root = tmpdir();
  const file = seed(root, '# Questions\n\n## Open\n\n### Question A\n\nbody\n\n## Answered\n\n_None yet._\n');
  const lock = primaryWorktreeLockPath(root);
  const ready = path.join(root, "child-ready");
  const holder = spawnLockHolder({
    lock,
    ready,
    withLock: "withStateLock",
    before: `const snapshot = fs.readFileSync(${JSON.stringify(file)}, "utf8");`,
    until: `fs.readFileSync(${JSON.stringify(file)}, "utf8").includes("**Answered")`,
    after: `fs.writeFileSync(${JSON.stringify(file)}, snapshot);`,
  });
  try {
    await holder.ready;
    answerQuestion(root, 1, "yes");
    await holder.exited;
    assert.ok(
      read(file).includes("**Answered"),
      "the answered question survives the merger's stale write-back",
    );
  } finally {
    await stopChild(holder);
  }
});

function read(file: string): string {
  return fs.readFileSync(file, "utf8");
}

test("tryAnswerQuestion returns missing, moved and fenced as data, leaving the file byte-identical", () => {
  const root = tmpdir();
  const file = seed(root, twoQuestionFile());
  const before = fs.readFileSync(file, "utf8");
  assert.deepEqual(tryAnswerQuestion(root, 9, "x"), { status: "missing", open: 2 });
  assert.deepEqual(tryAnswerQuestion(root, 2, "x", "First: which renderer? (asked by director 2026-10-01)"), {
    status: "moved",
    title: "Second: which backend? (asked by bugfix 2026-10-03)",
  });
  assert.equal(fs.readFileSync(file, "utf8"), before);

  const fencedText = "# Questions\n\n## Open\n\n### Q one\n\n```\nunclosed\n\n## Answered\n";
  const fencedFile = seed(root, fencedText);
  assert.deepEqual(tryAnswerQuestion(root, 1, "x"), { status: "fenced" });
  assert.equal(fs.readFileSync(fencedFile, "utf8"), fencedText);
});

test("tryAnswerQuestion writes the same bytes as answerQuestion, and refuses a title an earlier answer shifted", () => {
  const a = tmpdir();
  const b = tmpdir();
  const fa = seed(a, twoQuestionFile());
  const fb = seed(b, twoQuestionFile());
  answerQuestion(a, 1, "use ink");
  const first = tryAnswerQuestion(b, 1, "use ink", "First: which renderer? (asked by director 2026-10-01)");
  assert.equal(first.status, "answered");
  assert.equal(fs.readFileSync(fb, "utf8"), fs.readFileSync(fa, "utf8"));
  // The second entry is now position 1; a click still naming the first title writes nothing.
  const after = fs.readFileSync(fb, "utf8");
  assert.equal(tryAnswerQuestion(b, 1, "x", "First: which renderer? (asked by director 2026-10-01)").status, "moved");
  assert.equal(fs.readFileSync(fb, "utf8"), after);
});

test("tryAnswerQuestion with keepLines writes the stamp, a blank line, then the decision lines verbatim", () => {
  const root = tmpdir("tw-q-keep-");
  const file = seed(root, twoQuestionFile());
  const text = "- keep A\n- drop B\n\nbecause X";
  const out = tryAnswerQuestion(root, 1, text, undefined, true);
  assert.equal(out.status, "answered");
  if (out.status === "answered") assert.equal(out.decision, text);
  assert.match(fs.readFileSync(file, "utf8"), /\*\*Answered \d{4}-\d{2}-\d{2} by the user:\*\*\n\n- keep A\n- drop B\n\nbecause X\n/);
});

test("a single-line decision with keepLines matches the positional answer byte for byte", () => {
  const a = tmpdir("tw-q-keep1-");
  const b = tmpdir("tw-q-keep2-");
  const fa = seed(a, twoQuestionFile());
  const fb = seed(b, twoQuestionFile());
  tryAnswerQuestion(a, 1, "just this", undefined, true);
  answerQuestion(b, 1, "just this");
  assert.equal(fs.readFileSync(fa, "utf8"), fs.readFileSync(fb, "utf8"));
});

function twelveAnswered(): string {
  let text = "# Questions\n\n## Open\n\n### Still open\n\nbody\n\n## Answered\n\n";
  for (let k = 1; k <= 12; k++) {
    text += `### Q${k}\n\nctx\n\n**Answered 2026-10-${String(k).padStart(2, "0")} by operator:** decision ${k}\n\n`;
  }
  return text;
}

test("answeredQuestionList shows the newest answers first with their answer lines", () => {
  const root = tmpdir();
  seed(root, twelveAnswered());
  const lines = answeredQuestionList(root, 10).split("\n");
  assert.equal(lines[0], "answered questions in QUESTIONS.md, newest first:");
  assert.match(lines[1] as string, /^1\. Q12 — Answered 2026-10-12 by operator: decision 12$/);
  assert.match(lines[10] as string, /^10\. Q3 — Answered 2026-10-03 by operator: decision 3$/);
  assert.equal(lines[11], "(2 older; -n <count> shows more)");
  assert.doesNotMatch(lines.join("\n"), /Still open/);
  assert.doesNotMatch(answeredQuestionList(root, 12), /older/);
  const payload = answeredQuestionPayload(root, 10);
  assert.equal(payload.questions.length, 10);
  assert.equal(payload.older, 2);
  assert.equal(payload.questions[0]?.answeredOn, "2026-10-12");
});

test("answeredQuestionAt returns the Nth newest answered question or null past the end", () => {
  const root = tmpdir();
  seed(root, twelveAnswered());
  const a = answeredQuestionAt(root, 1);
  assert.equal(a?.position, 1);
  assert.equal(a?.title, "Q12");
  assert.equal(a?.answeredOn, "2026-10-12");
  assert.match(a?.body ?? "", /decision 12/);
  assert.equal(answeredQuestionAt(root, 12)?.title, "Q1");
  assert.equal(answeredQuestionAt(root, 13), null);
});

test("answeredQuestionList handles an entry without a stamp and empty sections", () => {
  const root = tmpdir();
  seed(root, "# Q\n\n## Open\n\n_None yet._\n\n## Answered\n\n### Bare\n\njust text\n");
  assert.equal(answeredQuestionList(root, 10), "answered questions in QUESTIONS.md, newest first:\n1. Bare");
  assert.equal(answeredQuestionPayload(root, 10).questions[0]?.answeredOn, null);
  seed(root, "# Q\n\n## Open\n\n_None yet._\n\n## Answered\n\n_None yet._\n");
  assert.equal(answeredQuestionList(root, 10), "no answered questions");
  assert.equal(answeredQuestionList(tmpdir(), 10), "no answered questions");
});

test("a question answered through answerQuestion is listed first", () => {
  const root = tmpdir();
  seed(root, twoQuestionFile());
  answerQuestion(root, 1, "use ink");
  const out = answeredQuestionList(root, 10).split("\n");
  assert.match(out[1] as string, /^1\. First: which renderer\?/);
  assert.match(out[1] as string, /by the user: use ink/);
});

test("answeredQuestionSummaries is the compact newest-first list, with an empty decision when unanswered", () => {
  const root = tmpdir();
  seed(root, "# Questions\n\n## Open\n\n## Answered\n\n### A\n\n**Answered 2026-10-01 by operator:** da\n\n### B\n\n**Answered 2026-10-02 by operator:** db\n\n### C\n\nno answer line\n");
  assert.deepEqual(answeredQuestionSummaries(root, 2), [
    { title: "C", decision: "" },
    { title: "B", decision: "Answered 2026-10-02 by operator: db" },
  ]);
  // A zero count shows nothing, never the whole archive (slice(-0) is slice(0)).
  assert.deepEqual(answeredQuestionSummaries(root, 0), []);
  seed(root, "# Questions\n\n## Open\n\n## Answered\n");
  assert.deepEqual(answeredQuestionSummaries(root, 5), []);
});

/** The --expect-title CLI tests' repo: two open questions, so answering one shifts the other
 * up — the window the seen-title guard closes. These run the spawned CLI (the commit path
 * needs a real checkout), the harness cli-questions-strictness.test.ts uses. */
async function expectTitleRepo(): Promise<string> {
  const repo = makeRepo();
  await initProject(repo, "cli questions expect title");
  fs.writeFileSync(
    path.join(repo, "QUESTIONS.md"),
    "# Questions\n\n## Open\n\n### First: which renderer?\n\nbody one\n\n### Second: which backend?\n\nbody two\n\n## Answered\n\n_None._\n",
  );
  return repo;
}

/** The shared moved refusal, in the CLI's fail wording — the sentence answerRefusalMessage's
 * header names ("both surfaces say the same thing"). */
const MOVED_REFUSAL = 'tumwater: question 1 is now "First: which renderer?" — the list changed while you edited; nothing changed';

test("questions answer --expect-title refuses a moved position with the shared moved sentence, writing and committing nothing", async () => {
  const repo = await expectTitleRepo();
  const file = path.join(repo, "QUESTIONS.md");
  const before = fs.readFileSync(file, "utf8");
  const r = await cli(repo, "questions", "answer", "1", "ship it", "--expect-title", "Second: which backend?");
  assert.equal(r.code, 1);
  assert.equal(r.stderr.trim(), MOVED_REFUSAL);
  assert.equal(fs.readFileSync(file, "utf8"), before, "QUESTIONS.md byte-identical");
  const log = execFileSync("git", ["log", "--format=%s"], { cwd: repo, encoding: "utf8" });
  assert.doesNotMatch(log, /Answer question/, "no operator commit landed");
});

test("questions answer --expect-title with the matching title answers question 1, committed as tumwater(operator): Answer question: <title>", async () => {
  const repo = await expectTitleRepo();
  const r = await cli(repo, "questions", "answer", "1", "ship it", "--expect-title", "First: which renderer?");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /answered question 1: First: which renderer\? — moved to ## Answered/);
  const md = fs.readFileSync(path.join(repo, "QUESTIONS.md"), "utf8");
  assert.match(md, /\*\*Answered \d{4}-\d{2}-\d{2} by the user:\*\* ship it/);
  const log = execFileSync("git", ["log", "--format=%s", "-1"], { cwd: repo, encoding: "utf8" });
  assert.match(log, /Answer question: First: which renderer\?/);
});

test("questions answer --file carries the same two --expect-title arms", async () => {
  const repo = await expectTitleRepo();
  const file = path.join(repo, "QUESTIONS.md");
  const ans = path.join(repo, "ans.md");
  fs.writeFileSync(ans, "ship it\nwith lines kept\n");
  const before = fs.readFileSync(file, "utf8");
  const mismatch = await cli(repo, "questions", "answer", "1", "--file", ans, "--expect-title", "Second: which backend?");
  assert.equal(mismatch.code, 1);
  assert.equal(mismatch.stderr.trim(), MOVED_REFUSAL);
  assert.equal(fs.readFileSync(file, "utf8"), before, "QUESTIONS.md byte-identical");
  const match = await cli(repo, "questions", "answer", "1", "--file", ans, "--expect-title", "First: which renderer?");
  assert.equal(match.code, 0, match.stderr);
  const md = fs.readFileSync(file, "utf8");
  assert.match(md, /by the user:\*\*\n\nship it\nwith lines kept/);
});

test("questions answer's lone - stdin form carries the same two --expect-title arms", async () => {
  const repo = await expectTitleRepo();
  const file = path.join(repo, "QUESTIONS.md");
  const before = fs.readFileSync(file, "utf8");
  const spawn = (title: string) =>
    spawnSync(process.execPath, [CLI, "questions", "answer", "1", "-", "--expect-title", title], { cwd: repo, input: "ship it\nwith lines kept\n", encoding: "utf8" });
  const mismatch = spawn("Second: which backend?");
  assert.equal(mismatch.status, 1);
  assert.equal(mismatch.stderr.trim(), MOVED_REFUSAL);
  assert.equal(fs.readFileSync(file, "utf8"), before, "QUESTIONS.md byte-identical");
  const match = spawn("First: which renderer?");
  assert.equal(match.status, 0, match.stderr);
  assert.match(fs.readFileSync(file, "utf8"), /by the user:\*\*\n\nship it\nwith lines kept/);
});
