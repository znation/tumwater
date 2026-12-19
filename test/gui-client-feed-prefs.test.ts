// The Activity card's remembered view state — the four view-state listeners of
// src/ui/gui/gui-client-feed.ts's activity region whose stored value no test asserts:
// the $("feedfilter") click's Notable/All choice, the $("feedrole") change's Role pick,
// the $("feedwindow") change's Window selection (through its feedWindowOf guard), and
// the $("feedgrep") input's trimmed Search text. The store/recall wrappers are pinned by
// test/gui-client-viewer-prefs.test.ts, the clear path's five "" stores, the
// setFeedType/Outcome writes and the recall side's seeds by test/gui-client-team.test.ts,
// and the fetch URLs and debounce by test/gui-client-logs-payload.test.ts — but no test
// fires these four listeners: a test/ grep for feedfilter finds no line, the feedrole's
// only reference is the card head's markup assert, and the window/grep fires assert their
// fetch paths alone. A one-sided change ships green: a dropped store call resets that
// control's scope on every reload, an untrimmed store asks /api/logs for text the filter
// never applied, and a dropped feedWindowOf guard stores a value the select never offers.
// One new file, no src edit: the team rig's feedScope rebuilt over the same seven-region
// chain with its stores recorder (plus an ordered pairs list), its $ stand-in registering
// each control's listener by id and type, and its fire(id, type, ev) helper — the four
// listeners register at scope build, so the rig fires exactly the code the page ships.
// lastStatus is set per arm from the arm's payload so every fire repaints the feed panel;
// the window and grep arms record the debounced ask. Four arms: the Notable/All choice's
// store-and-cull pair, the Role pick's store-and-narrowing pair, the Window choice's
// guarded store (a value the select never offers stores ""), and the Search box's trimmed
// store with the ask carrying the same trimmed text.

import test from "node:test";
import assert from "node:assert/strict";
import { clientScope, iconStub, noopMarkActive } from "./helpers/gui-client-scope.js";
import { sleep } from "./helpers/wait.js";

// The click-delegate region's guard: clickClosest reads ev.target only when it is an
// Element, so the feedfilter fire's target stand-in is the type-chip test's shape — an
// instance of a class named Element whose closest answers the button selector with the
// dataset, and null otherwise.
const El = class Element {};
const filterHit = (filter: string) => {
  const t = new El();
  (t as unknown as { closest: (q: string) => unknown }).closest =
    (q: string) => (q === "button[data-filter]" ? { dataset: { filter } } : null);
  return t;
};

/** The write-side rig: the feedScope of test/gui-client-team.test.ts rebuilt here —
 * clientScope over the same seven-region chain with the same stand-ins, its stores
 * recorder plus an ordered pairs list, its $ stand-in registering each control's
 * listener by id and type, and its fire(id, type, ev) helper. Element is bound for the
 * click-delegate region's instanceof guard; lastStatus defaults to unset and each arm
 * passes its payload so every fire repaints the feed panel. */
function feedScope(recalled: Record<string, string> = {}, extra: Record<string, unknown> = {}) {
  const panels: Record<string, string> = {};
  const stores: Record<string, string> = {};
  const pairs: [string, string][] = [];
  const listeners: Record<string, ((ev: unknown) => void)[]> = {};
  const els: Record<string, {
    value: string; innerHTML: string; children: unknown[]; style: { display: string };
    disabled: boolean; addEventListener: (type: string, fn: (ev: unknown) => void) => void;
  }> = {};
  const $ = (id: string) => (els[id] ||= {
    value: "", innerHTML: "", children: [], style: { display: "" }, disabled: false,
    addEventListener: (type: string, fn: (ev: unknown) => void) => {
      (listeners[id + ":" + type] ||= []).push(fn);
    },
  });
  const scope = clientScope<{ renderFeed(d: object): void }>(
    ["format", "labels", "view-model", "click-delegate", "activity", "report-role", "err-message"],
    ["renderFeed"],
    {
      recall: (key: string) => recalled[key] ?? null,
      store: (key: string, value: string) => { stores[key] = String(value); pairs.push([key, value]); },
      paintPanel: (id: string, html: string) => { panels[id] = html; },
      markActive: noopMarkActive,
      icon: iconStub,
      lastStatus: undefined,
      // The debounced /api/logs fetch needs these bound; the default answers an empty
      // slice, and the window/grep arms override it with a path recorder.
      getJson: async () => ({ events: [] }),
      pollSignal: () => ({}),
      Element: El,
      $,
      ...extra,
    },
  );
  return {
    scope,
    panels,
    stores,
    pairs,
    els,
    fire: (id: string, type: string, ev: unknown) =>
      (listeners[id + ":" + type] || []).forEach((f) => f(ev)),
  };
}

// The 250 ms debounce plus a margin — the settle the team and logs-payload tests wait
// out before their search assertions.
const feedSettle = () => sleep(320);

test("clicking the Notable/All control stores the choice and repaints the feed", () => {
  const payload = {
    roles: [{ role: "qa" }],
    eventItems: [
      { ts: 1, source: "qa", type: "run_start", message: "queue warming up" },
      { ts: 2, source: "qa", type: "merged", message: "a merge landed" },
    ],
  };
  const { panels, stores, pairs, fire } = feedScope({}, { lastStatus: payload });
  // The All choice keeps the routine row the Notable view culls.
  fire("feedfilter", "click", { target: filterHit("all") });
  assert.equal(stores["feed"], "all", "the Notable/All choice stores under its key");
  assert.match(panels["feed"] ?? "", /queue warming up/, "the All view carries the run_start row");
  assert.match(panels["feed"] ?? "", /a merge landed/);
  // The Notable choice culls it — the routine-event cull, through the control's own listener.
  fire("feedfilter", "click", { target: filterHit("notable") });
  assert.equal(stores["feed"], "notable", "the later choice stores over the earlier one");
  assert.doesNotMatch(panels["feed"] ?? "", /queue warming up/, "the routine row is culled");
  assert.match(panels["feed"] ?? "", /a merge landed/, "the notable row is kept");
  assert.deepEqual(pairs, [["feed", "all"], ["feed", "notable"]],
    "exactly the two choice stores, no other key");
});

test("picking a Role stores it and narrows the feed to that role", () => {
  const payload = {
    roles: [{ role: "qa" }, { role: "feature" }],
    eventItems: [
      { ts: 1, source: "qa", type: "merged", message: "qa landed one" },
      { ts: 2, source: "feature", type: "question_posted", message: "feature asked a question" },
    ],
  };
  const { panels, stores, pairs, fire } = feedScope({}, { lastStatus: payload });
  fire("feedrole", "change", { target: { value: "qa" } });
  assert.equal(stores["feed-role"], "qa", "the Role pick stores under its key");
  assert.match(panels["feed"] ?? "", /qa landed one/, "the feed narrows to the picked role");
  assert.doesNotMatch(panels["feed"] ?? "", /feature asked a question/,
    "the other role's event is filtered out");
  assert.deepEqual(pairs, [["feed-role", "qa"]], "exactly one store pair");
});

test("picking a Window stores it, guarding a value the select never offers", async () => {
  const payload = {
    roles: [{ role: "qa" }],
    eventItems: [{ ts: 10, source: "qa", type: "merged", message: "carried row" }],
  };
  const paths: string[] = [];
  const { stores, pairs, fire } = feedScope({}, {
    lastStatus: payload,
    getJson: async (path: string) => { paths.push(path); return { events: [] }; },
  });
  fire("feedwindow", "change", { target: { value: "3600000" } });
  assert.equal(stores["feed-window"], "3600000", "the Window choice stores under its key");
  // The window serves through /api/logs?sinceMs= once the debounce settles.
  await feedSettle();
  assert.deepEqual(paths, ["/api/logs?sinceMs=3600000"], "the chosen window is the ask");
  // A value the select never offers resolves to "" through the feedWindowOf guard — the
  // setter twin of the pinned recall guard — and the cleared window asks nothing.
  fire("feedwindow", "change", { target: { value: "999" } });
  assert.equal(stores["feed-window"], "", "the guard stores the cleared value");
  assert.equal(paths.length, 1, "the cleared window schedules no ask");
  assert.deepEqual(pairs, [["feed-window", "3600000"], ["feed-window", ""]],
    "exactly the two window stores, no other key");
});

test("typing in the Search box stores the trimmed text and asks with it", async () => {
  const payload = {
    roles: [{ role: "qa" }],
    eventItems: [{ ts: 1, source: "qa", type: "merged", message: "boom happened" }],
  };
  const paths: string[] = [];
  const { panels, stores, pairs, fire } = feedScope({}, {
    lastStatus: payload,
    getJson: async (path: string) => { paths.push(path); return { events: [] }; },
  });
  fire("feedgrep", "input", { target: { value: "  boom  " } });
  assert.equal(stores["feed-grep"], "boom", "the box's raw text never stores");
  // The trimmed text narrows the carried window at once, before the ask goes out.
  assert.match(panels["feed"] ?? "", /boom happened/, "the trimmed needle matches the row");
  await feedSettle();
  assert.deepEqual(paths, ["/api/logs?grep=boom"], "the ask carries the trimmed text");
  assert.deepEqual(pairs, [["feed-grep", "boom"]], "exactly one store pair");
});
