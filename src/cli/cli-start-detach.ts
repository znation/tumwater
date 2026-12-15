/** `tumwater start --detach`'s implementation: the detached-launch half of the start command,
 * split out of cli-start.ts, which keeps the start command's own gates, invocation parsing, and
 * supervisor dispatch. Spawning the background child, appending to the start log (rotated past
 * its ceiling), waiting for the team to read `running`, and rendering the outcome all live here;
 * `cmdStart`'s --detach branch calls `reportDetachedStart`, and the ACP session's /start calls
 * `startTeamDetached` in-process and renders the outcome itself. */
import fs from "node:fs";
import path from "node:path";
import { spawn, type SpawnOptions } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ensureParentDir } from "../files/files.js";
import { startLogPath } from "../paths.js";
import { fail, say, sayJson } from "../terminal.js";
import { errorFirstLine, nonEmptyLines } from "../text/text.js";
import { GUI_TOKEN_ENV } from "./cli-args.js";
import { teamLiveness } from "../team/team-liveness.js";
import { SUPERVISED_ENV, SUPERVISOR_PID_ENV } from "../process/supervisor.js";

/** How long a detached launch waits for the team to read `running` before calling the launch
 * failed: a cold team start runs the startup gate, takes the lease, spawns its generation, and
 * writes orchestrator.json — anything slower is a launch worth reporting with the log's tail. */
const DETACH_READY_TIMEOUT_MS = 60_000;

/** The detached start log's rotate ceiling: past it the log moves to start.log.1 (replacing the
 * previous archive) and a fresh log begins, so one long-lived checkout's log cannot grow without
 * bound. */
const DETACH_LOG_MAX_BYTES = 16 * 1024 * 1024;

/** The log tail a failed launch prints (and hands part 4's session for its first message). */
const DETACH_TAIL_LINES = 20;

/** The subset of a spawned child the launch wait uses: `node:child_process`'s ChildProcess
 * satisfies it, and the test drives a fake through it. */
interface DetachChild {
  once(event: "exit", listener: (code: number | null, signal: NodeJS.Signals | null) => void): unknown;
  once(event: "error", listener: (err: Error) => void): unknown;
  unref(): void;
  readonly pid?: number;
}

/** A spawner returning a DetachChild; the default wraps `node:child_process.spawn` (whose
 * overloads do not assign to this shape directly), and the test drives a fake through it. */
export type DetachSpawn = (
  command: string,
  args: string[],
  options: SpawnOptions,
) => DetachChild;

/** The CLI entry the detached child re-runs: this module's own ../cli.js (dist/src/cli.js once
 * built), derived from the module URL rather than process.argv[1] — a part-4 caller of
 * startTeamDetached runs inside a process whose argv[1] is not the CLI at all. */
const CLI_ENTRY = fileURLToPath(new URL("../cli.js", import.meta.url));

/** What a detached launch decided: `started` with the background team's pid, or `failed` with
 * the log's tail and the one-line reason. `log` is the absolute start-log path; part 4 (the ACP
 * session's /start) calls startTeamDetached in-process and renders the outcome itself. */
export interface DetachedStartOutcome {
  status: "started" | "failed";
  /** The background team's supervisor pid (the launcher's child), when it started. */
  pid?: number;
  log: string;
  /** The log's last lines when it failed — the evidence for why. */
  tail?: string;
  /** The one-line failure reason ("the child exited (code N)", "the team could not be spawned
   * (…)", "no running team after N s"). */
  reason?: string;
}

/** Move the start log aside when it has grown past the rotate ceiling (start.log.1 replaces the
 * previous archive; a fresh log then begins). Best-effort: a failed rotate never blocks a
 * launch. */
function rotateStartLog(log: string): void {
  try {
    if (fs.statSync(log).size > DETACH_LOG_MAX_BYTES) {
      fs.renameSync(log, `${log}.1`);
      // The rotated copy carries the same token-bearing banner as the live log, and a rename
      // keeps the old mode: heal a permission an earlier launch left world-readable, as the
      // live log's chmod in startTeamDetached does for the file that replaces it.
      fs.chmodSync(`${log}.1`, 0o600);
    }
  } catch {
    // No log yet (nothing to rotate) or an unusable one: the append below reports any real problem.
  }
}

/** The log's last DETACH_TAIL_LINES lines, or a placeholder when it cannot be read. */
function logTail(log: string): string {
  try {
    const lines = nonEmptyLines(fs.readFileSync(log, "utf8"));
    return lines.slice(-DETACH_TAIL_LINES).join("\n");
  } catch {
    return "(the start log could not be read)";
  }
}

/** Launch `tumwater start` in the background: spawn this same CLI with the flags minus --detach,
 * detached from the launcher's process group, its stdout+stderr appended to .tumwater/log/start.log
 * (a dated header line per launch, rotated past the ceiling), the supervised markers stripped from
 * its environment so it takes the supervisor path, and --token's value moved off the child's argv
 * onto the dashboard token env var. Then wait up to DETACH_READY_TIMEOUT_MS for teamLiveness to
 * read `running` — or fail at once when the child exits first or the spawn itself never starts,
 * with the log's tail. Exported so the ACP session's /start (part 4) can call it in-process;
 * `cmdStart`'s --detach branch renders the outcome. */
export async function startTeamDetached(
  root: string,
  flags: string[],
  spawnImpl: DetachSpawn = (command, args, options) => spawn(command, args, options),
): Promise<DetachedStartOutcome> {
  const log = startLogPath(root);
  ensureParentDir(log);
  rotateStartLog(log);
  // The launcher consumes --detach (its own mode) and --json (its acknowledgement): the child
  // is a plain `start` — the same flags minus both, so the child's own --json gate (valid only
  // with --once/--for) cannot refuse the launch the operator just asked for.
  const childFlags = flags.filter((f) => f !== "--detach" && f !== "--json");
  const env: NodeJS.ProcessEnv = { ...process.env };
  // The markers a supervised generation carries must not ride into the background team: without
  // them the child takes the supervisor path (spawns its own generation and holds the lease).
  delete env[SUPERVISED_ENV];
  delete env[SUPERVISOR_PID_ENV];
  // The token rides the env, never the child's argv: the OS process table is world-readable and
  // the background team is long-lived (the same rule handleTokenFlag applies to this process).
  const tokenAt = childFlags.indexOf("--token");
  if (tokenAt >= 0) {
    env[GUI_TOKEN_ENV] = childFlags[tokenAt + 1] ?? "";
    childFlags.splice(tokenAt, 2);
  }
  const fd = fs.openSync(log, "a");
  try {
    // The dashboard child inherits this log as its stdout and prints its gate-token banner URL
    // (`?token=<secret>`) to it, so the log can carry a secret: keep it owner-only. openSync's
    // mode applies only on creation, so chmod also heals a log an earlier launch left
    // world-readable. The owner reads it back through `tumwater logs --start-log`.
    fs.chmodSync(log, 0o600);
    fs.writeSync(fd, `\n--- ${new Date().toISOString()} tumwater start --detach (launcher pid ${process.pid}) ---\n`);
    const child = spawnImpl(process.execPath, [CLI_ENTRY, "start", ...childFlags], {
      cwd: root,
      detached: true, // its own process group: the launcher's group death cannot reach the team
      stdio: ["ignore", fd, fd], // stdin ignored; the team's output appends to the log
      env,
    });
    let exited: { code: number | null; signal: string | null } | undefined;
    child.once("exit", (code, signal) => {
      exited = { code, signal };
    });
    // A spawn that never started (ENOENT on the entry, EACCES, EMFILE/EAGAIN under resource
    // pressure) emits "error" and never "exit": with no listener Node throws the error uncaught
    // and takes the launcher — or the ACP session process — down on a stack trace instead of the
    // failed-launch outcome. Capture it; the wait loop below answers with the same failed result
    // an exit gives, naming the error.
    let spawnError: Error | undefined;
    child.once("error", (err) => {
      spawnError = err;
    });
    child.unref(); // the launcher must not wait on the child's stdio or event loop
    const deadline = Date.now() + DETACH_READY_TIMEOUT_MS;
    for (;;) {
      if (spawnError !== undefined)
        return {
          status: "failed",
          log,
          tail: logTail(log),
          reason: `the team could not be spawned (${errorFirstLine(spawnError)})`,
        };
      if (exited !== undefined)
        return {
          status: "failed",
          log,
          tail: logTail(log),
          reason: exited.signal !== null ? `the child exited on signal ${exited.signal}` : `the child exited (code ${exited.code})`,
        };
      if (teamLiveness(root).state === "running") return { status: "started", pid: child.pid, log };
      if (Date.now() >= deadline)
        return { status: "failed", log, tail: logTail(log), reason: `no running team after ${DETACH_READY_TIMEOUT_MS / 1000} s` };
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  } finally {
    fs.closeSync(fd);
  }
}

/** Render a detached launch's outcome on the terminal: --json prints the one acknowledgement
 * object (the human tail prose would break the document's stdout), the prose path prints the
 * started line or the log's tail. A failed launch exits 1 on both paths, through fail()'s one
 * failure exit. */
export async function reportDetachedStart(root: string, args: string[], json: boolean): Promise<void> {
  const outcome = await startTeamDetached(root, args);
  if (json) {
    const doc: { command: string; status: "started" | "failed"; pid?: number; log: string } = {
      command: "start",
      status: outcome.status,
      log: outcome.log,
    };
    if (outcome.pid !== undefined) doc.pid = outcome.pid;
    sayJson(doc);
    if (outcome.status === "failed") fail(outcome.reason ?? "the background team did not start");
    return;
  }
  if (outcome.status === "started") {
    say(`team started in the background (pid ${outcome.pid}); output in ${path.relative(root, outcome.log)} — follow it with \`tumwater logs --start-log -f\``);
    return;
  }
  say(outcome.tail ?? "");
  fail(`${outcome.reason ?? "the background team did not start"} — the last ${DETACH_TAIL_LINES} lines of ${path.relative(root, outcome.log)} are above`);
}
