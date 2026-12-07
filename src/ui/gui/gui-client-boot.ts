import { DEFAULT_INSTANCES } from "../../roles/runner-ids.js";

/** The dashboard's boot, browser-side: view routing over #fragment links (Back/Forward and
 * bookmarks work, re-clicking the open tab refetches), #role/<role> opening that role's
 * drawer with the address bar following it, the global action dispatcher behind the
 * data-act/data-open attributes (alert and tile buttons, role names anywhere, questions),
 * the keyboard shortcuts (Escape closes the drawer, "/" focuses the composer), the theme
 * toggle, and the one-second /api/status poll that renders every view and reloads the page
 * when the serving build moves. Spliced into gui-client.ts's script as its last section, the
 * default instance count interpolated into its save-guard messages from
 * src/roles/runner-ids.ts (browser code cannot import it — the gui-client-labels.ts
 * INSTANCE_ID_SOURCE precedent), reaching the shared state and the render helpers of every
 * other section through that concatenation. */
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
  // ---- global actions: alert and tile buttons, role names anywhere, questions ----
  // run-act:start
  // The backlog drawer rows, the refused-banner card action and the mention action all receive
  // their target as a "file:index" string in a button's data-act arg; one place parses that
  // shape into the file name and the 0-based row number every consumer dereferences, so the
  // Number() coercion and split cannot drift across its three call sites (entryTarget below,
  // the backlog banner's row open, and entry-edit-save).
  function entryRef(arg) {
    const [file, index] = arg.split(":");
    return { file, index: Number(index) };
  }
  // The backlog drawer rows resolve a list entry's title from the last polled status by its
  // backlog file and 0-based position; entryTarget below is its only caller.
  function entryTitleAt(file, index) {
    return ((lastStatus && lastStatus[file]) || [])[index];
  }
  // Resolve an entry action's "file:index" to the live entry title from the last polled status,
  // or null when the entry is gone. The seven entry-action branches (cancel, retire, release,
  // top, bottom, edit, mention) all call it: the five POSTing branches return on null — no POST
  // goes out for an entry the list no longer shows, and the next status poll refreshes the view
  // — while the edit and mention branches just skip. file and index ride along for the toasts.
  function entryTarget(arg) {
    const { file, index } = entryRef(arg);
    const title = entryTitleAt(file, index);
    return title === undefined ? null : { file, index, title };
  }
  // The fallback toast the release/top/bottom/edit handlers share: each of their server
  // responses marks a gone or moved target the same way, so the one line of operator-facing
  // wording cannot drift among them.
  const ENTRY_GONE_TOAST = "That entry was removed or moved — refreshed";
  // The backlog drawer rows carry their file as "bugs" or "plans"; three other words derive
  // from it — the singular kind the drawer's POST carries, the display filename the toasts name,
  // and the role that picks a newly eligible entry up. One discriminator, three derived values,
  // so the mapping cannot drift among the cancel/retire/release/top/edit drawers that all spell
  // it out.
  function kindOf(file) { return file === "bugs" ? "bug" : "plan"; }
  function entryFile(file) { return file === "bugs" ? "BUGS.md" : "PLANS.md"; }
  function pickupRole(file) { return file === "bugs" ? "bugfix" : "feature"; }
  // The typed-number guard the interval/instances save arms share: a type=number input
  // reports "" both for a field cleared on purpose (its default) and for text the browser
  // rejected (badInput), and still accepts exponent/hex spellings Number() reads that no one
  // means here — so each arm maps badInput to one message and a disallowed shape to another,
  // then reads the trimmed raw value. Returns undefined after flashing, so the save must
  // stop; the caller turns the empty raw value into its own null (clear-the-override) and
  // Number() otherwise. The two cap fields do not use this — capFieldValue owns their
  // 0-or-more bound and empty→0 policy.
  function typedNumberValue(input, badInputMsg, shapeMsg) {
    if (input.validity && input.validity.badInput) { showFlash("error: " + badInputMsg); return undefined; }
    const raw = input.value.trim();
    if (raw !== "" && !/^\d*\.?\d+$/.test(raw)) { showFlash("error: " + shapeMsg + " (got \"" + raw + "\")"); return undefined; }
    return raw;
  }
  function runAct(act, arg) {
    // Six drawer edits end identically: clear the edit's in-progress flag, reload the role
    // row, and toast the server's message (or a fallback when it sends none). Only the flag to
    // clear and the fallback wording differ, so all six saves read one helper here; the cap
    // save returns value-shaped text and stays inline at its call site.
    const settingDone = (resetEditing, fallback) => (d) => {
      resetEditing();
      loadDrawerRole(arg);
      return d && typeof d.message === "string" ? d.message : fallback;
    };
    if (act === "role") openRole(arg);
    else if (act === "close") closeDrawer();
    else if (act === "view") {
      // The band's "Open Health check" control routes to the Settings view at its Health check
      // card (arg "settings") and asks switchView to scroll #doctorcard into view after it
      // paints; any other view arg scrolls nowhere.
      if (arg === "settings") pendingDoctorScroll = true;
      location.hash = arg;
    }
    else if (act === "budget") openBudgetEditor();
    else if (act === "resume") setTeamPause(false);
    else if (act === "copy") copyText(arg);
    else if (act === "restart")
      postAction("/api/restart", {}, (d) =>
        d && typeof d.message === "string"
          ? d.message
          : "Restart requested — tumwater applies it within one poll");
    else if (act === "reclaim")
      postAction("/api/reclaim", {}, (d) =>
        d && typeof d.message === "string" ? d.message : "Reclaim requested");
    else if (act === "model-check")
      postAction("/api/model-check", {}, (d) =>
        d && typeof d.message === "string"
          ? d.message
          : "model check requested");
    else if (act === "questions" || act === "queued" || act === "backlog") {
      if (activeView !== "team") location.hash = "team";
      if (act === "questions" || act === "queued") setBacklogTab(act);
      else if (act === "backlog" && arg) {
        // The refused banner's action names the entry it points at as file:index; open the
        // card on that file's tab and land on the row, the way a .backloglink click does.
        const { file, index } = entryRef(arg);
        setBacklogTab(file);
        toggleEntry(file, index);
      }
      $("backlogcard").scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (act === "answer") {
      const q = ((lastStatus && lastStatus.questions) || [])[Number(arg)];
      if (q !== undefined) draftForDirector("Answer to the open question “" + splitTitle(q).title + "”: ");
    } else if (act === "answer-record") {
      const q = ((lastStatus && lastStatus.questions) || [])[Number(arg)];
      const area = $("answertext");
      const decision = area ? area.value.trim() : "";
      if (q === undefined) return;
      if (!decision) { showFlash("Write an answer first"); return; }
      postAction("/api/question-answer", { position: Number(arg) + 1, title: q, decision }, (d) => {
        closeDrawer();
        return d && d.status === "answered"
          ? "Answered “" + splitTitle(q).title + "” — moved to ## Answered" + (d.committed === false ? ", but NOT committed to main (QUESTIONS.md is uncommitted in the checkout)" : "")
          : "That question was already answered or moved — refreshed";
      });
    } else if (act === "entry-cancel") {
      const target = entryTarget(arg);
      if (target === null) return;
      const { file, index, title } = target;
      if (!entryCancelArmed(arg, title)) { armEntryCancel(arg, title); return; }
      disarmEntryCancel();
      postAction("/api/backlog-cancel", { kind: kindOf(file), position: index + 1, title }, (d) => {
        closeDrawer();
        return d && d.status === "cancelled"
          ? "Deleted “" + splitTitle(title).title + "” from " + entryFile(file) + " (no record kept)" + uncommittedTail(d) + (d.workingNote ? " — " + d.workingNote : "") + (d.releasedNote ? " — " + d.releasedNote : "")
          : "That entry was already removed or moved — refreshed";
      });
    } else if (act === "entry-retire") {
      const target = entryTarget(arg);
      if (target === null) return;
      const { file, index, title } = target;
      if (!entryRetireArmed(arg, title)) { armEntryRetire(arg, title); return; }
      disarmEntryRetire();
      postAction("/api/backlog-retire", { kind: kindOf(file), position: index + 1, title }, (d) => {
        closeDrawer();
        return d && d.status === "retired"
          ? "Closed “" + splitTitle(title).title + "” without " + (kindOf(file) === "bug" ? "fixing it — kept in " + entryFile(file) + " under Fixed" : "building it — kept in " + entryFile(file) + " under Done") + " as retired" + uncommittedTail(d)
          : "That entry was already removed or moved — refreshed";
      });
    } else if (act === "entry-release") {
      const target = entryTarget(arg);
      if (target === null) return;
      const { file, index, title } = target;
      postAction("/api/backlog-release", { kind: kindOf(file), position: index + 1, title }, (d) => {
        closeDrawer();
        if (d && d.status === "released") {
          return "Cleared the refusal on “" + splitTitle(title).title + "” in " + entryFile(file) + " — " + (d.heldNote || pickupRole(file) + " will try it again") + uncommittedTail(d);
        }
        return d && d.status === "not_refused"
          ? "That entry carries no Refused note — refreshed"
          : ENTRY_GONE_TOAST;
      });
    } else if (act === "entry-top") {
      const target = entryTarget(arg);
      if (target === null) return;
      const { file, index, title } = target;
      postAction("/api/backlog-top", { kind: kindOf(file), position: index + 1, title }, (d) => {
        closeDrawer();
        if (d && d.status === "moved_to_top") {
          return "Moved “" + splitTitle(title).title + "” to the top of " + entryFile(file) + " — " + (d.heldNote || pickupRole(file) + " takes it next") + uncommittedTail(d);
        }
        return d && d.status === "already_first"
          ? "That entry is already first — refreshed"
          : ENTRY_GONE_TOAST;
      });
    } else if (act === "entry-bottom") {
      const target = entryTarget(arg);
      if (target === null) return;
      const { file, index, title } = target;
      postAction("/api/backlog-bottom", { kind: kindOf(file), position: index + 1, title }, (d) => {
        closeDrawer();
        if (d && d.status === "moved_to_bottom") {
          return "Moved “" + splitTitle(title).title + "” to the bottom of " + entryFile(file) + uncommittedTail(d);
        }
        return d && d.status === "already_last"
          ? "That entry is already last — refreshed"
          : ENTRY_GONE_TOAST;
      });
    } else if (act === "entry-edit") {
      const target = entryTarget(arg);
      if (target !== null) startEntryEdit(arg, target.title);
    } else if (act === "entry-edit-discard") {
      stopEntryEdit();
      refreshEntry();
    } else if (act === "entry-edit-save") {
      const { file, index } = entryRef(arg);
      // The title captured when editing began, not the list's current one: a shifted list must
      // reach the server's title check as a mismatch rather than silently retarget the save.
      const title = entryEditing && entryEditing.key === arg ? entryEditing.title : undefined;
      const titleBox = $("entryedittitle");
      const bodyBox = $("entryeditbody");
      const newTitle = titleBox ? titleBox.value.trim() : "";
      if (title === undefined) return;
      if (!newTitle) { showFlash("Write a title first"); return; }
      postAction("/api/backlog-edit", { kind: kindOf(file), position: index + 1, title, newTitle, newBody: bodyBox ? bodyBox.value : "" }, (d) => {
        stopEntryEdit();
        closeDrawer();
        return d && d.status === "edited"
          ? "Edited “" + splitTitle(d.title).title + "” in " + entryFile(file) + (d.heldNote ? " — " + d.heldNote : "") + uncommittedTail(d)
          : d && d.status === "unchanged"
          ? "No change to “" + splitTitle(d.title).title + "” — " + entryFile(file) + " was not written"
          : ENTRY_GONE_TOAST;
      });
    } else if (act === "note-edit") {
      const note = drawerRole && drawerRole.view && typeof drawerRole.view.notes === "string" ? drawerRole.view.notes : "";
      startNoteEdit(arg, note);
    } else if (act === "note-discard") {
      stopNoteEdit();
    } else if (act === "note-save" || act === "note-clear") {
      let text = "";
      if (act === "note-save") {
        const box = $("noteedittext");
        text = box ? box.value : "";
      } else {
        if (!noteClearArmed(arg)) { armNoteClear(arg); return; }
        disarmNoteClear();
      }
      postAction("/api/role-notes", { role: arg, text }, settingDone(() => { noteEdit.close(); }, "Notes updated"));
    } else if (act === "lesson-clear") {
      if (!lessonsClearArmed(arg)) { armLessonsClear(arg); return; }
      disarmLessonsClear();
      postAction("/api/role-lessons", { role: arg }, settingDone(() => {}, "Lessons cleared"));
    } else if (act === "lesson-retire") {
      // The arg is role:id; the first click arms that lesson, the second retires it.
      const cut = arg.indexOf(":");
      if (cut < 0) return;
      if (!lessonRetireArmed(arg)) { armLessonRetire(arg); return; }
      disarmLessonRetire();
      // settingDone reloads by arg, which is role:id here, so the reload is inline with the role.
      const role = arg.slice(0, cut);
      const id = arg.slice(cut + 1);
      postAction("/api/role-lesson-retire", { role, id }, (d) => { loadDrawerRole(role); return d && typeof d.message === "string" ? d.message : id + " retired"; });
    } else if (act === "cap-edit") {
      startCapEdit(arg, drawerRole?.view?.dailyCap?.capUsd ?? 0);
    } else if (act === "cap-discard") {
      stopCapEdit();
    } else if (act === "cap-save") {
      const input = $("capeditinput");
      if (!input) return;
      // The same guard the team budget editor runs, from the operator blob concatenated
      // earlier: one parse, one flash per bad edit.
      const value = capFieldValue(input);
      if (value === undefined) return;
      postAction("/api/role-cap", { role: arg, maxDailyCostUsd: value }, (d) => {
        capEdit.close();
        loadDrawerRole(arg);
        if (d && d.unchanged) return "Daily cap unchanged";
        return value > 0 ? "Daily cap set to " + fmtCap(value) : "Daily cap removed";
      });
    } else if (act === "interval-edit") {
      startIntervalEdit(arg, drawerRole?.view?.minRunIntervalOverride ?? "");
    } else if (act === "interval-discard") {
      stopIntervalEdit();
    } else if (act === "interval-save") {
      const input = $("intervaleditinput");
      if (!input) return;
      // typedNumberValue holds the badInput and plain-decimal shape guards; undefined means
      // one flashed and the save stops. The empty raw value posts null (the server clears the
      // override); "1e2" and "0x10" are rejected as shape, not silently read as a count.
      const typed = typedNumberValue(
        input,
        "the interval must be a number of 0 or more — leave it empty for the team default",
        "the interval must be a plain second count like 300, 0.5, or .5 — no +/-, exponent, or hex notation",
      );
      if (typed === undefined) return;
      const value = typed === "" ? null : Number(typed);
      postAction("/api/role-interval", { role: arg, minRunIntervalSeconds: value }, settingDone(() => { intervalEdit.close(); }, "Min run interval updated"));
    } else if (act === "instances-edit") {
      startInstancesEdit(arg, drawerRole?.view?.instances ?? "");
    } else if (act === "instances-discard") {
      stopInstancesEdit();
    } else if (act === "instances-save") {
      const input = $("instanceseditinput");
      if (!input) return;
      // typedNumberValue holds the badInput and plain-decimal shape guards; undefined means
      // one flashed and the save stops. The empty raw value posts null (the server restores
      // the default count); "2e0" is rejected as shape, not silently read as 2. (A rejected "2.5"
      // is a real number the browser accepts, so it posts and validateConfig's 1–8 integer
      // rule 400s it, flashed through postAction's error path.)
      const typed = typedNumberValue(
        input,
        "the instances must be an integer from 1 to 8 — leave it empty for the default ${DEFAULT_INSTANCES}",
        "the instances must be a plain integer like 2 — no +/-, exponent, or hex notation — leave it empty for the default ${DEFAULT_INSTANCES}",
      );
      if (typed === undefined) return;
      const value = typed === "" ? null : Number(typed);
      postAction("/api/role-instances", { role: arg, instances: value }, settingDone(() => { instancesEdit.close(); }, "Instances updated"));
    } else if (act === "instructions-edit") {
      startInstructionsEdit(arg, drawerRole?.view?.instructions ?? "");
    } else if (act === "instructions-discard") {
      stopInstructionsEdit();
    } else if (act === "instructions-save") {
      const box = $("instructionsedittext");
      const text = box ? box.value : "";
      postAction("/api/role-instructions", { role: arg, text }, settingDone(() => { instructionsEdit.close(); }, "Instructions updated"));
    } else if (act === "quiet-edit") {
      startQuietEdit(arg, drawerRole?.view?.quietHours?.find((w) => w && w.scope === "role")?.window ?? "");
    } else if (act === "quiet-discard") {
      stopQuietEdit();
    } else if (act === "quiet-save") {
      const input = $("quieteditinput");
      const window = input ? input.value : "";
      // A text input has no badInput guard; an empty value reaches the server's clear branch,
      // and a malformed window is refused by checkQuietHours, flashed through postAction's
      // error path.
      postAction("/api/role-quiet-hours", { role: arg, window }, settingDone(() => { quietEdit.close(); }, "Quiet hours updated"));
    } else if (act === "model-edit") {
      startModelEdit(arg, { provider: drawerRole?.view?.providerOverride ?? "", model: drawerRole?.view?.modelOverride ?? "", thinking: drawerRole?.view?.thinkingOverride ?? "", backend: drawerRole?.view?.backendOverride ?? "" });
    } else if (act === "model-discard") {
      stopModelEdit();
    } else if (act === "model-save") {
      // Every field is a text input, so no badInput guard; an empty value reaches the
      // server's clear branch for that field. All four are sent (each trimmed) — the server
      // ignores whatever it does not recognize and requires at least one present.
      const providerBox = $("modeleditprovider");
      const modelBox = $("modeleditmodel");
      const thinkingBox = $("modeleditthinking");
      const backendBox = $("modeleditbackend");
      const provider = providerBox ? providerBox.value.trim() : "";
      const model = modelBox ? modelBox.value.trim() : "";
      const thinking = thinkingBox ? thinkingBox.value.trim() : "";
      const backend = backendBox ? backendBox.value.trim() : "";
      postAction("/api/role-model", { role: arg, provider, model, thinking, backend }, settingDone(() => { modelEdit.close(); }, "Model overrides updated"));
    } else if (act === "mention") {
      const target = entryTarget(arg);
      if (target !== null) draftForDirector("About “" + splitTitle(target.title).title + "”: ");
    }
  }
  // run-act:end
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
