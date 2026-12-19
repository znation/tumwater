/** Recording a director's verdict on one mirrored-or-open GitHub issue (plans/github-issues.md
 * part 4b/5). The director's reply carries an `ISSUE:` line; the run records it in the issues
 * ledger only after a successful run, so a failed or interrupted run leaves no record. A decline
 * holds the issue until GitHub's copy changes; a fix holds permanently, but only once the cited
 * commit is an ancestor of the base branch, so an unknown sha never latches. */

import { logEventBestEffort } from "../events/events.js";
import { isMergedInto, resolveCommitSha } from "../git/git.js";
import type { IssueOutcome } from "../verdict/reply-contract.js";
import { queuedIssueNumber } from "./issue-queue.js";
import {
  changeStamp,
  ISSUE_RETRY_HOLD_MS,
  updateGithubIssuesLedger,
} from "./github-issues-state.js";

/** Record one director verdict in the ledger. Nothing is written when there is no ledger or the
 * issue is not in its `open` list. A decline logs one `github_issue_declined` event; a fix is
 * recorded, as its full commit id, only when `git merge-base --is-ancestor <sha> <mainBranch>`
 * holds. Both records go onto the ledger as it stands at the moment of the write, under the ledger
 * lock (the scan, the close pass and the queue run on the orchestrator's poll and take seconds on
 * `gh` and git), so a verdict never drops what they recorded and their rewrite never drops the
 * verdict. */
export async function recordIssueOutcome(
  root: string,
  outcome: IssueOutcome,
  mainBranch: string,
  source: string,
  now: number = Date.now(),
): Promise<void> {
  const key = String(outcome.issue);
  if ("declined" in outcome) {
    const written = updateGithubIssuesLedger(root, (current) => {
      const row = current?.open.find((issue) => issue.number === outcome.issue);
      if (!current || !row) return null;
      current.declined = {
        ...current.declined,
        [key]: { at: now, updatedAt: changeStamp(row), reason: outcome.declined },
      };
      return current;
    });
    if (written === null) return;
    logEventBestEffort(root, {
      source,
      type: "github_issue_declined",
      repo: written.repo,
      issue: outcome.issue,
      reason: outcome.declined,
    });
    return;
  }
  if (!(await isMergedInto(root, outcome.fixedIn, mainBranch))) return;
  // Stored as the full commit id: the close step dedupes it against `git log`'s full shas, so a
  // short sha would be cited twice.
  const sha = await resolveCommitSha(root, outcome.fixedIn);
  if (!sha) return;
  updateGithubIssuesLedger(root, (current) => {
    if (!current?.open.some((issue) => issue.number === outcome.issue)) return null;
    current.fixedIn = { ...current.fixedIn, [key]: { sha, at: now } };
    return current;
  });
}

/** Give an issue back to the mirror's queue early when the director run the queue started never
 * settled it (BUGS.md 2026-11-22). The queue's `queued` record holds an issue out of the offer
 * for 24 h, a rule written for a prompt that is still sitting in the director's inbox; a run that
 * dequeued the prompt and died without recording a verdict (a checkpoint abort, an error, an
 * abort) leaves the issue neither mirrored nor declined and waits the full day for its next
 * offer, one issue at a time. This restarts that record's hold at `now` and shortens it to
 * `ISSUE_RETRY_HOLD_MS`: the next poll after one retry interval can re-offer the issue, while the
 * returned prompt is being retried the restarted hold keeps the poll from queueing a duplicate.
 * `userPrompt` is the prompt the run ran (null for a role runner); only a prompt the mirror
 * composed — one opening `GitHub issue #<n>` — names an issue, so a director run on any other
 * request changes nothing. The caller calls this only for a run that recorded no verdict — a
 * recorded decline or fix already holds the issue by its own record. Nothing is written when
 * there is no ledger, or when the issue has no `queued` record — a record `queueOneIssue`
 * rewrites fresh on the next queue, so a shortened hold never outlives the re-queue. Returns
 * whether a record was shortened. */
/** The two hold-restart writes' shared body: resolve the prompt's issue number, then under the
 * ledger lock restart that issue's `queued` record's hold at `now` — writing the shortened
 * `recheckAfterMs` span when `retryHoldMs` is given, dropping any shortened span when it is not.
 * Nothing is written when there is no ledger, no `queued` record, or the prompt names no issue;
 * returns whether a record was rewritten. */
function restartQueuedHold(
  root: string,
  userPrompt: string | null,
  now: number,
  retryHoldMs?: number,
): boolean {
  const issue = queuedIssueNumber(userPrompt ?? "");
  if (issue === null) return false;
  const key = String(issue);
  return updateGithubIssuesLedger(root, (current) => {
    const queued = current?.queued?.[key];
    if (!current || queued === undefined) return null;
    const restarted = { ...queued, at: now };
    if (retryHoldMs === undefined) delete restarted.recheckAfterMs;
    else restarted.recheckAfterMs = retryHoldMs;
    current.queued = { ...current.queued, [key]: restarted };
    return current;
  }) !== null;
}

export function releaseIssueRetryHold(
  root: string,
  userPrompt: string | null,
  now: number = Date.now(),
): boolean {
  return restartQueuedHold(root, userPrompt, now, ISSUE_RETRY_HOLD_MS);
}

/** Restore an issue's full timed hold after a director run pinned a change that may carry the
 * issue's mirroring entry. A retry release may already have shortened the record's hold
 * (`recheckAfterMs`) when an earlier run over the same issue died unsettled; without this the
 * shortened span would outlive that failure and re-offer the issue before the pinned entry
 * reaches the mirror's `mirrors` set at merge, mirroring it twice. Restarts the hold at `now`
 * and drops the shortened span, so the record reads as a fresh queue entry (the queue's 24 h
 * default). Nothing is written when there is no ledger, no `queued` record, or the prompt names
 * no issue. Returns whether a record was restored. */
export function restoreIssueTimedHold(
  root: string,
  userPrompt: string | null,
  now: number = Date.now(),
): boolean {
  return restartQueuedHold(root, userPrompt, now);
}
