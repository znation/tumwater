/** test/paseo-watch.test.ts — the CLI side of the Paseo notify route (PLANS.md part 3a/13):
 * `tumwater paseo watch` follows a checkout's events log and prints one JSON line per
 * notify-worthy event through the orchestrator notifier's own per-type gap, `--since` replays a
 * capped backlog, the watch ends with exit 0 when stdin closes or the checkout's tumwater.json
 * goes away, and `tumwater paseo test-notify`'s event reaches a running watcher. The in-process
 * tests drive `runPaseoWatch` through its seams (an injected clock, scheduler, sink and stdin);
 * the contract-error and answer arms spawn the built CLI like the other `paseo` tests. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PassThrough } from "node:stream";
import { NOTIFY_EVENT_TYPES, NOTIFY_MIN_GAP_MS } from "../src/events/event-notify.js";
import { TUMWATER_SOURCE } from "../src/events/events.js";
import { eventsLogPath, configPath } from "../src/paths.js";
import { appendPaseoNotifyTest } from "../src/paseo/paseo-notify-test.js";
import {
  PASEO_WATCH_CURSOR_GAP_MS,
  PASEO_WATCH_REPLAY_MAX_LINES,
  PASEO_WATCH_REPLAY_MAX_MS,
  runPaseoWatch,
  type PaseoWatchOptions,
} from "../src/paseo/paseo-watch.js";
import {
  PASEO_NOTIFY_TEST_EVENT_TYPE,
  cutAtWord,
  isPaseoNotifyWorthy,
  paseoNotifyLine,
} from "../src/paseo/paseo-notify-line.js";
import { watchCardsForEvent } from "../src/acp/acp-feed.js";
import { cli, spawnCli, exitCode } from "./helpers/cli-harness.js";
import { tmpdir, initializedRepo } from "./fixtures/repo-fixtures.js";
import { waitFor } from "./helpers/wait.js";

/** The captured-schedule seam the event-notify tests use: the delay and the cancel flag are the
 * assertions, the flush fires on demand. */
function capturingSchedule(): {
  schedule: (fn: () => void, delayMs: number) => () => void;
  scheduled: { fn: () => void; delayMs: number; cancelled: boolean }[];
} {
  const scheduled: { fn: () => void; delayMs: number; cancelled: boolean }[] = [];
  return {
    schedule: (fn, delayMs) => {
      const entry = { fn, delayMs, cancelled: false };
      scheduled.push(entry);
      return () => {
        entry.cancelled = true;
      };
    },
    scheduled,
  };
}

/** One started watch plus its seams: append events, read the parsed output lines, end it. */
interface WatchHarness {
  lines: Record<string, unknown>[];
  notifyLines: () => Record<string, unknown>[];
  stdin: PassThrough;
  done: Promise<number>;
  end(): Promise<number>;
}

function startWatch(
  root: string,
  extra: Omit<PaseoWatchOptions, "write" | "stdin" | "followIntervalMs" | "configPollMs"> = {},
): WatchHarness {
  const stdin = new PassThrough();
  const lines: Record<string, unknown>[] = [];
  const done = runPaseoWatch(
    { toplevel: root },
    {
      ...extra,
      followIntervalMs: 10,
      configPollMs: 10,
      write: (line) => void lines.push(JSON.parse(line) as Record<string, unknown>),
      stdin,
    },
  );
  return {
    lines,
    notifyLines: () => lines.filter((l) => l.kind === "notify"),
    stdin,
    done,
    end: () => {
      stdin.end();
      return done;
    },
  };
}

/** Append one event to the log with an explicit ts (the replay tests need stamps `logEvent`'s
 * own `Date.now()` cannot give) and any event-specific extra fields (`message`, `summary`, …). */
function appendRawEvent(root: string, ts: number, type: string, extra: Record<string, unknown> = {}): void {
  const file = eventsLogPath(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify({ ts, source: TUMWATER_SOURCE, type, ...extra }) + "\n");
}

test("the notify-worthy set is the allowlist plus the test event, and nothing else", () => {
  for (const type of NOTIFY_EVENT_TYPES) assert.ok(isPaseoNotifyWorthy(type), type);
  assert.ok(isPaseoNotifyWorthy(PASEO_NOTIFY_TEST_EVENT_TYPE));
  assert.ok(!isPaseoNotifyWorthy("wake"));
  assert.ok(!isPaseoNotifyWorthy("warning"));
});

test("cutAtWord keeps a short text whole and cuts long ones on a space under the bound", () => {
  assert.equal(cutAtWord("short", 10), "short");
  assert.equal(cutAtWord("one two three", 8), "one two…");
  assert.ok(cutAtWord("x".repeat(600), 500).length <= 500);
});

test("paseoNotifyLine maps a listed event and refuses an unlisted one", () => {
  const event = { ts: 123, source: "feature", type: "merge_failed" as const, summary: "s" };
  const line = paseoNotifyLine(event, "proj", "/repo/proj");
  assert.ok(line !== undefined);
  assert.equal(line.type, "merge_failed");
  assert.equal(line.title, "Tumwater · proj: merge failed — the merge slot finished without merging");
  assert.ok(line.body.length <= 500);
  assert.match(line.key ?? "", /^merge_failed:[0-9a-f]{12}:123$/);
  assert.equal(paseoNotifyLine({ ts: 1, source: "feature", type: "wake" }, "p", "/repo/p"), undefined);
});

test("each NOTIFY_EVENT_TYPES event yields one notify line within the title and body bounds", async () => {
  const root = await initializedRepo();
  const watch = startWatch(root);
  try {
    for (const type of NOTIFY_EVENT_TYPES) appendRawEvent(root, Date.now(), type);
    await waitFor(() => watch.notifyLines().length === NOTIFY_EVENT_TYPES.length, "every type paged");
    for (const line of watch.notifyLines()) {
      const title = line.title as string;
      const body = line.body as string;
      assert.ok(title.length <= 160, `title too long: ${title}`);
      assert.ok(body.length <= 500, `body too long: ${body}`);
    }
  } finally {
    assert.equal(await watch.end(), 0);
  }
});

test("a non-listed event yields no notify line", async () => {
  const root = await initializedRepo();
  const watch = startWatch(root);
  try {
    appendRawEvent(root, Date.now(), "wake");
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(watch.notifyLines().length, 0);
  } finally {
    assert.equal(await watch.end(), 0);
  }
});

test("a burst pages once now and one held line at gap end carrying the count, as the notifier pages", async () => {
  const root = await initializedRepo();
  let clock = 1_000_000;
  const { schedule, scheduled } = capturingSchedule();
  const watch = startWatch(root, { minGapMs: NOTIFY_MIN_GAP_MS, now: () => clock, schedule });
  try {
    appendRawEvent(root, clock, "merge_failed");
    await waitFor(() => watch.notifyLines().length === 1, "the page now");
    assert.equal(scheduled.length, 0, "the first event of a gap pages without a held flush");
    // Two events: the in-gap one is held and paged at gap end, with no count (one held event).
    clock += 1;
    appendRawEvent(root, clock, "merge_failed");
    await waitFor(() => scheduled.length === 1, "the held flush registration");
    assert.equal(scheduled[0]?.delayMs, NOTIFY_MIN_GAP_MS - 1);
    clock += NOTIFY_MIN_GAP_MS - 1;
    scheduled[0]?.fn();
    await waitFor(() => watch.notifyLines().length === 2, "the held page");
    assert.ok(!(watch.notifyLines()[1]?.body as string).includes("more "), "one held event carries no count");
    // Three events in one gap: the held page names the count of the others held with it.
    clock += NOTIFY_MIN_GAP_MS;
    appendRawEvent(root, clock, "merge_failed");
    await waitFor(() => watch.notifyLines().length === 3, "the post-gap page now");
    clock += 1;
    appendRawEvent(root, clock, "merge_failed");
    clock += 1;
    appendRawEvent(root, clock, "merge_failed");
    await waitFor(() => scheduled.length === 2, "the second held flush registration");
    clock += NOTIFY_MIN_GAP_MS;
    scheduled[1]?.fn();
    await waitFor(() => watch.notifyLines().length === 4, "the held page with the count");
    const held = watch.notifyLines()[3]?.body as string;
    assert.ok(
      held.endsWith("(and 1 more merge_failed event(s) in the same minute; `tumwater logs` lists them)"),
      held,
    );
  } finally {
    assert.equal(await watch.end(), 0);
  }
});

test("a held burst page cuts a long body to leave room for the count suffix, staying within 500 chars", async () => {
  const root = await initializedRepo();
  let clock = 1_000_000;
  const { schedule, scheduled } = capturingSchedule();
  const watch = startWatch(root, { minGapMs: NOTIFY_MIN_GAP_MS, now: () => clock, schedule });
  try {
    // A long many-word message: the line's own bound cuts it to whole words filling the 500
    // chars, so the held page's count suffix can only fit if the body is cut further to leave
    // the suffix room. (One giant word would hard-cut short and never reach the bound.)
    const long = "ab ".repeat(300).trim();
    appendRawEvent(root, clock, "main_red_hold", { message: long });
    await waitFor(() => watch.notifyLines().length === 1, "the page now");
    clock += 1;
    appendRawEvent(root, clock, "main_red_hold", { message: long });
    await waitFor(() => scheduled.length === 1, "the held flush registration");
    clock += NOTIFY_MIN_GAP_MS - 1;
    scheduled[0]?.fn();
    await waitFor(() => watch.notifyLines().length === 2, "the held page");
    const firstHeld = watch.notifyLines()[1]?.body as string;
    assert.ok(!firstHeld.includes("more "), "one held event carries no count");
    // The event at the gap boundary pages now; the next two fall inside one gap, so the next
    // held page is a counted burst (newest plus a count of one other), and the suffix + cut body
    // must stay within the 500-char bound — the line's 500-char body plus the suffix would
    // exceed it.
    clock += NOTIFY_MIN_GAP_MS;
    appendRawEvent(root, clock, "main_red_hold", { message: long });
    await waitFor(() => watch.notifyLines().length === 3, "the post-gap page now");
    clock += 1;
    appendRawEvent(root, clock, "main_red_hold", { message: long });
    clock += 1;
    appendRawEvent(root, clock, "main_red_hold", { message: long });
    await waitFor(() => scheduled.length === 2, "the second held flush registration");
    clock += NOTIFY_MIN_GAP_MS;
    scheduled[1]?.fn();
    await waitFor(() => watch.notifyLines().length === 4, "the held page with the count");
    const held = watch.notifyLines()[3]?.body as string;
    assert.ok(
      held.endsWith("(and 1 more main_red_hold event(s) in the same minute; `tumwater logs` lists them)"),
      held,
    );
    assert.ok(held.length <= 500, `held body exceeded the 500-char bound: ${held.length}`);
    assert.ok(held.includes("…"), "the cut is marked with the ellipsis, not silently dropped");
  } finally {
    assert.equal(await watch.end(), 0);
  }
});

test("--since replays only newer events, at most 20 lines plus a summary naming the rest", async () => {
  const root = await initializedRepo();
  const now = Date.now();
  const since = now - 60_000;
  // One event older than --since, one older than the 24 h window, 25 newer ones.
  appendRawEvent(root, since - 1000, "merge_failed");
  appendRawEvent(root, now - PASEO_WATCH_REPLAY_MAX_MS - 1000, "merge_failed");
  for (let i = 0; i < 25; i++) appendRawEvent(root, since + i * 1000 + 1, "merge_failed");
  const stdin = new PassThrough();
  const lines: Record<string, unknown>[] = [];
  const done = runPaseoWatch(
    { toplevel: root, sinceMs: since },
    {
      followIntervalMs: 10,
      configPollMs: 10,
      write: (line) => void lines.push(JSON.parse(line) as Record<string, unknown>),
      stdin,
    },
  );
  const notifies = lines.filter((l) => l.kind === "notify");
  assert.equal(notifies.length, PASEO_WATCH_REPLAY_MAX_LINES);
  const summary = lines.find((l) => l.kind === "summary");
  assert.ok(summary !== undefined);
  assert.equal(summary.held, 5);
  stdin.end();
  assert.equal(await done, 0);
});

test("--since skips an event whose stamp is finite but past Date's range", async () => {
  const root = await initializedRepo();
  const now = Date.now();
  const since = now - 60_000;
  appendRawEvent(root, now - 1000, "merge_failed");
  appendRawEvent(root, 1e16, "merge_failed");
  const stdin = new PassThrough();
  const lines: Record<string, unknown>[] = [];
  const done = runPaseoWatch(
    { toplevel: root, sinceMs: since },
    {
      followIntervalMs: 10,
      configPollMs: 10,
      write: (line) => void lines.push(JSON.parse(line) as Record<string, unknown>),
      stdin,
    },
  );
  const notifies = lines.filter((l) => l.kind === "notify");
  assert.equal(notifies.length, 1, "only the usable-stamp event replays");
  assert.ok(!lines.some((l) => l.ts === 1e16), "the corrupt stamp seeds no cursor");
  stdin.end();
  assert.equal(await done, 0);
});

test("the follow loop pages a corrupt-stamp event but seeds no cursor from it — a later usable stamp names the cursor", async () => {
  const root = await initializedRepo();
  const watch = startWatch(root);
  // Appended after the watch starts, so this line reaches onLines through the tail, not the replay.
  appendRawEvent(root, 1e16, "merge_failed");
  await waitFor(() => watch.notifyLines().length === 1, "the corrupt-stamp event pages");
  assert.ok(
    !watch.lines.some((l) => l.kind === "cursor"),
    "the corrupt stamp seeds no cursor before a usable one lands",
  );
  const ts = Date.now();
  appendRawEvent(root, ts, "budget_paused");
  await waitFor(() => watch.lines.some((l) => l.kind === "cursor"), "the first cursor");
  const cursor = watch.lines.find((l) => l.kind === "cursor");
  assert.equal(cursor?.ts, ts, "the cursor names the newest usable instant");
  assert.equal(await watch.end(), 0);
});

test("closing stdin ends the watch with code 0, and the cursor line names the newest event", async () => {
  const root = await initializedRepo();
  const watch = startWatch(root);
  const ts = Date.now();
  appendRawEvent(root, ts, "merge_failed");
  await waitFor(() => watch.lines.some((l) => l.kind === "cursor"), "the first cursor");
  const cursor = watch.lines.find((l) => l.kind === "cursor");
  assert.equal(cursor?.ts, ts);
  // A second event of another type inside the cursor's gap prints no second cursor line.
  appendRawEvent(root, ts + 1, "budget_paused");
  await waitFor(() => watch.notifyLines().length === 2, "the second page");
  assert.equal(watch.lines.filter((l) => l.kind === "cursor").length, 1);
  assert.equal(await watch.end(), 0);
});

test("test-notify makes a running watcher emit a paseo_notify_test line", async () => {
  const root = await initializedRepo();
  const watch = startWatch(root);
  try {
    const event = appendPaseoNotifyTest(root);
    await waitFor(
      () => watch.notifyLines().some((l) => l.type === PASEO_NOTIFY_TEST_EVENT_TYPE),
      "the test-event notify line",
    );
    const line = watch.notifyLines().find((l) => l.type === PASEO_NOTIFY_TEST_EVENT_TYPE);
    assert.equal((line?.title as string).length <= 160, true);
    assert.ok(event.ts > 0);
  } finally {
    assert.equal(await watch.end(), 0);
  }
});

test("the checkout's tumwater.json going away ends the watch with code 0", async () => {
  const root = await initializedRepo();
  const watch = startWatch(root);
  fs.rmSync(configPath(root));
  assert.equal(await watch.done, 0);
});

test("the cursor prints at most once a minute", async () => {
  const root = await initializedRepo();
  let clock = 1_000_000;
  const watch = startWatch(root, { now: () => clock });
  try {
    appendRawEvent(root, clock, "merge_failed");
    await waitFor(() => watch.lines.some((l) => l.kind === "cursor"), "the first cursor");
    clock += PASEO_WATCH_CURSOR_GAP_MS - 1;
    // A second type pages at once (the gap is per type) while the cursor's gap is open.
    appendRawEvent(root, clock, "budget_paused");
    await waitFor(() => watch.notifyLines().length === 2, "the second page");
    assert.equal(watch.lines.filter((l) => l.kind === "cursor").length, 1, "inside the cursor gap");
    clock += 1;
    appendRawEvent(root, clock, "merge_failed");
    await waitFor(() => watch.lines.filter((l) => l.kind === "cursor").length === 2, "the next cursor");
  } finally {
    assert.equal(await watch.end(), 0);
  }
});

// Part 8/13: card lines — a merge, a problem run end, a team pause and a posted question each
// yield one card line whose card matches the card an ACP session with the cards flag sends for
// the same event. A successful non-director run end yields none.

test("the watcher emits card lines for merges, problem runs, team state changes and questions", async () => {
  const root = await initializedRepo();
  const watch = startWatch(root);
  try {
    // A merge event yields a merge card.
    appendRawEvent(root, 1000, "merged", { commit: "abc123def", source: "feature", summary: "fix bug" });
    await waitFor(() => watch.lines.filter((l) => l.kind === "card").length >= 1, "merge card");

    // A problem run end yields a run card.
    appendRawEvent(root, 2000, "run_end", { source: "bugfix", run: 3, result: "error", error: "crash" });
    await waitFor(() => watch.lines.filter((l) => l.kind === "card").length >= 2, "problem run card");

    // A team pause yields a team card.
    appendRawEvent(root, 3000, "team_paused", { reason: "maintenance" });
    await waitFor(() => watch.lines.filter((l) => l.kind === "card").length >= 3, "team card");

    // A posted question yields a question card.
    appendRawEvent(root, 4000, "question_posted", { question: "Should we rename?", position: 2 });
    await waitFor(() => watch.lines.filter((l) => l.kind === "card").length >= 4, "question card");

    // A successful non-director run end yields no card.
    const beforeCount = watch.lines.filter((l) => l.kind === "card").length;
    appendRawEvent(root, 5000, "run_end", { source: "feature", run: 7, result: "merged" });
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(watch.lines.filter((l) => l.kind === "card").length, beforeCount, "no card for successful non-director run");

    // Verify each card matches the expected shape from watchCardsForEvent.
    const cardLines = watch.lines.filter((l) => l.kind === "card");
    assert.equal(cardLines.length, 4);

    // Merge card
    const mergeEv = { ts: 1000, source: "feature", type: "merged" as const, commit: "abc123def", summary: "fix bug" };
    const expectedMerge = watchCardsForEvent(mergeEv);
    assert.equal(expectedMerge.length, 1);
    assert.deepEqual(cardLines[0]?.card, expectedMerge[0]);

    // Problem run card
    const problemEv = { ts: 2000, source: "bugfix", type: "run_end" as const, run: 3, result: "error", error: "crash" };
    const expectedProblem = watchCardsForEvent(problemEv);
    assert.equal(expectedProblem.length, 1);
    assert.deepEqual(cardLines[1]?.card, expectedProblem[0]);

    // Team card
    const teamEv = { ts: 3000, source: "system", type: "team_paused" as const, reason: "maintenance" };
    const expectedTeam = watchCardsForEvent(teamEv);
    assert.equal(expectedTeam.length, 1);
    assert.deepEqual(cardLines[2]?.card, expectedTeam[0]);

    // Question card
    const questionEv = { ts: 4000, source: "feature", type: "question_posted" as const, question: "Should we rename?", position: 2 };
    const expectedQuestion = watchCardsForEvent(questionEv);
    assert.equal(expectedQuestion.length, 1);
    assert.deepEqual(cardLines[3]?.card, expectedQuestion[0]);

    // Verify card ids match the expected format.
    assert.equal((cardLines[0]?.card as { id: string }).id, "merge:abc123def@1000");
    assert.equal((cardLines[0]?.card as { kind: string }).kind, "tumwater-merge");
    assert.equal((cardLines[1]?.card as { kind: string }).kind, "tumwater-run");
    assert.equal((cardLines[1]?.card as { data: { state: string } }).data.state, "failed");
    assert.equal((cardLines[2]?.card as { kind: string }).kind, "tumwater-team");
    assert.equal((cardLines[3]?.card as { kind: string }).kind, "tumwater-question");
  } finally {
    assert.equal(await watch.end(), 0);
  }
});

test("watchCardsForEvent returns a director run_end card at the merges level", () => {
  const ev = { ts: 5000, source: "director", type: "run_end" as const, run: 1, result: "merged", summary: "done" };
  const cards = watchCardsForEvent(ev);
  assert.equal(cards.length, 1);
  assert.equal(cards[0]?.kind, "tumwater-run");
  assert.equal((cards[0] as { data: { state: string } }).data.state, "completed");
});

test("watchCardsForEvent returns no card for a non-problem non-director run_end", () => {
  const ev = { ts: 5000, source: "feature", type: "run_end" as const, run: 7, result: "merged" };
  const cards = watchCardsForEvent(ev);
  assert.equal(cards.length, 0);
});

// The spawn-path arms below are the plugin's parser surface: usage and contract refusals exit 2
// with the error document, the not-a-checkout answer exits 0, and test-notify answers its one
// value. A following watch is spawned only by the signal-ending arm below, which ends with
// exit 0 on SIGTERM and SIGINT — the ending releases stdin's handle (BUGS.md 2026-12-13).

test("paseo watch usage and contract problems exit 2 with the error document", async () => {
  const root = await initializedRepo();
  const noCwd = await cli(tmpdir("paseo-watch-"), "paseo", "watch", "--contract", "1");
  assert.equal(noCwd.code, 2);
  assert.equal(JSON.parse(noCwd.stdout).message, "watch needs --cwd <dir>");
  const badSince = await cli(
    tmpdir("paseo-watch-"),
    "paseo",
    "watch",
    "--contract",
    "1",
    "--cwd",
    root,
    "--since",
    "yesterday",
  );
  assert.equal(badSince.code, 2);
  assert.match(JSON.parse(badSince.stdout).message, /--since needs an ISO timestamp/);
  const badContract = await cli(
    tmpdir("paseo-watch-"),
    "paseo",
    "watch",
    "--contract",
    "2",
    "--cwd",
    root,
  );
  assert.equal(badContract.code, 2);
  assert.equal(JSON.parse(badContract.stdout).error, "contract");
});

test("paseo watch on a directory with no git answers ok: false and exits 0", async () => {
  const plain = tmpdir("paseo-watch-nogit-");
  const res = await cli(plain, "paseo", "watch", "--contract", "1", "--cwd", plain);
  assert.equal(res.code, 0);
  const value = JSON.parse(res.stdout);
  assert.equal(value.ok, false);
  assert.equal(value.message, `${plain} is not a git checkout`);
});

test("paseo test-notify appends the event and answers ok with its ts", async () => {
  const root = await initializedRepo();
  const res = await cli(tmpdir("paseo-test-notify-"), "paseo", "test-notify", "--contract", "1", "--cwd", root);
  assert.equal(res.code, 0);
  const value = JSON.parse(res.stdout);
  assert.equal(value.contract, 1);
  assert.equal(value.ok, true);
  assert.equal(typeof value.ts, "number");
  const logged = fs.readFileSync(eventsLogPath(root), "utf8").trim().split("\n");
  const last = JSON.parse(logged[logged.length - 1] as string);
  assert.equal(last.type, PASEO_NOTIFY_TEST_EVENT_TYPE);
});

test("paseo test-notify usage problems exit 2", async () => {
  const res = await cli(tmpdir("paseo-test-notify-usage-"), "paseo", "test-notify", "--contract", "1");
  assert.equal(res.code, 2);
  assert.equal(JSON.parse(res.stdout).message, "test-notify needs --cwd <dir>");
});

// The signal endings, pinned at the process level: the watch runs the production path (real
// process.stdin, piped by the spawn and held open by this process), so the bug this pins —
// the ending resolving while stdin's ref'd handle kept the process alive — only shows in a
// child. The replay line proves the watch booted, the cursor line proves the follow loop is
// reading, and only then does the signal land.
test("a spawned watch exits 0 on SIGTERM and on SIGINT — the ending releases stdin's handle", async () => {
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    const root = await initializedRepo();
    appendRawEvent(root, Date.now(), PASEO_NOTIFY_TEST_EVENT_TYPE);
    const watch = spawnCli(root, [
      "paseo", "watch", "--contract", "1", "--cwd", root, "--since", "2000-01-01T00:00:00Z",
    ]);
    try {
      await watch.waitFor((out) => out.includes(PASEO_NOTIFY_TEST_EVENT_TYPE), "the watch's replay line", 30_000);
      // Readiness by repeated appends, mirroring docs-cli-paseo's spawnWatch: an append landing
      // before the follow measures its start offset is never delivered, so append every 200 ms
      // until the cursor line prints — a cursor proves the follow is reading (BUGS.md 2026-12-14).
      const append = setInterval(
        () => appendRawEvent(root, Date.now() + 1, PASEO_NOTIFY_TEST_EVENT_TYPE),
        200,
      );
      try {
        await watch.waitFor(
          (out) => out.includes('"kind":"cursor"'),
          "the watch's first followed event — the follow likely never delivered the second append: it landed before the start offset was measured (BUGS.md 2026-12-14)",
          30_000,
        );
      } finally {
        clearInterval(append);
      }
      watch.child.kill(signal);
      const code = await exitCode(watch.child, 10_000);
      assert.equal(code, 0, `${signal} should end the spawned watch with exit 0`);
    } finally {
      watch.kill();
    }
  }
});
