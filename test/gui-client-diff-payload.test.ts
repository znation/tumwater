import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { handleDiff } from "../src/gui/gui-endpoints.js";
import { initProject } from "../src/init/init.js";
import { ensureWorktree } from "../src/git/worktree.js";
import { captureJson } from "./fakes/fake-res.js";
import { makeRepo, commitIn } from "./fixtures/repo-fixtures.js";
import { GUI_CLIENT_PENDING_JS } from "../src/ui/gui/gui-client-pending.js";
import {
  clientRegion, ESC_LINE, byId, iconStub, errorPanelDiv, noopClickClosest, noopStore,
} from "./helpers/gui-client-scope.js";
import { sleep } from "./helpers/wait.js";

// The dashboard's Pending view, joined to the documents /api/diff actually serves: the team
// roster (handleDiff's no-param form) and the overlaps document (?overlaps=1) are served through
// captureJson over two seeded fixture repos — the team-roster pin's and the overlaps pin's seed
// patterns from test/gui-endpoints.test.ts — then painted through the view's real fetch path:
// the pending-table region's builders plus the GUI_CLIENT_PENDING_JS blob run in one function
// scope with the boot-scope stand-ins (lastStatus, recall, buildOnce, confirmSlot, …) and a
// getJson stand-in returning the served document per URL. Every assertion reads a seed constant
// or the seed's own shape, never a value read back from the served document, so a field the
// renders read renamed or dropped on either document — the roster's branch/state/mainBranch and
// the overlaps document's fields, none of them named by the server pins' slices — reddens this
// file instead of silently degrading the Pending view to undefined.

interface StandInEl {
  dataset: Record<string, string>;
  innerHTML: string;
  value: string;
  addEventListener(type: string, fn: (ev: unknown) => void): void;
}

interface ServedTeamDoc {
  mainBranch: string;
  roles: Array<{
    role: string;
    branch: string;
    state: string;
    ahead: number;
    commits: Array<{ sha: string; subject: string }>;
    dirtyFiles: string[];
  }>;
}

// Serve one form of the endpoint through the fake response and hand back the parsed document.
async function serveDiff(
  query: string,
  root: string,
): Promise<{ status?: number; doc: unknown }> {
  const { captured, data } = await captureJson((res) => handleDiff(new URLSearchParams(query), res, root));
  return { status: captured.status, doc: data };
}

// The team-roster seed: the gui-endpoints team pin's own pattern — a committed notes.txt on
// main, a feature worktree holding one committed file and one uncommitted append — so the
// served roster carries feature with ahead 1, a commit whose subject is the seeded one, and a
// dirty file list naming the appended file. Every other role's worktree is absent.
const teamRepo = makeRepo();
await initProject(teamRepo, "diff payload team");
fs.writeFileSync(path.join(teamRepo, "notes.txt"), "seeded\n");
commitIn(teamRepo, "seed notes.txt");
const teamWt = await ensureWorktree(teamRepo, "feature", "main");
fs.writeFileSync(path.join(teamWt, "feature.md"), "work\n");
commitIn(teamWt, "feature work");
fs.appendFileSync(path.join(teamWt, "notes.txt"), "uncommitted\n");

// The overlaps seed: the gui-endpoints overlaps pin's three-worktree pattern (feature/qa/bugfix
// appending to shared notes.txt and solo.md), plus one overlap under a subdirectory so the
// painted Folder picker has a served directory to offer. The served document carries three
// overlap rows: docs/guide.md, notes.txt and solo.md.
const overlapRepo = makeRepo();
await initProject(overlapRepo, "diff payload overlaps");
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

// The seeded overlaps, as the fixture knows them: each path and the set of roles holding it.
// The painted row's holder order is the collector's holdings order, so the assertions compare
// sets, not sequences.
const seededOverlaps: Array<{ path: string; roles: string[] }> = [
  { path: "docs/guide.md", roles: ["qa", "bugfix"] },
  { path: "notes.txt", roles: ["feature", "qa"] },
  { path: "solo.md", roles: ["bugfix", "qa"] },
];

const team = await serveDiff("", teamRepo);
const overlaps = await serveDiff("?overlaps=1", overlapRepo);

// Build the Pending view's chain — the script's esc line, the format/labels/err-message
// regions, the pending-table builders, and the GUI_CLIENT_PENDING_JS blob — with the
// boot-scope stand-ins the module reaches through the concatenation, and drive fetchPending()
// once over both served documents. Returns the painted pendingbody and pendingoverlaps and the
// endpoint URLs the view asked for.
async function paintPending(docs: { team: unknown; overlaps: unknown }): Promise<{ body: string; card: string; urls: string[] }> {
  const els: Record<string, StandInEl> = {};
  for (const id of ["pendingbody", "pendingoverlaps", "pendingqueue", "pendingreviews", "pendingrefresh", "pendingreviewgrep"]) {
    els[id] = { dataset: {}, innerHTML: "", value: "", addEventListener(_type, _fn) {} };
  }
  const urls: string[] = [];
  const inject: Record<string, unknown> = {
    $: byId(els),
    getJson: async (url: string) => { urls.push(url); return url === "/api/diff?overlaps=1" ? docs.overlaps : docs.team; },
    recall: () => null,
    buildOnce: () => false,
    clickClosest: noopClickClosest,
    postAction: (_p: string, _b: unknown, pick: (d: unknown) => unknown) => pick({ message: "ok" }),
    confirmSlot: () => ({ armed: () => false, arm: () => {}, disarm: () => {} }),
    errorPanel: errorPanelDiv,
    icon: iconStub,
    lastStatus: null,
    store: noopStore,
  };
  const keys = Object.keys(inject);
  const chain = [
    ESC_LINE,
    clientRegion("format"), clientRegion("labels"), clientRegion("err-message"), clientRegion("pending-table"),
    GUI_CLIENT_PENDING_JS,
  ].join("\n");
  const run = new Function(...keys, `${chain}\nreturn { fetchPending };`) as
    (...args: unknown[]) => { fetchPending(): Promise<void> };
  const { fetchPending } = run(...keys.map((k) => inject[k]));
  await fetchPending();
  // fetchPending fires fetchPendingOverlaps without awaiting it; one macrotask tick lets the
  // overlaps fetch's paint land (the same settle the debounced-grep tests use).
  await sleep(10);
  return { body: els.pendingbody!.innerHTML, card: els.pendingoverlaps!.innerHTML, urls };
}

const painted = await paintPending({ team: team.doc, overlaps: overlaps.doc });

// One roster row's HTML: the <tr segment carrying that role's data-open.
function rowFor(html: string, role: string): string {
  const row = html.split("<tr").find((part) => part.includes(`data-open='${role}'`));
  assert.ok(row, `the roster paints a row for ${role}`);
  return row;
}

// A literal escaped for a regex character class of its own.
const reEscape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

test("handleDiff serves the Pending view's two documents", () => {
  assert.equal(team.status, 200);
  assert.equal(overlaps.status, 200);
  assert.deepEqual(painted.urls, ["/api/diff?overlaps=1", "/api/diff"], "the view asks both forms of the endpoint");
  const doc = team.doc as ServedTeamDoc;
  assert.equal(doc.mainBranch, "main", "the fixture repo's base is main");
  const feature = doc.roles.find((r) => r.role === "feature")!;
  assert.equal(feature.ahead, 1);
  assert.equal(feature.commits[0]!.subject, "feature work");
  assert.deepEqual(feature.dirtyFiles, ["notes.txt"]);
});

test("the served team document paints its roster's own values through fetchPending", () => {
  const body = painted.body;
  // The header reads the document's mainBranch.
  assert.ok(body.includes("Ahead of main"), "the Ahead column names the served base branch");
  // The seeded role's row carries the document's own values: its label, its branch (the
  // fixture's tumwater/<role> naming), the state wording its served "ready" state with work
  // earns, the ahead count and commit subject the collector measured, and the dirty count with
  // the seeded file's name in its title.
  const feature = rowFor(body, "feature");
  assert.ok(feature.includes(">feature<"), "the row labels the served role");
  assert.ok(feature.includes("tumwater/feature"), "the row carries the served branch");
  assert.ok(feature.includes("<span class='res t-indigo'>pending</span>"), "the row paints the pending state wording");
  assert.ok(feature.includes("1 commit"), "the row paints the served ahead count");
  assert.match(feature, /<div class='mono clamp1'>[0-9a-f]+ feature work/, "the row paints the served commit's sha and subject");
  assert.match(feature, /title='notes\.txt'[^>]*>1 file</, "the row paints the dirty count with the seeded file in its title");
  // A role whose worktree the fixture never created degrades to the served "absent" state.
  assert.ok(rowFor(body, "qa").includes("no worktree"), "an absent role degrades in its row");
  // No render degradation anywhere: a renamed or dropped field would paint undefined/NaN.
  assert.doesNotMatch(body, /undefined|NaN/, "the roster paints no undefined or NaN");
});

test("the served overlaps document paints the card's pickers and rows through fetchPending", () => {
  const card = painted.card;
  assert.ok(card.includes("<h2>Overlapping files</h2>"), "the card's heading paints");
  // The Role picker offers exactly the seeded holders, sorted, under the picker's own
  // "All roles" lead.
  assert.ok(card.includes("id='pendingoverlaprole'"), "the Role picker paints");
  for (const id of ["bugfix", "feature", "qa"]) {
    assert.ok(card.includes(`<option value='${id}'>${id}</option>`), `the Role picker offers ${id}`);
  }
  // The Folder picker offers the seeded subdirectory (the top-level paths add no directory).
  assert.ok(card.includes("id='pendingoverlapdir'"), "the Folder picker paints");
  assert.ok(card.includes("<option value='docs'>docs/</option>"), "the Folder picker offers the served directory");
  // One row per served overlap path, naming its served holders.
  assert.equal([...card.matchAll(/data-overlap='/g)].length, seededOverlaps.length, "one row per served overlap");
  for (const o of seededOverlaps) {
    const m = new RegExp(`data-overlap='\\d+'>${reEscape(o.path)}: ([^<]+)<`).exec(card);
    assert.ok(m, `the served ${o.path} row paints`);
    const named = m[1]!.split(",").map((s) => s.trim()).sort();
    assert.deepEqual(named, [...o.roles].sort(), `the ${o.path} row names its served holders`);
  }
});
