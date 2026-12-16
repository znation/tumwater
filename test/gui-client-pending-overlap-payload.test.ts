import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { handleDiff } from "../src/gui/gui-endpoints.js";
import { initProject } from "../src/init/init.js";
import { ensureWorktree } from "../src/git/worktree.js";
import { roleLabel } from "../src/roles/role-labels.js";
import { captureJson } from "./fakes/fake-res.js";
import { makeRepo, commitIn } from "./fixtures/repo-fixtures.js";
import { GUI_CLIENT_PENDING_JS } from "../src/ui/gui/gui-client-pending.js";
import { GUI_CLIENT_DRAWER_JS } from "../src/ui/gui/gui-client-drawer.js";
import {
  clientRegion, ESC_LINE, iconStub, errorPanelDiv, noopStore,
} from "./helpers/gui-client-scope.js";
import { sleep } from "./helpers/wait.js";

// The dashboard's Pending view's Overlapping files card drill-down, joined to the documents
// handleDiff actually serves: the card's list (?overlaps=1) and each holder's path-scoped change
// (?role=<id>&path=<path>) run through captureJson over the overlaps pin's three-worktree seed
// (feature/qa/bugfix appending to notes.txt, solo.md and docs/guide.md), then through the view's
// real listener path: buildPendingView registers the $("pendingoverlaps") click listener over
// element stubs that capture it, the test fires the recorded row clicks into it over seeded
// roots, and the painted overlap-detail rows are read off the served documents. The chain is the
// GUI_CLIENT_JS concatenation order for the pieces the drill-down touches — esc, the format,
// labels and err-message regions, the pending-table builders, the drawer blob (overlapDetailHtml
// reaches drawerChangeHtml and diffPre through it) and the pending blob — with the boot-scope
// stand-ins injected. Every assertion reads a seed constant or a served document's own values,
// never a value read back from the client, so a field renamed in collectRoleChange's scoped
// document, in drawerChangeHtml's scoped arm, or in the card's click wiring reddens this file
// instead of silently degrading the drill-down with every suite green.

interface CaptureEl {
  dataset: Record<string, string>;
  innerHTML: string;
  value: string;
  listeners: Record<string, (ev?: unknown) => void>;
  addEventListener(type: string, fn: (ev?: unknown) => void): void;
}

interface OverlapsDoc {
  mainBranch: string;
  state: string;
  overlaps: Array<{ path: string; roles: string[] }>;
}

interface ScopedDoc {
  role: string;
  branch: string;
  mainBranch: string;
  state: string;
  ahead: number;
  commits: Array<{ sha: string; subject: string }>;
  diff: string;
  dirtyFiles: string[];
  uncommittedDiff: string;
  path: string;
}

interface OverlapScope {
  buildPendingView(): void;
  fetchPendingOverlaps(): Promise<void>;
  togglePendingOverlap(index: number): Promise<void>;
}

// The overlaps seed: the gui-endpoints overlaps pin's three-worktree pattern (feature/qa/bugfix
// appending to shared notes.txt and solo.md), plus one overlap under a subdirectory so the
// served document carries a docs/ path too. The served rows: docs/guide.md (bugfix, qa),
// notes.txt (feature, qa) and solo.md (bugfix, qa).
const overlapRepo = makeRepo();
await initProject(overlapRepo, "pending overlap drilldown");
fs.writeFileSync(path.join(overlapRepo, "notes.txt"), "seeded\n");
fs.writeFileSync(path.join(overlapRepo, "solo.md"), "seeded\n");
fs.mkdirSync(path.join(overlapRepo, "docs"));
fs.writeFileSync(path.join(overlapRepo, "docs", "guide.md"), "seeded\n");
commitIn(overlapRepo, "seed notes.txt, solo.md and docs/guide.md");
const ovFeature = await ensureWorktree(overlapRepo, "feature", "main");
const ovQa = await ensureWorktree(overlapRepo, "qa", "main");
const ovBugfix = await ensureWorktree(overlapRepo, "bugfix", "main");
fs.appendFileSync(path.join(ovFeature, "notes.txt"), "feature\n");
fs.appendFileSync(path.join(ovQa, "notes.txt"), "qa\n");
fs.appendFileSync(path.join(ovQa, "solo.md"), "qa\n");
fs.appendFileSync(path.join(ovBugfix, "solo.md"), "bugfix\n");
fs.appendFileSync(path.join(ovQa, "docs", "guide.md"), "qa\n");
fs.appendFileSync(path.join(ovBugfix, "docs", "guide.md"), "bugfix\n");
fs.writeFileSync(path.join(ovFeature, "feature.md"), "work\n");
commitIn(ovFeature, "feature work");

// Serve one form of the endpoint through the real handler over the seed and hand back the
// parsed document — the serveDiff/captureJson pattern of test/gui-client-diff-payload.test.ts.
async function serveDiff(query: string): Promise<{ status?: number; doc: unknown }> {
  const { captured, data } = await captureJson((res) => handleDiff(new URLSearchParams(query), res, overlapRepo));
  return { status: captured.status, doc: data };
}

const overlaps = await serveDiff("?overlaps=1");
const overlapsDoc = overlaps.doc as OverlapsDoc;

// The scoped URL the client builds for one holder at one path — the drill-down's fetch contract.
const scopedUrl = (role: string, p: string) =>
  "/api/diff?role=" + encodeURIComponent(role) + "&path=" + encodeURIComponent(p);

const scopedDocs = new Map<string, ScopedDoc>();
async function scopedDoc(role: string, p: string): Promise<ScopedDoc> {
  const key = role + "\u0000" + p;
  const cached = scopedDocs.get(key);
  if (cached) return cached;
  const served = await serveDiff("?role=" + encodeURIComponent(role) + "&path=" + encodeURIComponent(p));
  assert.equal(served.status, 200, "the scoped form serves for " + role + " at " + p);
  const doc = served.doc as ScopedDoc;
  scopedDocs.set(key, doc);
  return doc;
}

// The served overlap row for one path, with its index in the served list (the row button's
// data-overlap carries that index) and its holders in the collector's order.
function overlapRow(p: string): { index: number; roles: string[] } {
  const index = overlapsDoc.overlaps.findIndex((o) => o.path === p);
  assert.notEqual(index, -1, "the served overlaps document carries " + p);
  return { index, roles: overlapsDoc.overlaps[index]!.roles };
}

// A hand-deferrable response: the stale-answer case holds one row's scoped fetch open.
function deferred<T>(): { promise: Promise<T>; resolve: (v: T) => void } {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

// One rig: the script chain in the GUI_CLIENT_JS concatenation order with the boot-scope
// stand-ins, element stubs whose addEventListener captures the listeners buildPendingView
// registers, a getJson stand-in dispatching on the exact URL the client builds (the overlaps
// document for the card's list, `routes` for the scoped drill-down reads), and a clickClosest
// stand-in routing "[data-overlap]" to the mutable click target each fire sets — the listener
// reads b.dataset.overlap, not getAttribute. fire() drives the captured click listener with a
// fake event; the togglePendingOverlap promise the listener drops is irrelevant to the paint.
function makeRig(routes: Map<string, () => unknown>): {
  urls: string[];
  scope: OverlapScope;
  fire(index: number): void;
  card(): string;
} {
  const els = new Map<string, CaptureEl>();
  const el = (id: string): CaptureEl => {
    let node = els.get(id);
    if (!node) {
      node = {
        dataset: {}, innerHTML: "", value: "", listeners: {},
        addEventListener(type, fn) { node!.listeners[type] = fn; },
      };
      els.set(id, node);
    }
    return node;
  };
  const urls: string[] = [];
  let clickTarget: { dataset: Record<string, string> } | null = null;
  const inject: Record<string, unknown> = {
    $: el,
    getJson: async (url: string) => {
      urls.push(url);
      if (url === "/api/diff?overlaps=1") return overlaps.doc;
      const route = routes.get(url);
      if (!route) throw new Error("unexpected URL " + url);
      return route();
    },
    recall: () => null,
    // buildOnce returns true when it newly builds the view's shell (the panel-build region's
    // contract: false once built or when the panel is missing), and buildPendingView registers
    // its listeners only on the fresh build — so the stand-in answers true.
    buildOnce: () => true,
    clickClosest: (_ev: unknown, sel: string) => (sel === "[data-overlap]" ? clickTarget : null),
    postAction: async () => {},
    confirmSlot: () => ({ armed: () => false, arm: () => {}, disarm: () => {} }),
    // The drawer blob's top level builds its seven inline editors through editSlot (the roles
    // splice's factory, outside this chain), so a stand-in in the drawer rig's own shape.
    editSlot: (repaint: () => void) => ({
      get: () => null, roleIs: () => false,
      start() { repaint(); }, stop() { repaint(); }, close() {},
    }),
    errorPanel: errorPanelDiv,
    icon: iconStub,
    lastStatus: null,
    store: noopStore,
  };
  const keys = Object.keys(inject);
  const chain = [
    ESC_LINE,
    clientRegion("format"), clientRegion("labels"), clientRegion("err-message"), clientRegion("pending-table"),
    GUI_CLIENT_DRAWER_JS, GUI_CLIENT_PENDING_JS,
  ].join("\n");
  const run = new Function(...keys, `${chain}\nreturn { buildPendingView, fetchPendingOverlaps, togglePendingOverlap };`) as
    (...args: unknown[]) => OverlapScope;
  const scope = run(...keys.map((k) => inject[k]));
  return {
    urls,
    scope,
    fire(index: number) {
      clickTarget = { dataset: { overlap: String(index) } };
      const listener = els.get("pendingoverlaps")!.listeners.click!;
      listener({});
    },
    card: () => els.get("pendingoverlaps")!.innerHTML,
  };
}

// The occurrences of a substring, and the detail div's content (empty when the card paints none).
const countOf = (s: string, sub: string) => s.split(sub).length - 1;
const detailDiv = "<div class='overlap-detail'>";
function detailOf(card: string): string {
  const at = card.indexOf(detailDiv);
  assert.notEqual(at, -1, "the card paints an overlap-detail div");
  return card.slice(at + detailDiv.length);
}

// The plural word the served counts paint, spelled the way format's plural does.
const countWord = (n: number, one: string) => n + " " + one + (n === 1 ? "" : "s");

// The assertions one holder's detail section must carry: its heading at the roleLabel wording,
// and the served scoped document's own values through drawerChangeHtml — its branch, its
// ahead-of-main wording with the served base, its uncommitted wording with the served file
// list when the view holds uncommitted work at the path, its commit subjects, its patch's first
// line, and the scoped view's "limited to <path>" note.
async function assertHolderSection(detail: string, role: string, p: string): Promise<void> {
  const doc = await scopedDoc(role, p);
  assert.ok(detail.includes("<h3 class='mono'>" + roleLabel(role) + "</h3>"), `the detail heads ${role}'s section`);
  assert.ok(detail.includes(doc.branch), `${role}'s section carries the served branch`);
  assert.ok(
    detail.includes(countWord(doc.ahead, "commit") + " ahead of " + doc.mainBranch),
    `${role}'s section carries the served ahead wording`,
  );
  assert.ok(detail.includes("limited to " + doc.path), `${role}'s section carries the scoped note`);
  for (const c of doc.commits) {
    assert.ok(detail.includes(c.subject), `${role}'s section carries the served commit's subject`);
  }
  if (doc.diff) {
    assert.ok(detail.includes(doc.diff.split("\n")[0]!.trim()), `${role}'s section carries the served patch`);
  }
  if (doc.dirtyFiles.length > 0) {
    assert.ok(
      detail.includes(countWord(doc.dirtyFiles.length, "uncommitted file")),
      `${role}'s section carries the served dirty count`,
    );
    assert.ok(
      detail.includes("Uncommitted: " + doc.dirtyFiles.join(", ")),
      `${role}'s section carries the served dirty files`,
    );
  }
}

const notes = overlapRow("notes.txt");
const guide = overlapRow("docs/guide.md");

test("handleDiff serves the drill-down's documents", async () => {
  assert.equal(overlaps.status, 200, "the card's list form serves");
  for (const o of overlapsDoc.overlaps) {
    for (const role of o.roles) {
      const doc = await scopedDoc(role, o.path);
      assert.equal(doc.state, "ready");
      assert.equal(doc.path, o.path);
    }
  }
});

test("the captured listener's row click fetches one scoped document per holder and paints the served values", async () => {
  const routes = new Map<string, () => unknown>();
  for (const role of notes.roles) {
    const doc = await scopedDoc(role, "notes.txt");
    routes.set(scopedUrl(role, "notes.txt"), () => doc);
  }
  const rig = makeRig(routes);
  rig.scope.buildPendingView();
  await rig.scope.fetchPendingOverlaps();
  rig.fire(notes.index);
  await sleep(10);
  // Exactly one scoped fetch per holding role, at the URLs the client's drill-down builds.
  assert.deepEqual(
    rig.urls,
    ["/api/diff?overlaps=1", ...notes.roles.map((role) => scopedUrl(role, "notes.txt"))],
    "the row click fetches one scoped document per holder",
  );
  const card = rig.card();
  // The detail div sits under the clicked row, and one h3 per holder inside it.
  assert.equal(countOf(card, detailDiv), 1, "the card paints one overlap-detail div");
  assert.ok(card.indexOf(detailDiv) > card.indexOf(`data-overlap='${notes.index}'`), "the detail sits under the row");
  const detail = detailOf(card);
  assert.equal(countOf(detail, "<h3 class='mono'>"), notes.roles.length, "one heading per holder");
  for (const role of notes.roles) await assertHolderSection(detail, role, "notes.txt");
  // No render degradation anywhere: a renamed or dropped field would paint undefined/NaN.
  assert.doesNotMatch(card, /undefined|NaN/, "the card paints no undefined or NaN");
});

test("firing the listener paints each holder's Loading… row before any scoped response settles", async () => {
  const held = deferred<ScopedDoc>();
  const routes = new Map<string, () => unknown>();
  const qaDoc = await scopedDoc("qa", "notes.txt");
  routes.set(scopedUrl("feature", "notes.txt"), () => held.promise);
  routes.set(scopedUrl("qa", "notes.txt"), () => qaDoc);
  const rig = makeRig(routes);
  rig.scope.buildPendingView();
  await rig.scope.fetchPendingOverlaps();
  rig.fire(notes.index);
  // The listener drops togglePendingOverlap's promise, and the paint lands synchronously before
  // any scoped response settles: every holder's row reads Loading… under its heading.
  const loading = rig.card();
  assert.equal(countOf(loading, "<p class='muted'>Loading…</p>"), notes.roles.length, "every holder loads first");
  assert.equal(countOf(loading, "<h3 class='mono'>"), notes.roles.length, "the loading rows head per holder");
  held.resolve(await scopedDoc("feature", "notes.txt"));
  await sleep(10);
  const settled = rig.card();
  assert.equal(countOf(settled, "Loading…"), 0, "the held row settles into the served values");
  await assertHolderSection(detailOf(settled), "feature", "notes.txt");
});

test("a second click on the open row closes the detail with no further scoped fetch", async () => {
  const routes = new Map<string, () => unknown>();
  for (const role of notes.roles) {
    const doc = await scopedDoc(role, "notes.txt");
    routes.set(scopedUrl(role, "notes.txt"), () => doc);
  }
  const rig = makeRig(routes);
  rig.scope.buildPendingView();
  await rig.scope.fetchPendingOverlaps();
  rig.fire(notes.index);
  await sleep(10);
  assert.equal(countOf(rig.card(), detailDiv), 1, "the first click opens the detail");
  const urlsAfterOpen = rig.urls.length;
  rig.fire(notes.index);
  assert.equal(countOf(rig.card(), detailDiv), 0, "the second click closes the detail");
  assert.equal(rig.urls.length, urlsAfterOpen, "closing fetches no further scoped document");
});

test("a stale scoped answer landing after another row opened is dropped", async () => {
  const held = deferred<ScopedDoc>();
  const routes = new Map<string, () => unknown>();
  const bugfixGuide = await scopedDoc("bugfix", "docs/guide.md");
  const qaNotes = await scopedDoc("qa", "notes.txt");
  const featureNotes = await scopedDoc("feature", "notes.txt");
  routes.set(scopedUrl("bugfix", "docs/guide.md"), () => bugfixGuide);
  routes.set(scopedUrl("qa", "docs/guide.md"), () => held.promise);
  routes.set(scopedUrl("feature", "notes.txt"), () => featureNotes);
  routes.set(scopedUrl("qa", "notes.txt"), () => qaNotes);
  const rig = makeRig(routes);
  rig.scope.buildPendingView();
  await rig.scope.fetchPendingOverlaps();
  // Open the guide row, let its bugfix read settle, then open the notes row and let it settle.
  rig.fire(guide.index);
  await sleep(10);
  rig.fire(notes.index);
  await sleep(10);
  // Now the held guide/qa answer lands: togglePendingOverlap's stale-answer guard drops it, so
  // the card still shows only the notes row's detail — both rows' URLs were fetched, and the
  // painted detail names only the second path's holders and values.
  held.resolve(await scopedDoc("qa", "docs/guide.md"));
  await sleep(10);
  const card = rig.card();
  assert.equal(countOf(card, detailDiv), 1, "the card paints one overlap-detail div");
  assert.ok(card.indexOf(detailDiv) > card.indexOf(`data-overlap='${notes.index}'`), "the detail sits under the notes row");
  assert.ok(rig.urls.includes(scopedUrl("qa", "docs/guide.md")), "the held row's URL was fetched");
  assert.ok(rig.urls.includes(scopedUrl("bugfix", "docs/guide.md")), "the guide row's other URL was fetched");
  const detail = detailOf(card);
  assert.ok(detail.includes("<h3 class='mono'>" + roleLabel("feature") + "</h3>"), "the notes row's holder heads");
  assert.ok(!detail.includes("<h3 class='mono'>" + roleLabel("bugfix") + "</h3>"), "the stale row's holder is absent");
  assert.ok(detail.includes("limited to notes.txt"), "the painted detail names only the second path");
  assert.ok(!detail.includes("limited to docs/guide.md"), "the stale path's detail is absent");
  assert.doesNotMatch(card, /undefined|NaN/, "the card paints no undefined or NaN");
});

test("a rejecting scoped fetch paints its message, and a message-less rejection the fallback", async () => {
  const routes = new Map<string, () => unknown>();
  routes.set(scopedUrl("feature", "notes.txt"), () => Promise.reject(new Error("boom")));
  routes.set(scopedUrl("qa", "notes.txt"), () => Promise.reject("no message"));
  const rig = makeRig(routes);
  rig.scope.buildPendingView();
  await rig.scope.fetchPendingOverlaps();
  rig.fire(notes.index);
  await sleep(10);
  const detail = detailOf(rig.card());
  assert.ok(detail.includes("<p class='muted'>boom</p>"), "the thrown Error's message paints");
  assert.ok(
    detail.includes("<p class='muted'>Pending change unavailable</p>"),
    "the message-less rejection paints the fallback",
  );
  assert.doesNotMatch(rig.card(), /undefined|NaN/, "the card paints no undefined or NaN");
});
