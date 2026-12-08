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
import { cli } from "./helpers/cli-harness.js";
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

// The spawn-path arms below are the plugin's parser surface: usage and contract refusals exit 2
// with the error document, the not-a-checkout answer exits 0, and test-notify answers its one
// value. A watch that would actually follow is never spawned here — it never exits on its own.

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
