/** The ACP method table (src/acp/acp-server-handlers.ts, wired over the transport by
 * src/acp/acp-server.ts) and the command's stdout guard: initialize's
 * capabilities, session/new across the four checkout shapes, /help and the one-line refusal,
 * cancel ending an open turn, the error frames, and one spawned session whose every stdout
 * line is JSON-RPC. The checkout shapes use real temp git repositories — the resolver, the
 * branch reader and the config probe are the product's own — except the non-git shape, which
 * only needs the real probe to fail, and the empty- and no-branch probes, which override the
 * branch reader through serverRig to return "" or null (no real git checkout reports "", and
 * the null answer stands in for a branch the reader cannot name). */

import test from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { runAcpServer, PROTOCOL_VERSION, NOT_SUPPORTED_TEXT } from "../src/acp/acp-server.js";
import { INVALID_PARAMS_CODE, METHOD_NOT_FOUND_CODE } from "../src/acp/acp-rpc.js";
import { installStdoutGuard } from "../src/acp/acp-command.js";
import { queuedFiles } from "../src/inbox/inbox.js";
import { DIRECTOR_ROLE } from "../src/roles/roles.js";
import { acpClientOver, spawnAcpClient, type AcpClient } from "./helpers/acp-client.js";
import { cli } from "./helpers/cli-harness.js";
import { acpRepo, tmpdir } from "./fixtures/repo-fixtures.js";
import type { StatusSnapshot } from "../src/status/status-types.js";
import { sleep } from "./helpers/wait.js";

const drain = (): Promise<void> => sleep(20);

/** A server wired to fresh streams; the client speaks to it over the pair. The session-open
 * reads default to a fixture team that is already running here — nothing in this file tests
 * opening (test/acp-session-open.test.ts does), and a rig must never launch a real team. */
function serverRig(overrides?: Partial<Parameters<typeof runAcpServer>[0]>): { client: AcpClient } {
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  let n = 0;
  runAcpServer({
    input: toAgent,
    output: fromAgent,
    version: "0.0.0-test",
    newSessionId: () => `tw-test-${++n}`,
    sessionOpen: {
      readLiveness: () => ({ state: "running", root: "/fixture", pid: 4242 }),
      launchTeam: async () => { throw new Error("this rig never launches a team"); },
      readPaused: () => false,
      readDefaultBranch: () => "main",
      readTeamFacts: () => ({
        mergeBranch: "trunk",
        spend: null,
        rolesRunning: null,
        supervisorPid: 4242,
        openQuestionCount: 0,
      }),
    },
    // Part 6: the control cores the commands and the mode picker drive; this file tests
    // opening and prompting, so every mutating core throws rather than touch a real team.
    controls: {
      readLiveness: () => ({ state: "running", root: "/fixture", pid: 4242 }),
      readPaused: () => false,
      startTeam: async () => { throw new Error("this rig never launches a team"); },
      stopNow: () => { throw new Error("this rig never stops a team"); },
    },
    ...overrides,
  });
  return { client: acpClientOver(toAgent, fromAgent) };
}

/** The Nth agent message's text, waiting for it to arrive (the title update and any other
 * session/update frames between messages do not shift the index). */
async function chunkText(client: AcpClient, index: number): Promise<string> {
  const isAgentChunk = (note: { params: unknown }): boolean =>
    (note.params as { update?: { sessionUpdate?: string } }).update?.sessionUpdate ===
    "agent_message_chunk";
  while (client.notifications.filter(isAgentChunk).length <= index)
    await client.nextNotification("session/update");
  const note = client.notifications.filter(isAgentChunk)[index]!;
  const update = (note.params as { update?: { content?: { text?: string } } }).update;
  return update?.content?.text ?? "";
}

function git(cwd: string, ...args: string[]): void {
  execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], { cwd });
}

test("initialize answers protocol version 1 with the capabilities the parts advertise", async () => {
  const { client } = serverRig();
  const result = await client.request("initialize", { protocolVersion: 1 }) as {
    protocolVersion: number;
    agentCapabilities: Record<string, unknown>;
    agentInfo: { name: string; version: string };
  };
  assert.equal(result.protocolVersion, PROTOCOL_VERSION);
  assert.deepEqual(result.agentCapabilities, {
    loadSession: false,
    sessionCapabilities: { resume: {} },
    promptCapabilities: { image: true, audio: false, embeddedContext: false },
  });
  assert.equal(result.agentInfo.name, "tumwater");
  assert.equal(result.agentInfo.version, "0.0.0-test");
});

test("session/new on an initialized checkout answers the session id, modes and the config option, then the title and one message", async () => {
  const repo = acpRepo("trunk");
  const { client } = serverRig();
  const result = await client.request("session/new", { cwd: repo }) as {
    sessionId: string;
    modes: { currentModeId: string };
    configOptions: unknown[];
  };
  assert.match(result.sessionId, /^tw-test-\d+$/);
  assert.equal(result.modes.currentModeId, "running");
  assert.ok(Array.isArray(result.configOptions));
  // The response lands first; the title update and the one greeting follow as session/updates
  // (the notification wait also settles the setImmediate that sends them).
  const titleNote = await chunkText(client, 0);
  assert.deepEqual(client.frameOrder, [
    "response",
    "notification:session/update",
    "notification:session/update",
    "notification:session/update",
  ]);
  const title = (client.notifications[0]!.params as { update: { sessionUpdate?: string; title?: string } }).update;
  assert.equal(title.sessionUpdate, "session_info_update");
  assert.equal(title.title, `Tumwater · ${path.basename(repo)} · trunk`);
  assert.match(titleNote, /^Attached to the Tumwater team \(supervisor pid 4242\); it merges into trunk\./);
  assert.match(titleNote, /Send a message to prompt the director; \/help lists commands\./);
  // The title frame, the one greeting, then the part 6 command offer — nothing else.
  assert.equal(client.notifications.length, 3);
  const offer = (client.notifications[2]!.params as { update: { sessionUpdate?: string; availableCommands?: { name: string }[] } }).update;
  assert.equal(offer.sessionUpdate, "available_commands_update");
  assert.equal(offer.availableCommands!.some((c) => c.name === "start"), false);
});

test("session/new on a linked worktree names the worktree's own branch in the title", async () => {
  const repo = acpRepo("main");
  const worktree = path.join(tmpdir(), "wt");
  git(repo, "worktree", "add", "-b", "paseo-workspace", worktree);
  const { client } = serverRig();
  const result = await client.request("session/new", { cwd: worktree }) as { sessionId: string };
  assert.match(result.sessionId, /^tw-test-\d+$/);
  // Off the default branch: the title carries the worktree's own branch.
  while (client.notifications.length === 0) await client.nextNotification("session/update");
  const title = (client.notifications[0]!.params as { update: { title?: string } }).update;
  assert.match(title.title ?? "", new RegExp(`^Tumwater · ${path.basename(worktree)} · paseo-workspace$`));
});

test("session/new on a git checkout with no tumwater.json opens uninitialized", async () => {
  const repo = tmpdir();
  git(repo, "init", "-b", "main");
  const { client } = serverRig();
  const result = await client.request("session/new", { cwd: repo }) as { sessionId: string };
  assert.equal(typeof result.sessionId, "string");
  const text = await chunkText(client, 0);
  assert.match(text, /not initialized/);
  assert.match(text, /\/init/);
});

test("session/new in a directory that is not a git repository still opens", async () => {
  const plain = tmpdir();
  const { client } = serverRig();
  const result = await client.request("session/new", { cwd: plain }) as { sessionId: string };
  assert.equal(typeof result.sessionId, "string");
  const text = await chunkText(client, 0);
  assert.match(text, /not a git repository/);
  assert.match(text, /not initialized/);
});

test("session/new with an empty branch shows the project name without parentheses", async () => {
  // connectedWhere's `branch === ""` arm: a git checkout whose branch reader returns an empty
  // string shows just the project name. The greeting that names the checkout only on the
  // uninitialized path (notInitializedMessage) exercises it, so this probe says "not
  // initialized" — an initialized session greets from the session-open updates instead, and a
  // rig must never launch a real team.
  const repo = tmpdir();
  const { client } = serverRig({
    resolveToplevel: async () => repo,
    readBranch: async () => "",
    hasConfig: () => false,
  });
  const result = await client.request("session/new", { cwd: repo }) as { sessionId: string };
  assert.match(result.sessionId, /^tw-test-\d+$/);
  const text = await chunkText(client, 0);
  // The message shows the project name (basename of repo) without a parenthesized branch.
  const projectName = path.basename(repo);
  assert.equal(
    text,
    `Tumwater ACP is connected to ${projectName}. The checkout is not initialized — send ` +
      "`/init <brief>`, `/init --adopt` or `/init --copy` to set it up."
  );
});

test("session/new with no branch name shows the project name without parentheses", async () => {
  // connectedWhere's `branch === null` arm: a git checkout whose branch reader cannot name a
  // branch (currentBranch answers null) shows just the project name — never "(null)".
  const repo = tmpdir();
  const { client } = serverRig({
    resolveToplevel: async () => repo,
    readBranch: async () => null,
    hasConfig: () => false,
  });
  const result = await client.request("session/new", { cwd: repo }) as { sessionId: string };
  assert.match(result.sessionId, /^tw-test-\d+$/);
  const text = await chunkText(client, 0);
  const projectName = path.basename(repo);
  assert.equal(
    text,
    `Tumwater ACP is connected to ${projectName}. The checkout is not initialized — send ` +
      "`/init <brief>`, `/init --adopt` or `/init --copy` to set it up."
  );
});

test("session/prompt: /help lists the commands, a prompt with no text gets the one-line refusal", async () => {
  const repo = acpRepo();
  const { client } = serverRig();
  const { sessionId } = await client.request("session/new", { cwd: repo }) as { sessionId: string };
  await chunkText(client, 0);
  const help = await client.request("session/prompt", { sessionId, prompt: [{ type: "text", text: "/help" }] }) as { stopReason: string };
  assert.equal(help.stopReason, "end_turn");
  const helpText = await chunkText(client, 1);
  assert.match(helpText, /^Commands:/);
  assert.match(helpText, /\/status/);
  assert.match(helpText, /\/stop/);
  // Plain text is a director prompt from part 5a on (its own test below); a prompt with no
  // text at all has nothing to submit and keeps the one-line refusal.
  const other = await client.request("session/prompt", { sessionId, prompt: [{ type: "text", text: "" }] }) as { stopReason: string };
  assert.equal(other.stopReason, "end_turn");
  assert.equal(await chunkText(client, 2), NOT_SUPPORTED_TEXT);
});

test("session/prompt: /status answers the status message instead of the one-line refusal", async () => {
  const repo = acpRepo();
  const { client } = serverRig({
    controls: {
      readLiveness: () => ({ state: "running", root: "/fixture", pid: 4242 }),
      readPaused: () => false,
      startTeam: async () => { throw new Error("this rig never launches a team"); },
      stopNow: () => { throw new Error("this rig never stops a team"); },
      // A fixed snapshot the rendering can only produce from these exact figures.
      readStatus: async () => ({
        running: true,
        pid: 4242,
        inbox: 2,
        questions: 1,
        roles: [
          { role: "director", running: true },
          { role: "feature", running: false },
        ],
        budget: { spentUsd: 1.5, capUsd: 5, capHitAt: null, free: false },
        mergeQueue: { depth: 1 },
      } as StatusSnapshot),
    },
  });
  const { sessionId } = await client.request("session/new", { cwd: repo }) as { sessionId: string };
  await chunkText(client, 0);
  const result = await client.request("session/prompt", { sessionId, prompt: [{ type: "text", text: "/status" }] }) as { stopReason: string };
  assert.equal(result.stopReason, "end_turn");
  assert.equal(
    await chunkText(client, 1),
    [
      "Tumwater team: running (pid 4242).",
      "Roles: 1 of 2 running.",
      "Today's spend: $1.50 of the $5.00 daily cap.",
      "Inbox: 2 prompts queued.",
      "Open questions: 1.",
      "Merge queue: 1 change waiting.",
    ].join("\n"),
  );
});

test("session/prompt with plain text queues a director prompt and answers the team-down turn", async () => {
  const repo = acpRepo();
  const { client } = serverRig();
  const { sessionId } = await client.request("session/new", { cwd: repo }) as { sessionId: string };
  await chunkText(client, 0);
  // The rig's checkout has no live team on disk: the turn submits the prompt for real (the
  // queue file lands), says the team is stopped, and ends the turn at once.
  const prompt = client.request("session/prompt", { sessionId, prompt: [{ type: "text", text: "do a thing" }] }) as Promise<{ stopReason: string }>;
  const updateOf = (note: { params: unknown }): Record<string, unknown> | undefined =>
    (note.params as { update?: Record<string, unknown> }).update;
  const isCard = (note: { params: unknown }): boolean =>
    updateOf(note)?.sessionUpdate === "tool_call";
  while (!client.notifications.some(isCard)) await client.nextNotification("session/update");
  const card = client.notifications.find(isCard)!;
  assert.equal(updateOf(card)?.status, "pending");
  assert.match(String(updateOf(card)?.title ?? ""), /^Queued for the director · position 1$/);
  const result = await prompt;
  assert.equal(result.stopReason, "end_turn");
  assert.equal(await chunkText(client, 1), "the team is stopped; pick running or /start to start it");
  assert.equal(queuedFiles(repo, DIRECTOR_ROLE).length, 1);
});

test("session/prompt with a plain string instead of a block array reads as empty text and gets the refusal", async () => {
  const repo = acpRepo();
  const { client } = serverRig();
  const { sessionId } = await client.request("session/new", { cwd: repo }) as { sessionId: string };
  await chunkText(client, 0);
  // A string is not the block array promptText concatenates: it reads as empty text, so even
  // a "/help" string gets the one-line refusal rather than the command list.
  const result = await client.request("session/prompt", { sessionId, prompt: "/help" }) as { stopReason: string };
  assert.equal(result.stopReason, "end_turn");
  assert.equal(await chunkText(client, 1), NOT_SUPPORTED_TEXT);
});

test("a session/cancel that lands during the prompt ends the turn cancelled", async () => {
  const repo = acpRepo();
  const { client } = serverRig();
  const { sessionId } = await client.request("session/new", { cwd: repo }) as { sessionId: string };
  await chunkText(client, 0);
  // The prompt's turn checks cancellation once, after yielding a loop pass; a cancel written
  // behind it in the pipe lands during that yield and wins.
  const prompt = client.request("session/prompt", { sessionId, prompt: [{ type: "text", text: "do a thing" }] });
  client.notify("session/cancel", { sessionId });
  const result = (await prompt) as { stopReason: string };
  assert.equal(result.stopReason, "cancelled");
  await drain();
  // The cancelled turn answers no message of its own: session/new's title, greeting and
  // command offer are all the frames.
  assert.equal(client.notifications.length, 3);
});

test("a session/cancel during the second prompt's yield window parks even though a finished turn lingers on the session", async () => {
  const repo = acpRepo();
  const { client } = serverRig();
  const { sessionId } = await client.request("session/new", { cwd: repo }) as { sessionId: string };
  await chunkText(client, 0);
  // The first prompt answers at once (this checkout has no live team), and its finished turn
  // stays on the session — the feed's skip hook keeps reading it. A cancel arriving while
  // the NEXT prompt's handler waits for its turn must still park: a turn check ahead of the
  // park would find the finished turn and drop the cancel.
  const first = client.request("session/prompt", { sessionId, prompt: [{ type: "text", text: "first" }] });
  await first;
  const second = client.request("session/prompt", { sessionId, prompt: [{ type: "text", text: "second" }] });
  client.notify("session/cancel", { sessionId });
  const result = (await second) as { stopReason: string };
  assert.equal(result.stopReason, "cancelled");
});

test("a malformed line answers -32700 and the next valid request still answers", async () => {
  const { client } = serverRig();
  client.writeRaw("%%%");
  const bad = await client.nextError();
  assert.equal(bad.code, -32700);
  const result = await client.request("initialize", {}) as { protocolVersion: number };
  assert.equal(result.protocolVersion, 1);
});

test("an unknown method answers -32601", async () => {
  const { client } = serverRig();
  try {
    await client.request("session/teleport", {});
    assert.fail("an unknown method must not resolve");
  } catch (err) {
    assert.match((err as Error).message, /unknown method/);
  }
});

test("session/new without a usable cwd answers -32602, and the server keeps answering", async () => {
  const { client } = serverRig();
  for (const params of [{}, { cwd: "" }, { cwd: 42 }]) {
    try {
      await client.request("session/new", params);
      assert.fail("session/new must not resolve without a cwd string");
    } catch (err) {
      assert.match((err as Error).message, /session\/new needs a cwd directory/);
    }
  }
  const bad = await client.nextError();
  assert.equal(bad.code, INVALID_PARAMS_CODE);
  const init = await client.request("initialize", {}) as { protocolVersion: number };
  assert.equal(init.protocolVersion, 1);
});

test("session/prompt on an unknown session answers -32602 naming the id", async () => {
  const { client } = serverRig();
  try {
    await client.request("session/prompt", { sessionId: "tw-never", prompt: [] });
    assert.fail("session/prompt must not resolve on an unknown session");
  } catch (err) {
    assert.match((err as Error).message, /unknown session: tw-never/);
  }
  assert.equal((await client.nextError()).code, INVALID_PARAMS_CODE);
  // A missing sessionId reaches the lookup through String(), so the refusal names "undefined".
  try {
    await client.request("session/prompt", {});
    assert.fail("session/prompt must not resolve without a sessionId");
  } catch (err) {
    assert.match((err as Error).message, /unknown session: undefined/);
  }
});

test("session/set_mode on an unknown session answers -32602 naming the id", async () => {
  const { client } = serverRig();
  try {
    // A valid modeId: the session lookup is what refuses, so the mode never runs.
    await client.request("session/set_mode", { sessionId: "tw-never", modeId: "stopped" });
    assert.fail("session/set_mode must not resolve on an unknown session");
  } catch (err) {
    assert.match((err as Error).message, /unknown session: tw-never/);
  }
  assert.equal((await client.nextError()).code, INVALID_PARAMS_CODE);
  // A missing sessionId reaches the lookup through String(), so the refusal names "undefined".
  try {
    await client.request("session/set_mode", {});
    assert.fail("session/set_mode must not resolve without a sessionId");
  } catch (err) {
    assert.match((err as Error).message, /unknown session: undefined/);
  }
});

test("session/set_mode on an unknown mode answers -32602 naming the mode", async () => {
  const repo = acpRepo();
  const { client } = serverRig();
  const { sessionId } = await client.request("session/new", { cwd: repo }) as { sessionId: string };
  try {
    // A valid session: the mode lookup is what refuses, so the mode never runs.
    await client.request("session/set_mode", { sessionId, modeId: "sleeping" });
    assert.fail("session/set_mode must not resolve on an unknown modeId");
  } catch (err) {
    assert.match((err as Error).message, /unknown mode: sleeping/);
  }
  assert.equal((await client.nextError()).code, INVALID_PARAMS_CODE);
  // A missing modeId reaches the check through String(), so the refusal names "undefined".
  try {
    await client.request("session/set_mode", { sessionId });
    assert.fail("session/set_mode must not resolve without a modeId");
  } catch (err) {
    assert.match((err as Error).message, /unknown mode: undefined/);
  }
});

test("session/prompt concatenates only text blocks: a textless block adds nothing, and an image block on a command is refused", async () => {
  const repo = acpRepo();
  const { client } = serverRig();
  const { sessionId } = await client.request("session/new", { cwd: repo }) as { sessionId: string };
  await chunkText(client, 0);
  // "/hel" + "" + "p" is "/help": the textless text block contributes the empty string,
  // and the join makes the trimmed command whole.
  const result = await client.request("session/prompt", { sessionId, prompt: [
    { type: "text", text: "/hel" },
    { type: "text" },
    { type: "text", text: "p" },
  ] }) as { stopReason: string };
  assert.equal(result.stopReason, "end_turn");
  assert.match(await chunkText(client, 1), /^Commands:/);
  // Part 8: an attached image on a command that takes no attachments is refused with the one
  // sentence — the command never runs.
  const withImage = await client.request("session/prompt", { sessionId, prompt: [
    { type: "image", data: "aGk=", mimeType: "image/png" },
    { type: "text", text: "/help" },
  ] }) as { stopReason: string };
  assert.equal(withImage.stopReason, "end_turn");
  assert.match(await chunkText(client, 2), /^images attach to a plain message or `\/prompt <role> <text>`/);
  // A prompt whose blocks carry no text and no image data reads as empty and gets the
  // one-line refusal (the dataless image stub is not an attachment).
  const empty = await client.request("session/prompt", { sessionId, prompt: [{ type: "image" }] }) as { stopReason: string };
  assert.equal(empty.stopReason, "end_turn");
  assert.equal(await chunkText(client, 3), NOT_SUPPORTED_TEXT);
});

test("session/prompt skips null blocks: a null block is not a text block and adds nothing", async () => {
  const repo = acpRepo();
  const { client } = serverRig();
  const { sessionId } = await client.request("session/new", { cwd: repo }) as { sessionId: string };
  await chunkText(client, 0);
  // Null is an object to typeof, so the block filter needs its explicit null guard: the
  // nulls are skipped and "/hel" + "p" still joins to "/help".
  const result = await client.request("session/prompt", { sessionId, prompt: [
    null,
    { type: "text", text: "/hel" },
    null,
    { type: "text", text: "p" },
  ] }) as { stopReason: string };
  assert.equal(result.stopReason, "end_turn");
  assert.match(await chunkText(client, 1), /^Commands:/);
});

test("session/cancel sent as a request answers null at once", async () => {
  // Fact 4: Paseo stops a process that does not answer its cancel — the request shape must
  // settle, even for a session id no turn is open on.
  const { client } = serverRig();
  const result = await client.request("session/cancel", { sessionId: "tw-never-opened" });
  assert.equal(result, null);
});

test("session/cancel with null or missing params still answers null and the notification stays silent", async (t) => {
  // The transport passes wire params through untouched: a peer may send `"params": null` or
  // no params at all. Both must read as the empty argument default, not crash on `null` — a
  // cancel request answering internal-error is what fact 4 says Paseo refuses to wait on, and
  // a cancel notification throwing lands on stderr instead of being silently ignored.
  const consoleError = t.mock.method(console, "error", () => {});
  const { client } = serverRig();
  assert.equal(await client.request("session/cancel", null), null);
  // No params key at all: the helper's `params: undefined` drops out of the JSON frame.
  assert.equal(await client.request("session/cancel", undefined), null);
  client.notify("session/cancel", null);
  client.notify("session/cancel", undefined);
  await drain();
  assert.deepEqual(client.errors, []);
  assert.equal(consoleError.mock.callCount(), 0);
  // The server is still whole after all four frames.
  const init = await client.request("initialize", {}) as { protocolVersion: number };
  assert.equal(init.protocolVersion, PROTOCOL_VERSION);
});

test("the initialized notification is accepted silently and the server keeps answering", async (t) => {
  // "Silently" must mean no stderr report: a notify that throws is caught by the transport
  // and printed via console.error, never written to the wire — so only the console mock can
  // tell "accepted" from "thrown and dropped".
  const consoleError = t.mock.method(console, "error", () => {});
  const { client } = serverRig();
  client.notify("initialized", {});
  await drain();
  assert.deepEqual(client.errors, []);
  assert.equal(consoleError.mock.callCount(), 0);
  const init = await client.request("initialize", {}) as { protocolVersion: number };
  assert.equal(init.protocolVersion, PROTOCOL_VERSION);
});

test("an unknown notification goes to the injected onNotifyError, never to stderr", async (t) => {
  const consoleError = t.mock.method(console, "error", () => {});
  const seen: unknown[] = [];
  const { client } = serverRig({ onNotifyError: (err) => { seen.push(err); } });
  client.notify("bogus/method", {});
  await drain();
  assert.equal(seen.length, 1);
  assert.equal((seen[0] as { code?: number }).code, METHOD_NOT_FOUND_CODE);
  assert.match((seen[0] as Error).message, /unknown method: bogus\/method/);
  assert.equal(consoleError.mock.callCount(), 0);
});

test("an unknown notification with no onNotifyError is reported on stderr and dropped", async (t) => {
  const consoleError = t.mock.method(console, "error", () => {});
  const { client } = serverRig();
  client.notify("bogus/method", {});
  await drain();
  assert.equal(consoleError.mock.callCount(), 1);
  assert.match(String(consoleError.mock.calls[0]!.arguments[0]),
    /acp: notification bogus\/method failed: unknown method: bogus\/method/);
  // A dropped notification never answers and never kills the server.
  const init = await client.request("initialize", {}) as { protocolVersion: number };
  assert.equal(init.protocolVersion, PROTOCOL_VERSION);
});

test("the stdout guard redirects a stray write to stderr and restores on its release", () => {
  const stray: string[] = [];
  const realStderr = process.stderr.write.bind(process.stderr);
  process.stderr.write = ((chunk: unknown): boolean => { stray.push(String(chunk)); return true; }) as typeof process.stderr.write;
  const realStdout = process.stdout.write.bind(process.stdout);
  let leaked = "";
  process.stdout.write = ((chunk: unknown): boolean => { leaked += String(chunk); return true; }) as typeof process.stdout.write;
  const restore = installStdoutGuard();
  try {
    process.stdout.write("stray\n");
  } finally {
    restore();
    process.stderr.write = realStderr;
    process.stdout.write = realStdout;
  }
  assert.deepEqual(stray, ["stray\n"]);
  assert.equal(leaked, "");
});

test("a spawned `tumwater acp` answers over its stdio and exits 0 when stdin closes", async () => {
  // An uninitialized checkout: the spawned process's own default session-open reads must never
  // launch a real team from a test — opening behavior is pinned in test/acp-session-open.
  const repo = tmpdir();
  git(repo, "init", "-b", "main");
  const client = spawnAcpClient(repo);
  try {
    const init = await client.request("initialize", { protocolVersion: 1 }) as { protocolVersion: number };
    assert.equal(init.protocolVersion, 1);
    const { sessionId } = await client.request("session/new", { cwd: repo }) as { sessionId: string };
    assert.match(sessionId, /^tw-[0-9a-f]+$/);
    const note = await client.nextNotification("session/update");
    const text = (note.params as { update: { content: { text: string } } }).update.content.text;
    assert.match(text, /not initialized/);
    // Every stdout line parsed: the client records unparseable lines instead of dropping them.
    assert.deepEqual(client.parseErrors, []);
    client.close();
    const code = await Promise.race([
      client.exited(),
      new Promise((_, reject) => setTimeout(() => reject(new Error("no exit within 2 s")), 2000)),
    ]);
    assert.equal(code, 0);
  } finally {
    if (client.child.exitCode === null) client.child.kill();
  }
});

test("`tumwater help acp` prints the stanza", async () => {
  const dir = tmpdir();
  const r = await cli(dir, "help", "acp");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /tumwater acp/);
  assert.match(r.stdout, /Agent Client Protocol/);
});
