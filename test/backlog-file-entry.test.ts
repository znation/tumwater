/** Part 7's backlog-file core (src/backlog/backlog-file-entry.ts) on real temp checkouts: the
 * sequence the dashboard's POST /api/backlog-file ran inline, filed exactly as it filed — the
 * entry under the kind's section with the operator stamp, the file committed on the fixture
 * repo's base branch and the owning role woken with the shared text — the wake riding the
 * landed commit only, a rolled-back filing waking no role and leaving the file at HEAD — and
 * every check the dashboard answered 400 with returned as its problem sentence, verbatim
 * and before anything is written. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileBacklogEntry } from "../src/backlog/backlog-file-entry.js";
import { bugWakeText, planWakeText } from "../src/backlog/backlog-write.js";
import { DIRECTOR_PROMPT_MAX_CHARS } from "../src/inbox/inbox-submit.js";
import { initializedRepo, tmpdir, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { queuedTexts } from "./helpers/queued-prompts.js";
import { wakeRequestPath } from "../src/paths.js";

test("the core files a bug under BUGS.md ## Open, commits and wakes bugfix as the dashboard did", async () => {
  const root = await initializedRepo();
  const outcome = await fileBacklogEntry(root, "bug", "  x  y ", undefined);
  assert.equal(outcome.status, "filed");
  if (outcome.status !== "filed") return;
  assert.equal(outcome.file, "BUGS.md");
  assert.equal(outcome.title, "x y");
  assert.match(outcome.stamp, /^reported by the user \d{4}-\d{2}-\d{2}$/);
  assert.equal(outcome.committed, true, "the fixture repo's checkout is on its base branch, so the commit lands");
  assert.match(fs.readFileSync(path.join(root, "BUGS.md"), "utf8"),
    new RegExp(`### x y \\(reported by the user \\d{4}-\\d{2}-\\d{2}\\)`));
  assert.deepEqual(queuedTexts(root, "bugfix"), [bugWakeText("x y")]);
});

test("the core files a plan with the body normalized, commits and wakes feature", async () => {
  const root = await initializedRepo();
  const outcome = await fileBacklogEntry(root, "plan", "add z", "Goal.\r\n\r\n- a  \n- b\n\n");
  assert.equal(outcome.status, "filed");
  if (outcome.status !== "filed") return;
  assert.equal(outcome.file, "PLANS.md");
  assert.equal(outcome.title, "add z");
  assert.match(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"),
    /### add z \(reported by the user \d{4}-\d{2}-\d{2}\)\n\nGoal\.\n\n- a\n- b\n/);
  assert.deepEqual(queuedTexts(root, "feature"), [planWakeText("add z")]);
});

test("a rolled-back filing wakes no role and leaves the file at HEAD", async () => {
  const root = await initializedRepo();
  const clean = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  // A planted git-commit failure (a pre-commit hook that exits nonzero) after the write: the
  // failed commit rolls the file back, and the wake must not ride a discarded entry.
  fs.mkdirSync(path.join(root, ".git", "hooks"), { recursive: true });
  fs.writeFileSync(path.join(root, ".git", "hooks", "pre-commit"), "#!/bin/sh\nexit 1\n");
  fs.chmodSync(path.join(root, ".git", "hooks", "pre-commit"), 0o755);
  const outcome = await fileBacklogEntry(root, "bug", "rolled back", undefined);
  assert.equal(outcome.status, "filed");
  if (outcome.status !== "filed") return;
  assert.equal(outcome.committed, false);
  assert.equal(fs.readFileSync(path.join(root, "BUGS.md"), "utf8"), clean, "the file rolled back to HEAD");
  assert.deepEqual(queuedTexts(root, "bugfix"), []);
});

test("a wake write that fails after the commit lands keeps the filing and reports wakeFailure", async () => {
  const root = await initializedRepo();
  // The wake marker path holds a directory: the prompt is queued, then the wake's tmp+rename
  // onto the marker fails — the entry is already committed, so the core must report the wake
  // failure beside the filed entry instead of throwing the raw write error.
  fs.mkdirSync(wakeRequestPath(root), { recursive: true });
  try {
    const outcome = await fileBacklogEntry(root, "bug", "wake tail failure", undefined);
    assert.equal(outcome.status, "filed");
    if (outcome.status !== "filed") return;
    assert.equal(outcome.committed, true);
    assert.equal(typeof outcome.wakeFailure, "string");
    assert.match(outcome.wakeFailure ?? "", /EISDIR|ENOTDIR|directory/i);
    assert.match(fs.readFileSync(path.join(root, "BUGS.md"), "utf8"), /### wake tail failure \(reported by the user/);
    assert.deepEqual(queuedTexts(root, "bugfix"), [bugWakeText("wake tail failure")]);
  } finally {
    fs.rmSync(wakeRequestPath(root), { recursive: true, force: true });
  }
});

test("the core answers the write door's same-title refusal with the finding sentence, file untouched", async () => {
  const root = tmpdir();
  writeBacklogFile(root, "BUGS.md", [{ heading: "## Open" }, { heading: "## Fixed" }]);
  writeBacklogFile(root, "PLANS.md", [
    { heading: "## Planned", body: "### X (planned 2026-12-14 by the plan role)\n\nBody." },
    { heading: "## Done" },
  ]);
  const before = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  const outcome = await fileBacklogEntry(root, "plan", "X", undefined);
  assert.equal(outcome.status, "problem");
  if (outcome.status !== "problem") return;
  assert.match(outcome.problem, /PLANS\.md already holds/);
  assert.equal(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), before);
  assert.deepEqual(queuedTexts(root, "feature"), []);
});

test("each dashboard problem sentence comes back verbatim, in the handler's order, untouched on disk", async () => {
  const root = tmpdir();
  writeBacklogFile(root, "BUGS.md", [{ heading: "## Open" }, { heading: "## Fixed" }]);
  writeBacklogFile(root, "PLANS.md", [{ heading: "## Planned" }, { heading: "## Done" }]);
  const before = {
    bugs: fs.readFileSync(path.join(root, "BUGS.md"), "utf8"),
    plans: fs.readFileSync(path.join(root, "PLANS.md"), "utf8"),
  };
  const longTitle = "a".repeat(DIRECTOR_PROMPT_MAX_CHARS + 10);

  const cases: ["bug" | "plan", string, unknown, string | RegExp][] = [
    ["bug", "   ", undefined, "title required"],
    // the title check runs before the body's type check, as the handler did
    ["bug", "", 7, "title required"],
    ["plan", longTitle, undefined, /^the prompt is \d+ chars — shorten it to at most \d+: it rides into the .* run's prefill$/],
    ["bug", "x", 7, "body must be a string"],
    ["plan", "x", "### phantom", "the body may not contain a `## `/`### ` heading line outside a code fence"],
    ["plan", "x", "```\nunclosed", "the body leaves a code fence open"],
  ];
  for (const [kind, title, body, expected] of cases) {
    const outcome = await fileBacklogEntry(root, kind, title, body);
    assert.equal(outcome.status, "problem", JSON.stringify({ kind, title, body }).slice(0, 40));
    if (outcome.status !== "problem") continue;
    if (expected instanceof RegExp) assert.match(outcome.problem, expected);
    else assert.equal(outcome.problem, expected);
  }
  assert.equal(fs.readFileSync(path.join(root, "BUGS.md"), "utf8"), before.bugs);
  assert.equal(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), before.plans);
  assert.deepEqual(queuedTexts(root, "bugfix"), []);
  assert.deepEqual(queuedTexts(root, "feature"), []);
});
