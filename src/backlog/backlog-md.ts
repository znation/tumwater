import { daysBetween } from "../text/datetime.js";
import { trimLeadingBlankLines, trimTrailingBlankLines } from "../text/text.js";

/** The pure markdown layer of the backlog parsers: fence-aware reading of PLANS.md / BUGS.md /
 * QUESTIONS.md text, with no filesystem access — no function here reads a file: the parsers take
 * the markdown text or a line of it, finishedArchiveOf maps a file's name to its archive row,
 * and fenceTracker builds the shared fence state machine. Split from src/backlog/backlog.ts,
 * which keeps the stat-cached file readers
 * (sectionEntries, the root-based plannedPlans/openBugs/openQuestions family, and the
 * Done/Fixed date scan): consumers who only parse markdown (backlog-question-answer.ts's
 * QUESTIONS.md walks, backlog-write.ts's section appends, backlog-structure.ts's stranding checks)
 * import from here without reaching the file/cache layer, and a caller who parses a string never
 * pays for a stat. Both layers share one fenceTracker state machine, so independent readers can
 * never disagree about what is body content.
 *
 * It also owns the heading stamp-suffix rule (ENTRY_STAMP_META_SOURCE / stripEntryStamp /
 * finishedTitle): pure over one heading's text, so every reader that wants a heading stamp-free —
 * the identity keys in backlog-parts.ts, the index, the writers, the alerts and dashboards — takes
 * it from this layer rather than from the structural gate in backlog-structure.ts, which imports
 * git, runner state and the file cache. */

/** Where each live backlog file's finished entries go (plans/backlog-archive.md): PLANS.md's
 * `## Done` empties into PLANS-DONE.md and BUGS.md's `## Fixed` into BUGS-FIXED.md, each under
 * the same `## ` heading, newest first, so one section parser reads both files. The live file
 * keeps the heading, empty: roles paste a finished entry there, and tumwater moves it into the
 * archive (src/backlog/backlog-archive.ts). */
export const FINISHED_ARCHIVES = [
  { file: "PLANS.md", section: "Done", archive: "PLANS-DONE.md" },
  { file: "BUGS.md", section: "Fixed", archive: "BUGS-FIXED.md" },
] as const;

/** One FINISHED_ARCHIVES row: a live file, its finished section, and its archive file. */
export type FinishedArchive = (typeof FINISHED_ARCHIVES)[number];

/** The archive row for a live backlog file. */
export function finishedArchiveOf(file: FinishedArchive["file"]): FinishedArchive {
  return file === "PLANS.md" ? FINISHED_ARCHIVES[0] : FINISHED_ARCHIVES[1];
}

/** The repo-root backlog markdown files shared by every layer that knows them by name: the
 * tracked files roles edit and readers parse by `## ` section — read by backlog-structure.ts's
 * structural checks, merge/merge-backlog-conflicts.ts's mechanical insert-conflict resolver, and
 * doctor-backlog-plans.ts's duplicate-heading check. One definition, so the three cannot disagree
 * about which files count. The archive files count too: merges insert at their top, and their
 * `## ` heading is as load-bearing as the live files'. */
export const BACKLOG_FILES = new Set([
  "PLANS.md",
  "BUGS.md",
  "QUESTIONS.md",
  ...FINISHED_ARCHIVES.map((a) => a.archive),
]);

/** One backlog entry as parsed from a markdown section: the full `### ` heading text (kept
 * verbatim, including any `(planned …)`/`(reported …)` suffix) plus the entry's body — the
 * trimmed lines between its heading and the next `### `/`## ` line (empty string for a bare
 * heading). The dashboards' list views show titles only; the GUI browse surface renders
 * the full body in place. */
export interface BacklogEntry {
  title: string;
  body: string;
}

/** A per-line CommonMark fenced-code state machine, shared by every line-level parser of
 * backlog markdown. `inside(line)` feeds one line and returns whether it is fence syntax or
 * fenced content — never markdown structure: a fence opens at a ```` ``` ````/`~~~` line (an
 * info string is allowed, except that a backtick fence's info string may not contain a
 * backtick — such a line is paragraph text that opens nothing), closes only at a bare fence
 * line of the same character at least as long, and an unclosed fence runs to EOF. Every reader
 * that classifies backlog lines as markdown structure (section boundaries, entry headings,
 * bullets) must consult this, so two readers can never disagree about what is body content.
 * `open()` reports whether the tracker is inside a fence where the walk stopped — true when a
 * fence ran unclosed to the walk's end, so a caller that walked a bounded region can tell its
 * read is fence-degraded (the region's tail quoted real structure). */
export function fenceTracker(): { inside(line: string): boolean; open(): boolean } {
  // The open fence's marker (null = none): only a matching bare fence line closes it.
  let fence: FenceMarker | null = null;
  return {
    open(): boolean {
      return fence !== null;
    },
    inside(line: string): boolean {
      if (fence === null) {
        fence = fenceOpener(line);
        return fence !== null; // An opener is fence syntax, never structure.
      }
      if (closesFence(line, fence)) fence = null;
      return true; // Inside a fence, every line (its closer too) is fence syntax or content.
    },
  };
}

/** An open fence's marker: its character and run length. */
interface FenceMarker {
  char: string;
  length: number;
}

/** A CommonMark fence line's leading marker run, or null: ```` ``` ```` or `~~~` (three or more)
 * after at most three spaces of indent. */
function fenceMarkerRun(line: string): string | null {
  return /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1] ?? null;
}

/** The fence `line` opens, or null when it opens none — CommonMark's opening rule, shared by
 * fenceTracker and review-verdict.ts's quoted-code stripping. An info string may follow the
 * marker, except that a backtick fence's info string may not contain a backtick: a line like
 * ````md / ## Done / ````` quoted in prose is paragraph text. Taken as an opener, no later bare
 * fence line could close it and the fence would run to EOF, swallowing the rest of the document
 * as fenced content. */
export function fenceOpener(line: string): FenceMarker | null {
  const marker = fenceMarkerRun(line);
  if (!marker) return null;
  const info = line.replace(/^ {0,3}/, "").slice(marker.length);
  if (marker.startsWith("`") && info.includes("`")) return null;
  return { char: marker.charAt(0), length: marker.length };
}

/** Whether `line` closes `fence` — CommonMark's closing rule: a bare fence line (no info
 * string) of the same character, at least as long as the opener. */
export function closesFence(line: string, fence: FenceMarker): boolean {
  const marker = fenceMarkerRun(line);
  return marker !== null && marker.startsWith(fence.char) && marker.length >= fence.length && line.trim() === marker;
}

/** The title of a markdown heading line at `prefix` level — or the empty string when the heading
 * carries no text. The prefix's own length drives the slice (never a hard-coded `3`/`4`), so the
 * two heading levels cannot drift. The single home of the heading-title slice, shared by
 * fencedHeadingTitle (which guards it with the fence tracker) and the readers in sectionTitles,
 * backlog-structure.ts that already know they hold a heading line: planKeysInSection,
 * the stranded-entry and actionable-entry titles, and the in-section boundary compares. */
export function headingTitle(line: string, prefix: "## " | "### "): string {
  return line.slice(prefix.length).trim();
}

/** The trimmed title of `line` when it is a markdown heading line at `prefix` level and not
 * quoted content — null otherwise, including when fenceTracker reports the line inside a fenced
 * code block. The single home of the fence-aware heading guard (`!fenced.inside(line) &&
 * line.startsWith(prefix)` plus headingTitle) that every line-level reader of the backlog
 * docs repeats: sectionLines' section boundaries and parseEntryDetails' entry boundaries here,
 * and backlog-question-answer.ts's walks of QUESTIONS.md (the Open/Answered scan, the `### ` block
 * split, and the Answered section's start); that file's two pure next-`## ` boundary walks
 * go through nextSectionHeading below instead. Readers that walk
 * whole documents collecting heading lines go through fenceAwareHeadingLines instead; callers
 * that only need "is this a heading" pass a tracker and compare the title or test for null. */
export function fencedHeadingTitle(
  line: string,
  fenced: ReturnType<typeof fenceTracker>,
  prefix: "## " | "### ",
): string | null {
  return !fenced.inside(line) && line.startsWith(prefix) ? headingTitle(line, prefix) : null;
}

/** The body lines of the `## <sectionTitle>` section of a markdown document: everything
 * between that heading line and the next `## ` line (or EOF), neither boundary included. A
 * `## ` line inside a fenced code block (entries quote markdown templates and shell traces) is
 * body content, never a boundary. The single home of "where a section starts and ends" — every
 * reader of a `## ` section (backlog entry parsing here, the usage report's Done/Fixed date
 * scan in src/report/report-data.ts, and backlog-structure.ts's strandedPlanEntries) walks its
 * section through this, so independent readers can never disagree about the boundary. */
export function sectionLines(md: string, sectionTitle: string): string[] {
  const lines: string[] = [];
  let inSection = false;
  const fenced = fenceTracker();
  for (const line of md.split("\n")) {
    const title = fencedHeadingTitle(line, fenced, "## ");
    if (title !== null) {
      inSection = title === sectionTitle;
      continue;
    }
    if (inSection) lines.push(line);
  }
  return lines;
}

/** The index of the next `## ` section heading at or after `from`, fence-aware through the
 * caller's `fenced` tracker — or `lines.length` when none follows. The section-end boundary
 * rule as an index, for readers that must cut or splice at the boundary rather than collect
 * its content (backlog-question-answer.ts cuts the Open section at its end and inserts a moved
 * block before Answered's next `## `; sectionSpan below locates a named section's heading and
 * then cuts at this boundary, which is how backlog-write.ts and backlog-archive.ts find a
 * section's end). Shares fencedHeadingTitle's guard with sectionLines, so
 * a boundary found here is the same boundary sectionLines would stop at. */
export function nextSectionHeading(
  lines: readonly string[],
  from: number,
  fenced: ReturnType<typeof fenceTracker>,
): number {
  for (let i = from; i < lines.length; i++) {
    if (fencedHeadingTitle(lines[i] ?? "", fenced, "## ") !== null) return i;
  }
  return lines.length;
}

/** The 0-based span of the first `## <title>` section in `lines`: its heading line, and the
 * index of the next `## ` heading (or `lines.length`). Fence-aware through the shared
 * fencedHeadingTitle guard, so a quoted `## ` line is body text. null when the section is
 * absent. The single home of the section boundary the writers share: backlog-write.ts cuts the
 * section a filed entry is appended to and the finished section a retired entry moves into
 * (`## Done` for a plan, `## Fixed` for a bug), and backlog-archive.ts cuts the live and
 * archive sections it moves entries between. The
 * heading is found with the same guard sectionLines uses, then the end is nextSectionHeading's
 * one boundary walk — so the rule lives in one place rather than being restated here. */
export function sectionSpan(
  lines: readonly string[],
  title: string,
): { heading: number; end: number } | null {
  const fenced = fenceTracker();
  for (let i = 0; i < lines.length; i++) {
    if (fencedHeadingTitle(lines[i] ?? "", fenced, "## ") !== title) continue;
    // The heading line is outside every fence by construction, so the tracker is closed here
    // and the boundary walk can continue from it exactly where it stopped.
    return { heading: i, end: nextSectionHeading(lines, i + 1, fenced) };
  }
  return null;
}

/** A section's real entries for a writer to rebuild the section around: the lines between its
 * heading (index `heading`) and its end (exclusive index `end`), with any `_None yet._`
 * skeleton placeholder dropped — fence-aware, a placeholder quoted inside a fenced block is
 * quoted content, never the marker — and the edge blanks trimmed. The two writers that file an
 * entry into a section share it (backlog-write.ts's section append, backlog-write-retire.ts's
 * retireEntryAt), so neither files an entry above a stale "no entries" placeholder. Readers
 * that classify a section's structure go through sectionLines/sectionBodyLines instead. */
export function sectionEntryLines(
  lines: readonly string[],
  heading: number,
  end: number,
): string[] {
  const fenced = fenceTracker();
  const content = lines
    .slice(heading + 1, end)
    .filter((line) => fenced.inside(line) || line.trim() !== "_None yet._");
  trimLeadingBlankLines(content);
  trimTrailingBlankLines(content);
  return content;
}

/** The body lines of one `## <sectionTitle>` section with fenced content stripped: the
 * sectionLines walk, then a fresh fenceTracker's filter — the shape every reader that
 * classifies a section's lines as markdown structure (entry headings, bullets, dates) walks.
 * Exactly six call sites today: entryDates and entryLags (both below), backlog-structure.ts's
 * strandedPlanEntries, planKeysInSection, and duplicateSectionEntries (the shared walk
 * duplicatePlannedEntries and duplicateOpenBugEntries delegate to), and
 * stage-backlog-checks.ts's placeholderSections. The fresh tracker is in sync with the
 * document here: sectionLines
 * only recognizes a `## ` boundary outside a fence, so the section's heading line is
 * non-fenced and the fence state at the section's first line is closed — a tracker started
 * there sees exactly what a document-wide tracker sees inside the section. Readers that
 * must KEEP fenced lines as body content (parseEntryDetails) do not use this. */
export function sectionBodyLines(md: string, sectionTitle: string): string[] {
  const fenced = fenceTracker();
  return sectionLines(md, sectionTitle).filter((line) => !fenced.inside(line));
}

/** The heading lines of `md` starting with `prefix` (a `"## "` section heading or a `"### "`
 * entry heading), in file order, fence-aware (fenceTracker): a heading line quoted inside a
 * fenced code block is body text, never structure. The single home of the whole-document
 * prefix-heading walk — backlog-structure.ts's sectionTitles ("## ") reads sections through
 * it, and its planKeysInSection ("### ") went through the shared sectionBodyLines walk instead,
 * so their fence handling cannot drift from sectionLines'. Callers slice and trim the prefix
 * themselves. (sectionLines does not use this: its walk must track which section it is inside,
 * not just collect headings; readers inside one section go through sectionLines/sectionBodyLines
 * instead.) */
export function fenceAwareHeadingLines(md: string, prefix: "## " | "### "): string[] {
  const fenced = fenceTracker();
  const lines: string[] = [];
  for (const line of md.split("\n")) {
    if (fenced.inside(line)) continue;
    if (line.startsWith(prefix)) lines.push(line);
  }
  return lines;
}

/** The entries inside one `## <sectionTitle>` section of a markdown document, each with its
 * full body: stops at the next `## ` line (so Done/Fixed entries never leak in), skips
 * non-heading placeholders like `_None yet._` and any prose before the first heading, keeps
 * interior blank lines within a body while trimming leading/trailing ones, and ends an open
 * entry's body at EOF as well as at the next heading. */
/** The `Validation gap` tag of one already-parsed entry body — the first line outside a fence
 * matching `` **Validation gap:** <tag> `` (an optional `- ` bullet before the marker is
 * allowed), the tag lowercased, or `null` when no such line exists. Fence-aware because a
 * `## Fixed` body may quote the bug template (the case BUGS.md's "a fix narrative can land on
 * main without its fix" entry records): a quoted `**Validation gap:**` line inside a fenced
 * block is an example, not this entry's own trace, and must not count. The consumer that owns
 * the closed tag vocabulary (the bugfix role guidance's VALIDATION_GAP_TAGS) validates the
 * returned tag; this reader only records that a trace line exists and what it named. Walked
 * line by line through the module's fenceTracker so this reader can never disagree with
 * sectionLines/parseEntryDetails about what is fenced content. Returns the FIRST such line:
 * a body with two validation-gap lines records the first (the tally counts an entry once). */
export function validationGapTag(body: string): string | null {
  const fenced = fenceTracker();
  const re = /^\s*(?:[-*]\s+)?\*\*Validation gap:\*\*\s*([A-Za-z][A-Za-z-]*)/;
  for (const line of body.split("\n")) {
    if (fenced.inside(line)) continue;
    const m = re.exec(line);
    if (m) return (m[1] as string).toLowerCase();
  }
  return null;
}

/** Every `### ` entry under `sectionTitle`, with its full body text — the read behind the entry
 * listings and the stage and verdict checks that compare one entry across two revisions. A heading
 * inside a fenced block is quoted content, not a boundary, and prose before the first heading is
 * never a body. */
export function parseEntryDetails(md: string, sectionTitle: string): BacklogEntry[] {
  const entries: BacklogEntry[] = [];
  let title: string | null = null; // The open entry's heading (null = no entry open yet).
  let bodyLines: string[] = [];
  const close = (): void => {
    if (title !== null) entries.push({ title, body: bodyLines.join("\n").trim() });
    title = null;
    bodyLines = []; // Prose before the first heading never becomes a body.
  };
  // A `### ` line inside a fenced code block is quoted content, never an entry boundary: an
  // entry quoting a markdown template keeps its whole body instead of splitting into a phantom
  // entry at the quoted heading.
  const fenced = fenceTracker();
  for (const line of sectionLines(md, sectionTitle)) {
    if (fenced.inside(line)) bodyLines.push(line);
    else {
      const heading = fencedHeadingTitle(line, fenced, "### ");
      if (heading !== null) {
        close();
        title = heading;
      } else {
        bodyLines.push(line);
      }
    }
  }
  close(); // An entry at the end of file ends with EOF, not a heading.
  return entries;
}

/** The completion dates ("YYYY-MM-DD") of the entries inside one `## <sectionTitle>` section.
 * An entry starts at a `### ` heading or `- ` bullet line and ends at the next such line; only
 * its METADATA is matched for dates — never its body, so a body's "**Done 2026-…**" recap line
 * (or a prose cross-reference like "(done 2026-…)") cannot double-count. Fenced lines are
 * body content, never entry starts — an entry quoting a markdown template with a
 * `### … (fixed DATE)` heading inside must not count as a completion of its own. Metadata is
 * headingMetadata's join (below). Entries without a parseable date are skipped.
 *
 * A `- ` line needs more than a date to be an entry: the sections also hold body bullets (an
 * entry's repro steps, a plan's task breakdown), and a body bullet that merely mentions a
 * completion — "- same shape as the sibling bug (fixed 2026-09-24)" — is not one. The epitaph shape
 * separates them: an epitaph always closes its line with a parenthetical that records both the
 * completion date and the merge commit ("(planned …, done …; commit abc1234)"), so a bullet counts
 * only when its trailing `(…)` group carries the date AND a `commit` reference; a heading entry
 * keeps the plain metadata match (headings are the primary entry format and always close their
 * metadata parenthetical by convention).
 *
 * The LAST dated match is the completion rule when `first` is false (the default): found-by,
 * decomposition, and sibling mentions precede the completion record, so a sibling's date must
 * not steal the count. `first` selects the FIRST dated match instead — the filing rule the
 * filing read uses, matching the canonical `filingDate` (via firstDate). */
export function entryDates(
  md: string,
  sectionTitle: string,
  dateRe: RegExp,
  first = false,
): string[] {
  const dates: string[] = [];
  const pick = first ? firstDate : lastDate;
  const lines = sectionBodyLines(md, sectionTitle);
  eachEntryStart(lines, ({ isBullet, meta, tail }) => {
    let date: string | null = null;
    if (isBullet) {
      // Epitaph guard (see the doc comment): the date must live in the line's trailing
      // parenthetical beside a commit reference, or the bullet is body text, not an entry.
      // Within the parenthetical the completion is the LAST dated verb, matching the heading
      // branch: a decomposition cross-reference ("decomposed from the sibling bug fixed
      // <date>, fixed <date>") precedes the entry's own completion record.
      const bulletTail = tail ?? "";
      if (/\bcommits?\b/.test(bulletTail)) date = pick(bulletTail, dateRe);
    } else {
      date = pick(meta.text, dateRe);
    }
    if (date) dates.push(date);
  });
  return dates;
}

/** One walk over the entry starts inside a `## ` section's body lines, visiting each `### `
 * heading or `- ` bullet line in order. An entry start is a line that begins `### ` or `- `
 * (any other line is body content, skipped); `meta` is headingMetadata's join of the entry's
 * metadata, `tail` is a bullet's trailing `(…)` parenthetical (null for a heading), and
 * `isBullet` tells which shape it is. Advances past each entry's metadata by
 * headingMetadata.next, so a later entry cannot scan the earlier one's continuation as body.
 * Shared by entryDates and entryLags, whose date readings branch on the same `### `/`- `
 * shape, so the two walks stay in lockstep. */
function eachEntryStart(
  lines: string[],
  visit: (e: { isBullet: boolean; meta: { text: string; next: number }; tail: string | null }) => void,
): void {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.startsWith("### ") && !line.startsWith("- ")) continue;
    const meta = headingMetadata(lines, i);
    const isBullet = line.startsWith("- ");
    visit({ isBullet, meta, tail: isBullet ? trailingParenthetical(line) : null });
    i = meta.next - 1; // The loop's ++ resumes at the first line not consumed as metadata.
  }
}

/** The filing-to-done span of each finished entry inside one `## <sectionTitle>` section,
 * paired with the day it completed on: `{ done, lagDays }` for every entry `entryDates` counts
 * (`### ` headings and `- ` epitaphs whose trailing parenthetical carries a commit
 * reference), an entry's `done` date being its LAST `dateRe` match and `filed` its FIRST
 * `filingRe` match — the same completion/filing rules `entryDates`/`sectionFilingDates`
 * apply (a `- ` epitaph reads both from its trailing parenthetical, exactly as entryDates
 * does), so the report's lag read cannot disagree with the completion and filing reads about
 * which date belongs to the entry. `filingRe` is a parameter so the backlog module's
 * STAMP_DATE_RE keeps its one home; `dateRe` is cloned with the g flag (like lastDate) so
 * matchAll sees every date. An entry with no filing stamp, or a filing later than its
 * completion, contributes nothing. The span is whole calendar days via `daysBetween`. */
export function entryLags(
  md: string,
  sectionTitle: string,
  dateRe: RegExp,
  filingRe: RegExp,
): { done: string; lagDays: number }[] {
  const lags: { done: string; lagDays: number }[] = [];
  const lines = sectionBodyLines(md, sectionTitle);
  eachEntryStart(lines, ({ isBullet, meta, tail }) => {
    let done: string | null = null;
    let filed: string | null = null;
    if (isBullet) {
      // Same epitaph guard as entryDates: the completion must live in the trailing
      // parenthetical beside a commit reference, and the filing read follows the same
      // rule — sectionFilingDates matches the first stamp inside that same parenthetical
      // for a `- ` bullet, so a description-date mention before it must not pair.
      const bulletTail = tail ?? "";
      if (/\bcommits?\b/.test(bulletTail)) {
        done = lastDate(bulletTail, dateRe);
        filed = firstDate(bulletTail, filingRe);
      }
    } else {
      done = lastDate(meta.text, dateRe);
      filed = firstDate(meta.text, filingRe);
    }
    if (done !== null && filed !== null) {
      const lagDays = daysBetween(filed, done);
      if (lagDays >= 0) lags.push({ done, lagDays });
    }
  });
  return lags;
}

/** A `### `/`- ` entry start's METADATA, joined for matching: the start line plus, for `### `
 * headings only, continuation lines up to and including the first line ending in `)` (capped
 * at 3 lines) — wrapped headings carry their date on the second line, while `- ` epitaphs are
 * single-line by construction, so a bullet's own line is its whole metadata (a following prose
 * paragraph is body, never matched). A continuation is joined ONLY when the start line leaves a
 * parenthetical open: a heading that already balances its parens has no wrapped metadata, so the
 * body lines after it — which may themselves end in a stamp-like `(planned …)`/`(reported …)` —
 * are never pulled into the join (BUGS.md 2026-10-09). Joining with a space keeps "done\n2026-…"
 * matchable. Returns the joined text and the index of the first line NOT consumed as metadata,
 * so a walker can resume its scan there. Extracted from entryDates (its only original caller) so
 * the stranded-plan detector (src/backlog/backlog-structure.ts) matches dates against exactly the
 * same joined text instead of growing a second, drifting copy of the join rule. */
export function headingMetadata(lines: string[], start: number): { text: string; next: number } {
  const line = lines[start] ?? "";
  const meta: string[] = [line];
  const j = collectHeadingContinuation(lines, start, meta, headingIsWrapped(line));
  return { text: meta.join(" "), next: j };
}

/** Whether a `### ` heading line opens an unbalanced parenthetical: the only shape whose
 * metadata runs beyond its first line. */
function headingIsWrapped(line: string): boolean {
  // A wrapped heading's first line opens a parenthetical its continuation will close; an
  // unbalanced count is therefore the only shape that has metadata beyond the first line.
  return (line.match(/\(/g) ?? []).length > (line.match(/\)/g) ?? []).length;
}

/** Append a wrapped `### ` heading's continuation lines to `meta`, stopping at the next entry
 * start, the 3-line cap, or a line ending in `)`; returns the first line index not consumed. */
function collectHeadingContinuation(
  lines: string[],
  start: number,
  meta: string[],
  wrapped: boolean,
): number {
  const line = lines[start] ?? "";
  let closed = line.endsWith(")");
  let j = start + 1;
  // Continuation is a heading-only concern (wrapped headings); bullets are single-line.
  while (wrapped && line.startsWith("### ") && meta.length < 3 && j < lines.length && !closed) {
    const next = lines[j] ?? "";
    if (next.startsWith("### ") || next.startsWith("- ")) break; // The entry ends at the next start.
    meta.push(next);
    j++;
    closed = next.endsWith(")");
  }
  return j;
}

/** A `- ` line's or `### ` heading's trailing parenthetical's inner text, nesting-aware: a
 * backward scan from the text's closing ")" to its matching "(" returns the group's FULL inner
 * text, so an epitaph that quotes a parenthetical of its own — "(planned …, done …; commit
 * abc1234 (re-landed after review fix))" — still yields its date-bearing text. The previous
 * flat `\([^()]*\)$` match saw only the innermost group ("" when the line ended in two closes)
 * and silently dropped the epitaph's date from the day report (BUGS.md 2026-09-29). Unbalanced
 * text (no matching open paren) yields "" — the guard then treats the bullet as body text, as
 * before. The one home for this rule: entryDates reads it for `- ` epitaphs; a `### ` heading's
 * prerequisite clause is read across every top-level group by headingParentheticals in
 * backlog-parts.ts, not by this function. */
export function trailingParenthetical(line: string): string {
  if (!line.endsWith(")")) return "";
  let depth = 0;
  for (let i = line.length - 1; i >= 0; i--) {
    const ch = line[i];
    if (ch === ")") depth++;
    else if (ch === "(" && --depth === 0) return line.slice(i + 1, -1);
  }
  return "";
}

/** The text after the outermost "(" still open at the end of `line`, or "" when every group
 * closes: a wrapped `### ` heading's stamp parenthetical continues on the following lines, so
 * the heading line has no closing ")". A ")" at depth 0 is ignored. */
export function openParenthetical(line: string): string {
  let depth = 0;
  let open = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "(") {
      if (depth++ === 0) open = i;
    } else if (ch === ")" && depth > 0) depth--;
  }
  return depth > 0 ? line.slice(open + 1) : "";
}

/** The stamp verbs a backlog heading's trailing `(planned 2026-09-29)`-style parenthetical
 * opens with — the same list the backlog writers stamp and the dashboards parse. One home
 * for the verb list: stripEntryStamp's nesting-aware scan below tests the trailing group's
 * content against it, and ENTRY_STAMP_META_SOURCE carries it into the pattern the dashboard's
 * browser view model compiles for splitTitle, so a new stamp verb reaches both renders
 * from this one list. */
const ENTRY_STAMP_VERBS = "planned|reported|found|refined|asked|posted|filed|opened|done|retired";

/** The stamp-suffix pattern SOURCE the browser twin interpolates, kept as source rather
 * than a RegExp so it (a String.raw template that cannot import runtime code) can compile
 * its own copy from it. Its `[^)]*` content class reads a simple stamp only; the
 * server-side strip is the nesting-aware scan below, which shares this verb list. */
export const ENTRY_STAMP_META_SOURCE = String.raw`\s*\(((?:${ENTRY_STAMP_VERBS})\b[^)]*)\)\s*$`;

/** The strip rule's "opens with a stamp verb" arm: a case-insensitive leading-verb test
 * for a trailing group's content, read through the shared verb list. */
const ENTRY_STAMP_VERB_RE = new RegExp(`^(?:${ENTRY_STAMP_VERBS})\\b`, "i");

/** A heading or title with its trailing `(planned 2026-09-29)`-style stamp suffix removed,
 * whitespace otherwise untouched — the shared span of backlog-index's indexTitle, eligibility's
 * entryKey and seriesPart, and the team alerts, which all read a heading stamp-free. The scan
 * is nesting-aware, the headingParentheticals/openParenthetical walk shape: the last
 * top-level parenthetical group strips when it ends the string modulo trailing whitespace,
 * its content opens with a stamp verb, and no group is left open. A stamp holding a nested
 * closer — a large entry's stamp quoting a group of its own — strips whole, where the flat
 * `[^)]*` pattern left it in the key and keyed date-drifted copies of one title apart (the
 * live-planned-duplicates miss of 2026-12-19). A heading whose trailing group is not a stamp,
 * or whose closers do not balance, keeps its text. */
export function stripEntryStamp(title: string): string {
  let depth = 0;
  let open = -1; // "(" index of the group open at the current depth-0 run
  let content = -1; // inner-text start of that group
  let groupOpen = -1; // "(" index of the last group that closed at depth 0
  let groupContent = -1;
  let groupEnd = -1; // index just past that group's ")"
  for (let i = 0; i < title.length; i++) {
    const ch = title[i];
    if (ch === "(") {
      if (depth === 0) {
        open = i;
        content = i + 1;
      }
      depth++;
    } else if (ch === ")" && depth > 0) {
      depth--;
      if (depth === 0) {
        groupOpen = open;
        groupContent = content;
        groupEnd = i + 1;
      }
    }
  }
  if (depth > 0 || groupEnd === -1) return title; // an open group, or no group at all
  if (title.slice(groupEnd).trim() !== "") return title; // the group does not end the heading
  if (!ENTRY_STAMP_VERB_RE.test(title.slice(groupContent, groupEnd - 1))) return title;
  let cut = groupOpen;
  while (cut > 0 && /\s/.test(title[cut - 1] ?? "")) cut--;
  return title.slice(0, cut);
}

/** The heading of a `## Done`/`## Fixed` entry with its completion stamp removed. Cuts at the
 * first `dateRe` match, drops a parenthetical the cut left open (`(found by … 2026-10-01; `,
 * `(planned …; `), ignores a stray `)` (`… now under ## Fixed); fixed 2026-10-04 …)`), trims
 * trailing separators, drops a trailing run of `)` that close nothing (a hand-transcribed
 * archive record can drift by one), then strips a closed `(planned …)`/`(found …)` stamp
 * suffix. `dateRe` matches nothing in the result. */
export function finishedTitle(title: string, dateRe: RegExp): string {
  const match = dateRe.exec(title);
  let t = match ? title.slice(0, match.index) : title;
  const open: number[] = [];
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "(") open.push(i);
    else if (t[i] === ")" && open.length) open.pop();
  }
  if (open.length) t = t.slice(0, open[0]);
  t = t.replace(/[\s,;:—–-]+$/, "");
  // Drop the trailing run of ")" that close nothing: the balance pass above already
  // ignores depth-0 ")" for truncation, and a hand-transcribed archive record drifts
  // by one — they are punctuation noise, not identity (2026-12-19: a live "…))" heading
  // and its archive "…)" record keyed apart on the one stray paren, and the scan that
  // exists to catch a re-added finished entry passed on the pair).
  let end = t.length;
  while (end > 0 && t[end - 1] === ")") {
    let depth = 0;
    for (let i = 0; i < end - 1; i++) {
      if (t[i] === "(") depth++;
      else if (t[i] === ")" && depth > 0) depth--;
    }
    if (depth > 0) break; // this ")" closed an open group — not stray, so stop.
    end--;
  }
  return stripEntryStamp(t.slice(0, end)).trimEnd();
}

/** A text's LAST `<dateRe>` capture — the completion rule both branches of entryDates share:
 * an entry's completion is its LAST dated verb, not the first, because found-by,
 * decomposition, and sibling mentions ("decomposed from the X bug fixed <date>") all precede
 * the completion record, so first-match let a sibling's date steal the entry's count onto the
 * wrong day (BUGS.md 2026-09-29). Also read by completionDate (backlog.ts) for the finished-entry
 * listings. dateRe is cloned with the g flag so matchAll sees every
 * date; a text with no date yields null. */
export function lastDate(text: string, dateRe: RegExp): string | null {
  const global = new RegExp(dateRe.source, dateRe.flags.includes("g") ? dateRe.flags : `${dateRe.flags}g`);
  const all = [...text.matchAll(global)];
  return all[all.length - 1]?.[1] ?? null;
}

/** A text's FIRST `<dateRe>` capture — the filing rule, the mirror of lastDate: an entry's
 * filing month is its FIRST stamp verb, because a later re-filing or a cross-reference
 * ("found by bugfix <date>; found by doctor <date>") records a later date that must not move
 * the filing onto a later day. This is the same first-match the canonical `filingDate`
 * (backlog.ts) applies to a heading line, so the filing read and `plan|bug --list`'s age agree
 * about when an entry opened. dateRe is cloned with the g flag so matchAll sees every date; a
 * text with no date yields null. Exported so the heading stamp parsers that apply the same
 * filing rule to a single title line — `filingDate` (backlog.ts) and `questionFilingDate`
 * (backlog-question-answer.ts) — share the one first-match mechanism instead of re-stating it;
 * entryDates selects it with `first`, so the walker stays single-homed like lastDate's
 * completion rule. */
export function firstDate(text: string, dateRe: RegExp): string | null {
  const global = new RegExp(dateRe.source, dateRe.flags.includes("g") ? dateRe.flags : `${dateRe.flags}g`);
  const match = global.exec(text);
  return match?.[1] ?? null;
}
