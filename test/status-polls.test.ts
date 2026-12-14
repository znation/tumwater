// liveMergeMarker's cross-check against the queue, called directly with in-memory markers: the
// per-change record filtering the CLI and snapshot tests only reach through a single-change marker.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ciParityForPoll, configForStatus, configStateForStatus, liveMergeMarker, qaCoverageForPoll, remoteCiForPoll } from "../src/status/status-polls.js";
import { mainCheckForPoll } from "../src/status/status-main-check.js";
import { loadConfig, saveConfig } from "../src/config/config.js";
import { recordParity } from "../src/observer/ci-parity.js";
import { recordRemoteCi } from "../src/observer/remote-ci.js";
import { QA_COVERAGE_STALE_MS, recordFlow } from "../src/observer/qa-coverage.js";
import { checkQaCoverage } from "../src/doctor/doctor-activity-checks.js";
import { configPath, qaCoveragePath, remoteCiPath } from "../src/paths.js";
import { commitIn, makeRepo, mainSha, writeConfig, writeMalformedJson } from "./fixtures/repo-fixtures.js";
import { writeEvents } from "./fixtures/log-fixtures.js";
import { NOW } from "./fixtures/time-fixtures.js";
import type { MergeChange, MergeInFlight } from "../src/merge/merge-slot.js";

const sha = (c: string): string => c.repeat(40);

function record(role: string, c: string, status: MergeChange["status"]): MergeChange {
  return { role, sha: sha(c), summary: `${role} change`, status };
}

function marker(changes?: unknown[]): MergeInFlight {
  return {
    role: "feature",
    sha: sha("a"),
    summary: "top",
    startedAt: 1_000,
    ...(changes ? { changes: changes as MergeChange[] } : {}),
  };
}

test("liveMergeMarker shows a single-change marker only while its sha is queued", () => {
  const single = marker();
  assert.equal(liveMergeMarker(single, new Set([sha("a")])), single);
  assert.equal(liveMergeMarker(single, new Set([sha("b")])), undefined);
});

test("liveMergeMarker keeps only the queued records and hides a marker whose queued records are all done", () => {
  const merging = record("feature", "a", "merging");
  const done = record("fixer", "b", "done");
  const m = marker([merging, done]);
  const live = liveMergeMarker(m, new Set([sha("a"), sha("b")]));
  assert.deepEqual(live?.changes, [merging, done]);
  assert.equal(liveMergeMarker(m, new Set([sha("b")])), undefined);
});

test("liveMergeMarker drops a null or malformed record instead of throwing", () => {
  const valid = record("feature", "a", "merging");
  const m = marker([null, 7, { role: "x" }, valid]);
  const live = liveMergeMarker(m, new Set([sha("a")]));
  assert.deepEqual(live?.changes, [valid]);
});

test("ciParityForPoll reads current, stale, failed and none", () => {
  const root = makeRepo();
  const cfg = configForStatus(root);
  // No ledger yet: no badge at all.
  assert.equal(ciParityForPoll(root, cfg), undefined, "a repo with no parity record reads as none");

  // A passing record at main's current head is current.
  const tip = mainSha(root);
  recordParity(root, tip, "passed", 1_000);
  assert.deepEqual(ciParityForPoll(root, cfg), { state: "current", covered: tip, lastRunAt: 1_000 });

  // Once main moves, the same record is stale.
  commitIn(root, "move main");
  const stale = ciParityForPoll(root, cfg);
  assert.equal(stale?.state, "stale");
  assert.equal(stale?.covered, tip, "the covered tip is the recorded one, before the move");

  // A failed last run is failed regardless of the tip.
  recordParity(root, mainSha(root), "failed", 2_000);
  assert.deepEqual(ciParityForPoll(root, cfg), { state: "failed", covered: mainSha(root), lastRunAt: 2_000 });
});

test("remoteCiForPoll reads each result, reads none without a record, and serves an unchanged ledger from the stat cache", (t) => {
  const root = makeRepo();
  assert.equal(remoteCiForPoll(root), undefined, "no record: no badge data");

  // Each result shape reads through, sha riding only the results that name one.
  recordRemoteCi(root, "znation/tumwater", "passed", 1_000, "3e450b0c4d9e8f7a6b");
  assert.deepEqual(remoteCiForPoll(root), { result: "passed", sha: "3e450b0c4d9e8f7a6b", checkedAt: 1_000 });
  recordRemoteCi(root, "znation/tumwater", "failed", 2_000, "3e450b0c4d9e8f7a6b");
  assert.deepEqual(remoteCiForPoll(root), { result: "failed", sha: "3e450b0c4d9e8f7a6b", checkedAt: 2_000 });
  recordRemoteCi(root, "znation/tumwater", "pending", 3_000, "3e450b0c4d9e8f7a6b");
  assert.deepEqual(remoteCiForPoll(root), { result: "pending", sha: "3e450b0c4d9e8f7a6b", checkedAt: 3_000 });
  recordRemoteCi(root, "znation/tumwater", "unavailable", 4_000, undefined, "gh: logged out");
  assert.deepEqual(remoteCiForPoll(root), { result: "unavailable", checkedAt: 4_000 }, "unavailable carries no sha");

  // The stat-keyed cache (the acceptance criterion: one stat per poll while unchanged, a
  // re-read after a write). Observable two halves: while the ledger's file is untouched the
  // poll keeps serving the same record, and a write invalidates the identity so the next poll
  // re-reads the new record.
  recordRemoteCi(root, "znation/tumwater", "passed", 5_000, "aabbccddeeff00112233");
  const first = remoteCiForPoll(root);
  // A cache hit must not re-read the ledger at all. Counting the file's reads (not just
  // comparing values) is what pins the cache: a poll that bypassed it would still return the
  // same record and pass a bare equality assertion.
  const ledger = remoteCiPath(root);
  const originalReadFileSync = fs.readFileSync.bind(fs);
  let reads = 0;
  t.mock.method(fs, "readFileSync", ((...args: unknown[]) => {
    if (args[0] === ledger) reads++;
    return originalReadFileSync(...(args as [string | URL, "utf8"]));
  }) as typeof fs.readFileSync);
  try {
    const again = remoteCiForPoll(root);
    assert.deepEqual(again, first, "an unchanged ledger serves the cached record");
  } finally {
    t.mock.restoreAll();
  }
  assert.equal(reads, 0, "an unchanged ledger must not be re-read on the next poll");
  // The write changes the file's size (a longer checkedAt), so the invalidation is
  // deterministic regardless of the filesystem's mtime granularity.
  recordRemoteCi(root, "znation/tumwater", "failed", 6_000_000, "aabbccddeeff00112233");
  const afterWrite = remoteCiForPoll(root);
  assert.notDeepEqual(afterWrite, first, "a write invalidates the cache and the next poll re-reads");
  assert.equal(afterWrite?.result, "failed");
});

// The qa flow-coverage ledger's glance reader (src/observer/qa-coverage.ts, read through
// qaCoverageForPoll): the badge's twin of the doctor `qa coverage` row. The reader caches the
// LEDGER and re-derives the verdict from the poll's clock, so the badge follows the time while the
// file stands still, and it answers through the one qaCoverageStalled predicate the row reads.
test("qaCoverageForPoll reads the newest flow, reads none without a ledger, and caches the ledger but not the verdict", (t) => {
  const MIN = 60_000;
  const DAY = 24 * 60 * MIN;
  const root = makeRepo();
  assert.equal(qaCoverageForPoll(root, NOW), undefined, "no ledger: no badge data");

  // The newest exercise wins whatever its insertion position, and the verdict rides with it.
  recordFlow(root, "status", "passed", undefined, NOW - 5 * DAY);
  recordFlow(root, "logs", "passed", undefined, NOW - 4 * DAY);
  assert.deepEqual(
    qaCoverageForPoll(root, NOW),
    { flow: "logs", lastRunAt: NOW - 4 * DAY, stale: true },
    "a ledger whose newest exercise is past the window reads stale",
  );

  // The cache (the acceptance criterion: one stat per poll while unchanged, a re-read after a
  // rewrite). Counting the file's reads — not just comparing values — is what pins it: a poll that
  // bypassed the cache would still return the same record and pass a bare equality assertion.
  const ledger = qaCoveragePath(root);
  const originalReadFileSync = fs.readFileSync.bind(fs);
  let reads = 0;
  t.mock.method(fs, "readFileSync", ((...args: unknown[]) => {
    if (args[0] === ledger) reads++;
    return originalReadFileSync(...(args as [string | URL, "utf8"]));
  }) as typeof fs.readFileSync);
  let freshVerdict: ReturnType<typeof qaCoverageForPoll>;
  try {
    assert.deepEqual(qaCoverageForPoll(root, NOW), { flow: "logs", lastRunAt: NOW - 4 * DAY, stale: true });
    // The cache holds the ledger, never the verdict: the same unchanged file reads fresh for a
    // `now` inside the window and stale for a `now` past it.
    freshVerdict = qaCoverageForPoll(root, NOW - 4 * DAY + QA_COVERAGE_STALE_MS);
    assert.equal(freshVerdict?.stale, false, "inside the window: fresh");
    assert.equal(qaCoverageForPoll(root, NOW)?.stale, true, "past the window: stale");
  } finally {
    t.mock.restoreAll();
  }
  assert.equal(reads, 0, "an unchanged ledger must not be re-read on the next poll");

  // A rewrite changes the file's size (a longer flow name), so the invalidation is deterministic
  // regardless of the filesystem's mtime granularity.
  recordFlow(root, "reset-counters", "passed", undefined, NOW - 60_000);
  const afterWrite = qaCoverageForPoll(root, NOW);
  assert.deepEqual(afterWrite, { flow: "reset-counters", lastRunAt: NOW - 60_000, stale: false });
  assert.equal(freshVerdict?.flow, "logs", "the earlier read kept the pre-rewrite flow");

  // A ledger holding only malformed entries reads as empty — no flow to name, so no badge — the
  // same reading readQaCoverage gives the doctor row.
  const torn = makeRepo();
  fs.mkdirSync(`${torn}/.tumwater/state`, { recursive: true });
  fs.writeFileSync(qaCoveragePath(torn), JSON.stringify({ flows: { status: { lastRunAt: "soon", result: "passed" } } }));
  assert.equal(qaCoverageForPoll(torn, NOW), undefined, "malformed entries: no badge");
  fs.writeFileSync(qaCoveragePath(torn), "not json at all");
  assert.equal(qaCoverageForPoll(torn, NOW), undefined, "a torn file: no badge, no throw");
});

test("qaCoverageForPoll and the doctor qa coverage row cannot disagree on one written ledger", () => {
  const DAY = 24 * 60 * 60_000;
  const root = makeRepo();
  recordFlow(root, "status", "passed", undefined, NOW - 4 * DAY);

  // Four days old: the row warns and the poll reader calls it stale.
  assert.equal(checkQaCoverage(root, NOW).level, "warn", "the doctor row warns past the window");
  assert.equal(qaCoverageForPoll(root, NOW)?.stale, true, "the badge reads the same stall");

  // Inside the window of that same untouched entry: the row is ok and the badge is fresh.
  const inside = NOW - 4 * DAY + QA_COVERAGE_STALE_MS;
  assert.equal(checkQaCoverage(root, inside).level, "ok", "the doctor row stands down inside the window");
  assert.equal(qaCoverageForPoll(root, inside)?.stale, false, "the badge stands down with it");
});

test("mainCheckForPoll carries red detail from the main_culprit verdict matching the checked tip", () => {
  const root = makeRepo();
  const tip = mainSha(root);
  // A real-shaped build_check (no failingTests) plus a main_culprit verdict naming the tip it
  // checked — the writer's two real shapes — drive the red detail.
  writeEvents(root, [
    { source: "merge", type: "build_check", scope: "merge", status: "failed", script: "npm test", durationMs: 1, ts: 1_000 },
    { source: "tumwater", type: "main_culprit", commit: tip, runner: "feature", failingTests: ["a", "b"], ts: 2_000 },
  ]);
  const result = mainCheckForPoll(root, configForStatus(root));
  assert.equal(result?.status, "failed");
  assert.deepEqual(result?.red, { failingTests: ["a", "b"], culprit: { commit: tip, runner: "feature" } });
});

test("a main_culprit naming the open spell's opener carries red detail even when it is not the newest tip", () => {
  const root = makeRepo();
  // The watch names the opener of the red, not the newest tip: a doc-exempt tip landed after
  // the red opened, so the derived tip sha differs from the blamed commit. The blame still
  // publishes — the red is ongoing and the opener caused it.
  writeEvents(root, [
    { source: "merge", type: "build_check", scope: "merge", status: "failed", script: "npm test", durationMs: 1, ts: 1_000 },
    { source: "tumwater", type: "main_culprit", commit: sha("c"), runner: "feature", failingTests: ["a"], ts: 2_000 },
  ]);
  const result = mainCheckForPoll(root, configForStatus(root));
  assert.equal(result?.status, "failed");
  assert.deepEqual(result?.red, { failingTests: ["a"], culprit: { commit: sha("c"), runner: "feature" } });
});

test("a poll whose tip re-checked the open red carries red detail blaming the spell's opener", () => {
  // The tip this poll derives (main's head) is the doc-exempt re-check of the open red; the
  // watch's one culprit names the OPENER (INV-AZ4). The poll's sha is the re-check, so the
  // detail is attributed through the spell's opener — never through a verdict the watch wrote
  // for a different head.
  const root = makeRepo();
  const opener = mainSha(root); // the spell's opener, named by the watch's main_culprit
  fs.writeFileSync(path.join(root, "doc.md"), "doc re-check\n");
  commitIn(root, "doc re-check");
  const tip = mainSha(root); // the re-checked tip — the sha this poll derives
  assert.notEqual(tip, opener);
  writeEvents(root, [
    { source: "merge", type: "build_check", scope: "merge", status: "failed", script: "npm test", durationMs: 1, ts: 1_000 },
    { source: "tumwater", type: "main_culprit", commit: opener, runner: "feature", failingTests: ["a", "b"], ts: 2_000 },
    // A newer merge-scope failure for the re-checked tip, after the opener's verdict:
    { source: "merge", type: "build_check", scope: "merge", status: "failed", script: "npm test", durationMs: 1, ts: 3_000 },
  ]);
  const result = mainCheckForPoll(root, configForStatus(root));
  assert.equal(result?.status, "failed");
  assert.equal(result?.sha, tip);
  assert.deepEqual(result?.red, { failingTests: ["a", "b"], culprit: { commit: opener, runner: "feature" } });
});

test("a main_culprit whose spell a later passing check closed carries no red detail", () => {
  const root = makeRepo();
  // The blame's spell was closed by a passing full main_check after it: the derived tip is a
  // different head and the opener is gone, so the stale blame is not borrowed onto the red.
  writeEvents(root, [
    { source: "merge", type: "build_check", scope: "merge", status: "failed", script: "npm test", durationMs: 1, ts: 1_000 },
    { source: "tumwater", type: "main_culprit", commit: sha("c"), runner: "feature", failingTests: ["a"], ts: 2_000 },
    { source: "tumwater", type: "main_check", sha: sha("d"), status: "passed", durationMs: 120_000, ts: 3_000 },
  ]);
  const result = mainCheckForPoll(root, configForStatus(root));
  assert.equal(result?.status, "failed");
  assert.equal(result?.red, undefined);
});

test("a passing check carries no red detail", () => {
  const root = makeRepo();
  writeEvents(root, [
    { source: "merge", type: "build_check", scope: "merge", status: "passed", script: "npm test", durationMs: 1, ts: 1_000 },
    { source: "tumwater", type: "main_culprit", commit: mainSha(root), runner: "feature", failingTests: ["a"], ts: 2_000 },
  ]);
  const result = mainCheckForPoll(root, configForStatus(root));
  assert.equal(result?.status, "passed");
  assert.equal(result?.red, undefined);
});

test("mainCheckForPoll reads the branch head once per poll when the covered sha falls back to it", (t) => {
  // A passed merge check with no lander event after it: the covered sha falls back to the branch
  // head, and the green's staleness check reads that same head. Counting the ref reads, not just
  // comparing values, is what pins the memo: the old double read still returned one correct sha.
  const root = makeRepo();
  const ts = Date.now() - 20 * 60_000;
  writeEvents(root, [
    { source: "merge", type: "build_check", scope: "merge", status: "passed", script: "npm test", ts },
  ]);
  const expected = mainSha(root);
  const refFile = path.join(root, ".git", "refs", "heads", "main");
  const originalReadFileSync = fs.readFileSync.bind(fs);
  let reads = 0;
  t.mock.method(fs, "readFileSync", ((...args: unknown[]) => {
    if (args[0] === refFile) reads++;
    return originalReadFileSync(...(args as [string | URL, "utf8"]));
  }) as typeof fs.readFileSync);
  let result: ReturnType<typeof mainCheckForPoll>;
  try {
    result = mainCheckForPoll(root, configForStatus(root));
  } finally {
    t.mock.restoreAll();
  }
  assert.equal(result?.status, "passed");
  assert.equal(result?.sha, expected, "the covered sha falls back to the branch head");
  assert.equal(reads, 1, "the fallback and the staleness check share one branch-head read per poll");
});

test("mainCheckForPoll derives nextDueAt from the verdict's checked time and the interval (part 4/4)", () => {
  const root = makeRepo();
  const tip = mainSha(root);
  const checkedAt = Date.now() - 23 * 60_000; // a full green 23 min old
  writeEvents(root, [
    { source: "merge", type: "build_check", scope: "merge", status: "passed", script: "npm test", ts: checkedAt },
    { source: "lander", type: "merge_done", commit: tip, ts: checkedAt + 1 },
  ]);
  const result = mainCheckForPoll(root, configForStatus(root));
  assert.equal(result?.status, "passed");
  assert.equal(result?.checkedAt, checkedAt, "no settledAt on the event: the checked time falls back to the log stamp");
  assert.equal(result?.nextDueAt, checkedAt + 60 * 60_000, "next due is the verdict's checked time plus the default 60-minute interval");
});

test("a red verdict carries checkedAt but no interval nextDueAt (a red is rechecked on each new head)", () => {
  const root = makeRepo();
  const tip = mainSha(root);
  const ts = Date.now() - 5 * 60_000;
  writeEvents(root, [
    { source: "merge", type: "build_check", scope: "merge", status: "failed", script: "npm test", ts },
    { source: "lander", type: "merge_done", commit: tip, ts: ts + 1 },
  ]);
  const result = mainCheckForPoll(root, configForStatus(root));
  assert.equal(result?.status, "failed");
  assert.equal(result?.checkedAt, ts, "the red's age still reads from its run");
  assert.equal(result?.nextDueAt, undefined, "a red has no interval due: the watch rechecks it on the next head");
});

// BUGS.md 2026-11-11: a green verdict taken on a head main has since moved past flagged the
// staleness, so the badge drops the "green" word (src/ui/badges.ts) instead of reading as a
// verified tip. The mark is set on a green whose covered sha is behind main's current tip, and
// only there — a red is already flagged by color and a covered-tip green is current.
test("mainCheckForPoll marks a green whose covered head is no longer main's tip, and no other", () => {
  const root = makeRepo();
  // The head a full green was taken on, then two more commits move main past it.
  const covered = mainSha(root);
  fs.writeFileSync(path.join(root, "doc.md"), "advance 1\n");
  commitIn(root, "advance 1");
  fs.writeFileSync(path.join(root, "doc.md"), "advance 2\n");
  commitIn(root, "advance 2");
  const tip = mainSha(root);
  assert.notEqual(tip, covered);
  const checkedAt = Date.now() - 59 * 60_000; // the entry's 59-minute-old green
  writeEvents(root, [
      { source: "merge", type: "build_check", scope: "merge", status: "passed", script: "npm test", ts: checkedAt },
      { source: "lander", type: "merge_done", commit: covered, ts: checkedAt + 1 },
  ]);
  const result = mainCheckForPoll(root, configForStatus(root));
  assert.equal(result?.status, "passed");
  assert.equal(result?.sha, covered, "the covered sha is the head the green ran on");
  assert.equal(result?.tipAdvanced, true, "a green whose covered head is behind the tip is flagged");
  // A green whose covered sha IS the tip is current — no staleness mark.
  const root2 = makeRepo();
  const tip2 = mainSha(root2);
  const checkedAt2 = Date.now() - 3 * 60_000;
  writeEvents(root2, [
      { source: "merge", type: "build_check", scope: "merge", status: "passed", script: "npm test", ts: checkedAt2 },
      { source: "lander", type: "merge_done", commit: tip2, ts: checkedAt2 + 1 },
  ]);
  assert.equal(mainCheckForPoll(root2, configForStatus(root2))?.tipAdvanced, undefined, "a covered-tip green is current, not stale");
  // A red whose covered head is behind the tip is not flagged: a red is already flagged by
  // color and the watch rechecks it on the next head, so the staleness there is expected.
  const root3 = makeRepo();
  const covered3 = mainSha(root3);
  fs.writeFileSync(path.join(root3, "doc.md"), "advance\n");
  commitIn(root3, "advance");
  const checkedAt3 = Date.now() - 5 * 60_000;
  writeEvents(root3, [
      { source: "merge", type: "build_check", scope: "merge", status: "failed", script: "npm test", ts: checkedAt3 },
      { source: "lander", type: "merge_done", commit: covered3, ts: checkedAt3 + 1 },
  ]);
  assert.equal(mainCheckForPoll(root3, configForStatus(root3))?.tipAdvanced, undefined, "a red behind the tip keeps the red verdict, not a staleness mark");
});

test("a baseline check names the head it covered, not a merge that landed after it (part 4/4)", () => {
  const root = makeRepo();
  const checkedHead = "a".repeat(40);
  const laterHead = "b".repeat(40);
  const ts = Date.now() - 30 * 60_000;
  writeEvents(root, [
    { source: "lander", type: "merge_done", commit: checkedHead, ts: ts - 1_000 },
    { source: "tumwater", type: "build_check", scope: "baseline", status: "passed", script: "npm test", settledAt: ts, ts },
    // Main moved on before the next hourly run: the verdict still covers the older head.
    { source: "lander", type: "merge_done", commit: laterHead, ts: ts + 60_000 },
  ]);
  const result = mainCheckForPoll(root, configForStatus(root));
  assert.equal(result?.sha, checkedHead, "the hour-old full verdict stays attributed to the head it ran on");
  assert.equal(result?.checkedAt, ts);
  assert.equal(result?.nextDueAt, ts + 60 * 60_000, "the due clock still runs from that covered verdict");
});

test("a baseline check names the head it ran on when a merge lands during its run", () => {
  const root = makeRepo();
  const coveredHead = "a".repeat(40);
  const laterHead = "b".repeat(40);
  const spawnedAt = Date.now() - 30 * 60_000;
  writeEvents(root, [
    { source: "lander", type: "merge_done", commit: coveredHead, ts: spawnedAt - 1_000 },
    // Main moves while the baseline check is in flight: the check never saw this merge.
    { source: "lander", type: "merge_done", commit: laterHead, ts: spawnedAt + 5_000 },
    {
      source: "tumwater",
      type: "build_check",
      scope: "baseline",
      status: "passed",
      script: "npm test",
      spawnedAt,
      settledAt: spawnedAt + 60_000,
      ts: spawnedAt + 60_000,
    },
  ]);
  const result = mainCheckForPoll(root, configForStatus(root));
  assert.equal(result?.sha, coveredHead, "the verdict covers the head main held when the run spawned");
  assert.equal(result?.checkedAt, spawnedAt + 60_000);
});

test("mainCheckForPoll prefers the run's settle time as checkedAt when the event carries it", () => {
  const root = makeRepo();
  const tip = mainSha(root);
  const ts = Date.now() - 20 * 60_000;
  writeEvents(root, [
    { source: "merge", type: "build_check", scope: "merge", status: "passed", script: "npm test", settledAt: ts + 2_000, ts },
    { source: "lander", type: "merge_done", commit: tip, ts: ts + 1 },
  ]);
  const result = mainCheckForPoll(root, configForStatus(root));
  assert.equal(result?.checkedAt, ts + 2_000, "the run's settle stamp names when the check finished");
  assert.equal(result?.nextDueAt, ts + 2_000 + 60 * 60_000);
});

test("an interval of 0 (one full run per new head) leaves nextDueAt absent", () => {
  const root = makeRepo();
  const tip = mainSha(root);
  const ts = Date.now() - 5 * 60_000;
  writeEvents(root, [
    { source: "merge", type: "build_check", scope: "merge", status: "passed", script: "npm test", ts },
    { source: "lander", type: "merge_done", commit: tip, ts: ts + 1 },
  ]);
  writeConfig(root, { provider: "p", model: "m", check: { fullIntervalMinutes: 0 } });
  const result = mainCheckForPoll(root, configForStatus(root));
  assert.equal(result?.checkedAt, ts);
  assert.equal(result?.nextDueAt, undefined, "interval 0: every new head is checked, nothing is due");
});

test("a cleared red whose confirming full run has not settled reads cleared (part 4/4)", () => {
  const root = makeRepo();
  const tip = mainSha(root);
  writeEvents(root, [
    { source: "merge", type: "build_check", scope: "merge", status: "failed", script: "npm test", ts: 1_000 },
    { source: "tumwater", type: "main_culprit", commit: tip, runner: "feature", failingTests: ["a"], ts: 2_000 },
    // The red cleared: every open failure passed on this head, and the one confirming full run
    // started at once — it has not settled yet (no newer build_check or main_check follows).
    { source: "tumwater", type: "main_check", sha: tip, status: "passed", cleared: true, durationMs: 0, covered: 2, ts: 3_000 },
  ]);
  const result = mainCheckForPoll(root, configForStatus(root));
  assert.equal(result?.cleared, true);
  assert.equal(result?.sha, tip);
  assert.equal(result?.status, "passed");
  assert.equal(result?.at, 3_000);
  assert.equal(result?.checkedAt, undefined, "no full verdict: no checked time, no next due");
  assert.equal(result?.red, undefined, "the pre-clearing red is not re-asserted once the spell cleared");
});

test("a cleared red ends when its confirming full run settles", () => {
  const root = makeRepo();
  const tip = mainSha(root);
  writeEvents(root, [
    { source: "merge", type: "build_check", scope: "merge", status: "failed", script: "npm test", ts: 1_000 },
    { source: "tumwater", type: "main_check", sha: tip, status: "passed", cleared: true, durationMs: 0, covered: 2, ts: 2_000 },
    // The confirming full run settled green on the same head: a settled main_check and a
    // newer baseline build_check both follow the cleared event, so cleared is no longer the
    // newest state — the badge reads the confirming verdict, not "full check running".
    { source: "tumwater", type: "main_check", sha: tip, status: "passed", durationMs: 120_000, covered: 2, ts: 3_000 },
    { source: "tumwater", type: "build_check", scope: "baseline", status: "passed", script: "npm test", ts: 4_000 },
  ]);
  const result = mainCheckForPoll(root, configForStatus(root));
  assert.equal(result?.cleared, undefined);
  assert.equal(result?.status, "passed");
  assert.equal(result?.checkedAt, 4_000);
  assert.equal(result?.at, 4_000);
});

test("a corrupt future-stamped cleared red is no data, so the confirming verdict still reads", () => {
  const root = makeRepo();
  const tip = mainSha(root);
  writeEvents(root, [
    { source: "merge", type: "build_check", scope: "merge", status: "failed", script: "npm test", ts: 1_000 },
    // A hand-edited stamp past Date's ±8.64e15 ms range: pre-fix it outranked every real
    // stamp, so the cleared state stayed live and masked the confirming verdict below.
    { source: "tumwater", type: "main_check", sha: tip, status: "passed", cleared: true, durationMs: 0, covered: 2, ts: 1e16 },
    // The confirming full run settled green after the clearing.
    { source: "tumwater", type: "build_check", scope: "baseline", status: "passed", script: "npm test", ts: 4_000 },
  ]);
  const result = mainCheckForPoll(root, configForStatus(root));
  assert.equal(result?.cleared, undefined, "the corrupt clearing stamp is no data");
  assert.equal(result?.status, "passed");
  assert.equal(result?.at, 4_000, "the settled confirming verdict reads, not the corrupt clearing");
});

test("a corrupt future-stamped merge is no data, so the check still names the head it covered", () => {
  const root = makeRepo();
  writeEvents(root, [
    { source: "merge", type: "merge_done", commit: sha("b"), ts: 3_000 },
    { source: "merge", type: "build_check", scope: "merge", status: "passed", script: "npm test", ts: 2_000 },
    // A hand-edited stamp past Date's range: pre-fix the after-check pairing's `e.ts > checkTs`
    // held forever, so this event won and the badge named its commit as the verified head.
    { source: "merge", type: "merge_done", commit: sha("c"), ts: 1e16 },
  ]);
  const result = mainCheckForPoll(root, configForStatus(root));
  assert.equal(result?.sha, sha("b"), "the corrupt merge is no data: the real post-check merge is named");
});

test("a corrupt future-stamped cleared red does not end a live cleared state", () => {
  const root = makeRepo();
  const tip = mainSha(root);
  writeEvents(root, [
    { source: "merge", type: "build_check", scope: "merge", status: "failed", script: "npm test", ts: 1_000 },
    // The red cleared on this head; the one confirming full run has not settled yet.
    { source: "tumwater", type: "main_check", sha: tip, status: "passed", cleared: true, durationMs: 0, covered: 2, ts: 3_000 },
    // A hand-edited stamp past Date's range lands after the real clearing: a corrupt stamp is
    // no data, so it must not reset the cleared state — the badge would drop the live clearing
    // and re-read the pre-clearing red verdict below.
    { source: "tumwater", type: "main_check", sha: tip, status: "passed", cleared: true, durationMs: 0, covered: 2, ts: 1e16 },
  ]);
  const result = mainCheckForPoll(root, configForStatus(root));
  assert.equal(result?.cleared, true, "the corrupt stamp is no data: the real clearing still reads");
  assert.equal(result?.sha, tip, "the clearing head is named");
  assert.equal(result?.at, 3_000, "the clearing time reads, not the corrupt stamp");
});

test("a corrupt future-stamped passing main_check does not close the open red spell", () => {
  const root = makeRepo();
  // The same corrupt-stamp rule the cleared state gets: the one main_check that could close the
  // spell carries a hand-edited stamp past Date's ±8.64e15 ms range — no data for its whole
  // branch, so it must not reset the opener either. durationMs > 0 makes the event a real
  // passing full check: pre-fix its corrupt stamp still closed the spell, dropping the opener
  // the red detail publishes the blame through.
  writeEvents(root, [
    { source: "merge", type: "build_check", scope: "merge", status: "failed", script: "npm test", durationMs: 1, ts: 1_000 },
    { source: "tumwater", type: "main_culprit", commit: sha("c"), runner: "feature", failingTests: ["a"], ts: 2_000 },
    { source: "tumwater", type: "main_check", sha: sha("d"), status: "passed", durationMs: 120_000, ts: 1e16 },
  ]);
  const result = mainCheckForPoll(root, configForStatus(root));
  assert.equal(result?.status, "failed");
  assert.deepEqual(result?.red, { failingTests: ["a"], culprit: { commit: sha("c"), runner: "feature" } });
});

test("a corrupt future-stamped main_culprit is no data, so the real verdict still blames", () => {
  const root = makeRepo();
  const tip = mainSha(root);
  writeEvents(root, [
    { source: "merge", type: "build_check", scope: "merge", status: "failed", script: "npm test", durationMs: 1, ts: 1_000 },
    { source: "tumwater", type: "main_culprit", commit: tip, runner: "feature", failingTests: ["a", "b"], ts: 2_000 },
    // A hand-edited stamp past Date's range lands after the real verdict: a corrupt stamp is
    // no data, so it must not win the last-wins culprit pick — the red detail would otherwise
    // carry the corrupt verdict's runner and failingTests and drop the real one's.
    { source: "tumwater", type: "main_culprit", commit: tip, runner: "qa", failingTests: ["z"], ts: 1e16 },
  ]);
  const result = mainCheckForPoll(root, configForStatus(root));
  assert.equal(result?.status, "failed");
  assert.deepEqual(
    result?.red,
    { failingTests: ["a", "b"], culprit: { commit: tip, runner: "feature" } },
    "the corrupt culprit is no data: the real verdict's blame reads",
  );
});

test("a corrupt future-stamped main_culprit alone carries no red detail", () => {
  const root = makeRepo();
  const tip = mainSha(root);
  writeEvents(root, [
    { source: "merge", type: "build_check", scope: "merge", status: "failed", script: "npm test", durationMs: 1, ts: 1_000 },
    // The log's only main_culprit carries a hand-edited stamp past Date's range: no data, so
    // the failed check keeps its exact shape — a corrupt verdict fabricates no blame.
    { source: "tumwater", type: "main_culprit", commit: tip, runner: "feature", failingTests: ["z"], ts: 1e16 },
  ]);
  const result = mainCheckForPoll(root, configForStatus(root));
  assert.equal(result?.status, "failed");
  assert.equal(result?.red, undefined, "the corrupt culprit is no data: no red detail");
});

test("configStateForStatus reports why the live config is not fresh while configForStatus keeps the last known-good one", () => {
  const root = makeRepo();
  // A valid config loads with no problem and becomes the last known-good one.
  const cfg = loadConfig(root);
  cfg.maxConcurrent = 4;
  saveConfig(root, cfg);
  assert.equal(configForStatus(root).maxConcurrent, 4);
  assert.equal(configStateForStatus(root).problem, undefined);

  // A malformed file keeps the last known-good config and reports the parse error.
  writeMalformedJson(configPath(root));
  const broken = configStateForStatus(root);
  assert.equal(broken.config.maxConcurrent, 4, "last known-good config is kept");
  assert.match(broken.problem ?? "", /is not valid JSON/);

  // A validation error (valid JSON, invalid value) reports the error and keeps last-good.
  writeConfig(root, { maxConcurrent: "six" });
  const invalid = configStateForStatus(root);
  assert.equal(invalid.config.maxConcurrent, 4, "a validation error also keeps the last good config");
  assert.ok(invalid.problem, "a validation error is surfaced as the problem");

  // A deleted file keeps the last known-good config and names the missing file.
  fs.rmSync(path.join(root, "tumwater.json"));
  const gone = configStateForStatus(root);
  assert.equal(gone.config.maxConcurrent, 4, "a missing file keeps the last known-good config");
  assert.match(gone.problem ?? "", /tumwater\.json is missing — the team is running on its last known-good config/);
  assert.equal(configForStatus(root).maxConcurrent, 4, "configForStatus delegates to the same read");
});
