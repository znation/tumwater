/** The QUESTIONS.md reader/writer core — the shared home of the open-question outbox logic: listing
 * the open questions in QUESTIONS.md and answering one, which moves its entry from `## Open` to
 * `## Answered` with a dated operator answer. It does the markdown surgery — cut exactly one
 * `### ` block (fence-aware, like every backlog reader in backlog-md.ts) and extend a missing
 * `## Answered` section with the file's documented skeleton — so the role→human→role round trip
 * never corrupts the file the roles read at their next run. Pure: no subprocess and no CLI
 * output helpers, so every surface can drive it without ending the process.
 *
 * Shared by every read/answer surface: the CLI's `tumwater questions` command body wraps it in
 * src/cli/cli-question-commands.ts (the say/fail/editor layer), while the dashboard's POST route
 * (src/gui/gui-backlog-commands.ts), ACP's /answer (src/acp/acp-question-commands.ts) and Paseo's
 * control answer (src/paseo/paseo-control.ts) each import the non-exiting answer core directly.
 * It lives with the rest of the BUGS/PLANS/QUESTIONS markdown (src/backlog/), not under src/cli/,
 * so the non-command surfaces never depend on the CLI command package for domain logic.
 */
import path from "node:path";
import { fencedHeadingTitle, fenceTracker, firstDate, nextSectionHeading } from "./backlog-md.js";
import { answeredQuestionEntries, answeredQuestionTail, entryMatches, openQuestionEntries, ageInDays, ageSuffix } from "./backlog.js";
import type { BacklogEntry } from "./backlog.js";
import { normalizeEntryBody } from "./backlog-write.js";
import { collapseWhitespace, firstTrimmedLineMatching, firstTrimmedLineStartingWith, trimLeadingBlankLines, trimTrailingBlankLines, truncate } from "../text/text.js";
import { readRegularTextOrNull, writeTextAtomic } from "../files/files.js";
import { formatDate } from "../text/datetime.js";
import { numberedList } from "../text/markdown.js";
import { topAndHidden } from "../collections.js";
import { validPositionRange } from "../text/phrases.js";
import { roleInScope } from "../roles/runner-ids.js";
import { withPrimaryWorktreeLock } from "../concurrency/lock.js";
/** Cap on a question's one-line body preview, so one very long first line cannot dominate
 * the `questions` list. */
const BODY_PREVIEW_MAX = 100;

/** The ` -- <ellipsized body>` suffix one prose list line carries for its question's first
 * body line: the `prompt --list` numbered shape, so an operator can tell two open questions
 * apart without opening the file. Truncated through text.ts's truncate — the one ellipsis
 * rule — so the preview is never longer than BODY_PREVIEW_MAX and never splits a surrogate
 * pair. Omitted for a heading-only entry. */
function firstBodySuffix(body: string): string {
  const line = firstTrimmedLineMatching(body, (l) => l !== "");
  if (line === undefined) return "";
  return ` — ${truncate(line, BODY_PREVIEW_MAX)}`;
}

/** The open question's filing stamp, `YYYY-MM-DD`, read from the heading's `(asked by <who>
 * YYYY-MM-DD)` clause — the first `YYYY-MM-DD` after an `asked by` word in the title text — or
 * null when the heading carries no such clause. Taken from the title text only, not the body:
 * the stamp is the entry's own, and the body may name other dates. Routed through
 * backlog-md.ts's firstDate - the one first-match mechanism filingDate (backlog.ts) uses too -
 * with the `asked by` verb in place of the plans/bugs stamp verbs. */
export function questionFilingDate(title: string): string | null {
  return firstDate(title, /(?:asked by)\b[^)]*?\b(\d{4}-\d{2}-\d{2})/);
}

/** The role id named in the heading's `(asked by <role> …)` clause — the first word after
 * `asked by` — or null when the heading has no such clause. Taken from the title only, like
 * questionFilingDate. */
export function questionAsker(title: string): string | null {
  const m = /\(asked by ([A-Za-z0-9_-]+)/.exec(title);
  return m === null ? null : (m[1] as string);
}

/** One question's data row as the `--json` payloads carry it: its 1-based position (the number
 * `questions answer` consumes), its verbatim heading and body, and the role that asked it
 * (`questionAsker`), or null when the heading has no asker clause. */
interface QuestionDataRow {
  position: number;
  title: string;
  body: string;
  askedBy: string | null;
}

/** The shared `QuestionDataRow` projection: readers are questionListPayload (adds since/ageDays
 * when the heading is dated), answeredQuestionAt and answeredQuestionPayload (add answeredOn),
 * and backlog-render.ts's positionBacklog question rows (which carry no hold/inProgress keys). */
export function questionDataRow(entry: { title: string; body: string }, position: number): QuestionDataRow {
  return { position, title: entry.title, body: entry.body, askedBy: questionAsker(entry.title) };
}


/** Whether a question entry passes a role scope: the asker named in its heading's `(asked by …)`
 * clause is in scope (a base id takes its instances). A heading with no asker clause is
 * excluded by any role scope. */
function rolesMatch(entry: { title: string }, roles: readonly string[]): boolean {
  const asker = questionAsker(entry.title);
  return asker !== null && roleInScope(asker, roles);
}

function rolesLabel(roles: readonly string[]): string {
  return `for role "${roles.join(",")}"`;
}

/** The open questions narrowed by an optional `roles` scope and `pattern` (each keeps the
 * unfiltered file-order numbering grep already keeps): the `questions` list's shared filter. */
function filterOpen(questions: BacklogEntry[], roles: readonly string[] | undefined, pattern: string | undefined): { entry: BacklogEntry; position: number }[] {
  return questions
    .map((entry, i) => ({ entry, position: i + 1 }))
    .filter((e) => (roles === undefined || rolesMatch(e.entry, roles)) && (pattern === undefined || entryMatches(e.entry, pattern)));
}

function emptyOpenLine(roles: readonly string[] | undefined, pattern: string | undefined): string {
  if (roles === undefined && pattern === undefined) return "no open questions";
  if (roles === undefined) return `no open questions match "${pattern}"`;
  if (pattern === undefined) return `no open questions ${rolesLabel(roles)}`;
  return `no open questions match "${pattern}" ${rolesLabel(roles)}`;
}

/** The ` · since <date> (…)` suffix naming how long an open question has waited for an answer,
 * from its heading's stamp (see questionFilingDate), or "" when the heading is undated —
 * rendered through backlog.ts's ageSuffix (built on ageText, the one wording home), shared with
 * the plans/bugs list's entryAgeSuffix, which floors at 0 through ageInDays so a future stamp
 * reads `(today)`. */
export function questionAgeSuffix(title: string, now: number = Date.now()): string {
  const date = questionFilingDate(title);
  return date === null ? "" : ageSuffix(date, now);
}

/** `tumwater questions` with no arguments: the open questions numbered from 1 in file order,
 * one line each (`prompt --list`'s shape), or one line when none are open. Reads through
 * openQuestionEntries, so a missing or unreadable QUESTIONS.md degrades to "no open
 * questions" like every backlog reader. A `pattern` keeps the entries whose heading or body
 * contains it (entryMatches), under their unfiltered numbers. */
export function openQuestionList(root: string, pattern?: string, roles?: readonly string[]): string {
  const questions = openQuestionEntries(root);
  if (questions.length === 0) return emptyOpenLine(roles, pattern);
  const line = (q: { title: string; body: string }): string => `${q.title}${questionAgeSuffix(q.title)}${firstBodySuffix(q.body)}`;
  if (pattern === undefined && roles === undefined) return numberedList(questions.map(line));
  const kept = filterOpen(questions, roles, pattern);
  if (kept.length === 0) return emptyOpenLine(roles, pattern);
  return kept.map((e) => `${e.position}. ${line(e.entry)}`).join("\n");
}

/** The Nth (1-based) open question in the shape of one `questionListPayload` entry, or null
 * past the end: the reader behind `tumwater questions --show <n>`. */
export function openQuestionAt(root: string, n: number): ReturnType<typeof questionListPayload>["questions"][number] | null {
  return questionListPayload(root).questions[n - 1] ?? null;
}

/** One question as `questions --show` prints it: the heading, a blank line, then the body
 * (the heading alone when the body is empty). */
export function renderShownQuestion(q: { title: string; body: string }): string {
  return q.body === "" ? q.title : `${q.title}\n\n${q.body}`;
}

/** The same list as data for `--json` (the backlog --json pattern: a JSON document in every
 * exit-0 case, never prose): each entry's 1-based position (the number `answer` consumes),
 * its verbatim heading text, and its full body. */
export function questionListPayload(root: string, pattern?: string, roles?: readonly string[]): {
  questions: (QuestionDataRow & { since?: string; ageDays?: number })[];
} {
  const entries = openQuestionEntries(root);
  return {
    questions: filterOpen(entries, roles, pattern).map(({ entry, position }) => {
      const sent: QuestionDataRow & { since?: string; ageDays?: number } = { ...questionDataRow(entry, position) };
      const since = questionFilingDate(entry.title);
      if (since !== null) {
        sent.since = since;
        sent.ageDays = ageInDays(since);
      }
      return sent;
    }),
  };
}

/** The date in an answer stamp paragraph (`**Answered <date> by …`). */
const ANSWER_DATE_RE = /\*\*Answered (\d{4}-\d{2}-\d{2})\b/;

/** The first answer stamp's date in an answered entry's body, or null when it has none. The
 * stamp is a body paragraph, so this reads the body, not the heading. */
function answerDate(body: string): string | null {
  const m = ANSWER_DATE_RE.exec(body);
  return m === null ? null : (m[1] as string);
}

/** The first body line that starts with `**Answered `, markup stripped, whitespace collapsed
 * and truncated; "" when no line matches. */
function answerPreview(body: string): string {
  const line = firstTrimmedLineStartingWith(body, "**Answered ");
  if (line === undefined) return "";
  return truncate(collapseWhitespace(line.replaceAll("**", "")), BODY_PREVIEW_MAX);
}

/** The newest `count` answered questions, newest first (the file appends, so it is reversed),
 * each with its unfiltered newest-first position, and how many older matches were left out.
 * A `pattern` keeps only the entries whose heading or body contains it (entryMatches). */
function answeredQuestionsNewestFirst(
  root: string,
  count: number,
  pattern?: string,
  roles?: readonly string[],
): { entries: (BacklogEntry & { position: number })[]; older: number } {
  const numbered = answeredQuestionEntries(root).reverse().map((e, i) => ({ ...e, position: i + 1 }));
  const all = numbered.filter((e) => (roles === undefined || rolesMatch(e, roles)) && (pattern === undefined || entryMatches(e, pattern)));
  const { visible: entries, hidden: older } = topAndHidden(all, count);
  return { entries, older };
}

/** `tumwater questions --answered`: lines numbered by `--show <n> --answered` position, newest
 * first — a numbering separate from the `## Open` positions `questions answer <n>` takes. */
export function answeredQuestionList(root: string, count: number, pattern?: string, roles?: readonly string[]): string {
  const { entries, older } = answeredQuestionsNewestFirst(root, count, pattern, roles);
  if (entries.length === 0) {
    if (roles === undefined && pattern === undefined) return "no answered questions";
    if (roles === undefined) return `no answered questions match "${pattern}"`;
    if (pattern === undefined) return `no answered questions ${rolesLabel(roles)}`;
    return `no answered questions match "${pattern}" ${rolesLabel(roles)}`;
  }
  const lines = [
    roles === undefined
      ? (pattern === undefined
        ? "answered questions in QUESTIONS.md, newest first:"
        : `answered questions in QUESTIONS.md matching "${pattern}", newest first:`)
      : (pattern === undefined
        ? `answered questions in QUESTIONS.md ${rolesLabel(roles)}, newest first:`
        : `answered questions in QUESTIONS.md matching "${pattern}" ${rolesLabel(roles)}, newest first:`),
  ];
  for (const e of entries) {
    const preview = answerPreview(e.body);
    lines.push(`${e.position}. ${e.title}${preview === "" ? "" : ` — ${preview}`}`);
  }
  if (older > 0) lines.push(`(${older} older; -n <count> shows more)`);
  return lines.join("\n");
}

/** The Nth (1-based) newest answered question, or null past the end: the reader behind
 * `tumwater questions --show <n> --answered`. */
export function answeredQuestionAt(
  root: string,
  n: number,
): (QuestionDataRow & { answeredOn: string | null }) | null {
  const e = answeredQuestionEntries(root).reverse()[n - 1];
  return e === undefined
    ? null
    : { ...questionDataRow(e, n), answeredOn: answerDate(e.body) };
}

/** How many answered questions QUESTIONS.md holds. */
export function answeredQuestionCount(root: string): number {
  return answeredQuestionEntries(root).length;
}

/** The same list as data for `--json`. */
export function answeredQuestionPayload(
  root: string,
  count: number,
  pattern?: string,
  roles?: readonly string[],
): { questions: (QuestionDataRow & { answeredOn: string | null })[]; older: number } {
  const { entries, older } = answeredQuestionsNewestFirst(root, count, pattern, roles);
  return {
    questions: entries.map((e) => ({ ...questionDataRow(e, e.position), answeredOn: answerDate(e.body) })),
    older,
  };
}

/** The dashboard's compact form of the `--answered` list: the same titles and truncated
 * `**Answered …` lines, newest first, without bodies so each poll stays small. */
export function answeredQuestionSummaries(root: string, count: number): { title: string; decision: string }[] {
  // Newest `count` first, from the tail clone — the per-poll path needs only the newest rows,
  // not the archive's whole section. No filter applies (summaries list the newest overall).
  return answeredQuestionTail(root, count).map((e) => ({ title: e.title, decision: answerPreview(e.body) }));
}

/** One open entry's extent in the raw file: its heading line and the line index where its
 * block ends — the next `### ` heading (fence-aware: a `### ` inside a code fence is quoted
 * content, never a boundary), or the end of the `## Open` section. */
interface OpenEntryBlock {
  start: number;
  end: number;
  title: string;
}

/** What `scanQuestions` found: the fence-aware line indexes of the `## Open` and `## Answered`
 * sections, where Open's content ends (`openEnd`), whether a fence in Open runs unclosed to
 * EOF (`fenceOpen`), and every open entry's block between the two headings. */
interface QuestionsScan {
  openIdx: number;
  answeredIdx: number;
  openEnd: number;
  fenceOpen: boolean;
  blocks: OpenEntryBlock[];
}

/** Locate QUESTIONS.md's `## Open` and `## Answered` section heading lines (fence-aware) and
 * every open entry's block between them. Returns null when the file has no `## Open` section
 * at all — then there is nothing to answer, whatever the position. */
function scanQuestions(lines: string[]): QuestionsScan | null {
  const fenced = fenceTracker();
  let openIdx = -1;
  let answeredIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const title = fencedHeadingTitle(line, fenced, "## ");
    if (title !== null) {
      if (title === "Open" && openIdx === -1) openIdx = i;
      else if (title === "Answered" && answeredIdx === -1) answeredIdx = i;
    }
  }
  if (openIdx === -1) return null;
  // A fresh tracker for this walk: the first loop consumed every line and left the tracker in
  // its end-of-file state, so reusing it here would quote all Open headings whenever a fence
  // after the Open section runs unclosed to EOF — and `answer` would refuse a question the
  // list just showed.
  const fencedBlocks = fenceTracker();
  // The section's end is the next `## ` heading of ANY title, fence-aware — the same boundary
  // rule sectionLines applies, so the entries `--list` numbers (sectionEntries →
  // parseEntryDetails) and the blocks `answer` moves can never disagree about where Open
  // stops. Ending at the first `## Answered` instead would run the walk through any
  // intermediate section and let one answer move another section's entries.
  const openEnd = nextSectionHeading(lines, openIdx + 1, fencedBlocks);
  const blocks: OpenEntryBlock[] = [];
  // A fresh tracker for this walk too: the openEnd walk consumed the lines up to the section's
  // end, so a fence in Open left unclosed at that boundary (an unclosed fence runs openEnd to
  // EOF) would leave the shared tracker inside and quote every `### ` heading — answer would
  // then see no blocks, or answer a later entry, on a file `--list` just numbered.
  const fencedEntries = fenceTracker();
  let current: OpenEntryBlock | null = null;
  for (let i = openIdx + 1; i < openEnd; i++) {
    const line = lines[i] ?? "";
    const entryTitle = fencedHeadingTitle(line, fencedEntries, "### ");
    if (entryTitle !== null) {
      if (current !== null) current.end = i;
      current = { start: i, end: openEnd, title: entryTitle };
      blocks.push(current);
    }
  }
  return { openIdx, answeredIdx, openEnd, fenceOpen: fencedEntries.open(), blocks };
}

/** What `tryAnswerQuestion` did: `answered` wrote the file; the rest refuse as data and leave it
 * untouched — `missing` (no Nth open question, `open` counts them), `moved` (the block at the
 * position is not the `expectedTitle` the caller saw) and `fenced` (an unclosed fence in
 * `## Open`). */
export type AnswerOutcome =
  | { status: "answered"; title: string; decision: string }
  | { status: "missing"; open: number }
  | { status: "moved"; title: string }
  | { status: "fenced" };

/** The refusal `AnswerOutcome`'s `fenced` status renders verbatim — the dashboard's 409 body
 * (src/gui/gui-backlog-commands.ts) and ACP's /answer (src/acp/acp-question-commands.ts) share it,
 * so every surface says the same thing about an unclosed fence in QUESTIONS.md's `## Open`. */
export const UNCLOSED_FENCE_MESSAGE =
  "QUESTIONS.md's ## Open section holds an unclosed code fence — every reader quotes the rest of the file as that entry's body, so answering would corrupt the file; close or remove the fence and re-run";

/** The refusal sentence each `AnswerOutcome` renders when the caller gets no confirmation:
 * `tumwater questions answer` fails with it (exit 1) and `tumwater paseo control --action answer`
 * returns it as `ok: false`'s message, so both surfaces say the same thing about a missing,
 * fenced or moved question. The `answered` arm is unreachable for a real refusal — it carries
 * the same defensive sentence the CLI's `answeredOrFail` kept for the closed union. */
export function answerRefusalMessage(n: number, outcome: AnswerOutcome): string {
  switch (outcome.status) {
    case "missing":
      return `no question at position ${n} (${outcome.open} open)${validPositionRange(outcome.open)}`;
    case "fenced":
      return UNCLOSED_FENCE_MESSAGE;
    case "moved":
      return `question ${n} is now "${outcome.title}" — the list changed while you edited; nothing changed`;
    case "answered":
      return `no question at position ${n}`;
  }
}

/** The non-exiting answer core, for callers (the dashboard server) that must not end the process:
 * runs the whole read-modify-write under the cross-process primary-worktree lock (paths.ts), shared
 * with `tumwater bug`/`plan` and a merge's working-tree fast-forward, so an answer and a merged
 * change to QUESTIONS.md cannot each overwrite the other's whole-file write. With `expectedTitle`,
 * a block at position `n` titled otherwise is `moved` and nothing is written; the comparison runs
 * inside the lock, after the scan. */
export function tryAnswerQuestion(root: string, n: number, rawDecision: string, expectedTitle?: string, keepLines = false): AnswerOutcome {
  return withPrimaryWorktreeLock(root, () => answerQuestionLocked(root, n, rawDecision, expectedTitle, keepLines));
}
/** `tumwater questions answer <n> <decision>`: move the Nth open question's full block —
 * heading plus body, verbatim — from `## Open` to the end of `## Answered`, followed by a
 * `**Answered <today> by the user:** <decision>` paragraph stamped with the local date — the
 * positional decision is free-form operator prose, so it folds to one line (collapseWhitespace,
 * the pause `--reason` precedent): verbatim multi-line text could carry a line that starts with
 * `## ` or `### ` and grow a phantom section no reader wrote. The `--file` form (`keepLines`)
 * keeps the lines, behind bodyStructureProblem — the guard `plan --file` uses — applied by its
 * caller; a multi-line decision follows the stamp after a blank line. The Open section that is
 * left empty regains its `_None yet._` placeholder; a file with no `## Answered` section gains
 * one. Returns the outcome (see `AnswerOutcome`); on `answered` the title for the confirmation
 * line, plus the collapsed decision that actually went into the file so callers report what was
 * written rather than the caller's raw whitespace. */
function answerQuestionLocked(root: string, n: number, rawDecision: string, expectedTitle: string | undefined, keepLines: boolean): AnswerOutcome {
  const decision = keepLines ? normalizeEntryBody(rawDecision) : collapseWhitespace(rawDecision);
  const file = path.join(root, "QUESTIONS.md");
  const md = readRegularTextOrNull(file);
  const lines = md === null ? null : md.split("\n");
  const scan = lines === null ? null : scanQuestions(lines);
  const openCount = scan === null ? 0 : scan.blocks.length;
  if (scan === null || n < 1 || n > scan.blocks.length) {
    return { status: "missing", open: openCount };
  }
  const scanned = scan;
  // A fence inside ## Open left unclosed runs to EOF (CommonMark), so the whole tail — the
  // real ## Answered section included — reads as quoted body of the still-open entry. Acting
  // on that degraded read moves Answered content inside the moved block's fence and grows a
  // second ## Answered at the file's end, while the question still lists as open: refuse
  // instead, and tell the operator the one local repair (close or remove the fence).
  if (scanned.fenceOpen) {
    return { status: "fenced" };
  }
  const block = scanned.blocks[n - 1] as OpenEntryBlock;
  if (expectedTitle !== undefined && block.title !== expectedTitle) return { status: "moved", title: block.title };
  const moved = lines!.slice(block.start, block.end);

  const rebuilt = cutOpenBlock(lines!, scanned, block);
  const text = appendAnsweredEntry(rebuilt, moved, decision, scanned.answeredIdx !== -1);
  writeTextAtomic(file, text);
  return { status: "answered", title: block.title, decision };
}

/** Cut `block` out of `## Open`, returning the rebuilt file text (as lines). When the section
 * is left with no content at all, restores the `_None yet._` placeholder the skeleton carries,
 * so an empty outbox still reads as an intentionally empty section. */
function cutOpenBlock(lines: string[], scan: QuestionsScan, block: OpenEntryBlock): string[] {
  // Cut the block out of ## Open: everything before it, everything from its end on. When the
  // section is left with no content at all, restore the `_None yet._` placeholder the skeleton
  // carries, so an empty outbox still reads as an intentionally empty section.
  // Emptiness is judged against the Open section only (openIdx+1 .. openEnd): with an
  // intermediate section between Open and Answered, judging against answeredIdx would keep
  // the placeholder from returning and, worse, the empty rebuild would drop that section.
  const openContent = lines.slice(scan.openIdx + 1, scan.openEnd);
  const remaining = openContent.filter((_, i) => i < block.start - scan.openIdx - 1 || i >= block.end - scan.openIdx - 1);
  const openEmpty = remaining.every((l) => l.trim() === "");
  const rebuilt: string[] = [];
  if (openEmpty) {
    rebuilt.push(
      ...lines.slice(0, scan.openIdx + 1),
      "",
      "_None yet._",
      // Resume at the section that followed Open (openEnd, not answeredIdx — an intermediate
      // section between the two must survive) with the blank separator line the dropped Open
      // content used to carry, so `_None yet._` never reads as a paragraph glued to a heading.
      "",
      ...lines.slice(scan.openEnd),
    );
  } else {
    rebuilt.push(...lines.slice(0, block.start), ...lines.slice(block.end));
  }
  return rebuilt;
}

/** Append the moved block at the end of `## Answered` (growing the section when the file has
 * none, stripping a real `_None yet._` placeholder from it), returning the full text to write.
 * `hasAnswered` is whether the file already held a `## Answered` section. */
function appendAnsweredEntry(rebuilt: string[], moved: string[], decision: string, hasAnswered: boolean): string {
  // The moved block's trailing blank lines are dropped, so the appended entry never reads
  // as a spill of blank lines before the dated answer stamp.
  trimTrailingBlankLines(moved);
  // Append the block at the end of ## Answered: before the next `## ` heading when one
  // follows, at the file's end otherwise — the section is last in the documented skeleton.
  const stamp = `**Answered ${formatDate(new Date())} by the user:**`;
  const stamped = decision.includes("\n") ? [stamp, "", ...decision.split("\n")] : [`${stamp} ${decision}`];
  const answerLines = moved.concat("", ...stamped, "");
  if (!hasAnswered) {
    // No ## Answered section: grow the file's end with the skeleton section plus the block.
    let out = rebuilt.join("\n");
    if (out !== "" && !out.endsWith("\n")) out += "\n";
    out += `\n## Answered\n\n${answerLines.join("\n")}`;
    return out;
  }
  const fenced2 = fenceTracker();
  let answeredAt = -1;
  const placeholderAt: number[] = [];
  for (let i = 0; i < rebuilt.length; i++) {
    const line = rebuilt[i] ?? "";
    if (fenced2.inside(line)) continue;
    if (answeredAt === -1) {
      if (fencedHeadingTitle(line, fenced2, "## ") === "Answered") answeredAt = i;
    } else if (fencedHeadingTitle(line, fenced2, "## ") !== null) {
      break; // The Answered section's end: a placeholder beyond it is another section's.
    } else if (line.trim() === "_None yet._") {
      placeholderAt.push(i);
    }
  }
  // A section holding only its `_None yet._` skeleton placeholder must lose the placeholder when a
  // real entry goes there: the placeholder means "no entries", so leaving it above the moved
  // block makes ## Answered claim to be empty while holding an answered question. Fence-aware: a
  // `_None yet._` line quoted inside a fenced block is quoted content, never the placeholder.
  if (placeholderAt.length > 0) {
    const dropped = new Set(placeholderAt);
    const stripped = rebuilt.filter((_, i) => !dropped.has(i));
    rebuilt.length = 0;
    rebuilt.push(...stripped);
  }
  const insertAt = nextSectionHeading(rebuilt, answeredAt + 1, fenced2);
  const head = rebuilt.slice(0, insertAt);
  const tail = rebuilt.slice(insertAt);
  trimTrailingBlankLines(head);
  trimLeadingBlankLines(tail);
  const result = head.concat("", answerLines, tail);
  return result.join("\n");
}
