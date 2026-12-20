/** The hourly read of a project's open GitHub issues (plans/github-issues.md, parts 2/5). The
 * orchestrator's poll calls pollGithubIssues, which runs one scan per interval and records what it
 * read in the ledger (github-issues-state.ts). The scan only reads GitHub, through the operator's
 * `gh`: it writes nothing to the backlog and nothing to GitHub. */

import type { TumwaterConfig } from "../config/config-schema.js";
import { logEventBestEffort, TUMWATER_SOURCE } from "../events/events.js";
import { envPath } from "../files/files.js";
import { queuedRolePrompts } from "../inbox/inbox.js";
import { submitRolePrompt } from "../inbox/inbox-submit.js";
import { githubTarget } from "../observer/remote-ci.js";
import { requestWake } from "../operator/operator-intent.js";
import { DIRECTOR_ROLE } from "../roles/roles.js";
import { errorMessage } from "../text/text.js";
import { closeFixedIssues } from "./issue-close.js";
import { registerProcessCache } from "../process/process-caches.js";
import { ghApiJsonList, ghReadiness, ghRunner, type GhApiListFailure, type GhRunner } from "./gh.js";
import { MAINTAINER_ASSOCIATIONS, settleComments } from "./issue-comments.js";
import { mirrorsAtTip } from "./issue-mirrors.js";
import { nextIssuePrompt, type QueuedIssue } from "./issue-queue.js";
import {
  changeStamp,
  cutExcerpt,
  keepNewestIssueRows,
  readGithubIssues,
  updateGithubIssuesLedger,
  type GhState,
  type GithubIssueNote,
  type GithubIssueRow,
  type GithubIssuesLedger,
} from "./github-issues-state.js";

/** The first scan runs this long after the team starts (decision 5). */
const FIRST_ISSUE_SCAN_DELAY_MS = 60_000;

/** The listing asks for this many issues a page and reads at most this many pages, so one scan is
 * at most 500 issues (decision 5). */
export const ISSUES_PER_PAGE = 100;
export const MAX_ISSUE_PAGES = 5;

/** The most characters of a trusted issue's body the ledger keeps (decision 5). */
export const BODY_EXCERPT_MAX_CHARS = 2500;

const MS_PER_MINUTE = 60_000;
const DEFAULT_SCAN_INTERVAL_MINUTES = 60;

/** How often the close pass re-checks the `waitingPush` records between scans, so a push closes its
 * issue within minutes rather than on the next hourly scan (INV-DE7). */
const WAITING_PUSH_RECHECK_MS = 5 * MS_PER_MINUTE;

/** The scan's clock: the time the next scan is due, and the time the next re-check of the
 * `waitingPush` records is due (absent until the first close pass or re-check has run). */
export interface IssueScanClock {
  nextAt: number;
  nextCloseAt?: number;
}

/** A fresh clock: the first scan is due one delay after the team starts. */
export function newIssueScanClock(now: number = Date.now()): IssueScanClock {
  return { nextAt: now + FIRST_ISSUE_SCAN_DELAY_MS };
}

/** Whether a scan is due: the clock's time has come. */
export function dueForIssueScan(nextAt: number, now: number): boolean {
  return now >= nextAt;
}

/** How long a resolved GitHub target is reused by the queue step. The target is the base
 * branch's remote URL (`owner/name`) and branch — it changes only when the operator rewires the
 * checkout's remote, so the orchestrator's 2 s poll does not need a fresh read: `githubTarget`
 * spawns a `git config` subprocess (measured ~10 ms per call on this repo), which at
 * one poll per 2 s is ~60 spawns a minute for an answer that is effectively static. Throttled by
 * time rather than keyed on a file, as in status/status-install.ts: the answer comes from git
 * config, not a file whose stat we can watch. */
const TARGET_POLL_THROTTLE_MS = 60_000;

/** Safety cap, as in files/stat-cache.ts: many short-lived roots (tests) cannot grow the map
 * unbounded. */
const MAX_TARGET_ROOTS = 64;

const targetCache = new Map<string, { at: number; target: { repo: string; branch: string } | null }>();

/** `githubTarget` for the per-poll queue step: the answer is recomputed at most once per
 * TARGET_POLL_THROTTLE_MS per root. A null answer (no GitHub remote) is cached too, so a repo
 * with no mirror target costs no spawns per poll either; it re-reads after the window. The
 * caller owns the returned object. The hourly scan and close paths keep the fresh
 * `githubTarget` read. */
export async function githubTargetForPoll(
  root: string,
  config: TumwaterConfig,
  now: number = Date.now(),
): Promise<{ repo: string; branch: string } | null> {
  const hit = targetCache.get(root);
  if (hit && now - hit.at < TARGET_POLL_THROTTLE_MS) return hit.target ? { ...hit.target } : null;
  const target = await githubTarget(root, config);
  if (targetCache.size >= MAX_TARGET_ROOTS) targetCache.clear();
  targetCache.set(root, { at: now, target });
  return target ? { ...target } : null;
}

/** Forget every cached target (tests). */
export function resetGithubTargetCache(): void {
  targetCache.clear();
}

registerProcessCache(resetGithubTargetCache);

/** Whether an open issue is one a maintainer stands behind (decision 4): its author association
 * is OWNER, MEMBER or COLLABORATOR, it carries the mirror label, or every issue counts. */
export function isTrustedIssue(
  issue: { authorAssociation?: string; labels: string[] },
  authors: "collaborators" | "anyone",
  mirrorLabel: string,
): boolean {
  if (authors === "anyone") return true;
  if (issue.labels.includes(mirrorLabel)) return true;
  return MAINTAINER_ASSOCIATIONS.includes(issue.authorAssociation ?? "");
}

/** The fields of one issue from `gh api repos/<repo>/issues` that the scan reads. */
interface RawIssue {
  number: number;
  title: string;
  html_url: string;
  body?: string | null;
  updated_at: string;
  author_association?: string;
  user?: { login?: string } | null;
  labels?: (string | { name?: string })[];
  pull_request?: unknown;
  /** How many comments GitHub holds on the issue, from anyone. */
  comments?: number;
}

function asIssue(value: unknown): RawIssue | null {
  if (typeof value !== "object" || value === null) return null;
  const raw = value as RawIssue;
  return typeof raw.number === "number" ? raw : null;
}

type ListResult = { ok: true; issues: RawIssue[]; capped: boolean } | { ok: false; reason: string };

/** The scan's own wording for each way a `gh api` list read can fail (ghApiJsonList's kinds). */
const LIST_FAIL_REASONS: Record<GhApiListFailure, string> = {
  call: "gh api could not list the issues",
  json: "gh api replied with unreadable JSON",
  shape: "gh api did not reply with a list of issues",
};

/** Every open issue of the repo, one request per page of ISSUES_PER_PAGE, up to MAX_ISSUE_PAGES.
 * One page at a time, since `gh api --paginate` has no page cap and prints each page as its own
 * JSON array. The listing includes pull requests, which the scan drops. A failed or malformed
 * page fails the whole listing, so a partial read is never recorded as the full set.
 * `capped` says the walk ran out of pages with a full page still in hand — the listing was cut
 * short, so open issues exist that this scan never saw. That flag is what keeps an upstream-close
 * record honest: the scan records an open issue it no longer sees as closed upstream only when the
 * listing that failed to see it is known to be complete (INV-DG1). */
async function listOpenIssues(run: GhRunner, repo: string): Promise<ListResult> {
  const issues: RawIssue[] = [];
  let capped = true;
  for (let page = 1; page <= MAX_ISSUE_PAGES; page++) {
    const reply = await ghApiJsonList(
      run,
      `repos/${repo}/issues?state=open&per_page=${ISSUES_PER_PAGE}&page=${page}`,
    );
    if (!reply.ok) return { ok: false, reason: LIST_FAIL_REASONS[reply.kind] };
    for (const value of reply.batch) {
      const raw = asIssue(value);
      if (raw && raw.pull_request === undefined) issues.push(raw);
    }
    if (reply.batch.length < ISSUES_PER_PAGE) {
      capped = false;
      break;
    }
  }
  return { ok: true, issues, capped };
}

/** The listing's comment count for one raw issue: a finite non-negative number, else 0. */
function commentCount(raw: RawIssue): number {
  const count = raw.comments;
  return typeof count === "number" && Number.isFinite(count) && count > 0 ? count : 0;
}

/** One ledger row from one raw issue. */
function toRow(
  raw: RawIssue,
  authors: "collaborators" | "anyone",
  mirrorLabel: string,
  mirrored: ReadonlySet<number>,
): GithubIssueRow {
  const labels = (raw.labels ?? [])
    .map((label) => (typeof label === "string" ? label : label.name ?? ""))
    .filter((name) => name !== "");
  const trusted = isTrustedIssue({ authorAssociation: raw.author_association, labels }, authors, mirrorLabel);
  const row: GithubIssueRow = {
    number: raw.number,
    title: raw.title,
    url: raw.html_url,
    author: raw.user?.login ?? "",
    trusted,
    mirrored: mirrored.has(raw.number),
    labels,
    updatedAt: raw.updated_at,
  };
  if (raw.author_association !== undefined) row.authorAssociation = raw.author_association;
  if (trusted) row.bodyExcerpt = cutExcerpt(raw.body ?? "", BODY_EXCERPT_MAX_CHARS);
  return row;
}

/** Record the issues GitHub stopped listing, and keep the records the previous scan carried.
 * One record per row of `previous.open` whose number appears in neither the fresh listing nor the
 * ledger's `closedRows` — so an issue tumwater closed, an issue that merely reopened, and the first
 * scan of a repo (no `previous`) record nothing. A record is that issue's last full row with
 * `closedAt` set to this scan's instant and GitHub's own `updatedAt` kept, so the read can age it
 * both ways. Carried records whose number the listing reports open again are dropped, the same
 * rule the reopen filter above applies to `closedRows`. The trim keeps the `ISSUE_ROW_LIST_MAX`
 * newest `closedAt` (a tie breaking toward the higher number) and stores
 * the list back in ascending number order, the order the read prints. Only a complete listing may
 * record a new loss: a walk cut short at `MAX_ISSUE_PAGES` never saw the issue, so it cannot have
 * missed it, and `recordLosses` is false for that walk — but the rows it does list can still clear
 * a previous loss that reopened. Mutates the ledger; the only other record a loss settles is
 * `waitingPush`, which is dropped for a lost issue because the push banner promises a close GitHub
 * has already made — `closed`, `queued` and `declined` records stay owed even though GitHub no
 * longer lists the issue, since they are the read's history and `isReopened`'s clock, not a
 * promise of a future close. Each newly recorded loss also logs one
 * `github_issue_upstream_closed` event naming the repo, the issue and GitHub's last word on it, so
 * the operator's log says what the ledger-only record cannot: a row already sitting in
 * `upstreamClosed` logs nothing, so a loss is logged once, not once per scan. */
function recordUpstreamCloses(
  root: string,
  ledger: GithubIssuesLedger,
  previous: GithubIssuesLedger | null,
  now: number,
  recordLosses: boolean,
): void {
  const openNumbers = new Set(ledger.open.map((row) => row.number));
  // Both carried lists pass the same `Array.isArray` guard every other reader uses: a hand-edited
  // or foreign-generation ledger holding a non-list under one of these keys costs the mirror that
  // list and nothing more, instead of throwing and stopping the scan from writing the ledger.
  const closedRows = Array.isArray(ledger.closedRows) ? ledger.closedRows : [];
  const closedNumbers = new Set(closedRows.map((row) => row.number));
  const lost = recordLosses
    ? (previous?.open ?? [])
        .filter((row) => !openNumbers.has(row.number) && !closedNumbers.has(row.number))
        .map((row) => ({ ...row, closedAt: now }))
    : [];
  for (const row of lost) {
    logEventBestEffort(root, {
      source: TUMWATER_SOURCE,
      type: "github_issue_upstream_closed",
      repo: ledger.repo,
      issue: row.number,
      updatedAt: row.updatedAt,
    });
  }
  const previousUpstreamClosed = Array.isArray(previous?.upstreamClosed) ? previous.upstreamClosed : [];
  const carried = previousUpstreamClosed.filter((row) => !openNumbers.has(row.number));
  // Nothing to say: the list is dropped rather than left as whatever the spread carried over, so a
  // lost issue that came back leaves no record behind.
  if (carried.length === 0 && lost.length === 0) {
    delete ledger.upstreamClosed;
    return;
  }
  ledger.upstreamClosed = keepNewestIssueRows(carried, lost, (row) => row.closedAt ?? 0);
  dropLostWaitingPush(ledger, ledger.upstreamClosed);
}

/** Drop the `waitingPush` records of issues the stored upstream-close list holds. The banner built
 * from that map promises a close that happens when main is pushed, and GitHub has already made it
 * for a lost issue, so the promise can never be kept — the same never-clearing-banner class INV-DE4
 * settled for declined issues. Every number in the list is consulted, not just this scan's new
 * losses, so a ledger written by a build that dropped nothing self-heals on its next complete
 * listing. A key the list does not hold keeps its record, and an emptied map is deleted rather
 * than left as `{}`. The copy-then-`delete` idiom is the one `closeOne` uses in
 * src/github/issue-close.ts; candidacy for a close never consults this map — `closeCandidates`
 * re-derives the fix commits — so a reopened issue gets a fresh record from the next close pass. */
function dropLostWaitingPush(ledger: GithubIssuesLedger, lost: readonly GithubIssueRow[]): void {
  if (ledger.waitingPush === undefined) return;
  const lostNumbers = new Set(lost.map((row) => row.number));
  const waiting = { ...ledger.waitingPush };
  let dropped = false;
  for (const key of Object.keys(waiting)) {
    if (!lostNumbers.has(Number(key))) continue;
    delete waiting[key];
    dropped = true;
  }
  if (!dropped) return;
  if (Object.keys(waiting).length === 0) delete ledger.waitingPush;
  else ledger.waitingPush = waiting;
}

/** Advance or keep each mirrored issue's baseline: for every listed open trusted row that is
 * mirrored, record the change stamp the mirror entry was set from (`changeStamp`, stored in the
 * `mirrored` record's `updatedAt`), so a later edit or trusted comment on GitHub's copy makes the
 * issue due again (`isMirroredChanged`) while an untrusted comment, which leaves the stamp alone,
 * does not. The record is written when no record exists yet (the first scan that observes the
 * mirror), when the row still carries the recorded stamp (the issue is quiet, so the record
 * refreshes its instant), and once the queue has re-offered the issue in its edited state (a
 * `queued` record carrying the row's current stamp — the plan's "the record stays at the mirrored
 * state until the queue re-offers, at which point the quiet scan re-baselines"). A row whose stamp
 * differs from the recorded baseline is otherwise left alone: the record stays at the mirrored
 * state until that re-offer, so silent drift is never absorbed. Rebuilding from the open list
 * drops a record when its issue leaves the list or stops being mirrored, and an emptied map is
 * deleted rather than left as `{}`. A scan that made no listing (gh unusable or a failed read)
 * does not call this, so it never advances a baseline on a list it did not read. Mutates the
 * ledger. */
function recordMirroredBaselines(
  ledger: GithubIssuesLedger,
  previous: GithubIssuesLedger | null,
  now: number,
): void {
  const records: Record<string, GithubIssueNote> = {};
  for (const row of ledger.open) {
    if (!row.trusted || !row.mirrored) continue;
    const key = String(row.number);
    const record = previous?.mirrored?.[key];
    const queuedUpdatedAt = previous?.queued?.[key]?.updatedAt;
    const stamp = changeStamp(row);
    if (record === undefined || record.updatedAt === stamp || queuedUpdatedAt === stamp) {
      records[key] = { updatedAt: stamp, at: now };
    } else {
      records[key] = record;
    }
  }
  if (Object.keys(records).length === 0) delete ledger.mirrored;
  else ledger.mirrored = records;
}

/** One scan: when enabled and the project has a GitHub remote, probe `gh`, list the open issues,
 * and rewrite the ledger. A scan whose `gh` cannot read the issues keeps the previous open list
 * and records why. The record of an outage is one `github_issues_unavailable` event, logged when
 * `gh` turns from ok (or unknown) to not usable. The `gh` calls run unlocked — they take seconds,
 * and a director's verdict must be able to land while they run — and the rewrite re-reads the
 * ledger under the ledger lock (github-issues-state.ts's updateGithubIssuesLedger), so it keeps
 * whatever another task recorded in that window. Returns the ledger written, or null when the scan
 * made no call. */
export async function scanGithubIssues(
  root: string,
  config: TumwaterConfig,
  run: GhRunner,
  now: number = Date.now(),
): Promise<GithubIssuesLedger | null> {
  if (config.githubIssues?.enabled === false) return null;
  const target = await githubTarget(root, config);
  if (!target) return null;
  const readiness = await ghReadiness(run);
  let gh: GhState = readiness;
  let reason: string | undefined;
  /** The open list GitHub gave this scan, or null when it gave none — then the ledger keeps the
   * open list it already has. */
  let listed: GithubIssueRow[] | null = null;
  // Whether this scan's listing is known to be complete. null when it made no listing at all (gh
  // unusable, or the listing failed): then nothing upstream is recorded and the spread in the patch
  // below keeps whatever the previous scan wrote.
  let capped: boolean | null = null;
  if (readiness === "missing") {
    reason = "gh is not installed or cannot run";
  } else if (readiness === "unauthenticated") {
    reason = "gh is not logged in to github.com";
  } else {
    const read = await listOpenIssues(run, target.repo);
    if (read.ok) {
      const authors = config.githubIssues?.authors ?? "collaborators";
      const mirrorLabel = config.githubIssues?.mirrorLabel ?? "tumwater";
      const mirrored = new Set((await mirrorsAtTip(root, target.branch)).keys());
      const rows = read.issues.map((raw) => toRow(raw, authors, mirrorLabel, mirrored));
      const counts = new Map(read.issues.map((raw) => [raw.number, commentCount(raw)]));
      // The threads are read unlocked, like the listing, against the ledger as the last scan left
      // it: only the scan writes open rows' comment fields, so the snapshot is the one to carry.
      listed = await settleComments(run, target.repo, rows, counts, readGithubIssues(root), authors);
      capped = read.capped;
    } else {
      gh = "error";
      reason = read.reason;
    }
  }
  return updateGithubIssuesLedger(root, (previous) => {
    const ledger: GithubIssuesLedger = {
      ...(previous ?? {}),
      repo: target.repo,
      branch: target.branch,
      checkedAt: now,
      gh,
      open: listed ?? previous?.open ?? [],
    };
    if (reason !== undefined) ledger.reason = reason;
    else delete ledger.reason;
    // A closed row whose number the fresh listing reports open again is no longer a closed row: the
    // issue is open, listed in `open`, and `closed[<n>]` survives so `isReopened` still marks it a
    // reopen and the queue offers it again. A scan that saw no change leaves the list as it was.
    const previousClosedRows = previous?.closedRows;
    if (Array.isArray(previousClosedRows) && previousClosedRows.length > 0) {
      const openNumbers = new Set(ledger.open.map((row) => row.number));
      ledger.closedRows = previousClosedRows.filter((row) => !openNumbers.has(row.number));
    }
    // An issue the ledger held open that a complete listing came back without is
    // closed upstream (or deleted, or turned into a PR — the listing cannot tell);
    // record it so the loss leaves a trace. A capped listing records no new loss, but
    // its rows still clear a previous record that reopened.
    if (capped !== null) recordUpstreamCloses(root, ledger, previous, now, !capped);
    if (listed !== null) recordMirroredBaselines(ledger, previous, now);
    if (gh !== "ok" && (previous === null || previous.gh === "ok")) {
      logEventBestEffort(root, {
        source: TUMWATER_SOURCE,
        type: "github_issues_unavailable",
        repo: target.repo,
        gh,
        reason,
      });
    }
    return ledger;
  });
}

/** One queue attempt: pick the next issue and enqueue it. Make no `gh` call — the scan already
 * wrote the ledger — and enqueue through the same seam a user's prompt uses (which validates the
 * length cap and logs the `prompt_enqueued` event), then wake the director so the prompt runs at
 * the first eligible poll. Records the issue in the ledger so it is not re-offered for 24 h
 * (decision 5) and logs one `github_issue_queued` event. Null when no issue is due (nothing
 * mirrored, queued within 24 h, declined at its current updatedAt, or fixed). */
export async function queueOneIssue(
  root: string,
  config: TumwaterConfig,
  now: number = Date.now(),
): Promise<QueuedIssue | null> {
  const ledger = readGithubIssues(root);
  const target = await githubTargetForPoll(root, config, now);
  if (ledger?.gh !== "ok" || !target) return null;
  const mirrors = await mirrorsAtTip(root, target.branch);
  const picked = nextIssuePrompt(
    ledger,
    new Set(mirrors.keys()),
    queuedRolePrompts(root, DIRECTOR_ROLE),
    now,
  );
  if (!picked) return null;
  submitRolePrompt(root, DIRECTOR_ROLE, picked.text);
  // The prompt is stamped when the orchestrator enqueues it — often while a director run is in
  // flight — so after that run ends the inbox reads as self-requeued (INV-DH1) and would wait
  // out the min-interval clock the ended run scheduled. The wake pulls nextRunAt to now, so
  // mirroring starts at the first eligible poll: a live team consumes the marker within this
  // poll, and a mid-run consume is re-applied by restoreMidRunWake at the run's end-save.
  requestWake(root, [DIRECTOR_ROLE]);
  const key = String(picked.issue);
  // The queue record goes onto the ledger as it is now, not as it was before the prompt was
  // composed: a director's verdict can land while this call runs, and the queue holds the lock
  // only for the write itself.
  updateGithubIssuesLedger(root, (current) => {
    const base = current ?? ledger;
    base.queued = { ...base.queued, [key]: { at: now, updatedAt: currentUpdatedAt(base, picked.issue) } };
    return base;
  });
  logEventBestEffort(root, {
    source: TUMWATER_SOURCE,
    type: "github_issue_queued",
    repo: ledger.repo,
    issue: picked.issue,
  });
  return picked;
}

/** The current change stamp of an open issue (`changeStamp`), used to record what the queue saw. */
function currentUpdatedAt(ledger: GithubIssuesLedger, number: number): string {
  const row = ledger.open.find((issue) => issue.number === number);
  return row === undefined ? "" : changeStamp(row);
}

/** The orchestrator's trigger, awaited by each poll: when the clock says a scan is due and the
 * feature is on, move the clock to the next interval and run one scan, and on every poll (due or
 * not) offer the next unmirrored issue to the director and wake it, so mirroring starts at the
 * first eligible poll. A scan's close pass re-checks the
 * `waitingPush` records; between scans, a poll re-runs that close pass once the re-check window has
 * passed (INV-DE7). A failed scan or queue warns and never fails the poll. */
export async function pollGithubIssues(
  root: string,
  config: TumwaterConfig,
  clock: IssueScanClock,
  warn: (message: string) => void,
  run: GhRunner = ghRunner(envPath()),
  now: number = Date.now(),
): Promise<void> {
  if (config.githubIssues?.enabled === false) return;
  try {
    await queueOneIssue(root, config, now);
    if (!dueForIssueScan(clock.nextAt, now)) {
      await recheckWaitingPush(root, config, clock, run, warn, now);
      return;
    }
    const minutes = config.githubIssues?.scanIntervalMinutes ?? DEFAULT_SCAN_INTERVAL_MINUTES;
    clock.nextAt = now + minutes * MS_PER_MINUTE;
    const ledger = await scanGithubIssues(root, config, run, now);
    if (ledger?.gh === "ok" && config.githubIssues?.close !== false) {
      await closeFixedIssues(root, config, run, warn, now);
      clock.nextCloseAt = now + WAITING_PUSH_RECHECK_MS;
    }
  } catch (err) {
    warn(`could not scan the GitHub issues: ${errorMessage(err)}`);
  }
}

/** Between scans: when a `waitingPush` record exists and its re-check window has passed, run the
 * close pass once more. The window restarts on every check, so the ledger is read at most once per
 * window, not on every poll. Leaves the scan clock alone. */
async function recheckWaitingPush(
  root: string,
  config: TumwaterConfig,
  clock: IssueScanClock,
  run: GhRunner,
  warn: (message: string) => void,
  now: number,
): Promise<void> {
  if (config.githubIssues?.close === false) return;
  if (clock.nextCloseAt !== undefined && now < clock.nextCloseAt) return;
  clock.nextCloseAt = now + WAITING_PUSH_RECHECK_MS;
  if (Object.keys(readGithubIssues(root)?.waitingPush ?? {}).length === 0) return;
  await closeFixedIssues(root, config, run, warn, now);
}
