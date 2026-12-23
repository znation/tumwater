import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { HELP, HIDDEN_COMMAND_ALIASES, helpStanzas, helpTopic, helpTopicForArgs, suggestCommand } from "../src/cli/cli-help.js";
import { DISPATCHED_COMMAND_TOKENS } from "../src/cli.js";
import { initJson } from "../src/cli/cli-init.js";
import { answeredQuestionAt, answeredQuestionPayload, openQuestionAt, questionListPayload } from "../src/backlog/backlog-question-answer.js";
import { writeTextAtomic } from "../src/files/files.js";
import { oneLine } from "./helpers/oracles.js";
import { assertFieldListDrift } from "./helpers/field-list-drift.js";
import { BOOTSTRAP_PLANS, type InitResult } from "../src/init/init.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";

/** Every command the full help lists — the set a `tumwater help <command>` topic must cover. */
const ALL_COMMANDS = [
  "init",
  "start",
  "gui",
  "acp",
  "paseo",
  "status",
  "report",
  "doctor",
  "config",
  "logs",
  "notify",
  "history",
  "diff",
  "reviews",
  "backlog",
  "quarantine",
  "issues",
  "salvage",
  "archive",
  "bug",
  "plan",
  "principles",
  "questions",
  "brief",
  "role",
  "prompt",
  "reset-counters",
  "wake",
  "abort",
  "pause",
  "resume",
  "reclaim",
  "restart",
  "retire",
  "revert",
  "land",
  "stop",
  "guide",
  "completion",
  "help",
  "version",
] as const;

test("every command listed in the full help resolves to a topic", () => {
  for (const command of ALL_COMMANDS) {
    const topic = helpTopic(command);
    assert.ok(topic !== null, `no help topic for ${command}`);
    assert.match(topic, new RegExp(`^  tumwater ${command}`), `${command} topic starts at its usage line`);
  }
});

// The list above is the independent oracle; this keeps it in sync with HELP so a command added
// to the usage block without a list entry fails here instead of silently going unguarded.
test("ALL_COMMANDS names exactly the commands the full help lists", () => {
  const listed = [...new Set(helpStanzas().map((s) => s.command))].sort();
  assert.deepEqual([...ALL_COMMANDS].sort(), listed);
});

// The dispatcher's table and the help listing must name the same commands: shell completion
// and docs/cli.md derive from the help, so a table row without a help stanza is a command that
// works but is undiscoverable (no help topic, no completion, no docs row), and a help stanza
// without a table row fails when typed.
test("every command the dispatcher routes is listed in the help or a hidden alias, and every listed command routes", () => {
  const dispatched = new Set(DISPATCHED_COMMAND_TOKENS);
  const flagTokens = DISPATCHED_COMMAND_TOKENS.filter((t) => t.startsWith("-")).sort();
  assert.deepEqual(flagTokens, ["--help", "--version", "-h", "-v"]);
  const listed = [...new Set(helpStanzas(HELP).map((s) => s.command))];
  const undiscoverable = DISPATCHED_COMMAND_TOKENS.filter(
    (t) => !t.startsWith("-") && !listed.includes(t) && !Object.hasOwn(HIDDEN_COMMAND_ALIASES, t),
  );
  assert.deepEqual(undiscoverable, []);
  const undispatchable = listed.filter((c) => !dispatched.has(c));
  assert.deepEqual(undispatchable, []);
  for (const alias of Object.keys(HIDDEN_COMMAND_ALIASES))
    assert.ok(dispatched.has(alias), `the hidden alias ${alias} does not dispatch`);
});

test("helpStanzas keeps each stanza's description continuations and nothing else", () => {
  const stanzas = helpStanzas();
  const gui = stanzas.filter((s) => s.command === "gui");
  assert.equal(gui.length, 1);
  assert.match(gui[0]!.text, /The dashboard in the browser/); // continuation attached
  assert.doesNotMatch(gui[0]!.text, /One-shot status table/); // neighbor stanza does not bleed in
  assert.doesNotMatch(gui[0]!.text, /persistent worktree/); // closing paragraph is not a stanza
});

test("multi-form commands yield every usage form in their topic", () => {
  const report = helpTopic("report")!;
  assert.match(report, /report \[--days N\]/);
  assert.match(report, /report --failures \[--days N\] \[--since <duration>\] \[--role <id>\[,<id>\.\.\.\]\] \[--json\]/);
  assert.match(report, /report --failures --since <duration> \[--until <duration>\] \[--role <id>\[,<id>\.\.\.\]\] \[--json\]/);
  const prompt = helpTopic("prompt")!;
  assert.match(prompt, /prompt <text\.\.\.>/);
  assert.match(prompt, /prompt --list/);
  assert.match(prompt, /prompt --cancel <n>/);
  assert.match(prompt, /prompt --edit <n> --file <path>/);
  assert.match(prompt, /prompt --bottom <n>/);
  assert.match(prompt, /prompt --edit <n> <text\.\.\.> \[--expect-id <id>\] \[--attach <path>\] \[--at <duration>\]/);
  assert.match(prompt, /prompt --edit <n> --file <path> \[--expect-id <id>\] \[--attach <path>\] \[--at <duration>\]/);
  assert.match(prompt, /prompt --edit <n> \[--expect-id <id>\] \[--attach <path>\] \[--at <duration>\]/);
  // The usage-line sweep: every prompt mode that accepts --role or --json names them on its
  // usage line — the parser takes --role in every mode (PromptArgs) and --json in every mode,
  // and each stanza's prose documents them, so the usage line must not hide them.
  assert.match(prompt, /prompt --show <n> \[--role <id>\] \[--json\]/);
  assert.match(prompt, /prompt --cancel <n> \[--expect-id <id>\] \[--role <id>\] \[--json\]/);
  assert.match(prompt, /prompt --top <n> \[--expect-id <id>\] \[--role <id>\] \[--json\]/);
  assert.match(prompt, /prompt --bottom <n> \[--expect-id <id>\] \[--role <id>\] \[--json\]/);
  assert.match(prompt, /prompt --edit <n> <text\.\.\.> \[--expect-id <id>\] \[--attach <path>\] \[--at <duration>\] \[--role <id>\] \[--json\]/);
  assert.match(prompt, /prompt --edit <n> --file <path> \[--expect-id <id>\] \[--attach <path>\] \[--at <duration>\] \[--role <id>\] \[--json\]/);
  assert.match(prompt, /prompt --edit <n> \[--expect-id <id>\] \[--attach <path>\] \[--at <duration>\] \[--role <id>\] \[--json\]/);
  // The same sweep's two other findings: init names its whole flag vocabulary and start names
  // the dashboard flags --gui forwards, so neither usage line hides a flag its prose documents.
  const init = helpTopic("init")!;
  assert.match(init, /tumwater init <prompt\.\.\.> \[--file <path>\] \[--adopt\] \[--branch <name>\] \[--template <id>\] \[--list-templates\] \[--dry-run\] \[--json\]/);
  const start = helpTopic("start")!;
  assert.match(start, /\[--gui \[--port <n>\] \[--all-interfaces\] \[--token <secret>\]\]/);
  // logs accepts -f and its --follow alias (cli.ts's [-f, --follow] spec), so both usage
  // forms name both spellings.
  const logs = helpTopic("logs")!;
  assert.match(logs, /logs \[-f\/--follow\]/);
  assert.match(logs, /logs --transcript <id> \[-f\/--follow\]/);
  assert.match(logs, /\[--result <class>\[,<class>\.\.\.\]\]/);
  assert.match(helpTopic("notify")!, /^  tumwater notify --test \[--json\]/);
});

test("helpTopic returns null for an unknown command", () => {
  assert.equal(helpTopic("statu"), null);
  assert.equal(helpTopic("--json"), null);
});

test("suggestCommand names a listed command within two edits", () => {
  // One-edit typos and case differences suggest; everything else stays silent.
  assert.equal(suggestCommand("statis"), "status");
  assert.equal(suggestCommand("LOGS"), "logs");
  assert.equal(suggestCommand("repot"), "report");
  // Far from every command: no hint rather than a wrong one.
  assert.equal(suggestCommand("frobnicate"), null);
  assert.equal(suggestCommand(""), null);
  // The candidates come from the help text, not a second hand-kept list.
  assert.equal(suggestCommand("statis", HELP.replace(/status/g, "stetos")), "stetos");
});

test("topics end with the pointer back to the full list", () => {
  assert.match(helpTopic("gui")!, /See `tumwater help` for the full command list\./);
});

test("HELP still lists the per-command help form itself", () => {
  assert.match(HELP, /tumwater help \[<command>\]/);
});

// Operator steering part 5/5: help's first line describes a team you steer, and still names
// the four backends.
test("help's first line describes a team you steer and names every backend", () => {
  assert.match(HELP, /^tumwater — a development team you steer, running on /);
  for (const backend of ["pi", "Claude Code", "OpenCode", "Codex"]) {
    assert.ok(HELP.split("\n")[0]!.includes(backend), `first line names ${backend}`);
  }
  assert.doesNotMatch(HELP.split("\n")[0]!, /autonomous/, "the first line makes no hands-off claim");
});

// reset-counters deliberately keeps the daily budget window (dayStamp/dayCostUsd) so the
// daily spend cap cannot be reset past — the help must not promise it zeroes today's spend.
test("reset-counters help says what is zeroed and that today's budget spend is kept", () => {
  const topic = helpTopic("reset-counters")!;
  assert.match(topic, /Zero lifetime runs\/commits\/tokens\/cost/);
  assert.match(topic, /today's budget spend is kept/);
  // The old overpromise must not come back.
  assert.doesNotMatch(topic, /Zero runs\/commits\/tokens\/cost/);
  // The --json form is documented in the synopsis and its acknowledgement object.
  assert.match(topic, /tumwater reset-counters \[--role <id>\[,<id>\.\.\.\]\] \[--json\]/);
  assert.match(topic, /status:"reset"/);
});

// reclaim's --json works on the real pass too, so the synopsis takes the flag and names the
// three statuses a script can branch on, not only the dry-run candidate list.
test("reclaim help shows [--dry-run] [--json] and the three acknowledgement statuses", () => {
  const topic = helpTopic("reclaim")!;
  assert.match(topic, /tumwater reclaim \[--dry-run\] \[--json\]/);
  assert.match(topic, /"requested"/);
  assert.match(topic, /"reclaimed"/);
  assert.match(topic, /"nothing_to_reclaim"/);
});

// The retire synopsis must name every flag the command accepts, not only --role, and its body
// must name the two payload shapes a script reads (--json on a dry run and on a real removal).
test("retire help shows the full synopsis and the --json payload shapes", () => {
  const topic = helpTopic("retire")!;
  const firstLine = topic.split("\n")[0] ?? "";
  assert.equal(firstLine.trim(), "tumwater retire --role <id> [--force] [--dry-run] [--json]");
  assert.match(topic, /wouldRemove/);
  assert.match(topic, /\{role, removed, skipped\}/);
});

test("reviews help names the kept-finding bracket and --accept --json payload", () => {
  const topic = helpTopic("reviews")!;
  assert.match(topic, /accepted: \{role, commit,\s*summary\}/);
  assert.match(topic, /\[reviewer's finding — <first finding> \(\+N\s*more\)\]/);
});

test("reviews help lists the five --status states and the kept-finding grep field", () => {
  const topic = oneLine(helpTopic("reviews")!);
  assert.match(
    topic,
    /--status keeps only the entries in the listed states \(waiting, failing, reviewing, rejected, fixed;/,
  );
  assert.match(topic, /fixed means its repair already merged on main — the terminal record/);
  assert.match(topic, /a rejection reason, a kept finding or the last failure contains the text/);
});

test("questions help names askedBy in each of its four --json field lists", () => {
  const topic = oneLine(helpTopic("questions")!);
  assert.match(topic, /--json prints the \{questions\} array — position, title, body, askedBy — as data/);
  assert.match(topic, /older\}, each with position, title, body, askedBy, answeredOn/);
  assert.match(topic, /prints \{position, title, body, askedBy, answeredOn\}/);
  assert.match(topic, /prints \{position, title, body, askedBy, since, ageDays\}/);
});

test("quarantine help names the --release --json payload", () => {
  const topic = helpTopic("quarantine")!;
  assert.match(topic, /released: \{position, test\}/);
});

/** A stub init result for the keys-only shape check (the same stub docs-cli-start.test.ts uses).
 * The field values do not matter; only that initJson's ack object carries exactly the fields the
 * help topic enumerates. */
function stubInitResult(): InitResult {
  return {
    created: ["tumwater.json"],
    leftAlone: [],
    committedFiles: [],
    committed: false,
    repoInitialized: true,
    branch: "main",
    adopted: false,
    readmeExists: false,
    wasRepo: false,
    dryRun: false,
    template: "blank",
    bootstrap: BOOTSTRAP_PLANS,
  };
}

// The init topic enumerates the --json acknowledgement fields, and the list must equal initJson's
// keys — the same contract docs-cli-start.test.ts pins on the docs/cli.md side. A field added to
// the ack object without the help list leaves a script author reading `tumwater help init` never
// learning it exists (BUGS.md 2026-12-13: committedFiles was missing from the help while
// docs/cli.md named it).
test("init help enumerates exactly the fields initJson's ack object carries", () => {
  const topic = helpTopic("init")!;
  const match = /one acknowledgement object — (.+?) — in place of the prose report/.exec(oneLine(topic));
  assert.ok(
    match,
    "the init topic no longer describes `one acknowledgement object — … — in place of the prose report`",
  );
  const helpFields = match[1]!
    .split(",")
    .map((item) => item.trim().split(/\s+/)[0]!)
    .filter((word) => word.length > 0);
  const codeFields = Object.keys(initJson(stubInitResult()));
  assertFieldListDrift("help init's ack", "initJson's keys", helpFields, codeFields);
});

// The questions topic's four --json field lists and the payload builders behind them drifted
// apart twice: init's ack list omitted committedFiles (BUGS.md 2026-12-13), and all four
// questions lists omitted askedBy while every payload carried it (fixed 2026-12-14). The
// askedBy pin above keeps the four sentences' wording; this check pins the correspondence
// the way the init check does — each parsed list deepEqual the builder's actual row keys,
// in the builder's insertion order — so a field added to a payload without its help list
// fails here instead of shipping silent. The fixture's dated entry sits at position 2
// behind an undated one, so a check reading position 1 where the --show comparison needs
// the dated row fails on the missing since/ageDays keys rather than passing on a wrong row.

/** One undated open question (position 1), one dated open question (position 2 — the only
 * open row shape carrying since/ageDays, read from the heading's asked-by stamp), and one
 * answered entry whose body carries the `**Answered <date> by …` stamp. */
const QUESTIONS_KEYS_FIXTURE = `# Questions

## Open

### First: which renderer? (asked by feature-1)

The user reported flicker.

### Second: which backend? (asked by feature-2 2026-12-10)

Any OpenAI-compatible model works.

## Answered

### Third: which cache? (asked by perf 2026-12-01)

**Answered 2026-12-02 by director**

Adopt the framework.
`;

/** One field list out of the questions topic: the pattern quotes the exact wording the
 * askedBy pin above pins, and the captured list splits on commas like the init check's. */
function questionsFieldList(topic: string, pattern: RegExp): string[] {
  const match = pattern.exec(topic);
  assert.ok(match, `the questions topic no longer carries ${pattern}`);
  return match[1]!
    .split(",")
    .map((word) => word.trim())
    .filter((word) => word.length > 0);
}

/** The init check's drift message, naming the surface whose list moved. */
function assertQuestionsFields(surface: string, helpFields: string[], codeFields: string[]): void {
  assertFieldListDrift(
    `help questions' ${surface}`,
    "the builder's keys",
    helpFields,
    codeFields,
  );
}

test("questions help's four --json field lists deepEqual the payload builders' row keys", () => {
  const root = tmpdir();
  writeTextAtomic(path.join(root, "QUESTIONS.md"), QUESTIONS_KEYS_FIXTURE);
  const topic = oneLine(helpTopic("questions")!);

  // (1) the list topic's rows: an undated heading's row carries exactly the four names.
  const listFields = questionsFieldList(topic, /--json prints the \{questions\} array — (.+?) — as data/);
  const undatedRow = questionListPayload(root).questions[0]!;
  assertQuestionsFields("the {questions} array's rows", listFields, Object.keys(undatedRow));

  // (2) the --answered topic: the {questions, older} document and each answered row's keys.
  const answeredDocument = answeredQuestionPayload(root, 10);
  assertQuestionsFields(
    "the --answered document's",
    questionsFieldList(topic, /--json prints \{((?:\w+, )*?\w+)\}, each with/),
    Object.keys(answeredDocument),
  );
  assertQuestionsFields(
    "the --answered rows'",
    questionsFieldList(topic, /--json prints \{questions, older\}, each with ((?:\w+, )*?\w+) /),
    Object.keys(answeredDocument.questions[0]!),
  );

  // (3) the --show --answered topic: one answered row's keys.
  const showAnsweredRow = answeredQuestionAt(root, 1)!;
  assertQuestionsFields(
    "the --show --answered row's",
    questionsFieldList(
      topic,
      /"questions --answered" \(newest first\) in full, context and recorded answer; --json prints \{((?:\w+, )*?\w+)\}/,
    ),
    Object.keys(showAnsweredRow),
  );

  // (4) the --show topic: the dated row at position 2, the only open shape with since/ageDays.
  const datedRow = openQuestionAt(root, 2)!;
  assertQuestionsFields(
    "the --show row's",
    questionsFieldList(topic, /"questions answer <n>" takes; --json prints \{((?:\w+, )*?\w+)\}/),
    Object.keys(datedRow),
  );
});

// The issues read is read-only and never calls gh (plans/github-issues.md invariant 2), so its
// topic has to say both: the gh-free guarantee is what makes it safe to run anywhere.
test("issues help names its --json payload and that the read never calls gh", () => {
  const topic = helpTopic("issues")!;
  assert.match(topic, /^  tumwater issues \[-f\/--follow\] \[--scan\] \[--open\|--closed\|--lost\] \[--show <n>\] \[--grep <text>\] \[--json\]\n/);
  assert.match(topic, /--scan runs one mirror scan on demand before the read/);
  const oneLined = oneLine(topic);
  assert.match(oneLined, /\{ read, repo, branch, checkedAt, gh, reason \(reason only when the gh probe was not ok\), issues: \[\.\.\.\] \}/);
  assert.match(oneLined, /\{ read: false, repo, branch \}/);
  assert.match(topic, /never by calling gh/);
  assert.match(topic, /--open, --closed and\n\s+--lost each keep one state/);
  assert.match(topic, /"no open GitHub issues", "no closed/);
  assert.match(topic, /or "no lost GitHub issues"/);
});

// The notes, instructions and enable/disable role writes take --json (the hold writes did so
// in the first part), so their usage lines carry the flag and the acknowledgement it prints.
test("role help shows [--json] on the notes, instructions and enable/disable write lines", () => {
  const topic = helpTopic("role")!;
  assert.match(topic, /--clear-notes \[--json\]/);
  assert.match(topic, /--notes-file <path> \[--json\]/);
  assert.match(topic, /--clear-instructions \[--json\]/);
  assert.match(topic, /--instructions-file <path> \[--json\]/);
  assert.match(topic, /tumwater role <id> --retire-lesson L<n> \[--json\]/);
  assert.match(topic, /--enable      Enable the role, written to roles\.<id>\.enabled\n\s*\(the base id for an instance\) \[--json\]/);
  assert.match(topic, /--disable     Disable it \(refused for the director\)/);
  assert.match(topic, /leftovers with tumwater retire --role <id> \[--json\]/);
  // The acknowledgement the enable/disable write prints, and the notes write's note-text value.
  assert.match(topic, /key:"roles\.<base>\.enabled", status \(set or\n\s*unchanged\), value } object/);
  assert.match(topic, /key:"notes", status:"set", value/);
});

test("helpTopicForArgs answers a --help flag-only invocation with the command's topic", () => {
  assert.equal(helpTopicForArgs("status", ["--help"]), helpTopic("status"));
  assert.equal(helpTopicForArgs("status", ["-h"]), helpTopic("status"));
  // A valued flag's value token is plumbing, not prose: this invocation has no text.
  assert.equal(helpTopicForArgs("prompt", ["--role", "qa", "--help"]), helpTopic("prompt"));
  // A flag-only --json rides beside --help, and a valued flag's value token (--retire 1) is
  // plumbing, not prose — so `tumwater help bug --retire 1 --help` answers the bug topic.
  assert.equal(helpTopicForArgs("bug", ["--json", "--help"]), helpTopic("bug"));
  assert.equal(helpTopicForArgs("bug", ["--retire", "1", "--help"]), helpTopic("bug"));
  // --file's value is a path, plumbing like --role's.
  assert.equal(helpTopicForArgs("plan", ["--file", "x.md", "--help"]), helpTopic("plan"));
  assert.match(helpTopic("plan") ?? "", /plan --file <path>/);
});

test("helpTopicForArgs stands down for a free-form command carrying prose", () => {
  // The embedded --help is content: the command must read the text, not print a topic. prompt
  // has a help topic, so without the prose stand-down this would answer help instead.
  assert.equal(helpTopicForArgs("prompt", ["fix", "the", "--help", "output"]), null);
  assert.equal(helpTopicForArgs("bug", ["the", "GUI", "mishandles", "--help", "output"]), null);
  assert.equal(helpTopicForArgs("plan", ["Fix", "-v"]), null); // no help flag at all
});

test("helpTopicForArgs returns null when there is no help request or no topic", () => {
  assert.equal(helpTopicForArgs("status", []), null);
  assert.equal(helpTopicForArgs(undefined, ["--help"]), null); // bare `tumwater --help`
  assert.equal(helpTopicForArgs("--help", []), null); // the help command case handles it
  assert.equal(helpTopicForArgs("statu", ["--help"]), null); // no topic: dispatch names the typo
});

test("run is a hidden alias of start: same topic, no listing", () => {
  assert.deepEqual(HIDDEN_COMMAND_ALIASES, { run: "start", tick: "history" }); // retired-name-ok: legacy name
  assert.equal(helpTopic("run"), helpTopic("start"));
  assert.doesNotMatch(HELP, /tumwater run\b/);
  assert.equal(suggestCommand("run"), null);
});

test("help text uses plain terms and no retired words", () => {
  assert.doesNotMatch(HELP, /\b(fleet|tick|landing|operator|notebook|drain)/i); // retired-name-ok: legacy name
});
