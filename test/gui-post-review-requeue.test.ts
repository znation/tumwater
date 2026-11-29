import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { initProject } from "../src/init/init.js";
import { handlePostReviewRequeue } from "../src/gui/gui-endpoint-commands.js";
import { readPostReviews } from "../src/review/post-merge-review.js";
import { eventsLogPath, postReviewPath } from "../src/paths.js";
import { dayKey } from "../src/text/datetime.js";
import { headSha, makeRepo, sh } from "./fixtures/repo-fixtures.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";

// POST /api/post-review-requeue (src/gui/gui-operator-commands.ts): the Post-merge reviews card's
// Requeue dropped, the browser twin of `tumwater reviews --requeue-dropped --since <day>`,
// through the same requeueDroppedReviews, so the endpoint and the CLI queue the same commits.

const post = (root: string, body: string) => captureJson((res) => handlePostReviewRequeue(fakeReq(body), res, root));

function writeEvents(repo: string, events: Record<string, unknown>[]): void {
  writeFileDeep(eventsLogPath(repo), events.map((e) => JSON.stringify(e)).join("\n") + "\n");
}

function commitOnMain(repo: string, subject: string): string {
  sh(repo, "git", "commit", "--allow-empty", "-q", "-m", subject);
  return headSha(repo);
}

test("POST /api/post-review-requeue queues a dropped commit on main once, then queues nothing new", async () => {
  const repo = makeRepo();
  await initProject(repo, "requeue endpoint test");
  const today = dayKey(Date.now());
  const fixed = commitOnMain(repo, "fix the parser");
  writeEvents(repo, [{ ts: Date.now(), source: "clean", type: "review_dropped", commit: fixed, summary: "fix the parser" }]);

  const first = await post(repo, JSON.stringify({ since: today }));
  assert.equal(first.captured.status, 200);
  const d = first.data as { ok: boolean; since: string; queued: number; skipped: { alreadyQueued: number }; message: string };
  assert.equal(d.ok, true);
  assert.equal(d.since, today);
  assert.equal(d.queued, 1);
  assert.match(d.message, /^queued 1 dropped post-merge reviews from \d{4}-\d{2}-\d{2} — skipped 0 already queued, 0 not on main, 0 unresolved$/);
  assert.deepEqual(
    readPostReviews(repo).map((e) => ({ commit: e.commit, role: e.role, summary: e.summary })),
    [{ commit: fixed, role: "clean", summary: "fix the parser" }],
  );

  const second = await post(repo, JSON.stringify({ since: today }));
  assert.equal(second.captured.status, 200);
  const again = second.data as { queued: number; skipped: { alreadyQueued: number } };
  assert.equal(again.queued, 0);
  assert.equal(again.skipped.alreadyQueued, 1);
  assert.equal(readPostReviews(repo).filter((e) => e.commit === fixed).length, 1, "the commit is queued once");
});

test("POST /api/post-review-requeue skips a drop for a commit not on main and writes nothing", async () => {
  const repo = makeRepo();
  await initProject(repo, "requeue endpoint off-main test");
  const today = dayKey(Date.now());
  writeEvents(repo, [{ ts: Date.now(), source: "clean", type: "review_dropped", commit: "f".repeat(40), summary: "not on main" }]);

  const { captured, data } = await post(repo, JSON.stringify({ since: today }));
  assert.equal(captured.status, 200);
  const d = data as { queued: number; skipped: { notOnMain: number } };
  assert.equal(d.queued, 0);
  assert.equal(d.skipped.notOnMain, 1);
  assert.deepEqual(readPostReviews(repo), []);
});

test("POST /api/post-review-requeue answers 400 for a missing or non-day since and leaves the queue byte-for-byte", async () => {
  const repo = makeRepo();
  await initProject(repo, "requeue endpoint bad-body test");
  const queue = JSON.stringify({ pending: [{ commit: "a".repeat(40), role: "improve", summary: "tidy the parser" }] });
  writeFileDeep(postReviewPath(repo), queue);

  for (const body of ["{}", JSON.stringify({ since: "2026-02-30" }), JSON.stringify({ since: "yesterday" }), JSON.stringify({ since: 20261129 })]) {
    const { captured, data } = await post(repo, body);
    assert.equal(captured.status, 400, body);
    assert.match((data as { error: string }).error, /YYYY-MM-DD/, body);
  }
  assert.equal(fs.readFileSync(postReviewPath(repo), "utf8"), queue);
});
