/** Part 9's reattach (src/acp/acp-session-state.ts + src/acp/acp-catch-up.ts) over the
 * in-process server: a session opens, its process goes away while the team works, and a new
 * server instance resuming the same session id gets one catch-up message whose counts match the
 * events appended in the gap — across a log rotation — reports each pending prompt's fate, and
 * resumes the feed at the gap's end with no duplicate cards. A team that went down in the gap is
 * reported and never started; an unknown session id errors. The team reads are injected per
 * test: no team, no launcher, no clock. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { agentCapabilities } from "../src/acp/acp-server.js";
import { INVALID_PARAMS_CODE } from "../src/acp/acp-rpc.js";
import { loadSessionState } from "../src/acp/acp-session-state.js";
import { logEvent } from "../src/events/events.js";
import { eventsLogPath, orchestratorStatePath, acpSessionStatePath } from "../src/paths.js";
import { submitRolePromptAndWake } from "../src/operator/operator-intent.js";
import { queuedFiles } from "../src/inbox/inbox.js";
import { promptIdFromText } from "../src/inbox/prompt-not-before.js";
import type { TeamFacts } from "../src/acp/acp-session-open.js";
import type { TeamLiveness } from "../src/team/team-liveness.js";
import type { DetachedStartOutcome } from "../src/cli/cli-start-detach.js";
import { agentText, sessionUpdates, sessionOpenServerRig, sendTextPrompt, type AcpUpdateNote, type AcpClient } from "./helpers/acp-client.js";
import { acpRepo } from "./fixtures/repo-fixtures.js";
import { sleep } from "./helpers/wait.js";

interface Rig {
  client: AcpClient;
  launches: string[][];
}

/** The rig's greeting facts: merge branch main, no spend or running roles, no supervisor. */
const REATTACH_FACTS: TeamFacts = {
  mergeBranch: "main",
  spend: { spentUsd: 0, capUsd: 0 },
  rolesRunning: 0,
  supervisorPid: null,
  openQuestionCount: 0,
};

function serverRig(opts: { states: TeamLiveness[]; outcome?: DetachedStartOutcome }): Rig {
  return sessionOpenServerRig({ ...opts, facts: REATTACH_FACTS, feedIntervalMs: 15 });
}

interface ResumeResult {
  sessionId: string;
  modes?: { currentModeId: string; availableModes: { id: string }[] };
  configOptions?: { id: string; currentValue: string }[];
}

const cardTitles = (notes: AcpUpdateNote[]): string[] =>
  notes.filter((n) => n.update.sessionUpdate === "tool_call").map((n) => n.update.title ?? "");

/** The agent's message chunks among `notes`. */
const texts = (notes: AcpUpdateNote[]): string[] =>
  notes.filter((n) => n.update.sessionUpdate === "agent_message_chunk").map(agentText);

/** Open a session on `dir` and settle its greeting (title + one message). Returns the id. */
async function openSession(client: AcpClient, dir: string): Promise<string> {
  const result = await client.request("session/new", { cwd: dir }) as { sessionId: string };
  await sessionUpdates(client, 2);
  return result.sessionId;
}

const waitMs = (ms = 60): Promise<void> => sleep(ms);

test("initialize advertises loadSession and the session.resume capability", () => {
  const caps = agentCapabilities();
  assert.deepEqual(caps.sessionCapabilities, { resume: {} });
  assert.equal(caps.loadSession, true);
});

test("resume counts the gap across a rotation, reports nothing else, and the feed continues clean", async () => {
  const dir = acpRepo();
  const first = serverRig({ states: [{ state: "running", pid: 101 }] });
  const sessionId = await openSession(first.client, dir);
  // Paseo closes the idle process: the peer stream ends, the state file is flushed.
  first.client.close();
  await waitMs();
  // The team works while the agent is away — two events, then a rotation, then two more.
  logEvent(dir, { source: "tumwater", type: "run_start", run: 1 });
  logEvent(dir, { source: "feature", type: "merged", commit: "abc1234def5678", summary: "the fix" });
  fs.renameSync(eventsLogPath(dir), eventsLogPath(dir) + ".1");
  logEvent(dir, { source: "bugfix", type: "run_end", run: 2, result: "error", error: "boom" });
  logEvent(dir, { source: "tumwater", type: "question_posted", question: "which backend?" });

  const second = serverRig({ states: [{ state: "running", pid: 202 }] });
  const result = await second.client.request("session/resume", { sessionId, cwd: dir }) as ResumeResult;
  assert.equal(result.sessionId, sessionId, "the resumed session keeps its id");
  assert.equal(result.modes?.currentModeId, "running");
  assert.deepEqual(result.configOptions?.map((o) => o.id), ["feed", "send_to"]);

  // Exactly one catch-up message follows the response — no title, no replayed cards.
  const notes = await sessionUpdates(second.client, 1);
  assert.deepEqual(second.client.frameOrder.slice(0, 2), ["response", "notification:session/update"]);
  const [catchUp] = texts(notes);
  assert.match(catchUp!, /While the agent was closed: 1 run, 1 merge, 1 problem run, 1 new question\./);

  // The feed continues from the gap's end: a new merge arrives as one card, and nothing in the
  // gap was re-shown (the gap's merged event must not produce a second card).
  logEvent(dir, { source: "feature", type: "merged", commit: "1234abc5678def", summary: "the next" });
  const after = await sessionUpdates(second.client, 2);
  const cards = cardTitles(after.slice(1));
  assert.equal(cards.length, 1, "only the new merge is carded");
  assert.match(cards[0]!, /merged 1234abc/);

  // The state file carries the resumed session's new cursor.
  const state = loadSessionState(dir, sessionId);
  assert.notEqual(state, null);
  assert.ok(state!.cursor.ts > 0, "the cursor advanced past the gap");
  first.client.close();
  second.client.close();
});

test("resume skips a rotated archive the cursor has already seen and counts only the gap's events", async () => {
  const dir = acpRepo();
  const first = serverRig({ states: [{ state: "running", pid: 101 }] });
  // One oversized line lands first: it pushes the archive past the 64 KB tail window so the
  // skip's windowed read is distinguishable from a whole-file read below, and the window then
  // starts mid-line — the torn-fragment drop is exercised too. Two events follow, so the
  // session's seeded cursor names the last one: after the rotation below, the archive's newest
  // event is exactly at the cursor — the whole file is already seen.
  logEvent(dir, { source: "feature", type: "wake", padding: "x".repeat(80 * 1024) });
  logEvent(dir, { source: "tumwater", type: "run_start", run: 1 });
  logEvent(dir, { source: "feature", type: "merged", commit: "abc1234def5678", summary: "the fix" });
  const sessionId = await openSession(first.client, dir);
  first.client.close();
  await waitMs();
  // A distinct moment past the cursor, then the event the resumed session must count.
  await waitMs(5);
  fs.renameSync(eventsLogPath(dir), eventsLogPath(dir) + ".1");
  logEvent(dir, { source: "bugfix", type: "question_posted", question: "which backend?" });

  // The skip is a read-path decision the catch-up message cannot show, so record every
  // fs.readSync length the resume makes: the archive's whole-file read (readCompleteLines'
  // single size-length call) is the only read at least as long as the archive, and the tail
  // window answers with exactly one ARCHIVE_TAIL_BYTES-length read. fs.readFileSync goes
  // through Node's internal binding, not this export, so state-file reads add no noise.
  const archivePath = eventsLogPath(dir) + ".1";
  const archiveSize = fs.statSync(archivePath).size;
  assert.ok(archiveSize > 64 * 1024, "the fixture archive outgrows the tail window");
  const readLengths: number[] = [];
  const realReadSync = fs.readSync;
  (fs as { readSync: unknown }).readSync = function (...args: unknown[]): number {
    const got = Reflect.apply(realReadSync, fs, args) as number;
    readLengths.push(typeof args[3] === "number" ? (args[3] as number) : -1);
    return got;
  };
  const second = serverRig({ states: [{ state: "running", pid: 202 }] });
  try {
    await second.client.request("session/resume", { sessionId, cwd: dir });
    const notes = await sessionUpdates(second.client, 1);
    const [catchUp] = texts(notes);
    // The skipped archive's seen events contribute nothing (the pre-rotation merge is not
    // re-counted), and the live log's one new event is the whole gap.
    assert.match(catchUp!, /While the agent was closed: 1 new question\./);
    assert.ok(
      !readLengths.some((len) => len >= archiveSize),
      `the fully-seen archive was never read whole (reads: ${readLengths.join(", ")})`,
    );
    assert.ok(readLengths.includes(64 * 1024), "the skip answered from the 64 KB tail window");
  } finally {
    (fs as { readSync: unknown }).readSync = realReadSync;
  }
  first.client.close();
  second.client.close();
});

test("resume reports a pending prompt read in the gap and one still queued with its position", async () => {
  const dir = acpRepo();
  // The turn's own liveness read is the product's: an orchestrator.json naming this process
  // makes the checkout read as running, so the prompts' turns stay open (queued, never taken).
  fs.mkdirSync(path.dirname(orchestratorStatePath(dir)), { recursive: true });
  fs.writeFileSync(orchestratorStatePath(dir), JSON.stringify({ pid: process.pid }));
  const first = serverRig({ states: [{ state: "running", pid: 101 }] });
  const sessionId = await openSession(first.client, dir);
  // Two prompts whose turns stay open (the team reads running via the orchestrator.json above,
  // and no runner dequeues). The second one replaces the first turn, but both queue files —
  // and both pending records — stand.
  void sendTextPrompt(first.client, sessionId, "fix the tests").catch(() => {});
  await waitMs();
  void sendTextPrompt(first.client, sessionId, "ship it").catch(() => {});
  await waitMs();
  const queued = queuedFiles(dir, "director");
  assert.equal(queued.length, 2);
  const takenFile = queued.find((f) => fs.readFileSync(f, "utf8").includes("fix the tests"))!;
  const takenId = promptIdFromText(fs.readFileSync(takenFile, "utf8"))!;
  // Paseo closes the agent; the queue file stays (no dequeue happens in the test).
  first.client.close();
  await waitMs();

  // In the gap the director dequeues the first prompt (its queue file goes) and its run
  // merges; the second prompt stays queued.
  fs.unlinkSync(takenFile);
  logEvent(dir, { source: "director", type: "prompt_taken", promptId: takenId, run: 812 });
  logEvent(dir, { source: "director", type: "run_end", run: 812, result: "merged", summary: "fixed" });
  submitRolePromptAndWake(dir, "director", "ship it");

  const second = serverRig({ states: [{ state: "running", pid: 202 }] });
  await second.client.request("session/resume", { sessionId, cwd: dir });
  const notes = await sessionUpdates(second.client, 1);
  const [catchUp] = texts(notes);
  assert.match(catchUp!, /"fix the tests" — read by director run #812: merged\./);
  assert.match(catchUp!, /"ship it" — still queued, position 1\./);
  // The pending set left the state file once both prompts resolved their fates.
  const state = loadSessionState(dir, sessionId);
  assert.deepEqual(state?.pendingPrompts ?? [], []);
  first.client.close();
  second.client.close();
});

test("resume reports a team down in the gap and never starts one", async () => {
  const dir = acpRepo();
  const first = serverRig({ states: [{ state: "running", pid: 101 }] });
  const sessionId = await openSession(first.client, dir);
  first.client.close();
  await waitMs();
  logEvent(dir, { source: "tumwater", type: "supervisor_exit", reason: "exit code 1" });

  const second = serverRig({ states: [{ state: "down" }] });
  const result = await second.client.request("session/resume", { sessionId, cwd: dir }) as ResumeResult;
  assert.equal(result.modes?.currentModeId, "stopped", "the team reads stopped");
  const notes = await sessionUpdates(second.client, 1);
  const lines = texts(notes);
  assert.match(lines[0]!, /team down — supervisor exited: exit code 1/);
  assert.equal(second.launches.length, 0, "resume never starts a team");
  first.client.close();
  second.client.close();
});

test("session/load reopens a saved session like resume, with one catch-up and no team started", async () => {
  const dir = acpRepo();
  const first = serverRig({ states: [{ state: "running", pid: 101 }] });
  const sessionId = await openSession(first.client, dir);
  first.client.close();
  await waitMs();
  logEvent(dir, { source: "feature", type: "merged", commit: "abc1234def5678", summary: "the fix" });

  const second = serverRig({ states: [{ state: "running", pid: 202 }] });
  const result = await second.client.request("session/load", { sessionId, cwd: dir }) as ResumeResult;
  assert.equal(result.sessionId, sessionId, "the loaded session keeps its id");
  assert.equal(result.modes?.currentModeId, "running");
  assert.deepEqual(result.configOptions?.map((o) => o.id), ["feed", "send_to"]);
  const notes = await sessionUpdates(second.client, 1);
  const [catchUp] = texts(notes);
  assert.match(catchUp!, /While the agent was closed: 1 merge\./);
  assert.equal(second.launches.length, 0, "load never starts a team");
  first.client.close();
  second.client.close();
});

test("session/load with an unknown session id or missing cwd answers like resume", async () => {
  const dir = acpRepo();
  const rig = serverRig({ states: [{ state: "running", pid: 101 }] });
  await assert.rejects(
    rig.client.request("session/load", { sessionId: "tw-0123456789abcdef", cwd: dir }),
    /open a new agent/,
  );
  await assert.rejects(rig.client.request("session/load", { sessionId: "tw-aabbccdd" }));
  const missingCwd = await rig.client.nextError();
  assert.equal(missingCwd.code, INVALID_PARAMS_CODE);
  assert.equal(missingCwd.message, "session/load needs a session id and a cwd directory");
  await assert.rejects(rig.client.request("session/resume", { sessionId: "tw-aabbccdd" }));
  const resumeMissing = await rig.client.nextError();
  assert.equal(resumeMissing.code, INVALID_PARAMS_CODE);
  assert.equal(resumeMissing.message, "session/resume needs a session id and a cwd directory");
  assert.equal(rig.launches.length, 0);
  rig.client.close();
});

test("resume with an unknown session id asks for a new agent", async () => {
  const dir = acpRepo();
  const rig = serverRig({ states: [{ state: "running", pid: 101 }] });
  await assert.rejects(
    rig.client.request("session/resume", { sessionId: "tw-0123456789abcdef", cwd: dir }),
    /open a new agent/,
  );
  // A traversal-shaped id is refused the same way, never read as a path.
  await assert.rejects(
    rig.client.request("session/resume", { sessionId: "../../etc/passwd", cwd: dir }),
    /open a new agent/,
  );
  rig.client.close();
});

// The fragment pins above leave the wire contract itself free: the refusal's full wording and
// its code are what loadSessionState's doc calls the one error every "no saved state" case
// answers, and what a peer reads off the wire. Each arm gets the exact frame, byte for byte.
test("resume's two miss arms answer the one unknown-session refusal in full", async () => {
  const dir = acpRepo();
  const rig = serverRig({ states: [{ state: "running", pid: 101 }] });
  // The malformed-id arm: the id fails isAcpSessionId, so the refusal is built with no state read.
  await assert.rejects(rig.client.request("session/resume", { sessionId: "../../etc/passwd", cwd: dir }));
  const malformed = await rig.client.nextError();
  assert.equal(malformed.code, INVALID_PARAMS_CODE);
  assert.equal(
    malformed.message,
    "unknown session ../../etc/passwd: no saved session state in this checkout — open a new agent instead",
  );
  // The state-miss arm: a well-formed id whose state file is absent answers the same wording.
  await assert.rejects(rig.client.request("session/resume", { sessionId: "tw-aabbccdd", cwd: dir }));
  const missing = await rig.client.nextError();
  assert.equal(missing.code, INVALID_PARAMS_CODE);
  assert.equal(
    missing.message,
    "unknown session tw-aabbccdd: no saved session state in this checkout — open a new agent instead",
  );
  rig.client.close();
});

test("a state file with a malformed pending prompt reads as an unknown session", () => {
  const dir = acpRepo();
  const sessionId = "tw-aabbccdd";
  const file = acpSessionStatePath(dir, sessionId);
  const base = { cwd: dir, cursor: { offset: 0, ts: 0 }, feed: "merges", updatedAt: 0 };
  const write = (pending: unknown): void => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ ...base, pendingPrompts: pending }));
  };
  // An entry missing its preview (the catch-up would word "undefined" into the message)…
  write([{ promptId: "p1", role: "director" }]);
  assert.equal(loadSessionState(dir, sessionId), null);
  // …an entry whose role is not a string (it would reach path.join and throw)…
  write([{}]);
  assert.equal(loadSessionState(dir, sessionId), null);
  // …an entry whose role is a string but carries a traversal segment or a separator: the
  // catch-up read would join it onto the inbox dir (roleInboxDir) and readdir another
  // directory's queue files, so the file is untrusted whole, like every malformed field.
  write([{ promptId: "p1", role: "../../elsewhere", preview: "fix the tests" }]);
  assert.equal(loadSessionState(dir, sessionId), null);
  write([{ promptId: "p1", role: ".", preview: "fix the tests" }]);
  assert.equal(loadSessionState(dir, sessionId), null);
  write([{ promptId: "p1", role: "", preview: "fix the tests" }]);
  assert.equal(loadSessionState(dir, sessionId), null);
  // …and an entry that is not an object at all.
  write(["stale"]);
  assert.equal(loadSessionState(dir, sessionId), null);
  // A well-formed entry still loads, so the guard rejects only the malformed ones.
  write([{ promptId: "p1", role: "director", preview: "fix the tests" }]);
  assert.equal(loadSessionState(dir, sessionId)?.pendingPrompts.length, 1);
});

test("a state file whose cursor carries an unusable stamp reads as an unknown session", () => {
  const dir = acpRepo();
  const sessionId = "tw-aabbccdd";
  const file = acpSessionStatePath(dir, sessionId);
  const base = { cwd: dir, feed: "merges", updatedAt: 0, pendingPrompts: [] };
  const write = (cursor: unknown): void => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ ...base, cursor }));
  };
  // A negative ts would count the team's whole history as the reattach gap…
  write({ offset: 0, ts: -1 });
  assert.equal(loadSessionState(dir, sessionId), null);
  // …and a hand-written `1e999` (which JSON.parse reads as Infinity) would silently empty it.
  // Written as raw text because JSON.stringify turns Infinity into null — the shape a hand edit,
  // not the writer, produces.
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `{"cwd": ${JSON.stringify(dir)}, "cursor": {"offset": 0, "ts": 1e999},
    "feed": "merges", "updatedAt": 0, "pendingPrompts": []}`);
  assert.equal(loadSessionState(dir, sessionId), null);
  // A fractional or negative offset persists a cursor no follow can seed at.
  write({ offset: 1.5, ts: 0 });
  assert.equal(loadSessionState(dir, sessionId), null);
  write({ offset: -1, ts: 0 });
  assert.equal(loadSessionState(dir, sessionId), null);
  // Past Number.MAX_SAFE_INTEGER the stamp is not a millisecond count any reader can compare.
  write({ offset: 0, ts: 2 ** 53 });
  assert.equal(loadSessionState(dir, sessionId), null);
  // The boundary values the writer actually produces still load untouched.
  write({ offset: 0, ts: 0 });
  assert.deepEqual(loadSessionState(dir, sessionId)?.cursor, { offset: 0, ts: 0 });
  write({ offset: 4096, ts: 1733600000000 });
  assert.deepEqual(loadSessionState(dir, sessionId)?.cursor, { offset: 4096, ts: 1733600000000 });
});

test("resume from a state file with a malformed pending prompt asks for a new agent", async () => {
  const dir = acpRepo();
  const sessionId = "tw-aabbccdd";
  const file = acpSessionStatePath(dir, sessionId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({
    cwd: dir, cursor: { offset: 0, ts: 0 }, feed: "merges", updatedAt: 0,
    pendingPrompts: [{}],
  }));
  const rig = serverRig({ states: [{ state: "running", pid: 101 }] });
  // Before the loader's guard this resumed into a crash inside the catch-up read (an unhandled
  // TypeError); it now answers the same documented refusal as a missing session.
  await assert.rejects(
    rig.client.request("session/resume", { sessionId, cwd: dir }),
    /open a new agent/,
  );
  rig.client.close();
});

test("a resumed session keeps its feed level and an empty gap still answers", async () => {
  const dir = acpRepo();
  const first = serverRig({ states: [{ state: "running", pid: 101 }] });
  const sessionId = await openSession(first.client, dir);
  await first.client.request("session/set_config_option", { sessionId, configId: "feed", value: "all" });
  first.client.close();
  await waitMs();

  const second = serverRig({ states: [{ state: "running", pid: 202 }] });
  const result = await second.client.request("session/resume", { sessionId, cwd: dir }) as ResumeResult;
  assert.equal(result.configOptions?.find((o) => o.id === "feed")?.currentValue, "all");
  const notes = await sessionUpdates(second.client, 1);
  const [catchUp] = texts(notes);
  assert.equal(catchUp, "While the agent was closed, nothing changed in the team.");
  first.client.close();
  second.client.close();
});

test("a resumed session accepts each advertised option sent back at its reported value", async () => {
  // Paseo replays the values a session reported (`configId` + `value`) when it reopens the agent;
  // every advertised option must be accepted at its own current value, or the reopen fails.
  const dir = acpRepo();
  const first = serverRig({ states: [{ state: "running", pid: 101 }] });
  const sessionId = await openSession(first.client, dir);
  first.client.close();
  await waitMs();

  const second = serverRig({ states: [{ state: "running", pid: 202 }] });
  const result = await second.client.request("session/resume", { sessionId, cwd: dir }) as ResumeResult;
  const advertised = result.configOptions ?? [];
  assert.ok(advertised.some((o) => o.id === "feed"), "the feed option is advertised");
  for (const option of advertised) {
    const answer = await second.client.request("session/set_config_option", {
      sessionId,
      configId: option.id,
      value: option.currentValue,
    }) as ResumeResult;
    assert.equal(answer.configOptions?.find((o) => o.id === option.id)?.currentValue, option.currentValue);
  }
  first.client.close();
  second.client.close();
});
