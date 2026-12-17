// The dashboard's replay repaint seam — GUI_CLIENT_BOOT_JS's
// `function rerender()` statement: the `if (!lastStatus) return;` guard,
// the Team and Pending view dispatch arms, and the
// `drawer && drawer.kind === "role"` replay arm. No test fired this
// statement — the roles and payload rigs pass `{ rerender: () => {} }`
// stand-ins and test/gui-client.test.ts records the call without firing
// the body — so an inverted guard paints over a dead frame, a dropped
// dispatch arm leaves a view stale after a roles interaction, and a
// broken drawer kind guard repaints the role drawer over an entry or
// prompt drawer, with every suite green. This file joins the statement to
// the repaints it drives the way test/gui-client-boot-refresh.test.ts
// lifts refresh: it extracts the statement from the boot blob, declares
// the blob's three state lets in a new Function scope, injects the four
// renderer recorders, and fires rerender over seeded states — pinning the
// no-data no-op, the per-view dispatch, the role-drawer replay behind its
// kind guard, and the drawer arm's independence from the active view. It
// edits no src file.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_BOOT_JS } from "../src/ui/gui/gui-client-boot.js";

/** The rerender statement — the boot blob's one `function rerender() {`,
 * extracted anchored on that unique opener and closing non-greedily at the
 * first `\n  }` (the body holds no nested two-space close, so the match
 * lands on the statement's own close). The statement sits outside the
 * blob's only marked region (view-routing:start/end). A rename or reformat
 * that loses the match leaves this empty and the rig's assert reddens the
 * way the refresh rig's does. */
const RERENDER =
  (/function rerender\(\) \{[\s\S]*?\n  \}/.exec(GUI_CLIENT_BOOT_JS))?.[0] ?? "";

/** The four renderers the statement calls, in dispatch order: the Team
 * view's renderer, the two Pending panels, and the role drawer's. */
const RENDERER_NAMES = [
  "renderTeam", "renderPendingQueue", "renderPendingReviews", "renderRoleDrawer",
] as const;

type RendererName = (typeof RENDERER_NAMES)[number];

/** One fired rerender's record: the renderer's name and the status object
 * it received. The arms also assert each frame against the seeded marker
 * by identity, so a replay that copied the frame fails. */
type Call = [RendererName, unknown];

/** The state to seed before firing: the blob's three state lets. */
interface Seed {
  lastStatus?: unknown;
  activeView?: string;
  drawer?: unknown;
}

interface RerenderRig {
  rerender(): void;
  calls: Call[];
}

/** Builds the rig: the extracted statement alone in one new Function scope
 * below the blob's three state lets (lastStatus and activeView in
 * src/ui/gui/gui-client.ts's shared block, drawer in
 * src/ui/gui/gui-client-drawer.ts) — declared there because a new Function
 * parameter re-binds on every call and could not carry state across fires —
 * with the statement's four renderer names as parameters, each a recorder
 * pushing its name and the frame it received into one shared log. Firing
 * is synchronous: rerender holds no await and the recorders return
 * undefined. The seed applies through the scope's own setters, mirroring
 * the refresh rig's setView. */
function buildRig(seed: Seed = {}): RerenderRig {
  assert.ok(RERENDER.length > 0, "no rerender statement found in GUI_CLIENT_BOOT_JS");
  const calls: Call[] = [];
  const recorders = RENDERER_NAMES.map((name) => (frame: unknown) => {
    calls.push([name, frame]);
  });
  const body = `
let lastStatus = null;
let activeView = "team";
let drawer = null;
${RERENDER}
return {
  rerender,
  setLastStatus: (status) => { lastStatus = status; },
  setView: (view) => { activeView = view; },
  setDrawer: (value) => { drawer = value; },
};`;
  const run = new Function(...RENDERER_NAMES, body) as (
    ...args: unknown[]) => {
    rerender: () => void;
    setLastStatus: (status: unknown) => void;
    setView: (view: string) => void;
    setDrawer: (value: unknown) => void;
  };
  const scope = run(...recorders);
  scope.setLastStatus(seed.lastStatus ?? null);
  scope.setView(seed.activeView ?? "team");
  scope.setDrawer(seed.drawer ?? null);
  return { rerender: scope.rerender, calls };
}

test("no lastStatus paints nothing", () => {
  const rig = buildRig();
  rig.rerender();
  assert.deepEqual(rig.calls, [], "the !lastStatus guard holds before the first frame");
});

test("the Team view replays the last good frame into renderTeam alone", () => {
  const marker = { eventItems: [{ ts: 1, type: "merge", source: "x" }] };
  const rig = buildRig({ lastStatus: marker, activeView: "team" });
  rig.rerender();
  assert.deepEqual(rig.calls, [["renderTeam", marker]]);
  assert.strictEqual(rig.calls[0]?.[1], marker, "the frame is the seeded object by identity");
});

test("the Pending view replays into both pending renderers", () => {
  const marker = { eventItems: [] };
  const rig = buildRig({ lastStatus: marker, activeView: "pending" });
  rig.rerender();
  assert.deepEqual(rig.calls, [
    ["renderPendingQueue", marker],
    ["renderPendingReviews", marker],
  ]);
  for (const call of rig.calls) {
    assert.strictEqual(call[1], marker, "each pending panel receives the seeded frame");
  }
});

test("an open role drawer replays the frame alongside the view", () => {
  const marker = { eventItems: [] };
  const rig = buildRig({
    lastStatus: marker,
    activeView: "team",
    drawer: { kind: "role", role: "feature" },
  });
  rig.rerender();
  assert.deepEqual(rig.calls, [
    ["renderTeam", marker],
    ["renderRoleDrawer", marker],
  ]);
  for (const call of rig.calls) {
    assert.strictEqual(call[1], marker, "the view and drawer replays share one frame");
  }
});

test("the drawer arm is gated on kind and independent of the active view", () => {
  const marker = { eventItems: [] };
  const silentDrawers: unknown[] = [
    null,
    { kind: "entry", file: "PLANS.md", index: 1 },
    { kind: "prompt", role: "feature", file: "PLANS.md" },
  ];
  for (const drawer of silentDrawers) {
    const rig = buildRig({ lastStatus: marker, activeView: "team", drawer });
    rig.rerender();
    assert.deepEqual(
      rig.calls, [["renderTeam", marker]],
      `a ${JSON.stringify(drawer)} drawer repaints no role drawer`,
    );
  }
  const historyRig = buildRig({
    lastStatus: marker,
    activeView: "history",
    drawer: { kind: "role", role: "feature" },
  });
  historyRig.rerender();
  assert.deepEqual(
    historyRig.calls, [["renderRoleDrawer", marker]],
    "the drawer arm replays whatever the active view is",
  );
  assert.strictEqual(historyRig.calls[0]?.[1], marker);
});
