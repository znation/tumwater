// Pins docs/cli.md's "Read the principles" table row's machine-checkable claims to the code
// that emits them, so a drifted header line, usage-line phrasing, cap figure, json key,
// trimmed-count semantics or missing-file sentence breaks a named case instead of silently
// stale-ing the row. Measured 2026-12-13 against: cmdPrinciples in
// src/cli/cli-principles-command.ts — the `say` call that prints the `PRINCIPLES.md` header
// line and the `principles: N of 4000 chars` usage line before the file's text, the `sayJson`
// call that prints the `file`/`text`/`chars`/`maxChars` object, and the `fail` sentence for a
// missing file — behind the `principles` handler row in src/cli.ts's COMMAND_HANDLERS (every
// case below runs the command through that dispatch), and PRINCIPLES_MAX_CHARS = 4000 in
// src/prompt/principles.ts, the cap readPrinciples puts on the PRINCIPLES.md text injected
// into every prompt. The row's behavior is pinned by test/cli-principles-command.test.ts;
// this file pins the doc side of the same contract. Tests only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { quotedClaim, tableRowText } from "./helpers/doc-claims.js";
import { initializedRepo, makeRepo } from "./fixtures/repo-fixtures.js";
import { cli } from "./helpers/cli-harness.js";
import { PRINCIPLES_MAX_CHARS } from "../src/prompt/principles.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));
const DOC_PATH = `${ROOT}/docs/cli.md`;

/** The "Read the principles" table row with its whitespace collapsed, so a claim wrapped
 * across the row still matches one regex; a moved row fails the file by name. */
function rowText(): string {
  return tableRowText(DOC_PATH, "Read the principles");
}

/** An initialized repo whose PRINCIPLES.md holds `content` (uncommitted — the command reads
 * the file itself, never git). */
async function repoWithPrinciples(content: string): Promise<string> {
  const repo = await initializedRepo();
  fs.writeFileSync(path.join(repo, "PRINCIPLES.md"), content);
  return repo;
}

test("the Read the principles row: the PRINCIPLES.md header line and the usage line print before the text", async () => {
  const row = rowText();
  quotedClaim(row, "command form", /`tumwater principles \[--json\]`/);
  quotedClaim(
    row,
    "header and usage line",
    /prints `PRINCIPLES\.md` and a `principles: N of 4000 chars` usage line before the text/,
  );
  // The row names 4000 as the cap figure; PRINCIPLES_MAX_CHARS is that figure in the emitter.
  assert.equal(PRINCIPLES_MAX_CHARS, 4000);
  const text = "# Principles\n\n- Keep it small.";
  // Padding around the text: the usage line's count must be the trimmed length, not the raw.
  const repo = await repoWithPrinciples(`\n${text}\n\n  \n`);
  const r = await cli(repo, "principles");
  assert.equal(r.code, 0);
  // The whole output is the contract: header line, usage line, then the file's text.
  assert.equal(r.stdout, `PRINCIPLES.md\nprinciples: ${text.length} of 4000 chars\n${text}\n`);
});

test("the Read the principles row: --json prints exactly file/text/chars/maxChars, chars the trimmed length", async () => {
  const row = rowText();
  quotedClaim(row, "json keys", /`--json` prints `file`\/`text`\/`chars`\/`maxChars`/);
  const text = "# Principles\n\n- Keep it small.";
  const raw = `  \n${text}\n\n`;
  const repo = await repoWithPrinciples(raw);
  const r = await cli(repo, "principles", "--json");
  assert.equal(r.code, 0);
  const doc = JSON.parse(r.stdout) as Record<string, unknown>;
  assert.deepEqual(Object.keys(doc), ["file", "text", "chars", "maxChars"]);
  assert.equal(doc.file, "PRINCIPLES.md");
  assert.equal(doc.text, text);
  assert.equal(doc.chars, text.length);
  assert.notEqual(doc.chars, raw.length); // the count is the trimmed length, not the file's
  // maxChars is the prompt-cap constant itself, and the row names that constant as 4000.
  assert.equal(doc.maxChars, PRINCIPLES_MAX_CHARS);
  assert.equal(doc.maxChars, 4000);
});

test("the Read the principles row: a missing PRINCIPLES.md fails with the named sentence, with and without --json", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "missing-file sentence",
    /a missing file fails with `no PRINCIPLES\.md found — run tumwater init first`/,
  );
  const repo = makeRepo();
  assert.equal(fs.existsSync(path.join(repo, "PRINCIPLES.md")), false);
  const r = await cli(repo, "principles");
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /no PRINCIPLES\.md found — run tumwater init first/);
  const j = await cli(repo, "principles", "--json");
  assert.notEqual(j.code, 0);
  assert.match(j.stderr, /no PRINCIPLES\.md found — run tumwater init first/);
});
