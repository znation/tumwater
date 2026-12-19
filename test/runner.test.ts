/** First slice of the runner e2e suite (runner-2…5.test.ts and runner-red-main.test.ts
 * are the others)
 * —
 * split so node --test runs the slices in parallel processes: top-level tests within one file
 * run sequentially, while each test FILE gets its own process (and its own PATH, which
 * fakePi's global PATH swap requires). The slices are balanced by measured per-test duration
 * (~26 s each at 2026-09-21); keep them roughly equal when moving tests between the files. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { initProject } from "../src/init/init.js";
import { defaultConfig, customRoleNames, loadConfig } from "../src/config/config.js";
import { enqueueRolePrompt, inboxSize } from "../src/inbox/inbox.js";
import { DIRECTOR_ROLE } from "../src/roles/roles.js";
import { loadRunnerState } from "../src/runner/runner-state-load.js";
import { configRequestPath, mergeRefName, piLogPath, slotsStatePath } from "../src/paths.js";
import { readQaCoverage, recordFlow } from "../src/observer/qa-coverage.js";
import { eventsOfType, warningMessages } from "./fixtures/log-fixtures.js";
import { makeRoleRunner, roleWt } from "./fixtures/runner-fixtures.js";
import { readSlotsState } from "../src/git/slots-state.js";
import { mergeHead } from "./fixtures/orchestrator-fixtures.js";
import { initializedRepo, mainSha, makeRepo, sh, tmpdir } from "./fixtures/repo-fixtures.js";
import { withPi, withIdlePi, logFlagsTo, TOUCH_SESSION } from "./fakes/fake-pi.js";
import { waitForLogLines, watchdogClock } from "./helpers/wait.js";
import { APPROVE_PI, assistantLine, thinkingOnlyLine } from "./fixtures/pi-events.js";

test("a run that changes files commits and merges to main", async () => {
  const repo = await initializedRepo();
  const script = [
    // The review gate (enabled by default) runs after the commit: approve with zero usage so
    // the run's token assertions below see only the author run.
    APPROVE_PI,
    `printf '%s\n' '${assistantLine("done\nSUMMARY: add hello file", { tokens: 42, output: 42, cost: 0.05 })}'`,
    `echo hello > hello.txt`,
  ].join("\n");
  await withPi(script, async () => {
    const runner = makeRoleRunner(repo, "improve");
    const outcome = await runner.run();
    // Merge queue 3/5: the run ends at commit + pin — the merge is the orchestrator's
    // separate step, and mergeHead drives it through the merge pipeline's own verification and
    // merge, so the whole flow below is the production path.
    assert.equal(outcome.result, "queued");
    assert.equal(outcome.summary, "add hello file");
    assert.equal(await mergeHead(repo, runner, defaultConfig(), "improve"), "changed");
    assert.ok(fs.existsSync(path.join(repo, "hello.txt")));
    assert.match(sh(repo, "git", "log", "-1", "--format=%s"), /tumwater\(improve\): add hello file/);
    assert.equal(runner.state.commits, 1);
    assert.equal(runner.state.backoffSeconds, 0);
    assert.equal(runner.state.generatedTokens, 42);
    assert.equal(runner.state.peakContextTokens, 42);
  });
});

// Model-tiers part 2/8 (PLANS.md): the model each run starts on rides on the run_start
// event — run_start names the role's resolved config (the budget fallback included, since the
// gate swaps the runner's config to the fallback pair).
test("run_start records the model each run starts on", async () => {
  const repo = await initializedRepo();
  const script = [
    // The review gate (enabled by default) runs after the commit: approve with zero usage so
    // the run's token assertions below see only the author run.
    APPROVE_PI,
    `printf '%s\n' '${assistantLine("done\nSUMMARY: add hello file", { tokens: 42, output: 42, cost: 0.05 })}'`,
    `echo hello > hello.txt`,
  ].join("\n");
  await withPi(script, async () => {
    const config = defaultConfig();
    config.model = "prov/m1";
    const runner = makeRoleRunner(repo, "improve", config);
    const outcome = await runner.run();
    assert.equal(outcome.result, "queued");
    // The review gate runs in the merge slot (mergeHead), not inside run().
    assert.equal(await mergeHead(repo, runner, config, "improve"), "changed");
    const starts = eventsOfType(repo, "run_start");
    assert.equal(starts[starts.length - 1]!.model, "prov/m1");
  });
});

test("run_start omits model when none is configured (pi's own default)", async () => {
  const repo = await initializedRepo();
  const script = [
    APPROVE_PI,
    `printf '%s\n' '${assistantLine("done\nSUMMARY: add hello file", { tokens: 42, output: 42, cost: 0.05 })}'`,
    `echo hello > hello.txt`,
  ].join("\n");
  await withPi(script, async () => {
    const runner = makeRoleRunner(repo, "improve");
    const outcome = await runner.run();
    assert.equal(outcome.result, "queued");
    assert.equal(await mergeHead(repo, runner, defaultConfig(), "improve"), "changed");
    const starts = eventsOfType(repo, "run_start");
    assert.equal("model" in starts[starts.length - 1]!, false);
  });
});

test("a full run → review → merge cycle merges on a repo whose only branch is trunk (portability 2/7)", async () => {
  // The branch plumbing is parameterized end to end; this pins that nothing named "main"
  // leaks into the merge path: rename the only branch to trunk BEFORE init, so no main
  // exists anywhere, and the commit must merge on trunk.
  const repo = makeRepo();
  sh(repo, "git", "branch", "-m", "main", "trunk");
  await initProject(repo, "A trunk-based project.");
  const script = [
    APPROVE_PI,
    `printf '%s\n' '${assistantLine("done\nSUMMARY: add hello file", { tokens: 10, output: 10, cost: 0 })}'`,
    `echo hello > hello.txt`,
  ].join("\n");
  await withPi(script, async () => {
    const config = defaultConfig();
    const runner = makeRoleRunner(repo, "improve", config, "trunk");
    const outcome = await runner.run();
    assert.equal(outcome.result, "queued");
    assert.equal(
      await mergeHead(repo, runner, config, "improve", "trunk"),
      "changed",
      "the merge completes on trunk, the only branch there is",
    );
    assert.ok(fs.existsSync(path.join(repo, "hello.txt")));
    assert.equal(sh(repo, "git", "symbolic-ref", "--short", "HEAD"), "trunk");
    assert.match(sh(repo, "git", "log", "-1", "--format=%s"), /tumwater\(improve\): add hello file/);
  });
});

test("a changed run schedules its next run at the role's own interval, not the global", async () => {
  // AC3 chain (plans/steward-role.md): applyRunOutcome's branches and configForRole's
  // resolution are unit-covered; this pins the link between them — that run() resolves
  // the per-role override once at the top and hands it to the scheduler. A role with a
  // slow clock (3600 s) over the fast global (20 s) must land its next run ~1 h out, not
  // 20 s: a read of config.minRunIntervalSeconds directly would have scheduled it in seconds.
  const repo = await initializedRepo();
  const script = [
    APPROVE_PI,
    `printf '%s\n' '${assistantLine("done\nSUMMARY: add hello file", { tokens: 42, output: 42, cost: 0.05 })}'`,
    `echo hello > hello.txt`,
  ].join("\n");
  await withPi(script, async () => {
    const config = defaultConfig();
    assert.equal(config.minRunIntervalSeconds, 20, "the global stays fast");
    config.roles.improve = { enabled: true, minRunIntervalSeconds: 3600 };
    const runner = makeRoleRunner(repo, "improve", config);
    assert.equal((await runner.run()).result, "queued");
    // The persisted state — what a restarted process would read — schedules ~1 h out.
    const s = loadRunnerState(repo, "improve");
    const ended = s.lastRunEndedAt;
    assert.ok(ended !== undefined, "the run recorded its end time");
    const gapMs = s.nextRunAt - ended;
    assert.ok(
      Math.abs(gapMs - 3_600_000) < 10_000,
      `next run is ~1 h after the run ended, got ${gapMs} ms`,
    );
  });
});

test("gen / peak ctx are per-run windows: a second run does not accumulate on the first", async () => {
  const repo = await initializedRepo();
  // The fake pi counts its invocations in a file OUTSIDE the worktree (so it never dirties
  // the tree) and reports different usage per call, giving two runs known distinct totals.
  const counter = path.join(tmpdir(), "pi-calls");
  fs.writeFileSync(counter, "0");
  const line1 = assistantLine("first run\nSUMMARY: first", { tokens: 42, output: 42, cost: 0.05 });
  const line2 = assistantLine("second run\nSUMMARY: second", { tokens: 7, output: 7, cost: 0.01 });
  const script = APPROVE_PI + "\n" +
    `n=$(cat '${counter}'); n=$((n+1)); echo $n > '${counter}'\n` +
    `[ "$n" -eq 1 ] && { printf '%s\n' '${line1}'; echo one > t.txt; } || { printf '%s\n' '${line2}'; echo two >> t.txt; }`;
  await withPi(script, async () => {
    // Post-merge review is OFF for this test: the second mergeHead's drain starts the review the
    // first merge queued as a run of this same runner (plans/review-as-run.md part 2c), and that
    // review run's beginRun resets the per-run window this test pins — an approve-only review
    // folds no usage, so the window would read 0 instead of the second author run's 7. With the
    // review off, the window holds exactly the two author runs' totals.
    const config = defaultConfig();
    config.review.enabled = false;
    const runner = makeRoleRunner(repo, "improve", config);
    assert.equal((await runner.run()).result, "queued");
    // After the first completed run + its merge the state file holds that run's usage only.
    assert.equal(await mergeHead(repo, runner, config, "improve"), "changed");
    assert.equal(runner.state.generatedTokens, 42);
    assert.equal(runner.state.peakContextTokens, 42);
    assert.equal(loadRunnerState(repo, "improve").generatedTokens, 42);

    assert.equal((await runner.run()).result, "queued");
    assert.equal(await mergeHead(repo, runner, config, "improve"), "changed");
    // The second run's totals REPLACE the first — not summed onto it (the old cumulative
    // bug showed 49 here). Peak ctx is a per-run window too: 7, not max(42, 7).
    assert.equal(runner.state.generatedTokens, 7);
    assert.equal(runner.state.peakContextTokens, 7);
    const onDisk = loadRunnerState(repo, "improve");
    assert.equal(onDisk.generatedTokens, 7);
    assert.equal(onDisk.peakContextTokens, 7);
    // Lifetime counters are untouched by the per-run reset.
    assert.equal(runner.state.runs, 2);
    assert.equal(runner.state.commits, 2);
  });
});

test("a nothing-to-do run backs off without committing", async () => {
  const repo = await initializedRepo();
  await withIdlePi(async () => {
    const config = defaultConfig();
    const runner = makeRoleRunner(repo, "clean", config);
    const before = mainSha(repo);
    const first = await runner.run();
    assert.equal(first.result, "no_change");
    assert.equal(mainSha(repo), before);
    assert.equal(runner.state.backoffSeconds, config.idleBackoff.initialSeconds);
    const second = await runner.run();
    assert.equal(second.result, "no_change");
    assert.equal(
      runner.state.backoffSeconds,
      config.idleBackoff.initialSeconds * config.idleBackoff.factor,
    );
    assert.ok(runner.state.nextRunAt > Date.now());
  });
});

// plans/model-check.md busy part 1/2: the runner keeps the latest answer time per pair, so the
// model check can tell a server that is busy answering the team from a dead one. The parser-side
// edge is pinned in pi-parser.test.ts; this pins the runner end: the answer arrives through the
// real spawn+parse path, lands under the run's seam pair, and survives the run ending.

test("an authoring run records when its pair answered, per pair, and keeps it after the run", async () => {
  const repo = await initializedRepo();
  const config = defaultConfig();
  config.provider = "local";
  config.model = "flint";
  // One open request answered: pi's message_start goes out, a content-bearing delta answers it,
  // and the run finishes nothing-to-do (so nothing else about the run matters here).
  const script = [
    `printf '%s\\n' '${JSON.stringify({
      type: "message_start",
      message: { role: "assistant", content: [], provider: "local", model: "flint", stopReason: "pending" },
    })}'`,
    `printf '%s\\n' '${JSON.stringify({
      type: "message_update",
      assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "looking" },
    })}'`,
    `printf '%s\\n' '${assistantLine("TUMWATER_NOTHING_TO_DO")}'`,
  ].join("\n");
  await withPi(script, async () => {
    const runner = makeRoleRunner(repo, "clean", config);
    const before = Date.now();
    const outcome = await runner.run();
    assert.equal(outcome.result, "no_change");
    const answered = runner.lastAnsweredAt("local/flint");
    assert.ok(typeof answered === "number", "the seam pair got an answer timestamp");
    assert.ok(answered! >= before, "recorded during the run, not before it started");
    assert.ok(answered! <= Date.now(), "recorded by now");
    assert.equal(runner.lastAnsweredAt("other/pair"), null, "an unused pair has no record");
  });
});

// The qa observer's coverage ledger (plans/observer-roles.md 2/2): every run is a fresh
// session, so the only memory of which flow it last exercised is the runtime file the harness
// writes from the reply's FLOW line. A passing cheap check changes no files, so it must still
// record; a run with no FLOW line records nothing and completes normally.

test("a qa no_change run records the FLOW line it emitted", async () => {
  const repo = await initializedRepo();
  await withPi(`printf '%s\n' '${assistantLine("checked status\nFLOW: status — passed\nTUMWATER_NOTHING_TO_DO")}'`, async () => {
    const runner = makeRoleRunner(repo, "qa");
    assert.equal((await runner.run()).result, "no_change");
    const coverage = readQaCoverage(repo);
    assert.equal(coverage.status?.result, "passed");
    assert.equal(typeof coverage.status?.lastRunAt, "number");
    assert.deepEqual(Object.keys(coverage), ["status"]);
  });
});

test("a qa run with no FLOW line records nothing and still completes", async () => {
  const repo = await initializedRepo();
  await withIdlePi(async () => {
    const runner = makeRoleRunner(repo, "qa");
    assert.equal((await runner.run()).result, "no_change");
    assert.deepEqual(readQaCoverage(repo), {});
  });
});

test("a qa run cut off before declaring its outcome does not advance the flow rotation", async () => {
  const repo = await initializedRepo();
  // Mid-run FLOW line, then a thinking-only final message (the cut-off signature) with no
  // nothing-to-do sentinel: the run never declared its outcome, so the flow must NOT be
  // recorded — the rotation must not skip a check that did not finish.
  const script = `printf '%s\n' '${assistantLine("checking status\nFLOW: status — passed")}'\n` +
    `printf '%s\n' '${thinkingOnlyLine("status looks", { output: 16 })}'`;
  await withPi(script, async () => {
    const runner = makeRoleRunner(repo, "qa");
    assert.equal((await runner.run()).result, "no_change");
    assert.deepEqual(readQaCoverage(repo), {});
  });
});

test("a qa run that files a bug records the bug result and its headline", async () => {
  const repo = await initializedRepo();
  const script = [
    `printf '%s\n' '${assistantLine("found one\nSUMMARY: status --json omits the fallback badge\nFLOW: status — bug")}'`,
    `printf '%s\n' '- status --json omits the fallback badge' >> BUGS.md`,
  ].join("\n");
  await withPi(script, async () => {
    const runner = makeRoleRunner(repo, "qa");
    assert.equal((await runner.run()).result, "queued");
    const coverage = readQaCoverage(repo);
    assert.equal(coverage.status?.result, "bug");
    assert.equal(coverage.status?.summary, "status --json omits the fallback badge");
  });
});

test("a qa run's prompt carries the rendered coverage block from the ledger", async () => {
  const repo = await initializedRepo();
  // Seed a ledger so the block has content; the shim only emits a FLOW line when it sees the
  // rendered block in its own arguments, so a run whose prompt omitted it would record nothing.
  recordFlow(repo, "status", "passed", undefined, Date.now() - 4 * 60 * 60 * 1000);
  const script = `for a in "$@"; do case "$a" in *"least recently exercised first"*) ` +
    `printf '%s\n' '${assistantLine("checked logs\nFLOW: logs — passed\nTUMWATER_NOTHING_TO_DO")}'; exit 0;; esac; done\n` +
    `printf '%s\n' '${assistantLine("TUMWATER_NOTHING_TO_DO")}'`;
  await withPi(script, async () => {
    const runner = makeRoleRunner(repo, "qa");
    assert.equal((await runner.run()).result, "no_change");
    assert.equal(readQaCoverage(repo).logs?.result, "passed", "the coverage block reached the qa prompt");
  });
});

test("a nothing-to-do declaration in an intermediate turn does not warn (regression)", async () => {
  const repo = await initializedRepo();
  // pi declares nothing-to-do, then emits a closing remark afterwards; no file changes.
  const script = `printf '%s\n' '${assistantLine("TUMWATER_NOTHING_TO_DO")}'\n` +
    `printf '%s\n' '${assistantLine("all done")}'`;
  await withPi(script, async () => {
    const runner = makeRoleRunner(repo, "clean");
    assert.equal((await runner.run()).result, "no_change");
    const warnings = eventsOfType(repo, "warning");
    assert.deepEqual(warnings, [], "no spurious warning when the sentinel was declared mid-run");
  });
});

test("a non-compliant run warns and notes a truncated final message", async () => {
  const repo = await initializedRepo();
  await withPi(`printf '%s\n' '${assistantLine("hmm, let me think", { stopReason: "length" })}'`, async () => {
    const runner = makeRoleRunner(repo, "clean");
    assert.equal((await runner.run()).result, "no_change");
    const [warning] = eventsOfType(repo, "warning");
    assert.ok(warning, "expected exactly one warning");
    assert.match(String(warning.message), /stopReason=length/);
  });
});

test("a silent run warns that no assistant text was captured", async () => {
  const repo = await initializedRepo();
  await withPi(`exit 0`, async () => {
    const runner = makeRoleRunner(repo, "clean");
    assert.equal((await runner.run()).result, "no_change");
    const [warning] = eventsOfType(repo, "warning");
    assert.ok(warning, "expected exactly one warning");
    assert.match(String(warning.message), /no assistant text/);
  });
});

test("a failing pi run records an error and backs off", async () => {
  const repo = await initializedRepo();
  await withPi(`echo 'pi exploded' >&2\nexit 1`, async () => {
    const runner = makeRoleRunner(repo, "clean");
    const outcome = await runner.run();
    assert.equal(outcome.result, "error");
    assert.ok(runner.state.lastError);
    assert.ok(runner.state.backoffSeconds > 0);
  });
});

test("consecutive error runs raise one warning per episode, not one per run", async () => {
  // BUGS.md 2026-09-15: 44 identical error runs across every runner raised no alarm. The
  // streak crossing fires exactly one warning per episode — the fourth failure deepens the
  // episode without re-warniing, and a healthy run re-arms it for the next episode.
  const repo = await initializedRepo();
  await withPi(`echo 'git is broken' >&2\nexit 1`, async () => {
    const runner = makeRoleRunner(repo, "clean");
    const warnings = () => eventsOfType(repo, "warning");
    assert.equal((await runner.run()).result, "error");
    assert.equal((await runner.run()).result, "error");
    assert.equal(warnings().length, 0, "below the threshold there is no alarm");
    assert.equal((await runner.run()).result, "error");
    assert.equal(runner.state.consecutiveErrors, 3);
    const [w] = warnings();
    assert.ok(w, "the third consecutive failure crosses the threshold once");
    assert.match(String(w.message), /3 runs failed in a row: git is broken/);
    // A fourth failure deepens the episode without a second alarm.
    assert.equal((await runner.run()).result, "error");
    assert.equal(runner.state.consecutiveErrors, 4);
    assert.equal(warnings().length, 1);
    // The persisted state carries the streak, so a restarted observer reads "failing" too.
    const saved = loadRunnerState(repo, "clean");
    assert.equal(saved.lastResult, "error");
    assert.equal(saved.consecutiveErrors, 4);
  });
});

test("consecutive quiet kills raise one warning per episode, then drop the starved session", async (t) => {
  // BUGS.md 2026-09-18: quiet_killed was the only outcome with no cap, no backoff and no
  // alarm. The streak crossing warns once; the kill past the limit abandons the session
  // (fresh run) and backs off instead of retrying the starved session immediately forever.
  const repo = await initializedRepo();
  // One line, then silence — the quiet watchdog kills the run as hung.
  await withPi([`printf '%s\n' '${assistantLine("starting work")}'`, `exec sleep 60`].join("\n"), async () => {
    const config = defaultConfig();
    config.quietTimeoutSeconds = 1;
    config.runTimeoutSeconds = 3600;
    const clock = watchdogClock(t);
    const runner = makeRoleRunner(repo, "improve", config);
    const warnings = () => eventsOfType(repo, "warning");
    // Each run's run speaks once and then hangs; the kill is the watchdog's, on logical time.
    const quietKilledRun = async (n: number) => {
      const runDone = runner.run();
      await waitForLogLines(piLogPath(repo, "improve"), "starting work", n);
      clock.advance(10_000);
      return (await runDone).result;
    };
    // Two prior kills: this one crosses the threshold.
    runner.state.quietKillStreak = 2;
    assert.equal(await quietKilledRun(1), "quiet_killed");
    assert.equal(runner.state.quietKillStreak, 3);
    assert.equal(warnings().length, 1, "one warning at the threshold");
    assert.match(String(warnings()[0]?.message), /3 consecutive stalls \(no progress\)/);
    // Past the limit: no resume, and the runner climbs the idle ladder rather than retrying now.
    runner.state.quietKillStreak = 3;
    runner.state.resumePending = false;
    assert.equal(await quietKilledRun(2), "quiet_killed");
    assert.equal(runner.state.quietKillStreak, 4);
    assert.equal(runner.state.resumePending, false, "the starved session is abandoned");
    assert.ok(runner.state.backoffSeconds > 0, "the give-up backs off on the idle ladder");
    assert.equal(warnings().length, 1, "the warning is once per episode, not once per kill");
  });
});

// run() promises to never throw: runOnce's own error paths RETURN an "error" outcome, but
// any unexpected exception (a bug in a new code path, a failed git call, …) must be caught
// by run()'s defensive branch and degrade the same way. Without it the rejection would
// escape into the orchestrator's task wrapper as an unhandled rejection — crashing the whole
// team over one runner's surprise.
test("an unexpected throw inside runOnce degrades to an error result instead of escaping", async () => {
  const repo = await initializedRepo();
  const runner = makeRoleRunner(repo, "clean");
  const stubRunOnce = (impl: () => Promise<unknown>) => {
    (runner as unknown as { runOnce: () => Promise<unknown> }).runOnce = impl;
  };

  // An Error throw is recorded by its message.
  stubRunOnce(async () => {
    throw new Error("simulated internal failure");
  });
  const outcome = await runner.run();
  assert.equal(outcome.result, "error");
  assert.equal(runner.state.lastError, "simulated internal failure");

  // Scheduling continues as for any error run: the runner backs off (no hot-looping), the
  // running flag clears so the next poll can pick it up, and the result is persisted.
  assert.equal(runner.state.running, false);
  assert.equal(runner.state.lastResult, "error");
  assert.ok(runner.state.backoffSeconds > 0, "backed off instead of retrying immediately");
  assert.ok(runner.state.nextRunAt > Date.now(), "next run scheduled in the future");

  // The run stays observable: run_end lands with the error result and message.
  const ends = eventsOfType(repo, "run_end");
  assert.equal(ends.length, 1);
  assert.equal(ends[0]?.result, "error");
  assert.match(String(ends[0]?.error), /simulated internal failure/);
  // The run's wall-clock span rides the event, so the
  // failure digest can price the failure without pairing run_start by hand.
  assert.equal(typeof ends[0]?.durationMs, "number");
  assert.ok((ends[0]?.durationMs as number) >= 0);

  // A non-Error throw is recorded via String(), not as "undefined" or a crash.
  stubRunOnce(async () => {
    throw "raw failure value";
  });
  const outcome2 = await runner.run();
  assert.equal(outcome2.result, "error");
  assert.equal(runner.state.lastError, "raw failure value");
});

// Every run_end carries its wall-clock span — the contract the failure digest's fold and the
// error-run assertions above both rely on. The old omit-when-zero convention dropped the
// field whenever the run ended within the Date.now() millisecond it started (an instant
// early-abort error run — the shape a loaded machine produced once per few full-suite runs,
// turning this suite's own assertion flaky). Freezing the clock pins the same-millisecond
// span deterministically: the field must survive a 0 ms run.
test("a run_end carries durationMs even when the run spans no measurable time", async (t) => {
  const repo = await initializedRepo();
  const runner = makeRoleRunner(repo, "clean");
  (runner as unknown as { runOnce: () => Promise<unknown> }).runOnce = async () => {
    throw new Error("simulated internal failure");
  };
  t.mock.timers.enable({ apis: ["Date"], now: 1_700_000_000_000 });
  try {
    const outcome = await runner.run();
    assert.equal(outcome.result, "error");
    const [end] = eventsOfType(repo, "run_end");
    assert.equal(end?.result, "error");
    assert.match(String(end?.error), /simulated internal failure/);
    assert.equal(typeof end?.durationMs, "number");
    assert.equal(end?.durationMs, 0);
  } finally {
    t.mock.timers.reset();
  }
});

test("director skips with an empty inbox and runs a queued prompt", async () => {
  const repo = await initializedRepo();
  const script = [
    APPROVE_PI,
    `printf '%s\n' '${assistantLine("ok\nSUMMARY: honor user request")}'`,
    `echo req > request.txt`,
  ].join("\n");
  await withPi(script, async () => {
    const runner = makeRoleRunner(repo, "director");
    assert.equal((await runner.run()).result, "skipped");
    enqueueRolePrompt(repo, DIRECTOR_ROLE, "please add request.txt");
    const outcome = await runner.run();
    assert.equal(outcome.result, "queued");
    assert.equal(await mergeHead(repo, runner, defaultConfig(), "director"), "changed");
    assert.ok(fs.existsSync(path.join(repo, "request.txt")));
    assert.equal(inboxSize(repo, DIRECTOR_ROLE), 0, "a fulfilled prompt is not re-queued");
  });
});

// Harness-mediated config writes (plans/portability.md §3/7): the director's config request is
// consumed before any commit path — the runner is live on the ~2 s reload, no commit exists, and
// the request file never enters a diff.
test("a director run applies a config request without producing a commit", async () => {
  const repo = await initializedRepo();
  const script = [
    `printf '%s\n' '${assistantLine("done\nSUMMARY: add docs role")}'`,
    `printf '%s' '{"customRoles":[{"name":"docs","task":"Keep the examples current."}]}' > .tumwater-config-request.json`,
  ].join("\n");
  await withPi(script, async () => {
    const runner = makeRoleRunner(repo, "director");
    enqueueRolePrompt(repo, DIRECTOR_ROLE, "add a role named docs that keeps the examples current");
    // The request is not a worktree change: consumed and deleted before the dirty check, the
    // run is a fulfillment with nothing to commit (the orchestrator's reload starts the runner).
    assert.equal((await runner.run()).result, "no_change");
    assert.deepEqual(customRoleNames(loadConfig(repo)), ["docs"]);
    // The request was left at the run's cwd — the leased pooled slot (Director counts part
    // 4/6) — and consumed from there: roleWt resolves the slot the released run left.
    assert.ok(!fs.existsSync(configRequestPath(roleWt(repo, "director"))), "request consumed");
    assert.equal(
      sh(repo, "git", "log", "--oneline", "main..tumwater/director").trim(),
      "",
      "the request file never reaches a commit",
    );
  });
});

// Director counts part 4/6: the director's run leases a pooled slot like every role's —
// slots.json carries its run lease mid-run — authors on tumwater/director, and releases the
// slot detached and unpinned: its runs never resume, so nothing would ever claim a pin.
test("a director run leases a pooled slot and releases it detached and unpinned", async () => {
  const repo = await initializedRepo();
  const script = [
    // Snapshot the pool mid-run: the run's lease must already be in slots.json by then.
    `cp ${JSON.stringify(slotsStatePath(repo))} ${JSON.stringify(path.join(repo, "midrun-slots.json"))}`,
    `printf '%s\n' '${assistantLine("done\nSUMMARY: add hello file")}'`,
    `echo hello > hello.txt`,
  ].join("\n");
  await withPi(script, async () => {
    enqueueRolePrompt(repo, DIRECTOR_ROLE, "ship the hello file");
    const runner = makeRoleRunner(repo, "director");
    assert.equal((await runner.run()).result, "queued", "the run ends at the merge pin");
    // Mid-run: slots.json showed the run's lease on a pooled `_slot-<n>`.
    const midrun = JSON.parse(fs.readFileSync(path.join(repo, "midrun-slots.json"), "utf8"));
    const lease = midrun.slots.find(
      (slot: { lease: { role: string; purpose: string } | null; dir: string }) =>
        slot.lease?.role === DIRECTOR_ROLE && slot.lease.purpose === "run",
    ) as { dir: string } | undefined;
    assert.ok(lease, "slots.json shows no run lease for the director mid-run");
    assert.match(path.basename(lease.dir), /^_slot-\d+$/, "the director did not run on a pooled slot");
    // The run authored on tumwater/director: it created the branch on this fresh repo, and the
    // queued contract pins the commit to the director's merge ref (the branch is reset to main,
    // so the ref — not the branch tip — durably carries the work).
    assert.equal(
      sh(repo, "git", "rev-parse", "--verify", "tumwater/director").trim().length,
      40,
      "the director branch was not created for the run",
    );
    assert.ok(
      sh(repo, "git", "log", "--oneline", `main..${mergeRefName(DIRECTOR_ROLE)}`).trim().length > 0,
      "the director's queued merge ref lost the run's commit",
    );
    assert.match(
      sh(repo, "git", "log", "-1", "--format=%s", mergeRefName(DIRECTOR_ROLE)),
      /add hello file/,
      "the queued commit is not the run's change",
    );
    // The release is detached and unpinned.
    const record = readSlotsState(repo).slots.find((slot) => slot.dir === lease.dir);
    assert.ok(record, "the leased slot's record vanished after the run");
    assert.equal(record.lease, null, "the slot is still leased after the run");
    assert.equal(record.pinnedFor, null, "the director's slot stayed pinned");
    assert.equal(
      sh(lease.dir, "git", "rev-parse", "--abbrev-ref", "HEAD").trim(),
      "HEAD",
      "the released slot is not detached",
    );
  });
});

test("a config request naming a disallowed key applies customRoles and warns naming the key", async () => {
  const repo = await initializedRepo();
  const script = [
    `printf '%s\n' '${assistantLine("done\nSUMMARY: add docs role")}'`,
    `printf '%s' '{"customRoles":[{"name":"docs","task":"t"}],"maxDailyCostUsd":1}' > .tumwater-config-request.json`,
  ].join("\n");
  await withPi(script, async () => {
    const runner = makeRoleRunner(repo, "director");
    enqueueRolePrompt(repo, DIRECTOR_ROLE, "add docs and set the budget to 1");
    await runner.run();
    // The good half still applies…
    assert.deepEqual(customRoleNames(loadConfig(repo)), ["docs"]);
    // …and the ignored key is named in a warning event, not dropped silently.
    const warnings = eventsOfType(repo, "warning");
    assert.ok(
      warnings.some((e) => String(e.message).includes("maxDailyCostUsd")),
      `expected a warning naming the ignored key, got: ${JSON.stringify(warnings.map((e) => String(e.message)))}`,
    );
  });
});

test("worktree changes commit even when pi forgets the summary line: the subject names the changed files", async () => {
  const repo = await initializedRepo();
  // Neither the run nor the follow-up turn produces a SUMMARY: the subject is derived from
  // what changed instead of the bare "dedupe run 1" (73 such commits in the first 670).
  const script = [
    TOUCH_SESSION,
    APPROVE_PI,
    `printf '%s\n' '${assistantLine("did it, no summary")}'`,
    `echo x > x.txt`,
  ].join("\n");
  await withPi(script, async () => {
    const runner = makeRoleRunner(repo, "dedupe");
    const outcome = await runner.run();
    assert.equal(outcome.result, "queued");
    assert.equal(await mergeHead(repo, runner, defaultConfig(), "dedupe"), "changed");
    assert.match(sh(repo, "git", "log", "-1", "--format=%s"), /^tumwater\(dedupe\): Update x\.txt$/);
    const warnings = warningMessages(repo);
    assert.ok(warnings.some((w) => w.includes('reply had no SUMMARY line — follow-up gave none; subject derived from the changed files: "Update x.txt"')), JSON.stringify(warnings));
  });
});

test("a missing SUMMARY is recovered with one follow-up turn in the run's own session", async () => {
  const repo = await initializedRepo();
  const argsFile = path.join(tmpdir(), "argv.log");
  // The authoring run edits and ends without the block (a cut-off final message, say); the
  // follow-up — recognizable by its prompt — answers with the full block. Every run records
  // whether it continued a session.
  const script = [
    TOUCH_SESSION,
    logFlagsTo(argsFile),
    APPROVE_PI,
    `for a in "$@"; do case "$a" in *"did not include the required closing block"*)`,
    `  printf '%s\n' '${assistantLine("SUMMARY: Add the x marker file\nWHY: the harness needed a fixture\nRISK: none\nVERIFIED: none")}'`,
    `  exit 0;; esac; done`,
    `echo x > x.txt`,
    `printf '%s\n' '${thinkingOnlyLine("almost done", { output: 5 })}'`,
  ].join("\n");
  await withPi(script, async () => {
    const runner = makeRoleRunner(repo, "dedupe");
    assert.equal((await runner.run()).result, "queued");
    assert.equal(await mergeHead(repo, runner, defaultConfig(), "dedupe"), "changed");
    const message = sh(repo, "git", "log", "-1", "--format=%B");
    assert.match(message, /^tumwater\(dedupe\): Add the x marker file\n/);
    assert.match(message, /WHY: the harness needed a fixture/);
    const runs = fs.readFileSync(argsFile, "utf8").trim().split("\n");
    // Author run (fresh), follow-up (--continue), reviewer (fresh): the follow-up is the only
    // continuation, so the model sees its own work rather than a cold prompt.
    assert.equal(runs.filter((r) => r.includes("--continue")).length, 1, JSON.stringify(runs));
    const warnings = warningMessages(repo);
    assert.ok(warnings.some((w) => w.includes('recovered it with a follow-up turn')), JSON.stringify(warnings));
  });
});
