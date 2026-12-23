import test from "node:test";
import assert from "node:assert/strict";
import { buildGithubScanAlerts, buildStatusAlerts } from "../src/ui/team-alert-status.js";
import { formatClock } from "../src/text/datetime.js";
import type { ModelCheckInfo } from "../src/team/team-orchestrator-info-types.js";
import type { StatusSnapshot } from "../src/status/status-types.js";

// team-alert-status.ts's buildStatusAlerts: the status and role-phase alerts build the
// per-domain alert list this run reads. The chain/budget/disk/install/failing/stuck arms are
// pinned through teamAlerts (test/team-alerts.test.ts); the model-check alert is the one arm no
// test reached — a failed provider/model pair must name the pair, why it failed, the seams it
// serves, and the next probe, and clear on its own when the pair answers.

const base = {
  budget: { spentUsd: 1, capUsd: 10, capHitAt: null, free: true, fallback: null },
  chain: {},
  budgetPausedRoles: [],
};

// A fixed clock for builds whose arms carry no time-dependent field; the provider-hold test
// pins its countdown against its own instant.
const fixedNow = Date.UTC(2026, 10, 21, 10, 0, 0);

const alertsFor = (modelChecks: ModelCheckInfo[]) =>
  buildStatusAlerts({ snap: { ...base, modelChecks }, roles: [], now: fixedNow });

test("one failed pair raises one modelcheck alert naming the pair and the way out", () => {
  const probeAt = Date.UTC(2026, 10, 12, 14, 30, 0); // 14:30 local
  const [alert] = alertsFor([
    { pair: "DeepSeek-V4-Flash", status: "failed", seams: ["default"], reason: "no reply", probeAt, failures: 2 },
  ]);
  assert.ok(alert, "a failed pair must raise the modelcheck alert");
  assert.equal(alert?.key, "modelcheck");
  assert.equal(alert?.tone, "red");
  assert.equal(alert?.title, "DeepSeek-V4-Flash failed its model check — runs on it wait");
  assert.equal(
    alert?.detail,
    `DeepSeek-V4-Flash (default) gave no reply; checking again at ${formatClock(probeAt)}`,
  );
  assert.deepEqual(alert?.actions, [{ label: "Re-check now", act: "model-check" }]);
});

test("a wrong-answer reply is quoted; more than one pair raises the plural heading", () => {
  const [alert] = alertsFor([
    { pair: "gpt-4o", status: "failed", seams: [], reason: "wrong answer", reply: "42" },
    { pair: "claude-3.5", status: "failed", seams: [], reason: "no reply", detail: "timeout" },
  ]);
  assert.ok(alert);
  assert.equal(alert?.title, "2 models failed their model check — runs on them wait");
  // Each failed pair gets its own sentence joined with ` · `; the whole thing is one action.
  assert.equal(alert?.detail, 'gpt-4o replied "42" instead of the probe\'s one-word answer · claude-3.5 gave no reply (timeout)');
  assert.equal(alert?.actions.length, 1, "one action re-checks every failed pair");
});

test("a failed pair without a probe time and on no seam keeps the bare sentence", () => {
  const [alert] = alertsFor([{ pair: "llama-free", status: "failed", seams: [], reason: "no reply" }]);
  assert.ok(alert);
  assert.equal(alert?.detail, "llama-free gave no reply");
});

test("verified and checking pairs raise nothing; an absent modelChecks block raises nothing", () => {
  assert.deepEqual(
    alertsFor([
      { pair: "DeepSeek-V4-Flash", status: "verified", seams: ["default"] },
      { pair: "gpt-4o", status: "checking", seams: ["strong"] },
    ]),
    [],
    "only a failed status raises the alert",
  );
  assert.deepEqual(
    buildStatusAlerts({ snap: base, roles: [], now: fixedNow }),
    [],
    "no modelChecks block: nothing",
  );
});

// The session-prune banner (team-alert-status.ts pushMaintenanceAlert): blue, first in the list,
// with the progress, the ETA when there is one, the start time and the restart warning.
const pruneSnap = (maintenance: NonNullable<StatusSnapshot["maintenance"]>) => ({ ...base, maintenance });

test("a session-prune pass raises a blue banner that leads the status alerts", () => {
  const startedAt = Date.UTC(2026, 10, 21, 22, 38, 0);
  const alerts = buildStatusAlerts({
    snap: {
      ...pruneSnap({ pid: 4242, task: "session-prune", backend: "codex", done: 1204, total: 3944, startedAt, halfStartedAt: startedAt, updatedAt: startedAt + 1, etaMs: 48 * 60_000 }),
      modelChecks: [{ pair: "DeepSeek-V4-Flash", status: "failed", seams: ["default"], reason: "no reply", probeAt: startedAt, failures: 2 }],
    },
    roles: [],
    now: fixedNow,
  });
  assert.equal(alerts[0]?.key, "maintenance", "the banner explains every other symptom, so it sorts first");
  assert.equal(alerts[1]?.key, "modelcheck");
  const [banner] = alerts;
  assert.equal(banner?.tone, "blue");
  assert.equal(banner?.title, "Cleaning up expired sessions in the background");
  assert.equal(
    banner?.detail,
    `deleting expired codex sessions: 1,204 / 3,944 · about 48 min left · started ${formatClock(startedAt)}.`,
  );
  assert.deepEqual(banner?.actions, [], "the banner offers no action");
});

test("a session-prune pass with no ETA yet omits the ETA clause and names session files", () => {
  const startedAt = Date.UTC(2026, 10, 21, 22, 38, 0);
  const [banner] = buildStatusAlerts({
    snap: pruneSnap({ pid: 4242, task: "session-prune", backend: "files", done: 3, total: 40, startedAt, halfStartedAt: startedAt, updatedAt: startedAt }),
    roles: [],
    now: fixedNow,
  });
  assert.equal(
    banner?.detail,
    `deleting expired session files: 3 / 40 · started ${formatClock(startedAt)}.`,
  );
});

test("no session-prune marker raises no maintenance banner", () => {
  const alerts = buildStatusAlerts({ snap: base, roles: [], now: fixedNow });
  assert.equal(alerts.some((a) => a.key === "maintenance"), false);
});

// The poll-stall alert (team-alert-status.ts pushPollStallAlert): amber, no action, titled with
// the stall threshold in minutes, and it names the last stamp so the operator can see the age.
test("a stalled poll loop raises an amber alert naming the threshold and the last stamp", () => {
  const lastPollAt = Date.UTC(2026, 10, 21, 22, 36, 0);
  const alerts = buildStatusAlerts({ snap: { ...base, pollStalled: { lastPollAt } }, roles: [], now: fixedNow });
  assert.equal(alerts.length, 1);
  const [alert] = alerts;
  assert.equal(alert?.key, "pollStalled");
  assert.equal(alert?.tone, "amber");
  assert.equal(alert?.title, "Orchestrator hasn't polled for 3m — it may be blocked");
  assert.equal(alert?.detail, `last poll stamped at ${formatClock(lastPollAt)}; no role is scheduled until it resumes.`);
  assert.deepEqual(alert?.actions, [], "the alert offers no action");
});

// The GitHub close alert (team-alert-status.ts pushGithubCloseAlert): blue, no action, and one
// sentence per count: a fix waiting for a push, and an issue whose entries were all retired.
test("a fix waiting for a push raises a blue alert naming the repo; retired-only issues add a clause", () => {
  const waiting = buildStatusAlerts({
    snap: { ...base, githubClose: { repo: "o/r", waitingPush: 1, retiredOnly: 0 } },
    roles: [],
    now: fixedNow,
  });
  assert.equal(waiting.length, 1);
  assert.equal(waiting[0]?.key, "github-close");
  assert.equal(waiting[0]?.tone, "blue");
  assert.equal(waiting[0]?.title, "1 GitHub issue is fixed on main and closes when you push main to o/r");
  assert.deepEqual(waiting[0]?.actions, [], "the alert offers no action");

  const both = buildStatusAlerts({
    snap: { ...base, githubClose: { repo: "o/r", waitingPush: 1, retiredOnly: 1 } },
    roles: [],
    now: fixedNow,
  });
  assert.equal(
    both[0]?.title,
    "1 GitHub issue is fixed on main and closes when you push main to o/r · 1 mirrored issue's entries were all retired — close or re-file it on GitHub",
  );
});

test("no GitHub close figures raise no GitHub close alert", () => {
  assert.equal(
    buildStatusAlerts({ snap: base, roles: [], now: fixedNow }).some((a) => a.key === "github-close"),
    false,
  );
});

test("no stalled poll raises no poll-stall alert", () => {
  const alerts = buildStatusAlerts({ snap: base, roles: [], now: fixedNow });
  assert.equal(alerts.some((a) => a.key === "pollStalled"), false);
});

// The standing provider failure hold (team-alert-status.ts pushProviderHoldAlert): a provider
// storm holds every role on that provider, so an operator watching idle loops with no log open
// sees why nothing new starts there. Self-clearing by design — the hold lifts at its own
// deadline — so it informs (blue, no actions) rather than asking.
test("a standing provider failure hold raises one blue provider-hold alert; an empty hold raises none", () => {
  const now = Date.UTC(2026, 10, 21, 10, 0, 0);
  const [alert] = buildStatusAlerts({
    snap: { ...base, providerHolds: [{ provider: "deepinfra", until: now + 120_000, kind: "rate-limit" }] },
    roles: [],
    now,
  });
  assert.ok(alert, "a standing hold must raise the provider-hold alert");
  assert.equal(alert?.key, "provider-hold");
  assert.equal(alert?.tone, "blue");
  assert.equal(alert?.title, "Provider limit is holding new runs");
  assert.equal(
    alert?.detail,
    "deepinfra (rate-limit) until it re-opens in 2m. Runs in progress finish; roles on a held provider start no new runs until it re-opens.",
  );
  assert.deepEqual(alert?.actions, [], "self-clearing — it informs, not asks");

  // A second entry with no provider names pi's default backend; the title turns plural.
  const two = buildStatusAlerts({
    snap: {
      ...base,
      providerHolds: [
        { provider: "deepinfra", until: now + 120_000, kind: "rate-limit" },
        { until: now + 60_000, kind: "connection" },
      ],
    },
    roles: [],
    now,
  });
  const [pluralAlert] = two.filter((a) => a.key === "provider-hold");
  assert.equal(pluralAlert?.title, "Provider limits are holding new runs");
  assert.equal(
    pluralAlert?.detail,
    "deepinfra (rate-limit) until it re-opens in 2m; pi's default backend (connection) until it re-opens in 1m. Runs in progress finish; roles on a held provider start no new runs until it re-opens.",
  );

  // Absent or empty providerHolds raises none.
  assert.equal(
    buildStatusAlerts({ snap: base, roles: [], now: fixedNow }).some((a) => a.key === "provider-hold"),
    false,
  );
  assert.equal(
    buildStatusAlerts({ snap: { ...base, providerHolds: [] }, roles: [], now: fixedNow }).some(
      (a) => a.key === "provider-hold",
    ),
    false,
  );
});

// The GitHub issues alerts (plans/github-issues.md, part 3/5): the amber gh banner rides the
// status builder; the gray scan-failure and blue mirror banners follow the backlog alerts.
const ghSnap = (githubIssues: NonNullable<StatusSnapshot["githubIssues"]>) => ({ ...base, githubIssues });
const ghSummary = (over: Partial<NonNullable<StatusSnapshot["githubIssues"]>>) => ({
  repo: "acme/widgets",
  gh: "ok" as const,
  checkedAt: Date.UTC(2026, 10, 21, 10, 0, 0),
  unmirrored: 0,
  untrusted: 0,
  waitingPush: 0,
  mirrorLabel: "tumwater",
  upstreamClosed: 0,
  ...over,
});

test("an unauthenticated gh raises one amber github-gh alert with the doctor's sentence", () => {
  const alerts = buildStatusAlerts({ snap: ghSnap(ghSummary({ gh: "unauthenticated" })), roles: [], now: fixedNow });
  const [alert] = alerts.filter((a) => a.key === "github-gh");
  assert.equal(alerts.length, 1);
  assert.equal(alert?.tone, "amber");
  assert.equal(alert?.title, "Can't read GitHub issues for acme/widgets");
  assert.equal(
    alert?.detail,
    "gh is not logged in — run `gh auth login` so tumwater can read acme/widgets's issues, or set githubIssues.enabled to false",
  );
});

test("a missing gh raises the amber alert with the missing-gh sentence", () => {
  const [alert] = buildStatusAlerts({ snap: ghSnap(ghSummary({ gh: "missing" })), roles: [], now: fixedNow });
  assert.equal(alert?.key, "github-gh");
  assert.equal(
    alert?.detail,
    "gh is missing — install GitHub CLI (https://cli.github.com) so tumwater can read acme/widgets's issues, or set githubIssues.enabled to false",
  );
});

test("a healthy gh with nothing waiting raises none of the GitHub alerts", () => {
  const snap = ghSnap(ghSummary({}));
  assert.deepEqual(buildStatusAlerts({ snap, roles: [], now: fixedNow }), []);
  assert.deepEqual(buildGithubScanAlerts({ snap, now: Date.UTC(2026, 10, 21, 10, 5, 0) }), []);
});

test("two unmirrored and three untrusted issues name the configured label in one blue alert", () => {
  const alerts = buildGithubScanAlerts({ snap: ghSnap(ghSummary({ unmirrored: 2, untrusted: 3 })), now: 0 });
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0]?.key, "github-mirror");
  assert.equal(alerts[0]?.tone, "blue");
  // The banner's heading is the operator's first read of it; pin the exact title as the
  // sibling GitHub banners' titles are pinned (the failed-scan and upstream-close tests).
  assert.equal(alerts[0]?.title, "GitHub issues are waiting to be mirrored");
  assert.equal(
    alerts[0]?.detail,
    "2 open issues on acme/widgets are waiting for the director to mirror them · 3 from outside collaborators are not mirrored — add the label `tumwater` to let one in",
  );
});

test("a zero count drops its clause from the blue alert", () => {
  const [alert] = buildGithubScanAlerts({ snap: ghSnap(ghSummary({ unmirrored: 2, mirrorLabel: "ship-it" })), now: 0 });
  assert.equal(
    alert?.detail,
    "2 open issues on acme/widgets are waiting for the director to mirror them",
  );
  const [outside] = buildGithubScanAlerts({ snap: ghSnap(ghSummary({ untrusted: 1, mirrorLabel: "ship-it" })), now: 0 });
  assert.equal(
    outside?.detail,
    "1 from outside collaborators is not mirrored — add the label `ship-it` to let one in",
  );
});

test("a failed scan raises the gray error alert with its reason and age", () => {
  const now = Date.UTC(2026, 10, 21, 10, 5, 0);
  const [alert] = buildGithubScanAlerts({
    snap: ghSnap(ghSummary({ gh: "error", reason: "gh api failed: rate limit exceeded" })),
    now,
  });
  assert.equal(alert?.key, "github-error");
  assert.equal(alert?.tone, "gray");
  assert.equal(alert?.title, "Last GitHub issue scan failed");
  assert.ok(alert?.detail.startsWith("gh api failed: rate limit exceeded · checked "));
  assert.ok(alert?.detail.endsWith(" ago"));
});

const scanNow = Date.UTC(2026, 10, 21, 10, 0, 0);

// An old `checkedAt` raises no banner: the scan's age only says the team was not running, so a
// month-old ledger with no unmirrored or failed scan is quiet.
test("a month-old scan with nothing to mirror raises no scan banner", () => {
  const snap = ghSnap(ghSummary({ checkedAt: scanNow - 30 * 86_400_000 }));
  assert.deepEqual(buildGithubScanAlerts({ snap, now: scanNow }), []);
});

// The upstream-close count (INV-DG2): the mirror's one standing signal for issues GitHub closed
// upstream while the ledger held them open. Blue, and its detail is the doctor row's one sentence
// over the same count.
test("two upstream closes raise one blue github-upstream-closes banner with the doctor's sentence", () => {
  const alerts = buildGithubScanAlerts({ snap: ghSnap(ghSummary({ upstreamClosed: 2 })), now: scanNow });
  assert.equal(alerts.length, 1);
  const alert = alerts[0];
  assert.equal(alert?.key, "github-upstream-closes");
  assert.equal(alert?.tone, "blue");
  assert.equal(alert?.title, "GitHub issues closed upstream");
  assert.equal(alert?.detail, "2 open issues on acme/widgets were closed upstream while tumwater held them open");
  assert.deepEqual(alert?.actions, []);
});

test("one upstream close agrees with its count", () => {
  const [alert] = buildGithubScanAlerts({ snap: ghSnap(ghSummary({ upstreamClosed: 1 })), now: scanNow });
  assert.equal(alert?.detail, "1 open issue on acme/widgets was closed upstream while tumwater held it open");
});

test("a zero upstream-close count raises no banner and moves no other banner", () => {
  // The blue mirror banner and the upstream-close banner are separate arms at separate keys.
  const both = buildGithubScanAlerts({
    snap: ghSnap(ghSummary({ unmirrored: 1, upstreamClosed: 2 })),
    now: scanNow,
  });
  assert.deepEqual(both.map((a) => a.key), ["github-mirror", "github-upstream-closes"]);
  assert.deepEqual(
    buildGithubScanAlerts({ snap: ghSnap(ghSummary({ unmirrored: 1, upstreamClosed: 0 })), now: scanNow }).map((a) => a.key),
    ["github-mirror"],
  );
});

test("the upstream-close banner sits after every existing scan banner", () => {
  const snap = ghSnap(ghSummary({ gh: "error" as const, reason: "gh api failed", unmirrored: 1, untrusted: 1, upstreamClosed: 4 }));
  assert.deepEqual(
    buildGithubScanAlerts({ snap, now: scanNow }).map((a) => a.key),
    ["github-error", "github-mirror", "github-upstream-closes"],
  );
});

test("a failed pi seam with no provider or model names its check `pi default`, not the `?/?` key", () => {
  const [alert] = alertsFor([
    { pair: "?/?", label: "pi default", status: "failed", seams: ["feature"], reason: "no reply", failures: 1 },
  ]);
  assert.equal(alert?.title, "pi default failed its model check — runs on it wait");
  assert.match(alert?.detail ?? "", /^pi default \(feature\) /);
});

// The budget domain's second arm (src/ui/team-alert-status.ts's pushNoCapAlert): the
// spent-budget arm requires capUsd > 0 to reach, so a billable team with no cap — the state
// the README's "Set maxDailyCostUsd before you start" warning calls the money risk — raises
// the standing blue no-cap advisory instead, naming the day's spend and the remedy.

const budgetAlerts = (budget: Partial<StatusSnapshot["budget"]>) =>
  buildStatusAlerts({ snap: { ...base, budget: { ...base.budget, ...budget }, modelChecks: [] }, roles: [], now: fixedNow });

test("a billable team with no cap raises the blue no-cap advisory naming the spend and the remedy", () => {
  const [alert] = budgetAlerts({ free: false, capUsd: 0, spentUsd: 12.34 });
  assert.ok(alert, "the uncapped billable team must raise the advisory");
  assert.equal(alert.key, "no-cap");
  assert.equal(alert.tone, "blue", "a team uncapped by choice asks nothing — blue, not needs-you");
  assert.equal(alert.title, "No daily cost cap");
  assert.match(alert.detail, /\$12\.34 spent today/);
  assert.match(alert.detail, /no maxDailyCostUsd is set/);
  assert.match(alert.detail, /tumwater config set maxDailyCostUsd <n>/);
  assert.deepEqual(alert.actions, [{ label: "Set a cap", act: "budget" }]);
});

test("an all-free team and any capped team raise no no-cap alert", () => {
  // All-free: a cap it can never reach is not news; the badge reads · budget: n/a.
  assert.deepEqual(budgetAlerts({ free: true, capUsd: 0 }), []);
  // Capped, spend under it: the spent-budget arm's own territory, and nothing stands.
  assert.deepEqual(budgetAlerts({ free: false, capUsd: 10, spentUsd: 1 }), []);
  // Cap reached: the spent-budget arm raises its own alert and the no-cap advisory does not —
  // the two arms are mutually exclusive by construction (capUsd 0 versus capUsd > 0).
  const spent = budgetAlerts({ free: false, capUsd: 10, spentUsd: 10 });
  assert.equal(spent[0]?.key, "budget");
  assert.ok(spent.every((a) => a.key !== "no-cap"), "the arms never raise together");
});
