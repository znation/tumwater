// The Team view's stats tiles payload-to-render seam: the document handleReport actually
// serves for GET /api/report?days=1 (src/gui/gui-report-endpoints.ts, routed as GET /api/report
// in src/gui/gui-routes.ts) injected as the stats region's `today`, painted through the real
// browser render chain (the format, view-model and stats regions of the dashboard script) over
// a minimal status payload, and the painted panel checked against the seed's own figures. The
// tiles' report-side figures had one other pin — test/gui-client-payload.test.ts's statsScope
// injects a hand-built TODAY literal — so a one-sided rename of a totals field the tiles read
// left "Merged today", "Runs today" and "Failed today" degrading with every suite green; this
// join gives the served document a render-side contract at the three tile slots.
//
// One fixture repo seeds the whole file: today's event log (a changed feature run_end carrying
// its token and cost fields, an errored bugfix run_end, one merged commit, one merge_failed)
// plus PLANS.md/BUGS.md headings dated today. The expected values are seed constants, never
// read back from the served document at assert time — a payload-derived expectation goes
// tautological under field drops.

import test from "node:test";
import assert from "node:assert/strict";
import { initProject } from "../src/init/init.js";
import { handleReport } from "../src/gui/gui-report-endpoints.js";
import { eventsLogPath } from "../src/paths.js";
import { makeRepo, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { writeLogLines } from "./fixtures/log-fixtures.js";
import { dayKey, todayTs } from "./helpers/oracles.js";
import { captureJson } from "./fakes/fake-res.js";
import { clientScope, iconStub } from "./helpers/gui-client-scope.js";

// The seed's own figures — the two run_end lines' fields — so every expectation below derives
// from the inputs the log carries, never from what the handler printed.
const FEATURE_TOKENS = 500;
const FEATURE_COST_USD = 0.25;
const FEATURE_PROMPT_TOKENS = 1000;
const FEATURE_CACHE_READ_TOKENS = 250;
const FEATURE_PRE_EDIT_TOKENS = 100;
const FEATURE_NOTIONAL_COST_USD = 0.75;
const BUGFIX_TOKENS = 250;
const BUGFIX_COST_USD = 0.1;
// The seed's event counts: two run_end lines (one of them the error class), one merged event,
// one merge_failed — and, from the dated headings, one feature done and one bug fixed.
const RUNS = 2;
const COMMITS = 1;
const FAILED_RUNS = 1;
const MERGE_FAILED = 1;

interface Seed {
  repo: string;
}

let seedPromise: Promise<Seed> | null = null;

/** The one fixture repo the file shares: makeRepo + initProject, today's event log, and the
 * dated backlog headings the featuresDone/bugsFixed tallies read. */
function seededRepo(): Promise<Seed> {
  seedPromise ??= buildSeed();
  return seedPromise;
}

async function buildSeed(): Promise<Seed> {
  const repo = makeRepo();
  await initProject(repo, "team stats payload seam test");
  const today = dayKey(Date.now());
  const HOUR = 60 * 60 * 1000;
  writeLogLines(eventsLogPath(repo), [
    // Today's events: todayTs never lands before local midnight, so each sits inside the
    // days=1 window at any run time. The feature run_end carries the fields the Runs today
    // tile's sub reads (output/prompt tokens, the prompt shares, both cost figures); the
    // bugfix run_end is the error class the Failed today tile counts; the merged event is
    // the Merged today tile's commit (its feature role tiers the commit as work); the
    // merge_failed event is the Merged today sub's merge-failure count.
    { ts: todayTs(0.5 * HOUR), loop: "feature", type: "run_end", run: 2, result: "changed", tokens: FEATURE_TOKENS, costUsd: FEATURE_COST_USD, promptTokens: FEATURE_PROMPT_TOKENS, cacheReadTokens: FEATURE_CACHE_READ_TOKENS, preEditPromptTokens: FEATURE_PRE_EDIT_TOKENS, notionalCostUsd: FEATURE_NOTIONAL_COST_USD }, // retired-name-ok: legacy event field in a fixture
    { ts: todayTs(0.33 * HOUR), loop: "bugfix", type: "run_end", run: 3, result: "error", error: "pi exited 1", tokens: BUGFIX_TOKENS, costUsd: BUGFIX_COST_USD }, // retired-name-ok: legacy event field in a fixture
    { ts: todayTs(0.17 * HOUR), loop: "feature", type: "merged", commit: "abc1234", summary: "x" }, // retired-name-ok: legacy event field in a fixture
    { ts: todayTs(0.08 * HOUR), loop: "feature", type: "merge_failed", commit: "def5678", result: "review_rejected" }, // retired-name-ok: legacy event field in a fixture
  ]);
  // Dated headings dated today: one feature done and one bug fixed inside the days=1 window.
  writeBacklogFile(repo, "PLANS.md", [
    { heading: "## Done", body: `### Ship the seam (planned ${today}, done ${today})` },
  ]);
  writeBacklogFile(repo, "BUGS.md", [
    { heading: "## Fixed", body: `### Heal the flake (found by qa ${today}, fixed ${today})` },
  ]);
  return { repo };
}

/** Serve the day document through the real handler and a fake res, asserting it answered 200 —
 * the sibling report seam's serveReport pattern over the days=1 query the Team view fetches. */
async function serveDayReport(root: string): Promise<unknown> {
  const { captured, data } = await captureJson((res) => handleReport(new URLSearchParams("days=1"), res, root));
  assert.equal(captured.status, 200, "days=1 serves 200");
  return data;
}

/** The stats region's scope — the sibling payload test's chain: the format, view-model and
 * stats regions with the today/paintPanel/icon stand-ins — over one served document. */
function statsScope(today: unknown) {
  const panels: Record<string, string> = {};
  const scope = clientScope<{ renderStats(d: object): void }>(["format", "view-model", "stats"], ["renderStats"], {
    today,
    paintPanel: (id: string, html: string) => { panels[id] = html; },
    icon: iconStub,
  });
  return { scope, panels };
}

// The minimal status payload renderStats reads beside the report document: two phase-labelled
// roles (one of them live), a running team, and one entry each in the three backlog lists —
// the In flight and Backlog tiles are the statusPayload entry's pins, not this file's; they
// ride here so renderStats runs against a complete payload.
const STATUS = {
  roles: [
    { role: "feature", phase: "working feature" },
    { role: "bugfix", phase: "sleeping" },
  ],
  running: true,
  plans: [{ title: "a plan" }],
  bugs: [{ title: "a bug" }],
  questions: [{ title: "a question" }],
};

test("GET /api/report?days=1 serves the seeded repo's today totals", async () => {
  const seed = await seededRepo();
  const doc = await serveDayReport(seed.repo);
  const totals = (doc as { totals: Record<string, unknown> }).totals;
  // The merged event's commit (its feature role tiers it work), the run_end lines' runs and
  // token sums, the errored run's failed count, the merge_failed event's count, and the dated
  // headings' featuresDone/bugsFixed — plus the prompt-side and notional fields the Runs
  // today tile reads. (costUsd is the one figure not asserted here: the two seed costs sum
  // in float, and the painted "$0.35" below pins the figure the tile shows.)
  assert.equal(totals.commits, COMMITS);
  assert.equal(totals.workCommits, COMMITS);
  assert.equal(totals.maintenanceCommits, 0);
  assert.equal(totals.runs, RUNS);
  assert.equal(totals.tokensOut, FEATURE_TOKENS + BUGFIX_TOKENS);
  assert.equal(totals.promptTokens, FEATURE_PROMPT_TOKENS);
  assert.equal(totals.cacheReadTokens, FEATURE_CACHE_READ_TOKENS);
  assert.equal(totals.preEditPromptTokens, FEATURE_PRE_EDIT_TOKENS);
  assert.equal(totals.failedRuns, FAILED_RUNS);
  assert.equal(totals.mergeFailed, MERGE_FAILED);
  assert.equal(totals.notionalCostUsd, FEATURE_NOTIONAL_COST_USD);
  assert.equal(totals.featuresDone, 1);
  assert.equal(totals.bugsFixed, 1);
});

test("the Team view's three report-driven tiles carry the served document's figures", async () => {
  const seed = await seededRepo();
  const doc = await serveDayReport(seed.repo);
  const { scope, panels } = statsScope(doc);
  scope.renderStats(STATUS);
  const html = panels["stats"] ?? "";
  // Merged today: the served commits at agree() wording (the one merged event), and the sub
  // the served featuresDone/bugsFixed counts, the work/maintenance split (the merged event's
  // feature role tiers the commit as work) and the merge-failure suffix (the one
  // merge_failed event).
  assert.ok(
    html.includes(
      "<span class='stat-value'>1 <small>commit</small></span>" +
        "<span class='stat-sub'>1 feature done · 1 bug fixed · 1 work / 0 maintenance · 1 merge failure</span>",
    ),
    "Merged today carries the served commits, counts, split and merge-failure suffix",
  );
  // Runs today: the served runs at agree() wording, and the sub the served output tokens
  // (500 + 250), the prompt tokens with their cached/pre-edit shares (25% of 1000 cached,
  // 10% pre-edit) and both cost figures ($0.25 + $0.10 spent, $0.75 estimated).
  assert.ok(
    html.includes(
      "<span class='stat-value'>2 <small>runs</small></span>" +
        "<span class='stat-sub'>750 output tokens · 1000 prompt tokens (25% cached · 10% pre-edit) · $0.35 · $0.75 estimated</span>",
    ),
    "Runs today carries the served runs, tokens, shares and costs",
  );
  // Failed today: the served failed count at agree() wording (the one errored run_end), and
  // the percent-of-runs sub (1 failed of the 2 served runs).
  assert.ok(
    html.includes(
      "<span class='stat-value'>1 <small>failed run</small></span><span class='stat-sub'>50% of runs</span>",
    ),
    "Failed today carries the served failed count and its share of runs",
  );
});

test("the stats tiles fall back to their counting arms when the served totals are missing", async () => {
  // The degradation the join guards against, pinned at its source: with no totals on the
  // served document, the three report-driven tiles paint their "—"/"counting…" arms while
  // the status-side tiles still paint from the payload. A served document that drops or
  // renames the totals group reddens this arm and the figure assertions above through it.
  const { scope, panels } = statsScope({});
  scope.renderStats(STATUS);
  const html = panels["stats"] ?? "";
  assert.equal(html.split("counting…").length - 1, 3, "all three report tiles fall back");
  assert.ok(html.includes("In flight</span>"), "the status-side tiles still paint");
  assert.ok(html.includes("Backlog</span>"), "the backlog tile still paints");
});
