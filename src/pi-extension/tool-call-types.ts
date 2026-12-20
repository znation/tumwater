/** The minimal structural types of pi's `tool_call` extension API, shared by the two bundled
 * guards that block calls: write-guard.ts (an edit or write landing outside the run's worktree)
 * and kill-guard.ts (a bash call that kills processes by pattern). pi itself loads the guard
 * files, so pi's real types stay out of the dependency tree and each guard keeps only the slice
 * of the API it uses — but the two guards' slice is one shape, so it lives here once instead of
 * mirrored in both. Type-only: both guards import these with `import type`, which tsc erases,
 * so the guards' compiled JS gains no runtime dependency and pi never loads this module. */

/** One `tool_call` event as a guard reads it: the tool's name and its raw input. */
export interface ToolCallLikeEvent {
  toolName?: unknown;
  input?: unknown;
}

/** pi's extension API surface the `tool_call` guards use: register one handler for the event.
 * The handler returns `{ block: true, reason }` to refuse the call or undefined to let it run;
 * `ctx.cwd` is the run's worktree, read through ctx-cwd.ts's ctxCwd (kill-guard's handler
 * ignores it). */
export interface ToolCallApi {
  on(
    event: "tool_call",
    handler: (
      event: ToolCallLikeEvent,
      ctx?: { cwd?: unknown },
    ) => { block: true; reason: string } | undefined,
  ): void;
}
