import test from "node:test";
import assert from "node:assert/strict";
import { buildTailAlerts } from "../src/ui/team-alert-tail.js";
import type { OrphanAlert } from "../src/ui/status-payload.js";
import { elsewhereRefusal, restartingRefusal, teamLiveness } from "../src/team/team-liveness.js";
import { teamLeasePath } from "../src/paths.js";
import { writeJsonFile } from "../src/files/json-files.js";
import { makeRepo, worktreeAt } from "./fixtures/repo-fixtures.js";

// The two lease readings, built the way test/team-liveness.test.ts builds them: a fixture
// repo's shared lease seeded with a live pid (this process) naming another linked worktree
// (`elsewhere`) or this checkout (`restarting`), read back through teamLiveness.
function seedLease(root: string, leaseRoot: string): void {
  const file = teamLeasePath(root);
  assert.notEqual(file, undefined, "a makeRepo'd repo has a shared git dir");
  writeJsonFile(file!, { root: leaseRoot, branch: "main", supervisorPid: process.pid, startedAt: Date.now() });
}

test("an elsewhere lease replaces the stopped banner with the start guard's refusal sentence", () => {
  const repo = makeRepo();
  const wt = worktreeAt(repo, "lease-elsewhere");
  seedLease(repo, wt);
  const live = teamLiveness(repo);
  assert.equal(live.state, "elsewhere");
  const alerts = buildTailAlerts({ snap: { running: false }, orphans: null, liveness: live });
  assert.deepEqual(alerts.map((a) => [a.key, a.tone]), [["elsewhere", "gray"]]);
  assert.equal(alerts[0]?.title, elsewhereRefusal(live));
  assert.match(alerts[0]?.detail ?? "", /another checkout/);
  assert.deepEqual(alerts[0]?.actions, []);
});

test("a restarting lease replaces the stopped banner with the restarting refusal sentence", () => {
  const repo = makeRepo();
  seedLease(repo, repo);
  const live = teamLiveness(repo);
  assert.equal(live.state, "restarting");
  const alerts = buildTailAlerts({ snap: { running: false }, orphans: null, liveness: live });
  assert.deepEqual(alerts.map((a) => [a.key, a.tone]), [["restarting", "gray"]]);
  assert.equal(alerts[0]?.title, restartingRefusal(live));
  assert.deepEqual(alerts[0]?.actions, []);
});

test("a down reading with no lease keeps the stopped banner", () => {
  const repo = makeRepo();
  const live = teamLiveness(repo);
  assert.equal(live.state, "down");
  const alerts = buildTailAlerts({ snap: { running: false }, orphans: null, liveness: live });
  assert.deepEqual(alerts.map((a) => a.key), ["stopped"]);
  assert.equal(alerts[0]?.title, "tumwater is not running — start it with `tumwater start`");
});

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
