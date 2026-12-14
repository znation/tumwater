import test from "node:test";
import assert from "node:assert/strict";
import { cmdReviews } from "../src/cli/cli-review-commands.js";
import { initProject } from "../src/init/init.js";
import { postReviewPath } from "../src/paths.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { captureStdout, expectFailAsync } from "./helpers/exit-capture.js";
import { sleep } from "./helpers/wait.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";
import { CLEAR, driveFollowedView } from "./fixtures/follow-fixtures.js";

// `reviews -f` runs in-process on the mock clock, the shape the family's follow tests share
// (see test/fixtures/follow-fixtures.ts): the repaint interval and the parent-death poll are
// `t.mock.timers` ticks, never wall-clock budgets the suite's concurrent load can starve, and
// the settle check ("nothing printed after the follow ended") has no real-time gap for a
// late-flushed node --test stdout frame to land in — the hazard that flaked
// cli-salvage-follow.test.ts on 2026-12-07. The file's first shape drove the follow with real
// sleeps and a whole-capture-equality window across a real sleep.

/** Write the post-merge review queue file the way the CLI's own tests do: `{ pending: [...] }`. */
function writeReviews(repo: string, pending: unknown[]): void {
  writeFileDeep(postReviewPath(repo), JSON.stringify({ pending }));
}

/** The same two entries cli-reviews.test.ts seeds: improve (waiting) then clean (rejected). */
function seedPending(): unknown[] {
  return [
    { commit: "a".repeat(40), role: "improve", summary: "tidy the parser" },
    { commit: "b".repeat(40), role: "clean", summary: "rejected", rejected: ["no tests"] },
  ];
}

test("reviews -f repaints the queue until its parent exits, then prints nothing", async (t) => {
  await driveFollowedView(
    t,
    (repo) => writeReviews(repo, seedPending()),
    cmdReviews,
    ["-f"],
    { label: "reviews follow", intervalMs: 5, tty: false },
    async ({ cap, step }) => {
      step(25);
      const frames = cap.out();
      assert.ok(
        (frames.match(/post-merge review queue \(2 entries\):/g) ?? []).length >= 2,
        "at least two frames repainted",
      );
      assert.match(frames, /1\. improve a{8}/, "FIFO: the waiting entry is first");
      assert.match(frames, /2\. clean b{8} · rejected · \[rejected — no tests\]/);
    },
  );
});

test("reviews -f re-reads the queue file each frame — a rewrite shows in the next frame", async (t) => {
  await driveFollowedView(
    t,
    (repo) => writeReviews(repo, [{ commit: "a".repeat(40), role: "improve", summary: "tidy the parser" }]),
    cmdReviews,
    ["-f"],
    { label: "reviews follow", intervalMs: 5, tty: false },
    async ({ cap, step, repo }) => {
      // The first frame(s) show the seeded entry alone.
      step(10);
      assert.match(cap.out(), /tidy the parser/);
      // Replace the whole queue: the next repaint re-reads the file and shows the new entry.
      writeReviews(repo, [{ commit: "c".repeat(40), role: "feature", summary: "brand new entry" }]);
      step(10);
      assert.match(cap.out(), /brand new entry/, "the rewritten entry appears in a later frame");
    },
  );
});

test("reviews -f keeps --role and --status scoping on every frame", async (t) => {
  const seed = (repo: string) => writeReviews(repo, seedPending());
  await driveFollowedView(t, seed, cmdReviews, ["-f", "--role", "clean"], { label: "reviews follow", intervalMs: 5, tty: false }, async ({ cap, step }) => {
    step(10);
    const out = cap.out();
    assert.match(out, /post-merge review queue \(1 of 2, --role clean\):/);
    assert.match(out, /2\. clean b{8} · rejected · \[rejected — no tests\]/, "the scoped entry keeps its whole-queue position");
    assert.doesNotMatch(out, /improve/, "the unscoped entry never appears");
  });
  await driveFollowedView(t, seed, cmdReviews, ["-f", "--status", "rejected"], { label: "reviews follow", intervalMs: 5, tty: false }, async ({ cap, step }) => {
    step(10);
    const out = cap.out();
    assert.match(out, /post-merge review queue \(1 of 2, --status rejected\):/);
    assert.match(out, /2\. clean b{8} · rejected · \[rejected — no tests\]/);
    assert.doesNotMatch(out, /tidy the parser/, "the unscoped entry never appears");
  });
});

test("reviews -f --grep keeps only the matching rows on every frame", async (t) => {
  const seed = (repo: string) =>
    writeReviews(repo, [
      { commit: "a".repeat(40), role: "improve", summary: "tidy the parser" },
      { commit: "b".repeat(40), role: "clean", summary: "rework the docs", body: "the parser hangs on CRLF" },
      { commit: "c".repeat(40), role: "feature", summary: "add integration tests" },
    ]);
  await driveFollowedView(t, seed, cmdReviews, ["-f", "--grep", "crlf"], { label: "reviews follow", intervalMs: 5, tty: false }, async ({ cap, step }) => {
    step(10);
    const out = cap.out();
    assert.match(out, /post-merge review queue \(1 of 3, --grep crlf\):/);
    assert.match(out, /2\. clean b{8} · rework the docs/, "the matched entry keeps its whole-queue position");
    assert.doesNotMatch(out, /tidy the parser/, "the non-matching entry never appears");
    assert.doesNotMatch(out, /integration tests/, "the other non-matching entry never appears");
  });
});

test("reviews -f --json is refused before any frame", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews follow json");
  writeReviews(repo, seedPending());
  await sleep(50);
  const cap = captureStdout();
  try {
    const err = await expectFailAsync(() => cmdReviews(repo, ["-f", "--json"], { ppid: () => 4242, intervalMs: 5 }));
    assert.match(err, /reviews --json prints one document/);
    const out = cap.out();
    assert.doesNotMatch(out, /post-merge review queue/, "no queue frame before the refusal");
    assert.ok(!out.includes(CLEAR), "no clear-screen before the refusal");
  } finally {
    cap.restore();
  }
});

test("reviews -f --status with an unknown state is refused before any frame", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews follow status test");
  writeReviews(repo, seedPending());
  await sleep(50);
  const cap = captureStdout();
  try {
    const err = await expectFailAsync(() => cmdReviews(repo, ["-f", "--status", "bogus"], { ppid: () => 4242, intervalMs: 5 }));
    assert.match(err, /waiting/);
    assert.match(err, /failing/);
    assert.match(err, /rejected/);
    const out = cap.out();
    assert.doesNotMatch(out, /post-merge review queue/, "no queue frame before the refusal");
  } finally {
    cap.restore();
  }
});

test("reviews -f clears the screen only on a TTY", async (t) => {
  const seed = (repo: string) => writeReviews(repo, seedPending());
  await driveFollowedView(t, seed, cmdReviews, ["-f"], { label: "reviews follow", intervalMs: 5, tty: true }, async ({ cap }) => {
    const out = cap.out();
    assert.ok(out.startsWith(CLEAR), `TTY frame starts with a clear-screen (first 20 chars: ${JSON.stringify(out.slice(0, 20))})`);
  });
  await driveFollowedView(t, seed, cmdReviews, ["-f"], { label: "reviews follow", intervalMs: 5, tty: false }, async ({ cap }) => {
    assert.ok(!cap.out().includes(CLEAR), "non-TTY follow never clears the screen");
  });
});
