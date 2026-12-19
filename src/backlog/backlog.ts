import path from "node:path";
import { cachedTextByStat, type StatKeyedValue } from "../files/stat-cache.js";
import { DAY_MS } from "../text/datetime.js";
import { entryDates, entryLags, finishedArchiveOf, firstDate, lastDate, parseEntryDetails, type BacklogEntry } from "./backlog-md.js";

/** One backlog entry (a plan, bug or question) as parsed from its file — re-exported so
 * readers keep importing it from here. */
export type { BacklogEntry } from "./backlog-md.js";

/** The stat-cached file readers of the project backlog data shown on both dashboards: planned
 * features (PLANS.md), open bugs (BUGS.md), and open questions (QUESTIONS.md). These are tracked
 * markdown that roles edit, so readers must never show a stale entry — but the dashboards poll them
 * every second while the files change only when a role merges an edit. Each reader therefore serves
 * an unchanged file from a stat-keyed cache: one syscall per file per poll instead of re-reading
 * and re-parsing markdown that grows without bound over the project's lifetime (PLANS/BUGS are
 * append-only durable memory). Any write invalidates it via dev/ino/mtime/size
 * (stat-cache.cachedByStat, same freshness check as files/tail.ts's incremental log readers). The
 * pure markdown parsing underneath lives in src/backlog/backlog-md.ts — this module owns only
 * reading and caching. Each dashboard formats this data for its own surface (the GUI renders
 * HTML in gui-page.ts). The open-question count shown in the status
 * headers is just `openQuestions(root).length`, so the badge and the list always come from one
 * parse. */

/** Parsed sections keyed by file + section title (a future reader of a second section from the
 * same file must not collide with the first). Bounded inside cachedTextByStat: many short-lived
 * roots in tests would otherwise accumulate. Stores the richer {title, body} shape — one parse
 * per file change subsumes both the titles-only and the full-entry reads. */
const sectionCache = new Map<string, StatKeyedValue<BacklogEntry[]>>();

/** The shared shape of this module's stat-cached section reads: join root+fileName, key the
 * cache by the file path plus a NUL-separated tail (the section title, plus a discriminator
 * when sibling readers of one section must not collide — a date regex's source+flags, or a
 * `planned` marker), and serve the empty-list contract — a missing or unreadable file yields
 * [], never a throw. Each reader supplies only its cache map, key tail, parse, and clone. */
function cachedSectionRead<E>(
  cache: Map<string, StatKeyedValue<E[]>>,
  root: string,
  fileName: string,
  keyTail: string,
  parse: (md: string) => E[],
  clone: (value: E[]) => E[],
): E[] {
  const file = path.join(root, fileName);
  return cachedTextByStat(cache, `${file}\u0000${keyTail}`, file, parse, clone) ?? [];
}

/** The entries under `<root>/<fileName>`'s `## <sectionTitle>`: fresh when the file's identity
 * or mtime/size changed since the last read, cached otherwise (see module docs). A missing or
 * unreadable file yields [] — a render path must never throw on backlog state. `maxCopy` (a
 * positive integer) returns a copy of only the first `maxCopy` entries; the cache still stores
 * the full parsed section. Sections are newest first, so the prefix is the newest entries —
 * enough for a dashboard that shows a bounded count without re-cloning the archive's whole
 * multi-KB-body list on every poll. */
function sectionEntries(
  root: string,
  fileName: string,
  sectionTitle: string,
  maxCopy?: number,
): BacklogEntry[] {
  return cachedSectionRead(
    sectionCache,
    root,
    fileName,
    sectionTitle,
    (md) => parseEntryDetails(md, sectionTitle),
    (entries) => {
      // A copy: callers may treat the result as their own. Capped when asked, so a per-poll
      // reader of a grown archive copies only the newest rows it shows, never the whole list.
      return entries.slice(0, maxCopy ?? entries.length).map((e) => ({ ...e }));
    },
  );
}

/** The newest `tail` entries of a section, newest first, cloned to a `tail`-sized copy: the
 * file appends, so the tail of the parsed list is the newest rows. The full parse stays
 * cached under the section key; only the clone is capped, so a per-poll reader of a grown
 * section costs one stat plus a `tail`-sized copy. */
function sectionEntriesTail(
  root: string,
  fileName: string,
  sectionTitle: string,
  tail: number,
): BacklogEntry[] {
  const n = Math.max(0, tail);
  // A zero (or negative, clamped) count shows no rows — and `slice(-0)` would be `slice(0)`,
  // the whole section, so the degenerate case returns before the cache read.
  if (n === 0) return [];
  return cachedSectionRead(
    sectionCache,
    root,
    fileName,
    sectionTitle,
    (md) => parseEntryDetails(md, sectionTitle),
    (entries) => entries.slice(-n).reverse().map((e) => ({ ...e })),
  );
}

/** Stat-keyed cache of the completion-date reads, keyed by file + section + date regex (each
 * completion section's verbs differ) and bounded inside cachedTextByStat like sectionCache. */
const dateCache = new Map<string, StatKeyedValue<string[]>>();

/** Completion dates of an entry section (PLANS.md `## Done`, BUGS.md `## Fixed`), stat-cached like
 * sectionEntries above. The usage report scans these sections on every /api/report fetch, but the
 * files change only when a role merges an edit — serving an unchanged file from the cache makes
 * that cost one stat instead of a full read plus an O(size) markdown walk of append-only documents
 * that grow without bound. The date regex is part of the cache key (each section's completion verbs
 * differ); a missing or unreadable file yields []. */
export function sectionCompletionDates(
  root: string,
  fileName: string,
  sectionTitle: string,
  dateRe: RegExp,
): string[] {
  return cachedSectionRead(
    dateCache,
    root,
    fileName,
    `${sectionTitle}\u0000${dateRe.source}\u0000${dateRe.flags}`,
    (md) => entryDates(md, sectionTitle, dateRe),
    (dates) => dates.slice(), // A copy: callers may treat the result as their own.
  );
}

/** Filing dates of an entry section (PLANS.md `## Planned` and `## Done`; BUGS.md `## Open`
 * and `## Fixed`), stat-cached and detected exactly like sectionCompletionDates — the per-day
 * filing twin of that completion read, but reading each entry's FIRST stamp date (entryDates'
 * `first` mode) rather than the completion read's last-date: the filing date is the day the
 * entry first opened, matching the canonical `filingDate` first-match that `plan|bug --list`
 * and the doctor's unfixed-bug age use, so a later re-filing or a cross-reference
 * ("found by … <early date>; found by … <later date>") cannot land the filing on the later day.
 * Where the completion read keys its cache by the section
 * date regex, this
 * uses the module's fixed STAMP_DATE_RE, so the cache key carries a distinct `\u0000planned` marker
 * instead (Plan adds and bug filings share the stamp verb set, so the section title alone cannot
 * tell this read from a completion read of the same section). Every eligible heading carries its
 * filing stamp in prose (`planned DATE`, `reported DATE`, `found by … DATE`), and the Usage view
 * collects them per day so an operator can read net progress (opened vs done). A missing or
 * unreadable file yields []. */
export function sectionFilingDates(
  root: string,
  fileName: string,
  sectionTitle: string,
): string[] {
  return cachedSectionRead(
    dateCache,
    root,
    fileName,
    `${sectionTitle}\u0000planned`,
    (md) => entryDates(md, sectionTitle, STAMP_DATE_RE, true),
    (dates) => dates.slice(), // A copy: callers may treat the result as their own.
  );
}

/** Stat-keyed cache of the completion-lag reads, keyed like the date reads by file + section +
 * the completion date regex. Bounded inside cachedTextByStat like the others. */
const lagCache = new Map<string, StatKeyedValue<{ date: string; lagDays: number }[]>>();

/** The filing-to-done span of each finished entry in a live or archive backlog file's finished
 * section (PLANS.md `## Done`, BUGS.md `## Fixed`), stat-cached like sectionCompletionDates.
 * One `{ date, lagDays }` per finished entry that carries BOTH a completion stamp (`dateRe`,
 * the day it completed) and a filing stamp (the module's STAMP_DATE_RE, its first stamp) and
 * whose filing is not after its completion — read through entryLags, so the lag read pairs
 * exactly the same entries and dates the completion and filing reads count. `lagDays` is the
 * whole-day span from filing to done. The date regex is part of the cache key (each section's
 * completion verbs differ); a missing or unreadable file yields []. */
export function sectionCompletionLags(
  root: string,
  fileName: string,
  sectionTitle: string,
  dateRe: RegExp,
): { date: string; lagDays: number }[] {
  return cachedSectionRead(
    lagCache,
    root,
    fileName,
    `${sectionTitle}\u0000${dateRe.source}\u0000${dateRe.flags}`,
    (md) => entryLags(md, sectionTitle, dateRe, STAMP_DATE_RE).map((l) => ({ date: l.done, lagDays: l.lagDays })),
    (lags) => lags.map((l) => ({ date: l.date, lagDays: l.lagDays })), // A copy: callers may treat the result as their own.
  );
}

/** The first `YYYY-MM-DD` after a `planned`/`reported`/`found by` stamp word in an entry heading:
 * the filing date every eligible heading carries in prose (plans open with `(planned YYYY-MM-DD…)`,
 * bugs with `(found by …)` or `(reported …)`), parsed so `plan|bug --list` shows how long an entry
 * has waited, without opening the file. Read only the title — the whole heading, never the body,
 * because the stamp is the entry's own and the body may name other dates.
 * null when the heading carries no such clause. Routed through backlog-md.ts's firstDate -
 * the one first-match mechanism - with this module's own stamp regex.
 * questionFilingDate (backlog-question-answer.ts) is the same recipe for the `asked by` verb. */
const STAMP_DATE_RE = /(?:planned|reported|found by)\b[^)]*?\b(\d{4}-\d{2}-\d{2})/;
/** An entry heading's filing date: `title` matched against STAMP_DATE_RE through backlog-md.ts's
 * firstDate, the one date-parsing mechanism the backlog stamp readers share (the `asked by` verb's
 * reader, questionFilingDate in backlog-question-answer.ts, uses the same call with its own
 * regex). null when the heading carries no stamp clause. */
export function filingDate(title: string): string | null {
  return firstDate(title, STAMP_DATE_RE);
}

/** The completion stamp of a `## Done` plan heading. */
export const DONE_DATE_RE = /done (\d{4}-\d{2}-\d{2})/;
/** A `## Done` plan heading's retired stamp: the close-without-building state (plans,
 * "No duplicate plans" part 1/6). A retired plan was never built, so `DONE_DATE_RE` stays the
 * built-only verb — the report's `featuresDone` and completion lags count only done entries —
 * while the finished-from-open readers that key one heading across its stamps take
 * FINISHED_PLAN_RE below instead. */
export const RETIRED_DATE_RE = /\bretired (\d{4}-\d{2}-\d{2})/;
/** True when a plan heading carries a `retired YYYY-MM-DD` stamp: the close-without-building
 * state (plans, "No duplicate plans" part 1/6). Delimiter-introduced, the same way
 * backlog-structure.ts's COMPLETION_STAMP is — a structural delimiter (`— retired`, `, retired`,
 * `; retired`, `(retired`) opens the stamp, so prose that merely mentions "the retired
 * 2026-10-30 entry" does not match and an unretired entry is never read as closed. */
export function isRetiredTitle(title: string): boolean {
  return /[—,(;]\s*\bretired \d{4}-\d{2}-\d{2}/.test(title);
}
/** The finished-from-open keying of a `## Done` plan heading: `done` or `retired` with its date,
 * so a retired copy and a done copy of one heading share a finishedKey. The finished readers
 * (stage-check.ts's archiveFindings, stage-backlog-checks.ts's finishedDuplicateFindings) pass it
 * instead of DONE_DATE_RE; the report and lag reads keep DONE_DATE_RE alone. */
export const FINISHED_PLAN_RE = /\b(?:done|retired) (\d{4}-\d{2}-\d{2})/;
/** The completion verbs track the phrasing the harness's own roles actually write: the bugfix
 * prompt pins the date, not the verb, and the re-merge flow's own epitaph — "re-merged <date>" on
 * an entry whose first merge was rejected in review — is a completion the report must count (a
 * rejected merge is not a fix, the re-merge is). Body verbs without a date ("was fixed;") match
 * nothing, and a bare "merged <date>" stays out: headings mention sibling merges, and a sibling's
 * date is not this entry's. The completion stamp of a `## Fixed` bug heading. */
export const FIXED_DATE_RE = /\b(?:re-landed|fixed|closed|resolved) (\d{4}-\d{2}-\d{2})/;

/** The date a finished entry's heading records for `dateRe` (DONE_DATE_RE / FIXED_DATE_RE): its
 * LAST match. Reads only the heading line, like filingDate; a date on a wrapped continuation
 * line or in the body yields null. */
export function completionDate(title: string, dateRe: RegExp): string | null {
  return lastDate(title, dateRe);
}

/** Whole days between a filing stamp and `now`, floored at 0 so a future-dated entry reads as
 * fresh (0d) rather than negative. A stamp-shaped but unparseable date (a hand-typed
 * `2026-13-01`: `Date.parse` returns NaN, and `Math.max(0, NaN)` is NaN, which would leak
 * through the floor and the `>=` comparisons alike) reads as fresh too — the one safe
 * direction: an age surface neither claims a close that cannot happen nor a `(NaNd)` tail.
 * (A rollover-shaped stamp like `2026-02-30` parses — JS rolls it to March — so it never
 * reaches this guard.) Shared by the suffix and the `--list --json` `ageDays` field. */
export function ageInDays(since: string, now: number = Date.now()): number {
  const stampMs = Date.parse(since);
  if (Number.isNaN(stampMs)) return 0;
  return Math.max(0, Math.floor((now - stampMs) / DAY_MS));
}

/** The `since YYYY-MM-DD (Nd)`/`(today)` words and the today/`Nd` choice — the one wording
 * home for an entry's age, so the `ageSuffix` tail and the dashboard's parallel age arrays
 * cannot drift. `date` is the already-parsed stamp. */
export function ageText(date: string, now: number = Date.now()): string {
  const n = ageInDays(date, now);
  return `since ${date} (${n === 0 ? "today" : `${n}d`})`;
}

/** The ` · since YYYY-MM-DD (Nd)`/`(today)` tail a listing line gains for its entry's filing
 * stamp — the tail form of ageText (the one wording home for an entry's age), so the
 * plans/bugs list (entryAgeSuffix, stamp parsed by filingDate) and the questions list
 * (questionAgeSuffix, parsed by questionFilingDate) cannot drift. `date` is the already-parsed
 * stamp; the caller returns `""` for an undated heading. */
export function ageSuffix(date: string, now: number = Date.now()): string {
  return ` · ${ageText(date, now)}`;
}

/** The ` · since YYYY-MM-DD (Nd)`/`(today)` tail an entry's listing line gains when its heading
 * parses a filing stamp, else `""` — rendered through ageSuffix (built on ageText), the one
 * place the age is worded (shared with the questions list's questionAgeSuffix). */
export function entryAgeSuffix(title: string, now: number = Date.now()): string {
  const since = filingDate(title);
  return since === null ? "" : ageSuffix(since, now);
}

/** Planned features: the `### ` headings under PLANS.md's `## Planned` section. Missing or
 * unreadable → []. */
export function plannedPlans(root: string): string[] {
  return sectionEntries(root, "PLANS.md", "Planned").map((e) => e.title);
}

/** The finished entries of a live backlog file, newest first: its own finished section's
 * (normally none — tumwater moves a finished entry to the archive as the change that finished it
 * commits) followed by its archive file's (plans/backlog-archive.md). Both reads are stat-cached
 * like every section read here. `maxCopy` caps the archive clone (the unbounded one) to the
 * newest `maxCopy` entries; the live section stays uncapped (it is the small, often-empty file),
 * and the result is sliced to the newest `maxCopy`, so a caller that asks for a bound gets one
 * even when the live section alone holds more. */
function finishedEntries(root: string, file: "PLANS.md" | "BUGS.md", maxCopy?: number): BacklogEntry[] {
  const { section, archive } = finishedArchiveOf(file);
  const entries = [...sectionEntries(root, file, section), ...sectionEntries(root, archive, section, maxCopy)];
  return maxCopy === undefined ? entries : entries.slice(0, maxCopy);
}

/** The files a live backlog file's finished entries sit in: the file itself, then its archive.
 * The per-day date reads below are per file, so the report walks both. */
export function finishedFiles(file: "PLANS.md" | "BUGS.md"): [string, string] {
  return [file, finishedArchiveOf(file).archive];
}

/** Done plans: the `### ` headings under `## Done` in PLANS.md and PLANS-DONE.md — the finished
 * views, which keep a retired entry visible with its audit body ("No duplicate plans" part 1/6);
 * counting BUILT plans only is the report's job through DONE_DATE_RE, not this reader's. The
 * bootstrap gate (src/gates/bootstrap-gates.ts) counts these to decide when to latch bootstrap
 * complete; the stat-keyed cache means unchanged files cost one syscall each per poll, not a
 * re-read. */
export function donePlans(root: string): string[] {
  return finishedEntries(root, "PLANS.md").map((e) => e.title);
}

/** Done plans as entries (title and body), newest first. `maxCopy` (a positive integer) returns
 * only the newest `maxCopy` as a copy — the archive clone is capped to that, so a per-poll
 * dashboard that shows a bounded count does not re-clone the archive's whole list on every poll;
 * the full parse is still cached, and a capped read of an unchanged file costs one stat plus a
 * `maxCopy`-sized copy instead of a whole-list copy. Omit it for a cold reader that iterates
 * every entry (the report, the doctor). */
export function donePlanEntries(root: string, maxCopy?: number): BacklogEntry[] {
  return finishedEntries(root, "PLANS.md", maxCopy);
}

/** Fixed bugs as entries (title and body), newest first. `maxCopy` caps the archive clone to
 * the newest `maxCopy` entries, as donePlanEntries does — for the per-poll dashboard. */
export function fixedBugEntries(root: string, maxCopy?: number): BacklogEntry[] {
  return finishedEntries(root, "BUGS.md", maxCopy);
}

/** Open bugs: the `### ` headings under BUGS.md's `## Open` section. Missing or unreadable →
 * []. */
export function openBugs(root: string): string[] {
  return sectionEntries(root, "BUGS.md", "Open").map((e) => e.title);
}

/** Open questions: the `### ` headings under QUESTIONS.md's `## Open` section — roles post
 * them when a decision is genuinely the user's (see plans/questions-outbox.md). Missing or
 * unreadable → []. */
export function openQuestions(root: string): string[] {
  return sectionEntries(root, "QUESTIONS.md", "Open").map((e) => e.title);
}

/** Planned features as full entries (title + body), in file order — `tumwater backlog`
 * and the GUI's /api/backlog endpoint read these. Missing or unreadable → []. */
export function plannedPlanEntries(root: string): BacklogEntry[] {
  return sectionEntries(root, "PLANS.md", "Planned");
}

/** Open bugs as full entries (title + body), in file order. Missing or unreadable → []. */
export function openBugEntries(root: string): BacklogEntry[] {
  return sectionEntries(root, "BUGS.md", "Open");
}

/** Open questions as full entries (title + body), in file order. Missing or unreadable → []. */
export function openQuestionEntries(root: string): BacklogEntry[] {
  return sectionEntries(root, "QUESTIONS.md", "Open");
}

/** The open-question titles of a QUESTIONS.md content string — the same fence-aware `## Open`
 * parse (parseEntryDetails) openQuestions reads from disk, so a content source that is not a
 * worktree file (main's committed copy, read through `git show`) counts and names exactly as
 * the on-disk readers do. Empty content or a missing section yields []. */
export function openQuestionsFromText(md: string): string[] {
  return parseEntryDetails(md, "Open").map((e) => e.title);
}

/** Answered questions as full entries (title + body), in file order — oldest first, since
 * tryAnswerQuestion appends. Missing or unreadable → []. */
export function answeredQuestionEntries(root: string): BacklogEntry[] {
  return sectionEntries(root, "QUESTIONS.md", "Answered");
}

/** The newest `count` answered questions, newest first, without cloning the archive's whole
 * section: the file appends, so the tail of the parsed list is the newest rows — one stat +
 * one parse per change, a `count`-sized copy per call. `tail` serves the dashboard's per-poll
 * summaries; the full file order above stays the cold-reader contract. */
export function answeredQuestionTail(root: string, count: number): BacklogEntry[] {
  return sectionEntriesTail(root, "QUESTIONS.md", "Answered", count);
}

/** Whether an entry's heading or body contains `pattern`, ignoring case: the one matcher behind
 * the finished-entry lists' `--grep`. */
export function entryMatches(entry: BacklogEntry, pattern: string): boolean {
  return `${entry.title}\n${entry.body}`.toLowerCase().includes(pattern.toLowerCase());
}

/** The backlog as one machine-readable document: the three entry arrays the Markdown renderer
 * and the GUI's /api/backlog endpoint serve, so `tumwater backlog --json` prints the same data
 * every surface reads (status --json's "print the endpoint's payload" pattern). Each array keeps
 * file order and {title, body} verbatim, and a missing or unreadable file degrades to [] like the
 * individual readers — a bare directory yields the all-empty object, never an error. */
export function backlogPayload(root: string): {
  plans: BacklogEntry[];
  bugs: BacklogEntry[];
  questions: BacklogEntry[];
} {
  return {
    plans: plannedPlanEntries(root),
    bugs: openBugEntries(root),
    questions: openQuestionEntries(root),
  };
}

/** The payload's shape, named for the Markdown renderer (backlog-render.ts) that consumes
 * the same collection the JSON document prints — one definition, two consumers. */
export type BacklogPayload = ReturnType<typeof backlogPayload>;
