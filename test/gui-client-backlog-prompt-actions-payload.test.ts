// The Backlog card's Inbox tab's four queued-prompt POST arms joined end to end: the ask each
// arm actually records — promptbottom, prompttop, promptcancel and the open editor's
// prompteditsave — is fed through fakeReq into the very handler the route table names
// (handlePromptBottom / handlePromptTop / handlePromptCancel / handlePromptEdit, routed from
// src/gui/gui-routes.ts), over seeded roots, and each served document is answered back into the
// rig's postJson stand-in so the real postAction paints the served flash sentence and the Save
// arm's editor closes over the served document. Each half is pinned in isolation elsewhere — the
// arms against hand-built served documents
// (test/gui-client-backlog-prompt-arms.test.ts) and the handlers over self-referential seeds
// (test/gui-endpoints.test.ts, test/gui-server-api.test.ts) — but no test feeds a recorded ask
// into the handler or answers the served document back into the rig: a path rename on one side, a
// status / preview / newText field rename in the handlers' replies, or a dropped flash branch
// ships green while the Inbox row controls deaden or paint "undefined" where the served sentence
// belongs. This file reddens instead. It creates one new test file: no src, no existing test, no
// docs.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type http from "node:http";
import {
  handlePromptBottom, handlePromptTop, handlePromptCancel, handlePromptEdit,
} from "../src/gui/gui-endpoint-commands.js";
import { buildGuiRoutes } from "../src/gui/gui-routes.js";
import { roleInboxDir } from "../src/paths.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { initializedRepo } from "./fixtures/repo-fixtures.js";
import { GUI_CLIENT_BACKLOG_JS } from "../src/ui/gui/gui-client-backlog.js";
import {
  clientRegion, ESC_LINE, iconStub, noopStore, type RecordedAsk,
} from "./helpers/gui-client-scope.js";

// The four fired arms' selectors, spelled exactly as the listener's clickClosest calls them.
const SEL_BOTTOM = "button.rowaction[data-action='promptbottom']";
const SEL_TOP = "button.rowaction[data-action='prompttop']";
const SEL_CANCEL = "button.rowaction[data-action='promptcancel']";
const SEL_SAVE = "button.rowaction[data-action='prompteditsave']";

// The served sentences, hand-written from the handlers' reply builders — respondPromptMove's
// preview-bearing status, handlePromptCancel's and handlePromptEdit's sendJson, OK_GONE, and
// queueFileNameProblem's .md refusal — never copied from a response the code produced.
const ROLE = "qa";
const FIRST_BODY = "first body";
const MIDDLE_BODY = "the middle body";
const THIRD_BODY = "third body";
const CANCEL_BODY = "the cancelled body";
const OLD_BODY = "old body";
const EDITED_TEXT = "edited body";
const GUARD_SENTENCE = 'file must name an inbox message\'s .md file (got "q.txt")';
// The gone-case flash the client's promptGoneLine builds for the qa row's dataset.
const GONE_LINE = "No longer in the inbox — qa already took it";

// Queue file names: 13-digit stamps so listQueueFiles' lexicographic sort is the queue order and
// queueFileStamps parses them, letting the movers land deterministically (a move to the back takes
// a stamp above every present one, a move to the top one below).
const HEAD_NAME = "1700000000001-000000-1.md";
const MID_NAME = "1700000000002-000000-1.md";
const TAIL_NAME = "1700000000003-000000-1.md";
const EDIT_NAME = "1700000000005-000000-1.md";

// The Inbox tab's painted rows for the Save arm's endQueuedEdit repaint: one qa row at EDIT_NAME.
const STATUS = {
  questions: [],
  plans: [],
  bugs: [],
  inboxPrompts: [],
  inboxFiles: [],
  inboxQueuedAt: [],
  roleInboxPrompts: { qa: [{ file: EDIT_NAME, preview: OLD_BODY, queuedAtMs: null }] },
};

/** The rig's postJson answer: the status and document the stand-in replies with (or rejects
 * with, for a non-2xx). The test sets it per arm. */
interface PromptServe { status: number; doc: unknown }

interface PromptActionsRig {
  renderBacklog(d: unknown): void;
  beginQueuedEdit(role: string, file: string, text: string): void;
  setQueueditValue(value: string): void;
  fire(selector: string, dataset: { role?: string; file?: string }): Promise<void>;
  posts: RecordedAsk[];
  flashes: string[];
  panels: Record<string, string>;
  state: PromptServe;
}

// The prompt-arms rig's chain over the whole GUI_CLIENT_BACKLOG_JS blob — ESC_LINE plus the
// click-delegate, err-message, format, labels and view-model regions — with one swap: the arms
// rig's injected postAction stand-in is replaced by the real post-action region, so the served
// script's own postAction runs and reaches the postJson / showFlash recorders this rig injects
// plus the closeMenus / refresh no-ops it calls after a success. A non-2xx answer rejects with
// the Error the live postJson path throws — apiError's wrapper over the status and the served
// { error } string (the mirror test/gui-client-restart-payload.test.ts pins) — so postAction's
// catch runs flashError and paints "error: " + the wrapper.
function promptActionsRig(): PromptActionsRig {
  const posts: RecordedAsk[] = [];
  const flashes: string[] = [];
  const panels: Record<string, string> = {};
  const state: PromptServe = { status: 200, doc: {} };
  // The queuedit value stand-in — the Save arm's $("queuedit").value read.
  const queuedit = { value: "" };
  const els: Record<string, {
    value?: string;
    checked?: boolean;
    hidden?: boolean;
    addEventListener?: (type: string, fn: (ev: unknown) => void) => void;
  }> = { queuedit };
  const captured: { fn?: (ev: unknown) => Promise<void> } = {};
  class ElementStub {}
  const $ = (id: string) =>
    (els[id] ||= {
      addEventListener: (_type: string, fn: (ev: unknown) => void) => {
        if (id === "backlog") captured.fn = fn as (ev: unknown) => Promise<void>;
      },
    });
  const showFlash = (message: string) => {
    flashes.push(message);
  };
  const postJson = async (p: string, body: unknown): Promise<unknown> => {
    posts.push({ path: p, body });
    if (state.status >= 200 && state.status < 300) return state.doc;
    const served = state.doc as { error?: unknown } | null;
    const detail = served && typeof served.error === "string" ? served.error : String(state.doc);
    throw new Error(p + " failed: HTTP " + state.status + (detail ? " — " + detail : ""));
  };
  const code = [
    ESC_LINE,
    clientRegion("click-delegate"),
    clientRegion("err-message"),
    clientRegion("post-action"),
    clientRegion("format"),
    clientRegion("labels"),
    clientRegion("view-model"),
    GUI_CLIENT_BACKLOG_JS,
    "return { renderBacklog, beginQueuedEdit };",
  ].join("\n");
  const run = new Function(
    "$", "Element", "recall", "getJson", "showFlash", "refresh",
    "paintPanel", "icon", "openEntryKey", "store", "lastStatus",
    "postJson", "closeMenus", "openPrompt",
    code,
  ) as (...args: unknown[]) => {
    renderBacklog: (d: unknown) => void;
    beginQueuedEdit: (role: string, file: string, text: string) => void;
  };
  const scope = run(
    $,
    ElementStub,
    (key: string) => (key === "backlog" ? "queued" : null),
    async () => ({}),
    showFlash,
    () => {},
    (id: string, html: string) => {
      panels[id] = html;
    },
    iconStub,
    () => null,
    noopStore,
    undefined,
    postJson,
    () => {},
    () => {},
  );
  assert.ok(captured.fn, "the backlog panel registered its click listener");
  // One fire per selector: the synthetic target's closest answers the fired arm's selector with
  // the row's dataset and null for every other selector — the prompt-arms rig's fire shape.
  const fire = async (selector: string, dataset: { role?: string; file?: string }) => {
    const target = new ElementStub();
    Object.assign(target, {
      closest: (sel: string) => (sel === selector ? { dataset } : null),
    });
    await captured.fn?.({ target });
  };
  return {
    renderBacklog: scope.renderBacklog,
    beginQueuedEdit: scope.beginQueuedEdit,
    setQueueditValue: (value: string) => {
      queuedit.value = value;
    },
    fire,
    posts,
    flashes,
    panels,
    state,
  };
}

// The seedPromptFile shape test/gui-endpoints.test.ts writes: a queue file under the role's
// inbox dir, single-line body, no marker.
function seedPrompt(root: string, role: string, name: string, text: string): void {
  const dir = roleInboxDir(root, role);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), text);
}

// The payload-seam serve idiom: the recorded body through fakeReq(JSON.stringify(body)) into the
// very handler the route table names, over captureJson.
type PromptHandler = (req: http.IncomingMessage, res: http.ServerResponse, root: string) => Promise<void>;
function serve(root: string, handler: PromptHandler, body: unknown) {
  return captureJson((res) => handler(fakeReq(JSON.stringify(body)), res, root));
}

// The queue dir's .md file names in queue order, and the one file that is not among `keep` (the
// mover's renamed file after a hit).
function queueNames(root: string, role: string): string[] {
  return fs.readdirSync(roleInboxDir(root, role)).filter((f) => f.endsWith(".md")).sort();
}
function movedFileName(root: string, role: string, keep: string[]): string {
  const found = queueNames(root, role).filter((f) => !keep.includes(f));
  assert.equal(found.length, 1, "exactly one file is the mover's renamed target");
  return found[0] as string;
}

interface RecordedArms {
  bottom: RecordedAsk;
  top: RecordedAsk;
  cancel: RecordedAsk;
  save: RecordedAsk;
  guardNoAsk: boolean;
  guardFlash: string;
}

// Phase 1 — the recording fire: each of the four arms fires once over the painted Inbox tab, the
// postJson stand-in answering a 200 placeholder. The recorded asks are the bodies the handler
// phase feeds; the Save arm's editor is opened and its textarea value trimmed by the arm.
async function recordArms(): Promise<RecordedArms> {
  const rig = promptActionsRig();
  rig.renderBacklog(STATUS);
  // The recording phase answers a 200 placeholder (the rig's default state); only the asks matter.
  await rig.fire(SEL_BOTTOM, { role: ROLE, file: MID_NAME });
  const bottom = rig.posts.at(-1) as RecordedAsk;
  await rig.fire(SEL_TOP, { role: ROLE, file: MID_NAME });
  const top = rig.posts.at(-1) as RecordedAsk;
  await rig.fire(SEL_CANCEL, { role: ROLE, file: MID_NAME });
  const cancel = rig.posts.at(-1) as RecordedAsk;
  // The open editor's Save: beginQueuedEdit seeds the row, the stand-in carries the value, the
  // arm trims the edges into the posted text.
  rig.beginQueuedEdit(ROLE, EDIT_NAME, OLD_BODY);
  rig.setQueueditValue("  " + EDITED_TEXT + "  ");
  await rig.fire(SEL_SAVE, { role: ROLE, file: EDIT_NAME });
  const save = rig.posts.at(-1) as RecordedAsk;
  // The empty-text guard: a whitespace-only textarea flashes the error and records no ask.
  rig.beginQueuedEdit(ROLE, EDIT_NAME, OLD_BODY);
  rig.setQueueditValue("   ");
  const postsBefore = rig.posts.length;
  await rig.fire(SEL_SAVE, { role: ROLE, file: EDIT_NAME });
  const guardNoAsk = rig.posts.length === postsBefore;
  const guardFlash = rig.flashes.at(-1) as string;
  return { bottom, top, cancel, save, guardNoAsk, guardFlash };
}

const record = await recordArms();

test("each arm records exactly the ask the route table names", () => {
  assert.deepEqual(record.bottom, { path: "/api/prompt-bottom", body: { role: ROLE, file: MID_NAME } });
  assert.deepEqual(record.top, { path: "/api/prompt-top", body: { role: ROLE, file: MID_NAME } });
  assert.deepEqual(record.cancel, { path: "/api/prompt-cancel", body: { role: ROLE, file: MID_NAME } });
  // The Save arm folds the textarea's edge spaces into the posted text.
  assert.deepEqual(record.save, {
    path: "/api/prompt-edit",
    body: { role: ROLE, file: EDIT_NAME, text: EDITED_TEXT },
  });
  // The whitespace-only guard posts nothing and flashes the error.
  assert.equal(record.guardNoAsk, true, "the empty-text guard records no ask");
  assert.equal(record.guardFlash, "error: prompt text is empty");
  // Each recorded path resolves to a lookup key of the very table startGui dispatches on.
  const routes = buildGuiRoutes("/unused", null);
  for (const ask of [record.bottom, record.top, record.cancel, record.save]) {
    const key = "POST " + ask.path;
    assert.ok(Object.hasOwn(routes, key), `the route table holds no "${key}" key`);
  }
});

test("the real handler answers each recorded ask over the seeded root", async () => {
  // Move to back: the recorded bottom ask's file is the middle of a three-file queue, so the
  // mover renames it to the tail and answers the bottomed preview.
  const bottomRoot = await initializedRepo();
  seedPrompt(bottomRoot, ROLE, HEAD_NAME, FIRST_BODY);
  seedPrompt(bottomRoot, ROLE, MID_NAME, MIDDLE_BODY);
  seedPrompt(bottomRoot, ROLE, TAIL_NAME, THIRD_BODY);
  const bottomHit = await serve(bottomRoot, handlePromptBottom, record.bottom.body);
  assert.equal(bottomHit.captured.status, 200);
  assert.deepEqual(bottomHit.data, { ok: true, status: "bottomed", preview: MIDDLE_BODY });
  assert.deepEqual(
    queueNames(bottomRoot, ROLE).map((f) => fs.readFileSync(path.join(roleInboxDir(bottomRoot, ROLE), f), "utf8")),
    [FIRST_BODY, THIRD_BODY, MIDDLE_BODY],
    "the moved prompt now sits at the tail",
  );
  // Re-fire the arm on the file the move just placed at the tail: already_last, no write.
  const bottomTail = movedFileName(bottomRoot, ROLE, [HEAD_NAME, TAIL_NAME]);
  const bottomNoop = await serve(bottomRoot, handlePromptBottom, { role: ROLE, file: bottomTail });
  assert.equal(bottomNoop.captured.status, 200);
  assert.deepEqual(bottomNoop.data, { ok: true, status: "already_last" });
  assert.deepEqual(
    queueNames(bottomRoot, ROLE),
    [HEAD_NAME, TAIL_NAME, bottomTail],
    "the already_last no-op writes nothing",
  );

  // Move to top: the recorded top ask's file is the middle, so the mover renames it to the head.
  const topRoot = await initializedRepo();
  seedPrompt(topRoot, ROLE, HEAD_NAME, FIRST_BODY);
  seedPrompt(topRoot, ROLE, MID_NAME, MIDDLE_BODY);
  seedPrompt(topRoot, ROLE, TAIL_NAME, THIRD_BODY);
  const topHit = await serve(topRoot, handlePromptTop, record.top.body);
  assert.equal(topHit.captured.status, 200);
  assert.deepEqual(topHit.data, { ok: true, status: "topped", preview: MIDDLE_BODY });
  assert.deepEqual(
    queueNames(topRoot, ROLE).map((f) => fs.readFileSync(path.join(roleInboxDir(topRoot, ROLE), f), "utf8")),
    [MIDDLE_BODY, FIRST_BODY, THIRD_BODY],
    "the moved prompt now sits at the head",
  );
  // Re-fire the arm on the file the move just placed at the head: already_first, no write.
  const topHead = movedFileName(topRoot, ROLE, [HEAD_NAME, TAIL_NAME]);
  const topNoop = await serve(topRoot, handlePromptTop, { role: ROLE, file: topHead });
  assert.equal(topNoop.captured.status, 200);
  assert.deepEqual(topNoop.data, { ok: true, status: "already_first" });
  assert.deepEqual(
    queueNames(topRoot, ROLE),
    [topHead, HEAD_NAME, TAIL_NAME],
    "the already_first no-op writes nothing",
  );

  // Cancel: the recorded cancel ask's file is seeded, so the handler removes it and answers the
  // cancelled preview; an absent name answers the gone document with the queue untouched.
  const cancelRoot = await initializedRepo();
  seedPrompt(cancelRoot, ROLE, MID_NAME, CANCEL_BODY);
  const cancelHit = await serve(cancelRoot, handlePromptCancel, record.cancel.body);
  assert.equal(cancelHit.captured.status, 200);
  assert.deepEqual(cancelHit.data, { ok: true, status: "cancelled", preview: CANCEL_BODY });
  assert.equal(
    fs.existsSync(path.join(roleInboxDir(cancelRoot, ROLE), MID_NAME)),
    false,
    "the cancelled file is gone from the queue",
  );
  const cancelGone = await serve(cancelRoot, handlePromptCancel, { role: ROLE, file: "missing.md" });
  assert.equal(cancelGone.captured.status, 200);
  assert.deepEqual(cancelGone.data, { ok: true, status: "gone" });

  // Edit: the recorded Save ask's file is seeded with the old body, so the handler rewrites it
  // and answers the old and new text; an absent name answers the gone document.
  const editRoot = await initializedRepo();
  seedPrompt(editRoot, ROLE, EDIT_NAME, OLD_BODY);
  const editHit = await serve(editRoot, handlePromptEdit, record.save.body);
  assert.equal(editHit.captured.status, 200);
  assert.deepEqual(editHit.data, { ok: true, status: "edited", oldText: OLD_BODY, newText: EDITED_TEXT });
  assert.equal(
    fs.readFileSync(path.join(roleInboxDir(editRoot, ROLE), EDIT_NAME), "utf8"),
    EDITED_TEXT,
    "the queue file now carries the new text",
  );
  const editGone = await serve(editRoot, handlePromptEdit, { role: ROLE, file: "missing.md", text: EDITED_TEXT });
  assert.equal(editGone.captured.status, 200);
  assert.deepEqual(editGone.data, { ok: true, status: "gone" });

  // A body whose file fails requireQueueFileName answers 400 with the guard's wording and
  // touches nothing on disk.
  const refusalRoot = await initializedRepo();
  seedPrompt(refusalRoot, ROLE, MID_NAME, MIDDLE_BODY);
  const refusal = await serve(refusalRoot, handlePromptCancel, { role: ROLE, file: "q.txt" });
  assert.equal(refusal.captured.status, 400);
  assert.deepEqual(refusal.data, { error: GUARD_SENTENCE });
  assert.equal(
    fs.readFileSync(path.join(roleInboxDir(refusalRoot, ROLE), MID_NAME), "utf8"),
    MIDDLE_BODY,
    "the refusal touches nothing",
  );
});

test("the served documents answer back into the rig and the painted flash reads them", async () => {
  // Serve each arm's real handler document once, then answer it back through a fresh rig so the
  // real postAction paints the flash off the served document.
  const moveRoot = await initializedRepo();
  seedPrompt(moveRoot, ROLE, HEAD_NAME, FIRST_BODY);
  seedPrompt(moveRoot, ROLE, MID_NAME, MIDDLE_BODY);
  seedPrompt(moveRoot, ROLE, TAIL_NAME, THIRD_BODY);
  const bottomDoc = await serve(moveRoot, handlePromptBottom, record.bottom.body);
  const topRoot = await initializedRepo();
  seedPrompt(topRoot, ROLE, HEAD_NAME, FIRST_BODY);
  seedPrompt(topRoot, ROLE, MID_NAME, MIDDLE_BODY);
  seedPrompt(topRoot, ROLE, TAIL_NAME, THIRD_BODY);
  const topDoc = await serve(topRoot, handlePromptTop, record.top.body);
  const cancelRoot = await initializedRepo();
  seedPrompt(cancelRoot, ROLE, MID_NAME, CANCEL_BODY);
  const cancelDoc = await serve(cancelRoot, handlePromptCancel, record.cancel.body);
  const goneDoc = { ok: true, status: "gone" };
  const editRoot = await initializedRepo();
  seedPrompt(editRoot, ROLE, EDIT_NAME, OLD_BODY);
  const editDoc = await serve(editRoot, handlePromptEdit, record.save.body);
  const refusalDoc = await serve(editRoot, handlePromptCancel, { role: ROLE, file: "q.txt" });

  // The move and cancel 200s flash their served preview; the no-ops flash their fixed line.
  const bottomRig = promptActionsRig();
  bottomRig.renderBacklog(STATUS);
  bottomRig.state.status = bottomDoc.captured.status!;
  bottomRig.state.doc = bottomDoc.data;
  await bottomRig.fire(SEL_BOTTOM, { role: ROLE, file: MID_NAME });
  assert.equal(bottomRig.flashes.at(-1), "Moved to the back: " + MIDDLE_BODY);

  const topRig = promptActionsRig();
  topRig.renderBacklog(STATUS);
  topRig.state.status = topDoc.captured.status!;
  topRig.state.doc = topDoc.data;
  await topRig.fire(SEL_TOP, { role: ROLE, file: MID_NAME });
  assert.equal(topRig.flashes.at(-1), "Moved to the front: " + MIDDLE_BODY);

  const cancelRig = promptActionsRig();
  cancelRig.renderBacklog(STATUS);
  cancelRig.state.status = cancelDoc.captured.status!;
  cancelRig.state.doc = cancelDoc.data;
  await cancelRig.fire(SEL_CANCEL, { role: ROLE, file: MID_NAME });
  assert.equal(cancelRig.flashes.at(-1), "Cancelled: " + CANCEL_BODY);

  // The gone document flashes the row's taken-it line.
  const goneRig = promptActionsRig();
  goneRig.renderBacklog(STATUS);
  goneRig.state.status = 200;
  goneRig.state.doc = goneDoc;
  await goneRig.fire(SEL_CANCEL, { role: ROLE, file: MID_NAME });
  assert.equal(goneRig.flashes.at(-1), GONE_LINE);

  // The edited document flashes the served newText and the Save arm's editor closes over it:
  // endQueuedEdit repaints the plain row, no #queuedit textarea, the row's buttons back.
  const editRig = promptActionsRig();
  editRig.renderBacklog(STATUS);
  editRig.beginQueuedEdit(ROLE, EDIT_NAME, OLD_BODY);
  editRig.setQueueditValue("  " + EDITED_TEXT + "  ");
  editRig.state.status = editDoc.captured.status!;
  editRig.state.doc = editDoc.data;
  await editRig.fire(SEL_SAVE, { role: ROLE, file: EDIT_NAME });
  assert.equal(editRig.flashes.at(-1), "Edited: " + EDITED_TEXT);
  assert.doesNotMatch(editRig.panels["backlog"] ?? "", /id='queuedit'/, "the save closed the editor");
  assert.match(editRig.panels["backlog"] ?? "", /data-action='promptcancel'/);
  assert.match(editRig.panels["backlog"] ?? "", /data-action='promptedit'/);

  // The refusal: the stand-in rejects with apiError's wrapper, postAction's catch runs flashError,
  // and the Save arm's endQueuedEdit still runs on that arm (the catch lives inside postAction).
  const refusalRig = promptActionsRig();
  refusalRig.renderBacklog(STATUS);
  refusalRig.beginQueuedEdit(ROLE, EDIT_NAME, OLD_BODY);
  refusalRig.setQueueditValue("  " + EDITED_TEXT + "  ");
  refusalRig.state.status = refusalDoc.captured.status!;
  refusalRig.state.doc = refusalDoc.data;
  await refusalRig.fire(SEL_SAVE, { role: ROLE, file: EDIT_NAME });
  assert.equal(
    refusalRig.flashes.at(-1),
    "error: /api/prompt-edit failed: HTTP 400 — " + GUARD_SENTENCE,
  );
  assert.doesNotMatch(refusalRig.panels["backlog"] ?? "", /id='queuedit'/, "the refusal still closes the editor");

  // The cancel arm's refusal: the same 400 document answered through the cancel arm paints the
  // cancel path's wrapper line — the recorded cancel body's file mutated to a bad name.
  const cancelRefusalRig = promptActionsRig();
  cancelRefusalRig.renderBacklog(STATUS);
  cancelRefusalRig.state.status = refusalDoc.captured.status!;
  cancelRefusalRig.state.doc = refusalDoc.data;
  await cancelRefusalRig.fire(SEL_CANCEL, { role: ROLE, file: MID_NAME });
  assert.equal(
    cancelRefusalRig.flashes.at(-1),
    "error: /api/prompt-cancel failed: HTTP 400 — " + GUARD_SENTENCE,
  );

  // No bare fallback or dropped field ever paints "undefined" in a flash.
  for (const rig of [bottomRig, topRig, cancelRig, goneRig, editRig, refusalRig, cancelRefusalRig]) {
    assert.equal(rig.flashes.some((f) => f.includes("undefined")), false, "no flash reads undefined");
  }
});
