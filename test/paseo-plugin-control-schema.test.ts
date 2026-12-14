/** The `tumwater.control` contract's zod schemas EXECUTED. test/paseo-plugin.test.ts pins the
 * action list as text (the plugin's list against src/paseo's) and that index.server.ts handles
 * the contract, but neither runs the schemas: the enum's runtime vocabulary, the required `cwd`,
 * and the `{ ok, message }` output the team panel reads are unexercised there. This file runs
 * them over what the contract's doc comment promises: the input accepts every action the CLI's
 * control list carries plus the panel's own `test-notify`, rejects the question cards' `answer`
 * and any other word, and requires a string `cwd`; the output carries the two shapes the doc
 * comment names — a success keeps the CLI's message, a refusal comes back `ok: false` with its
 * sentence as data — and rejects an answer missing either field or carrying the wrong type. A
 * schema drift would otherwise surface only in the panel at runtime, as a row that will not
 * parse.
 *
 * The schema module imports zod and the SDK, and the root package holds neither (Budgets), so
 * this file loads the plugin's SOURCE control.ts through test/helpers/plugin-schema-source.ts,
 * the shared loader the card- and status-schema tests use — the resolve hook, the skip reason,
 * and the hand-typed shapes all live there. Where the plugin's deps are absent or node cannot
 * strip types, the tests skip instead of failing: the pin runs wherever the plugin package is
 * installed. */

import test from "node:test";
import assert from "node:assert/strict";
import { loadPluginSource, pluginSchemaSkip, type Contract } from "./helpers/plugin-schema-source.js";
import { PASEO_CONTROL_ACTIONS } from "../src/paseo/paseo-control.js";

/** The two exports the tests execute, typed the way the loader's callers type them: the
 * specifier is computed, so tsc types the import `any` and the tests pin the shape by hand. */
interface ControlModule {
  TEAM_CONTROL_ACTIONS: readonly string[];
  tumwaterControlContract: Contract;
}

const controlModule = await loadPluginSource<ControlModule>("shared/control.ts");
const TEAM_CONTROL_ACTIONS = controlModule?.TEAM_CONTROL_ACTIONS as readonly string[];
const tumwaterControlContract = controlModule?.tumwaterControlContract as Contract;

/** The panel's actions per the contract's doc comment: the CLI's control actions minus the
 * question cards' `answer`, plus the panel's own `test-notify`, in menu order. */
const PANEL_ACTIONS = [...PASEO_CONTROL_ACTIONS.filter((action) => action !== "answer"), "test-notify"];

test("the control contract is the tumwater.control RPC the team panel runs", { skip: pluginSchemaSkip }, () => {
  assert.equal(tumwaterControlContract.name, "tumwater.control");
  // `{ cwd, action }` in: one checkout's directory and one action name the panel offers.
  assert.equal(tumwaterControlContract.input.safeParse({ cwd: "/repo", action: "pause" }).success, true);
});

test("the input's action vocabulary is the CLI's control actions plus test-notify", { skip: pluginSchemaSkip }, () => {
  // The executed list equals the derivation the doc comment states — the text pin in
  // test/paseo-plugin.test.ts reads the tuple as text; this runs it.
  assert.deepEqual([...TEAM_CONTROL_ACTIONS], PANEL_ACTIONS);
  for (const action of PANEL_ACTIONS)
    assert.equal(tumwaterControlContract.input.safeParse({ cwd: "/repo", action }).success, true, action);
});

test("the question cards' answer action and any other word fail the input", { skip: pluginSchemaSkip }, () => {
  // The doc comment: the answer control belongs to the question cards, not this panel. A
  // renamed CLI action ("halt") must fail the same way — the enum is the panel's whole
  // vocabulary, and an unknown word reaching the handler is a contract disagreement.
  assert.equal(tumwaterControlContract.input.safeParse({ cwd: "/repo", action: "answer" }).success, false);
  assert.equal(tumwaterControlContract.input.safeParse({ cwd: "/repo", action: "halt" }).success, false);
});

test("the input requires a cwd string", { skip: pluginSchemaSkip }, () => {
  // Both fields are required and `cwd` is a string: the call names one checkout's directory.
  assert.equal(tumwaterControlContract.input.safeParse({}).success, false);
  assert.equal(tumwaterControlContract.input.safeParse({ action: "pause" }).success, false);
  assert.equal(tumwaterControlContract.input.safeParse({ cwd: 42, action: "pause" }).success, false);
});

test("a success keeps the CLI's message and a refusal is ok false with its sentence", { skip: pluginSchemaSkip }, () => {
  // The doc comment's two shapes: the CLI's answer keeps its `message`, and "a refusal comes
  // back as `ok: false` with its sentence as data" — the panel shows the sentence, not a flag.
  const ok = tumwaterControlContract.output.safeParse({ ok: true, message: "team paused" });
  if (!ok.success) assert.fail(`the success answer failed the schema: ${JSON.stringify(ok.error.issues)}`);
  assert.deepEqual(ok.data, { ok: true, message: "team paused" });
  const refused = tumwaterControlContract.output.safeParse({ ok: false, message: "the team is already paused" });
  if (!refused.success) assert.fail(`the refusal failed the schema: ${JSON.stringify(refused.error.issues)}`);
  assert.deepEqual(refused.data, { ok: false, message: "the team is already paused" });
});

test("an output missing ok or message, or with the wrong types, fails", { skip: pluginSchemaSkip }, () => {
  // Both fields are required and typed: the panel reads `ok` as a boolean and shows `message`
  // as text, so an answer missing either — or carrying the wrong type — reads as a failed call.
  assert.equal(tumwaterControlContract.output.safeParse({ ok: true }).success, false);
  assert.equal(tumwaterControlContract.output.safeParse({ message: "team paused" }).success, false);
  assert.equal(tumwaterControlContract.output.safeParse({ ok: "yes", message: "team paused" }).success, false);
  assert.equal(tumwaterControlContract.output.safeParse({ ok: true, message: 42 }).success, false);
});
