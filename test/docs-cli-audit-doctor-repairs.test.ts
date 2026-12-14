// Pins docs/cli.md's "Audit" table row's doctor repair-flag, `--problems` and `-f/--follow`
// claims to the code that emits them, so a changed ack field, button shape, refusal or
// exit-code behavior breaks a named case instead of silently stale-ing the doc. Part 2/6 of
// the Audit row pin — the siblings take the row's invocation and check list, the report's
// usage form, outcome tallies, model tallies and totals, and scoped/windowed forms in their
// own files.
// Measured 2026-12-13 against: cmdDoctor's doctorSideEffect wrapper, the five repair-flag
// loaders and the doctorPayload `--json` fields in src/cli/cli-doctor-command.ts;
// checkOrphans/killOrphans/orphanKillLines in src/doctor/doctor-orphans.ts;
// commitUncommittedBacklog/backlogCommitLines in src/doctor/doctor-backlog.ts over
// commitOperatorBacklogEdit's primary-worktree lock in src/backlog/backlog-commit.ts;
// resyncRootInstall/rootInstallResyncLines/installDrift in src/build/dep-install.ts;
// dropBrokenPins/brokenPinDropLines/retireLeftovers/leftoverRetireLines/checkTumwaterPins in
// src/doctor/doctor-contention-checks.ts; retireRole's rails in
// src/operator/operator-retire.ts; problemsOnly/renderDoctorProblems in
// src/doctor/doctor-render.ts; the Health card's repair buttons and fetchDoctor in
// src/ui/gui/gui-client-settings-cards.ts; and the GET /api/doctor and POST repair routes in
// src/gui/gui-routes.ts over handleDoctor in src/gui/gui-admin-endpoints.ts.
// Agreements: the doctor* and cli-doctor* behavior tests (doctor-reap.test.ts,
// doctor-reap-refs.test.ts, doctor-backlog.test.ts, doctor-orphans.test.ts,
// cli-doctor-follow.test.ts) pin the flags' and the follow's behavior without reading the
// doc; gui-endpoints.test.ts and gui-client-settings.test.ts pin the repair endpoints and
// the buttons' click behavior. This file pins the doc's claims about them, each measured
// through cmdDoctor's in-process seams on the fixtures test/fixtures/doctor-fixtures.ts and
// test/fixtures/repo-fixtures.ts seed, every expected value derived from the fixture's own
// state or the row text, never from the emitter's own output. Tests only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { cmdDoctor } from "../src/cli/cli-doctor-command.js";
import { runInCliIo, type CliIo } from "../src/terminal.js";
import { checkOrphans, killOrphans, type OrphanSignals } from "../src/doctor/doctor-orphans.js";
import type { ProcessProbe } from "../src/process/process-table.js";
import { resyncRootInstall, rootInstallResyncLines } from "../src/build/dep-install.js";
import { mergeLockDir } from "../src/paths.js";
import { withLock, withPrimaryWorktreeLockAsync } from "../src/concurrency/lock.js";
import { handleDoctor } from "../src/gui/gui-endpoints.js";
import { buildGuiRoutes } from "../src/gui/gui-routes.js";
import { captureJson } from "./fakes/fake-res.js";
import { writeScript, pathPrepend } from "./fakes/fake-commands.js";
import { fakeProbe, hermeticHostBins, readyRepo } from "./fixtures/doctor-fixtures.js";
import { makeRepo, tmpdir, writeConfig, seedCommit, sh } from "./fixtures/repo-fixtures.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";
import { cliDocRowText, quotedClaim } from "./helpers/doc-claims.js";
import { clientScope } from "./helpers/gui-client-scope.js";
import { followSeams } from "./fixtures/follow-fixtures.js";
import { captureStdout } from "./helpers/exit-capture.js";
import { expectedSupervisorPid } from "../src/process/supervisor.js";
import { sleep } from "./helpers/wait.js";
import { PROMPT_START, PROMPT_END } from "../src/brief/brief.js";

/** The "Audit" table row with its whitespace collapsed — every claim below reads it. */
function auditRow(): string {
  return cliDocRowText("Audit");
}

/** Drive cmdDoctor inside a runInCliIo capture: the stdout text, the exit code (fail() throws
 * CliExit in scope), the stderr line a refusal printed, and the one-shot's process.exitCode —
 * the fail-row exit contract doctorRun's restore would drop, read here before the restore so
 * the --problems and full forms' exit codes can be compared. */
async function doctorRun(
  root: string,
  args: string[],
): Promise<{ out: string; code: number; err: string; exitCode: number | undefined }> {
  const savedExitCode = process.exitCode;
  let out = "";
  let err = "";
  let code = 0;
  const io: CliIo = { cwd: root, out: (text) => void (out += text), err: (text) => void (err += text) };
  try {
    await runInCliIo(io, () => cmdDoctor(root, args));
  } catch (e) {
    code = (e as { code?: number }).code ?? 1;
  }
  const exitCode = typeof process.exitCode === "number" ? process.exitCode : undefined;
  process.exitCode = savedExitCode;
  return { out, code, err, exitCode };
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

/** The `name` row of a multi-check run: the same `level name detail` parse, found among the
 * run's rows instead of asserted alone. */
function rowFor(out: string, name: string): { level: string; detail: string } {
  const re = new RegExp(`^(ok|warn|fail)\\s+${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+(.*)$`);
  const lines = out
    .trimEnd()
    .split("\n")
    .filter((l) => /^(ok|warn|fail)\s/.test(l));
  const m = lines.map((l) => re.exec(l)).find((x) => x !== null);
  assert.ok(m, `no "${name}" row in:\n${out}`);
  return { level: m![1]!, detail: m![2]! };
}

/** A promise whose resolve a test can await mid-flight — the lock-hold tests start the repair
 * run, then release the lock they hold from this resolve. */
function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** Fake signals that record every (pid, signal): `throwing` pids refuse with the given errno
 * (ESRCH reads as already gone and counts as killed; anything else as a refusal), and every
 * other pid is gone once it has been signalled, so no grace wait or SIGKILL follows — the
 * doctor-orphans.test.ts pattern, local to this file. */
function fakeSignals(opts: { throwing?: Record<number, string> } = {}): {
  signals: OrphanSignals;
  sent: [number, string][];
} {
  const sent: [number, string][] = [];
  const termed = new Set<number>();
  const signals: OrphanSignals = {
    kill(pid, signal) {
      sent.push([pid, signal]);
      const code = opts.throwing?.[pid];
      if (code !== undefined) {
        if (code === "ESRCH") termed.add(pid); // Already gone.
        throw Object.assign(new Error(code === "ESRCH" ? "no such process" : "not permitted"), { code });
      }
      termed.add(pid);
    },
    alive: (pid) => !termed.has(pid),
    graceMs: 20,
    pollMs: 5,
  };
  return { signals, sent };
}

interface HealthFns {
  fetchDoctor(): Promise<void>;
  killOrphansClick(): Promise<void>;
  dropBrokenPinsClick(): Promise<void>;
  retireLeftoversClick(): Promise<void>;
  commitBacklogClick(): Promise<void>;
  paintKillButton(): void;
  paintDropButton(): void;
  paintRetireLeftoversButton(): void;
}

/** The Health card's browser script in a test scope: the settings-cards region and its
 * neighbours with stand-ins for the DOM and the server — the gui-client-settings.test.ts
 * pattern, narrowed to the repair buttons and the card's fetch. */
function healthScope(inject: Record<string, unknown> = {}): HealthFns {
  return clientScope<HealthFns>(
    ["panel-build", "err-message", "settings-view", "settings-cards", "format"],
    [
      "fetchDoctor",
      "killOrphansClick",
      "dropBrokenPinsClick",
      "retireLeftoversClick",
      "commitBacklogClick",
      "paintKillButton",
      "paintDropButton",
      "paintRetireLeftoversButton",
    ],
    {
      confirmSlot: (_repaint: unknown) => ({ armed: () => false, disarm: () => {}, arm: () => {} }),
      $: () => ({ innerHTML: "", dataset: {} }),
      getJson: async () => ({ entries: [] }),
      errorPanel: (title: string) => title,
      ...inject,
    },
  );
}

/** A repo holding the row's watched backlog files (PLANS.md, BUGS.md, QUESTIONS.md, their
 * archives) plus the brief (a TUMWATER.md carrying a well-formed prompt block), all tracked
 * and committed — the seed the --commit-backlog cases dirty. */
function watchedRepo(): string {
  const root = makeRepo();
  seedCommit(root, "PLANS.md", "# Plans\n", "plans");
  seedCommit(root, "BUGS.md", "# Bugs\n", "bugs");
  seedCommit(root, "QUESTIONS.md", "# Questions\n", "questions");
  seedCommit(root, "PLANS-DONE.md", "# Plans done\n", "plans archive");
  seedCommit(root, "TUMWATER.md", `# Brief\n\n${PROMPT_START}\nDo the work.\n${PROMPT_END}\n`, "brief");
  return root;
}

/** Dirty every watched file the seed committed — the set `--commit-backlog` must commit. */
function dirtyAllWatched(root: string): void {
  for (const file of ["PLANS.md", "BUGS.md", "QUESTIONS.md", "PLANS-DONE.md", "TUMWATER.md"])
    fs.appendFileSync(path.join(root, file), "edit\n");
}

// --- the doc side: the row's repair-flag, --problems and follow claims, named ---

test("the Audit row names --kill-orphans, the read-only rule, the orphanKill field and the Kill orphans button", () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: --kill-orphans kills the orphans check's processes each with its descendants",
    /`--kill-orphans` first kills the orphaned processes the orphans check lists, each with its descendants/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the report is read-only apart from the five repair flags",
    /\(read-only apart from `--kill-orphans`, `--commit-backlog`, `--resync-install`, `--drop-broken-pins` and `--retire-leftovers`;/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the orphanKill field's killed, failed and error shapes",
    /with `--json`, the report gains an `orphanKill` field: the `killed` \(pid, descendants, command\) and `failed` \(pid, reason\) lists, or the process-table scan `error`;/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the Kill orphans button does the same after a confirming second click",
    /the dashboard Health card's Kill orphans button does the same after a confirming second click\)/,
  );
});

test("the Audit row names --commit-backlog's watched set, its lock, its lines, its backlogCommit field and the single-click button", () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: --commit-backlog commits each uncommitted tracked backlog or brief file on the base branch under the lock",
    /`--commit-backlog` first commits each uncommitted tracked backlog or brief file \(PLANS\.md, BUGS\.md, QUESTIONS\.md, their archives, the brief\) on the base branch under the primary-worktree lock, so a merge the dirty file blocks can proceed, and prints the committed lines before the report/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the backlogCommit field's base, committed, failed and skipped shapes",
    /with `--json`, the report gains a `backlogCommit` field: the `base` branch, the `committed` and `failed` file lists, or a `skipped` sentence when the primary is off the base branch or the status could not be read;/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the Commit backlog button does the same on a single click",
    /the dashboard Health card's Commit backlog button does the same on a single click\)/,
  );
});

test("the Audit row names --resync-install's merge lock, its outcome line and its resyncInstall field", () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: --resync-install re-syncs under the merge lock before the report and prints the outcome",
    /`--resync-install` re-syncs the root checkout's install on demand, under the merge lock \(so a merge and the operator never run two root installs at once\), before the report, and prints the outcome/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the resyncInstall field's attempted, ok, packages, durationMs, pinned and detail",
    /with `--json`, the report gains a `resyncInstall` field: `attempted`, `ok`, `packages`, `durationMs`, `pinned` and a `detail` on failure\)/,
  );
});

test("the Audit row names --drop-broken-pins, the manual drop the pins row names, its brokenPinDrop field and the two-click button", () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: --drop-broken-pins drops each gone-commit pin — the manual update-ref -d the pins row names",
    /`--drop-broken-pins` first drops each `refs\/tumwater\/` pin whose commit is gone — the manual `git update-ref -d` the tumwater pins row names; safe because the work a broken pin named is already lost/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the brokenPinDrop field's dropped and failed { ref, sha } lists",
    /with `--json`, the report gains a `brokenPinDrop` field: the `dropped` and `failed` `\{ ref, sha \}` lists;/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the Drop broken pins button does the same after a confirming second click",
    /the dashboard Health card's Drop broken pins button does the same after a confirming second click\)/,
  );
});

test("the Audit row names --retire-leftovers' retireRole core, its never-forcing rule, its leftoverRetire field and the two-click button", () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: --retire-leftovers retires each retirable disabled role through the retireRole core, never forcing",
    /`--retire-leftovers` first retires each disabled role the `leftover role branches` row calls retirable — the reap the row's per-role `tumwater retire --role <id>` answer gives one role at a time, through that same `retireRole` core, never forcing — and prints the retire lines before the report/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the leftoverRetire field's retired and failed lists",
    /with `--json`, the report gains a `leftoverRetire` field: the `retired` `role`\/`removed` artifact lists and the `failed` `role`\/`reason` list for roles a safety rail refused, left exactly as they were;/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the Retire leftovers button does the same after a confirming second click",
    /the dashboard Health card's Retire leftovers button does the same after a confirming second click\)/,
  );
});

test("the Audit row names --problems' rows-only rule, its hidden-ok count, its shared verdict and exit code, and its json filter", () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: --problems prints only the warn and fail rows with the hidden-ok count and the same verdict and exit code",
    /`--problems` prints only the warn and fail rows \(and how many ok rows it hid\) with the same verdict and exit code, and with `--json` the checks array holds only those rows/,
  );
});

test("the Audit row names -f/--follow's rerun, repaint, composition, refusals and the Settings view's Health card", () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: -f/--follow reruns the named checks and repaints until Ctrl+C or its parent exits",
    /`-f\/--follow` reruns the named checks \(or all\) and repaints the report every couple of seconds until Ctrl\+C or its parent process exits \(a backgrounded follow does not outlive its parent, like `status -f`\)/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the follow composes with check names and --problems and refuses --json and every repair flag",
    /composing with check names and `--problems`, and it refuses `--json` and every repair flag because the live form is read-only/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the dashboard's Settings view runs the same checks in its Health card",
    /the dashboard's Settings view runs the same checks in its Health card\)/,
  );
});

// --- the read-only rule ---

test("the Audit row's read-only rule: a report run writes nothing the five repair flags would", async () => {
  const seed = (): string => {
    const root = makeRepo();
    writeConfig(root, { roles: { feature: { enabled: false } } });
    seedCommit(root, "PLANS.md", "# Plans\n", "plans");
    fs.appendFileSync(path.join(root, "PLANS.md"), "edit\n");
    writeFileDeep(path.join(root, ".git", "refs", "tumwater", "merge", "broken"), `${"2".repeat(40)}\n`);
    sh(root, "git", "branch", "tumwater/feature");
    return root;
  };
  const root = seed();
  const checks = ["uncommitted backlog", "tumwater pins", "leftover role branches"];
  const ran = await doctorRun(root, checks);
  assert.equal(ran.code, 0, ran.err);
  // The three states a repair flag would change are all left exactly as the report found them.
  assert.notEqual(sh(root, "git", "status", "--porcelain", "--", "PLANS.md"), "", "the bare run committed the dirty file");
  assert.equal(fs.existsSync(path.join(root, ".git", "refs", "tumwater", "merge", "broken")), true, "the bare run dropped the broken pin");
  assert.equal(sh(root, "git", "branch").includes("tumwater/feature"), true, "the bare run retired the leftover branch");
  // And it printed no repair line of any of the five.
  assert.doesNotMatch(ran.out, /^(committed|could not commit|dropped broken pin|pin could not be dropped|retired|failed to retire|killed pid|could not kill|no orphaned processes to kill|re-synced|the root install re-sync failed|node_modules already matches|no package-lock\.json)/m);
  // The --json payload carries none of the five fields without its flag.
  const json = await doctorRun(root, [...checks, "--json"]);
  const doc = JSON.parse(json.out) as Record<string, unknown>;
  for (const field of ["orphanKill", "backlogCommit", "resyncInstall", "brokenPinDrop", "leftoverRetire"])
    assert.ok(!(field in doc), `the bare --json run gained the ${field} field`);
});

// --- --kill-orphans ---

test("the Audit row's orphanKill claim: killed lists pid, descendants and command; failed lists pid and reason; an unreadable table reports error", async () => {
  const root = readyRepo();
  fs.mkdirSync(path.join(root, ".tumwater", "worktrees", "qa"), { recursive: true });
  const { probe } = fakeProbe(
    [
      // The orphan the orphans check lists, with one descendant to take down with it, and a
      // parentless process of no other's that stays out of the list.
      { pid: 3100, command: `node ${root}/.tumwater/worktrees/qa/x.js` },
      { pid: 3101, ppid: 3100, command: "node child.js" },
      { pid: 3200, command: "node unrelated.js" },
    ],
    { 3200: tmpdir("doctor-orphan-other-") },
  );
  // The check's own list: the pid the kill must take is the pid the report names.
  const listed = await checkOrphans(root, probe);
  assert.equal(listed.level, "fail");
  const listedPid = /pid (\d+)/.exec(listed.detail)?.[1];
  assert.ok(listedPid, `the orphans row names no pid: ${listed.detail}`);
  const { signals, sent } = fakeSignals();
  const report = await killOrphans(root, probe, signals);
  assert.ok("killed" in report);
  // The killed entry carries the row's three fields, derived from the seeded table: the pid
  // the check listed, its one seeded descendant, and its command as the report shows it.
  assert.deepEqual(report, {
    killed: [{ pid: Number(listedPid), command: "node .tumwater/worktrees/qa/x.js", descendants: 1 }],
    failed: [],
  });
  assert.deepEqual(sent.map(([p]) => p).sort((a, b) => a - b), [3100, 3101], "the kill did not take each descendant with it");
  // A refused signal reports the pid and reason and leaves the tree unreported killed.
  const root2 = readyRepo();
  fs.mkdirSync(path.join(root2, ".tumwater", "worktrees", "b"), { recursive: true });
  const { probe: probe2 } = fakeProbe([
    { pid: 3300, command: `node ${root2}/.tumwater/worktrees/b/x.js` },
    { pid: 3301, ppid: 3300, command: "node child.js" },
  ]);
  const refused = fakeSignals({ throwing: { 3301: "EPERM" } });
  const failedReport = await killOrphans(root2, probe2, refused.signals);
  assert.ok("killed" in failedReport);
  assert.deepEqual(failedReport.failed, [{ pid: 3301, reason: "not permitted" }]);
  assert.deepEqual(failedReport.killed, []);
  // An unreadable process table reports the scan error and signals nothing.
  const broken: ProcessProbe = { ...probe, list: async () => { throw new Error("ps missing"); } };
  const none = fakeSignals();
  assert.deepEqual(await killOrphans(root, broken, none.signals), { error: "ps missing" });
  assert.deepEqual(none.sent, []);
});

test("the Audit row's --kill-orphans claim: the kill runs before the report and --json carries it as orphanKill", async () => {
  // The hermetic empty `ps` keeps the scan off the host's real table (the doctor-fixtures
  // pattern): nothing to kill here, so the run signals no real pid — the killed/failed shapes
  // above carry the field's content, this case the flag's wiring.
  const psRan = path.join(tmpdir("doctor-kill-ps-"), "ran");
  const restore = pathPrepend(hermeticHostBins(psRan));
  try {
    const root = readyRepo();
    const ran = await doctorRun(root, ["--kill-orphans", "orphans"]);
    assert.equal(ran.code, 0, ran.err);
    assert.match(ran.out, /^no orphaned processes to kill\n\n/);
    assert.ok(ran.out.indexOf("no orphaned processes to kill") < ran.out.indexOf("tumwater doctor — "), "the kill line did not print before the report");
    assert.equal(checkRow(ran.out, "orphans").level, "ok");
    const json = await doctorRun(root, ["--kill-orphans", "orphans", "--json"]);
    const doc = JSON.parse(json.out) as { orphanKill: unknown };
    assert.deepEqual(doc.orphanKill, { killed: [], failed: [] });
    // Without the flag the field is absent — the report gains it only when asked.
    const plain = JSON.parse((await doctorRun(root, ["orphans", "--json"])).out) as Record<string, unknown>;
    assert.ok(!("orphanKill" in plain));
  } finally {
    restore();
  }
});

// --- --commit-backlog ---

test("the Audit row's --commit-backlog claim: each dirty watched file commits on the base branch, the lines printing before the report", async () => {
  const root = watchedRepo();
  dirtyAllWatched(root);
  const ran = await doctorRun(root, ["--commit-backlog", "uncommitted backlog"]);
  assert.equal(ran.code, 0, ran.err);
  // One `committed <file> on main` line per dirty watched file, all before the report.
  for (const file of ["PLANS.md", "BUGS.md", "QUESTIONS.md", "PLANS-DONE.md", "TUMWATER.md"]) {
    const line = `committed ${file} on main`;
    assert.ok(ran.out.includes(line), `no "${line}" in:\n${ran.out}`);
    assert.ok(ran.out.indexOf(line) < ran.out.indexOf("tumwater doctor — "), `"${line}" did not print before the report`);
  }
  // Every watched file is committed on the base branch under its operator stamp, and the
  // row re-reads clean after the repair.
  for (const file of ["PLANS.md", "BUGS.md", "QUESTIONS.md", "PLANS-DONE.md", "TUMWATER.md"]) {
    assert.equal(sh(root, "git", "status", "--porcelain", "--", file), "", `${file} stayed dirty`);
    assert.equal(
      sh(root, "git", "log", "--format=%s", "-1", "--", file),
      `tumwater(operator): Commit uncommitted ${file}`,
      `${file} did not commit under the operator stamp`,
    );
  }
  assert.equal(rowFor(ran.out, "uncommitted backlog").level, "ok");
});

test("the Audit row's backlogCommit claim: base, the committed and failed lists, or the skipped sentence", async () => {
  const root = watchedRepo();
  dirtyAllWatched(root);
  const json = await doctorRun(root, ["--commit-backlog", "uncommitted backlog", "--json"]);
  const doc = JSON.parse(json.out) as { backlogCommit: { base: string; committed: string[]; failed: string[]; skipped: string | null } };
  // The committed list is the dirty watched set in the walk's order — every file the seed
  // dirtied, nothing else (BUGS-FIXED.md stayed committed).
  assert.deepEqual(doc.backlogCommit, {
    base: "main",
    committed: ["PLANS.md", "BUGS.md", "QUESTIONS.md", "PLANS-DONE.md", "TUMWATER.md"],
    failed: [],
    skipped: null,
  });
  // A primary off the base branch commits nothing and reports the skip sentence — the config
  // names the base, so the checked-out branch is off it.
  const off = watchedRepo();
  sh(off, "git", "checkout", "-b", "side");
  writeConfig(off, { baseBranch: "main" });
  fs.appendFileSync(path.join(off, "PLANS.md"), "edit\n");
  const offJson = await doctorRun(off, ["--commit-backlog", "uncommitted backlog", "--json"]);
  const offDoc = JSON.parse(offJson.out) as { backlogCommit: { base: string; committed: string[]; failed: string[]; skipped: string | null } };
  assert.deepEqual(offDoc.backlogCommit, {
    base: "main",
    committed: [],
    failed: [],
    skipped: "your checkout is not on main; nothing committed",
  });
  assert.equal(sh(off, "git", "status", "--porcelain", "--", "PLANS.md") !== "", true, "the off-base run committed anyway");
});

test("the Audit row's under-the-primary-worktree-lock claim: the commit waits for the lock a merge's fast-forward takes", async () => {
  const root = watchedRepo();
  fs.appendFileSync(path.join(root, "PLANS.md"), "edit\n");
  // Hold the lock the repair's commit takes; the run must not commit until it is released.
  const acquired = deferred();
  const held = withPrimaryWorktreeLockAsync(root, () => {
    acquired.resolve();
    return sleep(500);
  });
  await acquired.promise;
  const run = doctorRun(root, ["--commit-backlog", "uncommitted backlog"]);
  await sleep(200);
  assert.notEqual(sh(root, "git", "status", "--porcelain", "--", "PLANS.md"), "", "the commit landed while the primary-worktree lock was held");
  assert.doesNotMatch(sh(root, "git", "log", "--format=%s", "-1"), /Commit uncommitted/, "the commit landed while the lock was held");
  await held;
  const ran = await run;
  assert.equal(ran.code, 0, ran.err);
  assert.match(ran.out, /^committed PLANS\.md on main\n\n/);
  assert.equal(sh(root, "git", "status", "--porcelain", "--", "PLANS.md"), "");
});

test("the Audit row's Commit backlog button claim: a single click posts the same commit and re-runs the checks", async () => {
  const posts: Array<{ path: string; body: unknown }> = [];
  let doctorFetches = 0;
  const { commitBacklogClick } = healthScope({
    getJson: async () => {
      doctorFetches++;
      return { checks: [] };
    },
    postJson: async (p: string, body: unknown) => {
      posts.push({ path: p, body });
      return { ok: true, message: "committed PLANS.md on main" };
    },
    showFlash: () => {},
  });
  // One click, no confirm: the commit is the doctor's own recommended repair and reversible.
  await commitBacklogClick();
  assert.deepEqual(posts, [{ path: "/api/doctor-commit-backlog", body: {} }]);
  assert.equal(doctorFetches, 1, "the card did not re-run its checks after the commit");
});

// --- --resync-install ---

test("the Audit row's resyncInstall claim: attempted, ok, packages, durationMs and pinned — under the merge lock", async () => {
  const root = makeRepo();
  fs.mkdirSync(path.join(root, ".tumwater"), { recursive: true });
  // A lockfile pinning a@1.0.0 with nothing installed: the drift the re-sync must clear.
  fs.writeFileSync(
    path.join(root, "package-lock.json"),
    JSON.stringify({ lockfileVersion: 3, packages: { "": { name: "proj", dependencies: { a: "1.0.0" } }, "node_modules/a": { version: "1.0.0" } } }),
  );
  let ran = false;
  const install = async (): Promise<{ ok: boolean }> => {
    ran = true;
    fs.mkdirSync(path.join(root, "node_modules", "a"), { recursive: true });
    fs.writeFileSync(path.join(root, "node_modules", "a", "package.json"), JSON.stringify({ name: "a", version: "1.0.0" }));
    return { ok: true };
  };
  // Hold the merge lock; the re-sync must not run the install until it is released, so a merge
  // and the operator never run two root installs at once.
  const acquired = deferred();
  const held = withLock(mergeLockDir(root), () => {
    acquired.resolve();
    return sleep(400);
  });
  await acquired.promise;
  const resync = resyncRootInstall(root, install);
  await sleep(100);
  assert.equal(ran, false, "the install ran while the merge lock was held");
  await held;
  const report = await resync;
  assert.equal(ran, true, "the install never ran");
  assert.equal(report.attempted, true);
  assert.equal(report.ok, true);
  assert.deepEqual(report.packages, ["a"]);
  assert.equal(report.pinned, true);
  assert.ok(typeof report.durationMs === "number" && report.durationMs >= 0, `durationMs is not a wall-clock number: ${String(report.durationMs)}`);
  assert.ok(!("detail" in report), "a successful re-sync carries no detail");
});

test("the Audit row's resyncInstall detail claim: a failed re-sync carries its detail, and the outcome line names it", async () => {
  const root = makeRepo();
  fs.mkdirSync(path.join(root, ".tumwater"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "package-lock.json"),
    JSON.stringify({ lockfileVersion: 3, packages: { "": { name: "proj", dependencies: { a: "1.0.0" } }, "node_modules/a": { version: "1.0.0" } } }),
  );
  const report = await resyncRootInstall(root, async () => ({ ok: false, detail: "npm install exited 1: boom" }));
  assert.equal(report.attempted, true);
  assert.equal(report.ok, false);
  assert.deepEqual(report.packages, ["a"]);
  assert.equal(report.pinned, true);
  assert.equal(report.detail, "npm install exited 1: boom");
  // The printed outcome names the failure's detail — the line the flag prints before the report.
  assert.deepEqual(rootInstallResyncLines(report), ["the root install re-sync failed: npm install exited 1: boom"]);
});

test("the Audit row's --resync-install claim: the re-sync runs before the report and --json carries the field", async () => {
  // A fake `npm` that resolves the seeded drift, so the run exercises the attempted-true path
  // in-process; the real registry is never reached.
  const bins = tmpdir("doctor-resync-bins-");
  writeScript(
    path.join(bins, "npm"),
    `mkdir -p node_modules/a\nprintf '{"name":"a","version":"1.0.0"}' > node_modules/a/package.json\nexit 0`,
  );
  const seed = (): string => {
    const root = makeRepo();
    fs.mkdirSync(path.join(root, ".tumwater"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "package-lock.json"),
      JSON.stringify({ lockfileVersion: 3, packages: { "": { name: "proj", dependencies: { a: "1.0.0" } }, "node_modules/a": { version: "1.0.0" } } }),
    );
    return root;
  };
  const restore = pathPrepend(bins);
  try {
    const ran = await doctorRun(seed(), ["--resync-install", "root install"]);
    assert.equal(ran.code, 0, ran.err);
    assert.match(ran.out, /^re-synced the root install \(a\) in .+\n\n/);
    assert.ok(ran.out.indexOf("re-synced the root install") < ran.out.indexOf("tumwater doctor — "), "the outcome did not print before the report");
    assert.equal(rowFor(ran.out, "root install").level, "ok");
    const json = await doctorRun(seed(), ["--resync-install", "root install", "--json"]);
    const doc = JSON.parse(json.out) as { resyncInstall: { attempted: boolean; ok: boolean; packages: string[]; durationMs: number; pinned: boolean } };
    assert.equal(doc.resyncInstall.attempted, true);
    assert.equal(doc.resyncInstall.ok, true);
    assert.deepEqual(doc.resyncInstall.packages, ["a"]);
    assert.equal(doc.resyncInstall.pinned, true);
    assert.ok(typeof doc.resyncInstall.durationMs === "number" && doc.resyncInstall.durationMs >= 0);
    // Without the flag the field is absent.
    const plain = JSON.parse((await doctorRun(seed(), ["root install", "--json"])).out) as Record<string, unknown>;
    assert.ok(!("resyncInstall" in plain));
  } finally {
    restore();
  }
});

// --- --drop-broken-pins ---

test("the Audit row's --drop-broken-pins claim: the pins row names the manual drop the flag performs, and the flag drops each gone-commit pin", async () => {
  const seed = (): string => {
    const root = makeRepo();
    writeFileDeep(path.join(root, ".git", "refs", "tumwater", "merge", "broken"), `${"2".repeat(40)}\n`);
    return root;
  };
  // The row the doc says names the manual command: its fail detail carries the
  // `git update-ref -d` the flag automates, and the work-the-pin-named-is-lost safety note.
  const listed = await doctorRun(seed(), ["tumwater pins"]);
  assert.equal(listed.exitCode, 1, "a broken pin must fail the row");
  const row = checkRow(listed.out, "tumwater pins");
  assert.equal(row.level, "fail");
  assert.match(row.detail, /refs\/tumwater\/merge\/broken names 22222222, which is gone/);
  assert.match(row.detail, /`git update-ref -d <ref>` drops each \(the work it pinned is already lost\)/);
  // The flag: the drop line before the report, the ref gone, the row re-reads ok.
  const root = seed();
  const ran = await doctorRun(root, ["--drop-broken-pins", "tumwater pins"]);
  assert.equal(ran.code, 0, ran.err);
  assert.match(ran.out, /^1 dropped broken pin: refs\/tumwater\/merge\/broken names 22222222\n\n/);
  assert.ok(ran.out.indexOf("1 dropped broken pin") < ran.out.indexOf("tumwater doctor — "), "the drop line did not print before the report");
  assert.equal(fs.existsSync(path.join(root, ".git", "refs", "tumwater", "merge", "broken")), false, "the broken pin's ref is gone");
  assert.equal(rowFor(ran.out, "tumwater pins").level, "ok");
  // The json field: the dropped and failed { ref, sha } lists, the sha the seed wrote.
  const json = await doctorRun(seed(), ["--drop-broken-pins", "tumwater pins", "--json"]);
  const doc = JSON.parse(json.out) as { brokenPinDrop: { dropped: { ref: string; sha: string }[]; failed: { ref: string; reason: string }[] } };
  assert.deepEqual(doc.brokenPinDrop, {
    dropped: [{ ref: "refs/tumwater/merge/broken", sha: "2".repeat(40) }],
    failed: [],
  });
});

test("the Audit row's Drop broken pins button claim: a confirming second click posts the same drop", async () => {
  let armed = false;
  const posts: string[] = [];
  const button = { textContent: "" };
  const { dropBrokenPinsClick, paintDropButton } = healthScope({
    confirmSlot: () => ({
      armed: () => armed,
      arm: () => {
        armed = true;
      },
      disarm: () => {
        armed = false;
      },
    }),
    document: { querySelector: () => button },
    getJson: async () => ({ checks: [] }),
    postJson: async (p: string) => {
      posts.push(p);
      return { ok: true, message: "1 dropped broken pin: refs/tumwater/merge/broken names 22222222" };
    },
    showFlash: () => {},
  });
  await dropBrokenPinsClick();
  assert.deepEqual(posts, [], "the first click must only arm");
  paintDropButton();
  assert.equal(button.textContent, "Confirm drop");
  await dropBrokenPinsClick();
  assert.deepEqual(posts, ["/api/doctor-drop-broken-pins"]);
  assert.equal(button.textContent, "Drop broken pins");
});

// --- --retire-leftovers ---

test("the Audit row's --retire-leftovers claim: retires the row's retirable roles through the retireRole core, never forcing, and a rail-refused role stays exactly as it was", async () => {
  const seed = (): string => {
    const root = makeRepo();
    // The unmerged-work branch first: seedCommit's `git add -A` would otherwise commit the
    // config on it, and the checkout back to main would delete the file the reap reads.
    sh(root, "git", "checkout", "-b", "tumwater/bugfix");
    seedCommit(root, "leftover.txt", "work\n", "unmerged work");
    sh(root, "git", "checkout", "main");
    writeConfig(root, { roles: { feature: { enabled: false }, bugfix: { enabled: false } } });
    sh(root, "git", "branch", "tumwater/feature");
    return root;
  };
  const root = seed();
  const ran = await doctorRun(root, ["--retire-leftovers", "leftover role branches"]);
  assert.equal(ran.code, 0, ran.err);
  assert.match(ran.out, /^retired feature: the branch \(tumwater\/feature\)\n/m);
  assert.match(ran.out, /^failed to retire bugfix: .*unmerged commit.*--force.*\n/m);
  assert.ok(ran.out.indexOf("retired feature:") < ran.out.indexOf("tumwater doctor — "), "the retire lines did not print before the report");
  // The clean role's branch is gone; the refused role's branch and its unmerged commit stay.
  assert.equal(sh(root, "git", "branch").includes("tumwater/feature"), false, "the retirable role's branch stayed");
  assert.equal(sh(root, "git", "branch").includes("tumwater/bugfix"), true, "the rail-refused role's branch was removed");
  assert.equal(sh(root, "git", "log", "--format=%s", "-1", "tumwater/bugfix"), "unmerged work", "the refused role's unmerged work was touched");
  // The json field: retired role/removed artifacts, failed role/reason for the rail refusal.
  const json = await doctorRun(seed(), ["--retire-leftovers", "leftover role branches", "--json"]);
  const doc = JSON.parse(json.out) as {
    leftoverRetire: { retired: { role: string; removed: string[] }[]; failed: { role: string; reason: string }[] };
  };
  assert.deepEqual(doc.leftoverRetire.retired, [{ role: "feature", removed: ["branch"] }]);
  assert.equal(doc.leftoverRetire.failed.length, 1);
  assert.equal(doc.leftoverRetire.failed[0]!.role, "bugfix");
  assert.match(doc.leftoverRetire.failed[0]!.reason, /unmerged commit/);
  assert.match(doc.leftoverRetire.failed[0]!.reason, /--force/);
});

test("the Audit row's Retire leftovers button claim: a confirming second click posts the same reap", async () => {
  let armed = false;
  const posts: string[] = [];
  const button = { textContent: "" };
  const { retireLeftoversClick, paintRetireLeftoversButton } = healthScope({
    confirmSlot: () => ({
      armed: () => armed,
      arm: () => {
        armed = true;
      },
      disarm: () => {
        armed = false;
      },
    }),
    document: { querySelector: () => button },
    getJson: async () => ({ checks: [] }),
    postJson: async (p: string) => {
      posts.push(p);
      return { ok: true, message: "retired feature: the branch (tumwater/feature)" };
    },
    showFlash: () => {},
  });
  await retireLeftoversClick();
  assert.deepEqual(posts, [], "the first click must only arm");
  paintRetireLeftoversButton();
  assert.equal(button.textContent, "Confirm retire");
  await retireLeftoversClick();
  assert.deepEqual(posts, ["/api/doctor-retire-leftovers"]);
  assert.equal(button.textContent, "Retire leftovers");
});

test("the Audit row's Kill orphans button claim: a confirming second click posts the same kill", async () => {
  let armed = false;
  const posts: string[] = [];
  const button = { textContent: "" };
  const { killOrphansClick, paintKillButton } = healthScope({
    confirmSlot: () => ({
      armed: () => armed,
      arm: () => {
        armed = true;
      },
      disarm: () => {
        armed = false;
      },
    }),
    document: { querySelector: () => button },
    getJson: async () => ({ checks: [] }),
    postJson: async (p: string) => {
      posts.push(p);
      return { ok: true, message: "no orphaned processes to kill" };
    },
    showFlash: () => {},
  });
  await killOrphansClick();
  assert.deepEqual(posts, [], "the first click must only arm");
  paintKillButton();
  assert.equal(button.textContent, "Confirm kill");
  await killOrphansClick();
  assert.deepEqual(posts, ["/api/kill-orphans"]);
  assert.equal(button.textContent, "Kill orphans");
});

// --- --problems ---

test("the Audit row's --problems claim: only the warn and fail rows, the hidden-ok count, the same verdict and exit code, and the json filter", async () => {
  const root = readyRepo();
  // A floor no host meets fails the disk row; the dirty PLANS.md warns the backlog row; the
  // pause row stays ok — one row of each level to filter.
  writeConfig(root, { diskHoldGB: 100_000, diskReclaimGB: 0 });
  seedCommit(root, "PLANS.md", "# Plans\n", "plans");
  fs.appendFileSync(path.join(root, "PLANS.md"), "edit\n");
  const checks = ["disk space", "uncommitted backlog", "pause"];
  const full = await doctorRun(root, checks);
  const prob = await doctorRun(root, [...checks, "--problems"]);
  assert.equal(prob.code, 0, prob.err);
  // Only the warn and fail rows print, and the hidden-ok count names what they cut.
  assert.equal(rowFor(prob.out, "disk space").level, "fail");
  assert.equal(rowFor(prob.out, "uncommitted backlog").level, "warn");
  assert.doesNotMatch(prob.out, /not paused/, "the ok row printed anyway");
  assert.match(prob.out, /1 ok check hidden — run tumwater doctor for the full report/);
  // The same verdict and the same exit code as the full form (the fail row fails both).
  const verdictOf = (out: string): string => out.trimEnd().split("\n").at(-1)!;
  assert.equal(verdictOf(prob.out), verdictOf(full.out), "the two forms disagree on the verdict");
  assert.equal(prob.exitCode, full.exitCode);
  assert.equal(prob.exitCode, 1, "a fail row must exit 1 in both forms");
  // The --json checks array holds only those rows, with the same header and verdict.
  const fullJson = JSON.parse((await doctorRun(root, [...checks, "--json"])).out) as {
    header: string;
    checks: { name: string; level: string; detail: string }[];
    verdict: string;
  };
  const probJson = JSON.parse((await doctorRun(root, [...checks, "--problems", "--json"])).out) as {
    header: string;
    checks: { name: string; level: string; detail: string }[];
    verdict: string;
  };
  assert.deepEqual(probJson.checks, fullJson.checks.filter((c) => c.level !== "ok"));
  assert.equal(probJson.header, fullJson.header);
  assert.equal(probJson.verdict, fullJson.verdict);
});

// --- -f/--follow ---

test("the Audit row's -f/--follow claim: it repaints the named checks' report until the parent exits, rerunning them each frame", async () => {
  const root = makeRepo();
  seedCommit(root, "PLANS.md", "# Plans\n", "plans");
  fs.appendFileSync(path.join(root, "PLANS.md"), "edit\n");
  // The parent-death seam: the fake parent starts at the supervisor pid the harness handed
  // down (a fixed value fires the death watch at once) and flips away to end the follow.
  let parent = expectedSupervisorPid() ?? 4242;
  const cap = captureStdout();
  let failure: unknown = null;
  const promise = cmdDoctor(root, ["uncommitted backlog", "pause", "--problems", "-f"], followSeams(() => parent)).catch((e: unknown) => {
    failure = e;
  });
  try {
    let out = cap.out();
    for (let i = 0; i < 600 && !out.includes("uncommitted changes"); i++) {
      await sleep(10);
      out = cap.out();
    }
    // The first frame: the problems form of the named checks — the warn row, the hidden-ok
    // count, and no ok row.
    assert.match(cap.out(), /warn\s+uncommitted backlog/, "the first follow frame never painted");
    assert.match(cap.out(), /1 ok check hidden/);
    assert.doesNotMatch(cap.out(), /not paused/, "the follow printed an ok row under --problems");
    // Clean the file between frames: the next repaint must re-run the checks and drop the
    // stale warn row — the follow reruns, it does not replay. Wait for that contract, not for
    // any repaint: the frame whose check was already in flight when the checkout landed still
    // answers what it read and can paint the stale row once more, and latching on the first
    // change lands on exactly that stale frame when git reads run long (a loaded host).
    sh(root, "git", "checkout", "--", "PLANS.md");
    const lastFrameOf = (out: string): string => out.slice(out.lastIndexOf("tumwater doctor — "));
    const before = cap.out();
    let after = before;
    for (let i = 0; i < 600; i++) {
      await sleep(10);
      after = cap.out();
      if (after !== before && !lastFrameOf(after).includes("uncommitted changes")) break;
    }
    assert.notEqual(after, before, "the follow never repainted after the state changed");
    const lastFrame = lastFrameOf(after);
    assert.doesNotMatch(lastFrame, /uncommitted changes/, "the repainted frame still shows the stale warn row");
    assert.match(lastFrame, /2 ok checks hidden/);
    // The parent is gone: the death watch clears the repaint interval and the follow ends.
    parent = (expectedSupervisorPid() ?? 4242) + 1;
    await promise;
    if (failure !== null) throw failure;
  } finally {
    parent = (expectedSupervisorPid() ?? 4242) + 1;
    await promise;
    cap.restore();
  }
});

test("the Audit row's follow refusal claim: --json and every repair flag fail read-only before any frame", async () => {
  const root = readyRepo();
  const json = await doctorRun(root, ["-f", "--json"]);
  assert.equal(json.code, 1);
  assert.match(json.err, /doctor --json prints one document/);
  assert.equal(json.out, "", "a refused shape printed a frame");
  for (const flag of ["--kill-orphans", "--commit-backlog", "--resync-install", "--drop-broken-pins", "--retire-leftovers"]) {
    const ran = await doctorRun(root, ["-f", flag]);
    assert.equal(ran.code, 1, `${flag} must fail the follow`);
    assert.match(ran.err, new RegExp(`-f/--follow repaints the report read-only; ${flag} repairs — drop one of them`), `${flag} is not named in the refusal`);
    assert.equal(ran.out, "", `${flag} printed a frame before its refusal`);
  }
});

// --- the dashboard's Settings view ---

test("the Audit row's Settings-view claim: the Health card fetches /api/doctor, the route serves the doctor report, and the repair endpoints are routed", async () => {
  const root = readyRepo();
  // The client: fetchDoctor GETs /api/doctor and paints the report's rows.
  const paths: string[] = [];
  const els: Record<string, { innerHTML: string; dataset: Record<string, string> }> = {};
  const seeded = {
    header: "tumwater doctor — not running",
    checks: [{ name: "pause", level: "ok", detail: "not paused" }],
    verdict: "ready to run",
  };
  const { fetchDoctor } = healthScope({
    getJson: async (p: string) => {
      paths.push(p);
      return seeded;
    },
    $: (id: string) => (els[id] ??= { innerHTML: "", dataset: {} }),
  });
  await fetchDoctor();
  assert.deepEqual(paths, ["/api/doctor"], "the Health card fetched another endpoint");
  assert.match(els.doctorbody!.innerHTML, /tumwater doctor — not running/);
  assert.match(els.doctorbody!.innerHTML, /<strong>pause<\/strong>/);
  assert.match(els.doctorbody!.innerHTML, /ready to run/);
  // The server: handleDoctor answers the run's DoctorReport as one JSON document — the same
  // shape `tumwater doctor --json` prints (its `run` seam stands in for the host probes).
  const report = { header: "h", checks: [], routing: [], verdict: "v" };
  const { captured, data } = await captureJson((res) => handleDoctor(res, root, async () => report));
  assert.equal(captured.status, 200);
  assert.deepEqual(data, report);
  // The route table serves the card's fetch and the five repair endpoints the buttons post.
  const routes = buildGuiRoutes(root, null);
  for (const key of [
    "GET /api/doctor",
    "POST /api/kill-orphans",
    "POST /api/doctor-drop-broken-pins",
    "POST /api/doctor-commit-backlog",
    "POST /api/doctor-resync-install",
    "POST /api/doctor-retire-leftovers",
  ])
    assert.equal(typeof routes[key], "function", `${key} is no longer routed`);
});
