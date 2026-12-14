import test from "node:test";
import assert from "node:assert/strict";
import { clientScope, iconStub } from "./helpers/gui-client-scope.js";

// The dashboard's roles table, row by row (src/ui/gui/gui-client-roles.ts's roles-table region):
// the status pill's second line (what the phase carried, when an idle role wakes, the
// backoff and yield-scaled-clock notes) and each row's cells — the activity line's choice
// between live work, the merge placeholder, and the last result, the stalled-work red
// flag, and the per-row operator controls.

interface PhaseInfo { key: string; label: string; tone: string; live: boolean; detail: string }
interface RolesScope {
  phaseDetail(l: object, info: PhaseInfo, d: object): string;
  roleCells(l: object, d: object): { info: PhaseInfo; cells: string[] };
  phaseInfo(l: string | null | undefined): PhaseInfo;
  roleTableRows(d: object, needle: string, selected: string | null): { key: string; cls: string; group?: boolean; role?: string; cells: string[] }[];
}
const { phaseDetail, roleCells, phaseInfo, roleTableRows } = clientScope<RolesScope>(
  ["format", "labels", "view-model", "roles-table"], ["phaseInfo", "phaseDetail", "roleCells", "roleTableRows"], {
    icon: iconStub,
    pill: (info: PhaseInfo) => "<span class='pill t-" + info.tone + "'>" + info.label + "</span>",
    mergeSummary: (d: { merge?: Record<string, string> }, role: string) => d.merge?.[role] || "",
    abortConfirming: (role: string) => role === "confirming",
    rolePauseMenuOpen: (role: string) => role === "choosing",
    ROLE_PAUSE_CHOICES: [[1800, "30m"], [3600, "1h"], [7200, "2h"], [28800, "8h"], [0, "standing"]],
  });

const now = Date.now();
/** A row's cells by name, with the payload defaults roleCells assumes. */
const row = (l: object, d: object = {}): { status: string; activity: string; spend: string; actions: string } => {
  const c = roleCells({ todayUsd: 0, costUsd: 0, ...l }, d).cells.map(String);
  return { status: c[1] ?? "", activity: c[2] ?? "", spend: c[3] ?? "", actions: c[4] ?? "" };
};

test("a scheduled operator wake adds a second-line phrase to the rows it targets", () => {
  const info = { key: "sleeping", label: "Sleeping", tone: "gray", live: false, detail: "" };
  const d = { running: true, scheduledWake: { roles: ["feature"], atMs: Date.now() + 3_600_000 } };
  const l = (patch: object) => ({ phase: "sleeping", nextRunAt: now + 120_000, backoffSeconds: 0, ...patch });
  assert.equal(phaseDetail(l({ role: "feature" }), info, d), "wakes in 2m · your wake in 1h");
  assert.equal(phaseDetail(l({ role: "feature-2", instanceOf: "feature" }), info, d), "wakes in 2m · your wake in 1h");
  assert.equal(phaseDetail(l({ role: "plan" }), info, d), "wakes in 2m");
  assert.equal(phaseDetail(l({ role: "feature" }), info, { running: true }), "wakes in 2m");
  assert.equal(phaseDetail({ phase: "sleeping", role: "feature" }, info, { running: false, scheduledWake: d.scheduledWake }), "your wake in 1h");
});

test("every pending scheduled wake shows on the role it names, not only the earliest", () => {
  const info = { key: "sleeping", label: "Sleeping", tone: "gray", live: false, detail: "" };
  const d = { running: true, scheduledWakes: [{ roles: ["feature"], atMs: Date.now() + 3_600_000 }, { roles: ["plan"], atMs: Date.now() + 7_200_000 }] };
  const l = (role: string) => ({ phase: "sleeping", nextRunAt: now + 120_000, backoffSeconds: 0, role });
  assert.match(phaseDetail(l("plan"), info, d), /your wake in 2h$/);
  assert.match(phaseDetail(l("feature"), info, d), /your wake in 1h$/);
  assert.doesNotMatch(phaseDetail(l("qa"), info, d), /operator wake/);
});

test("a sleeping role's second line says when it wakes, and names a backoff", () => {
  const info = { key: "sleeping", label: "Sleeping", tone: "gray", live: false, detail: "" };
  const l = (patch: object) => ({ phase: "sleeping", ...patch });
  // The countdown, from the payload's nextRunAt.
  assert.equal(phaseDetail(l({ nextRunAt: now + 120_000, backoffSeconds: 0 }), info, { running: true }), "wakes in 2m");
  // Due now.
  assert.equal(phaseDetail(l({ nextRunAt: now - 1_000, backoffSeconds: 0 }), info, { running: true }), "wakes now");
  // A team that is not running has no next run to speak of.
  assert.equal(phaseDetail(l({ nextRunAt: now + 120_000, backoffSeconds: 0 }), info, { running: false }), "");
  // Backing off after failures — named, not left to look like a normal schedule.
  assert.equal(phaseDetail(l({ nextRunAt: now + 120_000, backoffSeconds: 30 }), info, { running: true }),
    "sleeping — next check in 2m");
  // A yield-scaled clock rides as a note: nothing merged lately, so it runs less often.
  assert.equal(phaseDetail(l({ nextRunAt: now + 120_000, backoffSeconds: 0, yieldMultiplier: 3 }), info, { running: true }),
    "wakes in 2m · slowed ×3, nothing merged lately");
  assert.equal(phaseDetail(l({ nextRunAt: now + 120_000, backoffSeconds: 30, yieldMultiplier: 2 }), info, { running: true }),
    "sleeping — next check in 2m · slowed ×2, nothing merged lately");
});

test("the second line names a consecutive no-change streak on a resting idle cell", () => {
  const info = { key: "sleeping", label: "Sleeping", tone: "gray", live: false, detail: "" };
  const l = (patch: object) => ({ phase: "sleeping", nextRunAt: now + 120_000, backoffSeconds: 0, ...patch });
  // Two or more consecutive no_change runs earn the suffix (status-payload noChangeStreak,
  // mirrored from status-model rolePhase).
  assert.equal(phaseDetail(l({ noChangeStreak: 2 }), info, { running: true }), "wakes in 2m · no change ×2");
  assert.equal(phaseDetail(l({ noChangeStreak: 5 }), info, { running: true }), "wakes in 2m · no change ×5");
  // N=1 and an absent field are ordinary single quiet runs — no suffix.
  assert.equal(phaseDetail(l({ noChangeStreak: 1 }), info, { running: true }), "wakes in 2m");
  assert.equal(phaseDetail(l({}), info, { running: true }), "wakes in 2m");
  // A context-ceiling episode wins over the no-change suffix it also feeds, exactly as the
  // phase text does (rolePhase prefers cut off when both read 2+).
  assert.equal(phaseDetail(l({ noChangeStreak: 2, cutOffStreak: 2 }), info, { running: true }), "wakes in 2m · cut off ×2");
  // A single cut-off stays bare (N=1 is ordinary), so the no-change suffix carries again.
  assert.equal(phaseDetail(l({ noChangeStreak: 2, cutOffStreak: 1 }), info, { running: true }), "wakes in 2m · no change ×2");
  // A reverted streak at 2+ replaces the no-change suffix; cut off and reverted both at
  // 2+ show both causes, matching the phase text.
  assert.equal(phaseDetail(l({ noChangeStreak: 2, revertedStreak: 2 }), info, { running: true }), "wakes in 2m · self-check reverted ×2");
  assert.equal(phaseDetail(l({ noChangeStreak: 2, cutOffStreak: 2, revertedStreak: 3 }), info, { running: true }), "wakes in 2m · cut off ×2 · self-check reverted ×3");
  assert.equal(phaseDetail(l({ noChangeStreak: 2, revertedStreak: 1 }), info, { running: true }), "wakes in 2m · no change ×2");
  // A high-friction streak at 2+ is the third named cause: it replaces the no-change
  // fragment (a friction run is not necessarily a no_change) and shows after cut-off and
  // reverted, matching the phase text's order.
  assert.equal(phaseDetail(l({ frictionStreak: 2 }), info, { running: true }), "wakes in 2m · high friction ×2");
  assert.equal(phaseDetail(l({ frictionStreak: 1 }), info, { running: true }), "wakes in 2m");
  assert.equal(phaseDetail(l({ noChangeStreak: 3, frictionStreak: 2 }), info, { running: true }), "wakes in 2m · high friction ×2");
  assert.equal(phaseDetail(l({ noChangeStreak: 2, cutOffStreak: 2, frictionStreak: 2 }), info, { running: true }), "wakes in 2m · cut off ×2 · high friction ×2");
  assert.equal(phaseDetail(l({ cutOffStreak: 2, revertedStreak: 3, frictionStreak: 2 }), info, { running: true }), "wakes in 2m · cut off ×2 · self-check reverted ×3 · high friction ×2");
  // Live work, a pause, and a failure never carry the streak: a running role's streak is
  // stale until the run ends, and the status label leaves those cells bare too.
  const working = { key: "working", label: "Working", tone: "blue", live: true, detail: "3m · turn 4" };
  assert.equal(phaseDetail({ phase: "working 3m · turn 4", noChangeStreak: 2 }, working, { running: true }), "3m · turn 4");
  const paused = { key: "paused", label: "Paused", tone: "amber", live: false, detail: "starts no new runs" };
  assert.equal(phaseDetail({ phase: "paused", noChangeStreak: 2 }, paused, { running: true }), "starts no new runs");
});

test("a self-redeploy hold reads Waiting, amber, with the step it waits on", () => {
  // rolePhase's `waiting: update — <step>` (2026-10-30): amber like every other `waiting:` hold
  // (2026-11-12 Option A) so it no longer collides in color with the live blue `working` pill —
  // and the step rides the pill's second line.
  const info = phaseInfo("waiting: update — checking main bbbbbbbb");
  assert.deepEqual(
    [info.key, info.label, info.tone, info.live, info.detail],
    ["update", "Waiting", "amber", false, "update: checking main bbbbbbbb"],
  );
  assert.equal(phaseInfo("waiting: update — finishing 3 runs").detail, "update: finishing 3 runs");
});

test("a suffixed phase still parses to its real key, and the streak renders once", () => {
  // The payload's phase already carries the suffix from status-model rolePhase, and the pill
  // parser feeds phaseDetail its info — so the queued/idle/deferred rows must see the clean
  // phase (no "other" fallback, no swallowed or doubled " · no change ×N").
  assert.equal(phaseInfo("sleeping (for 1h) · cut off ×2").key, "sleeping");
  assert.equal(phaseInfo("due · no change ×2").key, "queued");
  assert.equal(phaseDetail({ phase: "due · no change ×2", noChangeStreak: 2, nextRunAt: now - 5_000, backoffSeconds: 0 },
    phaseInfo("due · no change ×2"), { running: true }), "starts on the next poll · no change ×2");
  assert.equal(phaseInfo("idle: no unclaimed plans · no change ×2").detail, "no unclaimed plans");
  assert.equal(phaseDetail({ phase: "idle: no unclaimed plans · no change ×2", noChangeStreak: 2 },
    phaseInfo("idle: no unclaimed plans · no change ×2"), { running: true }), "no unclaimed plans · no change ×2");
  assert.equal(phaseInfo("deferred (backlog open) · no change ×2").detail, "backlog open");
  assert.equal(phaseDetail({ phase: "deferred (backlog open) · no change ×2", noChangeStreak: 2 },
    phaseInfo("deferred (backlog open) · no change ×2"), { running: true }), "backlog open · no change ×2");
  // The self-check-reverted fragment, alone or after a cut-off one, is stripped the same way
  // so the idle/deferred detail does not carry it twice.
  assert.equal(phaseInfo("sleeping (for 1h) · self-check reverted ×2").key, "sleeping");
  assert.equal(phaseInfo("idle: no unclaimed plans · self-check reverted ×2").detail, "no unclaimed plans");
  assert.equal(phaseDetail({ phase: "due · self-check reverted ×2", revertedStreak: 2, nextRunAt: now - 5_000, backoffSeconds: 0 },
    phaseInfo("due · self-check reverted ×2"), { running: true }), "starts on the next poll · self-check reverted ×2");
  assert.equal(phaseDetail({ phase: "idle: no unclaimed plans · cut off ×2 · self-check reverted ×3", noChangeStreak: 2, cutOffStreak: 2, revertedStreak: 3 },
    phaseInfo("idle: no unclaimed plans · cut off ×2 · self-check reverted ×3"), { running: true }), "no unclaimed plans · cut off ×2 · self-check reverted ×3");
  // The high-friction fragment strips the same way, alone and after the other two, so the
  // idle/deferred detail does not carry it twice.
  assert.equal(phaseInfo("sleeping (for 1h) · high friction ×2").key, "sleeping");
  assert.equal(phaseInfo("idle: no unclaimed plans · high friction ×2").detail, "no unclaimed plans");
  assert.equal(phaseDetail({ phase: "idle: no unclaimed plans · high friction ×2", frictionStreak: 2 },
    phaseInfo("idle: no unclaimed plans · high friction ×2"), { running: true }), "no unclaimed plans · high friction ×2");
  assert.equal(phaseDetail({ phase: "idle: no unclaimed plans · cut off ×2 · high friction ×2", cutOffStreak: 2, frictionStreak: 2 },
    phaseInfo("idle: no unclaimed plans · cut off ×2 · high friction ×2"), { running: true }), "no unclaimed plans · cut off ×2 · high friction ×2");
  // A suffixed phase with a missing/zero streak parses clean and renders no suffix at all.
  assert.equal(phaseDetail({ phase: "due · no change ×3", nextRunAt: now - 5_000, backoffSeconds: 0 },
    phaseInfo("due · no change ×3"), { running: true }), "starts on the next poll");
});

test("a queued role's second line keeps the phase's reason, a working role's keeps the phase detail", () => {
  const queued = { key: "queued", label: "Queued", tone: "gray", live: false, detail: "due — not running: no work to claim, deferred, or starting on the next poll" };
  assert.equal(phaseDetail({ phase: "due", nextRunAt: now - 5_000, backoffSeconds: 0 }, queued, { running: true }),
    "due — not running: no work to claim, deferred, or starting on the next poll");
  // Backoff wins over the reason: when it will actually run again is the useful line.
  assert.equal(phaseDetail({ phase: "due", nextRunAt: now + 60_000, backoffSeconds: 20 }, queued, { running: true }),
    "sleeping — next check in 1m");
  const working = { key: "working", label: "Working", tone: "blue", live: true, detail: "3m12s · turn 4" };
  assert.equal(phaseDetail({ phase: "working 3m12s · turn 4" }, working, { running: true }), "3m12s · turn 4");
});

test("a live role's activity shows its current work, or the stage's placeholder", () => {
  // Current work, full text in the title so a clamped line can still be read.
  const twoHoursAgo = Date.now() - 2 * 60 * 60 * 1000;
  const working = row({ role: "feature", phase: "working 3m · turn 4", currentWork: "Editing src/a.ts", claim: "Plan A", claimAt: twoHoursAgo });
  assert.ok(working.activity.includes(">Editing src/a.ts<"), "activity shows the current work, not the claim");
  assert.ok(working.activity.includes("title='Editing src/a.ts'"), "full text rides in the title");
  assert.ok(!working.activity.includes("claimed"), "the claim age does not displace live work");
  // A merging instance with a claim names the entry it holds and its age instead of the summary.
  const merging = row({ role: "feature-2", phase: "merging 1m", claim: "Plan A", claimAt: twoHoursAgo }, { merge: { "feature-2": "Merge 3 commits" } });
  assert.match(merging.activity, /Plan A · claimed 2h ago/);
  assert.match(merging.activity, /title='Plan A · claimed 2h ago'/);
  // No work text yet — the stage's own placeholder, not a blank cell.
  assert.ok(row({ role: "feature", phase: "working 0s" }).activity.includes("Starting up…"));
  assert.ok(row({ role: "feature", phase: "reviewing 1m" }).activity.includes("Reviewing the change…"));
  // A merge in progress prefers its summary from the payload.
  assert.ok(row({ role: "feature", phase: "merging 1m" }, { merge: { feature: "Merge 3 commits" } })
    .activity.includes("Merge 3 commits"));
});

test("a stalled working role's detail line is flagged red", () => {
  const stalled = row({ role: "feature", phase: "working 3m · tool call stalled 90s", currentWork: "x" });
  assert.ok(stalled.status.includes("class='sub t-red'"), "stalled detail carries the red tone");
  assert.ok(stalled.status.includes("tool call stalled 90s"), "the stall rides as the detail");
  // A healthy working role stays unflagged.
  assert.ok(!row({ role: "feature", phase: "working 3m · turn 4", currentWork: "x" }).status.includes("t-red"));
});

test("an idle role's activity is its last result in words with the reason that explains it", () => {
  const base = { role: "docs", phase: "sleeping", lastRunEndedAt: now - 90_000 };
  // A problem result shows the role's own summary when it has one.
  const summarized = row({ ...base, lastResult: "error", lastSummary: "could not read the log" });
  assert.ok(summarized.activity.includes("<span class='res t-red'>Error</span>"));
  assert.ok(summarized.activity.includes("could not read the log"));
  assert.ok(summarized.activity.includes("2m ago"));
  // A problem result with no summary falls back to the recorded error.
  const errored = row({ ...base, lastResult: "review_error", lastError: "review crashed" });
  assert.ok(errored.activity.includes("Review failed"));
  assert.ok(errored.activity.includes("review crashed"));
  // A benign result carries neither.
  const clean = row({ ...base, lastResult: "no_change", lastError: "" });
  assert.ok(clean.activity.includes("<span class='res t-gray'>No change</span>"));
  assert.ok(!clean.activity.includes("review crashed"));
  // Never ran.
  assert.ok(row({ role: "new", phase: "sleeping" }).activity.includes("No runs yet"));
});

test("the pause-for control offers duration choices and a timed pause shows its countdown", () => {
  const idle = { role: "docs", phase: "sleeping", inFlight: false };
  const closed = row(idle).actions;
  assert.ok(closed.includes("data-action='pause-for'") && !closed.includes("data-for="), "a clock control arms the chooser");
  assert.ok(closed.includes("data-action='pause'"), "the standing pause stays");
  assert.ok(!closed.includes("data-action='wake-in'"), "the table row leaves the timed wake to the drawer");
  const open = row({ ...idle, role: "choosing" }).actions;
  for (const s of [1800, 3600, 7200, 28800, 0]) assert.ok(open.includes("data-for='" + s + "'"), String(s));
  const paused = row({ ...idle, phase: "paused" }, { pausedLoops: ["docs"], pausedRolesUntil: Date.now() + 3_600_000 }); // retired-name-ok: serialized /api key
  assert.match(paused.status, /resumes in 1h/);
  assert.doesNotMatch(row({ ...idle, phase: "paused" }, { pausedLoops: ["docs"] }).status, /resumes in/); // retired-name-ok: serialized /api key
  const until = Date.now() + 3_600_000;
  assert.doesNotMatch(row({ ...idle, phase: "paused" }, { pausedLoops: ["docs"], pausedRolesUntil: until, paused: true }).status, /resumes in/, "a team pause overrides the role deadline"); // retired-name-ok: serialized /api key
  assert.doesNotMatch(row({ ...idle, phase: "paused" }, { pausedLoops: ["other"], pausedRolesUntil: until }).status, /resumes in/, "a role outside the timed set shows no deadline"); // retired-name-ok: serialized /api key
});

test("each row's actions match its state: wake when idle, abort (two-click) when in flight, resume when paused", () => {
  // Idle: wake and pause.
  assert.ok(row({ role: "docs", phase: "sleeping", inFlight: false }).actions.includes("data-action='wake'"));
  assert.ok(row({ role: "docs", phase: "sleeping", inFlight: false }).actions.includes("data-action='pause'"));
  // Paused: the target state is explicit — resume, not a toggle.
  assert.ok(row({ role: "docs", phase: "sleeping", inFlight: false }, { pausedLoops: ["docs"] }).actions.includes("data-action='resume'")); // retired-name-ok: serialized /api key
  assert.ok(!row({ role: "docs", phase: "sleeping", inFlight: false }, { pausedLoops: ["docs"] }).actions.includes("data-action='pause'")); // retired-name-ok: serialized /api key
  // In flight: the abort button, armed only after the confirming first click.
  const armed = row({ role: "confirming", phase: "working 3m", inFlight: true }).actions;
  assert.ok(armed.includes("confirming") && armed.includes("Stop?"));
  const inFlight = row({ role: "feature", phase: "working 3m", inFlight: true }).actions;
  assert.ok(inFlight.includes("data-action='abort'") && !inFlight.includes("Stop?"));
  assert.ok(!inFlight.includes("data-action='wake'"), "an in-flight role has no wake button");
});

test("a row's name cell tags custom roles and queued prompts, and shows today's spend over the total", () => {
  const cells = roleCells({ role: "watcher", phase: "sleeping", custom: true, commits: 3, runs: 12,
    todayUsd: 1.5, costUsd: 20.25 }, { roleInbox: { watcher: 2 } }).cells.map(String);
  const name = cells[0] ?? "";
  assert.ok(name.includes("custom"), "a user-defined role says so");
  assert.ok(name.includes("2 messages in this role&#39;s inbox"));
  assert.ok(name.includes("3 commits · 12 runs"));
  assert.equal(cells[3], "<div>$1.50</div><div class='sub'>$20.25 total</div>");
});

test("a row's name line names when the role last merged, or 'never' when it has not", () => {
  const mergeDone = roleCells({ role: "feature", phase: "sleeping", runs: 4, commits: 2, todayUsd: 0, costUsd: 0,
    lastMergedAt: Date.now() - 180_000 }, {}).cells.map(String)[0] ?? "";
  assert.match(mergeDone, /merged 3m ago/, "the row names the last-merged age through fmtAgo");
  const fresh = roleCells({ role: "new", phase: "sleeping", runs: 0, commits: 0, todayUsd: 0, costUsd: 0 }, {}).cells.map(String)[0] ?? "";
  assert.match(fresh, /merged never/, "a role that has never merged says never");
});

test("a role row renders its model tier tag and selector when the payload carries them", () => {
  const cells = (l: object): string => roleCells({ todayUsd: 0, costUsd: 0, ...l }, {}).cells.map(String)[0] ?? "";
  const named = cells({ role: "plan", phase: "sleeping", runs: 2, commits: 1, modelTier: "strong", model: "prov-s/model-s:high" });
  assert.match(named, /<span class='tag' title='[^']*'>strong<\/span>/);
  assert.match(named, /prov-s\/model-s:high/);
  // Without tier fields (no map declared) the row carries no tier tag and no selector.
  const plain = cells({ role: "clean", phase: "sleeping", runs: 2, commits: 1 });
  assert.doesNotMatch(plain, /class='tag' title='[^']*'>strong</);
  assert.doesNotMatch(plain, /model-s/);
  // A tier tag without a resolved selector still renders, with no dangling separator.
  const tierOnly = cells({ role: "clean", phase: "sleeping", runs: 2, commits: 1, modelTier: "strong" });
  assert.match(tierOnly, />strong<\/span>/);
  assert.doesNotMatch(tierOnly, /model-s/);
});

// The pi-default marker (docs/backends.md): a row whose model is pi's own saved default (not
// named in tumwater.json) labels it, so a row without the flag renders byte-identical to today.
test("a role row marks a model pi's own saved default", () => {
  const cells = (l: object): string => roleCells({ todayUsd: 0, costUsd: 0, ...l }, {}).cells.map(String)[0] ?? "";
  const marked = cells({ role: "feature", phase: "sleeping", runs: 2, commits: 1, model: "prov/org/m:route:low", modelFromPi: true });
  assert.match(marked, /prov\/org\/m:route:low/);
  assert.match(marked, /\(pi default\)/);
  assert.match(marked, /from its settings\.json/);
  // Without the flag the same selector renders unchanged.
  assert.doesNotMatch(cells({ role: "feature", phase: "sleeping", runs: 2, commits: 1, model: "prov-a/model-a" }), /\(pi default\)/);
});

// The leased-worktree-slot change: the payload keeps
// slot/slotPinned, but a role row renders no leased/pinned worktree tag.
test("a row hides the pooled worktree slot and its pin", () => {
  const name = roleCells({ role: "clean", phase: "sleeping", slot: "_slot-3", slotPinned: true,
    todayUsd: 0, costUsd: 0 }, {}).cells.map(String)[0] ?? "";
  assert.doesNotMatch(name, /_slot-3/);
  assert.doesNotMatch(name, /Leased worktree slot/);
  assert.doesNotMatch(name, /Pinned worktree slot/);
});

// Parallel work instances, part 6/7: an idle instance's activity names the entry it claimed;
// the reason an unclaimed one is idle rides on its phase pill instead.
test("an idle instance's activity shows its claimed entry, and its pill the idle reason", () => {
  const twoHoursAgo = Date.now() - 2 * 60 * 60 * 1000;
  const claimed = row({ role: "feature-2", phase: "due", claim: "Plan A", claimAt: twoHoursAgo });
  assert.match(claimed.activity, /Plan A · claimed 2h ago/);
  assert.match(claimed.activity, /title='Plan A · claimed 2h ago'/);
  const noStamp = row({ role: "feature-2", phase: "due", claim: "Plan A", claimAt: 0 });
  assert.match(noStamp.activity, /Plan A/);
  assert.ok(!noStamp.activity.includes("claimed"), "no stamp renders no suffix");
  const claimedText = row({ role: "feature-2", phase: "due", claim: "Plan A" });
  assert.ok(claimedText.activity.includes("Plan A") && !claimedText.activity.includes("claimed"), "a claim with no claimAt renders exactly today's text");
  const skipped = row({ role: "feature-2", phase: "idle: no unclaimed plans", instanceOf: "feature" });
  assert.ok(!skipped.activity.includes("no unclaimed"));
  assert.match(skipped.status, /Idle/);
  assert.match(skipped.status, /no unclaimed plans/);
});

test("the name cell carries the role's label", () => {
  const name = (role: string): string =>
    roleCells({ role, phase: "sleeping", runs: 0, commits: 0, todayUsd: 0, costUsd: 0 }, {}).cells.map(String)[0] ?? "";
  for (const role of ["steward", "feature-2", "nightly"]) {
    assert.ok(name(role).includes(role === "feature-2" ? "feature #2" : role), role);
  }
});

function rolesData(roles: object[]): object { return { roles }; }
function groupOf(rows: { key: string; cls: string; group?: boolean; role?: string; cells: string[] }[], name: string): string[] {
  const gi = rows.findIndex((r) => r.group && (r.cells[0] ?? "").includes(name));
  if (gi < 0) return [];
  const out: string[] = [];
  for (let i = gi + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r) continue;
    if (r.group) break;
    out.push(r.role ?? "");
  }
  return out;
}

test("roleTableRows keeps every role under today's groups with an empty needle", () => {
  const d = rolesData([
    { role: "feature", phase: "working", commits: 0, runs: 1, todayUsd: 0, costUsd: 0 },
    { role: "director", phase: "idle", commits: 0, runs: 1, todayUsd: 0, costUsd: 0 },
  ]);
  const rows = roleTableRows(d, "", null);
  assert.deepEqual(groupOf(rows, "Director"), []);
  assert.ok(rows.some((r) => r.group && (r.cells[0] ?? "").includes("In progress") && (r.cells[0] ?? "").includes("1")));
  assert.ok(rows.some((r) => r.role === "director"));
});

test("roleTableRows narrows to id-or-label match, case-insensitively, and drops empty groups", () => {
  const d = rolesData([
    { role: "feature", phase: "working", commits: 0, runs: 1, todayUsd: 0, costUsd: 0 },
    { role: "feature-2", phase: "idle", instanceOf: "feature", commits: 0, runs: 1, todayUsd: 0, costUsd: 0 },
    { role: "feature-3", phase: "idle", instanceOf: "feature", commits: 0, runs: 1, todayUsd: 0, costUsd: 0 },
    { role: "qa", phase: "idle", commits: 0, runs: 1, todayUsd: 0, costUsd: 0 },
    { role: "clean", phase: "idle", commits: 0, runs: 1, todayUsd: 0, costUsd: 0 },
  ]);
  const rows = roleTableRows(d, "feat", null);
  const kept = rows.filter((r) => r.role).map((r) => r.role);
  assert.deepEqual(kept, ["feature", "feature-2", "feature-3"]);
  assert.ok(!rows.some((r) => r.group && (r.cells[0] ?? "").includes("qa")));
});

test("roleTableRows matches the displayed label, so #2 keeps feature #2", () => {
  const d = rolesData([
    { role: "feature", phase: "working", commits: 0, runs: 1, todayUsd: 0, costUsd: 0 },
    { role: "feature-2", phase: "idle", instanceOf: "feature", commits: 0, runs: 1, todayUsd: 0, costUsd: 0 },
    { role: "qa", phase: "idle", commits: 0, runs: 1, todayUsd: 0, costUsd: 0 },
  ]);
  const kept = roleTableRows(d, "#2", null).filter((r) => r.role).map((r) => r.role as string);
  assert.deepEqual(kept, ["feature-2"]);
});

test("roleTableRows shows a no-match row for an unmatched needle and an empty-team row for no roles", () => {
  const d = rolesData([{ role: "qa", phase: "idle", commits: 0, runs: 1, todayUsd: 0, costUsd: 0 }]);
  const noMatch = roleTableRows(d, "zzz", null);
  assert.equal(noMatch.length, 1);
  assert.match(noMatch[0]?.cells[0] ?? "", /No roles match "zzz"/);
  const empty = roleTableRows({ roles: [] }, "", null);
  assert.equal(empty.length, 1);
  assert.match(empty[0]?.cells[0] ?? "", /No roles are enabled in tumwater.json/);
});

test("editSlot holds one open draft per slot: start seeds and repaints, roleIs matches only its own role, stop repaints, close clears silently", () => {
  const paints: number[] = [];
  interface Slot {
    get(): { role: string; text: string } | null;
    roleIs(role: string): boolean;
    start(fields: { role: string; text: string }): void;
    stop(): void;
    close(): void;
  }
  // The row-actions region's only top-level free variable is rerender; the factory is the real
  // one from the served script, not a test stand-in.
  const { editSlot } = clientScope<{ editSlot(repaint: () => void): Slot }>(
    ["format", "row-actions"], ["editSlot"],
    { rerender: () => {} });
  const slot = editSlot(() => paints.push(paints.length));
  // Nothing open: no draft, no role matches.
  assert.equal(slot.get(), null);
  assert.equal(slot.roleIs("clean"), false);
  assert.equal(paints.length, 0);
  // start seeds the draft and repaints once.
  slot.start({ role: "clean", text: "note" });
  assert.deepEqual(slot.get(), { role: "clean", text: "note" });
  assert.equal(slot.roleIs("clean"), true);
  assert.equal(slot.roleIs("docs"), false, "a draft on one role does not open another's editor");
  assert.equal(paints.length, 1, "start repaints");
  // close clears without repainting (the save handlers and drawer close rely on the repaint
  // that follows elsewhere).
  slot.close();
  assert.equal(slot.get(), null);
  assert.equal(slot.roleIs("clean"), false);
  assert.equal(paints.length, 1, "close does not repaint");
  // stop clears and repaints (the discard path).
  slot.start({ role: "docs", text: "x" });
  slot.stop();
  assert.equal(slot.get(), null);
  assert.equal(slot.roleIs("docs"), false);
  assert.equal(paints.length, 3, "start and stop each repaint");
});
