/** The slash commands a Tumwater ACP session answers (plans/paseo-acp.md "Commands", parts 6
 * and 7): the command table the session advertises through `available_commands_update`, the
 * parser that turns `/name <args>` prompt text into one core call, and the mode picker's
 * mapping onto the same cores. Every core is injected (`TeamControlDeps`), so the tests drive
 * each command with fakes and never touch a team, a filesystem or a clock; argument parsing
 * reuses the CLI's own parsers (`parseRoleFlag`, `parseDurationFlag`), so a bad argument
 * replies with the CLI's
 * wording — `fail()` inside a captured `runInCliIo` scope throws `CliExit` after writing the
 * line, and the captured line is the reply. */

import fs from "node:fs";
import path from "node:path";
import { git } from "../git/git-run.js";
import { writeBytesAtomic } from "../files/files.js";
import { renderBacklogListText, renderShownBacklogText } from "../cli/cli-backlog-view.js";
import { renderBacklogOverviewText } from "../cli/cli-query-commands.js";
import {
  cancelWakeAt,
  cancelWakes,
  listWakes,
  renderWakeList,
  cancelScheduledStopMessage,
  requestAbort,
  requestAbortAll,
  requestScheduledStop,
  requestWake,
  stopTeamNow,
  wakeQuestionAskerGuarded,
  type AskerWakeResult,
  type RequestResult,
} from "../operator/operator-intent.js";
import { fileBacklogEntry, type FileEntryOutcome } from "../backlog/backlog-file-entry.js";
import { commitOperatorBacklogEdit } from "../backlog/backlog-commit.js";
import { retireBug, retirePlan } from "../backlog/backlog-write-retire.js";
import {
  answeredQuestionAt,
  answeredQuestionList,
  questionListPayload,
  renderShownQuestion,
  tryAnswerQuestion,
  type AnswerOutcome,
} from "../backlog/backlog-question-answer.js";
import { readAnnotatedPostReviews, readPostReviews } from "../review/post-merge-review.js";
import { acceptPostReview as acceptQueuedPostReview } from "../review/post-merge-review-accept.js";
import {
  renderPostReviews,
  renderPostReviewDetail,
  scopePostReviewEntries,
  type PostReviewState,
} from "../review/post-merge-review-render.js";
import { renderWholeInbox } from "../inbox/prompt-commands.js";
import { stampedSubject } from "../run/commit-message.js";
import { teamLiveness, type TeamLiveness } from "../team/team-liveness.js";
import {
  isTeamPaused,
  pauseRole,
  pauseTeam,
  resumeRole,
  resumeTeam,
} from "../team/team-state.js";
import { startTeamDetached, type DetachedStartOutcome } from "../cli/cli-start-detach.js";
import { snapshot } from "../status/status-data.js";
import type { StatusSnapshot } from "../status/status-types.js";
import { initProject, type InitResult } from "../init/init.js";
import { knownRoleIdsCached } from "../config/config.js";
import { allRoleIds } from "../roles/roles.js";
import { roleLabel } from "../roles/role-labels.js";
import { shortSha } from "../text/format.js";
import { suggestClosest, didYouMean } from "../text/suggest.js";
import { listChangedSentence, validPositionRange } from "../text/phrases.js";
import { INVALID_PARAMS_CODE, RpcError } from "./acp-rpc.js";
import { elsewhereError } from "./acp-session-open.js";
import type { CommandHandler } from "./acp-command-shared.js";
import { startReply, stopReply, withCliWording } from "./acp-command-shared.js";
import {
  abortHandler,
  initHandler,
  pauseHandler,
  resumeHandler,
  startHandler,
  statusHandler,
  stopHandler,
  wakeHandler,
} from "./acp-team-commands.js";
import {
  backlogHandler,
  bottomBacklogOutcome,
  cancelBacklogOutcome,
  editBacklogOutcome,
  fileBacklogHandler,
  releaseBacklogText,
  topBacklogOutcome,
} from "./acp-backlog-commands.js";
import { answerHandler, questionsHandler } from "./acp-question-commands.js";
import { reviewsHandler } from "./acp-review-commands.js";
import { reportHandler } from "./acp-report-command.js";
import { doctorHandler } from "./acp-doctor-command.js";
import { historyHandler } from "./acp-history-command.js";
import type { DoctorCheckName } from "../doctor/doctor-check-names.js";
import { renderHistoryText } from "../history/history.js";
import { collectReport } from "../report/report-data.js";
import { collectReportSince } from "../report/report-since-data.js";
import { renderReportMarkdown } from "../report/report-render.js";
import { renderSinceReportMarkdown } from "../report/report-since-render.js";
import { collectFailureReport, collectFailureReportSince } from "../failure/failure-data.js";
import { renderFailureMarkdown } from "../failure/failure-render.js";
import {
  bottomInboxAt,
  cancelInboxAt,
  editInboxAt,
  inboxHandler,
  topInboxAt,
} from "./acp-inbox-commands.js";

export { statusText } from "./acp-team-commands.js";

/** The cores a command (or the mode picker) drives; the server defaults them to the product's
 * own and the tests replace them one by one. */
export interface TeamControlDeps {
  /** This checkout's team reading (src/team/team-liveness.ts). */
  readLiveness: (root: string) => TeamLiveness;
  /** Is the team-wide pause marker standing (src/team/team-state.ts). */
  readPaused: (root: string) => boolean;
  /** The detached launch (part 2b's startTeamDetached). `window` is the `for <duration>` word as
   * typed, passed to the child as `--for <window>`; without one the launch carries no flags. */
  startTeam: (root: string, window?: string) => Promise<DetachedStartOutcome>;
  /** The immediate stop (operator-intent's stopTeamNow, shared with `tumwater stop`). */
  stopNow: (root: string) => "signalled" | "gone" | "not running";
  /** The scheduled stop (operator-intent's requestScheduledStop). */
  scheduleStop: (root: string, inMs: number) => RequestResult;
  /** The scheduled stop's cancel (operator-intent's cancelScheduledStopMessage, the CLI's
   * `tumwater stop --cancel`, the dashboard's Cancel badge and the TUI's Ctrl+Q); needs no
   * live team. */
  cancelScheduledStop: (root: string) => string;
  /** pauseTeam with an optional deadline and the optional one-line operator reason. */
  pauseEveryone: (root: string, untilMs?: number, reason?: string) => boolean;
  /** pauseRole with an optional deadline. */
  pauseOneRole: (root: string, role: string, untilMs?: number) => boolean;
  /** resumeTeam. */
  resumeEveryone: (root: string) => boolean;
  /** resumeRole. */
  resumeOneRole: (root: string, role: string) => boolean;
  /** requestWake over a resolved role list; returns the confirmation. With `inMs` the wake
   * is scheduled (requestWakeOutcome's scheduled message), without it immediate. */
  wakeRoles: (root: string, roles: string[], inMs?: number) => string;
  /** The CLI's `wake --list` prose: every pending scheduled wake earliest-first as numbered
   * lines (renderWakeList over listWakes), or only the wakes naming `roles` when given, the
   * `no scheduled wake pending` empty line included — the reply `/wake --list` gives. */
  listScheduledWakes: (root: string, roles?: string[]) => string;
  /** The CLI's `wake --cancel <n>` confirmation without `--expect-id`: drops the Nth pending
   * wake as the list numbers it, or the Nth wake naming `roles` when given, the hit and miss
   * sentences verbatim (cancelWakeAt, src/operator/operator-intent.ts). */
  cancelScheduledWake: (root: string, position: number, roles?: string[]) => string;
  /** The CLI's bare `wake --cancel` or role-scoped `wake --cancel --role <ids>` confirmation:
   * drops every pending scheduled wake, or only the named roles' share, returning the CLI's
   * wording verbatim (cancelWakes, src/operator/operator-intent.ts) — the reply `/wake --cancel`
   * gives. */
  cancelAllScheduledWakes: (root: string, roles?: string[]) => string;
  /** requestAbort over one resolved role. */
  abortRole: (root: string, role: string) => RequestResult;
  /** requestAbortAll over the whole team — one abort marker per enabled runner. */
  abortAllRoles: (root: string) => RequestResult;
  /** The status snapshot `/status` renders (src/status/status-data.ts). */
  readStatus: (root: string) => Promise<StatusSnapshot>;
  /** The CLI's `prompt --list` prose: the whole team's queue as one rendered list
   * (renderWholeInbox), narrowed by the optional grep pattern and optional role scope (a base
   * id includes its instances) and including the no-match and empty-scope lines — the reply
   * `/inbox`, `/inbox --grep <text>` and `/inbox --role <id>[,<id>...]` give. */
  listInbox: (root: string, pattern?: string, roles?: readonly string[]) => string;
  /** The CLI's role-scoped `prompt --cancel <n> --role <id>` without `--expect-id`: answers
   * the outcome prose — `cancelled: <preview>` or the gone sentence — and throws the CLI's
   * own out-of-range sentence (cancelRolePrompt, src/inbox/inbox-cancel.ts). */
  cancelInboxAt: (root: string, role: string, position: number) => string;
  /** The CLI's role-scoped `prompt --top <n> --role <id>` without `--expect-id`: answers
   * the outcome prose — `topped: <preview>` or the gone sentence — and throws the CLI's own
   * already-first and out-of-range sentences (movePromptToTop, src/inbox/inbox-top.ts). */
  topInboxAt: (root: string, role: string, position: number) => string;
  /** The CLI's role-scoped `prompt --bottom <n> --role <id>` without `--expect-id`: answers
   * the outcome prose — `moved to the back: <preview>` or the gone sentence — and throws the
   * CLI's own already-last and out-of-range sentences (movePromptToBottom, same module). */
  bottomInboxAt: (root: string, role: string, position: number) => string;
  /** The CLI's role-scoped `prompt --edit <n> <text...> --role <id>` without `--expect-id`:
   * answers the outcome prose — `edited: <preview>` or the gone sentence — and throws the
   * CLI's own out-of-range and over-cap sentences (editRolePrompt, src/inbox/inbox-edit.ts). */
  editInboxAt: (root: string, role: string, position: number, text: string) => string;
  /** initProject (it throws, never exits; the message is the reply on failure). */
  initialize: (root: string, briefText: string, opts: { adopt?: boolean }) => Promise<InitResult>;
  /** The role ids a `--role`-shaped argument accepts (built-ins plus the config's). */
  knownRoleIds: (root: string) => string[];
  /** The main checkout's tumwater.json path for `/init --copy`, or null when it has none. */
  mainConfigPath: (root: string) => Promise<string | null>;
  /** Copies that file into `root` (throws on failure). */
  copyMainConfig: (root: string) => Promise<void>;
  /** The backlog-file core (`/plan`, `/bug`): file, commit on main and wake, answering the
   * problem sentence when a check stops it (src/backlog/backlog-file-entry.ts). */
  fileBacklogEntry: (root: string, kind: "bug" | "plan", title: string, body: string) => Promise<FileEntryOutcome>;
  /** The CLI's list prose for one kind's queue — the active list, or the finished list under
   * `--done` — the text `tumwater bug --list` and `tumwater plan --list` print
   * (src/cli/cli-backlog-view.ts renderBacklogListText, over the CLI's own list scan); the
   * `/plan --list` and `/bug --list` replies answer it verbatim, `flags` the words after
   * `--list` that scan narrows the queue with. */
  listBacklog: (root: string, kind: "bug" | "plan", flags: readonly string[]) => string;
  /** The CLI's `tumwater backlog` prose for the words after `/backlog` — the planned features,
   * open bugs and open questions in one view, or the finished view under `--done`
   * (src/cli/cli-query-commands.ts renderBacklogOverviewText). The `/backlog` reply answers it
   * verbatim; `flags` is the words after the command name the CLI's own readers parse. */
  backlogOverview: (root: string, flags: readonly string[]) => string;
  /** The CLI's `--show` prose for one kind's nth active entry — or, with `done`, its nth
   * finished entry — the text `tumwater plan --show <n>` prints (src/cli/cli-backlog-view.ts
   * renderShownBacklogText, over the CLI's own show read and renderer); the `/plan --show <n>`
   * and `/bug --show <n>` replies answer it, the not-found sentence for a past-the-end position
   * included. */
  showBacklog: (root: string, kind: "bug" | "plan", n: number, done?: boolean) => string;
  /** The CLI's `plan --cancel <n>` / `bug --cancel <n>` write without its `--expect-title`
   * guard: cancelPlan/cancelBug (src/backlog/backlog-write.ts) remove the nth entry from the
   * file outright — no record kept — then the file commits on main under
   * `tumwater(operator): Cancel <kind>: <title>`, waking no role. `workingOn` names the role a
   * live claim holds the entry for (snapshotted before the removal), `released` the planned parts
   * the removal freed (computed after it). An out-of-range position throws the core's locateEntry
   * refusal. */
  cancelBacklog: (root: string, kind: "bug" | "plan", n: number) => Promise<{ file: string; title: string; committed: boolean; workingOn: string | null; released: { position: number; title: string }[] }>;
  /** The CLI's `plan --top <n>` / `bug --top <n>` reorder without its `--expect-title` guard:
   * moveEntryToTop (src/backlog/backlog-release.ts) moves the nth entry to the head of its
   * section, then the file commits on main under `tumwater(operator): Prioritize <kind>:
   * <title>`, waking no role — `committed` false when the commit failed and the file rolled
   * back. Position 1 throws "is already first" and an out-of-range one throws locateEntry's
   * refusal. */
  topBacklog: (root: string, kind: "bug" | "plan", n: number) => Promise<{ file: string; title: string; committed: boolean }>;
  /** The CLI's `plan --bottom <n>` / `bug --bottom <n>` reorder without its `--expect-title`
   * guard: moveEntryToBottom (src/backlog/backlog-release.ts) moves the nth entry to the end
   * of its section, then the file commits on main under `tumwater(operator): Defer <kind>:
   * <title>`, waking no role — `committed` false when the commit failed and the file rolled
   * back. The last position throws "is already last" and an out-of-range one throws
   * locateEntry's refusal. */
  bottomBacklog: (root: string, kind: "bug" | "plan", n: number) => Promise<{ file: string; title: string; committed: boolean }>;
  /** The CLI's `plan --retire <n> [--reason <text>]` / `bug --retire <n>` write without its
   * `--expect-title` guard: retirePlan/retireBug (src/backlog/backlog-write-retire.ts) move the
   * nth entry to the kind's closed section as a retired record, then the file commits on main
   * under `tumwater(operator): Retire <kind>: <title>` — `committed` false when the commit
   * failed and the file rolled back. An out-of-range position throws the core's locateEntry
   * refusal. */
  retireBacklog: (root: string, kind: "bug" | "plan", n: number, reason: string | undefined) => Promise<{ file: string; title: string; committed: boolean }>;
  /** The CLI's `plan|bug --release <n>` write without its `--expect-title` guard: lifts the
   * Refused or Needs-review note from the nth active entry, commits the file on main as
   * `tumwater(operator): Release <kind>: <title>`, and answers the CLI's released line — plus
   * the wake confirmation, the still-held note when the entry stays held (waking no one), or
   * the rolled-back sentence when the commit failed (waking no one). */
  releaseBacklog: (root: string, kind: "bug" | "plan", n: number) => Promise<string>;
  /** The CLI's `plan|bug --edit <n> <title>` write without its `--file` or editor forms:
   * editPlanFromText/editBugFromText (src/backlog/backlog-write-edit.ts) rewrite the nth active
   * entry's title and body in place, keeping its position and original stamp, then the file
   * commits on main under `tumwater(operator): Edit <kind>: <title>`, waking no role.
   * `unchanged` is true when the rewrite reproduces the entry byte-for-byte (nothing committed);
   * `committed` false when the commit failed and the file rolled back. An out-of-range position
   * throws the core's locateEntry refusal. */
  editBacklog: (
    root: string,
    kind: "bug" | "plan",
    n: number,
    title: string,
    body: string,
  ) => Promise<{ file: string; title: string; unchanged?: true; committed: boolean }>;
  /** The open-questions list `/questions` renders and `/answer` checks its number against
   * (questionListPayload); the optional pattern and role scope narrow the list through the
   * payload's own filterOpen, kept rows keeping their unfiltered file-order numbers. */
  readOpenQuestions: (root: string, pattern?: string, roles?: readonly string[]) => ReturnType<typeof questionListPayload>;
  /** The CLI's `questions --answered` list prose newest-first, narrowed by the optional
   * pattern and role scope and limited to `count` (answeredQuestionList, including its
   * "no answered questions" empty line and its `(<older> older; -n <count> shows more)` tail). */
  listAnsweredQuestions: (root: string, count: number, pattern?: string, roles?: readonly string[]) => string;
  /** The CLI's `questions --show <n> --answered` prose: the nth newest answered question in full
   * (answeredQuestionAt + renderShownQuestion), or null past the end. */
  showAnsweredQuestion: (root: string, n: number) => string | null;
  /** Records the answer to the nth open question, expecting the title the list showed so a
   * list that moved since `/questions` refuses (tryAnswerQuestion, the decision folded to
   * one line as `questions answer` folds it). With `keepLines`, the decision keeps its lines
   * as `questions answer --file` keeps them (the caller has already run the structural guard). */
  recordQuestionAnswer: (root: string, n: number, decision: string, expectedTitle: string, keepLines?: boolean) => AnswerOutcome;
  /** Wakes the role that asked a question once its answer is recorded
   * (wakeQuestionAskerGuarded): `wake` the confirmation, null when the asker is unknown or not
   * a role here; `failure` the error message when the wake request itself could not be written. */
  wakeAsker: (root: string, title: string) => AskerWakeResult;
  /** Commits one operator backlog write on main (commitOperatorBacklogEdit; never throws);
   * false when the commit failed and the file rolled back to HEAD. */
  commitOperatorEdit: (root: string, file: string, subject: string) => Promise<boolean>;
  /** The CLI's `tumwater reviews` one-shot list prose: the queue annotated with the runners'
   * reviewing state, optionally narrowed by the `--role`, `--status` and `--grep` filters
   * (the CLI's scopePostReviewEntries), and rendered through renderPostReviews — the
   * empty-queue line included — the reply `/reviews` gives. */
  listPostReviews: (
    root: string,
    roles?: readonly string[],
    states?: readonly PostReviewState[],
    pattern?: string,
  ) => string;
  /** The CLI's `tumwater reviews --show <n>` prose over the queue's nth entry —
   * renderPostReviewDetail's text, the ACP family's past-the-end sentence included — the reply
   * `/reviews --show <n>` gives. */
  showPostReview: (root: string, n: number) => string;
  /** The CLI's `tumwater reviews --accept <n>` move over the queue's nth entry: retire it as
   * accepted unreviewed (acceptPostReview, the core the CLI shell runs), an optional expected
   * commit pinning the position to the entry the list printed — the accepted line on success,
   * the CLI's out-of-range, list-changed and already-merged refusals thrown. */
  acceptPostReview: (root: string, n: number, expectCommit?: string) => string;
  /** The CLI's `tumwater report` Markdown over the last `days` days, narrowed to the listed
   * base roles when given: renderFailureMarkdown over collectFailureReport when `failures` is
   * set, else renderReportMarkdown over collectReport — the same calls dayReportShape makes.
   * The reply `/report` gives. */
  usageReport: (root: string, days: number, roles: readonly string[] | null, failures: boolean) => string;
  /** The CLI's `tumwater report --since <duration> [--until <duration>]` Markdown over the
   * trailing window, narrowed to the listed base roles when given and bounded above by
   * `untilMs` when non-null: renderFailureMarkdown over collectFailureReportSince when
   * `failures` is set, else renderSinceReportMarkdown over collectReportSince — the same
   * calls sinceReportShape makes. The reply `/report --since` gives. */
  usageReportSince: (
    root: string,
    sinceMs: number,
    untilMs: number | null,
    roles: readonly string[] | null,
    failures: boolean,
  ) => string;
  /** The CLI's `tumwater doctor [<check>...] [--problems]` text: runDoctor over the named checks
   * (every check when `only` is undefined), rendered through renderDoctorProblems when
   * `problems` is set, else renderDoctor — the calls runDoctorOnce makes. The reply `/doctor`
   * gives; a fail row is part of the text. */
  doctorReport: (root: string, only: readonly DoctorCheckName[] | undefined, problems: boolean) => Promise<string>;
  /** The CLI's `tumwater history` one-shot non-JSON text for the same arguments: parse the
   * query, collect and filter the rows, and render through historyText — renderHistoryText.
   * The reply `/history` gives; `--json` and `-f`/`--follow` are refused before this runs. */
  historyReport: (root: string, args: readonly string[]) => string;
}

/** The production cores: the product's own reads and marker writers. */
export function defaultTeamControlDeps(): TeamControlDeps {
  return {
    readLiveness: teamLiveness,
    readPaused: isTeamPaused,
    startTeam: (root, window) => startTeamDetached(root, window === undefined ? [] : ["--for", window]),
    stopNow: stopTeamNow,
    scheduleStop: requestScheduledStop,
    cancelScheduledStop: cancelScheduledStopMessage,
    pauseEveryone: pauseTeam,
    pauseOneRole: pauseRole,
    resumeEveryone: resumeTeam,
    resumeOneRole: resumeRole,
    wakeRoles: (root, roles, inMs) => requestWake(root, roles, inMs),
    listScheduledWakes: (root, roles) => wakeListText(root, roles),
    cancelScheduledWake: (root, position, roles) => cancelWakeAt(root, position, roles),
    cancelAllScheduledWakes: (root, roles) => cancelWakes(root, roles),
    abortRole: requestAbort,
    abortAllRoles: requestAbortAll,
    readStatus: snapshot,
    listInbox: renderWholeInbox,
    cancelInboxAt,
    topInboxAt,
    bottomInboxAt,
    editInboxAt,
    initialize: (root, briefText, opts) => initProject(root, briefText, undefined, opts),
    knownRoleIds: (root) => knownRoleIdsCached(root) ?? allRoleIds(),
    mainConfigPath: defaultMainConfigPath,
    copyMainConfig: async (root) => {
      const src = await defaultMainConfigPath(root);
      if (src === null) throw new Error("no main-checkout tumwater.json to copy");
      // tmp+rename (writeBytesAtomic), like every other tumwater.json writer: a session killed
      // mid-copy leaves the target absent or holding the old config, never a truncated file a
      // later copy would refuse forever.
      writeBytesAtomic(path.join(root, "tumwater.json"), fs.readFileSync(src));
    },
    fileBacklogEntry,
    listBacklog: renderBacklogListText,
    backlogOverview: renderBacklogOverviewText,
    showBacklog: renderShownBacklogText,
    cancelBacklog: cancelBacklogOutcome,
    topBacklog: topBacklogOutcome,
    bottomBacklog: bottomBacklogOutcome,
    retireBacklog: async (root, kind, n, reason) => {
      const retired = kind === "plan" ? retirePlan(root, n, reason) : retireBug(root, n, reason);
      const committed = await commitOperatorBacklogEdit(
        root,
        retired.file,
        stampedSubject("operator", `Retire ${kind}: ${retired.title}`), // vocabulary-ok: the commit prefix stays tumwater(operator):
      );
      return { file: retired.file, title: retired.title, committed };
    },
    releaseBacklog: releaseBacklogText,
    editBacklog: editBacklogOutcome,
    readOpenQuestions: questionListPayload,
    listAnsweredQuestions: (root, count, pattern, roles) => answeredQuestionList(root, count, pattern, roles),
    showAnsweredQuestion: (root, n) => {
      const answered = answeredQuestionAt(root, n);
      return answered === null ? null : renderShownQuestion(answered);
    },
    recordQuestionAnswer: (root, n, decision, expectedTitle, keepLines) => tryAnswerQuestion(root, n, decision, expectedTitle, keepLines),
    wakeAsker: wakeQuestionAskerGuarded,
    commitOperatorEdit: commitOperatorBacklogEdit,
    listPostReviews: (root, roles, states, pattern) => {
      const { entries, scope } = scopePostReviewEntries(
        readAnnotatedPostReviews(root),
        roles ?? null,
        states ?? null,
        pattern ?? null,
      );
      return renderPostReviews(entries, scope, Date.now());
    },
    showPostReview: (root, n) => {
      const entries = readPostReviews(root);
      if (n > entries.length) return `No post-merge review at position ${n} — /reviews lists the numbers.`;
      return renderPostReviewDetail(entries[n - 1]!, n, Date.now());
    },
    acceptPostReview: (root, n, expectCommit) => {
      const outcome = acceptQueuedPostReview(root, n, expectCommit);
      if (outcome.status === "out-of-range")
        throw new Error(`no post-merge review at position ${n} (post-merge review queue holds ${outcome.depth})${validPositionRange(outcome.depth)}`);
      if (outcome.status === "identity-mismatch")
        throw new Error(listChangedSentence("post-merge review", n, `${roleLabel(outcome.role)} ${shortSha(outcome.commit)}`));
      if (outcome.status === "settled")
        throw new Error(`post-merge review ${n} already merged its fix on main — nothing to accept`);
      return `accepted post-merge review entry ${n} unreviewed: ${roleLabel(outcome.role)} ${shortSha(outcome.commit)} — ${outcome.summary}`;
    },
    usageReport: (root, days, roles, failures) =>
      failures
        ? renderFailureMarkdown(collectFailureReport(root, days, roles ?? undefined))
        : renderReportMarkdown(collectReport(root, days, roles ?? undefined)),
    usageReportSince: (root, sinceMs, untilMs, roles, failures) =>
      failures
        ? renderFailureMarkdown(collectFailureReportSince(root, sinceMs, roles ?? undefined, untilMs ?? undefined))
        : renderSinceReportMarkdown(collectReportSince(root, sinceMs, roles ?? undefined, untilMs ?? undefined)),
    doctorReport: async (root, only, problems) => {
      const { renderDoctor, renderDoctorProblems } = await import("../doctor/doctor-render.js");
      const { runDoctor } = await import("../doctor/doctor.js");
      const report = await runDoctor(root, undefined, undefined, only);
      return problems ? renderDoctorProblems(report) : renderDoctor(report);
    },
    historyReport: renderHistoryText,
  };
}

/** The pending scheduled wakes as `tumwater wake --list` prints them, narrowed to `roles`
 * when given: one numbered line per wake earliest-first over a single `Date.now()` read, the
 * `no scheduled wake pending` empty line included — the `/wake --list` reply. */
function wakeListText(root: string, roles?: string[]): string {
  const now = Date.now();
  return renderWakeList(listWakes(root, roles, now), now, roles);
}

/** The main checkout's directory: the first `worktree ` entry of `git worktree list
 * --porcelain` (plans/paseo-acp.md part 6's `/init --copy` source). */
async function mainCheckoutDir(root: string): Promise<string | null> {
  let listed: string;
  try {
    listed = await git(root, "worktree", "list", "--porcelain");
  } catch {
    return null;
  }
  const first = listed.split("\n").find((line) => line.startsWith("worktree "));
  return first === undefined ? null : first.slice("worktree ".length);
}

/** The main checkout's tumwater.json, or null when the main checkout has none to copy. */
async function defaultMainConfigPath(root: string): Promise<string | null> {
  const dir = await mainCheckoutDir(root);
  if (dir === null) return null;
  const file = path.join(dir, "tumwater.json");
  return fs.existsSync(file) ? file : null;
}

/** One entry of the command table. `name` carries no slash — the wire's `availableCommands`
 * names commands bare, and the server maps a `/name` prompt onto the entry. */
interface AcpCommand {
  name: string;
  /** The ACP `inputHint`: the argument shape the placeholder shows. */
  inputHint: string;
  description: string;
}

/** The table, in the order the picker lists it. Part 7 adds `/plan`, `/bug`, `/questions` and
 * `/answer`; part 8's `/prompt` lands after them — each a row plus one handler below. */
const COMMANDS: readonly AcpCommand[] = [
  { name: "help", inputHint: "", description: "list the available commands" },
  { name: "status", inputHint: "[--role <id>[,<id>...]]", description: "team liveness, roles, spend, inbox, open questions, merge queue, scheduled wakes, stops, last merges — narrowed by --role to the listed roles' count and states" },
  { name: "init", inputHint: "<brief> | --adopt | --copy", description: "initialize this checkout" },
  { name: "start", inputHint: "[for <duration>]", description: "start the team when it is down, for a window when given one" },
  { name: "stop", inputHint: "[in <duration> | --cancel]", description: "stop the team now, or at a time, or drop the scheduled stop" },
  { name: "pause", inputHint: "[<role…>] [for <duration>] [--reason <text>]", description: "pause the team or the named roles, with --reason <text> stating why the whole team is paused" },
  { name: "resume", inputHint: "[<role…>]", description: "resume the team or the named roles" },
  { name: "wake", inputHint: "[--list | --cancel [<n>]] [--role <id>[,<id>...]] | <role…> | all [in <duration>]", description: "wake roles now, or at a time, or list the pending scheduled wakes or drop one or all, narrowed by role" },
  { name: "abort", inputHint: "<role…> | all", description: "abort the named roles' runs, or every role's" },
  { name: "prompt", inputHint: "<role> <text>", description: "queue a prompt for one role" },
  { name: "inbox", inputHint: "[--grep <text>] [--role <id>[,<id>...]] | cancel <role> <n> | top <role> <n> | bottom <role> <n> | edit <role> <n> <text...>", description: "list the prompts queued for every role — narrowed by --grep or --role — or cancel one, or move one to the front or back, or edit one's text in place" },
  { name: "plan", inputHint: "[--list [--grep <text> | --ready | --held | --older-than <days> | --done [-n <count>]] | --show <n> [--done] | --retire <n> [--reason <text>] | --release <n> | --cancel <n> | --top <n> | --bottom <n> | --edit <n> <title>] | <title> + body lines", description: "file a plan under PLANS.md ## Planned, or --list the queue (its finished entries with --done), or --show one in full (--show <n> --done for a finished one), or --retire one as closed without being built, or release a held one, or --cancel one as deleted with no record kept, or move one to the top or bottom of its section, or --edit one in place" },
  { name: "bug", inputHint: "[--list [--grep <text> | --ready | --held | --older-than <days> | --done [-n <count>]] | --show <n> [--done] | --retire <n> [--reason <text>] | --release <n> | --cancel <n> | --top <n> | --bottom <n> | --edit <n> <title>] | <title> + body lines", description: "file a bug under BUGS.md ## Open, or --list the queue (its finished entries with --done), or --show one in full (--show <n> --done for a finished one), or --retire one as closed without being fixed, or release a held one, or --cancel one as deleted with no record kept, or move one to the top or bottom of its section, or --edit one in place" },
  { name: "backlog", inputHint: "[--grep <text>] [--ready | --held] | --done [-n <count>] [--grep <text>]", description: "show the planned features, open bugs and open questions in one view, or the newest finished plans and bugs with --done" },
  { name: "questions", inputHint: "[--show <n>] | [--grep <text>] [--role <id>[,<id>...]] | --answered [-n <count>] [--grep <text>] [--role <id>[,<id>...]]", description: "list the open questions — narrowed by --grep or --role — or show one in full, or list the answered questions newest-first, narrowed by --grep or --role with -n <count> (--show <n> --answered shows one in full)" },
  { name: "answer", inputHint: "<n> <decision> + later lines", description: "answer the nth open question, keeping the lines of a multi-line decision" },
  { name: "reviews", inputHint: "[--show <n>] | --accept <n> [--expect-commit <sha>] | [--role <id>[,<id>...]] [--status <state>[,<state>...]] [--grep <text>]", description: "list the post-merge review queue — narrowed by --role, --status or --grep — show one entry in full, or accept one unreviewed" },
  { name: "report", inputHint: "[--days <n> | --since <duration> [--until <duration>]] [--role <id>[,<id>...]] [--failures]", description: "the usage report — tokens, runs, cost and commits per day over the last 14 days or --days <n>, or a trailing window with --since/--until, narrowed by --role, or the failure digest with --failures" },
  { name: "doctor", inputHint: "[<check>...] [--problems]", description: "the health report — every check, or only the named ones, with the routing table and verdict, or only the warn and fail rows with --problems" },
  { name: "history", inputHint: "[--role <id>[,<id>...]] [-n <count>] [--since <duration> [--until <duration>]] [--grep <text>] [--result <class>[,<class>...]] [--model <selector>[,...]] [--summary] [--by role|model]", description: "completed runs, newest first — one row per run with outcome, tokens/cost and summary, narrowed by role, count, trailing window, text, result class or model, or a per-role or per-model tally with --summary" },
];

/** The session context a command runs against: the checkout's root and whether it is
 * initialized (the flag `/init` flips, and the one availability input besides liveness). */
export interface CommandContext {
  root: string;
  initialized: boolean;
}

/** Which commands the session offers now. An uninitialized session offers only `/help`,
 * `/init` and `/status` (D10); an initialized one offers everything but `/init`, and `/start`
 * only while the team is down — picking `running` covers the rest. */
export function availableCommandNames(ctx: CommandContext, deps: TeamControlDeps): string[] {
  if (!ctx.initialized) return ["help", "init", "status"];
  const names = COMMANDS.map((c) => c.name).filter((n) => n !== "init");
  if (deps.readLiveness(ctx.root).state === "down") return names;
  return names.filter((n) => n !== "start");
}

/** The wire's `availableCommands` list for the context: table rows in offer order. */
export function availableCommands(
  ctx: CommandContext,
  deps: TeamControlDeps,
): { name: string; description: string; inputHint: string }[] {
  const offered = new Set(availableCommandNames(ctx, deps));
  return COMMANDS.filter((c) => offered.has(c.name)).map(({ name, description, inputHint }) => ({
    name,
    description,
    inputHint,
  }));
}

/** The `/help` listing: the offered commands with their argument shapes, plus the rule plain
 * text follows today. */
export function helpText(ctx: CommandContext, deps: TeamControlDeps): string {
  const offered = COMMANDS.filter((c) => availableCommandNames(ctx, deps).includes(c.name));
  const lines = offered.map((c) => `  /${c.name}${c.inputHint ? ` ${c.inputHint}` : ""} — ${c.description}`);
  return ["Commands:", ...lines].join("\n");
}

const HANDLERS: Record<string, CommandHandler> = {
  help: async (_rest, ctx, deps) => helpText(ctx, deps),
  status: statusHandler,
  init: initHandler,
  start: startHandler,
  stop: stopHandler,
  pause: pauseHandler,
  resume: resumeHandler,
  wake: wakeHandler,
  abort: abortHandler,
  // A complete `/prompt <role> <text>` in an offered session never reaches here — the server
  // takes it into a prompt turn first — so this arm answers only the shape error (and the
  // offer check above answers the unavailable one).
  prompt: async () => { throw new Error("prompt takes a role and text"); },
  inbox: inboxHandler,
  plan: fileBacklogHandler("plan"),
  bug: fileBacklogHandler("bug"),
  backlog: backlogHandler,
  questions: questionsHandler,
  answer: answerHandler,
  reviews: reviewsHandler,
  report: reportHandler,
  doctor: doctorHandler,
  history: historyHandler,
};

/** Runs one `/name <args>` prompt: the handler's single reply, or the wording of a bad
 * argument. An unavailable name answers why it is not offered; an unknown one answers with
 * the closest command's suggestion. */
export async function runAcpCommand(
  text: string,
  ctx: CommandContext,
  deps: TeamControlDeps,
): Promise<string> {
  const trimmed = text.trim();
  const newlineAt = trimmed.indexOf("\n");
  // Part 7: the command's words are the first line's; the later lines ride to the handler as
  // the body (`/plan <title>` + body lines), one entry each, kept as typed.
  const bodyLines = newlineAt < 0 ? [] : trimmed.slice(newlineAt + 1).split(/\r?\n/);
  const words = (newlineAt < 0 ? trimmed : trimmed.slice(0, newlineAt)).split(/\s+/).filter((w) => w !== "");
  const name = (words[0] ?? "").replace(/^\//, "");
  if (!(name in HANDLERS)) {
    const suggestion = suggestClosest(name, COMMANDS.map((c) => c.name));
    return `Unknown command: /${name}${didYouMean(suggestion)} — /help lists what works now.`;
  }
  if (!availableCommandNames(ctx, deps).includes(name)) {
    if (name === "init") return "This checkout is already initialized — /init runs once.";
    if (name === "start") return "The team is already running — /start only applies while it is down.";
    return `/${name} is not offered in this session — /help lists what works now.`;
  }
  return HANDLERS[name]!(words.slice(1), ctx, deps, bodyLines);
}

/** The mode picker's mapping (D12, plans/paseo-acp.md part 6): `stopped` stops now, `running`
 * launches when down and resumes when paused, `paused` pauses and is refused while the team
 * is stopped. Answers the new current mode id and the one reply line; an elsewhere lease or
 * the paused-while-stopped refusal throws (the RpcError the session answers with). */
export async function applyAcpMode(
  modeId: string,
  ctx: CommandContext,
  deps: TeamControlDeps,
): Promise<{ currentModeId: "running" | "paused" | "stopped"; reply: string }> {
  const l = deps.readLiveness(ctx.root);
  const up = l.state === "running" || l.state === "restarting";
  if (modeId === "stopped") {
    if (!up) return { currentModeId: "stopped", reply: stopReply("not running") };
    return { currentModeId: "stopped", reply: stopReply(await withCliWording(ctx.root, () => deps.stopNow(ctx.root))) };
  }
  if (modeId === "running") {
    if (l.state === "elsewhere") throw elsewhereError(l);
    if (!up) return { currentModeId: "stopped", reply: startReply(await deps.startTeam(ctx.root)) };
    if (deps.readPaused(ctx.root)) {
      deps.resumeEveryone(ctx.root);
      return { currentModeId: "running", reply: "The team runs again." };
    }
    return { currentModeId: "running", reply: "The team is already running." };
  }
  // paused
  if (!up)
    throw new RpcError(INVALID_PARAMS_CODE, "the team is stopped; pick running to start it");
  deps.pauseEveryone(ctx.root);
  return { currentModeId: "paused", reply: "Paused the team — it holds between runs." };
}
