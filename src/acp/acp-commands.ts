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
import { readEvents } from "../events/event-read.js";
import { writeBytesAtomic } from "../files/files.js";
import { parseDurationFlag, parseRoleFlag, parseRoleListFlag, rejectFlagLookingValue, rejectRepeatFlag, failOverDurationCap } from "../cli/cli-args.js";
import { renderActiveListText, renderShownBacklogText } from "../cli/cli-backlog-view.js";
import {
  PAUSE_FOR_MAX_MS,
  cancelWakeAt,
  listWakes,
  renderWakeList,
  cancelScheduledStopMessage,
  requestAbort,
  requestAbortAll,
  requestScheduledStop,
  requestWake,
  stopTeamNow,
  wakeFailureClause,
  wakeQuestionAskerGuarded,
  type AskerWakeResult,
  type RequestResult,
} from "../operator/operator-intent.js";
import { fileBacklogEntry, type FileEntryOutcome } from "../backlog/backlog-file-entry.js";
import { releaseEntry, liftedNotePhrase } from "../backlog/backlog-release.js";
import { cancelledClaimNote, holdAt, stillHeldNote } from "../backlog/backlog-eligibility.js";
import { OPERATOR_FILE_KINDS, cancelBug, cancelPlan } from "../backlog/backlog-write.js";
import { plannedPlanEntries } from "../backlog/backlog.js";
import { entryKey, plansReleasedBy, releasedPartsNote } from "../backlog/backlog-parts.js";
import { allLiveClaims } from "../runner/runner-state-load.js";
import {
  answeredQuestionAt,
  answeredQuestionCount,
  answeredQuestionList,
  questionAgeSuffix,
  questionListPayload,
  renderShownQuestion,
  tryAnswerQuestion,
  UNCLOSED_FENCE_MESSAGE,
  type AnswerOutcome,
} from "../backlog/backlog-question-answer.js";
import { commitOperatorBacklogEdit } from "../backlog/backlog-commit.js";
import { retireBug, retirePlan } from "../backlog/backlog-write-retire.js";
import { readAnnotatedPostReviews, readPostReviews } from "../review/post-merge-review.js";
import { acceptPostReview as acceptQueuedPostReview } from "../review/post-merge-review-accept.js";
import { renderPostReviews, renderPostReviewDetail } from "../review/post-merge-review-render.js";
import { renderWholeInbox } from "../inbox/prompt-commands.js";
import { cancelRolePrompt } from "../inbox/inbox-cancel.js";
import { movePromptToBottom, movePromptToTop } from "../inbox/inbox-top.js";
import { promptPreview } from "../inbox/inbox.js";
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
import { INSTANCE_ROLES } from "../roles/runner-ids.js";
import { formatClock, humanUntil } from "../text/datetime.js";
import { suggestClosest, didYouMean } from "../text/suggest.js";
import { durationLabel } from "../text/duration.js";
import { shortSha } from "../text/format.js";
import { parsePositiveInt, textOr } from "../text/text.js";
import { listChangedSentence, validPositionRange } from "../text/phrases.js";
import { CliExit, fail, rolledBackSentence, runInCliIo, type CliIo } from "../terminal.js";
import { INVALID_PARAMS_CODE, RpcError } from "./acp-rpc.js";
import { elsewhereError, todaySpendLine } from "./acp-session-open.js";

/** The cores a command (or the mode picker) drives; the server defaults them to the product's
 * own and the tests replace them one by one. */
export interface TeamControlDeps {
  /** This checkout's team reading (src/team/team-liveness.ts). */
  readLiveness: (root: string) => TeamLiveness;
  /** Is the team-wide pause marker standing (src/team/team-state.ts). */
  readPaused: (root: string) => boolean;
  /** The detached launch (part 2b's startTeamDetached), called with no flags. */
  startTeam: (root: string) => Promise<DetachedStartOutcome>;
  /** The immediate stop (operator-intent's stopTeamNow, shared with `tumwater stop`). */
  stopNow: (root: string) => "signalled" | "gone" | "not running";
  /** The scheduled stop (operator-intent's requestScheduledStop). */
  scheduleStop: (root: string, inMs: number) => RequestResult;
  /** The scheduled stop's cancel (operator-intent's cancelScheduledStopMessage, the CLI's
   * `tumwater stop --cancel`, the dashboard's Cancel badge and the TUI's Ctrl+Q); needs no
   * live team. */
  cancelScheduledStop: (root: string) => string;
  /** pauseTeam with an optional deadline. */
  pauseEveryone: (root: string, untilMs?: number) => boolean;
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
  /** requestAbort over one resolved role. */
  abortRole: (root: string, role: string) => RequestResult;
  /** requestAbortAll over the whole team — one abort marker per enabled runner. */
  abortAllRoles: (root: string) => RequestResult;
  /** The status snapshot `/status` renders (src/status/status-data.ts). */
  readStatus: (root: string) => Promise<StatusSnapshot>;
  /** The CLI's unscoped `prompt --list` prose: the whole team's queue as one rendered list
   * (renderWholeInbox), the empty-inbox line included — the reply `/inbox` gives. */
  listInbox: (root: string) => string;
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
  /** The CLI's active-list prose for one kind's queue — the text `tumwater bug --list` and
   * `tumwater plan --list` print (src/cli/cli-backlog-view.ts renderActiveListText, over the
   * CLI's own list scan); the `/plan --list` and `/bug --list` replies answer it verbatim,
   * `flags` the words after `--list` that scan narrows the queue with. */
  listBacklog: (root: string, kind: "bug" | "plan", flags: readonly string[]) => string;
  /** The CLI's `--show` prose for one kind's nth active entry — the text `tumwater plan --show
   * <n>` prints (src/cli/cli-backlog-view.ts renderShownBacklogText, over the CLI's own show
   * read and renderer); the `/plan --show <n>` and `/bug --show <n>` replies answer it, the
   * not-found sentence for a past-the-end position included. */
  showBacklog: (root: string, kind: "bug" | "plan", n: number) => string;
  /** The CLI's `plan --cancel <n>` / `bug --cancel <n>` write without its `--expect-title`
   * guard: cancelPlan/cancelBug (src/backlog/backlog-write.ts) remove the nth entry from the
   * file outright — no record kept — then the file commits on main under
   * `tumwater(operator): Cancel <kind>: <title>`, waking no role. `workingOn` names the role a
   * live claim holds the entry for (snapshotted before the removal), `released` the planned parts
   * the removal freed (computed after it). An out-of-range position throws the core's locateEntry
   * refusal. */
  cancelBacklog: (root: string, kind: "bug" | "plan", n: number) => Promise<{ file: string; title: string; committed: boolean; workingOn: string | null; released: { position: number; title: string }[] }>;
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
  /** The open-questions list `/questions` renders and `/answer` checks its number against
   * (questionListPayload); the optional pattern and role scope narrow the list through the
   * payload's own filterOpen, kept rows keeping their unfiltered file-order numbers. */
  readOpenQuestions: (root: string, pattern?: string, roles?: readonly string[]) => ReturnType<typeof questionListPayload>;
  /** The CLI's `questions --answered` list prose over the whole answered section —
   * answeredQuestionList through answeredQuestionCount's count, newest first, the "no answered
   * questions" empty line included; the CLI-only `-n` shows-more tail never rides it. */
  listAnsweredQuestions: (root: string) => string;
  /** The CLI's `questions --show <n> --answered` prose: the nth newest answered question in full
   * (answeredQuestionAt + renderShownQuestion), or null past the end. */
  showAnsweredQuestion: (root: string, n: number) => string | null;
  /** Records the answer to the nth open question, expecting the title the list showed so a
   * list that moved since `/questions` refuses (tryAnswerQuestion, the decision folded to
   * one line as `questions answer` folds it). */
  recordQuestionAnswer: (root: string, n: number, decision: string, expectedTitle: string) => AnswerOutcome;
  /** Wakes the role that asked a question once its answer is recorded
   * (wakeQuestionAskerGuarded): `wake` the confirmation, null when the asker is unknown or not
   * a role here; `failure` the error message when the wake request itself could not be written. */
  wakeAsker: (root: string, title: string) => AskerWakeResult;
  /** Commits one operator backlog write on main (commitOperatorBacklogEdit; never throws);
   * false when the commit failed and the file rolled back to HEAD. */
  commitOperatorEdit: (root: string, file: string, subject: string) => Promise<boolean>;
  /** The CLI's `tumwater reviews` one-shot list prose: the whole queue annotated with the
   * runners' reviewing state and rendered through renderPostReviews — the empty-queue line
   * included — the reply `/reviews` gives. */
  listPostReviews: (root: string) => string;
  /** The CLI's `tumwater reviews --show <n>` prose over the queue's nth entry —
   * renderPostReviewDetail's text, the ACP family's past-the-end sentence included — the reply
   * `/reviews --show <n>` gives. */
  showPostReview: (root: string, n: number) => string;
  /** The CLI's `tumwater reviews --accept <n>` move over the queue's nth entry: retire it as
   * accepted unreviewed (acceptPostReview, the core the CLI shell runs), an optional expected
   * commit pinning the position to the entry the list printed — the accepted line on success,
   * the CLI's out-of-range, list-changed and already-merged refusals thrown. */
  acceptPostReview: (root: string, n: number, expectCommit?: string) => string;
}

/** The production cores: the product's own reads and marker writers. */
export function defaultTeamControlDeps(): TeamControlDeps {
  return {
    readLiveness: teamLiveness,
    readPaused: isTeamPaused,
    startTeam: (root) => startTeamDetached(root, []),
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
    abortRole: requestAbort,
    abortAllRoles: requestAbortAll,
    readStatus: snapshot,
    listInbox: renderWholeInbox,
    cancelInboxAt,
    topInboxAt,
    bottomInboxAt,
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
    listBacklog: renderActiveListText,
    showBacklog: renderShownBacklogText,
    cancelBacklog: cancelBacklogOutcome,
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
    readOpenQuestions: questionListPayload,
    listAnsweredQuestions: (root) => answeredQuestionList(root, answeredQuestionCount(root)),
    showAnsweredQuestion: (root, n) => {
      const answered = answeredQuestionAt(root, n);
      return answered === null ? null : renderShownQuestion(answered);
    },
    recordQuestionAnswer: (root, n, decision, expectedTitle) => tryAnswerQuestion(root, n, decision, expectedTitle),
    wakeAsker: wakeQuestionAskerGuarded,
    commitOperatorEdit: commitOperatorBacklogEdit,
    listPostReviews: (root) => renderPostReviews(readAnnotatedPostReviews(root), undefined, Date.now()),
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
  { name: "status", inputHint: "", description: "team liveness, roles, spend, inbox, open questions, merge queue, scheduled wakes, stops, last merges" },
  { name: "init", inputHint: "<brief> | --adopt | --copy", description: "initialize this checkout" },
  { name: "start", inputHint: "", description: "start the team when it is down" },
  { name: "stop", inputHint: "[in <duration> | --cancel]", description: "stop the team now, or at a time, or drop the scheduled stop" },
  { name: "pause", inputHint: "[<role…>] [for <duration>]", description: "pause the team or the named roles" },
  { name: "resume", inputHint: "[<role…>]", description: "resume the team or the named roles" },
  { name: "wake", inputHint: "[--list | --cancel <n>] [--role <id>[,<id>...]] | <role…> | all [in <duration>]", description: "wake roles now, or at a time, or list the pending scheduled wakes or drop one, narrowed by role" },
  { name: "abort", inputHint: "<role…> | all", description: "abort the named roles' runs, or every role's" },
  { name: "prompt", inputHint: "<role> <text>", description: "queue a prompt for one role" },
  { name: "inbox", inputHint: "[cancel <role> <n> | top <role> <n> | bottom <role> <n>]", description: "list the prompts queued for every role, or cancel one, or move one to the front or back" },
  { name: "plan", inputHint: "[--list [--grep <text> | --ready | --held | --older-than <days>] | --show <n> | --retire <n> [--reason <text>] | --release <n> | --cancel <n>] | <title> + body lines", description: "file a plan under PLANS.md ## Planned, or --list the queue, or --show one in full, or --retire one as closed without being built, or release a held one, or --cancel one as deleted with no record kept" },
  { name: "bug", inputHint: "[--list [--grep <text> | --ready | --held | --older-than <days>] | --show <n> | --retire <n> [--reason <text>] | --release <n> | --cancel <n>] | <title> + body lines", description: "file a bug under BUGS.md ## Open, or --list the queue, or --show one in full, or --retire one as closed without being fixed, or release a held one, or --cancel one as deleted with no record kept" },
  { name: "questions", inputHint: "[--show <n>] | [--grep <text>] [--role <id>[,<id>...]] | --answered", description: "list the open questions — narrowed by --grep or --role — or show one in full, or list the answered questions newest-first (--show <n> --answered shows one in full)" },
  { name: "answer", inputHint: "<n> <decision>", description: "answer the nth open question" },
  { name: "reviews", inputHint: "[--show <n>] | --accept <n> [--expect-commit <sha>]", description: "list the post-merge review queue, show one entry in full, or accept one unreviewed" },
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

/** Runs a handler whose arguments parse through the CLI's own `fail()` wording: inside a
 * `runInCliIo` scope a bad argument throws `CliExit` after `fail()` writes its line, and the
 * captured line (minus the `tumwater: ` prefix) becomes the reply. */
async function withCliWording<T>(root: string, fn: () => Promise<T> | T): Promise<T> {
  const lines: string[] = [];
  const io: CliIo = { cwd: root, out: () => {}, err: (line) => { lines.push(line); } };
  try {
    return await runInCliIo(io, fn);
  } catch (err) {
    if (err instanceof CliExit) {
      const last = lines[lines.length - 1] ?? "";
      throw new Error(last.replace(/^tumwater: /, "").replace(/\n$/, ""));
    }
    throw err;
  }
}

/** The `/help` listing: the offered commands with their argument shapes, plus the rule plain
 * text follows today. */
export function helpText(ctx: CommandContext, deps: TeamControlDeps): string {
  const offered = COMMANDS.filter((c) => availableCommandNames(ctx, deps).includes(c.name));
  const lines = offered.map((c) => `  /${c.name}${c.inputHint ? ` ${c.inputHint}` : ""} — ${c.description}`);
  return ["Commands:", ...lines].join("\n");
}

/** The role ids one `--role`-shaped word accepts: the CLI's own resolver, so an unknown id
 * replies with the CLI's "unknown role" wording (valid ids plus the typo suggestion). */
async function resolveRoleWord(root: string, word: string, deps: TeamControlDeps): Promise<string> {
  return withCliWording(root, () => parseRoleFlag(["--role", word], deps.knownRoleIds(root)) ?? "");
}

/** The role words `/pause` and `/resume` accept: `resolveRoleWord` plus the instance-1 pause
 * key (`feature-1`, `bugfix-1`) — the key the streak gate and the dashboard's row pause write,
 * which `knownRoleIds` lacks because instance 1 is the bare id. The CLI's pause/resume take it
 * through the same `${base}-1` check; wake and abort keep `resolveRoleWord` alone, as the CLI
 * refuses the instance key there too. */
async function resolvePauseRoleWord(root: string, word: string, deps: TeamControlDeps): Promise<string> {
  if ([...INSTANCE_ROLES].some((base) => word === `${base}-1`)) return word;
  return resolveRoleWord(root, word, deps);
}

/** `/stop`'s three answers, shared by the command and the mode picker: not running says so, a
 * delivered SIGTERM says in-flight runs are aborted and resumed at the next start (the plan's
 * sentence), and a pid gone before the signal arrived is already stopped. */
function stopReply(outcome: "signalled" | "gone" | "not running"): string {
  if (outcome === "signalled")
    return "Stop requested — in-flight runs are aborted and resumed at the next start.";
  if (outcome === "gone") return "The orchestrator exited before the stop signal arrived — nothing is running.";
  return "The team is not running — nothing to stop.";
}

/** `/start`'s answer from a launch outcome: the failure's reason and the log's last lines, or
 * the backgrounded start with its supervisor pid. */
function startReply(outcome: DetachedStartOutcome): string {
  if (outcome.status === "failed")
    return `The team did not start: ${outcome.reason ?? "no reason recorded"}.\nStart log (last lines):\n` +
      (outcome.tail ?? "(the start log could not be read)");
  const pid = outcome.pid === undefined ? "" : ` (supervisor pid ${outcome.pid})`;
  return `Started the Tumwater team in the background${pid}.`;
}

/** `/status`'s rendering of a snapshot: the liveness line (the elsewhere and restarting
 * sentences the header uses), the running-role count, spend against the cap, the inbox, the
 * open questions, the merge queue's depth, the pending scheduled wakes — the earliest
 * wake's roles and clock, or the none-pending sentence — and the run-stop deadline (ahead or
 * passed). */
export function statusText(s: StatusSnapshot): string {
  const lines: string[] = [];
  if (s.running) lines.push(`Tumwater team: running${s.pid === undefined ? "" : ` (pid ${s.pid})`}.`);
  else if (s.teamLiveness?.state === "elsewhere")
    lines.push(`Tumwater team: running in ${s.teamLiveness.root ?? "another checkout"} on ` +
      `${s.teamLiveness.branch ?? "another branch"}.`);
  else if (s.teamLiveness?.state === "restarting") lines.push("Tumwater team: restarting onto a new build.");
  else lines.push("Tumwater team: not running.");
  const running = s.roles.filter((r) => r.running === true).length;
  lines.push(`Roles: ${running} of ${s.roles.length} running.`);
  lines.push(todaySpendLine(s.budget));
  lines.push(`Inbox: ${s.inbox} ${s.inbox === 1 ? "prompt" : "prompts"} queued.`);
  lines.push(`Open questions: ${s.questions}.`);
  lines.push(`Merge queue: ${s.mergeQueue.depth} ${s.mergeQueue.depth === 1 ? "change" : "changes"} waiting.`);
  // The wakes line reads the snapshot's own `scheduledWakes` — earliest-first per
  // status-types.ts's field doc, so the head is the earliest wake and the line needs no
  // second field read. A non-instant stamp reads as the em dash per formatClock's contract.
  const wakes = s.scheduledWakes ?? [];
  const head = wakes[0];
  if (head === undefined) lines.push("Scheduled wakes: none pending.");
  else lines.push(`Scheduled wakes: ${wakes.length} pending — earliest ${head.roles.join(", ")} at ${formatClock(head.atMs)}.`);
  if (s.runStopsAt !== undefined) {
    const now = Date.now();
    lines.push(s.runStopsAt > now ? `Stops in ${humanUntil(s.runStopsAt, now)}.` : "Stopping.");
  }
  return lines.join("\n");
}

/** The `Last merges:` section `/status` appends after the snapshot lines: the newest three
 * `merged` events newest-first as `<shortSha> — <summary>` lines, or the one line that says
 * none are logged. A pure read over the event log — a missing or unreadable log reads as
 * none, and the handler calls it directly: the read rides no deps seam. */
function lastMergesSection(root: string): string {
  // The merged-owner lookup's 2000-event tail (event-read.ts's mergingRoleOf; its
  // MERGED_EVENT_TAIL is module-private) — the family's precedent for finding recent merged
  // events, and the same read the tumwater_status tool's status text applies. The reverse
  // makes the list newest-first; for equal stamps the later-appended leads (the log's
  // order reversed), as the lookup's and the tool's do.
  const merges = readEvents(root, 2000)
    .reverse()
    .filter((ev) => ev.type === "merged" && typeof ev.commit === "string")
    .slice(0, 3);
  if (merges.length === 0) return "Last merges: none yet.";
  const lines = ["Last merges:"];
  // The Failures view's merged-row shape: the 8-character abbreviation, then the summary —
  // textOr, the event feed's one home for a torn or hand-edited field: a missing summary is read
  // as "?", never String(undefined), on this operator-facing line, as the tool's merged rows do.
  for (const ev of merges) lines.push(`${shortSha(ev.commit)} — ${textOr(ev.summary)}`);
  return lines.join("\n");
}

/** A duration word parsed and capped exactly as the CLI's own windowed flags parse it —
 * parseDurationFlag's wording, then the shared PAUSE_FOR_MAX_MS ceiling — under the CLI
 * wording seam the handlers ride. Used by /pause's for, /stop's in and /wake's in. */
async function parseCappedDurationMs(
  root: string,
  label: string,
  raw: string | undefined,
): Promise<number> {
  return withCliWording(root, () => {
    const parsed = parseDurationFlag(label, raw);
    failOverDurationCap(label, parsed, PAUSE_FOR_MAX_MS);
    return parsed;
  });
}

/** The timed-pause pair `/pause … for <duration>` parses to: the ms as typed (for the reply's
 * phrase) and the marker deadline (ms epoch, for the core). Capped at the CLI's own ceiling. */
function parseForDuration(root: string, raw: string | undefined): Promise<{ ms: number; untilMs: number }> {
  return parseCappedDurationMs(root, "pause --for", raw).then((ms) => ({ ms, untilMs: Date.now() + ms }));
}

/** `/init`'s argument split: exactly one of a brief, `--adopt` or `--copy`, nothing else. */
function parseInitWords(root: string, rest: string[]): Promise<{ brief: string | null; adopt: boolean; copy: boolean }> {
  return withCliWording(root, () => {
    const adopt = rest.includes("--adopt");
    const copy = rest.includes("--copy");
    const briefWords = rest.filter((w) => w !== "--adopt" && w !== "--copy");
    if ((adopt && copy) || ((adopt || copy) && briefWords.length > 0))
      fail("init takes one of a brief, `--adopt` or `--copy`");
    if (!adopt && !copy && briefWords.length === 0)
      fail("init needs a brief, `--adopt` or `--copy`");
    return { brief: briefWords.length > 0 ? briefWords.join(" ") : null, adopt, copy };
  });
}

/** Reads a rest word as a 1-based position through parsePositiveInt — the one definition of a
 * valid position across every input surface: plain decimal, no zero padding, exactly
 * representable, at least 1. A zero-padded or past-exact word refuses here as the CLI's own
 * position flags refuse it. The caller owns the shape checks around it (rest length, verb
 * word) and the refusal sentence; an unreadable word is null. */
function positionFromWord(raw: string | undefined): number | null {
  return raw === undefined ? null : parsePositiveInt(raw);
}

/** The trailing sentences a successful `/init` adds: the team start (or the elsewhere
 * refusal, which becomes the reply) after the checkout flips to initialized. */
async function initTail(ctx: CommandContext, deps: TeamControlDeps): Promise<string> {
  const l = deps.readLiveness(ctx.root);
  if (l.state === "elsewhere") throw elsewhereError(l);
  if (l.state === "running" || l.state === "restarting")
    return "Initialized the checkout — the team is already running here.";
  const outcome = await deps.startTeam(ctx.root);
  return `Initialized the checkout. ${startReply(outcome)}`;
}

/** One command's handler: the words after `/name` on the command's first line, the context,
 * the cores, the command's later lines (the `/plan`/`/bug` body — empty for a one-line
 * command), and the reply. */
type CommandHandler = (rest: string[], ctx: CommandContext, deps: TeamControlDeps, bodyLines: string[]) => Promise<string>;

/** `/status`: one snapshot rendered, with the Last merges section appended after it. */
const statusHandler: CommandHandler = async (_rest, ctx, deps) =>
  statusText(await deps.readStatus(ctx.root)) + "\n" + lastMergesSection(ctx.root);

/** `/start`: the detached launch when the team is down; the picker's `running` is the same
 * core, and an elsewhere lease refuses before anything is written. */
const startHandler: CommandHandler = async (_rest, ctx, deps) => {
  const l = deps.readLiveness(ctx.root);
  if (l.state === "elsewhere") throw elsewhereError(l);
  if (l.state === "running" || l.state === "restarting") return "The team is already running.";
  return startReply(await deps.startTeam(ctx.root));
};

/** `/stop [in <duration> | --cancel]`: the scheduled stop when timed (the CLI's duration
 * wording and cap carry over), the immediate SIGTERM for the bare form, or the scheduled stop
 * dropped when `--cancel` stands alone. */
const stopHandler: CommandHandler = async (rest, ctx, deps) => {
  if (rest.length === 0) return stopReply(await withCliWording(ctx.root, () => deps.stopNow(ctx.root)));
  if (rest.length === 1 && rest[0] === "--cancel") return deps.cancelScheduledStop(ctx.root);
  if (rest.length === 2 && rest[0] === "in") {
    const ms = await parseCappedDurationMs(ctx.root, "stop --in", rest[1]);
    const result = deps.scheduleStop(ctx.root, ms);
    return result.ok ? result.message : result.error;
  }
  throw new Error("stop takes `in <duration>` or `--cancel` on its own");
};

/** `/pause [<role…>] [for <duration>]` and `/resume [<role…>]`: the team or the named roles,
 * over the same marker cores the CLI writes. Every role word resolves before any marker write
 * (the wakeHandler Promise.all shape), so an unknown id writes nothing. Role words take the
 * CLI's pause reach — the instance-1 pause key included, resolvePauseRoleWord. */
const pauseHandler: CommandHandler = async (rest, ctx, deps) => {
  const forIdx = rest.indexOf("for");
  const roleWords = forIdx === -1 ? rest : rest.slice(0, forIdx);
  if (forIdx !== -1 && (forIdx === rest.length - 1 || rest.length > forIdx + 2))
    throw new Error("pause takes at most `for <duration>` after the role");
  const timed = forIdx !== -1 ? await parseForDuration(ctx.root, rest[forIdx + 1]) : null;
  const forClause = timed === null ? "" : ` for ${durationLabel(timed.ms)} — it resumes automatically.`;
  if (roleWords.length === 0) {
    const changed = deps.pauseEveryone(ctx.root, timed?.untilMs);
    return changed ? `Paused the team.${forClause}` : "The team is already paused.";
  }
  const roles = await Promise.all(roleWords.map((w) => resolvePauseRoleWord(ctx.root, w, deps)));
  return roles
    .map((role) => {
      const changed = deps.pauseOneRole(ctx.root, role, timed?.untilMs);
      return changed
        ? `Paused ${role} — it starts no new runs.${forClause}`
        : `${role} is already paused.`;
    })
    .join("\n");
};

/** `/resume [<role…>]`: lift the named roles' pauses or the team marker; idempotent. Role words
 * take the CLI's pause reach, the instance-1 pause key included (resolvePauseRoleWord). */
const resumeHandler: CommandHandler = async (rest, ctx, deps) => {
  if (rest.length === 0)
    return deps.resumeEveryone(ctx.root) ? "The team runs again." : "The team was not paused.";
  const roles = await Promise.all(rest.map((w) => resolvePauseRoleWord(ctx.root, w, deps)));
  return roles
    .map((role) => (deps.resumeOneRole(ctx.root, role) ? `Resumed ${role}.` : `${role} was not paused.`))
    .join("\n");
};

/** The one usage sentence a `/wake` rest carrying `--list` or `--cancel` that is not a valid
 * `--list` or `--cancel <n>` (optionally with one `--role <id>[,<id>...]`) answers with:
 * names the forms and the role/`all`/`in <duration>` forms they sit beside. */
const WAKE_FORMS_SENTENCE =
  "wake takes `--list` or `--cancel <n>` on its own, optionally narrowed by `--role <id>[,<id>...]` — the pending scheduled wakes — or role ids or `all`, with an optional `in <duration>`";

/** The sentence a `--role` with no value in a `/wake` `--list`/`--cancel` rest answers with. */
const WAKE_ROLE_VALUE_SENTENCE = "--role needs role ids: `--role <id>[,<id>...]`";

/** `/wake [--list | --cancel <n>] [--role <id>[,<id>...]] | <role…>|all [in <duration>]`: the
 * resolved roles now, or scheduled when the argument list ends in `in <duration>` — a trailing
 * `in` token plus one duration token; a role id is never `in` and `all` is the whole-team
 * keyword, so the suffix is unambiguous. `all` stands alone and a trailing `in` always carries
 * its duration: a bare trailing `in` or role words beside `all` refuse with a usage sentence
 * and wake nothing. The duration parses and caps through the CLI's wording exactly as `/stop`'s
 * arm does; the scheduled answer is requestWakeOutcome's scheduled confirmation, verbatim.
 * `--list` and `--cancel <n>` optionally take one `--role <id>[,<id>...]` in either order —
 * the CLI's own scoped prose through the two deps — and any other rest carrying either refuses
 * with the usage sentence, reading and recording nothing. */
const wakeHandler: CommandHandler = async (rest, ctx, deps) => {
  if (rest.includes("--list") || rest.includes("--cancel")) {
    return withCliWording(ctx.root, () => {
      let list = false;
      let position: number | null = null;
      let cancel = false;
      let roles: string[] | undefined;
      let leftover = false;
      for (let i = 0; i < rest.length; i++) {
        const word = rest[i] as string;
        if (word === "--list") {
          if (list || cancel) throw new Error(WAKE_FORMS_SENTENCE);
          list = true;
        } else if (word === "--cancel") {
          if (list || cancel) throw new Error(WAKE_FORMS_SENTENCE);
          cancel = true;
          const number = positionFromWord(rest[i + 1]);
          if (number === null) throw new Error(WAKE_FORMS_SENTENCE);
          position = number;
          i++;
        } else if (word === "--role") {
          if (roles !== undefined) throw new Error(WAKE_FORMS_SENTENCE);
          const value = rest[i + 1];
          if (value === undefined || value === "") throw new Error(WAKE_ROLE_VALUE_SENTENCE);
          roles = parseRoleListFlag(["--role", value], deps.knownRoleIds(ctx.root)) ?? undefined;
          i++;
        } else {
          leftover = true;
        }
      }
      if (leftover || (!list && !cancel)) throw new Error(WAKE_FORMS_SENTENCE);
      if (list) return deps.listScheduledWakes(ctx.root, roles);
      return deps.cancelScheduledWake(ctx.root, position as number, roles);
    });
  }
  const timed = rest.length >= 2 && rest[rest.length - 2] === "in";
  if (!timed && rest[rest.length - 1] === "in")
    throw new Error("wake in <duration> needs a duration after `in` — `/wake feature in 45m`");
  const words = timed ? rest.slice(0, -2) : rest;
  if (words.length === 0) throw new Error("wake needs role ids or `all`");
  const inMs = timed
    ? await parseCappedDurationMs(ctx.root, "wake in", rest[rest.length - 1])
    : undefined;
  const ids = deps.knownRoleIds(ctx.root);
  if (words.includes("all")) {
    if (words.length > 1)
      throw new Error("wake takes `all` on its own — the role ids or `all`, not both");
    return deps.wakeRoles(ctx.root, ids, inMs);
  }
  const roles = await Promise.all(words.map((w) => resolveRoleWord(ctx.root, w, deps)));
  return deps.wakeRoles(ctx.root, roles, inMs);
};

/** `/abort <role…>|all`: one marker per named role in order — a refused result's error is the
 * reply, the CLI's fail-fast order — or the whole-team abortAllRoles for `all`, which stands
 * alone: role words beside it refuse with a usage sentence and abort nothing. */
const abortHandler: CommandHandler = async (rest, ctx, deps) => {
  if (rest.length === 0) throw new Error("abort needs role ids or `all`");
  if (rest.includes("all")) {
    if (rest.length > 1)
      throw new Error("abort takes `all` on its own — the role ids or `all`, not both");
    const result = deps.abortAllRoles(ctx.root);
    return result.ok ? result.message : result.error;
  }
  const roles = await Promise.all(rest.map((w) => resolveRoleWord(ctx.root, w, deps)));
  const messages: string[] = [];
  for (const role of roles) {
    const result = deps.abortRole(ctx.root, role);
    if (!result.ok) return result.error;
    messages.push(result.message);
  }
  return roles.length === 1
    ? messages[0]!
    : `abort requested for ${roles.join(", ")} — the running team applies each within ~2s`;
};

/** `/plan <title>` + body lines and `/bug <title>` + body lines (part 7): the shared
 * backlog-file core files, commits and wakes as the dashboard does — never the CLI's
 * fail()-based filePlan/fileBug. The title is the rest of the first line, the body the later
 * lines as typed; the reply names the filed heading and its stamp, answers the core's
 * problem sentence (an empty title, an over-long wake, an unsound body), or — when the
 * commit failed and the core rolled the file back — answers the rolled-back sentence instead
 * of the Filed reply. `/plan --list` and
 * `/bug --list` answer the CLI's active-list prose for the queue instead — read-only, no
 * filing — and the words after `--list` go through the CLI's own list scan (`--grep`,
 * `--ready`, `--held`, `--older-than`); `--done`, `--json`, `-f/--follow` and leftover words
 * refuse with the scan's or the seam's sentence. `/plan --show <n>` and
 * `/bug --show <n>` answer the CLI's show prose for the nth active entry instead — read-only
 * like `--list` — and any rest that is not exactly `--show <n>` refuses with the usage sentence.
 * `/plan --retire <n> [--reason <text>]` and the bug twin move the nth active entry to the
 * kind's closed section as a retired record over the CLI's retire write, committing the file on
 * main; any other rest carrying `--retire` refuses with the usage sentence, recording nothing.
 * `/plan --release <n>` and `/bug --release <n>` lift the nth entry's hold instead — the dep's
 * released line, its still-held note or its wake — and every other rest carrying `--release`
 * refuses with the usage sentence, recording nothing. `/plan --cancel <n>` and the bug twin
 * delete the nth entry outright — the CLI's cancelled line, the claim note and the released
 * parts note as further lines — and every other rest carrying `--cancel` refuses with the usage
 * sentence, recording nothing. */
const fileBacklogHandler = (kind: "bug" | "plan"): CommandHandler =>
  async (rest, ctx, deps, bodyLines) => {
    if (rest[0] === "--list") {
      return withCliWording(ctx.root, () => deps.listBacklog(ctx.root, kind, rest.slice(1)));
    }
    if (rest[0] === "--show") {
      const number = positionFromWord(rest[1]);
      if (number === null || rest.length !== 2)
        throw new Error(`${kind} --show takes a position: /${kind} --show <n>`);
      return deps.showBacklog(ctx.root, kind, number);
    }
    if (rest.includes("--retire")) {
      const number = positionFromWord(rest[1]);
      const withReason = rest.length >= 4 && rest[2] === "--reason";
      if (number === null || !(rest.length === 2 || withReason))
        throw new Error(`${kind} --retire takes a position: /${kind} --retire <n> [--reason <text>]`);
      return withCliWording(ctx.root, async () => {
        // A flag-shaped first reason word is a slipped flag, not prose — refuse it with the
        // CLI's peelValuedFlag wording; every word after it still joins as the reason.
        let reason: string | undefined;
        if (withReason) {
          rejectFlagLookingValue(`${kind} --retire --reason`, rest[3]);
          reason = rest.slice(3).join(" ");
        }
        const retired = await deps.retireBacklog(ctx.root, kind, number, reason);
        if (!retired.committed)
          return rolledBackSentence(
            "Retire",
            retired.file,
            `the entry stands in its section; redo it with /${kind} --retire <n>.`,
          );
        return `retired ${kind} in ${retired.file}: ${retired.title}`;
      });
    }
    if (rest.includes("--release")) {
      const number = rest.length === 2 && rest[0] === "--release" ? positionFromWord(rest[1]) : null;
      if (number === null)
        throw new Error(`${kind} --release takes a position on its own — the held entry it lifts: /${kind} --release <n>`);
      return withCliWording(ctx.root, () => deps.releaseBacklog(ctx.root, kind, number));
    }
    if (rest.includes("--cancel")) {
      const number = rest.length === 2 && rest[0] === "--cancel" ? positionFromWord(rest[1]) : null;
      if (number === null)
        throw new Error(`${kind} --cancel takes a position: /${kind} --cancel <n>`);
      return withCliWording(ctx.root, async () => {
        const cancelled = await deps.cancelBacklog(ctx.root, kind, number);
        if (!cancelled.committed)
          return rolledBackSentence(
            "Cancel",
            cancelled.file,
            `the entry stands in its section; redo it with /${kind} --cancel <n>.`,
          );
        const lines = [`cancelled ${kind} in ${cancelled.file}: ${cancelled.title}`];
        const claim = cancelledClaimNote(cancelled.workingOn);
        if (claim !== "") lines.push(claim);
        const freed = releasedPartsNote(cancelled.released);
        if (freed !== "") lines.push(freed);
        return lines.join("\n");
      });
    }
    const outcome = await deps.fileBacklogEntry(ctx.root, kind, rest.join(" "), bodyLines.join("\n"));
    if (outcome.status === "problem") return outcome.problem;
    if (!outcome.committed)
      return rolledBackSentence(
        "Filing",
        outcome.file,
        `the entry is discarded; re-file it with /${kind} <title> + body lines.`,
      );
    const section = kind === "plan" ? "PLANS.md ## Planned" : "BUGS.md ## Open";
    return `Filed ${kind}: ${outcome.title} — ${section} (${outcome.stamp}).`;
  };

/** The `--release <n>` core the ACP surface injects: `releaseEntry`'s lift — an out-of-range
 * position and a noteless entry each `fail()` with their own sentence, which the caller's
 * `withCliWording` wrapper turns into the refusal — then the file committed on main under the
 * CLI's own `Release <kind>: <title>` subject, and the CLI's released line answered with the
 * wake confirmation, or the still-held note when another hold keeps the entry (waking no one),
 * or the rolled-back sentence when the commit failed and the file is back at HEAD (waking no
 * one). */
async function releaseBacklogText(root: string, kind: "bug" | "plan", n: number): Promise<string> {
  const released = releaseEntry(root, kind, n);
  const releasedLine = `released ${kind} in ${released.file}: ${released.title} (lifted ${liftedNotePhrase(released.lifted)})`;
  const committed = await commitOperatorBacklogEdit(root, released.file, stampedSubject("operator", `Release ${kind}: ${released.title}`)); // vocabulary-ok: the tumwater(operator): commit prefix is a machine string
  if (!committed)
    return rolledBackSentence(
      "Release",
      released.file,
      `the release is discarded; redo it with /${kind} --release ${n}.`,
    );
  const hold = holdAt(root, kind, n);
  if (hold !== null) return [releasedLine, stillHeldNote(hold)].join("\n");
  return [releasedLine, requestWake(root, [OPERATOR_FILE_KINDS[kind].role])].join("\n");
}

/** The `--cancel <n>` core the ACP surface injects: cancelPlan/cancelBug's removal — an
 * out-of-range position `fail()`s with locateEntry's sentence, which the caller's
 * `withCliWording` wrapper turns into the refusal — then the file committed on main under the
 * CLI's own `Cancel <kind>: <title>` subject, waking no role. The claims snapshot precedes the
 * removal and the released parts follow it, as cancelAndAnnounce orders them: the orchestrator
 * may release the claim once the heading leaves. */
async function cancelBacklogOutcome(root: string, kind: "bug" | "plan", n: number) {
  // Snapshot the claims first: the orchestrator may release the claim once the heading leaves.
  const claims = allLiveClaims(root);
  const removed = kind === "plan" ? cancelPlan(root, n) : cancelBug(root, n);
  const committed = await commitOperatorBacklogEdit(
    root,
    removed.file,
    stampedSubject("operator", `Cancel ${kind}: ${removed.title}`), // vocabulary-ok: the commit prefix stays tumwater(operator):
  );
  const released = kind === "plan" ? plansReleasedBy(plannedPlanEntries(root), removed.title) : [];
  return {
    file: removed.file,
    title: removed.title,
    committed,
    workingOn: claims.get(entryKey(removed.title)) ?? null,
    released,
  };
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
 * `--grep`/`--role` value — that is not exactly one of the two answered forms answers with:
 * names the list form and the one-in-full form. */
const QUESTIONS_ANSWERED_USAGE_SENTENCE =
  "questions --answered takes no other words: /questions --answered lists the answered questions newest-first, /questions --show <n> --answered shows one in full";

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
 * exactly `--answered` the CLI's answered-list prose, exactly `--show <n> --answered` the nth
 * newest answered question in full (the past-the-end sentence when the position is past the
 * end), any other such rest the answered usage sentence; the answered positions are a separate
 * newest-first numbering, so the open forms never see a rest carrying `--answered` as a flag. */
const questionsHandler: CommandHandler = async (rest, ctx, deps) => {
  if (carriesQuestionFlag(rest, "--answered")) {
    if (rest.length === 1) return deps.listAnsweredQuestions(ctx.root);
    if (rest.length === 3 && rest[0] === "--show" && rest[2] === "--answered") {
      const number = positionFromWord(rest[1]);
      if (number === null) throw new Error(QUESTIONS_ANSWERED_USAGE_SENTENCE);
      const shown = deps.showAnsweredQuestion(ctx.root, number);
      if (shown === null)
        return `No answered question at position ${number} — /questions --answered lists the numbers.`;
      return shown;
    }
    throw new Error(QUESTIONS_ANSWERED_USAGE_SENTENCE);
  }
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
          rejectRepeatFlag(pattern !== undefined, "--grep");
          const text = rest[++i];
          if (text === undefined || text === "") throw new Error("--grep needs text: /questions --grep <text>");
          pattern = text;
        } else if (word === "--role") {
          rejectRepeatFlag(roles !== undefined, "--role");
          const value = rest[++i];
          roles = parseRoleListFlag(["--role", value ?? ""], deps.knownRoleIds(ctx.root)) ?? undefined;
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

/** `/answer <n> <decision>`: records the answer to the nth open question the last list showed
 * (the listed title is the expected title, so a list that moved since `/questions` refuses
 * rather than answering a different question), commits QUESTIONS.md on main and wakes the
 * asker — a rolled-back commit answers the rolled-back sentence and wakes no one. A fenced
 * `## Open`, a missing or moved question refuse with their sentences. */
const answerHandler: CommandHandler = async (rest, ctx, deps) => {
  const number = positionFromWord(rest[0]);
  if (number === null || rest.length < 2)
    throw new Error("answer takes a question number and a decision: /answer <n> <decision>");
  const decision = rest.slice(1).join(" ");
  const listed = deps.readOpenQuestions(ctx.root).questions[number - 1];
  if (listed === undefined) return `No open question ${number} — /questions lists the numbers.`;
  const outcome = deps.recordQuestionAnswer(ctx.root, number, decision, listed.title);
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

/** `/reviews`: the post-merge review queue as the CLI's one-shot list prints it, or — with
 * `--show <n>` — the nth entry in full, or — with `--accept <n>` — the nth entry retired as
 * accepted unreviewed over the CLI's own accept core, an optional `--expect-commit <sha>`
 * pinning the position to the entry the list printed; each answer is the core's prose verbatim,
 * the CLI's three accept refusals thrown. Any other rest refuses with the usage sentence naming
 * the three forms, reading and recording nothing: the CLI's --role/--status/--grep filters,
 * -f/--follow and --json stay in the CLI and the dashboard, which already carry them. */
const reviewsHandler: CommandHandler = async (rest, ctx, deps) => {
  if (rest.length === 0) return deps.listPostReviews(ctx.root);
  if (rest[0] === "--show") {
    const number = positionFromWord(rest[1]);
    if (rest.length !== 2 || number === null)
      throw new Error("reviews --show takes a review number: /reviews --show <n>");
    return deps.showPostReview(ctx.root, number);
  }
  if (rest[0] === "--accept") {
    const number = positionFromWord(rest[1]);
    if (rest.length === 2 && number !== null) return deps.acceptPostReview(ctx.root, number, undefined);
    if (rest.length === 4 && number !== null && rest[2] === "--expect-commit")
      return withCliWording(ctx.root, () => {
        const expectCommit = rejectFlagLookingValue("--expect-commit", rest[3]) ?? undefined;
        return deps.acceptPostReview(ctx.root, number, expectCommit);
      });
  }
  throw new Error("reviews takes --show <n>, --accept <n> or nothing — /reviews lists the queue, /reviews --show <n> shows one entry in full, /reviews --accept <n> accepts one unreviewed");
};

/** `/init <brief>` / `--adopt` / `--copy` (D10): initializes the checkout — the new brief,
 * the adoption of an existing codebase, or the main checkout's tumwater.json copied in —
 * flips the session to initialized, then starts the team the way session/open does. An
 * `initProject` throw is the reply; so is an elsewhere lease after a copy. */
const initHandler: CommandHandler = async (rest, ctx, deps) => {
  const words = await parseInitWords(ctx.root, rest);
  if (words.copy) {
    if (await deps.mainConfigPath(ctx.root) === null)
      throw new Error("this repository's main checkout has no tumwater.json to copy");
    await deps.copyMainConfig(ctx.root);
  } else {
    await withCliWording(ctx.root, () => deps.initialize(ctx.root, words.brief ?? "", { adopt: words.adopt }));
  }
  ctx.initialized = true;
  return initTail(ctx, deps);
};

/** The `/prompt` target (part 8): the role word and the prompt body a `/prompt <role> <text>`
 * prompt carries, or null when the text is not a `/prompt`. The server takes a complete, valid
 * target into a prompt turn; anything else (a missing role or body, an unavailable session) falls
 * through to `runAcpCommand`, whose `prompt` handler answers the shape error and whose offer
 * check answers the unavailable one. */
interface PromptCommandTarget {
  roleWord: string;
  body: string;
}

/** Split an incoming text into a `/prompt` target — the role word and body, with the body taken
 * from the text after the gap the role word actually occupies — or null when the text does not
 * start with `/prompt`. Validity (an available role, a non-empty body) is not checked here. */
export function parsePromptCommand(text: string): PromptCommandTarget | null {
  const trimmed = text.trim();
  if (!/^\/prompt(\s|$)/.test(trimmed)) return null;
  const words = trimmed.split(/\s+/);
  const roleWord = words[1] ?? "";
  // The offset of the body: `/prompt`, the whitespace that gap actually is (a fixed
  // one-space guess would eat the body's first character on a wider gap), then the role word.
  const consumed = /^\/prompt\s*/.exec(trimmed)![0].length + roleWord.length;
  return { roleWord, body: trimmed.slice(consumed).trim() };
}

/** Resolves a `/prompt` role word with the CLI's own resolver — an unknown id throws with the
 * "unknown role" wording (valid ids plus the typo suggestion), so the server answers it and
 * queues nothing. */
export function resolveAcpPromptRole(root: string, word: string, deps: TeamControlDeps): Promise<string> {
  return resolveRoleWord(root, word, deps);
}

/** The dequeue race's one line, shared by the three `/inbox` verbs' gone mappings: a
 * concurrent dequeue is a normal race, not an error, so the reply names the role that took
 * the prompt — sayPromptGone's sentence, verbatim. */
function inboxGoneLine(position: number, role: string): string {
  return `prompt ${position} is no longer in the inbox — ${roleLabel(role)} already took it`;
}

/** `/inbox cancel <role> <n>`'s core: the CLI's role-scoped `prompt --cancel <n> --role <id>`
 * without `--expect-id` — the list strips prompt ids by design, so an ACP agent has no id to
 * present — mapped to the CLI's own prose: a resolved cancel answers sayPromptOutcome's
 * labelRole-false line, the dequeue race's gone outcome answers the shared gone line. */
function cancelInboxAt(root: string, role: string, position: number): string {
  const outcome = cancelRolePrompt(root, role, position);
  if (outcome.status === "cancelled") return `cancelled: ${promptPreview(outcome.text)}`;
  if (outcome.status === "gone") return inboxGoneLine(position, role);
  // Unreachable: `moved` arises only under the CLI's --expect-id guard, which this surface
  // does not carry. Throw rather than misreport the outcome.
  throw new Error("the cancel core answered moved without an --expect-id guard");
}

/** `/inbox top <role> <n>`'s core: the CLI's role-scoped `prompt --top <n> --role <id>`
 * without `--expect-id` — the list strips prompt ids by design — mapped to the CLI's own
 * prose: a resolved move answers sayReorderOutcome's labelRole-false "topped" line with the
 * core's own preview, the dequeue race's gone outcome answers the shared gone line. The
 * core's already-first and out-of-range throws propagate as the session's error wording. */
function topInboxAt(root: string, role: string, position: number): string {
  const outcome = movePromptToTop(root, role, position);
  if (outcome.status === "topped") return `topped: ${outcome.preview}`;
  if (outcome.status === "gone") return inboxGoneLine(position, role);
  // Unreachable: `moved` arises only under the CLI's --expect-id guard, which this surface
  // does not carry. Throw rather than misreport the outcome.
  throw new Error("the top core answered moved without an --expect-id guard");
}

/** `/inbox bottom <role> <n>`'s core: the mirror of topInboxAt over movePromptToBottom — a
 * resolved move answers sayReorderOutcome's labelRole-false "moved to the back" line with
 * the core's own preview, the gone outcome the shared gone line, and the core's already-last
 * and out-of-range throws propagate as the session's error wording. */
function bottomInboxAt(root: string, role: string, position: number): string {
  const outcome = movePromptToBottom(root, role, position);
  if (outcome.status === "bottomed") return `moved to the back: ${outcome.preview}`;
  if (outcome.status === "gone") return inboxGoneLine(position, role);
  // Unreachable: `moved` arises only under the CLI's --expect-id guard, which this surface
  // does not carry. Throw rather than misreport the outcome.
  throw new Error("the bottom core answered moved without an --expect-id guard");
}

/** `/inbox`'s reply: the core's prose verbatim — the rendered whole-team queue, the CLI's
 * empty-inbox line included — so the handler adds no wording of its own and the ACP view
 * cannot drift from `tumwater prompt --list`. Three position verbs follow, each addressed by
 * the per-role numbering the listing prints: `cancel <role> <n>` retracts one queued prompt,
 * `top <role> <n>` moves one to the head of its role's queue and `bottom <role> <n>` to its
 * back, each over the CLI's own role-scoped core; the role word resolves through the CLI's
 * resolver first (an unknown id answers its wording and moves nothing), and any other rest
 * refuses with the usage sentence before any core runs. */
const inboxHandler: CommandHandler = async (rest, ctx, deps) => {
  if (rest.length === 0) return deps.listInbox(ctx.root);
  const [verb = "", word = "", rawPosition = ""] = rest;
  const position = positionFromWord(rawPosition);
  if (rest.length !== 3 || position === null || (verb !== "cancel" && verb !== "top" && verb !== "bottom"))
    throw new Error(
      "/inbox takes cancel, top or bottom: /inbox cancel <role> <n>, /inbox top <role> <n> or /inbox bottom <role> <n>",
    );
  const role = await resolveRoleWord(ctx.root, word, deps);
  if (verb === "cancel") return deps.cancelInboxAt(ctx.root, role, position);
  if (verb === "top") return deps.topInboxAt(ctx.root, role, position);
  return deps.bottomInboxAt(ctx.root, role, position);
};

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
  questions: questionsHandler,
  answer: answerHandler,
  reviews: reviewsHandler,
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
