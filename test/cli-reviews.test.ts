import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { initProject } from "../src/init/init.js";
import { readPostReviews } from "../src/review/post-merge-review.js";
import { freshRunnerState, saveRunnerState } from "../src/runner/runner-state.js";
import { eventsLogPath, postReviewPath } from "../src/paths.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { cli } from "./helpers/cli-harness.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";
import { oneLine } from "./helpers/oracles.js";
import { assertFieldListDrift } from "./helpers/field-list-drift.js";
import { helpTopic } from "../src/cli/cli-help.js";

// The `reviews` command: the post-merge review queue, via the CLI — an initialized repo,
// child-process runs, output assertions.

function seed(repo: string): void {
  writeFileDeep(
    postReviewPath(repo),
    JSON.stringify({
      pending: [
        { commit: "a".repeat(40), role: "improve", summary: "tidy the parser" },
        { commit: "b".repeat(40), role: "clean", summary: "rejected", rejected: ["no tests"] },
      ],
    }),
  );
}

test("with no post-review file, reviews prints the empty line and exits 0", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews empty test");
  assert.ok(!fs.existsSync(postReviewPath(repo)), "no post-review file yet");
  const r = await cli(repo, "reviews");
  assert.equal(r.code, 0);
  assert.equal(r.stdout.trim(), "post-merge review queue empty");
});

test("reviews lists each entry in FIFO order with its role, sha, summary and status", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews list test");
  seed(repo);
  const r = await cli(repo, "reviews");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /post-merge review queue \(2 entries\):/);
  assert.ok(r.stdout.indexOf("1. improve") < r.stdout.indexOf("2. clean"), "improve first, FIFO");
  assert.match(r.stdout, /rejected — no tests/);
});

test("reviews prints an entry's waiting age and omits it for an entry without a timestamp", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews age test");
  writeFileDeep(
    postReviewPath(repo),
    JSON.stringify({
      pending: [
        { commit: "a".repeat(40), role: "improve", summary: "tidy the parser", enqueuedAt: Date.now() - 3_600_000 },
        { commit: "b".repeat(40), role: "clean", summary: "rejected", rejected: ["no tests"] },
      ],
    }),
  );
  const r = await cli(repo, "reviews");
  assert.equal(r.code, 0);
  // The enqueued entry prints `1. improve sha · <age> ago · tidy the parser`; the no-timestamp
  // entry prints no age between its sha and its summary.
  assert.match(
    r.stdout,
    new RegExp(`1\\. improve ${'a'.repeat(8)} · \\d+[mhd] ago · tidy the parser`),
  );
  assert.match(r.stdout, new RegExp(`2\\. clean ${'b'.repeat(8)} · rejected · \\[rejected — no tests\\]`));
});

test("reviews reads an older queue file's retired backoff fields away: no bracket, no --json key", async () => {
  // plans/review-as-run.md part 5 retired the per-entry transient backoff (notBeforeMs and
  // consecutiveTransientFailures); parsePostReview stays tolerant on read, so an older file
  // still lists cleanly and the rendered surfaces carry no trace of the retired clock.
  const repo = makeRepo();
  await initProject(repo, "reviews retired backoff test");
  writeFileDeep(
    postReviewPath(repo),
    JSON.stringify({
      pending: [
        { commit: "a".repeat(40), role: "improve", summary: "tidy the parser", notBeforeMs: Date.now() + 600_000, consecutiveTransientFailures: 3 },
      ],
    }),
  );
  const r = await cli(repo, "reviews");
  assert.equal(r.code, 0);
  // The entry renders as a plain waiting row — no provider-failure bracket, no countdown.
  assert.match(r.stdout, new RegExp(`1\\. improve ${'a'.repeat(8)} · tidy the parser`));
  assert.doesNotMatch(r.stdout, /provider failure|retrying in/);

  // --show names no wait and no streak.
  const shown = await cli(repo, "reviews", "--show", "1");
  assert.equal(shown.code, 0);
  assert.doesNotMatch(shown.stdout, /Provider failure|Transient provider failures/);

  // --json keeps its exact shape: the parsed entry's keys, the retired fields not among them.
  const j = await cli(repo, "reviews", "--json");
  assert.equal(j.code, 0);
  const doc = JSON.parse(j.stdout) as { pending: Record<string, unknown>[] };
  assert.deepEqual(Object.keys(doc.pending[0]!), ["position", "commit", "role", "summary"]);
});

test("reviews names a withheld fix's kept finding on the list and carries it unchanged in --json", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews finding test");
  writeFileDeep(
    postReviewPath(repo),
    JSON.stringify({
      pending: [
        // The shape the drain's withheld-fix settle leaves: one failed run, the gate's
        // reason, and the reviewer's kept finding.
        {
          commit: "a".repeat(40), role: "feature", summary: "add the parser", failures: 1,
          lastFailure: "fix pre-check withheld the repair: comment over the width gate",
          finding: ["the new branch skips the width gate"],
        },
        // A rejected entry carrying the same finding prints no finding bracket.
        { commit: "b".repeat(40), role: "clean", summary: "tidy", rejected: ["no tests"], finding: ["no tests"] },
      ],
    }),
  );
  const r = await cli(repo, "reviews");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /\[1 failed review run — last: fix pre-check withheld the repair: comment over the width gate\]/);
  assert.match(r.stdout, /\[reviewer's finding — the new branch skips the width gate\]/);
  // The finding bracket follows the status bracket on the same line, and the rejected row gains
  // no finding text of its own beyond its reasons.
  const line1 = r.stdout.split("\n").find((l) => l.includes("add the parser")) ?? "";
  assert.ok(line1.includes("] · [reviewer's finding —"), line1);
  const line2 = r.stdout.split("\n").find((l) => l.includes("tidy")) ?? "";
  assert.ok(!line2.includes("reviewer's finding"), line2);

  // --json gains no new key: the finding rides as the entry's own array, unsquashed.
  const j = await cli(repo, "reviews", "--json");
  assert.equal(j.code, 0);
  const doc = JSON.parse(j.stdout) as { pending: Record<string, unknown>[] };
  assert.deepEqual(doc.pending[0]!.finding, ["the new branch skips the width gate"]);
  assert.ok(!Object.keys(doc.pending[0]!).includes("findingNote"), "no rendered finding key reaches --json");
});

test("reviews --role keeps only the listed roles' entries under their whole-queue positions", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews role test");
  seed(repo); // improve then clean

  const scoped = await cli(repo, "reviews", "--role", "clean");
  assert.equal(scoped.code, 0);
  assert.match(scoped.stdout, /post-merge review queue \(1 of 2, --role clean\):/);
  assert.match(scoped.stdout, /\n\s+2\. clean/);
  assert.ok(!scoped.stdout.includes("improve"), "only the clean entry prints");

  const nomatch = await cli(repo, "reviews", "--role", "feature");
  assert.equal(nomatch.code, 0);
  assert.match(nomatch.stdout, /no post-merge reviews for feature \(post-merge review queue holds 2\)/);

  const json = await cli(repo, "reviews", "--json", "--role", "clean");
  assert.equal(json.code, 0);
  const doc = JSON.parse(json.stdout) as { pending: { role: string; position: number }[] };
  assert.equal(doc.pending.length, 1);
  assert.equal(doc.pending[0]!.role, "clean");
  assert.equal(doc.pending[0]!.position, 2, "the kept row keeps its whole-queue number, not a renumbered 1");

  const accept = await cli(repo, "reviews", "--accept", "1", "--role", "clean");
  assert.notEqual(accept.code, 0);
  assert.match(accept.stderr, /--role/);
  assert.deepEqual(
    readPostReviews(repo).map((e) => e.role),
    ["improve", "clean"],
    "a refused --role accept changes nothing",
  );
});

test("reviews --status keeps only the listed states under their whole-queue positions", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews status test");
  seed(repo); // improve (waiting) then clean (rejected)

  const rejected = await cli(repo, "reviews", "--status", "rejected");
  assert.equal(rejected.code, 0);
  assert.match(rejected.stdout, /post-merge review queue \(1 of 2, --status rejected\):/);
  assert.match(rejected.stdout, /\n\s+2\. clean/);
  assert.ok(!rejected.stdout.includes("improve"), "only the rejected entry prints");

  const waiting = await cli(repo, "reviews", "--status", "waiting");
  assert.equal(waiting.code, 0);
  assert.match(waiting.stdout, /post-merge review queue \(1 of 2, --status waiting\):/);
  assert.match(waiting.stdout, /\n\s+1\. improve/);
  assert.ok(!waiting.stdout.includes("clean"), "only the waiting entry prints");

  const failing = await cli(repo, "reviews", "--status", "failing");
  assert.equal(failing.code, 0);
  assert.match(failing.stdout, /no post-merge reviews matching --status failing \(post-merge review queue holds 2\)/);

  const composed = await cli(repo, "reviews", "--status", "rejected", "--role", "clean");
  assert.equal(composed.code, 0);
  assert.match(composed.stdout, /post-merge review queue \(1 of 2, --role clean --status rejected\):/);
  assert.match(composed.stdout, /\n\s+2\. clean/);
  assert.ok(!composed.stdout.includes("improve"));

  const json = await cli(repo, "reviews", "--json", "--status", "rejected");
  assert.equal(json.code, 0);
  const doc = JSON.parse(json.stdout) as { pending: { role: string; position: number }[] };
  assert.equal(doc.pending.length, 1);
  assert.equal(doc.pending[0]!.role, "clean");
  assert.equal(doc.pending[0]!.position, 2, "the kept row keeps its whole-queue number, not a renumbered 1");

  const bogus = await cli(repo, "reviews", "--status", "bogus");
  assert.notEqual(bogus.code, 0);
  assert.match(bogus.stderr, /waiting/);
  assert.match(bogus.stderr, /failing/);
  assert.match(bogus.stderr, /rejected/);
  assert.deepEqual(
    readPostReviews(repo).map((e) => e.role),
    ["improve", "clean"],
    "a refused --status value changes nothing",
  );

  const acceptStatus = await cli(repo, "reviews", "--accept", "1", "--status", "rejected");
  assert.notEqual(acceptStatus.code, 0);
  assert.match(acceptStatus.stderr, /--status/);
  assert.deepEqual(
    readPostReviews(repo).map((e) => e.role),
    ["improve", "clean"],
    "a refused --status accept changes nothing",
  );
});

test("reviews --status reviewing lists only the entry a runner is reviewing right now", async () => {
  // The reviewing state rides the runners' persisted state, not the queue file (plans/
  // review-as-run.md part 4/5): the same reviewingRuns scan the status payload reads, so the
  // CLI and the card name the same runner for the same entry.
  const repo = makeRepo();
  await initProject(repo, "reviews reviewing test");
  const shaA = "a".repeat(40);
  writeFileDeep(
    postReviewPath(repo),
    JSON.stringify({
      pending: [
        { commit: shaA, role: "feature", summary: "under review" },
        { commit: "b".repeat(40), role: "clean", summary: "queued next" },
      ],
    }),
  );
  const startedAt = Date.now() - 125_000;
  saveRunnerState(repo, {
    ...freshRunnerState("feature"),
    running: true,
    phase: "review",
    reviewing: shaA,
    lastRunStartedAt: startedAt,
  });
  // The json lists only the entry under review, carrying the runner and the run's start.
  const doc = JSON.parse((await cli(repo, "reviews", "--status", "reviewing", "--json")).stdout) as {
    pending: Array<{ position: number; commit: string; reviewingBy?: { runner: string; startedAt: number } }>;
  };
  assert.equal(doc.pending.length, 1);
  assert.equal(doc.pending[0]!.position, 1);
  assert.equal(doc.pending[0]!.commit, shaA);
  assert.deepEqual(doc.pending[0]!.reviewingBy, { runner: "feature", startedAt });
  // The text list names the runner and the elapsed in the status bracket; the queued entry
  // stays plain.
  const list = (await cli(repo, "reviews")).stdout;
  assert.match(list, /1\. feature aaaaaaaa · under review · \[reviewing — feature [0-9]+[smhd] ago\]/);
  assert.match(list, /2\. clean bbbbbbbb · queued next/);
  assert.doesNotMatch(list, /queued next · \[/);
  // The filter accepts the state beside the others, and a wrong-state filter drops it.
  const both = await cli(repo, "reviews", "--status", "reviewing,waiting");
  assert.equal(both.code, 0);
  assert.match(both.stdout, /post-merge review queue \(2 of 2, --status reviewing,waiting\):/);
  const waitingOnly = await cli(repo, "reviews", "--status", "waiting");
  assert.ok(!waitingOnly.stdout.includes("under review"), "the reviewing entry is not waiting");
  assert.match(waitingOnly.stdout, /queued next/);
});

test("reviews --status refuses an empty, comma-only, or trailing value with the one wording", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews status refusals");
  seed(repo);
  // The wording has three homes that must not drift: the gate's statusFlagSpec missingValue
  // (the trailing token, failed before any environment check), takeValuedFlag's empty-value
  // fail, and parseReviewStatusList's zero-piece fail (splitCommaList drops blanks, so ","
  // parses to no states at all). Each arm must name the same string, and none may fall
  // through to a silent whole-queue read.
  for (const value of ["", ","]) {
    const r = await cli(repo, "reviews", "--status", value);
    assert.notEqual(r.code, 0, `--status ${JSON.stringify(value)} must refuse`);
    assert.match(r.stderr, /reviews --status needs a value/, `--status ${JSON.stringify(value)}`);
  }
  const trailing = await cli(repo, "reviews", "--status");
  assert.notEqual(trailing.code, 0, "a trailing --status must refuse");
  assert.match(trailing.stderr, /reviews --status needs a value/, "trailing --status");
  assert.deepEqual(
    readPostReviews(repo).map((e) => e.role),
    ["improve", "clean"],
    "a refused --status value changes nothing",
  );
});

// `tumwater reviews --grep <text>`: keep only the entries whose role, role label, commit,
// summary, body, a rejection reason or the last failure contains the text, case-insensitively,
// under their whole-queue positions — the text filter beside --role/--status, the missing
// fields (body) and the squashed fields (summary/reasons) the one-line list hides.
function seedGrep(repo: string): void {
  writeFileDeep(
    postReviewPath(repo),
    JSON.stringify({
      pending: [
        { commit: "a".repeat(40), role: "improve", summary: "tidy the parser" },
        { commit: "b".repeat(40), role: "clean", summary: "rework the docs", body: "the parser hangs on CRLF" },
      ],
    }),
  );
}

// A wider queue exercising every searched field and both compositions: entry 2 matches only
// through its body, entry 3 only through a rejection reason, entry 4 only through role/label,
// its commit and its last failure.
function seedGrepFields(repo: string): void {
  writeFileDeep(
    postReviewPath(repo),
    JSON.stringify({
      pending: [
        { commit: "a".repeat(40), role: "improve", summary: "tidy the parser" },
        { commit: "b".repeat(40), role: "clean", summary: "rework the docs", body: "the parser hangs on CRLF" },
        { commit: "c".repeat(40), role: "feature", summary: "add integration tests", rejected: ["a very long rejection reason ".concat("x".repeat(70))] },
        { commit: "d".repeat(40), role: "ci", summary: "pin the runner", failures: 2, lastFailure: "the runner timed out before a verdict ".concat("z".repeat(90)) },
        { commit: "e".repeat(40), role: "coverage", summary: "expand test coverage" },
      ],
    }),
  );
}

test("reviews --grep keeps an entry matching only its body under its whole-queue number", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews grep test");
  seedGrep(repo);
  const before = readPostReviews(repo);

  const r = await cli(repo, "reviews", "--grep", "crlf");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /post-merge review queue \(1 of 2, --grep crlf\):/);
  assert.ok(r.stdout.includes("\n  2. clean " + "b".repeat(8)), r.stdout);
  assert.ok(!r.stdout.includes("improve"), "the non-matching entry's line is absent");
  assert.ok(!r.stdout.includes("tidy the parser"), "the non-matching entry's summary is absent");

  // The same pattern in upper case selects the same entry (case-insensitive match).
  const upper = await cli(repo, "reviews", "--grep", "CRLF");
  assert.equal(upper.code, 0);
  assert.match(upper.stdout, /post-merge review queue \(1 of 2, --grep CRLF\):/);
  assert.ok(upper.stdout.includes("\n  2. clean " + "b".repeat(8)), upper.stdout);
  assert.ok(!upper.stdout.includes("improve"), "the same entry is selected case-insensitively");

  assert.deepEqual(readPostReviews(repo), before, "a grep read changes nothing");
});

test("reviews --grep with no match names the depth and is read-only", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews grep nomatch test");
  seedGrep(repo);
  const before = readPostReviews(repo);
  const r = await cli(repo, "reviews", "--grep", "zzzz");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /no post-merge reviews matching --grep zzzz \(post-merge review queue holds 2\)/);
  assert.deepEqual(readPostReviews(repo), before, "a no-match grep changes nothing");
});

test("a --show or --accept token in --grep's value slot is the pattern, not the mode", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews grep flag-shaped mode test");
  seedGrep(repo);
  const before = fs.readFileSync(postReviewPath(repo), "utf8");
  const show = await cli(repo, "reviews", "--grep", "--show");
  assert.equal(show.code, 0);
  assert.match(show.stdout, /no post-merge reviews matching --grep --show \(post-merge review queue holds 2\)/, "the pattern is text, not the detail mode");
  const accept = await cli(repo, "reviews", "--grep", "--accept");
  assert.equal(accept.code, 0);
  assert.match(accept.stdout, /no post-merge reviews matching --grep --accept \(post-merge review queue holds 2\)/, "the pattern is text, not the accept mode");
  const destructive = await cli(repo, "reviews", "--grep", "--accept", "1");
  assert.equal(destructive.code, 1, "a trailing position is still an unknown argument");
  assert.match(destructive.stderr, /unknown argument: 1/, "the trailing position is refused as an unknown argument, not by the accept branch");
  assert.equal(fs.readFileSync(postReviewPath(repo), "utf8"), before, "the flag-shaped pattern never accepts an entry");
});

test("reviews --grep with no value or an empty value fails with the missing-text wording", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews grep value test");
  seedGrep(repo);
  const file = postReviewPath(repo);
  const before = fs.readFileSync(file);

  const noValue = await cli(repo, "reviews", "--grep");
  assert.notEqual(noValue.code, 0);
  assert.match(noValue.stderr, /reviews --grep needs text \(usage: tumwater reviews --grep \<text\>\)/);
  assert.deepEqual(fs.readFileSync(file), before, "a missing value changes no bytes");

  const empty = await cli(repo, "reviews", "--grep", "");
  assert.notEqual(empty.code, 0);
  assert.match(empty.stderr, /reviews --grep needs text \(usage: tumwater reviews --grep \<text\>\)/);
  assert.deepEqual(fs.readFileSync(file), before, "an empty value changes no bytes");
});

test("reviews --grep matches rejection reasons, last failures, role ids, labels and shas whole", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews grep fields test");
  seedGrepFields(repo);
  const before = readPostReviews(repo);

  // A word past the list's 60-character rejection-reason squash still finds the reason.
  const reason = await cli(repo, "reviews", "--grep", "x".repeat(70));
  assert.equal(reason.code, 0);
  assert.match(reason.stdout, new RegExp(`post-merge review queue \\(1 of 5, --grep ${'x'.repeat(70)}\\):`));
  assert.ok(reason.stdout.includes("\n  3. feature"), reason.stdout);
  assert.ok(!reason.stdout.includes("improve"), "only the long-reason entry prints");

  // A word only in lastFailure selects that entry.
  const last = await cli(repo, "reviews", "--grep", "timed out");
  assert.equal(last.code, 0);
  assert.ok(last.stdout.includes("\n  4. CI"), last.stdout);
  assert.ok(!last.stdout.includes("clean"), "only the last-failure entry prints");

  // The role id and the role label (ci renders as CI) both match.
  const roleId = await cli(repo, "reviews", "--grep", "feature");
  assert.equal(roleId.code, 0);
  assert.ok(roleId.stdout.includes("\n  3. feature"), roleId.stdout);
  assert.ok(!roleId.stdout.includes("coverage"), "only the feature entry prints");
  const roleLabelGrep = await cli(repo, "reviews", "--grep", "CI");
  assert.equal(roleLabelGrep.code, 0);
  assert.ok(roleLabelGrep.stdout.includes("\n  4. CI"), roleLabelGrep.stdout);
  assert.ok(!roleLabelGrep.stdout.includes("coverage"), "the label needle selects the ci entry");

  // The full commit sha matches an entry whose list line shows only 8 characters.
  const sha = await cli(repo, "reviews", "--grep", "d".repeat(40));
  assert.equal(sha.code, 0);
  assert.ok(sha.stdout.includes("\n  4. CI"), sha.stdout);
  assert.ok(!sha.stdout.includes("coverage"), "the whole sha selects only its entry");

  assert.deepEqual(readPostReviews(repo), before, "the grep reads change nothing");
});

test("reviews --grep composes with --status, --role and --json", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews grep compose test");
  seedGrepFields(repo);
  const before = readPostReviews(repo);

  // --grep --status keeps only rejected matches; the header names every clause in order.
  const status = await cli(repo, "reviews", "--grep", "rejection", "--status", "rejected");
  assert.equal(status.code, 0);
  assert.match(status.stdout, /post-merge review queue \(1 of 5, --status rejected --grep rejection\):/);
  assert.ok(status.stdout.includes("\n  3. feature"), status.stdout);
  assert.ok(!status.stdout.includes("timed out"), "the failing entry is kept only by grep, not by state");

  // --role <id> --grep keeps only that role's matches under their whole-queue numbers.
  const role = await cli(repo, "reviews", "--role", "clean", "--grep", "crlf");
  assert.equal(role.code, 0);
  assert.match(role.stdout, /post-merge review queue \(1 of 5, --role clean --grep crlf\):/);
  assert.ok(role.stdout.includes("\n  2. clean"), role.stdout);

  // A no-match with another filter active names every clause.
  const none = await cli(repo, "reviews", "--grep", "zzz", "--status", "rejected");
  assert.equal(none.code, 0);
  assert.match(none.stdout, /no post-merge reviews matching --status rejected --grep zzz \(post-merge review queue holds 5\)/);

  // --json prints only the kept entries in queue order, each under its whole-queue number.
  const json = await cli(repo, "reviews", "--json", "--grep", "crlf");
  assert.equal(json.code, 0);
  const doc = JSON.parse(json.stdout) as { pending: { role: string; position: number }[] };
  assert.deepEqual(doc.pending.map((p) => p.role), ["clean"], "the JSON document holds only the kept entry");
  assert.equal(doc.pending[0]!.position, 2, "the grep-kept row keeps its whole-queue number, not a renumbered 1");

  assert.deepEqual(readPostReviews(repo), before, "the composed grep reads change nothing");
});

test("reviews --show and --accept refuse a --grep beside them by naming the flag", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews grep refusal test");
  seedGrepFields(repo);
  const file = postReviewPath(repo);
  const before = fs.readFileSync(file);

  const show = await cli(repo, "reviews", "--show", "2", "--grep", "crlf");
  assert.equal(show.code, 1, "--grep beside --show is refused");
  assert.ok(show.stderr.includes("--grep"), "the show refusal names --grep");
  assert.deepEqual(fs.readFileSync(file), before, "a refused show changes no bytes");

  const accept = await cli(repo, "reviews", "--accept", "2", "--grep", "crlf");
  assert.equal(accept.code, 1, "--grep beside --accept is refused");
  assert.ok(accept.stderr.includes("--grep"), "the accept refusal names --grep");
  assert.deepEqual(fs.readFileSync(file), before, "a refused accept changes no bytes");
});

test("reviews --json prints the normalized pending list", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews json test");
  seed(repo);
  const r = await cli(repo, "reviews", "--json");
  assert.equal(r.code, 0);
  const doc = JSON.parse(r.stdout) as { pending: { position: number; commit: string; role: string; summary: string; rejected?: string[] }[] };
  assert.equal(doc.pending.length, 2);
  // Each row carries its 1-based whole-queue position, in FIFO order — the number the list
  // prints and --show/--accept address.
  assert.deepEqual(doc.pending.map((p) => p.position), [1, 2]);
  assert.deepEqual(
    doc.pending.map((p) => [p.role, p.rejected]),
    [
      ["improve", undefined],
      ["clean", ["no tests"]],
    ],
  );
  assert.equal(doc.pending[0]!.commit, "a".repeat(40));
  assert.equal(doc.pending[0]!.summary, "tidy the parser");
});

test("a torn entry is dropped but the rest render", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews torn test");
  writeFileDeep(
    postReviewPath(repo),
    JSON.stringify({ pending: [{ commit: 7 }, { commit: "c".repeat(40), role: "feature", summary: "ok" }] }),
  );
  const r = await cli(repo, "reviews");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /1\. feature/);
  assert.ok(!r.stdout.includes("7"), "the torn entry is dropped");
});

test("reviews --bogus exits nonzero naming the flag", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews flag test");
  const r = await cli(repo, "reviews", "--bogus");
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /--bogus/);
});

test("reviews is read-only: readPostReviews reads back the same entries", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews readonly test");
  seed(repo);
  const before = readPostReviews(repo);
  await cli(repo, "reviews");
  const after = readPostReviews(repo);
  assert.deepEqual(after, before);
  assert.equal(after.length, 2);
});

function seedAccept(repo: string): void {
  writeFileDeep(
    postReviewPath(repo),
    JSON.stringify({
      pending: [
        { commit: "a".repeat(40), role: "improve", summary: "tidy the parser" },
        { commit: "b".repeat(40), role: "clean", summary: "rework the docs" },
        { commit: "c".repeat(40), role: "coverage", summary: "add integration tests" },
      ],
    }),
  );
}

test("reviews --accept <n> removes the entry and prints the accepted line", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews accept test");
  seedAccept(repo);
  const r = await cli(repo, "reviews", "--accept", "2");
  assert.equal(r.code, 0);
  assert.match(
    r.stdout,
    new RegExp(`accepted post-merge review entry 2 unreviewed: clean ${"b".repeat(8)} — rework the docs`),
  );
  assert.deepEqual(
    readPostReviews(repo).map((e) => e.role),
    ["improve", "coverage"],
    "the accepted entry is gone, the others keep order",
  );
});

test("reviews --accept <n> --json prints the accepted object", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews accept json test");
  seedAccept(repo);
  const r = await cli(repo, "reviews", "--accept", "2", "--json");
  assert.equal(r.code, 0);
  const doc = JSON.parse(r.stdout) as { accepted: { role: string; commit: string; summary: string } };
  assert.deepEqual(doc.accepted, {
    role: "clean",
    commit: "b".repeat(40),
    summary: "rework the docs",
  });
});

// The reviews topic's two --json brace lists — the plain stanza's `{ pending: [...] }`
// list and the accept ack's `{role, commit, summary}` inner list — are the contract a
// script reads when it drains the queue as data. The whole-object deepEquals above
// behavior-pin the payload values, but nothing tied the lists to the payloads' keys: a key
// added to or renamed in a reviews payload without the stanza's list growing ships silent
// on the help side, the drift class the init/questions, bug/plan, backlog, history-summary,
// prompt, role, notify and operator-acks keys-only checks were built to stop. The --show
// object and the --requeue-dropped counts carry no brace list in their stanzas, so the two
// lists below are the topic's whole check. The sayJson emitters in
// src/cli/cli-review-commands.ts are module-private, so each payload is measured through a
// cli() run on a fresh fixture repo, in the help's stanza order.

/** The reviews topic's two --json brace lists' keys in stanza order: each token keeps its
 * leading identifier, so `{ pending: [...] }` yields `pending` and the accept ack's inner
 * `{role, commit, summary}` yields its three keys. A stanza rewording that breaks the
 * extraction fails the count loudly, never passing silently. */
function reviewsHelpFieldLists(topic: string): [string[], string[]] {
  const found = oneLine(topic).match(/\{[^{}]*\}/g) ?? [];
  assert.ok(
    found.length === 2,
    `the reviews topic carries ${found.length} brace lists, expected exactly two`,
  );
  const [pendingList, acceptedList] = found as [string, string];
  const keys = (list: string): string[] =>
    list
      .replace(/[{}]/g, "")
      .split(",")
      .map((token) => token.trim().split(":")[0]!.trim())
      .filter((key) => key.length > 0);
  return [keys(pendingList), keys(acceptedList)];
}

/** The init check's drift message, naming the list whose keys moved. */
function assertReviewsFields(helpFields: string[], codeFields: string[], surface: string): void {
  assertFieldListDrift(
    `reviews help's ${surface}`,
    "the measured payload's keys",
    helpFields,
    codeFields,
  );
}

test("reviews help's two --json brace lists deepEqual the measured payloads' keys", async () => {
  const topic = helpTopic("reviews");
  assert.ok(topic, "the reviews help topic is missing");
  const [pendingList, acceptedList] = reviewsHelpFieldLists(topic);

  const repo = makeRepo();
  await initProject(repo, "reviews keys test");
  seed(repo);
  const list = await cli(repo, "reviews", "--json");
  assert.equal(list.code, 0);
  assertReviewsFields(
    pendingList,
    Object.keys(JSON.parse(list.stdout) as Record<string, unknown>),
    "plain stanza's pending list",
  );

  const ack = await cli(repo, "reviews", "--accept", "2", "--json");
  assert.equal(ack.code, 0);
  const doc = JSON.parse(ack.stdout) as { accepted: Record<string, unknown> };
  assertReviewsFields(
    acceptedList,
    Object.keys(doc.accepted),
    "--accept ack's accepted object",
  );
});

test("reviews --accept failures leave the file unchanged", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews accept fail test");
  seedAccept(repo);
  const before = readPostReviews(repo);

  const noPos = await cli(repo, "reviews", "--accept");
  assert.notEqual(noPos.code, 0);
  assert.match(noPos.stderr, /--accept needs a position number/);
  assert.deepEqual(readPostReviews(repo), before, "missing position changes no file");

  const outOfRange = await cli(repo, "reviews", "--accept", "9");
  assert.notEqual(outOfRange.code, 0);
  assert.match(outOfRange.stderr, /no post-merge review at position 9 \(post-merge review queue holds 3\) — valid: 1-3/);
  assert.deepEqual(readPostReviews(repo), before, "out-of-range changes no file");

  const bogus = await cli(repo, "reviews", "--accept", "1", "--bogus");
  assert.notEqual(bogus.code, 0);
  assert.match(bogus.stderr, /--bogus/);
  assert.deepEqual(readPostReviews(repo), before, "unknown flag changes no file");
});

test("reviews --accept <n> -f is refused — the destructive branch keeps its own flag gate", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews accept follow test");
  seed(repo);
  const before = readPostReviews(repo);
  const r = await cli(repo, "reviews", "--accept", "1", "-f");
  assert.equal(r.code, 1, "-f beside --accept is refused, not followed");
  assert.ok(r.stderr.includes("-f"), "the refusal names the -f flag");
  assert.deepEqual(readPostReviews(repo), before, "the destructive branch was not run");
});

test("reviews --accept retires a rejected entry like any pending one", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews accept reject test");
  seed(repo); // position 2 is clean, rejected
  const r = await cli(repo, "reviews", "--accept", "2");
  assert.equal(r.code, 0);
  assert.match(
    r.stdout,
    new RegExp(`accepted post-merge review entry 2 unreviewed: clean ${'b'.repeat(8)} — rejected`),
  );
  assert.deepEqual(
    readPostReviews(repo).map((e) => e.role),
    ["improve"],
    "the rejected entry is retired like any pending one",
  );
});

// `tumwater reviews --show <n>`: the read-only one-entry detail view — the Nth entry as the
// list numbers it, with the fields the list squashes to 60/80 characters or never prints.
function seedShow(repo: string): void {
  writeFileDeep(
    postReviewPath(repo),
    JSON.stringify({
      pending: [
        {
          commit: "a".repeat(40),
          role: "improve",
          summary: "tidy the parser",
          body: "first line\nsecond line",
          rejected: ["no tests", "missing docs"],
        },
        {
          commit: "b".repeat(40),
          role: "clean",
          summary: "rework the whole module boundary ".concat("y".repeat(80)),
          rejected: ["a very long rejection reason ".concat("x".repeat(70))],
        },
        {
          commit: "c".repeat(40),
          role: "coverage",
          summary: "flaky review runs",
          failures: 2,
          lastFailure: "the review runner timed out before a verdict ".concat("z".repeat(90)),
          fixed: "f".repeat(40),
        },
      ],
    }),
  );
}

test("reviews --show <n> prints the Nth entry in full and the list still squashes", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews show test");
  seedShow(repo);

  const shown = await cli(repo, "reviews", "--show", "2");
  assert.equal(shown.code, 0);
  // Header names position 2, the role, the short commit and the whole summary.
  assert.ok(shown.stdout.startsWith(`post-merge review 2: clean ${'b'.repeat(8)} — rework the whole module boundary `), shown.stdout);
  // The over-60-character rejection reason prints whole under its block.
  assert.ok(shown.stdout.includes(`- a very long rejection reason ${'x'.repeat(70)}`), shown.stdout);
  // The body entry prints its whole multi-line body.
  const bodyView = await cli(repo, "reviews", "--show", "1");
  assert.ok(bodyView.stdout.includes("Body:\nfirst line\nsecond line"), bodyView.stdout);
  // The failing entry prints the count and the over-80-character last failure whole, and its
  // repair sha.
  const failingView = await cli(repo, "reviews", "--show", "3");
  assert.ok(failingView.stdout.includes(`Failed review runs: 2\nLast failure: the review runner timed out before a verdict `), failingView.stdout);
  assert.ok(failingView.stdout.includes(`Fixed in: ${'f'.repeat(8)}`), failingView.stdout);

  // The same entries' one-line list still squashes the summary and the reason.
  const list = await cli(repo, "reviews");
  assert.equal(list.code, 0);
  assert.match(list.stdout, new RegExp(`2\. clean ${'b'.repeat(8)} · rework the whole module`));
  assert.ok(!list.stdout.includes("x".repeat(70)), "the list keeps the 60-char reason squash");
  assert.ok(!list.stdout.includes("z".repeat(90)), "the list keeps the 80-char last-failure squash");
});

test("reviews --show <n> --json prints the same normalized entry the list's pending array carries", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews show json test");
  seedShow(repo);
  const show = await cli(repo, "reviews", "--show", "2", "--json");
  assert.equal(show.code, 0);
  const list = await cli(repo, "reviews", "--json");
  assert.equal(list.code, 0);
  const doc = JSON.parse(list.stdout) as { pending: unknown[] };
  assert.deepEqual(JSON.parse(show.stdout), doc.pending[1]);
  // The full reason and summary are present unsquashed, and there is no header text.
  const parsed = JSON.parse(show.stdout) as { position: number; summary: string; rejected: string[] };
  assert.equal(parsed.position, 2, "the show JSON carries the number it was addressed by");
  assert.ok(parsed.summary.startsWith("rework the whole module boundary "), show.stdout);
  assert.ok(parsed.rejected[0]!.startsWith("a very long rejection reason "), show.stdout);
  assert.ok(!show.stdout.includes("post-merge review 2"), "--json prints no header text");
});

test("reviews --show failures leave the queue file's bytes unchanged", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews show fail test");
  seedShow(repo);
  const file = postReviewPath(repo);
  const before = fs.readFileSync(file);

  // Shown entries, an out-of-range position and a refused flag all leave the file untouched.
  const shown = await cli(repo, "reviews", "--show", "1");
  assert.equal(shown.code, 0);
  assert.deepEqual(fs.readFileSync(file), before, "a shown entry changes no bytes");

  const outOfRange = await cli(repo, "reviews", "--show", "9");
  assert.notEqual(outOfRange.code, 0);
  assert.match(outOfRange.stderr, /no post-merge review at position 9 \(post-merge review queue holds 3\) — valid: 1-3/);
  assert.deepEqual(fs.readFileSync(file), before, "an out-of-range position changes no bytes");

  const bogus = await cli(repo, "reviews", "--show", "1", "--bogus");
  assert.notEqual(bogus.code, 0);
  assert.match(bogus.stderr, /--bogus/);
  assert.deepEqual(fs.readFileSync(file), before, "a refused flag changes no bytes");
});

test("reviews --show refuses --accept, -f, --role and --status by name", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews show refusal test");
  seedShow(repo);
  const before = fs.readFileSync(postReviewPath(repo));

  for (const extra of [["--accept", "1"], ["-f"], ["--role", "clean"], ["--status", "rejected"]]) {
    const r = await cli(repo, "reviews", "--show", "2", ...extra);
    assert.equal(r.code, 1, `${extra.join(" ")} beside --show is refused`);
    assert.ok(r.stderr.includes(extra[0]!), `the refusal names ${extra[0]}`);
  }
  assert.deepEqual(fs.readFileSync(postReviewPath(repo)), before, "a refused --show invocation changes no bytes");
});

test("reviews --show fails on a missing, zero or non-integer position", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews show position test");
  seedShow(repo);
  const before = fs.readFileSync(postReviewPath(repo));

  const missing = await cli(repo, "reviews", "--show");
  assert.notEqual(missing.code, 0);
  assert.match(missing.stderr, /--show needs a position number \(e\.g\. `--show 2`\)/);
  assert.deepEqual(fs.readFileSync(postReviewPath(repo)), before, "a missing position changes no bytes");

  const zero = await cli(repo, "reviews", "--show", "0");
  assert.notEqual(zero.code, 0);
  assert.match(zero.stderr, /--show needs a positive integer/);

  const nonInt = await cli(repo, "reviews", "--show", "abc");
  assert.notEqual(nonInt.code, 0);
  assert.match(nonInt.stderr, /--show needs a positive integer/);
});

test("reviews --show on an empty queue reports position 1 with a depth of 0", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews show empty test");
  const r = await cli(repo, "reviews", "--show", "1");
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /no post-merge review at position 1 \(post-merge review queue holds 0\)/);
  assert.doesNotMatch(r.stderr, /valid: 1-/, "an empty queue names no range");
});

test("reviews --accept refuses a fixed (already-merged-repair) entry without writing", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews accept fixed test");
  writeFileDeep(
    postReviewPath(repo),
    JSON.stringify({
      pending: [
        { commit: "a".repeat(40), role: "improve", summary: "tidy the parser" },
        { commit: "b".repeat(40), role: "clean", summary: "rework the docs", fixed: "c".repeat(40) },
      ],
    }),
  );
  const before = fs.readFileSync(postReviewPath(repo), "utf8");

  // Prose: exit 1, the settled wording, queue bytes unchanged.
  const r = await cli(repo, "reviews", "--accept", "2");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /post-merge review 2 already merged its fix on main — nothing to accept/);
  assert.equal(fs.readFileSync(postReviewPath(repo), "utf8"), before, "settled leaves the queue byte-identical");

  // --json: exit 1, empty stdout, the same refusal on stderr, bytes unchanged.
  const j = await cli(repo, "reviews", "--accept", "2", "--json");
  assert.equal(j.code, 1);
  assert.equal(j.stdout, "");
  assert.match(j.stderr, /already merged its fix on main — nothing to accept/);
  assert.equal(fs.readFileSync(postReviewPath(repo), "utf8"), before);
});

test("reviews --accept --expect-commit refuses a drifted position without writing or warning", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews expect-commit mismatch test");
  seedAccept(repo);
  const before = fs.readFileSync(postReviewPath(repo), "utf8");

  const r = await cli(repo, "reviews", "--accept", "1", "--expect-commit", "b".repeat(40));
  assert.equal(r.code, 1);
  assert.equal(
    r.stderr.trim(),
    `tumwater: post-merge review 1 is now improve ${"a".repeat(8)} — the list changed since you read it; nothing changed`,
  );
  assert.equal(fs.readFileSync(postReviewPath(repo), "utf8"), before, "the queue is byte-identical");
  assert.ok(!fs.existsSync(eventsLogPath(repo)), "a mismatched accept logs no warning");
});

test("reviews --accept --expect-commit accepts the pinned commit from its short sha or full commit, any case", async () => {
  const short = makeRepo();
  await initProject(short, "reviews expect-commit short test");
  seedAccept(short);
  const upper = await cli(short, "reviews", "--accept", "2", "--expect-commit", "B".repeat(8));
  assert.equal(upper.code, 0);
  assert.match(
    upper.stdout,
    new RegExp(`accepted post-merge review entry 2 unreviewed: clean ${"b".repeat(8)} — rework the docs`),
  );
  assert.deepEqual(
    readPostReviews(short).map((e) => e.role),
    ["improve", "coverage"],
  );

  const full = makeRepo();
  await initProject(full, "reviews expect-commit full test");
  seedAccept(full);
  const lower = await cli(full, "reviews", "--accept", "1", "--expect-commit", "a".repeat(40));
  assert.equal(lower.code, 0);
  assert.match(
    lower.stdout,
    new RegExp(`accepted post-merge review entry 1 unreviewed: improve ${"a".repeat(8)} — tidy the parser`),
  );
  assert.deepEqual(
    readPostReviews(full).map((e) => e.role),
    ["clean", "coverage"],
  );
});

test("reviews --accept --expect-commit refusals: missing, empty, repeated, flag-shaped, equals and read-only forms", async () => {
  const repo = makeRepo();
  await initProject(repo, "reviews expect-commit refusals test");
  seedAccept(repo);
  const before = fs.readFileSync(postReviewPath(repo), "utf8");
  const cases: { args: string[]; pattern: RegExp }[] = [
    { args: ["--accept", "1", "--expect-commit"], pattern: /--expect-commit needs a commit/ },
    { args: ["--accept", "1", "--expect-commit", ""], pattern: /--expect-commit needs a commit/ },
    { args: ["--accept", "1", "--expect-commit", "a", "--expect-commit", "b"], pattern: /--expect-commit may only be given once/ },
    { args: ["--accept", "1", "--expect-commit", "--json"], pattern: /--expect-commit needs a value \(the next token "--json" is a flag, not a value\)/ },
    { args: ["--accept", "1", "--expect-commit=a"], pattern: /--expect-commit=a is not accepted — give the value as a separate token/ },
    { args: ["--expect-commit", "a"], pattern: /--expect-commit/ },
    { args: ["--show", "1", "--expect-commit", "a"], pattern: /--expect-commit/ },
    { args: ["--requeue-dropped", "--since", "2026-12-22", "--expect-commit", "a"], pattern: /--expect-commit/ },
  ];
  for (const { args, pattern } of cases) {
    const r = await cli(repo, "reviews", ...args);
    assert.equal(r.code, 1, args.join(" "));
    assert.match(r.stderr, pattern, args.join(" "));
    assert.equal(fs.readFileSync(postReviewPath(repo), "utf8"), before, `${args.join(" ")} changes nothing`);
  }
});
