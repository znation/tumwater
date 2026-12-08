/** The plugin server entry: register the Tumwater provider, then run the handshake —
 * `tumwater paseo status --contract 1` with no `--cwd`. On failure it logs one line naming the
 * reason and what to update; the provider stays registered so its installation section can point
 * at the fix. Later parts (watcher, badges, hooks — plans/paseo-plugin.md "Series") gate their
 * registrations on this result. */

import type { PluginServerContext } from "@getpaseo/plugin/server";
import { buildTumwaterProvider } from "./server/provider.js";
import { TUMWATER_INSTALL_URL } from "./server/provider.js";
import { registerWorktreeCopyHook } from "./server/worktree.js";
import { runTumwaterPaseo } from "./server/tumwater-cli.js";

export default function contribute(server: PluginServerContext): () => void {
  server.registerProvider(buildTumwaterProvider());
  const unregisters: Array<() => void> = [];
  void handshake(server, unregisters);
  return () => {
    for (const unregister of unregisters) unregister();
  };
}

/** The start handshake (plans/paseo-plugin.md "Setup"): `tumwater paseo status --contract 1`
 * with no `--cwd`. On failure it logs one line naming the reason and what to update; on success
 * the hooks gate their registration (today: the worktree config copy, server/worktree.ts). */
async function handshake(server: PluginServerContext, unregisters: Array<() => void>): Promise<void> {
  const answer = await runTumwaterPaseo(["paseo", "status"]);
  if (!answer.ok) {
    console.error(`[tumwater] ${answer.message} — update tumwater from ${TUMWATER_INSTALL_URL}`);
    return;
  }
  unregisters.push(registerWorktreeCopyHook(server));
}
