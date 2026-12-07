/** Paseo plugin part 6/13's card mode (src/acp/acp-cards.ts over the server): a session
 * opened with `_meta["tumwater.cards"] === 1` receives the card-eligible items — a merge, a
 * problem run end, the prompt's queued → taken → done walk, the review gate and a new
 * question — as `_tumwater/card` notifications with the documented `data` and a stable `id`
 * across updates, and no `tool_call`/`tool_call_update` frames for those items; the same
 * script on a session without the flag produces the tool-call frames the card-less feed and
 * turn already pin (test/acp-feed.test.ts, test/acp-turn.test.ts, test/acp-run-stream.test.ts)
 * and no card notifications at all. Events ride a fixture `events.jsonl` and the gate's pi
 * lines a fixture pi log, both under a temp root; the team reads are injected, so no team
 * runs. */

import test from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import fs from "node:fs";
import path from "node:path";
import { runAcpServer } from "../src/acp/acp-server.js";
import { isTeamPaused } from "../src/team/team-state.js";
import { acpClientOver, sessionUpdates, type AcpClient } from "./helpers/acp-client.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { eventsLogPath, orchestratorStatePath, piLogPath } from "../src/paths.js";
import { CARD_METHOD, CARD_VERSION, type TumwaterCard } from "../src/acp/acp-cards.js";
import type { TeamFacts } from "../src/acp/acp-session-open.js";

const FACTS: TeamFacts = {
  mergeBranch: null,
  spend: null,
  rolesRunning: null,
  supervisorPid: 4242,
  openQuestionCount: 0,
};

const SHA = "0123456789abcdef0123456789abcdef01234567";
const TS = 1_700_000_000_000;

interface CardRig {
  client: AcpClient;
  root: string;
  sessionId: string;
}

/** A server over one temp checkout, opened with (or without) the cards `_meta` flag; the
 * open's three updates (title, greeting, command table) are consumed, so assertions count
 * from the first card or update the fixture events produce. */
async function cardRig(cards: boolean): Promise<CardRig> {
  const root = tmpdir("acp-cards-");
  fs.mkdirSync(path.join(root, ".tumwater", "log"), { recursive: true });
  fs.writeFileSync(eventsLogPath(root), "");
  fs.writeFileSync(path.join(root, "tumwater.json"), "{}\n");
  // The prompt turn reads the product's own teamLiveness (the server injects none into it):
  // an orchestrator info file naming this process makes the temp checkout read as a running
  // team, so the turn follows the event log instead of ending at the down-team sentence.
  fs.mkdirSync(path.dirname(orchestratorStatePath(root)), { recursive: true });
  fs.writeFileSync(orchestratorStatePath(root), JSON.stringify({ pid: process.pid }));
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  runAcpServer({
    input: toAgent,
    output: fromAgent,
    version: "0.0.0-test",
    newSessionId: () => "tw-cards-1",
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
  const params = cards ? { cwd: root, _meta: { "tumwater.cards": 1 } } : { cwd: root };
  const result = (await client.request("session/new", params)) as { sessionId: string };
  await sessionUpdates(client, 3);
  return { client, root, sessionId: result.sessionId };
}

/** Appends events (one JSON object per line) to the fixture log, ts-stamped like logEvent. */
function appendEvents(rig: CardRig, events: Record<string, unknown>[]): void {
  const lines = events.map((e) => JSON.stringify({ ts: TS, source: "tumwater", ...e }));
  fs.appendFileSync(eventsLogPath(rig.root), `${lines.join("\n")}\n`);
}

/** Appends one canonical pi event line to the checkout's director pi log. */
function appendPi(rig: CardRig, event: Record<string, unknown>): void {
  const file = piLogPath(rig.root, "director");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify(event)}\n`);
}

/** The `_tumwater/card` notifications' cards, in arrival order. */
function cardsFrom(rig: CardRig): TumwaterCard[] {
  return rig.client.notifications
    .filter((n) => n.method === CARD_METHOD)
    .map((n) => (n.params as { card: TumwaterCard }).card);
}

/** The session/update notifications' tool-call frames, in arrival order. */
function toolUpdates(rig: CardRig): Record<string, unknown>[] {
  return rig.client.notifications
    .filter((n) => n.method === "session/update")
    .map((n) => (n.params as { update?: Record<string, unknown> }).update)
    .filter((u): u is Record<string, unknown> =>
      u !== undefined && (u.sessionUpdate === "tool_call" || u.sessionUpdate === "tool_call_update"));
}

/** The agent message chunks' text, in arrival order. */
function messagesFrom(rig: CardRig): string[] {
  return rig.client.notifications
    .filter((n) => n.method === "session/update")
    .map((n) => (n.params as { update?: Record<string, unknown> }).update)
    .filter((u): u is Record<string, unknown> => u?.sessionUpdate === "agent_message_chunk")
    .map((u) => (u.content as { text?: string } | undefined)?.text ?? "");
}

/** Polls the rig's cards until one matches, failing the test after a few seconds. */
async function waitForCard(rig: CardRig, pred: (card: TumwaterCard) => boolean, what: string): Promise<TumwaterCard> {
  for (let i = 0; i < 400; i++) {
    const found = cardsFrom(rig).find(pred);
    if (found !== undefined) return found;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`timed out waiting for ${what}`);
}

test("a merge arrives as a tumwater-merge card, not a tool_call frame", async () => {
  const rig = await cardRig(true);
  appendEvents(rig, [{ type: "merged", commit: SHA, summary: "the change" }]);
  const card = await waitForCard(rig, (c) => c.kind === "tumwater-merge", "the merge card");
  assert.equal(card.id, `merge:${SHA}@${TS}`);
  assert.equal(card.version, CARD_VERSION);
  assert.deepEqual(card.data, { sha: SHA, role: "tumwater", summary: "the change", ts: TS });
  assert.deepEqual(toolUpdates(rig), [], "no tool_call frames for the merge");
});

test("a problem run end arrives as a failed tumwater-run card", async () => {
  const rig = await cardRig(true);
  appendEvents(rig, [{ type: "run_end", run: 4, result: "error", error: "boom", costUsd: 0.5, durationMs: 1234 }]);
  const card = await waitForCard(rig, (c) => c.kind === "tumwater-run", "the run card");
  assert.equal(card.id, `run:tumwater#4@${TS}`);
  assert.deepEqual(card.data, {
    source: "tumwater",
    run: 4,
    state: "failed",
    result: "error",
    costUsd: 0.5,
    durationMs: 1234,
    error: "boom",
  });
  assert.deepEqual(toolUpdates(rig), [], "no tool_call frames for the run");
});

test("the prompt walks queued, taken and done under one card id, and the gate folds to a review card", async () => {
  const rig = await cardRig(true);
  const prompt = rig.client.request("session/prompt", {
    sessionId: rig.sessionId,
    prompt: [{ type: "text", text: "do a thing" }],
  }) as Promise<{ stopReason: string }>;
  const queued = await waitForCard(
    rig,
    (c) => c.kind === "tumwater-prompt" && c.data.state === "queued",
    "the queued prompt card",
  );
  assert.deepEqual(queued.data, { state: "queued", position: 1, role: "director" });
  assert.match(queued.id, /^turn:.+$/, "the card id is the turn's prompt tool-card id");
  const promptId = queued.id.slice("turn:".length);
  appendEvents(rig, [{ source: "director", type: "prompt_taken", run: 7, promptId, preview: "do a thing" }]);
  const taken = await waitForCard(
    rig,
    (c) => c.kind === "tumwater-prompt" && c.data.state === "taken",
    "the taken prompt card",
  );
  assert.equal(taken.id, queued.id, "the id is stable across updates");
  assert.deepEqual(taken.data, { state: "taken", position: 1, role: "director", source: "director", run: 7 });
  // The gate segment: the card opens with no verdict, then carries the verdict and reasons.
  appendPi(rig, { type: "tumwater_run", kind: "gate", agent: "claude", ts: TS });
  appendPi(rig, {
    type: "message_end",
    message: { role: "assistant", content: [{ type: "text", text: "The change is clean.\nVERDICT: approve\n1. checked the diff" }] },
  });
  const open = await waitForCard(rig, (c) => c.kind === "tumwater-review" && c.data.verdict === null, "the open gate card");
  const verdict = await waitForCard(
    rig,
    (c) => c.kind === "tumwater-review" && c.data.verdict !== null,
    "the verdict gate card",
  );
  assert.equal(open.id, "gate");
  assert.equal(verdict.id, open.id, "the gate card updates in place");
  assert.deepEqual(verdict.data, { verdict: "approve", reasons: ["checked the diff"] });
  appendEvents(rig, [{ source: "director", type: "run_end", run: 7, result: "changed", summary: "did the thing" }]);
  const result = await prompt;
  assert.equal(result.stopReason, "end_turn");
  const done = await waitForCard(
    rig,
    (c) => c.kind === "tumwater-prompt" && c.data.state === "done",
    "the done prompt card",
  );
  assert.equal(done.id, queued.id, "the id is stable to the turn's end");
  assert.deepEqual(done.data, { state: "done", position: 1, role: "director", source: "director", run: 7 });
  // No tool_call frames for the prompt or the gate — the run's own cards were never opened.
  assert.deepEqual(
    toolUpdates(rig),
    [],
    "no tool_call frames for the prompt turn or the gate",
  );
});

test("a team pause and a new question arrive as their own cards beside the unchanged message", async () => {
  const rig = await cardRig(true);
  appendEvents(rig, [
    { type: "team_paused", reason: "loading" },
    { type: "question_posted", question: "Ship the rewrite? (asked by feature)", position: 2 },
  ]);
  const team = await waitForCard(rig, (c) => c.kind === "tumwater-team", "the team card");
  assert.equal(team.id, `team:team_paused@${TS}`);
  if (team.kind !== "tumwater-team") assert.fail("the card is the team card");
  assert.equal(team.data.state, "paused");
  assert.match(team.data.sentence, /pause/i, "the card carries the sentence the message says");
  const question = await waitForCard(rig, (c) => c.kind === "tumwater-question", "the question card");
  assert.equal(question.id, `question:2@${TS}`);
  assert.deepEqual(question.data, {
    number: 2,
    title: "Ship the rewrite? (asked by feature)",
    asker: "feature",
    answered: false,
  });
  // The messages every client reads are unchanged: the state sentence and the question both
  // still arrive as agent message chunks.
  const texts = messagesFrom(rig);
  assert.ok(texts.some((t) => /pause/i.test(t)), "the pause message still arrives");
  assert.ok(texts.some((t) => t.includes("Ship the rewrite?")), "the question message still arrives");
});

test("the same script without the flag produces the tool frames and no cards", async () => {
  const rig = await cardRig(false);
  appendEvents(rig, [
    { type: "merged", commit: SHA, summary: "the change" },
    { type: "run_end", run: 4, result: "error", error: "boom" },
    { type: "question_posted", question: "Ship the rewrite?", position: 1 },
  ]);
  for (let i = 0; i < 400 && toolUpdates(rig).length < 2; i++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const updates = toolUpdates(rig);
  assert.equal(updates.length, 2, "the merge and the problem run end, as tool frames");
  assert.equal(updates[0]?.toolCallId, `merge:${SHA}@${TS}`);
  assert.equal(updates[0]?.status, "completed");
  assert.equal(updates[1]?.toolCallId, `run:tumwater#4@${TS}`);
  assert.equal(updates[1]?.status, "failed");
  assert.deepEqual(cardsFrom(rig), [], "no card notifications at all");
  // The question and the state messages arrive as before — the question as a message only.
  assert.ok(messagesFrom(rig).some((t) => t.includes("Ship the rewrite?")));
});
