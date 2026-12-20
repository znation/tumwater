import test from "node:test";
import assert from "node:assert/strict";
import {
  countUpstreamClosed,
  cutExcerpt,
  githubIssuesSummary,
  githubUpstreamClosedSentence,
  isMirroredChanged,
} from "../src/github/github-issues-state.js";
import type { GithubIssueRow, GithubIssuesLedger } from "../src/github/github-issues-state.js";

// The mirror's one count source and the one sentence two surfaces render it with (INV-DG2). This
// file pins the fold and the wording alone.

const row = (number: number): GithubIssueRow => ({
  number,
  title: `issue ${number}`,
  url: `https://github.com/acme/widgets/issues/${number}`,
  author: "someone",
  trusted: true,
  mirrored: false,
  labels: [],
  updatedAt: "2026-11-21T00:00:00Z",
});

const ledger = (over: Partial<GithubIssuesLedger> = {}): GithubIssuesLedger => ({
  repo: "acme/widgets",
  branch: "main",
  checkedAt: 1000,
  gh: "ok",
  open: [],
  ...over,
});

test("the summary's upstreamClosed counts the ledger's lost-issue list", () => {
  const lost: GithubIssueRow[] = [{ ...row(7), closedAt: 900 }, { ...row(8), closedAt: 950 }];
  assert.equal(githubIssuesSummary(ledger({ upstreamClosed: lost }), "tumwater").upstreamClosed, 2);
  assert.equal(countUpstreamClosed(ledger({ upstreamClosed: lost })), 2);
});

test("an absent, empty or malformed upstreamClosed list counts 0", () => {
  // The shape every ledger had before the record existed, and the shape a scan leaves when an
  // issue comes back (recordUpstreamCloses deletes the list then).
  for (const upstreamClosed of [undefined, []]) {
    assert.equal(countUpstreamClosed(ledger({ upstreamClosed })), 0);
    assert.equal(githubIssuesSummary(ledger({ upstreamClosed }), "tumwater").upstreamClosed, 0);
  }
  // A hand-edited ledger that names something other than a list is not a count.
  assert.equal(countUpstreamClosed(ledger({ upstreamClosed: "yes" as unknown as GithubIssueRow[] })), 0);
});

test("isMirroredChanged reads the mirror baseline: no record or an equal updatedAt is unchanged, a differing one is changed", () => {
  const mirrored: GithubIssueRow = { ...row(4), mirrored: true };
  // No record yet: an issue the scan has not baselined is never "changed".
  assert.equal(isMirroredChanged(ledger({ open: [mirrored] }), mirrored), false);
  // Equal strings: GitHub's copy still carries what the mirror was baselined at.
  const same = ledger({
    open: [mirrored],
    mirrored: { "4": { updatedAt: "2026-11-21T00:00:00Z", at: 500 } },
  });
  assert.equal(isMirroredChanged(same, mirrored), false);
  // A differing updatedAt: an edit or a comment landed after mirroring.
  const moved = ledger({
    open: [mirrored],
    mirrored: { "4": { updatedAt: "2026-11-20T00:00:00Z", at: 500 } },
  });
  assert.equal(isMirroredChanged(moved, mirrored), true);
  // A record for another issue holds nothing, and an unmirrored row is never changed even with a
  // record under its number (the entry was retired; the record drops with the row on the next
  // scan).
  const other = ledger({
    open: [mirrored],
    mirrored: { "5": { updatedAt: "2026-11-20T00:00:00Z", at: 500 } },
  });
  assert.equal(isMirroredChanged(other, mirrored), false);
  const unmirroredRow = { ...row(4), mirrored: false };
  assert.equal(
    isMirroredChanged(ledger({ open: [unmirroredRow], mirrored: { "4": { updatedAt: "2026-11-20T00:00:00Z", at: 500 } } }), unmirroredRow),
    false,
  );
});

test("the summary's unmirrored fold counts a changed-mirrored trusted issue and not an unchanged one", () => {
  const moved = { ...row(4), mirrored: true };
  const quiet = { ...row(5), mirrored: true };
  const plain = row(6);
  const led = ledger({
    open: [moved, quiet, plain],
    mirrored: {
      "4": { updatedAt: "2026-11-20T00:00:00Z", at: 500 },
      "5": { updatedAt: "2026-11-21T00:00:00Z", at: 500 },
    },
  });
  // The moved issue waits like an unmirrored one; the quiet one is settled by its mirror.
  assert.equal(githubIssuesSummary(led, "tumwater").unmirrored, 2);
  // A settled one — declined at its current updatedAt — leaves the fold even when moved.
  const declined = ledger({
    open: [moved],
    mirrored: { "4": { updatedAt: "2026-11-20T00:00:00Z", at: 500 } },
    declined: { "4": { at: 600, updatedAt: "2026-11-21T00:00:00Z", reason: "dup" } },
  });
  assert.equal(githubIssuesSummary(declined, "tumwater").unmirrored, 0);
});

test("the upstream-close sentence agrees with its count and names the repo", () => {
  assert.equal(
    githubUpstreamClosedSentence("acme/widgets", 1),
    "1 open issue on acme/widgets was closed upstream while tumwater held it open",
  );
  assert.equal(
    githubUpstreamClosedSentence("acme/widgets", 4),
    "4 open issues on acme/widgets were closed upstream while tumwater held them open",
  );
  // No age clause: a loss says the same thing however fresh or stale the scan is.
  assert.equal(githubUpstreamClosedSentence("acme/widgets", 2).includes("ago"), false);
  // A lost issue may have had a fix merged on main but not yet pushed (the scan drops that
  // waitingPush record), so the sentence claims only that tumwater held it open.
  assert.equal(githubUpstreamClosedSentence("acme/widgets", 2).includes("no fix"), false);
});

test("cutExcerpt counts code points and never splits an astral character in half", () => {
  // U+1F389 is one code point but two code units (a surrogate pair). A code-unit cut at three
  // units would end on the lone high surrogate; the contract counts code points, so the pair
  // stays whole or is dropped entirely.
  assert.equal(cutExcerpt("ab\u{1F389}cd", 3), "ab\u{1F389}");
  assert.equal(cutExcerpt("\u{1F389}\u{1F389}\u{1F389}\u{1F389}\u{1F389}", 3), "\u{1F389}\u{1F389}\u{1F389}");
});

test("cutExcerpt passes text at or within the cap through untouched and cuts over-cap text to the first max code points", () => {
  assert.equal(cutExcerpt("fix it", 120), "fix it");
  assert.equal(cutExcerpt("abcdef", 6), "abcdef");
  assert.equal(cutExcerpt("abcdef", 3), "abc");
  assert.equal(cutExcerpt("", 5), "");
});
