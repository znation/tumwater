/** The in-place edit writes of `tumwater bug|plan --edit <n>` and the dashboard's title-checked
 * edit. An edit rewrites the nth open entry's heading (and a plan's body) at its position,
 * keeping the entry's original trailing stamp. Each comes as an exiting writer (editBug,
 * editPlan, and their `--file` twins editBugFromText and editPlanFromText) and a non-exiting
 * tryEditEntry that refuses as data. Entry lookup, the file and section target, and the
 * lock-and-locate prologue are backlog-write.ts's; the retire move is backlog-write-retire.ts's. */
import path from "node:path";
import { withPrimaryWorktreeLock } from "../concurrency/lock.js";
import { writeTextAtomic } from "../files/files.js";
import { fail } from "../terminal.js";
import { collapseWhitespace } from "../text/text.js";
import { headingMetadata, stripEntryStamp } from "./backlog-md.js";
import type { ActionableEntryRange } from "./backlog-index-data.js";
import {
  backlogTarget,
  entryMovedSentence,
  readEntryLines,
  requireBodyStructurallySound,
  requireEntryTitle,
  splitEntryFile,
  withLocatedEntry,
  writeDoorFinding,
} from "./backlog-write.js";

/** The section-edit entry point, the appendEntry/removeEntry analogue: the same cross-process lock,
 * so an edit and a merge's working-tree fast-forward cannot each clobber the other's
 * read-modify-write. */
function editEntry(
  root: string,
  fileName: string,
  sectionTitle: string,
  n: number,
  title: string,
  body: string,
  expectedTitle?: string,
): { file: string; title: string; unchanged?: true } {
  return withPrimaryWorktreeLock(root, () =>
    editEntryLocked(root, fileName, sectionTitle, n, title, body, expectedTitle),
  );
}

/** Replace the `n`th entry (1-based, as `tumwater backlog` lists it) of `<root>/<fileName>`'s
 * `## <sectionTitle>` section with `### <title><stamp>` plus `body`, in place: the entry keeps
 * its position and its original trailing stamp parenthetical. The ranges come from
 * actionableEntryRanges (backlog-index-data.ts), whose fence-aware walk means a `## `/`### `
 * line quoted inside an entry's code fence is body text, so the spliced range covers exactly
 * the heading and body without mistaking a quoted line for the boundary. The stamp is the
 * trailing suffix of the JOINED heading metadata (headingMetadata folds a wrapped heading onto
 * one line), sliced off the stamp-stripped text (stripEntryStamp) — empty when the heading
 * carries no `(planned …)`/`(reported …)` parenthetical. An out-of-range position fails,
 * writing nothing. `expectedTitle`, when given, is the heading the caller read: a different
 * heading at the position fails with entryMovedSentence inside the lock, before the splice —
 * the file stands byte-identical. The rebuilt entry keeps the append/remove blank-line shape: one
 * blank line before whatever followed, and none at EOF. */
function editEntryLocked(
  root: string,
  fileName: string,
  sectionTitle: string,
  n: number,
  title: string,
  body: string,
  expectedTitle?: string,
): { file: string; title: string; unchanged?: true } {
  const { file, lines, entry } = readEntryLines(root, fileName, sectionTitle, n);
  if (expectedTitle !== undefined && entry.title !== expectedTitle) fail(entryMovedSentence(n, entry.title));
  const result = spliceInEditedEntry(file, lines, entry, title, body);
  if ("refused" in result) fail(result.refused);
  return result.wrote ? { file: fileName, title } : { file: fileName, title, unchanged: true };
}

/** Write `lines` back to `file` with `entry`'s range replaced by `### <title><stamp>` plus
 * `body`: the stamp is the trailing suffix of the entry's joined heading metadata (empty with no
 * parenthetical). Shared by the CLI edit and tryEditEntry so the two cannot drift. Writes only
 * when the rebuilt file differs from what was read. Both callers are operator writes, so the
 * write door runs here on every edit: the check (writeDoorFinding, inside the caller's lock,
 * over the exact `before`/`after` pair) refuses a rebuilt file that would add a backlog finding
 * the file does not already carry, and nothing is written. Returns `{wrote}` once the file was
 * written (or was already equal), or `{refused}` with the finding's sentence. */
function spliceInEditedEntry(
  file: string,
  lines: string[],
  entry: ActionableEntryRange,
  title: string,
  body: string,
): { wrote: boolean } | { refused: string } {
  const before = lines.join("\n");
  const metaText = headingMetadata(lines, entry.start - 1).text;
  const stamp = metaText.slice(stripEntryStamp(metaText).length);
  // rest starts at the line after the range's last line: for a well-formed section that is the
  // next `## `/`### ` heading, since the range already carried the separating blank line.
  const rest = lines.slice(entry.end);
  const rebuilt = [`### ${title}${stamp}`, ...(body === "" ? [] : ["", body])];
  // One blank line before whatever follows, unless the entry is the file's last content (then
  // rest is empty or only the phantom line the trailing newline splits off, and the file keeps
  // its existing trailing-newline shape).
  if (rest.some((line) => line.trim() !== "")) rebuilt.push("");
  lines.splice(entry.start - 1, entry.end - entry.start + 1, ...rebuilt);
  const after = lines.join("\n");
  if (after === before) return { wrote: false };
  const finding = writeDoorFinding(path.dirname(file), path.basename(file), before, after);
  if (finding !== undefined) return { refused: finding };
  writeTextAtomic(file, after);
  return { wrote: true };
}


/** What `tryEditEntry` did, the CancelEntryOutcome shape: `edited` wrote the file; `unchanged`
 * found the entry already holding that text and wrote nothing; `gone` and `moved` refuse as
 * data, writing nothing; `refused` is the write door's finding — the rebuilt file would add a
 * backlog finding the file does not already carry — with nothing written, committed or woken. */
export type EditEntryOutcome =
  | { status: "edited"; file: string; title: string }
  | { status: "unchanged"; file: string; title: string }
  | { status: "gone" }
  | { status: "moved"; title: string }
  | { status: "refused"; problem: string };

/** The non-exiting, title-checked edit the dashboard calls: editEntry's lock and splice, with the
 * body's line structure kept (no whitespace fold). The caller validates (bodyStructureProblem,
 * non-empty title) first, since fail() exits the process. */
export function tryEditEntry(
  root: string,
  kind: "bug" | "plan",
  n: number,
  expectedTitle: string,
  rawTitle: string,
  rawBody: string,
): EditEntryOutcome {
  const { fileName, sectionTitle } = backlogTarget(kind);
  const title = stripEntryStamp(collapseWhitespace(rawTitle));
  const body = rawBody.replace(/\r\n?/g, "\n").trim();
  return withLocatedEntry(root, fileName, sectionTitle, n, expectedTitle, ({ file, md, entry }) => {
    const result = spliceInEditedEntry(file, md.split("\n"), entry, title, body);
    if ("refused" in result) return { status: "refused", problem: result.refused };
    return { status: result.wrote ? "edited" : "unchanged", file: fileName, title };
  });
}

/** The `--edit <n> --file` form shared by plan and bug: split the file, strip a pasted-back
 * heading's own stamp, and require a title and structurally-sound body before splicing into the
 * kind's section (editEntry). editPlanFromText and editBugFromText are the public plan/bug twins
 * routing through it, so the two cannot drift. */
function editFromText(
  root: string,
  kind: "bug" | "plan",
  n: number,
  text: string,
  usage: string,
  expectedTitle?: string,
): { file: string; title: string; unchanged?: true } {
  const { title: rawTitle, body } = splitEntryFile(text);
  // A first line pasted back as the full heading carries the entry's stamp; the splice re-adds it.
  const title = stripEntryStamp(rawTitle);
  requireEntryTitle(kind, title, usage);
  requireBodyStructurallySound(body, "written");
  const target = backlogTarget(kind);
  return editEntry(root, target.fileName, target.sectionTitle, n, title, body, expectedTitle);
}

/** `tumwater plan --edit <n> --file`: rewrite the nth `## Planned` entry from a markdown file,
 * title and body kept line for line (splitEntryFile), position and original stamp kept. A body
 * that would grow a phantom section writes nothing. The optional `expectedTitle` guard is
 * editPlan's. */
export function editPlanFromText(
  root: string,
  n: number,
  text: string,
  usage: string,
  expectedTitle?: string,
): { file: string; title: string; unchanged?: true } {
  return editFromText(root, "plan", n, text, usage, expectedTitle);
}

/** `tumwater bug --edit <n> --file`: the bug twin of editPlanFromText over `## Open`. The body is
 * written as the file gives it, so a bug filed with `--file` can be revised with its body. The
 * optional `expectedTitle` guard is editPlan's. */
export function editBugFromText(
  root: string,
  n: number,
  text: string,
  usage: string,
  expectedTitle?: string,
): { file: string; title: string; unchanged?: true } {
  return editFromText(root, "bug", n, text, usage, expectedTitle);
}

/** `tumwater bug --edit <n> "<symptom>"`: replace the nth BUGS.md `## Open` entry's heading
 * text with the new symptom, keeping its position and its original `(reported by …)` stamp.
 * The symptom folds to one line (collapseWhitespace, the fileBug rule), so it can never grow
 * a phantom section; an empty one fails with the usage line and writes nothing. A bug has no
 * body, so the rebuilt entry is its heading alone. `expectedTitle`, when given, is the heading
 * the caller read: a different heading at the position fails with entryMovedSentence, splicing
 * nothing. */
export function editBug(
  root: string,
  n: number,
  rawText: string,
  usage: string,
  expectedTitle?: string,
): { file: string; title: string; unchanged?: true } {
  const symptom = collapseWhitespace(rawText);
  requireEntryTitle("bug", symptom, usage);
  const { fileName, sectionTitle } = backlogTarget("bug");
  return editEntry(root, fileName, sectionTitle, n, symptom, "", expectedTitle);
}

/** `tumwater plan --edit <n> "<title>" [body...]`: replace the nth PLANS.md `## Planned`
 * entry's heading and body, keeping its position and its original `(planned …)`/`(reported …)`
 * stamp. Both title and body fold to one line (collapseWhitespace), so neither can grow a
 * phantom section; an empty title fails with the usage line and writes nothing. The optional
 * `expectedTitle` guard is editBug's. */
export function editPlan(
  root: string,
  n: number,
  rawTitle: string,
  rawBody: string,
  usage: string,
  expectedTitle?: string,
): { file: string; title: string; unchanged?: true } {
  const title = collapseWhitespace(rawTitle);
  requireEntryTitle("plan", title, usage);
  const body = collapseWhitespace(rawBody);
  const { fileName, sectionTitle } = backlogTarget("plan");
  return editEntry(root, fileName, sectionTitle, n, title, body, expectedTitle);
}
