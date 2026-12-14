import test from "node:test";
import assert from "node:assert/strict";
import { initProject } from "../src/init/init.js";
import { writeEvents } from "./fixtures/log-fixtures.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { cli } from "./helpers/cli-harness.js";
import { oneLine } from "./helpers/oracles.js";
import { formatTimestamp } from "../src/text/datetime.js";
import { helpTopic } from "../src/cli/cli-help.js";
import { seededHistoryRepo, seedWindowedHistory } from "./fixtures/history-fixtures.js";

// The `history` command's outcome views — --result and --summary — split from
// cli-history-filtering.test.ts (see there for the split) so each file fits the gate's 30 s
// budget.

// --- --result <class>: the outcome filter its dashboard History sibling already has

test("history --result narrows to one outcome class and composes with --json", async () => {
  const repo = await seededHistoryRepo();

  const changes = await cli(repo, "history", "--result", "changes");
  assert.equal(changes.code, 0);
  assert.equal(changes.stdout.trim().split("\n").length, 1);
  assert.match(changes.stdout, /feature\s+#7\s+merged/);

  const merged = await cli(repo, "history", "--result", "merged");
  assert.equal(merged.stdout, changes.stdout, "--result merged filters like the hidden --result changes");

  const none = await cli(repo, "history", "--result", "none");
  assert.equal(none.code, 0);
  assert.equal(none.stdout.trim().split("\n").length, 1);
  assert.match(none.stdout, /clean\s+#3\s+no change/);

  const problems = await cli(repo, "history", "--result", "problems");
  assert.equal(problems.code, 0);
  assert.equal(problems.stdout.trim().split("\n").length, 1);
  assert.match(problems.stdout, /bugfix\s+#9\s+error/);

  // --json swaps in the collector's payload: exactly the filtered rows, no prose or note.
  const json = await cli(repo, "history", "--result", "problems", "--json");
  assert.equal(json.code, 0);
  const payload = JSON.parse(json.stdout) as { rows: Array<{ role: string; result: string }> };
  assert.deepEqual(payload.rows.map((r) => [r.role, r.result]), [["bugfix", "error"]]);
});

test("history --result takes a comma list of outcome classes", async () => {
  const repo = await seededHistoryRepo();
  const none = await cli(repo, "history", "--result", "none");
  const problems = await cli(repo, "history", "--result", "problems");
  const both = await cli(repo, "history", "--result", "none,problems");
  assert.equal(both.code, 0);
  const lines = both.stdout.trim().split("\n");
  // Column widths follow the listed rows, so compare rows with whitespace runs collapsed.
  const flat = (out: string) => out.trim().split("\n").map(oneLine);
  assert.deepEqual(flat(both.stdout), [...flat(problems.stdout), ...flat(none.stdout)]);
  for (const form of [" none , problems ", "none,none,problems"]) {
    assert.equal((await cli(repo, "history", "--result", form)).stdout, both.stdout);
  }
  const json = await cli(repo, "history", "--result", "none,problems", "--json");
  const payload = JSON.parse(json.stdout) as { rows: Array<{ role: string }> };
  assert.equal(payload.rows.length, lines.length);

  const summary = await cli(repo, "history", "--result", "merged,refused", "--summary");
  assert.equal(summary.code, 0);

  const empty = await cli(repo, "history", "--result", "refused,problems", "--role", "clean");
  assert.match(empty.stdout, /no runs with result "refused,problems"/);

  const bad = await cli(repo, "history", "--result", "none,problms");
  assert.equal(bad.code, 1);
  assert.match(bad.stderr, /got "problms"/);
  assert.match(bad.stderr, /problems/);
  const comma = await cli(repo, "history", "--result", ",");
  assert.equal(comma.code, 1);
  assert.match(comma.stderr, /history --result needs a value/);
});

test("--result refused gets its own class, so a deliberate refusal stops folding into problems", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli history refused");
  writeEvents(repo, [
    { ts: Date.now() - 60_000, loop: "feature", type: "run_end", run: 1, result: "refused", summary: "declined" }, // retired-name-ok: legacy event field in a fixture
    { ts: Date.now() - 30_000, loop: "bugfix", type: "run_end", run: 2, result: "error", error: "pi unreachable" }, // retired-name-ok: legacy event field in a fixture
  ]);

  const refused = await cli(repo, "history", "--result", "refused");
  assert.equal(refused.code, 0);
  assert.equal(refused.stdout.trim().split("\n").length, 1);
  assert.match(refused.stdout, /feature\s+#1\s+refused/);

  // The refusal no longer lands in the problems bucket.
  const problems = await cli(repo, "history", "--result", "problems");
  assert.equal(problems.code, 0);
  assert.equal(problems.stdout.trim().split("\n").length, 1);
  assert.match(problems.stdout, /bugfix\s+#2\s+error/);
  assert.doesNotMatch(problems.stdout, /feature/);

  // The JSON payload filters to the refused row alone.
  const json = await cli(repo, "history", "--result", "refused", "--json");
  assert.equal(json.code, 0);
  const payload = JSON.parse(json.stdout) as { rows: Array<{ role: string; result: string }> };
  assert.deepEqual(payload.rows.map((r) => [r.role, r.result]), [["feature", "refused"]]);
});

test("history --result composes with --since and --role", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli history result compose");
  seedWindowedHistory(repo);

  // The 1h window holds feature #3 (changed) and clean #2 (no_change); the class filter keeps
  // only the former.
  const changes = await cli(repo, "history", "--since", "1h", "--result", "changes");
  assert.equal(changes.code, 0);
  const lines = changes.stdout.trim().split("\n");
  assert.equal(lines.length, 1, changes.stdout);
  assert.match(lines[0]!, /feature\s+#3/);
  assert.ok(!changes.stdout.includes("clean"), changes.stdout);

  const scoped = await cli(repo, "history", "--since", "1h", "--role", "clean", "--result", "none");
  assert.equal(scoped.code, 0);
  assert.equal(scoped.stdout.trim().split("\n").length, 1);
  assert.match(scoped.stdout, /clean\s+#2/);
});

test("history --result empty state names the class, never the empty log", async () => {
  const repo = await seededHistoryRepo();

  // The last two scanned rows are bugfix #9 (error) and clean #3 (no_change): `changes` filters
  // both out of a window that held rows, so the wording names the class, not `no runs yet`.
  const none = await cli(repo, "history", "-n", "2", "--result", "changes");
  assert.equal(none.code, 0);
  assert.equal(none.stdout, 'no runs with result "changes"\n');

  // When grep admits rows but the result filter then removes them, the wording names the
  // result filter that emptied the set: `no runs matching "widget"` would be false, feature
  // #7 does match. (The GUI says the same: rows existed, the outcome filter excluded them.)
  const both = await cli(repo, "history", "--grep", "widget", "--result", "problems");
  assert.equal(both.code, 0);
  assert.equal(both.stdout, 'no runs with result "problems"\n');

  // With no grep match either, grep's own wording stays: the pattern is what emptied the set.
  const unmatched = await cli(repo, "history", "--grep", "no such text", "--result", "problems");
  assert.equal(unmatched.code, 0);
  assert.equal(unmatched.stdout, 'no runs matching "no such text"\n');

  // A log holding no runs at all: the result filter removed nothing, so naming the class
  // would blame it for the log's emptiness. The empty-log prose stays.
  const blank = makeRepo();
  await initProject(blank, "cli history result empty log");
  const emptyLog = await cli(blank, "history", "--result", "changes");
  assert.equal(emptyLog.code, 0);
  assert.equal(emptyLog.stdout, "no runs yet\n");

  // A window that scanned no rows: same rule, the window is what the empty state names —
  // matching the dashboard's History view, which reports the window, not the outcome filter.
  const emptyWindow = await cli(repo, "history", "--since", "1s", "--result", "changes");
  assert.equal(emptyWindow.code, 0);
  assert.equal(emptyWindow.stdout, "no runs in 1s\n");
});

test("history --result fails with its own wording for a missing or unknown class", async () => {
  const repo = await seededHistoryRepo();

  const valueless = await cli(repo, "history", "--result");
  assert.equal(valueless.code, 1);
  assert.match(valueless.stderr, /history --result needs a value/);

  const empty = await cli(repo, "history", "--result", "");
  assert.equal(empty.code, 1);
  assert.match(empty.stderr, /history --result needs a value/);

  const bogus = await cli(repo, "history", "--result", "bogus");
  assert.equal(bogus.code, 1);
  assert.match(bogus.stderr, /merged, none, refused, problems/);
  assert.match(bogus.stderr, /got "bogus"/);
  assert.ok(!bogus.stderr.includes("did you mean"), bogus.stderr); // not a near-miss

  // A near-miss of a real result gets the did-you-mean, the same typoSuffix `logs --type` gives.
  const typo = await cli(repo, "history", "--result", "mergd");
  assert.equal(typo.code, 1);
  assert.match(typo.stderr, /merged, none, refused, problems/);
  assert.match(typo.stderr, /got "mergd"/);
  assert.match(typo.stderr, /did you mean `merged`\?/);
});

test("history --summary tallies each role's outcomes over the rows the table would print", async () => {
  const repo = await seededHistoryRepo();
  const when = formatTimestamp(1787222695956);
  const text = await cli(repo, "history", "--summary");
  assert.equal(text.code, 0);
  assert.deepEqual(text.stdout.split("\n").map((l) => l.trimEnd()), [
    "role     runs  changes  none  cut off  self-check reverted  high friction  refused  problems  tokens  prompt tok  pre-edit  cached  peak ctx  compactions  checkpoint compactions   cost  time  median time  last change",
    "bugfix      1        0     0        —                    —              —        0         1       0           —         —       —         —            —                       —  $0.00     —            —  —",
    "clean       1        0     1        —                    —              —        0         0       0           —         —       —         —            —                       —  $0.00     —            —  —",
    `feature     1        1     0        —                    —              —        0         0    2400           —         —       —         —            —                       —  $0.02    4s           4s  ${when}`,
    `total       3        1     1        —                    —              —        0         1    2400           —         —       —         —            —                       —  $0.02    4s           4s  ${when}`,
    "",
  ]);

  const json = await cli(repo, "history", "--summary", "--json");
  const payload = JSON.parse(json.stdout) as { roles: unknown[]; total: unknown };
  assert.equal(payload.roles.length, 3);
  // The timed feature run #7 (run_start 1787222691956 → run_end 1787222695956) folds a 4s span
  // into the summary; the clean and bugfix runs had no start, so only total and feature carry it.
  assert.deepEqual(payload.total, { role: "total", runs: 3, changes: 1, none: 1, refused: 0, problems: 1, tokens: 2400, costUsd: 0.02, durationMs: 4000, medianDurationMs: 4000, lastChangeTs: 1787222695956 });
  const feature = (payload.roles as Array<Record<string, unknown>>).find((r) => r.role === "feature")!;
  assert.equal(feature.medianDurationMs, 4000);
  for (const r of payload.roles as Array<Record<string, unknown>>) {
    if (r.role !== "feature") assert.equal("medianDurationMs" in r, false);
  }

  const byModel = await cli(repo, "history", "--summary", "--by", "model", "--json");
  const modelPayload = JSON.parse(byModel.stdout) as { models: Array<Record<string, unknown>>; total: Record<string, unknown> };
  // The fixture logs no model on its run_start, so every row lands in the null bucket; the
  // null bucket carries the same 4s median the role table shows.
  const nullBucket = modelPayload.models.find((m) => m.model === null)!;
  assert.equal(nullBucket.medianDurationMs, 4000);
  assert.equal(modelPayload.total.medianDurationMs, 4000);

  const scoped = await cli(repo, "history", "--summary", "--role", "feature");
  assert.equal(scoped.stdout.trim().split("\n").length, 3);
  assert.match(scoped.stdout, /^feature /m);

  const problems = await cli(repo, "history", "--summary", "--result", "problems");
  // The problems class is the bugfix error run: no start was logged, so its time cell is a dash.
  assert.match(problems.stdout, /^total +1 +0 +0 +— +— +— +0 +1 +0 +— +— +— +— +— +— +\$0\.00 +— +— +—$/m);
  assert.doesNotMatch(problems.stdout, /^clean/m);
});

// The history stanza enumerates both summary --json payloads' top-level keys — { roles, total }
// for the role grouping, { models, total } for --by model — and the lists must equal the payloads'
// measured keys: a top-level key added to summarizeRunRows/summarizeRunRowsByModel without the
// stanza growing leaves `tumwater help history` readers never learning it exists, the drift class
// the init, questions, bug/plan and backlog keys checks pin.

/** The history topic's two "with --json, { … }" brace lists — role grouping first, --by model
 * second — split into field names. A reworded stanza that breaks the anchor fails loudly rather
 * than matching nothing. */
function historySummaryFieldLists(topic: string): string[][] {
  const matches = [...topic.matchAll(/with --json, \{([^}]*)\}/g)];
  assert.ok(
    matches.length === 2,
    `the history topic no longer carries exactly two "with --json, { … }" brace lists — found ${matches.length}`,
  );
  return matches.map((m) => m[1]!.split(",").map((word) => word.trim()).filter((word) => word.length > 0));
}

/** The init check's drift message, naming the surface whose list moved. */
function assertSummaryKeysOnly(surface: string, helpFields: string[], codeFields: string[]): void {
  assert.deepEqual(
    helpFields,
    codeFields,
    `help history's ${surface} field list drifted from the payload's keys — help says [${helpFields.join(", ")}], ` +
      `code returns [${codeFields.join(", ")}]`,
  );
}

test("history help's summary --json field lists deepEqual the payloads' measured keys", async () => {
  const repo = await seededHistoryRepo();
  const lists = historySummaryFieldLists(oneLine(helpTopic("history")!));

  // The seeded log is non-empty, so --summary --json answers the summary envelope rather than the
  // empty-state { rows: [] } (sayHistory's rows.length > 0 guard, src/history/history.ts).
  const summary = JSON.parse((await cli(repo, "history", "--summary", "--json")).stdout) as Record<string, unknown>;
  assertSummaryKeysOnly("role-grouped summary", lists[0]!, Object.keys(summary));

  const byModel = JSON.parse((await cli(repo, "history", "--summary", "--by", "model", "--json")).stdout) as Record<string, unknown>;
  assertSummaryKeysOnly("--by model summary", lists[1]!, Object.keys(byModel));
});

test("history --summary counts a cut-off run in a `cut off` column while still counting it in `none`", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli history cutoff");
  writeEvents(repo, [
    { ts: 1787222695956, loop: "clean", type: "run_end", run: 1, result: "no_change", cutOff: true }, // retired-name-ok: legacy event field in a fixture
    { ts: 1787222700000, loop: "clean", type: "run_end", run: 2, result: "no_change" }, // retired-name-ok: legacy event field in a fixture
  ]);
  const text = await cli(repo, "history", "--summary");
  const lines = text.stdout.trimEnd().split("\n");
  assert.match(lines[0]!, /cut off/);
  assert.match(lines[1]!, /^clean +2 +0 +2 +1 +— +— +0 +0/);
  const json = await cli(repo, "history", "--summary", "--json");
  const payload = JSON.parse(json.stdout) as { roles: { role: string; none: number; cutOffRuns?: number }[]; total: { none: number; cutOffRuns?: number } };
  assert.deepEqual(
    payload.roles.find((r) => r.role === "clean"),
    { role: "clean", runs: 2, changes: 0, none: 2, cutOffRuns: 1, refused: 0, problems: 0, tokens: 0, costUsd: 0, lastChangeTs: null },
  );
  assert.equal(payload.total.cutOffRuns, 1);
  assert.equal(payload.total.none, 2);
});

test("history --summary keeps the empty-state output on an empty log", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli history summary empty");
  assert.equal((await cli(repo, "history", "--summary")).stdout, "no runs yet\n");
  assert.deepEqual(JSON.parse((await cli(repo, "history", "--summary", "--json")).stdout), { rows: [] });
});

test("history --summary and --summary --by model name an est. cost column when a run reports notional spend", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli history notional");
  writeEvents(repo, [
    { ts: 1787222695956, loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 1000, notionalCostUsd: 0.42, costUsd: 0 }, // retired-name-ok: legacy event field in a fixture
    { ts: 1787222696000, loop: "clean", type: "run_end", run: 1, result: "changed", tokens: 500, notionalCostUsd: 0.08 }, // retired-name-ok: legacy event field in a fixture
    { ts: 1787222700000, loop: "bugfix", type: "run_end", run: 1, result: "changed", tokens: 100 }, // retired-name-ok: legacy event field in a fixture
  ]);
  const text = await cli(repo, "history", "--summary");
  assert.equal(text.code, 0);
  const lines = text.stdout.trimEnd().split("\n");
  assert.match(lines[0]!, /compactions\s+checkpoint compactions\s+cost\s+est\. cost\s+time/);
  assert.match(lines[1]!, /^bugfix\s+1\s+1\s+0\s+—\s+—\s+—\s+0\s+0\s+100\s+—\s+—\s+—\s+—\s+—\s+—\s+\$0\.00\s+—\s+—/);
  assert.match(lines[2]!, /^clean\s+1\s+1\s+0\s+—\s+—\s+—\s+0\s+0\s+500\s+—\s+—\s+—\s+—\s+—\s+—\s+\$0\.00\s+\$0\.08/);
  assert.match(lines[3]!, /^feature\s+1\s+1\s+0\s+—\s+—\s+—\s+0\s+0\s+1000\s+—\s+—\s+—\s+—\s+—\s+—\s+\$0\.00\s+\$0\.42/);
  assert.match(lines[4]!, /^total\s+3\s+3\s+0\s+—\s+—\s+—\s+0\s+0\s+1600\s+—\s+—\s+—\s+—\s+—\s+—\s+\$0\.00\s+\$0\.50/);
  const json = await cli(repo, "history", "--summary", "--json");
  const payload = JSON.parse(json.stdout) as { roles: { role: string; notionalCostUsd?: number }[]; total: { notionalCostUsd?: number } };
  assert.equal(payload.roles.find((r) => r.role === "feature")!.notionalCostUsd, 0.42);
  assert.equal(payload.roles.find((r) => r.role === "clean")!.notionalCostUsd, 0.08);
  assert.equal(payload.roles.find((r) => r.role === "bugfix")!.notionalCostUsd, undefined);
  assert.equal(payload.total.notionalCostUsd, 0.5);
  const byModel = await cli(repo, "history", "--summary", "--by", "model");
  assert.equal(byModel.code, 0);
  // No runs carried a model, so every run lands in the (unknown) bucket; the est. cost column
  // appears once with the window total, not twice.
  const modelLines = byModel.stdout.trimEnd().split("\n");
  assert.match(modelLines[0]!, /compactions\s+checkpoint compactions\s+cost\s+est\. cost\s+time/);
  assert.match(modelLines[1]!, /^\(unknown\)\s+3\s+3\s+0.*\$0\.50/);
  assert.match(modelLines[2]!, /^total\s+3\s+3\s+0.*\$0\.50/);
});

test("history --summary names the checkpoint-driven share of each group's compactions", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli history checkpoint");
  writeEvents(repo, [
    { ts: 1787222695956, loop: "feature", type: "run_end", run: 1, result: "changed", compactions: 4, checkpointCompactions: 3 }, // retired-name-ok: legacy event field in a fixture
    { ts: 1787222700000, loop: "clean", type: "run_end", run: 1, result: "no_change", compactions: 2 }, // retired-name-ok: legacy event field in a fixture
  ]);
  const text = await cli(repo, "history", "--summary");
  assert.equal(text.code, 0);
  const lines = text.stdout.trimEnd().split("\n");
  assert.match(lines[0]!, /compactions\s+checkpoint compactions\s+cost/);
  assert.match(lines[1]!, /^clean\s+1\s+0\s+1\s+—\s+—\s+—\s+0\s+0\s+0\s+—\s+—\s+—\s+—\s+2\s+—/);
  assert.match(lines[2]!, /^feature\s+1\s+1\s+0\s+—\s+—\s+—\s+0\s+0\s+0\s+—\s+—\s+—\s+—\s+4\s+3/);
  assert.match(lines[3]!, /^total\s+2\s+1\s+1\s+—\s+—\s+—\s+0\s+0\s+0\s+—\s+—\s+—\s+—\s+6\s+3/);
  const json = await cli(repo, "history", "--summary", "--json");
  const payload = JSON.parse(json.stdout) as { roles: { role: string; compactions?: number; checkpointCompactions?: number }[]; total: { compactions?: number; checkpointCompactions?: number } };
  assert.equal(payload.roles.find((r) => r.role === "feature")!.checkpointCompactions, 3);
  assert.equal(payload.roles.find((r) => r.role === "clean")!.checkpointCompactions, undefined);
  assert.equal(payload.total.checkpointCompactions, 3);
});

test("history --summary prints prompt tok and cached columns and JSON rows carry positive cache reads", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli history prompt tok");
  writeEvents(repo, [
    { ts: 1787222695956, loop: "feature", type: "run_end", run: 1, result: "changed", promptTokens: 12000, cacheReadTokens: 9000, preEditPromptTokens: 3000, tokens: 100 }, // retired-name-ok: legacy event field in a fixture
    { ts: 1787222696000, loop: "bugfix", type: "run_end", run: 1, result: "changed", promptTokens: 5000 }, // retired-name-ok: legacy event field in a fixture
    { ts: 1787222700000, loop: "clean", type: "run_end", run: 1, result: "no_change" }, // retired-name-ok: legacy event field in a fixture
  ]);
  const text = await cli(repo, "history", "--summary");
  assert.equal(text.code, 0);
  const lines = text.stdout.trimEnd().split("\n");
  assert.match(lines[0]!, /tokens\s+prompt tok\s+pre-edit\s+cached\s+peak ctx/);
  assert.match(lines[1]!, /^bugfix\s+1\s+1\s+0[^\n]*5000\s+—\s+—/);
  assert.match(lines[2]!, /^clean/);
  assert.match(lines[2]!, /—\s+—/);
  assert.match(lines[3]!, /^feature/);
  assert.match(lines[3]!, /12\.0k\s+25%\s+75%/);
  assert.match(lines[4]!, /^total/);
  assert.match(lines[4]!, /17\.0k\s+18%\s+53%/);
  const json = await cli(repo, "history", "--summary", "--json");
  const payload = JSON.parse(json.stdout) as { roles: { role: string; promptTokens?: number; cacheReadTokens?: number; preEditPromptTokens?: number }[]; total: { promptTokens?: number; cacheReadTokens?: number; preEditPromptTokens?: number } };
  assert.equal(payload.roles.find((r) => r.role === "feature")!.promptTokens, 12000);
  assert.equal(payload.roles.find((r) => r.role === "feature")!.cacheReadTokens, 9000);
  assert.equal(payload.roles.find((r) => r.role === "feature")!.preEditPromptTokens, 3000);
  assert.equal(payload.roles.find((r) => r.role === "bugfix")!.promptTokens, 5000);
  assert.equal(payload.roles.find((r) => r.role === "bugfix")!.cacheReadTokens, undefined);
  assert.equal(payload.roles.find((r) => r.role === "bugfix")!.preEditPromptTokens, undefined);
  assert.equal(payload.total.promptTokens, 17000);
  assert.equal(payload.total.cacheReadTokens, 9000);
  assert.equal(payload.total.preEditPromptTokens, 3000);
});

test("history listing Usage cell and --json row carry prompt tokens and cache share", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli history prompt usage");
  writeEvents(repo, [
    { ts: 1787222695956, loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 1234, costUsd: 0.5, promptTokens: 46500, cacheReadTokens: 31000, preEditPromptTokens: 12000 }, // retired-name-ok: legacy event field in a fixture
  ]);
  const text = await cli(repo, "history");
  assert.equal(text.code, 0);
  assert.match(text.stdout, /feature\s+#1\s+merged[^\n]*1234 tok · 46\.5k prompt tok \(67% cached · 26% pre-edit\) · \$0\.50/);
  const json = await cli(repo, "history", "--json");
  assert.equal(json.code, 0);
  const payload = JSON.parse(json.stdout) as { rows: Array<{ usage: string; promptTokens?: number; cacheReadTokens?: number }> };
  assert.equal(payload.rows.length, 1);
  assert.equal(payload.rows[0]!.usage, "1234 tok · 46.5k prompt tok (67% cached · 26% pre-edit) · $0.50");
  assert.equal(payload.rows[0]!.promptTokens, 46500);
  assert.equal(payload.rows[0]!.cacheReadTokens, 31000);
});
