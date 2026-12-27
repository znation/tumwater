/** A scripted ACP client for the acp tests: send a request, await its response by id, collect
 * notifications. Usable over in-process streams (the test feeds a `startRpcServer`/
 * `runAcpServer` pair directly) and over a spawned `tumwater acp` (spawnAcpClient wires the
 * child's stdio to the same machinery). Lines that do not parse as JSON are recorded on
 * `parseErrors` instead of thrown, so a spawn test can assert its peer wrote nothing but
 * JSON-RPC to stdout. It also owns the shared session/update frame readers the acp tests use:
 * `AcpUpdateNote`, `sessionUpdates` and `agentText` (read by test/acp-cards.test.ts,
 * test/acp-feed.test.ts, test/acp-reattach.test.ts, test/acp-send-to.test.ts and
 * test/acp-session-open.test.ts), the `_tumwater/card` readers
 * `cardsFrom`, `waitForCard` and `agentMessageTexts` (read by test/acp-cards.test.ts and
 * test/acp-send-to.test.ts). It also owns the running-team rig's `sessionOpen` deps
 * (`runningTeamSessionOpen`, also read directly by test/acp-feed.test.ts for a custom launch
 * message) and the whole server rig the running-team tests build (`runningTeamServerRig`, read
 * by test/acp-cards.test.ts, test/acp-feed.test.ts and test/acp-send-to.test.ts) so the four
 * running-team rigs cannot drift from one another's checkout reads, session ids, feed cadence,
 * liveness, pause or facts readings. It also owns the fixed `sessionOpen` the two injected
 * command rigs share (`fixedRunningSessionOpen`, read by test/acp-commands.test.ts and
 * test/acp-role-prompt.test.ts) so their running-team readings cannot drift apart. It also owns
 * the injected session-open server rig (`sessionOpenServerRig`, read by
 * test/acp-reattach.test.ts and test/acp-session-open.test.ts) so the two launch-recording
 * rigs cannot drift from one another's liveness walk or launch recording. */

import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { PassThrough } from "node:stream";
import { CARD_METHOD, type TumwaterCard } from "../../src/acp/acp-cards.js";
import { runAcpServer } from "../../src/acp/acp-server.js";
import type { SessionOpenDeps, TeamFacts } from "../../src/acp/acp-session-open.js";
import type { DetachedStartOutcome } from "../../src/cli/cli-start-detach.js";
import { isTeamPaused } from "../../src/team/team-state.js";
import type { TeamLiveness } from "../../src/team/team-liveness.js";
import { CLI } from "./cli-harness.js";
import { sleep } from "./wait.js";

/** The `TeamFacts` the running-team rigs report: no merge branch, spend or role count (the
 * server renders those as n/a), supervisor pid 4242, no open questions. */
const RUNNING_TEAM_FACTS: TeamFacts = {
  mergeBranch: null,
  spend: null,
  rolesRunning: null,
  supervisorPid: 4242,
  openQuestionCount: 0,
};

/** The `SessionOpenDeps` of a rig whose checkout reads as a running team: liveness names
 * `root` with pid 4242, the real `isTeamPaused` stands for the pause marker, no default
 * branch, and `RUNNING_TEAM_FACTS` for the greeting's figures. `launchTeam` throws — a run
 * that reaches it would detach a real team — with `launchMessage` naming why nothing should
 * launch (default: the team is already up). */
export function runningTeamSessionOpen(
  root: string,
  launchMessage = "the team is running; nothing to launch",
): SessionOpenDeps {
  return {
    readLiveness: () => ({ state: "running", root, pid: 4242 }),
    launchTeam: async () => {
      throw new Error(launchMessage);
    },
    readPaused: isTeamPaused,
    readDefaultBranch: () => null,
    readTeamFacts: () => RUNNING_TEAM_FACTS,
  };
}

/** The `SessionOpenDeps` the two injected command rigs share: the team runs at `/repo`
 * with pid 4242, a launch succeeds, the pause marker is absent, the default branch is `main`,
 * and the facts report mergeBranch `main`. Read by test/acp-commands.test.ts and
 * test/acp-role-prompt.test.ts as each rig's `sessionOpen`. */
export function fixedRunningSessionOpen(): SessionOpenDeps {
  return {
    readLiveness: () => ({ state: "running", root: "/repo", pid: 4242 }),
    launchTeam: async () => ({ status: "started", pid: 4242, log: "" }),
    readPaused: () => false,
    readDefaultBranch: () => "main",
    readTeamFacts: () => ({
      mergeBranch: "main", spend: null, rolesRunning: null, supervisorPid: 4242, openQuestionCount: 0,
    }),
  };
}

/** An in-process ACP server over a running-team checkout at `root`: the whole rig the feed,
 * cards and send-to tests share — the checkout reads as its own toplevel with a config on
 * `main`, sessions take `<sessionIdPrefix>1`, the activity feed polls every 20 ms, and the
 * open's session-open deps default to `runningTeamSessionOpen(root)` (pass a customised one —
 * e.g. a different launch message — to vary the open). The stream pair is the rig's own;
 * callers get the client over it. Read by test/acp-feed.test.ts (two rigs),
 * test/acp-cards.test.ts and test/acp-send-to.test.ts. */
export function runningTeamServerRig(
  root: string,
  sessionIdPrefix: string,
  sessionOpen: SessionOpenDeps = runningTeamSessionOpen(root),
): AcpClient {
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  runAcpServer({
    input: toAgent,
    output: fromAgent,
    version: "0.0.0-test",
    newSessionId: () => `${sessionIdPrefix}1`,
    resolveToplevel: async () => root,
    hasConfig: () => true,
    readBranch: async () => "main",
    feedIntervalMs: 20,
    sessionOpen,
  });
  return acpClientOver(toAgent, fromAgent);
}

/** An in-process ACP server over injected session-open reads: `states` is the liveness
 * sequence each `readLiveness` call walks (the last entry repeats), `outcome` the launch's
 * answer, and every launch is recorded on the returned `launches` as `[root, ...flags]`.
 * `feedIntervalMs` shrinks the activity feed's poll interval and `launchGraceMs` the deferred
 * launch's grace period; `sessionIdPrefix` gives the
 * rig's sessions deterministic ids (`<prefix>1`, `<prefix>2`, …) instead of random ones.
 * Read by test/acp-reattach.test.ts and test/acp-session-open.test.ts. */
export function sessionOpenServerRig(opts: {
  states: TeamLiveness[];
  outcome?: DetachedStartOutcome;
  paused?: boolean;
  defaultBranch?: string | null;
  facts: TeamFacts;
  feedIntervalMs?: number;
  launchGraceMs?: number;
  sessionIdPrefix?: string;
}): { client: AcpClient; launches: string[][]; closeStream: () => void } {
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  const launches: string[][] = [];
  let reads = 0;
  let n = 0;
  const deps: SessionOpenDeps = {
    readLiveness: () => opts.states[Math.min(++reads - 1, opts.states.length - 1)]!,
    launchTeam: async (root: string, flags: string[]) => {
      launches.push([root, ...flags]);
      return opts.outcome ?? { status: "started", pid: 4242, log: "/fixture/start.log" };
    },
    readPaused: () => opts.paused ?? false,
    readDefaultBranch: () => opts.defaultBranch ?? null,
    readTeamFacts: () => opts.facts,
  };
  const server: Parameters<typeof runAcpServer>[0] = {
    input: toAgent,
    output: fromAgent,
    version: "0.0.0-test",
    sessionOpen: deps,
  };
  if (opts.feedIntervalMs !== undefined) server.feedIntervalMs = opts.feedIntervalMs;
  if (opts.launchGraceMs !== undefined) server.launchGraceMs = opts.launchGraceMs;
  if (opts.sessionIdPrefix !== undefined) {
    server.newSessionId = () => `${opts.sessionIdPrefix}${++n}`;
  }
  runAcpServer(server);
  // Ends the client's side of the stream, as Paseo does when its discovery read is done.
  return { client: acpClientOver(toAgent, fromAgent), launches, closeStream: () => toAgent.end() };
}

interface Notification {
  method: string;
  params: unknown;
}

/** One error frame the peer wrote (a parse error carries a null id). */
interface ErrorFrame {
  id: string | number | null;
  code: number;
  message: string;
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

export interface AcpClient {
  /** Sends one request and settles with its result (or rejects with its error message). */
  request(method: string, params?: unknown): Promise<unknown>;
  /** Sends one notification (no response expected, by definition). */
  notify(method: string, params?: unknown): void;
  /** Writes one raw line to the agent — malformed lines included — without waiting. */
  writeRaw(line: string): void;
  /** The next notification (optionally of one method), arriving after any earlier ones. */
  nextNotification(method?: string): Promise<Notification>;
  /** The next error frame the peer wrote, whatever its id (a raw write's -32700 included). */
  nextError(): Promise<ErrorFrame>;
  /** The notifications seen so far, in arrival order. */
  readonly notifications: Notification[];
  /** The error frames seen so far, in arrival order. */
  readonly errors: ErrorFrame[];
  /** Every settled frame the peer wrote, in arrival order: `"response"`, `"error"` or
   * `"notification:<method>"` — so a test can assert frame ordering (a session/new's
   * message must follow its response). */
  readonly frameOrder: string[];
  /** Stdout lines that did not parse as JSON, in arrival order. */
  readonly parseErrors: string[];
  /** Ends the agent's stdin (in-process: ends the input stream; spawned: ends the child's). */
  close(): void;
}

interface SpawnedAcpClient extends AcpClient {
  child: ChildProcess;
  /** Resolves with the child's exit code (null when it died on a signal). */
  exited(): Promise<number | null>;
}

/** Reads one peer side (the agent's output, or the test side for the agent's own requests). */
function readPeer(
  stream: NodeJS.ReadableStream,
  onMessage: (message: Record<string, unknown>, line: string) => void,
  onBadLine: (line: string) => void,
): void {
  const rl = createInterface({ input: stream });
  rl.on("line", (line: string) => {
    if (line.trim() === "") return;
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      onBadLine(line);
      return;
    }
    if (typeof message !== "object" || message === null) {
      onBadLine(line);
      return;
    }
    onMessage(message as Record<string, unknown>, line);
  });
}

/** An AcpClient over one stream pair: `agentInput` is what the agent reads, `agentOutput` what
 * it writes. */
export function acpClientOver(agentInput: NodeJS.WritableStream, agentOutput: NodeJS.ReadableStream): AcpClient {
  const pending = new Map<string | number, Pending>();
  const notifications: Notification[] = [];
  const errors: ErrorFrame[] = [];
  const parseErrors: string[] = [];
  const frameOrder: string[] = [];
  const waiters: Array<{ method?: string; resolve: (n: Notification) => void }> = [];
  const errorWaiters: Array<(e: ErrorFrame) => void> = [];
  let cursor = 0; // The first notification nextNotification() has not yet served.
  let nextId = 1;

  readPeer(agentOutput, (message) => {
    const id = message.id;
    if (message.method === undefined && (typeof id === "string" || typeof id === "number" || id === null)) {
      const error = message.error;
      if (error !== undefined && typeof error === "object") {
        frameOrder.push("error");
        const { code, message: text } = error as { code?: number; message?: string };
        const frame: ErrorFrame = { id: typeof id === "string" || typeof id === "number" ? id : null, code: code ?? -1, message: text ?? "" };
        errors.push(frame);
        const waiter = errorWaiters.shift();
        if (waiter !== undefined) waiter(frame);
      }
      if (id === null) return;
      frameOrder.push("response");
      const entry = pending.get(id);
      if (entry === undefined) return;
      pending.delete(id);
      if (error !== undefined) {
        const { message: text } = error as { message?: string };
        entry.reject(new Error(text ?? "peer error"));
      } else {
        entry.resolve(message.result);
      }
      return;
    }
    if (typeof message.method === "string" && message.id === undefined) {
      frameOrder.push(`notification:${message.method}`);
      const notification: Notification = { method: message.method, params: message.params };
      notifications.push(notification);
      const at = notifications.length - 1;
      const w = waiters.findIndex((waiter) => waiter.method === undefined || waiter.method === notification.method);
      if (w !== -1) {
        cursor = Math.max(cursor, at + 1);
        waiters.splice(w, 1)[0]!.resolve(notification);
      }
    }
  }, (line) => {
    parseErrors.push(line);
  });

  const write = (message: Record<string, unknown>): void => {
    agentInput.write(`${JSON.stringify(message)}\n`);
  };

  return {
    request(method, params) {
      const id = nextId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        write({ jsonrpc: "2.0", id, method, params });
      });
    },
    notify(method, params) {
      write({ jsonrpc: "2.0", method, params });
    },
    writeRaw(line) {
      agentInput.write(`${line}\n`);
    },
    nextNotification(method) {
      const at = notifications.findIndex((n, i) => i >= cursor && (method === undefined || n.method === method));
      if (at !== -1) {
        cursor = at + 1;
        return Promise.resolve(notifications[at]!);
      }
      return new Promise((resolve) => {
        waiters.push({ method, resolve });
      });
    },
    nextError() {
      const found = errors[errors.length - 1];
      if (found !== undefined) return Promise.resolve(found);
      return new Promise((resolve) => {
        errorWaiters.push(resolve);
      });
    },
    notifications,
    errors,
    parseErrors,
    frameOrder,
    close() {
      agentInput.end();
    },
  };
}

/** One `session/update` notification frame: the wire fields the acp tests read. */
export interface AcpUpdateNote {
  sessionId: string;
  update: {
    sessionUpdate?: string;
    title?: string;
    content?: { text?: string };
    toolCallId?: string;
    status?: string;
    currentModeId?: string;
  };
}

/** Waits until `count` session/update notifications have arrived, then returns them all
 * unwrapped, in arrival order (an open sends its own updates first, so tests consume those
 * before counting the ones they assert on). */
export async function sessionUpdates(client: AcpClient, count: number): Promise<AcpUpdateNote[]> {
  while (client.notifications.length < count) await client.nextNotification("session/update");
  return client.notifications.map((note) => note.params as AcpUpdateNote);
}

/** The agent message text one `note` carries. */
export const agentText = (note: AcpUpdateNote): string => note.update.content?.text ?? "";

/** The `_tumwater/card` notifications' cards, in arrival order. */
export function cardsFrom(client: AcpClient): TumwaterCard[] {
  return client.notifications
    .filter((n) => n.method === CARD_METHOD)
    .map((n) => (n.params as { card: TumwaterCard }).card);
}

/** Polls the client's cards until one matches `pred` (400 × 20ms), then fails the test. */
export async function waitForCard(
  client: AcpClient,
  pred: (card: TumwaterCard) => boolean,
  what: string,
): Promise<TumwaterCard> {
  for (let i = 0; i < 400; i++) {
    const found = cardsFrom(client).find(pred);
    if (found !== undefined) return found;
    await sleep(20);
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** The agent message chunks' text, in arrival order. */
export function agentMessageTexts(client: AcpClient): string[] {
  return client.notifications
    .filter((n) => n.method === "session/update")
    .map((n) => (n.params as { update?: Record<string, unknown> }).update)
    .filter((u): u is Record<string, unknown> => u?.sessionUpdate === "agent_message_chunk")
    .map((u) => (u.content as { text?: string } | undefined)?.text ?? "");
}

/** Sends one text-block prompt as a `session/prompt` request, settling with the turn's
 * stopReason. The one home of the text-array request shape the routing and queueing tests
 * repeat; acp-server.test.ts keeps the raw wire spellings it pins (string prompt, empty
 * blocks, image blocks, missing sessionId). */
export function sendTextPrompt(
  client: AcpClient,
  sessionId: string,
  text: string,
): Promise<{ stopReason: string }> {
  return client.request("session/prompt", {
    sessionId,
    prompt: [{ type: "text", text }],
  }) as Promise<{ stopReason: string }>;
}

/** Spawns `tumwater acp` in `cwd` and returns a client wired to its stdio. */
export function spawnAcpClient(cwd: string, extraEnv?: NodeJS.ProcessEnv): SpawnedAcpClient {
  const child = spawn(process.execPath, [CLI, "acp"], {
    cwd,
    env: { ...process.env, ...extraEnv },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const client = acpClientOver(child.stdin!, child.stdout!);
  let exitPromise: Promise<number | null> | undefined;
  return {
    ...client,
    child,
    exited() {
      exitPromise ??= new Promise((resolve) => {
        child.once("exit", (code) => resolve(code));
      });
      return exitPromise;
    },
  };
}
