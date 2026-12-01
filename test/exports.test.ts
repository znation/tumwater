import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { repoRoot } from "./helpers/repo-root.js";
import { policyOffenderLine } from "../src/build/policy-offenders.js";

// A deterministic unused-export check: tsconfig's noUnusedLocals does not cover exports, so an
// exported symbol nothing outside its own file uses would otherwise cost a clean run per case.
// This test fails in the author's gate check instead. Tests count as users: exported-for-test is
// legitimate.

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const SCAN_ROOTS = ["src", "test", "scripts"].map((dir) => path.join(repoRoot(TEST_DIR), dir));

// Genuine entry points with no in-tree user yet, as "src/file.ts: Name". Keep it short and
// commented; the goal is an empty list.
const ALLOWED = new Set<string>([]);

// Only top-level declarations matter: the line must start (after whitespace) with `export`, so
// `// export const x` and other comment lines are not declarations. Block-comment lines
// (`* ...`, `/* ...`) are skipped the same way.
const DECLARATION =
  /^\s*export\s+(?:async\s+function|function|const|let|class|interface|type|enum)\s+([A-Za-z0-9_$]+)/;

function tsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...tsFiles(full));
    else if (entry.isFile() && (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx"))) out.push(full);
  }
  return out;
}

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
  const files = SCAN_ROOTS.flatMap((root) => (fs.existsSync(root) ? tsFiles(root) : []));
  assert.ok(files.length > 0, "the scan found TypeScript files under src/, test/, scripts/");
  const texts = new Map(files.map((file) => [file, fs.readFileSync(file, "utf8")]));
  const users = filesUsingWord(texts.values());
  const offenders: string[] = [];
  for (const [file, text] of texts) {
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
  // Emit one machine-readable offender line each (policy-offenders.ts), so the complete output
  // also carries the offender list alongside this diff (BUGS.md 2026-11-08).
  for (const entry of unexpected) console.log(policyOffenderLine(POLICY_TITLE, entry));
  assert.deepEqual(
    unexpected,
    [],
    `exported names with no user outside their own file (drop \`export\`, or use it elsewhere):\n  ${unexpected.join("\n  ")}`,
  );
});
