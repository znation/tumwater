import test from "node:test";
import assert from "node:assert/strict";
import { cmdQuarantine } from "../src/cli/cli-query-commands.js";
import { initProject } from "../src/init/init.js";
import { quarantinePath } from "../src/paths.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { captureStdout, expectFailAsync } from "./helpers/exit-capture.js";
import { sleep } from "./helpers/wait.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";
import { CLEAR, driveFollowedView } from "./fixtures/follow-fixtures.js";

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

test("quarantine -f repaints the list until its parent exits, then prints nothing", async (t) => {
  await driveFollowedView(
    t,
    (repo) => writeQuarantine(repo, [qrow("test/aaa.test.ts", 3_600_000), qrow("test/bbb.test.ts", 7_200_000)]),
    cmdQuarantine,
    ["-f"],
    { label: "quarantine follow", intervalMs: 5, tty: false },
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
  await driveFollowedView(
    t,
    (repo) => writeQuarantine(repo, [qrow("test/aaa.test.ts", 3_600_000)]),
    cmdQuarantine,
    ["-f"],
    { label: "quarantine follow", intervalMs: 5, tty: false },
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
  await driveFollowedView(
    t,
    (repo) =>
      writeQuarantine(repo, [
        qrow("test/old.test.ts", 3 * 24 * 3_600_000),
        qrow("test/mid.test.ts", 2 * 24 * 3_600_000),
        qrow("test/new.test.ts", 24 * 3_600_000),
      ]),
    cmdQuarantine,
    ["-f", "--grep", "mid"],
    { label: "quarantine follow", intervalMs: 5, tty: false },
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
  await driveFollowedView(t, seed, cmdQuarantine, ["-f"], { label: "quarantine follow", intervalMs: 5, tty: true }, async ({ cap }) => {
    const out = cap.out();
    assert.ok(out.startsWith(CLEAR), `TTY frame starts with a clear-screen (first 20 chars: ${JSON.stringify(out.slice(0, 20))})`);
  });
  await driveFollowedView(t, seed, cmdQuarantine, ["-f"], { label: "quarantine follow", intervalMs: 5, tty: false }, async ({ cap }) => {
    assert.ok(!cap.out().includes(CLEAR), "non-TTY follow never clears the screen");
  });
});
