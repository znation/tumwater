/** The in-lock repair for the live planned twin (PLANS.md's `## Planned`, planned 2026-12-19
 * by the plan role): a change authored on a base behind main can replay a `## Planned`
 * heading main's tip already holds — the plan run's rebuild copied PLANS.md from a newer tip
 * than its git base, the 2026-12-15 incident's shape — git applies the pasted block as its own
 * hunk with no conflict, every diff rule judges the change against the base it was authored
 * on, and the merge keeps both copies: the claim queue offers the same entry twice, two
 * feature instances can build the same file, and the live-planned-duplicates scan detects the
 * twin only after main moves, so today the twin lands and a role retires it by hand.
 * `mergeToMain` runs this between the in-lock rebase and the fast-forward, the third pass of
 * the repair family: when the rebased tree holds a `## Planned` heading more often than
 * main's tip does, the entry blocks the landing diff (main tip → HEAD) replayed are dropped
 * from the tree — in file order and at most the surplus per identity — and the head is
 * amended, so main fast-forwards to a clean queue and the scan has nothing to find. The
 * grouping is the scan's exactly, not a third identity: each entry is keyed by `entryKey`
 * (stamp-removed, whitespace-collapsed, lowercased) and, for a series title, by `partKey` of
 * its `seriesPart` — the two identity spaces `duplicatePlannedEntries` pushes each entry
 * into — so a byte-identical re-add, a re-add under a drifted stamp, and two copies sharing
 * one part label under different titles all group, and a dropped block decrements the surplus
 * of every identity it belongs to. Main's own copies are never touched, a heading main never
 * held is new work (the had-before rule `readdedHeadings` applies), and a repair that cannot
 * complete restores the tree and lets the merge proceed as before: a failed repair never
 * blocks a merge into a livelock. Pure markdown reading and git argv only — no model run. */

import path from "node:path";
import {
  actionableEntryRanges,
  type ActionableEntryRange,
} from "../backlog/backlog-index-data.js";
import { entryKey, partKey, seriesPart } from "../backlog/backlog-parts.js";
import { readRegularTextOrNull } from "../files/files.js";
import { fileContentAt } from "../git/git.js";
import { addedLineRanges } from "./merge-readded-archives.js";
import { repairFromMergeDiff } from "./merge-repair.js";

/** The live queue file the repair reads, and the section its entries live under. */
const PLANNED_FILE = "PLANS.md";
const PLANNED_SECTION = "Planned";

/** One file's repair: its repaired text and the titles of the entries whose blocks were
 * dropped. */
interface PlannedRepair {
  text: string;
  titles: string[];
}

/** The identity spaces a `## Planned` entry title belongs to — the two pushes
 * `duplicatePlannedEntries` makes per entry: the entry key (`entryKey`) and, for a series
 * title, its part label (`seriesPart` → `partKey`). A pair sharing either is a duplicate
 * group, so a dropped block spends the surplus of every identity it belongs to. */
function identityKeys(title: string): string[] {
  const keys = [entryKey(title)];
  const part = seriesPart(title);
  if (part !== null) keys.push(partKey(part.series, part.part));
  return keys;
}

/** Each `## Planned` entry's identity keys to their count in `md`, in first-appearance
 * order. Fence-aware through the shared entry walk: a `### ` line inside a code block is
 * quoted content, never an entry — the same walk the archive repair's counts read. */
function identityCounts(md: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const e of actionableEntryRanges(md, PLANNED_SECTION)) {
    for (const key of identityKeys(e.title)) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/** The identity keys `headText` holds more often than `mainText` does — key to the number of
 * extra copies — restricted to keys main already holds at least once: a key main never held is
 * new work the change adds, never a re-add (the `had > 0` rule `readdedHeadings` applies, so
 * a change that plans the queue's first entry drops nothing). */
function readdedCounts(headText: string, mainText: string): Map<string, number> {
  const head = identityCounts(headText);
  const main = identityCounts(mainText);
  const surplus = new Map<string, number>();
  for (const [key, n] of head) {
    const had = main.get(key) ?? 0;
    if (had > 0 && n > had) surplus.set(key, n - had);
  }
  return surplus;
}

/** The entry blocks of `headText`'s `## Planned` the landing diff replayed: blocks whose
 * identities are over main's count by at least one and whose lines the diff's added ranges
 * overlap, in file order, at most `surplus` per identity — the surplus is spent one block at a
 * time, and a dropped block decrements every identity it belongs to, mirroring the archive
 * repair's spend, so a key main already duplicates keeps main's copies and drops only what
 * the change pasted. */
function replayedBlocks(
  headText: string,
  added: readonly [number, number][],
  surplus: ReadonlyMap<string, number>,
): ActionableEntryRange[] {
  const left = new Map(surplus);
  const out: ActionableEntryRange[] = [];
  for (const e of actionableEntryRanges(headText, PLANNED_SECTION)) {
    const keys = identityKeys(e.title);
    if (!keys.some((key) => (left.get(key) ?? 0) > 0)) continue;
    // The diff did not add this copy — it is one main already holds, so it stays.
    if (!added.some(([a, b]) => e.start <= b && e.end >= a)) continue;
    out.push(e);
    // Every identity the block belongs to spends one; a key already at zero goes negative and
    // reads as spent, so the surplus never drops below what main's copies still hold.
    for (const key of keys) left.set(key, (left.get(key) ?? 0) - 1);
  }
  return out;
}

/** `headText` with each block's lines removed. An entry's range ends at the line before the
 * next heading, so the blank line that separates it from the next entry leaves with it and
 * the file keeps its one-blank-line shape; the last entry's range stops at the last real
 * line, so a trailing newline survives — the archive repair's removal, same walk. */
function removeBlocks(headText: string, blocks: readonly ActionableEntryRange[]): string {
  const lines = headText.split("\n");
  const drop = new Set<number>();
  for (const e of blocks) for (let i = e.start - 1; i < e.end; i++) drop.add(i);
  return lines.filter((_, i) => !drop.has(i)).join("\n");
}

/** The pure repair over the queue file's post-rebase text: the blocks `replayedBlocks` names
 * are removed, and the repaired text returned with the dropped entries' titles, or null when
 * nothing is repairable — the common case, which costs the two counts and one walk and
 * nothing else. */
export function repairReaddedPlannedCopies(
  headText: string,
  mainText: string,
  added: readonly [number, number][],
): PlannedRepair | null {
  const surplus = readdedCounts(headText, mainText);
  if (surplus.size === 0) return null;
  const blocks = replayedBlocks(headText, added, surplus);
  // Surplus without a pasted block to name: copies main already holds, left be.
  if (blocks.length === 0) return null;
  return { text: removeBlocks(headText, blocks), titles: blocks.map((b) => b.title) };
}

/** Drop from the rebased worktree at `wt` every `## Planned` heading the change's landing
 * diff re-adds past what main's tip at `mainTip` already holds, amending the head so the
 * fast-forward lands a clean queue. Returns the dropped entries' titles, empty when the tree
 * needed no repair — the common case — or the queue file is missing from the tree or a
 * symlink the read never follows, or main's tip never held the file, or the repair could not
 * complete (the tree is restored to the post-rebase head either way, so a failed repair never
 * blocks the merge). Callers run this under the merge lock, between `rebaseOntoMain` and the
 * fast-forward, where main's tip cannot move. */
export async function dropReaddedPlannedCopies(wt: string, mainTip: string): Promise<string[]> {
  const target = path.join(wt, PLANNED_FILE);
  // lstat, never follow (INV-G3): a symlinked queue file reads as absent, so a link
  // at the path cannot pull an outside file's text into the commit that lands on main.
  const headText = readRegularTextOrNull(target);
  if (headText === null) return []; // no regular file in the tree — nothing to dedupe
  const mainText = await fileContentAt(wt, mainTip, PLANNED_FILE);
  if (mainText === "") return []; // main never held the queue: every heading is new work
  // The shared tail reads the landing diff (main tip → HEAD), hands it to the pure seam, and
  // amends the head when the seam finds a repair; a step that fails restores the tree.
  return repairFromMergeDiff(wt, mainTip, PLANNED_FILE, (diff) =>
    repairReaddedPlannedCopies(headText, mainText, addedLineRanges(diff)),
  );
}
