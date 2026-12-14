/** The prompt turn's lifecycle (plans/paseo-acp.md "The prompt turn", part 5a/10): each test
 * drives startPromptTurn against a temp checkout, appends the team's lifecycle events to the
 * checkout's event log (the same log the turn follows), and asserts the cards, the final
 * message and the stop reason. The feed-skip test at the end pins that the session's own feed
 * says nothing about the run its open turn is showing while another feed still does. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startPromptTurn, type PromptTurn } from "../src/acp/acp-turn.js";
import { startActivityFeed } from "../src/acp/acp-feed.js";
import { DIRECTOR_PROMPT_MAX_CHARS } from "../src/inbox/inbox-submit.js";
import { eventsLogPath, roleInboxDir, abortRequestPath, piLogPath } from "../src/paths.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { waitFor, within } from "./helpers/wait.js";

/** Append one lifecycle event line to the checkout's event log, ts-stamped like logEvent. */
function appendEvent(root: string, ev: Record<string, unknown>): void {
  fs.appendFileSync(eventsLogPath(root), `${JSON.stringify({ ts: Date.now(), ...ev })}\n`);
}

/** Append one canonical pi event line to the checkout's director pi log (part 5b: the log
 * the turn's run stream follows). */
function appendPiLine(root: string, event: Record<string, unknown>): void {
  const file = piLogPath(root, "director");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify(event)}\n`);
}

/** The stable prompt id of the single file in the director's queue. */
function promptIdOf(root: string): string {
  const files = fs.readdirSync(roleInboxDir(root, "director")).filter((f) => f.endsWith(".md"));
  assert.equal(files.length, 1, "the queue holds exactly one prompt");
  return files[0]!.slice(0, -".md".length);
}

interface TurnRig {
  root: string;
  updates: Record<string, unknown>[];
  turn: PromptTurn;
  promptId: string;
}

/** A turn on a temp checkout with the team up: the prompt is submitted for real, so the queue
 * file and its id are the ones the appended events must carry. */
function turnRig(text = "do a thing"): TurnRig {
  const root = tmpdir();
  const updates: Record<string, unknown>[] = [];
  const turn = startPromptTurn({
    root,
    text,
    send: (update) => { updates.push(update as Record<string, unknown>); },
    readLiveness: () => ({ state: "running" }),
    intervalMs: 5,
  });
  return { root, updates, turn, promptId: promptIdOf(root) };
}

/** A record field as a string, or undefined. */
function str(u: Record<string, unknown>, key: string): string | undefined {
  return typeof u[key] === "string" ? (u[key] as string) : undefined;
}

const statuses = (rig: TurnRig): (string | undefined)[] =>
  rig.updates
    .map((u) => (u as { status?: string }).status)
    .filter((s): s is string => s !== undefined);

const messages = (rig: TurnRig): string[] =>
  rig.updates
    .filter((u) => (u as { sessionUpdate?: string }).sessionUpdate === "agent_message_chunk")
    .map((u) => (u as { content?: { text?: string } }).content?.text ?? "");

test("queued, taken and run_end walk the card through pending, in_progress and completed, then answer end_turn once", async () => {
  const rig = turnRig();
  // The queued card lands at submit, before any event.
  assert.equal(rig.updates[0]!.sessionUpdate, "tool_call");
  assert.equal(rig.updates[0]!.status, "pending");
  assert.match(str(rig.updates[0]!, "title") ?? "", /^Queued for the director · position 1$/);
  appendEvent(rig.root, { source: "director", type: "prompt_taken", run: 7, promptId: rig.promptId, preview: "do a thing" });
  await waitFor(() => statuses(rig).includes("in_progress"), "the in_progress card");
  appendEvent(rig.root, { source: "director", type: "run_end", run: 7, result: "changed", summary: "did the thing", costUsd: 0.12 });
  const stop = await rig.turn.done;
  assert.equal(stop.stopReason, "end_turn");
  assert.deepEqual(statuses(rig), ["pending", "in_progress", "completed"]);
  assert.match(str(rig.updates[2]!, "title") ?? "", /run #7 merged/);
  // The final message carries the result, the summary and the cost — and exactly one message.
  const texts = messages(rig);
  assert.equal(texts.length, 1);
  assert.match(texts[0]!, /run #7 merged — did the thing · cost \$0\.12/);
});

test("a queued result names the pinned commit and points at the feed", async () => {
  const rig = turnRig();
  appendEvent(rig.root, { source: "director", type: "prompt_taken", run: 9, promptId: rig.promptId });
  await waitFor(() => statuses(rig).includes("in_progress"), "the in_progress card");
  appendEvent(rig.root, { source: "director", type: "merge_queued", commit: "0123456789abcdef0123456789abcdef01234567", summary: "the change" });
  appendEvent(rig.root, { source: "director", type: "run_end", run: 9, result: "queued", summary: "the change" });
  const stop = await rig.turn.done;
  assert.equal(stop.stopReason, "end_turn");
  const texts = messages(rig);
  assert.equal(texts.length, 1);
  assert.match(texts[0]!, /waiting to merge — the change — queued for merge as 01234567; the merge shows in the feed/);
});

test("a problem result fails the card", async () => {
  const rig = turnRig();
  appendEvent(rig.root, { source: "director", type: "prompt_taken", run: 3, promptId: rig.promptId });
  await waitFor(() => statuses(rig).includes("in_progress"), "the in_progress card");
  appendEvent(rig.root, { source: "director", type: "run_end", run: 3, result: "error", error: "backend blew up" });
  const stop = await rig.turn.done;
  assert.equal(stop.stopReason, "end_turn");
  assert.equal(rig.updates[2]!.status, "failed");
  assert.match(messages(rig)[0]!, /error — backend blew up/);
});

test("a re-queue keeps the turn open and the next take resumes it", async () => {
  const rig = turnRig();
  appendEvent(rig.root, { source: "director", type: "prompt_taken", run: 7, promptId: rig.promptId });
  await waitFor(() => statuses(rig).includes("in_progress"), "the in_progress card");
  appendEvent(rig.root, { source: "director", type: "prompt_requeued", run: 7, promptId: rig.promptId, reason: "aborted" });
  await waitFor(() => rig.updates.filter((u) => u.status === "pending").length === 2, "the re-queued pending card");
  assert.match(str(rig.updates[2]!, "title") ?? "", /re-queued: aborted/);
  // The next take of the same id reopens the run; its run_end answers the turn.
  appendEvent(rig.root, { source: "director", type: "prompt_taken", run: 8, promptId: rig.promptId });
  await waitFor(() => rig.updates.filter((u) => u.status === "in_progress").length === 1, "the resumed in_progress card");
  appendEvent(rig.root, { source: "director", type: "run_end", run: 8, result: "no_change", summary: "nothing to do" });
  const stop = await rig.turn.done;
  assert.equal(stop.stopReason, "end_turn");
  assert.match(messages(rig)[0]!, /run #8 no change — nothing to do/);
});

test("a discard from the run ends the turn with the drop named", async () => {
  const rig = turnRig();
  appendEvent(rig.root, { source: "director", type: "prompt_taken", run: 7, promptId: rig.promptId });
  await waitFor(() => statuses(rig).includes("in_progress"), "the in_progress card");
  appendEvent(rig.root, { source: "director", type: "prompt_discarded", run: 7, promptId: rig.promptId, reason: "user abort" });
  const stop = await rig.turn.done;
  assert.equal(stop.stopReason, "end_turn");
  assert.match(messages(rig)[0]!, /director discarded your prompt: user abort/);
});

test("a cancel from elsewhere ends the turn naming the cancelled prompt", async () => {
  const rig = turnRig();
  appendEvent(rig.root, { source: "tumwater", type: "prompt_cancelled", promptId: rig.promptId, preview: "do a thing" });
  const stop = await rig.turn.done;
  assert.equal(stop.stopReason, "end_turn");
  assert.match(messages(rig)[0]!, /queued prompt was cancelled/);
});

test("a team-down submit queues the prompt, says the team is stopped and ends at once", async () => {
  const root = tmpdir();
  const updates: Record<string, unknown>[] = [];
  const turn = startPromptTurn({
    root,
    text: "do a thing",
    send: (update) => { updates.push(update as Record<string, unknown>); },
    readLiveness: () => ({ state: "down" }),
    intervalMs: 5,
  });
  const stop = await turn.done;
  assert.equal(stop.stopReason, "end_turn");
  // The prompt is queued for the next start, and the stop is said in one message.
  assert.equal(promptIdOf(root).length > 0, true);
  assert.equal(updates[0]!.status, "pending");
  const texts = updates
    .filter((u) => u.sessionUpdate === "agent_message_chunk")
    .map((u) => (u as { content?: { text?: string } }).content?.text ?? "");
  assert.deepEqual(texts, ["the team is stopped; pick running or /start to start it"]);
});

test("a cancel before the take withdraws the queue file and answers cancelled", async () => {
  const rig = turnRig();
  rig.turn.cancel();
  const stop = await rig.turn.done;
  assert.equal(stop.stopReason, "cancelled");
  const last = rig.updates[rig.updates.length - 1]!;
  assert.equal(str(last, "sessionUpdate"), "tool_call_update");
  assert.equal(last.status, "failed");
  assert.equal(str(last, "title"), "withdrawn");
  // The queue file is gone: the withdraw took it.
  const files = fs.readdirSync(roleInboxDir(rig.root, "director")).filter((f) => f.endsWith(".md"));
  assert.deepEqual(files, []);
});

test("a cancel after the take answers cancelled, says the run continues and writes no abort request", async () => {
  const rig = turnRig();
  appendEvent(rig.root, { source: "director", type: "prompt_taken", run: 7, promptId: rig.promptId });
  await waitFor(() => statuses(rig).includes("in_progress"), "the in_progress card");
  rig.turn.cancel();
  const stop = await rig.turn.done;
  assert.equal(stop.stopReason, "cancelled");
  assert.match(messages(rig)[0]!, /the run continues; \/abort director stops it/);
  assert.equal(fs.existsSync(abortRequestPath(rig.root, "director")), false);
});

test("an over-cap prompt queues nothing, sends the core's refusal and answers end_turn", async () => {
  const root = tmpdir();
  const updates: Record<string, unknown>[] = [];
  const turn = startPromptTurn({
    root,
    text: "x".repeat(DIRECTOR_PROMPT_MAX_CHARS + 1),
    send: (update) => { updates.push(update as Record<string, unknown>); },
    readLiveness: () => ({ state: "running" }),
    intervalMs: 5,
  });
  const stop = await turn.done;
  assert.equal(stop.stopReason, "end_turn");
  assert.equal(updates.length, 1);
  assert.equal(updates[0]!.sessionUpdate, "agent_message_chunk");
  const text = (updates[0] as { content?: { text?: string } }).content?.text ?? "";
  assert.match(text, /shorten it to at most/);
  // Nothing queued: the refusal throws before the enqueue.
  const files = fs.existsSync(roleInboxDir(root, "director"))
    ? fs.readdirSync(roleInboxDir(root, "director")).filter((f) => f.endsWith(".md"))
    : [];
  assert.deepEqual(files, []);
});

test("a prompt id taken by the same director run is not mistaken for this one", async () => {
  const rig = turnRig();
  // Another prompt, same run: no card move, the turn stays queued.
  appendEvent(rig.root, { source: "director", type: "prompt_taken", run: 7, promptId: "P-other", preview: "someone else's" });
  appendEvent(rig.root, { source: "director", type: "run_end", run: 7, result: "changed", summary: "other prompt's run" });
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.deepEqual(statuses(rig), ["pending"]);
  assert.deepEqual(messages(rig), []);
  // Our prompt's own take and run_end still walk the turn.
  appendEvent(rig.root, { source: "director", type: "prompt_taken", run: 7, promptId: rig.promptId });
  await waitFor(() => statuses(rig).includes("in_progress"), "the in_progress card");
  appendEvent(rig.root, { source: "director", type: "run_end", run: 7, result: "changed", summary: "did the thing" });
  const stop = await rig.turn.done;
  assert.equal(stop.stopReason, "end_turn");
});

test("the session's own feed skips the run its open turn shows while another feed still cards it", async () => {
  const rig = turnRig();
  const ownFeedUpdates: Record<string, unknown>[] = [];
  const otherFeedUpdates: Record<string, unknown>[] = [];
  // Both feeds seed at the log's end; the turn's taken run_end then lands inside both.
  const ownFeed = startActivityFeed({
    root: rig.root,
    send: (update) => { ownFeedUpdates.push(update as Record<string, unknown>); },
    readMode: () => "running",
    intervalMs: 5,
    isOwnTurn: (ev) => rig.turn.isOwnEvent(ev),
  });
  const otherFeed = startActivityFeed({
    root: rig.root,
    send: (update) => { otherFeedUpdates.push(update as Record<string, unknown>); },
    readMode: () => "running",
    intervalMs: 5,
  });
  try {
    appendEvent(rig.root, { source: "director", type: "prompt_taken", run: 7, promptId: rig.promptId });
    await waitFor(() => statuses(rig).includes("in_progress"), "the in_progress card");
    appendEvent(rig.root, { source: "director", type: "run_end", run: 7, result: "changed", summary: "did the thing" });
    await waitFor(
      () => otherFeedUpdates.some((u) => u.sessionUpdate === "tool_call"),
      "the other session's director run card",
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    // The other session's feed cards the director run; this session's feed says nothing.
    assert.match(
      (otherFeedUpdates.find((u) => u.sessionUpdate === "tool_call") as { title?: string }).title ?? "",
      /director run #7 merged — did the thing/,
    );
    assert.deepEqual(ownFeedUpdates, []);
  } finally {
    ownFeed.stop();
    otherFeed.stop();
  }
});

test("the taken run's pi output streams between the in_progress card and the final message", async () => {
  const rig = turnRig();
  appendEvent(rig.root, { source: "director", type: "prompt_taken", run: 7, promptId: rig.promptId });
  await waitFor(() => statuses(rig).includes("in_progress"), "the in_progress card");
  // The run's author segment writes to its pi log; the turn's stream carries it into the turn.
  appendPiLine(rig.root, { type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "reading the plan" }] } });
  await waitFor(() => messages(rig).includes("reading the plan"), "the streamed text");
  appendEvent(rig.root, { source: "director", type: "run_end", run: 7, result: "changed", summary: "did the thing" });
  const stop = await rig.turn.done;
  assert.equal(stop.stopReason, "end_turn");
  const inProgressIdx = rig.updates.findIndex((u) => u.status === "in_progress");
  const streamedIdx = rig.updates.findIndex((u) => (u.content as { text?: string } | undefined)?.text === "reading the plan");
  const completedIdx = rig.updates.findIndex((u) => u.status === "completed");
  assert.ok(inProgressIdx >= 0 && inProgressIdx < streamedIdx, "the stream follows the in_progress card");
  assert.ok(streamedIdx < completedIdx, "the final card closes after the stream");
});

test("a cancel past the take stops the stream: later pi lines send nothing", async () => {
  const rig = turnRig();
  appendEvent(rig.root, { source: "director", type: "prompt_taken", run: 7, promptId: rig.promptId });
  await waitFor(() => statuses(rig).includes("in_progress"), "the in_progress card");
  rig.turn.cancel();
  const stop = await rig.turn.done;
  assert.equal(stop.stopReason, "cancelled");
  const sentCount = rig.updates.length;
  appendPiLine(rig.root, { type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "too late" }] } });
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(rig.updates.length, sentCount);
});

test("the turn's stop ends its follow without answering", async () => {
  const rig = turnRig();
  rig.turn.stop();
  appendEvent(rig.root, { source: "director", type: "prompt_discarded", run: 7, promptId: rig.promptId, reason: "user abort" });
  await new Promise((resolve) => setTimeout(resolve, 100));
  // The follow is stopped: the discard is never read, the turn has not answered.
  assert.deepEqual(messages(rig), []);
  rig.turn.cancel(); // A cancel still answers, without a queue file to withdraw.
  const stop = await rig.turn.done;
  assert.equal(stop.stopReason, "cancelled");
});

test("a team-down event mid-turn ends it: the prompt stays queued for the next start", async () => {
  const rig = turnRig();
  // The supervisor gave up: the team is down and nothing will respawn it. The turn's follow
  // would poll a log no generation appends to again — done must answer, not hang the request.
  appendEvent(rig.root, { source: "tumwater", type: "supervisor_exit", generation: 1, code: 1, reason: "restarted itself more than 5 times within 60s — giving up" });
  assert.equal(await within(rig.turn.done, 5_000), true, "the turn ends when the team goes down");
  const stop = await rig.turn.done;
  assert.equal(stop.stopReason, "end_turn");
  // The same wording the down-at-submit turn sends, and nothing else.
  assert.deepEqual(messages(rig), ["the team is stopped; pick running or /start to start it"]);
  // The prompt is still queued: the wake marker rides to the next start.
  assert.ok(promptIdOf(rig.root).length > 0);
});

test("an orchestrator_stop restart keeps the turn following until the next generation answers", async () => {
  const rig = turnRig();
  // A self-redeploy stops the orchestrator, but the supervisor respawns it and the new
  // generation reads the queued prompt: the turn must stay open across the gap.
  appendEvent(rig.root, { source: "tumwater", type: "orchestrator_stop", cause: "restart" });
  assert.equal(await within(rig.turn.done, 300), false, "a restart generation follows: the turn stays open");
  appendEvent(rig.root, { source: "director", type: "prompt_taken", run: 7, promptId: rig.promptId });
  await waitFor(() => statuses(rig).includes("in_progress"), "the in_progress card");
  appendEvent(rig.root, { source: "director", type: "run_end", run: 7, result: "no_change", summary: "nothing to do" });
  const stop = await rig.turn.done;
  assert.equal(stop.stopReason, "end_turn");
  assert.match(messages(rig)[0]!, /run #7 no change — nothing to do/);
});

test("an orchestrator_stop with a terminal cause ends the turn", async () => {
  for (const cause of ["signal", "once", "error"]) {
    const rig = turnRig();
    appendEvent(rig.root, { source: "tumwater", type: "orchestrator_stop", cause });
    assert.equal(await within(rig.turn.done, 5_000), true, `the turn ends on orchestrator_stop cause ${cause}`);
    const stop = await rig.turn.done;
    assert.equal(stop.stopReason, "end_turn");
    assert.deepEqual(messages(rig), ["the team is stopped; pick running or /start to start it"]);
  }
});

