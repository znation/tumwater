// Pins docs/cli.md's "Audit" table row's `tumwater doctor` invocation-form and check-list
// claims to the code that emits them, so a changed check name, verdict wording, threshold or
// --json field breaks a named case instead of silently stale-ing the doc. Part 1/6 of the Audit
// row pin — the siblings take the row's repair flags, the report's usage form, outcome tallies,
// model tallies and totals, and scoped/windowed forms in their own files.
// Measured 2026-12-13 against: cmdDoctor, parseDoctorChecks, grepNarrow, grepDoctorChecks,
// runDoctorListChecks, runDoctorFollow and runDoctorOnce in src/cli/cli-doctor-command.ts,
// DOCTOR_CHECK_NAMES in src/doctor/doctor-check-names.ts, the named-check registry in
// src/doctor/doctor.ts, checkPause/checkQuietHours/checkBudget/checkMaintenanceQuota/
// checkErrorStreaks in src/doctor/doctor-holds.ts, checkNotify in src/doctor/doctor-notify.ts,
// checkDiskSpace/diskReclaimPhrase/checkBuildCheck/checkDurationPhrase in
// src/doctor/doctor-project-checks.ts, checkCiParity/checkQaCoverage in
// src/doctor/doctor-activity-checks.ts, checkWorktreePool/checkProviderContention/
// checkCheckContention/checkLeftoverRoleBranches in src/doctor/doctor-contention-checks.ts,
// checkRootInstall in src/doctor/doctor-install.ts, mergeWaitPhrase/checkStalePrompts/
// checkStaleQueuedMerges/checkUncommittedBacklog in src/doctor/doctor-backlog.ts,
// checkRefusedEntries in src/doctor/doctor-backlog-bugs.ts, checkValidationGaps in
// src/doctor/doctor-backlog-plans.ts, renderDoctor/renderDoctorProblems/problemsOnly in
// src/doctor/doctor-render.ts, the Health card's Search-box filter (renderDoctorReport) in
// src/ui/gui/gui-client-settings-cards.ts, the Settings card's key list in
// src/config/config-editable-keys.ts, and the ledger writers recordParity in
// src/observer/ci-parity.ts and recordFlow in src/observer/qa-coverage.ts.
// Agreements: test/docs-cli-audit-row.test.ts pins the row's no-check parenthetical (the
// `check` row's ok + blue info state) — this file leaves that parenthetical to it and measures
// the declared-check claim's timing clause instead. The doctor* and cli-doctor* behavior tests
// pin the checks' behavior without reading the doc; this file pins the doc's claims about them,
// each measured through cmdDoctor's in-process seams on the fixtures
// test/fixtures/doctor-fixtures.ts and test/fixtures/log-fixtures.ts seed. Tests only; no
// behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { cmdDoctor } from "../src/cli/cli-doctor-command.js";
import { runInCliIo, type CliIo } from "../src/terminal.js";
import { DOCTOR_CHECK_NAMES } from "../src/doctor/doctor-check-names.js";
import { readyRepo } from "./fixtures/doctor-fixtures.js";
import { makeRepo, tmpdir, writeConfig, seedCommit, sh, headSha } from "./fixtures/repo-fixtures.js";
import { writeEvents } from "./fixtures/log-fixtures.js";
import { logEvent, warnEvent, TUMWATER_SOURCE } from "../src/events/events.js";
import { notifyExitWarning } from "../src/events/event-notify.js";
import { recordParity } from "../src/observer/ci-parity.js";
import { recordFlow } from "../src/observer/qa-coverage.js";
import { pauseTeam, pauseRole } from "../src/team/team-state.js";
import { freshRunnerState, saveRunnerState } from "../src/runner/runner-state.js";
import { todayStamp } from "../src/budget/budget.js";
import { ERROR_STREAK_BREAKER, ERROR_STREAK_WARN } from "../src/run/run-apply.js";
import { enqueueRolePrompt } from "../src/inbox/inbox.js";
import { EDITABLE_CONFIG_KEYS } from "../src/config/config-editable-keys.js";
import { cliDocRowText, quotedClaim } from "./helpers/doc-claims.js";
import { clientScope } from "./helpers/gui-client-scope.js";
import { captureStdout } from "./helpers/exit-capture.js";
import { followSeams } from "./fixtures/follow-fixtures.js";
import { sleep } from "./helpers/wait.js";

const DAY = 86_400_000;

/** The "Audit" table row with its whitespace collapsed — every claim below reads it. */
function auditRow(): string {
  return cliDocRowText("Audit");
}

/** Drive cmdDoctor inside a runInCliIo capture: the stdout text, the exit code (fail() throws
 * CliExit in scope; the one-shot's process.exitCode on a fail row is restored), and the stderr
 * line a refusal printed. */
async function doctorRun(
  root: string,
  args: string[],
): Promise<{ out: string; code: number; err: string }> {
  const savedExitCode = process.exitCode;
  let out = "";
  let err = "";
  let code = 0;
  const io: CliIo = { cwd: root, out: (text) => void (out += text), err: (text) => void (err += text) };
  try {
    await runInCliIo(io, () => cmdDoctor(root, args));
  } catch (e) {
    code = (e as { code?: number }).code ?? 1;
  } finally {
    process.exitCode = savedExitCode;
  }
  return { out, code, err };
}

/** The one check row a named-check run printed: the report's `level name detail` line, parsed
 * against the check's own report name (the level column pads to 5 and the name column to the
 * report's widest name, so both separators are runs of spaces the detail's own text cannot
 * confuse). A named run prints exactly one row (plus header and verdict), so this is the run's
 * whole measurement. */
function checkRow(out: string, name: string): { level: string; name: string; detail: string } {
  const lines = out
    .trimEnd()
    .split("\n")
    .filter((l) => /^(ok|warn|fail)\s/.test(l));
  assert.equal(lines.length, 1, `expected exactly one check row in:\n${out}`);
  const m = new RegExp(`^(ok|warn|fail)\\s+${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+(.*)$`).exec(lines[0]!.trimEnd());
  assert.ok(m, `the check row is not "${name}": ${lines[0]}`);
  return { level: m[1]!, name, detail: m[2]! };
}

/** A quiet-hours window covering the hour `now` falls in (two hours wide, so any minute of the
 * hour is inside it, wrapping midnight like the parser's own overnight windows). */
function windowNow(now: Date): string {
  const h = now.getHours();
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${pad((h + 23) % 24)}:00-${pad((h + 1) % 24)}:00`;
}

/** The whole days a `YYYY-MM-DD` stamp is old — the same formula the entry-age suffix uses. */
function stampAge(stamp: string): number {
  return Math.max(0, Math.floor((Date.now() - Date.parse(stamp)) / DAY));
}

/** A local `YYYY-MM-DD` stamp n days before `now` — the backlog heading stamps the doc-side
 * claims count from. */
function daysAgoStamp(n: number, now: number = Date.now()): string {
  const d = new Date(now - n * DAY);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// --- the doc side: the row's claims, named ---

test("the Audit row names the doctor invocation form, the listing and grep flags, and the --json form", () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the doctor invocation form",
    /`tumwater doctor \[<check>\.\.\.\] \[--list-checks \[--json\]\] \[--grep <text>\] \[-f\/--follow\]`/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: named checks run alone as the report prints them, any case",
    /runs only the named checks as `tumwater doctor <check>\.\.\.` \(names as the report prints them, any case\)/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: --list-checks prints every name in report order without running a check",
    /`--list-checks` prints every check name in report order without running a check, for choosing a `tumwater doctor <check>\.\.\.` target/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: --grep keeps name-substring matches case-insensitively",
    /`--grep <text>` keeps only the checks whose name contains the text, case-insensitively/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: --grep composes with check names, --problems, --json, -f/--follow, the repair flags and --list-checks",
    /composing with check names \(the intersection\), `--problems`, `--json`, `-f\/--follow` and the repair flags, and with `--list-checks`/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the --list-checks miss sentence and its exit 0",
    /where a miss prints `no doctor check names match "<text>"` and exits 0/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the Health card's Search box applies the same match",
    /the same match the dashboard Health card's Search box applies to the fetched rows/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: --json prints the report as JSON, for scripts",
    /`--json` prints the report as JSON, for scripts/,
  );
});

test("the Audit row names every check the report prints, its verdicts and thresholds", () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the hold-and-spend check list",
    /naming a standing team or per-role pause or quiet-hours window holding now, today's spend against the daily cap, the maintenance allowance's rolling-24 h use, roles failing run after run \(and whether they are paused\), a notify command that failed to page within the last 24 h, free disk space against the hold floor and what reclaim passes freed over the last 24 h, the declared check and how long its passing merge checks took over the last 24 h/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the ci parity row's four states",
    /the `ci parity` row, read from the CI-parity ledger: `current` when the last green run covered this tip and lock, `stale` when main has moved on since \(still ok — the ci role runs on its own clock\), a `warn` when the last run failed, and a `warn` when a stale record has stayed stale past three days/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the qa coverage row's fresh, absent and stale states",
    /the `qa coverage` row, read from the flow-coverage ledger: `ok` naming the newest exercised flow and its age while it is fresh, and the friendly "no qa flow coverage recorded yet" row for an absent ledger — no record yet is not a stall — and a `warn` once its newest exercise is over three days old/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the merge-wait median and longest over the last 24 h",
    /how long merges waited from enqueue to merged on main over the last 24 h \(median and longest\)/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the root install drift and its failed re-sync",
    /the root checkout's `node_modules` drifting from `package-lock\.json`'s direct pins \(naming the last failed post-merge re-sync\)/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the workspace- and provider-slot waits and their Settings-card keys",
    /waits for a workspace that call for a larger `worktreeSlots`, provider slots that runs waited for, calling for a larger `maxConcurrent` \(both applied from the dashboard Settings card, which edits those same keys\)/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the check contention row's sum, behind-kinds and 10-minute warn",
    /check-permit waits that call for a larger `maxConcurrentChecks` \(the `check contention` row sums the last 24 h of `check_wait` events, names what the waits sat behind \(merge, gate or batch checks, or the main baseline\), and warns at 10 minutes; also editable from the Settings card\)/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the leftover-branch row's retire answers",
    /disabled roles that still keep a `tumwater\/<id>` branch \(removed with `tumwater retire --role <id>` one at a time, or all at once with `--retire-leftovers`\)/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the Refused-blocked entries row, its release command and its two flags",
    /planned plans and open bugs blocked by a Refused note \(released with `tumwater plan\|bug --release <n>`\), flagging one whose prerequisites are no longer planned, and counting the planned parts that wait on a blocked part/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the prompt-queued-a-day, bug-unfixed-3-days, every-bug-held, Validation-gap and uncommitted-backlog rows",
    /a prompt queued for a role that has not dequeued it within a day, open bugs unfixed 3 days or more after their filing stamp, an open bug list in which every bug is held \(the bugfix role then skips every run\), the newest Fixed records' `Validation gap` tag \(warning when a record's line is missing or names a tag outside the closed vocabulary\), and backlog files or the brief with uncommitted edits in your checkout/,
  );
});

// --- the invocation surface ---

test("the Audit row's named-check claim: a named check runs alone, as the report prints it, in any case", async () => {
  const root = readyRepo();
  // The report's own name, upper-cased: the run prints the report's spelling, not the token's.
  const upper = await doctorRun(root, ["PAUSE"]);
  assert.equal(upper.code, 0, upper.err);
  assert.deepEqual(checkRow(upper.out, "pause"), { level: "ok", name: "pause", detail: "not paused" });
  // A multi-word name is one token, the way the report prints it, in mixed case.
  const mixed = await doctorRun(root, ["Quiet Hours"]);
  assert.equal(mixed.code, 0, mixed.err);
  assert.equal(checkRow(mixed.out, "quiet hours").name, "quiet hours");
  // An unknown token still fails with the hint the row's "choosing a target" clause serves.
  const unknown = await doctorRun(root, ["pausee"]);
  assert.equal(unknown.code, 1);
  assert.match(unknown.err, /unknown check "pausee"/);
});

test("the Audit row's --list-checks claim: every check name in report order, without running a check", async () => {
  // A directory that is not a repo: every check would fail there if one ran, so the names-only
  // output is the measurement that the listing runs no check.
  const dir = tmpdir("doctor-list-checks-");
  const listed = await doctorRun(dir, ["--list-checks"]);
  assert.equal(listed.code, 0, listed.err);
  assert.deepEqual(listed.out.trimEnd().split("\n"), [...DOCTOR_CHECK_NAMES]);
  assert.doesNotMatch(listed.out, /tumwater doctor — /, "the listing printed a report header");
  assert.doesNotMatch(listed.out, /ready to run/, "the listing printed a verdict");
  // The --json twin: the same names as one `checks` array.
  const json = await doctorRun(dir, ["--list-checks", "--json"]);
  assert.equal(json.code, 0, json.err);
  assert.deepEqual(JSON.parse(json.out), { checks: [...DOCTOR_CHECK_NAMES] });
});

test("the Audit row's --grep claim: name-substring matches, case-insensitively", async () => {
  const dir = tmpdir("doctor-grep-");
  const expected = [...DOCTOR_CHECK_NAMES].filter((n) => n.toLowerCase().includes("codex"));
  const listed = await doctorRun(dir, ["--list-checks", "--grep", "CODEX"]);
  assert.equal(listed.code, 0, listed.err);
  assert.deepEqual(listed.out.trimEnd().split("\n"), expected, "the upper-case pattern kept the wrong names");
  // The run path keeps the same match: only the pause check runs.
  const root = readyRepo();
  const ran = await doctorRun(root, ["--grep", "paus"]);
  assert.equal(ran.code, 0, ran.err);
  assert.equal(checkRow(ran.out, "pause").name, "pause");
});

test("the Audit row's --grep claim composes with check names as the intersection", async () => {
  const root = readyRepo();
  // The intersection when it is non-empty runs the narrowed check alone — the named check that
  // the grep also matches.
  const ran = await doctorRun(root, ["pause", "--grep", "paus"]);
  assert.equal(ran.code, 0, ran.err);
  assert.equal(checkRow(ran.out, "pause").name, "pause");
  const both = await doctorRun(root, ["node", "--grep", "node"]);
  assert.equal(both.code, 0, both.err);
  assert.equal(checkRow(both.out, "node").name, "node");
  // A named check the grep does not match narrows to nothing: the run path fails with the row's
  // miss sentence before any check runs.
  const ranMiss = await doctorRun(root, ["node", "--grep", "pause"]);
  assert.equal(ranMiss.code, 1);
  assert.match(ranMiss.err, /no doctor check names match "pause"/);
  // The listing's miss is the same sentence on stdout at exit 0, as the row promises.
  const dir = tmpdir("doctor-grep-names-");
  const miss = await doctorRun(dir, ["--list-checks", "--grep", "zzzzz"]);
  assert.equal(miss.code, 0, "a --list-checks miss must exit 0, as the row promises");
  assert.equal(miss.out, `no doctor check names match "zzzzz"\n`);
});

test("the Audit row's --grep claim composes with --problems and --json", async () => {
  const root = readyRepo();
  // --problems hides the ok rows — the narrowed pause row is ok, so only the hidden-count line
  // and the verdict print.
  const problems = await doctorRun(root, ["--grep", "pause", "--problems"]);
  assert.equal(problems.code, 0, problems.err);
  assert.match(problems.out, /1 ok check hidden/);
  assert.doesNotMatch(problems.out, /not paused/);
  assert.match(problems.out, /ready to run/);
  // --json prints the collector's payload: the row's level and fields, for scripts.
  const json = await doctorRun(root, ["pause", "--json"]);
  assert.equal(json.code, 0, json.err);
  const doc = JSON.parse(json.out) as { header: string; checks: Array<{ name: string; level: string; detail: string }>; verdict: string };
  assert.equal(doc.header, "tumwater doctor — not running");
  assert.deepEqual(doc.checks, [{ name: "pause", level: "ok", detail: "not paused" }]);
  assert.equal(doc.verdict, "ready to run");
});

test("the Audit row's --grep claim composes with -f/--follow, repainting only the narrowed checks", async () => {
  const root = readyRepo();
  // The follow's parent-death seam: flip the watched pid away once the first frame painted, and
  // the watch ends the follow (the repaint machinery is pinned by cli-doctor-follow.test.ts).
  let parent = 424242;
  const cap = captureStdout();
  let failure: unknown = null;
  const promise = cmdDoctor(root, ["pause", "--grep", "paus", "-f"], followSeams(() => parent)).catch((e: unknown) => {
    failure = e;
  });
  try {
    let out = cap.out();
    for (let i = 0; i < 600 && !/ok\s+pause/.test(out); i++) {
      await sleep(10);
      out = cap.out();
    }
    assert.match(cap.out(), /ok\s+pause/, "the first follow frame never painted");
    parent = 434343; // the parent is gone: the death watch clears the repaint interval
    await promise;
    if (failure !== null) throw failure;
    // The first frame is the measurement: everything up to its verdict. (The capture also
    // forwards the test runner's own frames — captureStdout's documented side effect — so the
    // whole capture cannot be scanned for dropped check names.)
    const painted = cap.out();
    const frame = painted.slice(0, painted.indexOf("ready to run") + "ready to run".length);
    assert.match(frame, /^ok\s+pause\s+not paused$/m, "the frame did not run only the grep-narrowed check");
    assert.doesNotMatch(frame, /node binary|git binary|ci parity/, "the follow repainted a check --grep dropped");
  } finally {
    parent = 434343;
    await promise;
    cap.restore();
  }
});

test("the Audit row's --grep claim composes with the repair flags", async () => {
  // --drop-broken-pins on a repo with no pins is the no-op reap: it prints nothing and the
  // report still runs narrowed to the grep match.
  const root = readyRepo();
  const ran = await doctorRun(root, ["--grep", "pause", "--drop-broken-pins"]);
  assert.equal(ran.code, 0, ran.err);
  assert.equal(checkRow(ran.out, "pause").name, "pause");
  assert.doesNotMatch(ran.out, /dropped broken pin/, "the no-op reap printed a drop line");
});

test("the Audit row's Health-card claim: the Search box applies the same match to the fetched rows", async () => {
  const { renderDoctorReport } = clientScope<{
    renderDoctorReport(d: unknown, problems?: boolean, grep?: string): string;
  }>(
    ["panel-build", "err-message", "settings-view", "settings-cards", "format"],
    ["renderDoctorReport"],
    {
      confirmSlot: (_repaint: unknown) => ({ armed: () => false, disarm: () => {}, arm: () => {} }),
      $: () => ({ innerHTML: "", dataset: {} }),
      getJson: async () => ({ entries: [] }),
      errorPanel: (title: string) => title,
    },
  );
  // The fetched rows: the report's own names, one ok row each.
  const payload = {
    header: "tumwater doctor — not running",
    checks: [...DOCTOR_CHECK_NAMES].map((name) => ({ name, level: "ok", detail: "d" })),
    verdict: "ready to run",
  };
  const cardNames = (grep: string): string[] =>
    [...renderDoctorReport(payload, false, grep).matchAll(/<strong>([^<]+)<\/strong>/g)].map((m) => m[1]!);
  const dir = tmpdir("doctor-card-parity-");
  // The CLI's own --grep listing and the card's Search box keep the same rows, in any case.
  const cli = await doctorRun(dir, ["--list-checks", "--grep", "codex"]);
  assert.equal(cli.code, 0, cli.err);
  const cliNames = cli.out.trimEnd().split("\n");
  assert.deepEqual(cardNames("codex"), cliNames, "the card's filter kept different rows than --grep");
  assert.deepEqual(cardNames("CODEX"), cliNames, "the card's filter is not case-insensitive");
  // The card's own miss sentence names the pattern, as its twin in the salvage card does.
  assert.match(renderDoctorReport(payload, false, "zzz"), /no checks match "zzz"/);
});

test("the Audit row's Settings-card claim: the wait rows name keys the card edits", () => {
  const row = auditRow();
  assert.match(row, /both applied from the dashboard Settings card, which edits those same keys/);
  assert.match(row, /also editable from the Settings card/);
  for (const key of ["worktreeSlots", "maxConcurrent", "maxConcurrentChecks"])
    assert.ok(
      (EDITABLE_CONFIG_KEYS as readonly string[]).includes(key),
      `the Settings card no longer edits ${key}, which the Audit row's wait claims name`,
    );
});

// --- the hold-and-spend rows ---

test("the Audit row's pause claim: a standing team or per-role pause holding now is named", async () => {
  const team = readyRepo();
  pauseTeam(team);
  const teamRun = await doctorRun(team, ["pause"]);
  assert.equal(teamRun.code, 0, teamRun.err);
  const teamRow = checkRow(teamRun.out, "pause");
  assert.equal(teamRow.level, "warn", "a standing team pause must warn, as the row's hold story reads");
  assert.match(teamRow.detail, /^team paused — no role starts a run until `tumwater resume`/);
  const roles = readyRepo();
  pauseRole(roles, "feature");
  const rolesRun = await doctorRun(roles, ["pause"]);
  assert.equal(rolesRun.code, 0, rolesRun.err);
  const rolesRow = checkRow(rolesRun.out, "pause");
  assert.equal(rolesRow.level, "ok", "a per-role pause is the operator's choice, so the row stays ok");
  assert.equal(rolesRow.detail, "paused roles: feature");
});

test("the Audit row's quiet-hours claim: a window holding now is named, team and per-role", async () => {
  const now = new Date();
  const window = windowNow(now);
  const team = tmpdir("doctor-quiet-team-");
  writeConfig(team, { quietHours: window });
  const teamRun = await doctorRun(team, ["quiet hours"]);
  assert.equal(teamRun.code, 0, teamRun.err);
  const teamRow = checkRow(teamRun.out, "quiet hours");
  assert.equal(teamRow.level, "warn", "a team quiet window holding now must warn");
  assert.match(teamRow.detail, new RegExp(`^quiet now \\(${window.replace(":", "\\:")}\\) — no role starts a run until .*; the director is exempt`));
  const perRole = tmpdir("doctor-quiet-role-");
  writeConfig(perRole, { quietHoursPerRole: { feature: window } });
  const roleRun = await doctorRun(perRole, ["quiet hours"]);
  assert.equal(roleRun.code, 0, roleRun.err);
  const roleRow = checkRow(roleRun.out, "quiet hours");
  assert.equal(roleRow.level, "ok", "a per-role window is the operator's choice, so the row stays ok");
  assert.match(roleRow.detail, new RegExp(`^quiet roles: feature until .*${window.split("-")[1]!.replace(":", "\\:")}`));
});

test("the Audit row's budget claim: today's spend against the daily cap is named", async () => {
  const root = readyRepo();
  writeConfig(root, { maxDailyCostUsd: 10 });
  saveRunnerState(root, { ...freshRunnerState("feature"), dayCostUsd: 2, dayStamp: todayStamp() });
  const ran = await doctorRun(root, ["budget"]);
  assert.equal(ran.code, 0, ran.err);
  const row = checkRow(ran.out, "budget");
  assert.equal(row.level, "ok");
  assert.equal(row.detail, "$2.00 of $10.00 today", "the row no longer names today's spend against the cap");
});

test("the Audit row's maintenance-allowance claim: the rolling-24 h use is named", async () => {
  const root = readyRepo();
  // Three maintenance merges inside the window; the allowance is the config's own floor plus
  // per-work-merge rate, so the row's used/allowance shape is the claim.
  writeEvents(
    root,
    Array.from({ length: 3 }, (_, i) => ({ ts: Date.now() - 3_600_000, loop: "clean", type: "merged", commit: `m${i}` })), // retired-name-ok: legacy event field in a fixture
  );
  const ran = await doctorRun(root, ["maintenance allowance"]);
  assert.equal(ran.code, 0, ran.err);
  const row = checkRow(ran.out, "maintenance allowance");
  assert.equal(row.level, "ok");
  assert.match(row.detail, /^3\/\d+ maintenance merges in the last 24h \(\d+ per work merge \+ \d+ floor\)/);
});

test("the Audit row's repeated-failures claim: roles failing run after run, and whether they are paused", async () => {
  const plain = readyRepo();
  saveRunnerState(plain, { ...freshRunnerState("feature"), consecutiveErrors: ERROR_STREAK_WARN, lastError: "boom" });
  const plainRun = await doctorRun(plain, ["repeated failures"]);
  assert.equal(plainRun.code, 0, plainRun.err);
  const plainRow = checkRow(plainRun.out, "repeated failures");
  assert.equal(plainRow.level, "warn");
  assert.equal(plainRow.detail, `failing run after run: feature: ${ERROR_STREAK_WARN} failed runs — last error: boom`);
  // The paused role at the breaker bar names the resume command.
  const paused = readyRepo();
  saveRunnerState(paused, { ...freshRunnerState("feature"), consecutiveErrors: ERROR_STREAK_BREAKER });
  pauseRole(paused, "feature");
  const pausedRun = await doctorRun(paused, ["repeated failures"]);
  assert.equal(pausedRun.code, 0, pausedRun.err);
  const pausedRow = checkRow(pausedRun.out, "repeated failures");
  assert.equal(pausedRow.level, "warn");
  assert.match(pausedRow.detail, /failing run after run: feature: 10 failed runs, paused at the repeated-failure pause's bar/);
  assert.match(pausedRow.detail, /tumwater resume --role feature/);
});

test("the Audit row's notify claim: a command that failed to page within the last 24 h is named", async () => {
  const root = tmpdir("doctor-notify-");
  writeConfig(root, { notify: "my-hook" });
  warnEvent(root, TUMWATER_SOURCE, notifyExitWarning("budget_paused", 127, null) ?? "");
  const ran = await doctorRun(root, ["notify"]);
  assert.equal(ran.code, 0, ran.err);
  const row = checkRow(ran.out, "notify");
  assert.equal(row.level, "warn", "a failed page must warn, never fail the pre-flight");
  assert.match(row.detail, /^1 failed page in the last 24h; latest /);
});

test("the Audit row's disk claim: free space against the hold floor, and what reclaim freed over the last 24 h", async () => {
  const root = tmpdir("doctor-disk-");
  // A floor no host meets: the row fails below it, and the reclaim phrase rides the detail.
  writeConfig(root, { diskHoldGB: 100_000, diskReclaimGB: 0 });
  logEvent(root, { ts: Date.now() - 3_600_000, source: "reclaim", type: "disk_reclaim", message: "", mode: "pressure", freedGB: 3 } as never);
  const ran = await doctorRun(root, ["disk space"]);
  assert.equal(ran.code, 0, ran.err);
  const row = checkRow(ran.out, "disk space");
  assert.equal(row.level, "fail", "free space below the hold floor must fail the row");
  assert.match(row.detail, /free at .* — below the 100000 GB diskHoldGB floor/);
  assert.match(row.detail, / · reclaim in the last 24h freed .* over 1 pass/);
});

test("the Audit row's declared-check claim: the check named, and how long its passing merge checks took over the last 24 h", async () => {
  const root = readyRepo();
  // The npm walk qualifies a directory holding both a package.json and a node_modules/.
  fs.mkdirSync(path.join(root, "node_modules"));
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ scripts: { test: "node --test" } }));
  // Two passing full-suite merge checks inside the window: the row's timing clause names the
  // lower median and the slowest of them.
  writeEvents(root, [
    { ts: Date.now() - 7_200_000, source: "merge", type: "build_check", status: "passed", scope: "merge", durationMs: 60_000 },
    { ts: Date.now() - 3_600_000, source: "merge", type: "build_check", status: "passed", scope: "merge", durationMs: 120_000 },
  ]);
  const ran = await doctorRun(root, ["check"]);
  assert.equal(ran.code, 0, ran.err);
  const row = checkRow(ran.out, "check");
  assert.equal(row.level, "ok");
  assert.match(row.detail, /^npm test( in \.)? · |^npm test/);
  assert.match(row.detail, / · passing merge checks in the last 24h took .* median, .* slowest \(2 runs\)/);
});

// --- the ledger rows ---

test("the Audit row's ci parity claim: current, stale ok, failed warn, and stalled warn", async () => {
  const lock = JSON.stringify({ lockfileVersion: 3, packages: {} });
  // `current`: the last green run covered this tip and lock.
  const current = readyRepo();
  fs.writeFileSync(path.join(current, "package-lock.json"), lock);
  recordParity(current, headSha(current), "passed");
  const currentRun = await doctorRun(current, ["ci parity"]);
  assert.equal(currentRun.code, 0, currentRun.err);
  const currentRow = checkRow(currentRun.out, "ci parity");
  assert.equal(currentRow.level, "ok");
  assert.match(currentRow.detail, /^current — CI covered main at [0-9a-f]{7,} @ lock [0-9a-f]{7,}, passed /);
  // `stale` still ok: main has moved on since the green run.
  fs.writeFileSync(path.join(current, "new.txt"), "x\n");
  sh(current, "git", "add", "-A");
  sh(current, "git", "commit", "-m", "move main");
  const staleRun = await doctorRun(current, ["ci parity"]);
  assert.equal(staleRun.code, 0, staleRun.err);
  const staleRow = checkRow(staleRun.out, "ci parity");
  assert.equal(staleRow.level, "ok", "a post-merge stale record is normal, so the row stays ok");
  assert.match(staleRow.detail, /^stale — the last run covered .*; main is now /);
  // A failed last run warns.
  const failed = readyRepo();
  fs.writeFileSync(path.join(failed, "package-lock.json"), lock);
  recordParity(failed, headSha(failed), "failed");
  const failedRun = await doctorRun(failed, ["ci parity"]);
  assert.equal(failedRun.code, 0, "warnings never fail the exit");
  const failedRow = checkRow(failedRun.out, "ci parity");
  assert.equal(failedRow.level, "warn");
  assert.match(failedRow.detail, /^the last CI run failed covering .* @ lock .* — the ci role must fix or file what it found/);
  // A stale record past three days warns as a stall.
  const stalled = readyRepo();
  fs.writeFileSync(path.join(stalled, "package-lock.json"), lock);
  recordParity(stalled, headSha(stalled), "passed", Date.now() - 4 * DAY);
  fs.writeFileSync(path.join(stalled, "new.txt"), "x\n");
  sh(stalled, "git", "add", "-A");
  sh(stalled, "git", "commit", "-m", "move main");
  const stalledRun = await doctorRun(stalled, ["ci parity"]);
  assert.equal(stalledRun.code, 0, "warnings never fail the exit");
  const stalledRow = checkRow(stalledRun.out, "ci parity");
  assert.equal(stalledRow.level, "warn");
  assert.match(stalledRow.detail, /^stale and stalled — the last run covered .* — no full-suite run has covered a tip in over 3 days, so the ci role is disabled, paused, or unable to record/);
});

test("the Audit row's qa coverage claim: fresh ok, absent-ledger friendly row, and stale warn", async () => {
  // The absent ledger reads the friendly ok row — no record yet is not a stall.
  const absent = readyRepo();
  const absentRun = await doctorRun(absent, ["qa coverage"]);
  assert.equal(absentRun.code, 0, absentRun.err);
  const absentRow = checkRow(absentRun.out, "qa coverage");
  assert.equal(absentRow.level, "ok");
  assert.equal(absentRow.detail, "no qa flow coverage recorded yet — the qa role has not completed a flow");
  // A fresh ledger names the newest exercised flow and its age.
  const fresh = readyRepo();
  recordFlow(fresh, "status", "passed", undefined, Date.now() - 3_600_000);
  const freshRun = await doctorRun(fresh, ["qa coverage"]);
  assert.equal(freshRun.code, 0, freshRun.err);
  const freshRow = checkRow(freshRun.out, "qa coverage");
  assert.equal(freshRow.level, "ok");
  assert.match(freshRow.detail, /^newest flow coverage: status exercised .* ago$/);
  // Past three days, the row warns that the qa role stopped recording.
  const stalled = readyRepo();
  recordFlow(stalled, "status", "passed", undefined, Date.now() - 4 * DAY);
  const stalledRun = await doctorRun(stalled, ["qa coverage"]);
  assert.equal(stalledRun.code, 0, "warnings never fail the exit");
  const stalledRow = checkRow(stalledRun.out, "qa coverage");
  assert.equal(stalledRow.level, "warn");
  assert.match(stalledRow.detail, /^the newest exercised flow status ran .* — no qa flow has been exercised in over 3 days, so the qa role is disabled, paused, or unable to record/);
});

// --- the wait-and-drift rows ---

test("the Audit row's merge-wait claim: the median and longest enqueue-to-merged waits over the last 24 h", async () => {
  const root = readyRepo();
  // Two merges that reached main: the row names their lower median and longest wait.
  writeEvents(root, [
    { ts: Date.now() - 7_200_000, type: "merge_done", commit: "a", queuedMs: 120_000 },
    { ts: Date.now() - 3_600_000, type: "merge_done", commit: "b", queuedMs: 600_000 },
  ]);
  const ran = await doctorRun(root, ["stale merge-queue entries"]);
  assert.equal(ran.code, 0, ran.err);
  const row = checkRow(ran.out, "stale merge-queue entries");
  assert.equal(row.level, "ok");
  assert.match(row.detail, / · merges in the last 24h waited .* median, .* longest \(2 merges\)/);
});

test("the Audit row's root-install claim: the drift from the lock's direct pins and the last failed re-sync", async () => {
  const root = tmpdir("doctor-root-install-");
  const packages: Record<string, object> = { "": { name: "proj", dependencies: { a: "1.0.0" } }, "node_modules/a": { version: "1.0.0" } };
  fs.writeFileSync(path.join(root, "package-lock.json"), JSON.stringify({ lockfileVersion: 3, packages }));
  // Nothing installed: the pin drifts, and the failed re-sync event explains it.
  logEvent(root, { source: "feature", type: "dep_install", packages: ["a"], status: "failed", durationMs: 1, error: "ENOTFOUND registry" } as never);
  const ran = await doctorRun(root, ["root install"]);
  assert.equal(ran.code, 0, ran.err);
  const row = checkRow(ran.out, "root install");
  assert.equal(row.level, "warn");
  assert.match(row.detail, /direct dependency not installed as package-lock\.json pins \(a\)/);
  assert.match(row.detail, /the last re-sync failed .* ago: ENOTFOUND registry/);
});

test("the Audit row's wait claims: workspace and provider-slot waits call for a larger worktreeSlots and maxConcurrent", async () => {
  const slots = readyRepo();
  // Two slot waits totalling past the 10-minute bar: the workspaces row warns and names the knob.
  logEvent(slots, { ts: Date.now() - 3_600_000, source: TUMWATER_SOURCE, type: "slot_wait", message: "waited", role: "feature", purpose: "run", waitedMs: 360_000 } as never);
  logEvent(slots, { ts: Date.now() - 1_800_000, source: TUMWATER_SOURCE, type: "slot_wait", message: "waited", role: "organize", purpose: "verify", waitedMs: 300_000 } as never);
  const slotRun = await doctorRun(slots, ["workspaces"]);
  assert.equal(slotRun.code, 0, slotRun.err);
  const slotRow = checkRow(slotRun.out, "workspaces");
  assert.equal(slotRow.level, "warn");
  assert.match(slotRow.detail, /2 waits to start in the last 24h, 11m total, longest 6m \(feature run\) — raise worktreeSlots above/);
  const providers = readyRepo();
  // A team-cap provider wait past the same bar: the provider contention row names maxConcurrent.
  logEvent(providers, { ts: Date.now() - 3_600_000, source: TUMWATER_SOURCE, type: "provider_wait", role: "feature", key: "omlx", cap: "team", limit: 3, waitedMs: 600_000 } as never);
  const providerRun = await doctorRun(providers, ["provider contention"]);
  assert.equal(providerRun.code, 0, providerRun.err);
  const providerRow = checkRow(providerRun.out, "provider contention");
  assert.equal(providerRow.level, "warn");
  assert.match(providerRow.detail, /1 wait for a provider slot in the last 24h, 10m total, longest 10m \(the run cap\) — raise maxConcurrent above/);
});

test("the Audit row's check-contention claim: the 24 h sum, the behind kinds, and the 10-minute warn", async () => {
  const root = readyRepo();
  // Waits behind a merge check and the main baseline, totalling past the 10-minute bar.
  logEvent(root, { ts: Date.now() - 3_600_000, source: "feature", type: "check_wait", role: "feature", scope: "gate", waitedMs: 360_000, heldBy: ["feature merge"] } as never);
  logEvent(root, { ts: Date.now() - 1_800_000, source: "feature", type: "check_wait", role: "feature", scope: "gate", waitedMs: 300_000, heldBy: ["main baseline"] } as never);
  const ran = await doctorRun(root, ["check contention"]);
  assert.equal(ran.code, 0, "warnings never fail the exit");
  const row = checkRow(ran.out, "check contention");
  assert.equal(row.level, "warn", "check waits past 10 minutes must warn");
  assert.match(row.detail, /2 waits for a check slot in the last 24h, 11m total, longest 6m \(behind merge checks 6m, the main baseline 5m\)/);
  // The knob clause: the row names maxConcurrentChecks, or the host-load saturation that
  // replaces it as the lever (the same starved bar the emitter reads).
  assert.match(row.detail, /raise maxConcurrentChecks above \d+|host load average .* saturated, so raising maxConcurrentChecks is not the lever/);
});

// --- the backlog rows ---

test("the Audit row's leftover-branch claim: the per-role retire answer and the --retire-leftovers reap", async () => {
  const seed = (): string => {
    const repo = makeRepo();
    writeConfig(repo, { roles: { feature: { enabled: false } } });
    sh(repo, "git", "branch", "tumwater/feature");
    return repo;
  };
  const listed = await doctorRun(seed(), ["leftover role branches"]);
  assert.equal(listed.code, 0, listed.err);
  const row = checkRow(listed.out, "leftover role branches");
  assert.equal(row.level, "warn");
  assert.equal(
    row.detail,
    "feature is disabled but still has a branch — `tumwater retire --role <id>` removes each (`--dry-run` previews)",
    "the row no longer gives the per-role retire answer the doc names",
  );
  // The all-at-once reap: the flag retires the branch before the report, and the branch is gone.
  const repo = seed();
  const reaped = await doctorRun(repo, ["--retire-leftovers"]);
  assert.equal(reaped.code, 0, reaped.err);
  assert.match(reaped.out, /^retired feature: the branch \(tumwater\/feature\)/);
  assert.equal(sh(repo, "git", "branch").includes("tumwater/feature"), false, "--retire-leftovers left the branch behind");
});

test("the Audit row's Refused-blocked claim: the release command, the stale-prerequisite flag and the waiting-parts count", async () => {
  const dir = tmpdir("doctor-refused-");
  const note = "**Refused 2026-12-13 by feature: too big**";
  // Part 1/3 is refused with its prerequisite already out of Planned, and one later part waits
  // on it: the row must carry both flags and the release command.
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    `## Planned\n\n### S, part 2/3: a (planned 2026-12-13; requires part 1/3 landed)\n${note}\n\n### S, part 3/3: b (planned 2026-12-13; requires part 2/3 landed)\n\n## Done\n`,
  );
  const ran = await doctorRun(dir, ["refusals"]);
  assert.equal(ran.code, 0, ran.err);
  const row = checkRow(ran.out, "refusals");
  assert.equal(row.level, "warn");
  assert.match(row.detail, /PLANS\.md plan #1 "S, part 2\/3: a \(planned 2026-12-13; requires part 1\/3 landed\)" is held by a Refused note/);
  assert.match(row.detail, /its prerequisite S 1\/3 is no longer planned, so the refusal may be stale/);
  assert.match(row.detail, /1 planned part waits on it, directly or through an earlier part/);
  assert.match(row.detail, /release the entry with `tumwater plan --release 1`, or retract it with `tumwater plan --cancel 1`/);
});

test("the Audit row's stale-prompt claim: a prompt queued for a role that has not dequeued it within a day", async () => {
  const root = tmpdir("doctor-stale-prompt-");
  fs.mkdirSync(path.join(root, ".tumwater"), { recursive: true });
  fs.writeFileSync(path.join(root, "tumwater.json"), JSON.stringify({ roles: { feature: { enabled: true } } }));
  // Enqueue, then restamp the queue file a day and an hour old — the wait the row names.
  const file = enqueueRolePrompt(root, "feature", "prompt for feature");
  const stamp = Date.now() - 25 * 3_600_000;
  fs.renameSync(file, path.join(path.dirname(file), `${stamp}-000000-1.md`));
  const ran = await doctorRun(root, ["stale prompts"]);
  assert.equal(ran.code, 0, ran.err);
  const row = checkRow(ran.out, "stale prompts");
  assert.equal(row.level, "warn");
  assert.match(row.detail, /inbox prompt for feature #1 has waited 1d/);
  assert.match(row.detail, /tumwater prompt --cancel 1 --role feature/);
});

test("the Audit row's stale-bug claim: open bugs unfixed 3 days or more after their filing stamp", async () => {
  const dir = tmpdir("doctor-stale-bugs-");
  const stamp = daysAgoStamp(4);
  fs.writeFileSync(
    path.join(dir, "BUGS.md"),
    `## Open\n\n### Broken thing (found by bugfix ${stamp})\n\nbody\n`,
  );
  const ran = await doctorRun(dir, ["stale bugs"]);
  assert.equal(ran.code, 0, ran.err);
  const row = checkRow(ran.out, "stale bugs");
  assert.equal(row.level, "warn");
  assert.match(row.detail, /^BUGS\.md bug #1 "Broken thing \(found by bugfix /);
  assert.ok(row.detail.includes(`has waited ${stampAge(stamp)} d for a fix`), row.detail);
  assert.match(row.detail, /tumwater bug --cancel 1/);
});

test("the Audit row's held-bugs claim: an open bug list in which every bug is held", async () => {
  const dir = tmpdir("doctor-held-bugs-");
  fs.writeFileSync(
    path.join(dir, "BUGS.md"),
    `## Open\n\n### Not a bug (found by bugfix ${daysAgoStamp(5)})\n\n**Refused 2026-12-13 by bugfix: working as intended**\n\n## Fixed\n`,
  );
  const ran = await doctorRun(dir, ["held bugs"]);
  assert.equal(ran.code, 0, ran.err);
  const row = checkRow(ran.out, "held bugs");
  assert.equal(row.level, "warn");
  assert.match(row.detail, /^every one of the 1 open bug in BUGS\.md is held \(1 by a Refused note\), so the bugfix role skips every run and hunts for no new bug/);
  assert.match(row.detail, /tumwater bug --release <n>/);
});

test("the Audit row's validation-gap claim: the newest Fixed records' tag, missing line or outside vocabulary", async () => {
  const seed = (body: string): string => {
    const dir = tmpdir("doctor-validation-");
    fs.writeFileSync(
      path.join(dir, "BUGS.md"),
      `## Open\n\n## Fixed\n\n### Entry 0: details (found by qa 2026-12-10, fixed 2026-12-11)\n\n**Symptom:** it broke.\n\n${body}`,
    );
    return dir;
  };
  // A missing line warns and names the closed vocabulary the record must write.
  const missing = await doctorRun(seed(""), ["validation gaps"]);
  assert.equal(missing.code, 0, missing.err);
  const missingRow = checkRow(missing.out, "validation gaps");
  assert.equal(missingRow.level, "warn");
  assert.match(missingRow.detail, /BUGS\.md record "Entry 0: details \(found by qa 2026-12-10, fixed 2026-12-11\)" has no \*\*Validation gap:\*\* line/);
  assert.match(missingRow.detail, /every Fixed entry writes exactly one of: none, no-repro, no-fake, real-run-needed, no-observability, slow-check, unclear-invariant/);
  // A tag outside the closed vocabulary warns by name.
  const odd = await doctorRun(seed("- **Validation gap:** no-reprod — a typo.\n"), ["validation gaps"]);
  assert.equal(odd.code, 0, odd.err);
  assert.match(checkRow(odd.out, "validation gaps").detail, /names unrecognized Validation gap tag "no-reprod"/);
  // A known tag reads ok.
  const good = await doctorRun(seed("- **Validation gap:** none — the suite covered it.\n"), ["validation gaps"]);
  assert.equal(good.code, 0, good.err);
  assert.equal(checkRow(good.out, "validation gaps").level, "ok");
  assert.match(checkRow(good.out, "validation gaps").detail, /carry a known Validation gap tag/);
});

test("the Audit row's uncommitted-backlog claim: backlog files or the brief with uncommitted edits", async () => {
  const root = makeRepo();
  seedCommit(root, "PLANS.md", "# Plans\n", "plans");
  seedCommit(root, "BUGS.md", "# Bugs\n", "bugs");
  seedCommit(root, "QUESTIONS.md", "# Questions\n", "questions");
  fs.appendFileSync(path.join(root, "PLANS.md"), "edit\n");
  const ran = await doctorRun(root, ["uncommitted backlog"]);
  assert.equal(ran.code, 0, ran.err);
  const row = checkRow(ran.out, "uncommitted backlog");
  assert.equal(row.level, "warn");
  assert.match(row.detail, /^PLANS\.md has uncommitted changes in your checkout/);
  assert.match(row.detail, /merge_blocked/);
  assert.match(row.detail, /tumwater doctor --commit-backlog/);
});
