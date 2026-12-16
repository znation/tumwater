/** Guards every tracked text file's final newline: a file whose content does not end with a
 * newline fails this scan, naming the file. The rule the stage check stages for a change —
 * `newlineFindings` (src/stage/stage-prose-checks.ts), a diff whose new side carries git's
 * `\ No newline at end of file` marker while its base side does not — runs only in the
 * pre-queue self-check ("the gate does not run any of them", src/stage/stage-check.ts), and its
 * base-side-lacks exemption stays silent once a loss lands: a change that lost a final newline
 * and queued through an unfixed fix-up reaches main with no repo-wide check reddening, and the
 * next change to the file never re-trips the finding because the base now lacks the newline
 * too. The 2026-12-15 part-2b authoring did exactly that to the merge module part 3 later
 * deleted (the filed BUGS.md finding); that change was reverted before it merged, and this scan
 * pins the property the finding guards so a loss anywhere in the tree reddens the budgeted gate
 * that merges the next change and main's full check. Empty files are skipped — the doctor's
 * `empty files` row guards the zero-byte class — and binaries by their NUL byte, so a binary's
 * missing final newline never reports. It reads every tracked file (`git ls-files`, so a run's
 * untracked scratch never reports), never writing, so it ranks as a scanner and joins
 * POLICY_SCANS in test/affected-tests.ts and the pin's scans list in
 * test/affected-tests.test.ts (INV-DB1). */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { reportPolicyOffenders } from "../src/build/policy-offenders.js";
import { repoRoot } from "./helpers/repo-root.js";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));

/** One tracked file's verdict: the offender string when its content is a non-empty text body
 * whose last byte is not a newline, and null when the file ends with a newline, is empty (the
 * doctor's `empty files` class, not this scan's theme), or is binary (a NUL byte among the
 * content — the tree's binary files have no final text line to end). Pure, so a unit test feeds
 * it planted buffers. */
function missingFinalNewlineOffender(rel: string, content: Buffer): string | null {
  if (content.length === 0 || content.includes(0)) return null;
  return content[content.length - 1] === 0x0a ? null : `${rel} (no final newline)`;
}

/** The scan's offender title — not cited by the register, so it rides a constant like the
 * other policy scans' POLICY_TITLE. */
const POLICY_TITLE = "every tracked text file ends with a final newline";

test(POLICY_TITLE, () => {
  const root = repoRoot(TEST_DIR);
  const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" });
  const offenders: string[] = [];
  for (const rel of tracked.split("\0")) {
    if (rel === "") continue;
    const offender = missingFinalNewlineOffender(rel, fs.readFileSync(path.join(root, rel)));
    if (offender !== null) offenders.push(offender);
  }
  // Name each offender as its own failing test, so a new offender on a red main is
  // distinguishable from main's own (the comment-width scan's precedent, BUGS.md 2026-11-05).
  for (const offender of offenders) {
    test(`violation ${offender}`, () => {
      assert.ok(false, `file without a final newline: ${offender}`);
    });
  }
  // The offender lines themselves (policy-offenders.ts) print before the assertion fails, so
  // the check's complete output carries the list as well as this diff (BUGS.md 2026-11-08).
  reportPolicyOffenders(
    POLICY_TITLE,
    offenders,
    "end the file with a newline as its last byte — check with: tail -c 1 <file> | od -c",
  );
  assert.deepEqual(offenders, []);
});

test("missingFinalNewlineOffender flags a missing final newline and nothing else", () => {
  // A non-empty buffer whose last byte is not a newline is the offender; a buffer ending in a
  // newline, an empty buffer, and a buffer carrying a NUL byte (binary) are not.
  assert.equal(missingFinalNewlineOffender("src/a.ts", Buffer.from("export const a = 1;")), "src/a.ts (no final newline)");
  assert.equal(missingFinalNewlineOffender("src/a.ts", Buffer.from("export const a = 1;\n")), null);
  assert.equal(missingFinalNewlineOffender("src/a.ts", Buffer.alloc(0)), null);
  assert.equal(missingFinalNewlineOffender("docs/b.png", Buffer.from([0x89, 0x50, 0x00, 0x0a])), null);
});
