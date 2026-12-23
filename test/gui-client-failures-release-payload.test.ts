// The Failures view's flake-quarantine Release button, joined both ways: the ask the card's
// confirming click actually records — { path: "/api/quarantine-release", body: { test } } —
// is fed through fakeReq into the very handleQuarantineRelease the route table names
// (src/gui/gui-routes.ts), over a seeded root, and the documents the handler serves are
// answered back into the rig's postJson stand-in so the real postAction paints the served
// sentence as the flash and the post-release refetch reads the released row gone. Each half
// is pinned in isolation elsewhere — the arm/disarm label contract against an injected
// postAction stand-in (test/gui-client-report.test.ts's release-arm test), the GET
// /api/failures render join (test/gui-client-failures-payload.test.ts), the handler's
// seeded-root shapes and live-server route (test/gui-quarantine.test.ts) — but no test feeds
// a recorded ask into the handler or answers the served document back into the rig: a rename
// of the path on one side, of `test` in the body, or of `message`/`ok` in the served document
// ships green while the button deadens or paints "undefined" where the served sentence
// belongs. This file reddens instead. It creates one new test file: no src, no existing test.

import test from "node:test";
import assert from "node:assert/strict";
import { handleQuarantineRelease } from "../src/gui/gui-endpoint-commands.js";
import { handleFailures } from "../src/gui/gui-report-endpoints.js";
import { buildGuiRoutes } from "../src/gui/gui-routes.js";
import { loadQuarantine } from "../src/review/known-flakes.js";
import { quarantinePath } from "../src/paths.js";
import { captureJson, fakeReq, type Captured } from "./fakes/fake-res.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";
import { GUI_CLIENT_REPORT_CHART_JS } from "../src/ui/gui/gui-client-report-chart.js";
import { GUI_CLIENT_REPORT_JS } from "../src/ui/gui/gui-client-report.js";
import { GUI_CLIENT_REPORT_VIEWS_JS } from "../src/ui/gui/gui-client-report-views.js";
import {
  clientRegion, ESC_LINE, iconStub, reportFormatStubs, identityMarkdown, errorPanelDiv,
  noopRecall, noopStore, noopMarkActive, byId, type RecordedAsk,
} from "./helpers/gui-client-scope.js";

// The handler's three contract sentences, hand-written from its sendJson/badRequest calls —
// never copied from a response the code under test produced.
const HIT_MESSAGE = "released quarantined test: test/A.test.ts — the gate no longer excuses it";
const MISS_MESSAGE = "not in the flake quarantine: test/Ghost.ts";
const NAME_REQUIRED = "a quarantined test name is required";
// The refusal's flash: postAction's catch runs flashError over the Error the live postJson
// path throws for a non-2xx — apiError's wrapper over the status and the served error string.
const REFUSAL_FLASH = "error: /api/quarantine-release failed: HTTP 400 — " + NAME_REQUIRED;

interface StandInEl {
  dataset: Record<string, string>;
  innerHTML: string;
  addEventListener(type: string, fn: (ev: unknown) => void): void;
}

interface ReleaseButton {
  dataset: Record<string, string>;
  textContent: string;
}

// The rig's postJson answer: the status and document the stand-in replies with (or rejects
// with, for a non-2xx). The test sets it per arm.
interface ReleaseServe { status: number; doc: unknown }

// A fresh seeded root per test: the failures-payload file's quarantineSeed shape —
// test/A.test.ts five days old with count 2 (old enough for quarantineWarning), test/B.test.ts
// one hour old — in the { tests: [...] } shape loadQuarantine reads.
function seedRoot(): string {
  const root = makeRepo();
  const now = Date.now();
  writeFileDeep(
    quarantinePath(root),
    JSON.stringify({ tests: [
      { test: "test/A.test.ts", firstSeen: now - 5 * 86_400_000, lastSeen: now, count: 2, bug: "" },
      { test: "test/B.test.ts", firstSeen: now - 3_600_000, lastSeen: now, count: 1, bug: "" },
    ] }),
  );
  return root;
}

// The store read back: the tests loadQuarantine names, sorted so an assertion reads as a set.
function storeTests(root: string): string[] {
  return loadQuarantine(root).map((e) => e.test).sort();
}

// The card's own slice of the painted body. The digest article above it is not the card: a
// release's warn event names the released test in the digest's warning clusters, so a
// whole-body assertion would read the digest's mention as a surviving row.
function quarantineCard(html: string): string {
  const i = html.indexOf("<h2>Flake quarantine</h2>");
  return i < 0 ? "" : html.slice(i);
}

// The payload-seam serve idiom: the recorded body through fakeReq(JSON.stringify(body)) into
// the very handler the route table names, over captureJson.
function serveRelease(root: string, body: unknown): Promise<{ captured: Captured; data: unknown }> {
  return captureJson((res) => handleQuarantineRelease(fakeReq(JSON.stringify(body)), res, root));
}

// One macrotask turn: the whole confirm-click chain — the stand-in's answer, the real
// postAction's flash, and the refetch's serve — rides microtasks only, so this drains it.
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

// The rig's record-and-answer stand-ins, in the postRecorder shape: postJson records
// { path, body } and answers from the mutable serve state — resolving 2xx documents and
// rejecting non-2xx with the Error the live postJson path throws, apiError's wrapper over the
// status and the served { error } string (the mirror test/gui-client-restart-payload.test.ts
// pins). showFlash records the painted message.
function releaseRecorder(state: ReleaseServe): {
  asks: RecordedAsk[];
  flashes: string[];
  postJson: (path: string, body: unknown) => Promise<unknown>;
  showFlash: (message: string) => void;
} {
  const asks: RecordedAsk[] = [];
  const flashes: string[] = [];
  return {
    asks,
    flashes,
    postJson: async (path: string, body: unknown): Promise<unknown> => {
      asks.push({ path, body });
      if (state.status >= 200 && state.status < 300) return state.doc;
      const served = state.doc as { error?: unknown } | null;
      const detail = served && typeof served.error === "string" ? served.error : String(state.doc);
      throw new Error(path + " failed: HTTP " + state.status + (detail ? " — " + detail : ""));
    },
    showFlash: (message: string): void => { flashes.push(message); },
  };
}

interface ReleaseRig {
  buttons: Record<string, ReleaseButton>;
  asks: RecordedAsk[];
  flashes: string[];
  state: ReleaseServe;
  urls: string[];
  setRel(button: ReleaseButton | null): void;
  click(): void;
  fetchFailures(): Promise<void>;
  cardHtml(): string;
}

// The Failures chain test/gui-client-report.test.ts builds — ESC_LINE, the panel-build region,
// the chart, report and views blobs — plus the err-message and post-action regions, so the real
// postAction and flashError run inside the chain. The report rig's injected postAction stand-in
// is swapped for the postJson/showFlash recorders those regions reach, plus the closeMenus and
// refresh no-ops postAction calls after a success. getJson routes /api/failures through the
// real handleFailures over the seeded root, so the confirming click's refetch repaints from the
// handler's own writes.
function releaseRig(root: string): ReleaseRig {
  const els: Record<string, StandInEl> = {};
  let clickHandler: ((ev: unknown) => void) | null = null;
  for (const id of ["report", "failures", "usagebody", "failbody", "usagewindow",
    "failwindow", "usagerole", "failrole"]) {
    els[id] = {
      dataset: {}, innerHTML: "",
      addEventListener(type, fn) {
        if (type === "click" && id === "failures") clickHandler = fn;
      },
    };
  }
  // The card's Release buttons as the rig's clickClosest stand-in hands them to wireClicks:
  // the two seeded rows plus the Ghost the miss arm addresses.
  const buttons: Record<string, ReleaseButton> = {
    "test/A.test.ts": { dataset: { test: "test/A.test.ts" }, textContent: "Release" },
    "test/B.test.ts": { dataset: { test: "test/B.test.ts" }, textContent: "Release" },
    "test/Ghost.ts": { dataset: { test: "test/Ghost.ts" }, textContent: "Release" },
  };
  let relButton: ReleaseButton | null = null;
  const urls: string[] = [];
  const state: ReleaseServe = { status: 200, doc: { ok: true, message: "" } };
  const rec = releaseRecorder(state);
  const inject: Record<string, unknown> = {
    document: { getElementById: byId(els) },
    $: byId(els),
    markActive: noopMarkActive,
    recall: noopRecall,
    store: noopStore,
    lastStatus: null,
    getJson: async (url: string) => {
      urls.push(url);
      const qi = url.indexOf("?");
      const query = qi < 0 ? "" : url.slice(qi + 1);
      const { data } = await captureJson((res) => handleFailures(new URLSearchParams(query), res, root));
      return data;
    },
    errorPanel: errorPanelDiv,
    clickClosest: (_ev: unknown, sel: string) =>
      sel === "[data-action='quarantine-release']" ? relButton : null,
    renderMarkdown: identityMarkdown,
    icon: iconStub,
    ...reportFormatStubs,
    workSplit: () => "",
    postJson: rec.postJson,
    showFlash: rec.showFlash,
    closeMenus: () => {},
    refresh: () => {},
  };
  const keys = Object.keys(inject);
  const chain = [
    ESC_LINE, clientRegion("panel-build"), clientRegion("err-message"),
    clientRegion("post-action"), GUI_CLIENT_REPORT_CHART_JS, GUI_CLIENT_REPORT_JS,
    GUI_CLIENT_REPORT_VIEWS_JS,
  ].join("\n");
  const run = new Function(...keys, `${chain}\nreturn { fetchFailures };`) as
    (...args: unknown[]) => { fetchFailures(): Promise<void> };
  const { fetchFailures } = run(...keys.map((k) => inject[k]));
  const cardHtml = (): string => els.failbody!.innerHTML;
  return {
    buttons, asks: rec.asks, flashes: rec.flashes, state, urls, cardHtml, fetchFailures,
    setRel: (button: ReleaseButton | null): void => { relButton = button; },
    click: (): void => { clickHandler!({}); },
  };
}

// Drive the card's Release arm the way wireClicks does: set the rig's Release button, click
// once to arm, click again to post, and let the chain (flash + refetch) drain.
async function confirmRelease(rig: ReleaseRig, button: ReleaseButton): Promise<void> {
  rig.setRel(button);
  rig.click();
  assert.equal(button.textContent, "Click again to release", "the first click arms");
  rig.click();
  await settle();
  assert.equal(button.textContent, "Release", "the confirming click restores the label");
}

test("the Failures Release button's confirming click records exactly the ask the route table names", async () => {
  const root = seedRoot();
  const rig = releaseRig(root);
  await rig.fetchFailures();
  const A = rig.buttons["test/A.test.ts"]!;
  rig.setRel(A);
  rig.click(); // the first click arms
  assert.equal(A.textContent, "Click again to release");
  assert.equal(rig.asks.length, 0, "an armed release posts nothing");
  rig.click(); // the confirming second click posts
  await settle();
  const recorded = rig.asks[0];
  assert.equal(rig.asks.length, 1, "the confirming click records exactly one ask");
  assert.deepEqual(recorded, { path: "/api/quarantine-release", body: { test: "test/A.test.ts" } });
  // The recorded path is the route table's lookup key under the POST method the call shape uses.
  const keys = Object.keys(buildGuiRoutes(root, null));
  assert.ok(keys.includes("POST /api/quarantine-release"), "the route table names the key");
  assert.ok(recorded !== undefined && keys.includes("POST " + recorded.path),
    "the recorded ask resolves to a table key");
});

test("the real handler answers the recorded hit, the miss and the bad-body refusal over the seeded root", async () => {
  const root = seedRoot();
  const rig = releaseRig(root);
  await rig.fetchFailures();
  await confirmRelease(rig, rig.buttons["test/A.test.ts"]!);
  await confirmRelease(rig, rig.buttons["test/Ghost.ts"]!);
  assert.equal(rig.asks.length, 2, "one ask per confirming click");
  const hitBody = rig.asks[0]!.body;
  const missBody = rig.asks[1]!.body;
  // The refusal arm: the recorded hit body with its test field removed. The client cannot post
  // an empty test — quarantineReleaseClick disarms on an empty dataset.test — so this arm
  // documents the mutation the handler's 400 guard reads.
  const refusalBody: Record<string, unknown> = { ...(hitBody as Record<string, unknown>) };
  delete refusalBody.test;

  // Serve in an order that keeps the store claims independent: the miss and the refusal write
  // nothing, so they run against the full seed; the hit runs last, when the store still holds
  // both seeded tests.
  const miss = await serveRelease(root, missBody);
  assert.equal(miss.captured.status, 200);
  assert.deepEqual(miss.data, { ok: false, message: MISS_MESSAGE });
  assert.deepEqual(storeTests(root), ["test/A.test.ts", "test/B.test.ts"], "a miss writes nothing");

  const refusal = await serveRelease(root, refusalBody);
  assert.equal(refusal.captured.status, 400);
  assert.deepEqual(refusal.data, { error: NAME_REQUIRED });
  assert.deepEqual(storeTests(root), ["test/A.test.ts", "test/B.test.ts"], "a refusal writes nothing");

  const hit = await serveRelease(root, hitBody);
  assert.equal(hit.captured.status, 200);
  assert.deepEqual(hit.data, { ok: true, message: HIT_MESSAGE });
  assert.deepEqual(storeTests(root), ["test/B.test.ts"], "the hit removes the named test");
});

test("the served documents answer back into the rig's flash — verbatim on the 200s, wrapper-shaped on the refusal", async () => {
  const root = seedRoot();
  const rig = releaseRig(root);
  await rig.fetchFailures();
  // Record both asks, serve each, keep the served documents the handler produced.
  await confirmRelease(rig, rig.buttons["test/A.test.ts"]!);
  await confirmRelease(rig, rig.buttons["test/Ghost.ts"]!);
  const hitBody = rig.asks[0]!.body;
  const missBody = rig.asks[1]!.body;
  const refusalBody: Record<string, unknown> = { ...(hitBody as Record<string, unknown>) };
  delete refusalBody.test;
  const hit = await serveRelease(root, hitBody);
  const miss = await serveRelease(root, missBody);
  const refusal = await serveRelease(root, refusalBody);
  assert.equal(hit.captured.status, 200);
  assert.equal(miss.captured.status, 200);
  assert.equal(refusal.captured.status, 400);

  // Answer the served documents back into the rig's postJson stand-in — the serve state set per
  // arm — and let the real postAction paint. The hit and the miss are 2xx answers: the pick is
  // `d && d.message`, so each flashes its served message verbatim, the ok:false miss with no
  // "error: " prefix. The refusal's stand-in rejects with apiError's wrapper, which postAction's
  // catch runs through flashError.
  rig.state.status = 200;
  rig.state.doc = hit.data;
  await confirmRelease(rig, rig.buttons["test/A.test.ts"]!);
  rig.state.doc = miss.data;
  await confirmRelease(rig, rig.buttons["test/Ghost.ts"]!);
  rig.state.status = 400;
  rig.state.doc = refusal.data;
  await confirmRelease(rig, rig.buttons["test/A.test.ts"]!);

  assert.deepEqual(rig.flashes.slice(-3), [HIT_MESSAGE, MISS_MESSAGE, REFUSAL_FLASH]);
  assert.equal(rig.flashes.slice(-3, -2)[0]!.startsWith("error:"), false,
    "the 200 ok:false miss rides the success branch — no error prefix");
  assert.equal(rig.flashes.some((f) => f.includes("undefined")), false,
    "no bare fallback or dropped field ever paints");
});

test("the post-release refetch reads the released row gone and the miss leaves the seeded rows", async () => {
  // The hit arm, joined end to end: the handler releases A from the store, the served document
  // answers back, and the confirming click's own refetch repaints the card from the handler's
  // write — the released row is gone from the card, the surviving row still paints.
  const root = seedRoot();
  const rig = releaseRig(root);
  await rig.fetchFailures();
  assert.ok(quarantineCard(rig.cardHtml()).includes("test/A.test.ts"), "the seeded card lists A");
  assert.ok(quarantineCard(rig.cardHtml()).includes("test/B.test.ts"), "the seeded card lists B");
  const hit = await serveRelease(root, { test: "test/A.test.ts" });
  assert.equal(hit.captured.status, 200);
  rig.state.doc = hit.data;
  await confirmRelease(rig, rig.buttons["test/A.test.ts"]!);
  const afterHit = quarantineCard(rig.cardHtml());
  assert.ok(afterHit.includes("test/B.test.ts"), "the surviving row still paints");
  assert.equal(afterHit.includes("test/A.test.ts"), false, "the released row is gone from the card");

  // The miss arm on a fresh seed: the Ghost ask serves ok:false and writes nothing, so the
  // refetch still paints both seeded rows — the miss never touches the store.
  const missRoot = seedRoot();
  const missRig = releaseRig(missRoot);
  await missRig.fetchFailures();
  const miss = await serveRelease(missRoot, { test: "test/Ghost.ts" });
  assert.equal(miss.captured.status, 200);
  assert.deepEqual(miss.data, { ok: false, message: MISS_MESSAGE });
  missRig.state.doc = miss.data;
  await confirmRelease(missRig, missRig.buttons["test/Ghost.ts"]!);
  const afterMiss = quarantineCard(missRig.cardHtml());
  assert.ok(afterMiss.includes("test/A.test.ts"), "the first seeded row still paints after the miss");
  assert.ok(afterMiss.includes("test/B.test.ts"), "the second seeded row still paints after the miss");
  assert.equal(afterMiss.includes("test/Ghost.ts"), false, "the miss adds no row");
  assert.deepEqual(storeTests(missRoot), ["test/A.test.ts", "test/B.test.ts"], "the miss wrote nothing");

  // Every getJson ask was the day form of the real endpoint — the refetches repainted from
  // handleFailures' own documents, never from a canned one.
  for (const url of [...rig.urls, ...missRig.urls]) {
    assert.equal(url, "/api/failures?days=14", "the view asked the day form of the endpoint");
  }
});
