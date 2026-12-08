
/** The dashboard's Usage and Failures views, browser-side: the pure report formatters those
 * views render through. Usage renders /api/report as eight totals (six with a role scope), each
 * with its per-day average, over daily bar charts — this module holds the parts that turn the
 * report data into markup and picker choices: the hover chip (report-tip region), the totals
 * tiles (reportSummary), the held lines (report-held region), the Role picker's options
 * (report-role region), and the Usage render chain's card builder (report-card region); the
 * chart builders are pure and live in gui-client-report-chart.ts (report-chart region); the
 * window scaffold and the two view instances live in gui-client-report-views.ts
 * (view-scaffold region). All are exercised in isolation by the tests. Spliced into
 * gui-client.ts's script after the chart module, reaching its helpers (esc, icon,
 * fmtTokens, fmtUsd, workSplit, clickClosest) through that concatenation. */
export const GUI_CLIENT_REPORT_JS = String.raw`// report-tip:start
  // Hover label for the charts: one cursor-following chip showing the hovered segment's
  // <title> — the same text the builders escape — so the chip cannot drift from the chart. It
  // lives on document.body (the view re-renders its own content), is created on first use, and
  // hides over anything that is not a titled bar.
  function reportTipElement() {
    let tip = document.getElementById("report-tip");
    if (!tip) {
      tip = document.createElement("div");
      tip.id = "report-tip";
      document.body.appendChild(tip);
    }
    return tip;
  }
  function hideReportTip() {
    const tip = document.getElementById("report-tip");
    if (tip) tip.style.display = "none";
  }
  function attachReportTip() {
    const panel = document.getElementById("report");
    panel.addEventListener("pointermove", (ev) => {
      const target = clickClosest(ev, "rect");
      const title = target ? target.querySelector("title")?.textContent : "";
      if (!title) { hideReportTip(); return; }
      const tip = reportTipElement();
      tip.textContent = title;
      tip.style.display = "block";
      let left = ev.clientX + 12;
      let top = ev.clientY + 12;
      const box = tip.getBoundingClientRect();
      if (left + box.width > window.innerWidth) left = ev.clientX - box.width - 12;
      if (top + box.height > window.innerHeight) top = ev.clientY - box.height - 12;
      tip.style.left = left + "px";
      tip.style.top = top + "px";
    });
    panel.addEventListener("pointerleave", () => hideReportTip());
  }
  // report-tip:end

  // The " · N% cached · M% pre-edit" tail of the prompt-tokens tile: a share prints only when
  // its counter is positive and the prompt total is positive (the shares already clamp to the
  // prompt total above), so an all-zero reading leaves the tile with no tail.
  function promptShareNote(prompt, cache, preEdit) {
    const shares = [];
    if (prompt > 0 && cache > 0) shares.push(Math.min(100, Math.round((100 * cache) / prompt)) + "% cached");
    if (prompt > 0 && preEdit > 0) shares.push(Math.min(100, Math.round((100 * preEdit) / prompt)) + "% pre-edit");
    return shares.length ? " · " + shares.join(" · ") : undefined;
  }

  // The totals above the charts, each with its average per day of the window.
  function reportSummary(data) {
    const t = data.totals;
    const days = Math.max(1, Number(data.days) || data.series.length || 1);
    // The window's prompt-token readings, summed across the day series from the already-landed
    // promptTokensByRole/cacheReadTokensByRole/preEditPromptTokensByRole maps; a missing map or
    // value is zero and the cache and pre-edit totals each clamp to the prompt total.
    let prompt = 0, cache = 0, preEdit = 0, failed = 0;
    for (const day of data.series || []) {
      for (const v of Object.values(day.promptTokensByRole || {})) prompt += Number(v) || 0;
      for (const v of Object.values(day.cacheReadTokensByRole || {})) cache += Number(v) || 0;
      for (const v of Object.values(day.preEditPromptTokensByRole || {})) preEdit += Number(v) || 0;
      for (const v of Object.values(day.failedRunsByRole || {})) failed += Number(v) || 0;
    }
    cache = Math.min(cache, prompt);
    preEdit = Math.min(preEdit, prompt);
    // The per-day average every tile's sub-line carries: the shared "≈ " prefix and division by
    // the window's day count, with the tile's own formatter for the quotient (counts keep one
    // decimal, runs and tokens round, money reuses fmtUsd). One home for the prefix and the
    // divisor, so the tiles cannot drift on how an average is stated.
    const perDay = (value, fmt) => "≈ " + fmt(value / days);
    const tile = (label, ic, value, avg, extra) => "<div class='stat'><span class='stat-label'>" + icon(ic) + esc(label) +
      "</span><span class='stat-value'>" + esc(value) + "</span><span class='stat-sub'>" + esc(avg + " a day" + (extra || "")) + "</span></div>";
    return [
      tile("Commits merged", "merge", String(t.commits), perDay(t.commits, (v) => v.toFixed(1)),
        " · " + workSplit(t)),
      // A role scope has no backlog tallies: features/bugs come from day-granular backlog-file
      // dates that carry no role, so the scoped collector zeroes them and the tiles stay out —
      // the Usage render's scope line states the omission instead.
      ...(data.role ? [] : [
        tile("Features done", "plan", String(t.featuresDone), perDay(t.featuresDone, (v) => v.toFixed(1))),
        tile("Bugs fixed", "bug", String(t.bugsFixed), perDay(t.bugsFixed, (v) => v.toFixed(1))),
      ]),
      tile("Runs", "refresh", String(t.runs), perDay(t.runs, Math.round)),
      tile("Failed runs", "fail", String(failed), perDay(failed, (v) => v.toFixed(1)),
        t.runs > 0 ? " · " + Math.min(100, Math.round((100 * failed) / t.runs)) + "% of runs" : undefined),
      tile("Output tokens", "bars", fmtTokens(t.tokensOut), perDay(t.tokensOut, (v) => fmtTokens(Math.round(v)))),
      tile("Prompt tokens", "bars", fmtTokens(prompt), perDay(prompt, (v) => fmtTokens(Math.round(v))),
        promptShareNote(prompt, cache, preEdit)),
      tile("Spent", "dollar", fmtUsd(t.costUsd), perDay(t.costUsd, fmtUsd),
        t.notionalCostUsd > 0 ? " · " + fmtUsd(t.notionalCostUsd) + " estimated" : undefined),
    ].join("");
  }

  // report-held:start
  // The browser twin of src/text/duration.ts's spanLabel: rounded to the whole second, then
  // the largest whole d/h/m unit when one divides the span, else the composite 1h30m/1m30s
  // form — so the held lines echo the CLI's spans (a measured 7200001 ms hold reads 2h).
  function heldSpanLabel(rawMs) {
    const units = [["d", 86400000], ["h", 3600000], ["m", 60000], ["s", 1000]];
    const ms = Math.round(rawMs / 1000) * 1000;
    if (ms === 0) return "0s";
    for (const [unit, size] of units) {
      if (size >= 60000 && ms % size === 0) return ms / size + unit;
    }
    let rest = ms;
    const parts = [];
    for (const [unit, size] of units) {
      if (rest >= size) {
        parts.push(Math.floor(rest / size) + unit);
        rest %= size;
      }
    }
    return parts.join("");
  }
  // The held-by-gates line in the CLI's wording, without the Markdown bold markers (the
  // paragraph is plain text), in the fixed gate order budget, quiet hours, disk floor,
  // maintenance, skipping a zero or absent gate. Empty when the totals carry no hold.
  function heldByGatesText(t) {
    const held = t && t.heldByGateMs;
    if (!held) return "";
    const labels = { budget: "budget", "quiet-hours": "quiet hours", disk: "disk floor", maintenance: "maintenance" };
    const parts = [];
    for (const id of ["budget", "quiet-hours", "disk", "maintenance"]) {
      const ms = held[id];
      if (ms !== undefined && ms > 0) parts.push(labels[id] + " " + heldSpanLabel(ms));
    }
    return parts.length > 0 ? "Held by gates: " + parts.join(" · ") : "";
  }
  // The held-by-role-caps line in the CLI's wording (Held by role caps: feature 2h · bugfix
  // 30m), the browser twin of src/report/report-render.ts's heldByRoleCapsLine: the same
  // ranking (held ms descending, then role id ascending), the same omission predicate
  // (absent/empty/all-zero totals render nothing), and the same heldSpanLabel spans.
  function heldByRoleCapsText(t) {
    const held = t && t.heldByRoleCapMs;
    if (!held) return "";
    const parts = Object.entries(held)
      .filter(([, ms]) => ms > 0)
      .sort(([a, am], [b, bm]) => bm - am || (a < b ? -1 : a > b ? 1 : 0))
      .map(([role, ms]) => role + " " + heldSpanLabel(ms));
    return parts.length > 0 ? "Held by role caps: " + parts.join(" · ") : "";
  }
  // The held-by-provider-holds line in the CLI's wording (Held by provider holds:
  // default 2h · deepinfra 30m), the browser twin of report-render.ts's heldByProviderHoldsLine:
  // the same ranking (held ms descending, then provider id ascending), the same omission
  // predicate (absent/empty/all-zero totals render nothing), and the same heldSpanLabel spans.
  function heldByProviderHoldsText(t) {
    const held = t && t.heldByProviderMs;
    if (!held) return "";
    const parts = Object.entries(held)
      .filter(([, ms]) => ms > 0)
      .sort(([a, am], [b, bm]) => bm - am || (a < b ? -1 : a > b ? 1 : 0))
      .map(([provider, ms]) => provider + " " + heldSpanLabel(ms));
    return parts.length > 0 ? "Held by provider holds: " + parts.join(" · ") : "";
  }
  // report-held:end

  // report-role:start
  // The Role picker's options: the team-wide "All roles" empty option plus one option per
  // role, in the team's own order. syncRolePicker escapes every role through it, so the three
  // Role pickers (the report views', History's, and the Activity feed's) render role names the
  // same way — role names are dynamic (custom roles) and the custom-role charset admits HTML
  // metacharacters. Pure, so a test can drive it without a DOM.
  function rolePickerOptions(roles) {
    return "<option value=''>All roles</option>" +
      (roles || []).map((r) => "<option value='" + esc(r) + "'>" + esc(r) + "</option>").join("");
  }
  // Repaint one Role picker from the team's role list, returning the scope to keep filtering
  // with. Every picker (the report views' syncRoles, History's syncHistoryRoles, the Activity
  // feed's syncFeedRoles) does the same thing: rebuild only when the roster changes, keep the
  // persisted choice while the team still lists it, and fall back to All roles — persisting
  // that fallback — when it does not, so a dimmed picker never scopes the request to a ghost
  // role. The last-painted roster is tracked per select id, so the pickers never share a key.
  const rolePickerKeys = {};
  function syncRolePicker(selectId, roles, current, storeKey) {
    const select = $(selectId);
    if (!select) return current;
    const key = roles.join(",");
    if (key === rolePickerKeys[selectId]) return current;
    rolePickerKeys[selectId] = key;
    select.innerHTML = rolePickerOptions(roles);
    select.value = roles.includes(current) ? current : "";
    if (select.value !== current) {
      store(storeKey, select.value);
      return select.value;
    }
    return current;
  }
  // The report views' Role picker offers base roles only: the scoped collectors
  // (collectReport/collectFailureReport) fold an instance id (feature-2) into its base role, so
  // an instance option would collect the base role's whole body under the instance's name — the
  // The status payload already carries the base role as instanceOf on an instance row (src/status/
  // status-data.ts), so this borrows the server's own fold rather than re-deriving it. History's
  // picker (gui-client-history.ts) filters by exact role id and keeps the raw team list. Pure,
  // so a test can drive it without a DOM.
  function reportBaseRoles(roles) {
    const bases = [];
    for (const l of roles || []) {
      const base = l.instanceOf || l.role;
      if (!bases.includes(base)) bases.push(base);
    }
    return bases;
  }
  // Repaint both report views' Role pickers from a status payload: each view's persisted
  // choice is kept while the team still lists it and falls back to All roles otherwise. The
  // views are defined below; the boot poll and each fetch call this once they exist.
  function syncReportRoles(d) {
    for (const view of [usage, failures]) view.syncRoles(d);
  }
  // report-role:end

  // report-card:start
  // The Usage tab's two rejection charts explain themselves in a hover tooltip on their
  // titles. block gives one chart card; its <h2> carries a native title (a has-tip class) when
  // a tip is passed, so the operator can see the title has a note and read it on hover.
  // Reaches only esc — pure — so a test renders it with the script's esc and no DOM.
  function block(title, svg, sub, tip) {
    const h2 = tip
      ? "<h2 class='has-tip' title='" + esc(tip) + "'>" + esc(title) + "</h2>"
      : "<h2>" + esc(title) + "</h2>";
    return "<section class='card chart-card'><header class='card-head'>" + h2 +
      "<span class='muted'>" + esc(sub || "per day") + "</span></header><div class='chart'>" + svg + "</div></section>";
  }
  // Each tip is one or two short plain sentences answering "what got counted here?"; a short
  // comment names the gate code it describes, so a later change to the gate knows to update it.
  // "Rejections by role": the reviewer's pre-merge gate drops a change that fails the project's
  // check, edits a protected file or the brief, or leaks a secret — and it also counts every
  // post-merge rejection (review.ts reviewAttempt, review-precheck.ts,
  // merge-post-review-fix.ts precheckReviewerFix).
  const REJECTIONS_TIP = "Changes sent back to the role that made them. Before a merge this happens when the change fails the project's check, edits a protected file or the brief, or leaks a secret: the change is dropped and the role sees the reasons on its next run. This chart also counts every post-merge rejection.";
  // "Post-merge rejections by role": a commit already on main that the reviewer then objected to;
  // the commit stays on main and the reviewer's reasons are recorded (a reviewer fix held back
  // because it failed the check does NOT — that review stays open) (post-merge-review.ts
  // logReviewVerdict; the exclusion is event-read.ts eventWithheldFix).
  const POST_MERGE_REJECTIONS_TIP = "Commits that had already merged and that the reviewer then objected to, by the role that made them. The commit stays on main, and the reviewer's reasons are recorded (the reviewer may also land a fix). A reviewer fix held back because it failed the check does NOT count here: that review is still open and will run again.";
  const DROPPED_REVIEWS_TIP = "Post-merge reviews that stopped after too many failed runs without a verdict, by the role whose commit was left unreviewed. tumwater reviews --requeue-dropped can put them back.";
  // report-card:end
`;
