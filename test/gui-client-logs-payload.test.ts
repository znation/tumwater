// The dashboard's Activity-card payload-to-render seam: the served /api/logs documents
// (handleLogs's ?grep= and ?sinceMs= answers, src/gui/gui-history-endpoints.ts) and the served
// status document (statusPayload) joined into the activity region's real fetch path — the
// clientScope rig test/gui-client-team.test.ts drives its hand-built slices through, with a
// getJson stand-in that records every ask and dispatches the exact URLs feedLogsQuery builds.
// The sibling pins each cover one half: test/gui-endpoints.test.ts pins the served documents
// self-referentially, and test/gui-client-team.test.ts pins the paint against hand-written
// { events: [...] } literals that never carry more than one row, so the slice's newest-first
// order was unpinned. This file joins them over one seeded repo: every assertion expects a
// value the seed wrote into the fixture repo or the served document's own projection of it
// (eventFeedItem — the INV-A3 shape both sides read), so renaming `events` or `note` in
// handleLogs's sendJson, dropping fetchFeedSearch's .slice().reverse(), or renaming the
// "/api/logs?" query build reddens this file instead of silently degrading the card's
// server-backed feed. Test-only: no src and no existing test file changes.

import test from "node:test";
import assert from "node:assert/strict";
import { clientScope, iconStub, noopMarkActive } from "./helpers/gui-client-scope.js";
import { sleep } from "./helpers/wait.js";
import { statusPayload } from "../src/ui/status-payload.js";
import { handleLogs } from "../src/gui/gui-endpoints.js";
import { initProject } from "../src/init/init.js";
import { SPARSE_WINDOW_NOTE } from "../src/events/event-window.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { roleEvent, writeEvents } from "./fixtures/log-fixtures.js";
import { captureJson } from "./fakes/fake-res.js";

/** One eventFeedItem row — the shape both handleLogs's branches and statusPayload's eventItems
 * serve (src/events/event-format.ts's shared projection, INV-A3). */
interface FeedRow { ts: number; source: string; type: string; result?: string; message: string }

/** The two served-document fields the card's paint reads: the roster (which sources earn a
 * data-open button) and the carried window (the eventItems renderFeed paints until a slice
 * answers). */
interface StatusDoc { roles: { role: string }[]; eventItems: FeedRow[] }

/** The ?sinceMs= window form: the slice plus the coverage the sparse-window note keys on. */
interface WindowDoc { events: FeedRow[]; covered: boolean; note: string }

// The seed's fixed timestamps and the two ask URLs — the inputs every assertion below expects.
// All five events sit inside the last hour, so the ?sinceMs=3600000 window covers the whole log
// and its oldest retained line lies inside the window: covered false, the served note is
// SPARSE_WINDOW_NOTE's own string.
const NOW = Date.now();
const TS_ZEBRA_ONE = NOW - 50 * 60_000;
const TS_ZEBRA_TWO = NOW - 40 * 60_000;
const TS_GHOST = NOW - 30 * 60_000;
const TS_CARRIED = NOW - 20 * 60_000;
const TS_PLAIN = NOW - 10 * 60_000;
const GREP_URL = "/api/logs?grep=zebra";
const WINDOW_URL = "/api/logs?sinceMs=3600000";

interface Seed { status: StatusDoc; grep: { events: FeedRow[] }; window: WindowDoc }

/** One fixture repo the whole file shares: a fresh project and five events — two feature
 * run_ends whose summaries carry the grep word `zebra`, one off-roster `ghost` question that
 * carries it too, one carried-window-only merge and one plain feature run_end without it — and
 * the three served documents over that repo: the status document GET /api/status sends, the
 * ?grep= slice (the three zebra rows, oldest-first) and the ?sinceMs= window (all five). */
async function seedRepo(): Promise<Seed> {
  const repo = makeRepo();
  await initProject(repo, "logs payload seam");
  writeEvents(repo, [
    roleEvent(TS_ZEBRA_ONE, "feature", { type: "run_end", run: 1, result: "changed", summary: "zebra one" }),
    roleEvent(TS_ZEBRA_TWO, "feature", { type: "run_end", run: 2, result: "changed", summary: "zebra two" }),
    roleEvent(TS_GHOST, "ghost", { type: "question_posted", question: "zebra needs a decision" }),
    roleEvent(TS_CARRIED, "feature", { type: "merged", commit: "abc1234def5678", summary: "a carried-only row" }),
    roleEvent(TS_PLAIN, "feature", { type: "run_end", run: 3, result: "no_change", summary: "a plain feature row" }),
  ]);
  const status = (await statusPayload(repo, NOW)) as unknown as StatusDoc;
  const grep = (await captureJson((res) => handleLogs(new URLSearchParams("grep=zebra"), res, repo)))
    .data as { events: FeedRow[] };
  const windowDoc = (await captureJson((res) => handleLogs(new URLSearchParams("sinceMs=3600000"), res, repo)))
    .data as WindowDoc;
  return { status, grep, window: windowDoc };
}

// One seed for the whole file: node:test runs a file's tests in order, and every document is
// read-only over the same repo — each rig keeps its own state.
let seam: Promise<Seed> | null = null;
function seeded(): Promise<Seed> {
  return (seam ??= seedRepo());
}

// The feedScope rig of test/gui-client-team.test.ts rebuilt over a getJson stand-in that
// records every ask and dispatches on the exact URL: the served grep/window documents answer
// their own URL, any other ask an empty slice. lastStatus is the served status document, so
// fetchFeedSearch's repaint after the slice answers reads it — the card's real fetch path,
// the 250 ms debounce included.
function feedScope(
  recalled: Record<string, string>,
  dispatch: (path: string) => unknown,
  lastStatus: StatusDoc,
) {
  const panels: Record<string, string> = {};
  const stores: Record<string, string> = {};
  const els: Record<string, {
    value: string; innerHTML: string; children: unknown[]; style: { display: string };
    disabled: boolean; addEventListener: (type: string, fn: (ev: unknown) => void) => void;
  }> = {};
  const $ = (id: string) => (els[id] ||= {
    value: "", innerHTML: "", children: [], style: { display: "" }, disabled: false,
    addEventListener: () => {},
  });
  const scope = clientScope<{ renderFeed(d: StatusDoc): void }>(
    ["format", "labels", "view-model", "click-delegate", "activity", "report-role", "err-message"],
    ["renderFeed"],
    {
      recall: (key: string) => recalled[key] ?? null,
      store: (key: string, value: string) => { stores[key] = String(value); },
      paintPanel: (id: string, html: string) => { panels[id] = html; },
      markActive: noopMarkActive,
      icon: iconStub,
      lastStatus,
      getJson: async (path: string) => dispatch(path),
      pollSignal: () => ({}),
      $,
    },
  );
  return { scope, panels };
}

// The 250 ms debounce plus a margin — the settle test/gui-client-team.test.ts waits out before
// its search assertions.
const feedSettle = () => sleep(320);

/** Every served row paints, newest-first under the served document's own ts values — the order
 * fetchFeedSearch's .slice().reverse() produces from the served oldest-first slice. A dropped
 * reverse paints the served order and reddens the chain. */
function assertNewestFirst(html: string, served: FeedRow[], what: string): void {
  let prev = -1;
  for (const e of [...served].sort((a, b) => b.ts - a.ts)) {
    const at = html.indexOf(e.message);
    assert.ok(at >= 0, `${what}: the served row paints (${e.message})`);
    assert.ok(at > prev, `${what}: the served rows paint newest-first`);
    prev = at;
  }
}

/** The tally-chip row counts the served slice's own types: one chip per present type, its count
 * the number of served rows of that type — derived from the served document, not the paint. */
function assertTally(html: string, served: FeedRow[], what: string): void {
  const counts = new Map<string, number>();
  for (const e of served) counts.set(e.type, (counts.get(e.type) ?? 0) + 1);
  assert.equal((html.match(/data-type='/g) ?? []).length, counts.size,
    `${what}: one tally chip per served type`);
  for (const [type, n] of counts) {
    const count = new RegExp(`data-type='${type}'[^>]*>(\\d+) ×`).exec(html)?.[1];
    assert.ok(count, `${what}: the ${type} chip paints`);
    assert.equal(Number(count), n, `${what}: the ${type} chip counts the served slice`);
  }
}

test("the Activity card's Search paints the served /api/logs grep slice over the carried window", async () => {
  const seed = await seeded();
  // The served slice's identity, from the seed's own inputs: the three zebra rows, oldest-first,
  // the two feature run_ends and the off-roster ghost question.
  assert.deepEqual(seed.grep.events.map((e) => e.ts), [TS_ZEBRA_ONE, TS_ZEBRA_TWO, TS_GHOST]);
  assert.deepEqual(seed.grep.events.map((e) => e.source), ["feature", "feature", "ghost"]);

  const asks: string[] = [];
  const { scope, panels } = feedScope(
    { feed: "all", "feed-grep": "zebra" },
    (path) => {
      asks.push(path);
      return path === GREP_URL ? seed.grep : path === WINDOW_URL ? seed.window : { events: [] };
    },
    seed.status,
  );
  scope.renderFeed(seed.status);
  await feedSettle();
  const html = panels["feed"] ?? "";

  // The ask is exactly the URL feedLogsQuery builds for a grep-only filter.
  assert.deepEqual(asks, [GREP_URL]);

  // Every served row paints, newest-first under the served document's own ts values, and the
  // carried window's non-matching row is gone once the slice answers.
  assertNewestFirst(html, seed.grep.events, "the grep slice");
  const carriedOnly = seed.status.eventItems.find((e) => e.ts === TS_CARRIED);
  assert.ok(carriedOnly, "the carried window serves the non-matching row");
  assert.ok(carriedOnly.message.length > 0, "the carried row has a message to match against");
  assert.ok(!html.includes(carriedOnly.message), "the carried window's non-matching row is gone");

  // The off-roster source's chip is a plain span beside the roster source's data-open button —
  // the served status document's own roster deciding.
  const roster = new Set(seed.status.roles.map((r) => r.role));
  assert.ok(roster.has("feature"), "the served roster names feature");
  assert.ok(!roster.has("ghost"), "the served roster does not name ghost");
  const ghost = seed.grep.events.find((e) => e.source === "ghost");
  const rostered = seed.grep.events.find((e) => e.source === "feature");
  assert.ok(ghost, "the served slice carries the off-roster row");
  assert.ok(rostered, "the served slice carries the roster row");
  const rows = html.split("<li class='feed-item").slice(1);
  const ghostRow = rows.find((r) => r.includes(ghost.message));
  const rosterRow = rows.find((r) => r.includes(rostered.message));
  assert.ok(ghostRow, "the off-roster row paints");
  assert.ok(ghostRow.includes("<span class='feed-source'>"), "the off-roster chip is a plain span");
  assert.ok(!ghostRow.includes("data-open="), "the off-roster chip is never a button");
  assert.ok(rosterRow, "the roster row paints");
  assert.ok(rosterRow.includes("data-open='feature'"), "the roster chip is a data-open button");

  // The tally chips count the served slice's own types.
  assertTally(html, seed.grep.events, "the grep slice");
});

test("the Activity card's Window select paints the served /api/logs window slice and its note", async () => {
  const seed = await seeded();
  // The served window's identity, from the seed's own inputs: all five rows, oldest-first, and
  // the window shape — the log starts inside the window, so covered is false and the note is
  // SPARSE_WINDOW_NOTE's own string.
  assert.deepEqual(seed.window.events.map((e) => e.ts),
    [TS_ZEBRA_ONE, TS_ZEBRA_TWO, TS_GHOST, TS_CARRIED, TS_PLAIN]);
  assert.equal(seed.window.covered, false, "the log starts inside the window");
  assert.equal(seed.window.note, SPARSE_WINDOW_NOTE, "the served window carries the sparse note");

  const asks: string[] = [];
  const { scope, panels } = feedScope(
    { feed: "all", "feed-window": "3600000" },
    (path) => {
      asks.push(path);
      return path === GREP_URL ? seed.grep : path === WINDOW_URL ? seed.window : { events: [] };
    },
    seed.status,
  );
  scope.renderFeed(seed.status);
  await feedSettle();
  const html = panels["feed"] ?? "";

  // The ask is exactly the URL feedLogsQuery builds for a window-only filter.
  assert.deepEqual(asks, [WINDOW_URL]);

  // Every served window row paints, newest-first under the served document's own ts values —
  // including the two rows the grep slice does not serve.
  assertNewestFirst(html, seed.window.events, "the window slice");

  // The feed-note row carries the served note text — the one field only the served window
  // document has, so renaming `note` in handleLogs leaves this row unpainted.
  const noteRows = html.match(/<li class='empty muted feed-note'>.*?<\/li>/g) ?? [];
  assert.equal(noteRows.length, 1, "exactly one feed-note row");
  const noteTail = SPARSE_WINDOW_NOTE.slice(SPARSE_WINDOW_NOTE.indexOf("oldest retained"));
  assert.ok(noteRows[0].includes(noteTail), "the feed-note row carries the served note text");

  // The tally chips count the window slice's own types.
  assertTally(html, seed.window.events, "the window slice");
});
