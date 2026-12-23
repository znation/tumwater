// The Settings view's Notify row "Send test" button, joined end to end: the testNotify arm's
// recorded ask is fed into the very handleNotifyTest the live server routes
// "POST /api/notify-test" to (src/gui/gui-routes.ts imports it from
// src/gui/gui-endpoint-commands.ts, the re-export of src/gui/gui-config-commands.ts), over
// three seeded initializedRepo roots — no hook set, a passing hook, a failing hook — and each
// served document is answered back into the rig's postJson stand-in so the painted flash reads
// the served sentence. The two halves are each pinned in isolation elsewhere — the client arm
// against hand-built postJson replies (test/gui-client-settings.test.ts's testNotify test) and
// the handler over real roots running real shell hooks (test/gui-endpoints.test.ts's
// handleNotifyTest test) — and the static contract (test/gui-routes-contract.test.ts) ties the
// quoted "/api/notify-test" literal to the route table's key, but nothing fired the client's
// recorded ask into the handler the route table names, or answered the served document back
// into the rig. A verdict-field rename in handleNotifyTest's sendJson (passed/message), a path
// rename the static contract's literal extraction misses, or a dropped action line would ship
// green while the button deadens or paints "undefined" where the served sentence belongs. This
// file reddens instead. It creates no src change and edits no existing test file.

import test from "node:test";
import assert from "node:assert/strict";
import { handleNotifyTest } from "../src/gui/gui-endpoint-commands.js";
import { buildGuiRoutes } from "../src/gui/gui-routes.js";
import { setConfigKey } from "../src/config/config-write.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { initializedRepo } from "./fixtures/repo-fixtures.js";
import {
  SETTINGS_REGIONS,
  clientScope,
  settingsStands,
  type RecordedAsk,
} from "./helpers/gui-client-scope.js";

// The served sentences, hand-written from the renderer's contract — handleNotifyTest's
// 409 wording, and testNotifyHook's exit-0 and exit-N outcome lines (notifyExitGloss adds
// nothing at code 3) — never copied from the code's output.
const NOT_CONFIGURED = "notify is not configured (set `notify` in tumwater.json)";
const HOOK_EXIT_0 = "notify hook exited 0";
const HOOK_EXIT_3 = "notify hook exited with code 3";
// The arm's opening action line, as served.
const ACTION_LINE = "Sending a test notification…";

interface NotifyRig {
  testNotify(): Promise<void>;
  asks: RecordedAsk[];
  flashes: string[];
  gets: string[];
}

// The settings-view rig of test/gui-client-settings.test.ts, narrowed to the Notify row's arm:
// the same SETTINGS_REGIONS chain over clientScope with settingsStands, asking for testNotify
// alone. postJson records { path, body } and answers through `answer`; showFlash captures the
// painted flash; getJson records too, so a GET riding the arm (there is none — the arm does not
// refetch) reddens the recording phase.
function notifyRig(answer: (ask: RecordedAsk) => unknown): NotifyRig {
  const asks: RecordedAsk[] = [];
  const flashes: string[] = [];
  const gets: string[] = [];
  const { testNotify } = clientScope<{ testNotify(): Promise<void> }>(
    SETTINGS_REGIONS,
    ["testNotify"],
    {
      ...settingsStands,
      getJson: async (path: string) => {
        gets.push(path);
        return { entries: [] };
      },
      postJson: async (path: string, body: unknown) => {
        const ask: RecordedAsk = { path, body };
        asks.push(ask);
        return answer(ask);
      },
      showFlash: (message: string) => {
        flashes.push(message);
      },
    },
  );
  return { testNotify, asks, flashes, gets };
}

// Phase 1 — the recording fire: testNotify itself, once (the arm has no confirm slot). The
// answer is a placeholder; this phase pins the recorded ask, not the flash.
const record = notifyRig(() => ({}));
await record.testNotify();

// Phase 2 — the recorded body into the very handler the route table names, over three seeded
// roots: one with no `notify` key (testNotifyHook answers not_configured — no hook is ever
// spawned), one with notify "exit 0", one with notify "exit 3". Both hooks are shell builtins —
// no file, no network, no model — and exit long before NOTIFY_TEST_TIMEOUT_MS.
const noHookRoot = await initializedRepo();
const passingRoot = await initializedRepo();
assert.ok(setConfigKey(passingRoot, "notify", "exit 0").ok);
const failingRoot = await initializedRepo();
assert.ok(setConfigKey(failingRoot, "notify", "exit 3").ok);

const recordedBody = record.asks[0]!.body;
const none = await captureJson((res) =>
  handleNotifyTest(fakeReq(JSON.stringify(recordedBody)), res, noHookRoot),
);
const okRun = await captureJson((res) =>
  handleNotifyTest(fakeReq(JSON.stringify(recordedBody)), res, passingRoot),
);
const badRun = await captureJson((res) =>
  handleNotifyTest(fakeReq(JSON.stringify(recordedBody)), res, failingRoot),
);

// Phase 3 — the served documents answered back into the rig: the two 200 documents directly;
// the 409's body thrown as an Error carrying its `error` sentence (the rig seam reproducing the
// client's non-2xx throw, whose wrapper wording is out of scope), so flashError reads it.
const passRig = notifyRig(() => okRun.data);
await passRig.testNotify();
const badRig = notifyRig(() => badRun.data);
await badRig.testNotify();
const errRig = notifyRig(() => {
  throw new Error((none.data as { error: string }).error);
});
await errRig.testNotify();

test("the Send test arm records exactly the ask the route table names", () => {
  assert.deepEqual(record.asks, [{ path: "/api/notify-test", body: {} }]);
  assert.deepEqual(record.gets, [], "no GET rides the arm — the arm does not refetch");
  // The route table's lookup key under the POST method the postJson call shape uses: the
  // recorded path resolves to a key of the very table startGui dispatches on, and the handler
  // this file ran is the one that key names — gui-routes.ts and this file both import
  // handleNotifyTest from gui-endpoint-commands.js.
  const routes = buildGuiRoutes(noHookRoot, null);
  const key = "POST " + record.asks[0]!.path;
  assert.ok(Object.hasOwn(routes, key), `the route table holds no "${key}" key`);
});

test("the real handler answers the recorded ask over each seeded root", () => {
  assert.equal(none.captured.status, 409, "the no-hook root serves 409");
  assert.deepEqual(none.data, { error: NOT_CONFIGURED });
  assert.equal(okRun.captured.status, 200, "the passing-hook root serves 200");
  assert.deepEqual(okRun.data, { ok: true, passed: true, message: HOOK_EXIT_0 });
  assert.equal(badRun.captured.status, 200, "the failing-hook root serves 200");
  assert.deepEqual(badRun.data, { ok: true, passed: false, message: HOOK_EXIT_3 });
});

test("the served documents answer back into the rig and the painted flash reads them", async () => {
  assert.deepEqual(passRig.flashes, [ACTION_LINE, HOOK_EXIT_0]);
  assert.deepEqual(badRig.flashes, [ACTION_LINE, "error: " + HOOK_EXIT_3]);
  assert.deepEqual(errRig.flashes, [ACTION_LINE, "error: " + NOT_CONFIGURED]);
});
