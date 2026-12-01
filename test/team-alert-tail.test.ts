import test from "node:test";
import assert from "node:assert/strict";
import { buildTailAlerts } from "../src/ui/team-alert-tail.js";
import type { OrphanAlert } from "../src/ui/status-payload.js";

// team-alert-tail.ts's buildTailAlerts: the orphans banner then the stopped-team banner, in
// that order. Both arms are pinned here; the shared actions helper is pinned by
// team-alert-shared.test.ts.

test("a stopped team raises the gray stopped banner with the start command", () => {
  const alerts = buildTailAlerts({ snap: { running: false }, orphans: null });
  assert.deepEqual(alerts.map((a) => [a.key, a.tone]), [["stopped", "gray"]]);
  assert.equal(alerts[0]?.title, "tumwater is not running — start it with `tumwater start`");
  assert.deepEqual(alerts[0]?.actions, [{ label: "Copy the command", act: "copy", arg: "tumwater start" }]);
});

test("a running team with no orphans raises nothing", () => {
  assert.deepEqual(buildTailAlerts({ snap: { running: true }, orphans: null }), []);
});

test("orphaned processes raise the amber orphans banner before the stopped one", () => {
  const orphan: OrphanAlert = {
    count: 3,
    pids: [11, 12, 13],
    firstSeenAt: Date.now() - 2 * 3_600_000,
    detail: "3 orphaned processes (PPID 1): pid 11 — nothing reaps these",
  };
  const alerts = buildTailAlerts({ snap: { running: false }, orphans: orphan });
  assert.deepEqual(alerts.map((a) => a.key), ["orphans", "stopped"]);
  assert.equal(alerts[0]?.tone, "amber");
  assert.equal(alerts[0]?.title, "3 orphaned processes are burning CPU (PPID 1)");
  assert.equal(alerts[0]?.detail, orphan.detail);
  assert.deepEqual(alerts[0]?.actions, []);
  assert.equal(alerts[1]?.key, "stopped");
});

test("a single orphan uses the singular wording", () => {
  const orphan: OrphanAlert = { count: 1, pids: [7], firstSeenAt: Date.now(), detail: "1 orphaned process" };
  const [alert] = buildTailAlerts({ snap: { running: true }, orphans: orphan });
  assert.equal(alert?.title, "1 orphaned process is burning CPU (PPID 1)");
});

test("a null orphan raises no orphans banner on a running team", () => {
  assert.deepEqual(buildTailAlerts({ snap: { running: true }, orphans: null }), []);
});
