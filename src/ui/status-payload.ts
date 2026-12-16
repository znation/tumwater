import { answeredQuestionSummaries, questionAsker, questionFilingDate } from "../backlog/backlog-question-answer.js";
import { ageText, completionDate, donePlanEntries, DONE_DATE_RE, FIXED_DATE_RE, filingDate, fixedBugEntries, openBugs, openQuestions, plannedPlans, type BacklogEntry } from "../backlog/backlog.js";
import { backlogHolds, backlogInProgress, backlogMarks, refusedEntries } from "../backlog/backlog-eligibility.js";
import { finishedTitle } from "../backlog/backlog-md.js";
import { groupBlockedSeries, partsLabel } from "../backlog/backlog-index-data.js";
import { readEvents } from "../events/event-read.js";
import { eventFeedItem, formatEvent } from "../events/event-format.js";
import { projectName } from "../project-name.js";
import { dailyCost } from "../budget/budget.js";
import { contextShareLabel } from "../text/format.js";
import { queueEntryMergeLabel } from "../merge/merge-slot.js";
import { piModelsPath } from "../pi/pi-models.js";
import { scopeSnapshotToRoles, snapshot } from "../status/status-data.js";
import type { StatusSnapshot } from "../status/status-types.js";
import { buildLabel } from "../build/build-info.js";
import { bootstrapBadge, buildBadge, budgetBadge, diskBadge, mergeBadge, mainCheckBadge, mainCountsFragment, ciParityBadge, ciParityTone, remoteCiBadge, remoteCiTone, qaBadge, qaBadgeTone, permitsBadge, checksBadge, quietBadge, restartHoldText, runWindowBadge, workspacesBadge } from "./badges.js";
import { isActivePhase, promptCell, roleRowCells } from "./status-model.js";
import { onErrorStreak } from "../run/run-apply.js";
import { yieldMultiplierFor } from "../scheduling/backoff.js";
import { teamAlerts } from "./team-alerts.js";
import { teamLiveness } from "../team/team-liveness.js";
import { configForStatus } from "../status/status-polls.js";
import { readPostReviews } from "../review/post-merge-review.js";
import { reviewingRuns } from "../runner/runner-state-load.js";
import { getOrphanAlert, orphanAlertVisible } from "./alert-feeds.js";

// The alert feeds' result types live with their functions in alert-feeds.ts, but team-alerts.ts
// and the tests keep importing them through this module — one import edge into alert-feeds.ts.
export type { OrphanAlert } from "./alert-feeds.js";

/** How many recent events the payload carries — enough for the dashboard's activity feed to
 * still show a screenful of notable events (merges, failures, questions) after it filters
 * out the routine ones (run starts, wakes, passing checks). */
const RECENT_EVENTS = 80;
/** How many answered questions the dashboard lists under the open ones (a default, not a knob). */
const DASHBOARD_ANSWERED_QUESTIONS = 5;

/** How many done plans / fixed bugs the dashboard lists under the open ones (a default). */
const DASHBOARD_RECENT_FINISHED = 5;

/** The newest finished entries (sections are newest first), titles cleaned of their stamp. */
function recentFinished(entries: BacklogEntry[], dateRe: RegExp): { title: string; completedOn: string | null }[] {
  return entries.slice(0, DASHBOARD_RECENT_FINISHED).map((e) => ({ title: finishedTitle(e.title, dateRe), completedOn: completionDate(e.title, dateRe) }));
}

// The per-role row's field-group reads, shared by the role-field helpers below: `snap.roles`'
// element type (the RunnerState & view-layer intersection snapshot computes) and `roleRowCells`'
// live read, so each helper re-reads the same single-home sources roleRows does.
type RoleState = StatusSnapshot["roles"][number];
type RoleLive = ReturnType<typeof roleRowCells>["live"];

/** The row's identity and failure streak: the role name, its own failure-streak tell, and the
 * user-defined-role marker. */
function roleIdentityFields(s: RoleState) {
  return {
    role: s.role,
    // The role's own failure-streak tell (onErrorStreak, run-apply.ts): the red
    // "failing run after run" alert keys on this rather than the rendered phase, so it
    // stays up while the role's next run is in progress (phase reads "working") and clears only
    // when the streak resets (BUGS.md 2026-10-14).
    errorStreak: onErrorStreak(s),
    // User-defined-role marker (computed in snapshot — see StatusSnapshot.roles[].custom):
    // the GUI renders it as an asterisk beside the role name.
    custom: s.custom,
  };
}

/** The row's resolved model and slot: the selector (a single string or a tier map), pi's own
 * saved-default marker, and the slot and its pinned flag — each present only when the snapshot
 * carries it. */
function roleModelFields(s: RoleState) {
  return {
    // The role's resolved selector, present whenever a model resolves (a single string
    // `model` or a tier map); the seam tier tag (part 7a, model-tiers.md
    // "Observability") rides only under a tier map. The GUI renders a tier tag beside
    // the role name and the selector in the sub line.
    ...(s.modelTier ? { modelTier: s.modelTier } : {}),
    ...(s.model ? { model: s.model } : {}),
    // pi's own saved default (see StatusSnapshot.roles[].modelFromPi): ships beside `model` so
    // the dashboard can mark a row whose model tumwater.json did not name. Same conditional
    // spread as `model`, present on exactly the rows that carry the flag.
    ...(s.modelFromPi ? { modelFromPi: true } : {}),
    ...(s.slot ? { slot: s.slot, slotPinned: s.slotPinned === true } : {}),
  };
}

/** The row's parallel-work instance claim and image surface: the claimed backlog entry
 * and its base role, its claim stamp, plus whether its model reads images and where a blind
 * prompt reroutes — all absent on a bare row so the common payload shape is unchanged. */
function roleInstanceFields(s: RoleState) {
  return {
    // Parallel work instances (plans/parallel-work-instances.md "Observability", part
    // 6/7): the backlog entry this instance claimed, shown by the dashboards while it is
    // idle or merge, and the base role it belongs to (`feature-2` → `feature`). `claim`
    // is the claimed heading text, not the persisted record; both are absent on a bare,
    // unclaimed row so the common payload shape is unchanged.
    ...(s.claim ? { claim: s.claim.title } : {}),
    ...(s.claim && Number.isFinite(s.claim.at) && s.claim.at > 0 ? { claimAt: s.claim.at } : {}),
    ...(s.instanceOf ? { instanceOf: s.instanceOf } : {}),
    // The role's image-input surface (plans/image-input.md "Surfaces", part 5/5), always
    // present: whether its own model reads images and where a blind prompt reroutes — the
    // the GUI's role drawer Images row and composer notice read them (the JSON field is
    // `imageReroute`, the display label, not the persisted handoff state).
    ...(s.imageInput !== undefined ? { imageInput: s.imageInput } : {}),
    ...(s.imageRerouteLabel !== undefined ? { imageReroute: s.imageRerouteLabel } : {}),
  };
}

/** The row's rendered phase and live activity: the phase, its in-flight flag, the stuck-alert
 * silence span, and the in-flight run's current work. */
function roleActivityFields(phase: string, live: RoleLive) {
  return {
    phase,
    // In-flight flag derived from the same rendered phase (isActivePhase's
    // permit-holder prefixes: working/reviewing/merge). The running director is excluded
    // (it holds no maxConcurrent permit), so this is the cap count, not the abort set — the
    // GUI's row actions derive their own live flag from the phase instead (BUGS.md
    // 2026-10-06).
    inFlight: isActivePhase(phase),
    // The stuck alert's silence span (ms since the last pi log write, capped to the run by
    // progressOfRun) — the dashboards render it as "for <duration>" on a tool-call stall.
    // Present only while the role holds a live tail, so the common payload shape is unchanged.
    ...(live?.quietMs !== undefined ? { stuckMs: live.quietMs } : {}),
    // What a working role is doing right now (first assistant text of the in-flight run).
    // Null when idle — never show a stale item from a finished run.
    currentWork: live?.currentWork ?? null,
  };
}

/** The row's runs, commits, generated/peak context, and spend tallies: the run and commit
 * counts, the generated and peak context, the preformatted peak share, and the total and today
 * spend. */
function roleTallyFields(s: RoleState, generated: number, peakCtx: number, prompt: number, cacheRead: number, preEdit: number) {
  return {
    runs: s.runs,
    commits: s.commits,
    generated,
    peakCtx,
    prompt,
    // A cache reading only means something beside a prompt total: a role with no completed
    // prompt carries 0 here too, matching the table's `-` cell and the plan's contract.
    cacheRead: prompt > 0 ? cacheRead : 0,
    preEdit,
    // The preformatted peak-ctx share of the role's declared window (part 3c): shipped
    // beside `peakCtx` so `status --json` and the GUI carry the label the status table prints
    // without re-resolving the window. Present only where a window is declared, so a window-less
    // role's payload shape is unchanged.
    ...(s.contextWindow !== undefined ? { peakCtxLabel: contextShareLabel(peakCtx, s.contextWindow) } : {}),
    // The prompt cell's exact text (compactTokens + ` (<share>% cached · <share>% pre-edit)`
    // when a share is positive), shipped beside `prompt`/`cacheRead`/`preEdit` so consumers
    // need not re-format it. Present only when the prompt total is positive — the table's
    // `-` cell has no label.
    ...(prompt > 0 ? { promptLabel: promptCell(prompt, cacheRead, preEdit) } : {}),
    costUsd: s.totalCostUsd,
    // The role's spend for the local day (the daily budget window): 0 while its stamp
    // is stale or missing — same helper and semantics as the status table's `today` column.
    todayUsd: dailyCost(s),
  };
}

/** The row's last-run history: the last result, summary, and error, and when the last run
 * ended and the last merge landed. */
function roleHistoryFields(s: RoleState) {
  return {
    lastResult: s.lastResult ?? null,
    lastSummary: s.lastSummary ?? null,
    // The last failure's text (a run error, a failed merge's reason); the dashboard shows it
    // beside a problem result that carries no summary of its own.
    lastError: s.lastError ?? null,
    lastRunEndedAt: s.lastRunEndedAt ?? null,
    // When the role last actually merged a change on main (epoch ms; null until it ever
    // does) — the direct answer to "how long has the dry spell been", the productivity
    // complement to lastError/lastRunEndedAt.
    lastMergedAt: s.lastMergedAt ?? null,
  };
}

/** The row's next-run schedule: the raw next-run time and backoff, the yield multiplier, and
 * the no-change and cut-off streaks. */
function roleScheduleFields(s: RoleState) {
  return {
    // The scheduling facts behind the `next run` column: raw epoch ms and seconds, formatted
    // client-side like lastRunEndedAt/costUsd — the GUI's fmtNextRun twin applies the same
    // rules nextRunCell does (see status-render.ts).
    nextRunAt: s.nextRunAt,
    backoffSeconds: s.backoffSeconds,
    // The yield multiplier behind the next-run cell's `×N` suffix (yield-scaled
    // clocks, PLANS.md): the payload carries the computed number, not the ring, so the
    // GUI's JS twin applies the same display rule without re-deriving the role sets.
    yieldMultiplier: yieldMultiplierFor(s),
    // The consecutive no-change streak (run-apply.ts applyRunOutcome's noChangeStreak, an
    // observational counter): how many completed runs in a row returned nothing to do. The
    // status table reads it off the rendered label; the GUI's phaseDetailBase re-derives the
    // ` · no change ×N` suffix from this number (its row and drawer share noChangeStreak) so
    // its JS twin applies the same display rule without re-parsing the phase text.
    noChangeStreak: s.noChangeStreak ?? 0,
    // The consecutive cut-off streak (run-apply.ts applyRunOutcome's cutOffStreak, an
    // observational counter parallel to noChangeStreak): how many completed runs in a row
    // hit the context ceiling. The GUI's phaseDetailBase re-derives the ` · cut off ×N`
    // suffix from this number (preferred over noChangeStreak, since a cut-off run is also a
    // no_change and its prose names the costly cause) without re-parsing the phase text.
    cutOffStreak: s.cutOffStreak ?? 0,
    // The consecutive pre-queue self-check reverted streak (run-apply.ts applyRunOutcome's
    // revertedStreak, an observational counter parallel to noChangeStreak/cutOffStreak): how
    // many completed runs in a row were discarded by the self-check fix-up. The dashboard's
    // phaseDetailBase re-derives the ` · self-check reverted ×N` suffix from this number.
    revertedStreak: s.revertedStreak ?? 0,
    // The consecutive high-friction streak (run-apply.ts applyRunOutcome's frictionStreak, an
    // observational counter parallel to the others): how many completed runs in a row burned
    // past both thrash thresholds (authoring turns and wall clock). The dashboard's
    // phaseDetailBase re-derives the ` · high friction ×N` suffix from this number.
    frictionStreak: s.frictionStreak ?? 0,
  };
}

/** The per-role rows (status-payload.ts's field-group split): roleRows assembles each role's
 * fields from `snap.roles` — the same single-home roleRowCells/onErrorStreak/metrics reads the
 * status table (status-render.ts's renderStatus) repeats, so the two surfaces cannot drift
 * apart. */
function roleRows(snap: StatusSnapshot, root: string) {
  return snap.roles.map((s) => {
    // roleRowCells single-homes the per-role tail read + metrics + phase derivation the
    // status table (status-render.ts's renderStatus) repeats, so the two surfaces cannot
    // drift apart.
    const { live, generated, peakCtx, prompt, cacheRead, preEdit, phase } = roleRowCells(snap, root, s);
    return {
      ...roleIdentityFields(s),
      ...roleModelFields(s),
      ...roleInstanceFields(s),
      ...roleActivityFields(phase, live),
      ...roleTallyFields(s, generated, peakCtx, prompt, cacheRead, preEdit),
      ...roleHistoryFields(s),
      ...roleScheduleFields(s),
    };
  });
}

/** Which blocked plans fold into a series row (status-payload.ts's field-group split): the
 * grouping `plan --list` and the prompt's backlog index use, as a slot per plan (null for a
 * plan that stays an ordinary row). */
function planSeriesSlots(
  plans: ReturnType<typeof plannedPlans>,
  holds: ReturnType<typeof backlogHolds>,
  working: ReturnType<typeof backlogInProgress>,
): ({ name: string; label: string } | null)[] {
  const planSeries: ({ name: string; label: string } | null)[] = plans.map(() => null);
  for (const g of groupBlockedSeries(holds.plans.map((hold, i) => ({ i, title: plans[i]!, hold, claimer: working.plans[i] ?? undefined })))) {
    if (g.kind !== "series") continue;
    const slot = { name: g.series, label: `${g.series}, ${g.rows.length} blocked parts (${partsLabel(g.rows)})` };
    for (const r of g.rows) planSeries[r.i] = slot;
  }
  return planSeries;
}

/** The header row (status-payload.ts's field-group split): the project identity, the running
 * harness and its build/budget/disk/permit-pool/workspace badges, plus the `run --for`
 * deadline and its badge. */
function headerFields(root: string, snap: StatusSnapshot, now: number) {
  return {
    // The project's display name (project-name.ts) — the dashboards' title.
    project: projectName(root),
    running: snap.running,
    pid: snap.pid,
    // The team lease's liveness fragment (docs/cli.md's status row: `state`, the lease's
    // `root`/`branch`/`pid`), carried on the snapshot only while this checkout's orchestrator
    // is not running — machine-readable for `status --json` and `/api/status`, the same reading
    // the status header's elsewhere/restarting sentences print. Omitted while running.
    ...(snap.teamLiveness ? { teamLiveness: snap.teamLiveness } : {}),
    // The running harness's build stamp and staleness (src/build/build-info.ts); null when no
    // harness runs or its dist carries no stamp — machine-readable for `status --json`.
    build: snap.build,
    // The header's build badge pre-formatted through badges.ts's buildBadge — the same
    // string the status table renders. Sent display-ready (like phase and events) because
    // the page is browser JS that cannot import TypeScript, and this multi-branch text must
    // not be re-derived client-side where it could drift from the status header.
    buildBadge: buildBadge(snap.build, now),
    // The version an operator reads, pre-formatted through build-info.ts's buildLabel — the npm
    // release version for a release build, the short commit otherwise. Shipped display-ready like
    // buildBadge so the page never re-derives which half of the stamp names the build (part 2/3);
    // the row falls back to the raw sha for a payload from a server that predates the field.
    buildLabel: buildLabel(snap.build),
    // A self-redeploy's hold as the sidebar's own row (badges.ts's restartHoldText, the same
    // sentence the build badge ends with): `holding new runs: checking main 21b55874 before
    // restarting (5m)`. Null when no hold stands — a held team otherwise showed every role idle
    // with the reason buried in the version row's tooltip (2026-10-30).
    restartHoldBadge: restartHoldText(snap.build, now),
    // The header's daily-cost-budget badge preformatted through badges.ts's budgetBadge —
    // the same string the status table renders (n/a for an all-free team; `· no cap`
    // when disabled). Sent display-ready like buildBadge so the page cannot re-derive it.
    budgetBadge: budgetBadge(snap.budget, snap.chain, snap.subscriptionWindows, snap.subscriptionOnly, now),
    // The disk floor (plans/disk-floor.md, part 4/4): the raw block is machine-readable for
    // `status --json`, and the header badge is preformatted through badges.ts's diskBadge —
    // the same string the status header renders. Omitted (not null) when no orchestrator
    // has published one — the same omit-undefined idiom as pausedUntil.
    ...(snap.disk ? { disk: snap.disk } : {}),
    diskBadge: diskBadge(snap.disk),
    // The permit pool (plans/provider-concurrency.md §8): raw block machine-readable for
    // `status --json`, plus the display-ready header badge — the same `slots 5/8 · omlx 3/3`
    // string the status header renders. Omitted when no orchestrator has published one.
    ...(snap.permits ? { permits: snap.permits } : {}),
    permitsBadge: permitsBadge(snap.permits),
    ...(snap.checkPermits ? { checkPermits: snap.checkPermits } : {}),
    checksBadge: checksBadge(snap.checkPermits),
    ...(snap.slotPool ? { slotPool: snap.slotPool } : {}),
    workspacesBadge: workspacesBadge(snap.slotPool),
    // The `run --for` deadline: raw epoch ms (only when windowed) plus the display-ready badge.
    ...(snap.runStopsAt !== undefined ? { runStopsAt: snap.runStopsAt } : {}),
    ...(snap.scheduledStopAt !== undefined ? { scheduledStopAt: snap.scheduledStopAt } : {}),
    runWindowBadge: runWindowBadge(snap.runStopsAt, now),
  };
}

/** Merge-queue and main-check state (status-payload.ts's field-group split): the merge queue
 * and its labels, the post-merge review queue, main's newest merge-scope check and its badge,
 * the ci-parity badge/tone, the remote-CI badge/tone, and the raw twins of the
 * no-check/no-brief/brief-truncated/role-notes/salvage-patches and config-problem
 * alerts plus the `principlesTruncated` diagnostic key for `status --json` scripts. */
function mergeAndCheckFields(root: string, snap: StatusSnapshot, now: number) {
  // The in-flight review runs behind the postReviews annotation below (plans/review-as-run.md
  // part 4/5): one stat-cached scan of every runner's state file, the same map the CLI reads.
  const reviewing = reviewingRuns(root);
  return {
    // The merge queue (plans/merge-queue.md 4/5): depth always (machine-readable for
    // `status --json`; 0 when idle) plus the in-flight merge's identity only while one is
    // actually running. Raw data here, like budget — and the display-ready header badge
    // preformatted through badges.ts's mergeBadge, so the page cannot re-derive it.
    mergeQueue: snap.mergeQueue,
    mergeBadge: mergeBadge(snap.mergeQueue),
    // The post-merge review queue (`tumwater reviews`): raw data for the browser exactly like
    // the merge queue — the page derives its card from this list and cannot import the
    // TypeScript reader. `readPostReviews` drops a torn entry as the CLI does.
    //
    // The card renders each entry's role, commit, enqueuedAt, summary, and state — and the
    // state label reads `rejected` and `lastFailure` — but never the reviewer's verdict `body`
    // (the backlog drawer and `tumwater reviews` read the queue file directly, not this
    // payload). The queue grows without settling, so that verdict text is unbounded on a field
    // this 1-second poll re-serializes every tick: carry the fields the card reads and drop
    // `body`, the bulk of each entry's size.
    //
    // The `reviewing` state rides an annotation, not the queue file (plans/review-as-run.md
    // part 4/5): an entry a runner is reviewing right now carries `reviewingBy` — the runner's
    // id and the run's start stamp — derived from the runners' persisted state through the
    // same whole-team scan `tumwater reviews` reads (reviewingRuns), so the card's and the
    // CLI's reviewing label name the same runner for the same entry. The scan reads every
    // runner's state file whatever the poll's `--role` scope: the queue is not role-scoped,
    // and the annotating runner need not be a role the scope keeps.
    postReviews: readPostReviews(root).map((e) => {
      const { body: _dropped, ...rest } = e;
      const run = reviewing.get(e.commit);
      return run === undefined ? rest : { ...rest, reviewingBy: run };
    }),
    // One bracketed merge label per merge queue entry (queueEntryMergeLabel, "" for none),
    // parallel to mergeQueue.entries — display-ready like mergeBadge, since browser JS cannot
    // import the TypeScript stage labels.
    mergeQueueLabels: (snap.mergeQueue.entries ?? []).map((e) => queueEntryMergeLabel(e.sha, snap.mergeQueue.inFlight, now)),
    // Main's newest merge-scope check: the
    // raw block is machine-readable for `status --json`, and the header badge is
    // preformatted through badges.ts's mainCheckBadge — the same string the status
    // header renders — so the page cannot re-derive the verdict client-side. Omitted (not
    // null) before any merge-scope check has run — the same omit-undefined idiom as
    // pausedUntil.
    ...(snap.mainCheck ? { mainCheck: snap.mainCheck } : {}),
    mainCheckBadge: mainCheckBadge(snap.mainCheck, now),  // the age and next due read the poll clock
    // The ci parity badge and its tone, preformatted through badges.ts's ciParityBadge/
    // ciParityTone — the same string and state→tone the status header renders — so the
    // page's sidebar row carries the full suite's glance verdict verbatim and cannot
    // re-derive (or drift from) it. Empty string/no tone without a parity record, so the
    // panel renders exactly as before.
    ciParityBadge: ciParityBadge(snap.ciParity, now),
    // The remote-CI badge and its tone, preformatted through badges.ts's remoteCiBadge/
    // remoteCiTone — the same string and result→tone the status header renders — so the
    // page's sidebar row carries the hosted CI's glance verdict verbatim and cannot
    // re-derive (or drift from) it. Empty string/no tone without a record or for an
    // `unavailable` one, so the panel renders exactly as before.
    remoteCiBadge: remoteCiBadge(snap.remoteCi, now),
    // The qa coverage badge and its tone, preformatted through badges.ts's qaBadge/qaBadgeTone —
    // the same string and stale→tone the status header renders — so the page's sidebar row
    // carries the qa observer's glance verdict verbatim and cannot re-derive (or drift from) it.
    // Empty string/no tone without a coverage ledger, so the panel renders exactly as before.
    qaCoverageBadge: qaBadge(snap.qaCoverage, now),
    // The raw machine-readable twin of the blue `no-check` info alert (present only when no
    // deterministic check is declared, so `tumwater status --json` scripts can read the same
    // state before the dashboard renders it as an alert). Omitted (absent) when a check is
    // declared, the same omit-undefined idiom as ciParity.
    ...(snap.noDeclaredCheck ? { noDeclaredCheck: true } : {}),
    // The raw machine-readable twin of the amber `no-brief` alert (present only when a brief
    // candidate exists without a resolvable prompt block, so `tumwater status --json` scripts
    // can read the same state the alert renders). Omitted (absent) when the brief resolves or
    // the repo is the bare pre-init state, the same omit-undefined idiom as noDeclaredCheck.
    ...(snap.noBrief ? { noBrief: true } : {}),
    // The raw machine-readable twin of the amber `brief-truncated` alert (present only when
    // the resolved brief block exceeds the read cap, the state the doctor `brief` row's
    // over-cap warn covers, so `tumwater status --json` scripts can read the same state the
    // alert renders). Omitted (absent) at or under the cap, the same omit-undefined idiom as
    // noBrief.
    ...(snap.briefTruncated ? { briefTruncated: true } : {}),
    // The raw machine-readable twin of the amber `role-notes-truncated` alert (present only
    // when at least one role's notes file runs past the read bound — the array of `{ role,
    // chars }`, the same array collectRoleNotesOverCap returns and the alert names). Omitted
    // (absent) when every note is within the bound, the same omit-undefined idiom as noBrief.
    ...(snap.roleNotesOverCap && snap.roleNotesOverCap.length > 0 ? { roleNotesOverCap: snap.roleNotesOverCap } : {}),
    // The raw machine-readable twin of the amber `role-lessons-over-cap` alert (present only
    // when at least one role's lessons file has grown past the lessons store caps — the array of
    // `{ role, bytes, lessons }` in the reader's descending-byte order, the same array
    // collectRoleLessonsOverCap returns and the alert names, so `tumwater status --json` scripts
    // can read what the alert renders). Omitted (absent) when every lessons store is inside both
    // caps, the same omit-undefined idiom as noBrief.
    ...(snap.roleLessonsOverCap && snap.roleLessonsOverCap.length > 0 ? { roleLessonsOverCap: snap.roleLessonsOverCap } : {}),
    // The raw machine-readable twin of the amber `salvage-patches` alert (present only while
    // at least one operator-kept workspace patch sits under .tumwater/salvage/ — the array of
    // `{ position, file, savedAt, bytes }` the same collectSalvagePatches returns and the
    // alert names, so `tumwater status --json` scripts can read what the alert renders).
    // Omitted (absent) when
    // no kept patch exists, the same omit-undefined idiom as noBrief.
    ...(snap.salvagePatches && snap.salvagePatches.length > 0 ? { salvagePatches: snap.salvagePatches } : {}),
    // The machine-readable diagnostic for PRINCIPLES.md being over its prompt cap (present
    // only when the file is over the cap, so `tumwater status --json` scripts can read the
    // state the doctor `principles` row reports and the orchestrator's consolidation request
    // acts on — the `principles-truncated` standing alert no longer exists, so this key has
    // no alert twin). Omitted (absent) when the file is at or under the cap or missing, the
    // same omit-undefined idiom as noDeclaredCheck.
    ...(snap.principlesTruncated ? { principlesTruncated: true } : {}),
    // The raw machine-readable twin of the amber `config-problem` alert (present only when
    // the live tumwater.json did not load — the error text or the missing-file sentence the
    // alert renders, so `tumwater status --json` scripts can read the same state the
    // surfaces show). Omitted (absent) when the live config loads, the same omit-undefined
    // idiom as noDeclaredCheck.
    ...(snap.configProblem ? { configProblem: snap.configProblem } : {}),
    ciParityTone: ciParityTone(snap.ciParity),
    remoteCiTone: remoteCiTone(snap.remoteCi),
    qaCoverageTone: qaBadgeTone(snap.qaCoverage),
    // The raw machine-readable twin of the qa coverage badge (present only while a coverage
    // ledger exists), so `tumwater status --json` scripts read the flow, its stamp and the stall
    // verdict rather than parsing the badge. Omitted (absent) without a ledger, the same
    // omit-undefined idiom as ciParity.
    ...(snap.qaCoverage ? { qaCoverage: snap.qaCoverage } : {}),
    // The check's counts fragment, preformatted through badges.ts's mainCountsFragment so
    // the page renders the pass/skip/fail breakdown verbatim and cannot re-derive (and
    // drift from) it — the sidebar's "Main green · …" row reads this field, not the raw
    // counts. Empty when no check has run or the check carries no counts.
    mainCounts: mainCountsFragment(snap.mainCheck?.counts),
  };
}


/** The payload statusPayload serves: the spread of every field-group helper's return (the
 * header, merge/check, inbox, budget/pause, feed, backlog and alert groups) plus the role rows.
 * Declared from the same helpers the body spreads, so the type cannot drift from the fields. */
type StatusPayload = ReturnType<typeof headerFields> &
  ReturnType<typeof mergeAndCheckFields> &
  ReturnType<typeof inboxFields> &
  ReturnType<typeof budgetAndPauseFields> &
  { roles: ReturnType<typeof roleRows> } &
  ReturnType<typeof feedFields> &
  ReturnType<typeof backlogFields> &
  ReturnType<typeof alertFields>;
/** The inbox (status-payload.ts's field-group split): the queued director prompts and the
 * per-role queues, raw for the queued-prompts UI. */
function inboxFields(snap: StatusSnapshot) {
  return {
    inbox: snap.inbox,
    // Previews of the queued director prompts in execution order (truncated server-side —
    // see StatusSnapshot.inboxPrompts); the page lists them in its project status panel.
    inboxPrompts: snap.inboxPrompts,
    // Queue-file addresses beside the previews (same order — see StatusSnapshot.inboxFiles):
    // the queued-prompts section's per-row cancel affordance POSTs one to /api/prompt-cancel.
    // Raw data, like inbox/inboxPrompts.
    inboxFiles: snap.inboxFiles,
    // Enqueue stamps beside the previews (same order — see StatusSnapshot.inboxQueuedAt):
    // the Queued tab shows each prompt's age from it. Raw data, like inboxFiles.
    inboxQueuedAt: snap.inboxQueuedAt,
    // Not-before stamps beside the previews (same order — see StatusSnapshot.inboxNotBefore):
    // the Queued tab shows each deferred prompt's delivery countdown from it. Raw data, like
    // inboxQueuedAt.
    inboxNotBefore: snap.inboxNotBefore,
    // Prompt lengths beside the previews (same order — see StatusSnapshot.inboxChars): the
    // Queued tab names each prompt's size against the 4096-character prefill cap. Raw data,
    // like inboxNotBefore.
    inboxChars: snap.inboxChars,
    // Per-role queued-prompt counts: the role table's
    // `p:N` state marker and the queued-prompts section's per-role lines render from it.
    // Raw data, like inbox/inboxPrompts.
    roleInbox: snap.roleInbox,
    // Per-role queued prompts with their queue-file addresses (see
    // StatusSnapshot.roleInboxPrompts): the queued-prompts section renders each as its own
    // row with a cancel link, replacing the bare "r: N queued" count line. Raw data, like
    // inboxFiles.
    roleInboxPrompts: snap.roleInboxPrompts,
  };
}

/** Budget and pause/scheduling state (status-payload.ts's field-group split): the daily
 * budget, its subscription windows, the fallback chain, operator/per-role pauses, the
 * cap/maintenance holds, scheduled wakes, quiet hours, and the quiet badge. */
function budgetAndPauseFields(snap: StatusSnapshot) {
  return {
    // The raw daily-cost-budget data, unconditionally (capUsd 0 = disabled; spend still
    // reported) — machine-readable for `status --json`; the display-ready header badge is
    // the preformatted `budgetBadge`.
    budget: snap.budget,
    // The per-backend subscription-window blocks (part 3a/9), absent on a team with no
    // subscription backend reporting a window — raw for `status --json` and the GUI's spend
    // card, which lists every window of every block (the preformatted budgetBadge above folds
    // only the most constrained one into the header).
    ...(snap.subscriptionWindows && snap.subscriptionWindows.length > 0 ? { subscriptionWindows: snap.subscriptionWindows } : {}),
    // The team-global free-ness answer (part 3a/9): the spend card reads it to decide whether
    // the window lines stand alone (every seam free) or beside the daily spend.
    subscriptionOnly: snap.subscriptionOnly,
    // Each tier's fallback step (fallback chain part 7c/7), raw for the GUI side card.
    ...(snap.chain ? { chain: snap.chain } : {}),
    // Operator pause (`tumwater pause` marker present): every idle role's phase reads
    // `paused` ahead of budget/main-red — one flag covers both dashboards through rolePhase.
    paused: snap.paused,
    pausedRoles: snap.pausedRoles,
    // The role ids the scheduler treats as paused by the marker; the dashboards read this.
    pausedLoops: snap.pausedRunners, // retired-name-ok: serialized /api and --json key
    // The per-role cap's held roles (part 2/2): an idle
    // role in this set reads `cap paused` — the rolePhase ladder names it, and `status
    // --json` carries the raw set beside pausedRoles so scripts read the same verdict.
    capPaused: snap.capPaused,
    ...(snap.roleCaps ? { roleCaps: snap.roleCaps } : {}),
    // The maintenance allowance's held roles and figures (plans/work-ratio.md, part 1b/4):
    // machine-readable for `status --json` beside capPaused; the role cell's own
    // `held: maintenance quota <used>/<allowance>` label is built from `held` plus the figures
    // through rolePhase.
    maintenanceQuota: snap.maintenanceQuota,
    // The new-project bootstrap (plans/work-ratio.md, part 2/2): the raw progress and held set
    // are machine-readable for `status --json` beside capPaused, and the preformatted badge
    // drives the status header and the GUI sidebar — the badges.ts one-home rule.
    ...(snap.bootstrap ? { bootstrap: snap.bootstrap } : {}),
    bootstrapHeld: snap.bootstrapHeld,
    bootstrapBadge: bootstrapBadge(snap.bootstrap),
    // The per-role quiet windows' held roles (PLANS.md quietHoursPerRole): keyed role →
    // window, machine-readable for `status --json` beside capPaused; the dashboards render
    // the role's own `quiet until <end>` from it through rolePhase.
    roleQuietPaused: snap.roleQuietPaused,
    // The team marker's standing timed-pause deadline (ms epoch), absent when the team is
    // not timed-paused (undefined drops from the JSON). Raw data, like paused/pausedRoles —
    // machine-readable for `status --json`; the planned GUI pause-badge countdown reads it
    // client-side.
    pausedUntil: snap.pausedUntil,
    // The paused-roles marker's shared `until` while a timed per-role pause stands (omitted
    // otherwise).
    pausedRolesUntil: snap.pausedRolesUntil,
    // A pending scheduled wake ({ roles, atMs }); omitted when none stands.
    scheduledWake: snap.scheduledWake,
    // Every pending scheduled wake, earliest first (omitted when none stands).
    scheduledWakes: snap.scheduledWakes,
    // The standing pause's operator reason (`pause --reason <text>`), absent when none
    // stands — same omit-undefined idiom as pausedUntil beside which it ships.
    pauseReason: snap.pauseReason,
    // The configured quiet-hours window ("Quiet hours … part 2/2"): the raw string and
    // in-window flag are machine-readable for `status --json` and drive the GUI sidebar's
    // chip; absent (undefined drops from the JSON) when no window is configured or the
    // value is malformed, matching the snapshot's omit-when-not-held rule. The header badge
    // is preformatted through badges.ts's quietBadge — the same string the status
    // header renders — so the page cannot re-derive it.
    ...(snap.quietHours ? { quietHours: snap.quietHours } : {}),
    inQuietHours: snap.inQuietHours,
    quietBadge: quietBadge(snap.quietHours, snap.inQuietHours),
  };
}

/** The event feed (status-payload.ts's field-group split): recent events as the one-line text
 * `tumwater logs` prints and as data for the dashboard's activity feed. */
function feedFields(recent: ReturnType<typeof readEvents>) {
  return {
    // The recent event feed as the one-line text `tumwater logs` prints…
    events: recent.map((e) => formatEvent(e)),
    // …and the same events as data for the dashboard's activity feed: when, which role, what
    // kind (the event type plus its result or check status, which decide the row's tone), and
    // the message without formatEvent's time/role columns — the page renders those itself.
    eventItems: recent.map(eventFeedItem),
  };
}

/** Project-status backlog (status-payload.ts's field-group split): planned features, open
 * bugs and questions, their holds and marks, the blocked-plan series, the newest answered
 * questions, and the newest done plans / fixed bugs. */
function backlogFields(
  root: string,
  plans: ReturnType<typeof plannedPlans>,
  marks: ReturnType<typeof backlogMarks>,
  holds: ReturnType<typeof backlogHolds>,
  planSeries: ({ name: string; label: string } | null)[],
  questions: ReturnType<typeof openQuestions>,
  now: number,
) {
  const bugs = openBugs(root);
  const answered = answeredQuestionSummaries(root, DASHBOARD_ANSWERED_QUESTIONS);
  const stampAgeText = (title: string) => {
    const date = filingDate(title);
    return date === null ? "" : ageText(date, now);
  };
  return {
    // Project status (planned features + open bugs + open questions), fresh per poll like
    // events — roles edit these files constantly, so there is no cache to go stale. The page
    // derives the header badge count from this list's length.
    plans,
    bugs,
    // Parallel to plans/bugs/questions: the `since <date> (…)` tail of each waiting entry,
    // named so the dashboard can render the same age the CLI lists print (empty for an
    // undated heading).
    planAges: plans.map((t) => stampAgeText(t)),
    bugAges: bugs.map((t) => stampAgeText(t)),
    questionAges: questions.map((t) => {
      const date = questionFilingDate(t);
      return date === null ? "" : ageText(date, now);
    }),
    // Parallel to the open/answered question lists: the role id named in each heading's
    // `(asked by …)` clause, null for a heading with no clause — the dashboard's Questions
    // tab Role picker reads these to scope rows.
    questionRoles: questions.map((t) => questionAsker(t)),
    answeredQuestionRoles: answered.map((a) => questionAsker(a.title)),
    // The holds and working-on-it marks beside those titles, index-for-index parallel
    // (backlogMarks and plannedPlans/openBugs walk the same sectionEntries file order): an
    // eligible entry nobody is working on is the empty string, so a client can append the
    // mark without a separate eligibility check.
    planHolds: marks.plans,
    bugHolds: marks.bugs,
    // Whether each entry carries any eligibility hold (parallel to plans/bugs): the dashboard
    // lists unblocked rows first and gathers the rest under a Blocked divider.
    planBlocked: holds.plans.map((h) => h !== null),
    bugBlocked: holds.bugs.map((h) => h !== null),
    // The series each blocked plan folds into (parallel to plans): the Plans tab shows one
    // expandable row per series instead of every waiting part; null for an ordinary row.
    planSeries,
    questions,
    // The newest answered questions, newest first, read fresh each poll like the other backlog
    // lists. Alerts and badges keep counting open questions only.
    answeredQuestions: answered,
    // The newest done plans and fixed bugs, newest first: cleaned titles only, no bodies, read
    // fresh each poll. Badges and alerts keep counting open entries only.
    donePlans: recentFinished(donePlanEntries(root, DASHBOARD_RECENT_FINISHED), DONE_DATE_RE),
    fixedBugs: recentFinished(fixedBugEntries(root, DASHBOARD_RECENT_FINISHED), FIXED_DATE_RE),
  };
}

/** What needs the operator (status-payload.ts's field-group split): team-alerts.ts's
 * teamAlerts, phrased once for the dashboard's alert banners and the `tumwater status`
 * attention lines. */
function alertFields(root: string, snap: StatusSnapshot, questions: ReturnType<typeof openQuestions>, roles: ReturnType<typeof roleRows>, now: number) {
  // The team lease reading beside the snapshot read: when this checkout shows nothing, the
  // stopped banner says where the team is instead of advice `tumwater start` then refuses.
  const liveness = teamLiveness(root);
  return {
    // What needs the operator (team-alerts.ts's teamAlerts): the dashboard's alert banners and
    // the `tumwater status` attention lines, phrased once.
    alerts: teamAlerts(snap, questions, roles, now, refusedEntries(root), orphanAlertVisible(root, getOrphanAlert(root), now),
      { snap, config: configForStatus(root), root }, liveness),
  };
}

/** The one team-state document both observer surfaces carry: `GET /api/status` (gui/gui-routes.ts)
 * spreads it and adds the serving process's own `serverBuildSha` (the page's cue to notice a
 * newer build and reload), while `tumwater status --json` (cli.ts) prints it verbatim — every
 * other field is shared, so the dashboard and the CLI can never drift apart. Assembled here —
 * not in gui/gui-routes.ts — because it is shared data collection for observers, not part of
 * serving HTTP: snapshot() supplies the core state, and the per-role phase/metrics fields come
 * from the same status-model helpers the status table uses.
 *
 * `now` pins the poll's clock for the time-derived fields (see snapshot's seam of the same
 * name) — spend stamp-check, burn-rate projection, disk badge, and the pause countdown — so a
 * test's expected value cannot race the payload's own Date.now(). `modelsPath` mirrors
 * snapshot's seam of the same name, so a test can resolve a role's declared context window
 * against a fixture models catalog instead of the live ~/.pi one. */
export async function statusPayload(root: string, now = Date.now(), scope: readonly string[] | null = null, modelsPath = piModelsPath()): Promise<StatusPayload> {
  const full = await snapshot(root, modelsPath, now);
  // `--role` scopes the role rows (and the alerts computed from them); budget stays team-wide.
  const snap = scope ? scopeSnapshotToRoles(full, scope) : full;
  // One event read feeds both feed shapes below, so `events[i]` and `eventItems[i]` always
  // describe the same event.
  const recent = readEvents(root, RECENT_EVENTS);
  const questions = openQuestions(root);
  // Why each plan/bug is held (src/backlog/backlog-eligibility.ts): the same hold decision
  // the prompt's backlog index and `tumwater backlog` render, projected to the mark each
  // surface appends. Read once here, consumed as the parallel planHolds/bugHolds arrays below.
  // Which blocked plans fold into a series row (computed before marks so credit, the same
  // claims walk feeding both, is done once per poll — see backlogMarks' optional working arg).
  const working = backlogInProgress(root);
  const marks = backlogMarks(root, working);
  const holds = backlogHolds(root);
  const plans = plannedPlans(root);
  const planSeries = planSeriesSlots(plans, holds, working);
  const roles = roleRows(snap, root);
  return {
    ...headerFields(root, snap, now),
    ...mergeAndCheckFields(root, snap, now),
    ...inboxFields(snap),
    ...budgetAndPauseFields(snap),
    roles,
    ...feedFields(recent),
    ...backlogFields(root, plans, marks, holds, planSeries, questions, now),
    ...alertFields(root, snap, questions, roles, now),
  };
}
