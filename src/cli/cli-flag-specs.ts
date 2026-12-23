/** The declarative flag-vocabulary layer shared by every command's argument gate: the
 * FlagSpec shape, the per-flag specs (ROLE_FLAG, durationFlagSpec, REASON_FLAG, sinceFlagSpec,
 * N_FLAG, JSON_FLAG, grepFlagSpec, START_FLAG_SPECS), and the unknown-argument gate
 * (rejectUnknownArgs, with rejectEqualsForm). Split from cli/cli-args.ts, whose imperative
 * single-flag parsers (flagValue, parseCountFlag, parseDurationFlag, parseRoleFlag, ...)
 * stay there — one module per layer, so the vocabulary a command accepts and the parsers
 * its body re-runs are related by import rather than mixed in one file. The gate runs in
 * cli.ts before the ready-repo gate and every command body, so a bad flag (misspelled,
 * duplicated, missing or malformed value, equals-form spelling) fails fast with an
 * actionable message instead of the command silently running with default behavior. */
import { fail } from "../terminal.js";
import { BRANCH_VALUE_ERROR, failFollowJsonRival, failOverDurationCap, parseCountFlag, parseDurationFlag, parsePositionFlag, parsePortFlag, rejectFlagLookingValue, rejectRepeatFlag, ROLE_VALUE_ERROR, TOKEN_VALUE_ERROR } from "./cli-args.js";
import { PAUSE_FOR_MAX_MS } from "../operator/pause-cap.js";
import { allRoleIds } from "../roles/roles.js";
import { didYouMean, suggestClosest, typoSuffix } from "../text/suggest.js";
import { gotSuffix } from "../text/text.js";
/** The declarative spec of one CLI flag: accepted spellings, the value parser, and the
 * repeat-rejection and unknown-argument gates a command's argument gate runs over it. */
export interface FlagSpec {
  /** Every accepted spelling, e.g. ["-f", "--follow"]. */
  names: string[];
  /** True when the flag consumes one following token as its value. */
  value?: boolean;
  /** True when the flag MAY consume one following token as its value — a valued flag whose
   * value token may be omitted (`wake --cancel [<n>]`), so the same spelling serves both the
   * bare and the valued form. The gate claims the next token only when it is present and does
   * not start with `-` (a bare `--cancel --role qa` must not swallow `--role` as the value),
   * validates it through `validate` when claimed, and otherwise claims the flag alone. */
  optionalValue?: boolean;
  /** How the value is named in error messages (e.g. "<id>"); defaults to "<value>". */
  valueName?: string;
  /** The error when the flag appears as the last argument with no value. Defaults to
   * `<first spelling> needs a value`, what the generic parse helpers (parseCountFlag,
   * parsePortFlag, parseDurationFlag) print; set it when the command's own parser phrases
   * the missing value more specifically, so this gate's early report — it runs before the
   * ready-repo gate and every command body — says exactly what that parser would have said. */
  missingValue?: string;
  /** Validate the flag's value SHAPE at the gate: call the same pure parse helper the
   * command body re-runs (parseCountFlag, parsePortFlag, parseDurationFlag) so a malformed
   * value (`--since bogus`, `-n 0`, `--port abc`) is named with the parser's own wording
   * before the ready-repo gate can mask it behind "not a git repository" — the same early
   * report missingValue gives the no-value case. Shape only: caps and rival-flag rules stay
   * in the command body, which orders them against its other flags deliberately. The body
   * re-running the identical pure helper cannot drift from what the gate accepted. */
  validate?: (value: string) => void;
}

/** One command's accepted flag list as error-message text (`--file <path>, --branch <name>, …`),
 * derived from the specs — the one home of the rendering, so the lists the error messages
 * print cannot drift from the vocabulary they name. */
function validFlagsList(specs: readonly FlagSpec[]): string {
  return specs
    .map(
      (s) =>
        s.names.join("/") +
        (s.value ? ` ${s.valueName ?? "<value>"}` : s.optionalValue ? ` [${s.valueName ?? "<value>"}]` : ""),
    )
    .join(", ");
}

/** The unknown-double-dash gate for the two parsers whose positionals are free-form text
 * (init's brief, prompt's message) and therefore cannot use rejectUnknownArgs wholesale:
 * each `--`-prefixed token must be a known flag spelling or it fails with the same
 * "unknown argument … (valid flags for tumwater CMD: …)" wording rejectUnknownArgs prints,
 * the list derived from the specs so adding a flag admits it everywhere at once. Equals-form
 * spellings of known flags fail first with rejectEqualsForm's message, as the generic gate
 * does. Non-double-dash tokens pass through untouched (the caller decides what they mean —
 * prompt content or a positional). Two call sites: parseInitArgs and parsePromptArgs. */
export function rejectUnknownDoubleDash(
  command: string,
  args: readonly string[],
  specs: readonly FlagSpec[],
): void {
  const known = new Set(specs.flatMap((s) => s.names));
  for (const arg of args) {
    rejectEqualsForm(arg, specs);
    if (arg.startsWith("--") && !known.has(arg)) failUnknownArgument(command, arg, specs);
  }
}

/** The one refusal for a token naming no known flag: the generic wording both the spec-parsed
 * gate (rejectUnknownArgs) and the free-form parsers' double-dash gate
 * (rejectUnknownDoubleDash) print, so the message cannot drift between the two gates. The
 * valid-flags list is followed by text/suggest.ts's did-you-mean hint when the token is a near
 * miss of an accepted spelling (`--rol` → `--role`), the same annotation every other unknown-X
 * error carries; a token far from every flag gets only the list. A bare token that names (or
 * nearly names) a role id, on a command taking ROLE_FLAG, instead gets `did you mean \`--role
 * <id>\`?` (`tumwater wake feature`); `role` is exempt because it peels its own positional id,
 * so a stray second token there is not a missing flag. Custom (config-defined) roles get no
 * hint: this parse-time gate has no config, so only allRoleIds() are matched. */
function failUnknownArgument(command: string, arg: string, specs: readonly FlagSpec[]): never {
  const spellings = specs.flatMap((s) => s.names);
  const roleId =
    specs.includes(ROLE_FLAG) && !arg.startsWith("-") && command !== "role"
      ? suggestClosest(arg, allRoleIds())
      : null;
  const suffix = roleId !== null ? didYouMean(`--role ${roleId}`) : typoSuffix(arg, spellings);
  fail(`unknown argument: ${arg} (valid flags for tumwater ${command}: ${validFlagsList(specs)})${suffix}`);
}

/** A `--flag=value` token's flag name ("--role" from "--role=feature"), or null when the
 * token is not in equals form. "--=x" and bare "--" carry no flag name and stay null. */
function equalsFormFlag(arg: string): string | null {
  if (!arg.startsWith("--")) return null;
  const eq = arg.indexOf("=");
  return eq > 2 ? arg.slice(0, eq) : null;
}

/** The one refusal for the `--flag=value` spelling this CLI does not accept: the flag named
 * before the "=" is KNOWN, so the caller's generic "unknown argument" would misreport a real
 * flag as a misspelling — instead name the offending token and the accepted space-separated
 * spelling. Silent for tokens not in equals form or naming no known flag, so the caller's own
 * unknown-argument error still fires. Runs in every parser's unknown-flag gate (the
 * rejectUnknownArgs loop, parseInitArgs, parsePromptArgs), so no command accepts or
 * misreports the form. */
export function rejectEqualsForm(
  arg: string,
  specs: readonly { names: readonly string[]; value?: boolean; optionalValue?: boolean; valueName?: string }[],
): void {
  const name = equalsFormFlag(arg);
  if (name === null) return;
  const spec = specs.find((s) => s.names.includes(name));
  if (!spec) return;
  fail(
    spec.value || spec.optionalValue
      ? `${arg} is not accepted — give the value as a separate token: \`${spec.names[0]} ${spec.valueName ?? "<value>"}\``
      : `${arg} is not accepted — ${spec.names[0]} takes no value (give it on its own)`,
  );
}

/** The `--role <id>` flag spec, shared by every role-targeting command (logs, reset-counters,
 * wake, abort, pause, resume): one definition of the flag's spelling and value shape so the
 * accepted vocabulary and its rendering in rejectUnknownArgs' error messages cannot drift
 * apart. */
export const ROLE_FLAG: FlagSpec = {
  names: ["--role"],
  value: true,
  valueName: "<id>",
  missingValue: ROLE_VALUE_ERROR,
};

/** The `--all` flag spec, taken only by `tumwater abort` (`abort --all` aborts every enabled
 * role in one request). A valueless targeting flag, so its spec carries only its spelling; the
 * abort command body keeps the --role-vs--all rivalry rule. Every other marker command keeps
 * its own flag set, so `pause --all` and the rest still fail as unknown flags. */
export const ABORT_ALL_FLAG: FlagSpec = { names: ["--all"] };

/** The missing-value error for `logs --transcript` (LOGS_TRANSCRIPT_FLAG's trailing gate). */
export const LOGS_TRANSCRIPT_VALUE_ERROR = "--transcript needs a role id (e.g. `--transcript feature`)";

/** The `--transcript <id>` flag spec of `logs`: the role whose agent transcript to print. A
 * separate constant from ROLE_FLAG because its missing-value text names `--transcript`. */
export const LOGS_TRANSCRIPT_FLAG: FlagSpec = {
  names: ["--transcript"],
  value: true,
  valueName: "<id>",
  missingValue: LOGS_TRANSCRIPT_VALUE_ERROR,
};

/** The `--start-log` flag spec of `logs`: the detached team's raw start log view
 * (cli-log-commands.ts's cmdLogsStartLog). Value-less, like NOTABLE_FLAG: the command body
 * owns the rival-flag refusals beside it. */
export const LOGS_START_LOG_FLAG: FlagSpec = { names: ["--start-log"] };

/** The `--for <duration>` flag spec factory, accepted by `pause` (the timed pause) and
 * `run` (the windowed run): one definition of the flag's spelling and value shape, beside
 * ROLE_FLAG, so the gate's accepted vocabulary and parseDurationFlag's error messages cannot
 * drift apart. `label` (e.g. "pause --for", "run --for") names the command in every message,
 * the same command-named pattern sinceFlagSpec follows: it rides into parseDurationFlag's
 * missing-value and malformed-duration messages as well as the over-cap one, so a trailing
 * `--for` reads `pause --for needs a value`, not a bare `--for needs a value`. validate
 * re-runs the shape parser at
 * the gate, so `pause --for xyz` and `run --for xyz` name the typo before the ready-repo gate
 * can mask it, and fails an over-cap value there too, so `pause --for 100d` in an
 * uninitialized directory names the cap instead of the not-initialized hint — the same
 * precedence the shape error already follows. An optional `hint` rides into that gate-level
 * cap message, exactly as the body's own check phrases it, so the wording cannot differ by
 * which check fired. The bodies keep their own cap checks: the GUI's pause paths
 * reach the writers without this CLI gate and still need the bound beside them. */
export function durationFlagSpec(label: string, hint?: string): FlagSpec {
  return {
    names: ["--for"],
    value: true,
    valueName: "<duration>",
    missingValue: `${label} needs a value`,
    validate: (value) => {
      failOverDurationCap(label, parseDurationFlag(label, value), PAUSE_FOR_MAX_MS, hint);
    },
  };
}

/** The hint `pause --for`'s over-cap failure carries: the gate's durationFlagSpec and cmdPause's
 * own re-parse beside the writer must phrase it identically, so the wording lives here once.
 * Other `--for` users (`run --for`) take no hint — their ceiling is an ordinary bound. */
export const PAUSE_FOR_OVERFLOW_HINT =
  "for a longer or standing pause run bare `tumwater pause` (lift it with `tumwater resume`)";

/** The `--in <duration>` flag spec, accepted by `wake` alone (the scheduled wake): one
 * definition of the flag's spelling and value shape, beside durationFlagSpec, so the gate's
 * accepted vocabulary and parseDurationFlag's error messages cannot drift apart. validate
 * re-runs the shape parser at the gate, so `wake --in xyz` names the typo before the
 * ready-repo gate can mask it, and fails an over-cap value there too (the same ceiling
 * `pause --for` honors, the same not-initialized-masking rationale durationFlagSpec records).
 * missingValue names the command for a trailing `--in` (`wake --in needs a value`), the same
 * command-named pattern durationFlagSpec and sinceFlagSpec follow. */
function inFlagSpec(command: string): FlagSpec {
  return {
    names: ["--in"],
    value: true,
    valueName: "<duration>",
    missingValue: `${command} --in needs a value`,
    validate: (value) => {
      failOverDurationCap(`${command} --in`, parseDurationFlag(`${command} --in`, value), PAUSE_FOR_MAX_MS);
    },
  };
}

/** `tumwater wake --in <duration>`: schedule the wake for later. Built by inFlagSpec, which
 * carries the spelling, the shared duration shape, the 90-day cap and the command-named
 * missing-value wording (`wake --in needs a value`). */
export const WAKE_IN_FLAG: FlagSpec = inFlagSpec("wake");

/** `tumwater stop --in <duration>`: the scheduled graceful stop, same shape and cap as wake's. */
export const STOP_IN_FLAG: FlagSpec = inFlagSpec("stop");

/** `tumwater stop --cancel`: drop the scheduled stop. */
export const STOP_CANCEL_FLAG: FlagSpec = { names: ["--cancel"] };

/** The `--cancel` flag spec for `tumwater wake --cancel [<n>]`: drop pending scheduled
 * wakes — bare, every pending wake (or the named roles' share); with an `--cancel <n>`, just
 * the Nth as `wake --list` numbers it. The optional value's shape is the shared position
 * parser's, so the gate and cmdWake's re-parse agree on positive-integer wording. */
export const WAKE_CANCEL_FLAG: FlagSpec = {
  names: ["--cancel"],
  optionalValue: true,
  valueName: "<n>",
  validate: (v) => parsePositionFlag("--cancel", v, "wake --cancel 2"),
};

/** The `--expect-id <wakeId>` flag spec for `tumwater wake --cancel <n>`: the seen-identity
 * guard the prompt and backlog position verbs carry, on the wake family's last position-keyed
 * write. The value is the wake's stable id — its marker file's stem, which `wake --list --json`
 * shows as each row's `wakeId` — so a cancel whose position now holds another scheduled wake
 * refuses with the shared list-changed sentence instead of dropping the wrong one. The stem is
 * an opaque token the body only compares, never re-parses, so the gate owns its whole shape
 * check: a missing or empty value fails naming the flag, and a flag-looking one is refused with
 * the shared rejectFlagLookingValue wording (a valued flag claims the next token even when it
 * looks like a known flag, so `--expect-id --json` would otherwise serve with the literal id
 * "--json"). */
export const WAKE_EXPECT_ID_FLAG: FlagSpec = {
  names: ["--expect-id"],
  value: true,
  valueName: "<wakeId>",
  missingValue: "wake --expect-id needs a value",
  validate: (value) => {
    if (value === "") fail("wake --expect-id needs a value");
    rejectFlagLookingValue("--expect-id", value);
  },
};

/** `wake --list`: print the pending scheduled wakes instead of writing one. Takes no value. */
export const WAKE_LIST_FLAG: FlagSpec = { names: ["--list"] };

/** The missing-value wording REASON_FLAG carries (the GREP_VALUE_ERROR idiom — the parser names
 * itself). Exported so cmdPause's own guard fails with the same string the gate does. */
export const REASON_VALUE_ERROR = "pause --reason needs a reason";

/** The `--reason <text>` flag spec, the one the gate admits for `pause` alone (the operator
 * pause's why; `bug`/`plan --retire --reason` are peeled in the backlog command's own parser,
 * not by this spec): one definition of the flag's spelling and value shape, beside ROLE_FLAG
 * and durationFlagSpec, so the gate's accepted vocabulary cannot drift from cmdPause's parse.
 * Exported so the gate and the command body share one definition of what `pause` accepts. The
 * 200-char cap stays in pauseTeam beside the marker it bounds, and per-role pauses carry no
 * reason, so cmdPause rejects the `--role` + `--reason` combination. */
export const REASON_FLAG: FlagSpec = {
  names: ["--reason"],
  value: true,
  valueName: "<text>",
  missingValue: REASON_VALUE_ERROR,
};

/** The one builder of the two windowed duration flags — `--since` opens a window, `--until`
 * ends it: the `<duration>` value shape, the command-named missing-value error, and the gate's
 * re-run of the shape parser, in one place so the two specs cannot drift apart, the same
 * one-definition rule the file's other flag specs follow. `label` (e.g. "logs --since") names
 * the command with the flag in every message, the command-named pattern durationFlagSpec
 * records. */
function windowDurationFlagSpec(name: "--since" | "--until", label: string): FlagSpec {
  return {
    names: [name],
    value: true,
    valueName: "<duration>",
    missingValue: `${label} needs a value`,
    validate: (value) => {
      parseDurationFlag(label, value);
    },
  };
}

/** The `--since <duration>` flag spec shared by the three windowed read-only views (logs,
 * history, report), built by windowDurationFlagSpec. The error wording differs per command —
 * every failure names its own command with the flag (`logs --since needs a value`, `logs
 * --since needs a duration like 45s, 90m, 1h30m, or 2d (got …)`), the same label the command
 * body's parseSinceFlag rides into its messages and the over-cap check already uses — so the
 * spec is a factory taking it, the same pattern grepFlagSpec arms its missing-value error
 * with. validate re-runs the shape parser at the gate; each window's 7-day cap and its
 * rival-flag rules stay in the command body beside the window read they bound. */
export function sinceFlagSpec(label: string): FlagSpec {
  return windowDurationFlagSpec("--since", label);
}

/** The `--until <duration>` flag spec of `logs`, `history` and `report`: ends the `--since`
 * window that long ago, built by windowDurationFlagSpec. `label` names the command with the
 * flag (e.g. "logs --until"). */
export function untilFlagSpec(label: string): FlagSpec {
  return windowDurationFlagSpec("--until", label);
}

/** The `-n <count>` flag spec, shared by the two tail views that take a row count (logs,
 * history): one definition of the flag's spelling and value shape, beside sinceFlagSpec, so the
 * gate's accepted vocabulary and parseCountFlag's error messages cannot drift apart. validate
 * re-runs the shape parser at the gate; the bodies keep their own defaults and rival rules. */
export const N_FLAG: FlagSpec = {
  names: ["-n"],
  value: true,
  valueName: "<count>",
  validate: (value) => {
    parseCountFlag("-n", value);
  },
};

/** The `--json` flag spec, shared by every command with a machine-readable form (status,
 * doctor, logs, history, diff, backlog, role, report, prompt --list): one definition of
 * the flag's spelling, beside ROLE_FLAG and sinceFlagSpec, so the gate's accepted vocabulary
 * cannot drift apart. It takes no value and carries no per-command wording — unlike its
 * siblings it needs neither a factory nor a missing-value error — so the constant is the
 * whole spec, and the render-vs-JSON switch stays in each command body beside its render. */
export const JSON_FLAG: FlagSpec = { names: ["--json"] };

/** The `--file <path>` flag spec, shared by every command that reads a prompt or a decision
 * from a file (`-` for stdin): brief, questions answer, init and prompt each gate the same
 * spelling and value shape, so the spec lives in one place and the gate's accepted vocabulary
 * cannot drift between their bodies. */
export const FILE_FLAG: FlagSpec = { names: ["--file"], value: true, valueName: "<path>" };

/** The `-f/--follow` flag spec, shared by every command with a follow view (logs, history,
 * status, queue, reviews, report, backlog, diff and quarantine — each snapshot command's
 * `-f/--follow`
 * twin): one
 * definition of the flag's spelling, beside ROLE_FLAG and JSON_FLAG, so the gate's accepted
 * vocabulary cannot drift apart. It takes no value, like JSON_FLAG; each body renders its
 * own live view, and detects the flag through hasFollowFlag, so the spelling lives in exactly
 * one place. */
export const FOLLOW_FLAG: FlagSpec = { names: ["-f", "--follow"] };

/** Whether an arg array carries the `-f/--follow` flag — the detection every follow-capable
 * command body spelled out as an `includes("-f") || includes("--follow")` one-liner over
 * its own arg array (`args` for status, queue, reviews, report, diff and quarantine; `rest`
 * for logs, history and backlog). Now derived from FOLLOW_FLAG's own spelling, so it cannot
 * drift from the gate's accepted vocabulary. */
export function hasFollowFlag(args: readonly string[]): boolean {
  return FOLLOW_FLAG.names.some((name) => args.includes(name));
}

/** Whether an arg array carries `-f/--follow`, refusing a `--json` found beside it through the
 * shared failFollowJsonRival sentence. The guard the follow-capable commands each spelled as
 * the same two-liner — `hasFollowFlag(x)` then `if (follow && x.includes("--json"))
 * failFollowJsonRival(label)` — so the rival pair cannot drift per command. `jsonLabel` is the
 * operator-facing name of the view (e.g. `"status --json"`); `args` is the array the command
 * scans (the raw args, or `rest` once a --grep value token has been peeled). */
export function parseFollowFlag(args: readonly string[], jsonLabel: string): boolean {
  const follow = hasFollowFlag(args);
  if (follow && args.includes("--json")) failFollowJsonRival(jsonLabel);
  return follow;
}

/** Whether an arg array names `flag` as a dispatch mode, ignoring a token an operator parked
 * in `--grep`'s value slot: `--grep` takes its pattern as a value, so a flag-shaped token
 * there (e.g. `plan --list --grep --show`) is the pattern to filter on, not a mode to route
 * to. `grepValueIndex` is `-1` when `--grep` is absent, so a flag at index 0 is never skipped
 * (the slot-skip only bites the token after a real `--grep`). Shared by the plan/backlog,
 * reviews, quarantine and salvage dispatches, each of which spelled out the same `indexOf` /
 * `+1` / skip-one-slot three-liner beside its `--show` branch. `--list` deliberately keeps
 * its plain `includes` check beside this: the list shell consumes the `--grep` pattern, so a
 * flag-shaped pattern like `--list --grep --list` still routes on the real `--list` token. */
export function modeNamed(args: readonly string[], flag: string): boolean {
  const grepAt = args.indexOf("--grep");
  const grepValueIndex = grepAt >= 0 ? grepAt + 1 : -1;
  return args.some((arg, i) => arg === flag && i !== grepValueIndex);
}

/** The `--ready` flag spec, accepted by `backlog`: keep only the entries no hold keeps from
 * being picked. Value-less, like STAT_FLAG. */
export const READY_FLAG: FlagSpec = { names: ["--ready"] };

/** The `--held` flag spec, accepted by `backlog`: keep only the entries a hold keeps from
 * being picked — READY_FLAG's inverse. Value-less, like READY_FLAG. */
export const HELD_FLAG: FlagSpec = { names: ["--held"] };

/** The `--list-checks` flag spec, accepted by `doctor`: print every check name in report order
 * without running any check, so an operator can pick a name for `tumwater doctor <check>...`.
 * Value-less, like JSON_FLAG; the doctor mode that owns the listing accepts only `--json` beside
 * it. */
export const LIST_CHECKS_FLAG: FlagSpec = { names: ["--list-checks"] };

/** The `--problems` flag spec, accepted by `doctor`: print only the warn and fail rows. Value-less,
 * like KILL_ORPHANS_FLAG. */
export const PROBLEMS_FLAG: FlagSpec = { names: ["--problems"] };

/** The `--kill-orphans` flag spec, accepted by `doctor`: first kill the orphaned processes the
 * orphans check lists, each with its descendants. Value-less, like PROBLEMS_FLAG. */
export const KILL_ORPHANS_FLAG: FlagSpec = { names: ["--kill-orphans"] };

/** The `--commit-backlog` flag spec, accepted by `doctor`: first commit each dirty tracked backlog
 * or brief file on the base branch before the report, under the primary-worktree lock, through the
 * operator backlog commit path. The second mutating doctor flag, after `--kill-orphans`.
 * Value-less, like KILL_ORPHANS_FLAG. */
export const COMMIT_BACKLOG_FLAG: FlagSpec = { names: ["--commit-backlog"] };

/** The `--resync-install` flag spec, accepted by `doctor`: re-sync the root checkout's install
 * on demand, under the merge lock, before the report (part 1/2; the Health surfaces that expose
 * it are part 2/2). The third mutating doctor flag, after `--kill-orphans` and `--commit-backlog`.
 * Value-less, like COMMIT_BACKLOG_FLAG. */
export const RESYNC_INSTALL_FLAG: FlagSpec = { names: ["--resync-install"] };

/** The `--drop-broken-pins` flag spec, accepted by `doctor`: first drop each `refs/tumwater/`
 * pin whose commit is gone — the manual `git update-ref -d` the `tumwater pins` row names. The
 * fourth mutating doctor flag, after `--kill-orphans`, `--commit-backlog` and `--resync-install`.
 * Value-less, like RESYNC_INSTALL_FLAG. */
export const DROP_BROKEN_PINS_FLAG: FlagSpec = { names: ["--drop-broken-pins"] };

/** The `--retire-leftovers` flag spec, accepted by `doctor`: first retire each disabled role's
 * leftover worktree, branch and merge ref in one pass — the reap for the `leftover role
 * branches` row, through the same `retireRole` core `tumwater retire --role <id>` uses. The
 * fifth mutating doctor flag, after `--kill-orphans`, `--commit-backlog`, `--resync-install` and
 * `--drop-broken-pins`. Value-less, like DROP_BROKEN_PINS_FLAG. */
export const RETIRE_LEFTOVERS_FLAG: FlagSpec = { names: ["--retire-leftovers"] };

/** The `--stat` flag spec, accepted by `diff --role`: print each patch as its `git diff --stat`
 * summary. Value-less, like JSON_FLAG. */
export const STAT_FLAG: FlagSpec = { names: ["--stat"] };

/** The `--overlaps` flag spec, accepted by `diff`: list the files two or more roles' pending
 * changes touch. Value-less, like STAT_FLAG. */
export const OVERLAPS_FLAG: FlagSpec = { names: ["--overlaps"] };

/** The missing-value wording for DIFF_PATH_FLAG. */
const DIFF_PATH_VALUE_ERROR = "diff --path needs a path (e.g. `--path src/cli.ts`)";

/** The `--path` flag spec, accepted by `diff --role`: keep only the part of each role's view
 * under one repo-relative file or directory. Valued, unlike OVERLAPS_FLAG. */
export const DIFF_PATH_FLAG: FlagSpec = {
  names: ["--path"],
  value: true,
  valueName: "<path>",
  missingValue: DIFF_PATH_VALUE_ERROR,
};

/** The `--patch` flag spec, accepted by `history <role> <n>`: append the run's commit patch.
 * Value-less, like STAT_FLAG. */
export const PATCH_FLAG: FlagSpec = { names: ["--patch"] };

/** The `--transcript` flag spec, accepted by `history <role> <n>`: append that run's agent
 * transcript to its trail. Value-less, like STAT_FLAG. */
export const TRANSCRIPT_FLAG: FlagSpec = { names: ["--transcript"] };

/** The `--prompt` flag spec: value-less, used by `logs` (the transcript view) and by the
 * `history <role>` trail (with `--transcript`). */
export const PROMPT_FLAG: FlagSpec = { names: ["--prompt"] };

/** The `--summary` flag spec, accepted by `history`: tally each role's run outcomes instead of
 * printing the rows. Value-less, like STAT_FLAG. */
export const SUMMARY_FLAG: FlagSpec = { names: ["--summary"] };

/** The `--count` flag spec, accepted by `logs`: tally the selected window's event types
 * instead of printing the rows. Value-less, like SUMMARY_FLAG. */
export const COUNT_FLAG: FlagSpec = { names: ["--count"] };

/** `logs --notable`: cull routine bookkeeping events the way the dashboard Activity feed's
 * Notable choice does, keeping only non-routine rows. Value-less like JSON_FLAG and COUNT_FLAG,
 * and a rival of the --transcript transcript view with the rest of the feed flags. */
export const NOTABLE_FLAG: FlagSpec = { names: ["--notable"] };

/** The `--force` flag spec, accepted by `retire` (the only override-the-rails command): one
 * definition of the flag's spelling beside ROLE_FLAG and JSON_FLAG, so the gate's accepted
 * vocabulary cannot drift from the command body's `args.includes("--force")`. */
export const FORCE_FLAG: FlagSpec = { names: ["--force"] };

/** The `--dry-run` flag spec: preview a reclaim pass or a retire without changing anything. Beside
 * FORCE_FLAG so its spelling lives with the other boolean flags the gate admits. */
export const DRY_RUN_FLAG: FlagSpec = { names: ["--dry-run"] };

/** The `--last` flag spec for `tumwater history <role> --last`: one definition of the flag's
 * spelling, beside JSON_FLAG, so history's gate and cmdRunDetail's arity guards cannot disagree on
 * what the command admits. Like --json it takes no value and needs no wording — the
 * command body owns the meaning (resolve the newest completed run instead of numbering
 * one) and the arity rules it implies. */
export const LAST_FLAG: FlagSpec = { names: ["--last"] };

/** The standard missing-value wording of `--grep <text>` for a command that names itself in
 * both halves: `"<cmd> --grep needs text (usage: tumwater <cmd> --grep <text>)"`. One builder so
 * the six commands whose wording is exactly this shape — salvage, reviews, backlog, quarantine,
 * issues, help — cannot drift apart; grepFlagSpec and parseGrepFlag both fail with it. The
 * `--list`-form views (backlog's list scan, prompt) and questions' `[--answered]` form, and
 * the "needs a pattern" wordings (logs, history, doctor), are different templates and keep
 * their own strings. */
export function grepValueError(command: string): string {
  return `${command} --grep needs text (usage: tumwater ${command} --grep <text>)`;
}

/** The `--grep <text>` flag spec shared by the two filtering views (logs, history): one
 * definition of the flag's spelling and value shape, beside ROLE_FLAG and sinceFlagSpec, so the
 * gate's accepted vocabulary cannot drift apart. The missing-value wording differs per command
 * (each names its own command), so the spec is a factory taking it — the same string
 * parseGrepFlag fails with in the command body. */
export function grepFlagSpec(missingValue: string): FlagSpec {
  return { names: ["--grep"], value: true, valueName: "<text>", missingValue };
}

/** The `--type <event type>` flag spec of `logs`' exact-type filter, beside grepFlagSpec: one
 * definition of the flag's spelling and value shape, so the gate's accepted vocabulary cannot
 * drift. The missing-value wording names the command (each names its own command), so the
 * spec is a factory taking it — the same string parseTypeFlag fails with in the command body. */
export function typeFlagSpec(missingValue: string): FlagSpec {
  return { names: ["--type"], value: true, valueName: "<event type>", missingValue };
}

/** The `--result <class>` flag spec of `history`'s outcome filter, beside grepFlagSpec: one
 * definition of the flag's spelling and value shape, so the gate's accepted vocabulary cannot
 * drift. The missing-value wording names the command, so the spec is a factory taking it — the
 * same string the body fails with; which classes are accepted is the command body's rule
 * (history-data.ts's HISTORY_RESULT_CLASSES). */
export function resultFlagSpec(missingValue: string): FlagSpec {
  return { names: ["--result"], value: true, valueName: "<class>", missingValue };
}

/** The `--open` filter flag of `issues`, beside CLOSED_FLAG: one definition of the flag's
 * spelling, so the gate's accepted vocabulary cannot drift from the read's own filter.
 * `issues` reads its state from the flag's position in the gate's argv, not from the gate's
 * result — a boolean flag leaves no value to carry — so the pair lives as a const pair. */
export const OPEN_FLAG: FlagSpec = { names: ["--open"] };

/** The `--closed` filter flag of `issues`, twin of OPEN_FLAG: it keeps only the rows for the
 * issues tumwater closed (the ledger's `closedRows`), which the unfiltered read lists after the
 * open ones. */
export const CLOSED_FLAG: FlagSpec = { names: ["--closed"] };

/** The `--lost` filter flag of `issues`, third of the state triple: it keeps the rows the ledger
 * records as closed upstream, which neither older state admits. */
export const LOST_FLAG: FlagSpec = { names: ["--lost"] };

/** The `--scan` flag of `issues`: the operator's on-demand read of the mirror — one scan through
 * the core the orchestrator's poll calls, then the list — so an issue filed a minute ago is
 * visible at once and a stopped team's mirror is never frozen. */
export const ISSUES_SCAN_FLAG: FlagSpec = { names: ["--scan"] };

/** The `--status <state>` flag spec of `reviews`' state filter, beside resultFlagSpec: one
 * definition of the flag's spelling and value shape, so the gate's accepted vocabulary cannot
 * drift. The missing-value wording names the command, so the spec is a factory taking it — the
 * same string the body fails with; which states are accepted is the command body's rule
 * (post-merge-review-render.ts's POST_REVIEW_STATES). */
export function statusFlagSpec(missingValue: string): FlagSpec {
  return { names: ["--status"], value: true, valueName: "<state>", missingValue };
}

/** `history --model <selector>[,...]`: keeps the runs that started on the listed models;
 * `missingValue` is the same string the command body fails with. */
export function modelFlagSpec(missingValue: string): FlagSpec {
  return { names: ["--model"], value: true, valueName: "<selector>", missingValue };
}

/** `history --by <role|model>`: how `--summary` groups its lines; `missingValue` is the same
 * string the command body fails with. */
export function byFlagSpec(missingValue: string): FlagSpec {
  return { names: ["--by"], value: true, valueName: "<role|model>", missingValue };
}

/** `tumwater gui`'s `--port <n>` flag: the dashboard port, shape-checked by parsePortFlag so
 * `gui --port abc` and `start --gui --port abc` are named before the ready-repo gate can mask
 * them. Shared by `gui` and `start --gui` (START_FLAG_SPECS) so the shape check and the
 * valid-flags error rendering cannot drift between the two commands. */
const PORT_FLAG: FlagSpec = {
  names: ["--port"],
  value: true,
  valueName: "<n>",
  validate: (value) => {
    parsePortFlag(value);
  },
};

/** `tumwater gui`'s `--all-interfaces` flag: serve the dashboard on every network
 * interface instead of loopback, exposing it to the LAN. Value-less. Shared by `gui` and
 * `start --gui` (START_FLAG_SPECS) so the accepted vocabulary cannot drift between the
 * two commands. */
const ALL_INTERFACES_FLAG: FlagSpec = { names: ["--all-interfaces"] };

/** `tumwater gui`'s `--token <secret>` flag: the dashboard auth token, the gate behind
 * which the dashboard sits when the operator protects it. Shared by `gui` and
 * `start --gui` (START_FLAG_SPECS); its missing-value wording is TOKEN_VALUE_ERROR, the
 * same error cmdGui and cmdStart's tokenValueProblem re-check fail with. */
const TOKEN_FLAG: FlagSpec = {
  names: ["--token"],
  value: true,
  valueName: "<secret>",
  missingValue: TOKEN_VALUE_ERROR,
};

/** `tumwater start`'s flag vocabulary: `--branch <name>` (the target branch, parsed by
 * parseBranchFlag), `--once` (one full round of runs, then exit), `--json` (with `--once`, print
 * the round's outcomes as one JSON document), `--role <id>`
 * (scope a --once round to one role, parsed by parseRoleFlag), `--gui` (also serve the browser
 * dashboard), and `--port <n>`, `--all-interfaces` and `--token <secret>` (forwarded onto the
 * dashboard child, shared with `tumwater gui`). Exported
 * so the caller's rejectUnknownArgs check and its tests share one definition of what `start`
 * (and its hidden alias `run`) accepts — before this vocabulary existed, run parsed --branch
 * and silently ignored every other flag, so a typo'd option ran the daemon with default
 * behavior. */
export const START_FLAG_SPECS: FlagSpec[] = [
  { names: ["--branch"], value: true, valueName: "<name>", missingValue: BRANCH_VALUE_ERROR },
  { names: ["--once"] },
  JSON_FLAG,
  // `run --gui` is the one-command form of the dashboard: it boots the team and serves the
  // browser dashboard on its defaults, loopback on port 7180. `--port <n>` (shared with `tumwater
  // gui` via PORT_FLAG) picks another port, and `--all-interfaces`/`--token <secret>` (shared
  // with `tumwater gui` via ALL_INTERFACES_FLAG/TOKEN_FLAG) forward onto the dashboard child
  // exactly as a direct `tumwater gui` would serve them. `run --gui --once` and any of the
  // three dashboard-only flags without `--gui` are refused in cmdStart beside the timer it arms.
  { names: ["--gui"] },
  PORT_FLAG,
  ALL_INTERFACES_FLAG,
  TOKEN_FLAG,
  // `run --for <duration>` (the windowed run): the same spec `pause --for` passes, so the
  // gate's accepted vocabulary and parseDurationFlag's error wording cannot drift; the
  // 90-day cap is the spec's own validate (shared with pause), and the --once rival rule
  // stays in cmdStart beside the timer it arms.
  durationFlagSpec("start --for"),
  ROLE_FLAG,
  // `start --detach`: launch the team in the background — the launcher spawns this same command
  // minus --detach with its output appended to .tumwater/log/start.log and exits once the team
  // reads running (or fails with the log's tail). The rival rules (--once and --role refused)
  // live in cmdStart beside the launch; the dashboard flags combine with it unchanged.
  { names: ["--detach"] },
];

/** `tumwater gui`'s flag vocabulary: `--port <n>` (the dashboard port), `--all-interfaces`,
 * and `--token <secret>` (the dashboard auth token), each shared with `start --gui` via the
 * same module const so the accepted vocabulary cannot drift between the two commands.
 * Exported so cli.ts's rejectUnknownArgs check and its tests share one definition of what
 * `gui` accepts, like every other command's spec in this module; cmdGui re-runs parsePortFlag
 * and the token value check on the accepted args, so the gate and the body cannot drift apart. */
export const GUI_FLAG_SPECS: FlagSpec[] = [PORT_FLAG, ALL_INTERFACES_FLAG, TOKEN_FLAG];

/** Fail when any argument was not consumed by this command's known flags — a misspelled flag
 * (e.g. `--rol` instead of `--role`) would otherwise be silently ignored and the command runs with
 * default behavior, which is worse than an error: `reset-counters --rol x` zeroed every role
 * instead of one, and `gui --portt 8080` served on the default port. Valueless flags claim one
 * token; valued flags claim two — and a valued flag left without its value fails right here, with
 * the spec's missingValue wording: cli.ts runs this gate before the ready-repo gate and the command
 * bodies, so a missing value must be named before any environment check ("not a git repository")
 * can mask it from an operator typing `tumwater pause --role` outside an initialized repo. A
 * repeated flag fails: the parsers in cli/cli-args.ts read flags with indexOf, so a second
 * occurrence used to be silently dropped and the operator's later value (gui --port 8000 --port
 * 9000, logs -n 5 -n 10) never took effect — the same "may only be given once" rule
 * rejectDuplicateFlags (cli-command-args.ts) applies to the free-form parsers' flags. The check
 * is keyed by spec, so alias spellings (-f
 * and --follow) count as one flag, while a flag-shaped VALUE claimed by an earlier flag is not a
 * repeat. */
export function rejectUnknownArgs(command: string, args: string[], specs: FlagSpec[]): void {
  if (args.length === 0) return;
  const claim = flagClaims(specs);
  const seen = new Set<FlagSpec>();
  const consumed = new Array<boolean>(args.length).fill(false);
  for (let i = 0; i < args.length; i++) {
    if (consumed[i]) continue;
    const arg = args[i] ?? ""; // Unreachable fallback: the loop bound guarantees a token here.
    const spec = claim.get(arg) ?? rejectUnknownFlag(command, arg, specs);
    rejectRepeatFlag(seen.has(spec), spec.names[0]!);
    seen.add(spec);
    consumeFlagOccurrence(spec, args, i, consumed);
  }
}

/** The spelling-to-spec claim map rejectUnknownArgs keyed its loop on: every accepted flag
 * spelling maps to the spec declaring it, alias spellings (-f and --follow) sharing one spec
 * entry. Built once up front so a token look-up is a map get, not a scan. */
function flagClaims(specs: readonly FlagSpec[]): Map<string, FlagSpec> {
  const claim = new Map<string, FlagSpec>();
  for (const spec of specs) for (const name of spec.names) claim.set(name, spec);
  return claim;
}

/** The one refusal for a token naming no known flag: an equals-form token first reroutes
 * through rejectEqualsForm, which names a REAL flag's offending `--flag=value` spelling
 * before the generic "unknown argument" misreports `--role=feature` as a misspelling; then
 * a command with no flags at all fails with the takes-no-arguments wording; otherwise the
 * shared unknown-argument wording (with its did-you-mean hint) fires. Returns never, so the
 * caller's `claim.get(arg) ?? rejectUnknownFlag(...)` narrows `spec` to a known FlagSpec. */
function rejectUnknownFlag(command: string, arg: string, specs: FlagSpec[]): never {
  // An equals-form token names a real flag; refuse it with its own message before the
  // generic "unknown argument" misreports `--role=feature` as a misspelling.
  rejectEqualsForm(arg, specs);
  if (specs.length === 0) fail(`tumwater ${command} takes no arguments${gotSuffix(arg)}`);
  failUnknownArgument(command, arg, specs);
}

/** The token-claim loop every flag kind's claim shares: mark `width` tokens starting at `i`
 * as consumed, clamped at the end of `consumed`, so a later loop iteration skips the flag
 * and any value it claimed. One home for the claim, so the three flag kinds' token-claiming
 * cannot drift apart — the claim width is the only per-kind difference. */
function claimTokens(consumed: boolean[], i: number, width: number): void {
  for (let j = 0; j < width && i + j < consumed.length; j++) consumed[i + j] = true;
}

/** A valued flag's claim, called only when `spec.value` is set: fail when the flag is left
 * without its value (its `missingValue` wording, or the default `<first spelling> needs a
 * value`), name a malformed one via the spec's validate call, then claim the two tokens.
 * The value is marked only after the value checks pass, so a failed value is never silently
 * swallowed. */
function valueClaim(spec: FlagSpec, args: string[], i: number, consumed: boolean[]): void {
  if (i === args.length - 1) fail(spec.missingValue ?? `${spec.names[0]} needs a value`);
  // The value exists (the trailing-no-value case failed above): name a malformed one now,
  // before the ready-repo gate or any environment check can mask it.
  spec.validate?.(args[i + 1] ?? "");
  claimTokens(consumed, i, 2);
}

/** An optional-value flag's claim, called only when `spec.optionalValue` is set. An
 * optional-value flag claims the following token only when it is present and does not
 * start with `-`: a bare `--cancel --role qa` must keep `--role` free for its own claim, so
 * the flag alone is consumed and the token is validated only once it is genuinely the value. */
function optionalValueClaim(spec: FlagSpec, args: string[], i: number, consumed: boolean[]): void {
  const hasOptionalValue = i + 1 < args.length && !(args[i + 1] ?? "").startsWith("-");
  if (hasOptionalValue) spec.validate?.(args[i + 1] ?? "");
  claimTokens(consumed, i, hasOptionalValue ? 2 : 1);
}

/** Consume one recognised flag occurrence — one branch per flag kind the FlagSpec type
 * admits, each a single call: a valued flag's missing-value fail and value validation,
 * an optional-value flag's conditional claim, and a bare flag's one-token claim. */
function consumeFlagOccurrence(spec: FlagSpec, args: string[], i: number, consumed: boolean[]): void {
  if (spec.value) valueClaim(spec, args, i, consumed);
  else if (spec.optionalValue) optionalValueClaim(spec, args, i, consumed);
  else claimTokens(consumed, i, 1);
}
