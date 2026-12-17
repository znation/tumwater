/** The in-lock repair for the stale-base archive duplicate (BUGS.md, found by the operator
 * 2026-12-15): a change authored on a base behind main can replay, onto main's tip, a commit
 * that adds a `### ` heading to PLANS-DONE.md or BUGS-FIXED.md the archive already holds —
 * git applies the pasted block as its own hunk with no conflict, the merge's diff rules judged
 * the change against the base it was authored on, and the duplicate lands on main with the
 * main watch's warning as the only response. `mergeToMain` runs this between the in-lock
 * rebase and the fast-forward: for each finished archive, when the rebased tree holds a
 * section heading more often than main's tip does, the copies the change's landing diff added
 * are dropped from the tree and the head amended, so main fast-forwards to a clean archive.
 * Main's own copies are never touched — a copy the diff does not show as added stays — and a
 * heading main never held is new work, never re-added (the same had-before rule
 * `readdedHeadings` applies). A repair that cannot complete (git could not produce the diff,
 * the amend failed) restores the tree and lets the merge proceed as before: the duplicate
 * may land, which is what the main watch reports, but a failed repair never blocks a merge
 * into a livelock. Pure markdown reading and git argv only — no model run. */

import path from "node:path";
import { FINISHED_ARCHIVES, type FinishedArchive } from "../backlog/backlog-md.js";
import { actionableEntryRanges, type ActionableEntryRange } from "../backlog/backlog-index-data.js";
import { readRegularTextOrNull, writeTextAtomic } from "../files/files.js";
import { fileContentAt } from "../git/git.js";
import { commitAuthorArgs, committerIdentArgs, git, gitTry } from "../git/git-run.js";
import { collapseWhitespace } from "../text/text.js";

/** A unified-diff hunk header: the new-side start line is what the added-line ranges count
 * from (the `,len` half is unused — runs of added lines close on context or the next hunk). */
const HUNK_RE = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** The 1-based inclusive new-file line ranges a diff's `+` lines occupy, one per run of
 * consecutive added lines — what the landing diff adds to the file, in the file's own
 * numbering. A `-` line between two `+` runs does not break the run (it consumes no new-side
 * line); a context line, the next hunk header, or a new `diff --git` section does. Header
 * lines (`index`, `---`, `+++`) sit outside hunks, so a content line that itself starts
 * with `+++` is read as added content, never as a header — while a typechange's two file
 * sections (deletion side, then creation side) keep their between-section headers out of
 * the counts by closing the hunk at each `diff --git` line. */
export function addedLineRanges(diff: string): [number, number][] {
  const out: [number, number][] = [];
  let inHunk = false;
  let newLine = 0;
  let open: [number, number] | null = null;
  const close = (): void => {
    if (open !== null) out.push(open);
    open = null;
  };
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) {
      close();
      inHunk = false; // a new file section: its header lines are not hunk content
      continue;
    }
    if (line.startsWith("@@ ")) {
      close();
      const m = HUNK_RE.exec(line);
      inHunk = m !== null;
      newLine = m === null ? 0 : Number(m[1]) - 1;
      continue;
    }
    if (!inHunk) continue;
    if (line.startsWith("+")) {
      newLine++;
      if (open === null) open = [newLine, newLine];
      else open[1] = newLine;
      continue;
    }
    if (line.startsWith("-") || line.startsWith("\\")) continue; // no new-side line consumed
    close(); // a context line sits between added runs
    newLine++;
  }
  close();
  return out;
}

/** Each finished archive section's `### ` heading keys (whitespace-collapsed, the identity
 * `archiveKey` and `readdedHeadings` share) to their count in `md`, in first-appearance
 * order. Fence-aware through the shared entry walk: a heading inside a code block is quoted
 * content, never structure. */
function headingKeyCounts(md: string, section: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const e of actionableEntryRanges(md, section)) {
    const key = collapseWhitespace(e.title);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/** The heading keys `headText` holds more often than `mainText` does — key to the number of
 * extra copies — restricted to keys main already holds at least once: a heading main never
 * held is new work the change adds, never a re-add (the `had > 0` rule `readdedHeadings`
 * applies, so a change that finishes the first entry of an empty archive drops nothing). */
function readdedCounts(headText: string, mainText: string, section: string): Map<string, number> {
  const head = headingKeyCounts(headText, section);
  const main = headingKeyCounts(mainText, section);
  const surplus = new Map<string, number>();
  for (const [key, n] of head) {
    const had = main.get(key) ?? 0;
    if (had > 0 && n > had) surplus.set(key, n - had);
  }
  return surplus;
}

/** The entry blocks of `headText`'s finished section the landing diff replayed: blocks whose
 * key is over main's count by at least one and whose lines the diff's added ranges overlap,
 * in file order, at most `surplus` per key — the surplus is spent one block at a time, so a
 * key main already duplicates keeps main's copies and drops only what the change pasted. */
function replayedBlocks(
  headText: string,
  diff: string,
  surplus: ReadonlyMap<string, number>,
  section: string,
): ActionableEntryRange[] {
  const added = addedLineRanges(diff);
  const left = new Map(surplus);
  const out: ActionableEntryRange[] = [];
  for (const e of actionableEntryRanges(headText, section)) {
    const need = left.get(collapseWhitespace(e.title)) ?? 0;
    if (need === 0) continue;
    // The diff did not add this copy — it is one main already holds, so it stays.
    if (!added.some(([a, b]) => e.start <= b && e.end >= a)) continue;
    out.push(e);
    left.set(collapseWhitespace(e.title), need - 1);
  }
  return out;
}

/** `headText` with each block's lines removed. An entry's range ends at the line before the
 * next heading, so the blank line that separates it from the next entry leaves with it and
 * the file keeps its one-blank-line shape; the last entry's range stops at the last real
 * line, so a trailing newline survives. */
function removeBlocks(headText: string, blocks: readonly ActionableEntryRange[]): string {
  const lines = headText.split("\n");
  const drop = new Set<number>();
  for (const e of blocks) for (let i = e.start - 1; i < e.end; i++) drop.add(i);
  return lines.filter((_, i) => !drop.has(i)).join("\n");
}

/** Drop the replayed copies of one archive file, amend the head, and return the dropped
 * headings' titles — [] when the tree holds no re-added heading for it, the archive is
 * missing from the tree or a symlink the read never follows, or main's tip never held it, or
 * the repair could not complete (the tree is restored to the post-rebase head either way, so
 * a failed repair never blocks the merge). */
async function dropReaddedForArchive(
  wt: string,
  mainTip: string,
  spec: FinishedArchive,
): Promise<string[]> {
  const file = path.join(wt, spec.archive);
  // lstat, never follow (INV-G3): a symlinked archive file reads as absent, so a link
  // at the path cannot pull an outside file's text into the commit that lands on main.
  const headText = readRegularTextOrNull(file);
  if (headText === null) return []; // no regular file in the tree — nothing to dedupe
  const mainText = await fileContentAt(wt, mainTip, spec.archive);
  if (mainText === "") return []; // main never held the archive: every heading is new work
  const surplus = readdedCounts(headText, mainText, spec.section);
  if (surplus.size === 0) return [];
  const diff = await gitTry(wt, "diff", mainTip, "HEAD", "--", spec.archive);
  if (diff === null) return []; // git could not produce the diff: leave the tree alone
  const blocks = replayedBlocks(headText, diff, surplus, spec.section);
  if (blocks.length === 0) return []; // surplus without a pasted block to name: leave it be
  try {
    writeTextAtomic(file, removeBlocks(headText, blocks));
    await git(wt, "add", "--", spec.archive);
    // --allow-empty: a change whose whole content was the pasted copy leaves nothing once the
    // copy is dropped, and git refuses an amend that empties its commit. The empty commit still
    // fast-forwards (main's tree is unchanged by it, its diff is empty, and an empty diff is
    // exempt from the post-merge review), so the pure-duplicate change converges on main
    // instead of stranding the branch on an unmerged commit.
    await git(
      wt,
      ...(await committerIdentArgs(wt)),
      "commit",
      "--amend",
      "--allow-empty",
      "--no-edit",
      ...commitAuthorArgs(),
    );
  } catch {
    // Restore the post-rebase tree (index and worktree) so the merge proceeds exactly as
    // before this pass — the duplicate may land, which the main watch reports, but a failed
    // repair never turns a mergeable change into a blocked one.
    await gitTry(wt, "checkout", "HEAD", "--", spec.archive);
    return [];
  }
  return blocks.map((b) => b.title);
}

/** Drop from the rebased worktree at `wt` every archive heading the change's landing diff
 * re-adds past what main's tip at `mainTip` already holds, amending the head per file so the
 * fast-forward lands a clean archive. Returns the dropped headings' titles, empty when the
 * tree needed no repair — the common case, which costs one `git show` per archive file the
 * worktree holds and nothing else. Callers run this under the merge lock, between
 * `rebaseOntoMain` and the fast-forward, where main's tip cannot move. */
export async function dropReaddedArchiveCopies(wt: string, mainTip: string): Promise<string[]> {
  const dropped: string[] = [];
  for (const spec of FINISHED_ARCHIVES) {
    dropped.push(...(await dropReaddedForArchive(wt, mainTip, spec)));
  }
  return dropped;
}
