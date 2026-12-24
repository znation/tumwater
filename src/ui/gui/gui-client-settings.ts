/** The dashboard's Settings view, browser-side — the curated config-keys panel half: the
 * editable keys (EDITABLE_CONFIG_KEYS's set, mirrored here for the labels) as label + current
 * value + inline field (a checkbox on the two boolean rows) + Save + Clear, one row per key (the
 * Notify row also has Send test,
 * which posts to POST /api/notify-test). Values load once through GET /api/config when the
 * view is first opened — no polling loop of its own; a re-click of the tab refetches, like
 * the other views' refresh-on-open. Save posts {key, value} to POST /api/config-set — the
 * same setConfigKey write path `tumwater config set` uses — and Clear posts {key} to
 * POST /api/config-unset — the same unsetConfigKey write path `tumwater config unset` uses —
 * so the two retract/set halves cannot drift from the CLI. Both flash the same
 * success/error toast pattern the composer's send uses (showFlash). Below the panel, the
 * "Changed from defaults" card lists the non-default settings (GET /api/config-diff, the same
 * list `tumwater config --diff` prints). Spliced into gui-client.ts's script, reaching its
 * helpers (esc, $, getJson, postJson, showFlash) through that concatenation. The Health,
 * Salvaged patches, Disabled roles, Brief, Principles and GitHub issues cards that share the
 * view live in gui-client-settings-cards.ts; buildSettingsView below builds every card's
 * skeleton, and boot's tab-open calls both halves' fetchers. */
export const GUI_CLIENT_SETTINGS_JS = String.raw`  // settings-view:start
  // One home for turning a thrown value into the message a panel body shows: the fetch/parse/post
  // helpers throw the server's JSON-decoded value, which for the server's own errors is an
  // {error} object (its message on the .message field) — the rowViewClick catches that fill a
  // row's error panel share this coercion so the wording cannot drift between the two cards.
  // The flash bar's error line goes through the core's flashError instead.
  function clientErrorMessage(err) {
    return errMessage(err, String(err));
  }

  // The curated keys, in display order: [key, label]. Mirrors the server's
  // EDITABLE_CONFIG_KEYS (src/config/config-editable-keys.ts) by hand — the settings test pins
  // this list's keys and order to that constant.
  const SETTINGS_KEYS = [
    ["provider", "Provider"],
    ["model", "Model"],
    ["fallback", "Fallback (free at the spend cap)"],
    ["maxDailyCostUsd", "Daily spend cap (USD)"],
    ["maxConcurrent", "Max concurrent runs"],
    // The two instance roles' counts (roles.feature/bugfix.instances, 1–8): how many
    // feature/bugfix runs may run at once — the role drawer and config-set edit the same fields.
    ["roles.feature.instances", "Feature role instances"],
    ["roles.bugfix.instances", "Bugfix role instances"],
    ["maxConcurrentChecks", "Max concurrent checks"],
    ["worktreeSlots", "Worktree slots"],
    ["quietHours", "Quiet hours"],
    ["notify", "Notify hook"],
    ["backends", "Agent backends (JSON)"],
    // The no-check alert's surfaced remedy: set check.command here and the alert clears.
    ["check", "Declared check (JSON)"],
    // No-decision mode (GitHub issue #10): the director decides every question that would
    // surface to the user; the row renders a checkbox whose checked state Save posts.
    ["autoDecide", "Auto-decide questions"],
    // Maintenance mode (GitHub issue #11): the standing project stance — a boolean row whose
    // checkbox Save posts as the boolean true/false.
    ["maintenanceMode", "Maintenance mode"],
  ];
  // The boolean-typed keys among EDITABLE_CONFIG_KEYS: the config schema's two boolean members
  // (autoDecide and maintenanceMode in src/config/config-schema.ts), mirrored by hand like
  // SETTINGS_KEYS and pinned by the settings test — these rows render a checkbox and Save posts
  // the box's checked state, never a parsed text field.
  const SETTINGS_BOOLEAN_KEYS = ["autoDecide", "maintenanceMode"];
  // One row per key: the current value into an inline field (esc'd, like every rendered
  // value on the page), Save submits the row's form. The boolean-typed keys (SETTINGS_BOOLEAN_KEYS)
  // render a checkbox instead — checked when the value is strictly true, so false, null and
  // undefined all render unchecked. A null (unset) key renders empty — saving empty then sets
  // the literal empty string, which the per-key validators and
  // validateConfig judge like the CLI's own empty-string set. An object value (the agents
  // section) renders as compact JSON so it can round-trip through the field's text.
  function settingsFieldValue(v) {
    if (v === null || v === undefined) return "";
    return typeof v === "object" ? JSON.stringify(v) : String(v);
  }
  function renderSettings(d) {
    return SETTINGS_KEYS.map((k) =>
      "<form class='settings-row' data-key='" + k[0] + "'>" +
      "<label for='set-" + k[0] + "'>" + esc(k[1]) + "<span class='settings-key'>" + k[0] + "</span></label>" +
      (SETTINGS_BOOLEAN_KEYS.includes(k[0])
        ? "<input type='checkbox' id='set-" + k[0] + "'" + (d[k[0]] === true ? " checked" : "") + ">"
        : "<input class='field' id='set-" + k[0] + "' value='" + esc(settingsFieldValue(d[k[0]])) + "'>") +
      "<button type='submit' class='btn btn-sm'>Save</button>" +
      "<button type='button' class='btn btn-sm rowaction' data-action='unset'>Clear</button>" +
      (k[0] === "notify" ? "<button type='button' class='btn btn-sm rowaction' data-action='notify-test' title='Runs the saved hook once with a synthetic merge_failed event'>Send test</button>" : "") +
      "</form>").join("");
  }
  // The view's one panel: built once, values fetched on each open of the tab (the boot's
  // switchView calls fetchSettings) — no polling loop of its own.
  function buildSettingsView() {
    buildOnce("settings-view", "<div class='view-head'><div><h1>Settings</h1>" +
      "<p>The team-wide settings you edit from here; everything else lives in tumwater.json or the CLI.</p></div></div>" +
      "<div class='card' id='settingscard'><div class='empty'>Loading…</div></div>" +
      "<div class='card' id='configdiffcard'><div class='empty'>Loading…</div></div>" +
      "<div class='card' id='doctorcard'><div class='settings-row'><strong>Health</strong>" +
      "<span>The same checks as <code>tumwater doctor</code>.</span>" +
      "<label><input type='checkbox' data-action='doctor-problems'> Problems only</label>" +
      "<label><span class='sr-only'>Search checks</span><input class='field' data-action='doctor-grep' type='search' placeholder='Search checks…' autocomplete='off'></label>" +
      "<button type='button' class='btn btn-sm' data-action='doctor-rerun'>Re-run</button>" +
      "<button type='button' class='btn btn-sm' data-action='doctor-kill-orphans'>Kill orphans</button>" +
      "<button type='button' class='btn btn-sm' data-action='doctor-drop-broken-pins' title=\"Drops each refs/tumwater/ pin whose commit is gone - the manual git update-ref -d the tumwater pins row names, like tumwater doctor --drop-broken-pins\">Drop broken pins</button>" +
      "<button type='button' class='btn btn-sm' data-action='doctor-commit-backlog' title='Commit each uncommitted tracked backlog or brief file on main, like tumwater doctor --commit-backlog'>Commit backlog</button>" +
      "<button type='button' class='btn btn-sm' data-action='doctor-resync-install' title=\"Re-sync the root checkout's install after a failed post-merge re-sync, like tumwater doctor --resync-install\">Re-sync install</button>" +
      "<button type='button' class='btn btn-sm' data-action='doctor-retire-leftovers' title=\"Retire every disabled role's leftover worktree, branch and merge ref in one pass, like tumwater doctor --retire-leftovers (or tumwater retire --role <id> per role)\">Retire leftovers</button>" +
      "<button type='button' class='btn btn-sm' data-action='doctor-archive-backlog' title=\"Move the finished entries under PLANS.md ## Done and BUGS.md ## Fixed into the archive files and commit them on main, like tumwater archive\">Archive backlog</button></div>" +
      "<div id='doctorbody'><div class='empty'>Checking…</div></div></div>" +
      "<div class='card' id='salvagecard'><div class='empty'>Loading…</div></div>" +
      "<div class='card' id='retirecard'><div class='empty'>Loading…</div></div>" +
      "<div class='card' id='briefcard'><div class='empty'>Loading…</div></div>" +
      "<div class='card' id='principlescard'><div class='empty'>Loading…</div></div>" +
      "<div class='card' id='issuescard'><div class='empty'>Loading…</div></div>");
  }

  async function fetchSettings() {
    buildSettingsView();
    const card = $("settingscard");
    try {
      renderSettingsPanel(await getJson("/api/config"));
    } catch (err) {
      card.innerHTML = errorPanel("Settings could not load", err, "card empty");
    }
    await fetchConfigDiff();
  }
  function renderSettingsPanel(d) {
    const card = $("settingscard");
    card.innerHTML = renderSettings(d);
  }
  // The "Changed from defaults" card: the browser twin of tumwater config --diff, one row per
  // non-default entry (GET /api/config-diff) with its key and its JSON value. A value longer than
  // 200 characters is cut to 200 plus an ellipsis, so one whole roles.<id> object cannot flood the
  // card. Every rendered string passes through esc.
  function renderConfigDiff(d) {
    const entries = d && Array.isArray(d.entries) ? d.entries : [];
    const head = "<div class='settings-row'><strong>Changed from defaults</strong>" +
      "<span>The settings this repo overrides, as <code>tumwater config --diff</code> prints them.</span></div>";
    if (entries.length === 0) return head + "<div class='empty'>Every setting is at its built-in default.</div>";
    return head + entries.map((e) => {
      const text = JSON.stringify(e.value);
      const shown = text.length > 200 ? text.slice(0, 200) + "…" : text;
      return "<div class='settings-row'><code>" + esc(e.key) + "</code><span class='mono'>" + esc(shown) + "</span></div>";
    }).join("");
  }
  // Paint the changed-settings card from GET /api/config-diff. A failed read paints its own error
  // panel into this card alone, so the editable panel above it is never blanked by it.
  async function fetchConfigDiff() {
    const card = $("configdiffcard");
    try {
      card.innerHTML = renderConfigDiff(await getJson("/api/config-diff"));
    } catch (err) {
      card.innerHTML = errorPanel("Changed settings could not load", err, "card empty");
    }
  }
  // The plain-numeric team rows: for these the browser's JSON.parse below would read an
  // exponent spelling ("2e0" → 2, "1e2" → 100) past the key's numeric check before it ever
  // leaves the browser — the same silent misread the config-set CLI path and
  // the GUI drawers refuse — so refuse it here, naming the row and leaving the field as
  // typed. A non-exponent invalid still goes to the server, whose validateConfig names the
  // key. (The server's own exponent guard cannot see the misread on these rows: by the time
  // the value re-enters setConfigKey it has already been re-encoded from the parsed number.)
  const PLAIN_INTEGER_KEYS = ["maxConcurrent", "roles.feature.instances", "roles.bugfix.instances", "maxConcurrentChecks", "worktreeSlots"];
  // The daily spend cap row: its misread is the dollar-typed one ("1e2" → 100 — a cap no one
  // means), refused with the wording setConfigKey's dollar arm and the cap drawer's
  // parseBudgetField use.
  const PLAIN_DOLLAR_KEYS = ["maxDailyCostUsd"];
  // The one delegated submit listener for the panel: save the row's key with the field's
  // current text — or, on a boolean row, the box's checked state — and flash the outcome —
  // "Saved <key>" on 200 (with the old value when the key was unset before), the server's message
  // otherwise. No polling, and no repaint of this row: the response's value is already what the
  // field holds.
  async function saveSetting(form) {
    const key = form.dataset.key;
    const input = form.querySelector("input");
    // A boolean row posts the box's checked state: a checkbox's .value is its value attribute,
    // never its state, so reading .value would post "" and set garbage. The branch returns
    // before the exponent guards and the JSON.parse below, which exist for the text rows only;
    // the flash wording and the diff-card refetch match them.
    if (SETTINGS_BOOLEAN_KEYS.includes(key)) {
      const checked = input.checked === true;
      try {
        const d = await postJson("/api/config-set", { key: key, value: checked });
        if (d && d.unchanged) showFlash(key + " is already that value — nothing saved");
        else showFlash(d && d.oldValue === null ? "Saved " + key + " (was unset)" : "Saved " + key);
        await fetchConfigDiff();
      } catch (err) {
        flashError(err);
      }
      return;
    }
    const typed = input.value.trim();
    // The one exponent-shape test the integer and dollar rows share — the browser's mirror of
    // isExponentSpelling (text.ts), which it cannot import.
    const isExponent =
      typed !== "" &&
      !/^\d*\.?\d+$/.test(typed) &&
      /^\d+(\.\d+)?[eE][+-]?\d+$/.test(typed);
    if (isExponent && PLAIN_INTEGER_KEYS.includes(key)) {
      showFlash("error: " + key + " must be a plain integer — no exponent notation (got \"" + typed + "\")");
      return;
    }
    if (isExponent && PLAIN_DOLLAR_KEYS.includes(key)) {
      showFlash("error: " + key + " must be a plain dollar amount like 25, 12.50, or .5 — no +/-, exponent, or hex notation (got \"" + typed + "\")");
      return;
    }
    // JSON-or-literal, matching tumwater config set: a field holding 30 or an agents
    // object sends the parsed value; anything else (a model selector like gpt-5) sends the
    // literal string. Without the parse an object field would arrive as a quoted string.
    let value;
    try { value = JSON.parse(input.value); } catch { value = input.value; }
    try {
      const d = await postJson("/api/config-set", { key: key, value: value });
      if (d && d.unchanged) showFlash(key + " is already that value — nothing saved");
      else showFlash(d && d.oldValue === null ? "Saved " + key + " (was unset)" : "Saved " + key);
      await fetchConfigDiff();
    } catch (err) {
      flashError(err);
    }
  }
  // The row's Clear button: retract the key through /api/config-unset, then refetch so the
  // field repaints with the reverted resolved value (unsetting the daily spend cap restores
  // the default 50, not an empty field). The response's oldValue distinguishes a retraction
  // (present, a null included) from a no-op (absent — the file never held the key).
  async function clearSetting(form) {
    const key = form.dataset.key;
    try {
      const d = await postJson("/api/config-unset", { key: key });
      showFlash(d && d.oldValue !== undefined ? "Unset " + key + " (was " + JSON.stringify(d.oldValue) + ")" : "Nothing to unset for " + key + " — it was already the default");
      await fetchSettings();
    } catch (err) {
      flashError(err);
    }
  }
  // The Notify row's Send test button: POST /api/notify-test runs the saved hook once, the same
  // test that "tumwater notify --test" runs. The hook can take up to 10 s, so say so first.
  async function testNotify() {
    showFlash("Sending a test notification…");
    try {
      const d = await postJson("/api/notify-test", {});
      showFlash((d.passed ? "" : "error: ") + d.message);
    } catch (err) {
      flashError(err);
    }
  }
  // settings-view:end`;
