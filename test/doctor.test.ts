import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { okOutcome } from "../src/doctor/doctor-outcome.js";
import { runDoctor, runDoctorCheck } from "../src/doctor/doctor.js";
import { DOCTOR_CHECK_NAMES } from "../src/doctor/doctor-check-names.js";
import type { ProcessProbe } from "../src/process/process-table.js";
import { renderDoctor, renderDoctorProblems, problemsOnly } from "../src/doctor/doctor-render.js";
import { helpTopic } from "../src/cli/cli-help.js";
import { initProject } from "../src/init/init.js";
import { gitOnlyBinDir, makeRepo, tmpdir, writeMalformedJson, writeConfig } from "./fixtures/repo-fixtures.js";
import { writeOrchestratorMarker } from "./fixtures/log-fixtures.js";
import { pathPrepend } from "./fakes/fake-commands.js";
import { assertFieldListDrift } from "./helpers/field-list-drift.js";
import { topicBraceLists } from "./helpers/help-brace-lists.js";
import { cli, cliWithEnv, CLI_COMPLETION_TIMEOUT_MS } from "./helpers/cli-harness.js";
import { diskHermeticRepo, fakeBins, hermeticHostBins, noProcesses, readyRepo } from "./fixtures/doctor-fixtures.js";
import { BYTES_PER_GB } from "../src/gates/disk-gates.js";

// Composition and CLI-wiring coverage for src/doctor/doctor.ts: runDoctor's fixed check order,
// header, verdict counting, and corrupt-config resilience, renderDoctor's rendering, and the
// `tumwater doctor` CLI contract pinned through main() (no readiness gate, --json payload, exit
// codes). The reap flags that act before the report live in doctor-reap.test.ts
// (--kill-orphans, --commit-backlog, --resync-install) and doctor-reap-refs.test.ts
// (--drop-broken-pins, --retire-leftovers), split off so each file fits the gate's 30 s budget.
// The individual checks' ok/fail/warn branches are unit-covered in test/doctor-checks.test.ts
// (it pins src/doctor/doctor-checks.ts, src/doctor/doctor-project-checks.ts,
// src/doctor/doctor-activity-checks.ts and
// src/doctor/doctor-contention-checks.ts), the model-readiness checks in
// test/doctor-model-checks.test.ts, the orphan check in test/doctor-orphans.test.ts, and the
// fixtures all three files share live in test/fixtures/doctor-fixtures.ts.

test("runDoctor composes the full report — fixed check order, not-running header, ready verdict", async () => {
  const root = readyRepo();
  // An npm check so the report's all-ok sweep below holds — a repo with neither a configured
  // check nor an npm script reads a project-check warn (the warn case has its own test).
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ scripts: { test: "node --test" } }));
  // A marked brief so the report's all-ok sweep below holds — no brief file reads a brief warn
  // (the warn case has its own test).
  fs.writeFileSync(
    path.join(root, "README.md"),
    `# p\n\n<!-- tumwater:prompt:start -->\nbrief\n<!-- tumwater:prompt:end -->\n`,
  );
  // A PRINCIPLES.md under the cap so the principles row reads ok like the rest (its warn
  // branch has its own test in doctor-checks.test.ts).
  fs.writeFileSync(path.join(root, "PRINCIPLES.md"), `# Principles\n- keep it simple\n`);
  fs.mkdirSync(path.join(root, "node_modules"));
  fs.mkdirSync(path.join(root, ".tumwater"), { recursive: true });
  fs.writeFileSync(path.join(root, ".tumwater", "keep.txt"), "x\n");
  const before = fs.readdirSync(path.join(root, ".tumwater")).sort();

  const report = await runDoctor(root, fakeBins("git", "pi"), noProcesses);
  assert.equal(report.header, "tumwater doctor — not running");
  assert.deepEqual(
    report.checks.map((c) => c.name),
    ["node", "node binary", "git binary", "repo", "init", "config key names", "brief", "principles", "bootstrap", "pause", "quiet hours", "budget", "provider waits", "maintenance allowance", "provider contention", "check contention", "repeated failures", "cut-off streaks", "self-check reverts", "main's check", "model check", "over-cap model", "fallback chain", "models for each tier", "image input", "claude auth", "claude api key", "claude version", "opencode version", "opencode", "backend binary", "claude transcripts", "pi extensions", "state dir", "event log", "empty files", "tracked-and-ignored", "notify", "merge lock", "workspaces", "clean blockers", "parallel instances", "salvage patches", "leftover role branches", "tumwater pins", "disk space", "check", "ci parity", "qa coverage", "role notes", "root install", "flaky checks", "post-merge churn", "claimed bugs", "validation gaps", "plans stuck in Planned", "backlog headings", "duplicate open bugs", "stray placeholders", "backlog archive", "refusals", "stalled entries", "plan dependencies", "stale questions", "duplicate open questions", "stale bugs", "stale plans", "held bugs", "regressed fixes", "stale merge-queue entries", "post-merge reviews", "main diff rules", "dropped post-merge reviews", "stale prompts", "uncommitted backlog", "update", "orphans", "macOS port leak"],
  );
  // funes is absent: the fake PATH has no funes. The feedback filing row is conditional
  // on `roles.feedback.enabled`, off by default; the remote CI row on a hosted-CI target
  // (a GitHub remote plus a workflow file, absent in the fixture); the github issues row on a
  // GitHub remote (absent in the fixture too); the seven codex rows on a codex seam, absent
  // here; and the thinking budget row on a local reasoning model in pi's models.json, which the
  // suite's empty pi dir lacks — so they are omitted too.
  assert.deepEqual(
    DOCTOR_CHECK_NAMES.filter(
      (n) =>
        n !== "funes" &&
        n !== "feedback filing" &&
        n !== "remote CI" &&
        n !== "github issues" &&
        n !== "codex version" &&
        n !== "codex login" &&
        n !== "codex home" &&
        n !== "codex models" &&
        n !== "codex account" &&
        n !== "codex leaks" &&
        n !== "codex sessions" &&
        n !== "codex write guard" &&
        n !== "thinking budget",
    ),
    report.checks.map((c) => c.name),
  );
  // The node check reflects the runtime running the suite, which is at or above the declared
  // floor in practice; assert it is never a failure rather than pinning CI's Node version.
  for (const c of report.checks)
    if (c.name !== "node") assert.equal(c.level, "ok", `${c.name}: ${c.detail}`);
  const nodeCheck = report.checks.find((c) => c.name === "node");
  assert.ok(nodeCheck, "the node check is part of the report");
  assert.notEqual(nodeCheck.level, "fail");
  assert.equal(report.verdict, "ready to run");

  // Read-only guarantee: a full doctor run changes nothing under .tumwater/.
  const after = fs.readdirSync(path.join(root, ".tumwater")).sort();
  assert.deepEqual(after, before);
});

test("runDoctor counts failures in the verdict — plural and singular", async () => {
  // No tumwater.json (init fails) plus an empty PATH (git and pi fail): three problems. The
  // disk sampler is injected (100 GB, the gate-polls tests' ample sample) so the host's real
  // free space cannot add a fourth — the config is absent by design, so the disk step would
  // fall back to the 10 GB default.
  const report = await runDoctor(makeRepo(), "", noProcesses, undefined, () => 100 * BYTES_PER_GB);
  assert.equal(report.verdict, "3 problems");
  assert.deepEqual(
    report.checks.filter((c) => c.level === "fail").map((c) => c.name),
    ["git binary", "init", "backend binary"],
  );

  // A ready repo whose PATH has git but no pi: exactly one problem (singular).
  const singular = await runDoctor(readyRepo(), fakeBins("git"), noProcesses, undefined, () => 100 * BYTES_PER_GB);
  assert.equal(singular.verdict, "1 problem");
});

test("runDoctor's header names the live orchestrator pid when the harness is running", async () => {
  const root = readyRepo();
  writeOrchestratorMarker(root, []);
  const report = await runDoctor(root, fakeBins("git", "pi"), noProcesses);
  assert.equal(report.header, `tumwater doctor — running (pid ${process.pid})`);
});

/** A ready repo whose orchestrator marker publishes `build` — the header's only input. */
function writeOrchestratorBuild(build: Record<string, unknown>): string {
  const root = readyRepo();
  writeOrchestratorMarker(root, [], { build });
  return root;
}

test("runDoctor's header carries the running build's sha, staleness, and restart block", async () => {
  // orchestrator.json's build field is what an operator reads to answer "why is doctor saying
  // STALE / restart blocked" — the header must surface all three states, not just the pid.
  const sha = "a".repeat(40);
  const writeInfo = (build: Record<string, unknown>) => writeOrchestratorBuild(build);

  // Fresh, un-stale build: just the sha.
  const fresh = await runDoctor(writeInfo({ sha, builtAt: Date.now() }), fakeBins("git", "pi"), noProcesses);
  assert.match(fresh.header, new RegExp(`running \\(pid ${process.pid}, version ${sha.slice(0, 8)}\\)`));
  assert.doesNotMatch(fresh.header, /update available|restart blocked/);

  // Stale build whose auto-restart is under way: STALE, no block note.
  const stale = await runDoctor(
    writeInfo({ sha, builtAt: Date.now(), stale: true, aheadCommits: 2 }),
    fakeBins("git", "pi"),
    noProcesses,
  );
  assert.match(stale.header, new RegExp(`version ${sha.slice(0, 8)} — update available\\)`));

  // Stale build whose auto-restart was REFUSED: the block reason is the operator's answer.
  const blocked = await runDoctor(
    writeInfo({ sha, builtAt: Date.now(), stale: true, aheadCommits: 3, restartBlocked: "main deadbeef is red" }),
    fakeBins("git", "pi"),
    noProcesses,
  );
  assert.match(blocked.header, new RegExp(`version ${sha.slice(0, 8)} — update available \\(restart blocked\\)`));
});

// Release version display part 2/3: an operator who installed a published release runs `tumwater
// doctor` and reads the version they installed, not a commit they cannot look up. The commit
// stays the answer for a checkout build (the self-hosted team), where it is the useful name.
test("runDoctor's header names a release build by its npm version, a checkout build by its sha", async () => {
  const release = await runDoctor(
    writeOrchestratorBuild({ sha: "a".repeat(40), builtAt: Date.now(), release: "0.8.1" }),
    fakeBins("git", "pi"),
    noProcesses,
  );
  assert.match(release.header, new RegExp(`running \\(pid ${process.pid}, version 0\\.8\\.1\\)`));
  assert.doesNotMatch(release.header, /version aaaaaaaa/, "the commit is not what a release install names");

  // A checkout build (no release) keeps naming itself by its commit, the useful name for the
  // self-hosted team.
  const checkout = await runDoctor(
    writeOrchestratorBuild({ sha: "a".repeat(40), builtAt: Date.now() }),
    fakeBins("git", "pi"),
    noProcesses,
  );
  assert.match(checkout.header, new RegExp(`running \\(pid ${process.pid}, version aaaaaaaa\\)`));
});

test("runDoctor survives a corrupt config and lets the init check report it", async () => {
  // loadConfig throwing must not take down the one command an operator runs to find out why
  // nothing works — doctor degrades to the init check's failure detail instead.
  const root = makeRepo();
  writeMalformedJson(path.join(root, "tumwater.json"));
  const report = await runDoctor(root, fakeBins("git", "pi"), noProcesses);
  assert.match(report.header, /not running/);
  const init = report.checks.find((c) => c.name === "init");
  assert.equal(init?.level, "fail");
  assert.ok(init && init.detail.length > 0, "the init check names the config problem");
});

test("renderDoctor prints one padded line per check between the header and the verdict", () => {
  const rendered = renderDoctor({
    header: "tumwater doctor — not running",
    checks: [
      { name: "git binary", level: "ok", detail: "/usr/bin/git" },
      { name: "merge lock", level: "warn", detail: "stale — will be broken on next merge" },
      { name: "repo", level: "fail", detail: "not a git repository (run `git init` first)" },
    ],
    routing: [],
    verdict: "1 problem",
  });
  assert.equal(
    rendered,
    [
      "tumwater doctor — not running",
      "ok    git binary   /usr/bin/git",
      "warn  merge lock   stale — will be broken on next merge",
      "fail  repo         not a git repository (run `git init` first)",
      "1 problem",
    ].join("\n"),
  );
});

test("renderDoctor widens the name column to the longest check name so details align", () => {
  const rendered = renderDoctor({
    header: "h",
    checks: [
      { name: "repo", level: "ok", detail: "D1" },
      { name: "backlog headings", level: "warn", detail: "D2" },
      { name: "update", level: "ok", detail: "D3" },
    ],
    routing: [],
    verdict: "v",
  });
  const lines = rendered.split("\n");
  const detailCol = lines[1]!.indexOf("D1");
  assert.equal(lines[2]!.indexOf("D2"), detailCol);
  assert.equal(lines[3]!.indexOf("D3"), detailCol);
  assert.ok(lines[1]!.startsWith("ok    repo"), `expected the short row to keep its historical shape, got ${JSON.stringify(lines[1])}`);
});

test("renderDoctor prints the routing table and runDoctor lists a fallback seam", async () => {
  // plans/provider-concurrency.md §9 part 1/4's routing table: runDoctor derives every seam
  // (including a fallback-only claude) from the one seamsInUse list, and renderDoctor shows it.
  const rendered = renderDoctor({
    header: "h",
    checks: [],
    routing: [{ label: "fallback:default", selector: "claude/claude-sonnet-5-5", backend: "claude" }],
    verdict: "v",
  });
  assert.match(rendered, /routing:/);
  assert.match(rendered, /fallback:default/);
  assert.match(rendered, /claude\/claude-sonnet-5-5/);
  assert.match(rendered, /\(claude\)/);

  const root = readyRepo();
  writeConfig(root, { model: "local/free-model", fallback: [{ backend: "claude", model: "claude-sonnet-5-5" }] });
  const report = await runDoctor(root, fakeBins("git", "pi"), noProcesses);
  assert.ok(
    report.routing.some((s) => s.label === "fallback:default" && s.backend === "claude"),
    `the routing table lists the fallback claude seam: ${JSON.stringify(report.routing)}`,
  );
});

test("runDoctor includes the build check and never fails the exit on a stale build", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "tumwater.json"), "{}");
  const report = await runDoctor(repo, fakeBins("git", "pi"), noProcesses);
  const build = report.checks.find((c) => c.name === "update");
  assert.ok(build, "the build check is part of the report");
  assert.notEqual(build.level, "fail");
});

test("runDoctor reports a phantom fix record as a warn that never fails the verdict", async () => {
  const root = readyRepo();
  fs.writeFileSync(
    path.join(root, "BUGS.md"),
    "# Bugs\n\n## Open\n\n## Fixed\n\n### A phantom (found by qa 2026-09-22, fixed 2026-09-22)\n\n**Fix:** `runScriptGroup` signals the tree.\n",
  );
  const report = await runDoctor(root, fakeBins("git", "pi"), noProcesses);
  const claims = report.checks.find((c) => c.name === "claimed bugs");
  assert.equal(claims?.level, "warn");
  assert.match(claims?.detail ?? "", /runScriptGroup/);
  assert.equal(report.verdict, "ready to run");
});

test("runDoctor composes a validation-gaps row that warns but never fails the verdict", async () => {
  const root = readyRepo();
  fs.writeFileSync(
    path.join(root, "BUGS.md"),
    "# Bugs\n\n## Open\n\n## Fixed\n\n### A typo (found by qa 2026-09-22, fixed 2026-09-22)\n\n**Symptom:** it broke.\n\n- **Validation gap:** no-reprod — could not reproduce it.\n",
  );
  const report = await runDoctor(root, fakeBins("git", "pi"), noProcesses);
  const gaps = report.checks.find((c) => c.name === "validation gaps");
  assert.ok(gaps, "the validation-gaps check is part of the report");
  assert.equal(gaps.level, "warn");
  assert.match(gaps.detail ?? "", /no-reprod/);
  assert.equal(report.verdict, "ready to run");
});

// --- doctor through the real CLI entry point: main()'s wiring the in-process pins above
// cannot see — doctor runs WITHOUT a readiness gate (it must report why the environment
// isn't ready, not refuse like status), renders the full report to stdout, rejects unknown
// arguments, and honors the exit-code contract that makes it scriptable: 0 when no check
// fails, 1 otherwise. Warnings never fail.

test("doctor runs outside a git repo — reports every problem instead of gating", async () => {
  // A bare directory with a PATH holding only git (no pi): every check's outcome is
  // deterministic, and the command must not refuse to run like status does. Without the
  // missing-gate regression this would print "not a git repository" to stderr and exit 1
  // without ever showing the other checks. The dir carries a config with both disk
  // thresholds off: the CLI child reads the host's real free space, and a hosted runner
  // under the 10 GB default floor would add a disk fail the fixture cannot control (CI's
  // ubuntu-26.04 image, 2026-10-22). The init check's fail case keeps its own coverage in
  // the runDoctor counts test above, which injects its disk sample.
  const binDir = gitOnlyBinDir();
  const dir = tmpdir();
  writeConfig(dir, { diskHoldGB: 0, diskReclaimGB: 0 });

  const r = await cliWithEnv(dir, { PATH: binDir }, ["doctor"]);
  assert.equal(r.code, 1, `expected exit 1 with failing checks:\n${r.stdout}\n${r.stderr}`);
  // The full report is printed — one line per check in fixed order, not the first error.
  assert.match(r.stdout, /tumwater doctor — not running/);
  assert.match(r.stdout, /ok\s+git binary/);
  assert.match(r.stdout, /fail\s+repo\s+not a git repository/);
  assert.match(r.stdout, /ok\s+init/);
  assert.match(r.stdout, /fail\s+backend binary\s+pi not found on PATH/);
  assert.match(r.stdout, /ok\s+state dir/);
  assert.match(r.stdout, /ok\s+merge lock/);
  assert.match(r.stdout, /ok\s+check\s+none declared yet/);
  // No ps on this PATH either: the orphan scan degrades to a warn instead of crashing doctor.
  assert.match(r.stdout, /warn\s+orphans\s+could not scan the process table/);
  // The verdict counts the fails (repo + pi) and nothing else.
  assert.match(r.stdout, /2 problems/);
});

test("doctor exits 0 on a ready repo; a stale merge lock warns without failing", async () => {
  const repo = await diskHermeticRepo("cli doctor test");

  // A stale merge lock (dead pid) is a warning: it self-heals on the next merge, so it must
  // not flip the exit code — scripts key off 0/1 for real problems only.
  const lockDir = path.join(repo, ".tumwater", "merge.lock");
  fs.mkdirSync(lockDir, { recursive: true });
  fs.writeFileSync(path.join(lockDir, "pid"), String(2_000_000_000)); // beyond any pid space

  // The orphan scan reads a fake table, not the host's: a real orphan anywhere on the machine
  // (a leaked test victim carrying a dead run's mark) would fail doctor's exit and with it
  // this suite, naming an unrelated commit as the cause (BUGS.md 2026-09-30). The marker file
  // pins the hermeticity below — a revert to the host probe fails here, not at the next leak.
  const psRan = path.join(tmpdir("doctor-ps-"), "ran");
  const topRan = `${psRan}-top`;
  const restore = pathPrepend(hermeticHostBins(psRan));
  try {
    const r = await cli(repo, "doctor");
    assert.equal(r.code, 0, `expected exit 0 on a ready repo:\n${r.stdout}\n${r.stderr}`);
    assert.match(r.stdout, /tumwater doctor — not running/);
    for (const line of [
      /ok\s+git binary/,
      /ok\s+repo\s+repo at \S+ — on branch main/,
      /ok\s+init/,
      /ok\s+backend binary/,
      /ok\s+state dir/,
      /warn\s+merge lock\s+stale — will be broken on next merge/,
      /ok\s+check\s+none declared yet/,
      // The real process-table scan: a fresh repo has no worktree, so no orphan either.
      /ok\s+orphans\s+none/,
    ]) {
      assert.match(r.stdout, line);
    }
    assert.match(r.stdout, /ready to run/);
    assert.ok(
      fs.existsSync(psRan),
      "the orphan scan never ran the fake ps — the CLI probe fell through to the host's real process table",
    );
    if (process.platform === "darwin")
      assert.ok(
        fs.existsSync(topRan),
        "the port check never ran the fake top — the CLI fell through to the host's live top sample",
      );
  } finally {
    restore();
  }
});

test("doctor --json prints the collector's own payload, matching the plain render", async () => {
  const repo = await diskHermeticRepo("cli doctor json");

  // Same hermetic PATH as the plain-render wiring test above: the orphan scan reads the fake
  // empty table (psRan marks that it ran), never the host's real one (BUGS.md 2026-09-30).
  const psRan = path.join(tmpdir("doctor-ps-"), "ran");
  const topRan = `${psRan}-top`;
  const restore = pathPrepend(hermeticHostBins(psRan));
  try {
    const plain = await cli(repo, "doctor");
    assert.equal(plain.code, 0, `expected exit 0:\n${plain.stdout}\n${plain.stderr}`);
    const json = await cli(repo, "doctor", "--json");
    assert.equal(json.code, 0, `expected exit 0:\n${json.stdout}\n${json.stderr}`);

    // The flag never emits prose: the whole stdout is one JSON.parse-able document carrying
    // the DoctorReport object itself — header, the checks array, and the verdict.
    const report = JSON.parse(json.stdout);
    assert.equal(typeof report.header, "string");
    assert.match(report.header, /tumwater doctor/);
    assert.equal(typeof report.verdict, "string");
    assert.ok(Array.isArray(report.checks) && report.checks.length > 0, "checks array missing");
    for (const c of report.checks) {
      assert.ok(["ok", "warn", "fail"].includes(c.level), `unexpected level: ${c.level}`);
      assert.equal(typeof c.name, "string");
      assert.equal(typeof c.detail, "string");
    }

    // The two forms cannot drift: the JSON tuples equal, in order, the check lines the
    // plain render prints for the same fixture — rendering the parsed payload must match
    // the plain run's prose byte-for-byte (header, every check line in order, verdict),
    // with say()'s final newline added. One detail is host-volatile between two back-to-back
    // invocations — the free-disk-space figure — so it is masked before the comparison; every
    // other byte must agree, the harness build stamp included: no test writes the running
    // checkout's dist/build-info.json any more (the gui-reload test used to swap it mid-suite;
    // BUGS.md 2026-09-29). The disk figure is read fresh by each `doctor` invocation, so on a
    // busy host the second run can see 0.1 GB less free than the first and the byte comparison
    // flakes without this mask. The mach-port count needs no mask: the fake `top` on the
    // hermetic PATH answers both invocations with the same canned sample, so the port line is
    // part of the byte comparison and can no longer time out under load in one run and not the
    // other (BUGS.md 2026-10-07).
    const maskVolatile = (text: string): string => text.replace(/\d+\.\d+ GB free/g, "<n> GB free");
    assert.equal(maskVolatile(renderDoctor(report) + "\n"), maskVolatile(plain.stdout));

    // The help topic derives from the same stanza and names the new flag.
    assert.match(helpTopic("doctor")!, /--json/);
    assert.ok(
      fs.existsSync(psRan),
      "the orphan scan never ran the fake ps — the CLI probe fell through to the host's real process table",
    );
    if (process.platform === "darwin")
      assert.ok(
        fs.existsSync(topRan),
        "the port check never ran the fake top — the CLI fell through to the host's live top sample",
      );
  } finally {
    restore();
  }
});

test("doctor --json keeps the exit-code contract: fail checks exit 1 with no prose", async () => {
  // The same broken-environment fixture the outside-a-git-repo test above uses: a bare
  // directory whose PATH holds only git, carrying the disk-off config so the CLI child's
  // disk row cannot read the host's real free space. The JSON form must exit 1 exactly
  // when the prose form does, and its checks must carry the failing levels a script keys off.
  const binDir = gitOnlyBinDir();
  const dir = tmpdir();
  writeConfig(dir, { diskHoldGB: 0, diskReclaimGB: 0 });

  const r = await cliWithEnv(dir, { PATH: binDir }, ["doctor", "--json"]);
  assert.equal(r.code, 1, `expected exit 1 with failing checks:\n${r.stdout}\n${r.stderr}`);
  const report = JSON.parse(r.stdout); // no prose around the document, even on failure
  assert.ok(report.checks.some((c: { level: string }) => c.level === "fail"));
  assert.ok(report.checks.some((c: { level: string }) => c.level === "warn"));
  assert.ok(!report.checks.some((c: { level: string }) => c.level !== c.level.toLowerCase()));
  assert.match(report.verdict, /2 problems/);
});

test("doctor rejects unknown arguments", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli doctor args");

  // --json is now the one accepted flag; --verbose is still unknown beside it, named by the
  // shared rejector the same way status names an unknown flag beside its own --json.
  const r = await cli(repo, "doctor", "--verbose");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /unknown argument: --verbose/);
});

test("doctor --list-checks prints every check name in report order without running a check", async () => {
  // A fresh empty directory — no git repo, no tumwater.json. The names-only listing runs no
  // check, so the no-ready-repo stance never comes up: exit 0, exactly the names once each,
  // in DOCTOR_CHECK_NAMES order, one per line, with no header, no verdict and no blank line.
  const dir = tmpdir();
  const text = await cli(dir, "doctor", "--list-checks");
  assert.equal(text.code, 0, `${text.stdout}\n${text.stderr}`);
  assert.equal(text.stderr, "");
  assert.equal(text.stdout, DOCTOR_CHECK_NAMES.map((n) => `${n}\n`).join(""));
  assert.match(text.stdout, /^node\n/);
  assert.match(text.stdout, /macOS port leak\n$/);

  // --json renders the same names in the same order as one parseable document.
  const json = await cli(dir, "doctor", "--list-checks", "--json");
  assert.equal(json.code, 0, `${json.stdout}\n${json.stderr}`);
  assert.equal(json.stderr, "");
  assert.deepEqual(JSON.parse(json.stdout), { checks: [...DOCTOR_CHECK_NAMES] });
});

test("doctor --list-checks refuses check names, rival flags, and its own repeat", async () => {
  const dir = tmpdir();
  const cases: Array<[string[], RegExp]> = [
    [["--list-checks", "orphans"], /tumwater doctor --list-checks takes no check names/],
    [["--list-checks", "--problems"], /tumwater doctor --list-checks takes no --problems/],
    [["--list-checks", "-f"], /tumwater doctor --list-checks takes no -f/],
    [["--list-checks", "--follow"], /tumwater doctor --list-checks takes no --follow/],
    [["--list-checks", "--kill-orphans"], /tumwater doctor --list-checks takes no --kill-orphans/],
    [["--list-checks", "--commit-backlog"], /tumwater doctor --list-checks takes no --commit-backlog/],
    [["--list-checks", "--resync-install"], /tumwater doctor --list-checks takes no --resync-install/],
    [["--list-checks", "--drop-broken-pins"], /tumwater doctor --list-checks takes no --drop-broken-pins/],
    [["--list-checks", "--retire-leftovers"], /tumwater doctor --list-checks takes no --retire-leftovers/],
    [["--list-checks", "--list-checks"], /--list-checks may only be given once/],
  ];
  for (const [args, expected] of cases) {
    const r = await cli(dir, "doctor", ...args);
    assert.equal(r.code, 1, `${args.join(" ")}: expected nonzero exit:\n${r.stdout}\n${r.stderr}`);
    assert.equal(r.stdout, "", `${args.join(" ")}: no check-name line may print`);
    assert.match(r.stderr, expected);
    assert.match(r.stderr, /--list-checks/);
  }
});

const problemsReport = (checks: Array<{ name: string; level: "ok" | "warn" | "fail"; detail: string }>) => ({
  header: "tumwater doctor — not running",
  checks,
  routing: [{ label: "director", selector: "m", backend: "pi" }],
  verdict: "2 problems",
});

test("renderDoctorProblems prints header, warn and fail rows, the hidden count, and the verdict", () => {
  const out = renderDoctorProblems(
    problemsReport([
      { name: "okone", level: "ok", detail: "fine" },
      { name: "warny", level: "warn", detail: "hmm" },
      { name: "oktwo", level: "ok", detail: "fine" },
      { name: "faily", level: "fail", detail: "bad" },
      { name: "okthree", level: "ok", detail: "fine" },
    ]),
  );
  const lines = out.split("\n");
  assert.equal(lines.length, 5);
  assert.match(lines[0]!, /^tumwater doctor/);
  assert.match(lines[1]!, /^warn\s+warny/);
  assert.match(lines[2]!, /^fail\s+faily/);
  assert.match(lines[3]!, /^3 ok checks hidden/);
  assert.equal(lines[4], "2 problems");
  assert.doesNotMatch(out, /routing:|okone|oktwo|okthree/);
});

test("renderDoctorProblems with only ok rows, and with none", () => {
  const ok = { name: "a", level: "ok" as const, detail: "x" };
  assert.deepEqual(renderDoctorProblems(problemsReport([ok])).split("\n"), [
    "tumwater doctor — not running",
    "1 ok check hidden — run tumwater doctor for the full report",
    "2 problems",
  ]);
  assert.equal(renderDoctorProblems(problemsReport([])).split("\n").length, 2);
});

test("problemsOnly keeps header, routing and verdict and drops only the ok checks", () => {
  const r = problemsReport([
    { name: "a", level: "ok", detail: "x" },
    { name: "b", level: "warn", detail: "y" },
  ]);
  assert.deepEqual(problemsOnly(r), { ...r, checks: [r.checks[1]] });
});

test("doctor --problems is accepted and wired — hides ok rows, JSON holds none, help lists it", async () => {
  const repo = await diskHermeticRepo("cli doctor problems");
  // The same hermetic PATH the plain-render wiring test above uses: a fake `pi` so the
  // backend-binary check passes on a host without one (CI), keeping the ready-repo exit-0
  // contract a property of the fixture rather than of the machine.
  const psRan = path.join(tmpdir("doctor-ps-"), "ran");
  const restore = pathPrepend(hermeticHostBins(psRan));
  try {
    const r = await cli(repo, "doctor", "--problems");
    assert.equal(r.code, 0, `${r.stdout}\n${r.stderr}`);
    assert.match(r.stdout, /ready to run/);
    assert.doesNotMatch(r.stdout, /^ok\s+git binary/m);
    const json = await cli(repo, "doctor", "--problems", "--json");
    const report = JSON.parse(json.stdout);
    assert.ok(!report.checks.some((c: { level: string }) => c.level === "ok"));
    assert.match(helpTopic("doctor") ?? "", /--problems/);
  } finally {
    restore();
  }
});

test("doctor --problems keeps the exit-code contract on a failing environment", async () => {
  const r = await cliWithEnv(tmpdir(), { PATH: gitOnlyBinDir() }, ["doctor", "--problems"]);
  assert.equal(r.code, 1, `${r.stdout}\n${r.stderr}`);
});

test("runDoctor with only runs just the named checks, in report order", async () => {
  const ready = await runDoctor(readyRepo(), fakeBins("git", "pi"), noProcesses, ["orphans", "repo"]);
  assert.deepEqual(ready.checks.map((c) => c.name), ["repo", "orphans"]);
  assert.equal(ready.verdict, "ready to run");

  const failing = await runDoctor(makeRepo(), "", noProcesses, ["git binary"]);
  assert.deepEqual(failing.checks.map((c) => [c.name, c.level]), [["git binary", "fail"]]);
  assert.equal(failing.verdict, "1 problem");

  // A skipped check is never evaluated: the orphan and port checks are the only readers.
  let listed = 0;
  let cwdsRead = 0;
  const counting: ProcessProbe = {
    async list() {
      listed++;
      return [];
    },
    async cwds() {
      cwdsRead++;
      return new Map();
    },
    runMarkers: async () => new Map(),
    launchServicesPorts: async () => 1_000,
  };
  await runDoctor(readyRepo(), fakeBins("git", "pi"), counting, ["node"]);
  assert.equal(listed, 0);
  assert.equal(cwdsRead, 0);
});

test("doctor <check>... runs the named checks and rejects an unknown name", async () => {
  const repo = await diskHermeticRepo("cli doctor check names");
  const one = await cli(repo, "doctor", "Orphans", "--json");
  assert.equal(one.code, 0, `${one.stdout}\n${one.stderr}`);
  assert.deepEqual(JSON.parse(one.stdout).checks.map((c: { name: string }) => c.name), ["orphans"]);

  // The questions-corner row resolves by name like any other: a single named run.
  const dup = await cli(repo, "doctor", "duplicate open questions", "--json");
  assert.equal(dup.code, 0, `${dup.stdout}\n${dup.stderr}`);
  assert.deepEqual(JSON.parse(dup.stdout).checks.map((c: { name: string }) => c.name), ["duplicate open questions"]);

  const two = await cli(repo, "doctor", "claude auth", "repo");
  assert.ok(two.stdout.indexOf("repo") < two.stdout.indexOf("claude auth"), two.stdout);
  assert.doesNotMatch(two.stdout, /orphans/);

  const typo = await cli(repo, "doctor", "orphan");
  assert.equal(typo.code, 1);
  assert.match(typo.stderr, /unknown check "orphan" — did you mean `orphans`\?/);
});

test("doctor runs the two backlog warn rows by name, and --grep placeholder alone", async () => {
  // A bare directory: no backlog files, so each row reads its no-file ok outcome — the named
  // runs must still execute exactly the named rows and exit 0 (warn-only rows never fail).
  const dir = tmpdir();
  const one = await cli(dir, "doctor", "duplicate open bugs", "--json");
  assert.equal(one.code, 0, `${one.stdout}\n${one.stderr}`);
  assert.deepEqual(JSON.parse(one.stdout).checks.map((c: { name: string }) => c.name), ["duplicate open bugs"]);

  const two = await cli(dir, "doctor", "stray placeholders", "--json");
  assert.equal(two.code, 0, `${two.stdout}\n${two.stderr}`);
  assert.deepEqual(JSON.parse(two.stdout).checks.map((c: { name: string }) => c.name), ["stray placeholders"]);

  // "placeholder" matches the one row name in DOCTOR_CHECK_NAMES, so the listing prints only it.
  const grep = await cli(dir, "doctor", "--list-checks", "--grep", "placeholder");
  assert.equal(grep.code, 0, `${grep.stdout}\n${grep.stderr}`);
  assert.equal(grep.stdout, "stray placeholders\n");
});

test("the run-to-completion CLI capture grants doctor a cold-start completion budget", () => {
  // Doctor defers its whole report until every check completes, so its run-to-completion
  // capture can see a long stdout-less stretch under full-suite load; a tight execFile timeout
  // killed the child mid-start and handed the test empty buffered stdout that JSON.parse/regex
  // read as a failure (BUGS.md 2026-10-26). The completion budget must be at least the streaming
  // capture's 60 s cold-CLI-start runway, so a slow-but-progressing doctor run cannot read as a
  // child that produced nothing.
  assert.ok(
    CLI_COMPLETION_TIMEOUT_MS >= 60_000,
    `completion budget ${CLI_COMPLETION_TIMEOUT_MS}ms is under the 60s cold-CLI-start runway`,
  );
});

test("runDoctorCheck turns a throwing or rejecting check into a fail row and passes other outcomes through", async () => {
  assert.deepEqual(
    await runDoctorCheck(() => {
      throw new Error("boom");
    }),
    { level: "fail", detail: "the check threw: boom" },
  );
  const late = await runDoctorCheck(async () => {
    throw new Error("late");
  });
  assert.equal(late?.detail, "the check threw: late");
  assert.equal(late?.level, "fail");
  assert.equal(await runDoctorCheck(() => null), null);
  assert.deepEqual(await runDoctorCheck(() => okOutcome("fine")), okOutcome("fine"));
});

test("doctor --grep prints only matching check names without running a check", async () => {
  const dir = tmpdir();
  const text = await cli(dir, "doctor", "--list-checks", "--grep", "codex");
  assert.equal(text.code, 0, `${text.stdout}\n${text.stderr}`);
  assert.equal(text.stdout, "codex version\ncodex login\ncodex home\ncodex models\ncodex account\ncodex leaks\ncodex sessions\ncodex write guard\n");

  const json = await cli(dir, "doctor", "--list-checks", "--grep", "CODEX", "--json");
  assert.equal(json.code, 0, `${json.stdout}\n${json.stderr}`);
  assert.deepEqual(JSON.parse(json.stdout), { checks: ["codex version", "codex login", "codex home", "codex models", "codex account", "codex leaks", "codex sessions", "codex write guard"] });

  const miss = await cli(dir, "doctor", "--list-checks", "--grep", "nonexistent");
  assert.equal(miss.code, 0, `${miss.stdout}\n${miss.stderr}`);
  assert.equal(miss.stdout, "no doctor check names match \"nonexistent\"\n");
});

test("doctor --grep treats a flag-shaped pattern as the pattern, not a mode", async () => {
  const dir = tmpdir();
  // --list-checks sits in --grep's value slot, so it is the pattern: the run path finds no
  // check name containing it and fails (it must not route into the listing mode).
  const r = await cli(dir, "doctor", "--grep", "--list-checks");
  assert.equal(r.code, 1, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stderr, /no doctor check names match/);
  assert.equal(r.stdout, "");
});

test("doctor --grep prints no-match line (exit 0) on --list-checks, fails a run (exit 1)", async () => {
  const dir = tmpdir();
  // The run path uses the full check pipeline; a grep miss must fail before any check runs.
  const miss = await cli(dir, "doctor", "--grep", "nonexistent-name-xyz");
  assert.equal(miss.code, 1, `${miss.stdout}\n${miss.stderr}`);
  assert.match(miss.stderr, /no doctor check names match/);
});

test("doctor --grep narrows a named-check run to the intersection", async () => {
  // Two names, one of which does not match the grep; the narrowed run must exit 1 (no checks)
  // before any check runs.
  const dir = tmpdir();
  const r = await cli(dir, "doctor", "node", "--grep", "git");
  assert.equal(r.code, 1, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stderr, /no doctor check names match/);
});

test("doctor --grep composes with check names", async () => {
  const dir = tmpdir();
  // The grep matches "git" only among check names; both named checks stay in the run, and the
  // git binary check is the only one that must report ok (no ready repo needed for it).
  const r = await cli(dir, "doctor", "git binary", "--grep", "git", "--json");
  assert.equal(r.code, 0, `${r.stdout}\n${r.stderr}`);
  const report = JSON.parse(r.stdout);
  assert.deepEqual(report.checks.map((c: { name: string }) => c.name), ["git binary"]);
});

test("doctor --grep is refused when it has no value or when it repeats", async () => {
  const dir = tmpdir();
  const missing = await cli(dir, "doctor", "--grep");
  assert.equal(missing.code, 1, `${missing.stdout}\n${missing.stderr}`);
  assert.match(missing.stderr, /--grep needs a pattern/);
  const repeat = await cli(dir, "doctor", "--grep", "git", "--grep", "node");
  assert.equal(repeat.code, 1, `${repeat.stdout}\n${repeat.stderr}`);
  assert.match(repeat.stderr, /--grep may only be given once/);
});

test("doctor help's two --json brace lists deepEqual the measured payloads' keys", async () => {
  // The keys-only family's drift check for doctor (the issues/config/operator-acks pattern):
  // the stanza's two brace lists — the report object and --list-checks' { checks } — parsed
  // with the family's annotation-aware parser and deepEqualed against hermetic runs'
  // payload keys in insertion order. A renamed slot, a sixth slot, or a new top-level key
  // added without the stanza amendment reddens this test, the drift message naming the list.
  const topic = helpTopic("doctor");
  assert.ok(topic, "the doctor help topic is missing");
  const lists = topicBraceLists(topic!, 2, "the doctor topic");
  const [reportList, listChecksList] = [lists[0]!, lists[1]!];

  // The hermetic PATH the --json render test above carries: the orphan scan reads the fake
  // empty table, never the host's real one, and the port check the canned `top` row.
  const repo = await diskHermeticRepo("cli doctor keys-only");
  const psRan = path.join(tmpdir("doctor-ps-"), "ran");
  const restore = pathPrepend(hermeticHostBins(psRan));
  try {
    // The base run: DoctorReport's four keys in interface order — routing included, the key
    // the stanza's prose never named before the brace list did. The five conditional slots
    // ride out of the list (the issues list's base-key filter): none was asked for, so the
    // payload carries none of them.
    const base = await cli(repo, "doctor", "--json");
    assert.equal(base.code, 0, `expected exit 0:\n${base.stdout}\n${base.stderr}`);
    const baseKeys = Object.keys(JSON.parse(base.stdout));
    assert.deepEqual(baseKeys, ["header", "checks", "routing", "verdict"]);
    assertFieldListDrift(
      "doctor help's report-object list",
      "a base `doctor --json` run's payload keys",
      reportList.keys.filter((key) => !reportList.conditional.includes(key)),
      baseKeys,
    );

    // The all-five-flags run: each repair flag's slot appended after the base four, in
    // doctorPayload's if-chain order — the reverse of the flags' listing order. The
    // doctor-reap fixture's hermeticity holds here too: no orphan under the fake ps, no
    // dirty backlog file, no lockfile to resync, no broken pin, no disabled role's leftover,
    // so each effect finds no work and still returns its payload. The annotation-extended
    // list deepEquales its keys in full.
    const all = await cli(
      repo,
      "doctor",
      "--kill-orphans",
      "--commit-backlog",
      "--resync-install",
      "--drop-broken-pins",
      "--retire-leftovers",
      "--json",
    );
    const allKeys = Object.keys(JSON.parse(all.stdout));
    assertFieldListDrift(
      "doctor help's report-object list",
      "an all-five-repair-flags `doctor --json` run's payload keys",
      reportList.keys,
      allKeys,
    );
    // The list's conditional set: the five slot names, each annotated only-when-its-flag,
    // in the same append order the measured payload carries them.
    assert.deepEqual(reportList.conditional, [
      "leftoverRetire",
      "brokenPinDrop",
      "resyncInstall",
      "backlogCommit",
      "orphanKill",
    ]);

    // The list-checks run: the names-only listing's single `checks` key. The listing runs no
    // check and touches no repo, so the same hermetic PATH is ample for it.
    const listed = await cli(repo, "doctor", "--list-checks", "--json");
    assert.equal(listed.code, 0, `${listed.stdout}\n${listed.stderr}`);
    assert.deepEqual(listChecksList.keys, Object.keys(JSON.parse(listed.stdout)));
  } finally {
    restore();
  }
});
