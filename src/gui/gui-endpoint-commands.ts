/**
 * The dashboard's POST operator endpoint namespace (src/gui/gui-server.ts routes to these
 * handlers): one file per domain, each adapting HTTP onto the domain work one layer down, all
 * gathered here. The GET data endpoints are barrelled into gui/gui-endpoints.ts from one module
 * per family (gui-history-endpoints, gui-backlog-endpoints, gui-report-endpoints,
 * gui-admin-endpoints); the shared request-body helpers
 * (readPostBody, readRoleBody, sendRequestResult) live in gui/gui-endpoint-common.ts. The
 * per-domain command modules, each a thin HTTP adapter touching no socket beyond its own `res`:
 * prompt queueing/cancel/edit (gui/gui-prompt-commands), backlog entry file/cancel/edit +
 * question-answer (gui/gui-backlog-commands), config set/unset + budget + notify-test
 * (gui/gui-config-commands), team pause/role-pause/wake (gui/gui-team-commands),
 * and operator lifecycle restart/reclaim/abort/reset-counters/stop-schedule/role-notes/
 * retire/brief-edit (gui/gui-operator-commands), flake-quarantine release
 * (gui/gui-quarantine-commands, plus its GET quarantine-show read), salvaged workspace
 * patch list/show/apply/drop
 * (gui/gui-salvage-commands), and the GitHub-issues mirror list and per-issue detail read
 * (gui/gui-issues-commands).
 */
export { handlePrompt, handlePromptRole, handlePromptCancel, handlePromptEdit, handlePromptTop, handlePromptBottom } from "./gui-prompt-commands.js";
export { handleQuestionAnswer, handleBacklogFile, handleBacklogCancel, handleBacklogRetire, handleBacklogRelease, handleBacklogTop, handleBacklogBottom, handleBacklogEdit } from "./gui-backlog-commands.js";
export { handleConfigSet, handleConfigUnset, handleBudget, handleRoleCap, handleRoleEnable, handleRoleDisable, handleRoleInstances, handleRoleInterval, handleRoleInstructions, handleRoleModel, handleRoleQuietHours, handleNotifyTest } from "./gui-config-commands.js";
export { handlePause, handlePauseRole, handleWake, handleWakeCancel } from "./gui-team-commands.js";
export { handleResetCounters, handleRestart, handleReclaim, handleModelCheck, handleKillOrphans, handleDropBrokenPins, handleCommitBacklog, handleResyncInstall, handleRetireLeftovers, handleArchiveBacklog, handleAbort, handleAbortAll, handleStopSchedule, handleRoleNotes, handleRoleLessons, handleRoleLessonRetire, handleRetire, handleRevert, handlePostReviewAccept, handlePostReviewRequeue, handlePostReviewShow, handleReviewsMatch, handleBriefEdit } from "./gui-operator-commands.js";
export { handleQuarantineRelease, handleQuarantineShow } from "./gui-quarantine-commands.js";
export { handleSalvageList, handleSalvageShow, handleSalvageApply, handleSalvageDrop } from "./gui-salvage-commands.js";
export { handleIssuesList, handleIssuesShow } from "./gui-issues-commands.js";
