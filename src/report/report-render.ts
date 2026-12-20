/** The usage report's Markdown render: turn a collected `ReportData` (src/report/report-types.ts)
 * into the bounded Markdown the CLI prints and the usage pane reuses (pure function of the
 * data — no I/O, no clock reads — so the bounds argued at collection hold here unchanged). The
 * command half (cmdReport) lives in report.ts, alongside it in src/report/. report-render.ts
 * sits beside src/failure/failure-render.ts — the failure digest's Markdown render of the same
 * shape — because it is a pure render with no ink or UI dependency, and core modules
 * (collections.ts, history-data.ts) name it in their contracts. The trailing-window renderer
 * was split out to report-since-render.ts (mirroring the collection split report-data.ts /
 * report-since-data.ts); it imports the shared formatting helpers below, which stay here so the
 * day report and the --since window call the same ranked-line, summary and cost-per-commit
 * voice and cannot drift. */
import type { ReportData, ReportDay, ReportTotals } from "./report-types.js";
import { addTo, rankCountEntries, sortByValueDesc, sumValues } from "../collections.js";
import type { DayMapKey } from "./report-data.js";
import { foldBaseRoles } from "./report-fold.js";
import { compactTokens, usd, wholePercent } from "../text/format.js";
import { spanLabel } from "../text/duration.js";
import { GATE_HOLD_PAIRS, type GateId } from "./report-holds.js";
import { monthDay, reportWindow } from "../text/datetime.js";
import { eventsRotationLabel } from "../events/events.js";
import { SPARSE_WINDOW_NOTE } from "../events/event-window.js";
import { shortSpanPhrase, plural } from "../text/phrases.js";
import { markdownTable } from "../text/markdown.js";
import { backendDisplayName } from "../agent/backend-traits.js";
import { EVENTS_LOG_BASENAME } from "../paths.js";

/** Bar width for one day: up to 20 blocks scaled to the window's max tokensOut —
 * round(20·v/max), min 1 when v > 0. */
function barWidth(v: number, max: number): number {
  if (v <= 0) return 0;
  return Math.max(1, Math.round((20 * v) / max));
}

/** Rank one role map by total desc then name asc so identical totals render deterministically —
 * collections.ts's rank rule, so the report cannot drift from the other counters that rank the
 * same way.
 * Callers filter/format the ranked pairs. */
export function rankedRoleMap(totals: Record<string, number>): [string, number][] {
  return rankCountEntries(Object.entries(totals));
}

/** Window totals per role: fold the per-day role maps (any `Record<string, number>` day field,
 * e.g. runsByRole or costByRole) across the series, then rank through rankedRoleMap.
 * Callers filter/format the ranked pairs. */
function rankedRoleTotals(series: ReportDay[], pick: (d: ReportDay) => Record<string, number>): [string, number][] {
  const totals: Record<string, number> = {};
  for (const d of series) {
    for (const [role, n] of Object.entries(pick(d))) addTo(totals, role, n);
  }
  return rankedRoleMap(totals);
}

/** Window totals across the series of one named per-day `Record<string, number>` field
 * (runsByRole, tokensByRole, costByRole, …), ranked — the one home of the per-line shape the
 * breakdown lines above all share. `?? {}` is the one guard it owns: the collector leaves the
 * field absent on a day with no entry of that kind (zero means absent), and an absent day
 * contributes nothing to the window total exactly as an empty map would, so a day with none of
 * the field ranks to "-" (the zero-means-absent rule) in exactly one place. Every one-off
 * breakdown line routes here except `notionalByRole`, whose map is also consumed by
 * `costPerCommitPairs` on the next line, so that one stays a local lambda fed to both. */
function rankedBy(series: ReportDay[], field: DayMapKey): [string, number][] {
  return rankedRoleTotals(series, (d) => d[field] ?? {});
}

/** One "**Label:** role — n · role — n" Markdown line from already-ranked pairs; an empty
 * pair list (an all-zero window) renders "-". fmt formats each role's number. */
export function rankedRoleLine(label: string, pairs: [string, number][], fmt: (n: number) => string): string {
  return `**${label}:** ${pairs.length === 0 ? "-" : pairs.map(([r, n]) => `${r} — ${fmt(n)}`).join(" · ")}`;
}

/** The " (N% cached · M% before first edit)" caveat appended to a prompt-token reading: each
 * share is clipped to the prompt total so a miscounted sub-count cannot print above 100%, and
 * a zero or absent counter prints nothing (zero-means-absent). The one home of the format, so
 * the per-role and per-model prompt lines and the totals cell cannot drift on the clamp, the
 * labels or the separator. The caller has already confirmed a positive `prompt` (the prompt
 * lines' zero-total filter, the totals line's promptTokens guard) — wholePercent's whole>0
 * precondition. The --since comparison's prior-to-cur pair form is deliberately not this: it
 * states two windows' shares side by side, not one reading's caveat. */
function promptShareCaveat(prompt: number, cache: number, preEdit: number): string {
  const parts: string[] = [];
  const c = Math.min(cache, prompt);
  const p = Math.min(preEdit, prompt);
  if (c > 0) parts.push(`${wholePercent(c, prompt)}% cached`);
  if (p > 0) parts.push(`${wholePercent(p, prompt)}% before first edit`);
  return parts.length > 0 ? ` (${parts.join(" · ")})` : "";
}

/** The "**Prompt tokens by role:**" line — each role's prompt-token total and, when its
 * backend reported a cache read, the share of it served from cache (`12000 (80% cached)`)
 * — with zero-total roles omitted (the same zero-means-absent rule the sibling lines apply)
 * and "-" when no role sent a prompt. `prompt` arrives already ranked (prompt desc then
 * name asc). The share caveat is promptShareCaveat's — the totals cell rides it too — so the
 * day and `--since` lines cannot drift on the format. */
export function promptTokensLine(prompt: [string, number][], cache: [string, number][], preEdit: [string, number][] = [], label = "Prompt tokens by role"): string {
  const cacheByRole = new Map(cache);
  const preEditByRole = new Map(preEdit);
  const cells = prompt
    .filter(([, n]) => n > 0)
    .map(
      ([role, n]) =>
        `${role} — ${compactTokens(n)}${promptShareCaveat(n, cacheByRole.get(role) ?? 0, preEditByRole.get(role) ?? 0)}`,
    );
  return `**${label}:** ${cells.length === 0 ? "-" : cells.join(" · ")}`;
}

/** Push the "**Prompt tokens by model:**" line only when some model sent a positive prompt
 * total — the model prompt line's zero-means-absent gate: unlike the role prompt line (always
 * printed, rendering "-" for an all-zero window), a window whose modelled runs sent no prompt
 * prints no line at all, like pushPresentRankedLine and pushCostAndNotionalLines. Its one
 * caller, pushModelBreakdownLines, passes ranker thunks so the day path (rankedBy) and the
 * --since path (rankedRoleMap) rank their own maps, keeping the gate, the label and the share
 * format from drifting between the two reports; the cache and pre-edit maps are ranked only
 * when the gate passes. */
function pushPresentPromptTokensLine(
  lines: string[],
  rankPrompt: () => [string, number][],
  rankCache: () => [string, number][],
  rankPreEdit: () => [string, number][],
): void {
  const prompt = rankPrompt();
  if (prompt.some(([, n]) => n > 0)) {
    lines.push(promptTokensLine(prompt, rankCache(), rankPreEdit(), "Prompt tokens by model"));
  }
}

/** Push one "**Label:** …" ranked-role line, dropping roles with a non-positive value (zero
 * count/spend) before rendering, so an all-zero window still renders "-" exactly like the
 * unfiltered lines. fmt formats each role's number (default String for count lines; pass
 * usd/compactTokens for spend/token lines). All the "X by role" lines share this filter-rule
 * home so the zero-means-render-dash guard cannot drift between the --since and day renders. */
export function pushRankedRoleLine(
  lines: string[],
  label: string,
  pairs: [string, number][],
  fmt: (n: number) => string = String,
): void {
  lines.push(rankedRoleLine(label, pairs.filter(([, n]) => n > 0), fmt));
}

/** Push a "**Label:** …" ranked-role line only when some role carries a positive value — the
 * zero-means-absent idiom: a window or day with no evidence prints no line at all, unlike
 * pushRankedRoleLine's always-printed "-", because "no model ran" is an absence, not a zero
 * (the same reason pushCostAndNotionalLines and pushDayCameoLine stay silent when empty). fmt
 * formats each role's number (default String for count lines). Shared by the since and day
 * renders so the filter-and-if-present guard cannot drift between them — a field that flipped
 * one render to always-print would show an absent "-" line in one report but not the other. */
export function pushPresentRankedLine(
  lines: string[],
  label: string,
  pairs: [string, number][],
  fmt: (n: number) => string = String,
): void {
  const present = pairs.filter(([, n]) => n > 0);
  if (present.length > 0) lines.push(rankedRoleLine(label, present, fmt));
}

/** The per-day cameo line of the team day report — "MMM D <cell>" cells for each day that
 * carries a value, joined under a bold title, or undefined when no day has one (zero means
 * absent). The one home of that cameo rendering, shared by the per-day medians, the red-check
 * count and the main-red wall-clock lines so their date+cell shape and title line cannot drift.
 * Each caller supplies its own cell formatter (shortSpanPhrase for the medians, `×n` for the
 * red-check count, spanLabel for the main-red span). */
function dayCameoLine(
  series: ReportDay[],
  title: string,
  pick: (d: ReportDay) => number | undefined,
  fmt: (v: number) => string = shortSpanPhrase,
): string | undefined {
  const cells = series.flatMap((d) => {
    const v = pick(d);
    return v === undefined ? [] : [`${monthDay(d.date)} ${fmt(v)}`];
  });
  return cells.length > 0 ? `**${title}:** ${cells.join(" · ")}` : undefined;
}

/** Push a day-cameo line onto `lines` only when some day carries a value — the “compute a
 * cameo line, push it when present” boilerplate every per-day cell repeats. Renders via
 * dayCameoLine (the one cameo shape), so the date+cell shape and title line cannot drift.
 * Zero-means-absent: a day whose field is undefined renders no cell, and a series with no such
 * day pushes no line. */
function pushDayCameoLine(
  lines: string[],
  series: ReportDay[],
  title: string,
  pick: (d: ReportDay) => number | undefined,
  fmt: (v: number) => string = shortSpanPhrase,
): void {
  const line = dayCameoLine(series, title, pick, fmt);
  if (line !== undefined) lines.push(line);
}

/** Push a `Cost by …` / `Estimated by …` ranked-spend pair of lines from the caller's
 * already-ranked real- and notional-spend pairs, under the caller's labels (defaulting to
 * the provider lines of the per-provider spend breakdown, plans: per-provider spend — the
 * same helper renders the per-model spend lines with its own labels, so the zero-means-absent
 * gate and the usd formatting cannot drift between the provider and model lines). Role
 * scoping is the caller's `role === undefined` gate — this helper only renders.
 * Zero-means-absent: a key with no spend prints no line, and both lanes format with usd so
 * the day and --since windows cannot drift (the --since path ranks via rankedRoleMap, the
 * day path via rankedRoleTotals). */
export function pushCostAndNotionalLines(
  lines: string[],
  rankCost: () => [string, number][],
  rankNotional: () => [string, number][],
  labels: { cost: string; notional: string } = { cost: "Cost by provider", notional: "Estimated by provider" },
): void {
  const cost = rankCost().filter(([, c]) => c > 0);
  if (cost.length > 0) lines.push(rankedRoleLine(labels.cost, cost, usd));
  const notional = rankNotional().filter(([, c]) => c > 0);
  if (notional.length > 0) lines.push(rankedRoleLine(labels.notional, notional, usd));
}

/** The totals line's prompt-token caveat — promptShareCaveat over the totals' own readings,
 * so the "**Totals:**" cell states a share exactly as the prompt lines do. Only meaningful
 * when the caller has already confirmed a positive `promptTokens`. */
function promptTokenCaveat(t: ReportTotals): string {
  return promptShareCaveat(t.promptTokens ?? 0, t.cacheReadTokens ?? 0, t.preEditPromptTokens ?? 0);
}

/** The "**Totals:** …" line both renders print — one home so field order, units, and the ·
 * separators cannot drift between the day report and the --since window. `tail` carries the
 * cells only one shape has: the day report's features/bugs counts and the filing counts
 * (a sub-day window cannot subdivide their day-granular dates, so the --since render passes
 * nothing). */
function totalsLine(t: ReportTotals, tail = ""): string {
  const promptCell =
    t.promptTokens && t.promptTokens > 0
      ? ` · ${compactTokens(t.promptTokens)} prompt tokens${promptTokenCaveat(t)}`
      : "";
  const failedCell = (t.failedRuns ?? 0) > 0 ? ` · ${plural(t.failedRuns!, "failed run")}` : "";
  return `**Totals:** ${compactTokens(t.tokensOut)} output tokens${promptCell} · ${t.runs} runs${failedCell} · ${t.commits} commits · ${usd(t.costUsd)}${tail}`;
}

/** The "of which merge runs …" line under a totals line — one home for the merge share's
 * wording. The caller decides when it prints: zero-means-absent, so a team with no merge
 * spend renders exactly as before (the budget charges the merge slot's runs too, so the
 * totals include them — this line says how much of the spend was reviewer + conflict
 * resolution work). */
function mergeShareLine(t: ReportTotals): string {
  const failed = (t.mergeFailed ?? 0) > 0 ? ` (${t.mergeFailed} failed)` : "";
  return `of which merge runs: ${t.mergeRuns} runs${failed} · ${compactTokens(t.mergeTokens)} tokens · ${usd(t.mergeCostUsd)} (reviewer + conflict resolution)`;
}

/** A float-robust "the per-backend notional sums account for the window's total" check: the two
 * numbers fold in different orders (per-event vs per-backend-then-summed), so their float traces
 * need not coincide exactly even when every subscription event is attributed — the gap lands
 * around machine epsilon. A small relative slack absorbs that reordering noise, while a genuinely
 * partial map (an unattributed subscription merge, or a legacy event with no agent) is off by a
 * real, much larger amount and must fall back to the generic line. */
function notionalSumsCoverTotal(summed: number, total: number): boolean {
  return Math.abs(summed - total) <= 1e-9 * Math.max(1, Math.abs(total));
}

/** The notional-spend line(s) (plans/agent-backends.md part 6a, codex-backend.md part 3d/9):
 * the API-equivalent cost of subscription runs folded into the window. Never part of the
 * totals' costUsd, because a subscription run is exempt from the daily dollar cap; the caller
 * prints it only when a subscription run actually folded in (zero means absent, like the merge
 * line), so an API-only team's report is unchanged. When the window's notional spend fully
 * decomposes into backends, one labeled line names each backend — including a single non-claude
 * backend (a codex-only window), so a codex team's line never reads "claude". A claude-only
 * account, an old-log window, or unattributed merge spend keeps one generic lowercase "claude
 * subscription" line — byte-identical to the pre-codex render. */
function notionalLines(t: ReportTotals): string[] {
  const total = t.notionalCostUsd ?? 0;
  const byBackend = t.notionalByBackend ?? {};
  const backends = Object.entries(byBackend).filter(([, c]) => c > 0);
  const summed = backends.reduce((n, [, c]) => n + c, 0);
  // A single fully-attributed claude account collapses to the generic line (its true or
  // fallback backend is claude, and the capitalization keeps old/byte-identical output);
  // every other fully-attributed window — multi-backend, or a single codex/other backend —
  // names each backend on its own line.
  const singleClaude = backends.length === 1 && backends[0]?.[0] === "claude";
  if (notionalSumsCoverTotal(summed, total) && !singleClaude) {
    return backends.map(
      ([backend, c]) => `${backendDisplayName(backend)} subscription, API-equivalent: ${usd(c)} estimated`,
    );
  }
  return [`claude subscription, API-equivalent: ${usd(total)} estimated`];
}

/** The scope note a `--role` report prints: merge runs belong to the merge slot and the
 * day-granular backlog tallies (features done / bugs fixed / plans added / bugs filed) come
 * from day-granular backlog-file dates, so none can
 * be scoped to a role and all are omitted from the scoped totals. Shared by the day and
 * --since renders so the two say the same thing. */
const ROLE_SCOPE_NOTE =
  "role scope: merge runs and backlog tallies (features done / bugs fixed / plans added / bugs filed) are team-wide and omitted";

/** The held-by-gates line both report shapes print, in the gate's fixed order:
 * `**Held by gates:** budget 2h · quiet hours 8h · disk floor 30m · maintenance 1h`.
 * One home so the day report and the --since window cannot drift on the order, the labels or
 * the omission predicate; a window with no gate hold prints nothing. */
function heldByGatesLine(t: ReportTotals): string | undefined {
  const held = t.heldByGateMs;
  if (held === undefined) return undefined;
  const parts: string[] = [];
  const labels: Record<GateId, string> = {
    budget: "budget",
    "quiet-hours": "quiet hours",
    disk: "disk floor",
    maintenance: "maintenance",
  };
  for (const p of GATE_HOLD_PAIRS) {
    const ms = held[p.id];
    if (ms !== undefined && ms > 0) parts.push(`${labels[p.id]} ${spanLabel(ms)}`);
  }
  return parts.length > 0 ? `**Held by gates:** ${parts.join(" · ")}` : undefined;
}

/** The shared core of the held-by-role-caps and held-by-provider-holds lines: rank a name-keyed
 * hold map by held ms descending then name ascending, render each positive entry as `name span`,
 * and print `**Title:** entries joined by ` · `; a window with no hold prints nothing. One home
 * so the two lines (and the day report vs the --since window that share each) cannot drift on
 * the order, the entry shape or the omission predicate. */
function rankedHoldLine(title: string, held: Record<string, number> | undefined): string | undefined {
  if (held === undefined) return undefined;
  const parts: string[] = [];
  const ranked = Object.entries(held)
    .filter(([, ms]) => ms > 0)
    .sort(([a, am], [b, bm]) => bm - am || (a < b ? -1 : a > b ? 1 : 0));
  for (const [name, ms] of ranked) parts.push(`${name} ${spanLabel(ms)}`);
  return parts.length > 0 ? `**${title}:** ${parts.join(" · ")}` : undefined;
}

/** The held-by-role-caps line both report shapes print, ranked by held ms descending then role
 * name ascending: `**Held by role caps:** feature 2h · bugfix 30m`. The totals builder omits
 * the key on a scoped report. */
function heldByRoleCapsLine(t: ReportTotals): string | undefined {
  return rankedHoldLine("Held by role caps", t.heldByRoleCapMs);
}

/** The held-by-provider-holds line both report shapes print, ranked by held ms descending then
 * provider name ascending: `**Held by provider holds:** default 2h · deepinfra 30m`. Team-only:
 * the totals builder omits the key on a scoped report. */
function heldByProviderHoldsLine(t: ReportTotals): string | undefined {
  return rankedHoldLine("Held by provider holds", t.heldByProviderMs);
}

/** The summary block both report shapes print, in the same order: the totals line (carrying
 * the caller's extra `tail` cells), the prior-window comparison line, the held-by-gates line
 * when any gate held, the held-by-role-caps line when any role was held, the
 * held-by-provider-holds line when any provider held, the merge-share line
 * and the notional line when each is nonzero
 * (zero means absent, so an API-only or merge-free window renders as before), and the
 * role-scope note when the report is scoped. One home so the day report and the --since window
 * cannot drift on the order, the omission predicates, or the scope note. */
export function pushReportSummary(
  lines: string[],
  t: ReportTotals,
  tail = "",
  scoped = false,
  priorLine?: string,
): void {
  lines.push(totalsLine(t, tail));
  if (priorLine !== undefined) lines.push(priorLine);
  const gatesLine = heldByGatesLine(t);
  if (gatesLine !== undefined) lines.push(gatesLine);
  const roleCapsLine = heldByRoleCapsLine(t);
  if (roleCapsLine !== undefined) lines.push(roleCapsLine);
  const providerHoldsLine = heldByProviderHoldsLine(t);
  if (providerHoldsLine !== undefined) lines.push(providerHoldsLine);
  if (t.mergeRuns > 0) lines.push(mergeShareLine(t));
  if ((t.notionalCostUsd ?? 0) > 0) lines.push(...notionalLines(t));
  if (scoped) lines.push(ROLE_SCOPE_NOTE);
}

/** Rank one cost map against a base-keyed commits map into cost-per-commit output: the shared
 * core of the day and --since cost-per-commit lines. `cost` is expected base-role keyed (the
 * day caller folds per day, the --since caller via `foldBaseRoles`); commits are base-role
 * keyed. `merged` is [role, cost per commit, commits] for roles with both, ranked by cost per
 * commit desc then name asc; `idle` is roles that spent and merged nothing, ranked by spend.
 * A role with commits but no spend appears in neither list. */
export function costPerCommitPairsFrom(
  cost: Record<string, number>,
  commits: Record<string, number>,
): { mergeDone: [string, number, number][]; idle: [string, number][] } {
  const mergeDone: [string, number, number][] = [];
  const idleCost: [string, number][] = [];
  for (const [role, c] of Object.entries(cost)) {
    if (c <= 0) continue;
    const n = commits[role] ?? 0;
    if (n > 0) mergeDone.push([role, c / n, n]);
    else idleCost.push([role, c]);
  }
  sortByValueDesc(mergeDone);
  return { mergeDone, idle: rankCountEntries(idleCost) };
}

/** The day caller of the cost-per-commit core: aggregate each day's role-id-keyed spend map
 * under its raw role id, then fold the whole map through its base role (so `feature-2` joins
 * `feature`) once via the shared foldBaseRoles — addition is associative and the fold is
 * deterministic, so this is the same total the --since caller's single fold reaches — and
 * aggregate the base-keyed commitsByRole, then hand both to `costPerCommitPairsFrom`. `pick`
 * selects the per-role-id spend map; merge spend (the reviewer's) and notional subscription
 * spend stay out by default, matching `**Cost by role:**`. */
function costPerCommitPairs(
  series: ReportDay[],
  pick: (d: ReportDay) => Record<string, number> = (d) => d.costByRole,
): { mergeDone: [string, number, number][]; idle: [string, number][] } {
  const cost: Record<string, number> = {};
  const commits: Record<string, number> = {};
  for (const d of series) {
    for (const [id, c] of Object.entries(pick(d))) addTo(cost, id, c);
    for (const [role, n] of Object.entries(d.commitsByRole ?? {})) addTo(commits, role, n);
  }
  return costPerCommitPairsFrom(foldBaseRoles(cost), commits);
}

/** One `**<label>:** …` line from costPerCommitPairs output; `-` when there is nothing. */
export function costPerCommitLine(label: string, pairs: ReturnType<typeof costPerCommitPairs>): string {
  const parts = [
    ...pairs.mergeDone.map(([r, per, n]) => `${r} — ${usd(per)} (${n})`),
    ...pairs.idle.map(([r, c]) => `${r} — ${usd(c)}, no commits`),
  ];
  return `**${label}:** ${parts.length === 0 ? "-" : parts.join(" · ")}`;
}

/** The title, window line, optional role line, then the report summary line. */
function pushReportHeader(lines: string[], data: ReportData): void {
  lines.push("# tumwater usage report");
  lines.push("");
  lines.push(reportWindow(data.from, data.to, data.days, EVENTS_LOG_BASENAME, eventsRotationLabel()));
  if (data.role !== undefined) lines.push(`role: ${data.role}`);
  lines.push("");
  const t = data.totals;
  // A role-scoped report drops the team-only features/bugs and filing cells from the totals
  // line — their dates carry no role — and states the omission through ROLE_SCOPE_NOTE below.
  const openedTail =
    (t.plansAdded ?? 0) + (t.bugsFiled ?? 0) > 0
      ? ` · ${t.plansAdded ?? 0} plans added · ${t.bugsFiled ?? 0} bugs filed`
      : "";
  const tail =
    data.role === undefined
      ? ` · ${t.featuresDone} features done · ${t.bugsFixed} bugs fixed${openedTail}`
      : "";
  pushReportSummary(lines, t, tail, data.role !== undefined);
  lines.push("");
}

/** The day-by-day window table (day, tokens out, runs, commits, cost) and its blank line. */
function pushReportSeriesTable(lines: string[], data: ReportData): void {
  const maxTokens = data.series.reduce((m, d) => Math.max(m, d.tokensOut), 0);
  lines.push(
    ...markdownTable(
      ["day", "tokens out", "runs", "commits", "cost"],
      data.series.map((d) => {
        const runs = sumValues(d.runsByRole);
        const w = maxTokens > 0 ? barWidth(d.tokensOut, maxTokens) : 0;
        const bar = w > 0 ? ` ${"█".repeat(w)}` : ""; // Zero days carry no bar (and no stray space).
        return [monthDay(d.date), `${compactTokens(d.tokensOut)}${bar}`, String(runs), String(d.commits), usd(d.costUsd)];
      }),
      ["left", "right", "right", "right", "right"],
    ),
  );
  lines.push("");
}

/** The per-role runs/tokens/prompt/cost breakdown lines. */
function pushReportRoleLines(lines: string[], data: ReportData): void {
  lines.push(rankedRoleLine("Runs by role", rankedBy(data.series, "runsByRole"), String));
  // The same breakdown for output tokens (the resource the budget charges): window totals per
  // role from tokensByRole, ranked like the runs line. Zero-token roles are omitted; an
  // all-zero window renders "-" like the runs line.
  pushRankedRoleLine(lines, "Tokens by role", rankedBy(data.series, "tokensByRole"), compactTokens);
  // The input side of that same bill, straight after the output-token line: each role's prompt
  // totals and, when some run reported a cache read, the share of them served from cache — so
  // the same report that says who burned output tokens also says whose prompts are cached.
  lines.push(
    promptTokensLine(
      rankedBy(data.series, "promptTokensByRole"),
      rankedBy(data.series, "cacheReadTokensByRole"),
      rankedBy(data.series, "preEditPromptTokensByRole"),
    ),
  );
  // The same breakdown for spend: window totals per role from costByRole, ranked by spend
  // desc then name asc — spend is what the operator acts on (an operator tuning per-role
  // intervals wants the burning role first, not the busiest one). Zero-spend roles are
  // omitted; an all-zero window renders "-" like the runs line.
  pushRankedRoleLine(lines, "Cost by role", rankedBy(data.series, "costByRole"), usd);
}

/** The team-only per-provider and per-model breakdown lines. */
function pushReportProviderLines(lines: string[], data: ReportData): void {
  // The same breakdown per PROVIDER (plans: per-provider spend): which seam of a mixed team
  // spent what, straight from the events' providerCost maps (run_end's own runs and the
  // merge's reviewer seam). Gated to the team report — a provider is not a role, so a
  // role-scoped report omits it (ROLE_SCOPE_NOTE covers the omission). Zero-means-absent: a
  // window with no provider spend prints no line. Ranked and formatted exactly like Cost by
  // role.
  if (data.role === undefined) {
    pushCostAndNotionalLines(
      lines,
      () => rankedBy(data.series, "costByProvider"),
      () => rankedBy(data.series, "notionalByProvider"),
    );
    // The per-model breakdown (each line the model twin of a role line above), gated to the
    // team report like the provider lines: a model is not a role, so a role-scoped report
    // omits it (ROLE_SCOPE_NOTE covers the omission).
    pushModelBreakdownLines(lines, (field) => rankedBy(data.series, field));
  }
}

/** The per-role map fields the friction breakdown reads — the same field names on ReportDay
 * (each optional, zero-means-absent) and SinceReport, so one table drives both renders' lines. */
type FrictionField =
  | "rejectionsByRole"
  | "postMergeRejectionsByRole"
  | "droppedReviewsByRole"
  | "revisionsByRole"
  | "refusalsByRole"
  | "compactionsByRole"
  | "checkpointCompactionsByRole"
  | "failedRunsByRole"
  | "cutOffRunsByRole"
  | "selfCheckRevertedRunsByRole"
  | "highFrictionRunsByRole"
  | "imageReroutesByRole";

/** The review-friction and outright-failure lines both reports print, in order: the label, the
 * per-role map field it reads, and whether the line is zero-means-absent (`present: true` —
 * pushPresentRankedLine prints nothing for an all-zero window) or always printed (a "-" cell —
 * pushRankedRoleLine). The per-line history each comment used to carry: rejections and their
 * afterMerge subset, dropped post-merge reviews, revisions, refusals, the compaction counts
 * (a session rewritten mid-run; the checkpoint-driven share of them, pi backend only), the
 * error-class failed runs (burned agent time, merged nothing, never through review), cut-off
 * runs, self-check reverts, high-friction runs, and image reroutes. */
const FRICTION_LINES: readonly { label: string; field: FrictionField; present: boolean }[] = [
  { label: "Rejections by role", field: "rejectionsByRole", present: false },
  { label: "Post-merge rejections by role", field: "postMergeRejectionsByRole", present: false },
  { label: "Dropped post-merge reviews by role", field: "droppedReviewsByRole", present: true },
  { label: "Revisions by role", field: "revisionsByRole", present: false },
  { label: "Refusals by role", field: "refusalsByRole", present: false },
  { label: "Compactions by role", field: "compactionsByRole", present: true },
  { label: "Checkpoint compactions by role", field: "checkpointCompactionsByRole", present: true },
  { label: "Failed runs by role", field: "failedRunsByRole", present: false },
  { label: "Cut-off runs by role", field: "cutOffRunsByRole", present: true },
  { label: "Self-check reverted runs by role", field: "selfCheckRevertedRunsByRole", present: true },
  { label: "High-friction runs by role", field: "highFrictionRunsByRole", present: true },
  { label: "Image reroutes by role", field: "imageReroutesByRole", present: false },
];

/** Push the friction breakdown lines in FRICTION_LINES order. The ranker thunk lets the day
 * path (rankedBy over the series) and the --since path (rankedRoleMap over the window's own
 * maps) rank their own maps, so the labels, the order and the present/always split cannot
 * drift between the two reports — the same reason pushPresentPromptTokensLine takes thunks. */
export function pushFrictionLines(
  lines: string[],
  rank: (field: FrictionField) => [string, number][],
): void {
  for (const { label, field, present } of FRICTION_LINES) {
    const pairs = rank(field);
    if (present) pushPresentRankedLine(lines, label, pairs);
    else pushRankedRoleLine(lines, label, pairs);
  }
}

/** The per-model map fields the model breakdown reads — the same field names on ReportDay
 * (each optional, zero-means-absent) and SinceReport, so one ranker drives both renders'
 * lines, like the friction breakdown's FrictionField. */
type ModelBreakdownField =
  | "runsByModel"
  | "failedRunsByModel"
  | "tokensByModel"
  | "promptTokensByModel"
  | "cacheReadTokensByModel"
  | "preEditPromptTokensByModel"
  | "costByModel"
  | "notionalByModel"
  | "cutOffRunsByModel"
  | "selfCheckRevertedRunsByModel"
  | "compactionsByModel"
  | "checkpointCompactionsByModel";

/** The team-only per-model breakdown lines the day report and the --since window print in
 * one order: each model a run_start's agent-qualified selector — the model a team mixing
 * providers, per-role overrides and fallbacks actually ran on. Every line is
 * zero-means-absent: a window whose modelled runs reported nothing for it prints no line
 * (keeping a model-less day's output unchanged), exactly as the provider lines stay absent
 * when no provider spent. The ranker thunk lets the day path (rankedBy over the series) and
 * the --since path (rankedRoleMap over the window's own maps) rank their own maps, so the
 * labels, the order and the gates cannot drift between the two reports — the same reason
 * pushFrictionLines takes a ranker. The per-line history the two renders' comments used to
 * carry: the error-class subset of the runs line (the model twin of the role line, each
 * run_start-named selector's error-class run_end runs); the token twin (each model's share
 * of the window's output tokens, beside the runs line so a mixed team sees which exact
 * selector burned them, compactTokens formats it like Tokens by role); the prompt twin (the
 * input side of the same bill, gated zero-means-absent like the model lines around it — the
 * role prompt line always prints — its cache and pre-edit maps ranked only when the gate
 * passes); the spend twins (each run's real and notional spend attributed to the model it
 * started on, beside the runs/tokens lines so a mixed team sees which exact selector cost
 * the window, usd formats them like Cost by role); the cut-off twin (each cut-off run
 * attributed to the model its run_start named, after Estimated by model); the
 * self-check-reverted twin; and the compactions twins (a session rewritten mid-run; the
 * checkpoint-driven share of them, pi backend only). */
export function pushModelBreakdownLines(
  lines: string[],
  rank: (field: ModelBreakdownField) => [string, number][],
): void {
  pushPresentRankedLine(lines, "Runs by model", rank("runsByModel"));
  pushPresentRankedLine(lines, "Failed runs by model", rank("failedRunsByModel"));
  pushPresentRankedLine(lines, "Tokens by model", rank("tokensByModel"), compactTokens);
  pushPresentPromptTokensLine(
    lines,
    () => rank("promptTokensByModel"),
    () => rank("cacheReadTokensByModel"),
    () => rank("preEditPromptTokensByModel"),
  );
  pushCostAndNotionalLines(
    lines,
    () => rank("costByModel"),
    () => rank("notionalByModel"),
    { cost: "Cost by model", notional: "Estimated by model" },
  );
  pushPresentRankedLine(lines, "Cut-off runs by model", rank("cutOffRunsByModel"));
  pushPresentRankedLine(lines, "Self-check reverted runs by model", rank("selfCheckRevertedRunsByModel"));
  pushPresentRankedLine(lines, "Compactions by model", rank("compactionsByModel"));
  pushPresentRankedLine(lines, "Checkpoint compactions by model", rank("checkpointCompactionsByModel"));
}

/** The per-role review-friction and outright-failure lines. */
function pushReportFrictionLines(lines: string[], data: ReportData): void {
  pushFrictionLines(lines, (field) => rankedBy(data.series, field));
}

/** The team-only deferred-runs-by-reason line. */
function pushReportDeferralLines(lines: string[], data: ReportData): void {
  // Deferred maintenance runs per reason code — how many due maintenance runs stood down
  // and why, so an idle day reads as backlog-open / no-work / plans-full rather than blank,
  // the per-role breakdown of the deferred maintenances. Gated to the team report — a
  // reason is not a role (ROLE_SCOPE_NOTE covers the omission). Zero-means-absent: a window
  // with no deferral prints no line, so a deferral-free day's output is unchanged.
  if (data.role === undefined) {
    pushPresentRankedLine(lines, "Deferred runs by reason", rankedBy(data.series, "deferredByReason"));
  }
}

/** The team-only GitHub-issues outcome line, after the merge block so an operator reads what
 * the team did with a change and then what it did with the tracker. */
function pushReportGithubIssueLines(lines: string[], data: ReportData): void {
  // The mirror's outcomes over the window — issues queued to the director, closed by their
  // fix, declined, and lost upstream (the word `tumwater issues --lost` prints) — ranked count
  // desc then outcome asc, the day twin of the --since line. Gated to the team report: an
  // outcome has no role (these events' source is `tumwater`), so a role-scoped report omits it
  // like it omits the deferral and merge-reason lines. Zero-means-absent: a window that never
  // touched the tracker prints no line, so every issue-free report's output is unchanged.
  if (data.role === undefined) {
    pushPresentRankedLine(lines, "GitHub issues by outcome", rankedBy(data.series, "githubIssuesByOutcome"));
  }
}

/** The Commits-by-role line plus the team-only merge/main-red/cameo block. */
function pushReportMergeLines(lines: string[], data: ReportData): void {
  // Work ratio 4/4: the merged commits split by base role and by tier. The totals line's
  // `commits` carries the count; these lines say who made it and how much of it was work.
  lines.push(rankedRoleLine("Commits by role", rankedBy(data.series, "commitsByRole"), String));
  // The merged-outcomes split by base role: which authoring roles' changes reach main through
  // the merge slot, and — the new signal — which roles' changes bounce off the gate (a
  // merge_failed: review rejection, under-cap review, a conflict, a blocked fast-forward, a
  // shutdown abort). Gated to the team report — a role-scoped report omits merge runs
  // (they are the merge slot's, per ROLE_SCOPE_NOTE), so the per-role attribution would
  // contradict that stance. Zero-means-absent: a window with merges renders Merged by role;
  // the failures line prints only when some role actually has one.
  if (data.role === undefined) {
    const mergeDone = rankedBy(data.series, "mergedByRole");
    lines.push(rankedRoleLine("Merged by role", mergeDone, String));
    pushPresentRankedLine(lines, "Merge failures by role", rankedBy(data.series, "mergeFailedByRole"));
    // The --since reason twin, folded across the series the same way; a reason-free window
    // prints no line, so its output is byte-for-byte unchanged.
    pushPresentRankedLine(lines, "Merge failures by reason", rankedBy(data.series, "mergeFailedByReason"));
    // Per-day median passing check time, so a suite slowing over days shows; days without a
    // check are left out, and no line prints when no day has one (zero means absent).
    pushDayCameoLine(lines, data.series, "Merge check median", (d) => d.checkMedianMs);
    // Per-day count of red full-suite checks, beside the passing medians above; a day whose
    // suite went red before passing shows here. Zero-absent: no line when no day fails.
    pushDayCameoLine(lines, data.series, "Red merge checks", (d) => d.checkFailures, (n) => `×${n}`);
    // Per-day main red wall-clock, beside the red-check counts above: how long each day main
    // had its own check red (the span main had no passing full check). Team-only (main's own
    // red time, not any role's) and zero-absent: no line when no day was red.
    pushDayCameoLine(lines, data.series, "Main red", (d) => d.mainRedMs, spanLabel);
    // The day twin of the --since window's totals line: the same tests ranked across the
    // series' per-day main-red maps (Main red by test). Zero-absent: no line when no day
    // named a failing test.
    pushPresentRankedLine(lines, "Main red by test", rankedBy(data.series, "mainRedByTest"));
    // The day twin of the --since window's merges line: the same culprits ranked across the
    // series' per-day main-red maps (Main red by merge). Zero-absent: no line when no day
    // blamed a merge.
    pushPresentRankedLine(lines, "Main red by merge", rankedBy(data.series, "mainRedByCulprit"));
    pushDayCameoLine(lines, data.series, "Merge wait median", (d) => d.mergeWaitMedianMs);
    // How long the merge slot itself held each change it landed, beside the merge-wait median:
    // the queue backlog (merge wait minus slot time) apart from the slot's own review/check/
    // rebase/merge work. Team-only (the slot is the team's), omitted when no day carries one.
    pushDayCameoLine(lines, data.series, "Merge slot median", (d) => d.mergeSlotMedianMs);
    pushDayCameoLine(lines, data.series, "Run duration median", (d) => d.runMedianMs);
    // How long the review gate ran per day — how long the reviewer's verdict run(s) took —
    // beside the run/merge-wait medians; pushDayCameoLine omits the line when no day carries one.
    pushDayCameoLine(lines, data.series, "Review duration median", (d) => d.reviewMedianMs);
    pushDayCameoLine(lines, data.series, "Provider wait median", (d) => d.providerWaitMedianMs);
    pushDayCameoLine(lines, data.series, "Workspace wait median", (d) => d.slotWaitMedianMs);
    pushDayCameoLine(lines, data.series, "Check wait median", (d) => d.checkWaitMedianMs);
  }
}

/** Cost/commits tail: cost per commit, notional block, lag, validation gaps, sparse note. */
function pushReportTail(lines: string[], data: ReportData): void {
  const t = data.totals;
  lines.push(costPerCommitLine("Cost per commit", costPerCommitPairs(data.series)));
  // Subscription spend is notional: its own two lines, only when the window has any.
  if ((t.notionalCostUsd ?? 0) > 0) {
    const notionalOf = (d: ReportDay): Record<string, number> => d.notionalByRole ?? {};
    pushRankedRoleLine(lines, "Estimated by role", rankedRoleTotals(data.series, notionalOf), usd);
    lines.push(costPerCommitLine("Estimated per commit", costPerCommitPairs(data.series, notionalOf)));
  }
  // Commits per backlog item is day-granular backlog data (features done + bugs fixed), so it
  // belongs only to the day report; zero items means the denominator is absent, not NaN.
  const items = t.featuresDone + t.bugsFixed;
  const perItem = items > 0 ? ` · ${(t.commits / items).toFixed(1)} commits per backlog item` : "";
  lines.push(`**Commits:** ${t.workCommits ?? 0} work / ${t.maintenanceCommits ?? 0} maintenance${perItem}`);
  // How long each finished plan or bug waited from filing to done, per completion day — the
  // median backlog age at which the day's items closed. Team-only (a lag has no role) and
  // zero-means-absent: no line when no day carries one. Values are whole days from
  // daysBetween, so a plain `${n}d` is exact where dayCameoLine's default shortSpanPhrase would
  // print minutes.
  if (data.role === undefined) {
    const lags = data.series.flatMap((d) =>
      d.backlogLagMedianDays === undefined
        ? []
        : [`${monthDay(d.date)} ${d.backlogLagMedianDays}d`],
    );
    if (lags.length > 0) lines.push(`**Backlog lag median:** ${lags.join(" · ")}`);
  }
  // Where the bugfix work was hardest to confirm: the window's fixed bugs tallied by their
  // `Validation gap` tag, so the team can see where its own test infrastructure was weakest
  // (recorded first, consumed now). Team-only (a tag has no role) and zero-means-absent: no
  // line and no totals key for a role-scoped report or a window with no tagged fixed bug.
  if (data.role === undefined && t.validationGapsByTag && Object.keys(t.validationGapsByTag).length > 0) {
    lines.push(rankedRoleLine("Validation gaps", rankedRoleMap(t.validationGapsByTag), String));
  }
  // The shared SPARSE_WINDOW_NOTE (one voice across the report's two windows and the other
  // windowed renders): covered is false only when events were aggregated from a log whose
  // oldest retained event lies inside the window, so the hedged sentence stays true whenever
  // it prints — an empty or fully covered log never claims a history it cannot see.
  if (!data.coversFullWindow) lines.push("", SPARSE_WINDOW_NOTE);
}

/** Render a report as Markdown — the pinned shape the CLI prints and the usage pane
 * (report 3/3) reuses; the GUI tab (report 2/3) renders its own SVG charts from the same
 * ReportData instead. Pure function of ReportData: no I/O, no clock reads. */
export function renderReportMarkdown(data: ReportData): string {
  const lines: string[] = [];
  pushReportHeader(lines, data);
  pushReportSeriesTable(lines, data);
  pushReportRoleLines(lines, data);
  pushReportProviderLines(lines, data);
  pushReportFrictionLines(lines, data);
  pushReportDeferralLines(lines, data);
  pushReportMergeLines(lines, data);
  pushReportGithubIssueLines(lines, data);
  pushReportTail(lines, data);
  return lines.join("\n");
}
