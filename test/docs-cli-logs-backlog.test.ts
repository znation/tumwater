// Pins docs/cli.md's "Check state" table row's `tumwater logs` and `tumwater backlog` claims to
// the code that emits them, so a drifted run_end suffix, window rule, transcript document shape,
// backlog mark, filter or json field breaks a named case instead of silently stale-ing the doc.
// Part 2/4 of the Check-state row pin — the siblings take the row's status/brief (landed:
// test/docs-cli-status.test.ts), reviews/quarantine and role-reference segments in their own
// files. Measured 2026-12-13 against: cmdLogs and cmdLogsTranscript in src/cli/cli-log-
// commands.ts, the run_end line's flags and suffixes in src/events/event-format-run.ts
// (runEndMessage, runEndFlags, runPromptSuffix, runCompactionSuffix) and usagePhrase/usageText
// in src/events/event-format-fragments.ts, compactTokens/wholePercent/usd in src/text/format.ts,
// parseSinceUntilFlags/failOverDurationCap/failUntilShorterThanSince/failFollowJsonRival in
// src/cli/cli-args.ts, LOGS_SINCE_MAX_MS in src/events/event-window.ts, followUntilParentGone in
// src/follow.ts over startParentDeathWatch in src/process/supervisor.ts, createTranscriptFilter/
// createTranscriptRenderer in src/ui/transcript.ts and readTranscriptTail in
// src/ui/transcript-tail.ts, cmdBacklog in src/cli/cli-query-commands.ts,
// renderBacklogMarkdown/renderPlannedSection/
// positionBacklog/readyBacklog/heldBacklog/grepBacklog in src/backlog/backlog-render.ts,
// groupBlockedSeries/partsLabel in src/backlog/backlog-index-data.ts, holdMark/inProgressMark/
// entryHold/backlogHolds/backlogInProgress in src/backlog/backlog-eligibility.ts, roleLabel in
// src/roles/role-labels.ts, and the dashboard twins at GET /api/backlog and GET
// /api/backlog-match in src/gui/gui-routes.ts with the Backlog card's Ready toggle in
// src/ui/gui/gui-client-backlog.ts. The behavior is pinned by cli-logs*.test.ts,
// cli-log-commands*.test.ts and backlog-render.test.ts; this file pins the doc side of the same
// contract. Tests only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fileUnder, repoRoot } from "./helpers/repo-root.js";
import { cliDocRowText, quotedClaim } from "./helpers/doc-claims.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { initProject } from "../src/init/init.js";
import { writeLogLines } from "./fixtures/log-fixtures.js";
import { expectedTimestamp } from "./helpers/oracles.js";
import { captureStdout, expectFailAsync, expectOkAsync } from "./helpers/exit-capture.js";
import { sleep } from "./helpers/wait.js";
import { cmdLogs } from "../src/cli/cli-log-commands.js";
import { cmdBacklog } from "../src/cli/cli-query-commands.js";
import { compactTokens, usd, wholePercent } from "../src/text/format.js";
import { durationLabel } from "../src/text/duration.js";
import { LOGS_SINCE_MAX_MS } from "../src/events/event-window.js";
import { eventsLogPath, piLogPath } from "../src/paths.js";
import { saveRunnerState } from "../src/runner/runner-state.js";
import { loadRunnerState } from "../src/runner/runner-state-load.js";
import { GUI_CLIENT_BACKLOG_JS } from "../src/ui/gui/gui-client-backlog.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));
const DAY = 86_400_000;

/** The "Check state" table row with its whitespace collapsed, so a claim wrapped across the
 * row still matches one regex; a moved row fails the file by name. */
function rowText(): string {
  return cliDocRowText("Check state");
}

/** A fresh project repo for one case. */
async function freshRepo(): Promise<string> {
  const repo = makeRepo();
  await initProject(repo, "docs cli logs backlog pin");
  return repo;
}

/** cmdLogs' stdout for one args array — the row's claims measured through the command itself. */
async function logsOut(repo: string, args: string[]): Promise<string> {
  const out = await expectOkAsync(() => cmdLogs(repo, args));
  return out.stdout;
}

/** cmdBacklog's stdout for one args array. */
async function backlogOut(repo: string, args: string[]): Promise<string> {
  const out = await expectOkAsync(() => cmdBacklog(repo, args));
  return out.stdout;
}

/** Seed the event log with HarnessEvent-shaped objects (written like logEvent does). */
function seedEvents(repo: string, events: readonly Record<string, unknown>[]): void {
  writeLogLines(eventsLogPath(repo), events);
}

/** Seed one role's pi log from pi-event-line objects (the shape readTranscriptTail renders). */
function seedPiLog(repo: string, role: string, lines: readonly unknown[]): void {
  writeLogLines(piLogPath(repo, role), lines);
}

/** One run_end event at `ts` with the given extra fields. */
function runEnd(ts: number, run: number, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { ts, source: "feature", type: "run_end", run, result: "no_change", ...extra };
}

// --- the run_end line's flags and suffixes ---

test("the Check state row's run_end flags: ` (cut off)`, ` (self-check reverted)` and ` (high friction)` after the outcome", async () => {
  const row = rowText();
  quotedClaim(row, "cut-off flag", /appends ` \(cut off\)` after the outcome/);
  quotedClaim(row, "reverted flag", /appends ` \(self-check reverted\)`/);
  quotedClaim(row, "high-friction flag", /appends ` \(high friction\)`/);
  const repo = await freshRepo();
  const now = Date.now();
  seedEvents(repo, [
    runEnd(now - 4000, 1, { cutOff: true }),
    runEnd(now - 3000, 2, { selfCheckReverted: true }),
    runEnd(now - 2000, 3, { cutOff: true, selfCheckReverted: true }),
    // The flags ride right after the outcome, before the explaining payload (the summary).
    runEnd(now - 1000, 4, { result: "changed", summary: "add flags", cutOff: true }),
    // The high-friction flag: its own suffix, riding after the siblings, and beside the
    // payload on a changed run.
    runEnd(now - 900, 5, { highFriction: true }),
    runEnd(now - 800, 6, { result: "changed", summary: "add flags", cutOff: true, highFriction: true }),
    runEnd(now - 700, 7, { result: "changed", summary: "all three", cutOff: true, selfCheckReverted: true, highFriction: true }),
  ]);
  const out = await logsOut(repo, ["-n", "10"]);
  const lines = out.split("\n");
  // "changed" renders as its outcome label "merged"; the suffixes follow it verbatim.
  assert.ok(lines.some((l) => l.endsWith("run #1 no change (cut off)")), out);
  assert.ok(lines.some((l) => l.endsWith("run #2 no change (self-check reverted)")), out);
  assert.ok(lines.some((l) => l.endsWith("run #3 no change (cut off) (self-check reverted)")), out);
  assert.ok(lines.some((l) => l.endsWith("run #4 merged (cut off) — add flags")), out);
  assert.ok(lines.some((l) => l.endsWith("run #5 no change (high friction)")), out);
  assert.ok(lines.some((l) => l.endsWith("run #6 merged (cut off) (high friction) — add flags")), out);
  assert.ok(lines.some((l) => l.endsWith("run #7 merged (cut off) (self-check reverted) (high friction) — all three")), out);
});

test("the Check state row's run_end compactions suffix: ` · compactions N` with ` (M checkpoint-driven)`, clamped", async () => {
  const row = rowText();
  quotedClaim(row, "compactions suffix", /appends ` · compactions N` after the result, payload and usage/);
  quotedClaim(row, "checkpoint share", /` \(M checkpoint-driven\)` when that share is positive/);
  quotedClaim(row, "share clamp", /the share is clamped to the total, never larger/);
  quotedClaim(row, "unchanged total", /a run whose total is absent, zero or negative keeps the line unchanged/);
  const repo = await freshRepo();
  const now = Date.now();
  seedEvents(repo, [
    runEnd(now - 7000, 1), // the bare line every non-positive total must leave unchanged
    runEnd(now - 6000, 2, { compactions: 4, checkpointCompactions: 3 }),
    runEnd(now - 5000, 3, { compactions: 4 }),
    runEnd(now - 4000, 4, { compactions: 2, checkpointCompactions: 5 }), // share above the total
    runEnd(now - 3000, 5, { compactions: 0 }),
    runEnd(now - 2000, 6, { compactions: -1 }),
  ]);
  const out = await logsOut(repo, ["-n", "10"]);
  const lines = out.split("\n");
  assert.ok(lines.some((l) => l.endsWith("run #2 no change · compactions 4 (3 checkpoint-driven)")), out);
  assert.ok(lines.some((l) => l.endsWith("run #3 no change · compactions 4")), out);
  // The share clamps to the total: 5 of 2 reads as 2 of 2, never larger.
  assert.ok(lines.some((l) => l.endsWith("run #4 no change · compactions 2 (2 checkpoint-driven)")), out);
  // Absent, zero and negative totals each keep the line byte-identically bare.
  for (const run of [5, 6]) {
    assert.ok(lines.some((l) => l.endsWith(`run #${run} no change`)), out);
    assert.ok(!lines.some((l) => l.includes(`run #${run} no change ·`)), out);
  }
  assert.ok(lines.some((l) => l.endsWith("run #1 no change")), out);
  assert.ok(!lines.some((l) => l.includes("run #1 no change ·")), out);
});

test("the Check state row's run_end prompt segment: ` · prompt N tok` with ` (M% cached)` and ` (M% pre-edit)` between usage and compactions", async () => {
  const row = rowText();
  quotedClaim(row, "prompt segment", /appends ` · prompt N tok` between usage and compactions/);
  quotedClaim(row, "cached share", /` \(M% cached\)` when its `cacheReadTokens` share is positive/);
  quotedClaim(row, "pre-edit share", /also ` \(M% pre-edit\)` after the cache share/);
  quotedClaim(row, "share join", /joined by ` · `/);
  quotedClaim(row, "prompt clamp", /also clamped to the prompt total/);
  quotedClaim(row, "prompt unchanged", /a run whose prompt total is absent, zero or negative keeps the line unchanged/);
  const repo = await freshRepo();
  const now = Date.now();
  // The full assembly: usage, then the prompt segment with both shares, then compactions.
  const prompt = 12_000;
  const cache = 9_000;
  const preEdit = 3_000;
  seedEvents(repo, [
    runEnd(now - 8000, 1, {
      result: "changed",
      summary: "add usage",
      tokens: 18_400,
      costUsd: 0.37,
      promptTokens: prompt,
      cacheReadTokens: cache,
      preEditPromptTokens: preEdit,
      compactions: 2,
      checkpointCompactions: 1,
    }),
    // Each share clamps to the prompt total: 500 of 100 reads as 100%.
    runEnd(now - 7000, 2, { promptTokens: 100, cacheReadTokens: 500, preEditPromptTokens: 500 }),
    runEnd(now - 6000, 3, { promptTokens: 5_000, cacheReadTokens: 1_000 }),
    runEnd(now - 5000, 4, { promptTokens: 5_000, preEditPromptTokens: 1_000 }),
    runEnd(now - 4000, 5, { promptTokens: 5_000 }),
    runEnd(now - 3000, 6, { promptTokens: 0 }),
    runEnd(now - 2000, 7, { promptTokens: -1 }),
  ]);
  const out = await logsOut(repo, ["-n", "10"]);
  const lines = out.split("\n");
  const full = `run #1 merged — add usage · ${compactTokens(18_400)} tok · ${usd(0.37)}` +
    ` · prompt ${compactTokens(prompt)} tok (${wholePercent(cache, prompt)}% cached · ${wholePercent(preEdit, prompt)}% pre-edit)` +
    ` · compactions 2 (1 checkpoint-driven)`;
  assert.ok(lines.some((l) => l.endsWith(full)), `${out}\nexpected tail: ${full}`);
  assert.ok(lines.some((l) => l.endsWith("run #2 no change · prompt 100 tok (100% cached · 100% pre-edit)")), out);
  assert.ok(lines.some((l) => l.endsWith("run #3 no change · prompt 5000 tok (20% cached)")), out);
  assert.ok(lines.some((l) => l.endsWith("run #4 no change · prompt 5000 tok (20% pre-edit)")), out);
  // No positive share leaves the segment without a parenthetical.
  assert.ok(lines.some((l) => l.endsWith("run #5 no change · prompt 5000 tok")), out);
  // Absent, zero and negative prompt totals each keep the line byte-identically bare.
  for (const run of [6, 7]) {
    assert.ok(lines.some((l) => l.endsWith(`run #${run} no change`)), out);
    assert.ok(!lines.some((l) => l.includes(`run #${run} no change ·`)), out);
  }
});

// --- the --since/--until window rules ---

test("the Check state row's --since cap: a trailing window capped at 7d", async () => {
  const row = rowText();
  quotedClaim(row, "since cap", /shows a trailing window capped at 7d/);
  // The cap the row names is the emitter's own bound, rendered the way the parser echoes it.
  assert.equal(durationLabel(LOGS_SINCE_MAX_MS), "7d");
  const repo = await freshRepo();
  seedEvents(repo, [{ ts: Date.now() - 3_600_000, source: "feature", type: "run_start", run: 1 }]);
  // 7d itself is inside the cap and prints the seeded event.
  assert.ok((await logsOut(repo, ["--since", "7d"])).includes("run #1 started"));
  // One day past the cap fails naming the cap and the asked window.
  const err = await expectFailAsync(() => cmdLogs(repo, ["--since", "8d"]));
  assert.match(err, /logs --since is capped at 7d \(got 8d\)/);
});

test("the Check state row's --until rules: requires --since, must be shorter than it", async () => {
  const row = rowText();
  quotedClaim(row, "until rules", /it requires `--since`, must be shorter than it/);
  const repo = await freshRepo();
  const noSince = await expectFailAsync(() => cmdLogs(repo, ["--until", durationLabel(3 * DAY)]));
  assert.match(noSince, /logs --until requires --since/);
  // An until window reaching or exceeding the since window fails, naming both windows.
  const longer = await expectFailAsync(() => cmdLogs(repo, ["--since", durationLabel(2 * DAY), "--until", durationLabel(3 * DAY)]));
  assert.match(longer, /logs --until \(3d\) must be shorter than --since \(2d\)/);
  const equal = await expectFailAsync(() => cmdLogs(repo, ["--since", durationLabel(3 * DAY), "--until", durationLabel(3 * DAY)]));
  assert.match(equal, /logs --until \(3d\) must be shorter than --since \(3d\)/);
  // The shorter pair passes the rule — the call returning is the assertion (the window itself
  // is pinned by the next case).
  await logsOut(repo, ["--since", durationLabel(4 * DAY), "--until", durationLabel(3 * DAY)]);
});

test("the Check state row's `--since 4d --until 3d` shows one past day", async () => {
  const row = rowText();
  quotedClaim(row, "one past day", /`--since 4d --until 3d` shows one past day/);
  const repo = await freshRepo();
  const now = Date.now();
  seedEvents(repo, [
    { ts: now - 5 * DAY, source: "feature", type: "run_start", run: 1 }, // before the window
    { ts: now - 3.5 * DAY, source: "feature", type: "run_start", run: 2 }, // inside the past day
    { ts: now - 2 * DAY, source: "feature", type: "run_start", run: 3 }, // newer than the until edge
    { ts: now - 3_600_000, source: "feature", type: "run_start", run: 4 }, // newest, outside
  ]);
  const out = await logsOut(repo, ["--since", "4d", "--until", "3d"]);
  assert.ok(out.includes("run #2 started"), out);
  assert.ok(!out.includes("run #1 started"), out);
  assert.ok(!out.includes("run #3 started"), out);
  assert.ok(!out.includes("run #4 started"), out);
});

test("the Check state row's logs --grep/--type/--role/--json composition", async () => {
  const row = rowText();
  quotedClaim(row, "grep composition", /composes with `--since`, `--type`, `--role` and `--json`/);
  quotedClaim(row, "type exact", /only events of that exact event type/);
  quotedClaim(row, "role scoping", /only events filed under that role, a base role id taking its instances too/);
  quotedClaim(row, "json feed", /the event feed as NDJSON, for scripts/);
  const repo = await freshRepo();
  const now = Date.now();
  const events = [
    { ts: now - 4000, source: "feature", type: "run_end", run: 1, result: "changed", summary: "needle one" },
    { ts: now - 3000, source: "feature-2", type: "run_end", run: 2, result: "no_change", summary: "other" },
    { ts: now - 2000, source: "clean", type: "merged", run: 3, commit: "abc1234", summary: "needle three" },
    { ts: now - 1000, source: "feature", type: "run_start", run: 4 },
  ];
  seedEvents(repo, events);
  // All three filters compose: the feature scope takes feature and feature-2, the type keeps
  // only run_end, the grep keeps only the needle summaries — one event survives.
  const out = await logsOut(repo, ["--role", "feature", "--type", "run_end", "--grep", "needle", "--json"]);
  const parsed = out.split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
  assert.equal(parsed.length, 1, out);
  assert.equal(parsed[0]!.type, "run_end");
  assert.equal(parsed[0]!.source, "feature");
  assert.equal(parsed[0]!.run, 1);
  // The type filter alone keeps exactly the run_end events of the scope (feature + feature-2).
  const typed = await logsOut(repo, ["--role", "feature", "--type", "run_end", "--json"]);
  const typedRuns = typed.split("\n").filter(Boolean).map((l) => (JSON.parse(l) as { run: number }).run);
  assert.deepEqual(typedRuns, [1, 2]);
  // The grep alone matches the type id and the rendered line together (eventMatchesGrep).
  const grepped = await logsOut(repo, ["--grep", "needle", "--json"]);
  assert.deepEqual(
    grepped.split("\n").filter(Boolean).map((l) => (JSON.parse(l) as { run: number }).run),
    [1, 3],
  );
});

test("the Check state row's logs -f ends once the process that started it exits", async () => {
  const row = rowText();
  quotedClaim(row, "follow ends with starter", /ends on its own once the shell or process that started it exits, so a backgrounded follow does not outlive it/);
  const repo = await freshRepo();
  const ev = (run: number) => ({ ts: Date.now(), source: "feature", type: "run_start", run });
  writeLogLines(eventsLogPath(repo), [ev(1)]);
  const cap = captureStdout();
  let parent = 4242;
  let done = false;
  try {
    void cmdLogs(repo, ["-f"], { ppid: () => parent, intervalMs: 5 }).then(() => (done = true));
    for (let i = 0; i < 500 && !cap.out().includes("run #1 started"); i++) await sleep(10);
    assert.ok(cap.out().includes("run #1 started"), "the initial window prints");
    assert.equal(done, false, "still following while the parent is alive");
    // The starter exits: the watch sees its pid leave and ends the follow.
    parent = 1;
    for (let i = 0; i < 500 && !done; i++) await sleep(10);
    assert.equal(done, true, "the follow ended once the starter exited");
    const before = cap.out();
    fs.appendFileSync(eventsLogPath(repo), `${JSON.stringify(ev(2))}\n`);
    await sleep(300);
    assert.equal(cap.out(), before, "nothing printed after the follow ended");
  } finally {
    cap.restore();
  }
});

// --- the --transcript view ---

const TS1 = 1_787_222_691_956;
const TS2 = TS1 + 3_600_000;

/** Seed the clean role's pi log with two complete runs: a user prompt and one turn each. */
function seedTwoRuns(repo: string): void {
  seedPiLog(repo, "clean", [
    JSON.stringify({ type: "agent_start" }),
    JSON.stringify({ type: "message_end", message: { role: "user", content: [{ type: "text", text: "PROMPT ONE exact" }], timestamp: TS1 } }),
    JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "turn one" }], stopReason: "stop" } }),
    JSON.stringify({ type: "agent_start" }),
    JSON.stringify({ type: "message_end", message: { role: "user", content: [{ type: "text", text: "PROMPT TWO exact" }], timestamp: TS2 } }),
    JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "turn two" }], stopReason: "stop" } }),
  ]);
}

test("the Check state row's --transcript --prompt shows each run's exact prompt text", async () => {
  const row = rowText();
  quotedClaim(row, "prompt text", /`--prompt` also shows each run's exact prompt text/);
  const repo = await freshRepo();
  seedTwoRuns(repo);
  const sep1 = `── run @ ${expectedTimestamp(TS1)} ──`;
  const withPrompts = await logsOut(repo, ["--transcript", "clean", "--prompt"]);
  // Each prompt lands under its run separator and before that run's turn, verbatim.
  const one = withPrompts.indexOf("PROMPT ONE exact");
  assert.ok(one > -1, withPrompts);
  assert.ok(withPrompts.indexOf(sep1) < one, withPrompts);
  assert.ok(one < withPrompts.indexOf("  turn one"), withPrompts);
  assert.ok(withPrompts.includes("PROMPT TWO exact"), withPrompts);
  // Without --prompt the run prompts never leak into the transcript.
  const plain = await logsOut(repo, ["--transcript", "clean"]);
  assert.ok(!plain.includes("PROMPT ONE exact"), plain);
  assert.ok(!plain.includes("PROMPT TWO exact"), plain);
  assert.ok(plain.includes("  turn one") && plain.includes("  turn two"), plain);
});

test("the Check state row's --transcript --json document: `{ \"transcript\": [...] }`, empty or missing an empty array, a --grep miss one too", async () => {
  const row = rowText();
  quotedClaim(row, "json document", /prints one `{ "transcript": \[\.\.\.\] \}` document of the same rendered lines the text view prints/);
  quotedClaim(row, "empty array", /an empty or missing transcript an empty array, and a `--grep` miss one too/);
  quotedClaim(row, "grep keeps", /`--grep` keeps only the entries containing the text, case-insensitively/);
  const repo = await freshRepo();
  // A missing transcript is an empty array, not prose.
  const missing = JSON.parse(await logsOut(repo, ["--transcript", "clean", "--json"])) as unknown;
  assert.deepEqual(missing, { transcript: [] });
  seedTwoRuns(repo);
  const sep1 = `── run @ ${expectedTimestamp(TS1)} ──`;
  const sep2 = `── run @ ${expectedTimestamp(TS2)} ──`;
  const doc = JSON.parse(await logsOut(repo, ["--transcript", "clean", "--json"])) as { transcript: string[] };
  assert.deepEqual(doc, { transcript: [sep1, "  turn one", sep2, "  turn two"] });
  // A --grep hit keeps the matched entry under its run separator, case-insensitively.
  const hit = JSON.parse(await logsOut(repo, ["--transcript", "clean", "--json", "--grep", "TURN one"])) as { transcript: string[] };
  assert.deepEqual(hit, { transcript: [sep1, "  turn one"] });
  // A --grep miss is an empty array too.
  const miss = JSON.parse(await logsOut(repo, ["--transcript", "clean", "--json", "--grep", "nomatch"])) as unknown;
  assert.deepEqual(miss, { transcript: [] });
});

test("the Check state row's --transcript -f refuses --json", async () => {
  const row = rowText();
  quotedClaim(row, "transcript json refusal", /it refuses `--json` — the document form prints one snapshot/);
  const repo = await freshRepo();
  const err = await expectFailAsync(() =>
    cmdLogs(repo, ["--transcript", "clean", "-f", "--json"], { ppid: () => 4242, intervalMs: 5 }),
  );
  assert.match(err, /logs --transcript --json prints one document; -f\/--follow repaints a live view — drop one of them/);
});

// --- the backlog markdown: marks and the series fold ---

/** One planned entry: heading, blank line, body lines. */
function planEntry(heading: string, bodyLines: readonly string[] = []): string {
  return [`### ${heading}`, "", ...bodyLines, ""].join("\n");
}

function seedBacklogFiles(
  repo: string,
  plans: readonly string[],
  bugs: readonly string[] = [],
  questions: readonly string[] = [],
): void {
  fs.writeFileSync(
    path.join(repo, "PLANS.md"),
    ["# Plans", "", "## Planned", "", ...plans, "## Done", "", "_None yet._", ""].join("\n"),
  );
  fs.writeFileSync(
    path.join(repo, "BUGS.md"),
    ["# Bugs", "", "## Open", "", ...(bugs.length > 0 ? bugs : ["_None yet._"]), "", "## Fixed", "", "_None yet._", ""].join("\n"),
  );
  fs.writeFileSync(
    path.join(repo, "QUESTIONS.md"),
    ["# Questions", "", "## Open", "", ...(questions.length > 0 ? questions : ["_None yet._"]), "", "## Answered", "", "_None yet._", ""].join("\n"),
  );
}

test("the Check state row's backlog markdown marks: the five [blocked: …] wordings and [working on it: feature #2]", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "mark wordings",
    /each blocked entry's heading marked `\[blocked: refused\]`, `\[blocked: needs review\]`, `\[blocked: waiting for a recurrence\]`, `\[blocked: with the director\]`, or `\[blocked: requires …\]`/,
  );
  quotedClaim(row, "working mark", /an entry a role is working on marked `\[working on it: feature #2\]`/);
  const repo = await freshRepo();
  seedBacklogFiles(repo, [
    planEntry("Alpha plan (planned 2026-12-01 by the plan role)", ["**Goal.** Eligible and claimed."]),
    planEntry("Beta plan (planned 2026-12-02 by the plan role)", ["**Refused 2026-12-13 by feature: not worth building**"]),
    planEntry("Gamma plan (planned 2026-12-03 by the plan role)", ["**Needs review 2026-12-13 by feature: too large for one run**"]),
    planEntry("Ser, part 1/3: a (planned 2026-12-04 by the plan role)", ["A lone series part keeps its own heading."]),
    planEntry("Delta plan (planned 2026-12-05 by the plan role; requires Ser 1/3 landed)", ["**Goal.** Waits on Ser."]),
  ], [
    planEntry("Flake stays away (reported 2026-12-08 by the qa role)", ["**Needs review 2026-12-10 by bugfix: waiting for the test to fail again**"]),
    planEntry("Routed onward (reported 2026-12-09 by the qa role)", ["**Director handoff 2026-12-12**"]),
  ]);
  // The claim names the working-on-it mark's runner exactly as the row's example does.
  saveRunnerState(repo, {
    ...loadRunnerState(repo, "feature-2"),
    claim: { file: "PLANS.md", key: "alpha plan", title: "Alpha plan", at: 1, source: "assigned" },
  });
  const md = await backlogOut(repo, []);
  const lines = md.split("\n");
  const heading = (t: string): string | undefined => lines.find((l) => l.startsWith(`### ${t}`));
  assert.equal(heading("Alpha plan (planned 2026-12-01 by the plan role)"), "### Alpha plan (planned 2026-12-01 by the plan role) [working on it: feature #2]");
  assert.equal(heading("Beta plan (planned 2026-12-02 by the plan role)"), "### Beta plan (planned 2026-12-02 by the plan role) [blocked: refused]");
  assert.equal(heading("Gamma plan (planned 2026-12-03 by the plan role)"), "### Gamma plan (planned 2026-12-03 by the plan role) [blocked: needs review]");
  assert.equal(heading("Ser, part 1/3: a (planned 2026-12-04 by the plan role)"), "### Ser, part 1/3: a (planned 2026-12-04 by the plan role)");
  assert.equal(heading("Delta plan (planned 2026-12-05 by the plan role; requires Ser 1/3 landed)"), "### Delta plan (planned 2026-12-05 by the plan role; requires Ser 1/3 landed) [blocked: requires Ser 1/3]");
  assert.equal(heading("Flake stays away (reported 2026-12-08 by the qa role)"), "### Flake stays away (reported 2026-12-08 by the qa role) [blocked: waiting for a recurrence]");
  assert.equal(heading("Routed onward (reported 2026-12-09 by the qa role)"), "### Routed onward (reported 2026-12-09 by the qa role) [blocked: with the director]");
});

test("the Check state row's backlog series fold: two or more requires-blocked unclaimed parts print as one heading while --json lists every entry", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "series fold",
    /a series with two or more unclaimed parts marked `\[blocked: requires …\]` printing as one heading \(`--json` still lists every entry\)/,
  );
  const repo = await freshRepo();
  seedBacklogFiles(repo, [
    planEntry("Ser, part 1/3: a (planned 2026-12-04 by the plan role)", ["First part, eligible."]),
    planEntry("Ser, part 2/3: b (planned 2026-12-04 by the plan role; requires Ser 1/3 landed)", ["Second part, blocked."]),
    planEntry("Ser, part 3/3: c (planned 2026-12-04 by the plan role; requires Ser 2/3 landed)", ["Third part, blocked."]),
  ]);
  const md = await backlogOut(repo, []);
  // The two blocked parts print as one heading at the first part's place, with the part list.
  const foldHeading = "### Ser, 2 blocked parts (2/3–3/3) [blocked: each waits on an earlier part]";
  assert.equal(md.split(foldHeading).length, 2, md);
  assert.ok(md.includes(foldHeading), md);
  assert.ok(md.includes("First part, eligible."), md);
  assert.ok(!md.includes("Second part, blocked."), md);
  assert.ok(!md.includes("Third part, blocked."), md);
  assert.ok(md.includes("_(each blocked series is one heading;"), md);
  // --json still lists every entry, each under its unfiltered position and own hold.
  const doc = JSON.parse(await backlogOut(repo, ["--json"])) as {
    plans: Array<{ position: number; title: string }>;
    holds: { plans: Array<unknown> };
  };
  assert.deepEqual(doc.plans.map((p) => p.position), [1, 2, 3]);
  assert.equal(doc.plans.length, 3);
  assert.deepEqual(doc.holds.plans, [null, { blockedBy: ["Ser 1/3"] }, { blockedBy: ["Ser 2/3"] }]);
});

// --- the backlog --json rows and the filters ---

test("the Check state row's backlog --json rows: position/title/body/hold/inProgress, question askedBy and stamped since/ageDays, parallel holds/inProgress arrays", async () => {
  const row = rowText();
  quotedClaim(row, "plan/bug row fields", /each plan and bug row carrying `position`, `title`, `body`, `hold` and `inProgress`/);
  quotedClaim(row, "question row fields", /a question row carrying `position`, `title`, `body`, `askedBy` and, when the heading carries a filing stamp, `since`\/`ageDays`/);
  quotedClaim(row, "hold meaning", /`hold` the entry's own eligibility hold/);
  quotedClaim(row, "inProgress meaning", /`inProgress` the runner working it \(`null` when no one\)/);
  quotedClaim(row, "parallel arrays", /`holds\.plans`\/`holds\.bugs` and `inProgress\.plans`\/`inProgress\.bugs` arrays parallel to `plans`\/`bugs`/);
  const repo = await freshRepo();
  seedBacklogFiles(repo, [
    planEntry("Alpha plan (planned 2026-12-01 by the plan role)", ["**Goal.** First eligible plan."]),
    "### Undated plan",
    "",
  ], [
    planEntry("An open bug (reported 2026-12-05 by the qa role)", ["**Symptom.** It breaks."]),
  ], [
    planEntry("Which backend? (asked by qa 2026-12-06)", ["_Still open._"]),
    "### Unstamped question",
    "",
  ]);
  saveRunnerState(repo, {
    ...loadRunnerState(repo, "feature-2"),
    claim: { file: "PLANS.md", key: "alpha plan", title: "Alpha plan", at: 1, source: "assigned" },
  });
  const doc = JSON.parse(await backlogOut(repo, ["--json"])) as {
    plans: Array<Record<string, unknown>>;
    bugs: Array<Record<string, unknown>>;
    questions: Array<Record<string, unknown>>;
    holds: { plans: unknown[]; bugs: unknown[] };
    inProgress: { plans: unknown[]; bugs: unknown[] };
  };
  assert.deepEqual(doc.plans[0], {
    position: 1,
    title: "Alpha plan (planned 2026-12-01 by the plan role)",
    body: "**Goal.** First eligible plan.",
    hold: null,
    inProgress: "feature-2",
    since: "2026-12-01",
    ageDays: doc.plans[0]!.ageDays,
  });
  assert.ok(Number.isInteger(doc.plans[0]!.ageDays) && (doc.plans[0]!.ageDays as number) >= 0);
  // An unstamped heading carries no since/ageDays keys at all.
  assert.deepEqual(doc.plans[1], { position: 2, title: "Undated plan", body: "", hold: null, inProgress: null });
  assert.ok(!Object.hasOwn(doc.plans[1]!, "since"));
  assert.deepEqual(doc.bugs[0], {
    position: 1,
    title: "An open bug (reported 2026-12-05 by the qa role)",
    body: "**Symptom.** It breaks.",
    hold: null,
    inProgress: null,
    since: "2026-12-05",
    ageDays: doc.bugs[0]!.ageDays,
  });
  // Question rows carry askedBy (the heading's first word after `asked by`) and the stamp pair.
  assert.equal(doc.questions[0]!.askedBy, "qa");
  assert.equal(doc.questions[0]!.since, "2026-12-06");
  assert.ok(Number.isInteger(doc.questions[0]!.ageDays) && (doc.questions[0]!.ageDays as number) >= 0);
  assert.equal(doc.questions[0]!.title, "Which backend? (asked by qa 2026-12-06)");
  assert.equal(doc.questions[0]!.position, 1);
  assert.equal(doc.questions[1]!.askedBy, null);
  assert.ok(!Object.hasOwn(doc.questions[1]!, "since"));
  // The holds and inProgress arrays stay parallel to the entry arrays.
  assert.deepEqual(doc.holds, { plans: [null, null], bugs: [null] });
  assert.deepEqual(doc.inProgress, { plans: ["feature-2", null], bugs: [null] });
});

test("the Check state row's backlog --ready/--held/--grep keep unfiltered positions, --ready counts the hidden, the pair refuses", async () => {
  const row = rowText();
  quotedClaim(row, "ready meaning", /only the plans and bugs no hold keeps from being picked, with entries a role is working on kept and a count of the hidden ones/);
  quotedClaim(row, "grep keeps position", /`--json` keeps each kept row's unfiltered `position`/);
  quotedClaim(row, "held not with ready", /not with `--ready`/);
  const repo = await freshRepo();
  seedBacklogFiles(repo, [
    planEntry("Beta plan (planned 2026-12-02 by the plan role)", ["**Refused 2026-12-13 by feature: not worth building**"]),
    planEntry("Alpha plan (planned 2026-12-01 by the plan role)", ["**Goal.** Eligible."]),
    planEntry("Gamma plan (planned 2026-12-03 by the plan role)", ["**Needs review 2026-12-13 by feature: too large for one run**"]),
  ]);
  saveRunnerState(repo, {
    ...loadRunnerState(repo, "feature-2"),
    claim: { file: "PLANS.md", key: "alpha plan", title: "Alpha plan", at: 1, source: "assigned" },
  });
  // --ready keeps the claimed eligible entry under its unfiltered position and counts the hidden.
  const md = await backlogOut(repo, ["--ready"]);
  assert.ok(md.includes("### Alpha plan (planned 2026-12-01 by the plan role) [working on it: feature #2]"), md);
  assert.ok(!md.includes("Beta plan"), md);
  assert.ok(!md.includes("Gamma plan"), md);
  assert.ok(md.includes("_(2 held entries hidden; run `tumwater backlog` to see them)_"), md);
  const readyDoc = JSON.parse(await backlogOut(repo, ["--ready", "--json"])) as {
    plans: Array<{ position: number; hold: unknown; inProgress: unknown }>;
    holds: { plans: unknown[] };
    inProgress: { plans: unknown[] };
  };
  assert.deepEqual(
    readyDoc.plans.map((p) => ({ position: p.position, hold: p.hold, inProgress: p.inProgress })),
    [{ position: 2, hold: null, inProgress: "feature-2" }],
  );
  assert.deepEqual(readyDoc.holds.plans, [null]);
  assert.deepEqual(readyDoc.inProgress.plans, ["feature-2"]);
  // --held is the inverse, keeping the held rows' unfiltered positions.
  const heldDoc = JSON.parse(await backlogOut(repo, ["--held", "--json"])) as {
    plans: Array<{ position: number; title: string }>;
    holds: { plans: unknown[] };
  };
  assert.deepEqual(heldDoc.plans.map((p) => p.position), [1, 3]);
  assert.deepEqual(heldDoc.holds.plans, ["refused", "needs-review"]);
  // --grep composes with --ready and --json, keeping the matched row's unfiltered position.
  const grepDoc = JSON.parse(await backlogOut(repo, ["--grep", "beta", "--json"])) as {
    plans: Array<{ position: number; title: string }>;
  };
  assert.deepEqual(grepDoc.plans.map((p) => ({ position: p.position, title: p.title })), [
    { position: 1, title: "Beta plan (planned 2026-12-02 by the plan role)" },
  ]);
  // The two filters are mutually exclusive, each keeping what the other hides.
  const pair = await expectFailAsync(() => cmdBacklog(repo, ["--ready", "--held"]));
  assert.match(pair, /--ready and --held are mutually exclusive: each keeps the entries the other hides/);
});

test("the Check state row's dashboard Backlog card Ready toggle twin", () => {
  const row = rowText();
  quotedClaim(row, "ready toggle twin", /the dashboard Backlog card's Ready only toggle is its twin/);
  // The browser side of the toggle: the remembered state, the setter, and the plans/bugs-only
  // ready filter that drops the held rows — the CLI --ready's twin.
  assert.ok(GUI_CLIENT_BACKLOG_JS.includes("function setBacklogReady(on)"));
  assert.ok(GUI_CLIENT_BACKLOG_JS.includes('recall("backlog-ready")'));
  assert.ok(GUI_CLIENT_BACKLOG_JS.includes('const readyOnly = backlogReady && (key === "plans" || key === "bugs")'));
  // The dashboard's backlog endpoints the card reads sit beside them.
  const routes = fileUnder(ROOT, "src/gui/gui-routes.ts");
  assert.ok(routes.includes('"GET /api/backlog"'), "the /api/backlog route");
  assert.ok(routes.includes('"GET /api/backlog-match"'), "the /api/backlog-match route");
});

test("the Check state row's backlog -f refuses --json", async () => {
  const row = rowText();
  quotedClaim(row, "backlog follow", /repaints the backlog every couple of seconds until Ctrl\+C or its parent process exits/);
  quotedClaim(row, "backlog follow refusal", /it refuses `--json`/);
  const repo = await freshRepo();
  const err = await expectFailAsync(() => cmdBacklog(repo, ["-f", "--json"], { ppid: () => 4242, intervalMs: 5 }));
  assert.match(err, /backlog --json prints one document; -f\/--follow repaints a live view — drop one of them/);
});

test("the Check state row's backlog --done clause: the two sections, the caps, the json document and the rivals", async () => {
  const row = rowText();
  quotedClaim(row, "done twin", /`tumwater backlog --done` \(lists the newest done plans and fixed bugs instead/);
  quotedClaim(row, "done sources", /read from PLANS-DONE\.md and BUGS-FIXED\.md, plus any still under the live files' `## Done` \/ `## Fixed`/);
  quotedClaim(
    row,
    "done sections",
    /in two labeled sections, newest first, numbered within each section; ten rows per section by default, `-n <count>` capping each, and `--grep <text>` keeping matches under their unfiltered numbers/,
  );
  quotedClaim(
    row,
    "done json",
    /`--json` prints the `\{ donePlans, fixedBugs \}` document, each `\{ entries, older \}` with its rows carrying `position`, `title`, `body`, `completedOn`/,
  );
  quotedClaim(row, "done rivals", /composes with `-n`, `--grep`, `-f\/--follow` and `--json`, and refuses `--ready` and `--held`/);
  // The row's claims measured through the command itself: the two labeled sections newest
  // first, and the two-key json document with the sibling's row shape.
  const repo = await freshRepo();
  fs.writeFileSync(
    path.join(repo, "PLANS.md"),
    ["# Plans", "", "## Planned", "", "_None yet._", "", "## Done", "", "### Alpha plan (done 2026-10-05)", "", "widget work", ""].join("\n"),
  );
  fs.writeFileSync(
    path.join(repo, "BUGS.md"),
    ["# Bugs", "", "## Open", "", "_None yet._", "", "## Fixed", "", "### Deref crash (fixed 2026-10-06)", "", "repro", ""].join("\n"),
  );
  const md = await backlogOut(repo, ["--done"]);
  assert.equal(
    md,
    "done plans in PLANS-DONE.md, newest first:\n1. Alpha plan (done 2026-10-05)\n\nfixed bugs in BUGS-FIXED.md, newest first:\n1. Deref crash (fixed 2026-10-06)\n",
  );
  const doc = JSON.parse(await backlogOut(repo, ["--done", "--json"])) as {
    donePlans: { entries: Array<{ position: number; title: string; body: string; completedOn: string | null }>; older: number };
    fixedBugs: { entries: Array<{ position: number; title: string; body: string; completedOn: string | null }>; older: number };
  };
  assert.deepEqual(doc.donePlans.entries, [{ position: 1, title: "Alpha plan (done 2026-10-05)", body: "widget work", completedOn: "2026-10-05" }]);
  assert.deepEqual(doc.fixedBugs.entries, [{ position: 1, title: "Deref crash (fixed 2026-10-06)", body: "repro", completedOn: "2026-10-06" }]);
  assert.equal(doc.donePlans.older, 0);
  assert.equal(doc.fixedBugs.older, 0);
  // The rivals the row names: --ready and --held refuse beside --done with the siblings' sentences.
  const readyErr = await expectFailAsync(() => cmdBacklog(repo, ["--ready", "--done"]));
  assert.match(readyErr, /--ready needs the active list \(finished entries carry no holds\)/);
});
