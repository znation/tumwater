// Pins docs/cli.md's "Audit" table row's `tumwater report` day/team-form model-qualified
// tally claims — `Runs by model`, `Failed runs by model`, `Tokens by model`, `Prompt tokens
// by model` (with its clamped cache-share and before-first-edit parenthetical), `Cost by
// model`/`Estimated by model`, `Cut-off runs by model`, `Self-check reverted runs by model`,
// `Compactions by model` and `Checkpoint compactions by model` — plus the `**Totals:**`
// line's merge-run inclusion, its prompt-token pair and its failed-run cell, and the
// `--json` totals fields those cells read, to the code that emits them, so a changed model
// label, ranking, clamp, zero-means-absent rule, totals-cell placement or json field breaks
// a named case instead of silently stale-ing the doc. Part 5/6 of the Audit row pin — the
// siblings take the row's invocation and check list, the doctor repair flags, the
// usage-and-cost core, the outcome tallies, and the scoped/windowed forms in their own
// files.
// Measured 2026-12-13 against: cmdReport's day/`--since` dispatch in src/report/report.ts
// over renderReportMarkdown/pushReportProviderLines/pushPresentRankedLine/
// pushPresentPromptTokensLine/promptTokensLine/pushCostAndNotionalLines/pushReportSummary/
// totalsLine/promptTokenCaveat/mergeShareLine in src/report/report-render.ts and
// renderSinceReportMarkdown/pushSinceSummary in src/report/report-since-render.ts (the
// labels, the team-only gates, the zero-means-absent vs always-print rules, the totals
// line's cell order and the cost pair's ranked-amount rule); foldRunStarted (the
// run_start-named `Runs by model` tally), foldRunModelAttribution/foldRunOutcomes/
// foldRunUsage/promptCacheFor/foldMergeOutcome/foldUsageEvent in
// src/report/report-usage-fold.ts (the model attribution of each run_end figure, the
// error-class rule via OUTCOME_CLASS in src/failure/failure-time-spend.ts, and the
// per-event prompt/cache/pre-edit clamp); applyRunStartModel/runStartModel/eventRole/
// eventUsage in src/events/event-read.ts (the `${source}#${run}` pairing and the
// run_start `model` selector); foldEventInto/foldWindowEvents/applyRoleDay in
// src/report/report-fold.ts (the day window's runModels map and the scoped base-role
// narrowing); collectReport/foldSeriesTotals/foldRunAndCommitCounts in
// src/report/report-data.ts and collectReportSince/sinceScopedTotals/foldSinceWindow in
// src/report/report-since-data.ts (the totals' promptTokens/cacheReadTokens/
// preEditPromptTokens/failedRuns fields, only when positive, each share clamped to the
// prompt total); the report shapes in src/report/report-types.ts; compactTokens/
// wholePercent/usd in src/text/format.ts and plural in src/text/phrases.ts (the display
// forms the assertions derive). The fixtures are test/fixtures/log-fixtures.ts's
// writeEvents seeds into the repos test/fixtures/repo-fixtures.ts's makeRepo builds. Every
// expected value is derived from the fixture's own events or the row text, never from the
// emitter's own output. The writer-side rules these lines read are already pinned without
// the doc by test/report-cli.test.ts, test/report-data.test.ts and the since-side
// zero-means-absent pins in test/report.test.ts (and the pi-only checkpoint origin by
// test/pi-parser.test.ts: the claude parser names no origin, so a claude compaction never
// carries `checkpointCompactions`); this file pins the doc's claims about the same
// emitters. Tests only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import { cmdReport } from "../src/report/report.js";
import { runInCliIo, type CliIo } from "../src/terminal.js";
import { writeEvents } from "./fixtures/log-fixtures.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { cliDocRowText, quotedClaim } from "./helpers/doc-claims.js";
import { todayTs, HOUR } from "./helpers/oracles.js";

const MIN = 60_000;

/** The "Audit" table row with its whitespace collapsed — every claim below reads it. */
function auditRow(): string {
  return cliDocRowText("Audit");
}

/** Drive cmdReport inside a runInCliIo capture: the stdout text the CLI prints and the exit
 * code. The day and --since forms never fail on a fixture repo, so the code stays 0 in every
 * case below — the capture keeps the seam honest. */
async function reportRun(root: string, args: string[]): Promise<{ out: string; code: number }> {
  let out = "";
  const io: CliIo = { cwd: root, out: (text) => void (out += text), err: () => {} };
  let code = 0;
  try {
    await runInCliIo(io, () => cmdReport(root, args));
  } catch (e) {
    code = (e as { code?: number }).code ?? 1;
  }
  return { out, code };
}

/** The report's `--json` payload's `totals` group for the args below — the four fields the
 * row's json claim names. Both shapes (the day ReportData and the --since SinceReport)
 * carry them under `totals`. */
interface TotalsJson {
  promptTokens?: number;
  cacheReadTokens?: number;
  preEditPromptTokens?: number;
  failedRuns?: number;
}

async function reportTotals(root: string, args: string[]): Promise<TotalsJson> {
  const r = await reportRun(root, [...args, "--json"]);
  assert.equal(r.code, 0, `expected exit 0 for report ${args.join(" ")}:\n${r.out}`);
  return (JSON.parse(r.out) as { totals: TotalsJson }).totals;
}

/** One report line by its bold label, or undefined when the window printed no such line —
 * the zero-means-absent rule's read side: a label the emitter dropped reads undefined. */
function lineOf(out: string, label: string): string | undefined {
  return out.split("\n").find((l) => l.startsWith(`**${label}:**`));
}

/** One fixture event: the writer's role id rides the legacy `loop` field the reader maps to
 * `source` (the same shape report-cli.test.ts seeds), stamped `ts`. */
function ev(ts: number, role: string, rest: Record<string, unknown>): Record<string, unknown> {
  return { ts, loop: role, ...rest }; // retired-name-ok: legacy event field in a fixture
}

// ---- the model-qualified tallies ----

test("the row's Runs by model: each run_start's agent-qualified selector, team report only, no line when no start named a model", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the Runs by model tally",
    /each `run_start`'s agent-qualified selector tallied as `Runs by model` \(the exact model a team mixing providers, per-role overrides and fallbacks ran on; team report only, so a mixed-backend team sees how much of a day ran on a fallback or an override\)/,
  );
  const root = makeRepo();
  // Two feature runs and one bugfix run, each start naming its selector: acme/m1 twice (the
  // fallback selector), claude-sonnet-4-5 once (an override) — the tally counts starts, one
  // per run_start carrying a non-empty `model`. A start with no model field and a run_end
  // with no start at all contribute no entry (the run still counts in the role lines).
  writeEvents(root, [
    ev(todayTs(5 * HOUR), "feature", { type: "run_start", run: 1, model: "acme/m1" }),
    ev(todayTs(5 * HOUR), "feature", { type: "run_end", run: 1, result: "changed" }),
    ev(todayTs(4 * HOUR), "feature", { type: "run_start", run: 2, model: "claude-sonnet-4-5" }),
    ev(todayTs(4 * HOUR), "feature", { type: "run_end", run: 2, result: "changed" }),
    ev(todayTs(3 * HOUR), "feature", { type: "run_start", run: 3 }),
    ev(todayTs(3 * HOUR), "feature", { type: "run_end", run: 3, result: "changed" }),
    ev(todayTs(2 * HOUR), "bugfix", { type: "run_start", run: 1, model: "acme/m1" }),
    ev(todayTs(2 * HOUR), "bugfix", { type: "run_end", run: 1, result: "changed" }),
    ev(todayTs(HOUR), "qa", { type: "run_end", run: 9, result: "changed" }),
  ]);
  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(team.code, 0);
  assert.equal(
    lineOf(team.out, "Runs by model"),
    "**Runs by model:** acme/m1 — 2 · claude-sonnet-4-5 — 1",
    "the runs-by-model line no longer tallies each run_start's model selector, count desc then selector asc",
  );

  // Team report only: a model is not a role, so a scoped report omits the line.
  const scoped = await reportRun(root, ["--days", "2", "--role", "feature"]);
  assert.equal(lineOf(scoped.out, "Runs by model"), undefined, "a scoped report still prints the model runs line");

  // A window whose starts named no model prints no line at all — zero means absent.
  const quiet = makeRepo();
  writeEvents(quiet, [
    ev(todayTs(2 * HOUR), "feature", { type: "run_start", run: 1 }),
    ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed" }),
  ]);
  const quietOut = (await reportRun(quiet, ["--days", "2"])).out;
  assert.equal(lineOf(quietOut, "Runs by model"), undefined, "a model-less window still prints the line");
});

test("the row's Failed runs by model: the same selectors' error-class run_end runs, counted by the same rule as Failed runs by role, team report only, no line when none", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the Failed runs by model tally",
    /then the same selectors' error-class `run_end` runs tallied as `Failed runs by model` \(each error-class run attributed to the model its `run_start` named; counted by the same rule as `Failed runs by role`; team report only, zero meaning absent, so a window with no modelled failure prints no line\)/,
  );
  const root = makeRepo();
  // acme/m1 started three runs (two error-class: `error` and `rejected`, one `changed`),
  // claude-sonnet-4-5 one error-class run — the same OUTCOME_CLASS rule the role line uses,
  // attributed by the start's selector. The changed run counts in the runs lines, not here.
  writeEvents(root, [
    ev(todayTs(5 * HOUR), "feature", { type: "run_start", run: 1, model: "acme/m1" }),
    ev(todayTs(5 * HOUR), "feature", { type: "run_end", run: 1, result: "error" }),
    ev(todayTs(4 * HOUR), "feature", { type: "run_start", run: 2, model: "acme/m1" }),
    ev(todayTs(4 * HOUR), "feature", { type: "run_end", run: 2, result: "changed" }),
    ev(todayTs(3 * HOUR), "feature", { type: "run_start", run: 3, model: "acme/m1" }),
    ev(todayTs(3 * HOUR), "feature", { type: "run_end", run: 3, result: "error" }),
    ev(todayTs(2 * HOUR), "bugfix", { type: "run_start", run: 1, model: "claude-sonnet-4-5" }),
    ev(todayTs(2 * HOUR), "bugfix", { type: "run_end", run: 1, result: "rejected" }),
  ]);
  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(team.code, 0);
  assert.equal(
    lineOf(team.out, "Failed runs by model"),
    "**Failed runs by model:** acme/m1 — 2 · claude-sonnet-4-5 — 1",
    "the failed-runs-by-model line no longer counts each error-class run_end under its start's selector",
  );
  // The same rule as the role line: the two error-class results count identically there.
  assert.equal(
    lineOf(team.out, "Failed runs by role"),
    "**Failed runs by role:** feature — 2 · bugfix — 1",
    "the role failed-runs line no longer counts the same error-class runs",
  );

  // Team report only: a model is not a role, so a scoped report omits the line.
  const scoped = await reportRun(root, ["--days", "2", "--role", "feature"]);
  assert.equal(lineOf(scoped.out, "Failed runs by model"), undefined, "a scoped report still prints the model failed-runs line");

  // A failure-free window prints no line at all.
  const quiet = makeRepo();
  writeEvents(quiet, [
    ev(todayTs(2 * HOUR), "feature", { type: "run_start", run: 1, model: "acme/m1" }),
    ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed" }),
  ]);
  const quietOut = (await reportRun(quiet, ["--days", "2"])).out;
  assert.equal(lineOf(quietOut, "Failed runs by model"), undefined, "a failure-free window still prints the line");
});

test("the row's Tokens by model: the same selectors' output tokens, no entry for a token-less model, no line when the window has no model tokens", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the Tokens by model tally",
    /with the same selectors' output tokens tallied beside it as `Tokens by model` \(each run's output tokens attributed to the model its `run_start` named; team report only, zero meaning absent, so a model whose runs reported no tokens prints no entry and a window with no model tokens prints no line\)/,
  );
  const root = makeRepo();
  // acme/m1's run reported 12000 output tokens ("12.0k" at the k threshold), claude-sonnet-4-5's
  // 5000 (a bare integer below it), and beta/m2's run reported none — zero means absent, so
  // beta/m2 prints no entry. Ranked by tokens desc.
  writeEvents(root, [
    ev(todayTs(3 * HOUR), "feature", { type: "run_start", run: 1, model: "acme/m1" }),
    ev(todayTs(3 * HOUR), "feature", { type: "run_end", run: 1, result: "changed", tokens: 12_000 }),
    ev(todayTs(2 * HOUR), "bugfix", { type: "run_start", run: 1, model: "claude-sonnet-4-5" }),
    ev(todayTs(2 * HOUR), "bugfix", { type: "run_end", run: 1, result: "changed", tokens: 5_000 }),
    ev(todayTs(HOUR), "feature", { type: "run_start", run: 2, model: "beta/m2" }),
    ev(todayTs(HOUR), "feature", { type: "run_end", run: 2, result: "changed" }),
  ]);
  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(team.code, 0);
  assert.equal(
    lineOf(team.out, "Tokens by model"),
    "**Tokens by model:** acme/m1 — 12.0k · claude-sonnet-4-5 — 5000",
    "the tokens-by-model line no longer attributes each run's output tokens to its start's selector, token desc",
  );

  // Team report only: a scoped report omits the line.
  const scoped = await reportRun(root, ["--days", "2", "--role", "feature"]);
  assert.equal(lineOf(scoped.out, "Tokens by model"), undefined, "a scoped report still prints the model tokens line");

  // A window with no model tokens prints no line at all: the one run below has no start, so
  // no model is named and the tokens attribute to no selector.
  const quiet = makeRepo();
  writeEvents(quiet, [ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed", tokens: 5_000 })]);
  const quietOut = (await reportRun(quiet, ["--days", "2"])).out;
  assert.equal(lineOf(quietOut, "Tokens by model"), undefined, "a model-token-free window still prints the line");
});

test("the row's Prompt tokens by model: the cache-share and before-first-edit parenthetical clamped to the prompt total, no line when no modelled prompt", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the Prompt tokens by model tally",
    /and the same selectors' prompt tokens tallied as `Prompt tokens by model` \(each run's `promptTokens` attributed to the model its `run_start` named; team report only, zero meaning absent, so a model whose runs reported no prompt prints no entry and a window with no modelled prompt prints no line; the entry carries the same cache-share and before-first-edit parenthetical as `Prompt tokens by role`, e\.g\. `acme\/m1 — 12\.0k \(75% cached · 25% before first edit\)`, both read from `run_end\.preEditPromptTokens` and `run_end\.cacheReadTokens`, each clamped to 100% of the prompt total\)/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the prompt cell's source and clamp",
    /read from `run_end\.promptTokens`\/`cacheReadTokens`\/`preEditPromptTokens` \(each share clamped to 100% of the prompt total\), omitted when no run reported a prompt/,
  );
  const root = makeRepo();
  // The row's own example made real: acme/m1 sent 12000 prompt tokens with 9000 cached (75%)
  // and 3000 before the first edit (25%) — `acme/m1 — 12.0k (75% cached · 25% before first
  // edit)`. acme/m2's run over-reported both shares (15000 and 20000 against a 10000 prompt):
  // each clamps to 100% of the prompt total. claude-sonnet-4-5 sent a prompt with no shares —
  // the bare total. gamma/m3's run reported tokens but no prompt — no entry. Ranked prompt desc.
  writeEvents(root, [
    ev(todayTs(4 * HOUR), "feature", { type: "run_start", run: 1, model: "acme/m1" }),
    ev(todayTs(4 * HOUR), "feature", {
      type: "run_end", run: 1, result: "changed", tokens: 2_000,
      promptTokens: 12_000, cacheReadTokens: 9_000, preEditPromptTokens: 3_000,
    }),
    ev(todayTs(3 * HOUR), "feature", { type: "run_start", run: 2, model: "acme/m2" }),
    ev(todayTs(3 * HOUR), "feature", {
      type: "run_end", run: 2, result: "changed", tokens: 1_000,
      promptTokens: 10_000, cacheReadTokens: 15_000, preEditPromptTokens: 20_000,
    }),
    ev(todayTs(2 * HOUR), "bugfix", { type: "run_start", run: 1, model: "claude-sonnet-4-5" }),
    ev(todayTs(2 * HOUR), "bugfix", { type: "run_end", run: 1, result: "changed", tokens: 1_500, promptTokens: 4_000 }),
    ev(todayTs(HOUR), "feature", { type: "run_start", run: 3, model: "gamma/m3" }),
    ev(todayTs(HOUR), "feature", { type: "run_end", run: 3, result: "changed", tokens: 900 }),
  ]);
  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(team.code, 0);
  assert.equal(
    lineOf(team.out, "Prompt tokens by model"),
    "**Prompt tokens by model:** acme/m1 — 12.0k (75% cached · 25% before first edit) · acme/m2 — 10.0k (100% cached · 100% before first edit) · claude-sonnet-4-5 — 4000",
    "the prompt-by-model line no longer carries the clamped cache-share and before-first-edit parenthetical",
  );

  // Team report only: a scoped report omits the line.
  const scoped = await reportRun(root, ["--days", "2", "--role", "feature"]);
  assert.equal(lineOf(scoped.out, "Prompt tokens by model"), undefined, "a scoped report still prints the model prompt line");

  // A window with no modelled prompt prints no line at all — unlike the role prompt line,
  // which always prints with a bare dash.
  const quiet = makeRepo();
  writeEvents(quiet, [
    ev(todayTs(2 * HOUR), "feature", { type: "run_start", run: 1, model: "acme/m1" }),
    ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed", tokens: 700 }),
  ]);
  const quietOut = (await reportRun(quiet, ["--days", "2"])).out;
  assert.equal(lineOf(quietOut, "Prompt tokens by model"), undefined, "a prompt-free window still prints the line");
});

test("the row's Cost by model and Estimated by model: ranked by amount descending then selector ascending, no entry for a spend-less model, neither line when the window had no modelled spend", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the Cost by model and Estimated by model tallies",
    /and the same selectors' real and notional spend tallied beside them as `Cost by model` and `Estimated by model` \(each run's `run_end` spend attributed to the model its `run_start` named; team report only, zero meaning absent, ranked by amount descending then selector ascending, so a model whose runs reported no spend prints no entry and a window with no modelled spend prints neither line\)/,
  );
  const root = makeRepo();
  // claude/m3 spent $0.50 real and $0.30 notional; acme/m1 and beta/m2 tied at $0.20 real —
  // the tie ranks by selector ascending (acme before beta). delta/m4's run spent nothing —
  // no entry in either line.
  writeEvents(root, [
    ev(todayTs(4 * HOUR), "feature", { type: "run_start", run: 1, model: "claude/m3" }),
    ev(todayTs(4 * HOUR), "feature", { type: "run_end", run: 1, result: "changed", costUsd: 0.5, notionalCostUsd: 0.3 }),
    ev(todayTs(3 * HOUR), "feature", { type: "run_start", run: 2, model: "acme/m1" }),
    ev(todayTs(3 * HOUR), "feature", { type: "run_end", run: 2, result: "changed", costUsd: 0.2 }),
    ev(todayTs(2 * HOUR), "bugfix", { type: "run_start", run: 1, model: "beta/m2" }),
    ev(todayTs(2 * HOUR), "bugfix", { type: "run_end", run: 1, result: "changed", costUsd: 0.2 }),
    ev(todayTs(HOUR), "feature", { type: "run_start", run: 3, model: "delta/m4" }),
    ev(todayTs(HOUR), "feature", { type: "run_end", run: 3, result: "changed" }),
  ]);
  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(team.code, 0);
  assert.equal(
    lineOf(team.out, "Cost by model"),
    "**Cost by model:** claude/m3 — $0.50 · acme/m1 — $0.20 · beta/m2 — $0.20",
    "the cost-by-model line no longer ranks each model's real spend by amount desc then selector asc",
  );
  assert.equal(
    lineOf(team.out, "Estimated by model"),
    "**Estimated by model:** claude/m3 — $0.30",
    "the estimated-by-model line no longer names only the models with notional spend",
  );

  // Team report only: a scoped report omits both lines.
  const scoped = await reportRun(root, ["--days", "2", "--role", "feature"]);
  assert.equal(lineOf(scoped.out, "Cost by model"), undefined, "a scoped report still prints the model cost line");
  assert.equal(lineOf(scoped.out, "Estimated by model"), undefined, "a scoped report still prints the model estimated line");

  // A spend-free window prints neither line at all.
  const quiet = makeRepo();
  writeEvents(quiet, [
    ev(todayTs(2 * HOUR), "feature", { type: "run_start", run: 1, model: "acme/m1" }),
    ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed" }),
  ]);
  const quietOut = (await reportRun(quiet, ["--days", "2"])).out;
  assert.equal(lineOf(quietOut, "Cost by model"), undefined, "a spend-free window still prints the cost line");
  assert.equal(lineOf(quietOut, "Estimated by model"), undefined, "a spend-free window still prints the estimated line");
});

test("the row's Cut-off runs by model: each cutOff run_end attributed to its start's model, no line when none", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the Cut-off runs by model tally",
    /and the same selectors' cut-off runs tallied as `Cut-off runs by model` \(each run_end whose `cutOff` is true attributed to the model its `run_start` named; team report only, zero meaning absent, so a window with no cut-off run prints no line\)/,
  );
  const root = makeRepo();
  // Two cut-off runs on acme/m1, one on claude-sonnet-4-5 — counted per selector, count desc.
  writeEvents(root, [
    ev(todayTs(3 * HOUR), "feature", { type: "run_start", run: 1, model: "acme/m1" }),
    ev(todayTs(3 * HOUR), "feature", { type: "run_end", run: 1, result: "changed", cutOff: true }),
    ev(todayTs(2 * HOUR), "feature", { type: "run_start", run: 2, model: "acme/m1" }),
    ev(todayTs(2 * HOUR), "feature", { type: "run_end", run: 2, result: "changed", cutOff: true }),
    ev(todayTs(HOUR), "bugfix", { type: "run_start", run: 1, model: "claude-sonnet-4-5" }),
    ev(todayTs(HOUR), "bugfix", { type: "run_end", run: 1, result: "changed", cutOff: true }),
  ]);
  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(team.code, 0);
  assert.equal(
    lineOf(team.out, "Cut-off runs by model"),
    "**Cut-off runs by model:** acme/m1 — 2 · claude-sonnet-4-5 — 1",
    "the cut-off-by-model line no longer counts each cutOff run_end under its start's selector",
  );

  // Team report only: a scoped report omits the line.
  const scoped = await reportRun(root, ["--days", "2", "--role", "feature"]);
  assert.equal(lineOf(scoped.out, "Cut-off runs by model"), undefined, "a scoped report still prints the model cut-off line");

  // A cut-off-free window prints no line at all.
  const quiet = makeRepo();
  writeEvents(quiet, [
    ev(todayTs(2 * HOUR), "feature", { type: "run_start", run: 1, model: "acme/m1" }),
    ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed" }),
  ]);
  const quietOut = (await reportRun(quiet, ["--days", "2"])).out;
  assert.equal(lineOf(quietOut, "Cut-off runs by model"), undefined, "a cut-off-free window still prints the line");
});

test("the row's Self-check reverted runs by model: each selfCheckReverted run_end attributed to its start's model, no line when none", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the Self-check reverted runs by model tally",
    /and the same selectors' self-check-reverted runs tallied as `Self-check reverted runs by model` \(each run_end whose `selfCheckReverted` is true attributed to the model its `run_start` named; team report only, zero meaning absent, so a window with no self-check-reverted run prints no line\)/,
  );
  const root = makeRepo();
  // One reverted run per selector — the tie ranks by selector ascending (acme before claude).
  writeEvents(root, [
    ev(todayTs(2 * HOUR), "feature", { type: "run_start", run: 1, model: "acme/m1" }),
    ev(todayTs(2 * HOUR), "feature", { type: "run_end", run: 1, result: "no_change", selfCheckReverted: true }),
    ev(todayTs(HOUR), "bugfix", { type: "run_start", run: 1, model: "claude-sonnet-4-5" }),
    ev(todayTs(HOUR), "bugfix", { type: "run_end", run: 1, result: "no_change", selfCheckReverted: true }),
  ]);
  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(team.code, 0);
  assert.equal(
    lineOf(team.out, "Self-check reverted runs by model"),
    "**Self-check reverted runs by model:** acme/m1 — 1 · claude-sonnet-4-5 — 1",
    "the reverted-by-model line no longer counts each selfCheckReverted run_end under its start's selector",
  );

  // Team report only: a scoped report omits the line.
  const scoped = await reportRun(root, ["--days", "2", "--role", "feature"]);
  assert.equal(lineOf(scoped.out, "Self-check reverted runs by model"), undefined, "a scoped report still prints the model reverted line");

  // A revert-free window prints no line at all.
  const quiet = makeRepo();
  writeEvents(quiet, [
    ev(todayTs(2 * HOUR), "feature", { type: "run_start", run: 1, model: "acme/m1" }),
    ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed" }),
  ]);
  const quietOut = (await reportRun(quiet, ["--days", "2"])).out;
  assert.equal(lineOf(quietOut, "Self-check reverted runs by model"), undefined, "a revert-free window still prints the line");
});

test("the row's Compactions by model: each run_start-named selector's compactions summed, no line when none", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the Compactions by model tally",
    /and the same selectors' compaction counts tallied as `Compactions by model` \(each run_start-named selector's session compactions summed from each run_end's `compactions` count; team report only, zero meaning absent, so a window with no modelled compaction prints no line\)/,
  );
  const root = makeRepo();
  // acme/m1 compacted once on each of two runs (the count sums per selector), claude-sonnet-4-5
  // once, and beta/m2's run reported no compactions field at all — no entry.
  writeEvents(root, [
    ev(todayTs(3 * HOUR), "feature", { type: "run_start", run: 1, model: "acme/m1" }),
    ev(todayTs(3 * HOUR), "feature", { type: "run_end", run: 1, result: "changed", compactions: 1 }),
    ev(todayTs(2 * HOUR), "feature", { type: "run_start", run: 2, model: "acme/m1" }),
    ev(todayTs(2 * HOUR), "feature", { type: "run_end", run: 2, result: "changed", compactions: 1 }),
    ev(todayTs(HOUR), "bugfix", { type: "run_start", run: 1, model: "claude-sonnet-4-5" }),
    ev(todayTs(HOUR), "bugfix", { type: "run_end", run: 1, result: "changed", compactions: 1 }),
    ev(todayTs(40 * MIN), "feature", { type: "run_start", run: 3, model: "beta/m2" }),
    ev(todayTs(40 * MIN), "feature", { type: "run_end", run: 3, result: "changed" }),
  ]);
  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(team.code, 0);
  assert.equal(
    lineOf(team.out, "Compactions by model"),
    "**Compactions by model:** acme/m1 — 2 · claude-sonnet-4-5 — 1",
    "the compactions-by-model line no longer sums each selector's run_end compactions counts",
  );

  // Team report only: a scoped report omits the line.
  const scoped = await reportRun(root, ["--days", "2", "--role", "feature"]);
  assert.equal(lineOf(scoped.out, "Compactions by model"), undefined, "a scoped report still prints the model compactions line");

  // A compaction-free window prints no line at all.
  const quiet = makeRepo();
  writeEvents(quiet, [
    ev(todayTs(2 * HOUR), "feature", { type: "run_start", run: 1, model: "acme/m1" }),
    ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed" }),
  ]);
  const quietOut = (await reportRun(quiet, ["--days", "2"])).out;
  assert.equal(lineOf(quietOut, "Compactions by model"), undefined, "a compaction-free window still prints the line");
});

test("the row's Checkpoint compactions by model: the checkpoint-driven share, pi backend only, no line when all automatic", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the Checkpoint compactions by model tally",
    /and the same selectors' checkpoint-driven compaction share tallied as `Checkpoint compactions by model` \(each run_end's `checkpointCompactions` count attributed to the model its `run_start` named; pi backend only, team report only, zero meaning absent, so a window whose modelled compactions were all automatic prints no line\)/,
  );
  const root = makeRepo();
  // acme/m1's run drove one checkpoint compaction of two; claude-sonnet-4-5's single compaction
  // was automatic — the field a claude run never names (its parser names no origin, pinned
  // writer-side by test/pi-parser.test.ts), so the run stays in the total and out of the share.
  writeEvents(root, [
    ev(todayTs(HOUR), "feature", { type: "run_start", run: 1, model: "acme/m1" }),
    ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed", compactions: 2, checkpointCompactions: 1 }),
    ev(todayTs(40 * MIN), "bugfix", { type: "run_start", run: 1, model: "claude-sonnet-4-5" }),
    ev(todayTs(40 * MIN), "bugfix", { type: "run_end", run: 1, result: "changed", compactions: 1 }),
  ]);
  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(team.code, 0);
  assert.equal(lineOf(team.out, "Compactions by model"), "**Compactions by model:** acme/m1 — 2 · claude-sonnet-4-5 — 1");
  assert.equal(
    lineOf(team.out, "Checkpoint compactions by model"),
    "**Checkpoint compactions by model:** acme/m1 — 1",
    "the share line no longer names only the selectors with checkpointCompactions",
  );

  // Team report only: a scoped report omits the line.
  const scoped = await reportRun(root, ["--days", "2", "--role", "feature"]);
  assert.equal(lineOf(scoped.out, "Checkpoint compactions by model"), undefined, "a scoped report still prints the model share line");

  // A window whose compactions were all automatic keeps the total and drops the share line.
  const automatic = makeRepo();
  writeEvents(automatic, [
    ev(todayTs(HOUR), "feature", { type: "run_start", run: 1, model: "acme/m1" }),
    ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed", compactions: 1 }),
  ]);
  const automaticOut = (await reportRun(automatic, ["--days", "2"])).out;
  assert.equal(lineOf(automaticOut, "Compactions by model"), "**Compactions by model:** acme/m1 — 1");
  assert.equal(lineOf(automaticOut, "Checkpoint compactions by model"), undefined, "an automatic-only window still prints the share");
});

// ---- the totals line's merge, prompt-token and failed-run cells ----

test("the row's totals include merge runs: the merge slot's tokens and cost join the totals, named as reviewer + conflict resolution", async () => {
  const row = auditRow();
  quotedClaim(row, "docs cli.md Audit row: totals include merge runs", /totals include merge runs — reviewer \+ conflict resolution\)/);
  const root = makeRepo();
  // One feature run (5000 tokens, $0.10) and one landed merge (the reviewer slot's 3000
  // tokens, $0.20): the budget charges the merge slot's runs too, so the totals' output-token
  // and cost cells carry both (8000 tokens, $0.30), and the merge-share line names how much
  // of the spend was reviewer + conflict resolution work.
  writeEvents(root, [
    ev(todayTs(2 * HOUR), "feature", { type: "run_start", run: 1, model: "acme/m1" }),
    ev(todayTs(2 * HOUR), "feature", { type: "run_end", run: 1, result: "changed", tokens: 5_000, costUsd: 0.1 }),
    ev(todayTs(HOUR), "feature", { type: "merge_done", commit: "a1", tokens: 3_000, costUsd: 0.2 }),
  ]);
  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(team.code, 0);
  assert.equal(
    lineOf(team.out, "Totals"),
    "**Totals:** 8000 output tokens · 1 runs · 0 commits · $0.30 · 0 features done · 0 bugs fixed",
    "the totals line no longer carries the merge slot's tokens and cost in its output-token and cost cells",
  );
  assert.ok(
    team.out.includes("of which merge runs: 1 runs · 3000 tokens · $0.20 (reviewer + conflict resolution)"),
    "the merge-share line no longer names the reviewer + conflict resolution share",
  );
});

test("the row's Totals prompt-token cell: the pair between the output-token cell and the run count, shares clamped, omitted when no run reported a prompt", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the Totals prompt-token cell",
    /the `\*\*Totals:\*\*` line also names the window's prompt tokens and their cache-read and pre-edit shares as `12\.0k prompt tokens \(80% cached · 25% before first edit\)` between the output-token cell and the run count/,
  );
  const root = makeRepo();
  // The row's own example made real: two runs sent 12000 prompt tokens between them, 9600 of
  // them cached (80%) and 3000 before the first edit (25%) — the pair prints between the
  // output-token cell (20000 tokens, "20.0k") and the run count.
  writeEvents(root, [
    ev(todayTs(2 * HOUR), "feature", {
      type: "run_end", run: 1, result: "changed", tokens: 12_000,
      promptTokens: 8_000, cacheReadTokens: 6_400, preEditPromptTokens: 2_000,
    }),
    ev(todayTs(HOUR), "bugfix", {
      type: "run_end", run: 1, result: "changed", tokens: 8_000,
      promptTokens: 4_000, cacheReadTokens: 3_200, preEditPromptTokens: 1_000,
    }),
  ]);
  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(team.code, 0);
  assert.equal(
    lineOf(team.out, "Totals"),
    "**Totals:** 20.0k output tokens · 12.0k prompt tokens (80% cached · 25% before first edit) · 2 runs · 0 commits · $0.00 · 0 features done · 0 bugs fixed",
    "the totals line's prompt-token pair moved off the seat between the output-token cell and the run count, or its shares drifted",
  );

  // The shares clamp to the prompt total: a window whose cache and pre-edit readings both
  // over-report the prompt prints 100% for each.
  const torn = makeRepo();
  writeEvents(torn, [
    ev(todayTs(HOUR), "feature", {
      type: "run_end", run: 1, result: "changed", tokens: 1_000,
      promptTokens: 10_000, cacheReadTokens: 15_000, preEditPromptTokens: 20_000,
    }),
  ]);
  const tornOut = (await reportRun(torn, ["--days", "2"])).out;
  assert.equal(
    lineOf(tornOut, "Totals"),
    "**Totals:** 1000 output tokens · 10.0k prompt tokens (100% cached · 100% before first edit) · 1 runs · 0 commits · $0.00 · 0 features done · 0 bugs fixed",
    "the totals line's prompt shares no longer clamp to the prompt total",
  );
});

test("the row's failed-run cell: the error-class count directly after the run count, never subtracted, base-role scoped, absent at zero, on the day and --since shapes", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the failed-run cell",
    /the window's error-class failed-run count directly after the run count as `N failed run`\/`N failed runs` \(the same count `Failed runs by role` ranks, never subtracted from `runs`; a role-scoped report counts only the scoped base roles; zero means the cell is absent\)/,
  );
  const root = makeRepo();
  // Three error-class runs (feature's `error`, feature-2's `error`, bugfix's `rejected`) and
  // one clean feature run: the cell reads `· 3 runs · 3 failed runs` — the failed runs are
  // never subtracted from the run count.
  writeEvents(root, [
    ev(todayTs(3 * HOUR), "feature", { type: "run_end", run: 1, result: "error", tokens: 1_000 }),
    ev(todayTs(2 * HOUR), "feature-2", { type: "run_end", run: 1, result: "error", tokens: 2_000 }),
    ev(todayTs(HOUR), "bugfix", { type: "run_end", run: 1, result: "rejected", tokens: 3_000 }),
    ev(todayTs(40 * MIN), "feature", { type: "run_end", run: 2, result: "changed", tokens: 4_000 }),
  ]);
  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(team.code, 0);
  assert.equal(
    lineOf(team.out, "Totals"),
    "**Totals:** 10.0k output tokens · 4 runs · 3 failed runs · 0 commits · $0.00 · 0 features done · 0 bugs fixed",
    "the totals line's failed-run cell moved off the seat after the run count, or the count subtracted from runs",
  );

  // A role-scoped report counts only the scoped base roles: feature's scope folds feature-2's
  // instance into feature (2 failed runs of 2) and drops bugfix entirely.
  const scoped = await reportRun(root, ["--days", "2", "--role", "feature"]);
  assert.equal(
    lineOf(scoped.out, "Totals"),
    "**Totals:** 7000 output tokens · 3 runs · 2 failed runs · 0 commits · $0.00",
    "the scoped totals line no longer counts only the scoped base roles' failed runs",
  );
  // The singular wording: bugfix's scope holds exactly one failed run.
  const bugfixScope = await reportRun(root, ["--days", "2", "--role", "bugfix"]);
  assert.equal(
    lineOf(bugfixScope.out, "Totals"),
    "**Totals:** 3000 output tokens · 1 runs · 1 failed run · 0 commits · $0.00",
    "the scoped totals line no longer prints the singular failed-run wording",
  );

  // Zero means the cell is absent: a failure-free window's run count sits directly beside the
  // commits cell.
  const quiet = makeRepo();
  writeEvents(quiet, [ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed", tokens: 500 })]);
  const quietOut = (await reportRun(quiet, ["--days", "2"])).out;
  assert.equal(
    lineOf(quietOut, "Totals"),
    "**Totals:** 500 output tokens · 1 runs · 0 commits · $0.00 · 0 features done · 0 bugs fixed",
    "a failure-free window still prints the failed-run cell",
  );

  // Both the day report and the --since window carry the cell: the same fixture inside a
  // 4h trailing window prints `· 2 runs · 1 failed run` on the --since totals line, with the
  // window's prompt-token pair ahead of it.
  const since = makeRepo();
  writeEvents(since, [
    ev(todayTs(30 * MIN), "feature", { type: "run_start", run: 1, model: "acme/m1" }),
    ev(todayTs(30 * MIN), "feature", {
      type: "run_end", run: 1, result: "error", tokens: 8_000,
      promptTokens: 12_000, cacheReadTokens: 9_600, preEditPromptTokens: 3_000, costUsd: 0.1,
    }),
    ev(todayTs(20 * MIN), "bugfix", { type: "run_start", run: 1, model: "claude-sonnet-4-5" }),
    ev(todayTs(20 * MIN), "bugfix", { type: "run_end", run: 1, result: "changed", tokens: 2_000 }),
  ]);
  const sinceOut = (await reportRun(since, ["--since", "4h"])).out;
  assert.equal(
    lineOf(sinceOut, "Totals"),
    "**Totals:** 10.0k output tokens · 12.0k prompt tokens (80% cached · 25% before first edit) · 2 runs · 1 failed run · 0 commits · $0.10",
    "the --since totals line no longer carries the failed-run cell after the run count",
  );
});

test("the row's json totals: promptTokens/cacheReadTokens/preEditPromptTokens and failedRuns only when positive, on the day and --since shapes", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the json totals fields",
    /and `--json`'s `totals` carries `promptTokens`\/`cacheReadTokens`\/`preEditPromptTokens` and `failedRuns` only when positive, and both the day report and the `--since` window carry the failed-run cell/,
  );
  const root = makeRepo();
  // A prompt window with a clamped cache reading (15000 against a 10000 prompt) and one
  // error-class run: all four fields carry — the cache field clamped to the prompt total.
  writeEvents(root, [
    ev(todayTs(HOUR), "feature", {
      type: "run_end", run: 1, result: "changed", tokens: 1_000,
      promptTokens: 10_000, cacheReadTokens: 15_000, preEditPromptTokens: 2_500,
    }),
    ev(todayTs(40 * MIN), "bugfix", { type: "run_end", run: 1, result: "error", tokens: 500 }),
  ]);
  const day = await reportTotals(root, ["--days", "2"]);
  assert.equal(day.promptTokens, 10_000, "the day json's totals lost promptTokens on a prompt window");
  assert.equal(day.cacheReadTokens, 10_000, "the day json's cacheReadTokens is no longer clamped to the prompt total");
  assert.equal(day.preEditPromptTokens, 2_500, "the day json's totals lost preEditPromptTokens");
  assert.equal(day.failedRuns, 1, "the day json's totals lost failedRuns on a failure window");

  // Zero means absent: a prompt-free, failure-free window carries none of the four fields —
  // the exact pre-feature shape.
  const quiet = makeRepo();
  writeEvents(quiet, [ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed", tokens: 700 })]);
  const quietDay = await reportTotals(quiet, ["--days", "2"]);
  assert.equal(quietDay.promptTokens, undefined, "a prompt-free day json still carries promptTokens");
  assert.equal(quietDay.cacheReadTokens, undefined, "a prompt-free day json still carries cacheReadTokens");
  assert.equal(quietDay.preEditPromptTokens, undefined, "a prompt-free day json still carries preEditPromptTokens");
  assert.equal(quietDay.failedRuns, undefined, "a failure-free day json still carries failedRuns");

  // The --since window carries the same fields on the same rules.
  const since = makeRepo();
  writeEvents(since, [
    ev(todayTs(30 * MIN), "feature", {
      type: "run_end", run: 1, result: "error", tokens: 1_000,
      promptTokens: 12_000, cacheReadTokens: 9_600, preEditPromptTokens: 3_000,
    }),
  ]);
  const sinceTotals = await reportTotals(since, ["--since", "4h"]);
  assert.equal(sinceTotals.promptTokens, 12_000, "the --since json's totals lost promptTokens");
  assert.equal(sinceTotals.cacheReadTokens, 9_600, "the --since json's totals lost cacheReadTokens");
  assert.equal(sinceTotals.preEditPromptTokens, 3_000, "the --since json's totals lost preEditPromptTokens");
  assert.equal(sinceTotals.failedRuns, 1, "the --since json's totals lost failedRuns");

  const quietSince = makeRepo();
  writeEvents(quietSince, [ev(todayTs(30 * MIN), "feature", { type: "run_end", run: 1, result: "changed", tokens: 700 })]);
  const quietSinceTotals = await reportTotals(quietSince, ["--since", "4h"]);
  assert.equal(quietSinceTotals.promptTokens, undefined, "a prompt-free --since json still carries promptTokens");
  assert.equal(quietSinceTotals.cacheReadTokens, undefined, "a prompt-free --since json still carries cacheReadTokens");
  assert.equal(quietSinceTotals.preEditPromptTokens, undefined, "a prompt-free --since json still carries preEditPromptTokens");
  assert.equal(quietSinceTotals.failedRuns, undefined, "a failure-free --since json still carries failedRuns");
});
