// Pins docs/config.md's key-table "What it does" cells' numeric claims to the code constants
// that emit them, so a constant change that leaves the doc behind fails a test instead of
// quietly misinforming the operator. Measured 2026-12-13: every pinned cell matched the code
// exactly (no cell corrected). Anchors: src/config/config-views.ts's REVIEW_TIMEOUT_S (900)
// and FALLBACK_REVIEW_TIMEOUT_S (3600, the free-reviewer floor) for the `review` row; the
// SCAN_INTERVAL_MINUTES rule in src/config/config-validation.ts (whole number, at least 15)
// for the `githubIssues` row's floor — pinned through `validateConfig`'s accept/reject behavior
// rather than the rule literal, which stays module-private; src/github/issue-scan.ts's
// ISSUES_PER_PAGE (100) × MAX_ISSUE_PAGES (5) for its "at most 500" scan cap and
// src/github/github-issues-state.ts's ISSUE_ROW_LIST_MAX (50) for its "50 most recent
// closed-upstream" records (the first two consts are exported for this pin); src/events/events.ts's
// EVENTS_MAX_BYTES (16 MiB) and EVENTS_KEEP (5) for the `logMaxBytes` row's event-log rotation
// claim; and src/roles/runner-ids.ts's runnerIds (RUNNERS_PER_INSTANCE doubling) for the
// `instances` row's `feature` … `feature-10` at 5 instances, computed by calling runnerIds with
// feature at five instances. test/config-doc.test.ts pins the table structure and Default cells
// against `defaultConfig()`; test/docs-config-prose.test.ts pins the opening paragraph's 1–8
// range; this file pins only these "What it does" numeric cells. Test-only plus two `export`
// keywords in src/github/issue-scan.ts; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { defaultConfig } from "../src/config/config.js";
import { validateConfig } from "../src/config/config-validation.js";
import type { TumwaterConfig } from "../src/config/config-schema.js";
import { REVIEW_TIMEOUT_S, FALLBACK_REVIEW_TIMEOUT_S } from "../src/config/config-views.js";
import { ISSUES_PER_PAGE, MAX_ISSUE_PAGES } from "../src/github/issue-scan.js";
import { ISSUE_ROW_LIST_MAX } from "../src/github/github-issues-state.js";
import { EVENTS_MAX_BYTES, EVENTS_KEEP } from "../src/events/events.js";
import { runnerIds } from "../src/roles/runner-ids.js";

const CONFIG_DOC_TEXT = fs.readFileSync(
  fileURLToPath(new URL("../../docs/config.md", import.meta.url)),
  "utf8",
);

/** The docs/config.md key-table row for one key, e.g. the `| \`review\` | …` line (same
 * lookup as docs-config-per-role-gates.test.ts). */
function configRow(key: string): string {
  const row = CONFIG_DOC_TEXT.split("\n").find((line) => line.startsWith(`| \`${key}\` `));
  assert.ok(row !== undefined, `docs/config.md has no key-table row for \`${key}\``);
  return row as string;
}

/** Run `validateConfig` on `defaultConfig()` with `githubIssues.scanIntervalMinutes` set to n:
 * returns undefined when it accepts, or the rejection message. */
function scanIntervalOutcome(n: number): string | undefined {
  const cfg = defaultConfig() as unknown as Record<string, unknown>;
  const gh = { ...(cfg.githubIssues as Record<string, unknown>) };
  gh.scanIntervalMinutes = n;
  cfg.githubIssues = gh;
  try {
    validateConfig(cfg as unknown as TumwaterConfig);
    return undefined;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

/** The smallest whole number from 1 up that `validateConfig` accepts as
 * `githubIssues.scanIntervalMinutes` — the rule's floor, read from behavior because the
 * SCAN_INTERVAL_MINUTES rule literal stays module-private. */
function acceptedScanFloor(): number {
  for (let n = 1; n <= 30; n++) {
    if (scanIntervalOutcome(n) === undefined) return n;
  }
  assert.fail("validateConfig accepted no scanIntervalMinutes in 1..30 — the rule changed shape");
}

/** Spelled number 0–10, so EVENTS_KEEP's "five rotated generations" claim reads as the doc
 * writes it while still derived from the constant. */
const SPELLINGS: Record<number, string> = {
  0: "zero",
  1: "one",
  2: "two",
  3: "three",
  4: "four",
  5: "five",
  6: "six",
  7: "seven",
  8: "eight",
  9: "nine",
  10: "ten",
};

test("the review row's timeoutSeconds default and free-reviewer floor match the constants", () => {
  const row = configRow("review");
  assert.ok(
    row.includes(`default ${REVIEW_TIMEOUT_S}`),
    `the \`review\` row must state timeoutSeconds' default ${REVIEW_TIMEOUT_S} — REVIEW_TIMEOUT_S`,
  );
  assert.ok(
    row.includes(`at least ${FALLBACK_REVIEW_TIMEOUT_S} while`),
    `the \`review\` row must state the free-reviewer floor ${FALLBACK_REVIEW_TIMEOUT_S} — ` +
      "FALLBACK_REVIEW_TIMEOUT_S",
  );
});

test("the githubIssues row's scan-interval floor matches validateConfig's accepted minimum", () => {
  const row = configRow("githubIssues");
  const floor = acceptedScanFloor();
  // Both halves of the rule: the floor itself is accepted, one below it is refused with a
  // message naming the floor.
  assert.equal(scanIntervalOutcome(floor), undefined, `scanIntervalMinutes ${floor} must load`);
  const below = scanIntervalOutcome(floor - 1);
  assert.ok(below !== undefined, `scanIntervalMinutes ${floor - 1} must be refused`);
  assert.ok(
    below.includes(`at least ${floor}`),
    `the refusal must name "at least ${floor}" — got: ${below}`,
  );
  assert.ok(
    row.includes(`a whole number of at least ${floor}`),
    `the \`githubIssues\` row must state the scan floor ${floor} — validateConfig's minimum`,
  );
});

test("the githubIssues row's scan cap is ISSUES_PER_PAGE × MAX_ISSUE_PAGES", () => {
  const row = configRow("githubIssues");
  const cap = ISSUES_PER_PAGE * MAX_ISSUE_PAGES;
  assert.ok(
    row.includes(`(at most ${cap})`),
    `the \`githubIssues\` row must state the scan cap ${cap} — ` +
      "ISSUES_PER_PAGE × MAX_ISSUE_PAGES",
  );
});

test("the githubIssues row's closed-upstream ledger keeps ISSUE_ROW_LIST_MAX records", () => {
  const row = configRow("githubIssues");
  assert.ok(
    row.includes(`keeping the ${ISSUE_ROW_LIST_MAX} most recent`),
    `the \`githubIssues\` row must keep ${ISSUE_ROW_LIST_MAX} closed-upstream records — ` +
      "ISSUE_ROW_LIST_MAX",
  );
});

test("the logMaxBytes row's event-log rotation claim matches the events constants", () => {
  const row = configRow("logMaxBytes");
  const mib = EVENTS_MAX_BYTES / (1024 * 1024);
  assert.ok(
    row.includes(`a fixed ${mib} MiB`),
    `the \`logMaxBytes\` row must state the event-log rotation size ${mib} MiB — EVENTS_MAX_BYTES`,
  );
  const kept = SPELLINGS[EVENTS_KEEP];
  assert.ok(kept !== undefined, `EVENTS_KEEP (${EVENTS_KEEP}) has no spelling in 0..10`);
  assert.ok(
    row.includes(`keeps ${kept} rotated generations`),
    `the \`logMaxBytes\` row must keep ${kept} generations — EVENTS_KEEP`,
  );
});

test("the instances row's runner-id range matches runnerIds at five instances", () => {
  const row = configRow("instances");
  const instances = 5;
  const cfg = defaultConfig();
  const feature = cfg.roles.feature;
  assert.ok(feature !== undefined, "defaultConfig has no feature role");
  (feature as { instances?: number }).instances = instances;
  const featureIds = runnerIds(cfg).filter((id) => id === "feature" || id.startsWith("feature-"));
  const lastIndex = Math.max(
    ...featureIds.map((id) => (id === "feature" ? 1 : Number(id.slice("feature-".length)))),
  );
  const claim = `\`feature\` … \`feature-${lastIndex}\` at ${instances}`;
  assert.ok(
    row.includes(claim),
    `the \`instances\` row must name ${claim} — runnerIds at ${instances} instances`,
  );
});
