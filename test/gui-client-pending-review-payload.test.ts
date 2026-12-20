import test from "node:test";
import assert from "node:assert/strict";
import { handleReviewsMatch, handlePostReviewShow } from "../src/gui/gui-endpoint-commands.js";
import { captureJson } from "./fakes/fake-res.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";
import { clientScope, noopStore } from "./helpers/gui-client-scope.js";
import { postReviewPath } from "../src/paths.js";
import { sleep } from "./helpers/wait.js";

// The Post-merge reviews card's two served reads joined into its paint: the Search box's
// body-match filter reads /api/reviews-match's { indexes, commits } (handleReviewsMatch) and
// each row's View reads /api/post-review-show's { position, commit, text }
// (handlePostReviewShow). The served shapes are pinned self-referentially over the seeded queue
// in test/gui-post-review-accept.test.ts and the card against hand-built literals in
// test/gui-client-pending.test.ts, but nothing joins a served document into the card's paint —
// this file does, so a field renamed on either side reddens here instead of silently degrading
// the body-match filter or the detail viewer. Every assertion reads a value the served document
// carries, never a literal copied from the fixture.

const COMMIT_A = "a1".repeat(20);
const COMMIT_B = "b2".repeat(20);
const GREP = "ZEBRA";
const SUMMARY_A = "tidy the parser";
const SUMMARY_B = "rework the docs";
// Entry A's body carries the grep word and markup the served text must reach the pre escaped;
// neither entry's shown fields (role, commit, summary, status bracket) carry the grep word, so
// the served answer's only match is the body's.
const BODY_A = 'verdict: the ZEBRA pattern & <b>markup</b> survived';
const ENTRY_A = { commit: COMMIT_A, role: "improve", summary: SUMMARY_A, body: BODY_A };
const ENTRY_B = { commit: COMMIT_B, role: "clean", summary: SUMMARY_B };
const ENTRIES = [ENTRY_A, ENTRY_B];

// The shared HTML escape the card's esc keeps — the contract the served text's markup is
// asserted against, the same substitutions test/gui-client-pending.test.ts spells by hand.
const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
};
const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c] ?? c);

interface MatchDoc { indexes: number[]; commits: string[] }
interface ShowDoc { position: number; commit: string; text: string }

// Seed the queue, then serve the card's two asks through the real handlers over captureJson.
async function serve(root: string): Promise<{ match: MatchDoc; showA: ShowDoc; showB: ShowDoc }> {
  writeFileDeep(postReviewPath(root), JSON.stringify({ pending: ENTRIES }));
  const match = await captureJson((res) => handleReviewsMatch(new URLSearchParams({ grep: GREP }), res, root));
  assert.equal(match.captured.status, 200);
  const showA = await captureJson((res) => handlePostReviewShow(new URLSearchParams({ sha: COMMIT_A }), res, root));
  assert.equal(showA.captured.status, 200);
  const showB = await captureJson((res) => handlePostReviewShow(new URLSearchParams({ sha: COMMIT_B }), res, root));
  assert.equal(showB.captured.status, 200);
  return {
    match: match.data as MatchDoc,
    showA: showA.data as ShowDoc,
    showB: showB.data as ShowDoc,
  };
}

interface ReviewCardFns {
  setPendingReviewGrep(text: string): void;
  fetchPendingReviewMatch(): Promise<void>;
  reviewViewClick(commit: string): Promise<void>;
  renderPendingReviews(status: unknown): void;
}

// The reviewViewScope rig shape of test/gui-client-pending.test.ts: clientScope over the same
// regions, the seeded queue's entries as lastStatus's postReviews list, and a per-element $
// stub. The getJson stand-in dispatches on the exact URL the client builds.
function reviewCardScope(getJson: (path: string) => Promise<unknown>) {
  const els: Record<string, { innerHTML: string }> = { pendingreviews: { innerHTML: "" } };
  const scope = clientScope<ReviewCardFns>(
    ["err-message", "format", "labels", "pending-table"],
    ["setPendingReviewGrep", "fetchPendingReviewMatch", "reviewViewClick", "renderPendingReviews"],
    {
      $: (id: string) => els[id],
      getJson,
      reviewAcceptSlot: { armed: () => false, arm: () => {}, disarm: () => {} },
      lastStatus: { postReviews: ENTRIES },
      pendingAcceptCommit: "",
      pendingReviewRole: "",
      pendingReviewState: "",
      pendingReviewGrep: "",
      pendingReviewMatch: null,
      pendingReviewMatchAt: Date.now(),
      store: noopStore,
    },
  );
  return { ...scope, card: () => els["pendingreviews"]!.innerHTML };
}

const run = () => sleep(10);

test("the Post-merge reviews card paints the served /api/reviews-match and /api/post-review-show documents", async () => {
  const root = makeRepo();
  const served = await serve(root);

  // The served documents carry the seeded queue's own values: only entry A's body matches, and
  // each row's show answers its own position, commit and renderPostReviewDetail text.
  assert.deepEqual(served.match.indexes, [0], "only entry A's body matches the grep word");
  assert.deepEqual(served.match.commits, [COMMIT_A], "the served commits name the entry at each index");
  assert.equal(served.showA.position, 1);
  assert.equal(served.showA.commit, COMMIT_A);
  assert.equal(served.showB.position, 2);
  assert.equal(served.showB.commit, COMMIT_B);
  const headA = /^post-merge review (\d+): (\S+) ([0-9a-f]{8}) — (.*)$/m.exec(served.showA.text);
  assert.ok(headA, "entry A's served detail carries its head");
  assert.ok(served.showA.text.includes("Body:\n" + BODY_A), "entry A's served detail carries its body verbatim");
  const headB = /^post-merge review (\d+): (\S+) ([0-9a-f]{8}) — (.*)$/m.exec(served.showB.text);
  assert.ok(headB, "entry B's served detail carries its head");
  // The fixture's premise: no shown field of either row carries the grep word, so the only
  // match the served document can grant is entry A's body's.
  for (const shown of [ENTRY_A.role, ENTRY_A.commit, ENTRY_A.summary, ENTRY_B.role, ENTRY_B.commit, ENTRY_B.summary]) {
    assert.ok(!shown.toLowerCase().includes(GREP.toLowerCase()), "no shown field carries the grep word");
  }

  const fetched: string[] = [];
  const grepUrl = `/api/reviews-match?grep=${GREP}`;
  const showUrlA = `/api/post-review-show?sha=${COMMIT_A}`;
  const showUrlB = `/api/post-review-show?sha=${COMMIT_B}`;
  const { setPendingReviewGrep, reviewViewClick, card } = reviewCardScope(async (path: string) => {
    fetched.push(path);
    if (path === grepUrl) return served.match;
    if (path === showUrlA) return served.showA;
    if (path === showUrlB) return served.showB;
    return {};
  });

  // The Search box: the served indexes/commits document keeps the body-only row over the
  // filtered-out other row, at the served count.
  setPendingReviewGrep(GREP);
  await run();
  assert.deepEqual(fetched, [grepUrl], "the box fetched exactly the served grep document");
  assert.ok(card().includes(`post-merge reviews (${served.match.indexes.length} of ${ENTRIES.length}):`),
    "the card keeps the served body-match count over the whole queue");
  assert.ok(card().includes(`${headA![2]!} ${headA![3]!} · ${headA![4]!}`),
    "the kept row paints at its served role label, short sha and summary");
  assert.ok(!card().includes(served.showB.commit.slice(0, 8)), "the filtered-out row's short sha is gone");
  assert.ok(!card().includes(SUMMARY_B), "the filtered-out row's summary is gone");

  // The row View: the Search box clears so the filtered-out row paints again, then each row's
  // View fetches its served detail once — the box-clear is the drive step the second row's
  // served-text assertion needs, since a filtered-out row paints no button or pre.
  setPendingReviewGrep("");
  await run();
  assert.equal(fetched.length, 1, "clearing the box fetches nothing and keeps no body match");
  assert.ok(card().includes(`post-merge reviews (${ENTRIES.length}):`), "both rows paint once the filter clears");

  await reviewViewClick(COMMIT_A);
  assert.deepEqual(fetched.slice(1), [showUrlA], "row A fetched exactly its served show URL");
  assert.ok(card().includes(`data-reviewview='${COMMIT_A}'>Hide</button><pre class='mono'>${escapeHtml(served.showA.text)}</pre>`),
    "row A's button reads Hide with its pre carrying the served detail text escaped as served");

  await reviewViewClick(COMMIT_B);
  assert.deepEqual(fetched.slice(2), [showUrlB], "row B fetched exactly its served show URL");
  assert.equal((card().match(/<pre class='mono'>/g) ?? []).length, 1, "one row is open at a time");
  assert.ok(card().includes(`data-reviewview='${COMMIT_B}'>Hide</button><pre class='mono'>${escapeHtml(served.showB.text)}</pre>`),
    "row B's opened View carries its served detail text");
  assert.ok(card().includes(`data-reviewview='${COMMIT_A}'>View</button>`), "row A closed when row B opened");

  assert.deepEqual(fetched, [grepUrl, showUrlA, showUrlB], "each served document was fetched exactly once");
});
