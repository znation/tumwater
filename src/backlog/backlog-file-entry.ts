/** The backlog-file core the dashboard and Paseo share (plans/paseo-acp.md part 7): the exact
 * sequence POST /api/backlog-file ran inline — the empty-title check, the wake-length check
 * before anything is written, the body's normalization and structure check, the filing itself
 * (fileEntryWithBody, whose stamp and section the dashboard's endpoint and `tumwater plan`/
 * `tumwater bug` share), the commit of the written file on main, and — on a landed commit
 * only — the wake of the owning role: a rolled-back write wakes no role, leaving the team
 * no phantom entry to chase. Lifted out of the dashboard's HTTP handler so `/plan` and `/bug`
 * in an ACP session file the same entry with the same commit and wake. Returns an outcome:
 * `filed` with the file, title, stamp and whether the commit landed, or `problem` with the
 * one sentence the dashboard's handler answers 400 with, verbatim. */
import { commitOperatorBacklogEdit } from "./backlog-commit.js";
import { stampedSubject } from "../run/commit-message.js";
import { fileEntryWithBody, normalizeEntryBody, bodyStructureProblem, OPERATOR_FILE_KINDS } from "./backlog-write.js";
import { promptLengthProblem } from "../inbox/inbox-submit.js";
import { submitRolePromptAndWakeGuarded } from "../operator/operator-intent.js";
import { collapseWhitespace } from "../text/text.js";

/** What one filing attempt answers: `filed` once the entry is under its section, the file is
 * committed on main (or could not be — `committed: false`, never thrown, the file rolled back
 * to HEAD) and the owning role woken — the wake riding the landed commit only, and a wake tail
 * that fails after the commit landed reported in `wakeFailure` (the entry stays filed); or
 * `problem` with the sentence that stopped it before anything was written. */
export type FileEntryOutcome =
  | { status: "filed"; file: string; title: string; stamp: string; committed: boolean; wakeFailure?: string }
  | { status: "problem"; problem: string };

/** File one operator entry under the kind's section, commit the file on main, and wake the
 * role the kind owns. `rawTitle` is the title as typed (folded here; the caller has already
 * coerced a missing one to ""), `rawBody` the body as typed (`undefined` for none — a value of
 * another type answers the problem sentence, checked after the title so the dashboard's error
 * order is kept). The checks run in the dashboard handler's order: the title, the wake's
 * length (an over-long wake would throw after the entry merged), then the body. The write door
 * (writeDoorFinding inside appendEntryLocked, under the primary-worktree lock) runs last,
 * against the exact candidate the write would commit: a filing that would add a backlog
 * finding the file does not already carry answers the problem sentence, and no commit and no
 * wake follow — both ride a successful write only. */
export async function fileBacklogEntry(
  root: string,
  kind: "bug" | "plan",
  rawTitle: string,
  rawBody: unknown,
): Promise<FileEntryOutcome> {
  if (collapseWhitespace(rawTitle) === "") {
    return { status: "problem", problem: "title required" };
  }
  const { role, wakeText } = OPERATOR_FILE_KINDS[kind];
  const wakeProblem = promptLengthProblem(wakeText(collapseWhitespace(rawTitle)), role);
  if (wakeProblem) {
    return { status: "problem", problem: wakeProblem };
  }
  if (rawBody !== undefined && typeof rawBody !== "string") {
    return { status: "problem", problem: "body must be a string" };
  }
  const entryBody = normalizeEntryBody(rawBody ?? "");
  const bodyProblem = bodyStructureProblem(entryBody);
  if (bodyProblem) {
    return { status: "problem", problem: bodyProblem };
  }
  const filing = fileEntryWithBody(root, kind, rawTitle, entryBody);
  if ("refused" in filing) {
    return { status: "problem", problem: filing.refused };
  }
  const filed = filing.filed;
  const committed = await commitOperatorBacklogEdit(root, filed.file, stampedSubject("operator", `File ${kind}: ${filed.title}`)); // vocabulary-ok: the commit prefix stays tumwater(operator):
  // The wake rides the landed commit only: a rolled-back filing left no entry in the file, and
  // waking the role for a discarded one would send it after a phantom. A wake tail that fails
  // after the commit landed is reported in wakeFailure, never thrown as the filing's failure.
  const wake = committed
    ? submitRolePromptAndWakeGuarded(root, role, wakeText(filed.title))
    : { wake: null, failure: null };
  return {
    status: "filed",
    file: filed.file,
    title: filed.title,
    stamp: filed.stamp,
    committed,
    ...(wake.failure === null ? {} : { wakeFailure: wake.failure }),
  };
}
