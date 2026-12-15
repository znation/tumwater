/** Follow-view test fixtures shared by the `-f/--follow` tests.
 *
 * `followSeams` spells the one-line seam shape those tests use — a parent-death watch (`ppid`),
 * a fast 5 ms repaint cadence (`intervalMs`), and no live TTY (`tty: false`) — with only `ppid`
 * varying (most tests pass `() => parent.value` so a `flipParent` in the body can kill the poll).
 * A fresh object per call, so a seam cannot leak across tests. Deliberately NOT a stand-in for
 * (kept as inline literals): a seam that keeps the live TTY (`tty: true`), one that omits `tty`
 * to exercise the `?? isTTY` default, or one that widens `intervalMs` (a deliberate slower
 * cadence) — those set a value, not the common stand-in.
 *
 * `withFollowHarness` owns the mock-clock lifecycle every follow body shares — the scaffolding
 * (capture, done/failure bookkeeping, the setInterval mock), the real-time first-frame wait, the
 * death-watch tail, and the cleanup that runs whether the body returns or throws. The bespoke
 * bodies (doctor's async frames and in-flight drain, history's slower cadence, the between-frame
 * rewrites) route through it with their quirks as options instead of re-spelling the tail;
 * `runFollowedView` and `driveFollowedView` are the two conforming drives built on it.
 *
 * `runFollowedView` drives one follow deterministically, the way every follow test does it:
 * start `invoke` on the mock clock — the command bound to the test's own repo/args and command
 * specifics — wait in real time for the first frame (that is when the repaint and parent-death
 * intervals exist as mock timers), tick the 5 ms cadence until `count` reads `waitForFrames`
 * frames, flip the parent away, tick once more for the death-watch to end the follow, and
 * confirm nothing repaints once it has. Returns the output captured before the parent flip, with
 * the follow already resolved; a real follow rejection is rethrown after the flip. `count` is the
 * per-view frame counter (the heading the view repaints); the one non-conforming follow — doctor,
 * whose async frames separate the tick from the paint and drain one in-flight frame — keeps its
 * own bespoke body (on the harness) and does not route through this.
 *
 * `driveFollowedView` is the drive-callback twin for the `-f` views whose assertions happen
 * mid-follow (issues, quarantine, reviews): it seeds a fresh project, starts the view's command
 * on the mock clock at the given cadence, waits in real time for the first frame, hands the test
 * a `drive` callback (the capture, a `step` that advances the mock clock, and the repo) to assert
 * and rewrite against, then ends the follow and checks nothing prints once it has ended. Every
 * path ends the follow even when `drive` throws, so a failing branch never leaves it repainting
 * into real stdout. `clockDate` additionally mocks `Date`: issues' frames age the ledger rows off
 * the mock clock, so its assertions need the clock to advance with the ticks; the other views age
 * rows off the real clock and leave it alone. */
import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { initProject } from "../../src/init/init.js";
import type { FollowViewSeams } from "../../src/follow.js";
import { captureStdout } from "../helpers/exit-capture.js";
import { sleep } from "../helpers/wait.js";
import { makeRepo } from "./repo-fixtures.js";

// The clear-screen sequence every TTY follow emits as its first bytes; the follow tests assert
// `out.startsWith(CLEAR)` on a TTY run and `!out.includes(CLEAR)` on a piped one, so the literal
// lives here once instead of hand-declared in each follow test file.
export const CLEAR = "\x1b[H\x1b[2J";

export function followSeams(ppid: () => number): FollowViewSeams {
  return { ppid, intervalMs: 5, tty: false };
}

/** The mock-clock lifecycle every follow body shares. Enables the `setInterval` mock (plus `Date`
 * with `clockDate`, so a view whose frames age rows off the mock clock sees the ticks advance),
 * captures stdout, and starts `invoke` with the done/failure bookkeeping: a rejection is recorded
 * (never left unhandled while the waits terminate) and rethrown by `end` once the follow has
 * resolved. The body gets the capture, a `step` that advances the mock clock, a `wait` that polls
 * the capture in real time until `ready` holds or the follow ends (the first frame renders from
 * microtasks, before the mock intervals exist, so the wait depends only on the render, not on the
 * cadence), and `end` — the death-watch tail: flip the fake parent via `flip`, tick the
 * death-watch poll once (`intervalMs`, default the 5 ms family cadence) so it ends the follow,
 * await it, and rethrow a real failure. Whether the body returns or throws, the cleanup flips,
 * ticks, awaits the follow swallowing its rejection, runs `drain` (doctor's slow in-flight frame,
 * which lands in real time and would otherwise bleed into the next test's capture), resets the
 * mock clock, and restores stdout — so a failing branch never leaves the follow repainting into
 * real stdout or keeping the test process alive. Returns the body's value. */
export async function withFollowHarness<R>(
  t: TestContext,
  invoke: () => Promise<void>,
  flip: () => void,
  body: (h: {
    cap: { out: () => string };
    step: (ms: number) => void;
    wait: (ready: (out: string) => boolean, maxPolls?: number) => Promise<string>;
    end: () => Promise<void>;
  }) => Promise<R> | R,
  opts: { intervalMs?: number; clockDate?: boolean; drain?: (capOut: () => string) => Promise<void> } = {},
): Promise<R> {
  const cap = captureStdout();
  let done = false;
  let failure: unknown = null;
  t.mock.timers.enable(
    opts.clockDate ? { apis: ["setInterval", "Date"], now: Date.now() } : { apis: ["setInterval"] },
  );
  const promise = invoke().then(
    () => (done = true),
    (err: unknown) => {
      failure = err;
      done = true;
    },
  );
  try {
    return await body({
      cap,
      step: (ms: number) => t.mock.timers.tick(ms), // retired-name-ok: node:test mock clock
      wait: async (ready, maxPolls = 3000) => {
        let out = cap.out();
        for (let i = 0; i < maxPolls && !ready(out) && !done; i++) {
          await sleep(10);
          out = cap.out();
        }
        return out;
      },
      end: async () => {
        flip();
        t.mock.timers.tick(opts.intervalMs ?? 5); // retired-name-ok: node:test mock clock
        await promise;
        assert.ok(done, "follow resolves once the parent is gone");
        if (failure !== null) throw failure;
      },
    });
  } finally {
    // Flip and await even when an assertion above throws, so a failure never leaves the
    // follow's interval or watch running into real stdout or keeping the test process alive.
    flip();
    t.mock.timers.tick(opts.intervalMs ?? 5); // retired-name-ok: node:test mock clock
    try {
      await promise;
    } catch {
      // Rejection already recorded by end(), or the follow failed after the body threw.
    }
    await opts.drain?.(cap.out);
    t.mock.timers.reset();
    cap.restore();
  }
}

/** Drive one conforming follow to `waitForFrames` frames and end it: the first frame's wait,
 * the 5 ms tick cadence, the death-watch tail, and the settled check (nothing repaints once the
 * follow ended: advancing the mock clock far cannot change the captured output) live in
 * `withFollowHarness`; this adds the frame counting and returns the output captured before the
 * parent flip, with the follow already resolved. */
export async function runFollowedView(
  t: TestContext,
  invoke: (seams: FollowViewSeams | undefined) => Promise<void>,
  seams: FollowViewSeams | undefined,
  count: (out: string) => number,
  waitForFrames: number,
  flipParent: () => void,
): Promise<string> {
  let repainted = "";
  await withFollowHarness(
    t,
    () => invoke(seams),
    flipParent,
    async (h) => {
      // The follow renders its first frame as soon as its readiness gate passes, so the frame's
      // appearance marks when the repaint and parent-death intervals are registered (as mock
      // timers). Before that, ticks would be no-ops, so wait for it in real time.
      let out = await h.wait((o) => count(o) >= 1);
      assert.ok(count(out) >= 1, "first frame rendered");
      // Drive the repaint interval deterministically: each 5 ms tick fires one frame.
      for (let guard = 0; count(out) < waitForFrames && guard < 10_000; guard++) {
        h.step(5); // retired-name-ok: node:test mock clock
        out = h.cap.out();
      }
      assert.ok(count(out) >= waitForFrames, `got ${count(out)} of ${waitForFrames} frames`);
      repainted = out;
      await h.end();
      const settled = h.cap.out();
      h.step(60_000); // retired-name-ok: node:test mock clock
      assert.equal(h.cap.out(), settled, "nothing printed after the follow ended");
    },
  );
  return repainted;
}

/** Drive one `-f` view in-process on the mock clock until `drive` returns: the drive-callback
 * twin of runFollowedView, for the views whose assertions happen mid-follow. Seeds a fresh
 * project, then the harness's first-frame wait, the `drive` callback (the capture, a `step` that
 * advances the mock clock, and the repo, for a mid-follow rewrite), the death-watch tail, and the
 * settled check all live in `withFollowHarness`; every path ends the follow even when `drive`
 * throws, so a failing branch never leaves it repainting into real stdout. */
export async function driveFollowedView(
  t: TestContext,
  seed: (repo: string) => void,
  invoke: (repo: string, args: string[], seams: FollowViewSeams) => Promise<void>,
  args: string[],
  opts: { label: string; intervalMs: number; tty: boolean; clockDate?: boolean },
  drive: (h: { cap: { out: () => string }; step: (ms: number) => void; repo: string }) => Promise<void> | void,
): Promise<void> {
  const repo = makeRepo();
  await initProject(repo, opts.label);
  seed(repo);
  const parent = { value: 4242 };
  await withFollowHarness(
    t,
    () => invoke(repo, args, { ppid: () => parent.value, intervalMs: opts.intervalMs, tty: opts.tty }),
    () => (parent.value = 1),
    async (h) => {
      // Wait in real time for the first frame: a generous bound that depends only on the render,
      // not on the cadence the flake was about.
      const out = await h.wait((o) => o !== "");
      assert.notEqual(out, "", "the first frame rendered");
      await drive({ cap: h.cap, step: h.step, repo });
      await h.end();
      const settled = h.cap.out();
      h.step(60_000); // retired-name-ok: node:test mock clock
      assert.equal(h.cap.out(), settled, "nothing printed after the follow ended");
    },
    { intervalMs: opts.intervalMs, clockDate: opts.clockDate },
  );
}
