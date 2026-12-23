// The Failures view's flake-quarantine View button, joined both ways: the fetch the row's first
// click actually records — GET /api/quarantine-show?test=<encoded path> — is fed into the very
// handleQuarantineShow the route table names (src/gui/gui-routes.ts), over a seeded root, and the
// documents the handler serves are answered back into the rig's getJson stand-in so the real
// quarantineViewClick paints the served detail text as the opened row's body and the served miss
// as its error line. Each half is pinned in isolation elsewhere — the card's markup and the
// arm/disarm contract against stand-ins (test/gui-client-report.test.ts's quarantineViewClick
// test), the GET /api/failures render join (test/gui-client-failures-payload.test.ts), the
// POST twin's seam join (test/gui-client-failures-release-payload.test.ts), the handler's
// seeded-root shapes (test/gui-quarantine.test.ts) — but no test feeds a recorded View fetch into
// the handler or answers the served document back into the rig: a rename of the arm's path, of
// the `test` query field, of the served `text`, or of the served `ok`/`message` ships green while
// the View control deadens, opens an empty row, or paints "undefined" where the served detail
// belongs. This file reddens instead. It creates one new test file: no src, no existing test.

import test from "node:test";
import assert from "node:assert/strict";
import { handleQuarantineShow } from "../src/gui/gui-endpoint-commands.js";
import { handleFailures } from "../src/gui/gui-report-endpoints.js";
import { buildGuiRoutes } from "../src/gui/gui-routes.js";
import { loadQuarantine } from "../src/review/known-flakes.js";
import { quarantinePath } from "../src/paths.js";
import { captureJson, type Captured } from "./fakes/fake-res.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";
import { GUI_CLIENT_REPORT_CHART_JS } from "../src/ui/gui/gui-client-report-chart.js";
import { GUI_CLIENT_REPORT_JS } from "../src/ui/gui/gui-client-report.js";
import { GUI_CLIENT_REPORT_VIEWS_JS } from "../src/ui/gui/gui-client-report-views.js";
import {
  clientRegion, ESC_LINE, iconStub, identityMarkdown, errorPanelDiv,
  noopRecall, noopStore, noopMarkActive, byId,
} from "./helpers/gui-client-scope.js";

// The arm's ask and the handler's contract sentences, hand-written — never copied from a
// response the code under test produced. The recorded fetch is the encoded row's test path
// (encodeURIComponent leaves "/" as %2F); the miss names the test the handler was asked for;
// the hit's first line is renderQuarantineDetail's own heading form for the oldest-first
// numbering (the seed's test/A.test.ts is the older of the two, so it holds position 1).
const SHOW_URL_A = "/api/quarantine-show?test=test%2FA.test.ts";
const SHOW_URL_B = "/api/quarantine-show?test=test%2FB.test.ts";
const HIT_FIRST_LINE = "quarantined test 1: test/A.test.ts";
const MISS_MESSAGE = "not in the flake quarantine: test/Ghost.ts";

// The served esc() contract (GUI_CLIENT_JS's esc line): the five HTML entities. Mirrored here so
// an assertion can escape a served value the way the card's render escapes it.
const escHtml = (s: string): string =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

interface StandInEl {
  dataset: Record<string, string>;
  innerHTML: string;
  addEventListener(type: string, fn: (ev: unknown) => void): void;
}

interface ViewButton {
  dataset: Record<string, string>;
}

// One structured quarantine row of the served fold — the shape handleFailures' quarantine
// section carries (test/gui-client-failures-payload.test.ts's ServedQuarantine rows).
interface FoldRow {
  position: number;
  test: string;
  detail: string;
  bug: string;
}

// A fresh seeded root per test: the release twin's seed shape — test/A.test.ts five days old
// with count 2 (old enough for quarantineWarning), test/B.test.ts one hour old — in the
// { tests: [...] } shape loadQuarantine reads.
function seedRoot(): string {
  const root = makeRepo();
  const now = Date.now();
  writeFileDeep(
    quarantinePath(root),
    JSON.stringify({ tests: [
      { test: "test/A.test.ts", firstSeen: now - 5 * 86_400_000, lastSeen: now, count: 2, bug: "" },
      { test: "test/B.test.ts", firstSeen: now - 3_600_000, lastSeen: now, count: 1, bug: "" },
    ] }),
  );
  return root;
}

// The store read back: the tests loadQuarantine names, sorted so an assertion reads as a set.
function storeTests(root: string): string[] {
  return loadQuarantine(root).map((e) => e.test).sort();
}

// The card's own slice of the painted body. The digest article above it is not the card, and its
// markdown may carry its own list markup, so a whole-body assertion would read the digest.
function quarantineCard(html: string): string {
  const i = html.indexOf("<h2>Flake quarantine</h2>");
  return i < 0 ? "" : html.slice(i);
}

// The payload-seam serve idiom for the GET: the recorded URL parsed exactly as the route table
// parses the incoming target — handleQuarantineShow(target.searchParams, res, root) in
// src/gui/gui-routes.ts; the handler reads no request object, so there is no body for fakeReq
// to carry — through captureJson over the seeded root.
function serveShow(root: string, recordedUrl: string): Promise<{ captured: Captured; data: unknown }> {
  const search = new URL(recordedUrl, "http://gui.local").searchParams;
  return captureJson((res) => handleQuarantineShow(search, res, root));
}

// One macrotask turn: the whole open chain — the answered fetch, the arm's repaint, and the
// repaint's own /api/failures fetch — rides microtasks only, so this drains it.
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

interface ViewRig {
  buttons: Record<string, ViewButton>;
  showUrls: string[];
  failuresUrls: string[];
  setView(button: ViewButton | null): void;
  click(): void;
  // Resolve the pending quarantine-show fetch with the served document.
  answer(doc: unknown): void;
  // The repaint's quarantine fold, when the arm pins it: the card's stale-open guard drops an
  // open row whose test the fold no longer lists, and the miss arm's test is by definition one
  // the handler cannot find — so that arm paints over a fold listing it (the served row shape
  // the failures-payload test pins). Absent means the repaint rides the real handleFailures.
  pinRows(rows: FoldRow[]): void;
  fetchFailures(): Promise<void>;
  cardHtml(): string;
}

// The Failures chain test/gui-client-failures-release-payload.test.ts builds — ESC_LINE, the
// panel-build and err-message regions, the chart, report and views blobs — plus the report
// seams' stand-ins, so the real quarantineViewClick, detailBodyHtml and fetchView run inside the
// chain — with the real format region in place of the reportFormatStubs/workSplit stand-ins,
// because the open row's detail paints through the format region's own detailBodyHtml (a stub
// set carrying the region's names would redeclare them: a parameter and a body const of one
// name are a SyntaxError). The getJson stand-in is the record-and-answer shape: a
// /api/quarantine-show ask is recorded and left pending until the test answers the served
// document back (the View arm's open/close toggle makes the release twin's
// mutable-state-plus-refire shape unusable here — a refire on the open row would collapse
// it), and every other ask — the view's own fetch and each repaint — routes through the
// real handleFailures over the seeded root, so the open row's detail paints on a card the
// handler's own document rebuilt.
function viewRig(root: string): ViewRig {
  const els: Record<string, StandInEl> = {};
  let clickHandler: ((ev: unknown) => void) | null = null;
  for (const id of ["report", "failures", "usagebody", "failbody", "usagewindow",
    "failwindow", "usagerole", "failrole"]) {
    els[id] = {
      dataset: {}, innerHTML: "",
      addEventListener(type, fn) {
        if (type === "click" && id === "failures") clickHandler = fn;
      },
    };
  }
  // The card's View buttons as the rig's clickClosest stand-in hands them to wireClicks: the
  // two seeded rows plus the Ghost the miss arm addresses.
  const buttons: Record<string, ViewButton> = {
    "test/A.test.ts": { dataset: { test: "test/A.test.ts" } },
    "test/B.test.ts": { dataset: { test: "test/B.test.ts" } },
    "test/Ghost.ts": { dataset: { test: "test/Ghost.ts" } },
  };
  let viewButton: ViewButton | null = null;
  const showUrls: string[] = [];
  const failuresUrls: string[] = [];
  let answerNext: ((doc: unknown) => void) | null = null;
  let pinnedRows: FoldRow[] | null = null;
  const inject: Record<string, unknown> = {
    document: { getElementById: byId(els) },
    $: byId(els),
    markActive: noopMarkActive,
    recall: noopRecall,
    store: noopStore,
    lastStatus: null,
    getJson: async (url: string) => {
      if (url.startsWith("/api/quarantine-show")) {
        showUrls.push(url);
        return new Promise<unknown>((resolve) => { answerNext = resolve; });
      }
      failuresUrls.push(url);
      if (pinnedRows !== null) {
        return { markdown: "", quarantine: { warning: null, rows: pinnedRows } };
      }
      const qi = url.indexOf("?");
      const query = qi < 0 ? "" : url.slice(qi + 1);
      const { data } = await captureJson((res) => handleFailures(new URLSearchParams(query), res, root));
      return data;
    },
    errorPanel: errorPanelDiv,
    clickClosest: (_ev: unknown, sel: string) =>
      sel === "[data-action='quarantine-view']" ? viewButton : null,
    renderMarkdown: identityMarkdown,
    icon: iconStub,
    // The release arm is not this file's subject; its branch only runs when clickClosest finds
    // a release button, which this rig's stand-in never does. The stand-in keeps the chain's
    // reference resolvable and would paint a stray message if it ever ran.
    postAction: (_path: string, _body: unknown, pick: (d: unknown) => unknown) => pick({ message: "ok" }),
    showFlash: () => {},
  };
  const keys = Object.keys(inject);
  const chain = [
    ESC_LINE, clientRegion("format"), clientRegion("panel-build"), clientRegion("err-message"),
    GUI_CLIENT_REPORT_CHART_JS, GUI_CLIENT_REPORT_JS, GUI_CLIENT_REPORT_VIEWS_JS,
  ].join("\n");
  const run = new Function(...keys, `${chain}\nreturn { fetchFailures };`) as
    (...args: unknown[]) => { fetchFailures(): Promise<void> };
  const { fetchFailures } = run(...keys.map((k) => inject[k]));
  const cardHtml = (): string => els.failbody!.innerHTML;
  return {
    buttons, showUrls, failuresUrls,
    setView: (button: ViewButton | null): void => { viewButton = button; },
    click: (): void => { clickHandler!({}); },
    answer: (doc: unknown): void => {
      const resolve = answerNext;
      assert.ok(resolve !== null, "a quarantine-show fetch is pending");
      answerNext = null;
      resolve!(doc);
    },
    pinRows: (rows: FoldRow[]): void => {
      pinnedRows = rows;
    },
    fetchFailures,
    cardHtml,
  };
}

// Drive one View click the way wireClicks does: set the rig's View button, click, and serve the
// recorded URL through the handler, answering the served document back. Returns the served
// document so each arm can assert on it.
async function viewRow(rig: ViewRig, root: string, button: ViewButton): Promise<unknown> {
  rig.setView(button);
  rig.click();
  const recorded = rig.showUrls[rig.showUrls.length - 1];
  assert.ok(recorded !== undefined, "the click recorded a fetch");
  const served = await serveShow(root, recorded!);
  rig.answer(served.data);
  await settle();
  return served.data;
}

test("the View button's first click records exactly the fetch the route table names", async () => {
  const root = seedRoot();
  const rig = viewRig(root);
  await rig.fetchFailures();
  assert.deepEqual(rig.failuresUrls, ["/api/failures?days=14"], "the view asked the day form first");
  rig.setView(rig.buttons["test/A.test.ts"]!);
  rig.click();
  assert.equal(rig.showUrls.length, 1, "the first click records exactly one fetch");
  assert.deepEqual(rig.showUrls, [SHOW_URL_A], "the recorded fetch is the encoded row's test path");
  // The recorded path is the route table's lookup key under the GET method the arm uses.
  const keys = Object.keys(buildGuiRoutes(root, null));
  assert.ok(keys.includes("GET /api/quarantine-show"), "the route table names the key");
  assert.ok(keys.includes("GET " + SHOW_URL_A.split("?")[0]!), "the recorded ask resolves to a table key");
  // The arm disarms on an empty data-test before fetching, so the join never feeds the
  // handler's 400 ask (that arm stays pinned in test/gui-quarantine.test.ts).
  rig.setView({ dataset: { test: "" } });
  rig.click();
  assert.equal(rig.showUrls.length, 1, "a blank row disarms without fetching");
  rig.answer({}); // drain the pending ask so the rig ends clean
});

test("the recorded fetch serves through the very handler: the hit's position, test and rendered text, the miss naming the absent test", async () => {
  const root = seedRoot();
  const rig = viewRig(root);
  await rig.fetchFailures();
  await viewRow(rig, root, rig.buttons["test/A.test.ts"]!);
  await viewRow(rig, root, rig.buttons["test/Ghost.ts"]!);
  assert.equal(rig.showUrls.length, 2, "one fetch per opened row");
  assert.deepEqual(rig.showUrls, [SHOW_URL_A, "/api/quarantine-show?test=test%2FGhost.ts"]);

  // The hit, served from the seed: position 1 is the oldest-first numbering of the shared
  // quarantineRows sort (A is five days old, B one hour), the reply echoes the path it was
  // addressed by, and the text is renderQuarantineDetail's output for the entry — the whole test
  // path on the first line, the seed's own flake count and filed-bug state on the next two. The
  // ages are wall-clock phrases, so they are matched by shape, never by value; the seed carries
  // no failing output, so the render's tail branch stays out of the text.
  const hit = await serveShow(root, SHOW_URL_A);
  assert.equal(hit.captured.status, 200);
  const body = hit.data as { position: number; test: string; text: string };
  assert.equal(body.position, 1, "the older seeded entry holds position 1");
  assert.equal(body.test, "test/A.test.ts");
  const lines = body.text.split("\n");
  assert.equal(lines[0], HIT_FIRST_LINE);
  assert.match(lines[1] ?? "", /^first seen \S+ ago, last seen \S+ ago, 2 flakes$/);
  assert.equal(lines[2], "not filed");
  assert.equal(lines.includes("failing output:"), false, "the seed carries no failing output");

  // The miss: a name not in the quarantine answers 200 ok:false naming it — and the read wrote
  // nothing, so the store still holds exactly the two seeded tests.
  const miss = await serveShow(root, "/api/quarantine-show?test=test%2FGhost.ts");
  assert.equal(miss.captured.status, 200);
  assert.deepEqual(miss.data, { ok: false, message: MISS_MESSAGE });
  assert.deepEqual(storeTests(root), ["test/A.test.ts", "test/B.test.ts"], "the read wrote nothing");
});

test("the served hit answers back into the rig: the open row's detail block holds the served text, and a second click collapses without fetching", async () => {
  const root = seedRoot();
  const rig = viewRig(root);
  await rig.fetchFailures();
  const served = await viewRow(rig, root, rig.buttons["test/A.test.ts"]!);
  const text = (served as { text: string }).text;
  // The served hit's text field is the paint's whole content: a rename degrades the render to
  // esc(undefined) — the string "undefined" — which the includes check below would read as a
  // match, so the field's presence is asserted before it is compared.
  assert.equal(typeof text, "string", "the hit's served document carries the text field");
  const card = quarantineCard(rig.cardHtml());
  // The real detailBodyHtml paints the served text in the shared <pre class='mono'>, escaped,
  // under the opened row only: A's list item holds it, B's does not.
  assert.ok(card.includes("<pre class='mono'>" + escHtml(text) + "</pre>"), "the served text paints as the row's body");
  const [head, rowA, rowB] = card.split("<li>");
  assert.ok(head !== undefined && rowB !== undefined);
  assert.ok(rowA!.includes("<pre class='mono'>"), "the detail paints under its own row");
  assert.equal(rowB!.includes("<pre"), false, "the other row stays closed");

  // A second click on the open row collapses it: the detail block is gone after the repaint and
  // no second fetch was recorded.
  rig.setView(rig.buttons["test/A.test.ts"]!);
  rig.click();
  await settle();
  assert.equal(rig.showUrls.length, 1, "collapsing fetches nothing");
  assert.equal(quarantineCard(rig.cardHtml()).includes("<pre"), false, "the collapsed row paints no detail");
});

test("a View click on another row closes the open one and opens that, and the served miss paints as the row's error line", async () => {
  const root = seedRoot();
  const rig = viewRig(root);
  await rig.fetchFailures();
  await viewRow(rig, root, rig.buttons["test/A.test.ts"]!);
  const servedB = await viewRow(rig, root, rig.buttons["test/B.test.ts"]!) as { text: string };
  assert.equal(typeof servedB.text, "string", "the hit's served document carries the text field");
  // One row open at a time: B's served detail paints, exactly one detail block is on the card
  // (A's is gone), and each opened row recorded one fetch — the second row's ask is the
  // encoded B path.
  const cardB = quarantineCard(rig.cardHtml());
  assert.ok(cardB.includes("<pre class='mono'>" + escHtml(servedB.text) + "</pre>"), "B's served text paints");
  assert.equal(cardB.split("<pre").length - 1, 1, "one row open at a time — A's detail is gone");
  assert.deepEqual(rig.showUrls, [SHOW_URL_A, SHOW_URL_B], "one fetch per opened row");

  // The miss arm: the served ok:false document answers back, and the arm reads its message as
  // the body's error — the empty-state block holds the served miss message, and no row holds a
  // detail block. The repaint's fold is pinned to list the miss's test: the card's stale-open
  // guard drops an open row the fold no longer lists, and the handler's miss is by definition a
  // test it cannot find in the store the fold reads — the product's own race (a release landing
  // between the two reads) is the only way both hold, and the pin stands in for it.
  rig.pinRows([
    { position: 1, test: "test/A.test.ts", detail: "first seen 5d ago — not filed", bug: "" },
    { position: 2, test: "test/B.test.ts", detail: "first seen 1h ago — not filed", bug: "" },
    { position: 3, test: "test/Ghost.ts", detail: "first seen 1h ago — not filed", bug: "" },
  ]);
  const ghost = await viewRow(rig, root, rig.buttons["test/Ghost.ts"]!);
  assert.deepEqual(ghost, { ok: false, message: MISS_MESSAGE });
  const cardGhost = quarantineCard(rig.cardHtml());
  assert.ok(cardGhost.includes("<div class='empty'>" + escHtml(MISS_MESSAGE) + "</div>"),
    "the served miss message paints as the row's error line");
  assert.equal(cardGhost.includes("<pre"), false, "the miss opens no detail block");
  assert.equal(rig.showUrls.length, 3, "the miss arm fetched once");

  // Every repaint rode the real endpoint's day form — the card the detail paints on was asked
  // of the live endpoint each time (the miss arm's fold is the pin above, its URL still the
  // real one).
  for (const url of rig.failuresUrls) {
    assert.equal(url, "/api/failures?days=14", "the view asked the day form of the endpoint");
  }
});
