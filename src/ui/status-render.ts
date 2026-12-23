import type { RunnerState } from "../runner/runner-state-types.js";
import type { StatusSnapshot } from "../status/status-types.js";
import type { SubscriptionWindowBlock } from "../agent/subscription-account.js";
import { dailyCost, teamDailyCost } from "../budget/budget.js";
import type { LiveProgress } from "./progress-data.js";
import { clipToWidth, displayWidth } from "../text/text-width.js";
import { compactTokens, contextShareLabel, usd } from "../text/format.js";
import { DAY_MS, clockHm, formatTime, humanAgo, nextRunPhrase, pad2, secondsUntil } from "../text/datetime.js";
import { projectName } from "../project-name.js";
import { backlogBadge, bootstrapBadge, buildBadge, budgetBadge, subscriptionWindowTone, diskBadge, mergeBadge, mainCheckBadge, mainCheckVerdict, ciParityBadge, ciParityTone, remoteCiBadge, remoteCiTone, qaBadge, qaBadgeTone, pauseBadge, roleWakeMarker, permitsBadge, checksBadge, quietBadge, runWindowBadge, wakeBadge, workspacesBadge } from "./badges.js";
import { elsewhereRefusal, restartingRefusal } from "../team/team-liveness.js";
import { backlogHolds } from "../backlog/backlog-eligibility.js";
import { idleClaimText, isActivePhase, promptCell, roleRowCells, sortRolesByState } from "./status-model.js";
import { onErrorStreak } from "../run/run-apply.js";
import { runProgress } from "./run-progress-model.js";
import { eventTypeLabel } from "../events/event-labels.js";
import { roleLabel } from "../roles/role-labels.js";
import { capHoldPhrase } from "../roles/role-view-cap.js";
import { yieldMultiplierFor, yieldMultiplierSuffix } from "../scheduling/backoff.js";
import { phaseTone, resultTone, type Tone } from "./tone.js";
import { teamAlerts } from "./team-alerts.js";
import { configForStatus } from "../status/status-polls.js";
import type { TeamAlert } from "./team-alerts.js";
import { openQuestions } from "../backlog/backlog.js";
import { refusedEntries } from "../backlog/backlog-eligibility.js";
import { getOrphanAlert, orphanAlertVisible } from "./alert-feeds.js";

/** The status RENDER layer: time/token cell formatters and the width-aware table
 * `tumwater status` prints. The labels, badges, and metrics it draws come from the shared
 * display model (status-model.ts); this module decides column widths and layout. Depends on
 * status/status-data.ts one way — rendering reads the snapshot; it never collects team state
 * itself (live run detail is display-only). */
function ago(ts: number | undefined): string {
  if (!ts) return "-";
  return humanAgo(ts, Date.now());
}

/** The table's `last run` cell: the absolute local time of the last run end alongside its
 * relative age ("14:32:05 · 3m ago"). Zero-padded HH:MM:SS in local time, prefixed `MM-DD `
 * once older than a day so multi-day runs stay unambiguous; "-" for roles that never ran.
 * The GUI renders the same cell (absolute stamp plus relative age) from its own JS copy in
 * gui-client.ts — formatting at each surface, per the fmtTokens precedent. */
export function lastRunCell(ts: number | undefined): string {
  if (!ts) return "-";
  const d = new Date(ts);
  let s = formatTime(d);
  if (Date.now() - ts > DAY_MS) s = `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${s}`;
  return `${s} · ${ago(ts)}`;
}

/** The table's `last merged` cell: when the role last merged a change on main, in the SAME
 * absolute-time-plus-relative-age shape as the `last run` cell (lastRunCell), so the two
 * columns cannot drift on what "ago" means. A role that has never merged shows the same dash
 * lastRunCell uses for a role that has never run. */
export function lastMergedCell(ts: number | undefined): string {
  return lastRunCell(ts);
}

/** The table's `next run` cell: when the role may run again, or `-` when that is not the
 * operator's question — a role in flight (an active rendered phase: working/reviewing/merge,
 * or `s.running`) has no next run to speak of, and a stopped team renders no schedule at all
 * (its `nextRunAt`s are stale leftovers, not plans). A due idle role reads `now`; a future one
 * reads its remaining time through humanSeconds (the same bucketing the sleeping phase label
 * uses, so the two cannot drift), prefixed `backoff ` while `backoffSeconds > 0` — the wake
 * row-action clears exactly that, so the prefix is what makes waking meaningful. The GUI
 * renders the same rules from its own JS copy in gui-client.ts (fmtNextRun). The `phase` and
 * `teamRunning` arguments come from the caller because neither fact lives on RunnerState: the
 * active-phase check needs the rendered label (a merge is visible only there), and the
 * team's running flag lives on the snapshot, not the role. */
export function nextRunCell(s: RunnerState, phase: string, now: number, teamRunning: boolean): string {
  if (!teamRunning || s.running || isActivePhase(phase)) return "-";
  const remain = secondsUntil(s.nextRunAt, now);
  // The yield multiplier rides the cell as `×N` (yield-scaled clocks, PLANS.md): a scalable
  // role whose recent runs merged nothing keeps a longer effective gap than nextRunAt's
  // countdown shows, and the suffix is what makes that visible. The multiplier gates the
  // scheduled gap and the main-moved wake in isEligible, so a `now`-due cell at ×4 is a
  // role waiting out its stretched gap, not a broken clock.
  const suffix = yieldMultiplierSuffix(yieldMultiplierFor(s));
  return nextRunPhrase(remain, s.backoffSeconds > 0, "now", false) + suffix;
}

/** The table's state cell: a role's phase label (rolePhase, computed once per row by
 * renderStatus so the same label drives the row order), with the current work item prepended
 * while a run is in flight ("implement plan X · working 3m · turn 2"). Prepending — not
 * appending — so the item survives ellipsis clipping on narrow terminals; the live detail
 * after it is what gets clipped first. Idle roles are untouched: their log tail describes a
 * finished run and must not leak its work item into the state cell. (The GUI shows the same
 * item in its own `current` column instead, so its state cell stays clean.) */
function stateCell(root: string, s: RunnerState, phase: string, live?: LiveProgress | null, now = Date.now()): string {
  // While under review the log tail's "current work" is the reviewer's own output, not the
  // author's task — don't prepend it; the phase cell already carries the reviewer's live
  // detail. The merge label rides the same guard: the merge role is not running, so its
  // phase ("merge <elapsed> · <stage>", with the reviewer's live detail while it reviews)
  // is returned without a work-item prefix.
  if (!s.running || s.parkedSince || s.phase === "review") {
    // Parallel work instances, part 6/7: an idle or merge instance leads with the entry it
    // claimed (or, for an idle extra with none, the no-unclaimed note), so the operator can
    // see WHAT it is parked on without opening its drawer.
    const idle = idleClaimText(s, phase, now);
    return idle ? `${idle} · ${phase}` : phase;
  }
  const p = runProgress(root, s, live);
  const work = p?.currentWork;
  return work ? `${work} · ${phase}` : phase;
}

/** Columns allowed to shrink when the table is wider than the terminal, widest offender
 * first: `last result` (holds the run summary), then `state` (live working detail), then
 * `last run` — it shrinks last so on a narrow terminal it loses " · 3m ago" before whole
 * lines clip; its minimum is a bare HH:MM:SS. `last merged` sits right of `last run` and is
 * not flexible: it is a short sibling time cell whose width follows lastRunCell's, and the
 * whole-line clip that already protects the header also bounds it. Indices are positional in
 * the `cols` array below — renumber when columns change. (`today`, like `cost`, is a short
 * fixed-width cell: never flexible.)
 * The name column (index 0) gives way after all of these, down to the longest bare role label. */
const FLEXIBLE_COLUMNS: Array<{ index: number; minWidth: number }> = [
  { index: 11, minWidth: 12 },
  { index: 1, minWidth: 12 },
  { index: 9, minWidth: 10 },
];
const COLUMN_GAP = 2;

/** A run of text on a status line, with the tone it may be drawn in (tone.ts's Tone, or
 * "brand" / "bold" for the header's name and the totals). Plain renderings join the text and
 * ignore the tone. */
interface StatusSpan {
  text: string;
  tone?: Tone | "brand" | "bold";
}

/** One status line as spans. */
type StatusLine = StatusSpan[];

/** One span of text, toned only when a tone is given — an absent tone leaves the `tone` key
 * out entirely, so plain renderings and JSON comparisons never see `tone: undefined`. The one
 * home of the span idiom: toneLine, alertLines, badgeSpans and statusCell build their spans
 * through it (the role state cell goes through statusCell). */
function span(text: string, tone?: StatusSpan["tone"]): StatusSpan {
  return { text, ...(tone ? { tone } : {}) };
}

const plainText = (line: readonly StatusSpan[]): string => line.map((s) => s.text).join("");

/** Clip a line of spans to `width` display columns exactly as clipToWidth clips its joined text
 * (same cut, same ellipsis), keeping each surviving span's tone — so coloring a line never
 * changes where it is cut, and escape codes are never counted as columns. */
function clipSpans(line: readonly StatusSpan[], width: number): StatusSpan[] {
  const joined = plainText(line);
  const clipped = clipToWidth(joined, width);
  if (clipped === joined) return [...line];
  const ellipsis = width > 1; // clipToWidth spends one column on "…" whenever it can
  let keep = clipped.length - (ellipsis ? 1 : 0);
  const out: StatusSpan[] = [];
  for (const span of line) {
    if (keep <= 0) break;
    const text = span.text.slice(0, keep);
    keep -= text.length;
    out.push({ ...span, text });
  }
  if (ellipsis) {
    const last = out[out.length - 1];
    if (last) out[out.length - 1] = { ...last, text: `${last.text}…` };
    else out.push({ text: "…" });
  }
  return out;
}

/** The attention line's mark and tone, per alert tone — the glyphs `tumwater status` draws for
 * each banner (status-render.ts alertLines). */
const ALERT_MARKS: Record<TeamAlert["tone"], { mark: string; tone: Tone | undefined }> = {
  red: { mark: "!", tone: "red" },
  amber: { mark: "!", tone: "yellow" },
  indigo: { mark: "?", tone: "magenta" },
  blue: { mark: "i", tone: "blue" },
  gray: { mark: "i", tone: "dim" },
};

/** A plain line clipped to a width, in one tone. */
function toneLine(text: string, width: number, tone?: StatusSpan["tone"]): StatusLine {
  return clipSpans([span(text, tone)], width);
}

/** The attention lines under a header: one per alert — its mark and title in its tone, then
 * the detail — at most `max` of them, the rest counted on a last line. This is the banner
 * block `tumwater status` pushes under its header, its wording drawn from the one shared alert
 * source (team-alerts.ts). */
export function alertLines(alerts: readonly TeamAlert[], width: number, max = 3): StatusLine[] {
  const shown = alerts.length > max ? alerts.slice(0, max - 1) : alerts;
  const lines = shown.map((a) => {
    const { mark, tone } = ALERT_MARKS[a.tone];
    return clipSpans([span(`${mark} `, tone), span(a.title, tone), span(a.detail ? ` — ${a.detail}` : "")], width);
  });
  if (shown.length < alerts.length) lines.push(toneLine(`  +${alerts.length - shown.length} more — the dashboard lists them all`, width, "dim"));
  return lines;
}

/** A header badge (" · merge queue: 2", ", build abc…") as a plain separator plus its toned
 * words, so a colored render tones the words and not the dots. Empty badges add nothing. */
function badgeSpans(badge: string, tone?: StatusSpan["tone"]): StatusSpan[] {
  if (!badge) return [];
  const sep = /^(?: · |, )/.exec(badge)?.[0] ?? "";
  return [span(sep), span(badge.slice(sep.length), tone)];
}

/** The daily budget badge's tone: yellow from 85% of the cap, red once it is spent; the
 * subscription window's own severity (amber near its limit, red when rejected) wins when it
 * stands in or beside the daily spend. */
function budgetTone(
  budget: StatusSnapshot["budget"],
  windows?: SubscriptionWindowBlock[],
): Tone | undefined {
  const window = subscriptionWindowTone(windows);
  if (window !== undefined) return window;
  if (budget.free || !(budget.capUsd > 0)) return undefined;
  const share = budget.spentUsd / budget.capUsd;
  if (share >= 1) return "red";
  if (share >= 0.85) return "yellow";
  return undefined;
}

/** The role facts one status render computed, for callers that build more on them (the
 * attention lines): each role's rendered phase, whether its own failure streak is at the
 * alarm threshold (onErrorStreak — the red "failing run after run" alert keys on this, not
 * the phase, so it stays up while a streak stands behind a `working` label; BUGS.md
 * 2026-10-14), whether it is in flight, its last error. */
interface StatusRoleRow {
  role: string;
  phase: string;
  errorStreak: boolean;
  inFlight: boolean;
  lastError?: string;
}

/** The per-role snapshot row one render reads — RunnerState plus the display extras the
 * snapshot layer adds (model/tier/custom/image fields, status-roles.ts's StatusRoleRow). */
type SnapshotRole = StatusSnapshot["roles"][number];

/** One role's metric inputs for its status row, captured once per render so the header
 * badges, the per-role rows, the totals row and the attention lines all read the same
 * numbers (roleRowCells single-homes the per-role live-tail read the GUI payload repeats). */
interface StatusRowMetric {
  s: SnapshotRole;
  m: { generated: number; peakCtx: number; prompt: number; cacheRead: number; preEdit: number };
  live: LiveProgress | null;
  phase: string;
  role: string;
  lastRunEndedAt: number | undefined;
}

/** Status stage: one status cell — a toned span (or an untoned one). */
function statusCell(text: string, tone?: StatusSpan["tone"]): StatusSpan[] {
  return [span(text, tone)];
}

/** The model suffix for one role's name cell (tier + model, the pi-default marker on a plain
 * model, or the empty string when neither resolved). */
function roleModelLabel(s: SnapshotRole): string {
  if (s.modelTier) return `${s.modelTier}${s.model ? ` · ${s.model}` : ""}`;
  if (s.model) return `${s.model}${s.modelFromPi ? ", pi default" : ""}`;
  return "";
}

/** Per-role prompts 2/2 — a role with queued prompts carries a small `p:N` marker on its
 * state cell (appended, so the work-item prefix survives clipping ahead of it), telling the
 * operator steering one role that something is waiting for it. A pending scheduled wake
 * naming the role adds a blue ` · wake in …` marker after it (rendered in statusRoleRows, on
 * the same state cell). Empty when nothing queues. */
function queuedPromptMarker(snap: StatusSnapshot, role: string): string {
  const n = snap.roleInbox[role] ?? 0;
  return n > 0 ? ` p:${n}` : "";
}

function headerRunningSpans(snap: StatusSnapshot, now: number): StatusSpan[] {
  if (snap.running)
    return [{ text: "running", tone: "green" }, { text: ` (pid ${snap.pid}` }, ...badgeSpans(buildBadge(snap.build, now), snap.build?.stale || snap.build?.waitingForCheck ? "yellow" : undefined), { text: ")" }];
  // The repository lease's reading (the snapshot's teamLiveness fragment): this checkout's
  // team down does not mean the repository's team is absent — elsewhere prints the very
  // sentence `tumwater start` refuses with (no advice that would bounce), restarting the
  // self-redeploy gap's sentence, and `down` keeps today's line byte-identical.
  const lease = snap.teamLiveness;
  if (lease?.state === "elsewhere") return [{ text: elsewhereRefusal(lease), tone: "yellow" }];
  if (lease?.state === "restarting") return [{ text: restartingRefusal(lease), tone: "yellow" }];
  return [{ text: "not running — start with `tumwater start`", tone: "dim" }];
}

// The questions badge (like the inbox one) appears only when something needs an answer.
// The budget badge is standing information for a money-spending system in EVERY cap state
// (disabled reads `· no cap` — and it is the affordance for editing the cap); on narrow
// terminals the header's existing last-resort whole-line clipping applies. A team whose
// models are all free reads n/a — spend can never accumulate against a cap that cannot be
// reached, so a dollar figure would mislead. The timed-pause badge (plans/pause-countdown
// wording) rides last so a team under a timed pause reads how long until it comes back —
// empty unless the team marker's deadline stands in the future, so a role-only or
// indefinite pause keeps today's header byte-identical.
function headerWorkAndSpendSpans(root: string, snap: StatusSnapshot, now: number): StatusSpan[] {
  const holds = backlogHolds(root);
  const held = holds.plans.filter((h) => h !== null).length + holds.bugs.filter((h) => h !== null).length;
  return [
    ...(snap.running ? badgeSpans(runWindowBadge(snap.runStopsAt, now), "blue") : []),
    ...badgeSpans(mergeBadge(snap.mergeQueue), "blue"),
    ...(snap.inbox ? [{ text: ` · inbox: ${snap.inbox}` }] : []),
    ...(snap.questions ? badgeSpans(` · questions: ${snap.questions}`, "magenta") : []),
    ...badgeSpans(backlogBadge({ plans: holds.plans.length, bugs: holds.bugs.length, held }), "blue"),
    ...badgeSpans(budgetBadge(snap.budget, snap.chain, snap.subscriptionWindows, snap.subscriptionOnly, now), budgetTone(snap.budget, snap.subscriptionWindows)),
    // The disk floor (plans/disk-floor.md, part 4/4): `disk 8.2 GB free — holding new work`
    // while the hold is on, or the bare reading below the reclaim threshold. Empty in every
    // comfortable or unmeasured state, so an unaffected header stays byte-identical.
    ...badgeSpans(diskBadge(snap.disk), snap.disk?.held ? "yellow" : "blue"),
  ];
}

function headerCapacitySpans(snap: StatusSnapshot): StatusSpan[] {
  return [
    // The permit pool's live state (plans/provider-concurrency.md §8): the team line reads
    // `running 5 of 8` — the team total's in-use/cap — for any team with a published permit
    // snapshot; empty until one has been published.
    ...badgeSpans(permitsBadge(snap.permits), "blue"),
    // Checks running/waiting for a check permit; empty while the check pool is idle.
    ...badgeSpans(checksBadge(snap.checkPermits), snap.checkPermits && snap.checkPermits.waiting > 0 ? "yellow" : "blue"),
    // The workspace pool, only while it is full or a run waits for a slot.
    ...badgeSpans(workspacesBadge(snap.slotPool), snap.slotPool && snap.slotPool.waiting > 0 ? "yellow" : "blue"),
    // New-project bootstrap (plans/work-ratio.md, part 2/2): the progress reading while the
    // hold is active. Empty in every normal project, so the header stays byte-identical.
    ...badgeSpans(bootstrapBadge(snap.bootstrap), "blue"),
  ];
}

function headerHealthSpans(snap: StatusSnapshot, now: number): StatusSpan[] {
  return [
    ...badgeSpans(mainCheckBadge(snap.mainCheck, now), snap.mainCheck
      // The helper's tone is string (the GUI's palette differs); with a Tone fallback here
      // every branch is a Tone, so the cast cannot widen the value.
      // A cleared red's confirming full run is in flight: amber, not green — every open
      // failure passed on the head but no full verdict covers it yet (part 4/4).
      ? (snap.mainCheck.cleared ? "yellow" : mainCheckVerdict(snap.mainCheck.status, "yellow").tone) as Tone
      : undefined),
    // The ci parity badge (the full suite's glance verdict) rides immediately after the fast
    // main check: `· CI: covered <sha> <age> ago` when the ledger's last green run covered
    // this tip with this lock, `stale`/`failed` otherwise. Empty without a parity record,
    // so a quiet team's header stays byte-identical. ciParityTone is the one state→tone map.
    ...badgeSpans(ciParityBadge(snap.ciParity, now), ciParityTone(snap.ciParity)),
    // The remote-CI badge (the hosted CI's verdict on what was pushed, plans/remote-ci.md
    // "Surfaces") rides immediately after the ci parity badge: `· github: passed|failed|
    // running at <sha7> <age> ago` from the remote-CI ledger the ci role records on its
    // `REMOTE:` line. Empty without a record or for an `unavailable` one, so a header
    // without a remote verdict stays byte-identical. remoteCiTone is the one
    // result→tone map.
    ...badgeSpans(remoteCiBadge(snap.remoteCi, now), remoteCiTone(snap.remoteCi)),
    // The qa coverage badge (the `qa` observer's flow-coverage ledger's glance verdict) rides
    // immediately after the remote-CI badge: `· QA: fresh|stale — <flow> <age> ago` from the
    // ledger the qa role records as it exercises flows. Empty without a ledger, so a header
    // that never ran qa stays byte-identical. qaBadgeTone is the one stale→tone map, and the
    // verdict is qaCoverageStalled's — the same predicate the doctor `qa coverage` row reads.
    ...badgeSpans(qaBadge(snap.qaCoverage, now), qaBadgeTone(snap.qaCoverage)),
  ];
}

function headerScheduleSpans(snap: StatusSnapshot, now: number): StatusSpan[] {
  return [
    ...badgeSpans(pauseBadge(snap.pausedUntil, now, snap.pauseReason), "yellow"),
    ...badgeSpans(wakeBadge(snap.scheduledWake, now), "blue"),
    // Quiet hours 2/2 rides the header last: the window as standing information whenever it
    // is configured, the yellow `quiet until <end>` reading while the hold is on — the same
    // ask-me-nothing informality the pause badge's countdown uses, without stealing its
    // urgency. Unset keeps the header byte-identical (the badge is empty).
    ...badgeSpans(quietBadge(snap.quietHours, snap.inQuietHours), snap.inQuietHours ? "yellow" : undefined),
  ];
}

/** Status stage — the header badge line: the `running` reading plus the whole first line
 * (`tumwater` brand, project name, and every badge) from the snapshot and the one shared
 * clock read. */
function statusHeaderLine(root: string, snap: StatusSnapshot, now: number): StatusLine {
  return [
    { text: "tumwater", tone: "brand" },
    { text: ` · ${projectName(root)} · ` },
    ...headerRunningSpans(snap, now),
    ...headerWorkAndSpendSpans(root, snap, now),
    ...headerCapacitySpans(snap),
    ...headerHealthSpans(snap, now),
    ...headerScheduleSpans(snap, now),
  ];
}

/** Status stage — each role's metric inputs for its status row. One live tail read per
 * running role per frame, threaded through every cell that shows in-flight detail (metrics,
 * state, current work) — each helper used to re-read the log on its own, up to three stats +
 * reads per role per second. The phase is computed once per row (in roleRowCells, shared with
 * the GUI payload) and carried on the row: the same label drives the state cell and the shared
 * row order (sortRolesByState). */
function statusRowMetrics(root: string, snap: StatusSnapshot): StatusRowMetric[] {
  return snap.roles.map((s) => {
    // roleRowCells single-homes the per-role tail read + metrics + phase derivation the GUI
    // payload (status-payload.ts) repeats, so the two dashboards cannot drift apart.
    const cells = roleRowCells(snap, root, s);
    return {
      s,
      m: { generated: cells.generated, peakCtx: cells.peakCtx, prompt: cells.prompt, cacheRead: cells.cacheRead, preEdit: cells.preEdit },
      live: cells.live,
      phase: cells.phase,
      role: s.role,
      lastRunEndedAt: s.lastRunEndedAt,
    };
  });
}

/** Status stage — the footnote noting a model every role shares: a model every role shares
 * prints once here in a footnote instead of on each name cell (roleModelLabel). Present only
 * when at least two roles all name the same model, else undefined (so a mixed team's
 * header/table stay byte-identical to before). */
function sharedRoleModel(snap: StatusSnapshot): string | undefined {
  const inners = snap.roles.map(roleModelLabel);
  return snap.roles.length >= 2 && inners[0] && inners.every((m) => m === inners[0]) ? inners[0] : undefined;
}

/** Status stage — the per-role table rows (name/state/result/next cells), ordered by the
 * shared display rule (sortRolesByState); the totals row is separate (statusTotalsRow). */
function statusRoleRows(
  root: string,
  snap: StatusSnapshot,
  now: number,
  withMetrics: readonly StatusRowMetric[],
  sharedModel: string | undefined,
): StatusSpan[][][] {
  return sortRolesByState(withMetrics).map(({ s, m, live, phase }): StatusSpan[][] => {
    // The name cell appends the selector the role resolves to; with a top-level tier map
    // declared it additionally names the seam tier (model-tiers.md part 7a,
    // "Observability"). No model resolved and no tier keeps the name byte-identical to
    // today's.
    const inner = roleModelLabel(s);
    const modelSuffix = inner && !sharedModel ? ` (${inner})` : "";
    // User-defined roles (snapshot's `custom` flag) get an asterisk beside their name — the
    // dashboards' at-a-glance marker. The name column (index 0) is not in FLEXIBLE_COLUMNS;
    // its width derives from row content and it shrinks only after those,
    // so the extra character widens it.
    const name = (s.custom ? `${roleLabel(s.role)}*` : roleLabel(s.role)) + modelSuffix;
    const state = stateCell(root, s, phase, live, now);
    const tone = phaseTone(phase);
    // The whole state cell carries the phase's tone: a work item leads the cell (so it
    // survives clipping), and clipping often leaves only it — the color still tells the state.
    const stateSpans: StatusSpan[] = statusCell(state, tone);
    const next = nextRunCell(s, phase, now, snap.running);
    const wakeMark = roleWakeMarker(snap.scheduledWakes, s.role, s.instanceOf, now);
    const resultT = resultTone(s.lastResult);
    // Each cell is spans: the state cell takes its phase's tone (the p:N marker stays plain),
    // the last result tones its outcome word, and the next-run cell's sleep reading takes
    // yellow (a backoff countdown reads yellow) — the phase's label drives the tone.
    return [
      statusCell(name),
      // Merge queue 4/5 — the merge role's phase label (the marker-driven record, filtered to
      // this role by rolePhase's `merge` argument above) rides this same phase string.
      [...stateSpans, { text: queuedPromptMarker(snap, s.role) }, ...(wakeMark ? [{ text: wakeMark, tone: "blue" as const }] : [])],
      statusCell(String(s.runs)),
      statusCell(String(s.commits)),
      statusCell(compactTokens(m.generated)),
      statusCell(promptCell(m.prompt, m.cacheRead, m.preEdit)),
      statusCell(contextShareLabel(m.peakCtx, s.contextWindow)),
      statusCell(usd(s.totalCostUsd)),
      statusCell(usd(dailyCost(s))),
      statusCell(lastRunCell(s.lastRunEndedAt)),
      statusCell(lastMergedCell(s.lastMergedAt)),
      s.lastResult
        ? [span(eventTypeLabel(s.lastResult), resultT), { text: s.lastSummary ? ` — ${s.lastSummary}` : "" }]
        : statusCell("-"),
      statusCell(next, next.startsWith("sleeping") ? "yellow" : undefined),
    ];
  });
}

/** Status stage — the totals row under the table. A role-scoped table adds up the rows shown;
 * otherwise the team's today-spend comes from the snapshot's budget block so table and header
 * badge agree (BUGS.md 2026-09-30 keeps the in-flight gap meaningful). */
function statusTotalsRow(snap: StatusSnapshot, scoped: boolean, withMetrics: readonly StatusRowMetric[]): StatusSpan[][] {
  return [
    "total",
    "",
    "",
    "",
    compactTokens(withMetrics.reduce((sum, { m }) => sum + m.generated, 0)),
    promptCell(
      withMetrics.reduce((sum, { m }) => sum + m.prompt, 0),
      withMetrics.reduce((sum, { m }) => sum + m.cacheRead, 0),
      withMetrics.reduce((sum, { m }) => sum + m.preEdit, 0),
    ),
    compactTokens(Math.max(0, ...withMetrics.map(({ m }) => m.peakCtx))),
    usd(snap.roles.reduce((sum, s) => sum + s.totalCostUsd, 0)),
    // The team's today-spend, from the snapshot's budget block — the same number the header
    // badge reads, so table and badge cannot drift. While the orchestrator runs that figure is
    // the scheduler's live sum over its in-memory states, which can sit ABOVE the per-role
    // `today` cells above (each role's persisted copy, written only at its saves): the gap is
    // exactly the in-flight charge the budget gate has already counted, and displaying it is
    // the point (BUGS.md 2026-09-30). Not running, the snapshot derives the block from these
    // same roles, so cells and total agree by construction.
    // A role-scoped table adds up the rows shown instead: the team figure would not match them.
    usd(scoped ? teamDailyCost(snap.roles) : snap.budget.spentUsd),
    "",
    "",
    "",
    "",
  ].map((text) => statusCell(text));
}

/** Status stage — column widths in terminal display columns, the FLEXIBLE_COLUMNS overflow
 * loop, and the name-column floor (the column that gives way last). */
function statusColumnWidths(
  cols: readonly string[],
  allRows: readonly StatusSpan[][][],
  maxWidth: number | undefined,
  snap: StatusSnapshot,
): number[] {
  // Widths are measured in terminal display columns (displayWidth), not UTF-16 code units:
  // a cell holding CJK or emoji renders two columns per code point, and a code-unit measure
  // lets that row's later cells drift right of the header's.
  const widths = cols.map((c, i) => Math.max(displayWidth(c), ...allRows.map((r) => displayWidth(plainText(r[i] ?? [])))));
  if (maxWidth !== undefined) {
    let overflow = widths.reduce((a, b) => a + b, 0) + COLUMN_GAP * (cols.length - 1) - maxWidth;
    for (const { index, minWidth } of FLEXIBLE_COLUMNS) {
      if (overflow <= 0) break;
      const current = widths[index] ?? 0;
      const reduction = Math.min(overflow, Math.max(0, current - minWidth));
      widths[index] = current - reduction;
      overflow -= reduction;
    }
    // The name column gives way last, down to the longest bare role label.
    if (overflow > 0) {
      const floor = Math.max(
        displayWidth(cols[0] ?? ""),
        ...snap.roles.map((s) => displayWidth(s.custom ? `${roleLabel(s.role)}*` : roleLabel(s.role))),
      );
      widths[0] = Math.max(floor, (widths[0] ?? 0) - overflow);
    }
  }
  return widths;
}

/** Status stage — the line formatter closure: each cell clipped and padded to its column
 * (padding stays untoned), the columns joined by the gap, and the line's trailing padding
 * trimmed span-wise. */
function statusLineFormatter(widths: readonly number[]): (r: StatusSpan[][], tone?: StatusSpan["tone"]) => StatusLine {
  return (r, tone) => {
    const out: StatusSpan[] = [];
    r.forEach((c, i) => {
      const w = widths[i] ?? 0;
      const clipped = clipSpans(c, w);
      if (i > 0) out.push({ text: "  " });
      out.push(...clipped.map((sp) => (tone && !sp.tone ? { ...sp, tone } : sp)));
      const pad = w - displayWidth(plainText(clipped));
      if (pad > 0) out.push({ text: " ".repeat(pad) });
    });
    // trimEnd, span-wise. An empty-text span (a blank cell renders as one) is trailing
    // material like padding is: it must be popped, not treated as already-trimmed content —
    // "".trimEnd() === "" would otherwise stop the loop at the first blank cell and leave
    // every pad span before it on the line (the totals row rendered with trailing spaces).
    while (out.length) {
      const last = out[out.length - 1]!;
      const trimmed = last.text.trimEnd();
      if (last.text !== "" && trimmed === last.text) break;
      if (trimmed) {
        out[out.length - 1] = { ...last, text: trimmed };
        break;
      }
      out.pop();
    }
    return out;
  };
}

/** Status stage — the per-role facts the caller builds more on (the attention lines):
 * the StatusRoleRow array (rendered phase, error streak, in-flight, stall span). */
function statusRoleSummaries(withMetrics: readonly StatusRowMetric[]): StatusRoleRow[] {
  return withMetrics.map(({ s, phase, live }) => ({
    role: s.role,
    phase,
    errorStreak: onErrorStreak(s),
    inFlight: isActivePhase(phase),
    ...(live?.quietMs !== undefined ? { stuckMs: live.quietMs } : {}),
    ...(s.lastError ? { lastError: s.lastError } : {}),
  }));
}

/** Render the status table as lines of toned spans, plus the per-role facts it computed (see
 * StatusRoleRow). When `maxWidth` is given, wide cells are clipped so no line exceeds it
 * (terminal rows never wrap). */
function renderStatusSpans(
  root: string,
  snap: StatusSnapshot,
  maxWidth?: number,
  scoped = false,
): { lines: StatusLine[]; roles: StatusRoleRow[] } {
  const lines: StatusLine[] = [];
  // One clock read per render, shared by the timed-pause badge's countdown and every row's
  // next-run cell — a per-site Date.now() could tick over between them and
  // disagree with itself. // retired-name-ok: event-loop tick
  const now = Date.now();
  lines.push(statusHeaderLine(root, snap, now));
  lines.push([]);
  // `today` is the role's daily budget window (dailyCost): $0.00 while its stamp is stale
  // or missing, so roles that never ran — or last ran yesterday — read zero without a
  // save. It renders whether or not the cap is enabled: spend observability does not depend
  // on it.
  // `next run` is a short fixed-width cell like `today`, never flexible: the columns that
  // give way when the table is wider than the terminal are `last result`, then `state`, then
  // `last run`, in FLEXIBLE_COLUMNS' order.
  const cols = ["role", "state", "runs", "commits", "output", "prompt", "peak ctx", "cost", "today", "last run", "last merged", "last result", "next run"];
  // Status stages, each one named builder (see above): role metric inputs, the shared-model
  // footnote, the per-role rows, the totals row, column widths, the line formatter, and the
  // per-role summaries. renderStatusSpans stays the shared locals plus the calls and the
  // line-order pushes.
  const withMetrics = statusRowMetrics(root, snap);
  const sharedModel = sharedRoleModel(snap);
  const rows = statusRoleRows(root, snap, now, withMetrics, sharedModel);
  const totalsRow = statusTotalsRow(snap, scoped, withMetrics);
  const allRows = [...rows, totalsRow];
  const widths = statusColumnWidths(cols, allRows, maxWidth, snap);
  const fmt = statusLineFormatter(widths);
  const roles = statusRoleSummaries(withMetrics);
  const separator: StatusLine = [{ text: widths.map((w) => "-".repeat(w)).join("  "), tone: "dim" }];
  lines.push(fmt(cols.map((c) => statusCell(c)), "dim"));
  lines.push(separator);
  for (const r of rows) lines.push(fmt(r));
  lines.push(separator);
  lines.push(fmt(totalsRow, "bold"));
  // One footnote under the table when any custom role exists — explains the asterisk without
  // taking a column. Absent (byte-identical table) on a team with no user-defined roles.
  if (snap.roleCaps) {
    for (const cap of snap.roleCaps) {
      const holding = capHoldPhrase(cap.over);
      let text = `daily cap (${roleLabel(cap.base)}): ${usd(cap.spentUsd)} of ${usd(cap.capUsd)} spent today (${holding})`;
      if (cap.roleIds.length > 1) text += ` · shared by ${cap.roleIds.join(", ")}`;
      if (cap.capHitAt !== null) text += ` · ~cap at ${clockHm(cap.capHitAt)}`;
      lines.push([{ text, tone: "dim" }]);
    }
  }
  if (sharedModel) lines.push([{ text: `model (every role): ${sharedModel}`, tone: "dim" }]);
  if (snap.roles.some((l) => l.custom)) lines.push([{ text: "* custom role", tone: "dim" }]);
  // The header line (and any residual overflow past the columns' minimums) is clipped too,
  // so no status line ever wraps in a terminal of `maxWidth` columns.
  return { lines: maxWidth === undefined ? lines : lines.map((l) => clipSpans(l, maxWidth)), roles };
}


/** Render the status table `tumwater status` prints as plain text (see
 * renderStatusSpans). When `maxWidth` is given, wide cells are clipped so no line exceeds it
 * (terminal rows never wrap). */
export function renderStatus(root: string, snap: StatusSnapshot, maxWidth?: number, scoped = false): string {
  const { lines, roles } = renderStatusSpans(root, snap, maxWidth, scoped);
  // The team-attention banners (team-alerts.ts) drop under the header's blank line here, on
  // the CLI-only plain-text surface — the same spelled-out banners the dashboard draws,
  // from the one shared source, so the CLI and GUI cannot drift on wording. One QUESTIONS.md
  // read (openQuestions) for the pending-questions alert — the dashboard's cadence. The CLI
  // omits the not-running banner: the header's first line already spells out the team's state,
  // so a `status` run on a stopped team does not lead with a banner that duplicates it.
  // Composed here, NOT inside renderStatusSpans, so that function's `lines` stay the header,
  // the role table and their notes, with the banners added on this plain-text surface only.
  const alerts = teamAlerts(
    snap,
    openQuestions(root),
    roles,
    Date.now(),
    refusedEntries(root),
    orphanAlertVisible(root, getOrphanAlert(root), Date.now()),
    { snap, config: configForStatus(root), root },
  ).filter((a) => a.key !== "stopped");
  const banner = alertLines(alerts, maxWidth ?? Number.MAX_SAFE_INTEGER, alerts.length).map(plainText);
  const text = lines.map(plainText);
  return [...text.slice(0, 2), ...banner, ...text.slice(2)].join("\n");
}
