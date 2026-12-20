import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { checkThinkingBudget } from "../src/doctor/doctor-thinking-budget.js";
import { tmpdir, writeConfig } from "./fixtures/repo-fixtures.js";
import { readyRepo } from "./fixtures/doctor-fixtures.js";
import { writeModelsFile } from "./fixtures/models-fixtures.js";

// The doctor's `thinking budget` row (src/doctor/doctor-thinking-budget.ts): pi caps a local
// reasoning model's thinking only when its models.json compat names a budget field, so the row
// warns for a local reasoning model with none. The expected field names are pi 1.8's own:
// pi's docs/models-configuration.md lists thinkingTokenBudgetField's values, says
// supportsThinkingTokenBudget means "thinking_token_budget", and its openai-completions
// buildParams fills a chat-template `$var: "thinking.budget"` value with the budget.

const LOCAL = "http://127.0.0.1:8112/v1";

/** A models.json with one provider `p` at `baseUrl`, holding `models`. */
function catalog(models: object[], provider: object = {}, baseUrl = LOCAL): string {
  return writeModelsFile(
    tmpdir("doctor-budget-"),
    JSON.stringify({ providers: { p: { api: "openai-completions", baseUrl, ...provider, models } } }),
  );
}

/** A ready repo whose every role runs `selector` on pi. */
function repoOn(selector: string): string {
  const root = readyRepo();
  writeConfig(root, { model: selector });
  return root;
}

/** A ready repo whose top-level `model` is a tier map: each tier names its own selector. */
function repoOnTiers(tiers: Record<string, string>): string {
  const root = readyRepo();
  writeConfig(root, { model: tiers });
  return root;
}

test("thinking budget warns for a local reasoning model whose compat names no budget field", () => {
  const models = catalog([{ id: "qwen", reasoning: true }]);
  const outcome = checkThinkingBudget(repoOn("p/qwen:low"), models);
  assert.equal(outcome?.level, "warn");
  assert.match(outcome?.detail ?? "", /^p\/qwen \(low\) gets no thinking budget — pi sends only reasoning_effort/);
  assert.ok(outcome?.detail.includes(`to its entry in ${models}`), outcome?.detail);
  assert.match(outcome?.detail ?? "", /"thinking_budget" for oMLX or SGLang, "thinking_token_budget" for vLLM, "thinking_budget_tokens" for llama\.cpp/);
});

test("thinking budget warns in the plural when several local reasoning models lack a budget", () => {
  // The default tier and the strong tier name different local reasoning models, both with no
  // compat: the row counts two and the sentence agrees in the plural — "get", not "gets",
  // and "each entry", not "its entry".
  const models = catalog([
    { id: "qwen-a", reasoning: true },
    { id: "qwen-b", reasoning: true },
  ]);
  const outcome = checkThinkingBudget(
    repoOnTiers({ default: "p/qwen-a:low", strong: "p/qwen-b:high" }),
    models,
  );
  assert.equal(outcome?.level, "warn");
  const detail = outcome?.detail ?? "";
  assert.match(detail, /get no thinking budget — pi sends only reasoning_effort/);
  assert.ok(detail.includes(`to each entry in ${models}`), detail);
  assert.ok(detail.includes("p/qwen-a (low)"), detail);
  assert.ok(detail.includes("p/qwen-b (high)"), detail);
});

test("thinking budget joins one model's levels across tiers, sorted", () => {
  // One pair on two tiers: default-tier roles run it at :low, the director and the other
  // strong-tier seams at :high. The single map entry accumulates both levels, and describe
  // sorts them — "high, low", not the seam order "low, high". One model, so the sentence
  // still agrees in the singular.
  const models = catalog([{ id: "qwen", reasoning: true }]);
  const outcome = checkThinkingBudget(
    repoOnTiers({ default: "p/qwen:low", strong: "p/qwen:high" }),
    models,
  );
  assert.match(outcome?.detail ?? "", /^p\/qwen \(high, low\) gets no thinking budget/);
});

test("thinking budget is ok, naming the field, for each way pi sends a budget", () => {
  const cases: [string, object, object, string][] = [
    ["model compat field", { compat: { thinkingTokenBudgetField: "thinking_budget" } }, {}, "thinking_budget"],
    ["provider compat field", {}, { compat: { thinkingTokenBudgetField: "thinking_budget_tokens" } }, "thinking_budget_tokens"],
    ["vLLM alias", { compat: { supportsThinkingTokenBudget: true } }, {}, "thinking_token_budget"],
    [
      "chat-template kwarg",
      { compat: { thinkingFormat: "chat-template", chatTemplateKwargs: { budget: { $var: "thinking.budget" } } } },
      {},
      "chat_template_kwargs.budget",
    ],
    [
      // budgetField's baseten arm: the module comment says it mirrors pi's chat-template
      // resolution, which for the baseten format reads compat.chatTemplateArgs and sends the
      // budget as chat_template_args.<name>.
      "baseten chat-template arg",
      { compat: { thinkingFormat: "baseten", chatTemplateArgs: { budget: { $var: "thinking.budget" } } } },
      {},
      "chat_template_args.budget",
    ],
  ];
  for (const [label, model, provider, field] of cases) {
    const outcome = checkThinkingBudget(repoOn("p/qwen:high"), catalog([{ id: "qwen", reasoning: true, ...model }], provider));
    assert.deepEqual(outcome, { level: "ok", detail: `p/qwen (high) sends ${field}` }, label);
  }
});

test("thinking budget warns when a chat template names no thinking.budget variable", () => {
  // A chat-template model whose kwargs carry only other variables has no budget field: pi
  // sends only reasoning_effort, so the row warns rather than claim a field the template
  // never reads.
  const models = catalog([
    {
      id: "qwen",
      reasoning: true,
      compat: { thinkingFormat: "chat-template", chatTemplateKwargs: { enable: { $var: "thinking.enabled" } } },
    },
  ]);
  const outcome = checkThinkingBudget(repoOn("p/qwen:high"), models);
  assert.equal(outcome?.level, "warn");
  assert.match(
    outcome?.detail ?? "",
    /^p\/qwen \(high\) gets no thinking budget — pi sends only reasoning_effort/,
  );
});

test("thinking budget merges the model's compat over its provider's, as pi does", () => {
  // The provider turns the vLLM alias on; the model turns it back off. pi spreads the model's
  // compat over the provider's, so the model's false wins and pi sends no budget.
  const off = catalog(
    [{ id: "qwen", reasoning: true, compat: { supportsThinkingTokenBudget: false } }],
    { compat: { supportsThinkingTokenBudget: true } },
  );
  assert.equal(checkThinkingBudget(repoOn("p/qwen:low"), off)?.level, "warn");
  // Chat-template kwargs merge one level deeper: a model adding its own kwarg keeps the
  // provider's budget kwarg.
  const kwargs = catalog(
    [{ id: "qwen", reasoning: true, compat: { chatTemplateKwargs: { enable: { $var: "thinking.enabled" } } } }],
    { compat: { thinkingFormat: "chat-template", chatTemplateKwargs: { budget: { $var: "thinking.budget" } } } },
  );
  assert.deepEqual(checkThinkingBudget(repoOn("p/qwen:low"), kwargs), {
    level: "ok",
    detail: "p/qwen (low) sends chat_template_kwargs.budget",
  });
});

test("thinking budget leaves no row when no budget is asked of a local server", () => {
  const reasoning = [{ id: "qwen", reasoning: true }];
  // A hosted endpoint: a budget field it does not know may be refused, so the row stays silent.
  assert.equal(checkThinkingBudget(repoOn("p/qwen:low"), catalog(reasoning, {}, "https://router.example/v1")), null);
  // Not declared a reasoning model: pi sends no thinking fields at all.
  assert.equal(checkThinkingBudget(repoOn("p/qwen:low"), catalog([{ id: "qwen" }])), null);
  // Another API carries its own budget.
  assert.equal(checkThinkingBudget(repoOn("p/qwen:low"), catalog(reasoning, { api: "anthropic-messages" })), null);
  // Thinking off asks for no budget.
  assert.equal(checkThinkingBudget(repoOn("p/qwen:off"), catalog(reasoning)), null);
  // A pair the catalog does not declare is the `models for each tier` row's to report.
  assert.equal(checkThinkingBudget(repoOn("p/other:low"), catalog(reasoning)), null);
  // An unreadable catalog: the tier row already says so.
  assert.equal(checkThinkingBudget(repoOn("p/qwen:low"), path.join(tmpdir(), "absent-models.json")), null);
  // No seam runs on pi.
  const claude = readyRepo();
  writeConfig(claude, { backend: "claude" });
  assert.equal(checkThinkingBudget(claude, catalog(reasoning)), null);
});

test("thinking budget leaves no row when the catalog's providers is not an object", () => {
  // The file parses but doc.providers is an array or the key is absent: the row stays
  // silent, as for an unreadable catalog — without the guard an absent providers would
  // throw inside the pair sweep (Object.hasOwn over undefined).
  const asArray = writeModelsFile(tmpdir("doctor-budget-"), JSON.stringify({ providers: [] }));
  assert.equal(checkThinkingBudget(repoOn("p/qwen:low"), asArray), null);
  const noKey = writeModelsFile(tmpdir("doctor-budget-"), JSON.stringify({ models: [] }));
  assert.equal(checkThinkingBudget(repoOn("p/qwen:low"), noKey), null);
});

test("thinking budget reads the level and the model pi itself would run on", () => {
  // No `:level` and no pi settings: pi's built-in default, medium.
  const models = catalog([{ id: "qwen", reasoning: true }]);
  assert.match(checkThinkingBudget(repoOn("p/qwen"), models)?.detail ?? "", /^p\/qwen \(medium\) gets no thinking budget/);

  // pi's settings.json beside models.json: a per-model level wins over defaultThinkingLevel.
  const settings = path.join(path.dirname(models), "settings.json");
  fs.writeFileSync(settings, JSON.stringify({ defaultThinkingLevel: "high", modelThinkingLevels: { "p/qwen": "minimal" } }));
  assert.match(checkThinkingBudget(repoOn("p/qwen"), models)?.detail ?? "", /^p\/qwen \(minimal\) gets/);
  fs.writeFileSync(settings, JSON.stringify({ modelThinkingLevels: { "p/qwen": "off" } }));
  assert.equal(checkThinkingBudget(repoOn("p/qwen"), models), null);

  // A config naming no model runs on pi's saved default pair, at its saved level.
  fs.writeFileSync(settings, JSON.stringify({ defaultProvider: "p", defaultModel: "qwen", defaultThinkingLevel: "low" }));
  const unnamed = readyRepo();
  assert.match(checkThinkingBudget(unnamed, models)?.detail ?? "", /^p\/qwen \(low\) gets no thinking budget/);
});

test("thinking budget answers the shared cannot-check outcome on an invalid config", () => {
  // loadConfigForCheck's guard: a config the loader rejects (here an unknown key, the
  // doctor-model-checks fixture's shape) answers the row as the shared warn outcome,
  // never as a config to sweep for seams.
  const root = readyRepo();
  writeConfig(root, { bogusKey: 1 });
  const outcome = checkThinkingBudget(root, catalog([{ id: "qwen", reasoning: true }]));
  assert.equal(outcome?.level, "warn");
  assert.match(outcome?.detail ?? "", /^cannot check — invalid tumwater\.json/);
});
