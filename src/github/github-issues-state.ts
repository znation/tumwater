/** The GitHub issues ledger (plans/github-issues.md, State): the one file the hourly scan writes
 * and the GUI (`tumwater issues` and the dashboard's `GET /api/issues`, through
 * src/gui/gui-issues-commands.ts `handleIssuesList`) and `tumwater status` read. The scan owns
 * repo, branch, checkedAt, gh, reason and
 * open. The `queued`, `declined`, `fixedIn`, `closed`, `waitingPush` and `retiredOnly` records the
 * queue, outcome and close steps write stay in the file, so a rewrite by the scan never drops
 * them. */

import { withGithubIssuesLock } from "../concurrency/lock.js";
import { ensureParentDir } from "../files/files.js";
import { isJsonObject } from "../files/json-object.js";
import { readJsonFile, writeJsonAtomic } from "../files/json-files.js";
import { cachedByStat, type StatKeyedValue } from "../files/stat-cache.js";
import { githubIssuesPath } from "../paths.js";
import { agree, plural } from "../text/phrases.js";

/** What the last scan learned from `gh`: `ok` when it read the issues, `missing` or
 * `unauthenticated` from the readiness probe, `error` when the listing itself failed. */
export type GhState = "ok" | "missing" | "unauthenticated" | "error";

/** One comment on a trusted issue that the scan kept: written by a maintainer (OWNER, MEMBER or
 * COLLABORATOR), by the issue's own reporter, or by anyone when `githubIssues.authors` is
 * "anyone" (src/github/issue-comments.ts `isTrustedComment`). Every other comment is dropped at
 * the read and never stored, so it cannot reach a prompt (invariant 4). */
export interface GithubIssueComment {
  author: string;
  authorAssociation?: string;
  createdAt: string;
  /** The comment's text, cut to the scan's comment cap. */
  body: string;
}

/** One open issue as the scan recorded it. Only a trusted issue keeps a `bodyExcerpt` and its
 * trusted `comments`, capped so a director prompt built from them stays under its size cap; an
 * untrusted issue's text is never queued (decision 4). */
export interface GithubIssueRow {
  number: number;
  title: string;
  url: string;
  author: string;
  /** A maintainer stands behind it: author association OWNER, MEMBER or COLLABORATOR, or the
   * mirror label, or `githubIssues.authors` set to "anyone". */
  trusted: boolean;
  /** The author's GitHub association (OWNER, MEMBER, COLLABORATOR…), shown in a director prompt's
   * preamble so the director knows who reported the issue. Absent for an issue GitHub did not
   * name one for. */
  authorAssociation?: string;
  /** Some backlog entry, open or finished, carries `mirrors GitHub issue #<n>` for it. */
  mirrored: boolean;
  labels: string[];
  updatedAt: string;
  /** GitHub's `updated_at` of the last change the director would see: the title, the body
   * excerpt, the labels or the trusted comments. A bump GitHub made for anything else — a comment
   * from someone the scan does not trust, above all — leaves it where it was, so an outsider's
   * comment never re-offers a mirrored issue or lifts a decline. Absent when it equals
   * `updatedAt`; read it through `changeStamp`. */
  changedAt?: string;
  bodyExcerpt?: string;
  /** The newest trusted comments, oldest first, within the scan's comment cap. Absent when the
   * issue has none (or is untrusted). */
  comments?: GithubIssueComment[];
  /** How many older trusted comments the cap left out of `comments`. Absent when none. */
  commentsOmitted?: number;
  /** GitHub's comment count for a trusted issue, from the listing — every comment, trusted or
   * not. Absent when 0. */
  commentCount?: number;
  /** The `updatedAt` at which the scan last read and filtered the comments. When it lags a row
   * with comments, the read is still owed (`commentsOwed`). */
  commentsReadAt?: string;
  /** The instant (epoch ms) the last listing that still saw this issue open observed it — the
   * clock on `tumwater issues`' "last seen open" phrase for a row in the ledger's
   * `upstreamClosed` list. Absent on every other list's rows: only an issue GitHub closed
   * upstream while the ledger held it open has a last-seen-open instant to show. */
  closedAt?: number;
}

/** The two fields every ledger issue-note record shares: `at`, the epoch milliseconds when the
 * note started (the decline, the queue hold, or the mirror-baseline scan), and `updatedAt`, the
 * row's `changeStamp` then: `isDeclinedHold` and `isMirroredChanged` compare it against
 * `changeStamp(row)`, while the queue's hold on a `queued` record is timed off `at` (the 24 h
 * default or `recheckAfterMs`) and keeps its `updatedAt` as a record of what the queue saw,
 * never re-compared. A note adds its own fields (`reason`, `recheckAfterMs`) at the field that
 * uses it. */
export interface GithubIssueNote {
  at: number;
  updatedAt: string;
}

/** The GitHub issues ledger: the last gh scan's view of open issues plus the team's own
 * notes on each (trusted/untrusted, fixed-but-unclosed bookkeeping). Persisted to
 * `.tumwater/state/github-issues.json`. */
export interface GithubIssuesLedger {
  repo: string;
  branch: string;
  /** The epoch milliseconds of the scan that wrote this record. */
  checkedAt: number;
  gh: GhState;
  /** Why `gh` is not `ok`, when it is not. */
  reason?: string;
  open: GithubIssueRow[];
  /** Open issues whose every mirroring entry was retired: listed, never closed (part 5/5). */
  retiredOnly?: number[];
  /** Issues tumwater closed, by issue number: when, and the fix shas the close cited. */
  closed?: Record<string, { at: number; shas: string[] }>;
  /** The rows of the issues tumwater closed, kept beside `closed` so the `tumwater issues` read can
   * still name what it closed — its `closed` marker alone carries no title, url or body. The closer
   * writes it (src/github/issue-close.ts `closeOne`), holding its `updatedAt` at the close instant,
   * and trims it to the newest closes there. Optional: a ledger written before it existed simply
   * has no closed rows to list. */
  closedRows?: GithubIssueRow[];
  /** Rows the ledger held open that a listing came back without: issues GitHub closed upstream,
   * or that dropped out of the listing for any other reason, so a lost issue leaves a trace in
   * the ledger instead of vanishing from it silently. Each record is the last listing's full row
   * — title, url, author, trusted, mirrored, labels and body excerpt — plus the `closedAt`
   * instant of the listing that last saw it open. tumwater never re-opens such an issue and
   * never closes it on GitHub: the record exists only so the mirror read can say the issue is
   * gone. The scan writes it (src/github/issue-scan.ts `recordUpstreamCloses`). */
  upstreamClosed?: GithubIssueRow[];
  /** Issues whose fix is on main but not yet on GitHub's base branch, with the shas waiting. The
   * closer writes and clears it; the scan also drops an entry whose issue GitHub closed upstream
   * (src/github/issue-scan.ts `recordUpstreamCloses`), because the banner built from this map
   * promises a close on the next push and GitHub has already made it. */
  waitingPush?: Record<string, string[]>;
  /** Director-reported fixes (part 4/5), each with the sha that fixed it. */
  fixedIn?: Record<string, { sha: string; at: number }>;
  /** Director-declined issues (part 4b/5), by issue number: when declined, the issue's `updatedAt`
   * at that time (the queue offers the issue again only once GitHub's copy changes), and why. */
  declined?: Record<string, GithubIssueNote & { reason: string }>;
  /** Issues whose director prompt was queued (part 4c/5), by issue number: when its current
   * hold started (the queue, a retry release, or a pinned run's restore), and the issue's
   * `updatedAt` then. The queue offers the issue again once this record is 24 h old (decision
   * 5), or once its hold is shortened — see `recheckAfterMs`.
   * An optional third field, `recheckAfterMs`, shortens that hold: `releaseIssueRetryHold`
   * writes it when the director run the queue started ended without settling the issue (no
   * `ISSUE:` line recorded), so a run that died on a checkpoint abort does not cost the issue a
   * full day. An absent field means the full 24 h; so does any value that is not a finite
   * non-negative number (a hand-edited ledger), which falls back to the timed hold rather than
   * offering the issue every poll. */
  queued?: Record<string, GithubIssueNote & { recheckAfterMs?: number }>;
  /** Mirrored issues, by issue number: the issue's `updatedAt` as of the scan that first observed
   * it mirrored, and when that scan ran. The scan (src/github/issue-scan.ts
   * `recordMirroredBaselines`) advances the record while the issue is quiet, keeps it while
   * GitHub's copy has moved, and moves it to the edited state once the queue has re-offered the
   * issue there — so `isMirroredChanged` re-offers an edited or commented-on issue exactly until
   * that re-offer has happened. An absent record, or a record equal to the row's `updatedAt`,
   * reads unchanged. */
  mirrored?: Record<string, GithubIssueNote>;
}

/** The ledger folded to the counts the status snapshot and its alerts read (plans/github-issues.md,
 * part 3/5). Carries no issue text, so the snapshot stays small. */
export interface GithubIssuesSummary {
  repo: string;
  gh: GhState;
  reason?: string;
  checkedAt: number;
  /** Open trusted issues that no backlog entry mirrors yet — or that its entry mirrors but whose
   * GitHub copy moved since mirroring, so the queue re-offers them (`isMirroredChanged`) — and
   * the director has not declined at their current `updatedAt` and has not reported fixed — not
   * declined and not fixed. */
  unmirrored: number;
  /** Open issues from outside the maintainers that no backlog entry mirrors. */
  untrusted: number;
  /** Always 0 in this fold: the push-waiting count the surfaces show comes from the snapshot's
   * `githubClose` field (githubCloseForStatus below), not from the summary. */
  waitingPush: number;
  /** The label that lets an outside issue in, named by the alerts. */
  mirrorLabel: string;
  /** How many issues the ledger holds in its upstream-close list — open rows a listing came back
   * without, with no close tumwater recorded (INV-DG1). 0 when the ledger names none, which is
   * also what a ledger written before the list existed folds to. */
  upstreamClosed: number;
}

/** The count the surfaces show for INV-DG2, over the record INV-DG1 keeps: how many issues the
 * ledger holds as closed upstream.
 * Read off the ledger's own `upstreamClosed` list — the one record `recordUpstreamCloses` writes —
 * over the rows `readGithubIssues` already screens with `isGithubIssueRow`, the same list
 * `issuesHeader` counts as `upstreamClosedCount`. This is the mirror's only count source: the
 * snapshot fold, the doctor row and the alert band all call it, none re-reads the ledger. An absent
 * or malformed list is 0, never a guess. */
export function countUpstreamClosed(ledger: GithubIssuesLedger): number {
  const rows = Array.isArray(ledger.upstreamClosed) ? ledger.upstreamClosed : [];
  return rows.length;
}

/** Fold a ledger to its summary. Pure: the caller supplies the configured mirror label. */
export function githubIssuesSummary(ledger: GithubIssuesLedger, mirrorLabel: string): GithubIssuesSummary {
  // A declined issue is settled, not waiting: the queue will not offer it again until GitHub's
  // copy moves, so the standing banner must not keep asking (isDeclinedHold is the one gate).
  // A mirrored issue whose GitHub copy moved since the mirror baseline is waiting like an
  // unmirrored one: the queue re-offers it so the director updates its entry in place.
  const unmirrored = ledger.open.filter(
    (issue) =>
      issue.trusted &&
      (!issue.mirrored || isMirroredChanged(ledger, issue)) &&
      !isDeclinedHold(ledger, issue) &&
      !isFixedHold(ledger, issue),
  ).length;
  const untrusted = ledger.open.filter((issue) => !issue.trusted && !issue.mirrored).length;
  return {
    repo: ledger.repo,
    gh: ledger.gh,
    ...(ledger.reason !== undefined ? { reason: ledger.reason } : {}),
    checkedAt: ledger.checkedAt,
    unmirrored,
    untrusted,
    waitingPush: 0,
    mirrorLabel,
    upstreamClosed: countUpstreamClosed(ledger),
  };
}

/** Whether issue `row` (an entry of `ledger.open`) is a genuine reopen: tumwater closed it, and
 * the issue's current `updatedAt` is later than that close — a GitHub edit after the close is
 * the reopen signal (decision 8). The queue (issue-queue.ts: a reopened issue is treated as
 * unmirrored and re-offered) and the closer (issue-close.ts: a reopened issue is not skipped)
 * both read it, so the `>` boundary cannot drift between them. */
export function isReopened(ledger: GithubIssuesLedger, row: GithubIssueRow): boolean {
  const closedAt = ledger.closed?.[String(row.number)]?.at;
  return closedAt !== undefined && Date.parse(row.updatedAt) > closedAt;
}

/** Cut `text` to at most `max` code points — the one excerpt rule both of the ledger's capped
 * text fields follow: the scan's `bodyExcerpt` (issue-scan.ts) and each kept comment's `body`
 * (issue-comments.ts `keepNewestComments`). Counting code points never splits an astral
 * character in half; text within the cap passes through untouched. */
export function cutExcerpt(text: string, max: number): string {
  const points = Array.from(text);
  return points.length <= max ? text : points.slice(0, max).join("");
}

/** The change stamp every "has GitHub's copy moved?" record compares: the row's `changedAt` when
 * the scan set one, else its `updatedAt`. The `queued`, `declined` and `mirrored` records store
 * this value in their `updatedAt` field, so a bump the director would not see (an untrusted
 * comment) neither re-offers a mirrored issue nor lifts a decline. A ledger written before
 * `changedAt` existed reads as before: its rows have none, so the stamp is `updatedAt`. */
export function changeStamp(row: GithubIssueRow): string {
  return row.changedAt ?? row.updatedAt;
}

/** Whether the scan still owes `row` a comment read: GitHub counts comments on it and the scan has
 * not filtered them at its current `updatedAt` (the per-scan read cap or a failed read put it
 * off). The queue does not offer such an issue, so the director never routes one on a thread the
 * scan has not filtered. A row with no count — no comments, or a ledger written before comments
 * were read — owes nothing. */
export function commentsOwed(row: GithubIssueRow): boolean {
  return (row.commentCount ?? 0) > 0 && row.commentsReadAt !== row.updatedAt;
}

/** Whether issue `row` (an entry of `ledger.open`) is declined and still held: the director
 * turned it down, and GitHub's copy has not changed since — the issue is offered again only once
 * someone changes what the director would see (`changeStamp`). The comparison is exact string
 * equality on that stamp, never a
 * `Date.parse` one: a decline whose recorded string matches nothing GitHub carries then fails
 * open and the issue is offered, which is the safe direction. Both the queue's skip
 * (issue-queue.ts `nextIssuePrompt`) and the summary's `unmirrored` fold read it, so the banner
 * and the prompt cannot drift on what a declined issue owes. */
export function isDeclinedHold(ledger: GithubIssuesLedger, row: GithubIssueRow): boolean {
  const declinedAt = ledger.declined?.[String(row.number)]?.updatedAt;
  return declinedAt !== undefined && declinedAt === changeStamp(row);
}

/** Whether issue `row` (an entry of `ledger.open`) is mirrored and its GitHub copy has moved
 * since the mirror baseline: the ledger holds a `mirrored` record for its number whose `updatedAt`
 * differs from the row's `changeStamp`. The comparison is exact string equality, the rule
 * `isDeclinedHold` uses — a mismatch fails open toward offering, never toward hiding. A record
 * equal to the row, a record for another issue, or no record at all reads unchanged, and an
 * unmirrored row never is changed. Both readers ask it: `nextIssuePrompt`
 * (src/github/issue-queue.ts) lets a changed row past the mirror skip, and `githubIssuesSummary`'s
 * `unmirrored` fold counts it, so the banner and the prompt cannot drift on what a moved issue
 * owes. */
export function isMirroredChanged(ledger: GithubIssuesLedger, row: GithubIssueRow): boolean {
  const record = ledger.mirrored?.[String(row.number)];
  return row.mirrored && record !== undefined && record.updatedAt !== changeStamp(row);
}

/** Whether issue `row` (an entry of `ledger.open`) is reported fixed by the director: the
 * ledger holds a `fixedIn` record for its number. The one gate deciding when a director-reported
 * fix settles a row — the summary's `unmirrored` fold and the queue's skip (issue-queue.ts
 * `nextIssuePrompt`) both read it. */
export function isFixedHold(ledger: GithubIssuesLedger, row: GithubIssueRow): boolean {
  return ledger.fixedIn?.[String(row.number)] !== undefined;
}

/** How many rows one of the mirror's growing ledger row lists ever keeps — one cap for both of
 * them, so the ledger file stays bounded however many issues the mirror closes or loses. Trimmed
 * where a list grows, never by a reader. */
export const ISSUE_ROW_LIST_MAX = 50;

/** Merge `additions` into a carried ledger row list and trim the result to `ISSUE_ROW_LIST_MAX`.
 *
 * The rule both those lists follow: an issue number an addition carries replaces the
 * carried row for it, the trim keeps the rows whose `instantOf` (the instant the ledger last
 * touched the row) reads newest with a tie breaking toward the higher issue number, and the result
 * comes back sorted ascending by number — the order the ledger stores both lists in. Any further
 * rule the caller owes the carried list (dropping a reopened issue, for one) stays outside it. */
export function keepNewestIssueRows<T extends GithubIssueRow>(
  carried: readonly T[],
  additions: readonly T[],
  instantOf: (row: T) => number,
): T[] {
  const replaced = new Set(additions.map((row) => row.number));
  return [...carried.filter((row) => !replaced.has(row.number)), ...additions]
    .sort((a, b) => instantOf(b) - instantOf(a) || b.number - a.number)
    .slice(0, ISSUE_ROW_LIST_MAX)
    .sort((a, b) => a.number - b.number);
}

/** Whether `value` carries the declared `GithubIssueRow` fields with the declared types — the
 * optional ones checked only when present. `readJsonFile` only checks "a plain object", so a
 * hand-edited or foreign-generation ledger can hold `null`, a string, or a half-written object in
 * its `open` list, and every reader below indexes the row (`row.trusted`, `row.number`,
 * `row.labels.join`) straight out of that list. */
function isGithubIssueRow(value: unknown): value is GithubIssueRow {
  if (!isJsonObject(value)) return false;
  const row = value;
  return (
    typeof row.number === "number" &&
    Number.isFinite(row.number) &&
    typeof row.title === "string" &&
    typeof row.url === "string" &&
    typeof row.author === "string" &&
    typeof row.trusted === "boolean" &&
    typeof row.mirrored === "boolean" &&
    typeof row.updatedAt === "string" &&
    Array.isArray(row.labels) &&
    row.labels.every((label) => typeof label === "string") &&
    (row.authorAssociation === undefined || typeof row.authorAssociation === "string") &&
    (row.bodyExcerpt === undefined || typeof row.bodyExcerpt === "string") &&
    (row.changedAt === undefined || typeof row.changedAt === "string") &&
    (row.comments === undefined || (Array.isArray(row.comments) && row.comments.every(isIssueComment))) &&
    (row.commentsOmitted === undefined ||
      (typeof row.commentsOmitted === "number" && Number.isFinite(row.commentsOmitted))) &&
    (row.commentCount === undefined ||
      (typeof row.commentCount === "number" && Number.isFinite(row.commentCount))) &&
    (row.commentsReadAt === undefined || typeof row.commentsReadAt === "string") &&
    // A last-seen-open instant only means anything as a finite number; a hand-edited one drops
    // the row, so a broken upstream-close record costs the read a record, not a bogus age.
    (row.closedAt === undefined || (typeof row.closedAt === "number" && Number.isFinite(row.closedAt)))
  );
}

/** Whether `value` is a stored `GithubIssueComment`: the row guard above checks each one, so a
 * hand-edited comment costs the read its row, never a `TypeError` in the prompt composer. */
function isIssueComment(value: unknown): value is GithubIssueComment {
  if (!isJsonObject(value)) return false;
  return (
    typeof value.author === "string" &&
    typeof value.createdAt === "string" &&
    typeof value.body === "string" &&
    (value.authorAssociation === undefined || typeof value.authorAssociation === "string")
  );
}

/** The ledger's three row lists — `open`, `closedRows`, `upstreamClosed` — the ones
 * `readGithubIssues` screens with `isGithubIssueRow` at the read boundary. Upstream-close
 * records are rows too, so a hand-edited one costs the read a record, not a throw. */
const ROW_LIST_KEYS = ["open", "closedRows", "upstreamClosed"] as const;

/** The ledger on disk, or null when no scan has written one yet (or the file is unreadable). A
 * row list holding a row the declared shape rejects has that row dropped here, at the one read
 * every reader shares, so a hand-edited or foreign-generation entry costs the mirror one issue
 * instead of throwing a `TypeError` out of `tumwater status`, `tumwater issues`, the dashboard's
 * `GET /api/issues` and the queue/close polls. A ledger whose `open` is absent or no list at
 * all reads with `open` as the empty list: every reader indexes it as the list, so the screening
 * is the readers' safety, and the next scan's write replaces it. A read never heals the file. */
export function readGithubIssues(root: string): GithubIssuesLedger | null {
  const ledger = readJsonFile<GithubIssuesLedger>(githubIssuesPath(root));
  if (ledger === null) return null;
  let cleaned: GithubIssuesLedger | null = null;
  // `open` is the one row list every reader indexes as the list itself — the verdict paths'
  // find, the queue's walk, the close pass, the scan's carry-forward — so a non-list (or absent)
  // one reads as empty: the mirror costs its open rows and nothing more. The other two lists
  // keep their per-reader Array.isArray guards and are left as they are on disk.
  if (!Array.isArray(ledger.open)) (cleaned ??= { ...ledger }).open = [];
  // Every row list passes the same guard, so a hand-edited `closedRows` costs the read a closed
  // row exactly as a hand-edited `open` costs it an open one — one loop, so the lists cannot
  // drift on which rows survive the read.
  for (const key of ROW_LIST_KEYS) {
    const rows = ledger[key];
    if (!Array.isArray(rows)) continue;
    const kept = rows.filter(isGithubIssueRow);
    if (kept.length !== rows.length) (cleaned ??= { ...ledger })[key] = kept;
  }
  return cleaned ?? ledger;
}

/** The one clause that counts the upstream closes (INV-DG1, INV-DG2) — what the doctor's ok
 * `GitHub issues` row appends after its readiness phrase, and what the status page's
 * `github-upstream-closes` banner prints as its whole detail, so the two surfaces cannot drift on
 * how a lost issue is phrased. One form for a count of 1, one for many; it names the repo and that
 * tumwater held the issue open when GitHub closed it. No age clause — a loss says the same thing
 * however fresh or stale the scan is — and no alarm: GitHub made the close and may have merged the
 * fix, so the clause counts and no more. Call it only with a positive count; both surfaces drop it
 * at 0. */
export function githubUpstreamClosedSentence(repo: string, count: number): string {
  const held = count === 1 ? "it" : "them";
  return (
    `${plural(count, "open issue", "open issues")} on ${repo} ${agree(count, "was", "were")} ` +
    `closed upstream while tumwater held ${held} open`
  );
}

/** The shortest hold one issue's `queued` record may impose: an hour, the default scan interval.
 * A director run that left its issue unsettled gets this instead of the queue's 24 h, so the
 * next poll after one retry interval can re-offer it (BUGS.md 2026-11-22); it never drops to 0,
 * which would offer the issue on every poll and burn a director run per poll. The queue cannot
 * read the outcome itself: the prompt it composes is deleted from the queue as soon as the run
 * dequeues it, and a run that dies before it replies records no verdict, so the ledger record
 * carries the shortened span instead — see `releaseIssueRetryHold`
 * (src/github/issue-outcome.ts). */
export const ISSUE_RETRY_HOLD_MS = 60 * 60 * 1000;

/** How long an issue's `queued` record holds the queue from offering it again: the record's own
 * `recheckAfterMs` when it carries a finite non-negative number (a shortened retry hold),
 * otherwise the queue's default. `issue-queue.ts` supplies that default (24 h, decision 5) as
 * `defaultMs`, and a value that is not a finite non-negative number falls back to it, so a
 * hand-edited ledger cannot turn the hold into a per-poll retry loop. Pure, like the mirror's
 * other ledger predicates. */
export function issueQueueHoldMs(queued: { recheckAfterMs?: number }, defaultMs: number): number {
  const held = queued.recheckAfterMs;
  return typeof held === "number" && Number.isFinite(held) && held >= 0 ? held : defaultMs;
}

/** The GitHub figures the status surfaces show: how many fixes wait for a push to GitHub and how
 * many open issues had only retired entries. Undefined when neither holds, no ledger exists, or
 * the ledger's shape is foreign. Reads through readGithubIssuesForPoll: the snapshot calls this on
 * every poll, so the ledger is stat-cached like every other poll reader. */
export function githubCloseForStatus(
  root: string,
): { repo: string; waitingPush: number; retiredOnly: number } | undefined {
  const ledger = readGithubIssuesForPoll(root);
  if (!ledger) return undefined;
  const waitingPush = Object.keys(ledger.waitingPush ?? {}).length;
  const retiredOnly = ledger.retiredOnly?.length ?? 0;
  if (waitingPush === 0 && retiredOnly === 0) return undefined;
  return { repo: ledger.repo, waitingPush, retiredOnly };
}

// Stat-keyed cache (stat-cache.cachedByStat) for the ledger, keyed by its path: the status
// snapshot's githubIssuesForPoll polls it every second while the hourly scan rewrites it, so an
// unchanged file costs one stat per poll instead of re-reading and re-parsing the whole open-issue
// list — body excerpts and all — to fold it to five counts. The same contract the remote-CI and
// parity ledgers' poll readers keep. writeGithubIssues is atomic (tmp + rename), so any
// write invalidates via dev/ino/mtime/size; bounded inside cachedByStat.
const ledgerCache = new Map<string, StatKeyedValue<GithubIssuesLedger>>();

/** Does this read carry what the fold reads? `readGithubIssues` screens `open` to the list and
 * every entry's shape, so what a hand-edited ledger can still hold wrong is a missing `repo` or
 * `checkedAt`; the `Array.isArray` check below keeps the fold's `open.filter` from throwing if
 * that screen ever drifts. Every entry in the
 * list is already screened by `readGithubIssues`'s `isGithubIssueRow` before this runs, so the
 * fold's `trusted`/`mirrored` reads are safe from this read on. A ledger that fails the shape
 * reads as no data — the same policy as `isRemoteCiEntry`/`isParityEntry`. */
function isFoldableLedger(value: GithubIssuesLedger | null): value is GithubIssuesLedger {
  return (
    value !== null &&
    typeof value.repo === "string" &&
    typeof value.checkedAt === "number" &&
    Array.isArray(value.open)
  );
}

/** The ledger as an observer may read it: stat-cached per poll, and null for a file whose shape the
 * fold cannot consume, so a broken ledger costs the dashboard a field, never the whole payload.
 * `readGithubIssues` itself stays uncached — the scan's own `previous` read must see the record as
 * it stands before its write, in this same process. */
export function readGithubIssuesForPoll(root: string): GithubIssuesLedger | null {
  const file = githubIssuesPath(root);
  return cachedByStat(
    ledgerCache,
    file,
    file,
    () => {
      const ledger = readGithubIssues(root);
      return isFoldableLedger(ledger) ? ledger : null;
    },
    // A copy: callers may treat the result as their own (the fold counts over `open`).
    (ledger) => ({ ...ledger, open: [...ledger.open] }),
  );
}

/** Rewrite the ledger atomically. */
export function writeGithubIssues(root: string, ledger: GithubIssuesLedger): void {
  ensureParentDir(githubIssuesPath(root));
  writeJsonAtomic(githubIssuesPath(root), ledger, true);
}

/** What one writer owns to change: it gets the ledger as it is on disk right now
 * (null when no scan has written one yet) and returns the ledger to write, or
 * null to write nothing. The patch runs synchronously inside the lock, so no
 * other writer can land between the read and the write. */
type GithubIssuesPatch = (current: GithubIssuesLedger | null) => GithubIssuesLedger | null;

/** The one read-modify-write of the ledger: take the ledger lock, re-read the file, apply `patch`,
 * and write it back atomically — returning what was written, or null when the patch wrote nothing.
 * The ledger has writers on three different tasks — the hourly scan, the close pass and the queue
 * (all on the orchestrator's poll) and a director's verdict and retry-hold release (on the runner's
 * own task) — and each writes only some of its fields after seconds of `gh` and git work. Without
 * the re-read, a writer spreads the snapshot it read before that work and silently overwrites
 * whatever another task recorded in the window: a scan that spans a director's decline drops the
 * decline, and the queue re-offers the very issue the director refused. Callers hold the lock only
 * for this synchronous patch, never across a `gh` or git call, so a slow `gh` cannot stall a
 * verdict, and the section never yields, so a sync writer never waits on a blocked event loop. */
export function updateGithubIssuesLedger(root: string, patch: GithubIssuesPatch): GithubIssuesLedger | null {
  return withGithubIssuesLock(root, () => {
    const next = patch(readGithubIssues(root));
    if (next === null) return null;
    writeGithubIssues(root, next);
    return next;
  });
}
