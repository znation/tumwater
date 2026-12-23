import { readJsonFile, writeJsonAtomic } from "../files/json-files.js";
import { stringList } from "../files/json-object.js";
import { cachedJsonBodyByStat, type StatKeyedValue } from "../files/stat-cache.js";
import { removeIfPresent, removeQuiet } from "../files/files.js";
import { withStateLock } from "../concurrency/lock.js";
import { dateStamp } from "../text/datetime.js";
import { collapseWhitespace, truncate } from "../text/text.js";
import { pausedPath, pausedRolesLockPath, pausedRolesPath, scheduledStopPath } from "../paths.js";
import { pendingScheduledWakes } from "../operator/operator-requests.js";
import { canonicalRoleId } from "../roles/legacy-role-ids.js";

/** The operator pause markers: the team-wide pause (`tumwater pause`/`resume`) and the
 * per-role pause set (`pause --role <id>`/`resume --role <id>`), their writers and read-side
 * wrappers together so producer (CLI, GUI) and every consumer read one module. The running
 * orchestrator's info file is the other team-state domain and lives in
 * team-orchestrator-info.ts. */

/** The team pause marker read once as the standing pause it represents: non-null while the
 * operator's pause stands, null when absent/unreadable/expired. Snapshot-style callers that
 * need both "is the team paused" and its deadline read this once instead of paying two
 * full marker reads (isTeamPaused + pausedUntil each re-read the same file) per poll —
 * the GUI polls snapshot every second. Never throws (a missing .tumwater/ reads
 * null). Lives here beside the read-half wrappers below: one module, one marker, one read
 * per poll per observer. */
export function standingTeamPause(root: string): PauseMarker | null {
  return standingMarker(pausedPath(root));
}

/** True while the operator has paused the team (`tumwater pause` wrote its marker). The
 * marker is persistent state, not a one-shot request: presence means paused until `resume`
 * removes it — pausing before startup starts an already-paused team. Never throws (a missing
 * .tumwater/ reads false). Lives here because both the scheduler and every observer must
 * evaluate it from disk without importing each other's modules — the same "single
 * definition" rule that put the daily-cost budget in src/budget/budget.ts. */
export function isTeamPaused(root: string): boolean {
  return standingTeamPause(root) !== null;
}

/** The body shape of both pause markers: the write instant plus, for a timed pause
 * (`tumwater pause [--role <id>] --for <duration>`), the ms-epoch deadline. One shared
 * deadline per marker — a set is paused or it is not, and each new pause write carries its
 * own `until` (the last write winning), so per-role deadlines would buy a map plus per-role
 * transition logic for no observed need. The TEAM marker alone may also carry the
 * operator's one-line `reason` (`tumwater pause --reason <text>`): same last-write-wins
 * rule as `until`, and a pause written without one clears a stale reason — the reason is
 * the note on THIS pause, not a standing team property. The per-role marker body
 * (`pauseRole`'s {roles, at, until}) stays anonymous: a per-role reason would need a
 * per-role map for no observed need. */
interface PauseMarker {
  at: number;
  until?: number;
  reason?: string;
}

/** The parsed body of one marker/state file, keyed by the file's own stat — the same
 * stat-keyed contract cachedByStat gives every observer that polls a slowly-changing file.
 * The three pause/stop markers are read fresh (read + parse) by the orchestrator's per-cycle
 * gate poll and by every per-second status snapshot; none changes faster than an operator
 * command, so an unchanged marker now costs one stat instead of a read + JSON.parse each poll.
 * Writes go through writeJsonAtomic's tmp+rename (or writeJsonFile's plain overwrite), both of
 * which bump dev/ino/mtime/size, so a refresh invalidates exactly like any edit. Time-based
 * expiry is NOT cached here: only the raw body is, and each caller re-applies its own
 * `Date.now()` comparison on a per-call clone, so an expired `until` still reads as unpaused
 * on the very poll it lapses. Bounded inside cachedByStat. */
const markerBodyCache = new Map<string, StatKeyedValue<Record<string, unknown>>>();

/** Serve `file`'s parsed JSON-object body from markerBodyCache: null when the file is missing,
 * unreadable, or not a plain object — the same no-data policy as readJsonFile — and a fresh
 * per-call object (a shallow copy) so callers can fold/mutate the result without poisoning a
 * later poll (standingMarker deletes `until`/`reason` off its result). Never throws. */
function readMarkerBody(file: string): Record<string, unknown> | null {
  return cachedJsonBodyByStat(markerBodyCache, file);
}

/** The reason cap every writer of a pause reason shares (chars): one constant so the CLI
 * path and any later GUI path cannot drift on how long an operator note may be — a writer
 * that wants to state the reason reads it back trimmed by this same cap, never its own. */
export const PAUSE_REASON_MAX = 200;

/** Read a pause marker as the standing pause it represents: null when the file is missing,
 * unreadable, or carries an `until` in the past. The expiry rule is the read side of the
 * timed pause: every consumer (scheduler, dashboards, a follow-up `pause`) treats an expired
 * marker as absent, so the deadline releases the pause with no new scheduler code — the
 * orchestrator's poll-diff sees an ordinary unpaused transition. Never throws. The reason is
 * folded and capped here too — the same shape pauseTeam writes — so the marker's reason
 * reads as the operator's one-line why whoever wrote it: a pause standing across the
 * write-side fold (or a hand edit) must not hand the status header's badge a raw newline
 * (BUGS.md 2026-09-30). A non-string reason reads as no reason — src/files/json-files.ts's
 * wrong-shape-reads-as-absent policy — and the type guard is what keeps this function's
 * never-throws contract intact: normalizePauseReason would throw on a number or object,
 * and this read sits on the scheduler's per-cycle isTeamPaused poll and every dashboard
 * snapshot.
 *
 * A corrupt `until` — a hand edit's `1e999` (Infinity), a negative, or a past-Date-range
 * finite one like `1e16` (one digit past Date's ±8.64e15 range, whose `new Date` is Invalid)
 * — is the same wrong-shape read: dateStamp drops it, so the marker stands as an indefinite
 * pause rather than a pause that never lapses with its countdown rendered `Infinityd` or
 * `NaN`. The team stays stopped — a corrupt deadline must not resume it — but it no longer
 * claims a deadline no clock can reach. */
function standingMarker(path: string): PauseMarker | null {
  const m = readMarkerBody(path) as PauseMarker | null;
  if (!m || typeof m.at !== "number") return null;
  const until = dateStamp(m.until, undefined);
  if (until !== undefined && until <= Date.now()) return null;
  if (until === undefined) delete m.until;
  else m.until = until;
  const folded =
    typeof m.reason === "string" ? normalizePauseReason(m.reason) : undefined;
  if (folded) m.reason = folded;
  else delete m.reason;
  return m;
}

/** The team marker's standing deadline (ms epoch) while a timed pause holds; undefined when
 * the team is not timed-paused — no marker, an indefinite `pause` (no `until`), or an expired
 * `until` (standingMarker already reads that as unpaused, so the field cannot outlive the
 * pause it describes). Team-scoped on purpose: the TEAM marker's deadline is what a header
 * badge may claim, since only it covers the whole team. Lives here beside isTeamPaused —
 * one module for every marker consumer. */
export function pausedUntil(root: string): number | undefined {
  return standingTeamPause(root)?.until;
}

/** The standing team pause's operator reason (`tumwater pause --reason <text>`), undefined
 * when the team is not paused or the standing pause carries none — same read (and the same
 * never-throws, expiry-honoring contract) as pausedUntil beside which it lives, so a caller
 * wanting both pays one standingTeamPause read, not two. */
export function pausedReason(root: string): string | undefined {
  return standingTeamPause(root)?.reason;
}

/** Fold an operator pause reason to the one line every pause surface renders (the marker
 * doc's "one-line reason", the status header's badge, the alerts title, the CLI's
 * confirmation): whitespace runs — newlines, tabs — collapse to single spaces and the ends
 * trim, undefined when nothing but whitespace remains. The result is capped at
 * PAUSE_REASON_MAX here, through text.ts's surrogate-safe truncate (which backs off a cut
 * that would split an astral character and marks the cut with an ellipsis), so the CLI
 * confirmation, the marker, and every read side quote the same bounded line — a cap applied
 * only at the writer let `pause --reason <over-cap text>` print a note longer than the one
 * persisted. One home beside pauseTeam so the CLI path and any later GUI writer cannot
 * drift on the shape the marker stores. */
export function normalizePauseReason(reason: string | undefined): string | undefined {
  const oneLine = reason === undefined ? undefined : collapseWhitespace(reason);
  return oneLine ? truncate(oneLine, PAUSE_REASON_MAX) : undefined;
}

/** Pause the team by writing its marker, the writer half of isTeamPaused's contract; the
 * marker format ({ at: number }, pretty-printed JSON) is the one `tumwater pause` has always
 * written. `reason` is the operator's one-line why (`tumwater pause --reason <text>`):
 * folded to one line and capped at PAUSE_REASON_MAX (both normalizePauseReason) — the
 * single shape every writer shares — and persisted only when non-empty, so a pause written
 * without one clears a stale reason (the same last-write-wins rule as `until`: a fresh
 * pause write carries its own note). Returns whether this call changed state: false when an
 * indefinite pause lands on an already-standing one, so the CLI can report "already paused"
 * and the dashboard's toggle stays idempotent — a no-op never touches the standing reason
 * (a timed `--for` on a standing pause overwrites the deadline instead). Lives here beside
 * isTeamPaused so the producer (CLI, GUI) and every consumer read the same path. */
export function pauseTeam(root: string, untilMs?: number, reason?: string): boolean {
  const marker = pausedPath(root);
  // An already-standing pause is the idempotent no-op it has always been — except under a
  // fresh `--for`, which overwrites the deadline (extend or shorten): the operator asked for
  // a timed pause, not for a no-op. An expired marker is not standing (standingMarker), so a
  // pause after expiry reports a fresh pause, never the stale "already paused".
  const standing = standingMarker(marker);
  if (standing && untilMs === undefined) return false;
  const trimmed = normalizePauseReason(reason);
  const body: PauseMarker =
    untilMs === undefined ? { at: Date.now() } : { at: Date.now(), until: untilMs };
  if (trimmed) body.reason = trimmed;
  writeJsonAtomic(marker, body);
  return true;
}

/** Resume the team by removing its marker (a no-op if absent); returns whether a marker was
 * there to lift, mirroring pauseTeam's changed-state contract. Uses removeIfPresent's
 * never-throws delete: a marker vanishing between the check and the unlink is success, not a
 * failure worth surfacing from a toggle. */
export function resumeTeam(root: string): boolean {
  return removeIfPresent(pausedPath(root));
}

/** Schedule a graceful team stop at `untilMs` (epoch ms): `tumwater stop --in`. Overwrites the
 * marker, so the last write wins. */
export function scheduleStop(root: string, untilMs: number): void {
  writeJsonAtomic(scheduledStopPath(root), { at: Date.now(), until: untilMs });
}

/** The scheduled stop's deadline (epoch ms), or undefined. Never throws: a missing,
 * unreadable, or corrupt-deadline marker (non-finite, negative, or past Date's ±8.64e15
 * range) reads as no stop scheduled — never a phantom countdown or an instant stop. */
export function scheduledStopAt(root: string): number | undefined {
  const body = readMarkerBody(scheduledStopPath(root)) as { until?: unknown } | null;
  return body === null ? undefined : dateStamp(body.until, undefined);
}

/** Drop the scheduled stop; returns whether a marker was there (resumeTeam's contract). */
export function cancelScheduledStop(root: string): boolean {
  return removeIfPresent(scheduledStopPath(root));
}

/** The roles the operator has individually paused (`tumwater pause --role <id>`): a role in
 * this set starts no new runs — in-flight ones finish, every other role keeps running, the
 * director included (the operator named it deliberately). Never throws, like isTeamPaused:
 * a missing or unreadable file reads as no paused roles, so observers (scheduler, dashboards)
 * can poll it every cycle without a guard. Lives here beside pauseTeam for the same
 * single-definition reason: producer (CLI, GUI) and every consumer read one module. */
export function pausedRoles(root: string): string[] {
  return readPausedRoles(pausedRolesPath(root)).roles;
}

/** The paused-roles set and its shared deadline from one read, `until` dropped when the set is
 * empty — the rule pausedRolesUntil applies, so a poll sees a consistent pair. */
export function standingRolePause(root: string): { roles: string[]; until?: number } {
  const { roles, until } = readPausedRoles(pausedRolesPath(root));
  return roles.length > 0 ? { roles, until } : { roles };
}

/** The paused-roles marker's future shared deadline (`pause --role <id> --for` wrote it), only
 * while the set is non-empty; undefined for a standing pause, no pause, or after expiry. Shares
 * readPausedRoles with pausedRoles so the set and its deadline cannot disagree. */
export function pausedRolesUntil(root: string): number | undefined {
  const { roles, until } = readPausedRoles(pausedRolesPath(root));
  return roles.length > 0 ? until : undefined;
}

/** The earliest pending scheduled wake (`tumwater wake --in <duration>`): the roles its marker
 * names and the deadline (ms epoch) it fires at, so status surfaces can show it — the marker is
 * otherwise invisible until `consumeWakeRequest` applies it. Undefined when no scheduled wake
 * is pending (expired deadlines are the consumer's to apply within a poll; corrupt markers are
 * skipped). A pure reader over `pendingScheduledWakes`: only the consumer removes a marker. */
export function scheduledWake(root: string, now: number): { wakeId: string; roles: string[]; atMs: number } | undefined {
  return scheduledWakes(root, now)[0];
}

/** Every pending scheduled wake, earliest first — the list `scheduledWake` takes the head of.
 * The same pure reader over `pendingScheduledWakes`: only the consumer removes a marker. Each
 * row carries its `wakeId` (the marker file's stem, the identity `wake --cancel --expect-id`
 * compares) beside the roles and deadline. */
export function scheduledWakes(root: string, now: number): { wakeId: string; roles: string[]; atMs: number }[] {
  return pendingScheduledWakes(root, now);
}

function readPausedRoles(path: string): { roles: string[]; until?: number } {
  const state = readMarkerBody(path) as { roles: unknown; at: number; until?: number } | null;
  if (!state) return { roles: [] };
  // A corrupt `until` is ignored, the same wrong-shape read standingMarker applies (dateStamp
  // drops non-finite, negative, or past-Date-range values): the set stays paused, but on no
  // deadline, so a corrupt value cannot expire the roles it was meant to hold.
  const until = dateStamp(state.until, undefined);
  if (until !== undefined && until <= Date.now()) return { roles: [] };
  return { roles: stringList(state.roles).map((r) => canonicalRoleId(r)), until };
}

/** The paused-roles marker is structured state several processes rewrite read-modify-write
 * (the CLI's pause/resume --role and the dashboard's per-row toggle are separate processes),
 * and writeJsonAtomic's last-writer-wins policy — correct for overwrite-style state — silently
 * drops one caller's pause when two whole-set writes race. These writers therefore serialize
 * through withStateLock (src/concurrency/lock.ts), the same mkdir-and-pid mutex the merge
 * path uses,
 * so the crash-recovery rules (dead pid, no-pid grace, age) and the ownership-checked release are
 * the tested ones rather than a second hand-rolled lockfile protocol. A lock that cannot be
 * acquired within PAUSED_ROLES_LOCK_TIMEOUT_MS throws rather than writing unlocked — a pause
 * that silently fails to hold is worse than a pause that reports an error. The bound is long
 * enough to out-wait the no-pid grace that recovers a creator crashed mid-acquire, short
 * enough that a wedged holder costs an operator command seconds, not minutes. */
const PAUSED_ROLES_LOCK_TIMEOUT_MS = 10_000;

/** Run `fn` while holding the exclusive cross-process lock on the paused-roles marker. */
function withPausedRolesLock<T>(root: string, fn: () => T): T {
  // withStateLock creates the state dir the lock sits in (pause/resume may run
  // before any marker write).
  return withStateLock(pausedRolesLockPath(root), fn, PAUSED_ROLES_LOCK_TIMEOUT_MS);
}

/** The paused-roles marker's standing shared deadline, read raw so the rewrite paths can carry
 * it forward: pauseRole's fresh-add and resumeRole's remaining-set write rebuild the marker
 * body from scratch, and dropping the field there silently converted the other paused roles'
 * timed pause into a standing one — the operator's `--for` auto-resume promise revoked by a
 * command that named a different role (BUGS.md 2026-09-30). undefined when the file is
 * missing, unreadable, or carries no `until` — or a non-numeric, corrupt (non-finite,
 * negative, or past-Date-range), or already-expired one, the same wrong-shape-reads-as-absent
 * discipline standingMarker applies to the
 * team marker. Dropping a non-finite value here matters beyond the read: a rewrite carries
 * this value into the next marker body, where JSON.stringify turns Infinity into null — which
 * the expiry rule then reads as a past deadline and resumes every role. */
function standingRolesUntil(path: string): number | undefined {
  const state = readJsonFile<{ until?: unknown }>(path);
  const until = dateStamp(state?.until, undefined);
  return until !== undefined && until > Date.now() ? until : undefined;
}

/** Write the paused-roles marker body — the roles set plus the optional shared `until` — the
 * one shape all three rewrite paths emit: a fresh join, a `--for` overwrite on an already-
 * paused role, and resumeRole's survivor rewrite. Each rebuilds the body from scratch, so
 * pinning the shape here keeps the `until`-carrying rule (the standing shared deadline a
 * fresh join and the survivors must keep — BUGS.md 2026-09-30) from being dropped in one
 * branch while another preserves it. Callers keep the last-removal delete: resumeRole's
 * empty set removes the file, not an empty marker. */
function writePausedRoles(path: string, roles: string[], until: number | undefined): void {
  writeJsonAtomic(
    path,
    until === undefined ? { roles, at: Date.now() } : { roles, at: Date.now(), until },
  );
}

/** Pause one role by adding it to the paused-roles marker; returns whether this call changed
 * state (false when the role was already paused — idempotent like pauseTeam, so the CLI and
 * a dashboard toggle can report "already paused"). Custom-role ids are stored verbatim: the
 * marker must survive config edits, which is why callers resolve built-in ids without
 * touching tumwater.json (namedRole in src/cli/cli-operator-commands.ts). */
export function pauseRole(root: string, role: string, untilMs?: number): boolean {
  return withPausedRolesLock(root, () => {
    const path = pausedRolesPath(root);
    // pausedRoles already reads an expired marker as the empty set, so a pause after expiry
    // starts a fresh set (the expired members auto-resumed; re-listing them would re-pause
    // roles the operator's deadline already released) and reports a fresh pause.
    const current = pausedRoles(root);
    if (current.includes(role)) {
      if (untilMs === undefined) return false;
      // The deadline is the marker's one shared field: a fresh `--for` overwrites it —
      // extend or shorten — rather than no-oping behind "already paused".
      writePausedRoles(path, current, untilMs);
      return true;
    }
    // A standing join keeps the set's standing shared deadline: this write rebuilds the
    // marker body, and dropping the field here would silently convert the already-paused
    // roles' timed pause into a standing one (BUGS.md 2026-09-30). A `--for` on this call
    // overwrites, the same last-write-wins rule as the branch above.
    const joinUntil = untilMs ?? standingRolesUntil(path);
    writePausedRoles(path, [...current, role], joinUntil);
    return true;
  });
}

/** Resume one role by removing it from the paused-roles marker; returns whether it was there
 * to lift (resume's changed-state contract, mirroring resumeTeam). The last removal deletes
 * the file outright, so a fully-resumed team leaves no marker behind for observers to read. */
export function resumeRole(root: string, role: string): boolean {
  return withPausedRolesLock(root, () => {
    const current = pausedRoles(root);
    if (!current.includes(role)) return false;
    const remaining = current.filter((r) => r !== role);
    if (remaining.length === 0) removeQuiet(pausedRolesPath(root));
    else {
      // The survivors keep the set's standing shared deadline (BUGS.md 2026-09-30): this
      // rewrite rebuilds the marker body, and a dropped `until` would stand the remaining
      // roles' timed pause up past the deadline their operator set. Only the last removal
      // drops the field, with the marker itself.
      const until = standingRolesUntil(pausedRolesPath(root));
      writePausedRoles(pausedRolesPath(root), remaining, until);
    }
    return true;
  });
}
