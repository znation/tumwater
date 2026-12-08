/** test/paseo-status.test.ts — the pure status-row builder over fabricated facts (badge tones,
 * the usage balance), plus the async collector over real temp checkouts: `none` for a directory
 * with no `tumwater.json`, `down` for an initialized checkout with no team, `running` for a fake
 * running orchestrator, `elsewhere` naming the lease holder, and the paused marker flipping both
 * the flag and the badge. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { buildStatusRow, collectStatusRow, type PaseoStatusFacts } from "../src/paseo/paseo-status.js";
import { tmpdir, initializedRepo, gitInit } from "./fixtures/repo-fixtures.js";
import { writeOrchestratorInfo } from "../src/team/team-orchestrator-info.js";
import { writeJsonAtomic } from "../src/files/json-files.js";
import { guiAddressPath, teamLeasePath, pausedPath } from "../src/paths.js";
import { pauseTeam } from "../src/team/team-state.js";
import { BUDGET_WARNING_FRACTION } from "../src/budget/budget.js";
import { dayAt } from "../src/text/datetime.js";

const NOW = new Date(2026, 11, 7, 12, 0, 0);

function facts(over: Partial<PaseoStatusFacts> = {}): PaseoStatusFacts {
  return {
    cwd: "/repo",
    toplevel: "/repo",
    state: "down",
    liveness: null,
    branch: "main",
    paused: false,
    questions: 0,
    mainRed: false,
    spentUsd: 0,
    capUsd: 0,
    subscriptionWindows: [],
    now: NOW,
    ...over,
  };
}

test("the spend badge tone follows the 80% warning and the cap", () => {
  const cap = 100;
  const toneAt = (spentUsd: number) => {
    const badge = buildStatusRow(facts({ spentUsd, capUsd: cap })).badges.find((b) => b.icon === "dollar-sign");
    assert.ok(badge !== undefined, "a standing cap always carries the spend badge");
    return badge.tone;
  };
  assert.equal(toneAt(cap * 0.79), "muted");
  assert.equal(toneAt(cap * BUDGET_WARNING_FRACTION), "warning");
  assert.equal(toneAt(cap), "danger");
  // No cap: no spend badge at all (a cap of 0 disables the budget).
  assert.equal(buildStatusRow(facts({ capUsd: 0 })).badges.some((b) => b.icon === "dollar-sign"), false);
});

test("the usage balance's used/limit equal the spend and the cap", () => {
  const row = buildStatusRow(facts({ spentUsd: 12.5, capUsd: 50 }));
  const balance = row.usage.balances[0]!;
  assert.equal(balance.label, "Today's spend");
  assert.equal(balance.unit, "usd");
  assert.equal(balance.used, 12.5);
  assert.equal(balance.limit, 50);
  assert.equal(balance.remaining, 37.5);
  assert.equal(balance.resetsAt, dayAt(-1, NOW).getTime());
});

test("the subscription window becomes a usage window with its percent and reset", () => {
  const row = buildStatusRow(
    facts({
      subscriptionWindows: [
        {
          backend: "claude",
          label: "Claude",
          windows: [],
          primary: { status: "ok", resetsAt: 1234, utilization: 0.64, observedAt: 0, type: "five_hour" },
        },
      ],
    }),
  );
  assert.deepEqual(row.usage.windows, [{ label: "Claude 5h", usedPct: 64, resetsAt: 1234 }]);
});

test("state badges: paused wins, then the liveness state, and none shows nothing", () => {
  const labels = (over: Partial<PaseoStatusFacts>) =>
    buildStatusRow(facts(over)).badges.map((b) => `${b.icon}:${b.tone}`);
  assert.deepEqual(labels({}), ["circle-slash:danger"]);
  assert.deepEqual(labels({ state: "running" }), ["activity:success"]);
  assert.deepEqual(labels({ state: "restarting" }), ["refresh-cw:warning"]);
  assert.deepEqual(labels({ state: "elsewhere" }), ["server:muted"]);
  assert.deepEqual(labels({ paused: true }), ["pause:warning"]);
  assert.deepEqual(labels({ state: "none" }), []);
  // The red-main and questions badges join the state badge.
  assert.deepEqual(labels({ mainRed: true, questions: 2 }), [
    "circle-slash:danger",
    "alert-triangle:danger",
    "help-circle:info",
  ]);
});

test("an elsewhere row names the lease holder", () => {
  const row = buildStatusRow(
    facts({
      state: "elsewhere",
      liveness: { state: "elsewhere", root: "/other", branch: "dev", pid: 42 },
    }),
  );
  assert.deepEqual(row.elsewhere, { checkout: "/other", branch: "dev" });
});

test("buildStatusRow passes the collector's dashboardUrl verdict through, null when absent", () => {
  assert.equal(
    buildStatusRow(facts({ dashboardUrl: "http://127.0.0.1:7180/" })).dashboardUrl,
    "http://127.0.0.1:7180/",
  );
  assert.equal(buildStatusRow(facts({})).dashboardUrl, null);
});

test("collectStatusRow: dashboardUrl only for a live loopback tokenless bind", async () => {
  const repo = await initializedRepo();
  const recordPath = guiAddressPath(repo);
  const record = (over: Record<string, unknown>) =>
    writeJsonAtomic(recordPath, {
      host: "127.0.0.1",
      port: 7180,
      token: false,
      pid: process.pid,
      ...over,
    });

  // No record: no URL.
  assert.equal((await collectStatusRow(repo, NOW)).dashboardUrl, null);

  record({});
  assert.equal((await collectStatusRow(repo, NOW)).dashboardUrl, "http://127.0.0.1:7180/");

  // A token gates the routes, and a token never goes in a URL.
  record({ token: true });
  assert.equal((await collectStatusRow(repo, NOW)).dashboardUrl, null);

  // The all-interfaces bind is network-facing, not this machine's URL.
  record({ host: "*" });
  assert.equal((await collectStatusRow(repo, NOW)).dashboardUrl, null);

  // A SIGKILL'd dashboard leaves its record behind: a dead pid is a dead port.
  const deadPid = spawnSync(process.execPath, ["-e", ""]).pid;
  record({ pid: deadPid });
  assert.equal((await collectStatusRow(repo, NOW)).dashboardUrl, null);

  // A torn record reads the same way a missing one does: no data, never an error.
  fs.writeFileSync(recordPath, "{not json");
  assert.equal((await collectStatusRow(repo, NOW)).dashboardUrl, null);
});

test("collectStatusRow: none without tumwater.json, down when the team is stopped", async () => {
  // A plain non-git temp directory answers none.
  const plain = tmpdir("paseo-none-");
  const noneRow = await collectStatusRow(plain, NOW);
  assert.equal(noneRow.state, "none");
  assert.equal(noneRow.toplevel, null);
  assert.deepEqual(noneRow.badges, []);

  // An initialized checkout with no team answers down.
  const repo = await initializedRepo();
  const downRow = await collectStatusRow(repo, NOW);
  assert.equal(downRow.state, "down");
  // The toplevel comes back canonicalized (macOS `/var` → `/private/var`), so compare realpaths.
  assert.equal(downRow.toplevel, fs.realpathSync(repo));
  assert.equal(downRow.branch, "main");
});

test("collectStatusRow: a git toplevel with no tumwater.json answers uninitialized", async () => {
  // A git repo, but never `tumwater init`'d: the row says the checkout is uninitialized and
  // reads nothing else (no branch, no budget, no badges).
  const repo = tmpdir("paseo-uninit-");
  gitInit(repo);
  const row = await collectStatusRow(repo, NOW);
  assert.equal(row.state, "uninitialized");
  assert.equal(row.toplevel, fs.realpathSync(repo));
  assert.equal(row.branch, null);
  assert.deepEqual(row.badges, []);
  assert.equal(row.usage.balances.length, 1); // the shape stands; the figures are all zero
  assert.equal(row.usage.balances[0]!.limit, 0);
});

test("collectStatusRow: a fake running orchestrator answers running", async () => {
  const repo = await initializedRepo();
  writeOrchestratorInfo(repo, { pid: process.pid, startedAt: Date.now(), roles: [] });
  const row = await collectStatusRow(repo, NOW);
  assert.equal(row.state, "running");
  assert.equal(row.badges[0]?.icon, "activity");
});

test("collectStatusRow: a lease held by another checkout answers elsewhere", async () => {
  const repo = await initializedRepo();
  const lease = teamLeasePath(repo);
  assert.ok(lease !== undefined, "the fixture repo has a git dir to lease");
  writeJsonAtomic(lease, {
    root: "/somewhere/else",
    branch: "main",
    supervisorPid: process.pid,
    startedAt: Date.now(),
  });
  const row = await collectStatusRow(repo, NOW);
  assert.equal(row.state, "elsewhere");
  assert.deepEqual(row.elsewhere, { checkout: "/somewhere/else", branch: "main" });
});

test("collectStatusRow: the paused marker sets paused and the paused badge", async () => {
  const repo = await initializedRepo();
  assert.equal(pauseTeam(repo), true);
  const row = await collectStatusRow(repo, NOW);
  assert.equal(row.paused, true);
  const paused = row.badges.find((b) => b.icon === "pause");
  assert.deepEqual(paused, {
    icon: "pause",
    label: "team paused",
    tone: "warning",
    accessibilityLabel: "The team is paused",
  });
  fs.rmSync(pausedPath(repo));
});
