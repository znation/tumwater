/** CLI binary scaffolding: the one home for running the CLI from tests. Eligible commands run
 * in-process through src/cli.ts's runCli (the CLI as a function — Test CPU part 2/4); everything
 * else spawns the built dist/src/cli.js exactly as before. Split out of the old util.ts
 * grab-bag (now dissolved into repo-fixtures.ts, fake-pi.ts, wait.ts and friends) so the
 * spawn-and-capture machinery (run-to-completion, streaming spawn, exit waits) sits beside
 * itself instead of in a shared grab-bag. */

import { execFile, spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { runCli as runCliInProcess } from "../../src/cli.js";
import { hasFollowFlag } from "../../src/cli/cli-flag-specs.js";
import { SUPERVISED_ENV } from "../../src/process/supervisor.js";
import { childEnv } from "../../src/process/process.js";
import { liveWaitClock, type WaitClock } from "./wait.js";
import { exitWithOwnerEnv } from "../fixtures/victim-fixture.js";

// The in-process path imports src/cli.js directly; the spawn path runs the built
// dist/src/cli.js with cwd set to a temp repo.
export const CLI = fileURLToPath(new URL("../../src/cli.js", import.meta.url));

interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Completion budget for the run-to-completion CLI captures below. Doctor defers its whole
 * report until every check has finished, so under full-suite load a cold CLI start plus its
 * checks can emit no stdout for a long stretch; a tight execFile timeout then kills the child
 * mid-start and hands the test an empty buffered stdout that a JSON.parse/regex reads as a
 * failure (BUGS.md 2026-10-26). This matches the streaming spawnCli waitFor's 60 s cold-CLI-start
 * budget (BUGS.md 2026-09-30) so both capture paths grant the same completion runway. */
export const CLI_COMPLETION_TIMEOUT_MS = 60_000;

/** The PATH this test process started with, captured at import: a test that prepends a fake
 * dir (a fake git, npm or agent shim) mutates process.env.PATH, and the in-process path must
 * not answer from a PATH the child it replaces would not have seen. */
const STARTUP_PATH = process.env.PATH ?? "";

/** The commands the in-process path may run, by args[0]: the read and backlog commands the
 * suite's call sites mostly name (Test CPU part 2/4's allowlist rule — add a command only with
 * a parity case in test/cli-harness-parity.test.ts). Excluded here: `start`/`run`/`tick`/`gui`/
 * `restart`/`stop` (signal handlers, process.exit, token argv scrub), every command part 1/4's
 * docblock lists as changing process-wide state (`notify`, `salvage`, `revert`, `land`,
 * `doctor` — the exitCode writers), and `status` (reads process.stdout.isTTY/columns for its
 * render width). */
const IN_PROCESS_COMMANDS: ReadonlySet<string> = new Set([
  "role",
  "plan",
  "prompt",
  "history",
  "report",
  "logs",
  "bug",
  "questions",
  "issues",
  "reviews",
  "diff",
]);

/** The number of in-process CLI calls this test process has made: the harness test's seam for
 * asserting which path a call took, without spawning a command just to observe it. */
let inProcessCalls = 0;
export function inProcessCallCount(): number {
  return inProcessCalls;
}

/** Whether a cliWithEnv call runs in-process: every part 2/4 guard must hold.
 * `TUMWATER_TEST_CLI=child` sends every call to a spawn, for bisecting a failure that might
 * come from in-process mode. */
export function inProcessEligible(env: NodeJS.ProcessEnv, args: string[]): boolean {
  if (Object.keys(env).length > 0) return false; // an env override merges into the child's env
  // The spawn path strips the supervised marker from the child's env (hermeticity); the
  // in-process path reads the test process's own env, so a marker present here would leak.
  if (SUPERVISED_ENV in process.env) return false;
  if ((process.env.PATH ?? "") !== STARTUP_PATH) return false; // a fake shim sits first on PATH
  if (process.env.TUMWATER_TEST_CLI === "child") return false;
  const command = args[0];
  if (command === undefined || !IN_PROCESS_COMMANDS.has(command)) return false;
  if (args.includes("--edit")) return false; // the --edit forms launch $VISUAL/$EDITOR
  if (answerOpensEditor(args)) return false; // bare `questions answer <n>` launches it too
  if (hasFollowFlag(args)) return false; // a follow form never resolves: it repaints forever
  // A `--file -` reads stdin (fd 0) and memoizes the read for the process: a second in-process
  // call would answer from the first call's prompt, so that form spawns.
  const fileIndex = args.indexOf("--file");
  if (fileIndex >= 0 && args[fileIndex + 1] === "-") return false;
  return true;
}

/** Whether `questions answer`'s argv is the bare editor form: the subcommand, the question's
 * number, and no decision words and no `--file`. This is the only command in the allowlist that
 * opens $VISUAL/$EDITOR without an `--edit` flag, and the in-process path answers from the test
 * process's own env — where the developer's editor leaks in and hangs the suite for the editor
 * timeout instead of reporting "no editor" (main-red 2026-12-06). The spawn path already deletes
 * VISUAL/EDITOR unless the call's own env override names them. */
function answerOpensEditor(args: string[]): boolean {
  if (args[0] !== "questions") return false;
  let i = 1;
  while (i < args.length && args[i]!.startsWith("-")) i += 1; // `--json` may precede the subcommand
  if (args[i] !== "answer") return false;
  if (args.includes("--file")) return false;
  // Tokens that are not flags after the subcommand: the question's number, and any decision
  // words. A single-dash decision word reads as a flag here, which spends one call on a spawn —
  // the safe side of this guard.
  return args.slice(i + 1).filter((arg) => !arg.startsWith("-")).length === 1;
}

/** Run one command in-process through src/cli.ts's runCli, assembling the CliResult from the
 * per-call sink. A command that resolves 0 while io.err holds a failure line swallowed its
 * CliExit sentinel — that fails loudly here instead of handing the test a clean result. */
async function runCliInProcessAndCapture(cwd: string, args: string[]): Promise<CliResult> {
  let stdout = "";
  let stderr = "";
  inProcessCalls += 1;
  const code = await runCliInProcess(args, {
    cwd,
    out: (text) => {
      stdout += text;
    },
    err: (text) => {
      stderr += text;
    },
  });
  if (code === 0 && stderr.split("\n").some((line) => line.startsWith("tumwater: "))) {
    throw new Error(`the in-process CLI resolved ${JSON.stringify(args.join(" "))} with code 0 but wrote a failure line to stderr:\n${stderr}`);
  }
  return { code, stdout, stderr };
}

/** Run the CLI with an explicit env override (merged over process.env). The timeout
 * bounds tests that would otherwise hang if a command regresses to not exiting. An eligible
 * call (empty env, untouched PATH, allowlisted non-follow/non-edit command, TUMWATER_TEST_CLI
 * not "child") runs in-process; everything else spawns the child as before. */
export function cliWithEnv(cwd: string, env: NodeJS.ProcessEnv, args: string[]): Promise<CliResult> {
  if (inProcessEligible(env, args)) return runCliInProcessAndCapture(cwd, args);
  const merged = childEnv(env);
  // Hermeticity: the supervised marker leaks from any tumwater orchestrator into pi's (and
  // this test process') environment; without stripping it, `run` skips its supervisor half.
  delete merged[SUPERVISED_ENV];
  // Likewise a developer's own editor must never open inside the suite: `--edit <n>` launches it.
  for (const name of ["VISUAL", "EDITOR"]) if (!(name in env)) delete merged[name];
  return new Promise((resolve) => {
    execFile(process.execPath, [CLI, ...args], { cwd, env: merged, timeout: CLI_COMPLETION_TIMEOUT_MS }, (err, stdout, stderr) => {
      resolve({ code: err ? Number(err.code ?? 1) : 0, stdout, stderr });
    });
  });
}

export function cli(cwd: string, ...args: string[]): Promise<CliResult> {
  return cliWithEnv(cwd, {}, args);
}

/** Run the CLI and bridge CliResult to the { code, out } shape the report/backlog-style
 * assertions match against: combined stdout+stderr, since those commands' failures may
 * surface on either stream. Lives here so every test bridges the same way. */
export function runCli(cwd: string, ...args: string[]): Promise<{ code: number; out: string }> {
  return cli(cwd, ...args).then((r) => ({ code: r.code, out: r.stdout + r.stderr }));
}

interface SpawnedCli {
  out: () => string;
  /** Resolves once `pred` matches the captured stdout; fails the test with the output on timeout.
   * `ms` is a deadline, not a sleep (wait.ts's waitFor): 60 s by default, because a cold CLI
   * start under team load ran past the old 10 s default (cli-gui's banner wait at 10.1 s,
   * BUGS.md 2026-09-30). The deadline is measured on the injected `WaitClock` (wait.ts), whose
   * default is performance.now(): a wall-clock jump (a host sleep) must not spend a readiness
   * budget a printed-nothing child has not used (BUGS.md 2026-10-07), and a test may pass a
   * `fakeClock` so the budget is logical and expires only when the test advances it. Rejects at
   * once, with the exit status and captured stderr, when the child exits before `pred` matches:
   * a startup failure must not read as a bare timeout with empty output (BUGS.md 2026-10-16). */
  waitFor(pred: (out: string) => boolean, what: string, ms?: number, clock?: WaitClock): Promise<void>;
  kill(): void;
}

/** How long kill() lets the graceful stop run before the group SIGKILL: long enough for the
 * supervisor to forward SIGTERM and the team's stop path to finish against the fake shims —
 * under full-suite load too, where the same stop that takes ~1 s alone ran past a 3 s grace
 * and the early SIGKILL killed the supervisor mid-shutdown, turning its clean exit 0 into a
 * signal death the teardown test reads as exit code null (BUGS.md 2026-09-30) — and short
 * enough that a wedged stop cannot hang a test file. Matches the SIGTERM → SIGKILL escalation
 * grace the product itself uses (KILL_GRACE_MS in src/process/process-group.ts). */
const KILL_GRACE_MS = 10_000;

export function spawnCli(cwd: string, args: string[]): { child: ChildProcess } & SpawnedCli {
  const env = { ...process.env };
  delete env[SUPERVISED_ENV]; // same hermeticity as cliWithEnv: `run` must take the supervisor path
  // detached so the child leads its own process group: kill()'s fallback can then signal the
  // whole tree, including the stdio-inherited orchestrator generation a `run` starts below the
  // supervisor (BUGS.md 2026-09-30).
  // Owned (exitWithOwnerEnv): gui, logs -f and run idle until kill() reaps them, so a test
  // process killed before its finally would otherwise leave the whole tree at PPID 1.
  const child = spawn(process.execPath, [CLI, ...args], { cwd, env: exitWithOwnerEnv(env), detached: true });
  let buffer = "";
  let errBuffer = "";
  let exited: string | undefined;
  child.stdout?.on("data", (d) => (buffer += d));
  child.stderr?.on("data", (d) => (errBuffer += d));
  // "close" fires after both pipes drained, so the buffers are complete when waitFor reads them.
  child.once("close", (code, signal) => {
    exited = signal ? `signal ${signal}` : `code ${code}`;
  });
  return {
    child,
    out: () => buffer,
    waitFor(pred, what, ms = 60_000, clock: WaitClock = liveWaitClock) {
      return new Promise((resolve, reject) => {
        const started = clock.now();
        const poll = (): void => {
          if (pred(buffer)) {
            resolve();
          } else if (exited !== undefined) {
            reject(new Error(`the child exited (${exited}) before ${what}; output so far:\n${buffer}\nstderr:\n${errBuffer}`));
          } else if (clock.now() - started > ms) {
            reject(new Error(`timed out waiting for ${what}; output so far:\n${buffer}`));
          } else {
            void clock.sleep(100).then(poll);
          }
        };
        poll();
      });
    },
    kill: () => {
      const groupKill = (): void => {
        if (child.pid === undefined) return;
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          // The group is already gone.
        }
      };
      if (child.exitCode !== null || child.signalCode !== null) {
        groupKill(); // already exited; sweep the group in case something outlived it
        return;
      }
      // SIGTERM first: the supervisor forwards it and the team takes the graceful stop path,
      // and a command with no grandchild (gui, logs -f) dies on the default disposition. Only
      // SIGKILLing the supervisor alone left that generation running on the test's own pipes,
      // so the file never exited (BUGS.md 2026-09-30).
      try {
        child.kill("SIGTERM");
      } catch {
        groupKill();
        return;
      }
      const t = setTimeout(() => {
        // A close that raced this callback means the graceful stop finished: sweeping then
        // would only convert the supervisor's clean exit into a signal death.
        if (child.exitCode !== null || child.signalCode !== null) return;
        groupKill();
      }, KILL_GRACE_MS);
      child.once("close", () => clearTimeout(t));
    },
  };
}

/** Wait for the child's exit code; null on timeout so a hung command fails the test instead of
 * hanging it. */
export function exitCode(child: ChildProcess, ms = 15_000): Promise<number | null> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    child.once("close", (code) => {
      clearTimeout(t);
      resolve(code);
    });
  });
}

/** The full close outcome: the exit code (null when the child died by a signal), the signal that
 * killed it, and whether the wait ran out. exitCode's null is ambiguous — a signal death and a
 * timeout read the same — while a caller that can respawn decides differently for each: a stray
 * signal death (a pattern killer elsewhere on a shared host) never exercised the behavior under
 * test, a hang is a real failure. An already-settled child resolves at once. */
export interface ExitOutcome {
  code: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
}

export function exitOutcome(child: ChildProcess, ms = 15_000): Promise<ExitOutcome> {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve({ code: child.exitCode, signal: child.signalCode, timedOut: false });
      return;
    }
    const t = setTimeout(() => resolve({ code: null, signal: null, timedOut: true }), ms);
    child.once("close", (code, signal) => {
      clearTimeout(t);
      resolve({ code, signal, timedOut: false });
    });
  });
}
