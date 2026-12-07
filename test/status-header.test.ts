/** The status header's badge tests: the header line renderStatus (src/ui/status-render.ts)
 * assembles from buildBadge, the questions and inbox counts, the timed-pause countdown, the
 * budget badge, the merge queue badge, and the merge-scope main check. The table-body suites
 * live beside this in status-render.test.ts and status-model.test.ts, the badges' own unit
 * tests in badges.test.ts; the fixtures both assemble snapshots from are in
 * status-fixtures.ts. */
import test from "node:test";
import assert from "node:assert/strict";
import { renderStatus } from "../src/ui/status-render.js";
import { buildBadge } from "../src/ui/badges.js";
import type { StatusSnapshot } from "../src/status/status-types.js";
import { tmpdir, writeBacklogFile, makeRepo, worktreeAt } from "./fixtures/repo-fixtures.js";
import { DEFAULT_BUDGET, headerOf, snapshotWith } from "./fixtures/status-fixtures.js";
import { snapshotForStatus } from "../src/status/status-data.js";
import { teamLeasePath } from "../src/paths.js";
import { writeJsonFile } from "../src/files/json-files.js";

// The questions badge (plans/questions-outbox.md) rides the header line like the inbox one:
// visible only while something needs an answer, so a quiet project's header stays uncluttered.

test("the status header carries a questions badge only while questions await", () => {
  const zero = headerOf(renderStatus(tmpdir(), snapshotWith([{ role: "clean" }])));
  assert.doesNotMatch(zero, /questions/);

  const snap = snapshotWith([{ role: "clean" }]);
  snap.questions = 2;
  const header = headerOf(renderStatus(tmpdir(), snap));
  // The standing budget badge follows the questions one in the header.
  assert.match(header, /· questions: 2 · budget: \$0\.00\/\$50 today$/);
});

// The inbox badge is the questions badge's sibling: queued director prompts show as `· inbox:
// N` so an operator sees waiting work at a glance, and a drained inbox leaves no trace —
// `status --json` carries the same count, but only the header renders it for a human.

test("the status header carries an inbox badge only while prompts are queued", () => {
  const zero = headerOf(renderStatus(tmpdir(), snapshotWith([{ role: "clean" }])));
  assert.doesNotMatch(zero, /inbox/);

  const snap = snapshotWith([{ role: "clean" }]);
  snap.inbox = 3;
  const header = headerOf(renderStatus(tmpdir(), snap));
  // The standing budget badge follows the inbox one in the header, like the questions badge's.
  assert.match(header, /· inbox: 3 · budget: \$0\.00\/\$50 today$/);
});

// The timed-pause countdown rides the header last: only a
// FUTURE team-marker deadline makes it appear — a role-only pause, an indefinite pause, and
// an expired marker all keep the header byte-identical, because the badge must never claim
// a countdown that is over (the read side already treats an expired marker as unpaused).
test("the status header shows the timed-pause countdown only while the team deadline stands", () => {
  const quiet = headerOf(renderStatus(tmpdir(), snapshotWith([{ role: "clean" }])));
  assert.doesNotMatch(quiet, /auto-resumes/);

  const snap = snapshotWith([{ role: "clean" }], DEFAULT_BUDGET, true);
  snap.pausedUntil = Date.now() + 3 * 3_600_000;
  const header = headerOf(renderStatus(tmpdir(), snap));
  // The budget badge precedes it, like the questions and inbox badges' ordering.
  assert.match(header, /· budget: \$0\.00\/\$50 today · paused — auto-resumes in 3h$/);

  snap.pausedUntil = Date.now() - 1_000; // expired: the read side already treats it as unpaused
  assert.doesNotMatch(headerOf(renderStatus(tmpdir(), snap)), /auto-resumes/);
});

// The operator pause's why (`pause --reason <text>`) rides the header after the countdown —
// and a reason makes the untimed pause visible up here (`· paused — "why"`), while a
// reasonless pause keeps today's byte-identical header.
test("the status header states the operator pause's reason, timed or not", () => {
  const anonymous = snapshotWith([{ role: "clean" }], DEFAULT_BUDGET, true);
  anonymous.pausedUntil = Date.now() + 3 * 3_600_000;
  const bare = headerOf(renderStatus(tmpdir(), anonymous));
  assert.match(bare, /· paused — auto-resumes in 3h$/);

  const timed = snapshotWith([{ role: "clean" }], DEFAULT_BUDGET, true);
  timed.pausedUntil = Date.now() + 3 * 3_600_000;
  timed.pauseReason = "deploying to prod";
  assert.match(headerOf(renderStatus(tmpdir(), timed)), /· paused — auto-resumes in 3h — "deploying to prod"$/);

  const untimed = snapshotWith([{ role: "clean" }], DEFAULT_BUDGET, true);
  untimed.pauseReason = "deploying to prod";
  assert.match(headerOf(renderStatus(tmpdir(), untimed)), /· paused — "deploying to prod"$/);

  const quiet = snapshotWith([{ role: "clean" }]);
  assert.doesNotMatch(headerOf(renderStatus(tmpdir(), quiet)), /paused/);
});

// Quiet hours 2/2 (plans: "Quiet hours … part 2/2, observability"): the window rides the
// header LAST, after the pause badge, as standing information once configured — the plain
// window string outside it, the active `quiet until <end>` reading inside — and a team
// without the schedule keeps its header byte-identical (the badge is empty).
test("the status header carries a quiet-hours badge only while a window is configured", () => {
  const unset = headerOf(renderStatus(tmpdir(), snapshotWith([{ role: "clean" }])));
  assert.doesNotMatch(unset, /quiet/);

  const snap = snapshotWith([{ role: "clean" }]);
  snap.quietHours = "23:00-07:00";
  snap.inQuietHours = false;
  const outside = headerOf(renderStatus(tmpdir(), snap));
  assert.match(outside, /· quiet 23:00-07:00$/);

  snap.inQuietHours = true;
  const inside = headerOf(renderStatus(tmpdir(), snap));
  assert.match(inside, /· quiet until 07:00$/);
  assert.doesNotMatch(inside, /23:00-07:00/, "inside the window the active reading replaces the raw string");
});

// The daily cost budget (plans/daily-cost-budget.md): the header badge is standing
// information while enabled — the paused roles' state-cell half of this plan lives in
// status-render.test.ts's fallback tests.

test("the status header carries a budget badge in every cap state", () => {
  const enabled = headerOf(
    renderStatus(tmpdir(), snapshotWith([{ role: "clean" }], { spentUsd: 12.34, capUsd: 50, capHitAt: null, free: false, fallback: null })),
  );
  assert.match(enabled, /· budget: \$12\.34\/\$50 today$/);

  // Fractional caps keep their cents; whole-dollar spent values stay two-decimal like the cost
  // column.
  const fractional = headerOf(
    renderStatus(tmpdir(), snapshotWith([{ role: "clean" }], { spentUsd: 0, capUsd: 12.34, capHitAt: null, free: false, fallback: null })),
  );
  assert.match(fractional, /· budget: \$0\.00\/\$12\.34 today$/);

  // Disabled (cap 0): the badge stays — it is the affordance for SETTING a cap — and reads
  // spend plus `no cap` instead of a $X/$Y figure.
  const disabled = headerOf(
    renderStatus(tmpdir(), snapshotWith([{ role: "clean" }], { spentUsd: 3.25, capUsd: 0, capHitAt: null, free: false, fallback: null })),
  );
  assert.match(disabled, /· budget: \$3\.25 today · no cap$/);
});

// A team whose models are all free (local LLMs) can never accumulate spend against the cap,
// so the badge reads n/a instead of a dollar figure that would never move.
test("the status header budget badge reads n/a for an all-free team", () => {
  const free = headerOf(
    renderStatus(tmpdir(), snapshotWith([{ role: "clean" }], { spentUsd: 0, capUsd: 50, capHitAt: null, free: true, fallback: null })),
  );
  assert.match(free, /· budget: n\/a$/);

  // The dollar form is untouched for a team that can spend (byte-identical to before).
  const paid = headerOf(
    renderStatus(tmpdir(), snapshotWith([{ role: "clean" }], { spentUsd: 0, capUsd: 50, capHitAt: null, free: false, fallback: null })),
  );
  assert.match(paid, /· budget: \$0\.00\/\$50 today$/);
});

test("the header names the running build and flags a stale one", () => {
  // Build provenance (src/build/build-info.ts): the dashboards are where an operator learns the
  // team
  // is running code main no longer describes — the badge must carry the commit and the gap.
  const fresh = { ...snapshotWith([{ role: "clean" }]), running: true, pid: 4242, build: { sha: "a".repeat(40), builtAt: 1, stale: false, aheadCommits: 0, checkedHead: "b".repeat(40) } };
  assert.match(headerOf(renderStatus("/tmp/x", fresh)), /running \(pid 4242, build aaaaaaaa\)/);
  const stale = { ...fresh, build: { ...fresh.build, stale: true, aheadCommits: 7 } };
  assert.match(headerOf(renderStatus("/tmp/x", stale)), /build aaaaaaaa — update available \(7 commits behind\)/);
  // A stale build also says what auto-restart made of it: pending resolves itself, BLOCKED
  // never will until main moves, and only the second one needs an operator (BUGS.md).
  // A pending restart HOLDS new runs: the badge names the step and how long it has lasted, so a
  // held team is not mistaken for a stuck one (2026-10-30). A pending restart that publishes no
  // step (an older orchestrator, or auto-restart switched off mid-hold) claims no hold.
  const pending = { ...stale.build, restartPending: true };
  assert.match(buildBadge(pending), /update available \(7 commits behind\) — restart pending$/);
  const now = 10 * 60_000;
  const held = (restartHold: object) => buildBadge({ ...pending, restartHold } as typeof pending, now);
  assert.match(
    held({ stage: "checking", since: now - 5 * 60_000 }),
    /behind\) — holding new runs: checking main bbbbbbbb before restarting \(5m\)$/,
  );
  assert.match(held({ stage: "compiling", since: now - 90_000 }), /— holding new runs: compiling bbbbbbbb before restarting \(2m\)$/);
  assert.match(held({ stage: "finishing", since: now - 30_000, runs: 3 }), /— holding new runs: finishing 3 runs before restarting \(30s\)$/);
  assert.match(held({ stage: "finishing", since: now, runs: 1 }), /— holding new runs: finishing 1 run before restarting \(0s\)$/);
  assert.match(
    headerOf(renderStatus("/tmp/x", { ...stale, build: { ...pending, restartHold: { stage: "checking", since: Date.now() } } })),
    /build aaaaaaaa — update available \(7 commits behind\) — holding new runs: checking main bbbbbbbb before restarting \(0s\)/,
    "the status header carries the hold",
  );
  // A cooldown-deferred restart is the plan's whole point: the redeploy waits, the team does
  // not — the badge says "work continues" and keeps the deadline, while a genuinely blocked
  // restart (red main here) keeps the plain wording (PLANS.md 2026-10-23).
  const deferred = { ...stale.build, restartBlocked: "cooldown until 2026-10-23T13:04:00.000Z" };
  assert.match(buildBadge(deferred), /update available \(7 commits behind\) — restarts after cooldown; work continues \(cooldown until 2026-10-23T13:04:00.000Z\)$/);
  const blocked = { ...stale.build, restartBlocked: "main cccccccc is red" };
  assert.match(buildBadge(blocked), /behind\); restart blocked: main cccccccc is red$/);
  assert.equal(buildBadge(stale.build), ", build aaaaaaaa — update available (7 commits behind)", "silent when neither");
  // Current against the newest passing commit while main's tip has moved the code on: the update
  // waits for main's check, and the header says so in yellow rather than nothing (BUGS.md
  // 2026-10-29).
  const waiting = { ...fresh, build: { ...fresh.build, waitingForCheck: { head: "c".repeat(40), aheadCommits: 6 } } };
  assert.equal(
    buildBadge(waiting.build),
    ", build aaaaaaaa — update waiting: main is 6 commits ahead at cccccccc, and no newer commit has passed main's check yet",
  );
  assert.match(headerOf(renderStatus("/tmp/x", waiting)), /build aaaaaaaa — update waiting: main is 6 commits ahead/);
  const unstamped = { ...fresh, build: null };
  assert.match(headerOf(renderStatus("/tmp/x", unstamped)), /running \(pid 4242\)/, "no stamp: the pre-stamp header");
  assert.equal(buildBadge(null), "");
});

test("renderStatus shows the merge queue badge in the header and the label in the merge role's row", () => {
  const root = tmpdir();
  // Idle queue: the header carries no badge (every existing byte stays intact)…
  const idle = renderStatus(root, {
    ...snapshotWith([{ role: "clean" }]),
    running: true,
    pid: 4242,
  });
  assert.doesNotMatch(idle, /merge queue/);
  assert.match(idle, /^clean +due/m, "an idle role keeps its ordinary state cell");

  // Two queued merges: the header badge appears…
  const queued = {
    ...snapshotWith([{ role: "clean" }, { role: "bugfix" }]),
    running: true,
    pid: 4242,
    mergeQueue: { depth: 2 } as StatusSnapshot["mergeQueue"],
  };
  const text = renderStatus(root, queued);
  assert.match(headerOf(text), /running \(pid 4242\) · merge queue: 2/, "badge after the running part, before the budget badge");
  assert.match(text, /clean +due/, "a merely queued role shows its normal state");

  // …and the role whose in-flight record is attached reads `merge <elapsed> · <stage>` in
  // its row — no work-item prefix (the role is not running, so stateCell returns the phase),
  // while the other row is untouched.
  const startedAt = Date.now() - 90_000;
  const merge = {
    ...queued,
    mergeQueue: {
      depth: 2,
      inFlight: { role: "clean", sha: "abc123", summary: "tidy", startedAt, stage: "build-check" },
    } as StatusSnapshot["mergeQueue"],
  };
  const text2 = renderStatus(root, merge);
  assert.match(text2, /clean +merging 1m3[01]s · checking/, "the merge role reads the marker's elapsed and stage");
  assert.match(text2, /bugfix +due/, "other roles are untouched");
});

test("the status header carries a mainCheck badge only after a merge-scope check", () => {
  // No check yet: no badge — the header of a quiet team stays byte-identical to before.
  const none = headerOf(renderStatus(tmpdir(), snapshotWith([{ role: "clean" }])));
  assert.doesNotMatch(none, /· full check /);
  // Green (Hourly full check part 4/4 wording): the covered sha; a hand-built snapshot
  // carries no checkedAt/nextDueAt, so the age and next-due reads are empty — the count
  // fragment no longer rides the badge (it ships as mainCounts instead).
  const green = headerOf(renderStatus(tmpdir(), {
    ...snapshotWith([{ role: "clean" }]),
    mainCheck: { sha: "a".repeat(40), status: "passed", counts: { tests: 10, pass: 9, fail: 0, skipped: 1 }, at: 0 },
  }));
  assert.match(green, /· full check green at a{8}/);
  // Red with no counts (the check never printed a summary block): verdict only.
  const red = headerOf(renderStatus(tmpdir(), {
    ...snapshotWith([{ role: "clean" }]),
    mainCheck: { sha: "a".repeat(40), status: "failed", at: 0 },
  }));
  assert.match(red, /· full check red at a{8}$/);
});

// The ci parity badge (src/observer/ci-parity.ts, read through status-polls.ts's ciParityForPoll):
// the always-visible twin of the `ci parity` doctor row, riding the header right after the
// fast main check. It appears only while a parity record exists — a repo the ci role has never
// run keeps the header byte-identical.
test("the status header carries a ci badge only while a parity record exists", () => {
  const none = headerOf(renderStatus(tmpdir(), snapshotWith([{ role: "clean" }])));
  assert.doesNotMatch(none, /· ci /, "no parity record: no ci badge");

  const snap = snapshotWith([{ role: "clean" }]);
  snap.ciParity = { state: "stale", covered: "abcdef0", lastRunAt: Date.now() - 5 * 60_000 };
  const stale = headerOf(renderStatus(tmpdir(), snap));
  // The main-check badge precedes the ci badge; the age is rendered from the real clock.
  assert.match(stale, /· CI: stale — covered abcdef0 /);
});

// The qa coverage badge (src/observer/qa-coverage.ts, read through status-polls.ts's
// qaCoverageForPoll): the always-visible twin of the `qa coverage` doctor row, riding the header
// right after the remote-CI badge. It appears only while a coverage ledger exists — a project that
// never ran qa keeps the header byte-identical.
test("the status header carries a QA badge only while a coverage ledger exists", () => {
  const none = headerOf(renderStatus(tmpdir(), snapshotWith([{ role: "clean" }])));
  assert.doesNotMatch(none, /· QA /, "no coverage ledger: no QA badge");

  const now = Date.now();
  const MIN = 60_000;
  const DAY = 24 * 60 * MIN;

  const fresh = snapshotWith([{ role: "clean" }]);
  fresh.qaCoverage = { flow: "login flow", lastRunAt: now - 30 * MIN, stale: false };
  assert.match(headerOf(renderStatus(tmpdir(), fresh)), /· QA: fresh — login flow /);

  const stalled = snapshotWith([{ role: "clean" }]);
  stalled.qaCoverage = { flow: "login flow", lastRunAt: now - 4 * DAY, stale: true };
  assert.match(headerOf(renderStatus(tmpdir(), stalled)), /· QA: stale — login flow 4d ago$/);
});

// The disk floor (plans/disk-floor.md, part 4/4): the header carries the published free space,
// the hold verdict — an operator sees why the team stopped without
// reading events. No disk block keeps the header byte-identical.
test("the status header carries the disk reading and the hold, not the last reclaim", () => {
  assert.doesNotMatch(headerOf(renderStatus(tmpdir(), snapshotWith([{ role: "clean" }]))), /disk/);

  const low = snapshotWith([{ role: "clean" }]);
  low.disk = { freeGB: 30, holdGB: 10, reclaimGB: 40, held: false };
  assert.match(headerOf(renderStatus(tmpdir(), low)), /· disk 30\.0 GB free$/);

  const held = snapshotWith([{ role: "clean" }]);
  held.disk = {
    freeGB: 8.2,
    holdGB: 10,
    reclaimGB: 40,
    held: true,
    lastReclaim: { at: Date.now() - 300_000, mode: "pressure", freedGB: 3.24 },
  };
  assert.match(
    headerOf(renderStatus(tmpdir(), held)),
    /· disk 8\.2 GB free — holding new work$/,
  );
});

// The backlog badge rides the header after the questions badge and before the budget badge,
// carrying the same fragment the dashboard's Backlog tile sub-line and `tumwater-team status`
// print. An empty root stays byte-identical to before the badge.

test("the status header names backlog ready/plan/bug/held counts", () => {
  const root = tmpdir();
  writeBacklogFile(root, "PLANS.md", [
    { heading: "## Planned", body: "### Alpha (planned 2026-12-03)\n\n**Goal.** A.\n\n### Bravo (planned 2026-12-03)\n\n**Goal.** B.\n\n**Refused 2026-12-03 by feature: not worth it.\n\n### Charlie (planned 2026-12-03)\n\n**Goal.** C." },
    { heading: "## Done" },
  ]);
  writeBacklogFile(root, "BUGS.md", [
    { heading: "## Open", body: "### One (reported 2026-12-03)\n\n**Symptom.** X.\n\n### Two (reported 2026-12-03)\n\n**Symptom.** Y.\n\n**Needs review 2026-12-03 by feature: too large for one run." },
    { heading: "## Fixed" },
  ]);
  const snap = snapshotWith([{ role: "clean" }]);
  snap.questions = 2;
  const header = headerOf(renderStatus(root, snap));
  assert.match(header, /· questions: 2 · backlog: 3 ready · 3 plans · 2 bugs · 2 held · budget: \$0\.00\/\$50 today/);

  const root2 = tmpdir();
  writeBacklogFile(root2, "PLANS.md", [
    { heading: "## Planned", body: "### Alpha (planned 2026-12-03)\n\n**Goal.** A.\n\n### Bravo (planned 2026-12-03)\n\n**Goal.** B.\n\n### Charlie (planned 2026-12-03)\n\n**Goal.** C." },
    { heading: "## Done" },
  ]);
  writeBacklogFile(root2, "BUGS.md", [
    { heading: "## Open", body: "### One (reported 2026-12-03)\n\n**Symptom.** X.\n\n### Two (reported 2026-12-03)\n\n**Symptom.** Y." },
    { heading: "## Fixed" },
  ]);
  const snap2 = snapshotWith([{ role: "clean" }]);
  snap2.questions = 2;
  const header2 = headerOf(renderStatus(root2, snap2));
  assert.match(header2, /· questions: 2 · backlog: 5 ready · 3 plans · 2 bugs · budget: \$0\.00\/\$50 today/);
  assert.doesNotMatch(header2, /held/);

  const empty = headerOf(renderStatus(tmpdir(), snapshotWith([{ role: "clean" }])));
  assert.doesNotMatch(empty, /backlog:/);
});

// The team-lease header reading: this checkout's orchestrator down does not mean the
// repository's team is absent. The snapshot carries the lease's liveness fragment and the
// header prints the very sentences `tumwater start` refuses with — a lease naming another
// checkout the elsewhere sentence, a lease naming this checkout (the self-redeploy gap) the
// restarting sentence — while no live lease keeps today's dim line byte-identical.
test("the status header reads the repository team lease when this checkout's team is down", () => {
  // Elsewhere: a live lease (this process's pid, so alive) naming a linked worktree.
  const repo = makeRepo();
  const wt = worktreeAt(repo, "lease-elsewhere");
  writeJsonFile(teamLeasePath(repo)!, {
    root: wt,
    branch: "tumwater/lease-elsewhere",
    supervisorPid: process.pid,
    startedAt: Date.now(),
  });
  const elsewhere = headerOf(renderStatus(repo, snapshotForStatus(repo)));
  assert.ok(
    elsewhere.includes(
      `this repository's team is already running in ${wt} on tumwater/lease-elsewhere (pid ${process.pid}) — stop it there first`,
    ),
    `elsewhere header: ${elsewhere}`,
  );

  // Restarting: a live lease naming THIS checkout, with no local orchestrator (the gap a
  // plain orchestrator-info read cannot see).
  const restarting = makeRepo();
  writeJsonFile(teamLeasePath(restarting)!, {
    root: restarting,
    branch: "main",
    supervisorPid: process.pid,
    startedAt: Date.now(),
  });
  const respawning = headerOf(renderStatus(restarting, snapshotForStatus(restarting)));
  assert.ok(
    respawning.includes(
      `a team is restarting onto a new build (supervisor pid ${process.pid}) — wait for the respawn, or stop the team before starting another`,
    ),
    `restarting header: ${respawning}`,
  );

  // Down: no lease and no orchestrator — today's dim line, byte-identical.
  const down = headerOf(renderStatus(makeRepo(), snapshotForStatus(makeRepo())));
  assert.ok(down.includes("not running — start with `tumwater start`"), `down header: ${down}`);
  assert.ok(!down.includes("already running"), "no lease: no elsewhere sentence");
});
