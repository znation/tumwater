import { DEFAULT_INSTANCES } from "../../roles/runner-ids.js";

/** The dashboard's global action dispatcher: the `// run-act:start` … `// run-act:end` region
 * split out of gui-client-boot.ts, where it is the one branch-per-data-act `runAct` the whole
 * page routes through (drawer edits, backlog entry actions, question answering, the tile and
 * alert buttons), plus the entry-target parsing helpers its branches share (`entryRef`,
 * `entryTitleAt`, `entryTarget`, `kindOf`/`entryFile`/`pickupRole`, `postEntryAction`,
 * `typedNumberValue`) and the `ENTRY_GONE_TOAST` wording. Spliced into gui-client.ts's script
 * before gui-client-boot.ts's listeners call it, reaching the shared state and the render
 * helpers of every other section through that concatenation; `DEFAULT_INSTANCES` is interpolated
 * into the instances save-guard messages from src/roles/runner-ids.ts (browser code cannot
 * import it — the gui-client-labels.ts INSTANCE_ID_SOURCE precedent). */
export const GUI_CLIENT_RUN_ACT_JS = String.raw`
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
  // The fallback toast the six entry-action POST branches share (cancel, retire, release,
  // top, bottom, edit): each of their server responses marks a gone or moved target the
  // same way, so the one line of operator-facing wording cannot drift among them.
  const ENTRY_GONE_TOAST = "That entry was removed or moved — refreshed";
  // The backlog drawer rows carry their file as "bugs" or "plans"; three other words derive
  // from it — the singular kind the drawer's POST carries, the display filename the toasts name,
  // and the role that picks a newly eligible entry up. One discriminator, three derived values,
  // so the mapping cannot drift among the cancel/retire/release/top/edit drawers that all spell
  // it out.
  function kindOf(file) { return file === "bugs" ? "bug" : "plan"; }
  function entryFile(file) { return file === "bugs" ? "BUGS.md" : "PLANS.md"; }
  function pickupRole(file) { return file === "bugs" ? "bugfix" : "feature"; }
  // The five entry-action POSTs (cancel, retire, release, top, bottom) all post the same body:
  // the target's file as its singular kind, its 0-based row as the server's 1-based position,
  // and its title for the server's title check — the shape checkedEntryPositionAndTitle on the
  // server pins. One helper owns that body, so the +1 conversion and the field names cannot
  // drift among the branches. The caller resolves the target first (entryTarget), which cancel
  // and retire need anyway for their arm check's title. entry-edit-save posts a superset of the
  // body (newTitle, newBody) off the deliberately current-list title, so it stays inline.
  function postEntryAction(api, target, done) {
    postAction(api, { kind: kindOf(target.file), position: target.index + 1, title: target.title }, done);
  }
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
    // Seven drawer edits end identically: clear the edit's in-progress flag, reload the role
    // row, and toast the server's message (or a fallback when it sends none). Only the flag to
    // clear and the fallback wording differ, so all seven read one helper here; the cap
    // save returns value-shaped text and stays inline at its call site.
    const settingDone = (resetEditing, fallback) => (d) => {
      resetEditing();
      loadDrawerRole(arg);
      return serverMessage(d) ?? fallback;
    };
    if (act === "role") { openRole(arg); return; }
    if (act === "close") { closeDrawer(); return; }
    if (act === "view") {
      // The band's "Open Health check" control routes to the Settings view at its Health check
      // card (arg "settings") and asks switchView to scroll #doctorcard into view after it
      // paints; any other view arg scrolls nowhere.
      if (arg === "settings") pendingDoctorScroll = true;
      location.hash = arg;
      return;
    }
    if (act === "budget") { openBudgetEditor(); return; }
    if (act === "resume") { setTeamPause(false); return; }
    if (act === "copy") { copyText(arg); return; }
    if (act === "restart") {
      postAction("/api/restart", {}, (d) =>
        serverMessage(d) ?? "Restart requested — tumwater applies it within one poll");
      return;
    }
    if (act === "reclaim") {
      postAction("/api/reclaim", {}, (d) =>
        serverMessage(d) ?? "Reclaim requested");
      return;
    }
    if (act === "model-check") {
      postAction("/api/model-check", {}, (d) =>
        serverMessage(d) ?? "model check requested");
      return;
    }
    if (act === "questions" || act === "queued" || act === "backlog") {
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
      return;
    }
    if (act === "answer") {
      const q = ((lastStatus && lastStatus.questions) || [])[Number(arg)];
      if (q !== undefined) draftForDirector("Answer to the open question “" + splitTitle(q).title + "”: ");
      return;
    }
    if (act === "answer-record") {
      const q = ((lastStatus && lastStatus.questions) || [])[Number(arg)];
      const area = $("answertext");
      const decision = area ? area.value.trim() : "";
      if (q === undefined) return;
      if (!decision) { showFlash("Write an answer first"); return; }
      postAction("/api/question-answer", { position: Number(arg) + 1, title: q, decision }, (d) => {
        closeDrawer();
        return d && d.status === "answered"
          ? (d.committed === false
              ? "The answer to “" + splitTitle(q).title + "” was rolled back — the commit failed and the answer is gone, redo it; the question is still open"
              : "Answered “" + splitTitle(q).title + "” — moved to ## Answered" + (typeof d.wakeError === "string" ? " — the wake request failed: " + d.wakeError : ""))
          : "That question was already answered or moved — refreshed";
      });
      return;
    }
    if (act === "entry-cancel") {
      const target = entryTarget(arg);
      if (target === null) return;
      const { file, title } = target;
      if (!entryCancelArmed(arg, title)) { armEntryCancel(arg, title); return; }
      disarmEntryCancel();
      postEntryAction("/api/backlog-cancel", target, (d) => {
        closeDrawer();
        return d && d.status === "cancelled"
          ? "Deleted “" + splitTitle(title).title + "” from " + entryFile(file) + " (no record kept)" + uncommittedTail(d) + (d.workingNote ? " — " + d.workingNote : "") + (d.releasedNote ? " — " + d.releasedNote : "")
          : ENTRY_GONE_TOAST;
      });
      return;
    }
    if (act === "entry-retire") {
      const target = entryTarget(arg);
      if (target === null) return;
      const { file, title } = target;
      if (!entryRetireArmed(arg, title)) { armEntryRetire(arg, title); return; }
      disarmEntryRetire();
      postEntryAction("/api/backlog-retire", target, (d) => {
        closeDrawer();
        return d && d.status === "retired"
          ? "Closed “" + splitTitle(title).title + "” without " + (kindOf(file) === "bug" ? "fixing it — kept in " + entryFile(file) + " under Fixed" : "building it — kept in " + entryFile(file) + " under Done") + " as retired" + uncommittedTail(d)
          : ENTRY_GONE_TOAST;
      });
      return;
    }
    if (act === "entry-release") {
      const target = entryTarget(arg);
      if (target === null) return;
      const { file, title } = target;
      postEntryAction("/api/backlog-release", target, (d) => {
        closeDrawer();
        if (d && d.status === "released") {
          // The served lifted field names the note kind the release removed; an absent lifted
          // (the boot pins' stand-in answers carry none) keeps the refusal sentence as default.
          return d.lifted === "needs-review"
            ? "Cleared the Needs-review hold on “" + splitTitle(title).title + "” in " + entryFile(file) + " — " + (d.heldNote || pickupRole(file) + " will take it again") + uncommittedTail(d)
            : "Cleared the refusal on “" + splitTitle(title).title + "” in " + entryFile(file) + " — " + (d.heldNote || pickupRole(file) + " will try it again") + uncommittedTail(d);
        }
        return d && d.status === "not_refused"
          ? "That entry carries no Refused or Needs-review note — refreshed"
          : ENTRY_GONE_TOAST;
      });
      return;
    }
    if (act === "entry-top") {
      const target = entryTarget(arg);
      if (target === null) return;
      const { file, title } = target;
      postEntryAction("/api/backlog-top", target, (d) => {
        closeDrawer();
        if (d && d.status === "moved_to_top") {
          return "Moved “" + splitTitle(title).title + "” to the top of " + entryFile(file) + " — " + (d.heldNote || pickupRole(file) + " takes it next") + uncommittedTail(d);
        }
        return d && d.status === "already_first"
          ? "That entry is already first — refreshed"
          : ENTRY_GONE_TOAST;
      });
      return;
    }
    if (act === "entry-bottom") {
      const target = entryTarget(arg);
      if (target === null) return;
      const { file, title } = target;
      postEntryAction("/api/backlog-bottom", target, (d) => {
        closeDrawer();
        if (d && d.status === "moved_to_bottom") {
          return "Moved “" + splitTitle(title).title + "” to the bottom of " + entryFile(file) + uncommittedTail(d);
        }
        return d && d.status === "already_last"
          ? "That entry is already last — refreshed"
          : ENTRY_GONE_TOAST;
      });
      return;
    }
    if (act === "entry-edit") {
      const target = entryTarget(arg);
      if (target !== null) startEntryEdit(arg, target.title);
      return;
    }
    if (act === "entry-edit-discard") {
      stopEntryEdit();
      refreshEntry();
      return;
    }
    if (act === "entry-edit-save") {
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
      return;
    }
    if (act === "note-edit") {
      const note = drawerRole && drawerRole.view && typeof drawerRole.view.notes === "string" ? drawerRole.view.notes : "";
      startNoteEdit(arg, note);
      return;
    }
    if (act === "note-discard") {
      stopNoteEdit();
      return;
    }
    if (act === "note-save" || act === "note-clear") {
      let text = "";
      if (act === "note-save") {
        const box = $("noteedittext");
        text = box ? box.value : "";
      } else {
        if (!noteClearArmed(arg)) { armNoteClear(arg); return; }
        disarmNoteClear();
      }
      postAction("/api/role-notes", { role: arg, text }, settingDone(() => { noteEdit.close(); }, "Notes updated"));
      return;
    }
    if (act === "lesson-clear") {
      if (!lessonsClearArmed(arg)) { armLessonsClear(arg); return; }
      disarmLessonsClear();
      postAction("/api/role-lessons", { role: arg }, settingDone(() => {}, "Lessons cleared"));
      return;
    }
    if (act === "lesson-retire") {
      // The arg is role:id; the first click arms that lesson, the second retires it.
      const cut = arg.indexOf(":");
      if (cut < 0) return;
      if (!lessonRetireArmed(arg)) { armLessonRetire(arg); return; }
      disarmLessonRetire();
      // settingDone reloads by arg, which is role:id here, so the reload is inline with the role.
      const role = arg.slice(0, cut);
      const id = arg.slice(cut + 1);
      postAction("/api/role-lesson-retire", { role, id }, (d) => { loadDrawerRole(role); return serverMessage(d) ?? id + " retired"; });
      return;
    }
    if (act === "cap-edit") {
      startCapEdit(arg, drawerRole?.view?.dailyCap?.capUsd ?? 0);
      return;
    }
    if (act === "cap-discard") {
      stopCapEdit();
      return;
    }
    if (act === "cap-save") {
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
      return;
    }
    if (act === "interval-edit") {
      startIntervalEdit(arg, drawerRole?.view?.minRunIntervalOverride ?? "");
      return;
    }
    if (act === "interval-discard") {
      stopIntervalEdit();
      return;
    }
    if (act === "interval-save") {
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
      return;
    }
    if (act === "instances-edit") {
      startInstancesEdit(arg, drawerRole?.view?.instances ?? "");
      return;
    }
    if (act === "instances-discard") {
      stopInstancesEdit();
      return;
    }
    if (act === "instances-save") {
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
      return;
    }
    if (act === "instructions-edit") {
      startInstructionsEdit(arg, drawerRole?.view?.instructions ?? "");
      return;
    }
    if (act === "instructions-discard") {
      stopInstructionsEdit();
      return;
    }
    if (act === "instructions-save") {
      const box = $("instructionsedittext");
      const text = box ? box.value : "";
      postAction("/api/role-instructions", { role: arg, text }, settingDone(() => { instructionsEdit.close(); }, "Instructions updated"));
      return;
    }
    if (act === "quiet-edit") {
      startQuietEdit(arg, drawerRole?.view?.quietHours?.find((w) => w && w.scope === "role")?.window ?? "");
      return;
    }
    if (act === "quiet-discard") {
      stopQuietEdit();
      return;
    }
    if (act === "quiet-save") {
      const input = $("quieteditinput");
      const window = input ? input.value : "";
      // A text input has no badInput guard; an empty value reaches the server's clear branch,
      // and a malformed window is refused by checkQuietHours, flashed through postAction's
      // error path.
      postAction("/api/role-quiet-hours", { role: arg, window }, settingDone(() => { quietEdit.close(); }, "Quiet hours updated"));
      return;
    }
    if (act === "model-edit") {
      startModelEdit(arg, { provider: drawerRole?.view?.providerOverride ?? "", model: drawerRole?.view?.modelOverride ?? "", thinking: drawerRole?.view?.thinkingOverride ?? "", backend: drawerRole?.view?.backendOverride ?? "" });
      return;
    }
    if (act === "model-discard") {
      stopModelEdit();
      return;
    }
    if (act === "model-save") {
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
      return;
    }
    if (act === "mention") {
      const target = entryTarget(arg);
      if (target !== null) draftForDirector("About “" + splitTitle(target.title).title + "”: ");
      return;
    }
  }
  // run-act:end
`;
