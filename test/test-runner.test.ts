import assert from "node:assert/strict";
import { type ChildProcess, spawn, spawnSync, type SpawnSyncReturns } from "node:child_process";
import fs from "node:fs";
import { test, type TestContext } from "node:test";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { realGitFromXcrun } from "../src/git/xcrun-git.js";
import { pidAlive } from "../src/process/process.js";
import { makeRunMarker, runMarkerEnv } from "../src/process/run-marker.js";
import { sweepRunMarker } from "../src/process/run-marker-sweep.js";
import { SUPERVISED_ENV, SUPERVISOR_PID_ENV } from "../src/process/supervisor.js";
import { DASHBOARD_CHILD_ENV } from "../src/redeploy/self-reload.js";
import { OWNER_PID_ENV } from "./helpers/exit-with-owner.js";
import { readJson } from "./helpers/json-read.js";
import { waitFor } from "./helpers/wait.js";
import { coverageRowsFromDumps, formatCoverageTable } from "./coverage-table.js";
import {
  buildNodeTestArgs,
  DURATIONS_ENV,
  durationsPath,
  isE2eTier,
  nodeSupportsTestConcurrency,
  nodeSupportsTestCoverageExclude,
  noNameMatchReason,
  orderByDuration,
  parseFilter,
  readDurations,
  repeatRuns,
  selectTestFiles,
  sharedSuiteConcurrency,
  sizeTestConcurrency,
  splitCoverageArgv,
  splitRepeatArgv,
  suitesInFlight,
  suiteEnv,
  suiteGitEnv,
  SUITE_TIMEOUT_MS,
  timedOutFailure,
} from "./test-runner.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { armVictimKill, exitWithOwnerEnv } from "./fixtures/victim-fixture.js";
import { withWedgedXcrun, xcrunProbeUnsupported } from "./helpers/wedged-xcrun.js";

/** A temp dir standing in for dist/test, seeded with the given compiled file names. */
function fakeDistDir(...files: string[]): string {
  const dir = tmpdir("test-runner-");
  for (const f of files) fs.writeFileSync(path.join(dir, f), "");
  return dir;
}

test("no filters selects every compiled test file except the e2e tier, in sort order", () => {
  const dir = fakeDistDir("z.test.js", "a.test.js", "m.e2e.test.js", "m.test.js");
  fs.writeFileSync(path.join(dir, "helper.js"), ""); // Not a test file — ignored.
  const sel = selectTestFiles([], dir);
  assert.equal(sel.error, undefined);
  // The live-orchestrator e2e files (BUGS.md 2026-09-21) stay out of the unfiltered run
  // the harness's build gate executes — their wall-clock waits are not load-proof.
  assert.deepEqual(sel.names, ["a.test.ts", "m.test.ts", "z.test.ts"]);
  assert.ok(sel.files.every((f) => f.endsWith(".test.js")));
  assert.equal(sel.files[0], path.join(dir, "a.test.js"));
});

test("an explicit filter selects e2e files too, so the tier is one `npm test e2e` away", () => {
  const dir = fakeDistDir("merge.test.js", "orchestrator.e2e.test.js", "orchestrator-2.e2e.test.js");
  // The tier's own filter selects only the e2e files — package.json's test:e2e rides on this.
  assert.deepEqual(selectTestFiles(["e2e"], dir).names, [
    "orchestrator-2.e2e.test.ts",
    "orchestrator.e2e.test.ts",
  ]);
  // …and naming the module brings its e2e files back alongside it.
  assert.deepEqual(selectTestFiles(["orchestrator"], dir).names, [
    "orchestrator-2.e2e.test.ts",
    "orchestrator.e2e.test.ts",
  ]);
});

test("filters substring-match the source-style name and are ORed together", () => {
  const dir = fakeDistDir("merge.test.js", "runner.test.js", "runner-2.test.js", "view.test.js");
  // A short stem selects every file it occurs in (both runner files).
  assert.deepEqual(selectTestFiles(["runner"], dir).names, ["runner-2.test.ts", "runner.test.ts"]);
  // The full source-style name matches too — a filter copied from the error listing works.
  assert.deepEqual(selectTestFiles(["merge.test.ts"], dir).names, ["merge.test.ts"]);
  // Multiple filters are ORed; order follows the sorted file list, not the filter order.
  assert.deepEqual(selectTestFiles(["view", "merge"], dir).names, ["merge.test.ts", "view.test.ts"]);
});

test("matching is a plain substring: case-sensitive, no regex metacharacters", () => {
  const dir = fakeDistDir("Merge.test.js");
  // "merge" does not match "Merge.test.ts" — matching is case-sensitive.
  const sel = selectTestFiles(["merge"], dir);
  assert.match(sel.error ?? "", /no test file matches/);
  // A regex metacharacter in the filter is literal, not a pattern.
  const dotSel = selectTestFiles(["runner-2"], fakeDistDir("runner-2.test.js"));
  assert.deepEqual(dotSel.names, ["runner-2.test.ts"]);
});

test("a #name part filters the tests inside the selected files, as one escaped-literal pattern", () => {
  const dir = fakeDistDir("runner.test.js", "view.test.js", "runner.e2e.test.js");
  // The file part selects like a bare filter (e2e included — naming a file is deliberate).
  const sel = selectTestFiles(["runner#hangs"], dir);
  assert.equal(sel.error, undefined);
  assert.deepEqual(sel.names, ["runner.e2e.test.ts", "runner.test.ts"]);
  assert.equal(sel.namePattern, "hangs");
  assert.deepEqual(sel.nameFilters, ["hangs"], "the raw typed name is kept for the announcement");
  // The name parts OR together and are regex-escaped, so node --test's matcher sees the
  // literal substring typed — the same no-regex rule the file part follows.
  const two = selectTestFiles(["runner#one", "view#x.y"], dir);
  assert.equal(two.error, undefined);
  assert.equal(two.namePattern, "one|x\\.y");
  assert.deepEqual(two.nameFilters, ["one", "x.y"], "raw names, not the escaped alternation");
  // A bare #name filter searches the whole suite — the unfiltered gating set, e2e excluded.
  const bare = selectTestFiles(["#only"], dir);
  assert.equal(bare.error, undefined);
  assert.deepEqual(bare.names, ["runner.test.ts", "view.test.ts"]);
  assert.equal(bare.namePattern, "only");
  // A filter with no name part still selects without a pattern, as before.
  assert.equal(selectTestFiles(["view"], dir).namePattern, undefined);
  // A bare `#` would mean "run nothing" — rejected with the syntax shown.
  const empty = selectTestFiles(["runner#"], dir);
  assert.match(empty.error ?? "", /a "#" must be followed by the test name to run/);
  // A misspelt flag is named as an unknown option, not reported as a missing test file.
  assert.match(selectTestFiles(["--covrage"], dir).error ?? "", /unknown option "--covrage".*--coverage/);
  // parseFilter splits at the first # only; a test name may itself carry one.
  assert.deepEqual(parseFilter("a#b#c"), { file: "a", name: "b#c" });
  assert.deepEqual(parseFilter("plain"), { file: "plain", name: null });
});

test("noNameMatchReason reads the run's TAP side-channel: all-file ok lines mean the #name filter matched nothing", () => {
  const tap = (content: string): string => {
    const dir = tmpdir("tap-guard-");
    const file = path.join(dir, "tap.out");
    fs.writeFileSync(file, content);
    return file;
  };
  // node --test names a file whose tests all miss the pattern by the file itself; matched
  // tests and their parent describes carry their own names.
  assert.match(noNameMatchReason(tap("ok 1 - runner.test.js\nok 2 - view.test.js\n")) ?? "", /no test name matches/);
  // The typed name parts are echoed so a multi-name run need not reread its command line.
  assert.match(
    noNameMatchReason(tap("ok 1 - runner.test.js\n"), ["resume", "wake"]) ?? "",
    /no test name matches "resume" or "wake"/,
  );
  assert.equal(noNameMatchReason(tap("ok 1 - resume hangs\nok 2 - runner.test.js\n")), null);
  assert.equal(noNameMatchReason(tap("ok 1 - resume # SKIP later\nok 2 - view.test.js\n")), null, "a directive suffix is not the name");
  assert.equal(noNameMatchReason(tap("not ok 1 - a failed test\nok 2 - runner.test.js\n")), null, "a failed match still matched");
  // No TAP (a crashed run) is not evidence: the exit code already reports that.
  assert.equal(noNameMatchReason(path.join(tmpdir(), "absent-tap.out")), null);
  assert.equal(noNameMatchReason(tap("")), null);
});

test("a no-match under the listing cap reports every available name so one edit fixes it", () => {
  const dir = fakeDistDir("merge.test.js", "view.test.js");
  const sel = selectTestFiles(["nosuch"], dir);
  assert.match(sel.error ?? "", /no test file matches "nosuch" — available: merge\.test\.ts, view\.test\.ts/);
});

test("past the listing cap a no-match error names the count and the rule, not the wall", () => {
  // 21 files cross NO_MATCH_LIST_MAX: the error says how many test files exist and what shape
  // a filter takes, and names none of them — a wall of names is unreadable and buries the hint.
  const dir = fakeDistDir(...Array.from({ length: 21 }, (_, i) => `file-${String(i).padStart(2, "0")}.test.js`));
  const err = selectTestFiles(["nosuch"], dir).error ?? "";
  assert.match(err, /no test file matches "nosuch" — available: 21 test files/);
  assert.match(err, /a filter is a plain substring of a file's name/);
  assert.doesNotMatch(err, /file-00\.test\.ts/);
  // At the cap the names still list, so the one-edit fix holds exactly there.
  const atCap = fakeDistDir(...Array.from({ length: 20 }, (_, i) => `file-${String(i).padStart(2, "0")}.test.js`));
  assert.match(selectTestFiles(["nosuch"], atCap).error ?? "", /available: file-00\.test\.ts, file-01\.test\.ts/);
});

test("a path-shaped filter gets the not-a-path rule and the bare-name hint", () => {
  const dir = fakeDistDir("json-object.test.js", "view.test.js");
  // The shape copied from the file tree: the filter reads file NAMES, so the error says so,
  // and the did-you-mean answers through the bare form (`json-object` would match).
  const err = selectTestFiles(["test/json-object.test.ts"], dir).error ?? "";
  assert.match(err, /no test file matches "test\/json-object\.test\.ts"/);
  assert.match(err, /a filter selects by a file's name, not a path/);
  assert.match(err, /did you mean `json-object`\?/);
  // A bare filter with no slash keeps the plain wording — no rule clause.
  assert.doesNotMatch(selectTestFiles(["nosuch"], dir).error ?? "", /not a path/);
});

test("a near-miss filter names the file it probably meant", () => {
  const dir = fakeDistDir("runner.test.js", "view.test.js");
  // A one-letter slip of the stem (`runer` for `runner`) gets the shared did-you-mean an
  // unknown value elsewhere in the harness prints, while the listing still follows it.
  const stem = selectTestFiles(["runer"], dir);
  assert.match(stem.error ?? "", /did you mean `runner`\?/);
  // A near-miss of the full source-style name suggests the name itself, so the hint can be
  // pasted as a filter unchanged.
  const full = selectTestFiles(["runner.test.tss"], dir);
  assert.match(full.error ?? "", /did you mean `runner\.test\.ts`\?/);
  // A filter with no near miss keeps the plain listing — no invented suggestion.
  assert.doesNotMatch(selectTestFiles(["nosuch"], dir).error ?? "", /did you mean/);
});

test("a missing or empty dist/test dir is an actionable build error", () => {
  const missing = selectTestFiles([], path.join(tmpdir(), "does-not-exist"));
  assert.match(missing.error ?? "", /run `npm run build` first/);
  const empty = selectTestFiles([], tmpdir());
  assert.match(empty.error ?? "", /no \*\.test\.js files/);
});

test("files run longest-first by recorded duration; unrecorded files lead, ties keep name order", () => {
  const files = ["/d/a.test.js", "/d/b.test.js", "/d/c.test.js", "/d/new.test.js", "/d/z.test.js"];
  // Keyed by compiled basename, as the durations reporter records them; `new` has no entry.
  const durations = { "a.test.js": 100, "b.test.js": 900, "c.test.js": 100, "z.test.js": 5_000 };
  assert.deepEqual(orderByDuration(files, durations), [
    "/d/new.test.js", // unknown cost runs first — early is the safe guess
    "/d/z.test.js",
    "/d/b.test.js",
    "/d/a.test.js", // a tie with c keeps the given (name) order
    "/d/c.test.js",
  ]);
  // No record at all (a fresh build) is exactly the name order.
  assert.deepEqual(orderByDuration(files, {}), files);
  // A torn or foreign entry is no record, not a sort key.
  const torn = { "a.test.js": "slow" as unknown as number, "b.test.js": 1 };
  assert.deepEqual(orderByDuration(["/d/a.test.js", "/d/b.test.js"], torn), ["/d/a.test.js", "/d/b.test.js"]);
});

test("splitCoverageArgv lifts --coverage out of the filters wherever it appears", () => {
  assert.deepEqual(splitCoverageArgv([]), { filters: [], coverage: false });
  assert.deepEqual(splitCoverageArgv(["--coverage"]), { filters: [], coverage: true });
  // Either position, and composed with filters and #name parts alike.
  assert.deepEqual(splitCoverageArgv(["--coverage", "runner"]), { filters: ["runner"], coverage: true });
  assert.deepEqual(splitCoverageArgv(["runner", "--coverage", "view"]), { filters: ["runner", "view"], coverage: true });
  assert.deepEqual(splitCoverageArgv(["--coverage", "runner#resume"]), { filters: ["runner#resume"], coverage: true });
  assert.deepEqual(splitCoverageArgv(["runner"]), { filters: ["runner"], coverage: false });
});

test("nodeSupportsTestCoverageExclude follows node 22.5, where the flag arrived", () => {
  // The engines floor is >=20.3, so the predicate must hold for every node the package supports,
  // not just current ones.
  assert.equal(nodeSupportsTestCoverageExclude("20.3.0"), false);
  assert.equal(nodeSupportsTestCoverageExclude("22.4.9"), false);
  assert.equal(nodeSupportsTestCoverageExclude("22.5.0"), true);
  assert.equal(nodeSupportsTestCoverageExclude("22.12.0"), true);
  assert.equal(nodeSupportsTestCoverageExclude("24.7.0"), true);
  // An unparsable version is not evidence of the flag.
  assert.equal(nodeSupportsTestCoverageExclude(""), false);
});

test("nodeSupportsTestConcurrency follows node 20.10, where --test-concurrency arrived", () => {
  // The engines floor is >=20.3, so the predicate must hold for every node the package supports,
  // not just current ones: 20.10 and later support it, earlier ones do not.
  assert.equal(nodeSupportsTestConcurrency("20.3.0"), false);
  assert.equal(nodeSupportsTestConcurrency("20.9.0"), false);
  assert.equal(nodeSupportsTestConcurrency("20.10.0"), true);
  assert.equal(nodeSupportsTestConcurrency("20.19.0"), true);
  assert.equal(nodeSupportsTestConcurrency("21.0.0"), true);
  assert.equal(nodeSupportsTestConcurrency("24.7.0"), true);
  // An unparsable version is not evidence of the flag.
  assert.equal(nodeSupportsTestConcurrency(""), false);
});

test("buildNodeTestArgs adds the coverage flags only under coverage, and keeps the #name reporters", () => {
  const sel = { files: ["/d/a.test.js"], namePattern: "resume" };
  const base = { reporter: "rep.js", fresh: "/s/fresh.json", tap: "/s/tap.out" };
  const plain = buildNodeTestArgs(sel, base);
  assert.ok(plain.includes("--test"));
  assert.ok(plain.includes("--test-reporter=rep.js"));
  assert.ok(plain.includes("--test-name-pattern=resume"));
  assert.ok(plain.includes("--test-reporter=tap"));
  assert.ok(plain.every((a) => !a.startsWith("--experimental-test-coverage") && !a.startsWith("--test-coverage-exclude")));

  const cov = buildNodeTestArgs(sel, { ...base, coverage: true });
  assert.ok(cov.includes("--experimental-test-coverage"));
  // The exclude flag only when this node knows it (v22.5+); the #name reporters survive either way.
  assert.equal(
    cov.includes("--test-coverage-exclude=**/test/**"),
    nodeSupportsTestCoverageExclude(process.versions.node),
  );
  assert.ok(cov.includes("--test-name-pattern=resume"));
  assert.ok(cov.includes("--test-reporter=tap"));
  // The files come last, in the order the caller ordered them.
  assert.deepEqual(cov.slice(-1), ["/d/a.test.js"]);

  // Without a name pattern there is no TAP reporter, coverage or not.
  const noPattern = buildNodeTestArgs({ files: ["/d/a.test.js"] }, { ...base, coverage: true });
  assert.ok(noPattern.every((a) => !a.startsWith("--test-reporter=tap")));
  assert.ok(noPattern.includes("--experimental-test-coverage"));
});

test("an all-e2e selection runs its files one at a time", () => {
  // Only a non-empty selection whose every basename is e2e counts as the tier.
  assert.equal(isE2eTier(["/d/a.e2e.test.js", "/d/b.e2e.test.js"]), true);
  assert.equal(isE2eTier([]), false);
  assert.equal(isE2eTier(["/d/a.test.js"]), false);
  assert.equal(isE2eTier(["/d/a.test.js", "/d/b.e2e.test.js"]), false);

  const base = { reporter: "rep.js", fresh: "/s/fresh.json" };
  // With concurrency set, --test-concurrency sits right after --test (before the reporters) and
  // the files stay last.
  const serial = buildNodeTestArgs({ files: ["/d/a.e2e.test.js", "/d/b.e2e.test.js"] }, { ...base, concurrency: 1 });
  assert.equal(serial[0], "--test");
  assert.equal(serial[1], "--test-concurrency=1");
  assert.ok(serial.some((a) => a.startsWith("--test-reporter")));
  assert.deepEqual(serial.slice(-2), ["/d/a.e2e.test.js", "/d/b.e2e.test.js"]);

  // Without concurrency there is no --test-concurrency at all.
  const parallel = buildNodeTestArgs({ files: ["/d/a.e2e.test.js"] }, base);
  assert.ok(parallel.every((a) => !a.startsWith("--test-concurrency")));
});

test("durationsPath keeps one ledger in the repository's shared git dir for every worktree", () => {
  const env: NodeJS.ProcessEnv = {};
  // A primary checkout: `.git` is the shared dir itself.
  const primary = tmpdir("ledger-primary-");
  fs.mkdirSync(path.join(primary, ".git", "worktrees", "w"), { recursive: true });
  const shared = path.join(primary, ".git", "tumwater-test-durations.json");
  assert.equal(durationsPath(path.join(primary, "dist", "test"), env), shared);
  // A linked worktree points at its own git dir, whose `commondir` names the shared one.
  const linked = tmpdir("ledger-linked-");
  fs.writeFileSync(path.join(linked, ".git"), `gitdir: ${path.join(primary, ".git", "worktrees", "w")}\n`);
  fs.writeFileSync(path.join(primary, ".git", "worktrees", "w", "commondir"), "../..\n");
  assert.equal(durationsPath(path.join(linked, "dist", "test"), env), shared);
  // No git dir to read: the ledger stays beside the compiled tests.
  const bare = tmpdir("ledger-bare-");
  assert.equal(durationsPath(path.join(bare, "dist", "test"), env), path.join(bare, "dist", "test", ".durations.json"));
  // The override wins over all of them.
  assert.equal(durationsPath(path.join(primary, "dist", "test"), { [DURATIONS_ENV]: "/x/l.json" }), "/x/l.json");
});

test("readDurations stands the build's old ledger in until the shared one is first written", () => {
  const root = tmpdir("ledger-read-");
  const distDir = path.join(root, "dist", "test");
  fs.mkdirSync(distDir, { recursive: true });
  fs.mkdirSync(path.join(root, ".git"));
  fs.writeFileSync(path.join(distDir, ".durations.json"), '{"old.test.js": 7}');
  assert.deepEqual(readDurations(distDir, {}), { "old.test.js": 7 });
  // Once a run has written the shared ledger, it alone answers.
  fs.writeFileSync(path.join(root, ".git", "tumwater-test-durations.json"), '{"new.test.js": 3}');
  assert.deepEqual(readDurations(distDir, {}), { "new.test.js": 3 });
  // An overridden ledger that does not exist yet reads as empty, never as the build's old one.
  assert.deepEqual(readDurations(distDir, { [DURATIONS_ENV]: path.join(root, "none.json") }), {});
});

test("suitesInFlight counts only this project's runner processes, self included", () => {
  const rows: Array<{ pid: number; ppid: number; uid: number; etime: string; time: string; command: string }> = [
    { pid: 1, ppid: 0, uid: 501, etime: "10:00", time: "0:05", command: "node dist/test/test-runner.js" },
    { pid: 2, ppid: 1, uid: 501, etime: "9:00", time: "2:00", command: "node --test dist/test/test-runner.test.js" },
    { pid: 3, ppid: 0, uid: 501, etime: "1:00", time: "0:01", command: "npm run test:gate" },
    { pid: 4, ppid: 1, uid: 501, etime: "8:00", time: "1:00", command: "node dist/test/test-runner.js --affected" },
    { pid: 5, ppid: 1, uid: 501, etime: "0:05", time: "0:00", command: "node --test dist/test/orchestrator.test.js" },
  ];
  // The two runner processes are in flight; the node --test workers and the npm wrapper are not.
  assert.equal(suitesInFlight(rows), 2);
});

test("suitesInFlight counts an npm-launched suite once, not once per wrapper naming the runner", () => {
  const row = (pid: number, command: string) => ({ pid, ppid: 1, uid: 501, etime: "0:10", time: "0:01", command });
  // `npm run test:gate` as ps shows it: the script's shell, check-permit.mjs, then the runner
  // (spawned by bare name, or by node's full path when the harness spawns it).
  const rows = [
    row(10, "npm run test:gate"),
    row(11, "sh -c node scripts/live-checkout-guard.mjs && tsc --incremental && node scripts/check-permit.mjs node dist/test/test-runner.js --affected --budget=30"),
    row(12, "node scripts/check-permit.mjs node dist/test/test-runner.js --affected --budget=30"),
    row(13, "node dist/test/test-runner.js --affected --budget=30"),
    row(14, "/opt/homebrew/Cellar/node/26.13.0/bin/node dist/test/test-runner.js orchestrator-3.e2e"),
    row(15, "/opt/homebrew/Cellar/node/26.13.0/bin/node --test --test-concurrency=1 /w/dist/test/test-runner.test.js"),
  ];
  assert.equal(suitesInFlight(rows), 2);
});

test("sizeTestConcurrency shares the cores across the suites in flight, never below 1", () => {
  // 18 cores, 9 suites: two slots per core shared, 4 workers each — the whole point of sizing by
  // in-flight count.
  assert.equal(sizeTestConcurrency(9, 18), 4);
  assert.equal(sizeTestConcurrency(18, 18), 2);
  // More suites than worker slots still gets one worker, never zero.
  assert.equal(sizeTestConcurrency(36, 18), 1);
  assert.equal(sizeTestConcurrency(50, 18), 1);
  // A lone suite takes two workers per core: its files wait about as much as they compute.
  assert.equal(sizeTestConcurrency(1, 18), 36);
});

test("sharedSuiteConcurrency sizes non-e2e concurrency from a fake table, degrading on census failure", async () => {
  const fakeRows: Array<{ pid: number; ppid: number; uid: number; etime: string; time: string; command: string }> = [
    { pid: 1, ppid: 0, uid: 501, etime: "1:00", time: "0:01", command: "node dist/test/test-runner.js" },
    { pid: 2, ppid: 1, uid: 501, etime: "1:00", time: "0:01", command: "node --test dist/test/test-runner.test.js" },
  ];
  // One suite in flight on this host (parallelism not pinned): a number, at least one worker.
  const sized = await sharedSuiteConcurrency({ list: async () => fakeRows });
  assert.equal(typeof sized, "number");
  assert.ok((sized as number) >= 1);
  // A census that cannot read the table degrades to no concurrency (node's default).
  assert.equal(
    await sharedSuiteConcurrency({
      list: async () => {
        throw new Error("no ps");
      },
    }),
    undefined,
  );
});

test("timedOutFailure reads a real spawnSync timeout kill as the ceiling message and every other outcome as null", () => {
  assert.ok(SUITE_TIMEOUT_MS >= 20 * 60_000, "the ceiling must stay far above any healthy full-suite run");
  const ceiling = (r: { error?: unknown }): void => {
    const message = timedOutFailure(r);
    assert.match(message ?? "", /exceeded its 30-minute ceiling and was killed/);
    assert.match(message ?? "", /bisect with npm test '<file filter>'/);
  };
  // A genuinely hung node --test run, killed by spawnSync's own timeout — the exact shape main()
  // gets back. Once armed (100–200 ms after spawn) node --test traps the SIGTERM and exits 1, so
  // the timeout reads status 1, not null; the 1 s timeout leaves it time to arm.
  const dir = tmpdir();
  const hangFile = path.join(dir, "hang.test.mjs");
  fs.writeFileSync(hangFile, `import { test } from "node:test";\ntest("hangs", () => new Promise(() => setInterval(() => {}, 60_000)));\n`);
  ceiling(spawnSync(process.execPath, ["--test", hangFile], { timeout: 1_000, env: exitWithOwnerEnv(runnerEnv()) }));
  // The same shape, pinned without the race against node --test's arming.
  ceiling({ error: Object.assign(new Error("spawnSync node ETIMEDOUT"), { code: "ETIMEDOUT" }) });
  // A child that dies of the timeout's SIGTERM (status null) reads the same.
  ceiling(spawnSync(process.execPath, ["-e", "setInterval(() => {}, 60_000)"], { timeout: 100, env: exitWithOwnerEnv() }));
  // A clean exit and a failing exit are node --test's own outcomes, not timeouts, and a child
  // signalled from elsewhere was not killed by the ceiling.
  assert.equal(timedOutFailure(spawnSync(process.execPath, ["-e", "process.exit(0)"])), null);
  assert.equal(timedOutFailure(spawnSync(process.execPath, ["-e", "process.exit(3)"])), null);
  assert.equal(timedOutFailure(spawnSync(process.execPath, ["-e", "process.kill(process.pid, 'SIGTERM')"])), null);
});

test("suiteGitEnv appends maintenance.auto=false after any env-injected git config it inherits", () => {
  const fresh = suiteGitEnv({ PATH: "/bin" });
  assert.equal(fresh.GIT_CONFIG_COUNT, "1");
  assert.equal(fresh.GIT_CONFIG_KEY_0, "maintenance.auto");
  assert.equal(fresh.GIT_CONFIG_VALUE_0, "false");
  assert.equal(fresh.PATH, "/bin", "everything else passes through");

  // A caller's own injected entries keep their slots; the suite's goes after them.
  const inherited = suiteGitEnv({
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_0: "a.b",
    GIT_CONFIG_VALUE_0: "1",
    GIT_CONFIG_KEY_1: "c.d",
    GIT_CONFIG_VALUE_1: "2",
  });
  assert.equal(inherited.GIT_CONFIG_COUNT, "3");
  assert.equal(inherited.GIT_CONFIG_KEY_1, "c.d");
  assert.equal(inherited.GIT_CONFIG_KEY_2, "maintenance.auto");

  // An unparsable count is treated as none rather than propagated.
  assert.equal(suiteGitEnv({ GIT_CONFIG_COUNT: "junk" }).GIT_CONFIG_COUNT, "1");
});

test("suiteEnv drops every variable the harness resolves but the run's mark, and makes the runner the suite's owner", () => {
  // BUGS.md 2026-09-28: resolveBackendBin prefers TUMWATER_PI_BIN to PATH, and a team's build
  // checks and pi tool calls inherit the operator's export, so every fake-pi test spawned the
  // binary it named instead of the shim the test had put on PATH. The same leak applies to the
  // other harness-resolved variables, so suiteEnv clears them too.
  const base: NodeJS.ProcessEnv = {
    PATH: "/no/such/dir", // no git on it, so the macOS shim workaround leaves PATH alone
    TUMWATER_PI_BIN: "/opt/pi-wrapper/pi",
    [SUPERVISED_ENV]: "1",
    [SUPERVISOR_PID_ENV]: "4242",
    TUMWATER_NOTES_PATH: "/state/notes/feature.md",
    TUMWATER_RUN: "4242-abcdef",
    [DASHBOARD_CHILD_ENV]: "4242",
    NODE_OPTIONS: "--max-old-space-size=4096",
    HOME: "/home/operator",
  };
  const scratch = tmpdir("suite-env-");
  const env = suiteEnv(scratch, base, 777);
  assert.equal("TUMWATER_PI_BIN" in env, false, "resolveBackendBin must fall through to the fakes on PATH");
  assert.equal(SUPERVISED_ENV in env, false, "a CLI child's `run` must take its supervisor half");
  assert.equal(SUPERVISOR_PID_ENV in env, false, "an inherited supervisor pid must not outlive the supervisor it named");
  assert.equal("TUMWATER_NOTES_PATH" in env, false, "a non-authoring run must not carry a note");
  assert.equal(DASHBOARD_CHILD_ENV in env, false, "a reload must take the supervisor branch");

  // The run's mark rides through, so the run's exit sweep still reaches the suite it started.
  assert.equal(env.TUMWATER_RUN, "4242-abcdef");
  // The runner owns every node process in the suite: the owner preload follows the inherited
  // NODE_OPTIONS (the harness's LaunchServices preload and the operator's own flags).
  assert.equal(env[OWNER_PID_ENV], "777");
  assert.match(env.NODE_OPTIONS ?? "", /^--max-old-space-size=4096 --import=file:\/\/\S+\/exit-with-owner\.js$/);
  // Everything else rides through, alongside what the suite adds for git.
  assert.equal(env.HOME, "/home/operator");
  assert.equal(env.PATH, "/no/such/dir");
  assert.equal(env.GIT_TEMPLATE_DIR, path.join(scratch, "git-templates"));
  assert.equal(env.PI_CODING_AGENT_DIR, path.join(scratch, "pi-agent"));
  assert.equal(env.GIT_CONFIG_KEY_0, "maintenance.auto");
  // main() hands in process.env itself, so the result is a copy.
  assert.equal(base.TUMWATER_PI_BIN, "/opt/pi-wrapper/pi");
  assert.equal(base[SUPERVISED_ENV], "1");
  assert.equal(base.TUMWATER_NOTES_PATH, "/state/notes/feature.md");
  assert.equal(base.TUMWATER_RUN, "4242-abcdef");
  assert.equal(base[DASHBOARD_CHILD_ENV], "4242");
});

/** Start a stand-in for main() over one hung test file: a process that spawns node --test the way
 * main() does (spawnSync under suiteEnv) and blocks in that call, with `env` as its own
 * environment. Resolves once the file's worker is running, with the stand-in and the pids of node
 * --test and that worker, each SIGKILLed after the test whatever happens. */
async function startHungSuite(t: TestContext, env: NodeJS.ProcessEnv): Promise<{ runner: ChildProcess; suite: number[] }> {
  const dir = tmpdir("hung-suite-");
  const pidsFile = path.join(dir, "pids");
  const hangFile = path.join(dir, "hang.test.mjs");
  // The worker records its parent's pid (node --test) and its own, then never settles.
  fs.writeFileSync(
    hangFile,
    [
      `import { test } from "node:test";`,
      `import fs from "node:fs";`,
      `test("hangs", () => {`,
      `  fs.writeFileSync(${JSON.stringify(pidsFile)}, process.ppid + " " + process.pid);`,
      `  return new Promise(() => setInterval(() => {}, 60_000));`,
      `});`,
    ].join("\n"),
  );
  const standIn = [
    `const { suiteEnv } = await import(${JSON.stringify(new URL("./test-runner.js", import.meta.url).href)});`,
    `const { spawnSync } = await import("node:child_process");`,
    `spawnSync(process.execPath, ["--test", ${JSON.stringify(hangFile)}], { stdio: "ignore", env: suiteEnv(${JSON.stringify(dir)}) });`,
  ].join("\n");
  const runner = spawn(process.execPath, ["--input-type=module", "-e", standIn], { stdio: "ignore", env });
  armVictimKill(t, runner);
  let suite: number[] = [];
  t.after(() => {
    for (const pid of suite) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // Already gone — the expected outcome.
      }
    }
  });
  const readPids = (): number[] => {
    try {
      return fs.readFileSync(pidsFile, "utf8").trim().split(" ").map(Number).filter((n) => n > 0);
    } catch {
      return [];
    }
  };
  await waitFor(() => (suite = readPids()).length === 2, "the hung test file to start under node --test", 20_000);
  return { runner, suite };
}

test("a runner killed with SIGTERM takes its node --test run down with it", async (t) => {
  // 2026-10-21: an agent stopped hung suites with `kill $PID`. That killed only the runner, and
  // node --test and its workers ran on at PPID 1 until the host could start no process at all.
  const { runner, suite } = await startHungSuite(t, exitWithOwnerEnv(runnerEnv()));
  assert.ok(suite.every(pidAlive), "node --test and its worker run while the runner lives");
  process.kill(runner.pid as number, "SIGTERM");
  await waitFor(() => !suite.some(pidAlive), "node --test and its worker to follow the killed runner out", 10_000);
});

test("a run's exit sweep reaches the node --test run of a suite started inside the run", async (t) => {
  const marker = makeRunMarker();
  const { suite } = await startHungSuite(t, exitWithOwnerEnv(runMarkerEnv(runnerEnv(), marker)));
  // The runner, node --test and its worker all carry the run's mark. While suiteEnv dropped the
  // mark, only the runner did, and the sweep left the suite running.
  const signaled = await sweepRunMarker(marker);
  assert.ok(signaled >= 3, `the sweep signals the runner, node --test and its worker (signaled ${signaled})`);
  await waitFor(() => !suite.some(pidAlive), "the swept suite to exit", 15_000);
});

/** suiteEnv's macOS xcrun probe runs through a synchronous spawnSync, so a wedged xcrun would
 * block the whole test run with no watchdog able to fire. This pins the bound: a fake xcrun
 * that never answers is abandoned at `timeoutMs` and the probe reports no real binary, leaving
 * PATH alone. Before the fix the call waited the fake out, so the elapsed-time assertion
 * failed. The fake sleeps 30s, so the assertion's 10s ceiling is a solid middle ground: a
 * genuinely bounded probe finishes in a few hundred milliseconds (SIGKILL may land late under
 * load, but never near 10s), while a regression that waits the fake out would take ~30s and
 * fail the bound. */
test(
  "a wedged xcrun cannot freeze the suite environment probe: the probe is bounded",
  { skip: xcrunProbeUnsupported },
  () => {
    withWedgedXcrun("suite-xcrun-", () => {
      const started = Date.now();
      const real = realGitFromXcrun(300);
      const elapsed = Date.now() - started;
      assert.equal(real, null, "an unanswered probe leaves PATH alone");
      assert.ok(elapsed < 10_000, `probe took ${elapsed}ms; it was not bounded`); // timing-bound-ok: boundedness contract — the 300 ms probe bound, widened after the load flake
    });
  },
);

/** The compiled entry point, as a developer's `npm test <filter>` spawns it. */
const runnerPath = fileURLToPath(new URL("./test-runner.js", import.meta.url));

/** The runner's env with the outer node --test's child marker removed: inheriting it would
 * make the nested node --test run think it is a test child and write nothing to stdout. Its
 * durations ledger is `ledger` (a fresh temp file by default), never the repository's shared
 * one, which the team's gates price their selections by while this suite runs. */
function runnerEnv(ledger = path.join(tmpdir("ledger-"), "durations.json")): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, [DURATIONS_ENV]: ledger };
  delete env.NODE_TEST_CONTEXT;
  return env;
}

/** Spawn dist/test/test-runner.js as a subprocess with the options every runner test needs
 * (string stdout/stderr, runnerEnv's NODE_TEST_CONTEXT strip and temp ledger) — the one home for
 * the spawn boilerplate, so a test states only the filter it exercises. */
function runRunner(args: string[], env: NodeJS.ProcessEnv = runnerEnv()): SpawnSyncReturns<string> {
  return spawnSync(process.execPath, [runnerPath, ...args], { encoding: "utf8", env });
}

// main() itself — the spawn, the filter announcement, the durations ledger, the exit code —
// only runs when dist/test/test-runner.js is the program, so these exercise it as a subprocess.
// json-object is the suite's cheapest file (fractions of a second), keeping the nested run
// well inside a run's budget.

test("the spawned runner runs exactly the filtered file and exits with its result", () => {
  const ledger = path.join(tmpdir("ledger-"), "durations.json");
  const r = runRunner(["json-object"], runnerEnv(ledger));
  assert.equal(r.status, 0, `stderr: ${r.stderr}`);
  // The one-line announcement only appears on the filtered path (the unfiltered suite's
  // output stays byte-identical for the harness's build gate).
  assert.match(r.stdout ?? "", /^running 1 test file\(s\): json-object\.test\.ts$/m);
  // The nested node --test run really executed the file, and its summary came through.
  assert.match(r.stdout ?? "", /^ℹ\s+fail 0$/m);
  assert.match(r.stdout ?? "", /^ℹ\s+pass \d+$/m);
  // The run folded the file's fresh duration into the ledger, so later runs order and price
  // this file by its real cost.
  const durations = readJson<Record<string, number>>(ledger);
  assert.ok(
    typeof durations["json-object.test.js"] === "number" && durations["json-object.test.js"] >= 0,
    `expected a json-object.test.js duration, got ${JSON.stringify(durations)}`,
  );
});

test("the spawned runner runs only the tests a #name filter matches, and fails a pattern that matches nothing", () => {
  // json-object.test.ts's first test, matched by a substring of its name.
  const hit = runRunner(["json-object#plain object"]);
  assert.equal(hit.status, 0, `stderr: ${hit.stderr}`);
  assert.match(hit.stdout ?? '', /^running 1 test file\(s\) \(tests matching plain object\): json-object\.test\.ts$/m);
  assert.match(hit.stdout ?? '', /^✔ a plain object is a JSON object/m);

  // A pattern that matches nothing exits 0 at node --test's level — node sees a green run of
  // file wrappers — so the runner's own guard must fail it, or a typo'd filter would read as
  // a green suite that verified nothing.
  const miss = runRunner(["json-object#nosuchname"]);
  assert.equal(miss.status, 1);
  assert.match(miss.stderr ?? "", /^tumwater: no test name matches "nosuchname"/m);
  // The pattern and the syntax error surface like the file filters' do.
  const bare = runRunner(["json-object#"]);
  assert.equal(bare.status, 1);
  assert.match(bare.stderr ?? "", /must be followed by the test name to run/);
});

test("the spawned runner under --coverage ends with node's coverage table and leaves the durations ledger alone", () => {
  const ledger = path.join(tmpdir("ledger-"), "durations.json");
  const before = '{"json-object.test.js": 1}';
  fs.writeFileSync(ledger, before);
  const r = runRunner(["--coverage", "json-object"], runnerEnv(ledger));
  assert.equal(r.status, 0, `stderr: ${r.stderr}`);
  // The filter composed: exactly the one file ran, and node's table followed the spec output.
  assert.match(r.stdout ?? "", /^running 1 test file\(s\): json-object\.test\.ts$/m);
  // The table rides the spec reporter (ℹ-prefixed) and keeps to source: the `**/test/**`
  // exclude (node >= 22.5) keeps the test files out of it.
  assert.match(r.stdout ?? "", /^ℹ file +\| line %/m);
  assert.match(r.stdout ?? "", /^ℹ all files/m);
  assert.doesNotMatch(r.stdout ?? "", /^ℹ test\//m);
  // Coverage skips the ledger: instrumentation slows every file, and recording the skewed
  // times would skew later runs' ordering.
  assert.equal(fs.readFileSync(ledger, "utf8"), before);
});

test("coverageRowsFromDumps merges the raw V8 dumps with any-process semantics and names never-loaded files", () => {
  // A synthetic dist tree and two synthetic dumps. Dump A ran everything but the `ran = used()`
  // statement's block and the `if` block; dump B ran exactly those two blocks. Node's own
  // merge flips depending on which of these reports it combines (BUGS.md 2026-09-30); the
  // any-process merge must count both blocks covered, from either dump alone. The first line
  // keeps `used`'s range off offset 0, where it would be indistinguishable from the module root.
  const lines = ["let ran = 0;", "function used() { return 1; }", "function unused() { return 2; }", "ran = used();", "if (ran) { used(); }"];
  const src = lines.join("\n") + "\n";
  const lineStart = (i: number): number => lines.slice(0, i).reduce((n, l) => n + l.length + 1, 0);
  const usedStart = lineStart(1), usedEnd = usedStart + lines[1]!.length;
  const unusedStart = lineStart(2), unusedEnd = unusedStart + lines[2]!.length;
  const stmtStart = lineStart(3), stmtEnd = stmtStart + lines[3]!.length;
  const ifStart = src.indexOf("{ used(); }"), ifEnd = ifStart + "{ used(); }".length;
  const dist = tmpdir("cov-table-");
  fs.mkdirSync(path.join(dist, "src"), { recursive: true });
  fs.writeFileSync(path.join(dist, "src", "tiny.js"), src);
  fs.writeFileSync(path.join(dist, "src", "ghost.js"), "never loaded();\nalso never();\n");
  const url = "file://" + fs.realpathSync(path.join(dist, "src", "tiny.js"));
  const dump = (blockCounts: [number, number]): string =>
    JSON.stringify({
      result: [
        {
          url,
          functions: [
            { functionName: "", isBlockCoverage: true, ranges: [{ startOffset: 0, endOffset: src.length, count: 1 }] },
            { functionName: "used", isBlockCoverage: true, ranges: [{ startOffset: usedStart, endOffset: usedEnd, count: 2 }] },
            { functionName: "unused", isBlockCoverage: true, ranges: [{ startOffset: unusedStart, endOffset: unusedEnd, count: 0 }] },
            { functionName: "stmt", isBlockCoverage: true, ranges: [{ startOffset: 0, endOffset: src.length, count: 1 }, { startOffset: stmtStart, endOffset: stmtEnd, count: blockCounts[0]! }] },
            { functionName: "if", isBlockCoverage: true, ranges: [{ startOffset: 0, endOffset: src.length, count: 1 }, { startOffset: ifStart, endOffset: ifEnd, count: blockCounts[1]! }] },
          ],
        },
      ],
    });
  const dumpDir = tmpdir("cov-dumps-");
  fs.writeFileSync(path.join(dumpDir, "coverage-a.json"), dump([0, 0]));
  fs.writeFileSync(path.join(dumpDir, "coverage-b.json"), dump([1, 1]));

  const rows = coverageRowsFromDumps(dumpDir, dist);
  assert.deepEqual(rows.map((r) => r.file), ["src/ghost.js", "src/tiny.js"]);
  const ghost = rows[0]!, tiny = rows[1]!;
  // Lines: the first two, the if line (module range), and — only because dump B ran it — the
  // `ran = used()` line; `unused`'s body never ran in any process. Branches: the five block
  // ranges, all covered but `unused`'s. Functions: `used` and `unused`, the module roots
  // (offset 0) excluded.
  assert.deepEqual(tiny.lines, { covered: 4, total: 5 });
  assert.deepEqual(tiny.branches, { covered: 4, total: 5 });
  assert.deepEqual(tiny.functions, { covered: 1, total: 2 });
  // A module no process loaded stays in the table at zero — an untested module must not vanish.
  assert.deepEqual(ghost.lines, { covered: 0, total: 2 });
  assert.deepEqual(ghost.branches, { covered: 0, total: 0 });

  const text = formatCoverageTable(rows);
  assert.match(text, /^deterministic coverage \(any-process merge/m);
  // Most uncovered lines first, so "the file with the most uncovered lines" is the first row.
  assert.ok(text.indexOf("src/ghost.js") < text.indexOf("src/tiny.js"));
  assert.match(text, /all files +lines 4\/7 57\.14%/);
});

test("coverageRowsFromDumps keeps blank lines from scrambling which lines a process's merge credits", () => {
  // The line queries are filtered down to non-blank lines, and makeLookup returns its results
  // indexed by each query's recorded line index — not by position in that filtered list. A
  // positional reading made every code line after a blank line inherit another line's verdict
  // and dropped the lines numbered past the query count (BUGS.md 2026-09-30): this file, which
  // one process ran end to end (the module root range spans it all with count 1), read 3/4.
  const lines = ["// header comment", "let a = 1;", "", "let b = 2;", "", "let c = 3;"];
  const src = lines.join("\n") + "\n";
  const dist = tmpdir("cov-blank-");
  fs.mkdirSync(path.join(dist, "src"), { recursive: true });
  fs.writeFileSync(path.join(dist, "src", "blanks.js"), src);
  const url = "file://" + fs.realpathSync(path.join(dist, "src", "blanks.js"));
  const dumpDir = tmpdir("cov-blank-dumps-");
  fs.writeFileSync(
    path.join(dumpDir, "coverage.json"),
    JSON.stringify({
      result: [
        {
          url,
          functions: [
            { functionName: "", isBlockCoverage: true, ranges: [{ startOffset: 0, endOffset: src.length, count: 1 }] },
          ],
        },
      ],
    }),
  );

  const rows = coverageRowsFromDumps(dumpDir, dist);
  // Every non-blank line is covered — the blank separators must not cost a line or move one's
  // verdict onto a neighbor. (Comment lines count as lines under this table's trim-extent
  // semantics, matching coverage.cjs; only blank lines drop out of the query list.)
  assert.deepEqual(rows, [{ file: "src/blanks.js", lines: { covered: 4, total: 4 }, branches: { covered: 1, total: 1 }, functions: { covered: 0, total: 0 } }]);
});

test("coverageRowsFromDumps distrusts node:test's phantom zero-count function roots", () => {
  // node:test's V8 dumps record some functions their own tests demonstrably ran as phantom fn
  // roots — isBlockCoverage: false, count: 0 — while sibling roots in the same dump carry real
  // counts (BUGS.md 2026-10-01, src/redeploy/self-reload.js). Taking that zero at face value left
  // lines and functions the tests executed marked uncovered, byte-identically across runs.
  // When the module ran in the dump's process (some fn root has count > 0), such a root must
  // not shadow its enclosing range's real count.
  const lines = ["let r = 0;", "function phantom() { return 1; }", "function real() { return 2; }", "r = real();"];
  const src = lines.join("\n") + "\n";
  const lineStart = (i: number): number => lines.slice(0, i).reduce((n, l) => n + l.length + 1, 0);
  const phantomStart = lineStart(1), phantomEnd = phantomStart + lines[1]!.length;
  const realStart = lineStart(2), realEnd = realStart + lines[2]!.length;
  const dist = tmpdir("cov-phantom-");
  fs.mkdirSync(path.join(dist, "src"), { recursive: true });
  fs.writeFileSync(path.join(dist, "src", "phantom.js"), src);
  const url = "file://" + fs.realpathSync(path.join(dist, "src", "phantom.js"));
  const dumpDir = tmpdir("cov-phantom-dumps-");
  fs.writeFileSync(
    path.join(dumpDir, "coverage.json"),
    JSON.stringify({
      result: [
        {
          url,
          functions: [
            { functionName: "", isBlockCoverage: true, ranges: [{ startOffset: 0, endOffset: src.length, count: 1 }] },
            { functionName: "phantom", isBlockCoverage: false, ranges: [{ startOffset: phantomStart, endOffset: phantomEnd, count: 0 }] },
            { functionName: "real", isBlockCoverage: true, ranges: [{ startOffset: realStart, endOffset: realEnd, count: 2 }] },
          ],
        },
      ],
    }),
  );

  const rows = coverageRowsFromDumps(dumpDir, dist);
  // The phantom root's zero must not shadow the module root's count 1: every line covered, and
  // both named functions covered (the offset-0 module root stays excluded from the fn count).
  assert.deepEqual(rows, [
    { file: "src/phantom.js", lines: { covered: 4, total: 4 }, branches: { covered: 2, total: 2 }, functions: { covered: 2, total: 2 } },
  ]);
});

test("under --coverage the runner prints the deterministic table, and a caller's NODE_V8_COVERAGE passes through untouched", () => {
  // A caller's NODE_V8_COVERAGE reaches node untouched — the dumps land in the caller's dir and
  // the runner prints no table of its own: docs/code-metrics/run.sh sets the variable around
  // `npm run test:coverage` and maps those same dumps with coverage.cjs after the run, so the
  // runner must neither redirect nor consume them. Node re-propagates the variable into child
  // envs that lack it, so an explicitly set value is the one way a caller's choice sticks —
  // and this assertion holds under an outer `test:coverage` run too, where every nested runner
  // pass-through is exactly what keeps the whole tree's dumps in the outer run's dir.
  const dir = tmpdir("cov-callers-");
  const r2 = spawnSync(process.execPath, [runnerPath, "--coverage", "json-object"], {
    encoding: "utf8",
    env: { ...runnerEnv(), NODE_V8_COVERAGE: dir },
  });
  assert.equal(r2.status, 0, `stderr: ${r2.stderr}`);
  assert.doesNotMatch(r2.stdout ?? "", /deterministic coverage/);
  assert.ok(
    fs.readdirSync(dir).some((f) => f.endsWith(".json")),
    "expected raw V8 dumps in the caller's NODE_V8_COVERAGE dir",
  );
  fs.rmSync(dir, { recursive: true, force: true });

  // Owned dumps: the deterministic table follows node's own. Only exercisable when no ancestor
  // brought the variable — node re-propagates NODE_V8_COVERAGE into child envs that lack it, so
  // under an outer `test:coverage` run every nested runner passes through (asserted above), and
  // the owned path is the outer run's own.
  if (process.env.NODE_V8_COVERAGE === undefined) {
    const r = runRunner(["--coverage", "json-object"]);
    assert.equal(r.status, 0, `stderr: ${r.stderr}`);
    assert.match(r.stdout ?? "", /^deterministic coverage \(any-process merge/m);
    assert.match(r.stdout ?? "", /^ +\d+ +all files +lines \d+\/\d+/m);
  }
});

test("the spawned runner exits 1 and reports a no-match filter with the available-names error", () => {
  const r = runRunner(["nosuchfilter"]);
  assert.equal(r.status, 1);
  assert.match(r.stderr ?? "", /^tumwater: no test file matches "nosuchfilter" — available:/m);
  // The real tree is past the listing cap, so the spawned runner takes the count branch.
  assert.match(r.stderr ?? "", /available: \d+ test files — a filter is a plain substring of a file's name/m);
});

test("splitRepeatArgv lifts --repeat=<n> off a filtered argv and rejects bad counts or a missing filter", () => {
  assert.deepEqual(splitRepeatArgv(["--repeat=3", "supervisor#grandchild"]), {
    rest: ["supervisor#grandchild"],
    repeat: 3,
  });
  assert.deepEqual(splitRepeatArgv(["runner"]), { rest: ["runner"] });
  assert.match(splitRepeatArgv(["--repeat", "runner"]).error ?? "", /whole number/);
  assert.match(splitRepeatArgv(["--repeat=0", "runner"]).error ?? "", /whole number/);
  assert.match(splitRepeatArgv(["--repeat=51", "runner"]).error ?? "", /whole number/);
  assert.equal(splitRepeatArgv(["--repeat=50", "runner"]).repeat, 50);
  assert.match(splitRepeatArgv(["--repeat=3"]).error ?? "", /at least one file/);
});

test("the spawned runner refuses a budget outside an --affected run", () => {
  const r = runRunner(["--budget=30", "json-object"]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /--budget applies to an --affected run only/);
});

test("repeatRuns invokes the runner n times on success and stops at the first failure", () => {
  const calls: number[] = [];
  assert.deepEqual(repeatRuns(4, (i) => (calls.push(i), 0)), { status: 0, runs: 4 });
  assert.deepEqual(calls, [1, 2, 3, 4]);
  const seen: number[] = [];
  assert.deepEqual(repeatRuns(5, (i) => (seen.push(i), i === 3 ? 1 : 0)), { status: 1, runs: 3, failedAt: 3 });
  assert.deepEqual(seen, [1, 2, 3]);
});

test("the spawned runner's --repeat really runs the filtered test again", () => {
  // Each run once rebuilt the suite env in the shared scratch dir, whose git-templates mkdir
  // threw EEXIST on run 2: --repeat ran once and crashed instead of repeating (2026-11-01).
  const r = runRunner(["--repeat=2", "json-object#plain object"]);
  assert.equal(r.status, 0, `stderr: ${r.stderr}`);
  assert.match(r.stdout, /^repeat: 2 of 2 runs passed$/m);
});

test("suiteEnv installs the fake npm first on PATH and records the real npm it replaced", () => {
  // The fake npm is the shim suiteEnv installs: a registered manifest's `run <name>` reaches the
  // shim instead of npm -- the point of this whole part of the plan. The recorded real npm is
  // the PATH-resolved binary before the prepend, so a test that writes its own manifest keeps
  // real-npm behaviour.
  const scratch = tmpdir("suite-env-npm-");
  const binDir = tmpdir("bin-");
  const realBin = path.join(binDir, "npm");
  fs.writeFileSync(realBin, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const base: NodeJS.ProcessEnv = {
    // No git on PATH: the macOS workaround leaves PATH alone.
    PATH: binDir,
    HOME: "/home/operator",
  };
  const env = suiteEnv(scratch, base, 777);
  const fakeDir = path.join(scratch, "fake-npm");
  const first = (env.PATH ?? "").split(path.delimiter)[0]!;
  const realNpm = env.TUMWATER_TEST_REAL_NPM;
  assert.equal(first, fakeDir, "the fake npm dir is first on PATH");
  assert.ok(fs.existsSync(path.join(first, "npm")), "the fake npm shim is installed");
  assert.equal(env.TUMWATER_TEST_NPM_REGISTRY, path.join(scratch, "npm-registry"));
  assert.ok(fs.existsSync(env.TUMWATER_TEST_NPM_REGISTRY), "the registry dir is created");
  assert.ok(realNpm, "the real npm is recorded");
  assert.notEqual(realNpm, first, "the recorded real npm is not the fake");
  assert.equal(realNpm, realBin, "the recorded real npm is the PATH-resolved one");
});
