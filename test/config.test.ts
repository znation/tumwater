import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  changedConfigKeys,
  customRoleNames,
  defaultConfig,
  isCustomRole,
  knownRoleIds,
  knownRoleIdsCached,
  loadConfig,
  loadConfigCached,
  loadConfigSafe,
  saveConfig,
} from "../src/config/config.js";
import { exampleConfigProblem, exampleDrift, seedConfig } from "../src/config/config-example.js";
import { configForRole } from "../src/config/config-views.js";
import { exampleConfigPath } from "../src/paths.js";
import { validateConfig } from "../src/config/config-validation.js";
import { setConfigKey } from "../src/config/config-write.js";
import { allRoleIds } from "../src/roles/roles.js";
import { backdate } from "./helpers/backdate.js";
import { validationError } from "./fixtures/config-fixtures.js";
import { patchFsMethod, withCountedReads } from "./helpers/fs-faults.js";
import { tmpdir, writeConfig, writeMalformedJson } from "./fixtures/repo-fixtures.js";
import { readJson } from "./helpers/json-read.js";

// The longest run a hosted model legitimately took and still merged work (BUGS.md 2026-09-29:
// selfcheck at 185 minutes). A shipped default at or below it re-kills every such run and
// restarts the same long task from scratch — the 2026-09-22 meltdown shape.
const LONGEST_LEGITIMATE_RUN_S = 185 * 60;

test("the shipped run budget clears the longest legitimate observed run", () => {
  assert.ok(
    defaultConfig().runTimeoutSeconds > LONGEST_LEGITIMATE_RUN_S,
    `runTimeoutSeconds ${defaultConfig().runTimeoutSeconds}s must exceed the longest legitimate run (${LONGEST_LEGITIMATE_RUN_S}s)`,
  );
});

test("defaultConfig reads back the githubIssues defaults", () => {
  assert.deepEqual(defaultConfig().githubIssues, {
    enabled: true,
    close: true,
    scanIntervalMinutes: 60,
    authors: "collaborators",
    mirrorLabel: "tumwater",
  });
});

test("validateConfig rejects a githubIssues scan interval under 15 minutes, and names the key", () => {
  assert.throws(
    () => validateConfig({ githubIssues: { scanIntervalMinutes: 5 } }),
    /githubIssues\.scanIntervalMinutes must be a whole number of minutes, at least 15 \(got 5\)/,
  );
  assert.doesNotThrow(() => validateConfig({ githubIssues: { scanIntervalMinutes: 15 } }));
});

test("validateConfig rejects a githubIssues authors value other than collaborators or anyone", () => {
  assert.throws(
    () => validateConfig({ githubIssues: { authors: "everyone" } }),
    /githubIssues\.authors must be "collaborators" or "anyone" \(got "everyone"\)/,
  );
  assert.doesNotThrow(() => validateConfig({ githubIssues: { authors: "anyone" } }));
});

test("validateConfig suggests the closest githubIssues authors value for a near miss", () => {
  assert.throws(
    () => validateConfig({ githubIssues: { authors: "collaborator" } }),
    /githubIssues\.authors must be "collaborators" or "anyone" \(got "collaborator"\) — did you mean `collaborators`\?/,
  );
  assert.throws(
    () => validateConfig({ githubIssues: { authors: "banana" } }),
    (err: Error) => !err.message.includes("did you mean"),
  );
});

test("validateConfig rejects a blank or comma-bearing githubIssues mirrorLabel", () => {
  assert.throws(() => validateConfig({ githubIssues: { mirrorLabel: "  " } }), /githubIssues\.mirrorLabel must not be empty/);
  assert.throws(
    () => validateConfig({ githubIssues: { mirrorLabel: "a,b" } }),
    /githubIssues\.mirrorLabel must not contain a comma/,
  );
});

test("defaultConfig enables every role including director, except the opt-in selfcheck and feedback", () => {
  const config = defaultConfig();
  for (const id of allRoleIds()) {
    if (id === "selfcheck" || id === "feedback") continue;
    assert.equal(config.roles[id]?.enabled, true, `role ${id} should default enabled`);
  }
  // Selfcheck files only harness bugs from the harness's own event log, so on any other project
  // its findings land in the wrong backlog; tumwater's own tumwater.example.json opts in.
  // Feedback files the same digest's findings as GitHub issues upstream, so nothing leaves the
  // machine until the operator opts in (plans/feedback-role.md).
  assert.equal(config.roles.selfcheck?.enabled, false);
  assert.equal(config.roles.feedback?.enabled, false);
  assert.ok(config.maxConcurrent >= 1);
  // Merge queue 5/5: the batch cap defaults to 3 — the team's realistic concurrent-role count.
  assert.equal(config.mergeBatchMax, 3);
  // Land-queue speed 2b: two check suites at once, process-wide.
  assert.equal(config.maxConcurrentChecks, 2);
  assert.ok(config.idleBackoff.maxSeconds >= config.idleBackoff.initialSeconds);
});

test("defaultConfig gives the slow-clock roles their clocks and no other role one", () => {
  // Regression: feature run 49 set this via `roles.steward.minRunIntervalSeconds = …`,
  // which does not compile under noUncheckedIndexedAccess — a broken build merged on main.
  const config = defaultConfig();
  assert.equal(configForRole(config, "steward").minRunIntervalSeconds, 21600);
  assert.equal(configForRole(config, "qa").minRunIntervalSeconds, 7200);
  assert.equal(configForRole(config, "ci").minRunIntervalSeconds, 7200);
  assert.equal(configForRole(config, "selfcheck").minRunIntervalSeconds, 7200);
  assert.equal(configForRole(config, "feedback").minRunIntervalSeconds, 7200);
  // The bookkeeping roles: readme batches merges into one sync per half hour, plan re-audits
  // at most hourly — in dogfood the two were 30% of all commits at the global 20 s clock.
  assert.equal(configForRole(config, "readme").minRunIntervalSeconds, 1800);
  assert.equal(configForRole(config, "plan").minRunIntervalSeconds, 3600);
  // Organize restructures at most hourly — at the global clock it reorganized the whole tree
  // one directory per run.
  assert.equal(configForRole(config, "organize").minRunIntervalSeconds, 3600);
  const slow = new Set(["steward", "qa", "ci", "selfcheck", "feedback", "readme", "plan", "organize"]);
  for (const id of allRoleIds()) {
    if (slow.has(id)) continue;
    // Every other role falls back to the global interval.
    assert.equal(
      configForRole(config, id).minRunIntervalSeconds,
      config.minRunIntervalSeconds,
      `role ${id} should inherit the global minRunIntervalSeconds`,
    );
  }
});

test("defaultConfig carries the thrash thresholds and validation guards them", () => {
  // AC5 (plans/refusal-and-thrash.md): the friction thresholds default to 40 turns / 30
  // minutes, and invalid values are rejected with actionable errors like every other knob.
  const config = defaultConfig();
  assert.equal(config.thrashTurns, 40);
  assert.equal(config.thrashMinutes, 30);
  assert.doesNotThrow(() => validateConfig(config));

  for (const [key, bad] of [
    ["thrashTurns", -1],
    ["thrashMinutes", -0.5],
    ["thrashTurns", "40"],
    ["thrashMinutes", null],
  ] as const) {
    // The "s" flag lets .* cross the newline between the error header and its bulleted
    // problems; without it the anchor matched only single-line messages.
    assert.match(
      validationError({ [key]: bad }),
      new RegExp(`^invalid tumwater\\.json:.*${key} must be a number of 0 or more \\(got ${JSON.stringify(bad)}\\)`, "s"),
      `${key}: ${bad} should be rejected with an actionable error`,
    );
  }
});

test("defaultConfig carries the daily cost budget cap and validation guards it", () => {
  // AC1 (plans/daily-cost-budget.md): an unattended team must not spend unbounded, so the
  // cap defaults to $50/day; 0 disables. Invalid values are rejected with actionable errors
  // like every other knob.
  const config = defaultConfig();
  assert.equal(config.maxDailyCostUsd, 50);
  assert.doesNotThrow(() => validateConfig({ maxDailyCostUsd: 0 }));

  for (const bad of [-1, "50", null]) {
    // The "s" flag lets .* cross the newline between the error header and its bulleted
    // problems; without it the anchor matched only single-line messages.
    assert.match(
      validationError({ maxDailyCostUsd: bad }),
      // The message names the MAX_SAFE_INTEGER upper bound too (BUGS.md 2026-10-02).
      new RegExp(`^invalid tumwater\\.json:.*maxDailyCostUsd must be a number of 0 or more, at most ${Number.MAX_SAFE_INTEGER} \\(0 disables\\) \\(got ${JSON.stringify(bad)}\\)`, "s"),
      `maxDailyCostUsd: ${bad} should be rejected with an actionable error`,
    );
  }

  // A typo'd key name would otherwise be silently ignored and the default used — a team
  // that meant to cap its spend would then spend unbounded. TOP_LEVEL_KEYS must fail it.
  assert.match(
    validationError({ maxDailyCostUss: 50 }),
    /unknown key "maxDailyCostUss" in tumwater\.json \(valid keys: .*maxDailyCostUsd.*\)/,
  );

  // plans/portability.md §5/7: agentBin is a known top-level key, must be a string, and a
  // blank value is rejected — it would silently fall back to "pi" instead of the binary
  // the operator named, the same silent-ignore class baseBranch's emptiness rule covers.
  assert.doesNotThrow(() => validateConfig({ agentBin: "/opt/pi/bin/pi" }));
  assert.match(
    validationError({ agentBin: 42 }),
    /agentBin must be a string \(got 42\)/,
  );
  assert.match(
    validationError({ agentBin: "  " }),
    /agentBin must not be empty \(got "  "\)/,
  );

  // loadConfig over an existing file lacking the key picks up the default without editing.
  const dir = tmpdir();
  writeConfig(dir, { model: "sonnet" });
  const loaded = loadConfig(dir);
  assert.equal(loaded.model, "sonnet");
  assert.equal(loaded.maxDailyCostUsd, 50);
});

test("defaultConfig carries the disk floor and validation guards it", () => {
  // plans/disk-floor.md part 1/4: 10 GB by default, 0 disables the hold; a negative or
  // non-number is rejected with an actionable error like every other knob.
  assert.equal(defaultConfig().diskHoldGB, 10);
  // Part 2/4: pressure reclaim defaults to 40 GB and must sit at or above the hold floor.
  assert.equal(defaultConfig().diskReclaimGB, 40);
  // Part 3/4: idle reclaim defaults to 24 hours; 0 disables it.
  assert.equal(defaultConfig().worktreeIdleReclaimHours, 24);
  assert.doesNotThrow(() => validateConfig({ diskHoldGB: 0 }));
  for (const bad of [-1, "10", null]) {
    assert.match(
      validationError({ diskHoldGB: bad }),
      new RegExp(
        `^invalid tumwater\\.json:.*diskHoldGB must be a number of 0 or more \\(got ${JSON.stringify(bad)}\\)`,
        "s",
      ),
      `diskHoldGB: ${String(bad)} should be rejected with an actionable error`,
    );
  }
  // A file lacking the key picks up the default without editing.
  const dir = tmpdir();
  writeConfig(dir, { model: "sonnet" });
  assert.equal(loadConfig(dir).diskHoldGB, 10);
  assert.equal(loadConfig(dir).diskReclaimGB, 40);
  assert.equal(loadConfig(dir).worktreeIdleReclaimHours, 24);
});

test("loadConfig without a file returns defaults", () => {
  const dir = tmpdir();
  assert.deepEqual(loadConfig(dir), defaultConfig());
});

test("loadConfig merges partial files over defaults", () => {
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "tumwater.json"),
    JSON.stringify({
      model: "sonnet",
      // Above the default initialSeconds, so the merged shape stays valid — a max BELOW
      // the default initial is loadConfig's rejection, tested separately below.
      idleBackoff: { maxSeconds: 7200 },
      roles: { clean: { enabled: false }, perf: { enabled: true } },
    }),
  );
  const config = loadConfig(dir);
  assert.equal(config.model, "sonnet");
  assert.equal(config.idleBackoff.maxSeconds, 7200);
  assert.equal(config.idleBackoff.factor, defaultConfig().idleBackoff.factor);
  assert.equal(config.roles.clean?.enabled, false);
  assert.equal(config.roles.improve?.enabled, true);
  assert.equal(config.roles.perf?.enabled, true);
});

test("loadConfig rejects a backoff max below the initial it would clamp away, naming both values", () => {
  // Judged on the MERGED config (the shape saveConfig gates, so load and save agree): a
  // file naming only maxSeconds is measured against the default initialSeconds it merges
  // with — the same wait scheduleBackoff would silently clamp at runtime.
  const dir = tmpdir();
  writeConfig(dir, { idleBackoff: { maxSeconds: 60 } });
  assert.throws(
    () => loadConfig(dir),
    /idleBackoff\.maxSeconds \(60\) must be ≥ idleBackoff\.initialSeconds \(120\)/,
  );
  // And when the file names both keys itself.
  writeConfig(dir, { idleBackoff: { initialSeconds: 300, maxSeconds: 60 } });
  assert.throws(
    () => loadConfig(dir),
    /idleBackoff\.maxSeconds \(60\) must be ≥ idleBackoff\.initialSeconds \(300\)/,
  );
});

test("loadConfig enables qa with its slow clock when the file omits it", () => {
  // This repo's tumwater.json lists every other role but not qa (or steward): per-role
  // defaults merge in for ids absent from the file, so enabling needs no config edit.
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "tumwater.json"),
    JSON.stringify({ roles: { feature: { enabled: true } } }),
  );
  const config = loadConfig(dir);
  assert.equal(config.roles.qa?.enabled, true);
  assert.equal(configForRole(config, "qa").minRunIntervalSeconds, 7200);
});

test("saveConfig round-trips", () => {
  const dir = tmpdir();
  const config = defaultConfig();
  config.provider = "anthropic";
  saveConfig(dir, config);
  assert.deepEqual(loadConfig(dir), config);
});

// config-views.ts's derived views (configForRole, reviewConfig, reviewRunConfig,
// fallbackPair, applyFallbackModel) have their own topic file: test/config-views.test.ts.

// --- loadConfigCached: the stat-keyed cache behind every poll's config reload ---

test("an unchanged tumwater.json is served from the stat-keyed cache without re-reading", async () => {
  const dir = tmpdir();
  writeConfig(dir, { model: "sonnet" });
  assert.equal(loadConfigCached(dir).config?.model, "sonnet"); // populates the cache
  await withCountedReads((reads) => {
    assert.equal(loadConfigCached(dir).config?.model, "sonnet"); // unchanged — no file I/O at all
    assert.equal(reads(), 0);
    // Each call still gets its own config: mutating one result must not poison the cache.
    const cfg = loadConfigCached(dir).config!;
    cfg.maxConcurrent = 99;
    assert.ok(cfg.roles.plan, "plan is in the catalog — defaultConfig enables every role");
    cfg.roles.plan.enabled = false;
    assert.equal(loadConfigCached(dir).config?.maxConcurrent, defaultConfig().maxConcurrent);
    assert.equal(loadConfigCached(dir).config?.roles.plan?.enabled, true);
  });
});

test("a same-size tumwater.json edit is picked up via mtime, not just size", () => {
  const dir = tmpdir();
  writeConfig(dir, { model: "sonnet" });
  assert.equal(loadConfigCached(dir).config?.model, "sonnet");
  // Replace the model value with different text of the EXACT same length: size alone cannot
  // detect the change, so mtime must be part of the cache key. utimes forces a distinct mtime
  // regardless of filesystem timestamp granularity (two fast writes could otherwise share one).
  const edited = JSON.stringify({ model: "opus-4" });
  assert.equal(edited.length, JSON.stringify({ model: "sonnet" }).length);
  fs.writeFileSync(path.join(dir, "tumwater.json"), edited);
  backdate(path.join(dir, "tumwater.json"), -5000);
  assert.equal(loadConfigCached(dir).config?.model, "opus-4");
});

test("a broken tumwater.json is not cached: every poll retries and a repair recovers", () => {
  const dir = tmpdir();
  writeConfig(dir, { model: "sonnet" });
  assert.equal(loadConfigCached(dir).config?.model, "sonnet"); // healthy baseline is cached
  writeMalformedJson(path.join(dir, "tumwater.json"));
  const reads = withCountedReads(() => {
    const broken = loadConfigCached(dir);
    assert.equal(broken.config, undefined);
    assert.match(broken.error ?? "", /not valid JSON/);
    // Still torn on the next poll: retried with a fresh read (nothing was cached), so a
    // repair is picked up immediately — a cached error would wedge last-known-good forever.
    assert.match(loadConfigCached(dir).error ?? "", /not valid JSON/);
  });
  assert.equal(reads, 2);
  writeConfig(dir, { model: "haiku" });
  assert.equal(loadConfigCached(dir).config?.model, "haiku"); // repaired — fresh load
});

test("a vanished tumwater.json is reported missing, never as defaults, and its return reloads fresh", () => {
  // BUGS.md 2026-09-23: a merge's fast-forward deleted the live file and the hot-reload served
  // defaultConfig(), silently resetting the team. Missing is its own answer — no config, no
  // error — so the orchestrator can keep its last-known-good exactly as for a broken file.
  const dir = tmpdir();
  assert.deepEqual(loadConfigCached(dir), { missing: true }, "never present: missing too");
  writeConfig(dir, { model: "sonnet", maxConcurrent: 3 });
  assert.equal(loadConfigCached(dir).config?.model, "sonnet"); // healthy baseline is cached
  fs.rmSync(path.join(dir, "tumwater.json"));
  assert.deepEqual(loadConfigCached(dir), { missing: true });
  assert.deepEqual(loadConfigCached(dir), { missing: true }, "still missing on the next poll");
  // loadConfig keeps its first-run contract: an absent file is the bare defaults.
  assert.deepEqual(loadConfig(dir), defaultConfig());
  // The file returning is a fresh load (the stale cache entry was dropped with the vanish).
  writeConfig(dir, { model: "sonnet", maxConcurrent: 3 });
  assert.equal(loadConfigCached(dir).config?.maxConcurrent, 3);
});

test("a tumwater.json deleted between the cache's stat and its read is an error, not defaults", () => {
  // The stat is loadConfigCached's one presence check: a deletion landing just after it (a git
  // checkout unlinking the file mid-poll) must not be re-checked into loadConfig's
  // missing-means-defaults answer — that would reset the team for one poll, the very bug.
  const dir = tmpdir();
  const file = path.join(dir, "tumwater.json");
  fs.writeFileSync(file, JSON.stringify({ model: "sonnet" }));
  const restoreStat = patchFsMethod("statSync", (orig) => (...args) => {
    const st = orig(...args) as fs.Stats;
    if (args[0] === file) fs.rmSync(file); // Vanishes right after the stat saw it.
    return st;
  });
  try {
    const raced = loadConfigCached(dir);
    assert.equal(raced.config, undefined, "no defaults config for a file that was just there");
    assert.match(raced.error ?? "", /ENOENT/);
  } finally {
    restoreStat();
  }
  assert.deepEqual(loadConfigCached(dir), { missing: true }, "the next poll sees it missing");
});

test("autoRestart defaults on and is validated as a boolean", () => {
  // Self-redeploy (src/redeploy/redeploy.ts) is the opinionated default for a self-hosting team:
  // the
  // alternative — a process that never reloads its own code — ran ten days stale in dogfood.
  assert.equal(defaultConfig().autoRestart, true);
  assert.throws(
    () => validateConfig({ autoRestart: "yes" }),
    /autoRestart must be true or false \(got "yes"\)/,
  );
  assert.doesNotThrow(() => validateConfig({ autoRestart: false }));
});

test("autoDecide defaults off, loads from a file, and is validated as a boolean", () => {
  // No-decision mode (GitHub issue #10) is opt-in: off, the question flow is unchanged.
  assert.equal(defaultConfig().autoDecide, false);
  const onDir = tmpdir();
  writeConfig(onDir, { autoDecide: true });
  assert.equal(loadConfig(onDir).autoDecide, true, "a file's true loads");
  const offDir = tmpdir();
  writeConfig(offDir, { autoDecide: false });
  assert.equal(loadConfig(offDir).autoDecide, false, "a file's false loads");
  assert.throws(
    () => validateConfig({ autoDecide: "yes" }),
    /autoDecide must be true or false \(got "yes"\)/,
  );
  assert.doesNotThrow(() => validateConfig({ autoDecide: true }));
});

test("maintenanceMode defaults off, loads from a file, and is validated as a boolean", () => {
  // Maintenance mode (GitHub issue #11): off by default, so a config that never names the key
  // behaves exactly as before it existed — the feature-role hold and the plan-role prompt block
  // are parts 2/3 and 3/3 of the series.
  assert.equal(defaultConfig().maintenanceMode, false);
  assert.throws(
    () => validateConfig({ maintenanceMode: "yes" }),
    /maintenanceMode must be true or false \(got "yes"\)/,
  );
  assert.doesNotThrow(() => validateConfig({ maintenanceMode: true }));
  assert.doesNotThrow(() => validateConfig({ maintenanceMode: false }));
  // A file setting the key loads with its value, either boolean.
  const dir = tmpdir();
  writeConfig(dir, { maintenanceMode: true });
  assert.equal(loadConfig(dir).maintenanceMode, true);
  writeConfig(dir, { maintenanceMode: false });
  assert.equal(loadConfig(dir).maintenanceMode, false);
});

// --- User-defined roles (plans/user-defined-loops.md) ---

test("defaultConfig carries no customRoles and no longer exempts tumwater.json from review", () => {
  // Config changes no longer ride the commit path (plans/portability.md §3/7): the director's
  // request file is consumed before any diff exists, so the exemption has nothing left to
  // exempt — and removing it closes the mixed doc-plus-config diff it left unreviewed.
  assert.deepEqual(defaultConfig().customRoles, []);
  assert.ok(
    !defaultConfig().review.exemptPaths.includes("tumwater.json"),
    "tumwater.json has left the default review exemptions",
  );
});

test("loadConfig merges customRoles into roles after the built-ins in array order", () => {
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "tumwater.json"),
    JSON.stringify({
      customRoles: [
        { name: "docs-auditor", task: "Keep the docs current." },
        { name: "perf-hunter", task: "Hunt perf wins." },
      ],
    }),
  );
  const config = loadConfig(dir);
  assert.deepEqual(config.customRoles, [
    { name: "docs-auditor", task: "Keep the docs current." },
    { name: "perf-hunter", task: "Hunt perf wins." },
  ]);
  // Seeded into roles as enabled defaults, appended after every built-in in array order —
  // that single move is what makes runner creation and live enable/disable work unchanged.
  const ids = Object.keys(config.roles);
  assert.deepEqual(ids.slice(-2), ["docs-auditor", "perf-hunter"]);
  for (const id of allRoleIds())
    assert.ok(ids.indexOf(id) < ids.indexOf("docs-auditor"), `built-in ${id} precedes the customs`);
  assert.equal(config.roles["docs-auditor"]?.enabled, true);
  assert.equal(config.roles["perf-hunter"]?.enabled, true);
});

test("loadConfig seeds a custom role whose name collides with an Object.prototype key", () => {
  // Custom names are validated only by charset, and "constructor" passes that lowercase
  // check while colliding with an Object.prototype key. The seeding check read
  // `!merged.roles[c.name]`, and the inherited Object.prototype value is truthy, so the seed
  // was skipped. The role then never became an own key of config.roles, so
  // Object.entries/runnerIds silently dropped it.
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "tumwater.json"),
    JSON.stringify({
      customRoles: [{ name: "constructor", task: "Keep an eye on construction." }],
    }),
  );
  const config = loadConfig(dir);
  assert.ok(
    Object.keys(config.roles).includes("constructor"),
    "constructor custom role is seeded into roles",
  );
  assert.equal(config.roles["constructor"]?.enabled, true);
});

test("loadConfig defaults customRoles to [] when the key is absent", () => {
  const dir = tmpdir();
  writeConfig(dir, { model: "sonnet" });
  assert.deepEqual(loadConfig(dir).customRoles, []);
  // Built-in behavior byte-identical when customRoles is absent.
  const ids = Object.keys(loadConfig(dir).roles);
  for (const id of allRoleIds()) assert.ok(ids.includes(id), `built-in ${id} still present`);
});

test("validateConfig rejects invalid customRoles entries with named errors", () => {
  // Bad name charset: uppercase, leading dash, and over-long names each fail on their own.
  for (const bad of ["Docs", "-lead", "a".repeat(33)]) {
    assert.match(
      validationError({ customRoles: [{ name: bad, task: "t" }] }),
      /customRoles\[0\]\.name "/,
      `bad name ${JSON.stringify(bad)}`,
    );
  }
  // A non-string name and a missing key are named too.
  assert.match(
    validationError({ customRoles: [{ name: 7, task: "t" }] }),
    /customRoles\[0\]\.name must be a string matching/,
  );
  assert.match(
    validationError({ customRoles: [{ task: "t" }] }),
    /customRoles\[0\]\.name must be a string matching.*\(got missing\)/,
  );

  // Collision with a built-in id (including the director) would shadow its prompt.
  for (const colliding of ["feature", "director"]) {
    assert.match(
      validationError({ customRoles: [{ name: colliding, task: "t" }] }),
      /collides with a built-in role id/,
    );
  }

  // Duplicate names within the list.
  assert.match(
    validationError({ customRoles: [{ name: "docs", task: "a" }, { name: "docs", task: "b" }] }),
    /customRoles\[1\]\.name "docs" is duplicated in customRoles/,
  );

  // Empty, whitespace-only, and over-long tasks. A blank-but-non-empty task is rejected the
  // same way an empty one is: it rides into every run prefill as blank text.
  assert.match(validationError({ customRoles: [{ name: "docs", task: "" }] }), /customRoles\[0\]\.task must be a non-empty string \(got ""\)/);
  assert.match(
    validationError({ customRoles: [{ name: "docs", task: "   " }] }),
    /customRoles\[0\]\.task must be a non-empty string \(got "   "\)/,
  );
  const long = "x".repeat(4097);
  assert.match(
    validationError({ customRoles: [{ name: "docs", task: long }] }),
    /customRoles\[0\]\.task is 4097 chars — shorten it to at most 4096/,
  );

  // Container and key-shape violations, like every other section.
  assert.match(validationError({ customRoles: "on" }), /customRoles must be an array of \{ name, task \} entries/);
  assert.match(validationError({ customRoles: ["docs"] }), /customRoles\[0\] must be an object with keys name and task/);
  assert.match(
    validationError({ customRoles: [{ name: "docs", task: "t", model: "big" }] }),
    /unknown key "model" in customRoles\[0\] \(valid keys: name, task\)/,
  );

  // A fully valid entry passes — including the 4096-char boundary.
  assert.doesNotThrow(() =>
    validateConfig({ customRoles: [{ name: "docs-auditor", task: "x".repeat(4096) }] }),
  );
});

test("validateConfig accepts a custom id under roles only when listed in customRoles", () => {
  // The cross-check keeps saveConfig consistent with load-time merging: the file's `roles`
  // section may carry per-role settings for a custom exactly like for built-ins.
  assert.doesNotThrow(() =>
    validateConfig({
      customRoles: [{ name: "docs-auditor", task: "t" }],
      roles: { "docs-auditor": { enabled: false, instructions: "be careful" } },
    }),
  );
  // The same id WITHOUT a matching custom entry is still an unknown role.
  assert.match(
    validationError({ roles: { "docs-auditor": { enabled: true } } }),
    /roles\.docs-auditor is not a known role/,
  );
});

test("a custom listed under roles with per-role settings has them applied like a built-in", () => {
  // The seeded `{ enabled: true }` default yields to the file's overlay — seeding customs
  // BEFORE the overlay loop is what makes this work (Refined 2026-09-12 correction).
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "tumwater.json"),
    JSON.stringify({
      customRoles: [
        { name: "docs-auditor", task: "Keep the docs current." },
        { name: "perf-hunter", task: "Hunt perf wins." },
      ],
      roles: {
        "docs-auditor": { enabled: false, instructions: "be careful", minRunIntervalSeconds: 90 },
      },
    }),
  );
  const config = loadConfig(dir);
  assert.equal(config.roles["docs-auditor"]?.enabled, false, "the file's overlay wins over the seeded default");
  // Per-role fields apply through configForRole exactly like for built-ins.
  const asSeen = configForRole(config, "docs-auditor");
  assert.equal(asSeen.minRunIntervalSeconds, 90);
  assert.equal(config.roles["docs-auditor"]?.instructions, "be careful");
  // A custom absent from `roles` stays enabled.
  assert.equal(config.roles["perf-hunter"]?.enabled, true);
});

test("loadConfigCached hands out independent customRoles arrays", () => {
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "tumwater.json"),
    JSON.stringify({ customRoles: [{ name: "docs-auditor", task: "Keep the docs current." }] }),
  );
  const first = loadConfigCached(dir).config!;
  first.customRoles[0]!.task = "mutated";
  first.roles["docs-auditor"]!.enabled = false;
  // The next poll of an unchanged file must come back clean — cached-config mutation cannot
  // poison later polls (the same contract as piArgs/idleBackoff/review/roles).
  const second = loadConfigCached(dir).config!;
  assert.equal(second.customRoles[0]?.task, "Keep the docs current.");
  assert.equal(second.roles["docs-auditor"]?.enabled, true);
});

test("an invalid customRoles file keeps the team-visible contract: loadConfigSafe returns the error", () => {
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "tumwater.json"),
    JSON.stringify({ customRoles: [{ name: "feature", task: "t" }] }),
  );
  const broken = loadConfigSafe(dir);
  assert.equal(broken.config, undefined);
  assert.match(broken.error ?? "", /collides with a built-in role id/);
});

test("customRoleNames, isCustomRole, and knownRoleIds are the one source of truth for custom ids", () => {
  const config = defaultConfig();
  config.customRoles = [{ name: "docs-auditor", task: "t" }];
  // Pinned to one instance each: at the shipped default knownRoleIds also carries the instance
  // ids, which would bury what this test is about — the customs join exactly once.
  config.roles.feature!.instances = 1;
  config.roles.bugfix!.instances = 1;
  assert.deepEqual(customRoleNames(config), ["docs-auditor"]);
  assert.equal(isCustomRole(config, "docs-auditor"), true);
  assert.equal(isCustomRole(config, "feature"), false);
  // Catalog first, customs appended — the same order as config.roles.
  assert.deepEqual(knownRoleIds(config), [...allRoleIds(), "docs-auditor"]);
  const empty = defaultConfig();
  empty.roles.feature!.instances = 1;
  empty.roles.bugfix!.instances = 1;
  assert.deepEqual(customRoleNames(empty), []);
  assert.deepEqual(knownRoleIds(empty), allRoleIds());
});

test("knownRoleIds carries a multi-instance role's ids (part 5b/7)", () => {
  const config = defaultConfig();
  config.roles.feature = { ...(config.roles.feature ?? { enabled: true }), instances: 2 };
  assert.equal(knownRoleIds(config).includes("feature-2"), true);
  // One instance is the bare id alone: the role id is known exactly while the count covers it.
  config.roles.feature = { ...config.roles.feature, instances: 1 };
  assert.equal(knownRoleIds(config).includes("feature-2"), false);
});

test("knownRoleIdsCached is the one home of the read-only fallback rule", () => {
  // No config: the built-in catalog, without touching loadConfigCached's cache contract.
  assert.deepEqual(knownRoleIdsCached(tmpdir()), allRoleIds());
  // A config with customs: catalog plus the user-defined roles. Both instance roles pinned to 1
  // so the ids listed are the catalog plus the custom, not the shipped default's instances too.
  const withCustom = tmpdir();
  writeConfig(withCustom, {
    customRoles: [{ name: "docs-auditor", task: "t" }],
    roles: { feature: { instances: 1 }, bugfix: { instances: 1 } },
  });
  assert.deepEqual(knownRoleIdsCached(withCustom), [...allRoleIds(), "docs-auditor"]);
  // A transiently broken tumwater.json must not take a read-only view down: it falls back to
  // the built-in catalog rather than refusing every id.
  const broken = tmpdir();
  fs.writeFileSync(path.join(broken, "tumwater.json"), "{");
  assert.deepEqual(knownRoleIdsCached(broken), allRoleIds());
});

// --- The cost n/a fallback model (plans/fallback-model.md) ---

test("fallbackModel is an optional validated key, absent by default", () => {
  // Absent by default: the harness cannot know which model on a given machine is free, so a
  // team that names none keeps the pause behavior it had before this feature.
  assert.equal(defaultConfig().fallbackModel, undefined);
  assert.doesNotThrow(() => validateConfig({ fallbackModel: { provider: "omlx", model: "q" } }));
  assert.doesNotThrow(() => validateConfig({ fallbackModel: { model: "q" } }));

  // A typo'd key would be silently ignored — the team would pause where the operator meant
  // it to keep working — so the key list must fail it, like every other section.
  assert.match(
    validationError({ fallbackModell: { model: "q" } }),
    /unknown key "fallbackModell" in tumwater\.json \(valid keys: .*fallbackModel.*\)/,
  );
  assert.match(
    validationError({ fallbackModel: { modell: "q" } }),
    /unknown key "modell" in fallbackModel \(valid keys: provider, model, thinking\)/,
  );
  assert.match(validationError({ fallbackModel: "omlx" }), /fallbackModel must be an object/);
  assert.match(validationError({ fallbackModel: { model: 7 } }), /fallbackModel\.model must be a string/);
  // An empty string names nothing either: pi-args.ts skips it and fallbackPair drops it, so the
  // fallback would never engage despite the section passing the shape checks.
  assert.match(
    validationError({ fallbackModel: { provider: "" } }),
    /fallbackModel\.provider must not be empty \(got ""\)/,
  );
  // An empty object names nothing, so it would silently never engage — reject it outright.
  assert.match(validationError({ fallbackModel: {} }), /fallbackModel must name a provider or a model/);
});

test("loadConfig round-trips fallbackModel and owns its object", () => {
  const dir = tmpdir();
  const config = defaultConfig();
  config.fallbackModel = { provider: "omlx", model: "local-free" };
  saveConfig(dir, config);
  const loaded = loadConfig(dir);
  assert.deepEqual(loaded.fallbackModel, { provider: "omlx", model: "local-free" });
  // Two loads must not share the object: a caller mutating one result cannot poison the other
  // (the contract every other section already keeps).
  const again = loadConfigCached(dir).config;
  assert.notEqual(again?.fallbackModel, loaded.fallbackModel);
  assert.deepEqual(again?.fallbackModel, loaded.fallbackModel);
});

// --- changedConfigKeys ---

test("changedConfigKeys reports added, removed, and changed top-level keys", () => {
  const prev = defaultConfig();
  const next = defaultConfig();
  next.provider = "huggingface"; // present in both, changed
  delete (next as { mergeBatchMax?: number }).mergeBatchMax; // removed
  (next as unknown as Record<string, unknown>).piArgs = ["--foo"]; // changed array
  assert.deepEqual(changedConfigKeys(prev, next), ["mergeBatchMax", "piArgs", "provider"]);
  // A key only in one object is still reported; unknown keys are surfaced rather than dropped.
  (prev as unknown as Record<string, unknown>).unknownKey = 1;
  assert.deepEqual(changedConfigKeys(prev, next), ["mergeBatchMax", "piArgs", "provider", "unknownKey"]);
});

test("changedConfigKeys reports a roles.<id> edit per role, never the whole roles map", () => {
  const prev = defaultConfig();
  const next = defaultConfig();
  next.roles.feature = { ...next.roles.feature!, model: "bigger" };
  assert.deepEqual(changedConfigKeys(prev, next), ["roles.feature"]);
  // Adding a custom role names both `customRoles` and the affected role entry.
  const added = defaultConfig();
  added.customRoles.push({ name: "docs-auditor", task: "Keep docs current." });
  added.roles["docs-auditor"] = { enabled: true };
  assert.deepEqual(changedConfigKeys(prev, added), ["customRoles", "roles.docs-auditor"]);
  // Removing one reports the same two.
  assert.deepEqual(changedConfigKeys(added, prev), ["customRoles", "roles.docs-auditor"]);
});

test("changedConfigKeys ignores key order and reports nested section names", () => {
  const prev = defaultConfig();
  // A key-order-only rewrite of identical content reports nothing.
  const reordered = JSON.parse(JSON.stringify(prev)) as ReturnType<typeof defaultConfig>;
  const reorder = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(reorder);
    if (v && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v as Record<string, unknown>).sort().reverse())
        out[k] = reorder((v as Record<string, unknown>)[k]);
      return out;
    }
    return v;
  };
  assert.deepEqual(changedConfigKeys(prev, reorder(reordered) as never), []);
  // Sub-key edits of a section report the section name, not each leaf.
  const tuned = defaultConfig();
  tuned.idleBackoff = { ...tuned.idleBackoff, maxSeconds: 1 };
  tuned.review = { ...tuned.review, enabled: !tuned.review.enabled };
  tuned.roles.feature = { ...tuned.roles.feature!, thinking: "high" };
  assert.deepEqual(changedConfigKeys(prev, tuned), ["idleBackoff", "review", "roles.feature"]);
});

test("changedConfigKeys skips maxConcurrent and sessionRetentionDays, which have their own events", () => {
  const prev = defaultConfig();
  const next = defaultConfig();
  next.maxConcurrent = prev.maxConcurrent + 1;
  next.sessionRetentionDays = prev.sessionRetentionDays + 1;
  assert.deepEqual(changedConfigKeys(prev, next), []);
});

test("seedConfig overlays a valid tumwater.example.json on the defaults", () => {
  const root = tmpdir();
  fs.writeFileSync(
    exampleConfigPath(root),
    JSON.stringify({ minRunIntervalSeconds: 45, review: { enabled: false } }),
  );
  const seeded = seedConfig(root);
  const base = defaultConfig();
  assert.equal(seeded.minRunIntervalSeconds, 45);
  // The template's partial review section merges over the default's, like loadConfig's would.
  assert.deepEqual(seeded.review, { ...base.review, enabled: false });
  // Untouched keys keep the defaults: the template is a baseline, not a whole config.
  assert.equal(seeded.maxConcurrent, base.maxConcurrent);
  assert.deepEqual(Object.keys(seeded.roles), Object.keys(base.roles));
});

test("seedConfig + saveConfig round-trips a template that sets backends.pi.args", () => {
  const root = tmpdir();
  fs.writeFileSync(exampleConfigPath(root), JSON.stringify({ backends: { pi: { args: ["--new"] } } }));
  const seeded = seedConfig(root);
  // The merged seed carries the default piArgs beside the template's backends.pi.args; saving
  // must collapse them so the freshly written tumwater.json reloads.
  saveConfig(root, seeded);
  const raw = readJson(path.join(root, "tumwater.json")) as Record<string, unknown>;
  assert.ok(!("piArgs" in raw), "the default piArgs is not written beside backends.pi.args");
  assert.deepEqual((raw.backends as Record<string, Record<string, unknown>>).pi, { args: ["--new"] });
  assert.doesNotThrow(() => loadConfig(root), "the seeded config reloads");
});

test("seedConfig falls back to the defaults with no example, a malformed one, or an invalid one", () => {
  const none = seedConfig(tmpdir());
  assert.deepEqual(none, defaultConfig());

  const malformed = tmpdir();
  writeMalformedJson(exampleConfigPath(malformed));
  // Seeding never throws — init must not die on a bad template.
  assert.deepEqual(seedConfig(malformed), defaultConfig());

  const invalid = tmpdir();
  fs.writeFileSync(
    exampleConfigPath(invalid),
    JSON.stringify({ minRunIntervalSeconds: -5 }),
  );
  assert.deepEqual(seedConfig(invalid), defaultConfig());
});

test("exampleConfigProblem names a broken template and stays null on a usable one", () => {
  // Absent template: nothing to serve, no problem to report.
  assert.equal(exampleConfigProblem(tmpdir()), null);

  const valid = tmpdir();
  fs.writeFileSync(exampleConfigPath(valid), JSON.stringify({ minRunIntervalSeconds: 45 }));
  assert.equal(exampleConfigProblem(valid), null);

  // A parse failure must name the example file, not leave a bare syntax error for the
  // operator to attribute to the wrong file.
  const malformed = tmpdir();
  writeMalformedJson(exampleConfigPath(malformed));
  assert.match(exampleConfigProblem(malformed) ?? "", /tumwater\.example\.json is not valid JSON/);

  // A validation failure carries the full problem list under the example's name — the same
  // wording loadConfig throws for tumwater.json, relabeled so it cannot be misread.
  const invalid = tmpdir();
  fs.writeFileSync(exampleConfigPath(invalid), JSON.stringify({ minRunIntervalSeconds: -5 }));
  const problem = exampleConfigProblem(invalid) ?? "";
  assert.match(problem, /invalid tumwater\.example\.json/);
  assert.match(problem, /minRunIntervalSeconds/);

  // A non-object template reads as invalid, not as "must be a JSON object" twice over.
  const nonObject = tmpdir();
  fs.writeFileSync(exampleConfigPath(nonObject), "[1]");
  assert.match(exampleConfigProblem(nonObject) ?? "", /tumwater\.example\.json must be a JSON object/);
});

test("the tracked tumwater.example.json validates and seeds its own opt-ins over the defaults", () => {
  // The repo's own template, read from process.cwd() as post-merge-review.test.ts does: a
  // rename or removal in config-schema.ts's allow-list must fail here, not silently rot the
  // template every fresh clone seeds from.
  assert.equal(exampleConfigProblem(process.cwd()), null);

  // Expected values come from the template file's content, not from the code under test.
  const template = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), "tumwater.example.json"), "utf8"),
  ) as { mergeBatchMax: number; roles: { selfcheck: { enabled: boolean } } };
  const seeded = seedConfig(process.cwd());
  const seededRoles = seeded.roles as Record<string, { enabled: boolean }>;
  assert.equal(seeded.mergeBatchMax, template.mergeBatchMax);
  assert.equal(seededRoles.selfcheck?.enabled, template.roles.selfcheck.enabled);
  // defaultConfig() resolves selfcheck to enabled: false (opt-in), so the assertion above
  // only holds when the template actually seeded over the defaults.
  const baseRoles = defaultConfig().roles as Record<string, { enabled: boolean }>;
  assert.equal(baseRoles.selfcheck?.enabled, false);
});

test("exampleDrift names template keys the local config lacks, and nothing else", () => {
  const root = tmpdir();
  fs.writeFileSync(
    exampleConfigPath(root),
    JSON.stringify({ minRunIntervalSeconds: 45, mergeBatchMax: 2 }),
  );
  // No local file yet: nothing to compare, so no drift.
  assert.deepEqual(exampleDrift(root), []);

  writeConfig(root, { mergeBatchMax: 3 });
  // Whole-key comparison: a key present in both files is the local file's business even when
  // the values differ; only keys the template sets and the file lacks are drift.
  assert.deepEqual(exampleDrift(root), ["minRunIntervalSeconds"]);

  fs.writeFileSync(
    path.join(root, "tumwater.json"),
    JSON.stringify({ minRunIntervalSeconds: 20, mergeBatchMax: 3 }),
  );
  assert.deepEqual(exampleDrift(root), []);

  // Unparseable files and non-objects on either side are silence, not a crash.
  fs.writeFileSync(path.join(root, "tumwater.json"), "{ broken");
  assert.deepEqual(exampleDrift(root), []);
  fs.writeFileSync(path.join(root, "tumwater.json"), "[1]");
  assert.deepEqual(exampleDrift(root), []);
  fs.writeFileSync(exampleConfigPath(root), "{ broken");
  assert.deepEqual(exampleDrift(root), []);
  assert.deepEqual(exampleDrift(tmpdir()), []);
});

test("a config set refuses the removed window-reserve keys by name", () => {
  const dir = tmpdir();
  // The top-level legacy reserve key is gone from TOP_LEVEL_KEYS: refused by name.
  const top = setConfigKey(dir, "claudeWindowReserve", '{"seven_day":0.8}');
  assert.equal(top.ok, false);
  if (!top.ok) assert.match(top.error, /unknown config key "claudeWindowReserve"/);
  // The nested per-backend reserve is gone from the backend's valid fields: refused by name.
  const nested = setConfigKey(dir, "backends.claude.windowReserve", '{"seven_day":0.8}');
  assert.equal(nested.ok, false);
  if (!nested.ok)
    assert.match(nested.error, /unknown backend field "windowReserve" for backends\.claude \(valid fields: bin, args, configDir\)/);
});
