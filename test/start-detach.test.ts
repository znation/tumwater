import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { EventEmitter } from "node:events";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { initProject } from "../src/init/init.js";
import { defaultConfig } from "../src/config/config.js";
import { readTeamLease, teamLiveness } from "../src/team/team-liveness.js";
import { orchestratorStatePath, startLogPath } from "../src/paths.js";
import { startTeamDetached, type DetachSpawn, type DetachedStartOutcome } from "../src/cli/cli-start-detach.js";
import { HELP } from "../src/cli/cli-help-text.js";
import { eventsOfType } from "./fixtures/log-fixtures.js";
import { makeRepo, tmpdir, writeConfig } from "./fixtures/repo-fixtures.js";
import { onlyCleanRole } from "./helpers/start-live-harness.js";
import { withIdlePi, withPi } from "./fakes/fake-pi.js";
import { cli } from "./helpers/cli-harness.js";
import { waitFor } from "./helpers/wait.js";
import { helpTopic } from "../src/cli/cli-help.js";
import { oneLine } from "./helpers/oracles.js";
import { parseHelpBraceList, type HelpBraceList } from "./helpers/help-brace-lists.js";
import { assertFieldListDrift } from "./helpers/field-list-drift.js";

// `tumwater start --detach` (Paseo ACP part 2b): the launcher spawns the team in the background
// (output appended to .tumwater/log/start.log), exits once teamLiveness reads running, and the
// team outlives it until `tumwater stop`. The flag's guards (unknown-arg gate, rival refusals)
// live with the rest of start's; this file pins the launch, the wait, the log, and the cleanup.

const execFileAsync = promisify(execFile);

/** A config with every role disabled: the child team refuses at its own gate, the fast failure
 * path startTeamDetached's exit watch reports. */
function allRolesDisabled(repo: string): void {
  const cfg = defaultConfig();
  for (const role of Object.values(cfg.roles)) role.enabled = false;
  writeConfig(repo, cfg);
}

/** The start topic's --json brace list one clause carries: all three lists parsed with the
 * keys-only family's annotation-aware parser — loud on a count other than three, so a stanza
 * rewording that breaks the extraction fails here, never passing silently — and the clause's
 * own list taken as the first {…} span at or after its anchor, so a list that moved across
 * clauses is never mistaken for this document's. helpTopic("run") is helpTopic("start")
 * (test/help.test.ts pins the alias), so the `run`-invoked siblings measure the same topic. */
function startClauseList(anchor: string): HelpBraceList {
  const topic = oneLine(helpTopic("start")!);
  const lists = [...topic.matchAll(/\{([^{}]*)\}/g)];
  assert.ok(
    lists.length === 3,
    `help start carries ${lists.length} brace lists, expected exactly three`,
  );
  const from = topic.indexOf(anchor);
  assert.ok(from !== -1, `the start topic no longer carries its "${anchor}" clause`);
  const match = /\{([^{}]*)\}/.exec(topic.slice(from));
  assert.ok(match, `the "${anchor}" clause carries no brace list`);
  return parseHelpBraceList(match[1]!);
}

/** The process group of `pid` (ps -o pgid=), trimmed. */
async function pgidOf(pid: number): Promise<string> {
  const { stdout } = await execFileAsync("ps", ["-o", "pgid=", "-p", String(pid)]);
  return stdout.trim();
}

/** Wait until the detached team is fully down: the lease gone and orchestrator.json removed. */
async function awaitTeamDown(repo: string): Promise<void> {
  await waitFor(
    () => readTeamLease(repo) === null && !fs.existsSync(orchestratorStatePath(repo)),
    "the lease and orchestrator.json to be removed",
    30_000,
  );
}

test("start --detach exits 0, the team outlives the launcher, and stop cleans up", async () => {
  const repo = makeRepo();
  await initProject(repo, "detach happy path");
  onlyCleanRole(repo);
  await withIdlePi(async () => {
    const launchedAt = Date.now();
    const r = await cli(repo, "start", "--detach");
    assert.equal(r.code, 0, `exit 0 (stderr: ${r.stderr})`);
    assert.match(
      r.stdout,
      /team started in the background \(pid \d+\); output in \.tumwater\/log\/start\.log — follow it with `tumwater logs --start-log -f`/,
      `the started line: ${r.stdout}`,
    );

    // The team is the supervisor the launcher spawned: it leads its own process group (detached
    // spawn), so the launcher's group death cannot reach it, and it holds the lease.
    const lease = readTeamLease(repo);
    assert.ok(lease !== null, "the detached team took the team lease");
    assert.equal(fs.realpathSync(lease.root), fs.realpathSync(repo));
    assert.equal(lease.branch, "main");
    assert.equal(await pgidOf(lease.supervisorPid), String(lease.supervisorPid),
      "the team leads its own process group, not the launcher's");

    // The team is live: an event was logged after the launch, and the log carries the launch's
    // dated header.
    await waitFor(
      () => eventsOfType(repo, "orchestrator_start").some((e) => e.ts >= launchedAt),
      "an orchestrator_start event after the launch",
    );
    const log = startLogPath(repo);
    assert.match(fs.readFileSync(log, "utf8"), /--- .+ tumwater start --detach \(launcher pid \d+\) ---/);

    // The start log grows with the team's feed: a pause logs an event the background team's
    // stdout prints into the log.
    const sizeBefore = fs.statSync(log).size;
    const paused = await cli(repo, "pause");
    assert.equal(paused.code, 0, `pause reached the live team (stderr: ${paused.stderr})`);
    await waitFor(() => fs.statSync(log).size > sizeBefore, "the start log to grow after a new event", 30_000);

    // A second launch while the team runs refuses with the liveness wording, before any spawn.
    const again = await cli(repo, "start", "--detach");
    assert.equal(again.code, 1);
    assert.match(again.stderr, /an orchestrator is already running for this repo/);

    // tumwater stop stops it: the lease and orchestrator.json go with it.
    const stopped = await cli(repo, "stop");
    assert.equal(stopped.code, 0, `stop (stderr: ${stopped.stderr})`);
    await awaitTeamDown(repo);
    assert.equal(teamLiveness(repo).state, "down");
  });
});

test("start --detach refuses --once and --role before any launch", async () => {
  const repo = makeRepo();
  await initProject(repo, "detach rivals");
  onlyCleanRole(repo);
  const once = await cli(repo, "start", "--detach", "--once");
  assert.equal(once.code, 1);
  assert.match(once.stderr, /--detach refuses --once/);
  const role = await cli(repo, "start", "--detach", "--role", "clean");
  assert.equal(role.code, 1);
  assert.match(role.stderr, /--detach refuses --role/);
  assert.ok(!fs.existsSync(startLogPath(repo)), "a refused launch writes no start log");
});

test("start --detach --json prints the one acknowledgement object", async () => {
  const repo = makeRepo();
  await initProject(repo, "detach json");
  onlyCleanRole(repo);
  await withIdlePi(async () => {
    const r = await cli(repo, "start", "--detach", "--json");
    assert.equal(r.code, 0, `exit 0 (stderr: ${r.stderr})`);
    const parsed = JSON.parse(r.stdout); // stdout holds exactly the one document
    assert.equal(parsed.command, "start");
    assert.equal(parsed.status, "started");
    assert.equal(typeof parsed.pid, "number");
    assert.equal(parsed.log, fs.realpathSync(startLogPath(repo)), "the log path (realpathed: the CLI resolves its root through realpath)");
    // The keys-only family's drift check for the ack: the --detach clause's brace list
    // deepEquales the started ack's keys in the emitter's insertion order — pid rides the
    // list's conditional annotation, the only conditional key the three documents carry.
    const ackList = startClauseList("--detach launches the team in the background");
    assert.deepEqual(ackList.conditional, ["pid"], "pid is the ack list's only conditional key");
    assertFieldListDrift(
      "help start's --detach brace list",
      "a started `start --detach --json` launch's ack keys",
      ackList.keys,
      Object.keys(parsed),
    );
    const stopped = await cli(repo, "stop");
    assert.equal(stopped.code, 0, `stop (stderr: ${stopped.stderr})`);
    await awaitTeamDown(repo);
  });
});

test("startTeamDetached reports a failed launch with the log's tail (the part-4 in-process seam)", async () => {
  const repo = makeRepo();
  await initProject(repo, "detach failure");
  allRolesDisabled(repo);
  await withPi("exit 0", async () => {
    const outcome: DetachedStartOutcome = await startTeamDetached(repo, []);
    assert.equal(outcome.status, "failed");
    assert.match(outcome.reason ?? "", /the child exited \(code \d+\)/);
    assert.match(outcome.tail ?? "", /no roles enabled/);
    assert.equal(outcome.pid, undefined);
  });
});

test("startTeamDetached turns a spawn that never started into a failed launch naming the error", async () => {
  const repo = makeRepo();
  await initProject(repo, "detach spawn error");
  // A spawn that cannot start (ENOENT on the entry, EACCES, EMFILE/EAGAIN under resource
  // pressure) emits "error" and never "exit": with no error listener Node throws the error
  // uncaught and takes the launcher — or the ACP session process — down on a stack trace instead
  // of the failed-launch outcome. The fake spawner drives that event in-process.
  const children: EventEmitter[] = [];
  const spawnImpl: DetachSpawn = () => {
    const child = Object.assign(new EventEmitter(), { unref() {} });
    children.push(child);
    return child;
  };
  const pending = startTeamDetached(repo, [], spawnImpl);
  const child = children[0];
  assert.ok(child !== undefined, "the launch went through the spawn seam");
  child.emit("error", Object.assign(new Error("spawn EMFILE"), { code: "EMFILE" }));
  const outcome = await pending;
  assert.equal(outcome.status, "failed");
  assert.match(outcome.reason ?? "", /the team could not be spawned \(spawn EMFILE\)/);
  assert.equal(outcome.pid, undefined);
  assert.match(outcome.tail ?? "", /tumwater start --detach/, "the failed launch still hands the log's tail");
});

test("startTeamDetached creates the start log owner-only — it can carry the dashboard's token banner", async () => {
  const repo = makeRepo();
  await initProject(repo, "detach log perms");
  allRolesDisabled(repo);
  await withPi("exit 0", async () => {
    await startTeamDetached(repo, []);
  });
  // The detached dashboard child inherits this log as its stdout and `tumwater gui` prints its
  // token-bearing banner URL (`?token=<secret>`) to it, so a world-readable log would hand the
  // dashboard's gate token — the only auth for an --all-interfaces dashboard — to every local
  // user. Owner-only (0600) closes that channel; the operator reads it via `logs --start-log`.
  const mode = fs.statSync(startLogPath(repo)).mode & 0o777;
  assert.equal(mode, 0o600, `the start log is owner-only, got ${mode.toString(8)}`);
});

test("startTeamDetached heals a world-readable rotated start log — the copy carries the token banner too", async () => {
  const repo = makeRepo();
  await initProject(repo, "detach rotate perms");
  allRolesDisabled(repo);
  // A legacy launch left the log world-readable and oversized; rotation renames it into
  // start.log.1 with its old mode, so the token banner it holds would stay readable by every
  // local user unless the rotated copy is healed too.
  const log = startLogPath(repo);
  fs.mkdirSync(path.dirname(log), { recursive: true });
  fs.writeFileSync(log, Buffer.alloc(16 * 1024 * 1024 + 1, 0x61));
  fs.chmodSync(log, 0o644);
  await withPi("exit 0", async () => {
    await startTeamDetached(repo, []);
  });
  assert.ok(fs.existsSync(`${log}.1`), "the oversized log was rotated to start.log.1");
  const mode = fs.statSync(`${log}.1`).mode & 0o777;
  assert.equal(mode, 0o600, `the rotated start log is owner-only, got ${mode.toString(8)}`);
});

test("start --detach reports a failed launch on the --json and prose paths (both exit 1)", async () => {
  const repo = makeRepo();
  await initProject(repo, "detach failure render");
  allRolesDisabled(repo);
  await withPi("exit 0", async () => {
    // The --json path: stdout holds exactly one document — the acknowledgement shape with the
    // failure outcome (no pid, no tail: the prose tail would break the document's stdout) — and
    // the one-line reason goes to stderr through fail()'s exit 1.
    const json = await cli(repo, "start", "--detach", "--json");
    assert.equal(json.code, 1, `--json failed launch exits 1 (stderr: ${json.stderr})`);
    const doc = JSON.parse(json.stdout);
    assert.equal(doc.command, "start");
    assert.equal(doc.status, "failed");
    assert.equal(doc.log, fs.realpathSync(startLogPath(repo)));
    assert.equal("pid" in doc, false, "a failed launch carries no pid");
    assert.equal("tail" in doc, false, "the log's tail stays off the JSON document");
    // The failed arm of the drift check: the list's keys minus the conditional pid deepEqual
    // the failed ack's keys — pid appended unconditionally, or missing from the started arm,
    // reddens the check.
    const ackList = startClauseList("--detach launches the team in the background");
    assertFieldListDrift(
      "help start's --detach brace list",
      "a failed `start --detach --json` launch's ack keys",
      ackList.keys.filter((key) => !ackList.conditional.includes(key)),
      Object.keys(doc),
    );
    assert.match(json.stderr, /the child exited \(code \d+\)/);

    // The prose path: the log's last lines print on stdout, and the failure names the reason and
    // where the tail came from on stderr, through fail()'s exit 1.
    const prose = await cli(repo, "start", "--detach");
    assert.equal(prose.code, 1, `prose failed launch exits 1 (stderr: ${prose.stderr})`);
    assert.match(prose.stdout, /no roles enabled/, "the log's tail prints on stdout");
    assert.match(prose.stderr, /the child exited \(code \d+\) — the last 20 lines of \.tumwater\/log\/start\.log are above/);
  });
});

test("startTeamDetached rotates the start log past the 16 MB ceiling", async () => {
  const repo = makeRepo();
  await initProject(repo, "detach rotation");
  allRolesDisabled(repo);
  const log = startLogPath(repo);
  fs.mkdirSync(path.dirname(log), { recursive: true });
  // An oversized previous log with an identifiable first line, plus a stale archive: the rotate
  // moves the old log to start.log.1, replacing whatever archive stood there (startTeamDetached's
  // doc comment: the log moves aside "replacing the previous archive").
  fs.writeFileSync(log, "OLD LOG BEFORE ROTATION\n");
  fs.truncateSync(log, 17 * 1024 * 1024); // past the 16 * 1024 * 1024 ceiling (sparse)
  fs.writeFileSync(`${log}.1`, "STALE ARCHIVE\n");
  await withPi("exit 0", async () => {
    const outcome: DetachedStartOutcome = await startTeamDetached(repo, []);
    assert.equal(outcome.status, "failed", "the all-disabled child exits before the team runs");
  });
  // The oversized log moved to start.log.1 — the old first line survives, the stale archive
  // does not.
  const archive = fs.readFileSync(`${log}.1`, "utf8");
  assert.ok(archive.startsWith("OLD LOG BEFORE ROTATION"), "the old log's bytes moved to start.log.1");
  assert.ok(!archive.includes("STALE ARCHIVE"), "start.log.1 replaced the previous archive");
  // A fresh log began: the launch header, and nothing of the old log's body.
  const fresh = fs.readFileSync(log, "utf8");
  assert.match(fresh, /--- .+ tumwater start --detach \(launcher pid \d+\) ---/, "a fresh log begins with the launch header");
  assert.ok(!fresh.includes("OLD LOG BEFORE ROTATION"), "the new log holds no bytes of the rotated one");
});

test("start --detach in a linked worktree runs that worktree's team; the main checkout refuses elsewhere", async () => {
  const repo = makeRepo();
  await initProject(repo, "detach worktree main");
  onlyCleanRole(repo);
  const wt = path.join(tmpdir("detach-wt-"), "wt");
  execFileSync("git", ["worktree", "add", "-b", "detach-wt", wt, "main"], { cwd: repo });
  onlyCleanRole(wt);
  await withIdlePi(async () => {
    const r = await cli(wt, "start", "--detach", "--branch", "detach-wt");
    assert.equal(r.code, 0, `exit 0 in the worktree (stderr: ${r.stderr})`);
    const lease = readTeamLease(repo);
    assert.ok(lease !== null, "the worktree's team took the shared lease");
    assert.equal(fs.realpathSync(lease.root), fs.realpathSync(wt), "the lease names the worktree");
    assert.equal(lease.branch, "detach-wt");
    assert.ok(fs.existsSync(orchestratorStatePath(wt)), "the team's state lives under the worktree's .tumwater/");

    // The main checkout's team is this repository's team, running elsewhere: it refuses with the
    // elsewhere sentence, naming the worktree.
    const main = await cli(repo, "start");
    assert.equal(main.code, 1);
    assert.match(main.stderr, new RegExp(`already running in .*${wt.split("/").pop()}`));

    const stopped = await cli(wt, "stop");
    assert.equal(stopped.code, 0, `stop in the worktree (stderr: ${stopped.stderr})`);
    await awaitTeamDown(repo);
  });
});

test("the start stanza lists --detach and docs/cli.md carries its row", () => {
  assert.match(HELP, /tumwater start \[[^\n]*\[--detach\]/, "the start usage line lists [--detach]");
  const doc = fs.readFileSync(fileURLToPath(new URL("../../docs/cli.md", import.meta.url)), "utf8");
  assert.match(doc, /tumwater start --detach/, "docs/cli.md documents --detach");
});
