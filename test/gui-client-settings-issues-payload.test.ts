import test from "node:test";
import assert from "node:assert/strict";
import { handleIssuesList, handleIssuesShow } from "../src/gui/gui-endpoint-commands.js";
import { githubIssuesPath } from "../src/paths.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";
import { byId, clientScope } from "./helpers/gui-client-scope.js";
import { captureJson } from "./fakes/fake-res.js";

// The dashboard's Settings view GitHub-issues card joined to the documents handleIssuesList and
// handleIssuesShow actually serve: the payload-to-render family's issues-card join, after the
// sibling joins fed the served documents into the Usage/Failures/History/Pending surfaces, the
// config and brief/principles cards, and the stats tiles. The two halves are each pinned in
// isolation — test/gui-issues.test.ts the served shapes, test/gui-client-settings.test.ts the
// card's renderers against the hand-built ISSUES_DOC literal — and this file is the join:
// renaming `issues` in handleIssuesList's sendJson and updating the endpoint pin the way a
// one-sided change would leaves the card painting its `d.issues || []` fallback — "no issues to
// show" — for every repo with a mirror, with both suites green; here that rename reddens the row
// assertions instead, and renaming `text` in handleIssuesShow's sendJson reddens the open-slot
// assertion the same way.
//
// The seed: a mirror ledger written at githubIssuesPath the way test/gui-issues.test.ts's
// seedLedger writes it — repo "znation/proj", branch "main", gh "ok", open #4 "Fourth" (trusted,
// mirrored) and #7 "Seventh" (untrusted, not mirrored), closedRows #2 "Second" with its closed
// record — so the served document is the real readGithubIssues answer over the file, and the
// titles are distinctive enough for the grep filter to match exactly one row. The serve is each
// handler's real form over captureJson (the ledger-file read alone, no gh and no write anywhere);
// the paint is the view's real fetch path — fetchIssues, setIssuesFilter and issueViewClick over
// the settings-view/settings-cards region chain with a getJson stand-in that dispatches on the
// request path and query back to the handlers over the seeded repo, and a per-id $ stub. Every
// painted assertion reads the served document's own fields — repo, branch, counts, position,
// number, title, text — never values recomputed by calling the code under test. The card's
// remaining interactions stay out of scope, pinned in isolation: the error-panel path, the gh-gated
// row, the state=lost row, the state picker, and the open-body renumber guard (which needs a
// moving-ledger fixture).

const CHECKED_ISO = "2026-11-20T12:00:00.000Z";
const CHECKED_AT = Date.parse(CHECKED_ISO);
const CLOSE_ISO = "2026-11-19T09:00:00.000Z";
const CLOSE_AT = Date.parse(CLOSE_ISO);

// A ledger-shaped row with the fields readGithubIssues' guard requires.
function row(
  number: number,
  title: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    number,
    title,
    url: `https://github.com/znation/proj/issues/${number}`,
    author: "zach",
    trusted: true,
    mirrored: true,
    labels: [],
    updatedAt: CHECKED_ISO,
    ...extra,
  };
}

// The seeded mirror repo and the never-read repo, built once for the file.
const repo = makeRepo();
writeFileDeep(
  githubIssuesPath(repo),
  JSON.stringify({
    repo: "znation/proj",
    branch: "main",
    checkedAt: CHECKED_AT,
    gh: "ok",
    open: [
      row(4, "Fourth"),
      row(7, "Seventh", { trusted: false, mirrored: false }),
    ],
    closedRows: [row(2, "Second", { updatedAt: CLOSE_ISO })],
    closed: { "2": { at: CLOSE_AT, shas: ["abc1234"] } },
  }),
);
const emptyRepo = makeRepo();

interface ServedIssueRow {
  position: number;
  number: number;
  title: string;
  url: string;
  mirrored: boolean;
  trusted: boolean;
  wasClosed?: boolean;
  updatedAt?: string;
}

interface ServedIssuesDoc {
  read: boolean;
  empty: boolean;
  repo?: string;
  branch?: string;
  checkedAt?: number;
  gh?: string;
  openCount: number;
  closedCount: number;
  upstreamClosedCount: number;
  issues: ServedIssueRow[];
}

interface ServedShowDoc {
  position: number;
  number: number;
  title: string;
  text: string;
}

// Serve one ask of each endpoint through the fake response and hand back the parsed document —
// the handlers' real forms, the ledger-file read alone.
async function serveList(query: string, root: string): Promise<ServedIssuesDoc> {
  const { captured, data } = await captureJson((res) => handleIssuesList(new URLSearchParams(query), res, root));
  assert.equal(captured.status, 200, "GET /api/issues serves 200");
  return data as ServedIssuesDoc;
}

async function serveShow(query: string, root: string): Promise<ServedShowDoc> {
  const { captured, data } = await captureJson((res) => handleIssuesShow(new URLSearchParams(query), res, root));
  assert.equal(captured.status, 200, "GET /api/issues-show serves 200");
  return data as ServedShowDoc;
}

// The served esc() contract (GUI_CLIENT_JS's esc line), mirrored so an assertion escapes a served
// value the way the card's render escapes it.
const escHtml = (s: string): string =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

interface PaintScope {
  els: Record<string, { innerHTML: string; dataset: Record<string, string> }>;
  paths: string[];
  fetchIssues(): Promise<void>;
  setIssuesFilter(next: { state?: string; grep?: string }): Promise<void>;
  issueViewClick(position: string): Promise<void>;
}

// Build the settingsScope chain test/gui-client-settings.test.ts builds — the same regions,
// asking for the card's fetch path — with a getJson that dispatches on path and query: the bare
// "/api/issues" and its "?q="/"?state=" forms to handleIssuesList, and
// "/api/issues-show?position=<n>" to handleIssuesShow, each served live over the given repo and
// recording every path the view asks for, plus a per-id $ stub over the two elements the fetch
// path touches (the view skeleton and the card).
function paintScope(root: string): PaintScope {
  const els: Record<string, { innerHTML: string; dataset: Record<string, string> }> = {};
  for (const id of ["settings-view", "issuescard"]) {
    els[id] = { innerHTML: "", dataset: {} };
  }
  const paths: string[] = [];
  const fns = clientScope<{
    fetchIssues(): Promise<void>;
    setIssuesFilter(next: { state?: string; grep?: string }): Promise<void>;
    issueViewClick(position: string): Promise<void>;
  }>(
    ["panel-build", "err-message", "settings-view", "settings-cards", "format"],
    ["fetchIssues", "setIssuesFilter", "issueViewClick"],
    {
      confirmSlot: (_repaint: unknown) => ({ armed: () => false, disarm: () => {}, arm: () => {} }),
      $: byId(els),
      getJson: async (path: string) => {
        paths.push(path);
        const qmark = path.indexOf("?");
        const base = qmark < 0 ? path : path.slice(0, qmark);
        const query = qmark < 0 ? "" : path.slice(qmark + 1);
        if (base === "/api/issues") return serveList(query, root);
        if (base === "/api/issues-show") return serveShow(query, root);
        throw new Error("the view asked for an unexpected path: " + path);
      },
      errorPanel: (title: string) => title,
    },
  );
  return { els, paths, ...fns };
}

test("the served /api/issues document paints the card's rows at their slots", async () => {
  const docs = await serveList("", repo);
  const scope = paintScope(repo);
  await scope.fetchIssues();
  const html = scope.els["issuescard"]!.innerHTML;
  // The join under test, first: the card paints the served rows, never its `d.issues || []`
  // fallback empty state — a one-sided rename of the served `issues` key lands here.
  assert.ok(!html.includes("no issues to show"), "the card paints the served rows, not the fallback empty state");
  // The served listing's own shape next, so the rename also reddens a named assertion rather
  // than a read of undefined further down: a read mirror with the ledger's whole-mirror counts.
  assert.equal(docs.read, true, "the seeded mirror reads");
  assert.equal(docs.empty, false);
  assert.ok(Array.isArray(docs.issues), "the served listing carries an issues array");
  assert.equal(docs.issues.length, 3, "the ledger's two open rows and its closed row");
  // The header span carries the served repo, branch and counts — the card follows the served
  // document's header (the join under test), in the CLI's counting words.
  assert.ok(
    html.includes(
      "<strong>GitHub issues</strong><span>" + escHtml(docs.repo!) + " (" + escHtml(docs.branch!) + "): " +
        docs.openCount + " open, " + docs.closedCount + " closed by tumwater",
    ),
    "the header span carries the served repo, branch and counts",
  );
  assert.ok(!html.includes("closed upstream"), "a zero upstream-close count keeps its clause out");
  assert.ok(html.includes(", checked "), "the header names the scan's age");
  // One row per served issue — the card follows the served rows, and the View buttons number them.
  assert.equal(
    [...html.matchAll(/data-action='issues-view'/g)].length,
    docs.issues.length,
    "one View button per served issue",
  );
  for (const r of docs.issues) {
    // The row's strong carries the served position and number and the served title inside it,
    // linked when the served url is http(s) (the card's link gate).
    const title = escHtml(r.title);
    const link = /^https?:\/\//i.test(r.url.trim())
      ? "<a rel='noopener' target='_blank' href='" + escHtml(r.url) + "'>" + title + "</a>"
      : title;
    assert.ok(
      html.includes("<strong>" + r.position + ". #" + r.number + " " + link + "</strong>"),
      `row #${r.number}'s strong carries the served position, number and title`,
    );
    // The mirror state and trust marker in the served row's own words.
    assert.ok(
      html.includes("<span>" + (r.mirrored ? "mirrored" : "not mirrored") + "</span>"),
      `row #${r.number}'s mirror-state span`,
    );
    assert.ok(
      html.includes(r.trusted ? "<span>trusted</span>" : "<span class='pill t-amber'>untrusted</span>"),
      `row #${r.number}'s trust span`,
    );
    // The row's View button carries the served position as its data-position.
    assert.ok(
      html.includes(`data-action='issues-view' data-position='${r.position}'>View</button>`),
      `row #${r.number}'s View button carries the served position`,
    );
  }
  // The unmirrored, untrusted row is the served #7 at its served spans.
  const seventh = docs.issues.find((r) => r.number === 7)!;
  assert.equal(seventh.mirrored, false, "the seed's #7 is unmirrored in the served document");
  assert.equal(seventh.trusted, false, "the seed's #7 is untrusted in the served document");
  assert.ok(html.includes("<span>not mirrored</span><span class='pill t-amber'>untrusted</span>"), "#7's row carries both served spans");
  // The fetch path asked for exactly the card's one GET, the bare listing.
  assert.deepEqual(scope.paths, ["/api/issues"]);
});

test("issueViewClick on the served first row opens it with handleIssuesShow's served text, and a second click collapses it without a second read", async () => {
  const docs = await serveList("", repo);
  const first = docs.issues[0]!;
  const show = await serveShow("position=" + first.position, repo);
  // The show document's own shape first: the card's slot paints the served `text` field, so a
  // renamed one reddens a named assertion here — without it the paint and the expectation both
  // read the field's absence and agree on esc's String() of undefined, pinning the drift.
  assert.equal(typeof show.text, "string", "the served show document carries a text field");
  assert.ok(show.text.length > 0, "the served detail text is not empty");
  // The show document's own fields name the row the list serves first.
  assert.equal(show.position, first.position, "the show read answers the asked position");
  assert.equal(show.number, first.number, "position names the same issue on both reads");
  assert.equal(show.title, first.title);
  const scope = paintScope(repo);
  await scope.fetchIssues();
  await scope.issueViewClick(String(first.position));
  const html = scope.els["issuescard"]!.innerHTML;
  // The read went to the show endpoint at the served position, and the served text lands in the
  // open row's slot verbatim — escaped, so markup inside it reaches the DOM as text.
  assert.deepEqual(scope.paths, ["/api/issues", "/api/issues-show?position=" + first.position]);
  assert.ok(
    html.includes("<pre class='mono'>" + escHtml(show.text) + "</pre>"),
    "the open slot carries handleIssuesShow's served text verbatim",
  );
  assert.ok(html.includes(`data-action='issues-view' data-position='${first.position}'>Hide</button>`), "the open row's button is a collapse");
  // A second click on the open row collapses it, asking the server nothing.
  await scope.issueViewClick(String(first.position));
  assert.deepEqual(scope.paths, ["/api/issues", "/api/issues-show?position=" + first.position], "collapsing never refetches");
  assert.ok(!scope.els["issuescard"]!.innerHTML.includes("<pre class='mono'>"), "the collapsed row carries no body");
});

test("setIssuesFilter re-serves at the ?q= path and repaints the count line and whole-list position", async () => {
  const docs = await serveList("", repo);
  const scope = paintScope(repo);
  await scope.fetchIssues();
  // "Fourth" sits only in the first served row's title: the grep matches exactly one row.
  await scope.setIssuesFilter({ grep: "Fourth" });
  const html = scope.els["issuescard"]!.innerHTML;
  // The stand-in dispatched the second fetch at the "?q=" path the card's own encoding built, and
  // the repaint is the filtered served document's.
  assert.deepEqual(scope.paths, ["/api/issues", "/api/issues?q=Fourth"]);
  const filtered = await serveList("q=Fourth", repo);
  assert.equal(filtered.issues.length, 1, "the filter matches exactly one served row");
  const kept = filtered.issues[0]!;
  assert.equal(kept.position, docs.issues[0]!.position, "the surviving row keeps its whole-list position");
  assert.equal(kept.number, 4);
  // The whole mirror's counts ride the filtered document unchanged (INV-DE3).
  assert.equal(filtered.openCount, docs.openCount);
  assert.equal(filtered.closedCount, docs.closedCount);
  assert.equal(filtered.upstreamClosedCount, docs.upstreamClosedCount);
  // The count line reads the served kept count over the served counts' sum.
  assert.ok(
    html.includes(
      "Showing " + filtered.issues.length + " of " +
        (filtered.openCount + filtered.closedCount + filtered.upstreamClosedCount) +
        " issues matching this filter.",
    ),
    "the card says how many rows the filter kept out of the whole mirror",
  );
  // The surviving row keeps its whole-list position and served title; the filtered-out rows
  // appear nowhere, and the box carries the filter back.
  assert.ok(html.includes("<strong>" + kept.position + ". #4 <a rel='noopener' target='_blank' href='" + escHtml(kept.url) + "'>Fourth</a></strong>"), "the surviving row's strong");
  assert.ok(!html.includes("Seventh"), "the filtered-out row appears nowhere");
  assert.match(html, /data-action='issues-grep'[^>]*value='Fourth'/, "the search box carries the filter back");
});

test("a repo with no ledger serves read:false and empty:true and paints the card's unread empty state", async () => {
  const unread = await serveList("", emptyRepo);
  assert.equal(unread.read, false, "an unread mirror reports read:false");
  assert.equal(unread.empty, true);
  assert.deepEqual(unread.issues, [], "an unread mirror lists nothing");
  assert.equal(unread.openCount, 0);
  assert.equal(unread.closedCount, 0);
  assert.equal(unread.upstreamClosedCount, 0);
  assert.equal(unread.repo, undefined, "an unread mirror names no remote");
  const scope = paintScope(emptyRepo);
  await scope.fetchIssues();
  const html = scope.els["issuescard"]!.innerHTML;
  assert.ok(
    html.includes("<div class='empty'>the GitHub issues mirror has not been read yet</div>"),
    "the card paints its unread empty state",
  );
  assert.ok(html.includes("<strong>GitHub issues</strong><span></span>"), "an unread mirror names no repo, branch or counts");
  assert.doesNotMatch(html, /\d+ open/, "an unread mirror names no counts");
  assert.deepEqual(scope.paths, ["/api/issues"]);
});
