// Pins docs/cli.md's "Audit" table row's `tumwater report` day/team-form outcome-tally
// claims — cut-off runs, self-check-reverted runs, high-friction runs, compactions and their
// checkpoint-driven
// share, image reroutes, merge failures by reason, deferred runs by reason, GitHub-issues
// mirror outcomes and the fixed bugs' Validation gaps — to the code that emits them, so a
// changed tally label, zero-means-absent rule, line ordering or team-only scoping breaks a
// named case instead of silently stale-ing the doc. Part 4/6 of the Audit row pin — the
// siblings take the row's invocation and check list, the doctor repair flags, the usage-and-
// cost core, the model-qualified tallies and totals, and the scoped/windowed forms in their
// own files.
// Measured 2026-12-13 against: pushReportFrictionLines/pushReportDeferralLines/
// pushReportMergeLines/pushReportGithubIssueLines/pushReportTail and
// rankedRoleLine/rankedRoleMap/rankedBy/pushRankedRoleLine/pushPresentRankedLine in
// src/report/report-render.ts (the labels, the zero-means-absent vs always-print rules, the
// team-only gates and the checkpoint line's adjacency to the compactions line);
// foldRunOutcomes/foldRunUsage/foldImageReroute/foldDeferred/foldGithubIssues/
// foldMergeOutcome in src/report/report-usage-fold.ts (the cutOff/selfCheckReverted/highFriction
// boolean
// reads, the compactions/checkpointCompactions sums, the reason and outcome buckets and the
// merge-failure result fallback); applyValidationGaps in src/report/report-data.ts over
// fixedBugEntries/completionDate/FIXED_DATE_RE in src/backlog/backlog.ts and
// validationGapTag in src/backlog/backlog-md.ts (the window-gated, team-only tag tally); the
// report shapes in src/report/report-types.ts. The fixtures are test/fixtures/repo-fixtures.ts's
// makeRepo/writeBacklogFile with the events test/fixtures/log-fixtures.ts's writeEvents seeds
// into them. Every expected value is derived from the fixture's own events or the row text,
// never from the emitter's own output. The writer-side rules these lines read are already
// pinned without the doc by test/report-cli.test.ts, test/report.test.ts,
// test/report-data.test.ts, test/run-usage.test.ts and test/pi-parser.test.ts (the pi-only
// checkpoint origin: the claude parser names no origin, so a claude compaction never carries
// `checkpointCompactions`); this file pins the doc's claims about the same emitters. Tests
// only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import { cmdReport } from "../src/report/report.js";
import { runInCliIo, type CliIo } from "../src/terminal.js";
import { writeEvents } from "./fixtures/log-fixtures.js";
import { makeRepo, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { cliDocRowText, quotedClaim } from "./helpers/doc-claims.js";
import { todayTs, dayKey, HOUR } from "./helpers/oracles.js";

const MIN = 60_000;

/** The "Audit" table row with its whitespace collapsed — every claim below reads it. */
function auditRow(): string {
  return cliDocRowText("Audit");
}

/** Drive cmdReport inside a runInCliIo capture: the stdout text the CLI prints and the exit
 * code. The day forms never fail on a fixture repo, so the code stays 0 in every case below —
 * the capture keeps the seam honest. */
async function reportRun(root: string, args: string[]): Promise<{ out: string; code: number }> {
  let out = "";
  const io: CliIo = { cwd: root, out: (text) => void (out += text), err: () => {} };
  let code = 0;
  try {
    await runInCliIo(io, () => cmdReport(root, args));
  } catch (e) {
    code = (e as { code?: number }).code ?? 1;
  }
  return { out, code };
}

/** One report line by its bold label, or undefined when the window printed no such line —
 * the zero-means-absent rule's read side: a label the emitter dropped reads undefined. */
function lineOf(out: string, label: string): string | undefined {
  return out.split("\n").find((l) => l.startsWith(`**${label}:**`));
}

/** One fixture event: the writer's role id rides the legacy `loop` field the reader maps to
 * `source` (the same shape report-cli.test.ts seeds), stamped `ts`. */
function ev(ts: number, role: string, rest: Record<string, unknown>): Record<string, unknown> {
  return { ts, loop: role, ...rest }; // retired-name-ok: legacy event field in a fixture
}

/** The local-day key `n` days before today, from raw date parts (the oracles' rule). */
function daysAgoKey(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return dayKey(d.getTime());
}

// ---- the run-outcome tallies ----

test("the row's cut-off runs: each run_end whose cutOff is true, counted per role, no line when none", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the cut-off runs tally",
    /cut-off runs \(each `run_end` whose `cutOff` is true — a run truncated at its model's context ceiling — counted per role; a day or window with none prints no line\)/,
  );
  const root = makeRepo();
  // Two feature runs truncated at the model's context ceiling, one bugfix run truncated, and a
  // qa run that completed — the ceiling-free run_end contributes no key.
  writeEvents(root, [
    ev(todayTs(3 * HOUR), "feature", { type: "run_end", run: 1, result: "changed", cutOff: true }),
    ev(todayTs(2 * HOUR), "feature", { type: "run_end", run: 2, result: "changed", cutOff: true }),
    ev(todayTs(HOUR), "bugfix", { type: "run_end", run: 1, result: "changed", cutOff: true }),
    ev(todayTs(40 * MIN), "qa", { type: "run_end", run: 1, result: "changed" }),
  ]);
  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(team.code, 0);
  assert.equal(
    lineOf(team.out, "Cut-off runs by role"),
    "**Cut-off runs by role:** feature — 2 · bugfix — 1",
    "the cut-off line no longer counts each cutOff run_end under its role, count desc",
  );

  // A window with no cut-off run prints no line at all — zero means absent, not "-".
  const quiet = makeRepo();
  writeEvents(quiet, [ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed" })]);
  const quietOut = (await reportRun(quiet, ["--days", "2"])).out;
  assert.equal(lineOf(quietOut, "Cut-off runs by role"), undefined, "a ceiling-free window still prints the line");
});

test("the row's self-check-reverted runs: as `Self-check reverted runs by role`, no line when none, the run still counting in `Runs by role`", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the self-check-reverted runs tally",
    /self-check-reverted runs \(each `run_end` whose `selfCheckReverted` is true — a pre-queue self-check's one-turn revert — counted per role as `Self-check reverted runs by role`; a day or window with none prints no line, and the run still counts in `Runs by role`\)/,
  );
  const root = makeRepo();
  // Both of feature's runs ended no_change flagged selfCheckReverted — the pre-queue self-check's
  // one-turn revert left the worktree clean (run-stage.ts's shape) — and bugfix's run did not.
  writeEvents(root, [
    ev(todayTs(3 * HOUR), "feature", { type: "run_end", run: 1, result: "no_change", selfCheckReverted: true }),
    ev(todayTs(2 * HOUR), "feature", { type: "run_end", run: 2, result: "no_change", selfCheckReverted: true }),
    ev(todayTs(HOUR), "bugfix", { type: "run_end", run: 1, result: "changed" }),
  ]);
  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(team.code, 0);
  assert.equal(
    lineOf(team.out, "Self-check reverted runs by role"),
    "**Self-check reverted runs by role:** feature — 2",
    "the reverted-runs line no longer counts each selfCheckReverted run_end under its role",
  );
  assert.equal(
    lineOf(team.out, "Runs by role"),
    "**Runs by role:** feature — 2 · bugfix — 1",
    "a reverted run no longer counts in Runs by role",
  );

  // A window with no reverted run prints no line at all.
  const quiet = makeRepo();
  writeEvents(quiet, [ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed" })]);
  const quietOut = (await reportRun(quiet, ["--days", "2"])).out;
  assert.equal(lineOf(quietOut, "Self-check reverted runs by role"), undefined, "a revert-free window still prints the line");
});

test("the row's high-friction runs: as `High-friction runs by role`, no line when none", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the high-friction runs tally",
    /high-friction runs \(each `run_end` whose `highFriction` is true — a changed run that burned past both thrash thresholds, turns and wall clock — counted per role as `High-friction runs by role`; a day or window with none prints no line\)/,
  );
  const root = makeRepo();
  // Two feature runs flagged high-friction and one bugfix run, while qa's run carried no flag
  // (the shape a routine run_end writes — the emitter omits the field when false).
  writeEvents(root, [
    ev(todayTs(3 * HOUR), "feature", { type: "run_end", run: 1, result: "changed", highFriction: true }),
    ev(todayTs(2 * HOUR), "feature", { type: "run_end", run: 2, result: "changed", highFriction: true }),
    ev(todayTs(HOUR), "bugfix", { type: "run_end", run: 1, result: "changed", highFriction: true }),
    ev(todayTs(40 * MIN), "qa", { type: "run_end", run: 1, result: "changed" }),
  ]);
  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(team.code, 0);
  assert.equal(
    lineOf(team.out, "High-friction runs by role"),
    "**High-friction runs by role:** feature — 2 · bugfix — 1",
    "the high-friction line no longer counts each highFriction run_end under its role, count desc",
  );

  // A window with no high-friction run prints no line at all — zero means absent, not "-".
  const quiet = makeRepo();
  writeEvents(quiet, [ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed" })]);
  const quietOut = (await reportRun(quiet, ["--days", "2"])).out;
  assert.equal(lineOf(quietOut, "High-friction runs by role"), undefined, "a friction-free window still prints the line");
});

test("the row's compactions: summed from each run_end's compactions count, no line when none", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the compactions tally",
    /compactions \(how many times each role's session was rewritten mid-run, summed from each `run_end`'s `compactions` count — a completed pi compaction or a checkpoint's boundary-draft compaction entry; a day or window with none prints no line\)/,
  );
  const root = makeRepo();
  // feature compacted once on each of two runs — the count sums per role — clean once, and
  // bugfix's run reported no compactions field at all (the shape an older build wrote).
  writeEvents(root, [
    ev(todayTs(3 * HOUR), "feature", { type: "run_end", run: 1, result: "changed", compactions: 1 }),
    ev(todayTs(2 * HOUR), "feature", { type: "run_end", run: 2, result: "changed", compactions: 1 }),
    ev(todayTs(HOUR), "clean", { type: "run_end", run: 1, result: "changed", compactions: 1 }),
    ev(todayTs(40 * MIN), "bugfix", { type: "run_end", run: 1, result: "changed" }),
  ]);
  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(team.code, 0);
  assert.equal(
    lineOf(team.out, "Compactions by role"),
    "**Compactions by role:** feature — 2 · clean — 1",
    "the compactions line no longer sums each role's run_end compactions counts",
  );

  // A window with no compactions prints no line at all.
  const quiet = makeRepo();
  writeEvents(quiet, [ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed" })]);
  const quietOut = (await reportRun(quiet, ["--days", "2"])).out;
  assert.equal(lineOf(quietOut, "Compactions by role"), undefined, "a compaction-free window still prints the line");
});

test("the row's checkpoint compactions: the share printed directly after the compactions line, no line when all automatic", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the checkpoint compactions tally",
    /the checkpoint-driven share of those rewrites as `Checkpoint compactions by role` \(how many of them the operator's own checkpoints drove, summed from each `run_end`'s `checkpointCompactions` count — pi backend only, since a claude compaction names no origin — printed directly after the compactions line, and a day or window whose compactions were all automatic prints no line\)/,
  );
  const root = makeRepo();
  // feature's run drove one checkpoint compaction of two; clean's run's one compaction was
  // automatic — the field a claude run never names (its parser names no origin, so the run
  // keeps the compaction in the total and out of the share).
  writeEvents(root, [
    ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed", compactions: 2, checkpointCompactions: 1 }),
    ev(todayTs(40 * MIN), "clean", { type: "run_end", run: 1, result: "changed", compactions: 1 }),
  ]);
  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(team.code, 0);
  assert.equal(lineOf(team.out, "Compactions by role"), "**Compactions by role:** feature — 2 · clean — 1");
  assert.equal(
    lineOf(team.out, "Checkpoint compactions by role"),
    "**Checkpoint compactions by role:** feature — 1",
    "the share line no longer names only the roles with checkpointCompactions",
  );
  // The share prints on the line directly after the total — the pair's ordering, the row's claim.
  const lines = team.out.split("\n");
  const totalIdx = lines.findIndex((l) => l.startsWith("**Compactions by role:**"));
  assert.ok(
    lines[totalIdx + 1]?.startsWith("**Checkpoint compactions by role:**"),
    "the share line moved off the line directly after the total",
  );

  // A window whose compactions were all automatic keeps the total and drops the share line.
  const automatic = makeRepo();
  writeEvents(automatic, [
    ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed", compactions: 1 }),
  ]);
  const automaticOut = (await reportRun(automatic, ["--days", "2"])).out;
  assert.equal(lineOf(automaticOut, "Compactions by role"), "**Compactions by role:** feature — 1");
  assert.equal(lineOf(automaticOut, "Checkpoint compactions by role"), undefined, "an automatic-only window still prints the share");
});

test("the row's image reroutes: image_reroute hops counted per role", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the image reroutes tally",
    /image reroutes \(image_reroute hops to a tier that can read images\)/,
  );
  const root = makeRepo();
  // One attachment-preflight hop and one blind-read hop on feature, one blind-read hop on qa —
  // one reroute per event, keyed by the event's role.
  writeEvents(root, [
    ev(todayTs(2 * HOUR), "feature", { type: "image_reroute", preflight: true }),
    ev(todayTs(HOUR), "feature", { type: "image_reroute", preflight: false }),
    ev(todayTs(40 * MIN), "qa", { type: "image_reroute", preflight: false }),
  ]);
  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(team.code, 0);
  assert.equal(
    lineOf(team.out, "Image reroutes by role"),
    "**Image reroutes by role:** feature — 2 · qa — 1",
    "the reroutes line no longer counts one image_reroute per event under its role",
  );
});

// ---- the team-only event tallies ----

test("the row's merge failures by reason: each merge_failed's result, team report only, no line when merge-free", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the merge failures by reason tally",
    /merge failures tallied as `Merge failures by reason` by each `merge_failed`'s result \(a review rejection, a conflict, a blocked fast-forward or a shutdown abort; team report only\)/,
  );
  const root = makeRepo();
  // The row's four failure results as writeMergeOutcome logs them: a review rejection twice, a
  // conflict, a blocked fast-forward and a shutdown abort — ranks count desc then code asc.
  writeEvents(root, [
    ev(todayTs(4 * HOUR), "feature", { type: "merge_failed", commit: "a1", result: "rejected" }),
    ev(todayTs(3 * HOUR), "feature", { type: "merge_failed", commit: "a2", result: "rejected" }),
    ev(todayTs(2 * HOUR), "bugfix", { type: "merge_failed", commit: "b1", result: "merge_conflict" }),
    ev(todayTs(HOUR), "feature", { type: "merge_failed", commit: "c1", result: "merge_blocked" }),
    ev(todayTs(40 * MIN), "clean", { type: "merge_failed", commit: "d1", result: "aborted" }),
  ]);
  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(team.code, 0);
  assert.equal(
    lineOf(team.out, "Merge failures by reason"),
    "**Merge failures by reason:** rejected — 2 · aborted — 1 · merge_blocked — 1 · merge_conflict — 1",
    "the reason line no longer buckets each merge_failed's result, count desc then code asc",
  );

  // Team report only: a reason is not a role, so a scoped report omits the line.
  const scoped = await reportRun(root, ["--days", "2", "--role", "feature"]);
  assert.equal(lineOf(scoped.out, "Merge failures by reason"), undefined, "a scoped report still prints the reason line");

  // A merge-free window prints no line at all.
  const clean = makeRepo();
  writeEvents(clean, [ev(todayTs(HOUR), "feature", { type: "merge_done", commit: "e1" })]);
  const cleanOut = (await reportRun(clean, ["--days", "2"])).out;
  assert.equal(lineOf(cleanOut, "Merge failures by reason"), undefined, "a merge-free window still prints the reason line");
});

test("the row's deferred runs by reason: the run_deferred event's reason, team report only, no line when none", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the deferred runs by reason tally",
    /deferred maintenance runs tallied as `Deferred runs by reason` by the `run_deferred` event's reason \(`backlog`, `no-work` or `plans-full`; team report only\)/,
  );
  const root = makeRepo();
  // The row's three deferral reasons — the DeferReason vocabulary — one deferral per event.
  writeEvents(root, [
    ev(todayTs(4 * HOUR), "clean", { type: "run_deferred", reason: "backlog" }),
    ev(todayTs(3 * HOUR), "clean", { type: "run_deferred", reason: "backlog" }),
    ev(todayTs(2 * HOUR), "clean", { type: "run_deferred", reason: "no-work" }),
    ev(todayTs(HOUR), "clean", { type: "run_deferred", reason: "no-work" }),
    ev(todayTs(40 * MIN), "clean", { type: "run_deferred", reason: "plans-full" }),
  ]);
  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(team.code, 0);
  assert.equal(
    lineOf(team.out, "Deferred runs by reason"),
    "**Deferred runs by reason:** backlog — 2 · no-work — 2 · plans-full — 1",
    "the deferral line no longer buckets each run_deferred's reason, count desc then code asc",
  );

  // Team report only: a reason is not a role, so a scoped report omits the line.
  const scoped = await reportRun(root, ["--days", "2", "--role", "clean"]);
  assert.equal(lineOf(scoped.out, "Deferred runs by reason"), undefined, "a scoped report still prints the deferral line");

  // A deferral-free window prints no line at all.
  const quiet = makeRepo();
  writeEvents(quiet, [ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed" })]);
  const quietOut = (await reportRun(quiet, ["--days", "2"])).out;
  assert.equal(lineOf(quietOut, "Deferred runs by reason"), undefined, "a deferral-free window still prints the line");
});

test("the row's GitHub issues by outcome: queued/closed/declined/lost, upstream-closed counted once under lost, team report only, no line when the tracker was untouched", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the GitHub issues by outcome tally",
    /the window's GitHub-issues mirror outcomes tallied as `GitHub issues by outcome` by each issue's outcome \(`queued` for an issue the team took up, `closed` for one its fix closed, `declined` for one the director turned down, and `lost` for one GitHub closed upstream — the same word `tumwater issues --lost` prints; team report only, so an operator reads what the team did about the issue tracker without grepping the log; an issue GitHub closed upstream counts once, under `lost` alone, and a window that never touched the tracker prints no line\)/,
  );
  const root = makeRepo();
  // The mirror's own event shape (source `tumwater`, never a role): three queued, two closed by
  // their fixes, one declined, and one GitHub closed upstream — which tumwater logs as the loss
  // event only, so it counts once and under `lost` alone, the word `tumwater issues --lost` prints.
  const issue = (ts: number, type: string, n: number): Record<string, unknown> =>
    ({ ts, source: "tumwater", type, repo: "o/r", issue: n });
  writeEvents(root, [
    issue(todayTs(50 * MIN), "github_issue_queued", 7),
    issue(todayTs(40 * MIN), "github_issue_queued", 9),
    issue(todayTs(30 * MIN), "github_issue_queued", 11),
    issue(todayTs(20 * MIN), "github_issue_closed", 7),
    issue(todayTs(10 * MIN), "github_issue_closed", 9),
    issue(todayTs(5 * MIN), "github_issue_declined", 5),
    issue(todayTs(4 * MIN), "github_issue_upstream_closed", 8),
  ]);
  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(team.code, 0);
  assert.equal(
    lineOf(team.out, "GitHub issues by outcome"),
    "**GitHub issues by outcome:** queued — 3 · closed — 2 · declined — 1 · lost — 1",
    "the outcome line no longer buckets each mirror event's outcome, count desc then outcome asc",
  );
  // The exact line above is the counts-once rule's proof: the upstream-closed issue sits under
  // `lost` alone — `closed — 2` counts only the mirror's own close events, and a fold that
  // bucketed the loss under `closed` too would read `closed — 3` with no `lost` cell at all.

  // Team report only: an outcome has no role, so a scoped report omits the line.
  const scoped = await reportRun(root, ["--days", "2", "--role", "feature"]);
  assert.equal(lineOf(scoped.out, "GitHub issues by outcome"), undefined, "a scoped report still prints the outcome line");

  // A window that never touched the tracker prints no line at all.
  const quiet = makeRepo();
  writeEvents(quiet, [ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed" })]);
  const quietOut = (await reportRun(quiet, ["--days", "2"])).out;
  assert.equal(lineOf(quietOut, "GitHub issues by outcome"), undefined, "a tracker-free window still prints the line");
});

// ---- the window's backlog-file tally ----

test("the row's Validation gaps: the window's fixed bugs' Validation gap tags, team report only, absent when the window has no tagged fixed bug", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the Validation gaps tally",
    /the window's fixed bugs' `Validation gap` tags tallied as `Validation gaps` \(team report only, so the team can see where its own tests were weakest; absent when the window has no tagged fixed bug\)/,
  );
  const root = makeRepo();
  const today = dayKey(Date.now());
  // Three fixed bugs inside the --days 2 window: two tagged no-repro, one no-fake — plus one
  // tagged fixed bug stamped outside the window, which the window's read must drop.
  writeBacklogFile(root, "BUGS.md", [
    { heading: "## Open" },
    {
      heading: "## Fixed",
      body: [
        `### Unconfirmed crash (found by the qa role ${daysAgoKey(2)}; fixed ${today}; commit abc1234)`,
        "",
        "**Validation gap:** no-repro — the failure never came back to show its cause.",
        "",
        `### Silent mock (found by the qa role ${daysAgoKey(2)}; fixed ${today}; commit def5678)`,
        "",
        "**Validation gap:** no-repro — the repro passed only against a stub.",
        "",
        `### Weak assert (found by the qa role ${daysAgoKey(1)}; fixed ${today}; commit 9012345)`,
        "",
        "**Validation gap:** no-fake — the fix's test mocked the world instead of running it.",
        "",
        `### Stale-tagged bug (found by the qa role ${daysAgoKey(6)}; fixed ${daysAgoKey(5)}; commit 6789abc)`,
        "",
        "**Validation gap:** no-repro — fixed outside the window, so the window never sees it.",
      ].join("\n"),
    },
  ]);
  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(team.code, 0);
  assert.equal(
    lineOf(team.out, "Validation gaps"),
    "**Validation gaps:** no-repro — 2 · no-fake — 1",
    "the gaps line no longer tallies the window's fixed bugs' Validation gap tags, count desc then tag asc",
  );

  // Team report only: a tag has no role, so a scoped report omits the line.
  const scoped = await reportRun(root, ["--days", "2", "--role", "bugfix"]);
  assert.equal(lineOf(scoped.out, "Validation gaps"), undefined, "a scoped report still prints the gaps line");

  // A window with no tagged fixed bug is absent — an untagged fixed bug contributes no key.
  const untagged = makeRepo();
  writeBacklogFile(untagged, "BUGS.md", [
    { heading: "## Open" },
    {
      heading: "## Fixed",
      body: `### Confirmed fix (found by the qa role ${daysAgoKey(2)}; fixed ${today}; commit 1112223)`,
    },
  ]);
  const untaggedOut = (await reportRun(untagged, ["--days", "2"])).out;
  assert.equal(lineOf(untaggedOut, "Validation gaps"), undefined, "an untagged window still prints the gaps line");
});
