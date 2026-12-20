import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { repoRoot } from "./helpers/repo-root.js";
import { tsFilesUnder } from "./helpers/ts-files.js";
import { policyOffenderLine, reportPolicyOffenders } from "../src/build/policy-offenders.js";

// The slow-check lesson as a gate. An assertion that puts a fixed ceiling on a measured real
// time passes on an idle host and fails only under load — the archived shape: a 300ms SIGKILL
// bound landed at 1583ms under full-suite CPU load. The family's fixes widened bounds, but
// nothing read for the shape, so the next test could add a narrow ceiling again. This scan is
// the preventive member of the quality-gate family (comment-width, exports, backlog-structure):
// a bare integer millisecond ceiling on a timing binding is an offender unless the line names
// its boundedness contract with a trailing `timing-bound-ok` marker. src/review/known-flakes.ts
// is the reactive counterpart — it quarantines a headline after a flake fires; this stops the
// shape being written at all. Test-side only, node built-ins, no new dependency.

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));

// A timing binding: the elapsed/duration family's exact names, or any `*Ms` name. The
// lookbehind keeps the shape bare-identifier — `p.queuedAtMs < 60_000` is a member access
// inside a relative computation (`now - p.queuedAtMs`), not a binding held against a ceiling,
// so it is not an offender. The trailing lookaheads keep the right side a bare integer
// literal: `elapsed < 10 * 60_000` is one arm of a both-bounded window, not a bare ceiling,
// and `0x10` is not an integer literal at all.
const TIMING_CEILING =
  /(?<![.\w$])(elapsed|duration|latency|took|spent|[A-Za-z_$][A-Za-z0-9_$]*Ms)\s*<=?\s*\d[\d_]*(?![\w$.])(?!\s*[*+\-/])/;

// A comment line is prose, not an assertion: a comment that names the shape (as this policy's
// own records must) is not an offender. A line whose trimmed text starts with `//`, `/*`, or
// `*` is a comment line; a trailing comment on a code line still leaves the line an assertion.
function isCommentLine(line: string): boolean {
  const trimmed = line.trimStart();
  return trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("*");
}

function ceilingOffenders(text: string): { number: number; line: string }[] {
  const offenders: { number: number; line: string }[] = [];
  text.split("\n").forEach((line, i) => {
    if (isCommentLine(line)) return;
    if (!TIMING_CEILING.test(line)) return;
    if (line.includes("timing-bound-ok")) return;
    offenders.push({ number: i + 1, line });
  });
  return offenders;
}

// The offender names the file repo-relative and the line, like the other scans: the failing
// test names and policy-offender lines are compared across worktrees, so an absolute path
// would make the same offender read as a different one in each tree.
function offendersInFile(root: string, file: string): string[] {
  const rel = path.relative(root, file).split(path.sep).join("/");
  const text = fs.readFileSync(file, "utf8");
  return ceilingOffenders(text).map(({ number }) => `${rel}:${number}`);
}

const POLICY_TITLE =
  "no test assertion puts a bare integer millisecond ceiling on a timing binding without a " +
  "timing-bound-ok marker";

/** The scan's one-line remedy: reportPolicyOffenders prints it as `fix: <remedy>` before the
 * offender lines, so a run that trips the scan learns the fix from the failure itself. Shared
 * with the report test below so the pinned `fix:` line cannot drift from what the scan prints. */
const FIX_REMEDY =
  "a fixed ceiling on an elapsed/duration/*Ms binding passes on an idle host and flakes under " +
  "load — name the boundedness contract with a trailing // timing-bound-ok: <why> marker, or " +
  "compare against a relative or logical bound instead";

test(POLICY_TITLE, () => {
  const root = repoRoot(TEST_DIR);
  const offenders: string[] = [];
  for (const file of tsFilesUnder(path.join(root, "test"))) {
    if (!file.endsWith(".test.ts")) continue;
    offenders.push(...offendersInFile(root, file));
  }
  // Name each offender as its own failing test, so a new offender on a red main is
  // distinguishable from main's own (the aggregate name alone hid it; BUGS.md 2026-11-05).
  for (const offender of offenders) {
    test(`violation ${offender}`, () => {
      assert.ok(false, `unmarked fixed timing ceiling: ${offender}`);
    });
  }
  // The offender lines themselves (policy-offenders.ts) print before the assertion fails, so
  // the check's complete output carries the list as well as this diff (BUGS.md 2026-11-08).
  reportPolicyOffenders(POLICY_TITLE, offenders, FIX_REMEDY);
  assert.deepEqual(offenders, []);
});

test("timingOffenders flags bare fixed-ceiling timing assertions only", () => {
  // The planted shape, built by parts so this file's own source never holds the pattern the
  // scan reads for: an unmarked ceiling is an offender; the same line carrying a trailing
  // timing-bound-ok marker is not. A relative before/after bracket, a both-bounded window,
  // a member access inside a relative computation, and a comment naming the shape are not.
  const LT = "<";
  const ceiling = (binding: string, ms: number, marker = ""): string =>
    `assert.ok(${binding} ${LT} ${ms})${marker}`;
  const sample = [
    ceiling("elapsed", 1500),
    ceiling("elapsed", 1500, " // timing-bound-ok: the probe was not bounded"),
    ceiling("handoffMs", 20_000),
    "rows[0].atMs < rows[1].atMs",
    "elapsed >= 9 * 60_000 && elapsed < 10 * 60_000",
    "assert.ok(now - p.queuedAtMs < 60_000)",
    "// " + ceiling("elapsed", 1500),
  ].join("\n");
  const offenders = ceilingOffenders(sample);
  assert.deepEqual(
    offenders.map(({ number }) => number),
    [1, 3],
    `flagged lines: ${JSON.stringify(offenders)}`,
  );
});

test("a trailing timing-bound-ok marker exempts only the line it sits on", () => {
  const marked = "assert.ok(elapsed " + "<" + " 1500); // timing-bound-ok: bounded probe";
  const unmarked = "assert.ok(elapsed " + "<" + " 1500);";
  assert.deepEqual(ceilingOffenders(marked), []);
  assert.deepEqual(
    ceilingOffenders(unmarked).map(({ number }) => number),
    [1],
  );
});

test("this scan reports each offender on a machine-readable policy-offender line", () => {
  // The scan must emit its own exact failing-test title with the shared prefix, or
  // runBuildCheck's failingOffenders never lists this scan's offenders for later attribution
  // (policy-offenders.ts).
  const line = policyOffenderLine(POLICY_TITLE, "test/a.test.ts:10");
  assert.ok(
    line.startsWith(`tumwater-policy-offender\t${POLICY_TITLE}\t`),
    `contracted line: ${line}`,
  );
  assert.ok(line.endsWith("test/a.test.ts:10"), `contracted line: ${line}`);
});

test("a planted unmarked ceiling makes the scan's report carry its fix line first", (t) => {
  // The fixture's offender, computed exactly as the scan computes it, reported through the
  // same call: the `fix:` line leads, then one machine-readable line per offender.
  const printed: string[] = [];
  t.mock.method(console, "log", (line: string) => {
    printed.push(line);
  });
  const LT = "<";
  const offenders = ceilingOffenders(`assert.ok(elapsed ${LT} 1500)`).map(
    ({ number }) => `fixture.test.ts:${number}`,
  );
  assert.deepEqual(offenders, ["fixture.test.ts:1"]);
  reportPolicyOffenders(POLICY_TITLE, offenders, FIX_REMEDY);
  assert.deepEqual(printed, [
    `fix: ${FIX_REMEDY}`,
    policyOffenderLine(POLICY_TITLE, "fixture.test.ts:1"),
  ]);
});
