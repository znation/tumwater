import assert from "node:assert/strict";

/** The keys-only family's shared drift check: deepEqual a help topic's parsed field list
 * against the keys measured from the payload the command actually emits, one shared drift
 * message — "<subject> field list drifted from <source> — help says […], code returns […]".
 * Topics whose stanza shares the annotation-aware brace-list shape parse through the shared
 * parseHelpBraceList in help-brace-lists.ts — its doc names every reader by repo-relative
 * path; a topic whose wording differs keeps its own extraction (the help wording it pins is
 * that topic's contract).
 * Every topic supplies its own subject and source phrasing at the call; the comparison and
 * message construction below are the only shared part of this module. */
export function assertFieldListDrift(
  subject: string,
  source: string,
  helpFields: string[],
  codeFields: string[],
): void {
  assert.deepEqual(
    helpFields,
    codeFields,
    `${subject} field list drifted from ${source} — help says [${helpFields.join(", ")}], ` +
      `code returns [${codeFields.join(", ")}]`,
  );
}
