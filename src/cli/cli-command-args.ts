/** The free-form-prompt commands' bespoke argument parsers: `tumwater init` and
 * `tumwater prompt`, whose positionals are prompt TEXT rather than a token list. Every
 * shared helper in cli/cli-args.ts assumes flags claim their tokens and rejects whatever is
 * left over — exactly wrong here, where a misspelled flag must fail instead of being
 * silently baked into the prompt that every role then runs from. Both parsers therefore
 * hand-roll the same discipline (a double-dash token must be a known flag, given at most
 * once; single-dash tokens are content) and share failStrayArg, so they live together
 * apart from cli/cli-args.ts's generic machinery. The one --file I/O in the CLI's arg layer —
 * the prompt-file reads and the stdin memo — lives beside them in cli/cli-prompt-file.ts, the
 * cross-command prompt-source module. The parsers that do not carry free-form prompt text — the
 * generic peelPositionals, doctor's parseDoctorChecks and history's historyTrailForm — sit with
 * the command bodies they serve, so this module keeps only the two free-form parsers it names. */

import { failOverDurationCap, parseBranchFlag, parseDurationFlag, parseGrepFlag, parsePositionFlag, rejectFlagLookingValue, rejectRepeatFlag } from "./cli-args.js";
import { promptFileValue, readPromptFileArg, readPromptFileChecked } from "./cli-prompt-file.js";
import { PAUSE_FOR_MAX_MS } from "../operator/pause-cap.js";
import {
  type FlagSpec,
  FILE_FLAG,
  FOLLOW_FLAG,
  JSON_FLAG,
  ROLE_FLAG,
  rejectUnknownDoubleDash,
} from "./cli-flag-specs.js";
import { ROLE_VALUE_ERROR } from "./cli-args.js";
import { fail } from "../terminal.js";
import { templateIds, unknownTemplateError } from "../init/init-templates.js";

/** Fail when any token is not at one of the `claimed` positions — the shared "no extra tokens"
 * check for commands whose positionals are free-form prompt text (init, prompt): with their
 * flags present, every other token would be silently baked into the prompt. Names the first
 * stray token in the standard `unexpected argument <json> — <reason>` shape so the call sites'
 * messages cannot drift. */
function failStrayArg(args: string[], reason: string, ...claimed: number[]): void {
  const extra = args.find((_, i) => !claimed.includes(i));
  if (extra !== undefined) fail(`unexpected argument ${JSON.stringify(extra)} — ${reason}`);
}

/** The two positions a valued flag claims for a free-form-prompt parser's stray-argument
 * accounting: the flag token and its value — the flag and its value are never prompt content.
 * Empty when the flag is absent, so a negative index never over-claims a real token. The one
 * shape every valued-flag pair claims for the parsePromptFlags/parsePromptArgs stray-argument
 * accounting — `--role`, `--grep`, `--at` in parsePromptFlags and `--file` in editPromptArgs
 * ("claimed like --role's": each site is this same pair) — so no site can drift from the others. */
function pairClaim(flagIndex: number): number[] {
  return flagIndex >= 0 ? [flagIndex, flagIndex + 1] : [];
}

/** init's flag vocabulary (plans/portability.md §7/7, correction 1): --file and --branch take
 * a value; --adopt, --dry-run and --json are valueless and are never prompt content. One
 * definition, shared by the unknown-flag loop and the `--flag=value` refusal inside it. */
const INIT_FLAG_SPECS: readonly FlagSpec[] = [
  FILE_FLAG,
  { names: ["--branch"], value: true, valueName: "<name>" },
  { names: ["--template"], value: true, valueName: "<id>" },
  { names: ["--adopt"] },
  { names: ["--dry-run"] },
  { names: ["--list-templates"] },
  JSON_FLAG,
];
/** init's valueless flags, derived from the vocabulary so the two lists cannot drift. */
const INIT_BOOLEAN_FLAGS: readonly string[] = INIT_FLAG_SPECS.filter((s) => !s.value).flatMap((s) => s.names);

/** The refusal both `--list-templates` prompt conflicts share: the flag only lists the catalog,
 * so it takes no prompt. Two call sites in parseInitArgs: the `--file` branch and the
 * positional-token branch. */
const LIST_TEMPLATES_PROMPT_ERROR =
  "--list-templates takes no prompt — run `tumwater init --list-templates` alone";

/** The two parsers' shared "each flag at most once" rule: refuse a repeated flag with the
 * same "may only be given once" wording the spec-driven gate applies to the spec-parsed
 * commands (cli-flag-specs.ts's rejectUnknownArgs, through rejectRepeatFlag). Two call
 * sites: assertInitFlags (over every known flag) and scanPromptFlags (over every prompt flag
 * but the repeatable --attach and the follow pair, whose repeat parsePromptFollow refuses). */
function rejectDuplicateFlags(args: readonly string[], flags: readonly string[]): void {
  for (const flag of flags) rejectRepeatFlag(args.filter((a) => a === flag).length > 1, flag);
}

/** The fields `parseInitArgs` resolves for `tumwater init`, returned to the caller as one
 * object. */
interface InitArgs {
  prompt: string;
  branch: string | null;
  template: string | null;
  listTemplates: boolean;
  adopt: boolean;
  dryRun: boolean;
  json: boolean;
}

/** The flag-vocabulary gate for `tumwater init`: every double-dash token must be a known
 * INIT_FLAG_SPECS flag, each given at most once. Without it a misspelled --file would be baked
 * into the brief text — injected into every run of every role until someone edits the project
 * brief. */
function assertInitFlags(args: string[]): void {
  const known = INIT_FLAG_SPECS.flatMap((s) => s.names);
  // The unknown-double-dash gate reads the specs, so the list its error names admits exactly
  // what the duplicate-flag check below accepts — one vocabulary, one message renderer.
  rejectUnknownDoubleDash("init", args, INIT_FLAG_SPECS);
  rejectDuplicateFlags(args, known);
}

/** Resolve `--template <id>` from the argument list, refusing an empty id, an id unknown to
 * the catalog, and a `--template` given alongside `--list-templates`. Validated here so an
 * unknown id fails before initProject runs any side effect — before a half-seeded repo can
 * result from a typo'd id. */
function resolveInitTemplate(args: string[], listTemplates: boolean): string | null {
  // Validate the template id here, so an unknown one fails before initProject runs any side
  // effect — and before a half-seeded repo can result from a typo'd id.
  const templateFlag = args.indexOf("--template");
  let template: string | null = null;
  if (templateFlag >= 0) {
    // The same slipped-`--`-flag guard the sibling init value slots apply (--file via
    // promptFileValue, --branch via parseBranchFlag): a template id never starts with `-`,
    // so `--template --dry-run` names its own slipped flag rather than reporting it as an
    // unknown template.
    rejectFlagLookingValue("--template", args[templateFlag + 1]);
    template = args[templateFlag + 1] ?? "";
    if (!template) fail("--template needs an id");
    if (!templateIds().includes(template)) {
      fail(unknownTemplateError(template));
    }
  }
  if (listTemplates && templateFlag >= 0) {
    fail("--list-templates takes no --template — it lists the catalog, it does not use one");
  }
  return template;
}

/** The `--file` branch of `parseInitArgs`: when the flag is present the prompt comes from the
 * file, so every other positional is claimed (refused as stray) and the file's exact contents
 * are read as the prompt — unless `--list-templates` conflicts, which takes no prompt at all.
 * Returns null when no `--file` flag is present. */
function resolveInitFileArg(args: string[], base: Omit<InitArgs, "prompt">): InitArgs | null {
  const fileFlag = args.indexOf("--file");
  if (fileFlag < 0) return null;
  const file = promptFileValue(args[fileFlag + 1]);
  const claimed = [fileFlag, fileFlag + 1];
  const branchFlag = args.indexOf("--branch");
  if (branchFlag >= 0) claimed.push(branchFlag, branchFlag + 1);
  const templateFlag = args.indexOf("--template");
  if (templateFlag >= 0) claimed.push(templateFlag, templateFlag + 1);
  for (const flag of INIT_BOOLEAN_FLAGS) {
    if (args.includes(flag)) claimed.push(args.indexOf(flag));
  }
  failStrayArg(args, "with --file the prompt comes from the file", ...claimed);
  // init keeps the plain file read: unlike prompt/plan/bug/brief/questions, its help does
  // not offer "-" for stdin, and a literal path named "-" was what this branch always read.
  const contents = readPromptFileChecked(file);
  if (base.listTemplates) {
    fail(LIST_TEMPLATES_PROMPT_ERROR);
  }
  return { ...base, prompt: contents };
}

/** Reconstruct the positional prompt text for `tumwater init`: everything except the
 * `--branch`/`--template` pairs and the valueless flags is prompt text. The join keeps
 * single-dash tokens as content, exactly as before — with no flag present this is the old
 * args.join(" "). */
function joinInitPrompt(args: string[]): string {
  const promptTokens: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (arg === "--branch" || arg === "--template") i++; // Skip the pair's value too.
    else if (!INIT_BOOLEAN_FLAGS.includes(arg)) promptTokens.push(arg);
  }
  return promptTokens.join(" ");
}

/** `tumwater init` argument handling. Init's positionals are free-form prompt text, so
 * rejectUnknownArgs (which rejects ANY unconsumed token) can't be used wholesale. The rules
 * instead: a double-dash token must be a known flag from INIT_FLAG_SPECS, each given at most
 * once; with `--file` present nothing but the other flags may accompany it; a `--branch
 * <name>` pair and the valueless flags are never prompt content; single-dash positionals are
 * prompt content, not flags. */
export function parseInitArgs(args: string[]): InitArgs {
  assertInitFlags(args);
  const branch = parseBranchFlag(args);
  const adopt = args.includes("--adopt");
  const dryRun = args.includes("--dry-run");
  const listTemplates = args.includes("--list-templates");
  const template = resolveInitTemplate(args, listTemplates);
  const json = args.includes("--json");
  const base = { branch, template, listTemplates, adopt, dryRun, json };
  const fromFile = resolveInitFileArg(args, base);
  if (fromFile !== null) return fromFile;
  const prompt = joinInitPrompt(args);
  if (listTemplates && prompt.trim() !== "") fail(LIST_TEMPLATES_PROMPT_ERROR);
  return { ...base, prompt };
}

/** The seven modes of `tumwater prompt`: enqueue free-form text (the default), list the queue,
 * cancel one entry by its 1-based position, edit one entry's text in place by that same
 * position, move one entry to the head of its role's queue (`--top <n>`), move one to the back
 * (`--bottom <n>`), or print one entry in full (`--show <n>`). `role` is the raw
 * `--role <id>` value (null when absent) — cli.ts validates it
 * against the live config, since this parser has no config to read. `json` is every mode:
 * the machine-readable render of the same view — for the four queue-mutating modes and the
 * enqueue forms, one acknowledgement object the command prints in place of its prose reply. */
type PromptArgs =
  | { mode: "enqueue"; role: string | null; text: string; atDelayMs: number | null; attachPaths: string[]; json: boolean }
  | { mode: "list"; role: string | null; json: boolean; grep: string | null; follow: boolean }
  | { mode: "cancel"; role: string | null; position: number; json: boolean; expectId: string | null }
  | { mode: "edit"; role: string | null; position: number; text: string | null; attachPaths: string[]; atDelayMs: number | null; json: boolean; expectId: string | null }
  | { mode: "top"; role: string | null; position: number; json: boolean; expectId: string | null }
  | { mode: "bottom"; role: string | null; position: number; json: boolean; expectId: string | null }
  | { mode: "show"; role: string | null; position: number; json: boolean };

/** prompt's flag vocabulary, one definition shared by the unknown-flag loop and the
 * equals-form refusal inside it (ROLE_FLAG rides in with its shared missing-value wording). */
const PROMPT_FLAG_SPECS: readonly FlagSpec[] = [
  ROLE_FLAG,
  { names: ["--list"] },
  JSON_FLAG,
  FOLLOW_FLAG,
  { names: ["--cancel"], value: true, valueName: "<n>" },
  { names: ["--edit"], value: true, valueName: "<n>" },
  { names: ["--top"], value: true, valueName: "<n>" },
  { names: ["--bottom"], value: true, valueName: "<n>" },
  { names: ["--show"], value: true, valueName: "<n>" },
  // The seen-identity guard's flag: the prompt id `prompt --list --json` shows, which the four
  // position-keyed verbs refuse a write against when the position now holds another prompt.
  { names: ["--expect-id"], value: true, valueName: "<id>" },
  FILE_FLAG,
  { names: ["--at"], value: true, valueName: "<duration>" },
  { names: ["--attach"], value: true, valueName: "<path>" },
  { names: ["--grep"], value: true, valueName: "<text>" },
];

/** The shared result of parsePromptFlags' scan: every index, claim and value the per-mode
 * branches below read, on one struct, so the scanner owns all cross-mode checks and the
 * branches only assemble each return shape. */
interface PromptFlags {
  role: string | null;
  jsonFlags: number[];
  listFlag: number;
  followClaim: number[];
  cancelFlag: number;
  editFlag: number;
  topFlag: number;
  bottomFlag: number;
  showFlag: number;
  fileFlag: number;
  grepRaw: string | null;
  grepClaim: number[];
  roleClaim: number[];
  attachPaths: string[];
  attachClaims: number[];
  atDelayMs: number | null;
  atClaim: number[];
  /** The `--expect-id` value: the prompt id the four position verbs' guard takes, null when
   * the flag is absent. */
  expectId: string | null;
  /** The flag and its value token's positions — claimed like --role's so the pair is never
   * stray-claimed or baked into replacement text. Empty when the flag is absent. */
  expectIdClaim: number[];
}

/** The raw index bundle the prompt checks read, gathered once by scanPromptFlags so each
 * check helper reads indices without re-scanning args. */
interface PromptScan {
  jsonFlags: number[];
  listFlag: number;
  cancelFlag: number;
  editFlag: number;
  topFlag: number;
  bottomFlag: number;
  showFlag: number;
  fileFlag: number;
  atFlag: number;
  attachFlags: number[];
  roleFlag: number;
  followFlags: number[];
  expectIdFlag: number;
}

/** The fifteen `--list`/`--cancel`/`--edit`/`--top`/`--bottom`/`--show` mode pairs that may not
 * combine: the ten original pairs in their exact order, then the five `--bottom` pairs. */
const PROMPT_MODE_EXCLUSIONS: readonly (readonly [string, string])[] = [
  ["--list", "--cancel"],
  ["--list", "--edit"],
  ["--cancel", "--edit"],
  ["--list", "--top"],
  ["--cancel", "--top"],
  ["--edit", "--top"],
  ["--list", "--show"],
  ["--cancel", "--show"],
  ["--edit", "--show"],
  ["--top", "--show"],
  ["--list", "--bottom"],
  ["--cancel", "--bottom"],
  ["--edit", "--bottom"],
  ["--top", "--bottom"],
  ["--bottom", "--show"],
];

/** The flag-vocabulary gate and the once-check: the unknown-double-dash gate, the index
 * collections, rejectDuplicateFlags's once-check and the leftover-`--grep` repeat all ride
 * here, one scan, one home. `consumed` holds the peeled `--grep` pair's positions — the flag
 * token and its value token, which parsePromptFlags' parseGrepFlag already took as pattern
 * text — so both are invisible to every collection here and a flag-shaped pattern cannot
 * impersonate a rival flag, while the indices that remain still address the original args
 * for the mode branches' stray-argument claims. */
function scanPromptFlags(args: string[], consumed: ReadonlySet<number>): PromptScan {
  // The unknown-double-dash gate reads PROMPT_FLAG_SPECS, so the list its error names admits
  // exactly what the duplicate-flag check below accepts — one vocabulary, one message renderer.
  // The grep pair is peeled before the scan, so its value token never reaches the gate: a
  // flag-shaped pattern is text, like every other --grep view.
  const scanArgs = args.filter((_, i) => !consumed.has(i));
  rejectUnknownDoubleDash("prompt", scanArgs, PROMPT_FLAG_SPECS);
  const unpeeled = (i: number) => !consumed.has(i);
  // The one "this token is the named flag and not a peeled --grep pair token" test every
  // collection below shares: unpeeled keeps a flag-shaped pattern from impersonating a rival
  // flag or becoming a stray claim, so the guard has a single home and each collection reads
  // as "indices of <flag>, ignoring the peeled pair".
  const match = (flag: string) => (a: string, i: number) => a === flag && unpeeled(i);
  // --json's positions, collected in one pass: the list branch's stray-argument claim and
  // json flag need the indices (the once-check rides rejectDuplicateFlags below).
  const jsonFlags = args.flatMap((a, i) => (match("--json")(a, i) ? [i] : []));
  const listFlag = args.findIndex(match("--list"));
  const cancelFlag = args.findIndex(match("--cancel"));
  const editFlag = args.findIndex(match("--edit"));
  const topFlag = args.findIndex(match("--top"));
  const bottomFlag = args.findIndex(match("--bottom"));
  const showFlag = args.findIndex(match("--show"));
  const fileFlag = args.findIndex(match("--file"));
  const atFlag = args.findIndex(match("--at"));
  const expectIdFlag = args.findIndex(match("--expect-id"));
  // -f/--follow's positions, like --json's: the list branch claims them in its stray-argument
  // accounting, and the enqueue branch refuses the --follow spelling by name before it can be
  // baked into the queued text (the -f spelling stays free-form content in that mode). A token
  // in the peeled grep pair is gone, so it is never a follow flag here. It keeps the
  // .includes spelling for its two names (-f and --follow) — the one collection not on match.
  const followFlags = args.flatMap((a, i) => (FOLLOW_FLAG.names.includes(a) && unpeeled(i) ? [i] : []));
  // --attach is repeatable: every occurrence claims itself and its value token, like --role's
  // single pair, so the pairs ride out of the prompt text in every mode.
  const attachFlags = args.flatMap((a, i) => (match("--attach")(a, i) ? [i] : []));
  const roleFlag = args.findIndex(match("--role"));
  // --attach is repeatable, so the once-check skips it. Follow is checked by parsePromptFollow
  // instead of the raw occurrence count here: a `-f` in a valued flag's slot is that flag's
  // value, so only an unconsumed follow token is a repeat.
  const known = PROMPT_FLAG_SPECS.flatMap((s) => s.names).filter(
    (f) => f !== "--attach" && !FOLLOW_FLAG.names.includes(f),
  );
  rejectDuplicateFlags(scanArgs, known);
  // A `--grep` beyond the peeled first is a duplicate, not a second filter: parseGrepFlag only
  // peels one pair, so a second --grep token survives into the scan and is refused by name
  // like any other repeated flag.
  if (args.some(match("--grep"))) rejectRepeatFlag(true, "--grep");
  return { jsonFlags, listFlag, cancelFlag, editFlag, topFlag, bottomFlag, showFlag, fileFlag, atFlag, attachFlags, roleFlag, followFlags, expectIdFlag };
}

/** The fifteen mode mutual exclusions: the mutually-exclusive `--list`/`--cancel`/`--edit`/
 * `--top`/`--bottom`/`--show` pairs, in the table's order, so the first failing pair reports as it
 * did before. */
function assertPromptModesDisjoint(scan: PromptScan): void {
  const index: Readonly<Record<string, number>> = {
    "--list": scan.listFlag,
    "--cancel": scan.cancelFlag,
    "--edit": scan.editFlag,
    "--top": scan.topFlag,
    "--bottom": scan.bottomFlag,
    "--show": scan.showFlag,
  };
  for (const [a, b] of PROMPT_MODE_EXCLUSIONS) {
    // All six keys are always present in the object; ?? -1 just satisfies the strict
    // indexed-access typing without changing the (never-undefined) compare.
    if ((index[a] ?? -1) >= 0 && (index[b] ?? -1) >= 0) fail(`${a} and ${b} are mutually exclusive`);
  }
}

/** The `--role <id>` value pair: its raw value, its missing-value refusal and the pair it
 * claims, verbatim. */
function parsePromptRole(args: string[], roleFlag: number): { role: string | null; roleClaim: number[] } {
  const roleRaw = roleFlag >= 0 ? args[roleFlag + 1] : undefined;
  if (roleFlag >= 0 && (!roleRaw || roleRaw.startsWith("--"))) fail(ROLE_VALUE_ERROR);
  const role = roleRaw ?? null;
  // The flag and its value are never prompt content: --role is a scope, not text. Only claimed
  // when actually present — negative indexes would over-claim real tokens.
  const roleClaim = pairClaim(roleFlag);
  return { role, roleClaim };
}

/** The missing-or-empty `--grep` wording parseGrepFlag's own fail uses (parsePromptFlags
 * peels --grep with it, like every sibling filtering view; the ACP `/inbox --grep` arm imports
 * the same wording). */
export const PROMPT_GREP_VALUE_ERROR = "--grep needs text (usage: tumwater prompt --list --grep <text>)";

/** The `--grep <text>` list-only gate and its pair claim, verbatim. parseGrepFlag — peeled
 * by parsePromptFlags ahead of this — already refuses a missing or empty pattern and treats
 * a flag-shaped value token as the pattern, so only the --list-only refusal remains here,
 * beside the flag-and-value claim computed from the original --grep index so the
 * stray-argument accounting excuses both tokens in every mode. */
function parsePromptGrep(grepRaw: string | null, listFlag: number, grepFlag: number): { grepRaw: string | null; grepClaim: number[] } {
  if (grepRaw !== null && listFlag < 0) fail("--grep only applies to --list");
  const grepClaim = pairClaim(grepFlag);
  return { grepRaw, grepClaim };
}

/** The `-f/--follow` pair: its list-only refusal and the positions it claims. Outside the
 * list mode the `-f` spelling is free-form content (the free-form rule), while the `--follow`
 * spelling names the missing `--list` instead of being baked into the queued text. A token in
 * a valued flag's value slot is that flag's value, not the follow flag: `--list --grep -f`
 * keeps `-f` as the literal pattern (the peeled grep pair already removes the token, so the
 * value-slot table below covers only the other valued flags), and `--list --follow --grep -f`
 * still follows with that pattern. Only the value-slot occurrence is excluded; any other
 * `-f`/`--follow` token still claims itself. */
function parsePromptFollow(args: string[], scan: PromptScan): { followClaim: number[] } {
  const valueSlots = new Set<number>();
  for (const flagIndex of [scan.roleFlag, scan.fileFlag, scan.atFlag, scan.cancelFlag, scan.editFlag, scan.topFlag, scan.bottomFlag, scan.showFlag, scan.expectIdFlag, ...scan.attachFlags]) {
    if (flagIndex >= 0) valueSlots.add(flagIndex + 1);
  }
  const followClaim = scan.followFlags.filter((i) => !valueSlots.has(i));
  if (scan.listFlag < 0 && args.includes("--follow")) fail("--follow only applies to --list");
  // Outside --list the -f spelling is free-form prompt content, so repeats are text; only a
  // list-mode occurrence is the flag and subject to the shared once-check.
  rejectRepeatFlag(scan.listFlag >= 0 && followClaim.length > 1, "-f/--follow");
  return { followClaim };
}

/** The queue-only-mode refusals: --file and --at have nothing to mean except in the enqueue
 * mode and --edit, and --attach is refused by the read-only modes (--list, --show) and --cancel
 * (--edit accepts it). */
function assertPromptQueueOnlyFlags(scan: PromptScan): void {
  // The queue-only flags --file and --at have nothing to mean in the read-only and destructive
  // modes (--list, --show, --cancel and --top): --file is the file-shaped twin of free-form text
  // (--edit accepts it as its replacement text, so the editFlag test below exempts that one
  // mode), and a delivery deferral has nothing to mean to a listing, a show, a cancel or a top
  // (--edit accepts it too: it sets, or with `now` clears, the entry's deferral). --attach is
  // queue/edit-only: --list, --show and --cancel refuse it by name, while --edit accepts it to
  // append images to the prompt it rewrites (the editFlag test below exempts that one mode). One
  // home for the mode predicate and the `<flag> only queues a prompt` wording, so a new mode or
  // queue-only flag is added here.
  const refuseQueueOnlyFlag = (flag: string, present: boolean): void => {
    if (present && (scan.listFlag >= 0 || scan.cancelFlag >= 0 || scan.editFlag >= 0 || scan.topFlag >= 0 || scan.bottomFlag >= 0 || scan.showFlag >= 0)) fail(`${flag} only queues a prompt`);
  };
  refuseQueueOnlyFlag("--file", scan.fileFlag >= 0 && scan.editFlag < 0);
  refuseQueueOnlyFlag("--at", scan.atFlag >= 0 && scan.editFlag < 0);
  refuseQueueOnlyFlag("--attach", scan.attachFlags.length > 0 && scan.editFlag < 0);
}

/** The `--attach <path>` value pair(s): every occurrence claims itself and its value token,
 * with the missing-value refusal, verbatim. */
function parsePromptAttachments(args: string[], attachFlags: number[]): { attachPaths: string[]; attachClaims: number[] } {
  // Each --attach pair claims the flag and its value; a trailing flag with no value names the
  // flag here, like --cancel's missing-value wording, before any queue write. A `--`-shaped
  // token in the value slot is the operator's slip (`--attach --role qa`), so it is refused up
  // front with rejectFlagLookingValue's shared wording — the same guard history's
  // --result/--model and role <id>'s write flags apply — instead of failing deep in image
  // reading with a misleading message about a path nobody intended.
  const attachClaims = attachFlags.flatMap((i) => [i, i + 1]);
  for (const i of attachFlags) {
    if (args[i + 1] === undefined) fail(`--attach needs a path (e.g. \`--attach shot.png\`)`);
    rejectFlagLookingValue("--attach", args[i + 1]);
  }
  const attachPaths = attachFlags.map((i) => args[i + 1] as string);
  return { attachPaths, attachClaims };
}

/** The `--at <duration>` parse and its 90-day cap, verbatim, plus the `now` sentinel: `--at now`
 * is zero delay (deliver at once). On an edit it replaces the target's deferral with none; on a
 * queue it is a plain enqueue. */
function parsePromptDeferral(args: string[], atFlag: number): { atDelayMs: number | null; atClaim: number[] } {
  // The pair is claimed like --role's: the flag and its value are never prompt content.
  const atClaim = pairClaim(atFlag);
  let atDelayMs: number | null = null;
  if (atFlag >= 0) {
    // `now` is checked before the duration parse, so it bypasses the bare-flag and bad-value
    // refusals; zero means "deliver at once", never a `delivers in 0s` countdown.
    if (args[atFlag + 1] === "now") return { atDelayMs: 0, atClaim };
    atDelayMs = parseDurationFlag("--at", args[atFlag + 1]);
    // The same 90-day cap every other forward-dated window honors (pause --for, wake --in,
    // run --for): an unbounded deferral is never intended, and a value past Date's range
    // (about 106751991d from now) made notBeforeMarker's toISOString throw a raw RangeError.
    failOverDurationCap("--at", atDelayMs, PAUSE_FOR_MAX_MS);
  }
  return { atDelayMs, atClaim };
}

/** `tumwater prompt`'s flag scan and the checks it owns — everything shared by two or more
 * modes, so a new mode or queue-only flag is added here: the unknown-double-dash gate, the
 * index collection, the once-check, the fifteen mutual exclusions, the --role pair,
 * --grep list-only refusals, the queue-only-flag refusals,
 * the --attach pairs and the
 * --at parse and cap, plus the --expect-id pair's value parse. Each job lives in one helper —
 * scanPromptFlags, assertPromptModesDisjoint,
 * parsePromptRole, parsePromptGrep, assertPromptQueueOnlyFlags,
 * parsePromptAttachments and parsePromptDeferral — so a check is found by name. Returns a
 * struct the mode branches read. */
function parsePromptFlags(args: string[]): PromptFlags {
  // Peel --grep's pair before the flag scan, matching the sibling filtering views (logs,
  // history, reviews, salvage): a flag-shaped pattern (`--list --grep --show`) is grep TEXT,
  // not the flag it spells — parseGrepFlag owns the missing/empty-value refusal, and its value
  // token is skipped by the scan below (via `consumed`) so the pattern cannot impersonate a
  // rival flag or become a stray claim. The list-only gate still reads the sanitized --list
  // index, and the pair claim comes from the original --grep index.
  const { pattern: grepPattern } = parseGrepFlag(args, PROMPT_GREP_VALUE_ERROR);
  const grepFlag = args.indexOf("--grep");
  const consumed = new Set(grepFlag >= 0 ? [grepFlag, grepFlag + 1] : []);
  const scan = scanPromptFlags(args, consumed);
  assertPromptModesDisjoint(scan);
  const { role, roleClaim } = parsePromptRole(args, scan.roleFlag);
  const { grepRaw, grepClaim } = parsePromptGrep(grepPattern, scan.listFlag, grepFlag);
  const { followClaim } = parsePromptFollow(args, scan);
  assertPromptQueueOnlyFlags(scan);
  const { attachPaths, attachClaims } = parsePromptAttachments(args, scan.attachFlags);
  const { atDelayMs, atClaim } = parsePromptDeferral(args, scan.atFlag);
  // The --expect-id pair: the prompt id the four position verbs' seen-identity guard takes.
  // A missing or empty value names the fix; a flag-shaped value is the caller's own flag
  // slipped into the value slot (rejectFlagLookingValue's shared wording); the pair is claimed
  // like --role's, so the mode branches never stray-claim it or bake it into replacement text.
  // The at-most-once rule rides scanPromptFlags' once-check — the spec list knows the flag.
  let expectId: string | null = null;
  let expectIdClaim: number[] = [];
  if (scan.expectIdFlag >= 0) {
    const raw = args[scan.expectIdFlag + 1];
    if (raw === undefined || raw === "") fail("--expect-id needs a prompt id (usage: tumwater prompt --cancel 1 --expect-id <id>)");
    rejectFlagLookingValue("--expect-id", raw);
    expectId = raw;
    expectIdClaim = pairClaim(scan.expectIdFlag);
  }

  return {
    role,
    jsonFlags: scan.jsonFlags,
    listFlag: scan.listFlag,
    followClaim,
    cancelFlag: scan.cancelFlag,
    editFlag: scan.editFlag,
    topFlag: scan.topFlag,
    bottomFlag: scan.bottomFlag,
    showFlag: scan.showFlag,
    fileFlag: scan.fileFlag,
    grepRaw,
    grepClaim,
    roleClaim,
    attachPaths,
    attachClaims,
    atDelayMs,
    atClaim,
    expectId,
    expectIdClaim,
  };
}

/** `--list`: the queue listing, optionally machine-readable, filtered by --grep, and
 * optionally a live follow view (-f/--follow). */
function listPromptArgs(args: string[], f: PromptFlags): PromptArgs {
  failStrayArg(args, "with --list there is no prompt text", f.listFlag, ...f.jsonFlags, ...f.roleClaim, ...f.grepClaim, ...f.followClaim);
  return { mode: "list", role: f.role, json: f.jsonFlags.length > 0, grep: f.grepRaw ?? null, follow: f.followClaim.length > 0 };
}

/** The shared `--cancel <n>` / `--top <n>` / `--bottom <n>` / `--show <n>` modes: each takes
 * exactly one 1-based position and refuses any other token — these modes have no prompt text.
 * Shared so the three
 * cannot drift; `mode` drives both the refusal wording and the returned mode. The three
 * position verbs also carry the `--expect-id` pair (claimed here, never stray); `--show` is
 * read-only and parsePromptArgs refuses the flag on it before this branch runs. */
function positionOnlyPromptArgs<M extends "cancel" | "top" | "bottom" | "show">(
  args: string[],
  f: PromptFlags,
  mode: M,
  flag: string,
  flagIndex: number,
): PromptArgs {
  const n = parsePositionFlag(flag, args[flagIndex + 1], `${flag} 2`);
  // The position, the --role pair, any --json tokens and (on the three guarded verbs) the
  // --expect-id pair are the only tokens this mode may carry; anything else alongside them
  // would be prompt text, and this mode has none.
  const guardClaim = mode === "show" ? [] : f.expectIdClaim;
  failStrayArg(args, `with ${flag} there is no prompt text`, flagIndex, flagIndex + 1, ...f.roleClaim, ...f.jsonFlags, ...guardClaim);
  const base = { role: f.role, position: n, json: f.jsonFlags.length > 0 };
  // The show arm answers without the guard field: --show never carries --expect-id (the
  // non-position-mode refusal above fires first), so its row shape stays as it was.
  if (mode === "show") return { mode, ...base };
  return { mode, ...base, expectId: f.expectId };
}

/** `--cancel <n>`: remove one entry by its 1-based queue position. */
function cancelPromptArgs(args: string[], f: PromptFlags): PromptArgs {
  return positionOnlyPromptArgs(args, f, "cancel", "--cancel", f.cancelFlag);
}

/** `--edit <n>`: rewrite one entry's text in place — the replacement is the --file contents,
 * the tokens after the position, or (with neither) an editor open in the caller. */
function editPromptArgs(args: string[], f: PromptFlags): PromptArgs {
  const n = parsePositionFlag("--edit", args[f.editFlag + 1], '--edit 2 "new text"');
  // The --edit pair, the --role pair, any --attach pairs, the --expect-id pair and any --json
  // tokens are the only flags this mode claims. Tokens preceding --edit (other than a claimed
  // flag) would be
  // silently dropped — a mistyped command would edit prompt N with only the trailing fragment
  // — so they are refused here by the same stray-argument wording the sibling modes use;
  // tokens after the position are the replacement text, minus any claimed flag pair (none:
  // edit in $EDITOR). --json and the --at pair are claimed flags there too, never replacement
  // text; --at sets the entry's deferral (`now` clears it), and absent it the deferral is kept;
  // --expect-id is the seen-identity guard's pair, claimed like --at's so its value is never
  // replacement text.
  const fileClaim = pairClaim(f.fileFlag);
  for (let i = 0; i < f.editFlag; i++) {
    if (f.roleClaim.includes(i) || f.attachClaims.includes(i) || f.jsonFlags.includes(i) || f.atClaim.includes(i) || fileClaim.includes(i) || f.expectIdClaim.includes(i)) continue;
    fail(`unexpected argument ${JSON.stringify(args[i])} — with --edit the replacement text comes after the position`);
  }
  const json = f.jsonFlags.length > 0;
  if (f.fileFlag >= 0) {
    // The replacement comes from the file (`-` reads stdin), kept line for line; editPromptAtFile
    // trims it. Typed text beside it would be ambiguous, so it is refused.
    const file = promptFileValue(args[f.fileFlag + 1]);
    failStrayArg(args, "with --file the replacement text comes from the file", f.editFlag, f.editFlag + 1, ...fileClaim, ...f.roleClaim, ...f.attachClaims, ...f.atClaim, ...f.expectIdClaim, ...f.jsonFlags);
    return { mode: "edit", role: f.role, position: n, text: readPromptFileArg(file), attachPaths: f.attachPaths, atDelayMs: f.atDelayMs, json, expectId: f.expectId };
  }
  const textTokens: string[] = [];
  for (let i = f.editFlag + 2; i < args.length; i++) {
    if (f.roleClaim.includes(i) || f.attachClaims.includes(i) || f.jsonFlags.includes(i) || f.atClaim.includes(i) || f.expectIdClaim.includes(i)) continue;
    textTokens.push(args[i] as string);
  }
  const text = textTokens.join(" ").trim();
  // No text and no --file: the caller opens the prompt's current body in the editor.
  return { mode: "edit", role: f.role, position: n, text: text === "" ? null : text, attachPaths: f.attachPaths, atDelayMs: f.atDelayMs, json, expectId: f.expectId };
}

/** `--top <n>`: move one entry to the head of its role's queue. */
function topPromptArgs(args: string[], f: PromptFlags): PromptArgs {
  return positionOnlyPromptArgs(args, f, "top", "--top", f.topFlag);
}

/** `--bottom <n>`: move one entry to the back of its role's queue, the reverse of `--top`. */
function bottomPromptArgs(args: string[], f: PromptFlags): PromptArgs {
  return positionOnlyPromptArgs(args, f, "bottom", "--bottom", f.bottomFlag);
}

/** `--show <n>`: print the Nth queued prompt in full, read-only — the same position
 * addressing as `--cancel`/`--top`, with `--json` for the row as data. */
function showPromptArgs(args: string[], f: PromptFlags): PromptArgs {
  return positionOnlyPromptArgs(args, f, "show", "--show", f.showFlag);
}

/** `--file <path>`: enqueue the file's (or stdin's) whole contents as the prompt. */
function filePromptArgs(args: string[], f: PromptFlags): PromptArgs {
  // The file is the prompt: read it whole (a path of `-` reads stdin, so a pipe or heredoc
  // works), following parseInitArgs' --file branch — the same claim/stray/read/empty shape,
  // so the two commands speak one idiom. The stdin read is memoized at module level: cli.ts
  // pre-parses prompt's args and cmdPrompt re-parses them, and a second readFileSync(0) on a
  // drained pipe would see an empty prompt (readFileSync(0) fails with EAGAIN on a TTY's
  // stdin; errorMessage names it, and the operator passes a real pipe instead).
  const file = promptFileValue(args[f.fileFlag + 1]);
  failStrayArg(args, "with --file the prompt comes from the file", f.fileFlag, f.fileFlag + 1, ...f.roleClaim, ...f.atClaim, ...f.attachClaims, ...f.jsonFlags);
  const contents = readPromptFileArg(file);
  return { mode: "enqueue", role: f.role, text: contents, atDelayMs: f.atDelayMs, attachPaths: f.attachPaths, json: f.jsonFlags.length > 0 };
}

/** The default mode: free-form text (minus the claimed --role/--at/--attach/--json tokens)
 * is joined and enqueued. */
function enqueuePromptArgs(args: string[], f: PromptFlags): PromptArgs {
  // Everything except the --role, --at, --attach and --json tokens is prompt text; the join
  // keeps multi-word requests as one string exactly like the pre-1/2 behavior.
  const text = args
    .filter((_, i) => !f.roleClaim.includes(i) && !f.atClaim.includes(i) && !f.attachClaims.includes(i) && !f.jsonFlags.includes(i))
    .join(" ")
    .trim();
  // Name the fix, like the sibling operator commands' usage errors (bug/plan carry their
  // BUG_USAGE/PLAN_USAGE lines): "prompt text required" alone never said what to type.
  if (!text)
    fail('prompt text required — usage: tumwater prompt "<text>" (add --role <id> to aim it at one role)');
  return { mode: "enqueue", role: f.role, text, atDelayMs: f.atDelayMs, attachPaths: f.attachPaths, json: f.jsonFlags.length > 0 };
}

/** `tumwater prompt` argument handling, following parseInitArgs' pattern. Like init's,
 * positionals are free-form prompt content — but a double-dash token must be a real flag
 * (`--role <id>`, `--list`, `--json`, `--grep <text>`, `--cancel <n>`, `--edit <n>`,
 * `--top <n>`, `--bottom <n>`, `--show <n>`, `--file <path>`, `--at <duration>`), or
 * it would be baked into the queued prompt (the same class of bug parseInitArgs fixed: today
 * `tumwater prompt --foo text` enqueues "--foo text"). Single-dash positionals remain prompt
 * content. `--list`, `--cancel`, `--edit`, `--top`, `--bottom` and `--show` are mutually exclusive
 * and may not combine with positional text; `--role` is accepted in every mode and is never
 * prompt content. `--at <duration>` (PLANS.md "tumwater prompt --at <duration>") only queues
 * a prompt: it defers delivery — parsed here with parseDurationFlag, riding the enqueue as
 * the queue file's not-before marker — so the read-only and destructive modes refuse it
 * rather than silently ignore it. */
export function parsePromptArgs(args: string[]): PromptArgs {
  const f = parsePromptFlags(args);
  // --expect-id guards the four position-keyed verbs; every other mode (--list, --show, the
  // enqueue forms) refuses it by name rather than ignoring it or baking it into prompt text.
  if (f.expectId !== null && f.cancelFlag < 0 && f.editFlag < 0 && f.topFlag < 0 && f.bottomFlag < 0) {
    fail("--expect-id only applies to --cancel, --edit, --top and --bottom");
  }
  if (f.listFlag >= 0) return listPromptArgs(args, f);
  if (f.cancelFlag >= 0) return cancelPromptArgs(args, f);
  if (f.editFlag >= 0) return editPromptArgs(args, f);
  if (f.topFlag >= 0) return topPromptArgs(args, f);
  if (f.bottomFlag >= 0) return bottomPromptArgs(args, f);
  if (f.showFlag >= 0) return showPromptArgs(args, f);
  if (f.fileFlag >= 0) return filePromptArgs(args, f);
  return enqueuePromptArgs(args, f);
}
