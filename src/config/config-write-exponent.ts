/** The plain-number shape screen for config-write's `set` verb: refuses exponent spellings
 * ("4e1" → 40, "1e2" → 100) past a plain-integer, plain-second-count or plain-dollar key's
 * numeric check — JSON.parse would read the exponent spelling as a number that is past the
 * key's check and silently written. Each key family gets its own refusal message, keyed by the
 * parsed dotted-key kind so the message names the key the operator actually typed. */
import { isExponentSpelling, gotSuffix } from "../text/text.js";
import type { parseConfigKey } from "./config-keys.js";

/** The top-level team keys whose value is a plain positive integer (validateConfig's
 * POSITIVE_INTEGER checks, config-validation.ts): the run-concurrency knobs plus the legacy
 * merge batch cap. For these, an exponent spelling like "4e1" is itself a JSON number (40)
 * that setConfigKey's JSON.parse would read past validateConfig's integer check and silently
 * write — the same silent misread the per-role instances/interval guards and the GUI
 * Settings rows refuse — so setConfigKey refuses it, naming the key and
 * writing nothing. */
const PLAIN_INTEGER_TOP_LEVEL_KEYS = new Set([
  "maxConcurrent",
  "mergeBatchMax",
  "maxConcurrentChecks",
  "worktreeSlots",
]);

/** The duration-typed team keys whose value is a plain decimal second count (validateConfig's
 * DURATION_* rules, config-validation.ts): the top-level run-timing knobs plus the section
 * fields a dotted key names (`review.timeoutSeconds`, `check.timeoutSeconds`,
 * `idleBackoff.initialSeconds`/`maxSeconds`) and the per-role
 * `roles.<id>.minRunIntervalSeconds`. For these, an exponent spelling like "1e2" is itself a
 * JSON number (100) that setConfigKey's JSON.parse would read past validateConfig's numeric
 * check and silently write as the misread — the same silent misread the
 * CLI's `role --min-run-interval` and the GUI interval drawer refuse — so
 * setConfigKey refuses it, naming the key and writing nothing. `idleBackoff.factor` is a
 * multiplier, not a second count, so it is not in this set. */
const PLAIN_DURATION_KEYS = new Set([
  "minRunIntervalSeconds",
  "runTimeoutSeconds",
  "quietTimeoutSeconds",
  "toolCallStallSeconds",
]);

/** The integer-bound keys: the top-level run-concurrency knobs (see
 * PLAIN_INTEGER_TOP_LEVEL_KEYS), the per-role `instances` count and the
 * `bootstrap.untilPlansDone` and `githubIssues.scanIntervalMinutes` section fields. For
 * these, an exponent spelling is refused with the "plain integer" message. */
function isPlainIntegerKey(
  parsed: ReturnType<typeof parseConfigKey>,
  key: string,
): boolean {
  return (
    (parsed.kind === "top" && PLAIN_INTEGER_TOP_LEVEL_KEYS.has(key)) ||
    (parsed.kind === "role" && parsed.field === "instances") ||
    (parsed.kind === "section" && parsed.section === "bootstrap" && parsed.field === "untilPlansDone") ||
    // A whole number of minutes like the team knobs — the dotted form became addressable with
    // the mirror section, and its exponent misread (`6e1` → 60) is the same silent one.
    (parsed.kind === "section" && parsed.section === "githubIssues" && parsed.field === "scanIntervalMinutes")
  );
}

/** The duration-typed keys: a top-level second-count knob, the section fields a dotted
 * key names (review/check's timeoutSeconds, idleBackoff's second counts), or the
 * per-role minRunIntervalSeconds. They take plain decimals, not integers, so the
 * refusal says "plain second count" — the wording the CLI's
 * `role --min-run-interval` and the GUI drawer all use for the same misread. */
function isPlainDurationKey(parsed: ReturnType<typeof parseConfigKey>): boolean {
  return (
    (parsed.kind === "top" && PLAIN_DURATION_KEYS.has(parsed.key)) ||
    (parsed.kind === "section" &&
      ((parsed.section === "review" && parsed.field === "timeoutSeconds") ||
        (parsed.section === "check" && parsed.field === "timeoutSeconds") ||
        (parsed.section === "idleBackoff" && (parsed.field === "initialSeconds" || parsed.field === "maxSeconds")))) ||
    (parsed.kind === "role" && parsed.field === "minRunIntervalSeconds")
  );
}

/** The dollar-typed keys: the team-wide daily cost cap and the per-role cap map. For
 * these, an exponent spelling is refused with the "plain dollar amount" message. */
function isPlainDollarKey(parsed: ReturnType<typeof parseConfigKey>): boolean {
  return (
    (parsed.kind === "top" && parsed.key === "maxDailyCostUsd") ||
    (parsed.kind === "map" && parsed.map === "maxDailyCostUsdPerRole")
  );
}

/** The shape screen that stops setConfigKey's JSON.parse from silently writing an exponent
 * spelling ("4e1" → 40, "1e2" → 100) past a plain-integer, plain-second-count or
 * plain-dollar key's numeric check: each family's refusal names the key and writes
 * nothing — the twin of the per-role guards and the GUI Settings rows and cap drawer. A
 * blank or non-exponent spelling passes through to
 * the parse below (a non-exponent invalid is left for validateConfig's own message). */
export function exponentRefusal(
  parsed: ReturnType<typeof parseConfigKey>,
  key: string,
  trimmed: string,
): string | null {
  if (trimmed === "" || !isExponentSpelling(trimmed)) return null;
  if (isPlainIntegerKey(parsed, key))
    return `${key} must be a plain integer — no exponent notation${gotSuffix(trimmed)}`;
  if (isPlainDurationKey(parsed))
    return `${key} must be a plain second count like 300, 0.5, or .5 — no +/-, exponent, or hex notation${gotSuffix(trimmed)}`;
  if (isPlainDollarKey(parsed))
    return `${key} must be a plain dollar amount like 25, 12.50, or .5 — no +/-, exponent, or hex notation${gotSuffix(trimmed)}`;
  return null;
}
