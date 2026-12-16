import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";
import { tmpdir, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { policyOffenderLine, reportPolicyOffenders } from "../src/build/policy-offenders.js";
import assert from "node:assert/strict";

test("a test process that used tmpdir() leaves no temp dir behind at exit", () => {
  const fixturesPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "repo-fixtures.js");
  const script = `
    import fs from "node:fs";
    import path from "node:path";
    import { tmpdir, makeRepo } from ${JSON.stringify(pathToFileURL(fixturesPath).href)};
    const dir = tmpdir();
    const repo = makeRepo();
    fs.writeFileSync(path.join(repo, "leftover.txt"), "x");
    console.log(JSON.stringify({ dir, repo }));
  `;
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.equal(child.error, undefined, `child failed to run: ${child.error}`);
  assert.equal(child.status, 0, `child exited ${child.status}: ${child.stderr}`);

  const { dir, repo } = JSON.parse(child.stdout.trim()) as { dir: string; repo: string };
  // Both dirs are unique, nested under one per-run root directly under the OS temp dir.
  assert.notEqual(dir, repo);
  const runRoot = path.dirname(dir);
  assert.equal(path.dirname(repo), runRoot, "tmpdir() and makeRepo() share one per-run root");
  assert.ok(
    runRoot.startsWith(path.join(os.tmpdir(), "tumwater-test-run-")),
    `run root ${runRoot} sits under the OS temp dir`,
  );
  // The exit teardown removed the whole run root — before the fix neither dir was ever removed.
  assert.equal(fs.existsSync(dir), false, `tmpdir() result survived process exit: ${dir}`);
  assert.equal(fs.existsSync(repo), false, `makeRepo() result survived process exit: ${repo}`);
  assert.equal(fs.existsSync(runRoot), false, `per-run root survived process exit: ${runRoot}`);
});

const TMPDIR_GUARD_TITLE = "every test file creates temp dirs through tmpdir(), never a raw mkdtempSync under os.tmpdir()";

test(TMPDIR_GUARD_TITLE, () => {
  // The suite runs compiled from dist/test, so the source test files sit two levels up; run from
  // test/ itself they sit beside this module. Scanning dist/test for .test.ts found none, which
  // made the guard vacuous.
  const here = path.dirname(fileURLToPath(import.meta.url));
  const testDir = fs.existsSync(path.join(here, "repo-fixtures.test.ts")) ? here : path.resolve(here, "..", "..", "test");
  // Built by joining so this guard's own source does not contain the pattern it forbids.
  const needle = ["mkdtempSync(path.join(", "os.tmpdir()"].join("");
  const offenders: string[] = [];
  for (const name of fs.readdirSync(testDir)) {
    if (!name.endsWith(".test.ts")) continue;
    const text = fs.readFileSync(path.join(testDir, name), "utf8");
    if (text.includes(needle)) offenders.push(`test/${name}`);
  }
  // Registered in POLICY_SCANS (test/affected-tests.ts), this guard is force-run by the budgeted
  // gate, so it follows the sibling scans' offender contract: name each offender as its own
  // failing test, so a change's own offender is not excused as main's known failure when main is
  // already red on this guard's aggregate (the aggregate name alone hid it; BUGS.md 2026-11-05).
  for (const offender of offenders) {
    test(`violation ${offender}`, () => {
      assert.ok(false, `temp dir created outside the per-run root: ${offender}`);
    });
  }
  // And one machine-readable offender line each (policy-offenders.ts), so the check's complete
  // output carries the offender list beside this diff (BUGS.md 2026-11-08).
  reportPolicyOffenders(
    TMPDIR_GUARD_TITLE,
    offenders,
    "create the temp dir through tmpdir() from test/fixtures/repo-fixtures.ts, never by calling " +
      "mkdtempSync directly under the OS temp dir",
  );
  assert.deepEqual(offenders, [],
    `temp dirs created outside the per-run root leak into the system temp dir; use tmpdir() from fixtures/repo-fixtures.ts in: ${offenders.join(", ")}`);
});

test("this scan reports each offender on a machine-readable policy-offender line", () => {
  // The guard's own exact failing-test title must ride the shared prefix, or runBuildCheck's
  // failingOffenders never lists this scan's offenders for attribution (policy-offenders.ts).
  const line = policyOffenderLine(TMPDIR_GUARD_TITLE, "test/a.test.ts");
  assert.ok(line.startsWith(`tumwater-policy-offender\t${TMPDIR_GUARD_TITLE}\t`), `contracted line: ${line}`);
  assert.ok(line.endsWith("test/a.test.ts"), `contracted line: ${line}`);
});

test("writeBacklogFile renders the canonical backlog skeleton per file", () => {
  const root = tmpdir();
  writeBacklogFile(root, "PLANS.md", [
    { heading: "## Planned", body: "### A plan\n\nBody line." },
    { heading: "## Done" },
  ]);
  // Title, blank, heading, blank, body, blank, next heading — the exact bytes the hand-rolled
  // fixtures pinned before the helper existed.
  assert.equal(
    fs.readFileSync(path.join(root, "PLANS.md"), "utf8"),
    "# Plans\n\n## Planned\n\n### A plan\n\nBody line.\n\n## Done\n\n_None yet._\n",
  );
  // A section with no body renders the canonical placeholder; each file gets its own title.
  writeBacklogFile(root, "BUGS.md", [{ heading: "## Open" }]);
  assert.equal(
    fs.readFileSync(path.join(root, "BUGS.md"), "utf8"),
    "# Bugs\n\n## Open\n\n_None yet._\n",
  );
  // A body's edge blanks are trimmed away — the parsers trim them right back, and the
  // skeleton's own blank lines are the helper's job, not the body's.
  writeBacklogFile(root, "QUESTIONS.md", [{ heading: "## Answered", body: "\n### Q1\n\n" }]);
  assert.equal(
    fs.readFileSync(path.join(root, "QUESTIONS.md"), "utf8"),
    "# Questions\n\n## Answered\n\n### Q1\n",
  );
});


test("two initializedRepo() calls in one process return repos with different HEAD SHAs, same tracked file list and README.md bytes, and neither holds the run root path", async () => {
  const { initializedRepo, sh, headSha } = await import("./fixtures/repo-fixtures.js");
  const a = await initializedRepo();
  const b = await initializedRepo();
  assert.notEqual(a, b);
  assert.notEqual(headSha(a), headSha(b));
  const tracked = (dir: string) => sh(dir, "git", "ls-files").split("\n").filter(Boolean);
  assert.deepEqual(tracked(a), tracked(b));
  assert.equal(fs.readFileSync(path.join(a, "README.md"), "utf8"), fs.readFileSync(path.join(b, "README.md"), "utf8"));
  assert.equal(sh(a, "git", "status", "--porcelain"), "");
  assert.equal(sh(b, "git", "status", "--porcelain"), "");
  // a is `<runRoot>/<prefix><random>/project`, so two dirnames up is the per-process run
  // root: no file under either copy may hold that path (the template's path included). Check
  // its realpath too — on macOS os.tmpdir() is a symlink, and a writer could resolve it.
  const runRoot = path.dirname(path.dirname(a));
  const roots = [runRoot, fs.realpathSync(runRoot)];
  function walk(dir: string): string | null {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        const r = walk(p);
        if (r) return r;
      } else {
        try {
          const text = fs.readFileSync(p, "utf8");
          if (roots.some((root) => text.includes(root))) return p;
        } catch {
          // unreadable — ignore
        }
      }
    }
    return null;
  }
  assert.equal(walk(a), null, "copy A holds no absolute path");
  assert.equal(walk(b), null, "copy B holds no absolute path");
});

test("initializedRepo uses the template (one amend per copy), not a full initProject", async () => {
  const fixtures = await import("./fixtures/repo-fixtures.js");
  // Build the per-process template before installing the shim, so the log below carries only
  // the per-copy work whatever subset of this file the runner selects.
  await fixtures.initializedRepo();
  const logFile = path.join(tmpdir("git-log-"), "git.log");
  const restore = fixtures.loggingGit(logFile);
  try {
    const a = await fixtures.initializedRepo();
    const b = await fixtures.initializedRepo();
    const c = await fixtures.initializedRepo();
    const text = fs.readFileSync(logFile, "utf8");
    // A copy is exactly one `git commit --amend` spawn. A full per-test initProject would
    // spawn its own non-amend commit instead, so pin both the count and the form.
    const commits = text.split("\n").filter((l) => l.includes("commit"));
    assert.equal(commits.length, 3, `expected one commit spawn per copy, saw: ${commits.join(" | ")}`);
    assert.ok(commits.every((l) => l.includes("--amend")), `every copy's commit must be the template amend, saw: ${commits.join(" | ")}`);
    assert.notEqual(fixtures.headSha(a), fixtures.headSha(b));
    assert.notEqual(fixtures.headSha(b), fixtures.headSha(c));
  } finally {
    restore();
  }
});
