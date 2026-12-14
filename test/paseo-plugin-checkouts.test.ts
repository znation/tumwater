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
import os from "node:os";
import path from "node:path";
import {
  createCheckoutRegistry,
  isWatchableState,
  type AgentOpenFields,
  type CheckoutEnv,
  type CheckoutRegistry,
  type WatchSpawn,
} from "../paseo-plugin/server/checkouts.js";
import {
  parseCheckoutsDocument,
  serializeCheckoutsDocument,
  emptyCheckoutsDocument,
  type CheckoutsDocument,
} from "../paseo-plugin/shared/settings.js";
import {
  defaultCheckoutsFile,
  loadCheckoutsDocument,
  saveCheckoutsDocument,
} from "../paseo-plugin/server/settings-file.js";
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

function fake(states: Map<string, string>, overrides: Partial<CheckoutEnv> = {}): Fake {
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
    ...overrides,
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

test("workspace.create.after remembers the new workspace's checkout with its id and one watch child", async () => {
  const f = fake(new Map([["/repo", "running"]]));
  // The hook is fire-and-forget like agent.open.before: it returns undefined, never a promise.
  assert.equal(f.registry.handleWorkspaceCreate({ id: "ws-1", cwd: "/repo" }), undefined);
  await waitFor(() => f.spawns.length === 1, "the watch child");
  await waitFor(() => fs.existsSync(f.file), "the document");
  assert.equal(only(f.spawns, "watch child").cwd, "/repo");
  assert.deepEqual(readDoc(f.file).checkouts, [{ cwd: "/repo", workspaceId: "ws-1", tumwaterAgentIds: [] }]);
});

test("a checkout remembered by workspace.create.after opens its workspace on a notify line", async () => {
  const f = fake(new Map([["/repo", "running"]]));
  f.registry.handleWorkspaceCreate({ id: "ws-1", cwd: "/repo" });
  await waitFor(() => f.spawns.length === 1, "the watch child");
  only(f.spawns, "watch child").onLine(JSON.stringify({ kind: "notify", type: "t", title: "T", body: "B" }));
  await waitFor(() => f.notifications.length === 1, "the notification");
  // No tumwater agent was ever seen, so the notify line's open target is the workspace the
  // hook recorded — the id it passes is what sends the operator to the right workspace.
  assert.deepEqual(f.notifications[0], { title: "T", body: "B", open: { type: "workspace", workspaceId: "ws-1" } });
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

test("a cursor line with a past-Date-range stamp reads as absent, and the restart resumes without one", async () => {
  const f = fake(new Map([["/repo", "running"]]));
  await f.registry.remember("/repo");
  const first = only(f.spawns, "watch child");
  // 1e16 is finite, so the old guard kept it as lastTs — then launch's
  // new Date(1e16).toISOString() threw a RangeError inside the restart timer, an uncaught
  // exception in the host. A stamp outside JS Date's range reads as absent, never kept.
  first.onLine(JSON.stringify({ kind: "cursor", ts: 1e16 }));
  assert.equal(readDoc(f.file).checkouts[0]?.lastTs, undefined);
  first.onExit(100, 1);
  lastTimer(f).fn();
  assert.equal(at(f.spawns, 1, "the restarted watch child").sinceIso, undefined);
  // A valid stamp still records and still anchors the next resume.
  at(f.spawns, 1, "the restarted watch child").onLine(
    JSON.stringify({ kind: "cursor", ts: 1_733_000_000 }),
  );
  assert.equal(readDoc(f.file).checkouts[0]?.lastTs, 1_733_000_000);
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

test("a status toplevel rekeys the record, the watch child and the none drop to the repository root", async () => {
  // The fake's default status answers toplevel null; this registry's status answers a toplevel,
  // so every step must key on the toplevel, not the queried cwd (a subdirectory of the repo).
  const states = new Map<string, string>([["/repo/sub", "running"]]);
  const f = fake(states, {
    status: async (cwd) => {
      const state = states.get(cwd);
      return state === undefined ? undefined : { state, toplevel: "/repo-root" };
    },
  });
  await f.registry.remember("/repo/sub");
  assert.deepEqual(readDoc(f.file).checkouts, [{ cwd: "/repo-root", tumwaterAgentIds: [] }]);
  assert.deepEqual(
    f.spawns.map((spawn) => spawn.cwd),
    ["/repo-root"],
  );

  // A second subdirectory of the same repository shares the toplevel-keyed record and child.
  states.set("/repo/other", "running");
  await f.registry.remember("/repo/other");
  assert.equal(readDoc(f.file).checkouts.length, 1);
  assert.equal(f.spawns.length, 1);

  // A none answer at the subdirectory drops the toplevel-keyed record and stops its child.
  states.set("/repo/sub", "none");
  await f.registry.remember("/repo/sub");
  assert.deepEqual(readDoc(f.file).checkouts, []);
  assert.deepEqual(f.stopped, ["/repo-root"]);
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

test("stop cancels a pending restart, and a timer that fires anyway spawns no child", async () => {
  const f = fake(new Map([["/repo", "running"]]));
  await f.registry.remember("/repo");
  only(f.spawns, "watch child").onExit(100, 1); // a fast death arms the 5 s restart
  const timer = lastTimer(f);
  assert.equal(timer.delayMs, 5_000);
  await f.registry.stop();
  assert.equal(timer.cancelled, true, "stop cancels the pending restart timer");
  timer.fn(); // the real timer can still fire once; it must not resurrect the watcher
  assert.equal(f.spawns.length, 1, "no child respawns after stop");
});

test("a child that exits after stop arms no restart", async () => {
  const f = fake(new Map([["/repo", "running"]]));
  await f.registry.remember("/repo");
  const child = only(f.spawns, "watch child");
  await f.registry.stop();
  assert.deepEqual(f.stopped, ["/repo"]);
  child.onExit(100, 1); // the stopped child's late exit report
  assert.equal(f.timers.length, 0, "a late exit arms no restart timer");
  assert.equal(f.spawns.length, 1, "no child respawns after stop");
});

// The registry's best-effort failure paths: every environment call that can fail (status,
// notify, appendCard, child.stop, the document save) is wrapped so one failure becomes a
// single log line and the registry keeps serving — these tests inject each failure through
// the fake's overrides (or the fs-fault helpers) and pin the log line the operator reads.

test("a status call that throws is logged, and the checkout stays unremembered", async () => {
  const f = fake(new Map([["/repo", "running"]]), {
    status: async () => {
      throw new Error("tumwater not on PATH");
    },
  });
  // remember never rejects (the interface's contract): the throw becomes one log line, and
  // the checkout is neither recorded nor watched — nothing is persisted for it.
  await f.registry.remember("/repo");
  assert.ok(
    f.logs.some((line) => line === "tumwater paseo status for /repo failed: tumwater not on PATH"),
    `want the status-failure log, saw ${JSON.stringify(f.logs)}`,
  );
  assert.equal(f.spawns.length, 0);
  assert.equal(fs.existsSync(f.file), false, "a failed status persists nothing");
});

test("a status that cannot answer is logged as not remembered and spawns no child", async () => {
  // The env contract: undefined means the CLI could not answer (not installed, contract
  // mismatch, bad directory) — a distinct line from a throw, and no record for the checkout.
  const f = fake(new Map(), { status: async () => undefined });
  await f.registry.remember("/repo");
  assert.ok(
    f.logs.some((line) => line === "tumwater paseo status could not read /repo — the checkout is not remembered"),
    `want the could-not-read log, saw ${JSON.stringify(f.logs)}`,
  );
  assert.equal(f.spawns.length, 0);
  assert.equal(fs.existsSync(f.file), false);
});

test("a rejected notification is logged and the registry keeps serving lines", async () => {
  const f = fake(new Map([["/repo", "running"]]), {
    notify: async () => {
      throw new Error("channel down");
    },
  });
  f.registry.handleAgentOpen(agentOpen("/repo", "agent-1"));
  await waitFor(() => f.spawns.length === 1, "the watch child");
  only(f.spawns, "watch child").onLine(JSON.stringify({ kind: "notify", type: "t", title: "T", body: "B" }));
  await waitFor(
    () => f.logs.some((line) => line === "could not send the notification for /repo: channel down"),
    "the notification-failure log",
  );
  assert.equal(f.notifications.length, 0, "the rejected notification recorded nothing");
  // The catch kept the line handler alive: a later cursor line still lands in the document.
  only(f.spawns, "watch child").onLine(JSON.stringify({ kind: "cursor", ts: 1_733_000_000_000 }));
  assert.equal(readDoc(f.file).checkouts[0]?.lastTs, 1_733_000_000_000);
});

test("a rejected card append is logged per agent and the registry survives", async () => {
  const f = fake(new Map([["/repo", "running"]]), {
    appendCard: async () => {
      throw new Error("timeline full");
    },
  });
  f.registry.handleAgentOpen(agentOpen("/repo", "agent-1"));
  await waitFor(() => f.spawns.length === 1, "the watch child");
  f.registry.handleAgentClose({ agentId: "agent-1", cwd: "/repo", provider: "tumwater" });
  const card = { id: "merge:abc123def@1000", kind: "tumwater-merge", version: 1, data: { sha: "abc123def" } };
  only(f.spawns, "watch child").onLine(JSON.stringify({ kind: "card", card }));
  await waitFor(
    () => f.logs.some((line) => line === "could not append card to agent-1: timeline full"),
    "the card-failure log",
  );
  assert.equal(f.cards.length, 0, "the rejected append recorded nothing");
  // One agent's failed append is not the line handler's death: a later cursor line still lands.
  only(f.spawns, "watch child").onLine(JSON.stringify({ kind: "cursor", ts: 1_733_000_000_000 }));
  assert.equal(readDoc(f.file).checkouts[0]?.lastTs, 1_733_000_000_000);
});

test("a watch child whose stop rejects is logged and the none drop still completes", async () => {
  const f = fake(new Map([["/repo", "running"]]), {
    spawnWatch: () => ({
      stop: async () => {
        throw new Error("kill failed");
      },
    }),
  });
  await f.registry.remember("/repo");
  f.states.set("/repo", "none");
  // The drop persists before the stop, so a rejecting stop cannot leave the record behind —
  // and its failure is one log line, not a rejection out of remember.
  await f.registry.remember("/repo");
  assert.deepEqual(readDoc(f.file).checkouts, []);
  assert.ok(
    f.logs.some((line) => line === "could not stop the watch child for /repo: kill failed"),
    `want the stop-failure log, saw ${JSON.stringify(f.logs)}`,
  );
});

test("a save that throws is logged and later saves still land", async () => {
  const f = fake(new Map([["/repo", "running"]]));
  await f.registry.remember("/repo");
  const spawn = only(f.spawns, "watch child");
  // The document writer's tmp+rename: the first rename fails, so the cursor's persist throws
  // inside handleLine — one log line, the in-memory record still advanced, and the next save lands.
  const undo = failRenameSyncOn(f.file, "boom");
  try {
    spawn.onLine(JSON.stringify({ kind: "cursor", ts: 1_733_000_000_000 }));
    assert.ok(
      f.logs.some((line) => line.startsWith(`could not save ${f.file}: boom`)),
      `want the save-failure log, saw ${JSON.stringify(f.logs)}`,
    );
  } finally {
    undo();
  }
  spawn.onLine(JSON.stringify({ kind: "cursor", ts: 1_733_000_000_001 }));
  assert.equal(readDoc(f.file).checkouts[0]?.lastTs, 1_733_000_000_001);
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

test("parseWatchLine drops JSON scalars and missing or non-finite fields, and keeps the notify key passthrough", () => {
  // JSON scalars parse, but they are not objects the watcher understands
  assert.equal(parseWatchLine("null"), null);
  assert.equal(parseWatchLine("42"), null);
  assert.equal(parseWatchLine('"notify"'), null);
  // cursor: the raw JSON literal 1e999 parses to Infinity, not a stamp (JSON.stringify would
  // write null, so the line must be raw text); 0 is a valid number (not a truthiness check)
  assert.equal(parseWatchLine('{"kind":"cursor","ts":1e999}'), null);
  // A finite stamp past Date's ±8.64e15 range, or negative, reads as absent too — launch turns
  // lastTs into an ISO string, and new Date rejects those stamps with a RangeError
  assert.equal(parseWatchLine('{"kind":"cursor","ts":1e16}'), null);
  assert.equal(parseWatchLine('{"kind":"cursor","ts":-5}'), null);
  assert.deepEqual(parseWatchLine(JSON.stringify({ kind: "cursor", ts: 0 })), { kind: "cursor", ts: 0 });
  // card: the field must be present; null is a present value
  assert.equal(parseWatchLine(JSON.stringify({ kind: "card" })), null);
  assert.deepEqual(parseWatchLine(JSON.stringify({ kind: "card", card: null })), { kind: "card", card: null });
  // notify: type defaults to ""; key passes through only when it is a string
  assert.deepEqual(
    parseWatchLine(JSON.stringify({ kind: "notify", title: "T", body: "B", type: "x", key: "k" })),
    { kind: "notify", type: "x", title: "T", body: "B", key: "k" },
  );
  assert.deepEqual(
    parseWatchLine(JSON.stringify({ kind: "notify", title: "T", body: "B" })),
    { kind: "notify", type: "", title: "T", body: "B" },
  );
  assert.deepEqual(
    parseWatchLine(JSON.stringify({ kind: "notify", title: "T", body: "B", key: 42 })),
    { kind: "notify", type: "", title: "T", body: "B" },
  );
  // notify with a non-string body drops
  assert.equal(parseWatchLine(JSON.stringify({ kind: "notify", title: "T", body: 7 })), null);
});

test("watchNotificationInput passes the notify key through to the send input", () => {
  const line = { kind: "notify", type: "t", title: "T", body: "B", key: "k" } as const;
  assert.deepEqual(watchNotificationInput(line, { cwd: "/r", tumwaterAgentIds: ["a1"] }), {
    title: "T",
    body: "B",
    key: "k",
    open: { type: "agent", agentId: "a1" },
  });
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

test("the checkouts document keeps each record's valid fields and drops bad records individually", () => {
  // parseRecord's contract (settings.ts): a record survives when its cwd is a non-empty
  // string; tumwaterAgentIds keeps its string entries in order (a non-array, or a missing
  // one, reads as the empty list); a wrong-type workspaceId/lastTs drops to absent, and a
  // non-finite lastTs too — JSON's 1e999 parses to Infinity — while lastTs 0 must survive
  // (a truthiness check would drop it). A stamp outside JS Date's ±8.64e15 range, or negative,
  // reads as absent too: new Date rejects those, and launch turns lastTs into an ISO string.
  // parseCheckoutsDocument's contract: records inside a valid list are kept individually,
  // dropping only the ones that do not parse.
  const doc = parseCheckoutsDocument({
    version: 1,
    checkouts: [
      { cwd: "/a", workspaceId: 7, tumwaterAgentIds: ["a1", 42, null, "a2"], lastTs: "5" },
      { cwd: "/b", tumwaterAgentIds: [], lastTs: 1e999 },
      { cwd: "/b2", tumwaterAgentIds: [], lastTs: 1e16 },
      { cwd: "/b3", tumwaterAgentIds: [], lastTs: -5 },
      { cwd: "/c" },
      { cwd: "", tumwaterAgentIds: [] },
      { cwd: 42, tumwaterAgentIds: [] },
      { cwd: "/d", tumwaterAgentIds: ["a3"], lastTs: 0 },
    ],
  });
  assert.deepEqual(doc, {
    version: 1,
    checkouts: [
      { cwd: "/a", tumwaterAgentIds: ["a1", "a2"] },
      { cwd: "/b", tumwaterAgentIds: [] },
      { cwd: "/b2", tumwaterAgentIds: [] },
      { cwd: "/b3", tumwaterAgentIds: [] },
      { cwd: "/c", tumwaterAgentIds: [] },
      { cwd: "/d", tumwaterAgentIds: ["a3"], lastTs: 0 },
    ],
  });
});

test("the checkouts document reads a valid-JSON wrong-shape document as empty and drops non-object records", () => {
  // The loader hands JSON.parse's output straight to parseCheckoutsDocument: a file holding
  // `null`, a number, a string or a boolean is valid JSON but not the document's shape, and
  // must read as the empty one rather than throw — a bad file must never stop the plugin
  // (settings.ts's doc comment). The empty document is version 1 with no checkouts.
  for (const bad of [null, 42, "text", true]) {
    assert.deepEqual(parseCheckoutsDocument(bad), emptyCheckoutsDocument());
  }
  // A version-1 document whose checkouts is not a list reads as empty too — an object list
  // slips past the typeof guard (objects include plain objects) and must fail the array check.
  assert.deepEqual(parseCheckoutsDocument({ version: 1, checkouts: "nope" }), emptyCheckoutsDocument());
  assert.deepEqual(parseCheckoutsDocument({ version: 1, checkouts: {} }), emptyCheckoutsDocument());
  // Records inside a valid list are kept individually: an entry that is not an object is
  // dropped the same way a null one is, and the valid record beside it survives.
  assert.deepEqual(
    parseCheckoutsDocument({
      version: 1,
      checkouts: ["str", 42, null, { cwd: "/ok", tumwaterAgentIds: [] }],
    }),
    { version: 1, checkouts: [{ cwd: "/ok", tumwaterAgentIds: [] }] },
  );
});

test("the default checkouts file is one per host user, under the user's config directory", () => {
  // The contract (settings.ts's doc comment): one file per host user, under the user's config
  // directory — never a cwd-relative or baked-in path. The function only composes a path;
  // nothing here writes to any home directory.
  const real = defaultCheckoutsFile();
  assert.ok(path.isAbsolute(real), "the default path is absolute");
  assert.equal(
    real,
    path.join(os.homedir(), ".config", "tumwater-paseo", "checkouts.json"),
    "the default path is the user's config directory plus tumwater-paseo/checkouts.json",
  );
  // Host-scoped, proven by following a fake home: a hardcoded or cwd-relative path fails here.
  // The mutation is synchronous, so no other test can observe it.
  const prevHome = process.env.HOME;
  const fakeHome = path.join(tmpdir("paseo-plugin-checkouts-home-"), "host");
  try {
    process.env.HOME = fakeHome;
    assert.equal(
      defaultCheckoutsFile(),
      path.join(fakeHome, ".config", "tumwater-paseo", "checkouts.json"),
      "the default path follows the host user's home directory",
    );
  } finally {
    if (prevHome === undefined) delete process.env.HOME;
    else process.env.HOME = prevHome;
  }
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

test("a save whose tmp cleanup also fails rethrows the write failure, not the cleanup error", () => {
  const dir = tmpdir("paseo-plugin-checkouts-");
  const file = path.join(dir, "checkouts.json");
  const doc: CheckoutsDocument = { version: 1, checkouts: [{ cwd: "/r", tumwaterAgentIds: [] }] };
  saveCheckoutsDocument(file, doc);
  // Pre-create the writer's tmp name as a directory: the write fails opening a directory for
  // write (EISDIR), and the failed-write cleanup — rmSync of that directory without recursive —
  // fails too (ERR_FS_EISDIR). The cleanup failure must never surface over the failure the
  // caller needs to see: the rethrown error is the write's, not the cleanup's.
  const tmp = `${file}.tmp-${process.pid}`;
  fs.mkdirSync(tmp);
  try {
    assert.throws(
      () => saveCheckoutsDocument(file, emptyCheckoutsDocument()),
      (err: unknown) => (err as NodeJS.ErrnoException).code === "EISDIR",
      "the save rethrows the write failure (EISDIR), not the cleanup failure (ERR_FS_EISDIR)",
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  assert.deepEqual(loadCheckoutsDocument(file), doc, "the failed save leaves the target whole");
});

test("isWatchableState covers running, restarting and down only", () => {
  assert.equal(isWatchableState("running"), true);
  assert.equal(isWatchableState("restarting"), true);
  assert.equal(isWatchableState("down"), true);
  assert.equal(isWatchableState("none"), false);
  assert.equal(isWatchableState("uninitialized"), false);
  assert.equal(isWatchableState("elsewhere"), false);
});
