/** The `tumwater.status` row schema EXECUTED. test/paseo-plugin.test.ts pins the schema's
 * top-level keys against the row src/paseo/paseo-status.ts builds, read as text; that check
 * cannot see the nested shapes. This file runs the schema over the builder's own rows and pins
 * the rest of what the schema carries: the nested shapes (budget, badges, usage) mirror the
 * built row unchanged, the badge-tone vocabulary and the required fields actually reject, and
 * the RPC envelope names the contract the plugin registers. A schema that drifted from the CLI
 * would make every row read as a failed call — server/status.ts's contract — so the mirror and
 * the rejections are both the plugin's status views' guarantee.
 *
 * The schema module imports zod and the SDK, and the root package holds neither (Budgets): only
 * paseo-plugin/node_modules has them, and the check's checkouts do not install them there — a
 * static import would drag the plugin's source into the root tsc program, where neither module
 * resolves (TS2307). So this file loads the plugin's SOURCE status.ts through a computed
 * specifier tsc cannot follow, run directly by node's native type stripping, and registers a
 * scoped resolve hook that re-resolves `zod` and `@getpaseo/*` as if the importer sat inside
 * paseo-plugin/, where the plugin package's own node_modules and ESM export conditions apply.
 * Nothing else in the suite imports those specifiers, so the hook is inert for every other test.
 * Where the plugin's deps are absent — the check's checkouts — or node cannot strip types, the
 * tests skip instead of failing: the pin runs wherever the plugin package is installed. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { registerHooks } from "node:module";
import { repoRoot } from "./helpers/repo-root.js";
import { buildStatusRow } from "../src/paseo/paseo-status.js";
import { statusFacts } from "./helpers/paseo-status-facts.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));
/** An importer inside the plugin package: node reads its package.json (type module) and finds
 * the plugin package's node_modules walking up from there. */
const PLUGIN_PARENT = pathToFileURL(path.join(ROOT, "paseo-plugin", "index.server.ts")).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "zod" || specifier.startsWith("@getpaseo/"))
      return nextResolve(specifier, { ...context, parentURL: PLUGIN_PARENT });
    return nextResolve(specifier, context);
  },
});

/** The two exports the tests execute, typed as the tests use them: the import's specifier is
 * computed, so tsc types it `any` — the shape is pinned here by hand instead. */
interface Schema {
  safeParse(value: unknown): { success: true; data: unknown } | { success: false; error: { issues: unknown[] } };
}
interface Contract {
  name: string;
  input: Schema;
  output: Schema;
}

const depsInstalled = fs.existsSync(path.join(ROOT, "paseo-plugin", "node_modules", "zod"));
const SKIP =
  depsInstalled && process.features.typescript !== false
    ? false
    : `needs paseo-plugin/node_modules installed and a node that strips types (running node ${process.version})`;

const statusModule = (depsInstalled
  ? await import(pathToFileURL(path.join(ROOT, "paseo-plugin", "shared", "status.ts")).href)
  : undefined) as { statusRowSchema: Schema; tumwaterStatusContract: Contract } | undefined;
const statusRowSchema = statusModule?.statusRowSchema as Schema;
const tumwaterStatusContract = statusModule?.tumwaterStatusContract as Contract;

/** The badge the tests plant: a well-formed badge whose only fault is a tone no UI renders. */
function crimsonBadge(row: ReturnType<typeof buildStatusRow>) {
  return { ...row, badges: [...row.badges, { icon: "x", label: "x", tone: "crimson", accessibilityLabel: "x" }] };
}

test("the row schema accepts the row src/paseo builds, unchanged", { skip: SKIP }, () => {
  const row = buildStatusRow(statusFacts());
  const parsed = statusRowSchema.safeParse(row);
  if (!parsed.success) assert.fail(`the built row failed the schema: ${JSON.stringify(parsed.error.issues)}`);
  // The mirror promise: the schema declares exactly what the builder emits — no field dropped,
  // renamed, or reshaped on the way through.
  assert.deepEqual(parsed.data, row);
});

test("the row schema accepts an elsewhere row, elsewhere included", { skip: SKIP }, () => {
  const row = buildStatusRow(
    statusFacts({ state: "elsewhere", liveness: { state: "elsewhere", root: "/work", branch: "main" } }),
  );
  const parsed = statusRowSchema.safeParse(row);
  if (!parsed.success) assert.fail(`the elsewhere row failed the schema: ${JSON.stringify(parsed.error.issues)}`);
  assert.deepEqual(parsed.data, row);
});

test("a badge tone outside the vocabulary fails the row schema", { skip: SKIP }, () => {
  // The schema's own declaration: toneSchema is the five-word enum src/paseo sends — any other
  // word must read as a failed row, not a half-row the badges cannot render.
  const row = crimsonBadge(buildStatusRow(statusFacts()));
  assert.equal(statusRowSchema.safeParse(row).success, false);
});

test("a row without its budget fails the row schema", { skip: SKIP }, () => {
  // budget is a required field of the row the schema mirrors (PaseoStatusRow carries it).
  const { budget: _dropped, ...rest } = buildStatusRow(statusFacts());
  assert.equal(statusRowSchema.safeParse(rest).success, false);
});

test("the status contract is the tumwater.status RPC the plugin registers", { skip: SKIP }, () => {
  assert.equal(tumwaterStatusContract.name, "tumwater.status");
  // `{ cwds }` in: the directories to ask about, an array of strings — nothing else.
  assert.equal(tumwaterStatusContract.input.safeParse({ cwds: ["/repo"] }).success, true);
  assert.equal(tumwaterStatusContract.input.safeParse({}).success, false);
  // The answer's rows out: the schema-enforced row list.
  const row = buildStatusRow(statusFacts());
  assert.equal(tumwaterStatusContract.output.safeParse({ rows: [row] }).success, true);
  assert.equal(tumwaterStatusContract.output.safeParse({ rows: "no" }).success, false);
  assert.equal(tumwaterStatusContract.output.safeParse({ rows: [crimsonBadge(row)] }).success, false);
});
