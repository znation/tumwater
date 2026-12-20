/** The rendered status table suite: renderStatus's table-level behavior (totals, clipping,
 * work items, pauses, ordering). The per-cell suites (lastRunCell, today, last result,
 * next run) live beside it in status-render-cells.test.ts, the status-model suite
 * (rolePhase, workingDetail) in status-model.test.ts, the header badges' in
 * status-header.test.ts, and the badges' in badges.test.ts; the fixtures both assemble
 * snapshots from are in status-fixtures.ts. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { alertLines, renderStatus } from "../src/ui/status-render.js";
import type { TeamAlert } from "../src/ui/team-alert-shared.js";
import { say } from "../src/terminal.js";
import { attempt } from "./helpers/exit-capture.js";
import { displayWidth } from "../src/text/text-width.js";
import { rolePhase } from "../src/ui/status-model.js";
import { snapshot } from "../src/status/status-data.js";
import type { StatusSnapshot } from "../src/status/status-types.js";
import { freshRunnerState, saveRunnerState } from "../src/runner/runner-state.js";
import { initProject } from "../src/init/init.js";
import { orchestratorStatePath } from "../src/paths.js";
import { scopeSnapshotToRoles } from "../src/status/status-data.js";
import { todayStamp } from "../src/budget/budget.js";
import { tmpdir, makeRepo, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { writeOrchestratorMarker } from "./fixtures/log-fixtures.js";
import { assistantLine } from "./fixtures/pi-events.js";
import {
  DEFAULT_BUDGET,
  headerOf,
  rowOf,
  SESSION,
  snapshotWith,
  tableCells,
  toolStart,
  writePiLog,
} from "./fixtures/status-fixtures.js";

test("status table ends with a totals row summing tokens and cost", () => {
  const snap = snapshotWith([
    { role: "clean", generatedTokens: 900_000, peakContextTokens: 120_000, totalCostUsd: 1.25 },
    { role: "dedupe", generatedTokens: 350_000, peakContextTokens: 80_000, totalCostUsd: 0.5 },
  ]);
  const lines = renderStatus(tmpdir(), snap).split("\n");
  const totals = lines[lines.length - 1] ?? "";
  const separator = lines[lines.length - 2] ?? "";
  assert.match(totals, /^total\b/);
  // 900,000 + 350,000 = 1,250,000: the row must use the same k/M magnitude rule as the rest
  // of the surface (regression 2026-09-20 — it used to print "1250.0k").
  assert.match(totals, /1\.3M/, "generated sum is compact-formatted with M past a million");
  assert.match(totals, /120\.0k/, "peak ctx totals cell is the max across roles");
  assert.match(totals, /\$1\.75/);
  assert.match(separator, /^-+( +-+)+\s*$/, "totals row sits below a separator");
});

test("totals row shows zeros without breaking alignment", () => {
  const snap = snapshotWith([{ role: "clean" }, { role: "dedupe" }]);
  const lines = renderStatus(tmpdir(), snap).split("\n");
  const totals = lines[lines.length - 1] ?? "";
  assert.match(totals, /^total\b/);
  assert.match(totals, /\b0\b/);
  assert.match(totals, /\$0\.00/);
});

// User-defined roles (tumwater.json's customRoles) are marked with an asterisk beside their
// name plus one footnote line under the table — and a team without any of them renders the
// exact same table as before the marker existed.

// Release version display part 3/3: the header's build fragment names a release install by the
// version the operator installed, commit still in the same line for a bug report. A checkout
// build's header keeps naming its commit — its badge lead is unchanged (badges.ts's buildBadge,
// which leads with build-info.ts's buildStampPhrase).
test("the status header names a release build by its npm version and a checkout build by its sha", () => {
  const base = { ...snapshotWith([{ role: "clean" }]), running: true, pid: 4242 };
  const release = {
    ...base,
    build: { sha: "a".repeat(40), builtAt: 1, release: "0.8.1", stale: false, aheadCommits: 0, checkedHead: "b".repeat(40) },
  };
  assert.match(headerOf(renderStatus("/tmp/x", release)), /running \(pid 4242, version 0\.8\.1 \(build aaaaaaaa\)\)/);
  // A stale release build keeps the whole suffix after the new lead.
  assert.match(
    headerOf(renderStatus("/tmp/x", { ...release, build: { ...release.build, stale: true, aheadCommits: 7 } })),
    /version 0\.8\.1 \(build aaaaaaaa\) — update available \(7 commits behind\)/,
  );
  // A checkout build (no release) reads exactly the header it always read.
  const checkout = { ...base, build: { sha: "a".repeat(40), builtAt: 1, stale: false, aheadCommits: 0, checkedHead: "b".repeat(40) } };
  assert.match(headerOf(renderStatus("/tmp/x", checkout)), /running \(pid 4242, build aaaaaaaa\)/);
});

// The remote-CI badge (plans/remote-ci.md "Surfaces") rides the header immediately after the
// ci parity badge — the hosted CI's verdict on the pushed main beside the full-suite verdict —
// and is absent without a record or for an `unavailable` one, keeping the header
// byte-identical.
test("the status header carries the remote-CI badge right after the ci parity badge", () => {
  const none = headerOf(renderStatus(tmpdir(), snapshotWith([{ role: "clean" }])));
  assert.doesNotMatch(none, /· github /, "no remote-CI record: no badge");

  const snap = snapshotWith([{ role: "clean" }]);
  snap.ciParity = { state: "stale", covered: "abcdef0", lastRunAt: Date.now() };
  snap.remoteCi = { result: "failed", sha: "3e450b0c4d9e8f7a6b", checkedAt: Date.now() };
  const failed = headerOf(renderStatus(tmpdir(), snap));
  assert.match(failed, /· CI: stale — covered abcdef0 .*· github: failed at 3e450b0 /, "the github badge rides right after the ci badge");

  const running = snapshotWith([{ role: "clean" }]);
  running.remoteCi = { result: "pending", sha: "3e450b0c4d9e8f7a6b", checkedAt: Date.now() };
  assert.match(headerOf(renderStatus(tmpdir(), running)), /· github: running at 3e450b0 /);

  const unavailable = snapshotWith([{ role: "clean" }]);
  unavailable.remoteCi = { result: "unavailable", checkedAt: Date.now() };
  assert.doesNotMatch(headerOf(renderStatus(tmpdir(), unavailable)), /· github /, "an unavailable record: no badge");
});

test("status table marks custom roles with an asterisk and a footnote", () => {
  const snap = snapshotWith([{ role: "clean" }, { role: "nightly", custom: true }]);
  const text = renderStatus(tmpdir(), snap);
  assert.match(text, /nightly\*/);
  assert.doesNotMatch(text, /clean\*/, "built-ins stay unmarked");
  // The footnote is the line under the table — one per team, not per role.
  const lines = text.split("\n");
  assert.equal(lines[lines.length - 1], "* custom role");
  // The title column is gone, so "custom role" appears once, in the footnote explaining the
  // asterisk — never in a per-row cell.
  assert.equal(text.match(/custom role/g)?.length, 1, "the footnote is the only 'custom role'");

  // No customs: no asterisk anywhere and the table still ends at its totals row.
  const plain = renderStatus(tmpdir(), snapshotWith([{ role: "clean" }, { role: "dedupe" }]));
  assert.doesNotMatch(plain, /\*/);
  assert.match((plain.split("\n") as string[]).at(-1) ?? "", /^total\b/);
});

// Parallel work instances, part 6/7: an idle instance's state cell leads with the entry it
// claimed, and only that row.
test("status table leads an idle instance row with its claimed entry", () => {
  const snap = snapshotWith([
    { role: "feature-2", claim: { file: "PLANS.md", key: "plan a", title: "Plan A", at: Date.now() - 2 * 60 * 60_000, source: "assigned" } },
    { role: "feature" },
  ]);
  const text = renderStatus(tmpdir(), snap);
  assert.match(text, /Plan A · claimed 2h ago/);
  assert.equal(text.match(/Plan A/g)?.length, 1, "only the claiming row carries the title");
  assert.doesNotMatch(renderStatus(tmpdir(), snapshotWith([{ role: "feature" }])), /Plan A/);
});

test("status table shows a zero-stamp claim as the bare title, no age suffix", () => {
  const snap = snapshotWith([
    { role: "feature-2", claim: { file: "PLANS.md", key: "plan a", title: "Plan A", at: 0, source: "assigned" } },
    { role: "feature" },
  ]);
  const text = renderStatus(tmpdir(), snap);
  assert.match(text, /Plan A/);
  assert.doesNotMatch(text, /claimed/);
});

test("narrow-width clipping still holds when a custom role is marked", () => {
  const snap = snapshotWith([
    { role: "nightly", custom: true, lastResult: "changed", lastSummary: "x".repeat(120), runs: 7 },
    { role: "clean" },
  ]);
  for (const width of [40, 60]) {
    for (const line of renderStatus(tmpdir(), snap, width).split("\n")) {
      assert.ok(line.length <= width, `line exceeds ${width} cols: ${JSON.stringify(line)} (${line.length})`);
    }
  }
});

test("renderStatus with maxWidth clips every line and truncates wide cells", () => {
  const snap = snapshotWith([
    {
      role: "improve",
      lastResult: "changed",
      lastSummary: "an extremely long run summary that would normally blow the table out past eighty columns easily",
      runs: 3,
      commits: 1,
    },
    { role: "clean" },
  ]);
  const capped = renderStatus(tmpdir(), snap, 80);
  for (const line of capped.split("\n")) {
    assert.ok(line.length <= 80, `line exceeds 80 cols: ${JSON.stringify(line)} (${line.length})`);
  }
  assert.match(capped, /…/, "over-wide cells are ellipsis-truncated");
  // Uncapped output keeps the full summary.
  assert.match(renderStatus(tmpdir(), snap), /eighty columns easily/);
});

test("narrow terminals never receive a wrapping line even below column minimums", () => {
  const snap = snapshotWith([
    { role: "organize", lastResult: "changed", lastSummary: "x".repeat(120), runs: 12, commits: 9 },
  ]);
  for (const width of [40, 60]) {
    for (const line of renderStatus(tmpdir(), snap, width).split("\n")) {
      assert.ok(line.length <= width, `width ${width} violated: ${line.length}`);
    }
  }
});

test("gen/peak ctx combine persisted totals with live in-run progress for running roles only", () => {
  const root = tmpdir();
  // In-flight run: this run's session plus two completed turns (800 output, peak 12k).
  writePiLog(root, "clean", [
    SESSION,
    assistantLine("turn one", { tokens: 8_000, output: 300 }),
    assistantLine("turn two", { tokens: 12_000, output: 500 }),
  ]);
  // Idle role whose log tail is its last COMPLETED run (already in the persisted totals).
  writePiLog(root, "dedupe", [SESSION, assistantLine("done run", { tokens: 5_000, output: 500 })]);
  const snap = snapshotWith([
    { role: "clean", generatedTokens: 1_000, peakContextTokens: 6_000, running: true },
    { role: "dedupe", generatedTokens: 2_000, peakContextTokens: 4_000 },
  ]);
  const out = renderStatus(root, snap);
  const cleanRow = out.split("\n").find((l) => l.startsWith("clean")) ?? "";
  assert.match(cleanRow, /\b1800\b/, "running role gen = persisted + live output (1000+300+500)");
  assert.match(cleanRow, /12\.0k/, "running role peak ctx = max(persisted, live) = 12000");
  const dedupeRow = out.split("\n").find((l) => l.startsWith("dedupe")) ?? "";
  assert.match(dedupeRow, /\b2000\b/, "idle role gen stays persisted — its log tail is not double-counted");
  assert.match(dedupeRow, /\b4000\b/);
  const totals = out.split("\n").at(-1) ?? "";
  assert.match(totals, /\b3800\b/, "totals row sums the displayed (combined) values");
});

// Part 3c/… — the `peak ctx` cell reads a run's peak against the role's declared window, so
// an operator can see how close a run came to where pi compacts it: `110.0k (84%)` instead of
// a bare `110.0k`. A role without a declared window keeps the bare peak, and the totals row's
// max has no one window to divide by, so it stays bare too.
test("the peak ctx cell reads against the declared window", () => {
  const root = tmpdir();
  const windowed = snapshotWith([
    { role: "feature", generatedTokens: 1_000, peakContextTokens: 110_000, contextWindow: 131_072 },
  ]);
  const out = renderStatus(root, windowed);
  const row = out.split("\n").find((l) => l.startsWith("feature")) ?? "";
  assert.match(row, /110\.0k \(84%\)/, "peak ctx cell reads the peak against the declared window");
  const totals = out.split("\n").at(-1) ?? "";
  assert.match(totals, /\b110\.0k\b(?![^(]*\))/, "totals max stays bare — no one window to divide by");

  // Without a declared window the cell is exactly today's bare peak.
  const bare = snapshotWith([{ role: "feature", generatedTokens: 1_000, peakContextTokens: 110_000 }]);
  const bareOut = renderStatus(root, bare);
  const bareRow = bareOut.split("\n").find((l) => l.startsWith("feature")) ?? "";
  assert.match(bareRow, /\b110\.0k\b(?![^(]*\))/, "no window keeps the bare peak");
});

// Current work item in the table's state cell (renderStatus row level).

test("renderStatus prepends the current work item to a working role's state cell", () => {
  const root = tmpdir();
  writePiLog(root, "feature", [
    SESSION,
    assistantLine('implement plan "Linear history on main"'),
    toolStart("bash", { command: "npm test" }),
  ]);
  // Orchestrator running (snap.running) so the in-flight run renders as working.
  const snap = { ...snapshotWith([{ role: "feature", running: true, lastRunStartedAt: Date.now() - 5_000 }]), running: true };
  const out = renderStatus(root, snap);
  assert.match(out, /implement plan "Linear history on main" · working \ds · turn 2/);
});

test("renderStatus does not leak a finished run's work item into an idle role's state cell", () => {
  const root = tmpdir();
  writePiLog(root, "feature", [SESSION, assistantLine("old finished work")]);
  // Orchestrator running but the role itself is idle (queued/sleeping).
  const snap = { ...snapshotWith([{ role: "feature" }]), running: true };
  const out = renderStatus(root, snap);
  assert.doesNotMatch(out, /old finished work/);
});

test("renderStatus leaves the state cell unchanged while working but before any text", () => {
  const root = tmpdir();
  writePiLog(root, "feature", [SESSION, toolStart("bash", { command: "npm test" })]); // no assistant text yet
  const snap = { ...snapshotWith([{ role: "feature", running: true, lastRunStartedAt: Date.now() - 5_000 }]), running: true };
  assert.match(renderStatus(root, snap), /working \ds · turn 1/);
});

test("work items survive narrow-terminal clipping at the head of the state cell", () => {
  const root = tmpdir();
  writePiLog(
    root,
    "feature",
    [SESSION, assistantLine(`implement plan "${"x".repeat(50)}"`), toolStart("bash", { command: "npm test" })],
  );
  const snap = { ...snapshotWith([{ role: "feature", running: true, lastRunStartedAt: Date.now() - 5_000 }]), running: true };
  for (const width of [80, 60]) {
    for (const line of renderStatus(root, snap, width).split("\n")) {
      assert.ok(line.length <= width, `width ${width} violated: ${line.length}`);
    }
  }
  // The item is prepended, so its head survives even when the cell shrinks to its minimum
  // and gets clipped hard (an appended item would be invisible at this width).
  const narrow = renderStatus(root, snap, 60).split("\n").find((l) => l.startsWith("feature")) ?? "";
  assert.match(narrow, /^feature\s+implement p…/);
});

test("rolePhase shows failing for idle roles stuck on an error streak, not sleeping", () => {
  // BUGS.md 2026-09-15: a team whose every role is failing must read as failing, not as
  // an ordinary quiet/sleeping team.
  const s = freshRunnerState("feature");
  s.lastResult = "error";
  s.consecutiveErrors = 3;
  s.nextRunAt = Date.now() + 1_800_000;
  assert.equal(rolePhase(s, true), "failing", "the streak at the threshold outranks sleep");

  // Below the threshold the role keeps its ordinary label — a few failed runs are
  // retryable transients, not a health state.
  const shallow = freshRunnerState("feature");
  shallow.lastResult = "error";
  shallow.consecutiveErrors = 2;
  shallow.nextRunAt = Date.now() + 1_800_000;
  assert.match(rolePhase(shallow, true), /^sleeping/);

  // A deeper streak stays failing, even queued.
  const deep = freshRunnerState("feature");
  deep.lastResult = "error";
  deep.consecutiveErrors = 4;
  assert.equal(rolePhase(deep, true), "failing");

  // A streak fed by leftover-recovery merge failures reads failing even though the run's
  // own result is healthy (BUGS.md 2026-09-21): the merge failure, not `lastResult`, is the
  // tell. Before the fix this cell showed "sleeping" while a dead reviewer backend wedged the
  // pin forever.
  const recovered = freshRunnerState("feature");
  recovered.lastResult = "no_change";
  recovered.consecutiveErrors = 3;
  recovered.nextRunAt = Date.now() + 1_800_000;
  assert.equal(rolePhase(recovered, true), "failing", "a recovery-failure streak outranks sleep");

  // In-flight runs are untouched (the label describes the finished run only).
  const running = freshRunnerState("feature");
  running.running = true;
  running.lastResult = "error";
  running.consecutiveErrors = 3;
  assert.equal(rolePhase(running, true), "working");

  // The table's state cell carries the label through to status output.
  const snap = snapshotWith([{ role: "feature", lastResult: "error", consecutiveErrors: 3 }]);
  const out = renderStatus(tmpdir(), { ...snap, running: true });
  assert.match(out, /feature\s+failing/);
});

test("renderStatus shows waiting: budget spent in idle roles' state cells while the cap is reached", () => {
  const root = tmpdir();
  // Spend below the cap: ordinary labels.
  const under = renderStatus(
    root,
    { ...snapshotWith([{ role: "feature" }, { role: "director" }], { spentUsd: 10, capUsd: 50, capHitAt: null, free: false, fallback: null }), running: true },
  );
  assert.match(under, /feature\s+due/);
  assert.doesNotMatch(under, /waiting: budget spent/);

  // Spend at the cap: idle roles whose tier resolved to pause read `waiting: budget spent`;
  // the director keeps its own phase.
  const reached = renderStatus(
    root,
    { ...snapshotWith([{ role: "feature" }, { role: "director" }], { spentUsd: 50, capUsd: 50, capHitAt: null, free: false, fallback: null }), budgetPausedRoles: ["feature"], running: true },
  );
  assert.match(reached, /feature\s+waiting: budget spent/);
  assert.match(reached, /director\s+ready for messages/);

  // The header badge shows the reached budget on the same render.
  assert.match(headerOf(reached), /· budget: \$50\.00\/\$50 today$/);
});

// Per-role pause (`tumwater pause --role <id>`): the snapshot's pausedRoles set gates the same
// `paused` cell as the team flag, but only for the named role — every other idle row keeps
// its ordinary label, and the director keeps its own phase (roleRowCells keys the director's
// pause flag on the per-role marker alone, so a marker naming another role never paints it).
test("renderStatus shows paused only for the individually paused idle role", () => {
  const root = tmpdir();
  const out = renderStatus(
    root,
    {
      ...snapshotWith([{ role: "docs" }, { role: "feature" }, { role: "director" }], DEFAULT_BUDGET, false, ["docs"]),
      running: true,
    },
  );
  assert.match(out, /docs\s+paused/);
  assert.match(out, /feature\s+due/);
  assert.doesNotMatch(out, /feature\s+paused/);
  assert.match(out, /director\s+ready for messages/);

  // An empty set changes nothing — the team-wide flag alone drives the cell, as before.
  const none = renderStatus(
    root,
    { ...snapshotWith([{ role: "docs" }], DEFAULT_BUDGET, false, []), running: true },
  );
  assert.doesNotMatch(none, /\bpaused\b/);
});

// Regression (review of the editable-budget feature): the snapshot's budget object is now
// unconditional, so a DISABLED cap (capUsd 0) must not read as reached — spend ≥ 0 would
// otherwise flag every idle role `waiting: budget spent` on a team with no cap at all.
test("renderStatus never reads waiting: budget spent while the cap is disabled, even past any spend", () => {
  const root = tmpdir();
  // Cap disabled (0) with today's spend far above zero: the gate is off by definition.
  const out = renderStatus(
    root,
    { ...snapshotWith([{ role: "feature" }, { role: "director" }], { spentUsd: 999, capUsd: 0, capHitAt: null, free: false, fallback: null }), running: true },
  );
  assert.doesNotMatch(out, /waiting: budget spent/, "no role reads waiting: budget spent with the cap disabled");
  assert.match(out, /feature\s+due/);
  assert.match(out, /director\s+ready for messages/);
  // The badge stays standing and says no cap.
  assert.match(headerOf(out), /· budget: \$999\.00 today · no cap$/);
});

test("renderStatus shows paused in idle roles' state cells ahead of waiting: budget spent", () => {
  const root = tmpdir();
  // No pause: ordinary labels.
  const unpaused = renderStatus(
    root,
    { ...snapshotWith([{ role: "feature" }, { role: "director" }]), running: true },
  );
  assert.match(unpaused, /feature\s+due/);
  assert.doesNotMatch(unpaused, /\bpaused\b/);

  // Marker present with the cap also reached: idle roles read `paused` ahead of the
  // budget label; the director keeps its own phase.
  const paused = renderStatus(
    root,
    {
      ...snapshotWith(
        [{ role: "feature" }, { role: "director" }],
        { spentUsd: 50, capUsd: 50, capHitAt: null, free: false, fallback: null },
        true,
      ),
      running: true,
    },
  );
  assert.match(paused, /feature\s+paused/);
  assert.doesNotMatch(paused, /waiting: budget spent/);
  assert.match(paused, /director\s+ready for messages/);
});

test("renderStatus keeps roles working under the fallback and pauses them without one", () => {
  const root = tmpdir();
  const roles = [{ role: "feature" }, { role: "director" }];
  // At the cap WITH a usable free fallback: the roles keep running on it, so no row reads
  // `waiting: budget spent` — the header badge is where the operator learns the cap is spent.
  const degraded = renderStatus(root, {
    ...snapshotWith(roles, { spentUsd: 50, capUsd: 50, capHitAt: null, free: false, fallback: { provider: "omlx", model: "local-free" } }),
    running: true,
  });
  assert.doesNotMatch(degraded, /waiting: budget spent/, "a fallback team is not a stopped team");
  assert.match(degraded, /feature\s+due/);
  assert.match(headerOf(degraded), /· budget: \$50\.00\/\$50 today · over-cap model: local-free \(cost n\/a\)$/);

  // The same spend with no usable fallback pauses the roles, exactly as before — per
  // role now (part 5c/8): the snapshot's budgetPausedRoles set, not a team-wide verdict.
  const stopped = renderStatus(root, {
    ...snapshotWith(roles, { spentUsd: 50, capUsd: 50, capHitAt: null, free: false, fallback: null }),
    budgetPausedRoles: ["feature"],
    running: true,
  });
  assert.match(stopped, /feature\s+waiting: budget spent/);
});

test("status table groups a merge role above queued/sleeping rows with newer last runs", () => {
  const root = tmpdir();
  const t = (min: number) => Date.parse("2026-09-11T00:00:00Z") + min * 60000;
  // A sleeping role and a queued role, both with a NEWER last run than the merge role —
  // grouping must still put the merge role first, the same active-first rule as the GUI
  // table. Before the fix renderStatus emitted payload order, so merge sank with the idles.
  const sleeping = freshRunnerState("sleepy");
  sleeping.nextRunAt = Date.now() + 5 * 60_000;
  sleeping.lastRunEndedAt = t(5);
  const queued = freshRunnerState("queued-z");
  queued.lastRunEndedAt = t(4);
  const mergeCell = freshRunnerState("landing-r");
  mergeCell.lastRunEndedAt = t(0);
  const snap: StatusSnapshot = {
    ...snapshotWith([sleeping, queued, mergeCell]),
    running: true,
    mergeQueue: {
      depth: 1,
      inFlight: { role: "landing-r", sha: "abc1234", summary: "tidy", startedAt: Date.now() - 90_000 },
    } as StatusSnapshot["mergeQueue"],
  };
  const lines = renderStatus(root, snap).split("\n");
  const rowOf = (role: string) => lines.findIndex((l) => l.startsWith(role));
  assert.ok(rowOf("landing-r") >= 0, "the merge role has a row");
  assert.ok(rowOf("landing-r") < rowOf("sleepy"), "merge sorts above a sleeping row with a newer last run");
  assert.ok(rowOf("landing-r") < rowOf("queued-z"), "merge sorts above a queued row with a newer last run");
  assert.match(lines[rowOf("landing-r")]!, /merging \dm\d+s/);
});

/** `line` expanded to one entry per terminal display column — a wide character fills both of
 * its columns. The alignment probe's substrate: misalignment is invisible to character-index
 * arithmetic but obvious column-by-column. */
function columns(line: string): string[] {
  const out: string[] = [];
  for (const ch of line) for (let k = 0; k < displayWidth(ch); k++) out.push(ch);
  return out;
}

test("status table keeps every column boundary aligned when a cell holds a wide character", () => {
  // A custom role's summary carries CJK text (two terminal columns per code point): widths
  // derived from UTF-16 code units under-measure it, and code-unit padding leaves that row's
  // later columns shifted left against the header and every ASCII row.
  const snap = snapshotWith([
    { role: "clean" },
    { role: "dedupe", lastResult: "changed", lastSummary: "翻译了三个文件" },
  ]);
  const lines = renderStatus(tmpdir(), snap).split("\n");
  // The separator line (index 3) names each column's boundary in display columns: the
  // cumulative width of its dash runs plus the two-space gaps.
  const boundaries: number[] = [];
  let w = 0;
  for (const seg of (lines[3] ?? "").split("  ")) {
    w += displayWidth(seg);
    boundaries.push(w);
    w += 2;
  }
  // Every fully-populated table line (the column header, the two data rows) must place each
  // cell exactly between its neighbors: at every interior boundary the two gap columns are
  // blank and the next cell's content starts right after them. A row whose wide-character
  // cell was measured and padded by UTF-16 code units renders wider than its column, and its
  // later cells drift right — the drift shows up as blank padding where content belongs.
  // (The totals row is exempt: several of its cells are legitimately empty.)
  const sep2 = lines.findIndex((l, i) => i > 3 && l.startsWith("---"));
  const table = [lines[2] ?? "", ...lines.slice(4, sep2 < 0 ? lines.length : sep2)];
  assert.equal(table.length, 3, "column header plus two data rows render");
  for (const line of table) {
    const c = columns(line);
    for (const b of boundaries.slice(0, -1)) {
      assert.ok(c.length > b + 2, `line reaches past boundary ${b}: ${line}`);
      assert.equal(c[b], " ", `gap before boundary ${b} is not blank in: ${line}`);
      assert.equal(c[b + 1], " ", `gap after boundary ${b} is not blank in: ${line}`);
      assert.notEqual(c[b + 2], " ", `next cell does not start at boundary ${b}+2 in: ${line}`);
    }
  }
});

test("a role with queued prompts carries a p:N marker on its state cell", () => {
  const snap = snapshotWith([{ role: "clean" }, { role: "dedupe" }], DEFAULT_BUDGET, false, [], { clean: 2 });
  const lines = renderStatus(tmpdir(), snap).split("\n");
  const cleanRow = lines.find((l) => l.startsWith("clean")) ?? "";
  assert.match(cleanRow, /p:2/, "the queued count rides the state cell");
  const dedupeRow = lines.find((l) => l.startsWith("dedupe")) ?? "";
  assert.doesNotMatch(dedupeRow, /p:/, "an empty queue renders no marker");
  assert.doesNotMatch(lines[lines.length - 1] ?? "", /p:/, "the totals row stays marker-free");
});

test("a role named by a pending scheduled wake carries a wake marker on its state cell", () => {
  const snap = snapshotWith([{ role: "clean" }, { role: "dedupe" }]);
  snap.scheduledWakes = [{ roles: ["dedupe"], atMs: Date.now() + 2 * 3_600_000 }];
  const lines = renderStatus(tmpdir(), snap).split("\n");
  assert.match(lines.find((l) => l.startsWith("dedupe")) ?? "", /wake in 2h/);
  assert.doesNotMatch(lines.find((l) => l.startsWith("clean")) ?? "", /wake in/);
  assert.doesNotMatch(lines[lines.length - 1] ?? "", /wake in/, "the totals row stays marker-free");
});

test("snapshot and renderStatus cover all enabled roles", async () => {
  const repo = makeRepo();
  await initProject(repo, "test project");
  const state = freshRunnerState("clean");
  state.runs = 3;
  state.commits = 2;
  state.lastResult = "changed";
  state.lastSummary = "tidy something";
  saveRunnerState(repo, state);

  const snap = await snapshot(repo);
  assert.equal(snap.running, false);
  assert.ok(snap.roles.some((l) => l.role === "clean" && l.runs === 3));
  const text = renderStatus(repo, snap);
  assert.match(text, /not running/);
  assert.match(text, /tidy something/);
  for (const role of ["organize", "coverage", "clean", "dedupe", "feature", "bugfix", "plan", "readme", "improve", "director"]) {
    assert.match(text, new RegExp(role));
  }
});

test("no rendered line carries trailing padding, blank trailing cells included", () => {
  // The totals row ends in three blank cells; before the span-wise trim popped blank-cell
  // spans it broke on the first empty span ("".trimEnd() === "") and the row rendered with
  // its padding — 26 trailing spaces on the fixture's totals row — intact.
  const snap = snapshotWith([{ role: "clean" }], DEFAULT_BUDGET);
  // A width sweep too: clipped lines re-pad and must trim just the same.
  for (const maxWidth of [undefined, 200, 120, 100, 80, 60]) {
    for (const line of renderStatus(tmpdir(), snap, maxWidth).split("\n")) {
      assert.equal(line, line.trimEnd(), `maxWidth ${maxWidth ?? "default"}: trailing padding survived`);
    }
  }
  // Trimming is line-final only: the aligned cells inside the table are untouched.
  const t = tableCells(renderStatus(tmpdir(), snap));
  assert.equal(t.cellAt(t.lines[t.lines.length - 1] ?? "", 7), "$0.00");
});

test("a rendered team shows active rows equal to permit holders: parked waiters read `waiting to start`", async () => {
  const repo = makeRepo();
  await initProject(repo, "test project");
  // A live-looking orchestrator (this process's pid) so rolePhase renders in-flight states.
  writeOrchestratorMarker(repo, []);
  // One permit-holding run (running, no parkedSince) and two parked waiters.
  const holder = freshRunnerState("feature");
  holder.running = true;
  holder.lastRunStartedAt = Date.now() - 5_000; // renders the elapsed working detail
  saveRunnerState(repo, holder);
  for (const role of ["clean", "organize"]) {
    const parked = freshRunnerState(role);
    parked.running = true;
    parked.parkedSince = Date.now() - 5_000;
    saveRunnerState(repo, parked);
  }
  const text = renderStatus(repo, await snapshot(repo));
  // The waiters show their true state, not `working`.
  assert.equal(text.split("\n").filter((l) => l.includes("waiting to start")).length, 2);
  // Exactly one active working row: the only real permit holder.
  assert.equal(text.split("\n").filter((l) => /\bworking \d/.test(l)).length, 1);
  fs.rmSync(orchestratorStatePath(repo), { force: true });
});

test("the role name cell appends the seam tier and selector when a tier map is declared", () => {
  const snap = snapshotWith([
    { role: "plan", modelTier: "strong", model: "prov-s/model-s:high" } as never,
    { role: "clean" },
  ]);
  const text = renderStatus(tmpdir(), snap);
  assert.match(text, /plan \(strong · prov-s\/model-s:high\)/);
  // No tier fields: the name cell stays `clean` — today's bytes.
  assert.doesNotMatch(text, /clean \(/);
});

test("the role name cell appends a lone selector when no tier map is declared", () => {
  const snap = snapshotWith([
    { role: "clean", model: "prov-a/model-a" } as never,
    { role: "plan" },
  ]);
  const text = renderStatus(tmpdir(), snap);
  assert.match(text, /clean \(prov-a\/model-a\)/);
  // No model resolved: the name cell stays `plan` — today's bytes.
  assert.doesNotMatch(text, /plan \(/);
});

test("the role name cell names pi's own default and marks it", () => {
  const snap = snapshotWith([
    { role: "feature", model: "prov/org/m:route:low", modelFromPi: true } as never,
    { role: "clean" },
  ]);
  const text = renderStatus(tmpdir(), snap);
  assert.match(text, /feature \(prov\/org\/m:route:low, pi default\)/);
  // A model not marked pi default keeps today's selector-only bytes — the clean row has no marker.
  assert.doesNotMatch(rowOf(text, "clean"), /pi default\)/);
});

// The pooled worktree slot no longer rides the status state cell (the leased-worktree-slot
// change): the payload keeps slot/slotPinned, but the dashboards
// stop rendering them.
test("the state cell hides the pooled worktree slot and its pin", () => {
  const snap = snapshotWith([{ role: "clean", slot: "_slot-3", slotPinned: true } as never]);
  const row = rowOf(renderStatus(tmpdir(), snap), "clean");
  assert.doesNotMatch(row, /_slot-3/);
  assert.doesNotMatch(row, /\(pinned\)/);
});

// The disk floor (plans/disk-floor.md, part 4/4): a published hold reads in the header badge
// AND in each idle role's state cell, so the rendered table explains the stopped team
// itself.
test("renderStatus shows a waiting: low disk in the header and the role's state cell", () => {
  const held = snapshotWith([{ role: "clean" }]);
  held.running = true;
  held.disk = { freeGB: 8.2, holdGB: 10, reclaimGB: 40, held: true };
  const text = renderStatus(tmpdir(), held);
  assert.match(headerOf(text), /· disk 8\.2 GB free — holding new work$/);
  assert.match(rowOf(text, "clean"), /waiting: low disk/);
});

// New-project bootstrap (plans/work-ratio.md, part 2/2): the progress badge rides the header
// and each held idle role's state cell reads `waiting: bootstrap`.
test("renderStatus shows the bootstrap progress and hold in the header and state cell", () => {
  const snap = snapshotWith(
    [{ role: "clean" }],
    DEFAULT_BUDGET,
    false,
    [],
    {},
    [],
    [],
    {},
    ["clean"], // bootstrapHeld
    { plansDone: 2, untilPlansDone: 5 },
  );
  snap.running = true;
  const text = renderStatus(tmpdir(), snap);
  assert.match(headerOf(text), /· bootstrap: 2\/5 plans done/);
  assert.match(rowOf(text, "clean"), /waiting: bootstrap/);
});

/** A running feature role whose currentWork is a hostile OSC 52 sequence plus a C1 byte: the
 * status table's state cell prepends it, so the terminal consumer must strip it. */
function hostileWorkItem(): { root: string; snap: StatusSnapshot } {
  const root = tmpdir();
  const esc = "\u001b]52;c;AAAA\u0007\u009b";
  writePiLog(root, "feature", [
    SESSION,
    assistantLine(`fix ${esc} now`),
    toolStart("bash", { command: "npm test" }),
  ]);
  return {
    root,
    snap: {
      ...snapshotWith([{ role: "feature", running: true, lastRunStartedAt: Date.now() - 5_000 }]),
      running: true,
    },
  };
}

// The terminal boundary for the status table's live work item (BUGS.md 2026-10-07, the
// terminal-escape fix): `currentWork` is the first assistant text of the in-flight run — model
// output — and the state cell prepends it, so the terminal consumer must strip its control
// bytes: `tumwater status` through say(). The table's own render stays raw by design, so this
// drives the real boundary rather than assert on renderStatus's bytes.
test("say strips the status table's currentWork at the CLI boundary", () => {
  const { root, snap } = hostileWorkItem();
  const cli = attempt(() => say(renderStatus(root, snap)));
  assert.ok(!/[\u001b\u0007\u009b]/.test(cli.stdout), `say'd status leaks control bytes: ${JSON.stringify(cli.stdout)}`);
  assert.ok(cli.stdout.includes("fix ]52;c;AAAA now"), `the stripped work item still renders: ${JSON.stringify(cli.stdout)}`);
});

test("renderStatus shows the run --for countdown only on a running windowed team", () => {
  const snap = snapshotWith([{ role: "clean" }]);
  snap.running = true;
  snap.pid = 4242;
  const plain = headerOf(renderStatus(tmpdir(), snap));
  assert.doesNotMatch(plain, /stops in/);
  snap.runStopsAt = Date.now() + 90 * 60_000;
  assert.match(headerOf(renderStatus(tmpdir(), snap)), /\(pid 4242\) · stops in 2h/);
  snap.running = false;
  assert.doesNotMatch(headerOf(renderStatus(tmpdir(), snap)), /stops in/);
});

test("status renders the team-attention banners for a spent budget and an open question", () => {
  const root = tmpdir();
  writeBacklogFile(root, "QUESTIONS.md", [{ heading: "## Open", body: "### Should we ship it? (asked 2026-10-01 by user)\n\nBody." }]);
  const snap = snapshotWith([{ role: "feature" }], { spentUsd: 60, capUsd: 50, capHitAt: null, free: false, fallback: null });
  const lines = renderStatus(root, snap).split("\n");
  // The banner block sits between the header's blank line and the table: one line per alert,
  // its mark and title in the alert's tone, then the detail — the exact wording the
  // dashboard and status command draw from the same teamAlerts source.
  assert.match(lines[2] ?? "", /^! Today's budget is spent, so the roles are paused — Spent \$60\.00 of the \$50 cap\. They resume at midnight, or as soon as you raise the cap\.$/);
  assert.match(lines[3] ?? "", /^\? 1 question needs your answer — Should we ship it\?$/);
});

test("status renders no banner block on an alert-free team", () => {
  const snap = snapshotWith([{ role: "clean" }]);
  const lines = renderStatus(tmpdir(), snap).split("\n");
  // Header at 0, its blank line at 1, then the table's header/separator at 2+ — a healthy
  // team keeps the banner block empty, so the output is byte-identical to a pre-banner status.
  assert.equal(lines[1], "");
  assert.match(lines[2] ?? "", /^role\b/, "the line after the header blank is the table, not a banner");
});

// alertLines' banner contract, pinned directly: the CLI calls it with max = alerts.length, so
// the overflow arm never fires through renderStatus — the old TUI drove it, and with the TUI
// gone nothing else did. These tests hold the block's documented shape: one line per alert
// (mark, title, detail), at most max of them, the rest counted on a last line.
const alert = (key: string, tone: TeamAlert["tone"], title: string, detail = ""): TeamAlert =>
  ({ key, tone, title, detail, actions: [] });

const alertTexts = (lines: ReturnType<typeof alertLines>): string[] =>
  lines.map((line) => line.map((s) => s.text).join(""));

test("alertLines shows max-1 banners and counts the overflow on a final line", () => {
  const alerts = [
    alert("a", "red", "First alert", "first detail"),
    alert("b", "amber", "Second alert"),
    alert("c", "indigo", "Third alert", "third detail"),
    alert("d", "blue", "Fourth alert", "fourth detail"),
  ];
  const lines = alertTexts(alertLines(alerts, 200));
  // Default max is 3: the count line takes the third slot, so only max-1 banners survive —
  // the first two, in order — and the count names the remaining two.
  assert.equal(lines.length, 3, "two banners plus the count line");
  assert.equal(lines[0], "! First alert — first detail");
  assert.equal(lines[1], "! Second alert", "an alert without detail carries no dash suffix");
  assert.equal(lines[2], "  +2 more — the dashboard lists them all");
});

test("alertLines renders one line per alert with its mark, up to max, and no count line at the boundary", () => {
  const alerts = [
    alert("a", "red", "Red alert", "d1"),
    alert("b", "amber", "Amber alert", "d2"),
    alert("c", "indigo", "Indigo alert", "d3"),
    alert("d", "blue", "Blue alert", "d4"),
    alert("e", "gray", "Gray alert", "d5"),
  ];
  // The overflow keys on alerts.length > max: exactly max alerts render one line each —
  // each tone's mark (! ! ? i i), its title and its detail — with no "+0 more" line.
  assert.deepEqual(alertTexts(alertLines(alerts, 200, alerts.length)), [
    "! Red alert — d1",
    "! Amber alert — d2",
    "? Indigo alert — d3",
    "i Blue alert — d4",
    "i Gray alert — d5",
  ]);
});

test("a role-scoped status table keeps the listed roles and their instances", () => {
  const snap = snapshotWith([
    { role: "clean", totalCostUsd: 1.25 },
    { role: "dedupe", totalCostUsd: 0.5 },
    { role: "feature", totalCostUsd: 2 },
    { role: "feature-2", totalCostUsd: 4 },
  ]);
  const out = renderStatus(tmpdir(), scopeSnapshotToRoles(snap, ["feature", "clean"]), undefined, true);
  for (const label of ["clean", "feature", "feature #2"]) assert.ok(rowOf(out, label), `${label} row shown`);
  assert.equal(out.split("\n").some((l) => l.startsWith("dedupe ")), false);
  const lines = out.split("\n");
  assert.match(lines[lines.length - 1] ?? "", /\$7\.25/);
});

test("a scoped totals row sums today over the shown rows, not the team budget", () => {
  const stamp = todayStamp();
  const snap = snapshotWith([
    { role: "clean", dayStamp: stamp, dayCostUsd: 0.1 },
    { role: "dedupe", dayStamp: stamp, dayCostUsd: 0.3 },
    { role: "feature", dayStamp: stamp, dayCostUsd: 5 },
  ]);
  snap.budget.spentUsd = 9.99;
  const scoped = scopeSnapshotToRoles(snap, ["clean", "dedupe"]);
  const totals = (out: string) => out.split("\n").pop() ?? "";
  const shown = totals(renderStatus(tmpdir(), scoped, undefined, true));
  assert.match(shown, /\$0\.40/);
  assert.doesNotMatch(shown, /\$9\.99/);
  assert.match(totals(renderStatus(tmpdir(), snap)), /\$9\.99/);
});

test("a model every role shares prints once under the table, not on each row", () => {
  const shared = { model: "prov/org/m:route:low", modelFromPi: true };
  const snap = snapshotWith([
    { role: "clean", ...shared } as never,
    { role: "dedupe", ...shared } as never,
    { role: "feature", ...shared } as never,
  ]);
  const lines = renderStatus(tmpdir(), snap).split("\n");
  assert.equal(lines.filter((l) => l.includes("(prov/")).length, 0);
  assert.equal(lines.filter((l) => l === "model (every role): prov/org/m:route:low, pi default").length, 1);
  const tiered = snapshotWith(["clean", "dedupe"].map((role) => ({ role, ...shared, modelTier: "strong" }) as never));
  assert.ok(renderStatus(tmpdir(), tiered).split("\n").includes("model (every role): strong · prov/org/m:route:low"));
});

test("a mixed-model table keeps each row's suffix and prints no shared-model line", () => {
  const snap = snapshotWith([{ role: "clean", model: "prov/a" } as never, { role: "dedupe", model: "prov/b" } as never]);
  const text = renderStatus(tmpdir(), snap);
  assert.match(text, /clean \(prov\/a\)/);
  assert.doesNotMatch(text, /model \(every role\)/);
  const oneBare = snapshotWith([{ role: "clean", model: "prov/a" } as never, { role: "dedupe" }]);
  assert.doesNotMatch(renderStatus(tmpdir(), oneBare), /model \(every role\)/);
});

// The status header's main-check badge (Hourly full check part 4/4 text): how old main's
// newest full verdict is and when the next is due, in the same words the dashboard card and
// the JSON payload carry (both build through badges.ts's mainCheckBadge).
test("the status header's main check badge names the verdict, its age and the next due", () => {
  const now = Date.now();
  const base = snapshotWith([{ role: "clean" }]);
  // A full green 23 min old with a 60-minute interval: next in 37 min (the entry's acceptance).
  const green = headerOf(renderStatus(tmpdir(), {
    ...base,
    mainCheck: { sha: "a".repeat(40), status: "passed", at: now - 23 * 60_000, checkedAt: now - 23 * 60_000, nextDueAt: now + 37 * 60_000 },
  }));
  assert.match(green, /· full check green at a{8}, 23m ago · next in 37m/);
  // A red carries its age but no interval due: the watch rechecks it on the next head, so the
  // badge promises no scheduled run.
  const red = headerOf(renderStatus(tmpdir(), {
    ...base,
    mainCheck: { sha: "b".repeat(40), status: "failed", at: now - 5 * 60_000, checkedAt: now - 5 * 60_000 },
  }));
  assert.match(red, /· full check red at b{8}, 5m ago$/);
  assert.doesNotMatch(red, /next in|due now/);
  // A cleared red while its confirming full run is still settling: no verdict, just the
  // clearing head and "full check running".
  const cleared = headerOf(renderStatus(tmpdir(), {
    ...base,
    mainCheck: { sha: "c".repeat(40), status: "passed", at: now, cleared: true },
  }));
  assert.match(cleared, /· cleared at c{8} · full check running/);
});


// Daily-cap footnote lines (the planned `tumwater status` per-group spend line): one `dim`
// line per capped group below the totals row, names spend/cap, hold verdict, instances and
// forecast exactly as the entry promises.
test("status table prints a per-group daily-cap footnote line under the table", () => {
  const now = new Date(2026, 9, 1, 12, 0, 0).getTime();
  const snap = snapshotWith([{ role: "clean" }, { role: "feature" }, { role: "feature-2" }]);
  snap.roleCaps = [
    { base: "clean", capUsd: 10, spentUsd: 4, over: false, roleIds: ["clean"], capHitAt: now + 60 * 60_000 },
    { base: "feature", capUsd: 2, spentUsd: 3, over: true, roleIds: ["feature", "feature-2"], capHitAt: null },
  ];
  const text = renderStatus(tmpdir(), snap);
  assert.match(text, /daily cap \(clean\): \$4\.00 of \$10\.00 spent today \(not holding\) · ~cap at 13:00/);
  assert.match(text, /daily cap \(feature\): \$3\.00 of \$2\.00 spent today \(holding now — no new runs until local midnight\) · shared by feature, feature-2/);
  assert.doesNotMatch(text, /daily cap \(dedupe\)/);
});

test("status table prints no cap footnote when no role caps are present", () => {
  const text = renderStatus(tmpdir(), snapshotWith([{ role: "clean" }]));
  assert.doesNotMatch(text, /daily cap \(/);
});

test("a scoped status table filters roleCaps to the scoped group", () => {
  const snap = snapshotWith([
    { role: "clean" },
    { role: "feature" },
    { role: "feature-2" },
  ]);
  snap.roleCaps = [
    { base: "clean", capUsd: 10, spentUsd: 4, over: false, roleIds: ["clean"], capHitAt: null },
    { base: "feature", capUsd: 2, spentUsd: 3, over: true, roleIds: ["feature", "feature-2"], capHitAt: null },
  ];
  const scoped = scopeSnapshotToRoles(snap, ["feature"]);
  assert.deepEqual(scoped.roleCaps?.map((c) => c.base), ["feature"]);
  assert.match(renderStatus(tmpdir(), scoped, undefined, true), /daily cap \(feature\)/);
  assert.doesNotMatch(renderStatus(tmpdir(), scoped, undefined, true), /daily cap \(clean\)/);
});

test("prompt cell: - when no completed run reported a prompt; 46.5k (67% cached); clamped; totals row sums", () => {
  const snap = snapshotWith([
    { role: "clean", promptTokens: 46_500, cacheReadTokens: 31_000, preEditPromptTokens: 12_000, generatedTokens: 1000 },
    { role: "dedupe", promptTokens: 200, cacheReadTokens: 250, preEditPromptTokens: 400, generatedTokens: 100 },
    { role: "tidy", promptTokens: 4650, preEditPromptTokens: 1000, generatedTokens: 10 },
  ]);
  const out = renderStatus(tmpdir(), snap);
  const { headers, cellAt } = tableCells(out);
  const promptCol = headers.indexOf("prompt");
  assert.equal(promptCol, headers.indexOf("output") + 1, "prompt sits immediately after output");
  assert.equal(promptCol, headers.indexOf("peak ctx") - 1, "prompt sits immediately before peak ctx");
  assert.equal(cellAt(rowOf(out, "clean"), promptCol), "46.5k (67% cached · 26% pre-edit)");
  assert.equal(cellAt(rowOf(out, "dedupe"), promptCol), "200 (100% cached · 100% pre-edit)", "cache and pre-edit above the prompt total clamp to 100%");
  assert.equal(cellAt(rowOf(out, "tidy"), promptCol), "4650 (22% pre-edit)", "pre-edit with no cache prints only the pre-edit share");
  const totals = out.split("\n").at(-1) ?? "";
  assert.equal(cellAt(totals, promptCol), "51.4k (61% cached · 26% pre-edit)", "totals row pools prompt, cache and pre-edit");

  const noPrompt = snapshotWith([{ role: "clean", promptTokens: 0, generatedTokens: 1000 }]);
  const out2 = renderStatus(tmpdir(), noPrompt);
  assert.equal(tableCells(out2).cellAt(rowOf(out2, "clean"), promptCol), "-");
});

test("prompt cell is - while a run is in flight", () => {
  const root = tmpdir();
  const snap = snapshotWith([{ role: "clean", promptTokens: 46_500, cacheReadTokens: 31_000, running: true, generatedTokens: 1000 }]);
  snap.running = true;
  const out = renderStatus(root, snap);
  const { headers, cellAt } = tableCells(out);
  assert.equal(cellAt(rowOf(out, "clean"), headers.indexOf("prompt")), "-");
});
