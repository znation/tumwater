// Pins docs/config.md's opening-paragraph prose claims to the code they cite: the
// maintenancePerWorkMerge default and floor, the disk hold and reclaim defaults with the
// recovery hysteresis, the idle-reclaim window and its hourly cadence, the 80% budget
// warning, notify's once-a-minute paging gap and the `merge_failed` test event, the
// quietHours director exemption, the 1–8 instance range with default 3, and the per-role
// `minRunIntervalSeconds` catalog. The key tables are pinned by test/config-doc.test.ts;
// this file only reads the prose.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { defaultConfig } from "../src/config/config.js";
import { MAINTENANCE_DAILY_FLOOR } from "../src/gates/maintenance-quota-gates.js";
import { DISK_HOLD_HYSTERESIS_GB } from "../src/gates/disk-gates.js";
import { BUDGET_WARNING_FRACTION } from "../src/budget/budget.js";
import { NOTIFY_MIN_GAP_MS } from "../src/events/event-notify.js";
import { NOTIFY_TEST_TYPE } from "../src/events/notify-test.js";
import { HOUR_MS } from "../src/text/datetime.js";
import { roleQuietHeldRoles } from "../src/scheduling/quiet-hours.js";
import { DEFAULT_INSTANCES } from "../src/roles/runner-ids.js";
import { validateConfig } from "../src/config/config-validation.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));
// The prose wraps across lines; collapse whitespace so each claim is one searchable string.
const DOC = fs.readFileSync(path.join(ROOT, "docs/config.md"), "utf8").replace(/\s+/g, " ");

/** The first capture group of a required match, failing by name when the doc sentence is gone. */
function quoted(label: string, pattern: RegExp): string {
  const m = pattern.exec(DOC);
  assert.ok(m, `docs/config.md no longer contains ${label}: /${pattern.source}/`);
  return m[1] as string;
}

test("the maintenance quota prose matches defaultConfig and MAINTENANCE_DAILY_FLOOR", () => {
  const ratio = Number(quoted("the maintenance ratio", /`maintenancePerWorkMerge` ratio \(default (\d+)/));
  const floor = Number(quoted("the maintenance floor", /plus a floor of (\d+)/));
  assert.equal(ratio, defaultConfig().maintenancePerWorkMerge);
  assert.equal(floor, MAINTENANCE_DAILY_FLOOR);
});

test("the disk hold prose matches defaultConfig().diskHoldGB and DISK_HOLD_HYSTERESIS_GB", () => {
  const hold = Number(quoted("the disk hold default", /`diskHoldGB` free-space floor \(default (\d+)/));
  const hysteresis = Number(quoted("the recovery hysteresis", /recovers (\d+) GB above it/));
  assert.equal(hold, defaultConfig().diskHoldGB);
  assert.equal(hysteresis, DISK_HOLD_HYSTERESIS_GB);
});

test("the pressure reclaim prose matches defaultConfig().diskReclaimGB", () => {
  const reclaim = Number(
    quoted("the pressure reclaim default", /`diskReclaimGB` pressure-reclaim threshold \(default (\d+)/),
  );
  assert.equal(reclaim, defaultConfig().diskReclaimGB);
});

test("the idle reclaim prose matches defaultConfig().worktreeIdleReclaimHours and HOUR_MS", () => {
  const hours = Number(quoted("the idle reclaim default", /`worktreeIdleReclaimHours` window \(default (\d+)/));
  assert.equal(hours, defaultConfig().worktreeIdleReclaimHours);
  // The doc's "an hourly pass" is pollIdle's throttle: one pass armed per HOUR_MS.
  assert.ok(DOC.includes("an hourly pass"), "docs/config.md must describe the hourly idle pass");
  assert.equal(HOUR_MS, 60 * 60 * 1000);
});

test("the budget warning prose matches BUDGET_WARNING_FRACTION", () => {
  const pct = Number(quoted("the budget warning", /a budget warning at (\d+)% of the cap/));
  assert.equal(pct, BUDGET_WARNING_FRACTION * 100);
});

test("the notify prose matches NOTIFY_MIN_GAP_MS and NOTIFY_TEST_TYPE", () => {
  assert.ok(
    DOC.includes("pages at most once a minute"),
    "docs/config.md must describe the once-a-minute paging gap",
  );
  assert.equal(NOTIFY_MIN_GAP_MS / 60_000, 1);
  const sent = quoted("the notify test event", /`tumwater notify --test` sends `([a-z_]+)`/);
  assert.equal(sent, NOTIFY_TEST_TYPE);
});

test("the quietHours prose's director exemption matches roleQuietHeldRoles", () => {
  assert.ok(
    DOC.includes("(the director is exempt)"),
    "docs/config.md must state the director exemption",
  );
  // A noon inside a 00:00-23:59 window: the director is skipped, any other role is held.
  const now = new Date(2026, 0, 1, 12, 0, 0);
  const perRole = { director: "00:00-23:59", feature: "00:00-23:59" };
  assert.deepEqual(roleQuietHeldRoles(perRole, ["director"], now), []);
  assert.deepEqual(roleQuietHeldRoles(perRole, ["feature"], now), ["feature"]);
});

test("the instance prose matches DEFAULT_INSTANCES and validateConfig's INSTANCE_COUNT rule", () => {
  const lo = Number(quoted("the instance range lower bound", /may each run (\d+)–8 parallel instances/));
  const hi = Number(quoted("the instance range upper bound", /may each run 1–(\d+) parallel instances/));
  const def = Number(quoted("the instance default", /its own branch and state; default (\d+)/));
  assert.equal(lo, 1);
  assert.equal(hi, 8);
  assert.equal(def, DEFAULT_INSTANCES);
  const withInstances = (n: number, role = "feature") =>
    validateConfig({
      ...defaultConfig(),
      roles: { ...defaultConfig().roles, [role]: { ...defaultConfig().roles[role]!, instances: n } },
    });
  assert.doesNotThrow(() => withInstances(1));
  assert.doesNotThrow(() => withInstances(8));
  assert.throws(() => withInstances(0), /1 to 8/);
  assert.throws(() => withInstances(9), /1 to 8/);
  assert.throws(() => withInstances(2, "qa"), /only valid for feature and bugfix/);
});

test("the per-role minRunIntervalSeconds row matches defaultConfig().roles", () => {
  // The role-table row (the one with "for <role>" groups), not the top-level table's `20` row.
  const row = quoted("the minRunIntervalSeconds row", /\| `minRunIntervalSeconds` \| (`[^|]*for[^|]*) \|/);
  // Parse "`3600` for plan and organize, `1800` for readme, …" into role → seconds.
  const doc: Record<string, number> = {};
  const groups = row.matchAll(/`(\d+)` for ((?:[^,`]|,(?! `))+)/g);
  for (const g of groups) {
    const seconds = Number(g[1]);
    for (const role of (g[2] as string).split(", otherwise")[0]!.split(/, | and /)) {
      doc[role.trim()] = seconds;
    }
  }
  const code: Record<string, number> = {};
  for (const [id, entry] of Object.entries(defaultConfig().roles)) {
    if (entry?.minRunIntervalSeconds !== undefined) code[id] = entry.minRunIntervalSeconds;
  }
  assert.deepEqual(doc, code);
});
