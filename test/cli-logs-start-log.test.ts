import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { cmdLogs } from "../src/cli/cli-log-commands.js";
import { startLogPath } from "../src/paths.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { ensureParentDir } from "../src/files/files.js";
import { expectFailAsync, expectOkAsync, captureStdout } from "./helpers/exit-capture.js";
import { sleep } from "./helpers/wait.js";

// The `--start-log` view of cmdLogs: the detached team's raw start log, printed verbatim,
// filtered by --grep, followed with -f. Driven in-process like the other cmdLogs views (the
// view only reads files), with the follow's parent-death watch driven by the fake ppid seam
// (the same harness cli-log-commands.test.ts uses for `logs -f`).

/** A repo whose start log holds the given lines (each with its trailing newline). */
function repoWithStartLog(lines: string[]): string {
  const repo = makeRepo();
  const file = startLogPath(repo);
  ensureParentDir(file);
  fs.writeFileSync(file, lines.map((l) => `${l}\n`).join(""));
  return repo;
}

test("logs --start-log prints the start log's lines verbatim", async () => {
  const repo = repoWithStartLog([
    "",
    "--- 2026-12-06T09:00:00.000Z tumwater start --detach (launcher pid 4242) ---",
    "team online",
    "  indented, with a Deploy line",
  ]);
  const { stdout } = await expectOkAsync(() => cmdLogs(repo, ["--start-log"]));
  // The file's own content — its blank line, its header line, its indentation — with no
  // event shaping added.
  assert.equal(stdout, fs.readFileSync(startLogPath(repo), "utf8"));
});

test("logs --start-log --grep keeps matching lines case-insensitively, in file order", async () => {
  const repo = repoWithStartLog([
    "header line",
    "deploying generation 3",
    "quiet line",
    "DEPLOY token refreshed",
    "still quiet",
  ]);
  const { stdout } = await expectOkAsync(() => cmdLogs(repo, ["--start-log", "--grep", "deploy"]));
  assert.equal(stdout, "deploying generation 3\nDEPLOY token refreshed\n");
});

test("logs --start-log with no start log says so and exits 0", async () => {
  const repo = makeRepo();
  const { stdout } = await expectOkAsync(() => cmdLogs(repo, ["--start-log"]));
  assert.equal(stdout, "no start log — the team has not been started with --detach in this checkout\n");
});

test("logs --start-log refuses a rival logs flag, naming both", async () => {
  const repo = repoWithStartLog(["a line"]);
  const stderr = await expectFailAsync(() => cmdLogs(repo, ["--start-log", "--role", "feature"]));
  assert.match(stderr, /logs --start-log cannot be combined with --role \(the --start-log view is the detached team's raw start log, not the event log\)/);
  // The rest of the rival list fails through the same sentence.
  for (const extra of [["--result", "merged"], ["--type", "run_end"], ["-n", "5"], ["--since", "1h"], ["--until", "10m"], ["--count"], ["--notable"], ["--json"], ["--prompt"], ["--transcript", "feature"]]) {
    const also = await expectFailAsync(() => cmdLogs(repo, ["--start-log", ...extra]));
    assert.match(also, /logs --start-log cannot be combined with/, `${extra[0]} refuses beside --start-log`);
  }
});

test("logs --start-log -f follows appended lines and ends with its parent", async () => {
  const repo = repoWithStartLog(["booted"]);
  const file = startLogPath(repo);
  const cap = captureStdout();
  let parent = 4242;
  let done = false;
  try {
    void cmdLogs(repo, ["--start-log", "-f"], { ppid: () => parent, intervalMs: 10 }).then(() => (done = true));
    // The file's own lines print first; then a line appended after the view started.
    const until = async (cond: () => boolean) => {
      for (let i = 0; i < 500 && !cond(); i++) await sleep(10);
      assert.ok(cond(), "condition met within 5s");
    };
    await until(() => cap.out().includes("booted\n"));
    fs.appendFileSync(file, "appended line\n");
    await until(() => cap.out().includes("appended line\n"));
    assert.equal(done, false, "still following while the parent is alive");
    parent = 1;
    await until(() => done);
    // Assert the view's own contract — the file's lines never print after the follow
    // ended — not exact equality of the whole capture: node --test reports over stdout,
    // and the runner's own frames can land in the window (the exit-capture hazard).
    fs.appendFileSync(file, "after the end\n");
    await sleep(700);
    assert.ok(!cap.out().includes("after the end"), "the file's lines never print after the follow ended");
  } finally {
    // A red assert must not leave the follow's poll alive: the watch's timer keeps the
    // event loop — and so node --test — alive until the suite's ceiling kills the run.
    // parent = 1 ends the watch on its next poll; the bounded wait lets it resolve
    // before the capture is restored, so no late view line escapes to the real stdout.
    parent = 1;
    for (let i = 0; i < 100 && !done; i++) await sleep(10);
    cap.restore();
  }
});

test("logs --start-log -f with no start log begins anyway and prints once the file appears", async () => {
  const repo = makeRepo();
  const file = startLogPath(repo);
  const cap = captureStdout();
  let parent = 4242;
  let done = false;
  try {
    void cmdLogs(repo, ["--start-log", "-f"], { ppid: () => parent, intervalMs: 10 }).then(() => (done = true));
    await sleep(50);
    // The contract is the note's ABSENCE, not an empty capture: node --test's own serialized
    // report traffic can flush into this window (the exit-capture.ts hazard), and the note's
    // whole sentence is the pin — a short fragment would also match this test's own name inside
    // that traffic.
    assert.ok(
      !cap.out().includes("no start log — the team has not been started with --detach in this checkout"),
      "the missing-note never prints under -f — the view just waits",
    );
    ensureParentDir(file);
    fs.writeFileSync(file, "late boot line\n");
    const until = async (cond: () => boolean) => {
      for (let i = 0; i < 500 && !cond(); i++) await sleep(10);
      assert.ok(cond(), "condition met within 5s");
    };
    await until(() => cap.out().includes("late boot line\n"));
    parent = 1;
    await until(() => done);
  } finally {
    parent = 1; // Same failure-path cleanup as the tests above: end the follow on a red assert.
    for (let i = 0; i < 100 && !done; i++) await sleep(10);
    cap.restore();
  }
});

test("logs --start-log -f holds back a torn trailing line and prints it once, whole", async () => {
  const repo = makeRepo();
  const file = startLogPath(repo);
  ensureParentDir(file);
  fs.writeFileSync(file, "booted\nhalf a li");
  const cap = captureStdout();
  let parent = 4242;
  let done = false;
  try {
    void cmdLogs(repo, ["--start-log", "-f"], { ppid: () => parent, intervalMs: 10 }).then(() => (done = true));
    const until = async (cond: () => boolean) => {
      for (let i = 0; i < 500 && !cond(); i++) await sleep(10);
      assert.ok(cond(), "condition met within 5s");
    };
    await until(() => cap.out().includes("booted\n"));
    fs.appendFileSync(file, "ne\n");
    await until(() => cap.out().includes("half a line\n"));
    assert.ok(!cap.out().includes("half a li\n"), "the torn fragment never prints on its own");
    assert.equal(cap.out().split("half a line\n").length, 2, "the completed line prints exactly once");
    parent = 1;
    await until(() => done);
  } finally {
    parent = 1; // Same failure-path cleanup as the tests above: end the follow on a red assert.
    for (let i = 0; i < 100 && !done; i++) await sleep(10);
    cap.restore();
  }
});

test("logs --start-log -f follow resolves once its fake parent dies, even after a red assert", async () => {
  // Regression for the suite hang (user-reported 2026-12-07): a red assert inside a follow
  // test left the follow's poll alive and the test process never exited. The follow tests'
  // finally blocks now end the follow; this pins the guarantee that cleanup relies on: the
  // in-flight follow resolves on its own once the fake parent is gone, so the cleanup cannot
  // itself hang. Without the watch honoring a live ppid change, done stays false below.
  const repo = repoWithStartLog(["booted"]);
  const cap = captureStdout();
  let parent = 4242;
  let done = false;
  try {
    void cmdLogs(repo, ["--start-log", "-f"], { ppid: () => parent, intervalMs: 10 }).then(() => (done = true));
    assert.throws(() => {
      throw new Error("a red mid-test assertion");
    }, /a red mid-test assertion/);
  } finally {
    parent = 1;
    for (let i = 0; i < 100 && !done; i++) await sleep(10);
    cap.restore();
  }
  assert.ok(done, "the in-flight follow resolved once the fake parent died");
});
