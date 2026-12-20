/** The status-model suite: rolePhase and the per-role display model, plus the moved
 * workingDetail's tests (the helper now lives in src/ui/run-progress-model.ts, its suite
 * kept here beside rolePhase's, which consumes it). Split
 * out of status-render.test.ts, whose name promised the rendered table but also carried this
 * whole suite — src/ui/status-model.ts now has its tests under its own name and its own
 * fixture imports (shared builders live in status-fixtures.ts). The header badges travel
 * with their module in test/badges.test.ts. */
import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { backdate } from "./helpers/backdate.js";
import { parseProgress, stalledToolLabel } from "../src/ui/progress-data.js";
import {
  idleClaimText,
  isActivePhase,
  rolePhase,
  roleRank,
  roleRowCells,
  ROLE_RANK_RULES,
  sortRolesByState,
} from "../src/ui/status-model.js";
import { phaseTone } from "../src/ui/tone.js";
import { STALL_RE, workingDetail } from "../src/ui/run-progress-model.js";
import { stuckDetail } from "../src/ui/team-alert-shared.js";
import { teamAlerts } from "../src/ui/team-alerts.js";
import { freshRunnerState } from "../src/runner/runner-state.js";
import { ERROR_STREAK_WARN } from "../src/run/run-apply.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { assistantLine } from "./fixtures/pi-events.js";
import { GATE_SESSION, SESSION, snapshotWith, toolStart, writePiLog } from "./fixtures/status-fixtures.js";

// Pin the wall clock for the whole test so a fixture's elapsed span — between seeding a
// start time and reading the label it renders — is exact: the labels read Date.now(), and
// with the live clock, time stretches between seeding and reading under host load (the same
// mock-Date pattern inbox.test.ts uses; node:test restores Date after each test, so one
// test's pin never leaks into its siblings).
function pinDate(t: TestContext): void { // retired-name-ok: node:test mock clock
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
}

test("a parked waiter renders plain waiting-to-start wording", () => {
  const root = tmpdir();
  const s = freshRunnerState("clean");
  s.running = true;
  s.parkedSince = Date.now() - 120_000;
  const phase = (s2: typeof s) =>
    rolePhase(s2, true, root, false, null, false, null, false, undefined, false, false, undefined);
  assert.match(phase(s), /^waiting to start 2m/);
});

test("workingDetail without a pi log shows only the elapsed time", (t) => {
  const root = tmpdir();
  assert.equal(workingDetail(root, freshRunnerState("clean")), "working");
  const s = freshRunnerState("clean");
  pinDate(t); // then seeding and formatting read the same instant
  s.lastRunStartedAt = Date.now() - 90_000;
  assert.equal(workingDetail(root, s), "working 1m30s");
});

test("workingDetail folds live progress into turn, context, and last tool", () => {
  const root = tmpdir();
  writePiLog(root, "clean", [
    SESSION,
    assistantLine("looking around", { tokens: 4015 }),
    toolStart("read", { path: "/deep/dir/README.md" }),
    assistantLine("now the tests", { tokens: 22_000 }),
    toolStart("bash", { command: "npm test" }),
  ]);
  const s = freshRunnerState("clean");
  s.lastRunStartedAt = Date.now() - 5_000;
  const detail = workingDetail(root, s);
  assert.match(detail, /^working \ds · /, `unexpected shape: ${detail}`);
  assert.ok(detail.includes("turn 3"), "two completed turns means the third is in flight");
  assert.ok(detail.includes("ctx 22.0k"), "latest context size compact-formatted");
  assert.ok(detail.endsWith("bash npm test"), "most recent tool call last");
});

test("workingDetail omits the ctx part when no tokens are known yet", () => {
  const root = tmpdir();
  writePiLog(root, "clean", [SESSION, assistantLine("starting")]); // no usage
  assert.doesNotMatch(workingDetail(root, freshRunnerState("clean")), /ctx/);
});

test("workingDetail flags a stalled run only after at least five minutes of silence", () => {
  const root = tmpdir();
  const file = writePiLog(root, "clean", [SESSION, assistantLine("hanging", { tokens: 100 })]);
  assert.doesNotMatch(workingDetail(root, freshRunnerState("clean")), /no pi output/);
  // Four minutes of silence is still below the five-minute threshold.
  backdate(file, 4 * 60_000);
  assert.doesNotMatch(workingDetail(root, freshRunnerState("clean")), /no pi output/);
  // Six minutes of silence crosses it.
  backdate(file, 6 * 60_000);
  assert.match(workingDetail(root, freshRunnerState("clean")), /no agent output for 6m/);
});

test("a run's baseline check shows no previous run's detail and no false quiet alarm", (t) => {
  const root = tmpdir();
  pinDate(t); // then seeding, backdating, and reading all share the same instant
  // The log's newest write is the PREVIOUS run's: 29 minutes old — past the five-minute
  // stall threshold — carrying that run's turn count, context, and last tool call.
  const file = writePiLog(root, "clean", [
    SESSION,
    assistantLine("the earlier run's work", { tokens: 44_200 }),
    toolStart("read", { path: "src/change/change-render.ts" }),
  ]);
  backdate(file, 29 * 60_000);
  // A new run started 99s ago and is still in its baseline check: pi has written nothing yet.
  const s = freshRunnerState("clean");
  s.running = true;
  s.lastRunStartedAt = Date.now() - 99_000;
  // The cell carries nothing of the earlier run — and no quiet time measured from before the
  // run started, which teamAlerts' STALL pattern would read as "looks stuck".
  assert.equal(workingDetail(root, s), "working 1m39s");
  // The same rule drives the phase string the alert pattern-matches (and the GUI payload reads).
  assert.equal(rolePhase(s, true, root), "working 1m39s");
  // Once the current agent run writes its first line, the live detail returns.
  fs.appendFileSync(file, SESSION + "\n" + assistantLine("this run's first words", { tokens: 4_100 }) + "\n");
  assert.equal(workingDetail(root, s), "working 1m39s · turn 2 · ctx 4100");
});

test("a quiet tail predating the run never reaches the token metrics either", async () => {
  const repo = tmpdir();
  // Same shape as the payload's combined-metrics fixture: persisted totals from completed
  // runs plus a live tail. Here the tail is the PREVIOUS run's (29 minutes old) and the
  // new run's baseline is still running — the previous run's output must not ride into
  // this run's `generated` figure a second time.
  const file = writePiLog(repo, "feature", [
    SESSION,
    assistantLine("the earlier run", { tokens: 12_000, output: 800 }),
  ]);
  backdate(file, 29 * 60_000);
  const s = freshRunnerState("feature");
  s.generatedTokens = 1_000;
  s.peakContextTokens = 6_000;
  s.running = true;
  s.lastRunStartedAt = Date.now() - 99_000;
  const snap = snapshotWith([{ role: "feature", running: true, lastRunStartedAt: s.lastRunStartedAt }]);
  snap.running = true; // the orchestrator is up, so roleRowCells renders the live phase
  const cells = roleRowCells(snap, repo, s);
  assert.equal(cells.generated, 1_000, "only the persisted total — the stale tail contributes nothing");
  assert.equal(cells.peakCtx, 6_000);
  assert.equal(cells.phase, "working 1m39s");
});

// The stall flag (BUGS.md 2026-09-13 sibling): a tool call open and silent past the threshold
// names itself in the state cell — the same rule as runPi's warning event.

test("workingDetail names a stalled tool call in the state cell", () => {
  const root = tmpdir();
  const s = freshRunnerState("clean");
  s.lastRunStartedAt = Date.now() - 5_000;
  // A hand-built live tail (what readLiveProgress returns) with one open call backdated past
  // the five-minute stall threshold.
  const p = parseProgress([SESSION, toolStart("bash", { command: "find / -name x" })], 0);
  assert.equal(p.stalledTool, undefined, "a freshly fed call is not stalled");
  const call = p.openToolCalls?.[0];
  assert.ok(call, "the open call is tracked");
  call.lastActivityAt -= 301_000;
  p.stalledTool = stalledToolLabel(p.openToolCalls); // what readLiveProgress recomputes per read
  const detail = workingDetail(root, s, p);
  assert.ok(detail.includes("tool call stalled: bash find / -name x"), `unexpected shape: ${detail}`);
  assert.equal(
    detail.split("find / -name x").length - 1,
    1,
    "the command appears once — the flag takes lastTool's slot, not alongside it",
  );
});

test("workingDetail does not flag a fresh tool call as stalled", () => {
  const root = tmpdir();
  writePiLog(root, "clean", [SESSION, assistantLine("starting"), toolStart("bash", { command: "npm test" })]);
  const s = freshRunnerState("clean");
  s.lastRunStartedAt = Date.now() - 5_000;
  const detail = workingDetail(root, s);
  assert.ok(detail.endsWith("bash npm test"), `unexpected shape: ${detail}`);
  assert.doesNotMatch(detail, /tool call stalled/);
});

test("workingDetail defers the flat silence flag to an open buffered tool call's stall window", () => {
  const root = tmpdir();
  const s = freshRunnerState("clean");
  s.lastRunStartedAt = Date.now() - 700_000;
  // An open redirected call — the run prompt's prescribed `> check.log` verify shape. Its
  // stdout cannot reach pi until the suite exits, so the flat 5-minute "no agent output" flag
  // would cry wolf inside the call's own 10-minute buffered stall window (BUGS.md 2026-10-28).
  const p = parseProgress([SESSION, toolStart("bash", { command: "npm run gate > log 2>&1" })], 6 * 60_000);
  assert.equal(p.stalledTool, undefined, "at 6 minutes the buffered call is still inside its window");
  const quiet = workingDetail(root, s, p);
  assert.doesNotMatch(quiet, /no agent output/, `6-minute buffered silence must not read as a stall: ${quiet}`);
  assert.doesNotMatch(quiet, /tool call stalled/, `...nor as a tool-call stall: ${quiet}`);
  assert.doesNotMatch(quiet, STALL_RE, `the stuck alert must not fire: ${quiet}`);
  // The same call past the buffered threshold (11 minutes) names itself as stalled.
  const call = p.openToolCalls?.[0];
  assert.ok(call, "the open call is tracked");
  call.lastActivityAt -= 600_001;
  p.stalledTool = stalledToolLabel(p.openToolCalls);
  p.quietMs = 11 * 60_000;
  const stalled = workingDetail(root, s, p);
  assert.match(stalled, /tool call stalled: bash npm run gate/, `a real stall still reads as one: ${stalled}`);
  assert.match(stalled, STALL_RE, `the stuck alert fires: ${stalled}`);
});

test("workingDetail names an unanswered model request with its whole wait instead of the bare silence", () => {
  // BUGS.md 2026-10-29: deepinfra accepted plan's request and never answered; pi retried every 30
  // minutes, so the log's mtime (the bare silence measure) restarted with each attempt while the
  // role had in fact waited on the provider the whole time.
  const root = tmpdir();
  const sent = Date.now() - 47 * 60_000;
  const start = (timestamp: number) =>
    JSON.stringify({ type: "message_start", message: { role: "assistant", content: [], provider: "huggingface", model: "m", timestamp } });
  const file = writePiLog(root, "plan", [
    SESSION,
    start(sent),
    JSON.stringify({ type: "message_end", message: { role: "assistant", content: [], stopReason: "error", errorMessage: "TimeoutError" } }),
    start(sent + 30 * 60_000),
  ]);
  backdate(file, 17 * 60_000); // the retry's lines are 17 minutes old
  const s = freshRunnerState("plan");
  s.lastRunStartedAt = sent - 1_000;
  const detail = workingDetail(root, s);
  assert.match(detail, /no model reply for 47m\d\ds \(2 attempts\)/, detail);
  assert.doesNotMatch(detail, /no agent output/, `the named cause replaces the bare silence flag: ${detail}`);
  assert.match(detail, STALL_RE, `the stuck alert fires: ${detail}`);
  const alert = stuckDetail({ role: "plan", phase: detail, errorStreak: false, inFlight: true, stuckMs: 17 * 60_000 });
  assert.match(alert, /no model reply for 47m\d\ds \(2 attempts\)$/, `the phrase carries its own duration: ${alert}`);
});

test("workingDetail renders a first unanswered request bare, without an attempt count", () => {
  // The "(N attempts)" suffix is earned by a retry: one request carries attempts 1, and the
  // cell's ternary must render no suffix. A regression that always appends one — "(1
  // attempts)" — would pass the plural pins above; the end anchor and this doesNotMatch
  // are what catch it (run-progress-model.ts's inFlightDetail).
  const root = tmpdir();
  const sent = Date.now() - 12 * 60_000;
  const start = JSON.stringify({
    type: "message_start",
    message: { role: "assistant", content: [], provider: "huggingface", model: "m", timestamp: sent },
  });
  writePiLog(root, "plan", [SESSION, start]);
  const s = freshRunnerState("plan");
  s.lastRunStartedAt = sent - 1_000;
  const detail = workingDetail(root, s);
  assert.match(detail, /no model reply for 1[1-3]m\d\ds$/, detail);
  assert.doesNotMatch(detail, /attempts/, `a first request names no count: ${detail}`);
});

test("rolePhase surfaces the live detail only while a run is in flight", () => {
  const root = tmpdir();
  writePiLog(root, "feature", [SESSION, assistantLine("working", { tokens: 3_000 })]);
  const s = freshRunnerState("feature");
  assert.equal(rolePhase(s, true), "due", "idle role is not working");
  s.running = true;
  s.lastRunStartedAt = Date.now() - 5_000;
  assert.match(rolePhase(s, true, root), /^working \ds · turn 2/);
});

test("rolePhase live detail degrades to plain working when the run has no start time", () => {
  const root = tmpdir();
  writePiLog(root, "feature", [SESSION, assistantLine("working", { tokens: 3_000 })]);
  const s = freshRunnerState("feature");
  s.running = true;
  assert.equal(rolePhase(s, true, root), "working · turn 2 · ctx 3000");
});

test("rolePhase shows the review gate label without a log to read from", (t) => {
  const s = freshRunnerState("feature");
  s.running = true;
  s.phase = "review";
  pinDate(t); // then seeding and formatting read the same instant
  s.lastRunStartedAt = Date.now() - 90_000;
  assert.equal(rolePhase(s, true), "reviewing 1m30s");

  const bare = freshRunnerState("feature");
  bare.running = true;
  bare.phase = "review";
  assert.equal(rolePhase(bare, true), "reviewing"); // no start time: nothing to show elapsed for
});

test("rolePhase reads reviewing <short sha> for a review run, and the bare gate label without one", (t) => {
  // A post-merge review run names the merged commit it reviews (plans/review-as-run.md part
  // 2a); the reviewer gate's run (phase "review", `reviewing` unset) keeps the bare label it
  // has today.
  const sha = "0123456789abcdef0123456789abcdef01234567";
  const s = freshRunnerState("feature");
  s.running = true;
  s.phase = "review";
  s.reviewing = sha;
  pinDate(t); // then seeding and formatting read the same instant
  s.lastRunStartedAt = Date.now() - 90_000;
  const phase = rolePhase(s, true);
  assert.ok(phase.startsWith(`reviewing ${sha.slice(0, 8)}`), `unexpected label: ${phase}`);
  assert.ok(phase.includes("1m30s"), "the run's own elapsed still shows");
  s.reviewing = undefined;
  assert.equal(rolePhase(s, true), "reviewing 1m30s", "the gate label is unchanged without `reviewing`");
});

test("rolePhase shows the reviewer run's live detail while a run is under review", () => {
  const root = tmpdir();
  // The reviewer writes to the same per-role raw log, starting a fresh session IN THE ROLE'S
  // MERGE WORKTREE (its session event's cwd names it) — so the gate accumulator, not the
  // author's, carries the reviewer's progress (BUGS.md 2026-09-22).
  writePiLog(root, "feature", [
    GATE_SESSION(root, "feature"),
    assistantLine("reviewing the diff", { tokens: 22_000 }),
    toolStart("bash", { command: "npm test" }),
  ]);
  const s = freshRunnerState("feature");
  s.running = true;
  s.phase = "review";
  s.lastRunStartedAt = Date.now() - 5_000;
  const phase = rolePhase(s, true, root);
  assert.match(phase, /^reviewing \ds · /, `unexpected shape: ${phase}`);
  assert.ok(phase.includes("turn 2"), "one completed reviewer turn means the second is in flight");
  assert.ok(phase.includes("ctx 22.0k"), "latest context size compact-formatted");
  assert.ok(phase.endsWith("bash npm test"), "most recent tool call last");
});

test("rolePhase flags a stalled reviewer run after five minutes of silence", () => {
  const root = tmpdir();
  const file = writePiLog(root, "feature", [SESSION, assistantLine("reviewing", { tokens: 100 })]);
  backdate(file, 6 * 60_000);
  const s = freshRunnerState("feature");
  s.running = true;
  s.phase = "review";
  assert.match(rolePhase(s, true, root), /no agent output for 6m/);
});

// duration()'s hours bucket (>= 1h): every elapsed fixture above stays under an hour, so the
// `XhYm` branch — what operators actually see for long runs and long silences in the status
// table and GUI — was untested. The review-gate label is the purest read of it (no log
// tail involved); the stall flag covers its second call site.

test("elapsed labels bucket into hours once a run passes an hour", (t) => {
  pinDate(t); // then each seeded start and its label share the same instant
  const reviewing = (msAgo: number): string => {
    const s = freshRunnerState("feature");
    s.running = true;
    s.phase = "review";
    s.lastRunStartedAt = Date.now() - msAgo;
    return rolePhase(s, true);
  };

  // Two and a half hours in: floor to whole hours, minutes rounded — not 150m.
  assert.match(reviewing((2 * 3600 + 30 * 60) * 1000), /^reviewing 2h30m$/);

  // The bucket boundary: ten seconds under an hour stays in the minutes branch (59m50s),
  // and at exactly an hour the label switches to hours with zero minutes.
  assert.equal(reviewing((3600 - 10) * 1000), "reviewing 59m50s");
  assert.match(reviewing(3600 * 1000), /^reviewing 1h0m$/);

  // The rounding carry at the top of the hour: 1h59m59s rounds to 60 minutes, which must
  // roll into the next hour (2h0m) instead of rendering the impossible "1h60m".
  assert.match(reviewing(7199 * 1000), /^reviewing 2h0m$/);
});

test("workingDetail's stall flag uses the hours bucket for long silences", () => {
  const root = tmpdir();
  const file = writePiLog(root, "clean", [SESSION, assistantLine("hanging", { tokens: 100 })]);
  // Ninety minutes without pi output: the stall part must read 1h30m, not 90m.
  backdate(file, 5400_000);
  assert.match(workingDetail(root, freshRunnerState("clean")), /no agent output for 1h30m/);
});

test("rolePhase names a consecutive no-change streak on the resting state cell", () => {
  // N=1 and an absent field render the ordinary label byte-identically: a single quiet run
  // is not yet a pattern.
  const s = freshRunnerState("feature");
  s.nextRunAt = Date.now() + 3_600_000;
  s.noChangeStreak = 1;
  assert.equal(rolePhase(s, true), "sleeping (for 1h)");
  s.noChangeStreak = 0;
  assert.equal(rolePhase(s, true), "sleeping (for 1h)");
  delete s.noChangeStreak;
  assert.equal(rolePhase(s, true), "sleeping (for 1h)");
  // Two or more consecutive no_change runs earn the suffix (run-apply
  // applyRunOutcome's noChangeStreak).
  s.noChangeStreak = 2;
  assert.equal(rolePhase(s, true), "sleeping (for 1h) · no change ×2");
  s.noChangeStreak = 5;
  assert.equal(rolePhase(s, true), "sleeping (for 1h) · no change ×5");
  // A context-ceiling episode wins over the no-change suffix it also feeds: a cut-off run is a
  // no_change, so noChangeStreak counts it too, but cut off names the costly cause.
  s.cutOffStreak = 2;
  s.noChangeStreak = 2;
  assert.equal(rolePhase(s, true), "sleeping (for 1h) · cut off ×2");
  // A single cut-off stays bare (N=1 is ordinary) so the no-change suffix carries again.
  s.cutOffStreak = 1;
  assert.equal(rolePhase(s, true), "sleeping (for 1h) · no change ×2");
  // A consecutive self-check-reverted streak replaces the no-change suffix.
  s.revertedStreak = 2;
  assert.equal(rolePhase(s, true), "sleeping (for 1h) · self-check reverted ×2");
  s.revertedStreak = 1;
  assert.equal(rolePhase(s, true), "sleeping (for 1h) · no change ×2");
  // Cut-off and reverted streaks both at 2+ show both causes.
  s.revertedStreak = 3;
  s.cutOffStreak = 2;
  assert.equal(rolePhase(s, true), "sleeping (for 1h) · cut off ×2 · self-check reverted ×3");
  // A high-friction streak is the third named cause: a friction run is not necessarily a
  // no_change (friction runs usually end changed or queued), so friction names the costly
  // cause exactly where cut-off and reverted do — after them, before the no-change fallback.
  s.frictionStreak = 2;
  assert.equal(rolePhase(s, true), "sleeping (for 1h) · cut off ×2 · self-check reverted ×3 · high friction ×2");
  // Friction alone at 2+ replaces the plain no-change fragment it also feeds; N=1 is
  // ordinary — no fragment, the plain cell.
  delete s.revertedStreak;
  delete s.cutOffStreak;
  delete s.noChangeStreak;
  s.frictionStreak = 2;
  assert.equal(rolePhase(s, true), "sleeping (for 1h) · high friction ×2");
  s.frictionStreak = 1;
  assert.equal(rolePhase(s, true), "sleeping (for 1h)");
  s.noChangeStreak = 3;
  s.frictionStreak = 2;
  assert.equal(rolePhase(s, true), "sleeping (for 1h) · high friction ×2", "friction replaces the plain no-change fragment");
  // Friction with cut-off at 2+ shows both, cut-off first (the order the suffix names).
  s.cutOffStreak = 2;
  assert.equal(rolePhase(s, true), "sleeping (for 1h) · cut off ×2 · high friction ×2");
  // All absent renders the ordinary label byte-identically.
  delete s.cutOffStreak;
  delete s.noChangeStreak;
  delete s.revertedStreak;
  delete s.frictionStreak;
  assert.equal(rolePhase(s, true), "sleeping (for 1h)");
  // A dormant role's idle/skip labels carry it too.
  const idle = freshRunnerState("feature");
  idle.nextRunAt = 0;
  idle.skipReason = "no-free-entry";
  idle.noChangeStreak = 3;
  assert.match(rolePhase(idle, true), /idle: no unclaimed plans · no change ×3$/);
  // An error streak (failing) and live work never carry it: failing reads "failing" and a
  // working role's streak is stale until the run ends.
  const failing = freshRunnerState("feature");
  failing.consecutiveErrors = 3;
  failing.noChangeStreak = 2;
  assert.equal(rolePhase(failing, true), "failing");
  const running = freshRunnerState("feature");
  running.running = true;
  running.noChangeStreak = 2;
  assert.equal(rolePhase(running, true), "working");
});

test("rolePhase reads waiting: budget spent for idle roles while the cap is reached", () => {
  const s = freshRunnerState("feature");
  // Not paused: ordinary phase labels are untouched.
  assert.equal(rolePhase(s, true, undefined, false), "due");
  // Paused: an idle role shows why it isn't running — ahead of its sleep/queue state.
  assert.equal(rolePhase(s, true, undefined, true), "waiting: budget spent");

  // A sleeping role is paused too (the cap holds it past nextRunAt).
  const sleeping = freshRunnerState("clean");
  sleeping.nextRunAt = Date.now() + 3_600_000;
  assert.equal(rolePhase(sleeping, true, undefined, false), "sleeping (for 1h)");
  assert.equal(rolePhase(sleeping, true, undefined, true), "waiting: budget spent");

  // The director is exempt from the cap: its phase never changes.
  const d = freshRunnerState("director");
  assert.equal(rolePhase(d, true, undefined, true), "ready for messages");

  // In-flight runs finish even while paused — only NEW runs are blocked.
  const running = freshRunnerState("feature");
  running.running = true;
  assert.equal(rolePhase(running, true, undefined, true), "working");

  // A stopped orchestrator still reads stopped (nothing is running at all).
  assert.equal(rolePhase(s, false, undefined, true), "stopped");
});

test("rolePhase reads waiting: daily cap spent for idle roles held by their own per-role cap", () => {
  const s = freshRunnerState("feature");
  // Not held: ordinary phase labels are untouched.
  assert.equal(rolePhase(s, true, undefined, false, null, false, undefined, false), "due");
  // Held by its own cap: the label names the specific spend state, ahead of its sleep/queue
  // state and ahead of the team's budget pause (which is the less specific one).
  assert.equal(rolePhase(s, true, undefined, false, null, false, undefined, true), "waiting: daily cap spent");
  assert.equal(rolePhase(s, true, undefined, true, null, false, undefined, true), "waiting: daily cap spent");

  // User intent still wins: an operator-paused role reads `paused` even while over its cap.
  assert.equal(rolePhase(s, true, undefined, false, null, true, undefined, true), "paused");

  // A sleeping role is cap-paused too (the cap holds it past nextRunAt).
  const sleeping = freshRunnerState("clean");
  sleeping.nextRunAt = Date.now() + 3_600_000;
  assert.equal(rolePhase(sleeping, true, undefined, false, null, false, undefined, true), "waiting: daily cap spent");

  // The director is exempt from the cap, like the scheduler's gate: its phase never changes.
  const d = freshRunnerState("director");
  assert.equal(rolePhase(d, true, undefined, false, null, false, undefined, true), "ready for messages");

  // In-flight runs finish even while held — only NEW runs are blocked.
  const running = freshRunnerState("feature");
  running.running = true;
  assert.equal(rolePhase(running, true, undefined, false, null, false, undefined, true), "working");

  // The held role groups with the other paused states in the shared rank.
  assert.equal(roleRank("waiting: daily cap spent"), 3);
});







test("rolePhase shows failing for a quiet-kill streak at the give-up threshold", () => {
  // BUGS.md 2026-09-18: a role stuck retrying a session the backend will not schedule looked
  // exactly like a sleeping role while it burned an hour of slot time per run.
  const s = freshRunnerState("feature");
  s.lastResult = "quiet_killed";
  s.quietKillStreak = 3;
  s.nextRunAt = Date.now() + 1_800_000;
  assert.equal(rolePhase(s, true), "failing", "the streak at the threshold outranks sleep");

  // Below the threshold the role keeps its ordinary label — a couple of transients are
  // retryable, not a health state.
  const shallow = freshRunnerState("feature");
  shallow.lastResult = "quiet_killed";
  shallow.quietKillStreak = 2;
  shallow.nextRunAt = Date.now() + 1_800_000;
  assert.match(rolePhase(shallow, true), /^sleeping/);
});

// The operator pause: while the pause flag holds, every idle role's state cell reads
// `paused` — ahead of waiting: budget spent, because user intent is the most specific
// reason: it tells the operator what to do (`resume`). The callers key the director's flag
// on the per-role marker alone, so a team pause never paints a director it exempts.

test("rolePhase reads paused for idle roles while the team is user-paused", () => {
  const s = freshRunnerState("feature");
  // Not paused (the flag defaults off): ordinary phase labels are untouched.
  assert.equal(rolePhase(s, true), "due");
  // Paused: an idle role shows why it isn't running — ahead of its sleep/queue state.
  assert.equal(rolePhase(s, true, undefined, false, undefined, true), "paused");

  // A sleeping role is paused too (the marker holds it past nextRunAt).
  const sleeping = freshRunnerState("clean");
  sleeping.nextRunAt = Date.now() + 3_600_000;
  assert.equal(rolePhase(sleeping, true), "sleeping (for 1h)");
  assert.equal(rolePhase(sleeping, true, undefined, false, undefined, true), "paused");

  // The director reads `paused` under the flag too: rolePhase treats the flag uniformly,
  // and the team-pause exemption lives in the callers' flag (pausedRunners alone for the
  // director), not in the ladder (BUGS.md 2026-12-19).
  const d = freshRunnerState("director");
  assert.equal(rolePhase(d, true, undefined, false, undefined, true), "paused");

  // In-flight runs finish even while paused — only NEW runs are blocked, so a running role
  // keeps its live detail instead of reading `paused`.
  const running = freshRunnerState("feature");
  running.running = true;
  assert.equal(rolePhase(running, true, undefined, false, undefined, true), "working");

  // A stopped orchestrator still reads stopped (nothing is running at all).
  assert.equal(rolePhase(s, false, undefined, false, undefined, true), "stopped");
});

// BUGS.md 2026-12-19: the director's idle label short-circuited ahead of the pause and streak
// checks, so a streak-paused or operator-paused director read "ready for messages" while the
// scheduler held it. The label moved below the per-role pause, and the director answers the
// error streak like every role — the idle, unheld director alone keeps the exempt label.
test("the director reads paused and failing under the gates that hold it, ready only when idle", () => {
  // The per-role pause (the callers key the director's flag on pausedRunners alone): `paused`,
  // with the same timed countdown other roles get.
  const d = freshRunnerState("director");
  assert.equal(
    rolePhase(d, true, undefined, false, null, true, undefined, false, undefined, false, false, undefined, Date.now() + 120_000),
    "paused · resumes in 2m",
  );
  assert.equal(rolePhase(d, true, undefined, false, undefined, true), "paused");
  // The error streak at the warn bar: `failing`, like every other role — the row and the
  // "failing run after run" banner agree.
  const streaking = freshRunnerState("director");
  streaking.consecutiveErrors = ERROR_STREAK_WARN;
  assert.equal(rolePhase(streaking, true), "failing");
  // Streak-paused: the pause marker holds it — `paused` outranks the streak, the
  // ladder's own ranking.
  const pausedStreaking = freshRunnerState("director");
  pausedStreaking.consecutiveErrors = ERROR_STREAK_WARN;
  assert.equal(rolePhase(pausedStreaking, true, undefined, false, undefined, true), "paused");
  // Idle and unheld: the exempt label stays, and the gates the director is exempt from
  // (budget, per-role cap) never paint it.
  assert.equal(rolePhase(freshRunnerState("director"), true), "ready for messages");
  assert.equal(rolePhase(freshRunnerState("director"), true, undefined, true), "ready for messages");
  assert.equal(
    rolePhase(freshRunnerState("director"), true, undefined, false, null, false, undefined, true),
    "ready for messages",
  );
});

// BUGS.md 2026-12-19, the table/payload surface: roleRowCells' director flag keys on the
// per-role marker alone — a team pause never paints a director it exempts, a per-role pause
// does, and a streaking director reads `failing`.
test("roleRowCells holds the director on the per-role pause and the streak, not the team pause", () => {
  const teamPaused = snapshotWith([{ role: "director" }], undefined, true, []);
  teamPaused.running = true;
  assert.equal(
    roleRowCells(teamPaused, tmpdir(), freshRunnerState("director")).phase,
    "ready for messages",
    "the director outranks the team pause",
  );
  const rolePaused = snapshotWith([{ role: "director" }], undefined, false, ["director"]);
  rolePaused.running = true;
  assert.equal(roleRowCells(rolePaused, tmpdir(), freshRunnerState("director")).phase, "paused");
  const streaking = { ...freshRunnerState("director"), consecutiveErrors: ERROR_STREAK_WARN };
  const snap = snapshotWith([{ role: "director" }]);
  snap.running = true;
  assert.equal(roleRowCells(snap, tmpdir(), streaking).phase, "failing");
});

// The timed per-role pause countdown (PLANS.md 2026-10-16): `pause --role <id> --for` writes a
// deadline that the CLI/`status --json` phase — all derived through rolePhase — shows as
// `paused · resumes in <s>`, mirroring the GUI role-list's phaseDetail so the operator can tell
// when the role comes back without dropping to the browser.
test("rolePhase appends the per-role pause resume countdown only for a live deadline", () => {
  const s = freshRunnerState("feature");
  const now = Date.now();

  // A future deadline renders the countdown in the team-header wording family.
  const future = now + 120_000; // ~120s → humanSeconds → "2m" (mid-bucket, deterministic)
  assert.equal(
    rolePhase(s, true, undefined, false, null, true, undefined, false, undefined, false, false, undefined, future),
    "paused · resumes in 2m",
  );

  // An indefinite per-role pause (no deadline) keeps the bare `paused`.
  assert.equal(
    rolePhase(s, true, undefined, false, null, true, undefined, false, undefined, false, false, undefined, undefined),
    "paused",
  );

  // An expired marker never renders a stale `resumes in 0s` — the guard drops it.
  assert.equal(
    rolePhase(s, true, undefined, false, null, true, undefined, false, undefined, false, false, undefined, now - 1_000),
    "paused",
  );

  // The timed phase stays grouped with the other paused states on every surface: it must not
  // fall through ROLE_RANK_RULES to idle rank 4 (which would reorder the CLI/dashboard
  // tables) or lose the paused yellow tone that phaseTone derives from that rank.
  const pausedRank = ROLE_RANK_RULES.find((r) =>
    (r.phases ?? []).includes("paused") || (r.prefixes ?? []).includes("paused"),
  )?.rank;
  assert.equal(pausedRank, 3, "a paused rule in ROLE_RANK_RULES carries rank 3");
  assert.equal(roleRank("paused · resumes in 2m"), pausedRank, "the timed pause ranks with the paused states");
  assert.equal(phaseTone("paused · resumes in 2m"), "yellow", "the timed pause keeps the paused yellow tone");
});

test("rolePhase prefers paused over waiting: budget spent", () => {
  const s = freshRunnerState("feature");
  // The user pause wins — while both gates block, `paused` names the fix.
  assert.equal(rolePhase(s, true, undefined, true, undefined, true), "paused");

  // Without the user pause the budget label keeps its own precedence.
  assert.equal(rolePhase(s, true, undefined, true), "waiting: budget spent");
});

// The merge cell (BUGS.md 2026-09-22, re-opened 2026-09-23): the marker's stage scopes the
// cell to the phase the merge is in. This used to pin a bare `merge <elapsed>` as the
// correct output for every merge — the featureless countdown the bug is about.
test("rolePhase renders the merge cell ahead of every idle state, only when the record is passed", () => {
  const s = freshRunnerState("clean");
  s.nextRunAt = Date.now() + 90_000; // would read "sleeping (for 2m)" without the record
  const startedAt = Date.now() - 90_000; // 90s of merge → "1m30s"
  // The record wins over the idle state…
  assert.equal(
    rolePhase(s, true, undefined, false, undefined, false, { status: "merging", startedAt, stage: "merging" }),
    "merging 1m30s · finishing the merge",
  );
  // …and it is the caller's job to pass it only for the merge role: without it the role
  // keeps its ordinary state (the "other roles" case — the record is filtered upstream).
  assert.match(rolePhase(s, true), /^sleeping \(for 2m\)$/);
  // A stopped harness never shows it — a dead team's marker is stale by definition.
  assert.equal(rolePhase(s, false, undefined, false, undefined, false, { status: "merging", startedAt, stage: "merging" }), "stopped");
  // Only a record with no stage at all — an older writer's marker mid-upgrade — keeps the
  // bare elapsed label: there is nothing more it can honestly say.
  assert.equal(rolePhase(s, true, undefined, false, undefined, false, { status: "merging", startedAt }), "merging 1m30s");
});

test("the build-check and merging merge stages render their label and never read the log", () => {
  const root = tmpdir();
  // The log's newest run is a FINISHED reviewer (a previous merge's), silent for ten
  // minutes: read during a stage with no live pi run, it would show stale turns/context and
  // a false `no pi output` flag counted against a run that ended long ago.
  const file = writePiLog(root, "clean", [
    GATE_SESSION(root, "clean"),
    assistantLine("an old review", { tokens: 40_000 }),
    toolStart("bash", { command: "npm test" }),
  ]);
  backdate(file, 10 * 60_000);
  const s = freshRunnerState("clean");
  const startedAt = Date.now() - 90_000;
  for (const [stage, label] of [
    ["rebasing", "rebasing"],
    ["check-wait", "waiting to check"],
    ["build-check", "checking"],
    ["resolve-wait", "waiting to resolve conflicts"],
    ["merging", "finishing the merge"],
  ] as const) {
    const phase = rolePhase(s, true, root, false, null, false, { status: "merging", startedAt, stage });
    assert.match(phase, new RegExp(`^merging 1m3[01]s · ${label}$`), `${stage}: ${phase}`);
  }
});

// The per-stage elapsed (PLANS.md 2026-10-15): a merge cell carrying stageSince appends it
// after the stage for every staged arm (build-check/merging and the reviewing/resolving tail),
// and omits it when absent, so an older generation's cell keeps its current label.
test("rolePhase appends the per-stage elapsed after a staged merge, when the cell carries stageSince", () => {
  const s = freshRunnerState("clean");
  const startedAt = Date.now() - 90_000; // 90s of merge → "1m30s"
  const stageSince = Date.now() - 30_000; // 30s in THIS stage → "30s"
  // build-check (a plain staged arm): the stage elapsed appends after the stage.
  assert.equal(
    rolePhase(s, true, undefined, false, undefined, false, { status: "merging", startedAt, stage: "build-check", stageSince }),
    "merging 1m30s · checking 30s",
  );
  // Without stageSince the current label is unchanged (the old generation's cell).
  assert.equal(
    rolePhase(s, true, undefined, false, undefined, false, { status: "merging", startedAt, stage: "build-check" }),
    "merging 1m30s · checking",
  );
  // reviewing (a scrutinized arm): the stage elapsed renders before the in-flight detail tail;
  // without a log the tail is the bare staged label carrying it.
  assert.equal(
    rolePhase(s, true, undefined, false, null, false, { status: "merging", startedAt, stage: "reviewing", stageSince }),
    "merging 1m30s · reviewing 30s",
  );
  assert.equal(
    rolePhase(s, true, undefined, false, null, false, { status: "merging", startedAt, stage: "reviewing" }),
    "merging 1m30s · reviewing",
  );
});

test("the reviewing merge stage carries the reviewer run's live detail, timed from the merge", () => {
  const root = tmpdir();
  // The merge's reviewer writes the role's own raw log from its merge slot worktree — the gate
  // accumulator, exactly what a reviewing run's cell reads (BUGS.md 2026-09-22).
  writePiLog(root, "clean", [
    SESSION, // the authoring role's finished run
    assistantLine("the author's work", { tokens: 9_000 }),
    JSON.stringify({ type: "tumwater_run", label: "review" }),
    GATE_SESSION(root, "clean"),
    assistantLine("reviewing the diff", { tokens: 22_000 }),
    toolStart("bash", { command: "npm test" }),
  ]);
  const s = freshRunnerState("clean");
  // The authoring run started an hour ago; the cell's elapsed is the MERGE's (90s), and
  // the frame's `live` for a non-running role is null — the branch reads the gate itself.
  s.lastRunStartedAt = Date.now() - 3_600_000;
  const phase = rolePhase(s, true, root, false, null, false, { status: "merging", startedAt: Date.now() - 90_000, stage: "reviewing" });
  assert.match(phase, /^merging 1m3[01]s · reviewing · turn 2 · ctx 22\.0k · bash npm test$/, `unexpected shape: ${phase}`);

  // No log to read (or no root): the honest stage label alone.
  const bare = rolePhase(s, true, undefined, false, null, false, { status: "merging", startedAt: Date.now() - 90_000, stage: "reviewing" });
  assert.equal(bare, "merging 1m30s · reviewing");
});

test("the resolving merge stage carries the conflict resolver's live detail, not the review's", () => {
  const root = tmpdir();
  // The verification's reviewer finished; the merge's resolver then started as another gate run,
  // and its `tumwater_run` marker reset the gate accumulator — the cell counts the resolver's
  // turns only.
  writePiLog(root, "clean", [
    JSON.stringify({ type: "tumwater_run", kind: "gate", label: "review" }),
    GATE_SESSION(root, "clean"),
    assistantLine("the review", { tokens: 50_000 }),
    assistantLine("VERDICT: approve", { tokens: 51_000 }),
    JSON.stringify({ type: "tumwater_run", kind: "gate" }),
    GATE_SESSION(root, "clean"),
    assistantLine("resolving PLANS.md", { tokens: 12_000 }),
    toolStart("bash", { command: "grep -n '<<<<<<<' PLANS.md" }),
  ]);
  const mergeCell = { status: "merging", startedAt: Date.now() - 90_000, stage: "resolving" } as const;
  const phase = rolePhase(freshRunnerState("clean"), true, root, false, null, false, mergeCell);
  assert.match(phase, /^merging 1m3[01]s · resolving conflicts · turn 2 · ctx 12\.0k · bash grep/, `unexpected shape: ${phase}`);
  assert.equal(rolePhase(freshRunnerState("clean"), true, undefined, false, null, false, mergeCell), "merging 1m30s · resolving conflicts");
});

test("a merge cell with no recorded start renders the bare `merge` head", () => {
  // A change record from an older writer can carry no startedAt (the marker shape allows it):
  // no honest elapsed exists, so the head degrades to the bare label — staged or not.
  const s = freshRunnerState("feature");
  assert.equal(
    rolePhase(s, true, undefined, false, undefined, false, { status: "merging", startedAt: undefined, stage: "merging" }),
    "merging · finishing the merge",
  );
  assert.equal(
    rolePhase(s, true, undefined, false, undefined, false, { status: "merging", startedAt: undefined }),
    "merging",
  );
});

test("a new merge's reviewing cell starts at its run's label line, not at the previous review's counts", () => {
  const root = tmpdir();
  // A previous review ran to completion; the next merge's reviewer has only written its
  // label line so far (runPi writes it before pi spawns). The stage already says reviewing.
  writePiLog(root, "clean", [
    JSON.stringify({ type: "tumwater_run", label: "review" }),
    GATE_SESSION(root, "clean"),
    assistantLine("the previous review", { tokens: 50_000 }),
    assistantLine("VERDICT: approve", { tokens: 51_000 }),
    toolStart("read", { path: "src/old.ts" }),
    JSON.stringify({ type: "tumwater_run", label: "review" }),
  ]);
  const phase = rolePhase(freshRunnerState("clean"), true, root, false, null, false, {
    status: "merging",
    startedAt: Date.now() - 5_000,
    stage: "reviewing",
  });
  assert.match(phase, /^merging \ds · reviewing · turn 1$/, `the previous review bled through: ${phase}`);
});

test("rolePhase describes each role state", () => {
  const s = freshRunnerState("clean");
  assert.equal(rolePhase(s, false), "stopped");
  assert.equal(rolePhase(s, true), "due");
  s.running = true;
  assert.equal(rolePhase(s, true), "working");
  s.running = false;
  s.nextRunAt = Date.now() + 90_000;
  // Sleeping is a present state: the label shows the remaining duration ("for …"),
  // not a future start ("in …"). 90s buckets to "2m" in humanSeconds.
  assert.match(rolePhase(s, true), /^sleeping \(for 2m\)$/);
  const d = freshRunnerState("director");
  assert.equal(rolePhase(d, true), "ready for messages");
});

// BUGS.md 2026-09-24 — the display must mirror the concurrency cap: a run parked in the
// semaphore queue holds no permit, so it renders its true state (`waiting to start`) and stays
// out of the active set an operator counts against maxConcurrent.
test("a parked waiter renders `waiting to start` and stays out of the active set", () => {
  const s = freshRunnerState("clean");
  s.running = true;
  s.parkedSince = Date.now() - 5_000;
  assert.match(rolePhase(s, true), /^waiting to start 5s$/);
  // Permit granted (the orchestrator clears parkedSince at acquire): the same role becomes
  // an active, permit-holding working run again.
  s.parkedSince = undefined;
  assert.equal(rolePhase(s, true), "working");
  // The parked label is not an active phase: sortRolesByState puts it behind the working and
  // merge rows, so active-row counting never includes a waiter.
  const sorted = sortRolesByState([
    { role: "clean", phase: "waiting to start 5s" },
    { role: "feature", phase: "working 5s" },
    { role: "bugfix", phase: "merging 5s" },
  ]);
  assert.deepEqual(sorted.map((r) => r.role), ["bugfix", "feature", "clean"]);
});

// Director counts part 2/6: the running director holds a permit like every run (part 1/6),
// so it renders through the same workingDetail path — a plain `working` row in the cap's
// active set, ranked with the live work, and a parked one reads `waiting to start` from
// parkedSince like any parked run.
test("a running director renders a plain working row, in the cap's active set", (t) => {
  const d = freshRunnerState("director");
  d.running = true;
  assert.equal(rolePhase(d, true), "working");
  assert.equal(rolePhase(freshRunnerState("director"), true), "ready for messages", "an idle director keeps its exempt label");
  const root = tmpdir();
  pinDate(t); // then seeding and formatting read the same instant
  d.lastRunStartedAt = Date.now() - 90_000;
  assert.equal(rolePhase(d, true, root), "working 1m30s");
  // Its label is a permit-holder phase: the cap-mirroring active set counts it.
  assert.equal(isActivePhase(rolePhase(d, true)), true);
  assert.equal(isActivePhase("working 5s"), true);
  assert.equal(isActivePhase("merging 5s"), true);
  // It ranks with the live work (rank 0) and sorts by the shared comparator.
  assert.equal(roleRank("working 1m"), 0);
  const sorted = sortRolesByState([
    { role: "clean", phase: "queued" },
    { role: "director", phase: "working 1m" },
    { role: "feature", phase: "working 5s" },
  ]);
  assert.deepEqual(sorted.map((r) => r.role), ["director", "feature", "clean"]);
  // A parked director holds no permit yet: it reads `waiting to start` and stays out of the
  // active set, like any parked waiter.
  const parked = freshRunnerState("director");
  parked.running = true;
  parked.parkedSince = Date.now() - 5_000;
  assert.match(rolePhase(parked, true, root), /^waiting to start /);
  assert.equal(isActivePhase(rolePhase(parked, true, root)), false);
});

// The stuck alert filters on `inFlight` alone: the running director's phase is a permit-holder
// `working` label now, so a stalled director raises it through the same flag as every role.
test("a stalled running director raises the stuck alert through inFlight", () => {
  const snap = snapshotWith([{ role: "director" }]);
  const stalled = [{ role: "director", phase: "working 6m · tool call stalled: bash find /", errorStreak: false, inFlight: true }];
  assert.ok(
    teamAlerts(snap, [], stalled, Date.now()).some((a) => a.key === "stuck"),
    "a stalled director is stuck like any other in-flight role",
  );
  const idle = [{ role: "director", phase: "ready for messages", errorStreak: false, inFlight: false }];
  assert.equal(
    teamAlerts(snap, [], idle, Date.now()).some((a) => a.key === "stuck"),
    false,
    "an idle director raises nothing",
  );
});

// Per-role quiet hours (PLANS.md quietHoursPerRole): an idle role inside its own window
// reads the team gate's own quiet wording, scoped to its window — `quiet until <end>`.
test("rolePhase reads quiet until <end> for idle roles held by their own quietHoursPerRole window", () => {
  const s = freshRunnerState("feature");
  // Not held: ordinary phase labels are untouched.
  assert.equal(rolePhase(s, true, undefined, false, null, false, undefined, false), "due");
  // Held by its own wrapping window: the team badge's wording with the role's own end.
  assert.equal(
    rolePhase(s, true, undefined, false, null, false, undefined, false, "23:00-07:00"),
    "quiet until 07:00",
  );
  // The role's own schedule is more specific than the team's budget pause.
  assert.equal(
    rolePhase(s, true, undefined, true, null, false, undefined, false, "23:00-07:00"),
    "quiet until 07:00",
  );
  // User intent still wins: an operator-paused role reads `paused` even inside its window.
  assert.equal(
    rolePhase(s, true, undefined, false, null, true, undefined, false, "23:00-07:00"),
    "paused",
  );
  // In-flight runs finish even while held — only NEW runs are blocked.
  const running = freshRunnerState("feature");
  running.running = true;
  assert.equal(
    rolePhase(running, true, undefined, false, null, false, undefined, false, "23:00-07:00"),
    "working",
  );
});

// The disk floor (plans/disk-floor.md, part 4/4): an idle role reads `waiting: low disk` while the
// gate holds — the team-wide verdict, ranked with the budget pause. In-flight runs keep
// their detail, the director keeps its prompt label, and a stopped orchestrator still reads
// stopped.
test("rolePhase reads waiting: low disk for idle roles while the disk floor holds", () => {
  const s = freshRunnerState("feature");
  assert.equal(rolePhase(s, true, undefined, false, null, false, undefined, false, undefined, false), "due");
  assert.equal(rolePhase(s, true, undefined, false, null, false, undefined, false, undefined, true), "waiting: low disk");
  const d = freshRunnerState("director");
  assert.equal(rolePhase(d, true, undefined, false, null, false, undefined, false, undefined, true), "ready for messages");
  const running = freshRunnerState("feature");
  running.running = true;
  assert.equal(rolePhase(running, true, undefined, false, null, false, undefined, false, undefined, true), "working");
  assert.equal(rolePhase(s, false, undefined, false, null, false, undefined, false, undefined, true), "stopped");
});

// A self-redeploy holding new runs (BuildStatus.restartHold): every idle role names the hold and
// the step it is in, instead of reading as an ordinary idle while the whole team stands still
// (2026-10-30). In-flight runs keep their detail — the drain waits for them — and the disk floor,
// which needs the operator, outranks it.
test("rolePhase and roleRowCells read waiting: update with the hold's step while a self-redeploy holds", () => {
  const s = freshRunnerState("feature");
  const hold = "waiting: update — checking main bbbbbbbb";
  const phase = (state: typeof s, diskHeld: boolean) =>
    rolePhase(state, true, undefined, false, null, false, undefined, false, undefined, diskHeld, false, undefined, undefined, hold);
  assert.equal(phase(s, false), hold);
  assert.equal(roleRank(hold), 3, "a hold ranks with the other waiting states");
  assert.equal(phase(s, true), "waiting: low disk", "the disk floor names itself first");
  const running = freshRunnerState("feature");
  running.running = true;
  assert.equal(phase(running, false), "working", "a run the drain waits for keeps its live label");

  const snap = snapshotWith([{ role: "feature" }]);
  snap.running = true;
  const build = { sha: "a".repeat(40), builtAt: 1, stale: true, aheadCommits: 3, checkedHead: "b".repeat(40), restartPending: true };
  snap.build = { ...build, restartHold: { stage: "checking", since: Date.now() - 60_000 } };
  assert.equal(roleRowCells(snap, tmpdir(), s).phase, hold);
  snap.build = { ...build, restartHold: { stage: "compiling", since: Date.now() } };
  assert.equal(roleRowCells(snap, tmpdir(), s).phase, "waiting: update — compiling bbbbbbbb");
  snap.build = { ...build, restartHold: { stage: "finishing", since: Date.now(), runs: 2 } };
  assert.equal(roleRowCells(snap, tmpdir(), s).phase, "waiting: update — finishing 2 runs");
  snap.build = build;
  assert.ok(!roleRowCells(snap, tmpdir(), s).phase.startsWith("waiting: update"), "no published step: no hold claimed");
});

// New-project bootstrap (plans/work-ratio.md, part 2/2): an idle held role reads
// `waiting: bootstrap` — the team gate's own wording, ranked with the waiting: low disk. In-flight
// runs keep their detail, and a stopped orchestrator still reads stopped.
test("rolePhase reads waiting: bootstrap for idle roles while bootstrap holds", () => {
  const s = freshRunnerState("clean");
  assert.equal(rolePhase(s, true, undefined, false, null, false, undefined, false, undefined, false), "due");
  assert.equal(
    rolePhase(s, true, undefined, false, null, false, undefined, false, undefined, false, true),
    "waiting: bootstrap",
  );
  assert.equal(roleRank("waiting: bootstrap"), 3, "the hold ranks with the other paused states");
  assert.equal(roleRank("waiting: maintenance allowance used 32/32"), 3, "the allowance hold ranks as paused too");
  const running = freshRunnerState("clean");
  running.running = true;
  assert.equal(
    rolePhase(running, true, undefined, false, null, false, undefined, false, undefined, false, true),
    "working",
  );
  assert.equal(
    rolePhase(s, false, undefined, false, null, false, undefined, false, undefined, false, true),
    "stopped",
  );
});

// Parallel work instances, part 6/7: the idle/merge work text — the claim's title, the
// and null for everything else.
test("idleClaimText names the claimed entry, or why an extra instance is idle", () => {
  const now = Date.UTC(2026, 11, 1, 12);
  const claim = { file: "PLANS.md" as const, key: "plan a", title: "Plan A", at: now - 2 * 60 * 60_000, source: "assigned" as const };
  assert.equal(idleClaimText({ role: "feature", claim }, "due", now), "Plan A · claimed 2h ago");
  assert.equal(idleClaimText({ role: "feature", claim }, "sleeping (for 30m)", now), "Plan A · claimed 2h ago");
  assert.equal(idleClaimText({ role: "feature", claim }, "merging 3m", now), "Plan A · claimed 2h ago");
  // A healed foreign stamp (at: 0) reads the bare title, not a huge age.
  assert.equal(idleClaimText({ role: "feature", claim: { ...claim, at: 0 } }, "due", now), "Plan A");
  // No claim: null — the phase label carries any idle reason itself.
  assert.equal(idleClaimText({ role: "feature-2" }, "due", now), null);
  assert.equal(idleClaimText({ role: "feature" }, "due", now), null);
  assert.equal(idleClaimText({ role: "feature-2" }, "sleeping (for 30m)", now), null);
  assert.equal(idleClaimText({ role: "feature-2" }, "working 3m", now), null);
});

test("rolePhase names the scheduling poll's skip for a due, idle role", () => {
  const due = (role: string, extra: Partial<ReturnType<typeof freshRunnerState>>) => ({ ...freshRunnerState(role), nextRunAt: Date.now() - 1_000, ...extra });
  assert.equal(rolePhase(due("feature-2", { skipReason: "no-free-entry" }), true), "idle: no unclaimed plans");
  assert.equal(rolePhase(due("bugfix-2", { skipReason: "no-free-entry" }), true), "idle: no unclaimed bugs");
  assert.equal(rolePhase(due("feature", { skipReason: "claim-hold" }), true), "idle: another feature instance is working on it");
  assert.equal(rolePhase(due("clean", { skipReason: "deferred-backlog" }), true), "deferred (backlog open)");
  assert.equal(rolePhase(due("clean", { skipReason: "deferred-no-work" }), true), "deferred (no new work)");
  assert.equal(rolePhase(due("plan", { skipReason: "deferred-plans-full" }), true), "deferred (plans full)");
  // A runner the poll declined and will keep declining never reads the bare "due — starts
  // on the next poll": the multi-instance cap, the maintenance headroom, the maintenance mode
  // and the yield-stretched gap each record a skipReason the cell names.
  assert.equal(rolePhase(due("feature-2", { skipReason: "instances-full" }), true), "idle: every feature instance is busy");
  assert.equal(rolePhase(due("clean", { skipReason: "maintenance-due-cap" }), true), "waiting: maintenance allowance spent this poll");
  assert.equal(
    rolePhase(due("feature", { skipReason: "maintenance-mode" }), true),
    "idle: maintenance mode is on — feature work waits",
  );
  assert.equal(rolePhase(due("clean", { skipReason: "yield-gap", recentOutcomes: "n".repeat(16) }), true), "idle: waiting out its yield gap ×4");
  assert.equal(rolePhase(due("clean", {}), true), "due");
  assert.match(rolePhase(due("clean", { skipReason: "claim-hold", nextRunAt: Date.now() + 600_000 }), true), /^sleeping \(/);
  assert.match(rolePhase(due("clean", { skipReason: "claim-hold", running: true, lastRunStartedAt: Date.now() - 90_000 }), true), /^working/);
});

// The row's paused cell reads the scheduler's verdict (pausedRunners), not the raw marker:
// a breaker-paused instance 1 (marker `feature-1`) pauses `feature` only, never `feature-2`.
test("roleRowCells pauses only the role pausedRunners names, not its sibling instance", () => {
  const snap = snapshotWith([{ role: "feature" }, { role: "feature-2" }], undefined, false, ["feature-1"]);
  snap.pausedRunners = ["feature"];
  snap.running = true;
  const cellsFor = (role: string) => roleRowCells(snap, tmpdir(), freshRunnerState(role)).phase;
  const single = snapshotWith([{ role: "feature" }], undefined, false, ["feature"]);
  single.running = true;
  const expected = roleRowCells(single, tmpdir(), freshRunnerState("feature")).phase;
  assert.equal(cellsFor("feature"), expected);
  assert.match(expected, /paused/);
  assert.doesNotMatch(cellsFor("feature-2"), /paused/);
});

// The session-prune pass runs in the background (PLANS.md "Fast session cleanup" part 2a/2 and
// 2c/2): roles keep scheduling while it deletes, so the marker leaves every row's phase as it is
// without it, and no row reads a cleanup hold.
test("a session-prune marker leaves each row's phase unchanged", () => {
  const root = tmpdir();
  writePiLog(root, "feature", [SESSION, assistantLine("working", { tokens: 3_000 })]);
  const marker = { pid: 4242, task: "session-prune" as const, backend: "codex" as const, done: 10, total: 40, startedAt: Date.now() - 60_000, halfStartedAt: Date.now() - 60_000, updatedAt: Date.now() };
  const idle = freshRunnerState("feature");
  idle.nextRunAt = Date.now() - 60_000; // an overdue next run: the countdown a hold would replace
  const snap = snapshotWith([{ role: "feature" }]);
  snap.running = true;
  const withoutMarker = roleRowCells(snap, root, idle).phase;
  snap.maintenance = marker;
  assert.equal(roleRowCells(snap, root, idle).phase, withoutMarker, "an idle row shows the phase it shows without the marker");
  assert.notEqual(roleRowCells(snap, root, idle).phase, "held: session cleanup");
  const running = freshRunnerState("feature");
  running.running = true;
  running.lastRunStartedAt = Date.now() - 5_000;
  assert.match(roleRowCells(snap, root, running).phase, /^working /);
});

test("roleRowCells reports prompt/cacheRead for idle roles but 0 while a run is in flight", () => {
  const repo = tmpdir();
  const idle = freshRunnerState("feature");
  idle.promptTokens = 46_500;
  idle.cacheReadTokens = 31_000;
  idle.preEditPromptTokens = 12_000;
  const snap = snapshotWith([{ role: "feature", promptTokens: 46_500, cacheReadTokens: 31_000, preEditPromptTokens: 12_000 }]);
  const cells = roleRowCells(snap, repo, idle);
  assert.equal(cells.prompt, 46_500);
  assert.equal(cells.cacheRead, 31_000);
  assert.equal(cells.preEdit, 12_000);

  const running = freshRunnerState("feature");
  running.running = true;
  running.promptTokens = 100;
  running.cacheReadTokens = 80;
  running.preEditPromptTokens = 50;
  running.lastRunStartedAt = Date.now() - 5_000;
  const runningSnap = snapshotWith([{ role: "feature", running: true, promptTokens: 100, cacheReadTokens: 80, preEditPromptTokens: 50 }]);
  runningSnap.running = true;
  const runningCells = roleRowCells(runningSnap, repo, running);
  assert.equal(runningCells.prompt, 0, "a mid-run partial fold never reads as the last completed run");
  assert.equal(runningCells.cacheRead, 0);
  assert.equal(runningCells.preEdit, 0);
});
