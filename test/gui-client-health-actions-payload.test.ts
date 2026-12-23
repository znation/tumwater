// The dashboard's payload-to-render seam for the Settings view Health card's six repair
// buttons — the four two-click confirm arms (Kill orphans, Drop broken pins, Retire
// leftovers, Archive backlog) and the two single-click arms (Commit backlog, Re-sync
// install) — the asks those arms actually post, fed into the very handlers the live server
// routes them to (POST /api/kill-orphans and the five /api/doctor-* keys of
// src/gui/gui-routes.ts), and the documents those handlers serve answered back into the
// flashes the card paints. Each half is pinned in isolation elsewhere — the client side
// against hand-built replies (test/gui-client-settings.test.ts's six click-arm tests), the
// served side against injected hand-built reports (test/gui-endpoints.test.ts's six handler
// tests), the GET /api/doctor render join in test/gui-client-settings-health-payload.test.ts
// — so a one-sided shape change leaves every suite green while a repair button degrades:
// renaming a path string in a click arm posts an ask the route table no longer carries;
// renaming `message` or `ok` in the handlers' sendJson paints "undefined" or the fallback
// where the served line belongs; dropping a slot's armed check posts on the first click.
// This file reddens instead. It creates no src change and edits no existing file.
//
// The seed: an initialized repo whose real forms answer their nothing-to-do sentences
// deterministically — no orphaned process names the unique temp root's spelling, no
// refs/tumwater/ pin exists, no disabled role carries a branch, the watched backlog and
// brief files are all committed on main, PLANS.md ## Done and BUGS.md ## Fixed hold no
// finished entry, and no package-lock.json pins the tree — so every recorded {} body
// serves 200 { ok: true, message } and npm, signals and git writes never ride the run.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type http from "node:http";
import { handleDoctor } from "../src/gui/gui-endpoints.js";
import {
  handleKillOrphans,
  handleDropBrokenPins,
  handleRetireLeftovers,
  handleArchiveBacklog,
  handleCommitBacklog,
  handleResyncInstall,
} from "../src/gui/gui-endpoint-commands.js";
import { buildGuiRoutes } from "../src/gui/gui-routes.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { initializedRepo } from "./fixtures/repo-fixtures.js";
import {
  SETTINGS_REGIONS,
  byId,
  clientScope,
  settingsStands,
  type RecordedAsk,
} from "./helpers/gui-client-scope.js";

interface HealthScopeFns {
  killOrphansClick(): Promise<void>;
  dropBrokenPinsClick(): Promise<void>;
  retireLeftoversClick(): Promise<void>;
  archiveBacklogClick(): Promise<void>;
  commitBacklogClick(): Promise<void>;
  resyncInstallClick(): Promise<void>;
  paintKillButton(): void;
  paintDropButton(): void;
  paintRetireLeftoversButton(): void;
  paintArchiveBacklogButton(): void;
}

// The six asks the card's arms post, in drive order: the path each arm's postSetting or
// singleHealthClick call names and the {} body it carries. Hand-written from the arms'
// source, never read back out of a recording.
const EXPECTED_ASKS: RecordedAsk[] = [
  { path: "/api/kill-orphans", body: {} },
  { path: "/api/doctor-drop-broken-pins", body: {} },
  { path: "/api/doctor-retire-leftovers", body: {} },
  { path: "/api/doctor-archive-backlog", body: {} },
  { path: "/api/doctor-commit-backlog", body: {} },
  { path: "/api/doctor-resync-install", body: {} },
];

// The resync arm's served message: rootInstallResyncLines' no-lockfile arm (attempted false,
// pinned false) — the runLinesAction { ok, message } document carries it as `message`.
const RESYNC_NO_LOCK = "no package-lock.json to match — nothing to re-sync";

// The served { ok, message } document each recorded ask answers over the seeded root —
// hand-written from the renderers' contracts (orphanKillLines' empty-report line,
// brokenPinDropLines' and leftoverRetireLines' empty joins, NOTHING_TO_ARCHIVE_MESSAGE,
// backlogCommitMessage's nothing-to-commit fallback, rootInstallResyncLines' no-lockfile
// arm), never copied from the handlers' output.
const EXPECTED_DOCS: Record<string, unknown> = {
  "/api/kill-orphans": { ok: true, message: "no orphaned processes to kill" },
  "/api/doctor-drop-broken-pins": { ok: true, message: "" },
  "/api/doctor-retire-leftovers": { ok: true, message: "" },
  "/api/doctor-archive-backlog": {
    ok: true,
    message: "nothing to archive: PLANS.md ## Done and BUGS.md ## Fixed hold no finished entries",
  },
  "/api/doctor-commit-backlog": {
    ok: true,
    message: "nothing to commit — every watched backlog or brief file is committed",
    committed: [],
    failed: [],
    skipped: null,
    base: "main",
  },
  "/api/doctor-resync-install": { ok: true, message: RESYNC_NO_LOCK },
};

// The three served messages the answer pass's outcome lines read, off the served documents'
// hand-written contract above.
const archivedMessage = (EXPECTED_DOCS["/api/doctor-archive-backlog"] as { message: string }).message;
const committedMessage = (EXPECTED_DOCS["/api/doctor-commit-backlog"] as { message: string }).message;

// The flash each arm paints when the served document answers back: its action line, then
// the outcome line the news arm reads off the document — the default (d.ok ? "" : "error: ")
// + d.message, and Retire leftovers' override that falls back to its none-left sentence
// when the served message is empty.
const EXPECTED_FLASHES: [string, string][] = [
  ["Killing orphaned processes…", "no orphaned processes to kill"],
  ["Dropping broken pins…", ""],
  ["Retiring every disabled role's leftovers…", "no leftover roles to retire"],
  ["Archiving the finished backlog entries…", archivedMessage],
  ["Committing the uncommitted backlog/brief files…", committedMessage],
  ["Re-syncing the root install…", RESYNC_NO_LOCK],
];

// The four two-click arms' buttons as the card's markup names them (data-action keys of
// buildSettingsView's Health card), each with the idle label its paint twin writes when
// the slot is disarmed and the confirm label it writes once armed — the paint twin's
// selector and both labels come from the arms' source.
const BUTTONS: Record<string, { textContent: string; idle: string; confirm: string }> = {
  "button[data-action='doctor-kill-orphans']": { textContent: "Kill orphans", idle: "Kill orphans", confirm: "Confirm kill" },
  "button[data-action='doctor-drop-broken-pins']": { textContent: "Drop broken pins", idle: "Drop broken pins", confirm: "Confirm drop" },
  "button[data-action='doctor-retire-leftovers']": { textContent: "Retire leftovers", idle: "Retire leftovers", confirm: "Confirm retire" },
  "button[data-action='doctor-archive-backlog']": { textContent: "Archive backlog", idle: "Archive backlog", confirm: "Confirm archive" },
};

interface HealthRig {
  asks: RecordedAsk[];
  flashes: string[];
  getPaths: string[];
  fns: HealthScopeFns;
}

// Build the settingsScope chain test/gui-client-settings.test.ts builds — the same
// SETTINGS_REGIONS — asking for the six click functions and the four paint twins, with
// three stand-ins injected over settingsStands: a postJson that records { path, body }
// and answers from the served-document map (empty on the recording pass, the handlers'
// served documents on the answer pass), a getJson that records the paths and serves the
// seeded doctor document at "/api/doctor" (fetchDoctor's refetch), and a showFlash
// recorder. The confirmSlot stand-in arms per slot — each slot gets its own closure, so
// one arm's arming never arms another's — and `document` hands back the four buttons by
// selector so the paint twins' textContent reads the armed and idle labels.
function healthRig(served: Map<string, unknown>): HealthRig {
  const els: Record<string, { innerHTML: string; dataset: Record<string, string> }> = {};
  for (const id of ["settings-view", "doctorbody"]) {
    els[id] = { innerHTML: "", dataset: {} };
  }
  const asks: RecordedAsk[] = [];
  const flashes: string[] = [];
  const getPaths: string[] = [];
  const fns = clientScope<HealthScopeFns>(
    SETTINGS_REGIONS,
    [
      "killOrphansClick",
      "dropBrokenPinsClick",
      "retireLeftoversClick",
      "archiveBacklogClick",
      "commitBacklogClick",
      "resyncInstallClick",
      "paintKillButton",
      "paintDropButton",
      "paintRetireLeftoversButton",
      "paintArchiveBacklogButton",
    ],
    {
      ...settingsStands,
      confirmSlot: () => {
        let armedKey: string | null = null;
        return {
          armed: (key: string) => armedKey === key,
          arm: (key: string) => { armedKey = key; },
          disarm: () => { armedKey = null; },
        };
      },
      document: { querySelector: (sel: string) => BUTTONS[sel] ?? null },
      $: byId(els),
      getJson: async (path: string) => {
        getPaths.push(path);
        assert.equal(path, "/api/doctor", "the card's refetch asks the doctor endpoint");
        return doctorDoc;
      },
      postJson: async (path: string, body: unknown) => {
        asks.push({ path, body });
        // The recording pass answers {} (no served document yet); the answer pass answers
        // the document the handler served for that path.
        return served.get(path) ?? {};
      },
      showFlash: (message: string) => { flashes.push(message); },
    },
  );
  return { asks, flashes, getPaths, fns };
}

// The recorded body through fakeReq(JSON.stringify(body)) into the very handler the route
// table names — the three-argument form, the default actions and all — over the seeded
// repo. The map from ask path to handler mirrors the route table's POST keys.
type OperatorHandler = (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  root: string,
) => Promise<void>;

const HANDLERS: Record<string, OperatorHandler> = {
  "/api/kill-orphans": handleKillOrphans,
  "/api/doctor-drop-broken-pins": handleDropBrokenPins,
  "/api/doctor-retire-leftovers": handleRetireLeftovers,
  "/api/doctor-archive-backlog": handleArchiveBacklog,
  "/api/doctor-commit-backlog": handleCommitBacklog,
  "/api/doctor-resync-install": handleResyncInstall,
};

const repo = await initializedRepo();
// The locks' parent: a real initialized root carries `.tumwater/` (gitignored by the
// template's .gitignore), and the resync handler's merge lock publishes inside it — the
// fixture copy predates the dir, so seed it the way repoWithBugs does.
fs.mkdirSync(path.join(repo, ".tumwater"), { recursive: true });
const routes = buildGuiRoutes(repo, null);

// The seeded doctor document: GET /api/doctor through its real form over the seeded repo,
// the document the card's refetch paints after every action.
const doctorDoc = (await captureJson((res) => handleDoctor(res, repo))).data;

// The recording pass: every arm fired as the click itself — the two-click arms twice (the
// first call arms the slot and records nothing; the second disarms, repaints, flashes the
// action line and posts), the single-click arms once — against a rig whose postJson answers
// {} until the served documents exist. The painted button labels are read between the two
// clicks (the stand-in's arm does not repaint on its own, the real confirmSlot's does).
const record = healthRig(new Map());
const twoClick: [() => Promise<void>, () => void, string, string][] = [
  [record.fns.killOrphansClick, record.fns.paintKillButton,
    "button[data-action='doctor-kill-orphans']", "orphans"],
  [record.fns.dropBrokenPinsClick, record.fns.paintDropButton,
    "button[data-action='doctor-drop-broken-pins']", "broken-pins"],
  [record.fns.retireLeftoversClick, record.fns.paintRetireLeftoversButton,
    "button[data-action='doctor-retire-leftovers']", "retire-leftovers"],
  [record.fns.archiveBacklogClick, record.fns.paintArchiveBacklogButton,
    "button[data-action='doctor-archive-backlog']", "archive-backlog"],
];
for (const [fire, paint, selector, key] of twoClick) {
  const before = record.asks.length;
  await fire();
  assert.equal(record.asks.length, before, "the first click records no ask: " + key);
  paint();
  assert.equal(BUTTONS[selector]!.textContent, BUTTONS[selector]!.confirm, "the armed paint: " + key);
  await fire();
  // The second click's own paint() already repainted the button back to its idle label.
  assert.equal(BUTTONS[selector]!.textContent, BUTTONS[selector]!.idle, "the idle paint: " + key);
}
await record.fns.commitBacklogClick();
await record.fns.resyncInstallClick();

// The served documents the recorded asks produce, in drive order: each recorded body
// through fakeReq into the handler the route table names, over the seeded root.
const served = new Map<string, unknown>();
const servedStatus = new Map<string, number | undefined>();
for (const ask of record.asks) {
  const handler = HANDLERS[ask.path];
  assert.ok(handler !== undefined, "the recorded ask names no handler: " + ask.path);
  const { captured, data } = await captureJson((res) => handler(fakeReq(JSON.stringify(ask.body)), res, repo));
  servedStatus.set(ask.path, captured.status);
  served.set(ask.path, data);
}

test("each Health-card arm records the ask the route table names, and refetches the doctor after it", () => {
  // Criterion 1: the six recorded asks, in drive order, each body {}.
  assert.deepEqual(record.asks, EXPECTED_ASKS);
  // The route join: each recorded path, as the route table spells it, is a lookup key.
  for (const ask of record.asks) {
    assert.ok(
      Object.hasOwn(routes, "POST " + ask.path),
      "the route table carries the ask's key: " + ask.path,
    );
  }
  // Criterion 4: one refetch per posting fire — the four two-click arms' first clicks and
  // nothing else ask — and one post per fire, never a second riding the refetch.
  assert.deepEqual(record.getPaths, Array(6).fill("/api/doctor"));
  assert.equal(record.asks.length, 6);
});

test("the very handlers the route table names answer each recorded ask with the seeded root's own sentence", async () => {
  // Criterion 2: 200 { ok: true, message } for each, the hand-written sentence each
  // renderer's contract names for the seeded root's nothing-to-do state.
  for (const ask of record.asks) {
    assert.equal(servedStatus.get(ask.path), 200, "the handler serves 200: " + ask.path);
    assert.deepEqual(served.get(ask.path), EXPECTED_DOCS[ask.path], "the served document: " + ask.path);
  }
});

test("the painted flash reads the served document — action line, then the served message", async () => {
  // Criterion 3: the answer pass — a fresh rig whose postJson answers the very documents
  // the handlers served, each arm fired as the click itself (the two-click arms twice, the
  // single-click arms once).
  const answer = healthRig(served);
  await answer.fns.killOrphansClick();
  await answer.fns.killOrphansClick();
  await answer.fns.dropBrokenPinsClick();
  await answer.fns.dropBrokenPinsClick();
  await answer.fns.retireLeftoversClick();
  await answer.fns.retireLeftoversClick();
  await answer.fns.archiveBacklogClick();
  await answer.fns.archiveBacklogClick();
  await answer.fns.commitBacklogClick();
  await answer.fns.resyncInstallClick();
  assert.deepEqual(answer.asks, EXPECTED_ASKS, "the answer rig posts the same six asks");
  assert.deepEqual(answer.flashes, EXPECTED_FLASHES.flat());
  // The ok:false drift: a kill document carrying a failed row paints the "error: " prefix
  // over the served message — the default news arm's other branch.
  const drift = healthRig(new Map([
    ["/api/kill-orphans", { ok: false, message: "could not kill pid 4242: EPERM" }],
  ]));
  await drift.fns.killOrphansClick();
  await drift.fns.killOrphansClick();
  assert.deepEqual(drift.flashes, [
    "Killing orphaned processes…",
    "error: could not kill pid 4242: EPERM",
  ]);
});
