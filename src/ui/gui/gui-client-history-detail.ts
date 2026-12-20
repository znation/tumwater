/** The dashboard History view's run drill-down, browser-side: the per-row expanded card (the
 * /api/run answer for one role's run), its patch / transcript / prompts toggles and its
 * revert control, plus the pinned Newest-failure card that opens any role's newest failing
 * run. It keeps the drill-down's own state — one open card at a time keyed "role#run", with
 * each key's cache entry — and reads the table's view state through the same concatenated
 * script (gui-client.ts joins both modules). Spliced into gui-client.ts's script after the
 * history table's module, reaching its helpers (esc, getJson, renderHistory, the formatters)
 * through that concatenation. */
export const GUI_CLIENT_HISTORY_DETAIL_JS = String.raw`
  // history-detail:start
  // Run drill-down state: one open card at a time, keyed "role#run", with each key's cache
  // entry — { state: "loading" } while its fetch is in flight, { state: "error", message }
  // when one failed, { state: "ok", text, stat, revertSha, hasCommit, patch?, transcript?,
  // revert? } once /api/run answered — hasCommit is whether the run pinned a commit (the Show
  // patch button's gate), patch the button's sub-state
  // { state: loading | ok | error, text?, message?, open? }, transcript the Show transcript
  // button's sub-state, shaped like patch's (shown on every ok card, commit or not), with
  // optional { prompts?, promptText?, promptsLoading?, promptsError? } for the Show prompts
  // button (the transcript reloaded with each run's prompt) and { grep?, grepText?, grepLoading?,
  // grepError? } for the search box (the server-filtered text while set, cleared by the prompts
  // toggle), revertSha
  // is the full sha of the change on main (null when none), revert the revert button's
  // sub-state { state: previewing | preview | reverting | done | error, preview?, message? }.
  // Cached until the view refetches (fetchHistory clears the map), so collapsing and
  // re-expanding reuses the card.
  const histDetails = new Map();
  let histDetailOpen = "";
  function histDetailKey(role, run) {
    return role + "#" + run;
  }
  // The one ok entry a /api/run answer becomes: text plus the three optional detail fields,
  // each guarded to its own type so a server that omits one still renders a stable card. Both
  // the newest-failure fetch and the per-row fetch build it, so the two cannot drift.
  function histDetailOk(d) {
    return { state: "ok", text: d.text, stat: typeof d.stat === "string" ? d.stat : "", revertSha: typeof d.revertSha === "string" ? d.revertSha : null, hasCommit: d.hasCommit === true };
  }
  // The pinned newest-failure card: the Newest failure toolbar button opens the team's newest
  // failing run (GET /api/run?last=1&result=problems, no role — the role-less last endpoint)
  // as a card above the table, regardless of the current role, window or count, and its ×
  // closes it. histNewest is { state: loading | ok | error, key?, message? }; the ok entry's
  // key is the run's real "role#run", whose card lives in histDetails like any row's so its
  // patch/transcript/revert buttons work, and a refresh or role/window/count change drops it
  // together with the drill-down cache (fetchHistory resets it).
  let histNewest = null;
  async function openHistNewest() {
    histNewest = { state: "loading" };
    renderHistory();
    try {
      const d = await getJson("/api/run?last=1&result=problems");
      // Name the endpoint, the run it answered for, and the actually missing field: a 200
      // without either text or role is a server too old (or too new) for this dashboard's
      // client, not a lost run. text is the usual miss (the card would render nothing) and
      // role decides the card's cache key, so name role when text is present but the role
      // is not rather than blaming text for a field the reply did carry.
      if (!d || typeof d.text !== "string" || typeof d.role !== "string")
        throw new Error(
          "/api/run answered the newest failing run without a " +
            (!d || typeof d.text !== "string" ? "text" : "role") +
            " field — the running tumwater may not match this dashboard",
        );
      const key = histDetailKey(d.role, d.run);
      histDetails.set(key, histDetailOk(d));
      histNewest = { state: "ok", key };
    } catch (err) {
      histNewest = { state: "error", message: errMessage(err, "Newest failure unavailable") };
    }
    renderHistory();
  }
  function closeHistNewest() {
    histNewest = null;
    renderHistory();
  }
  // The pinned card's markup; empty when no newest card is open. The ok card reuses the shared
  // histDetailCardHtml, so its patch/transcript/revert buttons and their sub-states behave as
  // they do for a row card.
  function histNewestHtml() {
    if (!histNewest) return "";
    if (histNewest.state === "loading") return "<div class='empty'>Loading newest failure…</div>";
    if (histNewest.state === "error") return "<div class='empty'><strong>Newest failure unavailable</strong>" + esc(histNewest.message) + "</div>";
    return "<div class='hist-newest'><div class='hist-detail-head mono'>Newest failure of any role <button type='button' class='btn btn-sm' data-hist-newest-close='1' title='Close'>×</button></div>" +
      histDetailCardHtml(histDetails.get(histNewest.key), histNewest.key) + "</div>";
  }
  // The expanded card's markup from its cache entry. The state is checked explicitly, in
  // loading → error → ok order, so a placeholder can never fall into the fetched path and
  // render as an empty trail: an absent or loading entry shows the Loading… placeholder, an
  // errored fetch shows the server's message, and a fetched one shows the summary header plus
  // the run's events exactly as the server pre-rendered them (renderRunDetail's output —
  // the tumwater history <role> <n> rendering).
  // The revert control under a card whose run's change is on main: the button, then the sub-state
  // — a preview (subject, paths, and a Revert button only when it applies on a clean checkout),
  // the server's message once done, or its error.
  function histRevertHtml(entry, key) {
    const r = entry.revert || {};
    const s = r.state;
    let out = "<button type='button' class='btn btn-sm' data-hist-revert='" + esc(key) + "'>Revert this change…</button>";
    if (s === "previewing") out += " <span class='muted'>Checking…</span>";
    else if (s === "reverting") out += " <span class='muted'>Reverting…</span>";
    else if (s === "done" || s === "error") out += "<div class='" + (s === "error" ? "err" : "muted") + "'>" + esc(r.message || "") + "</div>";
    else if (s === "preview" && r.preview) {
      const p = r.preview;
      const on = "on " + p.primary + " (HEAD " + shortSha(p.head) + "); nothing was written";
      out += "<div class='hist-revert-preview'><div class='mono'>would revert " + esc(shortSha(p.sha)) + " " + esc(p.subject) + "</div><ul>" +
        (p.paths || []).map((x) => "<li class='mono'>" + esc(x) + "</li>").join("") + "</ul>";
      if (!p.applies) out += "<div>would conflict " + esc(on) + "</div>";
      else if (p.dirty) out += "<div>the checkout has staged or unstaged changes, so tumwater revert would refuse until they are committed or stashed; nothing was written</div>";
      else out += "<div>applies cleanly " + esc(on) + "</div><button type='button' class='btn btn-sm btn-danger' data-hist-revert-go='" + esc(key) + "'>Revert</button>";
      out += "</div>";
    }
    return out;
  }
  // Run one revert step for the card at key ("role#run"): set the sub-state, repaint, post, and
  // store the outcome. A reply with an error (a 4xx body) or no JSON becomes the error state.
  async function histRevertStep(key, dryRun) {
    const entry = histDetails.get(key);
    if (!entry || entry.state !== "ok" || !entry.revertSha) return;
    entry.revert = { state: dryRun ? "previewing" : "reverting" };
    renderHistory();
    try {
      const d = await postJson("/api/revert", dryRun ? { sha: entry.revertSha, dryRun: true } : { sha: entry.revertSha });
      if (!d || d.error || !d.ok) entry.revert = { state: "error", message: (d && d.error) || "the revert did not answer" };
      else if (dryRun) entry.revert = { state: "preview", preview: d.preview };
      else entry.revert = { state: "done", message: d.message || "reverted" };
    } catch (err) {
      entry.revert = { state: "error", message: errMessage(err, "the revert failed") };
    }
    renderHistory();
  }
  function previewHistRevert(key) {
    return histRevertStep(key, true);
  }
  function runHistRevert(key) {
    return histRevertStep(key, false);
  }
  // The Show/Hide patch button under a card whose run pinned a commit, then the sub-state: the
  // loading note, the error message, or the patch itself while open.
  // The shared header of a card add-on (patch or transcript): the Show/Hide button, the
  // Loading span and the error div, all driven by the field's three-state record. Returns
  // the built prefix plus whether the field is showing, so the caller appends its own
  // detail body (the patch/transcript pre) only while the field is open — kind is the field
  // name, the data-hist-<kind> button hint and the user-facing label, so the two cards
  // cannot drift their header.
  function histFieldScaffoldHtml(kind, field, key) {
    const label = field.state === "ok" && field.open ? "Hide " + kind : "Show " + kind;
    let out = "<button type='button' class='btn btn-sm' data-hist-" + kind + "='" + esc(key) + "'>" + label + "</button>";
    if (field.state === "loading") out += " <span class='muted'>Loading " + kind + "…</span>";
    else if (field.state === "error") out += "<div class='err'>" + esc(field.message || "the " + kind + " failed to load") + "</div>";
    return { out, open: field.state === "ok" && field.open };
  }
  function histPatchHtml(entry, key) {
    const p = entry.patch || {};
    const base = histFieldScaffoldHtml("patch", p, key);
    if (base.open) base.out += "<pre class='mono hist-detail-patch'>" + diffHtml(p.text) + "</pre>";
    return base.out;
  }
  // The card key is "role#run"; every drill-down fetch names its run the same way — split the
  // key once and append the caller's extra /api/run query (kind=1, a transcript grep, prompts —
  // possibly empty), so the patch, transcript, and prompt fetchers cannot drift their URL shape.
  function runApiUrl(key, query) {
    const at = key.lastIndexOf("#");
    return "/api/run?role=" + encodeURIComponent(key.slice(0, at)) + "&run=" + encodeURIComponent(key.slice(at + 1)) + (query ? "&" + query : "");
  }
  // Fetch one drill-down /api/run reply and demand the caller's field be a string, shared by
  // the patch, transcript, and prompts fetchers so their URL, guard, and error shapes cannot
  // drift apart: every one fetches runApiUrl, then insists the reply carries its field.
  async function fetchRunField(key, query, field) {
    const d = await getJson(runApiUrl(key, query));
    if (!d || typeof d[field] !== "string") {
      // Name the endpoint, the run it answered for, and the likely cause — the same
      // ownership fetchHistDetail and openHistNewest give their /api/run errors: a 200
      // without the promised field is a server too old (or too new) for this dashboard's
      // client, not a silently dropped patch or transcript.
      const at = key.lastIndexOf("#");
      throw new Error(
        "/api/run answered " + key.slice(0, at) + " run " + key.slice(at + 1) + " without a " + field + " field — the running tumwater may not match this dashboard",
      );
    }
    return d;
  }
  // Fetch or toggle one card add-on field (the patch or the transcript) at key ("role#run").
  // kind is the field name, the "&kind=1" query the /api/run reply answers, and the field
  // read off it, so the patch and transcript cannot drift their fetch/toggle shape: flip a
  // loaded one, else fetch it once (an errored one refetches) and repaint around the request.
  async function toggleHistDetailField(key, kind) {
    const entry = histDetails.get(key);
    if (!entry || entry.state !== "ok") return;
    const field = entry[kind];
    if (field && field.state === "ok") {
      field.open = !field.open;
      renderHistory();
      return;
    }
    if (field && field.state === "loading") return;
    entry[kind] = { state: "loading" };
    renderHistory();
    try {
      const d = await fetchRunField(key, kind + "=1", kind);
      entry[kind] = { state: "ok", text: d[kind], open: true };
    } catch (err) {
      entry[kind] = { state: "error", message: errMessage(err, "the " + kind + " failed to load") };
    }
    renderHistory();
  }
  // Toggle the patch for the card at key ("role#run") through the shared field fetcher.
  function toggleHistPatch(key) {
    return toggleHistDetailField(key, "patch");
  }
  // The Show/Hide transcript button, then its sub-state, through the shared scaffold.
  function histTranscriptHtml(entry, key) {
    const t = entry.transcript || {};
    const base = histFieldScaffoldHtml("transcript", t, key);
    if (base.open) {
      base.out += " <button type='button' class='btn btn-sm' data-hist-transcript-prompts='" + esc(key) + "'>" + (t.prompts ? "Hide prompts" : "Show prompts") + "</button>";
      if (t.promptsLoading) base.out += " <span class='muted'>Loading prompts…</span>";
      if (t.promptsError) base.out += "<div class='err'>" + esc(t.promptsError) + "</div>";
      base.out += " <input type='search' class='field' data-hist-transcript-grep='" + esc(key) + "' placeholder='Search transcript' aria-label='Search transcript' autocomplete='off' value='" + esc(t.grep || "") + "'>";
      if (t.grepLoading) base.out += " <span class='muted'>Searching transcript…</span>";
      if (t.grepError) base.out += "<div class='err'>" + esc(t.grepError) + "</div>";
      base.out += "<pre class='mono hist-detail-transcript'>" + esc(t.grep && typeof t.grepText === "string" ? t.grepText : t.prompts ? t.promptText : t.text) + "</pre>";
    }
    return base.out;
  }
  // Toggle the transcript for the card at key ("role#run"), the way toggleHistPatch does the
  // patch, through the shared toggleHistDetailField helper.
  function toggleHistTranscript(key) {
    return toggleHistDetailField(key, "transcript");
  }
  function clearHistTranscriptGrep(t) {
    delete t.grep;
    delete t.grepText;
    delete t.grepLoading;
    delete t.grepError;
  }
  // Narrow the open transcript to the entries containing value, server-side (&grep=); blank clears.
  async function searchHistTranscript(key, value) {
    const entry = histDetails.get(key);
    if (!entry || entry.state !== "ok") return;
    const t = entry.transcript;
    if (!t || t.state !== "ok" || !t.open) return;
    const grep = String(value ?? "").trim();
    if (grep === "") {
      clearHistTranscriptGrep(t);
      renderHistory();
      return;
    }
    t.grep = grep;
    t.grepLoading = true;
    delete t.grepText;
    delete t.grepError;
    renderHistory();
    try {
      const d = await fetchRunField(
        key,
        "transcript=1" + (t.prompts ? "&prompt=1" : "") + "&grep=" + encodeURIComponent(grep),
        "transcript",
      );
      if (entry.transcript !== t || t.grep !== grep) return;
      t.grepText = d.transcript;
    } catch (err) {
      if (entry.transcript !== t || t.grep !== grep) return;
      t.grepError = errMessage(err, "the search failed");
    }
    delete t.grepLoading;
    renderHistory();
  }
  // Toggle the open transcript between plain and with-prompts; the prompts text is fetched once.
  async function toggleHistTranscriptPrompts(key) {
    const entry = histDetails.get(key);
    if (!entry || entry.state !== "ok") return;
    const t = entry.transcript;
    if (!t || t.state !== "ok" || !t.open || t.promptsLoading) return;
    clearHistTranscriptGrep(t);
    if (typeof t.promptText === "string") {
      t.prompts = !t.prompts;
      renderHistory();
      return;
    }
    t.promptsLoading = true;
    delete t.promptsError;
    renderHistory();
    try {
      const d = await fetchRunField(key, "transcript=1&prompt=1", "transcript");
      t.promptText = d.transcript;
      t.prompts = true;
    } catch (err) {
      t.promptsError = errMessage(err, "the prompts failed to load");
    }
    delete t.promptsLoading;
    renderHistory();
  }
  function histDetailCardHtml(entry, key) {
    const state = entry && entry.state;
    if (!state || state === "loading") return "<div class='empty'>Loading run detail…</div>";
    if (state === "error") return "<div class='empty'><strong>" + esc(entry.message || "Run detail unavailable") + "</strong></div>";
    const lines = String(entry.text || "").split("\n");
    const head = lines.shift() || "";
    const trail = lines.join("\n");
    return "<div class='hist-detail'><div class='hist-detail-head mono'>" + esc(head) + "</div>" +
      (trail ? "<pre class='mono'>" + esc(trail) + "</pre>" : "<div class='empty'>No events in this run's block.</div>") +
      (entry.stat ? "<pre class='mono hist-detail-stat'>" + esc(entry.stat) + "</pre>" : "") +
      (entry.hasCommit === true ? histPatchHtml(entry, key) : "") +
      histTranscriptHtml(entry, key) +
      (entry.revertSha ? histRevertHtml(entry, key) : "") +
      "</div>";
  }
  // Expand or collapse one row's card. Opening fetches the trail on first expand only — an
  // already-cached entry (ok or error) is reused, and a re-expand while the fetch is in flight
  // leaves that fetch to finish. The loading entry is installed and painted synchronously
  // (renderHistory below), so the placeholder shows while the request runs.
  function toggleHistDetail(role, run) {
    const key = histDetailKey(role, run);
    histDetailOpen = histDetailOpen === key ? "" : key;
    if (histDetailOpen) fetchHistDetail(role, run);
    renderHistory();
  }
  async function fetchHistDetail(role, run) {
    const key = histDetailKey(role, run);
    const prev = histDetails.get(key);
    if (prev && prev.state !== "loading") return; // cached until the view refetches
    // The loading entry is the synchronous prefix: it is set before toggleHistDetail's
    // renderHistory paints, so the card shows the Loading… placeholder while the request runs
    // (and a re-expand during flight sees it and lets the first fetch finish).
    histDetails.set(key, { state: "loading" });
    try {
      const d = await getJson("/api/run?role=" + encodeURIComponent(role) + "&run=" + encodeURIComponent(String(run)));
      // Name the endpoint, the run it answered for, and the likely cause: a 200 without
      // text is a server too old (or too new) for this dashboard's client, not a lost run —
      // a 404 already answers that shape with the CLI's own not-found wording.
      if (!d || typeof d.text !== "string")
        throw new Error(
          "/api/run answered " + role + " run " + run + " without a text field — the running tumwater may not match this dashboard",
        );
      histDetails.set(key, histDetailOk(d));
    } catch (err) {
      histDetails.set(key, { state: "error", message: errMessage(err, "Run detail unavailable") });
    }
    renderHistory();
  }
  // history-detail:end
`;
