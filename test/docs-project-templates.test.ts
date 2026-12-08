import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { templateIds } from "../src/init/init-templates.js";

/** docs/feature-project-templates.md's "Templates shipped at launch" list — the guard that
 * keeps the feature doc from drifting from the code catalog. Each bullet reads `` `<id>` ``
 * in its own list item; the test extracts those ids and requires the listed set to equal
 * templateIds() exactly: a code id missing from the doc fails, and a doc id the code does
 * not ship fails too. */

const DOC = fileURLToPath(new URL("../../docs/feature-project-templates.md", import.meta.url));
const docText = fs.readFileSync(DOC, "utf8");

/** The ids the doc lists under "Templates shipped at launch", in list order. */
function listedIds(): string[] {
  const section = /Templates shipped at launch[\s\S]*?\n\n/.exec(docText);
  assert.ok(section, "the doc no longer has a 'Templates shipped at launch' section");
  const ids = [...section[0].matchAll(/^\s*-\s+`([a-z-]+)`/gm)].map((m) => m[1] as string);
  assert.ok(ids.length > 0, "the launch section lists no `id` bullets");
  return ids;
}

test("the doc's launch template list equals templateIds() exactly", () => {
  const listed = listedIds();
  const shipped = templateIds();
  assert.deepEqual(
    [...listed].sort(),
    [...shipped].sort(),
    `doc lists ${JSON.stringify(listed)} but code ships ${JSON.stringify(shipped)} — ` +
      `docs/feature-project-templates.md and src/init/init-templates.ts disagree`,
  );
});
