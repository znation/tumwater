/** The checkout registry (plans/paseo-plugin.md "Which checkouts the plugin watches" and "The
 * watcher", part 3b/13): the plugin's memory of which team checkouts exist and the one watch
 * child per checked-out team. Hooks feed it (`agent.open.before`, `workspace.create.after`); at
 * start it re-checks every remembered checkout and spawns a `tumwater paseo watch` child for
 * each whose state is `running`, `restarting` or `down`; notify lines become notifications,
 * cursor lines advance the resume stamp, and cleanup stops every child.
 *
 * Everything here is a factory over an injected environment (`CheckoutEnv`), so the suite drives
 * it with fakes: a state map for status, a recording spawn, a collecting notify, a fake timer.
 * No module under `paseo-plugin/` that the suite imports touches the SDK at runtime — the
 * wiring in `index.server.ts` passes the real `spawnProcess`/`terminateProcess` and
 * `server.notifications.send`, and the hook payloads enter as plain structural fields.
 *
 * Remembers are serialized through one promise queue: two hooks firing at once on the same
 * checkout cannot interleave a status read with a document write, and `stop()` first lets the
 * queue drain so no late remember respawns a child after cleanup. */

import type { CheckoutsDocument, CheckoutRecord } from "../shared/settings.js";
import { errorMessage } from "../shared/text.js";
import { loadCheckoutsDocument, saveCheckoutsDocument } from "./settings-file.js";
import {
  parseWatchLine,
  restartDelayMs,
  watchNotificationInput,
  WATCH_HEALTHY_MS,
  type WatchNotificationInput,
} from "../shared/watch-lines.js";

/** The team states a remembered checkout gets a watch child for: a `down` team's events log
 * still gets its `supervisor_exit`. `elsewhere` and `uninitialized` keep the record but no
 * child; `none` drops the record (handled by `remember`). */
export function isWatchableState(state: string): boolean {
  return state === "running" || state === "restarting" || state === "down";
}

/** One spawned watch child, as the registry sees it: `stop()` force-stops it (the SDK glue's
 * `terminateProcess`); the registry never writes to it. */
export interface WatchChildHandle {
  stop(): Promise<void>;
}

/** What the registry asks the spawn glue to start. */
export interface WatchSpawn {
  cwd: string;
  /** The resume stamp as ISO, when the record carries one. */
  sinceIso?: string;
  /** One raw stdout line (without its newline). */
  onLine(raw: string): void;
  /** One chunk of the child's stderr. */
  onStderr(text: string): void;
  /** The child exited: how long it ran, and its exit code. */
  onExit(ranMs: number, code: number | null): void;
}

/** The environment the registry runs in; production fills it in `index.server.ts`. */
export interface CheckoutEnv {
  /** `tumwater paseo status --cwd <cwd>`: the state and toplevel, or undefined when the CLI
   * could not answer (not installed, contract mismatch, bad directory). */
  status(cwd: string): Promise<{ state: string; toplevel: string | null } | undefined>;
  /** Start one watch child; the registry feeds its lines back through the handlers. */
  spawnWatch(spawn: WatchSpawn): WatchChildHandle;
  /** Send one notification to Paseo. */
  notify(input: WatchNotificationInput): Promise<unknown>;
  /** One line to the plugin log. */
  log(message: string): void;
  /** The document's file — load and save go straight to it. */
  file: string;
  /** Run `fn` after `delayMs`, return its cancel — a test seam for the restart backoff. */
  schedule(fn: () => void, delayMs: number): () => void;
  /** Append a card to a closed agent's timeline via `paseo.agents.ref(id).timeline.append`. */
  appendCard(agentId: string, card: unknown): Promise<void>;
}

/** What a hook knows about the checkout to remember. */
interface RememberOptions {
  /** The workspace the checkout was seen in. */
  workspaceId?: string;
  /** The agent to record as a Tumwater agent id — set only when its provider is `tumwater`. */
  tumwaterAgentId?: string;
}

/** The fields of Paseo's `agent.open.before` request the registry reads. */
export interface AgentOpenFields {
  cwd: string;
  workspaceId: string | null;
  provider: string;
  agentId: string;
}

/** The fields of Paseo's `agent.close.after` hook the registry reads. */
interface AgentCloseFields {
  agentId: string;
  cwd: string;
  provider: string;
}

/** The fields of Paseo's `workspace.create.after` workspace the registry reads. */
interface WorkspaceFields {
  id: string;
  cwd: string;
}

/** What the registry offers the plugin wiring: the two hook entry points, the serialized
 * `remember`, and the `start`/`stop` lifecycle — each member documents its contract. */
export interface CheckoutRegistry {
  /** `agent.open.before`: remember the checkout fire-and-forget — the hook never awaits the
   * slow status call and returns undefined, so the open is unchanged. */
  handleAgentOpen(request: AgentOpenFields): void;
  /** `agent.close.after`: mark the Tumwater agent as closed so cards append to its timeline. */
  handleAgentClose(agent: AgentCloseFields): void;
  /** `workspace.create.after`: remember the new workspace's checkout. */
  handleWorkspaceCreate(workspace: WorkspaceFields): void;
  /** One checkout's state check and remember, serialized; resolves when the document and any
   * watch child reflect the answer. Never rejects — a failure is logged. */
  remember(cwd: string, opts?: RememberOptions): Promise<void>;
  /** Plugin start: re-check every remembered checkout — drop `none`, spawn for watchable,
   * leave the rest recorded but unwatched. */
  start(): Promise<void>;
  /** Cleanup: drain in-flight remembers, stop every child, cancel every timer, save. */
  stop(): Promise<void>;
}

/** One checkout's watch session: the child, the restart backoff, and whether it is stopping. */
interface WatchSession {
  child: WatchChildHandle | undefined;
  consecutiveFailures: number;
  stopping: boolean;
  timer: (() => void) | undefined;
}

/** Build the registry over the injected environment: it loads the checkouts document up
 * front, serializes remembers through one promise queue, and `start` re-checks every remembered
 * checkout while `stop` drains the queue and stops every child. */
export function createCheckoutRegistry(env: CheckoutEnv): CheckoutRegistry {
  let doc: CheckoutsDocument = loadCheckoutsDocument(env.file);
  const sessions = new Map<string, WatchSession>();
  /** Tumwater agent ids whose runtime is live (set at agent.open.before, cleared at
   * agent.close.after). Cards append only to agents NOT in this set. */
  const liveAgents = new Set<string>();
  let queue: Promise<void> = Promise.resolve();
  /** Set by `stop()`: a late hook or restart must not respawn a child after cleanup. */
  let closed = false;

  function persist(): void {
    try {
      saveCheckoutsDocument(env.file, doc);
    } catch (error) {
      env.log(`could not save ${env.file}: ${errorMessage(error)}`);
    }
  }

  function findRecord(cwd: string): CheckoutRecord | undefined {
    return doc.checkouts.find((record) => record.cwd === cwd);
  }

  /** Add or update the record for `cwd`; only the options given are set, so a re-remember
   * keeps the agent ids, workspace and cursor an earlier one recorded. */
  function upsert(cwd: string, opts: RememberOptions): CheckoutRecord {
    let record = findRecord(cwd);
    if (record === undefined) {
      record = { cwd, tumwaterAgentIds: [] };
      doc.checkouts.push(record);
    }
    if (opts.workspaceId !== undefined) record.workspaceId = opts.workspaceId;
    const agentId = opts.tumwaterAgentId;
    if (agentId !== undefined && !record.tumwaterAgentIds.includes(agentId))
      record.tumwaterAgentIds.push(agentId);
    return record;
  }

  function drop(cwd: string): boolean {
    const index = doc.checkouts.findIndex((record) => record.cwd === cwd);
    if (index === -1) return false;
    doc.checkouts.splice(index, 1);
    return true;
  }

  async function stopSession(cwd: string): Promise<void> {
    const session = sessions.get(cwd);
    if (session === undefined) return;
    sessions.delete(cwd);
    session.stopping = true;
    if (session.timer !== undefined) {
      session.timer();
      session.timer = undefined;
    }
    const child = session.child;
    session.child = undefined;
    if (child !== undefined) {
      try {
        await child.stop();
      } catch (error) {
        env.log(`could not stop the watch child for ${cwd}: ${errorMessage(error)}`);
      }
    }
  }

  /** Arm a session's one restart timer: clear the timer slot when it fires, then relaunch.
   * Both restart paths — a spawn that threw and a child that exited — converge here, so the
   * timer slot is armed and cleared in exactly one place. */
  function scheduleRestart(cwd: string, session: WatchSession, delayMs: number): void {
    session.timer = env.schedule(() => {
      session.timer = undefined;
      launch(cwd, session);
    }, delayMs);
  }

  function launch(cwd: string, session: WatchSession): void {
    if (session.stopping || closed) return;
    const record = findRecord(cwd);
    if (record === undefined) return;
    const sinceIso = record.lastTs === undefined ? undefined : new Date(record.lastTs).toISOString();
    try {
      session.child = env.spawnWatch({
        cwd,
        ...(sinceIso === undefined ? {} : { sinceIso }),
        onLine: (raw) => handleLine(cwd, raw),
        onStderr: (text) => env.log(`tumwater watch ${cwd}: ${text.trimEnd()}`),
        onExit: (ranMs) => handleExit(cwd, session, ranMs),
      });
    } catch (error) {
      // A spawn that throws never reports an exit, so arm the backoff here too: without it the
      // session sits with no child and no timer, and `ensureSession` sees the session and
      // never retries — the checkout stays unwatched until the plugin restarts.
      env.log(`could not start the watch child for ${cwd}: ${errorMessage(error)}`);
      session.consecutiveFailures += 1;
      scheduleRestart(cwd, session, restartDelayMs(session.consecutiveFailures));
    }
  }

  function handleLine(cwd: string, raw: string): void {
    const line = parseWatchLine(raw);
    if (line === null) return;
    const record = findRecord(cwd);
    if (record === undefined) return;
    switch (line.kind) {
      case "notify": {
        void env.notify(watchNotificationInput(line, record)).catch((error: unknown) => {
          env.log(`could not send the notification for ${cwd}: ${errorMessage(error)}`);
        });
        return;
      }
      case "cursor": {
        if (record.lastTs === undefined || line.ts > record.lastTs) {
          record.lastTs = line.ts;
          persist();
        }
        return;
      }
      case "card": {
        // Part 8/13: append the card to every closed Tumwater agent of this checkout.
        const closedAgents = record.tumwaterAgentIds.filter((id) => !liveAgents.has(id));
        for (const agentId of closedAgents) {
          void env.appendCard(agentId, line.card).catch((error: unknown) => {
            env.log(`could not append card to ${agentId}: ${errorMessage(error)}`);
          });
        }
        return;
      }
    }
  }

  function handleExit(cwd: string, session: WatchSession, ranMs: number): void {
    session.child = undefined;
    if (session.stopping) return;
    // A child that stayed up a while died well: its next fast death starts the backoff over.
    session.consecutiveFailures = ranMs >= WATCH_HEALTHY_MS ? 0 : session.consecutiveFailures + 1;
    scheduleRestart(cwd, session, restartDelayMs(session.consecutiveFailures));
  }

  function ensureSession(cwd: string): void {
    const existing = sessions.get(cwd);
    if (existing !== undefined) {
      existing.stopping = false;
      // A live child keeps its stream; a scheduled restart keeps its timer.
      return;
    }
    const session: WatchSession = { child: undefined, consecutiveFailures: 0, stopping: false, timer: undefined };
    sessions.set(cwd, session);
    launch(cwd, session);
  }

  async function rememberNow(cwd: string, opts: RememberOptions): Promise<void> {
    if (closed) return;
    let answer: { state: string; toplevel: string | null } | undefined;
    try {
      answer = await env.status(cwd);
    } catch (error) {
      env.log(`tumwater paseo status for ${cwd} failed: ${errorMessage(error)}`);
      return;
    }
    if (answer === undefined) {
      env.log(`tumwater paseo status could not read ${cwd} — the checkout is not remembered`);
      return;
    }
    const toplevel = answer.toplevel ?? cwd;
    if (answer.state === "none") {
      if (drop(toplevel)) {
        persist();
        await stopSession(toplevel);
      }
      return;
    }
    upsert(toplevel, opts);
    persist();
    if (isWatchableState(answer.state)) ensureSession(toplevel);
    else await stopSession(toplevel);
  }

  return {
    handleAgentOpen(request: AgentOpenFields): void {
      if (request.provider === "tumwater") liveAgents.add(request.agentId);
      void this.remember(request.cwd, {
        ...(request.workspaceId === null ? {} : { workspaceId: request.workspaceId }),
        ...(request.provider === "tumwater" ? { tumwaterAgentId: request.agentId } : {}),
      }).catch((error: unknown) => env.log(`could not remember ${request.cwd}: ${errorMessage(error)}`));
    },
    handleAgentClose(agent: AgentCloseFields): void {
      if (agent.provider === "tumwater") liveAgents.delete(agent.agentId);
    },
    handleWorkspaceCreate(workspace: WorkspaceFields): void {
      void this.remember(workspace.cwd, { workspaceId: workspace.id }).catch((error: unknown) =>
        env.log(`could not remember ${workspace.cwd}: ${errorMessage(error)}`),
      );
    },
    remember(cwd: string, opts: RememberOptions = {}): Promise<void> {
      const run = queue.then(
        () => rememberNow(cwd, opts),
        () => rememberNow(cwd, opts),
      );
      queue = run.catch(() => undefined);
      return run;
    },
    async start(): Promise<void> {
      if (closed) return;
      for (const record of [...doc.checkouts]) {
        await this.remember(record.cwd);
      }
    },
    async stop(): Promise<void> {
      closed = true;
      await queue.catch(() => undefined);
      for (const cwd of [...sessions.keys()]) await stopSession(cwd);
      persist();
    },
  };
}
