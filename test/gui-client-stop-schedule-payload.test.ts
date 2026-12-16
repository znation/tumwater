// The dashboard's payload-to-render seam for the sidebar's "Stop the team later" control —
// the schedule menu's choice click and the Cancel badge click, the ask postStopSchedule
// actually posts, fed into the very handleStopSchedule the live server routes POST
// /api/stop-schedule to (src/gui/gui-routes.ts), and the document that handler serves
// answered back into the flash the client paints. Each half is pinned in isolation
// elsewhere — the client side as stopControlHtml's output against hand-built literals (the
// stop-control test in test/gui-client.test.ts), the served side against hand-built bodies
// over serveStopSchedule (test/gui-endpoints.test.ts) — so a one-sided shape change leaves
// every suite green while the stop-later path degrades: renaming `inSeconds` in the
// menu-choice ask build or in wakeInSecondsMs's body read 400s every menu choice with
// "inSeconds or cancel is required" and the scheduled stop never gets set; renaming `cancel`
// in the client's ask or in handleStopSchedule's body.cancel read 400s the Cancel badge and
// the scheduled stop stands past its deadline with the team never stopping; renaming the
// "/api/stop-schedule" path string leaves the recorded ask and the route table disagreeing;
// renaming `message` in sendRequestResult's 200 sendJson degrades every flash to the
// fallback "Stop schedule updated" — the gui-endpoints pin deep-equals its served documents
// against their own seeds and moves with the rename. This file reddens instead. It creates
// no src change and edits no existing file.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { handleStopSchedule } from "../src/gui/gui-endpoint-commands.js";
import { orchestratorStatePath, scheduledStopPath } from "../src/paths.js";
import { scheduledStopAt } from "../src/team/team-state.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";
import { readJson } from "./helpers/json-read.js";
import { byId, clientScope, iconStub } from "./helpers/gui-client-scope.js";

interface StopControlFns {
  stopControlHtml(d: object | null): string;
  renderStopControl(d: object): void;
  openStopMenu(): void;
  postStopSchedule(body: unknown): Promise<void>;
}

/** One recorded ask: the path the blob posted and the body it posted. */
interface StopAsk {
  path: string;
  body: unknown;
}

/** The operatorScope rig of test/gui-client.test.ts, narrowed to the stop-control surface:
 * the same eight-region chain — so the real postAction runs over the injected postJson — and
 * the same injection set, with three additions the click arms reach. A document stand-in
 * whose addEventListener captures the page's click listeners (the budget-edit, pause-control
 * and stop-control regions each register one at load; the synthetic target's closest answers
 * only the stop-control selectors, so the other two no-op on null). A stopwrap slot element
 * recording the appendChild the popover builds into — the shared-operator region declares
 * openPopover itself, so no stand-in can shadow it; the slot's appendChild record is the
 * openStopMenu → openPopover("stopwrap") call's evidence. And a mutable lastStatus the arms
 * set per phase (the cancel arm adds scheduledStopAt to the same object the scope reads).
 * postJson records { path, body } and answers from `state.doc`; showFlash captures the
 * painted flash. */
function stopScope(): {
  scope: StopControlFns;
  asks: StopAsk[];
  flashes: string[];
  panels: Record<string, string>;
  stopwrapAppended: unknown[];
  state: { lastStatus: Record<string, unknown>; doc: unknown };
  clickBadge(): Promise<void>;
  clickChoice(stopin: string): Promise<void>;
} {
  const asks: StopAsk[] = [];
  const flashes: string[] = [];
  const panels: Record<string, string> = {};
  const stopwrapAppended: unknown[] = [];
  const els: Record<string, { appendChild(pop: unknown): void }> = {
    stopwrap: {
      appendChild: (pop: unknown) => {
        stopwrapAppended.push(pop);
      },
    },
  };
  const state: { lastStatus: Record<string, unknown>; doc: unknown } = {
    lastStatus: { running: true },
    doc: {},
  };
  const clickListeners: Array<(ev: { target: unknown; preventDefault(): void }) => void> = [];
  class ElementStub {}
  const scope = clientScope<StopControlFns>(
    [
      "format",
      "err-message",
      "post-action",
      "click-delegate",
      "shared-operator",
      "budget-edit",
      "pause-control",
      "stop-control"],
    ["stopControlHtml", "renderStopControl", "openStopMenu", "postStopSchedule"],
    {
      document: {
        addEventListener: (
          type: string,
          fn: (ev: { target: unknown; preventDefault(): void }) => void,
        ) => {
          if (type === "click") clickListeners.push(fn);
        },
        createElement: () => ({ setAttribute() {}, remove() {}, querySelector: () => null }),
      },
      $: byId(els),
      paintPanel: (id: string, html: string) => {
        panels[id] = html;
        return true;
      },
      lastPaint: {},
      icon: iconStub,
      postJson: async (path: string, body: unknown) => {
        asks.push({ path, body });
        return state.doc;
      },
      showFlash: (m: string) => void flashes.push(m),
      closeMenus: () => {},
      refresh: () => {},
      openMenu: null,
      lastStatus: state.lastStatus,
      Element: ElementStub,
    },
  );
  assert.ok(clickListeners.length >= 1, "the stop-control region registered its click listener");
  // Fire every captured document-level click listener at one synthetic target whose closest
  // answers only the named selector: the budget-edit and pause-control handlers no-op on
  // their own selectors' nulls, and the stop-control handler reads the answers. The trailing
  // await lets postAction's continuation — the showFlash paint — run before the caller
  // asserts (the listener wrapper itself returns before the POST resolves).
  const fire = async (answers: Record<string, unknown>) => {
    const target = new ElementStub();
    Object.assign(target, { closest: (sel: string) => answers[sel] ?? null });
    for (const fn of clickListeners) fn({ target, preventDefault: () => {} });
    await Promise.resolve();
  };
  return {
    scope,
    asks,
    flashes,
    panels,
    stopwrapAppended,
    state,
    clickBadge: () => fire({ "#stopbadge": {} }),
    clickChoice: (stopin: string) => fire({ "[data-stopin]": { dataset: { stopin } } }),
  };
}

/** A tmpdir root seeded with the live-orchestrator info the gui-endpoints seedTeam pattern
 * writes — requestScheduledStop's orchestratorAlive guard reads this pid (this process, alive
 * by definition). */
function liveRoot(): string {
  const root = tmpdir();
  writeFileDeep(orchestratorStatePath(root), JSON.stringify({ pid: process.pid }));
  return root;
}

/** The recorded body through fakeReq(JSON.stringify(body)) into the very handleStopSchedule
 * the live server routes POST /api/stop-schedule to — the serveStopSchedule idiom of
 * test/gui-endpoints.test.ts. */
function serveStopSchedule(root: string, body: unknown) {
  return captureJson((res) => handleStopSchedule(fakeReq(JSON.stringify(body)), res, root));
}

const SCHEDULED_DOC = {
  ok: true,
  message: "stop scheduled in 2h — the team finishes current work, then stops; " +
    "`tumwater stop --cancel` drops it",
};

test("the menu-choice click records the ask that schedules the stop, and the served document answers the flash", async () => {
  const root = liveRoot();
  const record = stopScope();
  // The two-hour menu choice: the synthetic target's closest("[data-stopin]") answers the
  // choice's stand-in, and the recorded ask carries the dataset's number, not its text.
  await record.clickChoice("7200");
  assert.deepEqual(record.asks, [{ path: "/api/stop-schedule", body: { inSeconds: 7200 } }]);
  assert.equal(
    record.flashes.at(-1),
    "Stop schedule updated",
    "the record rig's empty answer degrades to the fallback — the shape the join reddens",
  );

  // The ask's own body through the handler: the scheduling the client posted lands on disk.
  const before = Date.now();
  const served = await serveStopSchedule(root, record.asks[0]!.body);
  const after = Date.now();
  assert.equal(served.captured.status, 200);
  assert.deepEqual(served.data, SCHEDULED_DOC);
  const marker = readJson<{ at: number; until: number }>(scheduledStopPath(root));
  assert.deepEqual(Object.keys(marker), ["at", "until"], "the marker's own two fields");
  assert.ok(marker.at >= before && marker.at <= after, "`at` rides the call's clock");
  assert.ok(
    marker.until >= before + 7_200_000 && marker.until <= after + 7_200_000,
    "`until` is the two-hour deadline inside the call's window",
  );
  assert.equal(scheduledStopAt(root), marker.until, "the deadline read agrees with the marker");

  // The answer-back: the served document itself, not a hand-built reply, paints the flash —
  // the scheduled wording verbatim, never the fallback.
  const answer = stopScope();
  answer.state.doc = served.data;
  await answer.clickChoice("7200");
  assert.equal(answer.flashes.at(-1), SCHEDULED_DOC.message);
});

test("the Cancel badge's ask drops the marker through the handler, and its served documents answer the flashes", async () => {
  const root = liveRoot();
  const record = stopScope();
  // A stop to cancel: the choice click's ask served first, so the marker exists.
  await record.clickChoice("7200");
  const scheduled = await serveStopSchedule(root, record.asks[0]!.body);
  assert.equal(scheduled.captured.status, 200);
  const until = (readJson<{ at: number; until: number }>(scheduledStopPath(root))).until;

  // The badge click over a lastStatus carrying the served deadline: the ask is the cancel.
  record.state.lastStatus.scheduledStopAt = until;
  await record.clickBadge();
  assert.deepEqual(
    record.asks.at(-1),
    { path: "/api/stop-schedule", body: { cancel: true } },
    "the Cancel badge posts the cancel ask",
  );
  const cancelled = await serveStopSchedule(root, record.asks.at(-1)!.body);
  assert.equal(cancelled.captured.status, 200);
  assert.deepEqual(cancelled.data, { ok: true, message: "scheduled stop cancelled" });
  assert.equal(fs.existsSync(scheduledStopPath(root)), false, "the marker file is gone");
  assert.equal(scheduledStopAt(root), undefined);

  // The cancel over no marker: the second ask answers the standing "no stop scheduled".
  await record.clickBadge();
  assert.deepEqual(
    record.asks.at(-1),
    { path: "/api/stop-schedule", body: { cancel: true } },
    "the badge posts the same cancel ask over no marker",
  );
  const none = await serveStopSchedule(root, record.asks.at(-1)!.body);
  assert.equal(none.captured.status, 200);
  assert.deepEqual(none.data, { ok: true, message: "no stop scheduled" });

  // The answer-back: each served document answers its flash verbatim, off the served body.
  const answer = stopScope();
  answer.state.lastStatus.scheduledStopAt = until;
  answer.state.doc = cancelled.data;
  await answer.clickBadge();
  assert.equal(answer.flashes.at(-1), "scheduled stop cancelled");
  answer.state.doc = none.data;
  await answer.clickBadge();
  assert.equal(answer.flashes.at(-1), "no stop scheduled");
});

test("the #stopbadge click over a running team with no scheduled stop opens the menu and records no ask", async () => {
  const rig = stopScope();
  await rig.clickBadge();
  assert.equal(rig.asks.length, 0, "the menu opener posts nothing");
  assert.equal(
    rig.stopwrapAppended.length,
    1,
    "openStopMenu built its popover into the stopwrap slot — the openPopover call's evidence",
  );
});

test("stopControlHtml paints the opener, the Cancel badge, and the empty string off the fields the click handler reads", () => {
  const { scope, panels } = stopScope();
  assert.equal(scope.stopControlHtml(null), "");
  assert.equal(scope.stopControlHtml({ running: false }), "");
  const opener = scope.stopControlHtml({ running: true });
  assert.match(opener, /id='stopbadge'/);
  assert.match(opener, /Stop the team later/);
  const badge = scope.stopControlHtml({ running: true, scheduledStopAt: Date.now() + 7_200_000 });
  assert.match(badge, /id='stopbadge'/);
  assert.match(badge, /Cancel scheduled stop/);
  scope.renderStopControl({ running: true });
  assert.match(panels.stopwrap ?? "", /Stop the team later/);
});
