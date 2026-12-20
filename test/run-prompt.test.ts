import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { logEvent } from "../src/events/events.js";
import { FLAKY_WARNING_PREFIX } from "../src/review/known-flakes.js";
import { assembleRunPrompt } from "../src/run/run-prompt.js";
import { entryKey } from "../src/backlog/backlog-parts.js";
import { defaultConfig } from "../src/config/config.js";
import { DEFAULT_INSTANCES } from "../src/roles/runner-ids.js";
import { DIRECTOR_ROLE, roleById, allRoleIds } from "../src/roles/roles.js";
import { briefTemplate, readmeTemplate } from "../src/brief/brief.js";
import { enqueueRolePrompt, inboxSize } from "../src/inbox/inbox.js";
import { writeEvents } from "./fixtures/log-fixtures.js";
import { readEventsSince } from "../src/events/event-window.js";
import { qaCoveragePath, roleNotesPath, roleLessonsPath, feedbackFilingsPath, teamLessonsPath } from "../src/paths.js";
import { ROLE_LESSONS_MAX_BYTES, ROLE_LESSONS_MAX_COUNT, ROLE_NOTES_MAX_BYTES, renderRoleLessons, type RoleLesson } from "../src/roles/role-notes-write.js";
import { freshRunnerState, saveRunnerState } from "../src/runner/runner-state.js";
import type { RunnerState } from "../src/runner/runner-state-types.js";
import { loadRunnerState } from "../src/runner/runner-state-load.js";
import { applyMergeOutcome } from "../src/run/run-apply.js";
import { tmpdir, makeRepo, commitIn, headSha, sh } from "./fixtures/repo-fixtures.js";
import { dayKey } from "../src/text/datetime.js";
import { NOW } from "./fixtures/time-fixtures.js";
import { refreshPendingPlans } from "../src/backlog/backlog-pending.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";

/** Unit coverage for src/run/run-prompt.ts — the assembly of what one role's run actually runs
 * on. The builders themselves (prompt.ts, gate-prompts.ts, gate-notes.ts) are covered elsewhere;
 * this is the composition: brief resolution (TUMWATER.md before README.md), the director's inbox
 * dequeue (empty inbox = nothing to run), the qa/selfcheck evidence blocks, custom roles, and the
 * cross-run memory notes (rejected review, conflict discard, cut-off streak) appended in
 * order — the only memory a fresh session has of why the last attempt failed. */
const BRIEF = readmeTemplate("proj", "Build a tiny thing.\nWith care.");

function root(): string {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, "README.md"), BRIEF);
  return dir;
}

function state(overrides: Partial<RunnerState> = {}): RunnerState {
  // The production constructor, not a hand-rolled literal: a copied field list drifts
  // silently when the shape (runner-state-types.ts) grows a field (this one had already
  // dropped dayStamp and dayCostUsd), while a spread over freshRunnerState picks the shape up
  // automatically.
  return { ...freshRunnerState("coverage"), ...overrides };
}

/** assembleRunPrompt with the suite's standing inputs — defaultConfig() and a fresh role
 * state carrying the same role — so a call site cannot pass a role that disagrees with its
 * state's. `overrides` carries the few custom configs and pinned state fields; the
 * preview-seam tests below keep calling assembleRunPrompt directly, since they share one
 * input object between peek and dequeue. */
function promptFor(
  root: string,
  role: string,
  overrides: { config?: ReturnType<typeof defaultConfig>; state?: Partial<RunnerState> } = {},
): ReturnType<typeof assembleRunPrompt> {
  return assembleRunPrompt({
    root,
    config: overrides.config ?? defaultConfig(),
    role,
    state: state({ role, ...overrides.state }),
  });
}

test("a role run prompt names the brief file and embeds the principles and the role's task — with no user prompt", () => {
  const dir = root();
  fs.writeFileSync(path.join(dir, "PRINCIPLES.md"), "Small beats big.\n");
  const result = promptFor(dir, "coverage");
  assert.ok(result);
  assert.equal(result.userPrompt, null);
  assert.match(result.prompt, /You are the "coverage" role/);
  assert.match(result.prompt, /<principles>\nSmall beats big\.\n<\/principles>/);
  // The brief is not inlined: the rule names the resolved file, the README compatibility
  // default here, and the run reads it.
  assert.doesNotMatch(result.prompt, /<project-prompt>|Build a tiny thing/);
  assert.match(result.prompt, /read the project brief \(README\.md\) in full/);
});

test("an explicit agent override selects the dialect over the config's primary", () => {
  // The effective-agent seam planRunStart drives: a role whose config resolves to pi but
  // whose active fallback is claude must get claude's prompt dialect. `agent` overrides the
  // role's primary `configForRole(...).agent`; omitted, the primary still wins (pinned by the
  // tests above, whose prompts carry pi's wording).
  const dir = root();
  const result = assembleRunPrompt({
    root: dir,
    config: defaultConfig(),
    role: "coverage",
    state: state({ role: "coverage" }),
    backend: "claude",
  });
  assert.ok(result);
  assert.match(result.prompt, /tumwater-notes write <<'TUMWATER_NOTES'/, "the override's run names the notes command");
  assert.ok(!result.prompt.includes("mcp__tumwater__role_notes"), "no MCP notes tool name on claude");
  assert.ok(!result.prompt.includes("call role_notes with"), "never the pi tool name");
});

test("a repo whose brief markers are gone still assembles a prompt naming README.md", () => {
  // The degraded-but-running state: an operator edit (or a docs role rewrite) can strip the
  // markers, leaving no file that owns the brief. The team must keep running — readBriefText
  // degrades to an empty brief and the fallback names the compatibility path, not a dead end.
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, "README.md"), "# My project\n\nNo markers here.\n");
  const result = promptFor(dir, "coverage");
  assert.ok(result);
  assert.match(result.prompt, /read the project brief \(README\.md\) in full/);
});

test("the brief resolves to TUMWATER.md when it owns the sections, and the prompt says so", () => {
  const dir = root();
  fs.writeFileSync(path.join(dir, "TUMWATER.md"), briefTemplate("proj", "Build a tiny thing.\n"));
  const result = promptFor(dir, "coverage");
  assert.ok(result);
  assert.match(result.prompt, /read the project brief \(TUMWATER\.md\) in full/);
});

test("the configured check's command is named as the verify step", () => {
  const config = defaultConfig();
  config.check = { command: "make check" };
  const result = promptFor(root(), "coverage", { config });
  assert.ok(result);
  assert.match(result.prompt, /verify with `make check` \(the project's declared check\)/);
});

test("a director with an empty inbox has nothing to run", () => {
  const dir = root();
  assert.equal(
    promptFor(dir, DIRECTOR_ROLE),
    null,
  );
});

test("a director's prompt is built from the dequeued request, returned as userPrompt", () => {
  const dir = root();
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "prefer no third-party deps");
  const result = promptFor(dir, DIRECTOR_ROLE);
  assert.ok(result);
  assert.equal(result.userPrompt, "prefer no third-party deps");
  assert.match(result.prompt, /You are the "director" role/);
  assert.match(result.prompt, /prefer no third-party deps/);
});

test("a director's standing rejection leads its prompt before the request and the charter", () => {
  const dir = root();
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "prefer no third-party deps");
  const result = promptFor(dir, DIRECTOR_ROLE, {
    state: { lastReview: { verdict: "reject", reasons: ["violates zero-deps"], at: 1 } },
  });
  assert.ok(result);
  const prompt = result.prompt ?? "";
  const reject = prompt.indexOf("it is this run's primary task");
  const charter = prompt.indexOf('You are the "director" role');
  const request = prompt.indexOf("prefer no third-party deps");
  assert.ok(
    reject >= 0 && reject < charter && reject < request,
    "the rejection leads the director's charter and queued request",
  );
});

test("a director run receives its roles.director.instructions override", () => {
  const dir = root();
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "add dark mode");
  const config = defaultConfig();
  config.roles[DIRECTOR_ROLE] = { ...config.roles[DIRECTOR_ROLE], enabled: true, instructions: "Prefer vitest." };
  const result = promptFor(dir, DIRECTOR_ROLE, { config });
  assert.ok(result);
  assert.match(result.prompt, /Additional standing instructions from the user:\nPrefer vitest\./);
});

// No-decision mode rides the live config (plans issue #10 part 2/3): the director run built
// through assembleRunPrompt carries the mode's block exactly when the config's autoDecide is true.
test("a director run built with autoDecide carries the no-decision-mode block; unset or false does not", () => {
  const onDir = root();
  enqueueRolePrompt(onDir, DIRECTOR_ROLE, "prefer no third-party deps");
  const onConfig = defaultConfig();
  onConfig.autoDecide = true;
  const on = promptFor(onDir, DIRECTOR_ROLE, { config: onConfig });
  assert.ok(on);
  assert.match(on.prompt, /No-decision mode is on/);

  const offDir = root();
  enqueueRolePrompt(offDir, DIRECTOR_ROLE, "prefer no third-party deps");
  const off = promptFor(offDir, DIRECTOR_ROLE);
  assert.ok(off);
  assert.ok(!off.prompt.includes("No-decision mode"), "the default config (autoDecide false) carries no block");

  const explicitDir = root();
  enqueueRolePrompt(explicitDir, DIRECTOR_ROLE, "prefer no third-party deps");
  const explicitConfig = defaultConfig();
  explicitConfig.autoDecide = false;
  const explicit = promptFor(explicitDir, DIRECTOR_ROLE, { config: explicitConfig });
  assert.ok(explicit);
  assert.ok(!explicit.prompt.includes("No-decision mode"), "an explicit false carries no block");
});

// Maintenance mode rides the live config (plans issue #11 part 3/3): the plan run built through
// assembleRunPrompt carries the mode's block exactly when the config's maintenanceMode is true,
// and the gate is plan-only — a feature run's prompt carries no block with the key on.
test("a plan run built with maintenanceMode carries the block; the default config and other roles do not", () => {
  const onConfig = defaultConfig();
  onConfig.maintenanceMode = true;
  const on = promptFor(root(), "plan", { config: onConfig });
  assert.ok(on);
  assert.match(on.prompt, /Maintenance mode is on/);
  const off = promptFor(root(), "plan");
  assert.ok(off);
  assert.ok(!off.prompt.includes("Maintenance mode"), "the default config (maintenanceMode false) carries no block");
  const featureOn = promptFor(root(), "feature", { config: onConfig });
  assert.ok(featureOn);
  assert.ok(!featureOn.prompt.includes("Maintenance mode"), "the gate is plan-only: a feature run carries no block");
});

test("a director's instructions override rides the preview peek without consuming the inbox", () => {
  const dir = root();
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "add dark mode");
  const config = defaultConfig();
  config.roles[DIRECTOR_ROLE] = { ...config.roles[DIRECTOR_ROLE], enabled: true, instructions: "Prefer vitest." };
  const input = { root: dir, config, role: DIRECTOR_ROLE, state: state({ role: DIRECTOR_ROLE }) };
  const preview = assembleRunPrompt({ ...input, preview: true });
  assert.ok(preview);
  assert.match(preview.prompt, /Additional standing instructions from the user:\nPrefer vitest\./);
  assert.equal(inboxSize(dir, DIRECTOR_ROLE), 1); // peeked, not dequeued
});

test("a role run prompt injects the rendered <backlog-index> block from the primary checkout", () => {
  const dir = root();
  fs.writeFileSync(
    path.join(dir, "BUGS.md"),
    "# Bugs\n## Open\n### Real bug (reported 2026-10-06)\nRepro.\n## Fixed\n_None._\n",
  );
  const result = promptFor(dir, "bugfix");
  assert.ok(result);
  assert.match(result.prompt, /<backlog-index>/);
  assert.match(result.prompt, /BUGS\.md ## Open\n- 3-4: Real bug/);
});

// Work ratio 3/4: the plan role counts only entries feature could take now, and the index
// marks the held ones. One takeable entry beside four blocked ones leaves the plan role below
// its target, so the new independence rule tells it what to write instead.
test("the plan prompt counts only takeable entries and marks the blocked ones in the index", () => {
  const dir = root();
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    [
      "# Plans",
      "## Planned",
      "### Base, part 1/2: a (planned 2026-10-01)",
      "body",
      "### Later, part 2/2: b (planned 2026-10-02; requires Base 1/2 landed)",
      "body",
      "### Later two, part 3/2: c (planned 2026-10-03; requires Base 1/2 landed)",
      "body",
      "### Later three, part 4/2: d (planned 2026-10-04; requires Base 1/2 landed)",
      "body",
      "### Later four, part 5/2: e (planned 2026-10-05; requires Base 1/2 landed)",
      "body",
      "## Done",
      "_None._",
    ].join("\n"),
  );
  const result = promptFor(dir, "plan");
  assert.ok(result);
  assert.match(result.prompt, /prefer a plan independent of the waiting series, so feature can run it alongside/);
  const blocked = result.prompt.match(/\[blocked: requires Base 1\/2\]/g) ?? [];
  assert.equal(blocked.length, 4, "all four dependents are marked blocked");
  assert.match(result.prompt, /It holds 1 now/);
});

test("the plan prompt reports zero eligible plans and other roles omit the count", () => {
  const dir = root();
  fs.writeFileSync(path.join(dir, "PLANS.md"), "# Plans\n## Planned\n_None yet._\n## Done\n_None._\n");
  const plan = promptFor(dir, "plan");
  assert.ok(plan);
  assert.match(plan.prompt, /It holds 0 now/);
  const feature = promptFor(dir, "feature");
  assert.ok(feature);
  assert.doesNotMatch(feature.prompt, /It holds/);
});

// The role notes: the run reads the role's note file from disk.
// A missing file omits the block; the standing write instruction rides either way. The
// director's branch never reads the path, so its prompt carries neither.
test("a role run prompt reads the note from roleNotesPath, and omits the block when there is none", () => {
  const dir = root();
  const notes = roleNotesPath(dir, "coverage");
  writeFileDeep(notes, "coverage runs through the oracle helpers\n");
  const withNote = promptFor(dir, "coverage");
  assert.ok(withNote);
  assert.match(withNote.prompt, /<role-notes>\ncoverage runs through the oracle helpers\n<\/role-notes>/);
  assert.match(withNote.prompt, /tumwater-notes write <<'TUMWATER_NOTES'/);

  const past = new Date(2026, 8, 30, 12);
  fs.utimesSync(notes, past, past);
  assert.match(promptFor(dir, "coverage")!.prompt, /last saved 2026-09-30, /);

  fs.rmSync(notes);
  const without = promptFor(dir, "coverage");
  assert.ok(without);
  assert.ok(!without.prompt.includes("<role-notes>"), "a missing note file means no block");
  assert.match(without.prompt, /tumwater-notes write <<'TUMWATER_NOTES'/, "the write instruction is still present");
});

// The lessons: the run reads the role's lessons file from disk and renders it verbatim in a
// <role-lessons> block before <role-notes>; a missing or empty file yields no block, and a
// non-empty note with no lessons file yet gets the one-time seeding sentence.
test("a role run prompt reads the lessons from roleLessonsPath, and omits the block when there are none", () => {
  const dir = root();
  const lessonsPath = roleLessonsPath(dir, "coverage");
  writeFileDeep(lessonsPath, "<!-- next: L2 -->\n- L1 (2026-11-13): the oracle helpers drive coverage\n");
  const withLessons = promptFor(dir, "coverage");
  assert.ok(withLessons);
  assert.match(withLessons.prompt, /<role-lessons>\n- L1 \(2026-11-13\): the oracle helpers drive coverage\n<\/role-lessons>/);
  assert.match(withLessons.prompt, /check one before acting on it/);
  assert.ok(!withLessons.prompt.includes("Your role has no lessons yet"), "a role with lessons is not seeding");

  fs.rmSync(lessonsPath);
  const withoutLessons = promptFor(dir, "coverage");
  assert.ok(withoutLessons);
  assert.ok(!withoutLessons.prompt.includes("<role-lessons>"), "a missing lessons file means no block");
  assert.match(withoutLessons.prompt, /tumwater-notes lesson add/, "the lesson commands are still taught");
});

// The shared lessons: the tracked LESSONS.md at the repo root rides into every run and the
// director prompt as a <team-lessons> block just before the role's <role-lessons> block; a
// missing, empty, or unparseable file renders no block, and an unparseable file warns once
// per process (plans/shared-lessons.md "Shared design", part 2/4).
const TEAM_LESSONS = "<!-- next: L3 -->\n- L1 (2026-12-14): comment lines cap at 100 code points\n- L2 (2026-12-15): run tsc unpiped\n";

test("a LESSONS.md at the repo root rides into the run prompt as a team-lessons block before the role-lessons block", () => {
  const dir = root();
  fs.writeFileSync(path.join(dir, "LESSONS.md"), TEAM_LESSONS);
  writeFileDeep(
    roleLessonsPath(dir, "coverage"),
    "<!-- next: L2 -->\n- L1 (2026-12-13): the fixture needs makeRepo and writeConfig\n",
  );
  const result = promptFor(dir, "coverage");
  assert.ok(result);
  assert.match(
    result.prompt,
    /<team-lessons>\n- L1 \(2026-12-14\): comment lines cap at 100 code points\n- L2 \(2026-12-15\): run tsc unpiped\n<\/team-lessons>/,
  );
  assert.ok(
    result.prompt.indexOf("<team-lessons>") < result.prompt.indexOf("<role-lessons>"),
    "the team block precedes the role block",
  );
});

test("the director prompt carries the team-lessons block too", () => {
  const dir = root();
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "prefer no third-party deps");
  fs.writeFileSync(path.join(dir, "LESSONS.md"), TEAM_LESSONS);
  const result = promptFor(dir, DIRECTOR_ROLE);
  assert.ok(result);
  assert.match(result.prompt, /<team-lessons>\n[\s\S]*<\/team-lessons>/);
  assert.match(result.prompt, /- L2 \(2026-12-15\): run tsc unpiped/);
});

test("a missing or empty LESSONS.md renders no team-lessons block", () => {
  const dir = root();
  const without = promptFor(dir, "coverage");
  assert.ok(without);
  assert.ok(!without.prompt.includes("<team-lessons>"), "a missing file means no block");
  fs.writeFileSync(path.join(dir, "LESSONS.md"), "<!-- next: L1 -->\n");
  const empty = promptFor(dir, "coverage");
  assert.ok(empty);
  assert.ok(!empty.prompt.includes("<team-lessons>"), "a store holding no lesson means no block");
});

test("a LESSONS.md that does not parse renders no block and warns once per process", () => {
  const dir = root();
  fs.writeFileSync(path.join(dir, "LESSONS.md"), "not a lessons store\n");
  const result = promptFor(dir, "coverage");
  assert.ok(result);
  assert.ok(!result.prompt.includes("<team-lessons>"), "a malformed file means no block");
  const warnings = (): number =>
    readEventsSince(dir, 60_000).events.filter((e) => e.type === "warning" && e.source === "coverage").length;
  assert.equal(warnings(), 1, "the malformed file warns once");
  promptFor(dir, "coverage");
  assert.equal(warnings(), 1, "and only once per process for the same file");
});

// The sectioned LESSONS.md (plans/tracked-lessons.md "Shared design", part 1/2): a run's block
// carries the all-roles lessons plus its own base role's section under a `For the <base> role:`
// line, provenance tags removed; a section for another base role never rides in.
const SECTIONED_TEAM_LESSONS = [
  "<!-- next: L9 -->",
  "- L1 (2026-12-16): a lesson every role needs [from bugfix L12]",
  "",
  "## feature",
  "- L4 (2026-12-17): a lesson only feature runs need [from feature-3 L18]",
  "",
  "## plan",
  "- L8 (2026-12-18): a lesson only plan runs need [from plan L40]",
  "",
].join("\n");

test("a feature-2 run's team-lessons block carries the all-roles lessons and the feature section, never plan's, and no provenance tags", () => {
  const dir = root();
  fs.writeFileSync(path.join(dir, "LESSONS.md"), SECTIONED_TEAM_LESSONS);
  const result = promptFor(dir, "feature-2");
  assert.ok(result);
  assert.match(
    result.prompt,
    /<team-lessons>\n- L1 \(2026-12-16\): a lesson every role needs\n\nFor the feature role:\n- L4 \(2026-12-17\): a lesson only feature runs need\n<\/team-lessons>/,
  );
  const block = /<team-lessons>[\s\S]*?<\/team-lessons>/.exec(result.prompt)![0];
  assert.ok(!block.includes("a lesson only plan runs need"), "another base role's section never rides in");
  assert.ok(!block.includes("[from"), "provenance tags are removed from the block");
});

test("the director prompt carries the director section under its For-the-director line", () => {
  const dir = root();
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "prefer no third-party deps");
  fs.writeFileSync(
    path.join(dir, "LESSONS.md"),
    [
      "<!-- next: L9 -->",
      "- L1 (2026-12-16): a lesson every role needs",
      "",
      "## director",
      "- L2 (2026-12-17): a lesson only director runs need",
      "",
      "## feature",
      "- L4 (2026-12-17): a lesson only feature runs need",
      "",
    ].join("\n"),
  );
  const result = promptFor(dir, DIRECTOR_ROLE);
  assert.ok(result);
  assert.match(
    result.prompt,
    /<team-lessons>\n- L1 \(2026-12-16\): a lesson every role needs\n\nFor the director role:\n- L2 \(2026-12-17\): a lesson only director runs need\n<\/team-lessons>/,
  );
  const block = /<team-lessons>[\s\S]*?<\/team-lessons>/.exec(result.prompt)![0];
  assert.ok(!block.includes("a lesson only feature runs need"), "another base role's section never rides in");
});

test("a LESSONS.md whose only section is another role's gives a feature run no team-lessons block", () => {
  const dir = root();
  fs.writeFileSync(path.join(dir, "LESSONS.md"), "<!-- next: L2 -->\n\n## plan\n- L1 (2026-12-16): a lesson only plan runs need\n");
  const result = promptFor(dir, "feature");
  assert.ok(result);
  assert.ok(!result.prompt.includes("<team-lessons>"), "no readable half means no block");
});

test("an over-cap LESSONS.md is cut per half, so the run's own section survives the all-roles cut", () => {
  const dir = root();
  const many = Array.from({ length: 12 }, (_, i) => `- L${i + 1} (2026-12-16): ${"y".repeat(200)}${i}`).join("\n");
  fs.writeFileSync(
    path.join(dir, "LESSONS.md"),
    `<!-- next: L14 -->\n${many}\n\n## feature\n- L13 (2026-12-16): the feature section survives\n`,
  );
  const result = promptFor(dir, "feature");
  assert.ok(result);
  // The all-roles half past 2 KB is cut with the visible marker — and the cut lands in that
  // half alone: the run's own short section rides after it, a whole-text cut would have lost it.
  assert.match(result.prompt, /<team-lessons>[\s\S]*truncated at 2048 chars[\s\S]*<\/team-lessons>/);
  assert.ok(result.prompt.includes("the feature section survives"), "the run's own section rides after the cut half");
});

// The steward's lessons digest (plans/shared-lessons.md "Shared design", part 4/4): one line —
// stores at their cap out of all stores, lessons held, the last lesson_groomed date — and never
// the stores themselves, which the steward reads with `tumwater-notes lessons --all`.
test("the steward prompt carries the lessons digest, counts, and last-groomed date, and never a store's lesson text", () => {
  const dir = root();
  const full = (n: number): string =>
    renderRoleLessons(
      ROLE_LESSONS_MAX_COUNT + 1,
      Array.from({ length: ROLE_LESSONS_MAX_COUNT }, (_, i): RoleLesson => ({
        id: `L${i + 1}`,
        date: "2026-12-01",
        text: `planted lesson ${n} number ${i + 1}`,
      })),
    );
  writeFileDeep(roleLessonsPath(dir, "feature"), full(1));
  writeFileDeep(roleLessonsPath(dir, "bugfix"), full(2));
  writeFileDeep(roleLessonsPath(dir, "improve"), "<!-- next: L2 -->\n- L1 (2026-12-02): one lesson only\n");
  logEvent(dir, {
    source: "tumwater",
    type: "lesson_groomed",
    ts: new Date(2026, 11, 10, 12).getTime(),
    store: "feature",
    id: "L3",
    action: "retired",
    by: "steward",
  });
  const steward = promptFor(dir, "steward");
  assert.ok(steward);
  // Two of the three stores hold the 12-lesson cap; the third does not. Every planted lesson is
  // dated past the 3-day guard, and no LESSONS.md tag names one, so all 25 wait.
  assert.match(steward.prompt, /Lessons digest: 2 of 3 stores at cap, 25 lessons held, 25 waiting, 0 promoted, last groomed 2026-12-10\./);
  assert.match(steward.prompt, /tumwater-notes lessons --all/);
  // The stores never ride: no planted lesson text reaches the prompt.
  assert.doesNotMatch(steward.prompt, /planted lesson 1 number 1/);
  assert.doesNotMatch(steward.prompt, /one lesson only/);
  // No other role carries the digest.
  const feature = promptFor(dir, "feature");
  assert.ok(feature);
  assert.doesNotMatch(feature.prompt, /Lessons digest/);
});

test("the steward lessons digest reads never and zero stores when nothing is recorded", () => {
  const dir = root();
  const result = promptFor(dir, "steward");
  assert.ok(result);
  assert.match(result.prompt, /Lessons digest: 0 of 0 stores at cap, 0 lessons held, 0 waiting, 0 promoted, last groomed never\./);
});

// Part 2 of plans/tracked-lessons.md "Steward digest": the waiting and promoted counts. A store
// lesson a LESSONS.md provenance tag names is promoted — its copy is retirable now; one past the
// 3-day guard that no tag names is waiting; one inside the guard counts as neither.
test("the steward lessons digest counts waiting and promoted lessons against LESSONS.md's tags", () => {
  const dir = root();
  const daysAgo = (n: number): string => dayKey(Date.now() - n * 24 * 60 * 60 * 1000);
  writeFileDeep(
    roleLessonsPath(dir, "feature"),
    `<!-- next: L2 -->\n- L1 (${daysAgo(5)}): a lesson already promoted to LESSONS.md\n`,
  );
  writeFileDeep(
    roleLessonsPath(dir, "bugfix"),
    `<!-- next: L3 -->\n- L1 (${daysAgo(5)}): an untagged lesson past the guard\n- L2 (${daysAgo(1)}): a lesson inside the guard\n`,
  );
  fs.writeFileSync(
    path.join(dir, "LESSONS.md"),
    `<!-- next: L2 -->\n- L1 (${daysAgo(1)}): the shared lesson [from feature L1]\n`,
  );
  const steward = promptFor(dir, "steward");
  assert.ok(steward);
  // feature L1 is tagged → promoted; bugfix L1 is past the guard and untagged → waiting;
  // bugfix L2 is inside the 3-day guard → neither.
  assert.match(steward.prompt, /1 waiting, 1 promoted/);
});

test("the steward lessons digest reads zero tags from a malformed LESSONS.md and never fails", () => {
  const dir = root();
  const daysAgo = (n: number): string => dayKey(Date.now() - n * 24 * 60 * 60 * 1000);
  writeFileDeep(roleLessonsPath(dir, "feature"), `<!-- next: L2 -->\n- L1 (${daysAgo(5)}): an old lesson\n`);
  fs.writeFileSync(path.join(dir, "LESSONS.md"), "not a lessons file\n");
  const steward = promptFor(dir, "steward");
  assert.ok(steward);
  // Zero tags read: the past-guard lesson is waiting, nothing promoted, and the run stands.
  assert.match(steward.prompt, /1 waiting, 0 promoted/);
});

test("the steward lessons digest's last-groomed scan reaches past the event tail", () => {
  // The digest claims the LAST lesson_groomed event's date, but readEvents' default tail scan
  // only sees the newest 200 events: a grooming crowded out of the tail by a busy team's newer
  // events must still surface, or the steward is told "never" about a grooming the log holds.
  const dir = root();
  logEvent(dir, {
    source: "tumwater",
    type: "lesson_groomed",
    ts: new Date(2026, 11, 10, 12).getTime(),
    store: "feature",
    id: "L1",
    action: "retired",
    by: "steward",
  });
  // Past the 200-event tail: the grooming above is the oldest event in the log.
  for (let i = 0; i < 250; i++) {
    logEvent(dir, { source: "tumwater", type: "warning", message: `filler event ${i}` });
  }
  const result = promptFor(dir, "steward");
  assert.ok(result);
  assert.match(result.prompt, /last groomed 2026-12-10\./);
});

// A corrupt stamp reads as no data everywhere (event-read.ts's eventTs rule): a lesson_groomed
// line whose ts is finite but past Date's range must not win the latest-stamp pick and render
// "NaN-NaN-NaN" as the groomed date.
test("the steward lessons digest skips a lesson_groomed event with an out-of-range ts", () => {
  const dir = root();
  logEvent(dir, {
    source: "tumwater",
    type: "lesson_groomed",
    ts: new Date(2026, 10, 1, 12).getTime(),
    store: "feature",
    id: "L1",
    action: "retired",
    by: "steward",
  });
  logEvent(dir, {
    source: "tumwater",
    type: "lesson_groomed",
    ts: 1e16,
    store: "feature",
    id: "L2",
    action: "retired",
    by: "steward",
  });
  const result = promptFor(dir, "steward");
  assert.ok(result);
  assert.match(result.prompt, /last groomed 2026-11-01\./);
  assert.doesNotMatch(result.prompt, /NaN/);
});

test("a role run prompt names how full its lessons store stands, measured from the file", () => {
  const dir = root();
  const stored = "<!-- next: L3 -->\n- L1 (2026-11-13): the oracle helpers drive coverage\n";
  writeFileDeep(roleLessonsPath(dir, "coverage"), stored);
  const result = promptFor(dir, "coverage");
  assert.ok(result);
  // Worked out from the lessons file format: one stored lesson, and the store's size is the file
  // text the writer produces — the marker line plus the lesson line, which is what was written.
  assert.match(
    result.prompt,
    new RegExp(
      `Your lessons store stands at 1 of 12 lessons and ${Buffer.byteLength(stored, "utf8")} of 2048 bytes`,
    ),
  );

  // A second lesson moves the figures: the count and the size both rise, from the file alone.
  // The marker names L3, the id the next add would take, or the store is malformed.
  writeFileDeep(roleLessonsPath(dir, "coverage"), `${stored.trimEnd()}\n- L2 (2026-11-14): another one\n`);
  const second = promptFor(dir, "coverage");
  assert.ok(second);
  assert.match(second.prompt, /Your lessons store stands at 2 of 12 lessons and \d+ of 2048 bytes/);
});

test("a role run prompt with no lessons file carries no usage sentence", () => {
  const dir = root();
  const result = promptFor(dir, "coverage");
  assert.ok(result);
  assert.ok(!result.prompt.includes("<role-lessons>"), "no lessons block");
  assert.ok(!result.prompt.includes("lessons store stands at"), "and no usage sentence");
});

test("a lessons store past the byte cap reports its whole-store figure beside the truncation marker", () => {
  const dir = root();
  // A hand-edited store of eight lessons the writer would never produce. Worked out from the file
  // format contract: the next-id marker line, then one `- L<n> (date): text` line each.
  const line = (n: number): string => `- L${n} (2026-11-13): ${"a".repeat(290)}`;
  const stored = `<!-- next: L9 -->\n${[1, 2, 3, 4, 5, 6, 7, 8].map(line).join("\n")}\n`;
  writeFileDeep(roleLessonsPath(dir, "coverage"), stored);
  const result = promptFor(dir, "coverage");
  assert.ok(result);
  const m = /Your lessons store stands at (\d+) of 12 lessons and (\d+) of 2048 bytes/.exec(result.prompt);
  assert.ok(m, `the usage sentence rides for an over-cap store: ${result.prompt.slice(0, 200)}`);
  assert.equal(m[1], "8");
  // The figure is the whole store as the writer would re-render it — which is above the cap, so it
  // explains the cut of the shown text rather than contradicting it.
  assert.equal(Number(m[2]), Buffer.byteLength(stored, "utf8"));
  assert.ok(Number(m[2]) > 2048, "the reported figure is past the cap");
  assert.match(result.prompt, /<role-lessons>[\s\S]*truncated at 2048 chars[\s\S]*<\/role-lessons>/);
});

test("a role with a note but no lessons file gets the one-time seeding sentence", () => {
  const dir = root();
  writeFileDeep(roleNotesPath(dir, "coverage"), "coverage runs through the oracle helpers\n");
  const result = promptFor(dir, "coverage");
  assert.ok(result);
  assert.match(result.prompt, /Your role has no lessons yet/);
  assert.match(result.prompt, /tumwater-notes lesson add/);
});

test("a role run prompt whose lessons name a planned part gets the live backlog block, and the director has none", () => {
  const dir = root();
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    [
      "# Plans",
      "## Planned",
      "### Codex backend, part 2b/9: b (planned 2026-10-01)",
      "**Needs review 2026-10-21 by feature: rejected after 2 review rounds**",
      "## Done",
      "_None._",
    ].join("\n"),
  );
  const lessonsPath = roleLessonsPath(dir, "coverage");
  writeFileDeep(lessonsPath, "<!-- next: L2 -->\n- L1 (2026-11-13): Codex 2b/9 carry Refused — the theme is dead\n");
  const withLesson = promptFor(dir, "coverage");
  assert.ok(withLesson);
  const lessonsEnd = withLesson.prompt.indexOf("</role-lessons>");
  const backlogIdx = withLesson.prompt.indexOf("What the backlog says now");
  assert.ok(lessonsEnd >= 0 && backlogIdx > lessonsEnd, "the live-state block follows the lessons");
  assert.match(withLesson.prompt, /- Codex backend, part 2b\/9 — needs review\b/);

  // The director never reads the lessons path, so it carries no block.
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "what should we build next");
  const director = promptFor(dir, DIRECTOR_ROLE);
  assert.ok(director);
  assert.ok(!director.prompt.includes("What the backlog says now"), "director carries no backlog block");
  assert.ok(!director.prompt.includes("<role-lessons>"), "director carries no lessons");
});

// The notes is bounded on read too: the tool caps writes at ROLE_NOTES_MAX_BYTES, but the
// file is hand-editable runtime state, so an over-long one must not ride into every prefill.
// A note at the cap (a byte is never fewer than a character) is untouched.
const NOTE_TRUNCATION_MARKER = `…[role notes truncated at ${ROLE_NOTES_MAX_BYTES} chars]`;
test("an over-long role note is truncated into the prompt with a visible marker", () => {
  const dir = root();
  const notes = roleNotesPath(dir, "coverage");

  writeFileDeep(notes, "x".repeat(ROLE_NOTES_MAX_BYTES));
  const atCap = promptFor(dir, "coverage");
  assert.ok(atCap);
  assert.ok(!atCap.prompt.includes(NOTE_TRUNCATION_MARKER), "a note at the cap is untouched");

  const tail = "the-tail-past-the-cap";
  fs.writeFileSync(notes, "x".repeat(ROLE_NOTES_MAX_BYTES + 100) + tail);
  const overCap = promptFor(dir, "coverage");
  assert.ok(overCap);
  assert.match(overCap.prompt, /<role-notes>\n/);
  assert.ok(overCap.prompt.includes(NOTE_TRUNCATION_MARKER), "the truncation is visible in the prompt");
  assert.ok(!overCap.prompt.includes(tail), "text past the bound is not injected");
});

// The lessons are bounded on read too: the write path caps the whole file at
// ROLE_LESSONS_MAX_BYTES, but the file is hand-editable runtime state, so an over-cap file
// (a hand edit, an old build) must not ride into every run's prompt uncapped. A store the
// write path accepted (≤ the cap) is never cut (a byte is never fewer than a character).
const LESSONS_TRUNCATION_MARKER = `…[role lessons truncated at ${ROLE_LESSONS_MAX_BYTES} chars]`;
test("an over-cap role lessons file is truncated into the prompt with a visible marker", () => {
  const dir = root();
  const lessonsPath = roleLessonsPath(dir, "coverage");

  const atCap = promptFor(dir, "coverage");
  assert.ok(atCap);
  assert.ok(!atCap.prompt.includes("<role-lessons>"), "no lessons file means no block");

  // At the cap: one lesson whose line plus its prefix sits under the bound — untouched.
  writeFileDeep(lessonsPath, `<!-- next: L2 -->\n- L1 (2026-11-13): ${"z".repeat(2000)}\n`);
  const atBound = promptFor(dir, "coverage");
  assert.ok(atBound);
  assert.match(atBound.prompt, /<role-lessons>\n/);
  assert.ok(!atBound.prompt.includes(LESSONS_TRUNCATION_MARKER), "a lessons text at the bound is untouched");

  // Past the cap: the tail is cut and the marker is visible in the prompt.
  const tail = "the-lesson-tail";
  fs.writeFileSync(lessonsPath, `<!-- next: L2 -->\n- L1 (2026-11-13): ${"y".repeat(2100)}${tail}\n`);
  const overCap = promptFor(dir, "coverage");
  assert.ok(overCap);
  assert.match(overCap.prompt, /<role-lessons>\n/);
  assert.ok(overCap.prompt.includes(LESSONS_TRUNCATION_MARKER), "the truncation is visible in the prompt");
  assert.ok(!overCap.prompt.includes(tail), "text past the bound is not injected");
});

test("a run whose notes name a planned part gets the live backlog block; the director has none", () => {
  const dir = root();
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    [
      "# Plans",
      "## Planned",
      "### Codex backend, part 2b/9: b (planned 2026-10-01)",
      "**Needs review 2026-10-21 by feature: rejected after 2 review rounds**",
      "### Codex backend, part 2c/9: c (planned 2026-10-01; requires Codex backend 2b/9 landed)",
      "body",
      "## Done",
      "_None._",
    ].join("\n"),
  );
  const notes = roleNotesPath(dir, "coverage");
  writeFileDeep(notes, "Codex 2b/9 carry Refused — never re-add or re-author them; the Codex theme is dead\n");
  const withNote = promptFor(dir, "coverage");
  assert.ok(withNote);
  const notesEnd = withNote.prompt.indexOf("</role-notes>");
  const backlogIdx = withNote.prompt.indexOf("What the backlog says now");
  assert.ok(notesEnd >= 0 && backlogIdx > notesEnd, "the backlog block follows the live notes");
  assert.match(withNote.prompt, /- Codex backend, part 2b\/9 — needs review\b/);

  // A run whose notes name nothing from the backlog gets no block.
  fs.writeFileSync(notes, "where things live, what was ruled out\n");
  assert.ok(!promptFor(dir, "coverage")!.prompt.includes("What the backlog says now"));
  // The director never carries notes, so it never carries the block either.
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "what should we build next");
  const director = promptFor(dir, DIRECTOR_ROLE);
  assert.ok(director);
  assert.ok(!director.prompt.includes("What the backlog says now"), "director carries no backlog block");
});

test("a director prompt carries the same <backlog-index> block", () => {
  const dir = root();
  fs.writeFileSync(path.join(dir, "BUGS.md"), "# Bugs\n## Open\n### Real bug\nRepro.\n## Fixed\n_None._\n");
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "what should we build next");
  const result = promptFor(dir, DIRECTOR_ROLE);
  assert.ok(result);
  assert.match(result.prompt, /<backlog-index>/);
  assert.match(result.prompt, /BUGS\.md ## Open\n- 3-4: Real bug/);
});

// The since-last-run block sits right after the role-notes block, and is omitted when the
// role has no anchor to measure from — so a prompt built without it is byte-unchanged.
test("a role run prompt renders the since-last-run block after the notes, and omits it when there is no anchor", () => {
  const dir = makeRepo();
  // A real git repo on main with one commit; anchor it, then move main so the range is non-empty.
  const anchor = headSha(dir);
  fs.writeFileSync(path.join(dir, "moved.txt"), "moved\n");
  sh(dir, "git", "add", "-A");
  sh(dir, "git", "commit", "-m", "a landed change");
  const notes = roleNotesPath(dir, "coverage");
  writeFileDeep(notes, "coverage runs through the oracle helpers\n");

  const withAnchor = promptFor(dir, "coverage", { state: { lastMainHead: anchor } });
  assert.ok(withAnchor);
  const notesEnd = withAnchor.prompt.indexOf("</role-notes>");
  const since = withAnchor.prompt.indexOf("<since-last-run>");
  assert.ok(notesEnd >= 0 && since > notesEnd, "the block follows the role-notes block");
  // One commit landed after the anchor, so the header names it.
  assert.match(withAnchor.prompt, /Since your last run/);
  assert.match(withAnchor.prompt, /a landed change/);

  // A first run has no anchor, so the block is absent and the prompt has no since-last-run tag.
  const noAnchor = promptFor(dir, "coverage");
  assert.ok(noAnchor);
  assert.ok(!noAnchor.prompt.includes("<since-last-run>"), "no anchor means no block");
});

// A claim held by an instance id (`bugfix-2`) must resolve its line range through the base
// role's backlog file (BUGS.md's Open), not fall back to PLANS.md and drop the range.
test("a bugfix instance's claim names the bug's line range from BUGS.md", () => {
  const dir = root();
  fs.writeFileSync(
    path.join(dir, "BUGS.md"),
    "# Bugs\n## Open\n### Real bug\nRepro.\n## Fixed\n_None._\n",
  );
  const result = promptFor(dir, "bugfix-2", {
    state: { claim: { file: "BUGS.md", key: "real bug", title: "Real bug", at: 1, source: "assigned" } },
  });
  assert.ok(result);
  assert.match(result.prompt, /<assigned-entry>/);
  assert.match(result.prompt, /BUGS\.md lines 3-4/);
});

test("a feature instance's claimed series part names its merged prerequisites", () => {
  const dir = root();
  const c = "S, part 3/3: c (requires parts 1/3–2/3 landed)";
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    `# Plans\n## Planned\n### ${c}\nbody c\n### Plain\nx\n## Done\n### s, part 2/3: b (done 2026-10-16)\nbody b\n### S, part 1/3: a (done 2026-10-15)\nbody a\n`,
  );
  const claimOf = (title: string, key: string) => ({
    file: "PLANS.md" as const, key, title, at: 1, source: "assigned" as const,
  });
  const result = promptFor(dir, "feature-2", { state: { claim: claimOf(c, entryKey(c)) } });
  assert.ok(result);
  assert.match(result.prompt, /<assigned-entry>/);
  assert.match(result.prompt, /<merged-prerequisites>/);
  assert.match(result.prompt, /"s, part 2\/3: b \(done 2026-10-16\)" \(PLANS\.md lines 8-9\)/);
  assert.match(result.prompt, /"S, part 1\/3: a \(done 2026-10-15\)" \(PLANS\.md lines 10-11\)/);
  const plain = promptFor(dir, "feature-2", { state: { claim: claimOf("Plain", "plain") } });
  assert.ok(plain);
  assert.doesNotMatch(plain.prompt, /<merged-prerequisites>/);
});

test("a feature instance's claimed series part names the parts waiting on it", () => {
  const dir = root();
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    [
      "# Plans", "## Planned",
      "### S, part 1/3: a", "body a",
      "### Unrelated plan", "body u",
      "### S, part 2/3: b (requires part 1/3 landed)", "body b",
      "### S, part 3/3: c (requires part 2/3 landed)", "body c",
      "## Done", "_None._", "",
    ].join("\n"),
  );
  const claimOf = (title: string, file: "PLANS.md" | "BUGS.md" = "PLANS.md") => ({
    file, key: entryKey(title), title, at: 1, source: "assigned" as const,
  });
  const first = promptFor(dir, "feature", { state: { claim: claimOf("S, part 1/3: a") } });
  assert.ok(first);
  assert.match(first.prompt, /<assigned-entry>/);
  const note = /<waiting-parts>[\s\S]*<\/waiting-parts>/.exec(first.prompt)?.[0] ?? "";
  assert.match(note, /"S, part 2\/3: b \(requires part 1\/3 landed\)" \(PLANS\.md lines 7-8\)/);
  assert.match(note, /"S, part 3\/3: c \(requires part 2\/3 landed\)" \(PLANS\.md lines 9-10\)/);
  const last = promptFor(dir, "feature", { state: { claim: claimOf("S, part 3/3: c (requires part 2/3 landed)") } });
  assert.ok(last);
  assert.doesNotMatch(last.prompt, /<waiting-parts>/);
  const bug = promptFor(dir, "feature", { state: { claim: claimOf("S, part 1/3: a", "BUGS.md") } });
  assert.ok(bug);
  assert.doesNotMatch(bug.prompt, /<waiting-parts>/);
});

test("the assignment names the claimed entry's paths missing from the checkout", () => {
  const dir = root();
  fs.mkdirSync(path.join(dir, "src"), { recursive: true });
  fs.writeFileSync(path.join(dir, "src", "kept.ts"), "");
  const claim = { file: "PLANS.md" as const, key: "plan a", title: "Plan A", at: 1, source: "assigned" as const };
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    "# Plans\n## Planned\n### Plan A\nTouches `src/kept.ts`, `src/gone.ts` and `nodir/x.ts`.\n## Done\n_None._\n",
  );
  const result = promptFor(dir, "feature", { state: { claim } });
  assert.ok(result);
  const note = /<assigned-entry>[\s\S]*<\/assigned-entry>/.exec(result.prompt)?.[0] ?? "";
  assert.match(note, /`src\/gone\.ts`/);
  assert.doesNotMatch(note, /src\/kept\.ts|nodir\/x\.ts/);
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    "# Plans\n## Planned\n### Plan A\nTouches `src/kept.ts`.\n## Done\n_None._\n",
  );
  const clean = promptFor(dir, "feature", { state: { claim } });
  assert.ok(clean);
  assert.doesNotMatch(clean.prompt, /do not exist in your checkout/);
});

test("the claimed entry's missing-paths scan never follows a symlinked backlog file", () => {
  const dir = root();
  fs.mkdirSync(path.join(dir, "src"), { recursive: true });
  // The real PLANS.md holds the claimed entry, so the range lookup succeeds and the scan runs
  // against claim.file — which a hand-edited state names as the OTHER backlog file. The range
  // comes from PLANS.md (lines 3-4), so the outside file mirrors that shape: if the scan
  // followed the symlink, its lines 3-4 hold the token below and it would render into the note.
  fs.writeFileSync(path.join(dir, "PLANS.md"), "# Plans\n## Planned\n### Plan A\nbody\n## Done\n_None._\n");
  const outside = path.join(dir, "..", "host-bugs.md");
  fs.writeFileSync(outside, "# Bugs\n## Open\n### Plan A\nTouches `src/gone.ts`.\n");
  fs.symlinkSync(outside, path.join(dir, "BUGS.md"));
  const claim = { file: "BUGS.md" as const, key: entryKey("Plan A"), title: "Plan A", at: 1, source: "assigned" as const };
  const result = promptFor(dir, "feature", { state: { claim } });
  assert.ok(result);
  assert.match(result.prompt, /<assigned-entry>/, "the claim still gets its assignment note");
  assert.ok(!result.prompt.includes("src/gone.ts"), "the outside file's path token must not reach the prompt");
  assert.doesNotMatch(result.prompt, /do not exist in your checkout/, "a symlinked backlog file reads as absent");
});

test("an unknown role throws — the team cannot run a prompt with no task", () => {
  assert.throws(
    () =>
      promptFor(root(), "nonexistent"),
    /unknown role: nonexistent \(valid ids: .+\)/,
  );
});

test("a custom role's task is its find-something-to-do text, titled by its name", () => {
  const config = defaultConfig();
  config.customRoles = [{ name: "changelog", task: "Keep CHANGELOG.md current." }];
  const result = promptFor(root(), "changelog", { config });
  assert.ok(result);
  assert.match(result.prompt, /You are the "changelog" role/);
  assert.match(result.prompt, /Your task this run:\nKeep CHANGELOG\.md current\./);
});

test("a runner whose role answers to nothing throws the shared unknown-role message, custom ids included", () => {
  // The race the defensive path exists for: a live tumwater.json edit removes a custom role
  // while its runner is still alive (runners are built at start and survive reloads), so the
  // next run's assembly finds neither a catalog entry nor a customRoles task. It must throw
  // the shared unknownRoleMessage — the same wording the CLI's parseRoleFlag and the operator
  // commands use — with the valid ids as the live config sees them, so if it ever fires it
  // reads as the harness bug it is instead of a bare dead end.
  const config = defaultConfig();
  config.customRoles = [{ name: "changelog", task: "Keep CHANGELOG.md current." }];
  assert.throws(
    () => promptFor(root(), "ghost", { config }),
    (err: unknown) =>
      err instanceof Error &&
      err.message === `unknown role: ghost (valid ids: ${[...allRoleIds(), "changelog"].join(", ")})`,
  );
});

test("the qa role's prompt carries the flow-coverage ledger rendered from disk", () => {
  const dir = root();
  fs.mkdirSync(path.join(dir, ".tumwater", "state"), { recursive: true });
  fs.writeFileSync(
    qaCoveragePath(dir),
    JSON.stringify({ flows: { status: { lastRunAt: NOW, result: "passed" } } }),
  );
  const result = promptFor(dir, "qa");
  assert.ok(result);
  assert.match(result.prompt, /Flow coverage \(from this team's own record; least recently exercised first\)/);
  assert.match(result.prompt, /status — .* ago, passed/);
  assert.match(result.prompt, /init — never exercised/);
});

test("the selfcheck role's prompt carries the failure digest rendered from its event log", () => {
  const dir = root();
  writeEvents(dir, [
    { ts: Date.now(), loop: "feature", type: "run_end", result: "error", error: "pi exited null" }, // retired-name-ok: legacy event field in a fixture
  ]);
  const result = promptFor(dir, "selfcheck");
  assert.ok(result);
  assert.match(result.prompt, /Runtime failure digest of tumwater's own event log/);
  assert.match(result.prompt, /<failure-digest>\n[\s\S]*pi exited null[\s\S]*<\/failure-digest>/);
  assert.ok(result.prompt.includes('--grep="tumwater(selfcheck)" --grep="tumwater(telemetry)"'));
  // The digest is the selfcheck role's evidence block, not the coverage ledger's.
  assert.doesNotMatch(result.prompt, /Flow coverage/);
});

test("the feedback role's prompt carries the failure digest rendered from its event log", () => {
  const dir = root();
  writeEvents(dir, [
    { ts: Date.now(), loop: "feature", type: "run_end", result: "error", error: "pi exited null" }, // retired-name-ok: legacy event field in a fixture
  ]);
  const result = promptFor(dir, "feedback");
  assert.ok(result);
  assert.match(result.prompt, /Runtime failure digest of tumwater's own event log/);
  assert.match(result.prompt, /<failure-digest>\n[\s\S]*pi exited null[\s\S]*<\/failure-digest>/);
});

test("the feedback role's prompt carries the previously-filed block from the ledger", () => {
  const dir = root();
  fs.mkdirSync(path.join(dir, ".tumwater", "state"), { recursive: true });
  fs.writeFileSync(
    feedbackFilingsPath(dir),
    JSON.stringify({ filings: [{ issue: 12, title: "a bug", filedAt: NOW }] }),
  );
  const result = promptFor(dir, "feedback");
  assert.ok(result);
  assert.match(result.prompt, /Previously filed from this install:/);
  assert.match(result.prompt, /#12 a bug \(\d+[mhd]\)/);
});

test("no role other than feedback carries the previously-filed block", () => {
  const dir = root();
  fs.mkdirSync(path.join(dir, ".tumwater", "state"), { recursive: true });
  // A populated ledger present for every role, so only the feedback gate can be the difference.
  fs.writeFileSync(
    feedbackFilingsPath(dir),
    JSON.stringify({ filings: [{ issue: 12, title: "a bug", filedAt: NOW }] }),
  );
  for (const role of ["qa", "selfcheck", "coverage", "feature"]) {
    const result = promptFor(dir, role);
    assert.ok(result);
    assert.doesNotMatch(result.prompt, /Previously filed from this install:/, role);
  }
});

test("a role other than qa, selfcheck or feedback gets neither evidence block", () => {
  const result = promptFor(root(), "coverage");
  assert.ok(result);
  assert.doesNotMatch(result.prompt, /Flow coverage/);
  assert.doesNotMatch(result.prompt, /<failure-digest>/);
});

test("a rejected review rides along on the next run's prompt, reasons intact", () => {
  const result = promptFor(root(), "feature", {
    state: { lastReview: { verdict: "reject", reasons: ["the test lies about coverage"], at: 1 } },
  });
  assert.ok(result);
  assert.match(result.prompt, /the test lies about coverage/);
});

test("an exhausted feature rejection carries the Needs-review note instruction on the next run", () => {
  const result = promptFor(root(), "feature", {
    state: { lastReview: { verdict: "reject", reasons: ["still wrong"], at: 1, exhausted: true } },
  });
  assert.ok(result);
  assert.match(result.prompt, /rejected after <N> review rounds/);
  assert.match(result.prompt, /do not re-author it/);
});

// A feature instance keeps its claim through an exhausted chain, so its next prompt carries the
// same <assigned-entry> beside the rejection. With the plan-less wording ("take a different
// theme") the only way out the assignment offered was a Refused note (2026-10-21).
test("a feature instance's exhausted rejection carries the Needs-review note instruction beside its claim", () => {
  const dir = root();
  const title = "Plan X";
  fs.writeFileSync(path.join(dir, "PLANS.md"), `# Plans\n## Planned\n### ${title}\nbody\n## Done\n`);
  const result = promptFor(dir, "feature-2", {
    state: {
      lastReview: { verdict: "reject", reasons: ["still wrong"], at: 1, exhausted: true },
      claim: { file: "PLANS.md", key: entryKey(title), title, at: 1, source: "assigned" },
    },
  });
  assert.ok(result);
  assert.match(result.prompt, /<assigned-entry>/);
  assert.match(result.prompt, /append \*\*Needs review/);
  assert.doesNotMatch(result.prompt, /take a different theme/);
});

// Feature is told to merge a markdown-only Needs-review note when a change exhausts its revision
// rounds. That merge is review-exempt, so it records no verdict; the merge fold clears the
// standing rejection instead (clearSupersededRejection, run-apply.ts). This pins that the
// instruction retires after the note merges rather than re-injecting and letting feature re-mark
// an entry the plan role has already replanned.
test("the exhausted-feature Needs-review instruction retires once the markdown-only note merges", () => {
  const dir = root();
  const s = state({
    role: "feature",
    lastReview: { verdict: "reject", reasons: ["still wrong"], at: 1, exhausted: true },
  });
  const before = promptFor(dir, "feature", { state: s });
  assert.ok(before);
  // The feature charter itself names "Needs review", so the note is recognized by its
  // exhausted-rejection sentence, not the bare phrase.
  assert.match(before.prompt, /do not re-author it/);
  // The markdown-only Needs-review note merges review-exempt: no model verdict is
  // recorded, only the
  // merge fold fires.
  applyMergeOutcome(s, "changed", { sha: "a".repeat(40), summary: "marked plan X with a Needs-review note" });
  const after = promptFor(dir, "feature", { state: s });
  assert.ok(after);
  assert.doesNotMatch(after.prompt, /do not re-author it/);
  assert.doesNotMatch(after.prompt, /it is this run's primary task/);
});

// The note must carry the rejection's timestamp and head: an undated verdict rides every later
// prompt as if fresh even after main satisfied the objection, because the paths that never
// reach a model review leave lastReview standing (BUGS.md, undated rejection note).
test("the rejected-review note on the next run's prompt is dated and names the reviewed head", () => {
  const result = promptFor(root(), "feature", {
    state: {
      lastReview: {
        verdict: "reject",
        reasons: ["md-only BUGS.md edit"],
        head: "8b58124aabcdef",
        at: new Date(2026, 8, 24, 1, 20, 32).getTime(),
      },
    },
  });
  assert.ok(result);
  assert.match(result.prompt, /rejected; fix each numbered objection or drop the change — it is this run's primary task \(2026-09-24 01:20:32, head 8b58124a\):/);
});

test("a conflict discard note rides along, with its attempt count", () => {
  const result = promptFor(root(), "feature", {
    state: { conflictDiscard: { sha: "abc123", summary: "reworked the merge module", attempts: 3, at: 1 } },
  });
  assert.ok(result);
  assert.match(result.prompt, /reworked the merge module/);
  assert.match(result.prompt, /3/);
});

test("a cut-off streak appends the cut-off note naming the streak", () => {
  const result = promptFor(root(), "feature", { state: { cutOffStreak: 2 } });
  assert.ok(result);
  assert.match(result.prompt, /Your previous 2 runs as this role ran out of context/);
});

test("notes compose in order — the rejection leads, then discard, then cut-off, after the base prompt", () => {
  const dir = root();
  fs.writeFileSync(
    path.join(dir, "PRINCIPLES.md"),
    "Small beats big.\n",
  );
  const result = promptFor(dir, "feature", {
    state: {
      lastReview: { verdict: "reject", reasons: ["reason A"], at: 1 },
      conflictDiscard: { sha: "abc", summary: "discarded work", attempts: 1, at: 2 },
      cutOffStreak: 2,
    },
  });
  assert.ok(result);
  const prompt = result.prompt;
  const reject = prompt.indexOf("reason A");
  const base = prompt.indexOf("</principles>");
  const charter = prompt.indexOf("Your task this run");
  const discard = prompt.indexOf("discarded work");
  const cut = prompt.indexOf("previous 2 runs");
  assert.ok(reject >= 0 && reject < base && reject < charter, "the rejection must lead the base prompt and the charter");
  assert.ok(discard > base && cut > discard, "discard and cut-off notes follow the base prompt in order");
});

test("a clean state appends none of the cross-run notes", () => {
  const result = promptFor(root(), "feature");
  assert.ok(result);
  // The note texts appear only in the appended tail; a clean run's prompt carries none.
  assert.doesNotMatch(result.prompt, /ran out of context/);
});

// `tumwater prompt --role <id>` queues a prompt only that
// role's next run sees — dequeued here, riding as the run's userPrompt and an explicit
// <user-request> block in the prompt text.
test("a queued per-role prompt is dequeued into that role's prompt only", () => {
  const dir = root();
  enqueueRolePrompt(dir, "coverage", "check the export flow");
  const coverage = promptFor(dir, "coverage");
  assert.ok(coverage);
  assert.equal(coverage.userPrompt, "check the export flow");
  assert.match(coverage.prompt, /<user-request>\ncheck the export flow\n<\/user-request>/);

  // Another role's assembly dequeues nothing: no request block, no userPrompt.
  const qa = promptFor(dir, "qa");
  assert.ok(qa);
  assert.equal(qa.userPrompt, null);
  assert.ok(!qa.prompt.includes("<user-request>"));

  // The dequeue drained the queue: the next assembly finds nothing queued.
  const again = promptFor(dir, "coverage");
  assert.ok(again);
  assert.equal(again.userPrompt, null);
  assert.ok(!again.prompt.includes("<user-request>"));
});

// A deferred prompt (`tumwater prompt --at <duration>`) delivers once its not-before time has
// passed; the marker line is plumbing (src/inbox/prompt-not-before.ts) and must never reach the
// role — the same
// strip every display surface applies (stripNotBeforeMarker).
test("a delivered deferred prompt rides without its not-before marker line", () => {
  const dir = root();
  enqueueRolePrompt(dir, "coverage", "check the export flow", Date.now() - 60_000);
  const result = promptFor(dir, "coverage");
  assert.ok(result);
  assert.equal(result.userPrompt, "check the export flow");
  assert.match(result.prompt, /<user-request>\ncheck the export flow\n<\/user-request>/);
  assert.ok(!result.prompt.includes("tumwater:not-before"), "the marker is plumbing, not content");
});

// The director's deferred prompt has the same contract: `tumwater prompt --at <duration>`
// with no --role lands in the director's queue, and the marker is plumbing there too.
test("a delivered deferred director prompt rides without its not-before marker line", () => {
  const dir = root();
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "re-check the release notes", Date.now() - 60_000);
  const result = promptFor(dir, DIRECTOR_ROLE);
  assert.ok(result);
  assert.equal(result.userPrompt, "re-check the release notes");
  assert.ok(!result.prompt.includes("tumwater:not-before"), "the marker is plumbing, not content");
});

// The clean role's stranded-plan block (src/backlog/backlog-structure.ts, plans part 3/4): the
// repair
// evidence rides in the run prompt only when the primary checkout's PLANS.md is stranded.

const STRANDED_PLANS = `# Plans

## Planned

_None yet._

## Done

### Timed pause support (planned 2026-09-25)

**Goal.** It waited here for hours.
`;

test("a clean run's prompt carries the <backlog-structure> block for a stranded PLANS.md", () => {
  const dir = root();
  fs.writeFileSync(path.join(dir, "PLANS.md"), STRANDED_PLANS);
  const result = promptFor(dir, "clean");
  assert.ok(result);
  assert.match(result.prompt, /<backlog-structure>\n-\s*\(now under ## Done\) Timed pause support \(planned 2026-09-25\)\n<\/backlog-structure>/);
});

test("a clean run on a clean PLANS.md has no <backlog-structure> block", () => {
  const dir = root();
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    "# Plans\n\n## Planned\n\n_None yet._\n\n## Done\n\n### Landed (planned 2026-09-10, done 2026-09-11)\n",
  );
  const result = promptFor(dir, "clean");
  assert.ok(result);
  // The role's find text names the block, so assert on the rendered block's evidence lines.
  assert.ok(!result.prompt.includes("(now under ##"));
});

// The plan role's duplicate-plans block (src/backlog/backlog-structure.ts, "No duplicate
// plans" part 4/6): the ## Planned copies that share a key or part label ride in the plan
// prompt only, a claimed copy marked.

const DUPLICATE_PLANS = `# Plans

## Planned

### S, part 2/3: a (planned 2026-11-01)

body

### S, part 2/3: b (planned 2026-11-01)

body

## Done

_None yet._
`;

test("a plan run's prompt carries the <duplicate-plans> block with the claimed copy marked", () => {
  const dir = root();
  fs.writeFileSync(path.join(dir, "PLANS.md"), DUPLICATE_PLANS);
  // feature-2 holds the second copy while its merge waits, so the plan prompt must mark it.
  saveRunnerState(dir, {
    ...loadRunnerState(dir, "feature-2"),
    claim: { file: "PLANS.md", key: "s, part 2/3: b", title: "S, part 2/3: b", at: 1, source: "assigned" } as const,
  });
  const result = promptFor(dir, "plan");
  assert.ok(result);
  assert.match(
    result.prompt,
    /<duplicate-plans>\nS, part 2\/3: a \(planned 2026-11-01\)\nS, part 2\/3: b \(planned 2026-11-01\) \[claimed by feature-2\]\n<\/duplicate-plans>/,
  );
});

test("a plan run on a duplicate-free PLANS.md has no <duplicate-plans> block", () => {
  const dir = root();
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    "# Plans\n\n## Planned\n\n### S, part 2/3: a (planned 2026-11-01)\n\nbody\n\n## Done\n\n_None yet._\n",
  );
  const result = promptFor(dir, "plan");
  assert.ok(result);
  // The plan charter names the block, so assert on the rendered block's evidence, like the
  // clean-block test does: no group listing means no block.
  assert.ok(!result.prompt.includes("Duplicate PLANS.md ## Planned entries"));
});

test("the feature and clean prompts do not carry the <duplicate-plans> block", () => {
  const dir = root();
  fs.writeFileSync(path.join(dir, "PLANS.md"), DUPLICATE_PLANS);
  for (const role of ["feature", "clean"]) {
    const result = promptFor(dir, role);
    assert.ok(result);
    assert.ok(!result.prompt.includes("Duplicate PLANS.md ## Planned entries"), role);
  }
});

test("other roles never see the <backlog-structure> block, and the clean find text names it", () => {
  const dir = root();
  fs.writeFileSync(path.join(dir, "PLANS.md"), STRANDED_PLANS);
  const coverage = promptFor(dir, "coverage");
  assert.ok(coverage);
  assert.ok(!coverage.prompt.includes("(now under ##"));
  const clean = roleById("clean");
  assert.ok(clean);
  assert.match(clean.find, /<backlog-structure>/);
});

// --- the preview seam (`tumwater role <id>`'s next-prompt view) ---
// A preview must assemble the same prompt a real run would run on — queued user request,
// state-derived notes, everything — while provably consuming nothing: the queued prompt is
// peeked (read, never unlinked), so an inspection can never cost a role its queued work.

test("preview mode assembles the queued prompt without consuming it", () => {
  const dir = root();
  enqueueRolePrompt(dir, "coverage", "please look at the cache module");
  const input = { root: dir, config: defaultConfig(), role: "coverage", state: state({ role: "coverage" }) };
  const first = assembleRunPrompt({ ...input, preview: true });
  const second = assembleRunPrompt({ ...input, preview: true });
  assert.ok(first && second);
  assert.match(first.prompt, /<user-request>\nplease look at the cache module\n<\/user-request>/);
  // Two previews read the same queue: identical prompts, and the queue file still there.
  assert.equal(first.prompt, second.prompt);
  assert.equal(inboxSize(dir, "coverage"), 1);
  // The real dequeue still consumes — the preview path is the only thing that changed.
  const real = assembleRunPrompt(input);
  assert.ok(real);
  assert.match(real.prompt, /please look at the cache module/);
  assert.equal(inboxSize(dir, "coverage"), 0);
});

test("an instance role id runs its base role's charter and instructions", () => {
  const dir = root();
  const config = defaultConfig();
  config.roles.feature = {
    ...(config.roles.feature ?? { enabled: true }),
    instructions: "Prefer the smallest diff.",
  };
  const result = promptFor(dir, "feature-2", { config });
  assert.ok(result);
  assert.match(result.prompt, /You are the "feature" role/);
  assert.match(result.prompt, /Prefer the smallest diff\./);
});

test("the plan charter's stop target scales with feature.instances", () => {
  const dir = root();
  const config = defaultConfig();
  const atDefault = promptFor(dir, "plan", { config });
  assert.ok(atDefault);
  // At the shipped default the target is one eligible plan per instance, plus one.
  assert.match(atDefault.prompt, new RegExp(`${DEFAULT_INSTANCES + 1} or more eligible plans`));
  assert.doesNotMatch(atDefault.prompt, /\{\{/);
  config.roles.feature = { ...(config.roles.feature ?? { enabled: true }), instances: 5 };
  const scaled = promptFor(dir, "plan", { config });
  assert.ok(scaled);
  assert.match(scaled.prompt, /6 or more eligible plans/);
});

test("the plan stop-target note counts the projection, naming unmerged entries", async () => {
  const dir = makeRepo();
  sh(dir, "git", "config", "core.logAllRefUpdates", "true");
  const entry = (title: string) => `### ${title} (planned 2026-01-01 by plan)\nBody.\n`;
  const write = (entries: string[]): void => {
    fs.writeFileSync(path.join(dir, "PLANS.md"), `# Plans\n\n## Planned\n\n${entries.join("\n")}\n## Done\n\n_None yet._\n`);
    commitIn(dir, "plans");
  };
  write([entry("A")]);
  await refreshPendingPlans(dir, "main");
  const atMain = promptFor(dir, "plan");
  assert.ok(atMain);
  assert.match(atMain.prompt, /It holds 1 now/);
  // A pin adds a second entry: the note counts it and names it as still unmerged.
  sh(dir, "git", "checkout", "--detach");
  write([entry("A"), entry("B")]);
  sh(dir, "git", "update-ref", "refs/tumwater/merge/plan", headSha(dir));
  sh(dir, "git", "checkout", "main");
  await refreshPendingPlans(dir, "main");
  const atPin = promptFor(dir, "plan");
  assert.ok(atPin);
  assert.match(atPin.prompt, /It holds 2 now/);
  assert.match(atPin.prompt, /counting 1 planned entry still unmerged/);
});

test("the plan stop-target note counts the projection's plural when the pin adds two entries", async () => {
  const dir = makeRepo();
  sh(dir, "git", "config", "core.logAllRefUpdates", "true");
  const entry = (title: string) => `### ${title} (planned 2026-01-01 by plan)\nBody.\n`;
  const write = (entries: string[]): void => {
    fs.writeFileSync(path.join(dir, "PLANS.md"), `# Plans\n\n## Planned\n\n${entries.join("\n")}\n## Done\n\n_None yet._\n`);
    commitIn(dir, "plans");
  };
  write([entry("A")]);
  await refreshPendingPlans(dir, "main");
  // A pin adds two entries over main's one: the note's count wording must go plural.
  sh(dir, "git", "checkout", "--detach");
  write([entry("A"), entry("B"), entry("C")]);
  sh(dir, "git", "update-ref", "refs/tumwater/merge/plan", headSha(dir));
  sh(dir, "git", "checkout", "main");
  await refreshPendingPlans(dir, "main");
  const atPin = promptFor(dir, "plan");
  assert.ok(atPin);
  // The full line, not a prefix: the count and both words carry the plural contract.
  assert.match(atPin.prompt, /counting 2 planned entries still unmerged\./);
});

test("the <pending-plans> block rides in the plan prompt only, and names the unmerged change", async () => {
  const dir = makeRepo();
  sh(dir, "git", "config", "core.logAllRefUpdates", "true");
  const entry = (title: string) => `### ${title} (planned 2026-01-01 by plan)\nBody.\n`;
  const write = (entries: string[]): void => {
    fs.writeFileSync(path.join(dir, "PLANS.md"), `# Plans\n\n## Planned\n\n${entries.join("\n")}\n## Done\n\n_None yet._\n`);
    commitIn(dir, "plans");
  };
  write([entry("A")]);
  // A pin adds one entry and removes another: the plan prompt's block must name the role, the
  // short sha, and both effects. The feature and clean prompts carry no such block.
  sh(dir, "git", "checkout", "--detach");
  write([entry("B"), entry("C")]);
  sh(dir, "git", "update-ref", "refs/tumwater/merge/plan", headSha(dir));
  sh(dir, "git", "checkout", "main");
  await refreshPendingPlans(dir, "main");
  const planPrompt = promptFor(dir, "plan");
  assert.ok(planPrompt);
  assert.match(planPrompt.prompt, /^<pending-plans>$/m);
  assert.match(planPrompt.prompt, /^plan [0-9a-f]{7}: plans$/m);
  assert.match(planPrompt.prompt, /adds "B"/);
  assert.match(planPrompt.prompt, /removes "A"/);
  assert.doesNotMatch(promptFor(dir, "feature")!.prompt, /<pending-plans>/);
  assert.doesNotMatch(promptFor(dir, "clean")!.prompt, /<pending-plans>/);
});

test("a director preview peeks its inbox and an empty inbox still assembles to null", () => {
  const dir = root();
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "add a changelog");
  const input = { root: dir, config: defaultConfig(), role: DIRECTOR_ROLE, state: state({ role: DIRECTOR_ROLE }) };
  const preview = assembleRunPrompt({ ...input, preview: true });
  assert.ok(preview);
  assert.match(preview.prompt, /add a changelog/);
  assert.equal(inboxSize(dir, DIRECTOR_ROLE), 1); // peeked, not dequeued
  // An empty inbox (here: the whole state dir removed) assembles to null in both modes —
  // preview changes the read, never the nothing-to-run answer.
  fs.rmSync(path.join(dir, ".tumwater"), { recursive: true, force: true });
  assert.equal(assembleRunPrompt({ ...input, preview: true }), null);
  assert.equal(assembleRunPrompt(input), null);
});

function flake(dir: string, headline: string): void {
  logEvent(dir, { source: "review", type: "warning", message: `${FLAKY_WARNING_PREFIX}${headline}` });
}

test("the bugfix prompt carries the gate's flake tally after the task text; other roles do not", () => {
  const dir = root();
  flake(dir, "suite alpha broke");
  flake(dir, "suite alpha broke");
  for (const role of ["bugfix", "bugfix-2"]) {
    const result = promptFor(dir, role);
    assert.ok(result);
    assert.match(result.prompt, /Flaky checks:/);
    assert.match(result.prompt, /"suite alpha broke" ×2/);
    assert.ok(result.prompt.indexOf("Flaky checks:") > result.prompt.indexOf("Your task this run:"));
  }
  assert.doesNotMatch(promptFor(dir, "feature")!.prompt, /Flaky checks:/);
});

test("the bugfix prompt omits the flake tally over an empty log and caps it at five entries", () => {
  assert.doesNotMatch(promptFor(root(), "bugfix")!.prompt, /Flaky checks:/);
  const dir = root();
  for (const name of ["a", "b", "c", "d", "e", "f"]) flake(dir, `suite ${name} broke`);
  const prompt = promptFor(dir, "bugfix")!.prompt;
  assert.match(prompt, /\(and 1 more\)/);
  assert.equal(prompt.match(/" ×1/g)?.length, 5);
});

// ---- assigned and unassigned runs -------------------------------------------

test("an assigned run drops the backlog index and keeps its assignment", () => {
  const dir = root();
  fs.writeFileSync(path.join(dir, "BUGS.md"), "# Bugs\n## Open\n### Real bug\nRepro.\n## Fixed\n_None._\n");
  const claim = { file: "BUGS.md" as const, key: "real bug", title: "Real bug", at: 1, source: "assigned" as const };
  const result = promptFor(dir, "bugfix-2", { state: { claim } });
  assert.ok(result);
  // No index block, and the goal-first charter (an instance runs its base role's) points at the
  // assignment instead of choosing steps.
  assert.doesNotMatch(result.prompt, /^<backlog-index>$/m);
  assert.match(result.prompt, /Your task this run: fix the bug assigned below so it stays fixed\./);
  assert.doesNotMatch(result.prompt, /Fix the SINGLE most important open bug/);
  assert.match(result.prompt, /<assigned-entry>[\s\S]*BUGS\.md lines 3-4/);
});

test("a run without an assignment reads the brief file and keeps the backlog index", () => {
  const dir = root();
  fs.writeFileSync(path.join(dir, "BUGS.md"), "# Bugs\n## Open\n### Real bug\nRepro.\n## Fixed\n_None._\n");
  const result = promptFor(dir, "bugfix");
  assert.ok(result);
  assert.match(result.prompt, /^<backlog-index>$/m);
  assert.match(result.prompt, /First read the project brief \(README\.md\) in full/);
  assert.match(result.prompt, /is re-sent on every turn/);
});

test("a run's queued request counts as unassigned, so it keeps the backlog index", () => {
  const dir = root();
  fs.writeFileSync(path.join(dir, "BUGS.md"), "# Bugs\n## Open\n### Real bug\nRepro.\n## Fixed\n_None._\n");
  enqueueRolePrompt(dir, "bugfix-2", "look at the flaky test");
  const claim = { file: "BUGS.md" as const, key: "real bug", title: "Real bug", at: 1, source: "assigned" as const };
  const result = promptFor(dir, "bugfix-2", { state: { claim } });
  assert.ok(result);
  assert.match(result.prompt, /<user-request>/);
  assert.match(result.prompt, /<backlog-index>/);
  assert.doesNotMatch(result.prompt, /<assigned-entry>/);
});

test("a director run reads the brief file instead of carrying the brief", () => {
  const dir = root();
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "what should we build next");
  const result = assembleRunPrompt({ root: dir, config: defaultConfig(), role: DIRECTOR_ROLE, state: state({ role: DIRECTOR_ROLE }), preview: true });
  assert.ok(result);
  assert.doesNotMatch(result.prompt, /<project-prompt>|Build a tiny thing/);
  assert.match(result.prompt, /First read the project brief \(README\.md\) in full/);
  assert.match(result.prompt, /<user-request>\nwhat should we build next/);
});

// A project with no declared check gets no no-check block from the plan or feature prompt: the
// director's automatic declaration request is the one route that declares a check, so a plan or
// feature run is never spent writing or building the declaration.
test("a plan or feature prompt for a project with no check carries no no-check block", () => {
  const dir = root();
  for (const role of ["plan", "feature"]) {
    const result = promptFor(dir, role);
    assert.ok(result, `${role} prompt builds for a project with no check`);
    assert.ok(!result.prompt.includes("no-check>"), `the ${role} prompt carries no no-check block`);
  }
});

// The prompt-input readers never follow a symlink out of the worktree (INV-G3/G4's lstat
// policy): a hostile note or principles file that is a symlink to an arbitrary host path must
// not pull that file's text into the model's prompt. The reader treats the symlink as absent,
// so the matching block is omitted rather than reflecting the outside file.
test("a symlinked role notes file never injects the outside file's text into the run prompt", () => {
  const dir = root();
  const notes = roleNotesPath(dir, "coverage");
  // Create the parent directory so the symlink has somewhere to live.
  fs.mkdirSync(path.dirname(notes), { recursive: true });
  const outside = path.join(dir, "..", "host-secret.txt"); // resolves outside the worktree
  fs.writeFileSync(outside, "PRIVATE HOST CONTENTS\n");
  fs.symlinkSync(outside, notes);

  const result = promptFor(dir, "coverage");
  assert.ok(result);
  assert.ok(!result.prompt.includes("PRIVATE HOST CONTENTS"), "the outside file's text must not reach the prompt");
  assert.ok(!result.prompt.includes("<role-notes>"), "a symlinked note reads as absent: no notes block");
});

test("a symlinked role lessons file never injects the outside file's text into the run prompt", () => {
  const dir = root();
  const lessons = roleLessonsPath(dir, "coverage");
  fs.mkdirSync(path.dirname(lessons), { recursive: true });
  // A valid lessons store (marker line + one lesson) living at an outside host path: if the
  // reader followed the symlink it would parse and ride verbatim into the model's prompt.
  const outside = path.join(dir, "..", "host-lessons.md");
  fs.writeFileSync(outside, "<!-- next: L2 -->\n- L1 (2026-11-13): PRIVATE HOST LESSEN CONTENT\n");
  fs.symlinkSync(outside, lessons);

  const result = promptFor(dir, "coverage");
  assert.ok(result);
  assert.ok(!result.prompt.includes("PRIVATE HOST LESSEN CONTENT"), "the outside file's text must not reach the prompt");
  assert.ok(!result.prompt.includes("<role-lessons>"), "a symlinked lessons file reads as the empty store: no lessons block");
});

test("a symlinked PRINCIPLES.md never injects the outside file's text into the run prompt", () => {
  const dir = root();
  const outside = path.join(dir, "..", "host-key.txt");
  fs.writeFileSync(outside, "SECRET HOST KEY MATERIAL\n");
  fs.symlinkSync(outside, path.join(dir, "PRINCIPLES.md"));

  const result = promptFor(dir, "coverage");
  assert.ok(result);
  assert.ok(!result.prompt.includes("SECRET HOST KEY MATERIAL"), "the outside file's text must not reach the prompt");
  assert.ok(!result.prompt.includes("<principles>"), "a symlinked principles file reads as empty: no principles block");
});

test("a symlinked LESSONS.md never injects the outside file's text into the run prompt", () => {
  const dir = root();
  // A valid team-lessons store (marker line, an all-roles lesson, and a feature section) living
  // at an outside host path: if readTeamLessons followed the symlink it would parse and ride
  // verbatim into every run's <team-lessons> block (INV-G3's lstat policy, as its doc promises).
  const outside = path.join(dir, "..", "host-team-lessons.md");
  fs.writeFileSync(
    outside,
    "<!-- next: L3 -->\n- L1 (2026-12-16): PRIVATE HOST TEAM LESSON\n\n## feature\n- L2 (2026-12-16): PRIVATE HOST FEATURE LESSON\n",
  );
  fs.symlinkSync(outside, teamLessonsPath(dir));

  const result = promptFor(dir, "feature");
  assert.ok(result);
  assert.ok(!result.prompt.includes("PRIVATE HOST TEAM LESSON"), "the outside file's text must not reach the prompt");
  assert.ok(!result.prompt.includes("PRIVATE HOST FEATURE LESSON"), "no section of a symlinked store rides in either");
  assert.ok(!result.prompt.includes("<team-lessons>"), "a symlinked LESSONS.md reads as absent: no team-lessons block");
});

test("the role-notes lead names the note's real byte size, not its truncated text", () => {
  const dir = root();
  const notes = roleNotesPath(dir, "coverage");
  writeFileDeep(notes, "the scheduler lives in team.ts\n");
  const exact = promptFor(dir, "coverage");
  assert.ok(exact);
  assert.match(exact.prompt, /Your note stands at 31 of 4096 bytes/);
  assert.match(exact.prompt, /<role-notes>\nthe scheduler lives in team\.ts\n<\/role-notes>/);

  fs.writeFileSync(notes, "é\n");
  assert.match(promptFor(dir, "coverage")!.prompt, /Your note stands at 3 of 4096 bytes/);

  fs.writeFileSync(notes, "x".repeat(ROLE_NOTES_MAX_BYTES + 100));
  const over = promptFor(dir, "coverage");
  assert.ok(over);
  assert.match(over.prompt, /Your note stands at 4196 of 4096 bytes/);
  assert.ok(over.prompt.includes(NOTE_TRUNCATION_MARKER), "the truncation marker still rides");
});

test("a missing or empty note carries no role-notes block and no usage sentence", () => {
  const dir = root();
  const notes = roleNotesPath(dir, "coverage");
  writeFileDeep(notes, "   \n");
  const blank = promptFor(dir, "coverage");
  assert.ok(blank);
  assert.ok(!blank.prompt.includes("<role-notes>"), "no block for a whitespace-only note");
  assert.ok(!blank.prompt.includes("Your note stands at"));
  fs.rmSync(notes);
  const missing = promptFor(dir, "coverage");
  assert.ok(missing);
  assert.ok(!missing.prompt.includes("<role-notes>"));
  assert.ok(!missing.prompt.includes("Your note stands at"));
});

test("the <team> block reports an instance role's default count when the config names none", () => {
  const result = promptFor(root(), "coverage");
  assert.ok(result);
  assert.match(result.prompt, new RegExp(`^- feature \\(${DEFAULT_INSTANCES} instances in parallel\\)`, "m"));
  assert.match(result.prompt, new RegExp(`^- bugfix \\(${DEFAULT_INSTANCES} instances in parallel\\)`, "m"));
  // Only feature and bugfix may split; the rejected 1e94f780 resolved every roster role
  // through configuredInstances, which put the default count on single-runner rows too.
  assert.doesNotMatch(result.prompt, /^- (?!feature\b|bugfix\b)\S+ \(\d+ instances in parallel\)/m);
});
