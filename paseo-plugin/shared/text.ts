/** The plugin's one home for the message-of-a-thrown-value idiom: an `Error`'s `.message`,
 * `String(error)` otherwise. The plugin is its own package with no runtime dependency, so it
 * keeps its own copy of the idiom src/text/text.ts's `errorMessage` owns for the main package.
 * Readers: server/checkouts.ts (the watch-session failure logs) and shared/worktree-hook.ts
 * (the worktree copy-failure cascade). */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
