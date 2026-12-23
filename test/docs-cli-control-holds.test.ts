// Pins docs/cli.md's "Control the roles" table row's pause/resume/wake segment — the
// team-or-one-role scope, the --role comma list and the instance pause key, the --for
// auto-resume and its 90d cap, the --reason carry, every pause/resume/wake --json
// acknowledgement shape, the wake scheduling/cancellation numbering, the disabled-role
// call-outs, the status display of the pause reason and the pending wake, and the
// dashboard's wake twins — to the code that emits them, so a changed status word, ack
// field, refusal sentence, cap or wake-numbering rule breaks a named case instead of
// silently stale-ing the doc. Part 1/2 of the row's pin; the sibling takes the row's
// reclaim/retire/abort/restart/stop/reset-counters segment with
// test/docs-cli-control-actions.test.ts. Emitters measured: cmdPause/cmdResume/cmdWake
// with pauseFlags, pauseRoleGroup/pauseTeamGroup and wakeRequest/wakeList/wakeCancel in
// src/cli/cli-operator-commands.ts, behind runMarkerCommand and the MarkerCommand type
// in src/cli/cli-marker-commands.ts (the flag gates, the 90d cap and the rival-flag
// refusals); the 90d cap in src/operator/pause-cap.ts; requestWakeOutcome,
// cancelWakesOutcome, cancelWakeAtOutcome, listWakes, renderWakeList, rolePauseMessage,
// roleResumeMessage, disabledWakeNote, timedPauseBits and markerApplyNote in
// src/operator/operator-intent.ts; the marker store in src/team/team-state.ts
// (pauseTeam/resumeTeam/pauseRole/resumeRole, normalizePauseReason) with the marker
// paths in src/paths.ts; the pause reason's suffix in src/text/phrases.ts
// (pauseReasonSuffix) consumed by src/ui/badges.ts (pauseBadge) and the wake display by
// wakeBadge/roleWakeMarker in src/ui/badges.ts over src/ui/status-render.ts's rows, fed
// by src/status/status-data.ts and src/ui/status-payload.ts; the dashboard twins'
// handleWake/handleWakeCancel in src/gui/gui-team-commands.ts at the POST /api/wake and
// POST /api/wake-cancel routes in src/gui/gui-routes.ts, the row-action and wake-later
// regions in src/ui/gui/gui-client-roles.ts, and the drawer's wake controls in
// src/ui/gui/gui-client-drawer.ts. The behavior side is pinned without the doc by
// test/cli-operator-commands.test.ts, test/cli-operators-team.test.ts,
// test/run-marker.test.ts, test/pause-gates.test.ts, test/operator-intent.test.ts,
// test/gui-client-drawer.test.ts and test/gui-client-roles.test.ts (none cites
// docs/cli.md); this file pins the doc side of the same contract and the doc-to-emitter
// link, deriving every expected value from the row text or the fixture's own state —
// never from the emitter's output and never by importing the emitter's constants.
// Tests only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cliDocRowSegment, quotedClaim } from "./helpers/doc-claims.js";
import { cli } from "./helpers/cli-harness.js";
import { initializedRepo } from "./fixtures/repo-fixtures.js";
import { readJson } from "./helpers/json-read.js";
import { clientScope, iconStub } from "./helpers/gui-client-scope.js";
import { disableRole } from "./helpers/disable-role.js";
import { freshRunnerState, saveRunnerState } from "../src/runner/runner-state.js";
import { loadRunnerState } from "../src/runner/runner-state-load.js";
import { fileUnder, repoRoot } from "./helpers/repo-root.js";
import { configPath, pausedPath, pausedRolesPath, scheduledWakeDir, wakeRequestPath } from "../src/paths.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));
const TWO_H = 2 * 3_600_000;
const FORTY_FIVE_M = 45 * 60_000;

// --- the row and its pause/resume/wake segment ---

/** The clause that ends the row's pause/resume/wake segment: everything before it is the
 * hold-and-wake claims this file pins; the reclaim segment after it belongs to part 2/2. */
const RECLAIM_CLAUSE = "`tumwater reclaim [--dry-run] [--json]`";

/** The row's pause/resume/wake segment, whitespace-collapsed. A moved or renamed reclaim
 * clause fails by name so the slice cannot silently widen into the sibling's segment. */
function holdSegment(): string {
  return cliDocRowSegment("Control the roles", null, RECLAIM_CLAUSE, "pause/resume/wake");
}

// --- doc-side claims: the row says what the emitters must do ---

test("the row names pause/resume's team-or-one-role scope, its --role comma list, and the instance id a repeated-failure pause names", () => {
  const segment = holdSegment();
  quotedClaim(segment, "the row's team-or-one-role scope", /team or one role;/);
  quotedClaim(segment, "the row's --role comma list",
    /`--role clean,dedupe` pauses or resumes each listed role, the same as one command per role;/);
  quotedClaim(segment, "the row's instance pause key",
    /`--role feature-1` \/ `bugfix-1` is instance 1 of a role that runs several instances, the id a repeated-failure pause names;/);
});

test("the row claims --for 2h auto-resumes, capped at 90d", () => {
  quotedClaim(holdSegment(), "the row's --for auto-resume and cap", /`--for 2h` auto-resumes, capped at 90d;/);
});

test("the row claims the team pause's --reason shows on status and the dashboard", () => {
  quotedClaim(holdSegment(), "the row's --reason claim",
    /add `--reason <text>` on a team pause to state why — it shows on `status` and the dashboard;/);
});

test("the row enumerates the pause/resume --json acknowledgement's scope, status words, untilMs, reason, stillPaused and per-role entries", () => {
  const segment = holdSegment();
  const match = quotedClaim(segment, "the row's pause/resume ack enumeration",
    /printing one acknowledgement object with the resolved scope \("team" or "roles"\), status \("paused"\/"already_paused"\/"resumed"\/"not_paused"\), the `untilMs` pause deadline and normalized `reason` where the command carries them, the `stillPaused` list after a team resume, or one `\{role, status\}` entry per named role\)/);
  // The status-word list and the field tokens the ack must carry, read from the row itself.
  const words = (match[0].match(/"(paused|already_paused|resumed|not_paused)"/g) ?? []).map((w) => w.slice(1, -1));
  assert.deepEqual(words, ["paused", "already_paused", "resumed", "not_paused"]);
  const scopes = (match[0].match(/"(team|roles)"/g) ?? []).map((w) => w.slice(1, -1));
  assert.deepEqual(scopes, ["team", "roles"]);
  for (const field of ["`untilMs`", "`reason`", "`stillPaused`", "`{role, status}`"])
    assert.ok(match[0].includes(field), `the row's ack enumeration no longer names ${field}`);
});

test("the row claims wake wakes sleeping roles and its --role comma list", () => {
  quotedClaim(holdSegment(), "the row's wake-sleeping-roles claim",
    /`tumwater wake` \(wake sleeping roles; `wake --role clean,dedupe` wakes each listed role, the same as one command per role;/);
});

test("the row claims --in 45m's marker is written immediately, consumed no earlier than the deadline, and each scheduled wake stands on its own", () => {
  quotedClaim(holdSegment(), "the row's --in scheduling claim",
    /`wake --in 45m` schedules the wake for 45 minutes from now — the marker is written immediately but consumed no earlier than the deadline, like `pause --for`'s auto-resume, and each scheduled wake stands on its own, so later wakes do not cancel it,/);
});

test("the row claims --cancel [<n>] drops the Nth whole wake as --list numbers it under that --role scope, --expect-id pins the drop to the wake id the list showed, and bare --cancel keeps dropping every pending wake or the named roles' share", () => {
  const segment = holdSegment();
  quotedClaim(segment, "the row's --cancel positional rule",
    /`--cancel <n>` drops just the Nth whole scheduled wake exactly as `wake --list` numbers it under that `--role` scope, so an operator holding several wakes can drop one — `--expect-id <wakeId>` pins the drop to the wake id the list showed, a position now holding another wake refusing with the shared list-changed sentence and writing nothing/);
  quotedClaim(segment, "the row's bare --cancel rule",
    /bare `--cancel` keeps dropping every pending wake, or the named roles' share\)/);
  quotedClaim(segment, "the row's --cancel flag surface",
    /`tumwater wake --cancel \[<n>\] \[--role <id>\[,<id>\.\.\.\]\]` drops the pending scheduled wakes \(or that role's share of them\)/);
});

test("the row claims wake --list [--role] [--json] prints {position, wakeId, roles, atMs} per wake", () => {
  const segment = holdSegment();
  quotedClaim(segment, "the row's wake --list flag surface",
    /`tumwater wake --list \[--role <id>\[,<id>\.\.\.\]\] \[--json\]` lists them/);
  quotedClaim(segment, "the row's wake --list json shape",
    /`--json` prints `\{position, wakeId, roles, atMs\}` per wake, `position` being the number `wake --list` prints and `wake --cancel <n>` takes under that `--role` scope, and `wakeId` the wake's marker-file stem its `--expect-id` guard compares;/);
});

test("the row enumerates the wake --json acknowledgement of the immediate, --in and --cancel forms, and every refusal keeps its wording and prints no JSON", () => {
  const segment = holdSegment();
  quotedClaim(segment, "the row's wake ack forms",
    /`--json` on the immediate, `--in`, or `--cancel` forms prints the one acknowledgement object instead of the prose line — `\{command:"wake", status:"requested" \| "scheduled", roles, live, disabled\}`, the scheduled form adding `inMs` and `atMs` \(the marker's `notBeforeMs`\), or `status:"cancelled" \| "no_scheduled_wake"` with `count` for a bare `--cancel`, or `status:"cancelled" \| "not_found"` with `position`, `pending`, and `wakeRoles`\/`atMs` on a hit for `--cancel <n>` — every refusal keeps its wording and prints no JSON\),/);
});

test("the row claims the dashboard's wake twins, the pending-wake display, and the disabled-role call-outs", () => {
  quotedClaim(holdSegment(), "the row's dashboard wake twins claim",
    /and the dashboard's Wake later menu and role drawer cancel pending wakes the same way; the dashboard's role drawer schedules one role's wake the same way \("Wake later…"\); `tumwater status` and the dashboard's role rows show the pending wake until it fires;/);
  quotedClaim(holdSegment(), "the row's disabled-role call-out claim",
    /a disabled role named by `wake` \(including a bare `wake`\) has its sleep ended and is called out as disabled in the confirmation; `pause`\/`resume --role` on a disabled role likewise say it starts no runs until enabled\)/);
});

// --- CLI measurement: the pause/resume family ---

interface Json { command?: string; scope?: string; status?: string; [key: string]: unknown }

/** Run one CLI command on the fixture repo and parse its stdout as JSON. */
async function jsonCli(root: string, ...args: string[]): Promise<Json> {
  const r = await cli(root, ...args);
  assert.equal(r.code, 0, `${args.join(" ")} failed: ${r.stderr}`);
  return JSON.parse(r.stdout) as Json;
}

/** The same for the one form whose stdout is an array: `wake --list --json`. */
async function jsonListCli(
  root: string,
  ...args: string[]
): Promise<Array<{ position: number; wakeId: string; roles: string[]; atMs: number }>> {
  const r = await cli(root, ...args);
  assert.equal(r.code, 0, `${args.join(" ")} failed: ${r.stderr}`);
  return JSON.parse(r.stdout) as Array<{ position: number; wakeId: string; roles: string[]; atMs: number }>;
}

/** The scheduled-wake marker files the fixture holds, each parsed. */
function wakeMarkers(root: string): Array<{ at: number; roles: string[]; notBeforeMs: number }> {
  return fs
    .readdirSync(scheduledWakeDir(root))
    .map((name) => JSON.parse(fs.readFileSync(path.join(scheduledWakeDir(root), name), "utf8")));
}

test("pause/resume --role clean,dedupe hold and release each listed role, and never touch the team marker", async () => {
  const root = await initializedRepo();
  const paused = await cli(root, "pause", "--role", "clean,dedupe");
  assert.match(paused.stdout, /role clean paused/);
  assert.match(paused.stdout, /role dedupe paused/);
  assert.ok(fs.existsSync(pausedRolesPath(root)), "the per-role marker stands");
  assert.ok(!fs.existsSync(pausedPath(root)), "a per-role pause never writes the team marker");
  assert.deepEqual(new Set((readJson<{ roles: string[] }>(pausedRolesPath(root))).roles), new Set(["clean", "dedupe"]));
  const resumed = await cli(root, "resume", "--role", "clean,dedupe");
  assert.match(resumed.stdout, /role clean resumed/);
  assert.match(resumed.stdout, /role dedupe resumed/);
  assert.ok(!fs.existsSync(pausedRolesPath(root)), "the last removal deletes the marker");
});

test("the team pause/resume --json acknowledgement carries the scope, the status words, and stillPaused", async () => {
  const root = await initializedRepo();
  const first = await jsonCli(root, "pause", "--json");
  assert.deepEqual(first, { command: "pause", scope: "team", status: "paused", untilMs: null, reason: null });
  const second = await jsonCli(root, "pause", "--json");
  assert.equal(second.status, "already_paused", "the repeat reports the standing marker");
  assert.equal(second.scope, "team");
  await cli(root, "pause", "--role", "clean"); // an individual pause the team resume leaves standing
  const resumed = await jsonCli(root, "resume", "--json");
  assert.deepEqual(resumed, { command: "resume", scope: "team", status: "resumed", stillPaused: ["clean"] });
  const idle = await jsonCli(root, "resume", "--json");
  assert.deepEqual(idle, { command: "resume", scope: "team", status: "not_paused", stillPaused: ["clean"] });
  const roles = await jsonCli(root, "resume", "--role", "clean", "--json");
  assert.deepEqual(roles, { command: "resume", scope: "roles", roles: [{ role: "clean", status: "resumed" }] });
});

test("the instance id feature-1 resolves as a role pause key", async () => {
  const root = await initializedRepo();
  const ack = await jsonCli(root, "pause", "--role", "feature-1", "--json");
  assert.deepEqual(ack.roles, [{ role: "feature-1", status: "paused" }]);
  assert.deepEqual(readJson<{ roles: string[] }>(pausedRolesPath(root)).roles, ["feature-1"]);
  const resumed = await jsonCli(root, "resume", "--role", "feature-1", "--json");
  assert.deepEqual(resumed.roles, [{ role: "feature-1", status: "resumed" }]);
});

test("--for 2h auto-resumes: the ack's untilMs and the marker's deadline are the same future instant", async () => {
  const root = await initializedRepo();
  const before = Date.now();
  const ack = await jsonCli(root, "pause", "--for", "2h", "--json");
  const after = Date.now();
  assert.equal(ack.status, "paused");
  assert.ok(
    typeof ack.untilMs === "number" && ack.untilMs >= before + TWO_H - 2_000 && ack.untilMs <= after + TWO_H + 2_000,
    `the ack's untilMs ${ack.untilMs} is not ${before}+2h..${after}+2h`,
  );
  assert.equal(readJson<{ until?: number }>(pausedPath(root)).until, ack.untilMs, "the marker carries the same deadline");
  await cli(root, "resume");
  const prose = await cli(root, "pause", "--for", "2h");
  assert.match(prose.stdout, /team paused for 2h/);
  assert.match(prose.stdout, /resumes automatically/);
});

test("the 90d cap refuses a longer duration with its wording and prints no JSON", async () => {
  const root = await initializedRepo();
  const over = await cli(root, "pause", "--for", "100d");
  assert.equal(over.code, 1);
  assert.equal(over.stdout, "", "a refusal prints no JSON");
  assert.equal(
    over.stderr.trim(),
    "tumwater: pause --for is capped at 90d (got 100d) — for a longer or standing pause run bare `tumwater pause` (lift it with `tumwater resume`)",
  );
  assert.ok(!fs.existsSync(pausedPath(root)), "the refused pause wrote no marker");
  const inOver = await cli(root, "wake", "--in", "100d");
  assert.equal(inOver.code, 1);
  assert.equal(inOver.stderr.trim(), "tumwater: wake --in is capped at 90d (got 100d)");
  // The cap is inclusive: 90d itself passes and pauses.
  const at = await jsonCli(root, "pause", "--for", "90d", "--json");
  assert.equal(at.status, "paused");
});

test("the team pause's --reason normalizes to one line, rides the marker, and shows on status", async () => {
  const root = await initializedRepo();
  const ack = await jsonCli(root, "pause", "--reason", "  storage\n outage  ", "--json");
  assert.equal(ack.status, "paused");
  assert.equal(ack.reason, "storage outage", "the ack carries the normalized reason");
  assert.equal(readJson<{ reason?: string }>(pausedPath(root)).reason, "storage outage", "the marker carries it too");
  const status = await cli(root, "status");
  assert.match(status.stdout, /paused — "storage outage"/, "status shows the reason");
});

test("a role pause carries no reason: the refusal names the fix and writes nothing", async () => {
  const root = await initializedRepo();
  const r = await cli(root, "pause", "--role", "clean", "--reason", "x");
  assert.equal(r.code, 1);
  assert.equal(r.stdout, "", "a refusal prints no JSON");
  assert.equal(
    r.stderr.trim(),
    "tumwater: pause --reason states why the whole team is paused — a per-role pause carries no reason (drop --role, or run bare `tumwater pause --reason <text>`)",
  );
  assert.ok(!fs.existsSync(pausedRolesPath(root)), "the refused pause wrote no marker");
});

test("an unknown role fails with the emitter's wording and writes no marker", async () => {
  const root = await initializedRepo();
  const r = await cli(root, "pause", "--role", "nosuchrole");
  assert.equal(r.code, 1);
  assert.equal(r.stdout, "", "a refusal prints no JSON");
  assert.match(r.stderr, /^tumwater: unknown role: nosuchrole \(valid ids: /);
  const list = await cli(root, "pause", "--role", "clean,nosuchrole");
  assert.equal(list.code, 1, "one bad piece fails the whole list");
  assert.match(list.stderr, /^tumwater: unknown role: nosuchrole/);
  assert.ok(!fs.existsSync(pausedRolesPath(root)), "no marker on failure");
});

test("a malformed --for value fails with its wording and writes no marker", async () => {
  const root = await initializedRepo();
  const r = await cli(root, "pause", "--for", "xyz");
  assert.equal(r.code, 1);
  assert.equal(r.stdout, "", "a refusal prints no JSON");
  assert.equal(
    r.stderr.trim(),
    'tumwater: pause --for needs a duration like 45s, 90m, 1h30m, or 2d (got "xyz") — the unit must be one of d, h, m, or s',
  );
  assert.ok(!fs.existsSync(pausedPath(root)), "the refused pause wrote no marker");
});

// --- CLI measurement: the wake family ---

test("wake wakes the sleeping role it names: prose, marker, cleared backoff, counters untouched", async () => {
  const root = await initializedRepo();
  const before = Date.now();
  saveRunnerState(root, { ...freshRunnerState("clean"), runs: 7, backoffSeconds: 600, nextRunAt: before + 600_000 });
  const r = await cli(root, "wake", "--role", "clean");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /wake requested for clean/);
  const after = loadRunnerState(root, "clean");
  assert.equal(after.backoffSeconds, 0, "the sleep ended");
  assert.ok(after.nextRunAt >= before && after.nextRunAt <= Date.now(), "nextRunAt pulled to now");
  assert.equal(after.runs, 7, "counters untouched");
  assert.deepEqual(readJson<{ roles: string[] }>(wakeRequestPath(root)).roles, ["clean"]);
});

test("bare wake requests every configured role and names the disabled ones", async () => {
  const root = await initializedRepo();
  disableRole(root, "clean");
  const ack = await jsonCli(root, "wake", "--json");
  assert.equal(ack.command, "wake");
  assert.equal(ack.status, "requested");
  assert.equal(ack.live, false, "no team runs: the request rides the marker");
  const config = readJson<{ roles: Record<string, unknown> }>(configPath(root));
  assert.deepEqual([...ack.roles as string[]].sort(), Object.keys(config.roles).sort(), "every configured role");
  assert.ok((ack.disabled as string[]).includes("clean"), "the disabled role is named");
  const prose = await cli(root, "wake", "--role", "clean");
  assert.match(
    prose.stdout,
    /clean is disabled, so the wake only ends its sleep — it won't run until you enable it with tumwater config set roles\.clean\.enabled true/,
  );
});

test("wake --in 45m writes the marker immediately with the ack's atMs as its notBeforeMs", async () => {
  const root = await initializedRepo();
  const before = Date.now();
  const ack = await jsonCli(root, "wake", "--in", "45m", "--role", "clean", "--json");
  const after = Date.now();
  assert.equal(ack.command, "wake");
  assert.equal(ack.status, "scheduled");
  assert.deepEqual(ack.roles, ["clean"]);
  assert.equal(ack.inMs, FORTY_FIVE_M, "the call's own duration");
  assert.ok(
    typeof ack.atMs === "number" && ack.atMs >= before + FORTY_FIVE_M - 2_000 && ack.atMs <= after + FORTY_FIVE_M + 2_000,
    `the ack's atMs ${ack.atMs} is not the submit + 45m window`,
  );
  assert.equal(ack.live, false);
  assert.deepEqual(ack.disabled, []);
  // The marker is written now, and nothing is consumed before its deadline.
  const markers = wakeMarkers(root);
  assert.equal(markers.length, 1, "one file per scheduled wake");
  assert.equal(markers[0]!.notBeforeMs, ack.atMs, "the marker's notBeforeMs is the ack's atMs");
  assert.deepEqual(markers[0]!.roles, ["clean"]);
  assert.ok(markers[0]!.notBeforeMs > Date.now(), "the deadline stands in the future");
});

test("each scheduled wake stands on its own: a later wake does not cancel an earlier one", async () => {
  const root = await initializedRepo();
  await jsonCli(root, "wake", "--in", "45m", "--role", "clean", "--json");
  await jsonCli(root, "wake", "--in", "1h", "--role", "dedupe", "--json");
  assert.equal(wakeMarkers(root).length, 2, "the later wake added a file, it did not replace one");
  const rows = await jsonListCli(root, "wake", "--list", "--json");
  assert.deepEqual(rows.map((r) => r.position), [1, 2], "numbered earliest first");
  assert.ok(rows[0]!.atMs < rows[1]!.atMs, "the 45m wake precedes the 1h wake");
  assert.deepEqual(rows[0]!.roles, ["clean"]);
  assert.deepEqual(rows[1]!.roles, ["dedupe"]);
  const prose = await cli(root, "wake", "--list");
  assert.match(prose.stdout, /^1\. in 45m — clean$/m);
  assert.match(prose.stdout, /^2\. in 1h — dedupe$/m);
});

test("wake --list --role scopes the numbering --cancel <n> takes", async () => {
  const root = await initializedRepo();
  await jsonCli(root, "wake", "--in", "45m", "--role", "clean", "--json");
  const dedupe = await jsonCli(root, "wake", "--in", "1h", "--role", "dedupe", "--json");
  const scoped = await jsonListCli(root, "wake", "--list", "--role", "dedupe", "--json");
  // The row's wakeId is the marker file's stem — read from the fixture's own files, matched by
  // the deadline the --in acknowledgement reported.
  const stems = fs
    .readdirSync(scheduledWakeDir(root))
    .filter((n) => n.endsWith(".json"))
    .map((n) => ({
      stem: n.slice(0, -".json".length),
      ...readJson<{ at: number; roles: string[]; notBeforeMs: number }>(path.join(scheduledWakeDir(root), n)),
    }));
  const wakeId = stems.find((f) => f.notBeforeMs === dedupe.atMs)!.stem;
  assert.deepEqual(scoped, [{ position: 1, wakeId, roles: ["dedupe"], atMs: dedupe.atMs }], "the scoped list numbers from 1");
  const cancelled = await jsonCli(root, "wake", "--cancel", "1", "--role", "dedupe", "--json");
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.position, 1);
  assert.deepEqual(cancelled.wakeRoles, ["dedupe"]);
  assert.equal(cancelled.atMs, dedupe.atMs);
  assert.equal(cancelled.pending, 0, "the scoped list is empty after the removal");
  // The remaining wake is the clean one, renumbered to 1 under the unscoped list.
  const remaining = await jsonListCli(root, "wake", "--list", "--json");
  assert.deepEqual(remaining.map((r) => ({ position: r.position, roles: r.roles })), [{ position: 1, roles: ["clean"] }]);
});

test("bare --cancel drops every pending wake or the named roles' share, and the repeat reports the empty state", async () => {
  const root = await initializedRepo();
  await jsonCli(root, "wake", "--in", "45m", "--role", "clean", "--json");
  await jsonCli(root, "wake", "--in", "1h", "--role", "dedupe", "--json");
  const scoped = await jsonCli(root, "wake", "--cancel", "--role", "clean", "--json");
  assert.deepEqual(scoped, { command: "wake", status: "cancelled", count: 1, roles: ["clean"] }, "the named roles' share only");
  const rest = await jsonListCli(root, "wake", "--list", "--json");
  assert.deepEqual(rest.map((r) => r.roles), [["dedupe"]], "the other role's wake stands");
  const all = await jsonCli(root, "wake", "--cancel", "--json");
  assert.deepEqual(all, { command: "wake", status: "cancelled", count: 1 }, "no roles key when unscoped");
  const empty = await jsonCli(root, "wake", "--cancel", "--json");
  assert.deepEqual(empty, { command: "wake", status: "no_scheduled_wake", count: 0 });
  const prose = await cli(root, "wake", "--list");
  assert.equal(prose.stdout.trim(), "no scheduled wake pending");
});

test("--cancel <n> past the list answers not_found with position and pending, and no wakeRoles/atMs", async () => {
  const root = await initializedRepo();
  await jsonCli(root, "wake", "--in", "45m", "--role", "clean", "--json");
  const miss = await jsonCli(root, "wake", "--cancel", "9", "--json");
  assert.deepEqual(miss, { command: "wake", status: "not_found", position: 9, pending: 1 });
  assert.ok(!("wakeRoles" in miss), "a miss carries no wakeRoles");
  assert.ok(!("atMs" in miss), "a miss carries no atMs");
  assert.equal((await jsonListCli(root, "wake", "--list", "--json")).length, 1, "the wake still stands");
});

test("the wake refusals keep their wording and print no JSON", async () => {
  const root = await initializedRepo();
  const rival = await cli(root, "wake", "--cancel", "--in", "5m");
  assert.equal(rival.code, 1);
  assert.equal(rival.stdout, "");
  assert.equal(rival.stderr.trim(), "tumwater: wake --cancel and --in cannot be combined");
  const listRival = await cli(root, "wake", "--list", "--in", "5m");
  assert.equal(listRival.code, 1);
  assert.equal(listRival.stdout, "");
  assert.equal(listRival.stderr.trim(), "tumwater: wake --list cannot be combined with --in or --cancel");
  const bad = await cli(root, "wake", "--cancel", "abc");
  assert.equal(bad.code, 1);
  assert.equal(bad.stdout, "");
  assert.equal(bad.stderr.trim(), 'tumwater: --cancel needs a positive integer (got "abc")');
  assert.equal(fs.existsSync(scheduledWakeDir(root)), false, "no refusal wrote a marker");
});

test("a disabled role named by pause or resume is called out as starting no runs until enabled", async () => {
  const root = await initializedRepo();
  disableRole(root, "clean");
  const paused = await cli(root, "pause", "--role", "clean");
  assert.match(
    paused.stdout,
    /role clean paused — it starts no new runs .*; clean is disabled, so it starts no runs either way — the pause holds once you enable it/,
  );
  const resumed = await cli(root, "resume", "--role", "clean");
  assert.match(
    resumed.stdout,
    /role clean resumed — it is disabled, so it still starts no runs — enable it with tumwater config set roles\.clean\.enabled true/,
  );
});

// --- CLI measurement: the status display of the reason and the pending wake ---

test("status shows the pending wake until it fires: the header's badge and the named role's row", async () => {
  const root = await initializedRepo();
  await jsonCli(root, "wake", "--in", "45m", "--role", "clean", "--json");
  const status = await cli(root, "status");
  assert.match(status.stdout, /wake scheduled in 45m \(clean\)/, "the header's wake badge");
  const row = status.stdout.split("\n").find((line) => line.startsWith("clean "));
  assert.ok(row !== undefined, "status carries the clean role's row");
  assert.match(row!, /wake in 45m/, "the role row shows the pending wake");
});

// --- the dashboard twins: the same cores, the same controls, the same display ---

interface RolesScope { phaseDetail(l: object, info: object, d: object): string }

/** The roles table's second-line renderer, run in-process as test/gui-client-roles.test.ts
 * runs it: the payload's scheduledWakes drive the "your wake in …" phrase. */
function rolesPhaseDetail(): RolesScope["phaseDetail"] {
  const scope = clientScope<RolesScope>(
    ["format", "labels", "view-model", "roles-table"], ["phaseDetail"], {
      icon: iconStub,
      pill: (info: { tone: string; label: string }) => `<pill ${info.tone}:${info.label}>`,
      mergeSummary: () => "",
      abortConfirming: () => false,
      rolePauseMenuOpen: () => false,
      ROLE_PAUSE_CHOICES: [[1800, "30m"], [3600, "1h"], [7200, "2h"], [28800, "8h"], [0, "standing"]],
    },
  );
  return scope.phaseDetail;
}

interface RowActionScope {
  rowAction(action: string, role: string, forSeconds?: number): Promise<void>;
  roleWakeMenuOpen(role: string): boolean;
  ROLE_WAKE_CHOICES: number[][];
}

test("the roles row's wake menu and wake-in chooser schedule through /api/wake, and wake-cancel through /api/wake-cancel", async () => {
  const posts: Array<{ path: string; body: Record<string, unknown> }> = [];
  const scope = clientScope<RowActionScope>(["row-actions"], ["rowAction", "roleWakeMenuOpen", "ROLE_WAKE_CHOICES"], {
    rerender: () => {},
    setTarget: () => {},
    focusComposer: () => {},
    humanSeconds: (s: number) => `${s}s`,
    postAction: (p: string, body: Record<string, unknown>) => {
      posts.push({ path: p, body });
      return Promise.resolve({ ok: true, message: "done" });
    },
  });
  assert.ok(scope.ROLE_WAKE_CHOICES.every((c) => c[0]! > 0), "a wake has no standing choice");
  // The menu opens first: no POST, and the chooser reports open for that role.
  await scope.rowAction("wake-in", "clean");
  assert.deepEqual(posts, [], "opening the chooser posts nothing");
  assert.equal(scope.roleWakeMenuOpen("clean"), true);
  // The chooser's button posts the role and the chosen delay through /api/wake.
  await scope.rowAction("wake-in", "clean", 2700);
  assert.deepEqual(posts, [{ path: "/api/wake", body: { role: "clean", inSeconds: 2700 } }]);
  assert.equal(scope.roleWakeMenuOpen("clean"), false, "the chooser closed after the POST");
  // The cancel button posts through /api/wake-cancel.
  await scope.rowAction("wake-cancel", "clean");
  assert.deepEqual(posts[1], { path: "/api/wake-cancel", body: { role: "clean" } });
});

test("the dashboard's role rows show the pending wake until it fires", () => {
  const phaseDetail = rolesPhaseDetail();
  const info = { key: "sleeping", label: "Sleeping", tone: "gray", live: false, detail: "" };
  const l = (role: string) => ({ role, phase: "sleeping", nextRunAt: Date.now() + 120_000, backoffSeconds: 0 });
  const future = { running: true, scheduledWakes: [{ roles: ["clean"], atMs: Date.now() + FORTY_FIVE_M }] };
  assert.match(phaseDetail(l("clean"), info, future), /your wake in 45m$/);
  assert.doesNotMatch(phaseDetail(l("plan"), info, future), /your wake/, "only the named role's row");
  const fired = { running: true, scheduledWakes: [{ roles: ["clean"], atMs: Date.now() - 1_000 }] };
  assert.doesNotMatch(phaseDetail(l("clean"), info, fired), /your wake/, "a fired wake shows no more");
});

test("the dashboard's wake routes reach the same cores the CLI calls", () => {
  const routes = fileUnder(ROOT, "src/gui/gui-routes.ts");
  assert.match(routes, /"POST \/api\/wake": \(req, res\) => handleWake\(req, res, root\)/);
  assert.match(routes, /"POST \/api\/wake-cancel": \(req, res\) => handleWakeCancel\(req, res, root\)/);
  const commands = fileUnder(ROOT, "src/gui/gui-team-commands.ts");
  assert.match(commands, /message: requestWake\(root,/ , "POST /api/wake calls the CLI's requestWake core");
  assert.match(commands, /message: cancelWakes\(root,/ , "POST /api/wake-cancel calls the CLI wake --cancel's core");
  const cliSide = fileUnder(ROOT, "src/cli/cli-operator-commands.ts");
  assert.match(cliSide, /requestWakeOutcome\(root, targetRoles\(root, args\), inMs\)/, "the CLI's wake reaches requestWakeOutcome");
  assert.match(cliSide, /cancelWakesOutcome\(root, namedRoleList\(root, args\) \?\? undefined\)/, "the CLI's bare cancel reaches cancelWakesOutcome");
  assert.match(cliSide, /cancelWakeAtOutcome\(root, position, namedRoleList\(root, args\) \?\? undefined, now, flagValue\(args, "--expect-id"\) \?\? undefined\)/, "the CLI's positional cancel reaches cancelWakeAtOutcome with the guard flag");
});

test("the drawer's wake buttons carry the row-action names, and status's payload carries the reason and the wakes", () => {
  const drawer = fileUnder(ROOT, "src/ui/gui/gui-client-drawer.ts");
  assert.match(drawer, /btn\("wake-in", "clock", "Wake later…"\)/, "the drawer schedules one role's wake the same way");
  assert.match(drawer, /btn\("wake-cancel", "x", "Cancel scheduled wake"\)/, "the drawer cancels pending wakes");
  assert.match(drawer, /ROLE_WAKE_CHOICES\.map/, "the drawer's open chooser lists the row's wake durations");
  const payload = fileUnder(ROOT, "src/ui/status-payload.ts");
  assert.match(payload, /pauseReason: snap\.pauseReason/, "the dashboard reads the standing pause's reason");
  assert.match(payload, /scheduledWake: snap\.scheduledWake/);
  assert.match(payload, /scheduledWakes: snap\.scheduledWakes/);
  const operator = fileUnder(ROOT, "src/ui/gui/gui-client-operator.ts");
  assert.match(operator, /d\.pauseReason \?/, "the dashboard's pause badge shows the reason");
  const render = fileUnder(ROOT, "src/ui/status-render.ts");
  assert.match(render, /pauseBadge\(snap\.pausedUntil, now, snap\.pauseReason\)/);
  assert.match(render, /roleWakeMarker\(snap\.scheduledWakes, s\.role, s\.instanceOf, now\)/);
  assert.match(render, /wakeBadge\(snap\.scheduledWake, now\)/);
});
