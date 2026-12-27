// The prompt dialect (plans/agent-backends.md "What the pi extensions did, per backend",
// PLANS.md "Agent backends, part 5/7"): the only backend-specific prompt text — the notes
// tool's name and the oversized-output rule. pi's reading-budget text is pinned byte for byte;
// claude's names its own read tool and output-spill behavior.
import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDirectorPrompt,
  buildRunPrompt,
  roleNotesInstruction,
} from "../src/prompt/prompt.js";
import { contextBudgetRule } from "../src/prompt/prompt-rules.js";
import { buildResumePrompt } from "../src/prompt/prompt-followup.js";
import { CLAUDE_DIALECT, CODEX_DIALECT, OPENCODE_DIALECT, PI_DIALECT, dialectFor } from "../src/prompt/dialect.js";
import { roleById } from "../src/roles/roles.js";

test("pi's reading-budget rule is pinned byte for byte", () => {
  // The rule every run carries, verbatim, so any drift in the pi dialect is a test failure, not
  // a silent prompt change.
  const pinned = `- Everything you read stays in your context until the run ends and is re-sent on every turn;
  a run that fills the window merges nothing. A whole read of a 500-line file costs ~5k tokens.
- Check size first (\`wc -l\`) and read files over ~150 lines in ranges: find the lines with
  \`grep -n\`, then read them with the read tool's offset/limit (or \`sed -n 'A,Bp'\`).
- Cap command output with \`head\`/\`tail\`; never dump a file, a log, or a test run. Do not
  re-read what you already saw.
- Issue lookups that do not depend on each other as separate tool calls in the same turn; keep
  dependent steps sequential.
- Oversized tool results come back as head+tail around a marker that names the omitted amount
  and where the full output lives — follow the pointer (re-read with \`offset\`/\`limit\`, or open
  the full-output file path) instead of retrying the same read.`;
  assert.equal(contextBudgetRule(PI_DIALECT), pinned);
  assert.equal(contextBudgetRule(), pinned, "pi's dialect is the default");
  // The notes instruction is the same on every backend (part 2/4): it names the
  // tumwater-notes command, never a per-backend tool.
  const instruction = roleNotesInstruction();
  assert.match(instruction, /tumwater-notes write <<'TUMWATER_NOTES'/);
  assert.ok(!instruction.includes("role_notes"), "the instruction names the command, not a tool");
});

test("claude's dialect differs only in the tool name and output-spill wording", () => {
  const claude = contextBudgetRule(CLAUDE_DIALECT);
  assert.notEqual(claude, contextBudgetRule(PI_DIALECT));
  assert.match(claude, /saved to a file the tool names/);
  assert.match(claude, /the Read tool's offset\/limit/);
  assert.ok(!claude.includes("head+tail"), "claude's spill is a named file, not a marker");
  assert.equal(dialectFor("claude"), CLAUDE_DIALECT);
  assert.equal(dialectFor("pi"), PI_DIALECT);
  assert.equal(dialectFor(undefined), PI_DIALECT, "an unset agent speaks pi's dialect");
});

test("an unregistered backend id falls back to pi's dialect, the backend agent-run.ts routes it to", () => {
  // agent-run.ts spawns `backendById(config.agent ?? DEFAULT_BACKEND) ?? piBackend`, so an
  // unregistered id runs on pi — the dialect table must answer the same way, or buildRunPrompt
  // reads `readRange` off undefined. The key must be defined-but-missing: undefined takes the
  // first ?? and never reaches this fallback.
  assert.equal(dialectFor("gemini"), PI_DIALECT);
  assert.equal(dialectFor(""), PI_DIALECT);
});

test("every backend's run prompt names the tumwater-notes command, and none names the old tools", () => {
  const role = roleById("feature")!;
  for (const agent of ["pi", "claude", "opencode"] as const) {
    const prompt = buildRunPrompt({ role, agent });
    assert.match(prompt, /tumwater-notes write <<'TUMWATER_NOTES'/, `${agent} names the notes command`);
    assert.ok(!prompt.includes("role_notes"), `${agent} never names the pi tool`);
    assert.ok(!prompt.includes("mcp__tumwater__role_notes"), `${agent} never names claude's MCP tool`);
    assert.ok(!prompt.includes("tumwater_role_notes"), `${agent} never names opencode's MCP tool`);
  }
  const claude = buildRunPrompt({ role, agent: "claude" });
  assert.match(claude, /saved to a file the tool names/);
});

test("codex's dialect carries both backend rules, and pi/claude/opencode never see the file-edit rule", () => {
  assert.equal(dialectFor("codex"), CODEX_DIALECT);

  const role = roleById("feature")!;
  const codex = buildRunPrompt({ role, agent: "codex" });
  // Part 7: the codex prompt asks for `apply_patch` file edits exactly once.
  const rule = "Edit and create files with the `apply_patch` tool, not shell redirection (`>`, `>>`, `tee`) or `sed -i`.";
  assert.equal(codex.split(rule).length - 1, 1, "the apply_patch rule appears exactly once");
  // The other backend rule (the write_stdin polling rule) is still present.
  assert.match(codex, /Keep calling `write_stdin` with that session id/);
  // pi, claude and opencode never see the apply_patch rule.
  for (const agent of ["pi", "claude", "opencode"] as const) {
    const prompt = buildRunPrompt({ role, agent });
    assert.ok(!prompt.includes("apply_patch"), `${agent} never sees the apply_patch file-edit rule`);
  }
});

test("the notes instruction is backend-independent and names only the command", () => {
  // Part 2/4: the one carrier is the tumwater-notes command, so roleNotesInstruction takes no
  // dialect and never names a per-backend tool.
  const instruction = roleNotesInstruction();
  assert.match(instruction, /save it as the full replacement note \(at most 4 KB\) by running:/);
  assert.match(instruction, /tumwater-notes write <<'TUMWATER_NOTES'/);
  assert.match(instruction, /^TUMWATER_NOTES$/m, "the heredoc delimiter closes the instruction");
  assert.ok(!instruction.includes("role_notes"));
});

test("opencode's dialect carries both backend rules", () => {
  assert.equal(dialectFor("opencode"), OPENCODE_DIALECT);
  assert.match(roleNotesInstruction(), /tumwater-notes write <<'TUMWATER_NOTES'/, "the instruction names the command");

  const role = roleById("feature")!;
  const opencode = buildRunPrompt({ role, agent: "opencode" });
  assert.match(opencode, /tumwater-notes write <<'TUMWATER_NOTES'/, "the opencode prompt names the notes command");
  assert.ok(!opencode.includes("call role_notes with"), "opencode never sees the pi tool name");
  assert.ok(!opencode.includes("mcp__tumwater__role_notes"), "opencode never sees claude's MCP name");
  assert.ok(!opencode.includes("tumwater_role_notes"), "opencode no longer names its own MCP tool");
  // The two backend rules (plans/opencode-backend.md §5) ride the reading-budget section.
  assert.match(opencode, /pass `timeout` in milliseconds/);
  assert.match(opencode, /never set `background`/);
  assert.ok(opencode.includes("keeps only its last lines"), "opencode's oversized-output rule");
});

test("pi and claude prompts stay byte-identical: no backend blank line in the reading budget", () => {
  // Each prompt's Reading budget block is its pre-dialect rule text (contextBudgetRule), then the
  // dialect's backend rules one bullet each, then one blank line before "Where you work" —
  // rendered through the full buildRunPrompt so the block is compared byte-for-byte, the
  // regression for the earlier blank-line bug (a backend rule rendered as an empty line doubled
  // that separator). pi carries one backend rule (the checkpoint rubric, part 2/2); claude none.
  const backendRuleBlock = (rules: readonly string[] | undefined) =>
    rules && rules.length > 0 ? "\n" + rules.map((r) => `- ${r}`).join("\n") : "";
  for (const [agent, dialect] of [
    ["pi", PI_DIALECT],
    ["claude", CLAUDE_DIALECT],
  ] as const) {
    const prompt = buildRunPrompt({ role: roleById("feature")!, agent });
    const marker = "Reading budget:";
    const block = prompt.slice(
      prompt.indexOf(marker) + marker.length,
      prompt.indexOf("Where you work:"),
    );
    const expected = "\n" + contextBudgetRule(dialect) + backendRuleBlock(dialect.backendRules) + "\n\n";
    assert.equal(block, expected, `${agent} reading budget`);
  }
  assert.equal(PI_DIALECT.backendRules?.length, 1, "pi carries the checkpoint rubric as one rule");
  assert.match(PI_DIALECT.backendRules![0]!, /\`checkpoint\`/);
  assert.equal(CLAUDE_DIALECT.backendRules, undefined);
});

test("a claude director prompt carries claude's oversized-output wording", () => {
  const pi = buildDirectorPrompt("do a thing");
  assert.match(pi, /head\+tail around a marker/);
  assert.ok(!pi.includes("mcp__tumwater__role_notes"), "the director never gets the notes tool");

  const claude = buildDirectorPrompt("do a thing", undefined, undefined, undefined, undefined, undefined, "claude");
  assert.match(claude, /saved to a file the tool names/);
  assert.ok(!claude.includes("head+tail"), "claude's director prompt uses claude's wording");
});

test("a claude resume bridge carries claude's oversized-output wording; pi's the marker", () => {
  assert.match(buildResumePrompt("feature"), /head\+tail around a marker/);
  const claude = buildResumePrompt("feature", "restart", "claude");
  assert.match(claude, /saved to a file the tool names/);
  assert.ok(!claude.includes("head+tail"));
});
