import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { builtinModules } from "node:module";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { repoRoot } from "./helpers/repo-root.js";
import { tsFilesUnder } from "./helpers/ts-files.js";
import { policyOffenderLine, reportPolicyOffenders } from "../src/build/policy-offenders.js";

// PRINCIPLES.md's first contract is node built-ins only at runtime: the dev-time TypeScript
// toolchain is the one exception, and a new dependency needs a user decision recorded in
// Budgets. The tree holds the line today — no src/ import specifier is neither a node: builtin
// nor relative — but nothing reads for the shape, and the failure is silent until publish: a
// src file importing a dev dependency compiles clean (dev deps sit in node_modules), passes the
// suite (tests run against the same install), then crashes MODULE_NOT_FOUND for every installed
// user, who receives zero runtime dependencies. This scan is the quality-gate family's
// runtime-dependency member — comment-width, exports, and backlog-structure are its siblings —
// failing the change that adds an offender and reporting through policy-offenders.ts so the
// merge gate attributes it.
//
// The matcher anchors to statement start instead of stripping comments: a specifier counts only
// on a line whose first word is import or export (or on a continuation line of such a
// statement, so a multi-line import's specifier is not missed), plus whole-file dynamic
// import("…") calls on lines that do not open as comments. The tree's nine comment lines that
// quote a package name — "from \"my prompt\"" prose in src/inbox/prompt-not-before.ts and
// string-concatenation tips — never sit at statement start, so none can false-positive; a
// block-commented import would still be read, and the tree holds none.

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));

const POLICY_TITLE =
  "every import specifier in src/ is a node: builtin, a relative path, or listed in package.json's dependencies";

// The scan's one-line remedy: reportPolicyOffenders prints it as `fix: <remedy>` before the
// offender lines, so a run that trips the scan learns the fix from the failure itself. Shared
// with the report test below so the pinned `fix:` line cannot drift from what the scan prints.
const FIX_REMEDY =
  "runtime code imports node: builtins and relative paths only (PRINCIPLES.md); a new dependency " +
  "needs a user decision recorded in Budgets and its name in package.json's dependencies — listing " +
  "it there is the one sanctioned escape this scan reads, so the gate tracks the recorded decision " +
  "instead of freezing today's zero";

interface SpecifierHit {
  specifier: string;
  number: number;
}

// The statement-start anchors. A line opens a statement when its first word is import (any
// form: value, type-only, side-effect) or when it opens an export list or re-export. `export
// const` and `export function` lines are not import-like and never open the statement state,
// so a function body below one is not read for specifiers.
const IMPORT_START = /^import\b/;
const REEXPORT_START = /^export\s*(type\s*)?(\{|\*)/;
const COMMENT_START = /^(\/\/|\/\*|\*)/;

const FROM_SPECIFIER = /\bfrom\s*["']([^"']+)["']/g;
const SIDE_EFFECT_IMPORT = /^import\s*["']([^"']+)["']/;
const DYNAMIC_IMPORT = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;

// The specifiers one statement line carries: the `from "…"` of a static import or re-export, or
// the quoted specifier of a side-effect `import "…"`. Scoping to the text up to and including
// the line's first `;` keeps a trailing comment — `// from "the docs"` — off the match.
function specifiersInStatementLine(text: string): string[] {
  const scope = text.includes(";") ? text.slice(0, text.indexOf(";") + 1) : text;
  const found: string[] = [];
  for (const m of scope.matchAll(FROM_SPECIFIER)) {
    const specifier = m[1];
    if (specifier !== undefined) found.push(specifier);
  }
  const sideSpecifier = SIDE_EFFECT_IMPORT.exec(scope)?.[1];
  if (sideSpecifier !== undefined) found.push(sideSpecifier);
  return found;
}

// Every import specifier in one file, in file order: the statement-start pass for static and
// re-export imports (including multi-line ones), then a whole-file pass for dynamic
// import("…") calls, which sit inside expressions where the anchor cannot see them; the sort
// merges the two passes back into line order. A dynamic import spelled inside a string literal
// on a code line would be read as real; the tree holds none.
function importSpecifiers(text: string): SpecifierHit[] {
  const hits: SpecifierHit[] = [];
  const lines = text.split("\n");
  let inStatement = false;
  lines.forEach((line, i) => {
    const trimmed = line.trimStart();
    // A comment line never opens a statement and is skipped inside one, so commented-out
    // imports and prose inside a multi-line import cannot false-positive.
    if (COMMENT_START.test(trimmed)) return;
    if (!inStatement && !IMPORT_START.test(trimmed) && !REEXPORT_START.test(trimmed)) return;
    const found = specifiersInStatementLine(trimmed);
    for (const specifier of found) hits.push({ specifier, number: i + 1 });
    inStatement = found.length === 0 && !trimmed.includes(";");
  });
  for (const m of text.matchAll(DYNAMIC_IMPORT)) {
    const specifier = m[1];
    const index = m.index;
    if (specifier === undefined || index === undefined) continue;
    const number = text.slice(0, index).split("\n").length;
    const line = lines[number - 1];
    if (line === undefined || COMMENT_START.test(line.trimStart())) continue;
    hits.push({ specifier, number });
  }
  hits.sort((a, b) => a.number - b.number);
  return hits;
}

// The bare names node resolves without a package: a builtin import — with or without the node:
// prefix — crashes no installed user, so the policy admits both forms. Everything else bare is
// a package specifier, and the dependencies allowlist is its one sanctioned entry.
const BUILTIN_NAMES = new Set(builtinModules);

function isUnlistedBareImport(specifier: string, dependencies: ReadonlySet<string>): boolean {
  if (specifier.startsWith("node:")) return false;
  if (specifier.startsWith("./") || specifier.startsWith("../")) return false;
  if (BUILTIN_NAMES.has(specifier)) return false;
  return !dependencies.has(specifier);
}

// The allowlist is package.json's dependencies — empty today, so the gate freezes nothing: a
// future user-decided dependency listed there un-breaks the scan instead of the scan freezing
// today's zero. devDependencies never join: a dev dep imported from src/ is exactly the silent
// publish-time MODULE_NOT_FOUND this scan retires.
function dependencyAllowlist(root: string): Set<string> {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as {
    dependencies?: Record<string, string>;
  };
  return new Set(Object.keys(pkg.dependencies ?? {}));
}

test(POLICY_TITLE, () => {
  const root = repoRoot(TEST_DIR);
  const dependencies = dependencyAllowlist(root);
  const offenders: string[] = [];
  for (const file of tsFilesUnder(path.join(root, "src"))) {
    const rel = path.relative(root, file).split(path.sep).join("/");
    for (const { specifier, number } of importSpecifiers(fs.readFileSync(file, "utf8"))) {
      if (isUnlistedBareImport(specifier, dependencies)) {
        offenders.push(`${rel}:${number} (${specifier})`);
      }
    }
  }
  // Name each offender as its own failing test, so a new offender on a red main is
  // distinguishable from main's own (the aggregate name alone hid it; BUGS.md 2026-11-05).
  for (const offender of offenders) {
    test(`violation ${offender}`, () => {
      assert.ok(false, `unlisted bare import: ${offender}`);
    });
  }
  // The offender lines themselves (policy-offenders.ts) print before the assertion fails, so
  // the check's complete output carries the list as well as this diff (BUGS.md 2026-11-08).
  reportPolicyOffenders(POLICY_TITLE, offenders, FIX_REMEDY);
  assert.deepEqual(offenders, []);
});

test("this scan reports each offender on a machine-readable policy-offender line", () => {
  // The scan must emit its own exact failing-test title with the shared prefix, or
  // runBuildCheck's failingOffenders never lists this scan's offenders for later attribution
  // (policy-offenders.ts).
  const line = policyOffenderLine(POLICY_TITLE, "src/a.ts:1 (typescript)");
  assert.ok(line.startsWith(`tumwater-policy-offender\t${POLICY_TITLE}\t`), `contracted line: ${line}`);
  assert.ok(line.endsWith("src/a.ts:1 (typescript)"), `contracted line: ${line}`);
});

test("the matcher flags a planted bare package import and a type-only one", () => {
  // The acceptance shape: a value import of a dev dependency and a type-only import of
  // another — type-only counts too, because erasure hides a coupling to a package the shipped
  // bundle does not carry.
  const planted = ['import { x } from "typescript";', 'import type { Rule } from "eslint";'].join("\n");
  const hits = importSpecifiers(planted);
  assert.deepEqual(hits, [
    { specifier: "typescript", number: 1 },
    { specifier: "eslint", number: 2 },
  ]);
  const empty = new Set<string>();
  assert.deepEqual(
    hits.filter((h) => isUnlistedBareImport(h.specifier, empty)).map((h) => h.specifier),
    ["typescript", "eslint"],
  );
});

test("the matcher passes the specifiers the policy allows", () => {
  // The acceptance fixture: a node: builtin, a relative path, and one name the fixture's
  // dependencies list carries — nothing else.
  const allowed = [
    'import fs from "node:fs";',
    'import y from "./y.js";',
    'import { leftPad } from "left-pad";',
  ].join("\n");
  const dependencies = new Set(["left-pad"]);
  const hits = importSpecifiers(allowed);
  assert.deepEqual(hits.map((h) => h.specifier), ["node:fs", "./y.js", "left-pad"]);
  assert.deepEqual(hits.filter((h) => isUnlistedBareImport(h.specifier, dependencies)), []);
});

test("the matcher reads multi-line, side-effect, dynamic, and re-export imports", () => {
  // The whole-file shape the statement-start anchor exists for: a multi-line import whose
  // specifier sits on the closing line, a side-effect import, dynamic import("…") calls at any
  // indentation, and a multi-line type re-export.
  const sample = [
    "import {",
    "  alpha,",
    "  beta as gamma,",
    '} from "multi-line-pkg";',
    'import "./side-effect.js";',
    "  const mod = await import(\"dynamic-pkg\");",
    "  const local = await import(\"./local.js\");",
    "export type {",
    "  Alpha,",
    '} from "./re-export.js";',
  ].join("\n");
  assert.deepEqual(importSpecifiers(sample), [
    { specifier: "multi-line-pkg", number: 4 },
    { specifier: "./side-effect.js", number: 5 },
    { specifier: "dynamic-pkg", number: 6 },
    { specifier: "./local.js", number: 7 },
    { specifier: "./re-export.js", number: 10 },
  ]);
});

test("comment and prose lines that quote a package name are not offenders", () => {
  // The known false-positive shape: comment prose and string-concatenation tips that quote a
  // package name, none of which sits at statement start.
  const prose = [
    "// import { x } from \"typescript\"",
    " * read the log from \"my prompt\" and the run that read it",
    "const tip = \"Removes this \" + noun + \" from \" + doc;",
    "/* export { a } from \"eslint\" */",
    "// the loader calls await import(\"eslint\") at runtime",
  ].join("\n");
  assert.deepEqual(importSpecifiers(prose), []);
  // A comment line inside a multi-line import is skipped without closing the statement, and a
  // trailing comment after the statement's `;` stays off the match.
  const insideStatement = [
    "import {",
    "  // values from \"eslint\"",
    "  a,",
    '} from "./x.js";',
  ].join("\n");
  assert.deepEqual(importSpecifiers(insideStatement), [{ specifier: "./x.js", number: 4 }]);
  const trailing = 'import y from "./y.js"; // see the docs from "eslint"';
  assert.deepEqual(importSpecifiers(trailing), [{ specifier: "./y.js", number: 1 }]);
});

test("a bare builtin name passes like its node: form, and the allowlist is exact", () => {
  // Bare builtins are node built-ins too — the principle admits both spellings — while the
  // allowlist matches the exact name: a subpath and a scoped package stay offenders.
  assert.equal(isUnlistedBareImport("fs", new Set()), false);
  assert.equal(isUnlistedBareImport("node:fs", new Set()), false);
  assert.equal(isUnlistedBareImport("eslint", new Set()), true);
  const dependencies = new Set(["left-pad"]);
  assert.equal(isUnlistedBareImport("left-pad", dependencies), false);
  assert.equal(isUnlistedBareImport("left-pad/deep", dependencies), true);
  assert.equal(isUnlistedBareImport("@scope/pkg", dependencies), true);
});

test("a planted offender reports its fix line before its policy-offender line", (t) => {
  // The fixture's offender, computed exactly as the scan computes it, reported through the same
  // call: the `fix:` line leads, then one machine-readable line per offender.
  const printed: string[] = [];
  t.mock.method(console, "log", (line: string) => {
    printed.push(line);
  });
  const hits = importSpecifiers('import { x } from "typescript";').filter((h) =>
    isUnlistedBareImport(h.specifier, new Set<string>()),
  );
  const offenders = hits.map(({ number, specifier }) => `src/a.ts:${number} (${specifier})`);
  assert.deepEqual(offenders, ["src/a.ts:1 (typescript)"]);
  reportPolicyOffenders(POLICY_TITLE, offenders, FIX_REMEDY);
  assert.deepEqual(printed, [
    `fix: ${FIX_REMEDY}`,
    policyOffenderLine(POLICY_TITLE, "src/a.ts:1 (typescript)"),
  ]);
});
