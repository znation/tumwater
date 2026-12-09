// Pins docs/backends.md's "How the config points at it" section's shipped claims to the code
// they cite, so the prose cannot quote a dead fact: the `provider/id[:thinking]` selector
// parse and its ambient-thinking rule, the `pi default` marker and the shared-model status
// footnote, the tier borrow order, the first-usable-step rule with the failure breaker's
// demotion, the priced step object's per-step cap and the claude `--max-budget-usd` lowering,
// and the legacy `provider`/`fallbackModel` keys. The behavior itself is tested in
// test/config-views.test.ts, test/config-model-selector.test.ts and the budget-gate tests;
// this file only pins the doc.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import {
  THINKING_LEVELS,
  TOP_LEVEL_KEYS,
  MODEL_TRIPLE_KEYS,
  type TumwaterConfig,
} from "../src/config/config-schema.js";
import { defaultConfig } from "../src/config/config.js";
import {
  parseModelSelector,
  formatModelSelector,
} from "../src/config/config-model-selector.js";
import { BORROW_ORDER, resolveTierFallbacks, tierChainSteps } from "../src/config/config-fallbacks.js";
import { backendDefaultLabel } from "../src/agent/backend-traits.js";
import { claudeArgs } from "../src/agent/claude/claude-args.js";
import { seamFree, teamModelsFree } from "../src/pi/pi-models.js";
import type { PiModelDef } from "../src/pi/pi-models.js";
import type { SubscriptionAccount } from "../src/agent/subscription-account.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));

/** The text of the docs/backends.md paragraph that starts with `lead`, up to the first blank
 * line (the file separates paragraphs with blank lines). */
function paragraph(lead: string): string {
  const lines = fs.readFileSync(path.join(ROOT, "docs/backends.md"), "utf8").split("\n");
  const anchor = lines.findIndex((l) => l.startsWith(lead));
  assert.ok(anchor >= 0, `docs/backends.md must contain the ${JSON.stringify(lead)} paragraph`);
  const body: string[] = [lines[anchor] ?? ""];
  for (let i = anchor + 1; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (line.trim() === "") break;
    body.push(line);
  }
  return body.join(" ");
}

/** The inline code spans (backtick fragments) of a paragraph, in order. */
function codeSpans(text: string): string[] {
  return [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? "");
}

/** A src file's source text, for the pins whose behavior lives behind a private function. */
function src(file: string): string {
  return fs.readFileSync(path.join(ROOT, file), "utf8");
}

test("docs-backends-config: the selector paragraph's provider/id[:thinking] parse matches parseModelSelector", () => {
  const text = paragraph("`model` in `tumwater.json`");
  const spans = codeSpans(text);
  assert.ok(
    spans.includes("provider/id[:thinking]"),
    "the selector paragraph must quote the `provider/id[:thinking]` form",
  );

  // The doc's own example id: `:low` strips as a thinking level, `:together` (not a level)
  // survives on the id.
  const parsed = parseModelSelector("huggingface/zai-org/GLM-5.3-Flash:together:low");
  assert.deepEqual(parsed, {
    provider: "huggingface",
    model: "zai-org/GLM-5.3-Flash:together",
    thinking: "low",
  });
  // A suffix-less id parses with no thinking — the ambient `thinking` config then applies.
  assert.deepEqual(parseModelSelector("omlx/Qwen3.8-27B"), { provider: "omlx", model: "Qwen3.8-27B" });
  // The suffix rule is THINKING_LEVELS membership, exactly as the doc's rule states.
  assert.ok(THINKING_LEVELS.has("low"), "`low` must be a thinking level");
  assert.ok(!THINKING_LEVELS.has("together"), "`together` must not be a thinking level");
  // The form round-trips through its inverse.
  assert.equal(formatModelSelector(parsed), "huggingface/zai-org/GLM-5.3-Flash:together:low");

  // The ambient rule: an id without a `:level` suffix takes the config's `thinking`. The
  // fold lives in config-views.ts's effectiveSeamThinking (private), so pin its last arm.
  assert.ok(
    src("src/config/config-views.ts").includes("?? config.thinking"),
    "docs/backends.md says `thinking` sets the level for ids without a suffix, but config-views.ts no longer falls back to the ambient config.thinking",
  );
});

test("docs-backends-config: the pi-default marker and shared-model footnote claims match the render code", () => {
  const text = paragraph("The role rows then name that default");
  assert.ok(
    codeSpans(text).some((s) => s.includes("pi default")),
    "the paragraph must quote the `pi default` marking",
  );

  // The label itself: pi (and pi's historical spelling) reads `pi default`; each named
  // backend carries its own `<backend> default`.
  assert.equal(backendDefaultLabel(undefined), "pi default");
  assert.equal(backendDefaultLabel("pi"), "pi default");
  assert.equal(backendDefaultLabel("claude"), "claude default");
  assert.equal(backendDefaultLabel("opencode"), "opencode default");
  assert.equal(backendDefaultLabel("codex"), "codex default");
  assert.equal(backendDefaultLabel("nonsense"), "pi default");

  // The status-render side: roleModelLabel (private) appends ", pi default" only when the
  // snapshot's model came from pi, and sharedRoleModel prints the model once under the
  // table as `model (every role): <model>`.
  const render = src("src/ui/status-render.ts");
  assert.ok(
    render.includes('s.modelFromPi ? ", pi default"'),
    "status-render.ts must append \", pi default\" only when the model came from pi's default",
  );
  assert.ok(
    render.includes("model (every role): ${sharedModel}"),
    "status-render.ts must print the shared model once under the table as `model (every role): …`",
  );
});

test("docs-backends-config: the tier borrow order matches BORROW_ORDER", () => {
  const text = paragraph("When different model jobs want different models");
  assert.ok(
    text.includes("small → default → strong"),
    "the paragraph must state small's borrow order",
  );
  assert.deepEqual(BORROW_ORDER, {
    small: ["small", "default", "strong"],
    default: ["default", "strong", "small"],
    strong: ["strong", "default"],
  });
  // The doc's parenthetical: strong never drops to small.
  assert.ok(
    !BORROW_ORDER.strong.includes("small"),
    "docs/backends.md says strong's order is default and never small, but BORROW_ORDER.strong includes small",
  );
});

test("docs-backends-config: the first-usable-step rule and the breaker's demotion are wired as documented", () => {
  paragraph("A tier's `fallback` may also be an ordered list");

  // First usable step: the resolver takes the first step its `usable` predicate admits, so a
  // downed first step falls through to the next.
  const cfg: TumwaterConfig = { ...defaultConfig(), fallback: ["omlx/a", "omlx/b"] };
  const resolved = resolveTierFallbacks(cfg, (p) => p.model === "b");
  assert.equal(resolved.default.pair?.model, "b", "first usable step must win over the first step");
  assert.equal(resolved.default.step, 1, "the resolved step must name the list index");
  // A tier with no own fallback borrows the tier that declared one (default → strong borrows).
  assert.equal(resolved.strong.pair?.model, "b");
  assert.equal(resolved.strong.from, "default");

  // "pause" is a whole-tier value: it pauses even when the tier's primary is usable.
  const paused: TumwaterConfig = { ...defaultConfig(), model: "omlx/free", fallback: { default: "pause" } };
  const pausedResolved = resolveTierFallbacks(paused, () => true);
  assert.equal(pausedResolved.default.pair, null, 'fallback: "pause" must pause the tier');

  // The usable predicate the observer runs: a free pair AND not among the running
  // orchestrator's published demotions (the failure breaker's demotion, private here, so
  // pin the source lines).
  const budget = src("src/status/status-budget.ts");
  assert.ok(
    budget.includes("piPairFree(providers, p, accounts, catalog) && !(modelPairName(p) in publishedDemotions)"),
    "status-budget.ts's usable predicate must require a free pair and no published demotion",
  );
  assert.ok(
    budget.includes("info?.fallbackDemoted"),
    "status-budget.ts must stop advertising the fallback while the breaker demoted it",
  );
});

test("docs-backends-config: the priced-step cap survives tierChainSteps and lowers claude's --max-budget-usd", () => {
  const text = paragraph("A step may also be an object");
  assert.ok(
    codeSpans(text).some((s) => s.includes("maxDailyCostUsd")),
    "the paragraph must quote the step object's `maxDailyCostUsd` key",
  );

  // A step object keeps its own cap through the chain enumeration; a bare id is the same as
  // `{ "model": … }` — a pair with no cap of its own.
  const cfg: TumwaterConfig = {
    ...defaultConfig(),
    fallback: { default: [{ model: "omlx/a", maxDailyCostUsd: 5 }, "omlx/b"] },
  };
  const steps = tierChainSteps(cfg).filter((s) => s.tier === "default");
  assert.equal(steps.length, 2, "the default tier's list must enumerate as two steps");
  assert.equal(steps[0]?.pair.provider, "omlx");
  assert.equal(steps[0]?.pair.model, "a");
  assert.equal(steps[0]?.pair.maxDailyCostUsd, 5, "the priced step must keep its own cap");
  assert.equal(steps[1]?.pair.model, "b");
  assert.equal(steps[1]?.pair.maxDailyCostUsd, undefined, "a bare id carries no per-step cap");

  // The lowered claude budget: the runner takes the minimum of the team cap and what is
  // left of the step's cap (private computation, so pin the source line), and claudeArgs
  // carries whatever budget the runner hands it as `--max-budget-usd`.
  assert.ok(
    src("src/runner/runner-pi.ts").includes("cap = Math.min(cap, stepCap - pairDailyCost(states, pair, now));"),
    "runner-pi.ts must lower the run's budget to what is left of a priced step's cap",
  );
  const { args } = claudeArgs({
    cwd: ROOT,
    model: "claude-sonnet-5-5",
    sessionId: "11111111-1111-4111-8111-111111111111",
    maxBudgetUsd: 4.25,
    prompt: "do it",
  });
  const flag = args.indexOf("--max-budget-usd");
  assert.notEqual(flag, -1, "claudeArgs must emit --max-budget-usd for an API-billed run");
  assert.equal(args[flag + 1], "4.25", "the lowered budget must reach argv verbatim");
});

test("docs-backends-config: the legacy provider/fallbackModel keys remain in the schema's key lists", () => {
  const text = paragraph("The legacy `provider` key");
  const spans = codeSpans(text);
  assert.ok(spans.includes("provider"), "the paragraph must quote the legacy `provider` key");
  assert.ok(spans.includes("fallbackModel"), "the paragraph must quote the legacy `fallbackModel` key");
  for (const key of ["provider", "fallbackModel"]) {
    assert.ok(
      (TOP_LEVEL_KEYS as readonly string[]).includes(key),
      `docs/backends.md keeps \`${key}\` parseable, but TOP_LEVEL_KEYS has no such key`,
    );
  }
  // The legacy `provider` still parses: with it, the whole string is a bare id under that
  // provider.
  assert.deepEqual(parseModelSelector("GLM-5.3-Flash", "omlx"), { provider: "omlx", model: "GLM-5.3-Flash" });
  // The shared triple carries provider everywhere the legacy keys apply.
  assert.deepEqual(MODEL_TRIPLE_KEYS, ["provider", "model", "thinking"]);
});

test("docs-backends-config: the free-fallback pair rule matches seamFree, and teamModelsFree is the badge's same rule", () => {
  const text = paragraph("Only a pair that is free on its own backend");
  assert.ok(
    codeSpans(text).includes("teamModelsFree()"),
    "the paragraph must quote `teamModelsFree()`",
  );

  const providers = new Map<string, PiModelDef[]>([
    ["omlx", [{ id: "free-model" }, { id: "paid-model", cost: { input: 1 } }]],
  ]);
  // A pi model priced at zero is free; a priced, unknown id and a missing catalog all read
  // NOT free — the safe direction the doc states.
  assert.equal(seamFree(providers, { provider: "omlx", model: "free-model" }), true);
  assert.equal(seamFree(providers, { provider: "omlx", model: "paid-model" }), false);
  assert.equal(seamFree(providers, { provider: "omlx", model: "no-such-model" }), false);
  assert.equal(seamFree(null, { provider: "omlx", model: "free-model" }), false);

  // A subscription-billed claude/codex account is free while it is not spending into
  // overage; API billing and an absent account are not.
  const sub: SubscriptionAccount = { billing: "subscription", observedAt: 0, windows: {} };
  const over: SubscriptionAccount = {
    billing: "subscription",
    observedAt: 0,
    windows: { five_hour: { status: "rejected", isUsingOverage: true, observedAt: 0 } },
  };
  assert.equal(seamFree(providers, { agent: "claude" }, () => sub), true);
  assert.equal(seamFree(providers, { agent: "claude" }, () => over), false);
  assert.equal(
    seamFree(providers, { agent: "claude" }, () => ({ ...sub, billing: "api" })),
    false,
  );
  assert.equal(seamFree(providers, { agent: "claude" }, () => null), false);

  // The badge's free-ness answer reads the same rule through teamModelsFree (config-free
  // here: this only pins that the entry point the doc quotes exists and is a function).
  assert.equal(typeof teamModelsFree, "function");
});
