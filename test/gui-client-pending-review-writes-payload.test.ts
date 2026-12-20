import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { initProject } from "../src/init/init.js";
import { buildGuiRoutes } from "../src/gui/gui-routes.js";
import { readPostReviews } from "../src/review/post-merge-review.js";
import { postReviewPath } from "../src/paths.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { makeRepo, commitEmpty } from "./fixtures/repo-fixtures.js";
import { writeEvents } from "./fixtures/log-fixtures.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";
import { GUI_CLIENT_PENDING_JS } from "../src/ui/gui/gui-client-pending.js";
import {
  clientRegion, ESC_LINE, byId, iconStub, errorPanelDiv, noopStore,
} from "./helpers/gui-client-scope.js";
import { sleep } from "./helpers/wait.js";

// The Post-merge reviews card's two writes joined to the very handlers the route table names:
// buildPendingView's $("pendingreviews") click listener drops a two-click Accept and a
// one-click Requeue dropped, and each side was pinned in isolation only — the handlers over
// hand-built bodies in test/gui-post-review-accept.test.ts and test/gui-post-review-requeue
// .test.ts, the card's reads in test/gui-client-pending-review-payload.test.ts — so a one-sided
// shape change (a renamed path, body field, served-document field or flash wording) degraded
// both acts with every suite green. This file runs the pending view's chain — the
// diff-payload rig's ESC_LINE plus the format, labels, err-message and pending-table regions
// and the whole GUI_CLIENT_PENDING_JS blob — in one function scope, captures the listener's
// registered click handler, fires each recorded ask into the very handler the route table
// names (the recorded ask's own path is the route table's lookup key, via buildGuiRoutes),
// and reads the flash the branch builds off the served document and hands to the rig's
// postAction. Every assertion reads a seed constant or the served document's own projection,
// never a value recomputed through the code under test.

const COMMIT_A = "a1".repeat(20);
const COMMIT_B = "b2".repeat(20);
const SUMMARY_A = "tidy the parser";
// The shortSha spelling both sides share — the first 8 hex of the seed's commit.
const SHORT_A = COMMIT_A.slice(0, 8);
const ACCEPTED_FLASH = `accepted the post-merge review of ${SHORT_A} unreviewed — ${SUMMARY_A}`;
const GONE_FLASH = "that review already left the queue";

const settle = () => sleep(10);

interface FakeButton { getAttribute(name: string): string | null }
interface FakeEvent { closest: Record<string, FakeButton | null> }

// The fake buttons the listener's selectors answer: getAttribute reads the row's data-accept
// commit; the requeue button the handler never reads attributes from.
const acceptBtn = (commit: string): FakeButton => ({ getAttribute: (name) => (name === "data-accept" ? commit : null) });
const inertBtn: FakeButton = { getAttribute: () => null };

function cardClick(kind: "accept" | "requeue" | "none", commit = ""): FakeEvent {
  return {
    closest: {
      "[data-reviewview]": null,
      "[data-requeue]": kind === "requeue" ? inertBtn : null,
      "[data-accept]": kind === "accept" ? acceptBtn(commit) : null,
    },
  };
}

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

interface PendingWritesRig {
  fetchPending(): Promise<void>;
  clickCard(ev: FakeEvent): Promise<void>;
  asks: RecordedAsk[];
  flashes: Array<string | undefined>;
  served: Record<string, unknown>;
  urls: string[];
  armLog: string[];
}

// The diff-payload rig's chain and stand-in set, extended three ways: the element records keep
// the listeners addEventListener registers, so the test fires the real click handler; the
// postAction stand-in records { path, body } and answers from the served map while calling the
// branch's okMsg callback into the flash recorder (the real postAction's showFlash line —
// apiFetch throws on a non-2xx, so the stand-in carries no error arm; it answers {} until the
// test seeds the map, so the ask-side fire records the ask without a document to answer); and
// the confirmSlot stand-in records arm(commit)/disarm() and answers armed(commit) true only for
// the recorded commit, mirroring confirmSlot's two-click contract. getJson answers {} for both
// endpoint forms — the card's writes never read the roster documents.
function writesRig(): PendingWritesRig {
  const asks: RecordedAsk[] = [];
  const flashes: Array<string | undefined> = [];
  const served: Record<string, unknown> = {};
  const urls: string[] = [];
  const armLog: string[] = [];
  let armedCommit: string | null = null;
  const els: Record<string, StandInEl> = {};
  for (const id of ["pending", "pendingbody", "pendingoverlaps", "pendingqueue", "pendingreviews", "pendingrefresh", "pendingreviewgrep"]) {
    els[id] = standInEl();
  }
  const inject: Record<string, unknown> = {
    $: byId(els),
    getJson: async (url: string) => { urls.push(url); return {}; },
    recall: () => null,
    // The real buildOnce builds a panel's skeleton once (dataset.built) and answers false
    // after, so the view's listeners register exactly once and a refetch never re-registers.
    buildOnce: (id: string) => {
      const el = els[id];
      if (!el || el.dataset.built) return false;
      el.dataset.built = "1";
      return true;
    },
    clickClosest: (ev: unknown, selector: string) => (ev as FakeEvent).closest[selector] ?? null,
    postAction: async (p: string, body: unknown, okMsg: ((d: unknown) => string) | string) => {
      asks.push({ path: p, body });
      const d = served[p] ?? {};
      flashes.push(typeof okMsg === "function" ? okMsg(d) : okMsg);
    },
    confirmSlot: () => ({
      armed: (commit: unknown) => armedCommit !== null && armedCommit === commit,
      arm: (commit: unknown) => { armedCommit = String(commit); armLog.push("arm:" + String(commit)); },
      disarm: () => { armedCommit = null; armLog.push("disarm"); },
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
    GUI_CLIENT_PENDING_JS,
  ].join("\n");
  const run = new Function(...keys, `${chain}\nreturn { fetchPending };`) as
    (...args: unknown[]) => { fetchPending(): Promise<void> };
  const { fetchPending } = run(...keys.map((k) => inject[k]));
  // The listeners register when fetchPending() builds the view, so the capture is lazy: the
  // first click reads the card's one registered click handler. The stand-in buildOnce answers
  // false after the first build (the real contract), so a fired act's unawaited refetch never
  // re-registers — the captured reference stays the card's only listener. The card's click
  // handler is async, typed here as the Promise it returns.
  let clickFn: ((ev: unknown) => Promise<void>) | null = null;
  return {
    fetchPending,
    clickCard: async (ev: FakeEvent) => {
      if (!clickFn) {
        const clickFns = els.pendingreviews!.listeners.filter((l) => l.type === "click").map((l) => l.fn);
        assert.equal(clickFns.length, 1, "the card registered exactly one click listener");
        clickFn = clickFns[0] as (ev: unknown) => Promise<void>;
      }
      await clickFn(ev);
    },
    asks, flashes, served, urls, armLog,
  };
}

// Fire a recorded ask into the very handler the route table names: the ask's path is the
// table's "POST <path>" lookup key, so a rename on either side — the listener's postAction
// call or gui-routes.ts — reddens here.
async function throughRoute(root: string, ask: RecordedAsk): Promise<{ captured: { status?: number }; data: unknown }> {
  const routes = buildGuiRoutes(root, null);
  const handler = routes["POST " + ask.path];
  assert.ok(handler, `the route table names ${ask.path}`);
  const target = new URL("http://127.0.0.1" + ask.path);
  return captureJson((res) => handler(fakeReq(JSON.stringify(ask.body)), res, target));
}

// The default requeue window: requeueSinceNow() with no date pick answers requeueDefaultDay
// (Date.now()) — the local calendar day 7 days before now. The test computes D from that
// pinned rule itself, never by calling the region's requeueSinceNow, and computes it right
// before the click so the listener's own Date.now() cannot land on a later day.
function defaultRequeueDay(): string {
  const d = new Date();
  d.setDate(d.getDate() - 7);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function seedQueue(root: string): string {
  const queue = JSON.stringify({ pending: [{ role: "improve", commit: COMMIT_A, summary: SUMMARY_A }] });
  writeFileDeep(postReviewPath(root), queue);
  return queue;
}

test("Accept: arm, fire the recorded ask through the route table, re-arm, and fire the served document into the flash", async () => {
  const root = makeRepo();
  seedQueue(root);
  const rig = writesRig();
  await rig.fetchPending();
  await settle();
  assert.deepEqual(rig.urls, ["/api/diff?overlaps=1", "/api/diff"], "fetchPending asked both forms of the endpoint");

  // First click on the row's Accept: no ask recorded, the arm stand-in recorded COMMIT_A.
  await rig.clickCard(cardClick("accept", COMMIT_A));
  assert.equal(rig.asks.length, 0, "the first click posts nothing");
  assert.deepEqual(rig.armLog, ["arm:" + COMMIT_A]);

  // Second click: the ask records; the rig answers {} until the test seeds the map, so this
  // ask-side fire carries no document to answer (the handler cannot read the body yet).
  await rig.clickCard(cardClick("accept", COMMIT_A));
  assert.equal(rig.asks.length, 1);
  assert.deepEqual(rig.asks[0], { path: "/api/post-review-accept", body: { sha: COMMIT_A } });
  assert.deepEqual(rig.armLog, ["arm:" + COMMIT_A, "disarm"], "firing cleared the arm");
  assert.deepEqual(rig.urls.slice(2), ["/api/diff?overlaps=1", "/api/diff"], "the fired act refetched the card");

  // The recorded ask's own body through the very handler the route table names, over the
  // seeded root: the handler's own served shape, its shortSha spelling the first 8 hex.
  const served = await throughRoute(root, rig.asks[0]!);
  assert.equal(served.captured.status, 200);
  assert.deepEqual(served.data, {
    ok: true,
    status: "accepted",
    role: "improve",
    commit: COMMIT_A,
    summary: SUMMARY_A,
    message: ACCEPTED_FLASH,
  });
  assert.ok(!readPostReviews(root).some((e) => e.commit === COMMIT_A), "the accepted entry left the queue");
  rig.served["/api/post-review-accept"] = served.data;

  // Third click on the same button: posts nothing and only re-arms — the fire cleared the arm.
  await rig.clickCard(cardClick("accept", COMMIT_A));
  assert.equal(rig.asks.length, 1, "the re-arm click posts nothing");
  assert.deepEqual(rig.armLog, ["arm:" + COMMIT_A, "disarm", "arm:" + COMMIT_A]);

  // Fourth click: the fire again, now answered off the served document — the flash is the
  // branch's wording built from the served d.commit and d.summary through the format
  // region's shortSha.
  await rig.clickCard(cardClick("accept", COMMIT_A));
  assert.equal(rig.asks.length, 2);
  assert.deepEqual(rig.asks[1], rig.asks[0], "the refire posts the same ask");
  assert.equal(rig.flashes[rig.flashes.length - 1], ACCEPTED_FLASH);
  assert.deepEqual(rig.armLog, ["arm:" + COMMIT_A, "disarm", "arm:" + COMMIT_A, "disarm"]);
  assert.deepEqual(rig.urls.slice(4), ["/api/diff?overlaps=1", "/api/diff"], "the refire refetched the card");
});

test("Accept gone: a commit the queue does not hold answers 200 gone and leaves the queue byte-identical", async () => {
  const root = makeRepo();
  const queue = seedQueue(root);
  const rig = writesRig();
  await rig.fetchPending();
  await settle();

  // Click a commit the queue does not hold twice: arm, then fire.
  await rig.clickCard(cardClick("accept", COMMIT_B));
  assert.equal(rig.asks.length, 0);
  assert.deepEqual(rig.armLog, ["arm:" + COMMIT_B]);
  await rig.clickCard(cardClick("accept", COMMIT_B));
  assert.equal(rig.asks.length, 1);
  assert.deepEqual(rig.asks[0], { path: "/api/post-review-accept", body: { sha: COMMIT_B } });

  const served = await throughRoute(root, rig.asks[0]!);
  assert.equal(served.captured.status, 200);
  assert.deepEqual(served.data, { ok: true, status: "gone" });
  assert.equal(fs.readFileSync(postReviewPath(root), "utf8"), queue, "the queue file stays byte-identical");
  rig.served["/api/post-review-accept"] = served.data;

  // Re-arm and fire again off the served gone document: the flash is the branch's
  // non-accepted wording — the served status "gone" reads as not "accepted".
  await rig.clickCard(cardClick("accept", COMMIT_B));
  assert.equal(rig.asks.length, 1, "the re-arm click posts nothing");
  await rig.clickCard(cardClick("accept", COMMIT_B));
  assert.equal(rig.asks.length, 2);
  assert.equal(rig.flashes[rig.flashes.length - 1], GONE_FLASH);
  assert.deepEqual(rig.armLog, ["arm:" + COMMIT_B, "disarm", "arm:" + COMMIT_B, "disarm"]);
});

test("Requeue dropped: one recorded ask carries the default day into the handler, and the served message paints the flash", async () => {
  const root = makeRepo();
  await initProject(root, "pending review writes requeue");
  const fixed = commitEmpty(root, "fix the parser");
  writeEvents(root, [{ ts: Date.now(), source: "clean", type: "review_dropped", commit: fixed, summary: "fix the parser" }]);
  const D = defaultRequeueDay();

  const rig = writesRig();
  await rig.fetchPending();
  await settle();

  // One click on the Requeue dropped button: the ask records with the default day as the
  // window; the rig answers {} until the test seeds the map.
  await rig.clickCard(cardClick("requeue"));
  assert.equal(rig.asks.length, 1);
  assert.deepEqual(rig.asks[0], { path: "/api/post-review-requeue", body: { since: D } });
  assert.deepEqual(rig.urls.slice(2), ["/api/diff?overlaps=1", "/api/diff"], "the act refetched the card");

  const served = await throughRoute(root, rig.asks[0]!);
  assert.equal(served.captured.status, 200);
  assert.deepEqual(served.data, {
    ok: true,
    since: D,
    queued: 1,
    skipped: { alreadyQueued: 0, notOnMain: 0, unresolved: 0 },
    message: `queued 1 dropped post-merge reviews from ${D} — skipped 0 already queued, 0 not on main, 0 unresolved`,
  });
  const queued = readPostReviews(root);
  assert.equal(queued.length, 1);
  assert.equal(queued[0]!.commit, fixed);
  assert.equal(queued[0]!.role, "clean");
  assert.equal(queued[0]!.summary, "fix the parser");
  rig.served["/api/post-review-requeue"] = served.data;

  // A second click: the same ask again, and this time the flash is the served message — the
  // branch picks d.message.
  await rig.clickCard(cardClick("requeue"));
  assert.equal(rig.asks.length, 2);
  assert.deepEqual(rig.asks[1], rig.asks[0]);
  assert.equal(rig.flashes[rig.flashes.length - 1], (served.data as { message: string }).message);
});

test("No-match click: the handler's fall-through records no ask, no arm and no refetch", async () => {
  const root = makeRepo();
  seedQueue(root);
  const rig = writesRig();
  await rig.fetchPending();
  await settle();
  const urlsBefore = rig.urls.length;

  await rig.clickCard(cardClick("none"));
  assert.equal(rig.asks.length, 0, "the fall-through posts nothing");
  assert.deepEqual(rig.armLog, [], "the fall-through arms nothing");
  assert.equal(rig.urls.length, urlsBefore, "the fall-through refetches nothing");
});
