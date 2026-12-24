/** The staging self-check's findings about backlog records (PLANS.md, BUGS.md, QUESTIONS.md and
 * the finished-entry archives), split from stage-check.ts, which gathers them with the git-level
 * path checks. Each takes the edited text (`head`) and its merge-base text (`base`), so only a
 * problem this change adds is reported. All are staging-only: the review gate does not run
 * them (see stage-check.ts for why each is left out of the gate). */

import { readdedHeadings } from "../backlog/backlog-structure.js";
import {
  fenceAwareHeadingLines,
  finishedTitle,
  headingTitle,
  parseEntryDetails,
  sectionBodyLines,
  type FinishedArchive,
} from "../backlog/backlog-md.js";
import { FINISHED_PLAN_RE, FIXED_DATE_RE, isRetiredTitle } from "../backlog/backlog.js";
import { readDirTextOrEmpty } from "../files/files.js";
import { commitExists, isMergedInto } from "../git/git.js";
import type { PendingPlanChange } from "../backlog/backlog-pending.js";
import { refusalNote } from "../backlog/backlog-eligibility.js";
import { entryKey, partKey, planDependencyProblems, seriesPart, type PartRef } from "../backlog/backlog-parts.js";
import { moreSuffix, plural } from "../text/phrases.js";
import { citedNames } from "../verdict/fix-claim.js";
import { collapseWhitespace, truncate } from "../text/text.js";

/** The finding for the heading `requires` clause problems that `head` (the edited PLANS.md)
 * adds over `base` (its text at the merge-base), or undefined when it adds none; `archivedTitles`
 * (PLANS-DONE.md's headings) count as existing headings on both sides. Only new
 * problems count: one already on main is not this run's fault and stays doctor's to report, so
 * the author is never asked to fix another run's heading. The most serious new problem is named
 * — cycle, then dangling, unparsed, then misworded — with a count of the rest. */
export function planDependencyFinding(head: string, base: string, archivedTitles: readonly string[] = []): string | undefined {
  const problems = (text: string) =>
    planDependencyProblems(
      parseEntryDetails(text, "Planned"),
      [...parseEntryDetails(text, "Done").map((e) => e.title), ...archivedTitles],
    );
  const was = problems(base);
  const now = problems(head);
  const newCycle = now.cycle !== null && was.cycle === null ? now.cycle : null;
  const newDangling = now.dangling.filter((d) => !was.dangling.some((b) => b.title === d.title && b.ref === d.ref));
  const newUnparsed = now.unparsed.filter((t) => !was.unparsed.includes(t));
  const newMisworded = now.misworded.filter((m) => !was.misworded.some((b) => b.title === m.title && b.ref === m.ref));
  const total = (newCycle !== null ? 1 : 0) + newDangling.length + newUnparsed.length + newMisworded.length;
  if (total === 0) return undefined;
  let first: string;
  if (newCycle !== null) {
    first = `PLANS.md's requires clauses now form a cycle: ${newCycle.join(" → ")} — every part on it stays blocked forever; ` + // vocabulary-ok: PLANS.md heading syntax
      "edit one heading's `requires … landed` clause to break it"; // vocabulary-ok: PLANS.md heading syntax
  } else if (newDangling.length > 0) {
    const d = newDangling[0]!;
    first = `PLANS.md plan "${d.title}" requires ${d.ref}, which no PLANS.md heading carries — the claim allocator ` +
      "ignores the clause and hands the plan out now; fix the series name or part number to match the prerequisite's heading";
  } else if (newUnparsed.length > 0) {
    first = `PLANS.md plan "${newUnparsed[0]!}" has a \`requires … landed\` clause that names no part the claim allocator can read — ` + // vocabulary-ok: PLANS.md heading syntax
      "it holds nothing; write each ref as `<Series> i/n` or `part i/n` after a `<Series>, part i/n:` heading prefix";
  } else {
    const w = newMisworded[0]!;
    first = `PLANS.md plan "${w.title}" names ${w.ref} as a prerequisite without a \`requires … landed\` clause — ` + // vocabulary-ok: PLANS.md heading syntax
      "the claim allocator ignores that wording and hands the part out now; write it as `requires part i/n landed` — fix it before this change commits"; // vocabulary-ok: PLANS.md heading syntax
  }
  return `${first}${moreSuffix(total - 1)}`;
}

/** A finished heading's identity across done dates: the title without its completion stamp and
 * its `(planned …)`/`(found …)` parenthetical, whitespace-collapsed. */
export function finishedKey(title: string, dateRe: RegExp): string {
  return collapseWhitespace(finishedTitle(title, dateRe));
}

/** The staging finding for a `## Planned` entry the head (the edited PLANS.md) adds over the
 * base (its text at the change's merge-base) that duplicates one already planned — a `##
 * Planned` entry on `current` (main's PLANS.md at staging, so a plan a sibling merged during the
 * run counts; defaults to the base) sharing its entry key or series part label (the identities
 * part 4/6 groups by), or an entry an unmerged change adds (the pending snapshot, part 2/6). The
 * 11-03 incident's clearest pair — one run's sibling plan merging while it was still running —
 * gets its fix-up turn here (plans/duplicate-plans.md "Decision" 3): a duplicate is repairable
 * by a later edit, so this is a staging finding, never a merge-gate refusal. Only entries new
 * over the merge-base count: a duplicate already on main stays the plan role's to retire through
 * its `<duplicate-plans>` block. Names the existing entry, and the unmerged change's role and SHA
 * when the existing one comes from a pending change, and says to drop the copy or fold what it
 * adds into the existing entry. At most one finding: the first new duplicate in file order.
 *
 * `archive` (PLANS-DONE.md at main's tip, empty by default) adds a second arm: a new `## Planned`
 * entry whose finished identity — `finishedKey` with FINISHED_PLAN_RE, the identity
 * `finishedDuplicateFindings` uses, so the `(planned …)`/`(done …)` stamps and the trailing
 * `— done …` epitaph are all invisible — a `## Done` entry in the archive already holds. The
 * 2026-11-23 incident: a plan run re-added under `## Planned` a plan another run had merged and
 * archived, and no guard compared the two files, so finished work was handed back out as open
 * work. Retired archive entries are skipped: a retired plan was never built, so re-planning it is
 * a reconsideration, not finished work re-added. The archive arm matches finished identity only —
 * a reused series part label is not the same plan once the parts are archived separately. Like the
 * planned-set arm, this is a staging finding, never a merge-gate refusal. */
export function duplicatePlanFinding(
  head: string,
  base: string,
  pending: readonly PendingPlanChange[],
  current: string = base,
  archive = "",
): string | undefined {
  interface Identity {
    key: string;
    part: string | null;
    title: string;
    change?: PendingPlanChange;
  }
  const known: Identity[] = [];
  const seen = new Set<string>();
  const consider = (title: string, change?: PendingPlanChange): void => {
    const key = entryKey(title);
    if (seen.has(key)) return;
    seen.add(key);
    const p = seriesPart(title);
    known.push({ key, part: p === null ? null : partKey(p.series, p.part), title, change });
  };
  for (const e of parseEntryDetails(current, "Planned")) consider(e.title);
  for (const change of pending) for (const e of change.added) consider(e.title, change);
  const baseKeys = new Set(parseEntryDetails(base, "Planned").map((e) => entryKey(e.title)));
  // The archive arm's known set: the finished identity of every non-retired `## Done` entry the
  // archive holds.
  const finishedHeld = new Map<string, string>();
  for (const e of parseEntryDetails(archive, "Done")) {
    if (isRetiredTitle(e.title)) continue;
    const key = finishedKey(e.title, FINISHED_PLAN_RE);
    if (!finishedHeld.has(key)) finishedHeld.set(key, e.title);
  }
  for (const e of parseEntryDetails(head, "Planned")) {
    if (baseKeys.has(entryKey(e.title))) continue; // Only new entries count.
    const archived = finishedHeld.get(finishedKey(e.title, FINISHED_PLAN_RE));
    if (archived !== undefined) {
      return (
        `this change adds PLANS.md "## Planned" entry "${truncate(e.title, 160)}", but that plan is ` +
        `already finished: PLANS-DONE.md holds "${truncate(archived, 160)}" — drop the copy, or fold what it ` +
        "adds into the archived entry, before this change commits; a re-added plan is repairable, so this " +
        "is a staging finding, not a merge-gate refusal"
      );
    }
    const p = seriesPart(e.title);
    const part = p === null ? null : partKey(p.series, p.part);
    const hit = known.find((k) => k.key === entryKey(e.title) || (part !== null && k.part === part));
    if (hit === undefined) continue;
    const named =
      hit.change === undefined
        ? `the planned entry "${hit.title}"`
        : `the unmerged change of ${hit.change.role} (${hit.change.sha.slice(0, 7)}) adding "${hit.title}"`;
    return (
      `this change adds a duplicate of ${named} — drop the copy, or fold what it adds into the ` +
      "existing entry before this change commits; a duplicate is repairable, so this is a staging finding, not a merge-gate refusal"
    );
  }
  return undefined;
}

/** The findings for a finished entry that the change leaves in the archive too: a live
 * `## Done`/`## Fixed` entry the head archive already holds under another stamp (the sweep would
 * move it as a new entry, or leave it beside an edited copy), and an archive entry the change
 * added a second time under a new stamp. At most one finding per rule. An exact copy of an
 * archived entry (same heading and body) is skipped: the sweep drops it. A second copy under an
 * identical heading is skipped too: `backlogStructureReason` reports it. */
export function finishedDuplicateFindings(
  spec: FinishedArchive,
  live: { head: string; base: string },
  archive: { head: string; base: string },
): string[] {
  // FINISHED_PLAN_RE (done or retired with its date) for PLANS.md: a retired copy and a done
  // copy of one heading share a finishedKey, so a change that retires a plan whose done copy is
  // already on the other side is not read as a second copy. BUGS.md keeps FIXED_DATE_RE: a
  // retired bug's stamp sits in its trailing parenthetical, which finishedTitle strips through
  // stripEntryStamp, so a retired copy keys like its fixed sibling without counting as a fix.
  const dateRe = spec.file === "PLANS.md" ? FINISHED_PLAN_RE : FIXED_DATE_RE;
  const keyed = (md: string) =>
    parseEntryDetails(md, spec.section).map((e) => ({ ...e, key: finishedKey(e.title, dateRe) }));
  const findings: string[] = [];
  const liveBase = new Set(keyed(live.base).map((e) => e.key));
  const archived = keyed(archive.head);
  const copy = keyed(live.head).find((e) => {
    if (liveBase.has(e.key)) return false;
    const held = archived.filter((a) => a.key === e.key);
    if (held.length === 0) return false;
    const heading = collapseWhitespace(e.title);
    return !held.some((a) => collapseWhitespace(a.title) === heading && a.body === e.body);
  });
  if (copy !== undefined) {
    findings.push(
      `${spec.file}'s "## ${spec.section}" entry "${truncate(copy.title, 160)}" is already archived in ${spec.archive} — ` +
        "the commit-time sweep would leave two copies; edit the archived entry in place (its text and its stamp) and delete this copy",
    );
  }
  if (readdedHeadings(archive.base, archive.head).length === 0) {
    const count = (entries: { key: string }[], key: string) => entries.filter((e) => e.key === key).length;
    const was = keyed(archive.base);
    const twice = archived.find((e) => count(archived, e.key) > 1 && count(archived, e.key) > count(was, e.key));
    if (twice !== undefined) {
      findings.push(
        `${spec.archive} holds "${truncate(twice.title, 160)}" ${count(archived, twice.key)} times — this change added a copy under a different heading or stamp; ` +
          "keep the archived entry once, edited in place, and delete the other copies",
      );
    }
  }
  return findings;
}

/** Whether one backticked citation names a file rather than a symbol: a path with a separator, or a
 * bare name carrying a file extension (`backlog-write.ts`). The same line fix-claim's false-fix
 * check draws between a path and a symbol. */
function isFileCitation(name: string): boolean {
  return name.includes("/") || /\.[A-Za-z][\w-]*$/.test(name);
}

/** The closed record `open` re-states under a reworded heading, judged on the names the two cite
 * rather than on their text — the looser second arm of the re-file guard.
 *
 * It fires only on the closed copy's OWN `### ` heading citations: every one of them cited
 * somewhere in the open entry (its heading or body), the heading citing at least two names, at
 * least one a file and at least one not. The heading is the narrow side — a closed record's body
 * ranges over its Symptom, Plan and Fix narrative, and those share a file and a helper with every
 * later change to the same code — while a heading states the defect in the two or three names that
 * identify it, so citing all of them is restating the defect. A heading citing one name cannot pin
 * a finding to one record, and one citing no file cannot pin it to a place in the tree, so both
 * yield nothing.
 *
 * Calibrated against every `## Open` filing in this repo's history (542 of them, to 2026-11-23):
 * the rule fires on 2 — the reworded `isJsonObject` re-file this guard's own entry documents, and a
 * `strandedPlanEntries` re-file naming the same guard and the same test file as a Fixed entry two
 * days earlier, a real near-twin rather than a false alarm. The looser forms (title-word overlap,
 * or the closed record's whole body against the open entry's) fired 12-15 times over the same
 * history, mostly on unrelated filings that happen to share a test path. */
function rewordedTwin(
  open: { title: string; body: string },
  closed: readonly { title: string; body: string }[],
): { title: string } | undefined {
  const openCites = new Set(citedNames(`${open.title}\n${open.body}`));
  return closed.find((other) => {
    const headingCites = [...new Set(citedNames(other.title))];
    if (headingCites.length < 2) return false;
    if (!headingCites.some(isFileCitation) || !headingCites.some((n) => !isFileCitation(n))) return false;
    return headingCites.every((n) => openCites.has(n));
  });
}

/** The staging finding for a `## Open` bug entry that `head` (the edited BUGS.md) adds over
 * `base` (its text at the change's merge-base) while a closed record of the same bug already
 * holds it: a `## Fixed` entry in `archive` (BUGS-FIXED.md, at main's tip so a fix a sibling
 * merged during the run counts) or in `head`'s own `## Fixed` section, sharing the entry's
 * stamp-insensitive identity (`finishedKey` with FIXED_DATE_RE — the identity
 * `finishedDuplicateFindings` uses, so the closing `— fixed YYYY-MM-DD …` stamp and the
 * `(found …)` parenthetical are both invisible). The 2026-11-22 incident: a selfcheck run
 * re-filed under `## Open` a bug that another run had fixed and archived 100 minutes earlier,
 * and the next bugfix run spent itself on work already done. Only entries new over the
 * merge-base count — a twin already on main is not this change's doing. When no exact key matches,
 * `rewordedTwin` gives the second arm below, so a reworded heading no longer escapes the guard.
 * At most one finding: the first such entry in file order. A re-filed copy is repairable by a later
 * edit, so this is a staging finding, never a merge-gate refusal. */
export function refiledFixedBugFinding(head: string, base: string, archive: string): string | undefined {
  const keyed = (md: string, section: string) =>
    parseEntryDetails(md, section).map((e) => ({ ...e, key: finishedKey(e.title, FIXED_DATE_RE) }));
  const archiveFixed = keyed(archive, "Fixed");
  const held = [...archiveFixed, ...keyed(head, "Fixed")];
  if (held.length === 0) return undefined;
  // The entries this change added over the merge-base: both arms below scan the same list, so the
  // base parse and its key set happen once.
  const openWas = new Set(keyed(base, "Open").map((e) => e.key));
  const newOpen = keyed(head, "Open").filter((e) => !openWas.has(e.key));
  for (const e of newOpen) {
    const hit = held.find((h) => h.key === e.key);
    if (hit === undefined) continue;
    const where = archiveFixed.some((a) => a.key === e.key) ? "BUGS-FIXED.md" : "BUGS.md's `## Fixed`";
    return (
      `this change adds BUGS.md "## Open" entry "${truncate(e.title, 160)}", but that bug is already ` +
      `closed: ${where} holds "${truncate(hit.title, 160)}" — delete this copy, or fold what it adds into ` +
      "the closed entry, before this change commits; a re-filed copy is repairable, so this is a staging " +
      "finding, not a merge-gate refusal"
    );
  }
  // No exact key matched any new entry, so try the citation arm: the same re-file seen from the
  // names the records share instead of the words they use. Worded as a suspicion, because unlike
  // the exact match this is a heuristic — an author may genuinely mean a different defect at the
  // same site — and a stage finding is a fix-up turn's prompt, never a merge refusal.
  for (const e of newOpen) {
    const twin = rewordedTwin(e, held);
    if (twin === undefined) continue;
    return (
      `this change adds BUGS.md "## Open" entry "${truncate(e.title, 160)}", which cites every name the ` +
      `closed entry "${truncate(twin.title, 160)}" cites in its own heading — this may be that defect ` +
      "re-filed under a reworded heading, which the exact heading match above cannot see. Read the closed " +
      "copy: if it is the same defect, delete this copy (or fold what it adds into the closed entry) " +
      "instead of fixing it twice; if it is a different defect, reword this heading to name what differs"
    );
  }
  return undefined;
}

/** The skeleton placeholder that marks an empty backlog section. Exported for the merge lock's
 * live-file repair (src/merge/merge-stray-placeholders.ts), which drops the line the rebased
 * tree holds beside entries — the one rule, read from one place. */
export const PLACEHOLDER_LINE = "_None yet._";
/** The live backlog files; the archives have no placeholder sections. */
export const PLACEHOLDER_FILES = ["PLANS.md", "BUGS.md", "QUESTIONS.md"] as const;

/** Each `## ` section of `md` that holds the placeholder line outside a fence while also holding
 * entries, mapped to its entry count. The rule the staging finding stages and the repo-wide scan
 * (test/stray-placeholders.test.ts) reads, so both see one placeholder rule. */
export function placeholderSections(md: string): Map<string, number> {
  const found = new Map<string, number>();
  for (const title of fenceAwareHeadingLines(md, "## ").map((l) => headingTitle(l, "## "))) {
    if (!sectionBodyLines(md, title).some((l) => l.trim() === PLACEHOLDER_LINE)) continue;
    const count = parseEntryDetails(md, title).length;
    if (count > 0) found.set(title, count);
  }
  return found;
}

/** The hand-write slip the 2026-12-23 bug caught: the skeleton placeholder with its closing
 * underscore dropped — `_None yet.` where the guidance spells `_None yet._`. Every placeholder
 * reader matches the canonical form only (backlog-md.ts's strip filter, backlog-archive.ts's
 * PLACEHOLDER regex, placeholderSections above), so the malformed line is neither the marker nor
 * an entry: section content no rule sees, shippable with the suite green. */
export const MALFORMED_PLACEHOLDER_LINE = "_None yet.";

/** Each `## ` section of `md` whose body holds at least one line equal to the malformed
 * placeholder, mapped to the count of such lines. The same fence-aware walk as
 * placeholderSections — sectionBodyLines strips fenced content, so a quoted line is content,
 * never the marker — and the same one-rule home: the repo-wide scan
 * (test/stray-placeholders.test.ts) reads it, so the malformed form reddens the gate that
 * merges the next change instead of passing every check. */
export function malformedPlaceholderSections(md: string): Map<string, number> {
  const found = new Map<string, number>();
  for (const title of fenceAwareHeadingLines(md, "## ").map((l) => headingTitle(l, "## "))) {
    const count = sectionBodyLines(md, title).filter(
      (l) => l.trim() === MALFORMED_PLACEHOLDER_LINE,
    ).length;
    if (count > 0) found.set(title, count);
  }
  return found;
}

/** The finding for a section of `head` (the edited backlog file `file`) that holds entries and the
 * empty-section placeholder while `base` (its text at the merge-base) did not, so damage already
 * on main is not blamed on this change. Names the first such section in file order, with a count
 * of the rest. */
export function strayPlaceholderFinding(file: string, head: string, base: string): string | undefined {
  const was = placeholderSections(base);
  const stray = [...placeholderSections(head)].filter(([title]) => !was.has(title));
  if (stray.length === 0) return undefined;
  const [title, n] = stray[0]!;
  return (
    `${file}'s "## ${title}" section holds ${plural(n, "entry", "entries")}, but this change left the ` +
    `empty-section placeholder ${PLACEHOLDER_LINE} in it — delete that line: it marks a section with no ` +
    `entries${moreSuffix(stray.length - 1)}`
  );
}

/** The staging finding for a run that holds a claim but moved a different backlog entry
 * (plans/parallel-work-instances.md "Claims", part 4/7): the assigned entry is the instance's
 * one task, so moving another is the same class of mistake `backlogStructureReason` catches
 * and costs one fix-up turn before the change commits. undefined when nothing moved or the
 * claimed entry itself moved — a merged entry is the expected way to release a claim. */
export function assignedMovedFinding(
  claimKey: string,
  moved: readonly { key: string; title: string }[],
): string | undefined {
  if (moved.length === 0 || moved.some((m) => m.key === claimKey)) return undefined;
  return `this run is assigned one backlog entry but moved a different one: "${moved[0]!.title}"`;
}

/** The staging finding for an unassigned run that moved a backlog entry a sibling instance
 * holds — one the poll listed in the run's `<held-entries>` note (RunnerState.heldElsewhere).
 * The note is advice the model can ignore; this is the deterministic backstop at the same
 * point as assignedMovedFinding (BUGS.md 2026-10-12: 24 of 29 staged claims duplicated a
 * sibling's held entry, and each duplicate cost a gate check, a review, and a conflict
 * resolver run holding the merge slot). The fix-up turn is asked to drop the duplicate work.
 * A change that held nothing else then ends with no change to merge. undefined when no moved
 * entry is held. */
export function heldMovedFinding(
  heldKeys: ReadonlySet<string>,
  moved: readonly { key: string; title: string }[],
): string | undefined {
  const dup = moved.find((m) => heldKeys.has(m.key));
  if (dup === undefined) return undefined;
  return (
    `this run moved a backlog entry another instance of this role is working on: "${dup.title}" — it is that ` +
    `instance's task (see <held-entries>), so revert every edit made for it, including the ` +
    `entry's move, and leave nothing behind if that was the whole change`
  );
}

/** The reason clause of a Refused note — everything after its leading `Refused … by <role>:` —
 * or the whole note when it has no such prefix. This is what the refusal rule lets a run write
 * freely, and what the ungrounded-refusal finding judges. */
function refusalReason(note: string): string {
  const i = note.indexOf(": ");
  return i < 0 ? note : note.slice(i + 2);
}

/** True when `reason` grounds the refusal in this entry itself — it names no series part other
 * than the entry's own (`own`), and cites neither another entry's Refused or Needs note nor a
 * role's own notes. Any of those means the refusal rests on another entry's hold or on the
 * role's opinion, not on an objection to this entry, so it should skip the entry instead. A
 * reason that names a part outside its own series, or any part at all for an entry with no
 * part (`own === null`), is a different-series reference — the same class as naming 7/9 from a
 * 6/9 refusal. */
function groundedRefusalReason(reason: string, own: PartRef | null): boolean {
  if (/\brefus(?:al|ed|ing)?\s+of\b/i.test(reason)) return false; // cites another entry's refusal
  if (/\bNeeds-[A-Za-z]/.test(reason)) return false; // cites another entry's Needs note
  if (/\b(?:roles?['’]?s?|my|our|own)\s+notes?\b/i.test(reason)) return false; // rests on a role's own notes
  // A part ref: an optional leading series name before `part N/M`, comma- or space-separated
  // (own series when none is named, or when a space-separated word is not a title-cased series
  // name — bridge words like `until part 7/9` resolve to the entry's own series).
  const re = /(?:([A-Za-z][A-Za-z0-9 ._-]*?)([,\s]\s*))?part[s]?\s+([0-9]+[a-z]?)\/(\d+)\b/gi;
  let m;
  while ((m = re.exec(reason)) !== null) {
    const token = (m[3] ?? "").toLowerCase();
    if (own === null) return false;
    let series = own.series;
    if (m[1] !== undefined) {
      const word = m[1].trim();
      // An explicit comma names the series whatever its case; a space-separated word is a
      // series only when it is the entry's own (any case) or title-cased, so a bridge word
      // like `until` or `behind` still resolves to the entry's own series.
      const comma = (m[2] ?? "").includes(",");
      if (comma || word.toLowerCase() === own.series.toLowerCase() || /^[A-Z]/.test(word)) series = word;
    }
    if (partKey(series, token) !== partKey(own.series, own.part)) return false;
  }
  return true;
}

/** The finding for a Refused note the change adds to `file` (PLANS.md or BUGS.md) whose reason
 * grounds the refusal outside the entry — it quotes another entry's Refused or Needs note, the
 * role's own notes, or a different series part (the `b9664a461` case). `head` is the edited
 * text, `base` its text at the merge-base. A refusal already on main is not this change's and
 * is skipped; only a newly added (or edited) one is judged. Names the first offending entry in
 * file order, with a count of the rest. Undefined when the change adds no such refusal. */
export function ungroundedRefusalFinding(
  file: "PLANS.md" | "BUGS.md",
  head: string,
  base: string,
): string | undefined {
  const refusalByKey = (md: string): Map<string, { title: string; note: string; section: string }> => {
    const out = new Map<string, { title: string; note: string; section: string }>();
    for (const sectionLine of fenceAwareHeadingLines(md, "## ")) {
      const section = headingTitle(sectionLine, "## ");
      for (const e of parseEntryDetails(md, section)) {
        const note = refusalNote(e.body);
        if (note !== null) out.set(entryKey(e.title), { title: e.title, note, section });
      }
    }
    return out;
  };
  const was = refusalByKey(base);
  const newlyAdded = [...refusalByKey(head)].filter(
    ([key, e]) => was.get(key)?.note !== e.note && !groundedRefusalReason(refusalReason(e.note), seriesPart(e.title)),
  );
  if (newlyAdded.length === 0) return undefined;
  const first = newlyAdded[0]![1];
  return (
    `${file}'s "${first.section}" entry "${truncate(first.title, 160)}" carries a newly added Refused note ` +
    `whose reason cites another entry's Refused/Needs note, a role's own notes, or a different series part ` +
    `instead of an objection to this entry; implement this entry or pick another, but do not refuse it` +
    moreSuffix(newlyAdded.length - 1)
  );
}

/** The first `**Retired …**` body line of `body`, or null when the body carries none. */
function retiredNoteLine(body: string): string | null {
  for (const line of body.split("\n")) {
    const t = line.trim();
    if (t.startsWith("**Retired ")) return t;
  }
  return null;
}

/** The staging finding for a plan entry the head (the edited PLANS.md) newly retires whose
 * Retired note's evidence does not check out (plans/duplicate-plans.md "Decision" 4): a short
 * SHA the evidence cites that main's tip does not contain, or a double-quoted surviving title
 * no heading carries — a `## Planned` heading in the head or a done (not retired) heading in
 * PLANS-DONE.md, matched by finishedKey. A retire is closed without being built, so evidence
 * that names work main does not hold, or a survivor that does not exist, hides real work; the
 * finding gives the author one fix-up turn. Evidence with neither a SHA nor a quoted title
 * passes: the post-merge review judges prose. `wt` is the worktree (the git checks run in it,
 * against `mainBranch`'s tip); `base` is PLANS.md's text at the merge-base, so a retire already
 * on main is not this change's to judge. `plansDone` is PLANS-DONE.md's worktree text when the
 * caller already holds it (the stage check's StageBase does); otherwise this reads it here. At
 * most one finding: the first bad retire in file order. A git hiccup yields no finding, like
 * every other staging check. */
export async function retireEvidenceFinding(
  wt: string,
  mainBranch: string,
  head: string,
  base: string,
  plansDone?: string,
): Promise<string | undefined> {
  const survivors = retireSurvivorKeys(wt, head, plansDone);
  for (const { title, note } of newlyRetiredEvidence(head, base)) {
    const finding = await retireNoteFinding(wt, mainBranch, title, note, survivors);
    if (finding !== undefined) return finding;
  }
  return undefined;
}

/** The finishedKey of a title as a plan done or retired today — the survivor set's key.
 * Matches the date form the archive headings carry. */
const finishedKeyOf = (title: string): string => finishedKey(title, FINISHED_PLAN_RE);

/** The headings that count as survivors of a retire: the `## Planned` entries of `head`
 * (the edited PLANS.md) first, then the done, not retired, entries of the worktree's
 * PLANS-DONE.md — a quoted title matched by finishedKey against either survives. A retired
 * archive heading never counts. `plansDone` is that archive's text when the caller has already
 * read it. */
function retireSurvivorKeys(wt: string, head: string, plansDone?: string): string[] {
  return [
    ...parseEntryDetails(head, "Planned").map((e) => finishedKeyOf(e.title)),
    ...parseEntryDetails(plansDone ?? readDirTextOrEmpty(wt, "PLANS-DONE.md"), "Done")
      .filter((e) => !isRetiredTitle(e.title))
      .map((e) => finishedKeyOf(e.title)),
  ];
}

/** The retired `## Done` entries of `head` that `base` does not already carry — this
 * change's new retires, in file order — each paired with its `**Retired …**` body line. A
 * retire already on `base` is not this change's to judge, and a retired entry whose body
 * carries no evidence line passes: the post-merge review judges prose. */
function newlyRetiredEvidence(head: string, base: string): { title: string; note: string }[] {
  const wasRetired = new Set(
    parseEntryDetails(base, "Done")
      .filter((e) => isRetiredTitle(e.title))
      .map((e) => finishedKeyOf(e.title)),
  );
  const out: { title: string; note: string }[] = [];
  for (const e of parseEntryDetails(head, "Done")) {
    if (!isRetiredTitle(e.title)) continue;
    if (wasRetired.has(finishedKeyOf(e.title))) continue; // Only newly retired entries count.
    const note = retiredNoteLine(e.body);
    if (note === null) continue; // No evidence line: the post-merge review judges prose.
    out.push({ title: e.title, note });
  }
  return out;
}

/** The first evidence failure of one retired note, or undefined when it checks out: each
 * cited short SHA must be held by the repository and merged into `mainBranch`, and each
 * double-quoted title must be a survivor by finishedKey. The first bad SHA speaks first
 * (repository does not hold; main does not contain), then the first uncarried quoted title
 * (survivor does not exist). */
async function retireNoteFinding(
  wt: string,
  mainBranch: string,
  title: string,
  note: string,
  survivors: readonly string[],
): Promise<string | undefined> {
  const shas = note.match(/\b[0-9a-f]{7,40}\b/g) ?? [];
  for (const sha of shas) {
    if (!(await commitExists(wt, sha))) {
      return (
        `the Retired note of "${truncate(title, 160)}" cites commit ${sha.slice(0, 7)}, which this repository ` +
        "does not hold — the retire rests on evidence that does not check out; name a real commit, the surviving " +
        "entry, or say plainly why nothing is buildable"
      );
    }
    if (!(await isMergedInto(wt, sha, mainBranch))) {
      return (
        `the Retired note of "${truncate(title, 160)}" cites commit ${sha.slice(0, 7)}, which main does not contain ` +
        "— the retire rests on unmerged work; wait for it to merge, or cite evidence main already holds"
      );
    }
  }
  const quoted = note.match(/"([^"]*)"/g) ?? [];
  for (const q of quoted) {
    const quotedTitle = q.slice(1, -1);
    if (quotedTitle === "") continue;
    if (survivors.includes(finishedKeyOf(quotedTitle))) continue;
    return (
      `the Retired note of "${truncate(title, 160)}" quotes a surviving entry, "${truncate(quotedTitle, 160)}", that no ` +
      "`## Planned` or done `## Done` heading carries — the survivor it claims does not exist; point the evidence at a " +
      "real heading"
    );
  }
  return undefined;
}
