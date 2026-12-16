import test from "node:test";
import assert from "node:assert/strict";
import { handleDoctor } from "../src/gui/gui-endpoints.js";
import { captureJson } from "./fakes/fake-res.js";
import { initializedRepo } from "./fixtures/repo-fixtures.js";
import { byId, clientScope } from "./helpers/gui-client-scope.js";

// The dashboard's Settings view Health card joined to the document GET /api/doctor actually
// serves: the Health-card surface of the payload-to-render family, whose joins each fed a served
// document into its view's render regions (statusPayload, /api/report, /api/failures, /api/history,
// /api/diff, /api/diff?role, the config GETs and the two text cards). The two halves are each
// pinned in isolation — test/gui-endpoints.test.ts the served shape (the handleDoctor pass-through
// and the live-server routing pin over a temp root) — while test/gui-client-settings.test.ts and
// test/docs-cli-audit-doctor-repairs.test.ts pin renderDoctorReport/fetchDoctor/
// toggleDoctorProblems against hand-built literals whose getJson never passes a served document.
// This file is the join: the rename it exists for is `checks` (or `header`/`verdict`) in
// renderDoctorReport's reads renamed the way a one-sided change would, leaving the card painting no
// rows and "undefined" where the served figures belong with both suites green — and a server-side
// rename the live pin follows, leaving the served document without the field the card reads.
//
// The seed: an initialized repo, so the handler's real form — the default runDoctor, no injected
// run — answers over a repo with init state; the live-server pin already runs the real runDoctor
// over a temp root on every suite run, so the real form is hermetic and every assertion reads the
// served document's own fields. The shape-sanity arm mirrors the live pin's (header and verdict
// strings, a checks array of name/level/detail rows with level in ok/warn/fail), so a field the
// real report stops carrying reddens here even when the live pin is updated the same way.

interface ServedCheck {
  name: string;
  level: "ok" | "warn" | "fail";
  detail: string;
}

interface ServedDoctorReport {
  header: string;
  checks: ServedCheck[];
  routing: unknown[];
  verdict: string;
}

// The served esc() contract (GUI_CLIENT_JS's esc line): the five HTML entities, mirrored so an
// assertion escapes a served value the way the card's render escapes it.
const escHtml = (s: string): string =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// The level's tone pill class, the render's own tone map read as the served document's contract.
const tone = (level: ServedCheck["level"]): string =>
  level === "ok" ? "t-green" : level === "warn" ? "t-amber" : "t-red";

// One served check as the card paints it: the row contract (pill, strong'd name, detail span)
// composed from the served row's own fields — never from the renderer's output.
function servedRow(c: ServedCheck): string {
  return "<div class='settings-row'><span class='pill " + tone(c.level) + "'>" + escHtml(c.level) +
    "</span><strong>" + escHtml(c.name) + "</strong><span>" + escHtml(c.detail) + "</span></div>";
}

// The format region's plural(hidden, "ok check") as the hidden-count line reads it: the count and
// the one/many agreement, mirrored so the assertion names the served ok count.
function hiddenPhrase(n: number): string {
  return "<p class='empty'>" + n + " " + (n === 1 ? "ok check" : "ok checks") + " hidden</p>";
}

// Serve GET /api/doctor through the handler's real form over the seeded repo and shape-sanity the
// served document the way the live-server pin does.
const repo = await initializedRepo();
const served = await captureJson((res) => handleDoctor(res, repo));
assert.equal(served.captured.status, 200, "GET /api/doctor serves 200");
const doc = served.data as ServedDoctorReport;
assert.equal(typeof doc.header, "string", "the served header is a string");
assert.equal(typeof doc.verdict, "string", "the served verdict is a string");
assert.ok(Array.isArray(doc.checks), "the served report carries a checks array");
for (const c of doc.checks) {
  assert.equal(typeof c.name, "string", "a served check carries a name");
  assert.ok(["ok", "warn", "fail"].includes(c.level), "a served check's level is ok/warn/fail");
  assert.equal(typeof c.detail, "string", "a served check carries a detail");
}

interface PaintScope {
  els: Record<string, { innerHTML: string; dataset: Record<string, string> }>;
  paths: string[];
  fetchDoctor(): Promise<void>;
  toggleDoctorProblems(checked: boolean): void;
}

// Build the settingsScope chain test/gui-client-settings.test.ts builds — the same regions — asking
// for the card's two entry points, with a getJson that dispatches on path to the served document
// and records the paths, and a per-id $ stub over the two elements the fetch path touches (the
// view skeleton and the card body) so the painted innerHTML is readable after the fetch runs.
function paintScope(): PaintScope {
  const els: Record<string, { innerHTML: string; dataset: Record<string, string> }> = {};
  for (const id of ["settings-view", "doctorbody"]) {
    els[id] = { innerHTML: "", dataset: {} };
  }
  const paths: string[] = [];
  const fns = clientScope<{ fetchDoctor(): Promise<void>; toggleDoctorProblems(checked: boolean): void }>(
    ["panel-build", "err-message", "settings-view", "settings-cards", "format"],
    ["fetchDoctor", "toggleDoctorProblems"],
    {
      confirmSlot: (_repaint: unknown) => ({ armed: () => false, disarm: () => {}, arm: () => {} }),
      $: byId(els),
      getJson: async (path: string) => {
        paths.push(path);
        if (path === "/api/doctor") return doc;
        throw new Error("the view asked for an unexpected path: " + path);
      },
      errorPanel: (title: string) => title,
    },
  );
  return { els, paths, ...fns };
}

test("the served GET /api/doctor document paints the Health card's header, check rows and verdict at their slots", async () => {
  const scope = paintScope();
  await scope.fetchDoctor();
  assert.deepEqual(scope.paths, ["/api/doctor"], "the card asks the doctor endpoint");
  const html = scope.els.doctorbody!.innerHTML;
  assert.ok(
    html.startsWith("<p>" + escHtml(doc.header) + "</p>"),
    "the served header paints inside the card's opening paragraph",
  );
  assert.equal(
    [...html.matchAll(/class='settings-row'/g)].length,
    doc.checks.length,
    "one settings-row per served check",
  );
  for (const c of doc.checks) {
    assert.ok(html.includes(servedRow(c)), `the served ${c.level} row paints at its slots: ${c.name}`);
  }
  assert.ok(
    html.endsWith("<p>" + escHtml(doc.verdict) + "</p>"),
    "the served verdict paints inside the closing paragraph",
  );
});

test("toggleDoctorProblems(true) repaints the cached served report, hiding the served ok rows at the served ok count", async () => {
  const scope = paintScope();
  await scope.fetchDoctor();
  scope.toggleDoctorProblems(true);
  // The repaint runs from the cached served document: no second fetch, the ok rows gone, the warn
  // and fail rows kept at their served slots.
  assert.deepEqual(scope.paths, ["/api/doctor"], "the toggle repaints from the cache, not a refetch");
  const html = scope.els.doctorbody!.innerHTML;
  const okChecks = doc.checks.filter((c) => c.level === "ok");
  const kept = doc.checks.filter((c) => c.level !== "ok");
  assert.equal(
    [...html.matchAll(/class='settings-row'/g)].length,
    kept.length,
    "only the served warn and fail rows remain",
  );
  for (const c of kept) {
    assert.ok(html.includes(servedRow(c)), `the served ${c.level} row survives the toggle: ${c.name}`);
  }
  for (const c of okChecks) {
    assert.ok(!html.includes(servedRow(c)), `the served ok row is gone: ${c.name}`);
    assert.ok(
      !html.includes("<strong>" + escHtml(c.name) + "</strong>"),
      `the served ok check's name no longer appears: ${c.name}`,
    );
  }
  // The hidden-count line names the served ok count when the report carries at least one ok check
  // — the normal case the node-version and git-binary checks answer on every host.
  if (okChecks.length > 0) {
    assert.ok(html.includes(hiddenPhrase(okChecks.length)), "the hidden-count line names the served ok count");
  }
});
