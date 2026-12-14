// Pins docs/cli.md's "Control the roles" table row's cleanup-and-stop segment — the
// reclaim candidate list and its three real-pass statuses, the retire rails and the
// dashboard's Enable/Retire/Disable twins, the abort --all marker rule and its browser
// twin, the restart cooldown waiver, the stop scheduling statuses and the dashboard's
// "Stop the team later" control, and the reset-counters ack and its dashboard twins — to
// the code that emits them, so a changed status word, ack field, refusal sentence or rail
// breaks a named case instead of silently stale-ing the doc. Part 2/2 of the row's pin;
// the sibling test/docs-cli-control-holds.test.ts takes the row's pause/resume/wake
// segment. Emitters measured: cmdReclaim/cmdAbort/cmdRestart/cmdStop/cmdResetCounters in
// src/cli/cli-operator-commands.ts and cmdRetire in src/cli/cli-retire-command.ts, behind
// the marker requests (requestAbort/requestAbortAll/requestRestart/
// requestScheduledStop/requestResetCounters/runManualReclaimOutcome), NO_HARNESS_ERROR
// and markerApplyNote in src/operator/operator-intent.ts; the reclaim pass, its manual
// ack and its candidate inspection in src/team/team-reclaim.ts; the retire collection,
// safety rails, preview and removal in src/operator/operator-retire.ts; the stop marker
// and scheduled-stop reader in src/team/team-state.ts over src/paths.ts; the abort
// consumer's merge matching and the restart/reset/reclaim consumers in
// src/operator/operator-requests.ts, consumed each poll by src/orchestrator/
// orchestrator-poll.ts; the forced-restart cooldown waiver in src/redeploy/
// redeployer.ts; the scheduled stop's status display in src/status/status-data.ts over
// runWindowBadge in src/ui/badges.ts and src/ui/status-render.ts; the dashboard twins'
// reclaim and restart buttons and the disk row in src/ui/gui/gui-client-team.ts, the
// run-act dispatcher in src/ui/gui/gui-client-run-act.ts, the Roles card's Abort all
// button, per-role Stop control and reset button in src/ui/gui/gui-client-roles.ts, the
// Settings card's Disabled-roles card in src/ui/gui/gui-client-settings-cards.ts, the
// role drawer's Disable and reset buttons in src/ui/gui/gui-client-drawer.ts, the "Stop
// the team later" control in src/ui/gui/gui-client-operator.ts, and the routes and
// handlers in src/gui/gui-routes.ts, src/gui/gui-operator-commands.ts,
// src/gui/gui-config-commands.ts and src/gui/gui-admin-endpoints.ts. The behavior side
// is pinned without the doc by test/cli-operator-commands.test.ts,
// test/cli-operators.test.ts, test/run-marker.test.ts, test/operator-retire.test.ts,
// test/operator-retire-merge-ref.test.ts, test/gui-operator.test.ts, test/gui-retire.test.ts,
// test/gui-client-roles.test.ts, test/gui-client-settings.test.ts,
// test/gui-client-drawer.test.ts, test/gui-client.test.ts and test/redeployer.test.ts
// (none cites docs/cli.md); this file pins the doc side of the same contract and the
// doc-to-emitter link, deriving every expected value from the row text or the fixture's
// own state — never from the emitter's output and never by importing the emitter's
// constants. Tests only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cliDocRowText, quotedClaim } from "./helpers/doc-claims.js";
import { cli } from "./helpers/cli-harness.js";
import {
  initializedRepo,
  initializedWorktree,
  mainSha,
  makeRepo,
  sh,
  tmpdir,
  worktreeAt,
  writeConfig,
} from "./fixtures/repo-fixtures.js";
import { readJson } from "./helpers/json-read.js";
import { clientScope, iconStub } from "./helpers/gui-client-scope.js";
import { disableRole } from "./helpers/disable-role.js";
import { fileUnder, repoRoot } from "./helpers/repo-root.js";
import { freshRunnerState, saveRunnerState } from "../src/runner/runner-state.js";
import { loadRunnerState } from "../src/runner/runner-state-load.js";
import { writeJsonAtomic } from "../src/files/json-files.js";
import { writeOrchestratorMarker } from "./fixtures/log-fixtures.js";
import { spawnLiveChild, stopChild } from "./helpers/child-process.js";
import { sleep } from "./helpers/wait.js";
import { expectOkAsync } from "./helpers/exit-capture.js";
import { errnoError } from "./helpers/fs-faults.js";
import { cmdStop } from "../src/cli/cli-operator-commands.js";
import { handleRetireList } from "../src/gui/gui-endpoints.js";
import { handleRoleEnable } from "../src/gui/gui-endpoint-commands.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { mergeRefExists } from "./fixtures/orchestrator-fixtures.js";
import { branchHead, setRef } from "../src/git/git.js";
import {
  abortRequestPath,
  branchName,
  configPath,
  mergeRefName,
  pausedRolesPath,
  reclaimRequestPath,
  resetRequestPath,
  restartRequestPath,
  scheduledStopPath,
  worktreesDir,
  worktreeUsePath,
} from "../src/paths.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));
const TWO_H = 2 * 3_600_000;

// --- the row and its cleanup-and-stop segment ---

/** The clause that opens the row's cleanup-and-stop segment: part 1/2's
 * pause/resume/wake claims end just before it, and everything from it to the row's end
 * is the reclaim/retire/abort/restart/stop/reset-counters claims this file pins. */
const RECLAIM_CLAUSE = "`tumwater reclaim [--dry-run] [--json]`";

/** The row's cleanup-and-stop segment, whitespace-collapsed. A moved or renamed reclaim
 * clause fails by name so the slice cannot silently widen into the sibling's segment. */
function actionSegment(): string {
  const row = cliDocRowText("Control the roles");
  const start = row.indexOf(RECLAIM_CLAUSE);
  assert.ok(
    start > 0,
    `the Control the roles row no longer carries ${RECLAIM_CLAUSE} opening the cleanup-and-stop segment`,
  );
  return row.slice(start);
}

// --- doc-side claims: the row says what the emitters must do ---

test("the row claims reclaim drops gitignored build outputs and its --dry-run --json candidate shape", () => {
  const segment = actionSegment();
  quotedClaim(
    segment,
    "the row's reclaim flag surface",
    /`tumwater reclaim \[--dry-run\] \[--json\]` \(drop gitignored build outputs from every workspace;/,
  );
  quotedClaim(
    segment,
    "the row's reclaim candidate shape",
    /`--dry-run` lists the candidates and cleans nothing \(`--json` prints them as `\{ dryRun, idleReclaimHours, candidates \}`, each candidate carrying `name`, `dir`, `idleHours`, `paths`, `resumePending` and `reclaimable`\)/,
  );
});

test("the row enumerates the reclaim --json acknowledgement's three statuses and their fields", () => {
  const match = quotedClaim(
    actionSegment(),
    "the row's reclaim ack enumeration",
    /the real pass's `--json` prints one `\{command:"reclaim", status:\.\.\.\}` acknowledgement object instead of the prose line — `status` `requested` \(a live team does the cleaning\), `reclaimed` \(carrying `worktrees`, `freedGB`, `freeGB` and `durationMs`\) or `nothing_to_reclaim` — so a script can run a reclaim without parsing the prose/,
  );
  // The field tokens the reclaimed ack must carry, read from the row itself.
  for (const field of ["`worktrees`", "`freedGB`", "`freeGB`", "`durationMs`"])
    assert.ok(match[0].includes(field), `the row's reclaimed enumeration no longer names ${field}`);
});

test("the row claims the dashboard disk row's reclaim button runs one pass the same way", () => {
  quotedClaim(
    actionSegment(),
    "the row's disk-row reclaim twin",
    /the dashboard disk row's reclaim button runs one pass the same way\)/,
  );
});

test("the row claims retire removes a disabled role's leftovers, the gone-id rule, --force, and --dry-run", () => {
  const segment = actionSegment();
  quotedClaim(
    segment,
    "the row's retire removal claim",
    /`tumwater retire --role <id> \[--dry-run\]` \(remove a disabled role's workspace, branch, and per-role state — use after setting `enabled: false` for that role, lowering `instances`, or removing a custom role —/,
  );
  quotedClaim(
    segment,
    "the row's gone-id acceptance rule",
    /an id no longer in `tumwater\.json` is accepted while its `tumwater\/<id>` branch or merge ref remains;/,
  );
  quotedClaim(
    segment,
    "the row's --force and --dry-run claims",
    /`--force` overrides the safety rails; `--dry-run` previews what would be removed and which rails would object, changing nothing;/,
  );
});

test("the row claims the Settings card's disabled-role list, Enable, and two-click Retire, and the drawer's two-click Disable", () => {
  const segment = actionSegment();
  quotedClaim(
    segment,
    "the row's Settings card claim",
    /the dashboard Settings card's Retire button retires one role's leftovers the same way — that card lists every disabled role and also gives each an Enable button, re-enabling it \(writing `roles\.<base>\.enabled`\)/,
  );
  quotedClaim(
    segment,
    "the row's drawer Disable claim",
    /the role drawer shows a two-click Disable on an enabled role, writing `roles\.<base>\.enabled` \(the director cannot be disabled\), and re-enabling one stays on the Settings card\)/,
  );
});

test("the row claims abort's comma list, --all marker rule, the Roles card's Abort all twin, and the ack", () => {
  const segment = actionSegment();
  quotedClaim(
    segment,
    "the row's abort flag surface and comma list",
    /`tumwater abort \[--role <id>\[,<id>\.\.\.\]\] \[--all\] \[--json\]` \(a comma list aborts each listed role's run;/,
  );
  quotedClaim(
    segment,
    "the row's --all marker rule",
    /`--all` aborts every enabled role's in-flight run and any merge it owns in one request — one abort marker per role, applied by the next poll, for stopping all work now —/,
  );
  quotedClaim(
    segment,
    "the row's Abort all twin claim",
    /and the dashboard Roles card's Abort all button is its browser twin, beside the per-role Stop control;/,
  );
  quotedClaim(
    segment,
    "the row's abort ack claim",
    /`--json` prints one acknowledgement naming the resolved roles \(or the whole enabled team with `--all`\) and status "requested"\)/,
  );
});

test("the row claims restart applies a pending self-redeploy, waives the cooldown, and still blocks on a held tree", () => {
  quotedClaim(
    actionSegment(),
    "the row's restart claim",
    /`tumwater restart \[--json\]` \(apply a pending self-redeploy now from the terminal, waiving the restart cooldown — the same marker a refresh button on the dashboard's update alert writes, so a yellow main or a failed compile still blocks; `--json` prints one acknowledgement object with status "requested"\)/,
  );
});

test("the row claims stop's finish-current-work contract, --in scheduling with the stops-in display, and --cancel", () => {
  const segment = actionSegment();
  quotedClaim(
    segment,
    "the row's stop contract",
    /`tumwater stop \[--in <duration> \| --cancel\] \[--json\]` \(finish current work, then stop, like Ctrl\+C;/,
  );
  quotedClaim(
    segment,
    "the row's --in scheduling and stops-in display",
    /`stop --in 2h` schedules that stop for later and shows `stops in …` like `start --for`, `stop --cancel` drops it;/,
  );
  quotedClaim(
    segment,
    "the row's dashboard stop-control claim",
    /the dashboard's "Stop the team later" control sets and cancels it too;/,
  );
});

test("the row enumerates the stop --json acknowledgement's five statuses", () => {
  const match = quotedClaim(
    actionSegment(),
    "the row's stop ack enumeration",
    /`--json` prints one acknowledgement naming what happened — "requested" or "not_running" for a bare stop, "scheduled" with its `inMs` for `--in`, or "cancelled"\/"no_scheduled_stop" for `--cancel`\)/,
  );
  // The status-word list, read from the row itself.
  const words = (match[0].match(/"(requested|not_running|scheduled|cancelled|no_scheduled_stop)"/g) ?? []).map(
    (w) => w.slice(1, -1),
  );
  assert.deepEqual(words, ["requested", "not_running", "scheduled", "cancelled", "no_scheduled_stop"]);
});

test("the row claims reset-counters zeroes the counters with scheduling untouched, its ack shape, and the dashboard twins", () => {
  const segment = actionSegment();
  quotedClaim(
    segment,
    "the row's reset-counters contract",
    /`tumwater reset-counters \[--role <id>\[,<id>\.\.\.\]\] \[--json\]` \(zero the per-role counters the dashboards show, starting a fresh observation window — scheduling is untouched;/,
  );
  quotedClaim(
    segment,
    "the row's reset-counters ack and twins",
    /`--json` prints one acknowledgement object with `command` "reset-counters", `roles` the resolved targets, and status "reset"; the dashboard's Roles card and role drawer reach the same reset\)/,
  );
});

// --- shared CLI rig ---

interface Json {
  command?: string;
  status?: string;
  [key: string]: unknown;
}

/** Run one CLI command on the fixture repo and parse its stdout as JSON. */
async function jsonCli(root: string, ...args: string[]): Promise<Json> {
  const r = await cli(root, ...args);
  assert.equal(r.code, 0, `${args.join(" ")} failed: ${r.stderr}`);
  return JSON.parse(r.stdout) as Json;
}

/** Mark a harness live for orchestratorAlive: its info file names a pid that is provably
 * alive (this test process). Only marker-writing commands may use it — a bare `stop`
 * against it would signal the test process itself. */
function markLive(root: string): void {
  writeOrchestratorMarker(root, []);
}

/** The abort marker file names standing in the fixture's .tumwater, sorted. */
function abortMarkerNames(root: string): string[] {
  return fs
    .readdirSync(path.join(root, ".tumwater"))
    .filter((name) => /^abort-.+\.json$/.test(name))
    .sort();
}

// --- CLI measurement: reclaim ---

/** A registered worktree with a committed .gitignore and one ignored build artifact —
 * the fixture the reclaim cases seed, and a config naming a 6h idle window. */
function seedReclaimFixture(): { root: string; wt: string } {
  const root = makeRepo();
  writeConfig(root, { worktreeIdleReclaimHours: 6 });
  const wt = worktreeAt(root, "feature");
  fs.writeFileSync(path.join(wt, ".gitignore"), "build/\n");
  sh(wt, "git", "add", "-A");
  sh(wt, "git", "commit", "-m", "ignore build output");
  fs.mkdirSync(path.join(wt, "build"));
  fs.writeFileSync(path.join(wt, "build", "out.bin"), "artifact\n");
  // Register it so reclaimCandidates does not exclude it as used-at-first-sight.
  writeJsonAtomic(worktreeUsePath(root), { feature: { lastUsedAt: 1 } });
  return { root, wt };
}

test("reclaim --dry-run --json lists the fixture's candidate with the row's fields and cleans nothing", async () => {
  const { root, wt } = seedReclaimFixture();
  const ack = await jsonCli(root, "reclaim", "--dry-run", "--json");
  assert.equal(ack.dryRun, true);
  assert.equal(ack.idleReclaimHours, 6, "the fixture config's own idle window");
  const candidates = ack.candidates as Array<Record<string, unknown>>;
  assert.equal(candidates.length, 1, "the fixture's one registered worktree");
  const c = candidates[0]!;
  assert.equal(c.name, "feature");
  // The CLI resolves the repo's real path (macOS /var is /private/var), so the expected
  // dir is realpathed the same way.
  assert.equal(c.dir, path.join(fs.realpathSync(worktreesDir(root)), "feature"));
  assert.ok(
    typeof c.idleHours === "number" && c.idleHours >= 6,
    `idleHours ${String(c.idleHours)} is not past the fixture's 6h window`,
  );
  assert.equal(c.paths, 1, "the one ignored build directory");
  assert.equal(c.resumePending, false);
  assert.equal(c.reclaimable, true, "idle past the fixture's 6h window");
  assert.ok(fs.existsSync(path.join(wt, "build", "out.bin")), "the dry run cleaned nothing");
  assert.deepEqual(readJson(worktreeUsePath(root)), { feature: { lastUsedAt: 1 } }, "the registry is untouched");
});

test("reclaim --dry-run's prose lists the candidate the same way and deletes nothing", async () => {
  const { root, wt } = seedReclaimFixture();
  const r = await cli(root, "reclaim", "--dry-run");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^feature: idle .*1 ignored path/m);
  assert.ok(fs.existsSync(path.join(wt, "build", "out.bin")), "the dry run cleaned nothing");
});

test("the real pass --json answers reclaimed with the row's figures when the fixture has an idle worktree", async () => {
  const { root, wt } = seedReclaimFixture();
  const ack = await jsonCli(root, "reclaim", "--json");
  assert.equal(ack.command, "reclaim");
  assert.equal(ack.status, "reclaimed");
  assert.deepEqual(ack.worktrees, ["feature"], "the fixture's registered worktree");
  for (const field of ["freedGB", "freeGB", "durationMs"])
    assert.equal(typeof ack[field], "number", `the reclaimed ack's ${field} is a figure`);
  assert.ok((ack.durationMs as number) >= 0);
  assert.ok(!fs.existsSync(path.join(wt, "build", "out.bin")), "the ignored artifact is gone");
  const prose = await cli(root, "reclaim");
  assert.match(prose.stdout, /nothing to reclaim/, "a second pass finds nothing left to clean");
});

test("the real pass --json answers nothing_to_reclaim when the fixture has no reclaimable worktree", async () => {
  const root = makeRepo();
  writeConfig(root, { worktreeIdleReclaimHours: 6 });
  const ack = await jsonCli(root, "reclaim", "--json");
  assert.deepEqual(ack, { command: "reclaim", status: "nothing_to_reclaim" });
  const prose = await cli(root, "reclaim");
  assert.match(prose.stdout, /nothing to reclaim/);
});

test("the real pass --json answers requested for a live team and writes the reclaim marker", async () => {
  const { root } = seedReclaimFixture();
  markLive(root);
  const ack = await jsonCli(root, "reclaim", "--json");
  assert.deepEqual(ack, { command: "reclaim", status: "requested" }, "a live team does the cleaning");
  const marker = readJson<Record<string, unknown>>(reclaimRequestPath(root));
  assert.equal(typeof marker["at"], "number", "the request rides the marker the orchestrator consumes");
  const prose = await cli(root, "reclaim");
  assert.match(prose.stdout, /reclaim requested — the running team reclaims idle worktrees within ~2s/);
});

// --- CLI measurement: retire ---

test("retire removes a disabled role's workspace, branch, merge ref, and paused-state marker", async () => {
  const { root, wt } = await initializedWorktree();
  disableRole(root, "improve");
  await cli(root, "pause", "--role", "improve"); // per-role state the removal must clear
  await setRef(root, mergeRefName("improve"), mainSha(root));
  const ack = await jsonCli(root, "retire", "--role", "improve", "--json");
  assert.equal(ack.role, "improve");
  assert.deepEqual(ack.removed, ["worktree", "branch", "mergeRef", "pausedMarker"], "the row's three artifacts and the marker");
  assert.deepEqual(ack.skipped, []);
  assert.ok(!fs.existsSync(wt), "the worktree directory is gone");
  assert.equal(await branchHead(root, branchName("improve")), null, "the branch is gone");
  assert.equal(mergeRefExists(root, "improve"), false, "the merge ref is gone");
  assert.ok(!fs.existsSync(pausedRolesPath(root)), "the paused-state marker is gone");
});

test("retire --dry-run previews the removal and the objecting rails and changes nothing", async () => {
  const { root, wt } = await initializedWorktree();
  const ack = await jsonCli(root, "retire", "--role", "improve", "--dry-run", "--json");
  assert.equal(ack.role, "improve");
  assert.equal(ack.dryRun, true);
  assert.deepEqual(ack.wouldRemove, ["worktree", "branch"], "the fixture's own artifacts");
  assert.deepEqual(ack.skipped, ["mergeRef", "pausedMarker"]);
  assert.deepEqual(
    ack.objections,
    ["role improve is still enabled in tumwater.json — disable it first"],
    "the enabled-role rail, verbatim",
  );
  assert.ok(fs.existsSync(wt), "the preview removed nothing");
  const prose = await cli(root, "retire", "--role", "improve", "--dry-run");
  assert.match(prose.stdout, /would remove the worktree/);
  assert.match(prose.stdout, /would remove the branch \(tumwater\/improve\)/);
  assert.match(prose.stdout, /would refuse: role improve is still enabled in tumwater\.json — disable it first/);
  assert.match(prose.stdout, /dry run — nothing removed/);
});

test("retire --force overrides the rails: an enabled role with unmerged commits is removed", async () => {
  const { root, wt } = await initializedWorktree();
  fs.writeFileSync(path.join(wt, "work.txt"), "unmerged\n");
  sh(wt, "git", "add", "-A");
  sh(wt, "git", "commit", "-m", "unmerged work");
  const dry = await cli(root, "retire", "--role", "improve", "--dry-run");
  assert.match(dry.stdout, /unmerged commit/, "the rail objects before the force");
  assert.ok(fs.existsSync(wt), "the dry run removed nothing");
  const ack = await jsonCli(root, "retire", "--role", "improve", "--force", "--json");
  assert.ok((ack.removed as string[]).includes("worktree"), "the force goes through");
  assert.ok((ack.removed as string[]).includes("branch"));
  assert.ok(!fs.existsSync(wt), "the worktree is gone");
  assert.equal(await branchHead(root, branchName("improve")), null, "the branch is gone");
});

test("an id no config names is accepted while its branch remains and refused otherwise", async () => {
  const root = await initializedRepo();
  const refused = await cli(root, "retire", "--role", "ghostrole");
  assert.equal(refused.code, 1);
  assert.equal(refused.stdout, "", "a refusal prints no JSON");
  assert.match(refused.stderr, /^tumwater: unknown role: ghostrole \(valid ids: /);
  // The same id once its tumwater/<id> branch exists is accepted, and the run removes it.
  sh(root, "git", "branch", branchName("ghostrole"));
  const dry = await jsonCli(root, "retire", "--role", "ghostrole", "--dry-run", "--json");
  assert.equal(dry.role, "ghostrole");
  assert.deepEqual(dry.wouldRemove, ["branch"], "the branch is the only leftover");
  assert.deepEqual(dry.objections, []);
  const ack = await jsonCli(root, "retire", "--role", "ghostrole", "--json");
  assert.deepEqual(ack.removed, ["branch"]);
  assert.equal(await branchHead(root, branchName("ghostrole")), null, "the branch is gone");
});

test("the dashboard's retire routes list every disabled role, Enable re-enables, and Retire removes", async () => {
  const { root } = await initializedWorktree();
  disableRole(root, "improve");
  // The card's data source: GET /api/retire lists every disabled role but the director.
  const { data } = await captureJson((res) => handleRetireList(res, root));
  const listed = (data as { roles: Array<{ role: string }> }).roles.map((r) => r.role).sort();
  const cfg = readJson<{ roles: Record<string, { enabled?: boolean }> }>(configPath(root));
  const disabled = Object.entries(cfg.roles)
    .filter(([, v]) => v?.enabled !== true)
    .map(([k]) => k)
    .sort();
  assert.deepEqual(listed, disabled, "every disabled role the fixture's config names");
  // The Enable button's route writes roles.<base>.enabled.
  const enabled = await captureJson((res) =>
    handleRoleEnable(fakeReq(JSON.stringify({ role: "improve" })), res, root),
  );
  assert.equal(enabled.captured.status, 200);
  const after = readJson<{ roles: Record<string, { enabled?: boolean }> }>(configPath(root));
  assert.equal(after.roles.improve?.enabled, true, "Enable wrote roles.improve.enabled");
  // The route wiring behind the card's buttons.
  const routes = fileUnder(ROOT, "src/gui/gui-routes.ts");
  assert.match(routes, /"GET \/api\/retire": \(_req, res\) => handleRetireList\(res, root\)/);
  assert.match(routes, /"POST \/api\/role-enable": \(req, res\) => handleRoleEnable\(req, res, root\)/);
  assert.match(routes, /"POST \/api\/retire": \(req, res\) => handleRetire\(req, res, root\)/);
  const commands = fileUnder(ROOT, "src/gui/gui-operator-commands.ts");
  assert.match(commands, /await retireRole\(root, role, \{\}\)/, "POST /api/retire calls the CLI's retireRole core");
});

// --- CLI measurement: abort ---

test("abort --role's comma list aborts each listed role and acknowledges the resolved roles", async () => {
  const root = await initializedRepo();
  markLive(root);
  const ack = await jsonCli(root, "abort", "--role", "clean,dedupe", "--json");
  assert.deepEqual(ack, { command: "abort", scope: "roles", roles: ["clean", "dedupe"], status: "requested" });
  assert.ok(fs.existsSync(abortRequestPath(root, "clean")), "one marker per listed role");
  assert.ok(fs.existsSync(abortRequestPath(root, "dedupe")));
  const prose = await cli(root, "abort", "--role", "clean,dedupe");
  assert.match(prose.stdout, /^abort requested for clean — the running team applies it within ~2s$/m);
  assert.match(prose.stdout, /^abort requested for dedupe — the running team applies it within ~2s$/m);
});

test("abort --all writes one abort marker per enabled role and acknowledges the whole team", async () => {
  const root = await initializedRepo();
  // The fixture's own enabled set decides the markers: only clean and dedupe stay enabled.
  const cfg = readJson<{ roles: Record<string, { enabled?: boolean }> }>(configPath(root));
  for (const id of Object.keys(cfg.roles)) cfg.roles[id]!.enabled = id === "clean" || id === "dedupe";
  writeConfig(root, cfg);
  markLive(root);
  const ack = await jsonCli(root, "abort", "--all", "--json");
  assert.deepEqual(ack, { command: "abort", scope: "all", status: "requested" });
  assert.deepEqual(abortMarkerNames(root), ["abort-clean.json", "abort-dedupe.json"], "one marker per enabled role");
  assert.ok(!fs.existsSync(abortRequestPath(root, "feature")), "a disabled role gets no marker");
  const prose = await cli(root, "abort", "--all");
  assert.match(prose.stdout, /abort requested for 2 roles — the running team applies each within ~2s/);
});

test("the abort refusals keep their wording, print no JSON, and write no marker", async () => {
  const root = await initializedRepo();
  markLive(root);
  const noTarget = await cli(root, "abort");
  assert.equal(noTarget.code, 1);
  assert.equal(noTarget.stdout, "");
  assert.equal(noTarget.stderr.trim(), "tumwater: abort requires --role <id>[,<id>...] or --all (e.g. `--role feature`)");
  const both = await cli(root, "abort", "--role", "clean", "--all");
  assert.equal(both.code, 1);
  assert.equal(both.stdout, "");
  assert.equal(both.stderr.trim(), "tumwater: abort takes either --role <id>[,<id>...] or --all, not both");
  const unknown = await cli(root, "abort", "--role", "nosuchrole");
  assert.equal(unknown.code, 1);
  assert.match(unknown.stderr, /^tumwater: unknown role: nosuchrole \(valid ids: /);
  assert.deepEqual(abortMarkerNames(root), [], "no refusal wrote a marker");
  // With no live team the request has nothing to reach.
  const offline = makeRepo();
  writeConfig(offline, { worktreeIdleReclaimHours: 6 });
  const dead = await cli(offline, "abort", "--role", "clean");
  assert.equal(dead.code, 1);
  assert.equal(dead.stdout, "");
  assert.equal(dead.stderr.trim(), "tumwater: tumwater is not running — start it with `tumwater start` first");
});

// --- CLI measurement: restart ---

test("restart applies a pending self-redeploy, waives the cooldown, and acknowledges requested", async () => {
  const root = makeRepo();
  writeConfig(root, { worktreeIdleReclaimHours: 6 });
  markLive(root);
  // The info file's build is stale: an update is waiting. The reader keeps a build only
  // with its sha/builtAt pair, so the fixture carries both.
  writeOrchestratorMarker(root, [], { build: { sha: "abc1234", builtAt: Date.now(), stale: true } });
  const ack = await jsonCli(root, "restart", "--json");
  assert.deepEqual(ack, { command: "restart", status: "requested" });
  const marker = readJson<Record<string, unknown>>(restartRequestPath(root));
  assert.equal(typeof marker["at"], "number", "the request rides the marker the orchestrator consumes");
  const prose = await cli(root, "restart");
  assert.match(prose.stdout, /restart requested — the running team applies it within ~2s/);
  assert.match(prose.stdout, /\(the restart cooldown is waived; a blocked restart still blocks\)/);
});

test("restart refuses with no update waiting, keeping its wording and writing no marker", async () => {
  const root = makeRepo();
  writeConfig(root, { worktreeIdleReclaimHours: 6 });
  markLive(root);
  writeOrchestratorMarker(root, [], { build: { sha: "abc1234", builtAt: Date.now(), stale: false } });
  const r = await cli(root, "restart");
  assert.equal(r.code, 1);
  assert.equal(r.stdout, "", "a refusal prints no JSON");
  assert.equal(r.stderr.trim(), "tumwater: no update is waiting — tumwater is current with main");
  assert.ok(!fs.existsSync(restartRequestPath(root)), "the refused restart wrote no marker");
});

// --- CLI measurement: stop ---

test("stop --in 2h schedules the stop, shows stops in 2h on status, and --cancel drops it", async () => {
  const root = await initializedRepo();
  markLive(root);
  const before = Date.now();
  const ack = await jsonCli(root, "stop", "--in", "2h", "--json");
  const after = Date.now();
  assert.deepEqual(ack, { command: "stop", status: "scheduled", inMs: TWO_H });
  const marker = readJson<{ at: number; until: number }>(scheduledStopPath(root));
  assert.ok(
    marker.until >= before + TWO_H - 2_000 && marker.until <= after + TWO_H + 2_000,
    `the marker's until ${marker.until} is not the call's +2h window`,
  );
  const prose = await cli(root, "stop", "--in", "2h");
  assert.match(prose.stdout, /stop scheduled in 2h — the team finishes current work, then stops/);
  assert.match(prose.stdout, /`tumwater stop --cancel` drops it/);
  // The scheduled stop shows like `start --for`'s window: the same stops-in badge.
  const status = await cli(root, "status");
  assert.match(status.stdout, /stops in 2h/);
  // --cancel drops the marker: the prose form first, then the ack forms on a fresh schedule.
  const proseCancel = await cli(root, "stop", "--cancel");
  assert.match(proseCancel.stdout, /scheduled stop cancelled/);
  assert.ok(!fs.existsSync(scheduledStopPath(root)), "the marker is gone");
  const empty = await jsonCli(root, "stop", "--cancel", "--json");
  assert.deepEqual(empty, { command: "stop", status: "no_scheduled_stop" });
  const proseEmpty = await cli(root, "stop", "--cancel");
  assert.match(proseEmpty.stdout, /no stop scheduled/);
  // The ack's cancelled status on a standing marker, then the empty state again.
  await jsonCli(root, "stop", "--in", "2h", "--json");
  const cancelled = await jsonCli(root, "stop", "--cancel", "--json");
  assert.deepEqual(cancelled, { command: "stop", status: "cancelled" });
  assert.ok(!fs.existsSync(scheduledStopPath(root)), "the marker is gone again");
});

test("a bare stop signals the live team and acknowledges requested, the Ctrl+C path", async () => {
  const root = makeRepo();
  writeConfig(root, { worktreeIdleReclaimHours: 6 });
  // A real sleeper plays the orchestrator: alive for the liveness check, signalled by the stop.
  const live = spawnLiveChild();
  const deadline = Date.now() + 5_000;
  while (live.child.pid === undefined) {
    if (Date.now() > deadline) throw new Error("the stand-in orchestrator never became visible");
    await sleep(10);
  }
  const exit = new Promise<{ code: number | null; signal: string | null }>((resolve) =>
    live.child.once("exit", (code, signal) => resolve({ code, signal })),
  );
  writeOrchestratorMarker(root, [], { pid: live.child.pid });
  try {
    const ack = await jsonCli(root, "stop", "--json");
    assert.deepEqual(ack, { command: "stop", status: "requested" });
    const ended = await exit;
    assert.equal(ended.signal, "SIGTERM", "the recorded pid received SIGTERM, the same path as Ctrl+C");
  } finally {
    await stopChild(live);
  }
  const prose = await cli(root, "stop");
  assert.match(prose.stderr, /tumwater is not running/, "the team is down: a second stop fails closed");
});

test("a bare stop whose pid dies before the signal acknowledges not_running", async (t) => {
  const root = tmpdir();
  // The race window the row's not_running status covers: alive at the liveness check,
  // gone at the signal (ESRCH). The behavior tests pin the prose; this pins the ack.
  t.mock.method(process, "kill", ((_pid: number, signal?: NodeJS.Signals | number) => {
    if (signal === 0) return true;
    throw errnoError("ESRCH", "no such process");
  }) as typeof process.kill);
  writeOrchestratorMarker(root, []); // the test process's own pid, alive to the probe
  const { stdout } = await expectOkAsync(() => cmdStop(root, ["--json"]));
  assert.deepEqual(JSON.parse(stdout), { command: "stop", status: "not_running" });
});

test("stop --cancel and --in cannot be combined", async () => {
  const root = makeRepo();
  writeConfig(root, { worktreeIdleReclaimHours: 6 });
  const r = await cli(root, "stop", "--cancel", "--in", "5m");
  assert.equal(r.code, 1);
  assert.equal(r.stdout, "");
  assert.equal(r.stderr.trim(), "tumwater: stop --cancel and --in cannot be combined");
});

// --- CLI measurement: reset-counters ---

test("reset-counters --role zeroes the counters with scheduling untouched and acknowledges reset", async () => {
  const root = await initializedRepo();
  const scheduledAt = Date.now() + 600_000;
  saveRunnerState(root, {
    ...freshRunnerState("clean"),
    runs: 7,
    commits: 2,
    generatedTokens: 30_000,
    totalCostUsd: 1.5,
    backoffSeconds: 600,
    nextRunAt: scheduledAt,
    lastMainHead: "abc",
  });
  const ack = await jsonCli(root, "reset-counters", "--role", "clean", "--json");
  assert.deepEqual(ack, { command: "reset-counters", roles: ["clean"], status: "reset" });
  const after = loadRunnerState(root, "clean");
  assert.equal(after.runs, 0);
  assert.equal(after.commits, 0);
  assert.equal(after.generatedTokens, 0);
  assert.equal(after.totalCostUsd, 0);
  // Scheduling and session continuity are deliberately untouched.
  assert.equal(after.nextRunAt, scheduledAt);
  assert.equal(after.backoffSeconds, 600);
  assert.equal(after.lastMainHead, "abc");
  const marker = readJson<Record<string, unknown>>(resetRequestPath(root));
  assert.deepEqual(marker["roles"], ["clean"]);
  const prose = await cli(root, "reset-counters", "--role", "clean");
  assert.match(prose.stdout, /counters reset for clean/);
});

test("bare reset-counters zeroes the instance rows too and names every resolved target", async () => {
  const root = await initializedRepo();
  saveRunnerState(root, { ...freshRunnerState("feature-2"), runs: 3, totalCostUsd: 1.5 });
  const ack = await jsonCli(root, "reset-counters", "--json");
  assert.equal(ack.command, "reset-counters");
  assert.equal(ack.status, "reset");
  const cfg = readJson<{ roles: Record<string, unknown> }>(configPath(root));
  const roles = ack.roles as string[];
  for (const id of Object.keys(cfg.roles))
    assert.ok(roles.includes(id), `the bare form resolves ${id} (a configured role)`);
  assert.ok(roles.includes("feature-2"), "the instance rows the dashboards show are targets too");
  assert.deepEqual(readJson<Record<string, unknown>>(resetRequestPath(root))["roles"], roles, "the marker names the same targets");
  assert.equal(loadRunnerState(root, "feature-2").runs, 0, "the instance runner's counters are zeroed");
});

// --- the dashboard twins: the same cores, the same controls ---

interface RowActionScope {
  rowAction(action: string, role: string, forSeconds?: number): Promise<void>;
  rolesAbortAllButton(): string;
}

/** The Roles card's row-action region, run in-process as test/docs-cli-control-holds
 * runs it. The fake setTimeout keeps the confirm slots' 5s auto-disarm from holding the
 * event loop, and the posts array records every POST the region makes. */
function actionsRig(): { scope: RowActionScope; posts: Array<{ path: string; body: Record<string, unknown> }> } {
  const posts: Array<{ path: string; body: Record<string, unknown> }> = [];
  const scope = clientScope<RowActionScope>(["row-actions"], ["rowAction", "rolesAbortAllButton"], {
    rerender: () => {},
    setTarget: () => {},
    focusComposer: () => {},
    closeDrawer: () => {},
    humanSeconds: (s: number) => `${s}s`,
    icon: iconStub,
    postAction: (p: string, body: Record<string, unknown>) => {
      posts.push({ path: p, body });
      return Promise.resolve({ ok: true, message: "done" });
    },
    setTimeout: () => 0,
    clearTimeout: () => {},
  });
  return { scope, posts };
}

test("the Roles card's Abort all button is the --all twin, beside the per-role Stop control", async () => {
  const { scope, posts } = actionsRig();
  const button = scope.rolesAbortAllButton();
  assert.match(button, /id='abortall'/);
  assert.match(button, /data-action='abort-all'/);
  assert.match(button, /<span>Abort all<\/span>/);
  // One click arms it; a second within the window posts the whole-team abort.
  await scope.rowAction("abort-all", "all");
  assert.deepEqual(posts, [], "the first click only arms");
  await scope.rowAction("abort-all", "all");
  assert.deepEqual(posts, [{ path: "/api/abort-all", body: {} }]);
  // The per-role Stop control is the row's abort, two-click like the card's.
  await scope.rowAction("abort", "clean");
  assert.equal(posts.length, 1, "the per-role first click arms, it does not post");
  await scope.rowAction("abort", "clean");
  assert.deepEqual(posts[1], { path: "/api/abort", body: { role: "clean" } });
  // The controls live in the Roles card, beside each other.
  const roles = fileUnder(ROOT, "src/ui/gui/gui-client-roles.ts");
  assert.match(roles, /head\.insertAdjacentHTML\("beforeend", rolesAbortAllButton\(\)\)/);
  assert.match(roles, /b\("abort", "stop", "Stop " \+ roleLabel\(l\.role\) \+ "'s run", "danger"\)/);
});

test("the row actions' disable and reset-counters reach the CLI's routes", async () => {
  const { scope, posts } = actionsRig();
  // The drawer's two-click Disable: one click arms, the second posts the role-disable.
  await scope.rowAction("disable", "clean");
  assert.deepEqual(posts, [], "the first click only arms");
  await scope.rowAction("disable", "clean");
  assert.deepEqual(posts, [{ path: "/api/role-disable", body: { role: "clean" } }]);
  // The one-click reset posts the same core the CLI's reset-counters writes.
  await scope.rowAction("reset-counters", "dedupe");
  assert.deepEqual(posts[1], { path: "/api/reset-counters", body: { role: "dedupe" } });
  const roles = fileUnder(ROOT, "src/ui/gui/gui-client-roles.ts");
  assert.match(roles, /\$\("resetall"\)\.addEventListener\("click", \(\) =>/, "the Roles card's reset button");
  assert.match(roles, /postAction\("\/api\/reset-counters"/);
  const drawer = fileUnder(ROOT, "src/ui/gui/gui-client-drawer.ts");
  assert.match(drawer, /btn\("reset-counters", "refresh", "Reset counters"\)/, "the drawer reaches the same reset");
});

test("the role drawer's two-click Disable skips the director and the drawer carries no Enable button", () => {
  const drawer = fileUnder(ROOT, "src/ui/gui/gui-client-drawer.ts");
  assert.match(
    drawer,
    /if \(l\.role !== "director"\) actions \+= disableConfirming\(l\.role\) \? btn\("disable", "x", "Click again to disable", "btn-danger confirming"\) : btn\("disable", "x", "Disable", "btn-danger"\)/,
    "the director cannot be disabled",
  );
  assert.ok(!drawer.includes("data-action='enable'"), "re-enabling stays on the Settings card");
  const config = fileUnder(ROOT, "src/gui/gui-config-commands.ts");
  assert.match(config, /const key = `roles\.\$\{base\}\.enabled`;/, "the drawer's Disable writes the same key");
  assert.match(config, /await setRoleEnabled\(req, res, root, false\)/, "POST /api/role-disable disables");
});

interface StopScope {
  stopControlHtml(d: object | null): string;
  STOP_CHOICES: number[][];
}

/** The sidebar's "Stop the team later" control, run in-process: the click handler the
 * region registers is captured so a test can play the menu open, a delay choice, and
 * the cancel badge. */
function stopRig(): {
  scope: StopScope;
  posts: Array<{ path: string; body: Record<string, unknown> }>
  click: (target: { closest(sel: string): unknown }) => void
  lastStatus: { running?: boolean; scheduledStopAt?: number }
} {
  const posts: Array<{ path: string; body: Record<string, unknown> }> = [];
  let handler: ((t: { closest(sel: string): unknown }, ev: { preventDefault(): void }) => void) | null = null;
  const lastStatus: { running?: boolean; scheduledStopAt?: number } = { running: true };
  const scope = clientScope<StopScope>(["stop-control"], ["stopControlHtml", "STOP_CHOICES"], {
    icon: iconStub,
    paintPanel: () => true,
    openPopover: () => ({ querySelector: () => ({ focus: () => {} }) }),
    closeMenus: () => {},
    onClick: (h: (t: { closest(sel: string): unknown }, ev: { preventDefault(): void }) => void) => {
      handler = h;
    },
    postAction: (p: string, body: Record<string, unknown>) => {
      posts.push({ path: p, body });
      return Promise.resolve({ ok: true, message: "done" });
    },
    lastStatus,
  });
  assert.ok(handler !== null, "the control registers its click handler");
  const click = (target: { closest(sel: string): unknown }): void => {
    handler!(target, { preventDefault: () => {} });
  };
  return { scope, posts, click, lastStatus };
}

test("the dashboard's Stop the team later control sets and cancels the scheduled stop", () => {
  const { scope, posts, click, lastStatus } = stopRig();
  assert.match(scope.stopControlHtml({ running: true }), /Stop the team later/);
  assert.match(scope.stopControlHtml({ running: true, scheduledStopAt: Date.now() + TWO_H }), /Cancel scheduled stop/);
  // The badge opens the delay menu while no stop stands.
  click({ closest: (sel) => (sel === "#stopbadge" ? {} : null) });
  assert.deepEqual(posts, [], "opening the menu posts nothing");
  // A delay choice posts the schedule through /api/stop-schedule.
  click({ closest: (sel) => (sel === "[data-stopin]" ? { dataset: { stopin: "7200" } } : null) });
  assert.deepEqual(posts, [{ path: "/api/stop-schedule", body: { inSeconds: 7200 } }]);
  // With a stop scheduled the same badge cancels it.
  lastStatus.scheduledStopAt = Date.now() + TWO_H;
  click({ closest: (sel) => (sel === "#stopbadge" ? {} : null) });
  assert.deepEqual(posts[1], { path: "/api/stop-schedule", body: { cancel: true } });
  // The handler reaches the same cores the CLI's stop --in/--cancel call.
  const operator = fileUnder(ROOT, "src/gui/gui-operator-commands.ts");
  assert.match(operator, /sendRequestResult\(res, requestScheduledStop\(root, inMs\)\)/);
  assert.match(operator, /message: cancelScheduledStopMessage\(root\)/);
  const routes = fileUnder(ROOT, "src/gui/gui-routes.ts");
  assert.match(routes, /"POST \/api\/stop-schedule": \(req, res\) => handleStopSchedule\(req, res, root\)/);
});

interface SettingsScope {
  renderRetirable(d: unknown, armed: (role: string) => boolean): string;
  enableRole(role: string): Promise<void>;
  confirmRetire(role: string): Promise<void>;
}

/** The Settings card's Disabled-roles card, run in-process as test/gui-client-settings
 * runs it: the card's render, Enable, and two-click Retire over its POST recorder. */
function settingsRig(): {
  scope: SettingsScope
  posts: Array<{ path: string; body: Record<string, unknown> }>
  arm: { role: string | null }
} {
  const posts: Array<{ path: string; body: Record<string, unknown> }> = [];
  const arm: { role: string | null } = { role: null };
  const els: Record<string, { innerHTML: string; dataset: Record<string, string> }> = {};
  for (const id of ["settings-view", "retirecard", "settingscard", "doctorbody", "briefcard"])
    els[id] = { innerHTML: "", dataset: {} };
  const scope = clientScope<SettingsScope>(
    ["panel-build", "err-message", "settings-view", "settings-cards", "format"],
    ["renderRetirable", "enableRole", "confirmRetire"],
    {
      confirmSlot: () => ({
        armed: (r: string) => arm.role === r,
        arm: (r: string) => {
          arm.role = r;
        },
        disarm: () => {
          arm.role = null;
        },
      }),
      $: (id: string) => els[id],
      getJson: async () => ({ roles: [] }),
      errorPanel: (title: string) => title,
      postJson: async (path: string, body: Record<string, unknown>) => {
        posts.push({ path, body });
        return { ok: true, message: "done" };
      },
      showFlash: () => {},
    },
  );
  return { scope, posts, arm };
}

test("the Settings card lists every disabled role with Enable and a two-click Retire", async () => {
  const { root } = await initializedWorktree();
  disableRole(root, "improve");
  const { data } = await captureJson((res) => handleRetireList(res, root));
  const { scope, posts } = settingsRig();
  const html = scope.renderRetirable(data, () => false);
  // Every listed role gets an Enable button; the leftover role gets the two-click Retire.
  const improve = (data as { roles: Array<{ role: string; wouldRemove: string[] }> }).roles.find(
    (r) => r.role === "improve",
  )!;
  assert.ok(improve.wouldRemove.length > 0, "the fixture role keeps leftovers");
  assert.match(html, /data-action='enable' data-role='improve'>Enable<\/button>/);
  assert.match(html, /data-action='retire' data-role='improve'>Retire<\/button>/);
  assert.match(scope.renderRetirable(data, (r) => r === "improve"), />Confirm retire<\/button>/, "the armed second click");
  // The card's Enable and Retire buttons post the routes the CLI's cores serve.
  await scope.enableRole("improve");
  assert.deepEqual(posts[0], { path: "/api/role-enable", body: { role: "improve" } });
  await scope.confirmRetire("improve");
  assert.equal(posts.length, 1, "the first click only arms");
  await scope.confirmRetire("improve");
  assert.deepEqual(posts[1], { path: "/api/retire", body: { role: "improve" } });
});

test("the dashboard's reclaim, restart, abort-all, reset, and retire routes reach the CLI's cores", () => {
  const routes = fileUnder(ROOT, "src/gui/gui-routes.ts");
  assert.match(routes, /"POST \/api\/reclaim": \(req, res\) => handleReclaim\(req, res, root\)/);
  assert.match(routes, /"POST \/api\/restart": \(req, res\) => handleRestart\(req, res, root\)/);
  assert.match(routes, /"POST \/api\/abort-all": \(req, res\) => handleAbortAll\(req, res, root\)/);
  assert.match(routes, /"POST \/api\/reset-counters": \(req, res\) => handleResetCounters\(req, res, root\)/);
  const commands = fileUnder(ROOT, "src/gui/gui-operator-commands.ts");
  assert.match(commands, /message: await runManualReclaim\(root\)/, "POST /api/reclaim runs the CLI's manual pass");
  assert.match(commands, /sendRequestResult\(res, requestRestart\(root\)\)/);
  assert.match(commands, /sendRequestResult\(res, requestAbortAll\(root\)\)/);
  assert.match(commands, /requestResetCounters\(root,/);
  const act = fileUnder(ROOT, "src/ui/gui/gui-client-run-act.ts");
  assert.match(act, /act === "reclaim"/);
  assert.match(act, /postAction\("\/api\/reclaim"/);
  assert.match(act, /act === "restart"/);
  assert.match(act, /postAction\("\/api\/restart"/);
});

test("the dashboard's disk-row reclaim button and update-alert restart button serve both from one place", () => {
  const team = fileUnder(ROOT, "src/ui/gui/gui-client-team.ts");
  assert.match(team, /return actionButton\(glyph, "reclaim", "Reclaim idle build outputs now"\)/);
  assert.match(team, /return actionButton\(glyph, "restart", "Restart onto the update now"\)/);
  // The disk row's reclaim button and the update alert's refresh icon are the restart button.
  assert.match(team, /held \|\| low \? reclaimButton\(icon\("info"\)\) : icon\("info"\)/);
  assert.match(team, /const iconHtml = restartable \? restartButton\(glyph\) : "<span class='alert-icon'>" \+ glyph \+ "<\/span>"/);
});

test("the orchestrator's poll consumes the abort, restart, reset, and reclaim markers each poll", () => {
  const poll = fileUnder(ROOT, "src/orchestrator/orchestrator-poll.ts");
  assert.match(poll, /consumeAbortRequests\(root, runners, abortableMerges\(ctx\.merges\)\)/);
  assert.match(poll, /consumeRestartRequest\(root, ctx\.redeploy\)/);
  assert.match(poll, /consumeResetRequest\(root, runners\)/);
  assert.match(poll, /consumeReclaimRequest\(root, ctx\.reclaim\)/);
  // The abort consumer kills any merge the marker's role owns: the --all
  // "any merge it owns" clause.
  const requests = fileUnder(ROOT, "src/operator/operator-requests.ts");
  assert.match(requests, /if \(!merge\.roles\.includes\(role\)\) continue;/);
  assert.match(requests, /merge\.userAborted = true;/);
  assert.match(requests, /consumeMarkerRequest\(restartRequestPath\(root\), \(\) => redeployer\?\.forceRestart\(\)\)/);
  // The forced restart waives ONLY the cooldown: a held tree's episode still runs its gates.
  const redeployer = fileUnder(ROOT, "src/redeploy/redeployer.ts");
  assert.match(redeployer, /if \(this\.consumeForcedRestart\(\)\) this\.lastAutoRestartAt = null;/);
  assert.match(
    redeployer,
    /It clears\s+\* ONLY the cooldown — a red main verdict, a failed compile, a swap error, or a boot refusal\s+\* still blocks/,
  );
});

test("the scheduled stop shows like start --for's window: one badge fed by both instants", () => {
  const data = fileUnder(ROOT, "src/status/status-data.ts");
  assert.match(data, /const stopAt = running \? scheduledStopAt\(root\) : undefined;/);
  assert.match(data, /runStopsAt: running \? earliestStop\(info\?\.stopsAt, stopAt\) : undefined,/);
  const render = fileUnder(ROOT, "src/ui/status-render.ts");
  assert.match(render, /runWindowBadge\(snap\.runStopsAt, now\)/);
  const badges = fileUnder(ROOT, "src/ui/badges.ts");
  assert.match(badges, /return stopsAt > now \? ` · stops in \$\{humanUntil\(stopsAt, now\)\}` : " · stopping";/);
});
