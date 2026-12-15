/** The doctor's checks that inspect the project's own on-disk state, disk and build,
 * split out of doctor-checks.ts (whose environment/repo file still holds the toolchain and
 * setup checks — the node/git/exec binaries, the repo/init/config/brief/bootstrap setup, the
 * agent backends' CLI versions and the operator pi-extension/funes coordination). This module
 * holds the checks that look at the project itself: a writable .tumwater (checkStateDir), a
 * readable event feed (checkEventLog), a root free of leaked zero-byte files
 * (checkEmptyRootFiles) and of tracked files an ignore rule covers
 * (checkTrackedAndIgnored), enough free disk (checkDiskSpace), a declared project
 * check (checkBuildCheck), the review gate's flake memory (checkFlakyChecks) and build
 * provenance (checkBuild), and the review gate's churn memory (checkPostMergeChurn). The rows
 * reading the ledgers and warning-event markers the team's own machinery writes (ci parity,
 * remote CI, github issues, qa coverage, main diff rules, dropped post-merge reviews) live in
 * doctor-activity-checks.ts. Read-only like every doctor check; the private helpers each cluster
 * uses (sweepStaleProbes, lsFilesProbe, itemizeThenCount, eventLogHistoryPhrase,
 * firstEventLine, diskReclaimPhrase, checkDurationPhrase, currentHead) live here beside the
 * checks that use them. doctor.ts stays
 * the composition layer that calls each check in fixed order. */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import type { CheckConfigSlice } from "../config/config-schema.js";
import { detectBuildCheck, mergeCommandOf } from "../build/build-check-detect.js";
import { isPassingFullCheck } from "../build/build-check-events.js";
import { type BuildInfo, type BuildStatus, buildStaleness, isSelfHosted, readBuildInfo, STALE_INPUTS_LABEL } from "../build/build-info.js";
import { dirEntryNames, statOrNull, subdirectoryNames } from "../files/files.js";
import { refSha } from "../git/git.js";
import { resolvedGitBin } from "../git/git-run.js";
import { errCode } from "../errno.js";
import { STATE_DIR, eventsArchivePath, eventsLogPath, isCanonicalSlotDir, worktreesDir } from "../paths.js";
import { BYTES_PER_GB, diskVolumePath, sampleFreeBytes } from "../gates/disk-gates.js";
import { DAY_MS, humanSince } from "../text/datetime.js";
import { errorMessage } from "../text/text.js";
import { medianAndMax } from "../collections.js";
import { formatGB, shortSha } from "../text/format.js";
import { eventDayKey, parseEventLine } from "../events/event-read.js";
import { eventLogState, readEventsSince, type EventLogState } from "../events/event-window.js";
import { EVENTS_KEEP, type HarnessEvent } from "../events/events.js";
import { finiteNumber } from "../files/json-object.js";
import { agree, plural, restartHoldPhrase, trailingDayMedianPhrase } from "../text/phrases.js";
import { andMore } from "./doctor-backlog.js";
import { KNOWN_FLAKE_WINDOW_MS, loadQuarantine, repeatedFlakeCounts } from "../review/known-flakes.js";
import { POST_MERGE_REJECT_WINDOW_MS, postMergeChurn } from "../review/post-merge-review.js";
import { roleLabel } from "../roles/role-labels.js";
import { quarantineWarning } from "../baseline/main-guardrails.js";
import { failOutcome, okOutcome, warnOutcome, type CheckOutcome } from "./doctor-outcome.js";

/** .tumwater writable — absent is fine (created on first run); present, prove it by writing
 * and deleting a temp file inside. The probe leaves the dir's listing unchanged after the run.
 * The write is the property under test: only a write that fails is "not writable", so the
 * cleanup below — deleting the probe, sweeping stales — never vetoes a dir the write just
 * proved writable, and a probe left over is swept rather than accumulated. */
export function checkStateDir(root: string): CheckOutcome {
  const dir = path.join(root, STATE_DIR);
  if (!fs.existsSync(dir)) return okOutcome("absent — created on first run");
  const probe = path.join(dir, `.doctor-probe-${process.pid}`);
  try {
    fs.writeFileSync(probe, "");
  } catch (err) {
    // A partial write may already have created the file — sweep it like any other leftover.
    sweepStaleProbes(dir);
    return failOutcome(`not writable: ${errorMessage(err)}`);
  }
  // The write proved writability. Deleting the probe is cleanup, not measurement: a removal
  // failure must not turn a succeeded write into a false alarm, and the stray is collected by
  // the sweep below (or a later pass's sweep).
  try {
    fs.rmSync(probe);
  } catch {
    // Best-effort — the stray is swept in a moment.
  }
  sweepStaleProbes(dir);
  return okOutcome("writable");
}

/** Best-effort removal of every `.doctor-probe-*` file in `dir` — the only artifact
 * checkStateDir creates, so any present probe is a leftover: a prior run killed between its
 * write and delete, a partial write above, or a removal that failed. Removed one at a time so
 * a single unremovable probe cannot stop the sweep. */
function sweepStaleProbes(dir: string): void {
  for (const name of dirEntryNames(dir)) {
    if (!name.startsWith(".doctor-probe-")) continue;
    try {
      fs.rmSync(path.join(dir, name));
    } catch {
      // Best-effort — leave it for the next pass.
    }
  }
}

/** Event log readable — open and parse events.jsonl (and its rotated archive) so the one
 * failure the selfcheck role is chartered to catch — a feed that hid itself — is named by the
 * pre-flight too. An absent or empty log is fine: a young project writes its first event on the
 * first run. A present-but-unparseable log (a directory at the path, a permission failure, or
 * every complete line corrupt) fails, because every observer — selfcheck, the GUI feed,
 * `logs`, `report` — reads that one feed. Read-only. */
export function checkEventLog(root: string): CheckOutcome {
  let state: EventLogState;
  try {
    state = eventLogState(root);
  } catch (err) {
    return failOutcome(`could not read ${eventsLogPath(root)}: ${errorMessage(err)}`);
  }
  if (state === "unreadable")
    return failOutcome(`unreadable: ${eventsLogPath(root)} — the team's event feed cannot be read`);
  if (state === "empty") return okOutcome("no events yet");
  const history = eventLogHistoryPhrase(root);
  return okOutcome(history ? `readable: ${eventsLogPath(root)} — ${history}` : `readable: ${eventsLogPath(root)}`);
}

/** Wall-clock bound on the probe: the listing is local and cheap (ms); a git that takes this
 * long is wedged and would otherwise freeze the sync call with nothing able to interrupt it. A
 * doctor is a diagnostic the operator runs by hand — it must return, not hang the terminal. */
const EMPTY_ROOT_FILES_TIMEOUT_MS = 10_000;
/** The doctor's `empty files` row. A tracked repo-root file with no content is a leaked shell
 * artifact, never intentional: one `clean` run word-split unquoted command prose and redirected
 * each word to an empty path, and the harness's `git add -A` swept the 37 into main (BUGS.md
 * 2026-11-11, commit a0d6b4713). `git ls-files -z` lists the tracked paths, the slashless ones
 * are the root, and each is stat'ed for size. Root-scoped only — an empty file in a
 * subdirectory (a `.gitkeep`, an intentionally-empty marker) is legitimate, so those are
 * ignored. A directory that is not a git checkout holds no tracked files, so it reads ok (the
 * `repo` row already fails a non-repo; this row must not double-count it). A git checkout whose
 * file listing cannot be read fails naming the read error, matching checkEventLog's unreadable
 * branch. The `git ls-files -z` probe is a synchronous spawnSync, so a wedged git (an unmounted
 * volume, a locked index) blocks the whole event loop — no timer or watchdog can run until it
 * returns (the same hazard git-run's xcrun probe, session-ledger's session delete, and the
 * `pi list` probe all bound); the wall-clock bound kills the child with SIGKILL and the row
 * then fails loudly naming the deadline. Read-only. */
export function checkEmptyRootFiles(root: string, seams: { timeoutMs?: number; gitBin?: () => string } = {}): CheckOutcome {
  if (!fs.existsSync(path.join(root, ".git")))
    return okOutcome("not a git checkout — no tracked root files to scan");
  const probe = lsFilesProbe(root, ["ls-files", "-z"], seams, EMPTY_ROOT_FILES_TIMEOUT_MS, "tracked root file");
  if (!probe.ok) return probe.outcome;
  const empty = probe.paths.filter((p) => !p.includes("/") && statOrNull(path.join(root, p))?.size === 0);
  if (empty.length === 0) return okOutcome("no empty tracked root file");
  return failOutcome(itemizeThenCount(empty, "empty tracked root file") +
    " — leaked shell artifacts (a redirected word, not real content); remove them with `git rm <path>`");
}

/** The bounded `git ls-files` probe both tracked-file rows run (checkEmptyRootFiles,
 * checkTrackedAndIgnored): the spawn with its wall-clock bound — a synchronous spawnSync blocks
 * the event loop until the child returns, so a wedged git (an unmounted volume, a locked index)
 * is killed with SIGKILL at the deadline and the row fails naming it — and the NUL split: -z
 * lists NUL-separated, unquoted paths, so a non-ASCII name (the ay—andp fragment) is raw bytes
 * and newline-splitting would glue two names together. `listName` names the list in the failure
 * prefix. Yields the listed paths, or the row's fail outcome when the probe could not run. */
function lsFilesProbe(
  root: string,
  lsArgs: readonly string[],
  seams: { timeoutMs?: number; gitBin?: () => string },
  defaultTimeoutMs: number,
  listName: string,
): { ok: true; paths: string[] } | { ok: false; outcome: CheckOutcome } {
  const timeoutMs = seams.timeoutMs ?? defaultTimeoutMs;
  const gitBin = seams.gitBin ? seams.gitBin() : resolvedGitBin();
  const res = spawnSync(gitBin, [...lsArgs], {
    cwd: root,
    encoding: "buffer",
    timeout: timeoutMs,
    killSignal: "SIGKILL",
  });
  if (res.status !== 0) {
    // res.error carries the spawn's failure: an unkillable child on the timeout (ETIMEDOUT),
    // a binary that could not be started (ENOENT), or the child's own nonzero exit stderr.
    const err = res.error ?? (res.stderr?.toString("utf8") || `exit ${res.status}`);
    const detail =
      errCode(res.error) === "ETIMEDOUT"
        ? `git ls-files did not finish within ${timeoutMs / 1000} s`
        : err;
    return { ok: false, outcome: failOutcome(`could not read the ${listName} list: ${detail}`) };
  }
  return { ok: true, paths: (res.stdout?.toString("utf8") ?? "").split("\u0000").filter((p) => p !== "") };
}

/** The itemize-then-count phrase both tracked-file rows' fail details open with: up to 8 paths
 * named, the remainder counted, before the row's own remedy tail. checkCleanBlockers lists its
 * paths with a verb clause between the count and the colon, so it keeps its own phrasing. */
function itemizeThenCount(paths: readonly string[], noun: string): string {
  const listed = paths.slice(0, 8);
  const more = paths.length - listed.length;
  return `${plural(paths.length, noun)}: ${listed.join(", ")}${more > 0 ? ` (and ${more} more)` : ""}`;
}

/** Bound on one `git ls-files -z -i -c --exclude-standard` probe, mirroring the empty-files
 * probe's. */
const TRACKED_IGNORED_TIMEOUT_MS = 10_000;

/** The doctor's `tracked-and-ignored` row. A file git tracks while an ignore rule covers it is
 * a runtime artifact that slipped into version control: `gui.pid` (ignored after a3894e90) and a
 * `*.bak` copy (removed and ignored by 4b584abf6) were swept in by `git add -A`, and models.json,
 * .note and .role-notes/tumwater/feature.md sit tracked at the root today (BUGS.md 2026-12-13).
 * Tracked-and-ignored is the worst of both states: a runtime rewrite (the pi shim writes
 * models.json at the worktree root) dirties the tree, and the next `git add -A` that touches the
 * path re-commits it. `git ls-files -z -i -c --exclude-standard` lists exactly that set — the
 * tracked paths the standard ignore rules match — and NUL-splitting keeps non-ASCII names raw
 * (the same reason the empty-files probe splits on NUL). A directory that is not a git checkout
 * holds no tracked files, so it reads ok (the `repo` row already fails a non-repo; this row must
 * not double-count it). An empty listing reads ok; any path fails, naming up to 8 with the
 * itemize-then-count pattern, and the remediation leaves the choice to the operator: untrack
 * with `git rm --cached <path>`, or drop the ignore rule covering it. A listing that
 * errors fails naming the read error, and the same wedged-git wall-clock bound applies — the
 * synchronous spawnSync blocks the whole event loop until the child returns, so the bound kills
 * it with SIGKILL and the row fails loudly naming the deadline. Read-only. */
export function checkTrackedAndIgnored(root: string, seams: { timeoutMs?: number; gitBin?: () => string } = {}): CheckOutcome {
  if (!fs.existsSync(path.join(root, ".git")))
    return okOutcome("not a git checkout — no tracked files to scan");
  const probe = lsFilesProbe(
    root,
    ["ls-files", "-z", "-i", "-c", "--exclude-standard"],
    seams,
    TRACKED_IGNORED_TIMEOUT_MS,
    "tracked-but-ignored file",
  );
  if (!probe.ok) return probe.outcome;
  if (probe.paths.length === 0) return okOutcome("no tracked file is covered by an ignore rule");
  return failOutcome(itemizeThenCount(probe.paths, "tracked-but-ignored file") +
    " — untrack with `git rm --cached <path>`, or drop the ignore rule covering it");
}
/** Bound on one `git clean -nd` probe, mirroring the empty-files probe's. */
const CLEAN_BLOCKERS_TIMEOUT_MS = 10_000;

/** True when the current user may write `p` — the permission a deletion needs. */
function writable(p: string): boolean {
  try {
    fs.accessSync(p, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/** True when the current user can delete `p`: write on its parent (unlinking the entry), and
 * write on `p` itself when it is a directory (git clean empties a directory before removing
 * it). A path gone since the dry run is deletable — there is nothing left to remove. */
function deletableByCurrentUser(p: string): boolean {
  const st = statOrNull(p);
  if (st === null) return true;
  if (st.isDirectory() && !writable(p)) return false;
  return writable(path.dirname(p));
}

/** The paths `git clean -nd` lists — its output is one `Would remove <path>` line per path,
 * directories carrying a trailing slash — in order. */
function cleanDryRunPaths(stdout: string): string[] {
  const paths: string[] = [];
  for (const line of stdout.split("\n")) {
    const m = /^Would remove (.+)$/.exec(line);
    if (m?.[1] !== undefined) paths.push(m[1]);
  }
  return paths;
}

/** The `clean blockers` row (BUGS.md 2026-12-08, companion to the run-start clean's
 * self-heal in src/git/worktree-clean.ts, GitHub issue #8): the self-heal tolerates or
 * quarantines the undeletable untracked paths at run start and warns per occurrence, but
 * nothing probes ahead — this row does. It lists each slot worktree's untracked paths with a
 * dry-run `git clean -nd` and flags any the current user cannot delete (the path itself a
 * directory without write permission, or its parent directory), naming the path and the
 * remedy. Read-only like every doctor check: `-n` removes nothing. A worktree the probe
 * cannot run in is warned about too rather than silently skipped. */
export function checkCleanBlockers(
  root: string,
  seams: { timeoutMs?: number; gitBin?: () => string } = {},
): CheckOutcome {
  const wtsDir = worktreesDir(root);
  const slots = subdirectoryNames(wtsDir, isCanonicalSlotDir).sort();
  if (slots.length === 0) return okOutcome("no slot worktrees to probe");
  const timeoutMs = seams.timeoutMs ?? CLEAN_BLOCKERS_TIMEOUT_MS;
  const gitBin = seams.gitBin ? seams.gitBin() : resolvedGitBin();
  const blocked: string[] = [];
  const failed: string[] = [];
  for (const slot of slots) {
    const wt = path.join(wtsDir, slot);
    const res = spawnSync(gitBin, ["clean", "-nd"], {
      cwd: wt,
      encoding: "utf8",
      timeout: timeoutMs,
      killSignal: "SIGKILL",
    });
    if (res.status !== 0) {
      const err =
        errCode(res.error) === "ETIMEDOUT"
          ? `did not finish within ${timeoutMs / 1000} s`
          : (res.error?.message ?? (res.stderr?.trim() || `exit ${res.status}`));
      failed.push(`${slot}: ${err}`);
      continue;
    }
    for (const p of cleanDryRunPaths(res.stdout ?? "")) {
      if (!deletableByCurrentUser(path.join(wt, p))) blocked.push(`${slot}: ${p}`);
    }
  }
  if (blocked.length > 0) {
    const listed = blocked.slice(0, 8);
    const more = blocked.length - listed.length;
    return warnOutcome(
      `${plural(blocked.length, "untracked path")} git clean cannot delete: ${listed.join(", ")}` +
        (more > 0 ? ` (and ${more} more)` : "") +
        " — delete them or fix their ownership (e.g. sudo chown -R \"$(id -un)\" <path>) " +
        "so the run-start clean can remove them",
    );
  }
  if (failed.length > 0) {
    return warnOutcome(`could not probe ${plural(failed.length, "slot worktree")} with git clean -nd: ${failed.join("; ")}`);
  }
  return okOutcome(`${plural(slots.length, "slot worktree")} probed — no untracked path the current user cannot delete`);
}

/** The `history from <date>, <n> files` phrase for checkEventLog's ok detail (G4): the first
 * complete line of the oldest event-log generation present names how far back the kept history
 * reaches, and the count is how many generations (live file plus archives) exist. Undefined
 * when no generation parses an event or the first line's `ts` is not a usable instant
 * (eventDayKey's finite-and-in-Date-range test), so a readable-but-shapeless log still
 * reads as readable. */
function eventLogHistoryPhrase(root: string): string | undefined {
  const present: string[] = [];
  const livePath = eventsLogPath(root);
  if (statOrNull(livePath)) present.push(livePath);
  for (let gen = 1; gen <= EVENTS_KEEP; gen++) {
    const archive = eventsArchivePath(root, gen);
    if (statOrNull(archive)) present.push(archive);
  }
  if (present.length === 0) return undefined;
  const oldest = present[present.length - 1]!;
  const ev = firstEventLine(oldest);
  if (!ev) return undefined;
  // A bare `typeof ts === "number"` let JSON's `1e999` (Infinity) and `1e16` (finite but
  // past Date's ±8.64e15 ms range) through to dayKey, whose NaN day key rendered into this
  // phrase; eventTs is the event feed's one home of the usable-instant test, and eventDayKey
  // reads through it.
  const day = eventDayKey(ev);
  if (day === null) return undefined;
  const noun = plural(present.length, "file", "files");
  return `history from ${day}, ${noun}`;
}


/** Parse the first complete line of an append-only JSONL `file` through parseEventLine, or null
 * when it is unreadable, corrupt, or not an event object (the same skip-without-failing rule the
 * rest of the event feed applies — a scalar line is no event, a legacy line normalizes). Reads
 * only the first chunk — the event log is up to 16 MB a generation, and a doctor pre-flight
 * should not slurp the oldest archive just to name its first day. */
function firstEventLine(file: string): HarnessEvent | null {
  try {
    const fd = fs.openSync(file, "r");
    try {
      const buf = Buffer.alloc(4096);
      const n = fs.readSync(fd, buf, 0, buf.length, 0);
      const line = buf.toString("utf8", 0, n).split("\n")[0] ?? "";
      if (!line) return null;
      // Through parseEventLine, the one home of the skip-without-failing rule every other
      // reader of events.jsonl applies: a scalar/array line is no event (a bare JSON.parse cast
      // would hand one to the caller as if it were), and a legacy type name comes back under
      // today's names exactly as every other generation's lines read.
      return parseEventLine(line);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}

/** Disk floor (plans/disk-floor.md, parts 1/4 and 2/4) — is there room on the volume the
 * worktrees live on? Fail below `diskHoldGB`, the same floor the running team holds new work
 * at, so doctor and the gate agree on when the disk is a problem. Warn in the band between
 * `diskHoldGB` and `diskReclaimGB`: pressure reclaim will delete ignored build outputs from
 * idle worktrees but the team still runs. Ok at or above `diskReclaimGB` (or when reclaim is
 * disabled and free space is above the hold). A statfs failure is a warning, not a failure: an
 * unmeasurable volume never holds the team, so it must not fail a scripted pre-flight. The
 * detail names the measured path, the free GB to one decimal, and the floor. `holdGB` 0
 * disables the hold, so a free space above `reclaimGB`'s own band (or `reclaimGB` 0) passes.
 * After a successful sample the detail also carries `diskReclaimPhrase` (what `disk_reclaim`
 * passes freed over the last 24 h); it is informational and never changes the level. */
export function checkDiskSpace(
  root: string,
  holdGB: number,
  reclaimGB: number,
  sample: (root: string) => number | null = sampleFreeBytes,
): CheckOutcome {
  const where = diskVolumePath(root);
  const free = sample(root);
  if (free === null)
    return warnOutcome(`cannot measure free space at ${where} (statfs failed) — the disk hold is off for this process`);
  const freeGB = free / BYTES_PER_GB;
  const freeText = `${formatGB(freeGB)} free at ${where}`;
  const phrase = diskReclaimPhrase(readEventsSince(root, DAY_MS).events);
  const withReclaim = (detail: string) => (phrase ? `${detail} · ${phrase}` : detail);
  if (holdGB > 0 && freeGB < holdGB)
    return failOutcome(withReclaim(`${freeText} — below the ${holdGB} GB diskHoldGB floor; the team waits to start new work until space recovers`));
  if (reclaimGB > 0 && freeGB < reclaimGB)
    return warnOutcome(withReclaim(`${freeText} — below the ${reclaimGB} GB diskReclaimGB threshold; a pressure reclaim pass deletes ignored build outputs from idle worktrees`));
  const floor = holdGB > 0 ? `above the ${holdGB} GB floor` : "diskHoldGB is 0 (hold disabled)";
  return okOutcome(withReclaim(`${freeText}, ${floor}`));
}

/** The `reclaim in the last 24h freed …` phrase for the `disk space` row: the summed
 * `freedGB` of the `disk_reclaim` passes, their count, and how many ran under pressure (an
 * event without a `mode` counts as pressure, like its feed line). Each pass is a point event,
 * so summing cannot straddle the window edge. Undefined when no pass ran. */
export function diskReclaimPhrase(events: readonly HarnessEvent[]): string | undefined {
  const passes = events.filter((e) => e.type === "disk_reclaim");
  if (passes.length === 0) return undefined;
  const freed = passes.reduce((sum, e) => sum + finiteNumber(e.freedGB, 0), 0);
  const pressure = passes.filter((e) => (typeof e.mode === "string" && e.mode ? e.mode : "pressure") === "pressure").length;
  const base = `reclaim in the last 24h freed ${formatGB(freed)} over ${plural(passes.length, "pass", "passes")}`;
  return pressure > 0 ? `${base}, ${pressure} under pressure` : base;
}

/** The `passing merge checks …` phrase for the `check` row: median and slowest wall clock of
 * the passed full-suite runs (`merge`, `batch`, `baseline` scopes — a `gate` check can run a
 * subset, and failed or skipped runs do not measure a full pass). The lower median keeps the
 * figure a run that happened. Undefined when no event qualifies. */
export function checkDurationPhrase(events: readonly HarnessEvent[]): string | undefined {
  const durations = events
    .filter(isPassingFullCheck)
    .map((e) => finiteNumber(e.durationMs, 0))
    .filter((ms) => ms > 0);
  const pair = medianAndMax(durations);
  if (pair === null) return undefined;
  return `passing merge checks in the last 24h took ${trailingDayMedianPhrase(pair.median, pair.max, "slowest", durations.length, "run")}`;
}

/** Declared project check — names what the review gate's deterministic pre-check, the
 * red-main baseline, and redeploy's green check will run, without running it: a configured
 * `check.command` (plans/portability.md §6/7), else the npm auto-detection. None declared is
 * an ok row, not a warn, by the operator's 2026-11-21 request: a project with no check is a
 * state tumwater settles on its own — the orchestrator queues the director to declare one
 * (src/prompt/check-declaration-request.ts) — so nothing is left for the operator to act on.
 * The row still says the three gates are off until that declaration merges, so the silent
 * absence stays visible in the detail; the `no-check` status alert names the same state as
 * blue information (team-alert-standings.ts). */
export function checkBuildCheck(
  root: string,
  config?: CheckConfigSlice | null,
): CheckOutcome {
  const check = detectBuildCheck(root, config ?? undefined);
  if (!check)
    return okOutcome("none declared yet — tumwater is declaring one: the director finds this project's test, typecheck or build command and declares it, and the review gate's build pre-check, the red-main baseline and redeploy's green check turn on once it merges");
  // The in-lock command from mergeCommandOf (absent mergeCommand falls back to the gate
  // command): the row names which command the merge lock runs and where the full check lands,
  // facts a reader cannot get from detectBuildCheck alone. The after-merge roles are not named
  // here — they live under `review`, which this slice does not hold, and the `review` row in
  // docs/config.md documents them.
  const mc = mergeCommandOf(config ?? undefined);
  const lockPhrase =
    mc !== undefined ? `merge lock runs ${mc}, full check after merging` : "full check in the merge lock";
  const phrase = checkDurationPhrase(readEventsSince(root, DAY_MS).events);
  const withTiming = (detail: string) =>
    okOutcome(`${detail} · ${lockPhrase}${phrase ? ` · ${phrase}` : ""}`);
  if (check.kind === "command") {
    const where = path.relative(root, check.cwd);
    return withTiming(where ? `${check.command} (cwd ${where})` : check.command);
  }
  const where = path.relative(root, check.rootDir);
  return withTiming(where ? `npm ${check.script} in ${where}` : `npm ${check.script}`);
}

/** The review gate's flake memory surfaced read-only: names which checks the gate kept excusing as
 * flakes over its own KNOWN_FLAKE_WINDOW_MS window. The gate logs `gate check failed then passed on
 * retry — flaky: <headline>` for each failure that passed on its one immediate re-run; the in-lock
 * merge check logged the same under MERGE_FLAKY_WARNING_PREFIX when its kept-pin retry passed
 * until parts 4l/3 and 4m/3 removed it (src/review/known-flakes.ts); that record is internal to
 * the gate's matching, so a genuinely
 * flaky check silently burns a re-run per merge and hides real instability — exactly the
 * information that explains intermittent rejections. This check reads the same window and folds the
 * same normalized headline the gate matches with (repeatedFlakeCounts over flakeCounts, so the
 * prefix slice-offset and
 * cluster normalization cannot drift), and warns only when a normalized check flapped more than
 * once, so a routine one-off flake stays quiet. ok/warn only — never a fail — so a flaky suite
 * cannot fail a scripted doctor pre-flight (the checkStalledEntries precedent; the exit-code
 * rule is
 * doctor-outcome.ts's). */
export function checkFlakyChecks(root: string, now: number = Date.now()): CheckOutcome {
  const { events } = readEventsSince(root, KNOWN_FLAKE_WINDOW_MS);
  const flapped = repeatedFlakeCounts(events);
  const phrases: string[] = [];
  const flappedPhrase = flappedChecksPhrase(flapped);
  if (flappedPhrase !== null) phrases.push(flappedPhrase);
  const q = quarantineWarning(loadQuarantine(root), now);
  if (q !== null) phrases.push(`${q} — see \`tumwater quarantine\``);
  if (phrases.length === 0)
    return okOutcome("no check flapped more than once in the last 24h");
  return warnOutcome(phrases.join("; "));
}

/** A trailing day of at least `POST_MERGE_REJECT_WARN` post-merge `review_rejected` events — the
 * audit of a day that must not read as a clean main: each rejection is an already-landed commit
 * the reviewer turned back, so it stays on main with the reviewer's reasons. Reads the
 * `POST_MERGE_REJECT_WINDOW_MS` window and
 * threshold through `postMergeChurn`. ok/warn only — a churn burst does not stop the team. */
export function checkPostMergeChurn(root: string): CheckOutcome {
  const { events } = readEventsSince(root, POST_MERGE_REJECT_WINDOW_MS);
  const churn = postMergeChurn(events);
  if (churn === null) return okOutcome("no post-merge rejection burst in the last day");
  return warnOutcome(
    `${plural(churn.count, "post-merge review rejection")} in the last day (${churn.roles
      .map((r) => `${roleLabel(r.role)} ×${r.count}`)
      .join(", ")}) — each commit had already reached main and stays there with the reviewer's reasons; raise the authoring bar`,
  );
}

/** The one home of the doctor's `flaky checks` sentence: names each check that flapped more than
 * once, most frequent first, with how many times it flapped — the one sentence the doctor's
 * `flaky checks` row shows. null when `flapped`
 * is empty (nothing crossed the bar). */
function flappedChecksPhrase(flapped: readonly [string, number][]): string | null {
  if (flapped.length === 0) return null;
  const render = ([k, n]: [string, number]) => `"${k}" ×${n}`;
  const [first, ...rest] = flapped;
  const more = andMore(rest, render);
  return `${agree(flapped.length, "check", "checks")} flapped more than once in the last 24h: ${render(first!)}${more}`;
}

/** Build provenance — is the harness about to run (this process's dist/) the code main
 * describes? Only meaningful when this project IS the harness (isSelfHosted); elsewhere the
 * stamp is reported as-is. A stale build is a warning, not a failure: the team runs, just not
 * the newest code, and auto-restart (or a rebuild + restart) resolves it. `info`, `head` and
 * `running` are injectable so tests can exercise every branch without compiling anything. */
export async function checkBuild(
  root: string,
  info: BuildInfo | null = readBuildInfo(),
  head: string | null | undefined = undefined,
  /** What the running orchestrator published about this build (orchestrator.json), when one is
   * up. A stale build whose restart was REFUSED must not be reported with the boilerplate
   * "auto-restart does this for a running team": nothing will happen until main moves, and
   * doctor is where an operator goes to find out why. */
  running: BuildStatus | null = null,
): Promise<CheckOutcome> {
  if (!info) return okOutcome("no build stamp — dist/ compiled without `npm run build`");
  const sha = shortSha(info.sha);
  if (!(await isSelfHosted(root, info)))
    // Not "dist/ from …": in someone else's project that names a dist/ directory the project
    // does not have — the stamp read here is the running harness install's own, so say that.
    return okOutcome(`tumwater version ${sha} (this project is not tumwater itself)`);
  const mainHead = head === undefined ? await currentHead(root) : head;
  if (!mainHead) return okOutcome(`dist/ from ${sha}`);
  const stale = await buildStaleness(root, info.sha, mainHead);
  if (!stale) return okOutcome(`dist/ from ${sha}`);
  if (stale.stale) {
    return warnOutcome(`dist/ from ${sha} is stale — main has ${plural(stale.aheadCommits, "later commit")} touching ${STALE_INPUTS_LABEL}${staleBuildRestartPhrase(running, info)}`);
  }
  return okOutcome(`dist/ from ${sha}, matches main`);
}

/** The stale-arm restart-state wording for the `build` row: why auto-restart is not bringing a
 * running team up to date, read from one list instead of the chain checkBuild used to bury in
 * its stale branch. Returns the `next` suffix (a leading `;` plus the applicable wording); a
 * polled-restart hold's ` — …` tail is embedded in the under-way arm. */
function staleBuildRestartPhrase(running: BuildStatus | null, info: BuildInfo): string {
  // The step a hold is in, so an operator asking doctor why every role is idle reads it too.
  const hold = running?.restartHold;
  const held = hold
    ? ` — ${restartHoldPhrase(hold.stage, running?.checkedHead, hold.runs, humanSince(hold.since, Date.now()))}`
    : "";
  return running?.restartBlocked
    ? `; auto-restart is BLOCKED (${running.restartBlocked}) and will not retry until main moves or the block clears`
    : running?.restartPending
      ? `; auto-restart is under way${held}`
      : running?.waitingForCheck
        ? `; auto-restart waits for a commit that passes main's check — none newer than ` +
          `${shortSha(running.checkedHead ?? info.sha)} has yet (the main's check row says why)`
        : "; run `npm run build` and restart `tumwater start` (auto-restart does this for a running team)";
}
/** The primary checkout's HEAD sha, or null when it cannot be resolved (no repo) —
 * git/git.ts's refSha, the one home of the rev-parse probe. */
function currentHead(root: string): Promise<string | null> {
  return refSha(root, "HEAD");
}

