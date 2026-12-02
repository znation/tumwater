/** The cross-group sweep that reaps run markers at exit: the ps/proc reads and the
 * SIGTERM/SIGKILL escalation that signal every same-user process carrying a run's mark —
 * what a tool call backgrounded into its own detached group, which the process-group sweep
 * cannot reach. Split from run-marker.ts, which keeps the mint/environment helpers and the
 * pure parsers; this half does every real ps/proc read. */

import fs from "node:fs";

import { execFileAsync, KILL_GRACE_MS } from "./process.js";
import { pidsMarkedInPs, procEnvironCarriesMarker } from "./run-marker.js";

/** Every lookup normally finishes in well under a second; a wedged one must not hang
 * its caller — the same ceiling process-table.ts's probe lookups carry. */
const PS_ENVIRON_TIMEOUT_MS = 10_000;

/** One `ps -wwE -U <uid> -o pid=,command=` pass: `-E` appends each process's launch environment
 * to the command column (the marker readers parse it from there), `-ww` keeps argv
 * untruncated, `-U` lists this user's processes. Those are the only ones whose environment
 * `-E` can read, and the only ones a sweep may signal. `-A` scanned every system daemon too
 * (a third of the table on the team's host) for environments it could never read. That cost
 * a quarter of each scan, and the end-of-run sweep runs one per pi run (~600 a test-suite
 * run). Without a uid (not a POSIX host) it falls back to `-A`. */
async function psEnvironTable(): Promise<string> {
  const uid = process.getuid?.();
  const who = uid === undefined ? ["-A"] : ["-U", String(uid)];
  const { stdout } = await execFileAsync("ps", ["-wwE", ...who, "-o", "pid=,command="], {
    timeout: PS_ENVIRON_TIMEOUT_MS,
  });
  return stdout;
}

/** Parse BSD/procps `etime` (`[[dd-]hh:]mm:ss`) into seconds. Returns null when the string
 * does not fit — an unparseable row is dropped, never a zero. */
export function parseEtime(etime: string): number | null {
  const m = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(etime.trim());
  if (!m) return null;
  const days = m[1] === undefined ? 0 : Number(m[1]);
  const hours = m[2] === undefined ? 0 : Number(m[2]);
  const minutes = Number(m[3]);
  const seconds = Number(m[4]);
  return days * 86400 + hours * 3600 + minutes * 60 + seconds;
}

/** One `ps -U <uid> -o pid=,etime=` pass: the cheap half of the sweep's start-time filter —
 * just the same-user pids and their elapsed times, which cost ~12 ms versus ~330 KB of
 * full environments. Returns pids whose elapsed time is at most `budgetSeconds` (other than
 * `ownPid`), so nothing that started before the run can signal this run's mark. */
async function listSameUserPids(budgetSeconds: number, ownPid: number): Promise<number[]> {
  const uid = process.getuid?.();
  const who = uid === undefined ? ["-A"] : ["-U", String(uid)];
  const { stdout } = await execFileAsync("ps", [...who, "-o", "pid=,etime="], {
    timeout: PS_ENVIRON_TIMEOUT_MS,
  });
  const out: number[] = [];
  for (const line of stdout.split("\n")) {
    const m = /^\s*(\d+)\s+(\S+)\s*$/.exec(line);
    if (!m) continue;
    const pid = Number(m[1]);
    if (pid === ownPid) continue;
    const elapsed = parseEtime(m[2] ?? "");
    if (elapsed === null || elapsed > budgetSeconds) continue;
    out.push(pid);
  }
  return out;
}

/** Read `ps -wwE -p <pid,…> -o pid=,command=` for the given pids, in chunks of at most 200.
 * `ps -p` exits 1 when a listed pid is gone, but its stdout still holds the rest — the
 * `readLsofCwds` rule — so a numeric exit with stdout is an answer, not a failure. */
export async function readPsEnvironForPids(pids: number[]): Promise<string> {
  const chunks: string[] = [];
  for (let i = 0; i < pids.length; i += 200) {
    const chunk = pids.slice(i, i + 200);
    try {
      const { stdout } = await execFileAsync("ps", ["-wwE", "-p", chunk.join(","), "-o", "pid=,command="], {
        timeout: PS_ENVIRON_TIMEOUT_MS,
      });
      chunks.push(stdout);
      continue;
    } catch (err) {
      const e = err as { code?: unknown; stdout?: unknown };
      // ps exits 1 when a listed pid is gone — or is an implausible number — but its stdout
      // still holds the resolvable rest, so a numeric exit with stdout is an answer, not a
      // failure. An exit with EMPTY stdout is the whole-chunk-dropped case (e.g. a pid past
      // ps's range): fall back to reading each pid on its own so one bad pid cannot swallow
      // the rest of the chunk.
      if (typeof e.code === "number" && typeof e.stdout === "string" && e.stdout.length > 0) {
        chunks.push(e.stdout);
        continue;
      }
      if (typeof e.code === "number") {
        for (const pid of chunk) {
          try {
            const { stdout } = await execFileAsync("ps", ["-wwE", "-p", String(pid), "-o", "pid=,command="], {
              timeout: PS_ENVIRON_TIMEOUT_MS,
            });
            chunks.push(stdout);
          } catch {
            // One pid gone: absent, per the contract — never a failed doctor.
          }
        }
        continue;
      }
      throw err;
    }
  }
  return chunks.join("\n");
}

/** One `/proc/<pid>/environ` read as its NUL-separated `VAR=value` entry list, or null when
 * the read fails (exited meanwhile, or another user's process: absent, per the contract).
 * The shared read for both Linux marker readers — this module's pid sweep and
 * process-table's runMarkers — so neither re-stakes the ENOENT-tolerance contract. */
export function readProcEnvironEntries(pid: number): string[] | null {
  try {
    return fs.readFileSync(`/proc/${pid}/environ`).toString("utf8").split("\0");
  } catch {
    return null;
  }
}

/** Every same-user process whose environment names `marker`. With a `startedAtMs` on darwin,
 * first list same-user processes with `ps -o pid=,etime=` and keep only those whose elapsed
 * time is within the run's window (plus 2 s slack); the full `ps -wwE` read then covers just
 * those. A process started before the run cannot carry this run's fresh mark, so it is never
 * signalled. With no `startedAtMs`, or on Linux, behave exactly as before. */
async function findMarkedPids(marker: string, startedAtMs?: number): Promise<number[]> {
  if (process.platform === "linux") {
    const pids: number[] = [];
    for (const name of fs.readdirSync("/proc")) {
      if (!/^\d+$/.test(name)) continue;
      const pid = Number(name);
      if (pid === process.pid) continue;
      const environ = readProcEnvironEntries(pid);
      if (environ && procEnvironCarriesMarker(environ, marker)) pids.push(pid);
    }
    return pids;
  }
  if (startedAtMs !== undefined) {
    const budget = (Date.now() - startedAtMs) / 1000 + 2;
    const candidates = await listSameUserPids(budget, process.pid);
    if (candidates.length === 0) return [];
    return pidsMarkedInPs(await readPsEnvironForPids(candidates), marker);
  }
  return pidsMarkedInPs(await psEnvironTable(), marker);
}

/** SIGTERM every same-user process whose environment names `marker`, escalating to SIGKILL
 * after 10 s for any that survive — the run's cross-group leftovers: what a tool call
 * backgrounded into its own detached group, which the process-group sweep cannot reach
 * (BUGS.md 2026-09-30). Marker membership is per-run unique, so the blast radius is exactly
 * this run's tree even while sibling runs are live. Never throws: an unreadable table (no
 * ps, a wedged /proc) degrades to no sweep — the group sweep still ran — never a failed
 * run. Fire-and-forget by design: the run resolves on pi's output, not on the sweep. */
export async function sweepRunMarker(marker: string, startedAtMs?: number): Promise<number> {
  let victims: number[];
  try {
    victims = await findMarkedPids(marker, startedAtMs);
  } catch {
    return 0;
  }
  let signaled = 0;
  for (const pid of victims) {
    try {
      process.kill(pid, "SIGTERM");
      signaled++;
    } catch {
      // Already gone.
    }
  }
  if (signaled > 0) {
    setTimeout(() => {
      for (const pid of victims) {
        try {
          process.kill(pid, "SIGKILL");
        } catch {
          // Already gone.
        }
      }
    }, KILL_GRACE_MS).unref();
  }
  return signaled;
}
