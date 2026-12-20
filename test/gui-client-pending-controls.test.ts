import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_PENDING_JS } from "../src/ui/gui/gui-client-pending.js";
import {
  clientRegion, ESC_LINE, byId, iconStub, errorPanelDiv,
} from "./helpers/gui-client-scope.js";
import { sleep } from "./helpers/wait.js";

// The Pending view's own controls, fired through the very listeners buildPendingView registers:
// the $("pendingrefresh") Refresh button's click (the refetch of both roster reads), the
// $("pendingreviewgrep") Search box's input listener with its load-time seed line (the
// route-and-remember contract), and the $("pendingreviews") click delegation's first arm (the
// row's View button). The landed pins covered the reviews card's requeue/accept arms (the
// writes-payload rig's closest always answered "[data-reviewview]": null), the three cards'
// change listeners (picker-change), and the cards' read paths (pending, diff-payload and
// review-payload) — but nothing fired these four surfaces, so dropping the Refresh listener,
// the Search box's listener or seed line, retyping either event, or dropping the View arm's
// selector, attribute read or `if (v) return` shipped green while the button, the box or the
// rows' View buttons deadened. This file reuses the writes-payload rig's chain — ESC_LINE plus
// the format, labels, err-message and pending-table regions and the whole GUI_CLIENT_PENDING_JS
// in one function scope — with a recording store, a keyed recall, a URL-dispatching getJson and
// a seeded status payload, then fires each captured listener directly. Every assertion reads a
// seed constant or the rig's own recorded asks, never a value recomputed through the code.

const COMMIT_A = "a1".repeat(20); // 40 hex — the feature review row's commit
const COMMIT_B = "b2".repeat(20); // 40 hex — the docs review row's commit
const SHORT_A = COMMIT_A.slice(0, 8);
const SHORT_B = COMMIT_B.slice(0, 8);
const BRANCH = "feat-x";
const DETAIL_TEXT = "ship <b>it</b> & merge";
// The same text through the format region's esc(), as the row's <pre class='mono'> carries it.
const DETAIL_ESCAPED = "ship &lt;b&gt;it&lt;/b&gt; &amp; merge";

// The served roster document: one ready role row on branch feat-x with one unmerged commit.
const ROSTER = {
  mainBranch: "main",
  roles: [{
    role: "feature", branch: BRANCH, state: "ready", ahead: 1,
    commits: [{ sha: COMMIT_A, subject: "feature work" }], dirtyFiles: [] as string[],
  }],
};

// The seeded review-status payload: two entries with distinct commits, so every reviews-card
// repaint keeps both rows (the card paints from lastStatus, which the rig injects).
const STATUS = {
  postReviews: [
    { role: "feature", commit: COMMIT_A, summary: "feature work", enqueuedAt: Date.now() - 60_000 },
    { role: "docs", commit: COMMIT_B, summary: "docs work", enqueuedAt: Date.now() - 120_000 },
  ],
};

const settle = () => sleep(10);

interface FakeButton { getAttribute(name: string): string | null }
interface FakeEvent { closest: Record<string, FakeButton | null> }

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

interface PendingControlsRig {
  fetchPending(): Promise<void>;
  els: Record<string, StandInEl>;
  urls: string[];
  asks: RecordedAsk[];
  storeLog: Array<{ key: string; value: string }>;
}

// The writes-payload rig's chain and stand-in set, adjusted five ways: the store records the
// stored key/value pairs; recall is keyed and answers the remembered grep for the
// "pending-review-grep" key, so the factory takes the remembered text (null for none); getJson
// dispatches on the URL and records every ask — "/api/diff" to the served roster document,
// "/api/diff?overlaps=1" to {}, "/api/reviews-match?grep=…" to { indexes: [] }, and
// "/api/post-review-show?sha=…" to the served { text } detail document; lastStatus is the
// seeded review-status payload; and the element records keep the listeners addEventListener
// registers, so the test fires each surface's one registered listener directly. The buildOnce
// stand-in builds the view once and answers false after, so the listeners register exactly once
// and setup's fetchPending is the only registration path.
function controlsRig(remembered: string | null): PendingControlsRig {
  const urls: string[] = [];
  const asks: RecordedAsk[] = [];
  const storeLog: Array<{ key: string; value: string }> = [];
  const els: Record<string, StandInEl> = {};
  for (const id of ["pending", "pendingbody", "pendingoverlaps", "pendingqueue", "pendingreviews", "pendingrefresh", "pendingreviewgrep"]) {
    els[id] = standInEl();
  }
  const inject: Record<string, unknown> = {
    $: byId(els),
    getJson: async (url: string) => {
      urls.push(url);
      if (url === "/api/diff") return ROSTER;
      if (url === "/api/diff?overlaps=1") return {};
      if (url.startsWith("/api/reviews-match?grep=")) return { indexes: [] };
      if (url.startsWith("/api/post-review-show?sha=")) return { text: DETAIL_TEXT };
      return {};
    },
    recall: (key: string) => (key === "pending-review-grep" ? remembered : null),
    buildOnce: (id: string) => {
      const el = els[id];
      if (!el || el.dataset.built) return false;
      el.dataset.built = "1";
      return true;
    },
    clickClosest: (ev: unknown, selector: string) => (ev as FakeEvent).closest[selector] ?? null,
    postAction: async (p: string, body: unknown) => { asks.push({ path: p, body }); },
    confirmSlot: () => ({ armed: () => false, arm: () => {}, disarm: () => {} }),
    errorPanel: errorPanelDiv,
    icon: iconStub,
    lastStatus: STATUS,
    store: (key: string, value: string) => { storeLog.push({ key, value }); },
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
  return { fetchPending, els, urls, asks, storeLog };
}

// Fire the one listener the element registered for the event type. The count assert is
// criterion 5's shape: a retyped event (the Refresh button's click to mousedown, say) leaves
// this capture empty and reddens the fire.
function fire(rig: PendingControlsRig, id: string, type: string, ev: unknown): unknown {
  const fns = rig.els[id]!.listeners.filter((l) => l.type === type).map((l) => l.fn);
  assert.equal(fns.length, 1, `${id} carries exactly one ${type} listener`);
  return (fns[0] as (ev: unknown) => unknown)(ev);
}

test("The load-time seed paints the remembered text into the Search box", async () => {
  const remembered = controlsRig("hold me");
  await remembered.fetchPending();
  assert.equal(remembered.els.pendingreviewgrep!.value, "hold me", "the remembered text seeds the box");

  const blank = controlsRig(null);
  await blank.fetchPending();
  assert.equal(blank.els.pendingreviewgrep!.value, "", "no remembered text seeds the empty string");
});

test("The Refresh button refetches both roster reads and repaints the roster card", async () => {
  const rig = controlsRig(null);
  await rig.fetchPending();
  await settle();
  assert.deepEqual(rig.urls, ["/api/diff?overlaps=1", "/api/diff"], "setup asked both roster forms");
  assert.ok(rig.els.pendingreviews!.innerHTML.includes(SHORT_A) && rig.els.pendingreviews!.innerHTML.includes(SHORT_B),
    "the seeded status keeps both review rows");

  // Put the card's load-time placeholder back, so the repaint is an observable outcome.
  rig.els.pendingbody!.innerHTML = "<div class='empty'>Loading…</div>";

  await fire(rig, "pendingrefresh", "click", {});
  await settle();

  assert.deepEqual(rig.urls.slice(2), ["/api/diff?overlaps=1", "/api/diff"], "the Refresh refetched both roster reads");
  const body = rig.els.pendingbody!.innerHTML;
  assert.ok(!body.includes("Loading…"), "the placeholder is gone");
  assert.ok(body.includes(BRANCH), "the card carries the served role row's branch text");
  assert.ok(rig.els.pendingreviews!.innerHTML.includes(SHORT_A) && rig.els.pendingreviews!.innerHTML.includes(SHORT_B),
    "the repaint keeps the seeded review rows");
});

test("The Search box routes its text trimmed and asks the match endpoint", async () => {
  const rig = controlsRig("hold me");
  await rig.fetchPending();
  await settle();
  assert.ok(rig.urls.includes("/api/reviews-match?grep=hold%20me"), "the remembered text asked the match endpoint at load");

  const before = rig.urls.length;
  fire(rig, "pendingreviewgrep", "input", { target: { value: "  lion  " } });
  await settle();

  assert.deepEqual(rig.storeLog, [{ key: "pending-review-grep", value: "lion" }], "the setter trimmed and stored the text");
  assert.deepEqual(rig.urls.slice(before), ["/api/reviews-match?grep=lion"], "one further ask, the trimmed needle");

  const before2 = rig.urls.length;
  fire(rig, "pendingreviewgrep", "input", { target: { value: "   " } });
  await settle();
  assert.equal(rig.storeLog[rig.storeLog.length - 1]!.value, "", "the whitespace text stored empty");
  assert.equal(rig.urls.length, before2, "the setter's empty-text guard asked nothing");
});

test("The View arm opens the row, fetches its detail once, and stops the delegation", async () => {
  const rig = controlsRig(null);
  await rig.fetchPending();
  await settle();
  const before = rig.urls.length;

  const viewBtn: FakeButton = { getAttribute: (name) => (name === "data-reviewview" ? COMMIT_A : null) };
  const inertBtn: FakeButton = { getAttribute: () => null };
  const ev: FakeEvent = { closest: { "[data-reviewview]": viewBtn, "[data-requeue]": inertBtn, "[data-accept]": null } };

  await fire(rig, "pendingreviews", "click", ev);
  await settle();

  assert.deepEqual(rig.urls.slice(before), ["/api/post-review-show?sha=" + COMMIT_A], "exactly one ask: the row's detail");
  assert.deepEqual(rig.asks, [], "the arm's return stopped the delegation before the requeue and accept checks");
  const card = rig.els.pendingreviews!.innerHTML;
  assert.ok(card.includes(">Hide</button>"), "the row's button reads Hide");
  assert.ok(card.includes(DETAIL_ESCAPED), "the served detail text sits escaped inside the row");
  assert.ok(card.includes("<pre class='mono'>"), "the detail rides the shared mono pre");
  assert.ok(!card.includes("Loading…"), "the in-flight detail was replaced by the served text");
  assert.ok(card.includes(SHORT_B) && card.includes(">View</button>"), "the other row keeps its View button");
});

test("Each control registration sits on its own element and event type", async () => {
  const rig = controlsRig(null);
  await rig.fetchPending();
  const types = (id: string): string[] => rig.els[id]!.listeners.map((l) => l.type).sort();
  assert.deepEqual(types("pendingrefresh"), ["click"], "the Refresh button carries exactly one click listener");
  assert.deepEqual(types("pendingreviewgrep"), ["input"], "the Search box carries exactly one input listener");
});
