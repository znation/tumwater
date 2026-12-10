import { loadConfigForCheck } from "./doctor-model-checks.js";
import { fallbackPair, tierChainSteps } from "../config/config-fallbacks.js";
import { fallbackModelPair, piModelsPath, piPairFree, piProviderBaseUrl, readPiProviders, type PiModelDef } from "../pi/pi-models.js";
import type { FallbackModelConfig } from "../config/config-schema.js";
import { readAccount } from "../agent/subscription-account.js";
import { readClaudeAccount, type ClaudeAccount } from "../agent/claude/claude-account.js";
import { readOpencodeCache } from "../agent/opencode/opencode-catalog.js";
import { formatClock } from "../text/datetime.js";
import { loadRunnerStates } from "./doctor-holds.js";
import { modelPairName, pairDailyCost } from "../budget/budget.js";
import { usd, usdCap } from "../text/format.js";
import type { FallbackDemotion } from "../budget/fallback-breaker.js";
import { okOutcome, warnOutcome, type CheckOutcome } from "./doctor-outcome.js";
import type { ModelCheckInfo } from "../team/team-orchestrator-info-types.js";
import { modelCheckFault } from "../model-check/model-check.js";
import { joinWithMore } from "../text/text.js";

/** The doctor's cap-fallback checks, split out of doctor-model-checks.ts (whose seam framework
 * and declared-tier/image checks stay in a module whose per-backend provider checks live in
 * doctor-{claude,opencode,codex,pi}-checks.ts): the daily-cost budget's third state — whether
 * the configured fallback can really serve at the cap. checkFallbackModel prices the declared
 * fallback pair in pi's definitions, and checkFallbackChain reports one fragment per step of
 * every tier's chain saying whether that step can run now. Together they read config, pi's
 * model definitions and the role states, and are the only doctor checks concerned with the
 * budget's fallback — a distinct concern from the seam framework and declared-model checks,
 * kept separate so a change to fallback pricing does not touch how doctor reads seams. The
 * config guard (loadConfigForCheck) is imported from doctor-model-checks, exactly as the
 * per-backend modules import that file's seam framework. The shared report contract
 * (CheckOutcome) is imported from doctor-outcome.ts. */

/** Fallback model readiness — the daily-cost budget's third state (plans/fallback-model.md): with
 * `fallbackModel` set, pi's definitions must price that pair at zero or the gate refuses it and
 * roles pause at the cap exactly as if no fallback existed. That refusal is the right runtime
 * behavior (spend must never climb past the cap), but a typo'd id would otherwise surface only
 * after the day's budget is already spent — so doctor checks it up front, before the operator
 * needs it. Read-only: it inspects pi's definitions file and the local per-backend account and
 * opencode catalog caches, never pi or the network. A price is not
 * readiness, though: whether the backend can SERVE is known only from the fallback's own runs
 * (src/budget/fallback-breaker.ts's breaker, BUGS.md 2026-09-20), so a free pair reads "serving not
 * verified" — unless the running orchestrator has published that its breaker demoted the pair
 * (`demoted`, from orchestrator.json; runDoctor passes it only while that orchestrator is alive),
 * which warns with the failure count and the next probe time. The running team's model check
 * (src/model-check/model-check-gate.ts, `checks` from orchestrator.json while it is alive)
 * probes every fallback step when it starts, so its verdict replaces "serving not verified":
 * verified, or a warning quoting what the pair replied. No fallbackModel configured is
 * informational, not a warning — plenty of teams intend to stop at the cap. `modelsPath` is
 * injectable so tests need no real pi install. */
export function checkFallbackModel(
  root: string,
  modelsPath: string = piModelsPath(),
  demoted: FallbackDemotion | null = null,
  checks: readonly ModelCheckInfo[] | null = null,
): CheckOutcome {
  const config = loadConfigForCheck(root);
  if ("level" in config) return config;
  // fallbackPair now falls back to the tier's own primary when nothing is declared (BUGS.md
  // 2026-11-06), so a configured model always yields a pair. Only a real declared chain makes
  // this the fallback check; with none, a free primary is the seam the gate keeps serving and
  // a priced one still pauses as before — not a mispriced fallback to warn about.
  const hasDeclaredFallback = tierChainSteps(config).length > 0;
  const declared = fallbackPair(config);
  if (!declared) return okOutcome("none configured — roles pause at the cap");
  // The per-backend subscription accounts and the opencode catalog, read the way the budget
  // gate reads them (6a/7): a free primary or fallback may route to claude, codex or opencode,
  // so the price lookup must not judge every non-pi pair as priced.
  const accounts = (b: string) => readAccount(root, b);
  const catalog = readOpencodeCache(root);
  const free = fallbackModelPair(config, modelsPath, accounts, catalog);
  if (!hasDeclaredFallback && !free) return okOutcome("none configured — roles pause at the cap");
  if (free) return freeFallbackOutcome(fallbackPairName(free), demoted, checks?.find((c) => c.pair === modelPairName(free)));
  return warnOutcome(`${fallbackPairName(declared)} is not priced at zero in ${modelsPath} — at the cap roles pause instead of switching`);
}

/** What the operator calls this pair: `provider/model` when both halves are set, else the
 * half-resolved case — a pair missing either half would fall through to pi's own (unverified)
 * default, so it can never be free; naming that case beats rendering a bare "?/model". The
 * free branch names the price-resolved pair (a map with no `default` entry borrows another
 * tier's), while the refusal names the pair the operator declared. */
function fallbackPairName(pair: FallbackModelConfig): string {
  return pair.provider && pair.model ? `${pair.provider}/${pair.model}` : "a half-resolved pair";
}

/** A free pair the running team's breaker demoted: warn with the failure count and the next
 * probe time — price is not serving, and the demotion is the evidence. */
function demotedFallbackOutcome(name: string, demoted: FallbackDemotion): CheckOutcome {
  return warnOutcome(`${name} is priced at zero but not serving — the running team demoted it after ${demoted.failures} consecutive failed runs, so roles pause at the cap; one probe run retries it from ${formatClock(demoted.probeAt)}`);
}

/** A failed model check on a free pair: warn quoting the fault, with the next probe time when
 * the check scheduled one — at the cap the roles skip the pair until it answers. */
function failedModelCheckOutcome(name: string, check: ModelCheckInfo): CheckOutcome {
  return warnOutcome(`${name} is priced at zero but failed the running team's model check — it ${modelCheckFault(check)}; at the cap roles skip it until it answers${check.probeAt !== undefined ? ` (next check ${formatClock(check.probeAt)})` : ""}`);
}

/** The running team's model check's verdict on the free pair, when it has published one: the
 * failed warning, and the verified/checking ok lines. Any other status returns null so the
 * caller keeps the unproven line. */
function modelCheckFallbackOutcome(name: string, check: ModelCheckInfo | undefined): CheckOutcome | null {
  const status = check?.status;
  if (status === "failed") return failedModelCheckOutcome(name, check!);
  if (status === "verified")
    return okOutcome(`${name} — priced at zero (cost n/a), answered the running team's model check`);
  if (status === "checking") return okOutcome(`${name} — priced at zero (cost n/a), model check running`);
  return null;
}

/** A declared pair's readiness outcome: demoted first, then the running team's model check's
 * verdict, else the unproven line — a price is not readiness (the backend can still reject
 * every prompt), so the line must not claim more than it checked. */
function freeFallbackOutcome(
  name: string,
  demoted: FallbackDemotion | null,
  check: ModelCheckInfo | undefined,
): CheckOutcome {
  if (demoted) return demotedFallbackOutcome(name, demoted);
  const verdict = modelCheckFallbackOutcome(name, check);
  if (verdict) return verdict;
  return okOutcome(`${name} — priced at zero (cost n/a), serving not verified`);
}

/** Whether a local server answers `GET <url>`: node's built-in fetch with a short timeout, false
 * on any failure — doctor is a pre-flight, not a place to wait out a hung server. */
async function probeModels(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
    return res.ok;
  } catch {
    return false;
  }
}

/** Whether `url` points at this machine (127.0.0.1 or localhost) — the local servers doctor
 * probes here and whose thinking cap the `thinking budget` row checks. False when unparseable. */
export const isLocalUrl = (url: string): boolean => {
  try {
    const host = new URL(url).hostname;
    return host === "127.0.0.1" || host === "localhost";
  } catch {
    return false;
  }
};

/** Which URL this step probes, and did it answer. A provider that names a backend other than
 * pi (claude today; opencode from part 2) never asks pi for a base URL or runs pi's price
 * probe — only a pi step may. Returns the step's backend-ness, the resolved base URL and
 * whether a local pi step answered; a non-local or non-pi step never probes (up stays null). */
async function resolveStepProbe(
  modelsPath: string,
  pair: FallbackModelConfig,
  probe: (url: string) => Promise<boolean>,
): Promise<{ nonPiBackend: boolean; base: string | null; up: boolean | null }> {
  const nonPiBackend = pair.backend !== undefined && pair.backend !== "pi";
  const base = !nonPiBackend && pair.provider ? piProviderBaseUrl(modelsPath, pair.provider) : null;
  const local = base !== null && isLocalUrl(base);
  const up = local ? await probe(`${base}/models`) : null;
  return { nonPiBackend, base, up };
}

/** The claude step's billing display: extra usage when the step follows an earlier claude
 * model, else the persisted account's billing answer (or unknowns when the account is absent). */
function claudeVerdict(extra: boolean | undefined, account: ClaudeAccount | null): string {
  return extra ? "extra usage" : (account?.billing ?? "billing unknown");
}

/** Why this step is not runnable now (or is, when no arm fires): the five-way verdict, and
 * whether the chain is down. The `up === false` arm is the only one that marks the chain down.
 * `accounts` prices a free/claude pair for the one claude account held by the caller. */
function stepVerdict(
  pair: FallbackModelConfig,
  ctx: {
    up: boolean | null;
    base: string | null;
    cap: number | undefined;
    spent: number;
    providers: Map<string, PiModelDef[]> | null;
    accounts: (backend: string) => ClaudeAccount | null;
  },
): { verdict: string; down: boolean } {
  const { up, base, cap, spent, providers, accounts } = ctx;
  if (up === false) {
    return { verdict: `not running (GET ${base}/models failed)`, down: true };
  } else if (cap !== undefined && spent >= cap) {
    return { verdict: `cap reached (${usd(spent)}/${usdCap(cap)})`, down: false };
  } else if (pair.backend !== undefined && pair.backend !== "pi") {
    return { verdict: `claude ${claudeVerdict(pair.extraUsage, accounts("claude"))}`, down: false };
  } else if (piPairFree(providers, pair, accounts)) {
    return { verdict: up ? "free · server up" : "free", down: false };
  }
  return {
    verdict: cap !== undefined ? `priced, ${usd(spent)}/${usdCap(cap)} today` : "priced, team cap only",
    down: false,
  };
}

/** One chain fragment's line: the tier, the 1-based step number and the step's pair and verdict. */
function chainFragment(tier: string, step: number, pair: FallbackModelConfig, verdict: string): string {
  return `${tier} ${step + 1}: ${pair.provider ?? "?"}/${pair.model ?? "?"} — ${verdict}`;
}

/** The `fallback chain` check: one fragment per step of every tier's chain saying whether the
 * step can run now — a local pi server that does not answer (warn), a step whose own daily cap is
 * spent, a free pair, a claude step with its billing, or a priced pair. Reads config, pi's
 * models.json and the role states; only a pi step on 127.0.0.1/localhost makes a network
 * request. `probe` is injectable so tests need no real server. */
export async function checkFallbackChain(
  root: string,
  modelsPath: string = piModelsPath(),
  probe: (url: string) => Promise<boolean> = probeModels,
): Promise<CheckOutcome> {
  const config = loadConfigForCheck(root);
  if ("level" in config) return config;
  const steps = tierChainSteps(config);
  if (steps.length === 0) return okOutcome("none configured");
  const states = loadRunnerStates(root, config);
  const providers = readPiProviders(modelsPath);
  const account = readClaudeAccount(root);
  // The free-ness lookup reads the one claude account held here (part 2a/9).
  const accounts = (b: string) => (b === "claude" ? account : null);
  const now = Date.now();
  let down = false;
  const fragments: string[] = [];
  for (const { tier, step, pair } of steps) {
    const { base, up } = await resolveStepProbe(modelsPath, pair, probe);
    const cap = pair.maxDailyCostUsd;
    const spent = cap !== undefined ? pairDailyCost(states, modelPairName(pair), now) : 0;
    const { verdict, down: isDown } = stepVerdict(pair, { up, base, cap, spent, providers, accounts });
    down ||= isDown;
    fragments.push(chainFragment(tier, step, pair, verdict));
  }
  const detail = fragments.join("; ");
  return down ? warnOutcome(detail) : okOutcome(detail);
}

/** The `model check` row: what the running team's model check (src/model-check/model-check-gate.ts)
 * found for every pair it can run on — `verified` with the time, `checking`, or `failed` with the
 * reply quoted, the seams that wait and the next check — from the info file the orchestrator
 * publishes (`checks`, passed only while it is alive). A failed pair warns: nothing on it runs.
 * Read-only: doctor never probes a model itself (a probe costs a model call and its reply only
 * means something to the team that acts on it); with no team running the row says so. */
export function checkModelChecks(running: boolean, checks: readonly ModelCheckInfo[] | null): CheckOutcome {
  if (!running) return okOutcome("not checked — a running team checks each model pair before running on it");
  if (checks === null || checks.length === 0) return okOutcome("off for this team (a --once round)");
  const fragments = checks.map((c) => {
    const name = c.label ?? c.pair;
    if (c.status === "verified")
      return `${name} — answered${c.checkedAt !== undefined ? ` ${formatClock(c.checkedAt)}` : ""}`;
    if (c.status === "checking") return `${name} — checking`;
    const on = c.seams.length > 0 ? `; ${joinWithMore(c.seams, 6)} wait` : "";
    const next = c.probeAt !== undefined ? `; next check ${formatClock(c.probeAt)}` : "";
    return `${name} — failed: ${modelCheckFault(c)}${on}${next}`;
  });
  const detail = fragments.join("; ");
  return checks.some((c) => c.status === "failed") ? warnOutcome(detail) : okOutcome(detail);
}
