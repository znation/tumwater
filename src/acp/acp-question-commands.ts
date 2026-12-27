/** The `/questions` and `/answer` ACP commands: listing, filtering, showing and answering the
 * open and answered questions. */

import { parseCountFlag, parseRoleListValue, rejectRepeatFlag } from "../cli/cli-args.js";
import { QUESTIONS_MAX_LISTED } from "../cli/cli-question-commands.js";
import {
  questionAgeSuffix,
  renderShownQuestion,
  UNCLOSED_FENCE_MESSAGE,
} from "../backlog/backlog-question-answer.js";
import { bodyStructureProblem, normalizeEntryBody } from "../backlog/backlog-write.js";
import { stampedSubject } from "../run/commit-message.js";
import { wakeFailureClause } from "../operator/operator-intent.js";
import { rolledBackSentence } from "../terminal.js";
import type { CommandHandler } from "./acp-command-shared.js";
import { positionFromWord, withCliWording } from "./acp-command-shared.js";

/** The `--grep <text>` arm of the /questions scan: refuses a repeat, then a missing or empty
 * text with the /questions wording. Returns the pattern the scan filters on. */
function grepFilterText(seen: boolean, text: string | undefined): string {
  rejectRepeatFlag(seen, "--grep");
  if (text === undefined || text === "") throw new Error("--grep needs text: /questions --grep <text>");
  return text;
}

/** The `--role <id>[,<id>...]` arm of the /questions scan: refuses a repeat, then parses the
 * value against the session's known role ids. Returns the role list the scan narrows to. */
function roleFilterList(
  seen: boolean,
  value: string | undefined,
  knownRoleIds: () => string[],
): string[] | undefined {
  rejectRepeatFlag(seen, "--role");
  return parseRoleListValue(value, knownRoleIds());
}

/** Whether a `/questions` rest carries `flag` as a token rather than as the value a `--grep`
 * or `--role` slot consumed — the value-scored-filter rule: `--grep --show` filters for the
 * literal "--show" instead of entering the show mode, and `--grep --answered` likewise lists
 * the filtered open questions instead of the answered arm. */
function carriesQuestionFlag(rest: readonly string[], flag: string): boolean {
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i] as string;
    if (word === "--grep" || word === "--role") {
      i++;
      continue;
    }
    if (word === flag) return true;
  }
  return false;
}

/** The one usage sentence a `/questions` rest that is none of the three forms answers with:
 * names the three forms and the composing rule, from both the leftover-word arm and the
 * filter scan's leftover arm. */
const QUESTIONS_FORMS_SENTENCE =
  "/questions takes --show <n>, --grep <text> or --role <id>[,<id>...] — the two filters compose";

/** The one usage sentence a `/questions` rest carrying `--answered` as a flag — not as a
 * `--grep`/`--role` value — that is not exactly `--show <n> --answered` answers with: names
 * the three answered-list filters and the one-in-full form. */
const QUESTIONS_ANSWERED_USAGE_SENTENCE =
  "/questions --answered takes -n <count>, --grep <text> or --role <id>[,<id>...] — the filters compose — and --show <n> --answered shows one in full";

/** One open-question list row — the number the unfiltered list showed, the heading, the age
 * suffix (when the heading is dated) and the asker clause — the shape both the unfiltered list
 * and the `--grep`/`--role`-narrowed one render, so the two answer identically per row. */
function questionListRow(q: { position: number; title: string; askedBy: string | null }): string {
  return `${q.position}. ${q.title}${questionAgeSuffix(q.title)}${q.askedBy === null ? "" : ` — asked by ${q.askedBy}`}`;
}

/** The open-questions list frame both the unfiltered `/questions` answer and the
 * `--grep`/`--role`-narrowed one return — the "Open questions:" header, one row per question,
 * and the answer-form footer — so the two lists answer with the same shape row-wise and whole. */
function questionListFrame(
  questions: { position: number; title: string; askedBy: string | null }[],
): string {
  return ["Open questions:", ...questions.map(questionListRow), "Answer one: /answer <n> <decision>"].join("\n");
}

/** `/questions`: the open questions numbered from 1 in file order, each with its age (when the
 * heading is dated) and asker, closing with the answer form — the same numbers `/answer`
 * consumes. `/questions --show <n>` answers the nth open question in full through the CLI's own
 * renderer (renderShownQuestion), resolving the same questions[n - 1] row `/answer` consumes;
 * `--grep <text>` and `--role <id>[,<id>...]` narrow the list through the payload's own filter
 * (kept rows keep their unfiltered numbers, and the two compose); any other rest refuses with
 * the usage sentence, reading and recording nothing. A rest carrying `--answered` as a flag
 * (outside a `--grep`/`--role` value slot) takes the answered arm ahead of every open form —
 * exactly `--show <n> --answered` the nth newest answered question in full (the past-the-end
 * sentence when the position is past the end), every other such rest the answered-list scan:
 * `--answered` once plus optional `-n <count>` (capped at QUESTIONS_MAX_LISTED), `--grep <text>`
 * and `--role <id>[,<id>...]` in any order, composing, then the CLI's answered-list prose;
 * any other word the answered usage sentence. An open-form rest carrying `-n` as a flag
 * without `--answered` refuses with the CLI's `-n needs --answered` sentence before its scan;
 * the answered positions are a separate newest-first numbering, so the open forms never see a
 * rest carrying `--answered` as a flag. */
export const questionsHandler: CommandHandler = async (rest, ctx, deps) => {
  if (carriesQuestionFlag(rest, "--answered")) {
    if (rest.length === 3 && rest[0] === "--show" && rest[2] === "--answered") {
      const number = positionFromWord(rest[1]);
      if (number === null) throw new Error(QUESTIONS_ANSWERED_USAGE_SENTENCE);
      const shown = deps.showAnsweredQuestion(ctx.root, number);
      if (shown === null)
        return `No answered question at position ${number} — /questions --answered lists the numbers.`;
      return shown;
    }
    return withCliWording(ctx.root, () => {
      let answeredSeen = false;
      let count: number | undefined;
      let pattern: string | undefined;
      let roles: string[] | undefined;
      for (let i = 0; i < rest.length; i++) {
        const word = rest[i] as string;
        if (word === "--answered") {
          rejectRepeatFlag(answeredSeen, "--answered");
          answeredSeen = true;
        } else if (word === "-n") {
          rejectRepeatFlag(count !== undefined, "-n");
          count = parseCountFlag("-n", rest[++i], QUESTIONS_MAX_LISTED);
        } else if (word === "--grep") {
          pattern = grepFilterText(pattern !== undefined, rest[++i]);
        } else if (word === "--role") {
          roles = roleFilterList(roles !== undefined, rest[++i], () => deps.knownRoleIds(ctx.root));
        } else {
          throw new Error(QUESTIONS_ANSWERED_USAGE_SENTENCE);
        }
      }
      return deps.listAnsweredQuestions(ctx.root, count ?? 10, pattern, roles);
    });
  }
  if (carriesQuestionFlag(rest, "-n"))
    throw new Error("-n needs --answered (it limits the answered questions listed)");
  if (rest.includes("--grep") || rest.includes("--role")) {
    if (carriesQuestionFlag(rest, "--show"))
      throw new Error("--show answers one question in full — --grep and --role narrow the list; pick one form");
    // The scan runs inside withCliWording so a bad value answers the CLI's sentence: a
    // flag-shaped --grep token stays filter text (the value-scored-filter rule, so
    // --grep --role qa keeps "--role" as the pattern and then refuses the leftover "qa"),
    // a repeat refuses through rejectRepeatFlag, and --role's value parses through the CLI's
    // parseRoleListFlag against the session's known role ids. Kept rows render over the
    // payload's questions, whose position is the unfiltered index filterOpen assigns, so the
    // filtering never renumbers and /answer <n> keeps consuming the number the list showed.
    return withCliWording(ctx.root, () => {
      let pattern: string | undefined;
      let roles: string[] | undefined;
      let leftover: string | null = null;
      for (let i = 0; i < rest.length; i++) {
        const word = rest[i] as string;
        if (word === "--grep") {
          pattern = grepFilterText(pattern !== undefined, rest[++i]);
        } else if (word === "--role") {
          roles = roleFilterList(roles !== undefined, rest[++i], () => deps.knownRoleIds(ctx.root));
        } else if (leftover === null) {
          leftover = word;
        }
      }
      if (leftover !== null) throw new Error(QUESTIONS_FORMS_SENTENCE);
      const { questions } = deps.readOpenQuestions(ctx.root, pattern, roles);
      if (questions.length === 0)
        return "No open questions match — /questions without filters lists the whole queue.";
      return questionListFrame(questions);
    });
  }
  if (rest.length > 0) {
    const number = positionFromWord(rest[1]);
    if (rest.length !== 2 || rest[0] !== "--show" || number === null) {
      if (rest[0] === "--show")
        throw new Error("questions --show takes a question number: /questions --show <n>");
      throw new Error(QUESTIONS_FORMS_SENTENCE);
    }
    const listed = deps.readOpenQuestions(ctx.root).questions[number - 1];
    if (listed === undefined) return `No open question ${number} — /questions lists the numbers.`;
    return renderShownQuestion(listed);
  }
  const { questions } = deps.readOpenQuestions(ctx.root);
  if (questions.length === 0) return "No open questions — the team files one when it needs your decision.";
  return questionListFrame(questions);
};

const ANSWER_SHAPE_SENTENCE = "answer takes a question number and a decision: /answer <n> <decision>";

/** The lines-kept decision of a multi-line `/answer`: the first line's words, then the later
 * lines, normalized and behind the `--file` form's structural guard. Refuses before any read. */
function keptAnswerDecision(firstWords: string[], bodyLines: string[]): string {
  const kept = normalizeEntryBody([firstWords.join(" "), ...bodyLines].join("\n"));
  if (kept === "") throw new Error(ANSWER_SHAPE_SENTENCE);
  const problem = bodyStructureProblem(kept);
  if (problem !== null) throw new Error(`answer: ${problem}`);
  return kept;
}

/** `/answer <n> <decision>`: records the answer to the nth open question the last list showed
 * (the listed title is the expected title, so a list that moved since `/questions` refuses
 * rather than answering a different question), commits QUESTIONS.md on main and wakes the
 * asker — a rolled-back commit answers the rolled-back sentence and wakes no one. A fenced
 * `## Open`, a missing or moved question refuse with their sentences. Later lines after the
 * first (bodyLines) make a multi-line decision whose lines are kept, as `questions answer --file`
 * keeps them; a one-line answer folds to one line as before. */
export const answerHandler: CommandHandler = async (rest, ctx, deps, bodyLines) => {
  const number = positionFromWord(rest[0]);
  const keepLines = bodyLines.length > 0;
  if (number === null || (rest.length < 2 && !keepLines)) throw new Error(ANSWER_SHAPE_SENTENCE);
  const decision = keepLines ? keptAnswerDecision(rest.slice(1), bodyLines) : rest.slice(1).join(" ");
  const listed = deps.readOpenQuestions(ctx.root).questions[number - 1];
  if (listed === undefined) return `No open question ${number} — /questions lists the numbers.`;
  const outcome = keepLines
    ? deps.recordQuestionAnswer(ctx.root, number, decision, listed.title, true)
    : deps.recordQuestionAnswer(ctx.root, number, decision, listed.title);
  if (outcome.status === "answered") {
    const committed = await deps.commitOperatorEdit(ctx.root, "QUESTIONS.md", stampedSubject("operator", `Answer question: ${outcome.title}`)); // vocabulary-ok: the commit prefix stays tumwater(operator):
    if (!committed)
      return rolledBackSentence(
        "Answer",
        "QUESTIONS.md",
        `the answer is discarded; question ${number} is still open, redo it with /questions and /answer <n> <decision>.`,
      );
    const { wake, failure } = deps.wakeAsker(ctx.root, outcome.title);
    return `Answered: ${outcome.title}${wake === null ? "" : ` — ${wake}`}${failure === null ? "" : ` — ${wakeFailureClause(failure)}`}`;
  }
  if (outcome.status === "fenced") return UNCLOSED_FENCE_MESSAGE;
  return `That question moved since the list was read — run /questions again, then /answer <n> <decision>.`;
};
