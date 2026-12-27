/**
 * The dashboard's POST backlog/QUESTIONS command handlers (barrelled into
 * gui/gui-endpoint-commands.ts, which routes to them from src/gui/gui-routes.ts):
 * question-answer, backlog-file, backlog-cancel, backlog-retire, backlog-release, backlog-top,
 * backlog-bottom, and backlog-edit — the `checkedBacklogKind` / `checkedEntryPositionAndTitle`
 * validators they share ride with them. Each handler adapts
 * HTTP onto the domain work one layer down (backlog-write, backlog-question-answer, backlog-commit)
 * and touches no socket beyond its own `res`.
 */
import { cancelledClaimNote, holdAt, stillHeldNote, type EntryHold } from "../backlog/backlog-eligibility.js";
import { entryKey, plansReleasedBy, releasedPartsNote } from "../backlog/backlog-parts.js";
import { plannedPlanEntries } from "../backlog/backlog.js";
import { allLiveClaims } from "../runner/runner-state-load.js";
import { commitOperatorBacklogEdit } from "../backlog/backlog-commit.js";
import { stampedSubject } from "../run/commit-message.js";
import { normalizeEntryBody, OPERATOR_FILE_KINDS, tryCancelEntry, bodyStructureProblem, type CancelEntryOutcome } from "../backlog/backlog-write.js";
import { fileBacklogEntry } from "../backlog/backlog-file-entry.js";
import { tryEditEntry, type EditEntryOutcome } from "../backlog/backlog-write-edit.js";
import { tryRetireBug, tryRetirePlan, type RetireEntryOutcome } from "../backlog/backlog-write-retire.js";
import { tryMoveEntryToBottom, tryMoveEntryToTop, tryReleaseEntry, type MoveEntryOutcome, type MoveEntryToBottomOutcome, type ReleaseEntryOutcome } from "../backlog/backlog-release.js";
import { tryAnswerQuestion, UNCLOSED_FENCE_MESSAGE, type AnswerOutcome } from "../backlog/backlog-question-answer.js";
import { requestWake, wakeQuestionAskerGuarded } from "../operator/operator-intent.js";
import { badRequest, okGone, outcomeOrBadRequest, sendJson } from "./gui-http-body.js";
import { collapseWhitespace, gotSuffix } from "../text/text.js";
import { typoSuffix } from "../text/suggest.js";
import { readPostBody } from "./gui-endpoint-common.js";
import type http from "node:http";

/** Shared 400-validation for an entry-target body's `kind` — "bug" or "plan" — the one field
 * the backlog file/cancel/edit endpoints all ask for in the same words. Sends the 400 and
 * returns null when invalid, else the validated kind. */
function checkedBacklogKind(res: http.ServerResponse, body: Record<string, unknown>): "bug" | "plan" | null {
  const kind = body.kind;
  if (kind !== "bug" && kind !== "plan") {
    badRequest(res, `kind must be "bug" or "plan"${gotSuffix(kind)}${typeof kind === "string" ? typoSuffix(kind, ["bug", "plan"]) : ""}`);
    return null;
  }
  return kind;
}

/** Shared 400-validation for an entry-target body's `position` (a positive integer) and
 * `title` (a non-empty string) — the two fields every backlog/QUESTIONS entry drawer asks
 * for, so the question-answer, backlog-cancel, backlog-retire, backlog-release, backlog-top,
 * backlog-bottom, and backlog-edit endpoints report the same two errors and cannot drift on the
 * messages. Sends the 400 and returns null on the first bad field; the validated pair otherwise. */
function checkedEntryPositionAndTitle(
  res: http.ServerResponse,
  body: Record<string, unknown>,
): { position: number; title: string } | null {
  const { position, title } = body;
  if (typeof position !== "number" || !Number.isInteger(position) || position < 1) {
    badRequest(res, `position must be a positive integer${gotSuffix(position)}`);
    return null;
  }
  if (typeof title !== "string" || title === "") {
    badRequest(res, `title must be a non-empty string${gotSuffix(title)}`);
    return null;
  }
  return { position, title };
}

/** Shared 400-validation for a backlog entry-drawer body — the `kind` (checked
 * `checkedBacklogKind`) and the `position` + `title` pair (checked `checkedEntryPositionAndTitle`)
 * the cancel/retire/release/top/bottom/edit endpoints all ask for in the same words, run in that
 * order. The one home of the guard sequence those six handlers used to repeat inline: it sends
 * the first failing 400 and returns null, else the validated `{ kind, position, title }` the
 * drawer's domain call (tryCancelEntry, tryRetirePlan/Bug, tryReleaseEntry, tryMoveEntryToTop,
 * tryMoveEntryToBottom, tryEditEntry) takes. The file and question-answer handlers need only one
 * of the two checks, so
 * they call that validator directly instead. */
function checkedEntryTarget(
  res: http.ServerResponse,
  body: Record<string, unknown>,
): { kind: "bug" | "plan"; position: number; title: string } | null {
  const kind = checkedBacklogKind(res, body);
  if (kind === null) return null;
  const pair = checkedEntryPositionAndTitle(res, body);
  if (pair === null) return null;
  return { kind, position: pair.position, title: pair.title };
}

/** The backlog entry-drawer handlers' shared prologue: readPostBody (400/413 sent on a null
 * return) plus checkedEntryTarget's kind/position/title validation (the first failing 400 sent
 * on a null return), so the cancel/retire/release/top/bottom/edit family states the
 * body-discipline-and-target-check pair once instead of two guard lines per handler. Its null
 * return means the response is already written and the handler must stop; callers keep their
 * own `if (!read) return` bail. Exactly six call sites — handleBacklogCancel,
 * handleBacklogRetire, handleBacklogRelease, handleBacklogTop, handleBacklogBottom, and
 * handleBacklogEdit, the last reading newTitle/newBody off the returned body, so no caller
 * casts body fields after the check. The file and question-answer handlers need only one of
 * the two validator checks and deliberately call checkedBacklogKind or
 * checkedEntryPositionAndTitle directly instead. */
async function readEntryTargetBody(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  example: string,
): Promise<{ body: Record<string, unknown>; kind: "bug" | "plan"; position: number; title: string } | null> {
  const body = await readPostBody(req, res, example);
  if (body === null) return null; // 4xx already sent — oversized, malformed, or not an object
  const target = checkedEntryTarget(res, body);
  if (target === null) return null; // 400 already sent
  return { body, ...target };
}

/** Handle POST /api/question-answer: record the operator's answer to the Nth open question
 * exactly as `tumwater questions answer` does, through the non-exiting tryAnswerQuestion core.
 * The body carries the `title` the operator saw at `position`; a different title there, or no
 * such position, answers 200 { ok: true, status: "gone" } (the outbox moved on — data for the
 * flash line, like /api/prompt-cancel). The decision keeps its lines (`questions answer --file`'s
 * rule): a `## `/`### ` heading line or an unclosed fence in it answers 400 (bodyStructureProblem)
 * with nothing written. An unclosed fence in `## Open` answers 409; a blank
 * decision, a non-positive-integer position, or a missing title answers 400, and so does a
 * filesystem failure (handleConfigSet's precedent). */
export async function handleQuestionAnswer(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const body = await readPostBody(req, res, '{"position": 1, "title": "<heading>", "decision": "..."}');
  if (!body) return;
  const { decision } = body;
  const pair = checkedEntryPositionAndTitle(res, body);
  if (!pair) return;
  const { position, title } = pair;
  if (typeof decision !== "string" || decision.trim() === "") {
    badRequest(res, 'questions answer needs a decision: questions answer <n> "<decision>"');
    return;
  }
  const keptDecision = normalizeEntryBody(decision);
  const problem = bodyStructureProblem(keptDecision);
  if (problem !== null) {
    badRequest(res, problem);
    return;
  }
  const outcome = outcomeOrBadRequest<AnswerOutcome>(res, () => tryAnswerQuestion(root, position, keptDecision, title, true));
  if (outcome === null) return;
  if (outcome.status === "answered") {
    const committed = await commitOperatorBacklogEdit(root, "QUESTIONS.md", stampedSubject("operator", `Answer question: ${outcome.title}`)); // vocabulary-ok: the commit prefix stays tumwater(operator):
    // The wake rides the landed commit only: a rolled-back answer left the question open, and
    // waking the asker for a discarded answer would send it after a phantom. A wake write that
    // fails serves wakeError beside the recorded answer — never a 500 for a write that landed.
    const { wake, failure } = committed
      ? wakeQuestionAskerGuarded(root, outcome.title)
      : { wake: null, failure: null };
    sendJson(res, 200, { ok: true, status: "answered", question: outcome.title, decision: outcome.decision, committed, ...(wake === null ? {} : { wake }), ...(failure === null ? {} : { wakeError: failure }) });
  } else if (outcome.status === "fenced") {
    sendJson(res, 409, { ok: false, error: UNCLOSED_FENCE_MESSAGE });
  } else {
    okGone(res);
  }
}

/** Handle POST /api/backlog-file: the Plans/Bugs tabs' New control — HTTP glue over the shared
 * backlog-file core (src/backlog/backlog-file-entry.ts), the same entry, commit and wake
 * `tumwater bug`/`tumwater plan` produce and Paseo's `/plan`/`/bug` reuse. Body
 * `{"kind": "bug"|"plan", "title": "...", "body": "optional markdown"}`; a problem outcome
 * answers the 400 with its sentence (the core runs the empty-title, wake-length and body
 * structure checks, in that order, before anything is written). */
export async function handleBacklogFile(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const body = await readPostBody(req, res, '{"kind": "plan", "title": "...", "body": "optional markdown"}');
  if (!body) return;
  const kind = checkedBacklogKind(res, body);
  if (!kind) return;
  const rawTitle = typeof body.title === "string" ? body.title : "";
  const outcome = await fileBacklogEntry(root, kind, rawTitle, body.body);
  if (outcome.status === "problem") {
    badRequest(res, outcome.problem);
    return;
  }
  sendJson(res, 200, {
    ok: true,
    file: outcome.file,
    title: outcome.title,
    committed: outcome.committed,
    ...(outcome.wakeFailure === undefined ? {} : { wakeError: outcome.wakeFailure }),
  });
}

/** Handle POST /api/backlog-cancel: the entry drawer's cancel — the same lock and splice as
 * `tumwater plan|bug --cancel <n>` through the non-exiting tryCancelEntry. Body `{"kind":
 * "bug"|"plan", "position": <1-based>, "title": "<heading>"}`; a missing position or a
 * different heading there answers 200 { ok: true, status: "gone" } (the list moved since the
 * poll). A cancelled plan that planned parts required adds `releasedNote` naming them, as
 * `plan --cancel` prints. No wake and no inbox prompt: removing work must not wake a role. */
export async function handleBacklogCancel(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const read = await readEntryTargetBody(req, res, '{"kind": "bug", "position": 1, "title": "<heading>"}');
  if (!read) return;
  const { kind, position, title } = read;
  const claims = allLiveClaims(root);
  const outcome = outcomeOrBadRequest<CancelEntryOutcome>(res, () => tryCancelEntry(root, kind, position, title));
  if (outcome === null) return;
  if (outcome.status === "cancelled") {
    const workingNote = cancelledClaimNote(claims.get(entryKey(outcome.title)) ?? null);
    const releasedNote = kind === "plan" ? releasedPartsNote(plansReleasedBy(plannedPlanEntries(root), outcome.title)) : "";
    const committed = await commitOperatorBacklogEdit(root, outcome.file, stampedSubject("operator", `Cancel ${kind}: ${outcome.title}`)); // vocabulary-ok: the commit prefix stays tumwater(operator):
    sendJson(res, 200, { ok: true, status: "cancelled", file: outcome.file, title: outcome.title, committed, ...(workingNote === "" ? {} : { workingNote }), ...(releasedNote === "" ? {} : { releasedNote }) });
  } else {
    okGone(res);
  }
}

/** Handle POST /api/backlog-retire: the Plans or Bugs drawer's Close without building/fixing — the
 * same move as `tumwater plan --retire <n>` / `tumwater bug --retire <n>` through the
 * non-exiting, title-checked tryRetirePlan/tryRetireBug (the dashboard twin of tryCancelEntry,
 * sharing withLocatedEntry's lookup-under-lock): the nth `## Planned` entry leaves for
 * `## Done`, or the nth `## Open` entry for `## Fixed`, as a retired record (its body kept, a
 * `retired YYYY-MM-DD by the user` heading stamp, a first `**Retired …**` audit line), because
 * the drawer's cancel deletes with no record and an operator working from the dashboard would
 * lose the audit trail the CLI leaves. Body `{"kind": "bug"|"plan", "position": <1-based>,
 * "title": "<heading>"}`; an unknown kind answers 400. An out-of-range position or a heading
 * that differs from the posted title answers 200 { ok: true, status: "gone" } with nothing
 * written (the list moved since the poll); the exact heading is compared under the lock, so a
 * shifted duplicate cannot be retired in the selected one's place. On a match the file is
 * committed on main as `Retire plan: <title>` or `Retire bug: <title>`. No wake and no inbox
 * prompt: retiring work must not wake a role. */
export async function handleBacklogRetire(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const read = await readEntryTargetBody(req, res, '{"kind": "bug"|"plan", "position": 1, "title": "<heading>"}');
  if (!read) return;
  const { kind, position, title } = read;
  const retire = kind === "bug" ? tryRetireBug : tryRetirePlan;
  const outcome = outcomeOrBadRequest<RetireEntryOutcome>(res, () => retire(root, position, title));
  if (outcome === null) return;
  if (outcome.status !== "retired") {
    okGone(res);
    return;
  }
  const committed = await commitOperatorBacklogEdit(root, outcome.file, stampedSubject("operator", `Retire ${kind}: ${outcome.title}`)); // vocabulary-ok: the commit prefix stays tumwater(operator):
  sendJson(res, 200, { ok: true, status: "retired", file: outcome.file, title: outcome.title, retiredOn: outcome.retiredOn, committed });
}

/** Commit a successful backlog write and send the drawer's success response — the same
 * post-write tail the release, move-to-top, and edit handlers repeat: commit the file change on
 * main, re-read the entry's hold (its position may have moved), and send the 200 with the
 * commit and a `heldNote` naming the hold when one still applies (a held entry is not newly
 * eligible, so the caller must not wake a role — the release handler reads the returned hold
 * to decide). `verb` names the action in the commit subject (`Release`/`Prioritize`/`Edit`),
 * `status` is the response's status, and `extra` carries the success body fields only one
 * handler has (release's `lifted`), spread before `committed` so that body's key order stays
 * intact. Returns the hold it read. */
async function respondBacklogWrite(
  res: http.ServerResponse,
  root: string,
  kind: "plan" | "bug",
  position: number,
  outcome: { file: string; title: string },
  verb: string,
  status: string,
  extra: Record<string, unknown> = {},
): Promise<EntryHold> {
  const committed = await commitOperatorBacklogEdit(root, outcome.file, stampedSubject("operator", `${verb} ${kind}: ${outcome.title}`)); // vocabulary-ok: the commit prefix stays tumwater(operator):
  const hold = holdAt(root, kind, position);
  sendJson(res, 200, { ok: true, status, file: outcome.file, title: outcome.title, ...extra, committed, ...(hold === null ? {} : { heldNote: stillHeldNote(hold) }) });
  return hold;
}

/** Handle POST /api/backlog-release: the entry drawer's release — the same lock and splice as
 * `tumwater plan|bug --release <n>` through the non-exiting tryReleaseEntry. Body as
 * backlog-cancel's. A released entry that is not still held is newly eligible, so the kind's
 * role is woken (a held one wakes no role and carries `heldNote`); `gone` and `moved` answer
 * okGone, and an entry with no Refused or Needs review note answers status "not_refused" with no
 * write and no wake. */
export async function handleBacklogRelease(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const read = await readEntryTargetBody(req, res, '{"kind": "bug", "position": 1, "title": "<heading>"}');
  if (!read) return;
  const { kind, position, title } = read;
  const outcome = outcomeOrBadRequest<ReleaseEntryOutcome>(res, () => tryReleaseEntry(root, kind, position, title));
  if (outcome === null) return;
  if (outcome.status === "released") {
    const hold = await respondBacklogWrite(res, root, kind, position, outcome, "Release", "released", { lifted: outcome.lifted });
    if (hold === null) requestWake(root, [OPERATOR_FILE_KINDS[kind].role]);
  } else if (outcome.status === "not_refused") {
    sendJson(res, 200, { ok: true, status: "not_refused", title: outcome.title });
  } else {
    okGone(res);
  }
}

/** Handle POST /api/backlog-top: the entry drawer's Move to top — the same splice as
 * `tumwater plan|bug --top <n>` through the non-exiting tryMoveEntryToTop. Body as
 * backlog-cancel's. Reordering makes no entry newly eligible, so no role is woken (a held entry
 * carries `heldNote`); position 1 answers status "already_first" with no write, and `gone` and
 * `moved` answer okGone. */
export async function handleBacklogTop(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const read = await readEntryTargetBody(req, res, '{"kind": "bug", "position": 2, "title": "<heading>"}');
  if (!read) return;
  const { kind, position, title } = read;
  const outcome = outcomeOrBadRequest<MoveEntryOutcome>(res, () => tryMoveEntryToTop(root, kind, position, title));
  if (outcome === null) return;
  if (outcome.status === "moved_to_top") {
    await respondBacklogWrite(res, root, kind, 1, outcome, "Prioritize", "moved_to_top");
  } else if (outcome.status === "already_first") {
    sendJson(res, 200, { ok: true, status: "already_first", title: outcome.title });
  } else {
    okGone(res);
  }
}

/** Handle POST /api/backlog-bottom: the entry drawer's Move to bottom — the same splice as
 * `tumwater plan|bug --bottom <n>` through the non-exiting tryMoveEntryToBottom, committed as
 * `Defer <kind>: <title>` like the CLI. Body as backlog-cancel's. Deferring makes no entry newly
 * eligible, so no role is woken and no heldNote is added; the last position answers status
 * "already_last" with no write, and `gone` and `moved` answer okGone. */
export async function handleBacklogBottom(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const read = await readEntryTargetBody(req, res, '{"kind": "bug", "position": 1, "title": "<heading>"}');
  if (!read) return;
  const { kind, position, title } = read;
  const outcome = outcomeOrBadRequest<MoveEntryToBottomOutcome>(res, () => tryMoveEntryToBottom(root, kind, position, title));
  if (outcome === null) return;
  if (outcome.status === "moved_to_bottom") {
    const committed = await commitOperatorBacklogEdit(root, outcome.file, stampedSubject("operator", `Defer ${kind}: ${outcome.title}`)); // vocabulary-ok: the commit prefix stays tumwater(operator):
    sendJson(res, 200, { ok: true, status: "moved_to_bottom", file: outcome.file, title: outcome.title, committed });
  } else if (outcome.status === "already_last") {
    sendJson(res, 200, { ok: true, status: "already_last", title: outcome.title });
  } else {
    okGone(res);
  }
}

/** Handle POST /api/backlog-edit: the entry drawer's edit — tryEditEntry's title-checked,
 * in-place rewrite under the state lock. Body `{"kind", "position", "title", "newTitle",
 * "newBody"}`; a missing position or a different heading there answers 200 { ok: true, status:
 * "gone" }; text identical to the entry's own answers 200 { ok: true, status: "unchanged", file,
 * title } with nothing written or committed; a rebuilt file that would add a backlog finding the
 * file does not already carry answers 400 with the write door's sentence and writes nothing. An
 * edited entry that is still held adds `heldNote` (stillHeldNote). The body keeps its line
 * structure. No wake and no inbox prompt: whichever run picks the entry up refines it. */
export async function handleBacklogEdit(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const read = await readEntryTargetBody(req, res, '{"kind": "bug", "position": 1, "title": "<heading>", "newTitle": "...", "newBody": "..."}');
  if (!read) return;
  const { kind, position, title, body } = read;
  const { newTitle, newBody } = body;
  if (typeof newTitle !== "string" || collapseWhitespace(newTitle) === "") {
    badRequest(res, "newTitle required");
    return;
  }
  if (typeof newBody !== "string") {
    badRequest(res, "newBody must be a string");
    return;
  }
  const problem = bodyStructureProblem(newBody.replace(/\r\n?/g, "\n"));
  if (problem !== null) {
    badRequest(res, problem);
    return;
  }
  const outcome = outcomeOrBadRequest<EditEntryOutcome>(res, () => tryEditEntry(root, kind, position, title, newTitle, newBody));
  if (outcome === null) return;
  if (outcome.status === "edited") {
    await respondBacklogWrite(res, root, kind, position, outcome, "Edit", "edited");
  } else if (outcome.status === "unchanged") {
    sendJson(res, 200, { ok: true, status: "unchanged", file: outcome.file, title: outcome.title });
  } else if (outcome.status === "refused") {
    badRequest(res, outcome.problem);
  } else {
    okGone(res);
  }
}
