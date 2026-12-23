/** The retire writes of `tumwater bug|plan --retire <n>` and the dashboard's title-checked retire.
 * A retire moves the nth open entry to its section's closed record (PLANS.md's `## Planned` to
 * `## Done`, BUGS.md's `## Open` to `## Fixed`) as a retired copy: closed without being built,
 * with an audit stamp and a first body line. Each comes as an exiting writer (retirePlan,
 * retireBug) and a non-exiting tryRetirePlan / tryRetireBug that refuses as data. Entry lookup,
 * the file and section target, and the lock-and-locate prologue are backlog-write.ts's. */
import { withPrimaryWorktreeLock } from "../concurrency/lock.js";
import { writeTextAtomic } from "../files/files.js";
import { formatDate } from "../text/datetime.js";
import { trimLeadingBlankLines, trimTrailingBlankLines } from "../text/text.js";
import { fail } from "../terminal.js";
import { sectionEntryLines, sectionSpan, stripEntryStamp } from "./backlog-md.js";
import type { ActionableEntryRange } from "./backlog-index-data.js";
import { backlogTarget, entryMovedSentence, readEntryLines, withLocatedEntry } from "./backlog-write.js";

/** `tumwater plan --retire <n> [--reason <text>]`: move the nth `## Planned` entry to
 * `## Done` as a retired record — closed without being built — keeping its body and adding a
 * `— retired YYYY-MM-DD by the user` heading stamp plus a first `**Retired YYYY-MM-DD by the
 * user**` (with `: <reason>` when one is given) body line, so a duplicate or obsolete plan
 * leaves an audit trail instead of vanishing. The returned `title` is the stamp-stripped
 * heading and `retiredOn` today's date. An out-of-range position fails with locateEntry's
 * existing wording and writes nothing. `expectedTitle`, when given, is the heading the caller
 * read: a different heading at the position fails with entryMovedSentence, stamping and moving
 * nothing. */
export function retirePlan(
  root: string,
  n: number,
  reason?: string | null,
  expectedTitle?: string,
): { file: string; title: string; retiredOn: string } {
  const { fileName, sectionTitle } = backlogTarget("plan");
  return withPrimaryWorktreeLock(root, () =>
    retireEntryLocked(root, fileName, sectionTitle, "Done", n, reason, expectedTitle),
  );
}

/** `tumwater bug --retire <n> [--reason <text>]`: the bug twin of retirePlan — move the nth
 * `## Open` entry to BUGS.md's `## Fixed` as a retired record, closed without being fixed,
 * keeping its body and adding the retired heading stamp and audit body line, so a duplicate or
 * obsolete bug leaves the same record a finished bug leaves. Same contract and out-of-range
 * wording as retirePlan ("no open bug at position …"), transposed to BUGS.md's sections, and the
 * same optional `expectedTitle` guard. */
export function retireBug(
  root: string,
  n: number,
  reason?: string | null,
  expectedTitle?: string,
): { file: string; title: string; retiredOn: string } {
  const { fileName, sectionTitle } = backlogTarget("bug");
  return withPrimaryWorktreeLock(root, () =>
    retireEntryLocked(root, fileName, sectionTitle, "Fixed", n, reason, expectedTitle),
  );
}

/** What a title-checked dashboard retire did, the CancelEntryOutcome shape: `retired` wrote
 * the file; `gone` (no entry at the position) and `moved` (the entry there is not the heading
 * the caller saw) refuse as data, writing nothing. */
export type RetireEntryOutcome =
  | { status: "retired"; file: string; title: string; retiredOn: string }
  | { status: "gone" }
  | { status: "moved"; title: string };

/** The shared lock-and-locate half of the title-checked plan/bug retire the dashboard
 * calls: tryRetirePlan's move, but the nth-entry lookup and the heading comparison both run
 * inside the lock (withLocatedEntry, like tryCancelEntry) — so a list that shifted since the
 * poll answers gone/moved as data and an out-of-range position never reaches readEntryLines'
 * fail(), which would exit the serving process. The kind's own sections are passed in
 * (PLANS.md Planned→Done, BUGS.md Open→Fixed), so plan and bug share the one lookup-and-move
 * and the title comparison cannot drift between them. `expectedTitle` is the heading the caller
 * saw (the status payload's `plans`/`bugs` string, the same `### ` text as
 * ActionableEntryRange.title). */
function tryRetireEntry(
  root: string,
  fileName: string,
  fromSection: string,
  toSection: string,
  n: number,
  expectedTitle: string,
): RetireEntryOutcome {
  return withLocatedEntry(root, fileName, fromSection, n, expectedTitle, ({ file, md, entry }) => ({
    status: "retired",
    ...retireEntryAt(file, fileName, toSection, md.split("\n"), entry, null),
  }));
}

/** `tumwater plan --retire` and its dashboard twin, title-checked: tryRetireEntry over
 * PLANS.md's Planned→Done, so a shifted ## Planned answers gone/moved as data. */
export function tryRetirePlan(root: string, n: number, expectedTitle: string): RetireEntryOutcome {
  const { fileName, sectionTitle } = backlogTarget("plan");
  return tryRetireEntry(root, fileName, sectionTitle, "Done", n, expectedTitle);
}

/** The title-checked bug twin of tryRetirePlan: the same locked move over BUGS.md's Open→Fixed,
 * so the dashboard Bugs drawer retires an open bug with the same
 * gone/moved refusals and the same retired record `tumwater bug --retire` leaves. */
export function tryRetireBug(root: string, n: number, expectedTitle: string): RetireEntryOutcome {
  const { fileName, sectionTitle } = backlogTarget("bug");
  return tryRetireEntry(root, fileName, sectionTitle, "Fixed", n, expectedTitle);
}

/** The locked retire move shared by plan and bug: remove the `n`th `<fromSection>` entry whole
 * (removeEntry's splice shape, same range), then splice a retired copy under `<toSection>` —
 * fence-aware so a `## ` heading quoted inside an entry's code fence is body text, never the
 * boundary — in one read and one atomic write, so the removal and the append cannot leave a
 * half-moved entry. The destination section's `_None yet._` placeholder is dropped (a
 * placeholder means "no entries", so leaving it above the moved copy would claim the section is
 * empty) and the retired copy becomes the section's first entry. The retired heading keeps the
 * entry's title and its parenthetical stamp, appending `, retired YYYY-MM-DD by the user`
 * inside that parenthetical (or a fresh `(retired YYYY-MM-DD by the user)` parenthetical when
 * the heading carries no stamp — a plan heading carries `(planned …)`, a bug `(found …)` or
 * `(reported …)`, and either shape reads the same), matching the plan role's own retired shape
 * so a reader counts it finished-but-not-built, and the finished-bug reader counts a retired
 * bug fixed-but-not-built. `expectedTitle`, when given, is the heading the caller read: a
 * different heading at the position fails with entryMovedSentence inside the lock, before the
 * removal and the retired copy's append — neither section is touched. */
function retireEntryLocked(
  root: string,
  fileName: string,
  fromSection: string,
  toSection: string,
  n: number,
  reason?: string | null,
  expectedTitle?: string,
): { file: string; title: string; retiredOn: string } {
  const { file, lines, entry } = readEntryLines(root, fileName, fromSection, n);
  if (expectedTitle !== undefined && entry.title !== expectedTitle) fail(entryMovedSentence(n, entry.title));
  return retireEntryAt(file, fileName, toSection, lines, entry, reason);
}

/** The splice half of the retire move, over lines and an entry the caller already located (and,
 * for the dashboard, title-checked) under the lock. */
function retireEntryAt(
  file: string,
  fileName: string,
  toSection: string,
  lines: string[],
  entry: ActionableEntryRange,
  reason?: string | null,
): { file: string; title: string; retiredOn: string } {
  const title = stripEntryStamp(entry.title);
  const today = formatDate(new Date());
  const reasonText = reason === null || reason === undefined ? "" : reason.trim();
  const note = reasonText === "" ? `**Retired ${today} by the user**` : `**Retired ${today} by the user: ${reasonText}**`;
  // Append the retirement stamp inside the heading's trailing parenthetical stamp when one
  // exists (the canonical `(…, retired …)` shape the plan role writes), else add a fresh
  // parenthetical — so every retired heading carries a parseable retired date.
  const existingStamp = entry.title.slice(stripEntryStamp(entry.title).length);
  const retiredHeading =
    existingStamp.length > 0 && existingStamp.endsWith(")")
      ? `### ${title}${existingStamp.slice(0, -1)}, retired ${today} by the user)`
      : `### ${title} (retired ${today} by the user)`;
  // The entry's body lines between its heading and the next boundary, trimmed of edge blanks.
  const bodyLines = lines.slice(entry.start, entry.end);
  trimLeadingBlankLines(bodyLines);
  trimTrailingBlankLines(bodyLines);
  // Remove the entry from ## <fromSection> in place (the same range spliceOutEntry removes).
  lines.splice(entry.start - 1, entry.end - entry.start + 1);
  // Locate ## <toSection> fence-aware and drop its placeholder, then prepend the retired copy.
  const toSpan = sectionSpan(lines, toSection);
  if (toSpan === null) fail(`no ## ${toSection} section in ${fileName}`);
  const toIdx = toSpan.heading;
  const toEnd = toSpan.end;
  const content = sectionEntryLines(lines, toIdx, toEnd);
  const rest = lines.slice(toEnd);
  const out = [
    ...lines.slice(0, toIdx + 1),
    "",
    retiredHeading,
    "",
    note,
    ...(bodyLines.length > 0 ? ["", ...bodyLines] : []),
    ...(content.length > 0 ? ["", ...content] : []),
    ...(rest.length > 0 ? ["", ...rest] : []),
  ];
  // Normalize to one trailing newline (the file always ends at a section boundary here).
  writeTextAtomic(file, out.join("\n").replace(/\n+$/, "") + "\n");
  return { file: fileName, title, retiredOn: today };
}
