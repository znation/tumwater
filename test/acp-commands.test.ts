/** Part 6's command table and dispatch (src/acp/acp-commands.ts) with the handlers in
 * src/acp/acp-team-commands.ts, src/acp/acp-inbox-commands.ts and src/acp/acp-review-commands.ts
 * driven with injected cores: every command calls its core with the parsed arguments and answers
 * once; bad arguments answer with the
 * CLI's wording and change nothing; the offer set follows the checkout's state; and the mode
 * picker maps stopped/running/paused onto stopTeamNow, the launch and the pause marker. The
 * last two tests drive the server itself (session/set_mode and the session/new command list)
 * over injected controls, in a temp git repository with a tumwater.json. */

import test from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  runAcpCommand,
  applyAcpMode,
  availableCommands,
  availableCommandNames,
  helpText,
  statusText,
  type CommandContext,
  type TeamControlDeps,
} from "../src/acp/acp-commands.js";
import { runAcpServer } from "../src/acp/acp-server.js";
import { inboxHandler } from "../src/acp/acp-inbox-commands.js";
import { reviewsHandler } from "../src/acp/acp-review-commands.js";
import { defaultTeamControlDeps } from "../src/acp/acp-commands.js";
import { requestAbortAll } from "../src/operator/operator-intent.js";
import { scheduleStop, scheduledStopAt, PAUSE_REASON_MAX } from "../src/team/team-state.js";
import { snapshotForStatus } from "../src/status/status-data.js";
import { dieMidWrite } from "./helpers/fs-faults.js";
import { scheduledWakeDir, configPath, roleInboxDir, pausedPath, pausedRolesPath, postReviewPath } from "../src/paths.js";
import { enqueueRolePrompt, queuedFiles } from "../src/inbox/inbox.js";
import { DIRECTOR_PROMPT_MAX_CHARS } from "../src/inbox/inbox-submit.js";
import { cmdPrompt } from "../src/inbox/prompt-commands.js";
import { expectOkAsync as expectOk } from "./helpers/exit-capture.js";
import { DIRECTOR_ROLE } from "../src/roles/roles.js";
import { logEvent } from "../src/events/events.js";
import { writeJsonFile } from "../src/files/json-files.js";
import { defaultConfig } from "../src/config/config.js";
import { RpcError } from "../src/acp/acp-rpc.js";
import { acpClientOver, fixedRunningSessionOpen } from "./helpers/acp-client.js";
import { tmpdir, makeRepo } from "./fixtures/repo-fixtures.js";
import { initProject } from "../src/init/init.js";
import { freshRunnerState, saveRunnerState } from "../src/runner/runner-state.js";
import { readJson } from "./helpers/json-read.js";
import type { StatusSnapshot } from "../src/status/status-types.js";
import type { InitResult } from "../src/init/init.js";

/** A fake core set: every call lands in `calls` with its arguments, so a test asserts both
 * the reply and what (and with what) the command wrote. Defaults keep the team down here. */
function fakeDeps(overrides?: Partial<TeamControlDeps>): { deps: TeamControlDeps; calls: string[] } {
  const calls: string[] = [];
  const deps: TeamControlDeps = {
    readLiveness: () => ({ state: "down" }),
    readPaused: () => false,
    startTeam: async (_root, window) => {
      calls.push(window === undefined ? "startTeam" : `startTeam:${window}`);
      return { status: "started", pid: 77, log: "" };
    },
    stopNow: () => { calls.push("stopNow"); return "signalled"; },
    scheduleStop: (_root, ms) => { calls.push(`scheduleStop:${ms}`); return { ok: true, message: "scheduled" }; },
    cancelScheduledStop: (root) => { calls.push(`cancelScheduledStop:${root}`); return "scheduled stop cancelled"; },
    pauseEveryone: (_root, untilMs, reason) => {
      const base = untilMs === undefined ? "pauseEveryone" : `pauseEveryone:${untilMs}`;
      calls.push(reason === undefined ? base : `${base}:${reason}`);
      return true;
    },
    pauseOneRole: (_root, role, untilMs) => {
      calls.push(untilMs === undefined ? `pauseOneRole:${role}` : `pauseOneRole:${role}:${untilMs}`);
      return true;
    },
    resumeEveryone: () => { calls.push("resumeEveryone"); return true; },
    resumeOneRole: (_root, role) => { calls.push(`resumeOneRole:${role}`); return true; },
    wakeRoles: (_root, roles, inMs) => {
      calls.push(inMs === undefined ? `wakeRoles:${roles.join(",")}` : `wakeRoles:${roles.join(",")}:${inMs}`);
      return "woken";
    },
    listScheduledWakes: (_root, roles) => {
      calls.push(`listScheduledWakes:${roles ? roles.join(",") : "-"}`);
      return "the pending scheduled wakes";
    },
    cancelScheduledWake: (_root, position, roles) => {
      calls.push(`cancelScheduledWake:${position}:${roles ? roles.join(",") : "-"}`);
      return "cancelled the scheduled wake";
    },
    cancelAllScheduledWakes: (_root, roles) => {
      calls.push(`cancelAllScheduledWakes:${roles ? roles.join(",") : "-"}`);
      return "cancelled all the scheduled wakes";
    },
    abortRole: (_root, role) => { calls.push(`abortRole:${role}`); return { ok: true, message: "aborted" }; },
    abortAllRoles: () => { calls.push("abortAllRoles"); return { ok: true, message: "aborted all" }; },
    readStatus: async (root) => { calls.push(`readStatus:${root}`); return snapshotFixture(); },
    listInbox: (root, pattern, roles) => {
      calls.push(`listInbox:${root}:${pattern ?? "-"}:${roles ? roles.join(",") : "-"}`);
      return "every inbox is empty";
    },
    cancelInboxAt: (_root, role, position) => { calls.push(`cancelInboxAt:${role}:${position}`); return "cancelled: the queued prompt"; },
    topInboxAt: (_root, role, position) => { calls.push(`topInboxAt:${role}:${position}`); return "topped: the queued prompt"; },
    bottomInboxAt: (_root, role, position) => { calls.push(`bottomInboxAt:${role}:${position}`); return "moved to the back: the queued prompt"; },
    editInboxAt: (_root, role, position, text) => { calls.push(`editInboxAt:${role}:${position}:${text}`); return "edited: the queued prompt"; },
    initialize: async (_root, brief, opts) => {
      calls.push(`initialize:${brief}:${opts.adopt === true ? "adopt" : "brief"}`);
      return { adopted: opts.adopt === true } as InitResult;
    },
    knownRoleIds: () => ["director", "feature", "review"],
    mainConfigPath: async () => null,
    copyMainConfig: async () => { calls.push("copyMainConfig"); },
    fileBacklogEntry: async (_root, kind, title, body) => {
      calls.push(`fileBacklogEntry:${kind}:${title}:${body}`);
      return { status: "filed", file: kind === "plan" ? "PLANS.md" : "BUGS.md", title, stamp: "reported by the user 2026-12-07", committed: false };
    },
    listBacklog: (_root, kind) => { calls.push(`listBacklog:${kind}`); return "no open bugs"; },
    backlogOverview: (_root, flags) => { calls.push(`backlogOverview:${flags.join(" ")}`); return "backlog overview"; },
    showBacklog: (_root, kind, n) => { calls.push(`showBacklog:${kind}:${n}`); return "shown entry"; },
    cancelBacklog: async (root, kind, n) => { calls.push(`cancelBacklog:${root}:${kind}:${n}`); return { file: kind === "plan" ? "PLANS.md" : "BUGS.md", title: "Beta", committed: true, workingOn: null, released: [] }; },
    topBacklog: async (root, kind, n) => { calls.push(`topBacklog:${root}:${kind}:${n}`); return { file: kind === "plan" ? "PLANS.md" : "BUGS.md", title: "Beta", committed: true }; },
    bottomBacklog: async (root, kind, n) => { calls.push(`bottomBacklog:${root}:${kind}:${n}`); return { file: kind === "plan" ? "PLANS.md" : "BUGS.md", title: "Beta", committed: true }; },
    retireBacklog: async (_root, kind, n, reason) => { calls.push(`retireBacklog:${kind}:${n}:${reason ?? ""}`); return { file: kind === "plan" ? "PLANS.md" : "BUGS.md", title: "Beta", committed: true }; },
    releaseBacklog: async (root, kind, n) => { calls.push(`releaseBacklog:${root}:${kind}:${n}`); return "released entry"; },
    editBacklog: async (root, kind, n, title, body) => { calls.push(`editBacklog:${root}:${kind}:${n}:${title}:${body}`); return { file: kind === "plan" ? "PLANS.md" : "BUGS.md", title, committed: true }; },
    readOpenQuestions: () => { calls.push("readOpenQuestions"); return { questions: [] }; },
    listAnsweredQuestions: (root, count, pattern, roles) => { calls.push(`listAnsweredQuestions:${root}:${count}:${pattern ?? "-"}:${roles ? roles.join(",") : "-"}`); return "answered list"; },
    showAnsweredQuestion: (root, n) => { calls.push(`showAnsweredQuestion:${root}:${n}`); return "answered question"; },
    recordQuestionAnswer: (_root, n, decision, expectedTitle, keepLines) => {
      calls.push(`recordQuestionAnswer:${n}:${decision}:${expectedTitle}${keepLines ? ":keepLines" : ""}`);
      return { status: "answered", title: expectedTitle, decision };
    },
    wakeAsker: (_root, title) => { calls.push(`wakeAsker:${title}`); return { wake: "woken the asker", failure: null }; },
    commitOperatorEdit: async (_root, file, subject) => { calls.push(`commitOperatorEdit:${file}:${subject}`); return true; },
    listPostReviews: (root, roles, states, pattern) => {
      const filtered = roles !== undefined || states !== undefined || pattern !== undefined;
      const tail = filtered ? `:${roles ? roles.join(",") : "-"}:${states ? states.join(",") : "-"}:${pattern ?? "-"}` : "";
      calls.push(`listPostReviews:${root}${tail}`);
      return "post-merge review queue empty";
    },
    showPostReview: (root, n) => { calls.push(`showPostReview:${root}:${n}`); return "shown review"; },
    acceptPostReview: (_root, n, expectCommit) => {
      calls.push(expectCommit === undefined ? `acceptPostReview:${n}` : `acceptPostReview:${n}:${expectCommit}`);
      return "accepted the post-merge review";
    },
    usageReport: (root, days, roles, failures) => {
      calls.push(`usageReport:${root}:${days}:${roles === null ? "-" : roles.join(",")}:${failures}`);
      return "usage report";
    },
    usageReportSince: (root, sinceMs, untilMs, roles, failures) => {
      calls.push(`usageReportSince:${root}:${sinceMs}:${untilMs === null ? "-" : untilMs}:${roles === null ? "-" : roles.join(",")}:${failures}`);
      return "usage report";
    },
    doctorReport: async () => "doctor report",
    historyReport: () => "history report",
    ...overrides,
  };
  return { deps, calls };
}

const ctx = (over?: Partial<CommandContext>): CommandContext => ({
  root: "/repo",
  initialized: true,
  ...over,
});

/** A snapshot with figures the /status rendering can only produce from these exact inputs. */
function snapshotFixture(over?: Partial<StatusSnapshot>): StatusSnapshot {
  return {
    running: true,
    pid: 4242,
    inbox: 2,
    questions: 1,
    roles: [
      { role: "director", running: true },
      { role: "feature", running: false },
      { role: "review", running: false },
    ],
    budget: { spentUsd: 1.5, capUsd: 5, capHitAt: null, free: false },
    mergeQueue: { depth: 3 },
    ...over,
  } as StatusSnapshot;
}

test("/status renders the snapshot's own figures", async () => {
  const { deps, calls } = fakeDeps();
  const reply = await runAcpCommand("/status", ctx(), deps);
  assert.deepEqual(calls, ["readStatus:/repo"]);
  assert.equal(
    reply,
    [
      "Tumwater team: running (pid 4242).",
      "Roles: 1 of 3 running.",
      "Today's spend: $1.50 of the $5.00 daily cap.",
      "Inbox: 2 prompts queued.",
      "Open questions: 1.",
      "Merge queue: 3 changes waiting.",
      "Scheduled wakes: none pending.",
      "Last merges: none yet.",
    ].join("\n"),
  );
});

test("/status renders the run-stop deadline in the slot after Scheduled wakes", async () => {
  const { deps } = fakeDeps();
  const ahead = await runAcpCommand("/status", ctx(), fakeDeps({ readStatus: async () => snapshotFixture({ runStopsAt: Date.now() + 2 * 60 * 60 * 1000 }) }).deps);
  assert.equal(
    ahead,
    [
      "Tumwater team: running (pid 4242).",
      "Roles: 1 of 3 running.",
      "Today's spend: $1.50 of the $5.00 daily cap.",
      "Inbox: 2 prompts queued.",
      "Open questions: 1.",
      "Merge queue: 3 changes waiting.",
      "Scheduled wakes: none pending.",
      "Stops in 2h.",
      "Last merges: none yet.",
    ].join("\n"),
  );
  const passed = await runAcpCommand("/status", ctx(), fakeDeps({ readStatus: async () => snapshotFixture({ runStopsAt: Date.now() - 60_000 }) }).deps);
  assert.equal(
    passed,
    [
      "Tumwater team: running (pid 4242).",
      "Roles: 1 of 3 running.",
      "Today's spend: $1.50 of the $5.00 daily cap.",
      "Inbox: 2 prompts queued.",
      "Open questions: 1.",
      "Merge queue: 3 changes waiting.",
      "Scheduled wakes: none pending.",
      "Stopping.",
      "Last merges: none yet.",
    ].join("\n"),
  );
  const stopped = await runAcpCommand("/status", ctx(), fakeDeps({ readStatus: async () => snapshotFixture({ running: false }) }).deps);
  assert.equal(
    stopped,
    [
      "Tumwater team: not running.",
      "Roles: 1 of 3 running.",
      "Today's spend: $1.50 of the $5.00 daily cap.",
      "Inbox: 2 prompts queued.",
      "Open questions: 1.",
      "Merge queue: 3 changes waiting.",
      "Scheduled wakes: none pending.",
      "Last merges: none yet.",
    ].join("\n"),
  );
  const noDeadline = await runAcpCommand("/status", ctx(), deps);
  assert.ok(!noDeadline.includes("Stops in"), "no deadline renders no stop line");
  assert.ok(!noDeadline.includes("Stopping."), "no deadline renders no stopping line");
});

test("/status appends the three newest merged events newest-first and cuts the oldest", async () => {
  const root = tmpdir();
  // Four 40-hex shas and their summaries, logged in a known order (the log's file order is
  // log order, so equal ts stamps keep it without a sort).
  const commits = ["a1", "b2", "c3", "d4"].map((prefix) => prefix + "0".repeat(38));
  const [oldest, secondOldest, thirdOldest, newest] = commits as [
    string, string, string, string,
  ];
  logEvent(root, { source: "feature", type: "merged", commit: oldest, summary: "first" });
  logEvent(root, { source: "feature", type: "merged", commit: secondOldest, summary: "second" });
  logEvent(root, { source: "feature", type: "merged", commit: thirdOldest, summary: "third" });
  logEvent(root, { source: "feature", type: "merged", commit: newest, summary: "fourth" });
  const { deps, calls } = fakeDeps();
  const reply = await runAcpCommand("/status", ctx({ root }), deps);
  assert.deepEqual(calls, [`readStatus:${root}`]);
  const tail = reply.split("\n").slice(-4).join("\n");
  assert.equal(
    tail,
    [
      "Last merges:",
      `${newest.slice(0, 8)} — fourth`,
      `${thirdOldest.slice(0, 8)} — third`,
      `${secondOldest.slice(0, 8)} — second`,
    ].join("\n"),
  );
  assert.ok(!reply.includes(`${oldest.slice(0, 8)} — first`), "the oldest-logged merge is cut");
});

test("/status reads a summary-less merged event as ?, never undefined", async () => {
  const root = tmpdir();
  const commit = "e5" + "0".repeat(38);
  logEvent(root, { source: "feature", type: "merged", commit });
  const { deps } = fakeDeps();
  const reply = await runAcpCommand("/status", ctx({ root }), deps);
  const tail = reply.split("\n").slice(-2).join("\n");
  assert.equal(tail, ["Last merges:", `${commit.slice(0, 8)} — ?`].join("\n"));
});

test("/status drops a torn merged event whose commit is not a string from the Last merges lines", async () => {
  const root = tmpdir();
  const good = "a1" + "0".repeat(38);
  logEvent(root, { source: "feature", type: "merged", commit: good, summary: "good" });
  // The event log is shape-filter-free: a torn or hand-edited merged line can carry a
  // non-string commit, which the section's filter drops rather than rendering shortSha of a
  // number beside a real merge — the torn-line garbage class the summary guard sheds.
  logEvent(root, { source: "feature", type: "merged", commit: 123, summary: "torn" });
  const { deps } = fakeDeps();
  const reply = await runAcpCommand("/status", ctx({ root }), deps);
  const tail = reply.split("\n").slice(-2).join("\n");
  assert.equal(tail, ["Last merges:", `${good.slice(0, 8)} — good`].join("\n"));
  assert.ok(!reply.includes("torn"), "the torn line's summary never reaches the reply");
});

/** snapshotFixture plus the per-role gate lists a real snapshot carries — all empty, so no role
 * is paused, cap-held or bootstrap-held. */
function roleFixture(over?: Partial<StatusSnapshot>): StatusSnapshot {
  return snapshotFixture({
    budgetPausedRoles: [],
    pausedRunners: [],
    capPaused: [],
    bootstrapHeld: [],
    maintenanceQuota: { held: [], used: 0, allowance: 0 },
    ...over,
  } as Partial<StatusSnapshot>);
}

test("/status --role narrows the Roles count and lists each shown role's state under it", async () => {
  const { deps } = fakeDeps({ readStatus: async () => roleFixture() });
  const reply = await runAcpCommand("/status --role feature", ctx(), deps);
  assert.deepEqual(reply.split("\n").slice(0, 3), [
    "Tumwater team: running (pid 4242).",
    "Roles: 0 of 1 running.",
    "  feature: idle",
  ]);
  // The header lines after the role lines stay team-wide: the spend, inbox, questions, queue.
  assert.match(reply, /Today's spend: \$1\.50 of the \$5\.00 daily cap\.\nInbox: 2 prompts queued\.\nOpen questions: 1\.\nMerge queue: 3 changes waiting\./);
});

test("/status --role lists the listed roles in order and counts only them", async () => {
  const { deps } = fakeDeps({ readStatus: async () => roleFixture() });
  const lines = (await runAcpCommand("/status --role review,director", ctx(), deps)).split("\n");
  assert.equal(lines[1], "Roles: 1 of 2 running.");
  assert.match(lines[2] ?? "", /^  director: /);
  assert.equal(lines[3], "  review: idle");
  assert.equal(lines[4]?.startsWith("Today's spend"), true);
});

test("/status --role keeps a base id's instances in the scope", async () => {
  const snap = roleFixture({
    roles: [
      { role: "director", running: true },
      { role: "feature", running: false },
      { role: "feature-2", running: true },
      { role: "review", running: false },
    ],
  } as Partial<StatusSnapshot>);
  const { deps } = fakeDeps({ readStatus: async () => snap });
  const lines = (await runAcpCommand("/status --role feature", ctx(), deps)).split("\n");
  assert.equal(lines[1], "Roles: 1 of 2 running.");
  assert.equal(lines.filter((l) => l.startsWith("  feature")).length, 2);
});

test("/status --role names a running role running and a role under its own pause paused", async () => {
  const snap = roleFixture({
    roles: [
      { role: "review", running: true },
      { role: "feature", running: false },
    ],
    pausedRunners: ["feature"],
  } as Partial<StatusSnapshot>);
  const { deps } = fakeDeps({ readStatus: async () => snap });
  const lines = (await runAcpCommand("/status --role review,feature", ctx(), deps)).split("\n");
  assert.equal(lines[2], "  review: running");
  assert.equal(lines[3], "  feature: paused");
});

test("/status --role answers the enabled-roles line when the listed ids keep no row", async () => {
  const { deps } = fakeDeps({ knownRoleIds: () => ["director", "feature", "review", "qa"], readStatus: async () => roleFixture() });
  const lines = (await runAcpCommand("/status --role qa", ctx(), deps)).split("\n");
  assert.equal(lines[1], "Roles: 0 of 0 running.");
  assert.equal(lines[2], "  none of the listed roles is enabled (qa).");
  assert.equal(lines[3], "Today's spend: $1.50 of the $5.00 daily cap.");
});

test("/status --role refuses an unknown, empty or stray argument before reading the snapshot", async () => {
  const { deps, calls } = fakeDeps();
  await assert.rejects(() => runAcpCommand("/status --role nope", ctx(), deps), /unknown role: nope/);
  await assert.rejects(() => runAcpCommand("/status --role", ctx(), deps), /--role needs role ids: `--role <id>\[,<id>\.\.\.\]`/);
  await assert.rejects(() => runAcpCommand("/status feature", ctx(), deps), /takes nothing, or `--role <id>\[,<id>\.\.\.\]`/);
  assert.deepEqual(calls, []);
});

test("statusText keeps the down, capless, free and singular shapes distinct", () => {
  assert.match(statusText(snapshotFixture({ running: false })), /Tumwater team: not running\./);
  assert.match(statusText(snapshotFixture({ budget: { spentUsd: 2, capUsd: 0, capHitAt: null, free: false, fallback: null } })),
    /Today's spend: \$2\.00 \(no daily cap set\)\./);
  assert.match(statusText(snapshotFixture({ budget: { spentUsd: 0, capUsd: 0, capHitAt: null, free: true, fallback: null } })),
    /Today's spend: n\/a \(free models only\)\./);
  assert.match(statusText(snapshotFixture({ inbox: 1, mergeQueue: { depth: 1 } })),
    /Inbox: 1 prompt queued\.\nOpen questions: 1\.\nMerge queue: 1 change waiting\./);
});

test("statusText answers the scheduled wakes line from the snapshot's own earliest wake", () => {
  // The clock the seeded instants render as: formatTime's pad2(getHours()):pad2(getMinutes())
  // :pad2(getSeconds()) rule over the local Date — spelled here from the inputs, never
  // computed by calling formatClock (the derivation test/datetime.test.ts's oracle holds).
  const localClock = (ms: number) => {
    const d = new Date(ms);
    const p = (n: number) => String(n).padStart(2, "0");
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  };
  const t1 = new Date(2026, 11, 24, 9, 5, 3).getTime();
  const t2 = new Date(2026, 11, 24, 14, 30, 0).getTime();
  // The wakes line's fixed position: the line after `Merge queue:`, before the handler's
  // appended Last merges section — statusText ends at it, so it is the reply's last line.
  const wakesLine = (text: string) => {
    const lines = text.split("\n");
    assert.equal(lines[lines.length - 2], "Merge queue: 3 changes waiting.");
    return lines[lines.length - 1];
  };
  const two = statusText(snapshotFixture({
    scheduledWakes: [{ roles: ["feature"], atMs: t1 }, { roles: ["director", "qa"], atMs: t2 }],
  }));
  assert.equal(wakesLine(two), `Scheduled wakes: 2 pending — earliest feature at ${localClock(t1)}.`);
  const one = statusText(snapshotFixture({ scheduledWakes: [{ roles: ["director", "qa"], atMs: t2 }] }));
  assert.equal(wakesLine(one), `Scheduled wakes: 1 pending — earliest director, qa at ${localClock(t2)}.`);
  assert.equal(wakesLine(statusText(snapshotFixture({ scheduledWakes: [] }))),
    "Scheduled wakes: none pending.");
  assert.equal(wakesLine(statusText(snapshotFixture())), "Scheduled wakes: none pending.");
});

test("/start launches once while the team is down and refuses while it runs", async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(await runAcpCommand("/start", ctx(), deps), "Started the Tumwater team in the background (supervisor pid 77).");
  assert.deepEqual(calls, ["startTeam"]);
  const up = fakeDeps({ readLiveness: () => ({ state: "running", root: "/repo", pid: 9 }) });
  assert.equal(await runAcpCommand("/start", ctx(), up.deps), "The team is already running — /start only applies while it is down.");
  assert.deepEqual(up.calls, []);
});

test("/start answers a failed launch with its reason and log tail", async () => {
  const { deps } = fakeDeps({
    startTeam: async () => ({ status: "failed", reason: "the child exited (code 1)", tail: "boom", log: "" }),
  });
  const reply = await runAcpCommand("/start", ctx(), deps);
  assert.match(reply, /The team did not start: the child exited \(code 1\)\./);
  assert.match(reply, /Start log \(last lines\):\nboom/);
});

test("/start for <duration> launches the window and says it runs for that long", async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(
    await runAcpCommand("/start for 8h", ctx(), deps),
    "Started the Tumwater team in the background (supervisor pid 77). It runs for 8h, then finishes current work and stops.",
  );
  assert.deepEqual(calls, ["startTeam:8h"]);
});

test("/start for <duration> answers a failed launch without the window sentence", async () => {
  const { deps } = fakeDeps({
    startTeam: async () => ({ status: "failed", reason: "the child exited (code 1)", tail: "boom", log: "" }),
  });
  const reply = await runAcpCommand("/start for 8h", ctx(), deps);
  assert.match(reply, /^The team did not start: the child exited \(code 1\)\./);
  assert.doesNotMatch(reply, /It runs for/);
});

test("/start for <duration> refuses while the team runs and does not launch", async () => {
  const up = fakeDeps({ readLiveness: () => ({ state: "running", root: "/repo", pid: 9 }) });
  assert.equal(
    await runAcpCommand("/start for 8h", ctx(), up.deps),
    "The team is already running — /start only applies while it is down.",
  );
  assert.deepEqual(up.calls, []);
});

test("/start refuses an over-cap, unparseable, or stray window before any launch", async () => {
  const probe = (_name: string) => fakeDeps();
  const over = probe("over");
  await assert.rejects(runAcpCommand("/start for 91d", ctx(), over.deps), /start --for is capped at 90d/);
  const soon = probe("soon");
  await assert.rejects(runAcpCommand("/start for soon", ctx(), soon.deps), /needs a duration like 45s/);
  for (const line of ["/start for", "/start 8h", "/start for 8h extra"]) {
    const bad = probe(line);
    await assert.rejects(runAcpCommand(line, ctx(), bad.deps), /start takes nothing, or `for <duration>`/);
    assert.deepEqual(bad.calls, []);
  }
  assert.deepEqual(over.calls, []);
  assert.deepEqual(soon.calls, []);
});

test("/help lists the start row with the for-window form", () => {
  const { deps } = fakeDeps();
  assert.ok(
    helpText(ctx(), deps).includes("/start [for <duration>] — start the team when it is down, for a window when given one"),
    "/help's start row must carry the for-window form",
  );
});

test("/stop answers each outcome and schedules `in <duration>`", async () => {
  const { deps, calls } = fakeDeps();
  assert.match(await runAcpCommand("/stop", ctx(), deps), /in-flight runs are aborted and resumed at the next start/);
  assert.deepEqual(calls, ["stopNow"]);
  const gone = fakeDeps({ stopNow: () => "gone" });
  assert.match(await runAcpCommand("/stop", ctx(), gone.deps), /nothing is running/);
  const absent = fakeDeps({ stopNow: () => "not running" });
  assert.match(await runAcpCommand("/stop", ctx(), absent.deps), /not running/);
  const timed = fakeDeps();
  const before = Date.now();
  const reply = await runAcpCommand("/stop in 30m", ctx(), timed.deps);
  assert.equal(reply, "scheduled");
  const ms = Number(timed.calls[0]!.slice("scheduleStop:".length));
  assert.ok(ms >= 30 * 60_000 && ms <= 30 * 60_000 + 5_000 - (Date.now() - before), "30m scheduled");
});

test("/stop --cancel answers the cancel core's reply and records only the cancel call", async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(await runAcpCommand("/stop --cancel", ctx(), deps), "scheduled stop cancelled");
  assert.deepEqual(calls, ["cancelScheduledStop:/repo"]);
});

test("/stop --cancel over the default core drops the scheduled stop marker and needs no running team", async () => {
  const root = tmpdir("acp-stop-cancel-");
  scheduleStop(root, Date.now() + 60_000);
  assert.ok(scheduledStopAt(root) !== undefined, "marker seeded");
  assert.equal(await runAcpCommand("/stop --cancel", ctx({ root }), defaultTeamControlDeps()), "scheduled stop cancelled");
  assert.equal(scheduledStopAt(root), undefined, "marker gone");
  assert.equal(await runAcpCommand("/stop --cancel", ctx({ root }), defaultTeamControlDeps()), "no stop scheduled");
});

test("/stop with a bad duration answers the CLI's wording and schedules nothing", async () => {
  const { deps, calls } = fakeDeps();
  await assert.rejects(() => runAcpCommand("/stop in 999", ctx(), deps), /needs a duration like 45s/);
  assert.deepEqual(calls, []);
});

test("/stop and /pause refuse malformed argument shapes with their usage sentences, changing nothing", async () => {
  // /stop's only shapes are the bare form, `in <duration>` and `--cancel` alone — a role word,
  // a lone `in`, words past the duration, or `--cancel` beside other words all refuse with the
  // usage sentence and stop nothing.
  for (const text of [
    "/stop feature",
    "/stop in",
    "/stop in 30m extra",
    "/stop feature in 30m",
    "/stop --cancel 1",
    "/stop --cancel extra",
    "/stop --cancel in 30m",
    "/stop in 30m --cancel",
    "/stop feature --cancel",
  ]) {
    const { deps, calls } = fakeDeps();
    await assert.rejects(
      () => runAcpCommand(text, ctx(), deps),
      /stop takes `in <duration>` or `--cancel` on its own/,
      text,
    );
    assert.deepEqual(calls, [], `${text} changed nothing`);
  }
  // Every malformed `--cancel` shape over the default core leaves a seeded marker in place.
  for (const text of ["/stop --cancel 1", "/stop --cancel extra", "/stop --cancel in 30m", "/stop in 30m --cancel", "/stop feature --cancel"]) {
    const root = tmpdir("acp-stop-bad-cancel-");
    scheduleStop(root, Date.now() + 60_000);
    await assert.rejects(() => runAcpCommand(text, ctx({ root }), defaultTeamControlDeps()), /stop takes `in <duration>` or `--cancel` on its own/, text);
    assert.ok(scheduledStopAt(root) !== undefined, `${text} left the marker in place`);
  }
  // /pause's `for <duration>` may follow the roles once and only as the last pair — a `for`
  // with no duration after it, or words past the duration, refuse with the usage sentence.
  for (const text of ["/pause for", "/pause feature for", "/pause for 10m extra", "/pause feature for 30m extra"]) {
    const { deps, calls } = fakeDeps();
    await assert.rejects(
      () => runAcpCommand(text, ctx(), deps),
      /pause takes at most `for <duration>` after the role/,
      text,
    );
    assert.deepEqual(calls, [], `${text} changed nothing`);
  }
  // A well-shaped `for` with a bad duration answers the CLI's duration wording, not the usage
  // sentence — the guard passes and the parse refuses.
  const bad = fakeDeps();
  await assert.rejects(() => runAcpCommand("/pause feature for abc", ctx(), bad.deps), /needs a duration like 45s/);
  assert.deepEqual(bad.calls, []);
});

test("/pause pauses the team, one role, or both timed", async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(await runAcpCommand("/pause", ctx(), deps), "Paused the team.");
  assert.deepEqual(calls, ["pauseEveryone"]);
  const role = fakeDeps();
  assert.equal(await runAcpCommand("/pause director", ctx(), role.deps), "Paused director — it starts no new runs.");
  assert.deepEqual(role.calls, ["pauseOneRole:director"]);
  const timed = fakeDeps();
  const before = Date.now();
  assert.equal(await runAcpCommand("/pause for 10m", ctx(), timed.deps), "Paused the team for 10m — it resumes automatically.");
  const until = Number(timed.calls[0]!.slice("pauseEveryone:".length));
  assert.ok(until >= before + 10 * 60_000 && until <= Date.now() + 10 * 60_000 + 1_000, "deadline ~now+10m");
  assert.equal(timed.calls[0], `pauseEveryone:${until}`, "reasonless timed pause passes no reason");
  assert.match(await runAcpCommand("/pause", ctx(), fakeDeps({ pauseEveryone: () => false }).deps), /already paused/);
});

test("/pause --reason passes the normalized reason to pauseEveryone and quotes it in the reply", async () => {
  const bare = fakeDeps();
  assert.equal(
    await runAcpCommand('/pause --reason "deploy freeze"', ctx(), bare.deps),
    'Paused the team — "deploy freeze".',
  );
  assert.deepEqual(bare.calls, ["pauseEveryone:deploy freeze"]);

  for (const text of [
    '/pause for 10m --reason "deploy freeze"',
    '/pause --reason "deploy freeze" for 10m',
  ]) {
    const timed = fakeDeps();
    const before = Date.now();
    const reply = await runAcpCommand(text, ctx(), timed.deps);
    assert.equal(reply, 'Paused the team for 10m — "deploy freeze" — it resumes automatically.', text);
    const match = /^pauseEveryone:(\d+):deploy freeze$/.exec(timed.calls[0]!);
    assert.ok(match, `reason and deadline recorded: ${timed.calls[0]}`);
    const until = Number(match[1]);
    assert.ok(until >= before + 10 * 60_000 && until <= Date.now() + 10 * 60_000 + 1_000, "deadline ~now+10m");
  }

  const calls: string[] = [];
  const paused = fakeDeps({
    pauseEveryone: (_root, untilMs, reason) => { calls.push(`${untilMs}:${reason}`); return false; },
  });
  assert.equal(
    await runAcpCommand('/pause --reason "new"', ctx(), paused.deps),
    "The team is already paused.",
  );
  assert.deepEqual(calls, ["undefined:new"], "the reason reaches the already-paused no-op call");
});

test("/pause --reason refuses bad shapes before any dep call", async () => {
  const cases: [string, RegExp][] = [
    ["/pause --reason", /pause --reason needs a reason/],
    ['/pause --reason ""', /pause --reason needs a reason/],
    ['/pause --reason "   "', /pause --reason needs a reason/],
    ["/pause --reason --json", /pause --reason needs a value \(the next token "--json" is a flag, not a value\)/],
    ["/pause --reason a --reason b", /--reason may only be given once/],
    [
      "/pause feature --reason x",
      /pause --reason states why the whole team is paused — a per-role pause carries no reason \(drop --role, or run bare `tumwater pause --reason <text>`\)/,
    ],
    [
      "/pause feature for 10m --reason x",
      /pause --reason states why the whole team is paused — a per-role pause carries no reason \(drop --role, or run bare `tumwater pause --reason <text>`\)/,
    ],
  ];
  for (const [text, expected] of cases) {
    const { deps, calls } = fakeDeps();
    await assert.rejects(() => runAcpCommand(text, ctx(), deps), expected, text);
    assert.deepEqual(calls, [], `${text} called no dep`);
  }
});

test("/pause --reason over the default core stores the folded, capped reason and the deadline", async () => {
  const root = makeRepo();
  await initProject(root, "acp pause reason test");
  const deps = defaultTeamControlDeps();
  assert.equal(
    await runAcpCommand('/pause --reason "deploy freeze"', ctx({ root }), deps),
    'Paused the team — "deploy freeze".',
  );
  const marker = readJson<{ at: number; reason?: string }>(pausedPath(root));
  assert.equal(marker.reason, "deploy freeze");
  assert.equal(typeof marker.at, "number");
  assert.equal(snapshotForStatus(root).pauseReason, "deploy freeze");
});

test("/pause timed --reason over the default core stores the deadline and reason in either word order", async () => {
  for (const text of [
    '/pause for 10m --reason "deploy freeze"',
    '/pause --reason "deploy freeze" for 10m',
  ]) {
    const root = makeRepo();
    await initProject(root, "acp timed pause reason test");
    const before = Date.now();
    const reply = await runAcpCommand(text, ctx({ root }), defaultTeamControlDeps());
    assert.equal(reply, 'Paused the team for 10m — "deploy freeze" — it resumes automatically.', text);
    const marker = readJson<{ until?: number; reason?: string }>(pausedPath(root));
    assert.equal(marker.reason, "deploy freeze");
    assert.ok(
      marker.until !== undefined && marker.until >= before + 10 * 60_000 && marker.until <= Date.now() + 10 * 60_000 + 1_000,
      "deadline ~now+10m",
    );
  }
});

test("/pause --reason folds whitespace and caps the reply and marker to the same line", async () => {
  const root = makeRepo();
  await initProject(root, "acp pause reason fold test");
  const deps = defaultTeamControlDeps();
  assert.equal(
    await runAcpCommand('/pause --reason "  deploy\n\tfreeze  "', ctx({ root }), deps),
    'Paused the team — "deploy freeze".',
  );
  assert.equal(readJson<{ reason?: string }>(pausedPath(root)).reason, "deploy freeze");
  assert.equal(await runAcpCommand("/resume", ctx({ root }), deps), "The team runs again.");
  const long = "x".repeat(PAUSE_REASON_MAX + 50);
  const reply = await runAcpCommand(`/pause --reason "${long}"`, ctx({ root }), deps);
  const stored = readJson<{ reason?: string }>(pausedPath(root)).reason;
  assert.equal(stored?.length, PAUSE_REASON_MAX);
  assert.ok(stored?.endsWith("…"), "the cap is marked with an ellipsis");
  assert.equal(reply, `Paused the team — "${stored}".`);
  assert.ok(!reply.includes(long), "the reply quotes the capped line, not the over-cap input");
});

test("/pause --reason on a standing pause keeps its reason; a timed pause overwrites both", async () => {
  const root = makeRepo();
  await initProject(root, "acp pause reason standing test");
  const deps = defaultTeamControlDeps();
  await runAcpCommand('/pause --reason "old"', ctx({ root }), deps);
  assert.equal(
    await runAcpCommand('/pause --reason "new"', ctx({ root }), deps),
    "The team is already paused.",
  );
  assert.equal(readJson<{ reason?: string }>(pausedPath(root)).reason, "old", "bare no-op keeps the standing reason");
  const before = Date.now();
  assert.equal(
    await runAcpCommand('/pause for 10m --reason "new"', ctx({ root }), deps),
    'Paused the team for 10m — "new" — it resumes automatically.',
  );
  const marker = readJson<{ until?: number; reason?: string }>(pausedPath(root));
  assert.equal(marker.reason, "new");
  assert.ok(
    marker.until !== undefined && marker.until >= before + 10 * 60_000 && marker.until <= Date.now() + 10 * 60_000 + 1_000,
    "deadline ~now+10m",
  );
});

test("/pause --reason refusals over the default core write no pause marker", async () => {
  const root = makeRepo();
  await initProject(root, "acp pause reason refusal test");
  const deps = defaultTeamControlDeps();
  for (const text of [
    "/pause --reason",
    '/pause --reason ""',
    '/pause --reason "   "',
    "/pause --reason --json",
    "/pause --reason a --reason b",
    "/pause feature --reason x",
    "/pause feature for 10m --reason x",
  ]) {
    await assert.rejects(() => runAcpCommand(text, ctx({ root }), deps), Error, text);
    assert.equal(fs.existsSync(pausedPath(root)), false, `${text} wrote no team pause marker`);
  }
});

test("/pause with an unknown role answers the CLI's wording and pauses nothing", async () => {
  const { deps, calls } = fakeDeps();
  await assert.rejects(() => runAcpCommand("/pause nope", ctx(), deps), /unknown role: nope/);
  assert.deepEqual(calls, []);
});

test("/resume lifts the team marker or one role", async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(await runAcpCommand("/resume", ctx(), deps), "The team runs again.");
  const role = fakeDeps({ resumeOneRole: (_root, r) => { role.calls.push(`resumeOneRole:${r}`); return false; } });
  assert.equal(await runAcpCommand("/resume review", ctx(), role.deps), "review was not paused.");
  assert.deepEqual([...calls, ...role.calls], ["resumeEveryone", "resumeOneRole:review"]);
});

test("/pause and /resume reach the instance-1 pause key the streak gate and the row pause write", async () => {
  // The streak gate's breaker trip and the dashboard's instance-1 row pause write the
  // `feature-1` key (INV-A14), and the CLI's pause/resume take it — but knownRoleIds lacks
  // it (instance 1 is the bare id), so an instance-1 pause could never be lifted over ACP.
  const repo = makeRepo();
  await initProject(repo, "acp instance-1 pause key test");
  const deps = defaultTeamControlDeps();
  const paused = await runAcpCommand("/pause feature-1", ctx({ root: repo }), deps);
  assert.equal(paused, "Paused feature-1 — it starts no new runs.");
  assert.deepEqual(readJson<{ roles: string[] }>(pausedRolesPath(repo)).roles, ["feature-1"],
    "the instance key lands in the marker, never the bare whole-role id");
  // The bare word stays exact-key, as on the CLI: it names the id the marker does not hold.
  const exact = await runAcpCommand("/resume feature", ctx({ root: repo }), deps);
  assert.equal(exact, "feature was not paused.");
  assert.deepEqual(readJson<{ roles: string[] }>(pausedRolesPath(repo)).roles, ["feature-1"],
    "the base word lifted nothing");
  const resumed = await runAcpCommand("/resume feature-1", ctx({ root: repo }), deps);
  assert.equal(resumed, "Resumed feature-1.");
  assert.equal(fs.existsSync(pausedRolesPath(repo)), false, "the last removal deletes the marker");
  // The instance key stays a pause/resume-only reach: wake refuses it, as the CLI does.
  await assert.rejects(() => runAcpCommand("/wake feature-1", ctx({ root: repo }), deps),
    /unknown role: feature-1/);
});

test("/wake resolves role words or `all` through the known ids", async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(await runAcpCommand("/wake director feature", ctx(), deps), "woken");
  assert.deepEqual(calls, ["wakeRoles:director,feature"]);
  const all = fakeDeps();
  await runAcpCommand("/wake all", ctx(), all.deps);
  assert.deepEqual(all.calls, ["wakeRoles:director,feature,review"]);
  await assert.rejects(() => runAcpCommand("/wake", ctx(), deps), /wake needs role ids or `all`/);
});

test("/wake carries the trailing `in <duration>` suffix to the wake core as the parsed inMs", async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(await runAcpCommand("/wake feature in 45m", ctx(), deps), "woken");
  assert.deepEqual(calls, [`wakeRoles:feature:${45 * 60_000}`], "the parsed duration rides, not a deadline");
  const all = fakeDeps();
  await runAcpCommand("/wake all in 1h", ctx(), all.deps);
  assert.deepEqual(all.calls, ["wakeRoles:director,feature,review:3600000"]);
  const bare = fakeDeps();
  await runAcpCommand("/wake director in 90s", ctx(), bare.deps);
  assert.deepEqual(bare.calls, ["wakeRoles:director:90000"]);
});

test("/wake with a roleless `in <duration>` needs role ids like the bare form", async () => {
  const { deps, calls } = fakeDeps();
  await assert.rejects(() => runAcpCommand("/wake in 45m", ctx(), deps), /wake needs role ids or `all`/);
  assert.deepEqual(calls, []);
});

test("/wake refuses a bare trailing `in` — the missing duration, not an unknown role", async () => {
  const { deps, calls } = fakeDeps();
  for (const text of ["/wake in", "/wake feature in", "/wake all in"]) {
    await assert.rejects(
      () => runAcpCommand(text, ctx(), deps),
      /wake in <duration> needs a duration after `in`/,
      text,
    );
  }
  assert.deepEqual(calls, [], "nothing woke");
});

test("/wake takes `all` on its own — role words beside it refuse and wake nothing", async () => {
  const { deps, calls } = fakeDeps();
  for (const text of ["/wake all feature", "/wake feature all", "/wake director all feature"]) {
    await assert.rejects(
      () => runAcpCommand(text, ctx(), deps),
      /wake takes `all` on its own/,
      text,
    );
  }
  assert.deepEqual(calls, []);
});

test("/wake with a bad `in` duration answers the CLI's wording and wakes nothing", async () => {
  const { deps, calls } = fakeDeps();
  await assert.rejects(() => runAcpCommand("/wake feature in 0", ctx(), deps), /needs a duration like 45s/);
  await assert.rejects(() => runAcpCommand("/wake feature in -5", ctx(), deps), /needs a duration like 45s/);
  await assert.rejects(() => runAcpCommand("/wake feature in abc", ctx(), deps), /needs a duration like 45s/);
  await assert.rejects(() => runAcpCommand("/wake feature in 100d", ctx(), deps), /is capped at 90d/);
  assert.deepEqual(calls, []);
});

test("/wake feature in 45m over the default core writes the scheduled marker 45 minutes out", async () => {
  const repo = tmpdir("acp-wake-in-");
  const before = Date.now();
  const reply = await runAcpCommand("/wake feature in 45m", ctx({ root: repo }), defaultTeamControlDeps());
  assert.equal(
    reply,
    "wake scheduled for feature — wakes in 45m — " +
      "tumwater is not running — the next `tumwater start` applies it after the deadline",
  );
  const files = fs.readdirSync(scheduledWakeDir(repo));
  assert.equal(files.length, 1, "one scheduled-wake file");
  const marker = JSON.parse(fs.readFileSync(path.join(scheduledWakeDir(repo), files[0]!), "utf8")) as {
    roles: string[];
    notBeforeMs: number;
  };
  assert.deepEqual(marker.roles, ["feature"]);
  assert.ok(
    marker.notBeforeMs >= before + 45 * 60_000 && marker.notBeforeMs <= Date.now() + 45 * 60_000 + 1_000,
    "deadline ~now+45m",
  );
});

test("/wake --list and --cancel <n> answer the cores' prose verbatim, the calls carrying root and position", async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(await runAcpCommand("/wake --list", ctx(), deps), "the pending scheduled wakes");
  assert.deepEqual(calls, ["listScheduledWakes:-"]);
  assert.equal(await runAcpCommand("/wake --cancel 2", ctx(), deps), "cancelled the scheduled wake");
  assert.deepEqual(calls, ["listScheduledWakes:-", "cancelScheduledWake:2:-"], "the cancel rides after the list");
  assert.equal(await runAcpCommand("/wake --cancel", ctx(), deps), "cancelled all the scheduled wakes");
  assert.deepEqual(calls, ["listScheduledWakes:-", "cancelScheduledWake:2:-", "cancelAllScheduledWakes:-"], "a bare --cancel drops all");
});

test("/wake --list and --cancel carry one optional --role scope to the cores in either order", async () => {
  const scoped = fakeDeps({ knownRoleIds: () => ["director", "feature", "review", "qa"] });
  assert.equal(await runAcpCommand("/wake --list --role feature", ctx(), scoped.deps), "the pending scheduled wakes");
  assert.deepEqual(scoped.calls, ["listScheduledWakes:feature"]);
  assert.equal(await runAcpCommand("/wake --role feature --list", ctx(), scoped.deps), "the pending scheduled wakes");
  assert.deepEqual(scoped.calls, ["listScheduledWakes:feature", "listScheduledWakes:feature"]);
  assert.equal(await runAcpCommand("/wake --cancel 2 --role feature,qa", ctx(), scoped.deps), "cancelled the scheduled wake");
  assert.equal(await runAcpCommand("/wake --role feature,qa --cancel 2", ctx(), scoped.deps), "cancelled the scheduled wake");
  assert.equal(await runAcpCommand("/wake --cancel --role feature,qa", ctx(), scoped.deps), "cancelled all the scheduled wakes");
  assert.equal(await runAcpCommand("/wake --role feature,qa --cancel", ctx(), scoped.deps), "cancelled all the scheduled wakes");
  assert.deepEqual(scoped.calls, [
    "listScheduledWakes:feature",
    "listScheduledWakes:feature",
    "cancelScheduledWake:2:feature,qa",
    "cancelScheduledWake:2:feature,qa",
    "cancelAllScheduledWakes:feature,qa",
    "cancelAllScheduledWakes:feature,qa",
  ]);
});

test("/wake refuses every rest carrying --list or --cancel that is not a valid list or cancel form", async () => {
  for (const text of [
    "/wake --list extra",
    "/wake --cancel x",
    "/wake --cancel 0",
    "/wake --cancel 1 2",
    "/wake --cancel --list",
    "/wake feature --list",
    "/wake all --cancel",
  ]) {
    const { deps, calls } = fakeDeps();
    await assert.rejects(
      () => runAcpCommand(text, ctx(), deps),
      /wake takes `--list` or `--cancel \[<n>\]` on its own/,
    );
    assert.deepEqual(calls, [], `${text} records no dep call`);
  }
  const missing = fakeDeps();
  await assert.rejects(
    () => runAcpCommand("/wake --list --role", ctx(), missing.deps),
    /--role needs role ids: `--role <id>\[,<id>\.\.\.\]`/,
  );
  assert.deepEqual(missing.calls, [], "a missing --role value records no dep call");
  const repeat = fakeDeps({ knownRoleIds: () => ["director", "feature", "review", "qa", "clean"] });
  await assert.rejects(
    () => runAcpCommand("/wake --list --role qa --role clean", ctx(), repeat.deps),
    /wake takes `--list` or `--cancel \[<n>\]` on its own/,
  );
  assert.deepEqual(repeat.calls, [], "a repeat --role records no dep call");
  const extra = fakeDeps({ knownRoleIds: () => ["director", "feature", "review", "qa"] });
  await assert.rejects(
    () => runAcpCommand("/wake --list --role qa extra", ctx(), extra.deps),
    /wake takes `--list` or `--cancel \[<n>\]` on its own/,
  );
  assert.deepEqual(extra.calls, [], "a leftover word records no dep call");
});

test("/wake --list --role with an unknown id answers the CLI's wording and records nothing", async () => {
  const { deps, calls } = fakeDeps();
  await assert.rejects(
    () => runAcpCommand("/wake --list --role nope", ctx(), deps),
    /unknown role: nope/,
  );
  assert.deepEqual(calls, []);
});

test("/abort aborts one role; a refused core's error is the reply", async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(await runAcpCommand("/abort director", ctx(), deps), "aborted");
  assert.deepEqual(calls, ["abortRole:director"]);
  const refused = fakeDeps({ abortRole: () => ({ ok: false, error: "tumwater is not running" }) });
  assert.equal(await runAcpCommand("/abort director", ctx(), refused.deps), "tumwater is not running");
});

test("/abort takes `all` on its own — role words beside it refuse and abort nothing", async () => {
  const { deps, calls } = fakeDeps();
  for (const text of ["/abort all director", "/abort director all"]) {
    await assert.rejects(
      () => runAcpCommand(text, ctx(), deps),
      /abort takes `all` on its own/,
      text,
    );
  }
  assert.deepEqual(calls, []);
});

test("/pause takes a role list, timed or not, and names every role's outcome", async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(
    await runAcpCommand("/pause feature review", ctx(), deps),
    "Paused feature — it starts no new runs.\nPaused review — it starts no new runs.",
  );
  assert.deepEqual(calls, ["pauseOneRole:feature", "pauseOneRole:review"]);
  const timed = fakeDeps();
  const before = Date.now();
  const reply = await runAcpCommand("/pause feature review for 30m", ctx(), timed.deps);
  assert.equal(timed.calls.length, 2);
  for (const call of timed.calls) {
    const until = Number(call.slice(call.lastIndexOf(":") + 1));
    assert.ok(until >= before + 30 * 60_000 && until <= Date.now() + 30 * 60_000 + 1_000, "deadline ~now+30m");
  }
  assert.match(
    reply,
    /^Paused feature — it starts no new runs\. for 30m — it resumes automatically\.\nPaused review — it starts no new runs\. for 30m — it resumes automatically\.$/,
  );
});

test("/pause's list keeps the already-paused answer per role", async () => {
  const wrote: string[] = [];
  const { deps } = fakeDeps({
    pauseOneRole: (_root, role) => { wrote.push(role); return role !== "review"; },
  });
  assert.equal(
    await runAcpCommand("/pause feature review", ctx(), deps),
    "Paused feature — it starts no new runs.\nreview is already paused.",
  );
  assert.deepEqual(wrote, ["feature", "review"]);
});

test("/pause, /resume and /abort lists refuse an unknown role before any marker write", async () => {
  for (const text of ["/pause feature nope", "/resume feature nope", "/abort feature nope"]) {
    const { deps, calls } = fakeDeps();
    await assert.rejects(() => runAcpCommand(text, ctx(), deps), /unknown role: nope/);
    assert.deepEqual(calls, []);
  }
});

test("/resume takes a role list and names each role's lift", async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(
    await runAcpCommand("/resume feature review", ctx(), deps),
    "Resumed feature.\nResumed review.",
  );
  assert.deepEqual(calls, ["resumeOneRole:feature", "resumeOneRole:review"]);
});

test("/abort takes a role list in order and summarizes the aborted roles", async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(
    await runAcpCommand("/abort feature review", ctx(), deps),
    "abort requested for feature, review — the running team applies each within ~2s",
  );
  assert.deepEqual(calls, ["abortRole:feature", "abortRole:review"]);
});

test("/abort's list is fail-fast: the first refused core's error is the reply, earlier writes stand", async () => {
  const wrote: string[] = [];
  const { deps } = fakeDeps({
    abortRole: (_root, role) => {
      wrote.push(role);
      return role === "review" ? { ok: false, error: "tumwater is not running" } : { ok: true, message: "aborted" };
    },
  });
  assert.equal(await runAcpCommand("/abort feature review", ctx(), deps), "tumwater is not running");
  assert.deepEqual(wrote, ["feature", "review"]);
});

test("bare /abort refuses with the usage sentence; `all` rides abortAllRoles", async () => {
  const { deps, calls } = fakeDeps();
  await assert.rejects(() => runAcpCommand("/abort", ctx(), deps), /abort needs role ids or `all`/);
  assert.deepEqual(calls, []);
  assert.equal(await runAcpCommand("/abort all", ctx(), deps), "aborted all");
  assert.deepEqual(calls, ["abortAllRoles"]);
  const refused = fakeDeps({ abortAllRoles: () => ({ ok: false, error: "tumwater is not running" }) });
  assert.equal(await runAcpCommand("/abort all", ctx(), refused.deps), "tumwater is not running");
});

test("the production wiring names requestAbortAll for abortAllRoles", () => {
  assert.equal(defaultTeamControlDeps().abortAllRoles, requestAbortAll);
});

test("/init with a brief initializes and then starts the team", async () => {
  const { deps, calls } = fakeDeps();
  const c = ctx({ initialized: false });
  const reply = await runAcpCommand("/init a team for widgets", c, deps);
  assert.deepEqual(calls, ["initialize:a team for widgets:brief", "startTeam"]);
  assert.equal(c.initialized, true);
  assert.match(reply, /^Initialized the checkout\. Started/);
});

test("/init --adopt adopts and /init --copy copies the main config first", async () => {
  const adopt = fakeDeps();
  const c1 = ctx({ initialized: false });
  await runAcpCommand("/init --adopt", c1, adopt.deps);
  assert.deepEqual(adopt.calls, ["initialize::adopt", "startTeam"]);
  const copyNone = fakeDeps();
  await assert.rejects(
    () => runAcpCommand("/init --copy", ctx({ initialized: false }), copyNone.deps),
    /no tumwater\.json to copy/,
  );
  assert.deepEqual(copyNone.calls, []);
  const copy = fakeDeps({ mainConfigPath: async () => "/main/tumwater.json" });
  const c2 = ctx({ initialized: false });
  await runAcpCommand("/init --copy", c2, copy.deps);
  assert.deepEqual(copy.calls, ["copyMainConfig", "startTeam"]);
  assert.equal(c2.initialized, true);
});

test("/init refuses a repeated --adopt or --copy with the CLI's once wording, initializing nothing", async () => {
  for (const [text, flag] of [
    ["/init --adopt --adopt", "--adopt"],
    ["/init --copy --copy", "--copy"],
  ] as const) {
    const { deps, calls } = fakeDeps({ mainConfigPath: async () => "/main/tumwater.json" });
    const c = ctx({ initialized: false });
    await assert.rejects(() => runAcpCommand(text, c, deps), new RegExp(`${flag} may only be given once`));
    assert.deepEqual(calls, []);
    assert.equal(c.initialized, false);
  }
});

test("/init answers an initProject throw as the reply and initializes nothing", async () => {
  const { deps, calls } = fakeDeps({
    initialize: async () => { throw new Error("README.md already carries a brief"); },
  });
  const c = ctx({ initialized: false });
  await assert.rejects(() => runAcpCommand("/init more text", c, deps), /already carries a brief/);
  assert.deepEqual(calls, []);
  assert.equal(c.initialized, false);
});

test("the offer set: uninitialized offers help/init/status, /start only while down", () => {
  const uninit = fakeDeps();
  assert.deepEqual(availableCommandNames(ctx({ initialized: false }), uninit.deps), ["help", "init", "status"]);
  assert.deepEqual(
    availableCommands(ctx({ initialized: false }), uninit.deps).map((c) => c.name),
    ["help", "status", "init"],
  );
  const down = fakeDeps();
  assert.ok(availableCommandNames(ctx(), down.deps).includes("start"));
  assert.ok(availableCommandNames(ctx(), down.deps).includes("inbox"), "/inbox rides the queue files, not the team's liveness");
  assert.ok(availableCommandNames(ctx(), down.deps).includes("reviews"), "/reviews rides the queue file, not the team's liveness");
  const up = fakeDeps({ readLiveness: () => ({ state: "running", root: "/repo", pid: 1 }) });
  assert.ok(!availableCommandNames(ctx(), up.deps).includes("start"));
  assert.ok(availableCommandNames(ctx(), up.deps).includes("inbox"));
  assert.ok(availableCommandNames(ctx(), up.deps).includes("reviews"));
  assert.ok(availableCommands(ctx(), up.deps).every((c) => c.name !== "init"));
});

test("an unknown command answers with the closest name's suggestion", async () => {
  const { deps } = fakeDeps();
  const reply = await runAcpCommand("/hepl", ctx(), deps);
  assert.match(reply, /Unknown command: \/hepl/);
  assert.match(reply, /did you mean `help`/);
});

test("/help lists the offered commands with their argument shapes", async () => {
  const { deps } = fakeDeps();
  const text = helpText(ctx(), deps);
  assert.match(text, /^Commands:/);
  assert.ok(text.includes("/report [--days <n> | --since <duration> [--until <duration>]] [--role <id>[,<id>...]] [--failures] — the usage report — tokens, runs, cost and commits per day over the last 14 days or --days <n>, or a trailing window with --since/--until, narrowed by --role, or the failure digest with --failures"), "/report lists its argument shape");
  assert.ok(text.includes("/doctor [<check>...] [--problems] — the health report"), "/doctor lists its argument shape");
  assert.ok(text.includes("/history [--role <id>[,<id>...]] [-n <count>] [--since <duration> [--until <duration>]] [--grep <text>] [--result <class>[,<class>...]] [--model <selector>[,...]] [--summary] [--by role|model] — completed runs, newest first"), "/history lists its argument shape");
  assert.match(text, /\/stop \[in <duration> \| --cancel\] — stop the team now, or at a time, or drop the scheduled stop/);
  assert.match(text, /\/wake \[--list \| --cancel \[<n>\]\] \[--role <id>\[,\<id>\.\.\.\]\] \| <role…> \| all \[in <duration>\] — wake roles now, or at a time, or list the pending scheduled wakes or drop one or all, narrowed by role/);
  assert.match(text, /\/inbox \[--grep <text>\] \[--role <id>\[,\<id\>\.\.\.\]\] \| cancel <role> <n> \| top <role> <n> \| bottom <role> <n> \| edit <role> <n> <text\.\.\.> — list the prompts queued for every role — narrowed by --grep or --role — or cancel one, or move one to the front or back, or edit one's text in place/);
  assert.match(text, /\/reviews \[--show <n>\] \| --accept <n> \[--expect-commit <sha>\] \| \[--role <id>\[,\<id\>\.\.\.\]\] \[--status <state>\[,\<state\>\.\.\.\]\] \[--grep <text>\] — list the post-merge review queue — narrowed by --role, --status or --grep — show one entry in full, or accept one unreviewed/);
  assert.match(text, /\/plan \[--list \[--grep <text> \| --ready \| --held \| --older-than <days> \| --done \[-n <count>\]\] \| --show <n> \[--done\] \| --retire <n> \[--reason <text>\] \| --release <n> \| --cancel <n> \| --top <n> \| --bottom <n> \| --edit <n> <title>\] \| <title> \+ body lines — file a plan under PLANS\.md ## Planned, or --list the queue \(its finished entries with --done\), or --show one in full \(--show <n> --done for a finished one\), or --retire one as closed without being built, or release a held one, or --cancel one as deleted with no record kept, or move one to the top or bottom of its section, or --edit one in place/);
  assert.match(text, /\/bug \[--list \[--grep <text> \| --ready \| --held \| --older-than <days> \| --done \[-n <count>\]\] \| --show <n> \[--done\] \| --retire <n> \[--reason <text>\] \| --release <n> \| --cancel <n> \| --top <n> \| --bottom <n> \| --edit <n> <title>\] \| <title> \+ body lines — file a bug under BUGS\.md ## Open, or --list the queue \(its finished entries with --done\), or --show one in full \(--show <n> --done for a finished one\), or --retire one as closed without being fixed, or release a held one, or --cancel one as deleted with no record kept, or move one to the top or bottom of its section, or --edit one in place/);
  assert.match(text, /\/backlog \[--grep <text>\] \[--ready \| --held\] \| --done \[-n <count>\] \[--grep <text>\] — show the planned features, open bugs and open questions in one view/);
  assert.match(text, /\/pause \[<role…>\] \[for <duration>\] \[--reason <text>\] — pause the team or the named roles, with --reason <text> stating why the whole team is paused/);
  assert.match(text, /\/status \[--role <id>\[,\<id>\.\.\.\]\] — team liveness, roles, spend, inbox, open questions, merge queue, scheduled wakes, stops, last merges — narrowed by --role to the listed roles' count and states/);
  assert.ok(!text.includes("/init"), "an initialized session offers no /init");
});

// The `--release <n>` arm of /plan and /bug, fake-driven: the call record carries root, kind
// and n and the reply is the core's prose verbatim, and every rest carrying `--release` that
// is not exactly `--release <n>` refuses with the usage sentence and records no dep call. The
// real-core pins (the released line, the still-held note, the rolled-back sentence, the core's
// refusals) live in test/acp-backlog-commands.test.ts.

test("/plan --release 2 answers the release core's prose verbatim, the call carrying root, kind and n", async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(await runAcpCommand("/plan --release 2", ctx(), deps), "released entry");
  assert.deepEqual(calls, ["releaseBacklog:/repo:plan:2"]);
});

test("/plan --release and /bug --release with a rest that is not exactly --release <n> refuse without calling the core", async () => {
  for (const kind of ["plan", "bug"] as const) {
    const { deps, calls } = fakeDeps();
    for (const text of [
      `/${kind} --release`,
      `/${kind} --release x`,
      `/${kind} --release 0`,
      `/${kind} --release 1 extra`,
      `/${kind} --release extra 1`,
    ]) {
      await assert.rejects(
        () => runAcpCommand(text, ctx(), deps),
        new RegExp(`${kind} --release takes a position on its own — the held entry it lifts: /${kind} --release <n>`),
        text,
      );
    }
    assert.deepEqual(calls, [], "the refusal records no dep call");
  }
});

// The `--top <n>` / `--bottom <n>` reorder arms of /plan and /bug, fake-driven: the call
// record carries root, kind and n, the reply is the moved line, a `committed: false` answer is
// the rolled-back sentence, and every rest carrying a flag that is not exactly `<flag> <n>`
// refuses with the usage sentence recording no dep call.

test("/plan --top 2 records topBacklog and answers the moved line; /bug --bottom 1 records bottomBacklog", async () => {
  const top = fakeDeps();
  assert.equal(await runAcpCommand("/plan --top 2", ctx(), top.deps), "moved plan to the top of PLANS.md: Beta");
  assert.deepEqual(top.calls, ["topBacklog:/repo:plan:2"]);
  const bottom = fakeDeps();
  assert.equal(await runAcpCommand("/bug --bottom 1", ctx(), bottom.deps), "moved bug to the bottom of BUGS.md: Beta");
  assert.deepEqual(bottom.calls, ["bottomBacklog:/repo:bug:1"]);
});

test("/plan --top and /bug --bottom answer the rolled-back sentence when the commit did not land", async () => {
  const top = fakeDeps({
    topBacklog: async (root, kind, n) => { top.calls.push(`topBacklog:${root}:${kind}:${n}`); return { file: "PLANS.md", title: "Beta", committed: false }; },
  });
  assert.equal(
    await runAcpCommand("/plan --top 1", ctx(), top.deps),
    "Prioritize rolled back — the commit failed, so PLANS.md is back at HEAD and the entry stands in its section; redo it with /plan --top <n>.",
  );
  assert.deepEqual(top.calls, ["topBacklog:/repo:plan:1"]);
  const bottom = fakeDeps({
    bottomBacklog: async (root, kind, n) => { bottom.calls.push(`bottomBacklog:${root}:${kind}:${n}`); return { file: "BUGS.md", title: "Beta", committed: false }; },
  });
  assert.equal(
    await runAcpCommand("/bug --bottom 1", ctx(), bottom.deps),
    "Defer rolled back — the commit failed, so BUGS.md is back at HEAD and the entry stands in its section; redo it with /bug --bottom <n>.",
  );
  assert.deepEqual(bottom.calls, ["bottomBacklog:/repo:bug:1"]);
});

test("/plan and /bug --top/--bottom with a rest that is not exactly <flag> <n> refuse without calling the core", async () => {
  for (const kind of ["plan", "bug"] as const) {
    for (const flag of ["--top", "--bottom"] as const) {
      const { deps, calls } = fakeDeps();
      for (const text of [
        `/${kind} ${flag}`,
        `/${kind} ${flag} x`,
        `/${kind} ${flag} 0`,
        `/${kind} ${flag} 1 extra`,
        `/${kind} ${flag} extra 1`,
        `/${kind} ${flag} 1 ${flag} 2`,
      ]) {
        await assert.rejects(
          () => runAcpCommand(text, ctx(), deps),
          new RegExp(`${kind} ${flag} takes a position: /${kind} ${flag} <n>`),
          text,
        );
      }
      assert.deepEqual(calls, [], `${kind} ${flag} refuses with no dep call`);
    }
  }
});

test("/inbox answers the core's prose verbatim, the call carrying the root", async () => {
  const rendered = "director:\n1. steer the director (queued 2m ago) [17 of 4096 chars]";
  const { deps, calls } = fakeDeps({
    listInbox: (root, pattern, roles) => {
      calls.push(`listInbox:${root}:${pattern ?? "-"}:${roles ? roles.join(",") : "-"}`);
      return rendered;
    },
  });
  assert.equal(await runAcpCommand("/inbox", ctx(), deps), rendered);
  assert.deepEqual(calls, ["listInbox:/repo:-:-"]);
});

test("/inbox --grep narrows the list through the dep with the pattern", async () => {
  const rendered = "director:\n2. budget review (queued 2m ago) [13 of 4096 chars]";
  const { deps, calls } = fakeDeps({
    listInbox: (root, pattern, roles) => {
      calls.push(`listInbox:${root}:${pattern ?? "-"}:${roles ? roles.join(",") : "-"}`);
      return rendered;
    },
  });
  assert.equal(await runAcpCommand("/inbox --grep budget", ctx(), deps), rendered);
  assert.deepEqual(calls, ["listInbox:/repo:budget:-"]);
});

test("/inbox --role narrows the list through the dep with the role ids", async () => {
  const rendered = "feature:\n1. ship the fix (queued 2m ago) [12 of 4096 chars]";
  const { deps, calls } = fakeDeps({
    listInbox: (root, pattern, roles) => {
      calls.push(`listInbox:${root}:${pattern ?? "-"}:${roles ? roles.join(",") : "-"}`);
      return rendered;
    },
  });
  assert.equal(await runAcpCommand("/inbox --role feature,review", ctx(), deps), rendered);
  assert.deepEqual(calls, ["listInbox:/repo:-:feature,review"]);
});

test("/inbox composes --grep and --role in either order", async () => {
  for (const text of ["/inbox --grep budget --role feature", "/inbox --role feature --grep budget"]) {
    const { deps, calls } = fakeDeps();
    assert.equal(await runAcpCommand(text, ctx(), deps), "every inbox is empty");
    assert.deepEqual(calls, ["listInbox:/repo:budget:feature"], text);
  }
});

test("/inbox --grep keeps a flag-shaped value as the literal pattern", async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(await runAcpCommand("/inbox --grep --role", ctx(), deps), "every inbox is empty");
  assert.deepEqual(calls, ["listInbox:/repo:--role:-"]);
});

test("/inbox --grep refusals answer their sentence and call no dep", async () => {
  const missing = /--grep needs text \(usage: tumwater prompt --list --grep <text>\)/;
  const cases: [string, RegExp][] = [
    ["/inbox --grep", missing],
    ["/inbox --grep a --grep b", /--grep may only be given once/],
  ];
  for (const [text, pattern] of cases) {
    const { deps, calls } = fakeDeps();
    await assert.rejects(() => runAcpCommand(text, ctx(), deps), pattern, text);
    assert.deepEqual(calls, [], text);
  }
  // The empty-value case is a zero-length value token, which the command-word splitter drops,
  // so drive the handler with the token directly.
  const { deps, calls } = fakeDeps();
  await assert.rejects(() => inboxHandler(["--grep", ""], ctx(), deps, []), missing);
  assert.deepEqual(calls, [], "an empty --grep records no call");
});

test("/inbox --role refusals answer the CLI's wording or the usage sentence and call no dep", async () => {
  const usage =
    /\/inbox takes --grep <text>, --role <id>\[,\<id\>\.\.\.\], cancel <role> <n>, top <role> <n>, bottom <role> <n> or edit <role> <n> <text\.\.\.>/;
  const cases: [string, RegExp][] = [
    ["/inbox --role", /--role needs a role id \(e\.g\. `--role feature`\)/],
    ["/inbox --role x", /unknown role: x/],
    ["/inbox --role --json", /--role needs a value \(the next token "--json" is a flag, not a value\)/],
    ["/inbox --role feature --role review", /--role may only be given once/],
    ["/inbox --role feature extra", usage],
    ["/inbox --role feature cancel feature 1", usage],
    ["/inbox --grep budget --role feature --grep more", /--grep may only be given once/],
  ];
  for (const [text, pattern] of cases) {
    const { deps, calls } = fakeDeps();
    await assert.rejects(() => runAcpCommand(text, ctx(), deps), pattern, text);
    assert.deepEqual(calls, [], text);
  }
  const empty = fakeDeps();
  await assert.rejects(
    () => inboxHandler(["--role", ""], ctx(), empty.deps, []),
    /--role needs a role id \(e\.g\. `--role feature`\)/,
  );
  assert.deepEqual(empty.calls, [], "an empty --role records no call");
});

/** A temp project root carrying the config the queue readers resolve role ids through — the
 * prompt-commands fixture's shape, so the /inbox pins below read real queue files. */
function queueRoot(): string {
  const root = tmpdir();
  writeJsonFile(configPath(root), defaultConfig());
  return root;
}

test("/inbox renders the whole team's queue as the CLI's prompt --list prints it", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = queueRoot();
  enqueueRolePrompt(root, DIRECTOR_ROLE, "re-check coverage", Date.now() + 90 * 60_000);
  enqueueRolePrompt(root, DIRECTOR_ROLE, "deliverable now");
  enqueueRolePrompt(root, "feature", "ship the fix");
  const lines = (await runAcpCommand("/inbox", ctx({ root }), defaultTeamControlDeps())).split("\n");
  assert.equal(lines.length, 5);
  assert.equal(lines[0], "director:");
  // The deferred prompt counts down instead of ageing; the deliverable one keeps its age.
  assert.match(lines[1]!, /^1\. re-check coverage \(delivers in 2h\) \[17 of 4096 chars\]$/);
  assert.match(lines[2]!, /^2\. deliverable now \(queued \S+ ago\) \[15 of 4096 chars\]$/);
  assert.equal(lines[3], "feature:");
  assert.match(lines[4]!, /^1\. ship the fix \(queued \S+ ago\) \[12 of 4096 chars\]$/);
});

test("/inbox answers the CLI's whole-inbox empty line on an empty queue", async () => {
  const reply = await runAcpCommand("/inbox", ctx({ root: queueRoot() }), defaultTeamControlDeps());
  assert.equal(reply, "every inbox is empty");
});

/** Enqueue the budget-grep seed: two director prompts (a deferred non-match first, the match
 * second) and two feature prompts (a non-match first, the match second), so a kept row's
 * unfiltered position and its role's section are both visible. */
function seedBudgetQueue(root: string): void {
  enqueueRolePrompt(root, DIRECTOR_ROLE, "re-check coverage", Date.now() + 90 * 60_000);
  enqueueRolePrompt(root, DIRECTOR_ROLE, "budget review");
  enqueueRolePrompt(root, "feature", "ship the fix");
  enqueueRolePrompt(root, "feature", "budget fix");
}

test("/inbox --grep budget keeps matching rows at their unfiltered positions and equals the CLI", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = queueRoot();
  seedBudgetQueue(root);
  const reply = await runAcpCommand("/inbox --grep budget", ctx({ root }), defaultTeamControlDeps());
  const cli = await expectOk(() => cmdPrompt(root, ["--list", "--grep", "budget"]));
  assert.equal(`${reply}\n`, cli.stdout, "the ACP narrowed list is byte-identical to the CLI's");
  const lines = reply.split("\n");
  assert.equal(lines.length, 4);
  assert.equal(lines[0], "director:");
  assert.match(lines[1]!, /^2\. budget review \(queued \S+ ago\) \[13 of 4096 chars\]$/);
  assert.equal(lines[2], "feature:");
  assert.match(lines[3]!, /^2\. budget fix \(queued \S+ ago\) \[10 of 4096 chars\]$/);
  assert.ok(!reply.includes("re-check coverage") && !reply.includes("ship the fix"));
  const upper = await runAcpCommand("/inbox --grep BUDGET", ctx({ root }), defaultTeamControlDeps());
  assert.equal(upper, reply, "the pattern matches case-insensitively");
});

test("/inbox --grep answers the no-match and empty-queue lines", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = queueRoot();
  seedBudgetQueue(root);
  assert.equal(
    await runAcpCommand("/inbox --grep zzz", ctx({ root }), defaultTeamControlDeps()),
    'no queued prompt matches "zzz"',
  );
  assert.equal(
    await runAcpCommand("/inbox --grep budget", ctx({ root: queueRoot() }), defaultTeamControlDeps()),
    "every inbox is empty",
  );
});

test("/inbox --grep matches a flag-shaped pattern as literal text", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = queueRoot();
  enqueueRolePrompt(root, DIRECTOR_ROLE, "mention --role here");
  enqueueRolePrompt(root, DIRECTOR_ROLE, "mention role here");
  const reply = await runAcpCommand("/inbox --grep --role", ctx({ root }), defaultTeamControlDeps());
  const lines = reply.split("\n");
  assert.equal(lines.length, 2);
  assert.equal(lines[0], "director:");
  assert.match(lines[1]!, /^1\. mention --role here \(queued \S+ ago\) \[19 of 4096 chars\]$/);
  assert.ok(!reply.includes("mention role here"));
});

/** Enqueue a seed spanning director, feature, feature's second instance and qa, so a role scope
 * can keep the named sections and their instances while dropping the rest. */
function seedRoleQueue(root: string): void {
  enqueueRolePrompt(root, DIRECTOR_ROLE, "director budget note");
  enqueueRolePrompt(root, "feature", "ship the fix");
  enqueueRolePrompt(root, "feature-2", "budget audit");
  enqueueRolePrompt(root, "qa", "budget check");
}

test("/inbox --role equals the CLI's prompt --list --role and keeps instances", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = queueRoot();
  seedRoleQueue(root);
  const reply = await runAcpCommand("/inbox --role feature,qa", ctx({ root }), defaultTeamControlDeps());
  const cli = await expectOk(() => cmdPrompt(root, ["--list", "--role", "feature,qa"]));
  assert.equal(`${reply}\n`, cli.stdout, "the ACP role-scoped list is byte-identical to the CLI's");
  assert.match(reply, /^feature:\n1\. ship the fix \(queued \S+ ago\) \[12 of 4096 chars\]$/m);
  assert.ok(reply.includes("feature-2:\n1. budget audit"), "the base id keeps its instance's section");
  assert.match(reply, /^qa:\n1\. budget check \(queued \S+ ago\) \[12 of 4096 chars\]$/m);
  assert.ok(!reply.includes("director"));
  const instanceReply = await runAcpCommand("/inbox --role feature", ctx({ root }), defaultTeamControlDeps());
  const instanceCli = await expectOk(() => cmdPrompt(root, ["--list", "--role", "feature"]));
  assert.equal(`${instanceReply}\n`, instanceCli.stdout);
  assert.ok(instanceReply.includes("feature-2:\n1. budget audit"), "a base id includes its instances");
});

test("/inbox composes --grep and --role in either order, byte-identical to the CLI", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = queueRoot();
  seedBudgetQueue(root);
  enqueueRolePrompt(root, "qa", "budget check");
  const cli = await expectOk(() => cmdPrompt(root, ["--list", "--role", "feature", "--grep", "budget"]));
  for (const text of ["/inbox --grep budget --role feature", "/inbox --role feature --grep budget"]) {
    const reply = await runAcpCommand(text, ctx({ root }), defaultTeamControlDeps());
    assert.equal(`${reply}\n`, cli.stdout, text);
  }
  const cliOrder = await expectOk(() => cmdPrompt(root, ["--list", "--grep", "budget", "--role", "feature"]));
  const replyOrder = await runAcpCommand("/inbox --grep budget --role feature", ctx({ root }), defaultTeamControlDeps());
  assert.equal(`${replyOrder}\n`, cliOrder.stdout, "flag order in the CLI agrees too");
});

test("/inbox answers the role-scoped empty and no-match lines", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = queueRoot();
  seedRoleQueue(root);
  assert.equal(
    await runAcpCommand("/inbox --role clean", ctx({ root }), defaultTeamControlDeps()),
    "clean's inbox is empty",
  );
  assert.equal(
    await runAcpCommand("/inbox --role feature --grep zzz", ctx({ root }), defaultTeamControlDeps()),
    'no queued prompt matches "zzz"',
  );
  const emptyScopes = queueRoot();
  enqueueRolePrompt(emptyScopes, DIRECTOR_ROLE, "only director is queued");
  assert.equal(
    await runAcpCommand("/inbox --role feature,qa", ctx({ root: emptyScopes }), defaultTeamControlDeps()),
    "every listed inbox is empty (feature, qa)",
  );
});

// The `/reviews` queue view: the CLI's post-merge review prose through the same read the CLI
// and the dashboard render — the one-shot list, the one-entry detail and the past-the-end
// sentence — with every other word refusing before any read runs.

/** A tmpdir root whose queue file holds the two entries the /reviews pins read: one rejected
 * (role feature, one recorded reason) and one waiting (role qa), neither dated. */
function reviewQueueRoot(reason: string): string {
  const root = tmpdir();
  writeJsonFile(postReviewPath(root), {
    pending: [
      { commit: "aaaaaaaa11111111111111111111111111111111", role: "feature", summary: "ship the fix", rejected: [reason] },
      { commit: "bbbbbbbb22222222222222222222222222222222", role: "qa", summary: "wait for the drain" },
    ],
  });
  return root;
}

test("/reviews answers the CLI's unscoped list shape over the real queue read", async () => {
  const root = reviewQueueRoot("the gate failed");
  const lines = (await runAcpCommand("/reviews", ctx({ root }), defaultTeamControlDeps())).split("\n");
  assert.equal(lines[0], "post-merge review queue (2 entries):");
  assert.equal(lines[1], "  1. feature aaaaaaaa · ship the fix · [rejected — the gate failed]");
  assert.equal(lines[2], "  2. qa bbbbbbbb · wait for the drain");
});

test("/reviews annotates the entry a runner is reviewing right now over the real runner state", async () => {
  // The annotation is the seam's own work over the CLI's read: reviewingRuns' map keys each
  // entry by its commit, the bracket names the runner the state holds — not the entry's role —
  // and the elapsed rides the dep's Date.now() over the run's start stamp.
  const root = reviewQueueRoot("the gate failed");
  saveRunnerState(root, {
    ...freshRunnerState("feature"),
    running: true,
    phase: "review",
    reviewing: "bbbbbbbb22222222222222222222222222222222",
    lastRunStartedAt: Date.now() - 2 * 60 * 60 * 1000,
  });
  const lines = (await runAcpCommand("/reviews", ctx({ root }), defaultTeamControlDeps())).split("\n");
  assert.equal(lines[0], "post-merge review queue (2 entries):");
  assert.equal(lines[1], "  1. feature aaaaaaaa · ship the fix · [rejected — the gate failed]");
  assert.equal(lines[2], "  2. qa bbbbbbbb · wait for the drain · [reviewing — feature 2h ago]");
});

test("/reviews answers the empty-queue line exactly for a missing or empty queue file", async () => {
  const missing = tmpdir();
  assert.equal(
    await runAcpCommand("/reviews", ctx({ root: missing }), defaultTeamControlDeps()),
    "post-merge review queue empty",
  );
  const empty = tmpdir();
  writeJsonFile(postReviewPath(empty), { pending: [] });
  assert.equal(
    await runAcpCommand("/reviews", ctx({ root: empty }), defaultTeamControlDeps()),
    "post-merge review queue empty",
  );
});

test("/reviews --show answers the nth entry in full over the real queue read", async () => {
  const root = reviewQueueRoot("the gate failed on the merge check");
  const shown = await runAcpCommand("/reviews --show 1", ctx({ root }), defaultTeamControlDeps());
  const lines = shown.split("\n");
  assert.equal(lines[0], "post-merge review 1: feature aaaaaaaa — ship the fix");
  assert.ok(!shown.includes("· queued"), "an undated entry carries no queued line");
  assert.equal(lines[1], "Rejection reasons:");
  assert.equal(lines[2], "- the gate failed on the merge check");
  assert.equal(
    await runAcpCommand("/reviews --show 2", ctx({ root }), defaultTeamControlDeps()),
    "post-merge review 2: qa bbbbbbbb — wait for the drain",
  );
  assert.equal(
    await runAcpCommand("/reviews --show 3", ctx({ root }), defaultTeamControlDeps()),
    "No post-merge review at position 3 — /reviews lists the numbers.",
  );
});

test("/reviews answers each core's prose verbatim, the calls carrying the root", async () => {
  const list = fakeDeps();
  assert.equal(await runAcpCommand("/reviews", ctx(), list.deps), "post-merge review queue empty");
  assert.deepEqual(list.calls, ["listPostReviews:/repo"]);
  const show = fakeDeps();
  assert.equal(await runAcpCommand("/reviews --show 2", ctx(), show.deps), "shown review");
  assert.deepEqual(show.calls, ["showPostReview:/repo:2"]);
});

test("/reviews --show with a rest that is not exactly --show <n> refuses without reading", async () => {
  const { deps, calls } = fakeDeps();
  for (const text of [
    "/reviews --show",
    "/reviews --show 0",
    "/reviews --show x",
    "/reviews --show 1 extra",
  ]) {
    await assert.rejects(
      () => runAcpCommand(text, ctx(), deps),
      /reviews --show takes a review number: \/reviews --show <n>/,
    );
  }
  assert.deepEqual(calls, [], "every refusal reads nothing");
});

test("/reviews refuses every other word with the usage sentence, reading nothing", async () => {
  const { deps, calls } = fakeDeps();
  for (const text of [
    "/reviews --json",
    "/reviews -f",
    "/reviews whatever",
    "/reviews --accept",
    "/reviews --accept 0",
    "/reviews --accept x",
    "/reviews --accept 1 extra",
    "/reviews --accept 1 --expect-commit",
    "/reviews --accept 1 --role feature",
    "/reviews --role feature stray",
  ]) {
    await assert.rejects(
      () => runAcpCommand(text, ctx(), deps),
      /reviews takes --show <n>, --accept <n> \[--expect-commit <sha>\], or the filters --role <id>\[,\<id\>\.\.\.\], --status <state>\[,\<state\>\.\.\.\] and --grep <text> — \/reviews lists the queue, \/reviews --show <n> shows one entry in full, \/reviews --accept <n> accepts one unreviewed/,
    );
  }
  assert.deepEqual(calls, [], "every refusal reads nothing");
});

test("/reviews refuses bad filter values and repeated flags with the CLI's wording, reading nothing", async () => {
  const { deps, calls } = fakeDeps();
  await assert.rejects(() => runAcpCommand("/reviews --role nope", ctx(), deps), /unknown role: nope/);
  await assert.rejects(() => runAcpCommand("/reviews --status bogus", ctx(), deps), /waiting.*failing.*reviewing.*rejected.*fixed/);
  await assert.rejects(() => runAcpCommand("/reviews --grep", ctx(), deps), /reviews --grep needs text \(usage: tumwater reviews --grep <text>\)/);
  await assert.rejects(() => reviewsHandler(["--grep", ""], ctx(), deps, []), /reviews --grep needs text/);
  await assert.rejects(() => runAcpCommand("/reviews --status", ctx(), deps), /reviews --status needs a value/);
  await assert.rejects(() => reviewsHandler(["--status", ""], ctx(), deps, []), /reviews --status needs a value/);
  await assert.rejects(() => runAcpCommand("/reviews --role", ctx(), deps), /--role needs a role id/);
  await assert.rejects(() => reviewsHandler(["--role", ""], ctx(), deps, []), /--role needs a role id/);
  await assert.rejects(() => runAcpCommand("/reviews --role feature --role qa", ctx(), deps), /--role may only be given once/);
  await assert.rejects(() => runAcpCommand("/reviews --status rejected --status failing", ctx(), deps), /--status may only be given once/);
  await assert.rejects(() => runAcpCommand("/reviews --grep a --grep b", ctx(), deps), /--grep may only be given once/);
  await assert.rejects(() => runAcpCommand("/reviews --role --status", ctx(), deps), /--role needs a value \(the next token "--status" is a flag, not a value\)/);
  await assert.rejects(
    () => runAcpCommand("/reviews --role qa", ctx(), deps),
    /unknown role: qa \(valid ids: director, feature, review\)/,
    "roles validate against deps.knownRoleIds",
  );
  assert.deepEqual(calls, [], "every refusal reads nothing");
});

/** A tmpdir root whose queue holds the three entries the filter pins read: a rejected feature
 * entry whose body matches "stale", a waiting qa entry, and a failing bugfix entry whose body
 * mentions "crlf" but whose summary does not. */
function filterQueueRoot(): string {
  const root = tmpdir();
  writeJsonFile(postReviewPath(root), {
    pending: [
      {
        commit: "aaaaaaaa11111111111111111111111111111111",
        role: "feature",
        summary: "ship the fix",
        body: "the stale gate cache",
        rejected: ["the gate failed"],
      },
      { commit: "bbbbbbbb22222222222222222222222222222222", role: "qa", summary: "wait for the drain" },
      {
        commit: "cccccccc33333333333333333333333333333333",
        role: "bugfix",
        summary: "hold the merge",
        body: "the crlf rule trips",
        failures: 1,
      },
    ],
  });
  return root;
}

test("/reviews --role, --status and --grep filter the real queue under whole-queue positions", async () => {
  const root = filterQueueRoot();
  const deps = defaultTeamControlDeps();
  const role = (await runAcpCommand("/reviews --role feature", ctx({ root }), deps)).split("\n");
  assert.equal(role[0], "post-merge review queue (1 of 3, --role feature):");
  assert.equal(role[1], "  1. feature aaaaaaaa · ship the fix · [rejected — the gate failed]");

  const status = (await runAcpCommand("/reviews --status rejected", ctx({ root }), deps)).split("\n");
  assert.equal(status[0], "post-merge review queue (1 of 3, --status rejected):");
  assert.equal(status[1], "  1. feature aaaaaaaa · ship the fix · [rejected — the gate failed]");

  const grep = (await runAcpCommand("/reviews --grep crlf", ctx({ root }), deps)).split("\n");
  assert.equal(grep[0], "post-merge review queue (1 of 3, --grep crlf):");
  assert.ok(grep[1]!.startsWith("  3. bugfix cccccccc · hold the merge"), "keeps its whole-queue number");
  const upper = (await runAcpCommand("/reviews --grep CRLF", ctx({ root }), deps)).split("\n");
  assert.equal(upper[0], "post-merge review queue (1 of 3, --grep CRLF):");
  assert.equal(upper[1], grep[1], "grep matches case-insensitively");

  const composed = await runAcpCommand("/reviews --grep stale --role feature --status rejected", ctx({ root }), deps);
  assert.equal(
    composed,
    await runAcpCommand("/reviews --role feature --status rejected --grep stale", ctx({ root }), deps),
    "the three filters compose in any order",
  );
  assert.match(composed, /^post-merge review queue \(1 of 3, --role feature --status rejected --grep stale\):/);
});

test("/reviews filter misses and empty-queue answers use the CLI's lines", async () => {
  const root = filterQueueRoot();
  const deps = defaultTeamControlDeps();
  assert.equal(
    await runAcpCommand("/reviews --role clean", ctx({ root }), deps),
    "no post-merge reviews for clean (post-merge review queue holds 3)",
  );
  assert.equal(
    await runAcpCommand("/reviews --grep zzz", ctx({ root }), deps),
    "no post-merge reviews matching --grep zzz (post-merge review queue holds 3)",
  );
  assert.equal(
    await runAcpCommand("/reviews --grep zzz --role feature --status rejected", ctx({ root }), deps),
    "no post-merge reviews matching --role feature --status rejected --grep zzz (post-merge review queue holds 3)",
  );
  assert.equal(
    await runAcpCommand("/reviews --role feature --status rejected", ctx({ root: tmpdir() }), deps),
    "post-merge review queue empty",
  );
});

test("/reviews --grep searches a flag-shaped value as literal text, not a rival flag", async () => {
  const root = tmpdir();
  writeJsonFile(postReviewPath(root), {
    pending: [
      { commit: "aaaaaaaa11111111111111111111111111111111", role: "feature", summary: "mention --role here" },
      { commit: "bbbbbbbb22222222222222222222222222222222", role: "qa", summary: "wait for the drain" },
    ],
  });
  const reply = await runAcpCommand("/reviews --grep --role", ctx({ root }), defaultTeamControlDeps());
  const lines = reply.split("\n");
  assert.equal(lines[0], "post-merge review queue (1 of 2, --grep --role):");
  assert.ok(lines[1]!.startsWith("  1. feature aaaaaaaa"));
});

test("/reviews passes the parsed filters to listPostReviews in a fixed shape", async () => {
  const { deps, calls } = fakeDeps();
  await runAcpCommand("/reviews --grep stale --status rejected --role feature", ctx(), deps);
  await runAcpCommand("/reviews --role feature", ctx(), deps);
  assert.deepEqual(calls, [
    "listPostReviews:/repo:feature:rejected:stale",
    "listPostReviews:/repo:feature:-:-",
  ]);
});

test("/reviews --accept answers the fake's sentence and records the position and the guard", async () => {
  const { deps, calls } = fakeDeps();
  const reply = await runAcpCommand("/reviews --accept 1", ctx(), deps);
  assert.equal(reply, "accepted the post-merge review");
  assert.deepEqual(calls, ["acceptPostReview:1"]);
  const guarded = fakeDeps();
  const shown = await runAcpCommand(
    "/reviews --accept 2 --expect-commit bbbbbbbb22222222222222222222222222222222",
    ctx(),
    guarded.deps,
  );
  assert.equal(shown, "accepted the post-merge review");
  assert.deepEqual(guarded.calls, ["acceptPostReview:2:bbbbbbbb22222222222222222222222222222222"]);
});

test("/reviews --accept refuses a flag-shaped --expect-commit value with the CLI's wording", async () => {
  const { deps, calls } = fakeDeps();
  await assert.rejects(
    () => runAcpCommand("/reviews --accept 1 --expect-commit --json", ctx(), deps),
    /--expect-commit needs a value \(the next token "--json" is a flag, not a value\)/,
  );
  assert.deepEqual(calls, [], "the refusal reads and records nothing");
});

test("/reviews --accept retires the nth entry over the real accept core", async () => {
  const root = reviewQueueRoot("the gate failed");
  const reply = await runAcpCommand("/reviews --accept 1", ctx({ root }), defaultTeamControlDeps());
  assert.equal(reply, "accepted post-merge review entry 1 unreviewed: feature aaaaaaaa — ship the fix");
  const after = readJson<{ pending: { commit: string }[] }>(postReviewPath(root));
  assert.deepEqual(
    after.pending.map((entry) => entry.commit),
    ["bbbbbbbb22222222222222222222222222222222"],
    "the accepted entry is gone and the rest stay in order",
  );
  const lines = (await runAcpCommand("/reviews", ctx({ root }), defaultTeamControlDeps())).split("\n");
  assert.equal(lines[1], "  1. qa bbbbbbbb · wait for the drain");
});

test("/reviews --accept --expect-commit pins the position to the entry the list printed", async () => {
  const guarded = reviewQueueRoot("the gate failed");
  const reply = await runAcpCommand(
    "/reviews --accept 1 --expect-commit aaaaaaaa11111111111111111111111111111111",
    ctx({ root: guarded }),
    defaultTeamControlDeps(),
  );
  assert.equal(reply, "accepted post-merge review entry 1 unreviewed: feature aaaaaaaa — ship the fix");
  const after = readJson<{ pending: { commit: string }[] }>(postReviewPath(guarded));
  assert.deepEqual(after.pending.map((entry) => entry.commit), ["bbbbbbbb22222222222222222222222222222222"]);
  const stale = reviewQueueRoot("the gate failed");
  await assert.rejects(
    () =>
      runAcpCommand(
        "/reviews --accept 1 --expect-commit bbbbbbbb22222222222222222222222222222222",
        ctx({ root: stale }),
        defaultTeamControlDeps(),
      ),
    /post-merge review 1 is now feature aaaaaaaa — the list changed since you read it; nothing changed/,
  );
  const still = readJson<{ pending: { commit: string }[] }>(postReviewPath(stale));
  assert.equal(still.pending.length, 2, "the list-changed refusal wrote nothing");
});

test("/reviews --accept refuses a position past the end over the real core, writing nothing", async () => {
  const root = reviewQueueRoot("the gate failed");
  await assert.rejects(
    () => runAcpCommand("/reviews --accept 3", ctx({ root }), defaultTeamControlDeps()),
    /no post-merge review at position 3 \(post-merge review queue holds 2\) — valid: 1-2/,
  );
  const still = readJson<{ pending: { commit: string }[] }>(postReviewPath(root));
  assert.equal(still.pending.length, 2, "the out-of-range refusal wrote nothing");
});

test("/reviews --accept refuses a settled entry whose repair already merged, writing nothing", async () => {
  const root = tmpdir();
  writeJsonFile(postReviewPath(root), {
    pending: [
      {
        commit: "aaaaaaaa11111111111111111111111111111111",
        role: "feature",
        summary: "ship the fix",
        fixed: "cccccccc33333333333333333333333333333333",
      },
      { commit: "bbbbbbbb22222222222222222222222222222222", role: "qa", summary: "wait for the drain" },
    ],
  });
  await assert.rejects(
    () => runAcpCommand("/reviews --accept 1", ctx({ root }), defaultTeamControlDeps()),
    /post-merge review 1 already merged its fix on main — nothing to accept/,
  );
  const still = readJson<{ pending: { commit: string }[] }>(postReviewPath(root));
  assert.equal(still.pending.length, 2, "the settled refusal wrote nothing");
});

test("/inbox cancel <role> <n> resolves the role and answers the core's outcome prose", async () => {
  const { deps, calls } = fakeDeps();
  const reply = await runAcpCommand("/inbox cancel feature 2", ctx(), deps);
  assert.equal(reply, "cancelled: the queued prompt");
  assert.deepEqual(calls, ["cancelInboxAt:feature:2"], "the cancel commits and wakes nothing");
});

test("/inbox refuses every rest but `--grep`, `cancel`, `top`, `bottom` or `edit`", async () => {
  const refusals = [
    "/inbox --grep a extra",
    "/inbox --grep a cancel feature 1",
    "/inbox --role feature extra",
    "/inbox --role feature cancel feature 1",
    "/inbox cancel",
    "/inbox cancel feature",
    "/inbox cancel feature x",
    "/inbox cancel feature 0",
    "/inbox cancel feature -1",
    "/inbox cancel feature 007",
    "/inbox cancel feature 99999999999999999999",
    "/inbox cancel feature 2 extra",
    "/inbox top",
    "/inbox top feature",
    "/inbox top feature x",
    "/inbox bottom",
    "/inbox bottom feature 2 extra",
    "/inbox edit",
    "/inbox edit feature",
    "/inbox edit feature x text",
    "/inbox edit feature 0 text",
    "/inbox edit feature 2",
    "/inbox edit feature 2   ",
    "/inbox bogus",
  ];
  for (const text of refusals) {
    const { deps, calls } = fakeDeps();
    await assert.rejects(
      () => runAcpCommand(text, ctx(), deps),
      /\/inbox takes --grep <text>, --role <id>\[,\<id\>\.\.\.\], cancel <role> <n>, top <role> <n>, bottom <role> <n> or edit <role> <n> <text\.\.\.>/,
      text,
    );
    assert.deepEqual(calls, [], `${text} records no call`);
  }
});

test("/inbox cancel refuses a position that overflows Number.isInteger as the usage sentence", async () => {
  const { deps, calls } = fakeDeps();
  await assert.rejects(
    () => runAcpCommand(`/inbox cancel feature ${"9".repeat(400)}`, ctx(), deps),
    /\/inbox takes --grep <text>, --role <id>\[,\<id\>\.\.\.\], cancel <role> <n>, top <role> <n>, bottom <role> <n> or edit <role> <n> <text\.\.\.>/,
  );
  assert.deepEqual(calls, [], "the overflow position never reaches the cancel core");
});

test("/inbox cancel with an unknown role answers the CLI's wording and cancels nothing", async () => {
  const { deps, calls } = fakeDeps();
  await assert.rejects(() => runAcpCommand("/inbox cancel nope 1", ctx(), deps), /unknown role: nope/);
  assert.deepEqual(calls, []);
});

test("/inbox cancel feature 2 retracts the second queued prompt over the CLI's own core", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = queueRoot();
  enqueueRolePrompt(root, "feature", "first for feature");
  enqueueRolePrompt(root, "feature", "second for feature");
  const reply = await runAcpCommand("/inbox cancel feature 2", ctx({ root }), defaultTeamControlDeps());
  assert.equal(reply, "cancelled: second for feature");
  const files = queuedFiles(root, "feature");
  assert.equal(files.length, 1);
  assert.ok(fs.readFileSync(files[0]!, "utf8").endsWith("first for feature"));
  // The one-core contract: the same queue state through the CLI's scoped
  // cancel prints the same line.
  const cliRoot = queueRoot();
  enqueueRolePrompt(cliRoot, "feature", "first for feature");
  enqueueRolePrompt(cliRoot, "feature", "second for feature");
  const r = await expectOk(() => cmdPrompt(cliRoot, ["--cancel", "2", "--role", "feature"]));
  assert.equal(r.stdout, "cancelled: second for feature\n");
});

test("/inbox cancel past the role's queue answers the CLI's own miss sentence", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = queueRoot();
  enqueueRolePrompt(root, "feature", "first for feature");
  enqueueRolePrompt(root, "feature", "second for feature");
  await assert.rejects(
    () => runAcpCommand("/inbox cancel feature 3", ctx({ root }), defaultTeamControlDeps()),
    /no prompt at position 3 for feature \(2 in the inbox\) — valid: 1-2/,
  );
  assert.equal(queuedFiles(root, "feature").length, 2, "a miss changes no file");
});

test("/inbox cancel answers the gone sentence when the role took the prompt first", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = queueRoot();
  const dir = roleInboxDir(root, "feature");
  fs.mkdirSync(dir, { recursive: true }); // the gone fixture never queues, so the dir is not yet made
  const gone = path.join(dir, `${Date.now()}-000001-${process.pid}.md`);
  fs.symlinkSync(path.join(dir, "vanished-target.md"), gone);
  const reply = await runAcpCommand("/inbox cancel feature 1", ctx({ root }), defaultTeamControlDeps());
  assert.equal(reply, "prompt 1 is no longer in the inbox — feature already took it");
  assert.ok(fs.lstatSync(gone).isSymbolicLink(), "the gone outcome removes nothing");
});

test("/inbox top feature 2 moves the second prompt to the head of the queue over the CLI's own core", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = queueRoot();
  enqueueRolePrompt(root, "feature", "first");
  enqueueRolePrompt(root, "feature", "second");
  const reply = await runAcpCommand("/inbox top feature 2", ctx({ root }), defaultTeamControlDeps());
  assert.equal(reply, "topped: second");
  const files = queuedFiles(root, "feature");
  assert.equal(files.length, 2, "the move reorders the queue, never duplicates it");
  assert.ok(fs.readFileSync(files[0]!, "utf8").endsWith("second"));
  assert.ok(fs.readFileSync(files[1]!, "utf8").endsWith("first"));
  // The one-core contract: the same queue state through the CLI's scoped --top prints the
  // same line.
  const cliRoot = queueRoot();
  enqueueRolePrompt(cliRoot, "feature", "first");
  enqueueRolePrompt(cliRoot, "feature", "second");
  const r = await expectOk(() => cmdPrompt(cliRoot, ["--top", "2", "--role", "feature"]));
  assert.equal(r.stdout, "topped: second\n");
});

test("/inbox bottom feature 1 sends the head prompt to the back and topping it back restores the queue", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = queueRoot();
  enqueueRolePrompt(root, "feature", "first");
  enqueueRolePrompt(root, "feature", "second");
  const bottomed = await runAcpCommand("/inbox bottom feature 1", ctx({ root }), defaultTeamControlDeps());
  assert.equal(bottomed, "moved to the back: first");
  let files = queuedFiles(root, "feature");
  assert.ok(fs.readFileSync(files[0]!, "utf8").endsWith("second"));
  assert.ok(fs.readFileSync(files[1]!, "utf8").endsWith("first"));
  const topped = await runAcpCommand("/inbox top feature 2", ctx({ root }), defaultTeamControlDeps());
  assert.equal(topped, "topped: first");
  files = queuedFiles(root, "feature");
  assert.ok(fs.readFileSync(files[0]!, "utf8").endsWith("first"));
  assert.ok(fs.readFileSync(files[1]!, "utf8").endsWith("second"));
  // The build note's corrected reading of criterion (1): on the flipped queue [second, first]
  // position 1 is *second*, so /inbox bottom feature 1 answers moved to the back: second —
  // the preview names the moved prompt, not the position.
  const flipped = await runAcpCommand("/inbox bottom feature 1", ctx({ root }), defaultTeamControlDeps());
  assert.equal(flipped, "moved to the back: first");
  const flippedBottom = await runAcpCommand("/inbox bottom feature 1", ctx({ root }), defaultTeamControlDeps());
  assert.equal(flippedBottom, "moved to the back: second");
  files = queuedFiles(root, "feature");
  assert.ok(fs.readFileSync(files[0]!, "utf8").endsWith("first"));
  assert.ok(fs.readFileSync(files[1]!, "utf8").endsWith("second"));
});

test("/inbox top and bottom answer the cores' no-op and miss throws with every queue file unchanged", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = queueRoot();
  enqueueRolePrompt(root, "feature", "first");
  enqueueRolePrompt(root, "feature", "second");
  const misses: Array<[string, RegExp]> = [
    ["/inbox top feature 1", /prompt 1 for feature is already first/],
    ["/inbox bottom feature 2", /prompt 2 for feature is already last/],
    ["/inbox top feature 5", /no prompt at position 5 for feature \(2 in the inbox\) — valid: 1-2/],
  ];
  for (const [text, expected] of misses) {
    await assert.rejects(() => runAcpCommand(text, ctx({ root }), defaultTeamControlDeps()), expected, text);
    assert.equal(queuedFiles(root, "feature").length, 2, `${text} changes no file`);
  }
});

test("/inbox top answers the gone sentence when the role took the prompt first", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = queueRoot();
  enqueueRolePrompt(root, "feature", "first");
  enqueueRolePrompt(root, "feature", "second");
  const files = queuedFiles(root, "feature");
  // The cancel entry's wiring-pin technique, at position 2 — position 1 is the core's
  // already-first refusal, which stays ahead of the move's read: the second prompt's queue
  // file becomes a dangling symlink, so the role took it between listing and move.
  fs.rmSync(files[1]!);
  fs.symlinkSync(path.join(roleInboxDir(root, "feature"), "vanished-target.md"), files[1]!);
  const reply = await runAcpCommand("/inbox top feature 2", ctx({ root }), defaultTeamControlDeps());
  assert.equal(reply, "prompt 2 is no longer in the inbox — feature already took it");
  assert.ok(fs.lstatSync(files[1]!).isSymbolicLink(), "the gone outcome removes nothing");
});

test("/inbox bottom answers the gone sentence when the role took the prompt first", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = queueRoot();
  enqueueRolePrompt(root, "feature", "first");
  enqueueRolePrompt(root, "feature", "second");
  const files = queuedFiles(root, "feature");
  // The top entry's wiring-pin technique, at position 1 — the already-last refusal fires only
  // at the queue's last position, not this one, so the head prompt's queue file becomes a
  // dangling symlink and the role took it between listing and move.
  fs.rmSync(files[0]!);
  fs.symlinkSync(path.join(roleInboxDir(root, "feature"), "vanished-target.md"), files[0]!);
  const reply = await runAcpCommand("/inbox bottom feature 1", ctx({ root }), defaultTeamControlDeps());
  assert.equal(reply, "prompt 1 is no longer in the inbox — feature already took it");
  assert.ok(fs.lstatSync(files[0]!).isSymbolicLink(), "the gone outcome removes nothing");
});

test("/inbox top and bottom resolve the role and answer the deps' outcome prose", async () => {
  const { deps, calls } = fakeDeps();
  const topped = await runAcpCommand("/inbox top feature 2", ctx(), deps);
  assert.equal(topped, "topped: the queued prompt");
  const bottomed = await runAcpCommand("/inbox bottom feature 2", ctx(), deps);
  assert.equal(bottomed, "moved to the back: the queued prompt");
  assert.deepEqual(calls, ["topInboxAt:feature:2", "bottomInboxAt:feature:2"], "the moves commit and wake nothing");
});

test("/inbox top with an unknown role answers the CLI's wording and moves nothing", async () => {
  const { deps, calls } = fakeDeps();
  await assert.rejects(() => runAcpCommand("/inbox top nope 1", ctx(), deps), /unknown role: nope/);
  assert.deepEqual(calls, []);
});

test("/inbox edit <role> <n> <text...> resolves the role and answers the deps' outcome prose", async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(await runAcpCommand("/inbox edit feature 2 new text", ctx(), deps), "edited: the queued prompt");
  assert.deepEqual(calls, ["editInboxAt:feature:2:new text"]);
});

test("/inbox edit joins inline words and body lines, and takes body lines alone when inline is empty", async () => {
  const { deps, calls } = fakeDeps();
  await runAcpCommand("/inbox edit feature 2\nline one\nline two", ctx(), deps);
  await runAcpCommand("/inbox edit feature 1 inline words\nline one", ctx(), deps);
  assert.deepEqual(calls, ["editInboxAt:feature:2:line one\nline two", "editInboxAt:feature:1:inline words\nline one"]);
});

test("/inbox edit with an unknown role answers the CLI's wording and edits nothing", async () => {
  const { deps, calls } = fakeDeps();
  await assert.rejects(() => runAcpCommand("/inbox edit nope 1 text", ctx(), deps), /unknown role: nope/);
  assert.deepEqual(calls, []);
});

test("/inbox edit refusals touch no queue file", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = queueRoot();
  enqueueRolePrompt(root, "feature", "first");
  const file = queuedFiles(root, "feature")[0]!;
  const before = fs.readFileSync(file, "utf8");
  for (const text of [
    "/inbox edit",
    "/inbox edit feature",
    "/inbox edit feature x text",
    "/inbox edit feature 0 text",
    "/inbox edit feature 2",
    "/inbox edit feature 2   ",
  ]) {
    await assert.rejects(
      () => runAcpCommand(text, ctx({ root }), defaultTeamControlDeps()),
      /\/inbox takes --grep <text>, --role <id>\[,\<id\>\.\.\.\], cancel <role> <n>, top <role> <n>, bottom <role> <n> or edit <role> <n> <text\.\.\.>/,
      text,
    );
    assert.equal(fs.readFileSync(file, "utf8"), before, `${text} changes no file`);
  }
});

test("/inbox edit feature 2 rewrites the second queued prompt in place over the CLI's own core", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = queueRoot();
  enqueueRolePrompt(root, "feature", "first for feature");
  enqueueRolePrompt(root, "feature", "second for feature");
  const before = queuedFiles(root, "feature");
  const reply = await runAcpCommand("/inbox edit feature 2 rewritten text", ctx({ root }), defaultTeamControlDeps());
  assert.equal(reply, "edited: rewritten text");
  const after = queuedFiles(root, "feature");
  assert.deepEqual(after, before, "the queue file keeps its name and position");
  assert.ok(fs.readFileSync(after[1]!, "utf8").endsWith("rewritten text"));
  // The one-core contract: the same queue state through the CLI's scoped --edit prints the
  // same line.
  const cliRoot = queueRoot();
  enqueueRolePrompt(cliRoot, "feature", "first for feature");
  enqueueRolePrompt(cliRoot, "feature", "second for feature");
  const r = await expectOk(() => cmdPrompt(cliRoot, ["--edit", "2", "rewritten text", "--role", "feature"]));
  assert.equal(r.stdout, "edited: rewritten text\n");
});

test("/inbox edit writes body lines as the replacement text and answers the core's preview", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = queueRoot();
  enqueueRolePrompt(root, "feature", "first");
  const reply = await runAcpCommand("/inbox edit feature 1\nfirst line\nsecond line", ctx({ root }), defaultTeamControlDeps());
  assert.equal(reply, "edited: first line\nsecond line");
  assert.ok(fs.readFileSync(queuedFiles(root, "feature")[0]!, "utf8").endsWith("first line\nsecond line"));
});

test("/inbox edit keeps a deferred prompt's marker and image reference beside the new text", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = queueRoot();
  const dueMs = Date.now() + 60 * 60_000;
  const file = enqueueRolePrompt(root, "feature", "old text\n[image attached: /tmp/shot.png]", dueMs);
  const reply = await runAcpCommand("/inbox edit feature 1 corrected text", ctx({ root }), defaultTeamControlDeps());
  assert.match(reply, /^edited: corrected text/);
  const raw = fs.readFileSync(file, "utf8");
  assert.ok(raw.includes("tumwater:not-before "), "the deferral marker rides onto the rewrite");
  assert.match(raw, /corrected text/);
  assert.ok(raw.includes("[image attached: /tmp/shot.png]"), "the image reference line survives the edit");
});

test("/inbox edit past the role's queue answers the CLI's own miss sentence", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = queueRoot();
  enqueueRolePrompt(root, "feature", "first for feature");
  enqueueRolePrompt(root, "feature", "second for feature");
  await assert.rejects(
    () => runAcpCommand("/inbox edit feature 3 new text", ctx({ root }), defaultTeamControlDeps()),
    /no prompt at position 3 for feature \(2 in the inbox\) — valid: 1-2/,
  );
  assert.equal(queuedFiles(root, "feature").length, 2, "a miss changes no file");
});

test("/inbox edit answers the gone sentence when the role took the prompt first", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = queueRoot();
  enqueueRolePrompt(root, "feature", "first");
  enqueueRolePrompt(root, "feature", "second");
  const files = queuedFiles(root, "feature");
  fs.rmSync(files[1]!);
  fs.symlinkSync(path.join(roleInboxDir(root, "feature"), "vanished-target.md"), files[1]!);
  const reply = await runAcpCommand("/inbox edit feature 2 new text", ctx({ root }), defaultTeamControlDeps());
  assert.equal(reply, "prompt 2 is no longer in the inbox — feature already took it");
  assert.ok(fs.lstatSync(files[1]!).isSymbolicLink(), "the gone outcome removes nothing");
});

test("/inbox edit refuses an over-cap replacement with the CLI's length sentence", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = queueRoot();
  enqueueRolePrompt(root, "feature", "first");
  const file = queuedFiles(root, "feature")[0]!;
  const before = fs.readFileSync(file, "utf8");
  const overCap = "x".repeat(DIRECTOR_PROMPT_MAX_CHARS + 1);
  await assert.rejects(
    () => runAcpCommand(`/inbox edit feature 1 ${overCap}`, ctx({ root }), defaultTeamControlDeps()),
    /shorten it to at most/,
  );
  assert.equal(fs.readFileSync(file, "utf8"), before, "an over-cap edit leaves the file unchanged");
});

test("session/set_mode maps stopped to stopNow, running to launch or resume, paused to pause", async () => {
  const stopped = fakeDeps();
  assert.deepEqual(await applyAcpMode("stopped", ctx(), stopped.deps),
    { currentModeId: "stopped", reply: "The team is not running — nothing to stop." });
  assert.deepEqual(stopped.calls, [], "a down team is not signalled");
  const running = fakeDeps({ readLiveness: () => ({ state: "running", root: "/repo", pid: 1 }), readPaused: () => true });
  assert.deepEqual(await applyAcpMode("running", ctx(), running.deps),
    { currentModeId: "running", reply: "The team runs again." });
  assert.deepEqual(running.calls, ["resumeEveryone"]);
  const launch = fakeDeps();
  assert.equal((await applyAcpMode("running", ctx(), launch.deps)).currentModeId, "stopped");
  assert.deepEqual(launch.calls, ["startTeam"]);
  const paused = fakeDeps({ readLiveness: () => ({ state: "running", root: "/repo", pid: 1 }) });
  assert.equal((await applyAcpMode("paused", ctx(), paused.deps)).currentModeId, "paused");
  assert.deepEqual(paused.calls, ["pauseEveryone"]);
});

test("the paused mode is refused while the team is stopped", async () => {
  const { deps, calls } = fakeDeps();
  await assert.rejects(
    () => applyAcpMode("paused", ctx(), deps),
    (err: unknown) => err instanceof RpcError && err.message.includes("team is stopped; pick running"),
  );
  assert.deepEqual(calls, []);
});

/** A server over injected controls on a real temp repo: the two session-level guarantees
 * part 6 adds — the mode picker's mapping and the session/new command list. */
function serverRig(controls: Partial<TeamControlDeps>): {
  client: ReturnType<typeof acpClientOver>;
  calls: string[];
} {
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  const calls: string[] = [];
  const { deps } = fakeDeps({
    readLiveness: () => { calls.push("readLiveness"); return { state: "running", root: "/repo", pid: 4242 }; },
    readPaused: () => false,
    stopNow: () => { calls.push("stopNow"); return "signalled"; },
    ...controls,
  });
  let n = 0;
  runAcpServer({
    input: toAgent,
    output: fromAgent,
    version: "0.0.0-test",
    newSessionId: () => `tw-cmd-${++n}`,
    sessionOpen: fixedRunningSessionOpen(),
    controls: deps,
  });
  return { client: acpClientOver(toAgent, fromAgent), calls };
}

function git(cwd: string, ...args: string[]): void {
  execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], { cwd });
}

test("session/new offers the initialized command list without /start while the team runs", async () => {
  const repo = tmpdir();
  git(repo, "init", "-b", "main");
  fs.writeFileSync(path.join(repo, "tumwater.json"), "{}\n");
  const { client } = serverRig({});
  await client.request("session/new", { cwd: repo });
  // Wait for the session/update frames the response schedules, then read the offer frame.
  while (!client.notifications.some((n) => (n.params as { update?: { sessionUpdate?: string } }).update?.sessionUpdate === "available_commands_update"))
    await client.nextNotification("session/update");
  const frame = client.notifications.find((n) =>
    (n.params as { update?: { sessionUpdate?: string } }).update?.sessionUpdate === "available_commands_update");
  const names = ((frame!.params as { update: { availableCommands: { name: string }[] } }).update.availableCommands)
    .map((c) => c.name);
  assert.deepEqual(names, ["help", "status", "stop", "pause", "resume", "wake", "abort", "prompt", "inbox", "plan", "bug", "backlog", "questions", "answer", "reviews", "report", "doctor", "history"]);
});

test("the default copyMainConfig copies byte-identically and a mid-copy kill leaves no truncated config", async () => {
  const repo = tmpdir();
  git(repo, "init", "-b", "main");
  const body = '{ "project": "acp-copy", "ünïcode": true }\n';
  fs.writeFileSync(path.join(repo, "tumwater.json"), body);
  git(repo, "add", "-A");
  git(repo, "commit", "-m", "seed");
  const wt = path.join(tmpdir("acp-copy-wt-"), "wt");
  git(repo, "worktree", "add", wt, "-b", "acp-copy");
  const copy = defaultTeamControlDeps().copyMainConfig;
  await copy(wt);
  assert.deepEqual(fs.readFileSync(path.join(wt, "tumwater.json")), Buffer.from(body));

  // The process dies partway through the copy's write: the copy must answer the failure with
  // the target left absent-or-old, never a truncated config a later run would keep forever.
  fs.rmSync(path.join(wt, "tumwater.json"));
  const undo = dieMidWrite();
  try {
    await assert.rejects(() => copy(wt), /killed mid-write/);
    assert.equal(fs.existsSync(path.join(wt, "tumwater.json")), false);
    assert.deepEqual(fs.readdirSync(wt).filter((f) => f.startsWith("tumwater.json.tmp-")), []);
  } finally {
    undo();
  }
});

test("session/set_mode stopped answers the new mode and signs the team down", async () => {
  const repo = tmpdir();
  git(repo, "init", "-b", "main");
  fs.writeFileSync(path.join(repo, "tumwater.json"), "{}\n");
  const { client, calls } = serverRig({});
  const { sessionId } = await client.request("session/new", { cwd: repo }) as { sessionId: string };
  const result = await client.request("session/set_mode", { sessionId, modeId: "stopped" }) as { currentModeId: string };
  assert.equal(result.currentModeId, "stopped");
  assert.ok(calls.includes("stopNow"));
});
