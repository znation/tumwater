#!/usr/bin/env node
/** The `tumwater-team` command — the third bin entry (dist/src/team-cli.js), the read-only view
 * a run uses to see its own team (Team context, part 2/2). A run finds it on its PATH
 * (src/agent/notes-shim.ts), and that shim bakes the team root in as TUMWATER_TEAM_ROOT, so the
 * root never comes from an argument or the cwd — a run cannot be pointed at another team.
 *
 * Subcommands:
 *   status                            the team header (pause markers, a pending scheduled wake
 *                                    and a scheduled stop, the new-project bootstrap's progress
 *                                    while the hold is active,
 *                                    main's check with its first failing tests when red), one
 *                                    line per role
 *                                    (paused state; a claimed role names how long it has held
 *                                    the claim, a claim-less role also names its last outcome
 *                                    and how long ago and, while it waits one out, its next
 *                                    run), one line per queued merge
 *                                    (each line names its whole-queue position, its wait and, while
 *                                    merging, the live merge stage); the header names the merge
 *                                    queue and the backlog's ready/plans/bugs (and held) counts
 *   runs [--role <id>] [-n <n>]       the newest runs, one line each (default 10, at most 30);
 *                                     each run names how long it took (from its run_start)
 *                                     and the model selector its run_start named, and its
 *                                     prompt tokens with their cache-read and pre-edit shares, and
 *                                     the run's spend (real cost then subscription-equivalent
 *                                     estimated spend, each named only when positive);
 *                                     a run whose run_end was truncated at the model's
 *                                     context ceiling names ` (cut off)`, a run whose pre-queue
 *                                     self-check reverted its whole change names
 *                                     ` (self-check reverted)`, and a run whose authoring burned
 *                                     past both thrash thresholds names ` (high friction)` — the
 *                                     same suffixes `tumwater history`'s result cell appends;
 *                                     a base id --role also takes its instances' runs
 *
 * Both views are bounded at 4,096 bytes: past that the output cuts at a line boundary and ends
 * `… (<k> more lines)`. Nothing here writes — no subcommand or flag changes a role's state.
 *
 * Exits 0 on success, 1 on a refusal (no team root, an unknown role, a missing or flag-shaped
 * value, a bad -n), and 2 with usage for an unknown subcommand or flag. */

import { snapshotForStatus } from "./status/status-data.js";
import type { MainCheckStatus } from "./status/status-main-check.js";
import type { StatusSnapshot } from "./status/status-types.js";
import { configStateForStatus } from "./status/status-polls.js";
import { runnerIds } from "./roles/runner-ids.js";
import { DIRECTOR_ROLE } from "./roles/roles.js";
import { readRunRows, type RunRow } from "./history/history-data.js";
import { clockHm, formatDate, humanAgo, humanSince, isDateInstant } from "./text/datetime.js";
import { queueEntryMergeLabel } from "./merge/merge-slot.js";
import { eventTypeLabel } from "./events/event-labels.js";
import { squash, stripTerminalControls, decimalSlipClause, parsePositiveInt } from "./text/text.js";
import { typoSuffix } from "./text/suggest.js";
import { plural, shortSpanPhrase } from "./text/phrases.js";
import { backlogHolds } from "./backlog/backlog-eligibility.js";
import { compactTokens, promptShareParenthetical, usd } from "./text/format.js";
import { bootstrapBadge, buildBadge, budgetBadge, mainCheckBadge, pauseBadge, quietBadge, runWindowBadge, wakeBadge } from "./ui/badges.js";
import { nextRunCell } from "./ui/status-render.js";
import { rolePhase, restingStreakSuffix } from "./ui/status-model.js";
import type { StatusRoleRow } from "./status/status-roles.js";

/** The team root, read ONLY from the environment — never from an argument or the cwd. */
const TEAM_ROOT = process.env.TUMWATER_TEAM_ROOT;

/** The byte cap every view stays within. */
const VIEW_MAX_BYTES = 4096;
/** The width a claimed title, a queued summary and a run's detail are squashed to. */
const TEXT_MAX = 100;
const RUNS_DEFAULT = 10;
const RUNS_MAX = 30;

const USAGE = [
  "usage: tumwater-team <status | runs [--role <id>] [-n <n>]>",
  "  status shows the team state (paused markers, a pending scheduled wake and a scheduled stop), the new-project bootstrap's progress while the hold is active, main's check (naming its first failing tests when red), the merge queue (each queued line names its whole-queue position, its wait and, while merging, the live merge stage), the backlog's ready/plans/bugs (and held) counts, each role's claim (with its pause state and how long it has held it) and each claim-less role's last outcome and how long ago, plus its next run while it waits one out",
  "  runs shows the newest runs (default 10, at most 30); --role keeps one role's runs and a base id's instances too, and each run names how long it took, the model selector its run_start named, and its prompt tokens with their cache-read and pre-edit shares (` · prompt <compact> tok` plus a parenthetical naming each share), its spend (` · $0.05` for real cost, ` · $0.42 est.` for subscription-equivalent spend, both in that order when both are positive, omitted when neither is), and a run whose run_end was truncated at the model's context ceiling names ` (cut off)`, a run whose pre-queue self-check reverted its whole change names ` (self-check reverted)`, and a run whose authoring burned past both thrash thresholds names ` (high friction)`",
  "  both only read; the team root comes from TUMWATER_TEAM_ROOT",
].join("\n");

/** Print one refusal line naming the failure and exit 1. */
function refuse(message: string): number {
  process.stderr.write(`tumwater-team: ${message}\n`);
  return 1;
}

/** A view's text: its lines joined with newlines, cut to VIEW_MAX_BYTES when it would pass it.
 * The cut keeps as many whole lines as fit beside a `… (<k> more lines)` line naming how many
 * were dropped. An empty view prints nothing. */
function boundedView(lines: readonly string[]): string {
  if (lines.length === 0) return "";
  const whole = `${lines.join("\n")}\n`;
  if (Buffer.byteLength(whole, "utf8") <= VIEW_MAX_BYTES) return whole;
  for (let keep = lines.length - 1; keep >= 0; keep--) {
    const marker = `… (${lines.length - keep} more lines)`;
    const cut = `${[...lines.slice(0, keep), marker].join("\n")}\n`;
    if (Buffer.byteLength(cut, "utf8") <= VIEW_MAX_BYTES) return cut;
  }
  return `… (${lines.length} more lines)\n`;
}

/** The last-outcome fragment for a claim-less row: `last: <label> <ago>` (the age omitted when
 * `lastRunEndedAt` is not a positive number — a corrupt stamp heals to 0, which every other
 * renderer reads as "never"), or null when the row carries no lastResult. The label goes
 * through the same displayText as a claim title, so a hand-edited state file cannot inject
 * terminal controls. A cut-off streak, a self-check reverted streak and a high-friction streak
 * at 2+ all win over the no-change streak, matching the status table's resting cell. */
function lastOutcomeText(
  row: { lastResult?: string; lastRunEndedAt?: number; cutOffStreak?: number; noChangeStreak?: number; revertedStreak?: number; frictionStreak?: number },
  now: number,
): string | null {
  if (!row.lastResult) return null;
  const label = displayText(eventTypeLabel(row.lastResult));
  const ended = row.lastRunEndedAt;
  const age = typeof ended === "number" && ended > 0 ? ` ${humanAgo(ended, now)}` : "";
  return `last: ${label}${age}${restingStreakSuffix(row)}`;
}

/** One line of display text: control characters stripped, then squashed to TEXT_MAX. */
function displayText(s: string): string {
  return squash(stripTerminalControls(s), TEXT_MAX);
}

/** One role line's tail after `<role> — <middle>`: the claim line when the row holds a claim
 * — its title through displayText (operator text crosses this view's terminal boundary like
 * every other free-text field here; status-model.ts's idleClaimText serves the status table's
 * own cell and does not strip), plus ` · claimed <ago>` when the hold carries a positive
 * stamp — else the claim-less last outcome with its age, else the bare middle. Both of
 * statusLines' row arms end their line here: the gate-held arm returns this tail as the whole
 * line, the claim-less plain arm may append its next-run suffix — a claim-holding role's line
 * ends at the claim, next-run suffix or no. */
function roleLineTail(row: StatusRoleRow, middle: string, now: number): string {
  if (row.claim) {
    const held = Number.isFinite(row.claim.at) && row.claim.at > 0
      ? ` · claimed ${humanAgo(row.claim.at, now)}`
      : "";
    return `${row.role} — ${middle} — ${displayText(row.claim.title)}${held}`;
  }
  const last = lastOutcomeText(row, now);
  return last ? `${row.role} — ${middle} — ${last}` : `${row.role} — ${middle}`;
}

/** The build fragment: the run's twin of `statusHeaderLine`'s build fragment (`buildBadge` is
 * the one home of the staleness, update-waiting and restart suffixes), with its leading `, `
 * stripped the same way `mainCheckText` strips `mainCheckBadge`'s ` · `. Empty when the snapshot
 * carries no build stamp (a stopped team, or an unstamped dist), so no separator is left behind. */
function buildText(build: StatusSnapshot["build"], now: number): string {
  return buildBadge(build, now).replace(/^, /, "");
}

/** The budget fragment: the team view's twin of the status header's budget badge, with its
 * leading ` · ` stripped the same way `buildText` strips `buildBadge`'s `, `. Empty when the
 * badge renders no fragment — it always renders one, so the fragment is unconditional. */
function budgetText(snap: StatusSnapshot, now: number): string {
  return budgetBadge(snap.budget, snap.chain, snap.subscriptionWindows, snap.subscriptionOnly, now).replace(/^ · /, "");
}

/** The backlog fragment: `<ready> ready · <plans> plans · <bugs> bugs` (plural'd with `plural`),
 * plus ` · <held> held` appended only when at least one entry is held — the exact wording the
 * dashboard's Backlog tile sub-line uses (`renderStats`). `ready` is the count of eligible entries
 * across both arrays. */
function backlogText(root: string): string {
  const holds = backlogHolds(root);
  const plans = holds.plans.length;
  const bugs = holds.bugs.length;
  let held = 0;
  for (const h of holds.plans) if (h !== null) held++;
  for (const h of holds.bugs) if (h !== null) held++;
  return `${plans + bugs - held} ready · ${plural(plans, "plan")} · ${plural(bugs, "bug")}` + (held > 0 ? ` · ${held} held` : "");
}

/** The main check's state and how long ago it was taken, or a note that none has run yet. A
 * red that carries `red.failingTests` names its first three failing tests (`a; b; c (+N more)`);
 * every other case renders byte-identically to before this suffix. The verdict, covered sha,
 * age, next-due, tip-advanced and cleared wording come from `mainCheckBadge` — the same string
 * `tumwater status` shows for the same snapshot. */
function mainCheckText(check: MainCheckStatus | undefined, now: number): string {
  if (!check) return "main check not run yet";
  const badge = mainCheckBadge(check, now).replace(/^ · /, "");
  if (check.status !== "failed") return badge;
  const failing = (check.red?.failingTests ?? []).filter((t) => t.trim().length > 0);
  if (failing.length === 0) return badge;
  const shown = failing.slice(0, 3).map((t) => displayText(t));
  const more = failing.length - shown.length;
  return `${badge} · failing: ${shown.join("; ")}${more > 0 ? ` (+${more} more)` : ""}`;
}

/** The status view: the header, one `<id> — <state> — <claim>` line per role in runner order (the
 * claim field only when the role holds one (naming how long it has held it, beside the
 * claim-less last outcome and its age when the row carries one), then one `queued <i>/<n>:`
 * line per queued merge, naming its wait and, while
 * the merge marker holds the change, the live merge stage. The
 * header names a paused team (`pauseBadge` when it renders a fragment, else a bare ` · paused`
 * for an indefinite pause with no reason), a pending scheduled wake (`wakeBadge`), a scheduled
 * stop (`runWindowBadge`) and a configured quiet-hours window (`quietBadge`) and, while a stamped
 * harness runs, the running build (`buildText`) between the team state and the main check, and
 * a non-running role whose runner is paused reads `paused` instead of `idle`. The header ends
 * with the merge queue and the backlog's ready/plans/bugs (and held) counts, the same wording
 * the dashboard's Backlog tile sub-line uses. */
function statusLines(root: string, now: number): string[] {
  const snap = snapshotForStatus(root, undefined, now);
  // The reason is operator text (or a hand-edited marker), so it crosses this view's terminal
  // boundary like every other free-text field here: strip control bytes before the badge
  // quotes it, or an OSC/CSI sequence reaches a run's tool output. Stripping first also lets
  // an all-control reason fall through to the bare paused marker.
  const reason = snap.pauseReason === undefined ? undefined : stripTerminalControls(snap.pauseReason);
  const pause = snap.paused ? pauseBadge(snap.pausedUntil, now, reason) || " · paused" : "";
  const wake = wakeBadge(snap.scheduledWake, now);
  const stop = runWindowBadge(snap.runStopsAt, now);
  const quiet = quietBadge(snap.quietHours, snap.inQuietHours);
  const build = buildText(snap.build, now);
  const budget = budgetText(snap, now);
  // The bootstrap fragment carries its own leading ` · ` and returns "" when inactive, so it
  // drops cleanly beside the build fragment exactly like the build one.
  const bootstrap = bootstrapBadge(snap.bootstrap);
  const header = `team: ${snap.running ? "running" : "stopped"}${pause}${wake}${stop}${quiet}${build ? ` · ${build}` : ""}${budget ? ` · ${budget}` : ""}${bootstrap} · ${mainCheckText(snap.mainCheck, now)} · merge queue: ${snap.mergeQueue.depth} · backlog: ${backlogText(root)}`;
  const roles = snap.roles.map((row) => {
    // The director is exempt from the team pause (the scheduler's gates drop it): its state
    // cell keys on the per-role marker alone, mirroring roleRowCells' paused flag.
    const state = row.running
      ? "running"
      : (row.role !== DIRECTOR_ROLE && snap.paused) || snap.pausedRunners.includes(row.role)
        ? "paused"
        : "idle";
    // An idle role whose team is running may still be held by a gate (cap, quiet hours,
    // budget, disk, maintenance): name it in the state cell, keeping every other label
    // (running/paused/stopped/idle and non-gate phases) byte-for-byte. A held row keeps its
    // claim field or last outcome but drops the next-run suffix — a gate blocking the next
    // start makes a sleeping countdown misleading.
    if (state === "idle" && snap.running) {
      const hold = rolePhase(
        row,
        true,
        undefined,
        snap.budgetPausedRoles.includes(row.role),
        null,
        false,
        null,
        snap.capPaused.includes(row.role),
        snap.roleQuietPaused?.[row.role],
        snap.disk?.held === true,
        false,
        snap.maintenanceQuota.held.includes(row.role)
          ? `waiting: maintenance allowance used ${snap.maintenanceQuota.used}/${snap.maintenanceQuota.allowance}`
          : undefined,
      );
      if (
        hold === "waiting: daily cap spent" ||
        hold.startsWith("quiet until ") ||
        hold === "waiting: budget spent" ||
        hold === "waiting: low disk" ||
        hold.startsWith("waiting: maintenance allowance used ")
      ) {
        return roleLineTail(row, hold, now);
      }
    }
    const line = roleLineTail(row, state, now);
    // A claim-holding role's line ends at the claim: the next-run suffix belongs to the
    // claim-less arms only (the gate-held arm returned above before reaching here).
    if (state === "idle" && !row.claim) {
      const next = nextRunCell(row, state, now, snap.running);
      if (next !== "-" && next !== "now") return `${line} · next run: ${next}`;
    }
    return line;
  });
  const entries = snap.mergeQueue.entries ?? [];
  const queued = entries.map((e, i) => {
    let line = `queued ${i + 1}/${entries.length}: ${e.role} — ${displayText(e.summary)}`;
    if (typeof e.enqueuedAt === "number" && Number.isFinite(e.enqueuedAt)) line += ` · waiting ${humanSince(e.enqueuedAt, now)}`;
    const mergeLabel = queueEntryMergeLabel(e.sha, snap.mergeQueue.inFlight, now);
    if (mergeLabel) line += ` · ${mergeLabel}`;
    return line;
  });
  return [header, ...roles, ...queued];
}

/** The prompt-token fragment for a run line: ` · prompt <compactTokens(n)> tok` plus the
 * promptShareParenthetical clause naming the cache-read and pre-edit shares (each clamped to
 * the prompt total), joined with ` · ` in cache-then-pre-edit order. Empty when the row
 * carries no positive prompt total, so an old or prompt-free run's line stays byte-identical. */
function promptFragment(row: RunRow): string {
  const promptTokens = row.promptTokens ?? 0;
  if (promptTokens <= 0) return "";
  const parenthetical = promptShareParenthetical(
    promptTokens,
    row.cacheReadTokens ?? 0,
    row.preEditPromptTokens ?? 0,
  );
  return ` · prompt ${compactTokens(promptTokens)} tok${parenthetical}`;
}

/** The spend fragment for a run line: ` · <usd(costUsd)>` then ` · <usd(notionalCostUsd)> est.`,
 * real-then-estimated order, each piece included only when positive, and empty when both
 * are zero or absent. Returns a leading ` · ` so it slots after the prompt/detail clause. */
function spendFragment(row: RunRow): string {
  const pieces: string[] = [];
  if (row.costUsd > 0) pieces.push(usd(row.costUsd));
  if ((row.notionalCostUsd ?? 0) > 0) pieces.push(`${usd(row.notionalCostUsd!)} est.`);
  return pieces.length > 0 ? ` · ${pieces.join(" · ")}` : "";
}

/** One run's line: its local `YYYY-MM-DD HH:MM`, the role, `#<run>`, the result, the model
 * selector the run's run_start named (omitted when the start is not in the scanned log, when
 * it carried no model, or when the selector renders empty after strip/squash), the paired
 * run_start-to-run_end duration (omitted when the run's start is not in the scanned log),
 * the ` (cut off)` suffix on a run whose run_end was truncated at the model's context
 * ceiling (omitted otherwise), the ` (self-check reverted)` suffix on a run whose run_end
 * was reverted by the pre-queue self-check (omitted otherwise), the ` (high friction)` suffix
 * on a run whose authoring burned past both thrash thresholds (omitted otherwise), the
 * prompt-token fragment (omitted when the row carries no positive prompt total), the spend
 * fragment (omitted when neither cost nor notional cost is positive), and the detail squashed
 * to TEXT_MAX.
 * The model rides the same control-strip and TEXT_MAX squash as the detail. */
function runLine(row: RunRow): string {
  // A corrupt `ts` — finite but past Date's ±8.64e15 range, the JSON `1e16` a hand edit
  // leaves — reads the em dash: clockHm guards itself, but the date half has no guard.
  const when = isDateInstant(row.ts)
    ? `${formatDate(new Date(row.ts))} ${clockHm(row.ts)}`
    : "—";
  const modelText = row.model ? displayText(row.model) : "";
  const model = modelText ? ` · ${modelText}` : "";
  const span = row.durationMs === null ? "" : ` · ${shortSpanPhrase(row.durationMs)}`;
  const cutOff = row.cutOff === true ? " (cut off)" : "";
  const reverted = row.selfCheckReverted === true ? " (self-check reverted)" : "";
  const highFriction = row.highFriction === true ? " (high friction)" : "";
  const prompt = promptFragment(row);
  const spend = spendFragment(row);
  return `${when} ${row.role} #${row.run} ${row.result}${cutOff}${reverted}${highFriction}${model}${span}${prompt}${spend} — ${displayText(row.detail)}`;
}

/** The status subcommand: the team's live state, read through the snapshot `tumwater status`
 * uses. */
function cmdStatus(root: string, args: string[]): number {
  if (args.length > 0) return usageError();
  process.stdout.write(boundedView(statusLines(root, Date.now())));
  return 0;
}

/** The runs subcommand: `--role <id>` keeps one role's runs and `-n <n>` sets how many show.
 * Any other flag is a usage error; a bad value refuses. A missing value and a flag-shaped
 * value both refuse with the flag's own line rather than the bare usage text, so a slipped
 * `--role --json` names what is missing, not the whole usage list. A role id never starts
 * with `-`, so `--role -n` is a slipped flag rather than an id; `-n -5` is a malformed count
 * and keeps `-n takes a whole number`. */
function cmdRuns(root: string, args: string[]): number {
  let role: string | null = null;
  let limit = RUNS_DEFAULT;
  const seen = new Set<string>();
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    const value = args[i + 1];
    if (flag !== "--role" && flag !== "-n") return usageError();
    if (seen.has(flag)) return refuse(`${flag} may only be given once`);
    seen.add(flag);
    if (value === undefined) {
      return refuse(`${flag} needs a value`);
    }
    // A `--` token is a slipped flag, never a value. A role id never starts with `-`, so a
    // single-dash token in --role's slot is a rival flag too; a single-dash token in -n's slot
    // is a malformed count (`-5`), so it falls through to the count's own refusal rather than
    // claiming the operator gave no value.
    if (value.startsWith("-") && (flag === "--role" || value.startsWith("--"))) {
      const why = value.startsWith("--") ? "is a flag, not a value" : "is not a value";
      return refuse(`${flag} needs a value (the next token ${JSON.stringify(value)} ${why})`);
    }
    if (flag === "--role") {
      role = value;
    } else {
      // The project's one count rule (parsePositiveInt's plain-decimal shape, the same
      // parsePositiveInt every CLI count flag reads through) so team-cli refuses the slips
      // everywhere else refuses them — a signed, hex, exponent, zero-padded or past-exact
      // count — and decimalSlipClause appends the one clause naming what to retype, after the
      // pinned refusal prefix (append-only; the prefix and its value echo keep their wording).
      const parsed = parsePositiveInt(value);
      if (parsed === null)
        return refuse(`-n takes a whole number, not ${value}${decimalSlipClause(value, "positive")}`);
      limit = parsed;
    }
  }
  if (limit < 1 || limit > RUNS_MAX) return refuse(`-n must be from 1 to ${RUNS_MAX}, not ${limit}`);
  const knownIds = runnerIds(configStateForStatus(root).config);
  if (role !== null && !knownIds.includes(role)) {
    return refuse(`no role named ${role} on this team${typoSuffix(role, knownIds)}`);
  }
  const rows = readRunRows(root, limit, role === null ? null : { withInstances: [role] });
  process.stdout.write(boundedView(rows.map(runLine)));
  return 0;
}

/** Usage to stderr with exit 2 — an unknown subcommand, or a flag a subcommand does not take. */
function usageError(): number {
  process.stderr.write(`${USAGE}\n`);
  return 2;
}

function main(): number {
  const args = process.argv.slice(2);
  const [command, ...rest] = args;
  if (command !== "status" && command !== "runs") return usageError();
  if (TEAM_ROOT === undefined || TEAM_ROOT === "") {
    return refuse("no team root (TUMWATER_TEAM_ROOT is unset)");
  }
  return command === "status" ? cmdStatus(TEAM_ROOT, rest) : cmdRuns(TEAM_ROOT, rest);
}

process.exitCode = main();
