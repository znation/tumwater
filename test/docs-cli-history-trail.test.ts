// Pins docs/cli.md's "Watch run history" table row's `tumwater history <role> (<n> | --last)`
// claims to the code that emits them, so a changed header cell, marker, refusal, addition or
// payload field breaks a test instead of silently stale-ing the doc. Measured 2026-12-13 against:
// cmdRunDetail with RUN_DETAIL_USAGE, runNotFoundMessage / runNotFoundLastMessage and
// newestRunRow in src/history/run-detail.ts; the RunDetail payload with readRunDetail,
// runCommitSha / runMergedSha, the post-merge queue entry and the revert match in
// src/history/run-detail-data.ts (reading readPostReviews and postReviewState from
// src/review/post-merge-review.ts and src/review/post-merge-review-render.ts);
// renderRunDetail with the summary cells, the merge-tail suffix cells, runDetailStat,
// runDetailPatch and runTranscriptLines in src/history/run-detail-render.ts; the dispatcher's
// follow/--json refusal (parseFollowFlag) in src/cli/cli-args.ts behind runTrailCommand in
// src/cli.ts; and the repaint cadence (FOLLOW_VIEW_INTERVAL_MS) and parent-death seams in
// src/follow.ts. The behavior is already pinned by test/run-detail.test.ts,
// test/run-detail-data.test.ts and test/run-detail-follow.test.ts; this file pins the doc side
// of the same contract — the row's trail claims — and every expected value here is derived from
// the fixture's own events or the row text, never from the emitter's own output. The row's
// listing form is the sibling entry's (test/docs-cli-history-listing.test.ts). Tests only; no
// behavior change.
import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { initProject } from "../src/init/init.js";
import { cmdRunDetail, RUN_DETAIL_USAGE } from "../src/history/run-detail.js";
import { HELP } from "../src/cli/cli-help-text.js";
import { eventsLogPath, piLogPath, postReviewPath } from "../src/paths.js";
import { expectedSupervisorPid } from "../src/process/supervisor.js";
import { makeRepo, tmpdir, sh, writeConfig } from "./fixtures/repo-fixtures.js";
import { writeEvents, writeLogLines } from "./fixtures/log-fixtures.js";
import { writeModelsFile } from "./fixtures/models-fixtures.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";
import { setEnv } from "./helpers/env.js";
import { repoRoot, fileUnder } from "./helpers/repo-root.js";
import { cliDocRowText } from "./helpers/doc-claims.js";
import { expectOkAsync } from "./helpers/exit-capture.js";
import { cli } from "./helpers/cli-harness.js";
import { CLEAR, followSeams, runFollowedView, withFollowHarness } from "./fixtures/follow-fixtures.js";

// The row the whole file pins, read with the family's row reader (whitespace-collapsed, fails
// by name when the row is gone).
function historyRow(): string {
  return cliDocRowText("Watch run history");
}

const ROOT = repoRoot(fileURLToPath(import.meta.url));

/** One trail run's stdout through cmdRunDetail's in-process seams, the way the behavior tests
 * drive it (a JSON document under --json, the rendered trail otherwise). */
async function trail(
  repo: string,
  positionals: string[],
  opts: { last?: boolean; stat?: boolean; patch?: boolean; transcript?: boolean; prompt?: boolean; grep?: string; result?: string; model?: string } = {},
  json = false,
): Promise<string> {
  return (await expectOkAsync(() => cmdRunDetail(repo, positionals, json, opts))).stdout;
}

/** A run's rendered header line — the first line of its trail. */
function headerOf(stdout: string): string {
  const header = stdout.split("\n")[0];
  assert.ok(header !== undefined, `the trail printed a header: ${stdout}`);
  return header;
}

// --- the header cells: the row's example figures, seeded into the fixture's own events

test("every usage surface prints the trail form's run-number-or--last requirement", () => {
  // The sibling entry takes the listing form; this file takes the row's trail segment, which
  // opens at `tumwater history <role> (<n> | --last) [-f/--follow]`. The parser admits exactly
  // one of <n> or --last (runDetailPositionals: the numeric path takes <role> <n>, the --last
  // path exactly <role>), so bare `history <role>` is refused — no surface may print the two
  // as independently optional brackets.
  assert.match(
    historyRow(),
    /`tumwater history <role> \(<n> \| --last\) \[-f\/--follow\]` for one run's full event trail/,
  );
  // The runtime usage string — word for word what the cli.ts dispatcher gate, the unknown-role
  // guard and every arity refusal's usage tail print — names the same choice.
  assert.match(RUN_DETAIL_USAGE, /tumwater history <role> \(<n> \| --last /);
  // `help history`'s usage line is that same string interpolated into HELP, not a second copy
  // that can drift back to two optional brackets.
  assert.ok(HELP.includes(RUN_DETAIL_USAGE), "help history's usage line carries RUN_DETAIL_USAGE");
});

test("the usage cell carries the row's est. suffix, omitted when the run reported none", async () => {
  // The row: usage "including a subscription run's ` · $0.42 est.` API-equivalent suffix,
  // omitted when the run reported none". The fixture's subscription run reports exactly the
  // row's figure (notionalCostUsd 0.42, no real cost); the plain run reports a real cost and
  // no notional, so its usage cell carries no est. suffix.
  assert.match(
    historyRow(),
    /usage \(including a subscription run's ` · \$0\.42 est\.` API-equivalent suffix, omitted when the run reported none\)/,
  );
  const repo = makeRepo();
  await initProject(repo, "trail usage");
  writeEvents(repo, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 1, model: "acme/m1" },
    {
      ts: 2000, source: "bugfix", type: "run_end", run: 1, result: "changed",
      tokens: 1000, costUsd: 0, notionalCostUsd: 0.42, billing: "subscription",
    },
    { ts: 3000, source: "bugfix", type: "run_start", run: 2, model: "acme/m1" },
    { ts: 4000, source: "bugfix", type: "run_end", run: 2, result: "changed", tokens: 1200, costUsd: 0.03 },
  ]);
  const sub = headerOf(await trail(repo, ["bugfix", "1"]));
  assert.match(sub, /1000 tok · \$0\.42 est\./, "the subscription run's usage carries the est. suffix");
  const plain = headerOf(await trail(repo, ["bugfix", "2"]));
  assert.match(plain, /1200 tok · \$0\.03/, "the plain run's usage cell renders");
  assert.doesNotMatch(plain, /est\./, "a run reporting no notional carries no est. suffix");
});

test("the prompt cell names the row's prompt-and-cache example, dropped when the run reported none", async () => {
  // The row: "its prompt tokens and the share served from cache (`prompt 100.0k tok (80%
  // cached)`, dropped when the run reported none)". The fixture reports the row's exact
  // figures — 100.0k prompt tokens of which 80% were cache reads.
  assert.match(
    historyRow(),
    /its prompt tokens and the share served from cache \(`prompt 100\.0k tok \(80% cached\)`, dropped when the run reported none\)/,
  );
  const repo = makeRepo();
  await initProject(repo, "trail prompt");
  writeEvents(repo, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 1 },
    {
      ts: 2000, source: "bugfix", type: "run_end", run: 1, result: "changed",
      promptTokens: 100_000, cacheReadTokens: 80_000,
    },
    { ts: 3000, source: "bugfix", type: "run_start", run: 2 },
    { ts: 4000, source: "bugfix", type: "run_end", run: 2, result: "changed", tokens: 1200 },
  ]);
  assert.match(headerOf(await trail(repo, ["bugfix", "1"])), /prompt 100\.0k tok \(80% cached\)/);
  assert.doesNotMatch(headerOf(await trail(repo, ["bugfix", "2"])), /prompt .* tok/);
});

test("the pre-edit cell names the row's example, dropped when the run reported none", async () => {
  // The row: "the prompt tokens it sent before its first edit (`pre-edit 12.0k tok`, dropped
  // when the run reported none)". The fixture reports the row's exact figure.
  assert.match(
    historyRow(),
    /the prompt tokens it sent before its first edit \(`pre-edit 12\.0k tok`, dropped when the run reported none\)/,
  );
  const repo = makeRepo();
  await initProject(repo, "trail pre-edit");
  writeEvents(repo, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 1 },
    {
      ts: 2000, source: "bugfix", type: "run_end", run: 1, result: "changed",
      promptTokens: 100_000, preEditPromptTokens: 12_000,
    },
    { ts: 3000, source: "bugfix", type: "run_start", run: 2 },
    { ts: 4000, source: "bugfix", type: "run_end", run: 2, result: "changed", tokens: 1200 },
  ]);
  assert.match(headerOf(await trail(repo, ["bugfix", "1"])), /pre-edit 12\.0k tok/);
  assert.doesNotMatch(headerOf(await trail(repo, ["bugfix", "2"])), /pre-edit/);
});

test("the peak ctx cell names the row's share against the declared window", async () => {
  // The row: "its peak single-request context against the role's declared window (`peak ctx
  // 110.0k (84%)`, the parenthetical dropped when the run reported no peak or the window
  // cannot resolve)". The models fixture declares the role's window at 131_072, so the
  // fixture's 110_000 peak is the row's 84%; an unresolved window keeps the bare peak, and a
  // run reporting no peak keeps the header byte-identical.
  assert.match(
    historyRow(),
    /its peak single-request context against the role's declared window \(`peak ctx 110\.0k \(84%\)`, the parenthetical dropped when the run reported no peak or the window cannot resolve\)/,
  );
  const modelsDir = tmpdir("models-");
  writeModelsFile(
    modelsDir,
    JSON.stringify({ providers: { local: { models: [{ id: "tiny", contextWindow: 131_072 }] } } }),
  );
  const restoreAgentDir = setEnv("PI_CODING_AGENT_DIR", modelsDir);
  try {
    const repo = makeRepo();
    await initProject(repo, "trail peak");
    writeConfig(repo, { provider: "local", model: "tiny" });
    writeEvents(repo, [
      { ts: 1000, source: "bugfix", type: "run_start", run: 1 },
      { ts: 2000, source: "bugfix", type: "run_end", run: 1, result: "changed", peakContextTokens: 110_000 },
      { ts: 3000, source: "bugfix", type: "run_start", run: 2 },
      { ts: 4000, source: "bugfix", type: "run_end", run: 2, result: "changed", tokens: 1200 },
    ]);
    assert.match(headerOf(await trail(repo, ["bugfix", "1"])), /peak ctx 110\.0k \(84%\)/);
    assert.doesNotMatch(headerOf(await trail(repo, ["bugfix", "2"])), /peak ctx/);
  } finally {
    restoreAgentDir();
  }
  // The window cannot resolve (an empty agent dir holds no models.json to read): the bare
  // peak, no parenthetical.
  const restore = setEnv("PI_CODING_AGENT_DIR", tmpdir("models-empty-"));
  try {
    const repo = makeRepo();
    await initProject(repo, "trail peak unresolvable");
    writeEvents(repo, [
      { ts: 1000, source: "bugfix", type: "run_start", run: 1 },
      { ts: 2000, source: "bugfix", type: "run_end", run: 1, result: "changed", peakContextTokens: 110_000 },
    ]);
    assert.match(headerOf(await trail(repo, ["bugfix", "1"])), /peak ctx 110\.0k(?! \()/);
  } finally {
    restore();
  }
});

test("the compactions cell carries the row's three shapes", async () => {
  // The row: "a `compactions N (M checkpoint-driven)` cell naming the run's session
  // compactions and, when any were checkpoint-driven, that share (`compactions N` when none
  // were, and the cell dropped when the run reported none)". The fixture's three runs carry
  // 3-with-1, 3-with-none and none.
  assert.match(
    historyRow(),
    /a `compactions N \(M checkpoint-driven\)` cell naming the run's session compactions and, when any were checkpoint-driven, that share \(`compactions N` when none were, and the cell dropped when the run reported none\)/,
  );
  const repo = makeRepo();
  await initProject(repo, "trail compactions");
  writeEvents(repo, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 1 },
    { ts: 2000, source: "bugfix", type: "run_end", run: 1, result: "changed", compactions: 3, checkpointCompactions: 1 },
    { ts: 3000, source: "bugfix", type: "run_start", run: 2 },
    { ts: 4000, source: "bugfix", type: "run_end", run: 2, result: "changed", compactions: 3 },
    { ts: 5000, source: "bugfix", type: "run_start", run: 3 },
    { ts: 6000, source: "bugfix", type: "run_end", run: 3, result: "changed", tokens: 1200 },
  ]);
  assert.match(headerOf(await trail(repo, ["bugfix", "1"])), /compactions 3 \(1 checkpoint-driven\)/);
  assert.match(headerOf(await trail(repo, ["bugfix", "2"])), /compactions 3(?! )/);
  assert.doesNotMatch(headerOf(await trail(repo, ["bugfix", "3"])), /compactions/);
});

test("the ceiling and self-check markers ride the header when the run_end carries them", async () => {
  // The row: "a `cut off at the context ceiling` marker when the run was truncated at its
  // model's ceiling (its `run_end` carries `cutOff`)" and "a `change reverted by the
  // pre-queue self-check` marker when the run's `run_end` carries `selfCheckReverted`".
  assert.match(
    historyRow(),
    /a `cut off at the context ceiling` marker when the run was truncated at its model's ceiling \(its `run_end` carries `cutOff`\)/,
  );
  assert.match(
    historyRow(),
    /a `change reverted by the pre-queue self-check` marker when the run's `run_end` carries `selfCheckReverted`/,
  );
  const repo = makeRepo();
  await initProject(repo, "trail markers");
  writeEvents(repo, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 1 },
    { ts: 2000, source: "bugfix", type: "run_end", run: 1, result: "no_change", cutOff: true },
    { ts: 3000, source: "bugfix", type: "run_start", run: 2 },
    { ts: 4000, source: "bugfix", type: "run_end", run: 2, result: "no_change", selfCheckReverted: true },
    { ts: 5000, source: "bugfix", type: "run_start", run: 3 },
    { ts: 6000, source: "bugfix", type: "run_end", run: 3, result: "no_change" },
  ]);
  const cut = headerOf(await trail(repo, ["bugfix", "1"]));
  assert.match(cut, /no change · cut off at the context ceiling/, "the marker follows the result cell");
  const reverted = headerOf(await trail(repo, ["bugfix", "2"]));
  assert.match(reverted, /no change · change reverted by the pre-queue self-check/);
  const plain = headerOf(await trail(repo, ["bugfix", "3"]));
  assert.doesNotMatch(plain, /cut off at the context ceiling|change reverted by the pre-queue self-check/);
});

test("the billing cell follows the usage cell and drops when the run reported none", async () => {
  // The row: "a `billing subscription` or `billing API` cell when the run's `run_end`
  // carried a billing mode (omitted when the run reported none), placed after the usage
  // cell". The fixture's runs report the two modes and none; the third run's header proves
  // the placement — usage, then billing, then the prompt cell.
  assert.match(
    historyRow(),
    /a `billing subscription` or `billing API` cell when the run's `run_end` carried a billing mode \(omitted when the run reported none\), placed after the usage cell/,
  );
  const repo = makeRepo();
  await initProject(repo, "trail billing");
  writeEvents(repo, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 1 },
    { ts: 2000, source: "bugfix", type: "run_end", run: 1, result: "changed", tokens: 1200, costUsd: 0.03, billing: "subscription" },
    { ts: 3000, source: "bugfix", type: "run_start", run: 2 },
    { ts: 4000, source: "bugfix", type: "run_end", run: 2, result: "changed", tokens: 1200, costUsd: 0.03, billing: "api" },
    { ts: 5000, source: "bugfix", type: "run_start", run: 3 },
    { ts: 6000, source: "bugfix", type: "run_end", run: 3, result: "changed", tokens: 1200, costUsd: 0.03 },
  ]);
  assert.match(headerOf(await trail(repo, ["bugfix", "1"])), /\$0\.03 · billing subscription/);
  assert.match(headerOf(await trail(repo, ["bugfix", "2"])), /\$0\.03 · billing API/);
  assert.doesNotMatch(headerOf(await trail(repo, ["bugfix", "3"])), /billing/);
  // Placement: the billing cell sits between the usage cell and the prompt cell.
  const repo2 = makeRepo();
  await initProject(repo2, "trail billing placement");
  writeEvents(repo2, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 1 },
    {
      ts: 2000, source: "bugfix", type: "run_end", run: 1, result: "changed",
      tokens: 1200, costUsd: 0.03, billing: "subscription", promptTokens: 1200,
    },
  ]);
  assert.match(headerOf(await trail(repo2, ["bugfix", "1"])), /\$0\.03 · billing subscription · prompt 1200 tok/);
});

test("the header names the start model, the selector --model matches", async () => {
  // The row: "the model the run started on when its `run_start` carried one (the selector
  // `history --model` matches and the listing's model column shows)". The fixture's run
  // started on acme/m1: the header's last cell names it, the --json payload carries it, and
  // `--last --model acme/m1` resolves to this very run. A run whose start carried no model
  // names none.
  assert.match(
    historyRow(),
    /the model the run started on when its `run_start` carried one \(the selector `history --model` matches and the listing's model column shows\)/,
  );
  const repo = makeRepo();
  await initProject(repo, "trail model");
  writeEvents(repo, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 1, model: "acme/m1" },
    { ts: 2000, source: "bugfix", type: "run_end", run: 1, result: "changed" },
    { ts: 3000, source: "bugfix", type: "run_start", run: 2 },
    { ts: 4000, source: "bugfix", type: "run_end", run: 2, result: "changed" },
  ]);
  const named = headerOf(await trail(repo, ["bugfix", "1"]));
  assert.match(named, / · acme\/m1$/, "the model cell closes the summary");
  assert.equal(JSON.parse(await trail(repo, ["bugfix", "1"], {}, true)).model, "acme/m1");
  assert.equal(await trail(repo, ["bugfix"], { last: true, model: "acme/m1" }), await trail(repo, ["bugfix", "1"]));
  assert.doesNotMatch(headerOf(await trail(repo, ["bugfix", "2"])), /acme/);
});

test("the trail's events print oldest first", async () => {
  // The row: the header is "followed by the run's events, oldest first". The fixture files
  // two in-run events at ascending timestamps; their rendered lines ascend in the trail.
  assert.match(historyRow(), /followed by the run's events, oldest first/);
  const repo = makeRepo();
  await initProject(repo, "trail order");
  writeEvents(repo, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 1 },
    { ts: 1500, source: "bugfix", type: "review_verdict", head: "aaa", durationMs: 900 },
    { ts: 1600, source: "bugfix", type: "review_verdict", head: "bbb", durationMs: 900 },
    { ts: 2000, source: "bugfix", type: "run_end", run: 1, result: "changed" },
  ]);
  const out = await trail(repo, ["bugfix", "1"]);
  const lines = out.trimEnd().split("\n");
  assert.match(lines[0]!, /bugfix run #1 — merged/, "the header leads");
  const first = lines.findIndex((line) => line.includes("aaa"));
  const second = lines.findIndex((line) => line.includes("bbb"));
  assert.ok(first > 0 && second > first, `the events print oldest first: ${out}`);
  assert.match(lines[lines.length - 1]!, /run_end|changed|merged/, "the run's end closes the block");
});

// --- the additions: --stat / --patch, --transcript with --prompt and --grep

test("--stat and --patch append the commit's summary and patch, patch after stat", async () => {
  // The row: "`--stat` appends the run's commit's per-file `git show --stat` summary;
  // `--patch` appends that commit's full patch (after the `--stat` summary when both are
  // given)". The fixture commits one known file, so the stat block must name that file and
  // the patch block must carry its diff — both derived from the fixture's own commit.
  assert.match(historyRow(), /`--stat` appends the run's commit's per-file `git show --stat` summary/);
  assert.match(historyRow(), /`--patch` appends that commit's full patch \(after the `--stat` summary when both are given\)/);
  const repo = makeRepo();
  await initProject(repo, "trail stat patch");
  fs.writeFileSync(path.join(repo, "trail-note.txt"), "trail note\n");
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "bugfix: trail note");
  const sha = sh(repo, "git", "rev-parse", "HEAD");
  writeEvents(repo, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 1 },
    { ts: 1500, source: "bugfix", type: "merge_queued", commit: sha, summary: "the note" },
    { ts: 2000, source: "bugfix", type: "run_end", run: 1, result: "changed" },
  ]);
  const plain = await trail(repo, ["bugfix", "1"]);
  const stat = await trail(repo, ["bugfix", "1"], { stat: true });
  const patch = await trail(repo, ["bugfix", "1"], { patch: true });
  const both = await trail(repo, ["bugfix", "1"], { stat: true, patch: true });
  assert.ok(stat.startsWith(plain.trimEnd()), "the header and trail are unchanged ahead of the footer");
  assert.ok(stat.includes(`commit ${sha.slice(0, 8)}`), "the header names the pinned commit");
  assert.match(stat, /trail-note\.txt \|/, "the stat block names the fixture's file");
  assert.match(patch, /diff --git a\/trail-note\.txt b\/trail-note\.txt/);
  assert.match(patch, /^\+trail note$/m);
  assert.ok(
    both.indexOf("trail-note.txt |") < both.indexOf("diff --git"),
    "the stat block precedes the patch block when both are given",
  );
  const statJson = JSON.parse(await trail(repo, ["bugfix", "1"], { stat: true }, true));
  const patchJson = JSON.parse(await trail(repo, ["bugfix", "1"], { patch: true }, true));
  const bothJson = JSON.parse(await trail(repo, ["bugfix", "1"], { stat: true, patch: true }, true));
  assert.match(statJson.stat, /trail-note\.txt \|/);
  assert.equal("patch" in statJson, false);
  assert.match(patchJson.patch, /diff --git/);
  assert.equal("stat" in patchJson, false);
  assert.ok("stat" in bothJson && "patch" in bothJson, "both footers ride the payload when both are asked");
  assert.equal("stat" in JSON.parse(await trail(repo, ["bugfix", "1"], {}, true)), false);
});

test("--transcript appends the run-window's entries; --prompt and --grep narrow it", async () => {
  // The row: "`--transcript` appends the agent transcript of the runs that started inside
  // that run's window ... and `--prompt` with it also shows each agent run's exact prompt
  // text; `--grep <text>` with it keeps only the transcript entries containing the text
  // (case-insensitive, each under its agent run's separator, like `logs --transcript
  // --grep`)". The fixture files one agent run per window; run #2's transcript shows only
  // its own window's text, its prompt text joins with --prompt, and an uppercase grep keeps
  // only the case-insensitive match under a separator line.
  assert.match(
    historyRow(),
    /`--transcript` appends the agent transcript of the runs that started inside that run's window/,
  );
  assert.match(historyRow(), /and `--prompt` with it also shows each agent run's exact prompt text/);
  assert.match(
    historyRow(),
    /`--grep <text>` with it keeps only the transcript entries containing the text \(case-insensitive, each under its agent run's separator, like `logs --transcript --grep`\)/,
  );
  const repo = makeRepo();
  await initProject(repo, "trail transcript");
  writeEvents(repo, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 1 },
    { ts: 2000, source: "bugfix", type: "run_end", run: 1, result: "changed" },
    { ts: 3000, source: "bugfix", type: "run_start", run: 2 },
    { ts: 4000, source: "bugfix", type: "run_end", run: 2, result: "changed" },
  ]);
  const seg = (ts: number, asked: string, said: string) => [
    { type: "tumwater_run", kind: "author", agent: "pi", ts },
    { type: "agent_start" },
    { type: "message_end", message: { role: "user", content: [{ type: "text", text: asked }], timestamp: ts } },
    { type: "message_end", message: { role: "assistant", content: [{ type: "text", text: said }], timestamp: ts } },
  ];
  writeLogLines(piLogPath(repo, "bugfix"), [
    ...seg(1500, "asked-one", "said-one"),
    ...seg(3500, "asked-two", "said-two"),
    {
      type: "message_end",
      message: { role: "assistant", content: [{ type: "text", text: "alpha-two" }], timestamp: 3600 },
    },
  ]);
  const out = await trail(repo, ["bugfix", "2"], { transcript: true });
  assert.match(out, /said-two/, "the run-window's entry renders");
  assert.doesNotMatch(out, /said-one/, "the earlier window's entry does not");
  const prompted = await trail(repo, ["bugfix", "2"], { transcript: true, prompt: true });
  assert.ok(prompted.includes("asked-two"), "the exact prompt text shows with --prompt");
  assert.ok(prompted.indexOf("asked-two") < prompted.indexOf("said-two"), "the prompt precedes the reply");
  assert.doesNotMatch(out, /asked-two/, "the prompt stays out without --prompt");
  const grepped = await trail(repo, ["bugfix", "2"], { transcript: true, grep: "SAID" });
  assert.match(grepped, /said-two/, "the grep match is case-insensitive");
  assert.doesNotMatch(grepped, /alpha-two/, "the non-matching entry drops");
  assert.match(grepped, /^── .+ ──$/m, "each match sits under its agent run's separator");
});

test("a rotated-out start notes its miss instead of a transcript", async () => {
  // The row: the transcript rendering notes "rotated-out runs". A run whose start the log no
  // longer holds cannot bound a window, so its --transcript prints the rotation note.
  assert.match(historyRow(), /the role's `logs --transcript` rendering, rotated-out runs noted/);
  const repo = makeRepo();
  await initProject(repo, "trail transcript rotated");
  writeEvents(repo, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 1 },
    { ts: 2000, source: "bugfix", type: "run_end", run: 1, result: "changed" },
    { ts: 5000, source: "bugfix", type: "run_end", run: 2, result: "changed" },
  ]);
  const out = await trail(repo, ["bugfix", "2"], { transcript: true });
  assert.match(out, /\(no transcript: run 2's start rotated out of the event log\)/);
});

test("--json adds the transcript array only with --transcript", async () => {
  // The row: "`--json` adds a `transcript` array". The payload carries the found lines under
  // that key with --transcript and omits the key without it.
  assert.match(historyRow(), /`--json` adds a `transcript` array/);
  const repo = makeRepo();
  await initProject(repo, "trail transcript json");
  writeEvents(repo, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 1 },
    { ts: 2000, source: "bugfix", type: "run_end", run: 1, result: "changed" },
  ]);
  writeLogLines(piLogPath(repo, "bugfix"), [
    { type: "tumwater_run", kind: "author", agent: "pi", ts: 1500 },
    { type: "agent_start" },
    {
      type: "message_end",
      message: { role: "assistant", content: [{ type: "text", text: "said-one" }], timestamp: 1500 },
    },
  ]);
  const withIt = JSON.parse(await trail(repo, ["bugfix", "1"], { transcript: true }, true));
  assert.ok(Array.isArray(withIt.transcript), "the payload carries a transcript array");
  assert.ok(withIt.transcript.join("\n").includes("said-one"), "the array carries the found lines");
  const plain = JSON.parse(await trail(repo, ["bugfix", "1"], {}, true));
  assert.equal("transcript" in plain, false, "the key is absent without --transcript");
});

// --- the --json payload's model field and the not-found sentences

test("--json's model field is null when the start carries none or rotated out", async () => {
  // The row: "a `model` field names the model the run started on, `null` when the start
  // carries none or sits outside the scanned window". The fixture's second run started with
  // no model and its third keeps only its end (the start rotated out): both payloads read
  // null where the first names its selector.
  assert.match(
    historyRow(),
    /a `model` field names the model the run started on, `null` when the start carries none or sits outside the scanned window/,
  );
  const repo = makeRepo();
  await initProject(repo, "trail json model");
  writeEvents(repo, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 1, model: "acme/m1" },
    { ts: 2000, source: "bugfix", type: "run_end", run: 1, result: "changed" },
    { ts: 3000, source: "bugfix", type: "run_start", run: 2 },
    { ts: 4000, source: "bugfix", type: "run_end", run: 2, result: "changed" },
    { ts: 5000, source: "bugfix", type: "run_end", run: 3, result: "changed" },
  ]);
  assert.equal(JSON.parse(await trail(repo, ["bugfix", "1"], {}, true)).model, "acme/m1");
  assert.equal(JSON.parse(await trail(repo, ["bugfix", "2"], {}, true)).model, null);
  assert.equal(JSON.parse(await trail(repo, ["bugfix", "3"], {}, true)).model, null);
});

test("--json prints null when the log holds no such run", async () => {
  // The row: the payload is "`null` when the log holds no such run" — the parseable
  // document the miss owes under --json, beside the prose not-found line the same miss
  // prints without it.
  assert.match(historyRow(), /`null` when the log holds no such run/);
  const repo = makeRepo();
  await initProject(repo, "trail json miss");
  writeEvents(repo, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 1 },
    { ts: 2000, source: "bugfix", type: "run_end", run: 1, result: "changed" },
  ]);
  assert.equal(JSON.parse(await trail(repo, ["bugfix", "99"], {}, true)), null);
});

test("the not-found sentences for a missed numbered run and an empty --last scan", async () => {
  // The numbered miss and the --last miss each owe their own sentence — the run number vs
  // the newest-completed-run scan — at exit 0, history's empty-output convention.
  const repo = makeRepo();
  await initProject(repo, "trail not found");
  writeEvents(repo, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 1, model: "acme/m2" },
    { ts: 2000, source: "bugfix", type: "run_end", run: 1, result: "changed" },
  ]);
  assert.equal(
    await trail(repo, ["bugfix", "99"]),
    "no run #99 for bugfix in the scanned window (the retained log may have rotated past it)\n",
  );
  const empty = makeRepo();
  await initProject(empty, "trail last miss");
  assert.equal(
    await trail(empty, ["bugfix"], { last: true }),
    "no completed run for bugfix in the scanned window (the retained log may have rotated past it)\n",
  );
  assert.equal(
    await trail(empty, [], { last: true }),
    "no completed run for any role in the scanned window (the retained log may have rotated past it)\n",
  );
  // The composed scan names both filters, result before model, the row's composition order.
  assert.equal(
    await trail(repo, ["bugfix"], { last: true, result: "problems", model: "acme/m1" }),
    'no completed run with result "problems" on model "acme/m1" for bugfix in the scanned window (the retained log may have rotated past it)\n',
  );
});

test("--last opens the newest completed run; --result/--model compose and open the latest failure", async () => {
  // The row: "`tumwater history <role> --last` shows the newest completed run's trail
  // instead of numbering one; ... `--last --result <class>[,...]` picks the newest run in
  // the listed outcome classes ...; `--last --model <selector>[,...]` picks the newest run
  // that started on a listed model, and composes with `--result`". The fixture's four runs
  // span two models and three outcome classes; each resolved output must equal the numbered
  // form of the run the rule picks — derived from the fixture, never from the emitter.
  assert.match(
    historyRow(),
    /`tumwater history <role> --last` shows the newest completed run's trail instead of numbering one/,
  );
  assert.match(
    historyRow(),
    /`--last --result <class>\[,\.\.\.\]` picks the newest run in the listed outcome classes/,
  );
  assert.match(
    historyRow(),
    /`--last --model <selector>\[,\.\.\.\]` picks the newest run that started on a listed model, and composes with `--result`/,
  );
  const repo = makeRepo();
  await initProject(repo, "trail last compose");
  writeEvents(repo, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 1, model: "a1" },
    { ts: 2000, source: "bugfix", type: "run_end", run: 1, result: "changed" },
    { ts: 3000, source: "bugfix", type: "run_start", run: 2, model: "a2" },
    { ts: 4000, source: "bugfix", type: "run_end", run: 2, result: "error" },
    { ts: 5000, source: "bugfix", type: "run_start", run: 3, model: "a1" },
    { ts: 6000, source: "bugfix", type: "run_end", run: 3, result: "error" },
    { ts: 7000, source: "bugfix", type: "run_start", run: 4, model: "a2" },
    { ts: 8000, source: "bugfix", type: "run_end", run: 4, result: "no_change" },
  ]);
  assert.equal(await trail(repo, ["bugfix"], { last: true }), await trail(repo, ["bugfix", "4"]));
  // Run 3 is the newest problems-class run (error); run 2 is the newest on a2 among them.
  assert.equal(await trail(repo, ["bugfix"], { last: true, result: "problems" }), await trail(repo, ["bugfix", "3"]));
  assert.equal(await trail(repo, ["bugfix"], { last: true, model: "a2" }), await trail(repo, ["bugfix", "4"]));
  assert.equal(
    await trail(repo, ["bugfix"], { last: true, model: "a2", result: "problems" }),
    await trail(repo, ["bugfix", "2"]),
  );
});

test("bare --last opens the newest run of any role, the team's latest failure twin", async () => {
  // The row: "`tumwater history --last` with no role shows the newest completed run of any
  // role (`history --last --result problems` opens the team's latest failure)". The fixture's
  // newest run belongs to another role entirely; the problems scan reaches across roles.
  assert.match(
    historyRow(),
    /`tumwater history --last` with no role shows the newest completed run of any role \(`history --last --result problems` opens the team's latest failure\)/,
  );
  const repo = makeRepo();
  await initProject(repo, "trail last any role");
  writeEvents(repo, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 1, model: "a1" },
    { ts: 2000, source: "bugfix", type: "run_end", run: 1, result: "error" },
    { ts: 3000, source: "qa", type: "run_start", run: 1 },
    { ts: 4000, source: "qa", type: "run_end", run: 1, result: "no_change" },
  ]);
  assert.equal(await trail(repo, [], { last: true }), await trail(repo, ["qa", "1"]));
  assert.equal(await trail(repo, [], { last: true, result: "problems" }), await trail(repo, ["bugfix", "1"]));
});

// --- the follow rules: the repaint, the first-frame pin and the --json refusal

test("the trail follow repaints every couple of seconds until the process that started it exits", async (t: TestContext) => {
  // The row: "-f/--follow repaints that same trail every couple of seconds until Ctrl+C or
  // the process that started it exits (a backgrounded follow does not outlive its parent,
  // like `status -f` ...)". The cadence is the shared follow view's fixed interval and the
  // parent-death watch the seam drives; the mock-clock drive ends the follow when the fake
  // parent flips away, and nothing repaints after.
  assert.match(
    historyRow(),
    /-f\/--follow` repaints that same trail every couple of seconds until Ctrl\+C or the process that started it exits/,
  );
  assert.match(historyRow(), /a backgrounded follow does not outlive its parent, like `status -f`/);
  const follow = fileUnder(ROOT, "src/follow.ts");
  assert.match(follow, /FOLLOW_VIEW_INTERVAL_MS = 2000/, "the repaint cadence is two seconds");
  assert.match(
    fileUnder(ROOT, "src/history/run-detail.ts"),
    /followView\(\(\) => runDetailFrame/,
    "the trail follow drives the shared repaint loop",
  );
  const repo = makeRepo();
  await initProject(repo, "trail follow repaint");
  writeEvents(repo, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 3 },
    { ts: 2000, source: "bugfix", type: "run_end", run: 3, result: "no_change" },
  ]);
  // The parent starts at the supervisor's pid when the suite runs supervised (the death watch
  // compares the seam ppid against it), so only the flip ends the follow.
  const parent = { value: expectedSupervisorPid() ?? 4242 };
  const out = await runFollowedView(
    t,
    (seams) => cmdRunDetail(repo, ["bugfix", "3"], false, { follow: true }, seams),
    followSeams(() => parent.value),
    (o) => (o.match(/bugfix run #3 — /g) ?? []).length,
    2,
    () => (parent.value = 1),
  );
  assert.ok(out.includes("bugfix run #3 — no change"), "the trail's header repaints");
  assert.ok(!out.includes(CLEAR), "a piped follow prints no clear-screen");
  assert.equal(process.exitCode ?? 0, 0, "a parent-death exit leaves the exit code at 0");
});

test("with --last the follow pins the run resolved on its first frame", async (t: TestContext) => {
  // The row: the follow "pins the run it resolved on its first frame, so with `--last` a
  // newer completed run does not take over the view". The fixture's run #3 completes before
  // the follow starts; run #4 completes between frames, and the repaint stays on #3.
  assert.match(
    historyRow(),
    /pins the run it resolved on its first frame, so with `--last` a newer completed run does not take over the view/,
  );
  const repo = makeRepo();
  await initProject(repo, "trail follow pin");
  writeEvents(repo, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 3 },
    { ts: 2000, source: "bugfix", type: "run_end", run: 3, result: "no_change" },
  ]);
  // The parent starts at the supervisor's pid when the suite runs supervised, so only the
  // flip ends the follow.
  const parent = { value: expectedSupervisorPid() ?? 4242 };
  await withFollowHarness(
    t,
    () => cmdRunDetail(repo, ["bugfix"], false, { last: true, follow: true }, followSeams(() => parent.value)),
    () => (parent.value = 1),
    async (h) => {
      let out = await h.wait((o) => o.includes("bugfix run #3"));
      // A newer completed run lands mid-follow: --last would resolve it on a rerun, but the
      // follow keeps pinning #3.
      fs.appendFileSync(
        eventsLogPath(repo),
        JSON.stringify({ ts: 4000, source: "bugfix", type: "run_start", run: 4 }) + "\n" +
          JSON.stringify({ ts: 5000, source: "bugfix", type: "run_end", run: 4, result: "no_change" }) + "\n",
      );
      for (let guard = 0; guard < 10_000 && (out.match(/bugfix run #3 — /g) ?? []).length < 3; guard++) {
        h.step(5); // retired-name-ok: node:test mock clock
        out = h.cap.out();
      }
      assert.ok((out.match(/bugfix run #3 — /g) ?? []).length >= 3, "the pinned run's trail keeps repainting");
      assert.ok(!out.includes("run #4"), "the newer completed run does not take over the view");
      await h.end();
    },
  );
});

test("the trail follow refuses --json because the live form is read-only", async () => {
  // The row: the follow "refuses `--json` because the live form is read-only". The refusal
  // is the dispatcher's, so it runs through the real CLI process — the in-process command
  // never sees --json and -f together.
  assert.match(historyRow(), /it refuses `--json` because the live form is read-only/);
  const repo = makeRepo();
  await initProject(repo, "trail follow json");
  writeEvents(repo, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 3 },
    { ts: 2000, source: "bugfix", type: "run_end", run: 3, result: "no_change" },
  ]);
  const r = await cli(repo, "history", "bugfix", "3", "-f", "--json");
  assert.equal(r.code, 1, "the refusal fails");
  assert.match(r.stderr, /history --json prints one document; -f\/--follow repaints a live view/);
  assert.ok(!r.stdout.includes("bugfix run #3"), "no frame printed");
});

// --- the merge tail: the verdict, the landed sha, the latency, the revert, the review queue

test("a waiting run shows its verdict and outcome once the merge finishes", async () => {
  // The row: "a run waiting to merge shows its merge verdict and outcome line once the
  // merge finishes". The fixture's run ends queued; the merge_done event resolves its
  // verdict into the header's result cell and the outcome line closes the trail.
  assert.match(
    historyRow(),
    /a run waiting to merge shows its merge verdict and outcome line once the merge finishes/,
  );
  const repo = makeRepo();
  await initProject(repo, "trail merge verdict");
  writeEvents(repo, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 1 },
    { ts: 1100, source: "bugfix", type: "merge_queued", commit: "sha1abcdef", summary: "the fix" },
    { ts: 1200, source: "bugfix", type: "run_end", run: 1, result: "queued" },
    { ts: 1300, source: "bugfix", type: "merge_done", commit: "sha1abcdef", result: "changed" },
  ]);
  const out = await trail(repo, ["bugfix", "1"]);
  assert.match(headerOf(out), /bugfix run #1 — merged/, "the verdict names the merge's result");
  const lines = out.trimEnd().split("\n");
  assert.match(lines[lines.length - 1]!, /merge of sha1abc\w* done/, "the outcome line closes the trail");
});

test("a rebased merge names the landed sha as merged as <sha>", async () => {
  // The row: "the header names the landed sha (`merged as <sha>`, the one `tumwater revert`
  // takes) when a rebased merge put the change on main under a different sha than the run's
  // commit". The queue's bookkeeping keeps the pin's sha on merge_done while the `merged`
  // event carries main's rebased head — the shape the merge slot and merge-to-main log. The
  // fixture's run #1 merged under a different sha than it pinned; run #2's merge kept its
  // pin, so no cell names a second sha.
  assert.match(
    historyRow(),
    /the header names the landed sha \(`merged as <sha>`, the one `tumwater revert` takes\) when a rebased merge put the change on main under a different sha than the run's commit/,
  );
  const pinned = `aaaaaaa1${"0".repeat(32)}`;
  const rebased = `bbbbbbb2${"0".repeat(32)}`;
  const repo = makeRepo();
  await initProject(repo, "trail merged as");
  writeEvents(repo, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 1 },
    { ts: 1100, source: "bugfix", type: "merge_queued", commit: pinned, summary: "the fix" },
    { ts: 1200, source: "bugfix", type: "run_end", run: 1, result: "queued" },
    { ts: 1300, source: "bugfix", type: "merged", commit: rebased, summary: "the fix" },
    { ts: 1400, source: "bugfix", type: "merge_done", commit: pinned, result: "changed", durationMs: 10_000 },
    { ts: 2000, source: "bugfix", type: "run_start", run: 2 },
    { ts: 2100, source: "bugfix", type: "merge_queued", commit: rebased, summary: "same sha" },
    { ts: 2200, source: "bugfix", type: "run_end", run: 2, result: "queued" },
    { ts: 2300, source: "bugfix", type: "merged", commit: rebased, summary: "same sha" },
    { ts: 2400, source: "bugfix", type: "merge_done", commit: rebased, result: "changed", durationMs: 10_000 },
  ]);
  const rebasedHeader = headerOf(await trail(repo, ["bugfix", "1"]));
  assert.match(rebasedHeader, /commit aaaaaaa1 · merged as bbbbbbb2/);
  const sameHeader = headerOf(await trail(repo, ["bugfix", "2"]));
  assert.doesNotMatch(sameHeader, /merged as/, "a merge that kept the pin names no second sha");
});

test("the header adds merged <span> after the run for a landed change", async () => {
  // The row: the header "adds `merged <span> after the run` (the end-of-run → on-main
  // time ...) when the change has a landing event". The fixture's queued run's `merged`
  // event sits 9_400ms after its end inside the merge's window; the payload carries that
  // exact span and the header the cell. A run whose change has no landing event names none.
  assert.match(
    historyRow(),
    /adds `merged <span> after the run` \(the end-of-run → on-main time, the per-change twin of the day report's `Merge wait median`\) when the change has a landing event/,
  );
  const repo = makeRepo();
  await initProject(repo, "trail merged span");
  writeEvents(repo, [
    { ts: 1_000_000, source: "bugfix", type: "run_start", run: 1 },
    { ts: 1_000_050, source: "bugfix", type: "merge_queued", commit: "sha1abcdef", summary: "the fix" },
    { ts: 1_000_100, source: "bugfix", type: "run_end", run: 1, result: "queued", durationMs: 100 },
    { ts: 1_009_500, source: "bugfix", type: "merged", commit: "sha1abcdef", summary: "the fix" },
    { ts: 1_010_000, source: "bugfix", type: "merge_done", commit: "sha1abcdef", result: "changed", durationMs: 10_000 },
    { ts: 2_000_000, source: "bugfix", type: "run_start", run: 2 },
    { ts: 2_001_000, source: "bugfix", type: "run_end", run: 2, result: "changed" },
  ]);
  const header = headerOf(await trail(repo, ["bugfix", "1"]));
  assert.match(header, / · merged \d+s after the run$/, "the latency cell names the span");
  const payload = JSON.parse(await trail(repo, ["bugfix", "1"], {}, true));
  // The span is the fixture's own arithmetic: merged.ts − end.ts = 1_009_500 − 1_000_100.
  assert.equal(payload.mergeAfterRunMs, 1_009_500 - 1_000_100);
  assert.doesNotMatch(headerOf(await trail(repo, ["bugfix", "2"])), /after the run/);
});

test("an operator_revert names reverted <sha> (by operator)", async () => {
  // The row: "— when the operator later reverted it (`operator_revert`) — `reverted <sha>
  // (by operator)`". The fixture's revert event names the run's pinned sha under the run's
  // role; the header closes with the cell. A run nothing reverted names none.
  assert.match(
    historyRow(),
    /when the operator later reverted it \(`operator_revert`\) — `reverted <sha> \(by operator\)`/,
  );
  const pinned = `abcdef12${"0".repeat(32)}`;
  const repo = makeRepo();
  await initProject(repo, "trail reverted");
  writeEvents(repo, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 1 },
    { ts: 1100, source: "bugfix", type: "merge_queued", commit: pinned, summary: "the fix" },
    { ts: 1200, source: "bugfix", type: "run_end", run: 1, result: "changed" },
    {
      ts: 1300, source: "tumwater", type: "operator_revert", commit: pinned,
      revert: `rev${"1".repeat(32)}`, runner: "bugfix", subject: "tumwater(bugfix): the fix",
    },
    { ts: 2000, source: "bugfix", type: "run_start", run: 2 },
    { ts: 2100, source: "bugfix", type: "merge_queued", commit: "9999999900000000", summary: "untouched" },
    { ts: 2200, source: "bugfix", type: "run_end", run: 2, result: "changed" },
  ]);
  assert.match(headerOf(await trail(repo, ["bugfix", "1"])), / · reverted abcdef12 \(by operator\)$/);
  assert.doesNotMatch(headerOf(await trail(repo, ["bugfix", "2"])), /reverted/);
});

test("the post-merge review queue's four cells and its absence", async () => {
  // The row: "when the landed commit still sits in the post-merge review queue —
  // `post-merge review pending`, `post-merge review failing (N failed review runs)`,
  // `post-merge review rejected — <first reason>`, or `post-merge review fixed as <sha>`,
  // absent when the queue holds no entry for the landed commit". Each fixture repo queues
  // one entry for the run's pinned sha in one of the four states (the state the queue's own
  // fields define), plus a repo whose queue holds another commit's entry.
  assert.match(
    historyRow(),
    /when the landed commit still sits in the post-merge review queue — `post-merge review pending`, `post-merge review failing \(N failed review runs\)`, `post-merge review rejected — <first reason>`, or `post-merge review fixed as <sha>`, absent when the queue holds no entry for the landed commit/,
  );
  const pinned = `aaaaaaa1${"0".repeat(32)}`;
  const fixedSha = `ffffffff${"0".repeat(32)}`;
  const reviewRepo = async (entry: unknown): Promise<string> => {
    const repo = makeRepo();
    await initProject(repo, "trail post review");
    writeEvents(repo, [
      { ts: 1000, source: "bugfix", type: "run_start", run: 1 },
      { ts: 1100, source: "bugfix", type: "merge_queued", commit: pinned, summary: "the fix" },
      { ts: 1200, source: "bugfix", type: "run_end", run: 1, result: "queued" },
    ]);
    writeFileDeep(postReviewPath(repo), JSON.stringify({ pending: [entry] }));
    return repo;
  };
  const waiting = await reviewRepo({ commit: pinned, role: "bugfix", summary: "the fix" });
  assert.match(headerOf(await trail(waiting, ["bugfix", "1"])), / · post-merge review pending$/);
  const failing = await reviewRepo({
    commit: pinned, role: "bugfix", summary: "the fix", failures: 2,
  });
  assert.match(
    headerOf(await trail(failing, ["bugfix", "1"])),
    / · post-merge review failing \(2 failed review runs\)$/,
  );
  const rejected = await reviewRepo({
    commit: pinned, role: "bugfix", summary: "the fix", rejected: ["the gate fails", "and again"],
  });
  assert.match(headerOf(await trail(rejected, ["bugfix", "1"])), / · post-merge review rejected — the gate fails$/);
  const fixed = await reviewRepo({ commit: pinned, role: "bugfix", summary: "the fix", fixed: fixedSha });
  assert.match(headerOf(await trail(fixed, ["bugfix", "1"])), / · post-merge review fixed as ffffffff$/);
  const other = await reviewRepo({ commit: `99999999${"0".repeat(32)}`, role: "bugfix", summary: "elsewhere" });
  assert.doesNotMatch(headerOf(await trail(other, ["bugfix", "1"])), /post-merge review/);
});
