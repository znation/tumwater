import test from "node:test";
import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { cmdIssues } from "../src/cli/cli-query-commands.js";
import { initProject } from "../src/init/init.js";
import { githubIssuesPath } from "../src/paths.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { captureStdout, expectFailAsync, expectOkAsync } from "./helpers/exit-capture.js";
import { sleep } from "./helpers/wait.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";
import { writeScript } from "./fakes/fake-commands.js";
import { CLI, cliWithEnv } from "./helpers/cli-harness.js";
import { CLEAR } from "./fixtures/follow-fixtures.js";

// `issues -f` runs in-process on the mock clock, the shape the family's follow tests share (see
// test/fixtures/follow-fixtures.ts): the repaint interval, the parent-death poll and the frame
// ages' Date are `t.mock.timers` entries, so a repaint is a `step` and never a wall-clock
// budget the suite's concurrent load can starve, and the settle check ("nothing printed after
// the follow ended") has no real-time gap for a late-flushed node --test stdout frame to land
// in — the hazard that flaked cli-salvage-follow.test.ts on 2026-12-07. The file's first shape
// drove the follow with real sleeps and a whole-capture-equality window across a real sleep.
// The ledger is written with writeFileDeep at the path src/github/github-issues-state.ts reads,
// so no test here shells out to `gh` or calls the scan (plans/github-issues.md invariant 2).

/** One ledger row, the shape `readGithubIssues` declares. `updatedAt` is set relative to now so
 * the row's own age sits in the seconds bucket, where it visibly advances between frames. */
function issueRow(number: number, title: string): unknown {
  return {
    number,
    title,
    url: `https://github.com/znation/proj/issues/${number}`,
    author: "outsider",
    trusted: false,
    mirrored: false,
    labels: [],
    updatedAt: new Date(Date.now() - 40_000).toISOString(),
    authorAssociation: "NONE",
  };
}

/** A ledger scanned `ageMs` ago holding `open`, written the way a scan writes it. */
function writeLedger(repo: string, open: unknown[], ageMs = 40_000): void {
  writeFileDeep(
    githubIssuesPath(repo),
    JSON.stringify({
      repo: "znation/proj",
      branch: "main",
      checkedAt: Date.now() - ageMs,
      gh: "ok",
      open,
    }),
  );
}

/** Collapse the two age phrases a frame renders from that frame's clock, so a frame and the
 * one-shot list for the same ledger can be compared for everything else exactly. */
function maskAges(text: string): string {
  return text.replace(/checked \d+[smhd] ago/g, "checked AGO").replace(/updated \d+[smhd] ago/g, "updated AGO");
}

/** Drive `issues -f` in-process until `drive` returns. `drive` gets the capture, a `step` that
 * advances the mock clock (one repaint per `intervalMs` elapsed, and the frame ages' clock with
 * it), and the repo — a mid-follow ledger rewrite goes between steps. The harness waits in real
 * time for the first frame (it renders from microtasks, before the mock intervals exist), then
 * after `drive` flips the fake parent, ticks the death-watch poll once, awaits the follow, and
 * checks nothing prints once it has ended. Every path through here ends the follow even when
 * `drive` throws, so a failing branch never leaves it repainting into real stdout. */
async function withIssuesFollow(
  t: TestContext,
  seed: (repo: string) => void,
  args: string[],
  intervalMs: number,
  tty: boolean,
  drive: (h: { cap: { out: () => string }; step: (ms: number) => void; repo: string }) => Promise<void> | void,
): Promise<void> {
  const repo = makeRepo();
  await initProject(repo, "issues follow");
  seed(repo);
  const cap = captureStdout();
  const parent = { value: 4242 };
  let done = false;
  let failure: unknown = null;
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: Date.now() });
  const promise = cmdIssues(repo, args, { ppid: () => parent.value, intervalMs, tty }).then(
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

/** The last frame a captured non-TTY stream painted: frames are separated by a blank line, so
 * the trailing separator leaves the last element empty. */
function lastFrame(text: string): string {
  const frames = text.split("\n\n").filter((f) => f.trim() !== "");
  return frames[frames.length - 1] ?? "";
}

/** The ages one phrase names in the seconds bucket, in frame order (`checked <n>s ago` or
 * `updated <n>s ago`). */
function secondAges(text: string, phrase: "checked" | "updated"): number[] {
  return [...text.matchAll(new RegExp(`${phrase} (\\d+)s ago`, "g"))].map((m) => Number(m[1]));
}

/** Assert a phrase's ages never go backwards and do grow across the captured frames. */
function assertAgesGrow(text: string, phrase: "checked" | "updated"): void {
  const ages = secondAges(text, phrase);
  assert.ok(ages.length >= 4, `at least two frames name a ${phrase} age in seconds (got ${ages.length})`);
  for (let i = 1; i < ages.length; i++) assert.ok(ages[i]! >= ages[i - 1]!, `${phrase} age never goes backwards`);
  assert.ok(ages[ages.length - 1]! > ages[0]!, `the ${phrase} age grows across frames`);
}

test("issues -f's first frame is the one-shot list, and it repaints until its parent exits", async (t) => {
  const seed = (repo: string) => writeLedger(repo, [issueRow(7, "Reclaim leaves a stale lock"), issueRow(9, "Mirror skips a renamed issue")]);
  // The one-shot list over the same ledger, for the comparison the plan's first criterion asks
  // for: the follow's first frame is that text, ages aside.
  const oneShotRepo = makeRepo();
  await initProject(oneShotRepo, "issues one-shot frame");
  seed(oneShotRepo);
  const oneShot = (await expectOkAsync(() => cmdIssues(oneShotRepo, []))).stdout.trim();
  assert.match(oneShot, /github issues — znation\/proj \(main\): 2 open, checked \d+s ago/);
  await withIssuesFollow(t, seed, ["-f"], 5, false, async ({ cap, step }) => {
    step(25);
    const frames = cap.out();
    assert.ok((frames.match(/github issues — znation\/proj \(main\): 2 open/g) ?? []).length >= 2, "at least two frames repainted");
    assert.equal(maskAges(frames.split("\n\n")[0]!.trim()), maskAges(oneShot), "the first frame is the one-shot list");
    assert.match(frames, /1\. #7 — Reclaim leaves a stale lock — untrusted, not mirrored/);
    assert.match(frames, /2\. #9 — Mirror skips a renamed issue/);
  });
});

test("issues -f re-reads the ledger each frame — an added and a dropped issue show next frame", async (t) => {
  await withIssuesFollow(
    t,
    (repo) => writeLedger(repo, [issueRow(7, "Reclaim leaves a stale lock")]),
    ["-f"],
    5,
    false,
    async ({ cap, step, repo }) => {
      step(10);
      assert.match(cap.out(), /1\. #7 — Reclaim leaves a stale lock/);
      assert.doesNotMatch(cap.out(), /#9/, "the added issue is not on screen before the rewrite");
      writeLedger(repo, [issueRow(7, "Reclaim leaves a stale lock"), issueRow(9, "Mirror skips a renamed issue")]);
      step(10);
      const added = cap.out();
      assert.match(added, /2 open/, "the header's count follows the rewrite");
      assert.match(added, /2\. #9 — Mirror skips a renamed issue/, "the added issue names itself next frame");
      writeLedger(repo, [issueRow(9, "Mirror skips a renamed issue")]);
      step(10);
      const dropped = lastFrame(cap.out());
      assert.match(dropped, /1\. #9 — Mirror skips a renamed issue/);
      assert.doesNotMatch(dropped, /#7/, "the dropped issue is gone from the last frame");
    },
  );
});

test("issues -f's ages advance between frames — no frozen first-frame age", async (t) => {
  await withIssuesFollow(
    t,
    (repo) => writeLedger(repo, [issueRow(7, "Reclaim leaves a stale lock")], 40_000),
    ["-f"],
    20,
    false,
    async ({ cap, step }) => {
      step(1_100);
      const out = cap.out();
      assertAgesGrow(out, "checked");
      assertAgesGrow(out, "updated");
    },
  );
});

test("issues -f --grep keeps the whole-list numbering and repaints its no-match line", async (t) => {
  const seed = (repo: string) => writeLedger(repo, [issueRow(7, "Reclaim leaves a stale lock"), issueRow(9, "Mirror skips a renamed issue")]);
  await withIssuesFollow(t, seed, ["-f", "--grep", "stale"], 5, false, async ({ cap, step }) => {
    step(25);
    const frames = cap.out();
    assert.ok((frames.match(/1\. #7 — Reclaim leaves a stale lock/g) ?? []).length >= 2, "the kept row repaints");
    assert.doesNotMatch(frames, /#9/, "the filtered-out issue never appears");
    assert.match(frames, /github issues — znation\/proj \(main\): 2 open/, "the header names the mirror's own open count, not the kept rows");
  });
  await withIssuesFollow(t, seed, ["-f", "--grep", "nomatch"], 5, false, async ({ cap, step }) => {
    step(25);
    const frames = cap.out();
    assert.ok((frames.match(/no GitHub issues match "nomatch"/g) ?? []).length >= 2, "the filter's line repaints");
    assert.doesNotMatch(frames, /#7/, "no rows behind a no-match frame");
  });
});

test("issues -f --closed repaints the closed subset at its whole-list position", async (t) => {
  // The follow reads the ledger each frame, so the state filter has to hold across repaints: the
  // closed row under position 3, never the open issues, and never renumbered to 1.
  const seed = (repo: string) => {
    writeFileDeep(
      githubIssuesPath(repo),
      JSON.stringify({
        repo: "znation/proj",
        branch: "main",
        checkedAt: Date.now() - 40_000,
        gh: "ok",
        open: [issueRow(7, "Reclaim leaves a stale lock"), issueRow(8, "A newer request")],
        closedRows: [issueRow(9, "A closed request")],
      }),
    );
  };
  await withIssuesFollow(t, seed, ["-f", "--closed"], 5, false, async ({ cap, step }) => {
    step(25);
    const frames = cap.out();
    assert.ok((frames.match(/3\. #9 — A closed request/g) ?? []).length >= 2, "the closed row repaints every frame");
    assert.doesNotMatch(frames, /#7|#8/, "the open issues never appear behind --closed");
    assert.match(frames, /github issues — znation\/proj \(main\): 2 open, 1 closed by tumwater/, "the header keeps the mirror's own counts");
  });
  await withIssuesFollow(t, seed, ["-f", "--open"], 5, false, async ({ cap, step }) => {
    step(25);
    const frames = cap.out();
    assert.ok((frames.match(/1\. #7 — Reclaim leaves a stale lock/g) ?? []).length >= 2, "the open rows repaint");
    assert.doesNotMatch(frames, /#9/, "the closed issue never appears behind --open");
  });
});

test("issues -f --lost repaints the lost subset at its whole-list position", async (t) => {
  // The follow reads the ledger each frame, so the third state filter has to hold across repaints
  // too: the lost row under its whole-list position 4, never the open or closed rows, and the
  // header keeps naming the mirror's own three counts, not the kept subset.
  const seed = (repo: string) => {
    writeFileDeep(
      githubIssuesPath(repo),
      JSON.stringify({
        repo: "znation/proj",
        branch: "main",
        checkedAt: Date.now() - 40_000,
        gh: "ok",
        open: [issueRow(7, "Reclaim leaves a stale lock"), issueRow(8, "A newer request")],
        closedRows: [issueRow(9, "A closed request")],
        upstreamClosed: [{ ...(issueRow(10, "A lost request") as Record<string, unknown>), closedAt: Date.now() - 40_000 }],
      }),
    );
  };
  await withIssuesFollow(t, seed, ["-f", "--lost"], 5, false, async ({ cap, step }) => {
    step(25);
    const frames = cap.out();
    assert.ok((frames.match(/4\. #10 — A lost request/g) ?? []).length >= 2, "the lost row repaints every frame");
    assert.match(frames, /last seen open \d+s ago/, "a lost row's age segment reads last seen open");
    assert.doesNotMatch(frames, /#7|#8|#9/, "no open or closed row appears behind --lost");
    assert.match(
      frames,
      /github issues — znation\/proj \(main\): 2 open, 1 closed by tumwater, 1 closed upstream/,
      "the header keeps the mirror's own counts",
    );
  });
});

test("issues -f prints the not-read frame until a ledger appears, then the list", async (t) => {
  await withIssuesFollow(t, () => {}, ["-f"], 5, false, async ({ cap, step, repo }) => {
    step(10);
    const frames = cap.out();
    assert.ok((frames.match(/the GitHub issues mirror has not been read yet/g) ?? []).length >= 2, "the not-read frame repaints");
    writeLedger(repo, [issueRow(7, "Reclaim leaves a stale lock")]);
    step(10);
    const last = lastFrame(cap.out());
    assert.match(last, /github issues — znation\/proj \(main\): 1 open, checked \d+s ago/);
    assert.match(last, /1\. #7 — Reclaim leaves a stale lock/);
  });
});

test("issues -f --json is refused before any frame, and -f beside --show is refused by the detail gate", async () => {
  const repo = makeRepo();
  await initProject(repo, "issues follow json");
  writeLedger(repo, [issueRow(7, "Reclaim leaves a stale lock")]);
  await sleep(50);
  const cap = captureStdout();
  try {
    const err = await expectFailAsync(() => cmdIssues(repo, ["-f", "--json"], { ppid: () => 4242, intervalMs: 5 }));
    assert.match(err, /issues --json prints one document; -f\/--follow repaints a live view — drop one of them/);
    assert.doesNotMatch(cap.out(), /github issues/, "no frame before the refusal");
    const showErr = await expectFailAsync(() => cmdIssues(repo, ["-f", "--show", "1"], { ppid: () => 4242, intervalMs: 5 }));
    assert.match(showErr, /tumwater issues takes no arguments \(got "-f"\)/, "the detail branch's flag gate refuses -f");
    assert.doesNotMatch(cap.out(), /github issues/, "still no frame and no detail row");
  } finally {
    cap.restore();
  }
});

test("issues -f clears the screen only on a TTY", async (t) => {
  const seed = (repo: string) => writeLedger(repo, [issueRow(7, "Reclaim leaves a stale lock")]);
  await withIssuesFollow(t, seed, ["-f"], 5, true, async ({ cap }) => {
    assert.ok(cap.out().startsWith(CLEAR), "a TTY follow starts with a clear-screen");
  });
  await withIssuesFollow(t, seed, ["-f"], 5, false, async ({ cap }) => {
    assert.ok(!cap.out().includes(CLEAR), "a non-TTY follow never clears the screen");
  });
});

test("issues -f repaints the one-shot list with only a fake gh on PATH, and calls it 0 times", async () => {
  const repo = makeRepo();
  await initProject(repo, "issues follow no gh");
  const open = [issueRow(7, "Reclaim leaves a stale lock")];
  writeLedger(repo, open);
  // A fake `gh` the command could call, logging every call, is the only thing on PATH: no real
  // gh is reachable, and the log staying unwritten is the counter the plan's criterion asks for.
  const bin = path.join(repo, ".tumwater", "fake-bin");
  fs.mkdirSync(bin, { recursive: true });
  const calls = path.join(repo, ".tumwater", "gh-calls.log");
  writeScript(path.join(bin, "gh"), `echo "$@" >> '${calls}'`);
  const oneShot = await cliWithEnv(repo, { PATH: bin }, ["issues"]);
  assert.equal(oneShot.code, 0, oneShot.stderr);
  assert.match(oneShot.stdout, /github issues — znation\/proj \(main\): 1 open/);
  // A real child process (so PATH is the command's own) running the follow.
  const child = spawn(process.execPath, [CLI, "issues", "-f"], {
    cwd: repo,
    env: { ...process.env, PATH: bin },
  });
  let out = "";
  child.stdout?.on("data", (d) => (out += d));
  try {
    for (let i = 0; i < 100 && (out.match(/github issues — znation\/proj/g) ?? []).length < 2; i++) await sleep(100);
    const frames = out.split("\n\n").filter((f) => f.trim() !== "");
    assert.ok(frames.length >= 2, `the follow repainted at least two frames (got ${JSON.stringify(out.slice(0, 200))})`);
    assert.equal(maskAges(frames[0]!.trim()), maskAges(oneShot.stdout.trim()), "the frame is the one-shot read's list");
  } finally {
    child.kill("SIGKILL");
    await new Promise<void>((resolve) => child.once("close", () => resolve()));
  }
  assert.ok(!fs.existsSync(calls), "the follow never invoked gh");
});
