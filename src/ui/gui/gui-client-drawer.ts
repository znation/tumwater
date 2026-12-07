import { ROLE_LESSONS_MAX_BYTES, ROLE_LESSONS_MAX_COUNT, ROLE_NOTES_MAX_BYTES } from "../../roles/role-notes-write.js";

/** The dashboard's detail drawer, browser-side: a sheet on the right that opens over the page
 * without losing it. For a role it shows the state, the role's controls (prompt, wake now or later,
 * pause/resume, abort), what it is working on, its last result, the metrics the team table
 * leaves out (tokens, context, cost, timings), its recent runs (/api/history filtered to the
 * role), and its live transcript (/api/transcript, re-fetched on the 1 s poll and kept pinned
 * to the bottom while the reader is there; a "Show prompts" button adds each agent run's prompt
 * with `&prompt=1`; a search box narrows it with `&grep=`). For a queued prompt it shows the full
 * message, read-only, the browser twin of `tumwater prompt --show <n>`. For a backlog entry it
 * shows the entry in full (/api/backlog), rendered as Markdown, with a shortcut into the composer
 * question, or asking the director about a plan or bug — and, for a plan or bug, a two-click
 * Delete that removes the entry with no record (/api/backlog-cancel), and a two-click Close
 * without building/fixing that moves it to `## Done`/`## Fixed` as a retired record
 * (/api/backlog-retire). Esc, the close button, or clicking the
 * same row again closes it. Spliced into gui-client.ts's script, reaching its helpers through
 * that concatenation. */
export const GUI_CLIENT_DRAWER_JS = String.raw`  const ROLE_LESSONS_MAX_COUNT = ${ROLE_LESSONS_MAX_COUNT};
  const ROLE_LESSONS_MAX_BYTES = ${ROLE_LESSONS_MAX_BYTES};
  const ROLE_NOTES_MAX_BYTES = ${ROLE_NOTES_MAX_BYTES};
  let drawer = null; // { kind: "role", role } | { kind: "entry", file, index } | { kind: "prompt", role, file } while open
  let drawerRuns = null; // the open role's recent history rows (null until fetched)
  let drawerRunsAt = 0;
  let drawerChangeStat = false;
  let drawerChange = null; // the open role's unmerged change: { role, state: "loading"|"ok"|"error", view, message }
  let drawerRole = null; // the open role's /api/role payload: { role, state: "loading"|"ok"|"error", view, message }
  const openEntryKey = () => (drawer && drawer.kind === "entry" ? drawer.file + ":" + drawer.index : null);
  const openRoleId = () => (drawer && drawer.kind === "role" ? drawer.role : null);
  const openPromptKey = () => (drawer && drawer.kind === "prompt" ? drawer.role + ":" + drawer.file : null);
  // One key/value row builder shared by the role-metrics table (renderRoleDrawer) and the
  // Configuration section (drawerConfigHtml, in gui-client-drawer-config.ts): identical markup,
  // formerly copy-pasted into two local consts (kv and row) so the row shape could drift.
  const kvRow = (k, v, title) => "<div><dt>" + esc(k) + "</dt><dd title='" + esc(title || v) + "'>" + esc(v) + "</dd></div>";
  // A diff block in the Change section (the committed change and the dirty-tree uncommitted
  // diff, drawerChangeHtml's two arms): trim the trailing newline the diff carriage-returned,
  // escape the rest, and wrap it in the shared .diff pre. Formerly copy-pasted into both arms
  // so the trim/escape could drift between them.
  const diffPre = (text) => "<pre class='mono diff'>" + esc(String(text).replace(/\n+$/, "")) + "</pre>";
  // The live byte-size readout for the notes editor (the read-only "Note: N of 4096 bytes"
  // line beside a saved note keeps the server's noteBytes figure; this measures the draft).
  // Browser twin of the server's Buffer.byteLength(note, "utf8").
  const noteUsageText = (text) => "Note: " + new TextEncoder().encode(String(text)).length + " of " + ROLE_NOTES_MAX_BYTES + " bytes";
  // A titled section holding a .run-list of already-built rows: the section head (the h3 and
  // the muted ·N count badge) plus the run-list body, one home for the wrapper the role
  // drawer's Flow coverage, Filings, and Recent outcomes sections each spelled inline, so
  // the badge wording and the section open/close cannot drift between them. Returns "" for
  // an empty row list, so a section its payload never fills renders nothing at all.
  const countedListSection = (title, rows) => rows.length
    ? "<section><div class='sec-head'><h3>" + esc(title) +
      "</h3><span class='muted' style='font-size:13px'>· " + rows.length + "</span></div>" +
      "<ul class='run-list'>" + rows.join("") + "</ul></section>"
    : "";

  function showDrawer(bodyHtml) {
    for (const id of ["drawerhead", "draweractions", "drawermeta", "drawerrole", "transcript", "entrybody"]) delete lastPaint[id];
    $("drawerhead").innerHTML = "";
    $("drawerbody").innerHTML = bodyHtml;
    $("drawer").hidden = false;
    $("scrim").hidden = false;
  }
  function closeDrawer() {
    const wasRole = openRoleId();
    drawer = null;
    entryEditing = null;
    noteEdit.close();
    capEdit.close();
    instructionsEdit.close();
    quietEdit.close();
    intervalEdit.close();
    instancesEdit.close();
    modelEdit.close();
    disarmNoteClear();
    if (wasRole && (location.hash.startsWith("#role/") || location.hash.startsWith("#loop/"))) history.replaceState(null, "", "#" + activeView); // vocabulary-ok: legacy dashboard hash, still routed
    drawerRuns = null;
    drawerChange = null;
    drawerRole = null;
    $("drawer").hidden = true;
    $("scrim").hidden = true;
    $("drawerhead").innerHTML = "";
    $("drawerbody").innerHTML = "";
    for (const id of ["drawerhead", "draweractions", "drawermeta", "drawerrole", "transcript", "entrybody"]) delete lastPaint[id];
    if (lastStatus) renderTeam(lastStatus); // drop the row highlight
  }

  let transcriptPrompts = false;
  let transcriptGrep = "";
  function openRole(role) {
    drawer = { kind: "role", role };
    transcriptPrompts = false;
    drawerChangeStat = false;
    transcriptGrep = "";
    const hash = "#role/" + encodeURIComponent(role);
    if (location.hash !== hash) history.replaceState(null, "", hash);
    drawerRuns = null;
    drawerRunsAt = 0;
    drawerChange = null;
    drawerRole = null;
    showDrawer("<div id='draweractions' class='drawer-actions'></div><div id='drawermeta'></div><div id='drawerrole'></div><section class='transcript-sec'><div class='sec-head'><h3>Live transcript</h3>" +
      "<input type='search' id='transcriptgrep' class='field' placeholder='Search transcript' aria-label='Search transcript' autocomplete='off' style='margin-left:auto'>" +
      "<button type='button' class='btn btn-sm' id='transcriptprompts' data-transcript-prompts style='margin-left:8px'>Show prompts</button>" +
      "<span class='muted' style='margin-left:12px;font-size:13px'>last 200 lines</span></div>" +
      "<pre id='transcript' class='transcript'><span class='muted'>Loading…</span></pre></section>");
    if (lastStatus) {
      renderRoleDrawer(lastStatus);
      renderTeam(lastStatus);
    }
    loadRoleRuns(true);
    loadDrawerChange(role);
    loadDrawerRole(role);
    refreshTranscript(true);
  }
  function toggleRole(role) {
    if (openRoleId() === role) closeDrawer();
    else openRole(role);
  }
  function openEntry(file, index) {
    drawer = { kind: "entry", file, index: Number(index) };
    entryEditing = null;
    showDrawer("<div id='entrybody'><div class='empty'>Loading…</div></div>");
    if (lastStatus) renderTeam(lastStatus);
    refreshEntry();
  }
  function openPrompt(role, file) {
    drawer = { kind: "prompt", role, file };
    showDrawer("<div id='entrybody'><div class='empty'>Loading…</div></div>");
    if (lastStatus) renderTeam(lastStatus);
    refreshPrompt();
  }
  async function refreshPrompt() {
    if (!drawer || drawer.kind !== "prompt") return;
    const role = drawer.role;
    const file = drawer.file;
    let d;
    try {
      d = await getJson("/api/prompt-show?role=" + encodeURIComponent(role) + "&file=" + encodeURIComponent(file), pollSignal());
    } catch (err) {
      if (openPromptKey() !== role + ":" + file) return;
      paintPanel("drawerhead", "<div class='kicker'>Queued prompt</div><h2 id='drawertitle' class='mono'>" + esc(roleLabel(role)) + "</h2>");
      paintPanel("entrybody", errorPanel("Could not load this prompt", err));
      return;
    }
    if (openPromptKey() !== role + ":" + file) return; // stale answer: a drawer reopened or closed
    if (!d || d.status === "gone" || !d.prompt) {
      paintPanel("drawerhead", "<div class='kicker'>Queued prompt</div><h2 id='drawertitle' class='mono'>" + esc(roleLabel(role)) + "</h2>");
      paintPanel("entrybody", "<div class='empty'><strong>No longer in the inbox</strong></div>" +
        "<p class='muted'>" + esc(roleLabel(role)) + " already took it.</p>");
      return;
    }
    const p = d.prompt;
    paintPanel("drawerhead", "<div class='kicker'>Queued prompt</div>" +
      "<h2 id='drawertitle' class='mono'>" + esc(roleLabel(p.role || role)) + " #" + esc(String(p.position)) + "</h2>");
    paintPanel("entrybody", "<pre class='mono'>" + esc(p.text || "") + "</pre>");
  }
  function toggleEntry(file, index) {
    if (openEntryKey() === file + ":" + index) closeDrawer();
    else openEntry(file, index);
  }
  // The change the merge slot holds for a role — what a merge row is about.
  function mergeSummary(d, role) {
    const f = d.mergeQueue && d.mergeQueue.inFlight;
    if (!f) return "";
    const change = (Array.isArray(f.changes) ? f.changes : [f]).find((c) => c.role === role);
    return change && change.summary ? change.summary : "";
  }

  function renderRoleDrawer(d) {
    const role = openRoleId();
    if (!role) return;
    const l = (d.roles || []).find((x) => x.role === role);
    if (!l) {
      paintPanel("drawerhead", "<div class='kicker'>Role</div><h2 id='drawertitle' class='mono'>" + esc(roleLabel(role)) +
        "</h2><span class='muted'>This role is no longer part of the team.</span>");
      paintPanel("draweractions", "");
      paintPanel("drawermeta", drawerChangeSection());
      paintPanel("drawerrole", drawerRoleSection());
      return;
    }
    const info = phaseInfo(l.phase);
    const paused = (d.pausedLoops || []).includes(l.role); // retired-name-ok: serialized /api key
    const detail = phaseDetail(l, info, d);
    paintPanel("drawerhead", "<div class='kicker'>Role" + (l.custom ? " · user-defined" : "") + "</div>" +
      "<h2 id='drawertitle' class='mono'>" + esc(roleLabel(l.role)) + "</h2><div class='chips'>" + pill(info) +
      (detail ? "<span class='muted'>" + esc(detail) + "</span>" : "") + "</div>");

    const btn = (action, ic, label, cls) => "<button type='button' class='btn btn-sm rowaction" + (cls ? " " + cls : "") + "' data-action='" + action +
      "' data-role='" + esc(l.role) + "'>" + icon(ic) + esc(label) + "</button>";
    let actions = btn("prompt", "chat", "Message this role");
    // The running set (info.live), not the permit-holder inFlight: the exempt running director
    // has an abortable run without holding a maxConcurrent permit (BUGS.md 2026-10-06).
    if (info.live) actions += abortConfirming(l.role) ? btn("abort", "stop", "Click again to stop", "btn-danger confirming") : btn("abort", "stop", "Stop this run", "btn-danger");
    else {
      actions += btn("wake", "bolt", "Wake now");
      if (roleWakeMenuOpen(l.role)) {
        actions += ROLE_WAKE_CHOICES.map((c) => "<button type='button' class='btn btn-sm rowaction' data-action='wake-in' data-for='" + c[0] +
          "' data-role='" + esc(l.role) + "'>in " + esc(c[1]) + "</button>").join("");
      } else actions += btn("wake-in", "clock", "Wake later…");
      // Exact id only: the cancel matches ids exactly, so an instance named via its base role
      // would cancel nothing.
      if (scheduledWakesFor(l, d).some((w) => w.roles.includes(l.role))) actions += btn("wake-cancel", "x", "Cancel scheduled wake");
    }
    if (paused) actions += btn("resume", "play", "Resume");
    else if (rolePauseMenuOpen(l.role)) {
      actions += ROLE_PAUSE_CHOICES.map((c) => "<button type='button' class='btn btn-sm rowaction' data-action='pause-for' data-for='" + c[0] +
        "' data-role='" + esc(l.role) + "'>" + esc(c[1]) + "</button>").join("");
    } else actions += btn("pause", "pause", "Pause") + btn("pause-for", "clock", "Pause for…");
    actions += btn("reset-counters", "refresh", "Reset counters");
    // The two-click Disable, the drawer half of the enable/disable pair (the Settings card's
    // Enable re-enables). The director cannot be disabled, so it shows no Disable button.
    if (l.role !== "director") actions += disableConfirming(l.role) ? btn("disable", "x", "Click again to disable", "btn-danger confirming") : btn("disable", "x", "Disable", "btn-danger");

    const working = info.live;
    const now = working
      ? "<section><div class='sec-head'><h3>" + (info.key === "working" ? "Working on" : info.key === "reviewing" ? "Under review" : "Merging") +
        "</h3></div><div class='note'>" + esc(l.currentWork || mergeSummary(d, l.role) || (info.key === "working" ? "Starting up…" : "Waiting for its first words…")) + "</div></section>"
      : "";
    const r = l.lastResult ? resultInfo(l.lastResult) : null;
    const why = resultWhy(l);
    const last = "<section><div class='sec-head'><h3>Last result</h3>" + (l.lastRunEndedAt ? "<span class='muted' style='font-size:13px'>" + esc(fmtAgo(l.lastRunEndedAt)) + "</span>" : "") +
      "</div><div class='note'>" + (r ? "<span class='res t-" + r.tone + "'>" + esc(r.label) + "</span>" + (why ? " — " + esc(why) : "") : "<span class='muted'>No completed runs yet.</span>") + "</div></section>";
    const next = fmtNextRun(l, d.running);
    // fmtNextRun's shapes: "-", "now" (possibly with a " ×N" yield suffix), and a bare or
    // "backoff "-prefixed countdown. A backoff countdown keeps the label but as a suffix;
    // a suffixed "now" passes through as-is — it is due now, not a future time.
    const nextNote = next === "-" ? "—"
      : next === "now" || next.startsWith("now ") ? next
      : next.startsWith("sleeping ") ? "in " + next.slice(9) + " (sleeping)"
      : "in " + next;
    const runWord = info.live ? "this run" : "last run";
    const stats = "<dl class='kv'>" + kvRow("Commits", String(l.commits)) + kvRow("Runs", String(l.runs)) +
      kvRow("Tokens, " + runWord, fmtTokens(l.generated)) +
      // Drawer twin of the status table's prompt cell: reads the payload's preformatted label
      // (absent while a run is in flight or when no run reported a prompt — prints "-").
      kvRow("Prompt, " + runWord, l.promptLabel || "-") +
      kvRow("Peak context, " + runWord, (l.peakCtxLabel || fmtTokens(l.peakCtx))) +
      kvRow("Spent today", fmtUsd(l.todayUsd)) + kvRow("Spent in total", fmtUsd(l.costUsd)) +
      kvRow("Last run ended", l.lastRunEndedAt ? fmtAgo(l.lastRunEndedAt) : "never", fmtLastRun(l.lastRunEndedAt)) +
      kvRow("Last merged", l.lastMergedAt ? fmtAgo(l.lastMergedAt) : "never") +
      kvRow("Next run", nextNote) + "</dl>";
    const runs = drawerRuns === null
      ? "<p class='muted'>Loading…</p>"
      : drawerRuns.length
        ? "<ul class='run-list'>" + drawerRuns.map((t) => {
          const res = resultInfo(t.result);
          const usage = typeof t.usage === "string" ? t.usage.trim() : "";
          const model = typeof t.model === "string" && t.model !== "" ? " · " + esc(t.model) : "";
          return "<li><span class='when' title='" + esc(t.time) + "'>#" + esc(t.run) + " · " + esc(fmtAgo(t.ts)) + model + "</span>" +
            "<span class='clamp1' title='" + esc(t.detail) + "'><span class='res t-" + res.tone + "'>" + esc(res.label) + "</span> " + esc(t.detail) + (usage ? " · " + esc(usage) : "") + "</span>" +
            "<span class='when'>" + (t.durationMs === null ? "" : esc(fmtSpan(Number(t.durationMs)))) + "</span></li>";
        }).join("") + "</ul>"
        : "<p class='muted'>No completed runs in the log yet.</p>";
    paintPanel("draweractions", actions);
    const queued = drawerQueueHtml(d.mergeQueue, l.role, Date.now(), d.mergeQueueLabels);
    paintPanel("drawermeta", now + last + queued + stats +
      "<section><div class='sec-head'><h3>Recent runs</h3></div>" + runs + "</section>" + drawerChangeSection());
    // The notes/prompt live in their own panel, outside drawermeta: the poll rewrites
    // drawermeta whenever its countdown or run-age text changes, and an innerHTML rewrite
    // would collapse an opened Next run prompt. This panel's markup is stable while its
    // payload is unchanged, so paintPanel leaves it (and the disclosure's open state) alone.
    paintPanel("drawerrole", drawerRoleSection());
  }

  // The open role's unmerged change, as /api/diff?role serves it: the full patch the CLI's
  // tumwater diff --role prints. Degrades like the collector — a missing worktree, a missing
  // base branch, or no work each get a plain statement, and an unreadable payload says so
  // rather than rendering a half-view. Pure of side effects; the view paints what it returns.
  function drawerChangeHtml(view) {
    if (!view || typeof view !== "object") return "<p class='muted'>Pending change unavailable.</p>";
    const commits = Array.isArray(view.commits) ? view.commits : [];
    const dirty = Array.isArray(view.dirtyFiles) ? view.dirtyFiles : [];
    if (view.state === "absent") return "<p class='muted'>No workspace yet — this role has not run.</p>";
    if (view.state === "no-base") return "<p class='muted'>" + mainBranchMissingPhrase(view.mainBranch) + ".</p>";
    const scoped = typeof view.path === "string";
    if (scoped && view.state === "ready" && commits.length === 0 && dirty.length === 0) {
      return "<p class='muted'>No pending change to " + esc(view.path) + ".</p>";
    }
    if (view.state !== "ready" || (view.ahead === 0 && dirty.length === 0)) return "<p class='muted'>No unlanded work.</p>";
    let html = "<p class='note'>" + esc(view.branch) + " · " + esc(plural(view.ahead, "commit")) +
      " ahead of " + esc(view.mainBranch) +
      (dirty.length ? " · " + esc(plural(dirty.length, "uncommitted file")) : "") +
      (scoped ? " · limited to " + esc(view.path) : "") + "</p>";
    html += commitRowsHtml(commits);
    if (view.diff) html += diffPre(view.diff);
    if (dirty.length) {
      html += "<p class='note'>Uncommitted: " + esc(dirty.join(", ")) + "</p>";
      if (view.uncommittedDiff) html += diffPre(view.uncommittedDiff);
    }
    return html;
  }
  function drawerChangeSection() {
    const c = drawerChange;
    let body;
    if (!c || c.state === "loading") body = "<p class='muted'>Loading…</p>";
    else if (c.state === "error") body = "<p class='muted'>" + esc(c.message || "Pending change unavailable") + "</p>";
    else body = drawerChangeHtml(c.view);
    return "<section><div class='sec-head'><h3>Pending change</h3>" +
      "<button type='button' class='btn btn-sm' data-change-stat style='margin-left:auto'>" + (drawerChangeStat ? "Full patch" : "Stat only") + "</button></div>" + body + "</section>";
  }
  // Fetch one drawer section's payload once when the drawer opens, storing it in the
  // caller's state cell. A stale answer (the drawer moved to another role) is dropped;
  // later status polls repaint from the stored view. The assign callback writes that cell
  // (drawerChange / drawerRole), so the loading/ok/error contract lives here once for both
  // the pending-change and notes sections.
  async function loadDrawerSection(role, url, fallbackMessage, assign) {
    if (!role) return;
    assign({ role, state: "loading" });
    try {
      const d = await getJson(url + encodeURIComponent(role), pollSignal());
      if (openRoleId() !== role) return;
      assign({ role, state: "ok", view: d });
    } catch (err) {
      if (openRoleId() !== role) return;
      assign({ role, state: "error", message: errMessage(err, fallbackMessage) });
    }
    if (lastStatus) renderRoleDrawer(lastStatus);
  }
  // The open role's unmerged change, as /api/diff?role serves it.
  function loadDrawerChange(role) {
    return loadDrawerSection(role, "/api/diff?" + (drawerChangeStat ? "stat=1&" : "") + "role=", "Pending change unavailable", (v) => { drawerChange = v; });
  }

  function toggleDrawerChangeStat() {
    drawerChangeStat = !drawerChangeStat;
    return loadDrawerChange(openRoleId());
  }

  // The open role's notes and next-run prompt, as /api/role serves them (rolePayload):
  // the same note and assembled prompt the CLI's role command shows, so the operator can
  // diagnose a role from the page. The note renders in a <pre>; the next prompt sits in a
  // <details> so it does not push the rest of the drawer down. Both empty cases say so in a
  // muted line. It paints into its own #drawerrole panel, not #drawermeta: the poll rewrites
  // drawermeta whenever its countdown or run-age text changes, and an innerHTML rewrite would
  // collapse an opened <details>. This panel's string is stable while the payload is unchanged,
  // so paintPanel skips it and the disclosure stays open.
  function drawerRoleSection() {
    const r = drawerRole;
    let body;
    if (!r || r.state === "loading") body = "<p class='muted'>Loading…</p>";
    else if (r.state === "error") body = "<p class='muted'>" + esc(r.message || "Notes and prompt unavailable") + "</p>";
    else {
      const view = r.view && typeof r.view === "object" ? r.view : {};
      const note = typeof view.notes === "string" && view.notes.trim() !== "" ? view.notes : null;
      // The role's lessons (the p.lessons field role-view assembles, the read-only twin of the
      // <role-lessons> prompt block). null when the role has none — no section, so a lesson-less
      // drawer stays byte-identical to one without it.
      const lessons = typeof view.lessons === "string" && view.lessons.trim() !== "" ? view.lessons : null;
      // When the note was last saved (role-view's noteSavedAt, the stat's mtimeMs) — the
      // drawer twin of the prompt block's last-saved age, made muted so a stale note reads
      // as stale. A non-numeric/missing field adds nothing, so a no-note drawer stays as today.
      const noteSavedAt = typeof view.noteSavedAt === "number" && Number.isFinite(view.noteSavedAt) ? view.noteSavedAt : null;
      const noteAgeLine = noteSavedAt !== null ? " " + esc(fmtLastRun(noteSavedAt)) : "";
      const noteBytes = typeof view.noteBytes === "number" && Number.isInteger(view.noteBytes) && view.noteBytes >= 0 ? view.noteBytes : null;
      const nextPrompt = typeof view.nextPrompt === "string" && view.nextPrompt.trim() !== "" ? view.nextPrompt : null;
      // Deferred inbox prompts (role-view's deferredInbox): the deferred count and the earliest
      // delivery time, so a role whose only queued message is deferred does not read as empty.
      // A missing or malformed field adds nothing.
      const deferredInbox = view.deferredInbox && typeof view.deferredInbox === "object" &&
        Number.isInteger(view.deferredInbox.count) && view.deferredInbox.count > 0 &&
        Number.isFinite(view.deferredInbox.nextAt) ? view.deferredInbox : null;
      const deferredLine = deferredInbox ? "<p class='muted' style='font-size:13px'>" + deferredInbox.count + " deferred — the next one delivers in " + esc(humanSeconds(secsUntil(deferredInbox.nextAt, Date.now()))) + "</p>" : "";
      const outcomes = Array.isArray(view.recentOutcomes) ? view.recentOutcomes : [];
      // The qa observer's flow-coverage ledger (rolePayload's flowCoverage, the same coverageRows
      // order the prompt block and "tumwater role qa" use): each flow's last exercise and result.
      // Ages ride fmtAgo like the other list rows; a flow never exercised reads "never exercised".
      const flowCoverage = Array.isArray(view.flowCoverage) ? view.flowCoverage : null;
      // The feedback observer's per-install filing ledger (rolePayload's filings, the same
      // filingRows order the prompt block and "tumwater role feedback" use): each issue this
      // install filed, newest-first, its number, title, and age. Ages ride fmtAgo like the other
      // list rows.
      const filings = Array.isArray(view.filings) ? view.filings : null;
      // The ci parity ledger (rolePayload's ciParity, the same ciParityForPoll the CLI's
      // "## CI parity" section and the status badge read): the state, the covered tip and the
      // last run's age — one row. A missing or malformed field adds nothing.
      const ciParity = view.ciParity && typeof view.ciParity === "object"
        ? view.ciParity
        : null;
      const ciParityRow = ciParity &&
        (ciParity.state === "current" || ciParity.state === "stale" || ciParity.state === "failed") &&
        typeof ciParity.covered === "string" &&
        typeof ciParity.lastRunAt === "number" && Number.isFinite(ciParity.lastRunAt)
        ? { state: ciParity.state, covered: ciParity.covered, lastRunAt: ciParity.lastRunAt }
        : null;
      const canEdit = r.role !== "director";
      const editing = canEdit && noteEdit.roleIs(r.role);
      const buttons = !canEdit ? "" : "<span style='margin-left:auto'><button type='button' class='btn btn-sm' data-act='note-edit' data-arg='" + esc(r.role) + "'>Edit</button>" +
        (note ? " <button type='button' class='btn btn-sm btn-danger' data-act='note-clear' data-arg='" + esc(r.role) + "'>" + (noteClearArmed(r.role) ? "Click again to clear" : "Clear") + "</button>" : "") + "</span>";
      const noteBody = editing
        ? "<textarea id='noteedittext' rows='12' class='mono' style='width:100%'>" + esc(noteEdit.get().text) + "</textarea>" +
          "<div class='settings-key' id='note-usage'>" + noteUsageText(noteEdit.get().text) + "</div>" +
          "<div><button type='button' class='btn btn-sm btn-primary' data-act='note-save' data-arg='" + esc(r.role) + "'>Save</button> " +
          "<button type='button' class='btn btn-sm' data-act='note-discard' data-arg='" + esc(r.role) + "'>Discard</button></div>"
        : note ? "<pre class='mono'>" + esc(note) + "</pre>" + (editing ? "" : (noteBytes !== null ? "<p class='muted' style='font-size:13px'>Note: " + noteBytes + " of " + ROLE_NOTES_MAX_BYTES + " bytes</p>" : "") + (noteAgeLine ? "<p class='muted' style='font-size:13px'>Last saved " + noteAgeLine + "</p>" : "")) : "<p class='muted'>No notes yet.</p>";
      // The Lessons section, above the note: read-only, with a two-click Clear beside the note's
      // own (the lessons and the note clear independently). A lesson-less role (lessons null) gets
      // no section at all, so the drawer is byte-identical to one without it.
      const lessonsButtons = !canEdit || !lessons ? "" : "<span style='margin-left:auto'><button type='button' class='btn btn-sm btn-danger' data-act='lesson-clear' data-arg='" + esc(r.role) + "'>" + (lessonsClearArmed(r.role) ? "Click again to clear" : "Clear") + "</button></span>";
      const lessonsSection = lessons ? "<div class='sec-head'><h3>Lessons</h3>" + lessonsButtons + "</div>" + lessons.split("\n").filter((line) => line !== "").map((line) => lessonRowHtml(r.role, line, canEdit)).join("") : "";
      // The lessons store's count/byte usage (role-view's lessonsUsage, the same figure the
      // CLI and the run prompt print): one muted line after the lesson rows, not in the
      // section head, so the Clear button keeps its spot. A missing or malformed usage, or
      // a zero-lesson usage, adds nothing.
      // The claim line (role-view's claim, the same title/file/stamp the CLI's claim line
      // and the status surfaces read): one muted line naming the entry the role holds
      // and how long it has held it. A missing or malformed claim adds nothing.
      const claim = view.claim && typeof view.claim === "object"
        ? view.claim
        : null;
      const claimLine = claim && typeof claim.title === "string" && typeof claim.file === "string" && Number.isFinite(Number(claim.at))
        ? "<p class='muted' style='font-size:13px'>Claim: \"" + esc(claim.title) + "\" (" + esc(claim.file) + (Number(claim.at) > 0 ? ", held " + esc(fmtAgo(Number(claim.at))) : "") + ")</p>"
        : "";
      const usage = view.lessonsUsage;
      const usageLine = lessons && usage && typeof usage === "object" && Number.isInteger(usage.lessons) && Number.isInteger(usage.bytes) && usage.lessons >= 0 && usage.bytes >= 0 && usage.lessons > 0
        ? "<p class='muted' style='font-size:13px'>Lessons store: " + usage.lessons + " of " + ROLE_LESSONS_MAX_COUNT + " lessons, " + usage.bytes + " of " + ROLE_LESSONS_MAX_BYTES + " bytes</p>"
        : "";
      body = claimLine + lessonsSection + usageLine + "<div class='sec-head'><h3>Notes</h3>" + (editing ? "" : buttons) + "</div>" + noteBody +
        "<details><summary>Next run's prompt</summary>" + (nextPrompt ? "<pre class='mono'>" + esc(nextPrompt) + "</pre>" : (deferredLine || "<p class='muted'>Nothing to run (empty inbox).</p>")) + "</details>" +
        (nextPrompt && deferredLine ? deferredLine : "") +
        // The qa flow-coverage ledger (rolePayload's flowCoverage), the drawer twin of the
        // CLI's "## Flow coverage" section — each flow's last exercise and result in coverageRows
        // order. No backticks allowed here (this whole script is one big String.raw template).
        countedListSection("Flow coverage", flowCoverage === null ? [] : flowCoverage.map((f) => {
          const flow = typeof f.flow === "string" ? f.flow : "";
          const never = f.lastRunAt == null;
          const text = never
            ? flow + ": never exercised"
            : flow + ": " + fmtAgo(Number(f.lastRunAt)) + ", " +
              (f.result === "bug"
                ? "bug filed (BUGS.md: \"" + (typeof f.summary === "string" ? f.summary : "see BUGS.md") + "\")"
                : "passed");
          return "<li><span class='when'>" + esc(flow) + "</span><span class='clamp1'>" + esc(text) + "</span></li>";
        })) +
        // The feedback filing ledger (rolePayload's filings), the drawer twin of the CLI's
        // "## Filings" section — each issue this install filed, newest-first, its number, title,
        // and age. No backticks allowed here (this whole script is one big String.raw template).
        countedListSection("Filings", filings === null ? [] : filings.map((f) => {
          const n = typeof f.issue === "number" ? String(f.issue) : "";
          const title = typeof f.title === "string" ? f.title : "";
          return "<li><span class='when'>" + esc(fmtAgo(Number(f.filedAt))) + "</span>" +
            "<span class='clamp1'>#" + esc(n) + " " + esc(title) + "</span></li>";
        })) +
        // The ci parity ledger (rolePayload's ciParity), the drawer twin of the CLI's
        // "## CI parity" section — one row naming the state, the covered tip and its age.
        // No backticks allowed here (this whole script is one big String.raw template).
        countedListSection("CI parity", ciParityRow ? [
          "<li><span class='when'>" + esc(fmtAgo(ciParityRow.lastRunAt)) + "</span>" +
            "<span class='clamp1'>" + esc(ciParityRow.state) + " — covered " + esc(ciParityRow.covered) + "</span></li>",
        ] : []) +
        // The role's recent run outcomes (rolePayload's recentOutcomes, read from the event
        // log), rendered like the Recent runs list above: each with its relative age, result
        // label, summary, and duration. Mirrors the Recent run outcomes section of
        // tumwater role <id> — no backticks allowed here (this whole script is one big
        // String.raw template), so the page and the CLI read one role's outcomes identically.
        countedListSection("Recent outcomes", outcomes.map((o) => {
          const info = resultInfo(o.result);
          const detail = typeof o.summary === "string" && o.summary.trim() !== "" ? o.summary : "";
          const usage = typeof o.usage === "string" ? o.usage.trim() : "";
          return "<li><span class='when' title='" + esc(new Date(Number(o.ts)).toLocaleString()) + "'>" + esc(fmtAgo(Number(o.ts))) + "</span>" +
            "<span class='clamp1' title='" + esc(detail) + "'><span class='res t-" + info.tone + "'>" + esc(info.label) + "</span>" + (detail ? " " + esc(detail) : "") + "</span>" +
            "<span class='when'>" + (o.durationMs == null ? "" : esc(fmtSpan(Number(o.durationMs)))) + (usage ? (o.durationMs == null ? "" : " · ") + esc(usage) : "") + "</span></li>";
        })) +
        drawerConfigHtml(view, r.role);
    }
    return "<section>" + body + "</section>";
  }
  // An open notes edit holds the draft's starting text, not the live payload, so a poll
  // refetch neither wipes the textarea nor changes the painted panel string. Clear waits for a
  // confirming click like entry cancel: the first click arms it for 5 s, the second posts.
  // The seven inline editors are open-edit slots from the shared editSlot factory (defined in
  // the roles splice, beside confirmSlot): one open draft per slot, seeded with role + fields,
  // so they share one open/close/repaint. Each draft's seeded fields are named beside it.
  const noteEdit = editSlot(repaintDrawerRole); // { role, text }
  const capEdit = editSlot(repaintDrawerRole); // { role, value }
  const instructionsEdit = editSlot(repaintDrawerRole); // { role, text }
  const quietEdit = editSlot(repaintDrawerRole); // { role, window }
  const intervalEdit = editSlot(repaintDrawerRole); // { role, value } — value is the seeded override (number) or "" when none
  const instancesEdit = editSlot(repaintDrawerRole); // { role, value } — value is the seeded count (number) or "" when none
  const modelEdit = editSlot(repaintDrawerRole); // { role, provider, model, thinking, backend } — the seeded raw overrides ("" when unset)
  function repaintDrawerRole() { if (lastStatus) renderRoleDrawer(lastStatus); }
  // The notes clear and the backlog entry cancel each build a two-click confirm slot from
  // the shared confirmSlot factory (defined in the roles splice, an earlier one), so the arm,
  // guard, and disarm logic lives once.
  const noteClear = confirmSlot(repaintDrawerRole);
  const noteClearArmed = (role) => noteClear.armed(role);
  function armNoteClear(role) { noteClear.arm(role); }
  function disarmNoteClear() { noteClear.disarm(); }
  // The lessons clear arms and disarms like the note's (a two-click confirm); it is its own slot so
  // clearing the lessons never touches the note's arm state.
  const lessonsClear = confirmSlot(repaintDrawerRole);
  const lessonsClearArmed = (role) => lessonsClear.armed(role);
  function armLessonsClear(role) { lessonsClear.arm(role); }
  function disarmLessonsClear() { lessonsClear.disarm(); }
  // Each lesson's Retire is a two-click confirm of its own, keyed role:id, so arming one lesson
  // never arms another lesson or the section's Clear.
  const lessonRetire = confirmSlot(repaintDrawerRole);
  const lessonRetireArmed = (key) => lessonRetire.armed(key);
  function armLessonRetire(key) { lessonRetire.arm(key); }
  function disarmLessonRetire() { lessonRetire.disarm(); }
  // One lesson line as its own row: the line in mono text, plus a Retire when it reads
  // "- L<n> (" and the drawer can edit. A line without that prefix gets no button.
  function lessonRowHtml(role, line, canEdit) {
    const m = /^- (L[1-9]\d*) \(/.exec(line);
    const key = m ? role + ":" + m[1] : "";
    const retire = !canEdit || !m ? "" : " <button type='button' class='btn btn-sm btn-danger' data-act='lesson-retire' data-arg='" + esc(key) + "'>" + (lessonRetireArmed(key) ? "Click again to retire" : "Retire") + "</button>";
    return "<div class='mono' style='display:flex;align-items:center;gap:8px'><span style='flex:1;white-space:pre-wrap'>" + esc(line) + "</span>" + retire + "</div>";
  }
  function startNoteEdit(role, text) { disarmNoteClear(); noteEdit.start({ role, text }); }
  function stopNoteEdit() { noteEdit.stop(); }
  function startCapEdit(role, capUsd) { capEdit.start({ role, value: num(capUsd) }); }
  function stopCapEdit() { capEdit.stop(); }
  function startInstructionsEdit(role, text) { instructionsEdit.start({ role, text: String(text ?? "") }); }
  function stopInstructionsEdit() { instructionsEdit.stop(); }
  function startIntervalEdit(role, value) { intervalEdit.start({ role, value: value === "" || value == null ? "" : Number(value) }); }
  function stopIntervalEdit() { intervalEdit.stop(); }
  function startInstancesEdit(role, value) { instancesEdit.start({ role, value: value === "" || value == null ? "" : Number(value) }); }
  function stopInstancesEdit() { instancesEdit.stop(); }
  function startModelEdit(role, seed) { modelEdit.start({ role, provider: String((seed && seed.provider) ?? ""), model: String((seed && seed.model) ?? ""), thinking: String((seed && seed.thinking) ?? ""), backend: String((seed && seed.backend) ?? "") }); }
  function stopModelEdit() { modelEdit.stop(); }
  function startQuietEdit(role, window) { quietEdit.start({ role, window: String(window ?? "") }); }
  function stopQuietEdit() { quietEdit.stop(); }
  // The notes fetch shares loadDrawerSection; closing the drawer clears drawerRole, so
  // reopening refetches.
  function loadDrawerRole(role) {
    return loadDrawerSection(role, "/api/role?role=", "Notes and prompt unavailable", (v) => { drawerRole = v; });
  }

  async function loadRoleRuns(force) {
    const role = openRoleId();
    if (!role || (!force && Date.now() - drawerRunsAt < 5000)) return;
    drawerRunsAt = Date.now();
    try {
      const d = await getJson("/api/history?n=8&role=" + encodeURIComponent(role), pollSignal());
      if (openRoleId() !== role) return;
      drawerRuns = d && Array.isArray(d.rows) ? d.rows : [];
    } catch {
      if (drawerRuns === null) drawerRuns = [];
    }
    if (lastStatus) renderRoleDrawer(lastStatus);
  }

  // Transcript lines by kind (transcript.ts's rendering): run separators, tool calls, thinking,
  // and retry warnings get their own color; assistant text stays plain.
  function transcriptHtml(lines) {
    return lines.map((line, i) => {
      const cls = /^── /.test(line) ? "l-sep" : /^→ /.test(line) ? "l-tool" : /^· /.test(line) ? "l-think" : /^⚠ /.test(line) ? "l-warn" : "";
      return (cls === "l-sep" && i > 0 ? "\n" : "") + (cls ? "<span class='" + cls + "'>" + esc(line) + "</span>" : esc(line));
    }).join("\n");
  }
  async function refreshTranscript(initial) {
    const role = openRoleId();
    if (!role) return;
    const prompts = transcriptPrompts;
    const grep = transcriptGrep;
    let d;
    try {
      d = await getJson("/api/transcript?role=" + encodeURIComponent(role) + "&n=200" + (prompts ? "&prompt=1" : "") + (grep ? "&grep=" + encodeURIComponent(grep) : ""), pollSignal());
    } catch {
      return; // keep the previous content on a failed poll
    }
    const pre = $("transcript");
    if (openRoleId() !== role || !pre || transcriptPrompts !== prompts || transcriptGrep !== grep) return;
    const lines = Array.isArray(d.lines) ? d.lines : [];
    const html = lines.length ? transcriptHtml(lines) : grep ? "<span class='muted'>No transcript entries match \u201c" + esc(grep) + "\u201d.</span>" : "<span class='muted'>No transcript yet — it fills in once this role's next run starts.</span>";
    // Stay pinned to the newest line while the reader is at the bottom; leave them be if they
    // scrolled up to read.
    const atBottom = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 12;
    if (paintPanel("transcript", html) && (initial || atBottom)) pre.scrollTop = pre.scrollHeight;
  }

  function toggleTranscriptPrompts() {
    transcriptPrompts = !transcriptPrompts;
    const b = $("transcriptprompts");
    if (b) b.textContent = transcriptPrompts ? "Hide prompts" : "Show prompts";
    refreshTranscript(true);
  }

  function setTranscriptGrep(value) {
    transcriptGrep = String(value ?? "").trim();
    refreshTranscript(true);
  }

  // A plan/bug cancel waits for its confirming click, the confirmSlot shape (defined in
  // gui-client-roles.ts, the earliest splice): the first click
  // arms it for 5 s, a second inside the window fires, and a timeout disarms. The slot records
  // the title too: a list that shifted between the clicks must re-arm, not cancel whatever
  // entry now sits at that position.
  const entryCancel = confirmSlot(refreshEntry);
  const entryCancelArmed = (key, title) => entryCancel.armed(key, title);
  function disarmEntryCancel() { entryCancel.disarm(); }
  function armEntryCancel(key, title) { entryCancel.arm(key, title); }
  // Retiring an open plan or bug is a two-click confirm too (the same 5 s slot shape): the
  // entry leaves the ## Planned section as a ## Done retired record, or ## Open for ## Fixed,
  // so the button spells out that arming again in the drawer, and the server's post carries
  // the same title guard as cancel's.
  const entryRetire = confirmSlot(refreshEntry);
  const entryRetireArmed = (key, title) => entryRetire.armed(key, title);
  function disarmEntryRetire() { entryRetire.disarm(); }
  function armEntryRetire(key, title) { entryRetire.arm(key, title); }
  // An open edit form: painted once, so a poll never overwrites the operator's draft; the
  // server's title check catches an entry that changed underneath it at save time.
  let entryEditing = null; // { key, title, painted }
  function startEntryEdit(key, title) {
    entryEditing = { key, title, painted: false };
    refreshEntry();
  }
  function stopEntryEdit() { entryEditing = null; }
  const ENTRY_KINDS = { plans: "Planned feature", bugs: "Open bug", questions: "Open question", done: "Done plan", fixed: "Fixed bug", answered: "Answered question" };
  async function refreshEntry() {
    if (!drawer || drawer.kind !== "entry") return;
    const file = drawer.file;
    const index = drawer.index;
    let d;
    try {
      d = await getJson("/api/backlog?file=" + encodeURIComponent(file) + "&index=" + encodeURIComponent(index), pollSignal());
    } catch (err) {
      // Keep what is shown; only a first load that fails says so.
      if (lastPaint.entrybody === undefined) paintPanel("entrybody", errorPanel("Could not load this entry", err));
      return;
    }
    if (openEntryKey() !== file + ":" + index) return;
    const t = splitTitle(d.title || "");
    paintPanel("drawerhead", "<div class='kicker'>" + esc(ENTRY_KINDS[file] || "Entry") + (t.meta ? " · " + esc(t.meta) : "") + "</div>" +
      "<h2 id='drawertitle'>" + esc(t.title) + "</h2>");
    if (entryEditing && entryEditing.key === file + ":" + index) {
      if (entryEditing.painted) return;
      entryEditing.painted = true;
      paintPanel("entrybody", "<div class='drawer-actions'>" +
        "<button type='button' class='btn btn-sm btn-primary' data-act='entry-edit-save' data-arg='" + esc(file + ":" + index) + "'>Save</button>" +
        "<button type='button' class='btn btn-sm' data-act='entry-edit-discard'>Discard</button></div>" +
        "<input id='entryedittitle' type='text' value='" + esc(t.title) + "'>" +
        "<textarea id='entryeditbody' rows='14'>" + esc(d.body || "") + "</textarea>");
      return;
    }
    // Each backlog action names its effect, not tumwater's internal verb (release/retire/cancel),
    // and carries a hover title spelling out what changes in the file and who acts next: an
    // operator read "Cancel this entry" as "dismiss, change nothing" when it deletes the entry.
    // The record-keeping close sits before the record-less delete.
    const key = file + ":" + index;
    const bug = file === "bugs";
    const noun = bug ? "bug" : "plan";
    const doc = bug ? "BUGS.md" : "PLANS.md";
    const closedSection = bug ? "Fixed" : "Done";
    const closeLabel = bug ? "Close without fixing" : "Close without building";
    const releaseTip = "A role refused this " + noun + " (see its Refused note below), so no role will pick it up. " +
      "This removes the Refused note so " + (bug ? "bugfix" : "feature") + " tries it again.";
    const retireTip = "Moves this " + noun + " to " + closedSection + " in " + doc + ", marked retired, with its text kept as a record. " +
      "Nothing gets " + (bug ? "fixed" : "built") + " and no role works on it. Asks you to click twice.";
    const cancelTip = "Removes this " + noun + " from " + doc + " entirely. No record is kept (only git history has it). " +
      "To keep a record, use " + closeLabel + " instead. Asks you to click twice.";
    const action = file === "done" || file === "fixed" || file === "answered" ? "" : file === "questions"
      ? "<textarea id='answertext' rows='3' placeholder='Your answer — recorded in QUESTIONS.md'></textarea>" +
        "<button type='button' class='btn btn-sm btn-primary' data-act='answer-record' data-arg='" + index + "'>" + icon("chat") + "Record answer</button>" +
        "<button type='button' class='btn btn-sm' data-act='answer' data-arg='" + index + "'>Ask the director instead</button>"
      : "<button type='button' class='btn btn-sm' data-act='mention' data-arg='" + esc(key) + "'>" + icon("chat") + "Ask the director about this</button>" +
        (d.refused ? "<button type='button' class='btn btn-sm btn-primary' data-act='entry-release' data-arg='" + esc(key) + "' title='" + esc(releaseTip) + "'>Clear refusal and retry</button>" : "") +
        (index > 0 ? "<button type='button' class='btn btn-sm' data-act='entry-top' data-arg='" + esc(key) + "' title='Makes this the next " + noun + " " + (bug ? "bugfix" : "feature") + " takes'>Move to top</button>" : "") +
        (index < ((lastStatus && lastStatus[file]) || []).length - 1 ? "<button type='button' class='btn btn-sm' data-act='entry-bottom' data-arg='" + esc(key) + "' title='Moves this " + noun + " to the end of " + doc + " so other " + noun + "s are taken first'>Move to bottom</button>" : "") +
        "<button type='button' class='btn btn-sm' data-act='entry-edit' data-arg='" + esc(key) + "'>Edit this entry</button>" +
        (file === "plans" || bug ? "<button type='button' class='btn btn-sm btn-danger' data-act='entry-retire' data-arg='" + esc(key) + "' title='" + esc(retireTip) + "'>" + (entryRetireArmed(key) ? "Click again to close it" : closeLabel) + "</button>" : "") +
        "<button type='button' class='btn btn-sm btn-danger' data-act='entry-cancel' data-arg='" + esc(key) + "' title='" + esc(cancelTip) + "'>" + (entryCancelArmed(key) ? "Click again to delete it" : "Delete") + "</button>";
    // The body is model-written Markdown: renderMarkdown escapes every piece of it.
    paintPanel("entrybody", (action ? "<div class='drawer-actions'>" + action + "</div>" : "") + "<div class='md'>" +
      (d.body ? renderMarkdown(d.body) : "<p class='muted'>No details for this entry.</p>") + "</div>");
  }

  async function refreshDrawer() {
    if (!drawer) return;
    if (drawer.kind === "role") {
      if (lastStatus) renderRoleDrawer(lastStatus);
      await refreshTranscript(false);
    } else if (drawer.kind === "prompt") {
      await refreshPrompt();
    } else {
      await refreshEntry();
    }
  }
  $("scrim").addEventListener("click", closeDrawer);
  $("drawer").addEventListener("input", (ev) => {
    if (ev.target && ev.target.id === "transcriptgrep") setTranscriptGrep(ev.target.value);
    else if (ev.target && ev.target.id === "noteedittext") {
      const usage = $("note-usage");
      if (usage) usage.textContent = noteUsageText(ev.target.value);
    } else if (ev.target && ev.target.id === "instructionsedittext") {
      const usage = $("instructions-usage");
      if (usage) usage.textContent = instructionsUsageText(ev.target.value);
    }
  });
  $("drawer").addEventListener("click", (ev) => {
    if (clickClosest(ev, "button[data-transcript-prompts]")) {
      toggleTranscriptPrompts();
      return;
    }
    if (clickClosest(ev, "button[data-change-stat]")) {
      toggleDrawerChangeStat();
      return;
    }
    const b = clickClosest(ev, "button.rowaction");
    if (b) rowAction(b.dataset.action, b.dataset.role, b.dataset.for === undefined ? undefined : Number(b.dataset.for));
  });
`;
