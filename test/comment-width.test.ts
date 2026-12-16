import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { repoRoot } from "./helpers/repo-root.js";
import { tsFilesUnder } from "./helpers/ts-files.js";
import { policyOffenderLine, reportPolicyOffenders } from "../src/build/policy-offenders.js";

// Comments in this tree wrap at 100 columns; code lines have no limit. This test makes that
// a deterministic gate: a new long comment line fails the commit that adds it, and the clean
// role stops hand-sweeping the theme with ad hoc greps. ESLint's core max-len is deprecated
// (removed in ESLint 11) and its replacement would be a new dependency, which PRINCIPLES.md
// rules out, so this is a node:test file like test/exports.test.ts.

const MAX_COMMENT_COLUMNS = 100;

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));

// A line is a comment line when its trimmed text starts with `//`, or when it lies inside a
// block comment. Block comments are tracked with one flag per file: a line whose trimmed text
// starts with `/*` opens the block (outside an open block), and the first `*/` on that line or
// a later one closes it. That keeps a `* …` markdown bullet inside a template literal (as prompt
// text could hold) out of scope. Width is in code points ([...line].length), so an em dash
// counts as one column, as a terminal shows it. A line that starts with `/*` while a block is
// already open is a `nested` offender: a rewrap that left a stray `/**` at the start of an
// overflow line, which the width check alone cannot see.
interface Offender {
  number: number;
  text: string;
  kind: "cols" | "nested";
}

function commentOffenders(text: string): Offender[] {
  const offenders: Offender[] = [];
  let inBlock = false;
  text.split("\n").forEach((line, i) => {
    const trimmed = line.trimStart();
    if (inBlock || trimmed.startsWith("//") || trimmed.startsWith("/*")) {
      if ([...line].length > MAX_COMMENT_COLUMNS) {
        offenders.push({ number: i + 1, text: line, kind: "cols" });
      }
    }
    if (inBlock && trimmed.startsWith("/*")) {
      offenders.push({ number: i + 1, text: line, kind: "nested" });
    }
    if (trimmed.startsWith("/*")) inBlock = true;
    if (inBlock && line.includes("*/")) inBlock = false;
  });
  return offenders;
}

// The offender names the file repo-relative, like the other scans: the failing test names and
// policy-offender lines are compared across worktrees (a change's gate, main's mirror), so an
// absolute path would make the same offender read as a different one in each tree.
function offendersInFile(root: string, file: string): string[] {
  const rel = path.relative(root, file).split(path.sep).join("/");
  const text = fs.readFileSync(file, "utf8");
  return commentOffenders(text).map(({ number, kind }) => `${rel}:${number} (${kind})`);
}

const POLICY_TITLE = "every comment line in src/ and test/ fits in 100 columns and opens no block inside a block";

/** The scan's one-line remedy: reportPolicyOffenders prints it as `fix: <remedy>` before the
 * offender lines, so a run that trips the scan learns the fix from the failure itself. Shared
 * with the report test below so the pinned `fix:` line cannot drift from what the scan prints. */
const FIX_REMEDY =
  "the limit is 100 code points of the whole comment line, indent included, not bytes (an em " +
  "dash counts one); a trailing // on a code line is exempt, and a comment-looking line inside " +
  "a template literal still counts — reflow the comment, and never open a /* block inside " +
  "another block";

test(POLICY_TITLE, () => {
  const root = repoRoot(TEST_DIR);
  const offenders: string[] = [];
  for (const rootName of ["src", "test"]) {
    for (const file of tsFilesUnder(path.join(root, rootName))) {
      offenders.push(...offendersInFile(root, file));
    }
  }
  // Name each offender as its own failing test, so a new offender on a red main is
  // distinguishable from main's own (the aggregate name alone hid it; BUGS.md 2026-11-05).
  for (const offender of offenders) {
    test(`violation ${offender}`, () => {
      assert.ok(false, `over-wide or nested comment: ${offender}`);
    });
  }
  // The offender lines themselves (policy-offenders.ts) print before the assertion fails, so
  // the check's complete output carries the list as well as this diff (BUGS.md 2026-11-08).
  reportPolicyOffenders(POLICY_TITLE, offenders, FIX_REMEDY);
  assert.deepEqual(offenders, []);
});

test("commentOffenders flags over-wide comment lines only", () => {
  // A 101-column `//` line and a 101-column line inside a `/* … */` block are offenders; a
  // 101-column code line, a 101-column `* bullet` inside a template literal, and a 100-column
  // comment holding an em dash are not.
  const wide = "y".repeat(99);
  const templateFill = "template paragraph of plain text";
  const sample = [
    "const code = '" + "z".repeat(101) + "';",
    "// " + wide + " and a bit more to cross 101 columns",
    "/* " + wide + " and a bit more inside a block",
    " * " + wide + " and a bit more still inside the block",
    " */",
    "const tpl = `",
    " * bullet " + templateFill + templateFill + templateFill,
    "`;",
  ];
  const offenders = commentOffenders(sample.join("\n"));
  assert.ok(offenders.some((o) => o.text.startsWith("// ")));
  assert.ok(offenders.some((o) => o.text.startsWith("/* ")));
  assert.ok(offenders.some((o) => o.text.startsWith(" * ")));
  assert.ok(!offenders.some((o) => o.text.startsWith("const code")));
  assert.ok(!offenders.some((o) => o.text.includes("bullet")));
});

test("this scan reports each offender on a machine-readable policy-offender line", () => {
  // The scan must emit its own exact failing-test title with the shared prefix, or runBuildCheck's
  // failingOffenders never lists this scan's offenders for later attribution (policy-offenders.ts).
  const line = policyOffenderLine(POLICY_TITLE, "src/a.ts:10 (cols)");
  assert.ok(line.startsWith(`tumwater-policy-offender\t${POLICY_TITLE}\t`), `contracted line: ${line}`);
  assert.ok(line.endsWith("src/a.ts:10 (cols)"), `contracted line: ${line}`);
});

test("a planted over-wide comment makes the scan's report carry its fix line first", (t) => {
  // The fixture's offender, computed exactly as the scan computes it, reported through the same
  // call: the `fix:` line leads, then one machine-readable line per offender.
  const printed: string[] = [];
  t.mock.method(console, "log", (line: string) => {
    printed.push(line);
  });
  const sample = ["// " + "y".repeat(99) + " and a bit more to cross 101 columns"].join("\n");
  const offenders = commentOffenders(sample).map(({ number, kind }) => `fixture.ts:${number} (${kind})`);
  assert.deepEqual(offenders, ["fixture.ts:1 (cols)"]);
  reportPolicyOffenders(POLICY_TITLE, offenders, FIX_REMEDY);
  assert.deepEqual(printed, [
    `fix: ${FIX_REMEDY}`,
    policyOffenderLine(POLICY_TITLE, "fixture.ts:1 (cols)"),
  ]);
});

test("commentOffenders flags a block opened inside a block as nested", () => {
  const nested = commentOffenders(["/** a", "/** b", " */"].join("\n"));
  assert.deepEqual(
    nested.map((o) => [o.number, o.kind]),
    [[2, "nested"]],
  );
  assert.deepEqual(commentOffenders(["/** a */", "/** b */"].join("\n")), []);
});
