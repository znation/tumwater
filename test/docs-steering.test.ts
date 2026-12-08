import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { HELP, helpStanzas } from "../src/cli/cli-help.js";
import { GITHUB_ISSUES_KEYS } from "../src/config/config-schema.js";

/** docs/steering.md against the code it names: every `tumwater <word>` the guide backticks is a
 * command `tumwater help` has a stanza for, every backticked long flag appears in the help text,
 * the merge-error strings the guide quotes appear verbatim in src/merge/merge-git.ts, and every
 * `githubIssues.<key>` the guide names is a real config key. Tests only; no source change. */

const DOC = fileURLToPath(new URL("../../docs/steering.md", import.meta.url));
const MERGE_GIT = fileURLToPath(new URL("../../src/merge/merge-git.ts", import.meta.url));

const doc = fs.readFileSync(DOC, "utf8");
/** The help prose wraps lines, so a quoted phrase can straddle a newline; collapse for searches. */
const collapse = (text: string): string => text.replace(/\s+/g, " ");

const COMMAND = /`tumwater ([a-z][a-z-]*)/g;
const FLAG = /`(--[a-z][a-z-]*)/g;
const GH_KEY = /`githubIssues\.([a-zA-Z][a-zA-Z0-9]*)/g;

function backticked(pattern: RegExp, text: string): string[] {
  return [...new Set([...text.matchAll(pattern)].map((m) => m[1] as string))];
}

test("docs/steering.md names only commands `tumwater help` has a stanza for", () => {
  const named = backticked(COMMAND, doc);
  const known = new Set(helpStanzas(HELP).map((s) => s.command));
  const missing = named.filter((c) => !known.has(c));
  assert.deepEqual(
    missing,
    [],
    `docs/steering.md names ${missing.map((c) => `\`tumwater ${c}\``).join(", ")}, ` +
      `but no help stanza exists for ${missing.map((c) => `"${c}"`).join(", ")}`,
  );
});

test("every backticked flag in docs/steering.md appears in the help text", () => {
  const flags = backticked(FLAG, doc);
  const help = collapse(HELP);
  const missing = flags.filter((f) => !help.includes(f));
  assert.deepEqual(
    missing,
    [],
    `docs/steering.md names the flag(s) ${missing.map((f) => `\`${f}\``).join(", ")}, ` +
      `which \`tumwater help\` does not contain`,
  );
});

test("the merge-error strings docs/steering.md quotes appear verbatim in merge-git.ts", () => {
  const quoted = ["main moved outside the merge lock", "fast-forward failed:"];
  const collapsedDoc = collapse(doc);
  const source = fs.readFileSync(MERGE_GIT, "utf8");
  for (const str of quoted) {
    assert.ok(collapsedDoc.includes(str), `docs/steering.md no longer quotes "${str}" — this test is stale`);
    assert.ok(source.includes(str), `docs/steering.md quotes "${str}" but src/merge/merge-git.ts no longer produces it`);
  }
});

test("every githubIssues key docs/steering.md names is a real config key", () => {
  const keys = backticked(GH_KEY, doc);
  const real: readonly string[] = GITHUB_ISSUES_KEYS;
  const missing = keys.filter((k) => !real.includes(k));
  assert.deepEqual(
    missing,
    [],
    `docs/steering.md names githubIssues key(s) ${missing.map((k) => `\`${k}\``).join(", ")}, ` +
      `which GITHUB_ISSUES_KEYS in src/config/config-schema.ts does not hold`,
  );
});
