/** The in-lock repairs' shared tail: the stray-placeholder repair
 * (merge-stray-placeholders.ts), the archive-duplicate repair (merge-readded-archives.ts), the
 * planned-twin repair (merge-readded-planned.ts) and the finished-replay repair
 * (merge-readded-finished.ts) each read the landing diff for one file, plan a repair from it,
 * write the repaired file into the merge worktree, stage it, and amend the head so the
 * fast-forward lands the repair, and a step that throws must restore the path so the merge
 * proceeds exactly as before — a failed repair never blocks a merge. One helper owns the diff
 * read, the plan step, and the amend-and-restore sequence, so the repairs' behavior cannot drift
 * apart. The re-add passes also share their pure steps — the two surplus passes (archive,
 * planned) share the identity-key counting, the surplus diff and the replayed-block walk, and
 * all three share the entry-block removal — so the passes' counting and dropping cannot drift
 * apart. Pure git argv, one atomic write, and markdown text walks — no model run. */

import path from "node:path";
import {
  actionableEntryRanges,
  type ActionableEntryRange,
} from "../backlog/backlog-index-data.js";
import { writeTextAtomic } from "../files/files.js";
import { commitAuthorArgs, committerIdentArgs, git, gitTry } from "../git/git-run.js";

/** Write `text` to `relPath` in the merge worktree at `wt`, stage it, and amend the head with
 * --allow-empty — a repair whose whole content was dropped leaves nothing to commit, and git
 * refuses an amend that empties its commit; the empty commit still fast-forwards, and an empty
 * diff is exempt from the post-merge review. Any step that throws restores the path to the
 * post-rebase head (index and worktree) and returns false, so the merge proceeds exactly as
 * before the repair pass — the repair's content may land, which the main watch reports, but a
 * failed repair never turns a mergeable change into a blocked one. True when the amended head
 * holds the repair. */
export async function amendRepairedFile(
  wt: string,
  relPath: string,
  text: string,
): Promise<boolean> {
  try {
    writeTextAtomic(path.join(wt, relPath), text);
    await git(wt, "add", "--", relPath);
    await git(
      wt,
      ...(await committerIdentArgs(wt)),
      "commit",
      "--amend",
      "--allow-empty",
      "--no-edit",
      ...commitAuthorArgs(),
    );
    return true;
  } catch {
    // Restore the post-rebase tree (index and worktree) so the merge proceeds exactly as
    // before this pass.
    await gitTry(wt, "checkout", "HEAD", "--", relPath);
    return false;
  }
}

/** The three in-lock repairs' shared post-gate tail: read the landing diff (main tip → HEAD) for
 * one file, hand it to the caller's repair plan, and when the plan finds a repair, write it with
 * amendRepairedFile and return the repaired items' titles. [] — the merge proceeds exactly as
 * before — when git could not produce the diff, the plan found nothing this change's diff
 * reaches, or the amend could not complete (amendRepairedFile restores the tree in that arm).
 * Each repair keeps its own pre-diff gates at its call site, so the common case — nothing to
 * repair — costs the gate's read and no diff. Four call sites: dropStrayPlaceholders,
 * dropReaddedArchiveCopies, dropReaddedPlannedCopies and dropReaddedFinishedCopies. */
export async function repairFromMergeDiff(
  wt: string,
  mainTip: string,
  relPath: string,
  plan: (diff: string) => { text: string; titles: string[] } | null,
): Promise<string[]> {
  const diff = await gitTry(wt, "diff", mainTip, "HEAD", "--", relPath);
  if (diff === null) return []; // git could not produce the diff: leave the tree alone
  const repair = plan(diff);
  if (repair === null) return []; // the plan found nothing this change's diff reaches
  const amended = await amendRepairedFile(wt, relPath, repair.text);
  if (!amended) return []; // the amend could not complete: the tree is restored, the merge proceeds
  return repair.titles;
}

/** The keys `head` holds more copies of than `main` does — key to the number of extra copies,
 * restricted to keys `main` already holds at least once: a key main never held is new work the
 * change adds, never a re-add (the `had > 0` rule `readdedHeadings` applies, so a change that
 * adds an identity's first copy drops nothing). The two re-add passes' shared surplus step:
 * each pass computes its own count maps — the archive repair's collapsed-title keys, the
 * planned-twin repair's entry-key and series-part identities — and the diff is the same.
 * Readers: readdedCounts in merge-readded-archives.ts and merge-readded-planned.ts. */
export function surplusOverMain(
  head: ReadonlyMap<string, number>,
  main: ReadonlyMap<string, number>,
): Map<string, number> {
  const surplus = new Map<string, number>();
  for (const [key, n] of head) {
    const had = main.get(key) ?? 0;
    if (had > 0 && n > had) surplus.set(key, n - had);
  }
  return surplus;
}

/** The identity keys of `md`'s section's entries to their counts, in first-appearance order —
 * the two surplus re-add passes' shared counting step, whose maps feed the surplus diff,
 * surplusOverMain: the archive repair keys each heading by its whitespace-collapsed title, the
 * planned-twin repair by its entry key and series part label. Fence-aware through the shared
 * entry walk: a heading inside a code block is quoted content, never structure.
 * Readers: readdedCounts in merge-readded-archives.ts and merge-readded-planned.ts. */
export function countEntryKeys(
  md: string,
  section: string,
  keysOf: (title: string) => string[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const e of actionableEntryRanges(md, section)) {
    for (const key of keysOf(e.title)) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/** The entry blocks of `headText`'s section the landing diff replayed: blocks whose identity
 * keys the surplus holds at least one of and whose lines the diff's added ranges overlap, in
 * file order — the surplus is spent one block at a time, and a dropped block spends one of
 * every identity it belongs to, so a key main already duplicates keeps main's copies and drops
 * only what the change pasted. The two surplus re-add passes' shared dropping step.
 * Readers: dropReaddedForArchive in merge-readded-archives.ts and repairReaddedPlannedCopies
 * in merge-readded-planned.ts. */
export function replayedBlocks(
  headText: string,
  section: string,
  added: readonly [number, number][],
  surplus: ReadonlyMap<string, number>,
  keysOf: (title: string) => string[],
): ActionableEntryRange[] {
  const left = new Map(surplus);
  const out: ActionableEntryRange[] = [];
  for (const e of actionableEntryRanges(headText, section)) {
    const keys = keysOf(e.title);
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

/** `headText` with each entry block's lines removed — the re-add passes' shared removal
 * step. An entry's range ends at the line before the next heading, so the blank line that
 * separates it from the next entry leaves with it and the file keeps its one-blank-line shape;
 * the last entry's range stops at the last real line, so a trailing newline survives.
 * Readers: dropReaddedForArchive in merge-readded-archives.ts,
 * repairReaddedPlannedCopies in merge-readded-planned.ts and repairReaddedFinishedCopies in
 * merge-readded-finished.ts. */
export function removeBlocks(
  headText: string,
  blocks: readonly ActionableEntryRange[],
): string {
  const lines = headText.split("\n");
  const drop = new Set<number>();
  for (const e of blocks) for (let i = e.start - 1; i < e.end; i++) drop.add(i);
  return lines.filter((_, i) => !drop.has(i)).join("\n");
}
