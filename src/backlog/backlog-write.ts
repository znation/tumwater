/** The entry-writing half of `tumwater bug` and `tumwater plan` — the operator-authored backlog
 * writes, mirroring the read half in backlog.ts: file a bug into BUGS.md's `## Open` or a plan
 * request into PLANS.md's `## Planned`, stamped the way roles write those entries, and cancel or
 * show an entry by position. The markdown surgery is more than a dispatch case:
 * the entry must be placed after the section's last entry and before the next `## ` heading,
 * fenced-safe (a `## ` line quoted inside an entry's code fence is body text, never a boundary —
 * the same fenceTracker every backlog reader consults), and a file tumwater init never seeded is
 * created with init's template rather than failing. The edit and retire writes live in
 * backlog-write-edit.ts and backlog-write-retire.ts; release and move-to-top in backlog-release.ts.
 * Flag classification, preflights, and the printed confirmations live in the CLI's bug/plan
 * shells (src/cli/cli-backlog.ts); the wake of
 * the role that should act stays in cli.ts beside the other command bodies. */
import path from "node:path";
import {
  fenceTracker,
  finishedArchiveOf,
  headingMetadata,
  parseEntryDetails,
  sectionEntryLines,
  sectionSpan,
  stripEntryStamp,
} from "./backlog-md.js";
import { actionableEntryRanges, removeEntryRange, type ActionableEntryRange } from "./backlog-index-data.js";
import { entryKey } from "./backlog-parts.js";
import { readRegularTextIfExists, writeTextAtomic } from "../files/files.js";
import { formatDate } from "../text/datetime.js";
import { listChangedSentence, validPositionRange } from "../text/phrases.js";
import { fail } from "../terminal.js";
import { holdAt, type EntryHold } from "./backlog-eligibility.js";
import { collapseWhitespace, trimLeadingBlankLines, trimTrailingBlankLines, truncate } from "../text/text.js";
import { BUGS_TEMPLATE, PLANS_TEMPLATE } from "../init/init.js";
import { withPrimaryWorktreeLock } from "../concurrency/lock.js";
import {
  duplicatePlanFinding,
  finishedDuplicateFindings,
  planDependencyFinding,
  refiledFixedBugFinding,
  strayPlaceholderFinding,
} from "../stage/stage-backlog-checks.js";

/** Today's stamp body every operator-filed entry carries, parenthesized by the caller that
 * builds the heading. Computed once per call (not module load) so a long-lived process
 * stamps with the date it filed on. */
const operatorStamp = () => `reported by the user ${formatDate(new Date())}`;

/** The kind's full backlog target: its open-section markdown file (`BUGS.md` for bugs,
 * `PLANS.md` for plans), the `## ` section that open entries live under (`Open`/`Planned`),
 * and the init template the file is seeded with when tumwater never created it (absent file,
 * not a stale one — the append's read-then-write still refuses an unreadable file). Every
 * kind-dispatching writer across this module and its siblings (backlog-write-edit.ts,
 * backlog-write-retire.ts, backlog-release.ts) resolves this one triple, so no writer re-spells
 * the file, section, or template literals. (Two
 * non-writer sites keep their own section/file strings on purpose: sectionNoun maps a section
 * to its display noun, and bugWakeText/planWakeText spell the path into fixed role prompts —
 * neither is part of the kind→target routing). */
export function backlogTarget(kind: "bug" | "plan"): {
  fileName: string;
  sectionTitle: string;
  template: string;
} {
  return kind === "bug"
    ? { fileName: "BUGS.md", sectionTitle: "Open", template: BUGS_TEMPLATE }
    : { fileName: "PLANS.md", sectionTitle: "Planned", template: PLANS_TEMPLATE };
}

/** The section-append entry point: run the whole read-modify-write under the cross-process
 * primary-worktree lock (paths.ts), which a merge's working-tree fast-forward (`ffMainTo`) takes
 * too, so a filed entry and a merged change to the same backlog file cannot each clobber the other.
 * The section is one read plus one atomic rename — short, never held across a build check — and
 * withPrimaryWorktreeLock creates the state dir the lock lives under on first use. Returns the
 * write door's refusal sentence when the check refused the filing, undefined when the entry was
 * written; the lock closes before any caller fails on it. */
function appendEntry(
  root: string,
  fileName: string,
  template: string,
  sectionTitle: string,
  heading: string,
  body: string,
): string | undefined {
  return withPrimaryWorktreeLock(root, () =>
    appendEntryLocked(root, fileName, template, sectionTitle, heading, body, true),
  );
}

/** Append one `### ` entry to `<root>/<fileName>`'s `## <sectionTitle>` section, fence-safe
 * and placeholder-aware. The single home of the write-side walk the two file commands share:
 * locate the section's heading (a missing section or missing file falls back to the init
 * template's scaffolding), cut the section's content, drop its `_None yet._` placeholder
 * (a placeholder means "no entries", so leaving it above the new entry would claim the
 * section is empty), and append the entry before the next `## ` heading — a heading line
 * quoted inside a fenced block (entries quote markdown and shell traces) is body text,
 * never the boundary, per the shared fenceTracker.
 *
 * `writeDoor` runs the write-door check on the exact candidate the write would commit
 * (writeDoorFinding, against the text just read as its base) before anything is written: the
 * operator filing path (appendEntry → appendOperatorEntry) passes it, so a filing that would
 * add a backlog finding the file does not already carry refuses with the finding's own
 * sentence and writes nothing; the quarantine's locked append (appendBugEntryLocked) passes
 * false — a system writer's filing must land whatever the check would say about it. Returns
 * the refusal sentence, or undefined once the candidate was written. */
function appendEntryLocked(
  root: string,
  fileName: string,
  template: string,
  sectionTitle: string,
  heading: string,
  body: string,
  writeDoor: boolean,
): string | undefined {
  const file = path.join(root, fileName);
  // Read-then-write: an unreadable file must fail here, not read as "absent" and get seeded
  // over (readRegularTextIfExists tolerates only ENOENT and never follows a symlink — a transient
  // EACCES must not destroy entries, and a symlink must not pull an outside file in).
  const md = readRegularTextIfExists(file) ?? template;
  const candidate = buildAppendedFile(md, sectionTitle, heading, body);
  if (writeDoor) {
    const finding = writeDoorFinding(root, fileName, md, candidate);
    if (finding !== undefined) return finding;
  }
  writeTextAtomic(file, candidate);
  return undefined;
}

/** The pure candidate build of appendEntryLocked: the full text the write would commit, built
 * from the file's current text (`md`) without touching the disk — the section's heading located
 * fence-aware (a missing section grows the section plus the entry at the end, so the write never
 * silently drops it), the section's content cut through sectionEntryLines (placeholder dropped,
 * edge blanks trimmed), and the entry appended before the next `## ` heading with one blank line
 * after the entry block, before whatever follows the section (the trailing blanks the trim
 * popped were the separator to the next `## ` heading; when the section ends at EOF the blank is
 * the file's trailing-newline shape, never an extra line). Extracted so the write door checks
 * the exact bytes the write would carry, and the append walk stays one function. */
function buildAppendedFile(md: string, sectionTitle: string, heading: string, body: string): string {
  const lines = md.split("\n");
  // Find the section's heading line (fence-aware; a `## <sectionTitle>` quoted in a fence
  // is never it), then the section's end at the next real `## ` line.
  const span = sectionSpan(lines, sectionTitle);
  if (span === null) {
    // The file exists but lacks the section: grow it at the end with the section plus the
    // entry, so the write never silently drops the entry.
    const grown = `${md.replace(/\n+$/, "")}\n\n## ${sectionTitle}\n\n${heading}${body === "" ? "" : `\n\n${body}`}\n`;
    return grown.endsWith("\n") ? grown : `${grown}\n`;
  }
  // The section's content between its heading and its end: real entries, placeholder dropped
  // and edge blanks trimmed, through backlog-md.ts's sectionEntryLines. The section's end is
  // the next real `## ` boundary after its heading — the same fence-aware boundary walk the
  // readers use, through backlog-md.ts's sectionSpan.
  const content = sectionEntryLines(lines, span.heading, span.end);
  const rest = lines.slice(span.end);
  const out = [
    ...lines.slice(0, span.heading + 1),
    ...(content.length > 0 ? ["", ...content] : []),
    "",
    heading,
    ...(body === "" ? [] : ["", body]),
    "",
    ...rest,
  ];
  return out.join("\n");
}

/** The noun a cancel failure names the section by: the plan example's `no open bug at
 * position N`, and the parallel planned-feature wording for PLANS.md. */
export function sectionNoun(sectionTitle: string): string {
  if (sectionTitle === "Open") return "open bug";
  if (sectionTitle === "Planned") return "planned feature";
  return sectionTitle.toLowerCase();
}

/** The nth (1-based, as `tumwater backlog` lists it) actionable entry of `<fileName>`'s
 * `## <sectionTitle>` section, or a failure naming the section but not the position — the
 * shared lookup and out-of-range wording both the remove and the edit lock hold. */
function locateEntry(
  md: string,
  fileName: string,
  sectionTitle: string,
  n: number,
): ActionableEntryRange {
  const entry = findEntry(md, sectionTitle, n);
  if (entry === undefined) {
    const count = actionableEntryRanges(md, sectionTitle).length;
    // The valid-range tail (empty section: no range) comes from the shared validPositionRange,
    // so the operator sees the fix in the same line instead of deriving `1..N` from the count.
    const range = validPositionRange(count);
    fail(`no ${sectionNoun(sectionTitle)} at position ${n} (${count} in ${fileName})${range}`);
  }
  return entry;
}

/** The non-exiting lookup under locateEntry: the nth (1-based) actionable entry of the section,
 * or undefined when the position is out of range. */
export function findEntry(md: string, sectionTitle: string, n: number): ActionableEntryRange | undefined {
  return actionableEntryRanges(md, sectionTitle)[n - 1];
}

/** The plain read the guarded shared read (readEntryLinesGuarded) builds on: resolve the
 * file, read it — an absent file is an empty section, never a seed, since cancel removes and
 * edit rewrites but neither writes scaffolding — locate the nth actionable entry, and split
 * the text into the lines the splice operates on. */
function readEntryLines(
  root: string,
  fileName: string,
  sectionTitle: string,
  n: number,
): { file: string; lines: string[]; entry: ActionableEntryRange } {
  const file = path.join(root, fileName);
  const md = readRegularTextIfExists(file) ?? "";
  const entry = locateEntry(md, fileName, sectionTitle, n);
  return { file, lines: md.split("\n"), entry };
}

/** The title-checked entry lookup the five non-exiting dashboard writers share
 * (tryCancelEntry here, tryEditEntry in backlog-write-edit.ts, tryRetireEntry in
 * backlog-write-retire.ts, tryReleaseEntry and tryMoveEntryToTop in backlog-release.ts):
 * resolve `<fileName>`, read it — an absent file is an empty section,
 * never a seed — locate the `n`th actionable entry, and compare its heading to `expectedTitle`.
 * Returns `gone` when there is no entry at the position and `moved` when a different heading
 * sits there, so the caller can refuse as data without writing; on success returns the `ok`
 * file path, raw markdown and entry for the caller to splice and write its own outcome. A pure
 * lookup, decided inside the caller's lock. */
function locateDashboardEntry(
  root: string,
  fileName: string,
  sectionTitle: string,
  n: number,
  expectedTitle: string,
):
  | { status: "ok"; file: string; md: string; entry: ActionableEntryRange }
  | { status: "gone" }
  | { status: "moved"; title: string } {
  const file = path.join(root, fileName);
  const md = readRegularTextIfExists(file) ?? "";
  const entry = findEntry(md, sectionTitle, n);
  if (entry === undefined) return { status: "gone" };
  if (entry.title !== expectedTitle) return { status: "moved", title: entry.title };
  return { status: "ok", file, md, entry };
}

/** The `ok` fields of a successful locateDashboardEntry, what withLocatedEntry hands its
 * splice the moment the position is found and its title matches. */
interface LocatedEntry {
  file: string;
  md: string;
  entry: ActionableEntryRange;
}

/** The `gone`/`moved` refusals a title-checked lookup can answer, what every withLocatedEntry
 * outcome is a union of. */
type LocatedRefusal = { status: "gone" } | { status: "moved"; title: string };

/** The shared lock-and-locate prologue of the five non-exiting dashboard writers:
 * (tryCancelEntry here, tryEditEntry in backlog-write-edit.ts, tryRetireEntry in
 * backlog-write-retire.ts, tryReleaseEntry and tryMoveEntryToTop in backlog-release.ts): take
 * the cross-process lock, locate the `n`th entry by position and
 * expected title, and refuse as data — returning `located`'s `gone`/`moved` verbatim when the
 * lookup fails — without writing. On a match it calls `splice` with the located file, markdown
 * and entry and returns whatever the splice returns, so each writer keeps its own `ok`-branch
 * outcome; the return is the union of the two refusals and `splice`'s own return, which is
 * exactly each writer's outcome type. The `splice` runs inside the lock, the same window the
 * inline prologue held. */
export function withLocatedEntry<S>(
  root: string,
  fileName: string,
  sectionTitle: string,
  n: number,
  expectedTitle: string,
  splice: (located: LocatedEntry) => S,
): LocatedRefusal | S {
  return withPrimaryWorktreeLock(root, () => {
    const located = locateDashboardEntry(root, fileName, sectionTitle, n, expectedTitle);
    if (located.status !== "ok") return located;
    return splice({ file: located.file, md: located.md, entry: located.entry });
  });
}

/** The position-keyed writers' seen-title refusal sentence, the backlog twin of the answer
 * guard's `question <n> is now "…" — the list changed while you edited; nothing changed`
 * (backlog-question-answer.ts's answerRefusalMessage): the CLI exit writers fail with it when
 * `--expect-title <title>` does not match the heading now at the addressed position — the
 * section shifted between the caller's `--list` read and this write, and nothing changed. */
export function entryMovedSentence(n: number, title: string): string {
  return listChangedSentence("entry", n, title, { hash: true, quote: true });
}

/** The guarded read the four position-keyed writers share: readEntryLines plus the seen-title
 * guard, so the guard's wording and its place under the caller's lock live in one copy —
 * removeEntryLocked here, editEntryLocked in backlog-write-edit.ts, retireEntryLocked in
 * backlog-write-retire.ts and withEntryMutation in backlog-release.ts. The callers hold the
 * cross-process worktree lock; a mismatch fails with entryMovedSentence before any write, and
 * an absent expectedTitle skips the guard. */
export function readEntryLinesGuarded(
  root: string,
  fileName: string,
  sectionTitle: string,
  n: number,
  expectedTitle?: string,
): { file: string; lines: string[]; entry: ActionableEntryRange } {
  const { file, lines, entry } = readEntryLines(root, fileName, sectionTitle, n);
  if (expectedTitle !== undefined && entry.title !== expectedTitle) fail(entryMovedSentence(n, entry.title));
  return { file, lines, entry };
}

/** The section-remove entry point, the appendEntry analogue: the same cross-process lock, so a
 * cancel and a merge's working-tree fast-forward cannot each clobber the other's
 * read-modify-write. */
function removeEntry(
  root: string,
  fileName: string,
  sectionTitle: string,
  n: number,
  expectedTitle?: string,
): { file: string; title: string } {
  return withPrimaryWorktreeLock(root, () =>
    removeEntryLocked(root, fileName, sectionTitle, n, expectedTitle),
  );
}

/** Remove the `n`th entry (1-based, as `tumwater backlog` lists it) from `<root>/<fileName>`'s
 * `## <sectionTitle>` section. The ranges come from actionableEntryRanges (backlog-index-data.ts),
 * whose walk is fence-aware, so a `## `/`### ` line quoted inside an entry's code fence is body
 * text: slicing the range removes the heading and its body whole without mistaking a quoted line
 * for the boundary. An out-of-range position (an empty section, or one holding only the
 * `_None yet._` placeholder, has no entries) fails, writing nothing. The range carries the blank
 * line that separated the entry from the next heading, so the join leaves exactly one blank line
 * between the preceding content and whatever followed. `expectedTitle`, when given, is the heading
 * the caller read: a different heading at the position fails with entryMovedSentence inside the
 * lock, removing nothing. */
function removeEntryLocked(
  root: string,
  fileName: string,
  sectionTitle: string,
  n: number,
  expectedTitle?: string,
): { file: string; title: string } {
  const { file, lines, entry } = readEntryLinesGuarded(root, fileName, sectionTitle, n, expectedTitle);
  spliceOutEntry(file, lines, entry);
  return { file: fileName, title: entry.title };
}

/** Write `lines` back to `file` without `entry`'s range — removeEntryRange's in-place cut. */
function spliceOutEntry(file: string, lines: string[], entry: ActionableEntryRange): void {
  removeEntryRange(lines, entry);
  writeTextAtomic(file, lines.join("\n"));
}

/** What `tryCancelEntry` did: `cancelled` wrote the file; `gone` (no entry at the position) and
 * `moved` (the entry there is not the title the caller saw) refuse as data, writing nothing. */
export type CancelEntryOutcome =
  | { status: "cancelled"; file: string; title: string }
  | { status: "gone" }
  | { status: "moved"; title: string };

/** The non-exiting cancel the dashboard calls: removeEntry's lock and splice, but an
 * out-of-range position is `gone` and a different heading at the position is `moved`, both
 * decided inside the lock. `expectedTitle` is the heading the caller saw (the status payload's
 * `plans`/`bugs` strings, the same `### ` text as ActionableEntryRange.title). */
export function tryCancelEntry(
  root: string,
  kind: "bug" | "plan",
  n: number,
  expectedTitle: string,
): CancelEntryOutcome {
  const { fileName, sectionTitle } = backlogTarget(kind);
  return withLocatedEntry(root, fileName, sectionTitle, n, expectedTitle, ({ file, md, entry }) => {
    spliceOutEntry(file, md.split("\n"), entry);
    return { status: "cancelled", file: fileName, title: entry.title };
  });
}

/** Why `body` cannot be written as an entry body, or null: a `## `/`### ` heading line outside a
 * code fence, or a fence left open, would make actionableEntryRanges misread what follows. */
export function bodyStructureProblem(body: string): string | null {
  const tracker = fenceTracker();
  for (const line of body.split("\n")) {
    // inside() advances the fence state, so ask it once per line: "## " and "### " are
    // distinct prefixes (a `### ` line never starts with `## `), so one level check covers both.
    if (!tracker.inside(line) && (line.startsWith("## ") || line.startsWith("### "))) {
      return "the body may not contain a `## `/`### ` heading line outside a code fence";
    }
  }
  return tracker.open() ? "the body leaves a code fence open" : null;
}

/** The result one file command returns: the file written, the entry's title (verbatim
 * heading text, the same string the backlog readers list), and the stamp it carried — the
 * {file, title, stamp} payload `--json` prints. */
export interface FiledEntry {
  file: string;
  title: string;
  stamp: string;
}

/** What an operator filing through the write door answers: the entry once the write landed,
 * or the one sentence that refused it — a write-door finding the candidate added — before
 * anything was written, committed or woken. The exiting callers (fileBug, filePlan, the
 * `--file` forms) fail() with the sentence; the non-exiting core (fileBacklogEntry, the
 * dashboard's endpoint and ACP's `/plan`/`/bug`) answers it as its problem payload. */
type OperatorFiling = { filed: FiledEntry } | { refused: string };

/** The exiting unwrap of an operator filing: fail() with the write door's refusal sentence,
 * else the filed entry. Shared by the inline and `--file` CLI forms, so a refusal exits with
 * the finding's own sentence and nothing was written. */
function filedOrFail(filing: OperatorFiling): FiledEntry {
  if ("refused" in filing) fail(filing.refused);
  return filing.filed;
}

/** The write-door check: the backlog findings stage-check.ts applies to a role's change, run
 * here against the candidate write (head) over the file's current text (base) — the same
 * head-vs-base shape, so a finding the file already carries never refuses a filing that adds
 * none. For PLANS.md: the requires-clause finding (archivedTitles from PLANS-DONE.md on disk,
 * which count as existing headings), the duplicate-plan finding with no unmerged-change
 * context (an operator filing carries none) and PLANS-DONE.md as its archive — a candidate
 * re-adding a finished plan is exactly what the archive arm exists for — the finished-archive
 * duplicates with PLANS-DONE.md as both archive sides, the stray-placeholder finding, and the
 * write-door-only same-title rule (sameTitleRefusal) for ## Planned. For BUGS.md: the
 * re-filed-fixed-bug finding (BUGS-FIXED.md as the archive), the stray-placeholder finding,
 * and the same-title rule for ## Open. The staging finding functions are reused as-is — their
 * sentences already name the existing entry and the repair — and the first finding wins. The
 * archive read happens inside the primary-worktree lock with the candidate's own read, so the
 * check judges the exact bytes the write would commit. */
export function writeDoorFinding(root: string, fileName: string, base: string, head: string): string | undefined {
  if (fileName === "BUGS.md") {
    const archive = readRegularTextIfExists(path.join(root, "BUGS-FIXED.md")) ?? "";
    return (
      refiledFixedBugFinding(head, base, archive) ??
      strayPlaceholderFinding(fileName, head, base) ??
      sameTitleRefusal("BUGS.md", "Open", base, head)
    );
  }
  const archive = readRegularTextIfExists(path.join(root, "PLANS-DONE.md")) ?? "";
  const archivedTitles = parseEntryDetails(archive, "Done").map((e) => e.title);
  const finished = finishedDuplicateFindings(
    finishedArchiveOf("PLANS.md"),
    { head, base },
    { head: archive, base: archive },
  );
  return (
    planDependencyFinding(head, base, archivedTitles) ??
    duplicatePlanFinding(head, base, [], base, archive) ??
    finished[0] ??
    strayPlaceholderFinding(fileName, head, base) ??
    sameTitleRefusal("PLANS.md", "Planned", base, head)
  );
}

/** The write-door-only same-title rule, shared by both arms: a file's `## <sectionTitle>`
 * entry keys (entryKey — stamp-insensitive, the identity duplicatePlanFinding uses) in the
 * candidate (head) versus the file's current text (base), refusing when the candidate holds a
 * key the base already holds more often than the base did. The PLANS arm cannot catch a
 * same-title refile any other way — duplicatePlanFinding's "Only new entries count" skip stays
 * quiet for any entry whose title the base already holds, by design at staging, where a
 * duplicate already on main is the plan role's to retire — and the BUGS arm carries no
 * duplicate finding at all, so without this rule a same-key bug twin filed through the door
 * would land unrefused. It fires only on the copy the write adds: a pre-existing duplicate the
 * write leaves untouched, and a brand-new filing, both pass. It lives with the check helper
 * here, not among the staging findings, so staging and test/stage-check.test.ts stay untouched. */
function sameTitleRefusal(
  fileName: string,
  sectionTitle: string,
  base: string,
  head: string,
): string | undefined {
  const counts = (md: string): Map<string, number> => {
    const map = new Map<string, number>();
    for (const e of parseEntryDetails(md, sectionTitle)) {
      const key = entryKey(e.title);
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  };
  const was = counts(base);
  const now = counts(head);
  for (const [key, n] of now) {
    const held = was.get(key) ?? 0;
    if (held === 0 || n <= held) continue;
    const existing = parseEntryDetails(base, sectionTitle).find((e) => entryKey(e.title) === key);
    return (
      `${fileName} already holds "${truncate(existing?.title ?? key, 160)}" under ## ${sectionTitle} — ` +
      "this write would add a second copy of the same entry; edit the existing entry in place " +
      "(its text and its stamp) instead of filing or editing in another copy"
    );
  }
  return undefined;
}

/** Split a markdown entry file into its title and body: the title is the first non-blank line
 * (a leading `#`-marker stripped, folded through collapseWhitespace), the body every later
 * line kept as written with trailing whitespace stripped and edge blank lines dropped. */
export function splitEntryFile(text: string): { title: string; body: string } {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const at = lines.findIndex((line) => line.trim() !== "");
  if (at < 0) return { title: "", body: "" };
  const title = collapseWhitespace((lines[at] ?? "").replace(/^\s*#{1,6}\s+/, ""));
  return { title, body: normalizeEntryBody(lines.slice(at + 1).join("\n")) };
}

/** Normalize an entry body: CRLF to LF, trailing whitespace stripped from each line, edge
 * blank lines dropped, inner blank lines kept. */
export function normalizeEntryBody(body: string): string {
  const lines = body.replace(/\r\n/g, "\n").split("\n").map((line) => line.trimEnd());
  trimLeadingBlankLines(lines);
  trimTrailingBlankLines(lines);
  return lines.join("\n");
}

/** Fail with the kind's empty-field usage line when the title/symptom is empty: the plan
 * form names its missing field a "title", the bug form a "symptom". The single home of those
 * two strings, shared by the inline, `--file`, and `--edit` forms so the CLI and dashboard
 * can't drift. */
export function requireEntryTitle(kind: "bug" | "plan", title: string, usage: string): void {
  if (title === "") fail(kind === "plan" ? `plan needs a title: ${usage}` : `bug needs a symptom: ${usage}`);
}

/** Fail when a split `--file` body would grow a phantom section (bodyStructureProblem). verb is
 * the CLI verb in the message: "filed" for `--file`, "written" for `--edit <n> --file`. */
export function requireBodyStructurallySound(body: string, verb: "filed" | "written"): void {
  const problem = bodyStructureProblem(body);
  if (problem) fail(`the --file body cannot be ${verb}: ${problem}`);
}

/** File an already-validated title and body under PLANS.md's `## Planned` (plan) or BUGS.md's
 * `## Open` (bug). Shared by the `--file` forms and the dashboard file endpoint; the caller has
 * checked the title is non-empty and the body passes bodyStructureProblem. The write door runs
 * inside the lock (appendEntryLocked): a filing that would add a finding the file does not
 * already carry refuses before anything is written. */
export function fileEntryWithBody(root: string, kind: "bug" | "plan", title: string, body: string): OperatorFiling {
  const t = collapseWhitespace(title);
  const target = backlogTarget(kind);
  return appendOperatorEntry(root, target.fileName, target.template, target.sectionTitle, t, body);
}

/** The `--file` filing form shared by plan and bug: split the file's title and body, require a
 * title and a structurally-sound body, and file under the kind's section (fileEntryWithBody).
 * filePlanFromText and fileBugFromText are the public plan/bug twins routing through it. */
function fileFromText(root: string, kind: "bug" | "plan", text: string, usage: string): FiledEntry {
  const { title, body } = splitEntryFile(text);
  requireEntryTitle(kind, title, usage);
  requireBodyStructurallySound(body, "filed");
  return filedOrFail(fileEntryWithBody(root, kind, title, body));
}

/** `tumwater plan --file`: file the markdown file's title and line-for-line body under
 * PLANS.md's `## Planned`. A body that would grow a phantom section writes nothing. */
export function filePlanFromText(root: string, text: string, usage: string): FiledEntry {
  return fileFromText(root, "plan", text, usage);
}

/** `tumwater bug --file`: the bug twin of filePlanFromText, under BUGS.md's `## Open`. */
export function fileBugFromText(root: string, text: string, usage: string): FiledEntry {
  return fileFromText(root, "bug", text, usage);
}

/** The fixed framing of bugWakeText, shared by the wake writer and filingWakeOf so the two
 * cannot drift on the prompt shape. */
const BUG_WAKE_OPEN = 'The user filed a new bug with `tumwater bug`: "';
const BUG_WAKE_CLOSE = '" — it is under BUGS.md ## Open; fix it.';
const PLAN_WAKE_OPEN = 'The user requested a plan with `tumwater plan`: "';
const PLAN_WAKE_CLOSE = '" — it is under PLANS.md ## Planned; flesh out the plan stub.';

/** The role prompt a filed bug wakes the `bugfix` role with — one wording for the CLI's
 * `tumwater bug` and the dashboard's backlog-file endpoint. */
export function bugWakeText(title: string): string {
  return BUG_WAKE_OPEN + title + BUG_WAKE_CLOSE;
}

/** The role prompt a requested plan wakes the `feature` role with, shared like bugWakeText. */
export function planWakeText(title: string): string {
  return PLAN_WAKE_OPEN + title + PLAN_WAKE_CLOSE;
}

/** Parse a queued filing wake prompt back to the entry it names, or null when the text is not a
 * filing wake: the tie scheduling uses to claim or drop a filing prompt by its entry. */
export function filingWakeOf(text: string): { kind: "bug" | "plan"; title: string } | null {
  const shapes = [
    { kind: "bug" as const, open: BUG_WAKE_OPEN, close: BUG_WAKE_CLOSE },
    { kind: "plan" as const, open: PLAN_WAKE_OPEN, close: PLAN_WAKE_CLOSE },
  ];
  for (const { kind, open, close } of shapes) {
    if (!text.startsWith(open) || !text.endsWith(close)) continue;
    const title = text.slice(open.length, text.length - close.length);
    if (title !== "") return { kind, title };
  }
  return null;
}

/** The role each operator-filed kind wakes and the wording it wakes it with, keyed by the
 * kind the dashboard posts. */
export const OPERATOR_FILE_KINDS = {
  bug: { role: "bugfix", wakeText: bugWakeText },
  plan: { role: "feature", wakeText: planWakeText },
} as const;

/** The one home of an operator-filed entry's shape — the pairing fileBug and filePlan both
 * perform: stamp the entry, build the `### <title> (<stamp>)` heading, append it under the
 * section through appendEntry (the write door inside the lock), and answer the FiledEntry the
 * confirmation prints — or the write door's refusal sentence. fileBug files
 * under BUGS.md's `## Open` with no body; filePlan under PLANS.md's `## Planned` with the
 * folded body. */
function appendOperatorEntry(
  root: string,
  fileName: string,
  template: string,
  sectionTitle: string,
  title: string,
  body: string,
): OperatorFiling {
  const stamp = operatorStamp();
  const refusal = appendEntry(root, fileName, template, sectionTitle, `### ${title} (${stamp})`, body);
  if (refusal !== undefined) return { refused: refusal };
  return { filed: { file: fileName, title, stamp } };
}

/** Append one tumwater-filed bug under BUGS.md's `## Open` with the heading as given (no operator
 * stamp), for a caller that already holds the primary-worktree lock and commits the file itself
 * (backlog-file-bugs.ts's quarantine filing). A system writer: the write door does not run
 * here — its filing lands whatever the check would say about it. Returns the heading line's
 * title. */
export function appendBugEntryLocked(root: string, title: string, body: string): string {
  const t = collapseWhitespace(title);
  requireBodyStructurallySound(body, "filed");
  const target = backlogTarget("bug");
  appendEntryLocked(root, target.fileName, target.template, target.sectionTitle, `### ${t}`, body, false);
  return t;
}

/** `tumwater bug "<symptom>"`: append one `### <symptom> (reported by the user <date>)`
 * entry to BUGS.md's `## Open`. The symptom is operator prose, so it folds to one line
 * (collapseWhitespace, the questions answer precedent) — a multi-line raw text could carry
 * a `## `/`### ` line and grow a phantom section no reader wrote. An empty symptom fails
 * with the usage line and writes nothing; so does a write-door finding the filing would add
 * (filedOrFail). */
export function fileBug(root: string, rawText: string, usage: string): FiledEntry {
  const symptom = collapseWhitespace(rawText);
  requireEntryTitle("bug", symptom, usage);
  const target = backlogTarget("bug");
  return filedOrFail(appendOperatorEntry(root, target.fileName, target.template, target.sectionTitle, symptom, ""));
}

/** `tumwater plan "<title>" [body...]`: append one `### <title> (reported by the user
 * <date>)` entry to PLANS.md's `## Planned`, with the optional body as the entry text. No
 * goal/approach/acceptance-criteria scaffolding is invented — the feature role's
 * plan-refinement pass fleshes the stub out on pickup. An empty title fails with the usage
 * line and writes nothing; so does a write-door finding the filing would add (filedOrFail). */
export function filePlan(root: string, rawTitle: string, rawBody: string, usage: string): FiledEntry {
  const title = collapseWhitespace(rawTitle);
  requireEntryTitle("plan", title, usage);
  const target = backlogTarget("plan");
  return filedOrFail(
    appendOperatorEntry(root, target.fileName, target.template, target.sectionTitle, title, collapseWhitespace(rawBody)),
  );
}

/** The one home of an exiting backlog cancel — the pairing cancelBug and cancelPlan both
 * perform: resolve the kind's open section (backlogTarget) and remove its nth entry through
 * removeEntry. cancelBug/cancelPlan are the kind-named delegations, the same shape as the
 * kind-taking tryCancelEntry above, so the file/section routing cannot drift between them. */
function cancelEntry(
  root: string,
  kind: "bug" | "plan",
  n: number,
  expectedTitle?: string,
): { file: string; title: string } {
  const { fileName, sectionTitle } = backlogTarget(kind);
  return removeEntry(root, fileName, sectionTitle, n, expectedTitle);
}

/** `tumwater bug --cancel <n>`: remove the nth entry from BUGS.md's `## Open`, as
 * `tumwater backlog` lists it. The returned title is the removed `### ` heading's text.
 * `expectedTitle`, when given, is the heading the caller read — a different heading at the
 * position fails with entryMovedSentence, removing nothing. */
export function cancelBug(root: string, n: number, expectedTitle?: string): { file: string; title: string } {
  return cancelEntry(root, "bug", n, expectedTitle);
}

/** `tumwater plan --cancel <n>`: remove the nth entry from PLANS.md's `## Planned`, as
 * `tumwater backlog` lists it. The returned title is the removed `### ` heading's text. The
 * optional `expectedTitle` guard is cancelBug's. */
export function cancelPlan(root: string, n: number, expectedTitle?: string): { file: string; title: string } {
  return cancelEntry(root, "plan", n, expectedTitle);
}

/** The nth entry as the markdown file `--edit <n> --file` reads back: the stamp-stripped title
 * and the body with its indentation kept (read from the raw lines, not the trimmed
 * BacklogEntry.body), plus the entry's eligibility hold. Read-only. */
export function showEntry(
  root: string,
  kind: "bug" | "plan",
  n: number,
): { position: number; title: string; body: string; hold: EntryHold } {
  const { fileName, sectionTitle } = backlogTarget(kind);
  const { lines, entry } = readEntryLines(root, fileName, sectionTitle, n);
  const meta = headingMetadata(lines, entry.start - 1);
  const title = collapseWhitespace(stripEntryStamp(meta.text.replace(/^### /, "")));
  const body = normalizeEntryBody(lines.slice(meta.next, entry.end).join("\n"));
  const hold = holdAt(root, kind, n);
  return { position: n, title, body, hold };
}
