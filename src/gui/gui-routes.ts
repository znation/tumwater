/** The dashboard's route table: the `METHOD path` key → handler map `startGui` dispatches on,
 * keyed so dispatch is a single lookup. The table is split out of gui-server.ts so the server
 * keeps only the socket and the reload wiring (the gates live in gui-gates.ts) — this module
 * owns the routing and the static page. `servePage` serves the static HTML page; the rest adapt
 * HTTP onto the per-domain endpoint handlers (GET via gui-endpoints.ts, POST via
 * gui-endpoint-commands.ts). */
import type http from "node:http";
import { GUI_PAGE } from "../ui/gui/gui-page.js";
import { statusPayload } from "../ui/status-payload.js";
import { sendJson } from "./gui-http-body.js";
import {
  handleBacklog, handleBacklogMatch,
  handleBrief,
  handlePrinciples,
  handleConfig,
  handleConfigDiff,
  handleDiff,
  handleFailures,
  handleReport,
  handleHistory,
  handleLogs,
  handlePromptShow,
  handlePromptText,
  handleRun,
  handleRole,
  handleTranscript,
  handleDoctor,
  handleRetireList,
} from "./gui-endpoints.js";
import {
  handleAbort,
  handleAbortAll,
  handleBriefEdit,
  handleBudget,
  handleConfigSet,
  handleConfigUnset,
  handleRoleCap,
  handleRoleEnable,
  handleRoleDisable,
  handleRoleInstances,
  handleRoleInterval,
  handleRoleInstructions,
  handleRoleModel,
  handleRoleQuietHours,
  handleNotifyTest,
  handlePause,
  handlePauseRole,
  handlePrompt,
  handleBacklogFile,
  handleBacklogCancel,
  handleBacklogRetire,
  handleBacklogRelease,
  handleBacklogTop,
  handleBacklogBottom,
  handleBacklogEdit,
  handlePromptCancel,
  handlePromptEdit,
  handlePromptRole,
  handlePromptTop,
  handlePromptBottom,
  handleQuestionAnswer,
  handleReclaim,
  handleModelCheck,
  handleKillOrphans,
  handleDropBrokenPins,
  handleCommitBacklog,
  handleResyncInstall,
  handleRetireLeftovers,
  handleArchiveBacklog,
  handleRestart,
  handleStopSchedule,
  handleResetCounters,
  handleRoleNotes,
  handleRoleLessons,
  handleRoleLessonRetire,
  handleRetire,
  handleRevert,
  handlePostReviewAccept,
  handlePostReviewRequeue,
  handlePostReviewShow,
  handleReviewsMatch,
  handleQuarantineRelease,
  handleQuarantineShow,
  handleSalvageList,
  handleSalvageShow,
  handleSalvageApply,
  handleSalvageDrop,
  handleIssuesList,
  handleIssuesShow,
  handleWake,
  handleWakeCancel,
} from "./gui-endpoint-commands.js";

/** A dashboard route handler: the one callback shape guiRoutes stores per `METHOD path`, so its
 * table can hold the page, the JSON GET handlers, and the POST operator handlers together.
 * `target` is the already-parsed request URL (parseRequestTarget); a handler that needs the
 * query reads it from there instead of re-parsing req.url. */
type RouteHandler = (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  target: URL,
) => void | Promise<void>;

/** The route table `startGui` dispatches on, keyed by `METHOD path`. Each path appears once
 * (the page's two spellings share servePage), so lookup order carries no meaning. A handler
 * that needs the query reads the one parsed target (parseRequestTarget) — routing matched
 * its exact pathname, so the target is non-null. */
export function buildGuiRoutes(root: string, startupBuildSha: string | null): Record<string, RouteHandler> {
  const servePage = (_req: http.IncomingMessage, res: http.ServerResponse): void => {
    // Frame-blocking on the one HTML document this server hands out: the cross-origin gate
    // admits a POST whose Origin is this server's own host, so a dashboard embedded in some
    // other site's page would post with that trusted Origin and a visitor's click there would
    // drive the team. frame-ancestors 'none' is the modern spelling; X-Frame-Options: DENY
    // covers a browser that ignores CSP. Both are page-only — a JSON API response is never
    // framed as a document, so the /api routes keep their own headers.
    res.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": "frame-ancestors 'none'",
      "x-frame-options": "DENY",
    });
    res.end(GUI_PAGE);
  };
  return {
    "GET /": servePage,
    "GET /index.html": servePage,
    "GET /api/status": async (_req, res) => {
      sendJson(res, 200, { ...(await statusPayload(root)), serverBuildSha: startupBuildSha });
    },
    "GET /api/report": (_req, res, target) => handleReport(target.searchParams, res, root),
    "GET /api/failures": (_req, res, target) => handleFailures(target.searchParams, res, root),
    "GET /api/history": (_req, res, target) => handleHistory(target.searchParams, res, root),
    "GET /api/logs": (_req, res, target) => handleLogs(target.searchParams, res, root),
    "GET /api/transcript": (_req, res, target) => handleTranscript(target.searchParams, res, root),
    "GET /api/prompt-show": (_req, res, target) => handlePromptShow(target.searchParams, res, root),
    "GET /api/prompt-text": (_req, res, target) => handlePromptText(target.searchParams, res, root),
    "GET /api/run": (_req, res, target) => handleRun(target.searchParams, res, root),
    "GET /api/role": (_req, res, target) => handleRole(target.searchParams, res, root),
    "GET /api/diff": (_req, res, target) => handleDiff(target.searchParams, res, root),
    "GET /api/backlog": (_req, res, target) => handleBacklog(target.searchParams, res, root),
    "GET /api/backlog-match": (_req, res, target) => handleBacklogMatch(target.searchParams, res, root),
    "GET /api/config": (_req, res) => handleConfig(res, root),
    "GET /api/config-diff": (_req, res) => handleConfigDiff(res, root),
    "GET /api/brief": (_req, res) => handleBrief(res, root),
    "GET /api/principles": (_req, res) => handlePrinciples(res, root),
    "GET /api/doctor": (_req, res) => handleDoctor(res, root),
    "GET /api/retire": (_req, res) => handleRetireList(res, root),
    "GET /api/issues": (_req, res, target) => handleIssuesList(target.searchParams, res, root),
    "GET /api/issues-show": (_req, res, target) => handleIssuesShow(target.searchParams, res, root),
    "POST /api/brief": (req, res) => handleBriefEdit(req, res, root),
    "POST /api/config-set": (req, res) => handleConfigSet(req, res, root),
    "POST /api/config-unset": (req, res) => handleConfigUnset(req, res, root),
    "POST /api/notify-test": (req, res) => handleNotifyTest(req, res, root),
    "POST /api/prompt": (req, res) => handlePrompt(req, res, root),
    "POST /api/prompt-role": (req, res) => handlePromptRole(req, res, root),
    "POST /api/backlog-file": (req, res) => handleBacklogFile(req, res, root),
    "POST /api/backlog-cancel": (req, res) => handleBacklogCancel(req, res, root),
    "POST /api/backlog-retire": (req, res) => handleBacklogRetire(req, res, root),
    "POST /api/backlog-release": (req, res) => handleBacklogRelease(req, res, root),
    "POST /api/backlog-top": (req, res) => handleBacklogTop(req, res, root),
    "POST /api/backlog-bottom": (req, res) => handleBacklogBottom(req, res, root),
    "POST /api/backlog-edit": (req, res) => handleBacklogEdit(req, res, root),
    "POST /api/prompt-cancel": (req, res) => handlePromptCancel(req, res, root),
    "POST /api/prompt-top": (req, res) => handlePromptTop(req, res, root),
    "POST /api/prompt-bottom": (req, res) => handlePromptBottom(req, res, root),
    "POST /api/prompt-edit": (req, res) => handlePromptEdit(req, res, root),
    "POST /api/question-answer": (req, res) => handleQuestionAnswer(req, res, root),
    "POST /api/budget": (req, res) => handleBudget(req, res, root),
    "POST /api/role-cap": (req, res) => handleRoleCap(req, res, root),
    "POST /api/role-enable": (req, res) => handleRoleEnable(req, res, root),
    "POST /api/role-disable": (req, res) => handleRoleDisable(req, res, root),
    "POST /api/role-interval": (req, res) => handleRoleInterval(req, res, root),
    "POST /api/role-instances": (req, res) => handleRoleInstances(req, res, root),
    "POST /api/role-instructions": (req, res) => handleRoleInstructions(req, res, root),
    "POST /api/role-model": (req, res) => handleRoleModel(req, res, root),
    "POST /api/role-quiet-hours": (req, res) => handleRoleQuietHours(req, res, root),
    "POST /api/pause": (req, res) => handlePause(req, res, root),
    "POST /api/wake": (req, res) => handleWake(req, res, root),
    "POST /api/wake-cancel": (req, res) => handleWakeCancel(req, res, root),
    "POST /api/reset-counters": (req, res) => handleResetCounters(req, res, root),
    "POST /api/role-notes": (req, res) => handleRoleNotes(req, res, root),
    "POST /api/role-lessons": (req, res) => handleRoleLessons(req, res, root),
    "POST /api/role-lesson-retire": (req, res) => handleRoleLessonRetire(req, res, root),
    "POST /api/retire": (req, res) => handleRetire(req, res, root),
    "POST /api/revert": (req, res) => handleRevert(req, res, root),
    "GET /api/post-review-show": (_req, res, target) => handlePostReviewShow(target.searchParams, res, root),
    "GET /api/reviews-match": (_req, res, target) => handleReviewsMatch(target.searchParams, res, root),
    "POST /api/post-review-accept": (req, res) => handlePostReviewAccept(req, res, root),
    "POST /api/post-review-requeue": (req, res) => handlePostReviewRequeue(req, res, root),
    "POST /api/quarantine-release": (req, res) => handleQuarantineRelease(req, res, root),
    "GET /api/quarantine-show": (_req, res, target) => handleQuarantineShow(target.searchParams, res, root),
    "GET /api/salvage": (_req, res, target) => handleSalvageList(target.searchParams, res, root),
    "GET /api/salvage-show": (_req, res, target) => handleSalvageShow(target.searchParams, res, root),
    "POST /api/salvage-apply": (req, res) => handleSalvageApply(req, res, root),
    "POST /api/salvage-drop": (req, res) => handleSalvageDrop(req, res, root),
    "POST /api/restart": (req, res) => handleRestart(req, res, root),
    "POST /api/stop-schedule": (req, res) => handleStopSchedule(req, res, root),
    "POST /api/reclaim": (req, res) => handleReclaim(req, res, root),
    "POST /api/model-check": (req, res) => handleModelCheck(req, res, root),
    "POST /api/kill-orphans": (req, res) => handleKillOrphans(req, res, root),
    "POST /api/doctor-drop-broken-pins": (req, res) => handleDropBrokenPins(req, res, root),
    "POST /api/doctor-commit-backlog": (req, res) => handleCommitBacklog(req, res, root),
    "POST /api/doctor-resync-install": (req, res) => handleResyncInstall(req, res, root),
    "POST /api/doctor-retire-leftovers": (req, res) => handleRetireLeftovers(req, res, root),
    "POST /api/doctor-archive-backlog": (req, res) => handleArchiveBacklog(req, res, root),
    "POST /api/abort": (req, res) => handleAbort(req, res, root),
    "POST /api/abort-all": (req, res) => handleAbortAll(req, res, root),
    "POST /api/pause-role": (req, res) => handlePauseRole(req, res, root),
  };
}
