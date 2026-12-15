import { requestWake } from "../src/operator/operator-intent.js";
import { sleep } from "./helpers/wait.js";
import test from "node:test";
import { readJson, readScheduledWakes } from "./helpers/json-read.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  cmdAbort,
  cmdPause,
  cmdReclaim,
  cmdResetCounters,
  cmdRestart,
  cmdResume,
  cmdStop,
  cmdWake,
} from "../src/cli/cli-operator-commands.js";
import { pidAlive, signalOrchestrator } from "../src/process/process.js";
import { defaultConfig } from "../src/config/config.js";
import { PAUSE_REASON_MAX, scheduleStop } from "../src/team/team-state.js";
import { writeJsonAtomic, writeJsonFile } from "../src/files/json-files.js";
import { DIRECTOR_ROLE } from "../src/roles/roles.js";
import { runnerIds } from "../src/roles/runner-ids.js";
import { configPath } from "../src/paths.js";
import { ROLE_VALUE_ERROR } from "../src/cli/cli-args.js";
import { freshRunnerState, saveRunnerState } from "../src/runner/runner-state.js";
import { loadRunnerState } from "../src/runner/runner-state-load.js";
import {
  abortRequestPath,
  pausedPath,
  statePath,
  pausedRolesPath,
  reclaimRequestPath,
  resetRequestPath,
  restartRequestPath,
  scheduledStopPath,
  wakeRequestPath,
  worktreeUsePath,
} from "../src/paths.js";
import { makeRepo, sh, tmpdir, worktreeAt, writeMalformedJson } from "./fixtures/repo-fixtures.js";
import { errnoError } from "./helpers/fs-faults.js";
import { writeOrchestratorMarker } from "./fixtures/log-fixtures.js";
import { ensureParentDir } from "../src/files/files.js";
import { attemptAsync, expectFailAsync, expectOkAsync as expectOk } from "./helpers/exit-capture.js";
import { spawnLiveChild, stopChild } from "./helpers/child-process.js";
import { cli } from "./helpers/cli-harness.js";
import { initProject } from "../src/init/init.js";
import { helpTopic } from "../src/cli/cli-help.js";
import { oneLine } from "./helpers/oracles.js";
import { assertFieldListDrift } from "./helpers/field-list-drift.js";

/** Producer-side tests for the operator-intent protocol (src/operator/operator-intent.ts, with the
 * CLI command layer in src/cli/cli-operator-commands.ts). Its
 * consumer half is pinned in operator-requests.test.ts; until now these five CLI commands
 * were only exercised by spawning the real binary (test/cli.test.ts), which cannot assert
 * the marker contents or the untouched scheduling fields in-process. */

/** Mark a harness live for orchestratorAlive: its info file names a pid that is provably alive
 * (this test process). */
function markLive(root: string): void {
  writeOrchestratorMarker(root, []);
}

// --- reset-counters ---

test("cmdResetCounters with --role zeroes that role's counters and preserves its schedule", async () => {
  const root = tmpdir();
  saveRunnerState(root, {
    ...freshRunnerState("coverage"),
    runs: 9,
    commits: 4,
    generatedTokens: 1200,
    peakContextTokens: 900,
    totalCostUsd: 3.5,
    nextRunAt: 12_345,
    backoffSeconds: 60,
    lastMainHead: "abc",
  });
  const { stdout } = await expectOk(() => cmdResetCounters(root, ["--role", "coverage"]));
  assert.match(stdout, /counters reset for coverage/);
  const after = loadRunnerState(root, "coverage");
  assert.equal(after.runs, 0);
  assert.equal(after.commits, 0);
  assert.equal(after.generatedTokens, 0);
  assert.equal(after.peakContextTokens, 0);
  assert.equal(after.totalCostUsd, 0);
  // Scheduling and wake tracking are deliberately untouched.
  assert.equal(after.nextRunAt, 12_345);
  assert.equal(after.backoffSeconds, 60);
  assert.equal(after.lastMainHead, "abc");
  const marker = readJson<Record<string, unknown>>(resetRequestPath(root));
  assert.deepEqual(marker["roles"], ["coverage"]);
  assert.equal(typeof marker["at"], "number");
});

test("cmdResetCounters without --role targets every role in the config", async () => {
  const root = tmpdir();
  const roles = [...new Set([...Object.keys(defaultConfig().roles), ...runnerIds(defaultConfig())])];
  saveRunnerState(root, { ...freshRunnerState("coverage"), runs: 5 });
  const { stdout } = await expectOk(() => cmdResetCounters(root, []));
  assert.deepEqual(readJson<Record<string, unknown>>(resetRequestPath(root))["roles"], roles);
  assert.equal(loadRunnerState(root, "coverage").runs, 0);
  assert.ok(stdout.startsWith("counters reset for "));
});

test("bare cmdResetCounters offline zeroes an instance runner's counters too", async () => {
  const root = tmpdir();
  // feature-2 is an instance runner: the dashboards show it as its own row, so the bare form
  // must reach its state file, not only the base role's.
  saveRunnerState(root, { ...freshRunnerState("feature-2"), runs: 7, commits: 2, totalCostUsd: 1.5 });
  await expectOk(() => cmdResetCounters(root, []));
  const after = loadRunnerState(root, "feature-2");
  assert.equal(after.runs, 0);
  assert.equal(after.commits, 0);
  assert.equal(after.totalCostUsd, 0);
  const roles = readJson<Record<string, unknown>>(resetRequestPath(root))["roles"] as string[];
  assert.ok(roles.includes("feature-2"));
});

// The offline `--role <base>` arm writes the state files itself, so it must fan a base id out
// through the same family the live consumer reaches by baseRole (INV-AQ1): every runner id the
// config says should exist, and only those that already have a state file.
/** A team with only `feature` enabled at two instances: runnerIds yields feature, feature-2,
 * feature-3, feature-4 (RUNNERS_PER_INSTANCE=2), so the family is deterministic. feature-3 is
 * deliberately left with no state file. */
function instanceFamilyRoot(): string {
  const root = tmpdir();
  const cfg = defaultConfig();
  for (const id of Object.keys(cfg.roles)) if (id !== "feature") cfg.roles[id]!.enabled = false;
  cfg.roles.feature = { enabled: true, instances: 2 };
  writeJsonFile(configPath(root), cfg);
  return root;
}

/** Seed one runner's state with nonzero counters AND a sleeping schedule. */
function seedDirty(root: string, id: string): void {
  saveRunnerState(root, {
    ...freshRunnerState(id),
    runs: 7,
    commits: 2,
    generatedTokens: 30_000,
    totalCostUsd: 1.5,
    backoffSeconds: 600,
    nextRunAt: Date.now() + 600_000,
  });
}

test("offline reset-counters --role <base> zeroes every instance runner's counters too", async () => {
  const root = instanceFamilyRoot();
  for (const id of ["feature", "feature-2", "feature-4"]) seedDirty(root, id);
  const { stdout } = await expectOk(() => cmdResetCounters(root, ["--role", "feature"]));
  assert.match(stdout, /counters reset for feature/);
  for (const id of ["feature", "feature-2", "feature-4"]) {
    const after = loadRunnerState(root, id);
    assert.equal(after.runs, 0, `${id} runs zeroed`);
    assert.equal(after.commits, 0, `${id} commits zeroed`);
    assert.equal(after.generatedTokens, 0, `${id} tokens zeroed`);
    assert.equal(after.totalCostUsd, 0, `${id} cost zeroed`);
    assert.equal(after.backoffSeconds, 600, `${id} schedule untouched`);
  }
  // A family member with no state file stays unwritten: the reset has nothing to change there,
  // and the live consumer's runnerlessTargets refuses to conjure files the marker never named.
  assert.equal(fs.existsSync(statePath(root, "feature-3")), false, "no state file conjured");
  // The marker payload and the confirmation keep naming exactly the id the operator asked for:
  // a base id means its whole family to the live consumer (INV-AQ5).
  assert.deepEqual(readJson<Record<string, unknown>>(resetRequestPath(root))["roles"], ["feature"]);
});

test("offline reset-counters --role <base> expands through the defaults when tumwater.json is missing", async () => {
  const root = tmpdir();
  for (const id of ["feature", "feature-2"]) seedDirty(root, id);
  await expectOk(() => cmdResetCounters(root, ["--role", "feature"]));
  assert.equal(loadRunnerState(root, "feature").runs, 0, "the base role is reset");
  assert.equal(loadRunnerState(root, "feature-2").runs, 0, "the default instance family is reset");
});

test("offline wake --role <base> clears every instance runner's backoff and nextRunAt too", async () => {
  const root = instanceFamilyRoot();
  for (const id of ["feature", "feature-2", "feature-4"]) seedDirty(root, id);
  const before = Date.now();
  const { stdout } = await expectOk(() => cmdWake(root, ["--role", "feature"]));
  assert.match(stdout, /wake requested for feature/);
  for (const id of ["feature", "feature-2", "feature-4"]) {
    const after = loadRunnerState(root, id);
    assert.equal(after.backoffSeconds, 0, `${id} backoff cleared`);
    assert.ok(after.nextRunAt >= before && after.nextRunAt <= Date.now(), `${id} nextRunAt ${after.nextRunAt} pulled to now`);
    assert.equal(after.runs, 7, `${id} counters untouched`);
  }
  assert.equal(fs.existsSync(statePath(root, "feature-3")), false, "no state file conjured");
  assert.deepEqual(readJson<Record<string, unknown>>(wakeRequestPath(root))["roles"], ["feature"]);
});

// Naming one instance names ONE instance: the live consumer matches a listed id against
// r.role, never the reverse, so `--role feature-2` must not sweep the family.
test("offline reset-counters --role <instance> leaves its siblings alone", async () => {
  const root = instanceFamilyRoot();
  for (const id of ["feature", "feature-2", "feature-4"]) seedDirty(root, id);
  await expectOk(() => cmdResetCounters(root, ["--role", "feature-2"]));
  assert.equal(loadRunnerState(root, "feature-2").runs, 0, "the named instance is reset");
  assert.equal(loadRunnerState(root, "feature").runs, 7, "the base id keeps its counters");
  assert.equal(loadRunnerState(root, "feature-4").runs, 7, "a sibling instance keeps its counters");
});

test("offline wake --role <instance> leaves its siblings asleep", async () => {
  const root = instanceFamilyRoot();
  for (const id of ["feature", "feature-2", "feature-4"]) seedDirty(root, id);
  await expectOk(() => cmdWake(root, ["--role", "feature-4"]));
  assert.equal(loadRunnerState(root, "feature-4").backoffSeconds, 0, "the named instance wakes");
  assert.equal(loadRunnerState(root, "feature-2").backoffSeconds, 600, "a sibling instance sleeps on");
  assert.equal(loadRunnerState(root, "feature").backoffSeconds, 600, "the base id sleeps on");
});

// --- wake ---

test("cmdWake clears the named role's backoff and pulls nextRunAt to now, leaving counters alone", async () => {
  const root = tmpdir();
  const before = Date.now();
  saveRunnerState(root, {
    ...freshRunnerState("clean"),
    runs: 7,
    backoffSeconds: 3600,
    nextRunAt: Date.now() + 999_999,
  });
  const { stdout } = await expectOk(() => cmdWake(root, ["--role", "clean"]));
  assert.match(stdout, /wake requested for clean/);
  const after = loadRunnerState(root, "clean");
  assert.equal(after.backoffSeconds, 0);
  assert.ok(after.nextRunAt >= before && after.nextRunAt <= Date.now(), `nextRunAt ${after.nextRunAt} not pulled to now`);
  assert.equal(after.runs, 7); // observation-window counters are not this command's job
  assert.deepEqual(readJson<Record<string, unknown>>(wakeRequestPath(root))["roles"], ["clean"]);
});

// The "wakes in" phrase once came from the deadline minus a second clock read: cmdWake read
// the clock for the deadline, requestWake read it again on entry, and a millisecond elapsed
// between the two printed "wakes in 2699999ms" for `--in 45m`. A clock that advances on every
// read makes that run certain instead of a rare flake.
test("cmdWake --in echoes the operator's duration even when the clock advances between reads", async (t) => {
  const root = tmpdir();
  let clock = Date.now();
  t.mock.method(Date, "now", () => clock++);
  const { stdout } = await expectOk(() => cmdWake(root, ["--role", "clean", "--in", "45m"]));
  assert.match(stdout, /wake scheduled for clean — wakes in 45m — /);
  const [marker] = readScheduledWakes(root);
  assert.ok(marker, "the scheduled marker is written");
  assert.equal(marker.notBeforeMs - marker.at, 45 * 60_000, "the deadline is one clock read plus the duration");
});

// The --json acknowledgement: cmdWake prints one object instead of its prose line for each
// mutating form, derived from the outcome core, and every refusal keeps its exit-1 wording.
test("cmdWake --json prints the acknowledgement object for each mutating form", async () => {
  const root = tmpdir();
  // Immediate: one object and the immediate marker (no notBeforeMs).
  let { stdout } = await expectOk(() => cmdWake(root, ["--role", "clean", "--json"]));
  const requested = JSON.parse(stdout) as Record<string, unknown>;
  assert.equal(requested["command"], "wake");
  assert.equal(requested["status"], "requested");
  assert.deepEqual(requested["roles"], ["clean"]);
  assert.equal(requested["live"], false);
  assert.equal((readJson(wakeRequestPath(root)) as { notBeforeMs?: number })["notBeforeMs"], undefined);
  // Scheduled: inMs is the call's duration and atMs the marker's notBeforeMs.
  ({ stdout } = await expectOk(() => cmdWake(root, ["--role", "clean", "--in", "45m", "--json"])));
  const scheduled = JSON.parse(stdout) as { status: string; inMs: number; atMs: number };
  assert.equal(scheduled.status, "scheduled");
  assert.equal(scheduled.inMs, 45 * 60_000);
  const [marker] = readScheduledWakes(root);
  assert.ok(marker, "the scheduled marker is written");
  assert.equal(scheduled.atMs, marker.notBeforeMs);
  // Bare --cancel drops every pending wake; the repeat reports the empty state.
  ({ stdout } = await expectOk(() => cmdWake(root, ["--cancel", "--json"])));
  const cancelled = JSON.parse(stdout) as Record<string, unknown>;
  assert.equal(cancelled["status"], "cancelled");
  assert.equal(cancelled["count"], 1);
  assert.deepEqual(readScheduledWakes(root), []);
  ({ stdout } = await expectOk(() => cmdWake(root, ["--cancel", "--json"])));
  assert.deepEqual(JSON.parse(stdout), { command: "wake", status: "no_scheduled_wake", count: 0 });
  // Positional --json hit and miss.
  await expectOk(() => cmdWake(root, ["--role", "clean", "--in", "1h"]));
  ({ stdout } = await expectOk(() => cmdWake(root, ["--cancel", "1", "--json"])));
  const hit = JSON.parse(stdout) as Record<string, unknown>;
  assert.equal(hit["status"], "cancelled");
  assert.equal(hit["position"], 1);
  assert.deepEqual(hit["wakeRoles"], ["clean"]);
  assert.equal(hit["pending"], 0);
  ({ stdout } = await expectOk(() => cmdWake(root, ["--cancel", "3", "--json"])));
  const miss = JSON.parse(stdout) as Record<string, unknown>;
  assert.equal(miss["status"], "not_found");
  assert.equal(miss["position"], 3);
  assert.ok(!("wakeRoles" in miss) && !("atMs" in miss));
  // A refused --json keeps its exit-1 wording.
  const err = await expectFailAsync(() => cmdWake(root, ["--cancel", "--in", "5m", "--json"]));
  assert.match(err, /wake --cancel and --in cannot be combined/);
});

// A malformed tumwater.json must not block an operator marker aimed at a built-in role:
// the team itself keeps running on its last-known-good config (the live reload), so wake,
// reset-counters, and abort --role <builtin> resolve the id from the static catalog instead
// of requiring the file to parse — the same resilience `logs --transcript` has.
test("marker commands with --role <builtin> work while tumwater.json is malformed", async () => {
  const root = tmpdir();
  writeMalformedJson(configPath(root));
  saveRunnerState(root, { ...freshRunnerState("feature"), backoffSeconds: 120 });

  const wake = await expectOk(() => cmdWake(root, ["--role", "feature"]));
  assert.match(wake.stdout, /wake requested for feature/);
  assert.equal(loadRunnerState(root, "feature").backoffSeconds, 0);

  const reset = await expectOk(() => cmdResetCounters(root, ["--role", "feature"]));
  assert.match(reset.stdout, /counters reset for feature/);
  assert.equal(loadRunnerState(root, "feature").runs, 0);

  markLive(root);
  const abort = await expectOk(() => cmdAbort(root, ["--role", "feature"]));
  assert.match(abort.stdout, /abort requested for feature/);
});

// The escape hatch is only for built-ins: a custom-role id (or any unknown id) still needs
// the config to know the valid id set, so the malformed file is reported honestly instead
// of the command silently claiming a role that may not exist.
test("marker commands with a custom/unknown --role still report the broken config", async () => {
  const root = tmpdir();
  writeMalformedJson(configPath(root));
  const stderr = await expectFailAsync(() => cmdWake(root, ["--role", "docs"]));
  assert.match(stderr, /tumwater\.json is not valid JSON/);
});

// --- abort ---

test("cmdAbort without --role fails before writing any marker", async () => {
  const root = tmpdir();
  const stderr = await expectFailAsync(() => cmdAbort(root, []));
  assert.match(stderr, /abort requires --role/);
  assert.equal(fs.existsSync(abortRequestPath(root, "coverage")), false);
});

test("cmdAbort with no live harness fails instead of leaving an unconsumable marker", async () => {
  const root = tmpdir();
  const stderr = await expectFailAsync(() => cmdAbort(root, ["--role", "coverage"]));
  assert.match(stderr, /tumwater is not running/);
  assert.equal(fs.existsSync(abortRequestPath(root, "coverage")), false);
});

test("cmdAbort with a live harness writes the per-role marker", async () => {
  const root = tmpdir();
  markLive(root);
  const { stdout } = await expectOk(() => cmdAbort(root, ["--role", "coverage"]));
  assert.match(stdout, /abort requested for coverage/);
  const marker = readJson<Record<string, unknown>>(abortRequestPath(root, "coverage"));
  assert.equal(typeof marker["at"], "number");
});

test("cmdAbort --all writes one abort marker per enabled runner and reports the count", async () => {
  const root = tmpdir();
  // Only feature enabled, at two instances: runnerIds yields feature, feature-2, feature-3,
  // feature-4 (each instance adds RUNNERS_PER_INSTANCE=2 ids), so the count is deterministic.
  const cfg = defaultConfig();
  for (const id of Object.keys(cfg.roles)) if (id !== "feature") cfg.roles[id]!.enabled = false;
  cfg.roles.feature = { enabled: true, instances: 2 };
  writeJsonFile(configPath(root), cfg);
  markLive(root);
  const { stdout } = await expectOk(() => cmdAbort(root, ["--all"]));
  assert.match(stdout, /abort requested for 4 roles/);
  for (const id of ["feature", "feature-2", "feature-3", "feature-4"]) {
    const marker = readJson<Record<string, unknown>>(abortRequestPath(root, id));
    assert.equal(typeof marker["at"], "number", `an abort marker for ${id} is written`);
  }
  // A second run before the poll consumes them is idempotent: the same files, the same line.
  const again = await expectOk(() => cmdAbort(root, ["--all"]));
  assert.equal(again.stdout, stdout);
  assert.equal(fs.existsSync(abortRequestPath(root, "feature-2")), true);
});

test("cmdAbort --all with --role is refused and writes no marker", async () => {
  const root = tmpdir();
  markLive(root);
  const stderr = await expectFailAsync(() => cmdAbort(root, ["--all", "--role", "clean"]));
  assert.match(stderr, /abort takes either --role <id>\[,<id>\.\.\.] or --all, not both/);
  assert.equal(fs.existsSync(abortRequestPath(root, "clean")), false);
  assert.equal(fs.existsSync(abortRequestPath(root, "feature")), false);
});

test("cmdAbort --all without a live harness fails with the no-harness error and writes no marker", async () => {
  const root = tmpdir();
  const stderr = await expectFailAsync(() => cmdAbort(root, ["--all"]));
  assert.match(stderr, /tumwater is not running/);
  assert.equal(fs.existsSync(abortRequestPath(root, "feature")), false);
});

test("cmdAbort for the director warns that its in-flight prompt is discarded", async () => {
  const root = tmpdir();
  markLive(root);
  const { stdout } = await expectOk(() => cmdAbort(root, ["--role", DIRECTOR_ROLE]));
  assert.match(stdout, /in-flight prompt will be discarded/);
});

test("cmdAbort rejects an unknown role id", async () => {
  const root = tmpdir();
  markLive(root);
  const stderr = await expectFailAsync(() => cmdAbort(root, ["--role", "ghost"]));
  assert.match(stderr, /unknown role: ghost/);
});

test("cmdAbort --role takes a comma list and writes one marker per role", async () => {
  const root = tmpdir();
  markLive(root);
  const { stdout } = await expectOk(() => cmdAbort(root, ["--role", "coverage, clean,coverage"]));
  assert.equal(stdout.match(/abort requested for coverage/g)?.length, 1);
  assert.equal(stdout.match(/abort requested for clean/g)?.length, 1);
  assert.equal(fs.existsSync(abortRequestPath(root, "coverage")), true);
  assert.equal(fs.existsSync(abortRequestPath(root, "clean")), true);
  assert.equal(fs.existsSync(abortRequestPath(root, "dedupe")), false);
});

test("cmdAbort with a comma list naming an unknown id writes no marker", async () => {
  const root = tmpdir();
  markLive(root);
  const stderr = await expectFailAsync(() => cmdAbort(root, ["--role", "coverage,ghost"]));
  assert.match(stderr, /unknown role: ghost/);
  assert.equal(fs.existsSync(abortRequestPath(root, "coverage")), false);
  const empty = await expectFailAsync(() => cmdAbort(root, ["--role", ","]));
  assert.match(empty, new RegExp(ROLE_VALUE_ERROR.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});

test("cmdAbort with a comma list and no live harness writes no marker", async () => {
  const root = tmpdir();
  const stderr = await expectFailAsync(() => cmdAbort(root, ["--role", "coverage,clean"]));
  assert.match(stderr, /tumwater is not running/);
  assert.equal(fs.existsSync(abortRequestPath(root, "coverage")), false);
  assert.equal(fs.existsSync(abortRequestPath(root, "clean")), false);
});

// --- pause / resume ---

test("cmdPause writes the marker, reports no-harness timing, and is idempotent", async () => {
  const root = tmpdir(); // fresh repo: no .tumwater/ yet — ensureParentDir must create it
  const first = await expectOk(() => cmdPause(root));
  assert.match(first.stdout, /team paused/);
  assert.match(first.stdout, /tumwater is not running/);
  assert.ok(fs.existsSync(pausedPath(root)));
  const second = await expectOk(() => cmdPause(root));
  assert.match(second.stdout, /already paused/);
});

test("cmdPause writes the unchanged { at } marker through the shared state writer", async () => {
  const root = tmpdir();
  await expectOk(() => cmdPause(root));
  const marker = readJson(pausedPath(root)) as { at: number };
  assert.deepEqual(Object.keys(marker), ["at"], "the marker format the CLI has always written");
  assert.equal(typeof marker.at, "number");
});

test("cmdPause with a live harness promises pickup within ~2s", async () => {
  const root = tmpdir();
  markLive(root);
  const { stdout } = await expectOk(() => cmdPause(root));
  assert.match(stdout, /within ~2s/);
  assert.doesNotMatch(stdout, /tumwater is not running/);
});

test("cmdResume is a no-op without a marker and lifts one when present", async () => {
  const root = tmpdir();
  const idle = await expectOk(() => cmdResume(root));
  assert.match(idle.stdout, /not paused/);
  await expectOk(() => cmdPause(root));
  assert.ok(fs.existsSync(pausedPath(root)));
  const { stdout } = await expectOk(() => cmdResume(root));
  assert.match(stdout, /team resumed/);
  assert.equal(fs.existsSync(pausedPath(root)), false);
});

test("cmdResume with a live harness promises pickup within ~2s", async () => {
  const root = tmpdir();
  markLive(root);
  await expectOk(() => cmdPause(root));
  const { stdout } = await expectOk(() => cmdResume(root));
  assert.match(stdout, /team resumed/);
  assert.match(stdout, /within ~2s/);
  assert.doesNotMatch(stdout, /tumwater is not running/);
});

// --- per-role pause (`pause --role <id>` / `resume --role <id>`) ---

test("cmdPause --role pauses one role, is idempotent, and leaves the team marker alone", async () => {
  const root = tmpdir();
  const first = await expectOk(() => cmdPause(root, ["--role", "clean"]));
  assert.match(first.stdout, /role clean paused/);
  assert.match(first.stdout, /current runs finish; the rest of the team is unaffected/);
  assert.ok(fs.existsSync(pausedRolesPath(root)));
  assert.ok(!fs.existsSync(pausedPath(root)), "a per-role pause never writes the team marker");
  const second = await expectOk(() => cmdPause(root, ["--role", "clean"]));
  assert.match(second.stdout, /role clean is already paused/);
  // Both roles end up in the one marker set.
  await expectOk(() => cmdPause(root, ["--role", "dedupe"]));
  assert.deepEqual(readJson<Record<string, unknown>>(pausedRolesPath(root)).roles, ["clean", "dedupe"]);
  // A custom-role id resolves through the config-backed check like abort's does.
  const config = defaultConfig();
  config.customRoles.push({ name: "myrole", task: "keep the examples current" });
  writeJsonFile(configPath(root), config);
  const custom = await expectOk(() => cmdPause(root, ["--role", "myrole"]));
  assert.match(custom.stdout, /role myrole paused/);
});

test("cmdResume --role lifts one role and reports the was-not-paused wording when absent", async () => {
  const root = tmpdir();
  const idle = await expectOk(() => cmdResume(root, ["--role", "clean"]));
  assert.match(idle.stdout, /role clean was not paused/);
  await expectOk(() => cmdPause(root, ["--role", "clean"]));
  await expectOk(() => cmdPause(root, ["--role", "dedupe"]));
  const { stdout } = await expectOk(() => cmdResume(root, ["--role", "clean"]));
  assert.match(stdout, /role clean resumed/);
  assert.deepEqual(readJson<Record<string, unknown>>(pausedRolesPath(root)).roles, ["dedupe"], "only the named role resumes");
  await expectOk(() => cmdResume(root, ["--role", "dedupe"]));
  assert.ok(!fs.existsSync(pausedRolesPath(root)), "the last removal deletes the marker");
});

test("cmdPause and cmdResume accept --role feature-1, the instance-1 pause key, which other commands reject", async () => {
  const root = tmpdir();
  await expectOk(() => cmdPause(root, ["--role", "feature-1"]));
  assert.deepEqual(readJson<Record<string, unknown>>(pausedRolesPath(root)).roles, ["feature-1"]);
  await expectOk(() => cmdResume(root, ["--role", "feature-1"]));
  assert.ok(!fs.existsSync(pausedRolesPath(root)), "resume removes the feature-1 marker");
  const stderr = await expectFailAsync(() => cmdWake(root, ["--role", "feature-1"]));
  assert.match(stderr, /unknown role: feature-1/);
});

test("cmdResume --role while the team pause holds names the stronger gate instead of promising runs", async () => {
  const root = tmpdir();
  await expectOk(() => cmdPause(root)); // team pause: the stronger gate
  await expectOk(() => cmdPause(root, ["--role", "clean"]));
  await expectOk(() => cmdPause(root, ["--role", "dedupe"]));
  const { stdout } = await expectOk(() => cmdResume(root, ["--role", "clean"]));
  assert.match(stdout, /role clean resumed/);
  assert.match(stdout, /team pause is still active/);
  // The marker really was lifted; only the wording acknowledges the team gate.
  assert.deepEqual(readJson<Record<string, unknown>>(pausedRolesPath(root)).roles, ["dedupe"]);
});

test("cmdResume (team) while roles are individually paused names the still-paused roles", async () => {
  const root = tmpdir();
  await expectOk(() => cmdPause(root)); // the team pause the resume lifts
  await expectOk(() => cmdPause(root, ["--role", "clean"]));
  await expectOk(() => cmdPause(root, ["--role", "dedupe"]));
  const { stdout } = await expectOk(() => cmdResume(root));
  assert.match(stdout, /team resumed/);
  assert.match(stdout, /clean, dedupe are still individually paused/);
  // The per-role marker outlives the team resume.
  assert.deepEqual(readJson<Record<string, unknown>>(pausedRolesPath(root)).roles, ["clean", "dedupe"]);
  // A team resume with no per-role marker does not carry the note.
  await expectOk(() => cmdResume(root, ["--role", "clean"]));
  await expectOk(() => cmdResume(root, ["--role", "dedupe"]));
  const bare = await expectOk(() => cmdPause(root));
  assert.doesNotMatch(bare.stdout, /individually paused/);
  const quiet = await expectOk(() => cmdResume(root));
  assert.match(quiet.stdout, /team resumed/);
  assert.doesNotMatch(quiet.stdout, /individually paused/);
});

test("per-role pause and resume reject unknown role ids like abort does", async () => {
  const root = tmpdir();
  const stderr = await expectFailAsync(() => cmdPause(root, ["--role", "ghost"]));
  assert.match(stderr, /unknown role: ghost/);
  const r = await expectFailAsync(() => cmdResume(root, ["--role", "ghost"]));
  assert.match(r, /unknown role: ghost/);
  assert.ok(!fs.existsSync(pausedRolesPath(root)), "no marker on failure");
});

// --- timed pause (`pause --for <duration>`) ---

// The pause confirmations' resume-time phrasing depends on whether the deadline crosses
// midnight, so these tests inject cmdPause's clock instead of reading the wall: a real clock
// would flip the phrasing whenever the suite runs near midnight. The fixture sits far in the
// future because the already-paused idempotence reads the marker's deadline against the real
// clock — a past deadline reads as expired and a plain re-pause would report a fresh pause.
const NOON = new Date(2100, 0, 15, 12, 0, 0).getTime();

test("cmdPause --for writes a timed team marker and names the auto-resume", async () => {
  const root = tmpdir();
  const { stdout } = await expectOk(() => cmdPause(root, ["--for", "30m"], NOON));
  assert.match(stdout, /team paused for 30m — roles start no new runs/);
  assert.match(stdout, /resumes automatically at 12:30:00/);
  const marker = readJson(pausedPath(root)) as { at: number; until: number };
  assert.equal(marker.until, NOON + 30 * 60_000);
});

test("cmdPause --for over a standing pause overwrites the deadline and reports it", async () => {
  const root = tmpdir();
  // A late-evening clock: the first pause's deadline stays on today's calendar, the 2h one
  // crosses midnight — the confirmation must date-stamp it (this test runs the real cmdPause
  // with cmdPause's own clock, so it exercises the cross-midnight wording end to end).
  const evening = new Date(2100, 0, 15, 23, 20, 0).getTime();
  await expectOk(() => cmdPause(root, ["--for", "30m"], evening));
  const { stdout } = await expectOk(() => cmdPause(root, ["--for", "2h"], evening));
  assert.match(stdout, /team paused for 2h —/, "a fresh --for is a fresh confirmation, not 'already paused'");
  assert.match(stdout, /resumes automatically on 2100-01-16 at 01:20:00/);
  const marker = readJson(pausedPath(root)) as { until: number };
  assert.equal(marker.until, evening + 2 * 60 * 60_000);
  // A plain pause over a timed pause stays today's idempotent no-op.
  const again = await expectOk(() => cmdPause(root));
  assert.equal(again.stdout.trim(), "already paused");
});

test("cmdPause after an expired deadline reports a fresh pause", async () => {
  const root = tmpdir();
  ensureParentDir(pausedPath(root));
  fs.writeFileSync(pausedPath(root), JSON.stringify({ at: Date.now() - 60_000, until: Date.now() - 30_000 }));
  const { stdout } = await expectOk(() => cmdPause(root));
  assert.match(stdout, /team paused/);
  assert.doesNotMatch(stdout, /already paused/);
});

test("cmdPause --role --for writes the role marker with the deadline and overwrites on a re-pause", async () => {
  const root = tmpdir();
  const { stdout } = await expectOk(() => cmdPause(root, ["--role", "clean", "--for", "2h"], NOON));
  assert.match(stdout, /role clean paused for 2h — it starts no new runs/);
  assert.match(stdout, /resumes automatically at 14:00:00/);
  const readUntil = () => (readJson(pausedRolesPath(root)) as { roles: string[]; until: number }).until;
  const first = readUntil();
  assert.equal(first, NOON + 2 * 60 * 60_000);
  // A plain pause of the standing role stays the no-op; a fresh --for overwrites the deadline.
  const idle = await expectOk(() => cmdPause(root, ["--role", "clean"]));
  assert.equal(idle.stdout.trim(), "role clean is already paused");
  const second = await expectOk(() => cmdPause(root, ["--role", "clean", "--for", "1h"], NOON));
  assert.match(second.stdout, /role clean paused for 1h —/);
  assert.match(second.stdout, /resumes automatically at 13:00:00/);
  assert.equal(readUntil(), NOON + 60 * 60_000);
});

test("cmdPause and cmdResume --role take a comma list", async () => {
  const root = tmpdir();
  const first = await expectOk(() => cmdPause(root, ["--role", "clean, dedupe,clean"]));
  assert.deepEqual(readJson<Record<string, unknown>>(pausedRolesPath(root)).roles, ["clean", "dedupe"]);
  assert.match(first.stdout, /role clean paused/);
  assert.match(first.stdout, /role dedupe paused/);
  assert.equal(first.stdout.match(/role clean/g)?.length, 1);
  const again = await expectOk(() => cmdPause(root, ["--role", "clean,organize"]));
  assert.match(again.stdout, /role clean is already paused/);
  assert.match(again.stdout, /role organize paused/);
  const resumed = await expectOk(() => cmdResume(root, ["--role", "clean,dedupe"]));
  assert.match(resumed.stdout, /clean[^\n]*resumed/);
  assert.match(resumed.stdout, /dedupe[^\n]*resumed/);
  assert.deepEqual(readJson<Record<string, unknown>>(pausedRolesPath(root)).roles, ["organize"]);
  await expectOk(() => cmdPause(root, ["--role", "feature-1,clean"]));
  assert.deepEqual(readJson<Record<string, unknown>>(pausedRolesPath(root)).roles, ["organize", "feature-1", "clean"]);
});

test("a comma list with an unknown id writes no marker", async () => {
  const root = tmpdir();
  const stderr = await expectFailAsync(() => cmdPause(root, ["--role", "clean,ghost"]));
  assert.match(stderr, /unknown role: ghost/);
  assert.ok(!fs.existsSync(pausedRolesPath(root)));
  assert.match(await expectFailAsync(() => cmdPause(root, ["--role", ","])), /--role needs a role id/);
});

test("cmdPause --role list --for writes one deadline for every listed role", async () => {
  const root = tmpdir();
  const { stdout } = await expectOk(() => cmdPause(root, ["--role", "clean,dedupe", "--for", "1h"], NOON));
  assert.match(stdout, /role clean paused for 1h/);
  assert.match(stdout, /role dedupe paused for 1h/);
  const marker = readJson<{ roles: string[]; until: number }>(pausedRolesPath(root));
  assert.deepEqual(marker.roles, ["clean", "dedupe"]);
  assert.equal(marker.until, NOON + 60 * 60_000);
});

test("cmdWake and cmdResetCounters --role take a comma list", async () => {
  const root = tmpdir();
  const seed = (id: string) =>
    saveRunnerState(root, { ...freshRunnerState(id), runs: 7, backoffSeconds: 3600, nextRunAt: Date.now() + 999_999 });
  seed("clean");
  seed("dedupe");
  seed("organize");
  const organize = loadRunnerState(root, "organize");
  const woke = await expectOk(() => cmdWake(root, ["--role", "clean, dedupe,clean"]));
  assert.match(woke.stdout, /wake requested for clean, dedupe/);
  assert.equal(loadRunnerState(root, "clean").backoffSeconds, 0);
  assert.equal(loadRunnerState(root, "dedupe").backoffSeconds, 0);
  assert.deepEqual(loadRunnerState(root, "organize"), organize);
  assert.deepEqual(readJson<Record<string, unknown>>(wakeRequestPath(root))["roles"], ["clean", "dedupe"]);
  const reset = await expectOk(() => cmdResetCounters(root, ["--role", "clean,dedupe"]));
  assert.match(reset.stdout, /counters reset for clean, dedupe/);
  assert.equal(loadRunnerState(root, "clean").runs, 0);
  assert.equal(loadRunnerState(root, "dedupe").runs, 0);
  assert.equal(loadRunnerState(root, "organize").runs, 7);
  assert.deepEqual(readJson<Record<string, unknown>>(resetRequestPath(root))["roles"], ["clean", "dedupe"]);
});

test("cmdWake --in takes a comma list and writes one scheduled wake", async () => {
  const root = tmpdir();
  await expectOk(() => cmdWake(root, ["--role", "clean,dedupe", "--in", "45m"]));
  const wakes = readScheduledWakes(root);
  assert.equal(wakes.length, 1);
  assert.deepEqual(wakes[0]!.roles, ["clean", "dedupe"]);
});

test("wake and reset-counters: a comma list with an unknown id writes no marker", async () => {
  const root = tmpdir();
  saveRunnerState(root, { ...freshRunnerState("clean"), runs: 7, backoffSeconds: 3600 });
  const before = loadRunnerState(root, "clean");
  assert.match(await expectFailAsync(() => cmdWake(root, ["--role", "clean,ghost"])), /unknown role: ghost/);
  assert.match(await expectFailAsync(() => cmdResetCounters(root, ["--role", "clean,ghost"])), /unknown role: ghost/);
  assert.ok(!fs.existsSync(wakeRequestPath(root)));
  assert.ok(!fs.existsSync(resetRequestPath(root)));
  assert.deepEqual(loadRunnerState(root, "clean"), before);
  assert.match(await expectFailAsync(() => cmdWake(root, ["--role", ","])), /--role needs a role id/);
  assert.match(await expectFailAsync(() => cmdResetCounters(root, ["--role", ","])), /--role needs a role id/);
});

test("wake --cancel and --list take a comma list of roles", async () => {
  const root = tmpdir();
  for (const role of ["clean", "dedupe", "coverage"]) requestWake(root, [role], 3_600_000);
  const listed = await expectOk(() => cmdWake(root, ["--list", "--json", "--role", "clean,dedupe"]));
  const wakes = JSON.parse(listed.stdout) as { roles: string[] }[];
  assert.deepEqual(wakes.map((w) => w.roles).sort(), [["clean"], ["dedupe"]]);
  assert.match(await expectFailAsync(() => cmdWake(root, ["--cancel", "--role", "clean,ghost"])), /unknown role: ghost/);
  assert.equal(readScheduledWakes(root).length, 3);
  const cancelled = await expectOk(() => cmdWake(root, ["--cancel", "--role", "clean, dedupe,clean"]));
  assert.match(cancelled.stdout, /cancelled 2 scheduled wakes for clean, dedupe/);
  assert.deepEqual(readScheduledWakes(root).map((w) => w.roles), [["coverage"]]);
});

test("cmdWake --cancel <n> drops one scheduled wake by the number wake --list prints", async () => {
  const root = tmpdir();
  requestWake(root, ["qa"], 45 * 60_000);
  requestWake(root, ["feature", "qa"], 2 * 3_600_000);
  requestWake(root, ["clean"], 3 * 3_600_000);
  const { stdout } = await expectOk(() => cmdWake(root, ["--cancel", "2"]));
  assert.match(stdout, /^cancelled scheduled wake 2 \(in 2h — feature, qa\)$/m);
  assert.deepEqual(readScheduledWakes(root).map((w) => w.roles), [["qa"], ["clean"]]);
  assert.ok(!fs.existsSync(wakeRequestPath(root)), "a positional cancel writes no immediate wake");
});

test("cmdWake --cancel <n> takes the position under the --role scope", async () => {
  const root = tmpdir();
  requestWake(root, ["clean"], 45 * 60_000);
  requestWake(root, ["feature", "qa"], 3_600_000);
  requestWake(root, ["qa"], 2 * 3_600_000);
  const { stdout } = await expectOk(() => cmdWake(root, ["--cancel", "2", "--role", "qa"]));
  assert.match(stdout, /^cancelled scheduled wake 2 \(in 2h — qa\)$/m);
  assert.deepEqual(readScheduledWakes(root).map((w) => w.roles), [["clean"], ["feature", "qa"]]);
});

test("cmdWake --cancel refuses a malformed position and words an out-of-range one", async () => {
  const root = tmpdir();
  requestWake(root, ["qa"], 60_000);
  assert.match(await expectFailAsync(() => cmdWake(root, ["--cancel", "0"])), /--cancel needs a positive integer/);
  assert.match(await expectFailAsync(() => cmdWake(root, ["--cancel", "x"])), /--cancel needs a positive integer/);
  const miss = await expectOk(() => cmdWake(root, ["--cancel", "2"]));
  assert.match(miss.stdout, /^no scheduled wake at position 2 \(1 scheduled wake pending\)$/m);
  const scoped = await expectOk(() => cmdWake(root, ["--cancel", "3", "--role", "qa"]));
  assert.match(scoped.stdout, /no scheduled wake at position 3 for qa \(1 scheduled wake pending\)\s*$/);
  assert.equal(readScheduledWakes(root).length, 1, "refusals and misses remove nothing");
  assert.ok(!fs.existsSync(wakeRequestPath(root)));
});

// --- the operator pause's reason (`pause --reason <text>`) ---

// The reason rides the fresh pause write (or a --for overwrite) as last-write-wins: the
// confirmation quotes it verbatim, an "already paused" no-op keeps the standing note, and
// a per-role pause carries no reason — `--role` + `--reason` fails fast rather than
// silently dropping the note (the exact hole the plan called out after a prior attempt).
test("cmdPause --reason quotes the why in the confirmation and the marker", async () => {
  const root = tmpdir();
  const { stdout } = await expectOk(() => cmdPause(root, ["--reason", "deploying to prod"]));
  assert.match(stdout, /team paused — "deploying to prod" — roles start no new runs/);
  const marker = readJson(pausedPath(root)) as { reason?: string };
  assert.equal(marker.reason, "deploying to prod");
  // A --for overwrite carries its own reason beside the refreshed deadline.
  const timed = await expectOk(() => cmdPause(root, ["--for", "30m", "--reason", "deploys"], NOON));
  assert.match(timed.stdout, /team paused for 30m — "deploys" — roles start no new runs/);
  const timedMarker = readJson(pausedPath(root)) as { reason?: string };
  assert.equal(timedMarker.reason, "deploys");
  // A multi-line operator note folds to the one line every pause surface renders — the
  // confirmation line, the marker, the status header's badge — instead of breaking the
  // header mid-badge (BUGS.md 2026-09-30: the raw newline flowed through verbatim).
  await expectOk(() => cmdResume(root)); // the multiline pause must be a fresh write, not the standing no-op
  const multiline = await expectOk(() => cmdPause(root, ["--reason", "deploying\nthe new build\ttonight"]));
  assert.equal(multiline.stdout.trim().split("\n").length, 1, "the confirmation stays one line");
  assert.match(multiline.stdout, /team paused — "deploying the new build tonight" — roles start no new runs/);
  const foldedMarker = readJson(pausedPath(root)) as { reason?: string };
  assert.equal(foldedMarker.reason, "deploying the new build tonight", "the marker carries the folded line");
});

// An over-cap note reads the same on every surface: the confirmation used to quote the
// operator's full folded text while the marker stored only the first PAUSE_REASON_MAX
// characters, so the CLI claimed a reason the rest of the harness never saw. Both go through
// normalizePauseReason's one cap now, ellipsis included.
test("cmdPause --reason caps the confirmation and the marker to the same line", async () => {
  const root = tmpdir();
  const long = "x".repeat(PAUSE_REASON_MAX + 50);
  const { stdout } = await expectOk(() => cmdPause(root, ["--reason", long]));
  const marker = readJson(pausedPath(root)) as { reason?: string };
  assert.equal(marker.reason?.length, PAUSE_REASON_MAX, "the marker is capped");
  assert.ok(marker.reason?.endsWith("…"), "the cap is visible");
  assert.ok(stdout.includes(marker.reason ?? ""), "the confirmation quotes exactly the stored line");
  assert.ok(!stdout.includes(long), "the confirmation does not quote the over-cap note");
});

test("cmdPause --reason on a standing pause stays the no-op and keeps the standing reason", async () => {
  const root = tmpdir();
  await expectOk(() => cmdPause(root, ["--reason", "first why"]));
  const again = await expectOk(() => cmdPause(root, ["--reason", "second why"]));
  assert.equal(again.stdout.trim(), "already paused");
  const marker = readJson(pausedPath(root)) as { reason?: string };
  assert.equal(marker.reason, "first why", "only a fresh pause or a --for overwrite applies a reason");
});

test("cmdPause --reason refuses a flag-shaped value instead of writing it as text", async () => {
  // `pause --reason --json` would otherwise take "--json" as the reason and pause with
  // the literal text, masking that the operator meant a flag. It must refuse up front.
  const root = tmpdir();
  const stderr = await expectFailAsync(() => cmdPause(root, ["--reason", "--json"]));
  assert.match(stderr, /pause --reason needs a value \(the next token "--json" is a flag, not a value\)/);
  assert.ok(!fs.existsSync(pausedPath(root)), "no team pause was recorded");
});

test("cmdPause --role --reason fails fast and writes no role marker", async () => {
  const root = tmpdir();
  const stderr = await expectFailAsync(() => cmdPause(root, ["--role", "clean", "--reason", "why"]));
  assert.match(stderr, /pause --reason states why the whole team is paused/);
  assert.match(stderr, /a per-role pause carries no reason/);
  assert.ok(!fs.existsSync(pausedRolesPath(root)), "no role pause was recorded");
  assert.ok(!fs.existsSync(pausedPath(root)), "no team pause was recorded either");
});

test("cmdPause --reason without a value fails with the gate's own wording", async () => {
  const root = tmpdir();
  const stderr = await expectFailAsync(() => cmdPause(root, ["--reason"]));
  assert.match(stderr, /pause --reason needs a reason/);
  assert.ok(!fs.existsSync(pausedPath(root)), "nothing was written");
});

// --- stop ---

// cmdStop is the one operator command that reaches a real process instead of a disk marker,
// so until now it was only exercised by spawning the whole CLI (test/cli.test.ts), which
// cannot assert that the signal arrived on the recorded pid or pin the wording in-process.

test("cmdStop fails closed with no info file, and with a torn one naming a dead pid", async () => {
  const root = tmpdir();
  const absent = await expectFailAsync(() => cmdStop(root));
  assert.match(absent, /tumwater is not running/);

  // A torn or stale info file (a pid that is not running) is the same "nothing to stop".
  writeOrchestratorMarker(root, [], { pid: 999_999_999 });
  const dead = await expectFailAsync(() => cmdStop(root));
  assert.match(dead, /tumwater is not running/);
});

test("cmdStop SIGTERMs the recorded orchestrator pid and reports the drain", async () => {
  const root = tmpdir();
  // A real sleeper plays the orchestrator: alive for the liveness check, gone after the stop.
  const live = spawnLiveChild();
  const deadline = Date.now() + 5_000;
  while (live.child.pid === undefined || !pidAlive(live.child.pid)) {
    if (Date.now() > deadline) throw new Error("the stand-in orchestrator never became visible");
    await sleep(10);
  }
  writeOrchestratorMarker(root, [], { pid: live.child.pid });
  try {
    const { stdout } = await expectOk(() => cmdStop(root));
    assert.match(stdout, /stop requested — the team finishes current work, then stops/);
    const exit = await new Promise<{ code: number | null; signal: string | null }>((resolve) =>
      live.child.once("exit", (code, signal) => resolve({ code, signal })),
    );
    assert.equal(exit.signal, "SIGTERM", "the recorded pid received SIGTERM, the same path as Ctrl+C");
  } finally {
    await stopChild(live);
  }
});

test("cmdStop reports a pid that died between the check and the signal as already stopped", async (t) => {
  const root = tmpdir();
  // The race window: pidAlive's signal-0 probe (passed through) says the recorded pid is alive, but
  // the SIGTERM itself arrives at nothing (ESRCH). Stop's goal is already met, so the command must
  // exit clean with the honest wording, not a raw kill error.
  const kill = t.mock.method(process, "kill", ((_pid: number, signal?: NodeJS.Signals | number) => {
    if (signal === 0) return true;
    throw errnoError("ESRCH", "no such process");
  }) as typeof process.kill);
  writeOrchestratorMarker(root, []);

  const { stdout } = await expectOk(() => cmdStop(root));
  assert.match(stdout, /the orchestrator exited before the stop signal arrived — nothing is running/);
  assert.deepEqual(
    kill.mock.calls.map((c) => c.arguments),
    [
      [process.pid, 0],
      [process.pid, "SIGTERM"],
    ],
    "the liveness probe ran signal-0 and the stop signal ran SIGTERM on the recorded pid",
  );
});

test("signalOrchestrator names the pid and the remedy when delivery fails for another reason", (t) => {
  const kill = t.mock.method(process, "kill", (() => {
    throw errnoError("EPERM", "operation not permitted");
  }) as typeof process.kill);
  assert.throws(() => signalOrchestrator(4242), /pid 4242.*kill 4242/s, "the message names the pid twice: once as the subject, once as the remedy");
  assert.deepEqual(kill.mock.calls.map((c) => c.arguments), [[4242, "SIGTERM"]]);
});

test("signalOrchestrator rethrows a delivery error that is neither ESRCH nor EPERM", (t) => {
  // An unexpected errno must reach the caller untouched — the ESRCH and EPERM mappings are
  // the only two the command interprets; anything else is a bug or an environment the
  // operator needs to see raw, not a message the harness invents around it.
  const original = errnoError("EINVAL", "invalid argument");
  t.mock.method(process, "kill", (() => {
    throw original;
  }) as typeof process.kill);
  assert.throws(
    () => signalOrchestrator(4242),
    (err: unknown) => err === original,
    "the original error object is rethrown, not wrapped or swallowed",
  );
});

test("signalOrchestrator reads a vanished pid as gone, never throwing", () => {
  // A pid beyond any pid space (Linux caps pids at 2^22, macOS at 99999): the signal finds
  // nothing and the ESRCH mapping answers "gone" — the caller reports the goal as met.
  assert.equal(signalOrchestrator(999_999_999), "gone");
});

/** A registered worktree with a committed .gitignore and one ignored build artifact. */
function seedReclaimWorktree(root: string): string {
  const wt = worktreeAt(root, "feature");
  fs.writeFileSync(path.join(wt, ".gitignore"), "build/\n");
  sh(wt, "git", "add", "-A");
  sh(wt, "git", "commit", "-m", "ignore build output");
  fs.mkdirSync(path.join(wt, "build"));
  fs.writeFileSync(path.join(wt, "build", "out.bin"), "artifact\n");
  // Register it so reclaimCandidates does not exclude it as used-at-first-sight.
  writeJsonAtomic(worktreeUsePath(root), { feature: { lastUsedAt: 1 } });
  return wt;
}

test("cmdReclaim with no team cleans ignored files in-process", async () => {
  const root = makeRepo();
  const wt = seedReclaimWorktree(root);
  const { stdout } = await expectOk(() => cmdReclaim(root, []));
  assert.match(stdout, /reclaimed feature/);
  assert.equal(fs.existsSync(path.join(wt, "build")), false);
});

test("cmdReclaim --dry-run lists candidates and deletes nothing", async () => {
  const root = makeRepo();
  const wt = seedReclaimWorktree(root);
  const { stdout } = await expectOk(() => cmdReclaim(root, ["--dry-run"]));
  assert.match(stdout, /feature: idle [\d.]+h, 1 ignored path/);
  assert.equal(fs.existsSync(path.join(wt, "build")), true);
});

test("cmdReclaim with a live team drops the reclaim marker instead of cleaning", async () => {
  const root = makeRepo();
  const wt = seedReclaimWorktree(root);
  markLive(root);
  const { stdout } = await expectOk(() => cmdReclaim(root, []));
  assert.match(stdout, /reclaim requested/);
  assert.equal(fs.existsSync(reclaimRequestPath(root)), true);
  assert.equal(fs.existsSync(path.join(wt, "build")), true, "the running team does the cleaning");
});

test("cmdReclaim on a repo with no worktrees reports nothing to reclaim in both modes", async () => {
  // No .tumwater/worktrees dir at all: reclaimCandidates answers [] before it can seed or
  // inspect anything. The dry run has its own empty-list arm, distinct from the manual pass's
  // null result.
  const root = makeRepo();
  const dry = await expectOk(() => cmdReclaim(root, ["--dry-run"]));
  assert.match(dry.stdout, /nothing to reclaim — no reclaimable worktrees/);
  const manual = await expectOk(() => cmdReclaim(root, []));
  assert.equal(manual.stdout.trim(), "nothing to reclaim");
});

test("cmdReclaim --dry-run reports plural paths, pending resumes and fresh worktrees", async () => {
  const root = makeRepo();
  const pending = worktreeAt(root, "feature");
  const fresh = worktreeAt(root, "clean");
  for (const wt of [pending, fresh]) {
    fs.writeFileSync(path.join(wt, ".gitignore"), "build/\ndist/\n");
    sh(wt, "git", "add", "-A");
    sh(wt, "git", "commit", "-m", "ignore build output");
    for (const dir of ["build", "dist"]) {
      fs.mkdirSync(path.join(wt, dir));
      fs.writeFileSync(path.join(wt, dir, "out.bin"), "artifact\n");
    }
  }
  // feature has a pending resume (so no idle pass may clean it) and was last used long ago;
  // clean was used just now, so it is not idle-expired either.
  saveRunnerState(root, { ...freshRunnerState("feature"), resumePending: true });
  writeJsonAtomic(worktreeUsePath(root), {
    feature: { lastUsedAt: 1 },
    clean: { lastUsedAt: Date.now() },
  });
  const { stdout } = await expectOk(() => cmdReclaim(root, ["--dry-run"]));
  assert.match(stdout, /feature: idle [\d.]+h, 2 ignored paths, resume pending, not idle-reclaimable/);
  assert.match(stdout, /clean: idle 0\.0h, 2 ignored paths, not idle-reclaimable/);
  assert.equal(fs.existsSync(path.join(pending, "build")), true, "dry run deletes nothing");
  assert.equal(fs.existsSync(path.join(fresh, "build")), true, "dry run deletes nothing");
});

// --- reclaim --json: the real pass as one acknowledgement object ---

// The real pass (not the dry run) answers --json with the outcome object. The no-worktrees and
// live-team arms spawn no subprocess inside the capture window, so they assert the exact JSON;
// the reclaimed arm (which cleans via `git clean`) is pinned end-to-end in test/cli-operators.
test("cmdReclaim --json with no worktrees reports nothing_to_reclaim as exactly two fields", async () => {
  const root = makeRepo();
  const { stdout } = await expectOk(() => cmdReclaim(root, ["--json"]));
  assert.deepEqual(JSON.parse(stdout), { command: "reclaim", status: "nothing_to_reclaim" });
});

test("cmdReclaim --json with a live team requests the marker and leaves the worktree for the team", async () => {
  const root = makeRepo();
  const wt = seedReclaimWorktree(root);
  markLive(root);
  const { stdout } = await expectOk(() => cmdReclaim(root, ["--json"]));
  assert.deepEqual(JSON.parse(stdout), { command: "reclaim", status: "requested" });
  assert.ok(fs.existsSync(reclaimRequestPath(root)), "the running team consumes the marker");
  assert.equal(fs.existsSync(path.join(wt, "build")), true, "the running team does the cleaning");
});

// --- --json acknowledgements: pause / resume / abort / restart / stop / reset-counters ---
// Each control command prints exactly one JSON acknowledgement object in --json mode and the
// unchanged prose otherwise; every refusal (no live harness, a bad flag value, a current
// build, an unknown role) still exits 1 with the existing stderr wording and prints no JSON.

test("cmdResetCounters --json prints one acknowledgement naming the resolved roles", async () => {
  const root = tmpdir();
  saveRunnerState(root, { ...freshRunnerState("clean"), runs: 4, commits: 2, backoffSeconds: 30, nextRunAt: 777 });
  const { stdout } = await expectOk(() => cmdResetCounters(root, ["--role", "clean", "--json"]));
  assert.deepEqual(JSON.parse(stdout), { command: "reset-counters", roles: ["clean"], status: "reset" });
  // The counters are zeroed and the marker carries the same role list the acknowledgement names.
  const after = loadRunnerState(root, "clean");
  assert.equal(after.runs, 0);
  assert.equal(after.commits, 0);
  assert.equal(after.backoffSeconds, 30, "the scheduling field is untouched");
  const marker = readJson<Record<string, unknown>>(resetRequestPath(root));
  assert.deepEqual(marker["roles"], ["clean"]);
});

test("bare cmdResetCounters --json names every configured role", async () => {
  const root = tmpdir();
  // A fresh tmpdir has no tumwater.json, so loadConfig resolves the defaults — every configured
  // role id, then the instance runner ids (feature-2, …) the team would run.
  const keys = [...new Set([...Object.keys(defaultConfig().roles), ...runnerIds(defaultConfig())])];
  const { stdout } = await expectOk(() => cmdResetCounters(root, ["--json"]));
  const ack = JSON.parse(stdout) as { command: string; roles: string[]; status: string };
  assert.equal(ack.command, "reset-counters");
  assert.equal(ack.status, "reset");
  // The bare form resolves every role id and every runner id in the config.
  assert.deepEqual(ack.roles, keys);
  assert.deepEqual(readJson<Record<string, unknown>>(resetRequestPath(root))["roles"], keys);
});

test("cmdResetCounters --json with an unknown role fails and prints no JSON", async () => {
  const root = tmpdir();
  const out = await attemptAsync(() => cmdResetCounters(root, ["--role", "clean,ghost", "--json"]));
  const failed = out as { exited: boolean; code: number; stdout: string; stderr: string };
  assert.equal(failed.exited, true, "the unknown role fails before any marker write");
  assert.equal(failed.code, 1);
  assert.match(failed.stderr, /unknown role: ghost/);
  assert.equal(failed.stdout, "", "no partial acknowledgement on refusal");
  assert.ok(!fs.existsSync(resetRequestPath(root)), "no marker on a refused role");
});

test("cmdPause --json prints one acknowledgement naming the resolved state", async () => {
  const root = tmpdir();
  const now = Date.now();
  // A fresh team pause: the marker stands, so status is "paused" with no deadline or reason.
  const first = await expectOk(() => cmdPause(root, ["--json"], now));
  assert.deepEqual(JSON.parse(first.stdout), { command: "pause", scope: "team", status: "paused", untilMs: null, reason: null });
  assert.ok(fs.existsSync(pausedPath(root)));
  // A second pause hits the standing marker: idempotent no-op, no fresh confirmation.
  const second = await expectOk(() => cmdPause(root, ["--json"], now));
  assert.deepEqual(JSON.parse(second.stdout), { command: "pause", scope: "team", status: "already_paused", untilMs: null, reason: null });
  // A timed pause with a reason: the deadline is the injected now plus the parsed duration,
  // and the normalized reason rides the write — both read back from the command, not re-deriving
  // the marker, so a dropped field or a swapped value would fail.
  const third = await expectOk(() => cmdPause(root, ["--for", "30m", "--reason", "deploy freeze", "--json"], now));
  assert.deepEqual(JSON.parse(third.stdout), { command: "pause", scope: "team", status: "paused", untilMs: now + 30 * 60_000, reason: "deploy freeze" });
});

test("cmdPause --role --json names each role's status; a repeat reports already_paused", async () => {
  const root = tmpdir();
  const first = await expectOk(() => cmdPause(root, ["--role", "clean,dedupe", "--json"]));
  assert.deepEqual(
    JSON.parse(first.stdout),
    { command: "pause", scope: "roles", roles: [{ role: "clean", status: "paused" }, { role: "dedupe", status: "paused" }], untilMs: null },
  );
  // Both roles are already in the set: the same shape, both reporting the no-op.
  const second = await expectOk(() => cmdPause(root, ["--role", "clean,dedupe", "--json"]));
  assert.deepEqual(
    JSON.parse(second.stdout),
    { command: "pause", scope: "roles", roles: [{ role: "clean", status: "already_paused" }, { role: "dedupe", status: "already_paused" }], untilMs: null },
  );
});

test("cmdResume --json prints the resolved status and the still-paused set", async () => {
  const root = tmpdir();
  // No team marker: the resume is a no-op; the still-paused set is empty.
  const idle = await expectOk(() => cmdResume(root, ["--json"]));
  assert.deepEqual(JSON.parse(idle.stdout), { command: "resume", scope: "team", status: "not_paused", stillPaused: [] });
  // A team pause with one role still individually paused: the resume lifts the team marker
  // and names the role the per-role marker keeps gated.
  await expectOk(() => cmdPause(root));
  await expectOk(() => cmdPause(root, ["--role", "qa"]));
  const { stdout } = await expectOk(() => cmdResume(root, ["--json"]));
  assert.deepEqual(JSON.parse(stdout), { command: "resume", scope: "team", status: "resumed", stillPaused: ["qa"] });
  assert.equal(fs.existsSync(pausedPath(root)), false, "the team marker is lifted");
});

test("cmdResume --role --json names each role's resumed state", async () => {
  const root = tmpdir();
  await expectOk(() => cmdPause(root, ["--role", "clean"]));
  const first = await expectOk(() => cmdResume(root, ["--role", "clean", "--json"]));
  assert.deepEqual(JSON.parse(first.stdout), { command: "resume", scope: "roles", roles: [{ role: "clean", status: "resumed" }] });
  // A second resume of the same role was never paused: the status flips to the no-op.
  const second = await expectOk(() => cmdResume(root, ["--role", "clean", "--json"]));
  assert.deepEqual(JSON.parse(second.stdout), { command: "resume", scope: "roles", roles: [{ role: "clean", status: "not_paused" }] });
});

test("cmdAbort --json prints one object after every request succeeds", async () => {
  const root = tmpdir();
  markLive(root);
  const { stdout } = await expectOk(() => cmdAbort(root, ["--role", "feature,qa", "--json"]));
  assert.deepEqual(JSON.parse(stdout), { command: "abort", scope: "roles", roles: ["feature", "qa"], status: "requested" });
  // Both abort markers were written: the acknowledgement names the same targets it requested.
  assert.ok(fs.existsSync(abortRequestPath(root, "feature")));
  assert.ok(fs.existsSync(abortRequestPath(root, "qa")));
  // --all resolves against the config's enabled roles, so one must be enabled for it to
  // succeed; the acknowledgement reports the whole-team scope, not the per-role list.
  const cfg = defaultConfig();
  for (const id of Object.keys(cfg.roles)) if (id !== "feature") cfg.roles[id]!.enabled = false;
  cfg.roles.feature = { enabled: true, instances: 1 };
  writeJsonFile(configPath(root), cfg);
  const all = await expectOk(() => cmdAbort(root, ["--all", "--json"]));
  assert.deepEqual(JSON.parse(all.stdout), { command: "abort", scope: "all", status: "requested" });
});

test("cmdAbort --json with no live harness fails and prints no JSON", async () => {
  const root = tmpdir();
  const stderr = await expectFailAsync(() => cmdAbort(root, ["--role", "feature", "--json"]));
  assert.match(stderr, /tumwater is not running/);
  const all = await expectFailAsync(() => cmdAbort(root, ["--all", "--json"]));
  assert.match(all, /tumwater is not running/);
});

test("cmdRestart --json prints the acknowledgement and writes the marker; a current build refuses", async () => {
  const root = tmpdir();
  markLive(root);
  writeOrchestratorMarker(root, [], { build: { sha: "a".repeat(40), builtAt: 1, stale: true } });
  const { stdout } = await expectOk(() => cmdRestart(root, ["--json"]));
  assert.deepEqual(JSON.parse(stdout), { command: "restart", status: "requested" });
  assert.ok(fs.existsSync(restartRequestPath(root)));
  // A current build has nothing pending: the refusal is the existing wording, no JSON, no marker.
  fs.rmSync(restartRequestPath(root), { force: true });
  writeOrchestratorMarker(root, [], { build: { sha: "a".repeat(40), builtAt: 1, stale: false } });
  const stderr = await expectFailAsync(() => cmdRestart(root, ["--json"]));
  assert.match(stderr, /no update is waiting/);
  assert.equal(fs.existsSync(restartRequestPath(root)), false);
});

test("cmdStop --json names the branch it took", async () => {
  const root = tmpdir();
  // --cancel/--in need only a live harness for --in; the cancel branches reach no process, so
  // markLive's own pid stands in (a live child would be signalled only by the bare form below).
  markLive(root);
  // --cancel against no scheduled stop: the no-op status, exit 0.
  const none = await expectOk(() => cmdStop(root, ["--cancel", "--json"]));
  assert.deepEqual(JSON.parse(none.stdout), { command: "stop", status: "no_scheduled_stop" });
  // A scheduled stop stands: --cancel removes it and reports the removal.
  scheduleStop(root, Date.now() + 3_600_000);
  const cancelled = await expectOk(() => cmdStop(root, ["--cancel", "--json"]));
  assert.deepEqual(JSON.parse(cancelled.stdout), { command: "stop", status: "cancelled" });
  assert.equal(fs.existsSync(scheduledStopPath(root)), false, "the marker is dropped");
  // --in schedules the stop and reports the parsed duration.
  const scheduled = await expectOk(() => cmdStop(root, ["--in", "2h", "--json"]));
  assert.deepEqual(JSON.parse(scheduled.stdout), { command: "stop", status: "scheduled", inMs: 2 * 3_600_000 });
  // A bare --json stop signals the recorded pid. A real sleeper plays the orchestrator so the
  // SIGTERM reaches a disposable child, never the test process; it dies from the signal.
  const live = spawnLiveChild();
  const deadline = Date.now() + 5_000;
  while (live.child.pid === undefined || !pidAlive(live.child.pid)) {
    if (Date.now() > deadline) throw new Error("the stand-in orchestrator never became visible");
    await sleep(10);
  }
  writeOrchestratorMarker(root, [], { pid: live.child.pid });
  try {
    const signalled = await expectOk(() => cmdStop(root, ["--json"]));
    assert.deepEqual(JSON.parse(signalled.stdout), { command: "stop", status: "requested" });
    const exit = await new Promise<{ code: number | null; signal: string | null }>((resolve) =>
      live.child.once("exit", (code, signal) => resolve({ code, signal })),
    );
    assert.equal(exit.signal, "SIGTERM", "the recorded pid received SIGTERM, the same path as Ctrl+C");
  } finally {
    await stopChild(live);
  }
});

test("cmdStop --json with no live harness fails and prints no JSON", async () => {
  const root = tmpdir();
  const stderr = await expectFailAsync(() => cmdStop(root, ["--json"]));
  assert.match(stderr, /tumwater is not running/);
});

// The operator commands' --json acks are the contract a script reads when it steers a running
// team, and nothing tied the help's brace lists to the objects the commands emit: a top-level
// key added to an ack without its help list growing ships silent on the help side — the drift
// class the init/questions/bug/plan/backlog/history/prompt/role/notify keys-only checks were
// built to stop. The check parses each topic's brace lists out of oneLine(helpTopic(cmd)!),
// reduces every item to its leading identifier (before a `:`, quote or whitespace, so
// status:"reset" and status "paused"|"already_paused" both yield status), strips (...) annotation
// groups while recording the key each names (abort's conditional roles, stop's conditional
// inMs), and deepEquals the lists against Object.keys of acks measured through the same
// command calls the section's ack tests use — one fresh tmpdir root per measurement, in the
// insertion order the emitter writes. The {role, status} row lists stay skipped as
// non-top-level: the rows' keys stay pinned by the section's whole-object deepEquals, the way
// the prompt entry skipped its {prompts} array. No src behavior changes — the emitters are
// untouched, and the amended stanzas name keys the acks already carry.

/** One parsed brace list: `keys` in list order with the annotation groups stripped, and
 * `conditional` naming the keys the (...) groups carry (abort's roles, stop's inMs). */
interface OperatorHelpList {
  keys: string[];
  conditional: string[];
}

/** Reduce one brace-list item to its leading identifier: the text before the first `:`, quote
 * or whitespace, so `status:"reset"` and `status "paused"|"already_paused"` both yield
 * `status`, and spaced `{ command, roles }` items still yield bare names. */
function operatorItemKey(item: string): string {
  return item.trim().split(/[\s:"]/)[0]!;
}

/** Parse one brace list's content: (...) annotation groups are stripped while the key each
 * names rides `conditional`; the remainder splits on commas and every item reduces to its
 * leading identifier. */
function parseOperatorHelpList(content: string): OperatorHelpList {
  const conditional: string[] = [];
  const bare = content.replace(/\(([^)]*)\)/g, (_all: string, group: string) => {
    const named = operatorItemKey(group);
    if (named.length > 0) conditional.push(named);
    return " ";
  });
  const keys = bare.split(",").map(operatorItemKey).filter((key) => key.length > 0);
  return { keys, conditional };
}

/** The operator topic's brace lists in help order, loud on a count other than `expected` —
 * a stanza rewording that breaks the extraction fails here, never passing silently. */
function operatorHelpLists(topic: string, expected: number): OperatorHelpList[] {
  const lists = [...oneLine(helpTopic(topic)!).matchAll(/\{([^{}]*)\}/g)]
    .map((match) => parseOperatorHelpList(match[1]!));
  assert.ok(
    lists.length === expected,
    `help ${topic} carries ${lists.length} brace lists, expected ${expected}`,
  );
  return lists;
}

/** The {role, status} row list: pause's and resume's roles-scope acks describe one row per
 * named role, and the row's keys stay pinned by the section's whole-object deepEquals, so
 * the top-level check skips the row list — exactly the two names role and status. */
function isOperatorRowList(list: OperatorHelpList): boolean {
  return list.keys.length === 2 && list.keys[0] === "role" && list.keys[1] === "status";
}

/** pause's and resume's three lists — team, roles, row — with the row list dropped and its
 * absence a loud failure: the two top-level lists then deepEqual the team and roles acks. */
function operatorTopLevelLists(topic: string): OperatorHelpList[] {
  const lists = operatorHelpLists(topic, 3);
  const rows = lists.filter(isOperatorRowList);
  assert.ok(rows.length === 1, `help ${topic} carries ${rows.length} row lists, expected one {role, status}`);
  return lists.filter((list) => !isOperatorRowList(list));
}

/** The init check's drift message, naming the topic whose list moved. */
function assertOperatorAckFields(topic: string, helpFields: string[], codeFields: string[]): void {
  assertFieldListDrift(
    `help ${topic}'s --json ack`,
    "the ack object's keys",
    helpFields,
    codeFields,
  );
}

test("the six operator topics' help field lists deepEqual the ack objects the commands emit", async () => {
  // reset-counters: one list, one ack — the resolved-role form the section's ack test measures.
  {
    const root = tmpdir();
    const { stdout } = await expectOk(() => cmdResetCounters(root, ["--role", "clean", "--json"]));
    const lists = operatorHelpLists("reset-counters", 1);
    assertOperatorAckFields("reset-counters", lists[0]!.keys, Object.keys(JSON.parse(stdout)));
  }
  // restart: one list, one ack — the stale-build marker the section's restart test writes.
  {
    const root = tmpdir();
    markLive(root);
    writeOrchestratorMarker(root, [], { build: { sha: "a".repeat(40), builtAt: 1, stale: true } });
    const { stdout } = await expectOk(() => cmdRestart(root, ["--json"]));
    const lists = operatorHelpLists("restart", 1);
    assertOperatorAckFields("restart", lists[0]!.keys, Object.keys(JSON.parse(stdout)));
  }
  // abort: one list carrying the conditional roles — the base names the --all ack, the
  // annotation-extended list the --role ack, in the emitter's insertion order.
  {
    const root = tmpdir();
    markLive(root);
    const roleOut = await expectOk(() => cmdAbort(root, ["--role", "feature", "--json"]));
    // --all resolves against the config's enabled roles, so exactly one is enabled, the way
    // the section's abort ack test configures it.
    const cfg = defaultConfig();
    for (const id of Object.keys(cfg.roles)) if (id !== "feature") cfg.roles[id]!.enabled = false;
    cfg.roles.feature = { enabled: true, instances: 1 };
    writeJsonFile(configPath(root), cfg);
    const allOut = await expectOk(() => cmdAbort(root, ["--all", "--json"]));
    const list = operatorHelpLists("abort", 1)[0]!;
    const base = list.keys.filter((key) => !list.conditional.includes(key));
    assertOperatorAckFields("abort", base, Object.keys(JSON.parse(allOut.stdout)));
    assertOperatorAckFields("abort", list.keys, Object.keys(JSON.parse(roleOut.stdout)));
  }
  // stop: one list carrying the conditional inMs — the base names the cancel ack, the
  // extension the scheduled ack.
  {
    const root = tmpdir();
    markLive(root);
    const cancelOut = await expectOk(() => cmdStop(root, ["--cancel", "--json"]));
    const schedOut = await expectOk(() => cmdStop(root, ["--in", "2h", "--json"]));
    const list = operatorHelpLists("stop", 1)[0]!;
    const base = list.keys.filter((key) => !list.conditional.includes(key));
    assertOperatorAckFields("stop", base, Object.keys(JSON.parse(cancelOut.stdout)));
    assertOperatorAckFields("stop", list.keys, Object.keys(JSON.parse(schedOut.stdout)));
  }
  // pause: the team, roles and row lists — the two top-level lists deepEqual the team and
  // roles acks; the row list stays skipped.
  {
    const root = tmpdir();
    const teamOut = await expectOk(() => cmdPause(root, ["--json"]));
    const rolesOut = await expectOk(() => cmdPause(root, ["--role", "clean", "--json"]));
    const lists = operatorTopLevelLists("pause");
    assertOperatorAckFields("pause", lists[0]!.keys, Object.keys(JSON.parse(teamOut.stdout)));
    assertOperatorAckFields("pause", lists[1]!.keys, Object.keys(JSON.parse(rolesOut.stdout)));
  }
  // resume: the same three-list shape — the team form needs a standing pause to resume, the
  // roles form a paused role.
  {
    const root = tmpdir();
    await expectOk(() => cmdPause(root));
    await expectOk(() => cmdPause(root, ["--role", "clean"]));
    const teamOut = await expectOk(() => cmdResume(root, ["--json"]));
    const rolesOut = await expectOk(() => cmdResume(root, ["--role", "clean", "--json"]));
    const lists = operatorTopLevelLists("resume");
    assertOperatorAckFields("resume", lists[0]!.keys, Object.keys(JSON.parse(teamOut.stdout)));
    assertOperatorAckFields("resume", lists[1]!.keys, Object.keys(JSON.parse(rolesOut.stdout)));
  }
});

// reclaim carries two lists in its topic — the dry run's document list and the real pass's list
// with the reclaimed variant's conditional keys — against the three --json shapes cmdReclaim
// emits. The dry-run and reclaimed arms spawn git inside the command, and node --test's frames
// flush into an in-process capture across those awaits (exit-capture's scope limit), so every
// payload is measured through a cli() child run — the capture is the child's own pipe — on a
// fresh makeRepo root initialized the way test/cli-operators.test.ts's reclaim payload tests
// initialize theirs: cli's ready-repo gate needs tumwater.json, which makeRepo does not create.

test("the reclaim topic's help field lists deepEqual the --json payloads cmdReclaim emits", async () => {
  const lists = operatorHelpLists("reclaim", 2);
  const real = lists[1]!;
  // The real pass's base names: the list minus the conditional annotations — the abort/stop
  // pattern — naming the requested and nothing_to_reclaim acks' two keys.
  const base = real.keys.filter((key) => !real.conditional.includes(key));
  // The dry-run document: { dryRun, idleReclaimHours, candidates } against the --dry-run --json
  // document's keys on the seeded root the section's dry-run test seeds.
  {
    const root = makeRepo();
    await initProject(root, "reclaim keys-only dry run");
    seedReclaimWorktree(root);
    const r = await cli(root, "reclaim", "--dry-run", "--json");
    assert.equal(r.code, 0);
    assertOperatorAckFields("reclaim", lists[0]!.keys, Object.keys(JSON.parse(r.stdout)));
  }
  // The base names against the requested ack on the live-team seed the section's requests test
  // uses (markLive, the running team consuming the marker).
  {
    const root = makeRepo();
    await initProject(root, "reclaim keys-only requested");
    seedReclaimWorktree(root);
    markLive(root);
    const r = await cli(root, "reclaim", "--json");
    assert.equal(r.code, 0);
    assertOperatorAckFields("reclaim", base, Object.keys(JSON.parse(r.stdout)));
  }
  // ... and against the nothing_to_reclaim ack on a bare initialized repo with no reclaimable
  // worktrees, the shape the section's no-worktrees test exercises.
  {
    const root = makeRepo();
    await initProject(root, "reclaim keys-only nothing");
    const r = await cli(root, "reclaim", "--json");
    assert.equal(r.code, 0);
    assertOperatorAckFields("reclaim", base, Object.keys(JSON.parse(r.stdout)));
  }
  // The annotation-extended list — all six keys — against the reclaimed ack from the in-process
  // cleaning pass the section's cleaning test runs (no live team, the seed it seeds).
  {
    const root = makeRepo();
    await initProject(root, "reclaim keys-only reclaimed");
    seedReclaimWorktree(root);
    const r = await cli(root, "reclaim", "--json");
    assert.equal(r.code, 0);
    assertOperatorAckFields("reclaim", real.keys, Object.keys(JSON.parse(r.stdout)));
  }
});

// The wake topic carries five brace lists — the --list row list {position, roles, atMs} and
// the four acknowledgement lists, the request/scheduled one carrying the conditional inMs and
// atMs annotations and the three cancel lists the conditional roles — against the --json
// payloads cmdWake emits. The wake arms write only marker and state files (no git spawn, the
// reclaim check's cli() child runs), so every payload is measured in-process the way the
// section's wake ack tests do.

test("the wake topic's help field lists deepEqual the --json payloads cmdWake emits", async () => {
  const lists = operatorHelpLists("wake", 5);
  // The row list: wakeList emits the rows as a JSON array, and the rows' keys stay pinned by
  // the section's --list tests — skipped like pause's and resume's {role, status} rows, its
  // absence a loud failure.
  const isWakeRowList = (list: OperatorHelpList): boolean =>
    list.keys.length === 3 &&
    list.keys[0] === "position" &&
    list.keys[1] === "roles" &&
    list.keys[2] === "atMs" &&
    list.conditional.length === 0;
  const rows = lists.filter(isWakeRowList);
  assert.ok(rows.length === 1, `help wake carries ${rows.length} row lists, expected one {position, roles, atMs}`);
  const acks = lists.filter((list) => !isWakeRowList(list));
  // The request/scheduled list: the base names the immediate ack, the annotation-extended list
  // the scheduled ack — inMs and atMs between roles and live, the emitter's insertion order.
  {
    const immediateRoot = tmpdir();
    const immediate = await expectOk(() => cmdWake(immediateRoot, ["--json"]));
    const scheduledRoot = tmpdir();
    const scheduled = await expectOk(() => cmdWake(scheduledRoot, ["--in", "2h", "--json"]));
    const list = acks[0]!;
    const base = list.keys.filter((key) => !list.conditional.includes(key));
    assertOperatorAckFields("wake", base, Object.keys(JSON.parse(immediate.stdout)));
    assertOperatorAckFields("wake", list.keys, Object.keys(JSON.parse(scheduled.stdout)));
  }
  // The bare-cancel list: the base names the no_scheduled_wake ack on a fresh root, the
  // annotation-extended list the cancelled ack on a root holding a scheduled wake.
  {
    const emptyRoot = tmpdir();
    const empty = await expectOk(() => cmdWake(emptyRoot, ["--cancel", "--json"]));
    const seededRoot = tmpdir();
    requestWake(seededRoot, ["clean"], 3_600_000);
    const cancelled = await expectOk(() => cmdWake(seededRoot, ["--cancel", "--role", "clean", "--json"]));
    const list = acks[1]!;
    const base = list.keys.filter((key) => !list.conditional.includes(key));
    assertOperatorAckFields("wake", base, Object.keys(JSON.parse(empty.stdout)));
    assertOperatorAckFields("wake", list.keys, Object.keys(JSON.parse(cancelled.stdout)));
  }
  // The --cancel <n> hit list: the base names the unscoped hit, the extension the scoped one —
  // each on its own seeded root, the unscoped cancel consuming the wake the scoped form needs.
  {
    const hitRoot = tmpdir();
    requestWake(hitRoot, ["clean"], 3_600_000);
    const hit = await expectOk(() => cmdWake(hitRoot, ["--cancel", "1", "--json"]));
    const scopedRoot = tmpdir();
    requestWake(scopedRoot, ["clean"], 3_600_000);
    const scopedHit = await expectOk(() => cmdWake(scopedRoot, ["--cancel", "1", "--role", "clean", "--json"]));
    const list = acks[2]!;
    const base = list.keys.filter((key) => !list.conditional.includes(key));
    assertOperatorAckFields("wake", base, Object.keys(JSON.parse(hit.stdout)));
    assertOperatorAckFields("wake", list.keys, Object.keys(JSON.parse(scopedHit.stdout)));
  }
  // The --cancel <n> miss list: the base names the not_found ack, the extension the scoped
  // miss — position 9 past the seeded list on each root.
  {
    const missRoot = tmpdir();
    requestWake(missRoot, ["clean"], 3_600_000);
    const miss = await expectOk(() => cmdWake(missRoot, ["--cancel", "9", "--json"]));
    const scopedRoot = tmpdir();
    requestWake(scopedRoot, ["clean"], 3_600_000);
    const scopedMiss = await expectOk(() => cmdWake(scopedRoot, ["--cancel", "9", "--role", "clean", "--json"]));
    const list = acks[3]!;
    const base = list.keys.filter((key) => !list.conditional.includes(key));
    assertOperatorAckFields("wake", base, Object.keys(JSON.parse(miss.stdout)));
    assertOperatorAckFields("wake", list.keys, Object.keys(JSON.parse(scopedMiss.stdout)));
  }
});
