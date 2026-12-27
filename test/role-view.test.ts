// Unit coverage for src/roles/role-view.ts (the thin collector behind `tumwater role <id>`, which
// fills role-view-types.ts's RoleViewPayload) and src/roles/role-render.ts (its Markdown
// renderer). The collector reads only persisted state —
// tumwater.json, the role's state file, the queue directories, the pause marker — so every
// test runs against a bare fixture dir with no team, which is also the degradation claim
// under test: a missing read yields its empty answer, never a throw.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { dayKey } from "../src/text/datetime.js";
import { projectCapHit } from "../src/budget/budget.js";
import { rolePayload } from "../src/roles/role-view.js";
import { renderRoleMarkdown } from "../src/roles/role-render.js";
import { enqueueRolePrompt } from "../src/inbox/inbox.js";
import { DIRECTOR_ROLE } from "../src/roles/roles.js";
import { contextBudgetRule } from "../src/prompt/prompt-rules.js";
import { PI_DIALECT } from "../src/prompt/dialect.js";
import { pausedRolesPath, roleLessonsPath, roleNotesPath } from "../src/paths.js";
import { freshRunnerState, saveRunnerState } from "../src/runner/runner-state.js";
import { readmeTemplate } from "../src/brief/brief.js";
import { DEFAULT_INSTANCES } from "../src/roles/runner-ids.js";
import { writeConfig, tmpdir, makeRepo, mainSha, commitIn } from "./fixtures/repo-fixtures.js";
import { recordParity } from "../src/observer/ci-parity.js";
import { writeModelsFile, writeOpencodeCache } from "./fixtures/models-fixtures.js";
import { writeClaudeAccount } from "../src/agent/claude/claude-account.js";
import { writeAccount } from "../src/agent/subscription-account.js";
import { writeEvents, writeOrchestratorMarker } from "./fixtures/log-fixtures.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";
import { NOW } from "./fixtures/time-fixtures.js";
import { recordFlow } from "../src/observer/qa-coverage.js";
import { recordFiled } from "../src/observer/feedback-filings.js";

const NO_MODELS = "/nonexistent/tumwater-test-models.json"; // readPiProviders degrades to []

function root(): string {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, "README.md"), readmeTemplate("proj", "Build a tiny thing.\n"));
  return dir;
}

/** The first `count` lines of a rendered document from `heading` on. */
function blockLines(md: string, heading: string, count: number): string[] {
  return md.slice(md.indexOf(heading)).split("\n").slice(0, count);
}

function pauseRoles(dir: string, roles: string[]): void {
  writeFileDeep(pausedRolesPath(dir), JSON.stringify({ roles, at: Date.now() }));
}

test("a built-in role's payload resolves identity, tier, defaults, and its find text", () => {
  const dir = root();
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(p.id, "feature");
  assert.equal(p.title, "feature implementer");
  assert.equal(p.custom, false);
  assert.equal(p.enabled, true); // no config file: the defaults enable every built-in
  assert.equal(p.paused, false);
  assert.equal(p.tier, 0); // a work role
  assert.equal(p.instructions, null); // no override configured
  assert.match(p.find ?? "", /Implement the SINGLE most valuable planned feature in PLANS\.md/); // the find text, verbatim
  assert.equal(p.inboxCount, 0);
  assert.match(p.nextPrompt ?? "", /You are the "feature" role \(feature implementer\)/);
  assert.match(p.nextPrompt ?? "", /Implement the SINGLE most valuable planned feature in PLANS\.md/); // the find text rides in the preview
});

test("the config file's role overrides resolve: instructions, model pair, interval, disabled", () => {
  const dir = root();
  writeConfig(dir, {
    provider: "prov-a",
    model: "model-a",
    roles: {
      feature: {
        enabled: false,
        instructions: "Be terse.",
        provider: "prov-b",
        model: "model-b",
        thinking: "high",
        minTickIntervalSeconds: 300, // retired-name-ok: legacy alias
      },
    },
  });
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(p.enabled, false);
  assert.equal(p.instructions, "Be terse.");
  assert.equal(p.provider, "prov-b"); // the role override, not the top-level value
  assert.equal(p.model, "model-b");
  assert.equal(p.thinking, "high");
  assert.equal(p.minRunIntervalSeconds, 300);
  // The override rides along: the drawer can say the shown value is the role's own, not the
  // team default (the legacy alias resolved to the canonical key).
  assert.equal(p.minRunIntervalOverride, 300);
  // A role without overrides resolves to the top-level pair and the global interval
  // (bugfix carries no clock override of its own in the defaults) and carries no
  // minRunIntervalOverride — a payload without one stays byte-identical to before.
  const bugfix = rolePayload(dir, "bugfix", NO_MODELS);
  assert.equal(bugfix.provider, "prov-a");
  assert.equal(bugfix.model, "model-a");
  assert.equal(bugfix.instructions, null);
  assert.equal(bugfix.minRunIntervalSeconds, 20); // defaultConfig's global value
  assert.equal("minRunIntervalOverride" in bugfix, false);
});

test("a seeded built-in role with no file override reports no min-run-interval override", () => {
  // qa is a built-in whose catalog entry seeds minRunIntervalSeconds (7200 in config.ts's
  // defaults) even when the file never sets it. Presence must be judged against the FILE, not
  // the merged config — or every built-in role would look overridden (steward/qa/selfcheck/
  // readme/plan/organize) and the drawer's clear would be a no-op success that keeps the
  // seeded value. The payload carries the override only once the file sets the key.
  const dir = root();
  writeConfig(dir, {});
  const seeded = rolePayload(dir, "qa", NO_MODELS);
  assert.equal(seeded.minRunIntervalSeconds, 7200); // the catalog seed, not an override
  assert.equal("minRunIntervalOverride" in seeded, false);
  writeConfig(dir, { roles: { qa: { minRunIntervalSeconds: 300 } } });
  const set = rolePayload(dir, "qa", NO_MODELS);
  assert.equal(set.minRunIntervalSeconds, 300);
  assert.equal("minRunIntervalOverride" in set, true);
  assert.equal(set.minRunIntervalOverride, 300);
});

test("the role view reports the configured instance count only when set", () => {
  const dir = root();
  writeConfig(dir, { roles: { feature: { enabled: true, instances: 3 } } });
  const set = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(set.instances, 3);
  // An instance id resolves through its base role, like instructions and the min-run
  // override.
  const inst = rolePayload(dir, "feature-2", NO_MODELS);
  assert.equal(inst.instances, 3);
  // A role with no count configured carries no instances field — the payload stays
  // byte-identical to before.
  const unset = rolePayload(dir, "bugfix", NO_MODELS);
  assert.equal("instances" in unset, false);
});

test("renderRoleMarkdown prints the Instances line only when a count is configured", () => {
  const dir = root();
  writeConfig(dir, { roles: { feature: { instances: 3 } } });
  assert.match(renderRoleMarkdown(rolePayload(dir, "feature", NO_MODELS)), /- Instances: 3/);
  assert.doesNotMatch(renderRoleMarkdown(rolePayload(dir, "bugfix", NO_MODELS)), /- Instances:/);
});

test("the role view renders no review-after-merge row or fields", () => {
  const dir = root();
  // The retired afterMerge review tier is gone: no role's payload carries the control fields
  // and no render names a Review row.
  const payload = rolePayload(dir, "bugfix", NO_MODELS) as unknown as Record<string, unknown>;
  assert.equal(payload.reviewedAfterMerge, undefined);
  assert.equal(payload.reviewEnabled, undefined);
  assert.doesNotMatch(renderRoleMarkdown(rolePayload(dir, "bugfix", NO_MODELS)), /- Review:/);
  assert.doesNotMatch(renderRoleMarkdown(rolePayload(dir, "feature", NO_MODELS)), /- Review:/);
});

test("the payload carries the raw model-triple overrides only when the file sets them", () => {
  const dir = root();
  // A config that sets provider/model/thinking only through roles feature: the resolved
  // provider/model/thinking come from the top level, and the raw overrides ride along.
  writeConfig(dir, { model: "model-a", roles: { feature: { enabled: true, instances: 2, provider: "prov-b", model: "model-b", thinking: "high" } } });
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(p.providerOverride, "prov-b");
  assert.equal(p.modelOverride, "model-b");
  assert.equal(p.thinkingOverride, "high");
  // An instance id resolves the overrides through its base role, like instructions and the
  // min-run override.
  const inst = rolePayload(dir, "feature-2", NO_MODELS);
  assert.equal(inst.modelOverride, "model-b");
  // A role the file gives no overrides carries none — the payload stays byte-identical.
  const none = rolePayload(dir, "bugfix", NO_MODELS);
  assert.equal("providerOverride" in none, false);
  assert.equal("modelOverride" in none, false);
  assert.equal("thinkingOverride" in none, false);
  // A partial triple carries only the fields the file sets.
  writeConfig(dir, { roles: { feature: { model: "m" } } });
  const partial = rolePayload(dir, "feature", NO_MODELS);
  assert.equal("providerOverride" in partial, false);
  assert.equal(partial.modelOverride, "m");
  assert.equal("thinkingOverride" in partial, false);
});

test("the payload names the raw backend override only when the file sets it", () => {
  const dir = root();
  // A config that sets roles.feature.backend: the resolved `backend` field reflects the
  // selector/agent wiring, and the raw override rides along for the drawer to prefill from.
  writeConfig(dir, { roles: { feature: { enabled: true, backend: "claude" } } });
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(p.backendOverride, "claude");
  // A role the file leaves unset carries none — the payload stays byte-identical to before,
  // even for a catalog role whose resolved backend is not pi.
  const none = rolePayload(dir, "bugfix", NO_MODELS);
  assert.equal("backendOverride" in none, false);
  assert.equal("providerOverride" in none, false);
  assert.equal("modelOverride" in none, false);
  assert.equal("thinkingOverride" in none, false);
});

test("an instance id resolves the instructions override through its base role", () => {
  const dir = root();
  writeConfig(dir, { roles: { feature: { instructions: "Stay small.", enabled: true, instances: 2 } } });
  // An instance id reads roles.feature.instructions (the key run-prompt reads), so the
  // drawer and `tumwater role feature-2` show — and can edit — the override its runs carry.
  const inst = rolePayload(dir, "feature-2", NO_MODELS);
  assert.equal(inst.instructions, "Stay small.");
  // The base role's own case is unchanged.
  const base = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(base.instructions, "Stay small.");
});

test("a configured fallback pair is reported, with its freeness verdict from pi's definitions", () => {
  const dir = root();
  writeConfig(dir, { fallbackModel: { provider: "free-prov", model: "free-model" } });
  const p = rolePayload(dir, "bugfix", NO_MODELS);
  assert.deepEqual(p.fallback, { provider: "free-prov", model: "free-model" });
  assert.equal(p.fallbackFree, false); // no definitions file: not provably free
  // No fallback configured: null pair, and the definitions file is never consulted.
  const bare = rolePayload(root(), "bugfix", NO_MODELS);
  assert.equal(bare.fallback, null);
  assert.equal(bare.fallbackFree, false);
});

test("an opencode fallback pair reads free in the role view only when the cached catalog prices it free", () => {
  // Part 6b/7: the fallback free-ness verdict reads the opencode catalog exactly as the budget
  // gate does, so `tumwater role` cannot disagree with the gate about a fallback it would
  // engage. A missing cache (no catalog read) leaves the pair NOT free — the safe direction.
  const dir = root();
  writeConfig(dir, { fallback: [{ backend: "opencode", model: "deepseek-v4.1-flash-free" }] });
  const noCache = rolePayload(dir, "bugfix", NO_MODELS);
  assert.equal(noCache.fallbackFree, false, "no cached catalog: an opencode fallback is not provably free");
  writeOpencodeCache(dir); // the fixture prices the gateway free model free
  const withCache = rolePayload(dir, "bugfix", NO_MODELS);
  assert.equal(withCache.fallbackFree, true, "a catalog-free opencode fallback reads free to the view");
  assert.deepEqual(withCache.fallback, { backend: "opencode", provider: "opencode", model: "deepseek-v4.1-flash-free" });
});

test("a subscription claude fallback reads free in the role view", () => {
  const dir = root();
  writeConfig(dir, { fallback: [{ backend: "claude", model: "claude-sonnet-5-5" }] });
  writeClaudeAccount(dir, { billing: "subscription", observedAt: Date.now(), windows: {} });
  const p = rolePayload(dir, "bugfix", NO_MODELS);
  assert.deepEqual(p.fallback, { backend: "claude", provider: "claude", model: "claude-sonnet-5-5" });
  assert.equal(p.fallbackFree, true); // the account's subscription makes the claude pair free
});

test("a subscription codex fallback reads free in the role view, like the budget gate", () => {
  // The budget gate prices a codex fallback through its own backend's account; the view must
  // read that same account so `tumwater role` cannot call free what the gate refuses, or vice
  // versa.
  const dir = root();
  writeConfig(dir, { fallback: [{ backend: "codex", model: "gpt-6-luna" }] });
  writeAccount(dir, "codex", { billing: "subscription", observedAt: Date.now(), windows: {} });
  const p = rolePayload(dir, "bugfix", NO_MODELS);
  assert.deepEqual(p.fallback, { backend: "codex", provider: "codex", model: "gpt-6-luna" });
  assert.equal(p.fallbackFree, true, "the codex subscription account makes the fallback free");
  // API billing is not free: the account's billing verdict is what decides.
  writeAccount(dir, "codex", { billing: "api", observedAt: Date.now(), windows: {} });
  const api = rolePayload(dir, "bugfix", NO_MODELS);
  assert.equal(api.fallbackFree, false);
});

test("a custom role's task is its find text, and it reads as enabled and custom", () => {
  const dir = root();
  writeConfig(dir, { customRoles: [{ name: "greeter", task: "Say hello to the project." }] });
  const p = rolePayload(dir, "greeter", NO_MODELS);
  assert.equal(p.custom, true);
  assert.equal(p.title, "custom role");
  assert.equal(p.find, "Say hello to the project.");
  assert.equal(p.enabled, true); // a custom absent from `roles` stays enabled
  assert.equal(p.tier, 1); // customs are not catalog work roles
});

test("a custom role renders the task length against its 4096-char cap", () => {
  const dir = root();
  writeConfig(dir, { customRoles: [{ name: "greeter", task: "Say hello to the project." }] });
  const md = renderRoleMarkdown(rolePayload(dir, "greeter", NO_MODELS));
  assert.match(md, /## Find text\n\ntask: 25 of 4096 chars\n\n/);
  const built = renderRoleMarkdown(rolePayload(root(), "feature", NO_MODELS));
  assert.doesNotMatch(built, /task: \d+ of 4096 chars/);
});

test("the director is special-cased: no find text, and its inbox is its queue", () => {
  const dir = root();
  const idle = rolePayload(dir, "director", NO_MODELS);
  assert.equal(idle.find, null);
  assert.equal(idle.inboxCount, 0);
  assert.equal(idle.nextPrompt, null); // empty inbox: nothing to run, like the run itself
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "add a changelog");
  const busy = rolePayload(dir, "director", NO_MODELS);
  assert.equal(busy.inboxCount, 1);
  assert.match(busy.nextPrompt ?? "", /"director" role/);
  assert.match(busy.nextPrompt ?? "", /add a changelog/);
});

test("the director's Priority line reads first in line, its permit queue's front (plans/director-counts.md)", () => {
  const dir = root();
  const md = renderRoleMarkdown(rolePayload(dir, "director", NO_MODELS));
  assert.match(md, /- Priority: first in line \(your messages\)/);
});

test("a queued per-role prompt appears in the preview and stays queued", () => {
  const dir = root();
  enqueueRolePrompt(dir, "qa", "exercise the gui composer");
  const p = rolePayload(dir, "qa", NO_MODELS);
  assert.equal(p.inboxCount, 1);
  assert.match(p.nextPrompt ?? "", /<user-request>\nexercise the gui composer\n<\/user-request>/);
  // The peek never consumed: a second collection reads the same queue.
  assert.equal(rolePayload(dir, "qa", NO_MODELS).inboxCount, 1);
});

test("a paused role reads as paused; the pause marker is read, not required", () => {
  const dir = root();
  pauseRoles(dir, ["selfcheck"]);
  assert.equal(rolePayload(dir, "selfcheck", NO_MODELS).paused, true);
  assert.equal(rolePayload(dir, "qa", NO_MODELS).paused, false);
});

test("an unknown role throws the shared unknownRoleMessage wording", () => {
  assert.throws(() => rolePayload(root(), "bogus", NO_MODELS), /unknown role: bogus \(valid ids: /);
});

test("an instance id the config does not run throws unknownRoleMessage", () => {
  // Pinned to one instance each: at the shipped default `feature-2` is a valid id, so the
  // nearest id to a mistyped `feature-9` is `feature-2`, not the bare role this asserts on.
  const bare = root();
  writeConfig(bare, { roles: { feature: { instances: 1 }, bugfix: { instances: 1 } } });
  assert.throws(() => rolePayload(bare, "feature-9", NO_MODELS), /unknown role: feature-9 \(valid ids: /);
  assert.throws(() => rolePayload(bare, "feature-9", NO_MODELS), /did you mean `feature`/);
  const dir = root();
  writeConfig(dir, { roles: { feature: { enabled: true, instances: 2 } } });
  assert.ok(rolePayload(dir, "feature-4", NO_MODELS));
  assert.throws(() => rolePayload(dir, "feature-5", NO_MODELS), /unknown role: feature-5/);
});

// --- the renderer ---

test("renderRoleMarkdown renders the payload's sections, with verbatim text fenced", () => {
  const dir = root();
  writeConfig(dir, {
    provider: "prov-a",
    model: "model-a",
    fallbackModel: { provider: "fp", model: "fm" },
    roles: { feature: { instructions: "Be terse.\nThen terser." } },
  });
  enqueueRolePrompt(dir, "feature", "check the scheduler first");
  const md = renderRoleMarkdown(rolePayload(dir, "feature", NO_MODELS));
  assert.match(md, /^# tumwater role: feature$/m);
  assert.match(md, /- Role: "feature" \(feature implementer\)$/m);
  assert.match(md, /- State: enabled, not paused/);
  assert.match(md, /- Priority: work/);
  assert.match(md, /- Model: prov-a\/model-a \(default tier\)/m);
  assert.match(md, /- Over-cap model: fp\/fm \(priced\)/); // no definitions file in the fixture
  assert.match(md, /- Min run interval: 20s/);
  assert.match(md, /- Inbox: 1/);
  assert.match(md, /## Instructions override\n\ninstructions: 22 of 4096 chars\n\n```\nBe terse\.\nThen terser\.\n```/); // usage line, then verbatim, fenced
  assert.match(md, /## Find text/);
  assert.match(md, /check the scheduler first/); // the queued prompt rides in the preview
  assert.match(md, /## Next run's prompt/);
});

test("with several prompts queued, the next-run block discloses that only the oldest rides", () => {
  const dir = root();
  enqueueRolePrompt(dir, "feature", "cover the empty-input case");
  enqueueRolePrompt(dir, "feature", "also test the NaN path");
  const md = renderRoleMarkdown(rolePayload(dir, "feature", NO_MODELS));
  assert.match(md, /- Inbox: 2/);
  assert.match(
    md,
    /_\(the next run's prompt embeds the oldest inbox message — one is taken per run; 1 more waits?\)_/,
  ); // run-prompt dequeues exactly one per run — the block says so rather than reading as a contradiction
});

test("renderRoleMarkdown carries the notes and next-run blocks in place", () => {
  const dir = root();
  const notes = roleNotesPath(dir, "feature");
  writeFileDeep(notes, "the scheduler lives in team.ts\n");
  enqueueRolePrompt(dir, "feature", "cover the empty-input case");
  enqueueRolePrompt(dir, "feature", "also test the NaN path");
  const p = rolePayload(dir, "feature", NO_MODELS);
  const md = renderRoleMarkdown(p);
  // The Notes block is verbatim and fenced, then the Next run prompt block, then the
  // "more waits" disclosure when several prompts are queued.
  assert.deepEqual(blockLines(md, "## Notes", 5), ["## Notes", "", "```", "the scheduler lives in team.ts", "```"]);
  assert.ok(md.includes("## Next run's prompt"));
  assert.match(
    md,
    /_\(the next run's prompt embeds the oldest inbox message — one is taken per run; 1 more waits?\)_/,
  );
  // The Find text section sits before Notes, which sits before Next run prompt, with the same
  // fenced notes body.
  const findAt = md.indexOf("## Find text");
  const notesAt = md.indexOf("## Notes");
  const nextAt = md.indexOf("## Next run's prompt");
  assert.ok(findAt >= 0 && notesAt > findAt && nextAt > notesAt);
  assert.match(md, /## Notes\n\n```\nthe scheduler lives in team\.ts\n```/);
});

test("unset things render as explicit placeholder lines, not omissions", () => {
  const dir = root();
  const md = renderRoleMarkdown(rolePayload(dir, "director", NO_MODELS));
  assert.match(md, /- Model: pi default \(strong tier\)/m);
  assert.ok(!md.includes("Over-cap model")); // no fallback configured: no line at all
  assert.match(md, /## Instructions override\n\n_\(none\)_/);
  assert.match(md, /_\(none — the director is driven by its inbox, not by instructions\)_/);
  assert.match(md, /## Notes\n\n_\(none yet/); // the director has no notes
  assert.match(md, /## Next run's prompt\n\n_\(nothing to do this run\)_/);
});

test("a role's notes renders verbatim, or reads as none yet", () => {
  const dir = root();
  const notes = roleNotesPath(dir, "feature");
  writeFileDeep(notes, "the scheduler lives in team.ts\n");
  const md = renderRoleMarkdown(rolePayload(dir, "feature", NO_MODELS));
  assert.match(md, /## Notes\n\n```\nthe scheduler lives in team\.ts\n```/);
  // With a note, the Notes block names when it was last saved (the operator twin of the
  // prompt block's `last saved` age); a note-less role adds no such line.
  assert.match(md, /_Last saved .* — a snapshot of the past; verify its claims against the code\._/);
  assert.equal(rolePayload(dir, "feature", NO_MODELS).notes, "the scheduler lives in team.ts\n");

  // Empty or missing degrades to the placeholder, never a throw or a blank section.
  fs.writeFileSync(notes, "");
  const blank = renderRoleMarkdown(rolePayload(dir, "feature", NO_MODELS));
  assert.equal(rolePayload(dir, "feature", NO_MODELS).notes, null);
  assert.match(blank, /## Notes\n\n_\(none yet/);
  assert.doesNotMatch(blank, /_Last saved/);
});

test("rolePayload reads the role's lessons whole, one line each, null with none or for the director", () => {
  const dir = root();
  // A role with two stored lessons: the field renders them one line each, in file order.
  writeFileDeep(roleLessonsPath(dir, "feature"),
    "<!-- next: L3 -->\n- L1 (2026-11-12): first lesson\n- L2 (2026-11-13): second lesson\n");
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(p.lessons, "- L1 (2026-11-12): first lesson (12 bytes)\n- L2 (2026-11-13): second lesson (13 bytes)");

  // No lessons file: null. The director: null (it has no lessons, like its note).
  assert.equal(rolePayload(dir, "clean", NO_MODELS).lessons, null);
  assert.equal(rolePayload(dir, "director", NO_MODELS).lessons, null);
});

test("the role view names each lesson text's own UTF-8 byte size, not its character count", () => {
  const dir = root();
  writeFileDeep(roleLessonsPath(dir, "feature"), "<!-- next: L2 -->\n- L1 (2026-11-12): café\n");
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(p.lessons, "- L1 (2026-11-12): café (5 bytes)");
});

test("rolePayload reports lessonsUsage beside lessons; the render prints the store line", () => {
  const dir = root();
  const lessons = roleLessonsPath(dir, "feature");
  const text = "<!-- next: L3 -->\n- L1 (2026-11-12): first\n- L2 (2026-11-13): second\n";
  writeFileDeep(lessons, text);
  const p = rolePayload(dir, "feature", NO_MODELS);
  const expectedBytes = Buffer.byteLength(text, "utf8");
  assert.equal(p.lessons, "- L1 (2026-11-12): first (5 bytes)\n- L2 (2026-11-13): second (6 bytes)");
  assert.deepEqual(p.lessonsUsage, { lessons: 2, bytes: expectedBytes });
  const md = renderRoleMarkdown(p);
  assert.match(md, new RegExp(`_Lessons store: 2 of 12 lessons, ${expectedBytes} of 2048 bytes\._`));

  // Missing file and the director: no usage field, no line.
  assert.equal(rolePayload(dir, "clean", NO_MODELS).lessonsUsage, undefined);
  assert.equal(rolePayload(dir, "director", NO_MODELS).lessonsUsage, undefined);
  assert.doesNotMatch(renderRoleMarkdown(rolePayload(dir, "clean", NO_MODELS)), /Lessons store/);
});

test("a corrupted lessons file degrades to null lessons and no usage, never a throw", () => {
  const dir = root();
  writeFileDeep(roleLessonsPath(dir, "feature"), "- L1 (2026-11-12): no marker above me\n");
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(p.lessons, null);
  assert.equal(p.lessonsUsage, undefined);
  assert.doesNotMatch(renderRoleMarkdown(p), /Lessons store/);
});

test("a 12-lesson store prints 12 of 12 and a hand-edited store shows raw rendered bytes", () => {
  const dir = root();
  const lessons = roleLessonsPath(dir, "feature");
  const lines = ["<!-- next: L13 -->"];
  for (let i = 1; i <= 12; i++) lines.push(`- L${i} (2026-11-12): lesson ${i}`);
  writeFileDeep(lessons, lines.join("\n") + "\n");
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.deepEqual(p.lessonsUsage, { lessons: 12, bytes: Buffer.byteLength(lines.join("\n") + "\n", "utf8") });
  const md = renderRoleMarkdown(p);
  assert.match(md, /_Lessons store: 12 of 12 lessons, \d+ of 2048 bytes\._/);

  // A hand-edited store whose rendered bytes exceed the cap prints the actual figure.
  const overText = "<!-- next: L2 -->\n- L1 (2026-11-12): " + "x".repeat(2100) + "\n";
  writeFileDeep(lessons, overText);
  const over = renderRoleMarkdown(rolePayload(dir, "feature", NO_MODELS));
  const expectedOver = Buffer.byteLength(overText, "utf8");
  assert.match(over, new RegExp(`_Lessons store: 1 of 12 lessons, ${expectedOver} of 2048 bytes\._`));
});

test("a corrupted lessons file degrades to null, never a throw", () => {
  const dir = root();
  // A hand-corrupted file (no next-id marker) throws on parse; the collector degrades to
  // null the way a torn note does, so the inspection still renders.
  writeFileDeep(roleLessonsPath(dir, "feature"), "- L1 (2026-11-12): no marker above me\n");
  assert.equal(rolePayload(dir, "feature", NO_MODELS).lessons, null);
});

test("the Lessons section renders above the note, and a lesson-less role renders without it", () => {
  const dir = root();
  const notes = roleNotesPath(dir, "feature");
  writeFileDeep(notes, "the scheduler lives in team.ts\n");
  const lessons = roleLessonsPath(dir, "feature");

  // Lesson-less: the render is byte-identical to one without the Lessons section at all —
  // no "## Lessons" heading, no placeholder.
  const noLessons = renderRoleMarkdown(rolePayload(dir, "feature", NO_MODELS));
  assert.doesNotMatch(noLessons, /## Lessons/);
  assert.match(noLessons, /## Notes\n\n```\nthe scheduler lives in team\.ts\n```/);

  // With a lesson: a fenced Lessons section above the note.
  writeFileDeep(lessons, "<!-- next: L2 -->\n- L1 (2026-11-12): the scheduler lives in team.ts\n");
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(p.lessons, "- L1 (2026-11-12): the scheduler lives in team.ts (30 bytes)");
  const md = renderRoleMarkdown(p);
  assert.deepEqual(blockLines(md, "## Lessons", 5), ["## Lessons", "", "```", "- L1 (2026-11-12): the scheduler lives in team.ts (30 bytes)", "```"]);
  const lessonsAt = md.indexOf("## Lessons");
  const notesAt = md.indexOf("## Notes");
  assert.ok(lessonsAt >= 0 && notesAt > lessonsAt, "the Lessons section sits above the note");
  assert.match(md, /## Lessons\n\n```\n- L1 \(2026-11-12\): the scheduler lives in team\.ts \(30 bytes\)\n```/);
  assert.match(md, /## Notes\n\n```\nthe scheduler lives in team\.ts\n```/);
});

test("rolePayload carries the note's save time, and null without a note", () => {
  const dir = root();
  const notes = roleNotesPath(dir, "feature");
  writeFileDeep(notes, "a deliberately stale note\n");
  const pinned = new Date("2026-10-20T09:30:00Z").getTime();
  fs.utimesSync(notes, new Date(pinned), new Date(pinned));
  const saved = rolePayload(dir, "feature", NO_MODELS).noteSavedAt;
  // Within filesystem mtime granularity of the pinned instant.
  assert.ok(saved !== null && Math.abs(saved - pinned) < 2000);

  // Empty or missing note: noteSavedAt is null exactly like notes.
  fs.writeFileSync(notes, "");
  assert.equal(rolePayload(dir, "feature", NO_MODELS).noteSavedAt, null);
  fs.rmSync(notes, { force: true });
  assert.equal(rolePayload(dir, "feature", NO_MODELS).noteSavedAt, null);
  // The director has no note at all.
  assert.equal(rolePayload(dir, "director", NO_MODELS).noteSavedAt, null);
});

test("rolePayload reports the note's byte length, null without a note", () => {
  const dir = root();
  const notes = roleNotesPath(dir, "feature");
  writeFileDeep(notes, "the scheduler lives in team.ts\n");
  assert.equal(rolePayload(dir, "feature", NO_MODELS).noteBytes, 31);
  const md = renderRoleMarkdown(rolePayload(dir, "feature", NO_MODELS));
  assert.match(md, /_Note: 31 of 4096 bytes\._/);
  const usageAt = md.indexOf("_Note: 31 of 4096 bytes._");
  const lastSavedAt = md.indexOf("_Last saved");
  assert.ok(usageAt >= 0 && (lastSavedAt < 0 || usageAt < lastSavedAt));

  // A multi-byte character: the figure is UTF-8 bytes, not characters.
  writeFileDeep(notes, "é\n");
  assert.equal(rolePayload(dir, "feature", NO_MODELS).noteBytes, 3);
  assert.match(renderRoleMarkdown(rolePayload(dir, "feature", NO_MODELS)), /_Note: 3 of 4096 bytes\._/);

  fs.writeFileSync(notes, "");
  assert.equal(rolePayload(dir, "feature", NO_MODELS).noteBytes, null);
  assert.doesNotMatch(renderRoleMarkdown(rolePayload(dir, "feature", NO_MODELS)), /Note: \d/);
  fs.rmSync(notes, { force: true });
  assert.equal(rolePayload(dir, "feature", NO_MODELS).noteBytes, null);
  assert.equal(rolePayload(dir, "director", NO_MODELS).noteBytes, null);
});

test("the State line distinguishes disabled from paused, alone and together", () => {
  const dir = root();
  writeConfig(dir, { roles: { qa: { enabled: false } } });
  assert.match(renderRoleMarkdown(rolePayload(dir, "qa", NO_MODELS)), /- State: disabled, not paused/);
  pauseRoles(dir, ["qa"]);
  assert.match(renderRoleMarkdown(rolePayload(dir, "qa", NO_MODELS)), /- State: disabled, paused/);
});

test("rolePayload carries qa's flow coverage and no other role's", () => {
  const dir = root();
  recordFlow(dir, "status", "passed", undefined, NOW);
  const qa = rolePayload(dir, "qa", NO_MODELS);
  const statusRow = qa.flowCoverage!.find((r) => r.flow === "status");
  assert.deepEqual(statusRow, { flow: "status", lastRunAt: NOW, result: "passed" });
  // A menu flow never exercised reads as null lastRunAt and result.
  assert.deepEqual(qa.flowCoverage!.find((r) => r.flow === "gui"), {
    flow: "gui",
    lastRunAt: null,
    result: null,
  });
  // Every other role's payload carries no flowCoverage field.
  assert.equal(rolePayload(dir, "clean", NO_MODELS).flowCoverage, undefined);
});

test("rolePayload carries feedback's filings and no other role's", () => {
  const dir = root();
  // No ledger: feedback's payload still carries an empty filings list (empty, not absent).
  assert.deepEqual(rolePayload(dir, "feedback", NO_MODELS).filings, []);
  recordFiled(dir, 12, "post-review churn miscounted", NOW);
  const fb = rolePayload(dir, "feedback", NO_MODELS);
  assert.deepEqual(fb.filings, [
    { issue: 12, title: "post-review churn miscounted", filedAt: NOW },
  ]);
  // Every other role's payload carries no filings field.
  assert.equal(rolePayload(dir, "qa", NO_MODELS).filings, undefined);
  assert.equal(rolePayload(dir, "clean", NO_MODELS).filings, undefined);
  // The feedback render names each filing; an empty ledger reads as none filed yet.
  const md = renderRoleMarkdown(rolePayload(dir, "feedback", NO_MODELS));
  assert.match(md, /## Filings/);
  assert.match(md, /#12 post-review churn miscounted/);
  const bare = rolePayload(root(), "feedback", NO_MODELS);
  assert.deepEqual(bare.filings, []);
  assert.match(renderRoleMarkdown(bare), /none filed yet/);
});

test("a custom role renders as user-defined, on the maintenance tier", () => {
  const dir = root();
  writeConfig(dir, { customRoles: [{ name: "greeter", task: "Say hello to the project." }] });
  const md = renderRoleMarkdown(rolePayload(dir, "greeter", NO_MODELS));
  assert.match(md, /- Custom role: "greeter" \(custom role\)/);
  assert.match(md, /- Priority: maintenance or observer/);
});

test("the Model line shows a thinking level and drops a missing pair half", () => {
  const dir = root();
  writeConfig(dir, { thinking: "high", roles: { qa: { model: "m-only" } } });
  const md = renderRoleMarkdown(rolePayload(dir, "qa", NO_MODELS));
  assert.match(md, /- Model: m-only \(thinking: high\)/);
});

test("a one-sided fallback pair renders with its missing half dropped", () => {
  const dir = root();
  writeConfig(dir, { fallbackModel: { provider: "fp-only" } });
  const md = renderRoleMarkdown(rolePayload(dir, "qa", NO_MODELS));
  assert.match(md, /- Over-cap model: fp-only \(priced\)/);
});

test("a fallback pair priced free in pi's definitions renders as free", () => {
  const dir = root();
  writeConfig(dir, { fallbackModel: { provider: "lm-studio", model: "qwen3.8-27b" } });
  const file = path.join(dir, "models.json");
  fs.writeFileSync(
    file,
    JSON.stringify({ providers: { "lm-studio": { models: [{ id: "qwen3.8-27b" }] } } }),
  ); // no cost field: free
  const md = renderRoleMarkdown(rolePayload(dir, "qa", file));
  assert.match(md, /- Over-cap model: lm-studio\/qwen3\.8-27b \(free\)/);
});

test("a fenced block grows past any backtick run in the verbatim text", () => {
  const dir = root();
  writeConfig(dir, { roles: { feature: { instructions: "use ```md fences\nin docs" } } });
  const md = renderRoleMarkdown(rolePayload(dir, "feature", NO_MODELS));
  assert.match(md, /````\nuse ```md fences\nin docs\n````/); // four backticks close the block
});

test("modelTier resolves the model job tier: the catalog's assignment, then a tier-name override", () => {
  const dir = root();
  const p = rolePayload(dir, "plan", NO_MODELS);
  assert.equal(p.modelTier, "strong"); // the model catalog assigns plan the strong tier
  assert.match(renderRoleMarkdown(p), /- Model: .* \(strong tier\)/); // the renderer names it

  writeConfig(dir, { model: { default: "prov-a/model-a", strong: "prov-s/model-s:high" } });
  const mapped = rolePayload(dir, "plan", NO_MODELS);
  assert.equal(mapped.modelTier, "strong");
  assert.equal(mapped.model, "model-s"); // the strong tier's own map entry resolves
  assert.equal(mapped.provider, "prov-s");
  assert.equal(mapped.thinking, "high");

  // A tier-name roles.<id>.model names the tier directly; an undeclared tier inherits
  // the map's default entry (config-views' topTierSelector rule).
  writeConfig(dir, {
    model: { default: "prov-a/model-a", strong: "prov-s/model-s:high" },
    roles: { plan: { model: "small" } },
  });
  const overridden = rolePayload(dir, "plan", NO_MODELS);
  assert.equal(overridden.modelTier, "small");
  assert.equal(overridden.model, "model-a");
  assert.equal(overridden.provider, "prov-a");
});

test("the plan payload resolves the stop target without leaking a template", () => {
  const dir = root();
  const p = rolePayload(dir, "plan", NO_MODELS);
  assert.ok(p.find);
  assert.ok(!p.find.includes("{{"), "the find text carries no unresolved placeholder");
  // The shipped target: one eligible plan per default instance, plus one.
  assert.match(p.nextPrompt ?? "", new RegExp(`${DEFAULT_INSTANCES + 1} or more eligible plans`));
});

test("agent labels: a claude model job names the backend, pi stays byte-identical", () => {
  // Part 4f/7: with agent claude and no model, configForRole fills the tier default and the
  // renderer names it agent-qualified; a seam with no model at all falls back to `<agent>
  // default` rather than pi's label.
  const dir = root();
  writeConfig(dir, { backend: "claude" });
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(p.backend, "claude");
  assert.equal(p.model, "claude-haiku-5-5", "routeModel fills the default tier's model");
  assert.match(renderRoleMarkdown(p), /- Model: claude\/claude-haiku-5-5 \(default tier\)/m);
  assert.match(
    renderRoleMarkdown({ ...p, provider: undefined, model: undefined }),
    /- Model: claude default \(default tier\)/m,
  );

  // The pi default stays byte-identical to before routing.
  assert.match(renderRoleMarkdown(rolePayload(root(), "feature", NO_MODELS)), /- Model: pi default \(default tier\)/m);
});

// The claude seam's billing (plans/agent-backends.md §7/§8, PLANS.md part 6d/7): the role view
// names subscription (with its primary window) or API; a pi seam carries no billing line.
test("a claude model job's role view names its billing and subscription window", () => {
  const dir = root();
  writeConfig(dir, { backend: "claude" });
  writeClaudeAccount(dir, {
    billing: "subscription",
    observedAt: Date.now(),
    windows: { five_hour: { status: "allowed", utilization: 0.64, observedAt: Date.now() } },
  });
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(p.billing, "subscription");
  assert.equal(p.billingBackend, "claude");
  assert.equal(p.billingWindow, "five_hour");
  assert.match(renderRoleMarkdown(p), /- Billing: subscription \(5h window\)/m);

  writeClaudeAccount(dir, { billing: "api", observedAt: Date.now(), windows: {} });
  const api = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(api.billing, "api");
  assert.equal(api.billingWindow, undefined);
  assert.equal(api.billingBackend, "claude");
  assert.match(renderRoleMarkdown(api), /- Billing: API/m);

  // A pi seam carries no billing line at all, whatever the account file says.
  writeConfig(dir, {});
  const pi = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(pi.billingBackend, undefined);
  assert.doesNotMatch(renderRoleMarkdown(pi), /Billing:/m);
});

// A non-claude subscription backend (plans/codex-backend.md part 3c/9): the role view names
// the backend's own window on the billing line and in the "used up" phrase, not claude's.
test("a codex subscription account renders Codex window labels", () => {
  const dir = root();
  writeConfig(dir, { backend: "codex" });
  writeAccount(dir, "codex", {
    billing: "subscription",
    observedAt: Date.now(),
    windows: { seven_day: { status: "allowed", utilization: 0.31, observedAt: Date.now() } },
  });
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(p.billingBackend, "codex");
  assert.equal(p.billing, "subscription");
  assert.equal(p.billingWindow, "seven_day");
  assert.match(renderRoleMarkdown(p), /- Billing: subscription \(Codex 7d window\)/m);

  // A codex window hold words the chain's window reason.
  const returnsAt = new Date(2026, 9, 16, 17, 40).getTime();
  writeOrchestratorMarker(dir, [], {
    chain: { default: { pair: "p/m", step: 2, of: 3, reason: "window", returnsAt } },
  });
  assert.match(
    renderRoleMarkdown(rolePayload(dir, "feature", NO_MODELS)),
    /- Running on fallback 2 of 3 \(window used up, resets 17:40\)/,
  );
});

// Context-window visibility: the role view names the resolved primary seam's declared window,
// which sizes the bundled extensions' read caps. The run prompt is the same whatever the window,
// and the `nextPrompt` preview shows it.
test("the role view names the resolved seam's context window and previews the same prompt on any window", () => {
  const dir = root();
  const modelsPath = writeModelsFile(
    dir,
    JSON.stringify({
      providers: {
        local: {
          models: [
            { id: "tiny", contextWindow: 65536 },
            { id: "big", contextWindow: 262144 },
          ],
        },
      },
    }),
  );

  writeConfig(dir, { provider: "local", model: "tiny" });
  const small = rolePayload(dir, "feature", modelsPath);
  assert.equal(small.contextWindow, 65536);
  assert.match(renderRoleMarkdown(small), /^- Context window: 65\.5k tokens$/m);
  assert.equal(small.nextPrompt?.includes(contextBudgetRule(PI_DIALECT)), true);

  writeConfig(dir, { provider: "local", model: "big" });
  const big = rolePayload(dir, "feature", modelsPath);
  assert.equal(big.contextWindow, 262144);
  assert.match(renderRoleMarkdown(big), /^- Context window: 262\.1k tokens$/m);
  assert.equal(big.nextPrompt?.includes(contextBudgetRule(PI_DIALECT)), true);

  // An unresolvable seam (NO_MODELS): the window is unknown; the prompt is the same one.
  const unk = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(unk.contextWindow, null);
  assert.match(renderRoleMarkdown(unk), /^- Context window: unknown$/m);
  assert.equal(unk.nextPrompt?.includes(contextBudgetRule(PI_DIALECT)), true);
});

test("the role view names the fallback step a live orchestrator moved the role's tier to", () => {
  const dir = root();
  writeConfig(dir, { backend: "claude" });
  writeClaudeAccount(dir, {
    billing: "subscription",
    observedAt: Date.now(),
    windows: { five_hour: { status: "rejected", resetsAt: Date.now() + 3600_000, observedAt: Date.now() } },
  });
  assert.doesNotMatch(renderRoleMarkdown(rolePayload(dir, "feature", NO_MODELS)), /Running on fallback/);
  const returnsAt = new Date(2026, 9, 16, 17, 40).getTime();
  writeOrchestratorMarker(dir, [], {
    chain: { default: { pair: "p/m", step: 2, of: 3, reason: "window", returnsAt } },
  });
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(p.chainStep?.step, 2);
  assert.match(renderRoleMarkdown(p), /- Running on fallback 2 of 3 \(window used up, resets 17:40\)/);

  // A model-check move names the failed primary at step 1, and the unverified step past it.
  writeOrchestratorMarker(dir, [], { chain: { default: { pair: "p/m", step: 1, of: 2, reason: "model-check" } } });
  assert.match(
    renderRoleMarkdown(rolePayload(dir, "feature", NO_MODELS)),
    /- Running on fallback 1 of 2 \(primary failed its model check\)$/m,
  );
  writeOrchestratorMarker(dir, [], { chain: { default: { pair: "p/m", step: 2, of: 2, reason: "model-check" } } });
  assert.match(
    renderRoleMarkdown(rolePayload(dir, "feature", NO_MODELS)),
    /- Running on fallback 2 of 2 \(previous step has not passed its model check\)$/m,
  );
});

// A pi author with a claude reviewer (PLANS.md "Mixed claude + pi fleets, part 3/4" gap 7):
// the role's changes are reviewed on claude, so the role view names that billing too, not
// just the role's own seam.
test("a pi role with a claude reviewer shows claude billing; a pi reviewer does not", () => {
  const dir = root();
  writeConfig(dir, { review: { enabled: true, backend: "claude", model: "claude-sonnet-5-5" } });
  writeClaudeAccount(dir, {
    billing: "subscription",
    observedAt: Date.now(),
    windows: { five_hour: { status: "allowed", utilization: 0.5, observedAt: Date.now() } },
  });
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(p.backend, "pi", "the role's own model job is pi");
  assert.equal(p.billing, "subscription", "the claude reviewer's billing is shown");
  assert.equal(p.billingBackend, "claude", "the claude reviewer's backend is named");
  assert.match(renderRoleMarkdown(p), /- Billing: subscription \(5h window\)/m);

  // A pi reviewer leaves the role view without a billing line.
  writeConfig(dir, { review: { enabled: true, model: "pi-prov/m" } });
  assert.doesNotMatch(renderRoleMarkdown(rolePayload(dir, "feature", NO_MODELS)), /Billing:/m);
});

// Part 2/2: a pi seam that resolves no model names pi's own saved default from its
// settings.json beside the models catalog (readPiDefaultModel), the same rule status-data's
// snapshot applies. The formatted selector carries the effective thinking, so no separate
// ` (thinking: …)` suffix is added.
test("a pi model job naming no model shows pi's own saved default", () => {
  const dir = root();
  const modelsDir = path.join(dir, "pi-agent");
  fs.mkdirSync(modelsDir, { recursive: true });
  const modelsPath = path.join(modelsDir, "models.json");
  fs.writeFileSync(
    path.join(modelsDir, "settings.json"),
    JSON.stringify({
      defaultProvider: "prov",
      defaultModel: "org/m",
      modelThinkingLevels: { "prov/org/m": "low" },
    }),
  );
  const p = rolePayload(dir, "feature", modelsPath);
  assert.equal(p.piDefault, "prov/org/m:low");
  assert.match(renderRoleMarkdown(p), /- Model: pi default \(prov\/org\/m:low\) \(default tier\)/m);

  // The configured thinking wins over the default's: a role that names only a thinking level
  // still resolves no provider/model, so it rides pi's default at the configured level.
  writeConfig(dir, { provider: undefined, model: undefined, thinking: "high" });
  const p2 = rolePayload(dir, "feature", modelsPath);
  assert.equal(p2.piDefault, "prov/org/m:high");
  assert.match(renderRoleMarkdown(p2), /- Model: pi default \(prov\/org\/m:high\) \(default tier\)/m);

  // No settings.json beside the models catalog: nothing to name, so the seam reads `pi
  // default` with no selector and the payload carries no `piDefault` (the JSON is unchanged
  // for every other seam). Reset the config's thinking so the line is the bare default.
  writeConfig(dir, {});
  const bare = rolePayload(dir, "feature", path.join(dir, "empty", "models.json"));
  assert.equal(bare.piDefault, undefined);
  assert.match(renderRoleMarkdown(bare), /- Model: pi default \(default tier\)/m);
});

// Image input, part 5/5 (plans/image-input.md "Surfaces"): the role page carries an `Images:`
// line — the role's own capability and, when it cannot read images, where a blind read
// reroutes. The text-only default-tier role names its vision strong target; a vision role says
// yes; an unknown seam (no models file) says unknown rather than guessing.
test("role payload reports image input and the renderer's Images line", () => {
  const dir = root();
  const dirModels = tmpdir("role-image-");
  const models = writeModelsFile(
    dirModels,
    JSON.stringify({
      providers: {
        local: {
          models: [
            { id: "text" },
            { id: "vision", input: ["text", "image"] },
          ],
        },
      },
    }),
  );
  writeConfig(dir, { model: { default: "local/text", strong: "local/vision" } });
  const feature = rolePayload(dir, "feature", models); // rides default → text-only
  assert.equal(feature.imageInput, false);
  assert.equal(feature.imageReroute, "strong (local/vision)");
  const md = renderRoleMarkdown(feature);
  assert.match(md, /- Images: no — reruns on strong \(local\/vision\)/);

  const plan = rolePayload(dir, "plan", models); // rides strong → reads images
  assert.equal(plan.imageInput, true);
  assert.equal(plan.imageReroute, null);
  assert.match(renderRoleMarkdown(plan), /- Images: yes/);

  // An unknown seam (no models) reads unknown — never assumed capable.
  const unknown = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(unknown.imageInput, null);
  assert.match(renderRoleMarkdown(unknown), /- Images: unknown/);
});


// Recent runs (the `tumwater role <id>` section): the role's last few run_end
// results, read from the event log so the command answers with the team stopped. Newest
// first, at most 8, each with its time, result, duration, and summary.
test("role payload surfaces the newest run_end outcomes ordered newest-first", () => {
  const dir = root();
  const now = Date.now();
  // Seed 10 run_end events (oldest first in file order); only the newest 8 should surface.
  writeEvents(
    dir,
    Array.from({ length: 10 }, (_, i) => ({
      ts: now - (10 - i) * 60_000, // i=0 oldest (10m ago) … i=9 newest (1m ago)
      loop: "feature", // retired-name-ok: legacy event field in a fixture
      type: "run_end",
      run: i + 1,
      result: i % 2 === 0 ? "changed" : "no_change",
      durationMs: 30_000,
      summary: "run " + (i + 1),
    })),
  );
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(p.recentOutcomes!.length, 8); // capped at 8, not all 10
  assert.equal(p.recentOutcomes![0]!.ts, now - 60_000); // newest first
  assert.equal(p.recentOutcomes![0]!.result, "no_change"); // i=9 (odd)
  assert.equal(p.recentOutcomes![0]!.summary, "run 10");
  assert.equal(p.recentOutcomes![0]!.durationMs, 30_000); // durations ride along
  assert.equal(p.recentOutcomes![7]!.ts, now - 8 * 60_000); // the 8th newest is i=2
  assert.equal(p.recentOutcomes![7]!.result, "changed");
  // Only this role's events count: another role with no events carries no recentOutcomes.
  assert.equal(rolePayload(dir, "bugfix", NO_MODELS).recentOutcomes, undefined);
});

test("a torn run_end line (no usable ts/result/duration) contributes no recent outcome", () => {
  const dir = root();
  const now = Date.now();
  // The event log is read without a shape filter, so a torn or hand-edited line can carry a
  // non-numeric ts/durationMs or an empty result — the same foreign-shape every other
  // consumer guards with finiteNumber. A line missing a usable ts or result is as unusable
  // as an absent one and must not surface (no "Invalid Date", no literal "undefined").
  writeEvents(dir, [
    { ts: now - 120_000, loop: "feature", type: "run_end", run: 1, result: "changed" }, // retired-name-ok: legacy event field in a fixture
    { ts: "not-a-number", loop: "feature", type: "run_end", run: 2, result: "changed" }, // torn ts // retired-name-ok: legacy event field in a fixture
    { ts: now - 60_000, loop: "feature", type: "run_end", run: 3, result: "", durationMs: "not-a-number" }, // empty result + torn duration // retired-name-ok: legacy event field in a fixture
    { ts: now - 30_000, loop: "feature", type: "run_end", run: 4, result: "no_change", durationMs: 10_000 }, // retired-name-ok: legacy event field in a fixture
  ]);
  const o = rolePayload(dir, "feature", NO_MODELS).recentOutcomes!;
  assert.equal(o.length, 2); // only the two with a usable ts + result survive
  assert.ok(o.every((x) => Number.isFinite(x.ts) && typeof x.result === "string" && x.result.length > 0));
  const newest = o[0]!;
  assert.equal(newest.result, "no_change"); // newest valid survivor = run 4
  assert.equal(newest.ts, now - 30_000);
  assert.equal(newest.durationMs, 10_000); // a valid duration rides along
});

test("a run_end whose ts is finite but past Date's range contributes no outcome and no spend", () => {
  // The torn-line drop rule, applied through eventTs (the usable-instant home): a hand-edited
  // `1e16` — finite, but one digit past Date's ±8.64e15 ms range, year 318870 — carries no
  // usable timestamp, so the row surfaces no outcome and its usage folds into nothing, the
  // same as a torn ts.
  const dir = root();
  const now = Date.now();
  writeEvents(dir, [
    { ts: 1e16, loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 999, costUsd: 9 }, // retired-name-ok: legacy event field in a fixture
    { ts: now - 30_000, loop: "feature", type: "run_end", run: 2, result: "no_change", tokens: 100, costUsd: 0.01 }, // retired-name-ok: legacy event field in a fixture
  ]);
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(p.recentOutcomes!.length, 1); // the corrupt row is dropped like a torn ts
  assert.equal(p.recentOutcomes![0]!.ts, now - 30_000);
  assert.equal(p.recentOutcomes![0]!.result, "no_change");
  assert.deepEqual(p.usage, { tokens: 100, costUsd: 0.01, notionalCostUsd: 0, promptTokens: 0, cacheReadTokens: 0, preEditPromptTokens: 0 });
});

test("a role with no run_end events carries no recentOutcomes", () => {
  const dir = root();
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(p.recentOutcomes, undefined);
  assert.ok(!renderRoleMarkdown(p).includes("Recent runs"));
});

// The role's own spend (PLANS.md): rolePayload sums this role's run_end usage over the same
// retained event window recentOutcomes reads, through the shared eventUsage finiteness guard,
// and the renderer names it as a Spend line (a notional suffix only when non-zero).
test("role payload sums the role's usage and renders a Spend line", () => {
  const dir = root();
  const now = Date.now();
  writeEvents(dir, [
    { ts: now - 180_000, loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 6000, costUsd: 0.02, promptTokens: 30000, cacheReadTokens: 15000, preEditPromptTokens: 10000 }, // retired-name-ok: legacy event field in a fixture
    { ts: now - 120_000, loop: "feature", type: "run_end", run: 2, result: "no_change", tokens: 6500, costUsd: 0.03, notionalCostUsd: 0.05, promptTokens: 50000, cacheReadTokens: 25000, preEditPromptTokens: 10000 }, // retired-name-ok: legacy event field in a fixture
    // Another role's spend is not folded into this role's sum.
    { ts: now - 60_000, loop: "other", type: "run_end", run: 1, result: "changed", tokens: 99999, costUsd: 9.99 }, // retired-name-ok: legacy event field in a fixture
  ]);
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.deepEqual(p.usage, { tokens: 12500, costUsd: 0.05, notionalCostUsd: 0.05, promptTokens: 80000, cacheReadTokens: 40000, preEditPromptTokens: 20000 });
  const md = renderRoleMarkdown(p);
  assert.match(md, /- Spend: \$0\.05 · 12\.5k tokens · 80\.0k prompt tokens \(50% cached · 25% pre-edit\) · \$0\.05 notional/);
  // The line sits after Inbox and before the schedule lines.
  assert.ok(md.indexOf("- Inbox: 0") < md.indexOf("- Spend:"));
  assert.ok(md.indexOf("- Spend:") < md.indexOf("- Next run:"));

  // A zero notional omits the notional suffix.
  writeEvents(dir, [
    { ts: now - 60_000, loop: "feature", type: "run_end", run: 3, result: "changed", tokens: 1200, costUsd: 0.01 }, // retired-name-ok: legacy event field in a fixture
  ]);
  assert.match(renderRoleMarkdown(rolePayload(dir, "feature", NO_MODELS)), /- Spend: \$0\.01 · 1200 tokens$/m);
});

test("a prompt-only window carries usage and a prompt-token Spend line", () => {
  const dir = root();
  const now = Date.now();
  writeEvents(dir, [
    { ts: now - 60_000, loop: "feature", type: "run_end", run: 1, result: "changed", promptTokens: 80000, cacheReadTokens: 0, preEditPromptTokens: 0 }, // retired-name-ok: legacy event field in a fixture
  ]);
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.deepEqual(p.usage, { tokens: 0, costUsd: 0, notionalCostUsd: 0, promptTokens: 80000, cacheReadTokens: 0, preEditPromptTokens: 0 });
  assert.match(renderRoleMarkdown(p), /- Spend: \$0\.00 · 0 tokens · 80\.0k prompt tokens/);
  // pre-edit-only: (25% pre-edit) with no cached share
  const dir2 = root();
  writeEvents(dir2, [
    { ts: now - 60_000, loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 1200, promptTokens: 80000, preEditPromptTokens: 20000 }, // retired-name-ok: legacy event field in a fixture
  ]);
  assert.match(renderRoleMarkdown(rolePayload(dir2, "feature", NO_MODELS)), /- Spend: \$0\.00 · 1200 tokens · 80\.0k prompt tokens \(25% pre-edit\)/);
  // a share larger than the prompt clamps to 100%
  const dir3 = root();
  writeEvents(dir3, [
    { ts: now - 60_000, loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 100, promptTokens: 10000, cacheReadTokens: 50000 }, // retired-name-ok: legacy event field in a fixture
  ]);
  assert.match(renderRoleMarkdown(rolePayload(dir3, "feature", NO_MODELS)), /- Spend: \$0\.00 · 100 tokens · 10\.0k prompt tokens \(100% cached\)/);
});

test("a never-costly or never-run role carries no usage field or Spend line", () => {
  const dir = root();
  // Never ran: no usage at all, and the render stays byte-identical (no Spend line).
  const neverRan = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(neverRan.usage, undefined);
  assert.doesNotMatch(renderRoleMarkdown(neverRan), /- Spend:/);
  // Ran but with all-zero usage: the zero-means-absent convention drops the field.
  writeEvents(dir, [
    { ts: Date.now() - 60_000, loop: "feature", type: "run_end", run: 1, result: "changed" }, // retired-name-ok: legacy event field in a fixture
  ]);
  const zero = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(zero.usage, undefined);
  assert.doesNotMatch(renderRoleMarkdown(zero), /- Spend:/);
  // A torn line carrying only a share, with no prompt total, adds no usage either: the shares
  // are subsets of the prompt total, so one without a total is not a spend the line can render.
  const shareOnly = root();
  writeEvents(shareOnly, [
    { ts: Date.now() - 60_000, loop: "feature", type: "run_end", run: 1, result: "changed", cacheReadTokens: 500, preEditPromptTokens: 200 }, // retired-name-ok: legacy event field in a fixture
  ]);
  const shareOnlyPayload = rolePayload(shareOnly, "feature", NO_MODELS);
  assert.equal(shareOnlyPayload.usage, undefined);
  assert.doesNotMatch(renderRoleMarkdown(shareOnlyPayload), /- Spend:/);
});

test("a torn run_end line contributes nothing to the usage sum", () => {
  const dir = root();
  const now = Date.now();
  writeEvents(dir, [
    { ts: now - 120_000, loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 500, costUsd: 0.01 }, // retired-name-ok: legacy event field in a fixture
    // A non-numeric cost reads as 0 via eventUsage's finiteness guard; its tokens still count.
    { ts: now - 60_000, loop: "feature", type: "run_end", run: 2, result: "changed", tokens: 200, costUsd: "not-a-number" }, // retired-name-ok: legacy event field in a fixture
    // A torn ts (no usable timestamp) is as unusable as an absent run and spends nothing.
    { ts: "not-a-number", loop: "feature", type: "run_end", run: 3, result: "changed", tokens: 999, costUsd: 0.5 }, // retired-name-ok: legacy event field in a fixture
  ]);
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.deepEqual(p.usage, { tokens: 700, costUsd: 0.01, notionalCostUsd: 0, promptTokens: 0, cacheReadTokens: 0, preEditPromptTokens: 0 });
});

test("role markdown renders the Recent runs section before the instructions", () => {
  const dir = root();
  const now = Date.now();
  writeEvents(dir, [
    { ts: now - 120_000, loop: "feature", type: "run_end", run: 1, result: "changed", durationMs: 30_000, summary: "added a thing" }, // retired-name-ok: legacy event field in a fixture
    { ts: now - 60_000, loop: "feature", type: "run_end", run: 2, result: "no_change", summary: "nothing to do" }, // retired-name-ok: legacy event field in a fixture
  ]);
  const md = renderRoleMarkdown(rolePayload(dir, "feature", NO_MODELS));
  assert.match(md, /## Recent runs/);
  assert.match(md, /- .* · changed · 30s — added a thing/);
  // A durationless outcome omits the span, keeping the summary after the result.
  assert.match(md, /- .* · no_change — nothing to do/);
  assert.ok(md.indexOf("## Recent runs") < md.indexOf("## Instructions override"));
});

// The role's schedule (PLANS.md): the role view says when the role next runs and when it
// last ran, derived from the persisted nextRunAt/backoffSeconds/lastRunEndedAt and in
// the same words and wording family as the status `next run`/`last run` cells. The clock is
// injected so every line is pinned by a fixed now (the renderer stays a pure function).
test("role payload and render surface the role's schedule from persisted state", () => {
  const dir = root();
  const now = 1_700_000_000_000;
  // A scheduled role in backoff with a last run: a future nextRunAt with backoffSeconds > 0.
  const state = freshRunnerState("feature");
  state.nextRunAt = now + 300_000; // 5m away
  state.backoffSeconds = 120;
  state.lastRunEndedAt = now - 180_000; // 3m ago
  saveRunnerState(dir, state);
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(p.nextRunAt, now + 300_000);
  assert.equal(p.backoffSeconds, 120);
  assert.equal(p.lastRunEndedAt, now - 180_000);
  const md = renderRoleMarkdown(p, now);
  assert.match(md, /- Next run: sleeping in 5m/); // sleeping prefix while backing off
  // Last run: the absolute local stamp reusing formatTimestamp, plus the humanSeconds age.
  assert.match(md, /- Last run: \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \(3m ago\)/);

  // A due role (nextRunAt at/past now) reads `due now`.
  state.nextRunAt = now;
  saveRunnerState(dir, state);
  assert.match(renderRoleMarkdown(rolePayload(dir, "feature", NO_MODELS), now), /- Next run: due now/);

  // A scheduled role out of backoff reads plain `in <Ns>` with no backoff prefix.
  state.nextRunAt = now + 60_000;
  state.backoffSeconds = 0;
  saveRunnerState(dir, state);
  const plain = renderRoleMarkdown(rolePayload(dir, "feature", NO_MODELS), now);
  assert.match(plain, /- Next run: in 1m/);
  assert.doesNotMatch(plain, /backoff/);

  // A never-run, never-scheduled default reads `not scheduled yet`/`never`, and the JSON
  // payload omits lastRunEndedAt (and reads nextRunAt 0) until the role has been scheduled.
  const freshDir = root();
  const fresh = rolePayload(freshDir, "feature", NO_MODELS);
  assert.equal(fresh.nextRunAt, 0);
  assert.equal(fresh.backoffSeconds, 0);
  assert.equal(fresh.lastRunEndedAt, undefined);
  const freshMd = renderRoleMarkdown(fresh, now);
  assert.match(freshMd, /- Next run: not scheduled yet/);
  assert.match(freshMd, /- Last run: never/);

  // A corrupt stamp heals to 0, which reads as `never`, not the 1970 epoch plus a 56-year age.
  const zeroDir = root();
  saveRunnerState(zeroDir, { ...freshRunnerState("feature"), lastRunEndedAt: 0 });
  const zeroMd = renderRoleMarkdown(rolePayload(zeroDir, "feature", NO_MODELS), now);
  assert.match(zeroMd, /- Last run: never/);
});

// The role view's Schedule must not understate a quiet yield-scaled role's effective gap: a
// scalable role (bugfix here) whose recent-yield ring holds a run of empties earns a ×N
// multiplier (yieldMultiplier 2 at 10 empties) that stretches its min-run gap beyond what
// nextRunAt's countdown shows, so the `Next run` line rides the same `×N` suffix the status
// `next run` cell and the GUI twin carry (nextRunCell/fmtNextRun). Work roles (feature, plan,
// director) are not scalable and never show the suffix.
test("role schedule surfaces the yield multiplier a quiet scalable role is serving", () => {
  const dir = root();
  const now = 1_700_000_000_000;
  // A bugfix role 5m from its nextRunAt, out of backoff, with ten empties in its yield ring.
  const state = freshRunnerState("bugfix");
  state.nextRunAt = now + 300_000;
  state.backoffSeconds = 0;
  state.recentOutcomes = "n".repeat(10); // 10 empties => yieldMultiplier 2
  saveRunnerState(dir, state);
  const p = rolePayload(dir, "bugfix", NO_MODELS);
  assert.equal(p.yieldMultiplier, 2);
  const md = renderRoleMarkdown(p, now);
  assert.match(md, /- Next run: in 5m ×2/); // the stretched-gap suffix rides the line
  // A due quiet role reads `due now ×2`, matching nextRunCell's `now ×N`.
  state.nextRunAt = now;
  saveRunnerState(dir, state);
  assert.match(renderRoleMarkdown(rolePayload(dir, "bugfix", NO_MODELS), now), /- Next run: due now ×2/);
  // A merge inside the recent window resets the multiplier to 1, so no suffix rides.
  state.nextRunAt = now - 60_000;
  state.recentOutcomes = "L".repeat(2) + "n".repeat(8);
  saveRunnerState(dir, state);
  assert.equal(rolePayload(dir, "bugfix", NO_MODELS).yieldMultiplier, 1);
  const settled = renderRoleMarkdown(rolePayload(dir, "bugfix", NO_MODELS), now);
  assert.match(settled, /- Next run: due now$/m);
  assert.doesNotMatch(settled, /×/);
});

test("the role view names the quiet-hours windows governing the role and whether one holds now", () => {
  const dir = root();
  writeConfig(dir, { quietHours: "12:00-13:00", quietHoursPerRole: { qa: "23:00-07:00" } });
  const at = new Date(2026, 9, 16, 23, 30);
  const p = rolePayload(dir, "qa", NO_MODELS, at);
  assert.deepEqual(p.quietHours, [
    { scope: "role", window: "23:00-07:00", inWindow: true },
    { scope: "fleet", window: "12:00-13:00", inWindow: false },
  ]);
  const md = renderRoleMarkdown(p);
  assert.match(md, /- Last run: .*\n- Quiet hours: 23:00-07:00 \(own window; holding now — quiet until 07:00\)\n- Quiet hours: 12:00-13:00 \(team window; not holding now\)/);
  // The director is exempt from both gates.
  assert.equal("quietHours" in rolePayload(dir, "director", NO_MODELS, at), false);
});

test("a malformed per-role window yields no role entry", () => {
  const dir = root();
  writeConfig(dir, { quietHoursPerRole: { feature: "25:00-07:00" } });
  assert.equal("quietHours" in rolePayload(dir, "feature", NO_MODELS, new Date(2026, 9, 16, 12, 0)), false);
});

test("an instance id reads its base role's quiet-hours window; no window leaves no key", () => {
  const dir = root();
  writeConfig(dir, { roles: { feature: { enabled: true, instances: 2 } }, quietHoursPerRole: { feature: "23:00-07:00" } });
  const at = new Date(2026, 9, 16, 12, 0);
  const p = rolePayload(dir, "feature-2", NO_MODELS, at);
  assert.deepEqual(p.quietHours, [{ scope: "role", window: "23:00-07:00", inWindow: false }]);
  const bare = root();
  assert.equal("quietHours" in rolePayload(bare, "feature", NO_MODELS, at), false);
  assert.doesNotMatch(renderRoleMarkdown(rolePayload(bare, "feature", NO_MODELS, at)), /Quiet hours/);
});

// The per-role daily cap (PLANS.md): rolePayload reads roleCapVerdicts, the verdict the
// scheduler's gate shares, and the renderer names today's spend against the cap.
test("role payload carries the daily cap verdict and renders a Daily cap line", () => {
  const dir = root();
  const now = new Date(2026, 9, 16, 12, 0, 0);
  const today = dayKey(now.getTime());
  writeConfig(dir, { maxDailyCostUsdPerRole: { coverage: 1 } });
  saveRunnerState(dir, { ...freshRunnerState("coverage"), dayStamp: today, dayCostUsd: 1.2 });
  const p = rolePayload(dir, "coverage", NO_MODELS, now);
  assert.deepEqual(p.dailyCap, { capUsd: 1, spentUsd: 1.2, over: true, roleIds: ["coverage"] });
  assert.match(
    renderRoleMarkdown(p),
    /^- Daily cap: \$1\.20 of \$1\.00 spent today \(holding now — no new runs until local midnight\)$/m,
  );

  // A spend stamped on an earlier day counts 0.
  saveRunnerState(dir, { ...freshRunnerState("coverage"), dayStamp: "2020-01-01", dayCostUsd: 5 });
  const old = rolePayload(dir, "coverage", NO_MODELS, now);
  assert.equal(old.dailyCap?.over, false);
  assert.equal(old.dailyCap?.spentUsd, 0);
  assert.match(renderRoleMarkdown(old), /\(not holding\)$/m);
});

// The per-role cap's forecast (PLANS.md): while a role is under its cap and burning, the
// payload carries the same projectCapHit instant the team budget badge renders as ~cap at HH:MM.
test("role payload forecasts the daily cap hit while the role is under it", () => {
  const dir = root();
  const now = new Date(2026, 9, 16, 12, 0, 0);
  const today = dayKey(now.getTime());
  writeConfig(dir, { maxDailyCostUsdPerRole: { coverage: 1 } });
  saveRunnerState(dir, { ...freshRunnerState("coverage"), dayStamp: today, dayCostUsd: 0.6 });
  const p = rolePayload(dir, "coverage", NO_MODELS, now);
  assert.equal(p.dailyCapHitAt, projectCapHit({ spentUsd: 0.6, capUsd: 1 }, now.getTime()));
  assert.match(renderRoleMarkdown(p), /· ~cap at 20:00$/m);

  // Over the cap: no forecast (the hold supersedes it).
  saveRunnerState(dir, { ...freshRunnerState("coverage"), dayStamp: today, dayCostUsd: 1.2 });
  const over = rolePayload(dir, "coverage", NO_MODELS, now);
  assert.equal("dailyCapHitAt" in over, false);
  assert.doesNotMatch(renderRoleMarkdown(over), /~cap at/);

  // No burn today: no forecast.
  saveRunnerState(dir, { ...freshRunnerState("coverage"), dayStamp: today, dayCostUsd: 0 });
  const zero = rolePayload(dir, "coverage", NO_MODELS, now);
  assert.equal("dailyCapHitAt" in zero, false);
  assert.doesNotMatch(renderRoleMarkdown(zero), /~cap at/);
});

test("daily cap sums instances, and is absent for cap 0, the director, or no cap", () => {
  const dir = root();
  const now = new Date(2026, 9, 16, 12, 0, 0);
  const today = dayKey(now.getTime());
  writeConfig(dir, {
    roles: { feature: { enabled: true, instances: 2 } },
    maxDailyCostUsdPerRole: { feature: 1, coverage: 0 },
  });
  for (const id of ["feature", "feature-2"]) {
    saveRunnerState(dir, { ...freshRunnerState(id), dayStamp: today, dayCostUsd: 0.6 });
  }
  const p = rolePayload(dir, "feature-2", NO_MODELS, now);
  assert.equal(p.dailyCap?.over, true);
  assert.equal(p.dailyCap?.spentUsd, 1.2);
  assert.deepEqual(p.dailyCap?.roleIds, ["feature", "feature-2", "feature-3", "feature-4"]);
  assert.match(renderRoleMarkdown(p), /· shared by feature, feature-2, feature-3, feature-4$/m);
  assert.equal("dailyCap" in rolePayload(dir, "coverage", NO_MODELS, now), false);
  assert.equal("dailyCap" in rolePayload(dir, "director", NO_MODELS, now), false);
  // The forecast cannot outlive the dailyCap gate.
  assert.equal("dailyCapHitAt" in rolePayload(dir, "coverage", NO_MODELS, now), false);
  assert.equal("dailyCapHitAt" in rolePayload(dir, "director", NO_MODELS, now), false);

  const bare = root();
  const np = rolePayload(bare, "feature", NO_MODELS, now);
  assert.equal("dailyCap" in np, false);
  assert.equal("dailyCapHitAt" in np, false);
  assert.doesNotMatch(renderRoleMarkdown(np), /Daily cap/);
});

test("feature reads as paused when the marker holds its instance-1 key", () => {
  const dir = root();
  writeConfig(dir, { roles: { feature: { enabled: true, instances: 2 } } });
  pauseRoles(dir, ["feature-1"]);
  assert.equal(rolePayload(dir, "feature", NO_MODELS).paused, true);
});

test("a deferred prompt is named in the payload and renders as a countdown, not as the next run", () => {
  const dir = root();
  const now = Date.now();
  enqueueRolePrompt(dir, "feature", "deferred-only-request", now + 3600_000);
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(p.inboxCount, 0, "the deferred prompt is not deliverable");
  // The role still runs on its own clock and picks work, so its next run is the charter; the
  // deferred request is merely not yet part of it.
  assert.match(p.nextPrompt ?? "", /Implement the SINGLE most valuable planned feature in PLANS\.md/);
  assert.doesNotMatch(p.nextPrompt ?? "", /deferred-only-request/);
  assert.deepEqual(p.deferredInbox, { count: 1, nextAt: now + 3600_000 });
  const md = renderRoleMarkdown(p);
  assert.match(md, /- Inbox: 0 \(1 deferred\)/);
  assert.match(md, /_\(1 deferred — the next one delivers in 1h\)_/);
  assert.doesNotMatch(md, /## Next run's prompt\n\n_\(nothing to do this run\)_/);
});

test("an empty inbox carries no deferredInbox key", () => {
  const dir = root();
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.equal("deferredInbox" in p, false);
});

test("rolePayload carries ci's parity ledger and no other role's", () => {
  const dir = makeRepo();
  const tip = mainSha(dir);
  recordParity(dir, tip, "passed", NOW);
  const ci = rolePayload(dir, "ci", NO_MODELS);
  assert.deepEqual(ci.ciParity, { state: "current", covered: tip, lastRunAt: NOW });
  const md = renderRoleMarkdown(ci, NOW);
  assert.match(md, /## CI parity/);
  assert.match(md, /current/);
  assert.match(md, new RegExp(tip.slice(0, 7)));

  // A new commit moves main: the same record reads stale and still names the covered tip.
  commitIn(dir, "move main");
  const stale = rolePayload(dir, "ci", NO_MODELS);
  assert.equal(stale.ciParity?.state, "stale");
  assert.equal(stale.ciParity?.covered, tip);

  // A failed last run reads failed regardless of the tip.
  recordParity(dir, mainSha(dir), "failed", NOW);
  assert.equal(rolePayload(dir, "ci", NO_MODELS).ciParity?.state, "failed");

  // A ci with no ledger carries no field and no section.
  const bare = makeRepo();
  assert.equal(rolePayload(bare, "ci", NO_MODELS).ciParity, undefined);
  assert.doesNotMatch(renderRoleMarkdown(rolePayload(bare, "ci", NO_MODELS)), /## CI parity/);

  // Every other role carries no ciParity field even with a ledger present.
  assert.equal(rolePayload(dir, "clean", NO_MODELS).ciParity, undefined);
  assert.equal(rolePayload(dir, "qa", NO_MODELS).ciParity, undefined);
});

test("role payload and render name the claim the role holds, with its age", () => {
  const dir = root();
  const state = freshRunnerState("feature");
  state.claim = { file: "PLANS.md", key: "plan-a", title: "Plan A", at: NOW - 2 * 60 * 60_000, source: "assigned" };
  saveRunnerState(dir, state);
  const p = rolePayload(dir, "feature", NO_MODELS, new Date(NOW));
  assert.deepEqual(p.claim, { title: "Plan A", file: "PLANS.md", at: NOW - 2 * 60 * 60_000 });
  const md = renderRoleMarkdown(p, NOW);
  assert.match(md, /- Claim: "Plan A" \(PLANS\.md, held 2h ago\)/);

  // A healed foreign-stamp value (at 0) drops the held clause.
  state.claim = { file: "PLANS.md", key: "plan-a", title: "Plan A", at: 0, source: "assigned" };
  saveRunnerState(dir, state);
  const md0 = renderRoleMarkdown(rolePayload(dir, "feature", NO_MODELS, new Date(NOW)), NOW);
  assert.match(md0, /- Claim: "Plan A" \(PLANS\.md\)/);
  assert.doesNotMatch(md0, /held/);

  // A claim-less role carries no claim key and no Claim line.
  const freshDir = root();
  const fresh = rolePayload(freshDir, "feature", NO_MODELS, new Date(NOW));
  assert.equal(fresh.claim, undefined);
  assert.doesNotMatch(renderRoleMarkdown(fresh, NOW), /- Claim:/);
});

test("recentOutcomes carry the usage segment", () => {
  const dir = root();
  const now = Date.now();
  writeEvents(dir, [
    { ts: now - 60_000, loop: "feature", type: "run_end", run: 1, result: "changed", durationMs: 30_000, summary: "added a thing", tokens: 3000, promptTokens: 12000, cacheReadTokens: 9000, preEditPromptTokens: 3000, costUsd: 0.5 }, // retired-name-ok: legacy event field in a fixture
  ]);
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(p.recentOutcomes![0]!.usage, "3000 tok · 12.0k prompt tok (75% cached · 25% pre-edit) · $0.50");
  const md = renderRoleMarkdown(p);
  assert.match(md, /- .* · changed · 30s · 3000 tok · 12\.0k prompt tok \(75% cached · 25% pre-edit\) · \$0\.50 — added a thing/);

  // No usage (prompt-free): the entry carries no usage key and the bullet omits the segment.
  const dir2 = root();
  writeEvents(dir2, [
    { ts: now - 60_000, loop: "feature", type: "run_end", run: 1, result: "no_change", summary: "nothing", tokens: 3000, costUsd: 0.5 }, // retired-name-ok: legacy event field in a fixture
  ]);
  const p2 = rolePayload(dir2, "feature", NO_MODELS);
  assert.equal(p2.recentOutcomes![0]!.usage, "3000 tok · $0.50");
  // A zero-usage run carries no usage key.
  const dir3 = root();
  writeEvents(dir3, [
    { ts: now - 60_000, loop: "feature", type: "run_end", run: 1, result: "no_change", summary: "nothing" }, // retired-name-ok: legacy event field in a fixture
  ]);
  const p3 = rolePayload(dir3, "feature", NO_MODELS);
  assert.equal("usage" in p3.recentOutcomes![0]!, false);
});

test("recentOutcomes render a pre-edit share beside the cache share", () => {
  const dir = root();
  const now = Date.now();
  writeEvents(dir, [
    { ts: now - 60_000, loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 100, promptTokens: 12000, preEditPromptTokens: 3000, costUsd: 0.01 }, // retired-name-ok: legacy event field in a fixture
  ]);
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(p.recentOutcomes![0]!.usage, "100 tok · 12.0k prompt tok (25% pre-edit) · $0.01");
});

test("recentOutcomes clamp a cache share above 100% to 100%", () => {
  const dir = root();
  const now = Date.now();
  writeEvents(dir, [
    { ts: now - 60_000, loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 100, promptTokens: 1000, cacheReadTokens: 2000, costUsd: 0.01 }, // retired-name-ok: legacy event field in a fixture
  ]);
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.match(p.recentOutcomes![0]!.usage!, /\(100% cached\)/);
});

test("recentOutcomes carry the notional estimated spend", () => {
  const dir = root();
  const now = Date.now();
  writeEvents(dir, [
    { ts: now - 60_000, loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 1000, promptTokens: 12000, notionalCostUsd: 0.42 }, // retired-name-ok: legacy event field in a fixture
  ]);
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(p.recentOutcomes![0]!.usage, "1000 tok · 12.0k prompt tok · $0.42 est.");
});

test("recentOutcomes carry the run_start model and render it between result and duration", () => {
  const dir = root();
  const now = Date.now();
  writeEvents(dir, [
    { ts: now - 90_000, loop: "feature", type: "run_start", run: 1, model: "acme/m1" }, // retired-name-ok: legacy event field in a fixture
    { ts: now - 60_000, loop: "feature", type: "run_end", run: 1, result: "changed", durationMs: 30_000, summary: "added a thing" }, // retired-name-ok: legacy event field in a fixture
  ]);
  const p = rolePayload(dir, "feature", NO_MODELS);
  assert.equal(p.recentOutcomes![0]!.model, "acme/m1");
  const md = renderRoleMarkdown(p);
  assert.match(md, /- .* · changed · acme\/m1 · 30s — added a thing/);

  // A start outside the window, or one carrying no model, omits the segment.
  const dir2 = root();
  writeEvents(dir2, [
    { ts: now - 60_000, loop: "feature", type: "run_end", run: 1, result: "no_change", summary: "nothing" }, // retired-name-ok: legacy event field in a fixture
  ]);
  const p2 = rolePayload(dir2, "feature", NO_MODELS);
  assert.equal("model" in p2.recentOutcomes![0]!, false);
  assert.doesNotMatch(renderRoleMarkdown(p2), / · acme/);

  // A start carrying an empty model also omits the segment.
  const dir3 = root();
  writeEvents(dir3, [
    { ts: now - 90_000, loop: "feature", type: "run_start", run: 1, model: "" }, // retired-name-ok: legacy event field in a fixture
    { ts: now - 60_000, loop: "feature", type: "run_end", run: 1, result: "changed", durationMs: 30_000 }, // retired-name-ok: legacy event field in a fixture
  ]);
  const p3 = rolePayload(dir3, "feature", NO_MODELS);
  assert.equal("model" in p3.recentOutcomes![0]!, false);
  assert.match(renderRoleMarkdown(p3), /- .* · changed · 30s$/m);
});
