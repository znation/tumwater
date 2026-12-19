/** The trusted comments of open GitHub issues (plans/github-issues.md, decision 4). The hourly scan
 * (src/github/issue-scan.ts) reads each trusted issue's thread through the operator's `gh`, keeps
 * only the comments a maintainer stands behind, and settles the row's change stamp, so the
 * director prompt (src/github/issue-queue.ts) carries the thread without ever carrying an
 * outsider's text, and an outsider's comment never re-offers an issue. The scan only reads: it
 * writes nothing to GitHub. */

import type { GhRunner } from "./gh.js";
import {
  changeStamp,
  type GithubIssueComment,
  type GithubIssueRow,
  type GithubIssuesLedger,
} from "./github-issues-state.js";

/** The author associations a maintainer holds on GitHub — the one list both the issue's trust and
 * a comment's trust read. */
export const MAINTAINER_ASSOCIATIONS: readonly string[] = ["OWNER", "MEMBER", "COLLABORATOR"];

/** The most characters of trusted comments one row keeps, newest first — the same budget as the
 * body excerpt, so the two together still fit a director prompt once it shares them out. */
export const COMMENTS_EXCERPT_MAX_CHARS = 2500;

/** The most comment threads one scan reads. A first scan of a busy repo would otherwise make one
 * call per trusted issue; the rest wait for the next scan, and the queue holds them until then
 * (`commentsOwed`). Reads go in issue-number order, the order the queue offers in. */
export const COMMENT_READS_PER_SCAN = 20;

const COMMENTS_PER_PAGE = 100;

/** The most pages one thread read asks for: the newest 300 comments. Older pages go unread. */
const MAX_COMMENT_PAGES = 3;

/** The fields of one comment from `gh api repos/<repo>/issues/<n>/comments` that the scan reads. */
interface RawComment {
  body?: string | null;
  created_at?: string;
  updated_at?: string;
  author_association?: string;
  user?: { login?: string } | null;
}

/** Whether a comment on a trusted issue is one a maintainer stands behind: its author holds a
 * maintainer association, wrote the issue itself (whose body is already trusted — a mirror label
 * vouches for the reporter), or every author counts (`githubIssues.authors: "anyone"`). The
 * mirror label vouches for the issue, not for whoever comments on it later. */
export function isTrustedComment(
  comment: { author: string; authorAssociation?: string },
  issueAuthor: string,
  authors: "collaborators" | "anyone",
): boolean {
  if (authors === "anyone") return true;
  if (MAINTAINER_ASSOCIATIONS.includes(comment.authorAssociation ?? "")) return true;
  return comment.author !== "" && comment.author === issueAuthor;
}

/** What one thread read kept: the newest trusted comments within the cap, oldest first, and how
 * many older trusted comments the cap left out. */
interface TrustedComments {
  comments: GithubIssueComment[];
  omitted: number;
  /** The latest `updated_at` among the comments the read dropped, when it dropped any — what lets
   * the scan tell that an issue's bump was an untrusted comment. Never stored. */
  untrustedAt?: string;
}

/** Cut `text` to `max` code points, the rule the body excerpt follows. */
function cut(text: string, max: number): string {
  const points = Array.from(text);
  return points.length <= max ? text : points.slice(0, max).join("");
}

/** Keep the newest comments whose text fits COMMENTS_EXCERPT_MAX_CHARS together, oldest first. The
 * newest one is always kept, cut to the cap if it alone is over it. */
export function keepNewestComments(trusted: readonly GithubIssueComment[]): TrustedComments {
  const kept: GithubIssueComment[] = [];
  let used = 0;
  for (let i = trusted.length - 1; i >= 0; i--) {
    const comment = trusted[i]!;
    const length = Array.from(comment.body).length;
    if (kept.length > 0 && used + length > COMMENTS_EXCERPT_MAX_CHARS) break;
    const body = cut(comment.body, COMMENTS_EXCERPT_MAX_CHARS);
    kept.unshift({ ...comment, body });
    used += Array.from(body).length;
  }
  return { comments: kept, omitted: trusted.length - kept.length };
}

/** Read one issue's thread and keep its trusted comments, or null when `gh` could not read it
 * (a failed call or a reply that is not a list) — the scan then owes the read to a later scan.
 * `count` is the listing's comment count; it picks the pages, newest MAX_COMMENT_PAGES of them.
 * A comment the trust rule rejects is dropped here, before anything is stored. */
async function readTrustedComments(
  run: GhRunner,
  repo: string,
  issue: { number: number; author: string },
  count: number,
  authors: "collaborators" | "anyone",
): Promise<TrustedComments | null> {
  const last = Math.max(1, Math.ceil(count / COMMENTS_PER_PAGE));
  const first = Math.max(1, last - MAX_COMMENT_PAGES + 1);
  const raw: RawComment[] = [];
  for (let page = first; page <= last; page++) {
    const reply = await run([
      "api",
      `repos/${repo}/issues/${issue.number}/comments?per_page=${COMMENTS_PER_PAGE}&page=${page}`,
    ]);
    if (reply?.code !== 0) return null;
    let batch: unknown;
    try {
      batch = JSON.parse(reply.stdout);
    } catch {
      return null;
    }
    if (!Array.isArray(batch)) return null;
    for (const value of batch) {
      if (typeof value === "object" && value !== null) raw.push(value as RawComment);
    }
  }
  const trusted: GithubIssueComment[] = [];
  let untrustedAt: string | undefined;
  for (const comment of raw) {
    const kept: GithubIssueComment = {
      author: comment.user?.login ?? "",
      createdAt: comment.created_at ?? "",
      body: comment.body ?? "",
    };
    if (comment.author_association !== undefined) kept.authorAssociation = comment.author_association;
    if (isTrustedComment(kept, issue.author, authors)) {
      trusted.push(kept);
      continue;
    }
    const at = comment.updated_at ?? comment.created_at;
    if (at === undefined) continue;
    if (untrustedAt === undefined || Date.parse(at) > Date.parse(untrustedAt)) untrustedAt = at;
  }
  const result = keepNewestComments(trusted);
  if (untrustedAt !== undefined) result.untrustedAt = untrustedAt;
  return result;
}

/** Whether the scan must read `row`'s thread: it is trusted, GitHub counts comments on it, and the
 * previous ledger holds no read at this `updatedAt`. Any new comment bumps `updatedAt`, so an
 * unchanged stamp means an unchanged thread and the previous read carries over. */
function needsRead(row: GithubIssueRow, count: number, previous: GithubIssueRow | undefined): boolean {
  return row.trusted && count > 0 && previous?.commentsReadAt !== row.updatedAt;
}

/** Everything about a row the director would see, as one comparable string: a change to any of it
 * moves the row's change stamp, and nothing else does. */
function directorView(row: GithubIssueRow): string {
  return JSON.stringify([
    row.title,
    row.bodyExcerpt ?? "",
    row.labels,
    (row.comments ?? []).map((c) => [c.author, c.createdAt, c.body]),
    row.commentsOmitted ?? 0,
  ]);
}

/** Whether the read's dropped comments account for the row's bump: the latest of them was written
 * or edited at or after the issue's `updatedAt`. */
function bumpedByUntrusted(read: TrustedComments, row: GithubIssueRow): boolean {
  if (read.untrustedAt === undefined) return false;
  return Date.parse(read.untrustedAt) >= Date.parse(row.updatedAt);
}

/** Copy the comment fields of `from` onto `row`, or clear them when `from` has none. */
function carryComments(row: GithubIssueRow, from: GithubIssueRow | undefined): void {
  if (from?.comments !== undefined) row.comments = from.comments;
  if (from?.commentsOmitted !== undefined) row.commentsOmitted = from.commentsOmitted;
  if (from?.commentsReadAt !== undefined) row.commentsReadAt = from.commentsReadAt;
}

/** Fill one freshly listed row's comment fields and change stamp. `read` is this scan's thread
 * read: the kept comments, `"carry"` when no read was due (the previous row's read stands), or
 * `"owed"` when a read was due and did not happen (over the per-scan cap, or `gh` failed).
 * The stamp moves to `updatedAt` on every bump except one the scan can pin on an untrusted
 * comment: this scan read the thread, what the director would see is unchanged, and a dropped
 * comment's `updated_at` is at or after the issue's. Any other bump — an edit past the body
 * excerpt, a state change, a timestamp that does not line up — moves the stamp, so the rule fails
 * toward offering. While a read is owed the stamp holds: the scan cannot tell yet what moved, and
 * the queue waits for the read. Mutates and returns `row`. */
function settleRow(
  row: GithubIssueRow,
  count: number,
  read: TrustedComments | "carry" | "owed",
  previous: GithubIssueRow | undefined,
): GithubIssueRow {
  if (!row.trusted) return row;
  if (count > 0) row.commentCount = count;
  if (read === "carry" || read === "owed") {
    if (count > 0) carryComments(row, previous);
  } else {
    if (read.comments.length > 0) row.comments = read.comments;
    if (read.omitted > 0) row.commentsOmitted = read.omitted;
    row.commentsReadAt = row.updatedAt;
  }
  let stamp = row.updatedAt;
  if (previous?.trusted === true) {
    if (previous.updatedAt === row.updatedAt || read === "owed") stamp = changeStamp(previous);
    else if (read !== "carry" && bumpedByUntrusted(read, row) && directorView(previous) === directorView(row)) {
      stamp = changeStamp(previous);
    }
  }
  if (stamp !== row.updatedAt) row.changedAt = stamp;
  return row;
}

/** Read the threads this scan owes and settle every listed row: its comment fields and its change
 * stamp (`changeStamp`). `counts` holds the listing's comment count per issue number; `previous`
 * is the ledger as it stood before the scan. At most COMMENT_READS_PER_SCAN threads are read, in
 * issue-number order; any further read is owed to a later scan. Mutates and returns `rows`. */
export async function settleComments(
  run: GhRunner,
  repo: string,
  rows: GithubIssueRow[],
  counts: ReadonlyMap<number, number>,
  previous: GithubIssuesLedger | null,
  authors: "collaborators" | "anyone",
): Promise<GithubIssueRow[]> {
  const before = new Map((previous?.open ?? []).map((row) => [row.number, row]));
  const due = rows
    .filter((row) => needsRead(row, counts.get(row.number) ?? 0, before.get(row.number)))
    .sort((a, b) => a.number - b.number)
    .slice(0, COMMENT_READS_PER_SCAN);
  const reads = new Map<number, TrustedComments | null>();
  for (const row of due) {
    reads.set(row.number, await readTrustedComments(run, repo, row, counts.get(row.number) ?? 0, authors));
  }
  for (const row of rows) {
    const count = counts.get(row.number) ?? 0;
    const prior = before.get(row.number);
    const read = reads.get(row.number);
    const outcome =
      read !== undefined && read !== null ? read : needsRead(row, count, prior) ? "owed" : "carry";
    settleRow(row, count, outcome, prior);
  }
  return rows;
}
