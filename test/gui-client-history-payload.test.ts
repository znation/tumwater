// The History view's payload-to-render seam: the real /api/history document (handleHistory over
// fixture repos, captured through captureJson) fed into the browser's own fetch path and its
// history-table and history-summary regions, through one function scope carrying the served
// script's real shared regions (format, labels, view-model, err-message, panel-build) and the
// whole history module, with stand-ins only for the page primitives those regions do not carry.
// Every assertion expects a value the served document itself carries — a row's role, run, model,
// duration and usage figures, a summary entry's own counts — so a field the page reads renamed or
// dropped on RunRow or in the endpoint's summary fold reddens this file instead of silently
// degrading the History view. The sibling gui-client-history.test.ts exercises the same regions
// with hand-built payload literals, and gui-endpoints.test.ts pins the served document
// structurally (its rows type is Parameters<typeof summarizeRunRows>[0], its summary assertions
// deepEqual the shared collector's own output); this file joins the two sides.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_HISTORY_JS } from "../src/ui/gui/gui-client-history.js";
import { handleHistory } from "../src/gui/gui-endpoints.js";
import { captureJson } from "./fakes/fake-res.js";
import { seededHistoryRepo, seededHistoryRepoWithModelRun, seedWindowedHistory } from "./fixtures/history-fixtures.js";
import { writeEvents } from "./fixtures/log-fixtures.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { clientRegion, ESC_LINE, iconStub, noopMarkActive, noopStore } from "./helpers/gui-client-scope.js";
import { SPARSE_WINDOW_NOTE } from "../src/events/event-window.js";

// The seed's own figures. Each assertion below expects one of these — or the served document's
// field carrying it — so a payload field the regions read can never satisfy it by disappearing.
// The model-carrying run (seededHistoryRepoWithModelRun): the fixture's own runs all started
// without a model, and the model cell is the one table cell carrying a non-empty served value,
// so the model field's drift guard needs a row that carries one.
const EIGHTH_START_TS = 1787222800000; // 60s before its end: the row's paired span
const EIGHTH_END_TS = 1787222860000; // the newest run_end: the served rows' first row
const EIGHTH_MODEL = "acme/m1";
const EIGHTH_TOKENS = 5600;
const EIGHTH_COST_USD = 0.05;
const EIGHTH_USAGE = "5600 tok · $0.05"; // the seed's tokens and costUsd through usageText
const SEVENTH_USAGE = "2400 tok · $0.02"; // the fixture's feature run #7 figures
const WINDOW_USAGE = "1200 tok · $0.01"; // the windowed fixture's feature run figures

// The seed's own per-row figures for the count document, in the served (newest-first) order the
// deepEqual below pins: each run_end instant, the result and detail the seed wrote, the model
// (only the eighth run's start carries one), the paired span and the usage figures the seed's
// tokens and costUsd fold into. Every field the page reads is tied to one of these, so a RunRow
// field renamed or dropped reads undefined against its tie and fails — a painted-cell assertion
// alone would degrade symmetrically (the page and the expectation would both read the same
// missing field).
const SEED_ROWS = [
  { run: 8, ts: EIGHTH_END_TS, result: "changed", detail: "added the widget tests", model: EIGHTH_MODEL, durationMs: EIGHTH_END_TS - EIGHTH_START_TS, usage: EIGHTH_USAGE },
  { run: 9, ts: 1787222760000, result: "error", detail: "pi unreachable", model: null, durationMs: null, usage: "" },
  { run: 3, ts: 1787222700000, result: "no_change", detail: "", model: null, durationMs: null, usage: "" },
  { run: 7, ts: 1787222695956, result: "changed", detail: "added a widget", model: null, durationMs: 4000, usage: SEVENTH_USAGE },
];

// The served document shapes the page reads: the count shape's rows plus the additive summary
// fold, and the window shape's covered/note beside them.
interface ServedRow {
  ts: number;
  time: string;
  role: string;
  run: number;
  result: string;
  model: string | null;
  durationMs: number | null;
  usage: string;
  detail: string;
}
interface SummaryEntry {
  role?: string;
  model?: string | null;
  runs: number;
  changes: number;
  none: number;
  refused: number;
  problems: number;
  tokens: number;
  costUsd: number;
  lastChangeTs: number | null;
}
interface CountDoc {
  rows: ServedRow[];
  summary: { roles: SummaryEntry[]; total: SummaryEntry };
  modelSummary: { models: SummaryEntry[]; total: SummaryEntry };
}
interface WindowDoc extends CountDoc {
  covered: boolean;
  note: string;
}

/** Serve one /api/history ask over root through the real handler and return its parsed body. */
async function serveHistory(root: string, query: string): Promise<unknown> {
  const { captured, data } = await captureJson((res) => handleHistory(new URLSearchParams(query), res, root));
  assert.equal(captured.status, 200, query);
  return data;
}

interface ViewEl {
  value: string;
  innerHTML: string;
  textContent: string;
  style: Record<string, string>;
  disabled: boolean;
  dataset: Record<string, string>;
  children: unknown[];
  addEventListener: (type: string, fn: unknown) => void;
}

/** The History view's fetch path as the page runs it: the served script's real shared regions
 * (format, labels, view-model, err-message, panel-build) and the whole history module plus its
 * drill-down half in one function scope, with stand-ins only for the page primitives those
 * regions do not carry ($, recall, store, icon, lastStatus, markActive, errorPanel, getJson).
 * The getJson stand-in returns the document handleHistory actually served for the ask and
 * records the ask's path, so the test pins both the query the page builds and the render of
 * what the server answers to it. */
function historyViewScope(recalled: Record<string, string>, served: unknown) {
  const paths: string[] = [];
  const els: Record<string, ViewEl> = {};
  const $ = (id: string) => (els[id] ||= {
    value: "", innerHTML: "", textContent: "", style: {}, disabled: false, dataset: {}, children: [],
    addEventListener: () => {},
  });
  const code = [
    ESC_LINE,
    clientRegion("format"),
    clientRegion("labels"),
    clientRegion("view-model"),
    clientRegion("err-message"),
    clientRegion("panel-build"),
    clientRegion("history-detail"),
    GUI_CLIENT_HISTORY_JS,
    "return { fetchHistory };",
  ].join("\n");
  const keys = ["recall", "store", "$", "icon", "lastStatus", "markActive", "errorPanel", "getJson"];
  const run = new Function(...keys, code) as (...args: unknown[]) => { fetchHistory(): Promise<void> };
  const scope = run(
    (key: string) => recalled[key] ?? null,
    noopStore,
    $,
    iconStub,
    null,
    noopMarkActive,
    (title: string) => "<div class='empty'>" + title + "</div>",
    async (path: string) => { paths.push(path); return served; },
  );
  return { scope, paths, els };
}

/** One painted <tr> segment: the table's rows are the assertions' scope, so a cell check never
 * passes on a sibling row's identical figure. The split strips each "<tr" delimiter; the finder
 * needle matches a cell inside the segment. */
function rowSegment(html: string, needle: string): string {
  const seg = html.split("<tr").find((s) => s.includes(needle));
  assert.ok(seg !== undefined, "the painted row carrying " + needle);
  return seg!;
}

// The client's duration, token, dollar and escape formatters, restated from the format region's
// documented contract (seconds under two minutes, minutes under two hours, hours above; the
// token buckets at 10k and 1M; the escape map of the served script's esc) — the test's own
// copies, keyed on the served row's or entry's own figures, so an expected cell never comes
// from running the code under test.
function durLabel(ms: number | null): string {
  if (ms === null) return "—";
  const sec = Math.round(ms / 1000);
  if (sec < 120) return sec + "s";
  const min = Math.round(ms / 60000);
  if (min < 120) return min + "m";
  return (ms / 3600000).toFixed(1) + "h";
}
function tokLabel(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + "M";
  if (n >= 10_000) return (n / 1000).toFixed(1) + "k";
  return String(n || 0);
}
function usdLabel(n: number): string {
  return "$" + n.toFixed(2);
}
// formatTimestamp's local "YYYY-MM-DD HH:MM:SS" stamp, restated from datetime.ts's contract —
// keyed on the served row's ts, so the When tooltip's tie checks the served time against the
// seed's own instant rather than against the row's (possibly missing) time field.
function timeLabel(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
function escLabel(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

test("the served count document paints the History table row for row", async () => {
  const repo = await seededHistoryRepoWithModelRun();
  const doc = (await serveHistory(repo, "?n=50&summary=1")) as CountDoc;
  const { scope, paths, els } = historyViewScope({}, doc);
  await scope.fetchHistory();
  // The ask the page builds is the shape the serve answered, summary flag and all.
  assert.deepEqual(paths, ["/api/history?n=50&summary=1"], "the fetch ask");
  const html = els["histbody"]!.innerHTML;
  // One row per served row, in the served (newest-first) order.
  assert.equal(doc.rows.length, 4, "the seed's four runs");
  assert.deepEqual(doc.rows.map((r) => [r.role, r.run]), [["feature", 8], ["bugfix", 9], ["clean", 3], ["feature", 7]]);
  assert.equal((html.match(/class='num c-usage muted'/g) ?? []).length, 4, "one usage cell per served row");
  assert.ok(html.indexOf("#8") < html.indexOf("#9") && html.indexOf("#9") < html.indexOf("#3") && html.indexOf("#3") < html.indexOf("#7"),
    "the rows paint newest first, the served order");
  // Every cell carries the served row's own field, checked inside that row's own segment: the
  // role label (the seeded ids carry no ROLE_LABELS entry, so the label is the id), the "#run"
  // number, the When tooltip's served time, the model selector in its clamp cell (the muted dash
  // for a null model), the detail clamp cell, the duration cell (the served span, or the em dash
  // for an unpaired start), and the usage cell (the row's own usage string, or the dash for an
  // empty one).
  for (const [i, row] of doc.rows.entries()) {
    const seg = rowSegment(html, "<td class='c-run num muted'>#" + row.run + "</td>");
    const at = "the " + row.role + " #" + row.run + " row";
    const seed = SEED_ROWS[i]!;
    // The served document's own fields tie to the seed's inputs — the drift guard: a renamed or
    // dropped field reads undefined here and fails, where the painted-cell checks below would
    // only degrade symmetrically.
    assert.equal(row.ts, seed.ts, at + "'s served ts is the seed's run_end instant");
    assert.equal(row.time, timeLabel(seed.ts), at + "'s served time stamps the seed's instant");
    assert.equal(row.result, seed.result, at + "'s served result is the seed's");
    assert.equal(row.detail, seed.detail, at + "'s served detail is the seed's");
    assert.equal(row.model, seed.model, at + "'s served model is the seed's");
    assert.equal(row.durationMs, seed.durationMs, at + "'s served span is the seed's paired span");
    assert.equal(row.usage, seed.usage, at + "'s served usage figures are the seed's");
    // The painted cells carry the served row's own field: the role label (the seeded ids carry
    // no ROLE_LABELS entry, so the label is the id), the "#run" number, the When tooltip's
    // served time, the model selector in its clamp cell (the muted dash for a null model), the
    // detail clamp cell, the duration cell (the served span, or the em dash for an unpaired
    // start), and the usage cell (the row's own usage string, or the dash for an empty one).
    assert.ok(seg.includes("<td class='mono'>" + row.role + "</td>"), at + "'s role cell");
    assert.ok(seg.includes("<td title='" + row.time + "'>"), at + "'s When tooltip carries the served time");
    const modelCell = row.model === null
      ? "<td class='c-model'><span class='clamp1' title=''><span class='muted'>—</span></span></td>"
      : "<td class='c-model'><span class='clamp1' title='" + row.model + "'>" + row.model + "</span></td>";
    assert.ok(seg.includes(modelCell), at + "'s model cell carries the served selector (or its dash)");
    const detailCell = row.detail === ""
      ? "<td class='c-detail'><span class='clamp2' title=''><span class='muted'>—</span></span></td>"
      : "<td class='c-detail'><span class='clamp2' title='" + row.detail + "'>" + row.detail + "</span></td>";
    assert.ok(seg.includes(detailCell), at + "'s detail cell carries the served detail (or its dash)");
    assert.ok(seg.includes("<td class='num c-dur'>" + durLabel(row.durationMs) + "</td>"), at + "'s duration cell");
    assert.ok(seg.includes("<td class='num c-usage muted'>" + (row.usage || "—") + "</td>"), at + "'s usage cell");
  }
  // The unpaired rows' painted duration cells are the em dash, never NaN.
  assert.doesNotMatch(html, /NaN/);
});

test("the served summary fold paints the Summary table's role rows and total", async () => {
  const repo = await seededHistoryRepoWithModelRun();
  const doc = (await serveHistory(repo, "?n=50&summary=1")) as CountDoc;
  const { scope, els } = historyViewScope({ "hist-mode": "summary" }, doc);
  await scope.fetchHistory();
  const html = els["histbody"]!.innerHTML;
  assert.ok(html.includes(">Role</th>"), "the summary table's header");
  // One row per served summary.roles entry (plain string order) plus the total row.
  assert.equal(doc.summary.roles.length, 3);
  assert.equal((html.match(/<tr/g) ?? []).length, 1 + doc.summary.roles.length + 1, "header, role rows and the total");
  for (const entry of doc.summary.roles) {
    const seg = rowSegment(html, "<td class='mono'>" + entry.role + "</td>");
    const at = "the " + entry.role + " summary row";
    assert.ok(seg.includes("<td class='num'>" + entry.runs + "</td>"), at + "'s runs cell");
    assert.ok(seg.includes("<td class='num'>" + entry.changes + "</td>"), at + "'s merged cell");
    assert.ok(seg.includes("<td class='num'>" + entry.none + "</td>"), at + "'s none cell");
    assert.ok(seg.includes("<td class='num'>" + entry.refused + "</td>"), at + "'s refused cell");
    assert.ok(seg.includes("<td class='num'>" + entry.problems + "</td>"), at + "'s problems cell");
    assert.ok(seg.includes("<td class='num'>" + tokLabel(entry.tokens) + "</td>"), at + "'s tokens cell");
    assert.ok(seg.includes("<td class='num'>" + usdLabel(entry.costUsd) + "</td>"), at + "'s cost cell");
    // The Last change cell: the served lastChangeTs ages when the role changed, dashes when null.
    if (entry.lastChangeTs === null) assert.ok(seg.includes("<td>—</td>"), at + "'s dashed last-change cell");
    else assert.match(seg, /<td>[^<]*ago<\/td>/, at + "'s aging last-change cell");
  }
  // The total row rides the served total's own figures, marked as the total.
  assert.ok(html.includes("<tr class='hist-total'>"), "the total row's marker");
  const totalSeg = rowSegment(html, "<td class='mono'>total</td>");
  assert.ok(totalSeg.includes("<td class='num'>" + doc.summary.total.runs + "</td>"), "the total row's runs cell");
  assert.ok(totalSeg.includes("<td class='num'>" + tokLabel(doc.summary.total.tokens) + "</td>"), "the total row's tokens cell");
  assert.ok(totalSeg.includes("<td class='num'>" + usdLabel(doc.summary.total.costUsd) + "</td>"), "the total row's cost cell");
  // The feature role's fold ties to the seed: two changed runs, the eighth's tokens plus the
  // fixture's, both costs.
  const feature = doc.summary.roles.find((r) => r.role === "feature")!;
  assert.equal(feature.runs, 2);
  assert.equal(feature.changes, 2);
  assert.equal(feature.tokens, EIGHTH_TOKENS + 2400);
  assert.equal(feature.costUsd, EIGHTH_COST_USD + 0.02);
});

test("the served modelSummary paints the By model table with the null bucket last", async () => {
  const repo = await seededHistoryRepoWithModelRun();
  const doc = (await serveHistory(repo, "?n=50&summary=1")) as CountDoc;
  const { scope, els } = historyViewScope({ "hist-mode": "models" }, doc);
  await scope.fetchHistory();
  const html = els["histbody"]!.innerHTML;
  assert.ok(html.includes(">Model</th>"), "the By model table's header");
  // The served models: the named selector first (its label cell a chip button addressed by the
  // selector), the null bucket last reading "(unknown)".
  assert.deepEqual(doc.modelSummary.models.map((m) => m.model), [EIGHTH_MODEL, null]);
  assert.ok(html.includes("data-histmodel='" + EIGHTH_MODEL + "'>" + EIGHTH_MODEL + "</button>"), "the model chip button carries the served selector");
  assert.ok(html.includes("<td class='mono'>(unknown)</td>"), "the null bucket's label");
  for (const entry of doc.modelSummary.models) {
    const seg = entry.model === null
      ? rowSegment(html, "<td class='mono'>(unknown)</td>")
      : rowSegment(html, "data-histmodel='" + entry.model + "'>");
    const at = "the " + (entry.model ?? "(unknown)") + " model row";
    assert.ok(seg.includes("<td class='num'>" + entry.runs + "</td>"), at + "'s runs cell");
    assert.ok(seg.includes("<td class='num'>" + entry.changes + "</td>"), at + "'s merged cell");
    assert.ok(seg.includes("<td class='num'>" + tokLabel(entry.tokens) + "</td>"), at + "'s tokens cell");
    assert.ok(seg.includes("<td class='num'>" + usdLabel(entry.costUsd) + "</td>"), at + "'s cost cell");
  }
  // The named bucket's fold ties to the seed: the one model-carrying run.
  const named = doc.modelSummary.models[0]!;
  assert.equal(named.runs, 1);
  assert.equal(named.changes, 1);
  assert.equal(named.tokens, EIGHTH_TOKENS);
  assert.equal(named.costUsd, EIGHTH_COST_USD);
  // The total row rides the same figures' sum.
  assert.ok(html.includes("<tr class='hist-total'>"), "the total row rides the table");
  const totalSeg = rowSegment(html, "<td class='mono'>total</td>");
  assert.ok(totalSeg.includes("<td class='num'>" + doc.modelSummary.total.runs + "</td>"), "the total row's runs cell");
  assert.ok(totalSeg.includes("<td class='num'>" + tokLabel(doc.modelSummary.total.tokens) + "</td>"), "the total row's tokens cell");
});

test("the served window document paints its rows and no note when covered", async () => {
  const repo = await seededHistoryRepo();
  const now = Date.now();
  seedWindowedHistory(repo, now);
  const doc = (await serveHistory(repo, "?sinceMs=3600000&summary=1")) as WindowDoc;
  const { scope, paths, els } = historyViewScope({ "hist-since": "1h" }, doc);
  await scope.fetchHistory();
  // The toolbar's window key turns the ask into the trailing-window shape the serve answered.
  assert.deepEqual(paths, ["/api/history?sinceMs=3600000&summary=1"], "the window ask");
  const html = els["histbody"]!.innerHTML;
  // The served window's rows: the two runs whose ends sit inside the last hour, newest first.
  assert.equal(doc.covered, true, "the windowed fixture's two-day-old run_end lies before the cutoff and proves the window covered");
  assert.equal(doc.note, "");
  assert.deepEqual(doc.rows.map((r) => [r.role, r.run]), [["feature", 3], ["clean", 2]]);
  const feature = doc.rows[0]!;
  const clean = doc.rows[1]!;
  assert.equal(feature.durationMs, 20 * 60_000, "the windowed feature's paired span");
  assert.equal(clean.durationMs, 5 * 60_000, "the windowed clean's paired span");
  assert.equal(feature.usage, WINDOW_USAGE, "the windowed row's usage figures");
  // The served window rows tie to the windowed fixture's own inputs: the run_end instants the
  // seed placed at 10m and 45m ago, their results and details, and their starts' absent models.
  assert.equal(feature.ts, now - 10 * 60_000);
  assert.equal(clean.ts, now - 45 * 60_000);
  assert.equal(feature.time, timeLabel(feature.ts));
  assert.equal(clean.time, timeLabel(clean.ts));
  assert.equal(feature.result, "changed");
  assert.equal(clean.result, "no_change");
  assert.equal(feature.detail, "new work");
  assert.equal(clean.detail, "tidied");
  assert.equal(feature.model, null, "the windowed starts carry no model");
  assert.equal(clean.model, null);
  const fSeg = rowSegment(html, "<td class='c-run num muted'>#3</td>");
  const cSeg = rowSegment(html, "<td class='c-run num muted'>#2</td>");
  assert.ok(html.indexOf("#3") < html.indexOf("#2"), "the windowed rows paint newest first");
  assert.ok(fSeg.includes("<td class='num c-dur'>" + durLabel(feature.durationMs) + "</td>"), "the windowed feature's duration cell");
  assert.ok(cSeg.includes("<td class='num c-dur'>" + durLabel(clean.durationMs) + "</td>"), "the windowed clean's duration cell");
  assert.ok(fSeg.includes("<td class='num c-usage muted'>" + WINDOW_USAGE + "</td>"), "the windowed feature's usage cell");
  assert.ok(cSeg.includes("<td class='num c-usage muted'>—</td>"), "the usage-less row's dashed usage cell");
  // A covered window serves the empty note, so no note paragraph paints above the table.
  assert.ok(!html.includes("window-note"), "a covered window paints no window note");
});

test("the served sparse-window note paints above the table", async () => {
  // A fresh repo's log cannot prove it covers the window's start (its only event sits inside
  // the window, so older events may have rotated out): the serve carries covered false and the
  // shared SPARSE_WINDOW_NOTE, and the view paints that served note above the rows.
  const repo = makeRepo();
  const ts = Date.now() - 30 * 60_000;
  writeEvents(repo, [
    { ts, loop: "feature", type: "run_end", run: 1, result: "changed" }, // retired-name-ok: legacy event field in a fixture
  ]);
  const doc = (await serveHistory(repo, "?sinceMs=3600000&summary=1")) as WindowDoc;
  const { scope, paths, els } = historyViewScope({ "hist-since": "1h" }, doc);
  await scope.fetchHistory();
  assert.deepEqual(paths, ["/api/history?sinceMs=3600000&summary=1"], "the window ask");
  assert.equal(doc.covered, false, "the log's only event lies inside the window");
  assert.equal(doc.note, SPARSE_WINDOW_NOTE);
  const row = doc.rows[0]!;
  assert.equal(row.ts, ts, "the served row is the seed's event");
  assert.equal(row.result, "changed");
  const html = els["histbody"]!.innerHTML;
  // The page escapes the painted note (the served script's esc map), so the expected paragraph
  // is the served note's escaped form — keyed on the served doc's own note field.
  assert.ok(html.includes("<p class='muted window-note'>" + escLabel(doc.note) + "</p>"), "the painted note carries the served note verbatim");
  const seg = rowSegment(html, "<td class='c-run num muted'>#1</td>");
  assert.ok(seg.includes("<td class='mono'>feature</td>"), "the windowed row still paints beside the note");
});
