import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mergeApprovedChange } from "../src/merge/merge-core.js";
import { mergeWorktreePath } from "../src/paths.js";
import { VERIFY_TIER, MERGE_TIER } from "../src/merge/merge-author.js";
import { KNOWN_FLAKE_WINDOW_MS } from "../src/review/known-flakes.js";
import { DAY_MS } from "../src/text/datetime.js";
import { pinCommitDates } from "../src/merge/merge-pins.js";
import { CHECK_KEYS } from "../src/config/config-schema.js";
import { defaultConfig } from "../src/config/config.js";
import { quotedClaim } from "./helpers/doc-claims.js";

/** docs/how-it-works.md's "The merge pipeline" section — the guard that keeps the guide's
 * machine-checkable claims (the merge entry point, the `_merge` workspace, the gate and
 * conflict-resolver permits, the bugfix prompt's flake window, the drain's pin-age order,
 * `check.gateCommand`'s off-by-default rule, and the failed-verdict sentence) from drifting
 * from the code. Each test extracts the claim from the section text and compares it against
 * the anchor that emits it, failing by name when either side moves. */

const DOC = fileURLToPath(new URL("../../docs/how-it-works.md", import.meta.url));
const SRC = fileURLToPath(new URL("../../src/", import.meta.url));

/** The section between `## The merge pipeline` and the next `##` heading, whitespace-collapsed
 * so a wrapped sentence still matches one regex. */
function sectionText(): string {
  const doc = fs.readFileSync(DOC, "utf8");
  const start = doc.indexOf("## The merge pipeline");
  assert.ok(start >= 0, "docs/how-it-works.md no longer has a `## The merge pipeline` heading");
  const next = doc.indexOf("\n## ", start + 5);
  assert.ok(next > start, "the merge pipeline section runs to the end of the file — no next heading");
  return doc.slice(start, next).replace(/\s+/g, " ");
}

test("the section's `mergeApprovedChange` mention names the exported merge entry point", () => {
  const section = sectionText();
  quotedClaim(section, "docs merge pipeline: mergeApprovedChange", /through `mergeApprovedChange`/);
  assert.equal(typeof mergeApprovedChange, "function", "mergeApprovedChange is no longer an exported function");
});

test("the dedicated `_merge` workspace is the suffix mergeWorktreePath joins", () => {
  const section = sectionText();
  quotedClaim(section, "docs merge pipeline: `_merge` workspace", /dedicated `_merge` workspace/);
  assert.ok(
    mergeWorktreePath("/repo").endsWith(path.join("worktrees", "_merge")),
    `mergeWorktreePath("/repo") is ${mergeWorktreePath("/repo")}, not the worktrees/_merge suffix the doc names`,
  );
});

test("VERIFY_TIER is ahead of any waiting run and MERGE_TIER one below it", () => {
  const section = sectionText();
  quotedClaim(section, "docs merge pipeline: VERIFY_TIER ahead of any waiting run", /`VERIFY_TIER`, ahead of any waiting run/);
  quotedClaim(section, "docs merge pipeline: MERGE_TIER for the conflict resolver", /conflict resolver holds another \(`MERGE_TIER`\)/);
  assert.ok(VERIFY_TIER < 0, `VERIFY_TIER is ${VERIFY_TIER}; the doc's "ahead of any waiting run" needs it below the pool's positive tiers`);
  assert.equal(MERGE_TIER, VERIFY_TIER - 1, `MERGE_TIER is ${MERGE_TIER}, not one below VERIFY_TIER (${VERIFY_TIER})`);
});

test("the bugfix prompt's flake list window is the last 24 h", () => {
  const section = sectionText();
  quotedClaim(section, "docs merge pipeline: flakes in the last 24 h", /lists the checks excused as flakes in the last 24 h/);
  assert.equal(KNOWN_FLAKE_WINDOW_MS, DAY_MS, `KNOWN_FLAKE_WINDOW_MS is ${KNOWN_FLAKE_WINDOW_MS} ms, not a day`);
  const runPrompt = fs.readFileSync(path.join(SRC, "run", "run-prompt.ts"), "utf8");
  assert.match(runPrompt, /flakeCounts/, "run-prompt.ts no longer tallies flakes with flakeCounts");
  assert.match(runPrompt, /in the last 24h/, "the bugfix prompt no longer quotes a 24h window");
});

test("the drain merges the oldest eligible kept pin, by its commit's date", () => {
  const section = sectionText();
  quotedClaim(section, "docs merge pipeline: oldest eligible kept pin order", /oldest eligible kept pin, by its commit's date/);
  assert.equal(typeof pinCommitDates, "function", "pinCommitDates is no longer an exported function");
  const drain = fs.readFileSync(path.join(SRC, "merge", "merge-drain.ts"), "utf8");
  assert.match(drain, /oldestPinFirst/, "merge-drain.ts no longer orders pins with oldestPinFirst");
  assert.match(drain, /pinCommitDates/, "oldestPinFirst no longer sorts by pin commit dates");
  assert.match(drain, /sort\(\(a, b\) => age\(a\) - age\(b\)\)/, "oldestPinFirst no longer sorts ascending by pin age");
});

test("check.gateCommand is off by default", () => {
  const section = sectionText();
  quotedClaim(section, "docs merge pipeline: gateCommand off by default", /It is off by default/);
  assert.ok(CHECK_KEYS.includes("gateCommand"), "CHECK_KEYS no longer lists gateCommand");
  const schema = fs.readFileSync(path.join(SRC, "config", "config-schema.ts"), "utf8");
  assert.match(schema, /gateCommand\?: string/, "gateCommand is no longer an optional CheckConfig key");
  assert.equal(
    defaultConfig().check?.gateCommand,
    undefined,
    "defaultConfig sets a gateCommand — the doc's off-by-default claim has drifted",
  );
});

test("the errors sentence keeps the pin for re-review, with no pre-merge strike cap", () => {
  const section = sectionText();
  // The corrected sentence: operator-visible contract text. The pre-merge strike cap was
  // measured dead (nothing in src increments RunnerState.unreviewFailures and no path
  // constructs GateResult.discarded true), so the doc no longer promises it.
  quotedClaim(
    section,
    "docs merge pipeline: errors keep the pin",
    /Errors keep the commit for re-review: a failed gate verdict keeps the pin, and the next re-merge reviews it again\./,
  );
  assert.ok(!section.includes("three strikes"), "the section still promises a pre-merge strike cap the code cannot emit");
});
