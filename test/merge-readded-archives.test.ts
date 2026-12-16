/** The landing-diff parser behind the merge lock's archive repair (src/merge/
 * merge-readded-archives.ts): the new-file line ranges the change's added lines occupy, which
 * is how the repair tells the copies a stale-based change replayed from the ones main already
 * holds. The merge-path behavior those ranges feed lives in merge-to-main.test.ts. */
import test from "node:test";
import assert from "node:assert/strict";
import { addedLineRanges } from "../src/merge/merge-readded-archives.js";

test("addedLineRanges numbers each run of added lines by its new-file lines, split on context", () => {
  const diff = [
    "diff --git a/PLANS-DONE.md b/PLANS-DONE.md",
    "index 1111111..2222222 100644",
    "--- a/PLANS-DONE.md",
    "+++ b/PLANS-DONE.md",
    "@@ -5,6 +5,9 @@ only grows: search it with grep",
    " ## Done",
    "+### A pasted entry",
    "+**Goal.** Pasted.",
    "+",
    " ### B main holds",
    "@@ -20,3 +23,4 @@ another hunk",
    "-### C main rewrote",
    "+### C main holds instead",
    " **Goal.** C.",
  ].join("\n");
  // Hunk 1 starts at new line 5: " ## Done" is 5, the three added lines 6-8, the context 9.
  // Hunk 2 starts at new line 23: the "-" consumes no new line, the "+" is 23, the context 24.
  assert.deepEqual(addedLineRanges(diff), [
    [6, 8],
    [23, 23],
  ]);
});

test("a removal between two added runs does not break the run, and no-newline markers are skipped", () => {
  const diff = ["@@ -1,4 +1,5 @@", "-old one", "+new one", "+new two", "\\ No newline at end of file"].join("\n");
  // The "-" consumes no new-side line: both "+" lines are consecutive new lines 1 and 2.
  assert.deepEqual(addedLineRanges(diff), [[1, 2]]);
});

test("an added content line starting with +++ is added content, never a file header", () => {
  const diff = ["@@ -0,0 +1 @@", "+++ looks like a header but is pasted content"].join("\n");
  assert.deepEqual(addedLineRanges(diff), [[1, 1]]);
});

test("a diff with no hunk or an empty diff adds no lines", () => {
  assert.deepEqual(addedLineRanges(""), []);
  assert.deepEqual(addedLineRanges("diff --git a/PLANS-DONE.md b/PLANS-DONE.md\nindex 1..2 100644\n"), []);
});
