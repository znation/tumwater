/** The checkout registry and watch-line behaviour (plans/paseo-plugin.md part 3b/13): the
 * plugin's memory of team checkouts, one `tumwater paseo watch` child per watchable one, and
 * what happens to the lines those children print — notify lines to the notification channel
 * with the checkout's latest Tumwater agent as the open target, cursor lines into the
 * document's `lastTs`, a `none` state dropping the checkout and stopping its child, cleanup
 * terminating every child. The registry runs on fakes (a state map, a recording spawn, a
 * collecting notify, a fake timer), so nothing here spawns a process or waits on a timer. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  createCheckoutRegistry,
  isWatchableState,
  type AgentOpenFields,
  type CheckoutRegistry,
  type WatchSpawn,
} from "../paseo-plugin/server/checkouts.js";
import {
  loadCheckoutsDocument,
  parseCheckoutsDocument,
  serializeCheckoutsDocument,
  emptyCheckoutsDocument,
  saveCheckoutsDocument,
  type CheckoutsDocument,
} from "../paseo-plugin/shared/settings.js";
import {
  parseWatchLine,
  restartDelayMs,
  watchNotificationInput,
  WATCH_RESTART_MAX_MS,
  type WatchNotificationInput,
} from "../paseo-plugin/shared/watch-lines.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { dieMidWrite, failRenameSyncOn } from "./helpers/fs-faults.js";

interface FakeTimer {
  fn: () => void;
  delayMs: number;
  cancelled: boolean;
}

interface Fake {
  registry: CheckoutRegistry;
  spawns: WatchSpawn[];
  notifications: WatchNotificationInput[];
  logs: string[];
  timers: FakeTimer[];
  stopped: string[];
  states: Map<string, string>;
  file: string;
  /** Every card append the registry made: the agent id and the card, in order. */
  cards: Array<{ agentId: string; card: unknown }>;
}

function fake(states: Map<string, string>): Fake {
  const spawns: WatchSpawn[] = [];
  const notifications: WatchNotificationInput[] = [];
  const logs: string[] = [];
  const timers: FakeTimer[] = [];
  const stopped: string[] = [];
  const cards: Array<{ agentId: string; card: unknown }> = [];
  const file = path.join(tmpdir("paseo-plugin-checkouts-"), "checkouts.json");
  const registry = createCheckoutRegistry({
    status: async (cwd) => {
      const state = states.get(cwd);
      return state === undefined ? undefined : { state, toplevel: null };
    },
    spawnWatch: (spawn) => {
      spawns.push(spawn);
      return {
        stop: async () => {
          stopped.push(spawn.cwd);
        },
      };
    },
    notify: async (input) => {
      notifications.push(input);
      return { status: "sent" };
    },
    log: (message) => {
      logs.push(message);
    },
    file,
    schedule: (fn, delayMs) => {
      const timer: FakeTimer = { fn, delayMs, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
    appendCard: async (agentId, card) => {
      cards.push({ agentId, card });
    },
  });
  return { registry, spawns, notifications, logs, timers, stopped, states, file, cards };
}

function agentOpen(cwd: string, agentId: string, provider = "tumwater", workspaceId: string | null = null): AgentOpenFields {
  return { cwd, agentId, provider, workspaceId };
}

function readDoc(file: string): CheckoutsDocument {
  return JSON.parse(fs.readFileSync(file, "utf8")) as CheckoutsDocument;
}

async function waitFor(check: () => boolean, what: string): Promise<void> {
  for (let attempt = 0; attempt < 500; attempt += 1) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  assert.fail(`timed out waiting for ${what}`);
}

function only<T>(list: readonly T[], what: string): T {
  assert.equal(list.length, 1, `want one ${what}, saw ${list.length}`);
  return list[0] as T;
}

function at<T>(list: readonly T[], index: number, what: string): T {
  const item = list[index];
  assert.ok(item !== undefined, `want ${what} at ${index}`);
  return item;
}

/** The most recently scheduled timer — the one a just-reported exit armed. */
function lastTimer(f: Fake): FakeTimer {
  const timer = f.timers[f.timers.length - 1];
  assert.ok(timer !== undefined, "want a scheduled restart timer");
  assert.equal(timer.cancelled, false);
  return timer;
}

test("opening a tumwater-provider agent in a team checkout records it and spawns one watch child", async () => {
  const f = fake(new Map([["/repo", "running"]]));
  assert.equal(f.registry.handleAgentOpen(agentOpen("/repo", "agent-1", "tumwater", "ws-1")), undefined);
  await waitFor(() => f.spawns.length === 1, "the watch child");
  await waitFor(() => fs.existsSync(f.file), "the document");
  const spawn = only(f.spawns, "watch child");
  assert.equal(spawn.cwd, "/repo");
  assert.equal(spawn.sinceIso, undefined);
  const doc = readDoc(f.file);
  assert.deepEqual(doc.checkouts, [{ cwd: "/repo", workspaceId: "ws-1", tumwaterAgentIds: ["agent-1"] }]);
  spawn.onStderr("a warning\n");
  assert.ok(f.logs.some((line) => line.includes("tumwater watch /repo: a warning")));
});

test("a second tumwater agent on the checkout joins the record without a second child", async () => {
  const f = fake(new Map([["/repo", "running"]]));
  f.registry.handleAgentOpen(agentOpen("/repo", "agent-1"));
  await waitFor(() => f.spawns.length === 1, "the first child");
  await f.registry.remember("/repo", { tumwaterAgentId: "agent-2" });
  assert.equal(f.spawns.length, 1);
  const doc = readDoc(f.file);
  assert.deepEqual(doc.checkouts[0]?.tumwaterAgentIds, ["agent-1", "agent-2"]);
});

test("card lines append only to closed tumwater agents, never while one is live", async () => {
  const f = fake(new Map([["/repo", "running"]]));
  f.registry.handleAgentOpen(agentOpen("/repo", "agent-1", "tumwater", "ws-1"));
  await waitFor(() => f.spawns.length === 1, "the watch child");
  const spawn = only(f.spawns, "watch child");
  const card = { id: "merge:abc123def@1000", kind: "tumwater-merge", version: 1, data: { sha: "abc123def" } };
  // The agent is live (opened, never closed): a card line appends to nobody.
  spawn.onLine(JSON.stringify({ kind: "card", card }));
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(f.cards.length, 0, "a live agent's timeline receives nothing");
  // The agent closes: now the card appends to its timeline.
  f.registry.handleAgentClose({ agentId: "agent-1", cwd: "/repo", provider: "tumwater" });
  spawn.onLine(JSON.stringify({ kind: "card", card }));
  await waitFor(() => f.cards.length === 1, "the appended card");
  assert.equal(f.cards[0]?.agentId, "agent-1");
  assert.deepEqual(f.cards[0]?.card, card);
});

test("a notify line reaches the notification channel with the checkout's latest tumwater agent as open", async () => {
  const f = fake(new Map([["/repo", "running"]]));
  f.registry.handleAgentOpen(agentOpen("/repo", "agent-1"));
  await waitFor(() => f.spawns.length === 1, "the watch child");
  await f.registry.remember("/repo", { tumwaterAgentId: "agent-2" });
  const spawn = only(f.spawns, "watch child");
  spawn.onLine(
    JSON.stringify({
      kind: "notify",
      type: "question_posted",
      title: "Tumwater · p: a question",
      body: "the question's line",
      key: "question_posted:abc:1733000000000",
    }),
  );
  await waitFor(() => f.notifications.length === 1, "the notification");
  assert.deepEqual(f.notifications[0], {
    title: "Tumwater · p: a question",
    body: "the question's line",
    key: "question_posted:abc:1733000000000",
    open: { type: "agent", agentId: "agent-2" },
  });
});

test("a notify line opens the workspace when no tumwater agent was seen, and nothing when neither", async () => {
  const withWorkspace = fake(new Map([["/repo", "running"]]));
  withWorkspace.registry.handleAgentOpen(agentOpen("/repo", "claude-agent", "claude-code", "ws-9"));
  await waitFor(() => withWorkspace.spawns.length === 1, "the watch child");
  assert.deepEqual(readDoc(withWorkspace.file).checkouts[0]?.tumwaterAgentIds, []);
  only(withWorkspace.spawns, "watch child").onLine(JSON.stringify({ kind: "notify", type: "t", title: "T", body: "B" }));
  await waitFor(() => withWorkspace.notifications.length === 1, "the notification");
  assert.deepEqual(withWorkspace.notifications[0], {
    title: "T",
    body: "B",
    open: { type: "workspace", workspaceId: "ws-9" },
  });

  const bare = fake(new Map([["/repo", "running"]]));
  await bare.registry.remember("/repo");
  only(bare.spawns, "watch child").onLine(JSON.stringify({ kind: "notify", type: "t", title: "T", body: "B" }));
  await waitFor(() => bare.notifications.length === 1, "the notification");
  assert.equal(bare.notifications[0]?.open, undefined);
});

test("a cursor line updates lastTs in the document, monotonic, and a restart resumes from it", async () => {
  const f = fake(new Map([["/repo", "running"]]));
  await f.registry.remember("/repo");
  const first = only(f.spawns, "watch child");
  first.onLine(JSON.stringify({ kind: "cursor", ts: 1_733_000_000_000 }));
  assert.equal(readDoc(f.file).checkouts[0]?.lastTs, 1_733_000_000_000);
  first.onLine(JSON.stringify({ kind: "cursor", ts: 1_732_000_000_000 }));
  assert.equal(readDoc(f.file).checkouts[0]?.lastTs, 1_733_000_000_000);
  first.onExit(100, 1);
  assert.equal(lastTimer(f).delayMs, 5_000);
  lastTimer(f).fn();
  const second = at(f.spawns, 1, "the restarted watch child");
  assert.equal(second.sinceIso, new Date(1_733_000_000_000).toISOString());
});

test("a spawn that throws arms the restart backoff instead of abandoning the session", async () => {
  const timers: FakeTimer[] = [];
  const logs: string[] = [];
  let attempts = 0;
  const registry = createCheckoutRegistry({
    status: async () => ({ state: "running", toplevel: null }),
    spawnWatch: () => {
      attempts += 1;
      if (attempts === 1) throw new Error("spawn failed");
      return { stop: async () => undefined };
    },
    notify: async () => undefined,
    log: (message) => {
      logs.push(message);
    },
    file: path.join(tmpdir("paseo-plugin-checkouts-"), "checkouts.json"),
    schedule: (fn, delayMs) => {
      const timer: FakeTimer = { fn, delayMs, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
    appendCard: async () => undefined,
  });
  await registry.remember("/repo");
  assert.equal(attempts, 1);
  assert.ok(logs.some((line) => line.includes("could not start the watch child")));
  assert.equal(timers.length, 1, "the failed spawn arms exactly one restart");
  assert.equal(timers[0]?.delayMs, 5_000);
  timers[0]?.fn();
  assert.equal(attempts, 2, "the retry launches the child");
  assert.equal(timers.length, 1, "the successful retry arms no further restart");
});

test("the restart backoff doubles while the child keeps dying fast and a healthy run resets it", async () => {
  const f = fake(new Map([["/repo", "running"]]));
  await f.registry.remember("/repo");
  f.spawns[0]?.onExit(100, 1);
  assert.equal(lastTimer(f).delayMs, 5_000);
  lastTimer(f).fn();
  f.spawns[1]?.onExit(100, 1);
  assert.equal(lastTimer(f).delayMs, 10_000);
  lastTimer(f).fn();
  f.spawns[2]?.onExit(70_000, 1);
  assert.equal(lastTimer(f).delayMs, 5_000);
  assert.equal(restartDelayMs(1), 5_000);
  assert.equal(restartDelayMs(6), 160_000);
  assert.equal(restartDelayMs(8), WATCH_RESTART_MAX_MS);
});

test("a checkout whose state turns none is dropped and its child stopped", async () => {
  const f = fake(new Map([["/repo", "running"]]));
  await f.registry.remember("/repo");
  assert.equal(f.spawns.length, 1);
  f.states.set("/repo", "none");
  await f.registry.remember("/repo");
  assert.deepEqual(readDoc(f.file).checkouts, []);
  assert.deepEqual(f.stopped, ["/repo"]);
});

test("start drops remembered none checkouts and watches running, restarting and down ones", async () => {
  const file = path.join(tmpdir("paseo-plugin-checkouts-"), "checkouts.json");
  fs.writeFileSync(
    file,
    JSON.stringify({
      version: 1,
      checkouts: [
        { cwd: "/a", tumwaterAgentIds: [] },
        { cwd: "/b", tumwaterAgentIds: [] },
        { cwd: "/c", tumwaterAgentIds: [] },
        { cwd: "/d", tumwaterAgentIds: [] },
        { cwd: "/gone", tumwaterAgentIds: [] },
      ],
    }),
  );
  const states = new Map([
    ["/a", "running"],
    ["/b", "restarting"],
    ["/c", "down"],
    ["/d", "elsewhere"],
    ["/gone", "none"],
  ]);
  const f = fake(states);
  // Rebuild the registry over the preloaded file: the fake's own file is unused.
  const registry = createCheckoutRegistry({
    status: async (cwd) => {
      const state = states.get(cwd);
      return state === undefined ? undefined : { state, toplevel: null };
    },
    spawnWatch: (spawn) => {
      f.spawns.push(spawn);
      return { stop: async () => void f.stopped.push(spawn.cwd) };
    },
    notify: async (input) => void f.notifications.push(input),
    log: (message) => void f.logs.push(message),
    file,
    schedule: (fn, delayMs) => {
      const timer = { fn, delayMs, cancelled: false };
      f.timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
    appendCard: async () => undefined,
  });
  await registry.start();
  assert.deepEqual(
    f.spawns.map((spawn) => spawn.cwd),
    ["/a", "/b", "/c"],
  );
  const doc = readDoc(file);
  assert.deepEqual(
    doc.checkouts.map((record) => record.cwd),
    ["/a", "/b", "/c", "/d"],
  );
});

test("plugin cleanup terminates every watch child and a late hook spawns nothing", async () => {
  const f = fake(
    new Map([
      ["/one", "running"],
      ["/two", "restarting"],
    ]),
  );
  await f.registry.remember("/one");
  await f.registry.remember("/two");
  assert.equal(f.spawns.length, 2);
  await f.registry.stop();
  assert.deepEqual(f.stopped, ["/one", "/two"]);
  f.registry.handleAgentOpen(agentOpen("/two", "agent-late"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(f.spawns.length, 2);
  assert.deepEqual(
    readDoc(f.file).checkouts.map((record) => record.cwd),
    ["/one", "/two"],
  );
});

test("parseWatchLine keeps notify, cursor and card lines and drops the rest", () => {
  assert.equal(parseWatchLine("not json"), null);
  assert.equal(parseWatchLine(JSON.stringify({ kind: "summary", held: 3 })), null);
  assert.notEqual(parseWatchLine(JSON.stringify({ kind: "notify", body: "B", title: "T" })), null);
  assert.equal(parseWatchLine(JSON.stringify({ kind: "notify", title: "T" })), null);
  assert.equal(parseWatchLine(JSON.stringify({ kind: "cursor", ts: "x" })), null);
  assert.deepEqual(parseWatchLine(JSON.stringify({ kind: "cursor", ts: 42 })), { kind: "cursor", ts: 42 });
  assert.deepEqual(
    parseWatchLine(JSON.stringify({ kind: "card", card: { id: "c1" } })),
    { kind: "card", card: { id: "c1" } },
  );
});

test("watchNotificationInput resolves the open target from the record", () => {
  const base = { kind: "notify", type: "t", title: "T", body: "B" } as const;
  assert.deepEqual(watchNotificationInput(base, { cwd: "/r", tumwaterAgentIds: ["a1", "a2"] }), {
    title: "T",
    body: "B",
    open: { type: "agent", agentId: "a2" },
  });
  assert.deepEqual(watchNotificationInput(base, { cwd: "/r", tumwaterAgentIds: [], workspaceId: "w" }), {
    title: "T",
    body: "B",
    open: { type: "workspace", workspaceId: "w" },
  });
  assert.deepEqual(watchNotificationInput(base, { cwd: "/r", tumwaterAgentIds: [] }), { title: "T", body: "B" });
});

test("the checkouts document reads a missing or malformed file as empty and round-trips", () => {
  const dir = tmpdir("paseo-plugin-checkouts-");
  const missing = path.join(dir, "nope.json");
  assert.deepEqual(loadCheckoutsDocument(missing), emptyCheckoutsDocument());
  const broken = path.join(dir, "broken.json");
  fs.writeFileSync(broken, "{ not json");
  assert.deepEqual(loadCheckoutsDocument(broken), emptyCheckoutsDocument());
  assert.deepEqual(parseCheckoutsDocument({ version: 2, checkouts: [] }), emptyCheckoutsDocument());
  assert.deepEqual(parseCheckoutsDocument({ version: 1, checkouts: [null, { tumwaterAgentIds: [] }] }), emptyCheckoutsDocument());
  const doc: CheckoutsDocument = {
    version: 1,
    checkouts: [{ cwd: "/r", workspaceId: "w", tumwaterAgentIds: ["a"], lastTs: 5 }],
  };
  assert.deepEqual(parseCheckoutsDocument(JSON.parse(serializeCheckoutsDocument(doc))), doc);
});

test("a kill landing mid-save leaves the previous document whole and no tmp remnant", () => {
  const dir = tmpdir("paseo-plugin-checkouts-");
  const file = path.join(dir, "checkouts.json");
  const doc: CheckoutsDocument = {
    version: 1,
    checkouts: [{ cwd: "/r", tumwaterAgentIds: ["a"], lastTs: 5 }],
  };
  saveCheckoutsDocument(file, doc);
  // The killed write lands its 10-byte prefix on whatever destination the writer chose and
  // throws as if the process died there: a plain overwrite truncates the target, so the loader
  // would read the empty document; the tmp+rename writer loses only its tmp.
  const undo = dieMidWrite();
  try {
    assert.throws(() => saveCheckoutsDocument(file, emptyCheckoutsDocument()), /killed mid-write/);
  } finally {
    undo();
  }
  assert.deepEqual(loadCheckoutsDocument(file), doc, "the saved document survives a mid-write kill");
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.includes(".tmp-")), []);
});

test("a failed rename rethrows and leaves the previous document and no tmp remnant", () => {
  const dir = tmpdir("paseo-plugin-checkouts-");
  const file = path.join(dir, "checkouts.json");
  const doc: CheckoutsDocument = { version: 1, checkouts: [{ cwd: "/r", tumwaterAgentIds: [] }] };
  saveCheckoutsDocument(file, doc);
  const undo = failRenameSyncOn(file, "boom");
  try {
    assert.throws(() => saveCheckoutsDocument(file, emptyCheckoutsDocument()), /boom/);
  } finally {
    undo();
  }
  assert.deepEqual(loadCheckoutsDocument(file), doc, "the failed save leaves the target whole");
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.includes(".tmp-")), []);
});

test("isWatchableState covers running, restarting and down only", () => {
  assert.equal(isWatchableState("running"), true);
  assert.equal(isWatchableState("restarting"), true);
  assert.equal(isWatchableState("down"), true);
  assert.equal(isWatchableState("none"), false);
  assert.equal(isWatchableState("uninitialized"), false);
  assert.equal(isWatchableState("elsewhere"), false);
});
