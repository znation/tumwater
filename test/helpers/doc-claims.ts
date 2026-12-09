/** Doc-claim pin helpers shared by the prose-pin tests: read a doc and collapse its whitespace
 * so a sentence wrapped across lines still matches one regex, and fail by name when a pinned
 * claim is gone from the doc. Readers: test/docs-config-prose.test.ts,
 * test/docs-how-it-works-scheduling.test.ts. */
import assert from "node:assert/strict";
import fs from "node:fs";

/** A doc file's text with every whitespace run collapsed to a single space, so prose claims
 * match one regex regardless of how the markdown wraps them. */
export function collapsedDocText(file: string): string {
  return fs.readFileSync(file, "utf8").replace(/\s+/g, " ");
}

/** The first match of `pattern` in `text`, failing by name when the claim is gone, so a moved
 * sentence fails pointing at itself. */
export function quotedClaim(text: string, label: string, pattern: RegExp): RegExpMatchArray {
  const match = pattern.exec(text);
  assert.ok(match, `${label}: the doc no longer contains /${pattern.source}/`);
  return match;
}
