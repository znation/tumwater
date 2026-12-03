/** settleQuarantine / startQuarantineHousekeeping (src/baseline/main-watch-quarantine.ts): the
 * quarantine housekeeping's warning paths — release, filing, quiet-wait close — and their once-
 * per-reason dedup keys, which the watch leaves to this one module. The unit tests of the
 * pieces (known-flakes, backlog-bug-waits, backlog-file-bugs) cover the mechanics; the watch's
 * poll idiom never reaches the warn / dedup arms, so they were unasserted. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { settleQuarantine, startQuarantineHousekeeping } from "../src/baseline/main-watch-quarantine.js";
import { newMainWatchState } from "../src/baseline/main-watch-state.js";
import { loadQuarantine, markQuarantineFiled, quarantineTests } from "../src/review/known-flakes.js";
import { warningMessages } from "./fixtures/log-fixtures.js";
import { makeRepo, seedCommit, sh } from "./fixtures/repo-fixtures.js";

/** A BUGS.md with one quarantine entry for `test`, its body ending with `notes`. */
function bugsWith(test: string, notes: string): string {
  return (
    `# Bugs\n\n## Open\n\n### \`${test}\` failed, then passed on the same tree (quarantined by tumwater 2026-10-24)\n\n` +
    `The check failed on this test and then passed on a re-run of the same tree.\n\n` +
    `**Progress 2026-10-24 by bugfix:** not reproduced.\n\n${notes}\n\n` +
    `### Another bug (found by qa 2026-11-01)\n\nStill open.\n\n## Fixed\n`
  );
}

/** A repo whose BUGS.md is `bugs`, committed, with `.tumwater/` (the locks' and quarantine's
 * parent) kept out of git status. */
function repoWithBugs(bugs: string): string {
  const root = makeRepo();
  seedCommit(root, "BUGS.md", bugs, "seed bugs");
  fs.mkdirSync(path.join(root, ".tumwater"), { recursive: true });
  fs.mkdirSync(path.join(root, ".git", "info"), { recursive: true });
  fs.appendFileSync(path.join(root, ".git", "info", "exclude"), ".tumwater/\n");
  return root;
}

const DAYS_AGO = "2026-01-01";

test("a releasable quarantine warns once and is released", async () => {
  const root = repoWithBugs(
    "# Bugs\n\n## Open\n\n### Another bug (found by qa 2026-11-01)\n\nStill open.\n\n## Fixed\n\n### `flaky one` failed, then passed on the same tree (quarantined by tumwater 2026-10-24) — fixed 2026-11-05 by bugfix\n\nOld.\n",
  );
  quarantineTests(root, ["flaky one"], "boom");
  const heading = "`flaky one` failed, then passed on the same tree (quarantined by tumwater 2026-10-24)";
  markQuarantineFiled(root, new Map([["flaky one", heading]]));
  const state = newMainWatchState();
  await settleQuarantine(root, state);
  const warnings = warningMessages(root);
  assert.ok(warnings.some((m) => m.includes("quarantine released flaky one")), warnings.join("|"));
  assert.equal(loadQuarantine(root).length, 0);
});

test("a filing the primary checkout cannot take warns once per reason and is retried on a later poll", async () => {
  const root = repoWithBugs(bugsWith("flaky one", "**Progress 2026-10-24 by bugfix:** not reproduced."));
  quarantineTests(root, ["flaky one"], "boom");
  fs.appendFileSync(path.join(root, "BUGS.md"), "\n");
  const state = newMainWatchState();
  await settleQuarantine(root, state);
  const after = warningMessages(root);
  assert.equal(after.filter((m) => m.includes("quarantined flaky tests are not filed in BUGS.md yet")).length, 1, after.join("|"));
  assert.equal(state.lastFilingWarning, "BUGS.md has uncommitted changes");
  assert.equal(loadQuarantine(root)[0]?.bug, "", "the filing was not recorded");
  const commits = Number(sh(root, "git", "rev-list", "--count", "HEAD"));
  await settleQuarantine(root, state);
  const twice = warningMessages(root);
  assert.equal(twice.filter((m) => m.includes("quarantined flaky tests are not filed in BUGS.md yet")).length, 1, "the same reason is not re-warned");
  assert.equal(Number(sh(root, "git", "rev-list", "--count", "HEAD")), commits, "no commit was made");
  sh(root, "git", "checkout", "-q", "--detach");
  await settleQuarantine(root, state);
  const newReason = warningMessages(root).filter((m) => m.includes("quarantined flaky tests are not filed in BUGS.md yet"));
  assert.equal(newReason.length, 2, "a new reason warns again");
  assert.notEqual(state.lastFilingWarning, "BUGS.md has uncommitted changes");
  await settleQuarantine(root, state);
  assert.equal(warningMessages(root).filter((m) => m.includes("quarantined flaky tests are not filed in BUGS.md yet")).length, 2, "the new reason is not re-warned");
});

test("a quiet-wait close the primary checkout cannot take warns once per reason across polls", async () => {
  const root = repoWithBugs(bugsWith("flaky one", `**Needs review ${DAYS_AGO} by bugfix: the test now reports whether the fake pi's \`piRan\` marker exists.**`));
  fs.appendFileSync(path.join(root, "BUGS.md"), "\n");
  const state = newMainWatchState();
  await settleQuarantine(root, state);
  assert.equal(state.lastCloseWarning, "BUGS.md has uncommitted changes");
  const after = warningMessages(root);
  assert.equal(after.filter((m) => m.includes("bugs whose bugfix wait went quiet are not closed yet")).length, 1, after.join("|"));
  const commits = Number(sh(root, "git", "rev-list", "--count", "HEAD"));
  await settleQuarantine(root, state);
  const twice = warningMessages(root);
  assert.equal(twice.filter((m) => m.includes("bugs whose bugfix wait went quiet are not closed yet")).length, 1, "the same reason is not re-warned");
  assert.equal(Number(sh(root, "git", "rev-list", "--count", "HEAD")), commits);
  sh(root, "git", "checkout", "-q", "--detach");
  await settleQuarantine(root, state);
  const newReason = warningMessages(root).filter((m) => m.includes("bugs whose bugfix wait went quiet are not closed yet"));
  assert.equal(newReason.length, 2, "a new reason warns again");
  assert.notEqual(state.lastCloseWarning, "BUGS.md has uncommitted changes");
  await settleQuarantine(root, state);
  assert.equal(warningMessages(root).filter((m) => m.includes("bugs whose bugfix wait went quiet are not closed yet")).length, 2, "the new reason is not re-warned");
});

test("a quiet-wait close that lands warns and clears the dedup key", async () => {
  const root = repoWithBugs(bugsWith("flaky one", `**Needs review ${DAYS_AGO} by bugfix: the test now reports whether the fake pi's \`piRan\` marker exists.**`));
  const state = newMainWatchState();
  state.lastCloseWarning = "some old reason";
  await settleQuarantine(root, state);
  const warnings = warningMessages(root);
  assert.ok(warnings.some((m) => m.includes("closed ") && m.includes("its bugfix wait saw no recurrence in 7 days")), warnings.join("|"));
  assert.equal(state.lastCloseWarning, "");
});

test("a new quarantined test is filed and marked filed on the next poll", async () => {
  const root = repoWithBugs(bugsWith("another", "**Progress 2026-10-24 by bugfix:** not reproduced."));
  quarantineTests(root, ["flaky one"], "boom");
  const state = newMainWatchState();
  state.lastFilingWarning = "some old reason";
  await settleQuarantine(root, state);
  const entry = loadQuarantine(root)[0];
  assert.ok(entry?.bug !== "" && entry !== undefined, "the filed test is recorded");
  assert.match(entry!.bug, /flaky one/);
  assert.equal(state.lastFilingWarning, "");
  const md = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  assert.match(md, /`flaky one` failed, then passed on the same tree/);
});

test("startQuarantineHousekeeping skips when held or already in flight", () => {
  const root = repoWithBugs(bugsWith("flaky one", "x"));
  const state = newMainWatchState();
  startQuarantineHousekeeping(root, state, true);
  assert.equal(state.housekeeping, null);
  const inFlight = Promise.resolve();
  state.housekeeping = inFlight;
  startQuarantineHousekeeping(root, state, false);
  assert.equal(state.housekeeping, inFlight);
});
