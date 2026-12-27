/** Tests for src/scheduling/claims.ts — work-instance claims (plans/parallel-work-instances.md
 * "Claims", part 4/7): the pure assignment/release policies, the staged-move detection, and the
 * assignment note. The orchestrator integration is covered in orchestrator-scheduling.test.ts. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  CLAIM_IDLE_MAX_MS,
  assignNext,
  claimReleaseReason,
  dropWithdrawnWork,
  heldKeys,
  listedKeys,
  movedOutEntries,
  planBacklogFull,
  planBacklogTarget,
  stagedMovedEntries,
  workReserveCount,
  withdrawnWorkWarning,
  type ClaimRunner,
} from "../src/scheduling/claims.js";
import { defaultConfig } from "../src/config/config.js";
import { freshRunnerState } from "../src/runner/runner-state.js";
import type { RunnerState } from "../src/runner/runner-state-types.js";
import { buildAssignmentNote } from "../src/prompt/gate-notes.js";
import { refreshPendingPlans } from "../src/backlog/backlog-pending.js";
import { makeRepo, commitIn, headSha, sh } from "./fixtures/repo-fixtures.js";
import { eligibleEntries } from "../src/backlog/backlog-eligibility.js";
import { DEFAULT_INSTANCES } from "../src/roles/runner-ids.js";

const PLANNED = [
  "# Plans",
  "",
  "## Planned",
  "",
  "### Plan A (planned 2026-01-01 by operator)",
  "",
  "Body A.",
  "",
  "### Plan B (planned 2026-01-01 by operator)",
  "",
  "Body B.",
  "",
  "## Done",
  "",
].join("\n");

function state(claim?: RunnerState["claim"], overrides: Partial<RunnerState> = {}): RunnerState {
  return { ...freshRunnerState("feature-2"), ...(claim ? { claim } : {}), ...overrides };
}

function runner(role: string, s: RunnerState): ClaimRunner {
  return { role, state: s };
}

const claimA: RunnerState["claim"] = {
  file: "PLANS.md",
  key: "plan a",
  title: "Plan A (planned 2026-01-01 by operator)",
  at: 1000,
  source: "assigned",
};

test("assignNext takes the first free entry in file order", () => {
  const free = [
    { key: "a", title: "A", start: 1, end: 2 },
    { key: "b", title: "B", start: 3, end: 4 },
  ];
  assert.equal(assignNext(free)?.key, "a");
  assert.equal(assignNext([]), null);
});

test("heldKeys counts a claim still listed and eligible and drops the rest", () => {
  const runners = [
    runner("feature", state({ ...claimA })),
    runner("feature-2", state({ ...claimA, key: "gone", title: "Gone" })),
    runner("feature-3", state({ ...claimA, key: "held", title: "Held" })),
  ];
  const eligible = new Set(["plan a", "held"]);
  const listed = new Set(["plan a", "held", "gone"]);
  assert.deepEqual([...heldKeys(runners, eligible, listed)].sort(), ["held", "plan a"]);
});

test("claimReleaseReason releases left, ineligible, disabled-idle, paused-idle and stale-idle claims", () => {
  const ctx = {
    listedKeys: new Set(["plan a"]),
    eligibleKeys: new Set(["plan a"]),
    now: 1000,
    enabled: true,
    paused: false,
  };
  const held = runner("feature-2", state({ ...claimA }));
  assert.equal(claimReleaseReason(held, ctx), null);

  assert.equal(
    claimReleaseReason(runner("feature-2", state({ ...claimA })), {
      ...ctx,
      listedKeys: new Set<string>(),
      eligibleKeys: new Set<string>(),
    }),
    "left",
  );
  assert.equal(
    claimReleaseReason(runner("feature-2", state({ ...claimA })), {
      ...ctx,
      eligibleKeys: new Set<string>(),
    }),
    "ineligible",
  );
  assert.equal(claimReleaseReason(runner("feature-2", state({ ...claimA })), { ...ctx, enabled: false }), "disabled");
  assert.equal(claimReleaseReason(runner("feature-2", state({ ...claimA })), { ...ctx, paused: true }), "paused");
  // 25 h old and idle: stale.
  assert.equal(
    claimReleaseReason(runner("feature-2", state({ ...claimA })), { ...ctx, now: claimA.at + CLAIM_IDLE_MAX_MS + 1 }),
    "stale",
  );
});

test("an idle extra with a revision, a resume or a run in progress keeps its claim", () => {
  const ctx = {
    listedKeys: new Set(["plan a"]),
    eligibleKeys: new Set(["plan a"]),
    now: claimA.at + CLAIM_IDLE_MAX_MS + 1,
    enabled: false,
    paused: false,
  };
  assert.equal(claimReleaseReason(runner("feature-2", state({ ...claimA }, { revision: { sha: "x", round: 1, at: 1 } })), ctx), null);
  assert.equal(claimReleaseReason(runner("feature-2", state({ ...claimA }, { resumePending: true })), ctx), null);
  assert.equal(claimReleaseReason(runner("feature-2", state({ ...claimA }, { running: true })), ctx), null);
  const paused = { ...ctx, paused: true };
  assert.equal(claimReleaseReason(runner("feature-2", state({ ...claimA }, { revision: { sha: "x", round: 1, at: 1 } })), paused), null);
  assert.equal(claimReleaseReason(runner("feature-2", state({ ...claimA }, { resumePending: true })), paused), null);
  assert.equal(claimReleaseReason(runner("feature-2", state({ ...claimA }, { running: true })), paused), null);
});

test("a claim whose entry left is withdrawn while a resume or revision is owed, kept while its run runs, else left", () => {
  // 2026-11-01: the operator deleted feature-2's claimed "Subtract, part 3b/7" while its
  // interrupted run waited to resume. The release read `left` and the resume went ahead; the
  // entry leaving under owed work is a withdrawal, since a runner whose change waits in the merge
  // queue never runs and so never owes a resume or revision when its own merge lands.
  const gone = {
    listedKeys: new Set<string>(),
    eligibleKeys: new Set<string>(),
    now: 1000,
    enabled: true,
    paused: false,
  };
  const reason = (overrides: Partial<RunnerState>) =>
    claimReleaseReason(runner("feature-2", state({ ...claimA }, overrides)), gone);
  assert.equal(reason({ resumePending: true }), "withdrawn");
  assert.equal(reason({ revision: { sha: "x", round: 1, at: 1 } }), "withdrawn");
  // A run in flight keeps the claim: if a restart cuts it short, the next poll sees the owed
  // resume and withdraws it; if it stages, its queue entry records the claim for the merge.
  assert.equal(reason({ running: true }), null);
  assert.equal(reason({ running: true, resumePending: true }), null);
  // Idle with nothing owed: its change merged, or it waits in the queue (the merge drops it).
  assert.equal(reason({}), "left");
  // A resume that owns a re-queued user request worked that request; the claim was only kept.
  assert.equal(reason({ resumePending: true, resumePromptFile: "/q/1.md" }), "left");
});

test("dropWithdrawnWork clears the resume, its cause flags, the image reroute and the revision, and marks the entry", () => {
  const s = state({ ...claimA }, {
    resumePending: true,
    resumeCause: "image-reroute",
    resumeMissing: true,
    imageReroute: { tier: "strong", model: "m" },
    revision: { sha: "x", round: 1, at: 1 },
  });
  assert.deepEqual(dropWithdrawnWork(s, claimA!, true), { resume: true, revision: true });
  assert.equal(s.resumePending, false);
  assert.equal(s.resumeCause, undefined);
  assert.equal(s.resumeMissing, undefined);
  assert.equal(s.imageReroute, undefined);
  assert.equal(s.revision, undefined);
  // The marker the next fresh run reads to set aside committed or pinned work
  // (setAsideWithdrawnWork).
  assert.deepEqual(s.withdrawn, { file: "PLANS.md", key: "plan a", title: claimA!.title });
  assert.deepEqual(dropWithdrawnWork(state(), claimA!, true), { resume: false, revision: false });
  // A revision owed beside a user request's resume: the revision goes, the request's resume stays.
  const request = state({ ...claimA }, {
    resumePending: true,
    resumePromptFile: "/q/1.md",
    revision: { sha: "x", round: 1, at: 1 },
  });
  assert.deepEqual(dropWithdrawnWork(request, claimA!, true), { resume: false, revision: true });
  assert.equal(request.resumePending, true);
  assert.equal(request.resumePromptFile, "/q/1.md");
  // A revision whose rejected change names another entry stays, with the claim's resume dropped.
  const sibling = state({ ...claimA }, { resumePending: true, revision: { sha: "x", round: 1, at: 1 } });
  assert.deepEqual(dropWithdrawnWork(sibling, claimA!, false), { resume: true, revision: false });
  assert.equal(sibling.resumePending, false);
  assert.deepEqual(sibling.revision, { sha: "x", round: 1, at: 1 });
  assert.deepEqual(sibling.withdrawn, { file: "PLANS.md", key: "plan a", title: claimA!.title }, "the resume dropped is marked");
  // Without a resume, a sibling's revision alone drops nothing and sets no marker.
  const onlySibling = state({ ...claimA }, { revision: { sha: "x", round: 1, at: 1 } });
  assert.deepEqual(dropWithdrawnWork(onlySibling, claimA!, false), { resume: false, revision: false });
  assert.equal(onlySibling.withdrawn, undefined);
  assert.deepEqual(onlySibling.revision, { sha: "x", round: 1, at: 1 });
});

test("withdrawnWorkWarning names what was dropped, the stamp-free entry and its section", () => {
  assert.equal(
    withdrawnWorkWarning("Plan A (planned 2026-01-01 by operator)", "PLANS.md", { resume: true, revision: false }),
    'dropped the interrupted run on "Plan A": PLANS.md on main no longer lists it under ## Planned, so it will not resume or merge; the role takes its next entry',
  );
  assert.match(
    withdrawnWorkWarning("A bug (found 2026-01-01)", "BUGS.md", { resume: true, revision: true }),
    /^dropped the interrupted run and the rejected change's revision on "A bug": BUGS\.md on main no longer lists it under ## Open,/,
  );
});

test("movedOutEntries names the entries a staged change dropped from its section", () => {
  const head = PLANNED.replace(/### Plan B[\s\S]*?\n\n/, "").replace("## Done", "## Done\n\n### Plan B (planned 2026-01-01 by operator; done 2026-01-02 by feature)\n");
  const moved = movedOutEntries(PLANNED, head, "Planned");
  assert.deepEqual(moved.map((m) => m.key), ["plan b"]);
  assert.deepEqual(movedOutEntries(PLANNED, PLANNED, "Planned"), []);
});

test("listedKeys and stagedMovedEntries read a repo's Planned section", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), PLANNED);
  commitIn(repo, "plans");
  assert.deepEqual([...listedKeys(repo, "feature")].sort(), ["plan a", "plan b"]);
  // The working tree moves Plan B out of Planned (into Done).
  const head = PLANNED.replace("## Done", "## Done\n\n### Plan B (planned 2026-01-01 by operator; done 2026-01-02 by feature)\n").replace(/### Plan B[^\n]*\n\nBody B\.\n\n/, "");
  fs.writeFileSync(path.join(repo, "PLANS.md"), head);
  const moved = await stagedMovedEntries(repo, "main", "feature");
  assert.deepEqual(moved.map((m) => m.key), ["plan b"]);
  assert.equal(moved[0]!.file, "PLANS.md");
  assert.match(moved[0]!.title, /Plan B/);
});

test("listedKeys caches an unchanged PLANS.md and re-reads a changed one", (t) => {
  const repo = makeRepo();
  const plans = path.join(repo, "PLANS.md");
  fs.writeFileSync(plans, PLANNED);
  assert.deepEqual([...listedKeys(repo, "feature")].sort(), ["plan a", "plan b"]);

  // Cache hit: the file's stat is unchanged, so a repeat poll must serve the cached ranges
  // without re-reading the whole file. Count only this file's reads.
  const original = fs.readFileSync.bind(fs);
  let reads = 0;
  t.mock.method(fs, "readFileSync", ((...args: unknown[]) => {
    if (args[0] === plans) reads++;
    return original(...(args as [string | URL, "utf8"]));
  }) as typeof fs.readFileSync);
  try {
    assert.deepEqual([...listedKeys(repo, "feature")].sort(), ["plan a", "plan b"]);
  } finally {
    t.mock.restoreAll();
  }
  assert.equal(reads, 0, "an unchanged backlog file must not be re-read");

  // A larger rewrite guarantees a new size (and mtime) even on a filesystem with coarse
  // clocks, so the stat-keyed cache must miss and the fresh walk must yield the new entry.
  fs.writeFileSync(plans, PLANNED.replace("### Plan A", "### Plan Zeta"));
  assert.deepEqual([...listedKeys(repo, "feature")].sort(), ["plan b", "plan zeta"]);
});

test("buildAssignmentNote names the entry, its range and the alternatives", () => {
  const note = buildAssignmentNote(
    { file: "PLANS.md", title: "Plan A", source: "assigned" },
    { start: 9, end: 20 },
  );
  assert.match(note, /<assigned-entry>/);
  assert.match(note, /"Plan A" \(PLANS\.md lines 9-20\)/);
  assert.match(note, /assigned you ONE backlog entry/);
  assert.match(note, /too large for one run/);
  assert.match(note, /Refused note/);
  // A staged claim reads as the change's own move, and a missing range still names the file.
  const staged = buildAssignmentNote({ file: "BUGS.md", title: "Bug X", source: "staged" });
  assert.match(staged, /Your change moved ONE backlog entry/);
  assert.match(staged, /"Bug X" \(BUGS\.md\)/);
  assert.doesNotMatch(note, /do not exist in your checkout/);
});

test("buildAssignmentNote lists the entry's missing paths, capped at 10", () => {
  const claim = { file: "PLANS.md", title: "Plan A", source: "assigned" as const };
  const range = { start: 9, end: 20 };
  const one = buildAssignmentNote(claim, range, ["src/gone.ts"]);
  assert.match(one, /do not exist in your checkout: `src\/gone\.ts`/);
  assert.match(one, /"Plan A" \(PLANS\.md lines 9-20\)/);
  assert.match(one, /Refused note/);
  const many = buildAssignmentNote(claim, range, Array.from({ length: 12 }, (_, i) => `src/p${i}.ts`));
  assert.match(many, /`src\/p9\.ts`, and 2 more\./);
  assert.doesNotMatch(many, /p10\.ts/);
});

test("workReserveCount withholds permits only while a claim role is idle with work", () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), PLANNED);
  const idle = runner("feature", state());
  const opts = { maxConcurrent: 6, enabled: new Set(["feature"]) };
  // One idle feature with two eligible entries: min(floor(6/3), 1) = 1.
  assert.equal(workReserveCount(repo, [idle], opts), 1);
  // Floor(cap/3) bounds the count.
  assert.equal(workReserveCount(repo, [idle], { ...opts, maxConcurrent: 3 }), 1);
  // A work role that is running has nothing to reserve for.
  assert.equal(
    workReserveCount(repo, [runner("feature", state(undefined, { running: true }))], opts),
    0,
  );
  // A disabled role reserves nothing.
  assert.equal(workReserveCount(repo, [idle], { ...opts, enabled: new Set() }), 0);
});

test("workReserveCount caps at a third of maxConcurrent and counts claim holders", () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), PLANNED);
  const opts = {
    maxConcurrent: 6,
    enabled: new Set(["feature", "feature-2"]),
  };
  // Two idle instances and two eligible entries: both reserve, capped at floor(6/3) = 2.
  assert.equal(workReserveCount(repo, [runner("feature", state()), runner("feature-2", state())], opts), 2);
  // One eligible entry, held by one instance: the holder counts, the sibling with no free
  // entry does not.
  const oneEntry = PLANNED.replace(/### Plan B[\s\S]*?\n\nBody B\.\n\n/, "");
  const repo2 = makeRepo();
  fs.writeFileSync(path.join(repo2, "PLANS.md"), oneEntry);
  assert.equal(
    workReserveCount(repo2, [runner("feature", state()), runner("feature-2", state({ ...claimA }))], opts),
    1,
  );
});

test("planBacklogFull: eligible plans reach the target and no plan is marked", () => {
  const plans = (...entries: string[]) => {
    const repo = makeRepo();
    fs.writeFileSync(
      path.join(repo, "PLANS.md"),
      `# Plans\n\n## Planned\n\n${entries.join("\n")}\n## Done\n\n_None yet._\n`,
    );
    return repo;
  };
  const cfg = defaultConfig();
  // The stop count is the config's own: planBacklogTarget is DEFAULT_INSTANCES + 1, so these
  // fixtures build exactly the target's worth of eligible entries plus the one marked entry
  // under test, instead of a hard-coded two.
  const target = planBacklogTarget(cfg);
  assert.equal(target, DEFAULT_INSTANCES + 1, "the default target feeds every instance plus one");
  const entry = (title: string, note = "") => `### ${title} (planned 2026-01-01 by plan)\n${note}\nBody.\n`;
  const free = (n: number) => Array.from({ length: n }, (_, i) => entry(`free ${i + 1}`));
  assert.equal(planBacklogFull(plans(...free(target)), cfg), true, "the target's worth of eligible plans stops the plan role");
  assert.equal(planBacklogFull(plans(...free(target - 1)), cfg), false, "one short of the target keeps it running");
  assert.equal(
    planBacklogFull(plans(...free(target), entry("C", "**Needs review 2026-01-02 by feature: too large for one run**\n")), cfg),
    false,
    "a needs-review mark keeps the plan role running",
  );
  assert.equal(
    planBacklogFull(plans(...free(target - 1), entry("B", "**Refused 2026-01-02 by feature: no**\n")), cfg),
    false,
    "a refused plan does not count",
  );
  assert.equal(
    planBacklogFull(
      plans(
        ...free(target - 1),
        entry("B", "**Needs review 2026-01-02 by feature: too large for one run (held 3)**\n"),
        entry("C"),
      ),
      cfg,
    ),
    false,
    "a Needs review mark keeps the plan role running",
  );
  assert.equal(
    planBacklogFull(
      plans(
        ...free(target - 1),
        entry("B, part 1/2: x", "**Refused 2026-01-02 by feature: no**\n"),
        `### B, part 2/2: x (planned 2026-01-01 by plan; requires part 1/2 landed)\nBody.\n`,
      ),
      cfg,
    ),
    false,
    "a plan blocked by a prerequisite does not count",
  );
});

test("planBacklogFull reads the projection, not main alone", async () => {
  const repo = makeRepo();
  sh(repo, "git", "config", "core.logAllRefUpdates", "true");
  const entry = (title: string) => `### ${title} (planned 2026-01-01 by plan)\nBody.\n`;
  const write = (entries: string[]): void => {
    fs.writeFileSync(path.join(repo, "PLANS.md"), `# Plans\n\n## Planned\n\n${entries.join("\n")}\n## Done\n\n_None yet._\n`);
    commitIn(repo, "plans");
  };
  // Pinned to one feature instance: this test is about WHERE the count is read (main plus the
  // projection), not about the shipped target, so it states its own two-entry target.
  const cfg = defaultConfig();
  cfg.roles.feature!.instances = 1;
  write([entry("A")]);
  await refreshPendingPlans(repo, "main");
  assert.equal(planBacklogFull(repo, cfg), false, "one eligible entry, target two");
  // A pin adds a second entry: the projection sees it even though main holds one.
  sh(repo, "git", "checkout", "--detach");
  write([entry("A"), entry("B")]);
  sh(repo, "git", "update-ref", "refs/tumwater/merge/feature", headSha(repo));
  sh(repo, "git", "checkout", "main");
  await refreshPendingPlans(repo, "main");
  assert.equal(planBacklogFull(repo, cfg), true, "the projection counts the pinned entry");
  assert.equal(eligibleEntries(repo, "feature").length, 1, "eligibleEntries still reads main");
});

test("workReserveCount counts only the places instances leaves free, not every idle runner id", () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), PLANNED);
  const ids = ["feature", "feature-2", "feature-3", "feature-4"];
  const opts = {
    maxConcurrent: 30,
    enabled: new Set(ids),
    queuedMergeRoles: new Set<string>(),
    instancesOf: () => 2,
  };
  const idle = ids.map((id) => runner(id, state()));
  assert.equal(workReserveCount(repo, idle, opts), 2, "four idle runner ids, two places");
  const oneRunning = [runner("feature", state(undefined, { running: true })), ...idle.slice(1)];
  assert.equal(workReserveCount(repo, oneRunning, opts), 1, "a running runner takes one of the two places");
});
