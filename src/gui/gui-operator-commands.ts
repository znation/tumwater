/**
 * The dashboard's POST operator-lifecycle command handlers (barrelled into
 * gui/gui-endpoint-commands.ts, which routes to them from src/gui/gui-routes.ts): reset-counters,
 * restart, reclaim, abort, stop-schedule, role-notes, role-lessons, retire, revert, brief-edit,
 * post-review-accept/requeue/show/match, commit-backlog, and archive-backlog — every POST handler
 * that is not prompt/backlog/config/team (post-review-show and reviews-match are the two GET
 * reads here; the rest are writes). Each handler
 * adapts HTTP onto the domain work
 * one layer down (operator-intent, role-notes-write, brief-edit) and touches no socket beyond
 * its own `res`.
 */
import { resyncRootInstall, rootInstallResyncLines, type RootInstallResync } from "../build/dep-install.js";
import { cancelScheduledStopMessage, requestAbort, requestAbortAll, requestModelCheck, requestResetCounters, requestRestart, requestScheduledStop, runManualReclaim } from "../operator/operator-intent.js";
import { killOrphans, orphanKillLines, type OrphanKillReport } from "../doctor/doctor-orphans.js";
import { dropBrokenPins, brokenPinDropLines, type BrokenPinDrop, retireLeftovers, leftoverRetireLines, type LeftoverRetireReport } from "../doctor/doctor-contention-checks.js";
import { commitUncommittedBacklog, backlogCommitMessage, type BacklogCommitReport } from "../doctor/doctor-backlog.js";
import { archiveFinishedOnMain, describeArchivedFile, NOTHING_TO_ARCHIVE_MESSAGE, type ArchiveOnMainOutcome } from "../backlog/backlog-archive.js";
import { loadConfigSafe } from "../config/config.js";
import { saveRoleNote, clearRoleLessons, readRoleLessons, retireRoleLesson } from "../roles/role-notes-write.js";
import { roleLessonsPath, roleNotesPath, MERGE_LOCK_WAIT_MS } from "../paths.js";
import { DIRECTOR_ROLE } from "../roles/roles.js";
import { artifactPhrase, retireRole } from "../operator/operator-retire.js";
import { previewRevert, revertFollowUp, revertMergedCommit } from "../operator/operator-revert.js";
import { acceptPostReviewBySha, type AcceptPostReviewByShaOutcome } from "../review/post-merge-review-accept.js";
import { readPostReviews } from "../review/post-merge-review.js";
import { isCalendarDay, requeueDroppedReviews } from "../review/post-merge-review-requeue.js";
import { currentBranch, targetBranch } from "../git/git.js";
import { postReviewMatchesGrep, renderPostReviewDetail } from "../review/post-merge-review-render.js";
import { shortSha } from "../text/format.js";
import { editBriefText } from "../brief/brief-edit.js";
import { requireStringField, configuredRoleIds, requireSha, requireGrep } from "./gui-args.js";
import { badRequest, outcomeOrBadRequest, sendJson } from "./gui-http-body.js";
import { errorMessage, gotSuffix } from "../text/text.js";
import { readPostBody, readRoleBody, readShaBody, sendRequestResult } from "./gui-endpoint-common.js";
import { wakeInSecondsMs } from "./gui-team-commands.js";
import type http from "node:http";

/** The shared body of the dashboard's Health/Action buttons that run a domain function and
 * answer its text lines joined with "; ": readPostBody (400/413 sent on a null return) plus the
 * one sendJson built from the caller's `ok` predicate and line renderer. kill-orphans,
 * drop-broken-pins, retire-leftovers and resync-install each restated this read-then-reply
 * flow, differing only in what they run and how they say ok; this is the one home so the body
 * discipline and the "; " joining cannot drift between them. commit-backlog and
 * archive-backlog deliberately do not ride it (they carry extra payload fields or multi-branch
 * replies), and neither does sendRequestResult's marker family (a different reply shape). */
async function runLinesAction<Rep>(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  root: string,
  run: (root: string) => Promise<Rep>,
  ok: (report: Rep) => boolean,
  lines: (report: Rep) => string[],
): Promise<void> {
  const body = await readPostBody(req, res, "{}");
  if (!body) return;
  const report = await run(root);
  sendJson(res, 200, { ok: ok(report), message: lines(report).join("; ") });
}

/** Handle POST /api/reset-counters: the dashboard's counter reset — the same marker-writing
 * core `tumwater reset-counters` calls (requestResetCounters). Same body discipline and
 * `{}` → every configured role default as /api/wake (configuredRoleIds). */
export async function handleResetCounters(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const read = await readRoleBody(req, res, '{"role": "feature"}', root, true);
  if (!read) return;
  sendJson(res, 200, {
    ok: true,
    message: requestResetCounters(root, read.role === undefined ? configuredRoleIds(root) : [read.role]),
  });
}

/** Handle POST /api/stop-schedule: the dashboard's "Stop the team later" control — the same
 * cores `tumwater stop --in`/`--cancel` call (requestScheduledStop, cancelScheduledStopMessage).
 * `{"cancel": true}` drops the marker (no live team needed, like the CLI); otherwise
 * `inSeconds` is required and takes /api/wake's positive-finite-and-capped rule. A stopped
 * team answers 409 with the not-running error. */
export async function handleStopSchedule(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const body = await readPostBody(req, res, '{"inSeconds": 7200}');
  if (!body) return;
  if (body.cancel === true) {
    if (body.inSeconds !== undefined) {
      badRequest(res, "cancel and inSeconds cannot be combined");
      return;
    }
    sendJson(res, 200, { ok: true, message: cancelScheduledStopMessage(root) });
    return;
  }
  const inMs = wakeInSecondsMs(res, body);
  if (inMs === null) return;
  if (inMs === undefined) {
    badRequest(res, "inSeconds or cancel is required");
    return;
  }
  sendRequestResult(res, requestScheduledStop(root, inMs));
}

/** Handle POST /api/restart: the dashboard's build-stale alert's refresh button — the same
 * marker-writing core a CLI surface would call (requestRestart), so the wording and the
 * not-pending refusal cannot drift. The not-pending error comes back 409 like /api/abort's
 * not-live one: the request is valid but nothing can act on it. Same body discipline as
 * /api/wake (readJsonObject → 400 malformed/non-object, 413 oversized; the body itself is
 * ignored — there are no options to force a restart). */
export async function handleRestart(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const body = await readPostBody(req, res, "{}");
  if (!body) return;
  sendRequestResult(res, requestRestart(root));
}

/** Handle POST /api/reclaim: the dashboard disk row's reclaim button — the same manual pass
 * `tumwater reclaim` runs (runManualReclaim), answering its confirmation verbatim. Same body
 * discipline as /api/restart (the body is ignored); a throw reaches the server's outer 500. */
export async function handleReclaim(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const body = await readPostBody(req, res, "{}");
  if (!body) return;
  sendJson(res, 200, { ok: true, message: await runManualReclaim(root) });
}

/** Handle POST /api/model-check: the dashboard's failed-model-check banner's `Re-check now`
 * button — the same requestModelCheck the `tumwater model-check` core drops, so the dashboard
 * and the CLI cannot drift. Same body discipline as /api/restart (the body is ignored — there
 * are no options to force); with no live team the request is refused 409 with
 * NO_HARNESS_ERROR and nothing is written. */
export async function handleModelCheck(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const body = await readPostBody(req, res, "{}");
  if (!body) return;
  sendRequestResult(res, requestModelCheck(root));
}

/** Handle POST /api/kill-orphans: the dashboard Health card's Kill orphans button — the same
 * killOrphans `tumwater doctor --kill-orphans` runs, answering its lines joined with "; ". Same
 * body discipline as /api/reclaim; `ok` is false when the scan failed or a signal was refused. */
export async function handleKillOrphans(req: http.IncomingMessage, res: http.ServerResponse, root: string, kill: (root: string) => Promise<OrphanKillReport> = killOrphans): Promise<void> {
  return runLinesAction(req, res, root, kill, (r) => !("error" in r) && r.failed.length === 0, orphanKillLines);
}

/** Handle POST /api/doctor-drop-broken-pins: the dashboard Health card's Drop broken pins
 * button — the same dropBrokenPins `tumwater doctor --drop-broken-pins` runs, answering its
 * lines joined with "; ". `ok` is false when any pin could not be dropped. Same body discipline
 * as /api/kill-orphans; `drop` is injectable so a test need not touch git. */
export async function handleDropBrokenPins(req: http.IncomingMessage, res: http.ServerResponse, root: string, drop: (root: string) => Promise<BrokenPinDrop> = dropBrokenPins): Promise<void> {
  return runLinesAction(req, res, root, drop, (r) => r.failed.length === 0, brokenPinDropLines);
}

/** Handle POST /api/doctor-retire-leftovers: the dashboard Health card's Retire leftovers
 * button — the same retireLeftovers `tumwater doctor --retire-leftovers` runs (with the loaded
 * config, never `--force`), answering its lines joined with "; ". `ok` is false when any role's
 * retire was refused. Same body discipline as /api/kill-orphans; `retire` is injectable so a
 * test need not touch git. */
export async function handleRetireLeftovers(req: http.IncomingMessage, res: http.ServerResponse, root: string, retire: (root: string) => Promise<LeftoverRetireReport> = (r) => retireLeftovers(r, loadConfigSafe(r).config)): Promise<void> {
  return runLinesAction(req, res, root, retire, (r) => r.failed.length === 0, leftoverRetireLines);
}

/** Handle POST /api/doctor-commit-backlog: the dashboard Health card's Commit backlog button —
 * the same commitUncommittedBacklog `tumwater doctor --commit-backlog` runs, answering its
 * lines joined with "; " through the shared backlogCommitMessage, plus the report's fields so the
 * card can repaint precisely. `ok` is false when any file's commit failed. Same body discipline
 * as /api/kill-orphans; `commit` is injectable so a test need not touch git. commitUncommitted-
 * Backlog never throws, so an off-base or unreadable checkout lands as the skip sentence, not a
 * 500. */
export async function handleCommitBacklog(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  root: string,
  commit: (root: string) => Promise<BacklogCommitReport> = (r) => commitUncommittedBacklog(r, loadConfigSafe(r).config),
): Promise<void> {
  const body = await readPostBody(req, res, "{}");
  if (!body) return;
  const report = await commit(root);
  sendJson(res, 200, { ok: report.failed.length === 0, message: backlogCommitMessage(report), committed: report.committed, failed: report.failed, skipped: report.skipped, base: report.base });
}

/** Handle POST /api/doctor-archive-backlog: the dashboard Health card's Archive backlog
 * button — the same archiveFinishedOnMain `tumwater archive` runs (holding the merge lock),
 * answering its message verbatim. `ok` is true when the finished entries were archived or
 * there was nothing to archive; `skipped` (an off-base checkout, uncommitted backlog/archive
 * files, or an unreadable file) answers `ok: false` with the skip reason and writes nothing.
 * The archived body also carries the full commit sha and the moved files so the card can
 * repaint precisely. Same body discipline as /api/kill-orphans; `archive` is injectable so a
 * test need not touch git or hold the merge lock. */
export async function handleArchiveBacklog(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  root: string,
  archive: (root: string) => Promise<ArchiveOnMainOutcome> = (r) => archiveFinishedOnMain(r, { lockTimeoutMs: MERGE_LOCK_WAIT_MS }),
): Promise<void> {
  const body = await readPostBody(req, res, "{}");
  if (!body) return;
  const outcome = await archive(root);
  if (outcome.status === "nothing") {
    sendJson(res, 200, { ok: true, message: NOTHING_TO_ARCHIVE_MESSAGE });
    return;
  }
  if (outcome.status === "skipped") {
    sendJson(res, 200, { ok: false, message: `nothing archived: ${outcome.reason}` });
    return;
  }
  sendJson(res, 200, {
    ok: true,
    message: [...outcome.moved.map(describeArchivedFile), `committed ${shortSha(outcome.commit)}`].join("; "),
    archived: true,
    commit: outcome.commit,
    moved: outcome.moved,
  });
}

/** Handle POST /api/doctor-resync-install: the dashboard Health card's Re-sync install button —
 * the terminal twin of `tumwater doctor --resync-install`, both reached
 * through the same resyncRootInstall. It answers the same lines the CLI prints
 * (rootInstallResyncLines, joined with "; "), its `ok` matching the report so the card can
 * repaint. Same body discipline as /api/kill-orphans; `resync` is injectable so a test need not
 * hold the merge lock or touch the registry. resyncRootInstall never throws, so a lock/blog
 * failure lands as the failure line, not a 500. */
export async function handleResyncInstall(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  root: string,
  resync: (root: string) => Promise<RootInstallResync> = resyncRootInstall,
): Promise<void> {
  return runLinesAction(req, res, root, resync, (r) => r.ok, rootInstallResyncLines);
}

/** Handle POST /api/abort: the dashboard's per-row abort control — the same marker-writing
 * core `tumwater abort` calls (requestAbort). The role is required and validated like
 * /api/transcript; requestAbort's not-live error comes back 409 — the marker is valid but
 * nothing can consume it, a conflict rather than a client 400. The director variant's
 * message (the discarded-prompt note) rides through verbatim. */
export async function handleAbort(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const read = await readRoleBody(req, res, '{"role": "feature"}', root);
  if (!read) return;
  sendRequestResult(res, requestAbort(root, read.role));
}

/** Handle POST /api/abort-all: the dashboard Roles card's Abort all button — the same
 * marker-writing core `tumwater abort --all` calls (requestAbortAll). It reads no body (the
 * request targets every enabled runner), so a stale `role` field from another request changes
 * nothing; requestAbortAll's not-live error comes back 409 like /api/abort's, through
 * sendRequestResult. */
export async function handleAbortAll(_req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  sendRequestResult(res, requestAbortAll(root));
}

/** Handle POST /api/role-notes: the role drawer's notes Edit/Clear — the same saveRoleNote
 * `tumwater role <id> --notes-file` / `--clear-notes` call, so the 4 KB cap and its wording
 * cannot drift. `"text": ""` clears. The director has no notes (400, the CLI's wording); a
 * non-string text is a 400 before anything is written; an over-cap note is a 400 carrying
 * saveRoleNote's byte-count message. */
export async function handleRoleNotes(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const read = await readRoleBody(req, res, '{"role": "feature", "text": "…"}', root);
  if (!read) return;
  const { body, role } = read;
  if (role === DIRECTOR_ROLE) return badRequest(res, "the director has no notes");
  const text = requireStringField(res, body, "text", `the full replacement note, or "" to clear it`);
  if (text === null) return;
  const message = outcomeOrBadRequest(res, () => saveRoleNote(roleNotesPath(root, role), text));
  if (message === null) return;
  sendJson(res, 200, { ok: true, message });
}
/** Handle POST /api/role-lessons: the role drawer's lessons Clear — the same clearRoleLessons
 * `tumwater role <id> --clear-lessons` calls, so the two stores clear independently and cannot
 * drift. The note is left untouched. The director has no lessons (400, the CLI's wording). A
 * corrupted (hand-corrupted) lessons file answers a 400 carrying the parse's message rather
 * than being cleared from a mistaken read. */
export async function handleRoleLessons(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const read = await readRoleBody(req, res, '{"role": "feature"}', root);
  if (!read) return;
  const { role } = read;
  if (role === DIRECTOR_ROLE) return badRequest(res, "the director has no lessons");
  if (outcomeOrBadRequest(res, () => clearRoleLessons(roleLessonsPath(root, role))) === null) return;
  sendJson(res, 200, { ok: true, message: `lessons cleared` });
}
/** Handle POST /api/role-lesson-retire: the role drawer's per-lesson Retire — the same
 * retireRoleLesson core the lessons store drops one lesson with, so the atomic write and the
 * kept next-id counter cannot drift. The id must read L<n> (a positive integer); a well-formed id
 * the store does not hold is a 409 checked before the write, since retireRoleLesson's own message
 * names the run-only tumwater-notes shim. A corrupted store is a 400 carrying the parse's message
 * and is left as it was. The note is never touched. */
export async function handleRoleLessonRetire(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const read = await readRoleBody(req, res, '{"role": "feature", "id": "L1"}', root);
  if (!read) return;
  const { body, role } = read;
  if (role === DIRECTOR_ROLE) return badRequest(res, "the director has no lessons");
  const id = body.id;
  if (typeof id !== "string" || !/^L[1-9]\d*$/.test(id)) return badRequest(res, `the lesson id must look like L<n>, e.g. "L1"`);
  const lessons = roleLessonsPath(root, role);
  const outcome = outcomeOrBadRequest(res, () => {
    if (!readRoleLessons(lessons).lessons.some((l) => l.id === id)) return "missing" as const;
    retireRoleLesson(lessons, id);
    return "retired" as const;
  });
  if (outcome === null) return;
  if (outcome === "missing") {
    return sendJson(res, 409, { error: `no lesson ${id} in ${role}'s lessons — it may already be retired` });
  }
  sendJson(res, 200, { ok: true, message: `${id} retired` });
}
/** Handle POST /api/retire: the Settings view's Retire button — the same retireRole core
 * `tumwater retire --role <id>` calls, never forced (a `force` key is a 400 naming the CLI
 * override). A rail's refusal or an unreadable tumwater.json is a 409 carrying the core's
 * message and removes nothing; success answers what was removed in the CLI's wording. */
export async function handleRetire(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const read = await readRoleBody(req, res, '{"role": "improve"}', root);
  if (!read) return;
  const { body, role } = read;
  if (body.force !== undefined) return badRequest(res, "the dashboard never forces a retire — run `tumwater retire --role <id> --force` from the CLI");
  try {
    const { removed, skipped } = await retireRole(root, role, {});
    const message = removed.length === 0 ? `nothing to remove for role ${role}` : removed.map((a) => `removed ${artifactPhrase(a, role)}`).join("; ");
    sendJson(res, 200, { ok: true, removed, skipped, message });
  } catch (err) {
    sendJson(res, 409, { error: errorMessage(err) });
  }
}
/** Handle POST /api/revert: the History drill-down's "Revert this change" button — the same
 * cores `tumwater revert <sha> [--dry-run]` calls. A `sha` that is not 4-64 hex digits (so never
 * a flag or a ref name) or a non-boolean `dryRun` is a 400 and runs nothing. `dryRun: true`
 * answers `{ ok, preview }` (previewRevert, writing nothing); otherwise the revert commits and
 * answers `{ ok, headSha, beforeSha, message }`. A core's refusal is a 409 with its wording. */
export async function handleRevert(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const parsed = await readShaBody(req, res);
  if (parsed === null) return;
  const { body, sha } = parsed;
  if (body.dryRun !== undefined && typeof body.dryRun !== "boolean")
    return badRequest(res, `"dryRun" must be true or false${gotSuffix(body.dryRun)}`);
  if (body.dryRun === true) {
    const preview = await previewRevert(root, sha);
    if (!preview.ok) return sendJson(res, 409, { error: preview.error });
    return sendJson(res, 200, { ok: true, preview });
  }
  const result = await revertMergedCommit(root, sha);
  if (!result.ok) return sendJson(res, 409, { error: result.error });
  const followUp = revertFollowUp(result.subject);
  sendJson(res, 200, {
    ok: true,
    headSha: result.headSha,
    beforeSha: result.beforeSha,
    subject: result.subject,
    message: `main is now ${shortSha(result.headSha)}${followUp === null ? "" : ` — ${followUp}`}`,
  });
}
/** Handle POST /api/post-review-accept: the Post-merge reviews card row's two-click Accept —
 * the browser twin of `tumwater reviews --accept <n>`, resolving by commit (the same removal
 * `acceptPostReviewBySha` the CLI's position variant shares). A `sha` that is not 4-64 hex
 * digits is a 400 and runs nothing. A sha no longer in the queue (a concurrent drain already
 * settled it) is a 200 `{ status: "gone" }` data, not an error. A `fixed` (already landed
 * its repair) entry is a 409 and changes nothing. A rejected entry waits on nothing and is
 * accepted like any pending one. Otherwise it answers the
 * accepted entry's role/commit/summary and removes the entry. */
export async function handlePostReviewAccept(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const parsed = await readShaBody(req, res);
  if (parsed === null) return;
  const { sha } = parsed;
  const outcome: AcceptPostReviewByShaOutcome = acceptPostReviewBySha(root, sha);
  if (outcome.status === "gone") return sendJson(res, 200, { ok: true, status: "gone" });

  if (outcome.status === "settled")
    return sendJson(res, 409, { error: `post-merge review ${shortSha(outcome.commit)} already merged its fix on main — nothing to accept` });
  if (outcome.status !== "accepted") return;
  sendJson(res, 200, {
    ok: true,
    status: "accepted",
    role: outcome.role,
    commit: outcome.commit,
    summary: outcome.summary,
    message: `accepted the post-merge review of ${shortSha(outcome.commit)} unreviewed — ${outcome.summary}`,
  });
}
/** Handle POST /api/post-review-requeue: the Post-merge reviews card's Requeue dropped — the
 * browser twin of `tumwater reviews --requeue-dropped --since <day>`, through the same
 * requeueDroppedReviews the CLI runs. A `since` that is not a string, or not a real YYYY-MM-DD
 * day, is a 400 and writes nothing. Otherwise it answers the result's since, queued and skipped
 * with ok and a message. */
export async function handlePostReviewRequeue(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const body = await readPostBody(req, res, '{"since": "YYYY-MM-DD"}');
  if (!body) return;
  const since = requireStringField(res, body, "since", "the local calendar day to requeue dropped reviews from, written YYYY-MM-DD");
  if (since === null) return;
  if (!isCalendarDay(since)) return badRequest(res, `"since" needs a YYYY-MM-DD day, got "${since}"`);
  const mainBranch = targetBranch(loadConfigSafe(root).config?.baseBranch, await currentBranch(root));
  const result = await requeueDroppedReviews(root, since, mainBranch);
  sendJson(res, 200, {
    ok: true,
    since: result.since,
    queued: result.queued,
    skipped: result.skipped,
    message: `queued ${result.queued} dropped post-merge reviews from ${since} — skipped ${result.skipped.alreadyQueued} already queued, ${result.skipped.notOnMain} not on main, ${result.skipped.unresolved} unresolved`,
  });
}
/** Handle GET /api/reviews-match?grep=<text>: the Post-merge reviews card's body-match read —
 * the browser twin of `tumwater reviews --grep`, answering the ascending 0-based indexes of the
 * entries in readPostReviews(root) whose verdict body (or any other field) contains the trimmed
 * text, beside the commit at each index. The card remembers those commits so an answer read
 * from a newer queue cannot hand its body match to a different row in a stale status poll.
 * /api/status carries the queue without its bodies, so this is the only way the card finds a
 * body-only match without bodies riding the 1-second status poll. A missing or blank grep is a
 * 400 and writes nothing. */
export function handleReviewsMatch(q: URLSearchParams, res: http.ServerResponse, root: string): void {
  const needle = requireGrep(q, res);
  if (needle === null) return;
  const entries = readPostReviews(root);
  const indexes: number[] = [];
  entries.forEach((entry, i) => {
    if (postReviewMatchesGrep(entry, needle)) indexes.push(i);
  });
  sendJson(res, 200, { indexes, commits: indexes.map((i) => entries[i]!.commit) });
}
/** Handle GET /api/post-review-show?sha=<commit>: the Post-merge reviews card row's View — the
 * browser twin of `tumwater reviews --show <n>`, answering renderPostReviewDetail's whole text
 * with the entry's 1-based position. The entry is found by its commit (a prefix of it, so the
 * card's full commit and a short sha both resolve), not by position, because the queue drains
 * under the card. A missing or non-hex `sha` is a 400; a commit no entry matches answers
 * 200 `{ ok: false, message }`. It writes nothing and needs no ready repo. */
export function handlePostReviewShow(q: URLSearchParams, res: http.ServerResponse, root: string): void {
  const sha = requireSha(res, q.get("sha"));
  if (sha === null) return;
  const entries = readPostReviews(root);
  const index = entries.findIndex((e) => e.commit.toLowerCase().startsWith(sha.toLowerCase()));
  if (index < 0) {
    sendJson(res, 200, { ok: false, message: `post-merge review ${shortSha(sha)} is no longer in the post-merge review queue` });
    return;
  }
  const entry = entries[index]!;
  sendJson(res, 200, { position: index + 1, commit: entry.commit, text: renderPostReviewDetail(entry, index + 1, Date.now()) });
}

/** Handle POST /api/brief: replace the brief text through editBriefText — the same
 * checks, locked write, and commit as `tumwater brief --file`. A non-string prompt or any
 * refusal is a 400 and writes nothing. */
export async function handleBriefEdit(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<void> {
  const body = await readPostBody(req, res, '{"prompt": "…"}');
  if (!body) return;
  const prompt = requireStringField(res, body, "prompt", "the full replacement brief");
  if (prompt === null) return;
  const outcome = await editBriefText(root, prompt);
  if (!outcome.ok) return badRequest(res, outcome.error);
  sendJson(res, 200, { file: outcome.file, changed: outcome.changed, committed: outcome.committed, branch: outcome.branch });
}
