import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_PENDING_JS } from "../src/ui/gui/gui-client-pending.js";
import { GUI_CLIENT_JS } from "../src/ui/gui/gui-client.js";
import { postReviewState as serverPostReviewState } from "../src/review/post-merge-review-render.js";
import type { PostReview } from "../src/review/post-merge-review.js";
import { clientScope, noopStore } from "./helpers/gui-client-scope.js";

// The dashboard's Pending view (src/ui/gui/gui-client-pending.ts and its marked builder region
// in src/ui/gui/gui-client-pending-table.ts): the roster it paints from
// /api/diff's team document — each role's branch, state, commits ahead with their subjects,
// and uncommitted-file count — and its place in the assembled script. The drawer's full-patch
// half lives beside the drawer (test/gui-client-drawer.test.ts).

test("GUI_CLIENT_JS carries the pending module verbatim", () => {
  assert.ok(GUI_CLIENT_JS.includes(GUI_CLIENT_PENDING_JS), "the module's constant appears verbatim in the assembled script");
});

test("pendingTableHtml lists every role's branch, state, commits ahead with subjects, and dirty count", () => {
  const { pendingTableHtml } = clientScope<{ pendingTableHtml(team: unknown): string }>(
    ["format", "labels", "pending-table"],
    ["pendingTableHtml"],
  );
  const team = {
    mainBranch: "main",
    roles: [
      { role: "feature", branch: "tumwater/feature", state: "ready", ahead: 2, commits: [
        { sha: "abc12345", subject: "add the thing" },
        { sha: "def67890", subject: "fix the thing" },
      ], dirtyFiles: ["notes.txt"] },
      { role: "qa", branch: "tumwater/qa", state: "ready", ahead: 0, commits: [], dirtyFiles: [] },
      { role: "clean", branch: "tumwater/clean", state: "absent", ahead: 0, commits: [], dirtyFiles: [] },
    ],
  };
  const html = pendingTableHtml(team);
  // Every role is listed and every row opens that role's drawer.
  for (const role of ["feature", "qa", "clean"]) {
    assert.match(html, new RegExp(`data-open='${role}'`), `${role} row opens its drawer`);
  }
  assert.match(html, /tumwater\/feature/);
  assert.match(html, /2 commits/);
  assert.match(html, /abc12345 add the thing/);
  assert.match(html, /def67890 fix the thing/);
  assert.match(html, /title='notes\.txt'[^>]*>1 file</);
  // An idle role reads as such with no work line; an absent worktree degrades.
  assert.match(html, /no unmerged work/);
  assert.match(html, /no worktree/);
  assert.doesNotMatch(html, /undefined|NaN/);
});

test("pendingTableHtml degrades empty, all-no-base, and absent documents without throwing", () => {
  const { pendingTableHtml } = clientScope<{ pendingTableHtml(team: unknown): string }>(
    ["format", "labels", "pending-table"],
    ["pendingTableHtml"],
  );
  assert.match(pendingTableHtml(null), /No roles yet/);
  assert.match(pendingTableHtml({ mainBranch: "main", roles: [] }), /No roles yet/);
  const noBase = pendingTableHtml({ mainBranch: "ghost", roles: [{ role: "feature", branch: "tumwater/feature", state: "no-base", ahead: 0, commits: [], dirtyFiles: [] }] });
  assert.match(noBase, /Main branch ghost does not exist/);
  // A role with no dirtyFiles/commits arrays (a malformed payload) still renders.
  const sparse = pendingTableHtml({ mainBranch: "main", roles: [{ role: "qa", branch: "tumwater/qa", state: "ready", ahead: 0 }] });
  assert.match(sparse, /no unmerged work/);
  assert.doesNotMatch(sparse, /undefined/);
});

test("pendingTableHtml escapes role, branch, and subject text", () => {
  const { pendingTableHtml } = clientScope<{ pendingTableHtml(team: unknown): string }>(
    ["format", "labels", "pending-table"],
    ["pendingTableHtml"],
  );
  const html = pendingTableHtml({
    mainBranch: "main",
    roles: [{ role: "r<script>", branch: "b&c", state: "ready", ahead: 1, commits: [{ sha: "a1", subject: "<img>" }], dirtyFiles: ["x<y"] }],
  });
  assert.doesNotMatch(html, /<script>|<img>/);
  assert.match(html, /r&lt;script&gt;/);
  assert.match(html, /b&amp;c/);
  assert.match(html, /&lt;img&gt;/);
  assert.match(html, /x&lt;y/);
});

// The Merge queue card (pendingQueueHtml): the queued merges the status payload already
// carries, painted in execution order — from a pure function of the payload and a fixed
// `now` so the ages are pinned.
test("pendingQueueHtml lists each queued merge in order with position, role, run, short sha, age, and summary", () => {
  const { pendingQueueHtml } = clientScope<{ pendingQueueHtml(mergeQueue: unknown, now: number): string }>(
    ["format", "labels", "pending-table"],
    ["pendingQueueHtml"],
  );
  const now = 1_000_000_000_000;
  const html = pendingQueueHtml({ depth: 2, entries: [
    { role: "feature", sha: "abcdef1234567890", run: 42, summary: "add the thing", enqueuedAt: now - 180_000 },
    { role: "bugfix", sha: "0123456789abcdef", run: 7, summary: "fix the thing", enqueuedAt: now - 5_000 },
  ] }, now);
  assert.match(html, /1\. feature run #42 · abcdef12 · 3m ago · add the thing/);
  assert.match(html, /2\. bugfix run #7 · 01234567 · 5s ago · fix the thing/);
  assert.ok(html.indexOf("1. feature") < html.indexOf("2. bugfix"), "array order is the row order");
});

test("pendingQueueHtml adds a merge label per row, escaped, and ignores absent labels", () => {
  const { pendingQueueHtml } = clientScope<{ pendingQueueHtml(mergeQueue: unknown, now: number, labels?: unknown): string }>(
    ["format", "labels", "pending-table"],
    ["pendingQueueHtml"],
  );
  const now = 1_000_000_000_000;
  const q = { depth: 2, entries: [
    { role: "feature", sha: "abcdef1234567890", run: 1, summary: "a", enqueuedAt: now },
    { role: "bugfix", sha: "0123456789abcdef", run: 2, summary: "b", enqueuedAt: now },
  ] };
  const html = pendingQueueHtml(q, now, ["landing 2m · reviewing", "<b>x</b>"]);
  assert.match(html, /0s ago · \[landing 2m · reviewing\] · a/);
  assert.match(html, /\[&lt;b&gt;x&lt;\/b&gt;\] · b/);
  assert.equal(pendingQueueHtml(q, now, "nope"), pendingQueueHtml(q, now));
  assert.doesNotMatch(pendingQueueHtml(q, now, ["", ""]), /\[/);
});

test("pendingQueueHtml names a re-submitted change's revision round and prior objections", () => {
  const { pendingQueueHtml } = clientScope<{ pendingQueueHtml(mergeQueue: unknown, now: number): string }>(
    ["format", "labels", "pending-table"],
    ["pendingQueueHtml"],
  );
  const now = 1_000_000_000_000;
  const q = { depth: 2, entries: [
    { role: "feature", sha: "abcdef1234567890", run: 42, summary: "add the thing", enqueuedAt: now - 180_000 },
    { role: "bugfix", sha: "0123456789abcdef", run: 7, summary: "revise the thing", enqueuedAt: now - 5_000, revisionRound: 1, priorObjections: 2 },
  ] };
  const html = pendingQueueHtml(q, now);
  assert.match(html, /1\. feature run #42 · abcdef12 · 3m ago · add the thing/, "a fresh entry's line is unchanged");
  assert.match(html, /2\. bugfix run #7 · 01234567 · 5s ago · revision 1 · 2 prior objections · revise the thing/);
  // A malformed revisionRound or priorObjections renders no note and no undefined/NaN.
  const bad = pendingQueueHtml({ depth: 1, entries: [
    { role: "qa", sha: "abcdef12", run: 1, summary: "s", enqueuedAt: now, revisionRound: "2", priorObjections: NaN },
  ] }, now);
  assert.doesNotMatch(bad, /revision|undefined|NaN/);
});

test("pendingQueueHtml names a re-queued entry's retry and its deferral", () => {
  const { pendingQueueHtml } = clientScope<{ pendingQueueHtml(mergeQueue: unknown, now: number): string }>(
    ["format", "labels", "pending-table"],
    ["pendingQueueHtml"],
  );
  const now = 1_000_000_000_000;
  const q = { depth: 2, entries: [
    { role: "feature", sha: "abcdef1234567890", run: 42, summary: "add the thing", enqueuedAt: now - 180_000 },
    { role: "bugfix", sha: "0123456789abcdef", run: 7, summary: "re-queue the thing", enqueuedAt: now - 5_000, retry: "review_error", notBefore: now + 42_000 },
  ] };
  const html = pendingQueueHtml(q, now);
  assert.match(html, /1\. feature run #42 · abcdef12 · 3m ago · add the thing/, "a fresh entry's line is unchanged");
  assert.match(html, /2\. bugfix run #7 · 01234567 · 5s ago · re-queued after review_error · eligible in 42s · re-queue the thing/);
  assert.doesNotMatch(html, /undefined|NaN/);
  // A bounce count renders after the result for a repeat re-queue, and a first re-queue and a
  // non-number carry no × (a `retryCount` of 0 or 1 is not a bounce).
  const bounced = pendingQueueHtml({ depth: 1, entries: [
    { role: "qa", sha: "deadbeef", run: 3, summary: "stuck retrying", enqueuedAt: now - 2_000, retry: "merge_blocked", retryCount: 3 },
  ] }, now);
  assert.match(bounced, /re-queued after merge_blocked · ×3 · stuck retrying/);
  assert.doesNotMatch(pendingQueueHtml({ depth: 1, entries: [
    { role: "qa", sha: "abcdef12", run: 1, summary: "s", enqueuedAt: now, retry: "merge_blocked", retryCount: 1 },
  ] }, now), /×/);
  assert.doesNotMatch(pendingQueueHtml({ depth: 1, entries: [
    { role: "qa", sha: "abcdef12", run: 1, summary: "s", enqueuedAt: now, retry: "merge_blocked", retryCount: NaN },
  ] }, now), /×|NaN/);
  // A row without retry/notBefore renders neither clause and no undefined/NaN.
  const plain = pendingQueueHtml({ depth: 1, entries: [
    { role: "qa", sha: "abcdef12", run: 1, summary: "s", enqueuedAt: now },
  ] }, now);
  assert.doesNotMatch(plain, /re-queued|eligible|undefined|NaN/);
});

test("pendingQueueHtml marks a high-friction entry and leaves the rest alone", () => {
  const { pendingQueueHtml } = clientScope<{ pendingQueueHtml(mergeQueue: unknown, now: number): string }>(
    ["format", "labels", "pending-table"],
    ["pendingQueueHtml"],
  );
  const now = 1_000_000_000_000;
  const q = { depth: 2, entries: [
    { role: "feature", sha: "abcdef1234567890", run: 42, summary: "churn the thing", enqueuedAt: now - 180_000, highFriction: true },
    { role: "bugfix", sha: "0123456789abcdef", run: 7, summary: "add the thing", enqueuedAt: now - 5_000 },
  ] };
  const html = pendingQueueHtml(q, now);
  assert.match(html, /1\. feature run #42 · abcdef12 · 3m ago · high friction · churn the thing/, "the high-friction entry carries the marker");
  assert.doesNotMatch(html, /2\. bugfix[^<]*high friction/);
  // A non-boolean flag does not fabricate the marker.
  assert.doesNotMatch(pendingQueueHtml({ depth: 1, entries: [
    { role: "qa", sha: "abcdef12", run: 1, summary: "s", enqueuedAt: now, highFriction: "yes" },
  ] }, now), /high friction/);
});

test("pendingQueueHtml states an empty, unreadable-only, or malformed queue without undefined or NaN", () => {
  const { pendingQueueHtml } = clientScope<{ pendingQueueHtml(mergeQueue: unknown, now: number): string }>(
    ["format", "labels", "pending-table"],
    ["pendingQueueHtml"],
  );
  const now = 1_000_000_000_000;
  assert.match(pendingQueueHtml({ depth: 0 }, now), /Merge queue empty/);
  assert.match(pendingQueueHtml(null, now), /Merge queue empty/);
  // A depth with no readable list is the unreadable-file count, stated without inventing rows.
  assert.match(pendingQueueHtml({ depth: 2 }, now), /merge queue: 2 waiting/);
  // An entries field that is not an array, and an entry missing its sha/enqueuedAt, degrades.
  assert.doesNotMatch(pendingQueueHtml({ depth: 1, entries: "nope" }, now), /undefined|NaN/);
  const malformed = pendingQueueHtml({ depth: 1, entries: [
    { role: "qa", run: undefined, summary: undefined, sha: undefined, enqueuedAt: undefined },
  ] }, now);
  assert.match(malformed, /qa/);
  assert.doesNotMatch(malformed, /undefined|NaN/);
});

test("pendingQueueHtml escapes role and summary markup", () => {
  const { pendingQueueHtml } = clientScope<{ pendingQueueHtml(mergeQueue: unknown, now: number): string }>(
    ["format", "labels", "pending-table"],
    ["pendingQueueHtml"],
  );
  const now = 1_000_000_000_000;
  const html = pendingQueueHtml({ depth: 1, entries: [
    { role: "r<script>", sha: "abcdef12", run: 1, summary: "<img>", enqueuedAt: now - 1_000 },
  ] }, now);
  assert.doesNotMatch(html, /<script>|<img>/);
  assert.match(html, /r&lt;script&gt;/);
  assert.match(html, /&lt;img&gt;/);
  assert.match(html, /value='r&lt;script&gt;'/, "a role id carrying markup is escaped in the picker option");
});

test("pendingQueueHtml keeps the chosen role's merges under their whole-queue positions", () => {
  const { pendingQueueHtml } = clientScope<{ pendingQueueHtml(mergeQueue: unknown, now: number, labels?: unknown, role?: string): string }>(
    ["format", "labels", "pending-table"],
    ["pendingQueueHtml"],
  );
  const now = 1_000_000_000_000;
  const q = { depth: 3, entries: [
    { role: "feature-2", sha: "aaaaaaaaaaaaaaaa", run: 1, summary: "a", enqueuedAt: now },
    { role: "clean", sha: "bbbbbbbbbbbbbbbb", run: 2, summary: "b", enqueuedAt: now },
    { role: "feature", sha: "cccccccccccccccc", run: 3, summary: "c", enqueuedAt: now },
  ] };
  const html = pendingQueueHtml(q, now, [], "clean");
  assert.match(html, /2\. clean run #2 · bbbbbbbb · 0s ago · b/);
  assert.doesNotMatch(html, /1\. |3\. |1\.feature|3\.feature/);
  assert.equal((html.match(/2\. clean run #2/g) || []).length, 1, "only the clean line renders");
  const m = /id='pendingqueuerole'>([\s\S]*?)<\/select>/.exec(html);
  assert.ok(m, "head holds the role picker");
  const opts = m ? m[1] ?? "" : "";
  assert.match(opts, /option value=''>All roles<\/option>/);
  assert.match(opts, /value='clean' selected>[^<]*<\/option>/);
  assert.match(opts, /value='feature'/);
  assert.match(opts, /value='feature-2'/);
  assert.ok(opts.indexOf("value='clean'") < opts.indexOf("value='feature'"), "role options are sorted");
});

test("pendingQueueHtml shows the whole queue for All roles and ignores an absent role", () => {
  const { pendingQueueHtml } = clientScope<{ pendingQueueHtml(mergeQueue: unknown, now: number, labels?: unknown, role?: string): string }>(
    ["format", "labels", "pending-table"],
    ["pendingQueueHtml"],
  );
  const now = 1_000_000_000_000;
  const q = { depth: 3, entries: [
    { role: "feature-2", sha: "aaaaaaaaaaaaaaaa", run: 1, summary: "a", enqueuedAt: now },
    { role: "clean", sha: "bbbbbbbbbbbbbbbb", run: 2, summary: "b", enqueuedAt: now },
    { role: "feature", sha: "cccccccccccccccc", run: 3, summary: "c", enqueuedAt: now },
  ] };
  const all = pendingQueueHtml(q, now, [], "");
  assert.match(all, /1\. feature #2 run #1/);
  assert.match(all, /2\. clean run #2/);
  assert.match(all, /3\. feature run #3/);
  const m = /id='pendingqueuerole'>([\s\S]*?)<\/select>/.exec(all);
  assert.ok(m, "head holds the role picker");
  const opts = m ? m[1] ?? "" : "";
  assert.match(opts, /option value=''>All roles<\/option>/);
  assert.doesNotMatch(opts, /selected/);
  assert.equal(pendingQueueHtml(q, now), all, "the three-argument call equals the All-roles call");
  assert.equal(pendingQueueHtml(q, now, [], "qa"), all, "a role with no waiting merge shows the whole queue");
});

test("pendingQueueHtml renders no role picker without roles", () => {
  const { pendingQueueHtml } = clientScope<{ pendingQueueHtml(mergeQueue: unknown, now: number, labels?: unknown, role?: string): string }>(
    ["format", "labels", "pending-table"],
    ["pendingQueueHtml"],
  );
  const now = 1_000_000_000_000;
  assert.doesNotMatch(pendingQueueHtml({ depth: 0 }, now), /pendingqueuerole|undefined|NaN/);
  assert.match(pendingQueueHtml({ depth: 0 }, now), /Merge queue empty/);
  assert.doesNotMatch(pendingQueueHtml({ depth: 2 }, now), /pendingqueuerole|undefined|NaN/);
  assert.doesNotMatch(pendingQueueHtml({ depth: 1, entries: "nope" }, now), /pendingqueuerole|undefined|NaN/);
});

test("drawerQueueHtml lists only the role's queued merges under their whole-queue positions and labels", () => {
  const { drawerQueueHtml } = clientScope<{ drawerQueueHtml(q: unknown, role: string, now: number, labels?: unknown): string }>(
    ["format", "labels", "pending-table"],
    ["drawerQueueHtml"],
  );
  const now = 1_000_000_000_000;
  const e = (role: string, summary = "s") => ({ role, sha: "abcdef1234567890", run: 3, summary, enqueuedAt: now });
  const q = { depth: 3, entries: [e("feature-2"), e("bugfix"), e("feature-2")] };
  const html = drawerQueueHtml(q, "feature-2", now, ["", "", "merging 1m"]);
  assert.match(html, /1\. feature #2 run #/);
  assert.match(html, /3\. feature #2 run #/);
  assert.doesNotMatch(html, /bugfix/);
  assert.doesNotMatch(html, /2\. /);
  assert.match(html, /3\. [^\n]*\[merging 1m\]/);
  assert.ok(html.includes("2 of 3 waiting"));
  assert.equal(drawerQueueHtml(q, "clean", now, []), "");
  assert.equal(drawerQueueHtml({ depth: 0 }, "feature-2", now), "");
  assert.equal(drawerQueueHtml(null, "feature-2", now), "");
  assert.equal(drawerQueueHtml({ entries: "nope" }, "feature-2", now), "");
  assert.match(drawerQueueHtml({ depth: 1, entries: [e("clean", "<b>x</b>")] }, "clean", now), /&lt;b&gt;x&lt;\/b&gt;/);
});

test("pendingOverlapsHtml's Role picker keeps only the files the chosen role holds, under their unfiltered indexes", () => {
  const { pendingOverlapsHtml, pendingOverlapHolders } = clientScope<{
    pendingOverlapsHtml(view: unknown, open?: unknown, role?: string): string;
    pendingOverlapHolders(view: unknown): string[];
  }>(["format", "labels", "pending-table"], ["pendingOverlapsHtml", "pendingOverlapHolders"]);
  const view = { mainBranch: "main", state: "ready", overlaps: [
    { path: "src/a.ts", roles: ["feature", "qa"] },
    { path: "src/b.ts", roles: ["feature-2", "qa"] },
    { path: "src/c.ts", roles: ["feature", "feature-2"] },
  ] };
  assert.deepEqual(pendingOverlapHolders(view), ["feature", "feature-2", "qa"]);
  assert.deepEqual(pendingOverlapHolders(null), []);
  assert.deepEqual(pendingOverlapHolders({ overlaps: "x" }), []);
  const all = pendingOverlapsHtml(view);
  assert.match(all, /id='pendingoverlaprole'/);
  assert.match(all, /<option value=''>All roles<\/option>/);
  assert.match(all, /<option value='feature-2'>feature #2<\/option>/);
  assert.match(all, /<option value='qa'>qa<\/option>/);
  assert.doesNotMatch(all, / selected/);
  for (const i of [0, 1, 2]) assert.ok(all.includes("data-overlap='" + i + "'"));
  const one = pendingOverlapsHtml(view, null, "feature-2");
  assert.ok(one.includes("data-overlap='1'") && one.includes("data-overlap='2'"));
  assert.ok(!one.includes("data-overlap='0'") && !one.includes("src/a.ts"));
  assert.match(one, /<option value='feature-2' selected>/);
  assert.ok(one.includes("src/b.ts: feature #2, qa"));
  const ghost = pendingOverlapsHtml(view, null, "ghost");
  for (const i of [0, 1, 2]) assert.ok(ghost.includes("data-overlap='" + i + "'"));
  for (const v of [{ overlaps: [] }, { state: "no-base", mainBranch: "main" }, null, { overlaps: "x" }]) {
    assert.doesNotMatch(pendingOverlapsHtml(v), /pendingoverlaprole/);
  }
});

test("pendingOverlapsHtml makes each path a toggle and expands only the open one", () => {
  const { pendingOverlapsHtml } = clientScope<{ pendingOverlapsHtml(view: unknown, open?: unknown): string }>(
    ["format", "labels", "pending-table"],
    ["pendingOverlapsHtml"],
    { drawerChangeHtml: () => "<p>patch</p>" },
  );
  const view = { mainBranch: "main", state: "ready", overlaps: [
    { path: "src/a.ts", roles: ["feature"] },
    { path: "src/b.ts", roles: ["qa"] },
  ] };
  const closed = pendingOverlapsHtml(view);
  assert.match(closed, /data-overlap='0'/);
  assert.match(closed, /data-overlap='1'/);
  assert.doesNotMatch(closed, /overlap-detail/);
  const html = pendingOverlapsHtml(view, { path: "src/a.ts", rows: [{ role: "feature", state: "loading" }] });
  assert.equal(html.split("overlap-detail").length, 2);
  const at = html.indexOf("overlap-detail");
  assert.ok(html.indexOf("src/a.ts: feature") < at && at < html.indexOf("src/b.ts: qa"));
  assert.match(html.slice(at, html.indexOf("src/b.ts: qa")), /Loading…/);
});

test("pendingOverlapsHtml lists each shared path with its roles, and states no-base, empty, and malformed documents", () => {
  const { pendingOverlapsHtml } = clientScope<{ pendingOverlapsHtml(view: unknown): string }>(
    ["format", "labels", "pending-table"],
    ["pendingOverlapsHtml"],
  );
  const html = pendingOverlapsHtml({ mainBranch: "main", state: "ready", overlaps: [
    { path: "src/a.ts", roles: ["feature", "feature-2"] },
    { path: "<b>.md", roles: ["qa"] },
  ] });
  assert.match(html, /Overlapping files/);
  assert.match(html, /src\/a\.ts: feature, feature #2/);
  assert.match(html, /&lt;b&gt;\.md/);
  assert.ok(!html.includes("<b>"), "paths are escaped");
  assert.match(pendingOverlapsHtml({ mainBranch: "trunk", state: "no-base", overlaps: [] }), /Main branch trunk does not exist/);
  for (const view of [{ mainBranch: "main", state: "ready", overlaps: [] }, null, undefined, { overlaps: "x" }]) {
    const out = pendingOverlapsHtml(view);
    assert.match(out, /No file is touched by two pending changes/);
    assert.doesNotMatch(out, /undefined|NaN/);
  }
  const bad = pendingOverlapsHtml({ state: "ready", overlaps: [{ roles: null }] });
  assert.match(bad, /\?:/);
  assert.doesNotMatch(bad, /undefined|null/);
});

test("pendingOverlapsHtml's Folder picker keeps only the files at or under the chosen directory", () => {
  const { pendingOverlapsHtml, pendingOverlapDirs } = clientScope<{
    pendingOverlapsHtml(view: unknown, open?: unknown, role?: string, dir?: string): string;
    pendingOverlapDirs(view: unknown): string[];
  }>(["format", "labels", "pending-table"], ["pendingOverlapsHtml", "pendingOverlapDirs"]);
  const view = { mainBranch: "main", state: "ready", overlaps: [
    { path: "src/cli/a.ts", roles: ["feature", "qa"] },
    { path: "src/gui/b.ts", roles: ["feature-2", "qa"] },
    { path: "README.md", roles: ["feature", "qa"] },
    { path: "test/new/", roles: ["feature", "qa"] },
  ] };
  assert.deepEqual(pendingOverlapDirs(view), ["src", "src/cli", "src/gui", "test", "test/new"]);
  assert.deepEqual(pendingOverlapDirs(null), []);
  assert.deepEqual(pendingOverlapDirs({ overlaps: "x" }), []);
  const all = pendingOverlapsHtml(view);
  assert.match(all, /id='pendingoverlapdir'/);
  assert.match(all, /<option value=''>All folders<\/option>/);
  assert.match(all, /<option value='src\/cli'>src\/cli\/<\/option>/);
  assert.doesNotMatch(all, / selected/);
  const src = pendingOverlapsHtml(view, null, "", "src");
  assert.ok(src.includes("data-overlap='0'") && src.includes("data-overlap='1'"));
  assert.ok(!src.includes("README.md") && !src.includes("test/new/</button>") && !src.includes("data-overlap='3'"));
  assert.match(src, /<option value='src' selected>/);
  const fresh = pendingOverlapsHtml(view, null, "", "test/new");
  assert.ok(fresh.includes("data-overlap='3'") && !fresh.includes("data-overlap='0'"));
  const none = pendingOverlapsHtml(view, null, "feature-2", "src/cli");
  assert.ok(!none.includes("data-overlap"));
  assert.match(none, /No overlapping file matches the filters/);
  assert.match(none, /pendingoverlaprole/);
  assert.match(none, /pendingoverlapdir/);
  const ghost = pendingOverlapsHtml(view, null, "", "lib");
  for (const i of [0, 1, 2, 3]) assert.ok(ghost.includes("data-overlap='" + i + "'"));
  const root = pendingOverlapsHtml({ state: "ready", overlaps: [{ path: "README.md", roles: ["qa"] }] });
  assert.match(root, /pendingoverlaprole/);
  assert.doesNotMatch(root, /pendingoverlapdir/);
  for (const v of [{ overlaps: [] }, { state: "no-base", mainBranch: "main" }, null, { overlaps: "x" }]) {
    assert.doesNotMatch(pendingOverlapsHtml(v), /pendingoverlapdir/);
  }
});

test("neither the Merge queue card nor the drawer carries a cancel or move-top button", () => {
  const { pendingQueueHtml, drawerQueueHtml } = clientScope<{
    pendingQueueHtml(mergeQueue: unknown, now: number, labels?: unknown, role?: string): string;
    drawerQueueHtml(q: unknown, role: string, now: number, labels?: unknown): string;
  }>(["format", "labels", "pending-table"], ["pendingQueueHtml", "drawerQueueHtml"]);
  const now = 1_000_000_000_000;
  const q = { depth: 2, entries: [
    { role: "feature", sha: "abcdef1234567890", run: 1, summary: "a", enqueuedAt: now },
    { role: "bugfix", sha: "0123456789abcdef", run: 2, summary: "b", enqueuedAt: now },
  ] };
  const card = pendingQueueHtml(q, now);
  assert.doesNotMatch(card, /data-cancel|data-top|Cancel|Move to top|Confirm/, "the card renders rows with no cancel/top controls");
  const drawer = drawerQueueHtml(q, "feature", now);
  assert.doesNotMatch(drawer, /data-cancel|data-top|Cancel|Move to top|Confirm/);
  // A malformed entry (no sha) renders no button and no undefined.
  const bad = pendingQueueHtml({ depth: 1, entries: [{ role: "qa", run: 1, summary: "s", enqueuedAt: now }] }, now);
  assert.doesNotMatch(bad, /data-cancel|data-top|undefined|NaN/);
  assert.match(bad, /qa/);
});

test("postReviewsHtml is empty until a commit waits and names each entry otherwise", () => {
  const { postReviewsHtml } = clientScope<{ postReviewsHtml(entries: unknown, armed?: string): string }>(
    ["format", "labels", "pending-table"],
    ["postReviewsHtml"],
  );
  assert.match(postReviewsHtml([]), /No merged commit is waiting/);
  assert.match(postReviewsHtml(null), /No merged commit is waiting/);
  const html = postReviewsHtml([
    { role: "feature", commit: "abcdef1234567890", summary: "add the thing" },
    { role: "bugfix", commit: "0123456789abcdef", summary: "fix the thing", failures: 2, lastFailure: "boom" },
    { role: "clean", commit: "fedcba9876543210", summary: "tidy", rejected: ["<revert>", "slow"] },
    { role: "docs", commit: "1111111111111111", summary: "doc the no-verdict", failures: 2 },
  ]);
  assert.match(html, /post-merge reviews \(4\)/);
  assert.match(html, /feature abcdef12 · add the thing/);
  assert.match(html, /bugfix 01234567 · fix the thing · <span class='mono'>\[2 failed review runs — last: boom\]<\/span>/);
  assert.match(html, /docs 11111111 · doc the no-verdict · <span class='mono'>\[2 failed review runs\]<\/span>/);
  assert.match(html, /clean fedcba98 · tidy · <span class='mono'>\[rejected — &lt;revert&gt;; slow\]<\/span>/);
  // Every pending entry carries a two-click Accept naming its full commit — a rejected entry
  // waits on nothing now, so it is acceptable like any pending one; only a settled fixed entry
  // renders none.
  assert.match(html, /data-accept='abcdef1234567890'>Accept</);
  assert.match(html, /data-accept='0123456789abcdef'>Accept</);
  assert.match(html, /data-accept='fedcba9876543210'>Accept/);
  assert.doesNotMatch(html, /undefined|NaN/);
});

test("the Post-merge reviews card head carries Requeue dropped and its date in both empty and non-empty branches", () => {
  const { postReviewsHtml } = clientScope<{ postReviewsHtml(entries: unknown, a?: string, r?: string, s?: string, now?: number, open?: unknown, since?: string): string }>(
    ["format", "labels", "pending-table"],
    ["postReviewsHtml"],
  );
  for (const entries of [[], [{ role: "feature", commit: "abcdef1234567890", summary: "add the thing" }]]) {
    const html = postReviewsHtml(entries, "", "", "", 0, null, "2026-03-03");
    assert.match(html, /<button type='button' class='btn btn-sm' data-requeue>Requeue dropped<\/button>/);
    assert.match(html, /<input type='date' class='field' id='pendingrequeuesince' value='2026-03-03'>/);
  }
  const escaped = postReviewsHtml([], "", "", "", 0, null, "2026-03-03'><x>");
  assert.doesNotMatch(escaped, /<x>/);
});

test("requeueDefaultDay is the local calendar day 7 days before the given instant", () => {
  const { requeueDefaultDay } = clientScope<{ requeueDefaultDay(now: number): string }>(["pending-table"], ["requeueDefaultDay"]);
  // Local-time construction, so the expectation holds in any zone: March 10 less 7 days is March 3.
  assert.equal(requeueDefaultDay(new Date(2026, 2, 10, 12).getTime()), "2026-03-03");
  // A month boundary: March 4 less 7 days is February 25 (2026 is not a leap year).
  assert.equal(requeueDefaultDay(new Date(2026, 2, 4, 9).getTime()), "2026-02-25");
});

test("a settled fixed review entry renders its state and no Accept button", () => {
  const { postReviewsHtml, postReviewState } = clientScope<{
    postReviewsHtml(entries: unknown, armed?: string): string;
    postReviewState(e: unknown): string;
  }>(["format", "labels", "pending-table"], ["postReviewsHtml", "postReviewState"]);
  const fixed = { role: "feature", commit: "abcdef1234567890", summary: "fixed item", fixed: "deadbeef12345678" };
  assert.equal(postReviewState(fixed), "fixed");
  const html = postReviewsHtml([fixed]);
  assert.match(html, /feature abcdef12 · fixed item · <span class='mono'>\[fixed — the repair deadbeef already merged on main\]<\/span>/);
  assert.doesNotMatch(html, /data-accept='abcdef1234567890'/, "a settled fixed entry renders no Accept button");
});

test("the Post-merge reviews card shows each entry's waiting age", () => {
  const { postReviewsHtml } = clientScope<{ postReviewsHtml(entries: unknown, armed?: string, role?: string, state?: string, now?: number): string }>(
    ["format", "labels", "pending-table"],
    ["postReviewsHtml"],
  );
  const now = 1_000_000_000_000;
  const html = postReviewsHtml(
    [
      { role: "feature", commit: "abcdef1234567890", summary: "add the thing", enqueuedAt: now - 3_600_000 },
      { role: "clean", commit: "fedcba9876543210", summary: "tidy" },
    ],
    "",
    "",
    "",
    now,
  );
  // 3 600 000 ms before now reads 1h ago between the short sha and the summary; the entry with
  // no enqueuedAt renders the pre-change line.
  assert.match(html, /feature abcdef12 · 1h ago · add the thing/);
  assert.match(html, /clean fedcba98 · tidy/);
  assert.doesNotMatch(html, /undefined|NaN/);
});

test("the Post-merge reviews card names a live provider-failure backoff", () => {
  const { postReviewsHtml } = clientScope<{ postReviewsHtml(entries: unknown, armed?: string, role?: string, state?: string, now?: number): string }>(
    ["format", "labels", "pending-table"],
    ["postReviewsHtml"],
  );
  const now = 1_000_000_000_000;
  const html = postReviewsHtml(
    [{ role: "feature", commit: "abcdef1234567890", summary: "x", notBeforeMs: now + 42_000 }],
    "",
    "",
    "",
    now,
  );
  assert.match(html, /\[provider failure — retrying in 42s\]/);
  // A passed deadline and a bare entry render no backoff text at all.
  const passed = postReviewsHtml(
    [{ role: "feature", commit: "abcdef1234567890", summary: "x", notBeforeMs: now - 1 }],
    "",
    "",
    "",
    now,
  );
  assert.doesNotMatch(passed, /provider failure/);
  const bare = postReviewsHtml(
    [{ role: "feature", commit: "abcdef1234567890", summary: "x" }],
    "",
    "",
    "",
    now,
  );
  assert.doesNotMatch(bare, /provider failure/);
  // The bracket rides after the status label when an entry carries both.
  const both = postReviewsHtml(
    [{ role: "feature", commit: "abcdef1234567890", summary: "x", failures: 2, notBeforeMs: now + 42_000 }],
    "",
    "",
    "",
    now,
  );
  assert.match(both, /<span class='mono'>\[2 failed review runs\]\<\/span> · <span class='mono'>\[provider failure — retrying in 42s\]\<\/span>/);
  assert.doesNotMatch(both, /undefined|NaN/);
});

test("the Post-merge reviews card names a withheld fix's kept finding", () => {
  const { postReviewsHtml } = clientScope<{ postReviewsHtml(entries: unknown, armed?: string, role?: string, state?: string, now?: number): string }>(
    ["format", "labels", "pending-table"],
    ["postReviewsHtml"],
  );
  const now = 1_000_000_000_000;
  const failing = postReviewsHtml(
    [{ role: "feature", commit: "abcdef1234567890", summary: "x", failures: 1, finding: ["breaks the contract"] }],
    "",
    "",
    "",
    now,
  );
  // esc() turns the apostrophe into &#39;, so the pinned bytes are the escaped ones the browser
  // receives; the bracket sits after the status span.
  assert.match(
    failing,
    /<span class='mono'>\[1 failed review run\]\<\/span> · <span class='mono'>\[reviewer&#39;s finding — breaks the contract\]\<\/span>/,
  );
  // Two findings: the first squashed to 60 with a count of the rest.
  const two = postReviewsHtml(
    [{ role: "feature", commit: "abcdef1234567890", summary: "x", failures: 2, finding: ["y".repeat(70), "z"] }],
    "",
    "",
    "",
    now,
  );
  assert.ok(two.includes(`[reviewer&#39;s finding — ${"y".repeat(59)}… (+1 more)]`), two);
  // A rejected row and a fixed row carrying a finding name no finding bracket — the first already
  // prints those reasons, the second's objection was answered by the repair that merged.
  const rejected = postReviewsHtml(
    [{ role: "feature", commit: "abcdef1234567890", summary: "x", rejected: ["no tests"], finding: ["no tests"] }],
    "",
    "",
    "",
    now,
  );
  assert.ok(!rejected.includes("finding"), rejected);
  const fixed = postReviewsHtml(
    [{ role: "feature", commit: "abcdef1234567890", summary: "x", fixed: "f".repeat(40), finding: ["stale"] }],
    "",
    "",
    "",
    now,
  );
  assert.ok(!fixed.includes("finding"), fixed);
  // A waiting entry with a finding, a failing row whose only finding is blank, and an empty
  // finding list name none either, and no row renders undefined.
  const blank = postReviewsHtml(
    [{ role: "feature", commit: "abcdef1234567890", summary: "x", failures: 1, finding: ["   "] }],
    "",
    "",
    "",
    now,
  );
  assert.ok(!blank.includes("finding"), blank);
  const waiting = postReviewsHtml(
    [{ role: "feature", commit: "abcdef1234567890", summary: "x", finding: ["kept"] }],
    "",
    "",
    "",
    now,
  );
  assert.ok(!waiting.includes("finding"), waiting);
  for (const html of [failing, two, rejected, fixed, blank, waiting]) assert.doesNotMatch(html, /undefined|NaN/);
});

test("postReviewsHtml arms the clicked commit's Accept as Confirm accept", () => {
  const { postReviewsHtml } = clientScope<{ postReviewsHtml(entries: unknown, armed?: string): string }>(
    ["format", "labels", "pending-table"],
    ["postReviewsHtml"],
  );
  const entries = [
    { role: "feature", commit: "abcdef1234567890", summary: "add the thing" },
    { role: "bugfix", commit: "0123456789abcdef", summary: "fix the thing" },
  ];
  const armed = postReviewsHtml(entries, "0123456789abcdef");
  assert.match(armed, /data-accept='0123456789abcdef'>Confirm accept</);
  assert.match(armed, /data-accept='abcdef1234567890'>Accept</);
  assert.doesNotMatch(armed, /data-accept='abcdef1234567890'>Confirm accept/);
});

test("postReviewsHtml's Role picker keeps only the chosen role's entries and defaults to All roles", () => {
  const { postReviewsHtml } = clientScope<{ postReviewsHtml(entries: unknown, armed?: string, role?: string): string }>(
    ["format", "labels", "pending-table"],
    ["postReviewsHtml"],
  );
  const entries = [
    { role: "feature", commit: "abcdef1234567890", summary: "add the thing" },
    { role: "bugfix", commit: "0123456789abcdef", summary: "fix the thing", failures: 2 },
    { role: "clean", commit: "fedcba9876543210", summary: "tidy" },
  ];
  // A chosen role keeps only its row.
  const clean = postReviewsHtml(entries, "", "clean");
  assert.match(clean, /clean fedcba98 · tidy/);
  assert.doesNotMatch(clean, /feature abcdef12/);
  assert.doesNotMatch(clean, /bugfix 01234567/);
  // Queue-head shows kept of the whole-queue total under a role scope (the --role twin).
  assert.match(clean, /post-merge reviews \(1 of 3\):/);
  // The picker lists All roles first, each present role once in sorted order, and clean selected.
  const picker = /id='pendingreviewrole'><option value=''>All roles<\/option>(.*?)<\/select>/.exec(clean);
  assert.ok(picker, "picker with id pendingreviewrole present");
  const inner = picker[1] ?? "";
  const options = inner.match(/<option value='([^']+)'/g) || [];
  assert.deepEqual(options.map((o) => o.replace(/^<option value='|'$/g, "")), ["bugfix", "clean", "feature"]);
  assert.match(inner, /<option value='clean' selected>/);
  assert.match(inner, /<option value='bugfix'>/);
  assert.match(inner, /<option value='feature'>/);
  // Default/all is byte-identical whether the role arg is omitted or empty, and shows all rows.
  const all1 = postReviewsHtml(entries);
  const all2 = postReviewsHtml(entries, "", "");
  assert.equal(all1, all2);
  assert.match(all1, /feature abcdef12/);
  assert.match(all1, /bugfix 01234567/);
  assert.match(all1, /clean fedcba98/);
  assert.doesNotMatch(all1, / selected>/);
  assert.doesNotMatch(all1, /undefined|NaN/);
  // The unscoped head reports the whole-queue total.
  assert.match(all1, /post-merge reviews \(3\):/);
  // A role naming no entry falls back to every row.
  const absent = postReviewsHtml(entries, "", "nobody");
  assert.match(absent, /feature abcdef12/);
  assert.match(absent, /bugfix 01234567/);
  assert.match(absent, /clean fedcba98/);
  // An empty or malformed list renders no picker and no undefined/NaN.
  for (const malformed of [[], null, undefined]) {
    const out = postReviewsHtml(malformed, "", "clean");
    assert.match(out, /No merged commit is waiting/);
    assert.doesNotMatch(out, /pendingreviewrole/);
    assert.doesNotMatch(out, /undefined|NaN/);
  }
  // Each kept row keeps its data-accept commit.
  assert.match(clean, /data-accept='fedcba9876543210'>Accept/);
  assert.doesNotMatch(clean, /data-accept='abcdef1234567890'/);
  assert.doesNotMatch(clean, /data-accept='0123456789abcdef'/);
  // A rejected row under scope still renders its Accept button.
  const rejected = postReviewsHtml([
    { role: "feature", commit: "aaaaaaaaaaaaaaaa", summary: "bad", rejected: ["<r>"] },
  ], "", "feature");
  assert.match(rejected, /feature aaaaaaaa · bad/);
  assert.match(rejected, /data-accept='aaaaaaaaaaaaaaaa'>Accept/);
});

test("postReviewsHtml's State picker keeps only the chosen states and defaults to All states", () => {
  const { postReviewsHtml, postReviewState } = clientScope<{
    postReviewsHtml(entries: unknown, armed?: string, role?: string, state?: string): string;
    postReviewState(e: unknown): string;
  }>(["format", "labels", "pending-table"], ["postReviewsHtml", "postReviewState"]);
  const entries = [
    { role: "feature", commit: "aaaaaaaaaaaaaaaa", summary: "waiting a" },
    { role: "bugfix", commit: "bbbbbbbbbbbbbbbb", summary: "failing b", failures: 2 },
    { role: "clean", commit: "cccccccccccccccc", summary: "rejected c", rejected: ["nope"] },
  ];
  // A chosen state keeps only its rows.
  const rejectedOnly = postReviewsHtml(entries, "", "", "rejected");
  assert.match(rejectedOnly, /clean cccccccc · rejected c/);
  assert.doesNotMatch(rejectedOnly, /feature aaaaaaaa/);
  assert.doesNotMatch(rejectedOnly, /bugfix bbbbbbbb/);
  assert.match(rejectedOnly, /post-merge reviews \(1 of 3\):/);
  // The picker lists All states first, then waiting, failing, rejected in order, with
  // rejected selected.
  const picker = /id='pendingreviewstate'><option value=''>All states<\/option>(.*?)<\/select>/.exec(rejectedOnly);
  assert.ok(picker, "picker with id pendingreviewstate present");
  const inner = picker[1] ?? "";
  const options = inner.match(/<option value='([^']+)'/g) || [];
  assert.deepEqual(options.map((o) => o.replace(/^<option value='|'$/g, "")), ["waiting", "failing", "rejected"]);
  assert.match(inner, /<option value='rejected' selected>/);
  assert.match(inner, /<option value='waiting'>/);
  assert.match(inner, /<option value='failing'>/);
  // Default/all is byte-identical whether the state arg is omitted or empty, and shows all rows.
  const all1 = postReviewsHtml(entries);
  const all2 = postReviewsHtml(entries, "", "");
  assert.equal(all1, all2);
  assert.match(all1, /feature aaaaaaaa/);
  assert.match(all1, /bugfix bbbbbbbb/);
  assert.match(all1, /clean cccccccc/);
  assert.doesNotMatch(all1, / selected>/);
  assert.match(all1, /post-merge reviews \(3\):/);
  // A state naming no entry falls back to every row.
  const noFailing = entries.filter((e) => !(e && typeof e.failures === "number" && e.failures > 0));
  const absentOut = postReviewsHtml(noFailing, "", "", "failing");
  assert.match(absentOut, /feature aaaaaaaa/);
  assert.match(absentOut, /rejected c/);
  // The two pickers compose: a role and a state keep only the rows matching both.
  const composed = postReviewsHtml(entries, "", "clean", "rejected");
  assert.match(composed, /clean cccccccc · rejected c/);
  assert.doesNotMatch(composed, /feature aaaaaaaa/);
  assert.doesNotMatch(composed, /bugfix bbbbbbbb/);
  assert.match(composed, /post-merge reviews \(1 of 3\):/);
  // postReviewState names the label's own precedence and matches the server's predicate across
  // the same inputs, so the page and 'tumwater reviews --status' cannot drift.
  const pinCases: Array<[PostReview, string]> = [
    [{ commit: "c", role: "r", summary: "s", rejected: ["x"], failures: 2 }, "rejected"],
    [{ commit: "c", role: "r", summary: "s", failures: 1 }, "failing"],
    [{ commit: "c", role: "r", summary: "s" }, "waiting"],
    [{ commit: "c", role: "r", summary: "s", fixed: "f".repeat(40) }, "fixed"],
    // The reviewing case: the annotation the observers derive from the runners' state — the
    // twin and the server predicate rank it above failing/waiting and below the settled two.
    [{ commit: "c", role: "r", summary: "s", reviewingBy: { runner: "feature-2", startedAt: 1 } }, "reviewing"],
    [{ commit: "c", role: "r", summary: "s", reviewingBy: { runner: "feature-2", startedAt: 1 }, failures: 2 }, "reviewing"],
    [{ commit: "c", role: "r", summary: "s", reviewingBy: { runner: "feature-2", startedAt: 1 }, rejected: ["x"] }, "rejected"],
  ];
  for (const [e, s] of pinCases) {
    assert.equal(postReviewState(e), s);
    assert.equal(serverPostReviewState(e), s);
  }
  // A role and a state that are each present but disjoint leave nothing to show — the one
  // filtered-empty case — which renders its own message rather than a bare 0-of-N head.
  const disjoint = [
    { role: "feature", commit: "aaaaaaaaaaaaaaaa", summary: "waiting a" },
    { role: "clean", commit: "cccccccccccccccc", summary: "rejected c", rejected: ["nope"] },
  ];
  const noneOut = postReviewsHtml(disjoint, "", "feature", "rejected");
  assert.match(noneOut, /No post-merge review matches the filters/);
  assert.match(noneOut, /post-merge reviews \(0 of 2\):/);
  assert.doesNotMatch(noneOut, /feature aaaaaaaa/);
  assert.doesNotMatch(noneOut, /rejected c/);
  // An empty or malformed list renders no picker and no undefined/NaN.
  for (const malformed of [[], null, undefined]) {
    const out = postReviewsHtml(malformed, "", "", "rejected");
    assert.match(out, /No merged commit is waiting/);
    assert.doesNotMatch(out, /pendingreviewstate|pendingreviewrole/);
    assert.doesNotMatch(out, /undefined|NaN/);
  }
});

test("the Post-merge reviews card names a reviewing entry's runner and elapsed, and the State picker lists reviewing", () => {
  const { postReviewsHtml, postReviewState } = clientScope<{
    postReviewsHtml(entries: unknown, armed?: string, role?: string, state?: string, now?: number): string;
    postReviewState(e: unknown): string;
  }>(["format", "labels", "pending-table"], ["postReviewsHtml", "postReviewState"]);
  const now = 1_700_000_000_000;
  const entries = [
    { role: "feature", commit: "a".repeat(40), summary: "reviewing a", reviewingBy: { runner: "feature-2", startedAt: now - 125_000 } },
    { role: "clean", commit: "b".repeat(40), summary: "waiting b" },
  ];
  assert.equal(postReviewState(entries[0]!), "reviewing");
  assert.equal(postReviewState(entries[1]!), "waiting");
  // The row's status bracket names the runner and the elapsed — the card's own
  // humanSeconds(secsSince(...)) + " ago" composition, the server label's humanAgo twin.
  const html = postReviewsHtml(entries, "", "", "", now);
  assert.match(html, /feature aaaaaaaa · reviewing a · <span class='mono'>\[reviewing — feature-2 2m ago\]<\/span>/);
  // The picker lists the present states in the server's order: waiting then reviewing.
  const picker = /id='pendingreviewstate'><option value=''>All states<\/option>(.*?)<\/select>/.exec(html);
  assert.ok(picker, "picker with id pendingreviewstate present");
  const options = (picker[1] ?? "").match(/<option value='([^']+)'/g) || [];
  assert.deepEqual(options.map((o) => o.replace(/^<option value='|'$/g, "")), ["waiting", "reviewing"]);
  // The state filter keeps only the reviewing row, under its whole-list count.
  const only = postReviewsHtml(entries, "", "", "reviewing", now);
  assert.match(only, /feature aaaaaaaa · reviewing a/);
  assert.doesNotMatch(only, /clean bbbbbbbb/);
  assert.match(only, /post-merge reviews \(1 of 2\):/);
});

// The Post-merge reviews card's per-row View (reviewViewClick, renderPendingReviews): the open
// row's detail is fetched once from /api/post-review-show and kept across repaints.
interface ReviewViewFns {
  postReviewsHtml(entries: unknown, armed?: string, role?: string, state?: string, now?: number, open?: unknown, since?: string, grep?: string, bodyHits?: unknown): string;
  renderPendingReviews(status: unknown): void;
  reviewViewClick(commit: string): Promise<void>;
}

const REVIEW_A = "a1".repeat(20);
const REVIEW_B = "b2".repeat(20);
const REVIEW_ENTRIES = [
  { role: "improve", commit: REVIEW_A, summary: "first change" },
  { role: "clean", commit: REVIEW_B, summary: "second change", rejected: ["<b>&</b>"] },
];

function reviewViewScope(getJson: (path: string) => Promise<unknown>, focusId?: string, opts: { grep?: string; match?: unknown; matchAt?: number; entries?: unknown[] } = {}) {
  const els: Record<string, { innerHTML: string }> = { pendingreviews: { innerHTML: "" } };
  const scope = clientScope<ReviewViewFns>(
    ["err-message", "format", "labels", "pending-table"],
    ["postReviewsHtml", "renderPendingReviews", "reviewViewClick"],
    {
      $: (id: string) => els[id],
      getJson,
      reviewAcceptSlot: { armed: () => false, arm: () => {}, disarm: () => {} },
      lastStatus: { postReviews: opts.entries ?? REVIEW_ENTRIES },
      pendingAcceptCommit: "",
      pendingReviewRole: "",
      pendingReviewState: "",
      pendingReviewGrep: opts.grep ?? "",
      pendingReviewMatch: opts.match ?? null,
      pendingReviewMatchAt: opts.matchAt ?? Date.now(),
      store: noopStore,
      // Only a focused-date test supplies a document; every other scope leaves it undefined,
      // where the guard's `typeof document` check short-circuits.
      ...(focusId ? { document: { activeElement: { id: focusId } } } : {}),
    },
  );
  return { ...scope, card: () => els["pendingreviews"]!.innerHTML };
}

test("reviewViewClick fetches a row's detail once, a second click collapses it, and another row replaces it", async () => {
  const fetched: string[] = [];
  const { reviewViewClick, renderPendingReviews, card } = reviewViewScope(async (path: string) => {
    fetched.push(path);
    const sha = new URL("http://x" + path).searchParams.get("sha");
    return { position: sha === REVIEW_B ? 2 : 1, commit: sha, text: "post-merge review 2: <b>detail</b>" };
  });
  renderPendingReviews({ postReviews: REVIEW_ENTRIES });
  assert.match(card(), new RegExp(`data-reviewview='${REVIEW_B}'>View</button>`), "every row carries a View");
  await reviewViewClick(REVIEW_B);
  assert.deepEqual(fetched, [`/api/post-review-show?sha=${REVIEW_B}`]);
  assert.match(card(), new RegExp(`data-reviewview='${REVIEW_B}'>Hide</button><pre class='mono'>post-merge review 2: &lt;b&gt;detail&lt;/b&gt;</pre>`));
  await reviewViewClick(REVIEW_B);
  assert.equal(fetched.length, 1, "collapsing never refetches");
  assert.doesNotMatch(card(), /<pre class='mono'>/);
  await reviewViewClick(REVIEW_B);
  await reviewViewClick(REVIEW_A);
  assert.equal(fetched.length, 3, "opening row 1 fetches row 1");
  assert.equal(fetched[2], `/api/post-review-show?sha=${REVIEW_A}`);
  assert.equal(card().match(/<pre class='mono'>/g)!.length, 1, "one row is open at a time");
  assert.match(card(), new RegExp(`data-reviewview='${REVIEW_B}'>View</button>`), "row 2 closed when row 1 opened");
});

test("reviewViewClick keeps the row open with the server's message or a transport error", async () => {
  const refusal = reviewViewScope(async () => ({ ok: false, message: "post-merge review a1a1a1a1 is no longer in the post-merge review queue" }));
  await refusal.reviewViewClick(REVIEW_A);
  assert.match(refusal.card(), new RegExp(`data-reviewview='${REVIEW_A}'>Hide</button><div class='empty'>post-merge review a1a1a1a1 is no longer in the post-merge review queue</div>`));
  const broken = reviewViewScope(async () => {
    throw { message: "GET /api/post-review-show failed: HTTP 500 — broken queue" };
  });
  await broken.reviewViewClick(REVIEW_A);
  assert.match(broken.card(), /<div class='empty'>GET \/api\/post-review-show failed: HTTP 500 — broken queue<\/div>/);
  assert.match(broken.card(), new RegExp(`data-reviewview='${REVIEW_A}'>Hide</button>`), "the row stays open");
});

test("renderPendingReviews leaves the card alone while the Requeue date input has focus", () => {
  const { renderPendingReviews, card } = reviewViewScope(async () => ({}), "pendingrequeuesince");
  renderPendingReviews({ postReviews: REVIEW_ENTRIES });
  assert.equal(card(), "", "a focused date input is not repainted away");
});

test("a repaint keeps an open detail with no refetch and drops it once the payload no longer holds the row", async () => {
  const fetched: string[] = [];
  const { reviewViewClick, renderPendingReviews, card } = reviewViewScope(async (path: string) => {
    fetched.push(path);
    return { position: 2, commit: REVIEW_B, text: "post-merge review 2: kept" };
  });
  await reviewViewClick(REVIEW_B);
  renderPendingReviews({ postReviews: REVIEW_ENTRIES });
  assert.match(card(), /<pre class='mono'>post-merge review 2: kept<\/pre>/, "a repaint that still holds the commit keeps the detail");
  assert.equal(fetched.length, 1, "a repaint never refetches");
  renderPendingReviews({ postReviews: [REVIEW_ENTRIES[0]] });
  renderPendingReviews({ postReviews: REVIEW_ENTRIES });
  assert.doesNotMatch(card(), /<pre class='mono'>/, "a payload that dropped the commit leaves no detail behind");
  assert.equal(fetched.length, 1);
});

test("postReviewsHtml's Search box keeps a summary match and counts kept rows of the whole queue", () => {
  const { postReviewsHtml } = clientScope<{ postReviewsHtml(entries: unknown, armed?: string, role?: string, state?: string, now?: number, open?: unknown, since?: string, grep?: string): string }>(
    ["format", "labels", "pending-table"],
    ["postReviewsHtml"],
  );
  const entries = [
    { role: "feature", commit: "abcdef1234567890", summary: "add x" },
    { role: "clean", commit: "fedcba9876543210", summary: "fix y" },
  ];
  const html = postReviewsHtml(entries, "", "", "", 0, null, "", "fix");
  assert.match(html, /clean fedcba98 · fix y/);
  assert.doesNotMatch(html, /feature abcdef12/);
  assert.match(html, /post-merge reviews \(1 of 2\):/);
  const cleared = postReviewsHtml(entries, "", "", "", 0, null, "", "");
  assert.match(cleared, /feature abcdef12/);
  assert.match(cleared, /clean fedcba98/);
  assert.match(cleared, /post-merge reviews \(2\):/);
  const noMatch = postReviewsHtml(entries, "", "", "", 0, null, "", "zzz");
  assert.match(noMatch, /No post-merge review matches the filters/);
});

test("postReviewsHtml keeps a body-only match through bodyHits and ignores a stale needle", () => {
  const { postReviewsHtml } = clientScope<{ postReviewsHtml(entries: unknown, armed?: string, role?: string, state?: string, now?: number, open?: unknown, since?: string, grep?: string, bodyHits?: unknown): string }>(
    ["format", "labels", "pending-table"],
    ["postReviewsHtml"],
  );
  const entries = [
    { role: "feature", commit: "abcdef1234567890", summary: "add x" },
    { role: "clean", commit: "fedcba9876543210", summary: "tidy" },
  ];
  const hit = postReviewsHtml(entries, "", "", "", 0, null, "", "zebra", { needle: "zebra", indexes: [1] });
  assert.match(hit, /clean fedcba98 · tidy/);
  assert.doesNotMatch(hit, /feature abcdef12/);
  assert.match(hit, /post-merge reviews \(1 of 2\):/);
  // A stale answer (the box changed meanwhile) grants nothing: no shown-field match, no body match.
  const stale = postReviewsHtml(entries, "", "", "", 0, null, "", "zebra", { needle: "old", indexes: [1] });
  assert.doesNotMatch(stale, /clean fedcba98/);
  assert.doesNotMatch(stale, /feature abcdef12/);
  assert.match(stale, /post-merge reviews \(0 of 2\):/);
  // The queue shifted after the answer: index 1 is now another row, so its remembered commit
  // refuses the body match rather than handing it to whichever row moved into that position.
  const shifted = postReviewsHtml(
    [entries[1], { role: "clean", commit: "c".repeat(40), summary: "other" }],
    "", "", "", 0, null, "", "zebra",
    { needle: "zebra", indexes: [1], commits: [entries[1]!.commit] },
  );
  assert.doesNotMatch(shifted, /clean cccccccc/);
  assert.match(shifted, /post-merge reviews \(0 of 2\):/);
});

test("reviewViewScope's grep and body-match overrides keep a body-only row and drop a stale match", () => {
  const { card, renderPendingReviews } = reviewViewScope(async () => ({ indexes: [] }), undefined, { grep: "zebra", match: { needle: "zebra", indexes: [1] } });
  renderPendingReviews({ postReviews: REVIEW_ENTRIES });
  assert.match(card(), new RegExp(`data-reviewview='${REVIEW_B}'`));
  assert.doesNotMatch(card(), new RegExp(`data-reviewview='${REVIEW_A}'`));
  assert.match(card(), /post-merge reviews \(1 of 2\):/);
  const stale = reviewViewScope(async () => ({ indexes: [] }), undefined, { grep: "zebra", match: { needle: "old", indexes: [1] } });
  stale.renderPendingReviews({ postReviews: REVIEW_ENTRIES });
  assert.doesNotMatch(stale.card(), new RegExp(`data-reviewview='${REVIEW_B}'`));
  assert.match(stale.card(), /post-merge reviews \(0 of 2\):/);
});

test("fetchPendingReviewMatch trusts the server's commit, so a stale status poll cannot claim its body match", async () => {
  const other = { role: "docs", commit: "c".repeat(40), summary: "other change" };
  const { renderPendingReviews, card } = reviewViewScope(
    async () => ({ indexes: [1], commits: [REVIEW_B] }),
    undefined,
    { grep: "zebra", matchAt: 0, entries: [REVIEW_ENTRIES[0]!, other] },
  );
  renderPendingReviews({ postReviews: [REVIEW_ENTRIES[0]!, other] });
  await new Promise((r) => setTimeout(r, 10));
  // The answer was read from [A, B], but the poll still holds [A, C]. The index must not hand
  // B's body match to C; the row B is not shown until the next poll carries it.
  assert.doesNotMatch(card(), /docs cccccccc/);
  assert.match(card(), /post-merge reviews \(0 of 2\):/);
});

test("postReviewsHtml composes the Search box with the Role and State pickers", () => {
  const { postReviewsHtml } = clientScope<{ postReviewsHtml(entries: unknown, armed?: string, role?: string, state?: string, now?: number, open?: unknown, since?: string, grep?: string): string }>(
    ["format", "labels", "pending-table"],
    ["postReviewsHtml"],
  );
  const entries = [
    { role: "feature", commit: "a".repeat(40), summary: "fix x" },
    { role: "clean", commit: "b".repeat(40), summary: "fix y", rejected: ["rework it"] },
    { role: "clean", commit: "c".repeat(40), summary: "other", rejected: ["rework it"] },
  ];
  const html = postReviewsHtml(entries, "", "clean", "rejected", 0, null, "", "fix");
  assert.match(html, new RegExp(`clean ${entries[1]!.commit.slice(0, 8)} · fix y`));
  assert.doesNotMatch(html, new RegExp(`feature ${entries[0]!.commit.slice(0, 8)}`), "the Role picker still excludes feature");
  assert.doesNotMatch(html, new RegExp(`clean ${entries[2]!.commit.slice(0, 8)}`), "the State and text filters still exclude the non-matching clean review");
  assert.match(html, /post-merge reviews \(1 of 3\):/, "the head counts kept rows of the whole queue");
});

test("fetchPendingReviewMatch drops an answer whose text the operator has already replaced", async () => {
  let resolveOld: (v: unknown) => void = () => {};
  const oldAnswer = new Promise((resolve) => { resolveOld = resolve; });
  let renders = 0;
  const fakeCard: { innerHTML: string } = {} as { innerHTML: string };
  Object.defineProperty(fakeCard, "innerHTML", {
    set(v) { renders += 1; void v; },
    get() { return ""; },
    configurable: true,
  });
  const scope = clientScope<{ setPendingReviewGrep(t: string): void }>(
    ["format", "labels", "pending-table"],
    ["setPendingReviewGrep"],
    {
      pendingReviewGrep: "",
      pendingReviewMatch: null,
      pendingReviewMatchAt: Date.now(),
      $: () => fakeCard,
      lastStatus: { postReviews: [] },
      store: noopStore,
      pendingAcceptCommit: "",
      pendingReviewRole: "",
      pendingReviewState: "",
      reviewAcceptSlot: { armed: () => false },
      getJson: (path: string) => path.includes("zebra") ? oldAnswer : Promise.resolve({ indexes: [0] }),
      postReviewStatusLabel: () => "",
      postReviewFindingNote: () => "",
      postReviewState: () => "waiting",
      requeueControlsHtml: () => "",
      requeueSinceNow: () => "",
      postReviewsHtml: () => "card",
    },
  );
  scope.setPendingReviewGrep("zebra");
  scope.setPendingReviewGrep("lion");
  await new Promise((r) => setTimeout(r, 10));
  const afterNewer = renders;
  resolveOld({ indexes: [9] });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(renders, afterNewer, "the older answer for another text neither stores a match nor repaints");
});

test("setPendingReviewGrep stores and fetches the trimmed text, and does neither on an empty value", async () => {
  const els: Record<string, { innerHTML: string }> = { pendingreviews: { innerHTML: "" } };
  const stored: string[] = [];
  const fetched: string[] = [];
  const scope = clientScope<{ setPendingReviewGrep(t: string): void }>(
    ["format", "labels", "pending-table"],
    ["setPendingReviewGrep"],
    {
      pendingReviewGrep: "",
      pendingReviewMatch: null,
      pendingReviewMatchAt: Date.now(),
      $: () => els.pendingreviews,
      store: (k: string, v: string) => stored.push(`${k}=${v}`),
      getJson: async (path: string) => { fetched.push(path); return { indexes: [] }; },
      lastStatus: { postReviews: [] },
      pendingAcceptCommit: "",
      pendingReviewRole: "",
      pendingReviewState: "",
      reviewAcceptSlot: { armed: () => false },
      postReviewStatusLabel: () => "",
      postReviewFindingNote: () => "",
      postReviewState: () => "waiting",
      requeueControlsHtml: () => "",
      requeueSinceNow: () => "",
      postReviewsHtml: () => "card",
    },
  );
  scope.setPendingReviewGrep("  zebra  ");
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(stored, ["pending-review-grep=zebra"]);
  assert.deepEqual(fetched, ["/api/reviews-match?grep=zebra"]);
  stored.length = 0;
  fetched.length = 0;
  scope.setPendingReviewGrep("   ");
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(stored, ["pending-review-grep="]);
  assert.deepEqual(fetched, [], "an empty text neither fetches nor keeps a body match");
});

test("pendingTableHtml names each commit's age from committedAt", () => {
  const { pendingTableHtml } = clientScope<{ pendingTableHtml(team: unknown): string }>(
    ["format", "labels", "pending-table"],
    ["pendingTableHtml"],
  );
  const now = Date.now();
  const team = {
    mainBranch: "main",
    roles: [
      { role: "feature", branch: "tumwater/feature", state: "ready", ahead: 1, commits: [
        { sha: "abc12345", subject: "add the thing", committedAt: now - 2 * 3600 * 1000 },
      ], dirtyFiles: [] },
    ],
  };
  assert.match(pendingTableHtml(team), /abc12345 add the thing · 2h ago/);
});
