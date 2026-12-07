/** The repository-wide team lease (`tumwater-team.json`) and the `teamLiveness` reading: which
 * checkout of a repository is running the team. The lease lives in the repository's shared git
 * dir (paths.ts's teamLeasePath), so every checkout of it reads the same one: a second
 * `tumwater start` in another worktree of the repository refuses instead of colliding with the
 * first on the shared `tumwater/<role>` branches and `refs/tumwater/` pins, and a start during a
 * self-redeploy — the gap where orchestrator.json is removed — reads `restarting` from the live
 * lease instead of mistaking the respawning team for no team (plans/paseo-acp.md, D9). The
 * lease's writer is the supervisor (cli/cli-start-supervisor.ts's withTeamLease); every reader
 * here is non-throwing, like readOrchestratorInfo, and serves an unchanged lease file from a
 * stat-keyed cache. */
import fs from "node:fs";
import path from "node:path";
import { cachedByStat, type StatKeyedValue } from "../files/stat-cache.js";
import { readJsonFile, writeJsonAtomic } from "../files/json-files.js";
import { pidAlive } from "../process/process.js";
import { teamLeasePath } from "../paths.js";
import { orchestratorAlive, readOrchestratorInfo } from "./team-orchestrator-info.js";

/** One lease record: the checkout holding the team, the branch it runs, the supervisor process
 * that took it, and when. Written atomically (writeJsonAtomic) by the supervisor at start;
 * removed on every exit path of that supervisor. */
export interface TeamLease {
  root: string;
  branch: string;
  supervisorPid: number;
  startedAt: number;
}

/** The lease record's shape gate: a foreign field (a scalar root, a non-integer pid, a missing
 * startedAt) drops the whole lease to "no data", the same policy readJsonFile applies to torn
 * writes — an observer must read a malformed lease as absence, never as a crash. */
function parseLease(v: Record<string, unknown>): TeamLease | null {
  const { root, branch, supervisorPid, startedAt } = v;
  if (typeof root !== "string" || root === "") return null;
  if (typeof branch !== "string") return null;
  if (typeof supervisorPid !== "number" || !Number.isInteger(supervisorPid) || supervisorPid <= 0)
    return null;
  if (typeof startedAt !== "number" || !Number.isFinite(startedAt)) return null;
  return { root, branch, supervisorPid, startedAt };
}

const leaseCache = new Map<string, StatKeyedValue<TeamLease>>();

/** The shared lease as a live record, or null when no checkout holds one or the file is
 * missing/unreadable/malformed. Stat-cached like readOrchestratorInfo: an unchanged file costs
 * one stat per call, and the supervisor's tmp+rename write invalidates via dev/ino/mtime/size. */
export function readTeamLease(root: string): TeamLease | null {
  const file = teamLeasePath(root);
  if (file === undefined) return null; // No readable shared git dir: no lease to read.
  return (
    cachedByStat(
      leaseCache,
      file,
      file,
      () => {
        const raw = readJsonFile<Record<string, unknown>>(file);
        return raw === null ? null : parseLease(raw);
      },
      (lease) => ({ ...lease }), // A copy: callers may treat the result as their own.
    ) ?? null
  );
}

/** Whether two paths name the same checkout: realpath when both resolve (macOS `/var` is
 * `/private/var`, so a lease root and a compared root can differ as strings and name one dir),
 * the resolved path otherwise. */
function sameCheckout(a: string, b: string): boolean {
  try {
    return fs.realpathSync(a) === fs.realpathSync(b);
  } catch {
    return path.resolve(a) === path.resolve(b);
  }
}

type LeaseTake = { ok: true } | { ok: false; existing: TeamLease };

/** Take the lease for this checkout, as the supervisor does when it starts: a live lease naming
 * ANOTHER checkout of the repository is refused ({ok:false, existing}) — one team per
 * repository (D9). A stale lease (its supervisor pid dead) and a live lease naming THIS
 * checkout are taken over, so a supervisor killed outright never strands the repository. */
export function takeTeamLease(root: string, branch: string): LeaseTake {
  const file = teamLeasePath(root);
  if (file === undefined) return { ok: true }; // No shared git dir to lease: nothing to hold.
  const live = readTeamLease(root);
  if (live !== null && pidAlive(live.supervisorPid) && !sameCheckout(root, live.root))
    return { ok: false, existing: live };
  const lease: TeamLease = { root, branch, supervisorPid: process.pid, startedAt: Date.now() };
  writeJsonAtomic(file, lease);
  return { ok: true };
}

/** Release this supervisor's lease on an exit path. The lease is removed only while it still
 * names that pid, so a takeover by a newer supervisor is never deleted by the process it
 * replaced; the failure is best-effort — a lease whose pid dies with the supervisor is stale and
 * the next supervisor takes it over. */
export function releaseTeamLease(root: string, supervisorPid: number): void {
  const file = teamLeasePath(root);
  if (file === undefined) return;
  const live = readTeamLease(root);
  if (live !== null && live.supervisorPid !== supervisorPid) return; // Not ours to remove.
  try {
    fs.rmSync(file, { force: true });
  } catch {
    // Best effort: a stale lease is taken over, never a blocker.
  }
}

/** What the team is, read from this checkout: `"running"` when this checkout's
 * orchestrator.json names a live pid (which also covers a team started by a build that predates
 * the lease), `"elsewhere"` when a live lease names another checkout of the repository,
 * `"restarting"` when a live lease names this checkout (the self-redeploy gap: the supervisor is
 * between generations and orchestrator.json is gone), else `"down"`. Non-throwing. */
type TeamLivenessState = "running" | "restarting" | "elsewhere" | "down";

/** What `teamLiveness` reads for one checkout: which state it landed in, where the team
 * actually runs (the lease's root, and its branch when the lease carries one), and the live
 * pid behind the reading. */
export interface TeamLiveness {
  state: TeamLivenessState;
  /** The checkout the team runs in (the lease's root outside this checkout). */
  root?: string;
  /** The branch the team runs on, from the lease. */
  branch?: string;
  /** The live pid behind the reading: the orchestrator's for `running`, the supervisor's for
   * `restarting`/`elsewhere`. */
  pid?: number;
}

/** Reads one checkout's team liveness: `running` when this checkout's orchestrator.json names a
 * live pid, `restarting`/`elsewhere` when a live lease names this checkout or another one, else
 * `down`, which carries no `root`, `branch` or `pid`. Non-throwing: unreadable or absent files
 * read as absent. */
export function teamLiveness(root: string): TeamLiveness {
  const info = readOrchestratorInfo(root);
  if (info !== null && orchestratorAlive(root, info))
    return { state: "running", root, pid: info.pid };
  const lease = readTeamLease(root);
  if (lease !== null && pidAlive(lease.supervisorPid)) {
    const state: TeamLivenessState = sameCheckout(root, lease.root) ? "restarting" : "elsewhere";
    return { state, root: lease.root, branch: lease.branch, pid: lease.supervisorPid };
  }
  return { state: "down" };
}

/** The elsewhere refusal sentence — the single home shared by the start guard
 * (cli/cli-start.ts) and the supervisor's own take (cli/cli-start-supervisor.ts), so the two
 * refusals of a repository's team running in another checkout cannot drift apart. */
export function elsewhereRefusal(l: { root?: string; branch?: string; pid?: number }): string {
  return `this repository's team is already running in ${l.root} on ${l.branch} (pid ${l.pid}) — stop it there first`;
}

/** The restarting refusal sentence: the team is between generations of a self-redeploy, so the
 * respawning generation must not be refused into a second team (the gap a plain orchestrator.json
 * read cannot see). */
export function restartingRefusal(l: { pid?: number }): string {
  return `a team is restarting onto a new build (supervisor pid ${l.pid}) — wait for the respawn, or stop the team before starting another`;
}
