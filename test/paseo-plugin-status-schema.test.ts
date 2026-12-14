/** The `tumwater.status` row schema EXECUTED. test/paseo-plugin.test.ts pins the schema's
 * top-level keys against the row src/paseo/paseo-status.ts builds, read as text; that check
 * cannot see the nested shapes. This file runs the schema over the builder's own rows and pins
 * the rest of what the schema carries: the nested shapes (budget, badges, usage) mirror the
 * built row unchanged, the badge-tone vocabulary and the required fields actually reject, and
 * the RPC envelope names the contract the plugin registers. A schema that drifted from the CLI
 * would make every row read as a failed call — server/status.ts's contract — so the mirror and
 * the rejections are both the plugin's status views' guarantee.
 *
 * The schema module imports zod and the SDK, which the root package holds neither of (Budgets):
 * this file loads the plugin's SOURCE status.ts through test/helpers/plugin-schema-source.ts,
 * whose doc explains the resolve hook and the skip. Where the plugin's deps are absent — the
 * check's checkouts — or node cannot strip types, the tests skip instead of failing: the pin
 * runs wherever the plugin package is installed. */

import test from "node:test";
import assert from "node:assert/strict";
import { loadPluginSource, pluginSchemaSkip, type Contract, type Schema } from "./helpers/plugin-schema-source.js";
import { buildStatusRow } from "../src/paseo/paseo-status.js";
import { statusFacts } from "./helpers/paseo-status-facts.js";

/** The exports the tests execute from shared/status.ts, typed as the tests use them. */
interface StatusModule {
  statusRowSchema: Schema;
  tumwaterStatusContract: Contract;
}

const statusModule = await loadPluginSource<StatusModule>("shared/status.ts");
const statusRowSchema = statusModule?.statusRowSchema as Schema;
const tumwaterStatusContract = statusModule?.tumwaterStatusContract as Contract;

/** The badge the tests plant: a well-formed badge whose only fault is a tone no UI renders. */
function crimsonBadge(row: ReturnType<typeof buildStatusRow>) {
  return { ...row, badges: [...row.badges, { icon: "x", label: "x", tone: "crimson", accessibilityLabel: "x" }] };
}

test("the row schema accepts the row src/paseo builds, unchanged", { skip: pluginSchemaSkip }, () => {
  const row = buildStatusRow(statusFacts());
  const parsed = statusRowSchema.safeParse(row);
  if (!parsed.success) assert.fail(`the built row failed the schema: ${JSON.stringify(parsed.error.issues)}`);
  // The mirror promise: the schema declares exactly what the builder emits — no field dropped,
  // renamed, or reshaped on the way through.
  assert.deepEqual(parsed.data, row);
});

test("the row schema accepts an elsewhere row, elsewhere included", { skip: pluginSchemaSkip }, () => {
  const row = buildStatusRow(
    statusFacts({ state: "elsewhere", liveness: { state: "elsewhere", root: "/work", branch: "main" } }),
  );
  const parsed = statusRowSchema.safeParse(row);
  if (!parsed.success) assert.fail(`the elsewhere row failed the schema: ${JSON.stringify(parsed.error.issues)}`);
  assert.deepEqual(parsed.data, row);
});

test("a badge tone outside the vocabulary fails the row schema", { skip: pluginSchemaSkip }, () => {
  // The schema's own declaration: toneSchema is the five-word enum src/paseo sends — any other
  // word must read as a failed row, not a half-row the badges cannot render.
  const row = crimsonBadge(buildStatusRow(statusFacts()));
  assert.equal(statusRowSchema.safeParse(row).success, false);
});

test("a row without its budget fails the row schema", { skip: pluginSchemaSkip }, () => {
  // budget is a required field of the row the schema mirrors (PaseoStatusRow carries it).
  const { budget: _dropped, ...rest } = buildStatusRow(statusFacts());
  assert.equal(statusRowSchema.safeParse(rest).success, false);
});

test("the status contract is the tumwater.status RPC the plugin registers", { skip: pluginSchemaSkip }, () => {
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
