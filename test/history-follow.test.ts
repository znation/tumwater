import test from "node:test";
import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import fs from "node:fs";
import { cmdHistory } from "../src/history/history.js";
import { eventsLogPath } from "../src/paths.js";
import { ensureParentDir } from "../src/files/files.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { captureStdout, expectFailAsync } from "./helpers/exit-capture.js";
import { sleep } from "./helpers/wait.js";

// `history -f` runs in-process on the mock clock, the shape the family's follow tests share
// (see test/fixtures/follow-fixtures.ts): the log poll and the parent-death poll are
// `t.mock.timers` entries, never wall-clock budgets the suite's concurrent load can starve,
// and the settle check ("nothing printed after the follow ended") has no real-time gap for a
// late-flushed node --test stdout frame to land in — the hazard that flaked
// cli-salvage-follow.test.ts on 2026-12-07. The `--summary -f` follow takes the same seams
// through cmdHistory's FollowViewSeams parameter (the tty seam selects the frame shape).

const at = (n: number) => Date.UTC(2026, 0, 1, 0, 0, n);
const line = (o: object) => JSON.stringify(o) + "\n";
const start = (source: string, run: number, n: number, model = "acme/m1") =>
  line({ ts: at(n), source, type: "run_start", run, model });
const end = (source: string, run: number, n: number, result: string) =>
  line({ ts: at(n), source, type: "run_end", run, result, summary: `${source} ${run} done` });

/** Drive `history -f` until the fake parent is gone and the follow resolved, then return the
 * captured output. The log poll and the death watch are mock-clock intervals: the appended
 * lines are delivered by a `step`, and the settle check appends one more run after the follow
 * ended and advances the clock far — nothing may print, with no real-time gap for a foreign
 * frame to slip into. */
async function follow(t: TestContext, args: string[], seed: string, appended: string[]): Promise<string> {
  const repo = makeRepo();
  const file = eventsLogPath(repo);
  ensureParentDir(file);
  fs.writeFileSync(file, seed);
  const cap = captureStdout();
  const parent = { value: 4242 };
  let done = false;
  let failure: unknown = null;
  t.mock.timers.enable({ apis: ["setInterval"] });
  const promise = cmdHistory(repo, args, { ppid: () => parent.value, intervalMs: 10 }).then(
    () => (done = true),
    (err: unknown) => {
      failure = err;
      done = true;
    },
  );
  try {
    // Wait in real time for the first frame (it renders from microtasks, before the mock
    // intervals exist): a generous bound that depends only on the render, not the cadence.
    let out = cap.out();
    for (let i = 0; i < 3000 && out === "" && !done; i++) {
      await sleep(10);
      out = cap.out();
    }
    assert.notEqual(out, "", "the first frame printed");
    for (const a of appended) fs.appendFileSync(file, a);
    // The log poll runs at followFile's own default cadence (the seams' intervalMs drives only
    // the parent-death watch), so one poll period must elapse for the appended lines to land.
    t.mock.timers.tick(500); // retired-name-ok: node:test mock clock
    parent.value = 1;
    t.mock.timers.tick(10); // retired-name-ok: node:test mock clock
    await promise;
    assert.ok(done, "follow resolves once the parent is gone");
    if (failure !== null) throw failure;
    // A run appended after the follow ended must never print: the poll was cleared on resolve,
    // so advancing the mock clock far cannot change the capture.
    const settled = cap.out();
    fs.appendFileSync(file, start("clean", 90, 90) + end("clean", 90, 91, "changed"));
    t.mock.timers.tick(60_000); // retired-name-ok: node:test mock clock
    assert.equal(cap.out(), settled, "nothing printed after the follow ended");
    return settled;
  } finally {
    parent.value = 1;
    t.mock.timers.tick(10); // retired-name-ok: node:test mock clock
    try {
      await promise;
    } catch {
      // The follow failed; whatever it printed is already captured. Nothing to rethrow here.
    }
    t.mock.timers.reset();
    cap.restore();
  }
}

// The piped summary follow's frames: followView separates them with a blank line when stdout
// is not a TTY (the test process is not a TTY, so the piped shape is the one that prints).
// Each summary frame is one table, so splitting on the blank line recovers the frames.
const framesOf = (out: string): string[] => out.split("\n\n").filter((f) => f !== "");

async function followSummary(t: TestContext, args: string[], seed: string, appended: string[]): Promise<string[]> {
  const out = await follow(t, args, seed, appended);
  return framesOf(out);
}

const seed = start("clean", 1, 1) + end("clean", 1, 2, "no_change") + start("feature", 2, 3) + end("feature", 2, 4, "changed");

test("history -f prints seed rows oldest first, then each run as it ends, once", async (t) => {
  const out = await follow(t, ["-f"], seed, [start("clean", 3, 5, "acme/m2"), end("clean", 3, 6, "changed")]);
  const lines = out.trim().split("\n");
  assert.equal(lines.length, 3);
  assert.match(lines[0]!, /clean\s+#1/);
  assert.match(lines[1]!, /feature\s+#2/);
  assert.match(lines[2]!, /clean\s+#3.*acme\/m2/);
  assert.match(lines[2]!, /merged/);
});

test("history -f applies --role and --result to followed rows", async (t) => {
  const more = [
    start("feature", 5, 5), end("feature", 5, 6, "changed"),
    start("clean", 6, 7), end("clean", 6, 8, "no_change"),
    start("clean", 7, 9), end("clean", 7, 10, "changed"),
  ];
  const byRole = await follow(t, ["--role", "clean", "-f"], seed, more);
  assert.doesNotMatch(byRole, /feature/);
  assert.match(byRole, /#7/);
  const byResult = await follow(t, ["--result", "merged", "-f"], seed, more);
  assert.doesNotMatch(byResult, /#6/);
  assert.match(byResult, /#7/);
});

// The live follow's event buffer is capped at HISTORY_FOLLOW_BUFFER_EVENTS (2000) by trimToLast
// after every appended event. Seed past the cap so the drain is actually running during the
// follow, then end one more run: that row is looked up as the newest `run_end` in the capped
// buffer, so a drain that dropped from the back (or stopped being called) loses it. The seed
// read stays bounded at HISTORY_DEFAULT_RUNS (20) rows, so the filler's older runs never print.
test("history -f reports the last-ended run's row when the follow buffer overflows its cap", async (t) => {
  const fillerRuns = 1001; // 2 events per run: 2002 seed events, past the 2000-event cap
  const filler = Array.from(
    { length: fillerRuns },
    (_, i) => start("clean", i + 1, (i + 1) * 2 - 1) + end("clean", i + 1, (i + 1) * 2, "changed"),
  ).join("");
  const appended = fillerRuns + 1;
  const out = await follow(
    t,
    ["-f"],
    filler,
    [start("feature", appended, appended * 2 - 1), end("feature", appended, appended * 2, "changed")],
  );
  const lines = out.trim().split("\n");
  const last = lines[lines.length - 1]!;
  assert.match(last, new RegExp(`feature\\s+#${appended}`), "the last-ended run's row prints");
  assert.match(last, /merged/);
  // 20 seed rows (the newest 20 completed runs, oldest first: runs 982..1001) plus the followed
  // row — the cap kept the buffer reading the tail and the seed read stayed bounded.
  assert.equal(lines.length, 21);
  assert.match(lines[0]!, /clean\s+#982/);
  assert.match(lines[19]!, /clean\s+#1001/);
});

test("history -f fails with its rival shapes", async () => {
  const repo = makeRepo();
  const err = await expectFailAsync(() => cmdHistory(repo, ["-f", "--since", "1h"]));
  assert.match(err, /--since.*-f|-f.*--since/);
});

// The test runner's own stream can interleave with captured stdout, even mid-line, so pull
// each row out by its first and last keys.
const jsonRows = (out: string) => (out.match(/\{"ts":\d+,.*?"detail":"[^"]*"\}/g) ?? []).map((l) => JSON.parse(l));

test("history -f --json streams one JSON row per line, seed oldest first", async (t) => {
  const out = await follow(t, ["-f", "--json"], seed, [start("clean", 3, 5, "acme/m2"), end("clean", 3, 6, "changed")]);
  const rows = jsonRows(out);
  assert.deepEqual(rows.map((r) => `${r.role}#${r.run}`), ["clean#1", "feature#2", "clean#3"]);
  assert.equal(rows[2].model, "acme/m2");
  assert.equal(typeof rows[2].ts, "number");
});

test("history -f --json applies --result to followed rows", async (t) => {
  const more = [
    start("clean", 6, 7), end("clean", 6, 8, "no_change"),
    start("clean", 7, 9), end("clean", 7, 10, "changed"),
  ];
  const out = await follow(t, ["--result", "merged", "-f", "--json"], seed, more);
  const runs = jsonRows(out).map((r) => r.run);
  assert.ok(runs.includes(7));
  assert.ok(!runs.includes(6));
});

test("history --summary -f repaints the tally as a run ends", async (t) => {
  const frames = await followSummary(t, ["--summary", "-f"], seed, [start("clean", 3, 5), end("clean", 3, 6, "no_change")]);
  // The seed's first frame: clean 1 run / 1 none, feature 1 run / 1 change, total 2 runs.
  assert.ok(frames.some((f) => /(^|\n)clean\s+1\s+0\s+1/.test(f) && /(^|\n)total\s+2\s+1\s+1/.test(f)), "seed frame");
  // The appended clean run ends no_change: the next frame moves clean to 2 runs / 2 none and
  // the total to 3 runs / 2 none — the same rows a fresh `history --summary` would print.
  assert.ok(
    frames.some((f) => /(^|\n)clean\s+2\s+0\s+2/.test(f) && /(^|\n)total\s+3\s+1\s+2/.test(f)),
    "repainted frame",
  );
});

test("history --summary --by model -f repaints the per-model table", async (t) => {
  const frames = await followSummary(
    t,
    ["--summary", "--by", "model", "-f"],
    seed,
    [start("clean", 3, 5, "acme/m2"), end("clean", 3, 6, "changed")],
  );
  assert.ok(
    frames.some((f) => /(^|\n)acme\/m1\s+2/.test(f) && /(^|\n)total\s+2/.test(f)),
    "seed frame",
  );
  // The appended run started on acme/m2: the next frame names the new model's line and moves
  // the total to 3 runs.
  assert.ok(
    frames.some((f) => /(^|\n)acme\/m2\s+1/.test(f) && /(^|\n)total\s+3\s+2/.test(f)),
    "repainted frame",
  );
});

test("history --summary -f keeps --result and --role out of the tally", async (t) => {
  const more = [
    start("clean", 6, 7), end("clean", 6, 8, "no_change"),
    start("feature", 5, 9), end("feature", 5, 10, "changed"),
  ];
  // --result none: the appended changed run (feature) must never enter the tally. The
  // seed's feature change is excluded too, so the tally opens at clean's 1 no_change run,
  // grows by one when the appended clean no_change run lands, and never reaches the
  // feature run's third.
  const byResult = await followSummary(t, ["--result", "none", "--summary", "-f"], seed, more);
  assert.ok(byResult.some((f) => /(^|\n)total\s+1\s+0\s+1/.test(f)), "seed frame");
  assert.ok(byResult.some((f) => /(^|\n)total\s+2\s+0\s+2/.test(f)), "appended no_change run joins");
  assert.ok(!byResult.some((f) => /(^|\n)total\s+3/.test(f)), "no changed run joins");
  // --role clean: the seed's feature run is out of scope, so the tally holds at clean's
  // 1 row until the appended clean run joins; the appended feature run never appears.
  const byRole = await followSummary(t, ["--role", "clean", "--summary", "-f"], seed, more);
  assert.ok(byRole.some((f) => /(^|\n)total\s+1/.test(f)), "seed frame");
  assert.ok(byRole.some((f) => /(^|\n)total\s+2/.test(f)), "appended clean run joins");
  assert.ok(!byRole.some((f) => /(^|\n)total\s+3/.test(f)), "no out-of-scope run joins");
});

test("history --summary -f's first frame is the empty-state prose, then the table", async (t) => {
  const frames = await followSummary(t, ["--summary", "-f"], "", [start("clean", 1, 1), end("clean", 1, 2, "changed")]);
  assert.ok(frames.some((f) => f === "no runs yet"), "empty first frame");
  assert.ok(frames.some((f) => /(^|\n)total\s+1\s+1/.test(f)), "table frame");
});

test("history --summary -f separates piped frames with a blank line", async (t) => {
  const out = await follow(t, ["--summary", "-f"], seed, []);
  // Two or more frames: the seed frame plus at least one repaint.
  const frames = framesOf(out);
  assert.ok(frames.length >= 2, "repainted");
  assert.ok(out.includes("\n\n"), "blank-line separator");
});

test("history --summary -f --json is refused before any frame", async () => {
  const repo = makeRepo();
  const file = eventsLogPath(repo);
  ensureParentDir(file);
  fs.writeFileSync(file, seed);
  const cap = captureStdout();
  try {
    const err = await expectFailAsync(() => cmdHistory(repo, ["--summary", "-f", "--json"]));
    assert.match(err, /history --summary --json prints one document; -f\/--follow repaints a live view — drop one of them/);
  } finally {
    cap.restore();
  }
  assert.equal(cap.out(), "", "no frame, clear-screen escape or JSON document printed");
});

test("history --summary -f fails a malformed -n or --result before any frame", async () => {
  const repo = makeRepo();
  const file = eventsLogPath(repo);
  ensureParentDir(file);
  fs.writeFileSync(file, seed);
  const cap = captureStdout();
  try {
    assert.match(
      await expectFailAsync(() => cmdHistory(repo, ["--summary", "-f", "-n", "0"])),
      /-n needs a positive integer/,
    );
    assert.match(
      await expectFailAsync(() => cmdHistory(repo, ["--summary", "-f", "--result", "bogus"])),
      /--result/,
    );
  } finally {
    cap.restore();
  }
  assert.equal(cap.out(), "", "no frame printed");
});

test("history --summary -f with a bad --by fails before any frame, one-shot wording", async () => {
  const repo = makeRepo();
  const file = eventsLogPath(repo);
  ensureParentDir(file);
  fs.writeFileSync(file, seed);
  const cap = captureStdout();
  try {
    const err = await expectFailAsync(() => cmdHistory(repo, ["--summary", "--by", "bogus", "-f"]));
    assert.match(err, /history --by must be one of role, model/);
  } finally {
    cap.restore();
  }
  assert.equal(cap.out(), "", "no frame printed");
});
