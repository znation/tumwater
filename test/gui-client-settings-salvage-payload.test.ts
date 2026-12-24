import test from "node:test";
import assert from "node:assert/strict";
import { buildGuiRoutes } from "../src/gui/gui-routes.js";
import { handleSalvageList } from "../src/gui/gui-endpoint-commands.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { seedSalvagePair, OLDER_TEXT } from "./fixtures/salvage-fixtures.js";
import { SETTINGS_REGIONS, byId, clientScope, settingsStands } from "./helpers/gui-client-scope.js";

// The dashboard's Settings view Salvaged patches card joined to the document
// handleSalvageList actually serves: the payload-to-render family's Salvaged-card join, after
// the sibling joins fed the served documents into the Usage/Failures/History/Pending surfaces,
// the config and brief/principles cards, and the stats tiles. The two halves are each pinned in
// isolation — test/gui-salvage.test.ts the served shape, test/gui-client-settings.test.ts the
// card's renderers against hand-built literals — and this file is the join: renaming `patches`
// in handleSalvageList's sendJson and updating the endpoint pin the way a one-sided change would
// leaves the card painting its `d.patches || []` fallback — "no salvaged workspace patches are
// kept for you" — for every repo with kept patches, with both suites green; here that rename
// reddens the row assertions instead.
//
// The seed: test/fixtures/salvage-fixtures.ts's seedSalvagePair — a.patch three hours old
// holding OLDER_TEXT (a parseable diff), b.patch 30 seconds old holding NEWER_TEXT — plus the
// fixture's pending/feature/x.patch and notes.txt, which must stay out of the served list and
// out of the painted card. No tumwater.json in the repo, so the handler's per-request
// liveConfig read answers defaultConfig()'s 7-day window and both rows' prune clause reads
// "prune deadline in 7d", the phrasing test/gui-salvage.test.ts's served pin documents. The
// serve is the handler's real form over captureJson, run per request; the paint is the view's
// real fetch path — fetchSalvage and setSalvageFilter over the settings-view/settings-cards
// region chain with a getJson stand-in that dispatches on the request path, "/api/salvage" and
// its "?q=" forms, back to handleSalvageList over the seeded repo, and a per-id $ stub. Every
// painted assertion reads the served document's own fields — position, file, size, prune, total
// — never values recomputed by calling the code under test. The View click's read joins here too:
// salvageViewClick's ask fires at the very handler the route table names — buildGuiRoutes' "GET
// /api/salvage-show" key — over the seeded repo, and the served document paints the open row's
// slot; the served-side and hand-literal halves of that read stay pinned in isolation
// (test/gui-salvage.test.ts's show pins, test/gui-client-settings.test.ts's salvageViewClick pin).
// The card's remaining interactions stay out of scope: the two-click Apply/Drop POSTs, and the
// error-panel path.

interface ServedSalvageRow {
  position: number;
  file: string;
  savedAt: number;
  bytes: number;
  size: string;
  prune: string;
}

interface ServedSalvageDoc {
  patches: ServedSalvageRow[];
  total: number;
}

interface ServedShowDoc {
  position: number;
  file: string;
  savedAt: number;
  bytes: number;
  size: string;
  stat: string | null;
  patch: string;
}

// The served esc() contract (GUI_CLIENT_JS's esc line), mirrored so an assertion escapes a
// served value the way the card's render escapes it.
const escHtml = (s: string): string =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// The fixture's OLDER_TEXT as the format region's documented diffHtml rule renders it: the ---
// and +++ file headers plain, the @@ hunk line, the - removal and the + addition in their spans,
// and the trailing newline's empty line plain. Written out here so the slot assertion reads the
// documented rendering of a known fixture body, never a copy of what the code printed.
const renderedOlderPatch = [
  "--- a/f",
  "+++ b/f",
  "<span class='diff-hunk'>@@ -1 +1 @@</span>",
  "<span class='diff-del'>-old</span>",
  "<span class='diff-add'>+new</span>",
  "",
].join("\n");

// The two fixture repos, built once for the file: the seeded pair repo, and a repo with no
// salvage dir at all for the empty scenario.
const repo = makeRepo();
seedSalvagePair(repo);
const emptyRepo = makeRepo();

// Serve one ask of the endpoint through the fake response and hand back the parsed document.
async function serveSalvage(query: string, root: string): Promise<ServedSalvageDoc> {
  const { captured, data } = await captureJson((res) => handleSalvageList(new URLSearchParams(query), res, root));
  assert.equal(captured.status, 200, "GET /api/salvage serves 200");
  return data as ServedSalvageDoc;
}

// Fire one ask of the show endpoint through the very handler the route table names —
// buildGuiRoutes' "GET /api/salvage-show" lookup key over the given root — so the rig's
// dispatch and the table's key must agree on the path, and the served document is the
// handler's own sendJson build over the seeded repo.
async function serveShow(path: string, root: string): Promise<{ captured: { status?: number }; data: unknown }> {
  const routes = buildGuiRoutes(root, null);
  const qmark = path.indexOf("?");
  const handler = routes["GET " + (qmark < 0 ? path : path.slice(0, qmark))];
  assert.ok(handler, "the route table names GET /api/salvage-show");
  const target = new URL("http://127.0.0.1" + path);
  return captureJson((res) => handler(fakeReq(""), res, target));
}

interface PaintScope {
  els: Record<string, { innerHTML: string; dataset: Record<string, string> }>;
  paths: string[];
  fetchSalvage(): Promise<void>;
  setSalvageFilter(text: string): Promise<void>;
  salvageViewClick(position: string): Promise<void>;
}

// Build the settingsScope chain test/gui-client-settings.test.ts builds — the same regions,
// asking for the card's two fetchers and its row's View click — with a getJson that dispatches
// on path: the bare "/api/salvage" and its "?q=" encodings to handleSalvageList, and the
// "/api/salvage-show?position=" ask through buildGuiRoutes' "GET /api/salvage-show" key to the
// very handler the route table names — both served live over the given repo — recording every
// path the view asks for, and a per-id $ stub over the two elements the fetch path touches (the
// view skeleton and the card).
function paintScope(root: string): PaintScope {
  const els: Record<string, { innerHTML: string; dataset: Record<string, string> }> = {};
  for (const id of ["settings-view", "salvagecard"]) {
    els[id] = { innerHTML: "", dataset: {} };
  }
  const paths: string[] = [];
  const fns = clientScope<{
    fetchSalvage(): Promise<void>;
    setSalvageFilter(text: string): Promise<void>;
    salvageViewClick(position: string): Promise<void>;
  }>(
    SETTINGS_REGIONS,
    ["fetchSalvage", "setSalvageFilter", "salvageViewClick"],
    {
      ...settingsStands,
      $: byId(els),
      getJson: async (path: string) => {
        paths.push(path);
        if (path.startsWith("/api/salvage-show?")) {
          const served = await serveShow(path, root);
          assert.equal(served.captured.status, 200, "GET /api/salvage-show serves 200");
          return served.data;
        }
        if (path === "/api/salvage" || path.startsWith("/api/salvage?")) {
          return serveSalvage(path === "/api/salvage" ? "" : path.slice("/api/salvage?".length), root);
        }
        throw new Error("the view asked for an unexpected path: " + path);
      },
    },
  );
  return { els, paths, ...fns };
}

test("the served /api/salvage document paints the card's rows at their slots", async () => {
  const docs = await serveSalvage("", repo);
  const scope = paintScope(repo);
  await scope.fetchSalvage();
  const html = scope.els["salvagecard"]!.innerHTML;
  // The header row, then one settings-row per served patch: the card follows the served
  // document's rows — the join under test — and the fixture's pending patch and notes.txt
  // appear nowhere. The served listing's own shape first, so a renamed `patches` reddens a
  // named assertion rather than a read of undefined.
  assert.ok(Array.isArray(docs.patches), "the served listing carries a patches array");
  assert.ok(html.includes("<strong>Salvaged patches</strong>"), "the card carries its header row");
  assert.equal(
    [...html.matchAll(/data-action='salvage-view'/g)].length,
    docs.patches.length,
    "one row per served patch",
  );
  assert.ok(!html.includes("x.patch") && !html.includes("notes.txt"), "the pending patch and notes.txt stay out");
  for (const p of docs.patches) {
    // The row's strong carries the served position and file; its saved span carries the served
    // document's own size and prune strings after the card's fmtAgo of the served savedAt.
    assert.ok(html.includes("<strong>" + p.position + ". " + escHtml(p.file) + "</strong>"), `row ${p.file}'s strong`);
    assert.ok(
      html.includes("saved ") && html.includes(", " + escHtml(p.size) + ", " + escHtml(p.prune) + "</span>"),
      `row ${p.file}'s saved span carries the served size and prune`,
    );
    // The row's three buttons carry the served position as their data-position.
    for (const action of ["salvage-view", "salvage-apply", "salvage-drop"]) {
      assert.ok(
        html.includes(`data-action='${action}' data-position='${p.position}'>`),
        `row ${p.file}'s ${action} button carries the served position`,
      );
    }
  }
  // The fetch path asked for exactly the card's one GET, the bare listing.
  assert.deepEqual(scope.paths, ["/api/salvage"]);
});

test("salvageViewClick on a served row opens its slot with what the route table's handleSalvageShow serves, and a second click collapses it without a second read", async () => {
  const docs = await serveSalvage("", repo);
  const first = docs.patches[0]!;
  // The served read's own fields first, against the served list row: the join's two reads must
  // agree on position, file and size, and the show document must carry the fixture's patch text
  // and a diffstat — a renamed field reddens a named assertion here, not a read of undefined.
  const show = (await serveShow("/api/salvage-show?position=" + first.position, repo)).data as ServedShowDoc;
  assert.equal(show.position, first.position, "the show read answers the asked position");
  assert.equal(show.file, first.file, "the show read names the same file as the list row");
  assert.equal(show.size, first.size, "the show read carries the list row's own size");
  assert.equal(show.patch, OLDER_TEXT, "the served patch is the fixture's older text verbatim");
  assert.ok(show.stat !== null, "a parseable diff gets a diffstat");
  assert.ok(show.stat!.includes("1 file changed"), "the diffstat names its changed file");

  const scope = paintScope(repo);
  await scope.fetchSalvage();
  await scope.salvageViewClick(String(first.position));
  const html = scope.els["salvagecard"]!.innerHTML;
  // The read went to the show endpoint at the served position — the exact path the view's own
  // rowViewClick built — and the route table's handler served it: the join under test.
  assert.deepEqual(scope.paths, ["/api/salvage", "/api/salvage-show?position=" + first.position]);
  // The open slot's header line carries the served position, file and size in the card's
  // wording; the age phrase between them is fmtAgo's documented form, not this join's claim.
  assert.ok(
    html.includes("<div class='sub'>" + show.position + ". " + escHtml(show.file) + " — saved "),
    "the slot's header line carries the served position and file",
  );
  assert.ok(html.includes(", " + escHtml(show.size) + "</div>"), "the header line ends with the served size");
  // The git apply --stat block and the patch text land verbatim in the slot, the diff's lines
  // coloured by the format region's diffHtml; only the clicked row's slot is open.
  assert.ok(
    html.includes("<pre class='mono'>" + escHtml(show.stat!) + "</pre>"),
    "the slot carries the served diffstat verbatim",
  );
  assert.ok(
    html.includes("<pre class='mono diff'>" + renderedOlderPatch + "</pre>"),
    "the slot carries the served patch text through diffHtml",
  );
  assert.equal(
    [...html.matchAll(/<pre class='mono diff'>/g)].length,
    1,
    "only the clicked row's slot is open",
  );
  // The open row's button is a collapse, and a second click on it closes the slot asking the
  // server nothing — the served body is kept, so the collapse never refetches the read.
  assert.ok(
    html.includes("data-action='salvage-view' data-position='" + first.position + "'>Hide</button>"),
    "the open row's button is a collapse",
  );
  await scope.salvageViewClick(String(first.position));
  assert.deepEqual(
    scope.paths,
    ["/api/salvage", "/api/salvage-show?position=" + first.position],
    "collapsing never refetches",
  );
  assert.ok(
    !scope.els["salvagecard"]!.innerHTML.includes("<pre class='mono diff'>"),
    "the collapsed row carries no body",
  );
});

test("setSalvageFilter re-serves at the ?q= path and repaints the count line and whole-list position", async () => {
  const docs = await serveSalvage("", repo);
  const scope = paintScope(repo);
  await scope.fetchSalvage();
  // "old" sits only in the first patch's body (OLDER_TEXT's "-old" line): a name-only filter
  // would answer no rows, and a renumbering filter would answer it as position 1 regardless of
  // the whole-list numbering the server keeps (INV-SV1).
  await scope.setSalvageFilter("old");
  const html = scope.els["salvagecard"]!.innerHTML;
  // The stand-in dispatched the second fetch at the "?q=" path the card's own encoding built,
  // and the repaint is the filtered served document's.
  assert.deepEqual(scope.paths, ["/api/salvage", "/api/salvage?q=old"]);
  const filtered = await serveSalvage("q=old", repo);
  assert.ok(Array.isArray(filtered.patches), "the filtered listing carries a patches array");
  assert.equal(filtered.patches.length, 1, "the filter matches exactly one served patch");
  assert.equal(filtered.total, docs.total, "the filtered document still answers the whole-list count");
  // The count line reads the served document's own kept and total counts.
  assert.ok(
    html.includes("Showing " + filtered.patches.length + " of " + filtered.total + " patches matching this filter."),
    "the card says how many rows the filter hid",
  );
  // The surviving row keeps its whole-list position — the number the unfiltered document gives
  // the same file — with its served size and prune, and the filtered-out patch appears nowhere.
  const row = filtered.patches[0]!;
  const unfiltered = docs.patches.find((p) => p.file === row.file)!;
  assert.equal(row.position, unfiltered.position, "the surviving row keeps its whole-list position");
  assert.ok(html.includes("<strong>" + row.position + ". " + escHtml(row.file) + "</strong>"), "the surviving row's strong");
  assert.ok(html.includes(", " + escHtml(row.size) + ", " + escHtml(row.prune) + "</span>"), "the surviving row's saved span");
  assert.ok(html.includes("data-action='salvage-view' data-position='" + row.position + "'>View</button>"), "the surviving row's View button");
  const gone = docs.patches.find((p) => p.file !== row.file)!;
  assert.ok(!html.includes(gone.file), "the filtered-out patch appears nowhere");
  // The box carries the filter back, so a repaint keeps what the operator typed.
  assert.match(html, /data-action='salvage-grep'[^>]*value='old'/);
});

test("a repo with no salvage dir serves the empty list and paints the card's empty state", async () => {
  const empty = await serveSalvage("", emptyRepo);
  assert.deepEqual(empty, { patches: [], total: 0 }, "the empty repo serves the empty document");
  const scope = paintScope(emptyRepo);
  await scope.fetchSalvage();
  const html = scope.els["salvagecard"]!.innerHTML;
  assert.ok(html.includes("no salvaged workspace patches are kept for you"), "the card paints its empty state");
  assert.ok(!html.includes("data-action='salvage-apply'"), "the empty card paints no row buttons");
  assert.deepEqual(scope.paths, ["/api/salvage"]);
});
