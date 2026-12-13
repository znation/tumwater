import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DOCTOR_CHECK_NAMES } from "../src/doctor/doctor-check-names.js";
import { ONCE_FAILED_EXIT_CODE } from "../src/process/supervisor.js";
import { ONCE_FAILURE_RESULTS } from "../src/cli/cli-start-summary.js";
import { branchName, slotWorktreePath, worktreePath, worktreesDir } from "../src/paths.js";
import { DIRECTOR_ROLE } from "../src/roles/roles.js";
import { modelTrailerLine } from "../src/run/commit-message.js";
import { quotedClaim } from "./helpers/doc-claims.js";

/** docs/how-it-works.md's "Setup" and "A run" sections — the guard that keeps the doctor `brief`
 * row, the two standing brief alert keys, the `--once` exit figure and its four result names,
 * the slot path, the persistent branch, the director worktree, the outside-write warning and the
 * commit trailer template from drifting from the code that emits them. Claims are extracted from
 * the section text and matched against the imported constants, built paths, or the source text
 * where the fact is a literal. The Setup section's 4096-character brief cap and the A run
 * section's `maxConcurrent + 1` slot default are deliberately left out — the numeric-defaults
 * pin (test/docs-how-it-works.test.ts) and the scheduling pin cover them. */

const DOC = fileURLToPath(new URL("../../docs/how-it-works.md", import.meta.url));
const STANDINGS = fileURLToPath(new URL("../../src/ui/team-alert-standings.ts", import.meta.url));
const RUNNER_RUN = fileURLToPath(new URL("../../src/runner/runner-run.ts", import.meta.url));

/** The section starting at `## heading` up to the next `##` heading, whitespace-collapsed so a
 * wrapped sentence still matches one regex; a missing heading fails, not silently. */
function sectionText(heading: string): string {
  const doc = fs.readFileSync(DOC, "utf8");
  const start = doc.indexOf(`## ${heading}`);
  assert.ok(start >= 0, `docs/how-it-works.md no longer has a \`## ${heading}\` heading`);
  const next = doc.indexOf("\n## ", start + 5);
  assert.ok(next > start, `the ${heading} section runs to the end of the file — no next heading`);
  const section = doc.slice(start, next).replace(/\s+/g, " ");
  assert.ok(section.length > 200, `the ${heading} section is nearly empty — the slice looks wrong`);
  return section;
}

/** The first capture group of a quotedClaim match, narrowed to a string. */
function claim1(match: RegExpMatchArray, label: string): string {
  const group = match[1];
  assert.ok(group, `${label}: the first capture group was empty`);
  return group;
}

/** The literal path tail under a synthetic repo root that a path builder produces. */
function tailUnderRoot(full: string): string {
  const root = "/repo";
  assert.ok(full.startsWith(root + path.sep), `${full} is not under ${root}`);
  return full.slice(root.length + 1);
}

test("Setup: the doctor row the prose quotes is a DOCTOR_CHECK_NAMES member", () => {
  const setup = sectionText("Setup");
  const row = claim1(quotedClaim(setup, "docs setup: the doctor brief-row claim", /doctor`'s `([^`]+)` row/), "brief-row claim");
  assert.ok(
    (DOCTOR_CHECK_NAMES as readonly string[]).includes(row),
    `DOCTOR_CHECK_NAMES no longer includes "${row}", which the Setup section still quotes as the doctor row`,
  );
});

test("Setup: the two standing brief alert keys are literals in team-alert-standings.ts", () => {
  const setup = sectionText("Setup");
  const keys = quotedClaim(
    setup,
    "docs setup: the standing alert keys claim",
    /alerts band \(`([^`]+)`, `([^`]+)`/,
  );
  const first = claim1(keys, "standing alert keys claim");
  const second = keys[2];
  assert.ok(second, "the standing alert keys claim lost its second key");
  const src = fs.readFileSync(STANDINGS, "utf8");
  for (const key of [first, second]) {
    assert.ok(
      src.includes(`"${key}"`),
      `team-alert-standings.ts no longer pushes a "${key}" standing alert, which the Setup section still quotes`,
    );
  }
});

test("Setup: the --once exit figure equals ONCE_FAILED_EXIT_CODE and the result names match the set", () => {
  const setup = sectionText("Setup");
  const exitCode = Number(
    quotedClaim(setup, "docs setup: the --once exit figure claim", /It exits (\d+)/)[1],
  );
  assert.equal(exitCode, ONCE_FAILED_EXIT_CODE, "the Setup section's --once exit figure disagrees with ONCE_FAILED_EXIT_CODE");
  const names = [...quotedClaim(
    setup,
    "docs setup: the --once failure results claim",
    /ended in (`[a-z_]+`), (`[a-z_]+`), (`[a-z_]+`), or (`[a-z_]+`)/,
  ).slice(1, 5)].map((quoted) => quoted.replace(/`/g, ""));
  assert.deepEqual(
    new Set(names),
    ONCE_FAILURE_RESULTS,
    `the Setup section's four --once result names ${names.join(", ")} do not equal ONCE_FAILURE_RESULTS`,
  );
});

test("A run: the slot path template matches what slotWorktreePath builds", () => {
  const run = sectionText("A run");
  const template = claim1(quotedClaim(
    run,
    "docs a-run: the slot path claim",
    /shared pool \(`([^`]+)`/,
  ), "slot path claim");
  const built = tailUnderRoot(slotWorktreePath("/repo", 3));
  const worktreesTail = tailUnderRoot(worktreesDir("/repo"));
  assert.match(built, new RegExp(`^${worktreesTail.replace(/\//g, "\\/")}/_slot-3$`), "sanity: the built slot path lost its _slot-3 leaf");
  assert.equal(
    template,
    `${worktreesTail}/_slot-<n>`,
    `the doc's slot template "${template}" disagrees with the ${worktreesTail}/_slot-<n> shape slotWorktreePath builds (built for n=3: ${built})`,
  );
});

test("A run: the persistent branch template equals branchName with the role substituted", () => {
  const run = sectionText("A run");
  const template = claim1(quotedClaim(
    run,
    "docs a-run: the persistent branch claim",
    /persistent branch `([^`]+)`/,
  ), "persistent branch claim");
  const probe = branchName("probe-role");
  const role = "probe-role";
  const prefix = probe.slice(0, probe.length - role.length);
  assert.equal(template, `${prefix}<role>`, `branchName's prefix "${prefix}" disagrees with the doc's "${template}"`);
});

test("A run: the director worktree is what worktreePath builds for DIRECTOR_ROLE", () => {
  const run = sectionText("A run");
  const claimed = claim1(quotedClaim(
    run,
    "docs a-run: the director worktree claim",
    /director instead keeps its own `([^`]+)`/,
  ), "director worktree claim");
  const built = tailUnderRoot(worktreePath("/repo", DIRECTOR_ROLE));
  assert.equal(
    claimed,
    built,
    `worktreePath("/repo", DIRECTOR_ROLE) builds ${built} under a synthetic root, but the doc claims ${claimed}`,
  );
});

test("A run: the quoted outside-write warning is in the runner's warning literal", () => {
  const run = sectionText("A run");
  const warning = claim1(quotedClaim(
    run,
    "docs a-run: the outside-write warning claim",
    /gets a `([^`]+)` warning/,
  ), "outside-write warning claim");
  const src = fs.readFileSync(RUNNER_RUN, "utf8");
  assert.ok(
    src.includes(warning),
    `runner-run.ts no longer emits a warning containing "${warning}", which the A run section still quotes`,
  );
});

test("A run: the commit trailer template matches what modelTrailerLine builds", () => {
  const run = sectionText("A run");
  const template = claim1(quotedClaim(
    run,
    "docs a-run: the commit trailer claim",
    /trailer carries `([^`]+)`/,
  ), "commit trailer claim");
  const built = modelTrailerLine("claude", undefined, "test-model");
  const pattern = new RegExp(
    `^${template.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/<model>/g, "[^ ]+").replace(/<id>/g, "[^ ]+")}$`,
  );
  assert.ok(
    pattern.test(built),
    `the doc's trailer template "${template}" does not match the line modelTrailerLine builds ("${built}")`,
  );
});
