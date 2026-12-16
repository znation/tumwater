import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { handlePause } from "../src/gui/gui-endpoint-commands.js";
import { initProject } from "../src/init/init.js";
import { pausedPath } from "../src/paths.js";
import { captureJson, fakeReq, type Captured } from "./fakes/fake-res.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { readJson } from "./helpers/json-read.js";
import { byId, clientScope, iconStub } from "./helpers/gui-client-scope.js";

// The sidebar pause control's POST seam, joined both ways: the bodies setTeamPause actually
// records through the operatorScope rig are fed into the very handlePause the live server
// routes POST /api/pause to (src/gui/gui-routes.ts), and the documents those handlers serve
// are answered back into a second rig so the painted flashes read the control's own wording.
// The two halves are each pinned in isolation elsewhere — the client's recorded asks against
// a hand-built { ok: true } reply (test/gui-client.test.ts), the handler against hand-built
// bodies through the live server (test/gui-operator.test.ts) — so a one-sided shape change
// would leave every suite green while the pause path silently degrades: renaming `paused` on
// either side answers 400 on every ask, renaming `forSeconds` in the body build posts a
// deadlineless body and the "For 1 hour" choice silently becomes "Until I resume it" with no
// error at all, renaming `until` in the served document drops the deadline from the echo, and
// renaming either path string leaves the recorded ask and the route table disagreeing. This
// file reddens instead. It creates no src change and edits no existing file.

interface PauseFns {
  setTeamPause(paused: boolean, forSeconds?: number, reason?: string): Promise<void>;
}

interface PauseDoc {
  ok: boolean;
  paused: boolean;
  until?: number;
  reason?: string;
}

// The operatorScope rig of test/gui-client.test.ts narrowed to setTeamPause the way the
// config-write file's writeScope narrows to saveSetting: the same region chain, the same
// injection set (document/$ via byId(els), paintPanel, lastPaint, iconStub, closeMenus,
// refresh, openMenu, lastStatus). Each phase supplies its own postJson — one recording the
// ask, one answering a queue of served documents — and its own showFlash recorder.
function pauseScope(inject: Record<string, unknown> = {}): PauseFns {
  const els: Record<string, unknown> = {};
  return clientScope<PauseFns>(
    ["format", "err-message", "post-action", "click-delegate", "shared-operator",
      "budget-edit", "pause-control", "stop-control"],
    ["setTeamPause"],
    {
      document: { addEventListener: () => {}, createElement: () => ({ setAttribute() {}, remove() {} }) },
      $: byId(els),
      paintPanel: () => true,
      lastPaint: {},
      icon: iconStub,
      closeMenus: () => {},
      refresh: () => {},
      openMenu: null,
      lastStatus: null,
      ...inject,
    },
  );
}

// The gui-operator pin's serve idiom: the recorded ask's exact body through
// fakeReq(JSON.stringify(body)) into the handler over captureJson.
function servePause(root: string, body: unknown): Promise<{ captured: Captured; data: PauseDoc }> {
  return captureJson((res) => handlePause(fakeReq(JSON.stringify(body)), res, root)) as
    Promise<{ captured: Captured; data: PauseDoc }>;
}

// A makeRepo+initProject root — the gui-operator pin's seed — fresh per test.
async function pauseRoot(): Promise<string> {
  const repo = makeRepo();
  await initProject(repo, "gui pause payload test");
  return repo;
}

test("setTeamPause's recorded asks land their pause state on disk through handlePause", async () => {
  const root = await pauseRoot();
  const asks: Array<{ path: string; body: unknown }> = [];
  const { setTeamPause } = pauseScope({
    postJson: async (path: string, body: unknown) => { asks.push({ path, body }); return {}; },
    showFlash: () => {},
  });
  // The five arms in drive order. The client's trim folds the reason's edges; the deadline
  // rides only when positive, the reason only when non-blank.
  await setTeamPause(true, 3600);
  const timedAsk = asks.shift()!;
  assert.deepEqual(timedAsk, { path: "/api/pause", body: { paused: true, forSeconds: 3600 } });
  await setTeamPause(false);
  const resumeAsk = asks.shift()!;
  assert.deepEqual(resumeAsk, { path: "/api/pause", body: { paused: false } });
  await setTeamPause(true, 0, " why ");
  const reasonAsk = asks.shift()!;
  assert.deepEqual(reasonAsk, { path: "/api/pause", body: { paused: true, reason: "why" } },
    "the client trims the reason; a standing pause carries no deadline");
  await setTeamPause(true, 0);
  const standingAsk = asks.shift()!;
  assert.deepEqual(standingAsk, { path: "/api/pause", body: { paused: true } });
  await setTeamPause(true, 3600, "  ");
  assert.deepEqual(asks.shift(), { path: "/api/pause", body: { paused: true, forSeconds: 3600 } },
    "the blank-reason arm records the timed arm's shape — already served below");
  assert.equal(asks.length, 0, "one ask per control call");

  // The four distinct recorded bodies through the very handler the live server routes to,
  // in serve order. The timed arm's until is the posted seconds ahead of the call's clock,
  // so it is pinned within the call's before/after window rather than deep-equalled.
  const before = Date.now();
  const timed = await servePause(root, timedAsk.body);
  const after = Date.now();
  assert.equal(timed.captured.status, 200);
  assert.equal(timed.data.ok, true);
  assert.equal(timed.data.paused, true);
  assert.ok(typeof timed.data.until === "number", "the timed ask serves a deadline");
  assert.ok(timed.data.until! >= before + 3_600_000 && timed.data.until! <= after + 3_600_000,
    "until is the posted seconds ahead, within the call's window");
  assert.deepEqual(Object.keys(timed.data).sort(), ["ok", "paused", "until"],
    "no reason key on a deadlineless ask");
  const timedMarker = readJson(pausedPath(root)) as Record<string, unknown>;
  assert.equal(timedMarker.until, timed.data.until, "the marker carries the served deadline");
  assert.equal("reason" in timedMarker, false, "the timed ask carries no reason");

  // The resume arm removes the marker and serves exactly the no-deadline resume document.
  const resumed = await servePause(root, resumeAsk.body);
  assert.equal(resumed.captured.status, 200);
  assert.deepEqual(resumed.data, { ok: true, paused: false });
  assert.equal(fs.existsSync(pausedPath(root)), false, "the pause marker is gone");

  // The reason arm is a fresh pause — the resume arm lifted the marker, so the standing
  // no-op cannot leave it untouched — and the served echo carries the folded reason.
  const reasonServed = await servePause(root, reasonAsk.body);
  assert.equal(reasonServed.captured.status, 200);
  assert.deepEqual(reasonServed.data, { ok: true, paused: true, reason: "why" });
  const reasonMarker = readJson(pausedPath(root)) as Record<string, unknown>;
  assert.equal(reasonMarker.reason, "why", "the marker carries the folded reason");
  assert.equal("until" in reasonMarker, false, "a standing pause carries no deadline");

  // The standing arm lands on the now-standing marker: pauseTeam's standing no-op leaves it
  // untouched (still until-less), and the ask's shape — no reason — serves the bare document.
  const standing = await servePause(root, standingAsk.body);
  assert.equal(standing.captured.status, 200);
  assert.deepEqual(standing.data, { ok: true, paused: true });
  const standingMarker = readJson(pausedPath(root)) as Record<string, unknown>;
  assert.equal("until" in standingMarker, false, "the standing no-op leaves the marker until-less");
});

test("the served pause documents answer back into the control's own flash wording", async () => {
  const root = await pauseRoot();
  // Record the four served arms' asks, serve each recorded body, and keep the served
  // documents the handler produced for them.
  const asks: Array<{ path: string; body: unknown }> = [];
  const { setTeamPause: record } = pauseScope({
    postJson: async (path: string, body: unknown) => { asks.push({ path, body }); return {}; },
    showFlash: () => {},
  });
  await record(true, 3600);
  await record(false);
  await record(true, 0, " why ");
  await record(true, 0);
  const served: PauseDoc[] = [];
  for (const ask of asks) served.push((await servePause(root, ask.body)).data);

  // Answer the served documents back into the rig's postJson, in drive order. The flash
  // wording is the control's own string literal — the served document feeds no flash field on
  // this surface — so this pins the real post-action region's string-okMsg path carrying the
  // served 200 documents through to the painted flash.
  const flashes: string[] = [];
  const queue = [...served];
  const { setTeamPause } = pauseScope({
    postJson: async () => queue.shift(),
    showFlash: (msg: string) => void flashes.push(msg),
  });
  await setTeamPause(true, 3600);
  await setTeamPause(false);
  await setTeamPause(true, 0, " why ");
  await setTeamPause(true, 0);
  assert.deepEqual(flashes, [
    "Team paused for 1h — current runs finish",
    "Team resumed",
    "Team paused — current runs finish",
    "Team paused — current runs finish",
  ]);
  assert.equal(queue.length, 0, "every drive consumed its served document");
});
