/** The worktree hook (plans/paseo-plugin.md "Setup"): Paseo's `worktree.create.after` runs
 * `tumwater paseo worktree-created --source <sourceCheckout> --worktree <path>`, which copies
 * an ignored `tumwater.json` from the source checkout into the new worktree. A failure is
 * logged and never fails Paseo's worktree: the hook catches everything and returns. Registered
 * only after the start handshake succeeds, so a machine without a usable `tumwater` install
 * registers nothing. */

import type { PluginServerContext } from "@getpaseo/plugin/server";
import { runTumwaterPaseo } from "./tumwater-cli.js";

/** Register the hook and return the unregistrant. */
export function registerWorktreeCopyHook(server: PluginServerContext): () => void {
  return server.addHook("worktree.create.after", async ({ worktree }) => {
    try {
      const answer = await runTumwaterPaseo([
        "paseo",
        "worktree-created",
        "--source",
        worktree.sourceCheckout,
        "--worktree",
        worktree.path,
      ]);
      if (!answer.ok)
        console.error(`[tumwater] no tumwater.json copy into ${worktree.path}: ${answer.message}`);
    } catch (error) {
      console.error(
        `[tumwater] no tumwater.json copy into ${worktree.path}: ${String(error instanceof Error ? error.message : error)}`,
      );
    }
  });
}
