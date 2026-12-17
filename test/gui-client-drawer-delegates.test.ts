import test from "node:test";
import assert from "node:assert/strict";
import { drawerEnv, drawerScope, flush, type DrawerEnv, type DrawerEnvOpts } from "./helpers/gui-drawer-scope.js";

// The dashboard drawer's two delegate registrations (src/ui/gui/gui-client-drawer.ts's tail):
// the `input` and `click` listeners GUI_CLIENT_DRAWER_JS registers on $("drawer") at
// script-eval time — every transcript search, prompts toggle, change-stat toggle and row
// action typed or clicked inside #drawer arrives through them. This file fires the registered
// listeners across the arms the routing implements and pins where each routes: the
// transcriptgrep branch to setTranscriptGrep, an unknown id to nowhere, the prompts and
// change-stat lookups to their toggles with their early returns, and the rowaction lookup's
// dataset mapping (data-for absent to undefined, present to a number). The scrim's click, the
// two usage-branch input fires, and the callees' direct-call pins stay where they are, in
// test/gui-client-drawer.test.ts; this file is the drawer rig's multi-file pattern over the
// same shared rig (test/helpers/gui-drawer-scope.ts).

interface DrawerScope {
  toggleRole(role: string): void;
  openRoleId(): string | null;
}

/** A scope over the drawer with the given names, plus its env — the family's wrapper. */
function openDrawer(names: string[], opts: DrawerEnvOpts = {}): { scope: DrawerScope } & DrawerEnv {
  const env = drawerEnv(opts);
  return { scope: drawerScope<DrawerScope>(names, env.env), ...env };
}

/** The row-action button stub the clickClosest stand-in answers for "button.rowaction". */
interface RowBtnStub {
  dataset: Record<string, string | undefined>;
}

/** The file's two delegate overrides, with the mutables each arm moves: `active` is the data
 * selector clickClosest answers with the data-button stub (null answers none), `row` is the
 * row-action stub it answers for "button.rowaction" (null answers none), and `calls` records
 * each rowAction invocation's arguments array. The rig's defaults would answer nothing
 * (noopClickClosest) and record nothing, so no click arm could fire without them. */
function delegateStands() {
  const dataStub: RowBtnStub = { dataset: {} };
  const state = {
    active: null as string | null,
    row: null as RowBtnStub | null,
    calls: [] as unknown[][],
  };
  const overrides = {
    clickClosest: (_ev: unknown, selector: string): RowBtnStub | null =>
      selector === "button.rowaction" ? state.row : selector === state.active ? dataStub : null,
    rowAction: (action: unknown, role: unknown, forIndex: unknown): void => {
      state.calls.push([action, role, forIndex]);
    },
  };
  return { state, overrides };
}

/** Open the role drawer over the file's delegate stands with a null lastStatus — openRole
 * skips its status paints, and every delegate path reads openRoleId() only — then flush the
 * open's own loads and hand back the scope, the stands, and the jsonCalls baseline those
 * loads leave (the runs, diff, role and transcript asks the open fires). */
async function openRoleDrawer() {
  const stands = delegateStands();
  const t = openDrawer(["toggleRole", "openRoleId"], { overrides: stands.overrides });
  t.scope.toggleRole("clean");
  assert.equal(t.scope.openRoleId(), "clean");
  await flush();
  const baseline = [...t.jsonCalls];
  assert.deepEqual(baseline, [
    "/api/history?n=8&role=clean",
    "/api/diff?role=clean",
    "/api/role?role=clean",
    "/api/transcript?role=clean&n=200",
  ], `the open's own loads: ${baseline.join(", ")}`);
  return { ...t, stands: stands.state, baseline };
}

test("the transcriptgrep input branch trims the search and refetches the transcript with the grep param", async () => {
  const t = await openRoleDrawer();
  t.el("drawer").listeners["input"]!({ target: { id: "transcriptgrep", value: "  Leak " } });
  await flush();
  // The trim (inside setTranscriptGrep) and the URL assembly both ride the branch, and the
  // default { lines: [] } response paints the no-match muted line carrying the escaped grep.
  assert.deepEqual(t.jsonCalls.slice(t.baseline.length), ["/api/transcript?role=clean&n=200&grep=Leak"]);
  assert.match(t.paintedFor("transcript"), /No transcript entries match/);
  assert.match(t.paintedFor("transcript"), /Leak/);
});

test("an unknown target id routes the drawer's input listener nowhere", async () => {
  const t = await openRoleDrawer();
  t.el("drawer").listeners["input"]!({ target: { id: "drawerhead", value: "x" } });
  await flush();
  // A branch matching every id (or matching "drawerhead") would fetch or paint here.
  assert.deepEqual(t.jsonCalls.slice(t.baseline.length), []);
  assert.equal(t.el("note-usage").textContent, "");
  assert.equal(t.el("instructions-usage").textContent, "");
});

test("the prompts button arm flips the flag, relabels the button, and refetches with prompt=1", async () => {
  const t = await openRoleDrawer();
  t.stands.active = "button[data-transcript-prompts]";
  t.el("drawer").listeners["click"]!({ target: {} });
  await flush();
  assert.deepEqual(t.jsonCalls.slice(t.baseline.length), ["/api/transcript?role=clean&n=200&prompt=1"]);
  assert.equal(t.el("transcriptprompts").textContent, "Hide prompts");
  // The second fire keeps the selector active: a null answer would skip the delegate arm
  // whose flip back and relabel this half of the arm pins.
  t.el("drawer").listeners["click"]!({ target: {} });
  await flush();
  assert.deepEqual(t.jsonCalls.slice(t.baseline.length), [
    "/api/transcript?role=clean&n=200&prompt=1",
    "/api/transcript?role=clean&n=200",
  ]);
  assert.equal(t.el("transcriptprompts").textContent, "Show prompts");
});

test("the change-stat arm toggles the stat and refetches the diff with stat=1", async () => {
  const t = await openRoleDrawer();
  t.stands.active = "button[data-change-stat]";
  t.el("drawer").listeners["click"]!({ target: {} });
  await flush();
  // The drawerChangeStat flag reaches loadDrawerChange's URL build; the second fire (the
  // selector still active) toggles it back to the unstat'd ask.
  assert.deepEqual(t.jsonCalls.slice(t.baseline.length), ["/api/diff?stat=1&role=clean"]);
  t.el("drawer").listeners["click"]!({ target: {} });
  await flush();
  assert.deepEqual(t.jsonCalls.slice(t.baseline.length), ["/api/diff?stat=1&role=clean", "/api/diff?role=clean"]);
});

test("the rowaction arm maps the dataset: data-for absent to undefined, present to a number", async () => {
  const t = await openRoleDrawer();
  t.stands.row = { dataset: { action: "pause", role: "clean" } };
  t.el("drawer").listeners["click"]!({ target: {} });
  // The guard's contract: undefined, not Number(undefined)'s NaN, for a button without
  // data-for; Number("3"), not the string "3", for one with it. The rowaction arm is the
  // click listener's last lookup, synchronous — no fetch and no flush between the fires.
  t.stands.row = { dataset: { action: "open", role: "clean", for: "3" } };
  t.el("drawer").listeners["click"]!({ target: {} });
  assert.deepEqual(t.stands.calls, [["pause", "clean", undefined], ["open", "clean", 3]]);
});

test("both data-button arms return early, keeping one click from firing two handlers", async () => {
  const t = await openRoleDrawer();
  // The stand-in answers the active data selector and "button.rowaction" at once: a dropped
  // `return;` after either lookup would let the same click reach rowAction and redden here.
  t.stands.active = "button[data-transcript-prompts]";
  t.stands.row = { dataset: { action: "pause", role: "clean" } };
  t.el("drawer").listeners["click"]!({ target: {} });
  await flush();
  assert.deepEqual(t.jsonCalls.slice(t.baseline.length), ["/api/transcript?role=clean&n=200&prompt=1"]);
  assert.deepEqual(t.stands.calls, []);
  t.stands.active = "button[data-change-stat]";
  t.el("drawer").listeners["click"]!({ target: {} });
  await flush();
  assert.deepEqual(t.jsonCalls.slice(t.baseline.length), [
    "/api/transcript?role=clean&n=200&prompt=1",
    "/api/diff?stat=1&role=clean",
  ]);
  assert.deepEqual(t.stands.calls, []);
});
