#!/usr/bin/env node
/** The CLI's entry point and command dispatcher — the `bin` target package.json points at
 * (dist/src/cli.js). main() runs the Node-floor gate from package.json's `engines.node`, answers a
 * `--help` topic before any command parses arguments or gates on a ready repo, resolves the repo
 * root from cwd (repoToplevel, falling back to cwd outside a repository), and dispatches the
 * command token through the COMMAND_HANDLERS table below. Every command imports its own module
 * lazily, inside its table row: the dispatcher
 * statically loads only the argument parsing, output, repo gate and help it shares, so
 * `tumwater report` never pays for the orchestrator or ink, and `tumwater logs` never pays for
 * the status collectors. A process that starts, runs one command and exits (the CLI as the
 * team's agents and the test suite call it, ~700 spawns a suite run) must not compile every
 * module every time: no command module, no agent backend, no orchestrator on the dispatcher's
 * static path — test/cli-startup-imports.test.ts pins that closure.
 * The work itself lives in the command
 * modules; this file owns the shared sequence, including each row's flag rejection and its
 * ready-repo gate. An error escaping main() funnels through its catch to fail(errorMessage(err)),
 * the CLI's one error path. */
import { historyTrailForm, parseCountFlag, parseGrepFlag, parseModelFlag, parseResultFlag, peelPositionals } from "./cli/cli-args.js";
import { hasFollowFlag } from "./cli/cli-flag-specs.js";
import type { LiftableHold } from "./backlog/backlog-release.js";
import type { FiledEntry } from "./backlog/backlog-write.js";
// Type-only: the module itself stays a lazy import in markerCommandCase — this import is
// erased at compile time, so it adds no runtime dependency.
import type { MarkerCommand } from "./cli/cli-marker-commands.js";
import {
  grepFlagSpec,
  GUI_FLAG_SPECS,
  JSON_FLAG,
  LAST_FLAG,
  N_FLAG,
  rejectUnknownArgs,
  resultFlagSpec,
  modelFlagSpec,
  byFlagSpec,
  LOGS_TRANSCRIPT_FLAG,
  LOGS_START_LOG_FLAG,
  ROLE_FLAG,
  START_FLAG_SPECS,
  sinceFlagSpec,
  untilFlagSpec,
  STAT_FLAG,
  PATCH_FLAG,
  PROMPT_FLAG,
  TRANSCRIPT_FLAG,
  SUMMARY_FLAG,
  COUNT_FLAG,
  NOTABLE_FLAG,
  typeFlagSpec,
  DRY_RUN_FLAG,
  FORCE_FLAG,
  FOLLOW_FLAG,
  STOP_CANCEL_FLAG,
  STOP_IN_FLAG,
  modeNamed,
  parseFollowFlag,
} from "./cli/cli-flag-specs.js";
import { fail, CliExit, rawOut, runInCliIo, say, type CliIo } from "./terminal.js";
import { resetProcessCaches } from "./process/process-caches.js";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { parsePromptArgs } from "./cli/cli-command-args.js";
import { refuseTeamWorkspace, requireReadyRepo } from "./cli/cli-repo-gate.js";
import { repoToplevel } from "./git/git.js";
import { errCode } from "./errno.js";

import { didYouMean } from "./text/suggest.js";
import { errorMessage, gotSuffix, stripTerminalControls } from "./text/text.js";
import { typoSuffix } from "./text/suggest.js";
import { HELP, HELP_GREP_VALUE_ERROR, helpTopic, helpTopicForArgs, searchHelp, suggestCommand } from "./cli/cli-help.js";
import { PACKAGE_JSON, nodeFloorProblem, packageEnginesNode, packageVersion } from "./version.js";

// The CLI's help text lives in cli-help-text.ts and its per-command topic parser in cli-help.ts —
// importing cli.ts would run main(), so tests pin the topics against cli-help.ts directly.

/** One run's trail, shared by `history <role> <n>` and its hidden alias `tick` so the two cannot
 * drift. Positional-first: the <role> <n> tokens peel off and the remaining flags go through
 * rejectUnknownArgs (--json, --last, --stat, --patch, --transcript, --prompt, --grep, --result,
 * --model, and -f/--follow), so a listing flag such as --role is refused. A follow and --json
 * are rivals (a live view repaints one document) and are refused before the repo gate; the
 * follow's read-only frame loop lives in cmdRunDetail. Arity is gated before the ready-repo
 * check so a malformed call fails with its usage in any directory; cmdRunDetail owns the value
 * validation and the --last/numbered rivals. */
async function runTrailCommand(root: string, args: string[]): Promise<void> {
  const { cmdRunDetail, RUN_DETAIL_USAGE } = await import("./history/run-detail.js");
  const { HISTORY_GREP_VALUE_ERROR, HISTORY_RESULT_VALUE_ERROR, HISTORY_MODEL_VALUE_ERROR } = await import("./history/history.js");
  // parseGrepFlag removes the pattern token, so `--grep two` cannot read "two" as a positional.
  const { rest: ungrepped, pattern: grep } = parseGrepFlag(args, HISTORY_GREP_VALUE_ERROR);
  const { rest: unresulted, raw: result } = parseResultFlag(ungrepped, HISTORY_RESULT_VALUE_ERROR);
  const { rest: unmodeled, raw: model } = parseModelFlag(unresulted, HISTORY_MODEL_VALUE_ERROR);
  const { positionals, rest } = peelPositionals(unmodeled);
  rejectUnknownArgs("history", rest, [JSON_FLAG, LAST_FLAG, STAT_FLAG, PATCH_FLAG, TRANSCRIPT_FLAG, PROMPT_FLAG, FOLLOW_FLAG, { names: ["--grep"] }, { names: ["--result"] }, { names: ["--model"] }]);
  if ((positionals.length < 1 && !rest.includes("--last")) || positionals.length > 2) fail(`usage: ${RUN_DETAIL_USAGE}`);
  // The live form is read-only: --json prints one snapshot, not a repaint (the shared refusal
  // the sibling follow views use), so it is refused before any read — like status -f --json,
  // before the ready-repo check.
  parseFollowFlag(rest, "history --json");
  await requireReadyRepo(root);
  await cmdRunDetail(root, positionals, rest.includes("--json"), {
    last: rest.includes("--last"),
    stat: rest.includes("--stat"),
    patch: rest.includes("--patch"),
    transcript: rest.includes("--transcript"),
    prompt: rest.includes("--prompt"),
    grep,
    result,
    model,
    follow: hasFollowFlag(rest),
  });
}

async function cmdStartCase(root: string, args: string[]): Promise<void> {
  rejectUnknownArgs("start", args, START_FLAG_SPECS);
  await (await import("./cli/cli-start.js")).cmdStart(root, args);
}

async function cmdGuiCase(root: string, args: string[]): Promise<void> {
  rejectUnknownArgs("gui", args, GUI_FLAG_SPECS);
  await requireReadyRepo(root);
  await (await import("./gui/gui-command.js")).cmdGui(root, args);
}

// The `config` subcommands' arity ladder, lifted out of cmdConfigCase so the ready-repo
// gate and dispatch in the body read as one guard + one call. configUsage is passed in
// because CONFIG_USAGE is pulled from the lazy cli-config-commands import inside
// cmdConfigCase (cli.ts keeps every command module a dynamic import); the helper stays
// pure and reads nothing else beyond shaped and the module's fail/typoSuffix bindings.
// Each verb keeps its own fail message and order, byte-identical to the inline branches.
function checkConfigArity(shaped: string[], configUsage: string): void {
  if (shaped[0] !== "get" && shaped[0] !== "set" && shaped[0] !== "unset" && shaped[0] !== "edit" && shaped[0] !== "--diff")
    // A near-miss subcommand word gets the same typoSuffix `completion <shell>` and
    // `logs --type` give, so `config gte` reads "did you mean `get`?" while a far-off
    // word (`show`) and a flag (`--anything`) stay hint-free.
    fail(`${configUsage}${typoSuffix(shaped[0] ?? "", ["get", "set", "unset", "edit"])}`);
  if (shaped[0] === "get" && shaped.length !== 2) fail("usage: tumwater config get <key>");
  if (shaped[0] === "set" && shaped.length !== 3) fail("usage: tumwater config set <key> <value>");
  if (shaped[0] === "unset" && shaped.length !== 2) fail("usage: tumwater config unset <key>");
  // `edit` takes exactly `--file <path>` (a flag plus its value) beyond the verb; a
  // missing path or a surplus token fails the config usage, like the other verbs' arity tails.
  if (shaped[0] === "edit" && !(shaped.length === 1 || (shaped.length === 3 && shaped[1] === "--file")))
    fail(configUsage);
  // `--diff` with an extra token is a malformed invocation, refused before the repo gate
  // so it fails the same way in any directory; cmdConfig's configDiff repeats the line
  // as the defensive tail for a direct caller.
  if (shaped[0] === "--diff" && shaped.length !== 1) fail(configUsage);
}

async function cmdConfigCase(root: string, args: string[]): Promise<void> {
  const { cmdConfig, CONFIG_USAGE, peelConfigJson } = await import("./cli/cli-config-commands.js");
  // `--json` on a set/unset is peeled before the arity checks so the count sees the shaped
  // args (`set <key> <value> --json` is three tokens, not four); the original args go on to
  // cmdConfig, which peels identically for its own dispatch.
  const shaped = peelConfigJson(args).args;
  // Subcommand arity before the ready-repo gate, so a malformed get/set fails with its
  // usage no matter the directory: bare config takes nothing, `get`/`unset` exactly one
  // key, `set` exactly a key and a value, and `--diff` takes nothing else. cmdConfig
  // dispatches on the (now well-shaped) args.
  if (shaped.length > 0) {
    checkConfigArity(shaped, CONFIG_USAGE);
  }
  // An initialized repo always has tumwater.json, so this gate doubles as "a config
  // exists to print" — the command never runs outside a project.
  await requireReadyRepo(root);
  await cmdConfig(root, args);
}

async function cmdReportCase(root: string, args: string[]): Promise<void> {
  // No requireReadyRepo gate: the report aggregates files that degrade to zeros when
  // missing, so it runs (and prints an all-zero window) in any directory; the team-workspace
  // refusal still applies.
  rejectUnknownArgs("report", args, [
    {
      names: ["--days"],
      value: true,
      valueName: "<n>",
      // The gate's early report re-runs cmdReport's own shape parser (report.ts), so
      // `report --days abc` names the typo even though report has no ready-repo gate.
      validate: (value) => {
        parseCountFlag("--days", value);
      },
    },
    { names: ["--failures"] },
    sinceFlagSpec("report --since"),
    untilFlagSpec("report --until"),
    JSON_FLAG,
    ROLE_FLAG,
    FOLLOW_FLAG,
  ]);
  refuseTeamWorkspace(root);
  // --since is handled before the day-shape reads: it is a rival shape (totals over a
  // trailing window vs a series over whole days), not a modifier of either.
  await (await import("./report/report.js")).cmdReport(root, args);
}

async function cmdDoctorCase(root: string, args: string[]): Promise<void> {
  // cmdDoctor lives in cli-doctor-command.ts (the doctor command body, its side-effect
  // wrappers and payload shaping) and holds no ready-repo gate: doctor's job is to report
  // WHY the environment isn't ready, so it must run outside a git repo and print fail
  // lines rather than throwing. Imported lazily like every command body, so the doctor
  // subgraph is only compiled when `tumwater doctor` is asked for.
  await (await import("./cli/cli-doctor-command.js")).cmdDoctor(root, args);
}

async function cmdLogsCase(root: string, args: string[]): Promise<void> {
  const { cmdLogs, GREP_VALUE_ERROR, TYPE_VALUE_ERROR, RESULT_VALUE_ERROR } = await import("./cli/cli-log-commands.js");
  rejectUnknownArgs("logs", args, [
    FOLLOW_FLAG,
    N_FLAG,
    sinceFlagSpec("logs --since"),
    untilFlagSpec("logs --until"),
    grepFlagSpec(GREP_VALUE_ERROR),
    typeFlagSpec(TYPE_VALUE_ERROR),
    resultFlagSpec(RESULT_VALUE_ERROR),
    JSON_FLAG,
    COUNT_FLAG,
    NOTABLE_FLAG,
    ROLE_FLAG,
    LOGS_TRANSCRIPT_FLAG,
    LOGS_START_LOG_FLAG,
    PROMPT_FLAG,
  ]);
  await requireReadyRepo(root);
  await cmdLogs(root, args);
}

async function cmdNotifyCase(root: string, args: string[]): Promise<void> {
  rejectUnknownArgs("notify", args, [{ names: ["--test"] }, JSON_FLAG]);
  await requireReadyRepo(root);
  await (await import("./events/notify-test.js")).cmdNotify(root, args);
}

async function cmdHistoryCase(root: string, args: string[]): Promise<void> {
  const { cmdHistory, HISTORY_GREP_VALUE_ERROR, HISTORY_RESULT_VALUE_ERROR, HISTORY_MODEL_VALUE_ERROR, HISTORY_BY_VALUE_ERROR } = await import("./history/history.js");
  if (historyTrailForm(args)) {
    await runTrailCommand(root, args);
    return;
  }
  rejectUnknownArgs("history", args, [
    N_FLAG,
    FOLLOW_FLAG,
    sinceFlagSpec("history --since"),
    untilFlagSpec("history --until"),
    grepFlagSpec(HISTORY_GREP_VALUE_ERROR),
    resultFlagSpec(HISTORY_RESULT_VALUE_ERROR),
    modelFlagSpec(HISTORY_MODEL_VALUE_ERROR),
    byFlagSpec(HISTORY_BY_VALUE_ERROR),
    JSON_FLAG,
    ROLE_FLAG,
    SUMMARY_FLAG,
  ]);
  await requireReadyRepo(root);
  await cmdHistory(root, args);
}

async function cmdArchiveCase(root: string, args: string[]): Promise<void> {
  rejectUnknownArgs("archive", args, [JSON_FLAG, DRY_RUN_FLAG]);
  await requireReadyRepo(root);
  await (await import("./cli/cli-backlog.js")).cmdArchive(root, args);
}

/** The `bug` and `plan` argument shells are identical — the same --show/--list/--edit/
 * --cancel/--top/--bottom/--release/default dispatch, each branch delegating to the shared
 * *AndAnnounce shell (cli-backlog.ts) with only the per-kind callbacks and file/section names
 * differing. One
 * spec groups those differences so a kind never spells the dispatch out again, and a flag added
 * to both cannot drift between the two cases. The dispatch's AndAnnounce shells are imported
 * lazily here (not at cli.ts top level), preserving the per-command lazy loading every case
 * follows. */
interface BacklogCommandSpec {
  command: "bug" | "plan";
  usage: string;
  file: string;
  section: string;
  edit: (n: number, positionals: string[], expectTitle?: string) => { file: string; title: string; unchanged?: true };
  editText: (n: number, text: string, expectTitle?: string) => { file: string; title: string; unchanged?: true };
  /** The `--cancel` sink both kinds carry: remove the Nth entry, the optional `expectTitle`
   * refusing a position that now holds another heading. */
  cancel: (n: number, expectTitle?: string) => { file: string; title: string };
  /** The `--retire` sink both kinds carry: move the Nth entry to the kind's finished section
   * (bug's `## Fixed`, plan's `## Done`) as a retired record, the optional `expectTitle`
   * refusing a position that now holds another heading. */
  retire: (n: number, reason?: string | null, expectTitle?: string) => { file: string; title: string; retiredOn: string };
  top: (n: number, expectTitle?: string) => { file: string; title: string };
  /** The `--bottom` sink: the `--top` mirror, moving the Nth entry to the end of its section. */
  bottom: (n: number, expectTitle?: string) => { file: string; title: string };
  release: (n: number, expectTitle?: string) => { file: string; title: string; lifted: LiftableHold };
  releaseRole: string;
  fileOp: (positionals: string[]) => FiledEntry;
  fileText: (text: string) => FiledEntry;
  wakeText: (title: string) => string;
  titleOf: (positionals: string[]) => string;
}

/** The one dispatch `bug` and `plan` both run through (see BacklogCommandSpec): route on the
 * leading flag token and hand off to the matching shared AndAnnounce shell, or file a text
 * entry by default. A mode flag sitting in `--grep`'s value slot is the pattern, not the
 * mode: `plan --list --grep --show` greps for the literal "--show" like every other text,
 * exactly as cmdQuarantine and its sibling commands guard the same slot. */
async function runBacklogCommand(root: string, args: string[], s: BacklogCommandSpec): Promise<void> {
  const { bottomAndAnnounce, cancelAndAnnounce, editAndAnnounce, fileAndAnnounce, releaseAndAnnounce, retireAndAnnounce, topAndAnnounce } =
    await import("./cli/cli-backlog.js");
  const { listAndAnnounce, showAndAnnounce } = await import("./cli/cli-backlog-view.js");
  // The token `--grep` consumes as its pattern is text, never the dispatch's mode flag: the
  // branch scan must skip exactly that slot, or `plan --list --grep --show` claims the
  // literal "--show" as the detail mode and fails with its missing-position error instead of
  // filtering (the same guard cmdQuarantine and its siblings use). `--list` keeps the plain
  // includes check: the list shell itself consumes the --grep pattern, so a flag-shaped
  // pattern like `--list --grep --list` still routes on the real `--list` token.
  if (modeNamed(args, "--show")) {
    showAndAnnounce(root, args, s.command);
    return;
  }
  if (args.includes("--list")) {
    await listAndAnnounce(root, args, s.command, s.file, s.section);
    return;
  }
  if (modeNamed(args, "--edit")) {
    await editAndAnnounce(root, args, s.command, s.edit, s.editText);
    return;
  }
  if (modeNamed(args, "--cancel")) {
    await cancelAndAnnounce(root, args, s.command, s.cancel);
    return;
  }
  if (s.retire && modeNamed(args, "--retire")) {
    await retireAndAnnounce(root, args, s.command, s.retire);
    return;
  }
  if (modeNamed(args, "--top")) {
    await topAndAnnounce(root, args, s.command, s.top);
    return;
  }
  if (modeNamed(args, "--bottom")) {
    await bottomAndAnnounce(root, args, s.command, s.bottom);
    return;
  }
  if (modeNamed(args, "--release")) {
    await releaseAndAnnounce(root, args, s.command, s.release, s.releaseRole);
    return;
  }
  await fileAndAnnounce(root, args, s.command, s.fileOp, s.releaseRole, s.wakeText, s.titleOf, s.fileText);
}

async function cmdBugCase(root: string, args: string[]): Promise<void> {
  const { OPERATOR_FILE_KINDS, bugWakeText, cancelBug, fileBug, fileBugFromText } =
    await import("./backlog/backlog-write.js");
  const { editBug, editBugFromText } = await import("./backlog/backlog-write-edit.js");
  const { retireBug } = await import("./backlog/backlog-write-retire.js");
  const { moveEntryToBottom, moveEntryToTop, releaseEntry } = await import("./backlog/backlog-release.js");
  const { bugTitleOf } = await import("./cli/cli-backlog.js");
  const usage = 'tumwater bug "<symptom>"';
  await runBacklogCommand(root, args, {
    command: "bug",
    usage,
    file: "BUGS.md",
    section: "Open",
    edit: (n, positionals, expectTitle) => editBug(root, n, positionals.join(" "), usage, expectTitle),
    editText: (n, text, expectTitle) => editBugFromText(root, n, text, usage, expectTitle),
    cancel: (n, expectTitle) => cancelBug(root, n, expectTitle),
    retire: (n, reason, expectTitle) => retireBug(root, n, reason, expectTitle),
    top: (n, expectTitle) => moveEntryToTop(root, "bug", n, expectTitle),
    bottom: (n, expectTitle) => moveEntryToBottom(root, "bug", n, expectTitle),
    release: (n, expectTitle) => releaseEntry(root, "bug", n, expectTitle),
    releaseRole: OPERATOR_FILE_KINDS.bug.role,
    fileOp: (positionals) => fileBug(root, positionals.join(" "), usage),
    fileText: (text) => fileBugFromText(root, text, usage),
    wakeText: bugWakeText,
    titleOf: bugTitleOf,
  });
}

async function cmdPlanCase(root: string, args: string[]): Promise<void> {
  const { OPERATOR_FILE_KINDS, cancelPlan, filePlan, filePlanFromText, planWakeText } =
    await import("./backlog/backlog-write.js");
  const { editPlan, editPlanFromText } = await import("./backlog/backlog-write-edit.js");
  const { retirePlan } = await import("./backlog/backlog-write-retire.js");
  const { moveEntryToBottom, moveEntryToTop, releaseEntry } = await import("./backlog/backlog-release.js");
  const { planTitleOf } = await import("./cli/cli-backlog.js");
  const usage = 'tumwater plan "<title>" [body...]';
  await runBacklogCommand(root, args, {
    command: "plan",
    usage,
    file: "PLANS.md",
    section: "Planned",
    edit: (n, positionals, expectTitle) => editPlan(root, n, positionals[0] ?? "", positionals.slice(1).join(" "), usage, expectTitle),
    editText: (n, text, expectTitle) => editPlanFromText(root, n, text, usage, expectTitle),
    cancel: (n, expectTitle) => cancelPlan(root, n, expectTitle),
    retire: (n, reason, expectTitle) => retirePlan(root, n, reason, expectTitle),
    top: (n, expectTitle) => moveEntryToTop(root, "plan", n, expectTitle),
    bottom: (n, expectTitle) => moveEntryToBottom(root, "plan", n, expectTitle),
    release: (n, expectTitle) => releaseEntry(root, "plan", n, expectTitle),
    releaseRole: OPERATOR_FILE_KINDS.plan.role,
    fileOp: (positionals) => filePlan(root, positionals[0] ?? "", positionals.slice(1).join(" "), usage),
    fileText: (text) => filePlanFromText(root, text, usage),
    wakeText: planWakeText,
    titleOf: planTitleOf,
  });
}

async function cmdPromptCase(root: string, args: string[]): Promise<void> {
  // Parse before the gate: prompt's positionals are free-form, so rejectUnknownArgs
  // cannot run here, and without this pre-parse `tumwater prompt --role` outside an
  // initialized repo would report "not a git repository" instead of the flag error —
  // the same masking every other command's spec-based missing-value check avoids.
  // cmdPrompt re-running the parse below cannot drift from what this pre-parse accepted,
  // and --file's reads are idempotent across the two parses (a file is re-read; the
  // stdin read is memoized in cli/cli-prompt-file.ts, so a drained pipe is not re-read
  // as an empty prompt).
  parsePromptArgs(args);
  await requireReadyRepo(root);
  await (await import("./inbox/prompt-commands.js")).cmdPrompt(root, args);
}

async function cmdRetireCase(root: string, args: string[]): Promise<void> {
  // Not a marker command (it acts immediately, not via a request file), but it shares the
  // marker commands' gate shape: unknown-args rejection, then the ready-repo gate.
  rejectUnknownArgs("retire", args, [ROLE_FLAG, FORCE_FLAG, DRY_RUN_FLAG, JSON_FLAG]);
  await requireReadyRepo(root);
  await (await import("./cli/cli-retire-command.js")).cmdRetire(root, args);
}

async function cmdRevertCase(root: string, args: string[]): Promise<void> {
  // Acts immediately on the primary checkout under the primary-worktree lock; the
  // positionals (a sha, or a run) are validated inside cmdRevert.
  await requireReadyRepo(root);
  await (await import("./cli/cli-revert-command.js")).cmdRevert(root, args);
}

async function cmdSteerCase(root: string, args: string[]): Promise<void> {
  // Acts immediately on main under the merge lock; the ref and the --dry-run/--json flags are
  // validated inside cmdSteer.
  await requireReadyRepo(root);
  await (await import("./cli/cli-land-command.js")).cmdSteer(root, args);
}

async function cmdStopCase(root: string, args: string[]): Promise<void> {
  // Bare stop signals the recorded orchestrator pid; `--in`/`--cancel` schedule or drop a
  // deferred stop; `--json` prints the acknowledgement as one object. Anything else is a
  // mistake and fails before a signal is ever sent.
  rejectUnknownArgs("stop", args, [STOP_IN_FLAG, STOP_CANCEL_FLAG, JSON_FLAG]);
  await requireReadyRepo(root);
  await (await import("./cli/cli-operator-commands.js")).cmdStop(root, args);
}


async function cmdGuideCase(root: string, args: string[]): Promise<void> {
  // No flags, and deliberately no ready-repo gate: outside a repo `guide` prints the static body
  // and exits 0, like `help` does, and inside a ready one it appends that repo's own facts.
  rejectUnknownArgs("guide", args, []);
  await (await import("./operator/operator-guide.js")).cmdGuide(root);
}

async function cmdVersionCase(args: string[]): Promise<void> {
  // A stray flag fails like every other command's: `tumwater version --json` (a plausible
  // slip from `status --json`) must not print a version as if it had answered the query.
  rejectUnknownArgs("version", args, []);
  // The read lives in version.ts (testable; cli.ts runs main() on import). A broken
  // install — a missing or malformed package.json — fails with the reason instead of a
  // raw stack trace, and a non-string version fails instead of printing "undefined".
  const { version, problem } = packageVersion(PACKAGE_JSON);
  if (problem !== undefined || version === undefined)
    fail(problem ?? "package.json carries no version field (the running tumwater install looks broken)");
  say(version);
}

async function cmdHelpCase(args: string[]): Promise<void> {
  // `help <command>` prints that command's usage stanza(s), parsed from the same text the
  // full listing prints, so a topic cannot drift from it; a bare `help` (or an unknown
  // topic) points back at the full list rather than pretending the token was answered.
  //
  // `help --grep <text>` is the listing's search form, read before the arity check so the
  // pattern's own token is not a second command name: it prints every stanza whose command
  // line or description contains the text, case-insensitively, and a search that finds
  // nothing is an answer (exit 0), not an unknown topic. The extra-token refusal names
  // the search-only usage, matching how each `--grep` filter view reads one pattern token.
  if (args.includes("--grep")) {
    // parseGrepFlag removes the pattern value token (so a flag-shaped pattern like
    // `--grep --since` is searched as text, never read as a flag) and leaves `rest` with
    // the --grep flag token itself, so a leftover is any other token still in `rest`.
    const { rest, pattern } = parseGrepFlag(args, HELP_GREP_VALUE_ERROR);
    if (pattern === null) fail(HELP_GREP_VALUE_ERROR); // unreachable: parseGrepFlag fails valueless
    const leftover = [...rest];
    const flagIndex = leftover.indexOf("--grep");
    if (flagIndex >= 0) leftover.splice(flagIndex, 1); // Drop the parsed flag, not a repeated one.
    if (leftover.length > 0) fail(`help --grep takes only its search text (usage: tumwater help --grep <text>)`);
    const matches = searchHelp(pattern);
    if (matches.length === 0) {
      say(`no help text matches ${JSON.stringify(pattern)}`);
      return;
    }
    say(matches.join("\n\n")); // stanzas each keep their continuation lines, one blank line between
    return;
  }
  if (args.length > 1) fail(`help takes at most one command name${gotSuffix(args[1])}`);
  if (args.length === 1) {
    const name = args[0] ?? "";
    const topic = helpTopic(name);
    if (topic === null) {
      const suggestion = suggestCommand(name);
      fail(
        `no help topic: ${JSON.stringify(name)}${didYouMean(suggestion)} (try \`tumwater help\` for the full command list)`,
      );
    }
    say(topic);
  } else {
    rawOut(HELP);
  }
}

/** One COMMAND_HANDLERS row: runs one command for the resolved repo root. The token main
 * looked up arrives as `command`, which is how the rows the marker tokens share keep each of
 * their own tokens. */
type CommandHandler = (root: string, command: string, args: string[]) => Promise<void>;

// The start/run pair and the version and help alias triples each collapse to one row value,
// so the aliases cannot drift from the command they name.
const startCaseRow: CommandHandler = (root, _command, args) => cmdStartCase(root, args);
const versionCaseRow: CommandHandler = (_root, _command, args) => cmdVersionCase(args);
const helpCaseRow: CommandHandler = (_root, _command, args) => cmdHelpCase(args);

// The seven marker tokens share one guard+dispatch shape — unknown-args rejection against
// the command's flag set, the ready-repo gate, then the cli-operator-commands core — so this
// arrow holds it once instead of seven copies drifting. The table's marker keys are exactly
// MarkerCommand's members, so the cast below is safe.
const markerCommandCase: CommandHandler = async (root, command, args) => {
  await (await import("./cli/cli-marker-commands.js")).runMarkerCommand(
    root,
    command as MarkerCommand,
    args,
  );
};

// The dispatch itself: one row per token main routes, in the order the switch listed them
// before it became this table. Aliases are repeated keys; the marker tokens share one arrow.
// A new command adds its row here and its usage stanza in cli-help-text.ts.
const COMMAND_HANDLERS: Readonly<Record<string, CommandHandler>> = {
  init: async (root, _command, args) => {
    // Imported lazily: cli/cli-start.ts pulls the whole team-booting subgraph (orchestrator,
    // supervisor, redeploy, launch-services — the run path's machinery), and every other
    // command's spawn pays module compilation for it unless the dispatch defers that load
    // to the commands that actually boot or serve a team. cli-init.ts stays light for init.
    await (await import("./cli/cli-init.js")).cmdInit(root, args);
  },
  start: startCaseRow,
  run: startCaseRow,
  gui: (root, _command, args) => cmdGuiCase(root, args),
  acp: async (_root, _command, args) => {
    // No ready-repo gate: acp opens any checkout, initialized or not (plans/paseo-acp.md D9/D10).
    rejectUnknownArgs("acp", args, []);
    await (await import("./acp/acp-command.js")).cmdAcp();
  },
  paseo: async (_root, _command, args) => {
    // No ready-repo gate: `paseo status` answers for any directory — `none` without git,
    // `uninitialized` without tumwater.json (plans/paseo-plugin.md).
    await (await import("./cli/cli-paseo.js")).cmdPaseo(args);
  },
  status: async (root, _command, args) => {
    await (await import("./cli/cli-query-commands.js")).cmdStatus(root, args);
  },
  config: (root, _command, args) => cmdConfigCase(root, args),
  report: (root, _command, args) => cmdReportCase(root, args),
  doctor: (root, _command, args) => cmdDoctorCase(root, args),
  logs: (root, _command, args) => cmdLogsCase(root, args),
  notify: (root, _command, args) => cmdNotifyCase(root, args),
  history: (root, _command, args) => cmdHistoryCase(root, args),
  tick: (root, _command, args) => runTrailCommand(root, args), // vocabulary-ok: command name stays // retired-name-ok: the hidden `tick` alias's command token
  diff: async (root, _command, args) => {
    await (await import("./cli/cli-query-commands.js")).cmdDiff(root, args);
  },
  reviews: async (root, _command, args) => {
    await (await import("./cli/cli-review-commands.js")).cmdReviews(root, args);
  },
  backlog: async (root, _command, args) => {
    await (await import("./cli/cli-query-commands.js")).cmdBacklog(root, args);
  },
  quarantine: async (root, _command, args) => {
    await (await import("./cli/cli-query-commands.js")).cmdQuarantine(root, args);
  },
  issues: async (root, _command, args) => {
    await (await import("./cli/cli-query-commands.js")).cmdIssues(root, args);
  },
  salvage: async (root, _command, args) => {
    await (await import("./cli/cli-salvage-command.js")).cmdSalvage(root, args);
  },
  archive: (root, _command, args) => cmdArchiveCase(root, args),
  bug: (root, _command, args) => cmdBugCase(root, args),
  plan: (root, _command, args) => cmdPlanCase(root, args),
  questions: async (root, _command, args) => {
    await (await import("./cli/cli-question-commands.js")).cmdQuestions(root, args);
  },
  brief: async (root, _command, args) => {
    await (await import("./cli/cli-brief-command.js")).cmdBrief(root, args);
  },
  principles: async (root, _command, args) => {
    await (await import("./cli/cli-principles-command.js")).cmdPrinciples(root, args);
  },
  role: async (root, _command, args) => {
    await (await import("./cli/cli-role-command.js")).cmdRole(root, args);
  },
  prompt: (root, _command, args) => cmdPromptCase(root, args),
  "reset-counters": markerCommandCase,
  wake: markerCommandCase,
  abort: markerCommandCase,
  pause: markerCommandCase,
  resume: markerCommandCase,
  reclaim: markerCommandCase,
  restart: markerCommandCase,
  retire: (root, _command, args) => cmdRetireCase(root, args),
  revert: (root, _command, args) => cmdRevertCase(root, args),
  // Quoted: the token is the CLI's user-facing word, not a code name — the retired-name guard
  // reads bare property keys as identifiers (plans/terminology.md "Code names").
  "land": (root, _command, args) => cmdSteerCase(root, args),
  stop: (root, _command, args) => cmdStopCase(root, args),
  guide: (root, _command, args) => cmdGuideCase(root, args),
  completion: async (root, _command, args) => {
    // Works outside a repo (no requireReadyRepo): the body lives in
    // cli-completion-command.ts, beside its data (src/cli/cli-completion.ts), and is imported
    // lazily like every command body so the dispatcher never compiles the completion
    // subgraph until `tumwater completion` is asked for.
    await (await import("./cli/cli-completion-command.js")).cmdCompletion(root, args);
  },
  version: versionCaseRow,
  "--version": versionCaseRow,
  "-v": versionCaseRow,
  help: helpCaseRow,
  "--help": helpCaseRow,
  "-h": helpCaseRow,
};

/** The command tokens the table above dispatches, derived from the table's own keys so the
 * list cannot drift from it. test/help.test.ts pins these against the help listing and the
 * hidden aliases: a table row without a help stanza is a command that works but is
 * undiscoverable — no `tumwater help` row, no shell completion, no docs/cli.md row — and a help
 * stanza without a row fails when typed. The pin turns either drift into a test failure instead
 * of a quiet ship. Exported for that test (tests count as users). */
export const DISPATCHED_COMMAND_TOKENS: readonly string[] = Object.keys(COMMAND_HANDLERS);

/** The CLI's shared prelude (Node-floor gate, the `--help` topic answer, repo-root resolution)
 * and the COMMAND_HANDLERS-table dispatch, parameterized by argv and cwd so it can run as a
 * function (`runCli`) or as a process (`main()`). One copy of the sequence so the two cannot
 * drift on order, gating, or failure wording. */
async function runCliBody(argv: string[], io: CliIo): Promise<void> {
  const [command, ...args] = argv;
  // The Node-floor gate, before any command does work: package.json's engines spec is the
  // declared minimum, and a runtime below it fails with the fix instead of whatever the
  // first unsupported API call happens to throw. A floor the package read cannot supply
  // (a broken install) stands down rather than blocking every command on a value it
  // cannot evaluate — packageEnginesNode's rationale, not the version command's job here.
  const floor = packageEnginesNode(PACKAGE_JSON);
  if (floor !== null) {
    const problem = nodeFloorProblem(process.versions.node, floor);
    if (problem !== undefined) fail(problem);
  }
  // `tumwater <command> --help` (or `-h`) prints that command's help topic — the same text
  // `tumwater help <command>` derives from the full listing — and exits 0, before any command
  // parses its arguments or gates on a ready repo. cli-help.ts's helpTopicForArgs owns which
  // invocations count as a request (a free-form command's prose makes an embedded --help
  // content, not a request) and returns null when this one should dispatch normally.
  const topic = helpTopicForArgs(command, args);
  if (topic !== null) {
    say(topic);
    return;
  }
  // The repo root, not the cwd: every command must behave identically from any subdirectory
  // of the repo it targets (.tumwater/ and tumwater.json live at the toplevel, and
  // readBranchHead's ref-file fast path needs a root that actually holds .git). Outside a
  // repository the probe fails and cwd is used as before, so doctor outside a repo still
  // reports why the environment is not ready.
  const root = (await repoToplevel(io.cwd)) ?? io.cwd;
  // No token at all answers the help row directly — the old `case undefined` arm — and a
  // token the table does not hold falls to the unknown-command failure below. The hasOwn
  // check, not a plain lookup, keeps prototype names such as `constructor` out of the table
  // and on that failure path.
  if (command === undefined) {
    await helpCaseRow(root, "", args);
    return;
  }
  const handler = Object.hasOwn(COMMAND_HANDLERS, command)
    ? COMMAND_HANDLERS[command]
    : undefined;
  if (handler === undefined) {
    const suggestion = suggestCommand(command);
    fail(
      `unknown command: ${JSON.stringify(command)}${didYouMean(suggestion)} (try \`tumwater help\`)`,
    );
  }
  await handler(root, command, args);
}

/** The cwd queue joining in-process passes: runCli holds process.cwd for a whole pass, so
 * overlapping calls with different cwds would each see the other's. */
let cliQueue: Promise<void> = Promise.resolve();

/** Echo an escaping error's stack under TUMWATER_DEBUG — a developer aid, not a supported
 * feature — through the same terminal-control strip fail() applies, so a value in the trace
 * cannot drive the terminal. It does nothing unless the flag is set, the error is an `Error`,
 * and it carries a stack. The CLI's three error exits — the in-process pass's catch
 * (`runCliLocked`), `main`'s catch, and the direct-invocation catch — funnel through this one
 * shape so the echo cannot drift between them; `write` is each exit's own error stream. */
function echoDebugStack(err: unknown, write: (text: string) => void): void {
  if (process.env.TUMWATER_DEBUG && err instanceof Error && err.stack)
    write(stripTerminalControls(err.stack) + "\n");
}

/** The CLI as a function: run one command against an explicit cwd and output sink, returning
 * the exit code the process would have used (0 when the command returns, 1 when fail() fires).
 * It never calls process.exit and never ends the process: cwd is restored before it resolves,
 * and no process-wide state outlives the call. Command paths that keep process-wide state are
 * excluded from in-process use — the part 2/4 allowlist owns the exact list; in-process use is
 * only safe for commands that neither set nor read process.exitCode/process.title/process.env
 * or process.argv membership, nor add signal or `exit` listeners, nor start a follow loop or
 * server. The excluded families: the supervisor (`start`/`run` — SIGINT/SIGTERM handlers,
 * process.exit(130)/(0), the `--token` argv scrub), the GUI server (`gui` — token env write,
 * argv scrub, serve), every follow view (`logs -f`, `history -f`, and the `-f` forms of
 * `status`/`report`/`diff`/`role`/`backlog`/`questions`/`reviews`/`salvage`/`doctor`), and the
 * one-shot commands that set process.exitCode (`notify`, `salvage`, `revert`, `land`, `doctor`). */
export async function runCli(argv: string[], io: CliIo): Promise<number> {
  // A pass owns process.cwd for its whole life, so a second pass must not start until the
  // first restores it; the queue never rejects (each pass releases it from a finally).
  const previous = cliQueue;
  let release: () => void = () => {};
  cliQueue = new Promise<void>((resolve) => {
    release = () => resolve();
  });
  await previous;
  try {
    return await runCliLocked(argv, io);
  } finally {
    release();
  }
}

/** One in-process pass, run under runCli's cwd queue. */
async function runCliLocked(argv: string[], io: CliIo): Promise<number> {

  // A fresh in-process call starts from the same empty state a fresh process does.
  resetProcessCaches();
  const restoreCwd = process.cwd();
  try {
    process.chdir(io.cwd);
  } catch (err) {
    // The caller handed us a cwd the process cannot enter: report it as the CLI's one error
    // path would, never a raw ENOENT rejection out of the in-process boundary.
    return runInCliIo(io, async () => {
      try {
        fail(errorMessage(err));
      } catch (failErr) {
        if (failErr instanceof CliExit) return failErr.code;
        throw failErr;
      }
    });
  }
  try {
    return await runInCliIo(io, async () => {
      try {
        await runCliBody(argv, io);
        return 0;
      } catch (err) {
        if (err instanceof CliExit) return err.code;
        if (errCode(err) === "EPIPE") return 0;
        // An error escaping the handler, exactly like the process path: echo the debug stack,
        // then the message becomes fail()'s.
        echoDebugStack(err, io.err);
        try {
          fail(errorMessage(err));
        } catch (failErr) {
          if (failErr instanceof CliExit) return failErr.code;
          throw failErr;
        }
      }
    });
  } finally {
    process.chdir(restoreCwd);
  }
}

/** The CLI's entry point: the process form of runCli — same prelude and dispatch, with the
 * process's own argv, cwd and streams. It deliberately opens no runCli scope: with none active,
 * fail() exits the process as it always has, so a command's own try/catch never sees a CliExit
 * sentinel. main() runs only when this file is the process entry (realpaths, since npm's bin is
 * a symlink), the way test/test-runner.ts guards its own main(). */
async function main(): Promise<void> {
  // The process form keeps its own EPIPE guard: a reader that closes the pipe makes the next
  // stdout/stderr write fail, and with no 'error' listener Node throws that failure from the
  // event loop as an uncaught exception — a stack trace and a crash exit where the reader
  // deliberately closed the pipe — and on `tumwater start` the crash takes the whole team
  // process down. Once the reader is gone there is nothing left to say, so exit 0 quietly.
  for (const stream of [process.stdout, process.stderr]) {
    stream.on("error", (err: unknown) => {
      if (errCode(err) === "EPIPE") process.exit(0);
      throw err;
    });
  }
  const cwd = process.cwd();
  const io = { cwd, out: (t: string) => process.stdout.write(t), err: (t: string) => process.stderr.write(t) };
  try {
    // The command-and-args tail, taken as slice(2): argv[2] may be absent (a bare `tumwater`
    // invocation), and runCliBody's undefined-command arm answers that with the help row — so
    // no `as string` cast asserts a value that can be undefined.
    await runCliBody(process.argv.slice(2), io);
  } catch (err) {
    // An error reaches this catch when a command body throws it, rather than reporting through
    // fail() like the arg parsers and the repo gate do. Its message is what the operator needs,
    // but a genuine bug's stack is the only clue to where it was thrown, and fail() below drops
    // it — so echo the debug stack first, then fail().
    echoDebugStack(err, (t) => process.stderr.write(t));
    fail(errorMessage(err));
  }
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  fs.existsSync(process.argv[1]) &&
  pathToFileURL(fs.realpathSync(process.argv[1])).href === import.meta.url;
if (invokedDirectly) main().catch((err: unknown) => {
  // An error that never reaches the command body (e.g. a synchronous throw in the prelude)
  // funnels through the same debug-echo + fail() shape.
  echoDebugStack(err, (t) => process.stderr.write(t));
  fail(errorMessage(err));
});
