/** The `/plan` and `/bug` ACP commands: filing, listing, showing, retiring, releasing and
 * cancelling backlog entries, plus the release/cancel cores the default deps wire in. */

import { rejectFlagLookingValue } from "../cli/cli-args.js";
import { liftedNotePhrase, releaseEntry } from "../backlog/backlog-release.js";
import { cancelledClaimNote, holdAt, stillHeldNote } from "../backlog/backlog-eligibility.js";
import { OPERATOR_FILE_KINDS, cancelBug, cancelPlan } from "../backlog/backlog-write.js";
import { plannedPlanEntries } from "../backlog/backlog.js";
import { entryKey, plansReleasedBy, releasedPartsNote } from "../backlog/backlog-parts.js";
import { allLiveClaims } from "../runner/runner-state-load.js";
import { commitOperatorBacklogEdit } from "../backlog/backlog-commit.js";
import { stampedSubject } from "../run/commit-message.js";
import { requestWake } from "../operator/operator-intent.js";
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
 * `--ready`, `--held`, `--older-than`); `--done`, `--json`, `-f/--follow` and leftover words
 * refuse with the scan's or the seam's sentence. `/plan --show <n>` and
 * `/bug --show <n>` answer the CLI's show prose for the nth active entry instead — read-only
 * like `--list` — and any rest that is not exactly `--show <n>` refuses with the usage sentence.
 * `/plan --retire <n> [--reason <text>]` and the bug twin move the nth active entry to the
 * kind's closed section as a retired record over the CLI's retire write, committing the file on
 * main; any other rest carrying `--retire` refuses with the usage sentence, recording nothing.
 * `/plan --release <n>` and `/bug --release <n>` lift the nth entry's hold instead — the dep's
 * released line, its still-held note or its wake — and every other rest carrying `--release`
 * refuses with the usage sentence, recording nothing. `/plan --cancel <n>` and the bug twin
 * delete the nth entry outright — the CLI's cancelled line, the claim note and the released
 * parts note as further lines — and every other rest carrying `--cancel` refuses with the usage
 * sentence, recording nothing. */
export const fileBacklogHandler = (kind: "bug" | "plan"): CommandHandler =>
  async (rest, ctx, deps, bodyLines) => {
    if (rest[0] === "--list") {
      return withCliWording(ctx.root, () => deps.listBacklog(ctx.root, kind, rest.slice(1)));
    }
    if (rest[0] === "--show") {
      const number = positionFromWord(rest[1]);
      if (number === null || rest.length !== 2)
        throw new Error(`${kind} --show takes a position: /${kind} --show <n>`);
      return deps.showBacklog(ctx.root, kind, number);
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
    const outcome = await deps.fileBacklogEntry(ctx.root, kind, rest.join(" "), bodyLines.join("\n"));
    if (outcome.status === "problem") return outcome.problem;
    if (!outcome.committed)
      return rolledBackSentence(
        "Filing",
        outcome.file,
        `the entry is discarded; re-file it with /${kind} <title> + body lines.`,
      );
    const section = kind === "plan" ? "PLANS.md ## Planned" : "BUGS.md ## Open";
    return `Filed ${kind}: ${outcome.title} — ${section} (${outcome.stamp}).`;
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
