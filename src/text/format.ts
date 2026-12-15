import { textOr } from "./text.js";

/** Shared number, money, and hash FORMATS for human-facing text — the display layer's token
 * counts (compactTokens), abbreviated commit hashes (shortSha), and money strings (usd,
 * usdCap). Split from text.ts beside the other single-format homes it already names:
 * datetime.ts (dates and durations), text-width.ts (terminal-column geometry), and text/phrases.ts
 * (wording fragments). Presentation only: depends on node built-ins alone, so any layer
 * (harness or observer) can import it — and each format lives in exactly one place so the
 * abbreviation length, decimal width, and compaction thresholds cannot drift per consumer. */

/** Append a section note to a running prompt, separated from what precedes it by a blank line.
 * The run and authoring-run prompt assemblers (run-prompt.ts, runner-apply.ts,
 * runner-leftover-recovery.ts, run-resume.ts) build a prompt by stacking nameless sections —
 * assignment, held-entry, conflict-discard, conflict-handback and cut-off notes appended this
 * way. The rejected-review and revision notes deliberately LEAD the run instead
 * (prependPromptNote, plans/reviewer-as-role.md part 4/4) so the author cannot miss them. This
 * is the single append so the `\n\n` section separator stays in one place. The note is appended
 * unconditionally, exactly as the call sites appended the literal, so behavior is unchanged for
 * any note. */
export function appendPromptNote(prompt: string, note: string): string {
  return `${prompt}\n\n${note}`;
}

/** Prepend a section note to a running prompt, separated from what follows by a blank line — the
 * mirror of appendPromptNote, used where a note must LEAD the charter rather than trail it: the
 * rejected-review note (run-prompt.ts, runner-apply.ts) and the revision note
 * (runner-apply.ts) of plans/reviewer-as-role.md part 4/4, which the author must not miss. This
 * is the single prepend so the `\n\n` section separator stays in one place, the same way
 * appendPromptNote owns the append side. */
export function prependPromptNote(prompt: string, note: string): string {
  return `${note}\n\n${prompt}`;
}

/** A list joined into one string when it holds anything, else a fallback sentence — the single
 * home of the `lines.length ? lines.join(sep) : empty` fold the operator surfaces repeat:
 * the change diff's `no pending changes` (change-render.ts), the backlog-commit flash's
 * nothing-to-commit line (doctor-backlog.ts). One place so the
 * separator and the empty-wording cannot drift per consumer. */
export function joinOr(lines: readonly string[], sep: string, empty: string): string {
  return lines.length > 0 ? lines.join(sep) : empty;
}

/** Compact token count for tight table cells and commit trailers — bare integers below
 * 10,000, one-decimal k at and above 10,000, one-decimal M at and above 1,000,000. The single
 * home of the token display format shared by the status table's gen/peak-ctx columns and the
 * commit trailer's ctx field — pinned here so those surfaces cannot drift even though they
 * live in different modules. */
export function compactTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  return n >= 10_000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

/** A numerator's share of its denominator as a whole percent — `Math.round((100 * part) /
 * whole)`, floor-free rounded. The single home of the whole-percent share so the peak-ctx
 * share (contextShareLabel), the usage report's `% cached` cell, and the `history` header's
 * `% cached` share all round identically. Callers must keep each rendering's whole>-0 guard
 * (and the omit-when-zero convention) at their own site, so a zero/unknown denominator is
 * never fed here. */
export function wholePercent(part: number, whole: number): number {
  return Math.round((100 * part) / whole);
}

/** The prompt-share parenthetical — ` (12% cached · 4% pre-edit)` — the one home of the clause
 * five surfaces append after a prompt-token reading. Each share is clamped to the prompt
 * total so a miscounted sub-count never prints above 100%, a zero share prints nothing
 * (zero-means-absent), and the two render in cache-then-pre-edit order joined with " · ". A
 * prompt total that is not positive, or shares that are both zero, yields exactly "" so the
 * reading stays byte-identical. Read by runPromptSuffix (events/event-format-run.ts),
 * runUsageText (events/event-format-fragments.ts), promptFragment (team-cli.ts), promptCell
 * (ui/status-model.ts), and spendLine (roles/role-render.ts). Deliberately not this — different
 * labels and shapes: the report's "% before first edit" caveat (report-render.ts's
 * promptShareCaveat), the --since line's pair form (report-since-render.ts), the run-detail
 * header's cached-only clause (run-detail-render.ts's runPromptCell), and the GUI's browser-side
 * twins (gui-client-team.ts, gui-client-report.ts, gui-client-drawer-config.ts). */
export function promptShareParenthetical(prompt: number, cache: number, preEdit: number): string {
  if (!(prompt > 0)) return "";
  const shares: string[] = [];
  if (cache > 0) shares.push(`${wholePercent(Math.min(cache, prompt), prompt)}% cached`);
  if (preEdit > 0) shares.push(`${wholePercent(Math.min(preEdit, prompt), prompt)}% pre-edit`);
  return shares.length > 0 ? ` (${shares.join(" · ")})` : "";
}

/** A peak context reading its share of the role's declared context window (`110.0k (84%)`) —
 * the single home of the share format so the status table's `peak ctx` cell, the GUI/`status
 * --json` role payload, the dashboard role drawer, and the `history <role> <n>` summary header
 * all render a peak against a window identically. When the window is unknown
 * (null/undefined/0) or the peak is 0 there is no meaningful share, so it returns exactly
 * `compactTokens(peakTokens)` — the bare peak today's surfaces print. The percentage is
 * floor-free rounded via wholePercent, the shared whole-percent home. */
export function contextShareLabel(peakTokens: number, windowTokens?: number | null): string {
  if (!windowTokens || !peakTokens) return compactTokens(peakTokens);
  return `${compactTokens(peakTokens)} (${wholePercent(peakTokens, windowTokens)}%)`;
}
/** The abbreviated form of a commit hash for human-facing text — its first 8 characters.
 * The single home of this format: the event feed's merged/review lines and the review gate's
 * discard warning all render hashes through it, so the abbreviation length cannot drift per
 * consumer. Takes unknown because harness events carry their fields loosely typed (the
 * index signature): a string or finite number abbreviates as the inline `String(…).slice(0, 8)`
 * did before, while a missing or foreign value reads as "?" (textOr), never String(undefined)'s
 * literal "undefined". */
export function shortSha(sha: unknown): string {
  return textOr(sha).slice(0, 8);
}

/** The ci surfaces' abbreviation: a commit sha or lock hash named by its first 7 characters —
 * one home so the length cannot drift per consumer. Readers: observer/ci-parity.ts (the parity
 * block's tip and lock hash), observer/remote-ci.ts (its prompt block's sha), ui/badges.ts
 * (remoteCiBadge), roles/role-render.ts (inspectCiParityLines). String input only: each surface
 * keeps its own absent-value placeholder (the badge's empty string, the prompt block's "?").
 * The event feed's and the doctor's hash abbreviation is `shortSha`'s 8-character format, a
 * different convention pinned separately (INV-AA2 vs INV-AA7). The remaining `slice(0, 7)` sites
 * — backlog/backlog-pending.ts and stage/stage-backlog-checks.ts — are non-ci contexts and stay
 * inline deliberately; they are not ci surfaces and this helper does not bind them. */
export function shortCiId(id: string): string {
  return id.slice(0, 7);
}

/** A USD amount with its dollar sign and exactly two decimals ($12.34) — the single home of
 * the cents-pinned money format shared by the event feed's budget/usage lines
 * (event-format-budget.ts and event-format-fragments.ts), the status table's cost/today cells
 * plus totals row (status-render.ts), and the usage
 * report's totals line plus per-day cost column (report-render.ts), so the decimal width cannot
 * drift per consumer. The cap variant that drops whole-dollar `.00` is a different
 * format (`usdCap` below); the GUI's row cells still format money from their own inline JS (a
 * separate runtime that cannot import TypeScript), while header badges like `budgetBadge`
 * arrive preformatted. */
export function usd(n: number): string {
  return `$${n.toFixed(2)}`;
}

/** A USD cap for display: whole dollars stay bare ($50), fractional ones keep their cents
 * ($12.34) — the budget badge reads `· budget: $12.34/$50 today`. The single home of the
 * drop-`.00` rule, shared by badges.ts's `budgetBadge` and the other cap renders so they
 * cannot drift (the GUI renders the same rule from its own JS copy in gui-client.ts: a
 * separate runtime that cannot import TypeScript). */
export function usdCap(n: number): string {
  return `$${n.toFixed(2).replace(/\.00$/, "")}`;
}

/** A disk size in GB for display: one decimal and the unit (`12.3 GB`) — the single home of
 * the disk-size format shared by the event feed's disk lines (event-format-resource.ts),
 * the status header's disk badge (badges.ts's `diskBadge`), the team's low-disk alert
 * (team-alert-status.ts), the doctor's disk check detail (doctor-project-checks.ts), and
 * `tumwater reclaim`'s freed-size line (operator-intent.ts), so the decimal width and unit
 * cannot drift per consumer. A caller reading the value from an untrusted event field applies
 * event-format-fragments.ts's `gigabytes` wrapper (finiteNumber's corrupt-field rule) over
 * this. */
export function formatGB(n: number): string {
  return `${n.toFixed(1)} GB`;
}

/** A byte count for display, picking the largest of the B/KB/MB/GB tiers so the unit keeps the
 * number small (`2.0 KB`, `1.5 MB`) — one decimal everywhere. The single home of the tiered
 * byte format shared by the doctor's claude transcript size (doctor-checks.ts's `formatBytes`)
 * and the opencode db/spill sizes (doctor-opencode-checks.ts's `opencodeStorageNote`), so the
 * tiers and
 * decimal width cannot drift per consumer. Distinct from `formatGB` above, which always renders
 * a disk size in GB regardless of magnitude. The GUI's file-size label still formats from its
 * own inline JS in gui-client-composer.ts: a separate runtime that cannot import TypeScript. */
export function formatBytes(n: number): string {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

/** A token-count context window with its unit, thousands-separated (`128,000-token window`) —
 * the single home of this format shared by the doctor's codex and opencode model checks
 * (doctor-codex-checks.ts, doctor-opencode-checks.ts), each of which renders a cataloged
 * model's window this way, so the separator and the "-token window" unit cannot drift per
 * consumer. The separating comma is the caller's to add when the label follows a price
 * (opencode's `, ${tokenWindowLabel(…)}`). */
export function tokenWindowLabel(n: number): string {
  return `${n.toLocaleString("en-US")}-token window`;
}
