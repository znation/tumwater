/** The worktree-use registry (plans/disk-floor.md, "Reclaiming build outputs", part 2/4): which
 * harness worktrees are in use right now, and when each was last used. The orchestrator is the one
 * process that launches runs and merges, so a plain in-process map is enough for the "in use" half;
 * the "last used" half is persisted to `.tumwater/state/worktree-use.json` so least-recently-used
 * reclaim ordering survives a restart.
 *
 * A reclaim claims a worktree before it cleans it, so a `useWorktree` that arrives mid-clean
 * waits for the clean to finish instead of starting work in a half-emptied tree. Every wrapped
 * site holds its worktree from its FIRST touch (before `ensureWorktree` / `ensureDetachedWorktree`
 * creates or resets it) to its last, so creation and reset are protected too. */

import path from "node:path";
import { readJsonFile, writeJsonAtomic } from "../files/json-files.js";
import { isJsonObject } from "../files/json-object.js";
import { dateStamp } from "../text/datetime.js";
import { withStateLock } from "../concurrency/lock.js";
import { tryOrWarn, TUMWATER_SOURCE } from "../events/events.js";
import { worktreeUseLockPath, worktreeUsePath } from "../paths.js";

/** One worktree's durable record, keyed by its directory basename inside `worktreesDir`. */
interface WorktreeUseRecord {
  /** Epoch ms of the last use release (or the first sighting of a worktree the registry has
   * never seen). Drives least-recently-used ordering. */
  lastUsedAt: number;
  /** Epoch ms of the last successful reclaim; absent until one ran. Part 3/4's idle mode reads
   * it to reclaim a worktree once per idle spell. */
  reclaimedAt?: number;
}

type WorktreeUseRegistry = Record<string, WorktreeUseRecord>;

interface LiveEntry {
  /** How many `useWorktree` bodies hold this worktree right now. */
  uses: number;
  /** Resolves when an in-progress reclaim releases; null when none is running. */
  reclaiming: Promise<void> | null;
  /** The resolver behind `reclaiming`, so `releaseReclaim` can settle it. */
  settleReclaim?: () => void;
}

/** In-process state, keyed by the resolved directory so two roots' same-named worktrees never
 * collide. */
const live = new Map<string, LiveEntry>();

function key(dir: string): string {
  return path.resolve(dir);
}

function liveEntry(dir: string): LiveEntry {
  const k = key(dir);
  let e = live.get(k);
  if (!e) {
    e = { uses: 0, reclaiming: null };
    live.set(k, e);
  }
  return e;
}

/** Coerce one persisted registry entry, or null for a foreign one: `lastUsedAt` is the
 * required in-range epoch-ms stamp, and `reclaimedAt` is kept only when in range. The
 * registry crosses the same hand-editable boundary as the harness's other state files, and
 * dateStamp — the non-negative finite floor plus Date's ±8.64e15 range test — rejects both
 * a hand editor's `1e999` (Infinity; `JSON.stringify` cannot write one, so only a hand edit
 * produces it) and a finite past-range `1e16` (year 318870). An unusable `lastUsedAt` would
 * sort a worktree as used forever — `now - stamp` is below any idle window — so the
 * worktree could never be idle-reclaimed; an unusable `reclaimedAt` would read as reclaimed
 * after every use, blocking the same reclaim. Either reads as absent: the record drops (a
 * never-seen worktree the reclaim pass reseeds with `now`) or the field. The range test also
 * admits in-range FUTURE stamps, so the reader's own horizon catches them: both stamps record
 * when something happened, never a deadline, and every writer stamps `Date.now()` at the
 * write — a stamp ahead of the reading clock was not written within any interval. A future
 * `lastUsedAt` keeps `now - lastUsedAt` negative, below any idle window (the worktree never
 * idle-reclaimable), and a future `reclaimedAt` fails `(reclaimedAt ?? 0) < lastUsedAt`
 * (blocking the same reclaim); each reads as absent beside the range guards. */
function readWorktreeRecord(value: unknown): WorktreeUseRecord | null {
  if (!isJsonObject(value)) return null;
  const now = Date.now();
  const lastUsedAt = dateStamp(value.lastUsedAt, undefined);
  if (lastUsedAt === undefined || lastUsedAt > now) return null;
  const rawReclaimedAt = dateStamp(value.reclaimedAt, undefined);
  const reclaimedAt =
    rawReclaimedAt !== undefined && rawReclaimedAt > now ? undefined : rawReclaimedAt;
  return reclaimedAt === undefined ? { lastUsedAt } : { lastUsedAt, reclaimedAt };
}

/** The durable registry, or an empty one when the file is missing or unreadable. Each entry is
 * read through readWorktreeRecord, so a foreign record or a non-finite timestamp is dropped
 * here rather than reaching the reclaim ordering — a worktree the read dropped reads as
 * never-seen, the same as one the registry never had. */
export function readWorktreeUse(root: string): WorktreeUseRegistry {
  const raw = readJsonFile<WorktreeUseRegistry>(worktreeUsePath(root));
  if (raw === null) return {};
  const registry: WorktreeUseRegistry = {};
  for (const [name, value] of Object.entries(raw)) {
    const record = readWorktreeRecord(value);
    if (record) registry[name] = record;
  }
  return registry;
}

/** Run `fn` holding the cross-process worktree-use lock. withStateLock creates the
 * `.tumwater/state/` parent first, since a CLI `tumwater reclaim` may write the registry
 * before any state write has made it. */
function withWorktreeUseLock<T>(root: string, fn: () => T): T {
  return withStateLock(worktreeUseLockPath(root), fn);
}

/** Read-modify-write the durable registry under the worktree-use lock: the one way a writer
 * changes a field without racing another process's edit (the orchestrator records a use
 * release while a CLI `tumwater reclaim` seeds or stamps a worktree). `change` returns whether
 * it changed anything; the file is rewritten only then, atomically. Returns the registry as
 * read under the lock. */
export function updateWorktreeUse(
  root: string,
  change: (registry: WorktreeUseRegistry) => boolean,
): WorktreeUseRegistry {
  return withWorktreeUseLock(root, () => {
    const registry = readWorktreeUse(root);
    if (change(registry)) writeJsonAtomic(worktreeUsePath(root), registry);
    return registry;
  });
}

/** `updateWorktreeUse`, but best-effort: the durable registry only orders reclaim (see the module
 * doc), so a write that fails — the lock times out behind a CLI `tumwater reclaim`, the state
 * volume is full — is warned and dropped rather than thrown. Both release paths use it:
 * `beginWorktreeUse`'s release and `releaseReclaim`, the latter in a `finally` after a reclaim.
 * Their bookkeeping must not become the caller's failure — a throw there would mask a successful
 * run, merge, or clean with a registry error. The in-process `uses`/`reclaiming` state is updated
 * before this runs, so only reclaim ordering degrades. */
function updateWorktreeUseBestEffort(
  root: string,
  change: (registry: WorktreeUseRegistry) => boolean,
): void {
  tryOrWarn(root, TUMWATER_SOURCE, "update the worktree-use registry", () => updateWorktreeUse(root, change));
}

/** True while a `useWorktree` body holds this worktree. */
export function isWorktreeInUse(dir: string): boolean {
  return (live.get(key(dir))?.uses ?? 0) > 0;
}

/** True while a reclaim owns this worktree (between `claimForReclaim` and `releaseReclaim`). */
export function isReclaimInProgress(dir: string): boolean {
  return live.get(key(dir))?.reclaiming != null;
}

/** Mark `dir` in use, waiting for any in-progress reclaim to release first. Returns a release
 * function that must run exactly once; the second and later calls are no-ops. The release
 * records `lastUsedAt` so the durable ordering reflects every completed use. */
export async function beginWorktreeUse(root: string, dir: string): Promise<() => void> {
  const e = liveEntry(dir);
  if (e.reclaiming) await e.reclaiming;
  e.uses += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    e.uses -= 1;
    recordUse(root, dir, Date.now());
  };
}

/** Run `fn` with `dir` held in use, releasing when it settles (even on a throw). The one way
 * wrapped sites should hold a worktree. */
export async function useWorktree<T>(
  root: string,
  dir: string,
  fn: () => Promise<T> | T,
): Promise<T> {
  const release = await beginWorktreeUse(root, dir);
  try {
    return await fn();
  } finally {
    release();
  }
}

/** Try to claim `dir` for reclamation. Returns false while a use holds it or another reclaim
 * already owns it. On true the caller must call `releaseReclaim` when the clean settles. */
export function claimForReclaim(dir: string): boolean {
  const e = liveEntry(dir);
  if (e.uses > 0 || e.reclaiming) return false;
  let settle!: () => void;
  e.reclaiming = new Promise<void>((resolve) => {
    settle = resolve;
  });
  e.settleReclaim = settle;
  return true;
}

/** Release a reclaim claimed by `claimForReclaim`, settling any `useWorktree` waiting on it and
 * recording `reclaimedAt`. Safe to call even when the clean threw: the `finally` that calls it
 * is what matters. */
export function releaseReclaim(root: string, dir: string, at: number): void {
  const e = live.get(key(dir));
  if (e?.reclaiming) {
    const settle = e.settleReclaim;
    e.reclaiming = null;
    e.settleReclaim = undefined;
    settle?.();
  }
  const name = path.basename(path.resolve(dir));
  updateWorktreeUseBestEffort(root, (registry) => {
    registry[name] = { lastUsedAt: registry[name]?.lastUsedAt ?? at, reclaimedAt: at };
    return true;
  });
}

function recordUse(root: string, dir: string, at: number): void {
  const name = path.basename(path.resolve(dir));
  updateWorktreeUseBestEffort(root, (registry) => {
    registry[name] = { ...registry[name], lastUsedAt: at };
    return true;
  });
}
