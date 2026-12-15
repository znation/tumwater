// The fixture factories the github-issue tests share: the ledger row, the ledger around it, and
// the raw `gh api` issue payload the fake `gh` answers with. Before this module each of the four
// files exercising the github-issue subsystem carried its own copy — close, queue, and
// ledger-race each hand-rolled a row factory, close and queue a byte-identical ledgerWith and
// issue payload, and close and queue the same instant — so the shapes could drift between files
// testing the same subsystem. The per-file differences are options here: `mirrored` rides on
// ledgerRow's overrides (the close tests preset it true through their own one-line wrapper), and
// the owner-authored payload rides on OWNER_ISSUE. What stays local differs in kind: the repo
// setups commit different things (close nothing, queue a backlog, scan the given files,
// ledger-race a mirror heading and a fix commit), and scan's row8/row7 keep their own names and
// doc comments while delegating their row shape here.

import type { GithubIssueRow, GithubIssuesLedger } from "../../src/github/github-issues-state.js";

/** The instant the shared ledger fixture stamps and the close and queue tests run their time
 * arithmetic from — one declaration, so ledgerWith's checkedAt and the tests' offsets cannot
 * drift apart. Read by test/github-issue-close.test.ts and test/github-issue-queue.test.ts,
 * each importing it as NOW. */
export const LEDGER_NOW = Date.parse("2026-11-21T12:00:00Z");

/** An open ledger row as the scan writes it, with the fields a test overrides. `mirrored`
 * defaults false — the queue's unmirrored baseline. Read by test/github-issue-queue.test.ts
 * and test/github-issue-ledger-race.test.ts (seedLedger), and through the local wrappers of
 * test/github-issue-close.test.ts (mirrored true), test/github-issue-scan.test.ts
 * (row8/row7), and test/mirror-upstream-note.test.ts (row). */
export function ledgerRow(n: number, overrides: Partial<GithubIssueRow> = {}): GithubIssueRow {
  return {
    number: n,
    title: `Issue ${n}`,
    url: `https://github.com/o/r/issues/${n}`,
    author: "maintainer",
    trusted: true,
    mirrored: false,
    labels: [],
    updatedAt: "2026-11-20T00:00:00Z",
    ...overrides,
  };
}

/** A ledger naming `open` rows, stamped at LEDGER_NOW, with the fields a test overrides. Read by
 * test/github-issue-close.test.ts, test/github-issue-queue.test.ts, and
 * test/github-issue-ledger-race.test.ts (seedLedger, which restamps checkedAt at its own T0). */
export function ledgerWith(open: GithubIssueRow[], extra: Partial<GithubIssuesLedger> = {}): GithubIssuesLedger {
  return { repo: "o/r", branch: "main", checkedAt: LEDGER_NOW, gh: "ok", open, ...extra };
}

/** The owner-authored attributes a trusted issue carries; spread into ghIssue's overrides for the
 * owner issues the close, queue, and scan tests feed the fake `gh`. Read by those three files. */
export const OWNER_ISSUE: Record<string, unknown> = {
  author_association: "OWNER",
  user: { login: "maintainer" },
};

/** A raw issue as `gh api repos/<repo>/issues` returns it — a stranger's issue by default, the
 * scan's untrusted baseline — with the fields a test overrides. Read by
 * test/github-issue-scan.test.ts bare and with overrides, and by the close and queue tests
 * through OWNER_ISSUE. */
export function ghIssue(n: number, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    number: n,
    title: `Issue ${n}`,
    html_url: `https://github.com/o/r/issues/${n}`,
    body: "",
    updated_at: "2026-11-20T00:00:00Z",
    author_association: "NONE",
    user: { login: "someone" },
    labels: [],
    ...overrides,
  };
}
