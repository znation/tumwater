/** Guards the live backlog against the archives: a `## Planned` entry in PLANS.md (or a
 * `## Open` entry in BUGS.md) whose stamp-insensitive finished identity — `finishedKey` with
 * FINISHED_PLAN_RE / FIXED_DATE_RE, the identity duplicatePlanFinding's archive arm and
 * refiledFixedBugFinding use — matches a non-retired `## Done` record in PLANS-DONE.md (or a
 * `## Fixed` record in BUGS-FIXED.md) is finished work re-listed as live work. The class is real
 * twice over: the 2026-11-23 incident (a plan re-added under `## Planned` a plan another run had
 * merged and archived) and the 2026-11-22 incident (a selfcheck re-filed under `## Open` a bug
 * fixed and archived 100 minutes earlier). The guards those incidents produced are staging
 * findings — duplicatePlanFinding's archive arm and refiledFixedBugFinding each compare one
 * change's head against the archive at staging time — so a duplicate that lands by a
 * concurrent-merge race survives on main until a role happens to notice: on 2026-12-14 the
 * design-doc-headers entry landed beside its archived done record and sat on main as the first
 * entry in the claim queue. This scan reads the four backlog files and fails whenever a live
 * section re-lists an entry the archive holds, so the next duplicate reddens the budgeted gate
 * and main's full check within the hour. Green on the tree today — the 2026-12-14 retirement
 * moved the only live duplicate under `## Done` with its retired stamp — and it needs no
 * exemption list. It reads the backlog files, never writing them, so it ranks as a scanner and
 * joins POLICY_SCANS in test/affected-tests.ts and the pin's scans list in
 * test/affected-tests.test.ts (INV-DB1). */
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { policyOffenderLine, reportPolicyOffenders } from "../src/build/policy-offenders.js";
import { FINISHED_PLAN_RE, FIXED_DATE_RE, isRetiredTitle } from "../src/backlog/backlog.js";
import { parseEntryDetails } from "../src/backlog/backlog-md.js";
import { finishedKey } from "../src/stage/stage-backlog-checks.js";
import { truncate } from "../src/text/text.js";
import { fileUnder, repoRoot } from "./helpers/repo-root.js";

/** One live-vs-archive pair: the live file and its live section, the archive file and its
 * finished section, and the completion-date regex the pair keys with — FINISHED_PLAN_RE for
 * plans (done or retired with a date), FIXED_DATE_RE for bugs (re-landed, fixed, closed or
 * resolved with a date). Pure data, so a test can feed it planted markdown. */
interface ArchivePair {
  liveFile: string;
  liveSection: string;
  archiveFile: string;
  archiveSection: string;
  dateRe: RegExp;
}

/** The plans pair: PLANS.md's `## Planned` against PLANS-DONE.md's `## Done`. */
const PLAN_PAIR: ArchivePair = {
  liveFile: "PLANS.md",
  liveSection: "Planned",
  archiveFile: "PLANS-DONE.md",
  archiveSection: "Done",
  dateRe: FINISHED_PLAN_RE,
};

/** The bugs pair: BUGS.md's `## Open` against BUGS-FIXED.md's `## Fixed`. */
const BUG_PAIR: ArchivePair = {
  liveFile: "BUGS.md",
  liveSection: "Open",
  archiveFile: "BUGS-FIXED.md",
  archiveSection: "Fixed",
  dateRe: FIXED_DATE_RE,
};

/** The findings for one live-vs-archive pair: every live entry whose finished identity — the
 * heading minus its completion stamp and its `(planned …)`/`(found …)` parenthetical,
 * whitespace-collapsed (finishedKey) — a non-retired archive entry already holds. Retired
 * archive entries are skipped: a retired plan was never built, so re-planning it is a
 * reconsideration, not finished work re-added (the rule duplicatePlanFinding's archive arm
 * applies). Each finding names the live entry and the archive record. Pure, so a test can feed
 * it planted markdown. */
function liveArchiveDuplicateFindings(liveMd: string, archiveMd: string, pair: ArchivePair): string[] {
  const held = new Map<string, string>();
  for (const e of parseEntryDetails(archiveMd, pair.archiveSection)) {
    if (isRetiredTitle(e.title)) continue;
    const key = finishedKey(e.title, pair.dateRe);
    if (!held.has(key)) held.set(key, e.title);
  }
  const hits: string[] = [];
  for (const e of parseEntryDetails(liveMd, pair.liveSection)) {
    const archived = held.get(finishedKey(e.title, pair.dateRe));
    if (archived === undefined) continue;
    hits.push(
      `${pair.liveFile} "## ${pair.liveSection}" entry "${truncate(e.title, 160)}" is a duplicate ` +
        `of the archive: ${pair.archiveFile} holds "${truncate(archived, 160)}"`,
    );
  }
  return hits;
}

/** Planted live PLANS.md markdown: one `## Planned` entry. */
const PLANTED_PLANS = [
  "## Planned",
  "",
  "### Widget scanner: watch the widget window (planned 2026-12-13 by the plan role)",
  "",
  "**Goal.** The widget window is watched.",
  "",
].join("\n");

/** The same entry archived done under its own later stamp — the duplicate the scan fires on. */
const PLANTED_DONE = [
  "## Done",
  "",
  "### Widget scanner: watch the widget window (planned 2026-12-13 by the plan role) — done 2026-12-13 by the feature role",
  "",
].join("\n");

/** The same live entry reading a different title: a different finished identity. */
const PLANTED_PLANS_OTHER_TITLE = [
  "## Planned",
  "",
  "### Gadget counter: count the gadget clicks (planned 2026-12-13 by the plan role)",
  "",
].join("\n");

/** The archive twin carrying a retired stamp: a retired plan was never built. */
const PLANTED_DONE_RETIRED = [
  "## Done",
  "",
  "### Widget scanner: watch the widget window (planned 2026-12-13 by the plan role) — retired 2026-12-13 by the plan role",
  "",
].join("\n");

/** The 2026-12-19 shape: the live heading's stamp parenthetical holds a nested `(...)` the
 * stamp strip cannot cross, so the whole parenthetical stays in the finished key, and the
 * archive record was hand-transcribed one stray `)` of the live heading's `))` ending. */
const PLANTED_PLANS_NESTED = [
  "## Planned",
  "",
  "### Widget guard review (planned 2026-12-19 by the plan role; groups with (the 11-03 shape) all))",
  "",
].join("\n");

const PLANTED_DONE_NESTED = [
  "## Done",
  "",
  "### Widget guard review (planned 2026-12-19 by the plan role; groups with (the 11-03 shape) all) — done 2026-12-19 by the feature role",
  "",
].join("\n");

/** A series entry live under `## Planned` whose sibling part is archived: each part keys
 * differently, so the archived part is not a duplicate of the live one. */
const PLANTED_PLANS_PART = [
  "## Planned",
  "",
  "### Widget chain, part 1/2: the widget runs in process (planned 2026-12-13 by the plan role)",
  "",
].join("\n");

const PLANTED_DONE_PART = [
  "## Done",
  "",
  "### Widget chain, part 2/2: the widget ships in process (planned 2026-12-13 by the plan role) — done 2026-12-14 by the feature role",
  "",
].join("\n");

/** Planted live BUGS.md markdown: one `## Open` entry. */
const PLANTED_OPEN = [
  "## Open",
  "",
  "### The widget hums off-key when the window closes (found by the qa role 2026-12-13)",
  "",
].join("\n");

/** The same bug archived fixed under its own later stamp. */
const PLANTED_FIXED = [
  "## Fixed",
  "",
  "### The widget hums off-key when the window closes (found by the qa role 2026-12-13; fixed 2026-12-13 by the bugfix role)",
  "",
].join("\n");

/** An empty `## Open`: the skeleton placeholder, no entries. */
const EMPTY_OPEN = ["## Open", "", "_None yet._", ""].join("\n");

/** The finding the plans pair reports for the duplicate fixture: the live entry and the archive
 * record it re-lists, each under the stamp it carries. */
const DUPLICATE_OFFENDER =
  'PLANS.md "## Planned" entry "Widget scanner: watch the widget window (planned 2026-12-13 by the plan role)" ' +
  'is a duplicate of the archive: PLANS-DONE.md holds "Widget scanner: watch the widget window ' +
  '(planned 2026-12-13 by the plan role) — done 2026-12-13 by the feature role"';

/** The finding the nested-paren fixture reports: the live `))` ending and the archive
 * record's drifted `)` still key to one entry. */
const NESTED_OFFENDER =
  'PLANS.md "## Planned" entry "Widget guard review (planned 2026-12-19 by the plan role; ' +
  'groups with (the 11-03 shape) all))" is a duplicate of the archive: PLANS-DONE.md holds ' +
  '"Widget guard review (planned 2026-12-19 by the plan role; groups with (the 11-03 shape) ' +
  'all) — done 2026-12-19 by the feature role"';

/** The finding the bugs pair reports for the duplicate fixture. */
const BUG_DUPLICATE_OFFENDER =
  'BUGS.md "## Open" entry "The widget hums off-key when the window closes (found by the qa role 2026-12-13)" ' +
  'is a duplicate of the archive: BUGS-FIXED.md holds "The widget hums off-key when the window closes ' +
  '(found by the qa role 2026-12-13; fixed 2026-12-13 by the bugfix role)"';

const POLICY_TITLE = "no live backlog entry re-lists one the archive already holds";

test("this scan reports each offender on a machine-readable policy-offender line", () => {
  const line = policyOffenderLine(POLICY_TITLE, DUPLICATE_OFFENDER);
  assert.ok(line.startsWith(`tumwater-policy-offender\t${POLICY_TITLE}\t`), `contracted line: ${line}`);
  assert.ok(line.endsWith(DUPLICATE_OFFENDER), `contracted line: ${line}`);
});

test(POLICY_TITLE, () => {
  const root = repoRoot(path.dirname(fileURLToPath(import.meta.url)));
  const hits = [
    ...liveArchiveDuplicateFindings(fileUnder(root, "PLANS.md"), fileUnder(root, "PLANS-DONE.md"), PLAN_PAIR),
    ...liveArchiveDuplicateFindings(fileUnder(root, "BUGS.md"), fileUnder(root, "BUGS-FIXED.md"), BUG_PAIR),
  ];
  reportPolicyOffenders(
    POLICY_TITLE,
    hits,
    "the archive already holds this entry — remove the live copy (the archive is the record), " +
      "or retitle the live entry if the work is genuinely new",
  );
  assert.deepEqual(
    hits,
    [],
    `live backlog entries the archive already holds (retire the live copies):\n${hits.join("\n")}`,
  );
});

test("a planted `## Planned` entry sharing its finished identity with a `## Done` record fires, naming both", () => {
  assert.deepEqual(liveArchiveDuplicateFindings(PLANTED_PLANS, PLANTED_DONE, PLAN_PAIR), [DUPLICATE_OFFENDER]);
});

test("the same live entry reading a different title fires nothing", () => {
  assert.deepEqual(liveArchiveDuplicateFindings(PLANTED_PLANS_OTHER_TITLE, PLANTED_DONE, PLAN_PAIR), []);
});

test("a live entry whose archive twin carries a retired stamp fires nothing", () => {
  assert.deepEqual(liveArchiveDuplicateFindings(PLANTED_PLANS, PLANTED_DONE_RETIRED, PLAN_PAIR), []);
});

test("a stamp parenthetical holding a nested `(...)` and an archive record drifted by one stray `)` fire", () => {
  assert.deepEqual(liveArchiveDuplicateFindings(PLANTED_PLANS_NESTED, PLANTED_DONE_NESTED, PLAN_PAIR), [NESTED_OFFENDER]);
});

test("a `### <Series>, part i/n` entry live whose sibling part is archived fires nothing", () => {
  assert.deepEqual(liveArchiveDuplicateFindings(PLANTED_PLANS_PART, PLANTED_DONE_PART, PLAN_PAIR), []);
});

test("the BUGS pair fires for an `## Open` entry keyed like a `## Fixed` record", () => {
  assert.deepEqual(liveArchiveDuplicateFindings(PLANTED_OPEN, PLANTED_FIXED, BUG_PAIR), [BUG_DUPLICATE_OFFENDER]);
});

test("an empty `## Open` reports nothing", () => {
  assert.deepEqual(liveArchiveDuplicateFindings(EMPTY_OPEN, PLANTED_FIXED, BUG_PAIR), []);
});
