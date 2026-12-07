import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { cmdSalvage } from "../src/cli/cli-salvage-command.js";
import { salvageDir, salvagePendingDir } from "../src/paths.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { captureStdout, expectFailAsync } from "./helpers/exit-capture.js";
import { sleep } from "./helpers/wait.js";
import { CLEAR, followSeams, runFollowedView } from "./fixtures/follow-fixtures.js";

// The salvage follow tests drive `salvage -f` through `runFollowedView`, the family's shared
// mock-clock driver: every repaint and parent-death poll is a `tick`, never a wall-clock budget
// the suite's concurrent load can starve. The file's first shape waited on real sleeps instead
// (sleep(60) for two frames, a 50 ms runner-flush wait, a 30 ms whole-capture-equality settle
// window); under a loaded full-suite run a late-flushed node --test stdout frame landed in that
// window and the equality failed — the quarantined 2026-12-07 flake. The driver's settle check
// has no real-time gap for a late frame to slip into.

/** Seed a repo's salvage dir with the given kept patches plus a `pending/<role>/x.patch` and
 * a `notes.txt` that must both stay out of the list — the way cli-salvage.test.ts's
 * seedSalvage seeds its two patches, generalized for ordered multi-patch lists. */
function seedSalvage(repo: string, patches: { name: string; ageMs: number }[]): void {
  fs.mkdirSync(salvageDir(repo), { recursive: true });
  fs.mkdirSync(salvagePendingDir(repo, "feature"), { recursive: true });
  fs.writeFileSync(path.join(salvagePendingDir(repo, "feature"), "x.patch"), "pending work");
  fs.writeFileSync(path.join(salvageDir(repo), "notes.txt"), "not a patch");
  const now = Date.now();
  for (const { name, ageMs } of patches) {
    const file = path.join(salvageDir(repo), name);
    fs.writeFileSync(file, `body of ${name}\n`);
    fs.utimesSync(file, new Date(now - ageMs), new Date(now - ageMs));
  }
}

/** The frame count `runFollowedView` ticks toward: each repaint prints one patch-list heading. */
const frameCount = (heading: RegExp) => (out: string) => (out.match(heading) ?? []).length;

test("salvage -f repaints the kept list until its parent exits, then prints nothing", async (t) => {
  const repo = makeRepo();
  seedSalvage(repo, [
    { name: "a.patch", ageMs: 3 * 3600_000 },
    { name: "b.patch", ageMs: 30_000 },
  ]);
  const parent = { value: 4242 };
  const seams = followSeams(() => parent.value);
  const frames = await runFollowedView(
    t,
    () => cmdSalvage(repo, ["-f"], seams),
    seams,
    frameCount(/salvaged workspace patches: 2/g),
    2,
    () => (parent.value = 1),
  );
  assert.match(frames, /1\. a\.patch/, "oldest patch is listed first");
  assert.match(frames, /2\. b\.patch/);
});

test("salvage -f re-reads .tumwater/salvage/ each frame — a newly kept patch appears in a later frame", async (t) => {
  // Bespoke like doctor's: the drive writes a new patch BETWEEN frames, so the frame count
  // the shared helper ticks toward is not known up front. Same mock-clock shape otherwise.
  const repo = makeRepo();
  seedSalvage(repo, [{ name: "a.patch", ageMs: 3 * 3600_000 }]);
  const cap = captureStdout();
  const parent = { value: 4242 };
  let done = false;
  let failure: unknown = null;
  t.mock.timers.enable({ apis: ["setInterval"] });
  const promise = cmdSalvage(repo, ["-f"], followSeams(() => parent.value)).then(
    () => (done = true),
    (err: unknown) => {
      failure = err;
      done = true;
    },
  );
  try {
    // Wait in real time for the first frame (rendered from microtasks, before the mock-clock
    // intervals exist) — a generous bound that depends only on the render, not the cadence.
    let out = cap.out();
    for (let i = 0; i < 3000 && frameCount(/salvaged workspace patches: 1/g)(out) < 1 && !done; i++) {
      await sleep(10);
      out = cap.out();
    }
    assert.match(out, /1\. a\.patch/);
    assert.doesNotMatch(out, /b\.patch/, "the later patch is not in the early frames");
    // A patch a run keeps mid-follow: the next repaint re-reads the dir and shows it.
    fs.writeFileSync(path.join(salvageDir(repo), "b.patch"), "newly kept patch\n");
    t.mock.timers.tick(5); // retired-name-ok: node:test mock clock
    out = cap.out();
    assert.match(out, /2\. b\.patch/, "a patch kept mid-follow appears in a later frame");
    parent.value = 1;
    t.mock.timers.tick(5); // retired-name-ok: node:test mock clock
    await promise;
    assert.ok(done, "follow resolves once the parent is gone");
    if (failure !== null) throw failure;
  } finally {
    parent.value = 1;
    t.mock.timers.tick(5); // retired-name-ok: node:test mock clock
    try {
      await promise;
    } catch {
      // The follow failed; whatever it printed is already captured. Nothing to rethrow here.
    }
    t.mock.timers.reset();
    cap.restore();
  }
});

test("salvage -f --grep mid repaints only the matching patch under its whole-list number", async (t) => {
  const repo = makeRepo();
  seedSalvage(repo, [
    { name: "a.patch", ageMs: 3 * 3600_000 },
    { name: "mid.patch", ageMs: 2 * 3600_000 },
    { name: "z.patch", ageMs: 3600_000 },
  ]);
  const parent = { value: 4242 };
  const seams = followSeams(() => parent.value);
  const frames = await runFollowedView(
    t,
    () => cmdSalvage(repo, ["-f", "--grep", "mid"], seams),
    seams,
    frameCount(/salvaged workspace patches: 1/g),
    2,
    () => (parent.value = 1),
  );
  assert.match(frames, /2\. mid\.patch/, "the matching patch keeps its whole-list number");
  assert.doesNotMatch(frames, /a\.patch|z\.patch/, "non-matching patches never print");
});

test("salvage -f --json is refused before any frame, with no clear-screen", async () => {
  const repo = makeRepo();
  seedSalvage(repo, [{ name: "a.patch", ageMs: 3 * 3600_000 }]);
  await sleep(50);
  const cap = captureStdout();
  try {
    const err = await expectFailAsync(() => cmdSalvage(repo, ["-f", "--json"], { ppid: () => 4242, intervalMs: 5 }));
    assert.match(err, /salvage --json prints one document/);
    const out = cap.out();
    assert.doesNotMatch(out, /salvaged workspace patches/, "no salvage frame before the refusal");
    assert.ok(!out.includes(CLEAR), "no clear-screen before the refusal");
  } finally {
    cap.restore();
  }
});

test("salvage -f clears the screen only on a TTY", async (t) => {
  const seed = (repo: string) => seedSalvage(repo, [{ name: "a.patch", ageMs: 3 * 3600_000 }]);
  // The TTY run widens the shared stand-in's `tty` deliberately, so it sets its own seams.
  const parent = { value: 4242 };
  const repo = makeRepo();
  seed(repo);
  const ttySeams = { ppid: () => parent.value, intervalMs: 5, tty: true };
  const ttyFrames = await runFollowedView(
    t,
    () => cmdSalvage(repo, ["-f"], ttySeams),
    ttySeams,
    frameCount(/salvaged workspace patches: 1/g),
    1,
    () => (parent.value = 1),
  );
  assert.ok(ttyFrames.startsWith(CLEAR), `TTY follow starts with a clear-screen (first 20 chars: ${JSON.stringify(ttyFrames.slice(0, 20))})`);
  const pipeParent = { value: 4242 };
  const pipeSeams = followSeams(() => pipeParent.value);
  const pipeFrames = await runFollowedView(
    t,
    () => cmdSalvage(repo, ["-f"], pipeSeams),
    pipeSeams,
    frameCount(/salvaged workspace patches: 1/g),
    1,
    () => (pipeParent.value = 1),
  );
  assert.ok(!pipeFrames.includes(CLEAR), "non-TTY follow never clears the screen");
});
