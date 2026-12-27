/** The doctor's rows that audit the records the team's own machinery writes — the ledgers and
 * event markers each subsystem keeps — split out of doctor-project-checks.ts (whose on-disk
 * state, disk and build checks, and the gate's flake memory, stay there). This module holds the
 * rows reading the observer ledgers (ci parity — checkCiParity, remote CI — checkRemoteCi, qa
 * coverage — checkQaCoverage), the github issues mirror's readiness and stranded-entry scan
 * (checkGithubIssues), and the two warning-event marker rows (main diff rules — checkMainDiffRules,
 * dropped post-merge reviews — checkDroppedPostMergeReviews) with the private helpers each uses
 * (tipLockPhrase, remoteCiCommitLabel, remoteCiResultOutcome, StrandedMirror/strandedMirrorEntries,
 * the marker-row constants, warningEventsWithMarker, markerRowOutcome). Read-only like every
 * doctor check; doctor.ts stays the composition layer that calls each check in fixed order. */
import type { TumwaterConfig } from "../config/config-schema.js";
import { plannedPlanEntries, openBugEntries } from "../backlog/backlog.js";
import { envPath } from "../files/files.js";
import { ghReadiness, ghRunner, ghUnreadableSentence, type GhRunner } from "../github/gh.js";
import {
  countUpstreamClosed, githubUpstreamClosedSentence, readGithubIssues,
} from "../github/github-issues-state.js";
import { mirroredNumbersOf } from "../github/issue-mirrors.js";
import { warningMessage, type HarnessEvent } from "../events/events.js";
import { readEventsSince } from "../events/event-window.js";
import { readCiParity, currentCiParityState, parityIsCurrent, ciParityStalled, CI_PARITY_STALE_MS } from "../observer/ci-parity.js";
import { githubTarget, readRemoteCi, type RemoteCiEntry, remoteCiStalled, remoteCiTarget } from "../observer/remote-ci.js";
import { newestExercise, readQaCoverage, qaCoverageStalled, QA_COVERAGE_STALE_MS } from "../observer/qa-coverage.js";
import { DAY_MS, humanAgo } from "../text/datetime.js";
import { shortSha } from "../text/format.js";
import { plural, shortSpanPhrase } from "../text/phrases.js";
import { andMore, quoteHeading } from "./doctor-backlog.js";
import { okOutcome, warnOutcome, type CheckOutcome } from "./doctor-outcome.js";

/** `shortSha(tip) @ lock shortSha(lockHash)` — the covered-tip naming the `ci parity` row
 * repeats in every verdict wording (failed, current, stale, stale-and-stalled), each spelling the
 * same `@ lock` fragment by hand. One home so the fragment cannot drift across the row's four
 * renderings. */
function tipLockPhrase(tip: string, lockHash: string): string {
  return `${shortSha(tip)} @ lock ${shortSha(lockHash)}`;
}

/** The doctor's `ci parity` row: does the full suite cover main's current tip? Reads the
 * CI-parity ledger (src/observer/ci-parity.ts) — the operator surface answering whether main
 * is verified by CI — and reports whether the last run covered the current main tip @ lock.
 * Missing ledger reads "no CI parity recorded yet" (ok); a failed record is a `warn` naming the
 * tip/lock (the ci role's contract is to fix or file what it finds, so a lingering failed record
 * is actionable until the next green run); the `current`/`stale` split is `parityIsCurrent`'s
 * one home, so the row and the ci prompt block cannot drift. Stale is normally `ok` — main moves
 * on every merge and the ci role runs on its own clock, so a post-merge gap is normal and must
 * not turn the Health card or the exit code red. A stale verdict that stays stale past
 * `CI_PARITY_STALE_MS` (ciParityStalled) is a stall — the full suite has silently stopped
 * covering new tips — and warns. Read-only against
 * .tumwater/. */
export function checkCiParity(
  root: string,
  config?: { baseBranch?: string } | null,
  now: number = Date.now(),
): CheckOutcome {
  const entry = readCiParity(root);
  if (!entry)
    return okOutcome("no CI parity recorded yet — the ci role has not completed a workflow run");
  const { tip, lockHash } = currentCiParityState(root, config ?? undefined);
  const age = shortSpanPhrase(Math.max(0, now - entry.lastRunAt));
  if (entry.result === "failed") {
    return warnOutcome(
      `the last CI run failed covering ${tipLockPhrase(entry.tip, entry.lockHash)} ${age} ago — the ci role must fix or file what it found before the next green run`,
    );
  }
  if (parityIsCurrent(entry, tip, lockHash)) {
    return okOutcome(
      `current — CI covered main at ${tipLockPhrase(tip, lockHash)}, passed ${age} ago`,
    );
  }
  // A stale verdict is normal right after a merge (main moves and the ci role runs on its own
  // clock), but one that stays stale past CI_PARITY_STALE_MS is a stall: the full suite has
  // silently stopped covering new tips. This warn is the one place ciParityStalled is applied —
  // the row is the standing signal. Inside the window the existing friendly stale wording
  // stands.
  if (ciParityStalled({ state: "stale", lastRunAt: entry.lastRunAt }, now)) {
    return warnOutcome(
      `stale and stalled — the last run covered ${tipLockPhrase(entry.tip, entry.lockHash)} ${age} ago (${entry.result}); main is now ${tipLockPhrase(tip, lockHash)} — no full-suite run has covered a tip in over ${CI_PARITY_STALE_MS / DAY_MS} days, so the ci role is disabled, paused, or unable to record`,
    );
  }
  return okOutcome(
    `stale — the last run covered ${tipLockPhrase(entry.tip, entry.lockHash)} (${entry.result}, ${age} ago); main is now ${tipLockPhrase(tip, lockHash)}, so the ci role has not yet covered this tip`,
  );
}

/** The commit a remote-CI record names — `entry.sha` shortened when present, `"?"` when
 * absent (only an `unavailable` record omits it, where `reason` explains why GitHub could
 * not be read). The one place the label ternary lives, so every verdict wording that names
 * the commit reads it from the name. */
function remoteCiCommitLabel(entry: RemoteCiEntry): string {
  return entry.sha ? shortSha(entry.sha) : "?";
}

/** What a recorded remote-CI verdict reports, resolved after `remoteCiStalled` has already
 * had its say in `checkRemoteCi`: `failed` is a warn naming the commit (via
 * remoteCiCommitLabel), the repo and the age; `pending` and the default (`passed`) are the
 * ok lines naming the commit and repo; `unavailable` is the ok line naming `entry.reason`
 * — decision 3 in plans/remote-ci.md: the operator never opted in, so a missing `gh` is
 * information, not a fault. Level and wording are lifted verbatim from the four-arm switch
 * this replaces. */
function remoteCiResultOutcome(entry: RemoteCiEntry, now: number): CheckOutcome {
  const age = humanAgo(entry.checkedAt, now);
  switch (entry.result) {
    case "failed":
      return warnOutcome(
        `GitHub CI failed at ${remoteCiCommitLabel(entry)} on ${entry.repo} (checked ${age}) — the ci role fixes or files it; it stays failed until a newer push passes`,
      );
    case "pending":
      return okOutcome(
        `GitHub CI was still running on ${remoteCiCommitLabel(entry)} (checked ${age})`,
      );
    case "unavailable":
      return okOutcome(
        `the ci role could not read GitHub Actions: ${entry.reason ?? "no reason recorded"} — run gh auth login, or set roles.ci.remote to false`,
      );
    default:
      return okOutcome(
        `GitHub CI passed at ${remoteCiCommitLabel(entry)} on ${entry.repo} (checked ${age})`,
      );
  }
}

/** The doctor's `remote CI` row: is GitHub Actions green on what the operator pushed? Reads
 * the remote-CI ledger (src/observer/remote-ci.ts) — the operator surface beside `ci parity`
 * answering "is GitHub CI green on what I pushed?". Omitted (null) when the ci role is
 * disabled or `remoteCiTarget` is null (no GitHub remote, no workflow file, or opted out with
 * `roles.ci.remote: false`), the way checkFeedbackFiling omits its row. No record reads ok;
 * a record older than the stall window (remoteCiStalled — checked before the result, so it
 * applies to every record) is a warn; `failed` is a warn naming the commit; `pending` and
 * `passed` are ok; `unavailable` is ok — decision 3 in plans/remote-ci.md: the operator never
 * opted in, so a missing `gh` is information, not a fault. Read-only against .tumwater/ and
 * the git config. */
export async function checkRemoteCi(
  root: string,
  config: TumwaterConfig | undefined,
  now: number = Date.now(),
): Promise<CheckOutcome | null> {
  if (!config) return null;
  if (!config.roles?.ci?.enabled) return null;
  const target = await remoteCiTarget(root, config);
  if (target === null) return null;
  const entry = readRemoteCi(root);
  if (entry === null)
    return okOutcome(
      `no remote CI result recorded yet — the ci role reads GitHub Actions on ${target.repo} on its next run`,
    );
  if (remoteCiStalled(entry, now))
    return warnOutcome(
      `no remote CI check recorded in over ${CI_PARITY_STALE_MS / DAY_MS} days — the ci role is disabled, paused, or not reporting its REMOTE line`,
    );
  return remoteCiResultOutcome(entry, now);
}

/** The doctor's `github issues` row (plans/github-issues.md, part 1/5): can the operator's `gh`
 * read the project's GitHub repo? Omitted (null)
 * when the project pushes to no GitHub repo (githubTarget is null) or `githubIssues.enabled` is
 * false — the way the remote CI row omits itself — and no gh call is made then. A missing or
 * logged-out gh is a warn naming the fix, or turning the mirror off; otherwise ok naming the
 * repo, unless an open plan or bug still mirrors a lost issue (below). The `gh` half keeps
 * precedence: both unreadable-`gh` warns come before any read of the ledger. The scan's age never
 * warns: it only says the team was not running, and a running team with a hung poll loop is the
 * poll-stall alert's job. The detail appends the upstream-close clause (INV-DG2) when the ledger's
 * `upstreamClosed` list is non-empty, counted by the mirror's one count source
 * `countUpstreamClosed` over the ledger this row reads — no `gh` call beyond the readiness probe.
 * At a zero count, or with no ledger, the clause drops out, so the detail is the readiness phrase
 * alone. A non-empty list also warns when a PLANS.md `## Planned` or BUGS.md `## Open` heading
 * still mirrors one of its lost numbers: the detail keeps the readiness phrase and clause, then
 * names the first stranded entry with its file, the rest through `andMore`, and the
 * retire-or-reopen remedy. Read-only against .tumwater/ and the local gh install and its login
 * (ghReadiness): no GitHub API call. */
export async function checkGithubIssues(
  root: string,
  config: TumwaterConfig | undefined,
  pathEnv: string = envPath(),
  run: GhRunner = ghRunner(pathEnv),
): Promise<CheckOutcome | null> {
  if (!config || config.githubIssues?.enabled === false) return null;
  const target = await githubTarget(root, config);
  if (target === null) return null;
  const readiness = await ghReadiness(run);
  if (readiness !== "ok") return warnOutcome(ghUnreadableSentence(readiness, target.repo));
  const ledger = readGithubIssues(root);
  const lost = ledger === null ? 0 : countUpstreamClosed(ledger);
  const base = `gh ready — tumwater mirrors ${target.repo}'s open issues` +
    (lost > 0 ? ` · ${githubUpstreamClosedSentence(target.repo, lost)}` : "");
  if (ledger === null || !Array.isArray(ledger.upstreamClosed) || ledger.upstreamClosed.length === 0) {
    return okOutcome(base);
  }
  const stranded = strandedMirrorEntries(root, new Set(ledger.upstreamClosed.map((row) => row.number)));
  if (stranded.length === 0) return okOutcome(base);
  const first = stranded[0]!;
  const rest = stranded.slice(1);
  const render = (item: StrandedMirror) => `${quoteHeading(item.title)} (${item.file})`;
  const head = stranded.length === 1
    ? `1 open backlog entry still mirrors a lost issue: ${render(first)} — retire the entry or reopen the issue on GitHub`
    : `${stranded.length} open backlog entries still mirror lost issues: ${render(first)}${andMore(rest, render)} — retire the entries or reopen the issues on GitHub`;
  return warnOutcome(`${base} · ${head}`);
}

/** One backlog entry still mirroring a lost issue: its file (PLANS.md / BUGS.md) and heading. */
interface StrandedMirror {
  file: string;
  title: string;
}

/** The open plans and bugs whose heading mirrors a lost issue number, in file order (plans,
 * then bugs) — one walk so the check body stays one readable body. Entries are read through the
 * same readers the backlog index uses, so a heading inside a fenced block is never a mirror. */
function strandedMirrorEntries(root: string, lostNumbers: Set<number>): StrandedMirror[] {
  const stranded: StrandedMirror[] = [];
  for (const [file, entries] of [["PLANS.md", plannedPlanEntries(root)], ["BUGS.md", openBugEntries(root)]] as const) {
    for (const entry of entries) {
      if (mirroredNumbersOf(entry.title).some((n) => lostNumbers.has(n))) stranded.push({ file, title: entry.title });
    }
  }
  return stranded;
}


/** The doctor's `qa coverage` row: has the `qa` observer — the team's only flow-level
 * observer — stopped exercising any of the product's own flows? Reads the flow-coverage ledger
 * (src/observer/qa-coverage.ts), the operator surface answering "is qa still recording what it
 * exercises?". A missing ledger reads "no qa flow coverage recorded yet" (ok — no record yet
 * is not a stall); a fresh ledger reads ok naming the newest exercised flow and its age. A
 * ledger whose newest exercise is older than `QA_COVERAGE_STALE_MS` (qaCoverageStalled) is a
 * `warn` naming that flow and its age — the role is disabled, paused, or unable to record —
 * via the one `qaCoverageStalled` predicate, this row the standing signal. Read-only against
 * .tumwater/. */
export function checkQaCoverage(root: string, now: number = Date.now()): CheckOutcome {
  const coverage = readQaCoverage(root);
  const newest = newestExercise(coverage);
  if (newest === null)
    return okOutcome("no qa flow coverage recorded yet — the qa role has not completed a flow");
  const age = shortSpanPhrase(Math.max(0, now - newest.lastRunAt));
  if (qaCoverageStalled(coverage, now)) {
    return warnOutcome(
      `the newest exercised flow ${newest.flow} ran ${age} ago — no qa flow has been exercised in over ${QA_COVERAGE_STALE_MS / DAY_MS} days, so the qa role is disabled, paused, or unable to record`,
    );
  }
  return okOutcome(`newest flow coverage: ${newest.flow} exercised ${age} ago`);
}

/** How far back the `main diff rules` row looks — one day, the same 24 h trailing-day convention
 * every event-reading doctor row uses, so a diff-rule failure the main watch logged stays a
 * standing warn until a day passes. Owned here (the check that reads it). */
const MAIN_RULE_FAILURE_WINDOW_MS = DAY_MS;
/** The exact substring src/baseline/main-watch-rules.ts's `rulesPass` logs in its warning, so
 * this check matches a real rule failure and cannot drift from the wording the watch writes. */
const MAIN_RULE_FAILURE_MARKER = "fails the diff rules";

/** The `warning` events whose message contains `marker` — the read both marker-driven
 * project rows (markerRowOutcome, serving checkMainDiffRules and
 * checkDroppedPostMergeReviews) ask for, so their
 * filter predicate cannot drift: a warning whose message is absent (an older event) is
 * never a hit, and the marker match is a plain substring like the watch's wording.
 * `warningMessage` gates on the literal type and a string message, mirroring the warn
 * shape warnEvent writes. Since every hit is a `warning`, `String` on its message
 * downstream reads safely for the events this returns. */
function warningEventsWithMarker(events: readonly HarnessEvent[], marker: string): HarnessEvent[] {
  return events.filter((e) => warningMessage(e)?.includes(marker) ?? false);
}

/** The skeleton both marker-driven trailing-day doctor rows share (checkMainDiffRules and
 * checkDroppedPostMergeReviews): read the window's events, collect the warning events whose
 * message contains `marker`, answer `emptyMsg` when none fired, else hand the hit count and
 * the most recent hit's message (the last in the window order, how each writer appends) to
 * `row` and warn with its text. Each row's own wording stays at its call site; only the
 * read-and-count shape is shared. ok/warn only — neither row ever fails a scripted pre-flight. */
function markerRowOutcome(
  root: string,
  windowMs: number,
  marker: string,
  emptyMsg: string,
  row: (count: number, latestMessage: string) => string,
): CheckOutcome {
  const { events } = readEventsSince(root, windowMs);
  const hits = warningEventsWithMarker(events, marker);
  if (hits.length === 0) return okOutcome(emptyMsg);
  return warnOutcome(row(hits.length, String(hits[hits.length - 1]!.message)));
}

/** The doctor's `main diff rules` row: a `warning` the main watch logged when the review gate's
 * diff rules rejected main's tip in the trailing day. The gate judges one change; the watch
 * judges each first-parent commit's own diff, so a conflict marker, a protected edit, a leaked
 * secret, a phantom fix claim or a broken backlog structure that reached main through a gate
 * blind spot sits on main with only this event log to say so. Reads only the `warning` event
 * the watch already writes, so the row cannot drift from the watch's wording; the most recent
 * hit names the tip and the rule. ok/warn only — it never fails a scripted pre-flight. */
export function checkMainDiffRules(root: string): CheckOutcome {
  return markerRowOutcome(
    root,
    MAIN_RULE_FAILURE_WINDOW_MS,
    MAIN_RULE_FAILURE_MARKER,
    "no diff-rule failure on main in the last day",
    (count, latest) =>
      `${plural(count, "diff-rule failure on main", "diff-rule failures on main")} in the last day — `
      + `most recently ${latest} — the gate approved a diff the watch's rules reject; `
      + "repair the tip or revert it with `tumwater revert <sha>`",
  );
}

/** The exact prefix the post-merge review code logs when it drops a review at
 * POST_REVIEW_FAILURE_LIMIT. Three drops write it, across two modules: the settle module
 * (src/review/post-merge-review-settle.ts) after failed review runs, and the merge drain's
 * reviewer-fix landing (src/merge/merge-review-fix.ts countFixFailure, called from
 * settleReviewFixOutcome) after withheld fix runs and after failed fix merges — both drops ride
 * the one countFixFailure warn, told apart by the `why` tail it is handed. Each drop logs its
 * own tail — "it stays on main unreviewed" after
 * failed runs or withheld fix runs (the commit never got a review) and "the fix stays unreviewed"
 * after failed fix merges (the fix ref is deleted, main unmoved) — so this check matches the
 * shared "dropping the post-merge review of" prefix all three share, not any tail. The drop is
 * also filed in BUGS.md as best-effort ordinary backlog work (fileDroppedReview,
 * src/review/post-merge-review-settle.ts), but a skipped filing (off-base checkout or a dirty
 * BUGS.md) leaves only this event log standing, so this check matches the droppers' own wording. */
const DROPPED_REVIEW_MARKER = "dropping the post-merge review of";
/** How far back the `dropped post-merge reviews` row looks — one day, the same 24 h trailing-day
 * convention every event-reading doctor row uses. Owned here (the check that reads it). */
const DROPPED_REVIEW_WINDOW_MS = DAY_MS;
/** The doctor's `dropped post-merge reviews` row: a `warning` the post-merge-review settle
 * module (src/review/post-merge-review-settle.ts) or the merge drain's reviewer-fix landing
 * (src/merge/merge-review-fix.ts) wrote when it dropped a review at
 * POST_REVIEW_FAILURE_LIMIT — after failed review runs or withheld fix runs its commit stays on
 * main unreviewed, and after failed fix merges the fix ref is deleted (main unmoved) so the
 * commit stays unreviewed; either way the review is gone and no longer in the queue the
 * `post-merge reviews` row reads. The droppers file the dropped review in BUGS.md as
 * best-effort ordinary backlog work, so when that filing is skipped this row is the standing
 * signal naming the dropped review. Reads only the `warning` event the droppers already write,
 * so it cannot drift from their wording; the most recent hit names the commit. ok/warn only —
 * an unreviewed commit is operator signal, not a broken environment. */
export function checkDroppedPostMergeReviews(root: string): CheckOutcome {
  return markerRowOutcome(
    root,
    DROPPED_REVIEW_WINDOW_MS,
    DROPPED_REVIEW_MARKER,
    "no post-merge review was dropped in the last day",
    (count, latest) =>
      `${plural(count, "post-merge review was dropped", "post-merge reviews were dropped")} in the last day — `
      + `the dropped review is gone and its commit stays unreviewed; most recently ${latest}`,
  );
}
