import test from "node:test";
import assert from "node:assert/strict";
import { handleFailures } from "../src/gui/gui-report-endpoints.js";
import { eventsLogPath, quarantinePath } from "../src/paths.js";
import { initProject } from "../src/init/init.js";
import { captureJson } from "./fakes/fake-res.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { writeLogLines } from "./fixtures/log-fixtures.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";
import { atLocalTs as atNoon } from "./helpers/oracles.js";
import { GUI_CLIENT_REPORT_CHART_JS } from "../src/ui/gui/gui-client-report-chart.js";
import { GUI_CLIENT_REPORT_JS } from "../src/ui/gui/gui-client-report.js";
import { GUI_CLIENT_REPORT_VIEWS_JS } from "../src/ui/gui/gui-client-report-views.js";
import {
  clientRegion, ESC_LINE, iconStub, reportFormatStubs, identityMarkdown, errorPanelDiv,
  noopClickClosest, noopStore, noopMarkActive, byId,
} from "./helpers/gui-client-scope.js";

// The dashboard's Failures view, joined to the document /api/failures actually serves: each of
// the endpoint's four asks (team day, role-scoped day, trailing-window, empty-window) is served
// through handleFailures over a seeded fixture repo, then painted through the view's real fetch
// path — the same module chain and stand-in injection the release-arm test uses — with the
// getJson stand-in returning the served document. Every assertion reads a named field of the
// served document (its markdown lines, its quarantine warning and rows), so a form of the
// endpoint forgetting the quarantine fold or a field the card reads renamed or dropped reddens
// this file instead of silently degrading the view. The since form's quarantine fold is the join
// no existing pin covers: test/gui-report.test.ts pins the day form's quarantine rows only, and
// its window loop asserts markdown alone.

interface ServedQuarantine {
  warning: string | null;
  rows: { position: number; test: string; detail: string; bug: string }[];
}

interface ServedFailuresDoc {
  markdown: string;
  quarantine: ServedQuarantine;
}

interface StandInEl {
  dataset: Record<string, string>;
  innerHTML: string;
  addEventListener(type: string, fn: (ev: unknown) => void): void;
}

// Serve one ask of the endpoint through the fake response and hand back the parsed document.
async function serveFailures(
  query: string,
  root: string,
): Promise<{ status?: number; doc: ServedFailuresDoc }> {
  const { captured, data } = await captureJson((res) => handleFailures(new URLSearchParams(query), res, root));
  return { status: captured.status, doc: data as ServedFailuresDoc };
}

// The seed repo's four events: a feature run_end with tokens and cost, a bugfix error run, a
// merged event, and a steward no_change — the day-form digest test's seed in test/gui-report.
// test/gui-report.test.ts's failures seed, with the same legacy `loop` field the collector reads.
const repo = makeRepo();
await initProject(repo, "failures payload test");
writeLogLines(eventsLogPath(repo), [
  JSON.stringify({ ts: atNoon(3), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 500, costUsd: 0.25 }), // retired-name-ok: legacy event field in a fixture
  JSON.stringify({ ts: atNoon(3), loop: "bugfix", type: "run_end", run: 2, result: "error", error: "pi exited 1" }), // retired-name-ok: legacy event field in a fixture
  JSON.stringify({ ts: atNoon(1), loop: "feature", type: "merged", commit: "abc", summary: "x" }), // retired-name-ok: legacy event field in a fixture
  JSON.stringify({ ts: atNoon(0), loop: "steward", type: "run_end", run: 3, result: "no_change" }), // retired-name-ok: legacy event field in a fixture
]);
// Two quarantine entries in the { tests: [...] } shape loadQuarantine reads: one 5d old with
// count 2 and no filed bug (old enough for quarantineWarning to fire), one 1h old.
const quarantineSeed = Date.now();
writeFileDeep(
  quarantinePath(repo),
  JSON.stringify({ tests: [
    { test: "test/Old.ts", firstSeen: quarantineSeed - 5 * 86_400_000, lastSeen: quarantineSeed, count: 2, bug: "" },
    { test: "test/Recent.ts", firstSeen: quarantineSeed - 3_600_000, lastSeen: quarantineSeed, count: 1, bug: "" },
  ] }),
);

// The empty-window repo: its one event sits two local days back, outside both the ?days=1 window
// and its preceding-day baseline, so the window retains no events — the state whose evidence line
// reads "no events in the last …". A log with no readable line at all proves no window coverage
// and serves "no events retained" instead, a different evidence state.
const emptyRepo = makeRepo();
await initProject(emptyRepo, "failures empty-window test");
writeLogLines(eventsLogPath(emptyRepo), [
  JSON.stringify({ ts: atNoon(2), loop: "feature", type: "run_end", run: 9, result: "changed", tokens: 10, costUsd: 0.01 }), // retired-name-ok: legacy event field in a fixture
]);

const day = await serveFailures("?days=14", repo);
const scoped = await serveFailures("?days=14&role=feature", repo);
const since = await serveFailures("?sinceMs=86400000", repo);
const empty = await serveFailures("?days=1", emptyRepo);

// The served esc() contract (GUI_CLIENT_JS's esc line): the five HTML entities. Mirrored here so
// an assertion can escape a served value the way the card's render escapes it.
const escHtml = (s: string): string =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// One markdown line matching a contract pattern, or a failure naming the pattern.
function mdLine(md: string, re: RegExp): string {
  const m = re.exec(md);
  if (!m) throw new Error(`the served markdown carries no line matching ${re}`);
  return m[0];
}

// The quarantine card's contract as painted: the heading, the escaped served warning, and one
// <li> per served row opening with that row's escaped test and detail.
function assertQuarantineCardPainted(html: string, q: ServedQuarantine): void {
  assert.ok(html.includes("<h2>Flake quarantine</h2>"), "the card's heading paints");
  if (q.warning !== null) {
    assert.ok(html.includes(escHtml(q.warning)), "the served warning paints");
  }
  assert.equal([...html.matchAll(/<li>/g)].length, q.rows.length, "one <li> per served row");
  for (const r of q.rows) {
    assert.ok(
      html.includes("<li>" + escHtml(r.test) + " — " + escHtml(r.detail)),
      `the served row paints its test and detail: ${r.test}`,
    );
  }
}

interface PaintOptions {
  // The view's persisted role scope and trailing-window length, as recall() would hand them;
  // absent means the view's defaults (team scope, day window).
  role?: string;
  since?: string;
  served: ServedFailuresDoc;
}

// Build the view chain the release-arm test builds — ESC_LINE, the panel-build region, the chart,
// report and views blobs — with the report seams' stand-ins, and drive fetchFailures() once over
// the served document. Returns the painted failbody and the endpoint URLs the view asked for.
async function paintFailures(opts: PaintOptions): Promise<{ html: string; urls: string[] }> {
  const els: Record<string, StandInEl> = {};
  for (const id of ["report", "failures", "usagebody", "failbody", "usagewindow", "failwindow", "usagerole", "failrole"]) {
    els[id] = { dataset: {}, innerHTML: "", addEventListener(_type, _fn) {} };
  }
  const urls: string[] = [];
  const recall = (key: string): string | null =>
    key === "fail-role" ? opts.role ?? null : key === "fail-since" ? opts.since ?? null : null;
  const inject: Record<string, unknown> = {
    document: { getElementById: byId(els) },
    $: byId(els),
    markActive: noopMarkActive,
    recall,
    store: noopStore,
    lastStatus: null,
    getJson: async (url: string) => { urls.push(url); return opts.served; },
    errorPanel: errorPanelDiv,
    clickClosest: noopClickClosest,
    renderMarkdown: identityMarkdown,
    icon: iconStub,
    ...reportFormatStubs,
    workSplit: () => "",
    postAction: (_path: string, _body: unknown, pick: (d: unknown) => unknown) => pick({ message: "ok" }),
  };
  const keys = Object.keys(inject);
  const chain = [
    ESC_LINE, clientRegion("panel-build"),
    GUI_CLIENT_REPORT_CHART_JS, GUI_CLIENT_REPORT_JS, GUI_CLIENT_REPORT_VIEWS_JS,
  ].join("\n");
  const run = new Function(...keys, `${chain}\nreturn { fetchFailures };`) as
    (...args: unknown[]) => { fetchFailures(): Promise<void> };
  const { fetchFailures } = run(...keys.map((k) => inject[k]));
  await fetchFailures();
  return { html: els.failbody!.innerHTML, urls };
}

test("the team day form's served digest and quarantine card paint through the Failures view", async () => {
  assert.equal(day.status, 200);
  const { html, urls } = await paintFailures({ served: day.doc });
  assert.deepEqual(urls, ["/api/failures?days=14"], "the view asks the day form of the endpoint");
  const md = day.doc.markdown;
  assert.ok(html.includes("<article class='card md'>"), "the digest article paints");
  assert.equal(html.includes("# tumwater failure digest"), false, "the stripped leading heading never paints");
  const windowLine = mdLine(md, /^(?:Window|window): .*$/m);
  assert.ok(html.includes(windowLine), "the served window line paints");
  for (const role of ["bugfix", "feature", "steward"]) {
    assert.ok(
      html.includes(mdLine(md, new RegExp(`^\\| ${role} \\|.*$`, "m"))),
      `the served ${role} outcome row paints`,
    );
  }
  // The seed's own error string ties the served digest to the seeded event log.
  assert.equal(md.includes("pi exited 1"), true, "the served digest carries the seed's error string");
  assert.ok(html.includes(mdLine(md, /^- .*pi exited 1.*$/m)), "the served error cluster line paints");
  assert.equal(day.doc.quarantine.rows.length, 2, "the seed quarantines two tests");
  assertQuarantineCardPainted(html, day.doc.quarantine);
});

test("the role-scoped day form paints its role line and none of the excluded roles' figures", async () => {
  assert.equal(scoped.status, 200);
  const { html, urls } = await paintFailures({ role: "feature", served: scoped.doc });
  assert.deepEqual(urls, ["/api/failures?days=14&role=feature"], "the view asks the scoped day form");
  const md = scoped.doc.markdown;
  assert.equal(mdLine(md, /^role: .*$/m), "role: feature", "the served digest names its role");
  assert.ok(html.includes("role: feature"), "the served role line paints");
  assert.ok(html.includes(mdLine(md, /^\| feature \|.*$/m)), "the served feature outcome row paints");
  assert.ok(html.includes(mdLine(md, /^_no run errors in the window_$/m)), "the scoped digest's own no-errors line paints");
  // The excluded roles' figures are the team document's: neither outcome row nor the team's
  // error cluster may reach the scoped paint.
  const teamMd = day.doc.markdown;
  for (const role of ["bugfix", "steward"]) {
    assert.equal(
      html.includes(mdLine(teamMd, new RegExp(`^\\| ${role} \\|.*$`, "m"))),
      false,
      `the excluded ${role} row does not paint`,
    );
  }
  assert.equal(html.includes(mdLine(teamMd, /^- .*pi exited 1.*$/m)), false, "the team's error cluster does not paint");
  assertQuarantineCardPainted(html, scoped.doc.quarantine);
});

test("the trailing-window form paints its digest and the quarantine card the server pins miss", async () => {
  assert.equal(since.status, 200);
  // The fold no existing pin covers: the since branch must carry the quarantine section.
  assert.ok(Array.isArray(since.doc.quarantine.rows), "the since document folds the quarantine rows");
  assert.equal(since.doc.quarantine.rows.length, 2, "the since fold carries both seeded entries");
  assert.equal(typeof since.doc.quarantine.warning, "string", "the since fold carries the warning");
  const { html, urls } = await paintFailures({ since: "86400000", served: since.doc });
  assert.deepEqual(urls, ["/api/failures?sinceMs=86400000"], "the view asks the since form");
  const md = since.doc.markdown;
  assert.ok(html.includes("<article class='card md'>"), "the digest article paints");
  assert.equal(html.includes("# tumwater failure digest"), false, "the stripped leading heading never paints");
  const windowLine = mdLine(md, /^(?:Window|window): .*$/m);
  assert.ok(html.includes(windowLine), "the served since window line paints");
  assert.ok(html.includes(mdLine(md, /^## Outcome by role$/m)), "the served outcome section heading paints");
  assertQuarantineCardPainted(html, since.doc.quarantine);
});

test("the empty-window form paints the served no-events evidence line and no quarantine card", async () => {
  assert.equal(empty.status, 200);
  const { html, urls } = await paintFailures({ served: empty.doc });
  assert.deepEqual(urls, ["/api/failures?days=14"], "the view asks its default day window");
  const md = empty.doc.markdown;
  assert.ok(html.includes("<article class='card md'>"), "the digest article paints");
  assert.equal(html.includes("# tumwater failure digest"), false, "the stripped leading heading never paints");
  const evidence = mdLine(md, /^no events in the last .*$/m);
  assert.ok(html.includes(evidence), "the served no-events evidence line paints");
  assert.equal(empty.doc.quarantine.rows.length, 0, "the empty repo serves no quarantine rows");
  assert.equal(html.includes("Flake quarantine"), false, "an empty quarantine paints no card");
});
