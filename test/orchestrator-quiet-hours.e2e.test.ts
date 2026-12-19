/** The quiet-hours gate's e2e tier slice (test/quiet-hours.test.ts covers the unit surface):
 * a configured quietHours window blocks roles' runs on a live orchestrator while the
 * director stays exempt, and emptying the window live lifts the hold without a restart —
 * the operator pause's semantics on a schedule (test/orchestrator-pause.e2e.test.ts is the
 * sibling this mirrors). Each test file gets its own process — and its own PATH, which
 * fakePi's global PATH swap requires. */
import test from "node:test";
import assert from "node:assert/strict";

import { enqueueRolePrompt } from "../src/inbox/inbox.js";
import { DIRECTOR_ROLE } from "../src/roles/roles.js";
import { readEvents } from "../src/events/event-read.js";
import { loadRunnerState } from "../src/runner/runner-state-load.js";
import { setConfigKey } from "../src/config/config-write.js";
import { loadConfig, saveConfig } from "../src/config/config.js";
import { eventsOfType } from "./fixtures/log-fixtures.js";
import { awaitSettledRun, makeFastRepo, startIdleOrchestrator, stopOrchestrator } from "./fixtures/orchestrator-fixtures.js";
import { sleep, waitFor } from "./helpers/wait.js";

/** A window that always contains the current local wall clock: [now-30min, now+30min]. Near
 * midnight it wraps (start > end), which exercises the wrapping membership on real time. */
function quietWindowAroundNow(): string {
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const fmt = (min: number): string => {
    const m = ((min % 1440) + 1440) % 1440;
    return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  };
  return `${fmt(nowMin - 30)}-${fmt(nowMin + 30)}`;
}

test("quiet hours block role runs while the director runs; emptying the window unblocks live", async () => {
  const repo = await makeFastRepo("quiet hours e2e test", ["clean", "director"]);
  // The quiet window is on disk before the orchestrator starts, so the very first poll is
  // already inside it — no startup run for roles, one started event on that first poll.
  // defaultConfig's disk floor is re-disabled: makeFastRepo's fastConfig already turned
  // both thresholds off, and spreading defaultConfig() here (for the quiet window) would
  // silently re-enable them — a hosted runner under the 10 GB floor would hold clean
  // alongside the quiet window and muddy the gate's own events.
  saveConfig(repo, { ...loadConfig(repo), quietHours: quietWindowAroundNow() });
  const { restore, orch } = startIdleOrchestrator(repo);
  try {
    // The gate sits before eligibility: the entry event arrives on the first poll, and the
    // role's startup run (which an ungated team runs immediately) never starts.
    await waitFor(
      () => eventsOfType(repo, "quiet_hours_started").length === 1,
      "a quiet_hours_started event",
    );

    // Several (fast) poll cycles pass: clean starts no run while the window holds.
    await sleep(600);
    assert.equal(loadRunnerState(repo, "clean").runs, 0, "a quiet-hours role starts no runs");

    // The director is exempt: a queued human prompt still runs during the window.
    enqueueRolePrompt(repo, DIRECTOR_ROLE, "steer me during quiet hours");
    await awaitSettledRun(repo, "director", 1, "the director to run during quiet hours");
    assert.equal(loadRunnerState(repo, "clean").runs, 0, "still quiet after the director's run");

    // Emptying the window live (what `tumwater config set quietHours ""` does) ends the
    // hold on the next poll: one ended event, then the blocked role runs without a restart.
    const cleared = setConfigKey(repo, "quietHours", "");
    assert.ok(cleared.ok, `clearing quietHours should succeed: ${cleared.ok ? "" : cleared.error}`);
    await waitFor(
      () => eventsOfType(repo, "quiet_hours_ended").length === 1,
      "a quiet_hours_ended event",
    );
    await awaitSettledRun(repo, "clean", 1, "the quiet role to run after the window ends");

    // Exactly one of each transition for the whole run — no per-poll event spam.
    assert.equal(eventsOfType(repo, "quiet_hours_started").length, 1);
    assert.equal(eventsOfType(repo, "quiet_hours_ended").length, 1);
    assert.ok(readEvents(repo).length > 0, "the run logged events at all");
  } finally {
    await stopOrchestrator(orch, restore);
  }
});
