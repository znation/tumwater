/** The read-only render of the GitHub-issues mirror for the `tumwater issues` command and for the
 * dashboard's Settings card (src/gui/gui-issues-commands.ts `handleIssuesList` answers GET
 * /api/issues from these same functions). The
 * mirror ledger (.tumwater/state/github-issues.json, written by the post-merge scan in
 * src/github/issue-scan.ts and the closer in src/github/issue-close.ts) records what the last
 * scan saw on GitHub and what tumwater did about each issue; this module turns it into terminal
 * text — a header naming the repo, branch, scan age, open count and how many issues tumwater
 * closed, then every open issue with its trust, mirror state and age, ending with the issues
 * tumwater closed — so an operator can answer "which issues did the team see, and
 * why was this one left alone?" without opening the JSON or calling `gh`
 * (plans/github-issues.md invariant 2: `gh` is called only by the scan and the doctor's check).
 *
 * Pure over its inputs (no I/O, no clock: `now` is passed in), so every branch is unit-tested
 * against a hand-built ledger. */

import { plural, validPositionRange } from "../text/phrases.js";
import { squash } from "../text/text.js";
import { humanAgo } from "../text/datetime.js";
import type { GithubIssueRow, GithubIssuesLedger } from "./github-issues-state.js";
import type { MirrorEntry } from "./issue-mirrors.js";

/** The list view's title width: titles are untrusted one-liners from GitHub, so the list
 * squashes them the way the quarantine view squashes test paths; --show prints the whole value. */
const ISSUE_TITLE_WIDTH = 80;

/** One open issue as the command reads it: the ledger's own row plus tumwater's state for that
 * number, folded in from the ledger's optional maps, and positioned 1..N in the order the list
 * prints (issue number ascending). */
export interface IssueRow extends GithubIssueRow {
  position: number;
  /** The scan queued a task for this issue at this time. */
  queuedAt?: number;
  /** The scan declined this issue at this time, for `reason`. */
  declinedAt?: number;
  /** Why the scan declined it, present with `declinedAt`. */
  reason?: string;
  /** A tumwater change closed this issue in this commit. */
  fixedIn?: string;
  /** GitHub closed this issue at this time, from these shas (a reopened issue keeps it). */
  closed?: { at: number; shas: string[] };
  /** The shas whose fixes for this issue have landed but not been pushed. */
  waitingPush?: string[];
  /** Every BUGS.md/PLANS.md entry mirroring this issue is retired. */
  retiredOnly?: boolean;
  /** The row came from the ledger's `closedRows` list — tumwater closed this issue and it is being
   * listed as closed. An open issue that still carries a stale `closed` marker after a reopen has
   * no such flag, which is what tells the two apart, and what `issueAge` reads. */
  wasClosed?: boolean;
  /** The row came from the ledger's `upstreamClosed` list — GitHub stopped listing this issue while
   * the ledger held it open, so tumwater lost it (closed upstream, deleted, or converted to a PR;
   * the listing cannot tell). Never set with `wasClosed`: the two lists are disjoint, and this row
   * has no close sha to print, only a last-seen-open instant. */
  upstreamClosed?: boolean;
  /** The entries whose `### ` heading mirrors this issue, read at the ledger's branch tip. */
  mirrors?: MirrorEntry[];
}

/** The header's facts, taken straight from the ledger. */
export interface IssuesHeader {
  repo: string;
  branch: string;
  checkedAt: number;
  gh: GithubIssuesLedger["gh"];
  reason?: string;
  /** How many issues the ledger lists as open (`open`), whatever the frame's rows keep. */
  openCount: number;
  /** How many issues tumwater closed the ledger keeps rows for (`closedRows`). */
  closedCount: number;
  /** How many issues the ledger records as closed upstream (`upstreamClosed`) — lost from GitHub's
   * open listing without tumwater closing them. 0 for a ledger with no such list. */
  upstreamClosedCount: number;
}

/** The ledger's issues as positioned rows: its `open` list sorted by issue number ascending,
 * numbered 1..N, each with the state the ledger's optional maps hold for its number — `queued`,
 * `declined` (with its reason), `fixedIn` (with its sha), `closed` (with its time and shas),
 * `waitingPush` (with its shas) and membership in `retiredOnly` — followed by the ledger's
 * `closedRows` in the same ascending order, each also carrying `wasClosed: true`, followed by the
 * ledger's `upstreamClosed` list in the same ascending order, each carrying `upstreamClosed: true`.
 * So positions run across all three lists, the closed issues last however low their numbers, and
 * `issueRowAt`, `--grep` and the detail view read this one function and can never disagree on which
 * issue position N denotes. Two front ends number their lists through it: `tumwater issues`
 * (src/cli/cli-query-commands.ts `cmdIssues`) and the dashboard's `GET /api/issues`
 * (src/gui/gui-issues-commands.ts `handleIssuesList`). */
export function issueRows(ledger: GithubIssuesLedger): IssueRow[] {
  // A hand-edited or foreign-generation ledger can hold no `open` list at all; the command then
  // reads an empty mirror rather than throwing out of the CLI, the way loadQuarantine reads a
  // malformed quarantine file as the empty list. The closed list follows the same rule.
  const byNumber = (rows: readonly GithubIssueRow[]): GithubIssueRow[] =>
    [...rows].sort((a, b) => a.number - b.number);
  const open = byNumber(Array.isArray(ledger.open) ? ledger.open : []);
  const closed = byNumber(Array.isArray(ledger.closedRows) ? ledger.closedRows : []);
  const upstream = byNumber(Array.isArray(ledger.upstreamClosed) ? ledger.upstreamClosed : []);
  const openRows = open.map((row, i) => foldIssueState(row, i + 1, ledger));
  const closedRows = closed.map((row, i) => ({
    ...foldIssueState(row, openRows.length + i + 1, ledger),
    wasClosed: true,
  }));
  const upstreamRows = upstream.map((row, i) => ({
    ...foldIssueState(row, openRows.length + closedRows.length + i + 1, ledger),
    upstreamClosed: true,
  }));
  return [...openRows, ...closedRows, ...upstreamRows];
}

function foldIssueState(row: GithubIssueRow, position: number, ledger: GithubIssuesLedger): IssueRow {
  const key = String(row.number);
  const declined = ledger.declined?.[key];
  const fixedIn = ledger.fixedIn?.[key];
  const closed = ledger.closed?.[key];
  const waitingPush = ledger.waitingPush?.[key];
  const queued = ledger.queued?.[key];
  return {
    ...row,
    position,
    ...(queued ? { queuedAt: queued.at } : {}),
    ...(declined ? { declinedAt: declined.at, reason: declined.reason } : {}),
    ...(fixedIn ? { fixedIn: fixedIn.sha } : {}),
    ...(closed ? { closed } : {}),
    ...(waitingPush && waitingPush.length > 0 ? { waitingPush } : {}),
    ...((ledger.retiredOnly ?? []).includes(row.number) ? { retiredOnly: true } : {}),
  };
}

/** The rows with only the issues whose number or title contains `pattern` (case-insensitively; a
 * numeric pattern also matches the number exactly), each kept row keeping its whole-list
 * `position` — the same rule `grepQuarantineRows` keeps for `quarantine --show`, so `--grep`
 * narrows what an operator reads without shifting the numbers `--show` addresses. The dashboard's
 * `GET /api/issues?q=` filter runs through this one function too. */
export function grepIssueRows(rows: readonly IssueRow[], pattern: string): IssueRow[] {
  const needle = pattern.toLowerCase();
  return rows.filter((r) => String(r.number).includes(pattern) || r.title.toLowerCase().includes(needle));
}

/** Every state the mirror read knows, in the order `issueRows` lists their rows: the issues still
 * open, the ones tumwater closed, then the ones GitHub closed upstream. The type and the accepted
 * list both come from this one array, so a state cannot reach one front end's filter and be
 * refused by the other — the mistake that left `GET /api/issues` answering 400 for `?state=lost`
 * long after `tumwater issues --lost` accepted it. */
export const ISSUE_STATES = ["open", "closed", "lost"] as const;

/** The state `tumwater issues --open`/`--closed`/`--lost` narrow the read to, and the value the
 * dashboard's `GET /api/issues?state=` query takes — derived from `ISSUE_STATES`. */
export type IssueState = typeof ISSUE_STATES[number];

/** Is `raw` one of the states `stateIssueRows` can filter to — the guard `GET /api/issues` checks
 * a `?state=` value against (the CLI needs none: its fixed `--open`/`--closed`/`--lost` flags can
 * only name a member). */
export function isIssueState(raw: string): raw is IssueState {
  return (ISSUE_STATES as readonly string[]).includes(raw);
}

/** The rows of one state only: `"lost"` keeps the rows `issueRows` marked `upstreamClosed` (the
 * ledger's `upstreamClosed` list), `"closed"` keeps the rows it marked `wasClosed` (the ledger's
 * `closedRows` list), and `"open"` keeps every row that is neither. The one place the state
 * filter runs, applied to already-positioned rows, so each kept row keeps its whole-list
 * `position` — the rule `grepIssueRows` keeps, and why `--show <n>` addresses the same issue a
 * filtered list numbers it by. The dashboard’s `GET /api/issues?state=` filter runs here too, so
 * the two front ends cannot divide open from closed differently. A row is told open from closed by
 * `wasClosed`, not by its `closed` marker: an issue reopened after tumwater closed it still carries
 * the marker. A lost row is told by `upstreamClosed` first, so it answers neither older filter —
 * the issues GitHub stopped listing are neither still open nor closed by tumwater; `--open`
 * promises the issues still open, and the read lists the lost ones in their own trailing group, so
 * listing one under `--open` would show a loss as if the mirror still held it. */
export function stateIssueRows(rows: readonly IssueRow[], state: IssueState): IssueRow[] {
  return rows.filter((r) => {
    if (state === "lost") return r.upstreamClosed === true;
    if (r.upstreamClosed === true) return false;
    return state === "closed" ? r.wasClosed === true : r.wasClosed !== true;
  });
}

/** Resolve what position N names in the ledger, by the same issue-number order `issueRows` uses.
 * Returns null below 1 and past the end of the list. */
export function issueRowAt(ledger: GithubIssuesLedger, position: number): IssueRow | null {
  if (position < 1) return null;
  return issueRows(ledger)[position - 1] ?? null;
}

/** The detail read's position rule, beside `issueRowAt`: the issue at position N of the whole
 * list, or the sentence naming why there is none. A `null` ledger is the empty mirror — the same
 * stance `noLedgerBody` (src/gui/gui-issues-commands.ts) takes for a mirror never read — so its
 * miss names 0 issues and no valid range. The count always names the whole list, which holds the
 * issues tumwater closed and the ones GitHub lost as well as the open ones the scan listed: the
 * list positions all three, so position 3 may name a closed issue and the range must never claim
 * the list holds only open ones. Both detail front ends state the miss through this one function:
 * `tumwater issues --show <n>` (src/cli/cli-query-commands.ts `cmdIssuesShow`) and
 * `GET /api/issues-show` (`handleIssuesShow`), so neither can number a detail read on a filtered
 * list and name a different issue than the other does (INV-DE6). */
export function issueAtPosition(
  ledger: GithubIssuesLedger | null,
  position: number,
): { row: IssueRow } | { message: string } {
  const row = ledger === null ? null : issueRowAt(ledger, position);
  if (row !== null) return { row };
  const count = ledger === null ? 0 : issueRows(ledger).length;
  return {
    message:
      `no GitHub issue at position ${position} (github issues mirror holds ${plural(count, "issue")})` +
      validPositionRange(count),
  };
}

/** The header a command prints for a ledger: its repo, branch, scan time and `gh` gate state, its
 * two row-list counts, and the probe's reason only when the probe was not ok (a ledger that
 * carries a reason while `gh` is ok names nothing extra). The counts are the ledger's own, so a
 * `--grep` frame, a follow's frame and the dashboard's filtered `GET /api/issues` reply restate the
 * same numbers as the unfiltered list. */
export function issuesHeader(ledger: GithubIssuesLedger): IssuesHeader {
  return {
    repo: ledger.repo,
    branch: ledger.branch,
    checkedAt: ledger.checkedAt,
    gh: ledger.gh,
    openCount: (Array.isArray(ledger.open) ? ledger.open : []).length,
    closedCount: (Array.isArray(ledger.closedRows) ? ledger.closedRows : []).length,
    upstreamClosedCount: (Array.isArray(ledger.upstreamClosed) ? ledger.upstreamClosed : []).length,
    ...(ledger.gh !== "ok" && ledger.reason ? { reason: ledger.reason } : {}),
  };
}

/** The ledger as the `tumwater issues` list: a header naming the repo, branch, open count, how
 * many issues tumwater closed the ledger keeps a row for, how many issues the ledger records as
 * closed upstream, and how long ago the scan ran, then one line per issue — every open issue
 * numbered first, then the ones tumwater closed, then the ones lost upstream — naming its number,
 * squashed title, trusted/untrusted, mirrored/not mirrored and its age (`updated <ago>` for an
 * open issue, `closed <ago>` for a closed one, `last seen open <ago>` for one lost upstream). A
 * ledger whose `gh` probe was not ok adds one line naming that state (and its reason when present),
 * since that is why a scan found nothing when GitHub was unreachable — the read itself never
 * depends on a working `gh`. */
export function renderIssues(rows: readonly IssueRow[], header: IssuesHeader, now: number): string {
  // Both counts come from the ledger, never from `rows`: `--grep` hands this function its kept
  // rows while `-f/--follow` repaints over a fresh read each frame, so a frame that kept one of
  // the two lists would otherwise report it as the whole mirror — a filtered frame reading
  // "0 open, 1 closed by tumwater" over a mirror holding two open issues. A closed row is listed
  // but never counted as open. When the ledger holds no closed rows the segment is nothing at all,
  // so a list without closes keeps its header exactly as it read before closed rows existed.
  const lines = [
    `github issues — ${header.repo} (${header.branch}): ` +
      // plural's `many` form stays "open": the count qualifies the adjective, so the plural
      // marker would land on the noun the header leaves implicit ("3 open issues").
      plural(header.openCount, "open", "open") +
      (header.closedCount > 0 ? `, ${plural(header.closedCount, "closed by tumwater", "closed by tumwater")}` : "") +
      (header.upstreamClosedCount > 0
        ? `, ${plural(header.upstreamClosedCount, "closed upstream", "closed upstream")}`
        : "") +
      `, checked ${humanAgo(header.checkedAt, now)}`,
  ];
  if (header.gh !== "ok") lines.push(`gh ${header.gh}${header.reason ? `: ${squash(header.reason, ISSUE_TITLE_WIDTH)}` : ""}`);
  if (rows.length === 0) return lines.join("\n");
  for (const r of rows) {
    const fixed = r.fixedIn && r.wasClosed !== true && r.upstreamClosed !== true ? ", fixed" : "";
    lines.push(
      `${r.position}. #${r.number} — ${squash(r.title, ISSUE_TITLE_WIDTH)} — ` +
        `${r.trusted ? "trusted" : "untrusted"}, ${r.mirrored ? "mirrored" : "not mirrored"}${fixed}, ${issueAge(r, now)}`,
    );
  }
  return lines.join("\n");
}

/** The issue's own age. For an open row, the `updatedAt` GitHub reported; for a row from
 * `closedRows`, whose `updatedAt` the closer set to the close instant, `closed <ago>` — so the list
 * never shows a closed issue as if it were live. For a row from `upstreamClosed`, never a close the
 * ledger can date — GitHub reported no close and tumwater made none — `last seen open <ago>`, the
 * instant the last listing that saw it ran, read from the row's `closedAt` — the scan's clock, the
 * same one the detail view and the JSON age the phrase from — never the issue's GitHub `updatedAt`,
 * which the scan keeps at the issue's last content update; a lost issue is never printed with
 * `closed <ago>`, would claim a close tumwater cannot back. A ledger row whose timestamp GitHub
 * did not supply (or a hand-edited one that is not a date) has no age to name, so the row says so
 * rather than printing `NaN`. */
function issueAge(row: IssueRow, now: number): string {
  // A lost row ages from the scan's closedAt — the instant the last listing that saw it open ran —
  // the detail view's clock and the field's contract, not the issue's updatedAt, which on a real
  // (scan-written) ledger stays at the last content update and can read months stale.
  if (row.upstreamClosed === true)
    return typeof row.closedAt === "number" && !Number.isNaN(row.closedAt)
      ? `last seen open ${humanAgo(row.closedAt, now)}`
      : "last seen unknown";
  const at = Date.parse(row.updatedAt);
  if (row.wasClosed === true) return Number.isNaN(at) ? "closed unknown" : `closed ${humanAgo(at, now)}`;
  return Number.isNaN(at) ? "updated unknown" : `updated ${humanAgo(at, now)}`;
}

/** One issue as the `tumwater issues --show <n>` detail, the read-only twin of
 * `renderQuarantineDetail`: the whole title unsquashed, the url, the author and its
 * `authorAssociation`, its labels, `updated <ISO time>`, then tumwater's own state for that
 * issue — `queued <ago>`, `declined <ago>: <reason>`, `fixed by <sha>`, `closed <ago>`,
 * `waiting for a push of <shas>`, or `every mirroring entry is retired` — and the body excerpt
 * when the ledger holds one. Every state line prints only when the ledger holds that state, so a
 * plain open issue names none of them. */
export function renderIssueDetail(
  row: IssueRow,
  position: number,
  now: number,
  mirrors: readonly MirrorEntry[] = [],
): string {
  const lines = [
    `issue ${position}: #${row.number} — ${row.title}`,
    `  url: ${row.url}`,
    `  author: ${row.author}${row.authorAssociation ? ` (${row.authorAssociation})` : ""}`,
    `  labels: ${row.labels.length > 0 ? row.labels.join(", ") : "none"}`,
    `  updated: ${row.updatedAt}`,
  ];
  for (const state of issueStateLines(row, now)) lines.push(`  ${state}`);
  for (const entry of mirrors) lines.push(`  mirrored by ${entry.file} (${entry.section}): ${entry.heading}`);
  if (row.bodyExcerpt) lines.push("  body excerpt:", ...row.bodyExcerpt.split("\n").map((l) => `    ${l}`));
  return lines.join("\n");
}

// tumwater's state for one issue, one line per state the ledger holds. `closed` comes before the
// live states because a reopened issue is the case where both hold: the ledger records the close
// and the scan lists the issue again.
function issueStateLines(row: IssueRow, now: number): string[] {
  const lines: string[] = [];
  if (row.closed) lines.push(`closed ${humanAgo(row.closed.at, now)}${row.closed.shas.length > 0 ? `: ${row.closed.shas.join(", ")}` : ""}`);
  // The loss the ledger holds no close for: said in its own words, from the instant the last
  // listing saw the issue open, and never mixed with the `closed <ago>: <shas>` line above —
  // tumwater did not close it and has no sha to cite.
  if (row.upstreamClosed === true)
    lines.push(
      typeof row.closedAt === "number" && !Number.isNaN(row.closedAt)
        ? `closed upstream — last seen open ${humanAgo(row.closedAt, now)}`
        : "closed upstream — last seen unknown",
    );
  if (row.fixedIn) lines.push(`fixed by ${row.fixedIn}`);
  if (row.waitingPush) lines.push(`waiting for a push of ${row.waitingPush.join(", ")}`);
  if (row.queuedAt !== undefined) lines.push(`queued ${humanAgo(row.queuedAt, now)}`);
  if (row.declinedAt !== undefined) lines.push(`declined ${humanAgo(row.declinedAt, now)}${row.reason ? `: ${row.reason}` : ""}`);
  if (row.retiredOnly) lines.push("every mirroring entry is retired");
  return lines;
}

/** The structured JSON document `tumwater issues --json` serves and `handleIssuesList` answers
 * GET /api/issues with: the ledger's facts a script reads
 * instead of parsing text — the repo, branch, scan time and `gh` gate state (with its reason when
 * the probe was not ok), and the positioned rows with their folded state. */
export function issuesJson(rows: readonly IssueRow[], header: IssuesHeader): Record<string, unknown> {
  return {
    read: true,
    repo: header.repo,
    branch: header.branch,
    checkedAt: header.checkedAt,
    gh: header.gh,
    ...(header.reason ? { reason: header.reason } : {}),
    issues: rows,
  };
}
