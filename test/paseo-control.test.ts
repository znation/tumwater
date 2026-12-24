/** test/paseo-control.test.ts — the action core behind `tumwater paseo control`
 * (plans/paseo-plugin.md part 1b/13): each action changes the same marker or request file its
 * CLI command writes and answers `ok: true`; the refusals (`answer` on a missing question,
 * `stop` or `abort` with no team running) answer `ok: false` with the core's sentence — no
 * action may exit the process. These run `runPaseoControlAction` in-process; the CLI surface
 * (one JSON value, usage refusals) is test/cli-paseo.test.ts. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { initProject } from "../src/init/init.js";
import { defaultConfig } from "../src/config/config.js";
import { NO_HARNESS_ERROR } from "../src/operator/operator-intent.js";
import { runPaseoControlAction } from "../src/paseo/paseo-control.js";
import { abortRequestPath, configPath, orchestratorStatePath, pausedPath, STATE_DIR, wakeRequestPath } from "../src/paths.js";
import { isTeamPaused } from "../src/team/team-state.js";
import { makeRepo, sh } from "./fixtures/repo-fixtures.js";
import { dateOf } from "./helpers/oracles.js";

/** An initialized repo, ready for one control action. */
async function repo(): Promise<string> {
  const root = makeRepo();
  await initProject(root, "control core");
  return root;
}

test("pause writes the paused marker and answers ok: true; a second pause says already paused", async () => {
  const root = await repo();
  const res = await runPaseoControlAction(root, "pause", null, null);
  assert.equal(res.ok, true);
  assert.ok(res.message.startsWith("team paused"));
  assert.equal(isTeamPaused(root), true);
  assert.equal(fs.existsSync(pausedPath(root)), true);
  const again = await runPaseoControlAction(root, "pause", null, null);
  assert.equal(again.ok, true);
  assert.equal(again.message, "already paused");
});

test("resume lifts the paused marker and answers ok: true; a second resume says not paused", async () => {
  const root = await repo();
  await runPaseoControlAction(root, "pause", null, null);
  const res = await runPaseoControlAction(root, "resume", null, null);
  assert.equal(res.ok, true);
  assert.ok(res.message.startsWith("team resumed"));
  assert.equal(isTeamPaused(root), false);
  assert.equal(fs.existsSync(pausedPath(root)), false);
  const again = await runPaseoControlAction(root, "resume", null, null);
  assert.equal(again.ok, true);
  assert.equal(again.message, "not paused");
});

test("wake answers ok: true with the wake confirmation", async () => {
  const root = await repo();
  const res = await runPaseoControlAction(root, "wake", null, null);
  assert.equal(res.ok, true);
  assert.ok(res.message.includes("wake"));
});

test("stop with no team running answers ok: false with NO_HARNESS_ERROR", async () => {
  const root = await repo();
  const res = await runPaseoControlAction(root, "stop", null, null);
  assert.equal(res.ok, false);
  assert.equal(res.message, NO_HARNESS_ERROR);
});

test("answer on a question number that does not exist answers ok: false", async () => {
  const root = await repo();
  const res = await runPaseoControlAction(root, "answer", 1, "ship it");
  assert.equal(res.ok, false);
  assert.equal(res.message, "no question at position 1 (0 open)");
});

test("answer's expectedTitle guard: a moved position answers ok: false with the shared moved sentence, a match answers", async () => {
  const root = await repo();
  fs.writeFileSync(
    path.join(root, "QUESTIONS.md"),
    "# Questions\n\n## Open\n\n### Ship X? (asked by plan 2026-10-12)\n\nbody\n\n### Ship Y? (asked by plan 2026-10-13)\n\nbody\n\n## Answered\n\n_None._\n",
  );
  const file = path.join(root, "QUESTIONS.md");
  const before = fs.readFileSync(file, "utf8");
  const mismatch = await runPaseoControlAction(root, "answer", 1, "ship it", "Ship Y? (asked by plan 2026-10-13)");
  assert.equal(mismatch.ok, false);
  assert.equal(
    mismatch.message,
    'question 1 is now "Ship X? (asked by plan 2026-10-12)" — the list changed while you edited; nothing changed',
  );
  assert.equal(fs.readFileSync(file, "utf8"), before, "QUESTIONS.md untouched");
  const match = await runPaseoControlAction(root, "answer", 1, "ship it", "Ship X? (asked by plan 2026-10-12)");
  assert.equal(match.ok, true);
  assert.ok(match.message.startsWith("answered question 1: Ship X? (asked by plan 2026-10-12)"));
  // No flag: today's behavior — the position answers whatever it now holds.
  const bare = await runPaseoControlAction(root, "answer", 1, "second ship");
  assert.equal(bare.ok, true);
  assert.ok(bare.message.startsWith("answered question 1: Ship Y? (asked by plan 2026-10-13)"));
});

test("answer records the decision, moves the block and wakes the asker", async () => {
  const root = await repo();
  fs.writeFileSync(
    path.join(root, "QUESTIONS.md"),
    "# Questions\n\n## Open\n\n### Ship X? (asked by plan 2026-10-12)\n\nbody\n\n## Answered\n\n_None._\n",
  );
  const res = await runPaseoControlAction(root, "answer", 1, "yes");
  assert.equal(res.ok, true);
  // The asker clause names a known role, so the wake sentence rides the confirmation —
  // pinned in full: a vacuous " — " needle also passes when no wake clause rides at all,
  // or when the null guard is gone and " — null" tacks on.
  assert.equal(
    res.message,
    "answered question 1: Ship X? (asked by plan 2026-10-12) — moved to ## Answered — " +
      "wake requested for plan — takes effect on the next `tumwater start` (tumwater is not running)",
  );
  const md = fs.readFileSync(path.join(root, "QUESTIONS.md"), "utf8");
  assert.ok(md.includes("## Answered"));
  assert.ok(md.includes("Ship X?"));
  assert.ok(!md.split("## Answered")[0]?.includes("Ship X?"));
});

test("an answer whose wake write failed still answers ok: true, naming the failed wake", async () => {
  const root = await repo();
  fs.writeFileSync(
    path.join(root, "QUESTIONS.md"),
    "# Questions\n\n## Open\n\n### Ship X? (asked by plan 2026-10-12)\n\nbody\n\n## Answered\n\n_None._\n",
  );
  // The marker path holds a directory: the wake's rename onto it fails — the answer is already
  // committed, so the result stays ok with the failed wake named, never an RPC error.
  fs.mkdirSync(path.join(root, ".tumwater", "wake.json"), { recursive: true });
  try {
    const res = await runPaseoControlAction(root, "answer", 1, "ship it");
    assert.equal(res.ok, true);
    assert.ok(
      res.message.startsWith("answered question 1: Ship X? (asked by plan 2026-10-12) — moved to ## Answered"),
      res.message,
    );
    assert.ok(res.message.includes("the wake request failed"), res.message);
  } finally {
    fs.rmSync(path.join(root, ".tumwater", "wake.json"), { recursive: true, force: true });
  }
});

test("answer on an unknown asker's question records, commits and answers with no wake clause", async () => {
  const root = await repo();
  fs.writeFileSync(
    path.join(root, "QUESTIONS.md"),
    "# Questions\n\n## Open\n\n### Ship X? (asked by nobody 2026-10-12)\n\nbody\n\n## Answered\n\n_None._\n",
  );
  const res = await runPaseoControlAction(root, "answer", 1, "yes");
  assert.equal(res.ok, true);
  // The clause names no role the team knows, so the wake resolves to no one and the
  // confirmation ends at the moved clause — no wake sentence tacked on after it.
  assert.equal(
    res.message,
    "answered question 1: Ship X? (asked by nobody 2026-10-12) — moved to ## Answered",
  );
  // The answer still records and the commit lands: a rolled-back write would leave the
  // question open at HEAD, without the dated operator paragraph.
  const md = fs.readFileSync(path.join(root, "QUESTIONS.md"), "utf8");
  assert.ok(md.includes(`**Answered ${dateOf(new Date())} by the user:** yes`), md);
  assert.ok(!fs.existsSync(wakeRequestPath(root)), "an unknown asker queues no wake marker");
});

test("answer on a failing commit rolls QUESTIONS.md back and answers ok: false, waking no role", async () => {
  const root = await repo();
  fs.writeFileSync(
    path.join(root, "QUESTIONS.md"),
    "# Questions\n\n## Open\n\n### Ship X? (asked by plan 2026-10-12)\n\nbody\n\n## Answered\n\n_None._\n",
  );
  const clean = sh(root, "git", "show", "HEAD:QUESTIONS.md");
  // A planted git-commit failure (a pre-commit hook that exits nonzero): the failed commit
  // rolls the file back, so the answer must not ride as success and the asker must not wake.
  fs.mkdirSync(path.join(root, ".git", "hooks"), { recursive: true });
  fs.writeFileSync(path.join(root, ".git", "hooks", "pre-commit"), "#!/bin/sh\nexit 1\n");
  fs.chmodSync(path.join(root, ".git", "hooks", "pre-commit"), 0o755);
  const res = await runPaseoControlAction(root, "answer", 1, "yes");
  assert.equal(res.ok, false);
  assert.equal(
    res.message,
    "Answer rolled back — the commit failed, so QUESTIONS.md is back at HEAD and the answer is discarded; question 1 is still open, redo it.",
  );
  assert.equal(
    fs.readFileSync(path.join(root, "QUESTIONS.md"), "utf8").trimEnd(),
    clean.trimEnd(),
    "the file rolled back to HEAD: the question stays open",
  );
});

/** A repo with a live team: orchestrator info naming this very process (pidAlive is trivially
 * true, nothing spawns) and a config whose enabled runners are exactly qa and plan — abort's
 * N is then 2, seeded here, not the default roster's count. */
async function liveRepo(): Promise<string> {
  const root = await repo();
  fs.mkdirSync(path.join(root, STATE_DIR, "state"), { recursive: true });
  fs.writeFileSync(
    orchestratorStatePath(root),
    JSON.stringify({ pid: process.pid, startedAt: Date.now(), roles: ["qa", "plan"] }),
  );
  const cfg = defaultConfig();
  for (const id of Object.keys(cfg.roles)) cfg.roles[id]!.enabled = false;
  cfg.roles["qa"] = { enabled: true };
  cfg.roles["plan"] = { enabled: true };
  fs.writeFileSync(configPath(root), JSON.stringify(cfg));
  return root;
}

test("abort drops one marker per enabled runner and answers requestAbortAll's own sentence", async () => {
  const root = await liveRepo();
  const res = await runPaseoControlAction(root, "abort", null, null);
  assert.equal(res.ok, true);
  assert.equal(res.message, "abort requested for 2 roles — the running team applies each within ~2s");
  assert.ok(fs.existsSync(abortRequestPath(root, "qa")), "qa's abort marker stands");
  assert.ok(fs.existsSync(abortRequestPath(root, "plan")), "plan's abort marker stands");
});

test("abort with no team running answers ok: false with NO_HARNESS_ERROR", async () => {
  const root = await repo();
  const res = await runPaseoControlAction(root, "abort", null, null);
  assert.equal(res.ok, false);
  assert.equal(res.message, NO_HARNESS_ERROR);
});

test("abort over a team with no enabled roles answers ok: false with the no-roles sentence", async () => {
  const root = await liveRepo();
  const cfg = defaultConfig();
  for (const id of Object.keys(cfg.roles)) cfg.roles[id]!.enabled = false;
  fs.writeFileSync(configPath(root), JSON.stringify(cfg));
  const res = await runPaseoControlAction(root, "abort", null, null);
  assert.equal(res.ok, false);
  assert.equal(res.message, "no roles are enabled to abort");
});
