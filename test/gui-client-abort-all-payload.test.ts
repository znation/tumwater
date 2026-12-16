// The dashboard's payload-to-render seam for the Roles card header's Abort all button — the
// two-click ask rowAction("abort-all", "all") posts — fed into the very handleAbortAll the
// live server routes POST /api/abort-all to (src/gui/gui-routes.ts), and the document that
// handler serves answered back into the flash the client paints. Each half is pinned in
// isolation elsewhere — the client side against a hand-built reply literal
// (test/gui-client.test.ts's "the Roles card's Abort all button renders, arms on the first
// click, and posts /api/abort-all on the second" pin, whose "4 roles" count no handler
// computes), the served side over a live server (test/gui.test.ts's "gui /api/abort-all
// writes one marker per enabled runner and 409s without a live team" pin) — so a one-sided
// shape change leaves every suite green while the Abort all path degrades: renaming
// "/api/abort-all" in rowAction's postAction call leaves the recorded ask and the route
// table disagreeing; renaming `message` in requestAbortAll's 200 sentence or the client's
// fallback degrades the flash — the served pins deep-equal or regex-match the served
// document's own fields and move with the rename, and no pin reads the button's flash off
// the client's own ask. This file reddens instead. It creates no src change and edits no
// existing file.

import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { handleAbortAll } from "../src/gui/gui-endpoint-commands.js";
import { abortRequestPath } from "../src/paths.js";
import { loadConfig } from "../src/config/config.js";
import { runnerIds } from "../src/roles/runner-ids.js";
import { initProject } from "../src/init/init.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { writeOrchestratorMarker } from "./fixtures/log-fixtures.js";
import { readJson } from "./helpers/json-read.js";
import { clientScope } from "./helpers/gui-client-scope.js";

/** One recorded ask: the path the blob posted and the body it posted. */
interface AbortAsk {
  path: string;
  body: unknown;
}

interface RowScopeFns {
  rowAction(action: string, role: string, forSeconds?: number): Promise<void>;
}

/** The row-actions rig of test/gui-client-wake-payload.test.ts's rowScope: the same
 * four-region chain and injection set, rowAction exported, and the same record-and-answer
 * postJson (recording { path, body } and answering from the `state.doc` the test sets per
 * arm — {} until an answer-back rig is served the real document) and flash recorder. The
 * button's own wiring (the header-inserting IIFE, outside every marked region) calls
 * rowAction("abort-all", "all") once per click; this rig drives that function directly. */
function rowScope(): {
  scope: RowScopeFns;
  asks: AbortAsk[];
  flashes: string[];
  state: { doc: unknown };
} {
  const asks: AbortAsk[] = [];
  const flashes: string[] = [];
  const state: { doc: unknown } = { doc: {} };
  const scope = clientScope<RowScopeFns>(
    ["format", "err-message", "post-action", "row-actions"],
    ["rowAction"],
    {
      closeMenus: () => {},
      postJson: async (path: string, body: unknown) => {
        asks.push({ path, body });
        return state.doc;
      },
      showFlash: (m: string) => void flashes.push(m),
      refresh: () => {},
      rerender: () => {},
      setTarget: () => {},
      focusComposer: () => {},
      setTimeout: () => 0,
    },
  );
  return { scope, asks, flashes, state };
}

/** A makeRepo + initProject root seeded with the orchestrator marker — the fixture's default
 * pid is the test process's own, alive under requestAbortAll's orchestratorAlive liveness
 * gate. The seeded config is the bare defaults (the template repo ships no
 * tumwater.example.json), so selfcheck and feedback are the two disabled roles this entry
 * asserts carry no marker. */
async function abortRoot(): Promise<string> {
  const root = makeRepo();
  await initProject(root, "abort all payload test");
  writeOrchestratorMarker(root, []);
  return root;
}

/** The recorded body through fakeReq(JSON.stringify(body)) into the very handleAbortAll the
 * live server routes POST /api/abort-all to. */
function serveAbortAll(root: string, body: unknown) {
  return captureJson((res) => handleAbortAll(fakeReq(JSON.stringify(body)), res, root));
}

const messageOf = (data: unknown): string => (data as { message: string }).message;

/** Drive the button's two-click contract over a rig: the first click arms and posts nothing,
 * the second fires the one recorded ask. */
async function twoClicks(rig: { scope: RowScopeFns; asks: AbortAsk[] }): Promise<void> {
  await rig.scope.rowAction("abort-all", "all");
  assert.deepEqual(rig.asks, [], "the first click only arms — it posts nothing");
  await rig.scope.rowAction("abort-all", "all");
  assert.deepEqual(rig.asks, [{ path: "/api/abort-all", body: {} }], "the second click fires");
}

test("the Abort all button's two-click ask drives handleAbortAll, dropping one marker per enabled runner", async () => {
  const root = await abortRoot();
  const ids = runnerIds(loadConfig(root));
  assert.ok(ids.length > 1, "the defaults enable more than one runner, so the count is plural");
  assert.ok(!ids.includes("selfcheck") && !ids.includes("feedback"), "the two opt-in roles stay disabled");

  const rig = rowScope();
  await twoClicks(rig);
  const before = Date.now();
  const served = await serveAbortAll(root, rig.asks.at(-1)!.body);
  const after = Date.now();

  assert.equal(served.captured.status, 200);
  assert.deepEqual(served.data, {
    ok: true,
    message:
      `abort requested for ${ids.length} roles — the running team applies each within ~2s`,
  }, "the served sentence, derived from the seed's own enabled-id list");

  // One marker per enabled runner id, each carrying an `at` riding the serve call's clock —
  // and no marker beyond them: the directory's abort-*.json set is exactly the ids.
  for (const id of ids) {
    const marker = readJson<{ at: number }>(abortRequestPath(root, id));
    assert.deepEqual(Object.keys(marker), ["at"], `${id}'s marker's own field`);
    assert.ok(
      marker.at >= before && marker.at <= after,
      `${id}'s marker's \`at\` rides the serve call's clock`,
    );
  }
  const dir = path.dirname(abortRequestPath(root, ids[0]!));
  const dropped = fs.readdirSync(dir).filter((f) => /^abort-.*\.json$/.test(f));
  assert.deepEqual(
    dropped.sort(),
    ids.map((id) => path.basename(abortRequestPath(root, id))).sort(),
    "the markers on disk are exactly the enabled ids' — none at the disabled roles' paths",
  );
  assert.ok(
    !fs.existsSync(abortRequestPath(root, "selfcheck")) &&
      !fs.existsSync(abortRequestPath(root, "feedback")),
    "no marker at either default-disabled role's path",
  );
});

test("the abort-all rig's flash reads the served document verbatim — never the bare fallback", async () => {
  const root = await abortRoot();
  const record = rowScope();
  await twoClicks(record);
  const served = await serveAbortAll(root, record.asks.at(-1)!.body);
  assert.equal(served.captured.status, 200);

  // The answer-back: the served document itself, not a hand-built reply, paints the flash.
  const answer = rowScope();
  answer.state.doc = served.data;
  await twoClicks(answer);
  assert.equal(
    answer.flashes.at(-1),
    messageOf(served.data),
    "the served message verbatim — the served document's own, not a literal",
  );
  assert.ok(
    !answer.flashes.includes("abort requested for every running role"),
    "the bare fallback never appears once the server answers",
  );
});
