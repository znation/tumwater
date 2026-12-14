/** The worktree hook (plans/paseo-plugin.md "Setup"): Paseo's `worktree.create.after` runs
 * `tumwater paseo worktree-created --source <sourceCheckout> --worktree <path>`, which copies
 * an ignored `tumwater.json` from the source checkout into the new worktree. A failure is
 * logged and never fails Paseo's worktree: the pure half in `shared/worktree-hook.ts` owns the
 * argv and the log-and-return cascade, so this shell only wires the SDK's hook registration and
 * the real CLI call. Registered with the rest, synchronously (Paseo snapshots contributions
 * when the plugin's `contribute` returns); on a machine without a usable `tumwater` install
 * the CLI call fails and is logged, which is harmless. */

import type { PluginServerContext } from "@getpaseo/plugin/server";
import { runWorktreeCopyHook } from "../shared/worktree-hook.js";
import { runTumwaterPaseo } from "./tumwater-cli.js";

/** Register the hook and return the unregistrant. */
export function registerWorktreeCopyHook(server: PluginServerContext): () => void {
  return server.addHook("worktree.create.after", ({ worktree }) =>
    runWorktreeCopyHook(worktree, runTumwaterPaseo, (message) => console.error(message)),
  );
}
