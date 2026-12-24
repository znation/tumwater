import test from "node:test";
import { readJson } from "./helpers/json-read.js";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  conflictAttempts,
  freshRunnerState,
  freshlyWoken,
  hasOutstandingWork,
  saveRunnerState,
  stateSkipReason,
  zeroCounters,
} from "../src/runner/runner-state.js";
import { allLiveClaims, loadRunnerState, reviewingRuns } from "../src/runner/runner-state-load.js";
import { isTeamPaused, pauseTeam, resumeTeam } from "../src/team/team-state.js";
import { orchestratorAlive, readOrchestratorInfo } from "../src/team/team-orchestrator-info.js";
import { dailyCost, todayStamp } from "../src/budget/budget.js";
import type { RunnerState } from "../src/runner/runner-state-types.js";
import { orchestratorStatePath, pausedPath, statePath } from "../src/paths.js";
import { tmpdir, initializedRepo, writeMalformedJson } from "./fixtures/repo-fixtures.js";
import { makeRoleRunner } from "./fixtures/runner-fixtures.js";
import { withIdlePi } from "./fakes/fake-pi.js";
import { patchFsMethod, errnoError } from "./helpers/fs-faults.js";
import { writeOrchestratorMarker, warningMessages } from "./fixtures/log-fixtures.js";
import { ensureParentDir } from "../src/files/files.js";
import { backdate } from "./helpers/backdate.js";

/** The persisted-state file's own tests (src/runner/runner-state.ts, whose published shape is
 * runner-state-types.ts): fresh defaults, the tolerant load, the atomic save, the counter reset —
 * and the orchestrator info file, whose readers live in team/team-orchestrator-info.ts but whose
 * shape is pinned beside the state convention it mirrors.
 * The run-apply.ts scheduling policy's tests live in run-apply.test.ts. */

/** Every field a fresh state has must hold its default value (extra junk keys are allowed). */
function assertFreshFields(s: RunnerState, role: string): void {
  const fresh = freshRunnerState(role);
  for (const key of Object.keys(fresh)) {
    assert.equal(
      s[key as keyof RunnerState],
      fresh[key as keyof RunnerState],
      `field ${key} should keep its default`,
    );
  }
}

test("loadRunnerState returns fresh defaults when no file exists", () => {
  const dir = tmpdir();
  assert.deepEqual(loadRunnerState(dir, "clean"), freshRunnerState("clean"));
});

test("pauseTeam and resumeTeam write the pause marker and report whether state changed", () => {
  const dir = tmpdir(); // fresh repo: no .tumwater/ yet — writeJsonAtomic must create it
  assert.equal(isTeamPaused(dir), false);

  assert.equal(pauseTeam(dir), true, "the first pause changes state");
  assert.equal(isTeamPaused(dir), true);
  const marker = readJson(pausedPath(dir)) as { at: number };
  assert.deepEqual(Object.keys(marker), ["at"], "the marker keeps the CLI's { at } shape");
  assert.equal(typeof marker.at, "number");

  assert.equal(pauseTeam(dir), false, "a repeat pause is a no-op");
  assert.equal(isTeamPaused(dir), true);

  assert.equal(resumeTeam(dir), true, "resume lifts the marker");
  assert.equal(isTeamPaused(dir), false);
  assert.equal(fs.existsSync(pausedPath(dir)), false);

  assert.equal(resumeTeam(dir), false, "resume without a marker is a no-op");
});

test("a state file carrying a stale legacy role id loads under the requested id and saves there", () => {
  // migrateLegacyRoleIds renamed state/dry.json to state/dedupe.json without rewriting the
  // `role` field, so the file holds `"role": "dry"`. loadRunnerState must treat the file
  // name as the identity — otherwise the saved role wins, saveRunnerState writes back under
  // the retired id, and every start reloads the frozen copy.
  const dir = tmpdir();
  const file = statePath(dir, "dedupe");
  ensureParentDir(file);
  fs.writeFileSync(file, JSON.stringify({ role: "dry", runs: 3, commits: 1 })); // retired-name-ok: legacy role id
  const s = loadRunnerState(dir, "dedupe");
  assert.equal(s.role, "dedupe");
  assert.equal(s.runs, 3, "the stale-role file's data still loads");
  // The next save must land under the requested id, not the stale id.
  fs.writeFileSync(statePath(dir, "dry"), JSON.stringify({ role: "dry", runs: 0 }));
  saveRunnerState(dir, s);
  assert.equal(JSON.parse(fs.readFileSync(statePath(dir, "dedupe"), "utf8")).role, "dedupe");
});

test("saveRunnerState creates the state dir and round-trips without leaving a temp file", () => {
  const dir = tmpdir();
  const s = freshRunnerState("feature");
  s.runs = 7;
  s.generatedTokens = 123456;
  s.lastResult = "changed";
  saveRunnerState(dir, s); // .tumwater/ does not exist yet
  assert.ok(fs.existsSync(statePath(dir, "feature")));
  const stateDir = path.dirname(statePath(dir, "feature"));
  assert.deepEqual(fs.readdirSync(stateDir), ["feature.json"], "no .tmp leftovers");
  assert.deepEqual(loadRunnerState(dir, "feature"), s);
});

test("allLiveClaims serves an unchanged state dir from its map cache and re-derives when a claim write changes it", (t) => {
  const dir = tmpdir();
  const stateDir = path.dirname(statePath(dir, "feature-2"));
  // Put the directory's stamp in the past so the next real claim write (a tmp+rename, which
  // moves the directory's mtime to now) is guaranteed to differ from the stamp the cache
  // recorded — on a coarse clock too. The write itself, not a manual utimes, must be what
  // invalidates the map: that is the production mechanism (and the RISK) this test exists to
  // pin, so a save that failed to bump the directory's stat must fail the test.
  const ageDir = (ms: number): void => backdate(stateDir, ms);
  const claim = (key: string) => ({ file: "PLANS.md" as const, key, title: key, at: 1, source: "assigned" as const });

  assert.deepEqual([...allLiveClaims(dir)], [], "no state directory reads as no claims");
  saveRunnerState(dir, { ...loadRunnerState(dir, "feature-2"), claim: claim("alpha") });
  ageDir(5000);
  assert.deepEqual([...allLiveClaims(dir)], [["alpha", "feature-2"]]);

  // Cache hit: the state directory's stat is unchanged, so a repeat call must serve the whole
  // map without re-reading any role's state file.
  const original = fs.readFileSync.bind(fs);
  let reads = 0;
  t.mock.method(fs, "readFileSync", ((...args: unknown[]) => {
    if (typeof args[0] === "string" && args[0].startsWith(stateDir + path.sep)) reads++;
    return original(...(args as [string | URL, "utf8"]));
  }) as typeof fs.readFileSync);
  try {
    assert.deepEqual([...allLiveClaims(dir)], [["alpha", "feature-2"]]);
  } finally {
    t.mock.restoreAll();
  }
  assert.equal(reads, 0, "an unchanged state directory must not re-read the role state files");

  // …and a hit stats no individual role file: the whole-map cache subsumes the per-file stat
  // walk allLiveClaims used to redo on every call.
  const originalStat = fs.statSync.bind(fs);
  let roleFileStats = 0;
  t.mock.method(fs, "statSync", ((...args: unknown[]) => {
    if (typeof args[0] === "string" && path.dirname(args[0]) === stateDir) roleFileStats++;
    return originalStat(...(args as [string]));
  }) as typeof fs.statSync);
  try {
    assert.deepEqual([...allLiveClaims(dir)], [["alpha", "feature-2"]]);
  } finally {
    t.mock.restoreAll();
  }
  assert.equal(roleFileStats, 0, "a hit must not stat the individual role state files");

  // The release reaches the map: the atomic save's tmp+rename moves the directory's stat to
  // real now, distinct from the cached past stamp, so the cache must miss and rebuild without
  // the claim even though nothing else touched the directory.
  saveRunnerState(dir, { ...loadRunnerState(dir, "feature-2"), claim: undefined });
  assert.deepEqual([...allLiveClaims(dir)], []);

  // A changed claim key is likewise visible: seed the cache with a past stamp again, then let
  // the next real write move it.
  ageDir(5000);
  assert.deepEqual([...allLiveClaims(dir)], []);
  saveRunnerState(dir, { ...loadRunnerState(dir, "feature-2"), claim: claim("beta") });
  assert.deepEqual([...allLiveClaims(dir)], [["beta", "feature-2"]]);
});

// A state file whose JSON carries a different `role` than its name — the stale-role split
// BUGS.md 2026-10-23 describes. The legacy role-id migration renames the file (LEGACY_ROLE_IDS
// maps `telemetry` → `selfcheck`, `dry` → `dedupe`) but cannot rewrite the `role` a saved state
// already carries, so the file sits under its new name with the old role inside. The file name
// is the identity: the load keeps the requested id so the state saves back under that name
// instead of recreating the frozen old-id split on every start.
test("loadRunnerState treats the file name as the id, even when the JSON's role differs", () => {
  const dir = tmpdir();
  const file = statePath(dir, "selfcheck");
  ensureParentDir(file);
  fs.writeFileSync(file, JSON.stringify({ role: "telemetry", runs: 9, lastResult: "changed" }));
  const s = loadRunnerState(dir, "selfcheck");
  assert.equal(s.role, "selfcheck", "the requested id wins over the persisted role");
  assert.equal(s.runs, 9, "the rest of the persisted state is still loaded");
  saveRunnerState(dir, s);
  assert.ok(fs.existsSync(statePath(dir, "selfcheck")), "saves under the requested new-name path");
  assert.equal(
    fs.existsSync(statePath(dir, "telemetry")),
    false,
    "no old-id file is recreated by the save",
  );
  assert.equal(loadRunnerState(dir, "selfcheck").role, "selfcheck");
});

// Two processes hammering one role's state file concurrently — the real-world shape: the
// orchestrator saves at run end and around its review gate while `tumwater reset-counters`
// rewrites the same file from the CLI process. With per-pid tmp names each writer owns its
// own tmp, so neither rename can ENOENT and the final file is always one complete state
// (last writer wins), never bytes mixed from both writers.
test("saveRunnerState from two concurrent processes never tears the file or loses a rename", async () => {
  const dir = tmpdir();
  // The child imports the BUILT module, like every other spawned-child test in this suite.
  // Resolved against this test's own file:// URL, so the child can import it from any cwd.
  const stateUrl = new URL("../src/runner/runner-state.js", import.meta.url).href;
  // --input-type=module: top-level import in -e code needs explicit module syntax on Node
  // < 22.7 (engines declares >= 20); detection is not a portable default.
  const script = `
    import { saveRunnerState } from ${JSON.stringify(stateUrl)};
    const [root, tag, n] = process.argv.slice(1);
    for (let i = 0; i < Number(n); i++) {
      const s = { role: "race", runs: i, commits: 0, nextRunAt: 0, backoffSeconds: 0, lastMainHead: "", generatedTokens: 0, peakContextTokens: 0, totalCostUsd: 0, dayStamp: "", dayCostUsd: 0 };
      if (tag === "b") s.lastSummary = "writer-b padding ".repeat(16); // longer payload than writer a's
      saveRunnerState(root, s);
    }`;
  const runWriter = (tag: string) =>
    new Promise<{ code: number | null; stderr: string }>((resolve) => {
      const child = spawn(process.execPath, ["--input-type=module", "-e", script, dir, tag, "300"], {
        stdio: ["ignore", "pipe", "pipe"],
      });
      let stderr = "";
      child.stderr.on("data", (d) => (stderr += d));
      child.on("close", (code) => resolve({ code, stderr }));
    });
  const [a, b] = await Promise.all([runWriter("a"), runWriter("b")]);
  assert.equal(a.code, 0, `writer a crashed: ${a.stderr}`);
  assert.equal(b.code, 0, `writer b crashed: ${b.stderr}`);

  const file = statePath(dir, "race");
  let parsed: Record<string, unknown>;
  try {
    parsed = readJson(file);
  } catch (err) {
    assert.fail(`state file is torn after concurrent writes (${String(err)})`);
  }
  // Last writer wins with a COMPLETE state from one process — never bytes mixed from both.
  const summary = parsed.lastSummary;
  assert.ok(
    summary === undefined || (typeof summary === "string" && summary.startsWith("writer-b padding")),
    `mixed writers in final state: ${JSON.stringify(summary)}`,
  );
  // No tmp remnants from either pid.
  assert.deepEqual(fs.readdirSync(path.dirname(file)).filter((f) => f.includes(".tmp-")), [], "no tmp leftovers");
});

test("loadRunnerState drops an unknown skipReason and keeps a known one", () => {
  const dir = tmpdir();
  const file = statePath(dir, "clean");
  ensureParentDir(file);
  fs.writeFileSync(file, JSON.stringify({ role: "clean", skipReason: "from-the-future" }));
  assert.equal(loadRunnerState(dir, "clean").skipReason, undefined);
  fs.writeFileSync(file, JSON.stringify({ role: "clean", skipReason: "claim-hold" }));
  assert.equal(loadRunnerState(dir, "clean").skipReason, "claim-hold");
  fs.writeFileSync(file, JSON.stringify({ role: "clean", skipReason: "maintenance-mode" }));
  assert.equal(loadRunnerState(dir, "clean").skipReason, "maintenance-mode");
});

test("loadRunnerState drops a persisted claim whose file is not a backlog file", () => {
  const dir = tmpdir();
  const file = statePath(dir, "feature");
  ensureParentDir(file);
  // The prompt-assembly readers path-join claim.file under the root, and the state file is
  // hand-editable runtime data: a traversal tail from a hand edit must read as no claim, not
  // point a prompt read outside the checkout.
  fs.writeFileSync(
    file,
    JSON.stringify({
      role: "feature",
      claim: { file: "../../etc/passwd", key: "k", title: "t", at: 1, source: "assigned" },
    }),
  );
  assert.equal(loadRunnerState(dir, "feature").claim, undefined, "a foreign claim.file drops the claim");
  // Both backlog names survive the screen, stamp and all.
  fs.writeFileSync(
    file,
    JSON.stringify({
      role: "feature",
      claim: { file: "BUGS.md", key: "k", title: "t", at: 1, source: "assigned" },
    }),
  );
  assert.equal(loadRunnerState(dir, "feature").claim?.file, "BUGS.md", "a backlog-name claim survives");
  // The screen reads claim.file before healRecord's non-object drop, so a torn marker must not
  // throw on the read: a null claim reads as no claim, the withdrawn marker's policy.
  fs.writeFileSync(file, JSON.stringify({ role: "feature", claim: null }));
  assert.equal(loadRunnerState(dir, "feature").claim, undefined, "a torn claim reads as no claim, never a throw");
});

test("loadRunnerState fills fields missing from an older or partial file", () => {
  const dir = tmpdir();
  const file = statePath(dir, "clean");
  ensureParentDir(file);
  // A state file written before generatedTokens/lastMainHead existed.
  fs.writeFileSync(file, JSON.stringify({ role: "clean", ticks: 3, commits: 1 })); // retired-name-ok: legacy name
  const s = loadRunnerState(dir, "clean");
  assert.equal(s.runs, 3);
  assert.equal(s.commits, 1);
  // run-usage.ts folds generatedTokens/peakContextTokens; scheduling/backoff.ts advances
  // backoffSeconds; run-finalize.ts records lastMainHead. Undefined would turn numbers to NaN.
  assert.equal(s.generatedTokens, 0);
  assert.equal(s.peakContextTokens, 0);
  assert.equal(s.backoffSeconds, 0);
  assert.equal(s.lastMainHead, "");
  assert.ok(Number.isFinite(s.nextRunAt));
  // A file written before the daily budget window existed reads $0 through dailyCost —
  // spend recorded before dayStamp/dayCostUsd were fields is unknown, not infinite.
  assert.equal(dailyCost(s), 0);
  // Optional fields absent from the file stay absent rather than being injected as 0.
  assert.equal("lastRunStartedAt" in s, false);
});

test("loadRunnerState heals a corrupt persisted numeric field", () => {
  const dir = tmpdir();
  const file = statePath(dir, "dirty");
  ensureParentDir(file);
  // A hand-edited or foreign-typed state file. Each top-level numeric field is a count,
  // duration, epoch-ms stamp, or amount, and all of them feed scheduling arithmetic or a
  // dashboard cell, so an unusable value heals to 0 rather than rendering NaN or a total
  // that runs backwards.
  fs.writeFileSync(
    file,
    JSON.stringify({
      role: "dirty",
      runs: "12",
      commits: null,
      nextRunAt: -1,
      backoffSeconds: "30",
      generatedTokens: { count: 3 },
      peakContextTokens: -5,
      totalCostUsd: "1.23",
      dayCostUsd: 4, // a real number is kept, not healed away
      lastRunStartedAt: "yesterday",
      lastRunEndedAt: null,
      wokenAt: -9,
      cutOffStreak: "2",
      revertedStreak: "3",
      frictionStreak: "burned",
      quietKillStreak: [1],
      consecutiveErrors: -1,
      noChangeStreak: "lots",
      skippedStreak: "lots",
      parkedSince: "soon",
      streakAcked: -3, // the breaker's excused-streak ack heals like the error streak it excuses
    }),
  );
  const s = loadRunnerState(dir, "dirty");
  for (const key of [
    "runs",
    "commits",
    "nextRunAt",
    "backoffSeconds",
    "generatedTokens",
    "peakContextTokens",
    "totalCostUsd",
    "lastRunStartedAt",
    "lastRunEndedAt",
    "wokenAt",
    "cutOffStreak",
    "revertedStreak",
    "frictionStreak",
    "quietKillStreak",
    "consecutiveErrors",
    "noChangeStreak",
    "skippedStreak",
    "parkedSince",
    "streakAcked",
  ] as const) {
    assert.equal(s[key], 0, `field ${key} should heal to 0`);
  }
  assert.equal(s.dayCostUsd, 4);
});

test("loadRunnerState heals an epoch-ms stamp past Date's range or ahead of now to 0 and keeps an in-range past one", () => {
  const dir = tmpdir();
  const file = statePath(dir, "stamps");
  ensureParentDir(file);
  // 1e16 and 1e20 are finite and non-negative, so the count floor keeps them — but
  // `new Date(1e16)` is Invalid Date, and the schedulers compare a stamp against `now` or a
  // sibling stamp (a far-future lastRunEndedAt would gate the role out of every scheduled
  // run, an out-of-range lastRunStartedAt would mis-arm resume), so a stamp past Date's
  // ±8.64e15 range heals to 0 like NaN does. An EVENT stamp at Date's exact max is also
  // healed: it is in range but ahead of every clock that will read it (year ~275,000), and
  // every writer stamps Date.now() at the write, so a stamp ahead of the load's `now` was
  // not written within any interval — `freshlyWoken` would read it as freshly-woken forever.
  // An in-range PAST stamp is kept.
  const real = Date.now() - 1000;
  fs.writeFileSync(
    file,
    JSON.stringify({
      role: "stamps",
      nextRunAt: 1e16,
      lastRunStartedAt: 1e20,
      lastRunEndedAt: real,
      wokenAt: 8.64e15, // Date's exact max — in range, but a future event stamp, healed
      parkedSince: "soon",
      lastReview: { verdict: "reject", reasons: [], at: 1e16 },
      claim: { file: "PLANS.md", key: "k", title: "t", at: real, source: "assigned" },
    }),
  );
  const s = loadRunnerState(dir, "stamps");
  assert.equal(s.nextRunAt, 0, "a past-Date-range nextRunAt heals to 0");
  assert.equal(s.lastRunStartedAt, 0, "a past-Date-range lastRunStartedAt heals to 0");
  assert.equal(s.lastRunEndedAt, real, "an in-range past stamp is kept, not healed away");
  assert.equal(s.wokenAt, 0, "Date's exact max is a future event stamp and heals to 0");
  assert.equal(s.parkedSince, 0);
  assert.equal(s.lastReview?.at, 0, "a nested past-Date-range stamp heals to 0");
  assert.equal(s.claim?.at, real, "a nested in-range past stamp is kept");
});

test("loadRunnerState heals every in-range future event stamp to 0 and keeps a future nextRunAt", () => {
  const dir = tmpdir();
  const file = statePath(dir, "future");
  ensureParentDir(file);
  // The worktree-use fix's audit: an in-range future EVENT stamp escapes dateStamp's range
  // test and then anchors a gate past every clock after every restart — `claim.at`'s
  // `ctx.now - claim.at > CLAIM_IDLE_MAX_MS` never reads idle, `freshlyWoken`'s
  // `wokenAt > lastRunEndedAt` reads freshly-woken forever, and the min-gap gate's
  // `now - lastRunEndedAt` stays negative below any window. Every guarded read heals to 0
  // against the load's shared `now`; nextRunAt is the deadline exception — backoff.ts
  // writes `Date.now() + backoffSeconds * 1000`, so a future nextRunAt is the schedule
  // standing and keeps its `dateStamp` read.
  const future = Date.now() + 60_000;
  fs.writeFileSync(
    file,
    JSON.stringify({
      role: "future",
      nextRunAt: future,
      lastRunStartedAt: future,
      lastRunEndedAt: future,
      lastMergedAt: future,
      wokenAt: future,
      parkedSince: future,
      lastReview: { verdict: "reject", reasons: [], at: future },
      claim: { file: "PLANS.md", key: "k", title: "t", at: future, source: "assigned" },
      revision: { sha: "abc", round: 1, at: future },
      conflictDiscard: { sha: "abc", summary: "s", attempts: 1, at: future },
      conflictHandback: { sha: "abc", at: future, reason: "merge", round: 1, applied: false },
    }),
  );
  const s = loadRunnerState(dir, "future");
  assert.equal(s.nextRunAt, future, "a future nextRunAt is a deadline and is kept");
  assert.equal(s.lastRunStartedAt, 0, "a future lastRunStartedAt heals to 0");
  assert.equal(s.lastRunEndedAt, 0, "a future lastRunEndedAt heals to 0");
  assert.equal(s.lastMergedAt, 0, "a future lastMergedAt heals to 0");
  assert.equal(s.wokenAt, 0, "a future wokenAt heals to 0");
  assert.equal(s.parkedSince, 0, "a future parkedSince heals to 0");
  assert.equal(s.lastReview?.at, 0, "a future lastReview.at heals to 0");
  assert.equal(s.claim?.at, 0, "a future claim.at heals to 0");
  assert.equal(s.revision?.at, 0, "a future revision.at heals to 0");
  assert.equal(s.conflictDiscard?.at, 0, "a future conflictDiscard.at heals to 0");
  assert.equal(s.conflictHandback?.at, 0, "a future conflictHandback.at heals to 0");
});

test("loadRunnerState's future-stamp horizon is the passed now, not the real clock", () => {
  const dir = tmpdir();
  const file = statePath(dir, "horizon");
  ensureParentDir(file);
  // The role view passes its payload's `now` into the load, so the page's clock and the load's
  // horizon are one instant: a stamp ahead of the real clock but inside the passed horizon is
  // kept — the page that ages it against that same `now` reads the same stamp — while a stamp
  // past the passed horizon still heals to 0. The horizon check is inclusive (stampAtOrBefore's
  // "orBefore"), so a stamp exactly at the horizon is kept too.
  const real = Date.now();
  const horizon = real + 120_000;
  const kept = real + 60_000; // ahead of the real clock, inside the passed horizon
  fs.writeFileSync(
    file,
    JSON.stringify({
      role: "horizon",
      lastRunEndedAt: kept,
      wokenAt: horizon,
      claim: { file: "PLANS.md", key: "k", title: "t", at: horizon + 1, source: "assigned" },
    }),
  );
  const s = loadRunnerState(dir, "horizon", horizon);
  assert.equal(s.lastRunEndedAt, kept, "a stamp inside the passed horizon is kept, ahead of the real clock");
  assert.equal(s.wokenAt, horizon, "a stamp at the passed horizon is kept — the check is inclusive");
  assert.equal(s.claim?.at, 0, "a stamp past the passed horizon heals to 0");
});

test("loadRunnerState heals corrupt numeric fields inside nested records", () => {
  const dir = tmpdir();
  const file = statePath(dir, "nested");
  ensureParentDir(file);
  // The nested scheduling records carry epoch-ms stamps and recovery counts; a hand-edited
  // or foreign-typed value there feeds comparisons and arithmetic, so it heals to 0 exactly
  // as the top-level fields do.
  fs.writeFileSync(
    file,
    JSON.stringify({
      role: "nested",
      lastReview: { verdict: "reject", reasons: [], at: "yesterday" },
      claim: { file: "PLANS.md", key: "k", title: "t", at: -1, source: "assigned" },
      revision: { sha: "abc", round: "2", at: null },
      mergeConflicts: { sha: "abc", count: "many" },
      conflictDiscard: { sha: "abc", summary: "s", attempts: -3, at: {} },
      conflictHandback: { sha: "abc", at: "later", round: -4, reason: "landing", applied: false }, // vocabulary-ok: legacy state value read from old files
    }),
  );
  const s = loadRunnerState(dir, "nested");
  assert.equal(s.lastReview?.at, 0);
  assert.equal(s.claim?.at, 0);
  assert.equal(s.revision?.round, 0);
  assert.equal(s.revision?.at, 0);
  assert.equal(s.mergeConflicts?.count, 0);
  assert.equal(s.conflictDiscard?.attempts, 0);
  assert.equal(s.conflictDiscard?.at, 0);
  assert.equal(s.conflictHandback?.at, 0);
  assert.equal(s.conflictHandback?.round, 0);
  assert.equal(s.conflictHandback?.reason, "merge", "an old build's merge reason loads as merge");
});

test("loadRunnerState heals a foreign-typed lastReview.reasons to an empty list", () => {
  const dir = tmpdir();
  const file = statePath(dir, "reasons");
  ensureParentDir(file);
  // reasons is the one nested non-numeric slot whose foreign type throws rather than merely
  // reading odd: the rejected-review notes build a numbered list from it (numberedList's
  // `.map`), so a hand-edited "because" or a dropped field would crash the next run's prompt
  // builder. Heal it to its string entries, or [] when it is not an array at all.
  const cases: Array<[unknown, string[]]> = [
    ["because", []],
    [[1, "kept"], ["kept"]],
    [null, []],
  ];
  for (const [bad, expected] of cases) {
    fs.writeFileSync(
      file,
      JSON.stringify({
        role: "reasons",
        lastReview: { verdict: "reject", reasons: bad, at: 1 },
      }),
    );
    const s = loadRunnerState(dir, "reasons");
    assert.deepEqual(s.lastReview?.reasons, expected);
    assert.equal(s.lastReview?.verdict, "reject");
    assert.equal(s.lastReview?.at, 1);
  }
});

test("loadRunnerState drops a nested record that is not a plain object, keeping real ones", () => {
  const dir = tmpdir();
  const file = statePath(dir, "torn");
  ensureParentDir(file);
  // A scalar/array in a nested slot would throw on the first property write (merge-core
  // sets lastReview.exhausted; run-apply adds to mergeConflicts.count), so it reads as absent
  // — the same no-data policy readJsonFile applies to the file as a whole.
  fs.writeFileSync(
    file,
    JSON.stringify({
      role: "torn",
      lastReview: "not an object",
      revision: [1, 2],
      mergeConflicts: null,
      conflictDiscard: true,
      conflictHandback: 0,
      claim: { file: "BUGS.md", key: "k", title: "t", at: 42, source: "staged" }, // real record kept
    }),
  );
  const s = loadRunnerState(dir, "torn");
  assert.equal(s.lastReview, undefined);
  assert.equal(s.revision, undefined);
  assert.equal(s.mergeConflicts, undefined);
  assert.equal(s.conflictDiscard, undefined);
  assert.equal(s.conflictHandback, undefined);
  assert.equal(s.claim?.at, 42, "a valid record keeps its real values");
  assert.equal(s.claim?.key, "k");
});

test("loadRunnerState drops a conflictDiscard whose prompt-bound summary is torn", () => {
  const dir = tmpdir();
  const file = statePath(dir, "discard-summary");
  ensureParentDir(file);
  // summary is the discard note's only text: run-prompt's appendRunMemoryNotes interpolates it
  // verbatim into the note the author's next prompt carries, so a hand-edited or torn one would
  // read ("undefined") into the prompt. The record drops whole — the same "torn marker reads
  // as none" repair the withdrawn marker gets — while a well-formed record keeps its values.
  const torn: Array<Record<string, unknown>> = [
    { sha: "abc", summary: 42, attempts: 2, at: 5 },
    { sha: "abc", attempts: 2, at: 5 },
    { sha: "abc", summary: null, attempts: 2, at: 5 },
  ];
  for (const record of torn) {
    fs.writeFileSync(
      file,
      JSON.stringify({ role: "discard-summary", conflictDiscard: record }),
    );
    const s = loadRunnerState(dir, "discard-summary");
    assert.equal(s.conflictDiscard, undefined, "a torn summary drops the record");
  }
  fs.writeFileSync(
    file,
    JSON.stringify({
      role: "discard-summary",
      conflictDiscard: { sha: "abc", summary: "reworked the merge module", attempts: 2, at: 5 },
    }),
  );
  const s = loadRunnerState(dir, "discard-summary");
  assert.deepEqual(
    s.conflictDiscard,
    { sha: "abc", summary: "reworked the merge module", attempts: 2, at: 5 },
    "a real record keeps its values",
  );
});

test("loadRunnerState recovers from torn or non-object JSON", () => {
  const dir = tmpdir();
  const file = statePath(dir, "dedupe");
  ensureParentDir(file);
  for (const junk of ['{"ticks": 2', '"just a string"', "[1, 2]", "null"]) { // retired-name-ok: legacy name
    fs.writeFileSync(file, junk);
    assertFreshFields(loadRunnerState(dir, "dedupe"), "dedupe"); // must not throw or lose defaults
  }
});

test("zeroCounters zeroes the accumulated counters and preserves everything else", () => {
  const s = freshRunnerState("feature");
  s.runs = 12;
  s.commits = 5;
  s.generatedTokens = 987654;
  s.totalCostUsd = 3.14;
  s.peakContextTokens = 131072; // last run's peak — must be cleared too
  s.nextRunAt = 1_700_000_000_000;
  s.backoffSeconds = 30;
  s.lastMainHead = "abc123";
  s.lastResult = "changed";
  s.lastSummary = "did a thing";
  s.lastRunStartedAt = 1;
  s.lastRunEndedAt = 2;
  s.dayStamp = todayStamp(); // daily budget window — must survive a reset
  s.dayCostUsd = 12.5;

  const z = zeroCounters(s);
  assert.equal(z.runs, 0);
  assert.equal(z.commits, 0);
  assert.equal(z.generatedTokens, 0);
  assert.equal(z.totalCostUsd, 0);
  // Per-run semantics: peak ctx holds the last completed run's peak, so a fresh
  // observation window clears it — sleeping runners would otherwise keep showing their old
  // value until they next run.
  assert.equal(z.peakContextTokens, 0);
  // Scheduling, wake tracking, and last-result fields are untouched.
  assert.equal(z.nextRunAt, s.nextRunAt);
  assert.equal(z.backoffSeconds, 30);
  assert.equal(z.lastMainHead, "abc123");
  assert.equal(z.lastResult, "changed");
  assert.equal(z.lastSummary, "did a thing");
  // The daily cost budget window is deliberately preserved: it is a safety valve, not an
  // observation window — zeroing today's spend would let the cap be bypassed by running
  // reset-counters.
  assert.equal(z.dayStamp, s.dayStamp);
  assert.equal(z.dayCostUsd, 12.5);
  // Pure: the input is unchanged and the result is a new object.
  assert.equal(s.runs, 12);
  assert.notEqual(z, s);
});

// --- Orchestrator info file: the readers live here so observers don't depend on the scheduler ---

test("readOrchestratorInfo and orchestratorAlive handle missing, valid, dead-pid, and corrupt state", () => {
  const dir = tmpdir();
  assert.equal(readOrchestratorInfo(dir), null);
  assert.equal(orchestratorAlive(dir), false);

  const file = orchestratorStatePath(dir);
  ensureParentDir(file);
  // Our own pid is alive; a huge one is not.
  for (const [pid, alive] of [
    [process.pid, true],
    [999_999_999, false],
  ] as const) {
    writeOrchestratorMarker(dir, ["clean"], { pid });
    assert.equal(readOrchestratorInfo(dir)?.pid, pid);
    assert.equal(orchestratorAlive(dir), alive);
  }

  // A torn write must not crash observers (the GUI polls this every second).
  writeMalformedJson(file);
  assert.equal(readOrchestratorInfo(dir), null);
  assert.equal(orchestratorAlive(dir), false);
});

test("loadRunnerState heals dayCostByPair: bad entries drop, a non-object becomes {}, __proto__ stays an own key", () => {
  const dir = tmpdir("runner-state-pair-");
  const write = (role: string, raw: string) => {
    const file = statePath(dir, role);
    ensureParentDir(file);
    fs.writeFileSync(file, raw);
  };
  write("a", JSON.stringify({ role: "a", dayCostByPair: { "hf/m": 2, bad: "x", neg: -1 } }));
  assert.deepEqual(loadRunnerState(dir, "a").dayCostByPair, { "hf/m": 2 });
  write("b", JSON.stringify({ role: "b", dayCostByPair: "oops" }));
  assert.deepEqual(loadRunnerState(dir, "b").dayCostByPair, {});
  write("c", '{"role":"c","dayCostByPair":{"__proto__":3}}');
  const c = loadRunnerState(dir, "c").dayCostByPair!;
  assert.ok(Object.hasOwn(c, "__proto__"));
  assert.equal(Object.getPrototypeOf(c), Object.prototype);
  assert.equal(loadRunnerState(dir, "fresh").dayCostByPair, undefined, "an absent map stays absent");
});

test("loadRunnerState maps a legacy `ticks` key to `runs`, and the next save writes only `runs`", () => {
  const dir = tmpdir();
  const file = statePath(dir, "qa");
  ensureParentDir(file);
  fs.writeFileSync(file, JSON.stringify({ role: "qa", ticks: 7 })); // retired-name-ok: legacy name
  const s = loadRunnerState(dir, "qa");
  assert.equal(s.runs, 7);
  saveRunnerState(dir, s);
  const onDisk = readJson<Record<string, unknown>>(file);
  assert.equal(onDisk.runs, 7);
  assert.equal("ticks" in onDisk, false); // retired-name-ok: legacy name
});

test("loadRunnerState keeps `runs` and drops `ticks` when a file holds both", () => {
  const dir = tmpdir();
  const file = statePath(dir, "qa");
  ensureParentDir(file);
  fs.writeFileSync(file, JSON.stringify({ role: "qa", ticks: 3, runs: 9 })); // retired-name-ok: legacy name
  const s = loadRunnerState(dir, "qa");
  assert.equal(s.runs, 9);
  assert.equal("ticks" in s, false); // retired-name-ok: legacy name
});

test("loadRunnerState maps the legacy tick and merge keys and drops the retired merge-check keys", () => {
  const dir = tmpdir();
  const file = statePath(dir, "qa");
  ensureParentDir(file);
  fs.writeFileSync(
    file,
    JSON.stringify({
      role: "qa",
      lastTickStartedAt: 100, // retired-name-ok: legacy name
      lastTickEndedAt: 200, // retired-name-ok: legacy name
      // retired-name-ok:start old state keys
      lastLandedAt: -5, // vocabulary-ok: legacy state key read from old files
      landingReviewError: { sha: "abc", selector: "bad/model", message: "boom" }, // vocabulary-ok: legacy state key read from old files
      landingCheckFailures: 3, // retired-name-ok: legacy state key read from old files
      mergeCheckFailures: 2,
      mergeFlakeExcused: "the flaky test",
      // retired-name-ok:end
    }),
  );
  const s = loadRunnerState(dir, "qa");
  assert.equal(s.lastRunStartedAt, 100);
  assert.equal(s.lastRunEndedAt, 200);
  assert.equal(s.lastMergedAt, 0);
  // The pre-merge reviewer-config hold is gone (part 3j/3): the legacy landingReviewError
  // loads without throwing, and the load drops both it and any recent-name key, so the save
  // below writes neither. The red-merge-check keys are retired the same way (parts 4l/3 and
  // 4m/3): they load without throwing and the next save writes none of them.
  saveRunnerState(dir, s);
  const onDisk = readJson<Record<string, unknown>>(file);
  for (const old of ["lastTickStartedAt", "lastTickEndedAt", "lastLandedAt", "landingReviewError", "landingCheckFailures", "mergeCheckFailures", "mergeFlakeExcused"]) // retired-name-ok: legacy name
    assert.equal(old in onDisk, false);
  assert.equal(onDisk.lastRunEndedAt, 200);
});

// INV-CN1 (docs/invariants.md "Runner run path: a failed state save never fails the run"): the
// start-of-run state save is best-effort. Relocated here when the model-fallback episode went —
// a failing state write must warn "could not save the role's state" and keep run()'s
// never-throws contract (the run resolves with its own agent result, never an error), and a
// later save still lands.
for (const skip of [0, 1]) {
  test(`an unwritable state file cannot reject a run or turn it into an error (skip ${skip})`, async () => {
    const repo = await initializedRepo();
    const runner = makeRoleRunner(repo, "clean");
    // writeJsonAtomic saves under a per-pid tmp name beside the state file; make that tmp write
    // throw from the `skip`-th attempt on, so either the start-of-run (skip 0) or the end-of-run
    // (skip 1) save is the one that fails.
    const stateTmp = `${statePath(repo, "clean")}.tmp-`;
    let writes = 0;
    await withIdlePi(async () => {
      const undo = patchFsMethod("writeFileSync", (orig) => (...args) => {
        const file = args[0];
        if (typeof file === "string" && file.startsWith(stateTmp) && writes++ >= skip) {
          throw errnoError("ENOSPC");
        }
        return orig(...args);
      });
      try {
        assert.equal((await runner.run()).result, "no_change");
      } finally {
        undo();
      }
    });
    assert.ok(
      warningMessages(repo).some((m) => m.startsWith("could not save the role's state")),
      "a failed save warns",
    );
  });
}

test("zeroCounters clears prompt/cache-read counters", () => {
  const s = freshRunnerState("feature");
  s.promptTokens = 300;
  s.cacheReadTokens = 230;
  s.preEditPromptTokens = 120;
  const z = zeroCounters(s);
  assert.equal(z.promptTokens, 0);
  assert.equal(z.cacheReadTokens, 0);
  assert.equal(z.preEditPromptTokens, 0);
});

test("loadRunnerState heals a corrupt persisted promptTokens", () => {
  const dir = tmpdir();
  const file = statePath(dir, "dirty-prompt");
  ensureParentDir(file);
  fs.writeFileSync(file, JSON.stringify({
    role: "dirty-prompt", promptTokens: "lots", cacheReadTokens: -5,
    preEditPromptTokens: "lots" }));
  const s = loadRunnerState(dir, "dirty-prompt");
  assert.equal(s.promptTokens, 0);
  assert.equal(s.cacheReadTokens, 0);
  assert.equal(s.preEditPromptTokens, 0);

  const file2 = statePath(dir, "dirty-preedit");
  ensureParentDir(file2);
  fs.writeFileSync(file2, JSON.stringify({ role: "dirty-preedit", preEditPromptTokens: -5 }));
  assert.equal(loadRunnerState(dir, "dirty-preedit").preEditPromptTokens, 0);
});

test("a valid preEditPromptTokens survives a save/load round trip", () => {
  const dir = tmpdir();
  const s = freshRunnerState("roundtrip");
  s.preEditPromptTokens = 1234;
  saveRunnerState(dir, s);
  assert.equal(loadRunnerState(dir, "roundtrip").preEditPromptTokens, 1234);
});

// The runner-state predicate family: each is the documented single home a set of callers reads
// instead of repeating its own conjunction, so each arm rule is pinned here directly (the
// callers exercise the shapes they build, not every arm of the predicate).

test("hasOutstandingWork is the revision-or-resumePending conjunction, arm by arm", () => {
  // A rejected change the runner must revise, with no resume wait: outstanding.
  assert.equal(hasOutstandingWork({ revision: { sha: "abc", round: 1, at: 0 } }), true);
  // A session it must resume, with no revision: outstanding.
  assert.equal(hasOutstandingWork({ resumePending: true }), true);
  // Both: outstanding.
  assert.equal(hasOutstandingWork({ revision: { sha: "abc", round: 1, at: 0 }, resumePending: true }), true);
  // Neither: the runner owes no follow-up.
  assert.equal(hasOutstandingWork({}), false);
  // resumePending false (not merely absent) owes nothing — the arm reads `=== true`.
  assert.equal(hasOutstandingWork({ resumePending: false }), false);
});

test("freshlyWoken is a wake strictly newer than the last run end, with no end reading as 0", () => {
  // No wake at all: never fresh.
  assert.equal(freshlyWoken(freshRunnerState("clean")), false);
  // wokenAt past lastRunEndedAt: fresh.
  assert.equal(freshlyWoken({ ...freshRunnerState("clean"), wokenAt: 200, lastRunEndedAt: 100 }), true);
  // A wake in the same instant the run ended is not newer: not fresh (the strict `>` arm).
  assert.equal(freshlyWoken({ ...freshRunnerState("clean"), wokenAt: 100, lastRunEndedAt: 100 }), false);
  // A wake older than the last run end: not fresh.
  assert.equal(freshlyWoken({ ...freshRunnerState("clean"), wokenAt: 50, lastRunEndedAt: 100 }), false);
  // No lastRunEndedAt reads as 0, so any positive wake is fresh.
  assert.equal(freshlyWoken({ ...freshRunnerState("clean"), wokenAt: 1 }), true);
});

test("conflictAttempts reads the streak's count only when the streak names the same sha", () => {
  // No streak: 0.
  assert.equal(conflictAttempts(undefined, "abc"), 0);
  // A streak naming another sha: 0, never that sha's count.
  assert.equal(conflictAttempts({ sha: "def", count: 3 }, "abc"), 0);
  // The streak's own sha: its count.
  assert.equal(conflictAttempts({ sha: "abc", count: 3 }, "abc"), 3);
});

test("stateSkipReason ranks a pending resume above backoff, and idle below both", () => {
  // The pending-resume wait outranks backoff when several conditions hold.
  assert.equal(stateSkipReason({ resumePending: true, backoffSeconds: 30 }), "resume pending");
  // Backoff alone.
  assert.equal(stateSkipReason({ backoffSeconds: 30 }), "backoff");
  // Neither: idle.
  assert.equal(stateSkipReason({ backoffSeconds: 0 }), "idle");
});

// INV-BR2: a run the previous process died in leaves its markers on disk — beginRun's save
// persists the running reservation with the review markers around it, and applyRunOutcome's
// run-end clearing never ran. The RoleRunner constructor heals the file it loads (best-effort),
// because the observers read the markers from disk: reviewingRuns annotates the reviews card
// and `tumwater reviews` with the in-flight review, and a role that never runs again — paused,
// disabled, or a CLI read after the crash — would otherwise keep a dead run's "reviewing"
// label alive forever.

/** Seed a state file the way a hard-killed run leaves it: the running reservation with the
 * review markers around it. `ended` is the last run's end stamp — older than the start when
 * the run died mid-run, at the start when the flag is an ended run's leftover reservation. */
function seedDeadRunState(dir: string, role: string, ended: number): void {
  const file = statePath(dir, role);
  ensureParentDir(file);
  fs.writeFileSync(
    file,
    JSON.stringify({
      role,
      running: true,
      phase: "review",
      reviewing: "abc1234",
      lastRunStartedAt: 5_000,
      lastRunEndedAt: ended,
    }),
  );
}

test("a run the previous process died in leaves no reviewing marker on disk after construction", () => {
  const dir = tmpdir();
  seedDeadRunState(dir, "feature", 1_000); // ended before the start: the run died mid-run
  // The ghost the observers read before any runner constructs: the file claims a live review.
  assert.equal(reviewingRuns(dir).get("abc1234")?.runner, "feature");
  makeRoleRunner(dir, "feature");
  const onDisk = loadRunnerState(dir, "feature");
  assert.equal(onDisk.running, false);
  assert.equal(onDisk.resumePending, true); // the clock's verdict rides the healed file too
  assert.equal(reviewingRuns(dir).get("abc1234"), undefined);
});

test("an ended run's leftover running reservation heals on disk without a resume", () => {
  const dir = tmpdir();
  seedDeadRunState(dir, "feature", 5_000); // ended AT the start: not an interruption (2026-12-13)
  assert.equal(reviewingRuns(dir).get("abc1234")?.runner, "feature");
  makeRoleRunner(dir, "feature");
  const onDisk = loadRunnerState(dir, "feature");
  assert.equal(onDisk.running, false);
  assert.notEqual(onDisk.resumePending, true);
  assert.equal(reviewingRuns(dir).get("abc1234"), undefined);
});

test("constructing a runner over a state with no dead-run marker writes nothing to disk", () => {
  const dir = tmpdir();
  const file = statePath(dir, "clean");
  ensureParentDir(file);
  fs.writeFileSync(file, JSON.stringify({ role: "clean", lastRunEndedAt: 1_000 }));
  const before = fs.readFileSync(file, "utf8");
  makeRoleRunner(dir, "clean");
  assert.equal(fs.readFileSync(file, "utf8"), before);
});
