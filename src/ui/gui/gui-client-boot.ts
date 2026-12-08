/** The dashboard's boot, browser-side: view routing over #fragment links (Back/Forward and
 * bookmarks work, re-clicking the open tab refetches), #role/<role> opening that role's
 * drawer with the address bar following it, the delegated listeners behind the Settings-view
 * controls and the data-open attribute (global actions — the data-act dispatcher — live in
 * gui-client-run-act.ts, spliced in before this section), the keyboard shortcuts (Escape
 * closes the drawer, "/" focuses the composer), the theme toggle, and the one-second
 * /api/status poll that renders every view and reloads the page when the serving build
 * moves. Spliced into gui-client.ts's script as its last section, reaching the shared state
 * and the render helpers of every other section through that concatenation. */
export const GUI_CLIENT_BOOT_JS = String.raw`  // One tail for the "…written to the file but the worktree was left dirty" toasts: the
  // cancel/edit/file backlog actions share the same committed===false copy, kept in one place
  // so the operator-facing wording about an uncommitted edit cannot drift between them. The
  // question-answer toast names QUESTIONS.md explicitly, so it stays inline.
  function uncommittedTail(d) {
    return d.committed === false ? ", but NOT committed to main (uncommitted in the checkout)" : "";
  }
  // ---- views ----
  // view-routing:start
  const VIEWS = { team: "team-view", history: "history", usage: "report", failures: "failures", pending: "pending", settings: "settings-view" }; // vocabulary-ok: view ids
  // The team band's "Open Health check" control navigates to Settings and asks for the
  // #doctorcard scrolled into view once the pane paints (see runAct's view branch).
  let pendingDoctorScroll = false;
  function switchView(v) {
    if (v === "fleet") v = "team"; // vocabulary-ok: legacy dashboard hash, still routed
    if (!VIEWS[v]) v = "team";
    activeView = v;
    for (const k of Object.keys(VIEWS)) {
      $(VIEWS[k]).hidden = k !== v;
      const tab = $("tab-" + k);
      tab.classList.toggle("active", k === v);
      if (k === v) tab.setAttribute("aria-current", "page");
      else tab.removeAttribute("aria-current");
    }
    if (v === "team" && lastStatus) renderTeam(lastStatus);
    if (v === "history") fetchHistory();
    if (v === "usage") fetchReport();
    if (v === "failures") fetchFailures();
    if (v === "pending") fetchPending();
    if (v === "settings") { fetchSettings(); fetchDoctor(); fetchSalvage(); fetchRetirable(); fetchBrief(); fetchPrinciples(); fetchIssues(); }
    // The band's "Open Health check" control asks for #doctorcard scrolled into view once the
    // Settings pane paints; buildSettingsView ran synchronously inside fetchSettings above, so
    // the card exists now. Only that control sets the flag, so a normal Settings tab never moves.
    if (pendingDoctorScroll && v === "settings" && $("doctorcard")) {
      pendingDoctorScroll = false;
      $("doctorcard").scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }
  // Tabs are plain #fragment links, so Back/Forward and bookmarks work; re-clicking the open
  // tab refetches its data. #role/<role> opens that role's drawer (over Team on a fresh load),
  // and the address bar follows the open drawer, so a role's live view can be linked to.
  let routed = false;
  function route() {
    // A malformed percent-escape in the fragment (#%, an unencoded paste) makes
    // decodeURIComponent throw; routing on the raw text instead keeps the page alive. This
    // matters at boot: route() runs before pollLoop(), so an unguarded throw here aborts the
    // script and the dashboard never polls again — a frozen page from a hand-edited URL.
    let h = location.hash.slice(1);
    try { h = decodeURIComponent(h); } catch { /* malformed escape: route on the raw fragment */ }
    if (h.startsWith("role/") || h.startsWith("loop/")) { // vocabulary-ok: legacy dashboard hash, still routed
      if (!routed) switchView("team");
      if (openRoleId() !== h.slice(h.indexOf("/") + 1)) openRole(h.slice(h.indexOf("/") + 1));
    } else switchView(h);
    routed = true;
  }
  // view-routing:end
  window.addEventListener("hashchange", route);
  $("viewnav").addEventListener("click", (ev) => {
    const a = clickClosest(ev, "a.tab");
    if (a && a.getAttribute("href") === location.hash) { ev.preventDefault(); switchView(location.hash.slice(1)); }
  });

  // The Settings view's Save buttons: the panel's rows are plain forms, and one delegated
  // submit listener saves the row's key (saveSetting, gui-client-settings). No per-row wiring,
  // so rows can repaint freely.
  document.addEventListener("submit", (ev) => {
    const form = clickClosest(ev, "form.settings-row");
    if (form) { ev.preventDefault(); saveSetting(form); }
  });
  // The Brief card's Save: its own form class, so the settings listener above never
  // routes it to saveSetting.
  document.addEventListener("submit", (ev) => {
    const form = clickClosest(ev, "form.brief-form");
    if (form) { ev.preventDefault(); saveBrief(form); }
  });
  // The Settings view's Clear buttons: one delegated click listener resolves the row's Clear
  // through clickClosest and calls clearSetting (gui-client-settings). No per-row wiring, so
  // the panel repaints freely.
  document.addEventListener("click", (ev) => {
    const btn = clickClosest(ev, "button[data-action='unset']");
    const form = btn ? btn.closest("form.settings-row") : null;
    if (form) { ev.preventDefault(); clearSetting(form); }
  });
  // The Health check card's Re-run button: runs the doctor checks again.
  document.addEventListener("click", (ev) => {
    if (clickClosest(ev, "button[data-action='doctor-rerun']")) { ev.preventDefault(); fetchDoctor(); }
    if (clickClosest(ev, "button[data-action='doctor-kill-orphans']")) { ev.preventDefault(); killOrphansClick(); }
    if (clickClosest(ev, "button[data-action='doctor-drop-broken-pins']")) { ev.preventDefault(); dropBrokenPinsClick(); }
    if (clickClosest(ev, "button[data-action='doctor-commit-backlog']")) { ev.preventDefault(); commitBacklogClick(); }
    if (clickClosest(ev, "button[data-action='doctor-resync-install']")) { ev.preventDefault(); resyncInstallClick(); }
    if (clickClosest(ev, "button[data-action='doctor-retire-leftovers']")) { ev.preventDefault(); retireLeftoversClick(); }
    if (clickClosest(ev, "button[data-action='doctor-archive-backlog']")) { ev.preventDefault(); archiveBacklogClick(); }
    if (clickClosest(ev, "button[data-action='notify-test']")) { ev.preventDefault(); testNotify(); }
    const retire = clickClosest(ev, "button[data-action='retire']");
    if (retire) { ev.preventDefault(); confirmRetire(retire.dataset.role); }
    const enable = clickClosest(ev, "button[data-action='enable']");
    if (enable) { ev.preventDefault(); enableRole(enable.dataset.role); }
    // The GitHub-issues card's per-row View/Hide button, the twin of tumwater issues --show <n>:
    // it addresses the row by its whole-list position, and issueViewClick opens that row's body
    // slot (or collapses it when it is already the open one). Read-only: a GET, never a post.
    const issView = clickClosest(ev, "button[data-action='issues-view']");
    if (issView) { ev.preventDefault(); issueViewClick(issView.dataset.position); }
    const salApply = clickClosest(ev, "button[data-action='salvage-apply']");
    if (salApply) { ev.preventDefault(); salvageApplyClick(salApply.dataset.position); }
    const salDrop = clickClosest(ev, "button[data-action='salvage-drop']");
    if (salDrop) { ev.preventDefault(); salvageDropClick(salDrop.dataset.position); }
    const salView = clickClosest(ev, "button[data-action='salvage-view']");
    if (salView) { ev.preventDefault(); salvageViewClick(salView.dataset.position); }
  });
  // The Health card's Problems only checkbox: repaint the cached report with only its warn
  // and fail rows (toggleDoctorProblems, gui-client-settings-cards), without rerunning the checks.
  // The Salvaged patches card's search box: the browser twin of tumwater salvage --grep —
  // the trimmed text goes to setSalvageFilter, which repaints and refetches
  // (gui-client-settings-cards).
  // The GitHub-issues card's two filter controls are its siblings in the same listener, so one
  // repaint follows a change to either: the picker keeps the search text and the search box keeps
  // the picker's state. The search applies on the control's own change (Enter or blur), the
  // trigger #histgrep uses — not per keystroke, which is what #backloggrep does and which would
  // spend a request per character.
  document.addEventListener("change", (ev) => {
    const box = clickClosest(ev, "input[data-action='doctor-problems']");
    if (box) toggleDoctorProblems(box.checked);
    const docGrep = clickClosest(ev, "input[data-action='doctor-grep']");
    if (docGrep) setDoctorGrep(docGrep.value);
    const grep = clickClosest(ev, "input[data-action='salvage-grep']");
    if (grep) setSalvageFilter(grep.value.trim());
    const issState = clickClosest(ev, "select[data-action='issues-state']");
    if (issState) setIssuesFilter({ state: issState.value, grep: currentIssuesFilter().grep });
    const issGrep = clickClosest(ev, "input[data-action='issues-grep']");
    if (issGrep) setIssuesFilter({ state: currentIssuesFilter().state, grep: issGrep.value.trim() });
  });
  onClick((t, ev) => {
    const act = t.closest("[data-act]");
    if (act) { ev.preventDefault(); runAct(act.dataset.act, act.dataset.arg || ""); return; }
    const open = t.closest("[data-open]");
    // A history row's drill-down button sits inside the row's data-open cell area but must not
    // open the drawer — expansion is the button's alone (gui-client-history's own delegated
    // handler toggles the card).
    if (open && !t.closest("#rolerows") && !t.closest("[data-rundetail]")) {
      ev.preventDefault();
      toggleRole(open.dataset.open);
    }
  });
  const typing = (el) => el instanceof Element && el.closest("input, textarea, select, [contenteditable]") !== null;
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") {
      if (openMenu) { closeMenus(); return; }
      if (drawer && !typing(ev.target)) { closeDrawer(); return; }
    }
    if (ev.key === "/" && !typing(ev.target) && !ev.metaKey && !ev.ctrlKey && !ev.altKey) {
      ev.preventDefault();
      focusComposer();
    }
  });
  $("themetoggle").addEventListener("click", () => {
    const root = document.documentElement;
    const current = root.getAttribute("data-theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    const next = current === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", next);
    store("theme", next);
  });

  // ---- the poll ----
  function rerender() {
    if (!lastStatus) return;
    if (activeView === "team") renderTeam(lastStatus);
    if (activeView === "pending") renderPendingQueue(lastStatus);
    if (activeView === "pending") renderPendingReviews(lastStatus);
    if (drawer && drawer.kind === "role") renderRoleDrawer(lastStatus);
  }
  let lastEventKey = null;
  // New events are what move the numbers the other panels show (today's merges, the History
  // rows, the open role's recent runs), so they refetch on that signal, each throttled.
  function onNewEvents() {
    refreshToday(false);
    if (activeView === "history") fetchHistory(true);
    if (activeView === "usage") fetchReport(true);
    loadRoleRuns(false);
  }
  async function refresh() {
    let d;
    try {
      // The guarded getJson: the server's 500 sends a JSON {error} body, which must never be
      // taken for team state — a failed poll keeps the last good frame and says so. The
      // bounded wait covers the other failure a bare fetch never reports: a connection the
      // server accepted but never answers (pollSignal).
      d = await getJson("/api/status", pollSignal());
    } catch {
      offline = true;
      renderSidebar(lastStatus);
      renderAlerts(lastStatus);
      return;
    }
    offline = false;
    lastStatus = d;
    // A newer serving build means this page is stale: reload before painting a frame.
    if (d.serverBuildSha) {
      if (serverBuildSha === null) serverBuildSha = d.serverBuildSha;
      else if (d.serverBuildSha !== serverBuildSha) {
        location.reload();
        return;
      }
    }
    try {
      renderSidebar(d);
      renderAlerts(d);
      renderComposer(d);
      if (activeView === "team") renderTeam(d);
      if (activeView === "pending") renderPendingQueue(d);
      if (activeView === "pending") renderPendingReviews(d);
      if (activeView === "history") syncHistoryRoles(d);
      // Keep the Usage/Failures Role pickers in step with the team while either is open.
      if (activeView === "usage" || activeView === "failures") syncReportRoles(d);
      const items = d.eventItems || [];
      const last = items[items.length - 1];
      const key = last ? last.ts + ":" + last.type + ":" + last.source : "";
      if (lastEventKey !== null && key !== lastEventKey) onNewEvents();
      lastEventKey = key;
    } catch (err) {
      console.error("tumwater: render failed", err);
    }
    await refreshDrawer();
  }

  // One poll in flight at a time: the next poll starts one interval after the previous one
  // settles (render included), so a slow response can never stack overlapping polls against
  // the server — the fixed setInterval fired on schedule regardless of whether the last poll
  // had finished. The chain's one contract is to keep polling: refresh guards its own fetches
  // and renders, but anything that escapes it is caught here, because a rejection would kill
  // the chain at the setTimeout below and freeze the page exactly like the wedged server this
  // poll loop exists to survive — so the reschedule runs no matter how the poll ended. pollSignal
  // bounds each request so a wedged server cannot park an iteration forever.
  async function pollLoop() {
    try {
      await refresh();
    } catch (err) {
      console.error("tumwater: poll failed", err);
    }
    setTimeout(pollLoop, 1000);
  }
  composerHint();
  attachReportTip();
  route();
  refreshToday(true);
  pollLoop();`;
