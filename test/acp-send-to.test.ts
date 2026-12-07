/** Paseo plugin part 12/13's `send to` role picker (src/acp/acp-config-options.ts over the
 * server): a session advertises the `feed` and `send to` options beside each other,
 * `session/set_config_option` picks the role a plain message follows, and the picked role's
 * queue takes the prompt — the turn then follows that role's run. A picked role that
 * tumwater.json disables afterwards falls back to the director with one agent message and a
 * config_option_update re-sending the choices; `/prompt <role>` still overrides the pick for
 * one message; and the `feed` option behaves exactly as part 4b pinned. Events ride a fixture
 * `events.jsonl` under a temp root and the cards flag (part 6/13) names each queued prompt's
 * role, so the routing is observed through the same public notifications a phone client reads. */

import test from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import fs from "node:fs";
import path from "node:path";
import { runAcpServer } from "../src/acp/acp-server.js";
import { isTeamPaused } from "../src/team/team-state.js";
import { acpClientOver, sessionUpdates, type AcpClient } from "./helpers/acp-client.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { eventsLogPath, orchestratorStatePath } from "../src/paths.js";
import { CARD_METHOD, type TumwaterCard } from "../src/acp/acp-cards.js";
import { sendToFallbackMessage } from "../src/acp/acp-config-options.js";
import type { TeamFacts } from "../src/acp/acp-session-open.js";

const FACTS: TeamFacts = {
  mergeBranch: null,
  spend: null,
  rolesRunning: null,
  supervisorPid: 4242,
  openQuestionCount: 0,
};

const TS = 1_700_000_000_000;

interface SendToRig {
  client: AcpClient;
  root: string;
  sessionId: string;
}

/** A server over one temp checkout whose tumwater.json enables `feature` and disables
 * `plan` (the rest take the catalog defaults); opened with the cards flag so each
 * queued prompt's role is readable from its card. The open's three updates (title, greeting,
 * command table) are consumed. */
async function sendToRig(): Promise<SendToRig> {
  const root = tmpdir("acp-send-to-");
  fs.mkdirSync(path.join(root, ".tumwater", "log"), { recursive: true });
  fs.writeFileSync(eventsLogPath(root), "");
  fs.writeFileSync(
    path.join(root, "tumwater.json"),
    `${JSON.stringify({ roles: { feature: { enabled: true }, plan: { enabled: false } } }, null, 2)}\n`,
  );
  // The prompt turn reads the product's own teamLiveness: an orchestrator info file naming
  // this process makes the temp checkout read as a running team (as test/acp-cards.test.ts).
  fs.mkdirSync(path.dirname(orchestratorStatePath(root)), { recursive: true });
  fs.writeFileSync(orchestratorStatePath(root), JSON.stringify({ pid: process.pid }));
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  runAcpServer({
    input: toAgent,
    output: fromAgent,
    version: "0.0.0-test",
    newSessionId: () => "tw-send-to-1",
    resolveToplevel: async () => root,
    hasConfig: () => true,
    readBranch: async () => "main",
    feedIntervalMs: 20,
    sessionOpen: {
      readLiveness: () => ({ state: "running", root, pid: 4242 }),
      launchTeam: async () => {
        throw new Error("the team is running; nothing to launch");
      },
      readPaused: isTeamPaused,
      readDefaultBranch: () => null,
      readTeamFacts: () => FACTS,
    },
  });
  const client = acpClientOver(toAgent, fromAgent);
  const result = (await client.request("session/new", { cwd: root, _meta: { "tumwater.cards": 1 } })) as {
    sessionId: string;
  };
  await sessionUpdates(client, 3);
  return { client, root, sessionId: result.sessionId };
}

/** A server answer carrying a config-option list (session/new, session/resume and
 * session/set_config_option all answer one). */
interface OptionAnswer {
  configOptions?: { id: string; currentValue: string; options: { value: string }[] }[];
}

/** The `configOptions` entry of a session/new or set_config_option answer by id. */
function optionOf(answer: OptionAnswer, id: string): { currentValue: string; options: { value: string }[] } {
  const found = answer.configOptions?.find((o) => o.id === id);
  assert.ok(found !== undefined, `the answer carries the ${id} option`);
  return found;
}

/** The `_tumwater/card` notifications' cards, in arrival order. */
function cardsFrom(rig: SendToRig): TumwaterCard[] {
  return rig.client.notifications
    .filter((n) => n.method === CARD_METHOD)
    .map((n) => (n.params as { card: TumwaterCard }).card);
}

/** Polls the rig's cards until one matches, failing the test after a few seconds. */
async function waitForCard(rig: SendToRig, pred: (card: TumwaterCard) => boolean, what: string): Promise<TumwaterCard> {
  for (let i = 0; i < 400; i++) {
    const found = cardsFrom(rig).find(pred);
    if (found !== undefined) return found;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`no ${what} arrived`);
}

/** Appends events (one JSON object per line) to the fixture log, ts-stamped like logEvent. */
function appendEvents(rig: SendToRig, events: Record<string, unknown>[]): void {
  const lines = events.map((e) => JSON.stringify({ ts: TS, source: "tumwater", ...e }));
  fs.appendFileSync(eventsLogPath(rig.root), `${lines.join("\n")}\n`);
}

/** The agent message chunks' text, in arrival order. */
function messagesFrom(rig: SendToRig): string[] {
  return rig.client.notifications
    .filter((n) => n.method === "session/update")
    .map((n) => (n.params as { update?: Record<string, unknown> }).update)
    .filter((u): u is Record<string, unknown> => u?.sessionUpdate === "agent_message_chunk")
    .map((u) => (u.content as { text?: string } | undefined)?.text ?? "");
}

/** The config_option_update notifications' option lists, in arrival order. */
function optionUpdatesFrom(rig: SendToRig): { id: string; currentValue: string }[][] {
  return rig.client.notifications
    .filter((n) => n.method === "session/update")
    .map((n) => (n.params as { update?: Record<string, unknown> }).update)
    .filter((u): u is Record<string, unknown> => u?.sessionUpdate === "config_option_update")
    .map((u) => u.configOptions as { id: string; currentValue: string }[]);
}

test("session/new advertises the feed and send-to options, default director", async () => {
  const rig = await sendToRig();
  const opened = (await rig.client.request("session/new", { cwd: rig.root })) as OptionAnswer;
  const ids = opened.configOptions?.map((o) => o.id);
  assert.deepEqual(ids, ["feed", "send_to"], "both options, feed first as before");
  const to = optionOf(opened, "send_to");
  assert.equal(to.currentValue, "director", "the default pick is the director");
  const values = to.options.map((o) => o.value);
  assert.ok(values.includes("director") && values.includes("feature"), "the enabled roles are offered");
  assert.ok(!values.includes("plan"), "a disabled role is not offered");
  rig.client.close();
});

test("a picked role takes the plain message and the turn follows that role's run", async () => {
  const rig = await sendToRig();
  const set = (await rig.client.request("session/set_config_option", {
    sessionId: rig.sessionId,
    optionId: "send_to",
    value: "feature",
  })) as OptionAnswer;
  assert.equal(optionOf(set, "send_to").currentValue, "feature");
  assert.equal(optionOf(set, "feed").currentValue, "merges", "the feed option rides unchanged");

  const prompt = rig.client.request("session/prompt", {
    sessionId: rig.sessionId,
    prompt: [{ type: "text", text: "do a thing" }],
  }) as Promise<{ stopReason: string }>;
  const queued = await waitForCard(
    rig,
    (c) => c.kind === "tumwater-prompt" && c.data.state === "queued",
    "the queued prompt card",
  );
  if (queued.kind !== "tumwater-prompt") assert.fail("the card is the prompt card");
  assert.equal(queued.data.role, "feature", "the pick routes the message to feature's queue");
  const promptId = queued.id.slice("turn:".length);
  appendEvents(rig, [{ source: "feature", type: "prompt_taken", run: 7, promptId, preview: "do a thing" }]);
  const taken = await waitForCard(
    rig,
    (c) => c.kind === "tumwater-prompt" && c.id === queued.id && c.data.state === "taken",
    "the taken card",
  );
  if (taken.kind !== "tumwater-prompt") assert.fail("the card is the prompt card");
  assert.equal(taken.data.role, "feature");
  appendEvents(rig, [{ source: "feature", type: "run_end", run: 7, result: "changed", summary: "did the thing" }]);
  const result = await prompt;
  assert.equal(result.stopReason, "end_turn", "the turn followed feature's run to the end");
  rig.client.close();
});

test("a role disabled after the pick falls back to the director with one message and new choices", async () => {
  const rig = await sendToRig();
  await rig.client.request("session/set_config_option", {
    sessionId: rig.sessionId,
    optionId: "send_to",
    value: "feature",
  });
  // Disable feature while it is picked: the config's stat identity changes, so the next read
  // (this prompt's) sees the fresh file.
  fs.writeFileSync(
    path.join(rig.root, "tumwater.json"),
    `${JSON.stringify({ roles: { feature: { enabled: false }, plan: { enabled: false } } })}\n`,
  );
  const prompt = rig.client.request("session/prompt", {
    sessionId: rig.sessionId,
    prompt: [{ type: "text", text: "still queued" }],
  }) as Promise<{ stopReason: string }>;
  const queued = await waitForCard(
    rig,
    (c) => c.kind === "tumwater-prompt" && c.data.state === "queued",
    "the queued prompt card",
  );
  if (queued.kind !== "tumwater-prompt") assert.fail("the card is the prompt card");
  assert.equal(queued.data.role, "director", "the fallback queues for the director");
  const promptId = queued.id.slice("turn:".length);
  // The one agent message and the re-sent choices.
  const texts = messagesFrom(rig);
  assert.ok(texts.includes(sendToFallbackMessage("feature")), "the fallback sentence names the lost role");
  const updates = optionUpdatesFrom(rig);
  const sent = updates.find((list) => list.some((o) => o.id === "send_to"));
  assert.ok(sent !== undefined, "a config_option_update re-sends the choices");
  const to = sent!.find((o) => o.id === "send_to")!;
  assert.equal(to.currentValue, "director", "the re-sent pick is the director");
  appendEvents(rig, [{ source: "director", type: "prompt_taken", run: 8, promptId, preview: "still queued" }]);
  appendEvents(rig, [{ source: "director", type: "run_end", run: 8, result: "changed", summary: "did it" }]);
  const result = await prompt;
  assert.equal(result.stopReason, "end_turn");
  rig.client.close();
});

test("/prompt still overrides the pick for one message and leaves it standing", async () => {
  const rig = await sendToRig();
  await rig.client.request("session/set_config_option", {
    sessionId: rig.sessionId,
    optionId: "send_to",
    value: "feature",
  });
  const prompt = rig.client.request("session/prompt", {
    sessionId: rig.sessionId,
    prompt: [{ type: "text", text: "/prompt director check the queue" }],
  }) as Promise<{ stopReason: string }>;
  const queued = await waitForCard(
    rig,
    (c) => c.kind === "tumwater-prompt" && c.data.state === "queued",
    "the queued prompt card",
  );
  if (queued.kind !== "tumwater-prompt") assert.fail("the card is the prompt card");
  assert.equal(queued.data.role, "director", "the explicit role wins for this message");
  const promptId = queued.id.slice("turn:".length);
  appendEvents(rig, [{ source: "director", type: "prompt_taken", run: 9, promptId, preview: "check the queue" }]);
  appendEvents(rig, [{ source: "director", type: "run_end", run: 9, result: "changed", summary: "checked" }]);
  const result = await prompt;
  assert.equal(result.stopReason, "end_turn");
  // The pick stands: the next plain message still follows feature.
  const next = rig.client.request("session/prompt", {
    sessionId: rig.sessionId,
    prompt: [{ type: "text", text: "another" }],
  }) as Promise<{ stopReason: string }>;
  const again = await waitForCard(
    rig,
    (c) => c.kind === "tumwater-prompt" && c.data.state === "queued" && c.data.role === "feature",
    "the second queued card",
  );
  if (again.kind !== "tumwater-prompt") assert.fail("the card is the prompt card");
  const promptId2 = again.id.slice("turn:".length);
  appendEvents(rig, [{ source: "feature", type: "prompt_taken", run: 10, promptId: promptId2, preview: "another" }]);
  appendEvents(rig, [{ source: "feature", type: "run_end", run: 10, result: "changed", summary: "did it" }]);
  const result2 = await next;
  assert.equal(result2.stopReason, "end_turn");
  rig.client.close();
});

test("a bad send-to value is refused and the feed option still switches", async () => {
  const rig = await sendToRig();
  await assert.rejects(
    rig.client.request("session/set_config_option", {
      sessionId: rig.sessionId,
      optionId: "send_to",
      value: "plan",
    }),
    /unknown send-to role/,
    "a disabled role is not a pickable value",
  );
  const set = (await rig.client.request("session/set_config_option", {
    sessionId: rig.sessionId,
    optionId: "feed",
    value: "quiet",
  })) as OptionAnswer;
  assert.equal(optionOf(set, "feed").currentValue, "quiet");
  assert.equal(optionOf(set, "send_to").currentValue, "director");
  rig.client.close();
});
