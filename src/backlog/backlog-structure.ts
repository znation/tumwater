import path from "node:path";
import { increment } from "../collections.js";
import { readRegularTextOrEmpty } from "../files/files.js";
import { cachedTextByStat, type StatKeyedValue } from "../files/stat-cache.js";
import {
  BACKLOG_FILES,
  FINISHED_ARCHIVES,
  fenceTracker,
  headingMetadata,
  parseEntryDetails,
  sectionBodyLines,
  fenceAwareHeadingLines,
  headingTitle,
} from "./backlog-md.js";
import { changeBaseRev, fileContentAt } from "../git/git.js";
import { allLiveClaims } from "../runner/runner-state-load.js";
import { NEEDS_REVIEW_PREFIX } from "../roles/role-guidance.js";
import { entryKey, partKey, seriesPart } from "./backlog-parts.js";
import { plural } from "../text/phrases.js";
import { collapseWhitespace, truncate } from "../text/text.js";

/** The archive files of PLANS.md and BUGS.md (FINISHED_ARCHIVES). */
const PLANS_ARCHIVE = FINISHED_ARCHIVES[0].archive;
const BUGS_ARCHIVE = FINISHED_ARCHIVES[1].archive;

/** The `## ` section titles each backlog file is allowed to carry, keyed by file name. A `## `
 * title outside its file's list is an unknown heading — quoted in no reader's section, so every
 * entry under it would be invisible. backlogStructureReason treats known sections as load-bearing
 * (dropping one is rejected) but unknown ones as mistakes: ADDING one stays a legitimate project
 * extension (this repo grew `## Verified`; a doc-only stack can grow `## Notes`), while DROPPING
 * one is allowed — demoting a misplaced `## ` heading to `### ` under a known section is how such
 * a heading is repaired (BUGS.md 2026-10-23). BUGS.md's Verified section is a real section this
 * repo grew beyond its template; the archive and questions files keep the one section their
 * template seeds. */
const KNOWN_SECTIONS: Readonly<Record<string, readonly string[]>> = {
  "PLANS.md": ["Planned", "Done"],
  "PLANS-DONE.md": ["Done"],
  "BUGS.md": ["Open", "Fixed", "Verified"],
  "BUGS-FIXED.md": ["Fixed"],
  "QUESTIONS.md": ["Open", "Answered"],
};

/** Deterministic structural checks on the backlog markdown (PLANS.md, BUGS.md, QUESTIONS.md) — the
 * same files roles edit and readers parse, but read here for states no reader wants: an entry filed
 * under the wrong `## ` section. This module holds PLANS.md's stranding rules (plans:
 * "Stranded-plan detection", part 3/4): a `(planned …)` heading sitting under `## Done` never
 * entered a reader's section, and a `done`-dated heading still sitting under `## Planned` invites
 * re-implementation. It also holds the gate-side companion (part 4/4): a change that ADDS a new
 * plan directly under `## Done` is rejected before it can merge. Detection is pure markdown reading
 * — no pi, no git — so the clean role's run prompt, `tumwater doctor`, and every merge check can
 * all afford it every time. */

/** A `### ` heading the detector found filed under the wrong `## ` section of PLANS.md:
 * `title` is the full heading text (verbatim, dates and all), `section` the section it sits
 * in now — which tells the repairer where it does NOT belong, since a heading's own dates
 * say where it does. */
export interface StrandedPlanEntry {
  title: string;
  section: "Planned" | "Done";
  /** The file it sits in, when a reader scanned more than PLANS.md: PLANS-DONE.md's `## Done`
   * can hold one too (strandedPlanEntriesFor). */
  file?: string;
}

/** A heading's parenthetical dates: `(planned YYYY-MM-DD` opens a plan entry; `done
 * YYYY-MM-DD` records its completion. Matched against the JOINED heading metadata
 * (headingMetadata), never the bare first line — many headings wrap their dates onto a
 * second line (`(planned 2026-09-02, done` / `2026-09-03)`). */
const PLANNED_DATE = /\(planned \d{4}-\d{2}-\d{2}/;
const DONE_DATE = /\bdone \d{4}-\d{2}-\d{2}/;
/** The entry's OWN completion stamp: a `done YYYY-MM-DD` introduced by a structural delimiter
 * (`— done`, `; done`, or `…, done …`) that is the entry's LAST clause — i.e. followed only by an
 * optional role phrase and a closing paren, never by a continuing clause. Anchoring on that tail
 * distinguishes it from a `done DATE` that merely cites ANOTHER plan mid-parenthetical
 * ("…PLANS-DONE.md, done 2026-10-28, so …"), which is followed by another clause and is therefore
 * never the entry's own completion, so a live `## Planned` entry carrying such a citation is not
 * stranded-done. */
const COMPLETION_STAMP = /[—,;]\s*done \d{4}-\d{2}-\d{2}[^,]*$/;
/** A retired stamp: `retired YYYY-MM-DD` delimiter-introduced exactly like COMPLETION_STAMP (plans,
 * "No duplicate plans" part 1/6). A `## Done` entry carrying it was closed without being built,
 * so it is finished and not stranded; a `## Planned` entry carrying it was retired and never
 * moved, so it is stranded. The same delimiter rule keeps a prose mention ("the retired
 * 2026-10-30 entry") from matching. */
const RETIRED_STAMP = /[—,(;]\s*\bretired \d{4}-\d{2}-\d{2}/;

/** The `### ` headings of `md`'s PLANS.md that sit under the wrong section, in file order:
 * (a) entries under `## Done` whose heading carries a `(planned YYYY-MM-DD…)` parenthetical
 * but no `done YYYY-MM-DD` — written as plans, never stamped done, and invisible to every
 * Planned reader (`plannedPlanEntries` reads only `## Planned`); and (b) entries under
 * `## Planned` whose heading already carries `done YYYY-MM-DD` — finished and never moved,
 * so the feature role may implement them again. Fence-aware through backlog-md.ts's shared
 * machinery: a `### `/`## ` line inside a fenced code block is quoted content, not structure,
 * and heading dates are matched against the same joined metadata entryDates matches against.
 * BUGS.md and QUESTIONS.md are deliberately out of scope — their Fixed-section headings do
 * not all carry a date suffix, so the same rule would misfire there. */
export function strandedPlanEntries(md: string): StrandedPlanEntry[] {
  const stranded: StrandedPlanEntry[] = [];
  // Each `## ` section's body is read through backlog-md.ts's sectionBodyLines — which walks
  // sectionLines, the single home of "where a section starts and ends", shared with
  // entryDates' readers — so this scanner and the entry readers can never disagree about the
  // boundary. Walking the section titles in file order (each occurrence once) keeps the output
  // in document order, the same order the whole-document walk it replaced produced.
  for (const section of sectionTitles(md)) {
    if (section !== "Planned" && section !== "Done") continue;
    // The shared sectionBodyLines walk (backlog-md.ts) drops fenced lines, matching
    // entryDates': a fenced `### ` line is quoted content, never an entry.
    const lines = sectionBodyLines(md, section);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? "";
      if (!line.startsWith("### ")) continue;
      const { text } = headingMetadata(lines, i);
      // A `## Done` entry is stranded when it carries the `(planned …)` opener but no done
      // stamp of its own. An entry still under `## Planned` is stranded only when its heading
      // carries its OWN completion stamp: COMPLETION_STAMP is anchored to the trailing clause, so
      // a `done YYYY-MM-DD` that merely cites ANOTHER plan inside the parenthetical ("…
      // PLANS-DONE.md, done 2026-10-28, so …") is followed by a continuing clause and is never
      // the entry's completion, so a live entry carrying such a citation is not stranded-done.
      // RETIRED_STAMP stays a whole-text test: a retired stamp is a close-without-building state
      // the entry wrote itself (never a citation of another plan), so mid-parenthetical it is the
      // entry's own and still strands it.
      const misplaced = section === "Done"
        ? PLANNED_DATE.test(text) && !DONE_DATE.test(text) && !RETIRED_STAMP.test(text)
        : COMPLETION_STAMP.test(text) || RETIRED_STAMP.test(text);
      if (misplaced)
        stranded.push({ title: headingTitle(line, "### "), section });
    }
  }
  return stranded;
}

/** A `### ` heading's comparison key: the heading text before its first ` (`, whitespace-
 * normalized (text.ts's collapseWhitespace — the one home for this, shared with
 * normalizeFixedHeading's BUGS.md counterpart below), so an entry that moved between
 * sections with its dates intact keys equal on both sides of a diff. */
function planHeadingKey(title: string): string {
  const cut = title.indexOf(" (");
  return collapseWhitespace(cut === -1 ? title : title.slice(0, cut));
}

/** The comparison keys of the `### ` headings `md` carries under its `## <section>` section,
 * fence-aware through the shared sectionBodyLines walk. The base-side exemption for the
 * new-plan-under-Done rule: only a key the base already carried UNDER DONE exempts the head's
 * entry — a base-live key carried under `## Planned` (or nowhere) demoted to `## Done` without
 * its stamp is the misfiling the rule exists to reject (BUGS.md 2026-12-13). */
function planKeysInSection(md: string, section: string): Set<string> {
  const keys = new Set<string>();
  for (const line of sectionBodyLines(md, section)) {
    if (line.startsWith("### ")) keys.add(planHeadingKey(headingTitle(line, "### ")));
  }
  return keys;
}

/** The `## ` section titles of `md`, in file order, fence-aware (backlog-md.ts's shared tracker:
 * a `## Done` quoted inside a fenced code block is body text, not structure). */
function sectionTitles(md: string): string[] {
  return fenceAwareHeadingLines(md, "## ").map((line) => headingTitle(line, "## "));
}

/** How many times each `## ` title appears in `md` — the tally `duplicateHeadings` reports
 * repeats from and `backlogStructureReason` compares head against base for both backlog
 * files, so the three sites count sections through one helper and cannot drift apart. */
function sectionTitleCounts(md: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const title of sectionTitles(md)) increment(counts, title);
  return counts;
}

/** The `## ` titles of `md` that appear more than once, in first-appearance order — the
 * duplicate-heading signal `checkBacklogHeadings` reports for main and `backlogStructureReason`
 * checks on a tree being merged. */
export function duplicateHeadings(md: string): string[] {
  return [...sectionTitleCounts(md)].filter(([, n]) => n > 1).map(([title]) => title);
}

/** The `### ` headings `head` adds that `base` already carries, as extra copies: for each
 * heading (whitespace-collapsed, every `## ` section, fence-aware) present in `base` and more
 * often in `head`, one entry per added copy, in the head's first-appearance order. The archive
 * files' re-pasted-history signal: on 2026-10-19 a conflict hand-back re-pasted 383 + 310 archived
 * entries, and the commit-time sweep prepended them to PLANS-DONE.md and BUGS-FIXED.md again. A
 * heading the base already duplicates never counts unless the head adds yet another copy. */
export function readdedHeadings(base: string, head: string): string[] {
  const count = (md: string): Map<string, { n: number; title: string }> => {
    const out = new Map<string, { n: number; title: string }>();
    for (const line of fenceAwareHeadingLines(md, "### ")) {
      const title = headingTitle(line, "### ");
      const key = collapseWhitespace(title);
      const seen = out.get(key);
      if (seen) seen.n++;
      else out.set(key, { n: 1, title });
    }
    return out;
  };
  const baseCounts = count(base);
  const readded: string[] = [];
  for (const [key, { n, title }] of count(head)) {
    const had = baseCounts.get(key)?.n ?? 0;
    if (had > 0 && n > had) for (let i = had; i < n; i++) readded.push(title);
  }
  return readded;
}

/** The `## Fixed` entry headings whose body holds more than one `**Symptom:**` or
 * `**Fix:**` block — the shape a record with no `### ` heading leaves when parseEntryDetails
 * absorbs it into the entry above (an entry opens only at a `### ` line, so the headingless
 * record becomes body text). A legitimate Fixed body holds exactly one Symptom/Fix pair; a
 * second block is a record merged in from a lost heading, where no section reader lists it and
 * the false-fix guard's symbol check reads it as part of its neighbor. Fenced lines are
 * quoted content, never blocks, through backlog-md.ts's shared fenceTracker (an entry may
 * quote a template carrying both markers). */
export function doubleBlockFixedEntries(md: string): string[] {
  const found: string[] = [];
  for (const entry of parseEntryDetails(md, "Fixed")) {
    const fenced = fenceTracker();
    let symptom = 0;
    let fix = 0;
    for (const line of entry.body.split("\n")) {
      if (fenced.inside(line)) continue;
      if (line.startsWith("**Symptom:**")) symptom++;
      else if (line.startsWith("**Fix:**")) fix++;
    }
    if (symptom > 1 || fix > 1) found.push(entry.title);
  }
  return found;
}

/** The duplicate-heading rule (a): the first `## ` title `head` carries more of than `base` did,
 * or undefined when none. A base that already carries a duplicate never blocks unrelated edits —
 * this fires only when the head's count EXCEEDS the base's, so a change that removes a duplicate
 * always passes. */
function duplicateSectionReason(
  file: string,
  headCounts: Map<string, number>,
  baseCounts: Map<string, number>,
): string | undefined {
  for (const [title, count] of headCounts)
    if (count > 1 && count > (baseCounts.get(title) ?? 0))
      return (
        `${file} adds another "## ${title}" heading — readers take the first section of a ` +
        `name, so anything under the duplicate is invisible; keep one "## ${title}" per file`
      );
  return undefined;
}

/** The spliced-section rule: a newly added `## ` heading whose title starts with one of this
 * file's known section names but is not exactly that name (e.g. a splice or a truncated heading
 * edit leaves `## Planned`), and bugfix…`), which no reader treats as the known section —
 * every entry under it is invisible while the heading still reads like one. A title the base
 * already carried passes (the rule fires only on a newly added title, matching the
 * duplicate-heading rule); a genuinely new name (a project-grown `## Notes`) passes untouched. */
function splicedSectionReason(
  file: string,
  headCounts: Map<string, number>,
  baseCounts: Map<string, number>,
): string | undefined {
  const known = KNOWN_SECTIONS[file] ?? [];
  for (const title of headCounts.keys()) {
    if (baseCounts.has(title)) continue;
    for (const name of known) {
      if (title.startsWith(name) && title !== name)
        return (
          `${file} adds the "## ${title}" heading — it starts with the known section "${name}" but is not that section, so entries under it are invisible to every section reader; restore the line to prose or give the heading a title of its own`
        );
    }
  }
  return undefined;
}

/** The dropped-known-section rule (b): the first `## ` title the base carried but `head` dropped,
 * restricted to this file's KNOWN_SECTIONS, or undefined when none. A `## ` title that is not one
 * of this file's known sections is not load-bearing: ADDING one is a legitimate project extension
 * (this repo grew `## Verified`, a doc-only stack can grow `## Notes`), so a new one passes — but
 * DROPPING one is the repair for a misplaced heading, so this rule guards only known sections and
 * leaves an unknown one free to be demoted to `### ` under a known section (BUGS.md 2026-10-23). */
function droppedSectionReason(
  file: string,
  headCounts: Map<string, number>,
  baseCounts: Map<string, number>,
): string | undefined {
  // A `## ` title that is not one of this file's known sections (KNOWN_SECTIONS) is not
  // load-bearing: ADDING one is a legitimate project extension (this repo grew `## Verified`,
  // a doc-only stack can grow `## Notes`), so a new one passes — but DROPPING one is the repair
  // for a misplaced heading, so rule (b) guards only known sections and leaves an unknown one
  // free to be demoted to `### ` under a known section (BUGS.md 2026-10-23).
  const known = KNOWN_SECTIONS[file] ?? [];
  for (const title of baseCounts.keys())
    if (!headCounts.has(title) && known.includes(title))
      return (
        `${file} drops the "## ${title}" section the base had — entries filed under it would ` +
        `be invisible to every section reader; restore "## ${title}"`
      );
  return undefined;
}

/** The re-added-archive-heading rule: for PLANS.md's and BUGS.md's archives only, rejects a head
 * that adds a copy of a `### ` heading the base archive already carries (readdedHeadings) —
 * finished history pasted back, never a new finished entry — or undefined for every other file.
 * An archive only grows by new headings: a copy of one the base archive already carries is
 * finished history pasted back (readdedHeadings), never a new finished entry.
 */
function readdedHeadingReason(
  file: string,
  base: string,
  head: string,
): string | undefined {
  if (file === PLANS_ARCHIVE || file === BUGS_ARCHIVE) {
    const readded = readdedHeadings(base, head);
    if (readded.length > 0)
      return (
        `${file} adds ${plural(readded.length, '"### " heading', '"### " headings')} it already carries ` +
        `(first: "${truncate(readded[0]!, 160)}") — the archive holds each finished entry once, so the ` +
        `copies duplicate its history; remove them, and edit an archived entry in place instead`
      );
  }
  return undefined;
}

/** The misplaced-plan rule (part 4/4), for PLANS.md and its archive only, else undefined: rejects
 * a head that ADDS a `### ` entry directly under `## Done` whose joined heading metadata carries
 * `(planned YYYY-MM-DD` but no `done YYYY-MM-DD`, and whose key the base's PLANS.md and archive
 * never carried under `## Done` — a plan filed into the wrong section. strandedPlanEntries
 * already does the fence-aware, joined-metadata reading the first two conditions need; the base's
 * Done-section key set — over both files, since tumwater moves a finished plan from one to the
 * other (plans/backlog-archive.md) — supplies the third. Judged against the merge-base (the same
 * base the heading rules use): a legitimate Planned → Done move stamps the entry done or retired
 * and is never flagged, an unstamped demotion of an entry the base carried under `## Planned` is
 * rejected, and a pre-existing stranded entry (whose key the base already carried under Done) never
 * blocks unrelated merges. */
async function misplacedPlanReason(
  file: string,
  wt: string,
  baseRev: string,
  base: string,
  head: string,
): Promise<string | undefined> {
  // Part 4/4's rule, PLANS.md and its archive (see this function's doc comment): a NEW plan
  // filed directly under ## Done with no done date. strandedPlanEntries already does the
  // fence-aware, joined-metadata reading the first two conditions need; the base's Done-section
  // key set — over both files, since tumwater moves a finished plan from one to the other
  // (plans/backlog-archive.md) — supplies the third.
  if (file === "PLANS.md" || file === PLANS_ARCHIVE) {
    const baseDoneKeys = new Set([
      ...planKeysInSection(file === "PLANS.md" ? base : await fileContentAt(wt, baseRev, "PLANS.md"), "Done"),
      ...(file === PLANS_ARCHIVE
        ? planKeysInSection(base, "Done")
        : planKeysInSection(await fileContentAt(wt, baseRev, PLANS_ARCHIVE), "Done")),
    ]);
    const newcomer = strandedPlanEntries(head).find(
      (e) => e.section === "Done" && !baseDoneKeys.has(planHeadingKey(e.title)),
    );
    if (newcomer)
      // The fault and its fix differ by file: in PLANS.md a NEW plan (the base never carried
      // it in any section) was pasted under ## Done unfinished and belongs under ## Planned;
      // in the archive the same heading is a finished plan the commit-time sweep already moved
      // here, whose only fault is a missing `done YYYY-MM-DD` token — telling its author to
      // "file it under ## Planned" is the opposite of the fix and wastes a revision.
      return file === PLANS_ARCHIVE
        ? `${file} files "${newcomer.title}" directly under "## Done" with no done date — the ` +
          `entry is finished and archived, so the only fix is to add \`done YYYY-MM-DD\` to its ` +
          `"### " heading; do not move it back under "## Planned"`
        : `${file} files "${newcomer.title}" directly under "## Done" with no done date — a plan ` +
          `written into the done section is invisible to every Planned reader; file it under ` +
          `"## Planned" instead`;
  }
  return undefined;
}

/** The hidden-fixed-record rule, for BUGS.md and its archive only, else undefined: rejects a head
 * whose multi-block `## Fixed` entries (doubleBlockFixedEntries) the base did not carry — a new
 * headingless record merged into a neighbor's body — or undefined when none. A new headingless
 * record cannot hide in a Fixed entry's body: reject a head whose multi-block entries the base did
 * not carry (an existing one never blocks unrelated edits, matching the heading-set rules above).
 * The Fix paragraph is the guard's unit, so a merged second block would otherwise sit inside the
 * neighbor it was symbol-checked against. BUGS-FIXED.md holds the same entries once archived.
 */
function hiddenFixedRecordReason(
  file: string,
  base: string,
  head: string,
): string | undefined {
  // A new headingless record cannot hide in a Fixed entry's body: reject a head whose
  // multi-block entries the base did not carry (an existing one never blocks unrelated
  // edits, matching the heading-set rules above). The Fix paragraph is the guard's unit, so
  // a merged second block would otherwise sit inside the neighbor it was symbol-checked
  // against. BUGS-FIXED.md holds the same entries once archived.
  if (file === "BUGS.md" || file === BUGS_ARCHIVE) {
    const baseTitles = new Set(doubleBlockFixedEntries(base));
    const newcomer = doubleBlockFixedEntries(head).find((title) => !baseTitles.has(title));
    if (newcomer)
      return (
        `${file}'s Fixed entry "${newcomer}" holds more than one **Symptom:**/**Fix:** block — ` +
        `a record with no "### " heading has merged into it, so the hidden record is invisible ` +
        `to every section reader; give it its own "### " heading`
      );
  }
  return undefined;
}

/** The first structural fault a diff merging into `mainBranch` leaves in a backlog file, or
 * undefined when none: for each touched backlog file it compares the `## ` heading set of the tree
 * being merged (`wt`) against the diff's merge-base — the same base falseFixReason measures
 * against, so a stacked batch is judged change by change — and rejects when (a) the head carries
 * MORE of a title than the base carried (a duplicate `## Done` added, or a second one where the
 * base had none), or (b) a title present on the base is gone from the head (a whole section
 * dropped). Dropping is judged against the file's KNOWN_SECTIONS — PLANS.md Planned and Done,
 * its archive Done, BUGS.md Open, Fixed and Verified, its archive Fixed, QUESTIONS.md Open and
 * Answered: an unknown `## ` heading (a misplaced one) is free to be dropped — demoting it to
 * `### ` under a known section is the repair (BUGS.md 2026-10-23) — while dropping a known
 * section stays rejected. ADDING a `## ` heading is still a legitimate project extension (this
 * repo's `## Verified`, a doc-only stack's `## Notes`), so the rule stays about heading sets, not
 * section names — one exception: a heading that starts with a known section name but is not
 * that section (a splice) is rejected like a duplicate. A base that already carries a
 * duplicate never blocks unrelated edits — rule (a)
 * fires only when the head's count EXCEEDS the base's, so a change that removes a duplicate always
 * passes. For PLANS.md there is a third rule (part 4/4): a head that ADDS a `### ` entry directly
 * under `## Done` whose joined heading metadata carries `(planned YYYY-MM-DD` but no `done
 * YYYY-MM-DD`, and whose key the base's PLANS.md never carried under `## Done`, is a plan filed
 * into the wrong section — rejected with a reason naming the entry and the one-line fix. Judged
 * against the merge-base (the same base the heading rules use), so a stamped Planned → Done move
 * passes, an unstamped demotion of an entry the base carried under `## Planned` is rejected, a
 * stacked batch is measured change by change, and a pre-existing stranded entry (whose key the
 * base already carried under Done) never blocks unrelated merges — the clean role's repair
 * (part 3/4) owns those. BUGS.md has one more: a head `## Fixed` entry that holds more than one
 * `**Symptom:**` or `**Fix:**` block (doubleBlockFixedEntries) absorbed a headingless record into
 * its body; a base body that already had the shape is never re-flagged, so only a newly merged
 * record is rejected (BUGS.md 2026-10-08). The archive files (PLANS-DONE.md, BUGS-FIXED.md) have
 * one more: a head that adds a copy of a `### ` heading the base archive already carries
 * (readdedHeadings) is pasting finished history back, rejected with the count and the first
 * heading. Detection is deterministic markdown reading — no pi — so
 * the main watch can afford it on every new tip (plans: "Backlog structure check", part 2/4). */
export async function backlogStructureReason(
  wt: string,
  mainBranch: string,
  files: string[],
): Promise<string | undefined> {
  const touched = files.filter((f) => BACKLOG_FILES.has(f));
  if (touched.length === 0) return undefined;
  const baseRev = await changeBaseRev(wt, mainBranch);
  for (const file of touched) {
    // A deleted or symlinked file reads as empty (readRegularTextOrEmpty never follows a
    // symlink out of the worktree — the same lstat policy the backlog-conflict resolver and
    // the false-fix guard pin, INV-G3): a deleted BUGS.md reads as every heading gone (rule
    // (b)), and a hostile symlink cannot pull an outside file's headings into this verdict.
    const head = readRegularTextOrEmpty(path.join(wt, file));
    const base = await fileContentAt(wt, baseRev, file);
    const headCounts = sectionTitleCounts(head);
    const baseCounts = sectionTitleCounts(base);
    const reason =
      duplicateSectionReason(file, headCounts, baseCounts) ??
      splicedSectionReason(file, headCounts, baseCounts) ??
      droppedSectionReason(file, headCounts, baseCounts) ??
      readdedHeadingReason(file, base, head) ??
      (await misplacedPlanReason(file, wt, baseRev, base, head)) ??
      hiddenFixedRecordReason(file, base, head);
    if (reason !== undefined) return reason;
  }
  return undefined;
}

/** One group of duplicate backlog entries (plans, "No duplicate plans", part 4/6): two or
 * more entries — PLANS.md `## Planned` or BUGS.md `## Open` — that share an entry key
 * (entryKey) or a series part label (seriesPart → partKey). `titles` is each copy's full
 * heading text, in file order — the first copy is the file-order survivor the owning role
 * keeps. The group is found by reading the markdown alone (no pi, no git): exact keys and
 * part labels only, so a drifted wording that shares neither is not grouped (the design's
 * "Not in this plan" — that one reaches the plan role through feature's hand-back, part 6/6). */
interface DuplicateGroup {
  /** What unites the copies: the shared entry key or series part label. */
  key: string;
  /** The group's heading texts, in file order (first = the file-order survivor). */
  titles: string[];
}

/** The duplicate `## Planned` groups of PLANS.md markdown `md`, in first-appearance order, or []
 * when none: two or more `## Planned` entries sharing an entryKey, or a series part label
 * (seriesPart → partKey). The 11-03/04 incident's shape — two plan runs splitting the same
 * too-large entry while the first split was unmerged — lands pairs like
 * `### S, part 4m/3: X (…)` and `### S, part 4m/3: Y (…)` (same part label, different
 * headings) or `### Z (planned …)` twice with different stamps (same key). The `## Planned`
 * body is read through sectionBodyLines, the same fence-aware walk the section readers use, so
 * a `### ` line quoted inside a fenced code block is body text, never an entry. The plan role
 * retires the extra copy (its charter names the rule); this function only finds the group. */
export function duplicatePlannedEntries(md: string): DuplicateGroup[] {
  return duplicateSectionEntries(md, "Planned");
}

/** The duplicate-entry groups of backlog section `section` ("Planned" or "Open"), in
 * first-appearance order, or [] when none: two or more `### ` entries sharing an entryKey,
 * or a series part label (seriesPart → partKey). The one walk the three finders share —
 * duplicatePlannedEntries, duplicateOpenBugEntries and duplicateOpenQuestions — the section
 * name is their only difference. The body is read through sectionBodyLines, the same
 * fence-aware walk the section readers use, so a `### ` line quoted inside a fenced code
 * block is body text, never an entry. */
function duplicateSectionEntries(md: string, section: string): DuplicateGroup[] {
  const lines = sectionBodyLines(md, section);
  const groups = new Map<string, DuplicateGroup>();
  const out: DuplicateGroup[] = []; // in the order each group is first seen
  const push = (key: string, title: string): void => {
    let g = groups.get(key);
    if (g === undefined) {
      g = { key, titles: [] };
      groups.set(key, g);
      out.push(g);
    }
    g.titles.push(title);
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.startsWith("### ")) continue;
    // The identity reads the heading line alone (entryKey and seriesPart both stamp-free it);
    // a wrapped heading's continuation holds no identity of its own.
    const title = headingTitle(line, "### ");
    // Two independent identity spaces: the entry key (stamp removed, collapsed, lowercased)
    // and, for a series title, the part label. A pair sharing EITHER is a duplicate group;
    // one entry can therefore open two groups (a same-key pair where one copy also renamed
    // the other's part label) — each group retires its own extra copies.
    push(entryKey(title), title);
    const part = seriesPart(title);
    if (part !== null) push(partKey(part.series, part.part), title);
  }
  return out.filter((g) => g.titles.length > 1);
}

/** The duplicate `## Open` groups of BUGS.md markdown `md`, in first-appearance order, or []
 * when none: two or more open bugs sharing an entryKey, or a series part label
 * (seriesPart → partKey). The bugs-side twin of duplicatePlannedEntries — both share the
 * duplicateSectionEntries walk (the section name is their only difference) — so a
 * byte-identical re-add, a re-add under a drifted stamp, and two copies sharing one
 * bug-series part label under different titles all group, and a `### ` line quoted inside
 * a fenced block stays body text. The identity functions are
 * file-agnostic (entryKey, seriesPart and partKey read the heading line alone), and the claim
 * allocator walks `## Open` through the same walk, so this is the family's identity applied to
 * the bugs section, not a new identity. The live-bug-duplicates scan reads the live tree
 * through this function; the bugfix role retires the extra copy; this function only finds it. */
export function duplicateOpenBugEntries(md: string): DuplicateGroup[] {
  return duplicateSectionEntries(md, "Open");
}

/** The duplicate `## Open` groups of QUESTIONS.md markdown `md`, in first-appearance order,
 * or [] when none: two or more open questions sharing an entryKey, or a series part label
 * (seriesPart → partKey). The questions-side twin of duplicateOpenBugEntries — both share
 * the duplicateSectionEntries walk (the section name is their only difference) — so a
 * re-asked fork under a drifted asked-by stamp groups: the stamp regex in src/backlog/
 * backlog-md.ts names "asked", so stripEntryStamp removes the trailing "(asked by …)"
 * before entryKey reads the title, and a re-add under a drifted asker or date folds. The
 * identity functions are file-agnostic, so the questions section joins with no new identity.
 * The live-questions-duplicates scan reads the live tree through this function; the author
 * who posted the extra copy retires it; this function only finds it. */
export function duplicateOpenQuestions(md: string): DuplicateGroup[] {
  return duplicateSectionEntries(md, "Open");
}

/** Per-file cache of PLANS.md's duplicate `## Planned` groups (duplicatePlannedEntriesFor). */
const duplicatePlannedCache = new Map<string, StatKeyedValue<DuplicateGroup[]>>();

/** `duplicatePlannedEntries` for the primary checkout's PLANS.md, stat-cached like
 * strandedPlanEntriesFor: the plan role asks for it every run and the file is otherwise
 * unchanged between plan runs. A missing or unreadable file reads as no groups. The result is
 * copied out, so each caller owns its data. */
function duplicatePlannedEntriesFor(root: string): DuplicateGroup[] {
  const full = path.join(root, "PLANS.md");
  return (
    cachedTextByStat(
      duplicatePlannedCache,
      full,
      full,
      (md) => duplicatePlannedEntries(md),
      (groups) => groups.slice(), // A copy: callers may treat the result as their own.
    ) ?? []
  );
}

/** The plan role's `<duplicate-plans>` prompt block for the primary checkout at `root`: each
 * duplicate group's titles in file order, with `[claimed by <runner>]` after a title another
 * runner has claimed (allLiveClaims, keyed by entryKey — the same key the index block's
 * in-flight marks use). Undefined when there are no duplicates, so the plan prompt is
 * byte-identical in the common case. The task wording lives in the plan charter
 * (src/roles/role-catalog.ts); the block carries only the evidence, like the clean role's
 * <backlog-structure> block. */
export function renderDuplicatePlansBlock(root: string): string | undefined {
  const groups = duplicatePlannedEntriesFor(root);
  if (groups.length === 0) return undefined;
  let claims: Map<string, string>;
  try {
    claims = allLiveClaims(root);
  } catch {
    claims = new Map(); // Unreadable runner state: the group listing alone still names the copies.
  }
  const listed = groups
    .map((g) =>
      g.titles
        .map((t) => {
          const claimer = claims.get(entryKey(t));
          return claimer === undefined ? t : `${t} [claimed by ${claimer}]`;
        })
        .join("\n"),
    )
    .join("\n\n");
  return `Duplicate PLANS.md ## Planned entries — the same work planned twice, found by reading
the markdown alone. The plan role retires every extra copy (keeping one per group) before
planning anything new:
<duplicate-plans>
${listed}
</duplicate-plans>`;
}

/** Per-file cache of PLANS.md's and PLANS-DONE.md's stranded entries (strandedPlanEntriesFor). */
const strandedPlanCache = new Map<string, StatKeyedValue<StrandedPlanEntry[]>>();

/** `strandedPlanEntries` for the primary checkout's PLANS.md and PLANS-DONE.md (where finished
 * plans are archived, plans/backlog-archive.md), each entry tagged with its file, stat-cached per
 * file path (stat-cache.cachedTextByStat): the clean role asks for it every run, `tumwater role`
 * previews the same block and doctor reports it, and the archive grows without bound, so an
 * unchanged file costs one stat instead of a full read and section walk. A missing or
 * unreadable file reads as no entries. The result is copied out, so each caller owns its
 * data. */
export function strandedPlanEntriesFor(root: string): StrandedPlanEntry[] {
  return ["PLANS.md", PLANS_ARCHIVE].flatMap((file) => {
    const full = path.join(root, file);
    return (
      cachedTextByStat(
        strandedPlanCache,
        full,
        full,
        (md) => strandedPlanEntries(md).map((e) => ({ ...e, file })),
        (entries) => entries.slice(), // A copy: callers may treat the result as their own.
      ) ?? []
    );
  });
}

/** The clean role's `<backlog-structure>` prompt block for the primary checkout at `root`
 * (the same root the selfcheck digest and qa coverage blocks read): a rendered block listing
 * each stranded heading with its current section, or undefined when PLANS.md is missing,
 * unreadable, or clean — an unreadable or clean file gives no block, so the prompt is
 * unchanged in the common case. The stranded entries are stat-cached (strandedPlanEntriesFor),
 * so an unchanged PLANS.md is not re-read or re-walked. */
export function renderBacklogStructureBlock(root: string): string | undefined {
  const stranded = strandedPlanEntriesFor(root);
  if (stranded.length === 0) return undefined;
  const listed = stranded
    .map((e) => `- (now under ${e.file !== undefined && e.file !== "PLANS.md" ? `${e.file} ` : ""}## ${e.section}) ${e.title}`)
    .join("\n");
  // The task wording lives in the clean role's find text (src/roles/role-catalog.ts); the block
  // only carries the evidence, like the digest and coverage blocks do.
  return `Plan headings filed under the wrong section of PLANS.md or PLANS-DONE.md — invisible to
the readers that scan one section, so no role sees them as backlog work:
<backlog-structure>
${listed}
</backlog-structure>`;
}

/** The stage finding for a `Needs review` hold note written without the bold span its template
 * requires. `head` and `base` are the staged file's text and its merge-base text; only a line
 * this change adds is judged, so a note already on main (or carried by an entry move) never
 * trips it. The writers' template (NEEDS_REVIEW_PREFIX) opens `**Needs review <date> …` — the
 * bold span — and the 11-11 incident is a model dropping it: two span-less `plan defect` notes
 * that no matcher read, so the planner idled 20+ runs. Run 23 widened the *readers* to tolerate
 * the optional span, so that specific wedge no longer holds; this validator is the *write-time*
 * half the Required behavior asked for — it names a span-less note the moment it is staged, so
 * the role rewrites it to the template instead of shipping a spelling only the widened reader
 * forgives. Only the backlog files with entry headings (PLANS.md, BUGS.md) are validated, and
 * only a line whose word after `Needs review` is a real `YYYY-MM-DD` date and that opens without
 * the `**` span (a template line like `**Needs review <YYYY-MM-DD> …**` or a prose mention carries
 * no real date, so it is not a note and is not flagged). The walk is fence-aware, so a note
 * quoted inside a fenced code block is not flagged. Returns undefined when the change adds none. */
export function malformedNeedsReviewFinding(file: string, head: string, base: string): string | undefined {
  if (file !== "PLANS.md" && file !== "BUGS.md") return undefined;
  const baseSet = new Set(base.split("\n"));
  const fence = fenceTracker();
  const bad: string[] = [];
  for (const line of head.split("\n")) {
    if (fence.inside(line)) continue;
    if (baseSet.has(line)) continue;
    const t = line.trimStart();
    if (t.startsWith(NEEDS_REVIEW_PREFIX)) continue; // the template's bold form: correct
    const m = /^Needs review\s+(\S+)/.exec(t);
    if (m === null) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(m[1]!)) continue; // not a note: no real date
    bad.push(line);
  }
  if (bad.length === 0) return undefined;
  const shown = bad.length > 3 ? `${bad.slice(0, 3).join("; ")} (+${bad.length - 3} more)` : bad.join("; ");
  return `${file} adds a "Needs review" hold note without the **bold span** its template requires — the note is written the one way a model can miss the reader. Write it as **Needs review <date> by <role>: <why>**. The note: ${shown}`;
}
