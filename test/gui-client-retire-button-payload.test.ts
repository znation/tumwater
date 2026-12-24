// The dashboard's payload-to-render seam for the Disabled-roles card's two-click Retire
// button — the ask the control actually posts ({ path: "/api/retire", body: { role } }, via
// confirmRetire's postSetting in src/ui/gui/gui-client-settings-cards.ts) — fed into the very
// handleRetire the route table names (src/gui/gui-routes.ts's "POST /api/retire", reached by
// buildGuiRoutes' lookup key), over a seeded root, and the document that handler serves answered
// back into the rig so postSetting's news arm paints the served message verbatim as the flash and
// the refetch asks the card's own GET path. Each half is pinned in isolation elsewhere — the
// button's arm/post shape against hand-built replies (test/gui-client-settings.test.ts's
// confirmRetire pin), the boot delegate's click-to-confirmRetire(dataset.role) handoff (test/
// gui-client-boot-delegates.test.ts's retire arm), the served side over hand-built bodies
// (test/gui-retire.test.ts's three POST pins), the GET /api/retire list document joined into the
// card's paint (test/gui-client-settings-retire-payload.test.ts) — but no test before this fed
// the control's recorded ask into the handler or answered the served document back into the rig:
// a one-sided shape change leaves every suite green while the button deadens or paints "undefined"
// where the served sentence belongs — renaming the path in confirmRetire's postSetting call or in
// gui-routes.ts leaves the recorded ask and the route table disagreeing; renaming `role` in the
// body build or in readRoleBody's requireRole read posts a body the handler answers 400 "role
// required" on, removing nothing while the card flashes the fallback; renaming `message` in
// handleRetire's sendJson (or the news arm's read of it) degrades the flash to undefined, because
// the served-side pins deep-equal against their own handler and the client pin answers a
// hand-built literal, so both move with the rename. This file reddens instead. It creates one new
// test file: no src change and no existing test edited.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildGuiRoutes } from "../src/gui/gui-routes.js";
import { worktreePath } from "../src/paths.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { initializedWorktree, sh } from "./fixtures/repo-fixtures.js";
import { disableRole } from "./helpers/disable-role.js";
import { postRecorder, SETTINGS_REGIONS, clientScope, settingsStands, type RecordedAsk } from "./helpers/gui-client-scope.js";

/** The served document's shape, as handleRetire's sendJson builds it from retireRole's result. */
interface RetireDoc {
  ok: boolean;
  removed: string[];
  skipped: string[];
  message: string;
}

// The seed the retire tests use: initializedWorktree's improve worktree and branch are the
// leftovers the served document must carry; disableRole makes improve the leftover row so the
// enabled-role rail does not object.
async function seededRoot(): Promise<string> {
  const { root } = await initializedWorktree();
  disableRole(root, "improve");
  return root;
}

// Fire a recorded ask into the very handler the route table names: the ask's path is the
// table's "POST <path>" lookup key, so a rename on either side — confirmRetire's postSetting
// call or gui-routes.ts — reddens here.
async function throughRoute(root: string, ask: RecordedAsk): Promise<{ captured: { status?: number }; data: unknown }> {
  const routes = buildGuiRoutes(root, null);
  const handler = routes["POST " + ask.path];
  assert.ok(handler, `the route table names ${ask.path}`);
  const target = new URL("http://127.0.0.1" + ask.path);
  return captureJson((res) => handler(fakeReq(JSON.stringify(ask.body)), res, target));
}

// The settings rig test/gui-client-settings.test.ts's confirmRetire pin builds — the
// SETTINGS_REGIONS chain handing back confirmRetire — with an armed confirmSlot stand-in (the
// real card's two-click arm state), the pin's $ stubs for the five card ids, a getJson that
// records the paths the card asks for and dispatches on them, the postRecorder's postJson that
// records { path, body } and answers the mutable served document, and a showFlash recorder.
function retireRig(servedDocs: Record<string, unknown>): {
  confirmRetire(role: string): Promise<void>;
  asks: RecordedAsk[];
  flashes: string[];
  urls: string[];
  doc: { doc: unknown };
} {
  const els: Record<string, { innerHTML: string; dataset: Record<string, string> }> = {};
  for (const id of ["settings-view", "retirecard", "settingscard", "doctorbody", "briefcard"]) {
    els[id] = { innerHTML: "", dataset: {} };
  }
  const urls: string[] = [];
  const rec = postRecorder({ doc: { ok: true, message: "" } });
  let armedRole: string | null = null;
  const { confirmRetire } = clientScope<{ confirmRetire(role: string): Promise<void> }>(
    SETTINGS_REGIONS,
    ["confirmRetire"],
    {
      ...settingsStands,
      confirmSlot: () => ({
        armed: (r: string) => armedRole === r,
        arm: (r: string) => { armedRole = r; },
        disarm: () => { armedRole = null; },
      }),
      $: (id: string) => els[id],
      getJson: async (p: string) => { urls.push(p); return servedDocs[p]; },
      postJson: rec.postJson,
      showFlash: rec.showFlash,
    },
  );
  return { confirmRetire, asks: rec.asks, flashes: rec.flashes, urls, doc: rec.state };
}

// The first click arms the slot and posts nothing; the second disarms and posts the ask.
async function clickRetire(rig: ReturnType<typeof retireRig>, role = "improve"): Promise<void> {
  await rig.confirmRetire(role);
  await rig.confirmRetire(role);
}

test("the Retire button's recorded ask fires through the route table's handleRetire, and the served message paints verbatim", async () => {
  const root = await seededRoot();
  const rig = retireRig({ "/api/retire": { roles: [] } });

  // Pass one: drive the real control — the first click posts nothing, the second records the
  // ask. The path and body come from confirmRetire's own postSetting call; the role is the
  // argument the boot delegate's dataset read hands it.
  await rig.confirmRetire("improve");
  assert.deepEqual(rig.asks, [], "the first click arms and posts nothing");
  await rig.confirmRetire("improve");
  assert.deepEqual(rig.asks, [{ path: "/api/retire", body: { role: "improve" } }]);

  // Pass two: the recorded ask's own body through the very handler the route table names, over
  // the seeded root. The served document is what the handler's sendJson builds from retireRole:
  // the fixture's improve carries the worktree and branch (removed, in ARTIFACTS order) and no
  // merge ref or paused marker (skipped), and the message joins the removed artifacts' phrases
  // with "; " — "the worktree" and "the branch (tumwater/improve)" the CLI wording names.
  const served = await throughRoute(root, rig.asks[0]!);
  assert.equal(served.captured.status, 200);
  assert.deepEqual(served.data, {
    ok: true,
    removed: ["worktree", "branch"],
    skipped: ["mergeRef", "pausedMarker"],
    message: "removed the worktree; removed the branch (tumwater/improve)",
  } satisfies RetireDoc);
  // The recorded body really ran the core: the leftovers are gone on disk, so a body the
  // handler could not read (a renamed `role` field) cannot pass this arm.
  assert.equal(fs.existsSync(worktreePath(root, "improve")), false, "the worktree is gone");
  let branchGone = false;
  try {
    sh(root, "git", "rev-parse", "--verify", "tumwater/improve");
  } catch {
    branchGone = true;
  }
  assert.ok(branchGone, "the branch is gone");

  // Pass three: answer the served document itself back into the rig and fire the control again —
  // the flash is the served message verbatim (postSetting's news arm reads d.message), and the
  // fired act refetches the card's own GET path.
  rig.doc.doc = served.data;
  rig.flashes.length = 0;
  rig.urls.length = 0;
  await clickRetire(rig);
  assert.equal(rig.asks.length, 2, "the posted click records the ask again");
  assert.deepEqual(rig.asks[1], rig.asks[0], "the repeat posts the same ask");
  assert.deepEqual(rig.flashes, ["removed the worktree; removed the branch (tumwater/improve)"]);
  assert.deepEqual(rig.urls, ["/api/retire"], "the fired act refetches the card");
});

test("a repeat of the same Retire ask serves the nothing-to-remove wording and paints it", async () => {
  const root = await seededRoot();
  const rig = retireRig({ "/api/retire": { roles: [] } });

  // The same ask twice in a row, both fired at the route table's handler in order: the first
  // removes the leftovers, the second finds nothing left and answers the handler's own
  // nothing-to-remove sentence — `removed.length === 0` names the role, the wording the CLI's
  // retire render and test/gui-retire.test.ts's second POST pin both carry.
  await clickRetire(rig);
  const first = await throughRoute(root, rig.asks[0]!);
  assert.equal(first.captured.status, 200);
  assert.ok((first.data as RetireDoc).removed.length > 0, "the first pass removes the leftovers");
  const repeat = await throughRoute(root, rig.asks[0]!);
  assert.equal(repeat.captured.status, 200);
  assert.deepEqual(repeat.data, {
    ok: true,
    removed: [],
    skipped: ["worktree", "branch", "mergeRef", "pausedMarker"],
    message: "nothing to remove for role improve",
  } satisfies RetireDoc);

  // The served repeat document answered back into the rig paints as the flash — the button
  // stays clickable after the retirement and still reports the served sentence, never undefined.
  rig.doc.doc = repeat.data;
  rig.flashes.length = 0;
  await clickRetire(rig);
  assert.deepEqual(rig.flashes, ["nothing to remove for role improve"]);
});
