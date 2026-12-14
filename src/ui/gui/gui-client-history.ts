/** The dashboard's History view, browser-side: every completed run, newest first, as
 * /api/history serves them (the rows `tumwater history` prints). A toolbar narrows it to one
 * role (server-side, so a quiet role still gets its full count), searches the rendered row text
 * (server-side, through the same haystack rule `tumwater history --grep` uses), to an outcome
 * class (changes, no change, problems — client-side over the fetched rows), and picks how many
 * runs to fetch or a trailing window matching `tumwater history --since`; ◀ Earlier / Later ▶
 * step that window back by its own length (`--since --until`). It refetches when the
 * view opens and, while it stays open, whenever the status poll sees new events — never on a
 * timer of its own. A row opens that role's drawer. The row's run drill-down — the expanded
 * card, its patch/transcript/revert controls and the pinned Newest-failure card — lives in
 * gui-client-history-detail.ts, spliced in beside this module. Spliced into gui-client.ts's
 * script, reaching its helpers (esc, getJson, resultInfo, the formatters) through that
 * concatenation. */
export const GUI_CLIENT_HISTORY_JS = String.raw`  // The counts the "Runs to show" picker offers; the recalled count is normalized to one of
  // them at read, so the picker can always represent (and the request always matches) the scope.
  const HIST_COUNTS = [20, 50, 100, 200];
  let histRole = recall("hist-role") || "";
  let histCount = HIST_COUNTS.includes(Number(recall("hist-n"))) ? Number(recall("hist-n")) : 50;
  let histGrep = recall("hist-grep") || "";
  let histSinceKey = recall("hist-since") || "";
  let histModel = ""; // view state, not persisted: set by clicking a By model row
  let histStep = 0; // view state, not persisted: how many window lengths back the window ends
  let histNote = "";
  let histFilter = "all";
  const m = recall("hist-mode");
  let histMode = m === "summary" || m === "models" ? m : "table";
  let histRows = null;
  let histSummary = null;
  let histModelSummary = null;
  let histFetchedAt = 0;
  const HIST_FILTERS = [["all", "All"], ["changes", "Changes"], ["none", "No change"], ["refused", "Refused"], ["problems", "Problems"]];
  const HIST_MODES = [["table", "Table"], ["summary", "Summary"], ["models", "By model"]];
  function buildHistoryView() {
    if (!buildOnce("history", "<div class='view-head'><div><h1>History</h1><p>Every completed run, newest first.</p></div>" +
      "<div class='toolbar'>" +
      "<label><span class='sr-only'>Role</span><select class='field' id='histrole'><option value=''>All roles</option></select></label>" +
      "<button type='button' class='btn btn-sm' id='histmodel' style='display:none'></button>" +      "<div class='seg' id='histfilter'>" + HIST_FILTERS.map((f) => "<button type='button' data-hist='" + f[0] + "'>" + f[1] + "</button>").join("") + "</div>" +
      "<div class='seg' id='histsum'>" + HIST_MODES.map((m) => "<button type='button' data-histsum='" + m[0] + "'>" + m[1] + "</button>").join("") + "</div>" +
      "<label><span class='sr-only'>Search</span><input class='field' id='histgrep' type='search' placeholder='Search runs…' autocomplete='off'></label>" +
      "<label><span class='sr-only'>Runs to show</span><select class='field' id='histcount'>" +
      HIST_COUNTS.map((n) => "<option value='" + n + "'>Last " + n + "</option>").join("") +
      histWindowOptions() + "</select></label>" +
      "<span id='histstep' style='display:none'><button type='button' class='btn btn-sm' id='histearlier'>◀ Earlier</button><button type='button' class='btn btn-sm' id='histlater'>Later ▶</button></span>" +
      "<button type='button' class='btn btn-sm' id='histnewest'>Newest failure</button>" +
      "<button type='button' class='btn btn-sm' id='histrefresh'>" + icon("refresh") + "Refresh</button>" +
      "</div></div><div class='card' id='histbody'><div class='empty'>Loading…</div></div>")) return;
    $("histcount").value = HIST_WINDOWS[histSinceKey] ? histSinceKey : String(histCount);
    $("histgrep").value = histGrep;
    $("histrole").addEventListener("change", (ev) => {
      histRole = ev.target.value;
      store("hist-role", histRole);
      fetchHistory();
    });
    $("histmodel").addEventListener("click", () => {
      histModel = "";
      fetchHistory();
    });
    $("histgrep").addEventListener("change", (ev) => {
      histGrep = ev.target.value.trim();
      store("hist-grep", histGrep);
      fetchHistory();
    });
    $("histcount").addEventListener("change", (ev) => {
      const v = ev.target.value;
      if (HIST_WINDOWS[v]) {
        histSinceKey = v;
      } else {
        histSinceKey = "";
        histCount = Number(v) || 50;
        store("hist-n", String(histCount));
      }
      store("hist-since", histSinceKey);
      histStep = 0;
      fetchHistory();
    });
    $("histfilter").addEventListener("click", (ev) => {
      const b = clickClosest(ev, "button[data-hist]");
      if (!b) return;
      histFilter = b.dataset.hist;
      renderHistory();
    });
    $("histsum").addEventListener("click", (ev) => {
      const b = clickClosest(ev, "button[data-histsum]");
      if (!b) return;
      histMode = b.dataset.histsum;
      store("hist-mode", histMode);
      renderHistory();
    });
    $("histearlier").addEventListener("click", () => {
      histStep += 1;
      fetchHistory();
    });
    $("histlater").addEventListener("click", () => {
      histStep = Math.max(0, histStep - 1);
      fetchHistory();
    });
    $("histrefresh").addEventListener("click", () => fetchHistory());
    $("histnewest").addEventListener("click", () => openHistNewest());
    // The drill-down's details toggle: the button alone expands or collapses (the row's own
    // click still opens the drawer — gui-client-boot's data-open handler skips clicks on a
    // data-rundetail button).
    // A By model row's label drills into that model's runs: the table, filtered to the selector.
    $("histbody").addEventListener("click", (ev) => {
      const b = clickClosest(ev, "button[data-histmodel]");
      if (!b) return;
      histModel = b.dataset.histmodel;
      histMode = "table";
      store("hist-mode", "table");
      fetchHistory();
    });
    $("histbody").addEventListener("click", (ev) => {
      const b = clickClosest(ev, "button[data-rundetail]");
      if (!b) return;
      toggleHistDetail(b.dataset.role, b.dataset.run);
    });
    // The drill-down's revert buttons: the first click previews, the preview's own button commits.
    $("histbody").addEventListener("click", (ev) => {
      const b = clickClosest(ev, "button[data-hist-revert], button[data-hist-revert-go]");
      if (!b) return;
      if (b.dataset.histRevertGo !== undefined) runHistRevert(b.dataset.histRevertGo);
      else previewHistRevert(b.dataset.histRevert);
    });
    // The drill-down's "Show patch" / "Hide patch" button.
    $("histbody").addEventListener("click", (ev) => {
      const b = clickClosest(ev, "button[data-hist-patch]");
      if (!b) return;
      toggleHistPatch(b.dataset.histPatch);
    });
    // The drill-down's "Show transcript" / "Hide transcript" button.
    $("histbody").addEventListener("click", (ev) => {
      const b = clickClosest(ev, "button[data-hist-transcript]");
      if (!b) return;
      toggleHistTranscript(b.dataset.histTranscript);
    });
    // The open transcript's "Show prompts" / "Hide prompts" button.
    $("histbody").addEventListener("click", (ev) => {
      const b = clickClosest(ev, "button[data-hist-transcript-prompts]");
      if (!b) return;
      toggleHistTranscriptPrompts(b.dataset.histTranscriptPrompts);
    });
    // The open transcript's search box (applied on Enter or blur: the card re-renders each change).
    $("histbody").addEventListener("change", (ev) => {
      const el = clickClosest(ev, "input[data-hist-transcript-grep]");
      if (el) searchHistTranscript(el.dataset.histTranscriptGrep, el.value);
    });
    // The pinned newest-failure card's × closes it.
    $("histbody").addEventListener("click", (ev) => {
      const b = clickClosest(ev, "button[data-hist-newest-close]");
      if (!b) return;
      closeHistNewest();
    });
  }
  // The role picker's options follow the team's role list (custom roles included), keyed so a
  // poll with no roster change repaints nothing. A role the team dropped falls back to All
  // roles and persists, exactly as syncRolePicker does for the report and Activity pickers.
  function syncHistoryRoles(d) {
    if (!d) return;
    histRole = syncRolePicker("histrole", (d.roles || []).map((l) => l.role), histRole, "hist-role");
  }
  async function fetchHistory(throttled) {
    if (throttled && Date.now() - histFetchedAt < 4000) return;
    histFetchedAt = Date.now();
    buildHistoryView();
    syncHistoryRoles(lastStatus);
    try {
      const d = await getJson(historyQuery(histCount, histRole, histSinceKey, histGrep, histModel, histStep));
      histRows = d && Array.isArray(d.rows) ? d.rows : [];
      // The summary rides the same fetch (the endpoint folds the exact rows it served into
      // its additive summary), so toggling to Summary never refetches; a server too old to
      // include it leaves histSummary null and the toggle falls back to the table.
      histSummary = d && d.summary && Array.isArray(d.summary.roles) ? d.summary : null;
      histModelSummary = d && d.modelSummary && Array.isArray(d.modelSummary.models) ? d.modelSummary : null;
      // The trailing-window shape carries the server's coverage; the count shape has no note.
      histNote = d && typeof d.note === "string" ? d.note : "";
      // A refetch invalidates the drill-down cache: cached trails could disagree with the new
      // rows, and an open card's run may no longer be among them — close it; the next expand
      // refetches.
      histDetails.clear();
      histDetailOpen = "";
      histNewest = null;
    } catch (err) {
      $("histbody").innerHTML = errorPanel("History unavailable", err);
      return;
    }
    renderHistory();
  }
  // history-table:start
  // The trailing-window choices the toolbar's #histcount select grows after the run counts:
  // key → [milliseconds, phrase]. historyQuery turns a key into the endpoint URL, so the
  // browser and the CLI's history --since ask for the same window by construction. The phrase
  // names the window in the empty state.
  const HIST_WINDOWS = { "1h": [3_600_000, "the last hour"], "6h": [21_600_000, "the last 6 hours"], "1d": [86_400_000, "the last day"], "7d": [604_800_000, "the last 7 days"] };
  // The /api/history URL for the current toolbar: the trailing-window shape when a window key
  // is set, the count shape otherwise, role and grep appended only when chosen. summary=1 rides
  // every ask — the endpoint's additive summary folds the exact served rows, so the Summary
  // mode renders from already-fetched data and the toggle swaps only the body.
  function historyQuery(count, role, sinceKey, grep, model, step) {
    const w = HIST_WINDOWS[sinceKey];
    const win = w && step > 0 ? "/api/history?sinceMs=" + (step + 1) * w[0] + "&untilMs=" + step * w[0] : w ? "/api/history?sinceMs=" + w[0] : null;
    return (win || "/api/history?n=" + count) + (role ? "&role=" + encodeURIComponent(role) : "") + (grep ? "&grep=" + encodeURIComponent(grep) : "") + (model ? "&model=" + encodeURIComponent(model) : "") + "&summary=1";
  }
  // The server's LOGS_SINCE_MAX_MS (src/events/event-window.ts), the cap /api/history's sinceMs
  // rides; the two must agree (a test pins it).
  const HIST_MAX_MS = 604_800_000;
  // The window bounds' lengths render through the format region's shared timeSpan.
  // Whether the window can step one more length back: the next earlier window's sinceMs must
  // stay under the server's cap.
  function histCanStepEarlier(sinceKey, step) {
    const w = HIST_WINDOWS[sinceKey];
    return Boolean(w) && (step + 2) * w[0] <= HIST_MAX_MS;
  }
  function histWindowPhrase(sinceKey, step) {
    const w = HIST_WINDOWS[sinceKey];
    if (!w) return "";
    return step ? betweenAgo((step + 1) * w[0], step * w[0]) : w[1];
  }
  // The note above a stepped window's table; empty at step 0 or for an unknown key.
  function historyStepHtml(sinceKey, step) {
    return step && HIST_WINDOWS[sinceKey] ? "<p class='muted window-note'>Showing runs " + histWindowPhrase(sinceKey, step) + ".</p>" : "";
  }
  // The window options, the phrase capitalized for the select ("The last day").
  function histWindowOptions() {
    return Object.keys(HIST_WINDOWS).map((k) => {
      const label = HIST_WINDOWS[k][1];
      return "<option value='" + k + "'>" + capitalize(label) + "</option>";
    }).join("");
  }
  // The server's sparse-window note above the table; empty for no note.
  function historyNoteHtml(note) {
    return note ? "<p class='muted window-note'>" + esc(note) + "</p>" : "";
  }
  // The History table for rows (/api/history's, newest first) under a grep (already applied
  // server-side) and an outcome filter; known is
  // the set of the team's role ids, whose rows open that role's drawer. Pure — the view's
  // render paints what this returns.
  // One clamped list cell: a muted dash when the value is empty (so a missing model or
  // detail shows a dash rather than a blank cell), otherwise the value escaped in its clamp
  // class with the verbatim text in the tooltip (empty when the value is empty). Shared by
  // the Model and Detail cells so the two cannot drift on the empty-value rule or the clamp
  // class.
  function clampedCellHtml(cls, clamp, value) {
    const v = value === null || value === undefined ? "" : String(value);
    const body = v ? esc(v) : "<span class='muted'>—</span>";
    return "<td class='" + cls + "'><span class='" + clamp + "' title='" + esc(v) + "'>" + body + "</span></td>";
  }
  function historyTableHtml(rows, filter, known, grep, sinceKey, model, step) {
    const shown = (rows || []).filter((r) => filter === "all" || historyClass(r.result) === filter);
    if (!shown.length) {
      const hasRows = Boolean(rows && rows.length);
      if (hasRows)
        return "<div class='empty'><strong>No runs match this filter</strong>Try another outcome or role.</div>";
      if (model)
        return "<div class='empty'><strong>No runs on this model</strong>Clear the model chip to see every run.</div>";
      if (grep)
        return "<div class='empty'><strong>No runs match this search</strong>Try another search.</div>";
      const w = HIST_WINDOWS[sinceKey];
      return w
        ? "<div class='empty'><strong>No runs " + (step ? histWindowPhrase(sinceKey, step) : "in " + w[1]) + "</strong>The window may have had nothing to do, or its older events may have rotated out.</div>"
        : "<div class='empty'><strong>No runs yet</strong>Completed runs show up here as the roles work.</div>";
    }
    return "<div class='table-wrap'><table class='table history'><thead><tr><th class='c-x'></th><th>When</th><th>Role</th><th class='c-run num'>Run</th>" +
      "<th>Result</th><th class='c-model'>Model</th><th class='c-detail'>Detail</th><th class='num c-dur'>Took</th><th class='num c-usage'>Usage</th></tr></thead><tbody>" +
      shown.map((r) => {
        const res = resultInfo(r.result);
        // The drill-down toggle rides the drawer's button style and lives in its own leading
        // cell; only a team role's row carries one, the same rows that open the drawer (the
        // /api/run endpoint validates the role, so an id the config no longer knows would
        // only ever answer 400).
        const key = histDetailKey(r.role, r.run);
        const open = histDetailOpen === key;
        const toggle = known.has(r.role)
          ? "<button type='button' class='btn btn-sm hist-x' data-rundetail='1' data-role='" + esc(r.role) +
            "' data-run='" + esc(r.run) + "' aria-expanded='" + open + "' title='" + (open ? "Hide run detail" : "Show run detail") + "'>" + icon("chev") + "</button>"
          : "";
        const row = "<tr" + (known.has(r.role) ? " class='clickable' data-open='" + esc(r.role) + "'" : "") + ">" +
          "<td class='c-x'>" + toggle + "</td>" +
          "<td title='" + esc(r.time) + "'><span class='clamp1'>" + esc(fmtAgo(r.ts)) + "</span></td>" +
          "<td class='mono'>" + esc(roleLabel(r.role)) + "</td>" +
          "<td class='c-run num muted'>#" + esc(r.run) + "</td>" +
          "<td><span class='res t-" + res.tone + "'>" + esc(res.label) + "</span>" + (r.cutOff === true ? " <span class='muted' title='cut off at the context ceiling'>cut off</span>" : "") + (r.selfCheckReverted === true ? " <span class='muted' title='self-check reverted the whole change'>self-check reverted</span>" : "") + (r.highFriction === true ? " <span class='muted' title='high friction: burned past both thrash thresholds, turns and wall clock'>high friction</span>" : "") + "</td>" +
          clampedCellHtml("c-model", "clamp1", r.model) +
          clampedCellHtml("c-detail", "clamp2", r.detail) +
          "<td class='num c-dur'>" + durCell(r.durationMs) + "</td>" +
          "<td class='num c-usage muted'>" + esc(r.usage || "—") + "</td></tr>";
        // The expanded card rides directly beneath its row, full width.
        return open ? row + "<tr class='detail-row'><td colspan='9'>" + histDetailCardHtml(histDetails.get(key), key) + "</td></tr>" : row;
      }).join("") + "</tbody></table></div>";
  }
  // history-table:end
  // history-summary:start
  // The Summary table: one row per role plus the total, in the same column set the CLI's
  // history --summary prints (runs, changes, none, cut off, self-check reverted, high friction,
  // refused, problems, tokens, prompt tok, pre-edit, cached, peak ctx, compactions,
  // checkpoint compactions, cost, time, median time, last change), so the dashboard and
  // the CLI cannot drift column for column.
  // Every number comes from the
  // server's summary (built on the shared summarizeRunRows) — nothing here re-derives a
  // tally — and the cost/token cells reuse the page's report formatters. The time cell is the
  // sum of the role's run spans via fmtSpan, a dash when none of its rows carried a span. The
  // last-change cell is the newest changes-class run's age via fmtAgo, a dash when the role had
  // none. Pure — the view's render paints what this returns.
  function summaryTableHtml(header, entries) {
    const cell = (r, key, fmt) => "<td class='num'>" + esc(fmt ? fmt(r[key]) : r[key]) + "</td>";
    // One shape for every optional value the summary carries: a dash for a missing one, else
    // the formatter applied to the number. The percent cells add their base's guard, so they
    // keep their own shape.
    const dashIfNull = (n, fmt) => (n === undefined || n === null ? "—" : fmt(Number(n)));
    const pctOfPrompt = (n, r) => (n === undefined || n === null || r.promptTokens === undefined || r.promptTokens === null ? "—" : Math.round((100 * Number(n)) / Number(r.promptTokens)) + "%");
    const showEst = entries.some((e) => (e.row.notionalCostUsd ?? 0) > 0);
    const rowsHtml = entries.map((e) => { const r = e.row; return (
      "<tr" + (e.total ? " class='hist-total'" : "") + ">" +
      "<td class='mono'>" + (e.labelHtml || esc(e.label)) + "</td>" +
      cell(r, "runs") +
      cell(r, "changes") +
      cell(r, "none") +
      cell(r, "cutOffRuns", (n) => dashIfNull(n, String)) +
      cell(r, "selfCheckRevertedRuns", (n) => dashIfNull(n, String)) +
      cell(r, "highFrictionRuns", (n) => dashIfNull(n, String)) +
      cell(r, "refused") +
      cell(r, "problems") +
      cell(r, "tokens", (n) => fmtTokens(Number(n))) +
      cell(r, "promptTokens", (n) => dashIfNull(n, fmtTokens)) +
      cell(r, "preEditPromptTokens", (n) => pctOfPrompt(n, r)) +
      cell(r, "cacheReadTokens", (n) => pctOfPrompt(n, r)) +
      cell(r, "peakContextTokens", (n) => dashIfNull(n, fmtTokens)) +
      cell(r, "compactions", (n) => dashIfNull(n, String)) +
      cell(r, "checkpointCompactions", (n) => dashIfNull(n, String)) +
      cell(r, "costUsd", (n) => fmtUsd(Number(n))) +
      (showEst ? "<td class='num'>" + esc(dashIfNull(r.notionalCostUsd, fmtUsd)) + "</td>" : "") +
      "<td class='num'>" + durCell(r.durationMs) + "</td>" +
      "<td class='num'>" + durCell(r.medianDurationMs) + "</td>" +
      "<td>" + esc(dashIfNull(r.lastChangeTs, fmtAgo)) + "</td></tr>"); }).join("");
    return "<div class='table-wrap'><table class='table history'><thead><tr><th>" + esc(header) + "</th>" +
      "<th class='num'>Runs</th>" +
      "<th class='num'>Merged</th>" +
      "<th class='num'>None</th>" +
      "<th class='num'>Cut off</th>" +
      "<th class='num'>Self-check reverted</th>" +
      "<th class='num'>High friction</th>" +
      "<th class='num'>Refused</th>" +
      "<th class='num'>Problems</th>" +
      "<th class='num'>Tokens</th>" +
      "<th class='num'>Prompt tok</th>" +
      "<th class='num'>Pre-edit</th>" +
      "<th class='num'>Cached</th>" +
      "<th class='num'>Peak ctx</th>" +
      "<th class='num'>Compactions</th>" +
      "<th class='num'>Checkpoint compactions</th>" +
      "<th class='num'>Cost</th>" +
      (showEst ? "<th class='num'>Est. cost</th>" : "") +
      "<th class='num'>Time</th><th class='num'>Median time</th><th>Last change</th></tr></thead><tbody>" +
      rowsHtml + "</tbody></table></div>";
  }
  function histSummaryHtml(summary) {
    const entries = summary.roles.map((r) => ({ label: roleLabel(r.role), row: r }));
    if (summary.total) entries.push({ label: "total", row: summary.total, total: true });
    return summaryTableHtml("Role", entries);
  }
  // The By model table: one row per model (the null bucket reads "(unknown)"), then the total.
  function histModelSummaryHtml(summary) {
    const entries = summary.models.map((r) => ({
      label: r.model === null ? "(unknown)" : r.model,
      row: r,
      labelHtml: r.model === null ? "" : "<button type='button' class='linkish mono' data-histmodel='" + esc(r.model) + "'>" + esc(r.model) + "</button>",
    }));
    if (summary.total) entries.push({ label: "total", row: summary.total, total: true });
    return summaryTableHtml("Model", entries);
  }
  // history-summary:end
  function renderHistory() {
    const body = $("histbody");
    if (!body) return;
    markActive($("histfilter"), "hist", histFilter);
    const chip = $("histmodel");
    if (chip) {
      chip.style.display = histModel ? "" : "none";
      chip.textContent = "Model: " + histModel + " ×";
    }
    const sum = $("histsum");
    if (sum) sum.style.display = "";
    markActive(sum, "histsum", histMode);
    // The outcome filter is meaningless in Summary mode (the summary already folds every class),
    // so it is hidden there; only the body changes, keeping the same fetch path.
    const filterEl = $("histfilter");
    if (filterEl) filterEl.style.display = histMode !== "table" ? "none" : "";
    // Summary mode shows the per-role table and By model mode the per-model one when the fetch
    // carried that summary over actual rows; otherwise (no rows, or a too-old server that answered
    // without it) it falls back to the same empty state the table shows.
    const hasRows = histRows && histRows.length > 0;
    const bodyHtml = histMode === "summary" && histSummary && hasRows
      ? histSummaryHtml(histSummary)
      : histMode === "models" && histModelSummary && hasRows
      ? histModelSummaryHtml(histModelSummary)
      : historyTableHtml(histRows, histFilter, new Set(((lastStatus && lastStatus.roles) || []).map((l) => l.role)), histGrep, histSinceKey, histModel, histStep);
    body.innerHTML = historyNoteHtml(histNote) + historyStepHtml(histSinceKey, histStep) + histNewestHtml() + bodyHtml;
    const stepEl = $("histstep");
    if (stepEl) {
      stepEl.style.display = HIST_WINDOWS[histSinceKey] ? "" : "none";
      $("histearlier").disabled = !histCanStepEarlier(histSinceKey, histStep);
      $("histlater").disabled = histStep === 0;
    }
  }
`;
