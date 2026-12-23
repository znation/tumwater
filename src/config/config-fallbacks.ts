/** The budget/tier FALLBACK side of the config views, split out of config-views.ts: how the
 * team falls back at the daily spend cap — which free pair each tier runs on
 * (resolveTierFallbacks and its BORROW_ORDER), the per-role fallback config a cap episode
 * hands a role (applyFallbackModel), and the surfaces
 * that name those pairs (seamsInUse, tierFallbackLabels). The per-seam
 * resolution these build on — how one role/reviewer/resolver provider/model/thinking resolves
 * (configForRole, reviewConfig, withModelOverrides, …) — stays in config-views.ts, so the
 * one-way dependency runs fallback → seam and never back. Pure, like its sibling: no I/O and
 * no caching. */
import {
  MODEL_TIERS,
  type FallbackModelConfig,
  type FallbackStep,
  type ModelSelectorEntry,
  type ModelTier,
  type SeamModelOverrides,
  type TumwaterConfig,
} from "./config-schema.js";
import { formatModelSelector, parseModelSelector, routeModel } from "./config-model-selector.js";
import { modelPairName } from "../budget/budget.js";
import { DIRECTOR_ROLE } from "../roles/roles.js";
import { enabledRoleIds } from "./config.js";
import {
  FALLBACK_REVIEW_TIMEOUT_S,
  REVIEW_TIMEOUT_S,
  configForRole,
  isTierName,
  pairOverrides,
  resolvedModelFields,
  resolverConfig,
  reviewConfig,
  reviewRunConfig,
  roleSeamTier,
  topTierBackend,
  topTierSelector,
  withModelOverrides,
  type ResolvedModelConfig,
} from "./config-views.js";

/** The resolved fields of one fallback step, keyed by the seam it routes to (PLANS.md "Mixed
 * claude + pi fleets, part 2/4"): the backend is the step's own, else its tier primary's
 * resolved backend (the tier entry's, else the top level's, else pi). A pair routed to a
 * non-pi backend carries that backend as `backend` and its name as `provider` — the key the
 * budget gate's handback (src/budget/budget-wiring.ts's runOnPair against the run's
 * seamHoldKey capture, runner-run.ts's setRunPair) matches on — and the id passes to it as
 * written (routeModel); a
 * pi pair keeps its own provider (a bare pi selector keeps undefined). */
function seamKeyedPairFields(
  config: TumwaterConfig,
  tier: ModelTier,
  provider: string | undefined,
  model: string | undefined,
  thinking: string | undefined,
  stepBackend?: string,
): Pick<FallbackModelConfig, "provider" | "model" | "thinking" | "backend"> {
  const backend = stepBackend ?? topTierBackend(config, tier) ?? config.backend ?? "pi";
  const routed = model === undefined ? undefined : routeModel(provider, model, "pi", tier, backend);
  return {
    ...resolvedModelFields(backend !== "pi" ? backend : provider, routed?.model, thinking),
    ...(backend !== "pi" ? { backend } : {}),
  };
}

/** The resolved model fields of a pure `fallback` selector string: parsed as a pure selector
 * (no legacy provider in scope), with the ambient top-level thinking when the selector
 * carries none. Its one call site is tierOwnChain's step map, which the string/list and
 * per-tier map forms of `fallback` both converge into — fallbackPair reaches the same
 * assembly through resolveTierFallbacks, so every form reads one resolution rule. */
function fallbackSelectorFields(
  selector: string,
  config: TumwaterConfig,
  tier: ModelTier,
  backend?: string,
): Pick<FallbackModelConfig, "provider" | "model" | "thinking" | "backend"> {
  const parsed = parseModelSelector(selector);
  return seamKeyedPairFields(config, tier, parsed.provider, parsed.model, parsed.thinking ?? config.thinking, backend);
}

/** The team-level fallback pair: the `default` tier's resolved pair under
 * resolveTierFallbacks' borrow order, or null when the tier resolves to pause. The
 * selector-string `fallback` (plans/model-tiers.md), the legacy `fallbackModel` object, and
 * the map form all feed one resolution — a map with no `default` entry (or a `"pause"` one)
 * borrows another tier's pair exactly as the budget gate does, so this view and the gate
 * cannot disagree about which model the team would engage. `usable` filters the pairs that
 * may supply the answer: the default predicate admits every declared pair (the config-only
 * view), while a pricing predicate (src/pi/pi-models.ts's fallbackModelPair) yields the pair
 * the gate would actually engage when a declared `default` pair is priced and a free pair
 * exists at another tier. One definition so the freeness check, the dashboards' badge, the
 * doctor, and applyFallbackModel below cannot disagree. */
export function fallbackPair(
  config: TumwaterConfig,
  usable: (pair: FallbackModelConfig) => boolean = () => true,
): FallbackModelConfig | null {
  return resolveTierFallbacks(config, usable).default.pair;
}

/** The legacy `fallbackModel` object resolved to a pair: its own fields over the top-level
 * values, the same precedence every other override section uses. Private — reached only
 * through tierOwnChain (the default tier's own fallback) and so fallbackPair's resolution,
 * which keeps the object and the string/map forms on one rule without recursing. */
function legacyFallbackPair(config: TumwaterConfig): FallbackModelConfig | null {
  const fbo = config.fallbackModel;
  if (!fbo) return null;
  // The top-level model is a selector too (parsed the same way withModelOverrides does), so a
  // fallback field that omits model borrows the parsed id, never the raw selector string.
  const topSel = topTierSelector(config, "default");
  const provider = fbo.provider ?? topSel?.provider ?? config.provider;
  const model = fbo.model ?? topSel?.model;
  const thinking = fbo.thinking ?? topSel?.thinking ?? config.thinking;
  // The legacy object's own `provider` is a pi provider (claude takes none), so naming one
  // keeps the pair on pi whatever the team's backend; without one it inherits like any step.
  return seamKeyedPairFields(config, "default", provider, model, thinking, fbo.provider !== undefined ? "pi" : undefined);
}

/** One tier's budget-fallback resolution (plans/model-tiers.md "Budget fallback by tier"):
 * `pair` is the free pair the tier runs on at the cap, or null when the tier pauses; `from`
 * is the tier whose OWN fallback supplied the pair, or null when the tier runs its own. */
export interface TierFallback {
  pair: FallbackModelConfig | null;
  from: ModelTier | null;
  /** The 0-based index in the supplying tier's chain of the step `pair` came from, set only
   * for a later step (absent means the first step, or no pair): a first-step resolution keeps
   * the `{ pair, from }` shape every existing consumer compares against. */
  step?: number;
}

/** The resolution of all three tiers, keyed by tier name. */
export type TierFallbackMap = Record<ModelTier, TierFallback>;

/** The order a tier borrows other tiers' own fallbacks in, after trying its own: small
 * climbs (small → default → strong), default keeps near itself (default → strong → small),
 * and strong never drops to a small model (strong → default → pause) — a weak reviewer or
 * planner does more harm than a paused one. */
const BORROW_ORDER: Record<ModelTier, readonly ModelTier[]> = {
  small: ["small", "default", "strong"],
  default: ["default", "strong", "small"],
  strong: ["strong", "default"],
};

/** Exported for imageRerouteTarget (src/agent/image-input.ts), which walks a rerouting role's
 * tier through the same borrow order the budget fallback uses (skipping the tier itself). */
export { BORROW_ORDER };

type FallbackChain = FallbackStep | FallbackStep[];

/** A tier's OWN fallback chain, first step first — what the `fallback` key declares at that
 * tier's map entry (a selector or a list of them), or (default only) the string/list form of
 * `fallback` or the legacy `fallbackModel` object (a one-element chain). Empty when the tier
 * declares nothing or declares `"pause"` (an explicit opt-out, which also makes it
 * unborrowable: a tier with no own fallback offers nothing to borrow). Each step is parsed
 * like fallbackPair: a pure selector, with the ambient top-level thinking when the selector
 * carries none. */
function tierOwnChain(config: TumwaterConfig, tier: ModelTier): FallbackModelConfig[] {
  const fb = config.fallback;
  let raw: FallbackChain | undefined;
  if (fb !== undefined) {
    // The top-level string/list form names the default tier's own chain; `"pause"` is rejected
    // by validation but defensively names no model (matching the map entries below).
    if (typeof fb === "string" || Array.isArray(fb)) raw = tier === "default" ? fb : undefined;
    else raw = fb[tier];
  } else if (tier === "default") {
    // The legacy `fallbackModel` object is the default tier's own fallback, with its
    // provider/thinking fields and the top-level borrow precedence.
    const legacy = legacyFallbackPair(config);
    if (legacy === null) return [];
    const primaryClaude = withModelOverrides(config, tier, {}).agent === "claude";
    return [legacy.backend === "claude" && primaryClaude ? { ...legacy, extraUsage: true } : legacy];
  }
  if (raw === undefined || raw === "pause") return [];
  // A Claude step after an earlier Claude model — the tier's primary counts — may spend extra
  // usage; the first Claude model stays on the subscription. Position alone decides.
  let claudeSeen = withModelOverrides(config, tier, {}).agent === "claude";
  return (Array.isArray(raw) ? raw : [raw])
    .filter((s) => s !== "pause")
    .map((s) => {
      const step: { backend?: string; model: string; maxDailyCostUsd?: number } =
        typeof s === "string" ? { model: s } : s;
      const fields = fallbackSelectorFields(step.model, config, tier, step.backend);
      const extraUsage = fields.backend === "claude" && claudeSeen;
      if (fields.backend === "claude") claudeSeen = true;
      return {
        ...fields,
        ...(step.maxDailyCostUsd !== undefined ? { maxDailyCostUsd: step.maxDailyCostUsd } : {}),
        ...(extraUsage ? { extraUsage } : {}),
      };
    });
}

/** Every step of every tier's own chain, as the pair and its 0-based index in that chain — the
 * enumeration the budget gate keys its breakers by and seamsInUse checks binaries over. */
export function tierChainSteps(
  config: TumwaterConfig,
): { tier: ModelTier; step: number; pair: FallbackModelConfig }[] {
  return MODEL_TIERS.flatMap((tier) =>
    tierOwnChain(config, tier).map((pair, step) => ({ tier, step, pair })),
  );
}

const stepField = (step: number): { step?: number } => (step > 0 ? { step } : {});

/** Whether a tier explicitly declares `fallback: "pause"`: an intentional stop at the cap
 * (plans/model-tiers.md step 3), so the primary last resort below must not override it. */
function tierDeclaresPause(config: TumwaterConfig, tier: ModelTier): boolean {
  const fb = config.fallback;
  return fb !== undefined && typeof fb === "object" && !Array.isArray(fb) && fb[tier] === "pause";
}

/** A tier's own PRIMARY as a fallback-shaped pair — the free seam the tier runs on every day,
 * so it counts as served at the cap when the tier declares no fallback (BUGS.md 2026-11-06).
 * Built from withModelOverrides so the pair's name (`provider`/`model`) matches the seam name
 * the model check keys the primary by (seamPairName), keeping the breaker and check verdicts
 * on the primary aligned between the model-check and budget paths. null when the tier has no
 * configured model — a tier with nothing to serve pauses as before. */
function tierOwnPrimary(config: TumwaterConfig, tier: ModelTier): FallbackModelConfig | null {
  const m = withModelOverrides(config, tier, {});
  if (m.model === undefined) return null;
  const nonPi = m.agent !== undefined && m.agent !== "pi";
  return {
    ...(nonPi ? { provider: m.agent, backend: m.agent } : { provider: m.provider }),
    model: m.model,
    ...(m.thinking !== undefined ? { thinking: m.thinking } : {}),
  };
}

/** Which free pair each tier runs on at the daily cap (plans/model-tiers.md "Budget fallback
 * by tier", part 5a/8). A tier runs the first `usable(pair)` step of its own declared chain;
 * otherwise it borrows the first usable step of another tier's OWN chain — never one that
 * tier itself borrowed — in BORROW_ORDER's order; otherwise, as the last resort, a tier whose
 * own primary seam is usable counts as served (BUGS.md 2026-11-06: a free primary with no
 * declared fallback must not pause at the cap — `usable` judges the primary like any step, so
 * a priced primary still pauses); finally it pauses (`pair: null`). The
 * engine is pure: the caller supplies `usable` (part 5b/8 wires it to pair pricing and the
 * fallback breaker), so the same rules are testable with a stub and the gates cannot disagree
 * with each other. A config with no fallback at all resolves each tier to its own primary when
 * usable, else to pause, and a single
 * `fallback: F` reads as default's own pair, which small and strong then borrow — today's
 * behavior. */
export function resolveTierFallbacks(
  config: TumwaterConfig,
  usable: (pair: FallbackModelConfig) => boolean,
): TierFallbackMap {
  const firstUsable = (tier: ModelTier): { pair: FallbackModelConfig; step: number } | undefined => {
    const chain = tierOwnChain(config, tier);
    const step = chain.findIndex((p) => usable(p));
    return step < 0 ? undefined : { pair: chain[step]!, step };
  };
  const resolve = (tier: ModelTier): TierFallback => {
    const mine = firstUsable(tier);
    if (mine) return { pair: mine.pair, from: null, ...stepField(mine.step) };
    for (const t of BORROW_ORDER[tier]) {
      if (t === tier) continue;
      const theirs = firstUsable(t);
      if (theirs) return { pair: theirs.pair, from: t, ...stepField(theirs.step) };
    }
    // Last resort: the tier's own primary is a free seam too, so a free primary with no
    // declared fallback serves the tier at the cap instead of pausing (BUGS.md 2026-11-06).
    // Only reached when nothing else resolves, so a declared/borrowed fallback still wins. The
    // same `usable` judges the primary that judges a chain step — at the cap a priced primary
    // is not usable — so `paused` now means no free seam exists for the tier, not merely that
    // no fallback was declared. An explicit `fallback: "pause"` is the operator asking to
    // stop at the cap, not an absent fallback, so it keeps pausing. A tier with no configured
    // model has nothing to serve.
    const primary = tierDeclaresPause(config, tier) ? null : tierOwnPrimary(config, tier);
    if (primary !== null && usable(primary)) return { pair: primary, from: null };
    return { pair: null, from: null };
  };
  return { small: resolve("small"), default: resolve("default"), strong: resolve("strong") };
}

/** One seam the team can spawn, with the human label that names it and the resolved routing
 * a run gets — the single enumeration the startup gate, doctor, and the claude-account seed
 * and live-edit reload sweep, so a seam that exists only as a fallback is checked exactly like
 * a primary one. `agent` names the routed backend, `provider`/`model`/`thinking` the resolved
 * selector (provider is pi's and undefined for a non-pi backend). */
interface SeamInUse {
  /** The label naming this seam in doctor's routing table and doctor/live-edit messages: a
   * role id, "review", "resolver", "director", or a `fallback:<tier>` name. */
  label: string;
  agent?: string;
  provider?: string;
  model?: string;
  thinking?: string;
}

/** Every seam the team can spawn, each with its label: every enabled role's resolved config
 * (configForRole), the review gate when it is on (reviewRunConfig), the conflict resolver
 * (resolverConfig), the director (a catalog role, named explicitly so it is never missed), and
 * each tier's budget fallback (resolveTierFallbacks). Deduplicated by
 * label + routed pair so a seam reached through several surfaces is listed once. Read by the
 * startup gate's agent list, doctor's pair sweep (and so its binary/credential/version checks
 * and routing table), and the live-edit reload's newly-routed-backend check — no surface can
 * miss a seam that exists only as a fallback. */
export function seamsInUse(config: TumwaterConfig): SeamInUse[] {
  const seams = new Map<string, SeamInUse>();
  const add = (label: string, cfg: Pick<ResolvedModelConfig, "agent" | "provider" | "model" | "thinking">): void => {
    const key = `${label}\0${cfg.agent ?? ""}\0${cfg.provider ?? ""}\0${cfg.model ?? ""}\0${cfg.thinking ?? ""}`;
    seams.set(key, {
      label,
      agent: cfg.agent,
      provider: cfg.provider,
      model: cfg.model,
      thinking: cfg.thinking,
    });
  };
  for (const role of enabledRoleIds(config)) add(role, configForRole(config, role));
  if (config.review.enabled) add("review", reviewRunConfig(config));
  add("resolver", resolverConfig(config));
  add("director", configForRole(config, DIRECTOR_ROLE));
  for (const { tier, step, pair } of tierChainSteps(config)) {
    add(
      step === 0 ? `fallback:${tier}` : `fallback:${tier}#${step}`,
      withModelOverrides(config, tier, pairOverrides(pair)),
    );
  }
  return [...seams.values()];
}

/** The per-tier fallback labels the observability surfaces render (part 7b/8): tier →
 * `provider/model[ (from <tier>)]` for every tier the resolution gives a pair, in tier order.
 * The `(from …)` suffix marks a borrowed pair — a strong-tier borrow is the fact an operator
 * reading the feed or the badge can act on. Tiers resolved to pause are left out: the badge
 * and the event name the pairs that RUN, the pause story lives on the pause events and the
 * per-role rows. */
export function tierFallbackLabels(resolved: TierFallbackMap): Partial<Record<ModelTier, string>> {
  const out: Partial<Record<ModelTier, string>> = {};
  for (const tier of MODEL_TIERS) {
    const r = resolved[tier];
    if (r.pair !== null)
      out[tier] = modelPairName(r.pair) + (r.from !== null ? ` (from ${r.from})` : "");
  }
  return out;
}

/** True when the resolution hands out two or more DISTINCT pairs — the condition under which
 * the tiered surfaces (the budget_fallback event, the header badge) switch from today's
 * single-pair text to the tier list: a single fallback whose pair the other tiers borrow
 * resolves every tier to the same pair, and that stays on the single-pair text, byte
 * identical to the pre-tier surfaces. */
export function tiersResolveDistinctPairs(resolved: TierFallbackMap): boolean {
  const pairs = MODEL_TIERS.map((t) => resolved[t].pair)
    .filter((p) => p !== null)
    .map((p) => modelPairName(p));
  return new Set(pairs).size >= 2;
}

/** Drop a model-override seam's provider/model/backend/thinking fields — the one rule the fallback
 * view's role and reviewer strips share, so a field on that triple cannot be dropped from one
 * and left on the other (where it would reach a priced model after the cap). */
function stripModel<
  T extends SeamModelOverrides,
>(o: T): T {
  const { provider: _p, model: _m, backend: _b, thinking: _t, ...rest } = o;
  return rest as T;
}

/** Drop only a seam's explicit backend, for a tier-name entry kept through the cap: the tier
 * reference stays valid, but a paid `backend` pinned beside it must not outlive the cap. */
function stripBackend<T extends { backend?: string }>(o: T): T {
  const { backend: _b, ...rest } = o;
  return rest as T;
}

/** The reviewer config as the fallback view sees it: model seam stripped, and its time budget
 * raised to at least FALLBACK_REVIEW_TIMEOUT_S (a budget sized for the budgeted model's turns
 * times out every review on a slower free one; a configured value above the floor stands). The
 * one home of that rule, shared by both fallback branches. */
function fallbackReview(review: TumwaterConfig["review"]): TumwaterConfig["review"] {
  return {
    ...stripModel(review),
    timeoutSeconds: Math.max(review.timeoutSeconds ?? REVIEW_TIMEOUT_S, FALLBACK_REVIEW_TIMEOUT_S),
  };
}

/** Every `roles.<id>` entry with its model seam stripped. With `keepTierNames`, an entry whose
 * model is a tier name is left untouched: the resolved tier map now serves that tier itself, so
 * the reference stays valid (stripping it would lose the role's tier). */
function stripRoleModels(
  roles: TumwaterConfig["roles"],
  keepTierNames: boolean,
): TumwaterConfig["roles"] {
  return Object.fromEntries(
    Object.entries(roles).map(([id, rc]) => [
      id,
      keepTierNames && isTierName(rc?.model) ? stripBackend(rc) : stripModel(rc),
    ]),
  );
}

/** Whether a seam keeps its own model in a fallback view: handed the resolved seam and the tier
 * it sits at (a tier's own primary, a role's roleSeamTier, the reviewer's tier). The cap passes
 * free-ness and ignores the tier; a model-check move keeps every seam but a moved tier's own
 * primary, which needs the tier. */
type SeamKeeps = (seam: { agent?: string; provider?: string; model?: string }, tier: ModelTier) => boolean;

/** A role or reviewer entry a fallback view keeps, made to resolve as it did: the view clears
 * the legacy top-level `provider` (its `model` becomes a tier map), so a bare-id pin that was
 * parsed under that provider names it itself. */
function keptEntry<T extends { provider?: string; model?: string }>(config: TumwaterConfig, e: T): T {
  const bare = e.model !== undefined && !isTierName(e.model) && e.provider === undefined;
  return bare && config.provider !== undefined ? { ...e, provider: config.provider } : e;
}

/** Every `roles.<id>` entry with its model seam stripped, except a seam `free` calls free — a
 * subscription claude role keeps its own model through the cap rather than moving to the
 * fallback (plans/agent-backends.md "Free-ness"). With `keepTierNames`, an entry whose model is
 * a tier name is left untouched: the resolved tier map now serves that tier itself, so the
 * reference stays valid (stripping it would lose the role's tier). */
function freeRoleModels(config: TumwaterConfig, free?: SeamKeeps): TumwaterConfig["roles"] {
  return Object.fromEntries(
    Object.entries(config.roles).map(([id, rc]) => {
      const tier = roleSeamTier(config, id);
      if (rc && free?.(withModelOverrides(config, tier, rc), tier)) return [id, keptEntry(config, rc)];
      return [id, isTierName(rc?.model) ? stripBackend(rc) : stripModel(rc)];
    }),
  );
}

/** A pair's selector as a tier-map entry. Keeps pi's provider; a non-pi pair's model is
 * already the whole id. On a team whose backend is not pi — or a pair routed off pi — the
 * entry names the pair's backend, so the team's own backend cannot take a pi pair's id as
 * its own: a bare selector when the pair rides the team backend and it is pi, else an
 * object entry naming the pair's backend. */
function pairSelectorOf(
  config: TumwaterConfig,
  pair: TierFallback["pair"],
): string | ModelSelectorEntry | undefined {
  if (!pair) return undefined;
  const selector = formatModelSelector({
    provider: pair.backend === undefined ? pair.provider : undefined,
    model: pair.model ?? "",
    thinking: pair.backend === undefined ? pair.thinking : undefined,
  });
  if (pair.backend === undefined && (config.backend ?? "pi") === "pi")
    return formatModelSelector({ provider: pair.provider, model: pair.model ?? "", thinking: pair.thinking });
  return {
    backend: pair.backend ?? "pi",
    model: selector,
    ...(pair.thinking !== undefined ? { thinking: pair.thinking } : {}),
  };
}

/** What a free seam keeps running: the tier's own primary selector — the backend namespace a
 * resolved seam has cleared, plus the ambient thinking level `topTierSelector` alone omits.
 * A moved seam gets its pair selector, which already carries that ambient level. */
function freeTierEntry(
  config: TumwaterConfig,
  tier: ModelTier,
  seam: ResolvedModelConfig,
): string | ModelSelectorEntry | undefined {
  const own = topTierSelector(config, tier);
  // A tier entry that names a backend keeps it as an object entry: a bare selector string
  // would route by namespace and drop the backend the entry chose.
  const backend = topTierBackend(config, tier);
  if (own !== undefined) {
    const thinking = own.thinking ?? config.thinking;
    if (backend !== undefined)
      return {
        backend,
        model: formatModelSelector({ ...own, thinking: undefined }),
        ...(thinking !== undefined ? { thinking } : {}),
      };
    else return formatModelSelector({ ...own, thinking });
  }
  // A tier with no top-level selector — `agent: "claude"` riding its agent default —
  // has no own selector to carry the level, so name the routed default plus it.
  if (seam.model !== undefined) {
    const routed = { provider: seam.provider, model: seam.model };
    return backend !== undefined
      ? {
          backend,
          model: formatModelSelector(routed),
          ...(seam.thinking !== undefined ? { thinking: seam.thinking } : {}),
        }
      : formatModelSelector({ ...routed, thinking: seam.thinking });
  }
  return undefined;
}

/** A config with no resolved tier map installs the single fallback pair at the top level,
 * keeping every other value (and the reviewer's time budget floor) as in the resolved-map
 * path's legacy peer. */
function legacyPairConfig(config: TumwaterConfig, pair: FallbackModelConfig): TumwaterConfig {
  return {
    ...config,
    ...(pair.backend !== undefined || config.backend !== undefined ? { backend: pair.backend ?? "pi" } : {}),
    provider: pair.backend === undefined ? pair.provider : undefined,
    model: pair.model,
    thinking: pair.thinking,
    review: fallbackReview(config.review),
    roles: stripRoleModels(config.roles, false),
  };
}

/** The config as seen by a role running on the free fallback model
 * (plans/fallback-model.md): the fallback's provider/model/thinking installed as the top-level
 * values AND every per-role and reviewer model override dropped, so that EVERY seam that could
 * otherwise reach a priced model — an author run, its reviewer, a conflict resolver — resolves
 * to the one free pair. Dropping the overrides is the point: a role pinned to a paid model in
 * tumwater.json must not keep spending after the cap is reached. The one other change is the
 * reviewer's time budget, raised to at least FALLBACK_REVIEW_TIMEOUT_S: a budget sized for the
 * budgeted model's turns times out every review on a slower free one (a configured
 * `review.timeoutSeconds` above the floor stands, and reviewRunConfig still caps it at
 * runTimeoutSeconds). Everything else (intervals, thresholds, exempt paths, the cap itself) is
 * unchanged when no fallback is configured. With a per-tier `resolved` map (resolveTierFallbacks,
 * part 5a/8) the model map is rewritten to the resolved pairs instead — each seam keeps its
 * tier: `model[tier]` becomes the tier's pair as a selector string, a tier resolved to pause
 * is left out (it inherits default's entry, harmless because the gate holds its roles), raw
 * per-role selector overrides are dropped so a paid pin cannot keep spending, and tier-name
 * role overrides (`roles.<id>.model: "strong"`) are kept since the map now serves the tier
 * itself. The director's exemption lives in the gates (budget-gates.ts's gateRoleConfig), not
 * here. A
 * subscription claude seam is never moved (`free`): the gate passes one predicate over the
 * resolved seam, so a free tier keeps its own primary in the map — with the ambient thinking
 * level it resolved with — a free role keeps its own override, and a free reviewer keeps its own
 * model, while every priced seam still lands on its tier's fallback pair. The model check's move
 * (budget-fallback-view.ts) reuses the same rewrite with a predicate that keeps every seam but a
 * moved tier's own primary. */
export function applyFallbackModel(
  config: TumwaterConfig,
  resolved?: TierFallbackMap,
  free?: SeamKeeps,
): TumwaterConfig {
  if (resolved) {
    const model: Partial<Record<ModelTier, string | ModelSelectorEntry>> = {};
    const stepCaps: Record<string, number> = {};
    for (const tier of MODEL_TIERS) {
      // A free seam keeps the tier's own primary selector — the backend namespace a resolved
      // seam has cleared, plus the ambient thinking level `topTierSelector` alone omits. A moved
      // seam gets its pair selector, which already carries that ambient level.
      const seam = withModelOverrides(config, tier, {});
      if (free?.(seam, tier)) {
        const own = freeTierEntry(config, tier, seam);
        if (own !== undefined) model[tier] = own;
        continue;
      }
      const sel = pairSelectorOf(config, resolved[tier].pair);
      if (sel !== undefined) model[tier] = sel;
      const cap = resolved[tier].pair?.maxDailyCostUsd;
      if (cap !== undefined) stepCaps[modelPairName(resolved[tier].pair)] = cap;
    }
    const reviewTier = isTierName(config.review.model) ? config.review.model : "strong";
    return {
      ...config,
      ...(Object.keys(stepCaps).length > 0 ? { fallbackStepCaps: stepCaps } : {}),
      provider: undefined,
      model,
      thinking: undefined,
      review: free?.(reviewConfig(config), reviewTier) ? keptEntry(config, config.review) : fallbackReview(config.review),
      roles: freeRoleModels(config, free),
    };
  }
  const pair = fallbackPair(config);
  if (!pair) return config;
  return legacyPairConfig(config, pair);
}
