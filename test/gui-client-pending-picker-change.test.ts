import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_PENDING_JS } from "../src/ui/gui/gui-client-pending.js";
import { GUI_CLIENT_DRAWER_JS } from "../src/ui/gui/gui-client-drawer.js";
import {
  clientRegion, ESC_LINE, iconStub, errorPanelDiv, noopStore,
} from "./helpers/gui-client-scope.js";
import { sleep } from "./helpers/wait.js";

// The Pending view's three picker change listeners joined to the client-side repaints they
// drive: buildPendingView registers one change listener on each of the three cards — the queue
// card's Role picker, the reviews card's Role/State pickers and requeue-since date, the
// overlaps card's Role and Folder pickers — and each sets a state variable and repaints the
// card from the payload already held, with no fetch of its own. Only the builders were pinned:
// no test fired these listeners, so dropping a repaint call, dropping the overlaps pick's
// pendingOverlapOpen = null, breaking a state set, or renaming a picker id deadened the
// pickers with every suite green. This file runs the pending view's chain — the writes rig's
// ESC_LINE plus the format, labels, err-message and pending-table regions, the drawer blob
// (the overlaps drill-down's settled detail rows reach drawerChangeHtml and commitRowsHtml
// through it) and the whole GUI_CLIENT_PENDING_JS blob — in one function scope over seeded
// documents, captures each card's recorded change handler, fires it with a fake event, and
// reads the repainted card HTML and the recorded asks. Every assertion reads a seed constant
// or the builder contract's own wording, never a value recomputed through the code under test.

const settle = () => sleep(10);

// The seeded status payloads. Queue entries omit enqueuedAt, so the line's age reads the
// builder's 0s stand-in and the assertable fragments stay timing-independent; review entries
// omit enqueuedAt the same way, and their states ride the browser twin's own predicates:
// no field is waiting, failures positive is failing, rejected set is rejected.
const QUEUE_STATUS = {
  mergeQueue: { depth: 2, entries: [
    { role: "feature", sha: "abcdef1234567890", run: 42, summary: "add the thing" },
    { role: "clean", sha: "0123456789abcdef", run: 7, summary: "fix the thing" },
  ] },
  postReviews: [],
};
const REVIEW_STATUS = {
  postReviews: [
    { role: "feature", commit: "f1".repeat(20), summary: "first change" },
    { role: "clean", commit: "c2".repeat(20), summary: "second change", failures: 1 },
    { role: "docs", commit: "d3".repeat(20), summary: "third change", rejected: ["broke the build"] },
  ],
};
const QUEUE_LINES = [
  "1. feature run #42 · abcdef12 · 0s ago · add the thing",
  "2. clean run #7 · 01234567 · 0s ago · fix the thing",
];

// The seeded overlaps document: two paths, one held by feature+clean and one by feature+docs,
// so the role filter alone keeps exactly one line (naming both holders) and the folder filter
// composed on top matches neither. The folder dirs the builder derives are docs and src.
const OVERLAPS_DOC = {
  overlaps: [
    { path: "src/a.ts", roles: ["feature", "clean"] },
    { path: "docs/b.md", roles: ["feature", "docs"] },
  ],
};

// The seeded path-scoped change documents for the overlaps drill-down at src/a.ts: the drill-
// down's scoped read shape (state ready with one commit), whose detail section drawerChangeHtml
// paints as branch · one commit ahead of main · limited to src/a.ts.
const scopedDoc = (role: string) => ({
  role, branch: role + "-work", mainBranch: "main", state: "ready", ahead: 1,
  commits: [{ sha: "ab12cd34ef56", subject: "touch the shared file" }],
  dirtyFiles: [], uncommittedDiff: "", path: "src/a.ts",
});
const SCOPED_DOCS: Record<string, unknown> = {
  "/api/diff?role=feature&path=src%2Fa.ts": scopedDoc("feature"),
  "/api/diff?role=clean&path=src%2Fa.ts": scopedDoc("clean"),
};

interface StandInEl {
  dataset: Record<string, string>;
  innerHTML: string;
  value: string;
  listeners: Array<{ type: string; fn: (ev: unknown) => void }>;
  addEventListener(type: string, fn: (ev: unknown) => void): void;
}

function standInEl(): StandInEl {
  const listeners: Array<{ type: string; fn: (ev: unknown) => void }> = [];
  return {
    dataset: {}, innerHTML: "", value: "", listeners,
    addEventListener: (type: string, fn: (ev: unknown) => void) => { listeners.push({ type, fn }); },
  };
}

interface RecordedAsk { path: string; body: unknown }

interface PickerRig {
  fetchPending(): Promise<void>;
  fireChange(cardId: string, pickerId: string, value: string): void;
  fireClick(cardId: string, closest: Record<string, unknown>): Promise<void>;
  openOverlap(index: number): void;
  card(cardId: string): string;
  asks: RecordedAsk[];
  urls: string[];
}

// The writes rig's chain and stand-in set, extended for the pickers: the element records keep
// the listeners addEventListener registers, so each card's change handler is captured by type
// (the rig asserts exactly one per card it fires); the getJson stand-in dispatches on the URL
// — the roster at "/api/diff", the seeded overlaps document at "/api/diff?overlaps=1", the
// seeded scoped documents at the drill-down's path-scoped forms, and anything else throws;
// the clickClosest stand-in answers the mutable overlap target the drill-down's row clicks
// carry and the event's own closest map for the reviews card's buttons; and lastStatus is the
// seeded status payload the change listeners repaint from.
function pickerRig(lastStatus: Record<string, unknown>): PickerRig {
  const asks: RecordedAsk[] = [];
  const urls: string[] = [];
  const els: Record<string, StandInEl> = {};
  // The drill-down rig's lazy element map: the drawer blob's top level registers listeners on
  // its own scrim and drawer elements, outside this view's card ids, so $ creates an element
  // on first reach instead of answering null. The seven pending ids are pre-created so the
  // buildOnce stand-in below sees the view's shell the way the real one does.
  const el = (id: string): StandInEl => {
    let node = els[id];
    if (!node) {
      node = standInEl();
      els[id] = node;
    }
    return node;
  };
  for (const id of [
    "pending", "pendingbody", "pendingoverlaps", "pendingqueue", "pendingreviews",
    "pendingrefresh", "pendingreviewgrep",
  ]) el(id);
  let overlapTarget: { dataset: Record<string, string> } | null = null;
  const inject: Record<string, unknown> = {
    $: el,
    getJson: async (url: string) => {
      urls.push(url);
      if (url === "/api/diff") return {};
      if (url === "/api/diff?overlaps=1") return OVERLAPS_DOC;
      const scoped = SCOPED_DOCS[url];
      if (scoped) return scoped;
      throw new Error("unexpected URL " + url);
    },
    recall: () => null,
    // The real buildOnce builds the panel's skeleton once and answers false after, so the
    // view's listeners register exactly once and a refetch never re-registers.
    buildOnce: (id: string) => {
      const el = els[id];
      if (!el || el.dataset.built) return false;
      el.dataset.built = "1";
      return true;
    },
    clickClosest: (ev: unknown, sel: string) => {
      if (sel === "[data-overlap]") return overlapTarget;
      const closest = (ev as { closest?: Record<string, unknown> }).closest;
      return closest ? (closest[sel] ?? null) : null;
    },
    postAction: async (p: string, body: unknown, okMsg: unknown) => {
      asks.push({ path: p, body });
      if (typeof okMsg === "function") okMsg({});
    },
    confirmSlot: () => ({ armed: () => false, arm: () => {}, disarm: () => {} }),
    // The drawer blob's top level builds its inline editors through editSlot (the roles
    // splice's factory, outside this chain), so a stand-in in the drill-down rig's shape.
    editSlot: (repaint: () => void) => ({
      get: () => null, roleIs: () => false,
      start() { repaint(); }, stop() { repaint(); }, close() {},
    }),
    errorPanel: errorPanelDiv,
    icon: iconStub,
    lastStatus,
    store: noopStore,
  };
  const keys = Object.keys(inject);
  const chain = [
    ESC_LINE,
    clientRegion("format"), clientRegion("labels"), clientRegion("err-message"), clientRegion("pending-table"),
    GUI_CLIENT_DRAWER_JS, GUI_CLIENT_PENDING_JS,
  ].join("\n");
  const run = new Function(...keys, `${chain}\nreturn { fetchPending };`) as
    (...args: unknown[]) => { fetchPending(): Promise<void> };
  const scope = run(...keys.map((k) => inject[k]));

  const oneListener = (cardId: string, type: string): ((ev: unknown) => void) => {
    const fns = els[cardId]!.listeners.filter((l) => l.type === type).map((l) => l.fn);
    assert.equal(fns.length, 1, `the ${cardId} card registered exactly one ${type} listener`);
    return fns[0]!;
  };
  return {
    fetchPending: () => scope.fetchPending(),
    fireChange(cardId, pickerId, value) {
      oneListener(cardId, "change")({ target: { id: pickerId, value } });
    },
    async fireClick(cardId, closest) {
      await (oneListener(cardId, "click") as unknown as (ev: unknown) => Promise<void>)({ closest });
    },
    openOverlap(index) {
      overlapTarget = { dataset: { overlap: String(index) } };
      oneListener("pendingoverlaps", "click")({});
    },
    card: (cardId) => els[cardId]!.innerHTML,
    asks, urls,
  };
}

test("The queue card's Role pick keeps the picked role's line under its whole-queue position", async () => {
  const rig = pickerRig(QUEUE_STATUS);
  await rig.fetchPending();
  await settle();
  const painted = rig.card("pendingqueue");
  for (const line of QUEUE_LINES) assert.ok(painted.includes(line), "the unfiltered queue paints both lines");

  rig.fireChange("pendingqueue", "pendingqueuerole", "clean");
  const narrowed = rig.card("pendingqueue");
  assert.ok(narrowed.includes(QUEUE_LINES[1]!), "clean's line stands under its whole-queue position");
  assert.ok(!narrowed.includes("add the thing"), "feature's line dropped");
  assert.ok(!narrowed.includes("1. feature"), "the position is the whole queue's, not the filtered list's");
  assert.ok(narrowed.includes("<option value='clean' selected>"), "the pick marks clean selected");
  assert.ok(narrowed.includes("<option value='feature'>feature</option>"), "the unselected role stays listed");
});

test("The queue card's Role pick prunes an unknown role back to All roles", async () => {
  const rig = pickerRig(QUEUE_STATUS);
  await rig.fetchPending();
  await settle();

  rig.fireChange("pendingqueue", "pendingqueuerole", "clean");
  rig.fireChange("pendingqueue", "pendingqueuerole", "ghost");
  const pruned = rig.card("pendingqueue");
  for (const line of QUEUE_LINES) assert.ok(pruned.includes(line), "the prune repaints both lines");
  const select = /<select class='field' id='pendingqueuerole'>(.*?)<\/select>/.exec(pruned)?.[1] ?? "";
  assert.ok(!select.includes(" selected"), "the prune leaves no selection");
});

test("The reviews card's Role pick keeps the picked role's row under its one-of head", async () => {
  const rig = pickerRig(REVIEW_STATUS);
  await rig.fetchPending();
  await settle();

  rig.fireChange("pendingreviews", "pendingreviewrole", "clean");
  const card = rig.card("pendingreviews");
  assert.ok(card.includes("post-merge reviews (1 of 3):"), "the head counts the kept row of the whole queue");
  assert.ok(
    card.includes("clean c2c2c2c2 · second change · <span class='mono'>[1 failed review run]</span>"),
    "only clean's row stands",
  );
  assert.ok(!card.includes("first change"), "feature's row dropped");
  assert.ok(!card.includes("third change"), "docs' row dropped");
  assert.ok(card.includes("<option value='clean' selected>"), "the pick marks clean selected");
});

test("The reviews card's State pick keeps the picked state's row under the same head form", async () => {
  const rig = pickerRig(REVIEW_STATUS);
  await rig.fetchPending();
  await settle();

  rig.fireChange("pendingreviews", "pendingreviewstate", "rejected");
  const card = rig.card("pendingreviews");
  assert.ok(card.includes("post-merge reviews (1 of 3):"), "the head counts the kept row of the whole queue");
  assert.ok(
    card.includes("docs d3d3d3d3 · third change · <span class='mono'>[rejected — broke the build]</span>"),
    "only the rejected row stands",
  );
  assert.ok(!card.includes("first change"), "the waiting row dropped");
  assert.ok(!card.includes("second change"), "the failing row dropped");
  const select = /<select class='field' id='pendingreviewstate'>(.*?)<\/select>/.exec(card)?.[1] ?? "";
  assert.ok(select.includes("<option value='rejected' selected>"), "the pick marks rejected selected");
  assert.ok(select.includes("<option value='waiting'>"), "the other present states stay listed");
  assert.ok(select.includes("<option value='failing'>"), "the other present states stay listed");
});

test("The requeue-since pick stores without repainting and the next requeue click carries it", async () => {
  const rig = pickerRig(REVIEW_STATUS);
  await rig.fetchPending();
  await settle();

  const before = rig.card("pendingreviews");
  assert.ok(before.includes("id='pendingrequeuesince'"), "the card carries the date input");
  rig.fireChange("pendingreviews", "pendingrequeuesince", "2026-12-09");
  assert.equal(rig.card("pendingreviews"), before, "the date pick repaints nothing — the input already shows the pick");

  await rig.fireClick("pendingreviews", {
    "[data-reviewview]": null, "[data-requeue]": {}, "[data-accept]": null,
  });
  assert.equal(rig.asks.length, 1, "the requeue click posts exactly one ask");
  assert.deepEqual(rig.asks[0], { path: "/api/post-review-requeue", body: { since: "2026-12-09" } });

  await settle();
  assert.ok(
    rig.card("pendingreviews").includes("id='pendingrequeuesince' value='2026-12-09'"),
    "the next poll's repaint carries the stored pick",
  );
});

test("The overlaps card's Role and Folder picks compose to the empty state", async () => {
  const rig = pickerRig({});
  await rig.fetchPending();
  await settle();

  rig.fireChange("pendingoverlaps", "pendingoverlaprole", "clean");
  const narrowed = rig.card("pendingoverlaps");
  assert.ok(
    narrowed.includes("data-overlap='0'>src/a.ts: feature, clean</button>"),
    "the clean-held line stands, still naming both holders",
  );
  assert.ok(!narrowed.includes("docs/b.md"), "the docs-held line dropped");
  assert.ok(narrowed.includes("<option value='clean' selected>"), "the pick marks clean selected");

  rig.fireChange("pendingoverlaps", "pendingoverlapdir", "docs");
  const composed = rig.card("pendingoverlaps");
  assert.ok(composed.includes("No overlapping file matches the filters"), "the two filters compose to the empty state");
  assert.ok(!composed.includes("data-overlap="), "no line survives the composed filters");
  assert.ok(composed.includes("<option value='docs' selected>"), "the folder pick marks docs selected");
});

test("An overlaps Role pick closes the open detail under the narrowed list", async () => {
  const rig = pickerRig({});
  await rig.fetchPending();
  await settle();

  rig.openOverlap(0);
  await settle();
  const open = rig.card("pendingoverlaps");
  assert.ok(open.includes("<div class='overlap-detail'>"), "the row's detail paints");
  assert.ok(open.indexOf("<div class='overlap-detail'>") > open.indexOf("data-overlap='0'"), "the detail sits under the row");
  assert.ok(open.includes("<h3 class='mono'>feature</h3>") && open.includes("<h3 class='mono'>clean</h3>"),
    "one heading per holder");
  assert.ok(open.includes("limited to src/a.ts"), "the settled detail carries the scoped documents");
  assert.doesNotMatch(open, /undefined|NaN/, "the open card paints no undefined or NaN");

  rig.fireChange("pendingoverlaps", "pendingoverlaprole", "clean");
  const closed = rig.card("pendingoverlaps");
  assert.ok(!closed.includes("overlap-detail"), "the pick closes the open detail");
  assert.ok(closed.includes("data-overlap='0'>src/a.ts: feature, clean</button>"), "the narrowed list stands");
  assert.ok(!closed.includes("docs/b.md"), "the role filter's line drop holds under the closed detail");
});
