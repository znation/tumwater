/** The CLI layer of `tumwater questions` — the `tumwater questions` command body: list the open
 * questions in QUESTIONS.md numbered, or `answer <n> <decision>` one, which moves its entry from
 * `## Open` to `## Answered` with a dated operator answer. The markdown surgery itself — the
 * fence-aware `### ` block cut and the `## Answered` skeleton — lives in
 * src/backlog/backlog-question-answer.ts (the shared QUESTIONS.md core the dashboard also
 * calls); this module is the command's argument scan, say/fail/editor jacket and commit-and-wake
 * tail over that core, routed to by src/cli.ts.
 */
import { committedAck, fail, say, sayJson, stderrLine, warnIfUncommitted } from "../terminal.js";
import { failFollowJsonRival, parseCountFlag, parsePositionFlag, rejectFlagLookingValue, rejectRepeatFlag } from "./cli-args.js";
import { FILE_FLAG, FOLLOW_FLAG, JSON_FLAG, rejectEqualsForm } from "./cli-flag-specs.js";
import { followView, type FollowViewSeams } from "../follow.js";
import { refuseTeamWorkspace } from "./cli-repo-gate.js";
import { promptFileValue, readPromptFileArg } from "./cli-prompt-file.js";
import { editInEditor } from "../editor.js";
import { decimalSlipClause, gotSuffix, parsePositiveInt } from "../text/text.js";
import { validPositionRange } from "../text/phrases.js";
import { typoSuffix } from "../text/suggest.js";
import { commitOperatorBacklogEdit } from "../backlog/backlog-commit.js";
import { stampedSubject } from "../run/commit-message.js";
import { wakeQuestionAskerGuarded } from "../operator/operator-intent.js";
import { answerRefusalMessage, answeredQuestionAt, answeredQuestionCount, answeredQuestionList, answeredQuestionPayload, openQuestionAt, openQuestionList, questionAsker, questionListPayload, renderShownQuestion, type AnswerOutcome, tryAnswerQuestion } from "../backlog/backlog-question-answer.js";
import { parseRoleListFlag } from "./cli-args.js";
import { knownRoleIdsCached } from "../config/config.js";
import { bodyStructureProblem, normalizeEntryBody } from "../backlog/backlog-write.js";

/** `questions --answered -n`'s ceiling: bounds how many answered questions one list shows,
 * so a typo'd huge count fails fast with the shared `must be between 1 and <max>` wording
 * (the logs/history/report pattern) instead of silently meaning "everything". The list data
 * is small (QUESTIONS.md), so the cap never meaningfully binds — it exists for the uniform
 * count-flag contract and the clear over-range rebuke, not for memory. */
export const QUESTIONS_MAX_LISTED = 100_000;

/** The `tumwater questions answer` entry point: `tryAnswerQuestion`'s jacket, its refusals
 * mapped to `fail` (exit 1) with the CLI's wording. `expectedTitle` is the optional seen-title
 * guard — a position now holding another question refuses with the shared moved sentence.
 * Returns the answered question's title plus the collapsed decision that landed in the file. */
export function answerQuestion(root: string, n: number, rawDecision: string, expectedTitle?: string): { title: string; decision: string } {
  return answeredOrFail(n, tryAnswerQuestion(root, n, rawDecision, expectedTitle));
}

/** Map a non-answered outcome to the CLI's `fail` wording via the shared refusal sentence
 * (answerRefusalMessage, also what paseo control answers with); shared by both CLI entry points. */
function answeredOrFail(n: number, outcome: AnswerOutcome): { title: string; decision: string } {
  if (outcome.status !== "answered") fail(answerRefusalMessage(n, outcome));
  return { title: outcome.title, decision: outcome.decision };
}

/** `tumwater questions answer <n> --file <path>`: the decision's lines kept (normalizeEntryBody),
 * behind the same structural guard `plan --file` uses, so a stray `## ` line cannot grow a
 * phantom section. Refusals exit 1 through `fail`. */
function answerQuestionFromText(root: string, n: number, text: string, expectedTitle?: string): { title: string; decision: string } {
  const body = normalizeEntryBody(text);
  if (body === "") fail("questions answer needs a decision: the file is blank");
  const problem = bodyStructureProblem(body);
  if (problem !== null) fail(`questions answer --file: ${problem}`);
  return answeredOrFail(n, tryAnswerQuestion(root, n, body, expectedTitle, true));
}

/** The line that ends the decision area of the `questions answer <n>` editor buffer. */
export const ANSWER_EDITOR_CUT = "<!-- tumwater: write your decision above this line; this line and everything below it are dropped -->";

/** The editor buffer for bare `questions answer <n>`: an empty decision area, the cut line, then
 * the question's heading and body for reference. */
function answerEditorBuffer(title: string, body: string): string {
  return ["", "", ANSWER_EDITOR_CUT, `### ${title}`, body].join("\n");
}

/** The decision an edited `answerEditorBuffer` holds: the text before the first cut line (all of
 * it when the operator deleted the line). */
function decisionFromEditorBuffer(text: string): string {
  const lines = text.split("\n");
  const cut = lines.findIndex((l) => l.trim() === ANSWER_EDITOR_CUT);
  return (cut === -1 ? lines : lines.slice(0, cut)).join("\n");
}
/** The one confirmation line `questions answer` prints in prose mode: which position was
 * answered and which entry moved — `--json` swaps it for the answer result payload, plus
 * `committed: false` when the commit failed and the answer rolled back. */
export function sayAnswered(
  position: number,
  title: string,
  json: boolean,
  decision: string,
  committed: boolean,
): void {
  if (json) sayJson({ answered: position, question: title, decision, ...committedAck(committed) });
  else say(`answered question ${position}: ${title} — moved to ## Answered`);
}

/** One entry point for the list modes so cli.ts stays a dispatcher: --json prints the payload
 * document (an empty outbox still prints it), prose prints the numbered lines or the empty
 * line. */
function sayQuestionList(root: string, json: boolean, pattern?: string, roles?: readonly string[]): void {
  if (json) sayJson(questionListPayload(root, pattern, roles));
  else say(openQuestionList(root, pattern, roles));
}

/** The parsed shape of `tumwater questions`' `args`: the position words (subcommand, number,
 * then decision prose) plus each flag's value. */
interface QuestionsInvocation {
  words: string[];
  jsonFlag: boolean;
  followFlag: boolean;
  file: string | undefined;
  expectTitle: string | undefined;
  answeredFlag: boolean;
  limit: number | undefined;
  grep: string | undefined;
  show: number | undefined;
  roles: string[] | undefined;
}

/** The scanner's mutable state as one pass walks `args`: the returned fields (the exact shape
 * `QuestionsInvocation` holds) plus `numbered` — the marker that the question's number
 * positional has been seen, which is not a returned field. */
interface QuestionsScan extends QuestionsInvocation {
  numbered: boolean;
}

/** The `--show`/`--answered`/`-n`/`--grep` arms — the flags only valid before the question's
 * number positional. Each performs its read and writes its `scan.<field>` exactly as the
 * inline scan did; returns `i` (the index of the last token consumed, after any `args[++i]`);
 * every other token returns `undefined`. */
function readPreNumberFlag(root: string, scan: QuestionsScan, args: string[], i: number): number | undefined {
  if (scan.numbered) return undefined;
  const arg = args[i] as string;
  if (arg === "--show") {
    rejectRepeatFlag(scan.show !== undefined, "--show");
    scan.show = parsePositionFlag("--show", args[++i], "--show 2");
    return i;
  }
  if (arg === "--answered") {
    rejectRepeatFlag(scan.answeredFlag, "--answered");
    scan.answeredFlag = true;
    return i;
  }
  if (FOLLOW_FLAG.names.includes(arg)) {
    rejectRepeatFlag(scan.followFlag, "-f/--follow");
    scan.followFlag = true;
    return i;
  }
  if (arg === "-n") {
    rejectRepeatFlag(scan.limit !== undefined, "-n");
    scan.limit = parseCountFlag("-n", args[++i], QUESTIONS_MAX_LISTED);
    return i;
  }
  if (arg === "--grep") {
    rejectRepeatFlag(scan.grep !== undefined, "--grep");
    const text = args[++i];
    if (text === undefined || text === "") fail("--grep needs text (usage: tumwater questions [--answered] --grep <text>)");
    scan.grep = text;
    return i;
  }
  if (arg === "--role") {
    rejectRepeatFlag(scan.roles !== undefined, "--role");
    const value = args[++i];
    scan.roles = parseRoleListFlag(["--role", value ?? ""], knownRoleIdsCached(root)) ?? undefined;
    return i;
  }
  return undefined;
}

/** The `--file` and `--expect-title` arms (valid anywhere), the `!numbered && --json` arm, and
 * the unknown `--`-flag gate — in that order. Returns `i` when one consumed the token; the
 * unknown-flag arm never returns (it `fail`s). */
function readAnywhereFlag(scan: QuestionsScan, args: string[], i: number): number | undefined {
  const arg = args[i] as string;
  if (arg === "--file") {
    rejectRepeatFlag(scan.file !== undefined, "--file");
    scan.file = promptFileValue(args[++i]);
    return i;
  }
  if (arg === "--expect-title") {
    rejectRepeatFlag(scan.expectTitle !== undefined, "--expect-title");
    const title = args[++i];
    if (title === undefined || title === "")
      fail('--expect-title needs text (usage: tumwater questions answer <n> "<decision>" --expect-title <title>)');
    // A `--`-token in the value slot is the caller's flag, not the title — the --file rule.
    rejectFlagLookingValue("--expect-title", title);
    scan.expectTitle = title;
    return i;
  }
  if (!scan.numbered && arg === "--json") {
    rejectRepeatFlag(scan.jsonFlag, "--json");
    scan.jsonFlag = true;
    return i;
  }
  if (scan.numbered && arg === "--role") return undefined;
  if (arg.startsWith("--") && arg !== "--json") {
    rejectEqualsForm(arg, [JSON_FLAG, FILE_FLAG, { names: ["--expect-title"], value: true, valueName: "<title>" }, { names: ["--show"], value: true, valueName: "<n>" }, { names: ["--grep"], value: true, valueName: "<text>" }, { names: ["--role"], value: true, valueName: "<id>[,<id>...]" }, FOLLOW_FLAG]);
    // The complete flag set (this gate only sees `--`-flags, but `-n` is a real flag the
    // list should not omit) plus the same did-you-mean hint the sibling commands'
    // unknown-argument gate (cli-flag-specs's failUnknownArgument) attaches, so a mistyped
    // `--ansered` names `--answered` instead of only printing the valid list — the missing
    // treatment the questions gate was the one unknown-argument caller without.
    const spellings = ["--json", "--file", "--expect-title", "--answered", "--show", "--grep", "--role", "-n", ...FOLLOW_FLAG.names];
    fail(`unknown argument: ${arg} (valid flags for tumwater questions: ${spellings.join(", ")})${typoSuffix(arg, spellings)}`);
  }
  return undefined;
}

/** The trailing `-n needs --answered` guard: `-n` limits the answered list, so without
 * `--answered` it means nothing. */
function assertQuestionsFlags(scan: QuestionsScan): void {
  if (scan.limit !== undefined && !scan.answeredFlag) fail("-n needs --answered (it limits the answered questions listed)");
}

/** No requireReadyRepo gate, like backlog: the reader degrades to an empty list on a
 * missing QUESTIONS.md, so the command inspects any directory instead of refusing (a team
 * workspace still refuses).
 * The answer form's decision is free-form prose, so peelPositionals cannot route the
 * tokens: a decision word may begin with a single dash (`questions answer 1 "-50% spend
 * cap"`), and peelPositionals would hand it to the flag gate as an unknown flag — the
 * same masking parsePromptArgs avoids for prompt text by owning only `--`-prefixed
 * tokens. So the questions parse scans args itself: a `--json` token before the
 * question's number positional is the one flag (repeats refused, equals form named by
 * rejectEqualsForm), any other `--`-prefixed token before it is refused as unknown, and
 * every remaining token in order is prose — subcommand, position number, then the
 * decision words. Past the number positional, tokens are decision words even when one
 * is spelled `--json`: unquoted decision prose (`questions answer 1 keep --json output`)
 * reaches the command as separate argv tokens, and a flag scan that matched `--json`
 * anywhere silently ate the token out of the recorded decision and flipped the command
 * into JSON mode. Unknown `--`-prefixed tokens stay refused even there, so a misspelled
 * flag is still an error rather than silent decision text. */
function parseQuestionsInvocation(root: string, args: string[]): QuestionsInvocation {
  const scan: QuestionsScan = { words: [], jsonFlag: false, followFlag: false, numbered: false, file: undefined, expectTitle: undefined, answeredFlag: false, limit: undefined, grep: undefined, show: undefined, roles: undefined };
  for (let i = 0; i < args.length; i++) {
    const consumed = readPreNumberFlag(root, scan, args, i) ?? readAnywhereFlag(scan, args, i);
    if (consumed !== undefined) {
      i = consumed;
      continue;
    }
    if (!scan.numbered) {
      // The position is a plain-decimal positive integer (parsePositiveInt's rule, the same
      // one --cancel's position honors): bare Number() admitted hex ("0x2"), exponent
      // ("1e2"), and whitespace-padded spellings as a valid question number, answering a
      // question the operator never named.
      if (parsePositiveInt(args[i] as string) !== null) scan.numbered = true;
    }
    scan.words.push(args[i] as string);
  }
  assertQuestionsFlags(scan);
  return { words: scan.words, jsonFlag: scan.jsonFlag, followFlag: scan.followFlag, file: scan.file, expectTitle: scan.expectTitle, answeredFlag: scan.answeredFlag, limit: scan.limit, grep: scan.grep, show: scan.show, roles: scan.roles };
}

/** Refuse the two answer-only flags on every surface that does not answer: `--file` and
 * `--expect-title` name `questions answer`'s decision input, so the --show branch, the
 * --answered branch, the open list, and --follow's rival check each refuse them with the
 * same sentence. The editor form's own --expect-title refusal names its different rule and
 * stays separate. */
function rejectAnswerOnlyFlags(file: string | undefined, expectTitle: string | undefined): void {
  if (file !== undefined) fail("--file only applies to questions answer <n>");
  if (expectTitle !== undefined) fail("--expect-title only applies to questions answer <n>");
}

/** The `--show` output branch: one open (or, with `--answered`, answered) question in full. */
function sayShownQuestion(root: string, inv: QuestionsInvocation): void {
  const { show, answeredFlag, jsonFlag, grep, words, file, expectTitle, limit, roles } = inv;
  if (grep !== undefined) fail("--grep does not apply to --show");
  if (roles !== undefined) fail("--role does not apply to --show");
  if (words.length > 0) fail("--show prints one open question; it takes no subcommand");
  rejectAnswerOnlyFlags(file, expectTitle);
  if (answeredFlag) {
    if (limit !== undefined) fail("-n does not apply to --show");
    const a = answeredQuestionAt(root, show!);
    if (a === null) {
      const count = answeredQuestionCount(root);
      const range = validPositionRange(count);
      fail(`no answered question at position ${show} (${count} in QUESTIONS.md)${range}`);
    }
    if (jsonFlag) sayJson(a);
    else say(renderShownQuestion(a));
    return;
  }
  const q = openQuestionAt(root, show!);
  if (q === null) {
    const count = questionListPayload(root).questions.length;
    const range = validPositionRange(count);
    fail(`no open question at position ${show} (${count} in QUESTIONS.md)${range}`);
  }
  if (jsonFlag) sayJson(q);
  else say(renderShownQuestion(q));
}

/** The `--answered` list output branch. */
function sayAnsweredQuestions(root: string, inv: QuestionsInvocation): void {
  const { jsonFlag, grep, words, file, expectTitle, limit, roles } = inv;
  if (words.length > 0) fail("--answered lists answered questions; it takes no subcommand");
  rejectAnswerOnlyFlags(file, expectTitle);
  if (jsonFlag) sayJson(answeredQuestionPayload(root, limit ?? 10, grep, roles));
  else say(answeredQuestionList(root, limit ?? 10, grep, roles));
}

/** The `--file` answer flow: refuse a trailing word, answer from the file under the optional
 * seen-title guard, and commit. */
async function answerFromFile(root: string, n: number, file: string, words: string[], jsonFlag: boolean, expectTitle: string | undefined): Promise<void> {
  if (words.length > 2) fail(`unexpected argument ${JSON.stringify(words[2])} — with --file the decision comes from the file`);
  const answered = answerQuestionFromText(root, n, readPromptFileArg(file), expectTitle);
  await commitAndReportAnswer(root, n, jsonFlag, answered.title, answered.decision);
}

/** The bare `answer <n>` flow: read the open question, open the editor, and commit its buffer. */
async function answerFromEditor(root: string, n: number, jsonFlag: boolean): Promise<void> {
  const open = questionListPayload(root).questions;
  const question = open[n - 1];
  if (question === undefined) {
    const range = validPositionRange(open.length);
    fail(`no question at position ${n} (${open.length} open)${range}`);
  }
  const edited = decisionFromEditorBuffer(
    editInEditor(answerEditorBuffer(question.title, question.body), `answer-${n}.md`, "pass a decision or --file <path>"),
  );
  if (edited.trim() === "") fail("questions answer needs a decision: the editor left it blank; nothing changed");
  const answered = answerQuestionFromText(root, n, edited, question.title);
  await commitAndReportAnswer(root, n, jsonFlag, answered.title, answered.decision);
}

/** The positional `answer <n> "<decision>"` flow: collapse the words to one line and commit.
 * A lone `-` decision is the documented stdin form (docs/cli.md: "`-` for stdin"): the decision
 * comes from stdin with its lines kept, the same path `--file -` takes — a literal `-` is never
 * recorded as the decision. */
async function answerFromDecision(root: string, n: number, words: string[], jsonFlag: boolean, expectTitle: string | undefined): Promise<void> {
  const decision = words.slice(2).join(" ").trim();
  if (decision === "")
    fail('questions answer needs a decision: questions answer <n> "<decision>"');
  if (decision === "-") {
    const answered = answerQuestionFromText(root, n, readPromptFileArg("-"), expectTitle);
    await commitAndReportAnswer(root, n, jsonFlag, answered.title, answered.decision);
    return;
  }
  // answerQuestion collapses the free-form decision to one line before writing it; report
  // that written text in the --json payload so it matches the file, not the caller's spacing.
  const { title, decision: writtenDecision } = answerQuestion(root, n, decision, expectTitle);
  await commitAndReportAnswer(root, n, jsonFlag, title, writtenDecision);
}

/** The `questions answer` branch: the inline, editor-backed and `--file` answer flows. */
async function runQuestionsAnswer(root: string, inv: QuestionsInvocation): Promise<void> {
  const { jsonFlag, grep, words, file, expectTitle, roles } = inv;
  if (grep !== undefined) fail("--grep only applies to listing questions");
  if (roles !== undefined) fail("--role only applies to listing questions");
  if (words[0] !== "answer")
    fail(
      `unknown questions subcommand: ${words[0]} (use "answer <n> <decision>", or run \`tumwater questions\` with no subcommand to list them)${typoSuffix(words[0]!, ["answer"])}`,
    );
  // The offending token carries the same ` (got "...")` suffix every sibling number parser
  // adds (parsePositiveInt's flag callers, --cancel); the bare `answer` form names none.
  const raw = words.length > 1 ? words[1] : undefined;
  const n = raw === undefined ? null : parsePositiveInt(raw);
  if (n === null)
    fail(
      `questions answer needs a positive question number: questions answer <n> "<decision>"${gotSuffix(raw)}${
        raw === undefined ? "" : decimalSlipClause(raw, "positive")
      }`,
    );
  if (file !== undefined) return answerFromFile(root, n, file, words, jsonFlag, expectTitle);
  if (words.length === 2) {
    // The editor form reads the question's own title before it opens the buffer, so it is its
    // own guard — the flag names the decision and --file forms, which have no title to read.
    if (expectTitle !== undefined)
      fail('--expect-title only applies to questions answer <n> "<decision>" and questions answer <n> --file <path> — the editor form checks the title it read itself');
    return answerFromEditor(root, n, jsonFlag);
  }
  return answerFromDecision(root, n, words, jsonFlag, expectTitle);
}

/** A follow repaints a LIST; it cannot compose with a mode that is not a list — a JSON
 * document (--json), one question in full (--show), or the answer form, which writes one
 * change rather than re-reading one. Refuse each naming the conflict, before any output. */
function refuseFollowRivals(inv: QuestionsInvocation): void {
  if (inv.jsonFlag) failFollowJsonRival("questions --json");
  if (inv.show !== undefined) fail("-f/--follow repaints the list; --show prints one question in full — drop one of them");
  if (inv.words.length > 0) fail("-f/--follow repaints the list; questions answer writes one change — drop the follow");
  rejectAnswerOnlyFlags(inv.file, inv.expectTitle);
}

/** `tumwater questions --answered` — one list, once or followed: the follow arm repaints the
 * answered list until Ctrl+C or the parent exits, the once arm prints it. */
async function runAnsweredList(root: string, inv: QuestionsInvocation, seams: FollowViewSeams): Promise<void> {
  if (inv.followFlag) {
    // Each frame re-reads QUESTIONS.md, so a newly answered entry appears in the next repaint.
    await followView(() => answeredQuestionList(root, inv.limit ?? 10, inv.grep, inv.roles), seams);
    return;
  }
  sayAnsweredQuestions(root, inv);
}

/** `tumwater questions` with no subcommand — one list, once or followed: the follow arm
 * repaints the open list until Ctrl+C or the parent exits, the once arm prints it. */
async function runOpenList(root: string, inv: QuestionsInvocation, seams: FollowViewSeams): Promise<void> {
  rejectAnswerOnlyFlags(inv.file, inv.expectTitle);
  if (inv.followFlag) {
    // Each frame re-reads QUESTIONS.md, so an answered question leaves the next repaint.
    await followView(() => openQuestionList(root, inv.grep, inv.roles), seams);
    return;
  }
  sayQuestionList(root, inv.jsonFlag, inv.grep, inv.roles);
}

/** `tumwater questions`: list open questions (with `-f/--follow` repainting the outbox until
 * Ctrl+C or the parent exits), or answer one with `answer <n> <decision>`. */
export async function cmdQuestions(root: string, args: string[], seams: FollowViewSeams = {}): Promise<void> {
  const inv = parseQuestionsInvocation(root, args);
  refuseTeamWorkspace(root);
  if (inv.followFlag) refuseFollowRivals(inv);
  if (inv.show !== undefined) {
    sayShownQuestion(root, inv);
    return;
  }
  if (inv.answeredFlag) {
    await runAnsweredList(root, inv, seams);
    return;
  }
  if (inv.words.length === 0) {
    await runOpenList(root, inv, seams);
    return;
  }
  await runQuestionsAnswer(root, inv);
}

/** Commit the answered question, report it in the requested output mode, and — when the
 * commit landed — wake the asking role in every mode: the tail every `questions answer`
 * branch ends with. A rolled-back answer wakes no role. */
async function commitAndReportAnswer(root: string, n: number, jsonFlag: boolean, title: string, decision: string): Promise<void> {
  const committed = await commitOperatorBacklogEdit(root, "QUESTIONS.md", stampedSubject("operator", `Answer question: ${title}`)); // vocabulary-ok: commit prefix stays
  warnIfUncommitted(committed, "QUESTIONS.md");
  sayAnswered(n, title, jsonFlag, decision, committed);
  if (committed) wakeAsker(root, title, jsonFlag);
}

/** The follow-up to `questions answer` on a landed commit: wake the asking role in every
 * output mode (the wake rides the landed commit, never the output mode), printing the
 * confirmation line only in prose mode so --json's stdout stays the pure answer payload. A wake
 * write that fails warns on stderr in both modes — the answer is recorded and the command stays
 * a success; the warning names the role and the `tumwater wake` step that rouses it. */
function wakeAsker(root: string, title: string, json: boolean): void {
  const { wake, failure } = wakeQuestionAskerGuarded(root, title);
  if (failure !== null) {
    const asker = questionAsker(title);
    stderrLine(
      `warning: the answer is recorded, but the wake request failed (${failure}); ${asker ?? "the asking role"} is not woken and runs on its own schedule${asker === null ? "" : ` — run \`tumwater wake ${asker}\` if it must run sooner`}`,
    );
  }
  if (wake !== null && !json) say(wake);
}
