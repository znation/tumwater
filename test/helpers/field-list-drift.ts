import assert from "node:assert/strict";

/** The keys-only family's shared drift check: deepEqual a help topic's parsed field list
 * against the keys measured from the payload the command actually emits, one shared drift
 * message — "<subject> field list drifted from <source> — help says […], code returns […]".
 * Each topic's test file keeps its own extraction (the help wording it pins is that topic's
 * contract) and supplies its own subject and source phrasing at the call; the comparison and
 * message construction below are the only shared part. */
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
