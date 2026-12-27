/** The `/plan` and `/bug` ACP commands: filing, listing, showing, editing, retiring, releasing,
 * cancelling and reordering backlog entries, plus the release/cancel/top/bottom/edit cores the
 * default deps wire in. */

import { rejectFlagLookingValue } from "../cli/cli-args.js";
import { liftedNotePhrase, moveEntryToBottom, moveEntryToTop, releaseEntry } from "../backlog/backlog-release.js";
import { cancelledClaimNote, holdAt, stillHeldNote } from "../backlog/backlog-eligibility.js";
import { OPERATOR_FILE_KINDS, cancelBug, cancelPlan } from "../backlog/backlog-write.js";
import { plannedPlanEntries } from "../backlog/backlog.js";
import { entryKey, plansReleasedBy, releasedPartsNote } from "../backlog/backlog-parts.js";
import { allLiveClaims } from "../runner/runner-state-load.js";
import { commitOperatorBacklogEdit } from "../backlog/backlog-commit.js";
import { editBugFromText, editPlanFromText } from "../backlog/backlog-write-edit.js";
import { stampedSubject } from "../run/commit-message.js";
import { filingWakeFailureClause, requestWake } from "../operator/operator-intent.js";
import { rolledBackSentence } from "../terminal.js";
import type { CommandHandler } from "./acp-command-shared.js";
import { positionFromWord, withCliWording } from "./acp-command-shared.js";

/** `/plan <title>` + body lines and `/bug <title>` + body lines (part 7): the shared
 * backlog-file core files, commits and wakes as the dashboard does — never the CLI's
 * fail()-based filePlan/fileBug. The title is the rest of the first line, the body the later
 * lines as typed; the reply names the filed heading and its stamp, answers the core's
 * problem sentence (an empty title, an over-long wake, an unsound body), or — when the
 * commit failed and the core rolled the file back — answers the rolled-back sentence instead
 * of the Filed reply. `/plan --list` and
 * `/bug --list` answer the CLI's active-list prose for the queue instead — read-only, no
 * filing — and the words after `--list` go through the CLI's own list scan (`--grep`,
 * `--ready`, `--held`, `--older-than`, `--done`); `--json`, `-f/--follow` and leftover words
 * refuse with the scan's or the seam's sentence. `--list --done` answers the finished list
 * (PLANS.md ## Done or BUGS.md ## Fixed). `/plan --show <n>` and `/bug --show <n>` answer the
 * CLI's show prose for the nth active entry instead, and `--show <n> --done` the nth finished
 * entry — read-only like `--list` — and any other rest that is not `--show <n>` (optionally
 * followed by `--done`) refuses with the usage sentence.
 * `/plan --retire <n> [--reason <text>]` and the bug twin move the nth active entry to the
 * kind's closed section as a retired record over the CLI's retire write, committing the file on
 * main; any other rest carrying `--retire` refuses with the usage sentence, recording nothing.
 * `/plan --release <n>` and `/bug --release <n>` lift the nth entry's hold instead — the dep's
 * released line, its still-held note or its wake — and every other rest carrying `--release`
 * refuses with the usage sentence, recording nothing. `/plan --edit <n> <title>` and the bug twin
 * rewrite the nth active entry in place with optional body lines, keeping its position and stamp,
 * committing the file on main and answering the edited line (plus the still-held note when the
 * entry stays held, waking no role); an unchanged rewrite answers the unchanged line and commits
 * nothing, a failed commit answers the rolled-back sentence, and every other rest carrying
 * `--edit` refuses with the usage sentence, recording nothing. `/plan --cancel <n>` and the bug
 * twin delete the nth entry outright — the CLI's cancelled line, the claim note and the released
 * parts note as further lines — and every other rest carrying `--cancel` refuses with the usage
 * sentence, recording nothing. `/plan --top <n>` and `/bug --top <n>` move the nth entry to the
 * head of its section and answer the CLI's moved line, appending the still-held note when the
 * entry now at position 1 is held; `/plan --bottom <n>` and the bug twin move it to the end and
 * answer only the moved line; a failed commit answers the rolled-back sentence, and every other
 * rest carrying `--top` or `--bottom` refuses with the usage sentence, recording nothing. */
export const fileBacklogHandler = (kind: "bug" | "plan"): CommandHandler =>
  async (rest, ctx, deps, bodyLines) => {
    if (rest[0] === "--list") {
      return withCliWording(ctx.root, () => deps.listBacklog(ctx.root, kind, rest.slice(1)));
    }
    if (rest[0] === "--show") {
      const number = positionFromWord(rest[1]);
      const done = rest.length === 3 && rest[2] === "--done";
      if (number === null || (rest.length !== 2 && !done))
        throw new Error(`${kind} --show takes a position: /${kind} --show <n> [--done]`);
      return deps.showBacklog(ctx.root, kind, number, done);
    }
    if (rest.includes("--edit")) {
      // A dash-shaped title word is a slipped flag, refused like the CLI's scanProseFlags,
      // except `-h` and `--help`, which that scan keeps as prose.
      const flagWord = rest.slice(2).some((w) => w.startsWith("-") && w !== "-h" && w !== "--help");
      const number =
        rest[0] === "--edit" && rest.length >= 3 && !flagWord
          ? positionFromWord(rest[1])
          : null;
      if (number === null)
        throw new Error(`${kind} --edit takes a position and a new title: /${kind} --edit <n> <title>`);
      return withCliWording(ctx.root, async () => {
        const edited = await deps.editBacklog(
          ctx.root,
          kind,
          number,
          rest.slice(2).join(" "),
          bodyLines.join("\n"),
        );
        if (edited.unchanged) return `unchanged ${kind} ${number}: ${edited.title}`;
        if (!edited.committed)
          return rolledBackSentence(
            "Edit",
            edited.file,
            `the entry is back at its old text; redo it with /${kind} --edit <n> <title>.`,
          );
        const line = `edited ${kind} in ${edited.file}: ${edited.title}`;
        const hold = holdAt(ctx.root, kind, number);
        return hold === null ? line : [line, stillHeldNote(hold)].join("\n");
      });
    }
    if (rest.includes("--retire")) {
      const number = positionFromWord(rest[1]);
      const withReason = rest.length >= 4 && rest[2] === "--reason";
      if (number === null || !(rest.length === 2 || withReason))
        throw new Error(`${kind} --retire takes a position: /${kind} --retire <n> [--reason <text>]`);
      return withCliWording(ctx.root, async () => {
        // A flag-shaped first reason word is a slipped flag, not prose — refuse it with the
        // CLI's peelValuedFlag wording; every word after it still joins as the reason.
        let reason: string | undefined;
        if (withReason) {
          rejectFlagLookingValue(`${kind} --retire --reason`, rest[3]);
          reason = rest.slice(3).join(" ");
        }
        const retired = await deps.retireBacklog(ctx.root, kind, number, reason);
        if (!retired.committed)
          return rolledBackSentence(
            "Retire",
            retired.file,
            `the entry stands in its section; redo it with /${kind} --retire <n>.`,
          );
        return `retired ${kind} in ${retired.file}: ${retired.title}`;
      });
    }
    if (rest.includes("--release")) {
      const number = rest.length === 2 && rest[0] === "--release" ? positionFromWord(rest[1]) : null;
      if (number === null)
        throw new Error(`${kind} --release takes a position on its own — the held entry it lifts: /${kind} --release <n>`);
      return withCliWording(ctx.root, () => deps.releaseBacklog(ctx.root, kind, number));
    }
    if (rest.includes("--cancel")) {
      const number = rest.length === 2 && rest[0] === "--cancel" ? positionFromWord(rest[1]) : null;
      if (number === null)
        throw new Error(`${kind} --cancel takes a position: /${kind} --cancel <n>`);
      return withCliWording(ctx.root, async () => {
        const cancelled = await deps.cancelBacklog(ctx.root, kind, number);
        if (!cancelled.committed)
          return rolledBackSentence(
            "Cancel",
            cancelled.file,
            `the entry stands in its section; redo it with /${kind} --cancel <n>.`,
          );
        const lines = [`cancelled ${kind} in ${cancelled.file}: ${cancelled.title}`];
        const claim = cancelledClaimNote(cancelled.workingOn);
        if (claim !== "") lines.push(claim);
        const freed = releasedPartsNote(cancelled.released);
        if (freed !== "") lines.push(freed);
        return lines.join("\n");
      });
    }
    if (rest.includes("--top")) {
      const number = rest.length === 2 && rest[0] === "--top" ? positionFromWord(rest[1]) : null;
      if (number === null)
        throw new Error(`${kind} --top takes a position: /${kind} --top <n>`);
      return withCliWording(ctx.root, async () => {
        const moved = await deps.topBacklog(ctx.root, kind, number);
        if (!moved.committed)
          return rolledBackSentence(
            "Prioritize",
            moved.file,
            `the entry stands in its section; redo it with /${kind} --top <n>.`,
          );
        const line = `moved ${kind} to the top of ${moved.file}: ${moved.title}`;
        const hold = holdAt(ctx.root, kind, 1);
        return hold === null ? line : [line, stillHeldNote(hold)].join("\n");
      });
    }
    if (rest.includes("--bottom")) {
      const number = rest.length === 2 && rest[0] === "--bottom" ? positionFromWord(rest[1]) : null;
      if (number === null)
        throw new Error(`${kind} --bottom takes a position: /${kind} --bottom <n>`);
      return withCliWording(ctx.root, async () => {
        const moved = await deps.bottomBacklog(ctx.root, kind, number);
        if (!moved.committed)
          return rolledBackSentence(
            "Defer",
            moved.file,
            `the entry stands in its section; redo it with /${kind} --bottom <n>.`,
          );
        return `moved ${kind} to the bottom of ${moved.file}: ${moved.title}`;
      });
    }
    const outcome = await deps.fileBacklogEntry(ctx.root, kind, rest.join(" "), bodyLines.join("\n"));
    if (outcome.status === "problem") return outcome.problem;
    if (!outcome.committed)
      return rolledBackSentence(
        "Filing",
        outcome.file,
        `the entry is discarded; re-file it with /${kind} <title> + body lines.`,
      );
    const section = kind === "plan" ? "PLANS.md ## Planned" : "BUGS.md ## Open";
    const filedLine = `Filed ${kind}: ${outcome.title} — ${section} (${outcome.stamp}).`;
    return outcome.wakeFailure === undefined
      ? filedLine
      : `${filedLine}\n${filingWakeFailureClause(OPERATOR_FILE_KINDS[kind].role, outcome.wakeFailure)}.`;
  };

/** The `--release <n>` core the ACP surface injects: `releaseEntry`'s lift — an out-of-range
 * position and a noteless entry each `fail()` with their own sentence, which the caller's
 * `withCliWording` wrapper turns into the refusal — then the file committed on main under the
 * CLI's own `Release <kind>: <title>` subject, and the CLI's released line answered with the
 * wake confirmation, or the still-held note when another hold keeps the entry (waking no one),
 * or the rolled-back sentence when the commit failed and the file is back at HEAD (waking no
 * one). */
export async function releaseBacklogText(root: string, kind: "bug" | "plan", n: number): Promise<string> {
  const released = releaseEntry(root, kind, n);
  const releasedLine = `released ${kind} in ${released.file}: ${released.title} (lifted ${liftedNotePhrase(released.lifted)})`;
  const committed = await commitOperatorBacklogEdit(root, released.file, stampedSubject("operator", `Release ${kind}: ${released.title}`)); // vocabulary-ok: the tumwater(operator): commit prefix is a machine string
  if (!committed)
    return rolledBackSentence(
      "Release",
      released.file,
      `the release is discarded; redo it with /${kind} --release ${n}.`,
    );
  const hold = holdAt(root, kind, n);
  if (hold !== null) return [releasedLine, stillHeldNote(hold)].join("\n");
  return [releasedLine, requestWake(root, [OPERATOR_FILE_KINDS[kind].role])].join("\n");
}

/** The `--cancel <n>` core the ACP surface injects: cancelPlan/cancelBug's removal — an
 * out-of-range position `fail()`s with locateEntry's sentence, which the caller's
 * `withCliWording` wrapper turns into the refusal — then the file committed on main under the
 * CLI's own `Cancel <kind>: <title>` subject, waking no role. The claims snapshot precedes the
 * removal and the released parts follow it, as cancelAndAnnounce orders them: the orchestrator
 * may release the claim once the heading leaves. */
export async function cancelBacklogOutcome(root: string, kind: "bug" | "plan", n: number) {
  // Snapshot the claims first: the orchestrator may release the claim once the heading leaves.
  const claims = allLiveClaims(root);
  const removed = kind === "plan" ? cancelPlan(root, n) : cancelBug(root, n);
  const committed = await commitOperatorBacklogEdit(
    root,
    removed.file,
    stampedSubject("operator", `Cancel ${kind}: ${removed.title}`), // vocabulary-ok: the commit prefix stays tumwater(operator):
  );
  const released = kind === "plan" ? plansReleasedBy(plannedPlanEntries(root), removed.title) : [];
  return {
    file: removed.file,
    title: removed.title,
    committed,
    workingOn: claims.get(entryKey(removed.title)) ?? null,
    released,
  };
}

/** The `--top <n>` core the ACP surface injects: moveEntryToTop's splice — position 1
 * `fail()`s with "is already first" and an out-of-range one with locateEntry's wording, which
 * the caller's `withCliWording` wrapper turns into the refusal — then the file committed on
 * main under the CLI's own `Prioritize <kind>: <title>` subject, waking no role. */
export async function topBacklogOutcome(root: string, kind: "bug" | "plan", n: number) {
  const moved = moveEntryToTop(root, kind, n);
  const committed = await commitOperatorBacklogEdit(
    root,
    moved.file,
    stampedSubject("operator", `Prioritize ${kind}: ${moved.title}`), // vocabulary-ok: the commit prefix stays tumwater(operator):
  );
  return { file: moved.file, title: moved.title, committed };
}

/** The `--bottom <n>` core the ACP surface injects: moveEntryToBottom's splice — the last
 * position `fail()`s with "is already last" and an out-of-range one with locateEntry's
 * wording, which the caller's `withCliWording` wrapper turns into the refusal — then the file
 * committed on main under the CLI's own `Defer <kind>: <title>` subject, waking no role. */
export async function bottomBacklogOutcome(root: string, kind: "bug" | "plan", n: number) {
  const moved = moveEntryToBottom(root, kind, n);
  const committed = await commitOperatorBacklogEdit(
    root,
    moved.file,
    stampedSubject("operator", `Defer ${kind}: ${moved.title}`), // vocabulary-ok: the commit prefix stays tumwater(operator):
  );
  return { file: moved.file, title: moved.title, committed };
}

/** The `--edit <n> <title>` core the ACP surface injects: editPlanFromText/editBugFromText's
 * splice — an out-of-range position `fail()`s with locateEntry's wording, which the caller's
 * `withCliWording` wrapper turns into the refusal — keeping the entry's position and original
 * stamp. A rewrite reproducing the entry byte-for-byte is `unchanged` and commits nothing;
 * otherwise the file commits on main under `tumwater(operator): Edit <kind>: <title>`, waking
 * no role, and `committed` is false when the commit failed and the file rolled back. */
export async function editBacklogOutcome(
  root: string,
  kind: "bug" | "plan",
  n: number,
  title: string,
  body: string,
) {
  const text = body === "" ? title : `${title}\n\n${body}`;
  const edited =
    kind === "plan"
      ? editPlanFromText(root, n, text, 'tumwater plan "<title>" [body...]')
      : editBugFromText(root, n, text, 'tumwater bug "<symptom>"');
  if (edited.unchanged)
    return { file: edited.file, title: edited.title, unchanged: true as const, committed: true };
  const committed = await commitOperatorBacklogEdit(
    root,
    edited.file,
    stampedSubject("operator", `Edit ${kind}: ${edited.title}`), // vocabulary-ok: the commit prefix stays tumwater(operator):
  );
  return { file: edited.file, title: edited.title, committed };
}

/** `/backlog [--grep <text>] [--ready | --held] | --done [-n <count>] [--grep <text>]`: the CLI's
 * `tumwater backlog` prose for the same flags — the planned features, open bugs and open
 * questions in one view, or the finished plans and bugs with `--done` — answered through the
 * `backlogOverview` seam (src/cli/cli-query-commands.ts renderBacklogOverviewText). Read-only:
 * it files nothing, commits nothing and wakes no role. */
export const backlogHandler: CommandHandler = async (rest, ctx, deps) =>
  withCliWording(ctx.root, () => deps.backlogOverview(ctx.root, rest));
