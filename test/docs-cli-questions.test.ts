// Pins docs/cli.md's "Answer open questions" table row's machine-checkable claims to the code
// that emits them, so a drifted list rule, follow refusal, answer form, commit subject, JSON row
// field or dashboard figure breaks a named case instead of silently stale-ing the doc. Measured
// 2026-12-13 against: openQuestionList/filterOpen/rolesMatch/questionAsker/questionDataRow/
// questionListPayload/answeredQuestionList/answeredQuestionAt/answeredQuestionPayload/
// answeredQuestionSummaries/tryAnswerQuestion in src/backlog/backlog-question-answer.ts,
// entryMatches in src/backlog/backlog.ts, roleInScope in src/roles/runner-ids.ts,
// refuseFollowRivals/answerFromEditor/commitAndReportAnswer in
// src/cli/cli-question-commands.ts, followView/FOLLOW_VIEW_INTERVAL_MS in src/follow.ts,
// stampedSubject in src/run/commit-message.ts, wakeQuestionAskerGuarded in
// src/operator/operator-intent.ts, editInEditor in src/editor.ts, normalizeEntryBody in
// src/backlog/backlog-write.ts, readPromptFileArg in src/cli/cli-prompt-file.ts,
// DASHBOARD_ANSWERED_QUESTIONS/statusPayload in src/ui/status-payload.ts, the Questions-tab
// asker filters in src/ui/gui/gui-client-backlog.ts, the drawer's answer controls in
// src/ui/gui/gui-client-drawer-entry.ts and src/ui/gui/gui-client-run-act.ts, the
// /api/question-answer route in src/gui/gui-routes.ts, and handleQuestionAnswer in
// src/gui/gui-backlog-commands.ts. The row's behavior is pinned by
// cli-questions-list/-follow/-strictness.test.ts, cli-question-commands.test.ts,
// questions-answer-editor.test.ts, question-age.test.ts, question-asker.test.ts and
// gui-endpoints.test.ts; this file pins the doc side of the same contract. Tests only; no
// behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fileUnder, repoRoot } from "./helpers/repo-root.js";
import { cliDocRowText, quotedClaim } from "./helpers/doc-claims.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { expectFailAsync } from "./helpers/exit-capture.js";
import { fakeReq, captureJson } from "./fakes/fake-res.js";
import { cmdQuestions, ANSWER_EDITOR_CUT } from "../src/cli/cli-question-commands.js";
import {
  openQuestionList,
  openQuestionAt,
  renderShownQuestion,
  questionAsker,
  questionListPayload,
  answeredQuestionList,
  answeredQuestionAt,
  answeredQuestionPayload,
  answerRefusalMessage,
  tryAnswerQuestion,
} from "../src/backlog/backlog-question-answer.js";
import { entryMatches } from "../src/backlog/backlog.js";
import { roleInScope } from "../src/roles/runner-ids.js";
import { normalizeEntryBody } from "../src/backlog/backlog-write.js";
import { stampedSubject } from "../src/run/commit-message.js";
import { wakeQuestionAsker } from "../src/operator/operator-intent.js";
import { statusPayload } from "../src/ui/status-payload.js";
import { handleQuestionAnswer } from "../src/gui/gui-backlog-commands.js";
import { GUI_CLIENT_BACKLOG_JS } from "../src/ui/gui/gui-client-backlog.js";
import { GUI_CLIENT_DRAWER_ENTRY_JS } from "../src/ui/gui/gui-client-drawer-entry.js";
import { GUI_CLIENT_RUN_ACT_JS } from "../src/ui/gui/gui-client-run-act.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));

/** The "Answer open questions" table row with its whitespace collapsed, so a claim wrapped
 * across the table's lines still matches one regex; a moved row fails the file by name. */
function rowText(): string {
  return cliDocRowText("Answer open questions");
}

/** The shared QUESTIONS.md fixture: three open questions (one undated, one dated with an
 * instance asker, one body-only match target) and two answered ones (newest last, the file's
 * append order). */
const QUESTIONS_FIXTURE = [
  "# Questions",
  "",
  "## Open",
  "",
  "### Cap the spend?",
  "",
  "body",
  "",
  "### Ship X? (asked by feature-2 2026-12-10)",
  "",
  "ship it",
  "",
  "### Render engine? (asked by plan)",
  "",
  "pick RENDERER",
  "",
  "## Answered",
  "",
  "### Old cap? (asked by plan 2026-11-01)",
  "",
  "old body",
  "",
  "**Answered 2026-12-01 by the user:** yes",
  "",
  "### New cap? (asked by feature)",
  "",
  "new body",
  "",
  "**Answered 2026-12-12 by the user:** no",
  "",
].join("\n");

/** A tmpdir root holding the fixture QUESTIONS.md — the readers below only read the file, so
 * no git or init setup is needed (the gui-endpoints precedent). */
function questionRoot(): string {
  const root = tmpdir();
  fs.writeFileSync(path.join(root, "QUESTIONS.md"), QUESTIONS_FIXTURE);
  return root;
}

test("docs-cli-questions: the row's --grep claim is entryMatches' case-insensitive heading-or-body rule under unfiltered numbers", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-questions: the --grep rule",
    /keeps the questions whose heading or body contains the text, case-insensitively, numbered as without it/,
  );
  // The matcher lowercases `title\nbody`: a hit in either half, in either case, matches.
  assert.equal(entryMatches({ title: "Ship X?", body: "about RENDERER" }, "renderer"), true);
  assert.equal(entryMatches({ title: "RENDERER choice?", body: "x" }, "renderer"), true);
  assert.equal(entryMatches({ title: "Ship X?", body: "x" }, "renderer"), false);
  // The kept entries carry their unfiltered file-order positions: position 2 stays 2.
  const kept = openQuestionList(questionRoot(), "ship");
  assert.match(kept, /^2\. Ship X\?/m);
  assert.doesNotMatch(kept, /1\. Cap the spend/);
  // A body-only hit keeps its heading's number too.
  assert.match(openQuestionList(questionRoot(), "renderer"), /^3\. Render engine\?/m);
});

test("docs-cli-questions: the row's --role claim is the asked-by clause scoped by roleInScope, a base id including its instances", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-questions: the --role rule",
    /clause names a listed role — a base id includes its instances — composing with `--grep` and `-f`/,
  );
  // The asker is the heading clause's first word after `asked by`; no clause, no asker.
  assert.equal(questionAsker("Ship X? (asked by feature-2 2026-12-10)"), "feature-2");
  assert.equal(questionAsker("Cap the spend?"), null);
  // A scope naming the base takes its instances; another role's id keeps nothing.
  assert.equal(roleInScope("feature-2", ["feature"]), true);
  assert.equal(roleInScope("feature", ["feature"]), true);
  assert.equal(roleInScope("qa", ["feature"]), false);
  // The list keeps only the in-scope asked questions, composing with --grep.
  const scoped = openQuestionList(questionRoot(), undefined, ["feature"]);
  assert.match(scoped, /Ship X\?/);
  assert.doesNotMatch(scoped, /Cap the spend|Render engine/);
  // A scope and a pattern that keep nothing say so, naming both filters.
  assert.equal(
    openQuestionList(questionRoot(), "ship", ["plan"]),
    'no open questions match "ship" for role "plan"',
  );
});

test("docs-cli-questions: the row's follow cadence is FOLLOW_VIEW_INTERVAL_MS' fixed 2000 ms, ending at the parent's death", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-questions: the follow cadence",
    /repaints the outbox every couple of seconds until Ctrl\+C or the process that started it exits, so a backgrounded follow does not outlive its parent/,
  );
  const follow = fileUnder(ROOT, "src/follow.ts");
  // "A couple of seconds" is the one default cadence: a fixed constant, no knob, and the
  // repaint loop's default interval reads it.
  assert.match(follow, /const FOLLOW_VIEW_INTERVAL_MS = 2000;/);
  assert.match(follow, /seams\.intervalMs \?\? FOLLOW_VIEW_INTERVAL_MS/);
  // The repaint loop stops when the process that started it is gone: the parent-death watch
  // clears the interval, so a backgrounded follow does not outlive its parent.
  assert.match(follow, /startParentDeathWatch\(\(\) => \{\s*clearInterval\(timer\);/);
});

test("docs-cli-questions: the row's three follow refusals are the three rivals refuseFollowRivals names", async () => {
  const row = rowText();
  quotedClaim(row, "docs-cli-questions: the follow refusals", /it refuses `--json`, `--show` and the answer form/);
  // Each rival fails before any frame: the shared --json sentence, the --show conflict, and the
  // answer-form conflict. --file is refused by the list modes themselves (with or without -f),
  // so it is not a follow-specific rival the row's three are meant to cover.
  const root = tmpdir();
  const seams = { ppid: () => 4242, intervalMs: 5 };
  const json = await expectFailAsync(() => cmdQuestions(root, ["-f", "--json"], seams));
  assert.match(json, /questions --json prints one document; -f\/--follow repaints a live view/);
  const show = await expectFailAsync(() => cmdQuestions(root, ["-f", "--show", "1"], seams));
  assert.match(show, /--show prints one question in full — drop one of them/);
  const answer = await expectFailAsync(() => cmdQuestions(root, ["-f", "answer", "1", "no"], seams));
  assert.match(answer, /questions answer writes one change — drop the follow/);
});

test("docs-cli-questions: the inline answer form moves the Nth entry to ## Answered with a dated answer", () => {
  const row = rowText();
  quotedClaim(row, "docs-cli-questions: the inline answer form", /moves the Nth entry to ## Answered with your dated answer/);
  const root = questionRoot();
  const outcome = tryAnswerQuestion(root, 1, "yes");
  assert.equal(outcome.status, "answered");
  const md = fs.readFileSync(path.join(root, "QUESTIONS.md"), "utf8");
  const parts = md.split("## Answered");
  assert.equal(parts.length, 2);
  assert.doesNotMatch(parts[0] as string, /Cap the spend/);
  assert.match(parts[1] as string, /### Cap the spend\?[\s\S]*\*\*Answered \d{4}-\d{2}-\d{2} by the user:\*\* yes/);
});

test("docs-cli-questions: the answer commit is stampedSubject's tumwater(operator): Answer question: <title>, and the asker wakes", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-questions: the commit subject",
    /committed to main as `tumwater\(operator\): Answer question: <title>`/,
  );
  quotedClaim(
    row,
    "docs-cli-questions: the asker wake",
    /answering wakes the role named in the question's `\(asked by …\)` clause/,
  );
  // The subject's exact shape: the harness stamp over the answer summary.
  assert.equal(stampedSubject("operator", "Answer question: Ship X?"), "tumwater(operator): Answer question: Ship X?");
  // Both answer surfaces build that subject the same way and wake after it; the wake reads the
  // heading's clause, so a heading with no clause wakes nobody.
  const cli = fileUnder(ROOT, "src/cli/cli-question-commands.ts");
  assert.match(cli, /stampedSubject\("operator", `Answer question: \$\{title\}`\)/);
  assert.match(cli, /wakeQuestionAskerGuarded\(root, title\)/);
  const gui = fileUnder(ROOT, "src/gui/gui-backlog-commands.ts");
  assert.match(gui, /stampedSubject\("operator", `Answer question: \$\{outcome\.title\}`\)/);
  assert.match(gui, /wakeQuestionAskerGuarded\(root, outcome\.title\)/);
  assert.equal(wakeQuestionAsker(questionRoot(), "Cap the spend?"), null);
});

test("docs-cli-questions: the row names the answer form's --json data reply and the wake's landed-commit gate", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-questions: the json answer reply",
    /`questions answer --json` prints the data reply `\{ answered, question, decision \}` \(the position answered, the moved entry's title, the decision recorded\) instead of the prose lines and must precede `<n>` — a `--json` after the decision is recorded as part of it; when the commit failed the write rolled back and the reply carries `committed: false`/,
  );
  quotedClaim(
    row,
    "docs-cli-questions: the wake's landed-commit gate",
    /the wake rides a landed commit in every output mode, and a rolled-back answer wakes no role/,
  );
  // The reply is sayAnswered's json branch — the three fields the row names, plus the
  // conditional `committed: false` the row's rolled-back clause names.
  const cli = fileUnder(ROOT, "src/cli/cli-question-commands.ts");
  assert.match(cli, /sayJson\(\{ answered: position, question: title, decision, \.\.\.\(committed \? \{\} : \{ committed: false \}\) \}\)/);
  // The wake call rides the landed commit alone; only the confirmation line is gated on
  // prose mode.
  assert.match(cli, /if \(committed\) wakeAsker\(root, title, jsonFlag\)/);
  assert.match(cli, /if \(wake !== null && !json\) say\(wake\)/);
});

test("docs-cli-questions: the bare answer form opens $VISUAL/$EDITOR and records the text above the marker line", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-questions: the editor answer form",
    /opens the question in `\$VISUAL`\/`\$EDITOR` and records the text above the marker line/,
  );
  // The marker line names the rule itself: the decision goes above it, everything below drops.
  assert.match(ANSWER_EDITOR_CUT, /write your decision above this line/);
  // The editor is $VISUAL, then $EDITOR — the two names the doc claims.
  assert.match(fileUnder(ROOT, "src/editor.ts"), /process\.env\.VISUAL \|\| process\.env\.EDITOR/);
  // The CLI's bare form pipes the editor's buffer through the cut: the recorded decision is the
  // text above the marker, the question itself follows below it for reference.
  const cli = fileUnder(ROOT, "src/cli/cli-question-commands.ts");
  assert.match(cli, /decisionFromEditorBuffer\(\s*editInEditor\(answerEditorBuffer\(/);
  // The buffer's shape: the marker line ends the decision area, the question follows below it.
  assert.match(cli, /ANSWER_EDITOR_CUT, `### \$\{title\}`/);
});

test("docs-cli-questions: the --file answer form reads `-` from stdin and keeps the decision's lines", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-questions: the --file answer form",
    /`--file <path>`, or a lone `-` decision for stdin, records a multiline decision with its lines kept/,
  );
  // `-` is stdin (read once per process); any other value is a path.
  const promptFile = fileUnder(ROOT, "src/cli/cli-prompt-file.ts");
  assert.match(promptFile, /file !== "-"/);
  assert.match(promptFile, /readFileSync\(0, "utf8"\)/);
  // The kept-lines rule: trailing whitespace and edge blank lines go, inner lines stay.
  assert.equal(normalizeEntryBody("first  \n\nsecond\n\nthird\n\n"), "first\n\nsecond\n\nthird");
  // The answer core writes the decision's own lines under the stamp when keepLines is set.
  const root = questionRoot();
  const outcome = tryAnswerQuestion(root, 1, "use\nsqlite", undefined, true);
  assert.equal(outcome.status, "answered");
  const md = fs.readFileSync(path.join(root, "QUESTIONS.md"), "utf8");
  assert.match(md, /\*\*Answered \d{4}-\d{2}-\d{2} by the user:\*\*\n\nuse\nsqlite/);
});

test("docs-cli-questions: the row's --expect-title claim is tryAnswerQuestion's expectedTitle guard, refused with the shared moved sentence", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-questions: the --expect-title claim",
    /`--expect-title <title>`, valid on the inline, `--file` and lone-`-` forms, answers only while position `<n>` still holds that title — the entry's title as `tumwater questions` lists it — and a position now holding another question refuses with `question <n> is now "<title>" — the list changed while you edited; nothing changed`, writing and committing nothing/,
  );
  // The guard is the core's own: a mismatched expectedTitle answers `moved` and writes nothing,
  // and the sentence is the shared answerRefusalMessage one the CLI, dashboard and control
  // surfaces all render ("both surfaces say the same thing").
  const root = questionRoot();
  const before = fs.readFileSync(path.join(root, "QUESTIONS.md"), "utf8");
  const moved = tryAnswerQuestion(root, 1, "yes", "Ship X? (asked by feature-2 2026-12-10)");
  assert.deepEqual(moved, { status: "moved", title: "Cap the spend?" });
  assert.equal(fs.readFileSync(path.join(root, "QUESTIONS.md"), "utf8"), before, "the refused answer wrote nothing");
  assert.equal(
    answerRefusalMessage(1, moved),
    'question 1 is now "Cap the spend?" — the list changed while you edited; nothing changed',
  );
  // The matching title answers — the row's "only while position <n> still holds that title".
  assert.equal(tryAnswerQuestion(root, 1, "yes", "Cap the spend?").status, "answered");
});

test("docs-cli-questions: the --json rows carry exactly the fields the row names, since/ageDays only when the heading is stamped", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-questions: the askedBy field",
    /`askedBy` \(the role named in the heading's `\(asked by …\)` clause, or `null` when the heading names none\)/,
  );
  quotedClaim(
    row,
    "docs-cli-questions: the row's field list",
    /beside `position`, `title` and `body` \(plus `since`\/`ageDays` when the heading carries a filing stamp\)/,
  );
  const questions = questionListPayload(questionRoot()).questions;
  assert.equal(questions.length, 3);
  // The undated row carries the four base fields and nothing else; askedBy is null.
  assert.deepEqual(Object.keys(questions[0] as object).sort(), ["askedBy", "body", "position", "title"]);
  assert.equal((questions[0] as { askedBy: string | null }).askedBy, null);
  // The stamped heading adds since (the stamp) and ageDays (a day count), and its askedBy is
  // the clause's role.
  const dated = questions[1] as { askedBy: string | null; since?: string; ageDays?: number };
  assert.deepEqual(Object.keys(dated).sort(), ["ageDays", "askedBy", "body", "position", "since", "title"]);
  assert.equal(dated.askedBy, "feature-2");
  assert.equal(dated.since, "2026-12-10");
  assert.ok(Number.isInteger(dated.ageDays) && (dated.ageDays as number) >= 0);
});

test("docs-cli-questions: --show prints the Nth in full and --answered lists newest-first with answeredOn; -n caps the list", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-questions: the --show claim",
    /prints the Nth open question in full, heading and body \(`--json` for scripts, carrying the same `askedBy`\)/,
  );
  quotedClaim(
    row,
    "docs-cli-questions: the --answered claim",
    /lists the newest answered questions with their answer lines, newest first, numbered/,
  );
  quotedClaim(
    row,
    "docs-cli-questions: the answeredOn claim",
    /`--show <n> --answered` prints the Nth one in full \(`--json` carries each one's `askedBy` and `answeredOn` date\)/,
  );
  const root = questionRoot();
  // --show: the Nth open question's row carries the same askedBy as the list, and the full
  // render is the heading, a blank line, then the body.
  const shown = openQuestionAt(root, 2);
  assert.ok(shown !== null);
  assert.equal(shown.askedBy, "feature-2");
  assert.equal(renderShownQuestion(shown), `${shown.title}\n\n${shown.body}`);
  // --answered: newest first, numbered, each line carrying its answer line.
  const list = answeredQuestionList(root, 10).split("\n");
  assert.equal(list[0], "answered questions in QUESTIONS.md, newest first:");
  assert.match(list[1] as string, /^1\. New cap\? \(asked by feature\) — Answered 2026-12-12 by the user: no$/);
  assert.match(list[2] as string, /^2\. Old cap\? \(asked by plan 2026-11-01\) — Answered 2026-12-01 by the user: yes$/);
  // The payload rows carry askedBy and answeredOn (the answer stamp's date).
  const answered = answeredQuestionPayload(root, 10);
  assert.equal(answered.older, 0);
  assert.deepEqual(
    answered.questions.map((q) => [q.title, q.askedBy, q.answeredOn]),
    [
      ["New cap? (asked by feature)", "feature", "2026-12-12"],
      ["Old cap? (asked by plan 2026-11-01)", "plan", "2026-12-01"],
    ],
  );
  // --show <n> --answered reads the same newest-first numbering.
  const shownAnswered = answeredQuestionAt(root, 1);
  assert.ok(shownAnswered !== null);
  assert.equal(shownAnswered.title, "New cap? (asked by feature)");
  assert.equal(shownAnswered.answeredOn, "2026-12-12");
  // -n <count> caps the list and counts what it left out.
  const capped = answeredQuestionPayload(root, 1);
  assert.equal(capped.questions.length, 1);
  assert.equal(capped.older, 1);
});

test("docs-cli-questions: the dashboard's Questions tab lists the row's number of newest answered questions with their answer lines", async () => {
  const row = rowText();
  const match = quotedClaim(
    row,
    "docs-cli-questions: the dashboard answered list",
    /lists the (\d+) newest answered questions with their answer lines/,
  );
  const claimed = Number(match[1]);
  // Seven answered entries in the file; the tab carries only the newest `claimed` of them,
  // newest first, each with its answer line — the count the status payload's one constant
  // (DASHBOARD_ANSWERED_QUESTIONS) feeds answeredQuestionSummaries.
  const root = tmpdir();
  const lines = ["# Questions", "", "## Open", "", "### Cap the spend?", "", "body", "", "## Answered", ""];
  for (let i = 1; i <= 7; i++) {
    lines.push(`### Answered ${i}? (asked by plan)`, "", "body", "", `**Answered 2026-12-${String(i).padStart(2, "0")} by the user:** yes ${i}`, "");
  }
  fs.writeFileSync(path.join(root, "QUESTIONS.md"), lines.join("\n"));
  const payload = await statusPayload(root);
  assert.equal(payload.answeredQuestions.length, claimed, "the tab's answered list must carry the doc's count");
  assert.deepEqual(
    payload.answeredQuestions.map((a) => a.title),
    ["Answered 7? (asked by plan)", "Answered 6? (asked by plan)", "Answered 5? (asked by plan)", "Answered 4? (asked by plan)", "Answered 3? (asked by plan)"],
    "the list is the newest-first slice of the file's answered entries",
  );
  assert.equal(payload.answeredQuestions[0]?.decision, "Answered 2026-12-07 by the user: yes 7");
  // The Role picker's asker arrays ride the same payload: one asker per open row, one per
  // answered row, in the rows' own order.
  assert.deepEqual(payload.questionRoles, [null]);
  assert.deepEqual(payload.answeredQuestionRoles, ["plan", "plan", "plan", "plan", "plan"]);
});

test("docs-cli-questions: the dashboard's Role picker scopes the open and Answered recently rows by asker", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-questions: the Role picker scope",
    /the same scope the dashboard's Questions tab's Role picker applies to the open and Answered recently rows/,
  );
  // The browser-side backlog view filters both row classes through the payload's asker arrays,
  // comparing base ids so an instance's asker matches its base option.
  assert.equal((GUI_CLIENT_BACKLOG_JS.match(/baseRole\(asker\) !== activeRole/g) ?? []).length, 2);
  assert.match(GUI_CLIENT_BACKLOG_JS, /d\.questionRoles/);
  assert.match(GUI_CLIENT_BACKLOG_JS, /d\.answeredQuestionRoles/);
  assert.match(GUI_CLIENT_BACKLOG_JS, /Answered recently/);
});

test("docs-cli-questions: the question drawer records an answer with its lines kept, as --file does", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-questions: the drawer answer",
    /its question drawer records an answer with its lines kept, as `--file` does/,
  );
  // The drawer's question card: the answer textarea and the Record answer button.
  assert.match(GUI_CLIENT_DRAWER_ENTRY_JS, /id='answertext'/);
  assert.match(GUI_CLIENT_DRAWER_ENTRY_JS, /data-act='answer-record'/);
  assert.match(GUI_CLIENT_DRAWER_ENTRY_JS, /Record answer/);
  // The button posts the answer to /api/question-answer, the route the server wires to
  // handleQuestionAnswer.
  assert.match(GUI_CLIENT_RUN_ACT_JS, /postAction\("\/api\/question-answer"/);
  assert.match(fileUnder(ROOT, "src/gui/gui-routes.ts"), /"POST \/api\/question-answer": \(req, res\) => handleQuestionAnswer/);
  // The handler keeps the decision's lines (the --file rule) behind the structure guard.
  const handler = fileUnder(ROOT, "src/gui/gui-backlog-commands.ts");
  assert.match(handler, /normalizeEntryBody\(decision\)/);
  assert.match(handler, /tryAnswerQuestion\(root, position, keptDecision, title, true\)/);
  // And the recorded answer really keeps its lines in the file.
  const root = tmpdir();
  fs.writeFileSync(
    path.join(root, "QUESTIONS.md"),
    "# Questions\n\n## Open\n\n### Which backend?\n\npick one\n\n## Answered\n",
  );
  const title = "Which backend?";
  const r = await captureJson((res) =>
    handleQuestionAnswer(fakeReq(JSON.stringify({ position: 1, title, decision: "use\nsqlite" })), res, root),
  );
  assert.equal(r.captured.status, 200);
  const md = fs.readFileSync(path.join(root, "QUESTIONS.md"), "utf8");
  assert.match(md, /\*\*Answered \d{4}-\d{2}-\d{2} by the user:\*\*\n\nuse\nsqlite/);
});
