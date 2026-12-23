/** Part 4b's activity feed (src/acp/acp-feed.ts) over the in-process ACP server: each `feed`
 * level shows exactly the events it lists, a run's card updates in place, a rotation mid-tail
 * loses nothing, the burst cap folds the excess into one message, a pause marker written by
 * another process answers a `current_mode_update`, and `session/set_config_option` switches the
 * level live. Events are appended to a fixture `events.jsonl` under a temp root; the team reads
 * are injected (a running liveness, the real pause-marker reader), so no team runs. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startActivityFeed, watchCardsForEvent, OPEN_RUNS_MAX, FEED_BURST_WINDOW_MS } from "../src/acp/acp-feed.js";
import type { HarnessEvent } from "../src/events/events.js";
import { agentText as text, sessionUpdates, runningTeamSessionOpen, runningTeamServerRig, type AcpUpdateNote, type AcpClient } from "./helpers/acp-client.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { sleep } from "./helpers/wait.js";

interface FeedRig {
  client: AcpClient;
  root: string;
  eventsFile: string;
  /** The number of session/update notifications seen before the rig was built. */
  baseline: number;
  sessionId: string;
}

/** A server over one temp checkout with an event log, the team reads injected: liveness always
 * running (so open attaches), the pause marker read from the real file. */
async function feedRig(): Promise<FeedRig> {
  const root = tmpdir("acp-feed-");
  fs.mkdirSync(path.join(root, ".tumwater", "log"), { recursive: true });
  const eventsFile = path.join(root, ".tumwater", "log", "events.jsonl");
  fs.writeFileSync(eventsFile, "");
  fs.writeFileSync(path.join(root, "tumwater.json"), "{}\n");
  const client = runningTeamServerRig(root, "tw-feed-1");
  const result = (await client.request("session/new", { cwd: root })) as {
    sessionId: string;
    configOptions?: { id: string; currentValue: string }[];
  };
  // Consume the open's three updates (title, greeting, command table) so feed assertions count
  // from zero.
  await sessionUpdates(client, 3);
  return { client, root, eventsFile, baseline: client.notifications.length, sessionId: result.sessionId };
}

/** Appends events (one JSON object per line) to the fixture log. */
function appendEvents(rig: FeedRig, events: Record<string, unknown>[]): void {
  const lines = events.map((e) => JSON.stringify({ ts: 1_700_000_000_000, source: "tumwater", ...e }));
  fs.appendFileSync(rig.eventsFile, `${lines.join("\n")}\n`);
}

/** Waits until the rig has seen at least `count` feed notifications past its baseline. */
async function feedNotifications(rig: FeedRig, count: number, timeoutMs = 3000): Promise<AcpUpdateNote[]> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const seen = rig.client.notifications.slice(rig.baseline).map((n) => n.params as AcpUpdateNote);
    if (seen.length >= count) return seen;
    if (Date.now() > deadline) {
      assert.fail(`timed out waiting for ${count} feed updates; saw ${seen.length}: ${JSON.stringify(seen)}`);
    }
    await sleep(5);
  }
}

/** Fails if any further feed notification arrives within the window (for "shows exactly"
 * checks). */
async function expectNoMoreFeed(rig: FeedRig, timeoutMs = 120): Promise<void> {
  const before = rig.client.notifications.length;
  await sleep(timeoutMs);
  assert.equal(
    rig.client.notifications.length,
    before,
    `unexpected extra updates: ${JSON.stringify(rig.client.notifications.slice(before))}`,
  );
}

test("quiet level shows team state, budget caps and questions — not merges or runs", async () => {
  const rig = await feedRig();
  const set = await rig.client.request("session/set_config_option", {
    sessionId: rig.sessionId,
    optionId: "feed",
    value: "quiet",
  }) as { configOptions?: { id: string; currentValue: string }[] };
  assert.equal(set.configOptions?.[0]?.currentValue, "quiet", "the answer carries the updated options");

  appendEvents(rig, [
    { type: "team_paused", reason: "lunch" },
    { type: "merged", commit: "abc123def456", summary: "ship it" },
    { type: "run_start", source: "feature", run: 9 },
    { type: "question_posted", question: "Which store?" },
  ]);
  const notes = await feedNotifications(rig, 2);
  assert.match(text(notes[0]!), /team paused — roles start no new runs: lunch/);
  assert.match(text(notes[1]!), /new open question: Which store\?/);
  assert.ok(
    !notes.some((n) => n.update.sessionUpdate === "tool_call"),
    "quiet shows no cards for merges or runs",
  );
  await expectNoMoreFeed(rig);
  rig.client.close();
});

test("merges level (the default) cards each merge, problem run ends and director runs", async () => {
  const rig = await feedRig();
  appendEvents(rig, [
    { type: "merged", commit: "abc123def456", summary: "ship it" },
    { type: "run_end", source: "feature", run: 3, result: "error", error: "boom" },
    { type: "run_end", source: "director", run: 7, result: "changed", summary: "done" },
    { type: "run_end", source: "feature", run: 4, result: "no_change" },
    { type: "run_end", source: "feature", run: 5, result: "rejected", summary: "no" },
  ]);
  const notes = await feedNotifications(rig, 4);
  const cards = notes.filter((n) => n.update.sessionUpdate === "tool_call");
  assert.equal(cards.length, 4, "no_change run ends are not shown at merges level");
  assert.equal(cards[0]!.update.status, "completed");
  assert.match(cards[0]!.update.title ?? "", /merged abc123de: ship it/);
  assert.equal(cards[1]!.update.status, "failed");
  assert.match(cards[1]!.update.title ?? "", /run #3 error — boom/);
  assert.equal(cards[2]!.update.status, "completed");
  assert.match(cards[2]!.update.title ?? "", /director run #7 merged — done/);
  assert.equal(cards[3]!.update.status, "failed");
  assert.match(cards[3]!.update.title ?? "", /run #5 rejected in review — no/);
  await expectNoMoreFeed(rig);
  rig.client.close();
});

test("merges and all levels still show the quiet level's team state and questions", async () => {
  const rig = await feedRig();
  appendEvents(rig, [
    { type: "role_paused", role: "feature" },
    { type: "question_posted", question: "Which store?" },
  ]);
  const notes = await feedNotifications(rig, 2);
  assert.equal(text(notes[0]!), "role feature paused — it starts no new runs");
  assert.equal(text(notes[1]!), "new open question: Which store?");
  await rig.client.request("session/set_config_option", { sessionId: rig.sessionId, optionId: "feed", value: "all" });
  appendEvents(rig, [{ type: "role_resumed", role: "feature" }]);
  const after = await feedNotifications(rig, 3);
  assert.equal(text(after[2]!), "role feature resumed — it runs again");
  await expectNoMoreFeed(rig);
  rig.client.close();
});

test("all level opens a run card at run_start and updates it in place at run_end", async () => {
  const rig = await feedRig();
  await rig.client.request("session/set_config_option", {
    sessionId: rig.sessionId,
    optionId: "feed",
    value: "all",
  });
  appendEvents(rig, [
    { type: "run_start", source: "feature", run: 9, ts: 1_700_000_000_111 },
    { type: "run_end", source: "feature", run: 9, result: "changed", summary: "ok" },
    { type: "run_start", source: "bugfix", run: 2, ts: 1_700_000_000_222 },
    { type: "run_end", source: "bugfix", run: 2, result: "error", error: "bad" },
  ]);
  const notes = await feedNotifications(rig, 4);
  const opens = notes.filter((n) => n.update.sessionUpdate === "tool_call");
  const updates = notes.filter((n) => n.update.sessionUpdate === "tool_call_update");
  assert.equal(opens.length, 2);
  assert.equal(updates.length, 2);
  assert.equal(opens[0]!.update.status, "in_progress");
  assert.equal(opens[0]!.update.toolCallId, "run:feature#9@1700000000111");
  assert.equal(updates[0]!.update.toolCallId, "run:feature#9@1700000000111", "the card updates in place");
  assert.equal(updates[0]!.update.status, "completed");
  assert.match(updates[0]!.update.title ?? "", /run #9 merged — ok/);
  assert.equal(updates[1]!.update.status, "failed");
  assert.match(updates[1]!.update.title ?? "", /run #2 error — bad/);
  await expectNoMoreFeed(rig);
  rig.client.close();
});

test("the tail starts at the log's end — history written before open is not replayed", async () => {
  const root = tmpdir("acp-feed-");
  fs.mkdirSync(path.join(root, ".tumwater", "log"), { recursive: true });
  const eventsFile = path.join(root, ".tumwater", "log", "events.jsonl");
  fs.writeFileSync(
    eventsFile,
    `${JSON.stringify({ ts: 1, source: "tumwater", type: "merged", commit: "old1", summary: "old" })}\n` +
      `${JSON.stringify({ ts: 2, source: "tumwater", type: "team_paused" })}\n`,
  );
  fs.writeFileSync(path.join(root, "tumwater.json"), "{}\n");
  const client = runningTeamServerRig(root, "tw-feed-1", runningTeamSessionOpen(root, "nothing to launch"));
  const result = (await client.request("session/new", { cwd: root })) as { sessionId: string };
  // Consume the open's three updates (title, greeting, command table) so the assertion counts
  // only feed updates past the open.
  await sessionUpdates(client, 3);
  // Let several poll cycles pass: the two pre-open events must never surface.
  await sleep(120);
  assert.equal(client.notifications.length, 3, "no feed updates for pre-open history");
  client.close();
  assert.ok(result.sessionId);
});

test("a rotation mid-tail loses nothing: the unread tail is drained from the archive", async () => {
  const rig = await feedRig();
  // Write one event, then rotate before the next poll: the rename leaves it in events.jsonl.1,
  // and the follow must drain it there before reading the fresh log.
  fs.appendFileSync(rig.eventsFile, `${JSON.stringify({ ts: 1, source: "tumwater", type: "merged", commit: "aaa111", summary: "first" })}\n`);
  fs.renameSync(rig.eventsFile, `${rig.eventsFile}.1`);
  fs.writeFileSync(rig.eventsFile, "");
  fs.appendFileSync(rig.eventsFile, `${JSON.stringify({ ts: 2, source: "tumwater", type: "merged", commit: "bbb222", summary: "second" })}\n`);
  const notes = await feedNotifications(rig, 2);
  const titles = notes.map((n) => n.update.title ?? text(n));
  assert.ok(titles.some((t) => t.includes("first")), `the drained tail event is missing: ${JSON.stringify(titles)}`);
  assert.ok(titles.some((t) => t.includes("second")), `the post-rotation event is missing: ${JSON.stringify(titles)}`);
  rig.client.close();
});

test("the burst cap folds the excess into one 'N more events — /status' message", async () => {
  const rig = await feedRig();
  const events = Array.from({ length: 25 }, (_, i) => ({
    type: "merged",
    commit: `sha${String(i).padStart(4, "0")}`,
    summary: `change ${i}`,
  }));
  appendEvents(rig, events);
  const notes = await feedNotifications(rig, 21);
  const cards = notes.filter((n) => n.update.sessionUpdate === "tool_call");
  assert.equal(cards.length, 20, "at most 20 cards ride the burst");
  const folds = notes.filter((n) => n.update.sessionUpdate === "agent_message_chunk");
  assert.equal(folds.length, 1);
  assert.match(text(folds[0]!), /5 more events — \/status/);
  await expectNoMoreFeed(rig);
  rig.client.close();
});

test("a pause marker written by another process sends current_mode_update", async () => {
  const rig = await feedRig();
  fs.writeFileSync(path.join(rig.root, ".tumwater", "paused.json"), JSON.stringify({ at: Date.now() }));
  const notes = await feedNotifications(rig, 1);
  assert.equal(notes[0]!.update.sessionUpdate, "current_mode_update");
  assert.equal(notes[0]!.update.currentModeId, "paused");
  rig.client.close();
});

test("session/set_config_option switches the level live and refuses bad input", async () => {
  const rig = await feedRig();
  // Default level is merges: a merge shows.
  appendEvents(rig, [{ type: "merged", commit: "ccc333", summary: "one" }]);
  await feedNotifications(rig, 1);
  // Switch to quiet: merges go quiet, team state still shows.
  await rig.client.request("session/set_config_option", {
    sessionId: rig.sessionId,
    optionId: "feed",
    value: "quiet",
  });
  const mark = rig.client.notifications.length;
  appendEvents(rig, [
    { type: "merged", commit: "ddd444", summary: "two" },
    { type: "team_resumed" },
  ]);
  const deadline = Date.now() + 3000;
  while (rig.client.notifications.length <= mark && Date.now() <= deadline) {
    await sleep(5);
  }
  const after = rig.client.notifications.slice(mark).map((n) => n.params as AcpUpdateNote);
  assert.ok(after.length >= 1, "the team_resumed message arrived");
  assert.equal(text(after[after.length - 1]!), "team resumed — roles run again");
  assert.ok(
    !after.some((n) => n.update.sessionUpdate === "tool_call"),
    "the merged event after the switch is not shown",
  );
  await expectNoMoreFeed(rig);
  // Bad inputs are refused.
  await assert.rejects(
    rig.client.request("session/set_config_option", { sessionId: rig.sessionId, optionId: "feed", value: "loud" }),
    /unknown feed level/,
  );
  await assert.rejects(
    rig.client.request("session/set_config_option", { sessionId: rig.sessionId, optionId: "nope", value: "quiet" }),
    /unknown config option/,
  );
  await assert.rejects(
    rig.client.request("session/set_config_option", { sessionId: "tw-nope", optionId: "feed", value: "quiet" }),
    /unknown session/,
  );
  rig.client.close();
});

test("the plugin's card classification is the feed's: the same events yield the same merges-level cards", async () => {
  // Part 8/13's acceptance criterion: a card line `paseo watch` emits must equal the card an ACP
  // session with the cards flag sends for the same event (same id, kind, data). This compares the
  // two production paths — the feed with a card sink against the classifier the watcher uses —
  // so a divergence in either breaks the test, not merely the absence of one.
  const root = tmpdir("acp-feed-parity-");
  fs.mkdirSync(path.join(root, ".tumwater", "log"), { recursive: true });
  const eventsFile = path.join(root, ".tumwater", "log", "events.jsonl");
  fs.writeFileSync(eventsFile, "");
  const feedCards: unknown[] = [];
  const feed = startActivityFeed({
    root,
    send: () => undefined,
    sendCard: (card) => { feedCards.push(card); },
    readMode: () => "running",
    intervalMs: 5,
  });
  try {
    // Let the feed seed at the log's end first, so the appended events land in the follow tail.
    await sleep(50);
    const events = [
      { ts: 1_700_000_000_001, source: "feature", type: "merged", commit: "abc123def", summary: "fix bug" },
      { ts: 1_700_000_000_002, source: "bugfix", type: "run_end", run: 3, result: "error", error: "crash" },
      { ts: 1_700_000_000_003, source: "system", type: "team_paused", reason: "maintenance" },
      { ts: 1_700_000_000_004, source: "feature", type: "question_posted", question: "Should we rename?", position: 2 },
      { ts: 1_700_000_000_005, source: "director", type: "run_end", run: 1, result: "merged", summary: "done" },
      // A successful non-director run end yields no card on either path.
      { ts: 1_700_000_000_006, source: "feature", type: "run_end", run: 7, result: "merged" },
    ];
    fs.appendFileSync(eventsFile, `${events.map((e) => JSON.stringify(e)).join("\n")}\n`);
    for (let attempt = 0; feedCards.length < 5 && attempt < 600; attempt += 1) {
      await sleep(5);
    }
    // Let any further (wrong) card land before the equality check.
    await sleep(100);
    const expected = events.flatMap((ev) => watchCardsForEvent(ev as HarnessEvent));
    assert.equal(expected.length, 5, "the classifier itself yields the five merges-level cards");
    assert.deepEqual(feedCards, expected, "the ACP feed's cards equal the watcher's cards, same order");
  } finally {
    feed.stop();
  }
});

test("the open-run map is bounded: a run that dies without a run_end cannot grow it without limit", async () => {
  // The fault: a run killed before it logs run_end (a SIGKILL'd generation, the crash-loop
  // guard's exit) leaks its openRuns entry forever in a session that can live weeks. The fix
  // bounds the map at OPEN_RUNS_MAX, evicting the oldest-inserted entry; an evicted run's
  // run_end then closes through the never-opened card id (run:source#n@end-ts), the same
  // degrade a run the feed joined mid-flight shows.
  const root = tmpdir("acp-feed-openruns-");
  fs.mkdirSync(path.join(root, ".tumwater", "log"), { recursive: true });
  const eventsFile = path.join(root, ".tumwater", "log", "events.jsonl");
  fs.writeFileSync(eventsFile, "");
  interface SentFrame {
    [key: string]: unknown;
    sessionUpdate: string;
    toolCallId?: string;
    status?: string;
    content?: { type: string; text: string };
  }
  const updates: SentFrame[] = [];
  // The burst cap's clock, frozen: the 129-event batch fills the cap's window, so the run_ends
  // ride a later batch only after the clock jumps past FEED_BURST_WINDOW_MS.
  let clock = 1_700_000_000_000;
  const feed = startActivityFeed({
    root,
    send: (update) => { updates.push(update as SentFrame); },
    readMode: () => "running",
    intervalMs: 5,
    now: () => clock,
  });
  try {
    feed.setLevel("all");
    // Let the feed seed at the log's end so the appended events land in the follow tail.
    await sleep(50);
    const openTs = (run: number): number => 1_700_000_100_000 + run;
    const endTs = (run: number): number => 1_700_000_900_000 + run;
    const opens = Array.from({ length: OPEN_RUNS_MAX + 1 }, (_, i) => ({
      ts: openTs(i + 1), source: "feature", type: "run_start", run: i + 1,
    }));
    fs.appendFileSync(eventsFile, `${opens.map((e) => JSON.stringify(e)).join("\n")}\n`);
    // Wait for the batch to be processed: the fold message lands once the cap folds the excess.
    let processed = false;
    for (let attempt = 0; !processed && attempt < 600; attempt += 1) {
      processed = updates.some(
        (u) => u.sessionUpdate === "agent_message_chunk" && (u.content?.text ?? "").includes("more events"),
      );
      if (!processed) await sleep(5);
    }
    assert.ok(processed, "the run_start batch was delivered (fold message seen)");
    // Run 1 was opened (the first entries ride under the cap); run 129's insert evicted it.
    assert.ok(
      updates.some((u) => u.sessionUpdate === "tool_call" && u.toolCallId === `run:feature#1@${openTs(1)}` && u.status === "in_progress"),
      "run 1 opened in place first",
    );
    clock += FEED_BURST_WINDOW_MS + 1_000;
    fs.appendFileSync(eventsFile, `${[
      { ts: endTs(1), source: "feature", type: "run_end", run: 1, result: "changed", summary: "ok" },
      { ts: endTs(2), source: "feature", type: "run_end", run: 2, result: "changed", summary: "ok" },
    ].map((e) => JSON.stringify(e)).join("\n")}\n`);
    let closed = false;
    for (let attempt = 0; !closed && attempt < 600; attempt += 1) {
      closed = updates.some((u) => u.sessionUpdate === "tool_call_update" && u.toolCallId === `run:feature#2@${openTs(2)}`);
      if (!closed) await sleep(5);
    }
    assert.ok(closed, "the run_end batch was delivered");
    // Run 2 is still tracked: its end updates the card the feed opened.
    assert.ok(
      updates.some((u) => u.sessionUpdate === "tool_call_update" && u.toolCallId === `run:feature#2@${openTs(2)}` && u.status === "completed"),
      "a tracked run closes under its own open id",
    );
    // Run 1 was evicted: its end falls back to the never-opened card id, never its open id.
    assert.ok(
      updates.some((u) => u.sessionUpdate === "tool_call_update" && u.toolCallId === `run:feature#1@${endTs(1)}` && u.status === "completed"),
      "the evicted run closes under the fallback card id",
    );
    assert.ok(
      !updates.some((u) => u.sessionUpdate === "tool_call_update" && u.toolCallId === `run:feature#1@${openTs(1)}`),
      "the evicted run never updates its stale open card",
    );
  } finally {
    feed.stop();
  }
});
