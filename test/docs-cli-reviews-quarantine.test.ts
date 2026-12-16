// Pins docs/cli.md's "Check state" table row's `tumwater reviews` and `tumwater quarantine`
// claims to the code that emits them, so a drifted bracket, refusal, empty line, filter rule or
// json field breaks a named case instead of silently stale-ing the doc.
// Part 3/4 of the Check-state row pin — the siblings take the row's status/brief, logs/backlog
// (landed: test/docs-cli-logs-backlog.test.ts) and role-reference segments in their own files.
// Measured 2026-12-13 against: cmdReviews/cmdReviewsShow/cmdReviewsAccept in
// src/cli/cli-review-commands.ts, readPostReviews/parsePostReview/PostReview in
// src/review/post-merge-review.ts, postReviewState/POST_REVIEW_STATES/postReviewMatchesGrep/
// postReviewStatusLabel/postReviewFindingNote/postReviewBackoffNote/scopePostReviews/
// renderPostReviews/renderPostReviewDetail in src/review/post-merge-review-render.ts,
// acceptPostReview/removeAcceptedEntry in src/review/post-merge-review-accept.ts,
// cmdQuarantine/cmdQuarantineShow/cmdQuarantineRelease in src/cli/cli-query-commands.ts,
// quarantineRows/grepQuarantineRows/quarantineEntryAt/renderQuarantine/renderQuarantineDetail
// in src/review/quarantine-render.ts, loadQuarantine/releaseQuarantinedTest/releaseQuarantine/
// openBugsOf in src/review/known-flakes.ts, quarantineWarning/QUARANTINE_AGE_MS/
// QUARANTINE_WARN_COUNT in src/baseline/main-guardrails.ts, parseFollowFlag in
// src/cli/cli-flag-specs.ts, humanAgo/humanUntil in src/text/datetime.ts, plural/moreSuffix/
// validPositionRange in src/text/phrases.ts, squash in src/text/text.ts, roleLabel in
// src/roles/role-labels.ts, warnEventBestEffort/TUMWATER_SOURCE in src/events/events.ts, the
// doctor's `flaky checks` row in src/doctor/doctor-project-checks.ts, and the dashboard twins
// (the Post-merge reviews card in src/ui/gui/gui-client-pending-table.ts, the Failures view's
// flake-quarantine Release buttons in src/ui/gui/gui-client-report-views.ts, and the
// /api/quarantine-release and /api/quarantine-show routes in src/gui/gui-routes.ts). The
// behavior is pinned by cli-reviews*.test.ts, cli-quarantine*.test.ts and review/*.test.ts;
// this file pins the doc side of the same contract. Tests only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fileUnder, repoRoot } from "./helpers/repo-root.js";
import { cliDocRowText, quotedClaim } from "./helpers/doc-claims.js";
import { makeRepo, tmpdir } from "./fixtures/repo-fixtures.js";
import { initProject } from "../src/init/init.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";
import { captureStdout, expectFailAsync, expectOkAsync } from "./helpers/exit-capture.js";
import { sleep } from "./helpers/wait.js";
import { cmdReviews } from "../src/cli/cli-review-commands.js";
import { cmdQuarantine } from "../src/cli/cli-query-commands.js";
import { readPostReviews } from "../src/review/post-merge-review.js";
import { loadQuarantine, releaseQuarantine } from "../src/review/known-flakes.js";
import { eventsLogPath, postReviewPath, quarantinePath } from "../src/paths.js";
import { squash } from "../src/text/text.js";
import { humanAgo, humanUntil } from "../src/text/datetime.js";
import { moreSuffix, plural, validPositionRange } from "../src/text/phrases.js";
import { roleLabel } from "../src/roles/role-labels.js";
import { QUARANTINE_WARN_COUNT } from "../src/baseline/main-guardrails.js";
import { GUI_CLIENT_PENDING_TABLE_JS } from "../src/ui/gui/gui-client-pending-table.js";
import { GUI_CLIENT_REPORT_VIEWS_JS } from "../src/ui/gui/gui-client-report-views.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));
const DAY = 86_400_000;

/** The "Check state" table row with its whitespace collapsed, so a claim wrapped across the
 * row still matches one regex; a moved row fails the file by name. */
function rowText(): string {
  return cliDocRowText("Check state");
}

/** A fresh project repo for one case. */
async function freshRepo(): Promise<string> {
  const repo = makeRepo();
  await initProject(repo, "docs cli reviews quarantine pin");
  return repo;
}

/** cmdReviews' stdout for one args array — the row's claims measured through the command. */
async function reviewsOut(repo: string, args: string[]): Promise<string> {
  const out = await expectOkAsync(() => cmdReviews(repo, args));
  return out.stdout;
}

/** cmdQuarantine's stdout for one args array. */
async function quarantineOut(repo: string, args: string[]): Promise<string> {
  const out = await expectOkAsync(() => cmdQuarantine(repo, args));
  return out.stdout;
}

/** Seed the post-review queue file the way the writer does: `{ pending: [...] }`. */
function seedPostReviews(repo: string, entries: readonly Record<string, unknown>[]): void {
  writeFileDeep(postReviewPath(repo), JSON.stringify({ pending: entries }));
}

/** Seed the quarantine store file the way the writer does: `{ tests: [...] }`. */
function writeQuarantine(repo: string, tests: readonly Record<string, unknown>[]): void {
  writeFileDeep(quarantinePath(repo), JSON.stringify({ tests }));
}

/** Write BUGS.md from section lines (the `## Open` / `## Done` shape the exit rule parses). */
function seedBugFile(repo: string, lines: readonly string[]): void {
  fs.writeFileSync(path.join(repo, "BUGS.md"), lines.join("\n"));
}

/** The event log's parsed lines, for the warning the removal modes log. */
function eventLines(repo: string): Array<Record<string, unknown>> {
  const file = eventsLogPath(repo);
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

/** The warning events' messages in the log. */
function warningMessages(repo: string): string[] {
  return eventLines(repo)
    .filter((ev) => ev.type === "warning" && typeof ev.message === "string")
    .map((ev) => ev.message as string);
}

/** The latest frame of a non-TTY follow capture: frames are written blank-line separated. */
function lastFrame(out: string): string {
  const frames = out.split("\n\n").filter(Boolean);
  return frames[frames.length - 1] ?? "";
}

// --- the review queue's list line and its brackets ---

test("the Check state row's review queue line: position, role, short commit, summary and the `<age> ago` wait", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "fifo line",
    /one line per entry with its position, role, short commit, and summary plus the wait since the commit was queued for review \(`<age> ago`, omitted for an entry an older file wrote without a timestamp\)/,
  );
  const repo = await freshRepo();
  const queued = Date.now() - 3_600_000; // one hour ago
  seedPostReviews(repo, [
    { commit: "a".repeat(40), role: "improve", summary: "tidy the parser", enqueuedAt: queued },
    { commit: "b".repeat(40), role: "clean", summary: "rework the docs" }, // older file, no stamp
  ]);
  const lines = (await reviewsOut(repo, [])).split("\n");
  assert.equal(lines[0], "post-merge review queue (2 entries):");
  // The stamped entry names the wait between its short commit and its summary; the unstamped
  // one prints no age segment at all.
  assert.equal(lines[1], `  1. ${roleLabel("improve")} ${"a".repeat(8)} · ${humanAgo(queued, Date.now())} · tidy the parser`);
  assert.equal(lines[1], "  1. improve aaaaaaaa · 1h ago · tidy the parser");
  assert.equal(lines[2], `  2. ${roleLabel("clean")} ${"b".repeat(8)} · rework the docs`);
  assert.ok(lines[1]!.indexOf("1h ago") < lines[1]!.indexOf("tidy the parser"), "the age sits before the summary");
});

test("the Check state row's status brackets: `[rejected — …]`, `[N failed review runs]` and the `— last: …` suffix", async () => {
  const row = rowText();
  quotedClaim(row, "rejected bracket", /its recorded rejected reasons \(`\[rejected — …\]`\)/);
  quotedClaim(row, "failed runs bracket", /or its failed-review-run count \(`\[N failed review runs\]`\)/);
  quotedClaim(row, "last failure suffix", /the suffix naming that last failure's reason \(`\[N failed review runs — last: …\]`\)/);
  const repo = await freshRepo();
  const longReason = `a very long rejection reason ${"x".repeat(70)}`;
  const longFailure = `the review runner timed out before a verdict ${"z".repeat(90)}`;
  seedPostReviews(repo, [
    { commit: "a".repeat(40), role: "improve", summary: "rejected one", rejected: ["no tests", longReason] },
    { commit: "b".repeat(40), role: "clean", summary: "empty reasons", rejected: [] },
    { commit: "c".repeat(40), role: "coverage", summary: "failing one", failures: 2, lastFailure: longFailure },
    { commit: "d".repeat(40), role: "ci", summary: "failing bare", failures: 1 },
  ]);
  const out = await reviewsOut(repo, []);
  // Reasons join with `; `, each squashed to 60; an empty reason list is just `[rejected]`.
  assert.ok(out.includes(`[rejected — no tests; ${squash(longReason, 60)}]`), out);
  assert.ok(out.includes("[rejected]"), out);
  assert.ok(out.includes(`[${plural(2, "failed review run")} — last: ${squash(longFailure, 80)}]`), out);
  assert.ok(out.includes(`[${plural(1, "failed review run")}]`), out);
  // A plain content failure stamps no provider wait.
  assert.ok(!out.includes("provider failure"), out);
});

test("the Check state row's fixed bracket: `[fixed — the repair <sha> already merged on main]`, ahead of the other brackets", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "fixed bracket",
    /or its fixed bracket \(`\[fixed — the repair <sha> already merged on main\]`\) when its repair merged instead \(the terminal record — it is not pending anything\)/,
  );
  const repo = await freshRepo();
  seedPostReviews(repo, [
    { commit: "a".repeat(40), role: "improve", summary: "repaired", fixed: "f".repeat(40) },
    // The state precedence: a repaired row with stale counters and a stale finding keeps only
    // the fixed bracket.
    { commit: "b".repeat(40), role: "clean", summary: "stale", failures: 2, lastFailure: "old", finding: ["kept objection"], fixed: "e".repeat(40) },
  ]);
  const out = await reviewsOut(repo, []);
  assert.ok(out.includes(`[fixed — the repair ${"f".repeat(8)} already merged on main]`), out);
  assert.ok(out.includes(`[fixed — the repair ${"e".repeat(8)} already merged on main]`), out);
  assert.ok(!out.includes("[rejected"), out);
  assert.ok(!out.includes("failed review run"), out);
  assert.ok(!out.includes("reviewer's finding"), out);
});

test("the Check state row's finding bracket: `[reviewer's finding — <first> (+N more)]`, only while failing", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "finding bracket",
    /carries that reviewer's kept objection as a further bracket \(`\[reviewer's finding — <first finding> \(\+N more\)\]`, only while the entry is still failing, so a landed repair or a rejection never reprints an answered objection\)/,
  );
  const repo = await freshRepo();
  const first = `the reviewer objected to ${"y".repeat(70)}`; // over 60: the bracket squashes it
  seedPostReviews(repo, [
    { commit: "a".repeat(40), role: "improve", summary: "withheld", failures: 1, finding: [first, "second finding", "third finding"] },
    // A rejected row prints its reasons in its own bracket; the kept finding must not reprint.
    { commit: "b".repeat(40), role: "clean", summary: "rejected", rejected: ["no tests"], finding: ["answered objection"] },
    // A repaired row's fix answered the finding: no second bracket.
    { commit: "c".repeat(40), role: "coverage", summary: "fixed", failures: 1, finding: ["stale finding"], fixed: "d".repeat(40) },
  ]);
  const out = await reviewsOut(repo, []);
  assert.ok(out.includes(`[reviewer's finding — ${squash(first, 60)}${moreSuffix(2)}]`), out);
  assert.equal(out.split("\n").filter((l) => l.includes("reviewer's finding")).length, 1, out);
});

test("the Check state row's provider-failure bracket: `[provider failure — retrying in <duration>]` while the wait is live", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "provider bracket",
    /an entry a transient provider failure is holding carries a further bracket \(`\[provider failure — retrying in <duration>\]`\) naming how long that wait holds, and a plain content failure stamps no such wait/,
  );
  const repo = await freshRepo();
  const deadline = Date.now() + 600_000;
  seedPostReviews(repo, [
    { commit: "a".repeat(40), role: "improve", summary: "held", notBeforeMs: deadline, consecutiveTransientFailures: 3 },
    { commit: "b".repeat(40), role: "clean", summary: "elapsed", notBeforeMs: Date.now() - 1 },
    { commit: "c".repeat(40), role: "ci", summary: "content failure", failures: 2, lastFailure: "gate check failed" },
  ]);
  const lines = (await reviewsOut(repo, [])).split("\n");
  // The live wait names its remaining duration; a passed deadline and a content failure each
  // stamp no bracket.
  assert.ok(lines[1]!.includes(`[provider failure — retrying in ${humanUntil(deadline, Date.now())}]`), lines[1] ?? "");
  assert.ok(!lines[2]!.includes("provider failure"), lines[2] ?? "");
  assert.ok(!lines[3]!.includes("provider failure"), lines[3] ?? "");
});

test("the Check state row's empty queue line and the missing-or-torn degradation, no ready repo needed", async () => {
  const row = rowText();
  quotedClaim(row, "empty line", /an empty queue prints `post-merge review queue empty`/);
  quotedClaim(row, "torn degrade", /it needs no ready repo — a missing or torn file degrades to the empty or well-formed list/);
  const repo = await freshRepo();
  // A missing file prints the empty line — and so does a directory that is no repo at all.
  assert.equal((await reviewsOut(repo, [])).trim(), "post-merge review queue empty");
  const bare = fs.mkdtempSync(path.join(tmpdir(), "docs-cli-reviews-"));
  assert.equal((await reviewsOut(bare, [])).trim(), "post-merge review queue empty");
  // A torn file reads as the empty list.
  writeFileDeep(postReviewPath(repo), '{"pending": [{"commit": "a"');
  assert.equal((await reviewsOut(repo, [])).trim(), "post-merge review queue empty");
  // A hand-edited file degrades to its well-formed subset.
  seedPostReviews(repo, [
    { commit: "a".repeat(40), role: "improve", summary: "well formed" },
    { commit: 12345, role: "clean", summary: "malformed commit" },
  ]);
  const out = await reviewsOut(repo, []);
  assert.ok(out.includes("post-merge review queue (1 entry):"), out);
  assert.ok(out.includes("well formed"), out);
  assert.ok(!out.includes("malformed commit"), out);
});

// --- the review queue's json and its filters ---

test("the Check state row's reviews --json: `{ pending: [...] }` with whole-queue `position` and `lastFailure`", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "pending document",
    /`--json` prints the normalized `\{ pending: \[\.\.\.\] \}` list for scripts, each row carrying `position`, the same 1-based whole-queue number the list prints and `--show <n>`\/`--accept <n>` address, kept even when a filter narrows the list, and its recording `lastFailure` string/,
  );
  const repo = await freshRepo();
  seedPostReviews(repo, [
    { commit: "a".repeat(40), role: "improve", summary: "first" },
    { commit: "b".repeat(40), role: "clean", summary: "second", failures: 2, lastFailure: "the runner timed out" },
    { commit: "c".repeat(40), role: "feature-2", summary: "third" },
  ]);
  const doc = JSON.parse(await reviewsOut(repo, ["--json"])) as { pending: Array<Record<string, unknown>> };
  assert.deepEqual(
    doc.pending.map((entry) => ({ position: entry.position, role: entry.role, summary: entry.summary })),
    [
      { position: 1, role: "improve", summary: "first" },
      { position: 2, role: "clean", summary: "second" },
      { position: 3, role: "feature-2", summary: "third" },
    ],
  );
  assert.equal(doc.pending[1]!.lastFailure, "the runner timed out");
});

test("the Check state row's reviews --role scoping: a base id takes its instances, whole-queue positions kept", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "role scoping",
    /`--role` keeps only the listed roles' entries, a base role id taking its instances too, each under its position in the whole queue, and `--json` then lists only those entries/,
  );
  const repo = await freshRepo();
  seedPostReviews(repo, [
    { commit: "a".repeat(40), role: "improve", summary: "first" },
    { commit: "b".repeat(40), role: "feature", summary: "second" },
    { commit: "c".repeat(40), role: "feature-2", summary: "third" },
  ]);
  // The text list keeps positions 2 and 3 under the synthesized `--role feature` header.
  const out = await reviewsOut(repo, ["--role", "feature"]);
  assert.ok(out.startsWith("post-merge review queue (2 of 3, --role feature):"), out);
  assert.ok(out.includes(`  2. ${roleLabel("feature")} ${"b".repeat(8)} · second`), out);
  assert.ok(out.includes(`  3. ${roleLabel("feature-2")} ${"c".repeat(8)} · third`), out);
  assert.ok(!out.includes("first"), out);
  // The json lists only those entries, under their whole-queue numbers.
  const doc = JSON.parse(await reviewsOut(repo, ["--role", "feature", "--json"])) as {
    pending: Array<{ position: number; role: string }>;
  };
  assert.deepEqual(
    doc.pending.map((entry) => ({ position: entry.position, role: entry.role })),
    [
      { position: 2, role: "feature" },
      { position: 3, role: "feature-2" },
    ],
  );
  // A scope that keeps nothing names the scope and the whole queue's depth.
  const none = await reviewsOut(repo, ["--role", "clean"]);
  assert.equal(none.trim(), "no post-merge reviews for clean (post-merge review queue holds 3)");
});

test("the Check state row's reviews --status scoping: rejected wins when an entry also has failures, composes with --role", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "status scoping",
    /`--status <state>\[,<state>\.\.\.\]` keeps only the entries in the listed states — `waiting` \(awaiting its next review run\), `failing` \(its reviews keep ending without a verdict\), `reviewing` \(a runner is reviewing it right now — the row's label names the runner and how long the run has gone, read from the runner state rather than the queue file\), `rejected` \(the reviewer turned the commit back; an entry turned back is `rejected` first, even when it also has failures\) or `fixed` \(its repair already merged on main — the terminal record\) — each under its position in the whole queue, and composes with `--role`/,
  );
  const repo = await freshRepo();
  seedPostReviews(repo, [
    { commit: "a".repeat(40), role: "improve", summary: "waiting one" },
    { commit: "b".repeat(40), role: "clean", summary: "failing one", failures: 2 },
    { commit: "c".repeat(40), role: "feature", summary: "turned back", rejected: ["no tests"], failures: 1 },
    { commit: "d".repeat(40), role: "feature-2", summary: "repaired", fixed: "e".repeat(40) },
  ]);
  // The turned-back entry is `rejected` first: --status rejected keeps it, --status failing
  // does not, even though it also carries a failures count.
  const rejected = await reviewsOut(repo, ["--status", "rejected"]);
  assert.ok(rejected.startsWith("post-merge review queue (1 of 4, --status rejected):"), rejected);
  assert.ok(rejected.includes(`  3. ${roleLabel("feature")} ${"c".repeat(8)} · turned back`), rejected);
  const failing = await reviewsOut(repo, ["--status", "failing"]);
  assert.ok(failing.includes("failing one"), failing);
  assert.ok(!failing.includes("turned back"), failing);
  // A state list composes with --role: feature's turned-back entry and repaired entry, scoped.
  const both = await reviewsOut(repo, ["--role", "feature", "--status", "rejected,failing"]);
  assert.ok(both.startsWith("post-merge review queue (1 of 4, --role feature --status rejected,failing):"), both);
  assert.ok(both.includes("turned back"), both);
  // A status filter keeps whole-queue positions in the json and a no-match names the filter.
  const doc = JSON.parse(await reviewsOut(repo, ["--status", "fixed", "--json"])) as {
    pending: Array<{ position: number; role: string }>;
  };
  assert.deepEqual(doc.pending.map((entry) => ({ position: entry.position, role: entry.role })), [
    { position: 4, role: "feature-2" },
  ]);
  const none = await reviewsOut(repo, ["--status", "waiting", "--grep", "zzz"]);
  assert.equal(none.trim(), "no post-merge reviews matching --status waiting --grep zzz (post-merge review queue holds 4)");
});

test("the Check state row's reviews --grep matches before the 80/60-character squashes, keeping whole-queue positions", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "grep scoping",
    /`--grep <text>` keeps only the entries whose role, role label, commit, summary, body, a rejection reason, a kept finding or the last failure contains the text, case-insensitively, each under its position in the whole queue, matching before the list's 80\/60-character squashes, and composes with `--role`, `--status` and `-f\/--follow`/,
  );
  const repo = await freshRepo();
  // Every needle sits past the list's squash horizon: past 80 in the summary, past 60 in the
  // rejection reason and the last failure, and in the body the list never prints at all.
  const longSummary = `${"w".repeat(90)} NEEDLESUMMARY`;
  const longReason = `${"x".repeat(70)} NEEDLEREASON`;
  const longFailure = `${"z".repeat(90)} NEEDLEFAILURE`;
  seedPostReviews(repo, [
    { commit: "a".repeat(40), role: "ci", summary: longSummary, body: "a NEEDLEBODY hidden from the list" },
    { commit: "b".repeat(40), role: "clean", summary: "rejected one", rejected: [longReason] },
    { commit: "c".repeat(40), role: "improve", summary: "failing one", failures: 1, lastFailure: longFailure },
  ]);
  for (const needle of ["NEEDLESUMMARY", "NEEDLEBODY", "NEEDLEREASON", "NEEDLEFAILURE"]) {
    const doc = JSON.parse(await reviewsOut(repo, ["--grep", needle.toLowerCase(), "--json"])) as {
      pending: Array<{ position: number }>;
    };
    assert.deepEqual(
      doc.pending.map((entry) => entry.position),
      [needle === "NEEDLEBODY" ? 1 : needle === "NEEDLEREASON" ? 2 : needle === "NEEDLEFAILURE" ? 3 : 1],
      `the ${needle} match keeps its whole-queue position`,
    );
  }
  // The role label matches too (ci → "CI"), case-insensitively.
  const label = JSON.parse(await reviewsOut(repo, ["--grep", "CI", "--json"])) as { pending: Array<{ position: number }> };
  assert.deepEqual(label.pending.map((entry) => entry.position), [1]);
  // The list row still squashes: the matched summary prints cut, but the entry is kept.
  const list = await reviewsOut(repo, ["--grep", "needlesummary"]);
  assert.ok(list.includes(`  1. ${roleLabel("ci")} ${"a".repeat(8)} ·`), list);
  assert.ok(!list.includes("NEEDLESUMMARY"), "the squashed summary hides the past-80 needle");
  // A miss prints the no-match line naming the pattern and the queue's depth.
  const none = await reviewsOut(repo, ["--grep", "nomatch"]);
  assert.equal(none.trim(), "no post-merge reviews matching --grep nomatch (post-merge review queue holds 3)");
});

test("the Check state row's reviews -f repaints each frame, ends with its starter, and refuses --json", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "reviews follow",
    /`-f\/--follow` repaints the queue every couple of seconds until Ctrl\+C or its parent process exits \(a backgrounded follow does not outlive its parent, like `status -f`\)/,
  );
  const repo = await freshRepo();
  seedPostReviews(repo, [{ commit: "a".repeat(40), role: "improve", summary: "first entry" }]);
  // A direct `node --test` run inherits TUMWATER_SUPERVISOR_PID from the supervised shell that
  // started it, so the follow's parent watch may compare the polling ppid against that expected
  // pid (the suite runner's suiteEnv deletes the mark). Match it so the watch stays down across
  // the repaint ticks, then flip it to end the follow; when the mark is absent, any distinct
  // ppid keeps the watch down until flipped.
  const expected = process.env.TUMWATER_SUPERVISOR_PID ? Number(process.env.TUMWATER_SUPERVISOR_PID) : 4242;
  const parent = { value: expected };
  const cap = captureStdout();
  let done = false;
  try {
    void cmdReviews(repo, ["-f"], { ppid: () => parent.value, intervalMs: 5 }).then(() => (done = true));
    for (let i = 0; i < 500 && !cap.out().includes("first entry"); i++) await sleep(10);
    assert.ok(cap.out().includes("first entry"), "the initial frame prints");
    // Each frame re-reads the queue file: an entry added shows up in the next repaint.
    seedPostReviews(repo, [
      { commit: "a".repeat(40), role: "improve", summary: "first entry" },
      { commit: "b".repeat(40), role: "clean", summary: "second entry" },
    ]);
    for (let i = 0; i < 500 && !cap.out().includes("second entry"); i++) await sleep(10);
    assert.ok(cap.out().includes("second entry"), "the repaint shows the added entry");
    assert.equal(done, false, "still following while the parent is alive");
    // The starter exits: the watch sees its pid leave and ends the follow.
    parent.value = 1;
    for (let i = 0; i < 500 && !done; i++) await sleep(10);
    assert.equal(done, true, "the follow ended once the starter exited");
    const before = cap.out();
    seedPostReviews(repo, [
      { commit: "a".repeat(40), role: "improve", summary: "first entry" },
      { commit: "b".repeat(40), role: "clean", summary: "second entry" },
      { commit: "c".repeat(40), role: "ci", summary: "third entry" },
    ]);
    await sleep(100);
    assert.equal(cap.out(), before, "nothing printed after the follow ended");
  } finally {
    cap.restore();
  }
  // The follow's --json rival refuses by name.
  const err = await expectFailAsync(() => cmdReviews(repo, ["-f", "--json"], { ppid: () => 4242, intervalMs: 5 }));
  assert.match(err, /reviews --json prints one document; -f\/--follow repaints a live view — drop one of them/);
});

// --- the review queue's --accept and --show edge modes ---

test("the Check state row's --accept <n>: removes the entry, logs a warning, refuses a fixed one and the read-only flags", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "accept wording",
    /`--accept <n>` removes the Nth queued entry \(the position `tumwater reviews` prints\) as deliberately accepted unreviewed, logging a warning, and refuses an entry whose repair already merged \(`fixed`; nothing to accept\) and refuses `--role`\/`--status`\/`--grep`, which scope a read only/,
  );
  const repo = await freshRepo();
  seedPostReviews(repo, [
    { commit: "a".repeat(40), role: "improve", summary: "tidy the parser" },
    { commit: "b".repeat(40), role: "clean", summary: "rework the docs" },
  ]);
  const out = await expectOkAsync(() => cmdReviews(repo, ["--accept", "1"]));
  assert.equal(
    out.stdout.trim(),
    `accepted post-merge review entry 1 unreviewed: ${roleLabel("improve")} ${"a".repeat(8)} — tidy the parser`,
  );
  // The removal: the accepted entry is gone from the queue, the other one stays.
  const rest = readPostReviews(repo);
  assert.equal(rest.length, 1);
  assert.equal(rest[0]!.commit, "b".repeat(40));
  // The warning the removal logged, under the entry's role.
  const warnings = warningMessages(repo);
  assert.ok(
    warnings.some((message) =>
      message.includes(`post-merge review of ${"a".repeat(8)} accepted unreviewed at the operator's request`),
    ),
    warnings.join("\n"),
  );
  // The json acknowledgement carries the retired entry's role, commit and summary.
  seedPostReviews(repo, [{ commit: "c".repeat(40), role: "coverage", summary: "third one" }]);
  const json = await expectOkAsync(() => cmdReviews(repo, ["--accept", "1", "--json"]));
  assert.deepEqual(JSON.parse(json.stdout), {
    accepted: { role: "coverage", commit: "c".repeat(40), summary: "third one" },
  });
  // An entry whose repair already merged is refused, writing nothing.
  seedPostReviews(repo, [
    { commit: "d".repeat(40), role: "clean", summary: "repaired", fixed: "e".repeat(40) },
  ]);
  const settled = await expectFailAsync(() => cmdReviews(repo, ["--accept", "1"]));
  assert.match(settled, /post-merge review 1 already merged its fix on main — nothing to accept/);
  assert.equal(readPostReviews(repo).length, 1, "the refusal changed nothing");
  // The read-only scoping flags are refused by name, each changing nothing.
  seedPostReviews(repo, [{ commit: "f".repeat(40), role: "feature", summary: "scoped" }]);
  for (const flag of ["--role", "--status", "--grep"]) {
    const err = await expectFailAsync(() => cmdReviews(repo, ["--accept", "1", flag, "feature"]));
    assert.match(err, /reviews --accept accepts by whole-queue position from `tumwater reviews`; --role, --status and --grep scope a read only — drop them/);
    assert.equal(readPostReviews(repo).length, 1, `the refused ${flag} changed nothing`);
  }
  // An out-of-range position names the queue's depth and the valid range.
  const range = await expectFailAsync(() => cmdReviews(repo, ["--accept", "5"]));
  assert.ok(
    range.includes(`no post-merge review at position 5 (post-merge review queue holds ${readPostReviews(repo).length})${validPositionRange(readPostReviews(repo).length)}`),
    range,
  );
});

test("the Check state row's --show <n>: the unsquashed detail with its provider-failure wait and streak line", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "show wording",
    /`tumwater reviews --show <n> \[--json\]` prints the Nth entry as the list numbers it, in full — the whole summary, the whole commit body, every rejection reason and the failed-run count with the last failure's whole text, and — while a transient provider failure holds the entry — that wait \(`Provider failure: retrying in <duration>`\) together with the consecutive transient-failure streak that doubled it, the fields the list squashes to 60\/80 characters or never prints/,
  );
  const repo = await freshRepo();
  const summary = `rework the whole module boundary ${"y".repeat(90)}`; // over the list's 80
  const body = "first line\nsecond line";
  const reason = `a very long rejection reason ${"x".repeat(70)}`; // over the list's 60
  const lastFailure = `the review runner timed out before a verdict ${"z".repeat(90)}`;
  const deadline = Date.now() + 600_000;
  const queued = Date.now() - 2 * 3_600_000;
  seedPostReviews(repo, [
    {
      commit: "a".repeat(40),
      role: "improve",
      summary,
      body,
      rejected: [reason],
      failures: 2,
      lastFailure,
      notBeforeMs: deadline,
      consecutiveTransientFailures: 3,
      enqueuedAt: queued,
    },
  ]);
  const out = await reviewsOut(repo, ["--show", "1"]);
  // The header names position, role, short commit and the whole summary; the queue age rides
  // on its own line.
  assert.ok(out.startsWith(`post-merge review 1: ${roleLabel("improve")} ${"a".repeat(8)} — ${summary}`), out);
  assert.ok(out.includes(` · queued ${humanAgo(queued, Date.now())}`), out);
  // The body, the rejection reason and the last failure print whole — the squashes the list
  // applies never touch this view.
  assert.ok(out.includes(`Body:\n${body}`), out);
  assert.ok(out.includes(`Rejection reasons:\n- ${reason}`), out);
  assert.ok(out.includes(`Failed review runs: 2`), out);
  assert.ok(out.includes(`Last failure: ${lastFailure}`), out);
  // The live wait and the streak that doubled it.
  assert.ok(out.includes(`Provider failure: retrying in ${humanUntil(deadline, Date.now())}`), out);
  assert.ok(out.includes("Transient provider failures in a row: 3"), out);
  // The json prints the entry object unsquashed, plus the position its list row carries.
  const doc = JSON.parse(await reviewsOut(repo, ["--show", "1", "--json"])) as Record<string, unknown>;
  assert.equal(doc.position, 1);
  assert.equal(doc.summary, summary);
  assert.equal(doc.body, body);
  assert.deepEqual(doc.rejected, [reason]);
  assert.equal(doc.lastFailure, lastFailure);
  assert.equal(doc.notBeforeMs, deadline);
  assert.equal(doc.consecutiveTransientFailures, 3);
  assert.equal(doc.enqueuedAt, queued);
  // An out-of-range position names the queue's depth.
  const range = await expectFailAsync(() => cmdReviews(repo, ["--show", "2"]));
  assert.match(range, /no post-merge review at position 2 \(post-merge review queue holds 1\)/);
});

test("the Check state row's dashboard Pending view's Post-merge reviews card twin", () => {
  const row = rowText();
  quotedClaim(row, "pending card twin", /the dashboard's Pending view shows the same queue in its Post-merge reviews card/);
  // The browser card's hand-kept twins: the state predicate, the status-label builder and the
  // state order, so the page and the CLI cannot drift on wording.
  assert.ok(GUI_CLIENT_PENDING_TABLE_JS.includes("function postReviewState(e)"));
  assert.ok(GUI_CLIENT_PENDING_TABLE_JS.includes("function postReviewStatusLabel(e, now)"));
  assert.ok(GUI_CLIENT_PENDING_TABLE_JS.includes("function postReviewFindingNote(e)"));
  assert.ok(GUI_CLIENT_PENDING_TABLE_JS.includes('POST_REVIEW_STATE_ORDER = ["waiting", "failing", "reviewing", "rejected", "fixed"]'));
});

// --- the quarantine list ---

test("the Check state row's quarantine list: oldest-first rows with both ages, the flake count and the filed heading", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "list rows",
    /lists the flake quarantine — the tests the review gate recorded as failing then passing on the same tree, oldest first, each with its first-seen and last-seen age, flake count and the BUGS.md heading filed for it \(or `not filed`\)/,
  );
  const repo = await freshRepo();
  const now = Date.now();
  writeQuarantine(repo, [
    { test: "test/new.test.ts", firstSeen: now - 3_600_000, lastSeen: now, count: 1, bug: "" },
    { test: "test/old.test.ts", firstSeen: now - 2 * DAY, lastSeen: now - DAY, count: 3, bug: "A filed flake (found by the qa role 2026-12-01)" },
  ]);
  const lines = (await quarantineOut(repo, [])).split("\n");
  assert.equal(lines[0], "flake quarantine: 2 tests");
  // Oldest first: the entry seen two days ago is row 1, with both ages, the count and the
  // filed heading; the newer one is row 2, `not filed`.
  assert.equal(
    lines[1],
    `1. test/old.test.ts — first seen ${humanAgo(now - 2 * DAY, Date.now())}, ` +
      `last seen ${humanAgo(now - DAY, Date.now())}, ${plural(3, "flake")} — filed: A filed flake (found by the qa role 2026-12-01)`,
  );
  assert.equal(
    lines[2],
    `2. test/new.test.ts — first seen ${humanAgo(now - 3_600_000, Date.now())}, ` +
      `last seen ${humanAgo(now, Date.now())}, ${plural(1, "flake")} — not filed`,
  );
  // A directory that is no repo at all degrades to the empty line like the list promises.
  const bare = fs.mkdtempSync(path.join(tmpdir(), "docs-cli-quarantine-"));
  assert.equal((await quarantineOut(bare, [])).trim(), "flake quarantine is empty");
});

test("the Check state row's quarantine empty line: `flake quarantine is empty` with no entries", async () => {
  const row = rowText();
  quotedClaim(row, "quarantine empty line", /with no entries it prints `flake quarantine is empty`/);
  const repo = await freshRepo();
  assert.equal((await quarantineOut(repo, [])).trim(), "flake quarantine is empty");
  writeQuarantine(repo, []);
  assert.equal((await quarantineOut(repo, [])).trim(), "flake quarantine is empty");
});

test("the Check state row's quarantine ceiling phrase: the same phrase the doctor's `flaky checks` row shows", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "ceiling phrase",
    /a list past the age ceiling or the size ceiling carries the same phrase the doctor's `flaky checks` row shows/,
  );
  // The doctor's row reads the same warning home, so the two cannot drift.
  const doctor = fileUnder(ROOT, "src/doctor/doctor-project-checks.ts");
  assert.ok(doctor.includes("quarantineWarning("), "the doctor's flaky checks row reads quarantineWarning");
  const repo = await freshRepo();
  const now = Date.now();
  // The age ceiling: an entry first seen past it carries the phrase naming the test, its filed
  // state and its age.
  writeQuarantine(repo, [
    { test: "test/old.test.ts", firstSeen: now - 4 * DAY, lastSeen: now - 3 * DAY, count: 2, bug: "" },
  ]);
  const aged = await quarantineOut(repo, []);
  assert.ok(
    aged.includes(`quarantine holds ${plural(1, "test")} over 3 days: "test/old.test.ts" (not filed, ${humanAgo(now - 4 * DAY, Date.now())})`),
    aged,
  );
  // The size ceiling: a list past the test ceiling carries the ceiling phrase.
  const many = Array.from({ length: QUARANTINE_WARN_COUNT + 1 }, (_unused, i) => ({
    test: `test/t${i}.test.ts`,
    firstSeen: now - 3_600_000,
    lastSeen: now,
    count: 1,
    bug: "",
  }));
  writeQuarantine(repo, many);
  const big = await quarantineOut(repo, []);
  assert.ok(
    big.includes(`quarantine holds ${QUARANTINE_WARN_COUNT + 1} tests — over the ${QUARANTINE_WARN_COUNT}-test ceiling`),
    big,
  );
});

test("the Check state row's quarantine --json: `{ tests: [...] }` in oldest-first order", async () => {
  const row = rowText();
  quotedClaim(row, "quarantine json", /`--json` prints the same rows as `\{ tests: \[\.\.\.\] \}`/);
  const repo = await freshRepo();
  const now = Date.now();
  writeQuarantine(repo, [
    { test: "test/new.test.ts", firstSeen: now - DAY, lastSeen: now, count: 1, bug: "" },
    { test: "test/old.test.ts", firstSeen: now - 3 * DAY, lastSeen: now - 2 * DAY, count: 4, bug: "A filed flake" },
  ]);
  const doc = JSON.parse(await quarantineOut(repo, ["--json"])) as {
    tests: Array<Record<string, unknown>>;
  };
  assert.deepEqual(
    doc.tests.map((entry) => ({ position: entry.position, test: entry.test, count: entry.count, bug: entry.bug })),
    [
      { position: 1, test: "test/old.test.ts", count: 4, bug: "A filed flake" },
      { position: 2, test: "test/new.test.ts", count: 1, bug: "" },
    ],
  );
  assert.equal(doc.tests[0]!.firstSeen, now - 3 * DAY);
  assert.equal(doc.tests[0]!.lastSeen, now - 2 * DAY);
});

test("the Check state row's quarantine --grep: whole-list numbering, path or filed-bug heading, composes with --json", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "quarantine grep",
    /`--grep <text>` keeps only the entries whose test path or filed-bug heading contains the text, case-insensitively, each under its whole-list number, composing with `-f\/--follow` and `--json`/,
  );
  const repo = await freshRepo();
  const now = Date.now();
  writeQuarantine(repo, [
    { test: "test/old.test.ts", firstSeen: now - 3 * DAY, lastSeen: now, count: 3, bug: "a flaky api call under load" },
    { test: "test/mid.test.ts", firstSeen: now - 2 * DAY, lastSeen: now, count: 2, bug: "" },
    { test: "test/new.test.ts", firstSeen: now - DAY, lastSeen: now, count: 1, bug: "" },
  ]);
  // A path match keeps the entry under its whole-list number.
  const mid = await quarantineOut(repo, ["--grep", "MID"]);
  assert.ok(mid.startsWith("flake quarantine: 1 test"), mid);
  assert.ok(mid.includes("2. test/mid.test.ts —"), mid);
  assert.ok(!mid.includes("old.test.ts") && !mid.includes("new.test.ts"), mid);
  // A filed-bug-heading match keeps the entry at its whole-list position too.
  const api = JSON.parse(await quarantineOut(repo, ["--grep", "API", "--json"])) as { tests: Array<{ position: number }> };
  assert.deepEqual(api.tests.map((entry) => entry.position), [1]);
  // A miss prints the no-match line; with --json it is an empty list.
  const none = await quarantineOut(repo, ["--grep", "zzz"]);
  assert.ok(none.includes('no quarantined tests match "zzz"'), none);
  const empty = JSON.parse(await quarantineOut(repo, ["--grep", "zzz", "--json"])) as { tests: unknown[] };
  assert.deepEqual(empty.tests, []);
});

test("the Check state row's quarantine -f re-reads each frame, ends with its starter, and refuses --json", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "quarantine follow",
    /`-f\/--follow` repaints the list every couple of seconds until Ctrl\+C or its parent process exits \(a backgrounded follow does not outlive its parent, like `status -f`\), re-reading the quarantine each frame so an entry that appears, ages, or leaves when its bug closes shows up in the next repaint, and it refuses `--json`/,
  );
  const repo = await freshRepo();
  const now = Date.now();
  const old = { test: "test/old.test.ts", firstSeen: now - 2 * DAY, lastSeen: now - DAY, count: 2, bug: "" };
  const fresh = { test: "test/new.test.ts", firstSeen: now - 3_600_000, lastSeen: now, count: 1, bug: "" };
  writeQuarantine(repo, [old]);
  // The fake parent starts at the expected supervisor pid when the supervised shell exports
  // TUMWATER_SUPERVISOR_PID — the reviews -f case above carries the full note; the watch fires
  // on any later change, so flipping to 1 ends the follow either way.
  const expected = process.env.TUMWATER_SUPERVISOR_PID ? Number(process.env.TUMWATER_SUPERVISOR_PID) : 4242;
  const parent = { value: expected };
  const cap = captureStdout();
  let done = false;
  try {
    void cmdQuarantine(repo, ["-f"], { ppid: () => parent.value, intervalMs: 5 }).then(() => (done = true));
    for (let i = 0; i < 500 && !cap.out().includes("test/old.test.ts"); i++) await sleep(10);
    assert.ok(cap.out().includes("test/old.test.ts"), "the initial frame prints");
    // An entry that appears shows up in the next repaint.
    writeQuarantine(repo, [old, fresh]);
    for (let i = 0; i < 500 && !cap.out().includes("test/new.test.ts"); i++) await sleep(10);
    assert.ok(cap.out().includes("test/new.test.ts"), "the repaint shows the added entry");
    // One that leaves is gone from the next repaint's frame.
    writeQuarantine(repo, [fresh]);
    for (
      let i = 0;
      i < 500 && lastFrame(cap.out()).includes("test/old.test.ts");
      i++
    )
      await sleep(10);
    assert.ok(!lastFrame(cap.out()).includes("test/old.test.ts"), "the departed entry is gone from the latest frame");
    assert.ok(lastFrame(cap.out()).includes("test/new.test.ts"), "the kept entry still prints");
    assert.equal(done, false, "still following while the parent is alive");
    // The starter exits: the watch sees its pid leave and ends the follow.
    parent.value = 1;
    for (let i = 0; i < 500 && !done; i++) await sleep(10);
    assert.equal(done, true, "the follow ended once the starter exited");
    const before = cap.out();
    writeQuarantine(repo, [old, fresh]);
    await sleep(100);
    assert.equal(cap.out(), before, "nothing printed after the follow ended");
  } finally {
    cap.restore();
  }
  // The follow's --json rival refuses by name.
  const err = await expectFailAsync(() => cmdQuarantine(repo, ["-f", "--json"], { ppid: () => 4242, intervalMs: 5 }));
  assert.match(err, /quarantine --json prints one document; -f\/--follow repaints a live view — drop one of them/);
});

// --- the quarantine's --release, --show and the dashboard twin ---

test("the Check state row's quarantine --release <n>: warning-logging removal and the bug-closure exit rule", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "release wording",
    /read-only except `--release <n>`, which removes the Nth entry the list prints at the user's request, logging a warning, the terminal twin of the dashboard Failures card's Release button \(a confirming second click releases\); otherwise a test leaves the list when its filed bug leaves BUGS.md `## Open`/,
  );
  const repo = await freshRepo();
  const now = Date.now();
  writeQuarantine(repo, [
    { test: "test/old.test.ts", firstSeen: now - 2 * DAY, lastSeen: now - DAY, count: 2, bug: "" },
    { test: "test/new.test.ts", firstSeen: now - DAY, lastSeen: now, count: 1, bug: "" },
  ]);
  // The json acknowledgement names the position and the test it removed.
  const json = await expectOkAsync(() => cmdQuarantine(repo, ["--release", "2", "--json"]));
  assert.deepEqual(JSON.parse(json.stdout), { released: { position: 2, test: "test/new.test.ts" } });
  assert.deepEqual(loadQuarantine(repo).map((entry) => entry.test), ["test/old.test.ts"]);
  // The removal logged a warning under the tumwater source.
  assert.ok(
    warningMessages(repo).some((message) =>
      message.includes("test/new.test.ts released from the flake quarantine at the user's request"),
    ),
    warningMessages(repo).join("\n"),
  );
  // The text twin prints the release line for the remaining entry.
  const out = await expectOkAsync(() => cmdQuarantine(repo, ["--release", "1"]));
  assert.equal(out.stdout.trim(), "released quarantined test 1: test/old.test.ts — the gate no longer excuses it");
  assert.deepEqual(loadQuarantine(repo), []);
  // An out-of-range position names the list's depth and the valid range.
  const range = await expectFailAsync(() => cmdQuarantine(repo, ["--release", "5"]));
  assert.ok(
    range.includes(`no quarantined test at position 5 (flake quarantine holds ${plural(0, "test")})${validPositionRange(0)}`),
    range,
  );
  // The bug-closure exit rule: a test leaves the list when its filed bug leaves `## Open`.
  writeQuarantine(repo, [
    { test: "test/open.test.ts", firstSeen: now - 2 * DAY, lastSeen: now, count: 2, bug: "An open flake (found by the qa role 2026-12-01)" },
    { test: "test/settled.test.ts", firstSeen: now - 3 * DAY, lastSeen: now, count: 1, bug: "A settled flake (found by the qa role 2026-11-01)" },
  ]);
  seedBugFile(repo, [
    "# Bugs",
    "",
    "## Open",
    "",
    "### An open flake (found by the qa role 2026-12-01)",
    "",
    "**Symptom.** It flakes.",
    "",
    "### A settled flake (found by the qa role 2026-11-01)",
    "",
    "**Symptom.** It flaked.",
    "",
    "## Done",
    "",
  ]);
  assert.deepEqual(releaseQuarantine(repo), [], "an open filed bug keeps its test");
  assert.equal(loadQuarantine(repo).length, 2);
  // The bug leaves `## Open`: only that test leaves the list.
  seedBugFile(repo, [
    "# Bugs",
    "",
    "## Open",
    "",
    "### An open flake (found by the qa role 2026-12-01)",
    "",
    "**Symptom.** It flakes.",
    "",
    "## Done",
    "",
    "### A settled flake (found by the qa role 2026-11-01)",
    "",
    "**Symptom.** It flaked.",
    "",
  ]);
  assert.deepEqual(releaseQuarantine(repo), ["test/settled.test.ts"]);
  assert.deepEqual(loadQuarantine(repo).map((entry) => entry.test), ["test/open.test.ts"]);
});

test("the Check state row's quarantine --show <n>: the full entry, its `recurred` line, verbatim tail and conditional json fields", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "quarantine show",
    /`--show <n>` prints the Nth entry as the list numbers it, read-only and in full — the whole test path, first-seen and last-seen ages, flake count, the whole filed bug \(or `not filed`\), a `recurred` entry's recurrence line and, when one is stored, the kept failing output verbatim; it needs no ready repo like the list, and `--show <n> --json` prints that entry's object \(with `tail` and `recurred` present only when the entry carries them\)/,
  );
  const repo = await freshRepo();
  const now = Date.now();
  const tail = "AssertionError: expected 1 to be 2\n    at test/old.test.ts:12:3";
  writeQuarantine(repo, [
    {
      test: "test/old.test.ts",
      firstSeen: now - 2 * DAY,
      lastSeen: now - DAY,
      count: 3,
      bug: "A filed flake (found by the qa role 2026-12-01)",
      tail,
      recurred: true,
    },
    { test: "test/plain.test.ts", firstSeen: now - DAY, lastSeen: now, count: 1, bug: "" },
  ]);
  const out = await quarantineOut(repo, ["--show", "1"]);
  // The whole path, both ages, the count, the whole filed bug, the recurrence line and the
  // kept failing output verbatim.
  assert.equal(out.split("\n")[0], "quarantined test 1: test/old.test.ts");
  assert.ok(
    out.includes(`first seen ${humanAgo(now - 2 * DAY, Date.now())}, last seen ${humanAgo(now - DAY, Date.now())}, ${plural(3, "flake")}`),
    out,
  );
  assert.ok(out.includes("filed: A filed flake (found by the qa role 2026-12-01)"), out);
  assert.ok(out.includes("recurred since its bug last heard of it"), out);
  assert.ok(out.includes(`failing output:\n${tail}`), out);
  // An entry without the fields prints `not filed` and no recurrence line.
  const plain = await quarantineOut(repo, ["--show", "2"]);
  assert.ok(plain.includes("not filed"), plain);
  assert.ok(!plain.includes("recurred"), plain);
  assert.ok(!plain.includes("failing output:"), plain);
  // The json carries `tail` and `recurred` only when the entry carries them.
  const full = JSON.parse(await quarantineOut(repo, ["--show", "1", "--json"])) as Record<string, unknown>;
  assert.equal(full.position, 1);
  assert.equal(full.test, "test/old.test.ts");
  assert.equal(full.bug, "A filed flake (found by the qa role 2026-12-01)");
  assert.equal(full.count, 3);
  assert.equal(full.tail, tail);
  assert.equal(full.recurred, true);
  const bare = JSON.parse(await quarantineOut(repo, ["--show", "2", "--json"])) as Record<string, unknown>;
  assert.ok(!Object.hasOwn(bare, "tail"), "no tail key without a stored tail");
  assert.ok(!Object.hasOwn(bare, "recurred"), "no recurred key without the mark");
  // An out-of-range position names the list's depth.
  const range = await expectFailAsync(() => cmdQuarantine(repo, ["--show", "3"]));
  assert.match(range, /no quarantined test at position 3 \(flake quarantine holds 2 tests\)/);
});

test("the Check state row's quarantine dashboard twin: the Failures card's Release buttons and their routes", () => {
  const row = rowText();
  quotedClaim(
    row,
    "release twin",
    /the terminal twin of the dashboard Failures card's Release button \(a confirming second click releases\)/,
  );
  // The browser side of the release: the button, the arming label of the confirming second
  // click, and the post to the release route.
  assert.ok(GUI_CLIENT_REPORT_VIEWS_JS.includes("data-action='quarantine-release'"));
  assert.ok(GUI_CLIENT_REPORT_VIEWS_JS.includes('rel.textContent = "Click again to release"'));
  assert.ok(GUI_CLIENT_REPORT_VIEWS_JS.includes('postAction("/api/quarantine-release"'));
  // The routes the twins post to / read from sit in the route table.
  const routes = fileUnder(ROOT, "src/gui/gui-routes.ts");
  assert.ok(routes.includes('"POST /api/quarantine-release"'), "the /api/quarantine-release route");
  assert.ok(routes.includes('"GET /api/quarantine-show"'), "the /api/quarantine-show route");
});
