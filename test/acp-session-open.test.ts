/** Part 4a's session open (src/acp/acp-session-open.ts) over the in-process server: the five
 * checkout outcomes — started, attached, restarting, the elsewhere refusal, and a failed
 * launch — the mode picker's current id, the title update and the one greeting after the
 * response, the `feed` config option the open answers (the `send to` picker beside it lives in
 * src/acp/acp-config-options.ts and is covered by test/acp-send-to.test.ts), and the
 * update-payload builders the later parts share.
 * The team reads are injected per test: no launcher, no lease, no clock. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  AGENT_MODES,
  TEAM_ELSEWHERE_CODE,
  currentModeId,
  defaultTeamFacts,
  elsewhereError,
  openTeamSession,
  repoDefaultBranch,
  sessionTitle,
  teamMessage,
  type AgentMode,
  type OpenedSession,
  type SessionOpenDeps,
  type TeamFacts,
} from "../src/acp/acp-session-open.js";
import { feedConfigOptions, type ConfigOption } from "../src/acp/acp-config-options.js";
import {
  agentMessageChunk,
  configOptionUpdate,
  currentModeUpdate,
  toolCall,
  toolCallUpdate,
  sessionInfoUpdate,
  type ToolCallKind,
  type ToolCallStatus,
} from "../src/acp/acp-updates.js";
import type { DetachedStartOutcome } from "../src/cli/cli-start-detach.js";
import type { TeamLiveness } from "../src/team/team-liveness.js";
import { todayStamp } from "../src/budget/budget.js";
import { teamLeasePath } from "../src/paths.js";
import { writeJsonFile } from "../src/files/json-files.js";
import { agentText, sessionUpdates, sessionOpenServerRig, acpClientOver, sendTextPrompt, type AcpClient } from "./helpers/acp-client.js";
import { sleep } from "./helpers/wait.js";
import { runAcpServer } from "../src/acp/acp-server.js";
import { PassThrough } from "node:stream";
import { acpRepo, tmpdir } from "./fixtures/repo-fixtures.js";

const FACTS: TeamFacts = {
  mergeBranch: "trunk",
  spend: { spentUsd: 1.5, capUsd: 5 },
  rolesRunning: 3,
  supervisorPid: 7777,
  openQuestionCount: 2,
};

interface Rig {
  client: AcpClient;
  launches: string[][];
}

/** A server with the session-open reads replaced: `states` is the liveness sequence each
 * readLiveness call walks (the last entry repeats), `outcome` the launch's answer, and the
 * facts default to `FACTS` unless the test overrides them. */
function serverRig(opts: {
  states: TeamLiveness[];
  outcome?: DetachedStartOutcome;
  paused?: boolean;
  defaultBranch?: string | null;
  facts?: TeamFacts;
}): Rig {
  return sessionOpenServerRig({ ...opts, facts: opts.facts ?? FACTS, sessionIdPrefix: "tw-open-" });
}

/** The `_meta` the plugin's session/open carries (`tumwater.cards`): a real open from Paseo. */
const CARDS_META = { "tumwater.cards": 1 };

/** A server whose input the test can end (a discovery read closes its side), over the same
 * session-open reads as `serverRig`, with the grace period the test picks. */
function deferredRig(opts: {
  states: TeamLiveness[];
  launchGraceMs: number;
  launchError?: Error;
  controls?: Parameters<typeof runAcpServer>[0]["controls"];
}): Rig & { toAgent: PassThrough } {
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  const launches: string[][] = [];
  let reads = 0;
  runAcpServer({
    input: toAgent,
    output: fromAgent,
    version: "0.0.0-test",
    launchGraceMs: opts.launchGraceMs,
    ...(opts.controls === undefined ? {} : { controls: opts.controls }),
    sessionOpen: {
      readLiveness: () => opts.states[Math.min(++reads - 1, opts.states.length - 1)]!,
      launchTeam: async (root: string, flags: string[]) => {
        launches.push([root, ...flags]);
        if (opts.launchError !== undefined) throw opts.launchError;
        return { status: "started", pid: 4242, log: "/fixture/start.log" };
      },
      readPaused: () => false,
      readDefaultBranch: () => null,
      readTeamFacts: () => FACTS,
    },
  });
  return { client: acpClientOver(toAgent, fromAgent), launches, toAgent };
}

interface NewResult {
  sessionId: string;
  modes?: { currentModeId: string; availableModes: { id: string }[] };
  configOptions?: { id: string; type: string; currentValue: string; options: { value: string }[] }[];
}

test("down opens the session after one detached launch and announces started", async () => {
  const dir = acpRepo();
  const { client, launches } = serverRig({ states: [
    { state: "down" },
    { state: "running", root: dir, pid: 4321 },
  ] });
  const result = await client.request("session/new", { cwd: dir, _meta: CARDS_META }) as NewResult;
  assert.match(result.sessionId, /^tw-open-/);
  assert.equal(launches.length, 1, "the launcher runs exactly once");
  assert.equal(path.basename(launches[0]![0]!), path.basename(dir), "the launch names this checkout");
  assert.deepEqual(launches[0]!.slice(1), [], "no flags ride the launch");
  const notes = await sessionUpdates(client, 2);
  assert.match(agentText(notes[1]!), /^Started the Tumwater team in the background \(supervisor pid 4242\); it merges into trunk\./);
  assert.match(agentText(notes[1]!), /Today's spend: \$1\.50 of the \$5\.00 daily cap\./);
  assert.match(agentText(notes[1]!), /Roles: 3 running\./);
  assert.match(agentText(notes[1]!), /Open questions: 2\./);
  assert.match(agentText(notes[1]!), /Send a message to prompt the director; \/help lists commands\./);
  assert.equal(result.modes?.currentModeId, "running", "the launched team reads running");
});

test("running and restarting attach without launching", async () => {
  const running = serverRig({ states: [{ state: "running", root: "/x", pid: 4321 }] });
  const r1 = await running.client.request("session/new", { cwd: acpRepo() }) as NewResult;
  assert.match(r1.sessionId, /^tw-open-/);
  let notes = await sessionUpdates(running.client, 2);
  assert.match(agentText(notes[1]!), /^Attached to the Tumwater team \(supervisor pid 7777\); it merges into trunk\./);
  assert.equal(running.launches.length, 0);
  assert.equal(r1.modes?.currentModeId, "running");

  const restarting = serverRig({ states: [{ state: "restarting", root: "/x", branch: "main", pid: 55 }] });
  await restarting.client.request("session/new", { cwd: acpRepo() });
  notes = await sessionUpdates(restarting.client, 2);
  assert.match(agentText(notes[1]!), /^The Tumwater team is restarting onto a new build \(supervisor pid 55\); it merges into trunk\./);
  assert.equal(restarting.launches.length, 0, "restarting attaches, it never launches");
});

test("elsewhere refuses with the sentence naming the other checkout and branch, and no launch", async () => {
  const { client, launches } = serverRig({
    states: [{ state: "elsewhere", root: "/other/checkout", branch: "feature-x", pid: 9 }],
  });
  await assert.rejects(
    client.request("session/new", { cwd: acpRepo() }),
    (err: Error) => {
      assert.match(err.message, /running in \/other\/checkout on feature-x/);
      assert.match(err.message, /Open the Tumwater agent there, or stop that team first/);
      assert.match(err.message, /tumwater stop/);
      return true;
    },
  );
  assert.equal(launches.length, 0);
  assert.deepEqual(client.notifications, [], "a refusal opens no session and sends no updates");
});

test("a failing launch still opens the session with the log tail and the retry hint", async () => {
  const dir = acpRepo();
  const { client } = serverRig({
    states: [{ state: "down" }, { state: "down" }],
    outcome: {
      status: "failed",
      log: "/fixture/start.log",
      tail: "boom: the child died",
      reason: "the child exited (code 1)",
    },
  });
  const result = await client.request("session/new", { cwd: dir, _meta: CARDS_META }) as NewResult;
  assert.match(result.sessionId, /^tw-open-/);
  const notes = await sessionUpdates(client, 2);
  const text = agentText(notes[1]!);
  assert.match(text, /The team did not start: the child exited \(code 1\)\./);
  assert.match(text, /Start log \(last lines\):\nboom: the child died/);
  assert.match(text, /Run `tumwater start --detach` to try again\./);
  assert.equal(result.modes?.currentModeId, "stopped", "a failed launch leaves the team stopped");
});

test("a session/new with no _meta answers stopped, and a client that closes never launches", async () => {
  const dir = acpRepo();
  const rig = deferredRig({ states: [{ state: "down" }], launchGraceMs: 10 });
  const result = await rig.client.request("session/new", { cwd: dir }) as NewResult;
  assert.match(result.sessionId, /^tw-/);
  assert.equal(result.modes?.currentModeId, "stopped", "the discovery answer reads the team stopped");
  rig.toAgent.end();
  await sleep(60);
  assert.equal(rig.launches.length, 0, "a discovery read that closes starts no team");
});

test("a session/new with no _meta launches once after the grace period, then sends the mode and the greeting", async () => {
  const dir = acpRepo();
  const rig = deferredRig({
    states: [{ state: "down" }, { state: "running", root: dir, pid: 4321 }],
    launchGraceMs: 10,
  });
  await rig.client.request("session/new", { cwd: dir });
  const notes = await sessionUpdates(rig.client, 4);
  assert.equal(notes[0]!.update.sessionUpdate, "session_info_update", "the title comes first");
  assert.equal(notes[1]!.update.sessionUpdate, "available_commands_update", "then the command table");
  assert.equal(notes[2]!.update.sessionUpdate, "current_mode_update", "the launch settles the mode");
  assert.equal(notes[2]!.update.currentModeId, "running");
  assert.match(agentText(notes[3]!), /^Started the Tumwater team in the background \(supervisor pid 4242\); it merges into trunk\./);
  assert.equal(rig.launches.length, 1, "the grace period launches exactly once");
});

test("a prompt on a session with no _meta launches the stopped team once, before the grace period ends", async () => {
  const dir = acpRepo();
  const rig = deferredRig({
    states: [{ state: "down" }, { state: "running", root: dir, pid: 4321 }],
    launchGraceMs: 60_000,
  });
  const { sessionId } = await rig.client.request("session/new", { cwd: dir }) as { sessionId: string };
  await sendTextPrompt(rig.client, sessionId, "hello");
  assert.equal(rig.launches.length, 1, "the prompt is the proof, so the launch runs at once");
});

test("a grace-period launch that throws reports the reason instead of crashing the server", async () => {
  const dir = acpRepo();
  const rig = deferredRig({ states: [{ state: "down" }], launchGraceMs: 10, launchError: new Error("spawn EACCES") });
  await rig.client.request("session/new", { cwd: dir });
  const notes = await sessionUpdates(rig.client, 3);
  assert.equal(agentText(notes[2]!), "Could not start the Tumwater team: spawn EACCES");
  assert.equal(rig.launches.length, 1, "the timer tried the launch once");
});

test("a paused pick on a session with no _meta launches the stopped team once, then pauses it", async () => {
  const dir = acpRepo();
  const calls: string[] = [];
  const rig = deferredRig({
    states: [{ state: "down" }, { state: "running", root: dir, pid: 4321 }],
    launchGraceMs: 60_000,
    controls: {
      readLiveness: () => (rig.launches.length > 0 ? { state: "running", root: dir, pid: 4242 } : { state: "down" }),
      readPaused: () => false,
      pauseEveryone: () => { calls.push("pauseEveryone"); return true; },
    },
  });
  const { sessionId } = await rig.client.request("session/new", { cwd: dir }) as { sessionId: string };
  const result = await rig.client.request("session/set_mode", { sessionId, modeId: "paused" }) as { currentModeId: string };
  assert.equal(rig.launches.length, 1, "the pick is the proof, so the launch runs before the mode applies");
  assert.deepEqual(calls, ["pauseEveryone"], "the pause reaches the team the launch started");
  assert.equal(result.currentModeId, "paused");
});

test("an uninitialized checkout opens with no launch and no modes", async () => {
  const dir = tmpdir("acp-open-bare-");
  execFileSync("git", ["init", "-b", "main"], { cwd: dir }); // No tumwater.json.
  const { client, launches } = serverRig({ states: [{ state: "down" }] });
  const result = await client.request("session/new", { cwd: dir }) as NewResult;
  assert.match(result.sessionId, /^tw-open-/);
  assert.equal(result.modes, undefined);
  assert.equal(result.configOptions, undefined);
  assert.equal(launches.length, 0);
  const notes = await sessionUpdates(client, 1);
  assert.match(agentText(notes[0]!), /not initialized/);
});

test("the current mode follows liveness and the pause marker", () => {
  assert.equal(currentModeId({ state: "running" }, false), "running");
  assert.equal(currentModeId({ state: "running" }, true), "paused");
  assert.equal(currentModeId({ state: "restarting" }, false), "running");
  assert.equal(currentModeId({ state: "restarting" }, true), "paused");
  assert.equal(currentModeId({ state: "down" }, true), "stopped", "a pause marker outlives the team");
  assert.equal(currentModeId({ state: "down" }, false), "stopped");
  const dir = acpRepo();
  const rig = serverRig({ states: [{ state: "running", root: dir, pid: 1 }], paused: true });
  return rig.client.request("session/new", { cwd: dir }).then((res) => {
    assert.equal((res as NewResult).modes?.currentModeId, "paused");
    assert.deepEqual(
      (res as NewResult).modes?.availableModes.map((m) => m.id),
      ["running", "paused", "stopped"],
      "the picker's fixed order",
    );
    assert.deepEqual((res as NewResult).modes?.availableModes, AGENT_MODES);
  });
});

test("the title update and the one message follow the response, in order", async () => {
  const dir = acpRepo("trunk");
  const rig = serverRig({ states: [{ state: "running", root: dir, pid: 1 }], defaultBranch: "main" });
  const result = await rig.client.request("session/new", { cwd: dir }) as NewResult;
  const notes = await sessionUpdates(rig.client, 3);
  assert.deepEqual(rig.client.frameOrder, [
    "response",
    "notification:session/update",
    "notification:session/update",
    "notification:session/update",
  ]);
  assert.equal(notes[0]!.update.sessionUpdate, "session_info_update");
  assert.equal(notes[0]!.update.title, `Tumwater · ${path.basename(dir)} · trunk`);
  assert.equal(notes[1]!.update.sessionUpdate, "agent_message_chunk");
  assert.equal(
    notes.filter((note) => note.update.sessionUpdate === "agent_message_chunk").length,
    1,
    "exactly one message",
  );
  assert.equal(result.sessionId, notes[0]!.sessionId);
});

test("the title drops the branch suffix on the default branch, and with no known default", () => {
  assert.equal(sessionTitle("proj", "main", "main"), "Tumwater · proj");
  assert.equal(sessionTitle("proj", "trunk", "main"), "Tumwater · proj · trunk");
  assert.equal(sessionTitle("proj", "trunk", null), "Tumwater · proj", "an unknown default earns no suffix");
  assert.equal(sessionTitle("proj", null, "main"), "Tumwater · proj");
  assert.equal(sessionTitle("proj", "", "main"), "Tumwater · proj");
});

test("repoDefaultBranch reads origin/HEAD's symbolic ref, null when unset", () => {
  const dir = tmpdir("acp-open-head-");
  execFileSync("git", ["init", "-b", "main"], { cwd: dir });
  assert.equal(repoDefaultBranch(dir), null);
  const head = path.join(dir, ".git", "refs", "remotes", "origin", "HEAD");
  fs.mkdirSync(path.dirname(head), { recursive: true });
  fs.writeFileSync(head, "ref: refs/remotes/origin/devline\n");
  assert.equal(repoDefaultBranch(dir), "devline");
  fs.writeFileSync(head, "0123456789abcdef0123456789abcdef01234567\n");
  assert.equal(repoDefaultBranch(dir), null, "a raw sha is not a branch name");
});

test("the response carries the feed select option with merges as the default", async () => {
  const dir = acpRepo();
  const rig = serverRig({ states: [{ state: "running", root: dir, pid: 1 }] });
  const result = await rig.client.request("session/new", { cwd: dir }) as NewResult;
  // Part 12/13: the `feed` select leads and stays exactly as part 4b pinned; the `send to`
  // role picker rides beside it (test/acp-send-to.test.ts covers that option's behavior).
  assert.deepEqual(result.configOptions?.[0], {
    id: "feed",
    name: "Activity feed",
    description: "how much of the team's activity the session shows between prompts",
    type: "select",
    currentValue: "merges",
    options: [
      { value: "quiet", name: "Quiet", description: "team state changes only" },
      { value: "merges", name: "Merges", description: "state changes, merges and director runs" },
      { value: "all", name: "All", description: "every run as its own card" },
    ],
  });
  assert.deepEqual(result.configOptions?.[0], feedConfigOptions()[0]);
  assert.equal(result.configOptions?.[1]?.id, "send_to");
});

test("elsewhereError carries the implementation-defined code and the refusal sentence", () => {
  const err = elsewhereError({ state: "elsewhere", root: "/c", branch: "b", pid: 3 });
  assert.equal(err.code, TEAM_ELSEWHERE_CODE);
  assert.equal(
    err.message,
    "This repository's team is running in /c on b. Open the Tumwater agent there, or stop that " +
      "team first (`tumwater stop` in that checkout).",
  );
});

test("openTeamSession refuses before launching anywhere else", async () => {
  let launched = false;
  const deps: SessionOpenDeps = {
    readLiveness: () => ({ state: "elsewhere", root: "/c", branch: "b" }),
    launchTeam: async () => { launched = true; return { status: "failed", log: "" }; },
    readPaused: () => false,
    readDefaultBranch: () => null,
    readTeamFacts: () => FACTS,
  };
  await assert.rejects(
    openTeamSession(deps, { toplevel: "/c", project: "p", branch: "b" }),
    /running in \/c on b/,
  );
  assert.equal(launched, false);
});

test("defaultTeamFacts reads the config's baseBranch, the cap and the questions", () => {
  // The fixture repo has a tumwater.json of "{}" and no QUESTIONS.md: no baseBranch, the
  // default cap (0 disables it), zero running roles with no orchestrator, no questions.
  const dir = acpRepo();
  const facts = defaultTeamFacts(dir, { branch: "trunk", state: "down" });
  assert.equal(facts.mergeBranch, "trunk", "no baseBranch: the checkout's own branch");
  assert.ok(facts.spend !== null && facts.spend.capUsd >= 0);
  assert.equal(facts.rolesRunning, null);
  assert.equal(facts.openQuestionCount, 0);
  assert.equal(facts.supervisorPid, null, "no lease file: no supervisor pid");
});

test("defaultTeamFacts reads a configured baseBranch, today's spend, the running roles and the questions", () => {
  // Populated fixtures for the four arms the "{}"-config test leaves out: the config's
  // baseBranch wins over the checkout's branch; the spend is the runner's day window against
  // the configured cap; the roles come from the running orchestrator's info file; the
  // questions from QUESTIONS.md's ## Open section.
  const dir = tmpdir("acp-open-facts-");
  fs.writeFileSync(
    path.join(dir, "tumwater.json"),
    JSON.stringify({ baseBranch: "develop", maxDailyCostUsd: 10, roles: { qa: { enabled: true } } }) + "\n",
  );
  fs.mkdirSync(path.join(dir, ".tumwater", "state"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, ".tumwater", "state", "qa.json"),
    JSON.stringify({ dayStamp: todayStamp(), dayCostUsd: 1.25 }) + "\n",
  );
  fs.writeFileSync(
    path.join(dir, ".tumwater", "state", "orchestrator.json"),
    JSON.stringify({ roles: ["qa", "coverage"] }) + "\n",
  );
  fs.writeFileSync(
    path.join(dir, "QUESTIONS.md"),
    "# Questions\n\n## Open\n\n### Should the greeting state a stale spend?\n\n### Or drop it?\n",
  );
  const facts = defaultTeamFacts(dir, { branch: "trunk", state: "running" });
  assert.equal(facts.mergeBranch, "develop", "baseBranch wins over the checkout's own branch");
  assert.deepEqual(facts.spend, { spentUsd: 1.25, capUsd: 10 });
  assert.equal(facts.rolesRunning, 2, "the info file's role list length while the team runs");
  assert.equal(facts.openQuestionCount, 2);
});

test("defaultTeamFacts reads the lease's supervisorPid, and a malformed lease reads no pid", () => {
  // The lease lives in the repository's shared git dir (teamLeasePath): a valid record gives
  // the facts its pid, and a record the lease's shape gate rejects (a non-integer pid) drops
  // the whole lease to "no data", so the facts answer null — never a crash, never a stale pid.
  const dir = acpRepo();
  const leaseFile = teamLeasePath(dir);
  assert.notEqual(leaseFile, undefined, "acpRepo()'d dir has a shared git dir");
  writeJsonFile(leaseFile!, { root: dir, branch: "main", supervisorPid: 9001, startedAt: 1 });
  const facts = defaultTeamFacts(dir, { branch: "trunk", state: "down" });
  assert.equal(facts.supervisorPid, 9001, "the lease record's pid, verbatim");

  const torn = acpRepo();
  const tornFile = teamLeasePath(torn);
  assert.notEqual(tornFile, undefined);
  writeJsonFile(tornFile!, { root: torn, branch: "main", supervisorPid: 1.5, startedAt: 1 });
  assert.equal(
    defaultTeamFacts(torn, { branch: "trunk", state: "down" }).supervisorPid,
    null,
    "a shape-gate-rejected lease reads as no lease",
  );
});

test("the update builders pin the wire shapes the later parts share", () => {
  const kinds: ToolCallKind[] = ["execute", "read", "edit", "search", "fetch", "other"];
  const completed: ToolCallStatus = "completed";
  assert.deepEqual(kinds.length, 6);
  assert.deepEqual(agentMessageChunk("hi"), {
    sessionUpdate: "agent_message_chunk",
    content: { type: "text", text: "hi" },
  });
  assert.deepEqual(sessionInfoUpdate({ title: "T" }), {
    sessionUpdate: "session_info_update",
    title: "T",
  });
  assert.deepEqual(currentModeUpdate("paused"), {
    sessionUpdate: "current_mode_update",
    currentModeId: "paused",
  });
  assert.deepEqual(configOptionUpdate([{ id: "feed" }]), {
    sessionUpdate: "config_option_update",
    configOptions: [{ id: "feed" }],
  });
  assert.deepEqual(toolCall({ toolCallId: "c1", status: "in_progress", kind: "execute", title: "bash" }), {
    sessionUpdate: "tool_call",
    toolCallId: "c1",
    status: "in_progress",
    kind: "execute",
    title: "bash",
  });
  assert.deepEqual(toolCallUpdate({ toolCallId: "c1", status: completed }), {
    sessionUpdate: "tool_call_update",
    toolCallId: "c1",
    status: "completed",
  });
});

test("the greeting's merge fallback and the open shapes stay typed", async () => {
  // No readable config means no merge branch to state: the message says so plainly.
  const text = teamMessage({ state: "running" }, null, { ...FACTS, mergeBranch: null });
  assert.match(text, /it merges into this checkout's current branch\./);
  const modes: AgentMode[] = AGENT_MODES;
  const options: ConfigOption[] = feedConfigOptions();
  assert.equal(modes.length, 3);
  assert.equal(options[0]?.id, "feed");
  // The server folds openTeamSession's answer; pin its shape through the direct call too.
  const opened: OpenedSession = await openTeamSession(
    {
      readLiveness: () => ({ state: "running" }),
      launchTeam: async () => { throw new Error("never"); },
      readPaused: () => false,
      readDefaultBranch: () => "main",
      readTeamFacts: () => FACTS,
    },
    { toplevel: "/c", project: "p", branch: "trunk" },
  );
  assert.equal(opened.modes.currentModeId, "running");
  assert.deepEqual(opened.configOptions, options);
  assert.equal(opened.updates.length, 2);
});

test("the greeting states an absent failure reason and an unreadable log honestly", () => {
  // TeamFacts' contract: nulls mean "no honest figure to state" — the same for the failed
  // launch's own evidence: no recorded reason says so plainly, and an unreadable start log
  // does not fabricate a tail.
  const text = teamMessage({ state: "down" }, { status: "failed", log: "/fixture/start.log" }, FACTS);
  assert.match(text, /^The team did not start: no reason recorded\.$/m);
  assert.match(text, /^Start log \(last lines\):$/m);
  assert.match(text, /^\(the start log could not be read\)$/m);
  assert.match(text, /^Run `tumwater start --detach` to try again\.$/m);
  assert.doesNotMatch(text, /Today's spend/, "the failed-launch message carries no figures past the questions");
});

test("the greeting names a supervisor pid only when one exists, from either source", () => {
  // Every arm of the pid fallback: the launch outcome's pid, the facts' supervisorPid, then
  // the liveness reading's pid — and silence when none exists (an absent pid is not "pid
  // undefined" in prose).
  const startedNoPid = teamMessage(
    { state: "running" },
    { status: "started", log: "/fixture/start.log" },
    FACTS,
  );
  assert.match(startedNoPid, /^Started the Tumwater team in the background; it merges into trunk\.$/m);

  // facts.supervisorPid is null: the liveness reading's pid answers, not the "" fallback.
  const attachFromLiveness = teamMessage(
    { state: "running", pid: 4321 },
    null,
    { ...FACTS, supervisorPid: null },
  );
  assert.match(attachFromLiveness, /^Attached to the Tumwater team \(supervisor pid 4321\); it merges into trunk\.$/m);

  // Both sources silent: no pid text at all.
  const attachNoPid = teamMessage({ state: "running" }, null, { ...FACTS, supervisorPid: null });
  assert.match(attachNoPid, /^Attached to the Tumwater team; it merges into trunk\.$/m);

  const restartNoPid = teamMessage({ state: "restarting" }, null, FACTS);
  assert.match(restartNoPid, /^The Tumwater team is restarting onto a new build; it merges into trunk\.$/m);
});

test("the greeting drops a line whose figure is absent and words a no-cap spend plainly", () => {
  // factsLines/spendLine's contract: a null figure drops its line; a zero cap is stated as
  // "no daily cap set", not as "of the $0.00 daily cap".
  const noSpendNoRoles = teamMessage(
    { state: "running" },
    null,
    { ...FACTS, spend: null, rolesRunning: null },
  );
  assert.doesNotMatch(noSpendNoRoles, /Today's spend/);
  assert.doesNotMatch(noSpendNoRoles, /Roles:/);
  assert.match(noSpendNoRoles, /^Open questions: 2\.$/m);

  const noCap = teamMessage(
    { state: "running" },
    null,
    { ...FACTS, spend: { spentUsd: 0.25, capUsd: 0 } },
  );
  assert.match(noCap, /^Today's spend: \$0\.25 \(no daily cap set\)\.$/m);
});
