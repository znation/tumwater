/** Doc-claim pin helpers shared by the prose-pin tests: read a doc and collapse its whitespace
 * so a sentence wrapped across lines still matches one regex, and fail by name when a pinned
 * claim is gone from the doc. */
import assert from "node:assert/strict";
import fs from "node:fs";

/** A doc file's text with every whitespace run collapsed to a single space, so prose claims
 * match one regex regardless of how the markdown wraps them.
 * Readers: test/docs-config-prose.test.ts, test/docs-how-it-works-scheduling.test.ts. */
export function collapsedDocText(file: string): string {
  return fs.readFileSync(file, "utf8").replace(/\s+/g, " ");
}

/** The first match of `pattern` in `text`, failing by name when the claim is gone, so a moved
 * sentence fails pointing at itself.
 * Readers: test/docs-config-prose.test.ts, test/docs-cli-salvage.test.ts,
 * test/docs-cli-questions.test.ts, and the how-it-works pins for backlog-files,
 * configuration, gh-spawn, interruptions, merge-pipeline, more-controls, prompts,
 * scheduling, setup-run and spend. */
export function quotedClaim(text: string, label: string, pattern: RegExp): RegExpMatchArray {
  const match = pattern.exec(text);
  assert.ok(match, `${label}: the doc no longer contains /${pattern.source}/`);
  return match;
}

/** A docs table row's text: the one line opening with `| <rowLabel> |`, whitespace-collapsed so
 * a claim wrapped across the table's cell still matches one regex; a moved or renamed row fails
 * by name.
 * Readers: test/docs-cli-acp.test.ts, test/docs-cli-diff.test.ts, test/docs-cli-questions.test.ts,
 * test/docs-cli-role.test.ts, test/docs-cli-salvage.test.ts. */
export function tableRowText(file: string, rowLabel: string): string {
  const row = fs
    .readFileSync(file, "utf8")
    .split("\n")
    .find((line) => line.startsWith(`| ${rowLabel} |`));
  assert.ok(row !== undefined, `${file} has no table row opening with \`| ${rowLabel} |\``);
  return row.replace(/\s+/g, " ");
}
