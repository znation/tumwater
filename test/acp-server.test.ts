/** The ACP method table (src/acp/acp-server.ts) and the command's stdout guard: initialize's
 * capabilities, session/new across the four checkout shapes, /help and the one-line refusal,
 * cancel ending an open turn, the error frames, and one spawned session whose every stdout
 * line is JSON-RPC. The checkout shapes use real temp git repositories — the resolver, the
 * branch reader and the config probe are the product's own — except the non-git shape, which
 * only needs the real probe to fail. */

import test from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { runAcpServer, PROTOCOL_VERSION, HELP_TEXT, NOT_SUPPORTED_TEXT } from "../src/acp/acp-server.js";
import { INVALID_PARAMS_CODE, METHOD_NOT_FOUND_CODE } from "../src/acp/acp-rpc.js";
import { installStdoutGuard } from "../src/acp/acp-command.js";
import { acpClientOver, spawnAcpClient, type AcpClient } from "./helpers/acp-client.js";
import { cli } from "./helpers/cli-harness.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";

const drain = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

/** A server wired to fresh streams; the client speaks to it over the pair. */
function serverRig(overrides?: Partial<Parameters<typeof runAcpServer>[0]>): { client: AcpClient } {
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  let n = 0;
  runAcpServer({
    input: toAgent,
    output: fromAgent,
    version: "0.0.0-test",
    newSessionId: () => `tw-test-${++n}`,
    ...overrides,
  });
  return { client: acpClientOver(toAgent, fromAgent) };
}

/** The Nth notification's agent_message_chunk text, waiting for it to arrive. */
async function chunkText(client: AcpClient, index: number): Promise<string> {
  while (client.notifications.length <= index) await client.nextNotification("session/update");
  const note = client.notifications[index]!;
  const update = (note.params as { update?: { sessionUpdate?: string; content?: { text?: string } } }).update;
  assert.equal(update?.sessionUpdate, "agent_message_chunk");
  return update?.content?.text ?? "";
}

function git(cwd: string, ...args: string[]): void {
  execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], { cwd });
}

/** An initialized git repository on `branch`, with a tumwater.json at its toplevel. */
function initializedRepo(branch = "main"): string {
  const repo = tmpdir();
  git(repo, "init", "-b", branch);
  fs.writeFileSync(path.join(repo, "tumwater.json"), "{}\n");
  fs.writeFileSync(path.join(repo, "file.txt"), "seed\n");
  git(repo, "add", ".");
  git(repo, "commit", "-m", "seed");
  return repo;
}

test("initialize answers protocol version 1 with the part 1 capabilities", async () => {
  const { client } = serverRig();
  const result = await client.request("initialize", { protocolVersion: 1 }) as {
    protocolVersion: number;
    agentCapabilities: Record<string, unknown>;
    agentInfo: { name: string; version: string };
  };
  assert.equal(result.protocolVersion, PROTOCOL_VERSION);
  assert.deepEqual(result.agentCapabilities, {
    loadSession: false,
    promptCapabilities: { image: false, audio: false, embeddedContext: false },
  });
  assert.equal(result.agentInfo.name, "tumwater");
  assert.equal(result.agentInfo.version, "0.0.0-test");
});

test("session/new on an initialized checkout answers a session id, then one connected message", async () => {
  const repo = initializedRepo("trunk");
  const { client } = serverRig();
  const result = await client.request("session/new", { cwd: repo }) as { sessionId: string };
  assert.match(result.sessionId, /^tw-test-\d+$/);
  const text = await chunkText(client, 0);
  assert.equal(text, `Tumwater ACP is connected to ${path.basename(repo)} (trunk). The team controls arrive in later releases; /help lists what works now.`);
  assert.equal(client.notifications.length, 1); // exactly one message
  // The plan's order: the response lands first, the message follows as the next frame.
  assert.deepEqual(client.frameOrder, ["response", "notification:session/update"]);
});

test("session/new on a linked worktree names the worktree's own branch", async () => {
  const repo = initializedRepo("main");
  const worktree = path.join(tmpdir(), "wt");
  git(repo, "worktree", "add", "-b", "paseo-workspace", worktree);
  const { client } = serverRig();
  const result = await client.request("session/new", { cwd: worktree }) as { sessionId: string };
  assert.match(result.sessionId, /^tw-test-\d+$/);
  const text = await chunkText(client, 0);
  assert.match(text, new RegExp(`connected to ${path.basename(worktree)} \\(paseo-workspace\\)`));
});

test("session/new on a git checkout with no tumwater.json opens uninitialized", async () => {
  const repo = tmpdir();
  git(repo, "init", "-b", "main");
  const { client } = serverRig();
  const result = await client.request("session/new", { cwd: repo }) as { sessionId: string };
  assert.equal(typeof result.sessionId, "string");
  const text = await chunkText(client, 0);
  assert.match(text, /not initialized/);
  assert.match(text, /tumwater init/);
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
  // string shows just the project name, the same shape as a null branch (non-git directory).
  const repo = tmpdir();
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  let n = 0;
  runAcpServer({
    input: toAgent,
    output: fromAgent,
    version: "0.0.0-test",
    newSessionId: () => `tw-test-${++n}`,
    resolveToplevel: async () => repo,
    readBranch: async () => "",
    hasConfig: () => true,
  });
  const client = acpClientOver(toAgent, fromAgent);
  const result = await client.request("session/new", { cwd: repo }) as { sessionId: string };
  assert.match(result.sessionId, /^tw-test-\d+$/);
  const text = await chunkText(client, 0);
  // The message shows the project name (basename of repo) without parenthesized branch.
  const projectName = path.basename(repo);
  assert.equal(
    text,
    `Tumwater ACP is connected to ${projectName}. The team controls arrive in later releases; /help lists what works now.`
  );
});

test("session/prompt: /help lists the commands and any other text gets the one-line refusal", async () => {
  const repo = initializedRepo();
  const { client } = serverRig();
  const { sessionId } = await client.request("session/new", { cwd: repo }) as { sessionId: string };
  await chunkText(client, 0);
  const help = await client.request("session/prompt", { sessionId, prompt: [{ type: "text", text: "/help" }] }) as { stopReason: string };
  assert.equal(help.stopReason, "end_turn");
  const helpText = await chunkText(client, 1);
  assert.equal(helpText, HELP_TEXT);
  assert.match(helpText, /\/help/);
  const other = await client.request("session/prompt", { sessionId, prompt: [{ type: "text", text: "do a thing" }] }) as { stopReason: string };
  assert.equal(other.stopReason, "end_turn");
  assert.equal(await chunkText(client, 2), NOT_SUPPORTED_TEXT);
});

test("a session/cancel that lands during the prompt ends the turn cancelled", async () => {
  const repo = initializedRepo();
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
  // The cancelled turn answers no message of its own.
  assert.equal(client.notifications.length, 1);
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

test("session/prompt concatenates only text blocks: images skip, a textless block adds nothing", async () => {
  const repo = initializedRepo();
  const { client } = serverRig();
  const { sessionId } = await client.request("session/new", { cwd: repo }) as { sessionId: string };
  await chunkText(client, 0);
  // "/hel" + "" + "p" is "/help": the image block is filtered, the textless text block
  // contributes the empty string, and the join makes the trimmed command whole.
  const result = await client.request("session/prompt", { sessionId, prompt: [
    { type: "image", data: "aGk=" },
    { type: "text", text: "/hel" },
    { type: "text" },
    { type: "text", text: "p" },
  ] }) as { stopReason: string };
  assert.equal(result.stopReason, "end_turn");
  assert.equal(await chunkText(client, 1), HELP_TEXT);
  // A prompt whose blocks carry no text at all reads as empty and gets the one-line refusal.
  const empty = await client.request("session/prompt", { sessionId, prompt: [{ type: "image" }] }) as { stopReason: string };
  assert.equal(empty.stopReason, "end_turn");
  assert.equal(await chunkText(client, 2), NOT_SUPPORTED_TEXT);
});

test("session/cancel sent as a request answers null at once", async () => {
  // Fact 4: Paseo stops a process that does not answer its cancel — the request shape must
  // settle, even for a session id no turn is open on.
  const { client } = serverRig();
  const result = await client.request("session/cancel", { sessionId: "tw-never-opened" });
  assert.equal(result, null);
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
  const repo = initializedRepo();
  const client = spawnAcpClient(repo);
  try {
    const init = await client.request("initialize", { protocolVersion: 1 }) as { protocolVersion: number };
    assert.equal(init.protocolVersion, 1);
    const { sessionId } = await client.request("session/new", { cwd: repo }) as { sessionId: string };
    assert.match(sessionId, /^tw-[0-9a-f]+$/);
    const note = await client.nextNotification("session/update");
    const text = (note.params as { update: { content: { text: string } } }).update.content.text;
    assert.match(text, /Tumwater ACP is connected to/);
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
