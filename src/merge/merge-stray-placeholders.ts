/** The in-lock repair for the live-file stray placeholder (BUGS.md, found by the selfcheck
 * role 2026-12-17): a change authored on a base behind main can replay, onto a main whose
 * section was meanwhile emptied to the placeholder, a commit that stacks its entries onto
 * main's placeholder side — the backlog conflict resolutions keep main's placeholder header
 * block with the change's new entries, git applies the block with no conflict, and the
 * placeholder-beside-entry bytes land with the always-run scan and the main watch as the only
 * response, reddening main for as long as the damage stands. `mergeToMain` runs this between
 * the in-lock rebase and the fast-forward, beside the archive-duplicate repair: for each live
 * backlog file, when the rebased tree holds a `## ` section with both the `_None yet._`
 * placeholder and entries and the landing diff (main tip → HEAD) adds lines inside that
 * section, the placeholder line is dropped from the tree and the head amended, so main
 * fast-forwards to a clean file. A stray section the diff added nothing inside is damage main
 * already holds — left to the main watch's red-main heal hand-off, the had-before rule the
 * archive repair applies. A repair that cannot complete (git could not produce the diff, the
 * amend failed) restores the tree and lets the merge proceed as before: a failed repair never
 * blocks a merge into a livelock. Pure markdown reading and git argv only — no model run. */

import path from "node:path";
import { fenceTracker, sectionSpan } from "../backlog/backlog-md.js";
import { readRegularTextOrNull, writeTextAtomic } from "../files/files.js";
import { commitAuthorArgs, committerIdentArgs, git, gitTry } from "../git/git-run.js";
import {
  PLACEHOLDER_FILES,
  PLACEHOLDER_LINE,
  placeholderSections,
} from "../stage/stage-backlog-checks.js";
import { addedLineRanges } from "./merge-readded-archives.js";

/** One file's repair: its repaired text and the titles of the sections whose placeholder line
 * was dropped. */
interface PlaceholderRepair {
  text: string;
  titles: string[];
}

/** The pure repair over one live backlog file's post-rebase text: each `## ` section
 * placeholderSections flags (the placeholder outside a fence beside entries) whose body the
 * landing diff's added line ranges reach gets its placeholder line dropped — and one of the
 * two blank lines the placeholder sat between, so the section keeps its one-blank-line shape.
 * The added-range identity is the archive repair's: a stray section the diff added nothing
 * inside is damage main already holds, never this change's to repair. Fence-aware: a
 * placeholder quoted inside a code block is quoted content, never the marker — the same rule
 * placeholderSections reads the section through. null when nothing is repairable, the common
 * case, which costs one placeholderSections walk and nothing else. */
export function repairStrayPlaceholders(
  headText: string,
  added: readonly [number, number][],
): PlaceholderRepair | null {
  const stray = placeholderSections(headText);
  if (stray.size === 0) return null;
  const lines = headText.split("\n");
  const drop = new Set<number>();
  const titles: string[] = [];
  for (const title of stray.keys()) {
    // placeholderSections found the section through the same fence-aware walk, so the span
    // is always there; the guard keeps a future divergence from throwing inside the lock.
    const span = sectionSpan(lines, title);
    if (span === null) continue;
    const first = span.heading + 1;
    const last = span.end - 1;
    // The landing diff added nothing inside the section: the stray shape predates this change,
    // so it stays for the main watch's red-main heal hand-off to name.
    if (!added.some(([a, b]) => b >= first && a <= last)) continue;
    const fenced = fenceTracker();
    let dropped = false;
    for (let i = first; i <= last; i++) {
      const line = lines[i] ?? "";
      if (fenced.inside(line) || line.trim() !== PLACEHOLDER_LINE) continue;
      drop.add(i);
      dropped = true;
      // The placeholder sat between two blank lines; dropping it alone would leave a double
      // blank, so one of the pair goes with it. A file-end "next line" reads blank and its
      // drop index falls off the array, so the trailing-newline shape survives.
      if ((lines[i - 1] ?? "").trim() === "" && (lines[i + 1] ?? "").trim() === "") {
        drop.add(i + 1);
      }
    }
    if (dropped) titles.push(title);
  }
  if (drop.size === 0) return null;
  return { text: lines.filter((_, i) => !drop.has(i)).join("\n"), titles };
}

/** Drop the stray placeholders of one live backlog file, amend the head, and return the
 * repaired sections' titles — [] when the tree holds no repairable stray section for it, the
 * file is missing from the tree or a symlink the read never follows, or the repair could not
 * complete (the tree is restored to the post-rebase head either way, so a failed repair never
 * blocks the merge). */
async function dropStrayForFile(
  wt: string,
  mainTip: string,
  file: string,
): Promise<string[]> {
  const target = path.join(wt, file);
  // lstat, never follow (INV-G3): a symlinked backlog file reads as absent, so a link
  // at the path cannot pull an outside file's text into the commit that lands on main.
  const headText = readRegularTextOrNull(target);
  if (headText === null) return []; // no regular file in the tree — nothing to repair
  if (!placeholderSections(headText).size) return []; // the common case: no stray section
  const diff = await gitTry(wt, "diff", mainTip, "HEAD", "--", file);
  if (diff === null) return []; // git could not produce the diff: leave the tree alone
  const repair = repairStrayPlaceholders(headText, addedLineRanges(diff));
  if (repair === null) return []; // the stray sections are main's own, not this change's
  try {
    writeTextAtomic(target, repair.text);
    await git(wt, "add", "--", file);
    // --allow-empty: a change whose only overlap was the placeholder line itself leaves
    // nothing once it is dropped, and git refuses an amend that empties its commit — the same
    // arm the archive repair uses for its pure-duplicate case.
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
    // before this pass — the placeholder may land, which the main watch reports, but a failed
    // repair never turns a mergeable change into a blocked one.
    await gitTry(wt, "checkout", "HEAD", "--", file);
    return [];
  }
  return repair.titles;
}

/** Drop from the rebased worktree at `wt` every stray `_None yet._` placeholder the change's
 * landing diff stacked beside entries in the live backlog files, amending the head per file so
 * the fast-forward lands a clean file. Returns the repaired sections' titles, empty when the
 * tree needed no repair — the common case, which costs one read per live file the worktree
 * holds and nothing else. Callers run this under the merge lock, between `rebaseOntoMain` and
 * the fast-forward, where main's tip cannot move. */
export async function dropStrayPlaceholders(wt: string, mainTip: string): Promise<string[]> {
  const dropped: string[] = [];
  for (const file of PLACEHOLDER_FILES) {
    dropped.push(...(await dropStrayForFile(wt, mainTip, file)));
  }
  return dropped;
}
