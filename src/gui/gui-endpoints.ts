/**
 * The dashboard's GET data endpoint handlers (src/gui/gui-routes.ts routes to them), gathered
 * from the per-family modules gui-history-endpoints (transcript, history, logs, run, role),
 * gui-backlog-endpoints (backlog, backlog-match, diff), gui-report-endpoints (report,
 * failures), and gui-admin-endpoints (prompt-text, doctor, config, config-diff, retire-list,
 * brief, and principles) — the read-only surface, split one family per file the way the POST side
 * keeps a file per command domain. The per-family modules adapt HTTP onto the domain work a
 * layer down; server lifecycle and the socket stay in gui/gui-server.ts, while routing and the
 * static page live in gui/gui-routes.ts and the gates in gui/gui-gates.ts.
 */
export { handleTranscript, handleHistory, handleLogs, handleRun, handleRole } from "./gui-history-endpoints.js";
export { handleBacklog, handleBacklogMatch, handleDiff } from "./gui-backlog-endpoints.js";
export { handleReport, handleFailures } from "./gui-report-endpoints.js";
export { handlePromptShow, handlePromptText, handleDoctor, handleConfig, handleConfigDiff, handleRetireList, handleBrief, handlePrinciples } from "./gui-admin-endpoints.js";
