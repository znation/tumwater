/** Guards the keys-only brace-list helper's module doc comment against reader drift: a test
 * file that imports topicBraceLists (test/helpers/help-brace-lists.ts) while the comment
 * does not name it fails this scan, naming the file. The family grew its reader set one entry
 * at a time — issues, config and the operator acks first, then doctor, the report's three
 * --json documents, revert, land and archive — while the comment kept naming only the first
 * three (BUGS.md, found by the plan role 2026-12-15), so a reader took the comment at its word
 * and believed the newer topics "keep their own extraction" when they parse through the shared
 * helper. The scan derives the reader set from the tree itself — every test/*.test.ts file
 * whose text carries a one-line import of topicBraceLists — so the next reader topic that
 * lands without its comment amendment reddens the budgeted gate that merges it and main's
 * full check. The comment names each reader by its repo-relative path; the start topic's
 * readers are startClauseList's, named by that function's own doc, not this scan's theme. It
 * reads test/ and the one helper file, never writing, so it ranks as a scanner and joins
 * POLICY_SCANS in test/affected-tests.ts and the pin's scans list in
 * test/affected-tests.test.ts (INV-DB1). */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { reportPolicyOffenders } from "../src/build/policy-offenders.js";
import { repoRoot } from "./helpers/repo-root.js";
import { tsFilesUnder } from "./helpers/ts-files.js";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));

/** The helper whose doc comment must name its readers. */
const HELPER_REL = "test/helpers/help-brace-lists.ts";

/** The scan's offender title — not cited by the register, so it rides a constant like the
 * other policy scans' POLICY_TITLE. */
const POLICY_TITLE = "every topicBraceLists reader is named in the helper's doc comment";

/** Whether a test file's text imports topicBraceLists: a one-line import naming it from a
 * help-brace-lists.js module. A type-only import of HelpBraceList, a comment mention
 * (test/helpers/field-list-drift.ts's doc names it without importing it), and any other
 * module do not count — the reader set is the files that read through the shared helper.
 * Pure, so a unit test feeds it planted text. */
function importsHelper(text: string): boolean {
  return /^import[^\n]*\btopicBraceLists\b[^\n]*help-brace-lists\.js"/m.test(text);
}

/** A source file's module doc comment: its first block comment — the family doc in the
 * helper, the one that names the readers. Null when the file carries no block comment. Pure,
 * so a unit test feeds it planted source. */
function moduleDocComment(text: string): string | null {
  const match = /\/\*\*[\s\S]*?\*\//.exec(text);
  return match === null ? null : match[0];
}

/** The reader offenders: each reader's repo-relative path the helper's doc comment does not
 * name, in reader order. A missing doc comment names every reader. Pure, so a unit test feeds
 * it planted docs and readers. */
function readerOffenders(doc: string | null, readers: readonly string[]): string[] {
  const text = doc ?? "";
  return readers
    .filter((rel) => !text.includes(rel))
    .map((rel) => `${rel} (imports topicBraceLists but the helper's doc comment does not name it)`);
}

test(POLICY_TITLE, () => {
  const root = repoRoot(TEST_DIR);
  const helperText = fs.readFileSync(path.join(root, HELPER_REL), "utf8");
  const doc = moduleDocComment(helperText);
  const readers = tsFilesUnder(path.join(root, "test"))
    .filter((full) => full.endsWith(".test.ts"))
    .filter((full) => importsHelper(fs.readFileSync(full, "utf8")))
    .map((full) => path.relative(root, full).split(path.sep).join("/"))
    .sort();
  assert.ok(readers.length > 0, "no test file imports topicBraceLists — the helper is dead or this scan is stale");
  const offenders = readerOffenders(doc, readers);
  // Name each offender as its own failing test, so a new reader on a red main is
  // distinguishable from main's own (the final-newline scan's precedent, BUGS.md 2026-11-05).
  for (const offender of offenders) {
    test(`violation ${offender}`, () => {
      assert.ok(false, `reader unnamed in the helper's doc comment: ${offender}`);
    });
  }
  // The offender lines themselves (policy-offenders.ts) print before the assertion fails, so
  // the check's complete output carries the list as well as this diff (BUGS.md 2026-11-08).
  reportPolicyOffenders(
    POLICY_TITLE,
    offenders,
    "name each reader file in the module doc comment of test/helpers/help-brace-lists.ts",
  );
  assert.deepEqual(
    offenders,
    [],
    "the brace-list helper's doc comment must name every reader topic by its repo-relative path",
  );
});

test("importsHelper counts a one-line helper import and nothing else", () => {
  assert.ok(importsHelper('import { topicBraceLists } from "./helpers/help-brace-lists.js";\n'));
  assert.equal(importsHelper('import type { HelpBraceList } from "./helpers/help-brace-lists.js";\n'), false);
  assert.equal(importsHelper("// the helper lives in helpers/help-brace-lists.ts\n"), false);
  assert.equal(importsHelper('import { helpTopic } from "../../src/cli/cli-help.js";\n'), false);
});

test("moduleDocComment returns the first block comment, and readerOffenders names only unnamed readers", () => {
  const text = 'import x from "y";\n/** the doc names test/a.test.ts */\n/** a second block */\n';
  assert.equal(moduleDocComment(text), "/** the doc names test/a.test.ts */");
  assert.equal(moduleDocComment("no block comment here"), null);
  const named = "/** names test/a.test.ts */";
  assert.deepEqual(readerOffenders(named, ["test/a.test.ts", "test/b.test.ts"]), [
    "test/b.test.ts (imports topicBraceLists but the helper's doc comment does not name it)",
  ]);
  assert.deepEqual(readerOffenders(null, ["test/a.test.ts"]), [
    "test/a.test.ts (imports topicBraceLists but the helper's doc comment does not name it)",
  ]);
});
