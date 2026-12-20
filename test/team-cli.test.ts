/** The `tumwater-team` command (Team context, part 2/2), run as a child process against a fixture
 * team root: the status view's header, role lines and queued lines; the runs view's role filter,
 * newest-first order and -n bounds; the 4,096-byte cap; the refusals; and the guarantee that
 * neither view writes under `<root>/.tumwater`. Runs only the compiled bin — never a real model
 * (see PRINCIPLES.md). */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { sh, tmpdir, writeConfig } from "./fixtures/repo-fixtures.js";
import { writeEvents, writeOrchestratorMarker } from "./fixtures/log-fixtures.js";
import { writeMergeMarker } from "../src/merge/merge-slot.js";
import { initProject } from "../src/init/init.js";
import { loadConfig } from "../src/config/config.js";
import { baseRoleOf, runnerIds } from "../src/roles/runner-ids.js";
import { freshRunnerState, saveRunnerState } from "../src/runner/runner-state.js";
import { enqueueMerge } from "../src/merge/merge-queue.js";
import { spentRunnerState } from "./fixtures/runner-fixtures.js";

// From dist/test/ this is dist/src/team-cli.js — the compiled file package.json's third bin.
const cli = fileURLToPath(new URL("../src/team-cli.js", import.meta.url));

/** Run the command with `args`, in `cwd`, with TUMWATER_TEAM_ROOT set to `root` (omitted when
 * null). Returns the spawn's status and both streams. */
function run(
  args: string[],
  root: string | null,
  cwd: string = tmpdir(),
): { status: number | null; stdout: string; stderr: string } {
  const env: Record<string, string | undefined> = { ...process.env };
  if (root === null) delete env.TUMWATER_TEAM_ROOT;
  else env.TUMWATER_TEAM_ROOT = root;
  const res = spawnSync(process.execPath, [cli, ...args], { env, cwd, encoding: "utf8" });
  return { status: res.status, stdout: res.stdout, stderr: res.stderr };
}

/** Two-digit zero padding for the expected timestamp, written out here rather than taken from
 * the code under test. */
function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** The `YYYY-MM-DD HH:MM` a run's epoch-ms timestamp reads as in local time. */
function localStamp(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Every file under `dir` as `relative-path size mtimeMs`, sorted — the listing the read-only
 * guarantee compares before and after a view. */
function treeListing(dir: string): string[] {
  const out: string[] = [];
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else {
        const st = fs.statSync(full);
        out.push(`${path.relative(dir, full)} ${st.size} ${st.mtimeMs}`);
      }
    }
  };
  walk(dir);
  return out.sort();
}

/** A fixture team root: an initialised project with one role claiming a 140-character entry
 * title, and one queued merge. */
async function fixtureTeam(): Promise<{ root: string; title: string; summary: string }> {
  const root = tmpdir();
  await initProject(root, "team view fixture");
  const title = "Claimed title ".repeat(12).slice(0, 140);
  const summary = "a queued change summary";
  saveRunnerState(root, {
    ...freshRunnerState("feature"),
    claim: { file: "PLANS.md", key: "feature-key", title, at: Date.now() - 2 * 60 * 60_000, source: "assigned" },
  });
  saveRunnerState(root, freshRunnerState("bugfix"));
  saveRunnerState(root, freshRunnerState("reviewer"));
  enqueueMerge(root, { role: "bugfix", sha: "b".repeat(40), run: 2, summary, enqueuedAt: Date.now() - 60_000 });
  return { root, title, summary };
}

test("status prints the header, one line per role in runner order with a cut title, and the queued line", async () => {
  const { root, title, summary } = await fixtureTeam();
  const ids = runnerIds(loadConfig(root));
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const lines = res.stdout.trimEnd().split("\n");

  assert.match(lines[0]!, /^team: stopped · .*?bootstrap: 0\/5 plans done · main check not run yet/, "the header names the team state, the bootstrap progress and the main check");
  assert.match(lines[0]!, /merge queue: 1 · backlog: 0 ready · 0 plans · 0 bugs$/, "the header names the queue depth and the backlog counts");

  const roleLines = lines.slice(1).filter((line) => !line.startsWith("queued "));
  // A surplus instance with nothing to show gets no row, so the rows are a subsequence of
  // runnerIds: in order, and every base role has its row.
  const rowIds = roleLines.map((line) => line.split(" — ")[0]!);
  assert.deepEqual(rowIds, ids.filter((id) => rowIds.includes(id)), "rows follow runnerIds order");
  for (const base of ids.filter((id) => baseRoleOf(id) === id)) {
    assert.ok(rowIds.includes(base), `${base} has a row`);
  }
  const feature = roleLines.find((line) => line.startsWith("feature — "))!;
  const cut = `${title.slice(0, 99)}…`;
  assert.equal(feature, `feature — idle — ${cut} · claimed 2h ago`, "the claimed title is cut to 100 characters and its age rides after it");
  const bugfix = roleLines.find((line) => line.startsWith("bugfix — "))!;
  assert.equal(bugfix, "bugfix — idle", "a row with no claim drops the third field");

  // The child process runs after the fixture enqueues a minute ago, so the wait rounds to 1m;
  // only the shape is the contract, not the exact unit or count.
  assert.match(lines[lines.length - 1]!, new RegExp(`^queued 1/1: bugfix — ${summary} · waiting \\d+[smh]$`), "the queued line names position, role, summary and wait");
});



test("the header names today's spend against the daily cap", async () => {
  const root = tmpdir();
  await initProject(root, "team budget header fixture");
  const cfg = structuredClone(loadConfig(root)) as unknown as Record<string, unknown>;
  cfg.maxDailyCostUsd = 50;
  writeConfig(root, cfg as never);
  saveRunnerState(root, spentRunnerState("feature", 12.34));
  saveRunnerState(root, freshRunnerState("bugfix"));
  saveRunnerState(root, freshRunnerState("reviewer"));
  enqueueMerge(root, { role: "bugfix", sha: "b".repeat(40), run: 2, summary: "queued summary", enqueuedAt: Date.now() - 60_000 });
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const header = res.stdout.trimEnd().split("\n")[0]!;
  assert.match(header, /^team: stopped · budget: \$12\.34\/\$50 today( · ~cap at \d\d:\d\d)? · bootstrap: 0\/5 plans done · main check not run yet · merge queue: 1 · backlog: 0 ready · 0 plans · 0 bugs$/, "the header names the spend against the cap, then bootstrap, the main check, the queue and the backlog counts");
});

test("the header names the bootstrap progress as done plans land", async () => {
  const { root } = await fixtureTeam();
  const plans = path.join(root, "PLANS.md");
  fs.appendFileSync(plans, "\n### Planned feature one (planned 2026-12-01 by the plan role)\n\n### Planned feature two (planned 2026-12-02 by the plan role)\n");
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout.trimEnd().split("\n")[0]!, /bootstrap: 2\/5 plans done/, "two done plans move the badge to 2/5");
});

test("the header names ready/plans/bugs and the held counts on a mixed backlog", async () => {
  const root = tmpdir();
  await initProject(root, "backlog header fixture");
  const plans = path.join(root, "PLANS.md");
  const bugs = path.join(root, "BUGS.md");
  const planBlock = "\n### Planned one (planned 2026-12-01 by the plan role)\n\n### Planned two (planned 2026-12-02 by the plan role)\n\n**Refused 2026-12-03 by feature: too large for one run**\n\n### Planned three (planned 2026-12-02 by the plan role)\n";
  fs.writeFileSync(plans, fs.readFileSync(plans, "utf8").replace("## Done", planBlock + "\n## Done"));
  const bugBlock = "\n### Bug one (reported 2026-12-01)\n\n### Bug two (reported 2026-12-02)\n\n**Needs review 2026-12-03 by bugfix: the next failure's message**\n";
  fs.writeFileSync(bugs, fs.readFileSync(bugs, "utf8").replace("## Fixed", bugBlock + "\n## Fixed"));
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout.trimEnd().split("\n")[0]!, / · merge queue: 0 · backlog: 3 ready · 3 plans · 2 bugs · 2 held$/, "a refused plan and a needs-review bug are held");
});

test("all entries eligible drops the held segment", async () => {
  const root = tmpdir();
  await initProject(root, "backlog header eligible fixture");
  const plans = path.join(root, "PLANS.md");
  const bugs = path.join(root, "BUGS.md");
  const planBlock = "\n### Planned one (planned 2026-12-01 by the plan role)\n\n### Planned two (planned 2026-12-02 by the plan role)\n\n### Planned three (planned 2026-12-02 by the plan role)\n";
  fs.writeFileSync(plans, fs.readFileSync(plans, "utf8").replace("## Done", planBlock + "\n## Done"));
  const bugBlock = "\n### Bug one (reported 2026-12-01)\n\n### Bug two (reported 2026-12-02)\n";
  fs.writeFileSync(bugs, fs.readFileSync(bugs, "utf8").replace("## Fixed", bugBlock + "\n## Fixed"));
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const header = res.stdout.trimEnd().split("\n")[0]!;
  assert.match(header, / · merge queue: 0 · backlog: 5 ready · 3 plans · 2 bugs$/);
  assert.ok(!header.includes("held"), "no held segment");
});

test("the seeded empty backlog prints zero counts", async () => {
  const root = tmpdir();
  await initProject(root, "backlog header empty fixture");
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout.trimEnd().split("\n")[0]!, / · merge queue: 0 · backlog: 0 ready · 0 plans · 0 bugs$/);
});

test("a project with no bootstrap config prints today's header, with no bootstrap fragment", async () => {
  const { root } = await fixtureTeam();
  const cfg = structuredClone(loadConfig(root)) as unknown as Record<string, unknown>;
  delete cfg.bootstrap;
  writeConfig(root, cfg as never);
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const lines = res.stdout.trimEnd().split("\n");
  assert.match(lines[0]!, /^team: stopped · .*?main check not run yet/, "the header is byte-identical to today's");
  assert.ok(!lines[0]!.includes("bootstrap:"), "no bootstrap fragment");
});

test("a healed claim stamp of 0 renders the bare line, with no claimed-age suffix", async () => {
  const root = tmpdir();
  await initProject(root, "zero-stamp claim fixture");
  saveRunnerState(root, {
    ...freshRunnerState("feature"),
    claim: { file: "PLANS.md", key: "feature-key", title: "a plan", at: 0, source: "assigned" },
  });
  saveRunnerState(root, freshRunnerState("bugfix"));
  saveRunnerState(root, freshRunnerState("reviewer"));
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const feature = res.stdout.trimEnd().split("\n").find((l) => l.startsWith("feature — "))!;
  assert.equal(feature, "feature — idle — a plan", "no claimed-age suffix rides after an at-0 stamp");
});


test("the header names a configured quiet-hours window, standing or active", async () => {
  const now = Date.now();
  const hm = (d: Date): string => {
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  // Standing: the window starts 90 minutes from now and ends 150 minutes after it, so the
  // local clock is well outside it; the header carries the raw window string.
  const standingRoot = tmpdir();
  await initProject(standingRoot, "quiet hours standing fixture");
  const start = new Date(now + 90 * 60_000);
  const end = new Date(now + 240 * 60_000);
  const window = `${hm(start)}-${hm(end)}`;
  writeConfig(standingRoot, { quietHours: window });
  const standing = run(["status"], standingRoot);
  assert.equal(standing.status, 0, standing.stderr);
  assert.match(standing.stdout.trimEnd().split("\n")[0]!, new RegExp(`^team: \\w+ · quiet ${window.replace("-", "\\-")} · `), "a configured window renders standing as the raw string");

  // Active: the window started 30 minutes ago and ends 30 minutes from now, so the clock sits
  // inside it; the header names when the hold ends.
  const activeRoot = tmpdir();
  await initProject(activeRoot, "quiet hours active fixture");
  const activeStart = new Date(now - 30 * 60_000);
  const activeEnd = new Date(now + 30 * 60_000);
  writeConfig(activeRoot, { quietHours: `${hm(activeStart)}-${hm(activeEnd)}` });
  const active = run(["status"], activeRoot);
  assert.equal(active.status, 0, active.stderr);
  assert.match(active.stdout.trimEnd().split("\n")[0]!, new RegExp(`^team: \\w+ · quiet until ${hm(activeEnd).replace(":", "\\:")} · `), "an active window renders the end time");
});

test("queued lines name whole-queue position, wait and live merge stage; marker for a non-queued sha stays quiet", async () => {
  const root = tmpdir();
  await initProject(root, "queued lines fixture");
  const now = Date.now();
  enqueueMerge(root, { role: "feature", sha: "a".repeat(40), run: 1, summary: "first change", enqueuedAt: now - 10 * 60_000 });
  enqueueMerge(root, { role: "bugfix", sha: "b".repeat(40), run: 2, summary: "second change", enqueuedAt: now - 60_000 });
  writeOrchestratorMarker(root, []);
  writeMergeMarker(root, { role: "feature", sha: "a".repeat(40), summary: "first change", startedAt: now - 10 * 60_000, stage: "build-check", changes: [{ role: "feature", sha: "a".repeat(40), summary: "first change", status: "merging", startedAt: now - 10 * 60_000, stage: "build-check" }] });
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout.split("\n")[0]!, /merge queue: 2 · backlog: 0 ready · 0 plans · 0 bugs$/, "the header still names the two-entry queue depth and the backlog counts");
  const lines = res.stdout.trimEnd().split("\n").filter((l) => l.startsWith("queued "));
  assert.deepEqual(lines, [
    "queued 1/2: feature — first change · waiting 10m · merging 10m · checking",
    "queued 2/2: bugfix — second change · waiting 1m",
  ]);

  // A marker naming a sha that is not queued leaves every line without `merging`.
  const root2 = tmpdir();
  await initProject(root2, "stale marker fixture");
  enqueueMerge(root2, { role: "feature", sha: "a".repeat(40), run: 1, summary: "only change", enqueuedAt: Date.now() - 60_000 });
  writeOrchestratorMarker(root2, []);
  writeMergeMarker(root2, { role: "feature", sha: "f".repeat(40), summary: "stale", startedAt: Date.now() - 60_000, stage: "build-check", changes: [{ role: "feature", sha: "f".repeat(40), summary: "stale", status: "merging", startedAt: Date.now() - 60_000, stage: "build-check" }] });
  const res2 = run(["status"], root2);
  assert.equal(res2.status, 0, res2.stderr);
  const lines2 = res2.stdout.trimEnd().split("\n").filter((l) => l.startsWith("queued "));
  assert.deepEqual(lines2, ["queued 1/1: feature — only change · waiting 1m"]);
});

test("the 4,096-byte cap still holds over the queued lines", async () => {
  const { root } = await fixtureTeam();
  const res = run(["status"], root);
  assert.ok(Buffer.byteLength(res.stdout, "utf8") <= 4096);
});

test("runs --role feature -n 2 prints exactly the two newest feature runs, newest first", async () => {
  const root = tmpdir();
  await initProject(root, "team runs fixture");
  const base = Date.UTC(2026, 10, 20, 12, 0, 0);
  const events: Record<string, unknown>[] = [];
  for (let run = 1; run <= 5; run++) {
    events.push({ ts: base + run * 60_000, source: "feature", type: "run_end", run, result: "changed", summary: `feature work ${run}` });
  }
  for (let run = 1; run <= 3; run++) {
    events.push({ ts: base + (run * 60_000 + 30_000), source: "bugfix", type: "run_end", run, result: "changed", summary: `bugfix work ${run}` });
  }
  writeEvents(root, events);

  const res = run(["runs", "--role", "feature", "-n", "2"], root);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(
    res.stdout,
    [
      `${localStamp(base + 5 * 60_000)} feature #5 changed — feature work 5`,
      `${localStamp(base + 4 * 60_000)} feature #4 changed — feature work 4`,
      "",
    ].join("\n"),
  );
});

test("runs renders a past-Date-range run_end stamp as the em dash, never NaN", async () => {
  // A hand-edited events.jsonl `ts` — JSON's `1e16`, finite but past Date's ±8.64e15 range —
  // reaches this view raw (history-data passes the row's ts through unguarded); the stamp must
  // read as the em dash, the project's "no value" marker, not "NaN-NaN-NaN NaN:NaN".
  const root = tmpdir();
  await initProject(root, "team runs corrupt stamp fixture");
  writeEvents(root, [
    { ts: 1e16, source: "feature", type: "run_end", run: 9, result: "changed", summary: "fat-fingered stamp" },
  ]);
  const res = run(["runs"], root);
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!res.stdout.includes("NaN"), res.stdout);
  assert.ok(res.stdout.startsWith("— feature #9 changed — fat-fingered stamp\n"), res.stdout);
});

test("runs --role feature also prints feature-2's runs; runs --role feature-2 prints only its own", async () => {
  const root = tmpdir();
  await initProject(root, "team runs base role instances");
  const base = Date.UTC(2026, 10, 20, 12, 0, 0);
  writeEvents(root, [
    { ts: base + 60_000, source: "feature", type: "run_end", run: 1, result: "changed", summary: "feature work" },
    { ts: base + 120_000, source: "feature-2", type: "run_end", run: 1, result: "changed", summary: "second instance" },
    { ts: base + 180_000, source: "clean", type: "run_end", run: 1, result: "no_change" },
  ]);

  const both = run(["runs", "--role", "feature"], root);
  assert.equal(both.status, 0, both.stderr);
  assert.equal(
    both.stdout,
    [
      `${localStamp(base + 120_000)} feature-2 #1 changed — second instance`,
      `${localStamp(base + 60_000)} feature #1 changed — feature work`,
      "",
    ].join("\n"),
  );

  const own = run(["runs", "--role", "feature-2"], root);
  assert.equal(own.status, 0, own.stderr);
  assert.equal(own.stdout, `${localStamp(base + 120_000)} feature-2 #1 changed — second instance\n`);
});

test("runs names each run's duration between the result and the detail", async () => {
  const root = tmpdir();
  await initProject(root, "team runs duration");
  const base = Date.UTC(2026, 10, 20, 12, 0, 0);
  writeEvents(root, [
    { ts: base, source: "feature", type: "run_start", run: 1 },
    { ts: base + 90_000, source: "feature", type: "run_end", run: 1, result: "changed", summary: "first" },
    { ts: base + 30_000, source: "feature", type: "run_start", run: 2 },
    { ts: base + 160_000, source: "feature", type: "run_end", run: 2, result: "changed", summary: "second" },
    { ts: base + 200_000, source: "feature", type: "run_end", run: 3, result: "changed", summary: "third" },
  ]);

  const res = run(["runs"], root);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(
    res.stdout,
    [
      `${localStamp(base + 200_000)} feature #3 changed — third`,
      `${localStamp(base + 160_000)} feature #2 changed · 2m — second`,
      `${localStamp(base + 90_000)} feature #1 changed · 90s — first`,
      "",
    ].join("\n"),
  );
});

test("runs names each run's model selector between the result and the duration", async () => {
  const root = tmpdir();
  await initProject(root, "team runs model");
  const base = Date.UTC(2026, 10, 20, 12, 0, 0);
  writeEvents(root, [
    { ts: base, source: "feature", type: "run_start", run: 1, model: "claude/claude-opus-5-5" },
    { ts: base + 90_000, source: "feature", type: "run_end", run: 1, result: "changed", summary: "first" },
    { ts: base + 30_000, source: "feature", type: "run_start", run: 2 },
    { ts: base + 160_000, source: "feature", type: "run_end", run: 2, result: "changed", summary: "second" },
    { ts: base + 200_000, source: "feature", type: "run_end", run: 3, result: "changed", summary: "third" },
  ]);

  const res = run(["runs"], root);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(
    res.stdout,
    [
      `${localStamp(base + 200_000)} feature #3 changed — third`,
      `${localStamp(base + 160_000)} feature #2 changed · 2m — second`,
      `${localStamp(base + 90_000)} feature #1 changed · claude/claude-opus-5-5 · 90s — first`,
      "",
    ].join("\n"),
  );
});

test("runs names each run's prompt tokens with cache and pre-edit shares", async () => {
  const root = tmpdir();
  await initProject(root, "team runs prompt tokens");
  const base = Date.UTC(2026, 10, 20, 12, 0, 0);
  writeEvents(root, [
    { ts: base, source: "feature", type: "run_start", run: 1 },
    { ts: base + 90_000, source: "feature", type: "run_end", run: 1, result: "changed", summary: "first", promptTokens: 46500, cacheReadTokens: 31000, preEditPromptTokens: 15810 },
    { ts: base + 30_000, source: "feature", type: "run_start", run: 2 },
    { ts: base + 160_000, source: "feature", type: "run_end", run: 2, result: "changed", summary: "second", promptTokens: 46500, cacheReadTokens: 31000 },
    { ts: base + 200_000, source: "feature", type: "run_end", run: 3, result: "changed", summary: "third" },
  ]);

  const res = run(["runs"], root);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(
    res.stdout,
    [
      `${localStamp(base + 200_000)} feature #3 changed — third`,
      `${localStamp(base + 160_000)} feature #2 changed · 2m · prompt 46.5k tok (67% cached) — second`,
      `${localStamp(base + 90_000)} feature #1 changed · 90s · prompt 46.5k tok (67% cached · 34% pre-edit) — first`,
      "",
    ].join("\n"),
  );
});

test("runs puts the prompt fragment after a model-selector followed by duration", async () => {
  const root = tmpdir();
  await initProject(root, "team runs prompt with model");
  const base = Date.UTC(2026, 10, 20, 12, 0, 0);
  writeEvents(root, [
    { ts: base, source: "feature", type: "run_start", run: 1, model: "claude/claude-opus-5-5" },
    { ts: base + 90_000, source: "feature", type: "run_end", run: 1, result: "changed", summary: "first", promptTokens: 46500, cacheReadTokens: 31000, preEditPromptTokens: 15810 },
  ]);

  const res = run(["runs"], root);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(
    res.stdout,
    [`${localStamp(base + 90_000)} feature #1 changed · claude/claude-opus-5-5 · 90s · prompt 46.5k tok (67% cached · 34% pre-edit) — first`, ""].join("\n"),
  );
});

test("runs names each run's spend (real then estimated) beside its prompt tokens", async () => {
  const root = tmpdir();
  await initProject(root, "team runs spend");
  const base = Date.UTC(2026, 10, 20, 12, 0, 0);
  writeEvents(root, [
    { ts: base, source: "feature", type: "run_start", run: 1 },
    { ts: base + 90_000, source: "feature", type: "run_end", run: 1, result: "changed", summary: "real only", promptTokens: 46500, cacheReadTokens: 31000, costUsd: 0.05 },
    { ts: base + 30_000, source: "feature", type: "run_start", run: 2 },
    { ts: base + 160_000, source: "feature", type: "run_end", run: 2, result: "changed", summary: "notional only", notionalCostUsd: 0.42 },
    { ts: base + 200_000, source: "feature", type: "run_end", run: 3, result: "changed", summary: "both", promptTokens: 46500, cacheReadTokens: 31000, costUsd: 0.05, notionalCostUsd: 0.42 },
    { ts: base + 400_000, source: "feature", type: "run_end", run: 4, result: "changed", summary: "neither" },
  ]);

  const res = run(["runs"], root);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(
    res.stdout,
    [
      `${localStamp(base + 400_000)} feature #4 changed — neither`,
      `${localStamp(base + 200_000)} feature #3 changed · prompt 46.5k tok (67% cached) · $0.05 · $0.42 est. — both`,
      `${localStamp(base + 160_000)} feature #2 changed · 2m · $0.42 est. — notional only`,
      `${localStamp(base + 90_000)} feature #1 changed · 90s · prompt 46.5k tok (67% cached) · $0.05 — real only`,
      "",
    ].join("\n"),
  );
});

test("runs clamps shares above the prompt total and drops empties", async () => {
  const root = tmpdir();
  await initProject(root, "team runs prompt clamp");
  const base = Date.UTC(2026, 10, 20, 12, 0, 0);
  writeEvents(root, [
    { ts: base, source: "feature", type: "run_start", run: 1 },
    { ts: base + 90_000, source: "feature", type: "run_end", run: 1, result: "changed", summary: "first", promptTokens: 1000, cacheReadTokens: 5000, preEditPromptTokens: 400 },
    { ts: base + 30_000, source: "feature", type: "run_start", run: 2 },
    { ts: base + 160_000, source: "feature", type: "run_end", run: 2, result: "changed", summary: "second", promptTokens: 1000, preEditPromptTokens: 400 },
  ]);

  const res = run(["runs"], root);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(
    res.stdout,
    [
      `${localStamp(base + 160_000)} feature #2 changed · 2m · prompt 1000 tok (40% pre-edit) — second`,
      `${localStamp(base + 90_000)} feature #1 changed · 90s · prompt 1000 tok (100% cached · 40% pre-edit) — first`,
      "",
    ].join("\n"),
  );
});

test("runs marks a cut-off run with the history suffix", async () => {
  const root = tmpdir();
  await initProject(root, "team runs cut off");
  const base = Date.UTC(2026, 10, 20, 12, 0, 0);
  writeEvents(root, [
    { ts: base, source: "feature", type: "run_start", run: 1, model: "claude/claude-opus-5-5" },
    { ts: base + 90_000, source: "feature", type: "run_end", run: 1, result: "no_change", cutOff: true, summary: "first" },
    { ts: base + 30_000, source: "feature", type: "run_start", run: 2 },
    { ts: base + 160_000, source: "feature", type: "run_end", run: 2, result: "no_change", summary: "second" },
  ]);

  const res = run(["runs"], root);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(
    res.stdout,
    [
      `${localStamp(base + 160_000)} feature #2 no_change · 2m — second`,
      `${localStamp(base + 90_000)} feature #1 no_change (cut off) · claude/claude-opus-5-5 · 90s — first`,
      "",
    ].join("\n"),
  );
});

test("runs marks a self-check-reverted run with the history suffix", async () => {
  const root = tmpdir();
  await initProject(root, "team runs self-check reverted");
  const base = Date.UTC(2026, 10, 20, 12, 0, 0);
  writeEvents(root, [
    { ts: base, source: "feature", type: "run_start", run: 1, model: "claude/claude-opus-5-5" },
    { ts: base + 90_000, source: "feature", type: "run_end", run: 1, result: "no_change", selfCheckReverted: true, summary: "first" },
    { ts: base + 30_000, source: "feature", type: "run_start", run: 2 },
    { ts: base + 160_000, source: "feature", type: "run_end", run: 2, result: "no_change", summary: "second" },
  ]);

  const res = run(["runs"], root);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(
    res.stdout,
    [
      `${localStamp(base + 160_000)} feature #2 no_change · 2m — second`,
      `${localStamp(base + 90_000)} feature #1 no_change (self-check reverted) · claude/claude-opus-5-5 · 90s — first`,
      "",
    ].join("\n"),
  );
});

test("runs marks a run carrying both cutOff and selfCheckReverted in that order", async () => {
  const root = tmpdir();
  await initProject(root, "team runs both suffixes");
  const base = Date.UTC(2026, 10, 20, 12, 0, 0);
  writeEvents(root, [
    { ts: base, source: "feature", type: "run_start", run: 1, model: "claude/claude-opus-5-5" },
    { ts: base + 90_000, source: "feature", type: "run_end", run: 1, result: "no_change", cutOff: true, selfCheckReverted: true, summary: "first" },
  ]);

  const res = run(["runs"], root);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(
    res.stdout,
    [`${localStamp(base + 90_000)} feature #1 no_change (cut off) (self-check reverted) · claude/claude-opus-5-5 · 90s — first`, ""].join("\n"),
  );
});

test("runs marks a high-friction run with the history suffix, after the siblings", async () => {
  const root = tmpdir();
  await initProject(root, "team runs high friction");
  const base = Date.UTC(2026, 10, 20, 12, 0, 0);
  writeEvents(root, [
    { ts: base, source: "feature", type: "run_start", run: 1, model: "claude/claude-opus-5-5" },
    { ts: base + 90_000, source: "feature", type: "run_end", run: 1, result: "changed", highFriction: true, summary: "first" },
    { ts: base + 30_000, source: "feature", type: "run_start", run: 2 },
    { ts: base + 160_000, source: "feature", type: "run_end", run: 2, result: "changed", cutOff: true, selfCheckReverted: true, highFriction: true, summary: "second" },
  ]);

  const res = run(["runs"], root);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(
    res.stdout,
    [
      `${localStamp(base + 160_000)} feature #2 changed (cut off) (self-check reverted) (high friction) · 2m — second`,
      `${localStamp(base + 90_000)} feature #1 changed (high friction) · claude/claude-opus-5-5 · 90s — first`,
      "",
    ].join("\n"),
  );
});

test("runs strips and squash-bounds a model selector the same way the detail is", async () => {
  const root = tmpdir();
  await initProject(root, "team runs model squash");
  const base = Date.UTC(2026, 10, 20, 12, 0, 0);
  writeEvents(root, [
    { ts: base, source: "feature", type: "run_start", run: 1, model: "evil\x07 selector" },
    { ts: base + 60_000, source: "feature", type: "run_end", run: 1, result: "changed", summary: "first" },
    { ts: base + 30_000, source: "feature", type: "run_start", run: 2, model: `m${"x".repeat(120)}` },
    { ts: base + 90_000, source: "feature", type: "run_end", run: 2, result: "changed", summary: "second" },
    // A selector that strips and squashes to nothing leaves no dangling separator either.
    { ts: base + 120_000, source: "feature", type: "run_start", run: 3, model: "\x07\x00\x1b" },
    { ts: base + 180_000, source: "feature", type: "run_end", run: 3, result: "changed", summary: "third" },
  ]);

  const res = run(["runs"], root);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(
    res.stdout,
    [
      `${localStamp(base + 180_000)} feature #3 changed · 60s — third`,
      `${localStamp(base + 90_000)} feature #2 changed · m${"x".repeat(98)}… · 60s — second`,
      `${localStamp(base + 60_000)} feature #1 changed · evil selector · 60s — first`,
      "",
    ].join("\n"),
  );
});

test("runs -n 31 exits 1 naming the cap", async () => {
  const root = tmpdir();
  await initProject(root, "team runs cap");
  const res = run(["runs", "-n", "31"], root);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /-n must be from 1 to 30, not 31/);
});

test("runs --limit is not a flag: it exits 2 with the usage naming -n <n>", async () => {
  const root = tmpdir();
  await initProject(root, "team runs old flag");
  const res = run(["runs", "--limit", "2"], root);
  assert.equal(res.status, 2);
  assert.match(res.stderr, /^usage: tumwater-team /);
  assert.match(res.stderr, /runs \[--role <id>\] \[-n <n>\]/);
  assert.doesNotMatch(res.stderr, /--limit/);
});

test("runs -n that is not a number exits 1, and an unknown role exits 1 naming it", async () => {
  const root = tmpdir();
  await initProject(root, "team runs refusals");
  const badLimit = run(["runs", "-n", "many"], root);
  assert.equal(badLimit.status, 1);
  assert.match(badLimit.stderr, /-n takes a whole number, not many/);

  const badRole = run(["runs", "--role", "nosuchrole"], root);
  assert.equal(badRole.status, 1);
  assert.match(badRole.stderr, /no role named nosuchrole on this team/);
});

test("runs --role near a real id names its suggestion", async () => {
  const root = tmpdir();
  await initProject(root, "team runs did-you-mean");
  const res = run(["runs", "--role", "featrue"], root);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /no role named featrue on this team/);
  assert.match(res.stderr, /did you mean `feature`\?/);
});

test("a status view that would pass 4,096 bytes cuts at a line boundary and names the dropped lines", async () => {
  const { root } = await fixtureTeam();
  // Every runner id claims an entry whose 100-character cut title is two bytes a character, so
  // each row runs past 200 bytes and the whole view passes the cap.
  const ids = runnerIds(loadConfig(root));
  for (const id of ids) {
    saveRunnerState(root, {
      ...freshRunnerState(id),
      claim: { file: "PLANS.md", key: `${id}-key`, title: "é".repeat(140), at: Date.now(), source: "assigned" },
    });
  }

  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  assert.ok(Buffer.byteLength(res.stdout, "utf8") <= 4096, `view is ${Buffer.byteLength(res.stdout, "utf8")} bytes`);
  const shown = res.stdout.trimEnd().split("\n");
  const tail = shown[shown.length - 1]!;
  const dropped = Number(/^… \((\d+) more lines\)$/.exec(tail)?.[1]);
  assert.ok(dropped > 0, `the last line names the dropped lines: ${tail}`);
  // The kept lines (less the marker) and the dropped ones are every line the full view prints:
  // the header, one row per claimed runner, and the fixture's one queued merge.
  assert.equal(shown.length - 1 + dropped, 1 + ids.length + 1, "kept and dropped lines add up to the full view");
});

test("neither view writes anything under the team root's .tumwater", async () => {
  const { root } = await fixtureTeam();
  const before = treeListing(path.join(root, ".tumwater"));
  assert.equal(run(["status"], root).status, 0);
  assert.equal(run(["runs"], root).status, 0);
  assert.deepEqual(treeListing(path.join(root, ".tumwater")), before, "the listing, sizes and mtimes are unchanged");
});

test("the root comes only from TUMWATER_TEAM_ROOT: run from another directory it reads the team", async () => {
  const { root } = await fixtureTeam();
  const elsewhere = tmpdir();
  const res = run(["status"], root, elsewhere);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /^team: /, "the header is the team's, not the cwd's");
  assert.match(res.stdout, /queued 1\/1: bugfix — /, "the queued line is the team's own");
});

test("with TUMWATER_TEAM_ROOT unset the command exits 1 with the one-line message", () => {
  const res = run(["status"], null);
  assert.equal(res.status, 1);
  assert.equal(res.stderr, "tumwater-team: no team root (TUMWATER_TEAM_ROOT is unset)\n");
  assert.equal(res.stdout, "");
});

test("no subcommand, an unknown subcommand, or an extra flag prints usage and exits 2", async () => {
  const { root } = await fixtureTeam();
  for (const args of [[], ["pause"], ["status", "--json"], ["runs", "--verbose", "1"]]) {
    const res = run(args, root);
    assert.equal(res.status, 2, `exit for ${JSON.stringify(args)}`);
    assert.match(res.stderr, /^usage: tumwater-team /, "usage goes to stderr");
  }
});

test("runs --role missing or flag-shaped value refuses naming the token", async () => {
  const root = tmpdir();
  await initProject(root, "team runs missing value");
  const missing = run(["runs", "--role"], root);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /--role needs a value/);
  const slipped = run(["runs", "--role", "--json"], root);
  assert.equal(slipped.status, 1);
  assert.match(slipped.stderr, /--role needs a value.*"--json" is a flag, not a value/);
  const singleDash = run(["runs", "--role", "-n"], root);
  assert.equal(singleDash.status, 1);
  assert.match(singleDash.stderr, /--role needs a value.*"-n" is not a value/);
});

test("runs -n missing or flag-shaped value refuses naming the token", async () => {
  const root = tmpdir();
  await initProject(root, "team runs -n missing value");
  const missing = run(["runs", "-n"], root);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /-n needs a value/);
  const slipped = run(["runs", "-n", "--role"], root);
  assert.equal(slipped.status, 1);
  assert.match(slipped.stderr, /-n needs a value.*"--role" is a flag, not a value/);
  const negative = run(["runs", "-n", "-5"], root);
  assert.equal(negative.status, 1);
  assert.match(negative.stderr, /-n takes a whole number, not -5/);
});

test("runs -n's malformed counts each name the slip to fix", async () => {
  const root = tmpdir();
  await initProject(root, "team runs -n slip clauses");
  // The project's one count rule (parsePositiveInt + decimalSlipClause) behind team-cli's -n:
  // each refusal keeps the pinned prefix and appends the clause naming the slip, and no
  // non-count spelling (zero, zero-padded, fraction, hex, exponent, past-exact digits) slips
  // through as a count the old /^\d+$/ read accepted.
  const cases: Array<[string, RegExp]> = [
    ["0", /must be at least 1/],
    ["007", /may not start with 0/],
    ["2.5", /whole number, not a decimal fraction/],
    ["0x10", /decimal, not a hexadecimal/],
    ["1e3", /scientific notation is not a count/],
    ["1,000", /grouped with , or ;/],
    ["99911111111111999999", /past what tumwater can hold exactly/],
  ];
  for (const [value, clause] of cases) {
    const res = run(["runs", "-n", value], root);
    assert.equal(res.status, 1, `-n ${value} should refuse`);
    assert.match(res.stderr, new RegExp(`-n takes a whole number, not ${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
    assert.match(res.stderr, clause, `-n ${value} should name its slip`);
  }
  // A count within the bound still runs: the rule only refuses the slips above.
  const ok = run(["runs", "-n", "2"], root);
  assert.equal(ok.status, 0);
});

test("runs refuses a repeated --role or -n", async () => {
  const root = tmpdir();
  await initProject(root, "team runs repeated flags");
  const role = run(["runs", "--role", "feature", "--role", "bugfix"], root);
  assert.equal(role.status, 1);
  assert.match(role.stderr, /--role may only be given once/);
  const n = run(["runs", "-n", "2", "-n", "3"], root);
  assert.equal(n.status, 1);
  assert.match(n.stderr, /-n may only be given once/);
});

test("status header names a timed team pause with its countdown and reason, and roles read paused", async () => {
  const { root } = await fixtureTeam();
  const until = Date.now() + 5 * 60_000;
  const { pauseTeam } = await import("../src/team/team-state.js");
  pauseTeam(root, until, "maintenance");
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const lines = res.stdout.trimEnd().split("\n");
  assert.match(lines[0]!, /paused/);
  assert.match(lines[0]!, /auto-resumes in/);
  assert.match(lines[0]!, /"maintenance"/);
  const feature = lines.find((l) => l.startsWith("feature — "))!;
  assert.match(feature, /^feature — paused — /, "a claimed paused role keeps its squashed title");
  const bugfix = lines.find((l) => l.startsWith("bugfix — "))!;
  assert.match(bugfix, /^bugfix — paused/);
});

test("status header names an indefinite team pause, and roles read paused", async () => {
  const { root } = await fixtureTeam();
  const { pauseTeam } = await import("../src/team/team-state.js");
  pauseTeam(root);
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /team: \w+ · paused · .*?bootstrap: 0\/5 plans done · (main check|full check) /, "an indefinite pause with no reason renders a bare paused marker");
  const lines = res.stdout.trimEnd().split("\n");
  assert.match(lines.find((l) => l.startsWith("feature — "))!, /^feature — paused/);
});

test("status header names a per-role pause: the paused role reads paused, an unpaused role still reads idle", async () => {
  const { root } = await fixtureTeam();
  const { pauseRole } = await import("../src/team/team-state.js");
  pauseRole(root, "feature");
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const lines = res.stdout.trimEnd().split("\n");
  assert.match(lines.find((l) => l.startsWith("feature — "))!, /^feature — paused/);
  assert.match(lines.find((l) => l.startsWith("bugfix — "))!, /^bugfix — idle/);
});

// BUGS.md 2026-12-19, the mirror image: the terminal's state cell read "paused" for an idle
// director under a TEAM pause — a gate the director outranks — while its GUI/payload row now
// agrees with the scheduler: the director reads paused only under its own per-role marker.
test("status: the director reads idle under a team pause it is exempt from, paused under a per-role pause", async () => {
  const { root } = await fixtureTeam();
  const { pauseTeam, resumeTeam, pauseRole } = await import("../src/team/team-state.js");
  pauseTeam(root);
  const team = run(["status"], root);
  assert.equal(team.status, 0, team.stderr);
  const teamLines = team.stdout.trimEnd().split("\n");
  assert.match(
    teamLines.find((l) => l.startsWith("director — "))!,
    /^director — idle/,
    "the director outranks the team pause",
  );
  assert.match(teamLines.find((l) => l.startsWith("feature — "))!, /^feature — paused/, "a work role still reads paused");

  resumeTeam(root);
  pauseRole(root, "director");
  const perRole = run(["status"], root);
  assert.equal(perRole.status, 0, perRole.stderr);
  const lines = perRole.stdout.trimEnd().split("\n");
  assert.match(lines.find((l) => l.startsWith("director — "))!, /^director — paused/);
});

test("status strips terminal controls from a pause reason before printing it", async () => {
  const { root } = await fixtureTeam();
  const { pauseTeam } = await import("../src/team/team-state.js");
  const esc = "\u001b]52;c;AAAA\u0007\u009b";
  pauseTeam(root, undefined, `maintenance ${esc} now`);
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!/[\u001b\u0007\u009b]/.test(res.stdout), `status leaks control bytes: ${JSON.stringify(res.stdout)}`);
  assert.ok(
    res.stdout.includes('paused — "maintenance ]52;c;AAAA now"'),
    "the visible reason survives with its control bytes removed",
  );
});

test("status header names a pending scheduled wake between pause and scheduled stop", async () => {
  const { root } = await fixtureTeam();
  const { writeOrchestratorInfo } = await import("../src/team/team-orchestrator-info.js");
  const { scheduledWakeDir } = await import("../src/paths.js");
  writeOrchestratorInfo(root, { pid: process.pid, startedAt: Date.now(), roles: ["feature"] });
  const { writeMarker } = await import("./fixtures/log-fixtures.js");
  writeMarker(path.join(scheduledWakeDir(root), "1-1-aa.json"), { at: Date.now(), roles: ["ci"], notBeforeMs: Date.now() + 3 * 60_000 });
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const header = res.stdout.split("\n")[0]!;
  assert.match(header, /^team: \w+ · wake scheduled in \S+ \(ci\) · /);
  assert.match(header, / · main check .* · merge queue: /);

  // An already-past marker reads as no wake: the header matches today's shape.
  writeMarker(path.join(scheduledWakeDir(root), "1-1-aa.json"), { at: Date.now(), roles: ["ci"], notBeforeMs: Date.now() - 1 });
  const past = run(["status"], root);
  assert.equal(past.status, 0, past.stderr);
  assert.doesNotMatch(past.stdout.split("\n")[0]!, /wake scheduled in/);

  // Pause then wake then stop: pause fragment first, then wake, then stop and quiet fragments.
  fs.mkdirSync(scheduledWakeDir(root), { recursive: true });
  writeMarker(path.join(scheduledWakeDir(root), "1-1-bb.json"), { at: Date.now(), roles: ["ci"], notBeforeMs: Date.now() + 3 * 60_000 });
  const { scheduleStop } = await import("../src/team/team-state.js");
  scheduleStop(root, Date.now() + 10 * 60_000);
  const { pauseTeam } = await import("../src/team/team-state.js");
  pauseTeam(root, Date.now() + 10 * 60_000, "maint");
  const paused = run(["status"], root);
  assert.equal(paused.status, 0, paused.stderr);
  const pausedHeader = paused.stdout.split("\n")[0]!;
  const pauseIdx = pausedHeader.indexOf("paused");
  const wakeIdx = pausedHeader.indexOf("wake scheduled in");
  const stopIdx = pausedHeader.indexOf("stops in");
  assert.ok(pauseIdx !== -1 && wakeIdx !== -1 && stopIdx !== -1, `fragments present: ${pausedHeader}`);
  assert.ok(pauseIdx < wakeIdx && wakeIdx < stopIdx, `order pause < wake < stop: ${pausedHeader}`);
});

test("status header names a scheduled stop: stops in <duration> while live, stopping once past", async () => {
  const { root } = await fixtureTeam();
  const { scheduleStop } = await import("../src/team/team-state.js");
  const { writeOrchestratorInfo } = await import("../src/team/team-orchestrator-info.js");
  writeOrchestratorInfo(root, { pid: process.pid, startedAt: Date.now(), roles: ["feature"] });
  scheduleStop(root, Date.now() + 10 * 60_000);
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /stops in /);

  scheduleStop(root, Date.now() - 1000);
  const past = run(["status"], root);
  assert.equal(past.status, 0, past.stderr);
  assert.match(past.stdout, /stopping/);
});

test("a red main check names its first failing tests, cut to 100 chars, and the overflow", async () => {
  const root = tmpdir();
  await initProject(root, "team red check fixture");
  const tip = sh(root, "git", "rev-parse", "main");
  writeEvents(root, [
    { source: "merge", type: "build_check", scope: "merge", status: "failed", script: "npm test", durationMs: 1, ts: 1_000 },
    { source: "tumwater", type: "main_culprit", commit: tip, runner: "feature", failingTests: ["a", "b", "c", "d", "e"], ts: 2_000 },
  ]);
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const header = res.stdout.split("\n")[0]!;
  assert.match(header, new RegExp(`full check red at ${tip.slice(0, 8)}, `), "the header names the red with the short sha");
  assert.match(header, /failing: a; b; c \(\+2 more\)/, "the first three failing tests and the overflow marker");
  assert.doesNotMatch(header, /\bd\b/, "the fourth failing test is not named");
  assert.doesNotMatch(header, /\be\b/, "the fifth failing test is not named");
});

test("two failing tests render without a more-suffix", async () => {
  const root = tmpdir();
  await initProject(root, "team red check two fixture");
  const tip = sh(root, "git", "rev-parse", "main");
  writeEvents(root, [
    { source: "merge", type: "build_check", scope: "merge", status: "failed", script: "npm test", durationMs: 1, ts: 1_000 },
    { source: "tumwater", type: "main_culprit", commit: tip, runner: "feature", failingTests: ["a", "b"], ts: 2_000 },
  ]);
  const res = run(["status"], root);
  const header = res.stdout.split("\n")[0]!;
  assert.match(header, /failing: a; b · merge queue/, "two names, no more-suffix");
  assert.doesNotMatch(header, /more\)/, "no overflow marker");
});

test("a failed check with no main_culprit and a passing check render no failing: text", async () => {
  const root = tmpdir();
  await initProject(root, "team no-culprit fixture");
  writeEvents(root, [
    { source: "merge", type: "build_check", scope: "merge", status: "failed", script: "npm test", durationMs: 1, ts: 1_000 },
  ]);
  const red = run(["status"], root);
  assert.equal(red.status, 0, red.stderr);
  assert.match(red.stdout.split("\n")[0]!, /full check red/);
  assert.doesNotMatch(red.stdout.split("\n")[0]!, /failing:/, "no red detail, no failing names");

  const greenRoot = tmpdir();
  await initProject(greenRoot, "team green fixture");
  writeEvents(greenRoot, [
    { source: "merge", type: "build_check", scope: "merge", status: "passed", script: "npm test", durationMs: 1, ts: 1_000 },
  ]);
  const green = run(["status"], greenRoot);
  assert.equal(green.status, 0, green.stderr);
  assert.match(green.stdout.split("\n")[0]!, /full check green/);
  assert.doesNotMatch(green.stdout.split("\n")[0]!, /failing:/, "a green carries no failing names");
});

test("a 200-character failing test name renders cut to 100 characters ending in ellipsis", async () => {
  const root = tmpdir();
  await initProject(root, "team long-name fixture");
  const tip = sh(root, "git", "rev-parse", "main");
  const long = "x".repeat(200);
  writeEvents(root, [
    { source: "merge", type: "build_check", scope: "merge", status: "failed", script: "npm test", durationMs: 1, ts: 1_000 },
    { source: "tumwater", type: "main_culprit", commit: tip, runner: "feature", failingTests: [long], ts: 2_000 },
  ]);
  const res = run(["status"], root);
  const header = res.stdout.split("\n")[0]!;
  const name = header.split("failing: ")[1]!.split(" · merge queue")[0]!;
  assert.equal(name.length, 100, "the name is cut to 100 characters");
  assert.ok(name.endsWith("…"), "ends in an ellipsis");
});

test("a claim-less role names its last outcome and age; no timestamp drops the age", async () => {
  const root = tmpdir();
  await initProject(root, "team last-outcome fixture");
  const base = Date.now() - 5 * 60_000;
  saveRunnerState(root, { ...freshRunnerState("feature"), lastResult: "changed", lastRunEndedAt: base });
  saveRunnerState(root, { ...freshRunnerState("bugfix"), lastResult: "no_change", lastRunEndedAt: base });
  saveRunnerState(root, { ...freshRunnerState("improve"), lastResult: "rejected", lastRunEndedAt: base });
  saveRunnerState(root, { ...freshRunnerState("plan"), lastResult: "changed" });
  saveRunnerState(root, { ...freshRunnerState("clean"), lastResult: "changed", lastRunEndedAt: 0 });
  saveRunnerState(root, freshRunnerState("readme"));
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const lines = res.stdout.trimEnd().split("\n");
  assert.match(lines.find((l) => l.startsWith("feature — "))!, /^feature — idle — last: merged 5m ago$/);
  assert.match(lines.find((l) => l.startsWith("bugfix — "))!, /^bugfix — idle — last: no change 5m ago$/);
  assert.match(lines.find((l) => l.startsWith("improve — "))!, /^improve — idle — last: rejected in review 5m ago$/);
  assert.match(lines.find((l) => l.startsWith("plan — "))!, /^plan — idle — last: merged$/, "no timestamp drops the age");
  assert.match(lines.find((l) => l.startsWith("clean — "))!, /^clean — idle — last: merged$/, "a healed zero stamp drops the age too");
  assert.equal(lines.find((l) => l.startsWith("readme — ")), "readme — idle", "no lastResult leaves today's line");
});

test("a claim-less idle role names its cut-off streak at two or more", async () => {
  const root = tmpdir();
  await initProject(root, "team cut-off streak fixture");
  writeOrchestratorMarker(root, []);
  const base = Date.now();
  saveRunnerState(root, { ...freshRunnerState("feature"), lastResult: "no_change", lastRunEndedAt: base - 5 * 60_000, cutOffStreak: 2, noChangeStreak: 2 });
  saveRunnerState(root, { ...freshRunnerState("bugfix"), lastResult: "no_change", lastRunEndedAt: base - 5 * 60_000, cutOffStreak: 1, noChangeStreak: 1, nextRunAt: base + 10 * 60_000 });
  saveRunnerState(root, { ...freshRunnerState("improve"), lastResult: "no_change", lastRunEndedAt: base - 5 * 60_000, cutOffStreak: 3, noChangeStreak: 5 });
  saveRunnerState(root, { ...freshRunnerState("clean"), lastResult: "no_change", lastRunEndedAt: base - 5 * 60_000, cutOffStreak: 2, noChangeStreak: 2, nextRunAt: base + 10 * 60_000 });
  saveRunnerState(root, { ...freshRunnerState("plan"), lastResult: "no_change", lastRunEndedAt: base - 5 * 60_000, noChangeStreak: 4 });
  saveRunnerState(root, { ...freshRunnerState("coverage"), lastResult: "no_change", lastRunEndedAt: base - 5 * 60_000, revertedStreak: 2, nextRunAt: base + 10 * 60_000 });
  saveRunnerState(root, { ...freshRunnerState("organize"), lastResult: "no_change", lastRunEndedAt: base - 5 * 60_000, frictionStreak: 2, nextRunAt: base + 10 * 60_000 });
  saveRunnerState(root, freshRunnerState("readme"));
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const lines = res.stdout.trimEnd().split("\n");
  assert.equal(lines.find((l) => l.startsWith("feature — ")), "feature — idle — last: no change 5m ago · cut off ×2");
  assert.equal(lines.find((l) => l.startsWith("bugfix — ")), "bugfix — idle — last: no change 5m ago · next run: 10m", "a streak of 1 appends nothing");
  assert.equal(lines.find((l) => l.startsWith("improve — ")), "improve — idle — last: no change 5m ago · cut off ×3");
  assert.equal(lines.find((l) => l.startsWith("clean — ")), "clean — idle — last: no change 5m ago · cut off ×2 · next run: 10m", "the cut-off fragment sits between the last outcome and the next-run fragment");
  assert.equal(lines.find((l) => l.startsWith("plan — ")), "plan — idle — last: no change 5m ago · no change ×4", "a plain no-change streak at 2+ wins over nothing when cut-off is absent");
  assert.equal(lines.find((l) => l.startsWith("readme — ")), "readme — idle");
  assert.equal(lines.find((l) => l.startsWith("coverage — ")), "coverage — idle — last: no change 5m ago · self-check reverted ×2 · next run: 10m", "the reverted fragment sits between the last outcome and the next-run fragment");
  assert.equal(lines.find((l) => l.startsWith("organize — ")), "organize — idle — last: no change 5m ago · high friction ×2 · next run: 10m", "the friction fragment sits between the last outcome and the next-run fragment");
});

test("a last result with terminal control characters renders them stripped", async () => {
  const root = tmpdir();
  await initProject(root, "team last-outcome controls fixture");
  saveRunnerState(root, { ...freshRunnerState("feature"), lastResult: "error\x1b[31m" as never });
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const line = res.stdout.trimEnd().split("\n").find((l) => l.startsWith("feature — "))!;
  assert.ok(!line.includes("\x1b"), `escape stripped: ${JSON.stringify(line)}`);
  assert.match(line, /^feature — idle — last: error/);
});

test("a passed check whose covered head is behind main's tip renders tip advanced", async () => {
  const root = tmpdir();
  await initProject(root, "team tip-advanced fixture");
  const covered = sh(root, "git", "rev-parse", "main");
  fs.writeFileSync(path.join(root, "advance.md"), "advance\n");
  sh(root, "git", "add", "-A");
  sh(root, "git", "commit", "-m", "advance");
  const checkedAt = Date.now() - 59 * 60_000;
  writeEvents(root, [
    { source: "merge", type: "build_check", scope: "merge", status: "passed", script: "npm test", ts: checkedAt },
    { source: "lander", type: "merge_done", commit: covered, ts: checkedAt + 1 },
  ]);
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const header = res.stdout.split("\n")[0]!;
  assert.match(header, /full check green at /, "the verdict is the same wording as tumwater status");
  assert.match(header, /tip advanced/, "a green whose covered head is behind main's tip is flagged");
});

test("a fresh green renders next in …; a green past its interval renders due now", async () => {
  const root = tmpdir();
  await initProject(root, "team next-in fixture");
  writeEvents(root, [
    { source: "merge", type: "build_check", scope: "merge", status: "passed", script: "npm test", ts: Date.now() - 3 * 60_000 },
  ]);
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout.split("\n")[0]!, /next in \d+[smhd]/, "a fresh green quotes its next due");

  const root2 = tmpdir();
  await initProject(root2, "team due-now fixture");
  writeEvents(root2, [
    { source: "merge", type: "build_check", scope: "merge", status: "passed", script: "npm test", ts: Date.now() - 61 * 60_000 },
  ]);
  const res2 = run(["status"], root2);
  assert.equal(res2.status, 0, res2.stderr);
  assert.match(res2.stdout.split("\n")[0]!, /due now/, "a green past its interval reads due now");
});

test("a live cleared red renders cleared at <sha> · full check running and never green", async () => {
  const root = tmpdir();
  await initProject(root, "team cleared fixture");
  const clearedSha = sh(root, "git", "rev-parse", "main");
  writeEvents(root, [
    { source: "tumwater", type: "main_check", cleared: true, sha: clearedSha, status: "passed", ts: Date.now() - 60_000 },
  ]);
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const header = res.stdout.split("\n")[0]!;
  assert.match(header, new RegExp(`cleared at ${clearedSha.slice(0, 8)} · full check running`));
  assert.doesNotMatch(header, /green/, "no verdict word is read for a cleared red");
});

test("a red check with no main_culprit still renders the verdict with no failing: text", async () => {
  const root = tmpdir();
  await initProject(root, "team no-culprit fresh fixture");
  writeEvents(root, [
    { source: "merge", type: "build_check", scope: "merge", status: "failed", script: "npm test", ts: Date.now() - 5 * 60_000 },
  ]);
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const header = res.stdout.split("\n")[0]!;
  assert.match(header, /full check red at /, "the verdict renders without a culprit");
  assert.doesNotMatch(header, /failing:/, "no failing names without a culprit");
});

test("a running team with a checkout build names it in the header", async () => {
  const root = tmpdir();
  await initProject(root, "team build checkout fixture");
  writeOrchestratorMarker(root, [], { build: { sha: "a".repeat(40), builtAt: 1 } });
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const header = res.stdout.split("\n")[0]!;
  assert.match(header, /^team: running · build aaaaaaaa · budget: .*? · bootstrap: 0\/5 plans done · main check/, "the checkout build leads with its short sha");
});

test("a running team with a release build names the version with the commit in a parenthetical", async () => {
  const root = tmpdir();
  await initProject(root, "team build release fixture");
  writeOrchestratorMarker(root, [], { build: { sha: "a".repeat(40), builtAt: 1, release: "0.13.1" } });
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const header = res.stdout.split("\n")[0]!;
  assert.match(header, /version 0\.13\.1 \(build aaaaaaaa\)/, "a release build leads with its version and keeps the commit");
});

test("a running team with a stale build carries the update-available suffix", async () => {
  const root = tmpdir();
  await initProject(root, "team build stale fixture");
  writeOrchestratorMarker(root, [], { build: { sha: "a".repeat(40), builtAt: 1, stale: true, aheadCommits: 2 } });
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const header = res.stdout.split("\n")[0]!;
  assert.match(header, /build aaaaaaaa — update available \(2 commits behind\)/, "the stale build carries the update-available suffix");
});

test("a running team with no build stamp prints the header it prints today", async () => {
  const root = tmpdir();
  await initProject(root, "team build none fixture");
  writeOrchestratorMarker(root, []);
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const header = res.stdout.split("\n")[0]!;
  assert.match(header, /^team: running · budget: .*? · bootstrap: 0\/5 plans done · main check/, "no build stamp leaves no empty separator");
  assert.doesNotMatch(header, / ·  · /, "no doubled separator");
});

test("a claim-less idle role names its next run; a due role gains nothing", async () => {
  const root = tmpdir();
  await initProject(root, "team next-run fixture");
  writeOrchestratorMarker(root, []);
  const base = Date.now();
  saveRunnerState(root, { ...freshRunnerState("feature"), lastResult: "no_change", lastRunEndedAt: base - 5 * 60_000, nextRunAt: base + 10 * 60_000 });
  saveRunnerState(root, { ...freshRunnerState("bugfix"), lastResult: "no_change", lastRunEndedAt: base - 5 * 60_000, nextRunAt: base + 10 * 60_000, backoffSeconds: 10 });
  saveRunnerState(root, { ...freshRunnerState("improve"), nextRunAt: base - 60_000 });
  saveRunnerState(root, { ...freshRunnerState("readme"), recentOutcomes: "n".repeat(15), nextRunAt: base - 60_000 });
  saveRunnerState(root, freshRunnerState("plan"));
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const lines = res.stdout.trimEnd().split("\n");
  assert.equal(lines.find((l) => l.startsWith("feature — ")), "feature — idle — last: no change 5m ago · next run: 10m");
  assert.equal(lines.find((l) => l.startsWith("bugfix — ")), "bugfix — idle — last: no change 5m ago · next run: sleeping 10m");
  assert.equal(lines.find((l) => l.startsWith("improve — ")), "improve — idle", "a nextRunAt in the past with no yield gap gains no suffix");
  assert.equal(lines.find((l) => l.startsWith("readme — ")), "readme — idle · next run: now ×4", "a due-but-yield-stretched role keeps the suffix");
  assert.equal(lines.find((l) => l.startsWith("plan — ")), "plan — idle", "a due role with no lastResult gains nothing");
});

test("a claim-holding, running or paused role gains no next-run suffix", async () => {
  const root = tmpdir();
  await initProject(root, "team next-run hold fixture");
  writeOrchestratorMarker(root, []);
  const title = "a claimed title";
  saveRunnerState(root, { ...freshRunnerState("feature"), claim: { file: "PLANS.md", key: "k", title, at: Date.now() - 60_000, source: "assigned" }, nextRunAt: Date.now() + 10 * 60_000 });
  saveRunnerState(root, { ...freshRunnerState("bugfix"), nextRunAt: Date.now() + 10 * 60_000 });
  saveRunnerState(root, { ...freshRunnerState("improve"), running: true, nextRunAt: Date.now() + 10 * 60_000 });
  saveRunnerState(root, { ...freshRunnerState("plan"), nextRunAt: Date.now() + 10 * 60_000 });
  const { pauseRole } = await import("../src/team/team-state.js");
  pauseRole(root, "plan");
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const lines = res.stdout.trimEnd().split("\n");
  assert.equal(lines.find((l) => l.startsWith("feature — ")), `feature — idle — ${title} · claimed 1m ago`, "a claim-holding role line is unchanged");
  assert.equal(lines.find((l) => l.startsWith("bugfix — ")), "bugfix — idle · next run: 10m", "a claim-less idle role line gains the suffix");
  assert.match(lines.find((l) => l.startsWith("improve — "))!, /^improve — running/, "a running role gains no suffix");
  assert.equal(lines.find((l) => l.startsWith("plan — ")), "plan — paused", "a paused role gains no suffix");
});

test("a stopped team renders every role line byte-identically, with no next-run suffix", async () => {
  const root = tmpdir();
  await initProject(root, "team stopped next-run fixture");
  const base = Date.now();
  saveRunnerState(root, { ...freshRunnerState("feature"), lastResult: "changed", lastRunEndedAt: base - 5 * 60_000, nextRunAt: base + 10 * 60_000 });
  saveRunnerState(root, { ...freshRunnerState("bugfix"), nextRunAt: base + 10 * 60_000 });
  saveRunnerState(root, freshRunnerState("readme"));
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const lines = res.stdout.trimEnd().split("\n");
  assert.match(lines.find((l) => l.startsWith("feature — "))!, /^feature — idle — last: merged 5m ago$/);
  assert.equal(lines.find((l) => l.startsWith("bugfix — ")), "bugfix — idle");
  assert.equal(lines.find((l) => l.startsWith("readme — ")), "readme — idle");
});

test("an idle cap-held role names the cap gate and drops its next-run suffix", async () => {
  const root = tmpdir();
  await initProject(root, "team cap hold fixture");
  writeOrchestratorMarker(root, []);
  const cfg = structuredClone(loadConfig(root)) as unknown as Record<string, unknown>;
  cfg.maxDailyCostUsdPerRole = { clean: 1 };
  writeConfig(root, cfg as never);
  const now = Date.now();
  saveRunnerState(root, { ...spentRunnerState("clean", 1.25, now), lastResult: "changed", lastRunEndedAt: now - 5 * 60_000, nextRunAt: now + 10 * 60_000 });
  saveRunnerState(root, { ...freshRunnerState("bugfix"), lastResult: "no_change", lastRunEndedAt: now - 5 * 60_000, nextRunAt: now + 10 * 60_000 });
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const lines = res.stdout.trimEnd().split("\n");
  assert.equal(lines.find((l) => l.startsWith("clean — ")), "clean — waiting: daily cap spent — last: merged 5m ago", "a cap-held idle role names the gate and keeps its last outcome, with no next-run suffix");
  assert.equal(lines.find((l) => l.startsWith("bugfix — ")), "bugfix — idle — last: no change 5m ago · next run: 10m", "an unheld idle role keeps its line unchanged");
});

test("an idle privately-quiet role names the quiet window end, same as tumwater status", async () => {
  const root = tmpdir();
  await initProject(root, "team quiet hold fixture");
  writeOrchestratorMarker(root, []);
  const hm = (d: Date): string => {
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const start = new Date(Date.now() - 30 * 60_000);
  const end = new Date(Date.now() + 30 * 60_000);
  const cfg = structuredClone(loadConfig(root)) as unknown as Record<string, unknown>;
  cfg.quietHoursPerRole = { clean: `${hm(start)}-${hm(end)}` };
  writeConfig(root, cfg as never);
  const now = Date.now();
  saveRunnerState(root, { ...freshRunnerState("clean"), lastResult: "changed", lastRunEndedAt: now - 5 * 60_000, nextRunAt: now + 10 * 60_000 });
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const lines = res.stdout.trimEnd().split("\n");
  assert.equal(lines.find((l) => l.startsWith("clean — ")), `clean — quiet until ${hm(end)} — last: merged 5m ago`, "a quiet-held idle role names the gate's end time with no next-run suffix");
});

test("a stopped team prints every non-running role as idle with no hold names", async () => {
  const root = tmpdir();
  await initProject(root, "team stopped hold fixture");
  const cfg = structuredClone(loadConfig(root)) as unknown as Record<string, unknown>;
  cfg.maxDailyCostUsdPerRole = { clean: 1 };
  writeConfig(root, cfg as never);
  const now = Date.now();
  saveRunnerState(root, { ...spentRunnerState("clean", 1.25, now), lastResult: "changed", lastRunEndedAt: now - 5 * 60_000 });
  const res = run(["status"], root);
  assert.equal(res.status, 0, res.stderr);
  const lines = res.stdout.trimEnd().split("\n");
  assert.equal(lines.find((l) => l.startsWith("clean — ")), "clean — idle — last: merged 5m ago", "a stopped team renders the held role as idle");
});
