/** The shell half of the plugin's agent tools (plans/paseo-plugin.md "Other agents in the same
 * repository", part 10/13): the four `defineAgentTool`s' execute wiring and the
 * `agent.open.before` decoration in server/agent-tools.ts. The pure half — the argv build, the
 * answer shaping, the guard cascade — is driven with injected seams in
 * paseo-plugin-agent-tool-map.test.ts, and paseo-plugin.test.ts pins the name list by reading
 * the source text; neither executes this shell, so a tool that forwarded the wrong name, dropped
 * its input, or a decoration that dropped the decision's system prompt would pass both. This
 * file loads the shell through the plugin-source helper with a fake SDK — `defineAgentTool` as
 * the identity and `execCommand` recording the argv and answering the canned stdout — the way
 * index.server.ts drives it. The tool argv is the wire contract src/cli's `paseo tool`
 * subcommand reads; the answers are the shapes tumwater-answer.ts documents, and the contract
 * number this file states is the one test/paseo-plugin.test.ts pins to PASEO_CONTRACT. */

import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { loadPluginSource, pluginSchemaSkip } from "./helpers/plugin-schema-source.js";
import { PASEO_AGENT_TOOLS } from "../src/paseo/paseo-tools.js";

/** The loaded shell's exports, typed by hand the way the schema-source tests type theirs. */
interface LoadedAgentTool {
  name: string;
  execute(input: unknown, context: { agent: { cwd: string } }): Promise<{ text: string; isError?: boolean }>;
}
interface LoadedAgentTools {
  agentOpenDecorations(
    request: { provider: string; background?: boolean; cwd: string; appendSystemPrompt?: string[] },
    status: (cwd: string) => Promise<{ state: string; toplevel: string | null } | undefined>,
  ): Promise<{ appendSystemPrompt: string[]; tools: LoadedAgentTool[] } | undefined>;
}

/** The recording fake SDK's shape, typed as the tests read it. */
interface FakeSdkView {
  resetFakeSdk(): void;
  setToolReply(stdout: string): void;
  setToolFailure(message: string): void;
  setContextReply(stdout: string): void;
  fakeSdkCalls: { command: string; argv: string[] }[];
}

/** The fake SDK: the two server APIs the shell chain imports as values — `defineAgentTool`
 * (identity: the definition rides back as registered) and `execCommand` (records the call,
 * resolves the canned stdout, or rejects when a tool failure was armed). The state helpers ride
 * a trailing export list, the way the watchers test's fake does, so the unused-export scan
 * reads no declaration here. */
const FAKE_SDK_SOURCE = `
const fakeSdkCalls = [];
let toolReply = JSON.stringify({ text: "team running" });
let toolFailure = null;
let contextReply = JSON.stringify({ systemPrompt: "plugin prompt" });
function defineAgentTool(definition) {
  return definition;
}
async function execCommand(command, argv) {
  fakeSdkCalls.push({ command, argv: [...argv] });
  if (argv[1] === "context") return { stdout: contextReply };
  if (toolFailure !== null) throw new Error(toolFailure);
  return { stdout: toolReply };
}
function resetFakeSdk() {
  fakeSdkCalls.length = 0;
  toolReply = JSON.stringify({ text: "team running" });
  toolFailure = null;
  contextReply = JSON.stringify({ systemPrompt: "plugin prompt" });
}
function setToolReply(stdout) { toolReply = stdout; }
function setToolFailure(message) { toolFailure = message; }
function setContextReply(stdout) { contextReply = stdout; }
export { defineAgentTool, execCommand, resetFakeSdk, setToolReply, setToolFailure, setContextReply, fakeSdkCalls };
`;

const FAKE_SDK_URL = `data:text/javascript;charset=utf-8,${encodeURIComponent(FAKE_SDK_SOURCE)}`;

// Registered after the helper's hook (the helper is imported above, so its hook is registered
// first and node runs the last-registered hook first): this one short-circuits the SDK's server
// entry to the fake and defers everything else to the helper's resolve hook.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@getpaseo/plugin/server")
      return { url: FAKE_SDK_URL, format: "module", shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const agentTools = await loadPluginSource<LoadedAgentTools>("server/agent-tools.ts");
const fakeSdk = (await import(FAKE_SDK_URL)) as FakeSdkView;

/** A status seam answering the checkout as ready; the decoration reads state and toplevel only. */
function statusReady() {
  return async (_cwd: string) => ({ state: "ready", toplevel: "/repo" });
}

/** The four tools off a decorated open, named by their contract order, over a recorder the
 * caller resets before executing. */
async function decoratedTools() {
  fakeSdk.resetFakeSdk();
  const decoration = await agentTools?.agentOpenDecorations({ provider: "claude", cwd: "/repo" }, statusReady());
  assert.ok(decoration, "an external provider's open over a ready checkout is decorated");
  const [status, questions, fileBug, filePlan] = decoration.tools;
  assert.ok(status, "the first tool is the status tool");
  assert.ok(questions, "the second tool is the questions tool");
  assert.ok(fileBug, "the third tool is the bug tool");
  assert.ok(filePlan, "the fourth tool is the plan tool");
  return { status, questions, fileBug, filePlan };
}

test("agentOpenDecorations appends the context's system prompt and hands back the four tools in PASEO_AGENT_TOOLS order", { skip: pluginSchemaSkip }, async () => {
  fakeSdk.resetFakeSdk();
  const decoration = await agentTools?.agentOpenDecorations(
    { provider: "claude", cwd: "/repo", appendSystemPrompt: ["existing rule"] },
    statusReady(),
  );
  assert.ok(decoration, "the open is decorated");
  assert.deepEqual(decoration.appendSystemPrompt, ["existing rule", "plugin prompt"]);
  assert.deepEqual(
    decoration.tools.map((tool) => tool.name),
    [...PASEO_AGENT_TOOLS],
  );
  // The context read rides the one CLI helper: `paseo context` over the contract argv, and
  // nothing else runs during the open — the tools execute on the agent's calls, not here.
  assert.deepEqual(fakeSdk.fakeSdkCalls, [
    { command: "tumwater", argv: ["paseo", "context", "--cwd", "/repo", "--provider", "claude", "--contract", "1"] },
  ]);
});

test("the team's own provider, a background agent, and a failed context read leave the open as it was", { skip: pluginSchemaSkip }, async () => {
  fakeSdk.resetFakeSdk();
  const own = await agentTools?.agentOpenDecorations({ provider: "tumwater", cwd: "/repo" }, statusReady());
  assert.equal(own, undefined);
  assert.deepEqual(fakeSdk.fakeSdkCalls, [], "the team's own provider is never decorated, so nothing runs");
  fakeSdk.resetFakeSdk();
  const background = await agentTools?.agentOpenDecorations({ provider: "claude", background: true, cwd: "/repo" }, statusReady());
  assert.equal(background, undefined);
  assert.deepEqual(fakeSdk.fakeSdkCalls, [], "a background agent is never decorated either");
  fakeSdk.resetFakeSdk();
  fakeSdk.setContextReply("this is not json");
  const failedContext = await agentTools?.agentOpenDecorations({ provider: "claude", cwd: "/repo" }, statusReady());
  assert.equal(failedContext, undefined);
  assert.equal(fakeSdk.fakeSdkCalls.length, 1, "the failed context read ran and nothing after it");
});

test("tumwater_status and tumwater_questions run the CLI without --input and never forward whatever input they were given", { skip: pluginSchemaSkip }, async () => {
  const tools = await decoratedTools();
  fakeSdk.resetFakeSdk();
  assert.deepEqual(await tools.status.execute({}, { agent: { cwd: "/repo" } }), { text: "team running" });
  assert.deepEqual(await tools.questions.execute({ unexpected: true }, { agent: { cwd: "/repo" } }), { text: "team running" });
  assert.deepEqual(fakeSdk.fakeSdkCalls, [
    { command: "tumwater", argv: ["paseo", "tool", "tumwater_status", "--cwd", "/repo", "--contract", "1"] },
    { command: "tumwater", argv: ["paseo", "tool", "tumwater_questions", "--cwd", "/repo", "--contract", "1"] },
  ]);
});

test("tumwater_file_bug and tumwater_file_plan forward their input as the --input JSON the CLI reads", { skip: pluginSchemaSkip }, async () => {
  const tools = await decoratedTools();
  fakeSdk.resetFakeSdk();
  assert.deepEqual(await tools.fileBug.execute({ symptom: "gui reddens", details: "drawer" }, { agent: { cwd: "/repo" } }), { text: "team running" });
  assert.deepEqual(await tools.filePlan.execute({ title: "widen the feed" }, { agent: { cwd: "/repo" } }), { text: "team running" });
  assert.deepEqual(fakeSdk.fakeSdkCalls, [
    { command: "tumwater", argv: ["paseo", "tool", "tumwater_file_bug", "--cwd", "/repo", "--input", '{"symptom":"gui reddens","details":"drawer"}', "--contract", "1"] },
    { command: "tumwater", argv: ["paseo", "tool", "tumwater_file_plan", "--cwd", "/repo", "--input", '{"title":"widen the feed"}', "--contract", "1"] },
  ]);
});

test("a failed CLI answer comes back as its message with isError", { skip: pluginSchemaSkip }, async () => {
  const tools = await decoratedTools();
  fakeSdk.resetFakeSdk();
  fakeSdk.setToolFailure("boom");
  // The rejection maps through tumwater-answer.ts's non-zero-exit sentence — the joined argv
  // plus the failure's own message — and mapToolAnswer shapes it as the text with isError.
  assert.deepEqual(await tools.status.execute({}, { agent: { cwd: "/repo" } }), {
    text: "tumwater paseo paseo tool tumwater_status --cwd /repo --contract 1 failed: boom",
    isError: true,
  });
});

test("a CLI answer that is not the tool-result shape reads as empty text, not a crash", { skip: pluginSchemaSkip }, async () => {
  const tools = await decoratedTools();
  fakeSdk.resetFakeSdk();
  fakeSdk.setToolReply(JSON.stringify({ unexpected: "shape" }));
  assert.deepEqual(await tools.status.execute({}, { agent: { cwd: "/repo" } }), { text: "" });
});
