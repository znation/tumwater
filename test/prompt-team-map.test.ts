import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { teamMapBlock, type TeamMember } from "../src/prompt/team-map.js";
import { buildDirectorPrompt } from "../src/prompt/prompt.js";
import { assembleRunPrompt } from "../src/run/run-prompt.js";
import { defaultConfig } from "../src/config/config.js";
import { customRole, DIRECTOR_ROLE, ROLES, roleById } from "../src/roles/roles.js";
import { freshRunnerState } from "../src/runner/runner-state.js";
import { enqueueRolePrompt } from "../src/inbox/inbox.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";

// The `<team>` block (Team context, part 1/2): its rendering from a literal roster, the duty each
// catalog role states, and the block a real run and the director prompt carry.

const DIRECTOR_ROW = "- director — routes the user's requests into PLANS.md, BUGS.md, PRINCIPLES.md and QUESTIONS.md";
const REVIEWER_ROW = "- reviewer — judges every change before it merges and again after; a rejection goes back to the author role with its reasons";

/** Every built-in role once, at one instance — the 17-role roster the team runs by default. */
function builtinRoster(): TeamMember[] {
  return ROLES.map((role) => ({ role, instances: 1 }));
}

/** The `- <id>…` rows of a rendered block, in the order they appear — the rows before the handoff
 * list, whose bullets share the same prefix. */
function roleRows(block: string): string[] {
  const lines = block.split("\n");
  const handoff = lines.indexOf("How work moves between roles:");
  return lines.slice(0, handoff).filter((line) => line.startsWith("- "));
}

test("teamMapBlock lists the two fixed rows, then every roster role in roster order, and only the self row carries (you)", () => {
  const block = teamMapBlock(builtinRoster(), "feature");
  const rows = roleRows(block);
  assert.equal(rows[0], DIRECTOR_ROW);
  assert.equal(rows[1], REVIEWER_ROW);
  const roleRowIds = rows.slice(2).map((row) => row.split(" — ")[0]?.replace("- ", "").replace(" (you)", ""));
  assert.deepEqual(roleRowIds, ROLES.map((r) => r.id));
  assert.equal(rows.length, 2 + 17);
  const youRows = rows.filter((row) => row.includes(" (you)"));
  assert.deepEqual(youRows, [`- feature (you) — ${roleById("feature")?.duty}`]);
  assert.match(block, /^<team>\nThe team you work on — tumwater schedules these roles, runs the merge gate, and does every git operation:\n/);
  assert.match(block, /\n\nHow work moves between roles:\n- Work worth building: a plan under PLANS\.md ## Planned\. /);
  assert.ok(block.endsWith("\n</team>"));
});

test("the rendered block of the 17 built-ins stays within its byte cap", () => {
  // The cap is part 1/2's 3,200 plus the 186 bytes the lever line gained when it named
  // `tumwater-team status` and `tumwater-team runs` (Team context, part 2/2).
  const block = teamMapBlock(builtinRoster(), "feature");
  assert.ok(Buffer.byteLength(block, "utf8") <= 3386, `block is ${Buffer.byteLength(block, "utf8")} bytes`);
});

test("the lever line names tumwater-team status and tumwater-team runs, and both only read", () => {
  const block = teamMapBlock(builtinRoster(), "feature");
  const lever = block.split("\n").find((line) => line.includes("Your levers are these files"));
  assert.ok(lever, "the block carries a lever line");
  assert.match(lever, /run tumwater-team status \(each role's current entry, main's check, the merge queue\)/);
  assert.match(lever, /or tumwater-team runs \(recent runs and their results\); both only read\./);
  assert.match(lever, /You cannot pause, prompt or configure another role\.$/);
});

test("every catalog role's duty is one non-empty line of at most 80 characters", () => {
  for (const role of ROLES) {
    assert.ok(role.duty.length > 0, `${role.id} has an empty duty`);
    assert.ok(!role.duty.includes("\n"), `${role.id} duty spans lines`);
    assert.ok(role.duty.length <= 80, `${role.id} duty is ${role.duty.length} characters`);
  }
});

test("a roster instance count above one shows in its row, and a count of one shows nothing", () => {
  const feature = roleById("feature");
  const bugfix = roleById("bugfix");
  assert.ok(feature && bugfix);
  const roster: TeamMember[] = [{ role: feature, instances: 3 }, { role: bugfix, instances: 1 }];
  const rows = roleRows(teamMapBlock(roster, "feature"));
  assert.equal(rows[2], `- feature (3 instances in parallel) (you) — ${feature.duty}`);
  assert.equal(rows[3], `- bugfix — ${bugfix.duty}`);
});

test("with selfId director the director row carries (you) and no role row does", () => {
  const block = teamMapBlock(builtinRoster(), DIRECTOR_ROLE);
  const rows = roleRows(block);
  assert.equal(rows[0], "- director (you) — routes the user's requests into PLANS.md, BUGS.md, PRINCIPLES.md and QUESTIONS.md");
  assert.equal(rows.filter((row) => row.includes("(you)")).length, 1);
});

test("a custom role's row takes the first sentence of its task as its duty", () => {
  const docs = customRole("docs", "Keep the examples/ directory current. Run them.");
  const rows = roleRows(teamMapBlock([{ role: docs, instances: 1 }], "feature"));
  assert.equal(rows[2], "- docs — Keep the examples/ directory current.");
});

test("a run's team block omits a disabled role and marks its own base role for a feature-2 run", () => {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, "README.md"), "# proj\n");
  const config = defaultConfig();
  config.roles.perf = { enabled: false };
  const result = assembleRunPrompt({
    root: dir,
    config,
    role: "feature-2",
    state: { ...freshRunnerState("feature-2") },
  });
  assert.ok(result);
  const block = result.prompt.slice(result.prompt.indexOf("<team>"), result.prompt.indexOf("</team>"));
  assert.ok(!/^- perf /m.test(block), "a disabled role must not appear in the team block");
  // No `instances` key in defaultConfig means DEFAULT_INSTANCES (3) for feature, so the row
  // states the real count; the old `?? 1` read would silently hide two siblings.
  assert.ok(block.includes(`- feature (3 instances in parallel) (you) — ${roleById("feature")?.duty}`));
});

test("the director's prompt carries the team block and drops the specialist-roles sentence", () => {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, "README.md"), "# proj\n");
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "prefer small plans");
  const config = defaultConfig();
  const result = assembleRunPrompt({
    root: dir,
    config,
    role: DIRECTOR_ROLE,
    state: { ...freshRunnerState(DIRECTOR_ROLE) },
  });
  assert.ok(result);
  assert.ok(result.prompt.includes("<team>\n"));
  assert.ok(result.prompt.includes("- director (you) — "));
  assert.doesNotMatch(result.prompt, /Other specialist roles continuously\s+implement/);
});

test("buildDirectorPrompt without a team block keeps the specialist-roles sentence", () => {
  const prompt = buildDirectorPrompt("add dark mode");
  assert.match(prompt, /Other specialist roles continuously\nimplement planned features from PLANS\.md and fix bugs from BUGS\.md\./);
  assert.ok(!prompt.includes("<team>"));
});
