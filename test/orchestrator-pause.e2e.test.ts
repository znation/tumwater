/** The operator pause gate's e2e tier slice (extracted from orchestrator-2.e2e.test.ts): the
 * team-wide pause marker (`tumwater pause` writes it, `resume` removes it) and its narrower
 * per-role sibling, observed on a live orchestrator. The CLI side of both is pinned in
 * test/cli.test.ts. Like the other topic-named orchestrator files (orchestrator-resize,
 * orchestrator-permits), this file holds one coherent topic; the tier's balanced slices are
 * orchestrator-2/3.e2e.test.ts. Each test file gets its own process — and its own PATH, which
 * fakePi's global PATH swap requires. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { enqueueRolePrompt } from "../src/inbox/inbox.js";
import { readEvents } from "../src/events/event-read.js";
import { loadRunnerState } from "../src/runner/runner-state-load.js";
import { pauseRole, resumeRole } from "../src/team/team-state.js";
import { DIRECTOR_ROLE } from "../src/roles/roles.js";
import { pausedPath } from "../src/paths.js";
import { eventsOfType, writeMarker } from "./fixtures/log-fixtures.js";
import { awaitSettledRun, makeFastRepo, startIdleOrchestrator, startLiveOrchestrator, stopOrchestrator } from "./fixtures/orchestrator-fixtures.js";
import { sh } from "./fixtures/repo-fixtures.js";
import { fakePi, fakePiIdle } from "./fakes/fake-pi.js";
import { sleep, waitFor } from "./helpers/wait.js";
import { APPROVE_PI, assistantLine } from "./fixtures/pi-events.js";

const FAST_POLL_MS = 100;

test("a pause marker blocks new role runs for any reason while the director runs; resume unblocks", async () => {
  const repo = await makeFastRepo("operator pause e2e test", ["clean", "director"]);
  const { restore, orch } = startIdleOrchestrator(repo);
  try {
    // Baseline: clean's startup run runs while unpaused.
    await awaitSettledRun(repo, "clean", 1, "the startup run to finish");

    // The operator pauses the running team (what `tumwater pause` does: drop the marker).
    const marker = pausedPath(repo);
    writeMarker(marker, { at: Date.now() });
    await waitFor(() => readEvents(repo).some((e) => e.type === "team_paused"), "a team_paused event");

    // The world changed under a paused team: advance main. An ungated role would wake early…
    fs.writeFileSync(path.join(repo, "world.txt"), "changed\n");
    sh(repo, "git", "add", "-A");
    sh(repo, "git", "commit", "-m", "advance main while paused");

    // …but the gate skips role runners before eligibility is even evaluated: several (fast)
    // poll cycles pass with no run and no wake for clean. The marker itself survives — it
    // is persistent state, not a one-shot request like the abort/reset markers.
    await sleep(600);
    assert.equal(loadRunnerState(repo, "clean").runs, 1, "a user-paused role starts no new runs");
    assert.ok(
      !readEvents(repo).some((e) => e.type === "wake" && e.source === "clean"),
      "no wake logged for the blocked main move",
    );
    assert.ok(fs.existsSync(marker), "the pause marker is persistent state, not consumed");

    // The director is exempt: a queued human prompt still runs while the team is paused.
    enqueueRolePrompt(repo, DIRECTOR_ROLE, "steer me while the team is paused");
    await awaitSettledRun(repo, "director", 1, "the director to run while user-paused");
    assert.equal(loadRunnerState(repo, "clean").runs, 1, "still paused after the director's run");

    // Removing the marker mid-run (what `tumwater resume` does) lifts the pause on the next
    // poll: one transition event, then the blocked role runs again without a restart.
    fs.rmSync(marker);
    await waitFor(() => readEvents(repo).some((e) => e.type === "team_resumed"), "a team_resumed event");
    await awaitSettledRun(repo, "clean", 2, "the paused role to run again after resume");

    // Exactly one of each transition for the whole run — no per-poll event spam.
    assert.equal(eventsOfType(repo, "team_paused").length, 1);
    assert.equal(eventsOfType(repo, "team_resumed").length, 1);
  } finally {
    await stopOrchestrator(orch, restore);
  }
});

// The persistence bullet of the same plan: pausing while stopped, then starting. The marker
// is the only state involved — a team that starts already paused stays blocked until resume,
// with no restart and no runner-state or config changes.
test("starting already paused keeps role runs blocked until resume — no restart needed", async () => {
  const repo = await makeFastRepo("operator pause at startup test", ["clean", "director"]);
  const restore = fakePiIdle();

  // The operator paused before starting the team (the marker is persistent state): startup
  // itself must not start any role run.
  const marker = pausedPath(repo);
  writeMarker(marker, { at: Date.now() });

  // A queued director prompt runs even on an already-paused team — the exemption holds from
  // the first poll, not just mid-run.
  enqueueRolePrompt(repo, DIRECTOR_ROLE, "steer me before the team starts");

  const orch = startLiveOrchestrator(repo, FAST_POLL_MS);
  try {
    await awaitSettledRun(repo, "director", 1, "the director to run while the team starts paused");

    // Several fast poll cycles pass with zero role runs — startup is a wake reason like any
    // other, and the gate sits before eligibility. The marker survives: persistent state.
    await sleep(600);
    assert.equal(loadRunnerState(repo, "clean").runs, 0, "an already-paused role starts no runs");
    assert.ok(fs.existsSync(marker), "the marker survives startup — not consumed");

    // Resume without a restart: the blocked role runs on its next eligibility.
    fs.rmSync(marker);
    await awaitSettledRun(repo, "clean", 1, "the paused role to run after resume");

    // One transition event per direction for the whole run — including the startup read.
    assert.equal(eventsOfType(repo, "team_paused").length, 1);
    assert.equal(eventsOfType(repo, "team_resumed").length, 1);
  } finally {
    await stopOrchestrator(orch, restore);
  }
});

// The in-flight bullet of the same plan: a run already in progress when the marker drops is not
// killed — it finishes and records its outcome even though no new one starts.
test("an in-flight run finishes and merges while the team is paused", async () => {
  const repo = await makeFastRepo("operator pause in-flight test", ["clean"]);
  // A slow fake pi that makes a real change: it stays in flight long enough for the marker to
  // drop mid-run. The review gate approves with zero usage so the run's outcome is clean.
  const restore = fakePi(
    [
      APPROVE_PI,
      `sleep 1`,
      `printf '%s\n' '${assistantLine("done\nSUMMARY: add hello file", { tokens: 42, output: 42, cost: 0.05 })}'`,
      `echo hello > hello.txt`,
    ].join("\n"),
  );
  const orch = startLiveOrchestrator(repo, FAST_POLL_MS);
  try {
    // Wait for the run to be in flight (running is persisted before pi starts)…
    await waitFor(
      () => loadRunnerState(repo, "clean").running === true,
      "the run to be in flight",
    );

    // …and pause mid-run. The gate blocks only NEW runs — it never kills an in-flight one.
    const marker = pausedPath(repo);
    writeMarker(marker, { at: Date.now() });

    // The in-flight run finishes (commit + pin + enqueue) and the merge slot drains the
    // entry to main — both despite the pause: a queued merge is committed work awaiting
    // completion, not a new run, so the pause gate deliberately does not hold it.
    await waitFor(
      () => loadRunnerState(repo, "clean").lastResult === "changed",
      "the in-flight merge to finish",
    );
    assert.ok(fs.existsSync(path.join(repo, "hello.txt")), "the change merged to main");

    // The post-merge review run starts and settles: the pause gate does not hold review runs
    // (skip.ts's owedReview arm checks only restart and disk holds — a review finishes committed
    // work, as a merge does). The review run increments the author's runs counter via beginRun.
    await waitFor(
      () => loadRunnerState(repo, "clean").runs >= 2 && !loadRunnerState(repo, "clean").running,
      "the post-merge review run to settle",
      30_000,
    );
    const s = loadRunnerState(repo, "clean");
    assert.equal(s.runs, 2, "the in-flight run and its post-merge review");

    // …and no new authoring run starts while the marker holds.
    await sleep(600);
    assert.equal(loadRunnerState(repo, "clean").runs, 2, "no third run while paused");
  } finally {
    await stopOrchestrator(orch, restore);
  }
});

// --- Per-role pause (`tumwater pause --role <id>`): the operator pause's narrower sibling.
// The marker is persistent state, so pausing BEFORE startup starts the team with that one
// role already gated; the director is NOT exempt (unlike the team pause); resume re-enables
// within one poll. Each crossing logs exactly one harness-level event naming the role. ---

test("a per-role pause gates only that role, holds a named director, and resumes", async () => {
  const repo = await makeFastRepo("per-role pause test", ["clean", "dedupe"]);
  // Pause clean before startup: the marker survives into the run.
  pauseRole(repo, "clean");
  const { restore, orch } = startIdleOrchestrator(repo);
  try {
    // The unpaused role runs normally while the paused one never starts.
    await awaitSettledRun(repo, "dedupe", 1, "the unpaused role to run");
    await sleep(600);
    assert.equal(loadRunnerState(repo, "clean").runs, 0, "a paused role starts no new runs");

    // One harness-level event per crossing, naming the role — not one per poll.
    const paused = eventsOfType(repo, "role_paused");
    assert.equal(paused.length, 1);
    assert.equal(paused[0]?.source, "tumwater");
    assert.equal(paused[0]?.role, "clean");

    // The director is NOT exempt from a per-role pause: its queued prompt waits in the inbox.
    pauseRole(repo, DIRECTOR_ROLE);
    enqueueRolePrompt(repo, DIRECTOR_ROLE, "steer me while the director is paused");
    await sleep(600);
    assert.ok(
      !readEvents(repo).some((e) => e.type === "run_start" && e.source === DIRECTOR_ROLE),
      "a paused director starts no runs",
    );
    assert.ok(
      readEvents(repo).some((e) => e.type === "role_paused" && e.role === DIRECTOR_ROLE),
      "the director's own crossing is logged",
    );

    // Resume re-enables the role within one poll, with its one resumed event.
    resumeRole(repo, "clean");
    await awaitSettledRun(repo, "clean", 1, "the resumed role to run");
    const resumed = eventsOfType(repo, "role_resumed");
    assert.equal(resumed.length, 1);
    assert.equal(resumed[0]?.source, "tumwater");
    assert.equal(resumed[0]?.role, "clean");
  } finally {
    await stopOrchestrator(orch, restore);
  }
});
