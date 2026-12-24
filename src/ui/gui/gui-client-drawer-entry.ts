/** The dashboard drawer's backlog-entry panel, browser-side: the entry drawer's open/toggle
 * over /api/backlog (the entry in full, rendered as Markdown, with a shortcut into the
 * composer question, or asking the director about a plan or bug — and, for a plan or bug, a
 * two-click Delete that removes the entry with no record (/api/backlog-cancel), and a two-click
 * Close without building/fixing that moves it to `## Done`/`## Fixed` as a retired record
 * (/api/backlog-retire)), plus the entry's two-click confirm slots, its one-open-edit draft
 * state, and the refresh poll that repaints it. It keeps the entry drawer's own state —
 * `entryEditing`, the confirm slots' arm keys — and reads the shared drawer state (`drawer`,
 * `lastStatus`) through the same concatenated script (gui-client.ts joins both modules).
 * Spliced into gui-client.ts's script after the drawer's module, reaching its helpers (esc,
 * getJson, paintPanel, confirmSlot, renderMarkdown, the splitTitle classifier) through that
 * concatenation. */
export const GUI_CLIENT_DRAWER_ENTRY_JS = String.raw`
  // drawer-entry:start
  function openEntry(file, index) {
    drawer = { kind: "entry", file, index: Number(index) };
    entryEditing = null;
    showDrawer("<div id='entrybody'><div class='empty'>Loading…</div></div>");
    if (lastStatus) renderTeam(lastStatus);
    refreshEntry();
  }
  function toggleEntry(file, index) {
    if (openEntryKey() === file + ":" + index) closeDrawer();
    else openEntry(file, index);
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
    // A Needs-review note parks the entry the same way a refusal does — no role picks it up — so
    // the drawer offers the same lift, worded for the note the release removes and the role that
    // takes the entry again once it does.
    const holdTip = "A Needs-review note parks this " + noun + " (see the note below), so no role will pick it up. " +
      "This removes the note so " + (bug ? "bugfix" : "feature") + " takes it again.";
    const retireTip = "Moves this " + noun + " to " + closedSection + " in " + doc + ", marked retired, with its text kept as a record. " +
      "Nothing gets " + (bug ? "fixed" : "built") + " and no role works on it. Asks you to click twice.";
    const cancelTip = "Removes this " + noun + " from " + doc + " entirely. No record is kept (only git history has it). " +
      "To keep a record, use " + closeLabel + " instead. Asks you to click twice.";
    const action = file === "done" || file === "fixed" || file === "answered" ? "" : file === "questions"
      ? "<textarea id='answertext' rows='3' placeholder='Your answer — recorded in QUESTIONS.md'></textarea>" +
        "<button type='button' class='btn btn-sm btn-primary' data-act='answer-record' data-arg='" + index + "'>" + icon("chat") + "Record answer</button>" +
        "<button type='button' class='btn btn-sm' data-act='answer' data-arg='" + index + "'>Ask the director instead</button>"
      : "<button type='button' class='btn btn-sm' data-act='mention' data-arg='" + esc(key) + "'>" + icon("chat") + "Ask the director about this</button>" +
        (d.refused ? "<button type='button' class='btn btn-sm btn-primary' data-act='entry-release' data-arg='" + esc(key) + "' title='" + esc(releaseTip) + "'>Clear refusal and retry</button>"
          : d.liftableHold === "needs-review" ? "<button type='button' class='btn btn-sm btn-primary' data-act='entry-release' data-arg='" + esc(key) + "' title='" + esc(holdTip) + "'>Clear the hold and retry</button>"
          : "") +
        (index > 0 ? "<button type='button' class='btn btn-sm' data-act='entry-top' data-arg='" + esc(key) + "' title='Makes this the next " + noun + " " + (bug ? "bugfix" : "feature") + " takes'>Move to top</button>" : "") +
        (index < ((lastStatus && lastStatus[file]) || []).length - 1 ? "<button type='button' class='btn btn-sm' data-act='entry-bottom' data-arg='" + esc(key) + "' title='Moves this " + noun + " to the end of " + doc + " so other " + noun + "s are taken first'>Move to bottom</button>" : "") +
        "<button type='button' class='btn btn-sm' data-act='entry-edit' data-arg='" + esc(key) + "'>Edit this entry</button>" +
        (file === "plans" || bug ? "<button type='button' class='btn btn-sm btn-danger' data-act='entry-retire' data-arg='" + esc(key) + "' title='" + esc(retireTip) + "'>" + (entryRetireArmed(key) ? "Click again to close it" : closeLabel) + "</button>" : "") +
        "<button type='button' class='btn btn-sm btn-danger' data-act='entry-cancel' data-arg='" + esc(key) + "' title='" + esc(cancelTip) + "'>" + (entryCancelArmed(key) ? "Click again to delete it" : "Delete") + "</button>";
    // The body is model-written Markdown: renderMarkdown escapes every piece of it.
    paintPanel("entrybody", (action ? "<div class='drawer-actions'>" + action + "</div>" : "") + "<div class='md'>" +
      (d.body ? renderMarkdown(d.body) : "<p class='muted'>No details for this entry.</p>") + "</div>");
  }
`;
