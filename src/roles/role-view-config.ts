/** The role view's identity/config half — the "what is this role, and how is it configured?"
 * reads: the catalog/custom/DIRECTOR resolution (and its one unknown-role throw), the effective
 * model wiring via configForRole, the subscription backend whose billing is in play plus that
 * backend's account, the orchestrator chain step, the base role, and the raw per-role overrides
 * read from the FILE. Split out of role-view.ts so the collector stays a thin spread of named
 * helpers. */

import type { TumwaterConfig } from "../config/config-schema.js";
import { configForRole, reviewRunConfig, roleSeamTier, type ResolvedModelConfig } from "../config/config-views.js";
import { knownRoleIds, parseJsonConfig } from "../config/config.js";
import { DIRECTOR_ROLE, customRole, roleById, unknownRoleMessage } from "./roles.js";
import { baseRoleOf } from "./runner-ids.js";
import { readAccount, windowEntries } from "../agent/subscription-account.js";
import type { ClaudeBilling } from "../agent/claude/claude-account.js";
import { CONFIG_BASENAME, configPath } from "../paths.js";
import { objectOrEmpty } from "../files/json-object.js";
import { canonicalRoleId } from "./legacy-role-ids.js";
import { orchestratorAlive, readOrchestratorInfo } from "../team/team-orchestrator-info.js";
import type { ChainTierInfo } from "../team/team-orchestrator-info-types.js";

/** The roles.<base> entry the FILE actually holds, or undefined when the file never set
 * that role. Needed only for the seeded per-role fields: overlayDefaults fills every
 * built-in role's minRunIntervalSeconds from config.ts's catalog, so the merged config cannot
 * tell an operator-set override from a seeded default. This reads the same raw file view
 * unsetConfigKey judges presence against (configPath + CONFIG_BASENAME + objectOrEmpty), so
 * the override tag and the drawer's clear path agree with what unsetting can actually remove.
 * One read + parse per call, not one per field. */
function rawRoleEntry(root: string, roleId: string): Record<string, unknown> | undefined {
  const { raw } = parseJsonConfig(configPath(root), CONFIG_BASENAME);
  const rawRoles = objectOrEmpty(raw).roles as Record<string, unknown> | undefined;
  const entry = rawRoles && typeof rawRoles === "object" ? rawRoles[roleId] : undefined;
  return entry && typeof entry === "object" ? (entry as Record<string, unknown>) : undefined;
}

/** "Which id resolves, and which id is unknown?": the catalog/custom/DIRECTOR resolution and
 * its one unknown-role throw — the first block of the collector, lifted out so the answer to
 * that question reads from one name. The throw still fires before any account or info read. */
function resolveRoleIdentity(
  typedRole: string,
  cfg: TumwaterConfig,
): { role: string; resolved: { title: string; find: string } } {
  const role = canonicalRoleId(typedRole);
  const catalog = roleById(role);
  const customEntry = cfg.customRoles.find((c) => c.name === role);
  // The director is inspectable like any role but has no catalog entry: a pseudo-Role whose
  // find text is empty (rolePayload nulls it below — the director's queued prompts ARE its
  // work), so the unknown-role throw only fires for ids nothing can answer.
  const resolved =
    catalog ??
    (customEntry ? customRole(customEntry.name, customEntry.task)
    : role === DIRECTOR_ROLE ? { id: DIRECTOR_ROLE, title: DIRECTOR_ROLE, find: "" }
    : undefined);
  // roleById maps any `feature-N` to its base whatever the config runs, so an instance id
  // counts only when knownRoleIds (the ids the config runs) holds it.
  if (!resolved || !knownRoleIds(cfg).includes(role)) {
    // The one unknown-role answer (unknownRoleMessage): the CLI's main catch turns the throw
    // into `tumwater: <message>` with exit 1, so the collector keeps the wording and the CLI
    // stays a thin peel-parse-print layer.
    throw new Error(unknownRoleMessage(role, knownRoleIds(cfg)));
  }
  return { role, resolved };
}

/** "Whose subscription pays for this role?" — the billing seam: the role's OWN non-pi
 * backend when it has one, else the review gate's, plus that backend's account and its
 * subscription window's primary type. Lifted out of the collector's middle block; `account`
 * is null and `billingWindow` undefined when no non-pi seam is in play, so the caller's
 * conditional spread stays unchanged. */
function resolveBillingSeam(
  root: string,
  cfg: TumwaterConfig,
  effective: ResolvedModelConfig,
): { billingBackend?: string; account: { billing: ClaudeBilling } | null; billingWindow?: string } {
  // The subscription backend whose billing is in play — the role's OWN seam when it routes
  // to a non-pi backend, else the review gate's backend when the reviewer runs a non-pi
  // backend (today's claude precedence generalized off the literal "claude", part 3c/9;
  // PLANS.md "Mixed claude + pi fleets, part 3/4" gap 7): a pi author on a claude/codex
  // reviewer still shows where its changes' spend lands. Read that backend's account; the
  // account file is team-global, so either seam reads the same answer. Its subscription
  // window's primary type rides along for the renderer's label.
  const roleBackend = effective.agent !== undefined && effective.agent !== "pi" ? effective.agent : undefined;
  const reviewAgent = reviewRunConfig(cfg).agent;
  const reviewBackend =
    cfg.review.enabled && reviewAgent !== undefined && reviewAgent !== "pi" ? reviewAgent : undefined;
  const billingBackend = roleBackend ?? reviewBackend;
  const account = billingBackend !== undefined ? readAccount(root, billingBackend) : null;
  const billingWindow = account?.billing === "subscription" ? windowEntries(account)[0]?.type : undefined;
  return { billingBackend, account, billingWindow };
}

/** "Is this role's tier moved on the orchestrator's chain?" — the chain step for the role's
 * seam tier: present only while the orchestrator is alive and its chain names the tier. */
function resolveChainStep(root: string, cfg: TumwaterConfig, role: string): ChainTierInfo | null {
  const info = readOrchestratorInfo(root);
  return (orchestratorAlive(root, info) && info?.chain?.[roleSeamTier(cfg, role)]) || null;
}

/** The identity/config half of the collector — "what is this role, and how is it configured?":
 * the catalog/custom/DIRECTOR resolution (and its one unknown-role throw), the effective model
 * wiring via configForRole, the subscription backend whose billing is in play plus that backend's
 * account, the orchestrator chain step, the base role, and the raw per-role overrides read from
 * the FILE (roles.<base>), each present only when the file sets it. Returns every piece the
 * assembly spread needs, resolved through the base role so an instance id shows the overrides its
 * runs carry. */
export function resolveRoleConfig(
  root: string,
  typedRole: string,
  cfg: TumwaterConfig,
): {
  role: string;
  resolved: { title: string; find: string };
  effective: ResolvedModelConfig;
  billingBackend?: string;
  account: { billing: ClaudeBilling } | null;
  billingWindow?: string;
  chainStep: ChainTierInfo | null;
  base: string;
} {
  const { role, resolved } = resolveRoleIdentity(typedRole, cfg);
  const effective = configForRole(cfg, role);
  const { billingBackend, account, billingWindow } = resolveBillingSeam(root, cfg, effective);
  const chainStep = resolveChainStep(root, cfg, role);
  const base = baseRoleOf(role);
  return {
    role,
    resolved,
    effective,
    billingBackend,
    account,
    ...(billingWindow !== undefined ? { billingWindow } : {}),
    chainStep,
    base,
  };
}

/** The raw per-role override fields — "what does the role's FILE override on its own?": the
 * roles.<base>.minRunIntervalSeconds/provider/model/thinking/backend values read from the raw
 * file (rawRoleEntry), presence judged against the FILE not the merged cfg — overlayDefaults
 * seeds every built-in role's minRunIntervalSeconds from the catalog, so the merged value
 * would make steward/qa/... always look overridden and the drawer's clear a no-op. Each is
 * present only when the file sets it, so a payload with no overrides stays byte-identical. */
export function overrideFieldsOf(root: string, base: string): {
  minRunIntervalOverride?: number;
  providerOverride?: string;
  modelOverride?: string;
  thinkingOverride?: string;
  backendOverride?: string;
} {
  // The roles.<base>.minRunIntervalSeconds override, resolved through the base role like the
  // cap, quiet hours and instructions — an instance id shows (and can edit) the override its
  // runs carry. Presence is judged against the FILE (rawRoleEntry), not the merged cfg:
  // overlayDefaults seeds every built-in role's minRunIntervalSeconds from config.ts's catalog,
  // so the merged value would make steward/qa/... always look overridden and the drawer's
  // clear a no-op. undefined when unset, so the spread below drops it (the payload stays
  // byte-identical when there is no override).
  const rawEntry = rawRoleEntry(root, base);
  const rawInterval = rawEntry?.minRunIntervalSeconds;
  const minRunIntervalOverride = typeof rawInterval === "number" ? rawInterval : undefined;
  // The raw provider/model/thinking/backend the FILE holds (roles.<base>), distinct from
  // the resolved provider/model/thinking/backend fields configForRole merges with the top
  // level — the drawer's Model overrides editor prefills from these, empty when unset.
  // Presence is judged against the FILE (rawRoleEntry) like minRunIntervalOverride, so a
  // config that relies on the top level or a tier name carries no override. Each is spread
  // only when a string, so a file with no overrides yields a payload byte-identical to
  // today's.
  const providerOverrideRaw = rawEntry?.provider;
  const modelOverrideRaw = rawEntry?.model;
  const thinkingOverrideRaw = rawEntry?.thinking;
  const backendOverrideRaw = rawEntry?.backend;
  const providerOverride = typeof providerOverrideRaw === "string" ? providerOverrideRaw : undefined;
  const modelOverride = typeof modelOverrideRaw === "string" ? modelOverrideRaw : undefined;
  const thinkingOverride = typeof thinkingOverrideRaw === "string" ? thinkingOverrideRaw : undefined;
  const backendOverride = typeof backendOverrideRaw === "string" ? backendOverrideRaw : undefined;
  return {
    minRunIntervalOverride,
    providerOverride,
    modelOverride,
    thinkingOverride,
    backendOverride,
  };
}
