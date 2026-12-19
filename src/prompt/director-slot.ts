import { queuedRolePrompts } from "../inbox/inbox.js";
import { submitPrompt } from "../inbox/inbox-submit.js";
import { hasUnmergedPin } from "../runner/runner-leftover.js";
import { DIRECTOR_ROLE } from "../roles/roles.js";
import { errorMessage } from "../text/text.js";

/** The injectable seams the automatic director-prompt requesters share, so a test pins each
 * refusal without a real pin, a real inbox, or a broken one. Readers:
 * check-declaration-request.ts's `requestCheckDeclaration` (which adds its retry-gate seams) and
 * principles-consolidation.ts's `requestPrinciplesConsolidation`. */
export interface DirectorRequestSeams {
  /** Whether a director run is in flight right now; the orchestrator passes the director
   * runner's `state.running` — true while the run is parked for a permit as well as while it
   * is running (plans/director-counts.md part 1/6). */
  directorBusy?: boolean;
  /** The held-pin probe (default `hasUnmergedPin`). */
  hasPin?: (root: string, role: string) => Promise<boolean>;
  /** The enqueue (default `submitPrompt`). */
  submit?: (root: string, text: string) => string;
}

/** Whether the director has an idle slot for one more automatic prompt: no prompt this
 * requester's lead already queued (one assignment at a time), no director run in flight, and no
 * unmerged pin the director holds (its prompt written but not yet merged). The requesters' own
 * verdict checks (a declared check, the over-cap file) run before this, so a caller short-circuits
 * them first; each guard's reason stays in the caller's doc. */
export async function directorIdleSlot(
  root: string,
  lead: string,
  seams: DirectorRequestSeams,
): Promise<boolean> {
  if (queuedRolePrompts(root, DIRECTOR_ROLE).some((p) => p.startsWith(lead))) return false;
  if (seams.directorBusy) return false;
  const hasPin = seams.hasPin ?? hasUnmergedPin;
  return !(await hasPin(root, DIRECTOR_ROLE));
}

/** Enqueue `text` through the seam (default `submitPrompt`), catching a throw into
 * `{ ok: false, error }` so a broken inbox can never end the poll loop. `{ ok: true }` on a
 * queued prompt; the caller maps it to its own result shape and runs its success bookkeeping. */
export function submitDirectorPrompt(
  root: string,
  text: string,
  seams: DirectorRequestSeams,
): { ok: true } | { ok: false; error: string } {
  try {
    (seams.submit ?? submitPrompt)(root, text);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}
