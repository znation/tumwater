import type { TestCounts } from "../build/build-check-counts.js";
import { buildStampPhrase } from "../build/build-info.js";
import { utilizationPct, windowLabel, type SubscriptionWindowBlock } from "../agent/subscription-account.js";
import type { StatusSnapshot } from "../status/status-types.js";
import { MODEL_TIERS } from "../config/config-schema.js";
import { budgetGate, budgetReached, fallbackTierEntries, type BudgetGate } from "../budget/budget.js";
import { fallbackDisplayPair } from "../config/config-views.js";
import { quietWindowEnd } from "../scheduling/quiet-hours.js";
import { clockHm, humanAgo, humanSince, humanUntil } from "../text/datetime.js";
import { commitsBehindPhrase, pauseReasonSuffix, plural, restartHoldPhrase, restartHoldStagePhrase } from "../text/phrases.js";
import { formatGB, shortCiId, shortSha, usd, usdCap } from "../text/format.js";

/** The status header's BADGE fragments, phrased once for both observer surfaces: the terminal
 * table (status-render.ts's renderStatus header) and the JSON/GUI payload
 * (status-payload.ts's preformatted badge fields). Split from status-model.ts, which keeps the
 * per-role display model (phase, rows, token metrics) — the badges are header-scale team
 * facts (build, main check, budget, merge queue, timed pause) rather than per-role state, and
 * their one-home rule ("the page cannot re-derive and drift from these strings") is easier to
 * see when the module is exactly the badges. The duration phrasing they share (humanSeconds)
 * lives in datetime.ts — core modules need it too, so it sits below the ui layer. */

/** The header's build fragment: which commit the running harness was compiled from and, when
 * main's build inputs have moved past it, how far — the team is then executing code main no
 * longer describes (auto-restart lands the new build; off, restart `tumwater run` by hand).
 * A stale build also says what auto-restart is doing about it: a cooldown-deferred restart
 * (the reason literally opens with "cooldown until …") scopes the wait to the redeploy — the
 * team keeps running the stale build, so the badge reads "work continues" and keeps the
 * deadline; a pending restart HOLDS new runs, says which step it waits on and for how long
 * (restartHoldText), and resolves itself; `restart BLOCKED` never will until main moves. Telling
 * them apart at a glance is the whole point (see BuildStatus.restartBlocked). A build that is
 * current against the newest commit that passed main's check, while main's tip has moved its code
 * on, says the update waits for that check (BuildStatus.waitingForCheck) — otherwise nothing
 * tells the operator why the team stays on an old build. Empty when the dist carries no stamp.
 * Shared by the status header and the GUI's. A build compiled from a published npm release leads
 * with that version and keeps the commit in a parenthetical — `, version 0.8.1 (build a1b2c3d4)` —
 * so an operator running an installed release reads the version they installed and a bug report can
 * still quote the commit; `buildStampPhrase` (build-info.ts) is the one home of that lead and keeps
 * `buildLabel`'s rule about which half leads it (INV-A8). A checkout build keeps leading with
 * the commit. Every suffix follows the lead unchanged, so the dashboard tooltip, which strips
 * it, carries them either way. */
export function buildBadge(build: StatusSnapshot["build"], now = Date.now()): string {
  if (!build) return "";
  const waiting = build.waitingForCheck;
  let stale = "";
  if (build.stale) {
    stale = ` — update available (${commitsBehindPhrase(build.aheadCommits)})`;
  } else if (waiting) {
    stale = ` — update waiting: main is ${plural(waiting.aheadCommits, "commit")} ahead at ` +
      `${shortSha(waiting.head)}, and no newer commit has passed main's check yet`;
  }
  let restart = "";
  if (build.restartBlocked) {
    restart = build.restartBlocked.startsWith("cooldown until ")
      ? ` — restarts after cooldown; work continues (${build.restartBlocked})`
      : `; restart blocked: ${build.restartBlocked}`;
  } else if (build.restartPending) {
    restart = ` — ${restartHoldText(build, now) ?? "restart pending"}`;
  }
  return `, ${buildStampPhrase(build)}${stale}${restart}`;
}

/** A self-redeploy's hold as one sentence — `holding new runs: checking main 21b55874 before
 * restarting (5m)`, the parenthetical how long the hold has been in that step — or null when no
 * hold is published (BuildStatus.restartHold; an older orchestrator, or a pending restart that
 * is not holding because auto-restart is off). The build badge carries it, and the payload ships
 * it to the GUI sidebar's hold row, so the two cannot drift. Without it a team held behind a
 * 5–15 minute check of main showed every role idle beside "restarts when idle" (2026-10-30). */
export function restartHoldText(build: StatusSnapshot["build"], now: number): string | null {
  const hold = build?.restartPending ? build.restartHold : undefined;
  if (!hold) return null;
  return restartHoldPhrase(hold.stage, build?.checkedHead, hold.runs, humanSince(hold.since, now));
}

/** An idle role's state cell while a self-redeploy holds new runs: `waiting: update — checking
 * main 21b55874`. No elapsed time — the header badge carries it — so the cell does not tick
 * while nothing about the role changes. Undefined when no hold is published. */
export function restartHoldRolePhase(build: StatusSnapshot["build"]): string | undefined {
  const hold = build?.restartPending ? build.restartHold : undefined;
  if (!hold) return undefined;
  return `waiting: update — ${restartHoldStagePhrase(hold.stage, build?.checkedHead, hold.runs)}`;
}

/** The counts fragment of main's check, phrased once for every surface that renders it:
 * `2429/2430`, appending a parenthetical for each non-passing count the block carries —
 * `(2 failed · 1 skipped)` — so a skip or failure is never silently folded into the pass
 * ratio (a fully green `2429/2430` with one skip must not read like one failure). Empty
 * when the block carries no counts. mainCheckBadge and the JSON payload's mainCounts field
 * (status-payload.ts) are the readers; the GUI sidebar renders this fragment verbatim
 * instead of re-deriving it, which is the drift this one-home rule exists to prevent. */
export function mainCountsFragment(counts: TestCounts | undefined): string {
  if (!counts) return "";
  const notes: string[] = [];
  if (counts.fail > 0) notes.push(`${counts.fail} failed`);
  if (counts.skipped > 0) notes.push(`${counts.skipped} skipped`);
  return `${counts.pass}/${counts.tests}${notes.length > 0 ? ` (${notes.join(" · ")})` : ""}`;
}

/** One home for the main-check status → display mapping the observer surfaces share:
 * passed→green (check glyph), failed→red (fail glyph), and a skipped/unverified check reads
 * its raw status word with `fallbackTone` for color — callers pick the tone their palette
 * uses (`tumwater status` header renders yellow, the GUI sidebar amber). The verdict word
 * never reads green for an unverified tree. Readers: mainCheckBadge (below) and the header
 * badge tone in status-render.ts. The GUI sidebar's status row (gui-client-team.ts) ships
 * its own copy of the mapping — it is browser-side JS spliced into gui-client.ts and cannot
 * import this module; its three-line ternary block is deliberately left as is. */
export function mainCheckVerdict(
  status: string,
  fallbackTone: string = status,
): { word: string; tone: string; glyph: string } {
  const passed = status === "passed";
  const failed = status === "failed";
  return {
    word: passed ? "green" : failed ? "red" : status,
    tone: passed ? "green" : failed ? "red" : fallbackTone,
    glyph: passed ? "check" : failed ? "fail" : "info",
  };
}

/** Main's newest merge-scope check as a header badge (PLANS.md "Retire the README freshness
 * stamp"; Hourly full check part 4/4): ` · full check green at aaaaaaaa, 23m ago · next in
 * 37m` — how fresh main's newest full verdict is and when the next is due, so the header stops
 * implying the newest commit was fully checked. The verdict maps passed→green, failed→red;
 * anything else (a skipped scope check) renders its raw word — an unverified tree must not
 * read green — with no age or due (it produced no verdict). A red that cleared while its one
 * confirming full run is still settling renders ` · cleared at aaaaaaaa · full check
 * running` instead of a verdict. The counts fragment (mainCountsFragment) is shipped
 * separately (status-payload.ts's mainCounts); it no longer rides the badge so the age and
 * due can read. Empty when the snapshot carries no check (none has run yet), so a quiet
 * header stays byte-identical to a pre-check team. */
export function mainCheckBadge(mainCheck: StatusSnapshot["mainCheck"], now = Date.now()): string {
  if (!mainCheck) return "";
  // A cleared red whose confirming full run has not settled: no full verdict names the head —
  // say who cleared and that the full check is running (part 3b/4's clearing leaves the hour's
  // anchor and the redeploy target to the confirming run, so the badge implies no checked head).
  if (mainCheck.cleared) {
    const clearedSha = mainCheck.sha ? shortSha(mainCheck.sha) : "";
    return ` · cleared at ${clearedSha} · full check running`;
  }
  // A green verdict taken on a head main has since moved past is no longer a statement about
  // current main: keep the (green) verdict word — the verdict WAS green on that head, and the
  // header tone keys off it — but append the staleness the entry named (BUGS.md 2026-11-11) so
  // a stale green is not mistaken for a verified tip. The covered sha and age stay, so the
  // operator sees exactly which commit it covered and how old. A suffix (not a word swap) keeps
  // every surface that asserts the verdict word byte-compatible. A red never carries the mark
  // (the poll sets it only for a passed verdict): a red is already flagged by color and the
  // watch rechecks it on the next head, so the staleness there is the expected state.
  const verdict = mainCheckVerdict(mainCheck.status).word;
  const sha = mainCheck.sha ? ` at ${shortSha(mainCheck.sha)}` : "";
  const when = typeof mainCheck.checkedAt === "number" ? `, ${humanAgo(mainCheck.checkedAt, now)}` : "";
  let next = "";
  if (typeof mainCheck.nextDueAt === "number") {
    next =
      mainCheck.nextDueAt <= now ? " · due now" : ` · next in ${humanUntil(mainCheck.nextDueAt, now)}`;
  }
  // The staleness the entry named, last: a green whose covered head main has since moved past
  // (the poll sets tipAdvanced only for a passed verdict — see MainCheckStatus). The verdict
  // word and tone are unchanged; this suffix is what stops a stale green reading as a current
  // one. A red never carries it (a red is already flagged by color and rechecked on each new
  // head, so staleness there is the expected state — and red-surface assertions anchor at the
  // end, so the mark stays out of the red path entirely).
  const tipAdvanced = mainCheck.tipAdvanced && mainCheck.status === "passed" ? " · tip advanced" : "";
  return ` · full check ${verdict}${sha}${when}${next}${tipAdvanced}`;
}

/** The team's current budget-gate state, derived from a snapshot's budget block — the header
 * badge's default-tier story (part 5c/8): the badge names the team's bulk fallback, so it
 * reads the `default` tier's verdict alone (the per-tier pause lives on the role rows, via
 * status-data.ts's budgetPausedRoles). */
function teamBudgetGate(budget: StatusSnapshot["budget"]): BudgetGate {
  return budgetGate(budgetReached(budget), { default: budget.fallback !== null, strong: budget.fallback !== null }, false);
}

/** The new-project bootstrap's progress fragment (plans/work-ratio.md, part 2/2):
 * ` · bootstrap: 2/5 plans done` while the hold is active. Empty when no bootstrap is
 * configured or it has latched complete, so a normal project's header is byte-identical. */
export function bootstrapBadge(bootstrap: StatusSnapshot["bootstrap"]): string {
  if (!bootstrap) return "";
  return ` · bootstrap: ${bootstrap.plansDone}/${bootstrap.untilPlansDone} plans done`;
}

/** One window status as its badge word when no utilization was reported. */
function windowStatusWord(status: string): string {
  if (status === "allowed_warning") return "near limit";
  if (status === "rejected") return "limited";
  return status === "reset" ? "reset" : "ok";
}

/** How far off a window's reset is, two units wide: `4h 12m`, `5d 3h`, `37m`. A clock time
 * alone cannot tell a 7d window resetting Monday from one resetting tonight. */
function untilReset(resetsAt: number, now: number): string {
  const minutes = Math.floor((resetsAt - now) / 60_000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/** The subscription usage-window fragment (plans/agent-backends.md §8, plans/codex-backend.md
 * part 3b/9): `· Codex 5h · 64% · resets in 4h 12m` (`resets now` once the deadline is under a
 * minute away), with the status word when no `utilization` was reported and an `overage`
 * marker while the account spends into overage; a reset reading names no reset. Reads the
 * most-constrained block (`blocks[0]`, already most-constrained-first), rendering under that
 * backend's own display label. A rejected window says only that it is limited and when it
 * resets: nothing holds or moves a seam on it (Subtract part 5u/6), so the badge makes no
 * claim about jobs waiting. The one home of the string, so the status header and the payload's
 * preformatted badge cannot drift. */
function subscriptionWindowBadge(blocks: SubscriptionWindowBlock[], now: number): string {
  const block = blocks[0]!;
  const w = block.primary;
  // A subscription that has reported no window yet names itself rather than reading as n/a.
  if (!w) return ` · ${block.label} · usage not reported yet`;
  const parts = [`${block.label} ${windowLabel(w.type)}`];
  parts.push(typeof w.utilization === "number" ? `${utilizationPct(w.utilization)}%` : windowStatusWord(w.status));
  if (w.isUsingOverage === true) parts.push("overage");
  if (w.status !== "reset" && typeof w.resetsAt === "number") {
    parts.push(w.resetsAt - now < 60_000 ? "resets now" : `resets in ${untilReset(w.resetsAt, now)}`);
  }
  return ` · ${parts.join(" · ")}`;
}

/** The window fragment's tone, for the header badge: a rejected window is red, an
 * allowed_warning amber, anything else no tone. Reads the most-constrained block
 * (`blocks[0]`), so a multi-backend team's tone follows its tightest window. */
export function subscriptionWindowTone(blocks: SubscriptionWindowBlock[] | undefined): "red" | "yellow" | undefined {
  if (!blocks || blocks.length === 0) return undefined;
  const status = blocks[0]!.primary?.status;
  if (status === "rejected") return "red";
  if (status === "allowed_warning") return "yellow";
  return undefined;
}

/** The tiers' fallback steps as badge text, ` · `-joined without a leading separator:
 * `default → DeepSeek-V4-Flash $3.10/$5 until 17:40`, one fragment per tier in MODEL_TIERS
 * order. A tier the model check moved says so — `default → omlx/qwen (model check)` — since it
 * sits in the budget badge but has nothing to do with spend. Empty when the block is absent or
 * empty. */
export function chainFragments(chain: StatusSnapshot["chain"]): string {
  const out: string[] = [];
  for (const tier of MODEL_TIERS) {
    const t = chain?.[tier];
    if (!t) continue;
    const money = t.spentUsd !== undefined && t.capUsd !== undefined ? ` ${usd(t.spentUsd)}/${usdCap(t.capUsd)}` : "";
    const until = t.returnsAt !== undefined ? ` until ${clockHm(t.returnsAt)}` : "";
    const check = t.reason === "model-check" ? " (model check)" : "";
    out.push(`${tier} → ${t.pair}${money}${until}${check}`);
  }
  return out.join(" · ");
}

/** The chain block as a header fragment: ` · ` plus chainFragments, empty without a chain. */
export function chainBadge(chain: StatusSnapshot["chain"]): string {
  const text = chainFragments(chain);
  return text ? ` · ${text}` : "";
}

/** The header's daily-cost-budget fragment, standing in every cap state (the badge is also
 * the affordance for editing the cap, so a disabled team needs it too): `· budget: n/a`
 * for a team whose models are all free (spend can never accumulate against a cap that
 * cannot be reached — and no priced model means no daily spend to count, hence no "today"
 * — checked first, in every cap state), `· budget: $X.XX/$Y today` while enabled with
 * priced models, and `· budget: $X today · no cap` when disabled. One
 * home for the rule — renderStatus renders it in the status header and status-payload.ts
 * ships its output preformatted as `budgetBadge`, so the GUI page cannot drift from this
 * string.
 * While a burn-rate forecast stands (the snapshot's `capHitAt`, budget.ts's projectCapHit —
 * null exactly when no forecast may be stated), the enabled reading appends
 * `· ~cap at HH:MM`: when the cap falls today at today's burn, wall-clock local, hours and
 * minutes only (formatTime's seconds are noise for a forecast). The `~` marks it a forecast —
 * the rate is linear over the whole day, so quiet hours make the morning figure pessimistic
 * about the remaining day. The null test is the whole condition: projectCapHit returns null
 * exactly when the gate is no longer open, so no gate check is needed here, and every
 * no-forecast state stays byte-identical to the pre-projection badge. The `no cap` branch
 * needs no forecast slot: a disabled cap never carries a capHitAt (projectCapHit returns null
 * for capUsd <= 0), and the fallback fragment only stands once the cap IS reached — the one
 * state where the forecast is itself null — so the fragments can never compete for the line.
 * The subscription windows (`windows`, the snapshot's `subscriptionWindows`) join the badge as
 * the most-constrained block's fragment; on a team whose every seam is free (`only`) and that
 * has a window block, the window stands IN PLACE of the spend — a subscription has no priced
 * spend for a dollar figure (or `n/a`) to report, and "n/a" would read as if usage were
 * unlimited. An all-free team without a window block keeps ` · budget: n/a`. */
export function budgetBadge(
  budget: StatusSnapshot["budget"],
  chain?: StatusSnapshot["chain"],
  windows?: SubscriptionWindowBlock[],
  only = false,
  now = Date.now(),
): string {
  const blocks = windows && windows.length > 0 ? windows : undefined;
  const window = (blocks ? subscriptionWindowBadge(blocks, now) : "") + chainBadge(chain);
  if (only && blocks) return window;
  if (budget.free) return ` · budget: n/a${window}`;
  // Only while the fallback is actually carrying the team (plans/fallback-model.md): the cap
  // is spent, so the dollar figure alone would read like a stopped team. Naming the model
  // answers the operator's next question — what is it running on now? Its cost is n/a by
  // construction (the gate engages nothing else), so no second figure is shown. When the
  // snapshot carries the per-tier map (tiers, part 7b/8 — non-null exactly when the tiers
  // resolve to two or more distinct pairs), list each tier's pair instead, borrowed ones
  // marked, so a strong-tier borrow is visible at a glance; a tier-free snapshot keeps the
  // single-pair text byte-identical to the pre-tier badge. Off-gate the badge is byte-
  // identical to before either way.
  const tierEntries = fallbackTierEntries(budget.tiers);
  // The label when the engaged pair names neither half: pi's own default.
  const backendDefault = "pi default";
  let fallback = "";
  if (teamBudgetGate(budget) === "fallback") {
    fallback =
      tierEntries.length >= 2
        ? ` · over-cap model: ${tierEntries.join(", ")} (cost n/a)`
        : ` · over-cap model: ${fallbackDisplayPair(budget.fallback, backendDefault)} (cost n/a)`;
  }
  const forecast =
    budget.capHitAt !== null
      ? ` · ~cap at ${clockHm(budget.capHitAt)}`
      : "";
  if (budget.capUsd > 0)
    return ` · budget: ${usd(budget.spentUsd)}/${usdCap(budget.capUsd)} today${forecast}${fallback}${window}`;
  return ` · budget: ${usd(budget.spentUsd)} today · no cap${window}`;
}

/** The header's merge queue fragment (plans/merge-queue.md 4/5): `· merge queue: N` while any
 * merge is queued or in flight, empty when the queue is idle — so an idle team keeps
 * every existing header byte intact. One home for the rule, like buildBadge and budgetBadge:
 * renderStatus renders it in the status header and status-payload.ts ships its output
 * preformatted, so the GUI page cannot drift from this string. */
export function mergeBadge(mergeQueue: { depth: number }): string {
  return mergeQueue.depth > 0 ? ` · merge queue: ${mergeQueue.depth}` : "";
}

/** The header's backlog fragment: `· backlog: <ready> ready · <plans> plans · <bugs> bugs`,
 * with ` · <held> held` appended only when at least one entry is held — the exact wording and
 * order the dashboard's Backlog tile sub-line and `tumwater-team status`'s `backlogText` use.
 * `ready` is the count of eligible entries across both arrays. Empty when the backlog holds no
 * planned/open entries at all, so a quiet root keeps every existing header byte intact. */
export function backlogBadge(counts: { plans: number; bugs: number; held: number }): string {
  if (counts.plans + counts.bugs === 0) return "";
  return ` · backlog: ${counts.plans + counts.bugs - counts.held} ready · ${plural(counts.plans, "plan")} · ${plural(counts.bugs, "bug")}` + (counts.held > 0 ? ` · ${counts.held} held` : "");
}

/** The ci parity badge — the status header's always-visible twin of the `ci parity` doctor
 * row: the answer to "has the full suite covered main's tip?" at a glance, without running
 * doctor. `current` reads `CI: covered <sha> <age> ago` beside the main check so a green main
 * names the expensive verification behind it and how long ago it ran; `stale` (main or the
 * lock moved since) names the covered sha and its age; `failed` names where the last full
 * suite failed. Empty when there is no parity record — a repo the ci role has never run — so
 * the header stays byte-identical. The `current` decision is parityIsCurrent's (through the
 * snapshot's ciParityForPoll), the same predicate the ci prompt block and the doctor row use,
 * so the badge can never disagree with them. humanAgo gives the shared past-direction phrase;
 * shortSha shortens the covered tip the same way the main-check badge shortens main's. */
export function ciParityBadge(parity: StatusSnapshot["ciParity"], now: number): string {
  if (!parity) return "";
  const sha = shortSha(parity.covered);
  const age = humanAgo(parity.lastRunAt, now);
  // The label is the `CI` acronym, not a title-cased `Ci`: the browser sidebar's badgeLabel
  // upcases only its first character, so a lowercase `ci:` there would render as `Ci: …`.
  if (parity.state === "current") return ` · CI: covered ${sha} ${age}`;
  if (parity.state === "failed") return ` · CI: failed at ${sha} ${age}`;
  return ` · CI: stale — covered ${sha} ${age}`;
}

/** The one state→tone map for the ci parity badge, shared by the CLI header and the
 * browser sidebar row so a `current` badge is green, `failed` red, `stale` blue, and an
 * absent one renders with no tone (and, per the badge, no text at all). */
export function ciParityTone(parity: StatusSnapshot["ciParity"]): "green" | "red" | "blue" | undefined {
  if (!parity) return undefined;
  if (parity.state === "current") return "green";
  if (parity.state === "failed") return "red";
  return "blue";
}

/** The remote-CI badge — the status header's glance surface for the hosted CI's verdict on
 * what was pushed (plans/remote-ci.md "Surfaces"), riding right beside the ci parity badge:
 * the answer to "is GitHub's CI green on the pushed main?" without opening doctor. `passed`,
 * `failed` and `pending` name the pushed sha (seven chars, the block's own convention) and the
 * record's age; `pending` is the in-flight state, not a failure. Empty without a record (a
 * repo whose ci role has never recorded one) or for an `unavailable` record (no GitHub
 * remote, `gh` missing — the doctor `remote CI` row is that state's surface), so a header
 * without a remote verdict stays byte-identical. humanAgo gives the shared past-direction
 * phrase the parity badge uses. */
export function remoteCiBadge(remote: StatusSnapshot["remoteCi"], now: number): string {
  if (!remote || remote.result === "unavailable") return "";
  const sha = shortCiId(remote.sha ?? "");
  const age = humanAgo(remote.checkedAt, now);
  if (remote.result === "passed") return ` · github: passed at ${sha} ${age}`;
  if (remote.result === "failed") return ` · github: failed at ${sha} ${age}`;
  return ` · github: running at ${sha} ${age}`;
}

/** The one result→tone map for the remote-CI badge, shared by the CLI header and the
 * browser sidebar row so a `passed` badge is green, `failed` red, `pending` (in flight)
 * blue, and an absent or `unavailable` one renders with no tone (and, per the badge, no
 * text at all — the row simply does not render). */
export function remoteCiTone(remote: StatusSnapshot["remoteCi"]): "green" | "red" | "blue" | undefined {
  if (!remote || remote.result === "unavailable") return undefined;
  if (remote.result === "passed") return "green";
  if (remote.result === "failed") return "red";
  return "blue";
}

/** The qa coverage badge — the status header's always-visible twin of the `qa coverage` doctor
 * row: the answer to "is the qa observer still recording flow exercises?" at a glance, without
 * running doctor. `fresh` names the newest exercised flow and its age; `stale` (no flow exercised
 * in over three days) reads the same way so the change in state is visible in the word, not the
 * shape. Empty when no ledger exists — a project that never ran qa — so the header stays
 * byte-identical. The stale decision is `qaCoverageStalled`'s (through the snapshot's
 * qaCoverageForPoll), the same predicate the doctor row reads, so the badge and the row can never
 * disagree. humanAgo gives the shared past-direction phrase the parity badges use. */
export function qaBadge(coverage: StatusSnapshot["qaCoverage"], now: number): string {
  if (!coverage) return "";
  const age = humanAgo(coverage.lastRunAt, now);
  // The label is the `QA` acronym, not a title-cased `Qa`: the browser sidebar's badgeLabel
  // upcases only its first character, so a lowercase `qa:` there would render as `Qa: …`.
  if (coverage.stale) return ` · QA: stale — ${coverage.flow} ${age}`;
  return ` · QA: fresh — ${coverage.flow} ${age}`;
}

/** The one stale→tone map for the qa coverage badge, shared by the CLI header and the browser
 * sidebar row so a stale badge is yellow (the header's held-state colour, the way diskBadge
 * signals a hold) and a fresh one is blue, and an absent one renders with no tone (and, per the
 * badge, no text at all). */
export function qaBadgeTone(coverage: StatusSnapshot["qaCoverage"]): "yellow" | "blue" | undefined {
  if (!coverage) return undefined;
  return coverage.stale ? "yellow" : "blue";
}

/** The header's `run --for` window fragment: ` · stops in <duration>` while the deadline is
 * ahead, ` · stopping` once it has passed (the drain), empty for an unwindowed team. */
export function runWindowBadge(stopsAt: number | undefined, now: number): string {
  if (stopsAt === undefined) return "";
  return stopsAt > now ? ` · stops in ${humanUntil(stopsAt, now)}` : " · stopping";
}

/** The header's scheduled-wake fragment: `· wake scheduled in <duration> (<roles>)` while a
 * `wake --in` marker stands, empty otherwise. It exists because a scheduled wake is otherwise
 * invisible between the CLI writing it and the consumer applying it. */
export function wakeBadge(wake: { roles: string[]; atMs: number } | undefined, now: number): string {
  if (!wake || wake.atMs <= now) return "";
  return ` · wake scheduled in ${humanUntil(wake.atMs, now)} (${wake.roles.join(", ")})`;
}

/** One role's own pending-wake marker for its state cell: ` · wake in <duration>` for the
 * earliest future wake naming `role` (or `instanceOf`, the base role an extra instance runs),
 * empty when none does. Same match rule as the GUI's `scheduledWakesFor` (gui-client-roles.ts
 * keeps its own JS copy). `wakes` need not be sorted. */
export function roleWakeMarker(
  wakes: { roles: string[]; atMs: number }[] | undefined,
  role: string,
  instanceOf: string | undefined,
  now: number,
): string {
  let at: number | undefined;
  for (const w of wakes ?? []) {
    if (w.atMs <= now || !(w.roles.includes(role) || (instanceOf !== undefined && w.roles.includes(instanceOf)))) continue;
    if (at === undefined || w.atMs < at) at = w.atMs;
  }
  return at === undefined ? "" : ` · wake in ${humanUntil(at, now)}`;
}

/** The header's team timed-pause fragment: `· paused — auto-resumes in <duration>` while a
 * timed pause stands, empty otherwise — so an operator can tell at a glance whether a paused
 * team will come back on its own or needs a manual `resume` (the Timed pause plan left the
 * display out on purpose). The snapshot's `pausedUntil` is the TEAM marker's deadline (ms
 * epoch, plans/daily-cost-budget.md item 5), so the badge stands exactly when the team
 * itself is timed-paused: a role-only timed pause leaves the header unchanged, and an absent
 * or already-expired deadline renders nothing — the read side treats an expired marker as
 * unpaused, so the badge never claims a countdown that is over. The duration goes through
 * pauseCountdown, the one home of that guard and rounding. renderStatus renders it in
 * the status header after the budget badge; the GUI recomputes the counting-down number
 * client-side from the payload's raw `pausedUntil` (status-payload.ts) using its own
 * humanSeconds copy, pinned against this one by test. `reason` (the operator's
 * `pause --reason <text>` note) rides after the countdown — and makes the untimed pause
 * visible as ` · paused — "<reason>"`, the one case an indefinite pause shows up here;
 * without a reason the badge keeps today's byte-exact form. */
export function pauseBadge(pausedUntil: number | undefined, now: number, reason?: string): string {
  const left = pauseCountdown(pausedUntil, now);
  // The operator's why rides after the countdown (`pause --reason <text>`); a reasonless
  // badge keeps today's byte-exact form, including the empty badge an indefinite pause
  // has always had — a reason standing is the one thing that makes the untimed pause
  // visible up here, because the operator wrote down why and the header should say it.
  const why = pauseReasonSuffix(reason);
  if (!left && !reason) return "";
  return left ? ` · paused — auto-resumes in ${left}${why}` : ` · paused${why}`;
}

/** The countdown a timed team pause has left, as humanSeconds — `null` when there is none
 * (no deadline, or an already-expired one: the read side treats an expired marker as
 * unpaused). The one home of the guard + ms→seconds rounding behind the team's pause
 * countdowns, shared by pauseBadge's header fragment and team-alert-tail.ts's paused alert
 * title, so the two surfaces cannot disagree about how much time remains. The guard is this
 * function's own; the ms→seconds rounding rides datetime.ts's secondsUntil. The GUI's pause
 * control recomputes the counting-down number client-side from the payload's raw `pausedUntil`
 * (gui-client-operator.ts) — a separate runtime that cannot import TypeScript. */
export function pauseCountdown(pausedUntil: number | undefined, now: number): string | null {
  if (pausedUntil === undefined || pausedUntil <= now) return null;
  return humanUntil(pausedUntil, now);
}

/** The header's quiet-hours fragment (plans: "Quiet hours … part 2/2, observability"): the
 * schedule as standing information in every configured state — `· quiet until 07:00` while
 * the local clock sits inside the window (the active reading answers "why are the roles
 * idle?" with when they start again) and `· quiet 23:00-07:00` otherwise — and empty when
 * the snapshot carries no window, so a team without the schedule keeps its header
 * byte-identical. The window end comes from quiet-hours.ts's quietWindowEnd — read back out of
 * the window string, not re-parsed into minutes — so the badge renders the operator's own
 * spelling.
 * renderStatus renders it in the status header after the pause badge; the GUI page
 * renders its sidebar chip from the payload's raw fields and its active indicator from
 * team-alerts' quiet alert, so both dashboards say the same thing. */
export function quietBadge(quietHours: string | undefined, inQuietHours: boolean): string {
  if (!quietHours) return "";
  const end = quietWindowEnd(quietHours);
  return inQuietHours ? ` · quiet until ${end}` : ` · quiet ${quietHours}`;
}

/** The header's disk-floor fragment (plans/disk-floor.md, part 4/4): shown while the disk hold
 * is on (`— holding new work`) or free space sits below the reclaim threshold, so an operator
 * sees why the team stopped without reading events. A finished reclaim is not standing
 * information here; it surfaces as a `disk_reclaim` item in the Activity log's Notable feed.
 * Empty when the snapshot carries no disk block (an older orchestrator, or an unmeasurable
 * volume) and space is comfortable. One home for the rule, like budgetBadge: renderStatus
 * renders it in the status header and status-payload.ts ships it preformatted. */
export function diskBadge(disk: StatusSnapshot["disk"]): string {
  if (!disk) return "";
  const free = `${formatGB(disk.freeGB)} free`;
  if (disk.held) return ` · disk ${free} — holding new work`;
  if (disk.reclaimGB > 0 && disk.freeGB < disk.reclaimGB) return ` · disk ${free}`;
  return "";
}

/** The permit pool's header fragment (plans/provider-concurrency.md §8): `slots 5/8` — the
 * team total's in-use/cap. Empty when no snapshot was published. */
export function permitsBadge(permits: StatusSnapshot["permits"]): string {
  if (!permits) return "";
  return ` · running ${permits.inUse} of ${permits.limit}`;
}

/** The check-permit pool's reading, ` · checks 1/2` plus `, 3 waiting` while checks queue. Empty
 * when no check runs or waits, so an idle check pool leaves the header byte-identical. */
export function checksBadge(checks: StatusSnapshot["checkPermits"]): string {
  if (!checks || (checks.inUse === 0 && checks.waiting === 0)) return "";
  return ` · checks ${checks.inUse}/${checks.limit}${checks.waiting > 0 ? `, ${checks.waiting} waiting` : ""}`;
}

/** The workspace pool's header fragment: ` · workspaces 8/8`, plus `, 2 waiting` when runs queue
 * for a slot. Shown only while the pool is full or something waits; a pool with a free workspace
 * leaves the header byte-identical. */
export function workspacesBadge(pool: StatusSnapshot["slotPool"]): string {
  if (!pool || (pool.waiting === 0 && pool.leased < pool.limit)) return "";
  return ` · workspaces ${pool.leased}/${pool.limit}${pool.waiting > 0 ? `, ${pool.waiting} waiting` : ""}`;
}
