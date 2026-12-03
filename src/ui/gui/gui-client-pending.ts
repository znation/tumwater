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
 * the chosen role's entries (`tumwater reviews --role` twin). Spliced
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
  // pending-table:start
  // The Post-merge reviews row open for its full detail: { commit, body }, body null while the
  // read is in flight, then { text } or { error }. One row at a time; a repaint keeps it.
  let pendingReviewOpen = null;
  // One role's state cell: the collector's three states, with "ready" split into pending vs
  // idle work. Never colors a degraded state as an active one.
  // The Role picker's <option> list shared by the Merge queue, Overlapping files, and
  // Post-merge reviews cards: each id rendered with roleLabel's display name and the active
  // one marked selected, so the three pickers cannot drift. Roles flow in picker order with
  // the picker's active id; "All roles" is the picker's own leading option, not part of this.
  function roleOptionsHtml(ids, active) {
    return ids.map((id) => "<option value='" + esc(id) + "'" + (id === active ? " selected" : "") + ">" + esc(roleLabel(id)) + "</option>").join("");
  }
  // The Role <select> shared by the Merge queue, Overlapping files, and Post-merge reviews
  // cards: the labelled field, the picker's select id, the leading "All roles" option, then
  // roleOptionsHtml — the one spelling of that wrapper, so the cards cannot drift on it.
  function rolePickerSelect(pickerId, ids, active) {
    return "<label><span class='sr-only'>Role</span><select class='field' id='" + pickerId + "'><option value=''>All roles</option>" +
      roleOptionsHtml(ids, active) + "</select></label>";
  }
  function pendingStateHtml(r) {
    if (r.state === "absent") return "<span class='muted'>no worktree</span>";
    if (r.state === "no-base") return "<span class='muted'>no base</span>";
    if (r.state !== "ready") return "<span class='muted'>unknown</span>";
    if (r.ahead === 0 && (!r.dirtyFiles || r.dirtyFiles.length === 0)) return "<span class='muted'>no unmerged work</span>";
    return "<span class='res t-indigo'>pending</span>";
  }
  // One role's ahead cell: the commit count plus each unmerged commit's sha and subject, or a
  // dash for a degraded/empty role.
  function pendingAheadHtml(r) {
    if (r.state !== "ready" || !r.ahead) return "<span class='muted'>—</span>";
    return "<span class='num'>" + esc(plural(r.ahead, "commit")) + "</span>" + commitRowsHtml(r.commits);
  }
  // One role's uncommitted cell: the dirty-file count, with the file list in its title.
  function pendingDirtyHtml(r) {
    const files = r.state === "ready" && Array.isArray(r.dirtyFiles) ? r.dirtyFiles : [];
    if (files.length === 0) return "<span class='muted'>—</span>";
    return "<span class='num' title='" + esc(files.join(", ")) + "'>" + esc(plural(files.length, "file")) + "</span>";
  }
  // The Pending roster: one clickable row per known role (the collector's config order), each
  // opening that role's drawer. Pure — the view paints what this returns.
  function pendingTableHtml(team) {
    if (!team || !Array.isArray(team.roles) || team.roles.length === 0)
      return "<div class='empty'><strong>No roles yet</strong>Roles appear here once the team is configured.</div>";
    if (team.roles.every((r) => r.state === "no-base"))
      return "<div class='empty'><strong>" + mainBranchMissingPhrase(team.mainBranch) + "</strong>There is no base to compare unmerged work against.</div>";
    const rows = team.roles.map((r) =>
      "<tr class='clickable' data-open='" + esc(r.role) + "'>" +
      "<td class='mono'>" + esc(roleLabel(r.role)) + "</td>" +
      "<td class='mono muted'>" + esc(r.branch) + "</td>" +
      "<td>" + pendingStateHtml(r) + "</td>" +
      "<td>" + pendingAheadHtml(r) + "</td>" +
      "<td class='num'>" + pendingDirtyHtml(r) + "</td></tr>",
    ).join("");
    return "<div class='table-wrap'><table class='table pending'><thead><tr><th class='c-role'>Role</th><th>Branch</th>" +
      "<th>State</th><th>Ahead of " + esc(team.mainBranch) + "</th><th class='c-dirty num'>Uncommitted</th></tr></thead><tbody>" + rows + "</tbody></table></div>";
  }
  // One queued merge's line: the 1-based whole-queue position, role, run, short sha, age, an
  // optional merge label, and summary. Shared by the Merge queue card and the role drawer so
  // the two cannot drift; a malformed entry renders stand-ins rather than undefined/NaN.
  function queueEntryLineHtml(e, position, now, label) {
    const sec = Number.isFinite(e.enqueuedAt) ? secsSince(e.enqueuedAt, now) : 0;
    const run = Number.isFinite(e.run) ? e.run : "?";
    const note = Number.isFinite(e.revisionRound) ? " · revision " + e.revisionRound + (Number.isFinite(e.priorObjections) && e.priorObjections > 0 ? " · " + plural(e.priorObjections, "prior objection") : "") : "";
    const retry = typeof e.retry === "string" ? " · re-queued after " + e.retry + (Number.isFinite(e.retryCount) && e.retryCount > 1 ? " · ×" + e.retryCount : "") + (Number.isFinite(e.notBefore) && e.notBefore > now ? " · eligible in " + humanSeconds(secsUntil(e.notBefore, now)) : "") : "";
    let line = "<div class='mono clamp1' style='padding:3px 0'>" + position + ". " + esc(e.role ? roleLabel(e.role) : "?") +
      " run #" + esc(run) + " · " + esc(shortSha(e.sha)) + " · " + esc(humanSeconds(sec)) +
      " ago" + (label && typeof label === "string" ? " · [" + esc(label) + "]" : "") +
      (e.highFriction === true ? " · high friction" : "") +
      retry +
      note +
      " · " + esc(e.summary || "—") + "</div>";
    return line;
  }
  // The todo/queued merge entries of a status merge queue document, or [] when the document
  // is null/absent or its entries are missing or malformed — so callers never guard the shape.
  function mergeQueueEntries(mergeQueue) {
    return mergeQueue && Array.isArray(mergeQueue.entries) ? mergeQueue.entries : [];
  }
  // The distinct role names a list of queue/review entries mentions (each entry's role when
  // present; null/undefined entries yield nothing), as a Set for .has() picker checks. Every
  // role picker here — the Merge queue card, the Post-merge reviews card, and the drawer's
  // section — derives it, so one definition of "the roles present in this list" cannot drift.
  // Sort into a checked array where a stable picker order is wanted:
  // [...presentRoles(e)].sort().
  function presentRoles(entries) {
    return new Set(entries.map((e) => e && e.role).filter((r) => typeof r === "string"));
  }
  // The role drawer's Merge queue section: only this role's waiting merges, each under its
  // whole-queue position (labels run parallel to the whole queue). "" when it has none.
  function drawerQueueHtml(mergeQueue, role, now, labels) {
    const entries = mergeQueueEntries(mergeQueue);
    let kept = 0;
    const lines = entries.map((e, i) => {
      if (!e || e.role !== role) return "";
      kept++;
      return queueEntryLineHtml(e, i + 1, now, Array.isArray(labels) ? labels[i] : undefined);
    }).join("");
    if (!kept) return "";
    return "<section><div class='sec-head'><h3>Merge queue</h3><span class='muted' style='font-size:13px'>" +
      esc(kept + " of " + entries.length + " waiting") + "</span></div><div style='padding:4px 0'>" + lines + "</div></section>";
  }
  // The Merge queue card's body: every queued merge in execution order (oldest first), one
  // line each carrying the 1-based position, role, run, short sha, age, and summary — a read
  // display only, since tumwater queue's cancel/top controls left. Painted from the status
  // payload the page already polls; depth counts the unreadable queue files the status reader
  // skips, so a positive depth with no readable list states the count instead of inventing rows.
  // Pure: the age comes from the passed now, and a malformed entry renders a stand-in rather
  // than undefined/NaN. Null/absent/zero-depth reads as empty. Its Role picker keeps only the
  // chosen role's waiting merges, each under its position in the whole queue (the
  // tumwater queue --role twin); "All roles" (the default) shows every line.
  function pendingQueueHtml(mergeQueue, now, labels, role = "") {
    const depth = mergeQueue && Number.isFinite(mergeQueue.depth) ? mergeQueue.depth : 0;
    const entries = mergeQueueEntries(mergeQueue);
    const roles = [...presentRoles(entries)].sort();
    const active = role && roles.includes(role) ? role : "";
    let head = "<div class='card-head'><h2>Merge queue</h2></div>";
    let body;
    if (depth === 0) {
      body = "<div class='empty'>Merge queue empty</div>";
    } else if (entries.length === 0) {
      body = "<div class='empty'>merge queue: " + esc(depth) + " waiting</div>";
    } else {
      if (roles.length) {
        head = "<div class='card-head'><h2>Merge queue</h2>" +
          rolePickerSelect("pendingqueuerole", roles, active) + "</div>";
      }
      body = "<div style='padding:10px 16px 12px'>" + entries.map((e, i) => ({ e, i })).filter(({ e }) => !active || (e && e.role === active)).map(({ e, i }) =>
        queueEntryLineHtml(e, i + 1, now, Array.isArray(labels) ? labels[i] : undefined)).join("") + "</div>";
    }
    return head + body;
  }
  // The Overlapping files card: one "path: role, role" line per file two or more pending changes
  // touch (tumwater diff --overlaps). Pure; a malformed document reads as no overlaps. Its Role
  // picker keeps only the lines the chosen role holds (diff --overlaps --role), each line still
  // naming every holder and keeping its index in the unfiltered list. Its Folder picker keeps only
  // the lines at or under the chosen directory (diff --overlaps --path).
  // The expanded detail under one overlap line: each holding role's path-scoped change, or its
  // loading / error row. Pure.
  function overlapDetailHtml(rows) {
    return (Array.isArray(rows) ? rows : []).map((r) => {
      let body;
      if (r.state === "loading") body = "<p class='muted'>Loading…</p>";
      else if (r.state === "error") body = "<p class='muted'>" + esc(r.message || "Pending change unavailable") + "</p>";
      else body = drawerChangeHtml(r.view);
      return "<h3 class='mono'>" + esc(roleLabel(r.role)) + "</h3>" + body;
    }).join("");
  }
  // The sorted, de-duplicated role ids any overlap names; empty for a malformed document.
  function pendingOverlapHolders(view) {
    if (!view || typeof view !== "object" || !Array.isArray(view.overlaps)) return [];
    const ids = new Set();
    for (const o of view.overlaps) {
      if (o && Array.isArray(o.roles)) for (const id of o.roles) if (typeof id === "string") ids.add(id);
    }
    return [...ids].sort();
  }
  // The sorted, de-duplicated directories holding any overlap path; empty for a malformed
  // document. A trailing-slash path (an untracked directory) also adds itself.
  function pendingOverlapDirs(view) {
    if (!view || typeof view !== "object" || !Array.isArray(view.overlaps)) return [];
    const dirs = new Set();
    for (const o of view.overlaps) {
      if (!o || typeof o.path !== "string") continue;
      const dir = o.path.endsWith("/");
      const parts = (dir ? o.path.slice(0, -1) : o.path).split("/");
      const n = dir ? parts.length : parts.length - 1;
      for (let k = 1; k <= n; k++) dirs.add(parts.slice(0, k).join("/"));
    }
    return [...dirs].sort();
  }
  function pendingOverlapsHtml(view, open, role, dir) {
    const ok = view && typeof view === "object";
    let body;
    let head = "<div class='card-head'><h2>Overlapping files</h2></div>";
    if (ok && view.state === "no-base") {
      body = "<div class='empty'>" + mainBranchMissingPhrase(view.mainBranch) + "</div>";
    } else if (!ok || !Array.isArray(view.overlaps) || view.overlaps.length === 0) {
      body = "<div class='empty'>No file is touched by two pending changes</div>";
    } else {
      const holders = pendingOverlapHolders(view);
      const active = role && holders.includes(role) ? role : "";
      const dirs = pendingOverlapDirs(view);
      const activeDir = dir && dirs.includes(dir) ? dir : "";
      head = "<div class='card-head'><h2>Overlapping files</h2>" +
        rolePickerSelect("pendingoverlaprole", holders, active) +
        (dirs.length ? "<label><span class='sr-only'>Folder</span><select class='field' id='pendingoverlapdir'><option value=''>All folders</option>" +
          dirs.map((d) => "<option value='" + esc(d) + "'" + (d === activeDir ? " selected" : "") + ">" + esc(d + "/") + "</option>").join("") + "</select></label>" : "") + "</div>";
      const lines = view.overlaps.map((o, i) => {
        const roles = o && Array.isArray(o.roles) ? o.roles : [];
        if (active && !roles.includes(active)) return "";
        const path = o && typeof o.path === "string" ? o.path : "?";
        if (activeDir && !path.startsWith(activeDir + "/")) return "";
        const line = "<button type='button' class='li-open mono clamp1' data-overlap='" + i + "'>" + esc(path) + ": " + esc(roles.map(roleLabel).join(", ")) + "</button>";
        return open && open.path === path ? line + "<div class='overlap-detail'>" + overlapDetailHtml(open.rows) + "</div>" : line;
      }).join("");
      body = lines ? "<div style='padding:10px 16px 12px'>" + lines + "</div>" : "<div class='empty'>No overlapping file matches the filters</div>";
    }
    return head + body;
  }
  // The Post-merge reviews card: every well-formed entry in .tumwater/state/post-review.json
  // in FIFO order, one line each mirroring 'tumwater reviews' renderPostReviews — role, short
  // commit, summary, and the status suffix from the browser twin of postReviewStatusLabel — so
  // the page and the CLI cannot drift on order or wording. Painted from the status payload the
  // page already polls. Empty (or a missing/malformed list) shows the empty line. A malformed
  // entry renders a stand-in rather than undefined/NaN.
  // The status suffix — the browser twin of postReviewStatusLabel
  // (src/review/post-merge-review-render.ts):
  // the reviewer's recorded rejected reasons when 'rejected' is set, else the
  // verdict-less failed-review-run count when positive, else "". Hand-kept copy because the
  // script cannot import the server renderer; pinned by the client test against the CLI wording.
  const squashText = (s, max) => {
    const t = squash(s);
    if (t.length <= max) return t;
    return t.slice(0, max - 1).trimEnd() + "…";
  };
  // The states the Post-merge reviews card's State picker lists, in the order 'tumwater reviews
  // --status' names them — the browser twin of POST_REVIEW_STATES
  // (src/review/post-merge-review-render.ts), so the page and the CLI cannot drift on what a
  // state means. Hand-kept because the inline script cannot import the server renderer.
  const POST_REVIEW_STATE_ORDER = ["waiting", "failing", "rejected", "fixed"];
  // One post-merge review entry's state — the browser twin of the server's 'postReviewState'
  // (src/review/post-merge-review-render.ts), literal in its 'rejected' branch: 'fixed' when
  // the repair already merged (the terminal Forward-never-back 1a/6 record — naming both shas,
  // it is not pending anything), 'rejected' when 'rejected' is set (an empty array still
  // counts; statusPayload's entries come from readPostReviews, which only ever stores an array
  // or leaves it off), else 'failing' when the review runs keep ending without a verdict
  // ('failures' positive), else 'waiting'. The precedence matches postReviewStatusLabel and
  // 'tumwater reviews --status'; pinned against the server predicate by test so the browser and
  // the server cannot disagree on what fixed/rejected/failing/waiting mean.
  function postReviewState(e) {
    if (e && e.fixed !== undefined) return "fixed";
    if (e && e.rejected !== undefined) return "rejected";
    if (e && typeof e.failures === "number" && e.failures > 0) return "failing";
    return "waiting";
  }
  function postReviewStatusLabel(e) {
    switch (postReviewState(e)) {
      case "fixed":
        return "[fixed — the repair " + shortSha(e.fixed) + " already merged on main]";
      case "rejected":
        if (!e.rejected || e.rejected.length === 0) return "[rejected]";
        return "[rejected — " + e.rejected.map((r) => squashText(r, 60)).join("; ") + "]";
      case "failing":
        if (e && typeof e.lastFailure === "string" && e.lastFailure.length > 0) {
          return "[" + plural(e.failures, "failed review run") + " — last: " + squashText(e.lastFailure, 80) + "]";
        }
        return "[" + plural(e.failures, "failed review run") + "]";
      default:
        return "";
    }
  }
  function postReviewFindingNote(e) {
    // The dashboard twin of the list's kept-finding bracket (postReviewFindingNote): a fix its
    // own pre-check withheld keeps the reviewer's objection in the entry's finding array
    // (INV-BT8), so the failed-run count alone hides what to act on. Only a still-open failing
    // row prints it — a rejected row already prints those reasons, and a fixed row can carry a
    // stale finding its landed repair answered.
    if (postReviewState(e) !== "failing") return "";
    if (!Array.isArray(e.finding) || e.finding.length === 0) return "";
    const first = squashText(e.finding[0], 60);
    if (first === "") return ""; // A blank first finding names nothing.
    return "[reviewer's finding — " + first +
      (e.finding.length > 1 ? " (+" + (e.finding.length - 1) + " more)" : "") + "]";
  }
  // The open row's detail: the server's whole text in the shared mono <pre>, escaped, or the
  // server's sentence (or a transport error) in an empty panel. Null body reads Loading….
  function postReviewDetailHtml(body) {
    // The loading row is pending's own state (the read is in flight); the error/text split rides
    // the shared detailBodyHtml so it cannot drift with the other two View cards'.
    if (body === null) return "<div class='empty'>Loading…</div>";
    return detailBodyHtml(body);
  }
  // The Requeue dropped date the operator picked, null until they change it (the default is the
  // day 7 days back, read at paint time), so a repaint keeps their pick.
  let pendingRequeueSince = null;
  // The day 7 days before now, as a local YYYY-MM-DD: the Requeue dropped window a fresh
  // dashboard opens with (one opinionated default; the date input changes it).
  function requeueDefaultDay(now) {
    const d = new Date(now);
    d.setDate(d.getDate() - 7);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  // The Post-merge reviews card's Search box: trimmed, remembered, and the 1-second poll repaints
  // only the rows. The server's body matches ride /api/reviews-match; a stale answer is dropped,
  // and each answer remembers the commit at its index so a queue change cannot hand a body match
  // to whichever row shifted into that position before the next fetch.
  function reviewHit(e, i, grep, bodyHits) {
    if (!grep) return true;
    if (!e) return false;
    const needle = grep.toLowerCase();
    const fields = [e.role, roleLabel(e.role), e.commit, e.summary, postReviewStatusLabel(e), postReviewFindingNote(e)];
    if (fields.some((f) => String(f == null ? "" : f).toLowerCase().includes(needle))) return true;
    if (!(bodyHits && bodyHits.needle === grep && Array.isArray(bodyHits.indexes) && bodyHits.indexes.includes(i))) return false;
    if (!Array.isArray(bodyHits.commits)) return true;
    return bodyHits.commits[bodyHits.indexes.indexOf(i)] === e.commit;
  }
  async function fetchPendingReviewMatch() {
    if (!pendingReviewGrep) { pendingReviewMatch = null; return; }
    const needle = pendingReviewGrep;
    pendingReviewMatchAt = Date.now();
    try {
      const d = await getJson("/api/reviews-match?grep=" + encodeURIComponent(needle));
      if (pendingReviewGrep !== needle) return;
      const indexes = d && Array.isArray(d.indexes) ? d.indexes : [];
      // The server's commit for each index, not the client status's: the status may be a poll
      // behind the queue the answer was read from, so a commit taken from the stale row would
      // hand its body match to whichever entry now occupies that index.
      const entries = lastStatus && Array.isArray(lastStatus.postReviews) ? lastStatus.postReviews : [];
      const serverCommits = d && Array.isArray(d.commits) && d.commits.length === indexes.length &&
        d.commits.every((c) => typeof c === "string") ? d.commits : null;
      const commits = serverCommits ?? (indexes.every((i) => entries[i] && typeof entries[i].commit === "string")
        ? indexes.map((i) => entries[i].commit)
        : null);
      pendingReviewMatch = { needle, indexes, ...(commits ? { commits } : {}) };
      renderPendingReviews(lastStatus);
    } catch (e) { /* keep shown-text matching */ }
  }
  function setPendingReviewGrep(text) {
    pendingReviewGrep = text.trim();
    store("pending-review-grep", pendingReviewGrep);
    renderPendingReviews(lastStatus);
    fetchPendingReviewMatch();
  }
  function requeueSinceNow() {
    return pendingRequeueSince === null ? requeueDefaultDay(Date.now()) : pendingRequeueSince;
  }
  // The card-head controls that requeue dropped reviews: the date the window starts on, and the
  // button. Both card-head branches carry them, since a queue emptied by drops is when they matter.
  function requeueControlsHtml(since) {
    return "<label><span class='sr-only'>Requeue dropped reviews from</span><input type='date' class='field' id='pendingrequeuesince' value='" + esc(since) + "'></label>" +
      "<button type='button' class='btn btn-sm' data-requeue>Requeue dropped</button>";
  }
  function postReviewsHtml(entries, armed = "", role = "", state = "", now = 0, open = null, since = "", grep = "", bodyHits = null) {
    const requeue = requeueControlsHtml(since);
    if (!Array.isArray(entries) || entries.length === 0) {
      return "<div class='card-head'><h2>Post-merge reviews</h2>" + requeue + "</div><div class='empty'>No merged commit is waiting for a post-merge review</div>";
    }
    const roles = [...presentRoles(entries)].sort();
    const active = role && roles.includes(role) ? role : "";
    const present = new Set(entries.map(postReviewState));
    const states = POST_REVIEW_STATE_ORDER.filter((s) => present.has(s));
    const activeState = state && states.includes(state) ? state : "";
    let head = "<div class='card-head'><h2>Post-merge reviews</h2>" + requeue + "</div>";
    if (roles.length) {
      head = "<div class='card-head'><h2>Post-merge reviews</h2>" +
        rolePickerSelect("pendingreviewrole", roles, active) +
        (states.length ? "<label><span class='sr-only'>State</span><select class='field' id='pendingreviewstate'><option value=''>All states</option>" +
          states.map((s) => "<option value='" + s + "'" + (s === activeState ? " selected" : "") + ">" + s + "</option>").join("") + "</select></label>" : "") +
        requeue + "</div>";
    }
    const kept = entries.map((e, i) => ({ e, i })).filter(({ e, i }) => (!active || (e && e.role === active)) && (!activeState || postReviewState(e) === activeState) && reviewHit(e, i, grep, bodyHits));
    const lines = kept.map(({ e }) => {
      const label = postReviewStatusLabel(e);
      // The dashboard twin of the list's backoff bracket: a live transient-provider-failure
      // deadline holds this entry, so name the countdown — the same humanSeconds(secsUntil(...))
      // composition queueEntryLineHtml's "eligible in" clause uses, since the browser bundle has
      // no humanUntil of its own.
      const backoff = Number.isFinite(e.notBeforeMs) && e.notBeforeMs > now
        ? " · <span class='mono'>[provider failure — retrying in " + esc(humanSeconds(secsUntil(e.notBeforeMs, now))) + "]</span>"
        : "";
      const age = typeof e.enqueuedAt === "number" && Number.isFinite(now)
        ? " · " + esc(humanSeconds(secsSince(e.enqueuedAt, now))) + " ago"
        : "";
      const findingNote = postReviewFindingNote(e);
      let line = "<div class='queue-entry mono clamp1'>" + esc(e.role ? roleLabel(e.role) : "?") + " " + esc(shortSha(e.commit)) +
        age +
        " · " + esc(e.summary || "—") +
        (label ? " · <span class='mono'>" + esc(label) + "</span>" : "") +
        (findingNote === "" ? "" : " · <span class='mono'>" + esc(findingNote) + "</span>") + backoff + "</div>";
      // A two-click Accept on every well-formed entry not already settled fixed (the server
      // refuses a fixed entry, so it renders no button): armed by the first
      // click, fired by the second within 5 s (the confirmSlot guard), so a stray click cannot
      // accept an entry unreviewed. Threaded as an armed-commit argument to postReviewsHtml.
      if (e && e.fixed === undefined && typeof e.commit === "string") {
        line += "<button type='button' class='btn btn-sm' data-accept='" + esc(e.commit) + "'>" + (armed === e.commit ? "Confirm accept" : "Accept") + "</button>";
      }
      // The row's View: the browser twin of the reviews --show <n> command, a read-only GET whose
      // reply fills the slot under this row. Every row carries one, settled fixed entries too.
      if (e && typeof e.commit === "string") {
        const isOpen = open !== null && open.commit === e.commit;
        line += "<button type='button' class='btn btn-sm' data-reviewview='" + esc(e.commit) + "'>" + (isOpen ? "Hide" : "View") + "</button>";
        if (isOpen) line += postReviewDetailHtml(open.body);
      }
      return line;
    }).join("");
    if (kept.length === 0) {
      return head + "<div class='queue-head'>post-merge reviews (0 of " + entries.length + "):</div><div class='empty'>No post-merge review matches the filters</div>";
    }
    return head +
      "<div class='queue-head'>post-merge reviews (" + esc(active || activeState || grep ? kept.length + " of " + entries.length : entries.length) + "):</div>" + lines;
  }
  // Paint the Post-merge reviews card from the polled status payload — the dashboard twin of
  // 'tumwater reviews', driven by the raw postReviews list statusPayload already carries.
  function renderPendingReviews(status) {
    if (pendingReviewGrep && Date.now() - (pendingReviewMatchAt || 0) > 5000) fetchPendingReviewMatch();
    const card = $("pendingreviews");
    if (!card) return;
    // Never repaint out from under the Requeue dropped date the operator is picking: every poll
    // would otherwise replace the input (closing its picker or dropping a half-typed day). The
    // next paint after it loses focus catches up, and pendingRequeueSince keeps the pick meanwhile.
    if (typeof document !== "undefined" && document.activeElement && document.activeElement.id === "pendingrequeuesince") return;
    const entries = status && Array.isArray(status.postReviews) ? status.postReviews : [];
    const roles = presentRoles(entries);
    if (!roles.has(pendingReviewRole)) pendingReviewRole = "";
    const states = new Set(entries.map(postReviewState));
    if (!states.has(pendingReviewState)) pendingReviewState = "";
    // A repaint whose payload no longer holds the open commit drops the open state; one that
    // still holds it keeps the detail with no refetch.
    if (pendingReviewOpen !== null && !entries.some((e) => e && e.commit === pendingReviewOpen.commit)) pendingReviewOpen = null;
    card.innerHTML = postReviewsHtml(entries, reviewAcceptSlot.armed(pendingAcceptCommit) ? pendingAcceptCommit : "", pendingReviewRole, pendingReviewState, Date.now(), pendingReviewOpen, requeueSinceNow(), pendingReviewGrep, pendingReviewMatch);
  }
  // A row's View: a second click on the open row collapses it with no fetch; any other opens that
  // row (closing the open one) and fetches /api/post-review-show?sha=<commit> once. A reply the
  // server refused, or a transport failure, keeps the row open with its message. A reply that
  // lands after another click (or a repaint that dropped the row) is discarded.
  async function reviewViewClick(commit) {
    if (pendingReviewOpen !== null && pendingReviewOpen.commit === commit) {
      pendingReviewOpen = null;
      renderPendingReviews(lastStatus);
      return;
    }
    const open = { commit, body: null };
    pendingReviewOpen = open;
    renderPendingReviews(lastStatus);
    try {
      const d = await getJson("/api/post-review-show?sha=" + encodeURIComponent(commit));
      open.body = d && d.ok === false ? { error: d.message } : { text: d.text };
    } catch (err) {
      open.body = { error: errMessage(err, "Post-merge review unavailable") };
    }
    if (pendingReviewOpen !== open) return;
    renderPendingReviews(lastStatus);
  }
  // pending-table:end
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
