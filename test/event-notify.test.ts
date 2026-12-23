import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defaultSchedule, NOTIFY_EVENT_TYPES, NOTIFY_MIN_GAP_MS, newNotifier, notifyCommandEnv, isNotifyFailure, notifyExitWarning, notifyTeamDown } from "../src/events/event-notify.js";
import { TUMWATER_SOURCE, logEvent, subscribeEvents } from "../src/events/events.js";
import { formatEvent } from "../src/events/event-format.js";
import { defaultConfig, loadConfig } from "../src/config/config.js";
import { validateConfig } from "../src/config/config-validation.js";
import { setConfigKey } from "../src/config/config-write.js";
import { tmpdir, writeConfig } from "./fixtures/repo-fixtures.js";
import { sleep, waitFor } from "./helpers/wait.js";
import { captureStderr } from "./helpers/exit-capture.js";
import { errorMessage } from "../src/text/text.js";

// Tests for src/events/event-notify.ts — the operator notify hook: the `notify` shell command the
// orchestrator runs on the allowlisted notable events. The command is real (a shell
// echo appending its env to a temp file), so the spawn path, its env vars, the per-type
// throttle, and the live-update path are all exercised end to end; nothing here calls a model.

/** A command that appends `TYPE|ROLE|MESSAGE` to `out` — the recording end every spawn test
 * reads back. The vars are double-quoted so messages with spaces survive the shell whole. */
function recorderCommand(out: string): string {
  return `echo "$TUMWATER_EVENT_TYPE|$TUMWATER_EVENT_SOURCE|$TUMWATER_EVENT_MESSAGE" >> ${out}`;
}

function recordedLines(out: string): string[] {
  try {
    return fs.readFileSync(out, "utf8").split("\n").filter((line) => line !== "");
  } catch {
    return [];
  }
}

function parseLine(line: string): { type: string; source: string; message: string } {
  const parts = line.split("|");
  return { type: parts[0] ?? "", source: parts[1] ?? "", message: parts.slice(2).join("|") };
}

test("NOTIFY_EVENT_TYPES and NOTIFY_MIN_GAP_MS stay pinned to the planned allowlist and gap", () => {
  // Pinned to the literals, not recomputed: a recomputation would pass even if the values
  // drifted (the same pinning convention as eventsRotationLabel's rotation phrase).
  assert.deepEqual(
    NOTIFY_EVENT_TYPES,
    [
      "budget_warning",
      "role_cap_warning",
      "budget_paused",
      "budget_fallback",
      "role_streak_paused",
      "role_cap_paused",
      "disk_low",
      "rate_limit_hold",
      "main_red_hold",
      "remote_ci_failed",
      "merge_failed",
      "review_dropped",
      "restart_blocked",
      "question_posted",
      "entry_refused",
      "github_issues_unavailable",
      "supervisor_exit",
    ],
  );
  assert.ok(
    !(NOTIFY_EVENT_TYPES as readonly string[]).includes("budget_resumed"),
    "a resume is good news; the paused page is the actionable one",
  );
  assert.ok(
    !(NOTIFY_EVENT_TYPES as readonly string[]).includes("role_cap_resumed"),
    "a resume is good news; the paused page is the actionable one",
  );
  assert.ok(
    !(NOTIFY_EVENT_TYPES as readonly string[]).includes("subscription_window_reset"),
    "window events are legacy-render-only — a window lift pages nothing",
  );
  assert.equal(NOTIFY_MIN_GAP_MS, 60_000);
});

test("notifyCommandEnv carries exactly the three TUMWATER_EVENT_* keys with their values", () => {
  const env = notifyCommandEnv("budget_paused", "feature", "m");
  const eventKeys = Object.fromEntries(
    Object.entries(env).filter(([key]) => key.startsWith("TUMWATER_EVENT_")),
  );
  assert.deepEqual(eventKeys, {
    TUMWATER_EVENT_TYPE: "budget_paused",
    TUMWATER_EVENT_SOURCE: "feature",
    TUMWATER_EVENT_MESSAGE: "m",
  });
});

test("an allowlisted event spawns the notify command once with the three env vars set", async () => {
  const root = tmpdir();
  const out = path.join(root, "notify-out.txt");
  const notifier = newNotifier(root);
  notifier.update({ notify: recorderCommand(out) });
  try {
    const event = logEvent(root, { source: "feature", type: "budget_paused" });
    await waitFor(() => recordedLines(out).length === 1, "one recorded line");
    const line = parseLine(recordedLines(out)[0] ?? "");
    assert.equal(line.type, "budget_paused");
    assert.equal(line.source, "feature");
    assert.equal(line.message, formatEvent(event));
    // One event, one spawn: the burst-suppression contract the throttle exists for holds even
    // without a second event to suppress.
    await sleep(300);
    assert.equal(recordedLines(out).length, 1);
  } finally {
    notifier.dispose();
  }
});

test("a budget_fallback event spawns the notify command with the over-cap model line", async () => {
  const root = tmpdir();
  const out = path.join(root, "notify-out.txt");
  const notifier = newNotifier(root);
  notifier.update({ notify: recorderCommand(out) });
  try {
    const event = logEvent(root, {
      source: TUMWATER_SOURCE,
      type: "budget_fallback",
      spentUsd: 50,
      capUsd: 50,
      provider: "omlx",
      model: "free-model",
    });
    await waitFor(() => recordedLines(out).length === 1, "one recorded line");
    const line = parseLine(recordedLines(out)[0] ?? "");
    assert.equal(line.type, "budget_fallback");
    assert.equal(line.source, TUMWATER_SOURCE);
    assert.equal(line.message, formatEvent(event));
    // The fact that distinguishes this page from the pause: the team kept running, on the
    // free model the event names.
    assert.ok(line.message.includes("over-cap model"), `unexpected message: ${line.message}`);
    assert.ok(line.message.includes("roles continue on omlx/free-model"), `unexpected message: ${line.message}`);
  } finally {
    notifier.dispose();
  }
});

test("a review_dropped event spawns the notify command once with the dropped-review line", async () => {
  const root = tmpdir();
  const out = path.join(root, "notify-out.txt");
  const notifier = newNotifier(root);
  notifier.update({ notify: recorderCommand(out) });
  try {
    const event = logEvent(root, {
      source: "reviewer",
      type: "review_dropped",
      commit: "abcdef1234567890abcdef1234567890abcdef12",
      summary: "tighten the merge gate",
      reason: "the review run failed three times",
    });
    await waitFor(() => recordedLines(out).length === 1, "one recorded line");
    const line = parseLine(recordedLines(out)[0] ?? "");
    assert.equal(line.type, "review_dropped");
    assert.equal(line.source, "reviewer");
    assert.equal(line.message, formatEvent(event));
    // The fact that distinguishes this page: the review safety net is gone on a change that
    // already merged, and only a human can put it back.
    assert.ok(line.message.includes("review dropped for abcdef12"), `unexpected message: ${line.message}`);
    assert.ok(line.message.includes("after repeated failures"), `unexpected message: ${line.message}`);
    assert.ok(
      line.message.includes("(commit stays on main unreviewed)"),
      `unexpected message: ${line.message}`,
    );
  } finally {
    notifier.dispose();
  }
});

test("a posted question spawns the notify command once with the posting role and rendered line", async () => {
  const root = tmpdir();
  const out = path.join(root, "notify-out.txt");
  const notifier = newNotifier(root);
  notifier.update({ notify: recorderCommand(out) });
  try {
    const event = logEvent(root, { source: "feature", type: "question_posted", question: "Which storage?" });
    await waitFor(() => recordedLines(out).length === 1, "one recorded line");
    const line = parseLine(recordedLines(out)[0] ?? "");
    assert.equal(line.type, "question_posted");
    assert.equal(line.source, "feature");
    assert.equal(line.message, formatEvent(event));
    assert.ok(line.message.includes("question posted: Which storage?"), `unexpected message: ${line.message}`);
  } finally {
    notifier.dispose();
  }
});

test("a main_red_hold spawns the notify command once with the harness role and the red-main line", async () => {
  const root = tmpdir();
  const out = path.join(root, "notify-out.txt");
  const notifier = newNotifier(root);
  notifier.update({ notify: recorderCommand(out) });
  try {
    logEvent(root, { source: TUMWATER_SOURCE, type: "main_red_hold", sha: "abc1234", script: "test", message: "main abc1234 is red (test: x) — code merges blocked until main is green" });
    await waitFor(() => recordedLines(out).length === 1, "one recorded line");
    const line = parseLine(recordedLines(out)[0] ?? "");
    assert.equal(line.type, "main_red_hold");
    assert.equal(line.source, "tumwater");
    assert.ok(line.message.includes(" main ") && line.message.includes("is red"), `unexpected message: ${line.message}`);
  } finally {
    notifier.dispose();
  }
});

test("a rate_limit_hold event spawns the notify command once with the provider-limit hold line", async () => {
  const root = tmpdir();
  const out = path.join(root, "notify-out.txt");
  const notifier = newNotifier(root);
  notifier.update({ notify: recorderCommand(out) });
  try {
    const event = logEvent(root, {
      source: TUMWATER_SOURCE,
      type: "rate_limit_hold",
      provider: "deepinfra",
      kind: "rate-limit",
      roles: ["feature", "bugfix"],
      holdMs: 120_000,
      escalation: 0,
    });
    await waitFor(() => recordedLines(out).length === 1, "one recorded line");
    const line = parseLine(recordedLines(out)[0] ?? "");
    assert.equal(line.type, "rate_limit_hold");
    assert.equal(line.source, "tumwater");
    assert.equal(line.message, formatEvent(event));
    // The fact that distinguishes this page: the provider's roles start no new runs until the
    // hold re-opens — the line names the hit roles, the provider scope and the hold's length.
    assert.ok(line.message.includes("waiting: provider limit"), `unexpected message: ${line.message}`);
    assert.ok(line.message.includes("feature, bugfix"), `unexpected message: ${line.message}`);
    assert.ok(line.message.includes("for 2m"), `unexpected message: ${line.message}`);
  } finally {
    notifier.dispose();
  }
});

test("non-allowlisted events spawn nothing, and an absent or empty notify disables the hook", async () => {
  const root = tmpdir();
  const out = path.join(root, "notify-out.txt");
  const notifier = newNotifier(root);
  notifier.update({ notify: recorderCommand(out) });
  try {
    logEvent(root, { source: "feature", type: "run_end", run: 1, result: "no_change" });
    logEvent(root, { source: TUMWATER_SOURCE, type: "warning", message: "not page-worthy" });
    logEvent(root, { source: "feature", type: "merge_done" });
    logEvent(root, { source: TUMWATER_SOURCE, type: "subscription_window_reset", windowType: "five_hour", backend: "claude" });
    logEvent(root, { source: TUMWATER_SOURCE, type: "subscription_window_limited", windowType: "five_hour", resetsAt: Date.now() + 3_600_000, backend: "claude" });
    logEvent(root, { source: TUMWATER_SOURCE, type: "budget_resumed", spentUsd: 0, capUsd: 50 });
    logEvent(root, { source: TUMWATER_SOURCE, type: "role_cap_resumed", role: "feature" });
    await sleep(400);
    assert.equal(recordedLines(out).length, 0, "off-allowlist events must spawn nothing");
    // Empty string means off — the same disabled state as an absent key.
    notifier.update({ notify: "" });
    logEvent(root, { source: "feature", type: "budget_paused" });
    await sleep(400);
    assert.equal(recordedLines(out).length, 0, "an empty notify must spawn nothing");
  } finally {
    notifier.dispose();
  }
});

/** A schedule stub for newNotifier: records `(fn, delayMs)` and hands back a cancel spy. */
function capturingSchedule(): {
  schedule: (fn: () => void, delayMs: number) => () => void;
  scheduled: { fn: () => void; delayMs: number; cancelled: boolean }[];
} {
  const scheduled: { fn: () => void; delayMs: number; cancelled: boolean }[] = [];
  return {
    scheduled,
    schedule: (fn, delayMs) => {
      const item = { fn, delayMs, cancelled: false };
      scheduled.push(item);
      return () => {
        item.cancelled = true;
      };
    },
  };
}

test("the throttle suppresses same-type events within the gap, per type", async () => {
  const root = tmpdir();
  const out = path.join(root, "notify-out.txt");
  // An injected clock (newNotifier's test seam) on the real 60 s gap: "inside the gap" is a
  // statement about the clock, not about how fast the host runs. A wall-clock 50 ms gap read
  // the synchronous shell spawn between two back-to-back events as the gap elapsing whenever
  // the host was loaded, and the second event paged (4 of 24 parallel runs, 2026-10-01).
  let clock = 1_000_000;
  const { schedule, scheduled } = capturingSchedule();
  const notifier = newNotifier(root, NOTIFY_MIN_GAP_MS, () => clock, schedule);
  notifier.update({ notify: recorderCommand(out) });
  try {
    logEvent(root, { source: "feature", type: "budget_paused" });
    clock += NOTIFY_MIN_GAP_MS - 1;
    logEvent(root, { source: "feature", type: "budget_paused" });
    await waitFor(() => recordedLines(out).length === 1, "the first spawn");
    assert.equal(scheduled.length, 1, "the in-gap event registers one held flush");
    assert.equal(scheduled[0]?.delayMs, 1, "the flush fires when the gap ends: 1 ms after an event at gap - 1");
    clock += 1; // exactly one gap after the first spawn
    logEvent(root, { source: "feature", type: "budget_paused" });
    await waitFor(() => recordedLines(out).length >= 2, "the post-gap spawn");
    // A second spawn that escaped the throttle would have been started before the post-gap
    // one, so it has had at least as long to land: two lines means it was suppressed.
    await sleep(100);
    assert.equal(recordedLines(out).length, 2, "the same-type event inside the gap must be suppressed");
    // Per-type keying: a merge_failed right after the budget_paused page spawns on its own —
    // one type's throttle never suppresses another's.
    logEvent(root, { source: "feature", type: "merge_failed" });
    await waitFor(() => recordedLines(out).some((l) => parseLine(l).type === "merge_failed"), "the other-type spawn");
    // An in-gap event is held, and running its scheduled flush pages it.
    const before = recordedLines(out).filter((l) => parseLine(l).type === "budget_paused").length;
    logEvent(root, { source: "feature", type: "budget_paused" });
    assert.equal(scheduled.length, 2);
    scheduled[1]!.fn();
    await waitFor(() => recordedLines(out).filter((l) => parseLine(l).type === "budget_paused").length === before + 1, "the flushed page");
  } finally {
    notifier.dispose();
  }
});

test("a held burst pages the newest event with a count when the gap ends, and the bound holds after", async () => {
  const root = tmpdir();
  const out = path.join(root, "notify-out.txt");
  let clock = 1_000_000;
  const { schedule, scheduled } = capturingSchedule();
  const notifier = newNotifier(root, NOTIFY_MIN_GAP_MS, () => clock, schedule);
  notifier.update({ notify: recorderCommand(out) });
  try {
    for (const question of ["A", "B", "C"]) {
      logEvent(root, { source: "feature", type: "question_posted", question });
      clock += 1;
    }
    assert.equal(scheduled.length, 1, "three events in one gap register one flush");
    await waitFor(() => recordedLines(out).length === 1, "the first page");
    assert.match(recordedLines(out)[0]!, /A/);
    clock += NOTIFY_MIN_GAP_MS;
    scheduled[0]!.fn();
    await waitFor(() => recordedLines(out).length === 2, "the flushed page");
    const flushed = recordedLines(out)[1]!;
    assert.match(flushed, /C/);
    assert.ok(flushed.endsWith("(and 1 more question_posted event(s) in the same minute; `tumwater logs` lists them)"), flushed);
    // After the flush the gap restarts: the next event is held again, not spawned.
    logEvent(root, { source: "feature", type: "question_posted", question: "D" });
    assert.equal(scheduled.length, 2);
    await sleep(100);
    assert.equal(recordedLines(out).length, 2);
  } finally {
    notifier.dispose();
  }
});

test("dispose pages a held event and cancels its timer; with nothing held it spawns nothing", async () => {
  const root = tmpdir();
  const out = path.join(root, "notify-out.txt");
  const { schedule, scheduled } = capturingSchedule();
  const notifier = newNotifier(root, NOTIFY_MIN_GAP_MS, () => 1_000_000, schedule);
  notifier.update({ notify: recorderCommand(out) });
  logEvent(root, { source: "feature", type: "merge_failed" });
  logEvent(root, { source: "feature", type: "merge_failed" });
  await waitFor(() => recordedLines(out).length === 1, "the first page");
  notifier.dispose();
  assert.equal(scheduled[0]!.cancelled, true);
  await waitFor(() => recordedLines(out).length === 2, "the held page at dispose");

  const idle = newNotifier(root, NOTIFY_MIN_GAP_MS, () => 1_000_000, schedule);
  idle.update({ notify: recorderCommand(out) });
  idle.dispose();
  await sleep(100);
  assert.equal(recordedLines(out).length, 2);
});

test("a held event whose flush runs after notify is cleared spawns nothing", async () => {
  const root = tmpdir();
  const out = path.join(root, "notify-out.txt");
  const { schedule, scheduled } = capturingSchedule();
  const notifier = newNotifier(root, NOTIFY_MIN_GAP_MS, () => 1_000_000, schedule);
  notifier.update({ notify: recorderCommand(out) });
  try {
    logEvent(root, { source: "feature", type: "merge_failed" });
    logEvent(root, { source: "feature", type: "merge_failed" });
    await waitFor(() => recordedLines(out).length === 1, "the first page");
    notifier.update({ notify: "" });
    scheduled[0]!.fn();
    await sleep(100);
    assert.equal(recordedLines(out).length, 1);
  } finally {
    notifier.dispose();
  }
});

test("validateConfig rejects a non-string notify, accepts empty and command strings, and config set/get round-trips", () => {
  assert.match(
    (() => {
      try {
        validateConfig({ notify: 5 });
        return "validateConfig did not throw";
      } catch (err) {
        return errorMessage(err);
      }
    })(),
    /notify must be a string/,
  );
  assert.doesNotThrow(() => validateConfig({ notify: "" }));
  assert.doesNotThrow(() => validateConfig({ notify: "osascript -e 'display notification \"$TUMWATER_EVENT_MESSAGE\"'" }));
  assert.doesNotThrow(() => validateConfig(defaultConfig()));

  // The CLI round-trip: membership in TOP_LEVEL_KEYS makes `config set notify <cmd>` work and
  // `config get notify` read it back — the command string needs no JSON quoting (setConfigKey
  // keeps a non-JSON literal as the string it is).
  const root = tmpdir();
  writeConfig(root, defaultConfig());
  const result = setConfigKey(root, "notify", "curl -X POST https://example.test/hook");
  assert.ok(result.ok, `setConfigKey failed: ${result.ok ? "" : result.error}`);
  assert.equal(loadConfig(root).notify, "curl -X POST https://example.test/hook");
  assert.ok(setConfigKey(root, "notify", "").ok, "an empty string must be settable (it means off)");
  assert.equal(loadConfig(root).notify, "");
});

test("validateConfig rejects a whitespace-only notify with its own sentence and keeps empty as off", () => {
  assert.match(
    (() => {
      try {
        validateConfig({ notify: "   " });
        return "validateConfig did not throw";
      } catch (err) {
        return errorMessage(err);
      }
    })(),
    /notify must not be whitespace-only/,
  );
  assert.doesNotThrow(() => validateConfig({ notify: "" }));

  // The operator's own write path refuses through the same gate (writeConfigMutation validates
  // the merged candidate before writing): `config set notify "   "` fails naming the problem and
  // leaves the file untouched.
  const root = tmpdir();
  writeConfig(root, defaultConfig());
  const result = setConfigKey(root, "notify", "   ");
  assert.equal(result.ok, false, "a whitespace-only notify must be refused");
  if (!result.ok) assert.match(result.error, /whitespace-only/);
  assert.equal(loadConfig(root).notify, undefined);
});

test("a notify command whose spawn fails logs one warning and does not throw out of the listener", async () => {
  const root = tmpdir();
  const warnings: string[] = [];
  const off = subscribeEvents((event) => {
    if (event.type === "warning" && typeof event.message === "string") warnings.push(event.message);
  });
  // An OS-level spawn failure with shell:true: a command line far past every platform's
  // per-argument limit (Linux caps one argv entry at 128 KiB, macOS at ~1 MiB total), so the
  // exec fails and node's spawn emits `error` even though /bin/sh itself exists.
  const notifier = newNotifier(root);
  notifier.update({ notify: `echo ${"x".repeat(2_000_000)}` });
  try {
    logEvent(root, { source: "feature", type: "budget_paused" });
    await waitFor(() => warnings.length > 0, "the spawn-failure warning");
    assert.match(warnings[0] ?? "", /notify command could not start/);
    await sleep(300);
    assert.equal(warnings.length, 1);
  } finally {
    off();
    notifier.dispose();
  }
});

test("notifyExitWarning words a nonzero exit or kill and says nothing for a clean exit", () => {
  assert.equal(notifyExitWarning("merge_failed", 0, null), undefined);
  const missing = notifyExitWarning("budget_paused", 127, null) ?? "";
  for (const part of ["code 127", "command not found", "budget_paused", "tumwater notify --test"]) {
    assert.ok(missing.includes(part), part);
  }
  // sh's 126 (found but not executable) gets the same gloss as 127, so a chmod-less or
  // directory notify command names its fix instead of a bare exit code.
  const notExec = notifyExitWarning("merge_failed", 126, null) ?? "";
  for (const part of ["code 126", "found but not executable"]) {
    assert.ok(notExec.includes(part), part);
  }
  const three = notifyExitWarning("merge_failed", 3, null) ?? "";
  assert.match(three, /code 3/);
  assert.doesNotMatch(three, /command not found/);
  assert.doesNotMatch(three, /not executable/);
  assert.match(notifyExitWarning("merge_failed", null, "SIGKILL") ?? "", /SIGKILL/);
});

test("a notify hook that exits nonzero logs one warning naming the paged type", async () => {
  for (const [notify, pattern] of [
    ["exit 3", /exited with code 3 paging budget_paused/],
    ["tumwater-no-such-command-xyz", /code 127 \(command not found\)/],
  ] as const) {
    const root = tmpdir();
    const warnings: string[] = [];
    const off = subscribeEvents((event) => {
      if (event.type === "warning" && typeof event.message === "string") warnings.push(event.message);
    });
    const notifier = newNotifier(root);
    notifier.update({ notify });
    try {
      logEvent(root, { source: "feature", type: "budget_paused" });
      await waitFor(() => warnings.some((w) => pattern.test(w)), `the exit warning for ${notify}`);
      await sleep(200);
      assert.equal(warnings.length, 1);
    } finally {
      off();
      notifier.dispose();
    }
  }
});

test("a notify hook that exits 0 records its line and logs no warning", async () => {
  const root = tmpdir();
  const out = path.join(root, "out.txt");
  const warnings: string[] = [];
  const off = subscribeEvents((event) => {
    if (event.type === "warning" && typeof event.message === "string") warnings.push(event.message);
  });
  const notifier = newNotifier(root);
  notifier.update({ notify: recorderCommand(out) });
  try {
    logEvent(root, { source: "feature", type: "budget_paused" });
    await waitFor(() => recordedLines(out).length > 0, "the recorded line");
    await sleep(300);
    assert.deepEqual(warnings, []);
  } finally {
    off();
    notifier.dispose();
  }
});

test("a spawn-failure warning whose event write throws falls back to stderr, not an uncaught throw", async () => {
  // The async child `error` handler reports through warnEvent. That write can fail later in
  // the process's life (the disk fills, .tumwater/log is replaced); a throw out of a Node
  // `'error'` listener is an uncaught exception, so the reporting failure would kill the
  // team. Sabotage the feed after the triggering event is written but before the warning —
  // see the poison subscriber below — and watch where the failure goes.
  const root = tmpdir();
  const stderr = captureStderr();
  // Subscribe the poison before the notifier so the listener loop poisons the feed after the
  // triggering event is written but before the notifier spawns: whatever the child error's
  // timing (synchronous inside spawn or a later run), the warning's write meets a root that
  // is now a regular file, so it cannot create .tumwater/log under it.
  const offPoison = subscribeEvents((e) => {
    if (e.type !== "budget_paused") return;
    fs.rmSync(root, { recursive: true, force: true });
    fs.writeFileSync(root, "");
  });
  const notifier = newNotifier(root);
  try {
    // A command line past every platform's per-argument limit makes node emit `error`.
    notifier.update({ notify: `echo ${"x".repeat(2_000_000)}` });
    logEvent(root, { source: "feature", type: "budget_paused" });
    await waitFor(
      () => stderr.err().includes('notify command could not start'),
      "the stderr fallback for the unwritable warning",
    );
    assert.match(
      stderr.err(),
      /warning log unwritable/,
      "the fallback names why the event log could not take the warning",
    );
  } finally {
    offPoison();
    stderr.restore();
    notifier.dispose();
  }
});

test("setting notify live takes effect on the next update(liveConfig) poll, no restart", async () => {
  const root = tmpdir();
  const out = path.join(root, "notify-out.txt");
  const notifier = newNotifier(root);
  try {
    logEvent(root, { source: "feature", type: "budget_paused" });
    await sleep(400);
    assert.equal(recordedLines(out).length, 0, "no command configured yet — nothing spawns");
    // What the orchestrator's poll loop does with each freshly reloaded config.
    notifier.update({ notify: recorderCommand(out) });
    logEvent(root, { source: "feature", type: "budget_paused" });
    await waitFor(() => recordedLines(out).length === 1, "the post-update spawn");
  } finally {
    notifier.dispose();
  }
});

test("notifyTeamDown runs the configured hook once with the supervisor_exit line", async () => {
  const root = tmpdir("notify-team-down-");
  const out = path.join(root, "out.txt");
  writeConfig(root, { ...defaultConfig(), notify: recorderCommand(out) });
  const event = { source: "tumwater", type: "supervisor_exit" as const, generation: 2, code: 1, ts: Date.now() };
  notifyTeamDown(root, event);
  await waitFor(() => recordedLines(out).length === 1, "one recorded line");
  const rec = parseLine(recordedLines(out)[0]!);
  assert.equal(rec.type, "supervisor_exit");
  assert.equal(rec.source, "tumwater");
  assert.equal(rec.message, formatEvent(event));
});

test("notifyTeamDown returns silently without a usable notify command", async () => {
  const event = { source: "tumwater", type: "supervisor_exit" as const, generation: 1, code: 1, ts: Date.now() };
  const missing = tmpdir("notify-team-down-missing-");
  const invalid = tmpdir("notify-team-down-invalid-");
  fs.writeFileSync(path.join(invalid, "tumwater.json"), "{ not json");
  const absent = tmpdir("notify-team-down-absent-");
  writeConfig(absent, defaultConfig());
  for (const root of [missing, invalid, absent]) {
    const out = path.join(root, "out.txt");
    assert.doesNotThrow(() => notifyTeamDown(root, event));
    await sleep(150);
    assert.deepEqual(recordedLines(out), []);
  }
});

test("isNotifyFailure holds for each failure shape and nothing else", () => {
  const warning = (message: string) => ({ ts: 1, source: "tumwater", type: "warning" as const, message });
  assert.ok(isNotifyFailure(warning(notifyExitWarning("merge_failed", 3, null) ?? "")));
  assert.ok(isNotifyFailure(warning(notifyExitWarning("merge_failed", null, "SIGKILL") ?? "")));
  assert.ok(isNotifyFailure(warning("notify command could not start: spawn ENOENT")));
  assert.ok(!isNotifyFailure({ ...warning("notify command exited with code 1"), source: "feature" }));
  assert.ok(!isNotifyFailure({ ...warning("notify command exited with code 1"), type: "run_start" }));
  assert.ok(!isNotifyFailure(warning("something else")));
});

// The three tests below pin defaultSchedule, the production scheduler behind the gap gate's
// `schedule` seam (newNotifier's default, runPaseoWatch's options.schedule default). The
// notifier and watch tests above pass a capturing stub instead, so without these the real
// helper — its delay, its cancel, and its unref — is exercised by no test. The unref rule is
// the one a plain timer cannot show in-process: the third test spends a spawned child to watch
// the process exit while the held timer is still pending.

test("defaultSchedule runs the held fn no earlier than the delay", async () => {
  let firedAfterMs = -1;
  const start = Date.now();
  defaultSchedule(() => {
    firedAfterMs = Date.now() - start;
  }, 40);
  await waitFor(() => firedAfterMs >= 0, "the held flush fires", 5_000);
  // The delay is the contract's argument: a timer that ignored it (or read 0) would fire in
  // ~1 ms and fail this floor. The floor sits 5 ms under the delay, not on it: Node's timer
  // clock truncates the start to a whole ms, so setTimeout(40) can measure 39 ms against a
  // Date.now() taken just before the call — a rounding artifact, not an early fire.
  assert.ok(firedAfterMs >= 35, `the held fn fired after ${firedAfterMs} ms, well under the 40 ms delay`);
});

test("defaultSchedule's cancel stops the held fn from firing", async () => {
  let fired = 0;
  const cancel = defaultSchedule(() => {
    fired++;
  }, 100);
  cancel();
  // Past the delay plus margin: a cancelled timer never runs, so this is a race-free zero.
  await sleep(200);
  assert.equal(fired, 0, "a cancelled page never runs");
});

test("defaultSchedule's timer is unref'd: a held page does not keep a process alive", () => {
  // The built module, resolved from this test's own location — the same dist path the suite
  // runs. The child schedules a 5 s held page and then has nothing left: if the timer were
  // ref'd the loop would stay alive to 5 s and print FIRED; the 3 s spawn timeout bounds the
  // broken shape, so a regression fails here instead of hanging the suite.
  const modulePath = fileURLToPath(new URL("../src/events/event-notify.js", import.meta.url));
  const script = `import(${JSON.stringify(modulePath)}).then(({ defaultSchedule }) => {
    defaultSchedule(() => console.log("FIRED"), 5_000);
    console.log("SCHEDULED");
  });`;
  const start = Date.now();
  const r = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", timeout: 3_000 });
  const elapsed = Date.now() - start;
  assert.equal(r.status, 0, `the child exited clean (status ${r.status}, signal ${r.signal})`);
  assert.ok(elapsed < 2_000, `the child exited in ${elapsed} ms, not held to the 5 s delay`); // timing-bound-ok: boundedness contract — an unref'd timer must let the child exit at once; 2 s sits far under the 5 s hold
  assert.ok(r.stdout.includes("SCHEDULED"), "the child scheduled the held page");
  assert.ok(!r.stdout.includes("FIRED"), "the held page never ran: the timer did not hold the loop");
});
