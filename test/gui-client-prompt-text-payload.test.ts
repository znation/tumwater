// The GUI payload-seam family's prompt-editor member: the documents handlePromptText serves
// (the edit body and the gone shape) and the status document GET /api/status sends join the
// Backlog card's Inbox tab through the full GUI_CLIENT_BACKLOG_JS blob — the catch test's
// new-Function rig of test/gui-client-team.test.ts extended with the format, labels and
// view-model regions renderBacklog's queued rows reach into. test/gui-endpoints.test.ts pins
// the served side self-referentially and test/gui-client-team.test.ts pins the client against
// a direct beginQueuedEdit call and a source regex over the URL prefix; this file joins the
// halves, so a field renamed on either side — the served `text` or the gone `status`, the
// click tail's URL string or query order — reddens it instead of the live card's prompt
// editor degrading silently. Every assertion reads a value the seed wrote or a served
// document carries, never one recomputed through readQueuedPromptBody.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { handlePromptText } from "../src/gui/gui-endpoints.js";
import { statusPayload } from "../src/ui/status-payload.js";
import { initProject } from "../src/init/init.js";
import { roleInboxDir } from "../src/paths.js";
import { GUI_CLIENT_BACKLOG_JS } from "../src/ui/gui/gui-client-backlog.js";
import { clientRegion, ESC_LINE, iconStub, noopStore } from "./helpers/gui-client-scope.js";
import { captureJson } from "./fakes/fake-res.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { sleep } from "./helpers/wait.js";

/** The one queued body the seed writes: plain text with no not-before marker and no image
 * reference lines, so the served `text` is the seed's own content and the textarea's content
 * equals it with no escape to recompute — the seedPromptFile shape of gui-endpoints.test.ts. */
const BODY = "the queued seam body travels intact";

/** One roleInboxPrompts row of the served status document — collectInboxes's shape. */
interface QueuedRow {
  file: string;
  preview: string;
  queuedAtMs: number | null;
  notBeforeMs: number | null;
  chars: number;
}

interface StatusDoc {
  roleInboxPrompts: Record<string, QueuedRow[]>;
}

/** The served edit document's contract: a 200 over a present file carries the editable body. */
interface PromptTextDoc {
  ok: true;
  text: string;
}

/** The seeded repo and both served documents the seam joins. */
async function servedDocs(): Promise<{ root: string; status: StatusDoc; textDoc: PromptTextDoc }> {
  const root = makeRepo();
  await initProject(root, "gui client prompt text payload");
  const dir = roleInboxDir(root, "qa");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "q.md"), BODY);
  // The status document GET /api/status sends — its statusPayload half; the route spreads it
  // beside serverBuildSha, which the backlog card never reads. The qa role's queue file rides
  // roleInboxPrompts.qa; the director's inbox stays empty (initProject queues nothing).
  const status = (await statusPayload(root, Date.now(), null)) as unknown as StatusDoc;
  const edit = await captureJson(
    (res) => handlePromptText(new URLSearchParams("?role=qa&file=q.md"), res, root),
  );
  assert.equal(edit.captured.status, 200, "the edit ask must serve 200");
  return { root, status, textDoc: edit.data as PromptTextDoc };
}

interface Rig {
  renderBacklog(d: unknown): void;
  clickEdit(dataset: { role: string; file: string }): Promise<void>;
  asks: string[];
  flashes: string[];
  state: { refreshes: number };
  panels: Record<string, string>;
}

/** The full-blob rig of test/gui-client-team.test.ts's "the queued row's Edit fetch catch
 * flashes a non-Error throw's text, never undefined" test, extended with the format, labels
 * and view-model regions renderBacklog's queued rows reach into: the click registrations sit
 * past the marked backlog region's end, so clientScope's extract never sees them and the
 * whole GUI_CLIENT_BACKLOG_JS blob runs in one function scope. getJson records every ask and
 * answers it from `documents` (the served documents keyed by the exact URL), unmatched asks
 * answering {}; the rest is the backlogScope injection set — paintPanel recorder, iconStub,
 * openEntryKey () => null, noopStore, and the $ stub that captures the blob's "backlog" click
 * registration and accepts its grep/role/ready/held control bindings — plus the showFlash and
 * refresh recorders the edit arms reach. */
function backlogRig(documents: Record<string, unknown>): Rig {
  const asks: string[] = [];
  const flashes: string[] = [];
  const state = { refreshes: 0 };
  const panels: Record<string, string> = {};
  const els: Record<string, { addEventListener: (type: string, fn: (ev: unknown) => void) => void }> = {};
  const captured: { fn?: (ev: unknown) => Promise<void> } = {};
  class ElementStub {}
  const $ = (id: string) =>
    (els[id] ||= {
      addEventListener: (_type: string, fn: (ev: unknown) => void) => {
        if (id === "backlog") captured.fn = fn as (ev: unknown) => Promise<void>;
      },
    });
  const getJson = async (url: string): Promise<unknown> => {
    asks.push(url);
    return documents[url] ?? {};
  };
  const code = [
    ESC_LINE,
    clientRegion("click-delegate"),
    clientRegion("err-message"),
    clientRegion("format"),
    clientRegion("labels"),
    clientRegion("view-model"),
    GUI_CLIENT_BACKLOG_JS,
    "return { renderBacklog };",
  ].join("\n");
  const run = new Function(
    "$", "Element", "recall", "getJson", "showFlash", "refresh",
    "paintPanel", "icon", "openEntryKey", "store", "lastStatus",
    code,
  ) as (...args: unknown[]) => { renderBacklog: (d: unknown) => void };
  const scope = run(
    $,
    ElementStub,
    // recall("backlog") === "queued" is the remembered Inbox tab the page restores on load;
    // the other remembered keys stay unset, as a fresh visit leaves them.
    (key: string) => (key === "backlog" ? "queued" : null),
    getJson,
    (message: string) => { flashes.push(message); },
    () => { state.refreshes += 1; },
    (id: string, html: string) => { panels[id] = html; },
    iconStub,
    () => null,
    noopStore,
    undefined,
  );
  assert.ok(captured.fn, "the backlog panel registered its click listener");
  return {
    renderBacklog: scope.renderBacklog,
    asks,
    flashes,
    state,
    panels,
    clickEdit: async (dataset: { role: string; file: string }) => {
      // The catch test's synthetic target: closest answers the Edit button's selector with
      // the row's dataset, and the registered listener runs for real over it.
      const target = new ElementStub();
      Object.assign(target, {
        closest: (sel: string) =>
          sel === "button.rowaction[data-action='promptedit']" ? { dataset } : null,
      });
      await captured.fn?.({ target });
    },
  };
}

/** The drawer-text flush: let the blob's fire-and-forget async loads settle. */
const flush = async () => {
  await sleep(0);
  await sleep(0);
};

test("the served status row paints under its served preview, and the Edit click opens the served text in #queuedit", async () => {
  const { status, textDoc } = await servedDocs();
  assert.equal(textDoc.ok, true);
  assert.equal(textDoc.text, BODY, "the served edit body is the seed's own content");
  const row = status.roleInboxPrompts.qa?.find((r) => r.file === "q.md");
  assert.ok(row, "the served status document carries the qa row");
  const rig = backlogRig({ "/api/prompt-text?role=qa&file=q.md": textDoc });
  rig.renderBacklog(status);
  const painted = rig.panels["backlog"] ?? "";
  // The pre-click paint keeps the served row: its title is the served preview, and its Edit
  // button addresses the served queue file and role.
  assert.ok(
    painted.includes("<span class='li-title'>" + row.preview + "</span>"),
    "the row's title is the served preview",
  );
  assert.match(painted, /data-action='promptedit' data-file='q\.md' data-role='qa'/);
  await rig.clickEdit({ role: "qa", file: "q.md" });
  await flush();
  // The stand-in recorded the exact ask the handler's query builds, and the answered document
  // opened the in-place editor over the served text, Save and Cancel addressed to the same.
  assert.deepEqual(rig.asks, ["/api/prompt-text?role=qa&file=q.md"]);
  const edited = rig.panels["backlog"] ?? "";
  assert.ok(
    edited.includes("<textarea id='queuedit' class='queuedit'>" + textDoc.text + "</textarea>"),
    "the textarea carries the served text",
  );
  assert.match(edited, /data-action='prompteditsave' data-file='q\.md' data-role='qa'/);
  assert.match(edited, /data-action='prompteditcancel' data-file='q\.md' data-role='qa'/);
});

test("the served gone document paints no textarea and flashes the already-took-it line beside one refresh", async () => {
  const { root, status } = await servedDocs();
  // The real handler's gone document over a missing file of the same repo — the shape the
  // click's vanished-file arm reads, not a hand-built object.
  const gone = await captureJson(
    (res) => handlePromptText(new URLSearchParams("?role=qa&file=missing.md"), res, root),
  );
  assert.equal(gone.captured.status, 200);
  assert.deepEqual(gone.data, { ok: true, status: "gone" });
  const rig = backlogRig({ "/api/prompt-text?role=qa&file=q.md": gone.data });
  rig.renderBacklog(status);
  await rig.clickEdit({ role: "qa", file: "q.md" });
  await flush();
  // The gone arm repaints nothing: no editor opens, the flash names the taken prompt, and the
  // one refresh() call re-polls the queue.
  assert.doesNotMatch(rig.panels["backlog"] ?? "", /id='queuedit'/);
  const flash = rig.flashes.at(-1) ?? "";
  assert.match(flash, /No longer in the inbox/);
  assert.match(flash, /already took it/);
  assert.equal(rig.state.refreshes, 1);
});
