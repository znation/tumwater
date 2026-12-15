import {
  type BuildCheckOutcome,
  type BuildCheckRun,
  type BuildSkipReason,
  runBuildCheck,
} from "../build/build-check.js";
import { SLEEP_SPAN_TOLERANCE_MS, runWithCleanRetry, type BaselineCheckRun } from "../build/build-check-events.js";
import { sampleSleepClock, type SleepSampler } from "../build/host-sleep.js";
import { CHECK_TIER, withCheckPermit } from "../concurrency/check-permit.js";
import { detectBuildCheck, mergeCommandOf } from "../build/build-check-detect.js";
import { gitLines, refSha } from "../git/git.js";
import { gitTry } from "../git/git-run.js";
import { treeDiffFiles } from "../git/git-diff.js";
import { isExemptDiff } from "../review/exemptions.js";
import { stampAtOrBefore } from "../text/datetime.js";
import { isNonEmptyString } from "../text/text.js";
import type { CheckConfigSlice } from "../config/config-schema.js";
import { readJsonFile, writeJsonAtomic } from "../files/json-files.js";
import { isJsonObject } from "../files/json-object.js";
import { baselineVerdictsPath } from "../paths.js";
import { memoSetLru } from "../collections.js";
import { seedKnownFailures } from "./main-known-failures.js";

/** The team-shared verdict of main's own build/test suite at one SHA, and the one-run-per-SHA
 * machinery that produces it. Split out of build/build-check.ts — which keeps running and
 * classifying the project's declared check — because a verdict ABOUT a specific SHA is a different
 * concern from the mechanics of running one: this module owns the cache, the in-flight dedup, the
 * re-verification policy that keeps one worktree's environmental red from affecting the team's read
 * of main. Its verdict feeds the `ci` healer hand-off (`mainRedHealNote`), the merge path's
 * `mainTipVerdict`, redeploy's re-verify, and the main watch's green clear — not an authoring
 * block; merge-to-main.ts used to seed a green here after its post-rebase re-check (parts 4l/3 and
 * 4m/3 removed that check); redeploy.ts re-verifies a red here before it strands the team on a
 * stale build. Choosing WHICH commit self-redeploy runs (`redeployTarget`) moved to
 * src/redeploy/redeploy-target.ts with the rest of the redeploy policy; it reads `baselineCache`
 * (exported here, written only here). */

// ── Main baseline (main baseline) ────────────────────────────────────────────────────────
// The review gate verifies worktree = main + changes before every merge; this checks MAIN
// ITSELF — once per SHA, team-wide. Its verdict feeds the `ci` healer hand-off
// (`mainRedHealNote`), the merge path's `mainTipVerdict`, and redeploy's re-verify — not an
// authoring block: a code role still authors on top of a red main (the red-main authoring
// block came off with the pre-merge blocks, parts 3g/3–3j/3 and 3d/3–3f/3).

/** The team-shared verdict of main's own build/test suite at one SHA. */
interface MainBaseline {
  status: "green" | "red";
  /** The main HEAD this verdict covers. */
  sha: string;
  /** Set when a full check actually RAN and produced this verdict: the epoch-ms wall clock it
   * completed at. An hourly cadence reads it to tell how old main's newest full verdict is across
   * a restart. Absent on a verdict no full check produced — an inherited green, a merge-seeded
   * green, and a verdict a previous generation saved before it carried this field — so its
   * absence, not 0, is the "never checked" signal. */
  checkedAt?: number;
  /** Red only: the script that failed. */
  script?: string;
  /** Red only: clipped failure tail (clipBuildTail) — failureHeadline
   * (build/build-check-report.ts) picks the line that goes into the warning event so an
   * operator sees what broke without opening a transcript. */
  outputTail?: string[];
  /** Red only: the titles of the failing tests, parsed from the complete output (parseFailingTests,
   * build/build-check-report.ts) — empty when the output names none, absent on a verdict a
   * previous generation saved before it carried them. Unlike outputTail it is persisted. */
  failingTests?: string[];
  /** Red only: the file each failing test lives in (BuildCheckOutcome.failingTestFiles), what a
   * re-run of only those tests selects files by. In memory only: a red restored from disk has
   * none, and its re-run names the tests alone. */
  failingTestFiles?: Record<string, string>;
  /** Red only: the offender lists the repo-wide policy scans reported, keyed by failing test title
   * (BuildCheckOutcome.failingOffenders — policy-offenders.ts). Unlike failingTestFiles it is
   * persisted, so a later attribution can still name a change's offender against the base's own. */
  failingOffenders?: Record<string, string[]>;
  /** Red only: the worktrees that have independently observed this red. A red seen in ONE
   * worktree is provisional evidence about the environment as much as the tree, so it is
   * re-verified elsewhere before it is trusted; two distinct worktrees agreeing makes it
   * authoritative. Never set on a green — a green is authoritative wherever it was observed. */
  redFrom?: string[];
  /** Green only: set when no check ran on this tree. It is the commit whose green verdict this one
   * was carried over from, because the two trees differ only in review-exempt paths: inheritedGreen
   * across doc-only commits on main, or noteInheritedGreen for a merge whose tree drifted from the
   * gate-verified one only in exempt paths. It is weaker than an observed green. A caller that
   * attributes a red check to a change (`observedOnly`) treats it as no verdict and runs the suite
   * itself, and a red observed on the SHA replaces it. A doc edit can still break a test that reads
   * the docs, and an inherited green must not hide that from attribution. */
  inheritedFrom?: string;
}

/** checkMainBaseline's result. `baseline` is null when there is no verdict: either no declared
 * build check at all (nothing to verify) or an environmental skip (`skipReason` set —
 * timeout/external signal kill/no-npm/broken toolchain), which the caller warns about and
 * proceeds with. Skips are never cached red: a hung script — or a broken toolchain (BUGS.md
 * 2026-09-15) — must not wedge the team's verification, or its restart, for the life of the
 * process. */
interface MainBaselineCheck {
  baseline: MainBaseline | null;
  /** Set when a detected check could not be run (timeout, an external signal kill, no npm on
   * PATH, or a broken toolchain). */
  skipReason?: BuildSkipReason;
  /** A skipped run's timing (the bound it was armed with, and how late its deadline fired), so
   * the caller's skip warning reports the bound actually enforced. Also set for an unverified
   * run — the sleep evidence the caller's warning names. */
  run?: BuildCheckRun;
  /** The run `failed` while the host slept past the sleep-span tolerance (BUGS.md 2026-09-30):
   * it made no verdict about the tree, so nothing was cached and the caller warns-and-proceeds
   * exactly as for a skip — a sleep-spanned failure must not become the team's authoritative
   * red main. */
  unverified?: boolean;
}

/** Team-shared verdict cache, keyed by main SHA. Exported read-only to the one consumer outside
 * this module that decides redeploy's target from it (src/redeploy/redeploy-target.ts's
 * `redeployTarget`); writes stay here — `rememberBaseline`, `noteGreenBaseline` and
 * `noteInheritedGreen` — so the cache's write policy has one home. In-memory only: after a
 * restart the cache is cold and one re-check per red SHA happens — cheap and deterministic,
 * mirroring the budget gate's
 * stateless resume. Entries come from checkMainBaseline's own runs and an inherited green
 * (MainBaseline.inheritedFrom), which no check observed; noteGreenBaseline can also seed a
 * directly observed green, though its last src caller — the merge path, after its in-lock check
 * or a no-op pre-check — went with parts 4l/3 and 4m/3. An inherited green is carried over
 * across doc-only differences (inheritedGreen, noteInheritedGreen) and ranks below both observed
 * verdicts.
 *
 * The two verdicts are not equally trustworthy, and the cache is written accordingly. A GREEN
 * is authoritative wherever it was observed — the suite ran on this immutable tree and passed —
 * so it is never re-run and never overwritten. A RED is only provisional evidence about the
 * tree: the same SHA can fail in one worktree and pass in another when the failure is really
 * about the environment the check ran in (a worktree with no install, a half-written
 * node_modules). On 2026-09-08 exactly that happened — a role worktree's environmental red
 * became the team-wide verdict that blocked the harness's own restart (BUGS.md) — so a caller
 * whose false block is expensive may re-verify a red in its own worktree (`reverifyRed`), and a
 * green from that run promotes the SHA for everyone. Since 2026-09-18 that re-verification is
 * not opt-in only: a red carries the worktrees that observed it (`redFrom`) and is re-run by the
 * next DIFFERENT worktree to consult it, so a single environmental red can no longer block every
 * role until main moves — see shouldRerunRed. */
export const baselineCache = new Map<string, MainBaseline>();

/** Safety cap so the per-process verdict cache can never grow unbounded: it is keyed by every
 * merged code SHA and a red entry carries the failed run's output tail, so a team running for
 * weeks would accumulate one entry per merge forever. Evicting the oldest entry (Map's insertion
 * order) costs at most one redundant suite run if that SHA is consulted again: a green for a SHA
 * that becomes main is re-seeded by its own checkMainBaseline run, and a red is provisional by
 * shouldRerunRed anyway. In-place updates never grow the map and are never evicted. */
const BASELINE_CACHE_MAX = 256;

/** Insert or update `sha`'s verdict, evicting the oldest entry when a NEW SHA would exceed the
 * cap. Both write sites route through here so the cap cannot be bypassed, and so does the
 * mirror on disk (saveGreens). */
function rememberBaseline(sha: string, baseline: MainBaseline): void {
  memoSetLru(baselineCache, sha, baseline, BASELINE_CACHE_MAX);
  saveGreens();
}

/** How many reds the verdict file keeps (the newest). */
const SAVED_REDS_MAX = 64;

/** The file the cache's verdicts are mirrored to (persistBaselineVerdicts), or undefined while no
 * team process has asked for it: the CLI and the tests keep the cache in memory only. */
let greensFile: string | undefined;

/** Mirror the verdicts to disk, so the team's next generation starts with them. A restart
 * used to empty the cache, and the first run after every restart re-ran the suite on a main the
 * previous generation had already verified (41 of 319 baseline runs over 2026-10-02..12 started
 * within 10 minutes of an orchestrator start). A green is a fact about an
 * immutable tree. A red is provisional (shouldRerunRed), so it is saved only as the main watch's
 * record — sha, script and failing tests, the newest SAVED_REDS_MAX — and a loaded red is
 * re-run by the next worktree that consults it, like any red seen in one worktree. Best
 * effort: a failed write costs at most a re-run after the next restart. */
function saveGreens(): void {
  if (greensFile === undefined) return;
  const greens = [...baselineCache.values()]
    .filter((b) => b.status === "green")
    .map((b) => ({
      sha: b.sha,
      ...(b.inheritedFrom !== undefined ? { inheritedFrom: b.inheritedFrom } : {}),
      ...(b.checkedAt !== undefined ? { checkedAt: b.checkedAt } : {}),
    }));
  const reds = [...baselineCache.values()]
    .filter((b) => b.status === "red")
    .slice(-SAVED_REDS_MAX)
    .map((b) => ({
      sha: b.sha,
      script: b.script,
      failingTests: b.failingTests ?? [],
      ...(b.failingOffenders !== undefined ? { failingOffenders: b.failingOffenders } : {}),
      ...(b.checkedAt !== undefined ? { checkedAt: b.checkedAt } : {}),
    }));
  try {
    writeJsonAtomic(greensFile, { greens, reds });
  } catch {
    // A read-only or full disk: the in-memory cache still answers this generation.
  }
}

/** Load the verdicts a previous generation saved under `root` and keep mirroring them
 * there (saveGreens). Called once at team startup (cli/cli-start.ts). An entry the cache already
 * holds is left as it is, and a malformed file or entry reads as no data. */
export function persistBaselineVerdicts(root: string): void {
  const file = baselineVerdictsPath(root);
  greensFile = undefined; // the load below re-writes nothing it just read
  const stored = readJsonFile<{ greens?: unknown; reds?: unknown }>(file);
  for (const entry of storedVerdictList(stored, "greens")) restoreGreenVerdict(entry);
  let newestRed: string[] | undefined;
  for (const entry of storedVerdictList(stored, "reds")) {
    const restored = restoreRedVerdict(entry);
    // saveGreens writes the reds in cache insertion order, so the last well-formed one is the
    // newest red the previous generation held — the record of main's own failures to seed.
    if (restored !== undefined) newestRed = restored;
  }
  if (newestRed !== undefined) seedKnownFailures(root, newestRed);
  greensFile = file;
}

/** A saved entry whose shape passed the well-formedness guard. */
type StoredBaselineEntry = Record<string, unknown> & { sha: string };

/** The saved array for one kind of verdict, or an empty list when absent or not an array. */
function storedVerdictList(stored: { greens?: unknown; reds?: unknown } | null | undefined, key: "greens" | "reds"): unknown[] {
  const value = stored?.[key];
  return Array.isArray(value) ? value : [];
}

/** A saved entry that is an object with a 40-64 hex `sha`, or null when it is not. */
function storedVerdictEntry(entry: unknown): StoredBaselineEntry | null {
  if (!isJsonObject(entry)) return null;
  if (typeof entry.sha !== "string" || !/^[0-9a-f]{40,64}$/.test(entry.sha)) return null;
  return entry as StoredBaselineEntry;
}

/** Restore one saved green, carrying an optional `inheritedFrom`, unless the cache holds it. */
function restoreGreenVerdict(entry: unknown): void {
  const parsed = storedVerdictEntry(entry);
  if (parsed === null || baselineCache.has(parsed.sha)) return;
  const from = typeof parsed.inheritedFrom === "string" ? { inheritedFrom: parsed.inheritedFrom } : {};
  // The stamp goes through stampAtOrBefore (src/text/datetime.ts): dateStamp's range gate plus
  // the not-in-the-future horizon — a hand-edited past-Date-range or future stamp reads as
  // absent, the full check's due-now path, instead of anchoring the hourly cadence past every
  // clock after every restart. The verdict itself still restores.
  const stamp = stampAtOrBefore(parsed.checkedAt, undefined);
  const checkedAt = typeof stamp === "number" ? { checkedAt: stamp } : {};
  rememberBaseline(parsed.sha, { status: "green", sha: parsed.sha, ...from, ...checkedAt });
}

/** Restore one saved red, carrying its failing tests (and offenders, when captured), unless the
 * cache holds it. Returns the restored entry's failing tests — an empty array when it names
 * none — or undefined when nothing was restored (malformed, or already held). */
function restoreRedVerdict(entry: unknown): string[] | undefined {
  const parsed = storedVerdictEntry(entry);
  if (parsed === null || baselineCache.has(parsed.sha)) return undefined;
  const failingTests = Array.isArray(parsed.failingTests)
    ? parsed.failingTests.filter((t): t is string => typeof t === "string")
    : [];
  const script = typeof parsed.script === "string" ? { script: parsed.script } : {};
  // The same stampAtOrBefore gate and horizon as restoreGreenVerdict: a corrupt or future stamp
  // reads as absent, and the red still restores with its failing tests.
  const stamp = stampAtOrBefore(parsed.checkedAt, undefined);
  const checkedAt = typeof stamp === "number" ? { checkedAt: stamp } : {};
  const failingOffenders = parsedFailingOffenders(parsed.failingOffenders);
  rememberBaseline(parsed.sha, {
    status: "red",
    sha: parsed.sha,
    ...script,
    ...checkedAt,
    failingTests,
    ...(failingOffenders !== undefined ? { failingOffenders } : {}),
  });
  return failingTests;
}

/** A saved red's failingOffenders, or undefined when absent or malformed: its values must be
 * arrays of strings (an old saved verdict without the field reads as none). */
function parsedFailingOffenders(value: unknown): Record<string, string[]> | undefined {
  if (!isJsonObject(value)) return undefined;
  const out: Record<string, string[]> = {};
  for (const [title, list] of Object.entries(value)) {
    if (Array.isArray(list) && list.every((o) => typeof o === "string")) out[title] = [...list];
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** In-flight dedup: concurrent runs on the same not-yet-cached SHA (a fresh main move wakes
 * every role's verifier at once) share one check run instead of racing N npm invocations. Keyed by
 * SHA for ordinary checks; a re-verification adds its worktree, because joining another
 * worktree's run would observe the wrong environment — the one thing it exists to re-test. */
const baselineInFlight = new Map<string, Promise<MainBaselineCheck>>();

/** Should a cached RED be re-run here instead of trusted? A red says as much about the
 * environment the check ran in as about the tree — a worktree mid-install, or a machine under
 * the load the team deliberately creates starving a timing-sensitive test (BUGS.md's
 * load-sensitive tests entry). The role runners consult this team-shared cache and, before
 * 2026-09-18, trusted a red forever: one environmental red blocked every code role until main
 * moved, and main could not move, because blocking the code roles is exactly what stops it —
 * a deadlock broken only by restarting the orchestrator, since the cache is per-process.
 *
 * So a red is provisional until two DIFFERENT worktrees have seen it. The second observer pays
 * one extra suite run and a green from it promotes the SHA team-wide; a second red makes the
 * verdict authoritative for everyone. The cost is bounded at ONE confirmation run per SHA, not
 * one per role. `reverifyRed` still forces a run unconditionally for the redeploy gate, whose
 * false block is expensive enough to always pay for its own opinion. */
function shouldRerunRed(cached: MainBaseline, wt: string, reverifyRed: boolean): boolean {
  if (cached.status !== "red") return false;
  if (reverifyRed) return true;
  const seen = cached.redFrom ?? [];
  return seen.length < 2 && !seen.includes(wt);
}

/** Record a green baseline verdict for `sha` WITHOUT running anything. Its last src caller was
 * the merge path (src/merge/merge-to-main.ts's mergeToMain), after its fast-forward SUCCEEDED and
 * an in-lock check or no-op gate pre-check had observed the exact SHA that just became main; that
 * path went with parts 4l/3 and 4m/3, so no live src caller remains.
 * Seeding
 * here means that once the merge completes — main now points at this very SHA — the next fresh
 * run's checkMainBaseline is a cache hit instead of re-running the full suite on an
 * already-verified tree: for tumwater itself that saves one redundant `npm test` (~1 min) per
 * merged code run, plus every other role waking on "main moved" stalling behind that in-flight
 * run. Never seed a pre-rebase head: whenever main moved under the review, that SHA never
 * becomes main and the entry would silently miss (BUGS.md 2026-09-08). Safe because git trees
 * are immutable — a SHA's content cannot change under a cached verdict, the same staleness
 * semantics checkMainBaseline already has for its own entries. Only a directly observed pass may
 * seed this; skips and failures leave the baseline unknown (the caller decides). */
export function noteGreenBaseline(sha: string): void {
  rememberBaseline(sha, { status: "green", sha });
}

/** Settle `sha`'s red verdict by a re-run of only its failing tests on the same tree
 * (build-check-rerun.ts; the main watch's confirmation, which replaced a second full run): with
 * none failing again the SHA is promoted green, as the full re-run's green promoted it — every test
 * has now passed on this tree — and otherwise the red narrows to the tests that failed again.
 * Returns the settled verdict, or null when `sha` holds no red to settle. */
export function settleRedByRerun(sha: string, failing: readonly string[]): MainBaseline | null {
  const red = baselineCache.get(sha);
  if (red?.status !== "red") return null;
  // A re-run confirms the red, it is not a fresh full run: carry the prior red's checkedAt through
  // both outcomes, so a confirmation never extends the hour an hourly cadence measures from.
  const settled: MainBaseline = failing.length === 0
    ? { status: "green", sha, ...(red.checkedAt !== undefined ? { checkedAt: red.checkedAt } : {}) }
    : { ...red, failingTests: [...failing] };
  rememberBaseline(sha, settled);
  return settled;
}

/** Record an INHERITED green for `sha` (MainBaseline.inheritedFrom): a tree no check ran on, whose
 * only difference from the green-verified `from` is in review-exempt paths. Historically the
 * merge path seeded the head about to become main this way, as noteGreenBaseline calls did; that
 * caller went with parts 4l/3 and 4m/3, so no live src caller remains. It never displaces an
 * observed verdict: a check that actually ran on this tree knows more than the carry-over. */
export function noteInheritedGreen(sha: string, from: string): void {
  const prior = baselineCache.get(sha);
  if (prior && prior.inheritedFrom === undefined) return;
  rememberBaseline(sha, { status: "green", sha, inheritedFrom: from });
}

/** How far down main's first-parent history inheritedGreen looks for a verdict to carry over. main
 * gains about two dozen commits an hour under a full team, and the walk stops at the first cached
 * verdict anyway (the watch caches a verdict for each new tip it checks), so this bound only caps
 * the rev-list on a cold cache. The main watch's red-opener walk (main-settle.ts) reuses it: a red
 * spell is recent, so the nearest non-exempt ancestor sits well within the bound. */
export const INHERIT_WALK_MAX = 64;

/** The body of a `git rev-list --first-parent --max-count=<max> <ref>` read — the walk the
 * first-parent scans in this module share, plus the main watch's full-check anchor walk
 * (main-watch-full.ts's `fullCheckPlan`) and self-redeploy's newest-green-above-build scan
 * (src/redeploy/redeploy-target.ts), spelled the same on purpose so a change to the walk shape
 * (the bound, the `--first-parent` flag) lands once. (The main watch's red-opener walk
 * (main-settle.ts's `redOpener`) does NOT use this: it reuses only the bound and inlines its
 * own rev-list.)
 * `inheritedGreen` and `watchedBaseline` walk a commit's ancestors (`${sha}^` / `${tip}^`, the
 * commit itself excluded); the full-check anchor walk starts at a commit (the tip) and walks down.
 * Never throws: a git failure is an empty list, and every caller already treats that as its
 * no-history fallback answer. */
export async function firstParentWalk(wt: string, ref: string, max: number): Promise<string[]> {
  return gitLines(await gitTry(wt, "rev-list", "--first-parent", `--max-count=${max}`, ref));
}

/** The first-parent commits strictly above the newest cached FULL-green verdict at or below
 * `tip`, oldest-first — the range a fresh red's opener is bisected across (main-settle.ts, Hourly
 * full check part 3a/4). The newest full green is the newest cached verdict that carries
 * `checkedAt` (part 2a/4) and is green; only a full check stamps `checkedAt`, so inherited and
 * merge-seeded verdicts are skipped, as in fullCheckPlan's anchor rule. Commits above the anchor
 * (its child up through `tip`) are the candidates a red first seen at `tip` could have opened
 * at. Empty when no such anchor exists, the range is a single commit, or the walk fails — the
 * caller then names the tip as today. Never throws. */
export async function commitsAboveFullGreen(wt: string, tip: string): Promise<string[]> {
  const walk = await firstParentWalk(wt, tip, INHERIT_WALK_MAX); // newest-first, tip first
  let anchor = -1;
  for (let i = 0; i < walk.length; i++) {
    const v = baselineCache.get(walk[i]!);
    if (v?.checkedAt !== undefined && v.status === "green") {
      anchor = i;
      break;
    }
  }
  if (anchor <= 0) return []; // no full green, or the tip itself is the anchor (one-commit range)
  return walk.slice(0, anchor).reverse(); // the anchor's child (oldest) … tip (newest)
}

/** A green for `sha` carried over from its nearest verdict-bearing first-parent ancestor, or null
 * when there is none to carry. The nearest ancestor with a cached verdict must be GREEN, and the
 * tree diff from it to `sha` must touch only `exemptPaths` (config.review.exemptPaths, the same
 * patterns that let a doc-only change merge with no build check at all). Under that policy a doc
 * commit cannot change the suite's verdict, so re-running the suite on every doc-only move of main
 * buys nothing. Before this, 82% of the baseline runs (260 of 319 over 2026-10-02..12) ran on a
 * main whose tip was doc commits on top of a code merge that had already seeded green. The nearest
 * RED stops the walk: a doc commit after a red may be the fix, so it is re-checked, never inherited
 * past. An uncached ancestor is walked through, since the single diff from the green covers it.
 * Never throws: any git failure means no inheritance, and the caller runs the suite as before. */
async function inheritedGreen(wt: string, sha: string, exemptPaths: readonly string[]): Promise<MainBaseline | null> {
  const ancestors = await firstParentWalk(wt, `${sha}^`, INHERIT_WALK_MAX);
  for (const ancestor of ancestors) {
    const verdict = baselineCache.get(ancestor);
    if (verdict === undefined) continue;
    if (verdict.status !== "green") return null;
    const files = await treeDiffFiles(wt, ancestor, sha);
    if (files === null || !isExemptDiff(files, [...exemptPaths])) return null;
    return { status: "green", sha, inheritedFrom: ancestor };
  }
  return null;
}

/** The review-exempt patterns a config slice carries, or an empty list (no inheritance) when it
 * carries none. Doctor and the tests can hand torn or partial slices, so the shape is re-checked
 * here. */
function exemptPathsOf(config: CheckConfigSlice): string[] {
  const patterns = config.review?.exemptPaths;
  return Array.isArray(patterns) ? patterns.filter((p): p is string => isNonEmptyString(p)) : [];
}

/** The cached verdict for `sha` WITHOUT running anything — "green", "red", or undefined when this
 * process holds none. The redeployer's urgency carve-out consults it first (BUGS.md 2026-09-30): a
 * verdict already in hand answers the RUNNING build's redness for free — the warm path, a red
 * observed here while that SHA was still main's tip. Undefined — a cold cache, e.g. a fresh
 * orchestrator that inherited a stale build — sends the caller to run the check itself
 * (redeploy.ts's witness worktree at the build SHA), which is recorded in this same cache and
 * answers every later consult. Read-only: deciding a SHA's verdict is checkMainBaseline's alone. */
export function cachedBaselineVerdict(sha: string): "green" | "red" | undefined {
  return baselineCache.get(sha)?.status;
}

/** The main watch's newest verdict for `sha` (default: `wt`'s HEAD) or its nearest first-parent
 * ancestor the cache holds one for — looking at most INHERIT_WALK_MAX commits down — WITHOUT
 * running anything; null when there is none. No merge seeds the cache since parts 4l/3 and 4m/3
 * removed the in-lock and batch checks, so every verdict in it is a full check the watch
 * (main-watch.ts) or another consumer ran, or a doc-only inheritance of one, and the red-main
 * reads (main-red.ts) answer from here
 * rather than start a full check. Never throws: a git failure reads as no verdict. */
export async function watchedBaseline(wt: string, sha?: string): Promise<MainBaseline | null> {
  const tip = sha ?? (await refSha(wt, "HEAD"));
  if (!tip) return null;
  const own = baselineCache.get(tip);
  if (own) return own;
  const ancestors = await firstParentWalk(wt, `${tip}^`, INHERIT_WALK_MAX);
  for (const ancestor of ancestors) {
    const verdict = baselineCache.get(ancestor);
    if (verdict) return verdict;
  }
  return null;
}

/** True when the main watch (src/baseline/main-watch.ts) verifies main — the configs where no
 * merge seeds a green verdict (`watchedBaseline`'s doc) and the watch has a check to run: a
 * declared check and a `check.mergeCommand` (or its gate-command fallback) in effect. In this
 * mode the redeployer reads the watch's verdicts and starts no full check of its own
 * (redeployTarget's `watched`). False when the project declares no check, or when a blank
 * `check.mergeCommand` makes `mergeCommandOf` undefined and leaves the redeployer to run its own
 * full check. Never throws: detection resolves to null, which is also false. */
export function watchVerifiesMain(root: string, config?: CheckConfigSlice): boolean {
  return detectBuildCheck(root, config) !== null && mergeCommandOf(config) !== undefined;
}

/** Verify main's own build/test suite at `wt`'s HEAD — which must be pristine main (the caller
 * is the fresh-run path right after resetWorktreeToMain; a dirty or ahead worktree would
 * measure the wrong thing). Cache hit returns immediately; on miss runs detectBuildCheck +
 * runBuildCheck once per SHA (in-flight deduped) and caches green/red. Never throws: git,
 * detection, and execution failures all resolve to no verdict (nothing to verify). */
export async function checkMainBaseline(
  wt: string,
  /** The live config — the declared check is detected through it (plans/portability.md
   * §6/7), so a configured command verifies main on a non-npm repo too. Required in this
   * position: detection needs it, and an optional trailing parameter would let future
   * callers skip the baseline check entirely. */
  config: CheckConfigSlice,
  /** Called once per actual script run (never for cache hits or deduped waiters) with what ran
   * and how long it took — the caller's hook for a build_check event. */
  onRun?: (run: BaselineCheckRun) => void,
  /** Ignore a cached RED verdict and run the suite here instead (a cached green still short-
   * circuits — see baselineCache). For the caller whose false block is expensive enough to pay
   * one extra run: the redeploy path, where trusting another worktree's environmental red
   * strands the team on a stale build until main moves. A green from the re-run promotes
   * the SHA team-wide, so every consumer reads main green. */
  reverifyRed = false,
  /** Ignore the cache entirely and run the suite here, even over a GREEN verdict. For the one
   * caller that cannot trust a green (BUGS.md 2026-10-06: the review gate re-attributing a
   * repeated gate failure): a clock- or load-sensitive test can pass on an immutable SHA early
   * and fail later, so main's cached green may no longer be true. The fresh verdict is returned
   * but never overwrites an observed green (the write guard below), so the SHA's green keeps its
   * authority for every other consumer. It does replace an inherited one. */
  forceFresh = false,
  /** The sleep clock the run measures host suspension with; defaults to the real
   * sampleSleepClock. A test seam — production callers leave it unset. */
  sampleSleep: SleepSampler = sampleSleepClock,
  /** Accept only a verdict a check actually produced on this tree: an inherited green
   * (MainBaseline.inheritedFrom) reads as a cache miss, and none is inherited. For attribution
   * (main-red.ts's mainTipVerdict). A green there convicts the change of a red check, and a
   * doc edit main gained since its last observed green can break a test that reads the docs,
   * so only a real run may answer. A green from that run upgrades the SHA's verdict, and a red
   * replaces the inherited green for every consumer. */
  observedOnly = false,
  /** The check permit tier the run queues at; the main watch asks for the merge tier. */
  tier: number = CHECK_TIER.other,
  /** Scope the in-flight dedup key to this worktree. The main watch's full-check pass runs in
   * its own `_main-full` mirror and must not join (or be joined by) a gate's main-tip verdict
   * for the same SHA in `_gate-main`: the pass exists so those can run independently
   * (docs/invariants.md INV-CZ3). The verdict cache and the inherited-green walk are unchanged. */
  dedupByWorktree = false,
): Promise<MainBaselineCheck> {
  const sha = await refSha(wt, "HEAD");
  if (!sha) return { baseline: null }; // No HEAD (unborn branch) — nothing to key on.
  const { cached, key } = cachedBaselineFor(sha, wt, { reverifyRed, observedOnly, forceFresh });
  if (cached) return { baseline: cached };
  // A re-run of a red keys the in-flight map by worktree (key !== sha): joining another
  // worktree's run would observe the environment this run exists to re-test, and it is not a
  // carry-over candidate either — only a SHA with no cached verdict may inherit a green.
  if (!forceFresh && !observedOnly && key === sha) {
    // Outside the in-flight dedup below on purpose: a forceFresh or observedOnly caller joining
    // a pending promise must get a run, never a carried-over verdict.
    const inherited = await inheritedBaselineFor(wt, sha, config);
    if (inherited) return { baseline: inherited };
  }
  // The ordinary key is the SHA (one run per SHA team-wide); a worktree-scoped caller asks for
  // its own run in its own mirror instead, so two mirrors can check the same SHA concurrently.
  const dedupKey = dedupByWorktree ? `${sha}\u0000${wt}` : key;
  let pending = baselineInFlight.get(dedupKey);
  if (!pending) {
    pending = runBaselineOnce(sha, wt, config, onRun, sampleSleep, tier);
    baselineInFlight.set(dedupKey, pending);
  }
  try {
    return await pending;
  } finally {
    if (baselineInFlight.get(dedupKey) === pending) baselineInFlight.delete(dedupKey);
  }
}

/** The usable cached verdict for `sha` — or null when the suite must run — together with the
 * in-flight key its run dedups on. Applies the observedOnly inherited-green filter, the
 * forceFresh / red re-run short-circuit, and the worktree-qualified key a red re-run keys by.
 * `key === sha` tells the caller the SHA had no verdict to re-run (a possible carry-over
 * candidate); a worktree-qualified key is a pending red re-run, which never inherits. */
function cachedBaselineFor(
  sha: string,
  wt: string,
  opts: { reverifyRed: boolean; observedOnly: boolean; forceFresh: boolean },
): { cached: MainBaseline | null; key: string } {
  const stored = baselineCache.get(sha);
  const cached = opts.observedOnly && stored?.inheritedFrom !== undefined ? undefined : stored;
  const usable =
    cached && !opts.forceFresh && !shouldRerunRed(cached, wt, opts.reverifyRed) ? cached : null;
  const key = cached?.status === "red" ? `${sha}\u0000${wt}` : sha;
  return { cached: usable, key };
}

/** The inherited green for `sha` across review-exempt ancestors, or null when there is none to
 * carry over. The exemptPathsOf(config) + inheritedGreen(wt, sha, exempt) walk, the post-await
 * cache re-read (a run that settled meanwhile knows more than the carry-over), and the
 * rememberBaseline re-seed of the carried-over verdict. */
async function inheritedBaselineFor(
  wt: string,
  sha: string,
  config: CheckConfigSlice,
): Promise<MainBaseline | null> {
  const exempt = exemptPathsOf(config);
  const inherited = exempt.length > 0 ? await inheritedGreen(wt, sha, exempt) : null;
  if (inherited) {
    // Re-read after the await: a run that settled meanwhile knows more than the carry-over.
    const settled = baselineCache.get(sha);
    if (settled) return settled;
    rememberBaseline(sha, inherited);
    return inherited;
  }
  return null;
}

/** Run the declared check once under the same process-wide check permit the scoped checks take,
 * retrying once when the first attempt made no verdict about the tree (a late deadline, a
 * foreign kill, a host sleep). Returns the outcome and its duration, or null when no check is
 * declared (nothing to verify, nothing to block on). */
async function detectedBaselineOutcome(
  wt: string,
  config: CheckConfigSlice,
  onRun: ((run: BaselineCheckRun) => void) | undefined,
  sampleSleep: SleepSampler,
  tier: number,
): Promise<{ outcome: BuildCheckOutcome; durationMs: number } | null> {
  const check = detectBuildCheck(wt, config);
  if (!check) return null; // No declared check — nothing to verify, nothing to block on.
  // The same process-wide check permit the scoped checks take (build/build-check.ts's
  // withCheckPermit): this runs the suite directly, so it must count against the cap too.
  // Only the one run per key holds a permit; deduped waiters above await `pending` holding
  // none.
  return withCheckPermit(
    config,
    tier,
    () =>
      runWithCleanRetry(
        () => runBuildCheck(wt, check, undefined, undefined, sampleSleep),
        // Weather (a late deadline, a foreign kill, a host sleep) made no verdict about the
        // tree: the first attempt is priced as its own run, and the retry's outcome stands —
        // the same rule runScopedBuildCheck applies at every other scope.
        (first, dur) => onRun?.({ outcome: first, durationMs: dur }),
      ),
    undefined,
    "main baseline",
  );
}

/** Build the green/red verdict from a run's outcome, folding the prior red's observed worktrees
 * (redFrom) into a fresh red. Does not write the cache — the caller decides whether to promote. */
function baselineFromOutcome(sha: string, wt: string, outcome: BuildCheckOutcome): MainBaseline {
  const prior = baselineCache.get(sha);
  const priorRedFrom = prior?.status === "red" ? (prior.redFrom ?? []) : [];
  const checkedAt = Date.now(); // a full check just ran on this tree: stamp when it finished
  return outcome.status === "passed"
    ? { status: "green", sha, checkedAt }
    : {
        status: "red",
        sha,
        checkedAt,
        script: outcome.script,
        outputTail: outcome.outputTail,
        failingTests: outcome.failingTests ?? [],
        ...(outcome.failingTestFiles ? { failingTestFiles: outcome.failingTestFiles } : {}),
        ...(outcome.failingOffenders ? { failingOffenders: outcome.failingOffenders } : {}),
        redFrom: priorRedFrom.includes(wt) ? priorRedFrom : [...priorRedFrom, wt],
      };
}

/** Persist a freshly-run verdict unless a concurrent run already promoted the SHA with an
 * observed green. A green is always recorded (promoting a provisional red); a red never
 * overwrites an observed green — a concurrent run may have promoted this SHA while this one was
 * still going. An inherited green is no observation, so this run's verdict replaces it either
 * way. */
function rememberPromotableBaseline(sha: string, baseline: MainBaseline): void {
  // A green is always recorded (promoting a provisional red); a red never overwrites an
  // observed green — a concurrent run may have promoted this SHA while this one was still
  // going. An inherited green is no observation, so this run's verdict replaces it either way.
  const current = baselineCache.get(sha);
  if (current?.status !== "green" || current.inheritedFrom !== undefined) rememberBaseline(sha, baseline);
}

/** Run the suite once for `sha` at `wt`: detect the check, run it under the permit with a clean
 * retry and its two onRun calls, fold the outcome into a verdict — skips and slept-through
 * failures return no verdict and write nothing — and promote it unless an observed green
 * outranks it. This replaces the old `(async () => …)()` closure stored in the in-flight map. */
async function runBaselineOnce(
  sha: string,
  wt: string,
  config: CheckConfigSlice,
  onRun: ((run: BaselineCheckRun) => void) | undefined,
  sampleSleep: SleepSampler,
  tier: number,
): Promise<MainBaselineCheck> {
  const detected = await detectedBaselineOutcome(wt, config, onRun, sampleSleep, tier);
  if (!detected) return { baseline: null };
  const { outcome, durationMs } = detected;
  onRun?.({ outcome, durationMs });
  if (outcome.status === "skipped") {
    // Environmental (timeout/no-npm), after the clean retry above for weather shapes:
    // warn-and-proceed semantics like the gate's pre-check; never cache red for a skip.
    return { baseline: null, skipReason: outcome.skipReason, run: outcome.run };
  }
  if (outcome.status === "failed" && (outcome.run?.sleptMs ?? 0) > SLEEP_SPAN_TOLERANCE_MS) {
    // A failure the host slept through made no verdict about the tree either (BUGS.md
    // 2026-09-30): the sleep expired a test's own wall-clock wait at the wake and the suite
    // exited 1 inside the deadline. Caching it red would make sleep weather the team's
    // authoritative red main, so nothing is cached — the next consult re-runs, and a clean
    // verdict then settles the SHA exactly as before.
    return { baseline: null, run: outcome.run, unverified: true };
  }
  const baseline = baselineFromOutcome(sha, wt, outcome);
  rememberPromotableBaseline(sha, baseline);
  return { baseline };
}

/** Is main green at the mirror worktree's HEAD? checkMainBaseline caches a verdict for every SHA
 * it runs on, so the common case is a cache hit. A head that only added doc commits on top of such
 * a SHA inherits its green (checkMainBaseline's inheritedGreen). The
 * redeployer's cooldown pre-warm asks this for every new head, and those doc heads were most of the
 * harness's baseline runs (247 of 319 over 2026-10-02..12). Otherwise the project's declared check
 * runs once in the mirror. No declared check or an environmental skip reads as green — the gates'
 * warn-and-proceed policy.
 *
 * A cached RED, though, is re-verified here (checkMainBaseline's `reverifyRed`) instead of
 * being taken as given. A red verdict can belong to the worktree that produced it rather than
 * to the tree, and the redeploy gate that asks this is the one place where believing a wrong
 * red is expensive: it strands the whole team on a stale build with no retry until main
 * moves. One extra suite run per red head buys that, and a green from it promotes the SHA for
 * every other gate too. */
export async function mainIsGreen(
  mirrorWt: string,
  /** The live config — the declared check is detected through it (plans/portability.md
   * §6/7), so a configured command makes the green check run on a non-npm repo too; its
   * maxConcurrentChecks sizes the check permit this run takes. */
  config: CheckConfigSlice,
  /** Hook for the build_check event — this run is a minute of the team's time and belongs in
   * the feed like the role runners' own baseline checks. */
  onRun?: (run: BaselineCheckRun) => void,
): Promise<boolean> {
  const check = await checkMainBaseline(mirrorWt, config, onRun, true);
  return check.baseline ? check.baseline.status === "green" : true;
}
