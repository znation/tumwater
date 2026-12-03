import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { makeRepo, sh } from "./fixtures/repo-fixtures.js";
import { releaseStaleRefusals, REFUSAL_HEAL_INTERVAL_MS } from "../src/backlog/backlog-self-heal.js";
import { backlogHolds } from "../src/backlog/backlog-eligibility.js";
import { patchFsMethod } from "./helpers/fs-faults.js";
import { newPollState, pollRefusalHeal } from "../src/orchestrator/orchestrator-poll.js";

// A refused plan whose own note names a part prerequisite that has since landed lifts itself;
// any other refusal waits for a person.

const PLANS = (planned: string[], done: string[]) =>
  `# Plans\n\n## Planned\n\n${planned.map((p) => `### ${p}\n\n**Refused 2026-12-01 by feature: prerequisite part 1/2 has not landed**\n`).join("\n")}\n\n## Done\n\n${done.map((d) => `### ${d}\n`).join("\n")}`;

test("a stale refusal lifts; the entry's Refused line is gone and the holds read eligible", async () => {
  const repo = makeRepo();
  const file = path.join(repo, "PLANS.md");
  fs.writeFileSync(
    file,
    PLANS(
      ["Garden, part 2/2: Hierarchical Light (planned 2026-12-01 by the plan role; requires Garden part 1/2 landed)"],
      ["Garden, part 1/2: Soil (planned 2026-11-30 by the plan role) — done 2026-12-01 by the feature role"],
    ),
  );
  const released = await releaseStaleRefusals(repo);
  assert.deepEqual(released.map((r) => [r.file, r.title]), [
    ["PLANS.md", "Garden, part 2/2: Hierarchical Light (planned 2026-12-01 by the plan role; requires Garden part 1/2 landed)"],
  ]);
  const after = fs.readFileSync(file, "utf8");
  assert.equal(after.includes("**Refused"), false);
  assert.match(after, /Garden, part 2\/2/);
  assert.equal(backlogHolds(repo).plans[0], null);
});

test("a stale refusal stays when its prerequisite is still planned or retired", async () => {
  const repo = makeRepo();
  const file = path.join(repo, "PLANS.md");
  const planned = [
    "Garden, part 2/2: Hierarchical Light (planned 2026-12-01 by the plan role; requires Garden part 1/2 landed)",
    "Garden, part 1/2: Soil (planned 2026-11-30 by the plan role)",
  ];
  fs.writeFileSync(file, PLANS(planned, []));
  assert.deepEqual(await releaseStaleRefusals(repo), []);
  const before = fs.readFileSync(file, "utf8");
  const still = await releaseStaleRefusals(repo);
  assert.deepEqual(still, []);
  assert.equal(fs.readFileSync(file, "utf8"), before, "byte-identical");

  const retired = makeRepo();
  const retiredFile = path.join(retired, "PLANS.md");
  const retiredPlanned = ["Garden, part 2/2: Hierarchical Light (planned 2026-12-01 by the plan role; requires Garden part 1/2 landed)"];
  fs.writeFileSync(
    retiredFile,
    PLANS(retiredPlanned, ["Garden, part 1/2: Soil (planned 2026-11-30 by the plan role, retired 2026-12-01)"]),
  );
  assert.deepEqual(await releaseStaleRefusals(retired), []);
  assert.equal(fs.readFileSync(retiredFile, "utf8"), PLANS(retiredPlanned, ["Garden, part 1/2: Soil (planned 2026-11-30 by the plan role, retired 2026-12-01)"]));
});

test("a refusal whose note names no prerequisite is left even when the heading clause is satisfied", async () => {
  const repo = makeRepo();
  const file = path.join(repo, "PLANS.md");
  const input = `# Plans\n\n## Planned\n\n### Garden, part 2/2: Hierarchical Light (planned 2026-12-01 by the plan role; requires Garden part 1/2 landed)\n\n**Refused 2026-12-01 by feature: too large for one run**\n\n## Done\n\n### Garden, part 1/2: Soil (planned 2026-11-30 by the plan role) — done 2026-12-01 by the feature role\n`;
  fs.writeFileSync(file, input);
  assert.deepEqual(await releaseStaleRefusals(repo), []);
  assert.equal(fs.readFileSync(file, "utf8"), input);
});

test("a BUGS.md open entry with the same shape releases; one naming no prerequisite stays", async () => {
  const repo = makeRepo();
  const file = path.join(repo, "BUGS.md");
  const input = `# Bugs\n\n## Open\n\n### Garden, part 2/2: Leak (reported 2026-12-01 by the qa role; requires Garden part 1/2 landed)\n\n**Refused 2026-12-01 by feature: prerequisite part 1/2 has not landed**\n\n## Fixed\n\n### Garden, part 1/2: Soil (reported 2026-11-30 by the qa role) — fixed 2026-12-01 by the bugfix role\n`;
  fs.writeFileSync(file, input);
  fs.writeFileSync(path.join(repo, "PLANS.md"), `# Plans\n\n## Planned\n\n## Done\n\n### Garden, part 1/2: Soil (planned 2026-11-30 by the plan role) — done 2026-12-01 by the feature role\n`);
  const released = await releaseStaleRefusals(repo);
  assert.deepEqual(released.map((r) => [r.file, r.title]), [["BUGS.md", "Garden, part 2/2: Leak (reported 2026-12-01 by the qa role; requires Garden part 1/2 landed)"]]);
  assert.equal(fs.readFileSync(file, "utf8").includes("**Refused"), false);

  const noPrereq = makeRepo();
  const noPrereqFile = path.join(noPrereq, "BUGS.md");
  const input2 = `# Bugs\n\n## Open\n\n### Garden, part 2/2: Leak (reported 2026-12-01 by the qa role; requires Garden part 1/2 landed)\n\n**Refused 2026-12-01 by feature: too large for one run**\n\n## Fixed\n\n### Garden, part 1/2: Soil (reported 2026-11-30 by the qa role) — fixed 2026-12-01 by the bugfix role\n`;
  fs.writeFileSync(noPrereqFile, input2);
  fs.writeFileSync(path.join(noPrereq, "PLANS.md"), `# Plans\n\n## Planned\n\n## Done\n\n### Garden, part 1/2: Soil (planned 2026-11-30 by the plan role) — done 2026-12-01 by the feature role\n`);
  assert.deepEqual(await releaseStaleRefusals(noPrereq), []);
  assert.equal(fs.readFileSync(noPrereqFile, "utf8"), input2);
});

test("the release lands as one commit on main and leaves the checkout clean", async () => {
  const repo = makeRepo();
  const file = path.join(repo, "PLANS.md");
  const planned = ["Garden, part 2/2: Hierarchical Light (planned 2026-12-01 by the plan role; requires Garden part 1/2 landed)"];
  const done = ["Garden, part 1/2: Soil (planned 2026-11-30 by the plan role) — done 2026-12-01 by the feature role"];
  fs.writeFileSync(file, PLANS(planned, done));
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "seed plans");
  const released = await releaseStaleRefusals(repo);
  assert.equal(released.length, 1);
  assert.equal(sh(repo, "git", "status", "--porcelain"), "", "checkout clean");
  assert.match(sh(repo, "git", "log", "-1", "--format=%s"), /Release stale refusals/);
  assert.deepEqual(sh(repo, "git", "show", "--name-only", "--format=", "HEAD").split("\n").filter(Boolean), ["PLANS.md"]);
});

test("a repo that cannot commit still writes the lift and returns it", async () => {
  const repo = makeRepo();
  const file = path.join(repo, "PLANS.md");
  const planned = ["Garden, part 2/2: Hierarchical Light (planned 2026-12-01 by the plan role; requires Garden part 1/2 landed)"];
  const done = ["Garden, part 1/2: Soil (planned 2026-11-30 by the plan role) — done 2026-12-01 by the feature role"];
  fs.writeFileSync(file, PLANS(planned, done));
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "seed plans");
  sh(repo, "git", "checkout", "-b", "off-branch");
  const released = await releaseStaleRefusals(repo);
  assert.equal(released.length, 1);
  assert.equal(fs.readFileSync(file, "utf8").includes("**Refused"), false);
});

test("pollRefusalHeal heals once, stamps, skips within the interval, heals past it", async () => {
  const repo = makeRepo();
  const calls: number[] = [];
  const heal = async (_root: string) => { calls.push(1); return []; };
  const state = newPollState();
  assert.equal(state.lastRefusalHealAt, 0);
  await pollRefusalHeal(repo, state, heal);
  assert.equal(calls.length, 1);
  assert.equal(state.lastRefusalHealAt > 0, true);
  await pollRefusalHeal(repo, state, heal);
  assert.equal(calls.length, 1);
  state.lastRefusalHealAt -= 2 * REFUSAL_HEAL_INTERVAL_MS;
  await pollRefusalHeal(repo, state, heal);
  assert.equal(calls.length, 2);
});

test("the self-heal module exports the interval", () => {
  assert.equal(REFUSAL_HEAL_INTERVAL_MS, 5 * 60 * 1000);
});

test("a kill during the restore write leaves the file consistent, not torn", async () => {
  const repo = makeRepo();
  const file = path.join(repo, "PLANS.md");
  const planned = ["Garden, part 2/2: Hierarchical Light (planned 2026-12-01 by the plan role; requires Garden part 1/2 landed)"];
  const done = ["Garden, part 1/2: Soil (planned 2026-11-30 by the plan role) — done 2026-12-01 by the feature role"];
  fs.writeFileSync(file, PLANS(planned, done));
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "seed plans");
  // A failing pre-commit hook forces the commit to fail so the restore path runs.
  fs.mkdirSync(path.join(repo, ".git", "hooks"), { recursive: true });
  fs.writeFileSync(path.join(repo, ".git", "hooks", "pre-commit"), "#!/bin/sh\nexit 1\n");
  fs.chmodSync(path.join(repo, ".git", "hooks", "pre-commit"), 0o755);
  const committed = fs.readFileSync(file, "utf8");
  let writes = 0;
  const undo = patchFsMethod("writeFileSync", (orig) => (p, ...rest) => {
    if (typeof p === "string" && p.startsWith(file)) {
      writes += 1;
      if (writes === 2) {
        // The second write is the restore: simulate the process dying after it has written a
        // prefix of the rolled-back bytes and before it returns.
        if (typeof rest[0] === "string") orig(p, rest[0].slice(0, 10));
        throw new Error("killed mid-restore");
      }
    }
    return orig(p, ...rest);
  });
  try {
    const released = await releaseStaleRefusals(repo);
    assert.equal(released.length, 1);
  } finally {
    undo();
  }
  const after = fs.readFileSync(file, "utf8");
  assert.equal(after, committed, "the killed restore leaves the file at its committed state — no torn bytes");
  assert.ok(!fs.readdirSync(repo).some((n) => n.includes(".tmp-")), "no tmp remnant left behind");
});
