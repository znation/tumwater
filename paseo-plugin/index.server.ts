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
  server.registerProvider(buildTumwaterProvider(() => paseoHandle));
  const unregisters: Array<() => void> = [];
  let disposed = false;
  // The start handshake's verdict. Everything below registers synchronously, inside this call:
  // Paseo snapshots a plugin's contributions when `contribute` returns ("Plugin ready"), and an
  // RPC handler added after an await is never routed to (0.1.0/0.1.1 registered after the
  // handshake and the app saw "Plugin tumwater does not contribute RPC tumwater.status"). So the
  // handshake gates behavior, never registration.
  let handshakeOk = false;
  // The most recent paseo handle from any hook or handler call; used by appendCard.
  let paseoHandle: PaseoApi | undefined;
  const registry = createCheckoutRegistry(buildCheckoutEnv(server, () => paseoHandle));
  registerContributions(server, unregisters, registry, (h) => { paseoHandle = h; }, () => handshakeOk);
  void handshake(server, registry, () => disposed, () => { handshakeOk = true; });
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

/** Register every contribution — hooks, RPC handlers, the usage source — synchronously. Each
 * hook and handler that needs a working `tumwater` checks `ok()` (the start handshake's verdict,
 * still pending or failed until it passes) and otherwise answers as the CLI's failure would. */
function registerContributions(
  server: PluginServerContext,
  unregisters: Array<() => void>,
  registry: ReturnType<typeof createCheckoutRegistry>,
  setHandle: (h: PaseoApi) => void,
  ok: () => boolean,
): void {
  const unopenedAgent = server.addHook("agent.open.before", async (payload, context) => {
    setHandle(context.paseo);
    if (!ok()) return undefined;
    registry.handleAgentOpen(payload.request);
    // Part 10/13: another provider's foreground agent on a team checkout gets the team's
    // context appended and the four tumwater tools; every other open stays as it was.
    const decorations = await agentOpenDecorations(payload.request, checkoutStatus);
    if (decorations === undefined) return undefined;
    return { ...payload.request, ...decorations };
  });
  const closedAgent = server.addHook("agent.close.after", async (payload, context) => {
    setHandle(context.paseo);
    if (!ok()) return;
    registry.handleAgentClose({
      agentId: payload.agent.id,
      cwd: payload.agent.cwd,
      provider: payload.agent.provider,
    });
  });
  const unopenedWorkspace = server.addHook("workspace.create.after", async (payload, context) => {
    setHandle(context.paseo);
    if (!ok()) return;
    registry.handleWorkspaceCreate(payload.workspace);
  });
  unregisters.push(unopenedAgent, closedAgent, unopenedWorkspace, registerWorktreeCopyHook(server));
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
  // The question card's Answer button (part 7/13) runs `tumwater paseo control --action answer`
  // with the card's title as `--expect-title`, so a list that moved since the card was drawn
  // refuses instead of answering whatever now sits at the position.
  server.handle(tumwaterAnswerContract, async (input, context) => {
    setHandle(context.paseo);
    const argv = [
      "paseo", "control", "--cwd", input.cwd, "--action", "answer",
      "--question", String(input.question), "--decision", input.decision,
    ];
    let answer = await runTumwaterPaseo([...argv, "--expect-title", input.title]);
    // An install older than the flag answers exactly this usage refusal for the unknown
    // argument: rerun the same call once without the flag, so the card keeps answering
    // exactly as it always has. Any other failure answers as today, and a flag-shaped
    // title's own refusal (the CLI's "needs a value") is a different sentence that surfaces
    // as the card's reply without a rerun.
    if (!answer.ok && answer.message === "unknown argument: --expect-title") {
      answer = await runTumwaterPaseo(argv);
    }
    if (!answer.ok) return { ok: false, message: answer.message };
    const value = answer.value as { ok?: unknown; message?: unknown } | null;
    if (value === null || typeof value !== "object")
      return { ok: false, message: "the answer call returned an unexpected shape" };
    if (typeof value["message"] === "string")
      return { ok: value["ok"] === true, message: value["message"] };
    return { ok: false, message: "the answer call carried no message" };
  });

}

/** The start handshake (plans/paseo-plugin.md "Setup"): `tumwater paseo status --contract 1`
 * with no `--cwd`. On failure it logs one line naming the reason and what to update and the
 * contributions stay inert; on success it flips the gate and starts the registry, which re-checks
 * every remembered checkout and spawns one `tumwater paseo watch` child per watchable one. */
async function handshake(
  server: PluginServerContext,
  registry: ReturnType<typeof createCheckoutRegistry>,
  disposed: () => boolean,
  pass: () => void,
): Promise<void> {
  const answer = await runTumwaterPaseo(["paseo", "status"]);
  if (!answer.ok) {
    console.error(`[tumwater] ${answer.message} — update tumwater from ${TUMWATER_INSTALL_URL}`);
    return;
  }
  // The handshake spawns a subprocess, so dispose can run before this point: stay inert then.
  if (disposed()) return;
  pass();
  // The usage source is the one contribution that registers after the handshake, on purpose:
  // Paseo 0.18.2 rejects a registration made during `contribute` ("Unrecognized keys: refresh,
  // cacheTtlMs" at usageSources[0], which fails the whole plugin load), while a late one is
  // ignored without harm. Move it into registerContributions when a Paseo release accepts it.
  server.registerUsageSource(
    createUsageSource({
      loadCheckouts: () => loadCheckoutsDocument(defaultCheckoutsFile()),
      fetchRows: fetchStatusRows,
    }),
  );
  void registry.start();
}
