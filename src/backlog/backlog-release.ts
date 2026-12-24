/** The hold-lifting and reordering writes of `tumwater bug|plan --release <n>`, `--top <n>`
 * and `--bottom <n>`: lift an entry's Refused or Needs-review note, or move it to the head
 * or tail of its open section. Each comes as an exiting writer (the CLI) and a non-exiting
 * `try…` core that refuses as data (the dashboard); entry lookup and the section's file
 * target are backlog-write.ts's. */
import { backlogTarget, findEntry, readEntryLinesGuarded, withLocatedEntry } from "./backlog-write.js";
import type { ActionableEntryRange } from "./backlog-index-data.js";
import { needsReviewNote, refusalNote, withoutNeedsReviewNotes, withoutRefusalNotes } from "./backlog-eligibility.js";
import { writeTextAtomic } from "../files/files.js";
import { fail } from "../terminal.js";
import { trimTrailingBlankLines } from "../text/text.js";
import { withPrimaryWorktreeLock } from "../concurrency/lock.js";

/** The kind of note a release lifts, reported on every surface so the operator can tell a
 * refusal lifted from a Needs-review note lifted. */
export type LiftableHold = "refused" | "needs-review";

/** The prose naming the note kind a release removed — plural, since a release lifts every line
 * of the chosen kind — shared by the CLI and the exit-announcers so their released lines
 * cannot drift. */
export function liftedNotePhrase(lifted: LiftableHold): string {
  return lifted === "refused"
    ? "the Refused notes"
    : "the Needs review notes";
}

/** Drop the Refused note from `entry`'s slice of `lines`, in place, and return its kind; an
 * entry with none loses its Needs-review note. Null (and `lines` untouched) when the entry
 * carries neither, shared by releaseEntry and tryReleaseEntry so they cannot drift. */
function liftRefusal(lines: string[], entry: ActionableEntryRange): LiftableHold | null {
  const slice = lines.slice(entry.start - 1, entry.end);
  let kept = withoutRefusalNotes(slice);
  if (kept.length === slice.length) {
    kept = withoutNeedsReviewNotes(slice);
    if (kept.length === slice.length) return null;
    lines.splice(entry.start - 1, slice.length, ...kept);
    return "needs-review";
  }
  lines.splice(entry.start - 1, slice.length, ...kept);
  return "refused";
}

/** The kind a release would lift from `body`, the refused-first order `liftRefusal`'s splice
 * applies: "refused" when the body carries a Refused note, "needs-review" when it carries a
 * Needs-review note instead (a bugfix wait included — the splice lifts every line of the chosen
 * kind), null when it carries neither. The readers are backlog-eligibility's `refusalNote` and
 * `needsReviewNote`, the same line-prefix rule the splice matches on, so the dashboard's entry
 * payload and the writer's lift cannot disagree about what a release would do. */
export function liftableHoldOf(body: string): LiftableHold | null {
  if (refusalNote(body) !== null) return "refused";
  return needsReviewNote(body) === null ? null : "needs-review";
}

/** What `tryReleaseEntry` did: `released` wrote the file and reports the hold it lifted;
 * `gone`, `moved` and `not_refused` refuse as data, writing nothing. */
export type ReleaseEntryOutcome =
  | { status: "released"; file: string; title: string; lifted: LiftableHold }
  | { status: "gone" }
  | { status: "moved"; title: string }
  | { status: "not_refused"; title: string };

/** The non-exiting release the dashboard calls: releaseEntry's splice with tryCancelEntry's
 * title check, all decided inside the lock. */
export function tryReleaseEntry(
  root: string,
  kind: "bug" | "plan",
  n: number,
  expectedTitle: string,
): ReleaseEntryOutcome {
  return withTryMutation(root, kind, n, expectedTitle, ({ lines, entry }) => {
    const lifted = liftRefusal(lines, entry);
    if (lifted === null) return { ok: false, status: "not_refused" as const };
    return { ok: true, status: "released" as const, extra: { lifted } };
  }) as ReleaseEntryOutcome;
}

/** The lock-read-guard-write prologue the three exiting writers share (releaseEntry,
 * moveEntryToTop and moveEntryToBottom): resolve the kind's section target, take the
 * cross-process worktree lock, read the nth entry's lines, fail with entryMovedSentence when
 * the caller's `--expect-title` no longer matches the heading now at the position, run the
 * writer's mutation on the lines (the mutation owns its own boundary refusals), write them
 * back, and report the file and title beside the mutation's extra outcome fields. One home
 * for the prologue so the seen-title guard and the lock window cannot drift between writers. */
function withEntryMutation<T extends object>(
  root: string,
  kind: "bug" | "plan",
  n: number,
  expectedTitle: string | undefined,
  mutate: (w: { lines: string[]; entry: ActionableEntryRange; sectionTitle: string }) => T,
): { file: string; title: string } & T {
  const { fileName, sectionTitle } = backlogTarget(kind);
  return withPrimaryWorktreeLock(root, () => {
    const { file, lines, entry } = readEntryLinesGuarded(root, fileName, sectionTitle, n, expectedTitle);
    const extra = mutate({ lines, entry, sectionTitle });
    writeTextAtomic(file, lines.join("\n"));
    return { file: fileName, title: entry.title, ...extra };
  });
}

/** The lock-locate-guard-mutate-write prologue the three non-exiting (try*) writers share
 * (tryReleaseEntry, tryMoveEntryToTop and tryMoveEntryToBottom): resolve the kind's section
 * target, call withLocatedEntry to take the cross-process lock and locate the nth entry by
 * position and expected title, run the caller's attempt on the located file, markdown lines
 * and entry (the attempt owns its own boundary refusals), and on success write the lines back
 * and report the file and title beside the attempt's extra outcome fields. One home for the
 * prologue so the lock window and the seen-title guard cannot drift between writers. */
function withTryMutation<S extends string, T extends object>(
  root: string,
  kind: "bug" | "plan",
  n: number,
  expectedTitle: string,
  attempt: (w: { file: string; lines: string[]; entry: ActionableEntryRange; sectionTitle: string }) =>
    | { ok: false; status: S }
    | { ok: true; status: S; extra: T },
): { status: "gone" } | { status: "moved"; title: string } | { status: S; file: string; title: string } & T | { status: S; title: string } {
  const { fileName, sectionTitle } = backlogTarget(kind);
  return withLocatedEntry(root, fileName, sectionTitle, n, expectedTitle, ({ file, md, entry }) => {
    const lines = md.split("\n");
    const result = attempt({ file, lines, entry, sectionTitle });
    if (!result.ok) return { status: result.status, title: entry.title };
    writeTextAtomic(file, lines.join("\n"));
    return { status: result.status, file: fileName, title: entry.title, ...result.extra };
  });
}

/** Lift the Refused or Needs-review note from the
 * `n`th entry (1-based, as `--list` numbers them) of the kind's open section and write the
 * file, under the same lock the cancel and edit writers hold, returning which hold it lifted.
 * An out-of-range position fails with locateEntry's wording; an entry with neither note
 * fails too, writing nothing. With `expectedTitle` — the caller's `--expect-title <title>`,
 * the title the `--list` row showed — the located heading is compared inside the lock and a
 * mismatch fails with entryMovedSentence, lifting no note and writing nothing. */
export function releaseEntry(
  root: string,
  kind: "bug" | "plan",
  n: number,
  expectedTitle?: string,
): { file: string; title: string; lifted: LiftableHold } {
  return withEntryMutation(root, kind, n, expectedTitle, ({ lines, entry }) => {
    const lifted = liftRefusal(lines, entry);
    if (lifted === null) fail(`${kind} #${n} "${entry.title}" carries no Refused or Needs review note`);
    return { lifted };
  });
}

/** Move the `n`th entry (1-based, as `--list` numbers them) of the kind's open section to the
 * head of that section and write the file, under the same lock as the other writers. Position
 * 1 fails ("is already first") and an out-of-range one fails with locateEntry's wording, both
 * writing nothing. With `expectedTitle` — the caller's `--expect-title <title>`, the title the
 * `--list` row showed — the located heading is compared inside the lock and a mismatch fails
 * with entryMovedSentence, moving nothing. The entry's lines move byte for byte; only the blank
 * lines around the cut and the splice are normalized, and an entry that was the file's last
 * content leaves the file ending as it did before the move (a trailing newline iff it had one). */
export function moveEntryToTop(
  root: string,
  kind: "bug" | "plan",
  n: number,
  expectedTitle?: string,
): { file: string; title: string } {
  return withEntryMutation(root, kind, n, expectedTitle, ({ lines, entry, sectionTitle }) => {
    if (n === 1) fail(`${kind} #1 "${entry.title}" is already first`);
    spliceEntryToTop(lines, sectionTitle, entry);
    return {};
  });
}

/** Cut `entry` out of `lines` and put it at the head of the section, in place; shared by
 * moveEntryToTop and tryMoveEntryToTop so their bytes cannot drift. */
function spliceEntryToTop(lines: string[], sectionTitle: string, entry: ActionableEntryRange): void {
  const first = findEntry(lines.join("\n"), sectionTitle, 1) as ActionableEntryRange;
  const endsWithNewline = lines[lines.length - 1] === "";
  const atEof = lines.slice(entry.end).every((l) => l.trim() === "");
  const cut = lines.slice(entry.start - 1, entry.end);
  trimTrailingBlankLines(cut);
  lines.splice(entry.start - 1, entry.end - entry.start + 1);
  if (atEof) {
    trimTrailingBlankLines(lines);
    if (endsWithNewline) lines.push("");
  }
  lines.splice(first.start - 1, 0, ...cut, "");
}

/** Move the `n`th entry of the kind's open section to the back of that section and write the
 * file, under the same lock as moveEntryToTop. The last position fails ("is already last") and
 * an out-of-range one fails with locateEntry's wording, both writing nothing. With
 * `expectedTitle` — the caller's `--expect-title <title>`, the title the `--list` row showed —
 * the located heading is compared inside the lock and a mismatch fails with
 * entryMovedSentence, deferring nothing. The entry's lines move byte for byte; the blank lines
 * around the cut and the splice are normalized, and a file that ended with its section keeps
 * its trailing newline iff it had one before the move. */
export function moveEntryToBottom(
  root: string,
  kind: "bug" | "plan",
  n: number,
  expectedTitle?: string,
): { file: string; title: string } {
  return withEntryMutation(root, kind, n, expectedTitle, ({ lines, entry, sectionTitle }) => {
    if (n === entryCount(lines.join("\n"), sectionTitle)) fail(`${kind} #${n} "${entry.title}" is already last`);
    spliceEntryToBottom(lines, sectionTitle, entry);
    return {};
  });
}

/** How many entries the section holds; findEntry answers undefined past the last one. */
function entryCount(md: string, sectionTitle: string): number {
  let count = 0;
  while (findEntry(md, sectionTitle, count + 1) !== undefined) count++;
  return count;
}

/** Cut `entry` out of `lines` and put it after the section's last entry, in place; the
 * bottom twin of spliceEntryToTop. The entry is never the last one (moveEntryToBottom refuses
 * that first), so a last entry still exists once it is cut. */
function spliceEntryToBottom(lines: string[], sectionTitle: string, entry: ActionableEntryRange): void {
  const endsWithNewline = lines[lines.length - 1] === "";
  const cut = lines.slice(entry.start - 1, entry.end);
  trimTrailingBlankLines(cut);
  lines.splice(entry.start - 1, entry.end - entry.start + 1);
  const last = findEntry(lines.join("\n"), sectionTitle, entryCount(lines.join("\n"), sectionTitle)) as ActionableEntryRange;
  if (lines.slice(last.end).every((l) => l.trim() === "")) {
    trimTrailingBlankLines(lines);
    lines.push("", ...cut);
    if (endsWithNewline) lines.push("");
    return;
  }
  let at = last.end;
  while (at > last.start && (lines[at - 1] ?? "").trim() === "") at--;
  lines.splice(at, 0, "", ...cut);
  if ((lines[at + cut.length + 1] ?? "").trim() !== "") lines.splice(at + cut.length + 1, 0, "");
}

/** What `tryMoveEntryToTop` did: `moved_to_top` wrote the file; `gone`, `moved` and
 * `already_first` refuse as data, writing nothing. */
export type MoveEntryOutcome =
  | { status: "moved_to_top"; file: string; title: string }
  | { status: "gone" }
  | { status: "moved"; title: string }
  | { status: "already_first"; title: string };

/** The non-exiting reorder the dashboard calls: moveEntryToTop's splice with tryReleaseEntry's
 * title check, all decided inside the lock. */
export function tryMoveEntryToTop(
  root: string,
  kind: "bug" | "plan",
  n: number,
  expectedTitle: string,
): MoveEntryOutcome {
  return withTryMutation(root, kind, n, expectedTitle, ({ lines, entry, sectionTitle }) => {
    if (n === 1) return { ok: false, status: "already_first" as const };
    spliceEntryToTop(lines, sectionTitle, entry);
    return { ok: true, status: "moved_to_top" as const, extra: {} };
  }) as MoveEntryOutcome;
}

/** What `tryMoveEntryToBottom` did: `moved_to_bottom` wrote the file; `gone`, `moved` and
 * `already_last` refuse as data, writing nothing. */
export type MoveEntryToBottomOutcome =
  | { status: "moved_to_bottom"; file: string; title: string }
  | { status: "gone" }
  | { status: "moved"; title: string }
  | { status: "already_last"; title: string };

/** The non-exiting bottom reorder the dashboard calls: moveEntryToBottom's splice with
 * tryReleaseEntry's title check, all decided inside the lock. */
export function tryMoveEntryToBottom(
  root: string,
  kind: "bug" | "plan",
  n: number,
  expectedTitle: string,
): MoveEntryToBottomOutcome {
  return withTryMutation(root, kind, n, expectedTitle, ({ lines, entry, sectionTitle }) => {
    if (n === entryCount(lines.join("\n"), sectionTitle)) return { ok: false, status: "already_last" as const };
    spliceEntryToBottom(lines, sectionTitle, entry);
    return { ok: true, status: "moved_to_bottom" as const, extra: {} };
  }) as MoveEntryToBottomOutcome;
}
