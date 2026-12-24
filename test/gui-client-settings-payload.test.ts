import test from "node:test";
import assert from "node:assert/strict";
import { handleConfig, handleConfigDiff } from "../src/gui/gui-endpoints.js";
import { EDITABLE_CONFIG_KEYS } from "../src/config/config-editable-keys.js";
import { DEFAULT_INSTANCES } from "../src/roles/runner-ids.js";
import { configPath } from "../src/paths.js";
import { writeJsonFile } from "../src/files/json-files.js";
import { captureJson } from "./fakes/fake-res.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { SETTINGS_REGIONS, byId, clientScope, settingsStands } from "./helpers/gui-client-scope.js";

// The dashboard's Settings view joined to the documents its two GETs actually serve: the config
// surface of the payload-to-render family, whose six landed joins each fed a served document into
// its view's render regions (statusPayload, /api/report, /api/failures, /api/history, /api/diff
// and /api/diff?role). The two halves are each pinned in isolation — test/gui-endpoints.test.ts
// the served shapes, test/gui-client-settings.test.ts the renderers against hand-built literals —
// and this file is the join: a one-sided change to either side reddens here instead of silently
// degrading the painted panel with both suites green. The rename it exists for: `entries` in
// handleConfigDiff's sendJson renamed with the endpoint pin updated the same way leaves the card
// painting "Every setting is at its built-in default." for every repo.
//
// The seed: a temp repo's tumwater.json with three non-default values — maxDailyCostUsd 12.5
// against its default 50, maxConcurrent 2 against its default 6, quietHours "23:00-07:00" against
// its default off — and every other curated key unset, so the served diff is exactly the three
// seeded keys. No initProject: loadConfigSafe reads the file against the built-in defaults, the
// shape the endpoint test's config seeds use. Serve both GETs through handleConfig and
// handleConfigDiff over captureJson, then paint through the view's real fetch path — fetchSettings
// (which chains fetchConfigDiff) and fetchConfigDiff on its own — over the settings-view region
// chain, with a getJson stand-in dispatching on path to the served documents and a per-card $ stub
// so each card's painted innerHTML is readable after the fetch runs and the two cards' assertions
// stay independent.

interface ServedDiffDoc {
  entries: Array<{ key: string; value: unknown }>;
}

// The seed's own values — the expectations the panel assertions read, never the served document's.
const seed = { maxDailyCostUsd: 12.5, maxConcurrent: 2, quietHours: "23:00-07:00" };

// The served esc() contract (GUI_CLIENT_JS's esc line): the five HTML entities, mirrored so an
// assertion escapes a served value the way the card's render escapes it.
const escHtml = (s: string): string =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const EMPTY_STATE = "Every setting is at its built-in default.";

const root = tmpdir();
writeJsonFile(configPath(root), seed);

interface Docs {
  config: Record<string, unknown>;
  diff: ServedDiffDoc;
}

// Serve both GETs over the seeded repo through the fake response, status included.
async function serveDocs(): Promise<Docs> {
  const cfg = await captureJson((res) => handleConfig(res, root));
  assert.equal(cfg.captured.status, 200, "GET /api/config serves 200");
  const diff = await captureJson((res) => handleConfigDiff(res, root));
  assert.equal(diff.captured.status, 200, "GET /api/config-diff serves 200");
  return { config: cfg.data as Record<string, unknown>, diff: diff.data as ServedDiffDoc };
}

interface PaintScope {
  els: Record<string, { innerHTML: string; dataset: Record<string, string> }>;
  paths: string[];
  fetchSettings(): Promise<void>;
  fetchConfigDiff(): Promise<void>;
}

// Build the settingsScope chain test/gui-client-settings.test.ts builds — the same regions, asking
// for the view's two fetchers — with a getJson that dispatches on path to the served documents
// and records the paths, and a per-id $ stub over the three elements the fetch path touches (the
// view skeleton and the two cards whose paints are asserted).
function paintScope(docs: Docs): PaintScope {
  const els: Record<string, { innerHTML: string; dataset: Record<string, string> }> = {};
  for (const id of ["settings-view", "settingscard", "configdiffcard"]) {
    els[id] = { innerHTML: "", dataset: {} };
  }
  const paths: string[] = [];
  const fns = clientScope<{ fetchSettings(): Promise<void>; fetchConfigDiff(): Promise<void> }>(
    SETTINGS_REGIONS,
    ["fetchSettings", "fetchConfigDiff"],
    {
      ...settingsStands,
      $: byId(els),
      getJson: async (path: string) => {
        paths.push(path);
        if (path === "/api/config") return docs.config;
        if (path === "/api/config-diff") return docs.diff;
        throw new Error("the view asked for an unexpected path: " + path);
      },
    },
  );
  return { els, paths, ...fns };
}

test("the served /api/config paints the panel's rows at their field slots", async () => {
  const scope = paintScope(await serveDocs());
  await scope.fetchSettings();
  const html = scope.els["settingscard"]!.innerHTML;
  // One row per curated key: the panel paints the whole set, not a partial one.
  assert.equal([...html.matchAll(/class='settings-row'/g)].length, EDITABLE_CONFIG_KEYS.length);
  // Every field carries its served value. The seeded three read the seed's own values; the keys
  // the endpoint test documents as default-null when unset render empty fields; the two instance
  // rows render the resolved DEFAULT_INSTANCES rather than an empty box; the remaining keys render
  // the load path's defaults the endpoint test documents (maxConcurrentChecks 2, backends {}). The
  // two boolean-typed rows render checkboxes instead of text fields, pinned below the loop.
  const expected: Array<[string, string]> = [
    ["provider", ""],
    ["model", ""],
    ["fallback", ""],
    ["maxDailyCostUsd", "12.5"],
    ["maxConcurrent", "2"],
    ["roles.feature.instances", String(DEFAULT_INSTANCES)],
    ["roles.bugfix.instances", String(DEFAULT_INSTANCES)],
    ["maxConcurrentChecks", "2"],
    ["worktreeSlots", ""],
    ["quietHours", "23:00-07:00"],
    ["notify", ""],
    ["backends", "{}"],
    ["check", ""],
  ];
  for (const [key, value] of expected) {
    assert.ok(
      html.includes("id='set-" + key + "' value='" + value + "'"),
      `the ${key} row's field carries the served value "${value}"`,
    );
  }
  // The two boolean-typed rows render checkboxes, not text fields: both resolve to false (the
  // load path's defaults), so both boxes render unchecked — never a value='false' text field.
  for (const key of ["autoDecide", "maintenanceMode"]) {
    assert.ok(
      html.includes("<input type='checkbox' id='set-" + key + "'>"),
      `the ${key} row renders an unchecked checkbox at the served false`,
    );
    assert.ok(
      !html.includes("id='set-" + key + "' value="),
      `the ${key} row carries no value attribute — the checkbox holds the state`,
    );
  }
  // The fetch path asked for exactly the view's two GETs, config first (fetchSettings chains
  // fetchConfigDiff, so one open of the tab records both).
  assert.deepEqual(scope.paths, ["/api/config", "/api/config-diff"]);
});

test("the served /api/config-diff paints the Changed-from-defaults card in the document's order", async () => {
  const docs = await serveDocs();
  const scope = paintScope(docs);
  await scope.fetchConfigDiff();
  const html = scope.els["configdiffcard"]!.innerHTML;
  // The card follows the served document's entries — the join under test — and the empty state is
  // what a document without them paints: the first thing a renamed `entries` reddens.
  assert.ok(!html.includes(EMPTY_STATE), "the card lists the served entries, not the empty state");
  const entries = docs.diff.entries;
  assert.ok(Array.isArray(entries), "the served config-diff document carries an entries array");
  assert.equal(entries.length, Object.keys(seed).length, "the card lists exactly the served entries");
  // Each entry's key in its code span and its JSON value in its mono span, in the document's
  // order: the rows appear one after another, each built from the served entry's own key and
  // value escaped the way the card escapes them.
  let at = 0;
  for (const e of entries) {
    const row =
      "<div class='settings-row'><code>" + escHtml(e.key) + "</code><span class='mono'>" +
      escHtml(JSON.stringify(e.value)) + "</span></div>";
    const idx = html.indexOf(row, at);
    assert.ok(idx >= 0, `the served entry paints in the document's order: ${e.key}`);
    at = idx + row.length;
  }
  assert.deepEqual(scope.paths, ["/api/config-diff"]);
});
