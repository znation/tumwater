/** The dashboard's Pending view, browser-side: every role's unmerged change as /api/diff
 * serves it (the same document `tumwater diff` prints from the shared change collectors). The
 * roster shows each role's branch, state, commits ahead of main with their subjects, and its
 * uncommitted-file count; a row opens that role's drawer, whose Pending change section fetches
 * the full patch (`/api/diff?role=<id>`). It refetches when the view opens and when its
 * Refresh button is pressed — never on a timer of its own. It also paints the overlapping-files
 * card from `/api/diff?overlaps=1`, with Role and Folder pickers that narrow it client-side,
 * and the Merge queue card from the status payload, with a Role picker that keeps only the
 * chosen role's waiting merges under their whole-queue positions (the `tumwater queue --role`
 * twin the command left behind), and the
 * Post-merge reviews card from the status payload, with a Role picker that keeps only
 * the chosen role's entries (`tumwater reviews --role` twin). The card and table's HTML builders,
 * their render/review-click state machine, and the reviews-card state live in the marked
 * `pending-table` region split beside this file in gui-client-pending-table.ts. Spliced
 * into gui-client.ts's script, reaching its helpers (esc, getJson, icon,
 * errorPanel) through that concatenation. */
export const GUI_CLIENT_PENDING_JS = String.raw`  let pendingTeam = null;
  let pendingOverlaps = null;
  let pendingOverlapOpen = null;
  let pendingOverlapRole = "";
  let pendingOverlapDir = "";
  let pendingQueueRole = "";
  let pendingReviewRole = "";
  let pendingReviewState = "";
  let pendingReviewGrep = recall("pending-review-grep") || "";
  let pendingReviewMatch = null;
  let pendingReviewMatchAt = 0;
  let pendingAcceptCommit = "";
  // The Post-merge reviews card's per-row accept, armed by a first click and fired by a second
  // within 5 s — the same confirmSlot two-click factory, so a stray click cannot accept an
  // entry unreviewed. Repaints the card (an armed row reads Confirm accept).
  const reviewAcceptSlot = confirmSlot(() => renderPendingReviews(lastStatus));
  // Paint the Merge queue card from the polled status payload, at paint-time age; no fetch of
  // its own (the entries ride /api/status, unlike the roster's /api/diff).
  function renderPendingQueue(status) {
    const card = $("pendingqueue");
    if (!card) return;
    const entries = mergeQueueEntries(status && status.mergeQueue);
    const roles = presentRoles(entries);
    if (!roles.has(pendingQueueRole)) pendingQueueRole = "";
    card.innerHTML = pendingQueueHtml(status && status.mergeQueue, Date.now(), status && status.mergeQueueLabels, pendingQueueRole);
  }
  function paintPendingOverlaps() {
    const card = $("pendingoverlaps");
    if (card) card.innerHTML = pendingOverlapsHtml(pendingOverlaps, pendingOverlapOpen, pendingOverlapRole, pendingOverlapDir);
  }
  // Toggle one overlap line's detail: fetch each holding role's change scoped to the path. A
  // reply is dropped once another line (or a Refresh) replaced the open detail.
  async function togglePendingOverlap(index) {
    const o = pendingOverlaps && Array.isArray(pendingOverlaps.overlaps) ? pendingOverlaps.overlaps[index] : null;
    if (!o || typeof o.path !== "string") return;
    const path = o.path;
    if (pendingOverlapOpen && pendingOverlapOpen.path === path) {
      pendingOverlapOpen = null;
      paintPendingOverlaps();
      return;
    }
    const roles = Array.isArray(o.roles) ? o.roles : [];
    const open = { path, rows: roles.map((role) => ({ role, state: "loading" })) };
    pendingOverlapOpen = open;
    paintPendingOverlaps();
    await Promise.all(roles.map(async (role, k) => {
      let row;
      try {
        const view = await getJson("/api/diff?role=" + encodeURIComponent(role) + "&path=" + encodeURIComponent(path));
        row = { role, state: "ok", view };
      } catch (err) {
        row = { role, state: "error", message: errMessage(err, "Pending change unavailable") };
      }
      if (pendingOverlapOpen !== open) return;
      open.rows[k] = row;
      paintPendingOverlaps();
    }));
  }
  function buildPendingView() {
    if (!buildOnce("pending", "<div class='view-head'><div><h1>Pending</h1><p>Every role's unmerged change — its branch, commits ahead of main, and uncommitted files. Open a row for the full diff.</p></div>" +
      "<div class='toolbar'><label><span class='sr-only'>Search post-merge reviews</span><input class='field' id='pendingreviewgrep' type='search' placeholder='Search post-merge reviews…' autocomplete='off'></label><button type='button' class='btn btn-sm' id='pendingrefresh'>" + icon("refresh") + "Refresh</button></div></div>" +
      "<div class='card' id='pendingqueue'><div class='empty'>Loading…</div></div>" +
      "<div class='card' id='pendingreviews'><div class='empty'>Loading…</div></div>" +
      "<div class='card' id='pendingoverlaps'><div class='empty'>Loading…</div></div>" +
      "<div class='card' id='pendingbody'><div class='empty'>Loading…</div></div>")) return;
    $("pendingrefresh").addEventListener("click", () => fetchPending());
    // Like #backloggrep, the box is static markup set once at load: the 1s poll repaints only
    // the rows, never the box, so it cannot overwrite what the operator is typing.
    $("pendingreviewgrep").value = pendingReviewGrep;
    $("pendingreviewgrep").addEventListener("input", (ev) => setPendingReviewGrep(ev.target.value));
    // A Post-merge reviews row's Accept: the first click on an unarmed commit arms it
    // (repainting that button as Confirm accept), a second on the armed commit within 5 s posts
    // /api/post-review-accept then clears the arm and refetches so the removed row disappears.
    $("pendingreviews").addEventListener("click", async (e) => {
      const v = clickClosest(e, "[data-reviewview]");
      if (v) return reviewViewClick(v.getAttribute("data-reviewview"));
      // Requeue dropped: one click, no arm. A requeue only adds reviews the log says were
      // dropped, so a second click queues nothing new.
      if (clickClosest(e, "[data-requeue]")) {
        await postAction("/api/post-review-requeue", { since: requeueSinceNow() }, (d) => d.message);
        fetchPending();
        return;
      }
      const b = clickClosest(e, "[data-accept]");
      if (!b) return;
      const commit = b.getAttribute("data-accept");
      if (!commit) return;
      if (reviewAcceptSlot.armed(commit)) {
        await postAction("/api/post-review-accept", { sha: commit }, (d) => d && d.status === "accepted" ? "accepted the post-merge review of " + shortSha(d.commit) + " unreviewed — " + d.summary : "that review already left the queue");
        pendingAcceptCommit = "";
        reviewAcceptSlot.disarm();
        fetchPending();
      } else {
        pendingAcceptCommit = commit;
        reviewAcceptSlot.arm(commit);
      }
    });
    $("pendingqueue").addEventListener("change", (e) => {
      if (e.target.id === "pendingqueuerole") {
        pendingQueueRole = e.target.value;
        renderPendingQueue(lastStatus);
      }
    });
    $("pendingreviews").addEventListener("change", (e) => {
      if (e.target.id === "pendingreviewrole") {
        pendingReviewRole = e.target.value;
        renderPendingReviews(lastStatus);
      } else if (e.target.id === "pendingreviewstate") {
        pendingReviewState = e.target.value;
        renderPendingReviews(lastStatus);
      } else if (e.target.id === "pendingrequeuesince") {
        // No repaint: the input already shows the pick, and the next poll repaints it from here.
        pendingRequeueSince = e.target.value;
      }
    });
    $("pendingoverlaps").addEventListener("click", (e) => {
      const b = clickClosest(e, "[data-overlap]");
      if (b) togglePendingOverlap(Number(b.dataset.overlap));
    });
    $("pendingoverlaps").addEventListener("change", (e) => {
      if (e.target.id === "pendingoverlapdir") pendingOverlapDir = e.target.value;
      else if (e.target.id === "pendingoverlaprole") pendingOverlapRole = e.target.value;
      else return;
      pendingOverlapOpen = null;
      paintPendingOverlaps();
    });
  }
  // Load the team-wide change roster. Called when the view opens and by the Refresh button;
  // no timer of its own, and the roster only changes when a role merges or edits its worktree.
  // Load the overlapping-files card on its own, so neither read can blank the other's card.
  async function fetchPendingOverlaps() {
    pendingOverlapOpen = null;
    try {
      pendingOverlaps = await getJson("/api/diff?overlaps=1");
    } catch (err) {
      const card = $("pendingoverlaps");
      if (card) card.innerHTML = errorPanel("Overlaps unavailable", err);
      return;
    }
    if (!pendingOverlapHolders(pendingOverlaps).includes(pendingOverlapRole)) pendingOverlapRole = "";
    if (!pendingOverlapDirs(pendingOverlaps).includes(pendingOverlapDir)) pendingOverlapDir = "";
    paintPendingOverlaps();
  }
  async function fetchPending() {
    buildPendingView();
    fetchPendingOverlaps();
    try {
      pendingTeam = await getJson("/api/diff");
    } catch (err) {
      const body = $("pendingbody");
      if (body) body.innerHTML = errorPanel("Pending unavailable", err);
      return;
    }
    renderPending();
    renderPendingQueue(lastStatus);
    renderPendingReviews(lastStatus);
  }
  function renderPending() {
    const body = $("pendingbody");
    if (!body) return;
    body.innerHTML = pendingTableHtml(pendingTeam);
  }
`;
