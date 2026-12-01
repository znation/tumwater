/** The per-run environment markers every run stamps on its process tree, plus the
 * cross-group sweep that reaps them at exit: the `TUMWATER_RUN` variable runPi puts in
 * pi's environment, the readers that tell which processes carry which run's mark (the
 * probe's runMarkers check and doctor's orphan judgment), and the sweep that SIGTERMs
 * this run's leftovers whatever process group they ended up in. Split out of
 * process-table.ts — which keeps the doctor-facing probe interface and the ps/lsof/top
 * parsing it is made of — because this half serves src/agent/agent-spawn.ts's run stamping and
 * the exit sweep, and shares none of the probe's table-parsing concerns; the probe reads marks
 * through the same parsers exported here. */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import type { PiRunKind } from "../pi/pi-event-line.js";
import { agree, plural } from "../text/phrases.js";
import { execFileAsync, KILL_GRACE_MS, withoutLaunchServicesCheckIn } from "./process.js";

/** Every lookup normally finishes in well under a second; a wedged one must not hang
 * its caller — the same ceiling process-table.ts's probe lookups carry. */
const PS_ENVIRON_TIMEOUT_MS = 10_000;

/** The environment variable that names the pi run a process belongs to: runPi stamps pi's
 * environment with it before spawn, and every tool call pi starts — and everything a tool
 * call backgrounds — inherits it, whatever process group it ends up in. Process groups
 * cannot carry this attribution (BUGS.md 2026-09-30): pi 0.87.1's bash tool spawns each
 * command `detached`, a group leader in its own right, so a backgrounded grandchild sits in
 * a group whose leader is not pi and the group sweep's kill(-pi.pid) never reaches it. */
const RUN_MARKER_VAR = "TUMWATER_RUN";

/** The first 8 hex of sha1 of `root`'s realpath — the short stable token that names a team
 * root inside a run marker's third segment, so a dead-marked orphan can be attributed to the
 * checkout that minted it (BUGS.md, "Reap the doctor's orphans, part 1/3"). Realpath-resolving
 * first keeps two spellings of one root (e.g. macOS's /var vs /private/var) hashing identically;
 * an unreadable root realpaths to its resolved given path. */
export function rootToken(root: string): string {
  const resolved = path.resolve(root);
  let real: string;
  try {
    real = fs.realpathSync(resolved);
  } catch {
    real = resolved;
  }
  return crypto.createHash("sha1").update(real).digest("hex").slice(0, 8);
}

/** A fresh marker for one pi run: `<harness pid>-<random hex>` (`<rootToken>` appended when a
 * team `root` is given). The pid prefix is what a reader of a leaked process's environment needs
 * to tell a live run's straggler (its own sweep will reap it at exit) from a dead run's orphan
 * (nothing will): a future doctor check can report the latter wherever the leak's cwd is. The
 * random half makes the marker unique per run, so one run's sweep can never signal a concurrent
 * sibling run's processes — a machine running the team has several pi runs alive at once. The
 * optional root token stamps the team root the run belongs to, so a reader that sees a dead
 * mark can tell this checkout's orphan from another checkout's and never signal the latter. */
export function makeRunMarker(pid = process.pid, root?: string): string {
  const base = `${pid}-${crypto.randomBytes(6).toString("hex")}`;
  return root === undefined ? base : `${base}-${rootToken(root)}`;
}

/** `base` plus this run's marker APPENDED to any inherited one, comma-separated. A harness
 * run under test inside a pi run inherits the outer run's mark; keeping it means the inner
 * run's sweep reaps everything the inner run started while the outer mark survives on the
 * processes that predate the inner run, for the outer sweep to reap at its own exit. */
export function runMarkerEnv(base: NodeJS.ProcessEnv, marker: string): NodeJS.ProcessEnv {
  const prev = base[RUN_MARKER_VAR];
  return { ...base, [RUN_MARKER_VAR]: prev ? `${prev},${marker}` : marker };
}

/** The environment every agent backend starts from: `base` with the macOS LaunchServices
 * check-in preload removed (`withoutLaunchServicesCheckIn`) and this run's marker appended
 * (`runMarkerEnv`). All three adapters (pi, claude, opencode) layer their own settings on
 * top, so the composition lives here rather than being re-derived in each. `binDir`, when
 * given, is prepended to PATH — agent-spawn passes the notes shim dir (notesShimDir) so every
 * run finds the `tumwater-notes` command first (plans/notes-command.md "Reaching it from a
 * run"). */
export function backendBaseEnv(
  marker: string,
  base: NodeJS.ProcessEnv = process.env,
  binDir?: string,
): NodeJS.ProcessEnv {
  const env = runMarkerEnv(withoutLaunchServicesCheckIn(base), marker);
  if (binDir) {
    const prev = env.PATH;
    env.PATH = prev ? `${binDir}${path.delimiter}${prev}` : binDir;
  }
  return env;
}

/** The environment variable that names a run's notes file, exported to authoring runs as
 * the path the bundled `tumwater-notes` command reads and writes (notes-cli.ts). */
const NOTES_PATH_VAR = "TUMWATER_NOTES_PATH";

/** `base` plus this run's notes as NOTES_PATH_VAR when `notesPath` is set — the agent
 * adapter's run spec carries one only for authoring runs, so every other run leaves the
 * variable untouched (and an inherited value survives). Kept out of runMarkerEnv so the two
 * environment concerns — cross-group attribution and the notes — stay separate; shared here
 * beside backendBaseEnv because all three adapters (pi, claude, opencode) build their run
 * environment from it. */
export function withNotesPath(base: NodeJS.ProcessEnv, notesPath?: string): NodeJS.ProcessEnv {
  if (!notesPath) return base;
  return { ...base, [NOTES_PATH_VAR]: notesPath };
}

/** The full environment every agent backend's run starts from: the composition every adapter
 * (pi, claude, codex, opencode) once spelled `withNotesPath(backendBaseEnv(run.runMarker,
 * undefined, run.binDir), run.notesPath)`; the adapter layers its own settings on top, so
 * the shared base lives here rather than being re-composed in each. Structurally typed on
 * the three `AgentRunSpec` fields it reads so run-marker (process/) need not import agent/. */
export function backendRunEnv(run: {
  runMarker: string;
  binDir?: string;
  notesPath?: string;
}): NodeJS.ProcessEnv {
  return withNotesPath(backendBaseEnv(run.runMarker, undefined, run.binDir), run.notesPath);
}

/** True when a `TUMWATER_RUN=` value names `marker` as one of its comma-separated runs. */
function markerValueCarries(value: string, marker: string): boolean {
  return value.split(",").includes(marker);
}

/** The `TUMWATER_RUN` markers in an environment-entry list (NUL-separated `VAR=value`
 * strings), each value split into its comma-separated marks and duplicates dropped — the
 * reader half of the run mark, for anything that must see WHICH runs a process belongs to
 * rather than sweep by one (doctor's orphan check judges a mark's harness liveness). */
export function runMarkersInEnviron(entries: string[]): string[] {
  const values: string[] = [];
  for (const entry of entries) {
    if (!entry.startsWith(`${RUN_MARKER_VAR}=`)) continue;
    for (const marker of entry.slice(RUN_MARKER_VAR.length + 1).split(",")) {
      if (marker !== "" && !values.includes(marker)) values.push(marker);
    }
  }
  return values;
}

/** The `TUMWATER_RUN=…` assignments in one `ps -E` command column: with `-E`, ps appends
 * each process's launch environment to the command column, so one pass reads every
 * same-user environment. */
function psMarkerAssignments(command: string): string[] {
  return command.match(new RegExp(`${RUN_MARKER_VAR}=\\S*`, "g")) ?? [];
}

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

/** The `TUMWATER_RUN` markers per pid in `ps -wwE -o pid=,command=` output (psEnvironTable).
 * The sweep's reader (pidsMarkedInPs) is membership-only in one marker; the orphan check needs the
 * values themselves, to judge each mark's harness. The reader's own pid is never reported —
 * it holds the mark's birthplace in memory, not in its environment. */
export function runMarkersInPs(stdout: string, ownPid = process.pid): Map<number, string[]> {
  const marks = new Map<number, string[]>();
  for (const line of stdout.split("\n")) {
    const m = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (!m) continue;
    const pid = Number(m[1]);
    if (pid === ownPid) continue;
    const values = runMarkersInEnviron(psMarkerAssignments(m[2] ?? ""));
    if (values.length > 0) marks.set(pid, values);
  }
  return marks;
}

/** The pids in `ps -wwE -o pid=,command=` output whose environment names `marker`, via
 * runMarkersInPs's one-pass parse. The harness's own pid is never a victim — it holds the
 * marker's birthplace in memory, not in its environment. */
export function pidsMarkedInPs(stdout: string, marker: string, ownPid = process.pid): number[] {
  return [...runMarkersInPs(stdout, ownPid)].flatMap(([pid, values]) => (values.includes(marker) ? [pid] : []));
}

/** True when a `/proc/<pid>/environ` entry list (NUL-separated `VAR=value` strings) names
 * `marker`. Linux's environ files are the reliable reader macOS lacks: ps -E hides the
 * environment of platform binaries (sleep, sh), so a marked leak of those goes unseen there —
 * the leaks that matter (servers, test workers) are userland binaries ps -E does report. */
export function procEnvironCarriesMarker(entries: string[], marker: string): boolean {
  return entries.some(
    (entry) =>
      entry.startsWith(`${RUN_MARKER_VAR}=`) &&
      markerValueCarries(entry.slice(RUN_MARKER_VAR.length + 1), marker),
  );
}

/** One `/proc/<pid>/environ` read as its NUL-separated `VAR=value` entry list, or null when
 * the read fails (exited meanwhile, or another user's process: absent, per the contract).
 * The shared read for both Linux marker readers — run-marker's pid sweep and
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

/** The warning a run logs when its end-of-run sweep had to signal `count` processes it left
 * running, or undefined when there is nothing to report. A run tumwater killed (abort, deadline,
 * quiet watchdog, blind image read) is excluded: its process group got SIGTERM moments before
 * the sweep scans, so members still exiting would be counted and every killed run would raise
 * a false leak. */
export function leftoversSweptMessage(kind: PiRunKind, count: number, killed: boolean): string | undefined {
  if (count === 0 || killed) return undefined;
  return `run sweep: ${plural(count, "process", "processes")} the ${kind} run started ${agree(count, "was", "were")} still running after pi exited; sent SIGTERM`;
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
