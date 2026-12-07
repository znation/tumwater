import test from "node:test";
import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { cmdQuarantine } from "../src/cli/cli-query-commands.js";
import { initProject } from "../src/init/init.js";
import { quarantinePath } from "../src/paths.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { captureStdout, expectFailAsync } from "./helpers/exit-capture.js";
import { sleep } from "./helpers/wait.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";
import { CLEAR } from "./fixtures/follow-fixtures.js";

// `quarantine -f` runs in-process on the mock clock, the shape the family's follow tests share
// (see test/fixtures/follow-fixtures.ts): the repaint interval and the parent-death poll are
// `t.mock.timers` ticks, never wall-clock budgets the suite's concurrent load can starve, and
// the settle check ("nothing printed after the follow ended") has no real-time gap for a
// late-flushed node --test stdout frame to land in — the hazard that flaked
// cli-salvage-follow.test.ts on 2026-12-07. The file's first shape drove the follow with real
// sleeps and a whole-capture-equality window across a real sleep.

/** Write the quarantine file the way the CLI's own tests do: `{ tests: [...] }`. */
function writeQuarantine(repo: string, tests: unknown[]): void {
  writeFileDeep(quarantinePath(repo), JSON.stringify({ tests }));
}

/** One quarantined-test row, the shape `loadQuarantine` reads. */
function qrow(test: string, ageMs: number): unknown {
  const now = Date.now();
  return { test, firstSeen: now - ageMs, lastSeen: now, count: 1, bug: "" };
}

/** Drive `quarantine -f` in-process until `drive` returns. `drive` gets the capture, a `step`
 * that advances the mock clock (one repaint per `intervalMs` elapsed), and the repo — a
 * mid-follow rewrite goes between steps. The harness waits in real time for the first frame
 * (it renders from microtasks, before the mock intervals exist), then after `drive` flips the
 * fake parent, ticks the death-watch poll once, awaits the follow, and checks nothing prints
 * once it has ended. Every path through here ends the follow even when `drive` throws, so a
 * failing branch never leaves it repainting into real stdout. */
async function withQuarantineFollow(
  t: TestContext,
  seed: (repo: string) => void,
  args: string[],
  intervalMs: number,
  tty: boolean,
  drive: (h: { cap: { out: () => string }; step: (ms: number) => void; repo: string }) => Promise<void> | void,
): Promise<void> {
  const repo = makeRepo();
  await initProject(repo, "quarantine follow");
  seed(repo);
  const cap = captureStdout();
  const parent = { value: 4242 };
  let done = false;
  let failure: unknown = null;
  t.mock.timers.enable({ apis: ["setInterval"] });
  const promise = cmdQuarantine(repo, args, { ppid: () => parent.value, intervalMs, tty }).then(
    () => (done = true),
    (err: unknown) => {
      failure = err;
      done = true;
    },
  );
  try {
    // Wait in real time for the first frame: a generous bound that depends only on the render,
    // not on the cadence the flake was about.
    let out = cap.out();
    for (let i = 0; i < 3000 && out === "" && !done; i++) {
      await sleep(10);
      out = cap.out();
    }
    assert.notEqual(out, "", "the first frame rendered");
    await drive({ cap, step: (ms: number) => t.mock.timers.tick(ms), repo }); // retired-name-ok: node:test mock clock
    parent.value = 1;
    t.mock.timers.tick(intervalMs); // retired-name-ok: node:test mock clock
    await promise;
    assert.ok(done, "follow resolves once the parent is gone");
    if (failure !== null) throw failure;
    // Nothing is repainted once the follow ended: both intervals were cleared on resolve, so
    // advancing the mock clock far cannot change the captured output.
    const settled = cap.out();
    t.mock.timers.tick(60_000); // retired-name-ok: node:test mock clock
    assert.equal(cap.out(), settled, "nothing printed after the follow ended");
  } finally {
    parent.value = 1;
    t.mock.timers.tick(intervalMs); // retired-name-ok: node:test mock clock
    try {
      await promise;
    } catch {
      // The follow failed; whatever it printed is already captured. Nothing to rethrow here.
    }
    t.mock.timers.reset();
    cap.restore();
  }
}

test("quarantine -f repaints the list until its parent exits, then prints nothing", async (t) => {
  await withQuarantineFollow(
    t,
    (repo) => writeQuarantine(repo, [qrow("test/aaa.test.ts", 3_600_000), qrow("test/bbb.test.ts", 7_200_000)]),
    ["-f"],
    5,
    false,
    async ({ cap, step }) => {
      step(25);
      const frames = cap.out();
      assert.ok((frames.match(/flake quarantine: 2 tests/g) ?? []).length >= 2, "at least two frames repainted");
      assert.match(frames, /1\. test\/bbb\.test\.ts/, "rows are oldest first");
      assert.match(frames, /2\. test\/aaa\.test\.ts/);
    },
  );
});

test("quarantine -f re-reads the file each frame — a rewrite shows in the next frame", async (t) => {
  await withQuarantineFollow(
    t,
    (repo) => writeQuarantine(repo, [qrow("test/aaa.test.ts", 3_600_000)]),
    ["-f"],
    5,
    false,
    async ({ cap, step, repo }) => {
      // The first frame(s) show the seeded entry alone.
      step(10);
      assert.match(cap.out(), /test\/aaa\.test\.ts/);
      // Replace the whole list: the next repaint re-reads the file and shows the new entry.
      writeQuarantine(repo, [qrow("test/zzz.test.ts", 1_800_000)]);
      step(10);
      assert.match(cap.out(), /test\/zzz\.test\.ts/, "the rewritten entry appears in a later frame");
    },
  );
});

test("quarantine -f --grep repaints only the matching rows under their whole-list numbers", async (t) => {
  await withQuarantineFollow(
    t,
    (repo) =>
      writeQuarantine(repo, [
        qrow("test/old.test.ts", 3 * 24 * 3_600_000),
        qrow("test/mid.test.ts", 2 * 24 * 3_600_000),
        qrow("test/new.test.ts", 24 * 3_600_000),
      ]),
    ["-f", "--grep", "mid"],
    5,
    false,
    async ({ cap, step }) => {
      step(25);
      const frames = cap.out();
      assert.ok((frames.match(/flake quarantine: 1 test/g) ?? []).length >= 2, "at least two filtered frames repainted");
      assert.match(frames, /2\. test\/mid\.test\.ts/, "the matching row keeps its whole-list number");
      assert.doesNotMatch(frames, /old\.test\.ts|new\.test\.ts/, "non-matching rows never print");
    },
  );
});

test("quarantine -f --json --grep is refused before any frame", async () => {
  const repo = makeRepo();
  await initProject(repo, "quarantine follow json grep");
  writeQuarantine(repo, [qrow("test/aaa.test.ts", 3_600_000)]);
  await sleep(50);
  const cap = captureStdout();
  try {
    const err = await expectFailAsync(() => cmdQuarantine(repo, ["-f", "--json", "--grep", "mid"], { ppid: () => 4242, intervalMs: 5 }));
    assert.match(err, /quarantine --json prints one document/);
    const out = cap.out();
    assert.doesNotMatch(out, /flake quarantine/, "no quarantine frame before the refusal");
  } finally {
    cap.restore();
  }
});

test("quarantine -f --json is refused before any frame", async () => {
  const repo = makeRepo();
  await initProject(repo, "quarantine follow json");
  writeQuarantine(repo, [qrow("test/aaa.test.ts", 3_600_000)]);
  await sleep(50);
  const cap = captureStdout();
  try {
    const err = await expectFailAsync(() => cmdQuarantine(repo, ["-f", "--json"], { ppid: () => 4242, intervalMs: 5 }));
    assert.match(err, /quarantine --json prints one document/);
    const out = cap.out();
    assert.doesNotMatch(out, /flake quarantine/, "no quarantine frame before the refusal");
    assert.ok(!out.includes(CLEAR), "no clear-screen before the refusal");
  } finally {
    cap.restore();
  }
});

test("quarantine -f clears the screen only on a TTY", async (t) => {
  const seed = (repo: string) => writeQuarantine(repo, [qrow("test/aaa.test.ts", 3_600_000)]);
  await withQuarantineFollow(t, seed, ["-f"], 5, true, async ({ cap }) => {
    const out = cap.out();
    assert.ok(out.startsWith(CLEAR), `TTY frame starts with a clear-screen (first 20 chars: ${JSON.stringify(out.slice(0, 20))})`);
  });
  await withQuarantineFollow(t, seed, ["-f"], 5, false, async ({ cap }) => {
    assert.ok(!cap.out().includes(CLEAR), "non-TTY follow never clears the screen");
  });
});
