import test from "node:test";
import assert from "node:assert/strict";
import { ASSIGNED_CLAIMS_RULE, ASSIGNED_REPLY_ENDINGS, CLAIMS_RULE, REPLY_ENDINGS } from "../src/verdict/reply-contract.js";
import {
  ROOT_FROM_WORKTREE,
  buildDirectorPrompt,
  buildRunPrompt,
  principleBullets,
} from "../src/prompt/prompt.js";
import {
  KILL_BY_PID_RULE,
  SYNTHETIC_LOAD_RULE,
  TEST_ORACLE_RULE,
  TEST_RUNNER_RULE,
  contextBudgetRule,
} from "../src/prompt/prompt-rules.js";
import { CLAUDE_DIALECT, CODEX_DIALECT, OPENCODE_DIALECT, PI_DIALECT } from "../src/prompt/dialect.js";
import { oneLine } from "./helpers/oracles.js";
import { ROLES, roleById } from "../src/roles/roles.js";
import { INSTANCE_ROLES } from "../src/roles/runner-ids.js";
import type { BuildCheck } from "../src/build/build-check-detect.js";

// The rules a run's prompt carries: commonRules on every run that chooses its own task (one
// compact prompt for every model since the longer full variant was deleted, 2026-10-19), and the
// goal-first assignedRules on an assigned feature or bugfix run (2026-12-10). These tests pin that
// each states every directive it owes and still ends on its reply contract.

const NPM_CHECK: BuildCheck = { kind: "npm", rootDir: ".", script: "test" };
const PRINCIPLES = `# Principles

Design principles this project holds — the codified answer to "what would a senior engineer do."
Every role's prompt carries these.

- Zero incidental runtime dependencies.
- Opinionated defaults over configuration.`;

function feature(assigned?: boolean): string {
  const role = roleById("feature");
  assert.ok(role);
  return buildRunPrompt({
    role,
    principles: PRINCIPLES,
    check: NPM_CHECK,
    today: "2026-10-17",
    ...(assigned === undefined ? {} : { assigned }),
  });
}

/** The directives every run's rules must state: each one is a rule the prompt carries for a
 * reason (an incident, a reviewer rejection cause), so a rewording may drop the reason but never
 * the rule. */
const DIRECTIVES: readonly string[] = [
  "$TMPDIR",
  "mktemp",
  `Never cd to the repo root (\`${ROOT_FROM_WORKTREE}\`)`,
  `${ROOT_FROM_WORKTREE}/node_modules`,
  "Never run an unbounded scan",
  "wait forever",
  "at most 30 minutes",
  "check.log 2>&1",
  TEST_RUNNER_RULE,
  TEST_ORACLE_RULE,
  KILL_BY_PID_RULE,
  SYNTHETIC_LOAD_RULE,
  "Never create, amend, or revert git commits, branches, or merges",
  "Never touch the .tumwater directory or tumwater.json.",
  "between the tumwater:prompt markers",
  "docs/invariants.md",
  "QUESTIONS.md under ## Open",
  "**Refused <YYYY-MM-DD> by <role>: <one-line reason>**",
  "That note is the only change a refusing run leaves.",
  "A plan with nothing to build",
  "is a plan defect, not a refusal",
  "`Refused` is reserved for a product or design decision that is the user's to make",
  "SUMMARY, WHY, RISK, VERIFIED",
  '"byte-identical"',
  "Never state test or suite counts",
  "LAST edit",
  "wc -l",
  "grep -n",
  // The reworded write instruction (typed role notes part 2/3) names the lesson commands and
  // states the lesson-versus-note rule, so the run is told where durable knowledge belongs.
  "tumwater-notes lesson add",
  "tumwater-notes lesson replace L<n>",
  "tumwater-notes lesson retire L<n>",
  "still be true and useful in a week",
  PI_DIALECT.readRange,
  PI_DIALECT.oversizedOutput,
  "ONE focused task",
  REPLY_ENDINGS,
];

test("an unassigned run's prompt states every directive", () => {
  for (const prompt of [oneLine(feature()), oneLine(feature(false))]) {
    for (const d of DIRECTIVES) assert.ok(prompt.includes(oneLine(d)), `prompt states: ${d}`);
  }
});

/** The directives the goal-first rules owe an assigned run: commonRules' list, minus what an
 * assigned run does not need (choosing a task, the plan-defect routing its charter states) and
 * said once each in fewer words. Each entry is the phrase that carries the rule, so a rewording
 * that drops a rule fails here. */
const ASSIGNED_DIRECTIVES: readonly string[] = [
  "leave all git state changes to it",
  "Run the tests that cover your change",
  "you need no baseline run",
  "its declared check, or the test framework its suite already uses",
  "`npx vitest`",
  `The repo root (\`${ROOT_FROM_WORKTREE}\`) is the live checkout`,
  `\`${ROOT_FROM_WORKTREE}/node_modules\`, which your worktree borrows`,
  "$TMPDIR",
  "a time limit and no TTY",
  "stop only processes you started, by PID",
  "never leave CPU load running past the command that started it",
  ".tumwater/, tumwater.json, the brief block in README.md (between the tumwater:prompt markers) and PRINCIPLES.md",
  "docs/invariants.md",
  "`grep -n` and ranged reads",
  "read entries by line range",
  PI_DIALECT.contextNote ?? "",
  "derive expected values from the inputs or the contract",
  "QUESTIONS.md under ## Open",
  "**Refused <YYYY-MM-DD> by <role>:",
  "tumwater-notes lesson add",
  ASSIGNED_CLAIMS_RULE,
  ASSIGNED_REPLY_ENDINGS,
];

test("an assigned feature or bugfix run's goal-first prompt states every directive it owes", () => {
  assert.ok(PI_DIALECT.contextNote, "pi's context note exists, so its directive is not vacuous");
  assert.match(PI_DIALECT.contextNote, /passes 50%, 70% and 85% full/);
  for (const id of ["feature", "bugfix"]) {
    const role = roleById(id);
    assert.ok(role?.assignedFind);
    const prompt = oneLine(buildRunPrompt({ role, check: NPM_CHECK, gateCommand: "npm run test:gate", assigned: true }));
    for (const d of ASSIGNED_DIRECTIVES) assert.ok(prompt.includes(oneLine(d)), `${id} prompt states: ${d}`);
    assert.ok(prompt.includes("runs the full gate (`npm run test:gate`)"), "the configured gate command is named");
    assert.ok(prompt.includes("don't run the full gate yourself"));
  }
});

test("the rules end on their reply contract, right after their claims rule", () => {
  const unassigned = feature(false);
  assert.ok(unassigned.endsWith(REPLY_ENDINGS), "the reply contract is the last thing in the prompt");
  assert.ok(unassigned.includes(CLAIMS_RULE));
  assert.ok(unassigned.indexOf(CLAIMS_RULE) < unassigned.indexOf("How to end your reply"));
  assert.ok(unassigned.includes(contextBudgetRule(PI_DIALECT)));
  const assigned = feature(true);
  assert.ok(assigned.endsWith(`${ASSIGNED_CLAIMS_RULE}\n\n${ASSIGNED_REPLY_ENDINGS}`), "claims, then the reply contract, close the prompt");
  assert.ok(!assigned.includes(REPLY_ENDINGS) && !assigned.includes(CLAIMS_RULE), "one contract, not both");
});

test("an assigned run gets its goal-first charter, an unassigned one its choosing steps and the brief", () => {
  const assigned = feature(true);
  assert.ok(assigned.includes(`Your task this run: ${roleById("feature")!.assignedFind!.trim()}`));
  assert.ok(!assigned.includes("Implement the SINGLE most valuable planned feature"), "no choosing steps");
  assert.ok(!assigned.includes("<backlog-index>"), "no pointer at an index the run does not carry");
  assert.ok(!assigned.includes("Rules for this run:"), "not the choosing run's rules");
  const unassigned = feature(false);
  assert.match(unassigned, /Your task this run:\nImplement the SINGLE most valuable planned feature/);
  assert.match(unassigned, /First read the project brief \(README\.md\) in full, plus QUESTIONS\.md when present\./);
  assert.match(unassigned, /<backlog-index> block/);
  assert.equal(feature(), unassigned, "omitted means unassigned");
});

test("every role that can hold an assigned entry has a goal-first charter", () => {
  // commonRules carries only the choosing run's orientation, so a role that can be assigned an
  // entry (a claim) without an assignedFind would be told to choose from an index it lacks.
  for (const id of INSTANCE_ROLES) assert.ok(roleById(id)?.assignedFind, `${id} has an assignedFind`);
  // And an assigned run of any other role keeps its own charter and the shared rules.
  for (const role of ROLES.filter((r) => r.assignedFind === undefined)) {
    const prompt = buildRunPrompt({ role, assigned: true });
    assert.ok(prompt.includes(`Your task this run:\n${role.find.trim()}`), role.id);
    assert.ok(prompt.endsWith(REPLY_ENDINGS), role.id);
  }
});

test("the principles block carries only the bullets, and the brief is never inlined", () => {
  const prompt = feature();
  assert.match(prompt, /<principles>\n- Zero incidental runtime dependencies\./);
  assert.ok(!prompt.includes("codified answer"));
  assert.ok(!prompt.includes("<project-prompt>"), "the run reads the brief file instead");
  const director = buildDirectorPrompt("add dark mode", PRINCIPLES, NPM_CHECK, undefined, "2026-10-17");
  assert.ok(director.endsWith(REPLY_ENDINGS));
  assert.match(director, /First read the project brief/);
  assert.ok(!director.includes("codified answer"));
  assert.ok(!director.includes("<project-prompt>"));
});

test("principleBullets starts at the first list item and keeps a file without one whole", () => {
  assert.equal(principleBullets("# P\n\nIntro.\n\n- a\n- b\n\n## More\n\n* c"), "- a\n- b\n\n## More\n\n* c");
  assert.equal(principleBullets("- a\n- b"), "- a\n- b");
  assert.equal(principleBullets("No list at all."), "No list at all.");
  assert.equal(principleBullets(""), "");
});

test("the rules keep the npm-only and dialect-specific lines conditional", () => {
  const role = roleById("bugfix");
  assert.ok(role);
  const cargo = buildRunPrompt({
    role,
    check: { kind: "command", command: "cargo test", cwd: ".", timeoutMs: 300_000 },
  });
  assert.ok(!cargo.includes("node_modules"), "no node_modules line outside an npm project");
  const claude = buildRunPrompt({ role, agent: "claude" });
  assert.ok(claude.includes(contextBudgetRule(CLAUDE_DIALECT)));
  // The goal-first rules too: no node_modules outside npm, the declared check named when there
  // is no gate command, and a non-pi backend's own oversized-output rule in place of pi's
  // context note.
  const cargoAssigned = buildRunPrompt({
    role,
    assigned: true,
    check: { kind: "command", command: "cargo test", cwd: ".", timeoutMs: 300_000 },
  });
  assert.ok(!cargoAssigned.includes("node_modules"));
  assert.ok(oneLine(cargoAssigned).includes("Run `cargo test` (the project's declared check) after your change"));
  assert.ok(!cargoAssigned.includes("full gate"));
  const claudeAssigned = oneLine(buildRunPrompt({ role, agent: "claude", assigned: true }));
  assert.ok(claudeAssigned.includes(oneLine(CLAUDE_DIALECT.oversizedOutput)));
  assert.ok(claudeAssigned.includes(oneLine(CLAUDE_DIALECT.readRange)));
  assert.ok(!claudeAssigned.includes("`checkpoint`"), "pi's checkpoint tool is pi's alone");
});

test("a backend's own rules ride the run prompt", () => {
  // OpenCode's shell rules (a 2-minute default timeout, background commands killed at run end)
  // are a dialect's backendRules; the rules must state each (plans/opencode-backend.md §9 item 1).
  const role = roleById("feature");
  assert.ok(role);
  const rules = OPENCODE_DIALECT.backendRules ?? [];
  assert.ok(rules.length > 0);
  for (const assigned of [false, true]) {
    const prompt = buildRunPrompt({ role, agent: "opencode", assigned });
    for (const rule of rules) assert.ok(prompt.includes(`- ${rule}`), `${assigned ? "assigned" : "unassigned"} prompt states: ${rule}`);
  }
});

test("a codex run's prompt carries the codex dialect's rules beside the OpenCode cases", () => {
  // Codex's dialect (plans/codex-backend.md §6): the `sed`-only reading-budget rule (it has
  // no read tool), the `…N tokens truncated…` oversized-output wording (finding 18), and one
  // backend rule about polling a long command with write_stdin (finding 19).
  const role = roleById("feature");
  assert.ok(role);
  const rules = CODEX_DIALECT.backendRules ?? [];
  assert.ok(rules.length > 0);
  for (const assigned of [false, true]) {
    const prompt = buildRunPrompt({ role, agent: "codex", assigned });
    assert.ok(oneLine(prompt).includes(oneLine(CODEX_DIALECT.readRange)), `${assigned} prompt states the codex read range`);
    assert.ok(oneLine(prompt).includes("…N tokens truncated…"), `${assigned} prompt states the codex truncation marker`);
    for (const rule of rules) assert.ok(prompt.includes(`- ${rule}`), `${assigned ? "assigned" : "unassigned"} prompt states: ${rule}`);
  }
});
