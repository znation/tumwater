/** The CLI shells of `tumwater bug` and `tumwater plan` — flag classification, the preflights,
 * and the confirmation each case prints — over the entry-writing primitives in
 * backlog-write.ts (the read half's mirror, backlog.ts). cli.ts reaches the file, cancel,
 * release, top, and edit cases only through the `*AndAnnounce` shells here (the read-only list
 * and show shells live in cli-backlog-view.ts); the markdown
 * surgery and the locked read-modify-write live in backlog-write.ts. The wake of the role that
 * should act stays in cli.ts beside the other command bodies. */

import { fail, say, sayJson, warnIfUncommitted } from "../terminal.js";
import { parsePositionFlag, rejectFlagLookingValue, rejectRepeatFlag, requirePositionFlag, scanPositionArgs } from "./cli-args.js";
import { promptFileValue, readPromptFileArg } from "./cli-prompt-file.js";
import { plannedPlanEntries } from "../backlog/backlog.js";
import { allLiveClaims } from "../runner/runner-state-load.js";
import { cancelledClaimNote, holdAt, stillHeldNote } from "../backlog/backlog-eligibility.js";
import { entryKey, plansReleasedBy, releasedPartsNote } from "../backlog/backlog-parts.js";
import { liftedNotePhrase, type LiftableHold } from "../backlog/backlog-release.js";
import { collapseWhitespace } from "../text/text.js";
import { JSON_FLAG, rejectUnknownArgs } from "./cli-flag-specs.js";
import { requireReadyRepo } from "./cli-repo-gate.js";
import { editInEditor } from "../editor.js";
import { requestWake, submitRolePromptAndWake } from "../operator/operator-intent.js";
import { promptLengthProblem } from "../inbox/inbox-submit.js";
import { commitOperatorBacklogEdit } from "../backlog/backlog-commit.js";
import { stampedSubject } from "../run/commit-message.js";
import { type FiledEntry, showEntry, splitEntryFile } from "../backlog/backlog-write.js";
import { renderShownEntry } from "./cli-backlog-view.js";
import { archiveFinishedOnMain, describeArchivedFile, previewArchiveOnMain, NOTHING_TO_ARCHIVE_MESSAGE } from "../backlog/backlog-archive.js";
import { MERGE_LOCK_WAIT_MS } from "../paths.js";
import { shortSha } from "../text/format.js";

/** The title each file command derives from the CLI positionals, exported so the CLI case
 * can hand fileAndAnnounce the same derivation the write will carry: fileAndAnnounce
 * preflights the composed wake prompt (wakeText(title)) against the submission cap BEFORE
 * the write, and a titleOf that drifted from file()'s own derivation would preflight the
 * wrong text. bugTitleOf(positionals) is exactly fileBug's symptom when the CLI case passes
 * positionals.join(" ") as its raw text; planTitleOf(positionals) is exactly filePlan's
 * title when it passes positionals[0]. */
export function bugTitleOf(positionals: string[]): string {
  return collapseWhitespace(positionals.join(" "));
}
/** A `plan` command's title from its positionals: the first one, whitespace-collapsed — exactly the
 * derivation filePlan applies when the CLI case hands it positionals[0], so fileAndAnnounce's
 * preflight judges the text the write will carry. */
export function planTitleOf(positionals: string[]): string {
  return collapseWhitespace(positionals[0] ?? "");
}

/** A positional alongside `--file` on a `plan|bug` command is refused: the entry's text comes
 * from the file, so a stray positional almost always means the operator pasted prose or
 * forgot `--file`. The one home of that check, shared by fileAndAnnounce and editAndAnnounce
 * so the two `--file` preflights cannot drift on the message. */
function rejectStrayWithFile(stray: unknown): void {
  if (stray !== undefined) fail(`unexpected argument ${JSON.stringify(stray)} — with --file the entry comes from the file`);
}

/** The one home of the prose-carrying file commands' flag classification (the `bug`/`plan`
 * file forms and their `--edit` forms): `--json` is the one boolean, refused on a repeat
 * (the "each flag at most once" rule every spec-parsed command and the questions parser
 * apply); when a position flag is supplied it is the one valued flag, likewise refused on a
 * repeat and parsed through the shared plain-decimal rule (parsePositionFlag); `--help`/`-h`
 * rides into the prose positionals rather than being skipped, because the dispatcher's help
 * interception stands down for text-carrying invocations (cli.ts) so a help token here is
 * always content; every other flag-shaped token is named by rejectUnknownArgs, and every
 * bare token is prose. Tokens keep their original order. */
function scanProseFlags(
  args: string[],
  command: string,
  positionFlag?: { name: string; example: string },
): { json: boolean; positionals: string[]; position: number | null } {
  let json = false;
  let position: number | null = null;
  const positionals: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? "";
    if (arg === "--json") {
      rejectRepeatFlag(json, "--json");
      json = true;
      continue;
    }
    if (arg === positionFlag?.name) {
      rejectRepeatFlag(position !== null, positionFlag.name);
      position = parsePositionFlag(positionFlag.name, args[i + 1], positionFlag.example);
      i++;
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      positionals.push(arg);
      continue;
    }
    if (arg.startsWith("-")) rejectUnknownArgs(command, [arg], [JSON_FLAG]);
    else positionals.push(arg);
  }
  return { json, positionals, position };
}

/** The shared shell of the `bug` and `plan` CLI cases — the one home of the five-step
 * sequence both commands run in cli.ts: peel the free-form positionals (the questions
 * command's prose-token pattern), reject anything flag-shaped that is not `--json`, run the
 * ready-repo gate the other backlog commands run, write the entry via `file`, wake the
 * role that should act so it picks the entry up within one poll, then announce — the
 * wake always fires, its confirmation line rides the prose output only, in `--json` mode
 * stdout is the payload document alone (the prompt --json precedent) so a script can parse
 * it. The command name and usage string ride in for the reject/confirmation/empty-arg
 * wordings (fileBug/filePlan's empty-arg usage lines); `wakeText` builds the role prompt
 * from the filed entry's title and `titleOf` derives that title from the positionals (the
 * exported bugTitleOf/planTitleOf, so the preflight and the write see one derivation).
 * The wake prompt rides into the target run's prefill under the same submission cap every
 * prompt answers to, so fileAndAnnounce checks it (promptLengthProblem) BEFORE calling
 * `file` — otherwise an over-long operator text would write its entry and only then throw
 * inside submitRolePromptAndWake, half-applying the command with the backlog file already
 * grown. With `--file <path>` (`-` reads stdin) the entry comes from a markdown file instead
 * of positionals: `fileText` receives its text (splitEntryFile: first line the title, the rest
 * the body kept line for line), the same preflight runs on that title, and any positional
 * alongside --file is refused. */
export async function fileAndAnnounce(
  root: string,
  args: string[],
  command: string,
  file: (positionals: string[]) => FiledEntry,
  role: string,
  wakeText: (title: string) => string,
  titleOf: (positionals: string[]) => string,
  fileText: (text: string) => FiledEntry,
): Promise<void> {
  const fileFlag = args.indexOf("--file");
  if (fileFlag >= 0) {
    const file = promptFileValue(args[fileFlag + 1]);
    const rest = args.filter((_, i) => i !== fileFlag && i !== fileFlag + 1);
    rejectRepeatFlag(rest.includes("--file"), "--file");
    const { json, positionals } = scanProseFlags(rest, command);
    rejectStrayWithFile(positionals[0]);
    await requireReadyRepo(root);
    const text = readPromptFileArg(file);
    const wakeProblem = promptLengthProblem(wakeText(splitEntryFile(text).title), role);
    if (wakeProblem) fail(wakeProblem);
    await announceFiled(root, command, fileText(text), role, wakeText, json);
    return;
  }
  // peelPositionals cannot serve this command: bug/plan's text is operator prose, and a
  // standalone --help/-h token inside it ("the GUI mishandles --help output") is content —
  // the dispatcher's help interception stands down for text-carrying invocations (cli.ts),
  // so a help token that reaches here is always prose, and scanProseFlags keeps it in the
  // positionals rather than flag-shaping it into rest for rejectUnknownArgs to refuse.
  const { json, positionals } = scanProseFlags(args, command);
  await requireReadyRepo(root);
  const wakeProblem = promptLengthProblem(wakeText(titleOf(positionals)), role);
  if (wakeProblem) fail(wakeProblem);
  await announceFiled(root, command, file(positionals), role, wakeText, json);
}

/** The shared parse-and-gate shell of the position-flag backlog commands (`--cancel`,
 * `--retire`, `--release`, `--top`, `--bottom`): scan the one valued position flag and the
 * `--json` boolean through scanPositionArgs (the usage example is the flag's own, `--<flag> 2`),
 * refuse any other token through rejectUnknownArgs with the command's empty valid-flag list —
 * the position flag and `--json` are the whole vocabulary and the scan consumes both — require
 * the position through the shared plain-decimal rule (requirePositionFlag, cli-args.ts), and run
 * the ready-repo gate every backlog write runs. That order — scan, unknown-argument gate,
 * position, repo gate — is the order all five shells run in. All five verbs take the optional
 * `--expect-title <title>`: the scan peels it beside the position flag (peelExpectTitleFlag)
 * and returns it for the callback, so a write whose position now holds another entry refuses
 * with the family's shared sentence instead of landing on the shifted list. Returns the `--json`
 * flag, the parsed position and the expected title (null when absent). */
async function parsePositionAndGate(
  root: string,
  command: string,
  args: string[],
  flag: string,
): Promise<{ json: boolean; position: number; expectTitle: string | null }> {
  const { rest: withoutExpectTitle, expectTitle } = peelExpectTitleFlag(command, flag, args);
  const { json, position: scanned, rest } = scanPositionArgs(withoutExpectTitle, flag, `${flag} 2`);
  rejectUnknownArgs(command, rest, []);
  const position = requirePositionFlag(command, flag, scanned);
  await requireReadyRepo(root);
  return { json, position, expectTitle };
}

/** Peel an optional `--expect-title <title>` valued flag out of `args`, mirroring
 * peelReasonFlag's valued-flag shape: a repeat is refused (rejectRepeatFlag, the "each flag
 * at most once" rule), and a valueless, empty, or flag-looking value fails with the command
 * and position flag's own wording — `bug --top --expect-title needs a title` names the verb
 * in play — so a malformed title is refused before any write or ready-repo gate can mask it.
 * The value slot is consumed along with the flag so the rest carries only tokens
 * scanPositionArgs/rejectUnknownArgs should see. */
function peelExpectTitleFlag(
  command: string,
  flag: string,
  args: string[],
): { expectTitle: string | null; rest: string[] } {
  let expectTitle: string | null = null;
  let seen = false;
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? "";
    if (arg === "--expect-title") {
      rejectRepeatFlag(seen, "--expect-title");
      seen = true;
      const val = args[i + 1];
      if (val === undefined || val.trim() === "") fail(`${command} ${flag} --expect-title needs a title`);
      // A flag-shaped token in the title slot is a rival flag, not a title — refuse it with
      // the shared wording instead of comparing against the literal text.
      rejectFlagLookingValue(`${command} ${flag} --expect-title`, val);
      i++; // the value peels along with the flag
      expectTitle = val;
      continue;
    }
    rest.push(arg);
  }
  return { expectTitle, rest };
}

/** The one home of an operator backlog write's commit, shared by every `*AndAnnounce` shell in
 * this module (announceFiled's File, cancel's Cancel, retire's Retire, release's Release, top's
 * Prioritize, bottom's Defer and edit's Edit): commit the touched file on main under the
 * `<Verb> <command>: <title>` subject and warn when the commit failed and the write rolled
 * back (warnIfUncommitted), so the subject wording and the warning cannot drift between
 * commands. Returns whether the commit landed. */
async function commitBacklogEditOnMain(
  root: string,
  command: string,
  verb: string,
  touched: { file: string; title: string },
): Promise<boolean> {
  const committed = await commitOperatorBacklogEdit(root, touched.file, stampedSubject("operator", `${verb} ${command}: ${touched.title}`)); // vocabulary-ok: the tumwater(operator): commit prefix is a machine string
  warnIfUncommitted(committed, touched.file);
  return committed;
}

/** The tail both fileAndAnnounce forms share: commit the entry on main, wake the `role`
 * role with the filed entry's title when the commit landed — a rolled-back filing wakes no
 * role — then print the confirmation (the wake line rides the prose output only). */
async function announceFiled(
  root: string,
  command: string,
  filed: FiledEntry,
  role: string,
  wakeText: (title: string) => string,
  json: boolean,
): Promise<void> {
  const committed = await commitBacklogEditOnMain(root, command, "File", filed);
  const wake = committed ? submitRolePromptAndWake(root, role, wakeText(filed.title)) : null;
  sayFiled(command, filed, json);
  if (!json && wake !== null) say(wake);
}

/** The shared shell of the `bug --cancel` and `plan --cancel` CLI cases, mirroring
 * fileAndAnnounce's flag handling: `--cancel <n>` is the one valued flag, an optional
 * `--expect-title <title>` (the title the `--list` row showed, refused when the position now
 * holds another entry) the one optional valued flag, `--json` the one
 * boolean (at most once), `--help`/`-h` tolerated; any positional or other flag is refused
 * through rejectUnknownArgs. The position parses through the plain-decimal rule every position
 * flag shares (parsePositionFlag, cli-args.ts), not Number(). After requireReadyRepo it prints
 * `cancelled <command> in <file>: <title>` or the `--json` payload {file, title}. Unlike
 * fileAndAnnounce there is no wake: removing work must not wake a role. */
export async function cancelAndAnnounce(
  root: string,
  args: string[],
  command: string,
  cancel: (n: number, expectTitle?: string) => { file: string; title: string },
): Promise<void> {
  const { json, position, expectTitle } = await parsePositionAndGate(root, command, args, "--cancel");
  // Snapshot the claims first: the orchestrator may release the claim once the heading leaves.
  const claims = allLiveClaims(root);
  const removed = cancel(position, expectTitle ?? undefined);
  const workingOn = claims.get(entryKey(removed.title)) ?? null;
  await commitBacklogEditOnMain(root, command, "Cancel", removed);
  const released = command === "plan" ? plansReleasedBy(plannedPlanEntries(root), removed.title) : [];
  if (json) sayJson({ file: removed.file, title: removed.title, ...(workingOn === null ? {} : { workingOn }), ...(released.length === 0 ? {} : { released }) });
  else {
    say(`cancelled ${command} in ${removed.file}: ${removed.title}`);
    if (workingOn !== null) say(cancelledClaimNote(workingOn));
    if (released.length > 0) say(releasedPartsNote(released));
  }
}

/** Peel an optional `--reason <text>` valued flag out of `args`, returning its value (null when
 * absent) and the remaining tokens. A repeat of `--reason` is refused (rejectRepeatFlag, the
 * "each flag at most once" rule every flag fold applies) and a valueless, empty, or
 * flag-looking `--reason` fails with the command's own missing-value wording —
 * `bug --retire --reason needs a reason` or `plan --retire --reason needs a reason` names the
 * kind in play, so a malformed reason is refused before any write or ready-repo gate can mask
 * it. The value slot is consumed along
 * with the flag so the rest carries only tokens scanPositionArgs/rejectUnknownArgs should see. */
function peelReasonFlag(command: string, args: string[]): { reason: string | null; rest: string[] } {
  let reason: string | null = null;
  let seen = false;
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? "";
    if (arg === "--reason") {
      rejectRepeatFlag(seen, "--reason");
      seen = true;
      const val = args[i + 1];
      if (val === undefined || val.trim() === "") fail(`${command} --retire --reason needs a reason`);
      // A flag-shaped token in the reason slot is a rival flag, not a reason — refuse it with
      // the shared wording, as pause --reason does, instead of writing the literal text.
      rejectFlagLookingValue(`${command} --retire --reason`, val);
      i++; // the value peels along with the flag
      reason = val;
      continue;
    }
    rest.push(arg);
  }
  return { reason, rest };
}

/** The shell of the `tumwater bug --retire <n>` and `tumwater plan --retire <n>` CLI cases,
 * parsed like cancelAndAnnounce parses `--cancel`: `--retire <n>` is the one valued position
 * flag, `--reason <text>` one optional valued flag, an optional `--expect-title <title>` (the
 * title the `--list` row showed, refused when the position now holds another entry), `--json`
 * the one boolean; any positional or other flag is refused. After requireReadyRepo it moves the
 * entry to the kind's finished
 * section (`## Fixed` for bug, `## Done` for plan) as retired — closed without being built or
 * fixed — commits the file on main, and prints `retired <command> in <file>: <title>` or the
 * `--json` payload {file, title, retiredOn, reason?}. No wake: retiring closes an entry without
 * fixing or building it, so no role is asked to pick it up. */
export async function retireAndAnnounce(
  root: string,
  args: string[],
  command: "bug" | "plan",
  retire: (n: number, reason?: string | null, expectTitle?: string) => { file: string; title: string; retiredOn: string },
): Promise<void> {
  const { reason, rest: withoutReason } = peelReasonFlag(command, args);
  const { json, position, expectTitle } = await parsePositionAndGate(root, command, withoutReason, "--retire");
  const retired = retire(position, reason ?? undefined, expectTitle ?? undefined);
  await commitBacklogEditOnMain(root, command, "Retire", retired);
  if (json)
    sayJson({ file: retired.file, title: retired.title, retiredOn: retired.retiredOn, ...(reason === null ? {} : { reason }) });
  else say(`retired ${command} in ${retired.file}: ${retired.title}`);
}

/** The shell of the `bug --release` and `plan --release` CLI cases, parsed as cancelAndAnnounce
 * parses `--cancel`: `--release <n>`, an optional `--expect-title <title>` (the title the
 * `--list` row showed, refused when the position now holds another entry), an optional
 * `--json`, anything else refused. After
 * requireReadyRepo it releases the entry, commits the file on main, and wakes `role` (the
 * released entry is eligible now, and that role may be backed off) with no queued prompt. An
 * entry still held after the release (another note, an unmerged prerequisite) wakes no one and
 * gets stillHeldNote instead of the wake line. Prints `released <command> in <file>: <title>`
 * naming the note it lifted, plus that line, or only the `--json` payload (with `lifted`, and
 * `hold` when still held). */
export async function releaseAndAnnounce(
  root: string,
  args: string[],
  command: "bug" | "plan",
  release: (n: number, expectTitle?: string) => { file: string; title: string; lifted: LiftableHold },
  role: string,
): Promise<void> {
  const { json, position, expectTitle } = await parsePositionAndGate(root, command, args, "--release");
  const released = release(position, expectTitle ?? undefined);
  await commitBacklogEditOnMain(root, command, "Release", released);
  const hold = holdAt(root, command, position);
  const wake = hold === null ? requestWake(root, [role]) : "";
  if (json) sayJson({ file: released.file, title: released.title, lifted: released.lifted, ...(hold === null ? {} : { hold }) });
  else {
    say(`released ${command} in ${released.file}: ${released.title} (lifted ${liftedNotePhrase(released.lifted)})`);
    say(hold === null ? wake : stillHeldNote(hold));
  }
}

/** The shell of the `bug --top` and `plan --top` CLI cases, parsed as releaseAndAnnounce parses
 * `--release`: `--top <n>`, an optional `--expect-title <title>` (the title the `--list` row
 * showed, refused when the position now holds another entry), an optional `--json`, anything
 * else refused. After requireReadyRepo
 * it moves the entry to the head of its section and commits the file on main. No wake: a
 * reorder makes no entry newly eligible. Prints `moved <command> to the top of <file>: <title>`
 * (then stillHeldNote when the entry is held) or only the `--json` payload (with `hold` when
 * held). */
export async function topAndAnnounce(
  root: string,
  args: string[],
  command: "bug" | "plan",
  top: (n: number, expectTitle?: string) => { file: string; title: string },
): Promise<void> {
  const { json, position, expectTitle } = await parsePositionAndGate(root, command, args, "--top");
  const moved = top(position, expectTitle ?? undefined);
  await commitBacklogEditOnMain(root, command, "Prioritize", moved);
  const hold = holdAt(root, command, 1);
  if (json) sayJson({ file: moved.file, title: moved.title, ...(hold === null ? {} : { hold }) });
  else {
    say(`moved ${command} to the top of ${moved.file}: ${moved.title}`);
    if (hold !== null) say(stillHeldNote(hold));
  }
}

/** `bug --bottom <n>` / `plan --bottom <n>`: the `--top` mirror, deferring the Nth entry to the
 * end of its section. It shares topAndAnnounce's shell (position flag, optional
 * `--expect-title <title>`, repo gate, commit on
 * main, no wake) and prints `moved <command> to the bottom of <file>: <title>` or the `--json`
 * payload {file, title}. No hold note: a deferred held entry needs no release prompt. */
export async function bottomAndAnnounce(
  root: string,
  args: string[],
  command: "bug" | "plan",
  bottom: (n: number, expectTitle?: string) => { file: string; title: string },
): Promise<void> {
  const { json, position, expectTitle } = await parsePositionAndGate(root, command, args, "--bottom");
  const moved = bottom(position, expectTitle ?? undefined);
  await commitBacklogEditOnMain(root, command, "Defer", moved);
  if (json) sayJson({ file: moved.file, title: moved.title });
  else say(`moved ${command} to the bottom of ${moved.file}: ${moved.title}`);
}

/** The shared shell of the `bug --edit` and `plan --edit` CLI cases, mirroring
 * fileAndAnnounce's prose classification and cancelAndAnnounce's flag handling: `--edit <n>` is
 * the one valued flag, an optional `--expect-title <title>` (the title the `--list` row showed,
 * refused when the position now holds another entry — on the `$EDITOR` form the refusal lands at
 * the write, after the editor closes: the buffer is discarded and the file stands untouched),
 * `--json` the one boolean (at most once), `--help`/`-h` ride into the new
 * text, and any other flag-shaped token is refused through rejectUnknownArgs. Unlike cancel,
 * what remains after the flags is the new text the callback folds to one line (so a `## `/`### `
 * line quoted in it can never grow a phantom section). After requireReadyRepo it prints
 * `edited <command> in <file>: <title>` or the `--json` payload {file, title}. Unlike
 * fileAndAnnounce there is no wake: an edit adds no work for a role to pick up. An entry still
 * held afterwards gets stillHeldNote, and `--json` carries `hold`. With
 * `--file <path>` (`-` reads stdin) the new entry comes from a markdown file instead of
 * positionals: `editText` receives its text, and any positional alongside --file is refused.
 * With neither positionals nor --file the entry, rendered as `--show` prints it, opens in
 * $VISUAL/$EDITOR and the saved buffer goes through `editText`. A saved buffer, positional or
 * `--file` text that rebuilds the entry byte-for-byte writes and commits nothing (`unchanged
 * <command> <n>: <title>`), and an out-of-range position fails
 * before the editor launches. The flag vocabulary, editor round-trip, unchanged report and
 * commit-plus-hold announcement each live in their own named helper below. */
export async function editAndAnnounce(
  root: string,
  args: string[],
  command: "bug" | "plan",
  edit: (n: number, positionals: string[], expectTitle?: string) => { file: string; title: string; unchanged?: true },
  editText: (n: number, text: string, expectTitle?: string) => { file: string; title: string; unchanged?: true },
): Promise<void> {
  const { expectTitle, rest: withoutExpectTitle } = peelExpectTitleFlag(command, "--edit", args);
  const { path, json, positionals, position } = parseEditArgs(withoutExpectTitle, command);
  await requireReadyRepo(root);
  let text: string | null = null;
  if (path === null && positionals.length === 0) {
    const opened = openEditInEditor(root, command, position);
    if (!opened.changed) {
      sayUnchangedEdit(command, position, json, opened.file, opened.title);
      return;
    }
    text = opened.text;
  } else if (path !== null) text = readPromptFileArg(path);
  const edited =
    text === null
      ? edit(position, positionals, expectTitle ?? undefined)
      : editText(position, text, expectTitle ?? undefined);
  if (edited.unchanged) {
    sayUnchangedEdit(command, position, json, edited.file, edited.title);
    return;
  }
  await announceEdited(root, command, position, json, edited);
}

/** The flag vocabulary of the `--edit` shell: `--file <path>` is extracted and the repeat
 * of the flag refused; the remaining tokens go through scanProseFlags (the `--json` boolean
 * at most once, an `--edit <n>` position required here through scanProseFlags' one valued
 * flag), and a stray positional alongside `--file` is refused. `fail` returns never, so on
 * return `position` is a `number`. */
function parseEditArgs(
  args: string[],
  command: "bug" | "plan",
): { path: string | null; json: boolean; positionals: string[]; position: number } {
  const fileFlag = args.indexOf("--file");
  const path = fileFlag >= 0 ? promptFileValue(args[fileFlag + 1]) : null;
  const rest = path === null ? args : args.filter((_, i) => i !== fileFlag && i !== fileFlag + 1);
  if (path !== null) rejectRepeatFlag(rest.includes("--file"), "--file");
  const { json, positionals, position: scanned } = scanProseFlags(rest, command, {
    name: "--edit",
    example: "--edit 2",
  });
  if (path !== null) rejectStrayWithFile(positionals[0]);
  const position = requirePositionFlag(command, "--edit", scanned);
  return { path, json, positionals, position };
}

/** The no-op wording when an edit changes nothing: a `--json` `{ file, title, changed: false }`
 * payload, else a single `unchanged <command> <n>: <title>` line. */
function sayUnchangedEdit(
  command: "bug" | "plan",
  position: number,
  json: boolean,
  file: string,
  title: string,
): void {
  if (json) sayJson({ file, title, changed: false });
  else say(`unchanged ${command} ${position}: ${title}`);
}

/** The editor round-trip taken when the `--edit` shell has neither `--file` nor positionals:
 * the entry rendered as `--show` prints it (showEntry/renderShownEntry) opens in
 * $VISUAL/$EDITOR, and a saved buffer that trims to the same text reports `{ changed: false }`
 * with the backing file's name and the shown title; otherwise the saved text is returned as
 * `{ changed: true, text }`. */
function openEditInEditor(
  root: string,
  command: "bug" | "plan",
  position: number,
): { changed: false; file: string; title: string } | { changed: true; text: string } {
  const shown = showEntry(root, command, position);
  const before = renderShownEntry(shown);
  const after = editInEditor(before, `${command}-${position}.md`);
  if (after.trim() === before.trim()) {
    return { changed: false, file: command === "bug" ? "BUGS.md" : "PLANS.md", title: shown.title };
  }
  return { changed: true, text: after };
}

/** The commit-and-announce tail of the `--edit` shell: the changed entry is committed through
 * commitOperatorBacklogEdit with the `Edit <command>: <title>` subject (warned on an
 * uncommitted worktree), the still-held role from the one before `position` is picked for the
 * hold report, and the `--json` payload (with `hold` when held) or the prose `edited …` line
 * plus stillHeldNote is printed. */
async function announceEdited(
  root: string,
  command: "bug" | "plan",
  position: number,
  json: boolean,
  edited: { file: string; title: string },
): Promise<void> {
  await commitBacklogEditOnMain(root, command, "Edit", edited);
  const hold = holdAt(root, command, position);
  if (json) sayJson({ file: edited.file, title: edited.title, ...(hold === null ? {} : { hold }) });
  else {
    say(`edited ${command} in ${edited.file}: ${edited.title}`);
    if (hold !== null) say(stillHeldNote(hold));
  }
}

/** One confirmation for both file commands, prose or `--json`: the JSON branch prints the
 * {file, title, stamp} payload as data, the prose branch one line naming the command, the
 * file, and the entry title. Private to this module — cli.ts reaches it through
 * fileAndAnnounce, the shared shell both file commands' CLI cases run through. */
function sayFiled(command: string, filed: FiledEntry, json: boolean): void {
  if (json) sayJson({ file: filed.file, title: filed.title, stamp: filed.stamp });
  else say(`filed ${command} in ${filed.file}: ${filed.title}`);
}

/** `tumwater archive`: move the finished entries still under PLANS.md's `## Done` and BUGS.md's
 * `## Fixed` to PLANS-DONE.md and BUGS-FIXED.md and commit them on the base branch
 * (plans/backlog-archive.md) — the hand-run twin of the archive a starting team makes. Prints
 * what moved and the commit, or why nothing was written (a refusal fails the command). `--json`
 * prints `{ archived, commit, moved }` instead: `commit` is the full sha (`null` when nothing was
 * archived) and `moved` the files' `{ file, archive, titles, dropped }`; a refusal still fails.
 * `--dry-run` previews the same `would move …` lines the real command prints, then
 * `dry run — nothing archived`, and writes no file and makes no commit; `--json` with it prints
 * `{ dryRun: true, archived: false, commit: null, moved }`. */
export async function cmdArchive(root: string, args: string[] = []): Promise<void> {
  const json = args.includes("--json");
  const dryRun = args.includes("--dry-run");
  if (dryRun) {
    const preview = await previewArchiveOnMain(root);
    if (preview.status === "nothing") {
      if (json) {
        sayJson({ dryRun: true, archived: false, commit: null, moved: [] });
        return;
      }
      say(NOTHING_TO_ARCHIVE_MESSAGE);
      return;
    }
    if (preview.status === "skipped") fail(`nothing would be archived: ${preview.reason}`);
    if (json) {
      sayJson({ dryRun: true, archived: false, commit: null, moved: preview.moved });
      return;
    }
    for (const f of preview.moved) say(`would move ${describeArchivedFile(f)}`);
    say("dry run — nothing archived");
    return;
  }
  const outcome = await archiveFinishedOnMain(root, { lockTimeoutMs: MERGE_LOCK_WAIT_MS });
  if (outcome.status === "nothing") {
    if (json) {
      sayJson({ archived: false, commit: null, moved: [] });
      return;
    }
    say(NOTHING_TO_ARCHIVE_MESSAGE);
    return;
  }
  if (outcome.status === "skipped") fail(`nothing archived: ${outcome.reason}`);
  if (json) {
    sayJson({ archived: true, commit: outcome.commit, moved: outcome.moved });
    return;
  }
  for (const f of outcome.moved) say(describeArchivedFile(f));
  say(`committed ${shortSha(outcome.commit)}`);
}
