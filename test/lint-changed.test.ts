import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeScript } from "./fakes/fake-commands.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";

// scripts/lint-changed.mjs, the gate's lint step. With `--alongside` it runs the gate's test step
// while eslint works and prints eslint's held report after the tests. Each case runs a copy of the
// script beside stub dist/ modules (the changed-file list and lint targets are test/
// affected-tests.ts's job, pinned there) with a fake eslint on PATH, so only the orchestration is
// under test: both run at once, the report comes last, and the exit status is the command's when
// it failed, else eslint's.

const SCRIPT = fileURLToPath(new URL("../../scripts/lint-changed.mjs", import.meta.url));

/** A checkout-shaped temp dir holding the script, its two dist/ imports as stubs (the changed
 * files come from LINT_TEST_CHANGED), and a fake eslint that drops `$LINT_MARK`, prints its argv
 * (and the narrowed tsconfig it was handed, if any) and exits `$LINT_EXIT`. */
function lintRoot(): { script: string; bin: string; mark: string } {
  const root = tmpdir();
  fs.mkdirSync(path.join(root, "scripts"));
  fs.mkdirSync(path.join(root, "dist", "test"), { recursive: true });
  fs.mkdirSync(path.join(root, "bin"));
  fs.writeFileSync(path.join(root, "package.json"), '{"type":"module"}\n');
  fs.copyFileSync(SCRIPT, path.join(root, "scripts", "lint-changed.mjs"));
  fs.writeFileSync(path.join(root, "dist", "test", "affected-tests.js"), "export const gateLintTargets = (files) => files;\n");
  fs.writeFileSync(
    path.join(root, "dist", "test", "test-runner.js"),
    'export const changedSinceBase = () => ({ files: JSON.parse(process.env.LINT_TEST_CHANGED ?? "[]") });\n',
  );
  writeScript(
    path.join(root, "bin", "eslint"),
    'touch "$LINT_MARK"\necho "eslint-report $*"\n' +
      '[ -n "$TUMWATER_LINT_TSCONFIG" ] && echo "tsconfig $TUMWATER_LINT_TSCONFIG $(cat "$TUMWATER_LINT_TSCONFIG")"\n' +
      'exit "${LINT_EXIT:-0}"',
  );
  return { script: path.join(root, "scripts", "lint-changed.mjs"), bin: path.join(root, "bin"), mark: path.join(root, "linted") };
}

/** The test step stand-in: wait (bounded) for eslint's mark, so it passes only when eslint runs
 * while it does, then print and exit `$CMD_EXIT`. */
const COMMAND = [
  "-e",
  "const fs=require('fs');const end=Date.now()+20000;" +
    "(function wait(){if(fs.existsSync(process.env.LINT_MARK)){console.log('tests-output');process.exit(Number(process.env.CMD_EXIT))}" +
    "if(Date.now()>end){console.log('eslint never ran alongside');process.exit(9)}setTimeout(wait,10)})()",
];

function runAlongside(env: Record<string, string>): { status: number | null; stdout: string } {
  const { script, bin, mark } = lintRoot();
  const r = spawnSync(process.execPath, [script, "--alongside", process.execPath, ...COMMAND], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`, LINT_MARK: mark, LINT_TEST_CHANGED: '["a.ts"]', CMD_EXIT: "0", ...env },
  });
  return { status: r.status, stdout: r.stdout };
}

test("lint-changed --alongside runs eslint while the command runs and prints its report after the command's output", () => {
  const r = runAlongside({});
  assert.equal(r.status, 0, r.stdout);
  const lines = r.stdout.trim().split("\n");
  assert.deepEqual(lines, ["lint: 1 changed file(s)", "tests-output", "eslint-report --cache --no-warn-ignored a.ts", "lint: clean"]);
});

test("lint-changed hands eslint a tsconfig rooted at the changed src/test TypeScript files only", () => {
  const r = runAlongside({ LINT_TEST_CHANGED: '["src/a.ts","README.md","test/b.test.ts","scripts/c.mjs"]' });
  assert.equal(r.status, 0, r.stdout);
  const line = r.stdout.split("\n").find((l) => l.startsWith("tsconfig "));
  assert.ok(line, r.stdout);
  const [, file, ...json] = line.split(" ");
  assert.match(file!, /[/\\]dist[/\\]lint-tsconfig\.json$/, "a fixed path beside the build, so eslint's config-hashed cache stays warm");
  assert.deepEqual(JSON.parse(json.join(" ")), {
    extends: "../tsconfig.json",
    include: [],
    files: ["../src/a.ts", "../test/b.test.ts"],
  });
});

test("lint-changed hands eslint no tsconfig when no changed file is src/test TypeScript", () => {
  const r = runAlongside({ LINT_TEST_CHANGED: '["README.md"]', TUMWATER_LINT_TSCONFIG: "/inherited/tsconfig.json" });
  assert.equal(r.status, 0, r.stdout);
  assert.doesNotMatch(r.stdout, /^tsconfig /m, "an inherited path is dropped, so eslint uses its project service");
});

test("lint-changed --alongside exits with the command's status when it failed, else with eslint's", () => {
  const lintFailed = runAlongside({ LINT_EXIT: "1" });
  assert.equal(lintFailed.status, 1);
  assert.match(lintFailed.stdout, /lint: failed/);
  const both = runAlongside({ LINT_EXIT: "1", CMD_EXIT: "3" });
  assert.equal(both.status, 3, "the test step's own failure wins");
  assert.equal(runAlongside({ CMD_EXIT: "4" }).status, 4);
});

test("lint-changed --alongside with nothing to lint runs just the command", () => {
  const { script, bin, mark } = lintRoot();
  fs.writeFileSync(mark, ""); // the command's wait needs the mark eslint would have dropped
  const r = spawnSync(process.execPath, [script, "--alongside", process.execPath, ...COMMAND], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`, LINT_MARK: mark, LINT_TEST_CHANGED: "[]", CMD_EXIT: "5" },
  });
  assert.equal(r.status, 5);
  assert.deepEqual(r.stdout.trim().split("\n"), ["lint: no changed file to lint", "tests-output"]);
});

// A signal-killed child (OOM, external kill) has no exit code: the wrapper still exits 1, but
// stderr names the signal and what died, so the death is never silent.

test("lint-changed --alongside names the signal when the test step is killed by a signal", () => {
  const { script, bin, mark } = lintRoot();
  const r = spawnSync(
    process.execPath,
    [script, "--alongside", process.execPath, "-e", "process.kill(process.pid, \"SIGKILL\")"],
    {
      encoding: "utf8",
      env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`, LINT_MARK: mark, LINT_TEST_CHANGED: '["a.ts"]' },
    },
  );
  assert.equal(r.status, 1);
  assert.match(r.stderr, /the test step was killed by SIGKILL; no exit code to propagate/);
  assert.match(r.stdout, /lint: clean/, "eslint itself finished cleanly; the command's death is the failure");
});

test("lint-changed --alongside names the signal when eslint itself is killed by a signal", () => {
  const { script, bin, mark } = lintRoot();
  // An eslint stand-in that dies by SIGKILL before it writes any report.
  writeScript(path.join(bin, "eslint"), "kill -9 $$\n");
  const r = spawnSync(
    process.execPath,
    [script, "--alongside", process.execPath, "-e", "process.exit(0)"],
    {
      encoding: "utf8",
      env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`, LINT_MARK: mark, LINT_TEST_CHANGED: '["a.ts"]' },
    },
  );
  assert.equal(r.status, 1);
  assert.match(r.stderr, /eslint was killed by SIGKILL; no exit code to propagate/);
  assert.match(r.stdout, /lint: failed \(no report\)/, "no report exists to point above");
});

test("lint-changed without --alongside names the signal when eslint is killed by a signal", () => {
  const { script, bin, mark } = lintRoot();
  writeScript(path.join(bin, "eslint"), "kill -9 $$\n");
  const r = spawnSync(process.execPath, [script], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`, LINT_MARK: mark, LINT_TEST_CHANGED: '["a.ts"]' },
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /eslint was killed by SIGKILL; no exit code to propagate/);
});
