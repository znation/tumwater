import { joinParts } from "../text/text.js";
import { agree, shortSpanPhrase } from "../text/phrases.js";
import { compactTokens, wholePercent, usd } from "../text/format.js";
import { clockHm, formatAge, formatTimestamp, humanAgo, humanSeconds, nextRunPhrase, secondsUntil } from "../text/datetime.js";
import { windowLabel } from "../agent/subscription-account.js";
import { backendDefaultLabel, backendDisplayName } from "../agent/backend-traits.js";
import type { ChainTierInfo } from "../team/team-orchestrator-info-types.js";
import { yieldMultiplierSuffix } from "../scheduling/backoff.js";
import { quietWindowEnd } from "../scheduling/quiet-hours.js";
import type { RoleViewPayload } from "./role-view-types.js";
import { capHoldPhrase } from "./role-view-cap.js";
import { ROLE_LESSONS_MAX_BYTES, ROLE_LESSONS_MAX_COUNT, ROLE_NOTES_MAX_BYTES } from "./role-notes-write.js";
import { CUSTOM_TASK_MAX_CHARS, ROLE_INSTRUCTIONS_MAX_CHARS } from "../config/config-schema.js";

/** The terminal's view of one role — what `tumwater role <id>` prints, rendered as Markdown
 * from the payload role-view.ts's rolePayload collects (the same document `--json` prints).
 * Like backlog-render.ts, the renderer owns no collection of its own: the CLI's --json and
 * human branches share one collection through sayJsonOrRender's thunk, so the two surfaces
 * cannot drift. Verbatim text (the instructions override, the find text, the assembled next
 * prompt) rides in fenced code blocks — fenced, not indented, because these blocks are
 * prose-and-shell markdown the operator may copy verbatim — with the fence grown past any
 * backtick run the text itself contains, so a prompt that quotes a fence still round-trips.
 * Unset things render as explicit `_(none)_` lines rather than disappearing, so an
 * un-overridden role reads as fully defaulted, not as a truncated report. */

/** A code fence one longer than any backtick run in the fenced text, so the block always
 * closes where the text itself would have ended it. */
function fenceFor(text: string): string {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  return "`".repeat(Math.max(3, longest + 1));
}

/** A fenced verbatim block, or a placeholder line when there is nothing to show — `_(none)_`
 * by default, or the caller's note in the same emphasis form (the director's find text is
 * absent on purpose, and the line should say why rather than look like an omission). */
function fencedOrNone(label: string, text: string | null, noneNote = "none"): string[] {
  if (text === null || text.trim() === "") return [`## ${label}`, "", `_(${noneNote})_`, ""];
  const fence = fenceFor(text);
  return [`## ${label}`, "", fence, text.replace(/\n+$/, ""), fence, ""];
}

/** The Find text section: the fenced verbatim text plus the length-against-cap line for a
 * custom role's task, measured the same way config-validation-roles.ts measures the cap
 * (text.length, UTF-16 code units). Null or blank keeps fencedOrNone's placeholder pair,
 * with no usage line. The director's placeholder and built-in roles keep fencedOrNone's exact
 * output. */
function findSection(p: RoleViewPayload): string[] {
  if (!p.custom || p.find === null || p.find.trim() === "") {
    return fencedOrNone("Find text", p.find, "none — the director is driven by its inbox, not by instructions");
  }
  const fence = fenceFor(p.find);
  return [
    "## Find text",
    "",
    `task: ${p.find.length} of ${CUSTOM_TASK_MAX_CHARS} chars`,
    "",
    fence,
    p.find.replace(/\n+$/, ""),
    fence,
    "",
  ];
}

/** The Instructions override section: the fenced block plus the length-against-cap line,
 * measured the same way config-validation-roles.ts measures it (text.length, UTF-16 code units).
 * Null or blank keeps fencedOrNone's placeholder pair, with no usage line. */
function instructionsSection(text: string | null): string[] {
  if (text === null || text.trim() === "") return fencedOrNone("Instructions override", text);
  const fence = fenceFor(text);
  return [
    "## Instructions override",
    "",
    `instructions: ${text.length} of ${ROLE_INSTRUCTIONS_MAX_CHARS} chars`,
    "",
    fence,
    text.replace(/\n+$/, ""),
    fence,
    "",
  ];
}

/** The notes, prompt and disclosure blocks alone — what renderRoleMarkdown splices after
 * its own Team lines, which already carry the fallback-step bullet. Each optional section
 * renders through its own helper; the body is the ordered concatenation. */
function inspectBodyLines(p: RoleViewPayload, now: number): string[] {
  return [
    ...inspectLessonsLines(p),
    ...inspectNotesLines(p, now),
    ...inspectFlowCoverageLines(p, now),
    ...inspectFilingLines(p, now),
    ...inspectCiParityLines(p, now),
    ...inspectNextPromptLines(p, now),
  ];
}

/** The Lessons fence — the durable lessons the role's own earlier runs kept, rendered one
 * line each, above the note. Present only when the role has at least one lesson (p.lessons is
 * null with none), so a lesson-less role's render is byte-identical to one without it: no
 * section, no placeholder. The read-only twin of the `<role-lessons>` prompt block: the
 * operator sees what the run is asked to check before acting on it. */
function inspectLessonsLines(p: RoleViewPayload): string[] {
  if (p.lessons === null || p.lessons.trim() === "") return [];
  const fence = fenceFor(p.lessons);
  const lines = [`## Lessons`, "", fence, p.lessons.replace(/\n+$/, ""), fence];
  if (p.lessonsUsage && p.lessonsUsage.lessons > 0) {
    lines.push(`_Lessons store: ${p.lessonsUsage.lessons} of ${ROLE_LESSONS_MAX_COUNT} lessons, ${p.lessonsUsage.bytes} of ${ROLE_LESSONS_MAX_BYTES} bytes._`);
  }
  lines.push("");
  return lines;
}

/** The Notes fence plus the note's save-age line — the operator twin of the `<role-notes>`
 * prompt block's save age: name when the note was last saved, so a note from five minutes ago
 * and one from five days ago read differently. The age line is present only when there is a
 * note (noteSavedAt is null with none), so a note-less role's render is byte-identical to
 * one without it. */
function inspectNotesLines(p: RoleViewPayload, now: number): string[] {
  const lines: string[] = [
    ...fencedOrNone(
      "Notes",
      p.notes,
      "none yet — the role's own earlier runs write them, and the director has none",
    ),
  ];
  if (p.noteBytes !== null) {
    lines.push(`_Note: ${p.noteBytes} of ${ROLE_NOTES_MAX_BYTES} bytes._`);
  }
  if (p.noteSavedAt !== null) {
    lines.push(
      `_Last saved ${formatTimestamp(p.noteSavedAt)} (${humanAgo(
        p.noteSavedAt,
        now,
      )}) — a snapshot of the past; verify its claims against the code._`,
    );
  }
  return lines;
}

/** The qa observer's flow-coverage ledger (role-view-payload.ts's flowCoverage,
 * observer/qa-coverage.ts's coverageRows): each flow's last exercise and result, in the
 * same order and wording family
 * as the prompt block (never-exercised first, then stalest-first), without the prompt's
 * intro sentence — the operator twin of the ledger that is otherwise the observer's only
 * memory. Present only for qa, so every other role's render stays byte-identical. */
function inspectFlowCoverageLines(p: RoleViewPayload, now: number): string[] {
  if (!p.flowCoverage) return [];
  const lines: string[] = ["## Flow coverage", ""];
  for (const row of p.flowCoverage) {
    if (row.lastRunAt === null) {
      lines.push(`- ${row.flow}: never exercised`);
    } else {
      const age = formatAge(now - row.lastRunAt);
      const status =
        row.result === "bug"
          ? `bug filed (BUGS.md: "${row.summary ?? "see BUGS.md"}")`
          : "passed";
      lines.push(`- ${row.flow}: ${age} ago, ${status}`);
    }
  }
  lines.push("");
  return lines;
}

/** The feedback observer's per-install filing ledger (role-view-payload.ts's filings,
 * observer/feedback-filings.ts's filingRows): each issue this install filed, newest-first,
 * its number, title, and age — the operator twin of the ledger that is otherwise the
 * observer's only memory. Present only for feedback, so every other role's render stays
 * byte-identical; an enabled-but-quiet observer reads as "none filed yet" rather than a
 * truncated report. */
function inspectFilingLines(p: RoleViewPayload, now: number): string[] {
  if (!p.filings) return [];
  const lines: string[] = ["## Filings", ""];
  if (p.filings.length === 0) {
    lines.push("- none filed yet");
  } else {
    for (const f of p.filings) {
      lines.push(`- #${f.issue} ${f.title} — ${formatAge(now - f.filedAt)} ago`);
    }
  }
  lines.push("");
  return lines;
}

/** The ci observer's parity ledger (role-view-payload.ts's ciParity, the same ciParityForPoll the
 * status badge and the doctor row read): one bullet naming the state and the covered tip's
 * first seven characters, the operator twin of the ci prompt's parity block. Present only
 * for ci and only when a ledger exists, so every other role's render stays byte-identical. */
function inspectCiParityLines(p: RoleViewPayload, now: number): string[] {
  if (!p.ciParity) return [];
  const age = formatAge(now - p.ciParity.lastRunAt);
  const covered = p.ciParity.covered.length > 7 ? p.ciParity.covered.slice(0, 7) : p.ciParity.covered;
  const verdict = p.ciParity.state === "current"
    ? "the last green run covers this tip"
    : p.ciParity.state === "stale"
      ? "main has moved since"
      : "the last full-suite run failed";
  return [
    "## CI parity",
    "",
    `- ${p.ciParity.state} — covered ${covered} (${age} ago) — ${verdict}`,
    "",
  ];
}

/** The Next run's prompt fence plus the multi-prompt queue suffix. run-prompt.ts dequeues
 * exactly one queued prompt per run, so with more than one waiting the fence shows only the
 * oldest — say so, so the count line and the block never read as a contradiction (the
 * 2026-10-04 BUGS.md entry under ## Fixed). */
function inspectNextPromptLines(p: RoleViewPayload, now: number): string[] {
  const lines: string[] = [
    ...fencedOrNone("Next run's prompt", p.nextPrompt, "nothing to do this run"),
  ];
  if (p.inboxCount > 1 && p.nextPrompt !== null && p.nextPrompt.trim() !== "") {
    const more = p.inboxCount - 1;
    lines.push(
      `_(the next run's prompt embeds the oldest inbox message — one is taken per run; ${more} more ${agree(more, "waits", "wait")})_`,
    );
  }
  // Deferred prompts (still not deliverable): name the count and when the next one delivers.
  if (p.deferredInbox) {
    const d = p.deferredInbox;
    lines.push(
      `_(${d.count} deferred — the next one delivers in ${humanSeconds(secondsUntil(d.nextAt, now))})_`,
    );
  }
  return lines;
}

/** The provider/model wiring as one readable token — `provider/model` when both are named,
 * `model` alone when only the model is (the join simply drops unset halves) — shared by the
 * main line and the budget-fallback line, so the two render the same wiring the same way. */
function modelPair(provider: string | undefined, model: string | undefined): string {
  return joinParts([provider, model], "/");
}

/** The backend's own-default label when no model resolves: `<agent> default` — pi's
 * historical `pi default` for the pi backend, `claude default` for claude (part 4f/7),
 * shared with the status rows through `backendDefaultLabel`. */
function backendDefault(p: RoleViewPayload): string {
  return backendDefaultLabel(p.backend);
}

/** The provider/model wiring as one readable token: `provider/model` when both resolve,
 * `model` alone when only the model is named, and the backend-default note when neither is.
 * A non-pi backend is named as the selector's provider namespace (`claude/claude-sonnet-5-5`),
 * matching the string the events and status rows carry; a pi seam is unchanged. */
function modelLine(p: RoleViewPayload): string {
  // pi's own saved default (part 2/2): the formatted selector already carries its thinking
  // level (piDefault is formatted with the effective thinking winning), so the separate
  // ` (thinking: …)` suffix is dropped for this case only.
  if (p.piDefault) return `${backendDefault(p)} (${p.piDefault})`;
  const pair = modelPair(p.provider, p.model);
  const thinking = p.thinking ? ` (thinking: ${p.thinking})` : "";
  if (!pair) return `${backendDefault(p)}${thinking}`;
  const agent = p.backend !== "pi" ? `${p.backend}/` : "";
  return `${agent}${pair}${thinking}`;
}

/** A fallback pair as one readable token, agent-qualified exactly like modelLine — a non-pi
 * backend (its `agent`, or a provider that names one, `claude`) is named as the selector's
 * namespace; a pi pair keeps `provider/model`; neither half present falls back to the
 * backend-default label. One home for the Budget fallback line, so a
 * claude fallback reads `claude/claude-sonnet-5-5`, not a bare id (PLANS.md "Mixed claude +
 * pi fleets, part 3/4" gap 7). */
function fallbackPairLabel(
  fb: { provider?: string; model?: string; backend?: string },
  backendDefault: string,
): string {
  const agentBackend = fb.backend !== undefined && fb.backend !== "pi" ? fb.backend : undefined;
  if (fb.model !== undefined) {
    if (agentBackend !== undefined) return `${agentBackend}/${fb.model}`;
    return fb.provider !== undefined ? `${fb.provider}/${fb.model}` : fb.model;
  }
  if (fb.provider !== undefined) return fb.provider;
  return backendDefault;
}

/** Why a tier moved down its fallback chain, as the role view words it. A model-check move names
 * the primary at step 1 and the previous step past it. */
function chainReasonPhrase(reason: ChainTierInfo["reason"], step: number): string {
  switch (reason) {
    case "model-check":
      return step === 1 ? "primary failed its model check" : "previous step has not passed its model check";
    case "window":
      return "window used up";
    case "reserve":
      return "window reserve reached";
    case "cap":
      return "daily cap reached";
    case "step-cap":
      return "previous step's cap reached";
    case "overage":
      return "extra usage refused";
    case "demoted":
      return "previous step demoted";
  }
}

/** The `Running on fallback <step> of <of> (<why>, resets HH:MM)` bullet, or null when the
 * role's tier is on its primary. */
function chainStepLine(p: RoleViewPayload): string | null {
  const c = p.chainStep;
  if (!c) return null;
  const resets = c.returnsAt !== undefined ? `, resets ${clockHm(c.returnsAt)}` : "";
  return `- Running on fallback ${c.step} of ${c.of} (${chainReasonPhrase(c.reason, c.step)}${resets})`;
}

/** One recent run outcome as a Markdown bullet line — `<time> · <result> · <span> —
 * <summary>` — so `tumwater role <id>` and the notes view read a role's discrete
 * outcomes at a glance. `time` is the same local `YYYY-MM-DD HH:MM:SS` stamp the model-
 * fallback `since` prints (formatTimestamp); `span` is the same short-duration phrasing
 * shortSpanPhrase renders for holdPhrase and the event feed's countdowns; the summary is
 * appended when the event carried one. Unset halves are dropped, never printed as a literal
 * `undefined`. */
function recentOutcomeLine(o: { ts: number; result: string; durationMs?: number; summary?: string; usage?: string; model?: string }): string {
  let line = `${formatTimestamp(o.ts)} · ${o.result}`;
  if (o.model) line += ` · ${o.model}`;
  if (o.durationMs !== undefined) line += ` · ${shortSpanPhrase(o.durationMs)}`;
  if (o.usage) line += ` · ${o.usage}`;
  if (o.summary) line += ` — ${o.summary}`;
  return line;
}

/** The role's identity header block — the `# tumwater role:` heading, the Role/Custom line,
 * and the State, Priority and Model lines. One home for "what is this role and which model
 * runs it?". */
function identityLines(p: RoleViewPayload): string[] {
  const lines: string[] = [`# tumwater role: ${p.id}`, ""];
  lines.push(`- ${p.custom ? "Custom role" : "Role"}: "${p.id}" (${p.title})`);
  const state = [p.enabled ? "enabled" : "disabled", p.paused ? "paused" : "not paused"].join(", ");
  lines.push(`- State: ${state}`);
  lines.push(`- Priority: ${p.tier === 0 ? "work" : "maintenance or observer"}`);
  lines.push(`- Model: ${modelLine(p)} (${p.modelTier} tier)`);
  return lines;
}

/** The single `- Context window:` line — the resolved primary seam's declared window (the one
 * `- Next run:` previews, not the fallback — a run on the model fallback may use a different
 * window, the fallback's own documented state). `unknown` when it cannot be known (a non-pi
 * seam, an unresolvable pair, a model with no declared window). One home for "which window
 * does this role's primary seam promise?". */
function contextWindowLine(p: RoleViewPayload): string[] {
  return [
    `- Context window: ${p.contextWindow === null ? "unknown" : `${compactTokens(p.contextWindow)} tokens`}`,
  ];
}

/** The `- Images:` line (plans/image-input.md "Surfaces", part 5/5): whether this role's own
 * model reads images, and — when it cannot — where a run that reads an image reroutes. Not
 * just `yes`/`no`: a text-only role that falls back names the target, so `tumwater role <id>`
 * explains where an image prompt reruns without running doctor. Unknown (null) renders
 * `unknown` rather than guessing. One home for "does this role's model read images and where
 * does a blind read reroute?". */
function imageLine(p: RoleViewPayload): string[] {
  const images =
    p.imageInput === true
      ? "yes"
      : p.imageInput === false
        ? p.imageReroute
          ? `no — reruns on ${p.imageReroute}`
          : "no"
        : "unknown";
  return [`- Images: ${images}`];
}

/** The `- Over-cap model:` pair line (guarded on `p.fallback`) and the `Running on fallback`
 * chain-step bullet (guarded on a non-null `chainStepLine`). One home for "which fallback and
 * chain step does this role run on?". */
function fallbackStepLines(p: RoleViewPayload): string[] {
  const lines: string[] = [];
  if (p.fallback) {
    const pair = fallbackPairLabel(p.fallback, backendDefault(p));
    lines.push(`- Over-cap model: ${pair} (${p.fallbackFree ? "free" : "priced"})`);
  }
  const running = chainStepLine(p);
  if (running) lines.push(running);
  return lines;
}

/** The backend-and-window label the role view shows beside a subscription billing:
 * `backendDisplayName(billingBackend)` beside `windowLabel(windowType)` — "Codex 7d" for a
 * codex subscription (plans/codex-backend.md part 3c/9), so a reader knows whose window it
 * is. Claude keeps its bare window type ("5h"). */
function billingWindowLabel(billingBackend: string | undefined, windowType: string): string {
  const backend =
    billingBackend !== undefined && billingBackend !== "claude" ? backendDisplayName(billingBackend) : "";
  return [backend, windowLabel(windowType)].filter(Boolean).join(" ");
}

/** The claude seam's billing line (plans/agent-backends.md §7/§8, PLANS.md part 6d/7), guarded
 * on `p.billing` and `API` for an api seam — absent on a pi seam, so its role view is
 * byte-identical to before. A subscription that reported a usage window names its most
 * constrained one: `- Billing: subscription (Codex 5h window)`. One home for "which
 * subscription seam pays for this role?". */
function billingLine(p: RoleViewPayload): string[] {
  if (!p.billing) return [];
  const window =
    p.billing === "subscription" && p.billingWindow
      ? ` (${billingWindowLabel(p.billingBackend, p.billingWindow)} window)`
      : "";
  return [`- Billing: ${p.billing === "api" ? "API" : p.billing}${window}`];
}

/** The unconditional `- Min run interval:` line. One home for "how often does this role run at
 * most?". */
function minRunIntervalLine(p: RoleViewPayload): string[] {
  return [`- Min run interval: ${p.minRunIntervalSeconds}s`];
}

/** The `- Instances:` line, guarded on `p.instances`. One home for "how many parallel instances
 * does this role get?". */
function instancesLine(p: RoleViewPayload): string[] {
  if (p.instances === undefined) return [];
  return [`- Instances: ${p.instances}`];
}

/** The unconditional `- Inbox:` line. One home for "how many messages wait in this role's
 * inbox?". */
function inboxLine(p: RoleViewPayload): string[] {
  const suffix = p.deferredInbox ? ` (${p.deferredInbox.count} deferred)` : "";
  return [`- Inbox: ${p.inboxCount}${suffix}`];
}

/** The role's own spend over its retained event window (role-view-payload.ts's usage,
 * summed from the same run_end events recentOutcomes reads): how much the role burned on
 * tokens and cost, with a prompt-token clause and its cache-then-pre-edit shares when the
 * window carries prompt tokens, and a notional suffix only when a claude-subscription seam
 * burned non-zero notional spend (plans/agent-backends.md part 6a). Absent for a
 * never-costly role, so old `tumwater role` goldens are byte-identical. Guarded on `p.usage`.
 * One home for "how much has this role burned?". */
function spendLine(p: RoleViewPayload): string[] {
  if (!p.usage) return [];
  const u = p.usage;
  let spend = `- Spend: ${usd(u.costUsd)} · ${compactTokens(u.tokens)} tokens`;
  if (u.promptTokens > 0) {
    spend += ` · ${compactTokens(u.promptTokens)} prompt tokens`;
    const parts: string[] = [];
    if (u.cacheReadTokens > 0) parts.push(`${wholePercent(Math.min(u.cacheReadTokens, u.promptTokens), u.promptTokens)}% cached`);
    if (u.preEditPromptTokens > 0) parts.push(`${wholePercent(Math.min(u.preEditPromptTokens, u.promptTokens), u.promptTokens)}% pre-edit`);
    if (parts.length > 0) spend += ` (${parts.join(" · ")})`;
  }
  if (u.notionalCostUsd !== 0) spend += ` · ${usd(u.notionalCostUsd)} notional`;
  return [spend];
}

/** The per-role daily cap (role-view-payload.ts's dailyCap): today's spend against the cap
 * and whether it holds the role now, carrying the shared-by and ~cap-at suffixes. Absent
 * without a cap,
 * so old goldens are unchanged. Guarded on `p.dailyCap`. One home for "is this role held by a
 * cap today?". */
function dailyCapLine(p: RoleViewPayload): string[] {
  if (!p.dailyCap) return [];
  const dc = p.dailyCap;
  let cap = `- Daily cap: ${usd(dc.spentUsd)} of ${usd(dc.capUsd)} spent today (${capHoldPhrase(dc.over)})`;
  if (dc.roleIds.length > 1) cap += ` · shared by ${dc.roleIds.join(", ")}`;
  if (p.dailyCapHitAt !== undefined) cap += ` · ~cap at ${clockHm(p.dailyCapHitAt)}`;
  return [cap];
}

/** The role's recent run outcomes (role-view-payload.ts's recentOutcomes, read from the
 * event log):
 * the `## Recent runs` heading plus one bullet per outcome, so `tumwater role <id>` shows what
 * the role has been DOING, not just what it is. Absent (never run) renders nothing new, so old
 * goldens are byte-identical. Guarded on a non-empty `p.recentOutcomes`. One home for "what
 * has this role been doing?". */
function recentRunsSection(p: RoleViewPayload): string[] {
  if (!p.recentOutcomes || p.recentOutcomes.length === 0) return [];
  const lines: string[] = ["", "## Recent runs", ""];
  for (const o of p.recentOutcomes) lines.push(`- ${recentOutcomeLine(o)}`);
  return lines;
}

/** One quiet-hours bullet: the window, whose it is, and whether it holds the role now — with
 * the same `quiet until <end>` text the status table uses. */

function quietHoursLine(w: NonNullable<RoleViewPayload["quietHours"]>[number]): string {
  const whose = w.scope === "role" ? "own window" : "team window";
  const state = w.inWindow ? `holding now — quiet until ${quietWindowEnd(w.window)}` : "not holding now";
  return `- Quiet hours: ${w.window} (${whose}; ${state})`;
}

/** The role's schedule as Markdown bullet lines — `Next run`, `Last run`, then one
 * `Quiet hours` line per governing window (none when the payload carries no windows) — in the
 * same words and wording family as the team surface's `next run` cell (status-render.ts's
 * nextRunCell), so the role view and the status table cannot drift on when a role acts next:
 * a never-scheduled role (nextRunAt 0) reads `not scheduled yet`; a due role reads `due now`;
 * a future one reads `in <Ns>` through humanSeconds, prefixed `backoff ` while backoffSeconds
 * > 0 (the wake row-action clears exactly that) — the shared nextRunPhrase, so the role view
 * and the status `next run` cell cannot drift on the backoff prefix or the humanSeconds
 * bucketing. `Last run` reuses formatTimestamp and the same `humanSeconds … ago` phrasing the
 * status `last run` cell ages with, or `never` for a role that has not run. `now` is
 * injected (default Date.now()) so the renderer stays a pure function of the payload and the
 * test can pin a fixed clock. */
function scheduleLine(p: RoleViewPayload, now: number): string[] {
  // The yield multiplier rides the line as `×N` exactly like nextRunCell/fmtNextRun: a quiet
  // yield-scaled role's effective gap is longer than nextRunAt's countdown shows (isEligible
  // gates on the multiplier too), so the Schedule must not understate when the role acts next.
  const suffix = yieldMultiplierSuffix(p.yieldMultiplier);
  let next: string;
  if (p.nextRunAt <= 0) {
    next = "not scheduled yet";
  } else {
    const remain = secondsUntil(p.nextRunAt, now);
    next = nextRunPhrase(remain, p.backoffSeconds > 0, "due now", true) + suffix;
  }
  const last =
    p.lastRunEndedAt !== undefined && p.lastRunEndedAt > 0
      ? `${formatTimestamp(p.lastRunEndedAt)} (${humanAgo(p.lastRunEndedAt, now)})`
      : "never";
  return [`- Next run: ${next}`, `- Last run: ${last}`, ...(p.quietHours ?? []).map(quietHoursLine)];
}

/** The claim line: the backlog entry the role currently holds and how long it has held it —
 * `- Claim: "<title>" (<file>, held <humanAgo(at, now)>)`, dropping the `, held …` clause when
 * `at` is not finite or is `0` (the healed foreign-stamp value). `[]` when the payload carries
 * no claim, so a claim-less role's render is unchanged. One home for "what is this role
 * currently holding?". */
function claimLine(p: RoleViewPayload, now: number): string[] {
  const claim = p.claim;
  if (!claim) return [];
  const held = Number.isFinite(claim.at) && claim.at > 0 ? `, held ${humanAgo(claim.at, now)}` : "";
  return [`- Claim: "${claim.title}" (${claim.file}${held})`];
}

/** Render one role's inspection payload as Markdown. `now` is injected (default Date.now())
 * so the schedule lines stay a pure function of the payload — the test pins a fixed clock. */
export function renderRoleMarkdown(p: RoleViewPayload, now = Date.now()): string {
  const lines = [
    ...identityLines(p),
    ...contextWindowLine(p),
    ...imageLine(p),
    ...fallbackStepLines(p),
    ...billingLine(p),
    ...minRunIntervalLine(p),
    ...instancesLine(p),
    ...inboxLine(p),
    ...spendLine(p),
    ...dailyCapLine(p),
    ...scheduleLine(p, now),
    ...claimLine(p, now),
    ...recentRunsSection(p),
    "",
    ...instructionsSection(p.instructions),
    ...findSection(p),
    ...inspectBodyLines(p, now),
  ];
  return lines.join("\n").trimEnd();
}
