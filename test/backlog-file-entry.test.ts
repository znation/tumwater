/** Part 7's backlog-file core (src/backlog/backlog-file-entry.ts) on real temp checkouts: the
 * sequence the dashboard's POST /api/backlog-file ran inline, filed exactly as it filed — the
 * entry under the kind's section with the operator stamp, the file committed (or not — a temp
 * dir is not a repo, so `committed` reads false) and the owning role woken with the shared text
 * — and every check the dashboard answered 400 with returned as its problem sentence, verbatim
 * and before anything is written. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileBacklogEntry } from "../src/backlog/backlog-file-entry.js";
import { bugWakeText, planWakeText } from "../src/backlog/backlog-write.js";
import { DIRECTOR_PROMPT_MAX_CHARS } from "../src/inbox/inbox-submit.js";
import { tmpdir, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { queuedTexts } from "./helpers/queued-prompts.js";

function freshRoot(): string {
  const root = tmpdir();
  writeBacklogFile(root, "BUGS.md", [{ heading: "## Open" }, { heading: "## Fixed" }]);
  writeBacklogFile(root, "PLANS.md", [{ heading: "## Planned" }, { heading: "## Done" }]);
  return root;
}

test("the core files a bug under BUGS.md ## Open, commits and wakes bugfix as the dashboard did", async () => {
  const root = freshRoot();
  const outcome = await fileBacklogEntry(root, "bug", "  x  y ", undefined);
  assert.equal(outcome.status, "filed");
  if (outcome.status !== "filed") return;
  assert.equal(outcome.file, "BUGS.md");
  assert.equal(outcome.title, "x y");
  assert.match(outcome.stamp, /^reported by the user \d{4}-\d{2}-\d{2}$/);
  assert.equal(outcome.committed, false, "a temp dir is not on the base branch: the commit cannot land");
  assert.match(fs.readFileSync(path.join(root, "BUGS.md"), "utf8"),
    new RegExp(`### x y \\(reported by the user \\d{4}-\\d{2}-\\d{2}\\)`));
  assert.deepEqual(queuedTexts(root, "bugfix"), [bugWakeText("x y")]);
});

test("the core files a plan with the body normalized, commits and wakes feature", async () => {
  const root = freshRoot();
  const outcome = await fileBacklogEntry(root, "plan", "add z", "Goal.\r\n\r\n- a  \n- b\n\n");
  assert.equal(outcome.status, "filed");
  if (outcome.status !== "filed") return;
  assert.equal(outcome.file, "PLANS.md");
  assert.equal(outcome.title, "add z");
  assert.match(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"),
    /### add z \(reported by the user \d{4}-\d{2}-\d{2}\)\n\nGoal\.\n\n- a\n- b\n/);
  assert.deepEqual(queuedTexts(root, "feature"), [planWakeText("add z")]);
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
  const root = freshRoot();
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
