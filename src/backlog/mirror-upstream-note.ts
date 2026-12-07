/** The mirror's own loss note on the stranded backlog entry itself (PLANS.md 2026-12-07, the
 * named follow-up of plans/github-issues.md "Not in scope"): when GitHub closes an issue
 * upstream while an entry mirroring it stays open in `## Planned` or `## Open`, the running team
 * writes one dated line under that heading and lifts it when the issue comes back, so the
 * operator steering the backlog sees why the entry is stranded where they are already reading.
 * The doctor row stays the sole standing surface and count source (INV-DG2); this module is a
 * writer onto the stranded entry, reading the same ledger and raising no count, banner or
 * wording of its own. Best-effort like releaseStaleRefusals: never throws, returns what it
 * noted, writes through commitOperatorBacklogEdit, and restores the file's prior content when
 * the commit cannot land. */
import { plannedPlanEntries, openBugEntries } from "./backlog.js";
import { commitOperatorBacklogEdit } from "./backlog-commit.js";
import { readGithubIssues } from "../github/github-issues-state.js";
import { mirroredNumbersOf } from "../github/issue-mirrors.js";
import { fenceTracker, headingTitle } from "./backlog-md.js";
import { stampedSubject } from "../run/commit-message.js";
import { writeTextAtomic } from "../files/files.js";
import { formatDate } from "../text/datetime.js";
import fs from "node:fs";
import path from "node:path";

/** One entry the pass noted: its backlog file and heading. */
interface NotedEntry {
  file: "PLANS.md" | "BUGS.md";
  title: string;
}

/** One file's outcome: its new text and the headings whose note line changed, in file order. */
interface FileOutcome {
  text: string;
  titles: string[];
}

/** The note line's shape: `**Mirror note <date>: GitHub closed issue(s) #1, #9 upstream while
 * this entry was open — retire the entry or reopen the issue.**` — the numbers are the entry's
 * mirrored numbers the ledger's `upstreamClosed` list holds, and the remedy sentence is the
 * doctor row's own. */
const MIRROR_NOTE_RE =
  /^\*\*Mirror note (\d{4}-\d{2}-\d{2}): GitHub closed (?:issue|issues) (#\d+(?:, #\d+)*) upstream while this entry was open — retire the entry or reopen the issue\.\*\*$/;

/** The note line for one date and one set of lost issue numbers. */
function mirrorNoteLine(date: string, numbers: number[]): string {
  const list = numbers.map((n) => `#${n}`).join(", ");
  const noun = numbers.length === 1 ? "issue" : "issues";
  return `**Mirror note ${date}: GitHub closed ${noun} ${list} upstream while this entry was open — retire the entry or reopen the issue.**`;
}

/** The issue numbers one note line lists, or null when the line is not a mirror note. */
function listedNumbersOf(line: string): number[] | null {
  const m = MIRROR_NOTE_RE.exec(line);
  if (m === null) return null;
  return [...(m[2] ?? "").matchAll(/#(\d+)/g)].map((ref) => Number(ref[1]));
}

/** The original date one note line carries, or null when the line is not a mirror note. */
function noteDateOf(line: string): string | null {
  const m = MIRROR_NOTE_RE.exec(line);
  return m === null ? null : (m[1] ?? null);
}

function readFileSafe(root: string, file: string): string | null {
  try {
    return fs.readFileSync(path.join(root, file), "utf8");
  } catch {
    return null;
  }
}

/** One file's pass: insert or lift note lines on the open entries whose heading mirrors a lost
 * issue number, and return the noted entries plus the new text when anything changed. Entries
 * are edited from the end backwards so a line insert or removal never shifts an earlier
 * entry's heading index. The body of one entry runs from its heading to the next heading or
 * the end of the section; the note line is looked for there, fence-aware. */
function noteFile(
  text: string,
  section: string,
  entries: Array<{ title: string }>,
  closed: Set<number>,
  today: string,
): FileOutcome | null {
  const lines = text.split("\n");
  const fenced = fenceTracker();
  // Heading indices of the section's `### ` entries, in file order — the same walk the entry
  // readers do, so a heading inside a fenced block is never an entry.
  const headings: number[] = [];
  let inSection = false;
  // One tracker call per line: the tracker is stateful, and fencedHeadingTitle would advance it
  // twice for a line tested at both heading levels.
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (fenced.inside(line)) continue;
    if (line.startsWith("## ")) {
      inSection = headingTitle(line, "## ") === section;
      continue;
    }
    if (inSection && line.startsWith("### ")) headings.push(i);
  }
  if (headings.length !== entries.length) return null; // a walk disagreement: change nothing

  const titles: string[] = [];
  for (let e = entries.length - 1; e >= 0; e--) {
    const entry = entries[e]!;
    const heading = headings[e]!;
    const mirrored = mirroredNumbersOf(entry.title);
    // The entry's body region: heading+1 up to the next heading or the section's end.
    let end = lines.length;
    const bodyFence = fenceTracker();
    for (let i = 0; i <= heading; i++) bodyFence.inside(lines[i]!);
    for (let i = heading + 1; i < lines.length; i++) {
      const line = lines[i]!;
      if (bodyFence.inside(line)) continue;
      if (line.startsWith("## ") || line.startsWith("### ")) {
        end = i;
        break;
      }
    }
    // The entry's own note line, if it carries one.
    let noteIdx = -1;
    const scan = fenceTracker();
    for (let i = 0; i <= heading; i++) scan.inside(lines[i]!);
    for (let i = heading + 1; i < end; i++) {
      if (scan.inside(lines[i]!)) continue;
      if (listedNumbersOf(lines[i]!) !== null) {
        noteIdx = i;
        break;
      }
    }
    if (noteIdx >= 0) {
      // Lift: rewrite the line with the still-lost numbers keeping its original date, or
      // remove it when none of the listed numbers is lost anymore.
      const listed = listedNumbersOf(lines[noteIdx]!)!;
      const stillLost = listed.filter((n) => closed.has(n));
      if (stillLost.length === listed.length) continue; // nothing reopened
      if (stillLost.length === 0) {
        lines.splice(noteIdx, 1);
      } else {
        lines[noteIdx] = mirrorNoteLine(noteDateOf(lines[noteIdx]!) ?? today, stillLost);
      }
      titles.push(entry.title);
      continue;
    }
    // Insert: a stranded entry with no note line yet gains one directly under its heading.
    const lost = mirrored.filter((n) => closed.has(n));
    if (lost.length === 0) continue;
    lines.splice(heading + 1, 0, mirrorNoteLine(today, lost));
    titles.push(entry.title);
  }
  if (titles.length === 0) return null;
  titles.reverse(); // the walk ran backwards; report in file order
  return { text: lines.join("\n"), titles };
}

/** Note the upstream closes on the open backlog entries mirroring them, in PLANS.md's `##
 * Planned` and BUGS.md's `## Open`: one dated line under a stranded entry's heading naming the
 * lost issues, lifted when GitHub lists the issue open again. Each file whose entries changed is
 * committed once through commitOperatorBacklogEdit; a file whose commit cannot land is restored
 * to its prior content. Never throws. */
export async function noteUpstreamClosedMirrors(root: string): Promise<NotedEntry[]> {
  const noted: NotedEntry[] = [];
  try {
    const ledger = readGithubIssues(root);
    // The same screening countUpstreamClosed applies: a null ledger or a hand-edited non-list
    // `upstreamClosed` changes nothing. An empty list is a real record — every listed number
    // came back — so the lift still runs over it.
    if (ledger === null || !Array.isArray(ledger.upstreamClosed)) return noted;
    const closed = new Set(ledger.upstreamClosed.map((row) => row.number));
    const today = formatDate(new Date());
    for (const [file, section, entries] of [
      ["PLANS.md", "Planned", plannedPlanEntries(root)],
      ["BUGS.md", "Open", openBugEntries(root)],
    ] as const) {
      const text = readFileSafe(root, file);
      if (text === null) continue;
      const result = noteFile(text, section, entries, closed, today);
      if (result === null) continue;
      const prior = text;
      writeTextAtomic(path.join(root, file), result.text);
      const ok = await commitOperatorBacklogEdit(
        root,
        file,
        stampedSubject("operator", "Note upstream-closed issues on stranded mirrors"), // vocabulary-ok: the tumwater(operator): commit prefix is a machine string
      );
      // A commit that cannot land (no git, or off the base branch) restores the file, the same
      // guarantee releaseStaleRefusals keeps.
      if (!ok && readFileSafe(root, file) !== result.text) {
        writeTextAtomic(path.join(root, file), prior);
      }
      for (const title of result.titles) noted.push({ file, title });
    }
  } catch {
    // Best-effort: a failure returns what was already noted.
  }
  return noted;
}
