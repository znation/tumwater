/** Tests for src/runner/runner-outcome.ts's pendingForStageCheck — the filter between a repo's
 * pending plan changes and the staging check that judges the run's PLANS.md diff against them
 * (plans/duplicate-plans.md "Decision 3", pinned in runner-outcome.ts's doc): a pending change
 * whose pin the run's worktree HEAD already contains is dropped — the held commit the run builds
 * on, whose entries already appear in the head-over-base diff the duplicate finding reads, so
 * keeping it would flag the run's own held entries as duplicates of themselves — while a sibling
 * pin the HEAD does not contain stays, so re-planning a waiting sibling's entry is still caught.
 * isMergedInto counts equality as contained, so a revision standing on its own pin drops it too.
 * A git hiccup keeps the whole list, but gitTry never rejects, so that catch arm is unreachable
 * defense and these tests pin only the containment filter. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pendingForStageCheck } from "../src/runner/runner-outcome.js";
import { pendingPlanChanges, refreshPendingPlans } from "../src/backlog/backlog-pending.js";
import type { RunnerRunContext } from "../src/runner/runner-run.js";
import { commitIn, headSha, makeRepo, sh } from "./fixtures/repo-fixtures.js";

const PLANS = (entries: string[]): string =>
  `# Plans\n\n## Planned\n\n${entries.join("\n")}\n## Done\n\n_None yet._\n`;
const entry = (title: string): string => `### ${title} (planned 2026-01-01 by plan)\nBody.\n`;

/** A repo with a committed PLANS.md and two pins: `plan`'s — the run's own held tip — adds B,
 * `feature`'s — a sibling's — adds C. Each pin is made back on main, so neither is an ancestor
 * of the other. The marker keeps the seed commit unique per test (makeRepo shares one seed
 * SHA, and same-content pins would otherwise collide). */
function repoWithTwoPins(marker: string): { dir: string; ownSha: string; siblingSha: string } {
  const dir = makeRepo();
  fs.appendFileSync(path.join(dir, "seed.txt"), `\n${marker}\n`);
  sh(dir, "git", "add", "-A");
  sh(dir, "git", "commit", "-m", `seed ${marker}`);
  sh(dir, "git", "config", "core.logAllRefUpdates", "true");
  fs.writeFileSync(path.join(dir, "PLANS.md"), PLANS([entry("A")]));
  commitIn(dir, "plans");
  const pin = (role: string, add: string): string => {
    sh(dir, "git", "checkout", "--detach");
    fs.writeFileSync(path.join(dir, "PLANS.md"), PLANS([entry("A"), entry(add)]));
    commitIn(dir, `pin ${add}`);
    const sha = headSha(dir);
    sh(dir, "git", "update-ref", `refs/tumwater/merge/${role}`, sha);
    sh(dir, "git", "checkout", "main");
    return sha;
  };
  return { dir, ownSha: pin("plan", "B"), siblingSha: pin("feature", "C") };
}

// pendingForStageCheck reads only ctx.root (the pending snapshot) and wt (the HEAD to judge
// containment against), so a root-only cast is the whole fake it needs.
const ctxFor = (root: string): RunnerRunContext => ({ root } as unknown as RunnerRunContext);

test("the stage check's pending list drops the pin the worktree HEAD contains and keeps a sibling's", async () => {
  const { dir, ownSha, siblingSha } = repoWithTwoPins("drop-contained");
  await refreshPendingPlans(dir, "main");
  assert.equal(pendingPlanChanges(dir).length, 2, "both pins are pending before the filter");
  // The revision case: the worktree stands ON its own pin — equality counts as contained.
  sh(dir, "git", "checkout", "--detach", ownSha);
  const kept = await pendingForStageCheck(ctxFor(dir), dir);
  assert.deepEqual(kept.map((c) => c.role), ["feature"], "the run's own held tip is dropped, the sibling kept");
  assert.equal(kept[0]!.sha, siblingSha);
  assert.deepEqual(kept[0]!.added.map((e) => e.title), ["C (planned 2026-01-01 by plan)"]);
});

test("a pin the worktree HEAD contains as a proper ancestor is dropped too", async () => {
  const { dir, ownSha, siblingSha } = repoWithTwoPins("drop-ancestor");
  await refreshPendingPlans(dir, "main");
  // The run builds on the held commit: HEAD is ownSha plus one commit of its own.
  sh(dir, "git", "checkout", "--detach", ownSha);
  fs.writeFileSync(path.join(dir, "built.txt"), "on the held tip\n");
  commitIn(dir, "built on the held pin");
  const kept = await pendingForStageCheck(ctxFor(dir), dir);
  assert.deepEqual(kept.map((c) => c.role), ["feature"], "the built-on pin is dropped, the sibling kept");
  assert.equal(kept[0]!.sha, siblingSha);
});
