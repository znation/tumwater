/** The pure half of the worktree hook (plans/paseo-plugin.md "Setup"): the argv the hook
 * builds and the failure cascade around the CLI call — a failed answer or a thrown error is
 * logged as `[tumwater] no tumwater.json copy into <path>: <reason>` and never rethrown, so a
 * worktree whose copy fails still gets its worktree. The SDK shell in server/worktree.ts
 * stays thin — this module imports neither the SDK nor zod, so the root suite drives it the
 * way the agent-tool-map and provider-update halves are driven. */

/** A parsed `tumwater paseo …` answer, structurally the shell's `TumwaterAnswer`: a value,
 * or the sentence to show when there is none. */
export type WorktreeCopyAnswer = { ok: true; value: unknown } | { ok: false; message: string };

/** The fields of the `worktree.create.after` request the hook reads. */
export type WorktreeCreatedFields = { sourceCheckout: string; path: string };

/** Build the argv the hook runs: `paseo worktree-created --source <sourceCheckout>
 * --worktree <path>` — the wire contract src/cli's `paseo worktree-created` parser reads. */
export function worktreeCreatedArgv(fields: WorktreeCreatedFields): string[] {
  return ["paseo", "worktree-created", "--source", fields.sourceCheckout, "--worktree", fields.path];
}

/** Run the copy through `run` and report failure through `log` (the shell passes
 * `console.error`). A failed answer logs its message; a thrown error logs its message when it
 * is an `Error` and its `String` otherwise. Nothing here throws at the caller: Paseo's worktree
 * succeeds even when the copy of `tumwater.json` did not. */
export async function runWorktreeCopyHook(
  fields: WorktreeCreatedFields,
  run: (args: string[]) => Promise<WorktreeCopyAnswer>,
  log: (message: string) => void,
): Promise<void> {
  try {
    const answer = await run(worktreeCreatedArgv(fields));
    if (!answer.ok)
      log(`[tumwater] no tumwater.json copy into ${fields.path}: ${answer.message}`);
  } catch (error) {
    log(
      `[tumwater] no tumwater.json copy into ${fields.path}: ${String(error instanceof Error ? error.message : error)}`,
    );
  }
}
