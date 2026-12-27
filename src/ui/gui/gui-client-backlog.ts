import { DIRECTOR_PROMPT_MAX_CHARS } from "../../inbox/inbox-submit.js";

/** The dashboard's backlog card, browser-side: the questions/plans/bugs/queued tabs with
 * their text Search box, the Queued tab's in-place prompt editor, and the New plan / File a
 * bug forms. renderBacklog repaints it from each /api/status poll (renderTeam in
 * gui-client-team.ts calls it). Split out of gui-client-team.ts; spliced into gui-client.ts's
 * script right after it, reaching its helpers ($, esc, recall, store, getJson, postJson,
 * paintPanel, showFlash, clickClosest) and lastStatus through that concatenation. */
export const GUI_CLIENT_BACKLOG_JS = String.raw`
  // ---- backlog: questions, plans, bugs, and queued prompts ----
  let backlogTab = recall("backlog") || "";
  let backlogGrep = recall("backlog-grep") || "";
  let backlogReady = recall("backlog-ready") === "1";
  let backlogHeld = recall("backlog-held") === "1";
  let backlogBodyHits = null;
  let backlogRole = recall("backlog-role") || "";
  // backlog:start
  const INBOX_PROMPT_MAX = ${DIRECTOR_PROMPT_MAX_CHARS};
  // The Queued tab's in-place editor state, beside the tab choice its rows paint from:
  // backlogStatus is the last payload renderBacklog saw, queuedEdit is the open editor
  // ({ role, file, text } or null), and queuedEditPainted marks that its textarea is on
  // screen so the standing 1s poll cannot repaint over what the operator is typing.
  let backlogStatus = null;
  let backlogMatchAt = 0;
  let queuedEdit = null;
  let queuedEditPainted = false;
  // The base roles the Inbox Role picker last painted its options from, so the 1s poll
  // rewrites them only when the roster changes (paintPanel's rule for a panel's markup).
  let backlogRoleOptions = null;
  // The Plans/Bugs tabs' New form: { kind: "plan" | "bug" } or null, with the same painted
  // guard so a poll does not repaint over the typed title.
  let backlogNew = null;
  let backlogNewPainted = false;
  // Names of the blocked series whose parts the Plans tab currently shows.
  let openSeries = new Set();
  function setBacklogTab(tab) {
    backlogTab = tab;
    store("backlog", tab);
    queuedEdit = null;
    queuedEditPainted = false;
    backlogNew = null;
    backlogNewPainted = false;
    if (lastStatus) renderBacklog(lastStatus);
  }
  // The Search box's text: trimmed, remembered, and the last payload repainted through it.
  function setBacklogRole(role) {
    backlogRole = String(role || "").trim();
    store("backlog-role", backlogRole);
    if (backlogStatus) renderBacklog(backlogStatus);
  }
  function setBacklogGrep(text) {
    backlogGrep = text.trim();
    store("backlog-grep", backlogGrep);
    if (backlogStatus) renderBacklog(backlogStatus);
    fetchBacklogMatch();
  }
  // The Ready only toggle: remembered like the Search text, and the last payload repainted
  // through it so the Plans/Bugs tabs drop their Blocked section at once. It and the Held only
  // toggle are mutually exclusive — turning one on clears the other — and the cleared one is
  // un-remembered so it does not survive a reload.
  function setBacklogReady(on) {
    backlogReady = on;
    if (on && backlogHeld) backlogHeld = false;
    store("backlog-ready", on ? "1" : "");
    if (on) store("backlog-held", "");
    if (backlogStatus) renderBacklog(backlogStatus);
  }
  // The Held only toggle: the inverse of Ready only, the browser side of tumwater backlog
  // --held. It shows only the rows a hold keeps from being
  // picked, remembered like the Search text; turning it on clears the Ready only toggle the
  // same way (and forgets its stored value).
  function setBacklogHeld(on) {
    backlogHeld = on;
    if (on && backlogReady) backlogReady = false;
    store("backlog-held", on ? "1" : "");
    if (on) store("backlog-ready", "");
    if (backlogStatus) renderBacklog(backlogStatus);
  }
  // The server's body matches for the current Search text: { needle, plans: [index…], … } from
  // /api/backlog-match. A stale answer (the box changed meanwhile) is dropped, and a failed
  // fetch leaves the shown-text matching in place.
  async function fetchBacklogMatch() {
    if (!backlogGrep) { backlogBodyHits = null; return; }
    const needle = backlogGrep;
    backlogMatchAt = Date.now();
    try {
      const d = await getJson("/api/backlog-match?grep=" + encodeURIComponent(needle));
      if (backlogGrep !== needle) return;
      backlogBodyHits = { needle, ...d };
      if (backlogStatus) renderBacklog(backlogStatus);
    } catch (e) { /* keep shown-text matching */ }
  }
  function beginBacklogNew(kind) {
    backlogNew = { kind };
    backlogNewPainted = false;
    renderBacklog(backlogStatus);
  }
  function toggleBacklogSeries(name) {
    if (openSeries.has(name)) openSeries.delete(name); else openSeries.add(name);
    renderBacklog(backlogStatus);
  }
  function endBacklogNew() {
    backlogNew = null;
    backlogNewPainted = false;
    renderBacklog(backlogStatus);
  }
  function beginQueuedEdit(role, file, text) {
    backlogTab = "queued";
    queuedEdit = { role, file, text };
    queuedEditPainted = false;
    renderBacklog(backlogStatus);
  }
  function endQueuedEdit() {
    queuedEdit = null;
    queuedEditPainted = false;
    renderBacklog(backlogStatus);
  }
  const BACKLOG = [
    ["questions", "Questions", "question", "indigo", "No open questions", "Roles post here when they need a decision from you."],
    ["plans", "Plans", "plan", "blue", "Nothing planned", "The plan role files features in PLANS.md."],
    ["bugs", "Bugs", "bug", "red", "No open bugs", "Bugs filed in BUGS.md show up here."],
    ["queued", "Inbox", "chat", "gray", "Inbox empty", "Messages you send wait here until their role's next run."], // vocabulary-ok: internal tab key
  ];
  function renderBacklog(d) {
    backlogStatus = d;
    if (backlogGrep && Date.now() - backlogMatchAt > 5000) fetchBacklogMatch();
    if (queuedEdit && queuedEditPainted) return; // an open editor owns the panel until Save or Cancel
    if (backlogNew && backlogNewPainted) return; // likewise the New form
    const items = { questions: d.questions || [], plans: d.plans || [], bugs: d.bugs || [], queued: queuedPrompts(d) };
    if (!items[backlogTab]) backlogTab = items.questions.length ? "questions" : "plans";
    paintPanel("backlogtabs", BACKLOG.map(([k, label]) => "<button type='button' role='tab' data-tab='" + k + "' aria-selected='" + (k === backlogTab) + "'" +
      (k === backlogTab ? " class='active'" : "") + ">" + label + "<span class='badge" + (k === "questions" && items.questions.length ? " t-indigo" : "") + "'>" +
      items[k].length + "</span></button>").join(""));
    const [key, , ic, tone, emptyTitle, emptyText] = BACKLOG.find((s) => s[0] === backlogTab);
    const list = items[key];
    // Ready only keeps the pickable open plans/bugs (skipping the held/Blocked section); the
    // toggle is hidden on the Questions and Inbox tabs, where an open row is never held.
    const readyOnly = backlogReady && (key === "plans" || key === "bugs");
    const heldOnly = backlogHeld && (key === "plans" || key === "bugs");
    // Hide both toggles (input and their visible labels) off the Plans/Bugs tabs, where an
    // open row is never held, so their text does not stay on screen and remain clickable on
    // the Questions/Inbox tabs.
    const readyTabs = key === "plans" || key === "bugs";
    $("backlogreadywrap").hidden = !readyTabs;
    $("backlogready").checked = backlogReady;
    $("backlogheldwrap").hidden = !readyTabs;
    $("backlogheld").checked = backlogHeld;
    const roleTabs = key === "queued" || key === "questions";
    $("backlogrolewrap").hidden = !roleTabs;
    // Search narrows rows by the text each one shows, or by a body match from /api/backlog-match;
    // indexes stay the payload's own. Inbox rows also match their full text there (the queued key).
    const needle = backlogGrep.toLowerCase();
    const hit = (text, file, i) => !needle || String(text).toLowerCase().includes(needle) ||
      (!!file && !!backlogBodyHits && backlogBodyHits.needle === backlogGrep && (backlogBodyHits[file] || []).includes(i));
    const queuedHit = (q) => !!backlogBodyHits && backlogBodyHits.needle === backlogGrep &&
      (backlogBodyHits.queued || []).some((m) => m.role === q.role && m.file === q.file);
    // The Role picker: one option per present base role, in list order, labeled by roleLabel
    // and valued by the base id — feature-2 shares the Feature option with feature. The
    // remembered selection is kept even when its queue emptied, and falls back to All roles
    // on the next poll instead of leaving a hidden empty filter; the stored value is not
    // cleared, so another poll that queues for it again restores the filter.
    const presentBases = [];
    if (key === "queued") {
      for (const q of list) { const base = baseRole(q.role); if (!presentBases.includes(base)) presentBases.push(base); }
    } else if (key === "questions") {
      const roles = d.questionRoles || [];
      const answeredRoles = d.answeredQuestionRoles || [];
      for (const asker of roles) { const base = asker && baseRole(asker); if (base && !presentBases.includes(base)) presentBases.push(base); }
      for (const asker of answeredRoles) { const base = asker && baseRole(asker); if (base && !presentBases.includes(base)) presentBases.push(base); }
    }
    const activeRole = (key === "queued" || key === "questions") && backlogRole && presentBases.includes(backlogRole) ? backlogRole : "";
    if (roleTabs) {
      // Paint the options only when the present bases change, and the value only when it
      // differs: an unconditional rewrite every poll would close an open dropdown and reset
      // the choice the operator is still making, the same rule syncRolePicker follows.
      const roleSelect = $("backlogrole");
      const basesKey = presentBases.join(",");
      if (basesKey !== backlogRoleOptions) {
        backlogRoleOptions = basesKey;
        roleSelect.innerHTML = "<option value=\"\">All roles</option>" +
          presentBases.map((b) => "<option value='" + esc(b) + "'>" + esc(roleLabel(b)) + "</option>").join("");
      }
      if (roleSelect.value !== activeRole) roleSelect.value = activeRole;
    }
    let shown = 0;
    let html;
    // Held only inverts even an empty tab: with no held entry it paints the held empty state
    // rather than the plain one, matching the documented promise.
    if (!list.length) html = "<div class='empty'><strong>" +
      esc(heldOnly ? "No held " + (key === "plans" ? "plans" : "bugs") : emptyTitle) + "</strong>" +
      esc(heldOnly ? "No entry is held." : emptyText) + "</div>";
    else if (key === "queued") {
      // Each role's queue head carries no Move to top (a no-op there); every later row of
      // that role does. The rows arrive grouped by role — director first, then each role in
      // id order — so a Set of roles already painted marks each group's first row.
      const paintedFirst = new Set();
      // Each role's last queued row carries no Move to back (a no-op there). The list is
      // in queue order, so the last row seen per role is that role's last message.
      const lastOfRole = new Map();
      for (const q of list) lastOfRole.set(q.role, q.file);
      html = list.map((q) => {
        const addr = "data-file='" + esc(q.file) + "' data-role='" + esc(q.role) + "'";
        // The row's control buttons all address the prompt the same way (queue file and role,
        // in addr) and differ only by action and label — one helper so they cannot drift apart.
        const qbtn = (action, label) =>
          "<button type='button' class='btn btn-sm rowaction' data-action='" + action + "' " + addr + ">" + label + "</button>";
        // Mark this role's group head before the edit-row early return, so an edited head row
        // still leaves the Move to top button on that role's later rows.
        const alreadyFirst = paintedFirst.has(q.role);
        paintedFirst.add(q.role);
        // The open editor keeps its precedence and paints even when the role filter would
        // hide its row.
        if (queuedEdit && q.file === queuedEdit.file && q.role === queuedEdit.role) {
          queuedEditPainted = true;
          shown++; // the open editor always shows, so a search never replaces it with "Nothing matches"
          return "<div class='list-item'><span class='li-icon'>" + icon("chat") + "</span>" +
            "<textarea id='queuedit' class='queuedit'>" + esc(queuedEdit.text) + "</textarea>" +
            qbtn("prompteditsave", "Save") +
            qbtn("prompteditcancel", "Cancel") + "</div>";
        }
        // The role filter drops a row of another base role after the full-queue bookkeeping
        // (Move to top / Move to back stay whole-queue) and before the search test.
        if (activeRole && baseRole(q.role) !== activeRole) return "";
        if (!hit(q.preview + " " + q.role) && !queuedHit(q)) return "";
        shown++;
        const topBtn = alreadyFirst ? qbtn("prompttop", "Move to top") : "";
        const viewBtn = qbtn("promptview", "View");
        const bottomBtn = lastOfRole.get(q.role) !== q.file ? qbtn("promptbottom", "Move to back") : "";
        return "<div class='list-item'><span class='li-icon'>" + icon("chat") + "</span><div class='li-main'><span class='li-title'>" + esc(q.preview) +
          "</span><span class='li-meta'>" + esc((q.role === "director" ? "for the director" : "for the " + roleLabel(q.role) + " role") +
            (q.notBeforeMs && q.notBeforeMs > Date.now() ? " · delivers in " + humanSeconds(Math.round((q.notBeforeMs - Date.now()) / 1000))
              : (q.queuedAtMs ? " · queued " + fmtAgo(q.queuedAtMs) : "")) +
            (typeof q.chars === "number" && Number.isFinite(q.chars) ? " · " + q.chars + " of " + INBOX_PROMPT_MAX + " chars" : "")) + "</span></div>" +
          topBtn +
          bottomBtn +
          viewBtn +
          qbtn("promptcancel", "Cancel") +
          qbtn("promptedit", "Edit") + "</div>";
      }).join("");
    } else {
      const open = openEntryKey();
      // The eligibility holds beside the title, from the payload's parallel arrays (indexed by
      // the same tab position the click sends): empty for eligible rows so their markup is
      // unchanged, and the Questions tab carries no holds.
      const holds = key === "plans" ? (d.planHolds || []) : key === "bugs" ? (d.bugHolds || []) : [];
      const ages = key === "plans" ? (d.planAges || []) : key === "bugs" ? (d.bugAges || []) : key === "questions" ? (d.questionAges || []) : [];
      // Blocked entries (a hold of any kind) paint after the pickable ones under one divider;
      // each row keeps its original data-index so the drawer and Answer still address it.
      const blocked = key === "plans" ? (d.planBlocked || []) : key === "bugs" ? (d.bugBlocked || []) : [];
      const rows = list.map((title, i) => {
        const t = splitTitle(title);
        const mark = holds[i] || "";
        if (key === "questions" && activeRole) {
          const asker = (d.questionRoles || [])[i];
          if (!asker || baseRole(asker) !== activeRole) return "";
        }
        if (!hit(t.title + " " + t.meta + " " + mark, key, i)) return "";
        // Count only the rows this view paints: the plain list paints every rendered row, Ready
        // only the eligible (un-blocked) rows, and Held only the blocked ones — so a search that
        // matches only the rows the view drops still falls through to "Nothing matches this
        // search" instead of a blank list.
        if (heldOnly ? blocked[i] : !readyOnly || !blocked[i]) shown++;
        return "<div class='list-item t-" + tone + (open === key + ":" + i ? " active" : "") + "'><span class='li-icon'>" + icon(ic) + "</span>" +
          "<button type='button' class='li-open backloglink' data-file='" + key + "' data-index='" + i + "'><span class='li-title'>" + esc(t.title) + "</span>" +
          (t.meta ? "<span class='li-meta'>" + esc(t.meta) + "</span>" : "") +
          (mark ? "<span class='li-meta'>" + esc(mark.trim()) + "</span>" : "") +
          (ages[i] ? "<span class='li-meta'>" + esc(ages[i]) + "</span>" : "") + "</button>" +
          (key === "questions" ? "<button type='button' class='btn btn-sm backloglink' data-file='questions' data-index='" + i + "'>Answer</button>" : "") + "</div>";
      });
      const ready = rows.filter((r, i) => r && !blocked[i]);
      const series = key === "plans" ? (d.planSeries || []) : [];
      let heldCount = 0;
      const held = [];
      const seen = new Set();
      rows.forEach((r, i) => {
        if (!blocked[i] || !r) return;
        heldCount++;
        const s = series[i];
        if (!s || needle) { held.push(r); return; }
        if (seen.has(s.name)) return;
        seen.add(s.name);
        held.push("<div class='list-item list-series'><button type='button' class='li-open' data-action='seriestoggle' data-series='" + esc(s.name) + "'><span class='li-title'>" + esc(s.label) + "</span><span class='li-meta'>blocked: each waits on an earlier part</span></button></div>");
        if (openSeries.has(s.name)) rows.forEach((r2, j) => { if (blocked[j] && series[j] && series[j].name === s.name) held.push(r2); });
      });
      // Ready only paints the eligible rows and drops the held section; Held only inverts that,
      // painting the held section (and its rows) and dropping the eligible rows.
      html = (heldOnly ? "" : ready.join(""))
        + (readyOnly ? "" : heldCount ? "<div class='list-item list-divider'><span class='li-meta'>Blocked (" + heldCount + ")</span></div>" + held.join("") : "")
        + (heldOnly && !heldCount ? "<div class='empty'><strong>No held " + (key === "plans" ? "plans" : "bugs") + "</strong>No entry is held.</div>" : "");
    }
    const answered = (key === "questions" ? (d.answeredQuestions || []) : []).map((a, i) => ({ a, i }))
      .filter((x) => {
        if (activeRole) {
          const asker = (d.answeredQuestionRoles || [])[x.i];
          if (!asker || baseRole(asker) !== activeRole) return false;
        }
        return hit(x.a.title + " " + (x.a.decision || ""), "answered", x.i);
      });
    // The answered/finished rows paint outside the held list, so only Held only suppresses them
    // (and their shown contribution); they are untouched on every other tab/view.
    if (!heldOnly) shown += answered.length;
    if (answered.length && !heldOnly) {
      html += "<div class='list-item list-divider'><span class='li-meta'>Answered recently</span></div>" + answered.map(({ a, i }) =>
        "<div class='list-item t-gray" + (openEntryKey() === "answered:" + i ? " active" : "") + "'><span class='li-icon'>" + icon("check") + "</span><button type='button' class='li-open backloglink' data-file='answered' data-index='" + i + "'><span class='li-title'>" + esc(a.title) + "</span>" +
        (a.decision ? "<span class='li-meta'>" + esc(a.decision) + "</span>" : "") + "</button></div>").join("");
    }
    const finished = (key === "plans" ? (d.donePlans || []) : key === "bugs" ? (d.fixedBugs || []) : []).map((f, i) => ({ f, i })).filter((x) => hit(x.f.title, key === "plans" ? "done" : "fixed", x.i));
    if (!heldOnly) shown += finished.length;
    if (finished.length && !heldOnly) {
      html += "<div class='list-item list-divider'><span class='li-meta'>" + (key === "plans" ? "Done recently" : "Fixed recently") + "</span></div>" + finished.map(({ f, i }) => {
        const doneFile = key === "plans" ? "done" : "fixed";
        return "<div class='list-item t-gray" + (openEntryKey() === doneFile + ":" + i ? " active" : "") + "'><span class='li-icon'>" + icon("check") + "</span>" +
          "<button type='button' class='li-open backloglink' data-file='" + doneFile + "' data-index='" + i + "'><span class='li-title'>" + esc(f.title) + "</span>" +
          (f.completedOn ? "<span class='li-meta'>" + esc((key === "plans" ? "done " : "fixed ") + f.completedOn) + "</span>" : "") + "</button></div>";
      }).join("");
    }
    const roleActive = (key === "queued" || key === "questions") && !!activeRole;
    if ((needle || roleActive) && list.length && !shown) html = "<div class='empty'><strong>" +
      (roleActive ? "Nothing matches this search and role" : "Nothing matches this search") +
      "</strong>" +
      (roleActive ? "Clear the search box or pick All roles to see every entry." : "Clear the search box to see every entry.") +
      "</div>";
    if (key === "plans" || key === "bugs") {
      const kind = key === "plans" ? "plan" : "bug";
      if (backlogNew && backlogNew.kind === kind) {
        backlogNewPainted = true;
        html = "<div class='list-item'><input id='backlognew' type='text' placeholder='" + (kind === "plan" ? "Plan title" : "Bug symptom") + "'>" +
          "<textarea id='backlognewbody' rows='6' placeholder='Details (optional, markdown)'></textarea>" +
          "<button type='button' class='btn btn-sm rowaction' data-action='backlognewsave' data-kind='" + kind + "'>Save</button>" +
          "<button type='button' class='btn btn-sm rowaction' data-action='backlognewcancel'>Cancel</button></div>" + html;
      } else {
        html = "<div class='list-item'><button type='button' class='btn btn-sm' data-action='backlognew' data-kind='" + kind + "'>" +
          (kind === "plan" ? "New plan" : "File a bug") + "</button></div>" + html;
      }
    }
    paintPanel("backlog", html);
  }
  // backlog:end
  $("backlogtabs").addEventListener("click", (ev) => {
    const b = clickClosest(ev, "button[data-tab]");
    if (b) setBacklogTab(b.dataset.tab);
  });
  // Like #feedgrep, the box is static markup set once at load: the 1s poll repaints only the rows,
  // never the box, so it cannot overwrite what the operator is typing. The Ready only checkbox is
  // bound the same way beside it.
  $("backloggrep").value = backlogGrep;
  $("backloggrep").addEventListener("input", (ev) => setBacklogGrep(ev.target.value));
  $("backlogrole").value = backlogRole;
  $("backlogrole").addEventListener("change", (ev) => setBacklogRole(ev.target.value));
  $("backlogready").checked = backlogReady;
  $("backlogready").addEventListener("change", (ev) => setBacklogReady(ev.target.checked));
  $("backlogheld").checked = backlogHeld;
  $("backlogheld").addEventListener("change", (ev) => setBacklogHeld(ev.target.checked));
  // The gone-case line every prompt-row action's reply shares: the prompt left the inbox
  // between listing and click, and the line names whoever took it — the director when the
  // row's dataset carries no role. One builder so the five arms' wording cannot drift.
  function promptGoneLine(el) {
    return "No longer in the inbox — " + (el.dataset.role ? roleLabel(el.dataset.role) : "the director") + " already took it";
  }
  // A filed entry whose wake tail failed after the commit landed: the flash keeps the Filed
  // line and appends the failure plus the tumwater wake step, never replacing the success.
  function wakeFailedTail(d, role) {
    return d.wakeError
      ? ", but the wake request failed (" + d.wakeError + ") — run 'tumwater wake " + role + "' if it must run sooner"
      : "";
  }
  $("backlog").addEventListener("click", async (ev) => {
    const ser = clickClosest(ev, "button[data-action='seriestoggle']");
    if (ser) { toggleBacklogSeries(ser.dataset.series); return; }
    const fresh = clickClosest(ev, "button[data-action='backlognew']");
    if (fresh) { beginBacklogNew(fresh.dataset.kind); return; }
    if (clickClosest(ev, "button[data-action='backlognewcancel']")) { endBacklogNew(); return; }
    const freshSave = clickClosest(ev, "button[data-action='backlognewsave']");
    if (freshSave) {
      const input = $("backlognew");
      const title = input ? input.value.trim() : "";
      if (!title) return;
      const bodyBox = $("backlognewbody");
      await postAction("/api/backlog-file", { kind: freshSave.dataset.kind, title, body: bodyBox ? bodyBox.value : "" }, (d) =>
        "Filed: " + d.title + uncommittedTail(d) + wakeFailedTail(d, freshSave.dataset.kind === "plan" ? "feature" : "bugfix"));
      endBacklogNew();
      return;
    }
    const bottom = clickClosest(ev, "button.rowaction[data-action='promptbottom']");
    if (bottom) {
      await postAction("/api/prompt-bottom", { role: bottom.dataset.role, file: bottom.dataset.file }, (d) =>
        d && d.status === "bottomed"
          ? "Moved to the back: " + (d.preview || "")
          : d && d.status === "already_last"
            ? "Already last"
            : promptGoneLine(bottom));
      return;
    }
    const top = clickClosest(ev, "button.rowaction[data-action='prompttop']");
    if (top) {
      await postAction("/api/prompt-top", { role: top.dataset.role, file: top.dataset.file }, (d) =>
        d && d.status === "topped"
          ? "Moved to the front: " + (d.preview || "")
          : d && d.status === "already_first"
            ? "Already first"
            : promptGoneLine(top));
      return;
    }
    const cancel = clickClosest(ev, "button.rowaction[data-action='promptcancel']");
    if (cancel) {
      await postAction("/api/prompt-cancel", { role: cancel.dataset.role, file: cancel.dataset.file }, (d) =>
        d && d.status === "cancelled"
          ? "Cancelled: " + (d.preview || "")
          : promptGoneLine(cancel));
      return;
    }
    const view = clickClosest(ev, "button.rowaction[data-action='promptview']");
    if (view) { openPrompt(view.dataset.role, view.dataset.file); return; }
    const edit = clickClosest(ev, "button.rowaction[data-action='promptedit']");
    if (edit) {
      try {
        const d = await getJson("/api/prompt-text?role=" + encodeURIComponent(edit.dataset.role) + "&file=" + encodeURIComponent(edit.dataset.file));
        if (d && d.status === "gone") {
          showFlash(promptGoneLine(edit));
          refresh();
        } else {
          beginQueuedEdit(edit.dataset.role, edit.dataset.file, (d && d.text) || "");
        }
      } catch (err) {
        flashError(err);
      }
      return;
    }
    const save = clickClosest(ev, "button.rowaction[data-action='prompteditsave']");
    if (save) {
      const area = $("queuedit");
      const text = area ? area.value.trim() : "";
      if (!text) { showFlash("error: prompt text is empty"); return; }
      await postAction("/api/prompt-edit", { role: save.dataset.role, file: save.dataset.file, text }, (d) =>
        d && d.status === "edited"
          ? "Edited: " + (d.newText || "")
          : promptGoneLine(save));
      endQueuedEdit();
      return;
    }
    const editCancel = clickClosest(ev, "button.rowaction[data-action='prompteditcancel']");
    if (editCancel) {
      endQueuedEdit();
      return;
    }
    const entry = clickClosest(ev, ".backloglink");
    if (entry) toggleEntry(entry.dataset.file, Number(entry.dataset.index));
  });
`;
