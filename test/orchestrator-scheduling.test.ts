import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { defaultConfig } from "../src/config/config.js";
import { DIRECTOR_ROLE } from "../src/roles/roles.js";
import { pollRunnerReasons } from "../src/orchestrator/orchestrator-scheduling.js";
import type { SchedulingPassCtx } from "../src/scheduling/scope.js";
import { mergeStartHeld } from "../src/orchestrator/orchestrator-poll.js";
import { newMaintenanceQuotaGateState, pollMaintenanceQuotaGate } from "../src/gates/maintenance-quota-gates.js";
import { OnceRound } from "../src/scheduling/once-round.js";
import { pollTeamHold } from "../src/team/team-polls.js";
import { TEAM_OPEN, heldProviders, windowHeldProviders, heldPairs, type TeamHold } from "../src/team/team-hold.js";
import type { RoleRunner } from "../src/runner/runner.js";
import type { TumwaterConfig } from "../src/config/config-schema.js";
import type { WorkMergedCache } from "../src/scheduling/work-merged-cache.js";
import { saveRunnerState } from "../src/runner/runner-state.js";
import { loadRunnerState } from "../src/runner/runner-state-load.js";
import { statePath } from "../src/paths.js";
import { CLAIM_IDLE_MAX_MS } from "../src/scheduling/claims.js";
import { assembleRunPrompt } from "../src/run/run-prompt.js";
import { enqueueMerge } from "../src/merge/merge-queue.js";
import { addPostReview, readPostReviews, settlePostReview } from "../src/review/post-merge-review.js";
import { settlePostReviewOutcome } from "../src/review/post-merge-review-settle.js";
import { refSha, setRef } from "../src/git/git.js";
import { mergeRefName, rejectedRefName } from "../src/paths.js";
import { commitIn, headSha, initializedRepo, mainSha, pinOffMain, sh, tmpdir, twoPlansDoc } from "./fixtures/repo-fixtures.js";
import { ensureWorktree } from "../src/git/worktree.js";
import { queueDepth } from "../src/merge/merge-queue.js";
import { salvageDir, salvagePendingDir, withdrawnRefName } from "../src/paths.js";
import { makeRoleRunner } from "./fixtures/runner-fixtures.js";
import { withPi } from "./fakes/fake-pi.js";
import { APPROVE_PI, assistantLine } from "./fixtures/pi-events.js";
import { eventsOfType, unwritableEvents, writeEvents } from "./fixtures/log-fixtures.js";
import { failRenameSyncOn } from "./helpers/fs-faults.js";
import { enqueueRolePrompt } from "../src/inbox/inbox.js";
import { bugWakeText, planWakeText } from "../src/backlog/backlog-write.js";
import { roleInboxDir } from "../src/paths.js";
import { queueFileName } from "../src/files/file-queue.js";
import { ensureParentDir, writeTextAtomic } from "../src/files/files.js";
import { HOUR } from "./helpers/oracles.js";

// The scheduling pass's per-provider hold block (PLANS.md 2026-10-05): a storm at provider P
// holds the roles whose run model is on P while roles on a healthy provider Q keep running;
// a hold on the reviewer's provider parks only the owed post-merge review runs, never a role start
// (and the unresolvable strong tier no longer reaches this pass); and — the seam the 2026-10-06
// review called out as untested — a storm, its lift, and the SUBSEQUENT poll run through
// scheduling end with the previously held role admitted again: a lifted hold never keeps
// blocking.

const T0 = 1_000_000_000;

/** A runner as the scheduling pass reads it (structural stand-in: role, config, the
 * RunnerState fields isEligible touches — idle, never ran, due now — and the scheduled flag
 * the clock gates read, derived from the role exactly as RoleRunner does). */
function fakeRunner(role: string, config: TumwaterConfig): RoleRunner {
  return {
    role,
    config,
    scheduled: role !== DIRECTOR_ROLE,
    state: {
      role,
      running: false,
      runs: 0,
      nextRunAt: 0,
      resumePending: false,
      lastMainHead: "",
      recentOutcomes: "",
    },
  } as unknown as RoleRunner;
}

function schedulingCtx(root: string, runners: readonly RoleRunner[], roleProviders: Map<string, string | undefined>): SchedulingPassCtx {
  return {
    root,
    mainBranch: "main",
    runners,
    once: new OnceRound([], false),
    now: T0 + 10_000,
    mainHead: "",
    userPaused: false,
    quietNow: false,
    pausedRoles: new Set<string>(),
    capPaused: new Set<string>(),
    maintenanceQuota: { allowance: Number.POSITIVE_INFINITY, used: 0, held: false },
    bootstrapHeld: new Set<string>(),
    budgetPausedRoles: new Set<string>(),
    probeRoles: new Set<string>(),
    roleQuietHeld: new Set<string>(),
    heldProviders: new Set<string | undefined>() as ReadonlySet<string | undefined>,
    windowHeldProviders: new Set<string | undefined>() as ReadonlySet<string | undefined>,
    roleProviders,
    heldPairs: new Set<string>(),
    rolePairs: new Map<string, string>(),
    openBugsNow: false,
    workBacklogOpen: false,
    planBacklogFull: false,
    holdForRestart: false,
    diskHeld: false,
    deferredDue: new Map<string, boolean>(),
    workMergedSince: {} as unknown as WorkMergedCache,
    reviewsHeld: false,
  };
}

/** The reasons map alone — the pass's other output (the reviews map, part 2d) has its own
 * coverage below; these hold-gate tests read the due reasons as they always did. */
async function reasonsOf(ctx: SchedulingPassCtx): Promise<Map<RoleRunner, string | undefined>> {
  return (await pollRunnerReasons(ctx)).reasons;
}

test("a storm at provider P holds only P's roles through scheduling, and the lift re-admits them on a later poll", async () => {
  const root = tmpdir("tumwater-scheduling-hold-");
  // The reviewer sits on the healthy provider Q, so this test isolates the per-provider
  // block: P's storm must not reach through the review gate (that is the next test's case).
  const config = { ...defaultConfig(), review: { ...defaultConfig().review, model: "Q/reviewer" } };
  const runners = [fakeRunner("feature", config), fakeRunner("perf", config), fakeRunner("dedupe", config)];
  const roleProviders = new Map([
    ["feature", "P"],
    ["perf", "P"],
    ["dedupe", "Q"],
  ]);

  // The team's runs: two roles fail with 429s on provider P inside the window; dry runs on
  // the healthy provider Q. The hold poll trips P's hold only.
  const holdRunners = [
    { role: "feature", provider: "P", lastRateLimit: { at: T0 } },
    { role: "perf", provider: "P", lastRateLimit: { at: T0 + 1_000 } },
    { role: "dedupe", provider: "Q" },
  ];
  const holds = pollTeamHold(root, new Map(), holdRunners, T0 + 1_000);
  const held = heldProviders(holds);
  assert.deepEqual([...held], ["P"]);

  // Roles on P start no run; the role on Q keeps running (the reviewer is on Q too, so no
  // review-gate full block is in play here).
  const heldCtx = schedulingCtx(root, runners, roleProviders);
  heldCtx.heldProviders = held;
  const reasonsHeld = await reasonsOf(heldCtx);
  assert.equal(reasonsHeld.has(runners[0]!), false, "a role on the held provider starts no run");
  assert.equal(reasonsHeld.has(runners[1]!), false, "its sibling on the same provider is held too");
  assert.equal(reasonsHeld.has(runners[2]!), true, "a role on the healthy provider keeps running");

  // The lift: P's hold re-opens at its deadline; heldProviders() reads nothing. The
  // subsequent poll admits the previously held roles again — a lifted hold never keeps
  // blocking (the 2026-10-06 review's objection: key presence in the map is relapse memory).
  const liftedHolds = pollTeamHold(root, holds, [], holds.get("P")!.until!);
  const lifted = heldProviders(liftedHolds);
  assert.equal(lifted.size, 0, "the lift clears the held-provider set");
  assert.notEqual(liftedHolds.get("P"), undefined, "the lifted entry stays keyed for its relapse memory");
  const liftedCtx = schedulingCtx(root, runners, roleProviders);
  liftedCtx.heldProviders = lifted;
  const reasonsLifted = await reasonsOf(liftedCtx);
  assert.equal(reasonsLifted.has(runners[0]!), true, "the previously held role is admitted again");
  assert.equal(reasonsLifted.has(runners[1]!), true);
  assert.equal(reasonsLifted.has(runners[2]!), true);
  assert.equal(reasonsLifted.get(runners[0]!), "startup");
});

test("a subscription-window hold stops the director too, while a 429-storm hold still exempts it", async () => {
  const root = tmpdir("tumwater-scheduling-window-director-");
  const config = defaultConfig();
  const runners = [fakeRunner("director", config)];
  enqueueRolePrompt(root, "director", "hi");
  const roleProviders = new Map<string, string | undefined>([["director", "claude"]]);
  const hold = (kind: "subscription-window" | "rate-limit"): ReadonlyMap<string | undefined, TeamHold> =>
    new Map([["claude", { ...TEAM_OPEN, provider: "claude", until: T0 + HOUR, kind }]]);

  const window = schedulingCtx(root, runners, roleProviders);
  window.heldProviders = heldProviders(hold("subscription-window"));
  window.windowHeldProviders = windowHeldProviders(hold("subscription-window"));
  assert.equal((await reasonsOf(window)).has(runners[0]!), false, "window hold: director waits");

  const storm = schedulingCtx(root, runners, roleProviders);
  storm.heldProviders = heldProviders(hold("rate-limit"));
  storm.windowHeldProviders = windowHeldProviders(hold("rate-limit"));
  assert.equal((await reasonsOf(storm)).has(runners[0]!), true, "429 hold: director keeps running");
});

test("a model-load hold names its pairs and holds only the roles on them through scheduling", async () => {
  // PLANS.md "One unavailable model pair stops only the roles on that pair", part 2/2: the
  // scheduling pass reads the hold's PAIR scope (heldPairs/rolePairs), not just its
  // provider (heldProviders/roleProviders): a role on another model at the same provider
  // keeps running while a role on the failed model is held.
  const root = tmpdir("tumwater-scheduling-pair-hold-");
  const config = { ...defaultConfig(), review: { ...defaultConfig().review, model: "Q/reviewer" } };
  const runners = [fakeRunner("feature", config), fakeRunner("perf", config), fakeRunner("dedupe", config)];
  const roleProviders = new Map<string, string | undefined>([["feature", "P"], ["perf", "P"], ["dedupe", "Q"]]);
  const rolePairs = new Map<string, string>([["feature", "P/m1"], ["perf", "P/m2"], ["dedupe", "Q/m1"]]);
  // The acceptance case: feature's and a sibling's runs fail to load P/m1, so the hold
  // names that pair; perf resolves to a DIFFERENT model at the same provider (P/m2), and
  // dedupe to a different provider. Only feature (on the failed model) is held.
  const holds = pollTeamHold(root, new Map<string, TeamHold>(), [
    { role: "feature", provider: "P", lastBackendFailure: { at: T0, kind: "model-load", pair: "P/m1" } },
    { role: "plan", provider: "P", lastBackendFailure: { at: T0 + 1_000, kind: "model-load", pair: "P/m1" } },
    { role: "dedupe", provider: "Q" },
  ], T0 + 1_000);
  const held = heldProviders(holds);
  assert.deepEqual([...held], [], "a pair-scoped model-load hold holds no provider");
  const heldPairsNow = heldPairs(holds);
  assert.deepEqual([...heldPairsNow], ["P/m1"], "the hold names the failed pair");
  const ctx = schedulingCtx(root, runners, roleProviders);
  ctx.heldProviders = held;
  ctx.heldPairs = heldPairsNow;
  ctx.rolePairs = rolePairs;
  const reasons = await reasonsOf(ctx);
  assert.equal(reasons.has(runners[0]!), false, "feature is on the failed model — held");
  assert.equal(reasons.has(runners[1]!), true, "perf is on another model at the same provider — it runs");
  assert.equal(reasons.has(runners[2]!), true, "dedupe is on another provider — it runs");
  // The lift: the hold re-opens at its deadline, and the subsequent poll admits the
  // previously held role — a lifted hold never keeps blocking.
  const liftedHolds = pollTeamHold(root, holds, [], holds.get("P")!.until!);
  assert.equal(heldProviders(liftedHolds).size, 0, "the lift holds no provider");
  assert.equal(heldPairs(liftedHolds).size, 0, "a re-opened model-load hold holds no pair");
  const liftedCtx = schedulingCtx(root, runners, roleProviders);
  liftedCtx.heldProviders = heldProviders(liftedHolds);
  liftedCtx.heldPairs = heldPairs(liftedHolds);
  liftedCtx.rolePairs = rolePairs;
  const reasonsLifted = await reasonsOf(liftedCtx);
  assert.equal(reasonsLifted.has(runners[0]!), true, "the previously held role is admitted again");
});

test("a director with a stale merge pin is due as leftover, but a live draining pin is not", async () => {
  const repo = await initializedRepo();
  const runners = [fakeRunner("director", defaultConfig())];
  const roleProviders = new Map<string, string | undefined>();
  assert.equal((await reasonsOf(schedulingCtx(repo, runners, roleProviders))).has(runners[0]!), false, "no pin, no prompt: idle");
  // A stale pin (its sha already in main — a crash skipped the un-pin after the merge) is
  // owed the run: leftover recovery deletes it and the pass offers the leftover run.
  const stale = mainSha(repo);
  await setRef(repo, mergeRefName("director"), stale);
  const due = await reasonsOf(schedulingCtx(repo, runners, roleProviders));
  assert.equal(due.get(runners[0]!), "leftover");
  // A live pin ahead of main under the cap (a fresh run's change) is DRAINING: the drain
  // settles it on its own, so the director owes no authoring run — the 2026-11-04/11-09
  // spin, gone. (BUGS.md 2026-11-04 and 2026-11-09.)
  const live = pinOffMain(repo, (d) => fs.writeFileSync(path.join(d, "d.txt"), "d\n"), "one");
  await setRef(repo, mergeRefName("director"), live);
  assert.equal((await reasonsOf(schedulingCtx(repo, runners, roleProviders))).has(runners[0]!), false, "a live draining pin is not owed the authoring run");
});

test("a director with a live draining pin and a second commit on its branch is not offered leftover", async () => {
  const repo = await initializedRepo();
  const runners = [fakeRunner("director", defaultConfig())];
  const roleProviders = new Map<string, string | undefined>();
  // The director's change is live ahead of main and under the cap (a fresh run's change): the
  // drain settles it, so no leftover run is owed. The shape the 2026-11-04 spin worried about
  // — a held second commit on the branch — changes nothing: the classification keys off the
  // pin alone, and the pin is draining either way. (BUGS.md 2026-11-04, "The director re-runs
  // every poll while a second commit of its waits on the branch"; 2026-11-09 for the
  // no-second-commit spin.)
  const first = pinOffMain(repo, (d) => fs.writeFileSync(path.join(d, "one.txt"), "one\n"), "one");
  sh(repo, "git", "checkout", "-b", "tumwater/director", "main");
  fs.writeFileSync(path.join(repo, "two.txt"), "two\n");
  commitIn(repo, "two");
  sh(repo, "git", "checkout", "main");
  await setRef(repo, mergeRefName("director"), first);
  const due = await reasonsOf(schedulingCtx(repo, runners, roleProviders));
  assert.equal(due.has(runners[0]!), false, "live draining pin + held second commit: not owed a leftover run");
  // The same live pin with NO second commit on the branch (the branch at main) is not owed the
  // run either — the classification does not read the branch, so the held-commit distinction
  // is a no-op for the drain-settles decision.
  sh(repo, "git", "checkout", "-B", "tumwater/director", "main");
  assert.equal((await reasonsOf(schedulingCtx(repo, runners, roleProviders))).has(runners[0]!), false, "a live draining pin whose branch holds nothing extra is not owed the run either");
});

test("a director whose kept pin sits at the conflict cap awaiting hand-back is not offered leftover until the hand-back", async () => {
  const repo = await initializedRepo();
  const runners = [fakeRunner("director", defaultConfig())];
  // A live pin ahead of main (a real change) whose merges have hit the conflict cap: KEPT —
  // the drain refuses it and leaves it to the author, so it OWES the run (pinnedDirector true).
  const sha = pinOffMain(repo, (d) => fs.writeFileSync(path.join(d, "conflict.txt"), "c\n"), "conflict");
  await setRef(repo, mergeRefName("director"), sha);
  runners[0]!.state.mergeConflicts = { sha, count: 2 };
  const roleProviders = new Map<string, string | undefined>();
  // The pin is at the conflict cap, but the lineage is not yet handed back, so only a prompt
  // makes it due: the pin alone is not owed a run (the skip.ts guard suppresses it).
  assert.equal((await reasonsOf(schedulingCtx(repo, runners, roleProviders))).has(runners[0]!), false, "a kept at-cap pin without a hand-back is not owed a run");
  runners[0]!.state.conflictHandback = { sha, at: Date.now(), reason: "merge", applied: false };
  assert.equal((await reasonsOf(schedulingCtx(repo, runners, roleProviders))).get(runners[0]!), "leftover", "a handed-back lineage at the cap is discarded promptlessly");
});

test("a director with a queued prompt waits while its own stashed change drains, and runs once it settles", async () => {
  const repo = await initializedRepo();
  const runners = [fakeRunner("director", defaultConfig())];
  const director = runners[0]!;
  const roleProviders = new Map<string, string | undefined>();
  enqueueRolePrompt(repo, "director", "file the issue");
  // The director's last run queued this change: the pin is live ahead of main, under the cap,
  // and its stash names the sha. A run now could only be the promptless recovery run that
  // declines the prompt and ends `skipped` (2026-11-22: ~180 such runs an hour for 3 h).
  const sha = pinOffMain(repo, (d) => fs.writeFileSync(path.join(d, "d.txt"), "d\n"), "director change");
  await setRef(repo, mergeRefName("director"), sha);
  director.state.queuedSummary = { sha, summary: "director change" };
  assert.equal((await reasonsOf(schedulingCtx(repo, runners, roleProviders))).has(director), false, "own draining pin: inbox held");
  // A pin the stash does not name (a crashed run's, or one whose failed merge cleared the stash)
  // still gets its one recovery run, which re-pins it and stashes the sha.
  director.state.queuedSummary = undefined;
  assert.equal((await reasonsOf(schedulingCtx(repo, runners, roleProviders))).get(director), "inbox", "unstashed pin: the recovery run is admitted");
  // The merge settles: the pin is gone and the prompt runs.
  director.state.queuedSummary = { sha, summary: "director change" };
  sh(repo, "git", "update-ref", "-d", mergeRefName("director"));
  assert.equal((await reasonsOf(schedulingCtx(repo, runners, roleProviders))).get(director), "inbox", "pin settled: the prompt runs");
});

/** A config whose feature role runs two instances, set through the schema field part 5a/7
 * added (`roles.<id>.instances`). */
function twoFeatureInstances(): TumwaterConfig {
  const config = defaultConfig();
  config.roles.feature = { enabled: true, instances: 2 };
  return config;
}

const TWO_PLANS = twoPlansDoc();

const THREE_PLANS = [
  "# Plans",
  "",
  "## Planned",
  "",
  "### Alpha (planned 2026-01-01 by operator)",
  "",
  "Body.",
  "",
  "### Beta (planned 2026-01-01 by operator)",
  "",
  "Body.",
  "",
  "### Gamma (planned 2026-01-01 by operator)",
  "",
  "Body.",
  "",
  "## Done",
  "",
].join("\n");

const ONE_BLOCKED_PLAN = [
  "# Plans",
  "",
  "## Planned",
  "",
  "### Base, part 1/2: first (planned 2026-01-01 by operator)",
  "",
  "Body.",
  "",
  "### Base, part 2/2: second (planned 2026-01-01 by operator; requires part 1/2 landed)",
  "",
  "Body.",
  "",
  "## Done",
  "",
].join("\n");

test("two feature instances take distinct entry claims in one poll", async () => {
  const root = tmpdir("tumwater-scheduling-claims-");
  fs.writeFileSync(path.join(root, "PLANS.md"), TWO_PLANS);
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  const reasons = await reasonsOf(
    schedulingCtx(root, [feature, feature2], new Map([["feature", undefined], ["feature-2", undefined]])),
  );
  assert.equal(reasons.has(feature), true);
  assert.equal(reasons.has(feature2), true);
  assert.equal(feature.state.claim?.key, "alpha");
  assert.equal(feature2.state.claim?.key, "beta");
  assert.notEqual(feature.state.claim?.key, feature2.state.claim?.key);
});

test("an extra instance with no free entry is skipped and keeps its schedule", async () => {
  const root = tmpdir("tumwater-scheduling-idle-extra-");
  // One eligible plan and one blocked by the still-planned prerequisite: only the primary
  // gets the base plan; the blocked entry is never assigned.
  fs.writeFileSync(path.join(root, "PLANS.md"), ONE_BLOCKED_PLAN);
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  const before = { nextRunAt: feature2.state.nextRunAt, backoffSeconds: feature2.state.backoffSeconds };
  const reasons = await reasonsOf(
    schedulingCtx(root, [feature, feature2], new Map([["feature", undefined], ["feature-2", undefined]])),
  );
  assert.equal(reasons.has(feature), true);
  assert.equal(feature.state.claim?.key.startsWith("base"), true, "the eligible entry is claimed");
  assert.equal(reasons.has(feature2), false, "no free entry admits no extra instance");
  assert.equal(feature2.state.nextRunAt, before.nextRunAt);
  assert.equal(feature2.state.backoffSeconds, before.backoffSeconds);
  assert.equal(feature2.state.claim, undefined);
  assert.equal(feature2.state.skipReason, "no-free-entry");
  assert.equal(loadRunnerState(root, "feature-2").skipReason, "no-free-entry");
});

test("a claimed entry that merges releases the claim on the next poll", async () => {
  const root = tmpdir("tumwater-scheduling-release-");
  fs.writeFileSync(path.join(root, "PLANS.md"), TWO_PLANS);
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  const first = await reasonsOf(
    schedulingCtx(root, [feature, feature2], new Map([["feature", undefined], ["feature-2", undefined]])),
  );
  assert.equal(first.has(feature), true);
  // Alpha moves to Done: its key leaves the Planned section, so the claim is released.
  fs.writeFileSync(
    path.join(root, "PLANS.md"),
    TWO_PLANS.replace(/### Alpha[^\n]*\n\nBody\.\n\n/, "").replace(
      "## Done",
      "## Done\n\n### Alpha (planned 2026-01-01 by operator; done 2026-01-02 by feature)",
    ),
  );
  await reasonsOf(
    schedulingCtx(root, [feature, feature2], new Map([["feature", undefined], ["feature-2", undefined]])),
  );
  assert.equal(feature.state.claim, undefined);
});

test("a primary whose queued change already claims its entry is not handed the entry again", async () => {
  const root = tmpdir("tumwater-scheduling-queued-claim-");
  fs.writeFileSync(path.join(root, "PLANS.md"), THREE_PLANS);
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  // Poll 1 assigns: feature takes alpha, feature-2 takes beta; gamma stays free.
  await reasonsOf(
    schedulingCtx(root, [feature, feature2], new Map([["feature", undefined], ["feature-2", undefined]])),
  );
  assert.equal(feature.state.claim?.key, "alpha");
  // Feature's run finished and queued its change, which records the alpha claim; main still
  // lists alpha (the change waits in the queue). The next poll must not hand alpha back to
  // feature: its claim is released and the entry stays held for the group by the queue record,
  // so the primary takes the free gamma instead.
  enqueueMerge(root, {
    role: "feature",
    sha: "a".repeat(40),
    run: 1,
    summary: "work alpha",
    enqueuedAt: T0 + 20_000,
    claim: { file: "PLANS.md", key: "alpha", title: "Alpha (planned 2026-01-01 by operator)" },
  });
  // Poll 2: the queue's alpha claim holds alpha for the group, feature's claim is released, so
  // the primary takes the free gamma; feature-2 keeps its own beta claim.
  const second = await reasonsOf(
    schedulingCtx(root, [feature, feature2], new Map([["feature", undefined], ["feature-2", undefined]])),
  );
  assert.equal(second.has(feature), true, "the primary is admitted on a different entry");
  assert.equal(
    feature.state.claim?.key,
    "gamma",
    "the released claim is reassigned to a free entry, never its own",
  );
  assert.equal(feature2.state.claim?.key, "beta", "the sibling's own entry is untouched");
});

test("a primary whose pinned change already claims its entry is not handed the entry again", async () => {
  const root = await initializedRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), THREE_PLANS);
  commitIn(root, "plans");
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  // Poll 1 assigns: feature takes alpha, feature-2 takes beta; gamma stays free.
  await reasonsOf(
    schedulingCtx(root, [feature, feature2], new Map([["feature", undefined], ["feature-2", undefined]])),
  );
  assert.equal(feature.state.claim?.key, "alpha");
  // Feature's changed run now leaves only its merge pin, with the alpha claim on the commit's
  // Claim trailer (part 3e/7); main still lists alpha while the pin waits. The next poll must
  // read that trailer as the queue record: release feature's claim and keep alpha held, so the
  // primary takes the free gamma instead of alpha again.
  const sha = pinOffMain(
    root,
    (d) => fs.writeFileSync(path.join(d, "alpha.txt"), "work alpha\n"),
    'tumwater(feature): work alpha\n\nRun: feature #1 · turns 1 · ctx 0\nClaim: {"file":"PLANS.md","key":"alpha","title":"Alpha (planned 2026-01-01 by operator)"}',
  );
  await setRef(root, mergeRefName("feature"), sha);
  const second = await reasonsOf(
    schedulingCtx(root, [feature, feature2], new Map([["feature", undefined], ["feature-2", undefined]])),
  );
  assert.equal(second.has(feature), true, "the primary is admitted on a different entry");
  assert.equal(
    feature.state.claim?.key,
    "gamma",
    "the pin's claim is released and reassigned to a free entry, never its own",
  );
  assert.equal(feature2.state.claim?.key, "beta", "the sibling's own entry is untouched");
});

test("a primary owed a revision keeps its claim while its earlier change is queued", async () => {
  const root = tmpdir("tumwater-scheduling-queued-claim-revision-");
  fs.writeFileSync(path.join(root, "PLANS.md"), TWO_PLANS);
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  await reasonsOf(
    schedulingCtx(root, [feature, feature2], new Map([["feature", undefined], ["feature-2", undefined]])),
  );
  // A rejected change's revision is still owed to alpha, and the original change is queued:
  // the revision IS the owed work, so the claim is kept and the same entry re-assigned.
  feature.state.revision = { sha: "b".repeat(40), round: 1, at: T0 + 20_000 };
  enqueueMerge(root, {
    role: "feature",
    sha: "a".repeat(40),
    run: 1,
    summary: "work alpha",
    enqueuedAt: T0 + 20_000,
    claim: { file: "PLANS.md", key: "alpha", title: "Alpha (planned 2026-01-01 by operator)" },
  });
  const second = await reasonsOf(
    schedulingCtx(root, [feature, feature2], new Map([["feature", undefined], ["feature-2", undefined]])),
  );
  assert.equal(second.has(feature), true);
  assert.equal(feature.state.claim?.key, "alpha", "the owed revision keeps the entry");
});

test("a released claim is saved to disk before the runner runs again", async () => {
  const root = tmpdir("tumwater-scheduling-release-saved-");
  fs.writeFileSync(path.join(root, "PLANS.md"), TWO_PLANS);
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  const roles = () => new Map([["feature", undefined], ["feature-2", undefined]]);
  await reasonsOf(schedulingCtx(root, [feature, feature2], roles()));
  assert.equal(feature2.state.claim?.key, "beta");
  saveRunnerState(root, feature2.state);
  assert.equal(loadRunnerState(root, "feature-2").claim?.key, "beta");
  // Both entries leave Planned: no free entry, so feature-2 is an idle extra and gets no run.
  fs.writeFileSync(path.join(root, "PLANS.md"), "# Plans\n\n## Planned\n\n_None yet._\n\n## Done\n");
  await reasonsOf(schedulingCtx(root, [feature, feature2], roles()));
  assert.equal(feature2.state.claim, undefined);
  assert.equal(loadRunnerState(root, "feature-2").claim, undefined, "the release reached the state file");
});

test("lowering feature.instances releases a surplus instance's claim instead of holding it", async () => {
  const root = tmpdir("tumwater-scheduling-lowered-");
  fs.writeFileSync(path.join(root, "PLANS.md"), TWO_PLANS);
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  await reasonsOf(
    schedulingCtx(root, [feature, feature2], new Map([["feature", undefined], ["feature-2", undefined]])),
  );
  assert.equal(feature2.state.claim?.key, "beta", "instance 2 starts holding the second entry");
  // Live reload lowers the instance count but leaves feature-2's runner in place; `runnerEnabled`
  // skips its future runs. Its claim must be released as `disabled`, freeing beta for a sibling
  // instead of locking it until the 24h stale sweep.
  config.roles.feature = { enabled: true, instances: 1 };
  const reasons = await reasonsOf(
    schedulingCtx(root, [feature, feature2], new Map([["feature", undefined], ["feature-2", undefined]])),
  );
  assert.equal(feature2.state.claim, undefined, "the surplus instance's claim is released");
  assert.equal(reasons.has(feature2), false, "the surplus instance starts no run");
  assert.equal(feature.state.claim?.key, "alpha", "the surviving instance keeps its own claim");
});

test("pausing one instance releases its claim so a sibling can take the entry", async () => {
  const root = tmpdir("tumwater-scheduling-paused-instance-");
  fs.writeFileSync(path.join(root, "PLANS.md"), TWO_PLANS);
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  const roles = () => new Map([["feature", undefined], ["feature-2", undefined]]);
  await reasonsOf(schedulingCtx(root, [feature, feature2], roles()));
  assert.equal(feature2.state.claim?.key, "beta");
  await reasonsOf({
    ...schedulingCtx(root, [feature, feature2], roles()),
    pausedRoles: new Set(["feature-2"]),
  });
  assert.equal(feature2.state.claim, undefined, "the paused instance gives its entry back");
  assert.equal(loadRunnerState(root, "feature-2").claim, undefined, "the release reached the state file");
  assert.equal(feature.state.claim?.key, "alpha");
});

test("pausing instance 1 under its feature-1 key releases its claim and leaves feature-2 working", async () => {
  const root = tmpdir("tumwater-scheduling-paused-instance-one-");
  fs.writeFileSync(path.join(root, "PLANS.md"), TWO_PLANS);
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  const roles = () => new Map([["feature", undefined], ["feature-2", undefined]]);
  await reasonsOf(schedulingCtx(root, [feature, feature2], roles()));
  assert.equal(feature.state.claim?.key, "alpha");
  const reasons = await reasonsOf({
    ...schedulingCtx(root, [feature, feature2], roles()),
    pausedRoles: new Set(["feature-1"]),
  });
  assert.equal(feature.state.claim, undefined, "the paused instance 1 gives its entry back");
  assert.equal(reasons.has(feature), false, "instance 1 starts no run");
  assert.equal(reasons.has(feature2), true, "feature-2 is not stopped");
  assert.equal(feature2.state.claim?.key, "beta");
});

test("pausing the whole feature role keeps every instance's claim", async () => {
  const root = tmpdir("tumwater-scheduling-paused-role-");
  fs.writeFileSync(path.join(root, "PLANS.md"), TWO_PLANS);
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  const roles = () => new Map([["feature", undefined], ["feature-2", undefined]]);
  await reasonsOf(schedulingCtx(root, [feature, feature2], roles()));
  await reasonsOf({
    ...schedulingCtx(root, [feature, feature2], roles()),
    pausedRoles: new Set(["feature", "feature-2"]),
  });
  assert.equal(feature2.state.claim?.key, "beta");
});

test("a single feature runner is not assigned a claim", async () => {
  const root = tmpdir("tumwater-scheduling-single-");
  fs.writeFileSync(path.join(root, "PLANS.md"), TWO_PLANS);
  const feature = fakeRunner("feature", defaultConfig());
  const reasons = await reasonsOf(
    schedulingCtx(root, [feature], new Map([["feature", undefined]])),
  );
  assert.equal(reasons.has(feature), true);
  assert.equal(feature.state.claim, undefined);
});

test("a busy unclaimed base holds the group so a new instance cannot take its entry", async () => {
  const root = tmpdir("tumwater-scheduling-busy-base-");
  fs.writeFileSync(path.join(root, "PLANS.md"), TWO_PLANS);
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  // The base took alpha while it was the only runner (single-runner bases record no claim) and
  // is mid-run when the live reload raises `instances` and spawns feature-2. The group must
  // hold assignment until the base settles rather than hand alpha to the sibling.
  feature.state.running = true;
  const reasons = await reasonsOf(
    schedulingCtx(root, [feature, feature2], new Map([["feature", undefined], ["feature-2", undefined]])),
  );
  assert.equal(feature2.state.claim, undefined, "the added instance is not assigned the base's in-flight entry");
  assert.equal(reasons.has(feature2), false, "and it starts no run while the group holds");
});

test("a base with an outstanding revision and no claim also holds the group", async () => {
  const root = tmpdir("tumwater-scheduling-busy-revision-");
  fs.writeFileSync(path.join(root, "PLANS.md"), TWO_PLANS);
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  // The base's change is out of the merge queue for a revision (state.revision) and it never
  // recorded a claim: the same unclaimed-mid-entry shape, caught while the base is idle.
  feature.state.revision = { sha: "deadbeef", round: 1, at: T0 };
  const reasons = await reasonsOf(
    schedulingCtx(root, [feature, feature2], new Map([["feature", undefined], ["feature-2", undefined]])),
  );
  assert.equal(feature2.state.claim, undefined, "the revision holds the group too");
  // The holder itself must still run: only its revision can settle the hold, so skipping it
  // too deadlocks every instance (the 2026-10-09 team stall).
  assert.equal(reasons.has(feature), true, "the base still runs to finish its revision");
  assert.equal(feature.state.claim, undefined, "and is assigned no new entry");
});

test("a sibling held by an unclaimed mid-entry runner records claim-hold, cleared once admitted", async () => {
  const root = tmpdir("tumwater-scheduling-skip-claim-hold-");
  fs.writeFileSync(path.join(root, "PLANS.md"), TWO_PLANS);
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  feature.state.revision = { sha: "deadbeef", round: 1, at: T0 };
  const roleProviders = new Map([["feature", undefined], ["feature-2", undefined]]);
  await reasonsOf(schedulingCtx(root, [feature, feature2], roleProviders));
  assert.equal(feature2.state.skipReason, "claim-hold");
  assert.equal(loadRunnerState(root, "feature-2").skipReason, "claim-hold");
  feature.state.revision = undefined;
  const reasons = await reasonsOf(schedulingCtx(root, [feature, feature2], roleProviders));
  assert.equal(reasons.has(feature2), true, "the hold cleared, so the sibling is admitted");
  assert.equal(feature2.state.skipReason, undefined);
  assert.equal(loadRunnerState(root, "feature-2").skipReason, undefined);
});

test("a deferred maintenance role records its deferral once per episode", async () => {
  const root = tmpdir("tumwater-scheduling-skip-deferred-");
  const clean = fakeRunner("clean", defaultConfig());
  clean.state.runs = 1;
  clean.state.lastResult = "no_change";
  clean.state.lastMainHead = "abc"; // a deferral needs a prior head to compare against
  const ctx = () => ({
    ...schedulingCtx(root, [clean], new Map([["clean", undefined]])),
    workBacklogOpen: true,
    planBacklogFull: false,
  });
  const reasons = await reasonsOf(ctx());
  assert.equal(reasons.has(clean), false, "the open backlog defers the due role");
  assert.equal(clean.state.skipReason, "deferred-backlog");
  assert.equal(loadRunnerState(root, "clean").skipReason, "deferred-backlog");
  const file = statePath(root, "clean");
  fs.rmSync(file);
  await reasonsOf(ctx());
  assert.equal(fs.existsSync(file), false, "the unchanged verdict does not rewrite the state file");
});

test("the reviewer-hold parks only the no-role review runs — a named role is never held", async () => {
  const root = tmpdir("tumwater-scheduling-review-");
  const runners = [fakeRunner("feature", defaultConfig()), fakeRunner("dedupe", defaultConfig())];
  const roleProviders = new Map([
    ["feature", "Q"],
    ["dedupe", "Q"],
  ]);

  // A storm on the reviewer's provider while the review gate is on: the scheduling pass carries
  // no reviewer hold at all (every role keeps authoring), and the merge start gate parks only
  // the no-role review-run starts, never a named entry — so a role's merge starts while the
  // reviewer's provider is held.
  const ctx = schedulingCtx(root, runners, roleProviders);
  const reasonsHeld = await reasonsOf(ctx);
  assert.equal(reasonsHeld.size, 2, "every role's run is admitted; the scheduling pass carries no reviewer hold");
  assert.equal(mergeStartHeld(false, true, "feature"), false, "a role's merge starts while the reviewer's provider is held");
  assert.equal(mergeStartHeld(false, true), true, "the owed review-run start (the no-role startHeld) stays parked while the reviewer's provider is held");

  // When the review hold lifts, the no-role review-run start re-opens as before.
  assert.equal(mergeStartHeld(false, false), false, "the owed review-run start resumes once the review hold lifts");
});

/** Put a directory where the append-only events log belongs: every logEvent under `root`
 * throws EISDIR, while every other file under the real root still writes normally. The
 * scheduling pass runs inside the orchestrator's catch-less poll loop, so an unwritable
 * feed must not end the team: each converted event site has to survive the throw and
 * still perform the bookkeeping the event reports. */

test("a claim assignment survives an unwritable events feed", async () => {
  const root = tmpdir("tumwater-scheduling-best-effort-assign-");
  fs.writeFileSync(path.join(root, "PLANS.md"), TWO_PLANS);
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  unwritableEvents(root);
  // Before the fix this poll rejected with EISDIR at the assignment's logEvent; the claim
  // must still be taken so the instance's work is not silently skipped.
  const reasons = await reasonsOf(
    schedulingCtx(root, [feature, feature2], new Map([["feature", undefined], ["feature-2", undefined]])),
  );
  assert.equal(reasons.has(feature), true);
  assert.equal(feature.state.claim?.key, "alpha");
  assert.equal(feature2.state.claim?.key, "beta");
});

test("a claim release survives an unwritable events feed", async () => {
  const root = tmpdir("tumwater-scheduling-best-effort-release-");
  fs.writeFileSync(path.join(root, "PLANS.md"), TWO_PLANS);
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  await reasonsOf(
    schedulingCtx(root, [feature, feature2], new Map([["feature", undefined], ["feature-2", undefined]])),
  );
  assert.equal(feature2.state.claim?.key, "beta");
  // Lower the instance count; the surplus instance's claim release logs an event.
  config.roles.feature = { enabled: true, instances: 1 };
  unwritableEvents(root);
  await reasonsOf(
    schedulingCtx(root, [feature, feature2], new Map([["feature", undefined], ["feature-2", undefined]])),
  );
  assert.equal(feature2.state.claim, undefined, "the release happened despite the unwritable feed");
});

test("a stale-claim warning survives an unwritable events feed", async () => {
  const root = tmpdir("tumwater-scheduling-best-effort-stale-");
  fs.writeFileSync(path.join(root, "PLANS.md"), TWO_PLANS);
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  feature.state.claim = {
    file: "PLANS.md",
    key: "alpha",
    title: "Alpha",
    at: T0,
    source: "assigned",
  };
  feature2.state.claim = {
    file: "PLANS.md",
    key: "beta",
    title: "Beta",
    at: T0 - CLAIM_IDLE_MAX_MS - 1,
    source: "assigned",
  };
  unwritableEvents(root);
  await reasonsOf(
    schedulingCtx(root, [feature, feature2], new Map([["feature", undefined], ["feature-2", undefined]])),
  );
  assert.equal(feature.state.claim?.key, "alpha", "the live claim is kept");
  // The stale claim was released (and may be re-assigned in the same poll): either way the
  // poll completed instead of rejecting on the warning's logEvent.
  assert.notEqual(feature2.state.claim?.at, T0 - CLAIM_IDLE_MAX_MS - 1);
});

test("a run_deferred event survives an unwritable events feed", async () => {
  const root = tmpdir("tumwater-scheduling-best-effort-deferred-");
  const runner = fakeRunner("clean", defaultConfig());
  runner.state.lastResult = "no_change";
  runner.state.lastMainHead = "abc";
  runner.state.runs = 1;
  unwritableEvents(root);
  const c = schedulingCtx(root, [runner], new Map([["clean", undefined]]));
  c.workBacklogOpen = true;
  const reasons = await reasonsOf(c);
  assert.equal(reasons.has(runner), false, "the maintenance run is still deferred");
  assert.equal(c.deferredDue.get("clean"), true, "the deferral edge is still remembered");
});

test("the bootstrap hold blocks maintenance through scheduling but admits plan and feature", async () => {
  const root = tmpdir("tumwater-scheduling-bootstrap-");
  const runners = [
    fakeRunner("plan", defaultConfig()),
    fakeRunner("feature", defaultConfig()),
    fakeRunner("clean", defaultConfig()),
  ];
  const ctx = schedulingCtx(
    root,
    runners,
    new Map([
      ["plan", undefined],
      ["feature", undefined],
      ["clean", undefined],
    ]),
  );
  ctx.bootstrapHeld = new Set(["clean"]);
  const reasons = await reasonsOf(ctx);
  assert.equal(reasons.has(runners[2]!), false, "a bootstrap-held maintenance role starts no run");
  assert.equal(reasons.has(runners[0]!), true, "plan keeps running during bootstrap");
  assert.equal(reasons.has(runners[1]!), true, "feature keeps running during bootstrap");
});

test("the maintenance quota holds a maintenance role; a fresh wake admits one run anyway", async () => {
  const root = tmpdir("tumwater-scheduling-quota-");
  const runners = [fakeRunner("clean", defaultConfig()), fakeRunner("feature", defaultConfig())];
  const ctx = schedulingCtx(
    root,
    runners,
    new Map([
      ["clean", undefined],
      ["feature", undefined],
    ]),
  );
  ctx.maintenanceQuota = { allowance: 12, used: 12, held: true };
  const held = await reasonsOf(ctx);
  assert.equal(held.has(runners[0]!), false, "a quota-held maintenance role starts no run");
  assert.equal(held.has(runners[1]!), true, "work roles are unaffected by the maintenance allowance");

  // A fresh operator wake is demand, not idle maintenance: it outranks the hold exactly as it
  // does the bootstrap and need-based deferrals, so `tumwater wake clean` starts one run.
  const clean = runners[0]!;
  clean.state.wokenAt = T0 + 5_000;
  clean.state.lastRunEndedAt = T0 + 1_000;
  const woken = await reasonsOf(ctx);
  assert.equal(woken.has(clean), true, "a fresh wake admits one run while the quota holds");
});

test("once-mode settles each starting hold with its own label, so a held role never reads as paused", async () => {
  // The --once report's reason is what an operator (and a --json consumer branching on
  // `reason === "paused"`) reads as the whole answer. One bare word for four different holds
  // sent the operator to `resume`, which answers `not_paused` on a bootstrap-held role. Each
  // hold now settles with the words the status payload already uses for it; only the pauses
  // `tumwater resume` actually lifts keep plain `paused`.
  const cases: { name: string; hold: (ctx: SchedulingPassCtx, runner: RoleRunner) => void; want: string }[] = [
    {
      name: "pause marker",
      hold: (ctx, r) => (ctx.pausedRoles = new Set([r.role])),
      want: "paused", // the one hold `resume --role <id>` answers
    },
    { name: "team pause", hold: (ctx) => (ctx.userPaused = true), want: "paused" },
    { name: "daily cap", hold: (ctx, r) => (ctx.capPaused = new Set([r.role])), want: "cap paused" },
    {
      name: "maintenance allowance",
      hold: (ctx) => (ctx.maintenanceQuota = { allowance: 12, used: 13, held: true }),
      want: "held: maintenance quota 13/12",
    },
    { name: "bootstrap", hold: (ctx, r) => (ctx.bootstrapHeld = new Set([r.role])), want: "held: bootstrap" },
    { name: "budget pause", hold: (ctx, r) => (ctx.budgetPausedRoles = new Set([r.role])), want: "budget paused" },
    { name: "quiet hours", hold: (ctx) => (ctx.quietNow = true), want: "held: quiet hours" },
    // Two holds standing at once: the label must name the one the operator's lever answers first,
    // the precedence status-model.ts's heldPhase already documents (user pause > quiet window >
    // budget pause). A per-hold table alone cannot show this — each row stages one hold.
    {
      name: "team pause over budget",
      hold: (ctx, r) => {
        ctx.userPaused = true;
        ctx.budgetPausedRoles = new Set([r.role]);
      },
      want: "paused", // `resume` answers the operator's pause; a config edit answers the spend cap
    },
    {
      name: "team pause over quiet hours",
      hold: (ctx) => {
        ctx.userPaused = true;
        ctx.quietNow = true;
      },
      want: "paused", // heldPhase checks the operator pause before the quiet window
    },
    {
      name: "quiet window over budget",
      hold: (ctx, r) => {
        ctx.quietNow = true;
        ctx.budgetPausedRoles = new Set([r.role]);
      },
      want: "held: quiet hours", // the status ladder ranks the role's schedule above spend state
    },
    {
      name: "model check",
      hold: (ctx, r) => (ctx.modelCheckHeld = new Set([r.role])),
      want: "waiting: model check",
    },
    // The two starting holds that carried NO settle at all: each left the runner unsettled, and
    // exitReady needs a settle on every runner, so the round idled while the hold stood — up to
    // HOLD_CAP_MS (15 min) for a storm, indefinitely on a full disk.
    {
      name: "disk floor",
      hold: (ctx) => (ctx.diskHeld = true),
      want: "waiting: low disk",
    },
    {
      name: "restart hold",
      hold: (ctx) => (ctx.holdForRestart = true),
      want: "waiting: update",
    },
    {
      name: "provider storm",
      hold: (ctx, r) => (ctx.heldProviders = new Set([ctx.roleProviders.get(r.role)])),
      want: "held: provider failure",
    },
    {
      name: "model-load pair",
      hold: (ctx, r) => {
        ctx.rolePairs = new Map([[r.role, "P/m1"]]);
        ctx.heldPairs = new Set(["P/m1"]);
      },
      want: "held: provider failure",
    },
  ];
  for (const { name, hold, want } of cases) {
    const root = tmpdir(`tumwater-scheduling-once-label-${name.replace(/ /g, "-")}-`);
    const clean = fakeRunner("clean", defaultConfig());
    const ctx = { ...schedulingCtx(root, [clean], new Map([["clean", undefined]])), once: new OnceRound([clean], true) };
    hold(ctx, clean);
    await reasonsOf(ctx);
    assert.equal(ctx.once.reasons.get("clean"), want, `${name}: the settle label names the hold`);
    assert.equal(ctx.once.reasons.get("clean") === "paused", want === "paused", `${name}: only a pause reads bare`);
  }
});

test("the allowance's in-flight headroom starts at most one of two due maintenance roles per poll", async () => {
  const root = tmpdir("tumwater-scheduling-quota-race-");
  const runners = [fakeRunner("clean", defaultConfig()), fakeRunner("dedupe", defaultConfig())];
  const now = T0 + 10_000;
  // No work merges, so the floor allowance is 12; 11 maintenance merges leave exactly one
  // open slot in the rolling window.
  writeEvents(
    root,
    Array.from({ length: 11 }, (_, i) => ({
      ts: now - HOUR,
      loop: "clean", // retired-name-ok: legacy event field in a fixture
      type: "merged",
      commit: `c${i}`,
    })),
  );
  const gate = pollMaintenanceQuotaGate(
    root,
    newMaintenanceQuotaGateState(),
    runners.map((r) => ({ role: r.role, enabled: true, running: false })),
    0,
    now,
  );
  assert.deepEqual(gate, { allowance: 12, used: 11, held: false }, "one slot is open");

  // First poll: both maintenance roles are due, but only one may take the open slot. The gate's
  // verdict is computed once, so the reservation has to be spent in the scheduling pass itself —
  // without it both roles would be admitted and the window would overshoot by one.
  const first = schedulingCtx(
    root,
    runners,
    new Map([
      ["clean", undefined],
      ["dedupe", undefined],
    ]),
  );
  first.maintenanceQuota = gate;
  const firstReasons = await reasonsOf(first);
  assert.equal(firstReasons.has(runners[0]!), true, "the first due role takes the open slot");
  assert.equal(firstReasons.has(runners[1]!), false, "the second waits its turn");
  // The per-poll headroom declined the second due maintenance role with a skipReason, so the
  // phase cell names the allowance instead of reading the bare "due — starts on the next poll".
  assert.equal(runners[1]!.state.skipReason, "maintenance-due-cap");

  // The first run ends without merge (so the merged count, and the allowance, are unchanged).
  // Its backoff now makes it not due; the second takes the slot on the next poll — one run,
  // not two, between the two starts.
  runners[0]!.state.lastRunEndedAt = now;
  runners[0]!.state.nextRunAt = now + HOUR;
  const second = schedulingCtx(
    root,
    runners,
    new Map([
      ["clean", undefined],
      ["dedupe", undefined],
    ]),
  );
  second.maintenanceQuota = gate;
  const secondReasons = await reasonsOf(second);
  assert.equal(secondReasons.has(runners[0]!), false, "the first role is back in its gap");
  assert.equal(secondReasons.has(runners[1]!), true, "the second role starts one run later");
});

// Maintenance mode (GitHub issue #11, part 2/3): the setting binds — the scheduling poll
// declines every start of a feature-role runner while it is on, the decline is observable as a
// recorded skip reason, and every other role's start is untouched.

test("maintenance mode holds every feature-role start and records the reason; other roles run on", async () => {
  const root = tmpdir("tumwater-scheduling-maintenance-mode-");
  fs.writeFileSync(path.join(root, "PLANS.md"), TWO_PLANS);
  fs.writeFileSync(path.join(root, "BUGS.md"), bugsFile(OPEN_BUG));
  const config = defaultConfig();
  const feature = fakeRunner("feature", config);
  const bugfix = fakeRunner("bugfix", config);
  const plan = fakeRunner("plan", config);
  const roleProviders = new Map([
    ["feature", undefined],
    ["bugfix", undefined],
    ["plan", undefined],
  ]);
  const ctx = schedulingCtx(root, [feature, bugfix, plan], roleProviders);
  // The mode off (the default): the poll behaves exactly as today — a due feature runner
  // meets no new gate.
  const off = await reasonsOf(ctx);
  assert.equal(off.has(feature), true, "with the mode off a due feature runner runs");
  assert.equal(off.has(bugfix), true);
  assert.equal(off.has(plan), true);

  // The mode on: the feature-role start is declined with the recorded reason, persisted so
  // the dashboard cell names it; bugfix and plan keep running, and the gate records no
  // reason for them.
  config.maintenanceMode = true;
  const on = await reasonsOf(ctx);
  assert.equal(on.has(feature), false, "maintenance mode holds the feature-role start");
  assert.equal(feature.state.skipReason, "maintenance-mode");
  assert.equal(
    loadRunnerState(root, "feature").skipReason,
    "maintenance-mode",
    "the recorded reason reaches the state file, and healVocabulary keeps it",
  );
  assert.equal(on.has(bugfix), true, "bugfix keeps running under the mode");
  assert.equal(on.has(plan), true, "plan keeps running under the mode");
  assert.equal(bugfix.state.skipReason, undefined, "the gate records no reason for a non-feature role");
  assert.equal(plan.state.skipReason, undefined);
});

test("a feature-role runner owed a review still claims it under maintenance mode", async () => {
  // The owed-review check sits ahead of every starting hold: a review finishes committed work,
  // as a merge does, so the mode's hold on new feature work does not park it.
  const root = tmpdir("tumwater-scheduling-maintenance-review-");
  const config = defaultConfig();
  config.maintenanceMode = true;
  const feature = fakeRunner("feature", config);
  // The authoring clock would hold it: its run just ended and its next run is far off.
  feature.state.lastRunEndedAt = T0 + 10_000;
  feature.state.nextRunAt = T0 + HOUR;
  addPostReview(root, { commit: "abc1234", role: "feature", summary: "add x" });
  const { reasons } = await pollRunnerReasons(
    schedulingCtx(root, [feature], new Map([["feature", undefined]])),
  );
  assert.equal(reasons.get(feature), "review", "the owed review starts under the mode's hold");
  assert.deepEqual(feature.state.reviewClaim, { commit: "abc1234", role: "feature", at: T0 + 10_000 });
});

test("once mode settles a feature-role runner held by maintenance mode, so the round can end", async () => {
  // The gate declines the start before the due check, so like every starting hold it carries a
  // once-mode settle label: without it the runner stays unsettled and exitReady never fires,
  // and a --once round idle-polls for as long as the mode stands.
  const root = tmpdir("tumwater-scheduling-once-maintenance-mode-");
  const config = defaultConfig();
  config.maintenanceMode = true;
  const feature = fakeRunner("feature", config);
  const ctx = {
    ...schedulingCtx(root, [feature], new Map([["feature", undefined]])),
    once: new OnceRound([feature], true),
  };
  await reasonsOf(ctx);
  assert.equal(
    ctx.once.reasons.get("feature"),
    "held: maintenance mode",
    "the mode's hold settles the once round's answer with its own label",
  );
  assert.equal(ctx.once.isSettled(feature), true, "the settled runner lets exitReady fire");
});

test("maintenance mode holds every feature-role instance, bare and numbered, and records the reason; other roles' instances run on", async () => {
  // The gate's doc comment promises EVERY feature-role instance is declined here — the
  // numbered instance through baseRoleOf, not only the bare id.
  const root = tmpdir("tumwater-scheduling-maintenance-instance-");
  fs.writeFileSync(path.join(root, "PLANS.md"), TWO_PLANS);
  fs.writeFileSync(path.join(root, "BUGS.md"), bugsFile(OPEN_BUG));
  const config = defaultConfig();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  const bugfix2 = fakeRunner("bugfix-2", config);
  const roleProviders = new Map([
    ["feature", undefined],
    ["feature-2", undefined],
    ["bugfix-2", undefined],
  ]);
  const ctx = schedulingCtx(root, [feature, feature2, bugfix2], roleProviders);
  // The mode off (the default): the numbered instance meets no new gate, like the bare id.
  const off = await reasonsOf(ctx);
  assert.equal(off.has(feature2), true, "with the mode off a due feature-2 runner runs");
  assert.equal(off.has(bugfix2), true);

  config.maintenanceMode = true;
  const on = await reasonsOf(ctx);
  assert.equal(on.has(feature), false, "the bare feature id is held by the mode");
  assert.equal(on.has(feature2), false, "the numbered instance is held by the same gate");
  assert.equal(feature2.state.skipReason, "maintenance-mode");
  assert.equal(
    loadRunnerState(root, "feature-2").skipReason,
    "maintenance-mode",
    "the instance's recorded reason reaches its own state file",
  );
  assert.equal(on.has(bugfix2), true, "bugfix's instance keeps running under the mode");
  assert.equal(bugfix2.state.skipReason, undefined, "the gate records no reason for a non-feature instance");
});

test("once mode settles a numbered feature-role instance held by maintenance mode, so the round can end", async () => {
  // The settle label reads the same predicate as the gate, so a numbered instance settles
  // like the bare id — an unlabeled arm would leave the once round idle-polling.
  const root = tmpdir("tumwater-scheduling-once-maintenance-instance-");
  const config = defaultConfig();
  config.maintenanceMode = true;
  const feature2 = fakeRunner("feature-2", config);
  const ctx = {
    ...schedulingCtx(root, [feature2], new Map([["feature-2", undefined]])),
    once: new OnceRound([feature2], true),
  };
  await reasonsOf(ctx);
  assert.equal(
    ctx.once.reasons.get("feature-2"),
    "held: maintenance mode",
    "the instance's hold settles the once round's answer with its own label",
  );
  assert.equal(ctx.once.isSettled(feature2), true, "the settled instance lets exitReady fire");
});

function heldPrimarySetup(prefix: string) {
  const root = tmpdir(prefix);
  fs.writeFileSync(path.join(root, "PLANS.md"), TWO_PLANS);
  fs.writeFileSync(path.join(root, "README.md"), "# proj\n");
  const config = defaultConfig();
  config.roles.feature = { enabled: true, instances: 3 };
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  const feature3 = fakeRunner("feature-3", config);
  const claim = (key: string) => ({ file: "PLANS.md" as const, key, title: key, at: 1_000_010_000, source: "assigned" as const });
  feature2.state.claim = claim("alpha");
  feature3.state.claim = claim("beta");
  const roleProviders = new Map([["feature", undefined], ["feature-2", undefined], ["feature-3", undefined]]);
  return { root, config, feature, ctx: schedulingCtx(root, [feature, feature2, feature3], roleProviders) };
}

test("a primary whose eligible entries siblings hold stands down, and the prompt names them", async () => {
  const { root, config, feature, ctx } = heldPrimarySetup("tumwater-scheduling-held-");
  const nextRunAt = feature.state.nextRunAt;
  const backoffSeconds = feature.state.backoffSeconds;
  const reasons = await reasonsOf(ctx);
  assert.equal(reasons.has(feature), false);
  assert.equal(feature.state.skipReason, "no-free-entry");
  assert.equal(feature.state.nextRunAt, nextRunAt);
  assert.equal(feature.state.backoffSeconds, backoffSeconds);
  assert.equal(feature.state.claim, undefined);
  assert.equal(feature.state.heldElsewhere?.length, 2);
  const result = assembleRunPrompt({ root, config, role: "feature", state: feature.state });
  assert.match(result?.prompt ?? "", /<held-entries>[\s\S]*do not pick, edit, or implement them/);
  assert.match(result?.prompt ?? "", /- ".*"/);
});

test("a freshly woken primary whose eligible entries siblings hold is admitted unassigned", async () => {
  const { feature, ctx } = heldPrimarySetup("tumwater-scheduling-held-woken-");
  feature.state.lastRunEndedAt = 1_000_000_000;
  feature.state.wokenAt = 1_000_005_000;
  const reasons = await reasonsOf(ctx);
  assert.equal(reasons.has(feature), true);
  assert.equal(feature.state.claim, undefined);
  assert.equal(feature.state.heldElsewhere?.length, 2);
});

test("a bugfix primary stands down when siblings hold every eligible bug, but searches with none open", async () => {
  const config = defaultConfig();
  config.roles.bugfix = { enabled: true, instances: 2 };
  const roleProviders = new Map([["bugfix", undefined], ["bugfix-2", undefined]]);
  const held = tmpdir("tumwater-scheduling-bugfix-held-");
  fs.writeFileSync(path.join(held, "BUGS.md"), bugsFile(OPEN_BUG));
  const primary = fakeRunner("bugfix", config);
  const second = fakeRunner("bugfix-2", config);
  second.state.claim = { file: "BUGS.md", key: "live bug", title: "Live bug", at: 1_000_010_000, source: "assigned" };
  const reasons = await reasonsOf(schedulingCtx(held, [primary, second], roleProviders));
  assert.equal(reasons.has(primary), false);
  assert.equal(primary.state.skipReason, "no-free-entry");

  const none = tmpdir("tumwater-scheduling-bugfix-none-");
  fs.writeFileSync(path.join(none, "BUGS.md"), bugsFile());
  const primary2 = fakeRunner("bugfix", config);
  const second2 = fakeRunner("bugfix-2", config);
  const reasons2 = await reasonsOf(schedulingCtx(none, [primary2, second2], roleProviders));
  assert.equal(reasons2.has(primary2), true);
});

function twoBugfixInstances(): TumwaterConfig {
  const config = defaultConfig();
  config.roles.bugfix = { enabled: true, instances: 2 };
  return config;
}

/** An idle runner whose scheduled clock is not due, so only a queued prompt can admit it. */
function inboxOnlyRunner(config: TumwaterConfig, role: string): RoleRunner {
  const r = fakeRunner(role, config);
  r.state.runs = 1;
  r.state.nextRunAt = T0 + HOUR;
  r.state.backoffSeconds = 30;
  return r;
}

test("a filing prompt for an entry a sibling holds starts no run and is dropped with an event", async () => {
  const root = tmpdir("tumwater-scheduling-filing-held-");
  fs.writeFileSync(path.join(root, "BUGS.md"), bugsFile(OPEN_BUG));
  const config = twoBugfixInstances();
  const primary = inboxOnlyRunner(config, "bugfix");
  const second = inboxOnlyRunner(config, "bugfix-2");
  second.state.claim = { file: "BUGS.md", key: "live bug", title: "Live bug (found by x 2026-01-01)", at: T0, source: "assigned" };
  enqueueRolePrompt(root, "bugfix", bugWakeText("Live bug"));
  const ctx = schedulingCtx(root, [primary, second], new Map([["bugfix", undefined], ["bugfix-2", undefined]]));
  ctx.openBugsNow = true;
  const reasons = await reasonsOf(ctx);
  assert.equal(reasons.has(primary), false, "the held entry starts no run for the queued prompt");
  assert.equal(fs.readdirSync(roleInboxDir(root, "bugfix")).length, 0, "the stale prompt is gone");
  const dropped = eventsOfType(root, "prompt_cancelled");
  assert.equal(dropped.length, 1, "the drop is logged as a prompt_cancelled event");
  assert.equal(dropped[0]?.source, "bugfix");
});

test("a filing prompt for a free entry gives the run that entry's claim", async () => {
  const root = tmpdir("tumwater-scheduling-filing-free-");
  const other = "### Other bug (found by x 2026-01-01)\n\nBody.\n";
  fs.writeFileSync(path.join(root, "BUGS.md"), bugsFile(OPEN_BUG, other));
  const config = twoBugfixInstances();
  const primary = inboxOnlyRunner(config, "bugfix");
  const second = inboxOnlyRunner(config, "bugfix-2");
  enqueueRolePrompt(root, "bugfix", bugWakeText("Other bug"));
  const ctx = schedulingCtx(root, [primary, second], new Map([["bugfix", undefined], ["bugfix-2", undefined]]));
  ctx.openBugsNow = true;
  const reasons = await reasonsOf(ctx);
  assert.equal(reasons.get(primary), "inbox");
  assert.equal(primary.state.claim?.key, "other bug", "the prompt's own entry is claimed, not the first free one");
  assert.equal(primary.state.claim?.title, "Other bug (found by x 2026-01-01)");
  assert.equal(second.state.claim, undefined);
  assert.equal(fs.readdirSync(roleInboxDir(root, "bugfix")).length, 1, "the free prompt stays queued for its run");
  assert.equal(eventsOfType(root, "prompt_cancelled").length, 0);
});

test("a filing prompt for an entry no longer open is dropped", async () => {
  const root = tmpdir("tumwater-scheduling-filing-closed-");
  fs.writeFileSync(path.join(root, "BUGS.md"), bugsFile());
  const config = twoBugfixInstances();
  const primary = inboxOnlyRunner(config, "bugfix");
  const second = inboxOnlyRunner(config, "bugfix-2");
  enqueueRolePrompt(root, "bugfix", bugWakeText("Live bug"));
  const reasons = await reasonsOf(schedulingCtx(root, [primary, second], new Map([["bugfix", undefined], ["bugfix-2", undefined]])));
  assert.equal(reasons.has(primary), false, "a closed entry's prompt starts no run");
  assert.equal(fs.readdirSync(roleInboxDir(root, "bugfix")).length, 0);
  assert.equal(eventsOfType(root, "prompt_cancelled").length, 1);
});

test("a plan filing prompt for a closed plan is dropped from feature's inbox", async () => {
  const root = tmpdir("tumwater-scheduling-filing-plan-closed-");
  fs.writeFileSync(path.join(root, "PLANS.md"), "# Plans\n\n## Planned\n\n## Done\n");
  const config = defaultConfig();
  config.roles.feature = { enabled: true, instances: 2 };
  const primary = inboxOnlyRunner(config, "feature");
  const second = inboxOnlyRunner(config, "feature-2");
  enqueueRolePrompt(root, "feature", planWakeText("Gone plan"));
  const reasons = await reasonsOf(schedulingCtx(root, [primary, second], new Map([["feature", undefined], ["feature-2", undefined]])));
  assert.equal(reasons.has(primary), false, "a closed plan's prompt starts no run");
  assert.equal(fs.readdirSync(roleInboxDir(root, "feature")).length, 0);
  assert.equal(eventsOfType(root, "prompt_cancelled").length, 1);
});

test("a filing prompt for a free entry waits out a group claim hold instead of being dropped", async () => {
  const root = tmpdir("tumwater-scheduling-filing-hold-");
  fs.writeFileSync(path.join(root, "BUGS.md"), bugsFile(OPEN_BUG));
  const config = twoBugfixInstances();
  const primary = inboxOnlyRunner(config, "bugfix");
  const second = inboxOnlyRunner(config, "bugfix-2");
  // The primary is a busy unclaimed runner (mid-entry, no claim), so the group holds assignment.
  primary.state.running = true;
  enqueueRolePrompt(root, "bugfix-2", bugWakeText("Live bug"));
  const roles = new Map([["bugfix", undefined], ["bugfix-2", undefined]]);
  const held = await reasonsOf(schedulingCtx(root, [primary, second], roles));
  assert.equal(held.has(second), false, "the held group starts no run for the free entry");
  assert.equal(second.state.skipReason, "claim-hold");
  assert.equal(fs.readdirSync(roleInboxDir(root, "bugfix-2")).length, 1, "the free prompt stays queued");
  assert.equal(eventsOfType(root, "prompt_cancelled").length, 0, "no prompt is dropped by the hold");
  primary.state.running = false;
  const clear = await reasonsOf(schedulingCtx(root, [primary, second], roles));
  assert.equal(clear.get(second), "inbox", "once the hold clears the prompt starts its run");
  assert.equal(second.state.claim?.key, "live bug", "and the run claims the prompt's own entry");
});

test("a stale held-entries list is cleared once the role has no claim group", async () => {
  const root = tmpdir("tumwater-scheduling-held-stale-");
  fs.writeFileSync(path.join(root, "PLANS.md"), TWO_PLANS);
  fs.writeFileSync(path.join(root, "README.md"), "# proj\n");
  const config = defaultConfig();
  config.roles.feature = { enabled: true, instances: 1 };
  const feature = fakeRunner("feature", config);
  feature.state.heldElsewhere = ["alpha"];
  await reasonsOf(schedulingCtx(root, [feature], new Map([["feature", undefined]])));
  assert.equal(feature.state.heldElsewhere, undefined);
});

// The held-entries list is the poll's snapshot of what siblings hold, so every unclaimed
// admission rewrites it. A revision run used to keep the snapshot taken while its own change
// waited in the merge queue (the queue's claim held the entry), so the list named the
// revision's own bug and the stage's held-entry finding told each run to revert it: bugfix
// re-applied and reverted one revision for 19 runs (2026-11-05..08).
for (const [label, setup] of [
  ["a revision", (r: RoleRunner) => { r.state.revision = { sha: "abc", round: 1, at: T0 }; }],
  ["a resume", (r: RoleRunner) => { r.state.resumePending = true; }],
  ["a queued prompt", (r: RoleRunner, root: string) => { enqueueRolePrompt(root, r.role, "hi"); }],
] as const) {
  test(`${label} run re-reads its held-entries list, which never names its own entry`, async () => {
    const own = "Own bug (found by x 2026-01-01)";
    const sibling = "Sibling bug (found by x 2026-01-01)";
    const config = defaultConfig();
    config.roles.bugfix = { enabled: true, instances: 2 };
    const roleProviders = new Map([["bugfix", undefined], ["bugfix-2", undefined]]);
    const admit = async (siblingClaims: boolean) => {
      const root = tmpdir("tumwater-scheduling-held-refresh-");
      fs.writeFileSync(path.join(root, "BUGS.md"), bugsFile(`### ${own}\n\nBody.\n`, `### ${sibling}\n\nBody.\n`));
      const primary = ranFeature(config, "bugfix");
      const second = fakeRunner("bugfix-2", config);
      if (siblingClaims) {
        second.state.claim = { file: "BUGS.md", key: "sibling bug", title: sibling, at: T0, source: "assigned" };
      }
      setup(primary, root);
      primary.state.heldElsewhere = [own]; // stale: written while its own change was queued
      const ctx = schedulingCtx(root, [primary, second], roleProviders);
      ctx.openBugsNow = true;
      const reasons = await reasonsOf(ctx);
      assert.equal(reasons.has(primary), true, `${label} run is admitted`);
      assert.equal(primary.state.claim, undefined, "it proceeds unassigned");
      return primary.state.heldElsewhere;
    };
    assert.deepEqual(await admit(true), [sibling], "only the sibling's live claim is listed");
    assert.equal(await admit(false), undefined, "nothing held: the list is cleared");
  });
}

// The feature stand-down: a feature runner with no eligible plan skips its scheduled and
// main-moved runs, and a `run --once` round settles every skipped feature runner.
const ONE_REFUSED_PLAN = [
  "# Plans",
  "",
  "## Planned",
  "",
  "### Refused thing (planned 2026-01-01 by operator)",
  "",
  "**Refused 2026-01-02 by feature: no**",
  "",
  "Body.",
  "",
  "## Done",
  "",
].join("\n");

function ranFeature(config: TumwaterConfig, role = "feature"): RoleRunner {
  const r = fakeRunner(role, config);
  r.state.runs = 1;
  r.state.nextRunAt = T0;
  r.state.backoffSeconds = 30;
  return r;
}

for (const [label, plans] of [["a refused-only PLANS.md", ONE_REFUSED_PLAN], ["no PLANS.md", undefined]] as const) {
  test(`a single feature runner stands down with ${label}`, async () => {
    const root = tmpdir("tumwater-scheduling-standdown-");
    if (plans) fs.writeFileSync(path.join(root, "PLANS.md"), plans);
    const feature = ranFeature(defaultConfig());
    const reasons = await reasonsOf(schedulingCtx(root, [feature], new Map([["feature", undefined]])));
    assert.equal(reasons.has(feature), false);
    assert.equal(feature.state.skipReason, "no-free-entry");
    assert.equal(loadRunnerState(root, "feature").skipReason, "no-free-entry");
    assert.equal(feature.state.nextRunAt, T0);
    assert.equal(feature.state.backoffSeconds, 30);
  });
}

test("a once round settles an extra feature instance with no free entry", async () => {
  const root = tmpdir("tumwater-scheduling-once-extra-");
  fs.writeFileSync(path.join(root, "PLANS.md"), ONE_BLOCKED_PLAN);
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  const ctx = schedulingCtx(root, [feature, feature2], new Map([["feature", undefined], ["feature-2", undefined]]));
  ctx.once = new OnceRound([feature, feature2], true);
  await reasonsOf(ctx);
  assert.equal(ctx.once.reasons.get("feature-2"), "no free entry");
  assert.equal(ctx.once.isSettled(feature2), true);
});

test("a once round settles a primary feature runner with no eligible plan", async () => {
  const root = tmpdir("tumwater-scheduling-once-primary-");
  fs.writeFileSync(path.join(root, "PLANS.md"), ONE_REFUSED_PLAN);
  const feature = ranFeature(defaultConfig());
  const ctx = schedulingCtx(root, [feature], new Map([["feature", undefined]]));
  ctx.once = new OnceRound([feature], true);
  await reasonsOf(ctx);
  assert.equal(ctx.once.reasons.get("feature"), "no free entry");
});

test("a nothing-eligible feature runner is still admitted on demand, startup, revision, or an eligible plan", async () => {
  const admitted = async (setup: (r: RoleRunner, root: string) => void, plans = ONE_REFUSED_PLAN) => {
    const root = tmpdir("tumwater-scheduling-standdown-admit-");
    fs.writeFileSync(path.join(root, "PLANS.md"), plans);
    const r = ranFeature(defaultConfig());
    setup(r, root);
    const reasons = await reasonsOf(schedulingCtx(root, [r], new Map([["feature", undefined]])));
    return reasons.has(r);
  };
  assert.equal(await admitted(() => {}), false, "control: stands down");
  assert.equal(await admitted((r) => { r.state.wokenAt = T0 + 5; r.state.lastRunEndedAt = T0; }), true, "wake");
  assert.equal(await admitted((r) => { r.state.runs = 0; }), true, "startup");
  assert.equal(await admitted((_r, root) => { enqueueRolePrompt(root, "feature", "hi"); }), true, "queued prompt");
  assert.equal(await admitted((r) => { r.state.revision = { feedback: "fix" } as never; }), true, "revision");
  assert.equal(await admitted(() => {}, TWO_PLANS), true, "an eligible plan");
});

// The bugfix stand-down: open bugs that are all held leave nothing for the charter to do.
const bugsFile = (...entries: string[]) => ["# Bugs", "", "## Open", "", ...entries, "## Fixed", ""].join("\n");
const REFUSED_BUG = "### Held bug (found by x 2026-01-01)\n\n**Refused 2026-01-02 by bugfix: no**\n\nBody.\n";
const OPEN_BUG = "### Live bug (found by x 2026-01-01)\n\nBody.\n";

test("a bugfix runner whose open bugs are all held stands down", async () => {
  const root = tmpdir("tumwater-scheduling-bugfix-standdown-");
  fs.writeFileSync(path.join(root, "BUGS.md"), bugsFile(REFUSED_BUG));
  const bugfix = ranFeature(defaultConfig(), "bugfix");
  const ctx = schedulingCtx(root, [bugfix], new Map([["bugfix", undefined]]));
  ctx.openBugsNow = true;
  ctx.once = new OnceRound([bugfix], true);
  const reasons = await reasonsOf(ctx);
  assert.equal(reasons.has(bugfix), false);
  assert.equal(bugfix.state.skipReason, "no-free-entry");
  assert.equal(loadRunnerState(root, "bugfix").skipReason, "no-free-entry");
  assert.equal(bugfix.state.nextRunAt, T0);
  assert.equal(bugfix.state.backoffSeconds, 30);
  assert.equal(ctx.once.reasons.get("bugfix"), "no free entry");
});

test("a held-only bugfix runner is still admitted on demand, startup, revision, or an eligible bug", async () => {
  const admitted = async (setup: (r: RoleRunner, root: string) => void, bugs = bugsFile(REFUSED_BUG)) => {
    const root = tmpdir("tumwater-scheduling-bugfix-admit-");
    fs.writeFileSync(path.join(root, "BUGS.md"), bugs);
    const r = ranFeature(defaultConfig(), "bugfix");
    setup(r, root);
    const ctx = schedulingCtx(root, [r], new Map([["bugfix", undefined]]));
    ctx.openBugsNow = true;
    return (await reasonsOf(ctx)).has(r);
  };
  assert.equal(await admitted(() => {}), false, "control: stands down");
  assert.equal(await admitted((r) => { r.state.wokenAt = T0 + 5; r.state.lastRunEndedAt = T0; }), true, "wake");
  assert.equal(await admitted((r) => { r.state.runs = 0; }), true, "startup");
  assert.equal(await admitted((_r, root) => { enqueueRolePrompt(root, "bugfix", "hi"); }), true, "queued prompt");
  assert.equal(await admitted((r) => { r.state.revision = { feedback: "fix" } as never; }), true, "revision");
  assert.equal(await admitted(() => {}, bugsFile(REFUSED_BUG, OPEN_BUG)), true, "an eligible bug");
});

test("a due-now plan runner is admitted while PLANS.md has planning room, skipped once full", async () => {
  const root = tmpdir("tumwater-scheduling-plan-");
  const r = fakeRunner("plan", defaultConfig());
  // A non-empty lastMainHead with an empty poll mainHead keeps the main-moved wake from
  // confusing the case; workBacklogOpen short-circuits the workMergedSince git query (the
  // harness path uses a real cache), so the admission decision keys on planBacklogFull alone.
  r.state.runs = 1;
  r.state.lastRunEndedAt = T0;
  r.state.nextRunAt = T0;
  r.state.lastMainHead = "abc";

  const ctx = () => ({
    ...schedulingCtx(root, [r], new Map([["plan", undefined]])),
    workBacklogOpen: true,
  });

  const admitted = await reasonsOf(ctx());
  assert.ok(admitted.has(r), "plan is admitted while PLANS.md has planning room");

  // Mark the backlog full; the same due-now runner is now held on its 3600 s clock.
  const skipped = await reasonsOf({ ...ctx(), planBacklogFull: true });
  assert.ok(!skipped.has(r), "plan is skipped once PLANS.md holds its plan target");
});

test("a bugfix runner in search mode is not stood down", async () => {
  const root = tmpdir("tumwater-scheduling-bugfix-search-");
  const bugfix = ranFeature(defaultConfig(), "bugfix");
  await reasonsOf(schedulingCtx(root, [bugfix], new Map([["bugfix", undefined]])));
  assert.notEqual(bugfix.state.skipReason, "no-free-entry");
});

// `instances` limits runs writing code at once (plans/fast-merge.md "Lever 1", part 2/14): a
// role holds twice as many runner ids, and a runner whose change waits in the merge queue holds
// no place.
function fourPlansDoc(): string {
  const entry = (name: string) => `### ${name} (planned 2026-01-01 by operator)\n\nBody.`;
  const body = ["Alpha", "Beta", "Gamma", "Delta"].map(entry).join("\n\n");
  return `# Plans\n\n## Planned\n\n${body}\n\n## Done\n`;
}

function featureRunners(config: TumwaterConfig): RoleRunner[] {
  return ["feature", "feature-2", "feature-3", "feature-4"].map((id) => fakeRunner(id, config));
}

function claimFor(key: string): NonNullable<RoleRunner["state"]["claim"]> {
  return { file: "PLANS.md", key, title: key, at: Date.now(), source: "assigned" };
}

test("a work role's own self-requeued prompt waits its clock through the scheduling pass, not the poll", async () => {
  // The pass-level half of the relief_wait spin (BUGS.md, mirrors GitHub issue #2): the reporter's
  // `ci` started a run every ~2 s for ~2 h, each ending `skipped` with no model call, because its
  // re-queued prompt read as fresh demand. Real-time stamps, not the file's T0: the pass's
  // self-requeue discriminator reads queueFileName's 13-digit stamp against state.lastRunEndedAt.
  const root = tmpdir("tw-scheduling-self-requeue-");
  const realNow = Date.now();
  const ci = fakeRunner("ci", defaultConfig());
  ci.state.runs = 1;
  ci.state.lastRunEndedAt = realNow - 60_000; // the recovery run that just ended `skipped`
  ci.state.nextRunAt = realNow + HOUR; // the future next-run clock (a skipped run now schedules the idle backoff)
  const inbox = roleInboxDir(root, "ci");
  ensureParentDir(path.join(inbox, "f"));
  // The prompt that run declined, re-queued at its own end: stamped at or before lastRunEndedAt.
  writeTextAtomic(path.join(inbox, queueFileName(realNow - 61_000, 0, ".md")), "Main was reported red at commit abc");

  const pass = (now: number) =>
    pollRunnerReasons({ ...schedulingCtx(root, [ci], new Map([["ci", undefined]])), now });

  const held = await pass(realNow);
  assert.equal(held.reasons.has(ci), false, "the self-requeued inbox does not re-fire on the next poll");
  // Once its own clock turns, the same inbox is attempted again.
  const due = await pass(realNow + 2 * HOUR);
  assert.equal(due.reasons.get(ci), "inbox", "due on the min-run clock, still attributed to the inbox");
  // Real demand is never cooled: a prompt submitted after the run ends runs on the next poll.
  writeTextAtomic(path.join(inbox, queueFileName(realNow - 60_000 + 1_000, 1, ".md")), "a fresh operator request");
  const fresh = await pass(realNow);
  assert.equal(fresh.reasons.get(ci), "inbox", "a prompt stamped after the run end starts immediately");
});

test("a role with a queued change is admitted on the next poll: the queue is not a scheduling gate", async () => {
  const root = await initializedRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), TWO_PLANS);
  const feature = fakeRunner("feature", defaultConfig());
  enqueueMerge(root, { role: "feature", sha: mainSha(root), run: 1, summary: "waits", enqueuedAt: Date.now() });
  const reasons = await reasonsOf(
    schedulingCtx(root, [feature], new Map([["feature", undefined]])),
  );
  assert.equal(reasons.has(feature), true, "a queued change no longer parks the author");
});

test("running runners count against instances, and admissions in one poll count too", async () => {
  const root = await initializedRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), fourPlansDoc());
  const config = twoFeatureInstances();
  const [feature, feature2, feature3, feature4] = featureRunners(config) as [RoleRunner, RoleRunner, RoleRunner, RoleRunner];
  feature.state.running = true;
  feature.state.claim = claimFor("alpha");
  const providers = new Map(["feature", "feature-2", "feature-3", "feature-4"].map((id) => [id, undefined]));
  const reasons = await reasonsOf(schedulingCtx(root, [feature, feature2, feature3, feature4], providers));
  assert.equal(reasons.has(feature2), true, "the lowest-index free runner takes the open place");
  assert.equal(reasons.has(feature3), false);
  assert.equal(reasons.has(feature4), false);
  // The concurrent-instances cap declines the surplus due runners with a skipReason, so the
  // phase cell names the cap instead of claiming they start on the next poll.
  assert.equal(feature3.state.skipReason, "instances-full");
  assert.equal(loadRunnerState(root, "feature-3").skipReason, "instances-full");
  assert.equal(feature4.state.skipReason, "instances-full");
});

test("a runner with a revision is admitted before a free runner when one place is open", async () => {
  const root = await initializedRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), fourPlansDoc());
  const config = twoFeatureInstances();
  const [feature, feature2, feature3, feature4] = featureRunners(config) as [RoleRunner, RoleRunner, RoleRunner, RoleRunner];
  feature.state.running = true;
  feature.state.claim = claimFor("alpha");
  feature3.state.claim = claimFor("beta");
  feature3.state.revision = { reason: "review asked for changes" } as unknown as NonNullable<RoleRunner["state"]["revision"]>;
  const providers = new Map(["feature", "feature-2", "feature-3", "feature-4"].map((id) => [id, undefined]));
  const reasons = await reasonsOf(schedulingCtx(root, [feature, feature2, feature3, feature4], providers));
  assert.equal(reasons.has(feature3), true, "the returned change runs on its own runner");
  assert.equal(reasons.has(feature2), false, "the free runner waits for another place");
});

test("a claimed-but-never-admitted runner is admitted before free siblings when one place is open", async () => {
  const root = await initializedRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), fourPlansDoc());
  const config = twoFeatureInstances();
  const [feature, feature2, feature3, feature4] = featureRunners(config) as [RoleRunner, RoleRunner, RoleRunner, RoleRunner];
  feature.state.running = true;
  feature.state.claim = claimFor("alpha");
  feature4.state.claim = claimFor("beta");
  const providers = new Map(["feature", "feature-2", "feature-3", "feature-4"].map((id) => [id, undefined]));
  const reasons = await reasonsOf(schedulingCtx(root, [feature, feature2, feature3, feature4], providers));
  // The claimed higher-index sibling wins the open place a lower-index free runner would
  // otherwise take, so its held entry does not wait on the stale sweep.
  assert.equal(reasons.has(feature4), true, "the claimed runner takes the open place");
  assert.equal(feature4.state.claim?.key, "beta", "its claim is kept");
  assert.equal(reasons.has(feature2), false, "a free runner does not outrun the claim");
  assert.equal(feature2.state.skipReason, "instances-full");
  assert.equal(feature3.state.skipReason, "instances-full");
  assert.equal(feature2.state.claim, undefined, "no sibling gained a claim");
  assert.equal(feature3.state.claim, undefined, "no sibling gained a claim");
  const assigned = eventsOfType(root, "claim").filter((e) => e.action === "assigned");
  assert.equal(assigned.length, 0, "no new claim assigned event is logged");
});

test("the runner whose claim is higher in PLANS.md is admitted even at a higher index", async () => {
  const root = await initializedRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), fourPlansDoc());
  const config = twoFeatureInstances();
  const [feature, feature2, feature3, feature4] = featureRunners(config) as [RoleRunner, RoleRunner, RoleRunner, RoleRunner];
  feature.state.running = true;
  feature.state.claim = claimFor("delta");
  feature4.state.claim = claimFor("alpha");
  feature3.state.claim = claimFor("gamma");
  const providers = new Map(["feature", "feature-2", "feature-3", "feature-4"].map((id) => [id, undefined]));
  const reasons = await reasonsOf(schedulingCtx(root, [feature, feature2, feature3, feature4], providers));
  // Alpha (index 0) is earlier in PLANS.md than Gamma (index 2), so feature-4 is admitted
  // ahead of feature-3 despite its higher runner index.
  assert.equal(reasons.has(feature4), true, "the higher-in-file claim is admitted");
  assert.equal(reasons.has(feature3), false, "the lower-in-file claim waits for another place");
  assert.equal(reasons.has(feature2), false, "the free runner waits too");
  assert.equal(feature3.state.skipReason, "instances-full");
  assert.equal(feature2.state.skipReason, "instances-full");
});

test("a skip reason that cannot be saved warns and leaves the poll running", async () => {
  const root = tmpdir("tumwater-scheduling-skip-save-fails-");
  fs.writeFileSync(path.join(root, "PLANS.md"), TWO_PLANS);
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  feature.state.revision = { sha: "deadbeef", round: 1, at: T0 };
  const roleProviders = new Map([["feature", undefined], ["feature-2", undefined]]);
  const undo = failRenameSyncOn(statePath(root, "feature-2"), "state write refused");
  try {
    await reasonsOf(schedulingCtx(root, [feature, feature2], roleProviders));
  } finally {
    undo();
  }
  assert.equal(feature2.state.skipReason, "claim-hold");
  const warnings = eventsOfType(root, "warning").filter((e) => e.source === "feature-2");
  assert.equal(warnings.length, 1);
  assert.match(JSON.stringify(warnings[0]), /state write refused/);
});

test("a claim release that cannot be saved warns and leaves the poll running", async () => {
  const root = tmpdir("tumwater-scheduling-release-save-fails-");
  fs.writeFileSync(path.join(root, "PLANS.md"), TWO_PLANS);
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  const roleProviders = new Map([["feature", undefined], ["feature-2", undefined]]);
  await reasonsOf(schedulingCtx(root, [feature, feature2], roleProviders));
  assert.equal(feature2.state.claim?.key, "beta");
  config.roles.feature = { enabled: true, instances: 1 };
  const undo = failRenameSyncOn(statePath(root, "feature-2"), "state write refused");
  try {
    await reasonsOf(schedulingCtx(root, [feature, feature2], roleProviders));
  } finally {
    undo();
  }
  assert.equal(feature2.state.claim, undefined);
  assert.match(JSON.stringify(eventsOfType(root, "warning")), /state write refused/);
});

/** fourPlansDoc with `name`'s entry deleted from `## Planned` — the operator's withdrawal
 * (ab7f54cf8, 2026-11-01), not a merge: the entry does not move to `## Done`, it is gone. */
function withdrawnPlan(name: string): string {
  return fourPlansDoc().replace(`### ${name} (planned 2026-01-01 by operator)\n\nBody.\n\n`, "");
}

function plannedClaim(name: string): NonNullable<RoleRunner["state"]["claim"]> {
  return { file: "PLANS.md", key: name.toLowerCase(), title: `${name} (planned 2026-01-01 by operator)`, at: T0, source: "assigned" };
}

test("a claimed entry the operator deletes while its run waits to resume drops the resume and takes the next entry", async () => {
  // The 2026-11-01 incident: feature-2 claimed "Subtract, part 3b/7", a restart aborted the run,
  // the operator deleted the entry, and the next poll released the claim as `left` while the
  // resume went ahead. Four resumes later the withdrawn change merged (8ed0d3eec).
  const root = await initializedRepo();
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  feature.state.claim = plannedClaim("Alpha");
  feature2.state.claim = plannedClaim("Beta");
  feature2.state.resumePending = true;
  fs.writeFileSync(path.join(root, "PLANS.md"), withdrawnPlan("Beta"));

  const reasons = await reasonsOf(
    schedulingCtx(root, [feature, feature2], new Map([["feature", undefined], ["feature-2", undefined]])),
  );

  assert.equal(feature2.state.resumePending, false, "the withdrawn run does not resume");
  assert.equal(loadRunnerState(root, "feature-2").resumePending, false, "the drop reached the state file");
  // Self-healing: the same poll hands the runner the next free entry (Alpha is feature's).
  assert.equal(feature2.state.claim?.key, "gamma");
  assert.equal(reasons.has(feature2), true, "the runner starts on its next entry at once");
  const released = eventsOfType(root, "claim").filter((e) => e.source === "feature-2" && e.action === "released");
  assert.deepEqual(released.map((e) => e.reason), ["withdrawn"]);
  const warnings = eventsOfType(root, "warning").filter((e) => e.source === "feature-2").map((e) => String(e.message));
  assert.deepEqual(warnings, [
    'dropped the interrupted run on "Beta": PLANS.md on main no longer lists it under ## Planned, so it will not resume or merge; the role takes its next entry',
  ]);
  assert.equal(feature.state.claim?.key, "alpha", "a sibling's listed claim is untouched");
});

test("a claimed entry the operator deletes while its rejected change waits for revision drops the revision and its ref", async () => {
  const root = await initializedRepo();
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  feature.state.claim = plannedClaim("Alpha");
  feature2.state.claim = plannedClaim("Beta");
  const rejected = commitWithClaim(root, "beta", "Beta (planned 2026-01-01 by operator)");
  feature2.state.revision = { sha: rejected, round: 1, at: T0 };
  await setRef(root, rejectedRefName("feature-2"), rejected);
  fs.writeFileSync(path.join(root, "PLANS.md"), withdrawnPlan("Beta"));

  await reasonsOf(
    schedulingCtx(root, [feature, feature2], new Map([["feature", undefined], ["feature-2", undefined]])),
  );

  assert.equal(feature2.state.revision, undefined, "the withdrawn change is not revised");
  assert.equal(await refSha(root, rejectedRefName("feature-2")), null, "its rejected diff is gone");
  assert.equal(feature2.state.claim?.key, "gamma");
  const warnings = eventsOfType(root, "warning").filter((e) => e.source === "feature-2").map((e) => String(e.message));
  assert.match(warnings.join("\n"), /^dropped the rejected change's revision on "Beta": /);
});

test("a withdrawn claim leaves a sibling's pending revision alone when its rejected commit names another entry", async () => {
  // 2026-12-27: feature-2 held Beta's claim while a sibling's rejected change (Gamma's) waited to
  // be revised. Beta's withdrawal dropped that revision, because the release never checked whose
  // change the revision was. The rejected commit's own Claim trailer decides it.
  const root = await initializedRepo();
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  feature.state.claim = plannedClaim("Alpha");
  feature2.state.claim = plannedClaim("Beta");
  const rejected = commitWithClaim(root, "gamma", "Gamma (planned 2026-01-01 by operator)");
  feature2.state.revision = { sha: rejected, round: 1, at: T0 };
  await setRef(root, rejectedRefName("feature-2"), rejected);
  fs.writeFileSync(path.join(root, "PLANS.md"), withdrawnPlan("Beta"));

  await reasonsOf(
    schedulingCtx(root, [feature, feature2], new Map([["feature", undefined], ["feature-2", undefined]])),
  );

  assert.deepEqual(feature2.state.revision, { sha: rejected, round: 1, at: T0 }, "the sibling's revision stays");
  assert.equal(await refSha(root, rejectedRefName("feature-2")), rejected, "its rejected ref stays");
  const released = eventsOfType(root, "claim").filter((e) => e.source === "feature-2" && e.action === "released");
  assert.deepEqual(released.map((e) => e.reason), ["left"]);
  assert.deepEqual(eventsOfType(root, "warning").filter((e) => e.source === "feature-2"), []);
});

/** A dangling commit on main's tree whose message carries `key`'s `Claim:` trailer, the way a
 * run's staged change does — returns its sha. */
function commitWithClaim(root: string, key: string, title: string): string {
  const claim = JSON.stringify({ file: "PLANS.md", key, title });
  return sh(root, "git", "commit-tree", "main^{tree}", "-m", `Rejected change\n\nClaim: ${claim}`);
}

test("a run in flight keeps its claim on a deleted entry, and a restart that cuts it short does not resume it", async () => {
  const root = await initializedRepo();
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  feature.state.claim = plannedClaim("Alpha");
  feature2.state.claim = plannedClaim("Beta");
  feature2.state.running = true;
  fs.writeFileSync(path.join(root, "PLANS.md"), withdrawnPlan("Beta"));
  const roles = () => new Map([["feature", undefined], ["feature-2", undefined]]);

  await reasonsOf(schedulingCtx(root, [feature, feature2], roles()));
  // Kept, not released: the run that settles it is still known to be Beta's — its queue entry
  // records the claim for the merge, or (below) its interrupted resume is dropped.
  assert.equal(feature2.state.claim?.key, "beta");
  assert.equal(eventsOfType(root, "claim").filter((e) => e.source === "feature-2").length, 0);

  // A restart aborts the run: it would resume on the next poll.
  feature2.state.running = false;
  feature2.state.resumePending = true;
  await reasonsOf(schedulingCtx(root, [feature, feature2], roles()));
  assert.equal(feature2.state.resumePending, false);
  assert.equal(feature2.state.claim?.key, "gamma");
});

test("a deleted claimed entry leaves an interrupted user request's resume alone", async () => {
  // A run executing `tumwater prompt --role feature-2 …` keeps the claim for a later run and
  // works the request; its resume owns the re-queued request, not the claimed entry.
  const root = await initializedRepo();
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  feature.state.claim = plannedClaim("Alpha");
  feature2.state.claim = plannedClaim("Beta");
  feature2.state.resumePending = true;
  feature2.state.resumePromptFile = path.join(root, "queued-request.md");
  fs.writeFileSync(path.join(root, "PLANS.md"), withdrawnPlan("Beta"));

  await reasonsOf(
    schedulingCtx(root, [feature, feature2], new Map([["feature", undefined], ["feature-2", undefined]])),
  );

  assert.equal(feature2.state.resumePending, true, "the request's resume goes ahead");
  const released = eventsOfType(root, "claim").filter((e) => e.source === "feature-2" && e.action === "released");
  assert.deepEqual(released.map((e) => e.reason), ["left"]);
  assert.deepEqual(eventsOfType(root, "warning").filter((e) => e.source === "feature-2"), []);
});

/** Commit `md` as main's PLANS.md in the primary checkout, staging only that file. */
function commitPlans(root: string, md: string, message: string): void {
  fs.writeFileSync(path.join(root, "PLANS.md"), md);
  sh(root, "git", "add", "PLANS.md");
  sh(root, "git", "commit", "-m", message);
}

/** The withdrawn-leftover shape up to the poll: feature-2 holds Beta's claim and an interrupted
 * run's resume (a restart cut it short), feature holds Alpha, and the operator then deletes Beta
 * from main. `leave` plants the interrupted run's unmerged work. Returns the real feature-2
 * runner, after the poll that drops its resume. */
async function withdrawnLeftover(root: string, leave: () => Promise<void>) {
  commitPlans(root, fourPlansDoc(), "plans");
  const config = twoFeatureInstances();
  const feature = fakeRunner("feature", config);
  feature.state.claim = plannedClaim("Alpha");
  const feature2 = makeRoleRunner(root, "feature-2", config);
  feature2.state.claim = plannedClaim("Beta");
  feature2.state.resumePending = true;
  await leave();
  commitPlans(root, withdrawnPlan("Beta"), "withdraw beta");
  await reasonsOf(
    schedulingCtx(root, [feature, feature2], new Map([["feature", undefined], ["feature-2", undefined]])),
  );
  assert.equal(feature2.state.resumePending, false, "the poll dropped the withdrawn resume");
  return feature2;
}

/** The role's next run on its next entry: fake pi finds nothing to do on Gamma. */
const NOTHING_TO_DO_PI = [APPROVE_PI, `printf '%s\n' '${assistantLine("TUMWATER_NOTHING_TO_DO")}'`].join("\n");

test("a withdrawn run's own commit on the role branch is set aside, not recovered into the merge queue", async () => {
  // The agent committed on tumwater/feature-2 without touching PLANS.md, so neither a recorded
  // claim nor a moved-out entry ties the commit to Beta: leftover recovery would adopt the branch
  // tip and queue it as recovered work, and the merge would take it.
  const root = await initializedRepo();
  let agentCommit = "";
  const feature2 = await withdrawnLeftover(root, async () => {
    const wt = await ensureWorktree(root, "feature-2", "main");
    fs.writeFileSync(path.join(wt, "beta.ts"), "export const beta = true;\n");
    sh(wt, "git", "add", "-A");
    sh(wt, "git", "commit", "-m", "half of beta");
    agentCommit = headSha(wt);
  });

  await withPi(NOTHING_TO_DO_PI, async () => {
    const outcome = await feature2.run();
    assert.equal(outcome.result, "no_change", "the run worked its next entry instead of recovering Beta's commit");
  });

  assert.equal(queueDepth(root), 0, "nothing of Beta's reached the merge queue");
  assert.equal(await refSha(root, mergeRefName("feature-2")), null);
  assert.equal(sh(root, "git", "rev-list", "--count", "main..tumwater/feature-2"), "0", "the branch is back at main");
  assert.equal(await refSha(root, withdrawnRefName("feature-2", agentCommit)), agentCommit, "the commit is kept for the operator");
  assert.equal(feature2.state.withdrawn, undefined);
  const warnings = eventsOfType(root, "warning").filter((e) => e.source === "feature-2").map((e) => String(e.message));
  assert.ok(
    warnings.includes(
      `set aside the unmerged work on the withdrawn "Beta" as ${withdrawnRefName("feature-2", agentCommit)}: PLANS.md on main no longer lists it, so leftover recovery will not merge it; the role takes its next entry`,
    ),
    warnings.join("\n"),
  );
});

test("a withdrawn run's merge pin that no queue entry holds is set aside, not re-queued", async () => {
  // A crash between the run's pin and its enqueue leaves the pin alone on disk: recovery would
  // queue it with no recorded claim, and its diff never touched PLANS.md.
  const root = await initializedRepo();
  let pin = "";
  const feature2 = await withdrawnLeftover(root, async () => {
    pin = pinOffMain(root, (d) => fs.writeFileSync(path.join(d, "beta.ts"), "export const beta = true;\n"), "beta, pinned");
    await setRef(root, mergeRefName("feature-2"), pin);
  });

  await withPi(NOTHING_TO_DO_PI, async () => {
    assert.equal((await feature2.run()).result, "no_change");
  });

  assert.equal(queueDepth(root), 0);
  assert.equal(await refSha(root, mergeRefName("feature-2")), null, "the pin is gone");
  assert.equal(await refSha(root, withdrawnRefName("feature-2", pin)), pin, "its commit is kept for the operator");
  assert.equal(sh(root, "git", "log", "--format=%s", "-1", "main"), "withdraw beta", "main never moved past the withdrawal");
});

test("a withdrawn run's salvaged edits are kept for the operator, not restored into the next run", async () => {
  // An interrupted run whose slot was released unsettled left its uncommitted edits as a patch
  // for its role's next run, which would restore them and hand off over the withdrawn work.
  const root = await initializedRepo();
  const patchName = "2026-11-02-120000-_slot-1-feature-2.patch";
  const feature2 = await withdrawnLeftover(root, async () => {
    fs.writeFileSync(path.join(root, "beta.ts"), "export const beta = true;\n");
    sh(root, "git", "add", "beta.ts");
    const patch = sh(root, "git", "diff", "--cached");
    sh(root, "git", "reset", "-q", "beta.ts");
    fs.rmSync(path.join(root, "beta.ts"));
    fs.mkdirSync(salvagePendingDir(root, "feature-2"), { recursive: true });
    fs.writeFileSync(path.join(salvagePendingDir(root, "feature-2"), patchName), `${patch}\n`);
  });

  await withPi(NOTHING_TO_DO_PI, async () => {
    assert.equal((await feature2.run()).result, "no_change");
  });

  assert.deepEqual(fs.readdirSync(salvagePendingDir(root, "feature-2")), [], "nothing is left waiting");
  assert.ok(fs.existsSync(path.join(salvageDir(root), patchName)), "the patch is kept for the operator");
  assert.deepEqual(
    eventsOfType(root, "resume").filter((e) => e.source === "feature-2"),
    [],
    "no run handed off over the withdrawn edits",
  );
});

// The owed-review pick of the scheduling pass (plans/review-as-run.md part 2d): the pass's
// second output — the reviews map its `review` reasons claim — and the cross-poll claim on the
// runner state. The launch pass's half of the start (the review run itself, the VERIFY_TIER
// permit, the turn-away paths) is covered by test/orchestrator-launch.test.ts and
// test/post-merge-review-permit.test.ts.

test("a runner that owns an owed review gets the review reason and a persisted claim, ahead of its min-run gap", async () => {
  const root = tmpdir("tumwater-scheduling-review-own-");
  const feature = fakeRunner("feature", defaultConfig());
  // The authoring clock would hold it: its run just ended and its next run is far off — the
  // owed review starts ahead of new work regardless, the priority the drain's owed selection had.
  feature.state.lastRunEndedAt = T0 + 10_000;
  feature.state.nextRunAt = T0 + HOUR;
  addPostReview(root, { commit: "abc1234", role: "feature", summary: "add x" });
  const ctx = schedulingCtx(root, [feature], new Map([["feature", undefined]]));
  const { reasons, reviews } = await pollRunnerReasons(ctx);
  assert.equal(reasons.get(feature), "review", "the owed review starts where the held authoring clock would not");
  assert.equal(reviews.get(feature)?.commit, "abc1234", "the reviews map carries the claimed entry to the launch pass");
  assert.deepEqual(feature.state.reviewClaim, { commit: "abc1234", role: "feature", at: ctx.now });
  assert.equal(loadRunnerState(root, "feature").reviewClaim?.commit, "abc1234", "the claim reached the state file");
});

test("two owed entries by two roles start as reviews at once, one entry per owner per poll", async () => {
  const root = tmpdir("tumwater-scheduling-review-two-");
  const config = defaultConfig();
  const feature = fakeRunner("feature", config);
  const plan = fakeRunner("plan", config);
  addPostReview(root, { commit: "aaaa111", role: "feature", summary: "s" });
  addPostReview(root, { commit: "bbbb222", role: "plan", summary: "s" });
  addPostReview(root, { commit: "cccc333", role: "feature", summary: "s" });
  const ctx = schedulingCtx(root, [feature, plan], new Map([["feature", undefined], ["plan", undefined]]));
  const { reasons, reviews } = await pollRunnerReasons(ctx);
  assert.equal(reasons.get(feature), "review");
  assert.equal(reasons.get(plan), "review", "each review starts on its own author's runner, concurrently");
  assert.equal(reviews.get(feature)?.commit, "aaaa111", "the owner's oldest owed entry");
  assert.equal(reviews.get(plan)?.commit, "bbbb222");
  assert.equal(reviews.size, 2, "one entry per owner per poll: the second feature entry waits for the next poll");
});

test("an entry whose author runner is absent is owned by an enabled instance of its base role, else by any enabled worker", async () => {
  // The sibling: the author role is enabled but its runner is not in this poll's list, so the
  // base role's enabled instance owns the entry.
  const root = tmpdir("tumwater-scheduling-review-fallback-");
  const feature2 = fakeRunner("feature-2", twoFeatureInstances());
  addPostReview(root, { commit: "aaaa111", role: "feature", summary: "s" });
  const sibling = await pollRunnerReasons(schedulingCtx(root, [feature2], new Map([["feature-2", undefined]])));
  assert.equal(sibling.reasons.get(feature2), "review", "the base role's enabled instance owns the entry");
  assert.equal(sibling.reviews.get(feature2)?.commit, "aaaa111");
  // The last resort: the author role disabled entirely, no enabled sibling — any enabled
  // non-director role runs the review (a review never waits for the operator to re-enable it).
  const root2 = tmpdir("tumwater-scheduling-review-fallback2-");
  const disabled = defaultConfig();
  disabled.roles.feature = { ...disabled.roles.feature, enabled: false };
  const featureOff = fakeRunner("feature", disabled);
  const plan = fakeRunner("plan", disabled);
  addPostReview(root2, { commit: "aaaa111", role: "feature", summary: "s" });
  const lastResort = await pollRunnerReasons(
    schedulingCtx(root2, [featureOff, plan], new Map([["feature", undefined], ["plan", undefined]])),
  );
  assert.equal(lastResort.reviews.get(plan)?.commit, "aaaa111", "the last-resort worker owns the entry");
  assert.equal(lastResort.reviews.has(featureOff), false, "the disabled author never owns it");
});

test("while reviews are held the owning runner authors instead, and its idle claim releases", async () => {
  const root = tmpdir("tumwater-scheduling-review-held-");
  const feature = fakeRunner("feature", defaultConfig());
  addPostReview(root, { commit: "aaaa111", role: "feature", summary: "s" });
  feature.state.reviewClaim = { commit: "aaaa111", role: "feature", at: T0 };
  const ctx = schedulingCtx(root, [feature], new Map([["feature", undefined]]));
  ctx.reviewsHeld = true;
  const { reasons, reviews } = await pollRunnerReasons(ctx);
  assert.equal(reviews.size, 0, "the owed map stays empty while reviews are held");
  assert.equal(reasons.get(feature), "startup", "the runner authors instead of reviewing — an ordinary authoring start");
  assert.equal(feature.state.reviewClaim, undefined, "the idle runner's claim released while held");
  assert.equal(loadRunnerState(root, "feature").reviewClaim, undefined, "the release reached the state file");
  // The hold lifts part 2d's other half: the owed review the held poll released starts at the
  // next poll, and its claim renews on the runner that owns it.
  ctx.reviewsHeld = false;
  const lifted = await pollRunnerReasons(ctx);
  assert.equal(lifted.reasons.get(feature), "review", "the review starts once the hold lifts");
  assert.equal(lifted.reviews.get(feature)?.commit, "aaaa111", "the lifted poll claims the owed entry");
  assert.deepEqual(
    feature.state.reviewClaim,
    { commit: "aaaa111", role: "feature", at: ctx.now },
    "the claim renews at the lifted poll",
  );
});

test("a transient-failed review is not re-run while the reviewer hold is on and runs again once it lifts, uncounted", async () => {
  // plans/review-as-run.md part 5 (INV-BT5/BT6): the per-entry backoff clock is retired and the
  // reviewer's team hold is the review's one brake. The transient settle keeps the entry queued
  // and uncounted with its detail on `lastFailure`; while the hold stands the pass offers no
  // review run at all, and the first poll after the lift offers the entry again — `failures`
  // unchanged across the wall.
  const root = tmpdir("tumwater-scheduling-review-transient-");
  const feature = fakeRunner("feature", defaultConfig());
  addPostReview(root, { commit: "aaaa111", role: "feature", summary: "s" });
  const entry = readPostReviews(root)[0]!;
  await settlePostReviewOutcome(
    root,
    entry,
    { kind: "failed", detail: "the reviewer's provider returned 429", infrastructure: true },
    { fileDropped: async () => {} },
    false,
  );
  const settled = readPostReviews(root)[0]!;
  assert.equal(settled.failures ?? 0, 0, "the transient settle never counted the run");
  assert.equal(settled.lastFailure, "the reviewer's provider returned 429", "the detail rides the record");
  // The hold stands: the owed map stays empty — the transient-failed entry is not re-run.
  const ctx = schedulingCtx(root, [feature], new Map([["feature", undefined]]));
  ctx.reviewsHeld = true;
  const held = await pollRunnerReasons(ctx);
  assert.equal(held.reviews.size, 0, "the held pass offers no review run");
  // The hold lifts: the same entry is offered again, still uncounted.
  ctx.reviewsHeld = false;
  const lifted = await pollRunnerReasons(ctx);
  assert.equal(lifted.reasons.get(feature), "review", "the review starts once the hold lifts");
  assert.equal(lifted.reviews.get(feature)?.commit, "aaaa111", "the lifted poll claims the transient-failed entry");
  assert.equal(readPostReviews(root)[0]?.failures ?? 0, 0, "failures stayed unchanged across the wall");
});

test("a user-paused role still runs its owed review while its authoring stays paused", async () => {
  const root = tmpdir("tumwater-scheduling-review-paused-");
  const feature = fakeRunner("feature", defaultConfig());
  addPostReview(root, { commit: "aaaa111", role: "feature", summary: "s" });
  const roles = new Map([["feature", undefined]]);
  // The operator's per-role pause (`tumwater pause --role feature`) holds the authoring run —
  // but a review finishes committed work, so the owed review starts under it, skip.ts's owed
  // arm ahead of every pause gate.
  const ctx = schedulingCtx(root, [feature], roles);
  ctx.pausedRoles = new Set(["feature"]);
  const paused = await pollRunnerReasons(ctx);
  assert.equal(paused.reasons.get(feature), "review", "the paused role's owed review still starts");
  assert.equal(paused.reviews.get(feature)?.commit, "aaaa111");
  assert.deepEqual(feature.state.reviewClaim, { commit: "aaaa111", role: "feature", at: ctx.now });
  assert.equal(loadRunnerState(root, "feature").reviewClaim?.commit, "aaaa111", "the claim reached the state file");
  // The pause keeps holding everything else: once the entry settles, the same paused runner
  // gets no authoring run — the review is the only thing the pause does not hold.
  settlePostReview(root, "aaaa111", null);
  const ctx2 = schedulingCtx(root, [feature], roles);
  ctx2.pausedRoles = new Set(["feature"]);
  const after = await pollRunnerReasons(ctx2);
  assert.equal(after.reasons.get(feature), undefined, "the authoring run stays paused");
  assert.equal(feature.state.reviewClaim, undefined, "the settled entry's claim released");
});

test("a claimed entry is not taken by a second runner while the claim lives, and a settled entry releases it", async () => {
  const root = tmpdir("tumwater-scheduling-review-claim-");
  const config = defaultConfig();
  const feature = fakeRunner("feature", config);
  const feature2 = fakeRunner("feature-2", config);
  addPostReview(root, { commit: "aaaa111", role: "feature", summary: "s" });
  const roles = () => new Map([["feature", undefined], ["feature-2", undefined]]);
  // Poll 1: the owner claims the entry, ahead of its sibling.
  const first = await pollRunnerReasons(schedulingCtx(root, [feature, feature2], roles()));
  assert.equal(first.reasons.get(feature), "review");
  assert.equal(first.reviews.get(feature)?.commit, "aaaa111");
  assert.equal(loadRunnerState(root, "feature").reviewClaim?.commit, "aaaa111", "the claim reached the state file");
  // The review's runner is now busy (the launch pass reserved it): the claim stays, and the
  // sibling — never the owner — is not offered the entry.
  feature.state.running = true;
  const second = await pollRunnerReasons(schedulingCtx(root, [feature, feature2], roles()));
  assert.notEqual(second.reasons.get(feature), "review", "the busy owner starts no second review");
  assert.notEqual(second.reasons.get(feature2), "review", "the sibling never takes the owner's claimed entry");
  assert.equal(second.reviews.size, 0);
  assert.equal(loadRunnerState(root, "feature").reviewClaim?.commit, "aaaa111", "the busy runner's claim survives the poll");
  // The entry settles meanwhile (`tumwater review --accept`): the next poll releases the claim
  // for the next owner instead of stranding it.
  feature.state.running = false;
  settlePostReview(root, "aaaa111", null);
  const third = await pollRunnerReasons(schedulingCtx(root, [feature, feature2], roles()));
  assert.equal(third.reviews.size, 0, "the settled entry is owed to nobody");
  assert.equal(feature.state.reviewClaim, undefined, "the claim released");
  assert.equal(loadRunnerState(root, "feature").reviewClaim, undefined, "the release reached the state file");
});
