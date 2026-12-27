/** The read-only CLI shells of `tumwater bug` and `tumwater plan` — `--list` (active and
 * `--done`, with `--grep`) and `--show` — split from cli-backlog.ts, which keeps the writing
 * shells (file, cancel, release, top, edit). Neither shell gates on a ready repo, commits, or
 * wakes a role. cli.ts reaches them through listAndAnnounce and showAndAnnounce. */

import path from "node:path";
import { fail, say, sayJson } from "../terminal.js";
import { agree, validPositionRange } from "../text/phrases.js";
import { decimalSlipClause, gotSuffix, parseNonNegativeInt } from "../text/text.js";
import { failFollowJsonRival, parseCountFlag, rejectFlagLookingValue, rejectRepeatFlag, requirePositionFlag, scanPositionArgs } from "./cli-args.js";
import { FOLLOW_FLAG, rejectUnknownArgs } from "./cli-flag-specs.js";
import { followView, type FollowViewSeams } from "../follow.js";
import {
  type BacklogEntry,
  DONE_DATE_RE,
  FIXED_DATE_RE,
  completionDate,
  donePlanEntries,
  fixedBugEntries,
  openBugEntries,
  plannedPlanEntries,
  ageInDays,
  entryAgeSuffix,
  entryMatches,
  filingDate,
} from "../backlog/backlog.js";
import { backlogHolds, backlogInProgress, holdMark, inProgressMark, recurrenceWaitDaysLeft, type EntryHold } from "../backlog/backlog-eligibility.js";
import { groupBlockedSeries, partsLabel } from "../backlog/backlog-index-data.js";
import { refuseTeamWorkspace } from "./cli-repo-gate.js";
import { findEntry, sectionNoun, showEntry } from "../backlog/backlog-write.js";
import { readTextIfExists } from "../files/files.js";

/** `bug --list --done -n` / `plan --list --done -n` / `backlog --done -n` ceiling: bounds how
 * many finished entries one list — or one section of the unified view — shows, so a typo'd
 * huge count fails fast with the shared `must be between 1 and <max>` wording (the
 * logs/history/report pattern) instead of silently meaning "everything". The finished lists
 * are small (PLANS.md/BUGS.md), so the cap never meaningfully binds — it exists for the
 * uniform count-flag contract and the clear over-range rebuke. */
export const BACKLOG_MAX_LISTED = 100_000;

/** Ascending positions as runs: consecutive ones join with an en dash (`13–17`), runs separate
 * with commas (`13–15, 18`). */
function positionRuns(positions: readonly number[]): string {
  const runs: string[] = [];
  for (let i = 0; i < positions.length; ) {
    let j = i;
    while (j + 1 < positions.length && positions[j + 1] === positions[j]! + 1) j++;
    runs.push(j > i ? `${positions[i]}–${positions[j]}` : `${positions[i]}`);
    i = j + 1;
  }
  return runs.join(", ");
}

/** The `--list` flag vocabulary as parsed: the `--json`/`--done`/`--ready`/`--held` booleans,
 * the `-n` count, `--grep` text and `--older-than` day bound (each nullable when absent), the
 * `--follow` boolean, and `rest`, the leftover args `rejectUnknownArgs` refuses. */
interface ListArgs {
  json: boolean;
  done: boolean;
  ready: boolean;
  held: boolean;
  count: number | null;
  grep: string | null;
  olderThan: number | null;
  follow: boolean;
  rest: string[];
}

/** The boolean `--list` flags, in scan order: `--done`, `--ready`, `--held`, `--list`,
 * `--json`, then `-f`/`--follow` (the shared FOLLOW_FLAG's spellings). Each entry carries the
 * spellings that set it and the label a repeat refusal names; `--list` is accepted and
 * repeat-refused like the rest but sets a scan-local rather than a ListArgs field, while the
 * others set the named `ListArgs` key. The three value-taking flags — `--grep`, `-n` and
 * `--older-than` — claim their tokens through the named parsers below instead of appearing
 * here, so a claimed value token is never read as a flag. */
const LIST_BOOLEAN_FLAGS: {
  names: string[];
  label: string;
  key: "json" | "done" | "ready" | "held" | "list" | "follow";
}[] = [
  { names: ["--done"], label: "--done", key: "done" },
  { names: ["--ready"], label: "--ready", key: "ready" },
  { names: ["--held"], label: "--held", key: "held" },
  { names: ["--list"], label: "--list", key: "list" },
  { names: ["--json"], label: "--json", key: "json" },
  { names: FOLLOW_FLAG.names, label: "-f/--follow", key: "follow" },
];

/** The `--grep` branch of the list's flag scan: the repeat guard, the next-token claim and
 * its empty-or-missing `fail` wording, and the assignment. Returns the consumed token's index
 * so the scan resumes after it, keeping a claimed value token out of the flag vocabulary. */
function parseGrepArg(args: string[], i: number, command: string, parsed: ListArgs): number {
  rejectRepeatFlag(parsed.grep !== null, "--grep");
  const text = args[++i];
  if (text === undefined || text === "") {
    fail(`--grep needs text (usage: tumwater ${command} --list --grep <text>)`);
  }
  parsed.grep = text;
  return i;
}

/** The `-n` branch of the list's flag scan: its repeat guard and its count parse bounded by
 * BACKLOG_MAX_LISTED, through the shared parseCountFlag. Returns the consumed token's index so
 * the scan resumes after it, as parseGrepArg does. */
function parseCountArg(args: string[], i: number, parsed: ListArgs): number {
  rejectRepeatFlag(parsed.count !== null, "-n");
  parsed.count = parseCountFlag("-n", args[++i], BACKLOG_MAX_LISTED);
  return i;
}

/** The `--older-than` branch of the list's flag scan: its repeat guard, the next-token claim,
 * rejectFlagLookingValue's flag-as-value guard, and the non-negative-integer parse — admitting
 * 0 where parseCountFlag's counts start at 1, and carrying no upper bound, because an age has
 * no ceiling a typo'd value could inflate into work. Returns the consumed token's index so the
 * scan resumes after it, as parseGrepArg does. */
function parseOlderThanArg(args: string[], i: number, command: string, parsed: ListArgs): number {
  rejectRepeatFlag(parsed.olderThan !== null, "--older-than");
  const raw = args[++i];
  if (raw === undefined || raw === "") {
    fail(`--older-than needs a value (usage: tumwater ${command} --list --older-than <days>)`);
  }
  rejectFlagLookingValue("--older-than", raw);
  const n = parseNonNegativeInt(raw);
  if (n === null)
    fail(`--older-than needs a non-negative integer${gotSuffix(raw)}${decimalSlipClause(raw, "non-negative")}`);
  parsed.olderThan = n;
  return i;
}

/** Scans the `--list` flag vocabulary (`--list`, `--json`, `--done`, `--ready`, `--held`,
 * `-n`, `--grep`, `--older-than`, `-f/--follow`, each once, plus tolerated `--help`/`-h`) into
 * the parsed locals and returns them with `rest`, the leftover args rejectUnknownArgs will
 * refuse. The follow flag
 * is recognized only as an unconsumed token — a `--grep` that consumed the next token as its
 * pattern never sees `-f` (so `--list --grep -f` greps the literal "-f"), exactly as the
 * `backlog` and `questions` follows do. Reads no entry, filters nothing, prints nothing; the
 * `fail` calls it makes are the flag-usage refusals (a repeat or a `--grep`/`-n` with missing
 * text). */
function parseListArgs(args: string[], command: string): ListArgs {
  let list = false;
  const parsed: ListArgs = {
    json: false,
    done: false,
    ready: false,
    held: false,
    count: null,
    grep: null,
    olderThan: null,
    follow: false,
    rest: [],
  };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (arg === "--grep") {
      i = parseGrepArg(args, i, command, parsed);
      continue;
    }
    if (arg === "-n") {
      i = parseCountArg(args, i, parsed);
      continue;
    }
    if (arg === "--older-than") {
      i = parseOlderThanArg(args, i, command, parsed);
      continue;
    }
    const flag = LIST_BOOLEAN_FLAGS.find((f) => f.names.includes(arg));
    if (flag !== undefined) {
      // `--list` is accepted (and repeat-refused) like every other list flag, but its value
      // is a scan-local that is not part of the returned ListArgs (the caller already routed
      // on the `--list` token, so the shell never needs it); the other keys are ListArgs keys.
      if (flag.key === "list") {
        rejectRepeatFlag(list, flag.label);
        list = true;
      } else {
        rejectRepeatFlag(parsed[flag.key], flag.label);
        parsed[flag.key] = true;
      }
      continue;
    }
    if (arg === "--help" || arg === "-h") continue;
    parsed.rest.push(arg);
  }
  return parsed;
}

/** One finished section's rendered frame — the newest finished entries (done plans or fixed
 * bugs), numbered 1-based before filtering so `--grep` matches keep their unfiltered
 * numbers, filtered by `--grep`, capped at `count ?? 10` with the matches left out as the
 * older tail, as the `--json` payload `{ entries: [{position, title, body, completedOn}],
 * older }` or prose. Readers: the per-kind `--list --done` frame builder below
 * (renderFinishedList) and `tumwater backlog --done` (runBacklogDone in
 * cli-query-commands.ts), which shares the per-kind contract across both kinds in one
 * view. */
export function renderFinishedSection(
  entries: readonly BacklogEntry[],
  fileName: string,
  what: string,
  dateRe: RegExp,
  grep: string | null,
  count: number | null,
  json: boolean,
): string | object {
  const matches = numberedGrepMatches(entries, grep);
  const shown = matches.slice(0, count ?? 10);
  const older = matches.length - shown.length;
  if (json) {
    return {
      entries: shown.map(({ entry: e, position }) => ({
        position,
        title: e.title,
        body: e.body,
        completedOn: completionDate(e.title, dateRe),
      })),
      older,
    };
  }
  if (shown.length === 0) return grep === null ? `no ${what}` : `no ${what} match "${grep}"`;
  const lines = shown.map((m) => `${m.position}. ${m.entry.title}`);
  if (older > 0) lines.push(`(${older} older; -n ${matches.length} shows more)`);
  const header =
    grep === null
      ? `${what} in ${fileName}, newest first:`
      : `${what} in ${fileName} matching "${grep}", newest first:`;
  return `${header}\n${lines.join("\n")}`;
}

/** The `--done` half of the list shell's frame builder: reads the kind's finished entries
 * (BUGS.md ## Fixed or PLANS.md ## Done, re-read per call so a follow frame renumbers as a
 * fresh list would) and delegates the rendering to renderFinishedSection. The caller
 * serializes the payload through sayJson (one-shot, byte-exact) or the follow's frame
 * wrapper; only prose passes through say's terminal sanitization. */
function renderFinishedList(
  root: string,
  fileName: string,
  bugSection: boolean,
  grep: string | null,
  count: number | null,
  json: boolean,
): string | object {
  const entries = bugSection ? fixedBugEntries(root) : donePlanEntries(root);
  const what = bugSection ? "fixed bugs" : "done plans";
  const dateRe = bugSection ? FIXED_DATE_RE : DONE_DATE_RE;
  return renderFinishedSection(entries, fileName, what, dateRe, grep, count, json);
}

/** One numbered entry as the active list prints it: `position` is the unfiltered 1-based
 * position `--edit`/`--cancel`/`--show <n>` address, carried through `--grep`, `--ready`
 * and `--held`. */
interface NumberedEntry {
  entry: BacklogEntry;
  position: number;
}

/** Number `entries` 1-based in file order — the positions `--edit`/`--cancel`/`--show <n>`
 * address — then narrow to the `--grep` matches, each keeping its pre-filter number so a
 * printed number still reaches those flags. The single home of the numbering-before-grep
 * rule both list frames share; a null `grep` skips the narrowing. */
function numberedGrepMatches(
  entries: readonly BacklogEntry[],
  grep: string | null,
): NumberedEntry[] {
  const numbered = entries.map((entry, i) => ({ entry, position: i + 1 }));
  return grep === null ? numbered : numbered.filter((m) => entryMatches(m.entry, grep));
}

/** The active list's read-and-filter phase: the section's entries, each position's hold and
 * live claimer, the `--grep` matches under their unfiltered positions, the `--ready`/`--held`
 * survivors, `hidden` (how many aged matches the holds filter dropped), the section's noun,
 * and the `--grep`/`--older-than`/`--ready`/`--held` flags the later phases re-check. */
interface ActiveListView {
  entries: BacklogEntry[];
  entryHolds: EntryHold[];
  entryRunners: (string | null)[];
  matches: NumberedEntry[];
  kept: NumberedEntry[];
  hidden: number;
  noun: string;
  grep: string | null;
  olderThan: number | null;
  ready: boolean;
  held: boolean;
}

/** The active list's read-and-filter phase: reads the section's entries and each position's
 * hold and live claimer, numbers them unfiltered, keeps the `--grep` matches under those
 * positions, narrows them by the `--older-than` filing-stamp age (an undated entry carries no
 * age to fail the bound, so it is always kept), drops to the `--ready` or `--held` survivors
 * of the aged set, counts what the holds filter hid, and names the noun. */
function activeListView(
  root: string,
  bugSection: boolean,
  sectionTitle: string,
  grep: string | null,
  olderThan: number | null,
  ready: boolean,
  held: boolean,
): ActiveListView {
  const entries = bugSection ? openBugEntries(root) : plannedPlanEntries(root);
  const holds = backlogHolds(root);
  const entryHolds = bugSection ? holds.bugs : holds.plans;
  const inProgress = backlogInProgress(root);
  const entryRunners = bugSection ? inProgress.bugs : inProgress.plans;
  const matches = numberedGrepMatches(entries, grep);
  // The age narrowing runs before the holds narrowing so --ready/--held apply to the aged set;
  // an undated entry carries no filing stamp, so it never fails the bound and a stale sweep
  // never hides undated work.
  const aged =
    olderThan === null
      ? matches
      : matches.filter((m) => {
          const since = filingDate(m.entry.title);
          return since === null || ageInDays(since) >= olderThan;
        });
  let kept = aged;
  if (ready) kept = aged.filter((m) => (entryHolds[m.position - 1] ?? null) === null);
  else if (held) kept = aged.filter((m) => (entryHolds[m.position - 1] ?? null) !== null);
  return {
    entries,
    entryHolds,
    entryRunners,
    matches,
    kept,
    hidden: aged.length - kept.length,
    noun: sectionNoun(sectionTitle),
    grep,
    olderThan,
    ready,
    held,
  };
}

/** The `--json` body: each kept entry as its position, title, verbatim body, hold,
 * in-progress claim and — only when the heading names a filing stamp — its `since`/`ageDays`. */
function activeListJson(view: ActiveListView): { entries: Record<string, unknown>[] } {
  const { kept, entryHolds, entryRunners } = view;
  return {
    entries: kept.map(({ entry, position }) => {
      const since = filingDate(entry.title);
      const hold = entryHolds[position - 1] ?? null;
      const waitDays = hold === "awaiting-recurrence" ? recurrenceWaitDaysLeft(entry.body) : null;
      return {
        position,
        title: entry.title,
        body: entry.body,
        hold,
        inProgress: entryRunners[position - 1] ?? null,
        // The filing stamp the entry's own heading carries, and how many days it has waited
        // since then (both present only when the heading names a stamp — an undated entry
        // keeps the pre-existing shape with neither key).
        ...(since === null ? {} : { since, ageDays: ageInDays(since) }),
        // The recurrence wait's days left, only for an awaiting-recurrence entry whose wait
        // note date reads as a number; every other entry keeps the pre-existing shape.
        ...(waitDays === null ? {} : { waitClosesInDays: waitDays }),
      };
    }),
  };
}

/** The prose `no …` line for an empty list, a `--grep` with no match, a `--ready`/`--held`
 * list whose every match the filter drops, or an `--older-than` list no entry reaches; null
 * when `view.kept` has rows to print. When the age bound dropped every match, its line names
 * the cause before the holds lines. */
function activeListEmptyLine(view: ActiveListView, command: string): string | null {
  const { entries, matches, kept, hidden, noun, grep, olderThan, ready, held } = view;
  if (grep === null && entries.length === 0) return `no ${noun}s`;
  if (matches.length === 0) return `no ${noun}s match "${grep}"`;
  // hidden is aged minus kept, so kept 0 with hidden 0 means the age bound dropped every match
  // and the holds filter dropped nothing: a holds line would point at held entries that do not
  // exist, so the age line goes first. hidden > 0 leaves the holds lines to name the hold.
  if (olderThan !== null && kept.length === 0 && hidden === 0)
    return `no ${noun}s older than ${olderThan} days`;
  if (ready && kept.length === 0) return `no ${noun}s ready (${hidden} held; run \`tumwater ${command} --list\` to see them)`;
  if (held && kept.length === 0) return grep === null ? `no ${noun}s held` : `no ${noun}s held matching "${grep}"`;
  return null;
}

/** The prose body of a non-empty active list: the bug list's numbered `line` rows, or the
 * plan list's `groupBlockedSeries` rows, each with the hidden-filter notice when `hidden > 0`. */
function activeListProse(view: ActiveListView, fileName: string, command: string, bugSection: boolean): string {
  const { kept, entryHolds, entryRunners, hidden, noun, held } = view;
  const hiddenNote = `(${hidden} ${held ? "unheld" : "held"} ${agree(hidden, "entry", "entries")} hidden; run \`tumwater ${command} --list\` to see them)`;
  const line = (entry: { title: string; body: string }, i: number): string => {
    const hold = entryHolds[i] ?? null;
    const waitDays = hold === "awaiting-recurrence" ? recurrenceWaitDaysLeft(entry.body) : null;
    const waitTail = waitDays === null ? "" : waitDays >= 1 ? ` (closes in ${waitDays} d unless it recurs)` : " (closes now unless it recurs)";
    return `${entry.title}${holdMark(hold)}${waitTail}${inProgressMark(entryRunners[i] ?? null)}${entryAgeSuffix(entry.title)}`;
  };
  if (bugSection) {
    const bugLines = kept.map(({ entry, position }) => `${position}. ${line(entry, position - 1)}`);
    if (hidden > 0) bugLines.push(hiddenNote);
    return `${noun}s in ${fileName}:\n${bugLines.join("\n")}`;
  }
  // Plans: a series' blocked parts show as one line naming their positions, as the prompt's
  // backlog index does; numbering is unchanged so --show/--edit/--cancel <n> reach every part.
  const rows = kept.map(({ entry, position }) => ({
    position,
    title: entry.title,
    body: entry.body,
    hold: entryHolds[position - 1] ?? null,
    claimer: entryRunners[position - 1] ?? undefined,
  }));
  let grouped = false;
  const lines = groupBlockedSeries(rows).map((g) => {
    if (g.kind === "row") return `${g.row.position}. ${line(g.row, g.row.position - 1)}`;
    grouped = true;
    return `${positionRuns(g.rows.map((r) => r.position))}. ${g.series}, ${g.rows.length} blocked parts (${partsLabel(g.rows)}) [blocked: each waits on an earlier part]`;
  });
  if (grouped) lines.push("(each blocked series is one line; --show <n> prints a part, --json lists every entry)");
  if (hidden > 0) lines.push(hiddenNote);
  return `${noun}s in ${fileName}:\n${lines.join("\n")}`;
}

/** The active half of the list shell's frame builder: the open entries with their holds,
 * in-progress claim marks and age suffixes, optionally reduced to the ready or the held
 * ones, as the exact `--json` payload or prose text, grouping a plan's blocked parts into
 * one line (groupBlockedSeries) — re-read per call so a follow frame renumbers as a fresh
 * list would. Orchestrates the four named phases below — the read-and-filter view
 * (activeListView), the `--json` body (activeListJson), the empty-list prose line
 * (activeListEmptyLine) and the bug/plan prose body (activeListProse). */
function renderActiveList(
  root: string,
  fileName: string,
  command: string,
  bugSection: boolean,
  sectionTitle: string,
  grep: string | null,
  olderThan: number | null,
  ready: boolean,
  held: boolean,
  json: boolean,
): string | object {
  const view = activeListView(root, bugSection, sectionTitle, grep, olderThan, ready, held);
  if (json) return activeListJson(view);
  const empty = activeListEmptyLine(view, command);
  if (empty !== null) return empty;
  return activeListProse(view, fileName, command, bugSection);
}

/** The CLI's active-list prose for one filing command's queue — the text `tumwater bug --list`
 * and `tumwater plan --list` print for the same repo state — fixed to the per-command values
 * the CLI specs pass (`bug`: BUGS.md under `Open`; `plan`: PLANS.md under `Planned`) and driven
 * through the same private phases, unfiltered. The one seam the ACP `/plan --list` and
 * `/bug --list` replies render through, so they cannot drift from the CLI's on numbering, hold
 * marks, claim marks, age suffixes or blocked-series grouping.
 *
 * The optional `flags` argument is the ACP `--list` arm's route — the only caller that passes
 * it: with flags, the file's own `parseListArgs` scan runs first (the CLI shells' scan, so
 * every value and repeat refusal keeps the CLI's wording), then the forms a one-shot prose
 * reply cannot honour refuse (`--json` and `-f/--follow`, each naming the snapshot), then
 * leftover words with a usage sentence naming the read-only filters. `--done` answers the
 * finished list (renderFinishedList, the CLI's own `--list --done` prose); otherwise the
 * active list renders. An absent or empty `flags` keeps today's unfiltered render
 * byte-identical. */
export function renderBacklogListText(root: string, command: "bug" | "plan", flags: readonly string[] = []): string {
  const fileName = command === "bug" ? "BUGS.md" : "PLANS.md";
  const sectionTitle = command === "bug" ? "Open" : "Planned";
  const bugSection = sectionTitle === "Open";
  if (flags.length === 0) {
    const view = activeListView(root, bugSection, sectionTitle, null, null, false, false);
    return activeListEmptyLine(view, command) ?? activeListProse(view, fileName, command, bugSection);
  }
  const parsed = parseListArgs([...flags], command);
  refuseListDoneRivals(parsed);
  refuseListHoldRival(parsed);
  if (parsed.json) fail("--json answers a data document — the ACP list reply is one prose snapshot");
  if (parsed.follow) fail("-f/--follow repaints a live view — the ACP list reply is one prose snapshot");
  if (parsed.rest.length > 0)
    fail(`--list takes --grep <text>, --ready, --held, --older-than <days> or --done [-n <count>] — file with /${command} <title> + body lines`);
  if (parsed.done) return renderFinishedList(root, fileName, bugSection, parsed.grep, parsed.count, false) as string;
  const view = activeListView(root, bugSection, sectionTitle, parsed.grep, parsed.olderThan, parsed.ready, parsed.held);
  return activeListEmptyLine(view, command) ?? activeListProse(view, fileName, command, bugSection);
}

/** The `--done` rivals a list cannot honour, in the order the shell checked them: `-n`
 * only limits the finished entries listed, and `--ready`/`--held`/`--older-than` are
 * active-list filters (`--done`'s entries carry no holds and no waiting age). */
function refuseListDoneRivals(args: ListArgs): void {
  if (args.count !== null && !args.done) fail("-n needs --done (it limits the finished entries listed)");
  if (args.ready && args.done) fail("--ready needs the active list (finished entries carry no holds)");
  if (args.held && args.done) fail("--held needs the active list (finished entries carry no holds)");
  if (args.olderThan !== null && args.done)
    fail("--older-than needs the active list (finished entries carry no waiting age)");
}

/** `--ready` and `--held` keep opposite entry sets, so one list cannot honour both. */
function refuseListHoldRival(args: ListArgs): void {
  if (args.ready && args.held) fail("--ready and --held are mutually exclusive: each keeps the entries the other hides");
}

/** `--follow` and `--json` are rivals: a live view is one repainted document, not one
 * snapshot, so a follow frame can never be the JSON document. */
function refuseListFollowJsonRival(command: string, args: ListArgs): void {
  if (args.follow && args.json) failFollowJsonRival(`${command} --list --json`);
}

/** The list shell's frame: the `--done` list or the active list, whichever the parsed flags
 * choose, re-read on each call so a follow frame renumbers as a fresh list would. The
 * renderers keep their own reads; this chooses between them. */
function buildListFrame(
  root: string,
  fileName: string,
  command: string,
  sectionTitle: string,
  args: ListArgs,
): string | object {
  // BUGS.md's `## Open` is the one section whose noun is "bug"; every other caller is a plan.
  const bugSection = sectionTitle === "Open";
  return args.done
    ? renderFinishedList(root, fileName, bugSection, args.grep, args.count, args.json)
    : renderActiveList(root, fileName, command, bugSection, sectionTitle, args.grep, args.olderThan, args.ready, args.held, args.json);
}

/** Delivers a built frame: a follow invocation re-runs `build` on every repaint (so each
 * frame re-reads the backlog, the holds and the claims) until the process that started it
 * exits, and a one-shot prints the frame once. Shared with cli-query-commands's `backlog
 * --done` frame, whose build has the same string | object shape. */
export async function emitListFrame(
  build: () => string | object,
  follow: boolean,
  seams: FollowViewSeams,
): Promise<void> {
  if (follow) {
    // follow refuses --json in the shell's flag gates, so every frame is prose here; stringify
    // defensively for the union the one-shot branch shares with it.
    await followView(() => {
      const frame = build();
      return typeof frame === "string" ? frame : JSON.stringify(frame, null, 2);
    }, seams);
    return;
  }
  const frame = build();
  // Prose goes through say's terminal sanitization; the JSON document keeps its raw bytes
  // through sayJson, the data-surface rule every --json command follows.
  if (typeof frame === "string") say(frame);
  else sayJson(frame);
}

/** The shared shell of the `bug --list` and `plan --list` CLI cases — the read half of the
 * operator queue whose `--edit`/`--cancel` flags address entries by position. Reads the same
 * entries, in the same file order, that locateEntry numbers for `--edit`/`--cancel`, pairs
 * each with its eligibility hold (backlogHolds), and prints them numbered from 1, or the
 * command's `no …` line on an empty or missing file. Like `tumwater backlog` and `tumwater
 * questions` it is read-only: no requireReadyRepo gate and no wake. `--list` and `--json` are
 * the two booleans this shell consumes (repeats refused), `--help`/`-h` is tolerated, and any
 * positional or other flag is refused through rejectUnknownArgs.
 *
 * `--grep <text>` searches the active entries too: it keeps the entries whose heading or
 * body contains the text (case-insensitive), each under its unfiltered number so a printed
 * position still reaches `--show`/`--edit`/`--cancel` — the active twin of the finished
 * entries' `--done --grep`.
 *
 * `--ready` keeps the entries with no hold under their unfiltered numbers and `--held` its
 * inverse, the entries a hold keeps from being picked under theirs (each composes with
 * `--grep` and `--json`; each refused with `--done`, whose entries carry no holds, and each
 * refused beside the other).
 *
 * `--older-than <days>` keeps the entries whose filing stamp is at least <days> days old,
 * under their unfiltered numbers — 0 is admitted (every dated entry reaches it), and an
 * undated entry is always kept, since it carries no age to fail the bound (each composes with
 * `--grep`/`--ready`/`--held` and `--json`; refused with `--done`, whose entries carry no
 * waiting age).
 *
 * `--done [-n <count>] [--grep <text>]` (each once; `-n` and `--grep` need `--done`) lists the
 * newest finished entries instead (BUGS.md ## Fixed or PLANS.md ## Done, numbered, default 10)
 * with `older` counting those left out; --json carries each entry's `position` and
 * `completedOn` heading date. `--grep` keeps the entries whose heading or body contains the
 * text (case-insensitive); each keeps its unfiltered number, so it is the `--show <n> --done`
 * number, and `older` counts matches left out. `plan --list` prose
 * groups a series' blocked parts into one line (groupBlockedSeries).
 *
 * `-f/--follow` (the shared FOLLOW_FLAG, recognized only from an unconsumed token) repaints
 * the active or `--done` list every couple of seconds until Ctrl+C or the process that started
 * it exits — each frame re-reads the entries, the holds and the claims and renumbers as a
 * fresh list would. It composes with `--ready`/`--held`, `--grep` and `-n`, and refuses
 * `--json` (a live view is one repainted document, not one snapshot). The one-shot branch prints
 * exactly the frame text through `say`. */
export async function listAndAnnounce(
  root: string,
  args: string[],
  command: string,
  fileName: string,
  sectionTitle: string,
  seams: FollowViewSeams = {},
): Promise<void> {
  const parsed = parseListArgs(args, command);
  // rejectUnknownArgs names a stray positional and an unknown flag with this command's (empty)
  // valid-flag list: every flag a list invocation accepts is consumed above, so anything left
  // is outside the vocabulary.
  rejectUnknownArgs(command, parsed.rest, []);
  refuseTeamWorkspace(root);
  refuseListDoneRivals(parsed);
  refuseListHoldRival(parsed);
  refuseListFollowJsonRival(command, parsed);
  const build = () => buildListFrame(root, fileName, command, sectionTitle, parsed);
  await emitListFrame(build, parsed.follow, seams);
}

/** The shell of `bug --show` and `plan --show`: `--show <n>` (once), an optional `--json`
 * and `--done` (each once; `--done` shows the Nth newest finished entry, as `--list --done`
 * numbers them, with its heading stamp kept and `completedOn` in --json),
 * `--help`/`-h` tolerated, anything else refused through rejectUnknownArgs. Read-only like
 * `--list`: no repo gate, commit, or wake. Prose is the title, a blank line, then the body, so
 * stdout is the file `--edit <n> --file` takes back. */
export function showAndAnnounce(root: string, args: string[], command: "bug" | "plan"): void {
  const { json, flags, position: scanned, rest } = scanPositionArgs(args, "--show", "--show 2", ["--done"]);
  rejectUnknownArgs(command, rest, []);
  refuseTeamWorkspace(root);
  const position = requirePositionFlag(command, "--show", scanned);
  if (flags["--done"]) {
    const bug = command === "bug";
    const all = bug ? fixedBugEntries(root) : donePlanEntries(root);
    const entry = all[position - 1];
    if (entry === undefined) {
      const range = validPositionRange(all.length);
      fail(`no ${bug ? "fixed bug" : "done plan"} at position ${position} (${all.length} in ${bug ? "BUGS.md" : "PLANS.md"})${range}`);
    }
    if (json) {
      const dateRe = bug ? FIXED_DATE_RE : DONE_DATE_RE;
      sayJson({ position, title: entry.title, body: entry.body, completedOn: completionDate(entry.title, dateRe) });
    } else say(renderShownEntry({ title: entry.title, body: entry.body }));
    return;
  }
  const shown = showEntry(root, command, position);
  if (json) sayJson(shown);
  else say(renderShownEntry(shown));
}

/** The prose `--show` prints: the title, a blank line, then the body (the title alone when the
 * body is empty). */
export function renderShownEntry(shown: { title: string; body: string }): string {
  return shown.body === "" ? shown.title : `${shown.title}\n\n${shown.body}`;
}

/** The ACP `/plan --show <n>` and `/bug --show <n>` seam: the CLI's own `--show` lines for the
 * nth active entry of the command's queue — the stamp-stripped heading, a blank line, the whole
 * body — or the not-found sentence for a position past the active list. `done` reads the
 * finished entries (PLANS.md ## Done or BUGS.md ## Fixed) the same way, its miss sentence
 * naming `--list --done`. Pre-checks the position
 * with the non-exiting findEntry: showEntry's locateEntry answers an out-of-range position
 * through terminal.ts's fail(), which ends the process, and a session process must never reach
 * it. One renderer, so the ACP reply cannot drift from the CLI's on numbering or stamps. */
export function renderShownBacklogText(root: string, command: "bug" | "plan", n: number, done = false): string {
  const fileName = command === "bug" ? "BUGS.md" : "PLANS.md";
  if (done) {
    const all = command === "bug" ? fixedBugEntries(root) : donePlanEntries(root);
    const entry = all[n - 1];
    if (entry === undefined)
      return `No ${command === "bug" ? "fixed bug" : "done plan"} at position ${n} — /${command} --list --done lists the numbers.`;
    return renderShownEntry({ title: entry.title, body: entry.body });
  }
  const sectionTitle = command === "bug" ? "Open" : "Planned";
  const md = readTextIfExists(path.join(root, fileName)) ?? "";
  if (findEntry(md, sectionTitle, n) === undefined)
    return `No ${sectionNoun(sectionTitle)} at position ${n} — /${command} --list lists the numbers.`;
  return renderShownEntry(showEntry(root, command, n));
}
