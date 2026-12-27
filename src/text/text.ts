/** Shared text-shaping helpers for human-facing one-line text — the observability layer's
 * display labels (live progress, transcripts), run commit subjects and body fields, and
 * build-check reason lines: whitespace collapsing, ellipsis truncation, and plain-decimal
 * integer parsing. (Number, money, and hash formats — compactTokens, shortSha, usd, usdCap —
 * live in format.ts; local date/time formatting and calendar-day arithmetic live in
 * datetime.ts; terminal-column geometry — the wcwidth table and the displayWidth/
 * padToWidth/clipToWidth clippers — lives in text-width.ts; the team's shared wording
 * fragments — the red-main phrase, the pause-reason suffix, the hold, budget, and backend
 * phrasings, tool-call labels — live in text/phrases.ts; the did-you-mean suggestion layer —
 * suggestClosest, didYouMean, typoSuffix — lives in text/suggest.ts; the Markdown table
 * builder — markdownTable, ColumnAlign — lives in text/markdown.ts.) Presentation only:
 * depends on node built-ins alone, so any layer (harness or observer) can import it without
 * reaching into another module's internals — and the collapse/truncation/compaction/
 * abbreviation semantics live in exactly one place instead of drifting per consumer. */

import { distinctOrdered } from "../collections.js";

/** Collapse every run of whitespace to a single space and trim both ends — the shape every
 * one-line label takes before display (multi-line pi text, command strings, error messages). */
export function collapseWhitespace(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/** Strip the terminal control characters an untrusted string (a model reply, a repo file, a
 * subprocess error) could otherwise use to drive the operator's terminal: every C0 control
 * except the two layout characters `\n` and `\t`, DEL (U+007F), and the C1 block
 * (U+0080–U+009F, which includes the single-byte CSI introducer U+009B). ESC (U+001B) is
 * removed with the rest, so an OSC 52 clipboard write, a CSI cursor/title sequence, or a bare
 * carriage-return overwrite cannot survive. Applied at the terminal display boundaries — the
 * CLI's say() and fail() — never to data (event JSON, statusPayload),
 * so machine-readable output stays byte-exact. */
export function stripTerminalControls(s: string): string {
  return s.replace(/[\u0000-\u0008\u000b-\u001f\u007f\u0080-\u009f]/g, "");
}

/** An untrusted JSON field rendered as display text: a string as-is, a finite number as its
 * decimal text, and anything else (absent, null, a boolean/object/array, NaN/Infinity) as
 * `fallback` — "?" by default, the same corrupt-value stand-in eventRole/outcomeText use.
 * The one home of the "a torn or hand-edited field reads as a visible placeholder, never
 * String(undefined)'s literal 'undefined'" coercion the event feed's free-text fields and
 * shortSha apply. Numbers stay admitted because events legitimately carry numeric fields
 * (a run number, a pid) that a display line renders as text. */
export function textOr(value: unknown, fallback = "?"): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return fallback;
}

/** The human-facing message of whatever was thrown: its `.message` when it is an Error,
 * `String(err)` otherwise (a thrown string or other value). Every catch site that surfaces a
 * failure as text renders unknown throws through this one coercion instead of repeating the
 * instanceof check per consumer. */
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** The first line of `errorMessage(err)`, trimmed: the one-line form a status reason carries
 * when git's multi-line stderr would swamp it. Used by the fast-forward and archive-commit
 * failure reasons. */
export function errorFirstLine(err: unknown): string {
  return errorMessage(err).trim().split("\n")[0] as string;
}

/** `s` with every regex metacharacter escaped, so it can be dropped into a `RegExp` and match
 * only its literal text — the one spelling of the standard `replace(/[.*+?^${}()|[\]\\]/g,
 * "\\$&")` escape, previously repeated at every site that turned an untrusted string (a
 * provider id, a series/held-tag prefix, a role-note token, a config fragment) into a
 * word-bounded or anchored match. Careful callers build `new RegExp(escapeRegExp(s))` and then
 * append the boundaries (`\\b`, `^`, `)`) they want on top; this helper escapes only, never
 * anchors, so the caller keeps control of the surrounding pattern. The presentation-only
 * contract is inherited from the module: node built-ins alone, so any layer can import it. */
export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The first line of `body` whose trimmed form satisfies `pred`, trimmed; undefined when no
 * line does. The one home of the split-trim-find idiom; firstTrimmedLineStartingWith, the
 * backlog's needsReviewNote and firstBodySuffix build on it. */
export function firstTrimmedLineMatching(
  body: string,
  pred: (trimmedLine: string) => boolean,
): string | undefined {
  return body.split("\n").map((l) => l.trim()).find(pred);
}

/** The first line of `body` that begins with `prefix` once trimmed, trimmed; undefined when no
 * line does. Used by the backlog's hold-note text and the answered-question preview. */
export function firstTrimmedLineStartingWith(body: string, prefix: string): string | undefined {
  return firstTrimmedLineMatching(body, (l) => l.startsWith(prefix));
}

/** The error message's " (got …)" value suffix, spelled one way everywhere: JSON.stringify for
 * the value's debug form, wrapped in the established parenthetical. The human-facing
 * validation errors that echo back a rejected value with this suffix — the CLI flag
 * parsers (cli/cli-args, cli/cli-command-args), the GUI's request validators (gui/gui-args,
 * gui/gui-endpoint-commands), and quiet-hours' window checks — append
 * this one helper, so the "got" wording and its quoting cannot drift between surfaces.
 * (Deliberately different suffixes: config-field-checks's show() truncates long config values
 * before the parenthetical, and cli/cli-args.ts's duration cap renders the value through
 * durationLabel — neither fits a plain stringify.) A missing value
 * (undefined) appends nothing, since ` (got undefined)` would name a field the request never
 * carried; null still prints ` (got null)`, a value the request did carry. */
export function gotSuffix(v: unknown): string {
  return v === undefined ? "" : ` (got ${JSON.stringify(v)})`;
}

/** Is `v` a string with non-whitespace content — the "field carries something usable" guard every
 * structural read of an unknown-typed JSON field applies (a blank or whitespace-only string reads
 * as unset, exactly like a wrong type or a missing key). A type predicate, so a true answer also
 * narrows `v` to `string` for the code that consumes it — the one spelling shared by
 * build/build-check-detect.ts's check-script/command/cwd/gateCommand reads, config validation's
 * thinking-level check and model-field guards (tier-map values, the legacy model/ fallback selector
 * and its legacy provider, exempt paths, custom-role tasks), pi-event-line.ts's tool-result content
 * test, quiet-hours.ts's per-role window lookup, and inbox-attachments.ts's image-name check, so
 * the blank-means-unset rule cannot drift per call site. Callers where a bare empty string means
 * unset rather than blank text test with isNonEmptyString below; sites spelling the test as a
 * guard clause (`typeof v !== "string" || v === ""`) keep that form; typed-string callers
 * (checkStringField's two-branch shape,
 * checkStringArray's blank-index report) spell the trim test inline. */
export function isNonBlankString(v: unknown): v is string {
  return typeof v === "string" && v.trim() !== "";
}

/** Is `v` a string that is not the empty string — the sibling of isNonBlankString above for
 * callers where a bare empty string means unset but a whitespace-only string is content (an
 * event's `agent`, a config's `configDir`, a run's `commit`). A type predicate, so a true
 * answer also narrows `v` to `string`. One home so the empty-means-unset rule cannot drift per
 * site: it replaces the inline `typeof v === "string" && v !== ""` test at the event readers
 * and formatters (event-read, event-format-merge, event-format-fragments, acp-run-stream), the
 * history/report/failure folds (run-detail-data, report-usage-fold, failure-cluster,
 * failure-data), the role-view, team-orchestrator, backend account/stream/guard and merge reads
 * (role-view-history, team-orchestrator-info, claude-account, opencode-stream, write-guard,
 * merge-slot), and the config/build/version reads (config-validation, doctor-thinking-budget,
 * main-baseline, build-info, version). The GUI client's String.raw regions keep the inline
 * test — browser code cannot import this module. */
export function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v !== "";
}

/** Case-insensitive equality of two sha strings — git object ids are written in lowercase
 * but are hexadecimal and case-insensitive, and several sites resolve a user-/GUI-supplied
 * sha against one read from a queue file. post-merge-review-accept.ts's pending-review
 * find each spelled `a.toLowerCase() === b.toLowerCase()` inline, so the
 * folded comparison cannot drift per site. Lives here (text.ts, node-built-ins only) beside
 * the other string predicates. */
export function sameSha(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/** Split a comma list into its trimmed, non-empty pieces, in order — the one spelling of the
 * split-trim-drop-blanks step shared by the `--role` list flags (cli-args.ts and
 * cli-operator-commands.ts), `logs --type`, the history `--result` and `--model` filters, and the
 * GUI's `role` and `model` query parameters. Deduplication and the no-piece-left error stay
 * with each caller. */
export function splitCommaList(raw: string): string[] {
  return raw.split(",").map((p) => p.trim()).filter((p) => p !== "");
}

/** splitCommaList with repeated pieces dropped (first occurrence kept) — the `--model` history
 * filter and the GUI's `role` and `model` query parameters, each of which treats a repeat as
 * the same selector. */
export function splitCommaListUnique(raw: string): string[] {
  return distinctOrdered(splitCommaList(raw));
}

/** A value or list of `T` as a list: a bare `T` is one item, an array stays itself. The
 * single home of the string-or-list normalization (a `--role` selector is either one id or a
 * comma-split list): report-fold.ts's scopeBases/roleSum/narrowToRole and history-data.ts's
 * role filter each spelled the `typeof x === "string" ? [x] : x` wrap by hand before. */
export function asList(value: string | readonly string[]): readonly string[] {
  return typeof value === "string" ? [value] : value;
}

/** The lines of `text` with the empty ones dropped: the one home of the split-then-filter that
 * the session ledger (three readers), the start-log and event-log tails, the acceptance greps
 * and gitLines each spelled by hand. Only `""` is dropped (a trailing newline's empty last
 * element goes; a whitespace-only line stays), the filter each reader used before. */
export function nonEmptyLines(text: string): string[] {
  return text.split("\n").filter((line) => line !== "");
}

/** Drop the blank lines at the start of `lines`, in place — the one home of the
 * leading-blank trim loop; every reader imports it from here. Blank means
 * whitespace-only: the same `(line ?? "").trim() === ""` test the inline loops spelled.
 * The array may end up empty. */
export function trimLeadingBlankLines(lines: string[]): void {
  while (lines.length > 0 && (lines[0] ?? "").trim() === "") lines.shift();
}

/** Drop the blank lines at the end of `lines`, in place — the one home of the trailing-blank
 * trim loop, so every reader cannot drift on what counts as blank or on whether the
 * array may end up empty (it may). Blank means whitespace-only: the same
 * `(line ?? "").trim() === ""` test the inline loops spelled. */
export function trimTrailingBlankLines(lines: string[]): void {
  while (lines.length > 0 && (lines[lines.length - 1] ?? "").trim() === "") lines.pop();
}

/** True when `code` is a UTF-16 high (leading) surrogate — the first code unit of an astral
 * character's two-unit encoding (emoji and other non-BMP characters). */
function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

/** True when `code` is a UTF-16 low (trailing) surrogate — the second code unit of an astral
 * character's two-unit encoding. */
function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/** True when cutting `s` at code-unit index `i` would split a surrogate pair — leaving a lone
 * high surrogate in the kept part, which terminals render as garbage (a U+FFFD box). truncate
 * backs off one unit before such a cut so no truncated line ever carries a lone surrogate;
 * clipToWidth instead cuts on code-point boundaries, where a split cannot occur. */
export function cutSplitsSurrogatePair(s: string, i: number): boolean {
  return i > 0 && i < s.length && isHighSurrogate(s.charCodeAt(i - 1)) && isLowSurrogate(s.charCodeAt(i));
}

/** Join the first `max` of `items` with `sep`, then `<sep>+N more` when others were left out. */
export function joinWithMore(items: readonly string[], max: number, sep = ", "): string {
  const shown = items.slice(0, max).join(sep);
  return items.length > max ? `${shown}${sep}+${items.length - max} more` : shown;
}

/** Natural English list: `a`, `a and b`, `a, b and c` — or `a, b, and c` with `oxford`. The one
 * home of the and-join the prompt's threshold list, the team banners' name lists and the doctor's
 * uncommitted-backlog line name lists with, so the joiner cannot drift per consumer. */
export function naturalList(items: readonly string[], oxford = false): string {
  if (items.length <= 2) return items.join(" and ");
  return `${items.slice(0, -1).join(", ")}${oxford ? "," : ""} and ${items[items.length - 1]}`;
}

/** Join the first `max` of `items` — each run through `render`, which also receives the item's
 * index, so a numbered list can name positions — with ", ", then append ` and N more` when
 * others were left out. The sibling of joinWithMore for the ` and N more` tail a doctor detail
 * line or a commit subject fallback appends; joinWithMore's tail is `<sep>+N more`. Readers:
 * src/doctor/doctor-salvage.ts, src/doctor/doctor-role-notes.ts (two clauses),
 * src/run/commit-message.ts, test/test-runner.ts (the affected-tests diagnostic). */
export function joinNamedAndMore<T>(
  items: readonly T[],
  max: number,
  render: (item: T, index: number) => string,
): string {
  const shown = items.slice(0, max).map(render).join(", ");
  return items.length > max ? `${shown} and ${items.length - max} more` : shown;
}

/** Join the first `max` of `items` — each through `render` — with `sep`, then append
 * ` (and N more)` in parentheses when others were left out: the parenthesized-tail sibling
 * of joinNamedAndMore, for doctor details and prompt sentences that count what they left
 * unnamed. `render` defaults to identity, so a string list needs no callback. Readers:
 * src/doctor/doctor-project-checks.ts (itemizeThenCount and checkCleanBlockers),
 * src/baseline/main-guardrails.ts, src/run/run-prompt.ts, src/events/event-format-inbox.ts,
 * src/merge/merge-withdrawn.ts. */
export function joinParenAndMore<T>(
  items: readonly T[],
  max: number,
  render: (item: T) => string = (item) => String(item),
  sep = ", ",
): string {
  const shown = items.slice(0, max).map(render).join(sep);
  return items.length > max ? `${shown} (and ${items.length - max} more)` : shown;
}

/** Join the non-empty entries of `parts` with `sep`, dropping empty strings and nullish or
 * falsy entries — the shape of a message assembled from optional fragments (a doctor verdict
 * line, a commit body, a provider/model token, an error note). Each call site previously
 * wrote `[a, ...b].filter(Boolean).join(sep)` by hand; feeding a fragment that is unset (an
 * `undefined`/`false` from a guard) is fine, no `cond ? x : ""` placeholder needed. Returns
 * the empty string when nothing is non-empty. */
export function joinParts(
  parts: ReadonlyArray<string | undefined | null | false>,
  sep = "; ",
): string {
  return parts.filter((p): p is string => Boolean(p)).join(sep);
}

/** Shorten `s` to at most `max` characters: unchanged when it fits, otherwise cut to
 * `max - 1`, drop any trailing space the cut may have left behind, and append an ellipsis.
 * The result is never longer than `max`. A cut that would split a surrogate pair (an astral
 * character such as emoji) backs off one unit instead — dropping the whole character rather
 * than emitting a lone surrogate, which terminals render as garbage. A non-positive `max`
 * fits nothing — not even the ellipsis — and yields the empty string, so the length
 * invariant holds at degenerate budgets too. */
export function truncate(s: string, max: number): string {
  if (max <= 0) return ""; // A non-positive max fits nothing; without this, slice(0, -1) would keep almost all of s.
  if (s.length <= max) return s;
  let cut = max - 1;
  if (cutSplitsSurrogatePair(s, cut)) cut -= 1; // Never emit a lone high surrogate.
  return `${s.slice(0, cut).trimEnd()}…`;
}

/** One bounded one-line detail from a blob: collapseWhitespace then truncate — the shape
 * every summary, error, and work-item line takes before display (a multi-line pi message or
 * command output becomes a single line that fits its budget). Consumers call this one helper
 * instead of composing the two, so the collapse-then-bound order cannot drift apart or be
 * reversed (truncating first could cut a word mid-run and leave the collapse room to spare). */
export function squash(s: string, max: number): string {
  return truncate(collapseWhitespace(s), max);
}

/** Text capped for injection into a prompt: past `max` characters it is cut and given a visible
 * `…[<label> truncated at <max> chars]` note naming what was capped and how much survived, so
 * the loss is never silent. The single home of that marker format — the PRINCIPLES.md cap
 * (principles.ts's readPrinciples), the brief text backstop (brief.ts's extractPrompt), and
 * the role-notes read (run-prompt.ts) all render through it, so the defensive caps cannot
 * drift apart in wording. A plain slice at `max` (not truncate's ellipsis-and-trim cut): the
 * marker carries the ellipsis, and the cut boundary must stay a stable, predictable prefix of
 * the original text. A cut that would split a surrogate pair (an astral character such as
 * emoji) backs off one code unit first, so the kept prefix never ends on a lone high surrogate
 * that terminals render as garbage — truncate's rule, applied to this bounded-prefix cut. The
 * marker names `max`, the budget the text overran, not the one unit less actually kept. */
export function truncateWithNote(text: string, max: number, label: string): string {
  if (text.length <= max) return text;
  const cut = cutSplitsSurrogatePair(text, max) ? max - 1 : max;
  return `${text.slice(0, cut)}\n…[${label} truncated at ${max} chars]`;
}

/** The one definition of a valid plain-decimal integer across every input surface (CLI flags
 * and the GUI's query params): a run of digits `Number()` represents exactly, or null. Number()
 * would silently coerce hex ("0x10" → 16), scientific ("1e3" → 1000), and signed,
 * whitespace-padded, or leading-zero-padded forms, none of which a user typing a count or
 * position meant; a digit run
 * too long to represent exactly (it overflows to Infinity, or lands above
 * Number.MAX_SAFE_INTEGER) is null too — there is no honest count to return, and passing the
 * overflow on let `logs -n <40 digits>` read the whole log. The two public parsers below add
 * their own sign/zero policy; each caller keeps its own missing-value check and failure mode
 * (fail vs HTTP 400), and bounded variants like --port add their upper limit. */
function parseDecimalInt(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null; // Decimal digits only — no hex, exponent, sign, or whitespace padding.
  if (isZeroPaddedDecimal(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) ? n : null;
}

/** Whether `raw` is a digit run with leading-zero padding ("007", "08", "00"): no count or
 * position is typed that way, so the documented plain-decimal rule reads it as not-a-count
 * rather than silently reading "007" as 7. A lone "0" is not padding — it is the plain spelling
 * of zero. One home for the rule, read by parseDecimalInt and by decimalSlipClause. */
function isZeroPaddedDecimal(raw: string): boolean {
  return raw.length > 1 && raw.charCodeAt(0) === 48;
}

/** Name, as one clause to append after a refused count's existing `… (got "…")` suffix, which
 * slip in the spelling its parser rejected — an operator told only `got "1,000"` learns nothing
 * about what to retype. The clause is append-only: the standing sentence before it keeps its exact
 * wording, the clause never quotes the value (the `(got "…")` suffix stays the one echo), and the
 * first clause named is the first thing to fix. `kind` is the caller's own kind, because a count of
 * 0 is a slip only for `"positive"`: naming it for `"non-negative"` would refuse a legal zero. No
 * value the parsers accept gains a clause. It returns `""` for the empty string, which the
 * `(got "")` suffix already shows, and for a leading `-` with no digits after it
 * — a bare `-` or a `--json` in a value slot is a dropped flag, not a signed count, and naming one
 * as a sign would be a guess. */
export function decimalSlipClause(raw: string, kind: "positive" | "non-negative"): string {
  if (/^\s|\s$/.test(raw)) return " — it has leading or trailing whitespace";
  if (/\s/.test(raw)) return " — the digits may not have a space between them";
  if (/[,;]/.test(raw)) return " — the digits may not be grouped with , or ;";
  // A signed count is the common slip, so it is named, but only when digits follow the sign: a
  // bare `-`, a `--`-token or a `-x` in a value slot is a dropped flag, not a signed count, and
  // calling one a sign would be a guess — the duration clause applies the same carve-out, and
  // the CLI's valued-flag slots refuse `--` tokens before this clause (rejectFlagLookingValue).
  if (/^[+-]\d/.test(raw)) return " — the count may not carry a + or - sign";
  if (raw.startsWith("-")) return "";
  if (/^0[xXbBoO]/.test(raw)) return " — the count must be decimal, not a hexadecimal, binary, or octal spelling";
  if (isExponentSpelling(raw))
    return " — scientific notation is not a count; write out the digits";
  if (raw.includes(".")) return " — the count must be a whole number, not a decimal fraction";
  // Zero is a real value for a non-negative surface and a slip for a positive one, so only the
  // kind decides whether this clause may fire at all.
  if (raw === "0" && kind === "positive") return " — the count must be at least 1";
  if (isZeroPaddedDecimal(raw)) return " — the count may not start with 0";
  // A digit run past MAX_SAFE_INTEGER has no exact value to return, which the bare echo of the
  // value does not say; the guard here is what keeps an ordinary accepted count out of the clause.
  if (/^\d+$/.test(raw) && !Number.isSafeInteger(Number(raw)))
    return ` — the count is past what tumwater can hold exactly (at most ${Number.MAX_SAFE_INTEGER})`;
  return "";
}

/** Parse `raw` as a positive integer — the one definition of what counts as a valid count or
 * position across every input surface. Null when it isn't one (plain-decimal rule above). */
export function parsePositiveInt(raw: string): number | null {
  const n = parseDecimalInt(raw);
  return n !== null && n >= 1 ? n : null;
}

/** Parse `raw` as a non-negative integer — zero-based positions (like /api/backlog's index,
 * where the first entry is 0), unlike parsePositiveInt's counts and 1-based positions, for
 * which 0 is invalid. The plain-decimal rule is the same as parsePositiveInt's. */
export function parseNonNegativeInt(raw: string): number | null {
  return parseDecimalInt(raw);
}

/** Whether a string is a plain decimal literal — a run of digits with an optional
 * fractional part (`25`, `12.34`, `.5`, `300`), at least one digit. The one home of the
 * shape rule behind parseDecimalInt's plain-decimal policy: `Number()` would otherwise also
 * read hex (`0x10` → 16) and exponent (`1e2` → 100) spellings as numbers no operator
 * means when typing a count or dollar amount, so every numeric-write surface (the CLI role
 * writes' plainDecimalToJson, the GUI budget and interval drawers) admits only this literal
 * spelling. Returns false for an empty
 * string and for notation outside the literal rule (signs, exponent, hex, whitespace). */
export function isPlainDecimal(raw: string): boolean {
  return /^\d*\.?\d+$/.test(raw);
}

/** Whether a string is an exponent spelling of a number ("1e2", "2.5E-3", "4e1") rather
 * than a plain decimal: a run of digits Number() represents exactly. `Number()` would read an
 * exponent spelling as a real number ("1e2" → 100), which is why every integer-writing
 * surface refuses it — JSON.parse would silently read it past an integer validator — while
 * the plain-decimal rule above admits only the literal spelling. The two shapes are mutually
 * exclusive (a plain decimal has no `e`), so the plain-decimal exclusion builds on
 * isPlainDecimal: one home for the predicate the config writer and the CLI role
 * writes each apply. */
export function isExponentSpelling(raw: string): boolean {
  return !isPlainDecimal(raw) && /^\d+(\.\d+)?[eE][+-]?\d+$/.test(raw);
}

/** The shared over-long-text message: `<subject> is <n> chars — shorten it to at most <max>`,
 * with `tail` naming where the text rides once accepted. The one home of that phrasing, used
 * by init's seed check (init.ts, "the brief text … every run's prefill"), inbox-submit's
 * promptLengthProblem ("the prompt … the <role> run's prefill"), and config-validation's
 * customRoles task and roles instructions caps (both "every run's prefill"), so the four
 * too-long messages cannot drift apart in shape. Callers keep their own subject, cap, and
 * tail; this owns only the sentence around them. */
export function tooLongMessage(subject: string, n: number, max: number, tail: string): string {
  return `${subject} is ${n} chars — shorten it to at most ${max}: ${tail}`;
}

/** Each distinct path-shaped token in `text`, in first-appearance order: at least one slash and
 * a final `.<ext>` segment. Scanned inside the text (not whitespace-split) so surrounding
 * backticks, brackets, and sentence punctuation fall away with the match. Shared by the staging
 * self-check's added-nonexistent-path finding (stage/stage-path-checks.ts) and run-prompt's
 * role-note missing-path scan (run/run-prompt.ts), so the two agree on what reads as a path. */
export function pathTokens(text: string): string[] {
  const tokenRe = /[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+\.[A-Za-z0-9]+/g;
  return distinctOrdered([...text.matchAll(tokenRe)].map((m) => m[0]));
}
