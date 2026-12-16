// The dashboard's payload-to-render seam for the failed-model-check banner's `Re-check now`
// button — the run-act region's `act === "model-check"` branch's ask, fed into the very
// handleModelCheck the live server routes POST /api/model-check to (src/gui/gui-routes.ts),
// and the document that handler serves answered back into the flash the client paints. Each
// half is pinned in isolation elsewhere — the client side against a hand-built reply literal
// (test/gui-client-boot.test.ts's "model-check posts one re-check request…" pin), the served
// side against its own seed over a live server (test/gui-operator.test.ts's "POST
// /api/model-check writes the marker for a live team…" pin) — so a one-sided shape change
// leaves every suite green while the Re-check now path silently degrades: renaming
// "/api/model-check" in the run-act branch's postAction call leaves the recorded ask and the
// route table disagreeing, and renaming or rewording `message` in handleModelCheck's serve
// path degrades the flash to the client's bare "model check requested" fallback — the client
// pin answering a hand-built literal that moves with the rename and the live pin reading the
// served document's own fields. This file reddens instead. It creates no src change and edits
// no existing file.

import test from "node:test";
import assert from "node:assert/strict";
import { handleModelCheck } from "../src/gui/gui-endpoint-commands.js";
import { modelCheckRequestPath } from "../src/paths.js";
import { initProject } from "../src/init/init.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { writeOrchestratorMarker } from "./fixtures/log-fixtures.js";
import { readJson } from "./helpers/json-read.js";
import { clientScope } from "./helpers/gui-client-scope.js";

/** One recorded ask: the path the region posted and the body it posted. */
interface ModelCheckAsk {
  path: string;
  body: unknown;
}

interface RunActScopeFns {
  runAct(act: string, arg: string): void;
}

/** The run-act rig of test/gui-client-boot.test.ts's model-check pin: the same single region
 * and the same showFlash/postAction injection set. The postAction stand-in records { path,
 * body } and paints done(doc) — `doc` defaults to {} (the rig's ask-only arm, whose flash is
// the client's bare fallback) and the answer-back arm passes the served document itself, so
 * the painted flash reads the served document's own fields rather than a hand-built reply. */
function modelCheckScope(doc: unknown = {}): {
  asks: ModelCheckAsk[];
  flashes: string[];
  scope: RunActScopeFns;
} {
  const asks: ModelCheckAsk[] = [];
  const flashes: string[] = [];
  const scope = clientScope<RunActScopeFns>(["run-act"], ["runAct"], {
    showFlash: (m: string) => flashes.push(m),
    postAction: (path: string, body: unknown, done: (d: unknown) => string) => {
      asks.push({ path, body });
      flashes.push(done(doc));
    },
  });
  return { asks, flashes, scope };
}

/** The recorded body through fakeReq(JSON.stringify(body)) into the very handleModelCheck the
 * route table names (src/gui/gui-routes.ts's "POST /api/model-check"), over captureJson. */
function serveModelCheck(root: string, body: unknown) {
  return captureJson((res) => handleModelCheck(fakeReq(JSON.stringify(body)), res, root));
}

test("the Re-check now act's ask drops the one-shot marker through handleModelCheck, and its served message paints the flash", async () => {
  const root = makeRepo();
  await initProject(root, "model-check payload test");
  // Record this test process as the running orchestrator (it is alive): requestModelCheck's
  // markerApplyNote liveness gate reads the marker's pid, so the serve writes the marker
  // instead of the 409 (the roles list is inert for this handler).
  writeOrchestratorMarker(root, []);

  // The client half: the run-act region's model-check branch posts exactly one ask — the
  // path and the empty body — and the record arm's flash is the bare fallback (its done
  // answers {}, so serverMessage finds no message); only the answer-back arm's flash matters.
  const record = modelCheckScope();
  record.scope.runAct("model-check", "");
  assert.deepEqual(record.asks, [{ path: "/api/model-check", body: {} }]);

  // The served half: the recorded ask's exact body into the handler the route names. The
  // Date.now() values bracket the serve call so the marker's `at` is provably this call's
  // write — requestModelCheck stamps Date.now() inside the handler.
  const before = Date.now();
  const served = await serveModelCheck(root, record.asks[0]!.body);
  const after = Date.now();
  assert.equal(served.captured.status, 200);
  assert.deepEqual(served.data, {
    ok: true,
    message: "model check requested — the running team probes every failed pair within ~2s",
  });
  const marker = readJson<{ at: number }>(modelCheckRequestPath(root));
  assert.deepEqual(Object.keys(marker), ["at"], "the one-shot marker's own single field");
  assert.ok(marker.at >= before && marker.at <= after, "`at` rides the serve call's clock");

  // The render half: the served document itself — not a hand-built reply — answers back into
  // a second rig, and the painted flash reads the served message verbatim.
  const answer = modelCheckScope(served.data);
  answer.scope.runAct("model-check", "");
  assert.deepEqual(answer.asks, [{ path: "/api/model-check", body: {} }]);
  assert.deepEqual(
    answer.flashes,
    ["model check requested — the running team probes every failed pair within ~2s"],
    "the served message verbatim",
  );
  assert.notEqual(
    answer.flashes[0],
    "model check requested",
    "the client's bare fallback is never the flash",
  );
});
