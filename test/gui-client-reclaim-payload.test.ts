// The dashboard's payload-to-render seam for the disk row's `Reclaim` act — the run-act
// region's act === "reclaim" branch's postAction("/api/reclaim", {}, …) — the ask that
// branch actually posts, fed into the very handleReclaim the live server routes
// POST /api/reclaim to (src/gui/gui-routes.ts), and the document that handler serves
// answered back into the flash the client paints. Each half is pinned in isolation
// elsewhere — the button's rendering (the data-act='reclaim' row of
// test/gui-client-payload.test.ts's disk-row pin) and the served side against hand-built
// bodies (test/gui-endpoints.test.ts's three handleReclaim pins, which deep-equal or
// regex-match the served document against their own seeds) — so a one-sided shape change
// leaves every suite green while the Reclaim path degrades: renaming "/api/reclaim" in the
// run-act branch's postAction call leaves the recorded ask and the route table disagreeing,
// and no test drives the act with a recorded ask; renaming or rewording `message` in
// runManualReclaimOutcome's two arms degrades the flash with every suite green — the served
// pins read the served document's own fields and move with the rename, and no pin reads the
// button's flash off the client's own ask. This file reddens instead. It edits no existing
// file and changes no src behavior.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { handleReclaim } from "../src/gui/gui-endpoint-commands.js";
import { orchestratorStatePath, reclaimRequestPath } from "../src/paths.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { readJson } from "./helpers/json-read.js";
import { clientScope } from "./helpers/gui-client-scope.js";

/** One recorded ask: the path the branch posted and the body it posted. */
interface ReclaimAsk {
  path: string;
  body: unknown;
}

interface ReclaimRig {
  asks: ReclaimAsk[];
  flashes: string[];
  state: { doc: unknown };
  act(): void;
}

/** The disk-row rig: clientScope over the run-act region handing back runAct — the rig
 * pattern of test/gui-client-boot.test.ts's model-check pin — with the posts-recording
 * postAction stand-in: it records { path, body } and answers the mutable `state.doc` through
 * the branch's own done callback, recording the callback's return as the painted flash
 * (postAction toasts okMsg(d), and the reclaim branch's okMsg is the real
 * (d) => serverMessage(d) ?? "Reclaim requested" closure). The record pass answers {} — the
 * fallback wording — until an answer-back rig is served the real document. */
function reclaimScope(): ReclaimRig {
  const asks: ReclaimAsk[] = [];
  const flashes: string[] = [];
  const state: { doc: unknown } = { doc: {} };
  const scope = clientScope<{ runAct(a: string, b: string): void }>(
    ["run-act"], ["runAct"],
    {
      postAction: (path: string, body: unknown, done: (d: unknown) => string) => {
        asks.push({ path, body });
        flashes.push(done(state.doc));
      },
    },
  );
  return { asks, flashes, state, act: () => scope.runAct("reclaim", "") };
}

/** Seed an orchestrator info file whose pid is this test process (alive, by definition) — the
 * seedTeam pattern of test/gui-endpoints.test.ts's "handleReclaim with a live team drops the
 * reclaim marker" pin, minus the build field handleReclaim never consults. */
function seedTeam(root: string): void {
  writeFileDeep(orchestratorStatePath(root), JSON.stringify({ pid: process.pid }));
}

/** The serve idiom of test/gui-endpoints.test.ts's handleReclaim pins: the recorded ask's body
 * through fakeReq(JSON.stringify(body)) into the very handler the route table names. */
function serveReclaim(root: string, body: unknown) {
  return captureJson((res) => handleReclaim(fakeReq(JSON.stringify(body)), res, root));
}

const messageOf = (data: unknown): string => (data as { message: string }).message;

test("the disk row's recorded ask drives handleReclaim over a live team, dropping the marker within the call's clock", async () => {
  const root = makeRepo();
  seedTeam(root);
  const rig = reclaimScope();
  rig.act();
  assert.deepEqual(rig.asks, [{ path: "/api/reclaim", body: {} }], "the branch's own ask");
  const before = Date.now();
  const served = await serveReclaim(root, rig.asks[0]!.body);
  const after = Date.now();
  assert.equal(served.captured.status, 200);
  assert.deepEqual(served.data, {
    ok: true,
    message: "reclaim requested — the running team reclaims idle worktrees within ~2s",
  });
  const marker = readJson<{ at: number }>(reclaimRequestPath(root));
  assert.deepEqual(Object.keys(marker), ["at"], "the reclaim request's own field");
  assert.ok(marker.at >= before && marker.at <= after, "`at` rides the call's clock");
});

test("the same recorded ask over a bare root serves nothing to reclaim and writes no marker", async () => {
  const root = makeRepo();
  const rig = reclaimScope();
  rig.act();
  assert.deepEqual(rig.asks, [{ path: "/api/reclaim", body: {} }], "the branch's own ask");
  const served = await serveReclaim(root, rig.asks[0]!.body);
  assert.equal(served.captured.status, 200);
  assert.deepEqual(served.data, { ok: true, message: "nothing to reclaim" });
  assert.equal(fs.existsSync(reclaimRequestPath(root)), false, "the not-live arm writes no marker");
});

test("the rig's flashes read the served documents verbatim — the bare fallback never the flash", async () => {
  // The live arm: record the ask, serve it over a seeded root, then answer the served
  // document itself back into a second rig — the flash is the document's own message, never a
  // hand-built literal and never the bare fallback.
  const liveRoot = makeRepo();
  seedTeam(liveRoot);
  const liveRecord = reclaimScope();
  liveRecord.act();
  const liveDoc = await serveReclaim(liveRoot, liveRecord.asks[0]!.body);
  assert.equal(liveDoc.captured.status, 200);
  const liveAnswer = reclaimScope();
  liveAnswer.state.doc = liveDoc.data;
  liveAnswer.act();
  assert.deepEqual(liveAnswer.asks, [{ path: "/api/reclaim", body: {} }]);
  assert.deepEqual(liveAnswer.flashes, [messageOf(liveDoc.data)], "the live message verbatim");
  assert.ok(!liveAnswer.flashes.includes("Reclaim requested"), "the bare fallback never the flash");

  // The not-live arm: the same two passes over a bare root with no worktree to reclaim.
  const bareRoot = makeRepo();
  const bareRecord = reclaimScope();
  bareRecord.act();
  const bareDoc = await serveReclaim(bareRoot, bareRecord.asks[0]!.body);
  assert.equal(bareDoc.captured.status, 200);
  const bareAnswer = reclaimScope();
  bareAnswer.state.doc = bareDoc.data;
  bareAnswer.act();
  assert.deepEqual(bareAnswer.asks, [{ path: "/api/reclaim", body: {} }]);
  assert.deepEqual(bareAnswer.flashes, [messageOf(bareDoc.data)], "the not-live message verbatim");
  assert.ok(!bareAnswer.flashes.includes("Reclaim requested"), "the bare fallback never the flash");
});
