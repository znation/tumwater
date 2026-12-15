/** Backlog eligibility: which PLANS.md / BUGS.md entries a work role may take now (plans,
 * parallel-work-instances, part 2/7). An entry is held when its body carries a **Refused …**
 * or **Needs review …** note, or when
 * its heading's parentheticals — every top-level group, plus one left open by a wrapped
 * heading — name a prerequisite (`requires parts
 * 1/5–3/5 landed`) that is itself still listed under `## Planned`. The parsers are pure over
 * markdown text; `eligibleEntries` is the stat-backed reader for a caller that wants the list.
 * The backlog index marks every held entry so a role
 * skips it without re-deriving the rule. */

import path from "node:path";
import { statOrNull } from "../files/files.js";
import { allLiveClaims } from "../runner/runner-state-load.js";
import { firstTrimmedLineStartingWith } from "../text/text.js";
import { isNeedsReviewNoteLine, withDirectorHold, BUGFIX_WAIT_QUIET_DAYS } from "../roles/role-guidance.js";
import { baseRoleOf } from "../roles/runner-ids.js";
import { roleLabel } from "../roles/role-labels.js";
import type { BacklogEntry } from "./backlog-md.js";
import { actionableEntryRangesFor } from "./backlog-index-data.js";
import { entryKey, partKey, plannedPartKeys, plansWaitingOn, requiredParts, seriesPart } from "./backlog-parts.js";
import { ageInDays, finishedFiles, isRetiredTitle, openBugEntries, plannedPlanEntries } from "./backlog.js";

/** Why an entry is held, or null when it is eligible. `blockedBy` names the unmerged
 * prerequisites in the form `Series i/n` so a renderer can show `requires …`.
 * `awaiting-recurrence` is a bug whose only Needs-review notes are the bugfix role's waits for
 * the next failure (bugfixWaitDate): nothing is asked of a reviewer, and tumwater lifts the
 * wait itself when the test fails again or closes the bug when it stays quiet
 * (backlog-bug-waits.ts). */
export type EntryHold = "refused" | "needs-review" | "awaiting-recurrence" | "with-director" | { blockedBy: string[] } | null;

/** One entry the reader may take: `key` is the stamp-free identity a claim can match on
 * (entryKey), `title` the verbatim heading, and `start`/`end` the 1-based line range the role
 * reads by, exactly as the `<backlog-index>` block shows it. */
export interface EligibleEntry {
  key: string;
  title: string;
  start: number;
  end: number;
  /** The file the range is in, when it is not the entry's own backlog file — a merged
   * prerequisite's Done entry, read from PLANS.md or PLANS-DONE.md (mergedPrerequisiteRanges). */
  file?: string;
}

/** The `**Refused …` note prefix a refusing run writes. Matched as a line prefix (hasNoteLine)
 * so a mention in prose never holds an entry. (The Needs-review note is matched by the widened
 * `isNeedsReviewNoteLine` predicate, not this prefix). */
const REFUSED_PREFIX = "**Refused ";

/** The legacy marker the old increment rule left beside a Needs-review note's prior held count
 * (`**Previously held N−1**` beside the live `(held N)`), dropped by withoutNeedsReviewNotes so
 * a release leaves no orphan. No writer emits it anymore; only survives on live notes. */
const PRIOR_HELD_PREFIX = "**Previously held ";

/** True when `body` carries a line (ignoring leading indentation) that begins with `prefix`.
 * The one home of the hold-note rule: a note holds its entry only when written as its own
 * line, never when its prefix is quoted inside prose. */
function hasNoteLine(body: string, prefix: string): boolean {
  return body.split("\n").some((line) => line.trimStart().startsWith(prefix));
}

/** The text of `body`'s Refused note: the first line (ignoring leading indentation) that begins
 * with the Refused prefix, trimmed, with the leading `**` and the first closing `**` removed.
 * Null when no line matches — the same line-prefix rule entryHold uses. (The Needs-review note
 * has its own widened reader, needsReviewNote.) */
function noteText(body: string, prefix: string): string | null {
  const line = firstTrimmedLineStartingWith(body, prefix);
  return line === undefined ? null : line.replace(/^\*\*/, "").replace("**", "");
}

/** The text of `body`'s Refused note, or null when it has none (entryHold's "refused" hold). */
export function refusalNote(body: string): string | null {
  return noteText(body, REFUSED_PREFIX);
}

/** The text of `body`'s first Needs-review note line, or null when it has none. The widened
 * predicate (isNeedsReviewNoteLine) accepts the optional bold span, so a span-less note is found
 * exactly as a bold one; the note is returned with the optional leading `**` and the first
 * closing `**` removed. Null when `body` has no Needs-review note line. */
export function needsReviewNote(body: string): string | null {
  const line = body
    .split("\n")
    .map((l) => l.trim())
    .find((l) => isNeedsReviewNoteLine(l));
  return line === undefined ? null : line.replace(/^\*\*/, "").replace("**", "");
}

/** The bugfix role's wait for the next failure: a Needs-review note line written by bugfix
 * (`**Needs review <YYYY-MM-DD> by bugfix: …`), with its date in group 1, the bold span optional
 * (the `*{0,2}` matches a span-less note too, so a wait written without the `**` is recognized as
 * a wait rather than a plan-role hold). Matched on the trimmed line, the same line-prefix rule as
 * every hold note. */
const BUGFIX_WAIT_RE = /^\*{0,2}Needs review (\d{4}-\d{2}-\d{2}) by bugfix\b/;

/** True when the trimmed note line is a bugfix wait (BUGFIX_WAIT_RE). */
function isBugfixWaitLine(trimmed: string): boolean {
  return BUGFIX_WAIT_RE.test(trimmed);
}

/** The newest date among `body`'s bugfix wait notes, or null when it carries none — the day the
 * entry's wait for a recurrence began. */
export function bugfixWaitDate(body: string): string | null {
  const dates = body.split("\n").flatMap((line) => BUGFIX_WAIT_RE.exec(line.trimStart())?.[1] ?? []);
  return dates.length === 0 ? null : dates.sort().at(-1)!;
}

/** The whole days left before tumwater closes a bug held awaiting a recurrence: the
 * 7-day quiet rule minus how long the wait has run. Null when the body carries no bugfix
 * wait note. The one home of the remaining-days figure; the CLI list and its `--json` read
 * it here so the 7-day rule stays in one place. */
export function recurrenceWaitDaysLeft(body: string, now: number = Date.now()): number | null {
  const since = bugfixWaitDate(body);
  if (since === null) return null;
  return Math.max(0, BUGFIX_WAIT_QUIET_DAYS - ageInDays(since, now));
}

/** True when `entry` is parked with the plan role — its Needs-review note is the feature
 * role's too-large note, the automatic convergence hold, or a final-round rejection, all of
 * which the plan role clears by splitting or replanning (role-catalog.ts `plan` find). False
 * for the bugfix role's wait-for-the-next-failure note ("by bugfix: …"), which tumwater lifts
 * when the test fails again or closes when it stays quiet (backlog-bug-waits.ts), and for the
 * director's user fallback ("by director: …", the
 * director-request handoff's final park) — the director has already reviewed the entry and the
 * park names what the user must decide, so it is not plan-role work either. The doctor's `stalled
 * entries` row (checkStalledEntries) — the
 * stalled-with-the-plan-role surface — classifies by this agreed subset, keeping the bugfix
 * parks out of the plan-role blame. Reads the note's text after the NEEDS_REVIEW_PREFIX once,
 * so the row cannot disagree on which notes the plan role clears. */
export function isPlanStalled(entry: BacklogEntry): boolean {
  const note = needsReviewNote(entry.body);
  if (note === null) return false;
  // A "by bugfix:" note is a wait for evidence that selfcheck clears, and a "by director:"
  // note is the director's reviewed user fallback (INV-B8) — neither is plan-role work.
  return !note.includes("by bugfix") && !note.includes("by director");
}

/** The index just past the note that opens at `lines[i]`. A note is one bold span, so it runs to
 * the line holding its closing `**`: the opening line itself for a one-line note, a later line
 * for a note wrapped across lines. It never runs past its paragraph (a blank line), so an
 * unclosed note takes only its own paragraph. */
function noteEnd(lines: readonly string[], i: number): number {
  if ((lines[i] ?? "").trimStart().slice(2).includes("**")) return i + 1;
  let j = i + 1;
  while (j < lines.length && (lines[j] as string).trim() !== "") {
    if ((lines[j] as string).includes("**")) return j + 1;
    j++;
  }
  return j;
}

/** `lines` without every note whose trimmed opening line `isNote` accepts, each with its wrapped
 * continuation lines (noteEnd). When a run of dropped notes sat between two blank lines, the
 * blank line after it goes too, so a lift leaves one blank line where the notes were. Every
 * other line is kept. */
function withoutNotes(lines: string[], isNote: (trimmed: string) => boolean): string[] {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!isNote((lines[i] as string).trimStart())) {
      out.push(lines[i] as string);
      continue;
    }
    let j = noteEnd(lines, i);
    while (j < lines.length && isNote((lines[j] as string).trimStart())) j = noteEnd(lines, j);
    if (j < lines.length && (lines[i - 1] ?? "x").trim() === "" && (lines[j] as string).trim() === "") j++;
    i = j - 1;
  }
  return out;
}

/** `lines` without any Refused note. Every other line, Needs-review notes included, is
 * kept, so refusal lifting never lifts another hold. */
export function withoutRefusalNotes(lines: string[]): string[] {
  return withoutNotes(lines, (trimmed) => trimmed.startsWith(REFUSED_PREFIX));
}

/** `lines` without its bugfix wait notes (BUGFIX_WAIT_RE), the lift a recorded recurrence
 * makes. Every other note, a plan-role or director Needs-review note included, is kept. */
export function withoutBugfixWaitNotes(lines: string[]): string[] {
  return withoutNotes(lines, isBugfixWaitLine);
}

/** `lines` without its Needs-review note lines and the legacy `**Previously held N**`
 * markers the old increment rule left beside them, the release's lift when the entry has no
 * Refused note: a `--release` that finds no Refused note drops every Needs-review note line so
 * the entry becomes eligible, and takes each `**Previously held N**` marker in the slice with
 * it, so the lift leaves no orphan whether or not the note still carries a `(held N)` tag.
 * Nothing changes when the slice carries no Needs-review note, so a marker that sits on an
 * eligible entry stays put. Every other line, Refused notes included, is kept, so the
 * Needs-review lift never lifts a refusal. */
export function withoutNeedsReviewNotes(lines: string[]): string[] {
  // A lift only happens when the slice carries a Needs-review note; without one, the slice
  // (and any legacy prior-held marker on it) is left byte for byte.
  if (!lines.some((raw) => isNeedsReviewNoteLine(raw))) return lines;
  // Every Needs-review note goes, and so does each `**Previously held N**` marker the old
  // increment rule wrote with it.
  return withoutNotes(lines, (trimmed) => isNeedsReviewNoteLine(trimmed) || trimmed.startsWith(PRIOR_HELD_PREFIX));
}

/** The Done entries of the parts `title` requires, in the order its requires clause names them:
 * for each requiredParts ref, the first `## Done` entry whose seriesPart has the same partKey,
 * searching PLANS.md's live section and then PLANS-DONE.md (plans/backlog-archive.md), each
 * carrying the file it was found in. Done is newest-first, so the first match is the most recent
 * merge. A retired Done entry (plans, "No duplicate plans" part 1/6) was never built, so it is
 * skipped: a built copy of the same part still matches, and a retired-only part yields nothing —
 * its dependents' `requires … landed` clause is dangling. A ref with no Done match (still planned,
 * or renamed) adds nothing, so a title with no
 * requires clause, or missing files, gives []. Lets the assignment prompt point at the exact
 * range to read instead of leaving the implementer to search a history that runs to thousands of
 * lines. */
export function mergedPrerequisiteRanges(root: string, title: string): EligibleEntry[] {
  const refs = requiredParts(title);
  if (refs.length === 0) return [];
  const done = finishedFiles("PLANS.md").flatMap((file) =>
    actionableEntryRangesFor(root, file, "Done").map((e) => ({ ...e, file })),
  );
  const out: EligibleEntry[] = [];
  for (const ref of refs) {
    const want = partKey(ref.series, ref.part);
    const hit = done.find((e) => {
      if (isRetiredTitle(e.title)) return false;
      const part = seriesPart(e.title);
      return part !== null && partKey(part.series, part.part) === want;
    });
    if (hit !== undefined) {
      out.push({ key: entryKey(hit.title), title: hit.title, start: hit.start, end: hit.end, file: hit.file });
    }
  }
  return out;
}

/** The still-planned parts that wait on the planned entry titled `title`, with their line ranges,
 * in file order: plansWaitingOn's indexes (transitive, so a part waiting through a chain is
 * listed) paired by index with the Planned ranges, as eligibleEntries pairs them. [] when no
 * planned entry has that title, the entry has no series part, or PLANS.md is missing. Lets the
 * assignment prompt name the work a series part must leave to the parts after it. */
export function waitingPartRanges(root: string, title: string): EligibleEntry[] {
  const planned = plannedPlanEntries(root);
  const ranges = actionableEntryRangesFor(root, "PLANS.md", "Planned");
  const want = entryKey(title);
  const index = planned.findIndex((e) => entryKey(e.title) === want);
  if (index < 0 || seriesPart(planned[index]!.title) === null) return [];
  const out: EligibleEntry[] = [];
  for (const i of plansWaitingOn(planned, index)) {
    const range = ranges[i];
    if (range === undefined) continue;
    out.push({ key: entryKey(planned[i]!.title), title: planned[i]!.title, start: range.start, end: range.end });
  }
  return out;
}

/** Why `entry` is held against the still-`planned` entries, or null when it may be taken: a
 * `**Refused …` line (refused), a Needs-review line (needs-review), or a prerequisite
 * `(series, part)` still among `planned` ({ blockedBy }). Series compare case-insensitively;
 * part tokens compare verbatim.
 * Bodies mentioning "requires" are never consulted — only the heading's parentheticals,
 * every top-level group and one left open by a wrapped heading. */
export function entryHold(entry: BacklogEntry, planned: readonly BacklogEntry[]): EntryHold {
  return entryHoldAgainst(entry, plannedPartKeys(planned));
}

/** `entryHold` against a prerequisite set already built by `plannedPartKeys`: the batch form, so
 * a caller judging many entries parses the planned titles once for the whole batch instead of
 * once per entry. */
export function entryHoldAgainst(
  entry: BacklogEntry,
  plannedParts: ReadonlySet<string>,
): EntryHold {
  if (hasNoteLine(entry.body, REFUSED_PREFIX)) return "refused";
  // A Needs-review note — the feature role's too-large note or the convergence hold's — parks the
  // entry for the plan role to split or replan, at any count: nothing escalates to the operator.
  // One whose every Needs-review note is a bugfix wait waits for its test to fail again instead.
  const notes = entry.body.split("\n").map((line) => line.trimStart()).filter(isNeedsReviewNoteLine);
  if (notes.length > 0) return notes.every(isBugfixWaitLine) ? "awaiting-recurrence" : "needs-review";
  // A director-handoff marker holds the entry for the director: the index marks it so a model
  // that would misread the prose does not keep an answered handoff eligible (BUGS.md
  // director-handoff re-derivation). A Progress or `by director` Needs-review line anywhere in the
  // body clears it (the reader is placement-independent). Entries handed off before the marker
  // existed are skipped by the prose rule in the charter, which the index cannot see.
  if (withDirectorHold(entry.body)) return "with-director";
  const refs = requiredParts(entry.title);
  if (refs.length === 0) return null;
  const blocked = refs.filter((ref) => plannedParts.has(partKey(ref.series, ref.part)));
  return blocked.length === 0
    ? null
    : { blockedBy: blocked.map((ref) => `${ref.series} ${ref.part}/${ref.of}`) };
}

/** The index mark for an entry's eligibility hold (entryHold): empty when eligible, a
 * bracketed tag for the note holds, and the named prerequisites for a blocked plan so the
 * reader sees why. Shared by the prompt's backlog index and `tumwater backlog`, so both
 * surfaces word a hold identically. */
export function holdMark(hold: EntryHold): string {
  if (hold === null) return "";
  if (hold === "refused") return " [blocked: refused]";
  if (hold === "needs-review") return " [blocked: needs review]";
  if (hold === "awaiting-recurrence") return " [blocked: waiting for a recurrence]";
  if (hold === "with-director") return " [blocked: with the director]";
  return ` [blocked: requires ${hold.blockedBy.join(", ")}]`;
}

/** The line `plan|bug --release` and `--top` print when the entry they touched is still held:
 * empty for no hold, else the hold in holdMark wording and that no role takes the entry until it
 * clears. */
export function stillHeldNote(hold: EntryHold): string {
  if (hold === null) return "";
  return `still held ${holdMark(hold).trim()}: no role takes it until that clears`;
}

/** Why each entry the operator's `tumwater backlog` surfaces list is held, as two arrays
 * parallel to backlogPayload's `plans` and `bugs`: the same entryHold decision the prompt's
 * backlog index carries, so a hold is observable rather than inferred. The planned entries
 * are read once and reused as the prerequisite set. Questions carry no holds. */
/** The holds' shape, derived from two files so it needs a stat key spanning both. */
interface BacklogHolds { plans: EntryHold[]; bugs: EntryHold[] }

/** `/api/status` polls the holds on the 1-second dashboard poll while PLANS.md/BUGS.md change
 * only when a role merges an edit. The file reads beneath are
 * already stat-cached (plannedPlanEntries/openBugEntries), but the per-entry eligibility walk
 * (entryHoldAgainst's body scan + heading clause) is pure CPU re-derived on every call, growing
 * with the append-only backlog. Cache the derived holds keyed on both files' stat identities — the
 * same dev/ino/mtimeMs/size freshness check stat-cache.ts applies — so an unchanged backlog costs
 * two stat syscalls per poll instead of the walk. Bounded (like sectionCache) so many short-lived
 * roots in tests cannot grow it unbounded. */
const HOLDS_CACHE_MAX = 64;
const holdsCache = new Map<string, BacklogHolds>();

function holdsStatKey(root: string): string {
  const statId = (file: string): string => {
    const st = statOrNull(file);
    return st === null ? "-" : `${st.dev}:${st.ino}:${st.mtimeMs}:${st.size}`;
  };
  return `${statId(path.join(root, "PLANS.md"))}\u0000${statId(path.join(root, "BUGS.md"))}`;
}

const cloneHold = (hold: EntryHold): EntryHold =>
  hold !== null && typeof hold === "object" ? { blockedBy: [...hold.blockedBy] } : hold;

/** A copy of the holds so each caller owns its data, matching stat-cache's contract (mutating
 * one result must not poison later polls). */
function cloneHolds(holds: BacklogHolds): BacklogHolds {
  return { plans: holds.plans.map(cloneHold), bugs: holds.bugs.map(cloneHold) };
}

/** The two reader calls computeBacklogHolds derives from, grouped in one object — the one
 * deliberate mock seam in this module. Both readers are themselves stat-cached, so a repeat
 * poll's only cost is this per-entry walk; exposing them on an object lets a test count whether
 * a poll re-runs the walk at all, which is the holds cache's observable win (a hit serves the
 * cached derives without calling these). */
export const holdsBacklogReaders = {
  plannedPlanEntries,
  openBugEntries,
};

/** The uncached derivation, shared by backlogHolds' miss path. */
function computeBacklogHolds(root: string): BacklogHolds {
  const planned = holdsBacklogReaders.plannedPlanEntries(root);
  const parts = plannedPartKeys(planned);
  return {
    plans: planned.map((entry) => entryHoldAgainst(entry, parts)),
    bugs: holdsBacklogReaders.openBugEntries(root).map((entry) => entryHoldAgainst(entry, parts)),
  };
}

/** This root's entry holds — the planned plans and open bugs, each with the hold decision (why an
 * entry is not eligible) its readers act on: backlogMarks below, the `--show`/`--release` CLI
 * reads and the plan series slots. Cached per root on the backlog files' stats (holdsStatKey), so
 * a poll of unchanged files re-reads nothing; each caller gets a clone, so a surface cannot
 * mutate the cached verdict. */
export function backlogHolds(root: string): BacklogHolds {
  const key = holdsStatKey(root);
  const hit = holdsCache.get(key);
  if (hit !== undefined) return cloneHolds(hit);
  const value = computeBacklogHolds(root);
  if (holdsCache.size >= HOLDS_CACHE_MAX) holdsCache.clear();
  holdsCache.set(key, value);
  return cloneHolds(value);
}

/** The hold on one kind's entry at a 1-based position in its section (backlogHolds' array for
 * that kind), `null` when the entry is eligible. The one read the post-write CLI confirmations
 * (release/top/edit), `--show`, and the GUI drawer's respondBacklogWrite repeat: a position may
 * have moved, so each re-reads after its write. */
export function holdAt(root: string, kind: "plan" | "bug", position: number): EntryHold {
  const holds = backlogHolds(root);
  return (kind === "bug" ? holds.bugs : holds.plans)[position - 1] ?? null;
}

/** The mark for each planned plan and open bug, two arrays parallel to the entries the
 * observer surfaces list (backlogPayload's `plans`/`bugs`):
 * the eligibility hold (holdMark) then the working-on-it mark (inProgressMark), the order
 * `tumwater backlog` prints. A surface derives its marks from the one hold decision and the
 * one claim lookup rather than re-walking the entries. An eligible entry nobody is working on
 * renders as the empty string, so a client can append the mark without a separate check.
 * Questions carry no holds. backlogHolds alone still drives the allocator. A caller that
 * already resolved the claim lookup (for the same poll's marks AND its own parallel checks,
 * e.g. statusPayload's `working` or the status `runners`) passes it as `working` so the claims
 * walk is done once, not re-run inside both calls — the same shared single read the module's
 * other single-home polls observe. */
export function backlogMarks(
  root: string,
  working?: ReturnType<typeof backlogInProgress>,
): { plans: string[]; bugs: string[] } {
  const holds = backlogHolds(root);
  const inProgress = working ?? backlogInProgress(root);
  const mark = (hold: EntryHold, runner: string | null | undefined): string =>
    holdMark(hold) + inProgressMark(runner ?? null);
  return {
    plans: holds.plans.map((h, i) => mark(h, inProgress.plans[i])),
    bugs: holds.bugs.map((h, i) => mark(h, inProgress.bugs[i])),
  };
}

/** A refused entry the operator must release or cancel, with its backlog file and 0-based
 * position so a surface can open exactly that row (the `refused` team alert's target). */
export interface RefusedEntry {
  file: "plans" | "bugs";
  index: number;
  title: string;
}

/** The display noun for a backlog-file discriminator — the `"plans" | "bugs"` `file` on
 * RefusedEntry (and the same discriminator the prompt's named-hold wording
 * and the doctor's Stalled row take): BUGS.md is a "Bug" and PLANS.md a "Plan", and the
 * lowercase form is the `Refused plan|bug:` label and the `tumwater plan|bug --release`
 * command noun. */
export function entryKindLabel(file: "plans" | "bugs"): "Bug" | "Plan" {
  return file === "bugs" ? "Bug" : "Plan";
}


/** The planned plans, then the open bugs, whose hold is `"refused"`, in file order: the
 * entries that wait on an operator decision (the `refused` team alert's input), each carrying
 * the backlog file and its 0-based position so a surface opening the row can land on it.
 * Pairs backlogHolds' arrays with the entries the same readers return, like
 * backlogInProgress. A missing file yields `[]`. */
export function refusedEntries(root: string): RefusedEntry[] {
  const holds = backlogHolds(root);
  const entriesOf = (entries: readonly BacklogEntry[], held: readonly (EntryHold | null)[], file: "plans" | "bugs"): RefusedEntry[] => {
    const out: RefusedEntry[] = [];
    entries.forEach((e, i) => {
      if (held[i] === "refused") out.push({ file, index: i, title: e.title });
    });
    return out;
  };
  return [
    ...entriesOf(plannedPlanEntries(root), holds.plans, "plans"),
    ...entriesOf(openBugEntries(root), holds.bugs, "bugs"),
  ];
}

/** The runner id holding a live claim on each planned plan and open bug, two arrays parallel
 * to backlogHolds' (same readers, same order); `null` when no role is working on the entry.
 * Keyed by entryKey alone, exactly as the backlog index's claim lookup is. */
export function backlogInProgress(root: string): { plans: (string | null)[]; bugs: (string | null)[] } {
  const claims = allLiveClaims(root);
  const runnerOf = (entry: BacklogEntry): string | null => claims.get(entryKey(entry.title)) ?? null;
  return {
    plans: plannedPlanEntries(root).map(runnerOf),
    bugs: openBugEntries(root).map(runnerOf),
  };
}

/** The heading mark for an entry a role is working on: empty when nobody is, else
 * ` [working on it: feature #2]` (the runner id through roleLabel). */
export function inProgressMark(runner: string | null): string {
  return runner === null ? "" : ` [working on it: ${roleLabel(runner)}]`;
}

/** The note a cancel surface adds when the cancelled entry was claimed: empty for `null`, else
 * names the role (through roleLabel) and the `abort` that stops its run, which the cancel itself
 * leaves going. */
export function cancelledClaimNote(runner: string | null): string {
  return runner === null
    ? ""
    : `${roleLabel(runner)} is still working on it — its run goes on; \`tumwater abort --role ${runner}\` stops it`;
}

/** The backlog file and section a claim-taking role's entries live under: BUGS.md's `## Open`
 * for bugfix, PLANS.md's `## Planned` for every other base. An instance id resolves through its
 * base role. The one home of the role → (file, section) mapping, so eligibility (eligibleEntries
 * below) and claim staging (scheduling/claims.ts) read a claim's line range from the right file
 * and cannot drift on which section a role owns. */
export function roleSection(role: string): { file: "PLANS.md" | "BUGS.md"; section: string } {
  return baseRoleOf(role) === "bugfix"
    ? { file: "BUGS.md", section: "Open" }
    : { file: "PLANS.md", section: "Planned" };
}

/** The entries `role` may take now, in file order: PLANS.md's `## Planned` entries for
 * feature, BUGS.md's `## Open` entries for bugfix, minus every entry entryHold holds, each with
 * its stamp-free key, verbatim title and 1-based line range. Reads the primary checkout through
 * the same stat-cached readers the index uses; a missing or unreadable file yields []. */
export function eligibleEntries(root: string, role: string): EligibleEntry[] {
  // An instance id (`bugfix-2`) resolves through its base role, as roleSection does, so a
  // claim's line range and the entry list are read from the right file.
  const { file, section } = roleSection(role);
  const entries = section === "Open" ? openBugEntries(root) : plannedPlanEntries(root);
  const ranges = actionableEntryRangesFor(root, file, section);
  const parts = plannedPartKeys(plannedPlanEntries(root));
  const claimedElsewhere = claimedElsewhereKeys(root, baseRoleOf(role));
  const out: EligibleEntry[] = [];
  for (let i = 0; i < entries.length && i < ranges.length; i++) {
    const entry = entries[i]!;
    if (!isEntryEligible(entry, parts, claimedElsewhere)) continue;
    const range = ranges[i]!;
    out.push({
      key: entryKey(entry.title),
      title: entry.title,
      start: range.start,
      end: range.end,
    });
  }
  return out;
}

/** The keys claimed by a live claim whose claimer's base role is not `base` — the
 * cross-role in-flight hold (BUGS.md 2026-10-09): an entry another base has claimed is not
 * eligible here. Same-base claims are excluded — the scheduling pass's claim groups and
 * run-stage's staged claims already hold those — so the queried role's own claim (and a
 * sibling instance's) stays eligible and its release rules are unchanged. */
export function claimedElsewhereKeys(root: string, base: string): Set<string> {
  const out = new Set<string>();
  for (const [key, claimer] of allLiveClaims(root)) {
    if (baseRoleOf(claimer) !== base) out.add(key);
  }
  return out;
}

/** The per-entry decision of eligibleEntries and its projection-side twin: held by
 * entryHoldAgainst against `parts`, or claimed by another role's base. Factored out so the
 * plan role's stop count and the claims reader apply one rule and cannot drift. */
function isEntryEligible(
  entry: BacklogEntry,
  parts: ReadonlySet<string>,
  claimedElsewhere: ReadonlySet<string>,
): boolean {
  if (entryHoldAgainst(entry, parts) !== null) return false;
  return !claimedElsewhere.has(entryKey(entry.title));
}

/** The entries among `entries` that may be taken now, over any entry list — main's, or a
 * projection of it (backlog-pending's projectedPlannedEntries): every entry isEntryEligible
 * against `parts` (plannedPartKeys over the same list) and `claimedElsewhere`. The one home
 * of the hold-and-claim decision beside eligibleEntries (main's entries), so the plan role's
 * stop count (claims.ts over the projection) and the claims reader cannot drift. Order is
 * `entries`' order. */
export function eligibleAmong(
  entries: readonly BacklogEntry[],
  parts: ReadonlySet<string>,
  claimedElsewhere: ReadonlySet<string>,
): BacklogEntry[] {
  return entries.filter((entry) => isEntryEligible(entry, parts, claimedElsewhere));
}
