import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { repoRoot } from "./helpers/repo-root.js";
import { tsFilesUnder } from "./helpers/ts-files.js";
import { reportPolicyOffenders } from "../src/build/policy-offenders.js";

// The seen-title guard's one copy: the sentence the six position-keyed backlog verbs refuse
// with when --expect-title no longer matches the heading at the addressed position —
// entryMovedSentence(n, entry.title) — is emitted from exactly one place in src, the shared
// guarded read (readEntryLinesGuarded in src/backlog/backlog-write.ts) that removeEntryLocked,
// editEntryLocked, retireEntryLocked and withEntryMutation all call. Dedupe 7660bb2cc merged
// claiming the one copy while the tree carried four — the located family's three *Locked
// writers plus the exiting family's own prologue — and the post-merge rejection that caught it
// routed no repair (BUGS.md 2026-12-23). This scan keeps the merged claim true: a writer that
// re-inlines the guard reddens the suite here, so the drift risk the dedupe named — the guard
// and lock window drifting between writers — cannot come back silently. It reads src/ code
// only, never writing, so it ranks as a scanner and joins POLICY_SCANS in
// test/affected-tests.ts and the pin's scans list in test/affected-tests.test.ts (INV-DB1).

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));

const GUARD_CALL = "entryMovedSentence(n, entry.title)";
const SHARED_HOME = "src/backlog/backlog-write.ts";

const POLICY_TITLE = "the seen-title guard is emitted from exactly one copy in src, the shared guarded read";

const FIX_REMEDY =
  "emit the sentence only from readEntryLinesGuarded in src/backlog/backlog-write.ts, the guarded " +
  "read the four position-keyed writers call; never re-inline the guard in a writer — a second " +
  "copy is the drift the 7660bb2cc dedupe removed (BUGS.md 2026-12-23)";

// A line carries a copy when it holds the guard call outside a comment: a `//` line, a `/*`
// opener or a `*` continuation never does (the exports scan's comment convention), so prose
// naming the guard cannot masquerade as a copy of it.
function isCommentLine(trimmed: string): boolean {
  return trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("*");
}

test(POLICY_TITLE, () => {
  const root = repoRoot(TEST_DIR);
  const copies: string[] = [];
  for (const file of tsFilesUnder(path.join(root, "src"))) {
    const rel = path.relative(root, file).split(path.sep).join("/");
    const text = fs.readFileSync(file, "utf8");
    text.split("\n").forEach((line, i) => {
      if (!isCommentLine(line.trimStart()) && line.includes(GUARD_CALL)) copies.push(`${rel}:${i + 1}`);
    });
  }
  // Every copy the shared home does not hold is the drift: name each as its own failing test
  // (the comment-width precedent, BUGS.md 2026-11-05), and a guard-less tree fails the count.
  const offenders = copies.filter((copy) => !copy.startsWith(`${SHARED_HOME}:`));
  for (const offender of offenders) {
    test(`violation ${offender}`, () => {
      assert.ok(false, `seen-title guard copy outside the shared guarded read: ${offender}`);
    });
  }
  // The offender lines print before the assertion fails, so the check's complete output carries
  // the list as well as this diff (BUGS.md 2026-11-08).
  reportPolicyOffenders(POLICY_TITLE, offenders, FIX_REMEDY);
  assert.deepEqual(offenders, [], `the guard has copies outside ${SHARED_HOME}`);
  assert.equal(
    copies.length,
    1,
    `the guard has ${copies.length} copies in src, expected exactly one: ${copies.join(", ")}`,
  );
});
