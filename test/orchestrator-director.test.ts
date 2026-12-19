/** Unit-tier coverage for the live orchestrator's scheduling pass
 * (src/orchestrator/orchestrator.ts) — the director's two exemptions and the merge queue's place
 * outside scheduling, contracts the gating `npm test` never pinned (the same approach
 * orchestrator-defer.test.ts takes: the block ran only in the e2e tier, so the unit suite
 * reported it uncovered even though the behavior was verified):
 *
 * - The director takes a permit like every other run, at the front of the line: `tumwater
 *   prompt` queues a director request and the director's run parks for a team permit
 *   (OPERATOR_TIER, plans/director-counts.md part 1/6) instead of bypassing maxConcurrent.
 *   Pinned with a slot-holding role run: with one permit and a role pi that holds it until
 *   the test releases it, the director's run_start lands only after the role's run_end.
 * - No team gate for the director: an operator pause (`tumwater pause`, the marker file)
 *   holds every role's next run but exempts the director — an explicit human prompt outranks
 *   the pause. The director runs while the paused role never starts one.
 * - The merge queue is not a scheduling gate (Subtract part 3a/7, which retired merge queue
 *   3/5's interlock): a role whose merge is still in flight starts its next run anyway.
 *   Pinned by the pin path: the merge's own conflict-resolution run (the change's rebase onto
 *   main conflicts; a session ending `-conflict` parks until the test releases it) is parked
 *   while the role, woken by a queued prompt, runs and settles. On the pin path the woken run
 *   is a leftover-recovery run (the pin's present) — the single-ref invariant forbids the
 *   queue path's distinct-author-run proxy, so the invariant is asserted via the run happening
 *   while the pin persists. No pre-merge reviewer is involved.
 * - The restart hand-off's deadline: a self-redeploy with an in-flight merge and no role
 *   run waits only handoffMergeWindowMs for it, then aborts it and exits — the drain's
 *   abort callback (the shutdown path's last resort), which only the e2e tier exercised.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { loadConfig, saveConfig } from "../src/config/config.js";
import { loadRunnerState } from "../src/runner/runner-state-load.js";
import { saveRunnerState } from "../src/runner/runner-state.js";
import { queueDepth } from "../src/merge/merge-queue.js";
import { pauseTeam } from "../src/team/team-state.js";
import { submitRolePrompt } from "../src/inbox/inbox-submit.js";
import {
  FAST_POLL_MS,
  awaitMergeSettled,
  awaitSettledRun,
  makeFastRepo,
  onceRound,
  scriptedRedeployer,
  startLiveOrchestrator,
  startRedeployRun,
  stopOrchestrator,
} from "./fixtures/orchestrator-fixtures.js";
import { fakePi, fakePiIdle, logPromptsTo, readRunBlocks } from "./fakes/fake-pi.js";
import { assistantLine } from "./fixtures/pi-events.js";
import { eventsOfType } from "./fixtures/log-fixtures.js";
import { waitFor, sleep } from "./helpers/wait.js";
import { refAbsentFromFiles, setRef } from "../src/git/git.js";
import { mergeRefName } from "../src/paths.js";
import { pinOffMain, sh, tmpdir } from "./fixtures/repo-fixtures.js";
import { ownerAliveSh } from "./fixtures/victim-fixture.js";
import { queueOneIssue, scanGithubIssues } from "../src/github/issue-scan.js";
import { readGithubIssues } from "../src/github/github-issues-state.js";
import { fakeGh } from "./fakes/fake-gh.js";

// A failed review retries in place (src/review/review.ts); the pause between tries is not tested.
process.env.TUMWATER_REVIEW_RETRY_DELAY_MS = "0";

/** The session name (pi's `-n` value) of a run block recorded by logPromptsTo: the line after
 * the `-n` flag. Empty when the block records no session. */
function sessionOf(block: string): string {
  const lines = block.split("\n");
  const i = lines.indexOf("-n");
  return i >= 0 && i + 1 < lines.length ? lines[i + 1]! : "";
}

/** One real commit that main does not hold, for a queued merge to verify: a side branch off
 * main with one file added, checked back out to main. Returns the commit's sha. */
function shaOnSideBranch(repo: string): string {
  const g = (args: string[]) => {
    const r = spawnSync("git", ["-C", repo, ...args], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
    return r.stdout.trim();
  };
  g(["checkout", "-b", "interlock-fixture"]);
  fs.writeFileSync(path.join(repo, "interlock-note.txt"), "queued merge fixture\n");
  g(["add", "interlock-note.txt"]);
  g(["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-m", "interlock fixture change"]);
  const sha = g(["rev-parse", "HEAD"]);
  g(["checkout", "main"]);
  return sha;
}

test("director: a queued prompt parks for the team's only permit and runs when it frees", async () => {
  const repo = await makeFastRepo("director permit wait test", ["clean", "director"]);
  saveConfig(repo, { ...loadConfig(repo), maxConcurrent: 1 });
  const runDir = tmpdir("director-slot-");
  // The role's run takes the team's one permit and holds it until the test writes the release
  // file; the director's prompt — queued while the permit is held — must not start before
  // that: its admission parks at OPERATOR_TIER and takes the permit the role releases
  // (plans/director-counts.md part 1/6).
  const script = [
    `d='${runDir}'`,
    `prev=""; n=""`,
    `for a in "$@"; do if [ "$prev" = "-n" ]; then n="$a"; fi; prev="$a"; done`,
    `case "$n" in`,
    `  tumwater-director-*)`,
    `    echo "director" >> "$d/order.log"`,
    `    printf '%s\\n' '${assistantLine("TUMWATER_NOTHING_TO_DO")}'`,
    `    ;;`,
    `  *)`,
    `    echo "clean" >> "$d/order.log"`,
    `    touch "$d/role.lock"`,
    `    while [ ! -f "$d/release" ] && ${ownerAliveSh()}; do sleep 0.05; done`,
    `    rm -f "$d/role.lock"`,
    `    printf '%s\\n' '${assistantLine("TUMWATER_NOTHING_TO_DO")}'`,
    `    ;;`,
    `esac`,
  ].join("\n");
  const restore = fakePi(script);
  const orch = startLiveOrchestrator(repo, FAST_POLL_MS);
  try {
    // clean's startup run takes the only permit and holds it on the release file; the
    // director's prompt arrives while the permit is held, so it parks instead of running.
    await waitFor(() => fs.existsSync(path.join(runDir, "role.lock")), "clean's run holding the only permit");
    submitRolePrompt(repo, "director", "what is the team working on?");
    // A grace window passes with the permit held and no director run_start: the prompt's run
    // waits for the permit instead of bypassing the cap.
    await sleep(750);
    assert.equal(
      eventsOfType(repo, "run_start").some((e) => e.source === "director"),
      false,
      "the director's run waits for the permit instead of bypassing the cap",
    );
    // Release the permit: clean's run ends, and the director's admission takes the freed slot.
    fs.writeFileSync(path.join(runDir, "release"), "1\n");
    await awaitSettledRun(repo, "director", 1, "the director's prompt run");
    const starts = eventsOfType(repo, "run_start");
    const ends = eventsOfType(repo, "run_end");
    const dirStart = starts.findIndex((e) => e.source === "director");
    const cleanEnd = ends.findIndex((e) => e.source === "clean");
    assert.ok(dirStart >= 0 && cleanEnd >= 0, "both runs started and ended");
    assert.ok(
      dirStart > cleanEnd,
      `the director's run_start follows the role's run_end (start #${dirStart}, end #${cleanEnd})`,
    );
    assert.deepEqual(
      fs.readFileSync(path.join(runDir, "order.log"), "utf8").trim().split("\n"),
      ["clean", "director"],
      "the pi runs happened in permit order, never overlapped",
    );
  } finally {
    await stopOrchestrator(orch, restore);
  }
});

test("director: once settles a draining merge pin by draining it, without a leftover run", async () => {
  const repo = await makeFastRepo("once director leftover", ["director"]);
  // The pin's change fails the gate's declared check only where the change is checked out
  // (kept.txt exists on the change's tree, not on main, so main stays green), and the gate
  // rejects the change deterministically — the gate's own finding, no reviewer verdict — ending
  // the merge rejected and discarding the pin. The pin is live and ahead of main with no
  // conflict streak, so scope.ts `directorPinOwedRun` classifies it as DRAINING: it owes no
  // leftover run (INV-DA1) — the drain settles it on its own, gating and discarding it, so no
  // redundant recovery run spins and the queue drains to empty before the once pass exits.
  const cfg = loadConfig(repo);
  saveConfig(repo, { ...cfg, check: { command: "test ! -f kept.txt" } });
  const sha = pinOffMain(repo, (d) => fs.writeFileSync(path.join(d, "kept.txt"), "kept\n"), "kept director change");
  await setRef(repo, mergeRefName("director"), sha);
  const restore = fakePiIdle();
  try {
    const exit = await onceRound(repo);
    assert.equal(exit.restart, false);
    // The draining pin owes no leftover run: the director runs nothing, and the pin is gone —
    // the drain gated it, the gate rejected, and the discarding of the pin left no ref behind.
    assert.equal(exit.runsDone?.get("director"), 0, "a draining pin owed no leftover run");
    assert.ok(refAbsentFromFiles(repo, mergeRefName("director")), "the drain discarded the rejected pin");
    assert.equal(queueDepth(repo), 0, "the merge queue drained before exit");
    assert.equal(eventsOfType(repo, "prompt_taken").length, 0);
  } finally {
    restore();
  }
});

test("director: a team pause holds role runs but not the director's queued prompt", async () => {
  const repo = await makeFastRepo("director pause exemption test", ["clean", "director"]);
  assert.equal(pauseTeam(repo), true, "the team pause marker is standing before the run starts");
  const restore = fakePiIdle();
  submitRolePrompt(repo, "director", "summarize the team's state");
  const orch = startLiveOrchestrator(repo, FAST_POLL_MS);
  try {
    await awaitSettledRun(repo, "director", 1, "the director's prompt run under the pause");
    assert.equal(loadRunnerState(repo, "director").runs, 1, "the director ran despite the pause");
    assert.equal(
      eventsOfType(repo, "run_start").some((e) => e.source === "clean"),
      false,
      "the paused role started no run",
    );
    assert.equal(loadRunnerState(repo, "clean").runs, 0, "the paused role ran nothing");
  } finally {
    await stopOrchestrator(orch, restore);
  }
});

test("merge queue: a role whose queued merge is still resolving a conflict starts its next run anyway", async () => {
  const repo = await makeFastRepo("merge queue scheduling test", ["clean"]);
  // Every merge lands on the deterministic gate and is reviewed after landing (part 3d/3), so
  // no pre-merge reviewer verdict drives the outcome; the merge's own run is then its parked
  // conflict-resolution pi run — the change conflicts with main on rebase, and the
  // resolver (session tumwater-clean-1-conflict) parks until the test releases it. The pin is
  // a merge-side fact only (Subtract part 3a/7), so a clean woken while that run is parked must
  // run and settle without waiting for its merge.
  const cfg = loadConfig(repo);
  saveConfig(repo, {
    ...cfg,
    // A long post-run gap keeps clean off its own clock after any run: only the test's queued
    // prompt wakes it while the merge is parked.
    roles: { ...cfg.roles, clean: { ...cfg.roles.clean!, minRunIntervalSeconds: 300 } },
  });
  // Keep clean's scheduled clock out of the window: a fresh role is due on poll 0 (nextRunAt
  // 0), and a run that ends before the merge reaches its conflict would prove no overlap. The
  // test wakes clean with a queued prompt once the conflict-resolution run is parked.
  const state = loadRunnerState(repo, "clean");
  state.nextRunAt = Date.now() + 10 * 60_000;
  saveRunnerState(repo, state);
  const log = path.join(tmpdir(), "interlock-prompts.log");
  const parked = path.join(tmpdir(), "interlock-conflict-parked");
  const release = path.join(tmpdir(), "interlock-conflict-release");
  // Record every run's argv; on the conflict-resolution run touch the parked marker and hold
  // until the release file appears, then resolve the conflicted seed.txt; idle others.
  const restore = fakePi(
    `prev=""; n=""\n` +
      `for a in "$@"; do if [ "$prev" = "-n" ]; then n="$a"; fi; prev="$a"; done\n` +
      `${logPromptsTo(log)}\n` +
      `case "$n" in\n` +
      `  *-conflict) touch '${parked}'; while [ ! -f '${release}' ] && ${ownerAliveSh()}; do sleep 0.1; done; echo combined > seed.txt;;\n` +
      `esac\n` +
      `printf '%s\\n' '${assistantLine("TUMWATER_NOTHING_TO_DO")}'`,
  );
  // A change main no longer holds, whose rebase onto main conflicts: the change edits
  // seed.txt to "branch", then main advances it to "main", so rebasing conflicts on seed.txt.
  const conflictSha = (() => {
    const g = (args: string[]) => {
      const r = spawnSync("git", ["-C", repo, ...args], { encoding: "utf8" });
      if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
      return r.stdout.trim();
    };
    g(["checkout", "-b", "interlock-fixture"]);
    fs.writeFileSync(path.join(repo, "seed.txt"), "branch\n");
    g(["add", "seed.txt"]);
    g(["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-m", "interlock sentinel change"]);
    const sha = g(["rev-parse", "HEAD"]);
    g(["checkout", "main"]);
    fs.writeFileSync(path.join(repo, "seed.txt"), "main\n");
    g(["add", "seed.txt"]);
    g(["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-m", "main moves under the sentinel"]);
    return sha;
  })();
  await setRef(repo, mergeRefName("clean"), conflictSha);
  const orch = startLiveOrchestrator(repo, FAST_POLL_MS);
  try {
    await waitFor(() => fs.existsSync(parked), "the change's conflict-resolution run to be in flight");
    // The merge is parked in conflict and its pin is still present; wake clean now.
    const before = loadRunnerState(repo, "clean").runs;
    submitRolePrompt(repo, "clean", "tidy one thing");
    await awaitSettledRun(repo, "clean", before + 1, "clean's run while its parked merge is still in flight");
    // Pin path: the woken run is a leftover-recovery run (the pin is present, no queue entry) —
    // it re-queues the pin and ends, so it is not an authoring run. The single-ref invariant
    // forbids the queue path's distinct-author-run proxy (a second commit would clobber the pin).
    // The invariant holds via the run happening and settling while the pin (the parked merge)
    // persists.
    assert.ok(loadRunnerState(repo, "clean").runs >= before + 1, "clean's woken run ran while its merge was still parked");
    assert.ok(!refAbsentFromFiles(repo, mergeRefName("clean")), "clean's run settled while its merge was still pinned and parked");
    const runs = readRunBlocks(log);
    const conflictIdx = runs.findIndex((b) => sessionOf(b).endsWith("-conflict"));
    assert.ok(conflictIdx >= 0, "the change's merge ran a conflict-resolution run");
    fs.writeFileSync(release, "");
    await waitFor(() => refAbsentFromFiles(repo, mergeRefName("clean")), "the merge to settle and drop its pin", 30_000);
  } finally {
    await stopOrchestrator(orch, restore);
  }
});

test("restart hand-off: an in-flight merge outliving its deadline is aborted, not waited out", async () => {
  const repo = await makeFastRepo("restart hand-off abort test", ["clean"]);
  // Fast merge "Defaults" merges clean on its gate alone and reviews it AFTER it lands; this test
  // pins the restart hand-off aborting an IN-FLIGHT merge, held this time by a parked gate build
  // check. The check parks only on the change's tree (it touches the marker and sleeps where the
  // queued change's interlock-note.txt is checked out; on main's tree it exits 0), so the
  // verify's gate pre-check holds the merge in flight for the hand-off's abort (part 4e/3) to
  // stop it.
  const cfg = loadConfig(repo);
  const parked = path.join(tmpdir(), "handoff-abort-parked");
  saveConfig(repo, {
    ...cfg,
    check: { command: `if [ -f interlock-note.txt ]; then touch '${parked}'; sleep 60; fi` },
    roles: { ...cfg.roles, clean: { ...cfg.roles.clean!, minRunIntervalSeconds: 300 } },
  });
  // If the parked check ever fails to park (its alpha flake mode), the merge would proceed past
  // the verify into a clean run — so a pi shim stays on PATH and answers idle rather than calling
  // a real model (a test never does).
  const restore = fakePiIdle();
  // The queued change's gate check holds the merge in flight. Its queued entry no longer holds
  // clean's own runs (Subtract part 3a/7), so a just-ran seed and the 300 s gap above keep them
  // off: the parked check is the only work the hand-off waits on — the drain's bounded wait,
  // then its abort callback, is what this pins.
  const state = loadRunnerState(repo, "clean");
  state.lastRunEndedAt = Date.now();
  saveRunnerState(repo, state);
  const sha = shaOnSideBranch(repo);
  await setRef(repo, mergeRefName("clean"), sha);
  // Staleness is re-evaluated only when main moves: stale once the gate check is parked, and
  // the test moves main then — the restart takes effect mid-check, with no role run in flight.
  const { redeployer, swaps } = scriptedRedeployer(repo, { stale: () => fs.existsSync(parked) });
  const { run, stop } = startRedeployRun(repo, redeployer, {
    timeoutMs: 90_000,
    handoffMergeWindowMs: 500,
  });
  try {
    await waitFor(() => fs.existsSync(parked), "the verify's parked gate check to be in flight");
    sh(repo, "git", "commit", "-q", "--allow-empty", "-m", "main moves under the verify");
    const exit = await run;
    assert.deepEqual(exit, { restart: true });
    assert.equal(swaps.length, 1, "the new build was swapped in");
    // The hand-off's abort reaches the settle's merge_failed after the swap is reported: the
    // runner-state save lands before that event and the queue-entry drop after it (INV-F3), so
    // the deepEqual below waits on the settle itself rather than racing the event write.
    const aborted = await awaitMergeSettled(repo, "clean", "its outlived merge");
    assert.equal(aborted.result, "aborted", "the hand-off settled the merge aborted");
    assert.ok(
      eventsOfType(repo, "warning").some((e) => /outlived its .*deadline/.test(String(e.message))),
      "the hand-off announced the lapse before stopping",
    );
    assert.deepEqual(
      eventsOfType(repo, "merge_failed").map((e) => `${e.source}:${String(e.result)}`),
      ["clean:aborted"],
      "the outlived merge ended aborted, not merged",
    );
  } finally {
    await stop();
    restore();
  }
});

test("github issues: a poll queues one unmirrored issue to the director, one at a time", async () => {
  const repo = await makeFastRepo("github-issue-queue director e2e test", ["director"]);
  // A GitHub remote so the scan and the queue's githubTarget resolve (plans/github-issues.md).
  try {
    sh(repo, "git", "remote", "remove", "origin");
  } catch {
    // no origin yet
  }
  sh(repo, "git", "remote", "add", "origin", "https://github.com/o/r.git");
  // A fake gh answering one trusted unmirrored open issue; the real scan writes the ledger from
  // it, and the queue reads that ledger without another gh call.
  const gh = fakeGh({
    issues: [[
      {
        number: 1,
        title: "Crash on start",
        html_url: "https://github.com/o/r/issues/1",
        body: "The GUI crashes at startup.",
        updated_at: "2026-11-20T00:00:00Z",
        author_association: "OWNER",
        user: { login: "maintainer" },
        labels: [],
      },
    ]],
  });
  // The scan is what a due poll runs; the queue then runs on every poll. Run the scan once to
  // write the ledger, then let the poll's per-poll queue step (queueOneIssue) offer it.
  await scanGithubIssues(repo, loadConfig(repo), gh.probe, Date.now());
  // The fake director idles on every run; the queue event itself is what this test pins.
  const restore = fakePiIdle();
  const orch = startLiveOrchestrator(repo, FAST_POLL_MS);
  try {
    // The poll's queue step enqueues the issue for the director (one at a time) and logs it,
    // and records it in the ledger so an idle echo of the queue offers nothing new.
    await waitFor(
      () => eventsOfType(repo, "github_issue_queued").length >= 1,
      "the poll to queue issue #1 for the director",
    );
    const queued = eventsOfType(repo, "github_issue_queued");
    assert.equal(queued[0]?.issue, 1);
    assert.ok(readGithubIssues(repo)?.queued?.["1"], "issue 1 is recorded as queued");
    // While the prompt sits in the director's queue, the next queue attempt offers nothing new.
    assert.equal(await queueOneIssue(repo, loadConfig(repo), Date.now() + 60_000), null, "one issue at a time");
    assert.equal(eventsOfType(repo, "github_issue_queued").length, queued.length, "no second queue event");
  } finally {
    await stopOrchestrator(orch, restore);
  }
});
