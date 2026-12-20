/** The in-lock repair for the finished-work replay (PLANS.md, planned 2026-12-20 by the plan
 * role): a change authored on a base behind main can replay a live backlog heading main's tip
 * archive already holds as finished. The three earlier repair passes' had-before rule counts a
 * key against main's live section, so an entry main moved into PLANS-DONE.md between the branch
 * base and the merge counts zero there and the replay reads as new work — measured,
 * surplusOverMain returns an empty surplus for exactly that pair while the same input fires when
 * main still holds the key — and the replay lands beside its done record: the design-doc-headers
 * shape (2026-12-14), where a stray sat on main as the first claim-queue entry.
 * duplicatePlanFinding's archive arm refuses the shape at staging and the live-archive-duplicates
 * scan guards after the fact, but both compare one tree at one moment and stay blind to the
 * concurrent-merge race. `mergeToMain` runs this between the in-lock rebase and the
 * fast-forward, the fourth pass of the repair family: it pairs each live section against its
 * archive exactly as the scan does — PLANS.md's `## Planned` against PLANS-DONE.md's `## Done`
 * under FINISHED_PLAN_RE, BUGS.md's `## Open` against BUGS-FIXED.md's `## Fixed` under
 * FIXED_DATE_RE — and drops the live blocks whose finishedKey a non-retired archive record holds
 * and the landing diff (main tip → HEAD) shows as added. No surplus computation joins: the
 * added-range overlap, not a had-before count, is what protects main's own copies — a copy main
 * already holds is context, never an added line — so a genuinely new entry is never dropped, a
 * retired archive twin stays (a re-plan of retired work is a reconsideration, the rule the
 * scan's archive arm applies), and a repair that cannot complete restores the tree and lets the
 * merge proceed as before: the scan backstops a landed stray, and a failed repair never blocks a
 * merge. Pure markdown reading and git argv only — no model run. */

import path from "node:path";
import { FINISHED_PLAN_RE, FIXED_DATE_RE, isRetiredTitle } from "../backlog/backlog.js";
import {
  actionableEntryRanges,
  type ActionableEntryRange,
} from "../backlog/backlog-index-data.js";
import { parseEntryDetails } from "../backlog/backlog-md.js";
import { readRegularTextOrNull } from "../files/files.js";
import { fileContentAt } from "../git/git.js";
import { finishedKey } from "../stage/stage-backlog-checks.js";
import { addedLineRanges } from "./merge-readded-archives.js";
import { repairFromMergeDiff, removeBlocks } from "./merge-repair.js";

/** One live-vs-archive pair — the pairing the live-archive-duplicates scan makes: the live file
 * and its live section, the archive file and its finished section, and the completion-date regex
 * the pair keys with. The scan's plans pair and bugs pair, as data this repair reads. */
interface FinishedPair {
  liveFile: string;
  liveSection: string;
  archiveFile: string;
  archiveSection: string;
  dateRe: RegExp;
}

/** The two pairs: PLANS.md's `## Planned` against PLANS-DONE.md's `## Done` under
 * FINISHED_PLAN_RE, and BUGS.md's `## Open` against BUGS-FIXED.md's `## Fixed` under
 * FIXED_DATE_RE. */
const FINISHED_PAIRS: readonly FinishedPair[] = [
  {
    liveFile: "PLANS.md",
    liveSection: "Planned",
    archiveFile: "PLANS-DONE.md",
    archiveSection: "Done",
    dateRe: FINISHED_PLAN_RE,
  },
  {
    liveFile: "BUGS.md",
    liveSection: "Open",
    archiveFile: "BUGS-FIXED.md",
    archiveSection: "Fixed",
    dateRe: FIXED_DATE_RE,
  },
];

/** One file's repair: its repaired text and the titles of the entries whose blocks were
 * dropped. */
interface FinishedRepair {
  text: string;
  titles: string[];
}

/** The finished identity set main's tip archive holds: every non-retired archive record's
 * finishedKey — the identity the scan's archive arm and duplicatePlanFinding's archive arm match
 * with, so the match is the archive's finished identity exactly and no part-key space joins. A
 * retired record is skipped: a retired plan was never built, so re-planning it is a
 * reconsideration, not finished work re-added. */
function finishedHeld(archiveText: string, pair: FinishedPair): Set<string> {
  const held = new Set<string>();
  for (const e of parseEntryDetails(archiveText, pair.archiveSection)) {
    if (isRetiredTitle(e.title)) continue;
    held.add(finishedKey(e.title, pair.dateRe));
  }
  return held;
}

/** The pure repair over the live file's post-rebase text: the blocks whose finishedKey the
 * archive holds and whose lines the landing diff's added ranges overlap are removed, and the
 * repaired text returned with the dropped entries' titles, or null when nothing is repairable —
 * the common case, which costs the archive walk and one live walk and nothing else. The pair is
 * the table row whose dateRe is this regex: the two constants are distinct objects, so identity
 * finds the row, and a regex that keys no pair repairs nothing. */
export function repairReaddedFinishedCopies(
  liveText: string,
  archiveText: string,
  dateRe: RegExp,
  added: readonly [number, number][],
): FinishedRepair | null {
  const pair = FINISHED_PAIRS.find((p) => p.dateRe === dateRe);
  if (pair === undefined) return null;
  const held = finishedHeld(archiveText, pair);
  if (held.size === 0) return null; // the archive holds no finished record: nothing to replay against
  const blocks: ActionableEntryRange[] = [];
  for (const e of actionableEntryRanges(liveText, pair.liveSection)) {
    if (!held.has(finishedKey(e.title, pair.dateRe))) continue;
    // The diff did not add this block — it is one main already holds, so it stays: the
    // added-range overlap, not a count, is what protects main's own copies.
    if (!added.some(([a, b]) => e.start <= b && e.end >= a)) continue;
    blocks.push(e);
  }
  if (blocks.length === 0) return null;
  return { text: removeBlocks(liveText, blocks), titles: blocks.map((b) => b.title) };
}

/** Drop from the rebased worktree at `wt` every live backlog heading main's tip archive at
 * `mainTip` already holds as finished and the change's landing diff re-adds, amending the head
 * per pair so the fast-forward lands a clean backlog. Returns the dropped entries' titles, empty
 * when the tree needed no repair — the common case, which costs one `git show` per archive file
 * the worktree's live files pair with and nothing else. A live file missing from the tree or a
 * symlink the read never follows reads as absent (INV-G3), and an archive missing from main's
 * tip fires nothing — every heading is new work. Callers run this under the merge lock, between
 * `rebaseOntoMain` and the fast-forward, where main's tip cannot move. */
export async function dropReaddedFinishedCopies(wt: string, mainTip: string): Promise<string[]> {
  const dropped: string[] = [];
  for (const pair of FINISHED_PAIRS) {
    const target = path.join(wt, pair.liveFile);
    // lstat, never follow (INV-G3): a symlinked queue file reads as absent, so a link
    // at the path cannot pull an outside file's text into the commit that lands on main.
    const liveText = readRegularTextOrNull(target);
    if (liveText === null) continue; // no regular file in the tree — nothing to repair
    const archiveText = await fileContentAt(wt, mainTip, pair.archiveFile);
    if (archiveText === "") continue; // main never held the archive: every heading is new work
    // The shared tail reads the landing diff (main tip → HEAD), hands it to the pure repair, and
    // amends the head when the repair finds something; a step that fails restores the tree.
    dropped.push(
      ...(await repairFromMergeDiff(wt, mainTip, pair.liveFile, (diff) =>
        repairReaddedFinishedCopies(liveText, archiveText, pair.dateRe, addedLineRanges(diff)),
      )),
    );
  }
  return dropped;
}
