import path from "node:path";
import { baseRoleOf } from "../roles/runner-ids.js";
import { enqueueRolePrompt, queuedRolePromptRecords, queuedRolePrompts } from "../inbox/inbox.js";
import { cancelQueuedFile } from "../inbox/inbox-cancel.js";
import { stripPromptIdMarker } from "../inbox/prompt-not-before.js";
import { liveConfig } from "../config/config.js";
import { mergeCommandOf, rerunCommandOf } from "../build/build-check-detect.js";
import { canRerun, rerunCommandLine, rerunTests } from "../build/build-check-rerun.js";
import { runScopedBuildCheck } from "../build/build-check-scoped.js";
import { failureHeadline, FAILING_TESTS_MAX } from "../build/build-check-report.js";
import { baselineCheckEventLogger, type BaselineCheckRun } from "../build/build-check-events.js";
import { baselineCache, checkMainBaseline, watchedBaseline } from "./main-baseline.js";
import { buildMainRedNote } from "../prompt/gate-notes.js";
import { logEventBestEffort, warnEventBestEffort, TUMWATER_SOURCE } from "../events/events.js";
import type { TumwaterConfig } from "../config/config-schema.js";
import { errorMessage } from "../text/text.js";
import { mainRedPhrase, plural } from "../text/phrases.js";
import { clipToWidth } from "../text/text-width.js";
import { shortSha } from "../text/format.js";
import { branchExists, branchHead, branchesPhrase, headOf, isMergedInto } from "../git/git.js";
import { fullMainWorktreePath, gateMainWorktreePath } from "../paths.js";
import { useWorktree } from "../git/worktree-use.js";
import { ensureDetachedWorktree } from "../git/worktree.js";

/** Red-main baseline hand-off: verify MAIN ITSELF's suite and feed its verdict to the surviving
 * readers — the `ci` healer's hand-off (`mainRedHealNote`), the main watch's green clear, and
 * the merge path's `mainTipVerdict` — rather than blocking a code role's authoring run (the
 * red-main authoring block came off with the pre-merge blocks, parts 3g/3–3j/3 and 3d/3–3f/3,
 * so a code role authors on a red main). Split out of runner.ts — which keeps the
 * run lifecycle around it — because this is a self-contained policy with its own per-process
 * state (one harness-level `main_red_hold` event AND one queued healer prompt per
 * newly-discovered red SHA) and its own
 * event contract; what it borrows from the role is identity and the role's worktree, and it
 * consumes
 * main-baseline.ts's checkMainBaseline machinery (detection + execution + per-SHA cache),
 * which stays unaware of runs. */

/** The last main SHA for which this process logged a red-main hold event (the baseline check): one
 * harness-level warning per newly-discovered red SHA, not one per role's run —
 * module-level so every runner in the team shares it. A restart re-logs once: the cache is cold
 * then too, and an operator restarting into a still-red main should see why nothing merges. */
let lastMainRedSha: string | null = null;

/** The key of the last failing set the healer was sent a prompt for: the sorted failing test
 * names, or the red SHA when the red names none. Two red commits with the same failing set send
 * one heal prompt, not one per commit; a green main observed by the ci handoff
 * (`mainRedHealNote`) or the main watch (`clearHealKeyOnGreen`) clears it, so a set that
 * returns after green is healed again. The key is per process; what bounds ci's inbox across
 * restarts is queueHealPrompt's replacement of a waiting heal prompt. */
let lastHealKey: string | null = null;

/** The failing tests a red verdict names, when the list is complete — non-empty and short of
 * FAILING_TESTS_MAX, which may have been cut short (the same rule as onlyKnownMainFailures).
 * Empty when it names none: main's red is then not a set of known failures, and the heal is
 * keyed to the red SHA rather than a failing set (the event reads "a change whose own check
 * fails is kept until main moves"). */
export function namedFailures(red: { failingTests?: string[] }): string[] {
  const tests = red.failingTests ?? [];
  return tests.length > 0 && tests.length < FAILING_TESTS_MAX ? tests : [];
}

/** The red-main message's shared spine — the SHA, script, and failure headline a red baseline
 * carries, phrased once so the once-per-SHA warning and the event's text cannot drift apart
 * over what main looks like. `action` is the consequence each caller names. */
function redMainMessage(red: { sha: string; script?: string; outputTail?: string[] }, action: string): string {
  const firstLine = failureHeadline(red.outputTail);
  return `${mainRedPhrase(red.sha)} (${red.script}${firstLine ? `: ${firstLine}` : ""}) — ${action}`;
}

/** Log the team-wide `main_red_hold` event (the notify hook pages it) for `red`'s SHA at
 * most once per process, and hand the red suite to the healer. Module-level (with
 * lastMainRedSha) so the ci handoff (`mainRedHealNote`) and mainTipVerdict share one guard:
 * whichever observes the red first logs it, the other stays silent. `foundBy` is the role
 * whose path verified the red — when that role is not ci itself, one prompt is enqueued to
 * ci's own inbox (replacing a heal prompt already waiting there, queueHealPrompt) so the
 * healer runs on the orchestrator's next poll instead of waiting out
 * its own interval or deferral; ci finding its own red skips the enqueue because its running
 * run already carries the note and IS the heal (and enqueuing from inside it would queue a
 * second run). A queued per-role prompt makes the role due by itself (`isEligible`,
 * scheduling.ts, returns `{ run: true, reason: "inbox" }` on a non-empty inbox before any
 * interval, backoff, or
 * deferral check), and `pollRunnerReasons` skips the need-based deferral block for reason
 * `inbox`, so no scheduler change is needed. A heal prompt that cannot be queued is warned under
 * `foundBy` and clears the heal key, never thrown. */
function warnMainRedOnce(
  root: string,
  red: { sha: string; script?: string; outputTail?: string[]; failingTests?: string[] },
  foundBy: string,
): void {
  if (lastMainRedSha === red.sha) return;
  lastMainRedSha = red.sha;
  const named = namedFailures(red);
  logEventBestEffort(root, {
    source: TUMWATER_SOURCE,
    type: "main_red_hold",
    sha: red.sha,
    script: red.script,
    ...(named.length > 0 ? { failingTests: named } : {}),
    message:
      named.length > 0
        ? `${mainRedPhrase(red.sha)} (${plural(named.length, "failing test")}: ${clipToWidth(named[0] ?? "", 80)}${named.length > 1 ? `, +${named.length - 1} more` : ""}); changes that add no new failures still merge`
        : redMainMessage(red, "a change whose own check fails is kept until main moves"),
  });
  // The ci role is the healer, and it schedules as an observer, so a red main discovered by any
  // other path could sit unrepaired until ci's own interval or a coincidental wake.
  // Queue the heal: one prompt per newly-verified red SHA per process (a restart re-queues
  // once, desirable because the cache is cold then too). With named failures the key is the
  // failing set, so a second red commit with the same failures queues nothing.
  const healKey = named.length > 0 ? [...named].sort().join("\n") : red.sha;
  if (lastHealKey === healKey) return;
  lastHealKey = healKey;
  if (baseRoleOf(foundBy) !== "ci") {
    try {
      queueHealPrompt(root, mainRedHealPrompt(red.sha));
    } catch (err) {
      // Clear the key so a later verification retries the heal. lastMainRedSha stays set, so a
      // second call for this same SHA still returns early: the retry comes with the next red
      // SHA or a fresh process.
      lastHealKey = null;
      warnEventBestEffort(root, foundBy, `could not queue the heal prompt for ci: ${errorMessage(err)}`);
    }
  }
}

/** The one-line, self-limiting directive queued for the ci healer when a non-ci path
 * newly verifies a red main. It names the short SHA the check was reported red at, tells the
 * healer to verify main is green now, and to reproduce and land the fix only if it is still
 * red. The self-limiting wording is the green race's whole handling: if main turned green
 * before the healer consumes the prompt, mainRedHealNote returns undefined (no `<main-red>`
 * note is appended) and the "verify green" clause makes the run a no-op. */
export function mainRedHealPrompt(
  sha: string,
  detail?: { culprit: string; failingTests: readonly string[]; outputTail?: readonly string[]; rerun?: string },
): string {
  const base = `${HEAL_PROMPT_OPENING}${shortSha(sha)}. Verify main is green now; if it is still red, reproduce the failure and land the fix.`;
  if (!detail) return base;
  const tests = detail.failingTests.length > 0 ? ` Failing: ${detail.failingTests.join("; ")}.` : "";
  const rerun = detail.rerun ? ` ${rerunAdvice(detail.rerun)}` : "";
  const tail = detail.outputTail && detail.outputTail.length > 0 ? ` Output tail: ${detail.outputTail.join(" | ")}` : "";
  return `${base} The watch named ${shortSha(detail.culprit)} as the commit that turned it red.${tests}${rerun}${tail}`;
}

/** The heal's one instruction about re-running: the command that runs only main's failing tests,
 * for reproducing them and for proving the fix, instead of the whole suite. */
function rerunAdvice(command: string): string {
  return `Run only the failing tests, to reproduce them and again to prove the fix, with: ${command}`;
}

/** How every heal prompt opens: mainRedHealPrompt writes it, and queuedHealPrompts recognizes a
 * waiting heal prompt in ci's inbox by it and reads back the SHA that follows. */
const HEAL_PROMPT_OPENING = "Main was reported red at commit ";

/** Whether a role run the orchestrator is about to admit carries a heal prompt — one queued
 * by the red-main hand-off (mainRedHealPrompt, the watch's queueCulpritHeal, or a red
 * discovered by any other path) is waiting in that role's inbox. Healing
 * a red main is work: such a run must be admitted ahead of new work runs even though its role
 * (ci) otherwise schedules at tier 1, so a red main is never left unhealed behind a full bench
 * of long work runs (BUGS.md 2026-11-05). The launch pass reads this through the seam the
 * semaphore's admission tier comes from (orchestrator-launch.ts's runTier), so the one that
 * writes the heal prompt and the one that prioritizes it cannot drift. Only a role whose inbox
 * holds a queued prompt can answer true; an empty inbox reads as holding none, like peek.
 * Never throws: an inbox that cannot be listed reads as holding no heal prompt. */
export function runCarriesHealPrompt(root: string, role: string): boolean {
  try {
    return queuedRolePrompts(root, role).some((text) => text.startsWith(HEAL_PROMPT_OPENING));
  } catch {
    return false;
  }
}

/** The heal prompts waiting in ci's inbox, oldest first: each queue file's basename and the
 * short SHA it was reported red at. Every other prompt in the inbox (an operator's, a resume's
 * re-queued non-heal request) is left out. An inbox that cannot be listed is warned and reads
 * as holding none. */
function queuedHealPrompts(root: string): Array<{ file: string; sha: string }> {
  try {
    return queuedRolePromptRecords(root, "ci").flatMap((e) => {
      // The records carry the raw queue-file text; the prompt-id marker line is plumbing
      // ("Paseo ACP, part 3/10"), so the heal prompt's opening is read from the content shape.
      const text = stripPromptIdMarker(e.text);
      if (!text.startsWith(HEAL_PROMPT_OPENING)) return [];
      const sha = /^[0-9a-f]+(?=\.)/.exec(text.slice(HEAL_PROMPT_OPENING.length))?.[0];
      return sha ? [{ file: e.file, sha }] : [];
    });
  } catch (err) {
    warnEventBestEffort(root, TUMWATER_SOURCE, `could not list ci's inbox for waiting heal prompts: ${errorMessage(err)}`);
    return [];
  }
}

/** Remove waiting heal prompts from ci's inbox, each logged as a prompt_cancelled under ci
 * (cancelQueuedFile). Best-effort: a prompt that cannot be removed is warned and stays queued,
 * so the heal just queued or the green just settled never fails on it. */
function dropHealPrompts(root: string, files: readonly string[]): void {
  for (const file of files) {
    try {
      cancelQueuedFile(root, "ci", file);
    } catch (err) {
      warnEventBestEffort(root, TUMWATER_SOURCE, `could not drop the stale heal prompt ${file} from ci's inbox: ${errorMessage(err)}`);
    }
  }
}

/** Queue `prompt` for the ci healer in place of every heal prompt already waiting. A waiting one
 * names an older red, and the healer verifies main as it is now whichever prompt it reads, so
 * one waiting heal prompt is enough: without the replacement each red commit on a long red
 * added one, and a healer that clears one per run fell 69 behind (2026-10-30 to 11-01). The new
 * prompt is written first, so a write that fails throws with the older prompts still queued. */
function queueHealPrompt(root: string, prompt: string): void {
  const queued = path.basename(enqueueRolePrompt(root, "ci", prompt));
  dropHealPrompts(root, queuedHealPrompts(root).filter((p) => p.file !== queued).map((p) => p.file));
}

/** Drop each heal prompt waiting in ci's inbox whose red commit `greenSha` contains: main has
 * passed its check since that red, so the run the prompt would start could only find main
 * green. A prompt naming a commit `greenSha` does not contain (a red reported on a newer tip)
 * stays queued. `wt` is any checkout of the repository, for the ancestry check. Called beside
 * clearHealKeyOnGreen by the main watch's settled green and the ci hand-off's own green.
 * Never throws. */
export async function dropHealPromptsCoveredBy(root: string, wt: string, greenSha: string): Promise<void> {
  const covered: string[] = [];
  for (const { file, sha } of queuedHealPrompts(root)) {
    if (await isMergedInto(wt, sha, greenSha)) covered.push(file);
  }
  dropHealPrompts(root, covered);
}

/** The command line that re-runs `red`'s named failures on their own (rerunCommandLine), or
 * undefined when they cannot be re-run alone (canRerun) — the healer is then left to the full
 * check. */
function healRerunLine(
  root: string,
  config: TumwaterConfig,
  red: { failingTests?: string[]; failingTestFiles?: Record<string, string> },
): string | undefined {
  const tests = namedFailures(red);
  const command = canRerun(root, config, tests) ? rerunCommandOf(root, config) : undefined;
  return command === undefined ? undefined : rerunCommandLine(command, tests, red.failingTestFiles);
}

/** Queue the heal prompt for ci with the culprit's detail: the one way a named red-main culprit
 * is answered (Forward, never back, part 4/6): the watch's onCulprit hand-off routes through
 * this, and nothing is ever reverted. (The ci gate's own red-main hand-off is the separate
 * queueHealPrompt call in warnMainRedOnce; both replace a heal prompt already waiting.) Never
 * throws: a prompt that cannot be
 * queued (an unwritable inbox) is warned, like that hand-off guard in warnMainRedOnce — so
 * the watch's onCulprit (whose caller discards the result) cannot derail a watch run or end
 * the orchestrator. */
export function queueCulpritHeal(
  root: string,
  tip: string,
  detail: {
    culprit: string;
    failingTests: readonly string[];
    failingTestFiles?: Record<string, string>;
    outputTail?: readonly string[];
  },
): void {
  try {
    const rerun = healRerunLine(root, liveConfig(root), { failingTests: [...detail.failingTests], failingTestFiles: detail.failingTestFiles });
    queueHealPrompt(root, mainRedHealPrompt(tip, { ...detail, ...(rerun ? { rerun } : {}) }));
  } catch (err) {
    warnEventBestEffort(root, TUMWATER_SOURCE, `could not queue the heal prompt for ci: ${errorMessage(err)}`);
  }
}

/** checkMainBaseline's per-run hook: log the one run per SHA (cache misses only) under the role
 * that paid for it, with its duration — the gate's build_check sibling, so both halves of the
 * team's deterministic verification are priced in the feed. The one logger for every baseline
 * check this module runs — the ci handoff, the main watch, and mainTipVerdict's tip
 * check (which the review pre-check reaches through it) — so the event's shape cannot drift
 * between them. */
export function baselineCheckLogger(
  root: string,
  role: string,
): (run: BaselineCheckRun) => void {
  return baselineCheckEventLogger(role, (event) => logEventBestEffort(root, event));
}

/** Clear the heal-dedup key: a green main settled by the main watch drops it, so a failing set
 * that returns after a green poll is healed again (INV-AZ2). The ci hand-off (`mainRedHealNote`)
 * clears it inline on its own green observation too. */
export function clearHealKeyOnGreen(): void {
  lastHealKey = null;
}

/** Red-main handoff for the `ci` healer: a red main leaves ci's prompt starting from its own
 * queue knowing nothing about the red suite, so this runs the same per-SHA baseline check
 * (cache and provisional-red re-verification reused unchanged, so it costs at most the one run
 * the removed authoring gate would have paid for) and, when main is red, returns the note that
 * points the healer at the failure. Returns undefined on green, no declared check, or an
 * environmental skip — the healer's run then proceeds exactly as it did before this existed.
 * Never throws. */
export async function mainRedHealNote(root: string, role: string, wt: string): Promise<string | undefined> {
  // The declared check is detected through the live config (plans/portability.md §6/7); a
  // broken file degrades to defaults, which declare none — the run then proceeds as before.
  const config = liveConfig(root);
  const baseline = mergeCommandOf(config)
    ? { baseline: await watchedBaseline(wt) }
    : await checkMainBaseline(wt, config, baselineCheckLogger(root, role));
  const red = baseline.baseline;
  if (red?.status === "green") {
    clearHealKeyOnGreen();
    await dropHealPromptsCoveredBy(root, wt, red.sha);
  }
  if (red?.status !== "red") return undefined;
  warnMainRedOnce(root, red, role);
  return buildMainRedNote(red.sha, red.script, failureHeadline(red.outputTail), red.outputTail, healRerunLine(wt, config, red));
}

/** What the review gate learns about main's current tip when a change's check failed twice
 * (mainTipVerdict): `green` — main passes (observed by a run on this tree, never inherited), so
 * the change broke the check; `red` — main fails
 * too, so the failure is not the change's and the ci healer's hand-off (`mainRedHealNote`) and
 * the main watch own the repair; `unavailable` — no verdict could be had, with `why` for the
 * rejection's reasons. */
type MainTipVerdict =
  | { status: "green"; sha: string }
  | { status: "red"; sha: string; failingTests?: string[] }
  | { status: "unavailable"; why: string };

/** Serializes mainTipVerdict's use of its one worktree: the merge pipeline's verifies run their
 * gates concurrently, and a second gate re-pointing the checkout at a newer main while the first's
 * check ran in it would measure a tree that is neither. Each link is bounded — a few git commands
 * plus at most one check run, which runBuildCheck kills at its timeout — and takes no other lock,
 * so a waiter waits at most for the gates queued ahead of it. */
let gateMainQueue: Promise<unknown> = Promise.resolve();

/** Main's baseline verdict at its current tip, for attributing a gate check that failed twice
 * (src/review/review.ts): gateMainWorktreePath is re-pointed at `mainBranch`'s tip and asked
 * through checkMainBaseline — the same per-SHA, team-wide cache the healer's red-main hand-off
 * (`mainRedHealNote`) and the main watch read, filled by a full check on each tip the watch
 * checks, so a recently checked tip is a cache hit. A miss (or a provisional red from another
 * worktree, or a green that was only inherited across doc commits) runs the declared check once
 * here, bounded by its timeout. A red is warned team-wide once per SHA, exactly as the red-main
 * hand-off does. Never throws: an unreadable main, a checkout that fails, no declared check on
 * main, or a skipped run all read as `unavailable`.
 *
 * `forceFresh` bypasses that per-SHA cache and runs main's declared check now, even over a cached
 * green (checkMainBaseline's forceFresh): the review gate needs it to re-attribute a repeated gate
 * failure on a clock- or load-sensitive test whose cached green has gone stale (BUGS.md
 * 2026-10-06). The merge pipeline's attribution reads the cached verdict instead. */
export function mainTipVerdict(
  root: string,
  role: string,
  mainBranch: string,
  config: TumwaterConfig,
  forceFresh = false,
): Promise<MainTipVerdict> {
  return queueBehindMainGates(() => verdictAtMainTip(root, role, mainBranch, config, forceFresh));
}

/** Run `task` after every earlier gate-main task has settled, and make it the queue's new tail. A
 * task's rejection reaches only its own caller; the next task still runs. */
function queueBehindMainGates<T>(task: () => Promise<T>): Promise<T> {
  const run = gateMainQueue.then(task);
  gateMainQueue = run.catch(() => undefined);
  return run;
}

/** The resolved tip of `mainBranch`, or a rejection naming the reason it could not be had. A tip
 * is the shared precondition of every main-tip surface (mainTipVerdict's gate work, the main
 * watch's rules pass, its full-check pass, and the gate's own tip verdict), so the
 * missing-versus-unreadable rule lives here in one place instead of per caller: a branch whose
 * ref is gone is named as missing, with the repo's existing branches for the fix (the same
 * verdict the startup gate and doctor give for a wrong baseBranch), while a ref that exists but
 * cannot be read stays `unreadable` — the two failures need different fixes, and `branchHead`
 * returns null for both, so collapsing them into one reason sent the operator hunting for a
 * permission problem where a branch name was the whole story. `branchesPhrase` is a spawn the
 * missing arm takes only; the common readable path pays no extra git call. */
async function mainTipOf(root: string, mainBranch: string): Promise<string> {
  const tip = await branchHead(root, mainBranch);
  if (tip) return tip;
  const reason = (await branchExists(root, mainBranch))
    ? `${mainBranch} is unreadable`
    : `${mainBranch} does not exist (branches: ${await branchesPhrase(root)})`;
  throw new Error(reason);
}

/** Run `fn` in the `_gate-main` mirror re-pointed at `mainBranch`'s tip, queued behind the gates
 * mainTipVerdict serves (gateMainQueue) and holding the mirror as they do. The main watch's way in
 * (main-watch.ts): it hands `fn` the checkout and the tip it holds. Rejects when `mainBranch`
 * is missing or unreadable (mainTipOf names which) or the checkout fails — the caller is a
 * background task that must catch. */
export function withMainTipWorktree<T>(
  root: string,
  mainBranch: string,
  fn: (wt: string) => Promise<T>,
): Promise<T> {
  return queueBehindMainGates(() =>
    useWorktree(root, gateMainWorktreePath(root), async () => {
      const tip = await mainTipOf(root, mainBranch);
      return fn(await ensureDetachedWorktree(root, gateMainWorktreePath(root), tip));
    }),
  );
}

/** The `_main-full` mirror's own queue, separate from gateMainQueue (Hourly full check,
 * part 2c/4): the full check's pass is the long one (minutes), and nothing a gate or a diff-rules
 * pass does may wait behind it — so it serializes its own passes and never joins the gate's.
 * Shaped like gateMainQueue: each link is bounded (one full run, killed at its timeout) and
 * takes no other lock, so a second full pass waits at most for the first to finish. */
let fullMainQueue: Promise<unknown> = Promise.resolve();

/** Run `task` after every earlier `_main-full` task has settled, and make it the queue's new
 * tail. A task's rejection reaches only its own caller; the next task still runs. */
function queueBehindFullMain<T>(task: () => Promise<T>): Promise<T> {
  const run = fullMainQueue.then(task);
  fullMainQueue = run.catch(() => undefined);
  return run;
}

/** Run `fn` in the `_main-full` mirror re-pointed at `mainBranch`'s tip, on the mirror's own
 * queue: the main watch's full-check pass (main-watch-full.ts) runs its long full run here, so a
 * per-head diff-rules pass or a gate's main-tip verdict in `_gate-main` never waits behind it
 * (Hourly full check, part 2c/4). Shaped like withMainTipWorktree, minus the shared gate queue;
 * rejects when `mainBranch` is missing or unreadable (mainTipOf names which) or the checkout
 * fails — the caller is a background task that must catch.
 */
export function withFullMainTipWorktree<T>(
  root: string,
  mainBranch: string,
  fn: (wt: string) => Promise<T>,
): Promise<T> {
  return queueBehindFullMain(() =>
    useWorktree(root, fullMainWorktreePath(root), async () => {
      const tip = await mainTipOf(root, mainBranch);
      return fn(await ensureDetachedWorktree(root, fullMainWorktreePath(root), tip));
    }),
  );
}

async function verdictAtMainTip(
  root: string,
  role: string,
  mainBranch: string,
  config: TumwaterConfig,
  forceFresh: boolean,
): Promise<MainTipVerdict> {
  // Hold the `_gate-main` mirror from before ensureDetachedWorktree (its reset is part of the
  // use) through the baseline check (plans/disk-floor.md, part 2/4).
  return useWorktree(root, gateMainWorktreePath(root), () =>
    verdictAtMainTipIn(root, role, mainBranch, config, forceFresh),
  );
}

async function verdictAtMainTipIn(
  root: string,
  role: string,
  mainBranch: string,
  config: TumwaterConfig,
  forceFresh: boolean,
): Promise<MainTipVerdict> {
  try {
    // mainTipOf throws the missing-versus-unreadable reason when the tip cannot be had; the catch
    // below turns that into the unavailable verdict's why (this surface never rejects the verify
    // pipeline out), so the reason lives in mainTipOf, shared with the worktree seams above.
    const tip = await mainTipOf(root, mainBranch);
    const wt = await ensureDetachedWorktree(root, gateMainWorktreePath(root), tip);
    // observedOnly: this verdict convicts or clears a change, so a green carried over doc commits
    // does not count (main-baseline.ts's inheritedGreen). A doc edit can break a test that reads
    // the docs, and then the change would be rejected for main's failure.
    const check = await checkMainBaseline(wt, config, baselineCheckLogger(root, role), false, forceFresh, undefined, true);
    const baseline = check.baseline;
    if (baseline?.status === "green") return { status: "green", sha: baseline.sha };
    if (baseline?.status === "red") {
      warnMainRedOnce(root, baseline, role);
      return { status: "red", sha: baseline.sha, failingTests: baseline.failingTests ?? [] };
    }
    // The fresh check answered nothing (skipped, no declared check, slept through): the verdict
    // this tip already has still attributes the failure (INV-CZ1, recordedRedAtTip below).
    const recorded = recordedRedAtTip(tip);
    if (recorded !== undefined) return recorded;
    return {
      status: "unavailable",
      why: check.skipReason
        ? `its check was skipped (${check.skipReason})`
        : check.unverified
          ? "its check ran while the host slept mid-run"
          : "it declares no check",
    };
  } catch (err) {
    return { status: "unavailable", why: errorMessage(err) };
  }
}

/** The verdict cache's red for the exact tip, names and all (INV-CZ1's last arm): a red keyed to
 * this exact sha only — an ancestor's red may have healed. A cached GREEN answers nothing — the
 * same distrust of a stale green that makes the caller ask with forceFresh. */
function recordedRedEntry(tip: string): { status: "red"; sha: string; failingTests: string[] } | undefined {
  const entry = baselineCache.get(tip);
  if (entry?.status !== "red") return undefined;
  return { status: "red", sha: entry.sha, failingTests: [...namedFailures(entry)] };
}

/** recordedRedEntry, narrowed for the named-failure subtraction (BUGS.md 2026-11-22): a red whose
 * failing-test list is at FAILING_TESTS_MAX may have been cut short, so a named caller must get a
 * non-empty set to subtract anything; a red naming no test answers nothing here. */
function recordedRedAtTip(tip: string): MainTipVerdict | undefined {
  const recorded = recordedRedEntry(tip);
  return recorded !== undefined && recorded.failingTests.length > 0 ? recorded : undefined;
}

/** A gate check's named failures and the file each lives in (BuildCheckOutcome's failingTests and
 * failingTestFiles) — what the attribution re-runs on main's tip instead of main's whole check. */
interface FailedTests {
  tests: readonly string[];
  files?: Readonly<Record<string, string>>;
}

/** Main's verdict at its tip on a gate's twice-failed check, for an attribution that has to run
 * something: when the failures name their tests and those can be re-run alone (canRerun), only
 * they run, in the `_gate-main` mirror at main's tip — a red names the ones that fail there too,
 * a green says none does. Otherwise, or when the re-run reaches no verdict, main's full check runs
 * fresh (mainTipVerdict with forceFresh), as before. A re-run is no full check: it never touches
 * the verdict cache and warns nothing. Never throws. */
export async function mainTipFailures(
  root: string,
  role: string,
  wt: string,
  mainBranch: string,
  config: TumwaterConfig,
  failed?: FailedTests,
): Promise<MainTipVerdict> {
  const rerun = failed ? await rerunAtMainTip(root, role, wt, mainBranch, config, failed) : null;
  return rerun ?? mainTipVerdict(root, role, mainBranch, config, true);
}

/** mainTipFailures's re-run alone: `failed`'s tests run on their own in the `_gate-main` mirror at
 * main's tip, queued behind the gates and the main watch that share it. Null when they cannot be
 * re-run alone (canRerun) or the re-run reaches no verdict. Never throws. */
export async function rerunAtMainTip(
  root: string,
  role: string,
  wt: string,
  mainBranch: string,
  config: TumwaterConfig,
  failed: FailedTests,
): Promise<MainTipVerdict | null> {
  if (!canRerun(wt, config, failed.tests)) return null;
  const rerun = await withMainTipWorktree(root, mainBranch, async (mirror) => {
    const result = await rerunTests(root, role, mirror, config, failed.tests, failed.files);
    return result ? { result, sha: await headOf(mirror, "HEAD") } : null;
  }).catch(() => null);
  if (!rerun) return null;
  const { result, sha } = rerun;
  return result.failing.length === 0 ? { status: "green", sha } : { status: "red", sha, failingTests: result.failing };
}

/** Main's tip's verdict on the gate's own command — for a twice-failed gate check that names no
 * test (a compile or lint error, a crash): the gate command runs fresh at main's tip in the
 * `_gate-main` mirror, and its outcome is main's (Hourly full check, part 1a/4). Built on
 * runScopedBuildCheck at scope "gate" (the gate's declared check) and queued behind the shared
 * `_gate-main` work like rerunAtMainTip, so it never overlaps a watch or gate run in that mirror.
 * `passed` → green; `failed` → red with the named tests; a run that reaches no verdict — a
 * skipped run, no declared command, or a mirror whose checkout threw — falls back to the verdict
 * cache's red at that exact tip, which still attributes a nameless failure to main (BUGS.md
 * 2026-12-03: an environmental skip must not re-convict a red main), and only then unavailable.
 * Never throws. */
export async function mainTipGateVerdict(
  root: string,
  role: string,
  mainBranch: string,
  config: TumwaterConfig,
): Promise<MainTipVerdict> {
  try {
    return await withMainTipWorktree(root, mainBranch, async (mirror): Promise<MainTipVerdict> => {
      const result = await runScopedBuildCheck(root, role, "gate", mirror, config);
      const sha = await headOf(mirror, "HEAD");
      if (result?.outcome.status === "passed") return { status: "green", sha };
      if (result?.outcome.status === "failed")
        return { status: "red", sha, failingTests: result.outcome.failingTests ?? [] };
      // The fresh run answered nothing — weather, not a verdict about the tree: the red this very
      // tip already carries in the verdict cache still attributes the nameless failure to main.
      const recorded = recordedRedEntry(sha);
      if (recorded !== undefined) return recorded;
      if (!result) return { status: "unavailable", why: "it declares no check" };
      const why = result.outcome.skipReason
        ? `its check was skipped (${result.outcome.skipReason})`
        : "its check was skipped";
      return { status: "unavailable", why };
    });
  } catch (err) {
    // A mirror that never came up: the recorded red at main's tip still answers before convicting.
    try {
      const recorded = recordedRedEntry(await mainTipOf(root, mainBranch));
      if (recorded !== undefined) return recorded;
    } catch {
      // No tip, no recorded red: the original error names why.
    }
    return { status: "unavailable", why: errorMessage(err) };
  }
}

