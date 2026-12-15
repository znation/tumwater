/** The cwd of pi's per-event handler ctx — the one home of the rule that pi hands handlers a
 * ctx whose `cwd` is unvalidated (a torn or foreign wire shape can carry a non-string), so it
 * reads as a string or falls back to the run's own directory. Never throws.
 *
 * pi itself loads the bundled extensions, so the shape stays structural and the real pi types
 * stay out of the dependency tree, as in context-usage.ts and message-text.ts. Readers:
 * write-guard.ts's `tool_call` guard and checkpoint.ts's `turn_end` and `session_before_compact`
 * handlers, each of which git-reads or path-checks against the worktree the run is in. */

/** The cwd to act in for one handler ctx: `ctx.cwd` when it is a string, else `process.cwd()`. */
export function ctxCwd(ctx: { cwd?: unknown } | undefined): string {
  return typeof ctx?.cwd === "string" ? ctx.cwd : process.cwd();
}
