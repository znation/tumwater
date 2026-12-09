/** The pure half of the plugin's agent tools (plans/paseo-plugin.md "Other agents in the same
 * repository", part 10/13): the argv a tool call builds, the shaping of the CLI's answer into
 * an agent-tool result, and the `agent.open.before` decoration's guard cascade — all driven
 * here without the SDK, the way the card-map and tumwater-answer tests drive their halves.
 * The expected argv is the wire contract src/cli's `paseo tool` subcommand reads; the
 * decoration's undefined arms are the documented "the open stays as it was" cases. */

import test from "node:test";
import assert from "node:assert/strict";
import {
  agentToolArgv,
  mapToolAnswer,
  resolveAgentOpen,
  type ToolAnswer,
} from "../paseo-plugin/shared/agent-tool-map.js";

/** A status seam that always answers the same way; the call count proves the cascade's order. */
function statusStub(answer: { state: string; toplevel: string | null } | undefined, calls: string[]) {
  return async (cwd: string) => {
    calls.push(cwd);
    return answer;
  };
}

/** A run seam answering a fixed `TumwaterAnswer`, recording the argv it was asked with. */
function runStub(answer: ToolAnswer, calls: string[][]): (args: string[]) => Promise<ToolAnswer> {
  return async (args) => {
    calls.push(args);
    return answer;
  };
}

test("agentToolArgv builds the tool call's wire argv, --input only when an input was given", () => {
  assert.deepEqual(agentToolArgv("tumwater_status", "/repo"), ["paseo", "tool", "tumwater_status", "--cwd", "/repo"]);
  assert.deepEqual(agentToolArgv("tumwater_file_bug", "/repo", { symptom: "s" }), [
    "paseo", "tool", "tumwater_file_bug", "--cwd", "/repo", "--input", "{\"symptom\":\"s\"}",
  ]);
  // An explicit `undefined` input is no input; `null` is one.
  assert.deepEqual(agentToolArgv("tumwater_status", "/r", undefined), ["paseo", "tool", "tumwater_status", "--cwd", "/r"]);
  assert.deepEqual(agentToolArgv("tumwater_status", "/r", null), [
    "paseo", "tool", "tumwater_status", "--cwd", "/r", "--input", "null",
  ]);
});

test("a failed CLI answer shapes as its message with isError", () => {
  assert.deepEqual(mapToolAnswer({ ok: false, message: "tumwater was not found" }), {
    text: "tumwater was not found",
    isError: true,
  });
});

test("an ok answer shapes as its own text, and isError only for the literal true", () => {
  assert.deepEqual(mapToolAnswer({ ok: true, value: { text: "team running", isError: false } }), {
    text: "team running",
  });
  assert.deepEqual(mapToolAnswer({ ok: true, value: { text: "refused", isError: true } }), {
    text: "refused",
    isError: true,
  });
  // A truthy non-boolean is not a refusal, and a missing or non-string text reads as "".
  assert.deepEqual(mapToolAnswer({ ok: true, value: { text: "t", isError: "yes" } }), { text: "t" });
  assert.deepEqual(mapToolAnswer({ ok: true, value: { isError: true } }), { text: "", isError: true });
  assert.deepEqual(mapToolAnswer({ ok: true, value: null }), { text: "" });
  assert.deepEqual(mapToolAnswer({ ok: true, value: "nope" }), { text: "" });
});

test("the team's own provider and a background agent stay undecorated, without reading the checkout", async () => {
  const calls: string[] = [];
  const runs: string[][] = [];
  const own = await resolveAgentOpen(
    { provider: "tumwater", cwd: "/repo" },
    statusStub({ state: "active", toplevel: "/repo" }, calls),
    runStub({ ok: true, value: { systemPrompt: "ctx" } }, runs),
  );
  assert.equal(own, undefined);
  const background = await resolveAgentOpen(
    { provider: "claude", background: true, cwd: "/repo" },
    statusStub({ state: "active", toplevel: "/repo" }, calls),
    runStub({ ok: true, value: { systemPrompt: "ctx" } }, runs),
  );
  assert.equal(background, undefined);
  assert.deepEqual(calls, [], "neither arm reads the checkout state");
  assert.deepEqual(runs, [], "neither arm calls the CLI");
});

test("an unread or none checkout stays undecorated without calling the CLI", async () => {
  const runs: string[][] = [];
  const unread = await resolveAgentOpen(
    { provider: "claude", cwd: "/repo" },
    statusStub(undefined, []),
    runStub({ ok: true, value: { systemPrompt: "ctx" } }, runs),
  );
  assert.equal(unread, undefined);
  const none = await resolveAgentOpen(
    { provider: "claude", cwd: "/repo" },
    statusStub({ state: "none", toplevel: null }, []),
    runStub({ ok: true, value: { systemPrompt: "ctx" } }, runs),
  );
  assert.equal(none, undefined);
  assert.deepEqual(runs, [], "the status arms short-circuit before the context call");
});

test("a failed context call, or one without a string systemPrompt, stays undecorated", async () => {
  const failed = await resolveAgentOpen(
    { provider: "claude", cwd: "/repo" },
    statusStub({ state: "active", toplevel: "/repo" }, []),
    runStub({ ok: false, message: "tumwater was not found" }, []),
  );
  assert.equal(failed, undefined);
  for (const value of [null, "nope", {}, { systemPrompt: 7 }]) {
    const decision = await resolveAgentOpen(
      { provider: "claude", cwd: "/repo" },
      statusStub({ state: "active", toplevel: "/repo" }, []),
      runStub({ ok: true, value }, []),
    );
    assert.equal(decision, undefined, `value ${JSON.stringify(value)} must not decorate`);
  }
});

test("a foreground agent on a team checkout gets the context appended to its own prompts, with the context argv pinned", async () => {
  const calls: string[] = [];
  const runs: string[][] = [];
  const decision = await resolveAgentOpen(
    { provider: "claude", cwd: "/repo", appendSystemPrompt: ["mine"] },
    statusStub({ state: "active", toplevel: "/repo" }, calls),
    runStub({ ok: true, value: { systemPrompt: "the team's context" } }, runs),
  );
  assert.deepEqual(decision, { appendSystemPrompt: ["mine", "the team's context"] });
  assert.deepEqual(calls, ["/repo"]);
  assert.deepEqual(runs, [["paseo", "context", "--cwd", "/repo", "--provider", "claude"]]);
  // With no own prompts, the context is the whole appended list.
  const bare = await resolveAgentOpen(
    { provider: "codex", cwd: "/repo" },
    statusStub({ state: "active", toplevel: "/repo" }, []),
    runStub({ ok: true, value: { systemPrompt: "ctx" } }, []),
  );
  assert.deepEqual(bare, { appendSystemPrompt: ["ctx"] });
});
