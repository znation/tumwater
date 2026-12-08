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
  let disposed = false;
  void handshake(server, unregisters, () => disposed);
  return () => {
    disposed = true;
    for (const unregister of unregisters) unregister();
  };
}

/** The start handshake (plans/paseo-plugin.md "Setup"): `tumwater paseo status --contract 1`
 * with no `--cwd`. On failure it logs one line naming the reason and what to update; on success
 * the hooks gate their registration (today: the worktree config copy, server/worktree.ts). */
async function handshake(
  server: PluginServerContext,
  unregisters: Array<() => void>,
  disposed: () => boolean,
): Promise<void> {
  const answer = await runTumwaterPaseo(["paseo", "status"]);
  if (!answer.ok) {
    console.error(`[tumwater] ${answer.message} — update tumwater from ${TUMWATER_INSTALL_URL}`);
    return;
  }
  // The handshake spawns a subprocess, so dispose can run before this point: if it already
  // has, unregister at once instead of leaking a hook past the server's teardown.
  const unregister = registerWorktreeCopyHook(server);
  if (disposed()) unregister();
  else unregisters.push(unregister);
}
