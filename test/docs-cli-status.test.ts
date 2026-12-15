// Pins docs/cli.md's "Check state" table row's machine-checkable claims to the code that emits
// them, so a drifted prompt cell, lease sentence, cap footnote, standing-state alert, JSON key
// or brief usage line breaks a named case instead of silently stale-ing the doc. Part 1/4 of
// the Check-state row pin — the siblings take the row's logs/backlog, reviews/quarantine and
// role-reference segments in their own files. Measured 2026-12-13 against: cmdStatus and
// followStatus in src/cli/cli-query-commands.ts, the prompt column's cell in
// src/ui/status-model.ts (promptCell over displayTokenMetrics) and src/ui/status-render.ts
// (statusRoleRows, statusTotalsRow, headerRunningSpans, the roleCaps footnote),
// compactTokens/wholePercent/usd in src/text/format.ts, clockHm/humanUntil in
// src/text/datetime.ts, the role rows' prompt/cacheRead/preEdit/promptLabel in
// src/ui/status-payload.ts's roleTallyFields, the omit-when-absent standing-state keys in
// status-payload.ts, scopeSnapshotToRoles in src/status/status-data.ts, teamLiveness and the
// two refusal sentences in src/team/team-liveness.ts behind the start guard's same call in
// src/cli/cli-start.ts, the standing alerts in src/ui/team-alert-standings.ts over
// checkBuildCheck/checkBrief/checkRoleNotes/checkSalvagePatches/smallPoolProblems and
// checkPrinciples in src/doctor/, collectSalvagePatches in src/status/status-salvage.ts,
// CAP_HOLDING_PHRASE/CAP_NOT_HOLDING_PHRASE in src/roles/role-view-cap.ts, followView and
// FOLLOW_VIEW_INTERVAL_MS in src/follow.ts, parseFollowFlag in src/cli/cli-flag-specs.ts,
// cmdBrief/renderBrief/readBrief/BRIEF_TEXT_MAX_CHARS in src/cli/cli-brief-command.ts and
// src/brief/brief.ts, and the dashboard twins at GET /api/status in src/gui/gui-routes.ts,
// handleBrief in src/gui/gui-admin-endpoints.ts and the Brief card in
// src/ui/gui/gui-client-settings-cards.ts. The row's behavior is pinned by
// status-header/-model/-render/-payload/-follow/-salvage.test.ts, team-alerts.test.ts and
// cli-status-role.test.ts; this file pins the doc side of the same contract. Tests only; no
// behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fileUnder, repoRoot } from "./helpers/repo-root.js";
import { cliDocRowText, quotedClaim } from "./helpers/doc-claims.js";
import { makeRepo, tmpdir } from "./fixtures/repo-fixtures.js";
import { initProject } from "../src/init/init.js";
import { snapshotWith, headerOf, tableCells, rowOf, SESSION, writePiLog } from "./fixtures/status-fixtures.js";
import { assistantLine } from "./fixtures/pi-events.js";
import { seedSalvagePair } from "./fixtures/salvage-fixtures.js";
import { spentRunnerState } from "./fixtures/runner-fixtures.js";
import { captureJson } from "./fakes/fake-res.js";
import { expectFailAsync } from "./helpers/exit-capture.js";
import { cli } from "./helpers/cli-harness.js";
import { snapshot, snapshotForStatus, scopeSnapshotToRoles } from "../src/status/status-data.js";
import { statusPayload } from "../src/ui/status-payload.js";
import { renderStatus } from "../src/ui/status-render.js";
import { compactTokens, wholePercent, usd } from "../src/text/format.js";
import { clockHm, humanUntil } from "../src/text/datetime.js";
import { todayStamp } from "../src/budget/budget.js";
import { freshRunnerState, saveRunnerState } from "../src/runner/runner-state.js";
import { loadConfig, saveConfig } from "../src/config/config.js";
import { writeJsonFile } from "../src/files/json-files.js";
import {
  configPath,
  roleLessonsPath,
  roleNotesPath,
  teamLeasePath,
} from "../src/paths.js";
import { elsewhereRefusal, restartingRefusal } from "../src/team/team-liveness.js";
import { writeOrchestratorInfo } from "../src/team/team-orchestrator-info.js";
import { roleInScope } from "../src/roles/runner-ids.js";
import { roleLabel } from "../src/roles/role-labels.js";
import { CAP_HOLDING_PHRASE, CAP_NOT_HOLDING_PHRASE } from "../src/roles/role-view-cap.js";
import {
  ROLE_LESSONS_MAX_BYTES,
  ROLE_LESSONS_MAX_COUNT,
  ROLE_NOTES_MAX_BYTES,
} from "../src/roles/role-notes-write.js";
import { PROMPT_END, PROMPT_START, BRIEF_TEXT_MAX_CHARS, renderBrief, readBrief } from "../src/brief/brief.js";
import { PRINCIPLES_MAX_CHARS } from "../src/prompt/principles.js";
import { checkPrinciples } from "../src/doctor/doctor-principles.js";
import { cmdStatus } from "../src/cli/cli-query-commands.js";
import { handleBrief } from "../src/gui/gui-admin-endpoints.js";
import { GUI_CLIENT_SETTINGS_CARDS_JS } from "../src/ui/gui/gui-client-settings-cards.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));

/** The "Check state" table row with its whitespace collapsed, so a claim wrapped across the
 * row still matches one regex; a moved row fails the file by name. */
function rowText(): string {
  return cliDocRowText("Check state");
}

interface Alert {
  key: string;
  tone: string;
  title: string;
  detail: string;
  actions?: Array<{ label: string; act: string }>;
}

interface Payload {
  roles: Array<{
    role: string;
    prompt?: number;
    cacheRead?: number;
    preEdit?: number;
    promptLabel?: string;
  }>;
  alerts: Alert[];
  noDeclaredCheck?: boolean;
  noBrief?: boolean;
  briefTruncated?: boolean;
  roleNotesOverCap?: Array<{ role: string; chars: number }>;
  roleLessonsOverCap?: Array<{ role: string; bytes: number; lessons: number }>;
  salvagePatches?: Array<{ position: number; file: string; savedAt: number; bytes: number }>;
  configProblem?: string;
  principlesTruncated?: boolean;
  teamLiveness?: { state?: string; root?: string; branch?: string; pid?: number };
  roleCaps?: Array<{
    base: string;
    capUsd: number;
    spentUsd: number;
    over: boolean;
    roleIds: string[];
    capHitAt: number | null;
  }>;
  [key: string]: unknown;
}

/** The payload document both observer surfaces carry, read at one pinned clock. */
async function payloadOf(root: string, scope?: readonly string[] | null): Promise<Payload> {
  return (await statusPayload(root, Date.now(), scope ?? null)) as Payload;
}

/** The standing alert the payload raises for `key`, if any. */
function alertOf(payload: Payload, key: string): Alert | undefined {
  return payload.alerts.find((a) => a.key === key);
}

/** A rendered table's prompt cell for `role`, read by the header's own column position. */
function promptCellOf(out: string, role: string): string {
  const { cellAt, headers } = tableCells(out);
  const i = headers.indexOf("prompt");
  assert.ok(i >= 0, `the table prints a prompt column: ${headers.join(",")}`);
  return cellAt(rowOf(out, role), i);
}

/** The rendered table for a snapshot assembled in memory (no repo reads beyond the alerts'). */
function renderSnap(snap: ReturnType<typeof snapshotWith>): string {
  return renderStatus(tmpdir(), snap);
}

// ---------------------------------------------------------------------------
// The prompt column: position, cell format, mid-run exclusion, json twin, totals.

test("docs-cli-status: the row's prompt column sits between output and peak ctx", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-status: the prompt column position",
    /the table prints a `prompt` column between `output` and `peak ctx`/,
  );
  const { headers } = tableCells(renderSnap(snapshotWith([{ role: "clean" }])));
  assert.equal(headers[headers.indexOf("output") + 1], "prompt");
  assert.equal(headers[headers.indexOf("prompt") + 1], "peak ctx");
});

test("docs-cli-status: the prompt cell is compactTokens(prompt) plus the positive-share suffix, each share clamped", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-status: the prompt cell format",
    /`compactTokens\(prompt\)` plus ` \(<share>% cached · <share>% pre-edit\)` when a share is positive \(each share clamped to the prompt total\), and `-` when no completed run reported a prompt/,
  );
  // The doc names the two formatters the cell is built from, so the expected cell is derived
  // from them and the seeded totals — never from the cell assembler itself.
  const prompt = 46_500;
  const cache = 31_000;
  const preEdit = 12_000;
  const expected = `${compactTokens(prompt)} (${wholePercent(cache, prompt)}% cached · ${wholePercent(preEdit, prompt)}% pre-edit)`;
  assert.equal(expected, "46.5k (67% cached · 26% pre-edit)");
  const snap = snapshotWith([{ role: "feature", promptTokens: prompt, cacheReadTokens: cache, preEditPromptTokens: preEdit }]);
  assert.equal(promptCellOf(renderSnap(snap), "feature"), expected);
  // A cache reading above the prompt total clamps its share to the total; the other share is
  // absent (zero), so only the positive share rides the suffix.
  const clamped = snapshotWith([{ role: "feature", promptTokens: 20_000, cacheReadTokens: 25_000 }]);
  assert.equal(
    promptCellOf(renderSnap(clamped), "feature"),
    `${compactTokens(20_000)} (${wholePercent(20_000, 20_000)}% cached)`,
  );
  // A positive total with no positive share is the bare compact figure.
  const bare = snapshotWith([{ role: "feature", promptTokens: prompt }]);
  assert.equal(promptCellOf(renderSnap(bare), "feature"), compactTokens(prompt));
  // No completed run reported a prompt: the cell is `-`.
  const none = snapshotWith([{ role: "feature" }]);
  assert.equal(promptCellOf(renderSnap(none), "feature"), "-");
});

test("docs-cli-status: a mid-run partial fold never reads as the last completed run", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-status: the mid-run exclusion",
    /and `-` when no completed run reported a prompt, including while a run is in flight \(a mid-run partial fold never reads as the last completed run\)/,
  );
  // The persisted totals of the last completed run sit beside a live run's log tail: while the
  // run is in flight the cell reads `-`, never the partial.
  const snap = snapshotWith([
    { role: "feature", promptTokens: 46_500, cacheReadTokens: 31_000, preEditPromptTokens: 12_000, running: true },
  ]);
  assert.equal(promptCellOf(renderSnap(snap), "feature"), "-");
  // The same state on disk, with a live log tail, reads the same way through the payload.
  const repo = makeRepo();
  const s = freshRunnerState("feature");
  s.promptTokens = 46_500;
  s.cacheReadTokens = 31_000;
  s.preEditPromptTokens = 12_000;
  s.running = true;
  saveRunnerState(repo, s);
  writePiLog(repo, "feature", [SESSION, assistantLine("turn one", { tokens: 8_000, output: 300 })]);
  const payload = await payloadOf(repo);
  const f = payload.roles.find((l) => l.role === "feature");
  assert.ok(f, "feature role present in payload");
  assert.equal(f.prompt, 0, "the in-flight partial never reads as the last completed run");
  assert.equal(f.cacheRead, 0);
  assert.equal(f.preEdit, 0);
  assert.equal(f.promptLabel, undefined, "no label without a positive total");
});

test("docs-cli-status: the role json and /api/status carry prompt, cacheRead, preEdit and the positive-total-only promptLabel", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-status: the role json fields",
    /the role rows' `--json` \(and the dashboard's `\/api\/status`\) carry `prompt`, `cacheRead` and `preEdit` for the same last completed run, and a `promptLabel` holding that cell's exact text only when the prompt total is positive/,
  );
  // The dashboard twin: GET /api/status serves the same payload document the CLI prints.
  const routes = fileUnder(ROOT, "src/gui/gui-routes.ts");
  assert.match(routes, /\.\.\.\(await statusPayload\(root\)\)/, "GET /api/status spreads statusPayload");
  const repo = makeRepo();
  // A valid config with a declared check: the quiet repo's two standing banners (no-check,
  // config-problem) stay off, so the rendered table's geometry is the bare table's.
  const cfg = loadConfig(repo);
  cfg.check = { command: "npm test" };
  saveConfig(repo, cfg);
  const s = freshRunnerState("feature");
  s.promptTokens = 46_500;
  s.cacheReadTokens = 31_000;
  s.preEditPromptTokens = 12_000;
  saveRunnerState(repo, s);
  const payload = await payloadOf(repo);
  const f = payload.roles.find((l) => l.role === "feature");
  assert.ok(f, "feature role present in payload");
  assert.equal(f.prompt, 46_500);
  assert.equal(f.cacheRead, 31_000);
  assert.equal(f.preEdit, 12_000);
  // The label is the cell's exact text: the rendered table and the payload agree.
  const rendered = promptCellOf(renderStatus(repo, snapshotForStatus(repo)), "feature");
  assert.equal(f.promptLabel, rendered);
  // A role with no completed prompt reads zeros and carries no label, even with a stale cache
  // reading on disk.
  const repo2 = makeRepo();
  const s2 = freshRunnerState("feature");
  s2.cacheReadTokens = 31_000;
  saveRunnerState(repo2, s2);
  const f2 = (await payloadOf(repo2)).roles.find((l) => l.role === "feature");
  assert.equal(f2?.prompt, 0);
  assert.equal(f2?.cacheRead, 0);
  assert.equal(f2?.preEdit, 0);
  assert.equal(f2?.promptLabel, undefined, "no prompt total carries no promptLabel");
});

test("docs-cli-status: the totals row's prompt cell sums the shown roles and pools their shares", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-status: the totals row prompt cell",
    /the totals row's `prompt` cell sums the shown roles' prompt, cache and pre-edit totals and shows the pooled shares/,
  );
  const snap = snapshotWith([
    { role: "feature", promptTokens: 46_500, cacheReadTokens: 31_000, preEditPromptTokens: 12_000 },
    { role: "bugfix", promptTokens: 20_000 },
  ]);
  const out = renderSnap(snap);
  const { cellAt, headers } = tableCells(out);
  const i = headers.indexOf("prompt");
  const total = cellAt(rowOf(out, "total"), i);
  // The pooled cell from the seeded totals: sum of prompts, sum of each share, shares over the
  // summed prompt total — derived from the formatters the doc names.
  const pooledPrompt = 46_500 + 20_000;
  const pooledCache = 31_000;
  const pooledPreEdit = 12_000;
  assert.equal(
    total,
    `${compactTokens(pooledPrompt)} (${wholePercent(pooledCache, pooledPrompt)}% cached · ${wholePercent(pooledPreEdit, pooledPrompt)}% pre-edit)`,
  );
  // Scoped: the totals sum the shown rows only — a base id takes its instances.
  const scoped = scopeSnapshotToRoles(snap, ["feature"]);
  const scopedOut = renderStatus(tmpdir(), scoped, undefined, true);
  const scopedTotal = tableCells(scopedOut).cellAt(rowOf(scopedOut, "total"), i);
  assert.equal(scopedTotal, `${compactTokens(46_500)} (${wholePercent(31_000, 46_500)}% cached · ${wholePercent(12_000, 46_500)}% pre-edit)`);
});

test("docs-cli-status: --role keeps the listed rows, a base id taking its instances, and works with --json", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-status: the --role scope claim",
    /\(only the listed roles' rows, a base role id taking its instances too; works with `--json`;/,
  );
  // The scope rule itself: a listed base id keeps its instances, another base keeps its own.
  assert.equal(roleInScope("feature-2", ["feature"]), true);
  assert.equal(roleInScope("bugfix", ["feature"]), false);
  const snap = snapshotWith([{ role: "feature" }, { role: "feature-2" }, { role: "bugfix" }]);
  const scoped = scopeSnapshotToRoles(snap, ["feature"]).roles.map((r) => r.role);
  assert.deepEqual(scoped, ["feature", "feature-2"]);
  // The wiring: cmdStatus hands the parsed scope to statusPayload, so --json carries the same
  // scoping as the table.
  const cli = fileUnder(ROOT, "src/cli/cli-query-commands.ts");
  assert.match(cli, /statusPayload\(root, Date\.now\(\), scope\)/);
  // The payload end to end: a two-instance feature team scoped to `feature` keeps both rows.
  const repo = makeRepo();
  await initProject(repo, "role scope doc pin");
  const cfg = loadConfig(repo);
  cfg.roles.feature = { ...cfg.roles.feature!, instances: 2 };
  saveConfig(repo, cfg);
  const payload = await payloadOf(repo, ["feature"]);
  assert.deepEqual(payload.roles.map((r) => r.role), ["feature", "feature-2"]);
});

// ---------------------------------------------------------------------------
// The header's team-lease line and the teamLiveness json key.

test("docs-cli-status: the header's team-lease line prints the start refusals and the not-running line", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-status: the lease-line premise",
    /the header's team line reads the repository's team lease while this checkout's orchestrator is not running:/,
  );
  // The elsewhere sentence: the row quotes the very sentence `tumwater start` refuses with —
  // the emitter's output for a seeded lease is that template with the placeholders filled.
  const elsewhereTemplate = quotedClaim(
    row,
    "docs-cli-status: the elsewhere sentence",
    /this repository's team is already running in <root> on <branch> \(pid <n>\) — stop it there first/,
  )[0];
  const repo = makeRepo();
  const wt = path.join(repo, "lease-checkout");
  fs.mkdirSync(wt, { recursive: true });
  const branch = "tumwater/lease-elsewhere";
  writeJsonFile(teamLeasePath(repo)!, {
    root: wt,
    branch,
    supervisorPid: process.pid,
    startedAt: Date.now(),
  });
  const elsewhere = elsewhereRefusal({ root: wt, branch, pid: process.pid });
  assert.equal(
    elsewhere,
    elsewhereTemplate.replace("<root>", wt).replace("<branch>", branch).replace("<n>", String(process.pid)),
    "the emitter prints the row's quoted sentence",
  );
  assert.ok(headerOf(renderStatus(repo, snapshotForStatus(repo))).includes(elsewhere));
  // The same sentence is the start guard's refusal: cli-start fails with this very emitter.
  const start = fileUnder(ROOT, "src/cli/cli-start.ts");
  assert.match(start, /elsewhereRefusal\(live\) : restartingRefusal\(live\)/);
  // The restarting sentence (the self-redeploy gap): a live lease naming this checkout.
  const restartingTemplate = quotedClaim(
    row,
    "docs-cli-status: the restarting sentence",
    /a team is restarting onto a new build \(supervisor pid <n>\) — wait for the respawn, or stop the team before starting another/,
  )[0];
  const repo2 = makeRepo();
  writeJsonFile(teamLeasePath(repo2)!, {
    root: repo2,
    branch: "main",
    supervisorPid: process.pid,
    startedAt: Date.now(),
  });
  const restarting = restartingRefusal({ pid: process.pid });
  assert.equal(
    restarting,
    restartingTemplate.replace("<n>", String(process.pid)),
    "the emitter prints the row's quoted sentence",
  );
  assert.ok(headerOf(renderStatus(repo2, snapshotForStatus(repo2))).includes(restarting));
  // No live lease: the not-running line stands, verbatim.
  quotedClaim(row, "docs-cli-status: the not-running line", /`not running — start with `tumwater start`/);
  const down = headerOf(renderStatus(makeRepo(), snapshotForStatus(makeRepo())));
  assert.ok(down.includes("not running — start with `tumwater start`"));
  assert.ok(!down.includes("already running"), "no lease: no elsewhere sentence");
});

test("docs-cli-status: the teamLiveness json key rides only while this checkout is not running", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-status: the teamLiveness key claim",
    /`--json` carries the reading as a `teamLiveness` key \(`state`, the lease's `root`\/`branch`\/`pid`\) only while this checkout is not running/,
  );
  // A live lease naming another checkout: the key carries the lease's own fields.
  const repo = makeRepo();
  await initProject(repo, "teamLiveness doc pin");
  const wt = path.join(repo, "lease-checkout");
  fs.mkdirSync(wt, { recursive: true });
  writeJsonFile(teamLeasePath(repo)!, {
    root: wt,
    branch: "main",
    supervisorPid: process.pid,
    startedAt: Date.now(),
  });
  const payload = await payloadOf(repo);
  assert.equal(payload.teamLiveness?.state, "elsewhere");
  assert.equal(payload.teamLiveness?.root, wt);
  assert.equal(payload.teamLiveness?.branch, "main");
  assert.equal(payload.teamLiveness?.pid, process.pid);
  // No lease at all: the reading is `down`, carrying no root/branch/pid.
  const down = await payloadOf(makeRepo());
  assert.equal(down.teamLiveness?.state, "down");
  assert.equal(down.teamLiveness?.root, undefined);
  assert.equal(down.teamLiveness?.branch, undefined);
  assert.equal(down.teamLiveness?.pid, undefined);
  // This checkout's orchestrator running: the key is omitted even with a live lease on disk.
  const running = makeRepo();
  writeJsonFile(teamLeasePath(running)!, {
    root: "/somewhere/else",
    branch: "main",
    supervisorPid: process.pid,
    startedAt: Date.now(),
  });
  writeOrchestratorInfo(running, { pid: process.pid, startedAt: 1, roles: ["feature"] });
  const runningPayload = await payloadOf(running);
  assert.equal(runningPayload.running, true);
  assert.equal(runningPayload.teamLiveness, undefined, "a running checkout carries no teamLiveness");
});

// ---------------------------------------------------------------------------
// The per-role cap footnote and its json twin.

test("docs-cli-status: the roleCaps footnote names the base, today's spend, the holding phrase, shared ids and the forecast", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-status: the footnote claim",
    /the table prints one `dim` footnote line per capped base role under the totals row naming `<base>`, today's `<spent> of <cap>`, `holding now — no new runs until local midnight` or `not holding`, the instance ids sharing the group when it has more than one, and `~cap at HH:MM` when a forecast stands/,
  );
  // The dim tone is the footnote line's: the renderer pushes it under the totals row.
  const render = fileUnder(ROOT, "src/ui/status-render.ts");
  assert.match(render, /if \(snap\.roleCaps\) \{[\s\S]{0,500}tone: "dim"/);
  // A capped role under its cap: base, spent of cap, and the not-holding phrase.
  const snap = snapshotWith([{ role: "clean" }]);
  snap.roleCaps = [{ base: "clean", capUsd: 1, spentUsd: 0.5, over: false, roleIds: ["clean"], capHitAt: null }];
  const out = renderSnap(snap);
  assert.ok(
    out.includes(`daily cap (${roleLabel("clean")}): ${usd(0.5)} of ${usd(1)} spent today (${CAP_NOT_HOLDING_PHRASE})`),
    `the not-holding footnote: ${out}`,
  );
  // Over the cap: the holding phrase stands in its place.
  const holding = snapshotWith([{ role: "clean" }]);
  holding.roleCaps = [{ base: "clean", capUsd: 1, spentUsd: 1.5, over: true, roleIds: ["clean"], capHitAt: null }];
  assert.ok(renderSnap(holding).includes(CAP_HOLDING_PHRASE));
  // A group with more than one instance names the ids sharing it; a forecast rides last.
  const group = snapshotWith([{ role: "feature" }, { role: "feature-2" }]);
  const capHitAt = Date.UTC(2026, 11, 13, 18, 30, 0);
  group.roleCaps = [
    { base: "feature", capUsd: 10, spentUsd: 4, over: false, roleIds: ["feature", "feature-2"], capHitAt },
  ];
  const groupOut = renderSnap(group);
  assert.ok(groupOut.includes(`shared by ${["feature", "feature-2"].join(", ")}`));
  assert.ok(groupOut.includes(`~cap at ${clockHm(capHitAt)}`));
  // No capped role: no footnote line (the table stays byte-identical).
  assert.ok(!renderSnap(snapshotWith([{ role: "clean" }])).includes("daily cap"));
});

test("docs-cli-status: the roleCaps json rows carry the named keys, scoped to the shown rows like the table", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-status: the roleCaps json claim",
    /the same array rides `--json` as `roleCaps` \(`base`, `capUsd`, `spentUsd`, `over`, `roleIds`, `capHitAt`\), scoped to the shown rows like the table/,
  );
  const repo = makeRepo();
  await initProject(repo, "roleCaps doc pin");
  const cfg = loadConfig(repo);
  cfg.maxDailyCostUsdPerRole = { clean: 1 };
  saveConfig(repo, cfg);
  saveRunnerState(repo, spentRunnerState("clean", 0.5));
  const payload = await payloadOf(repo);
  const cap = payload.roleCaps?.[0];
  assert.ok(cap, "a capped role rides the payload");
  // The exact key list the row names — no more, no fewer.
  assert.deepEqual(
    Object.keys(cap).sort(),
    ["base", "capHitAt", "capUsd", "over", "roleIds", "spentUsd"],
  );
  assert.equal(cap.base, "clean");
  assert.equal(cap.capUsd, 1);
  assert.equal(cap.spentUsd, 0.5);
  assert.equal(cap.over, false);
  assert.deepEqual(cap.roleIds, ["clean"]);
  // Scoped to the shown rows: a scope keeping no shown role drops the key entirely.
  const scoped = await payloadOf(repo, ["clean"]);
  assert.equal(scoped.roleCaps?.length, 1, "a scope keeping the capped role keeps its row");
  const other = await payloadOf(repo, ["bugfix"]);
  assert.equal(other.roleCaps, undefined, "a scope keeping no capped role drops roleCaps");
});

// ---------------------------------------------------------------------------
// The standing states and their --json twins.

test("docs-cli-status: no-check is the blue Declaring a build check info alert with its noDeclaredCheck key", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-status: the no-check claim",
    /a project with no declared check surfaces a standing blue `no-check` info alert \("Declaring a build check"\) here and on the dashboard, since the review gate's build pre-check, the red-main baseline and redeploy's green check are off until a check merges, and its `--json` carries that state as a `noDeclaredCheck` key — the alert says tumwater is declaring the check itself \(the director finds the project's test, typecheck or build command and declares it\)/,
  );
  const repo = makeRepo();
  let payload = await payloadOf(repo);
  assert.equal(payload.noDeclaredCheck, true, "the json key stands with no declared check");
  const alert = alertOf(payload, "no-check");
  assert.ok(alert, "the standing alert stands");
  assert.equal(alert.tone, "blue", "no-check is the one blue info alert");
  assert.equal(alert.title, "Declaring a build check");
  // The alert's detail is the doctor `check` row's own sentence: it says tumwater is declaring
  // the check itself (the director finds the command), and names the gates off until it merges.
  assert.match(alert.detail, /the director finds this project's test, typecheck or build command and declares it/);
  assert.match(alert.detail, /review gate's build pre-check, the red-main baseline and redeploy's green check/);
  // Declaring a check clears the state and the alert.
  const cfg = loadConfig(repo);
  cfg.check = { command: "npm test" };
  saveConfig(repo, cfg);
  payload = await payloadOf(repo);
  assert.equal(payload.noDeclaredCheck, undefined);
  assert.equal(alertOf(payload, "no-check"), undefined);
});

test("docs-cli-status: no-cap is the blue standing advisory a billable team without a cap raises", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-status: the no-cap claim",
    /a billable team with no daily cap surfaces a standing blue `no-cap` info alert on `tumwater status` and the dashboard, naming the day's spend and the `tumwater config set maxDailyCostUsd <n>` remedy, its dashboard button opening the cap editor; an all-free team raises none/,
  );
  const repo = makeRepo();
  // Cap 0 disables the gate; the quiet repo's default config prices no model, so the team
  // reads billable and the standing advisory stands over the no-cap state.
  const cfg = loadConfig(repo);
  cfg.maxDailyCostUsd = 0;
  saveConfig(repo, cfg);
  const s = freshRunnerState("feature");
  s.dayStamp = todayStamp();
  s.dayCostUsd = 12.34;
  saveRunnerState(repo, s);
  const payload = await payloadOf(repo);
  const alert = alertOf(payload, "no-cap");
  assert.ok(alert, "the standing advisory stands while the team is billable and uncapped");
  assert.equal(alert.tone, "blue", "a team uncapped by choice asks nothing — blue, not needs-you");
  assert.equal(alert.title, "No daily cost cap");
  assert.match(alert.detail, /\$12\.34 spent today/);
  assert.match(alert.detail, /tumwater config set maxDailyCostUsd <n>/);
  assert.deepEqual(alert.actions, [{ label: "Set a cap", act: "budget" }]);
  // Setting a cap clears the advisory: the arms are mutually exclusive by construction.
  const capped = loadConfig(repo);
  capped.maxDailyCostUsd = 50;
  saveConfig(repo, capped);
  const after = await payloadOf(repo);
  assert.equal(alertOf(after, "no-cap"), undefined, "a capped team raises no no-cap advisory");
});

test("docs-cli-status: no-brief is the amber alert on status and the dashboard with its noBrief key", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-status: the no-brief claim",
    /a brief file whose `tumwater:prompt` block is missing or empty surfaces a standing amber `no-brief` alert on `tumwater status` and the dashboard, and its `--json` carries that state as a `noBrief` key/,
  );
  const repo = makeRepo();
  // A marker-less README is the missing-block state; the alert stands on both surfaces.
  fs.writeFileSync(path.join(repo, "README.md"), "# p\n\nNo prompt block here.\n");
  let payload = await payloadOf(repo);
  assert.equal(payload.noBrief, true, "the json key stands");
  const alert = alertOf(payload, "no-brief");
  assert.ok(alert, "the standing alert stands");
  assert.equal(alert.tone, "amber");
  assert.equal(alert.title, "No project brief");
  // The visible half: `tumwater status` itself prints the alert under its header.
  assert.ok(renderStatus(repo, snapshotForStatus(repo)).includes("No project brief"));
  // An empty marked block is the same silent state.
  fs.writeFileSync(path.join(repo, "README.md"), `# p\n\n${PROMPT_START}${PROMPT_END}\n`);
  payload = await payloadOf(repo);
  assert.equal(payload.noBrief, true, "an empty block is the same state");
  // A resolved brief clears the key and the alert.
  fs.writeFileSync(path.join(repo, "README.md"), `# p\n\n${PROMPT_START}\nBuild a thing.\n${PROMPT_END}\n`);
  payload = await payloadOf(repo);
  assert.equal(payload.noBrief, undefined);
  assert.equal(alertOf(payload, "no-brief"), undefined);
});

test("docs-cli-status: brief-truncated is the second amber alert with its briefTruncated key", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-status: the brief-truncated claim",
    /a brief block over its read cap surfaces a second standing amber `brief-truncated` alert \(the twin of the doctor `brief` row's over-cap warn, and its `--json` carries that state as a `briefTruncated` key\)/,
  );
  const repo = makeRepo();
  fs.writeFileSync(
    path.join(repo, "README.md"),
    `# p\n\n${PROMPT_START}\n${"x".repeat(BRIEF_TEXT_MAX_CHARS + 1)}\n${PROMPT_END}\n`,
  );
  let payload = await payloadOf(repo);
  assert.equal(payload.briefTruncated, true, "the json key stands over the cap");
  const alert = alertOf(payload, "brief-truncated");
  assert.ok(alert, "the standing alert stands");
  assert.equal(alert.tone, "amber");
  // At the cap the state clears, as the doctor row's over-cap warn does.
  fs.writeFileSync(
    path.join(repo, "README.md"),
    `# p\n\n${PROMPT_START}\n${"x".repeat(BRIEF_TEXT_MAX_CHARS)}\n${PROMPT_END}\n`,
  );
  payload = await payloadOf(repo);
  assert.equal(payload.briefTruncated, undefined);
  assert.equal(alertOf(payload, "brief-truncated"), undefined);
});

test("docs-cli-status: instance-pool is the amber pool alert, with no --json key of its own", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-status: the instance-pool claim",
    /a workspace pool whose `worktreeSlots` sits below `maxConcurrent` while an instance role runs more than one instance surfaces a standing amber `instance-pool` alert on `tumwater status` and the dashboard \(the twin of the doctor `parallel instances` row's pool clause\)/,
  );
  const repo = makeRepo();
  await initProject(repo, "instance-pool doc pin");
  const cfg = loadConfig(repo);
  cfg.worktreeSlots = 2;
  // feature runs two instances; bugfix is pinned to one so the clause names a single role.
  cfg.roles.feature = { ...cfg.roles.feature!, instances: 2 };
  cfg.roles.bugfix = { ...cfg.roles.bugfix!, instances: 1 };
  saveConfig(repo, cfg);
  const reloaded = loadConfig(repo);
  const payload = await payloadOf(repo);
  const alert = alertOf(payload, "instance-pool");
  assert.ok(alert, "the standing alert stands");
  assert.equal(alert.tone, "amber");
  // The detail names the multi-instance role and the configured pool figures.
  assert.ok(
    alert.detail.includes(
      `feature run instances but worktreeSlots ${reloaded.worktreeSlots} is below maxConcurrent ${reloaded.maxConcurrent}`,
    ),
    `the pool clause: ${alert.detail}`,
  );
  // The row names no --json twin for this state, and none exists: the standing keys the payload
  // carries are exactly the ones the row names.
  assert.ok(!Object.keys(payload).some((k) => /instancePool/i.test(k)), "no instance-pool json key");
});

test("docs-cli-status: role-notes-truncated is the amber alert with the roleNotesOverCap { role, chars } array", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-status: the role-notes claim",
    /a role note running past the 4 KB read bound surfaces a standing amber `role-notes-truncated` alert on `tumwater status` and the dashboard[\s\S]*?its `--json` carries the over-bound roles as a `roleNotesOverCap` array of `\{ role, chars \}`/,
  );
  // The doc's "4 KB read bound" is the one bound constant.
  assert.equal(ROLE_NOTES_MAX_BYTES, 4096);
  const repo = makeRepo();
  const notesDir = path.dirname(roleNotesPath(repo, "feature"));
  fs.mkdirSync(notesDir, { recursive: true });
  const text = "x".repeat(ROLE_NOTES_MAX_BYTES + 1);
  fs.writeFileSync(roleNotesPath(repo, "feature"), text);
  const payload = await payloadOf(repo);
  // The array carries the over-bound role and its character count, as seeded.
  assert.deepEqual(payload.roleNotesOverCap, [{ role: "feature", chars: text.length }]);
  const alert = alertOf(payload, "role-notes-truncated");
  assert.ok(alert, "the standing alert stands");
  assert.equal(alert.tone, "amber");
  assert.ok(alert.title.includes(`${ROLE_NOTES_MAX_BYTES}-character read bound`), `the title names the bound: ${alert.title}`);
  // At the bound the state clears.
  fs.writeFileSync(roleNotesPath(repo, "feature"), "x".repeat(ROLE_NOTES_MAX_BYTES));
  const under = await payloadOf(repo);
  assert.equal(under.roleNotesOverCap, undefined);
  assert.equal(alertOf(under, "role-notes-truncated"), undefined);
});

test("docs-cli-status: role-lessons-over-cap is the amber alert with the roleLessonsOverCap array in descending-byte order", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-status: the role-lessons claim",
    /a role's lessons store grown past its 12-lesson \/ 2048-byte caps surfaces a standing amber `role-lessons-over-cap` alert on `tumwater status` and the dashboard[\s\S]*?its `--json` carries the over-cap stores as a `roleLessonsOverCap` array of `\{ role, bytes, lessons \}` in descending-byte order/,
  );
  // The doc's caps are the one pair of constants.
  assert.equal(ROLE_LESSONS_MAX_COUNT, 12);
  assert.equal(ROLE_LESSONS_MAX_BYTES, 2048);
  const repo = makeRepo();
  const lessonsDir = path.dirname(roleLessonsPath(repo, "feature"));
  fs.mkdirSync(lessonsDir, { recursive: true });
  // Two over-cap stores at the count cap, one with the longer filler: the byte order is the
  // order the array carries, bugfix (longer) before feature.
  const lessonsText = (filler: string) =>
    `<!-- next: L${ROLE_LESSONS_MAX_COUNT + 1} -->\n` +
    Array.from({ length: ROLE_LESSONS_MAX_COUNT + 1 }, (_, i) => `- L${i + 1} (2026-11-23): ${filler}`).join("\n") +
    "\n";
  const featureText = lessonsText("keep this");
  const bugfixText = lessonsText("keep this and a good deal more text to grow the store");
  fs.writeFileSync(roleLessonsPath(repo, "feature"), featureText);
  fs.writeFileSync(roleLessonsPath(repo, "bugfix"), bugfixText);
  const featureBytes = Buffer.byteLength(featureText, "utf8");
  const bugfixBytes = Buffer.byteLength(bugfixText, "utf8");
  assert.ok(bugfixBytes > featureBytes, "the seeded stores differ in bytes");
  const payload = await payloadOf(repo);
  assert.deepEqual(payload.roleLessonsOverCap, [
    { role: "bugfix", bytes: bugfixBytes, lessons: ROLE_LESSONS_MAX_COUNT + 1 },
    { role: "feature", bytes: featureBytes, lessons: ROLE_LESSONS_MAX_COUNT + 1 },
  ]);
  const alert = alertOf(payload, "role-lessons-over-cap");
  assert.ok(alert, "the standing alert stands");
  assert.equal(alert.tone, "amber");
  assert.ok(
    alert.title.includes(`${ROLE_LESSONS_MAX_COUNT}-lesson / ${ROLE_LESSONS_MAX_BYTES}-byte lessons caps`),
    `the title names the caps: ${alert.title}`,
  );
});

test("docs-cli-status: salvage-patches is the amber alert naming the retention window, with the oldest-first salvagePatches array", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-status: the salvage-patches claim",
    /it names the configured `sessionRetentionDays` window and how long the oldest kept patch has left before the pass reaches it, saying outright that the patches are never pruned when the window is `0`\), and its `--json` carries the kept patches as a `salvagePatches` array of `\{ position, file, savedAt, bytes \}` oldest first/,
  );
  const repo = makeRepo();
  await initProject(repo, "salvage doc pin");
  const files = seedSalvagePair(repo);
  const payload = await payloadOf(repo);
  // The array is oldest first, each row carrying the seeded patch's own file, mtime and size.
  const older = fs.statSync(files.older);
  const newer = fs.statSync(files.newer);
  assert.ok(older.mtimeMs < newer.mtimeMs, "the seeded pair is older-first by mtime");
  assert.deepEqual(payload.salvagePatches, [
    { position: 1, file: "a.patch", savedAt: older.mtimeMs, bytes: older.size },
    { position: 2, file: "b.patch", savedAt: newer.mtimeMs, bytes: newer.size },
  ]);
  // The alert names the configured retention window and the oldest patch's remaining time.
  const alert = alertOf(payload, "salvage-patches");
  assert.ok(alert, "the standing alert stands");
  assert.equal(alert.tone, "amber");
  const cfg = loadConfig(repo);
  assert.ok(cfg.sessionRetentionDays > 0, "the default window is live");
  assert.ok(
    alert.detail.includes(`session retention prunes a patch older than ${cfg.sessionRetentionDays}d, so the oldest goes in `),
    `the window clause: ${alert.detail}`,
  );
  // The countdown is a humanUntil reading of the oldest patch's deadline, never a `0s` one.
  const deadline = older.mtimeMs + cfg.sessionRetentionDays * 86_400_000;
  assert.ok(alert.detail.includes(humanUntil(deadline, Date.now())), `the countdown: ${alert.detail}`);
  // A zero window says outright the patches are never pruned.
  const off = loadConfig(repo);
  off.sessionRetentionDays = 0;
  saveConfig(repo, off);
  const offPayload = await payloadOf(repo);
  const offAlert = alertOf(offPayload, "salvage-patches");
  assert.ok(offAlert, "the alert stands with the window off");
  assert.ok(offAlert.detail.includes("session retention is off, so these patches are never pruned"));
  assert.ok(!offAlert.detail.includes("prunes a patch older than"), "no window figure with the window off");
});

test("docs-cli-status: salvagePatches' position is the number tumwater salvage prints", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-status: the position claim",
    /`position` being the same 1-based oldest-first number the doctor `salvage patches` row and `tumwater salvage` print for a patch, which `salvage --show <n>` and `--drop <n>` address/,
  );
  // The salvage list numbers its rows from the same oldest-first walk, 1-based, and prints
  // that number beside each file — the number --show/--drop address.
  const command = fileUnder(ROOT, "src/cli/cli-salvage-command.ts");
  assert.match(command, /position: i \+ 1/, "the list numbers rows 1-based over the kept walk");
  assert.match(command, /\$\{p\.position\}\. \$\{p\.file\}/, "the list prints the position beside the file");
  // The status payload's rows come from the same walk the doctor row reads.
  const doctor = fileUnder(ROOT, "src/doctor/doctor-salvage.ts");
  assert.match(doctor, /collectSalvagePatches\(root\)/, "the doctor row reads the same kept-patch walk");
});

test("docs-cli-status: config-problem is the amber alert with the configProblem string, clearing when a valid file loads", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-status: the config-problem claim",
    /a broken or missing `tumwater\.json` — the live config failing to load while the team keeps its last good one — surfaces a standing amber `config-problem` alert on `tumwater status` and the dashboard[\s\S]*?its `--json` carries the load error \(or the missing-file sentence\) as a `configProblem` string key, clearing when a valid file loads again/,
  );
  const repo = makeRepo();
  // A valid config file first: the missing-file sentence is itself a configProblem state.
  saveConfig(repo, loadConfig(repo));
  // A valid config: no key, no alert.
  let payload = await payloadOf(repo);
  assert.equal(payload.configProblem, undefined);
  assert.equal(alertOf(payload, "config-problem"), undefined);
  // A broken file: the load error rides the key and the alert.
  fs.writeFileSync(configPath(repo), "{ not json");
  payload = await payloadOf(repo);
  assert.match(payload.configProblem ?? "", /is not valid JSON/, "the parse error rides the key");
  const broken = alertOf(payload, "config-problem");
  assert.ok(broken, "the standing alert stands");
  assert.equal(broken.tone, "amber");
  assert.match(broken.title, /tumwater\.json cannot be loaded/);
  // A missing file: the missing-file sentence stands instead.
  fs.rmSync(configPath(repo));
  payload = await payloadOf(repo);
  assert.match(payload.configProblem ?? "", /tumwater\.json is missing/, "the missing-file sentence rides the key");
  // A valid file loads again: the key and the alert clear.
  const cfg = loadConfig(repo);
  saveConfig(repo, cfg);
  payload = await payloadOf(repo);
  assert.equal(payload.configProblem, undefined);
  assert.equal(alertOf(payload, "config-problem"), undefined);
});

test("docs-cli-status: principlesTruncated is the diagnostic key with no status alert of its own", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-status: the principlesTruncated claim",
    /while `tumwater doctor`'s `principles` row still warns on the over-cap state, and its `--json` carries that state as a `principlesTruncated` key \(a diagnostic with no status alert of its own now\)/,
  );
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PRINCIPLES.md"), "x".repeat(PRINCIPLES_MAX_CHARS + 1));
  const payload = await payloadOf(repo);
  assert.equal(payload.principlesTruncated, true, "the diagnostic key stands over the cap");
  // No status alert of its own: the standing list carries no principles key.
  assert.ok(
    !payload.alerts.some((a) => /principles/i.test(a.key)),
    "the over-cap state raises no standing alert of its own",
  );
  // The doctor `principles` row still warns on the over-cap state.
  assert.equal(checkPrinciples(repo).level, "warn");
});

// ---------------------------------------------------------------------------
// The follow rules and the brief command.

test("docs-cli-status: status -f repaints at the fixed cadence until the parent exits and refuses --json", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-status: the follow claim",
    /`-f\/--follow` repaints the table every couple of seconds until Ctrl\+C or its parent process exits \(a backgrounded follow does not outlive its parent, like `logs -f`\); it refuses `--json`/,
  );
  // "A couple of seconds" is the one default cadence: a fixed constant, no knob, and the
  // repaint loop's default interval reads it. The parent-death watch ends the loop — the same
  // watch `logs -f`'s mechanism arms (the row's "like `logs -f`").
  const follow = fileUnder(ROOT, "src/follow.ts");
  assert.match(follow, /const FOLLOW_VIEW_INTERVAL_MS = 2000;/);
  assert.match(follow, /seams\.intervalMs \?\? FOLLOW_VIEW_INTERVAL_MS/);
  assert.match(follow, /startParentDeathWatch\(\(\) => \{\s*clearInterval\(timer\);/);
  assert.match(follow, /followUntilParentGone/, "the logs -f twin shares the module");
  // cmdStatus routes the follow through followView with the same parent-death rule.
  const cli = fileUnder(ROOT, "src/cli/cli-query-commands.ts");
  assert.match(cli, /await followStatus\(root, scope, seams\)/);
  assert.match(cli, /followView\(\(\) => renderStatus/);
  // The refusal: -f and --json are rivals, with the shared sentence naming status.
  const repo = makeRepo();
  await initProject(repo, "follow refusal doc pin");
  const stderr = await expectFailAsync(() => cmdStatus(repo, ["-f", "--json"], { ppid: () => 4242, intervalMs: 5 }));
  assert.match(stderr, /status --json prints one document; -f\/--follow repaints a live view — drop one of them/);
});

test("docs-cli-status: tumwater brief prints the file, the brief: N of 4096 chars usage line and chars/maxChars in --json", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-status: the brief claim",
    /`tumwater brief \[--json\]` \(the brief, its file, and a `brief: N of 4096 chars` usage line and `chars`\/`maxChars` in `--json`; the dashboard's Brief card shows the same count and updates as you type\)/,
  );
  // The usage line's cap is the one constant the row names.
  assert.equal(BRIEF_TEXT_MAX_CHARS, 4096);
  // renderBrief's line is the doc's template with N the prompt's length.
  const prompt = "Build a widget.";
  assert.equal(
    renderBrief({ file: "README.md", prompt }),
    `README.md\nbrief: ${prompt.length} of ${BRIEF_TEXT_MAX_CHARS} chars\n${prompt}`,
  );
  // The command prints it over a fixture repo, and --json carries the same reading.
  const repo = makeRepo();
  await initProject(repo, "brief doc pin");
  const brief = readBrief(repo);
  assert.ok(brief, "init leaves a brief to read");
  const plain = await cli(repo, "brief");
  assert.equal(plain.code, 0);
  assert.ok(
    plain.stdout.startsWith(`${brief.file}\nbrief: ${brief.prompt.length} of 4096 chars\n`),
    `the usage line: ${plain.stdout.split("\n")[1]}`,
  );
  const json = await cli(repo, "brief", "--json");
  assert.equal(json.code, 0);
  const payload = JSON.parse(json.stdout) as { file: string; prompt: string; chars: number; maxChars: number };
  assert.equal(payload.file, brief.file);
  assert.equal(payload.prompt, brief.prompt);
  assert.equal(payload.chars, brief.prompt.length, "chars measures the prompt the same way");
  assert.equal(payload.maxChars, BRIEF_TEXT_MAX_CHARS);
});

test("docs-cli-status: the dashboard Brief card shows the same count and updates as you type", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-status: the Brief card claim",
    /the dashboard's Brief card shows the same count and updates as you type/,
  );
  // GET /api/brief serves the same reading the CLI's --json carries.
  const repo = makeRepo();
  await initProject(repo, "brief card doc pin");
  const { data } = await captureJson((res) => handleBrief(res, repo));
  const brief = readBrief(repo);
  assert.ok(brief, "init leaves a brief to read");
  const card = data as { file: string; prompt: string; chars: number; maxChars: number };
  assert.equal(card.file, brief.file);
  assert.equal(card.chars, brief.prompt.length, "the card's count is the prompt's own length");
  assert.equal(card.maxChars, BRIEF_TEXT_MAX_CHARS);
  // The card renders that count and re-counts the textarea live as the operator types.
  assert.match(GUI_CLIENT_SETTINGS_CARDS_JS, /d\.chars \+ " of " \+ d\.maxChars \+ " chars/);
  assert.match(GUI_CLIENT_SETTINGS_CARDS_JS, /textarea\.value\.length \+ " of " \+ d\.maxChars \+ " chars"/);
});

// The snapshot's standing fields stay absent when their state is absent: one poll over a quiet
// repo carries none of the eight twins, so a green team's --json stays byte-identical.
test("docs-cli-status: a quiet repo carries none of the standing-state keys", async () => {
  const repo = makeRepo();
  await initProject(repo, "quiet standing keys doc pin");
  const snap = await snapshot(repo);
  assert.equal(snap.noBrief, undefined);
  assert.equal(snap.briefTruncated, undefined);
  assert.equal(snap.roleNotesOverCap, undefined);
  assert.equal(snap.roleLessonsOverCap, undefined);
  assert.equal(snap.salvagePatches, undefined);
  assert.equal(snap.configProblem, undefined);
  const payload = await payloadOf(repo);
  for (const key of ["noBrief", "briefTruncated", "roleNotesOverCap", "roleLessonsOverCap", "salvagePatches", "configProblem"]) {
    assert.equal(key in payload, false, `a quiet repo carries no ${key} key`);
  }
});
