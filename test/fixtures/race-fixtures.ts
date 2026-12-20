/** Deterministic reproducers for time/load-window races — the family behind the largest
 * non-`none` validation-gap tag, `no-repro` (132 archived Fixed entries; about 52 of them
 * mention host load, saturation, concurrency, or a flake). The same sentence shape recurs:
 * the failure fires only under conditions the offline suite cannot generate — a saturated
 * host, a one-poll-turn window, a wall-clock collision — so each fixer hand-builds a
 * throwaway stand-in. This module keeps one named reproducer per shape instead.
 *
 * The three shapes, each generalized from an archived fix:
 * - `holdChildUnderSaturation` stands in for a saturated host: spawn a real child, SIGSTOP
 *   it across the window under test, SIGCONT it after. The child's own observed elapsed
 *   time proves the imposed pause (BUGS-FIXED.md:439's GUI bind-record flake; the same
 *   hold-a-window shape as BUGS-FIXED.md:546's startup-window signal probe).
 * - `slowFirstCallShim` delays only a command's first call and runs later calls at normal
 *   speed — the shape that confirmed BUGS-FIXED.md:3615's 1.6 s `--version` probe timeout
 *   under a real saturated host.
 * - `collisionPinnedCommit` and `RACE_COLLISION_STAMP` pin GIT_AUTHOR_DATE and
 *   GIT_COMMITTER_DATE to one stamp, so two fixture commits collide in the same wall-clock
 *   second on every run (BUGS-FIXED.md:1726's SHA collision).
 *
 * Two confirmations stay recipes, not code: the delay-injection mutation probe (inject a
 * delay at the window's seam and watch the old assertion redden — BUGS-FIXED.md:1977's
 * 2 s probe) and the repeat-loop confirmation ("repeat=30 green", e.g. BUGS-FIXED.md:1499).
 * A named reproducer sharpens both; it does not replace the run.
 */

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { sh } from "./repo-fixtures.js";

/** The stand-in child's own sleep before it reports elapsed: long enough that the stop,
 * which lands within a millisecond of the child's ready line, always falls inside it. */
const DEFAULT_CHILD_BUDGET_MS = 250;

/** The stand-in's own leash: a child that never answers is SIGKILLed by its pid, so the
 * helper can never outlive its child — the bar BUGS-FIXED.md:439's probe had to hand-roll. */
const DEFAULT_HARD_TIMEOUT_MS = 10_000;

/** What the saturation stand-in hands back: the child's pid (the only thing it was ever
 * killed by) and the wall-clock milliseconds the child itself observed from its first
 * instant to its last. The imposed pause is inside that number — the whole proof. */
export interface SaturationHold {
  pid: number;
  elapsedMs: number;
}

/** The stand-in child: stamps its first instant, says `ready` — the handshake that proves
 * the stamp happened before the stop lands — then reports its own elapsed wall time after
 * `budgetMs`. A child SIGSTOPped across the window reports the pause as elapsed. */
function saturationChildSource(budgetMs: number): string {
  return [
    "const t0 = Date.now();",
    'process.stdout.write("ready\\n");',
    `setTimeout(() => process.stdout.write(String(Date.now() - t0) + "\\n"), ${budgetMs});`,
  ].join("\n");
}

/** Spawn a real child, hold it with SIGSTOP across `holdMs` — the window under test — then
 * SIGCONT it, and hand back the elapsed time the child itself observed. Deterministic, with
 * no host load: the pause is imposed by signal, not waited for. The child is only ever
 * killed by its own pid under a hard timeout, never by pattern; a failed assertion or a
 * wedged child still reaps it. */
export function holdChildUnderSaturation(opts: {
  /** How long to hold the child stopped, across the window under test. */
  holdMs: number;
  /** The child's own sleep before it reports elapsed (default 250 ms). */
  childBudgetMs?: number;
  /** The helper's leash: past it the child is SIGKILLed by pid and the call rejects
   * (default 10 s), so a wedged child can never outlive the helper. */
  hardTimeoutMs?: number;
}): Promise<SaturationHold> {
  const holdMs = opts.holdMs;
  const budgetMs = opts.childBudgetMs ?? DEFAULT_CHILD_BUDGET_MS;
  const hardMs = opts.hardTimeoutMs ?? DEFAULT_HARD_TIMEOUT_MS;
  return new Promise<SaturationHold>((resolve, reject) => {
    const child = spawn(process.execPath, ["-e", saturationChildSource(budgetMs)]);
    const pid = child.pid ?? 0;
    let stdout = "";
    let stopped = false;
    let timedOut = false;
    let settled = false;
    let resumeTimer: ReturnType<typeof setTimeout> | undefined;

    // The only kill path: the child's own pid, SIGKILL, swallowed when it is already gone.
    // Never a pattern, never a group — the helper can only ever end the child it spawned.
    const reap = (): void => {
      if (pid === 0) return;
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // ESRCH: the child is already gone; the reap is done.
      }
    };

    const settle = (err: Error | null, hold?: SaturationHold): void => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      // The hard-timeout path settles while the resume is still pending, and a pending
      // resume timer would stall the caller's process until it fires — cancel it here.
      if (resumeTimer !== undefined) clearTimeout(resumeTimer);
      if (err !== null) {
        reap();
        reject(err);
        return;
      }
      resolve(hold as SaturationHold);
    };

    const hardTimer = setTimeout(() => {
      timedOut = true;
      reap();
    }, hardMs);

    if (child.stdout) {
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        stdout += chunk;
        if (stopped || !stdout.includes("ready")) return;
        stopped = true;
        // The ready line proves the child stamped its first instant, so the stop now covers
        // the window under test end to end and the child's elapsed still contains the pause.
        try {
          process.kill(pid, "SIGSTOP");
        } catch {
          // The child finished before the stop landed (a stalled helper): the exit arm
          // reports what the child actually observed, and the caller's bar judges it.
        }
        // A tracked timer, not helpers/wait's `sleep`: `sleep` hands back no handle to
        // cancel, and `settle` must be able to cancel this resume when the hard timeout
        // reaps a wedged child first.
        resumeTimer = setTimeout(() => {
          try {
            process.kill(pid, "SIGCONT");
          } catch {
            // Gone before the resume: the exit arm is the source of truth either way.
          }
        }, holdMs);
      });
    }

    child.on("error", (err) => settle(err));
    child.on("exit", (code, signal) => {
      if (timedOut) {
        const err = new Error(
          `holdChildUnderSaturation: child ${pid} outlived its ${hardMs} ms hard timeout and was killed by pid`,
        ) as Error & { pid: number };
        err.pid = pid;
        settle(err);
        return;
      }
      if (code !== 0) {
        settle(new Error(`holdChildUnderSaturation: child ${pid} exited early (code ${code}, signal ${signal})`));
        return;
      }
      const lines = stdout.trim().split("\n").filter((line) => line.length > 0);
      const elapsedMs = Number(lines[lines.length - 1]);
      if (!Number.isFinite(elapsedMs)) {
        settle(new Error(`holdChildUnderSaturation: child ${pid} produced no elapsed reading`));
        return;
      }
      settle(null, { pid, elapsedMs });
    });
  });
}

/** Write a PATH shim named `name` into `dir` that delays its FIRST call by `delayMs` and
 * runs every later call at normal speed — the shape that confirmed BUGS-FIXED.md:3615: a
 * saturated host times the seeding probe out, and only the first call needs to be slow to
 * force it. Returns the shim's path; put `dir` first on PATH and run `name` as the real
 * command would. The call counter lives beside the shim (`.<name>.calls`) so a test can
 * assert how many calls landed without reading timing. */
export function slowFirstCallShim(dir: string, name: string, delayMs = 1_500): string {
  const shimPath = path.join(dir, name);
  const counterPath = path.join(dir, `.${name}.calls`);
  const body = [
    "#!/bin/sh",
    `counter='${counterPath}'`,
    'n=$(cat "$counter" 2>/dev/null || echo 0)',
    "n=$((n + 1))",
    'printf \'%s\\n\' "$n" > "$counter"',
    'if [ "$n" -eq 1 ]; then',
    `  sleep ${delayMs / 1000}`,
    "fi",
    "",
  ].join("\n");
  fs.writeFileSync(shimPath, body);
  fs.chmodSync(shimPath, 0o755);
  return shimPath;
}

/** One fixed author+committer stamp, spelled so both git and `Date.parse` read it: the
 * collision pinner's single instant, far enough past that it never meets a "now" commit. */
export const RACE_COLLISION_STAMP = "2001-01-01T00:00:00-07:00";

/** Commit everything in `dir` with both GIT_AUTHOR_DATE and GIT_COMMITTER_DATE pinned to
 * RACE_COLLISION_STAMP — two commits this function makes share one exact author and
 * committer stamp on every run, the forced same-wall-clock-second collision
 * BUGS-FIXED.md:1726 waited for. (repo-fixtures' `pinnedCommit` pins a date far in the
 * past to AVOID that collision; this one forces it — the reproducer side of the knob.) */
export function collisionPinnedCommit(dir: string, msg: string): void {
  sh(dir, "git", "add", "-A");
  execFileSync("git", ["commit", "-m", msg], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, GIT_AUTHOR_DATE: RACE_COLLISION_STAMP, GIT_COMMITTER_DATE: RACE_COLLISION_STAMP },
  });
}
