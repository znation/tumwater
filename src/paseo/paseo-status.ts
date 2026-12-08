/** The per-checkout status row `tumwater paseo status` answers for the Paseo plugin
 * (plans/paseo-plugin.md "Status at a glance"): a pure builder over the facts one checkout's
 * state needs — the status snapshot, the team liveness reading, and the init check — so the
 * badges, the spend tone and the usage report are tested directly, and the CLI file only
 * resolves paths and prints. Every row carries the team state, the badges tumwater computed,
 * the usage report the plugin's usage source reads, and the dashboard address — the URL of a
 * live loopback bind without a token (the bind record gui-server.ts publishes), else null. */

import fs from "node:fs";
import type { SubscriptionWindowBlock } from "../agent/subscription-account.js";
import { utilizationPct, windowLabel } from "../agent/subscription-account.js";
import { budgetReached, budgetWarning } from "../budget/budget.js";
import { readJsonFile } from "../files/json-files.js";
import { currentBranch, repoToplevel } from "../git/git.js";
import { configPath, guiAddressPath } from "../paths.js";
import { pidAlive } from "../process/process.js";
import { snapshot as readSnapshot } from "../status/status-data.js";
import { teamLiveness, type TeamLiveness } from "../team/team-liveness.js";
import { dayAt } from "../text/datetime.js";
import { usd, usdCap } from "../text/format.js";

/** One checkout's team state: `none` when the directory has no git toplevel, `uninitialized`
 * when it has one but no `tumwater.json`, else the team liveness reading. */
type PaseoState = "none" | "uninitialized" | "running" | "restarting" | "elsewhere" | "down";

/** Badge tone vocabulary shared by the state, main, questions and spend badges. */
type PaseoTone = "success" | "warning" | "danger" | "muted" | "info";

/** One workspace-row badge: a Lucide icon name, a short label, the tone, and the sentence a
 * screen reader speaks. */
interface PaseoBadge {
  icon: string;
  label: string;
  tone: PaseoTone;
  accessibilityLabel: string;
}

/** One usage window report the plugin's usage source renders: the label, the consumed percent,
 * and the epoch-ms reset instant (null when the account reported none). */
interface PaseoUsageWindow {
  label: string;
  usedPct: number;
  resetsAt: number | null;
}

/** One usage balance report: the id, label, used/remaining/limit figures in `unit`, the reset
 * instant, and the tone. */
interface PaseoUsageBalance {
  id: string;
  label: string;
  used: number;
  remaining: number;
  limit: number;
  unit: "usd";
  resetsAt: number;
  tone: PaseoTone;
}

/** The usage report shape the plugin's `registerUsageSource` fetch returns. */
interface PaseoUsage {
  windows: PaseoUsageWindow[];
  balances: PaseoUsageBalance[];
  details: string[];
}

/** One checkout's answer row. */
export interface PaseoStatusRow {
  cwd: string;
  toplevel: string | null;
  state: PaseoState;
  /** Where the team runs when `state` is `elsewhere`: the lease's checkout and branch. */
  elsewhere?: { checkout: string; branch: string };
  branch: string | null;
  paused: boolean;
  questions: number;
  mainRed: boolean;
  budget: { spentUsd: number; capUsd: number; resetsAt: number };
  /** The dashboard's bound address for a live loopback bind without a token, else null
   * (part 5a/13: the collector reads the bind record gui-server.ts publishes). */
  dashboardUrl: string | null;
  badges: PaseoBadge[];
  usage: PaseoUsage;
}

/** The facts `buildStatusRow` needs for one checkout — everything the async collector reads,
 * gathered, so the builder stays pure and the tests drive it directly. */
export interface PaseoStatusFacts {
  cwd: string;
  toplevel: string | null;
  state: PaseoState;
  liveness: TeamLiveness | null;
  branch: string | null;
  paused: boolean;
  questions: number;
  mainRed: boolean;
  spentUsd: number;
  capUsd: number;
  subscriptionWindows: SubscriptionWindowBlock[];
  /** The dashboard's bound address when it is safe to share — a loopback bind without a
   * token whose recorded pid is alive (part 5a/13's collector verdict); absent or null
   * otherwise, and the row reports null. */
  dashboardUrl?: string | null;
  now: Date;
}

/** The spend badge's tone: `danger` at the cap, `warning` from the 80% threshold, `muted`
 * below it — the same verdicts `budgetReached`/`budgetWarning` give the gate, so the plugin's
 * badge cannot disagree with the team's own budget reading. */
function spendTone(spentUsd: number, capUsd: number): PaseoTone {
  const budget = { spentUsd, capUsd };
  if (budgetReached(budget)) return "danger";
  if (budgetWarning(budget)) return "warning";
  return "muted";
}

/** The team-state badge, or null for a checkout with no team state to show (`none`,
 * `uninitialized`). A standing pause marker reads `warning` with the pause icon whatever the
 * liveness says, so the badge the operator paused under is the one that shows. */
function stateBadge(facts: PaseoStatusFacts): PaseoBadge | null {
  if (facts.paused)
    return {
      icon: "pause",
      label: "team paused",
      tone: "warning",
      accessibilityLabel: "The team is paused",
    };
  switch (facts.state) {
    case "running":
      return {
        icon: "activity",
        label: "team running",
        tone: "success",
        accessibilityLabel: "The team is running",
      };
    case "restarting":
      return {
        icon: "refresh-cw",
        label: "team restarting",
        tone: "warning",
        accessibilityLabel: "The team is restarting onto a new build",
      };
    case "elsewhere":
      return {
        icon: "server",
        label: "team elsewhere",
        tone: "muted",
        accessibilityLabel: "The team is running in another checkout of this repository",
      };
    case "down":
      return {
        icon: "circle-slash",
        label: "team down",
        tone: "danger",
        accessibilityLabel: "The team is not running",
      };
    default:
      return null;
  }
}

/** The badges for one checkout: the team state, red main, open questions (only when there are
 * some) and today's spend (only while a cap stands — a cap of 0 disables the budget and has no
 * tone to report). */
function badgesFor(facts: PaseoStatusFacts): PaseoBadge[] {
  const badges: PaseoBadge[] = [];
  const state = stateBadge(facts);
  if (state !== null) badges.push(state);
  if (facts.mainRed)
    badges.push({
      icon: "alert-triangle",
      label: "main red",
      tone: "danger",
      accessibilityLabel: "The newest main build check failed",
    });
  if (facts.questions > 0)
    badges.push({
      icon: "help-circle",
      label: `${facts.questions} open questions`,
      tone: "info",
      accessibilityLabel: `${facts.questions} open questions need an answer`,
    });
  if (facts.capUsd > 0) {
    const tone = spendTone(facts.spentUsd, facts.capUsd);
    badges.push({
      icon: "dollar-sign",
      label: `spend ${usd(facts.spentUsd)}/${usdCap(facts.capUsd)}`,
      tone,
      accessibilityLabel: `Today's spend is ${usd(facts.spentUsd)} of the ${usdCap(facts.capUsd)} cap`,
    });
  }
  return badges;
}

/** The usage report for one checkout: the `usd` "Today's spend" balance (used = today's spend,
 * limit = the cap, resetting at the local day's end — `dayAt(-1)` is tomorrow's midnight) and,
 * when a subscription backend reported a window, that window with its consumed percent and
 * reset. */
function usageFor(facts: PaseoStatusFacts): PaseoUsage {
  const resetsAt = dayAt(-1, facts.now).getTime();
  const balances: PaseoUsageBalance[] = [
    {
      id: "spend-today",
      label: "Today's spend",
      used: facts.spentUsd,
      remaining: Math.max(0, facts.capUsd - facts.spentUsd),
      limit: facts.capUsd,
      unit: "usd",
      resetsAt,
      tone: spendTone(facts.spentUsd, facts.capUsd),
    },
  ];
  const windows: PaseoUsageWindow[] = [];
  for (const block of facts.subscriptionWindows) {
    const primary = block.primary;
    if (primary === undefined) continue;
    windows.push({
      label: `${block.label} ${windowLabel(primary.type)}`,
      usedPct: utilizationPct(primary.utilization ?? 0),
      resetsAt: primary.resetsAt ?? null,
    });
  }
  return { windows, balances, details: [] };
}

/** Build one checkout's answer row from its gathered facts — pure, so the badge tones and the
 * usage figures are testable without a repo on disk. */
export function buildStatusRow(facts: PaseoStatusFacts): PaseoStatusRow {
  const row: PaseoStatusRow = {
    cwd: facts.cwd,
    toplevel: facts.toplevel,
    state: facts.state,
    branch: facts.branch,
    paused: facts.paused,
    questions: facts.questions,
    mainRed: facts.mainRed,
    budget: {
      spentUsd: facts.spentUsd,
      capUsd: facts.capUsd,
      resetsAt: dayAt(-1, facts.now).getTime(),
    },
    dashboardUrl: facts.dashboardUrl ?? null,
    badges: badgesFor(facts),
    usage: usageFor(facts),
  };
  if (facts.state === "elsewhere" && facts.liveness !== null)
    row.elsewhere = {
      checkout: facts.liveness.root ?? "",
      branch: facts.liveness.branch ?? "",
    };
  return row;
}

/** The facts for a checkout with nothing to read: `none` (no git toplevel) or `uninitialized`
 * (a toplevel with no `tumwater.json`) — the plan reads nothing else for either. */
function emptyFacts(
  cwd: string,
  toplevel: string | null,
  state: PaseoState,
  now: Date,
): PaseoStatusFacts {
  return {
    cwd,
    toplevel,
    state,
    liveness: null,
    branch: null,
    paused: false,
    questions: 0,
    mainRed: false,
    spentUsd: 0,
    capUsd: 0,
    subscriptionWindows: [],
    now,
  };
}

/** The bind record gui-server.ts publishes while a dashboard listens (host "*" for the
 * all-interfaces bind, the loopback address otherwise; token gates the routes; pid makes a
 * stale record detectable). */
interface GuiAddressRecord {
  host?: unknown;
  port?: unknown;
  token?: unknown;
  pid?: unknown;
}

/** The loopback hosts a bind record may name: the literal the server binds ("127.0.0.1")
 * and the two spellings a hand-edited or foreign record might use for the same machine. */
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

/** The dashboardUrl for a checkout, or null: the record only earns a URL when the bind is
 * loopback (the URL is this machine's, not a network one), no token gates it (a token never
 * goes in a URL), its port is a real port, and its recorded pid is still alive — a SIGKILL'd
 * dashboard leaves the record behind, and pointing at its dead port would be a lie. Missing,
 * torn or foreign-shaped records read as null, the same no-data policy as every state file. */
function readDashboardUrl(toplevel: string): string | null {
  const record = readJsonFile<GuiAddressRecord>(guiAddressPath(toplevel));
  if (record === null) return null;
  if (record.token !== false) return null;
  if (typeof record.host !== "string" || !LOOPBACK_HOSTS.has(record.host)) return null;
  if (typeof record.port !== "number" || !Number.isInteger(record.port) || record.port <= 0)
    return null;
  if (typeof record.pid !== "number" || !pidAlive(record.pid)) return null;
  return `http://127.0.0.1:${record.port}/`;
}

/** Gather one checkout's facts and build its row: resolve the git toplevel (`none` when there
 * is none), check `tumwater.json` (`uninitialized` when it is missing), else read the status
 * snapshot, the team liveness and the current branch. */
export async function collectStatusRow(cwd: string, now = new Date()): Promise<PaseoStatusRow> {
  const toplevel = await repoToplevel(cwd);
  if (toplevel === null) return buildStatusRow(emptyFacts(cwd, null, "none", now));
  if (!fs.existsSync(configPath(toplevel)))
    return buildStatusRow(emptyFacts(cwd, toplevel, "uninitialized", now));
  const [snap, branch] = await Promise.all([readSnapshot(toplevel), currentBranch(toplevel)]);
  const liveness = teamLiveness(toplevel);
  return buildStatusRow({
    cwd,
    toplevel,
    state: liveness.state,
    liveness,
    branch,
    paused: snap.paused,
    questions: snap.questions,
    mainRed: snap.mainCheck?.status === "failed",
    spentUsd: snap.budget.spentUsd,
    capUsd: snap.budget.capUsd,
    subscriptionWindows: snap.subscriptionWindows ?? [],
    dashboardUrl: readDashboardUrl(toplevel),
    now,
  });
}
