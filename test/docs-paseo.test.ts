import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

/** docs/paseo.md against the ACP command table (plans/paseo-acp.md part 10): every command the
 * table registers appears in the doc as `/name`, so a new command cannot ship without its docs.
 * The table is read from the source's COMMANDS rows rather than through `availableCommands()`,
 * which narrows the offer by session state; the doc must cover the whole table. Tests only; no
 * source change. */

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const DOC = fs.readFileSync(ROOT + "docs/paseo.md", "utf8");
const TABLE = fs.readFileSync(ROOT + "src/acp/acp-commands.ts", "utf8");

/** The command names of the table: the `{ name: "help", … }` rows of COMMANDS. */
const names = [...TABLE.matchAll(/^\s*\{ name: "([a-z]+)"/gm)].map((m) => m[1]!);

test("the command table is readable (the row pattern matches)", () => {
  assert.ok(names.length >= 10, `expected the full command table, found ${names.length} rows`);
  assert.deepEqual(names, [...new Set(names)]);
});

test("docs/paseo.md names every command the table registers", () => {
  const missing = names.filter((name) => !DOC.includes(`/${name}`));
  assert.deepEqual(missing, []);
});

test("docs/paseo.md names the Paseo version tested", () => {
  assert.match(DOC, /0\.18\.2/);
});
