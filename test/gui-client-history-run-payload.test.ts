// The History view's run drill-down payload-to-render seam: the real /api/run documents
// (handleRun over a fixture repo, captured through captureJson) fed into the browser's own fetch
// path and its history-detail + history regions, through one function scope carrying the served
// script's real shared regions (format, labels, view-model, err-message, panel-build,
// history-detail) and the whole history module, with stand-ins only for the page primitives
// those regions do not carry. The getJson stand-in dispatches on the full query string to the
// served documents, so the test pins both the queries the page builds (fetchHistory's ask,
// fetchHistDetail's, runApiUrl's "&patch=1" / "&transcript=1" adds, openHistNewest's role-less
// last ask) and the render of what the server answers to each. Every assertion expects a value
// the served document itself carries — the text's head/trail split, the stat, hasCommit,
// revertSha, patch and transcript fields, the last document's role and run — so a field or
// query rename on either side reddens this file instead of silently degrading the card. The
// sibling gui-client-history-payload.test.ts joins /api/history's list document the same way;
// gui-endpoints.test.ts pins the served document structurally and gui-client-history.test.ts
// pins the card against hand-built literals.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_HISTORY_JS } from "../src/ui/gui/gui-client-history.js";
import { handleHistory, handleRun } from "../src/gui/gui-endpoints.js";
import { captureJson } from "./fakes/fake-res.js";
import { initProject } from "../src/init/init.js";
import { writeEvents, writeLogLines } from "./fixtures/log-fixtures.js";
import { commitIn, headSha, makeRepo, seedCommit } from "./fixtures/repo-fixtures.js";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentStart, assistantBlocks, kindMarker, userLine } from "./fixtures/pi-events.js";
import { piLogPath } from "../src/paths.js";
import { clientRegion, ESC_LINE, iconStub, noopMarkActive, noopStore } from "./helpers/gui-client-scope.js";
import { sleep } from "./helpers/wait.js";

// The seed's instants and figures (fixed epoch-ms, the history fixtures' style): the feature
// run's paired span, the clean and bugfix runs' spans after it (the bugfix run the newest, so
// newestRunRow's problems filter lands on it), and the pi log's marker instant inside the
// feature run's span — readRunTranscript keeps a segment whose start sits in [startTs, endTs].
const FEATURE_START = 1787222800000;
const FEATURE_END = 1787222860000;
const CLEAN_START = 1787222870000;
const CLEAN_END = 1787222890000;
const BUGFIX_START = 1787222900000;
const BUGFIX_END = 1787222930000;
const PI_TS = FEATURE_START + 10_000;
const PI_REPLY = "the widget lands with its tests";
// runCommitShow's no-pin text (src/history/run-detail-render.ts), the stat a run that pinned
// no commit is served — the acceptance criterion names it, so the tie is the contract's own.
const NO_COMMIT_STAT = "(no commit: this run sent nothing to merge)";

/** The served document shapes the page reads: the count shape's rows, and one /api/run
 * document's collector fields plus the rendered, stat and flag-gated fields runPayload adds. */
interface ServedRow {
  ts: number;
  role: string;
  run: number;
  result: string;
}
interface HistoryDoc {
  rows: ServedRow[];
}
interface RunDoc {
  role: string;
  run: number;
  startTs: number | null;
  endTs: number | null;
  result: string | null;
  tokens: number;
  costUsd: number;
  usage: string;
  text: string;
  stat: string;
  revertSha: string | null;
  hasCommit: boolean;
  patch?: string;
  transcript?: string;
}

/** Seed the repo the served documents answer over: makeRepo + initProject establish the repo's
 * own commit on main (README.md in its tree), whose sha the feature run's merge_queued event
 * pins — so the served stat and patch are the real git show answers over the fixture's own
 * commit, and resolveRevertTarget's answer for the pin is its full sha (the checkout sits on
 * main, targetBranch's fallback is the checked-out branch, and the commit is main's HEAD).
 * The bugfix run ends error (historyClass's problems class, the Newest failure document) and
 * the clean run pins nothing (result no_change, no merge event). The feature run's pi log holds
 * one agent segment inside its span, so the served transcript is the seeded line's rendering. */
async function seedRunRepo(): Promise<{ root: string; sha: string }> {
  const root = makeRepo();
  await initProject(root, "run payload");
  const sha = headSha(root);
  writeEvents(root, [
    { ts: FEATURE_START, loop: "feature", type: "run_start", run: 1 }, // retired-name-ok: legacy event field in a fixture
    { ts: FEATURE_START + 500, source: "feature", type: "merge_queued", commit: sha, summary: "queued the widget change" },
    { ts: FEATURE_END, loop: "feature", type: "run_end", run: 1, result: "changed", summary: "added the widget", tokens: 1200, costUsd: 0.03 }, // retired-name-ok: legacy event field in a fixture
    { ts: CLEAN_START, loop: "clean", type: "run_start", run: 1 }, // retired-name-ok: legacy event field in a fixture
    { ts: CLEAN_END, loop: "clean", type: "run_end", run: 1, result: "no_change", summary: "", tokens: 0, costUsd: 0 }, // retired-name-ok: legacy event field in a fixture
    { ts: BUGFIX_START, loop: "bugfix", type: "run_start", run: 1 }, // retired-name-ok: legacy event field in a fixture
    { ts: BUGFIX_END, loop: "bugfix", type: "run_end", run: 1, result: "error", summary: "pi unreachable", tokens: 300, costUsd: 0.01 }, // retired-name-ok: legacy event field in a fixture
  ]);
  writeLogLines(piLogPath(root, "feature"), [
    kindMarker("author"),
    agentStart(),
    userLine("build the widget", PI_TS),
    assistantBlocks([{ type: "text", text: PI_REPLY }]),
  ]);
  return { root, sha };
}

/** Serve one /api/run ask over root through the real handler and return its parsed body. */
async function serveRun(root: string, query: string): Promise<RunDoc> {
  const { captured, data } = await captureJson((res) => handleRun(new URLSearchParams(query), res, root));
  assert.equal(captured.status, 200, query);
  return data as RunDoc;
}

/** Serve one /api/history ask over root through the real handler and return its parsed body. */
async function serveRows(root: string, query: string): Promise<HistoryDoc> {
  const { captured, data } = await captureJson((res) => handleHistory(new URLSearchParams(query), res, root));
  assert.equal(captured.status, 200, query);
  return data as HistoryDoc;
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

/** One drill-down cache entry as the page shapes it: the ok entry histDetailOk builds from a
 * served document. */
interface DetailEntry {
  state: string;
  text?: string;
  stat?: string;
  hasCommit?: boolean;
  revertSha?: string | null;
}
interface RunScope {
  fetchHistory(): Promise<void>;
  toggleHistDetail(role: string, run: string): void;
  toggleHistPatch(key: string): Promise<void>;
  toggleHistTranscript(key: string): Promise<void>;
  openHistNewest(): Promise<void>;
  histDetails: Map<string, DetailEntry>;
  newest(): { state: string; key?: string } | null;
}

/** The History view's fetch path as the page runs it: the served script's real shared regions
 * (format, labels, view-model, err-message, panel-build, history-detail) and the whole history
 * module in one function scope, with stand-ins only for the page primitives those regions do
 * not carry ($, recall, store, icon, lastStatus, markActive, errorPanel, getJson). The getJson
 * stand-in dispatches on the full query string to the document handleRun/handleHistory served
 * for that exact ask and records the ask; an ask nothing was served for throws, so a query the
 * page builds reddens here instead of painting an error card silently. */
function historyViewScope(recalled: Record<string, string>, servedDocs: Map<string, unknown>) {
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
    "return { fetchHistory, toggleHistDetail, toggleHistPatch, toggleHistTranscript," +
      " openHistNewest, histDetails, newest: () => histNewest };",
  ].join("\n");
  const keys = ["recall", "store", "$", "icon", "lastStatus", "markActive", "errorPanel", "getJson"];
  const run = new Function(...keys, code) as (...args: unknown[]) => RunScope;
  const scope = run(
    (key: string) => recalled[key] ?? null,
    noopStore,
    $,
    iconStub,
    null,
    noopMarkActive,
    (title: string) => "<div class='empty'>" + title + "</div>",
    async (path: string) => {
      paths.push(path);
      if (!servedDocs.has(path)) throw new Error("the page asked something nothing was served for: " + path);
      return servedDocs.get(path);
    },
  );
  return { scope, paths, els };
}

// The client's escape map as served (the gui-client.ts esc), restated the way the sibling
// payload test restates it — keyed on the served document's own text, so an expected fragment
// never comes from running the code under test.
function escLabel(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

// The client's diff-line contract restated on escLabel: the served patch's lines, each escaped,
// with the added, removed and hunk lines wrapped in the palette's line spans.
function patchLabel(s: string): string {
  return s.split("\n").map((line) =>
    line.startsWith("+") && !line.startsWith("+++") ? "<span class='diff-add'>" + escLabel(line) + "</span>" :
    line.startsWith("-") && !line.startsWith("---") ? "<span class='diff-del'>" + escLabel(line) + "</span>" :
    line.startsWith("@@") ? "<span class='diff-hunk'>" + escLabel(line) + "</span>" :
    escLabel(line)).join("\n");
}

test("the served /api/run document paints the row drill-down card through the view's fetch path", async () => {
  const { root, sha } = await seedRunRepo();
  const rows = await serveRows(root, "?n=50&summary=1");
  const numbered = await serveRun(root, "?role=feature&run=1");

  // The served document's own fields tie to the seed: the pinned commit's run carries the
  // commit gate and the revert target (resolveRevertTarget's full sha for a commit on main),
  // the stat is the fixture commit's real git show summary, and the text splits into a head
  // naming the run and a trail of its events.
  assert.equal(numbered.role, "feature");
  assert.equal(numbered.run, 1);
  assert.equal(numbered.hasCommit, true, "the run's merge_queued pins the fixture's HEAD");
  assert.equal(numbered.revertSha, sha, "the pin sits on main's HEAD, so the revert target is its full sha");
  assert.match(numbered.stat, /README\.md\s+\|/, "the stat is the pinned commit's git show summary");
  assert.equal(typeof numbered.text, "string", "the served document carries its rendered text");
  const lines = numbered.text.split("\n");
  assert.ok(lines.length >= 2, "the served text carries a head and a trail");
  const head = lines[0]!;
  const trail = lines.slice(1).join("\n");
  assert.ok(head.startsWith(numbered.role + " run #" + numbered.run), "the head names the served run");

  const servedDocs = new Map<string, unknown>([
    ["/api/history?n=50&summary=1", rows],
    ["/api/run?role=feature&run=1", numbered],
  ]);
  const { scope, paths, els } = historyViewScope({}, servedDocs);
  await scope.fetchHistory();
  // The toolbar's default ask is the shape the serve answered, summary flag and all.
  assert.deepEqual(paths, ["/api/history?n=50&summary=1"], "the fetch ask");
  const html = els["histbody"]!.innerHTML;
  // The served rows paint, newest first — the bugfix error run the newest end. Every row is
  // #1 of its role, so a row is found by its role cell and its run cell together.
  assert.deepEqual(rows.rows.map((r) => [r.role, r.run]), [["bugfix", 1], ["clean", 1], ["feature", 1]]);
  assert.equal((html.match(/<td class='c-run num muted'/g) ?? []).length, rows.rows.length,
    "one run cell per served row");
  for (const row of rows.rows) {
    const seg = html.split("<tr").find((s) =>
      s.includes("<td class='mono'>" + row.role + "</td>") &&
      s.includes("<td class='c-run num muted'>#" + row.run + "</td>"));
    assert.ok(seg !== undefined, "the painted row for the served " + row.role + " #" + row.run);
  }
  const order = rows.rows.map((r) => html.indexOf("<td class='mono'>" + r.role + "</td>"));
  assert.ok(order[0]! < order[1]! && order[1]! < order[2]!, "the rows paint newest first, the served order");

  // The row's own drill-down: the card paints the served document's own values.
  scope.toggleHistDetail("feature", "1");
  await sleep(0);
  assert.deepEqual(paths, ["/api/history?n=50&summary=1", "/api/run?role=feature&run=1"], "the drill-down ask");
  const entry = scope.histDetails.get("feature#1");
  assert.equal(entry?.state, "ok");
  assert.equal(entry?.text, numbered.text, "the cache carries the served document's own text");
  const card = els["histbody"]!.innerHTML;
  assert.ok(card.includes("<div class='hist-detail-head mono'>" + escLabel(head) + "</div>"),
    "the card's head is the served text's first line");
  assert.ok(card.includes("<pre class='mono'>" + escLabel(trail) + "</pre>"),
    "the trail pre carries the served text's remaining lines");
  assert.ok(card.includes("<pre class='mono hist-detail-stat'>" + escLabel(numbered.stat) + "</pre>"),
    "the stat pre carries the served stat");
  assert.ok(card.includes("data-hist-patch='feature#1'>Show patch</button>"),
    "the Show patch button stands at the served hasCommit");
  assert.ok(card.includes("data-hist-revert='feature#1'>Revert this change…</button>"),
    "the Revert button stands at the served revertSha");
});

test("the patch and transcript toggles and the Newest failure card paint their served documents", async () => {
  const { root } = await seedRunRepo();
  const rows = await serveRows(root, "?n=50&summary=1");
  const numbered = await serveRun(root, "?role=feature&run=1");
  const patched = await serveRun(root, "?role=feature&run=1&patch=1");
  const spoken = await serveRun(root, "?role=feature&run=1&transcript=1");
  const last = await serveRun(root, "?last=1&result=problems");
  const noCommit = await serveRun(root, "?role=clean&run=1");

  // The add-on documents' own fields tie to the seed: the patch ask answers the fixture
  // commit's real git show patch, the transcript ask renders the seeded pi log line, the
  // role-less problems ask lands on the newest error run, and the clean run's card carries
  // the no-commit stat with neither the patch nor the revert control.
  assert.equal(patched.hasCommit, true);
  assert.ok((patched.patch ?? "").includes("diff --git a/README.md b/README.md"),
    "the patch is the fixture commit's git show patch");
  assert.ok((spoken.transcript ?? "").includes(PI_REPLY),
    "the served transcript renders the seeded pi log line");
  assert.equal(last.role, "bugfix");
  assert.equal(last.run, 1);
  assert.equal(last.result, "error");
  assert.equal(typeof last.text, "string", "the last document carries its rendered text");
  assert.equal(last.hasCommit, false, "the error run pinned no commit");
  assert.equal(noCommit.stat, NO_COMMIT_STAT);
  assert.equal(noCommit.hasCommit, false);
  assert.equal(noCommit.revertSha, null);

  const servedDocs = new Map<string, unknown>([
    ["/api/history?n=50&summary=1", rows],
    ["/api/run?role=feature&run=1", numbered],
    ["/api/run?role=feature&run=1&patch=1", patched],
    ["/api/run?role=feature&run=1&transcript=1", spoken],
    ["/api/run?role=clean&run=1", noCommit],
    ["/api/run?last=1&result=problems", last],
  ]);
  const { scope, paths, els } = historyViewScope({}, servedDocs);
  await scope.fetchHistory();
  scope.toggleHistDetail("feature", "1");
  await sleep(0);

  // The patch toggle fetches runApiUrl's "&patch=1" query and paints the served patch text.
  await scope.toggleHistPatch("feature#1");
  assert.equal(paths.filter((p) => p === "/api/run?role=feature&run=1&patch=1").length, 1,
    "the patch ask is runApiUrl's &patch=1 query, asked once");
  const patchHtml = els["histbody"]!.innerHTML;
  assert.ok(patchHtml.includes("<pre class='mono hist-detail-patch'>" + patchLabel(patched.patch ?? "") + "</pre>"),
    "the patch pre carries the served patch text");
  assert.ok(patchHtml.includes("data-hist-patch='feature#1'>Hide patch</button>"),
    "the button flips to Hide patch while the patch is open");

  // The transcript toggle fetches "&transcript=1" and paints the served transcript text.
  await scope.toggleHistTranscript("feature#1");
  assert.equal(paths.filter((p) => p === "/api/run?role=feature&run=1&transcript=1").length, 1,
    "the transcript ask is runApiUrl's &transcript=1 query, asked once");
  const trHtml = els["histbody"]!.innerHTML;
  assert.ok(trHtml.includes("<pre class='mono hist-detail-transcript'>" + escLabel(spoken.transcript ?? "") + "</pre>"),
    "the transcript pre carries the served transcript text");

  // The Newest failure toolbar button's sole ask is the role-less last document, and its
  // pinned card carries the "Newest failure of any role" head over the served bugfix text,
  // cached at the served role#run key like any row's card.
  await scope.openHistNewest();
  assert.equal(paths.filter((p) => p === "/api/run?last=1&result=problems").length, 1,
    "openHistNewest fetches exactly the role-less problems document");
  const newest = scope.newest();
  assert.equal(newest?.state, "ok");
  assert.equal(newest?.key, last.role + "#" + last.run, "the pinned card's key is the served role#run");
  const newestEntry = scope.histDetails.get(last.role + "#" + last.run);
  assert.equal(newestEntry?.state, "ok");
  assert.equal(newestEntry?.text, last.text, "the pinned card carries the served last document's text");
  const newestHtml = els["histbody"]!.innerHTML;
  assert.ok(newestHtml.includes("Newest failure of any role"), "the pinned card's head names any role");
  const lastHead = last.text.split("\n")[0]!;
  assert.ok(newestHtml.includes("<div class='hist-detail-head mono'>" + escLabel(lastHead) + "</div>"),
    "the pinned card's detail head is the served last document's first line");

  // The no-commit run's own card: the served no-commit stat, and neither the patch nor the
  // revert control (its document carries hasCommit false and a null revertSha).
  scope.toggleHistDetail("clean", "1");
  await sleep(0);
  const cleanEntry = scope.histDetails.get("clean#1");
  assert.equal(cleanEntry?.state, "ok");
  assert.equal(cleanEntry?.stat, noCommit.stat, "the card's stat is the served no-commit stat");
  const cleanHtml = els["histbody"]!.innerHTML;
  assert.ok(cleanHtml.includes("<pre class='mono hist-detail-stat'>" + escLabel(NO_COMMIT_STAT) + "</pre>"),
    "the no-commit stat pre paints");
  assert.ok(!cleanHtml.includes("data-hist-patch="), "the no-commit card has no patch button");
  assert.ok(!cleanHtml.includes("data-hist-revert="), "the no-commit card has no revert button");
});

test("the patch pre colours the removed, added and hunk lines and leaves the file headers plain", async () => {
  // Seed a repo whose pinned commit EDITS an existing file (commitIn is a plain follow-up
  // commit, not --amend): its git show patch carries a removed line, an added line, the @@
  // hunk header and the +++/--- file headers — the line shapes the sibling tests'
  // initial-commit fixture (pure adds) never serves, so the del arm of the client's diffHtml
  // renders for the first time here.
  const root = makeRepo();
  await initProject(root, "run payload");
  seedCommit(root, "widget.md", "the widget starts\nthe widget ends\n", "add the widget note");
  writeFileSync(join(root, "widget.md"), "the widget starts\nthe widget ends amended\n");
  commitIn(root, "edit the widget note");
  const sha = headSha(root);
  writeEvents(root, [
    { ts: FEATURE_START, loop: "feature", type: "run_start", run: 1 }, // retired-name-ok: legacy event field in a fixture
    { ts: FEATURE_START + 500, source: "feature", type: "merge_queued", commit: sha, summary: "queued the edit" },
    { ts: FEATURE_END, loop: "feature", type: "run_end", run: 1, result: "changed", summary: "", tokens: 100, costUsd: 0.01 }, // retired-name-ok: legacy event field in a fixture
  ]);

  const rows = await serveRows(root, "?n=50&summary=1");
  const numbered = await serveRun(root, "?role=feature&run=1");
  const patched = await serveRun(root, "?role=feature&run=1&patch=1");
  // The seed tie: the served patch is the editing commit's own git show patch, and it
  // carries a removed line — the shape the pure-add fixture never serves.
  assert.equal(patched.hasCommit, true);
  assert.ok((patched.patch ?? "").includes("-the widget ends\n"), "the served patch carries a removed line");
  assert.ok((patched.patch ?? "").endsWith("+the widget ends amended"),
    "the served patch carries the added line last (runCommitShow trims the tail)");

  const servedDocs = new Map<string, unknown>([
    ["/api/history?n=50&summary=1", rows],
    ["/api/run?role=feature&run=1", numbered],
    ["/api/run?role=feature&run=1&patch=1", patched],
  ]);
  const { scope, els } = historyViewScope({}, servedDocs);
  await scope.fetchHistory();
  scope.toggleHistDetail("feature", "1");
  await sleep(0);
  await scope.toggleHistPatch("feature#1");

  const html = els["histbody"]!.innerHTML;
  // Each line shape wraps in the span its class names, the line's own text inside (the
  // lines carry no HTML special characters, so esc is the identity map on them).
  assert.ok(html.includes("<pre class='mono hist-detail-patch'>"), "the patch pre paints");
  assert.ok(html.includes("<span class='diff-del'>-the widget ends</span>"),
    "the removed line wraps in the del span");
  assert.ok(html.includes("<span class='diff-add'>+the widget ends amended</span>"),
    "the added line wraps in the add span");
  assert.match(html, /<span class='diff-hunk'>@@/, "the hunk header wraps in the hunk span");
  // The file headers are not diff lines: the +++ and --- lines stay plain, unwrapped.
  assert.ok(!html.includes("<span class='diff-add'>+++"), "the +++ file header stays unwrapped");
  assert.ok(!html.includes("<span class='diff-del'>---"), "the --- file header stays unwrapped");
});
