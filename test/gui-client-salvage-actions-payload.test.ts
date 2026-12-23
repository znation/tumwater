// The dashboard's payload-to-render seam for the Settings view Salvaged patches card's two
// action buttons — the asks the card's two-click Apply and Drop arms actually post
// (salvageClick's "/api/salvage-" + action over its "<action>:" + position slot key, in
// src/ui/gui/gui-client-settings-cards.ts), fed into the very handleSalvageApply and
// handleSalvageDrop the live server routes them to (src/gui/gui-routes.ts's "POST
// /api/salvage-apply" and "POST /api/salvage-drop"), and the documents those handlers serve
// answered back into the flashes the card paints and the list its refetch reads. Each half is
// pinned in isolation elsewhere — the arms against hand-built replies
// (test/gui-client-settings.test.ts), the handlers over a seeded root
// (test/gui-salvage.test.ts), the GET /api/salvage render join
// (test/gui-client-settings-salvage-payload.test.ts, whose header names these two POSTs out
// of scope), the boot click handoff (test/gui-client-boot-delegates.test.ts) and the ask-path
// builder tokens (test/gui-routes-contract.test.ts) — but a one-sided rename those piecemeal
// pins miss ships green while a button degrades: renaming the arm's path string posts an ask
// the route table no longer carries; renaming `message` or `ok` in the handlers' sendJson
// paints "undefined" where the served line belongs; dropping the slot's armed check posts on
// the first click. This file reddens instead. It creates no src change and edits no existing
// file.
//
// The seed: the CLI applyFixture idiom (test/cli-salvage.test.ts) — a makeRepo one-file repo
// whose committed f holds "old", the content OLDER_TEXT swaps — plus seedSalvagePair's
// a.patch (position 1) and b.patch (position 2), so the real applySalvagePatchForOperator's
// git apply lands and the real dropSalvagePatch deletes. The handler pass drives the recorded
// asks in drive order over one such root, so the off-list miss answers over the post-drop
// list and its sentence names the one patch the list then holds. The answer rig runs over a
// fresh copy whose post stand-in serves the very handlers, so the card's refetch reads the
// post-apply list unchanged and the post-drop row gone with the survivor renumbered. The 409
// arm's root is a plain tmpdir() carrying the same seed — no .git, so isGitRepo refuses
// before the patch is touched.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type http from "node:http";
import {
  handleSalvageApply,
  handleSalvageDrop,
  handleSalvageList,
} from "../src/gui/gui-endpoint-commands.js";
import { buildGuiRoutes } from "../src/gui/gui-routes.js";
import { salvageDir, salvagePendingDir } from "../src/paths.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { makeRepo, sh, headSha, tmpdir } from "./fixtures/repo-fixtures.js";
import { seedSalvagePair } from "./fixtures/salvage-fixtures.js";
import {
  SETTINGS_REGIONS,
  byId,
  clientScope,
  settingsStands,
  type RecordedAsk,
} from "./helpers/gui-client-scope.js";

// The three asks the card's arms post, in drive order: the path salvageClick's postSetting
// call names ("/api/salvage-" + action) and the { position } body it carries — the row's
// position as a number, the dataset string put through Number(). Hand-written from the arms'
// source, never read back out of a recording.
const APPLY_ASK: RecordedAsk = { path: "/api/salvage-apply", body: { position: 1 } };
const DROP_ASK: RecordedAsk = { path: "/api/salvage-drop", body: { position: 1 } };
const MISS_ASK: RecordedAsk = { path: "/api/salvage-apply", body: { position: 99 } };
const EXPECTED_ASKS: RecordedAsk[] = [APPLY_ASK, DROP_ASK, MISS_ASK];

// The five served documents, hand-written from the handlers' doc comments and the sources they
// cite — never copied from handler output: the apply hit (handleSalvageApply's applied
// document), the drop hit (handleSalvageDrop's dropped document), the off-list miss
// (salvagePatchAt's sentence over status-salvage.ts, naming the position typed and the list's
// count with validPositionRange's tail — the miss runs after the drop on the shared root, so
// the list holds the one survivor), the 400 (requirePosition's badRequest sentence), and the
// 409 (SALVAGE_APPLY_NEEDS_CHECKOUT's exact sentence, src/git/slot-salvage.ts).
const APPLY_DOC = {
  ok: true,
  applied: { position: 1, file: "a.patch" },
  message: "applied salvaged workspace patch 1: a.patch",
};
const DROP_DOC = {
  ok: true,
  dropped: { position: 1, file: "a.patch" },
  message: "dropped salvaged workspace patch 1: a.patch",
};
const MISS_DOC = {
  ok: false,
  message: "no salvaged workspace patch at position 99 (salvage holds 1 patch) — valid: 1-1",
};
const BAD_POSITION_DOC = { error: "a whole-number patch position of at least 1 is required" };
const NEEDS_CHECKOUT_DOC = {
  ok: false,
  message: "salvage --apply needs a git checkout (run it from the checkout the patch should apply to)",
};

// The served messages the answer pass's flashes read, off the served documents' contract
// above — postSetting's news arm for this card is (d) => d.message, so the flash is the
// served message verbatim, hit or miss.
const APPLY_MESSAGE = APPLY_DOC.message;
const DROP_MESSAGE = DROP_DOC.message;
const MISS_MESSAGE = MISS_DOC.message;

// The one position check both action handlers share answers a non-integer position with this
// 400, and the apply handler's checkout gate answers a non-checkout root with this 409 — the
// two hand-written bodies no real arm posts, driven through the same fakeReq serve idiom.
const BAD_POSITION_BODY = { position: 1.5 };
const CHECKOUT_BODY = { position: 1 };

interface SalvageScopeFns {
  fetchSalvage(): Promise<void>;
  salvageApplyClick(position: string): Promise<void>;
  salvageDropClick(position: string): Promise<void>;
}

interface SalvageRig {
  asks: RecordedAsk[];
  flashes: string[];
  getPaths: string[];
  els: Record<string, { innerHTML: string; dataset: Record<string, string> }>;
  fns: SalvageScopeFns;
}

// Build the settingsScope chain test/gui-client-settings.test.ts builds — the same
// SETTINGS_REGIONS — asking for the card's two click arms and its fetcher, over
// settingsStands with five overrides. The confirmSlot stand-in mirrors the real one in
// src/ui/gui/gui-client-roles.ts's row-actions region (arm stores the id and repaints through
// the callback the factory receives; armed matches the id; disarm clears without repainting)
// minus the 5100 ms auto-disarm timer no click-driven assertion crosses — one closure per
// slot, so the salvage slot and the other cards' slots never share an armed key. The getJson
// records the paths and serves "/api/salvage" live through handleSalvageList over the given
// root (fetchSalvage's refetch); the postJson records { path, body } and answers through the
// caller's stand-in; showFlash records the painted message; $ is byId over the view skeleton
// and the card.
function salvageRig(
  root: string,
  post: (askPath: string, body: unknown) => Promise<unknown>,
): SalvageRig {
  const els: Record<string, { innerHTML: string; dataset: Record<string, string> }> = {};
  for (const id of ["settings-view", "salvagecard"]) {
    els[id] = { innerHTML: "", dataset: {} };
  }
  const asks: RecordedAsk[] = [];
  const flashes: string[] = [];
  const getPaths: string[] = [];
  const fns = clientScope<SalvageScopeFns>(
    SETTINGS_REGIONS,
    ["fetchSalvage", "salvageApplyClick", "salvageDropClick"],
    {
      ...settingsStands,
      confirmSlot: (repaint: unknown) => {
        let armedId: string | null = null;
        return {
          armed: (id: string) => armedId === id,
          arm: (id: string) => { armedId = id; (repaint as () => void)(); },
          disarm: () => { armedId = null; },
        };
      },
      $: byId(els),
      getJson: async (askPath: string) => {
        getPaths.push(askPath);
        assert.equal(askPath, "/api/salvage", "the card's refetch asks the salvage listing");
        const { data } = await captureJson((res) => handleSalvageList(new URLSearchParams(), res, root));
        return data;
      },
      postJson: async (askPath: string, body: unknown) => {
        asks.push({ path: askPath, body });
        return post(askPath, body);
      },
      showFlash: (message: string) => { flashes.push(message); },
    },
  );
  return { asks, flashes, getPaths, els, fns };
}

// The recording pass's post stand-in: answers {} — no served document exists until the
// handler pass has run, and the recording pass asserts asks and labels, never flashes.
const recordPost = async (): Promise<unknown> => ({});

// The recorded body through fakeReq(JSON.stringify(body)) into the very handler the route
// table names — the three-argument form, the default actions and all — over the given root.
// The raw body rides back for the wrapper's detail read.
type OperatorHandler = (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  root: string,
) => Promise<void>;

const HANDLERS: Record<string, OperatorHandler> = {
  "/api/salvage-apply": handleSalvageApply,
  "/api/salvage-drop": handleSalvageDrop,
};

async function serveAsk(
  handler: OperatorHandler,
  root: string,
  body: unknown,
): Promise<{ status: number | undefined; doc: unknown; raw: string }> {
  const { captured, data } = await captureJson((res) => handler(fakeReq(JSON.stringify(body)), res, root));
  return { status: captured.status, doc: data, raw: captured.body };
}

// The apiError wrapper the page's apiFetch throws on a non-2xx (src/ui/gui/gui-client.ts):
// the path, the status, and the served error text in that sentence. The rig's post stand-in
// throws this shape so the arm's flashError catch paints it — the form
// test/gui-client-restart-payload.test.ts mirrors for the restart button.
const wrapperError = (askPath: string, status: number, detail: string): Error =>
  new Error(askPath + " failed: HTTP " + status + (detail ? " — " + detail : ""));

// apiError's detail read, mirrored: the served JSON's own `error` field when it carries a
// string, else the raw body text — the 409's { ok, message } document carries no `error`
// field, so the wrapper names the body the server actually sent.
const apiDetail = (doc: unknown, raw: string): string => {
  const errorField = (doc as { error?: unknown } | null)?.error;
  return typeof errorField === "string" ? errorField : raw;
};

// The answer pass's post stand-in: the rig's own server — each recorded ask through the very
// handler the route table names over the rig's root, the served document answered back on a
// 2xx and the apiError wrapper thrown on a non-2xx, so the refetch reads the action's own
// consequence on the root.
function answerPost(root: string): (askPath: string, body: unknown) => Promise<unknown> {
  return async (askPath: string, body: unknown) => {
    const handler = HANDLERS[askPath];
    assert.ok(handler !== undefined, "the posted ask names no handler: " + askPath);
    const served = await serveAsk(handler, root, body);
    const status = served.status;
    assert.ok(status !== undefined, "the handler serves a status");
    if (status >= 200 && status < 300) return served.doc;
    throw wrapperError(askPath, status, apiDetail(served.doc, served.raw));
  };
}

// A throw rig's post stand-in: answers the hand-written non-2xx served document for the ask
// by throwing the apiError wrapper around it — the shape a status-shape drift would change.
function throwPost(askPath: string, status: number, doc: unknown): (path: string, body: unknown) => Promise<unknown> {
  return async () => {
    throw wrapperError(askPath, status, apiDetail(doc, JSON.stringify(doc)));
  };
}

// The CLI applyFixture idiom: a one-file repo whose committed f holds the content OLDER_TEXT
// swaps, so the real git apply lands, plus the fixture's two-patch pair.
function seedApplyRoot(): string {
  const root = makeRepo();
  fs.writeFileSync(path.join(root, "f"), "old\n");
  sh(root, "git", "add", "-A");
  sh(root, "git", "commit", "-m", "old");
  seedSalvagePair(root);
  return root;
}

// The card's refetch root: a plain seeded pair, no apply ever run on it — the recording
// pass's refetches read the unchanged two-row list.
const recordRoot = makeRepo();
seedSalvagePair(recordRoot);

// The handler pass's root and the 409 arm's plain-dir root, built once for the file.
const handlerRoot = seedApplyRoot();
const plainRoot = tmpdir("tumwater-gui-client-salvage-actions-plain-");
seedSalvagePair(plainRoot);

// The row's button label as the card's markup spells it: the data-action + data-position
// marker, then the text up to the closing tag.
function buttonLabel(html: string, action: string, position: number): string {
  const marker = "data-action='" + action + "' data-position='" + position + "'>";
  const at = html.indexOf(marker);
  assert.notEqual(at, -1, "the card carries the " + action + " button at position " + position);
  return html.slice(at + marker.length, html.indexOf("</button>", at + marker.length));
}

// The kept-patch names in a root's salvage dir, pending/ included as the dir entry it is.
function dirListing(root: string): string[] {
  return fs.readdirSync(salvageDir(root)).sort();
}

test("the Salvaged patches card's arms record the asks the route table names, and the labels follow the slot", async () => {
  const record = salvageRig(recordRoot, recordPost);
  await record.fns.fetchSalvage();
  let html = record.els["salvagecard"]!.innerHTML;
  assert.equal(buttonLabel(html, "salvage-apply", 1), "Apply");
  assert.equal(buttonLabel(html, "salvage-drop", 1), "Drop");
  // The apply arm: the first click arms the row's slot and records nothing; the repaint the
  // slot's arm callback drives reads the row's Apply button "Confirm apply" while the Drop
  // button still reads "Drop" — one slot key per action and position, so one arm never
  // fires the other's button.
  await record.fns.salvageApplyClick("1");
  assert.equal(record.asks.length, 0, "the first click records no ask");
  html = record.els["salvagecard"]!.innerHTML;
  assert.equal(buttonLabel(html, "salvage-apply", 1), "Confirm apply");
  assert.equal(buttonLabel(html, "salvage-drop", 1), "Drop");
  // The confirming second click posts the row's position as the number, not the dataset
  // string, and the refetch repaints the card back to its idle labels.
  await record.fns.salvageApplyClick("1");
  assert.deepEqual(record.asks, [APPLY_ASK]);
  html = record.els["salvagecard"]!.innerHTML;
  assert.equal(buttonLabel(html, "salvage-apply", 1), "Apply");
  // The drop arm: the same two-click shape over "Confirm drop", posting to the drop path.
  await record.fns.salvageDropClick("1");
  assert.deepEqual(record.asks, [APPLY_ASK], "the first drop click records no ask");
  html = record.els["salvagecard"]!.innerHTML;
  assert.equal(buttonLabel(html, "salvage-drop", 1), "Confirm drop");
  assert.equal(buttonLabel(html, "salvage-apply", 1), "Apply");
  await record.fns.salvageDropClick("1");
  assert.deepEqual(record.asks, [APPLY_ASK, DROP_ASK]);
  html = record.els["salvagecard"]!.innerHTML;
  assert.equal(buttonLabel(html, "salvage-drop", 1), "Drop");
  // The miss arm: a position no row carries still arms, posts and refetches like any other.
  await record.fns.salvageApplyClick("99");
  await record.fns.salvageApplyClick("99");
  // Criterion 1: the three recorded asks, in drive order, each body the number the arm read.
  assert.deepEqual(record.asks, EXPECTED_ASKS);
  // The route join: each recorded path, as the route table spells it, is a lookup key.
  const routes = buildGuiRoutes(recordRoot, null);
  for (const ask of record.asks) {
    assert.ok(
      Object.hasOwn(routes, "POST " + ask.path),
      "the route table carries the ask's key: " + ask.path,
    );
  }
  // One refetch per posting fire — the three first clicks and nothing else ask — beside the
  // initial fetch: four asks of the bare listing, no second riding a refetch.
  assert.deepEqual(record.getPaths, Array(4).fill("/api/salvage"));
});

test("the very handlers the route table names serve the seeded root's own documents to each ask", async () => {
  // The three recorded asks in drive order over the seeded root, then the two hand-written
  // bodies no real arm posts. The apply hit first: its document, its swapped line, both patch
  // files kept, the index untouched and head unmoved — nothing is committed.
  const headBefore = headSha(handlerRoot);
  const applyServed = await serveAsk(HANDLERS["/api/salvage-apply"]!, handlerRoot, APPLY_ASK.body);
  assert.equal(applyServed.status, 200);
  assert.deepEqual(applyServed.doc, APPLY_DOC);
  assert.equal(fs.readFileSync(path.join(handlerRoot, "f"), "utf8"), "new\n", "the patch's line is in the tree");
  assert.deepEqual(dirListing(handlerRoot), ["a.patch", "b.patch", "notes.txt", "pending"], "the apply keeps both patch files");
  assert.equal(sh(handlerRoot, "git", "diff", "--cached"), "", "the index is untouched");
  assert.equal(headSha(handlerRoot), headBefore, "the apply commits nothing");
  // The drop hit: the dropped patch gone, the survivor, the note and the pending dir alone.
  const dropServed = await serveAsk(HANDLERS["/api/salvage-drop"]!, handlerRoot, DROP_ASK.body);
  assert.equal(dropServed.status, 200);
  assert.deepEqual(dropServed.doc, DROP_DOC);
  assert.deepEqual(dirListing(handlerRoot), ["b.patch", "notes.txt", "pending"], "the drop deletes only its patch");
  assert.ok(
    fs.existsSync(path.join(salvagePendingDir(handlerRoot, "feature"), "x.patch")),
    "the pending patch stays out of the drop's reach",
  );
  // The off-list miss: 200 ok:false with the domain's sentence over the post-drop list —
  // the one survivor — and nothing written.
  const missServed = await serveAsk(HANDLERS["/api/salvage-apply"]!, handlerRoot, MISS_ASK.body);
  assert.equal(missServed.status, 200);
  assert.deepEqual(missServed.doc, MISS_DOC);
  assert.deepEqual(dirListing(handlerRoot), ["b.patch", "notes.txt", "pending"], "the miss writes nothing");
  // The 400: a non-integer position answers the requirePosition sentence, writing nothing.
  const badServed = await serveAsk(HANDLERS["/api/salvage-apply"]!, handlerRoot, BAD_POSITION_BODY);
  assert.equal(badServed.status, 400);
  assert.deepEqual(badServed.doc, BAD_POSITION_DOC);
  // The 409: an apply over the plain-dir root answers the checkout sentence before the patch
  // is touched — the dir still holds its seeded pair.
  const checkoutServed = await serveAsk(HANDLERS["/api/salvage-apply"]!, plainRoot, CHECKOUT_BODY);
  assert.equal(checkoutServed.status, 409);
  assert.deepEqual(checkoutServed.doc, NEEDS_CHECKOUT_DOC);
  assert.deepEqual(dirListing(plainRoot), ["a.patch", "b.patch", "notes.txt", "pending"], "the refusal writes nothing");
});

test("the served documents answer back into the rig: the flash reads the message, the refetch reads the list", async () => {
  const answerRoot = seedApplyRoot();
  const answer = salvageRig(answerRoot, answerPost(answerRoot));
  await answer.fns.fetchSalvage();
  // The apply arm: the served hit document's message paints verbatim (the card's news arm is
  // (d) => d.message), and the refetch reads the post-apply list unchanged — the apply keeps
  // the patch file, so both rows still paint at their positions.
  await answer.fns.salvageApplyClick("1");
  await answer.fns.salvageApplyClick("1");
  assert.deepEqual(answer.asks, [APPLY_ASK]);
  assert.deepEqual(answer.flashes, [APPLY_MESSAGE]);
  let html = answer.els["salvagecard"]!.innerHTML;
  assert.ok(html.includes("<strong>1. a.patch</strong>"), "the post-apply list still holds row 1");
  assert.ok(html.includes("<strong>2. b.patch</strong>"), "the post-apply list still holds row 2");
  assert.equal(fs.readFileSync(path.join(answerRoot, "f"), "utf8"), "new\n", "the rig's own apply landed");
  // The drop arm: the served drop document's message paints, and the refetch reads the
  // post-drop list — the dropped row gone, the survivor renumbered to position 1.
  await answer.fns.salvageDropClick("1");
  await answer.fns.salvageDropClick("1");
  assert.deepEqual(answer.asks, [APPLY_ASK, DROP_ASK]);
  assert.deepEqual(answer.flashes, [APPLY_MESSAGE, DROP_MESSAGE]);
  html = answer.els["salvagecard"]!.innerHTML;
  assert.ok(html.includes("<strong>1. b.patch</strong>"), "the survivor is renumbered to position 1");
  assert.ok(!html.includes("a.patch"), "the dropped row is gone");
  assert.deepEqual(dirListing(answerRoot), ["b.patch", "notes.txt", "pending"], "the rig's own drop deleted its patch");
  // The miss arm: the off-list miss is a 200, so its ok:false document's message paints
  // verbatim like any served line — the news arm reads d.message, ok or not.
  await answer.fns.salvageApplyClick("99");
  await answer.fns.salvageApplyClick("99");
  assert.deepEqual(answer.asks, EXPECTED_ASKS);
  assert.deepEqual(answer.flashes, [APPLY_MESSAGE, DROP_MESSAGE, MISS_MESSAGE]);
  // One refetch per posting fire beside the initial fetch, every one the bare listing.
  assert.deepEqual(answer.getPaths, Array(4).fill("/api/salvage"));
});

test("the non-2xx served documents throw the apiError wrapper, and the arm's flashError catch paints it", async () => {
  // The 400 arm: the rig answers the posted ask with the bad-position document at status 400,
  // throwing the wrapper the page's apiFetch throws — the arm's catch paints "error: " plus
  // the served error text, and the card still refetches (postSetting refetches even when the
  // post failed).
  const bad = salvageRig(recordRoot, throwPost("/api/salvage-apply", 400, BAD_POSITION_DOC));
  await bad.fns.fetchSalvage();
  await bad.fns.salvageApplyClick("1");
  await bad.fns.salvageApplyClick("1");
  assert.deepEqual(bad.asks, [APPLY_ASK]);
  assert.deepEqual(bad.flashes, [
    "error: /api/salvage-apply failed: HTTP 400 — a whole-number patch position of at least 1 is required",
  ]);
  assert.deepEqual(bad.getPaths, Array(2).fill("/api/salvage"), "a failed post still refetches the card");
  // The 409 arm: the checkout document carries no `error` field, so the wrapper names the raw
  // body the server sent — apiError's own fallback, mirrored.
  const checkout = salvageRig(recordRoot, throwPost("/api/salvage-apply", 409, NEEDS_CHECKOUT_DOC));
  await checkout.fns.fetchSalvage();
  await checkout.fns.salvageApplyClick("1");
  await checkout.fns.salvageApplyClick("1");
  assert.deepEqual(checkout.flashes, [
    "error: /api/salvage-apply failed: HTTP 409 — " + JSON.stringify(NEEDS_CHECKOUT_DOC),
  ]);
  assert.deepEqual(checkout.getPaths, Array(2).fill("/api/salvage"), "a failed post still refetches the card");
});
