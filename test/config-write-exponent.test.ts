// Direct tests for src/config/config-write-exponent.ts's exponentRefusal — the pure shape
// screen config-write's `set` verb applies before JSON.parse, so an exponent spelling
// ("4e1" → 40) cannot ride past a plain-integer, plain-second-count, plain-dollar or
// plain-number key's numeric check and be silently written as the misread. The end-to-end
// arm (setConfigKey refusing and leaving the file byte-identical) is pinned for the
// plain-number family in test/config-write.test.ts; these pin the remaining key families
// — the plain-integer top-level knobs and their dotted siblings, the plain-second-count
// knobs and section/role second fields, and the dollar-typed keys — plus the pass-through
// arms the doc comment promises (blank, non-exponent, and other keys' spellings).
// The message wording is the operator-facing contract: setConfigKey returns it verbatim as
// the refusal, and the gotSuffix tail quotes the spelling the operator typed.

import test from "node:test";
import assert from "node:assert/strict";
import { exponentRefusal } from "../src/config/config-write-exponent.js";
import { parseConfigKey } from "../src/config/config-keys.js";

function refuse(key: string, value: string): string | null {
  const parsed = parseConfigKey(key);
  assert.notEqual(parsed.kind, "error", `${key}: the key shape must parse`);
  return exponentRefusal(parsed, key, value);
}

test("an exponent spelling of a plain-integer key is refused with the plain-integer message", () => {
  // The four top-level run-concurrency knobs plus the legacy merge batch cap, the per-role
  // instances count, and the integer-bound section fields (bootstrap.untilPlansDone,
  // githubIssues.scanIntervalMinutes) — each refusal names the key the operator typed and
  // echoes the spelling in the gotSuffix.
  for (const [key, val] of [
    ["maxConcurrent", "4e1"],
    ["mergeBatchMax", "4E1"],
    ["maxConcurrentChecks", "1e+2"],
    ["worktreeSlots", "4e1"],
    ["roles.feature.instances", "4e1"],
    ["bootstrap.untilPlansDone", "6e1"],
    ["githubIssues.scanIntervalMinutes", "6e1"],
  ] as const) {
    assert.equal(
      refuse(key, val),
      `${key} must be a plain integer — no exponent notation (got ${JSON.stringify(val)})`,
      `${key}: the plain-integer refusal`,
    );
  }
});

test("an exponent spelling of a plain-second-count key is refused with the plain-second-count message", () => {
  // The top-level second-count knobs, the section second fields (review/check's
  // timeoutSeconds, idleBackoff's initial/max), and the per-role minRunIntervalSeconds.
  // idleBackoff.factor is deliberately absent here — it is a multiplier, not a second count.
  for (const [key, val] of [
    ["minRunIntervalSeconds", "1e2"],
    ["runTimeoutSeconds", "1e2"],
    ["quietTimeoutSeconds", "1e2"],
    ["toolCallStallSeconds", "1e+2"],
    ["review.timeoutSeconds", "1e2"],
    ["check.timeoutSeconds", "1e2"],
    ["idleBackoff.initialSeconds", "1e2"],
    ["idleBackoff.maxSeconds", "1e2"],
    ["roles.qa.minRunIntervalSeconds", "1e2"],
  ] as const) {
    assert.equal(
      refuse(key, val),
      `${key} must be a plain second count like 300, 0.5, or .5 — no +/-, exponent, or hex notation (got ${JSON.stringify(val)})`,
      `${key}: the plain-second-count refusal`,
    );
  }
});

test("an exponent spelling of a dollar-typed key is refused with the plain-dollar-amount message", () => {
  // The team-wide daily cost cap and the per-role cap map entry.
  for (const [key, val] of [
    ["maxDailyCostUsd", "1e1"],
    ["maxDailyCostUsdPerRole.feature", "1e1"],
  ] as const) {
    assert.equal(
      refuse(key, val),
      `${key} must be a plain dollar amount like 25, 12.50, or .5 — no +/-, exponent, or hex notation (got ${JSON.stringify(val)})`,
      `${key}: the plain-dollar refusal`,
    );
  }
});

test("idleBackoff.factor refuses an exponent spelling as a plain number, not a second count", () => {
  // The multiplier-vs-second-count distinction: factor takes the plain-number wording
  // ("like 25, 12.50, or .5"), never the plain-second-count wording.
  assert.equal(
    refuse("idleBackoff.factor", "1e1"),
    'idleBackoff.factor must be a plain number like 25, 12.50, or .5 — no +/-, exponent, or hex notation (got "1e1")',
  );
});

test("blank, plain, and non-exponent spellings pass the screen for the refused families", () => {
  // The doc comment's pass-through arms: a blank or non-exponent spelling goes on to the
  // parse below (a non-exponent invalid is left for validateConfig's own message), so a
  // plain decimal still writes and an empty value still clears the key.
  assert.equal(refuse("maxConcurrent", "100"), null, "a plain integer passes");
  assert.equal(refuse("runTimeoutSeconds", "0.5"), null, "a plain decimal passes a duration key");
  assert.equal(refuse("roles.qa.instances", "2"), null, "a plain integer passes a role field");
  assert.equal(refuse("maxDailyCostUsdPerRole.feature", "12.50"), null, "a plain dollar amount passes");
  assert.equal(refuse("maxConcurrent", ""), null, "a blank passes (the write clears the key)");
  assert.equal(refuse("logMaxBytes", "abc"), null, "a non-exponent invalid passes to validateConfig");
  assert.equal(refuse("quietHours", "4e1"), null, "a key in no family is not this screen's to refuse");
});
