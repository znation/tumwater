/** The per-run environment markers every run stamps on its process tree: the `TUMWATER_RUN`
 * variable runPi puts in pi's environment, the mint/environment helpers that build it, and
 * the pure parsers over environment-entry lists and ps -E output. Split out of
 * run-marker.ts's own sweep half — the cross-group reap that SIGTERMs this run's leftovers
 * at exit — into run-marker-sweep.ts, which owns every ps/proc read; this half does
 * neither, so the readers and the mint share no launch concern with the sweep. */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import type { PiRunKind } from "../pi/pi-event-line.js";
import { agree, plural } from "../text/phrases.js";
import { withoutLaunchServicesCheckIn } from "./process.js";

/** The environment variable that names the pi run a process belongs to: runPi stamps pi's
 * environment with it before spawn, and every tool call pi starts — and everything a tool
 * call backgrounds — inherits it, whatever process group it ends up in. Process groups
 * cannot carry this attribution (BUGS.md 2026-09-30): pi 0.87.1's bash tool spawns each
 * command `detached`, a group leader in its own right, so a backgrounded grandchild sits in
 * a group whose leader is not pi and the group sweep's kill(-pi.pid) never reaches it. */
const RUN_MARKER_VAR = "TUMWATER_RUN";

/** The harness secrets an agent run's environment must never inherit. TUMWATER_GUI_TOKEN is the
 * dashboard gate token (GUI_TOKEN_ENV in cli/cli-args.ts): a role's pi/claude/codex/opencode
 * child has a shell tool and can read its own env, so an inherited token would let a
 * prompt-injected model bypass the dashboard's token gate and steer the team or edit config.
 * The dashboard child gets it from its own spawn env (dashboardChildEnv), never through here. */
const AGENT_ENV_SECRET_VARS = ["TUMWATER_GUI_TOKEN"] as const;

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
 * (`runMarkerEnv`). All four adapters (pi, claude, codex, opencode) build from it through
 * `backendRunEnv` — claude, codex and opencode layer their own env on top, pi takes the base
 * as-is — so the composition lives here rather than being re-derived in each. `binDir`, when
 * given, is prepended to PATH — agent-spawn passes the notes shim dir (notesShimDir) so every
 * run finds the `tumwater-notes` command first (plans/notes-command.md "Reaching it from a
 * run"). */
export function backendBaseEnv(
  marker: string,
  base: NodeJS.ProcessEnv = process.env,
  binDir?: string,
): NodeJS.ProcessEnv {
  const env = runMarkerEnv(withoutLaunchServicesCheckIn(base), marker);
  for (const key of AGENT_ENV_SECRET_VARS) delete env[key];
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
 * beside backendBaseEnv because `backendRunEnv` composes the two and all four adapters (pi,
 * claude, codex, opencode) build their run environment from that composition. */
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

/** The warning a run logs when its end-of-run sweep had to signal `count` processes it left
 * running, or undefined when there is nothing to report. A run tumwater killed (abort, deadline,
 * quiet watchdog, blind image read) is excluded: its process group got SIGTERM moments before
 * the sweep scans, so members still exiting would be counted and every killed run would raise
 * a false leak. */
export function leftoversSweptMessage(kind: PiRunKind, count: number, killed: boolean): string | undefined {
  if (count === 0 || killed) return undefined;
  return `run sweep: ${plural(count, "process", "processes")} the ${kind} run started ${agree(count, "was", "were")} still running after pi exited; sent SIGTERM`;
}
