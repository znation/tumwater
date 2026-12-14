/** The plugin server entry: register the Tumwater provider, then run the handshake —
 * `tumwater paseo status --contract 1` with no `--cwd`. On failure it logs one line naming the
 * reason and what to update; the provider stays registered so its installation section can point
 * at the fix. On success it registers the hooks that feed the checkout registry (part 3b/13) and
 * the worktree copy hook, and starts the registry — which re-checks every remembered checkout
 * and spawns one `tumwater paseo watch` child per watchable one. Later parts (badges, usage —
 * plans/paseo-plugin.md "Series") gate their registrations on the same handshake. */

import type { PluginHandlerContext, PluginServerContext } from "@getpaseo/plugin/server";
import type { PluginTimelineData } from "@getpaseo/plugin";
// Server code imports no client module: the handle type is derived from the server context
// instead of `@getpaseo/client`'s PaseoApi.
type PaseoApi = PluginHandlerContext["paseo"];
import { buildTumwaterProvider } from "./server/provider.js";
import { TUMWATER_INSTALL_URL } from "./server/provider.js";
import { registerWorktreeCopyHook } from "./server/worktree.js";
import { runTumwaterPaseo } from "./server/tumwater-cli.js";
import { agentOpenDecorations } from "./server/agent-tools.js";
import { fetchStatusRows } from "./server/status.js";
import { createUsageSource } from "./server/usage.js";
import { createCheckoutRegistry, type CheckoutEnv } from "./server/checkouts.js";
import { searchAttachments } from "./server/attachments.js";
import { tumwaterSearchContract } from "./shared/attachments.js";
import { spawnTumwaterWatch } from "./server/watchers.js";
import { runTeamControl } from "./server/control.js";
import { defaultCheckoutsFile, loadCheckoutsDocument } from "./server/settings-file.js";
import { tumwaterControlContract } from "./shared/control.js";
import { tumwaterStatusContract } from "./shared/status.js";
import { tumwaterAnswerContract } from "./shared/cards.js";

export default function contribute(server: PluginServerContext): () => void {
  server.registerProvider(buildTumwaterProvider());
  const unregisters: Array<() => void> = [];
  let disposed = false;
  // The most recent paseo handle from any hook or handler call; used by appendCard.
  let paseoHandle: PaseoApi | undefined;
  const registry = createCheckoutRegistry(buildCheckoutEnv(server, () => paseoHandle));
  void handshake(server, unregisters, () => disposed, registry, (h) => { paseoHandle = h; });
  return () => {
    disposed = true;
    for (const unregister of unregisters) unregister();
    void registry.stop();
  };
}

/** The checkout environment from the real SDK pieces: status through the CLI helper, children
 * through the spawn glue, notifications through the server's notification channel. */
function buildCheckoutEnv(server: PluginServerContext, getHandle: () => PaseoApi | undefined): CheckoutEnv {
  return {
    status: checkoutStatus,
    spawnWatch: spawnTumwaterWatch,
    notify: (input) => server.notifications.send(input),
    log: (message) => console.error(`[tumwater] ${message}`),
    file: defaultCheckoutsFile(),
    schedule: (fn, delayMs) => {
      const timer = setTimeout(fn, delayMs);
      timer.unref();
      return () => clearTimeout(timer);
    },
    appendCard: async (agentId, card) => {
      const paseo = getHandle();
      if (paseo === undefined) return;
      const c = card as { id?: string; kind?: string; version?: number; data?: unknown };
      await paseo.agents.ref(agentId).timeline.append({
        type: "plugin",
        id: c.id ?? agentId,
        kind: c.kind ?? "tumwater-card",
        version: c.version ?? 1,
        data: (c.data ?? card) as PluginTimelineData,
      });
    },
  };
}

/** One checkout's `tumwater paseo status --cwd <cwd>` row: its state and git toplevel, or
 * undefined when the CLI could not answer or the answer carries no row. */
async function checkoutStatus(cwd: string): Promise<{ state: string; toplevel: string | null } | undefined> {
  const answer = await runTumwaterPaseo(["paseo", "status", "--cwd", cwd]);
  if (!answer.ok) return undefined;
  const value = answer.value as { checkouts?: unknown } | null;
  const rows = value === null || typeof value !== "object" ? undefined : value["checkouts"];
  const row = Array.isArray(rows) ? rows[0] : undefined;
  if (row === null || typeof row !== "object") return undefined;
  const record = row as { state?: unknown; toplevel?: unknown };
  if (typeof record["state"] !== "string") return undefined;
  return {
    state: record["state"],
    toplevel: typeof record["toplevel"] === "string" ? record["toplevel"] : null,
  };
}

/** The start handshake (plans/paseo-plugin.md "Setup"): `tumwater paseo status --contract 1`
 * with no `--cwd`. On failure it logs one line naming the reason and what to update; on success
 * the hooks gate their registration (the worktree config copy, server/worktree.ts, and the
 * checkout registry's two hooks, server/checkouts.ts) and the registry starts. */
async function handshake(
  server: PluginServerContext,
  unregisters: Array<() => void>,
  disposed: () => boolean,
  registry: ReturnType<typeof createCheckoutRegistry>,
  setHandle: (h: PaseoApi) => void,
): Promise<void> {
  const answer = await runTumwaterPaseo(["paseo", "status"]);
  if (!answer.ok) {
    console.error(`[tumwater] ${answer.message} — update tumwater from ${TUMWATER_INSTALL_URL}`);
    return;
  }
  // The handshake spawns a subprocess, so dispose can run before this point: if it already
  // has, unregister at once instead of leaking a hook past the server's teardown.
  const register = (): Array<() => void> => {
    const unopenedAgent = server.addHook("agent.open.before", async (payload, context) => {
      setHandle(context.paseo);
      registry.handleAgentOpen(payload.request);
      // Part 10/13: another provider's foreground agent on a team checkout gets the team's
      // context appended and the four tumwater tools; every other open stays as it was.
      const decorations = await agentOpenDecorations(payload.request, checkoutStatus);
      if (decorations === undefined) return undefined;
      return { ...payload.request, ...decorations };
    });
    const closedAgent = server.addHook("agent.close.after", async (payload, context) => {
      setHandle(context.paseo);
      registry.handleAgentClose({
        agentId: payload.agent.id,
        cwd: payload.agent.cwd,
        provider: payload.agent.provider,
      });
    });
    const unopenedWorkspace = server.addHook("workspace.create.after", async (payload, context) => {
      setHandle(context.paseo);
      registry.handleWorkspaceCreate(payload.workspace);
    });
    return [unopenedAgent, closedAgent, unopenedWorkspace, registerWorktreeCopyHook(server)];
  };
  if (disposed()) {
    for (const unregister of register()) unregister();
    return;
  }
  // The status RPC and the usage source (part 4/13) gate on the same handshake: without a
  // working CLI they would answer with the same failure every poll.
  server.handle(tumwaterStatusContract, async (input, context) => {
    setHandle(context.paseo);
    const answer = await fetchStatusRows(input.cwds);
    if (!answer.ok) {
      console.error(`[tumwater] status RPC: ${answer.message}`);
      return { rows: [] };
    }
    return { rows: answer.rows };
  });
  // The team panel's controls (part 5b/13) gate on the same handshake: without a working CLI
  // every action would answer the same failure.
  server.handle(tumwaterControlContract, (input, context) => {
    setHandle(context.paseo);
    return runTeamControl(input.action, input.cwd, runTumwaterPaseo);
  });
  // The attachment source's search (part 11b/13) gates on the same handshake: without a working
  // CLI every search would answer the same failure.
  server.handle(tumwaterSearchContract, (input, context) => {
    setHandle(context.paseo);
    return searchAttachments(input, {
      run: runTumwaterPaseo,
      cwds: () => loadCheckoutsDocument(defaultCheckoutsFile()).checkouts.map((c) => c.cwd),
    });
  });
  // The question card's Answer button (part 7/13) runs `tumwater paseo control --action answer`.
  server.handle(tumwaterAnswerContract, async (input, context) => {
    setHandle(context.paseo);
    const argv = [
      "paseo", "control", "--cwd", input.cwd, "--action", "answer",
      "--question", String(input.question), "--decision", input.decision,
    ];
    const answer = await runTumwaterPaseo(argv);
    if (!answer.ok) return { ok: false, message: answer.message };
    const value = answer.value as { ok?: unknown; message?: unknown } | null;
    if (value === null || typeof value !== "object")
      return { ok: false, message: "the answer call returned an unexpected shape" };
    if (typeof value["message"] === "string")
      return { ok: value["ok"] === true, message: value["message"] };
    return { ok: false, message: "the answer call carried no message" };
  });
  server.registerUsageSource(
    createUsageSource({
      loadCheckouts: () => loadCheckoutsDocument(defaultCheckoutsFile()),
      fetchRows: fetchStatusRows,
    }),
  );
  unregisters.push(...register());
  void registry.start();
}
