import type { ReviewingRun, RunnerState } from "./runner-state-types.js";
import { freshRunnerState } from "./runner-state.js";
import { SKIP_REASONS } from "./runner-state-types.js";
import { dirEntryNames } from "../files/files.js";
import { readJsonFile } from "../files/json-files.js";
import { isJsonObject, nonNegativeNumber, validEntries } from "../files/json-object.js";
import { dateStamp, stampAtOrBefore } from "../text/datetime.js";
import { cachedByStat, type StatKeyedValue } from "../files/stat-cache.js";
import { stateDir, statePath } from "../paths.js";
import { baseRoleOf } from "../roles/runner-ids.js";
import { allRoleIds } from "../roles/roles.js";

/** The read side of the runner's persisted state: the tolerant load of one role's file (heals
 * every field a hand edit or an older build could leave unusable, and renames the keys an older
 * build wrote), the live-claim scan over every role's file, and the live in-flight review-run
 * scan (reviewingRuns) the observers' reviewing state derives from. The published type lives in
 * runner-state-types.ts; the fresh-state defaults, the atomic save and zeroCounters stay in
 * runner-state.ts. */

/** A persisted numeric field, healed to a finite non-negative number (the fallback when it is
 * absent, foreign, NaN/±Infinity, or negative). Every numeric field on RunnerState — top-level or
 * inside one of the nested records below — is a count, a duration, an epoch-ms stamp, or an
 * amount, so zero is the only sensible repair; the `run-usage.ts` and `budget.ts` writers floor
 * the same three quantities they own. A guard count (mergeConflicts) heals to 0 like the rest:
 * a corrupt tally re-accumulates from the next attempt, the same "the field is unusable, start
 * the count over" repair the top-level heal already gives the error streak. */
function healNumber(value: unknown, fallback: number): number {
  return nonNegativeNumber(value, fallback);
}

/** Heal the per-pair daily spend map: a non-object reads as `{}`, entries that are not
 * non-negative finite numbers drop, and a `__proto__` key stays an own property. */
function healPairCosts(value: unknown): Record<string, number> {
  return validEntries(value, (v): v is number => nonNegativeNumber(v, -1) >= 0);
}

/** Heal one OPTIONAL numeric field of a persisted record in place, preserving the field's
 * absent shape: an absent field stays absent (an older state file with no such field reads
 * unchanged), while a present field heals by healNumber's rule. Every optional numeric field
 * loadRunnerState repairs — the eight top-level stamps/streaks and conflictHandback.round —
 * goes through this one guard, so the "absent stays absent" repair cannot be dropped from
 * one field while another keeps it. */
function healOptionalNumber<T extends object, K extends keyof T>(rec: T, key: K): void {
  const value = rec[key];
  if (value !== undefined) rec[key] = healNumber(value, 0) as T[K];
}

/** Heal one persisted EVENT stamp via `stampAtOrBefore` — the shared stamp read: the non-negative
 * finite floor of healNumber, the Date-range test, `isDateInstant`, the one home of it, and the
 * in-range-future horizon. A finite number past Date's ±8.64e15 range (JSON's `1e16`, a
 * fat-fingered extra digit) heals to 0 like NaN does, and so does an in-range stamp ahead of
 * the load's shared `now` instant: every writer stamps `Date.now()` at the write, so a stamp
 * ahead of `now` was not written within any interval, and the schedulers compare a stamp
 * against `now` or a sibling stamp (`gapGate`'s `now - lastRunEndedAt`, `interruptedMidRun`'s
 * end-vs-start clock, `freshlyWoken`'s wake comparison) and the renderers build a `Date` from
 * it — an out-of-range stamp wins or loses every comparison and renders as Invalid, and a
 * future one anchors a gate past every clock after every restart or keeps `now - stamp`
 * negative below any window. Pass one shared `now` per load so one load cannot straddle a
 * clock tick. Zero is the safe repair: the schedulers fold an absent stamp with `?? 0` and
 * the renderers test it falsy, so a healed stamp reads as unknown rather than as a
 * far-future gate. `nextRunAt` is the one stamp this load does NOT heal this way — a deadline,
 * not an event (see healScalarNumbers). */
function healStamp(value: unknown, fallback: number, now: number): number {
  return stampAtOrBefore(value, fallback, now);
}

/** Heal one OPTIONAL persisted stamp in place, preserving the field's absent shape — the
 * stamp counterpart of healOptionalNumber: an absent field stays absent, a present field
 * heals by healStamp's rule, against the load's shared `now` instant. */
function healOptionalStamp<T extends object, K extends keyof T>(rec: T, key: K, now: number): void {
  const value = rec[key];
  if (value !== undefined) rec[key] = healStamp(value, 0, now) as T[K];
}

/** Heal one persisted nested record: absent stays absent; a present non-object (a string,
 * number, NaN, null, or array) is dropped to undefined — every consumer of these records reads
 * them with property access or mutation (merge-core sets `lastReview.exhausted`, run-apply
 * adds to `mergeConflicts.count`), and property access on a torn scalar reads undefined where
 * the mutation throws "Cannot create property … on string" in a strict ES module; a present
 * object keeps its shape with each numeric field repaired by `heal`. */
function healRecord<T extends object>(value: T | undefined, heal: (v: T) => void): T | undefined {
  if (value === undefined || !isJsonObject(value)) return undefined;
  heal(value);
  return value;
}

/** Keys an older build wrote, mapped to their current names. loadRunnerState copies the old key's
 * value to the new key when the new key is absent and always drops the old key, so a file holding
 * both keeps the new value and the next save writes only current keys. */
const LEGACY_STATE_KEYS: Readonly<Record<string, string>> = {
  ticks: "runs", // retired-name-ok: legacy name
  lastTickStartedAt: "lastRunStartedAt", // retired-name-ok: legacy name
  lastTickEndedAt: "lastRunEndedAt", // retired-name-ok: legacy name
  lastLandedAt: "lastMergedAt" // retired-name-ok: legacy state key read from old files
};

/** Apply LEGACY_STATE_KEYS to a parsed state object in place. */
function migrateLegacyStateKeys(saved: Record<string, unknown>): void {
  // The pre-merge reviewer-config hold is gone (part 3j/3): a state file may still name it under
  // either its old (landingReviewError) or its recent (mergeReviewError) key, and with no field
  // to load it into — no reader consumes it — drop both here so a later save writes neither.
  delete saved.landingReviewError; // retired-name-ok: legacy state key read from old files
  delete saved.mergeReviewError;
  // The red-merge-check bookkeeping is gone (parts 4l/3 and 4m/3): a state file may still
  // name the old (landingCheckFailures) or recent (mergeCheckFailures) key and the flake
  // excuse, and with no field to load them into — no reader consumes them — drop all three
  // here so a later save writes none of them.
  delete saved.landingCheckFailures; // retired-name-ok: legacy state key read from old files
  delete saved.mergeCheckFailures;
  delete saved.mergeFlakeExcused;
  for (const [oldKey, newKey] of Object.entries(LEGACY_STATE_KEYS)) {
    if (!(oldKey in saved)) continue;
    if (!(newKey in saved)) saved[newKey] = saved[oldKey];
    delete saved[oldKey];
  }
}

/** Heal every scalar numeric field of a persisted state in place: the eight non-optional
 * top-level counts (runs … dayCostUsd), the per-pair dayCostByPair map, the optional
 * prompt/cache/pre-edit totals, and the optional stamps and streaks through parkedSince.
 * All are counts, durations, epoch-ms stamps, or amounts, so each heals to 0, and an
 * absent optional stays absent — "which scalar numbers does a load heal to 0?" reads
 * by name here. The event stamps (lastRunStartedAt, lastRunEndedAt, lastMergedAt, wokenAt,
 * parkedSince) heal through healStamp, which adds the Date-range test and the in-range-future
 * horizon on top of the floor: a finite number past Date's range is as unusable as NaN, and one
 * ahead of the load's `now` was not written within any interval. nextRunAt keeps its
 * `dateStamp` read deliberately — a DEADLINE, not an event: backoff.ts writes
 * `Date.now() + backoffSeconds * 1000`, and once-round.ts names a future nextRunAt as
 * meaningful, so a future value here is the schedule standing, not a corrupt stamp. */
function healScalarNumbers(s: RunnerState, now: number): void {
  s.runs = healNumber(s.runs, 0);
  s.commits = healNumber(s.commits, 0);
  s.nextRunAt = dateStamp(s.nextRunAt, 0);
  s.backoffSeconds = healNumber(s.backoffSeconds, 0);
  s.generatedTokens = healNumber(s.generatedTokens, 0);
  s.peakContextTokens = healNumber(s.peakContextTokens, 0);
  healOptionalNumber(s, "promptTokens");
  healOptionalNumber(s, "cacheReadTokens");
  healOptionalNumber(s, "preEditPromptTokens");
  s.totalCostUsd = healNumber(s.totalCostUsd, 0);
  s.dayCostUsd = healNumber(s.dayCostUsd, 0);
  if (s.dayCostByPair !== undefined) s.dayCostByPair = healPairCosts(s.dayCostByPair);
  healOptionalStamp(s, "lastRunStartedAt", now);
  healOptionalStamp(s, "lastRunEndedAt", now);
  healOptionalStamp(s, "lastMergedAt", now);
  healOptionalStamp(s, "wokenAt", now);
  healOptionalNumber(s, "cutOffStreak");
  healOptionalNumber(s, "revertedStreak");
  healOptionalNumber(s, "frictionStreak");
  healOptionalNumber(s, "quietKillStreak");
  healOptionalNumber(s, "consecutiveErrors");
  healOptionalNumber(s, "noChangeStreak");
  healOptionalNumber(s, "skippedStreak");
  // The breaker's excused-streak ack is a count like the others — a corrupt value (a negative,
  // NaN, or foreign type) would otherwise silently defeat or mistime the breaker's bar on the
  // next poll, so it heals to 0 (a fresh ack) the same way the error streak itself does.
  healOptionalNumber(s, "streakAcked");
  healOptionalStamp(s, "parkedSince", now);
}

/** The one enumerated field a load rejects: a skipReason outside SKIP_REASONS is dropped (a
 * foreign reason would otherwise send a scheduler an instruction it never wrote — the unknown
 * value then reads as "not skipped" because skipReason is absent). "Which enumerated field is
 * rejected when unknown?" reads from here. */
function healVocabulary(s: RunnerState): void {
  if (s.skipReason !== undefined && !SKIP_REASONS.includes(s.skipReason)) delete s.skipReason;
}

/** Heal every nested scheduling/recovery record of a persisted state in place: lastReview,
 * claim, revision, mergeConflicts, conflictDiscard, the
 * withdrawn marker, conflictHandback (with the legacy "landing" → "merge" rename). Each
 * is a plain object whose numeric slots heal to 0 — the epoch-ms `.at` stamps through
 * healStamp, the Date-range test and the in-range-future horizon on top of the floor — a
 * present non-object is dropped and an absent record stays absent; conflictDiscard's
 * summary — the discard note's only text — additionally screens as a string, and the
 * record drops whole when it is not. "Which nested records are validated and how?" is
 * answered by name here. */
function healNestedRecords(s: RunnerState, now: number): void {
  // The nested scheduling records carry the same numeric class — epoch-ms stamps, recovery
  // counts, and retry/review counts — and are read by comparison or arithmetic
  // (`ctx.now - claim.at > CLAIM_IDLE_MAX_MS`, `prior.count + 1`, `attempts + 1`), so a
  // foreign value there is healed the same way the top-level fields are — the `.at` stamps
  // through healStamp's range test and future horizon, the counts through healNumber.
  if (s.lastReview !== undefined)
    s.lastReview = healRecord(s.lastReview, (v) => {
      v.at = healStamp(v.at, 0, now);
      // The one nested non-numeric slot whose foreign type throws rather than reads odd: the
      // rejected-review notes build a numbered list from `reasons` (numberedList's `.map`), so
      // a hand-edited scalar or a missing field would crash the next run's prompt. Rebuild it
      // to its string entries — the same "the field is unusable, start it over" repair the
      // numeric fields get.
      v.reasons = Array.isArray(v.reasons)
        ? v.reasons.filter((r) => typeof r === "string")
        : [];
    });
  // A claim whose persisted file is not one of the two backlog names reads as no claim: the
  // prompt-assembly readers path-join claim.file under the root (run-prompt's missing-entry
  // scan, since-last-run's touched-files scan), and the state file is hand-editable runtime
  // data, so a traversal tail from a hand edit must not point either scan outside the checkout.
  // Every writer pins the field to the two names (admit.ts's assigned claims, run-stage.ts's
  // staged ones), so no live claim trips this. The object check runs first — the screen reads
  // `.file` before healRecord's non-object drop below, so a torn null marker must not throw on
  // the read: a torn marker reads as none, the withdrawn marker's policy below.
  if (
    s.claim !== undefined &&
    !(isJsonObject(s.claim) && (s.claim.file === "PLANS.md" || s.claim.file === "BUGS.md"))
  )
    s.claim = undefined;
  if (s.claim !== undefined)
    s.claim = healRecord(s.claim, (v) => {
      v.at = healStamp(v.at, 0, now);
    });
  if (s.revision !== undefined)
    s.revision = healRecord(s.revision, (v) => {
      v.round = healNumber(v.round, 0);
      v.at = healStamp(v.at, 0, now);
      // reasonCounts is a count array (the default of 0/[] for a corrupt or absent value keeps
      // a repeat from reading as a long-standing one) — rebuild it to non-negative numbers.
      v.reasonCounts = Array.isArray(v.reasonCounts)
        ? v.reasonCounts.map((c) => healNumber(c, 0))
        : undefined;
    });
  if (s.mergeConflicts !== undefined)
    s.mergeConflicts = healRecord(s.mergeConflicts, (v) => {
      v.count = healNumber(v.count, 0);
    });
  // summary is the discard note's only text: run-prompt's appendRunMemoryNotes interpolates
  // it verbatim into the author's next prompt, so a torn one would read ("undefined") there.
  // The record drops whole — the same "torn marker reads as none" repair the withdrawn
  // marker gets. The object check runs first: a torn null must not throw on the read.
  if (
    s.conflictDiscard !== undefined &&
    !(isJsonObject(s.conflictDiscard) && typeof s.conflictDiscard.summary === "string")
  )
    s.conflictDiscard = undefined;
  if (s.conflictDiscard !== undefined)
    s.conflictDiscard = healRecord(s.conflictDiscard, (v) => {
      v.attempts = healNumber(v.attempts, 0);
      v.at = healStamp(v.at, 0, now);
    });
  // A torn withdrawn marker reads as none: the merge's own withdrawn check stays the backstop.
  if (
    s.withdrawn !== undefined &&
    !(isJsonObject(s.withdrawn) && typeof s.withdrawn.key === "string" && typeof s.withdrawn.title === "string")
  )
    s.withdrawn = undefined;
  if (s.conflictHandback !== undefined)
    s.conflictHandback = healRecord(s.conflictHandback, (v) => {
      v.at = healStamp(v.at, 0, now);
      healOptionalNumber(v, "round");
      if ((v.reason as string) === "landing") v.reason = "merge"; // vocabulary-ok: legacy state value read from old files
    });
}

/** Heal the one-shot marker of a persisted state in place: imageReroute is dropped unless it
 * is a plain object whose tier names a known seam — "which one-shot markers are dropped when
 * torn?" has one home. */
function healOneShotMarkers(s: RunnerState): void {
  // The image-reroute marker is a one-shot nested record consumed by the next run; a torn
  // scalar is dropped (its consumers read/mutate fields), and the tier is repaired to a
  // known tier name so a corrupt tier cannot route a rerouted run to a phantom seam.
  if (s.imageReroute !== undefined) {
    const healed = healRecord(s.imageReroute, () => {});
    s.imageReroute =
      healed && (healed.tier === "small" || healed.tier === "default" || healed.tier === "strong")
        ? healed
        : undefined;
  }
}

/** Load the runner's persisted state; never throws — a missing or unreadable file yields a
 * fresh state, fields absent from an older file fall back to defaults, and a numeric field
 * (top-level or nested) that is present but not a finite non-negative number is healed to 0,
 * an epoch-ms stamp that is finite but past Date's range heals to 0 too, and so does an
 * event stamp ahead of the load's shared `now` instant (nextRunAt keeps its future value — a
 * deadline), a nested record
 * that is present but not a plain object is dropped, and lastReview.reasons is
 * rebuilt to its string entries. The load is the one
 * read boundary for the state file (readJsonFile returns an unchecked cast), so healing here
 * keeps a hand-edited string, null, negative, out-of-range, or in-range-future stamp out of
 * the schedulers and the dashboards' arithmetic instead of relying on each reader to guard
 * it. Optional
 * fields that are absent stay absent, so an older state file's shape is preserved. `now` is the
 * load's shared future-stamp horizon — one instant for every event-stamp check in the load, so
 * one load cannot straddle a clock tick; it defaults to the real clock, and a caller that
 * answers ages and countdowns against its own `now` (the role view's payload) passes that
 * instant so the load's horizon cannot disagree with the page it fills. */
export function loadRunnerState(root: string, role: string, now: number = Date.now()): RunnerState {
  const saved = readJsonFile<Partial<RunnerState>>(statePath(root, role));
  if (saved !== undefined && saved !== null && isJsonObject(saved)) migrateLegacyStateKeys(saved);
  const s: RunnerState = { ...freshRunnerState(role), ...(saved ?? {}) };
  // The file name is the identity: a state file written by an older build (or moved by
  // migrateLegacyRoleIds) can carry a stale `role` inside, and saveRunnerState writes
  // statePath(root, state.role) — so letting the saved value win would save the file back
  // under a retired id and leak a frozen copy for every later start to reload (the frozen-copy
  // split behind BUGS.md 2026-10-23). Force the role the caller asked for, whatever the file
  // says, so the state saves (and loads) under the name it was asked for.
  // (Retired-name-ok: legacy role id read from an old state file.)
  s.role = role;
  healScalarNumbers(s, now);
  healVocabulary(s);
  healNestedRecords(s, now);
  healOneShotMarkers(s);
  return s;
}

/** Per-role cache of the persisted live claim, keyed by the state file's stat — one stat per
 * role per call in steady state, a read only when the file changed (cachedByStat's contract),
 * so a team poll's allLiveClaims does no read I/O once every claim is known. */
const liveClaimCache = new Map<string, StatKeyedValue<{ role: string; key: string }>>();

/** The whole allLiveClaims map, keyed on the state directory's own stat — the one stat that
 * changes whenever any state file is added, removed or renamed (a claim write's atomic
 * tmp+rename bumps it too), so it subsumes the per-file stat walk allLiveClaims would otherwise
 * redo on every call. A team poll calls allLiveClaims several times (eligibleEntries per claim
 * base, workReserveCount) and a status render calls it through backlogMarks and
 * backlogInProgress; without this each call re-stat-ed every role and instance state file (~400µs
 * of syscalls here, 2–3× per poll). cachedByStat keys on dev/ino/mtime/size, so an unchanged
 * steady state serves the whole map from one stat per call; bounded like the other caches. */
const liveClaimsMapCache = new Map<string, StatKeyedValue<Map<string, string>>>();

/** One stat-keyed cache of the state directory's instance listing, keyed by the directory's
 * own stat. The per-instance claim files are stat-cached above, but every allLiveClaims pass
 * also re-listed the state directory (readdir) to learn which instance ids exist — the one
 * remaining per-poll readdir in the eligibility path — and a team poll runs several such
 * passes (eligibleEntries per base, backlogInProgress, the index), each of which paid a
 * fresh readdir of the same directory. cachedByStat keys on the directory's own stat
 * (dev/ino/mtime/size): a listing only changes when an instance's state file is added,
 * removed, or renamed here, so an unchanged set of instance files serves from one stat per
 * pass. Note an instance updating its claim does NOT serve from here: the writer's atomic
 * tmp+rename transiently adds and removes names, which bumps the directory's mtime, so such
 * an in-place rewrite invalidates this cache and re-lists on the next pass — correct, since
 * the claim set may have changed, and cheap (a few reads of a small dir). The idle steady
 * state — the team at rest, the useful case — serves from one stat. Bounded inside
 * cachedByStat so many short-lived roots in tests cannot grow it unbounded. */
const stateDirListingCache = new Map<string, StatKeyedValue<string[]>>();

/** Every runner id whose persisted claim must be considered — the built-in catalog roles
 * (allRoleIds) plus the parallel-work instance ids (feature-2, bugfix-3, …) that have a state
 * file. Instances are not in the built-in catalog, so they are enumerated from the state
 * directory rather than the config: a claim lives in its role's state file, and reading the
 * directory catches an instance's claim whether or not the config still lists its count (a
 * lowered or disabled instance that still holds a claim must not open its plan to another
 * base). Any state file whose id resolves away from itself under baseRoleOf is an instance
 * id; the named non-role files in that directory (orchestrator.json, claude-account.json, …)
 * resolve to themselves and so are skipped, as are the base roles allRoleIds already names. */
function liveClaimRunnerIds(root: string): string[] {
  const dir = stateDir(root);
  // The instance ids that have a state file, cached by the directory's own stat: a fresh
  // readdir only when a state file was added/removed/renamed (an instance created or
  // retired), one stat otherwise. A missing or unreadable directory lists as no instances.
  const instanceIds =
    cachedByStat(
      stateDirListingCache,
      dir,
      dir,
      () =>
        dirEntryNames(dir)
          .map((name) => name.replace(/\.json$/, ""))
          .filter((id) => baseRoleOf(id) !== id),
      (ids) => [...ids], // A copy: callers may treat the result as their own.
    ) ?? [];
  const ids = new Set(allRoleIds());
  // No state directory yet reads empty — the catalog roles (fresh, claim-less) suffice.
  for (const id of instanceIds) ids.add(id);
  return [...ids];
}

/** The live backlog claim of every built-in role and running instance, keyed by claim
 * entryKey — `Map<key, role>` — for the ones that hold one. The cross-role in-flight hold
 * (BUGS.md 2026-10-09): a plan a `feature` instance claimed stays listed under PLANS.md
 * `## Planned` until its merge reaches main, so an eligibility reader built for another
 * role would otherwise see it as open and let that role implement it a second time — the
 * duplicate then fails review as a claim mismatch. Same-base claims are deliberately NOT
 * filtered here: callers (eligibleEntries) apply their own base rule, because the scheduling
 * pass and staged claims already hold same-base entries and the owner's own claim must stay
 * eligible for its release rules. A `feature-2` instance's claim is therefore read and keyed
 * under `feature-2`; callers fold it to its base. */
export function allLiveClaims(root: string): Map<string, string> {
  const dir = stateDir(root);
  return (
    cachedByStat(
      liveClaimsMapCache,
      dir,
      dir,
      () => {
        const out = new Map<string, string>();
        for (const id of liveClaimRunnerIds(root)) {
          const file = statePath(root, id);
          const claim = cachedByStat(
            liveClaimCache,
            file,
            file,
            () => {
              const s = loadRunnerState(root, id);
              return s.claim ? { role: id, key: s.claim.key } : null;
            },
            (v) => ({ ...v }),
          );
          if (claim) out.set(claim.key, id);
        }
        return out;
      },
      (m) => new Map(m), // A copy: callers may treat the result as their own.
    ) ?? new Map<string, string>()
  );
}

/** Per-role cache of the persisted in-flight review run, keyed on the state file's stat — one
 * stat per role per call in steady state, like the claim cache above. */
const reviewingRunCache = new Map<string, StatKeyedValue<{ runner: string; sha: string; startedAt: number }>>();

/** The whole reviewingRuns map, keyed on the state directory's own stat — the same key the
 * claim map uses, so a state file added, removed or renamed invalidates both. */
const reviewingRunsMapCache = new Map<string, StatKeyedValue<Map<string, ReviewingRun>>>();

/** The in-flight post-merge review runs of every built-in role and instance with a state file,
 * keyed by the commit sha under review (plans/review-as-run.md part 4/5): the runners'
 * persisted state — `running` with `phase` "review" and a `reviewing` sha, the markers
 * reviewRunPhase sets around the run and beginRun's save persists — through the one derivation
 * below, with the run's start stamp as `lastRunStartedAt`. The observers' reviewing state is
 * derived from this, never from the queue file: the status payload annotates its postReviews
 * entries with it and `tumwater reviews` filters and labels its list with it, so the card and
 * the CLI name the same runner for the same entry. Stat-cached per file and per directory like
 * allLiveClaims, so an unchanged steady state costs one stat per role per call. */
export function reviewingRuns(root: string): Map<string, ReviewingRun> {
  const dir = stateDir(root);
  return (
    cachedByStat(
      reviewingRunsMapCache,
      dir,
      dir,
      () => {
        const out = new Map<string, ReviewingRun>();
        for (const id of liveClaimRunnerIds(root)) {
          const file = statePath(root, id);
          // The one derivation of a state's review run: the review markers with a usable start
          // stamp — a state holding the markers but no stamp names no elapsed, so it reads as
          // no run rather than a reviewing entry the label cannot time.
          const found = cachedByStat(
            reviewingRunCache,
            file,
            file,
            () => {
              const s = loadRunnerState(root, id);
              if (
                s.running !== true ||
                s.phase !== "review" ||
                typeof s.reviewing !== "string" ||
                typeof s.lastRunStartedAt !== "number" ||
                !Number.isFinite(s.lastRunStartedAt)
              ) {
                return null;
              }
              return { runner: id, sha: s.reviewing, startedAt: s.lastRunStartedAt };
            },
            (v) => ({ ...v }), // A copy: callers may treat the result as their own.
          );
          if (found !== null) out.set(found.sha, { runner: found.runner, startedAt: found.startedAt });
        }
        return out;
      },
      (m) => new Map(m), // A copy: callers may treat the result as their own.
    ) ?? new Map<string, ReviewingRun>()
  );
}
