// The dashboard's payload-to-render seam for the Roles card's per-row Stop control — the ask
// the row's two-click abort arm posts (rowAction("abort", role)'s "/api/abort" + { role }, in
// src/ui/gui/gui-client-roles.ts's row-actions region) — fed into the very handleAbort the
// live server routes POST /api/abort to (src/gui/gui-routes.ts), and the document that handler
// serves answered back into the flash the row paints and the marker on disk. Each half is
// pinned in isolation elsewhere — the arm against hand-built answers (test/gui-client.test.ts's
// "a role's controls post explicit states, and an abort needs a confirming second click" rig),
// the handler over a live server with hand-built bodies (test/gui-operator.test.ts's "POST
// /api/abort writes the marker for a live team, answers 409 when not, 400 for bad roles"), the
// abort-all twin's seam join (test/gui-client-abort-all-payload.test.ts, which scopes
// handleAbortAll and leaves the per-row abort out) — but nothing feeds the row's recorded ask
// into the handler the route table names, or answers the served document back into the rig. A
// one-sided rename those piecemeal pins miss ships green while the Stop control deadens:
// renaming "/api/abort" in rowAction's path ternary posts an ask the route table no longer
// carries; renaming `role` in the handler's body read answers 400 on every Stop click;
// renaming `message` in the 200 sentence paints the "feature: done" fallback where the served
// line belongs; dropping the disarm-on-fire or the slot's per-role keying fires the wrong
// click. This file reddens instead. It creates no src change and edits no existing file.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { handleAbort } from "../src/gui/gui-endpoint-commands.js";
import { buildGuiRoutes } from "../src/gui/gui-routes.js";
import { abortRequestPath } from "../src/paths.js";
import { initProject } from "../src/init/init.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { writeOrchestratorMarker } from "./fixtures/log-fixtures.js";
import { readJson } from "./helpers/json-read.js";
import { clientScope, postRecorder, type RecordedAsk } from "./helpers/gui-client-scope.js";
import { servePosted } from "./helpers/gui-run-act-scope.js";

// The two asks the row's abort arm posts for the roles this file drives: the path the ternary
// names for action === "abort" and the { role } body it carries — hand-written from the arm's
// source, never read back out of a recording. The bad-role body is the recorded ask's role
// renamed to an id requireRole does not accept.
const FEATURE_ASK: RecordedAsk = { path: "/api/abort", body: { role: "feature" } };
const DIRECTOR_ASK: RecordedAsk = { path: "/api/abort", body: { role: "director" } };
const BAD_ROLE_BODY = { role: "bogus" };
const MISSING_ROLE_BODY = {};

// The served documents, hand-written from the handler's contract — requestAbort's liveness
// gate and the CLI's confirmation sentence, and requireRole's 400 wording (the texts
// test/gui-operator.test.ts's live-server pin already quotes) — never copied from handler
// output. The director variant's message rides the base sentence plus the discarded-prompt
// note, so this file asserts its prefix and its /prompt will be discarded/ match, not a
// hand-written full sentence.
const NOT_LIVE_DOC = { error: "tumwater is not running — start it with `tumwater start` first" };
const FEATURE_HIT_DOC = {
  ok: true,
  message: "abort requested for feature — the running team applies it within ~2s",
};
const DIRECTOR_HIT_PREFIX = "abort requested for director — the running team applies it within ~2s";

// The 409 answer-back's painted flash, criterion 3's verbatim quote: flashError's "error: "
// over the wrapper the page's postJson throws for the not-live refusal.
const NOT_LIVE_FLASH =
  "error: /api/abort failed: HTTP 409 — tumwater is not running — start it with `tumwater start` first";

const messageOf = (data: unknown): string => (data as { message: string }).message;
const errorOf = (data: unknown): string => (data as { error: string }).error;

/** The wrapper the page's apiError throws for a non-2xx answer — "path failed: HTTP <status>
 * — <the body's error sentence>", the form test/gui-client-restart-payload.test.ts's flash pin
 * mirrors — read leniently: a JSON { error } body contributes its error sentence, any other
 * body the raw text. The rig serves parsed documents, so the raw-body fallback stringifies;
 * every non-2xx document this file serves carries an error field. */
function wrapperError(path: string, status: number, doc: unknown): Error {
  const error = (doc as { error?: unknown } | null)?.error;
  const detail = typeof error === "string" ? error : JSON.stringify(doc);
  return new Error(path + " failed: HTTP " + status + (detail ? " — " + detail : ""));
}

interface RowAbortFns {
  rowAction(action: string, role: string, forSeconds?: number): Promise<void>;
  abortConfirming(role: string): boolean;
}

interface AbortRig {
  scope: RowAbortFns;
  asks: RecordedAsk[];
  flashes: string[];
  state: { doc: unknown; status: number };
}

/** The row-actions rig of test/gui-client-abort-all-payload.test.ts's rowScope: the same
 * four-region chain and injection set, rowAction and abortConfirming exported (the same
 * exports test/gui-client.test.ts's row-action rig reads from this region), and a postJson
 * that records { path, body } and answers from the mutable serve state — the postRecorder
 * shape extended with a status: a 2xx document resolves, a non-2xx one rejects with the
 * apiError wrapper — plus the flash recorder. The row button's own two-click wiring is pinned
 * elsewhere; this rig drives rowAction directly. */
function abortRig(): AbortRig {
  const state = { doc: {} as unknown, status: 200 };
  const { asks, flashes, showFlash } = postRecorder(state);
  const scope = clientScope<RowAbortFns>(
    ["format", "err-message", "post-action", "row-actions"],
    ["rowAction", "abortConfirming"],
    {
      closeMenus: () => {},
      postJson: async (path: string, body: unknown) => {
        asks.push({ path, body });
        if (state.status >= 400) throw wrapperError(path, state.status, state.doc);
        return state.doc;
      },
      showFlash,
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
 * pid is the test process's own, alive under requestAbort's orchestratorAlive liveness gate —
 * carrying the two roles this file's live arms abort. */
async function liveAbortRoot(): Promise<string> {
  const root = makeRepo();
  await initProject(root, "roles abort payload test");
  writeOrchestratorMarker(root, ["feature", "director"]);
  return root;
}

/** A makeRepo + initProject root with no orchestrator marker — the not-live and 400 arms'
 * root, on which every refusal must write nothing. */
async function deadAbortRoot(): Promise<string> {
  const root = makeRepo();
  await initProject(root, "roles abort payload test");
  return root;
}

/** The abort-*.json markers on disk under the root's tumwater dir — requestAbort writes one
 * per aborted role, and the refusals must leave the set empty. */
function abortMarkers(root: string): string[] {
  const dir = path.dirname(abortRequestPath(root, "feature"));
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.startsWith("abort-") && f.endsWith(".json"));
}

/** The row's two-click fire for one role: the first click arms and posts nothing, the
 * confirming second click posts the one ask and disarms. Returns the recorded ask. */
async function fireOnce(rig: AbortRig, role: string): Promise<RecordedAsk> {
  await rig.scope.rowAction("abort", role);
  assert.equal(rig.asks.length, 0, "the first click only arms — it posts nothing");
  await rig.scope.rowAction("abort", role);
  assert.equal(rig.asks.length, 1, "the confirming second click posts");
  assert.deepEqual(rig.asks[0], { path: "/api/abort", body: { role } });
  assert.equal(rig.scope.abortConfirming(role), false, "firing disarms");
  return rig.asks[0]!;
}

/** One full cycle for one role: the rig's two-click fire, the recorded ask served through the
 * very handleAbort over root (the body defaults to the recorded one), and the served document
 * answered back into a fresh rig — returning the served response and the flash the answer rig
 * paints. */
async function fireServeAnswer(root: string, role: string, body?: unknown) {
  const record = abortRig();
  const recorded = await fireOnce(record, role);
  const served = await servePosted(handleAbort, root, body ?? recorded.body);
  const answer = abortRig();
  answer.state.doc = served.data;
  answer.state.status = served.captured.status!;
  await fireOnce(answer, role);
  return { flashes: answer.flashes, served };
}

test("the Stop control's two-click ask is exactly the ask the route table names", async () => {
  const root = await deadAbortRoot();
  const rig = abortRig();

  // The first click arms feature and posts nothing; a different role stays unconfirmed.
  await rig.scope.rowAction("abort", "feature");
  assert.equal(rig.asks.length, 0, "the first click only arms — it posts nothing");
  assert.equal(rig.scope.abortConfirming("feature"), true);
  assert.equal(rig.scope.abortConfirming("bugfix"), false, "arming is per role");

  // A first click on another role re-arms instead of posting: the slot holds one record, so
  // bugfix arms and feature's record is replaced — a shared boolean would have fired here.
  await rig.scope.rowAction("abort", "bugfix");
  assert.equal(rig.asks.length, 0, "re-arming another role posts nothing");
  assert.equal(rig.scope.abortConfirming("bugfix"), true);

  // The record moved back to feature, so the next click re-arms; the click after fires — the
  // one recorded ask, disarmed after.
  await rig.scope.rowAction("abort", "feature");
  assert.equal(rig.asks.length, 0, "the moved slot re-arms feature without posting");
  assert.equal(rig.scope.abortConfirming("feature"), true);
  await rig.scope.rowAction("abort", "feature");
  assert.equal(rig.asks.length, 1, "the confirming click posts");
  const fired = rig.asks[0]!;
  assert.deepEqual(rig.asks, [FEATURE_ASK], "the confirming click posts the arm's ask");
  assert.equal(rig.scope.abortConfirming("feature"), false, "firing disarms");

  // A click after the fire arms again instead of posting a second ask — the disarm-on-fire pin.
  await rig.scope.rowAction("abort", "feature");
  assert.equal(rig.asks.length, 1, "the disarmed slot arms again, posting nothing new");

  // The recorded path is a lookup key of the route table the live server dispatches on.
  const routes = buildGuiRoutes(root, null);
  assert.ok(Object.hasOwn(routes, "POST " + fired.path), "the route table names the recorded ask");
});

test("the recorded ask drives handleAbort over the seeded root: 409 not-live, 200 live hit, 200 director variant, 400 bad roles", async () => {
  const deadRoot = await deadAbortRoot();
  const liveRoot = await liveAbortRoot();

  // The record: the row's one ask, exactly the shape the handler's front half reads.
  const record = abortRig();
  const recorded = await fireOnce(record, "feature");
  assert.deepEqual(recorded, FEATURE_ASK);

  // The not-live arm: no orchestrator marker, so requestAbort's liveness gate refuses 409
  // with the CLI's sentence and writes nothing.
  const miss = await servePosted(handleAbort, deadRoot, recorded.body);
  assert.equal(miss.captured.status, 409);
  assert.deepEqual(miss.data, NOT_LIVE_DOC);
  assert.deepEqual(abortMarkers(deadRoot), [], "the not-live refusal writes no marker");

  // The bad-role arms: requireRole's 400s name the accepted ids and write nothing.
  const bogus = await servePosted(handleAbort, deadRoot, BAD_ROLE_BODY);
  assert.equal(bogus.captured.status, 400);
  const bogusError = errorOf(bogus.data);
  assert.ok(bogusError.includes('unknown role "bogus" (valid ids: feature, bugfix,'), bogusError);
  assert.ok(bogusError.includes("director"), "the accepted list names the director too");
  const missing = await servePosted(handleAbort, deadRoot, MISSING_ROLE_BODY);
  assert.equal(missing.captured.status, 400);
  const missingError = errorOf(missing.data);
  assert.ok(missingError.startsWith("role required (valid ids: feature, bugfix,"), missingError);
  assert.deepEqual(abortMarkers(deadRoot), [], "the 400 refusals write no marker");

  // The live hit: the marker lands with the CLI's confirmation sentence verbatim.
  const before = Date.now();
  const hit = await servePosted(handleAbort, liveRoot, recorded.body);
  const after = Date.now();
  assert.equal(hit.captured.status, 200);
  assert.deepEqual(hit.data, FEATURE_HIT_DOC);
  const marker = readJson<{ at: number }>(abortRequestPath(liveRoot, "feature"));
  assert.deepEqual(Object.keys(marker), ["at"], "the marker's own field");
  assert.ok(marker.at > 0, "the marker carries the request timestamp");
  assert.ok(marker.at >= before && marker.at <= after, "the marker rides the serve call's clock");

  // The director variant: the same hit with the discarded-prompt note riding the confirmation.
  const dir = await servePosted(handleAbort, liveRoot, DIRECTOR_ASK.body);
  assert.equal(dir.captured.status, 200);
  const dirMessage = messageOf(dir.data);
  assert.ok(dirMessage.startsWith(DIRECTOR_HIT_PREFIX), dirMessage);
  assert.match(dirMessage, /prompt will be discarded/, "the director variant names the discarded prompt");
  assert.ok(readJson<{ at: number }>(abortRequestPath(liveRoot, "director")).at > 0, "the director's marker");
});

test("the served documents answer back into the rig: the flash reads the served message or the wrapper", async () => {
  const liveRoot = await liveAbortRoot();
  const deadRoot = await deadAbortRoot();

  // The live hit: the served 200 document's message paints verbatim, and the bare fallback
  // never appears once the server answers.
  const hit = await fireServeAnswer(liveRoot, "feature");
  assert.equal(hit.served.captured.status, 200);
  assert.deepEqual(hit.served.data, FEATURE_HIT_DOC, "the served hit document, from the contract");
  assert.deepEqual(hit.flashes, [messageOf(hit.served.data)], "the served message verbatim");
  assert.ok(!hit.flashes.includes("feature: done"), "the bare fallback never paints once the server answers");

  // The director variant: its served message — the discarded-prompt note riding the base —
  // paints verbatim too.
  const dir = await fireServeAnswer(liveRoot, "director");
  assert.equal(dir.served.captured.status, 200);
  assert.deepEqual(dir.flashes, [messageOf(dir.served.data)], "the director sentence verbatim");

  // The 409 not-live refusal: the wrapper shape rejects, and postAction's catch paints
  // flashError's "error: " form over the served error sentence.
  const miss = await fireServeAnswer(deadRoot, "feature");
  assert.equal(miss.served.captured.status, 409);
  assert.deepEqual(miss.served.data, NOT_LIVE_DOC);
  assert.deepEqual(miss.flashes, [NOT_LIVE_FLASH], "the wrapper's flash, verbatim");

  // The 400 bad-role refusal: the wrapper carries the served role sentence the same way.
  const bad = await fireServeAnswer(deadRoot, "bogus");
  assert.equal(bad.served.captured.status, 400);
  assert.deepEqual(bad.flashes, ["error: /api/abort failed: HTTP 400 — " + errorOf(bad.served.data)]);
});
