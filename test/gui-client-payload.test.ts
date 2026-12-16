// The dashboard's payload-to-render seam: the real statusPayload output (src/ui/status-payload.ts)
// fed into the six browser render regions the gui-client-*.test.ts files exercise one by one with
// hand-built literals — sidebar, alerts, stats, roles-table, backlog and activity — through
// clientScope with the same fake-DOM stand-ins those files build. Every assertion expects a value
// the seed wrote into the fixture repo (a role's phase family, the build's commits-behind count,
// an alert's title, a backlog title, an event's message), never a value read back from the
// payload object at assert time: renaming or dropping the payload field a region reads leaves
// the region rendering undefined where the assertion expects the seeded value, so the drift
// reddens this file instead of silently degrading the page (boot's render try/catch would only
// log "tumwater: render failed" and keep the last good frame).

import test from "node:test";
import assert from "node:assert/strict";
import { clientScope, iconStub, noopMarkActive, noopStore, sidebarScope } from "./helpers/gui-client-scope.js";
import { statusPayload } from "../src/ui/status-payload.js";
import { initProject } from "../src/init/init.js";
import { freshRunnerState, saveRunnerState } from "../src/runner/runner-state.js";
import { orchestratorStatePath } from "../src/paths.js";
import { todayStamp } from "../src/budget/budget.js";
import { makeRepo, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { roleEvent, writeEvents, writeMarker } from "./fixtures/log-fixtures.js";

// The seed's fixed figures. Each assertion below expects one of these — the seed's own inputs —
// so a payload field the regions read can never satisfy it by disappearing.
const BUILD_SHA = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
const BUILD_SHA_SHORT = "a1b2c3d4"; // the same stamp's shortSha, the version row's label
const AHEAD_COMMITS = 3;
const FREE_GB = 12.5;
const RECLAIM_GB = 30;
const PERMITS_IN_USE = 2;
const PERMITS_LIMIT = 8;
const FEATURE_RUNS = 7;
const FEATURE_COMMITS = 3;
const FEATURE_TODAY_USD = 0.5;
const FEATURE_TOTAL_USD = 2.5;
const MERGE_COMMIT = "a".repeat(40);
const MERGE_SUMMARY = "Ship the widget";
const RUN_SUMMARY = "Built it";
const WARN_MESSAGE = "disk pressure";
const PLAN_TITLE = "Feed real status output into the render regions (planned 2026-12-15 by the plan role)";
const PLAN_CLEAN = "Feed real status output into the render regions";
const BUG_TITLE = "Fix the flaky widget (found by the qa role 2026-12-14)";
const BUG_CLEAN = "Fix the flaky widget";
const QUESTION_TITLE = "Which surface should own the badge? (asked by the qa role)";
const QUESTION_CLEAN = "Which surface should own the badge?";
// The /api/report?days=1 document the stats region reads beside the payload (a separate
// endpoint, injected here like the sibling statsScope does).
const TODAY = {
  totals: {
    commits: 4, featuresDone: 2, bugsFixed: 1, workCommits: 2, maintenanceCommits: 2,
    runs: 3, tokensOut: 1500, promptTokens: 0, costUsd: 0.75, failedRuns: 1, mergeFailed: 0,
  },
};

interface Payload {
  project: string;
  pid: number;
  alerts: Array<{ key: string; tone: string; title: string; detail?: string }>;
  roles: Array<{ role: string; phase: string }>;
  eventItems: Array<{ ts: number; source: string; type: string; result?: string; message: string }>;
}

interface Seed { repo: string; d: Payload }

/** One fixture repo the whole file shares: a live team (the marker's pid is this process), a
 * running feature with tallies, a sleeping bugfix, an idle clean, a due plan and the exempt
 * director; a stale build, a below-threshold disk and a published permit pool on the marker;
 * one open question, one planned and one done plan, one open and one fixed bug; and five
 * events of distinct kinds. */
async function seedRepo(): Promise<Seed> {
  const repo = makeRepo();
  await initProject(repo, "gui client payload seam");
  const now = Date.now();
  const pid = process.pid;
  writeMarker(orchestratorStatePath(repo), {
    pid,
    startedAt: now - 600_000,
    roles: ["feature", "bugfix", "plan", "clean", "director"],
    build: { sha: BUILD_SHA, builtAt: now - 3_600_000, stale: true, aheadCommits: AHEAD_COMMITS },
    disk: { freeGB: FREE_GB, holdGB: 20, reclaimGB: RECLAIM_GB, held: false },
    permits: { inUse: PERMITS_IN_USE, limit: PERMITS_LIMIT, reserve: 0 },
  });
  const feature = freshRunnerState("feature");
  feature.running = true;
  feature.runs = FEATURE_RUNS;
  feature.commits = FEATURE_COMMITS;
  feature.totalCostUsd = FEATURE_TOTAL_USD;
  feature.dayStamp = todayStamp();
  feature.dayCostUsd = FEATURE_TODAY_USD;
  saveRunnerState(repo, feature);
  const bugfix = freshRunnerState("bugfix");
  bugfix.nextRunAt = now + 3_600_000;
  saveRunnerState(repo, bugfix);
  const clean = freshRunnerState("clean");
  clean.skipReason = "no-free-entry";
  saveRunnerState(repo, clean);
  writeBacklogFile(repo, "PLANS.md", [
    { heading: "## Planned", body: `### ${PLAN_TITLE}\n\nBody.` },
    { heading: "## Done", body: "### Shipped the old thing (done 2026-12-01 by the feature role)\n\nBody." },
  ]);
  writeBacklogFile(repo, "BUGS.md", [
    { heading: "## Open", body: `### ${BUG_TITLE}\n\nBody.` },
    { heading: "## Fixed", body: "### Fixed the old widget (fixed 2026-12-01 by the bugfix role)\n\nBody." },
  ]);
  writeBacklogFile(repo, "QUESTIONS.md", [
    { heading: "## Open", body: `### ${QUESTION_TITLE}\n\nBody.` },
  ]);
  writeEvents(repo, [
    roleEvent(now - 500_000, "bugfix", { type: "merged", commit: MERGE_COMMIT, summary: MERGE_SUMMARY }),
    roleEvent(now - 400_000, "qa", { type: "question_posted" }),
    roleEvent(now - 300_000, "feature", { type: "run_end", run: FEATURE_RUNS, result: "changed", summary: RUN_SUMMARY }),
    roleEvent(now - 200_000, "ci", { type: "build_check", scope: "merge", script: "test", status: "failed" }),
    { ts: now - 100_000, source: "harness", type: "warning", message: WARN_MESSAGE },
  ]);
  const d = (await statusPayload(repo, now)) as unknown as Payload;
  return { repo, d };
}

// One seed for the whole file: node:test runs a file's tests in order, and the payload is read
// only — each region's scope keeps its own state.
let seam: Promise<Seed> | null = null;
function seeded(): Promise<Seed> {
  return (seam ??= seedRepo());
}

test("the sidebar region paints the payload's running, build, disk and permit rows", async () => {
  const { d } = await seeded();
  const { renderSidebar, panels } = sidebarScope();
  renderSidebar(d);
  const rows = panels["statuschips"] ?? "";
  // The running row reads d.running and d.pid.
  assert.ok(rows.includes(">Running</div>"), "the running row's text");
  // The pid is the seed's own input (process.pid, written into the marker) — not a read of
  // d.pid, which the region concatenates unguarded: a payload that dropped or renamed `pid`
  // would render "pid undefined" and a d.pid-derived expectation would agree with it, keeping
  // the drift green.
  assert.ok(rows.includes("Orchestrator running as pid " + process.pid), "the running row's title carries the seeded pid");
  // The version row reads d.build.stale/aheadCommits and d.buildLabel: the stale build's
  // refresh icon IS the restart button, and the row names the commits-behind count.
  assert.ok(rows.includes("Version <span class='mono'>" + BUILD_SHA_SHORT + "</span>"), "the version label");
  assert.ok(rows.includes(AHEAD_COMMITS + " commits behind"), "the commits-behind count from d.build.aheadCommits");
  assert.ok(rows.includes("data-act='restart'"), "the stale build's restart button");
  // The disk row reads d.diskBadge and d.disk.reclaimGB (the below-threshold, not-held branch).
  assert.ok(rows.includes("Disk " + FREE_GB + " GB free"), "the disk row's upcased badge label");
  assert.ok(rows.includes("Free space is below the " + RECLAIM_GB + " GB reclaim threshold"), "the disk row's title");
  assert.ok(rows.includes("data-act='reclaim'"), "the low disk row's reclaim button");
  // The permit row reads d.permitsBadge (the row upcases nothing — the badge's own wording).
  assert.ok(rows.includes("running " + PERMITS_IN_USE + " of " + PERMITS_LIMIT), "the permit row");
});

// The alerts region's fake DOM: the sibling alertsScope's element stand-in, with one memoized
// stub per queried class so the title/detail text renderAlerts writes is readable by the test.
interface QStub { textContent: string; hidden: boolean }
interface FakeEl {
  dataset: Record<string, string>;
  className: string;
  innerHTML: string;
  textContent: string;
  hidden: boolean;
  title: string;
  _shell?: string;
  _q: Record<string, QStub>;
  parent: FakeEl | null;
  children: FakeEl[];
  appendChild(c: FakeEl): void;
  insertBefore(c: FakeEl, ref: FakeEl | null): void;
  remove(): void;
  querySelector(sel: string): FakeEl | QStub | null;
}

function fakeEl(): FakeEl {
  const el: FakeEl = {
    dataset: {}, className: "", innerHTML: "", textContent: "", hidden: false, title: "",
    _q: {}, parent: null, children: [],
    appendChild(c) { c.parent = el; el.children.push(c); },
    insertBefore(c, ref) {
      c.parent = el;
      if (!ref) { el.children.push(c); return; }
      const i = el.children.indexOf(ref);
      if (i < 0) el.children.push(c); else el.children.splice(i, 0, c);
    },
    remove() {
      if (el.parent) {
        const i = el.parent.children.indexOf(el);
        if (i >= 0) el.parent.children.splice(i, 1);
        el.parent = null;
      }
    },
    querySelector(sel) {
      const key = /^\[data-key='([^']+)'\]$/.exec(sel);
      if (key) return el.children.find((c) => c.dataset.key === key[1]) || null;
      if (sel.startsWith(".")) return (el._q[sel.slice(1)] ??= { textContent: "", hidden: false });
      return null;
    },
  };
  return el;
}

function alertsScope() {
  const box = fakeEl();
  const badge = fakeEl();
  const els: Record<string, FakeEl> = { alerts: box, navbadge: badge };
  const doc = { title: "", createElement: () => fakeEl() };
  // The real view-model region supplies pageAlerts/needsYou/ALERT_ICONS — the payload's own
  // alerts list is what the band paints, not a test stub of it.
  const renderAlerts = clientScope<{ renderAlerts: (d: unknown) => void }>(
    ["format", "restart-button", "view-model", "alerts"],
    ["renderAlerts"],
    { offline: false, icon: iconStub, $: (id: string) => els[id], document: doc },
  ).renderAlerts;
  return { renderAlerts, box, badge, doc };
}

test("the alerts region paints one element per payload alert, keyed by its key", async () => {
  const { d } = await seeded();
  const { renderAlerts, box, badge, doc } = alertsScope();
  renderAlerts(d);
  // The seed stands two alert conditions: the fresh project's undeclared build check and the
  // open question. The band adds its doctor-band control on top.
  assert.deepEqual(box.children.map((c) => c.dataset.key), ["no-check", "questions", "doctor-band"]);
  const noCheck = box.children[0]!;
  assert.equal(noCheck.className, "alert t-blue", "the tone rides the payload alert's own tone");
  assert.equal((noCheck.querySelector(".alert-title") as QStub).textContent, "Declaring a build check");
  const noCheckDetail = noCheck.querySelector(".alert-detail") as QStub;
  assert.equal(noCheckDetail.hidden, false);
  assert.ok(noCheckDetail.textContent.includes("none declared yet"), "the detail carries the payload's own text");
  const questions = box.children[1]!;
  assert.equal(questions.className, "alert t-indigo");
  assert.equal((questions.querySelector(".alert-title") as QStub).textContent, "1 question needs your answer");
  // The detail lists the payload's question title with its stamp stripped.
  assert.equal((questions.querySelector(".alert-detail") as QStub).textContent, QUESTION_CLEAN);
  const doctor = box.children[2]!;
  assert.ok(doctor.innerHTML.includes("Open Health check"), "the band's settings control");
  // The nav badge counts the alerts that need the operator: the indigo question only.
  assert.equal(badge.hidden, false);
  assert.equal(badge.textContent, "1");
  assert.equal(badge.title, "1 thing needs you");
  assert.equal(doc.title, "(1) " + d.project + " · tumwater", "the document title carries the payload's project");
});

function statsScope(today: unknown) {
  const panels: Record<string, string> = {};
  const scope = clientScope<{ renderStats(d: object): void }>(["format", "view-model", "stats"], ["renderStats"], {
    today,
    paintPanel: (id: string, html: string) => { panels[id] = html; },
    icon: iconStub,
  });
  return { scope, panels };
}

test("the stats region's tiles carry the payload's role and backlog figures", async () => {
  const { d } = await seeded();
  const { scope, panels } = statsScope(TODAY);
  scope.renderStats(d);
  const html = panels["stats"] ?? "";
  // In flight: the one seeded running role, counted from d.roles' phase labels.
  assert.ok(html.includes("In flight</span><span class='stat-value'>1 <small>of "), "the live count leads the tile");
  assert.ok(html.includes(">1 working</span>"), "the subtitle names the seeded running role's kind");
  // Backlog: the payload's plans, bugs and questions counts.
  assert.ok(html.includes("2 <small>open</small>"), "the open plans + bugs total");
  assert.ok(html.includes("2 ready · 1 plan · 1 bug · 1 question"), "the ready split from the payload's lists");
  // The today tiles from the injected report document.
  assert.ok(html.includes("4 <small>commits</small>"), "merged today");
  assert.ok(html.includes("2 features done · 1 bug fixed · 2 work / 2 maintenance"), "the split sub-line");
  assert.ok(html.includes("3 <small>runs</small>"), "runs today");
  assert.ok(html.includes("1500 output tokens · $0.75"), "the usage sub-line");
  assert.ok(html.includes("1 <small>failed run</small>"), "failed today");
  assert.ok(html.includes("33% of runs"), "the failed share of runs");
});

interface PhaseInfo { key: string; label: string; tone: string; live: boolean; detail: string }
interface RoleRow { key: string; cls: string; group?: boolean; role?: string; cells: string[] }

function rolesScope() {
  // The sibling roles-table scope's stand-ins: the drawer's pill and merge summary, the row
  // menu state, and the pause choices the region's buttons render from.
  return clientScope<{ roleTableRows(d: object, needle: string, selected: string | null): RoleRow[] }>(
    ["format", "labels", "view-model", "roles-table"], ["roleTableRows"], {
      icon: iconStub,
      pill: (info: PhaseInfo) => "<span class='pill t-" + info.tone + "'>" + info.label + "</span>",
      mergeSummary: (dd: { merge?: Record<string, string> }, role: string) => dd.merge?.[role] || "",
      abortConfirming: (role: string) => role === "confirming",
      rolePauseMenuOpen: (role: string) => role === "choosing",
      ROLE_PAUSE_CHOICES: [[1800, "30m"], [3600, "1h"], [7200, "2h"], [28800, "8h"], [0, "standing"]],
    });
}

test("the roles-table region paints one row per payload role with its phase pill", async () => {
  const { d } = await seeded();
  const { roleTableRows } = rolesScope();
  const rows = roleTableRows(d, "", null);
  const roleRows = rows.filter((r) => !r.group);
  // One row per payload role, each keyed by its own role id — the per-role assertions below are
  // the drop guard: a renamed `roles` field leaves the table empty and fails them.
  assert.equal(roleRows.length, d.roles.length);
  assert.equal(new Set(roleRows.map((r) => r.role)).size, roleRows.length, "no duplicate role rows");
  // The pill label each seeded phase computes: working → Working, sleeping → Sleeping,
  // idle → Idle, due → Due, and the exempt director's own label → Ready.
  const expected: Array<[string, string]> = [
    ["feature", "Working"],
    ["bugfix", "Sleeping"],
    ["clean", "Idle"],
    ["plan", "Due"],
    ["director", "Ready"],
  ];
  for (const [role, label] of expected) {
    const row = roleRows.find((r) => r.role === role);
    assert.ok(row, `a row for the seeded ${role}`);
    assert.ok(row!.cells[1]!.includes("'>" + label + "</span>"), `${role}'s pill carries its phase label`);
  }
  // The working row's status cell is exactly its pill — a live role's detail is empty.
  const feature = roleRows.find((r) => r.role === "feature")!;
  assert.equal(feature.cells[1]!, "<span class='pill t-blue'>Working</span>");
  // The name cell's sub-line reads the payload's commits/runs tallies and merge stamp.
  assert.ok(feature.cells[0]!.includes(FEATURE_COMMITS + " commits · " + FEATURE_RUNS + " runs · merged never"));
  assert.ok(feature.cells[0]!.includes("data-open='feature'"), "the row's role button");
  // The activity cell: a working role with no current work shows the starting-up placeholder.
  assert.ok(feature.cells[2]!.includes("Starting up…"));
  // The spend cell reads todayUsd and costUsd.
  assert.equal(feature.cells[3]!, "<div>$" + FEATURE_TODAY_USD.toFixed(2) + "</div><div class='sub'>$" +
    FEATURE_TOTAL_USD.toFixed(2) + " total</div>");
  // The group headers count the payload's roles: the one live role sits in In progress, the
  // resting roster in Idle.
  const inProgress = rows.find((r) => r.group && r.cells[0]!.startsWith("In progress"));
  assert.ok(inProgress, "the In progress group header");
  assert.ok(inProgress!.cells[0]!.includes(">1</span>"), "one live role in the group's badge");
  const idle = rows.find((r) => r.group && r.cells[0]!.startsWith("Idle"));
  assert.ok(idle, "the Idle group header");
  assert.ok(idle!.cells[0]!.includes(">" + (roleRows.length - 1) + "</span>"), "the resting roster's badge");
});

// The sibling backlog scope's stand-ins (test/gui-client-team.test.ts's backlogScope), copied:
// the tabs' state variables bound as free variables, a recording paintPanel, and the element
// record the Ready/Held toggles and Role picker write to.
function backlogScope(backlogTab: string, extra: Record<string, unknown> = {}) {
  const panels: Record<string, string> = {};
  const getJsonPaths: string[] = [];
  const els: Record<string, { checked?: boolean; hidden?: boolean; value?: string; innerHTML?: string; addEventListener?: () => void }> = {};
  const scope = clientScope<{
    renderBacklog(d: object): void;
    setBacklogTab(tab: string): void;
  }>(["format", "labels", "view-model", "backlog"], ["renderBacklog", "setBacklogTab"], {
    backlogTab,
    backlogGrep: "",
    backlogRole: "",
    backlogReady: false,
    backlogHeld: false,
    backlogBodyHits: null,
    getJson: async (p: string) => { getJsonPaths.push(p); return {}; },
    paintPanel: (id: string, html: string) => { panels[id] = html; },
    icon: iconStub,
    openEntryKey: () => null,
    store: noopStore,
    lastStatus: undefined,
    $: (id: string) => (els[id] ||= { addEventListener: () => {} }),
    ...extra,
  });
  return { scope, panels, getJsonPaths, els };
}

test("the backlog region's tabs carry the payload's plans, bugs and questions", async () => {
  const { d } = await seeded();
  const { scope, panels } = backlogScope("plans");
  scope.renderBacklog(d);
  // The tab badges count the payload's own lists.
  const tabs = panels["backlogtabs"] ?? "";
  assert.ok(tabs.includes(">Plans<span class='badge'>1</span>"), "the plans tab badge");
  assert.ok(tabs.includes(">Bugs<span class='badge'>1</span>"), "the bugs tab badge");
  assert.ok(tabs.includes(">Questions<span class='badge t-indigo'>1</span>"), "the questions tab badge");
  assert.ok(tabs.includes(">Inbox<span class='badge'>0</span>"), "the empty inbox badge");
  // The Plans tab: the payload's plan title, its stamp split into the meta line, and the row
  // addressed by tab and index.
  let html = panels["backlog"] ?? "";
  assert.ok(html.includes(">" + PLAN_CLEAN + "</span>"), "the plan's cleaned title");
  assert.ok(html.includes("planned 2026-12-15 by the plan role"), "the stamp meta line");
  assert.ok(html.includes("data-file='plans' data-index='0'"), "the row's drawer address");
  // The Bugs tab: the payload's open bug, cleaned and meta-split the same way. (setBacklogTab
  // repaints from the scope's lastStatus, which this seed-less scope binds undefined — the
  // explicit renderBacklog(d) below is the repaint.)
  scope.setBacklogTab("bugs");
  scope.renderBacklog(d);
  html = panels["backlog"] ?? "";
  assert.ok(html.includes(">" + BUG_CLEAN + "</span>"), "the bug's cleaned title");
  assert.ok(html.includes("found by the qa role 2026-12-14"), "the bug's stamp meta line");
  assert.ok(html.includes("data-file='bugs' data-index='0'"), "the bug row's address");
  // The Questions tab: the payload's open question.
  scope.setBacklogTab("questions");
  scope.renderBacklog(d);
  html = panels["backlog"] ?? "";
  assert.ok(html.includes(">" + QUESTION_CLEAN + "</span>"), "the question's cleaned title");
  assert.ok(html.includes("asked by the qa role"), "the question's asker meta line");
});

// The sibling feed scope's stand-ins (test/gui-client-team.test.ts's feedScope), copied: the
// filter state recalled from storage, the element record, and the no-network getJson default.
function feedScope(recalled: Record<string, string> = {}, extra: Record<string, unknown> = {}) {
  const panels: Record<string, string> = {};
  const stores: Record<string, string> = {};
  const listeners: Record<string, ((ev: unknown) => void)[]> = {};
  const els: Record<string, { value: string; innerHTML: string; children: unknown[]; style: { display: string }; disabled: boolean; addEventListener: (type: string, fn: (ev: unknown) => void) => void }> = {};
  const $ = (id: string) => (els[id] ||= {
    value: "", innerHTML: "", children: [], style: { display: "" }, disabled: false,
    addEventListener: (type: string, fn: (ev: unknown) => void) => { (listeners[id + ":" + type] ||= []).push(fn); },
  });
  const scope = clientScope<{ renderFeed(d: object): void }>(
    ["format", "labels", "view-model", "click-delegate", "activity", "report-role", "err-message"],
    ["renderFeed"],
    {
      recall: (key: string) => recalled[key] ?? null,
      store: (key: string, value: string) => { stores[key] = String(value); },
      paintPanel: (id: string, html: string) => { panels[id] = html; },
      markActive: noopMarkActive,
      icon: iconStub,
      lastStatus: undefined,
      getJson: async () => ({ events: [] }),
      pollSignal: () => ({}),
      $,
      ...extra,
    },
  );
  return { scope, panels, stores, els };
}

test("the activity region paints one feed row per payload eventItem", async () => {
  const { d } = await seeded();
  // The All choice keeps every event kind; the carried window paints without a server search.
  const { scope, panels } = feedScope({ feed: "all" });
  scope.renderFeed(d);
  const html = panels["feed"] ?? "";
  // One row per payload eventItem, newest first: the warning's ts is the newest, the merge's
  // the oldest, and the rows appear in that order (the row order keyed on the source buttons —
  // the tally chips' labels share wording with the rows' messages).
  assert.equal((html.match(/class='feed-item/g) || []).length, d.eventItems.length);
  assert.ok(html.indexOf(WARN_MESSAGE) < html.indexOf("data-open='ci'"), "the warning paints above the check");
  assert.ok(html.indexOf("data-open='ci'") < html.indexOf("data-open='feature'"), "the check paints above the run");
  assert.ok(html.indexOf("data-open='feature'") < html.indexOf("data-open='qa'"), "the run paints above the question");
  assert.ok(html.indexOf("data-open='qa'") < html.indexOf("data-open='bugfix'"), "the question paints above the merge");
  // Each row's message and source button read the payload item's own fields; the harness
  // source is not a team role, so its row carries no open button.
  assert.ok(html.includes("data-open='bugfix'"), "the merge row's source button");
  assert.ok(html.includes("data-open='qa'"), "the question row's source button");
  assert.ok(html.includes("data-open='feature'"), "the run row's source button");
  assert.ok(html.includes("data-open='ci'"), "the check row's source button");
  assert.ok(!html.includes("data-open='tumwater'"), "the harness source is not a role button");
  // The tally chips count the payload's event types.
  assert.ok(html.includes("1 × merged"), "the merged chip");
  assert.ok(html.includes("1 × check ran"), "the build_check chip");
  assert.ok(html.includes("1 × run finished"), "the run_end chip");
  assert.ok(html.includes("1 × question posted"), "the question_posted chip");
  assert.ok(html.includes("1 × warning"), "the warning chip");
});
