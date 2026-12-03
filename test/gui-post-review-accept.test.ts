import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handlePostReviewAccept, handlePostReviewShow } from "../src/gui/gui-endpoint-commands.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";
import { postReviewPath } from "../src/paths.js";
import { readPostReviews } from "../src/review/post-merge-review.js";
import { renderPostReviewDetail } from "../src/review/post-merge-review-render.js";
import { eventsOfType } from "./fixtures/log-fixtures.js";

// POST /api/post-review-accept (src/gui/gui-operator-commands.ts): the Post-merge reviews card
// row's two-click Accept, the browser twin of `tumwater reviews --accept <n>` — through the same
// acceptPostReviewBySha removal, so the endpoint and the CLI remove the same entry and log the
// same warning.

const post = (root: string, body: unknown) => captureJson((res) => handlePostReviewAccept(fakeReq(JSON.stringify(body)), res, root));

function seed(root: string, entries: unknown[]): void {
  writeFileDeep(postReviewPath(root), JSON.stringify({ pending: entries }));
}

test("POST /api/post-review-accept { sha } answers 200 accepted and removes the matching entry", async () => {
  const root = makeRepo();
  const a = "a".repeat(40);
  const b = "b".repeat(40);
  seed(root, [
    { commit: a, role: "improve", summary: "tidy the parser" },
    { commit: b, role: "clean", summary: "rework the docs" },
  ]);
  const { captured, data } = await post(root, { sha: b.toUpperCase() });
  assert.equal(captured.status, 200);
  const d = data as { ok: boolean; status: string; role: string; commit: string; summary: string; message: string };
  assert.equal(d.ok, true);
  assert.equal(d.status, "accepted");
  assert.equal(d.role, "clean");
  assert.equal(d.commit, b);
  assert.equal(d.summary, "rework the docs");
  assert.match(d.message, /^accepted the post-merge review of [0-9a-f]{8} unreviewed — rework the docs$/);
  assert.deepEqual(
    readPostReviews(root).map((e) => e.role),
    ["improve"],
    "the matching entry is removed, the other keeps FIFO order",
  );
  const warnings = eventsOfType(root, "warning").filter((e) => e.source === "clean");
  assert.equal(warnings.length, 1, "exactly one warning under clean");
});

test("POST /api/post-review-accept an unknown sha answers 200 gone and writes nothing", async () => {
  const root = makeRepo();
  seed(root, [{ commit: "a".repeat(40), role: "improve", summary: "tidy the parser" }]);
  const before = readPostReviews(root);
  const { captured, data } = await post(root, { sha: "f".repeat(40) });
  assert.equal(captured.status, 200);
  assert.deepEqual((data as { ok: boolean; status: string }).status, "gone");
  assert.deepEqual(readPostReviews(root), before, "nothing is removed");
  assert.equal(eventsOfType(root, "warning").length, 0, "no warning is logged");
});

test("POST /api/post-review-accept a rejected sha answers 200 accepted and removes it", async () => {
  const root = makeRepo();
  const b = "b".repeat(40);
  seed(root, [
    { commit: "a".repeat(40), role: "improve", summary: "tidy the parser" },
    { commit: b, role: "clean", summary: "bad change", rejected: ["no tests"] },
  ]);
  const { captured, data } = await post(root, { sha: b });
  assert.equal(captured.status, 200);
  const d = data as { ok: boolean; status: string; role: string; commit: string; summary: string };
  assert.equal(d.ok, true);
  assert.equal(d.status, "accepted");
  assert.equal(d.role, "clean");
  assert.equal(d.commit, b);
  assert.deepEqual(
    readPostReviews(root).map((e) => e.role),
    ["improve"],
    "the matching rejected entry is removed, the other keeps FIFO order",
  );
  assert.equal(eventsOfType(root, "warning").length, 1, "one accept warning is logged");
});

test("POST /api/post-review-accept a settled fixed sha answers 409 and leaves the file", async () => {
  const root = makeRepo();
  const b = "b".repeat(40);
  seed(root, [
    { commit: "a".repeat(40), role: "improve", summary: "tidy the parser" },
    { commit: b, role: "clean", summary: "fixed change", fixed: "c".repeat(40) },
  ]);
  const before = readPostReviews(root);
  const { captured, data } = await post(root, { sha: b });
  assert.equal(captured.status, 409);
  assert.match((data as { error: string }).error, /already merged its fix on main — nothing to accept/);
  assert.deepEqual(readPostReviews(root), before, "the settled fixed entry is left in place");
  assert.equal(eventsOfType(root, "warning").length, 0, "no warning is logged");
});

test("POST /api/post-review-accept a missing or non-hex sha answers 400 and writes nothing", async () => {
  const root = makeRepo();
  seed(root, [{ commit: "a".repeat(40), role: "improve", summary: "tidy the parser" }]);
  const before = readPostReviews(root);
  for (const body of [{}, { sha: "main" }, { sha: "--json" }, { sha: 42 }]) {
    const { captured, data } = await post(root, body);
    assert.equal(captured.status, 400, JSON.stringify(body));
    assert.doesNotMatch((data as { error: string }).error, /got undefined/);
  }
  assert.deepEqual(readPostReviews(root), before, "nothing is removed");
  assert.equal(eventsOfType(root, "warning").length, 0, "no warning is logged");
});

// GET /api/post-review-show?sha=<commit> (src/gui/gui-operator-commands.ts): the Post-merge reviews
// card row's View, the browser twin of `tumwater reviews --show <n>` — the same
// renderPostReviewDetail text, addressed by commit, and read-only.

const show = (root: string, query: string) => captureJson((res) => handlePostReviewShow(new URLSearchParams(query), res, root));

const SECOND = "b1c2d3e4".repeat(5);
const LONG_FAILURE = "x".repeat(100) + "y".repeat(100);
const REASON_ONE = "the first reason runs well past sixty characters so a squash would cut it short";
const REASON_TWO = "reason two <b>&</b> is also long enough that a clamp at sixty would hide its tail";

function seedShow(root: string): void {
  seed(root, [
    { commit: "a".repeat(40), role: "improve", summary: "tidy the parser" },
    {
      commit: SECOND,
      role: "clean",
      summary: "rework the docs",
      body: "first body line\nsecond body line",
      rejected: [REASON_ONE, REASON_TWO],
      failures: 2,
      lastFailure: LONG_FAILURE,
    },
  ]);
}

test("GET /api/post-review-show?sha answers 200 with the entry's position, commit and whole detail text", async () => {
  const root = makeRepo();
  seedShow(root);
  const { captured, data } = await show(root, `sha=${SECOND.slice(0, 7)}`);
  assert.equal(captured.status, 200);
  const d = data as { position: number; commit: string; text: string };
  assert.equal(d.position, 2);
  assert.equal(d.commit, SECOND);
  assert.ok(d.text.includes("first body line\nsecond body line"), "the whole body is kept");
  assert.ok(d.text.includes(REASON_ONE) && d.text.includes(REASON_TWO), "both reasons are unsquashed");
  assert.ok(d.text.includes(LONG_FAILURE), "the whole last failure is kept");
  assert.equal(d.text, renderPostReviewDetail(readPostReviews(root)[1]!, 2, Date.now()), "the same text tumwater reviews --show 2 prints");
});

test("GET /api/post-review-show an unknown full-length sha answers 200 ok false naming the short commit", async () => {
  const root = makeRepo();
  seedShow(root);
  const { captured, data } = await show(root, `sha=${"f".repeat(40)}`);
  assert.equal(captured.status, 200);
  const d = data as { ok: boolean; message: string };
  assert.equal(d.ok, false);
  assert.ok(d.message.includes("ffffffff"), "the message names the short commit");
  assert.match(d.message, /no longer in the post-merge review queue/);
});

test("GET /api/post-review-show a missing or non-hex sha answers 400", async () => {
  const root = makeRepo();
  seedShow(root);
  for (const query of ["", "sha=zzz", "sha=--json"]) {
    const { captured } = await show(root, query);
    assert.equal(captured.status, 400, query);
  }
});

test("GET /api/post-review-show writes nothing to post-review.json", async () => {
  const root = makeRepo();
  seedShow(root);
  const before = readFileSync(postReviewPath(root), "utf8");
  await show(root, `sha=${SECOND.slice(0, 7)}`);
  await show(root, `sha=${"f".repeat(40)}`);
  await show(root, "sha=zzz");
  assert.equal(readFileSync(postReviewPath(root), "utf8"), before);
});

// GET /api/reviews-match?grep=<text> (src/gui/gui-operator-commands.ts): the Post-merge reviews
// card's body-match read — the browser twin of `tumwater reviews --grep` — answering the
// ascending 0-based indexes of the /api/status-projected entries that match.
import { handleReviewsMatch } from "../src/gui/gui-endpoint-commands.js";

const match = (root: string, query: string) => captureJson((res) => handleReviewsMatch(new URLSearchParams(query), res, root));

test("GET /api/reviews-match?grep answers the ascending indexes of entries whose body matches", async () => {
  const root = makeRepo();
  seed(root, [
    { commit: "a".repeat(40), role: "improve", summary: "add x", body: "alpha zebra" },
    { commit: "b".repeat(40), role: "clean", summary: "fix y", body: "nothing here" },
  ]);
  const { captured, data } = await match(root, "grep=zebra");
  assert.equal(captured.status, 200);
  assert.deepEqual((data as { indexes: number[] }).indexes, [0]);
  assert.deepEqual((data as { commits: string[] }).commits, ["a".repeat(40)], "the answer carries the matched entry's commit, not just its index");
});

test("GET /api/reviews-match matches case-insensitively across the fields tumwater reviews --grep reads", async () => {
  const root = makeRepo();
  seed(root, [
    { commit: "a".repeat(40), role: "improve", summary: "add x", body: "ZEBRA" },
    { commit: "b".repeat(40), role: "clean", summary: "fix y" },
  ]);
  const { data } = await match(root, "grep=zebra");
  assert.deepEqual((data as { indexes: number[] }).indexes, [0]);
});

test("GET /api/reviews-match a missing or blank grep answers 400", async () => {
  const root = makeRepo();
  seed(root, [{ commit: "a".repeat(40), role: "improve", summary: "add x" }]);
  for (const query of ["", "grep=", "grep=%20%20"]) {
    const { captured } = await match(root, query);
    assert.equal(captured.status, 400, query);
  }
});

test("GET /api/reviews-match indexes address the same entries statusPayload(root).postReviews carries", async () => {
  const root = makeRepo();
  seed(root, [
    { commit: "a".repeat(40), role: "improve", summary: "one", body: "match me" },
    { commit: "b".repeat(40), role: "clean", summary: "two" },
    { commit: "c".repeat(40), role: "docs", summary: "three", body: "match me too" },
  ]);
  const { data } = await match(root, "grep=match");
  const indexes = (data as { indexes: number[] }).indexes;
  const { statusPayload } = await import("../src/ui/status-payload.js");
  const payload = await statusPayload(root) as { postReviews: Array<{ commit: string }> };
  assert.deepEqual(indexes.map((i) => payload.postReviews[i]!.commit), ["a".repeat(40), "c".repeat(40)]);
});
