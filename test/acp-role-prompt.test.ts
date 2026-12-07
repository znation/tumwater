/** The role prompt turn (plans/paseo-acp.md "The prompt turn", part 8/10): `/prompt <role>
 * <text>` queues the prompt for that role and the turn follows the run that reads it — the
 * card, the stream and the final message all naming the role and its runner, not the director.
 * Two levels: the turn itself over a real temp checkout (the queue file, the event log and the
 * runner's pi log are the product's own paths), and the server's `/prompt` dispatch (an unknown
 * role answers with the CLI's suggestion wording and queues nothing; a shape error answers the
 * handler's sentence). */

import test from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { startPromptTurn, type PromptTurn } from "../src/acp/acp-turn.js";
import { queuedRolePrompts } from "../src/inbox/inbox.js";
import { eventsLogPath, roleInboxDir, piLogPath } from "../src/paths.js";
import { runAcpServer } from "../src/acp/acp-server.js";
import { acpClientOver, type AcpClient } from "./helpers/acp-client.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";

/** Append one lifecycle event line to the checkout's event log, ts-stamped like logEvent. */
function appendEvent(root: string, ev: Record<string, unknown>): void {
  fs.appendFileSync(eventsLogPath(root), `${JSON.stringify({ ts: Date.now(), ...ev })}\n`);
}

/** Append one canonical pi event line to one runner's pi log (the log its taken run's stream
 * follows). */
function appendPiLine(root: string, source: string, event: Record<string, unknown>): void {
  const file = piLogPath(root, source);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify(event)}\n`);
}

/** Poll until `predicate` holds, failing the test after a few seconds. */
async function waitFor(predicate: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail(`timed out waiting for ${what}`);
}

/** The stable prompt id of the single file in one role's queue. */
function promptIdOf(root: string, role: string): string {
  const files = fs.readdirSync(roleInboxDir(root, role)).filter((f) => f.endsWith(".md"));
  assert.equal(files.length, 1, "the queue holds exactly one prompt");
  return files[0]!.slice(0, -".md".length);
}

interface TurnRig {
  root: string;
  updates: Record<string, unknown>[];
  turn: PromptTurn;
  promptId: string;
}

/** A turn on a temp checkout against one role's queue, with the team up: the prompt is
 * submitted for real, so the queue file and its id are the ones the appended events carry. */
function roleTurnRig(role: string, text = "do a thing"): TurnRig {
  const root = tmpdir();
  const updates: Record<string, unknown>[] = [];
  const turn = startPromptTurn({
    root,
    role,
    text,
    send: (update) => { updates.push(update as Record<string, unknown>); },
    readLiveness: () => ({ state: "running" }),
    intervalMs: 5,
  });
  return { root, updates, turn, promptId: promptIdOf(root, role) };
}

const titles = (rig: TurnRig): string[] =>
  rig.updates.map((u) => (typeof u.title === "string" ? u.title : undefined))
    .filter((t): t is string => t !== undefined);

const messages = (rig: TurnRig): string[] =>
  rig.updates
    .filter((u) => u.sessionUpdate === "agent_message_chunk")
    .map((u) => (u.content as { text?: string } | undefined)?.text ?? "");

test("a role prompt is queued for that role and its turn follows the runner named in prompt_taken", async () => {
  const rig = roleTurnRig("feature");
  // The queued card names the role, not the director, and the queue file is feature's.
  assert.equal(rig.updates[0]!.sessionUpdate, "tool_call");
  assert.equal(rig.updates[0]!.status, "pending");
  assert.match(titles(rig)[0] ?? "", /^Queued for feature · position 1$/);
  assert.equal(queuedRolePrompts(rig.root, "feature").length, 1);
  assert.equal(queuedRolePrompts(rig.root, "director").length, 0);
  // The take by feature-1 opens the run's card and the stream follows feature-1's pi log.
  appendEvent(rig.root, { source: "feature-1", type: "prompt_taken", run: 3, promptId: rig.promptId });
  await waitFor(() => rig.updates.some((u) => u.status === "in_progress"), "the in_progress card");
  assert.match(titles(rig).find((t) => t.includes("is reading it")) ?? "", /run #3 feature-1 is reading it/);
  appendPiLine(rig.root, "feature-1", {
    type: "message_end",
    message: { role: "assistant", content: [{ type: "text", text: "reading the plan" }] },
  });
  await waitFor(() => messages(rig).includes("reading the plan"), "the streamed text");
  // The matching run_end closes the card and answers the turn.
  appendEvent(rig.root, { source: "feature-1", type: "run_end", run: 3, result: "changed", summary: "did the thing" });
  const stop = await rig.turn.done;
  assert.equal(stop.stopReason, "end_turn");
  assert.ok(rig.updates.some((u) => u.status === "completed"), "the card completed");
  assert.ok(messages(rig).some((m) => m.includes("run #3 merged")), "the final message names the run");
});

test("an end from a different runner is not this turn's end", async () => {
  const rig = roleTurnRig("review");
  appendEvent(rig.root, { source: "review-1", type: "prompt_taken", run: 2, promptId: rig.promptId });
  await waitFor(() => rig.updates.some((u) => u.status === "in_progress"), "the in_progress card");
  appendEvent(rig.root, { source: "feature-1", type: "run_end", run: 2, result: "changed" });
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.ok(!rig.updates.some((u) => u.status === "completed"), "feature's run_end is not review's end");
  appendEvent(rig.root, { source: "review-1", type: "run_end", run: 2, result: "changed" });
  const stop = await rig.turn.done;
  assert.equal(stop.stopReason, "end_turn");
});

// The server's `/prompt` dispatch over injected controls on a real temp repo. The turn is the
// product's own: the temp checkout's team is down, so a queued role prompt answers "the team
// is stopped" at once — enough to see whose queue took the prompt.
function git(cwd: string, ...args: string[]): void {
  execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], { cwd });
}

function initializedRepo(): string {
  const repo = tmpdir();
  git(repo, "init", "-b", "main");
  fs.writeFileSync(path.join(repo, "tumwater.json"), "{}\n");
  fs.writeFileSync(path.join(repo, "file.txt"), "seed\n");
  git(repo, "add", ".");
  git(repo, "commit", "-m", "seed");
  return repo;
}

function serverRig(): { client: AcpClient } {
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  runAcpServer({
    input: toAgent,
    output: fromAgent,
    version: "0.0.0-test",
    newSessionId: () => "tw-role-1",
    sessionOpen: {
      readLiveness: () => ({ state: "running", root: "/repo", pid: 4242 }),
      launchTeam: async () => ({ status: "started", pid: 4242, log: "" }),
      readPaused: () => false,
      readDefaultBranch: () => "main",
      readTeamFacts: () => ({
        mergeBranch: "main", spend: null, rolesRunning: null, supervisorPid: 4242, openQuestionCount: 0,
      }),
    },
    controls: {
      readLiveness: () => ({ state: "running", root: "/repo", pid: 4242 }),
      readPaused: () => false,
      startTeam: async () => { throw new Error("this rig never launches a team"); },
      stopNow: () => { throw new Error("this rig never stops a team"); },
      scheduleStop: () => ({ ok: true, message: "scheduled" }),
      pauseEveryone: () => true,
      pauseOneRole: () => true,
      resumeEveryone: () => true,
      resumeOneRole: () => true,
      wakeRoles: () => "woken",
      abortRole: () => ({ ok: true, message: "aborted" }),
      readStatus: async () => { throw new Error("this rig never reads status"); },
      initialize: async () => { throw new Error("this rig never initializes"); },
      knownRoleIds: () => ["director", "feature", "review"],
      mainConfigPath: async () => null,
      copyMainConfig: async () => {},
    },
  });
  return { client: acpClientOver(toAgent, fromAgent) };
}

/** The texts of the agent message chunks the client has collected so far. */
async function agentTexts(client: AcpClient): Promise<string[]> {
  const isChunk = (note: { params: unknown }): boolean =>
    (note.params as { update?: { sessionUpdate?: string } }).update?.sessionUpdate ===
    "agent_message_chunk";
  return client.notifications.filter(isChunk)
    .map((n) => ((n.params as { update?: { content?: { text?: string } } }).update?.content?.text ?? ""));
}

test("/prompt <role> <text> queues the prompt for that role, not the director's", async () => {
  const repo = initializedRepo();
  const { client } = serverRig();
  const { sessionId } = await client.request("session/new", { cwd: repo }) as { sessionId: string };
  const result = await client.request("session/prompt", {
    sessionId,
    prompt: [{ type: "text", text: "/prompt feature fix the widget" }],
  }) as { stopReason: string };
  // The temp checkout's team is down, so the turn queues, says so, and ends at once.
  assert.equal(result.stopReason, "end_turn");
  const all = client.notifications.map((n) => JSON.stringify(n.params)).join("\n");
  assert.match(all, /Queued for feature · position 1/);
  const texts = await agentTexts(client);
  assert.ok(texts.some((t) => t.includes("the team is stopped")), "the down-team sentence");
  assert.deepEqual(queuedRolePrompts(repo, "feature"), ["fix the widget"]);
  assert.deepEqual(queuedRolePrompts(repo, "director"), []);
});

test("/prompt with a wider gap between role and text keeps the body whole", async () => {
  const repo = initializedRepo();
  const { client } = serverRig();
  const { sessionId } = await client.request("session/new", { cwd: repo }) as { sessionId: string };
  const result = await client.request("session/prompt", {
    sessionId,
    prompt: [{ type: "text", text: "/prompt  feature fix the widget" }],
  }) as { stopReason: string };
  assert.equal(result.stopReason, "end_turn");
  // The body starts at the role word, whatever the gap: no first character of it is eaten.
  assert.deepEqual(queuedRolePrompts(repo, "feature"), ["fix the widget"]);
});

test("/prompt with an unknown role answers the suggestion wording and queues nothing", async () => {
  const repo = initializedRepo();
  const { client } = serverRig();
  const { sessionId } = await client.request("session/new", { cwd: repo }) as { sessionId: string };
  const result = await client.request("session/prompt", {
    sessionId,
    prompt: [{ type: "text", text: "/prompt featuree fix the widget" }],
  }) as { stopReason: string };
  assert.equal(result.stopReason, "end_turn");
  const texts = await agentTexts(client);
  assert.ok(texts.some((t) => t.includes("unknown role: featuree")), "the CLI's unknown-role wording");
  assert.ok(texts.some((t) => t.includes("did you mean `feature`")), "the typo suggestion");
  const featureDir = roleInboxDir(repo, "feature");
  assert.ok(!fs.existsSync(featureDir) || fs.readdirSync(featureDir).length === 0, "nothing queued for feature");
  assert.deepEqual(queuedRolePrompts(repo, "director"), []);
});

test("/prompt without a role or a body answers the shape error and queues nothing", async () => {
  const repo = initializedRepo();
  const { client } = serverRig();
  const { sessionId } = await client.request("session/new", { cwd: repo }) as { sessionId: string };
  for (const text of ["/prompt", "/prompt feature"]) {
    const result = await client.request("session/prompt", {
      sessionId,
      prompt: [{ type: "text", text }],
    }) as { stopReason: string };
    assert.equal(result.stopReason, "end_turn");
  }
  const texts = await agentTexts(client);
  assert.equal(texts.filter((t) => t.includes("prompt takes a role and text")).length, 2, "one per shape error");
  assert.deepEqual(queuedRolePrompts(repo, "feature"), []);
  assert.deepEqual(queuedRolePrompts(repo, "director"), []);
});
