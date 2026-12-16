import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { repoRoot } from "./helpers/repo-root.js";
import { tsFilesUnder } from "./helpers/ts-files.js";
import { policyOffenderLine, reportPolicyOffenders } from "../src/build/policy-offenders.js";

// A deterministic unused-export check: tsconfig's noUnusedLocals does not cover exports, so an
// exported symbol nothing outside its own file uses would otherwise cost a clean run per case.
// This test fails in the author's gate check instead. Tests count as users: exported-for-test is
// legitimate.

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = repoRoot(TEST_DIR);
const SCAN_DIRS = ["src", "test", "scripts"];
const SCAN_ROOTS = SCAN_DIRS.map((dir) => path.join(ROOT, dir));
// The Paseo plugin package joins the scan: its 68eb823c6 sweep un-exported 39 plugin-internal
// exports with no regression pin, so the next unused one would merge silently. Walk its server/,
// shared/ and client/ directories — never the package root, which carries its own node_modules
// — and add the two entry files explicitly so their imports count as users: four server exports
// (agentOpenDecorations, TUMWATER_INSTALL_URL, buildTumwaterProvider, createUsageSource) are
// consumed only by index.server.ts, and a scan without it flags all four as false offenders.
const PLUGIN_SCAN_ROOTS = ["server", "shared", "client"].map((dir) => path.join(ROOT, "paseo-plugin", dir));
const PLUGIN_ENTRY_FILES = ["index.server.ts", "index.client.tsx"].map((file) => path.join(ROOT, "paseo-plugin", file));
// Declarations are flagged under these repo-relative prefixes: the scan roots plus the plugin's
// server/ and shared/ directories. The plugin's client files and its client entry join the user
// set but are never flagged: the Paseo SDK consumes them through registrations. Client text still
// counts as users — client .tsx files import shared modules, so a shared export used only by
// client code would otherwise be flagged. The scan-root prefixes derive from SCAN_DIRS so a later
// root addition cannot silently lose its flag coverage.
const FLAG_PREFIXES = [...SCAN_DIRS.map((dir) => `${dir}/`), "paseo-plugin/server/", "paseo-plugin/shared/"];

// Genuine entry points with no in-tree user yet, as "src/file.ts: Name". Keep it short and
// commented; the goal is an empty list.
const ALLOWED = new Set<string>([]);

// Only top-level declarations matter: the line must start (after whitespace) with `export`, so
// `// export const x` and other comment lines are not declarations. Block-comment lines
// (`* ...`, `/* ...`) are skipped the same way.
const DECLARATION =
  /^\s*export\s+(?:async\s+function|function|const|let|class|interface|type|enum)\s+([A-Za-z0-9_$]+)/;

function declarations(text: string): string[] {
  const names: string[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trimStart();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) continue;
    const match = DECLARATION.exec(trimmed);
    if (match?.[1]) names.push(match[1]);
  }
  return names;
}

/** How many of `texts` use each identifier-shaped word, as a whole word: a maximal run of
 * identifier characters, so nothing identifier-shaped touches it on either side (`$` included,
 * which \b would misread in names like `$fetch`). One pass per file instead of one regex per
 * exported name per file, which cost ~6 CPU-s a run. */
function filesUsingWord(texts: Iterable<string>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const text of texts) {
    for (const word of new Set(text.match(/[A-Za-z0-9_$]+/g) ?? [])) counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return counts;
}

function rel(file: string): string {
  return path.relative(repoRoot(TEST_DIR), file).split(path.sep).join("/");
}

const POLICY_TITLE = "no exported symbol goes unused outside its own file";

test("this scan reports each offender on a machine-readable policy-offender line", () => {
  const line = policyOffenderLine(POLICY_TITLE, "src/a.ts: unexported");
  assert.ok(line.startsWith(`tumwater-policy-offender\t${POLICY_TITLE}\t`), `contracted line: ${line}`);
  assert.ok(line.endsWith("src/a.ts: unexported"), `contracted line: ${line}`);
});

test("declarations reads an async function declaration like a plain one", () => {
  // Quoted sample lines (not bare declarations) so this scan does not read them as its own
  // exports. Without the `async` alternative in DECLARATION the async line is dropped, so this
  // test fails exactly when the gate goes blind to `export async function` again.
  const sample = [
    "export async function refreshThing(): Promise<void> {}",
    "export function plainThing(): void {}",
    "// export async function commentedOut(): Promise<void> {}",
    "export const arrow = async () => {};",
  ].join("\n");
  assert.deepEqual(declarations(sample), ["refreshThing", "plainThing", "arrow"]);
});

test(POLICY_TITLE, () => {
  const files = [
    ...SCAN_ROOTS.flatMap((root) => (fs.existsSync(root) ? tsFilesUnder(root) : [])),
    ...PLUGIN_SCAN_ROOTS.flatMap((root) => (fs.existsSync(root) ? tsFilesUnder(root) : [])),
    ...PLUGIN_ENTRY_FILES.filter((file) => fs.existsSync(file)),
  ];
  assert.ok(files.length > 0, "the scan found TypeScript files under its roots");
  // A later root addition that would drag the plugin's dependencies into the scan fails here
  // instead of silently reading them.
  for (const file of files) {
    assert.ok(!rel(file).split("/").includes("node_modules"), `scanned path carries node_modules: ${rel(file)}`);
  }
  const texts = new Map(files.map((file) => [file, fs.readFileSync(file, "utf8")]));
  const users = filesUsingWord(texts.values());
  const offenders: string[] = [];
  for (const [file, text] of texts) {
    if (!FLAG_PREFIXES.some((prefix) => rel(file).startsWith(prefix))) continue;
    // The declaring file always holds the name, so any second file holding it is a user.
    for (const name of declarations(text)) if ((users.get(name) ?? 0) < 2) offenders.push(`${rel(file)}: ${name}`);
  }
  const unexpected = offenders.filter((entry) => !ALLOWED.has(entry));
  // Name each offender as its own failing test, so a new offender on a red main is
  // distinguishable from main's own (the aggregate name alone hid it; BUGS.md 2026-11-05).
  for (const entry of unexpected) {
    test(`violation ${entry}`, () => {
      assert.ok(false, `export with no user outside its own file: ${entry}`);
    });
  }
  reportPolicyOffenders(
    POLICY_TITLE,
    unexpected,
    "drop the export keyword so the symbol stays module-private, or give it a user outside its " +
      "own file — a test file or another src module that imports it; callers inside the " +
      "declaring file do not count",
  );
  assert.deepEqual(
    unexpected,
    [],
    `exported names with no user outside their own file (drop \`export\`, or use it elsewhere):\n  ${unexpected.join("\n  ")}`,
  );
});
