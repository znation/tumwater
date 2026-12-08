/** The shared did-you-mean layer: the closest candidate for a mistyped token (command
 * names, config keys, role ids) and the wording every unknown-X error attaches. Purely
 * presentational — depends on node built-ins alone — and home to the Levenshtein distance,
 * the suggestion threshold, and the " — did you mean `x`?" annotation in exactly one place
 * instead of drifting per consumer. (Generic string shaping — collapse, truncate, parse —
 * lives in text.ts; oneOfMessage composes text.ts's gotSuffix onto this layer's hint.) */

import { gotSuffix, splitCommaList } from "./text.js";

/** Levenshtein edit distance between two short tokens (command names, config keys — a
 * handful of chars, so the two-row DP table is trivially cheap). */
function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row.push(
        Math.min(
          prev[j]! + 1, // Deletion.
          row[j - 1]! + 1, // Insertion.
          prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1), // Substitution.
        ),
      );
    }
    prev = row;
  }
  return prev[b.length]!;
}

/** The candidate closest to a mistyped `input` by case-insensitive edit distance, or null
 * when nothing is close enough to suggest: the "did you mean" behind typo'd command names
 * (cli-help.ts) and config keys (config-write.ts, cli-config-commands.ts, config-validation's
 * checkKnownKeys/checkKnownRoleId). Capped at `maxDistance`
 * (two edits by default — a typo's distance, not a different word's), so only a near miss
 * gets a hint and the suggestion can never fire as an auto-correction; the caller still
 * prints the full valid list, so a suggestion only annotates it. A candidate more than one
 * edit away must also begin with the input's own first character: two edits with a
 * different initial is a different word, not a typo (`bogus` is two edits from `logs` and
 * must not suggest), while a one-edit slip of the first letter (`xogs` for `logs`) still
 * names its word. The filter runs inside the scan, so a disqualified near candidate cannot
 * suppress a farther one that does share the initial. */
export function suggestClosest(
  input: string,
  candidates: readonly string[],
  maxDistance = 2,
): string | null {
  const needle = input.toLowerCase();
  let best: { candidate: string; distance: number } | null = null;
  for (const candidate of candidates) {
    const lower = candidate.toLowerCase();
    const distance = editDistance(needle, lower);
    if (distance > 1 && distance <= maxDistance && lower.slice(0, 1) !== needle.slice(0, 1)) continue;
    if (best === null || distance < best.distance) best = { candidate, distance };
  }
  return best !== null && best.distance <= maxDistance ? best.candidate : null;
}

/** The " — did you mean \`<suggestion>\`?" annotation for a suggestion suggestClosest (or a
 * caller's own suggestion) returned — the empty string when there is none. One home for the
 * wording so every unknown-role, unknown-command, unknown-config-key, and unknown-help-topic
 * message spells the hint the same way, and its tests can pin it once. */
export function didYouMean(suggestion: string | null): string {
  return suggestion ? ` — did you mean \`${suggestion}\`?` : "";
}

/** suggestClosest and didYouMean composed: the " — did you mean `x`?" suffix for a mistyped
 * `input` against `candidates`, the empty string when nothing is close enough to suggest. The
 * unknown-X error sites (roles.ts's unknownRoleMessage, config-write.ts's
 * unknownConfigKeyError and its role-field error, config-field-checks.ts's checkKnownKeys,
 * checkKnownRoleId and its thinking-level problem, config-validation-model.ts's tier-map
 * thinking-level problem, config-validation-agents.ts's backend problem,
 * gui/gui-args.ts's rejectBadRole, init-templates.ts's
 * unknownTemplateError) render the hint
 * through this one composition so the two-step pairing cannot drift; callers still print the
 * full valid list themselves — a suggestion only annotates it. (cli.ts's unknown-command and
 * no-help-topic errors stay on the bare halves: their suggestion arrives from cli-help.ts's
 * suggestCommand, which derives the candidate list from the help text.) */
export function typoSuffix(input: string, candidates: readonly string[]): string {
  return didYouMean(suggestClosest(input, candidates));
}

/** The parse loop the three comma-list one-of flags share: split `raw` into pieces, map each
 * through `canon` (null = the piece is not in the vocabulary), and keep the canonical values
 * deduplicated in first-seen order — so aliases that canon to one value dedupe together. The
 * first unknown piece stops the parse with the caller's refusal line: `reasonPrefix` followed
 * by oneOfMessage(candidates)'s "must be one of …" wording, so the rejection spells alike
 * wherever it fires. Splitting the whole list stays the caller's concern — a missing or
 * all-commas value is a missing-value error, not a vocabulary one, and the GUI's `result=`
 * query reads an empty list as "filters nothing" — so the helper accepts an empty list.
 * Three call sites, each keeping its own error sink (`fail` for the CLI parsers, `badRequest`
 * for the endpoint): history.ts's parseHistoryResultList (`history --result` and, via it,
 * `logs --result`), cli-review-commands.ts's parseReviewStatusList (`reviews --status`), and
 * gui-history-endpoints.ts's resultClassesQuery (`result=`). */
export function parseOneOfList<T>(
  raw: string,
  candidates: readonly string[],
  reasonPrefix: string,
  canon: (piece: string) => T | null,
): { ok: true; values: T[] } | { ok: false; reason: string } {
  const values: T[] = [];
  const refuse = oneOfMessage(candidates);
  for (const piece of splitCommaList(raw)) {
    const value = canon(piece);
    if (value === null) return { ok: false, reason: `${reasonPrefix} ${refuse(piece)}` };
    if (!values.includes(value)) values.push(value);
  }
  return { ok: true, values };
}

/** The full "must be one of …" refusal for an unknown token against accepted `candidates`:
 * the valid-list wording plus the `got` suffix and, for a string near miss, the did-you-mean
 * hint. One home for the three-part composition so the five one-of sites — the CLI's
 * `reviews --status` (cli-review-commands.ts) and `history --result`/`--by` (history.ts),
 * and the GUI's `result=` class query (gui-history-endpoints.ts) and config-key validator
 * (gui-args.ts) — cannot let the wording or the pairing drift (the three comma-list sites
 * compose it through parseOneOfList, below). (config-validation's
 * thinking/backend problems stay separate: they differ in phrasing, use the truncating
 * show() stringifier, and append their did-you-mean through typoSuffix.) */
export function oneOfMessage(candidates: readonly string[]): (v: unknown) => string {
  const list = candidates.join(", ");
  return (v: unknown) =>
    `must be one of ${list}${gotSuffix(v)}${typeof v === "string" ? typoSuffix(v, candidates) : ""}`;
}
