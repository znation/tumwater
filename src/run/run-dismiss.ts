/** The outcome-recording a run writes at its dismissal — the qa-flow ledger entry and the
 * feedback filing — shared by the two dismissal paths so the run that changed the tree
 * (run-stage.ts) and the no-change run (run-verdict.ts) file their flow and filing
 * identically. Before the split each path carried its own copy: the same try/catch, the same
 * `not recorded` warn wording, and the same issue_filed event, so a wording or guard drift
 * in one path could not show up in the other. Each recorder is bookkeeping that never fails
 * the run — a failed write warns and the run's outcome stands — and the caller keeps its own
 * guard (the cut-off runs record nothing, the changed path records even when the merge is
 * queued). The ci-parity recorder is deliberately NOT shared: only the no-change path writes
 * it, because a run that changed the tree has not verified main (run-stage.ts's comment). The
 * remote-CI recorder, by contrast, IS shared: the record is what GitHub reported on a pushed
 * sha, which a run's own diff cannot make false, so recording it on the changed path stops the
 * next run from fixing the same remote red again while the first fix waits to merge (the same
 * reasoning as the filing record above). */

import { logEventBestEffort } from "../events/events.js";
import { errorMessage } from "../text/text.js";
import { recordFiled } from "../observer/feedback-filings.js";
import { readRemoteCi, recordRemoteCi } from "../observer/remote-ci.js";
import { recordFlow } from "../observer/qa-coverage.js";

/** The dismissal path as a recorder reads it: the role to attribute the issue_filed event and
 * the warn sink for a failed write. Both run-stage.ts's and run-verdict.ts's contexts
 * satisfy it structurally, so no cross-import of their context types is needed. */
interface RunDismissCtx {
  role: string;
  warn: (message: string) => void;
}

/** Record a dismissed run's qa flow (observer/qa-coverage.ts's recordFlow) — a failed write
 * warns with the same wording on both dismissal paths. `summary` is the run's summary whatever
 * the flow result; the bug-only rule (the recordFlow shape carries a summary just for the bug
 * case) lives here, so a passed flow records none and callers pass their summary unguarded. */
export function recordDismissedFlow(
  ctx: RunDismissCtx,
  root: string,
  flow: string,
  result: "passed" | "bug",
  summary: string | undefined,
): void {
  try {
    recordFlow(root, flow, result, result === "bug" ? summary : undefined);
  } catch (err) {
    ctx.warn(`qa flow "${flow}" not recorded: ${errorMessage(err)}`);
  }
}

/** Record a dismissed run's remote-CI verdict (remote-ci.ts's recordRemoteCi) and page the
 * operator with a remote_ci_failed event when a sha turns failed — one page per sha, read from
 * the record before the write, so a failed ledger write still pages. A failed ledger write
 * warns with the same wording on both dismissal paths. Unlike the ci-parity
 * recorder (deliberately no-change-only), this one is shared by both paths: the record is what
 * GitHub reported on a pushed sha, which a run's own diff cannot make false, so a changed run
 * still writes it — recording it when a run commits a fix stops the next run from fixing the
 * same remote red again while the first fix waits to merge. */
export function recordDismissedRemote(
  ctx: RunDismissCtx,
  root: string,
  remote: { repo?: string; result: "passed" | "failed" | "pending" | "unavailable"; sha?: string; reason?: string },
): void {
  // `repo` is tagged by the runner only when the run's prompt carried the Remote CI block —
  // a record without it cannot be attributed to a repo, so it records nothing (the runner
  // never produces one without a target, so this is type honesty, not a live branch).
  if (remote.repo === undefined) return;
  const prev = readRemoteCi(root);
  // One page per sha turning failed (plans/remote-ci.md "Surfaces"): the record that was not
  // already failed at this sha is the flip, and a re-recorded failed sha logs nothing. The
  // event rides the previous record (read before the write) the way recordDismissedFiling logs
  // issue_filed before its write, so a failed ledger write still pages the operator.
  if (remote.result === "failed" && remote.sha !== undefined && (prev === null || !(prev.sha === remote.sha && prev.result === "failed"))) {
    logEventBestEffort(root, {
      source: ctx.role,
      type: "remote_ci_failed",
      sha: remote.sha,
      repo: remote.repo,
    });
  }
  try {
    recordRemoteCi(root, remote.repo, remote.result, Date.now(), remote.sha, remote.reason);
  } catch (err) {
    ctx.warn(`remote CI result not recorded: ${errorMessage(err)}`);
  }
}

/** Record a dismissed run's feedback filing (observer/feedback-filings.ts's recordFiled) and
 * log the issue_filed event so the filing reaches the operator's activity feed — a failed
 * ledger write warns with the same wording on both dismissal paths. */
export function recordDismissedFiling(
  ctx: RunDismissCtx,
  root: string,
  filed: { issue: number; title: string },
): void {
  logEventBestEffort(root, {
    source: ctx.role,
    type: "issue_filed",
    issue: filed.issue,
    title: filed.title,
  });
  try {
    recordFiled(root, filed.issue, filed.title);
  } catch (err) {
    ctx.warn(`feedback filing #${filed.issue} not recorded: ${errorMessage(err)}`);
  }
}
