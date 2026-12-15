/** The role view's next-run preview — "what will its next run look like?": the one
 * loadRunnerState read for this role (its own state file, shared with the cap helper's sibling
 * set), the prompt assembled through the preview seam (read, never consumed, so an inspection
 * costs the role nothing queued), and the schedule fields surfaced read-only from that same
 * state. Split out of role-view.ts so the collector stays a thin spread of named helpers. */

import type { TumwaterConfig } from "../config/config-schema.js";
import { deferredRolePrompts } from "../inbox/inbox.js";
import type { RunnerState } from "../runner/runner-state-types.js";
import { loadRunnerState } from "../runner/runner-state-load.js";
import { yieldMultiplierFor } from "../scheduling/backoff.js";
import { assembleRunPrompt } from "../run/run-prompt.js";
import type { RoleScheduleView } from "./role-view-payload.js";

/** The role view's next-run preview: the runner state, the next prompt assembled through the
 * preview seam (read, never consumed), the schedule fields, and any deferred-inbox count. */
export function previewRun(
  root: string,
  cfg: TumwaterConfig,
  role: string,
  now: number,
): {
  state: RunnerState;
  nextPrompt: string | null;
  schedule: RoleScheduleView;
  deferredInbox: { count: number; nextAt: number } | null;
} {
  // One state read serves the next-run preview below. The load's future-stamp horizon is the
  // payload's own `now`, so a stamp the page ages against `now` reads the same in the load.
  const state = loadRunnerState(root, role, now);
  const deferredInbox = deferredRolePrompts(root, role, now);
  // A deferred prompt is not deliverable, so the preview never embeds it (peek skips it); the
  // role's next scheduled run still executes its charter and finds work, so nextPrompt stays
  // that prompt rather than reading as "nothing to do". The deferral is named beside it via
  // deferredInbox.
  const nextPrompt =
    assembleRunPrompt({
      root,
      config: cfg,
      role,
      state,
      preview: true,
    })?.prompt ?? null;

  return {
    state,
    nextPrompt,
    schedule: {
      nextRunAt: state.nextRunAt,
      backoffSeconds: state.backoffSeconds,
      yieldMultiplier: yieldMultiplierFor(state),
      ...(state.lastRunEndedAt !== undefined ? { lastRunEndedAt: state.lastRunEndedAt } : {}),
    },
    deferredInbox,
  };
}
