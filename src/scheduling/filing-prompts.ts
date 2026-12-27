/** Tie an operator-filed entry's wake prompt to its entry: before a poll admits a runner on
 * its inbox, drop every filing prompt whose entry is closed, ineligible, or held by a sibling,
 * and let a free filing prompt claim that exact entry. Without this tie a prompt queued at
 * filing time starts a second run on an entry a sibling already holds (or one already fixed),
 * and the stage's held-entry check reverts the duplicate work. */
import type { RoleRunner } from "../runner/runner.js";
import type { SchedulingScope } from "./scope.js";
import { baseRoleOf } from "../roles/runner-ids.js";
import { BUGFIX_ROLE } from "../roles/roles.js";
import { filingWakeOf } from "../backlog/backlog-write.js";
import { entryKey } from "../backlog/backlog-parts.js";
import { eligibleEntries } from "../backlog/backlog-eligibility.js";
import { listedKeys } from "./claims.js";
import { queuedRolePromptRecords } from "../inbox/inbox.js";
import { cancelQueuedFile } from "../inbox/inbox-cancel.js";
import { deliverableAt, stripNotBeforeMarker } from "../inbox/prompt-not-before.js";

/** The filing kind a work base role's queue carries, or null for a role no filing wakes. */
function filingKindOf(base: string): "bug" | "plan" | null {
  if (base === BUGFIX_ROLE) return "bug";
  if (base === "feature") return "plan";
  return null;
}

/** The entry key of the oldest deliverable prompt when it is a filing wake for this runner's
 * base role, else null. */
export function headFilingKey(scope: SchedulingScope, runner: RoleRunner): string | null {
  const expected = filingKindOf(baseRoleOf(runner.role));
  if (expected === null) return null;
  const head = queuedRolePromptRecords(scope.root, runner.role)
    .find((e) => deliverableAt(e.notBeforeMs, scope.now));
  if (!head) return null;
  const filing = filingWakeOf(stripNotBeforeMarker(head.text));
  if (filing?.kind !== expected) return null;
  return entryKey(filing.title);
}

/** Drop every deliverable filing prompt in this runner's queue whose entry is not free: no
 * longer listed in the open section, held or ineligible for its base role, or (when the runner
 * already owns the entry) left alone. Each dropped prompt logs the store's prompt_cancelled
 * event. */
export function reconcileFilingPrompts(scope: SchedulingScope, runner: RoleRunner): void {
  const base = baseRoleOf(runner.role);
  const expected = filingKindOf(base);
  if (expected === null) return;
  const group = scope.claimGroups.get(base);
  const listed = listedKeys(scope.root, base);
  const eligibleKeys = group
    ? group.eligibleKeys
    : new Set(eligibleEntries(scope.root, base).map((e) => e.key));
  for (const rec of queuedRolePromptRecords(scope.root, runner.role)) {
    if (!deliverableAt(rec.notBeforeMs, scope.now)) continue;
    const filing = filingWakeOf(stripNotBeforeMarker(rec.text));
    if (filing?.kind !== expected) continue;
    const key = entryKey(filing.title);
    const own = runner.state.claim?.key === key;
    const free =
      listed.has(key) &&
      (own ||
        (group?.hold !== true &&
          eligibleKeys.has(key) &&
          !(group?.held.has(key) ?? false)));
    if (!free) cancelQueuedFile(scope.root, runner.role, rec.file);
  }
}
