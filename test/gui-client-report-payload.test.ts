// The Usage view's payload-to-render seam: the documents handleReport actually serves
// (src/gui/gui-report-endpoints.ts) run through the real browser render chain
// (panel-build + the chart/report/views blobs) with the fetch stand-in returning the served
// document, and the painted innerHTML is checked against the seed's own figures. A field the
// page reads that is renamed or dropped on ReportData/ReportTotals reddens this file instead
// of silently degrading the Usage view — the join the two server-side pins and the
// hand-literal browser tests each leave open.
//
// One fixture repo seeds the whole file: an event log (two days of runs across feature and
// bugfix, a merged event, a merge_done, closed hold spells anchored to yesterday's local day,
// and an older event that proves the window's coverage) plus dated backlog headings. The
// expected values are seed constants, never read back from the served document at assert
// time — a payload-derived expectation goes tautological under field drops.

import test from "node:test";
import assert from "node:assert/strict";
import { initProject } from "../src/init/init.js";
import { handleReport } from "../src/gui/gui-report-endpoints.js";
import { eventsLogPath } from "../src/paths.js";
import { makeRepo, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { writeLogLines } from "./fixtures/log-fixtures.js";
import { atLocalTs as atNoon, dayKey, todayTs } from "./helpers/oracles.js";
import { captureJson } from "./fakes/fake-res.js";
import { GUI_CLIENT_REPORT_JS } from "../src/ui/gui/gui-client-report.js";
import { GUI_CLIENT_REPORT_VIEWS_JS } from "../src/ui/gui/gui-client-report-views.js";
import { GUI_CLIENT_REPORT_CHART_JS } from "../src/ui/gui/gui-client-report-chart.js";
import {
  ESC_LINE, clientRegion, iconStub, reportFormatStubs, identityMarkdown,
  errorPanelDiv, noopClickClosest, noopStore, noopMarkActive, byId,
} from "./helpers/gui-client-scope.js";

// The served documents' windows, as the view itself asks for them: the day forms ride the
// view's default 14-day window (its picker menu is 7/14/30/90, so a served window outside
// the menu would fetch a different one), and the since form rides the 6h trailing choice —
// short enough that yesterday's events never drift into it between runs (a 24h window
// includes yesterday's noon before local noon and not after, which would move the totals).
const DAY_QUERY = "?days=14";
const SCOPED_QUERY = "?days=14&role=feature";
const SINCE_QUERY = "?sinceMs=21600000";

interface Seed {
  repo: string;
  today: string; // today's local day key
  yesterday: string; // yesterday's local day key
  fromKey: string; // the 14-days-ago day key the team day document's window starts at
}

let seedPromise: Promise<Seed> | null = null;

/** The one fixture repo the file shares: makeRepo + initProject, the event log, and the
 * dated backlog headings the featuresDone/bugsFixed tallies read. */
function seededRepo(): Promise<Seed> {
  seedPromise ??= buildSeed();
  return seedPromise;
}

async function buildSeed(): Promise<Seed> {
  const repo = makeRepo();
  await initProject(repo, "report payload seam test");
  const today = dayKey(Date.now());
  const yesterday = dayKey(atNoon(1));
  const fromKey = dayKey(atNoon(13));
  const yNoon = atNoon(1);
  const HOUR = 60 * 60 * 1000;
  writeLogLines(eventsLogPath(repo), [
    // The coverage proof: a complete line older than every window read here, so each
    // document's coversFullWindow is true and the sparse-window caveat stays out.
    { ts: atNoon(20), loop: "steward", type: "run_end", run: 9, result: "no_change" }, // retired-name-ok: legacy event field in a fixture
    // Yesterday's feature run and the three closed hold spells (each exactly 1h, the
    // provider hold 30m): anchored to yesterday's local day they sit inside the 14-day
    // window at any run time, so the held figures are constants, not clock-dependent.
    { ts: yNoon, loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 400, costUsd: 0.2 }, // retired-name-ok: legacy event field in a fixture
    { ts: yNoon + 0.5 * HOUR, type: "budget_paused" },
    { ts: yNoon + 1.5 * HOUR, type: "budget_resumed" },
    { ts: yNoon + 0.5 * HOUR, type: "role_cap_paused", role: "feature" },
    { ts: yNoon + 1.5 * HOUR, type: "role_cap_resumed", role: "feature" },
    { ts: yNoon + 0.5 * HOUR, type: "rate_limit_hold", provider: "openai" },
    { ts: yNoon + 1 * HOUR, type: "rate_limit_resumed", provider: "openai" },
    // Today's events: todayTs never lands before local midnight, so each is inside both
    // the day window and the 6h since window at any run time.
    { ts: todayTs(0.5 * HOUR), loop: "feature", type: "run_end", run: 2, result: "changed", tokens: 500, costUsd: 0.25, promptTokens: 1000, cacheReadTokens: 250, preEditPromptTokens: 100, notionalCostUsd: 0.75 }, // retired-name-ok: legacy event field in a fixture
    { ts: todayTs(0.33 * HOUR), loop: "bugfix", type: "run_end", run: 3, result: "error", error: "pi exited 1", tokens: 250, costUsd: 0.1 }, // retired-name-ok: legacy event field in a fixture
    { ts: todayTs(0.17 * HOUR), loop: "feature", type: "merged", commit: "abc1234", summary: "x" }, // retired-name-ok: legacy event field in a fixture
    { ts: todayTs(0.08 * HOUR), loop: "feature", type: "merge_done", commit: "abc1234", tokens: 100, costUsd: 0.05 }, // retired-name-ok: legacy event field in a fixture
  ]);
  // Dated headings dated today: one feature done and one bug fixed inside the window.
  writeBacklogFile(repo, "PLANS.md", [
    { heading: "## Done", body: `### Ship the seam (planned ${today}, done ${today})` },
  ]);
  writeBacklogFile(repo, "BUGS.md", [
    { heading: "## Fixed", body: `### Heal the flake (found by qa ${today}, fixed ${today})` },
  ]);
  return { repo, today, yesterday, fromKey };
}

/** Serve one document through the real handler and a fake res, asserting it answered 200. */
async function serveReport(root: string, query: string): Promise<unknown> {
  const { captured, data } = await captureJson((res) => handleReport(new URLSearchParams(query), res, root));
  assert.equal(captured.status, 200, `${query} serves 200`);
  return data;
}

interface UsageEl {
  dataset: Record<string, string>;
  innerHTML: string;
  addEventListener(type: string, fn: (ev: unknown) => void): void;
}

interface UsageRun {
  html: string; // the Usage body's painted innerHTML after fetchReport
  urls: string[]; // the endpoints the view's fetch path asked for, in order
}

/** Run the Usage view's fetch path over one served document: the same chain the sibling
 * report tests use (ESC_LINE, panel-build, the three report blobs) with the same stand-ins,
 * getJson returning the document, and the persisted window/role stand-in map driving which
 * shape the view fetches. */
async function runUsage(doc: unknown, recallMap: Record<string, string>): Promise<UsageRun> {
  const els: Record<string, UsageEl> = {};
  for (const id of ["report", "failures", "usagebody", "failbody", "usagewindow", "failwindow", "usagerole", "failrole"]) {
    els[id] = { dataset: {}, innerHTML: "", addEventListener() {} };
  }
  const urls: string[] = [];
  const inject = {
    document: { getElementById: byId(els) },
    $: byId(els),
    markActive: noopMarkActive,
    recall: (key: string) => recallMap[key] ?? null,
    store: noopStore,
    lastStatus: null,
    getJson: async (url: string) => { urls.push(url); return doc; },
    errorPanel: errorPanelDiv,
    clickClosest: noopClickClosest,
    renderMarkdown: identityMarkdown,
    icon: iconStub,
    ...reportFormatStubs,
    // The script's own workSplit wording, so the commits tile's split reads as served.
    workSplit: (t: { workCommits?: number; maintenanceCommits?: number }) =>
      (t.workCommits ?? 0) + " work / " + (t.maintenanceCommits ?? 0) + " maintenance",
  };
  const keys = Object.keys(inject);
  const run = new Function(
    ...keys,
    `${[ESC_LINE, clientRegion("panel-build"), GUI_CLIENT_REPORT_CHART_JS, GUI_CLIENT_REPORT_JS,
      GUI_CLIENT_REPORT_VIEWS_JS].join("\n")}\nreturn { fetchReport };`,
  ) as (...args: unknown[]) => { fetchReport(throttled?: boolean): Promise<void> };
  const scope = run(...keys.map((k) => inject[k as keyof typeof inject]));
  await scope.fetchReport();
  return { html: els["usagebody"]!.innerHTML, urls };
}

/** One painted stat tile, as reportSummary's tile() builds it (the icon stub's marker,
 * the escaped label, value and per-day average sub-line). */
function tile(icon: string, label: string, value: string, sub: string): string {
  return "<div class='stat'><span class='stat-label'><i:" + icon + ">" + label +
    "</span><span class='stat-value'>" + value + "</span><span class='stat-sub'>" + sub + "</span></div>";
}

test("the Usage view paints the team day document /api/report serves", async () => {
  const seed = await seededRepo();
  const doc = await serveReport(seed.repo, DAY_QUERY);
  const { html, urls } = await runUsage(doc, {});
  // The view fetches the window the document was served for.
  assert.deepEqual(urls, ["/api/report" + DAY_QUERY]);
  // Eight team tiles (the two backlog tallies ride), each carrying the seed's own figures
  // over the 14-day window: 1 commit (1 work), 1 feature done, 1 bug fixed, 3 runs (1 of
  // them failed — 33%), 1250 output tokens, 1000 prompt tokens (25% cached, 10% pre-edit),
  // $0.60 spent plus $0.75 estimated.
  assert.ok(html.includes("<div class='stats eight'>"), "the team document paints eight tiles");
  assert.ok(html.includes(tile("merge", "Commits merged", "1", "≈ 0.1 a day · 1 work / 0 maintenance")));
  assert.ok(html.includes(tile("plan", "Features done", "1", "≈ 0.1 a day")));
  assert.ok(html.includes(tile("bug", "Bugs fixed", "1", "≈ 0.1 a day")));
  assert.ok(html.includes(tile("refresh", "Runs", "3", "≈ 0 a day")));
  assert.ok(html.includes(tile("fail", "Failed runs", "1", "≈ 0.1 a day · 33% of runs")));
  assert.ok(html.includes(tile("bars", "Output tokens", "1250", "≈ 89 a day")));
  assert.ok(html.includes(tile("bars", "Prompt tokens", "1000", "≈ 71 a day · 25% cached · 10% pre-edit")));
  assert.ok(html.includes(tile("dollar", "Spent", "$0.60", "≈ $0.04 a day · $0.75 estimated")));
  // The totals paragraphs: the three held lines over the seeded hold spells, the merge
  // share over the merge_done's own tokens/cost, and the two per-commit lines.
  assert.ok(html.includes("<p class='muted held-by-gates'>Held by gates: budget 1h</p>"));
  assert.ok(html.includes("<p class='muted held-by-role-caps'>Held by role caps: feature 1h</p>"));
  assert.ok(html.includes("<p class='muted held-by-provider-holds'>Held by provider holds: openai 30m</p>"));
  assert.ok(html.includes("<p class='muted merge-share'>of which merge runs: 1 runs · 100 tokens · $0.05 (reviewer + conflict resolution)</p>"));
  assert.ok(html.includes("<p class='muted cost-per-commit'>Cost per commit: feature — $0.45 (1) · bugfix — $0.10, no commits</p>"));
  assert.ok(html.includes("<p class='muted cost-per-commit'>Estimated per commit: feature — $0.75 (1)</p>"));
  // The chart blocks read the series maps the server folds: role names in the legends, the
  // seeded per-day figures in the hover titles, and the prompt-side maps' own blocks.
  for (const title of ["Work vs maintenance commits", "Merged commits", "Commits by role",
    "Runs by role", "Output tokens", "Tokens by role", "Prompt tokens by role",
    "Cached prompt tokens by role", "Pre-edit prompt tokens by role", "Spend by role",
    "Rejections by role", "Failed runs by role", "Estimated spend by role"]) {
    // The trailing close tag matches both the plain and the has-tip (titled) h2 forms.
    assert.ok(html.includes(">" + title + "</h2>"), "the chart grid paints " + title);
  }
  assert.ok(html.includes(">feature</span>") && html.includes(">bugfix</span>"),
    "the role charts' legends carry the seeded role names");
  assert.ok(html.includes(`<title>${seed.today}: 850 output tokens</title>`), "today's output tokens incl. the merge share");
  assert.ok(html.includes(`<title>${seed.yesterday}: 400 output tokens</title>`), "yesterday's output tokens");
  assert.ok(html.includes(`<title>${seed.today} · feature: 1000 prompt tokens</title>`));
  assert.ok(html.includes(`<title>${seed.today} · feature: 250 cached prompt tokens</title>`));
  assert.ok(html.includes(`<title>${seed.today} · feature: 100 pre-edit prompt tokens</title>`));
  assert.ok(html.includes(`<title>${seed.today} · bugfix: 1 failed run</title>`));
  assert.ok(html.includes(`<title>${seed.today} · feature: 1 commit</title>`));
  assert.ok(html.includes(`<title>${seed.today} · feature: $0.75</title>`), "the notional spend chart's own figure");
  // The window note carries the document's own from → to keys; the seeded log's oldest
  // event predates the window, so the sparse-window caveat stays out (a dropped
  // coversFullWindow would paint it and redden this).
  assert.ok(html.includes(`<p class='muted window-note'>${seed.fromKey} → ${seed.today}</p>`));
  assert.ok(!html.includes("rotated out"), "a fully covered window paints no sparse-window caveat");
});

test("the Usage view paints the role-scoped day document /api/report serves", async () => {
  const seed = await seededRepo();
  const doc = await serveReport(seed.repo, SCOPED_QUERY);
  const { html, urls } = await runUsage(doc, { "usage-role": "feature" });
  assert.deepEqual(urls, ["/api/report" + SCOPED_QUERY], "the role picker's scope rides the fetch");
  // Six tiles: the scoped collector zeroes the backlog tallies, so the two stay out and
  // the scope line says why. Feature-only figures: 2 runs, 900 output tokens, 1000 prompt
  // tokens, $0.45.
  assert.ok(html.includes("<div class='stats six'>"), "the scoped document paints six tiles");
  assert.ok(!html.includes("Features done") && !html.includes("Bugs fixed"),
    "the scoped render drops the team-only backlog tiles");
  assert.ok(html.includes(tile("refresh", "Runs", "2", "≈ 0 a day")));
  assert.ok(html.includes(tile("bars", "Output tokens", "900", "≈ 64 a day")));
  assert.ok(html.includes(tile("bars", "Prompt tokens", "1000", "≈ 71 a day · 25% cached · 10% pre-edit")));
  assert.ok(html.includes(tile("dollar", "Spent", "$0.45", "≈ $0.03 a day · $0.75 estimated")));
  // The scope caveat names the scoped role and the omission; the merge share stays out
  // (the scoped collector zeroes the merge counts), and the team-wide holds stay out.
  assert.ok(html.includes("<p class='muted scope-note'>Role scope: feature · merge runs and backlog tallies (features done / bugs fixed / plans added / bugs filed) are team-wide and omitted.</p>"));
  assert.ok(!html.includes("of which merge runs"), "a scoped report paints no merge-share paragraph");
  assert.ok(!html.includes("held-by-gates") && !html.includes("held-by-provider-holds"),
    "the team-wide holds stay out of a scoped report");
  // The role cap is the one hold a scoped report keeps — keyed to the scoped role.
  assert.ok(html.includes("<p class='muted held-by-role-caps'>Held by role caps: feature 1h</p>"));
  // The scoped series carries feature's maps alone: bugfix appears nowhere in the paint.
  assert.ok(!html.includes("bugfix"), "the scoped charts carry the scoped role alone");
  assert.ok(html.includes(`<title>${seed.today} · feature: 500 output tokens</title>`));
  assert.ok(html.includes(`<title>${seed.yesterday} · feature: 1 run</title>`));
  assert.ok(html.includes(`<p class='muted window-note'>${seed.fromKey} → ${seed.today}</p>`));
  assert.ok(!html.includes("rotated out"), "a fully covered window paints no sparse-window caveat");
});

test("the Usage view paints the since document's markdown through the page's renderer", async () => {
  const seed = await seededRepo();
  const doc = await serveReport(seed.repo, SINCE_QUERY);
  const { html, urls } = await runUsage(doc, { "usage-since": "21600000" });
  assert.deepEqual(urls, ["/api/report" + SINCE_QUERY], "the trailing window rides the fetch");
  // The since shape is markdown, not a series: the view takes the markdown branch and the
  // identity renderMarkdown stand-in passes the served markdown through (its own heading
  // stripped by the view), inside the card.
  assert.ok(html.startsWith("<article class='card md'>"), "the since document takes the markdown branch");
  const markdown = (doc as { markdown: string }).markdown;
  // The served markdown carries the window's own arithmetic over the seed: today's events
  // alone (the 6h window never reaches yesterday's), the totals line's exact cells, the
  // ranked role lines, the merge share, and the day-report pointer a covered team report
  // ends with.
  assert.match(markdown, /window: last 6h \(since /);
  assert.ok(markdown.includes("**Totals:** 850 output tokens · 1000 prompt tokens (25% cached · 10% before first edit) · 2 runs · 1 failed run · 1 commits · $0.40"));
  assert.ok(markdown.includes("**Runs by role:** bugfix — 1 · feature — 1"));
  assert.ok(markdown.includes("**Tokens by role:** feature — 500 · bugfix — 250"));
  assert.ok(markdown.includes("**Prompt tokens by role:** feature — 1000 (25% cached · 10% before first edit)"));
  assert.ok(markdown.includes("**Cost by role:** feature — $0.25 · bugfix — $0.10"));
  assert.ok(markdown.includes("**Commits by role:** feature — 1"));
  assert.ok(markdown.includes("**Merged by role:** feature — 1"));
  assert.ok(markdown.includes("of which merge runs: 1 runs · 100 tokens · $0.05 (reviewer + conflict resolution)"));
  assert.ok(markdown.includes("backlog tallies (features done / bugs fixed / plans added / bugs filed) need the day report (--days)"));
  assert.ok(!markdown.includes("rotated out"), "the covered window's markdown carries no sparse note");
  // The painted card carries the served markdown's own totals text.
  assert.ok(html.includes("**Totals:** 850 output tokens"));
  assert.ok(html.includes("**Runs by role:** bugfix — 1 · feature — 1"));
});
