/** The persisted slot layout of the worktree pool (plans/worktree-pool.md): which
 * `.tumwater/worktrees/_slot-<n>` checkouts exist, who leases each, and which role each is pinned
 * for. Kept in its own module, apart from the pool's lease machinery, so the readers that run in
 * OTHER processes — `tumwater diff` (and the GUI's `/api/diff`) and `retire` — can resolve a
 * role's checkout from slots.json without importing the orchestrator's pool.
 *
 * Every read-modify-write goes through withStateLock on the lock beside the file, because `retire`
 * writes it from the CLI process while the orchestrator may be leasing from its own. */

import fs from "node:fs";
import path from "node:path";
import { readJsonFile, writeJsonAtomic } from "../files/json-files.js";
import { isJsonObject, nonNegativeNumber } from "../files/json-object.js";
import { dateStamp, stampAtOrBefore } from "../text/datetime.js";
import { withStateLock } from "../concurrency/lock.js";
import { slotsLockPath, slotsStatePath, worktreePath, worktreesDir } from "../paths.js";
import { isUsableWorktree } from "./worktree.js";
import { CUSTOM_NAME_RE } from "../config/config-schema.js";
import { canonicalRoleId } from "../roles/legacy-role-ids.js";

/** A live claim on one slot: the role and purpose using it, when the lease began, and the
 * orchestrator pid that owns it. A lease whose pid is not the running process is dead. */
/** Why a slot is leased: a role's `run`, a change's `verify`, or the second slot a verify leases to
 * run its gate check alongside the reviewer (`verify-check`). */
export type SlotPurpose = "run" | "verify" | "verify-check";

interface SlotLease {
  role: string;
  purpose: SlotPurpose;
  since: number;
  pid: number;
}

/** One pooled slot's durable record. `lastRole` and `lastReleasedAt` drive the pool's
 * most-recently-released affinity when the slot is free. */
export interface SlotRecord {
  dir: string;
  lease: SlotLease | null;
  pinnedFor: string | null;
  /** When the current pin began (epoch ms), or null/absent when unpinned or written before
   * this field existed — doctor warns only on a pin it can date. */
  pinnedAt?: number | null;
  lastRole: string | null;
  lastReleasedAt: number | null;
  /** The role whose run gave the slot up without settling its worktree: an exception escaped
   * the run, or its process died holding the lease. Uncommitted edits found here are that
   * role's unfinished work, which its next run gets back (slot-salvage.ts). Null when the last
   * holder settled its worktree or was not a role run, and on records older than the field. */
  unsettledRun?: string | null;
}

/** The whole persisted pool. */
export interface SlotsState {
  slots: SlotRecord[];
}

/** Run `fn` holding the cross-process slots lock. withStateLock creates the `.tumwater/state/`
 * parent first, since a reader or `retire` may run before any state write has made it. */
function withSlotsLock<T>(root: string, fn: () => T): T {
  return withStateLock(slotsLockPath(root), fn);
}

/** The pool layout, or an empty one when the file is missing or unreadable. Each entry must
 * be a plain object naming a `dir` string: a stray `null`/scalar, or an object without a
 * readable `dir`, cannot name a slot, and roleWorktreeDir/slotForDir read every entry's
 * fields directly — one malformed element once threw `Cannot read properties of null`
 * straight into `tumwater diff` and the dashboard's /api/diff. Dropping only the unreadable
 * entries follows readJsonFile's no-data policy for the file as a whole: the good slots stay,
 * the reader and the operator view degrade instead of crashing. Each readable entry's known
 * fields are defaulted by readSlotRecord (a `lease` that is not a complete claim reads as no
 * lease, and pinnedFor/lastRole/lastReleasedAt/unsettledRun as null), while any field it does
 * not know rides along so an update's read-modify-write still round-trips it. A record whose
 * `dir` is not a direct child of the project's worktrees directory reads as absent too (see
 * isOwnedSlotDir): the field is hand-editable and every reader uses it as a real path, so a
 * foreign value must never reach one. */

export function readSlotsState(root: string): SlotsState {
  const state = readJsonFile<SlotsState>(slotsStatePath(root));
  if (state === null || !Array.isArray(state.slots)) return { slots: [] };
  // One shared `now` instant for every record's stamp horizon, so one read cannot straddle a
  // clock tick (stampAtOrBefore's `now` parameter).
  const now = Date.now();
  return {
    slots: state.slots
      .map((slot) => readSlotRecord(slot, now))
      .filter((slot): slot is SlotRecord => slot !== null && isOwnedSlotDir(root, slot.dir)),
  };
}

/** Whether a persisted slot record's `dir` names a direct child of this project's worktrees
 * directory. slots.json is hand-editable, and `dir` is used as a real path downstream — the
 * checkout cwd `ensureDetachedWorktree` resets and `removeWorktreeDir`/`removeTree` deletes on
 * release — so a foreign value (an absolute path outside the team root, a `..` traversal) would
 * send git work and a recursive removal outside the team root. The note isCanonicalSlotDir gives
 * (a `_slot-<n>` basename) does not settle this: `/elsewhere/_slot-1` passes it. Every writer
 * constructs `dir` as `path.join(worktreesDir(root), name)` — pooled slots and the startup
 * migration's legacy role dirs alike — so a direct-child string check is exactly the shape the
 * file legitimately holds, and a record failing it is dropped at read (and so out of the file on
 * the next write) instead of being deleted from disk: removal sinks only ever see owned dirs. */
function isOwnedSlotDir(root: string, dir: string): boolean {
  const base = worktreesDir(root);
  const name = path.basename(dir);
  if (dir === base || name === "" || name === "." || name === "..") return false;
  const parent = path.dirname(dir);
  if (parent === base) return true;
  // A different spelling of the same directory: a CLI child process's cwd is the getcwd spelling
  // of the directory the writer used (macOS `/var` is `/private/var`, so the two differ as
  // strings and name one dir). Compare each path's deepest existing ancestor's realpath plus the
  // not-yet-existing suffix below it, so a record whose slot directory is already gone (the
  // pin-outlives-a-dead-checkout case retire handles) still reads against its own root's
  // spelling.
  const a = realpathTail(parent);
  const b = realpathTail(base);
  return a.head === b.head && a.tail === b.tail;
}

/** The realpath of the deepest existing ancestor of `p`, plus the suffix below it that does not
 * exist yet (empty when `p` exists). A missing directory has the same physical location under
 * either spelling of its ancestors, so this settles same-dir-ness for a gone slot too. */
function realpathTail(p: string): { head: string; tail: string } {
  let dir = p;
  const missing: string[] = [];
  for (;;) {
    try {
      return { head: fs.realpathSync(dir), tail: missing.join(path.sep) };
    } catch {
      const parent = path.dirname(dir);
      if (parent === dir) return { head: path.resolve(dir), tail: missing.join(path.sep) };
      missing.unshift(path.basename(dir));
      dir = parent;
    }
  }
}

/** True when a persisted `lease` is a complete claim: role string, purpose, since, and owner
 * pid. Anything less cannot name a live owner, so it reads as no lease and the pool frees the
 * slot — without this, clearDeadLeases read `.pid` off an undefined lease and threw
 * `Cannot read properties of undefined` straight into the pool's claim. The numbers go
 * through guarded reads, not a bare `typeof`: `since` through dateStamp — the non-negative
 * finite floor plus Date's range test, so a hand edit's `1e999` (Infinity) and a finite
 * `1e16` (past every clock's reach) alike make the claim incomplete and free the slot —
 * and the owner pid through nonNegativeNumber, because a non-finite owner pid looks live to
 * the cross-process readers (roleWorktreeDir, status-data) that do not run the pool's own
 * clearDeadLeases. The `since` read keeps `dateStamp` deliberately — no in-range-future
 * horizon: clearDeadLeases frees a lease on the owner pid alone, and no consumer folds
 * `since` into now-minus arithmetic (the pool reads lease.pid/role/purpose), so a future
 * `since` harms no gate the way a future `pinnedAt` or `lastReleasedAt` does. */
function isSlotLease(value: unknown): boolean {
  return (
    isJsonObject(value) &&
    typeof value.role === "string" &&
    (value.purpose === "run" || value.purpose === "verify" || value.purpose === "verify-check" || value.purpose === "tick" || value.purpose === "vet") && // vocabulary-ok: legacy value read from old files
    dateStamp(value.since, null) !== null &&
    nonNegativeNumber(value.pid, null) !== null
  );
}

/** A lease an older build wrote carries the pre-rename purpose names; read them as
 * `run`/`verify`. */
function readSlotLease(lease: unknown): SlotLease {
  const l = lease as { purpose: string; role: string };
  const purpose = l.purpose === "tick" ? "run" : l.purpose === "vet" ? "verify" : l.purpose; // vocabulary-ok: legacy value read from old files
  return { ...l, role: canonicalRoleId(l.role), purpose } as SlotLease;
}

/** Coerce one persisted entry into a SlotRecord, defaulting the known fields a hand edit or an
 * older writer may omit. Each field is the value or its empty form, so a record missing
 * `pinnedFor` is not frozen as permanently pinned (chooseSlot treats `!== null` as pinned),
 * and each timestamp is read through a stamp gate. `pinnedAt` and `lastReleasedAt` are event
 * stamps, read through `stampAtOrBefore` — the non-negative finite floor, Date's ±8.64e15
 * range test, and the in-range-future horizon, all against this read's shared `now`: a hand
 * edit's `1e999` parses to Infinity and a finite `1e16` is past every clock's reach, and an
 * out-of-range `pinnedAt` is a pin no stale-check can age past (doctor would render a
 * `-Infinity` pin as `Infinityh` old, or never notice a `+Infinity` or a year-318870 one)
 * while an out-of-range `lastReleasedAt` sorts the slot as released after everything forever,
 * so the prune never retires it — and an IN-RANGE-FUTURE stamp escapes those same gates the
 * same way: doctor's stale-pin filter folds `now - pinnedAt` (never aging a future pin) and
 * the most-recently-released affinity compares `lastReleasedAt` (a future one wins forever),
 * so both heal to null. Unknown fields ride
 * along via the spread — the same read-the-usable-part policy the `dir` check applies. */
function readSlotRecord(slot: unknown, now: number): SlotRecord | null {
  if (!isJsonObject(slot) || typeof slot.dir !== "string") return null;
  return {
    ...slot,
    dir: slot.dir,
    lease: isSlotLease(slot.lease) ? readSlotLease(slot.lease) : null,
    pinnedFor: roleIdOrNull(slot.pinnedFor),
    // Absent stays absent (an older writer's shape is preserved); present-but-foreign is null.
    pinnedAt: slot.pinnedAt === undefined ? undefined : stampAtOrBefore(slot.pinnedAt, null, now),
    lastRole: roleIdOrNull(slot.lastRole),
    lastReleasedAt: stampAtOrBefore(slot.lastReleasedAt, null, now),
    unsettledRun: roleIdOrNull(slot.unsettledRun),
  };
}

/** A string role id read from a persisted slot record, canonicalized, or null when absent
 * or foreign. The three canonical-id fields of SlotRecord (pinnedFor, lastRole,
 * unsettledRun) share this one read, so they cannot drift on how a non-string or legacy id
 * reads: a non-string rides along as null (a hand edit or older writer that dropped the
 * field must not name a role), and a legacy id resolves through canonicalRoleId like every
 * reader here. A value that is not a plausible id (a hand edit, or a stale file from a build
 * that wrote one raw into a path — salvagePendingDir, sessionDir, inboxDir all join it) is
 * dropped as null instead of being joined onto a path. Id shape is CUSTOM_NAME_RE, the same
 * rule config validation applies to a role name, so the state reader and the config cannot
 * disagree on which ids are safe to join onto a path. */
function roleIdOrNull(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = canonicalRoleId(value);
  return CUSTOM_NAME_RE.test(id) ? id : null;
}

function writeSlotsStateUnlocked(root: string, state: SlotsState): void {
  writeJsonAtomic(slotsStatePath(root), state);
}

/** Replace the pool layout, serialized against competing writers. */
export function writeSlotsState(root: string, state: SlotsState): void {
  withSlotsLock(root, () => writeSlotsStateUnlocked(root, state));
}

/** Read-modify-write the pool layout under the slots lock: the one way a caller changes one
 * field without racing another process's edit. */
export function updateSlotsState(root: string, change: (state: SlotsState) => void): void {
  withSlotsLock(root, () => {
    const state = readSlotsState(root);
    change(state);
    writeSlotsStateUnlocked(root, state);
  });
}

/** The slot record whose `dir` is `dir`, or undefined when no slot lives there. */
export function slotForDir(root: string, dir: string): SlotRecord | undefined {
  return readSlotsState(root).slots.find((slot) => slot.dir === dir);
}

/** The directory holding a role's checkout, resolved from other processes' point of view
 * (plans/worktree-pool.md, "Readers find a role's checkout"): a slot listed as leased by the role
 * for a run, or pinned for the role, wins; otherwise the legacy `worktreePath` when it is a
 * usable worktree; otherwise null (the reader's "absent" state). Changes no behavior until role
 * runs lease slots (part 4/5), because nothing writes those leases yet. */
export async function roleWorktreeDir(root: string, role: string): Promise<string | null> {
  const slots = readSlotsState(root).slots;
  const leased = slots.find((slot) => slot.lease?.role === role && slot.lease.purpose === "run");
  if (leased !== undefined) return leased.dir;
  const pinned = slots.find((slot) => slot.pinnedFor === role);
  if (pinned !== undefined) return pinned.dir;
  const legacy = worktreePath(root, role);
  return (await isUsableWorktree(legacy)) ? legacy : null;
}
