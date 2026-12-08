/** The usage source (plans/paseo-plugin.md "Status at a glance", part 4/13): Paseo's Usage
 * view lists one Tumwater account per remembered team checkout, and each account's report is
 * that checkout's status row `usage` — the `usd` "Today's spend" balance against the cap, the
 * subscription windows when the team runs claude jobs, and the details tumwater recorded.
 * The figures and the tone are computed by src/paseo/paseo-status.ts; this module only
 * translates them into the SDK's report shape and discovers the accounts. */

import path from "node:path";
import { z } from "zod";
import {
  type UsageBalance,
  type UsageDetail,
  type UsageReport,
  type UsageSourceRegistration,
  type UsageWindow,
} from "@getpaseo/plugin/server";
import {
  toneFromUsedPct,
  type UsageAccount,
} from "@getpaseo/plugin/server/usage";
import { loadCheckoutsDocument, type CheckoutsDocument } from "../shared/settings.js";
import { fetchStatusRows } from "./status.js";

/** The SDK tone for a tumwater badge tone: the vocabulary differs by one word (`success` vs
 * `ok`) and the SDK has no `muted`/`info` — those read as `default`. */
function sdkTone(tone: "success" | "warning" | "danger" | "muted" | "info"): UsageWindow["tone"] {
  if (tone === "success") return "ok";
  if (tone === "warning") return "warning";
  if (tone === "danger") return "danger";
  return "default";
}

/** A stable account key from a directory: the SDK allows [A-Za-z0-9._-]{1,128}, never a raw
 * path. */
function accountKey(cwd: string): string {
  const key = cwd.replace(/[^A-Za-z0-9._-]/gu, "_");
  return `tumwater-${key}`.slice(0, 128);
}

/** A stable window identity from its label. */
function windowId(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "") || "window";
}

function epochToIso(ms: number): string {
  return new Date(ms).toISOString();
}

/** The environment the source reads: the remembered-checkouts document and the status rows. */
export interface UsageEnv {
  loadCheckouts(): CheckoutsDocument;
  fetchRows(
    cwds: readonly string[],
  ): Promise<{ ok: true; rows: import("../shared/status.js").StatusRow[] } | { ok: false; message: string }>;
}

/** Build the usage source. Global discovery lists one account per remembered checkout with a
 * team; a session scope carries no checkout (the SDK's session scope names only the model
 * provider and the provider's launch, never the session's directory), so session discovery
 * lists none and the Usage view shows the accounts under the global scope only. `fetch` runs
 * the checkout's status row into the SDK's report shape. */
export function createUsageSource(env: UsageEnv): UsageSourceRegistration {
  return {
    id: "tumwater",
    label: "Tumwater",
    provider: "tumwater",
    providers: ["tumwater"],
    input: z.object({ cwd: z.string() }),
    async discover(scope): Promise<UsageAccount[]> {
      if (scope.kind !== "global") return [];
      const doc = env.loadCheckouts();
      return doc.checkouts
        .filter((record) => record.tumwaterAgentIds.length > 0)
        .map((record) => ({
          key: accountKey(record.cwd),
          label: path.basename(record.cwd),
          provider: "tumwater",
          input: { cwd: record.cwd },
        }));
    },
    async fetch(input): Promise<UsageReport> {
      const record = (input ?? {}) as { cwd?: unknown };
      if (typeof record["cwd"] !== "string" || record["cwd"] === "")
        return { status: "error", error: "the Tumwater usage request named no checkout directory" };
      const cwd = record["cwd"];
      const answer = await env.fetchRows([cwd]);
      if (!answer.ok) return { status: "error", error: answer.message };
      const row = answer.rows.find((candidate) => candidate.cwd === cwd || candidate.toplevel === cwd);
      if (row === undefined) return { status: "error", error: `tumwater reported no status for ${cwd}` };
      return {
        status: "available",
        observedAt: new Date().toISOString(),
        windows: row.usage.windows.map((usageWindow) => ({
          id: windowId(usageWindow.label),
          label: usageWindow.label,
          usedPct: usageWindow.usedPct,
          resetsAt: usageWindow.resetsAt === null ? null : epochToIso(usageWindow.resetsAt),
          tone: toneFromUsedPct(usageWindow.usedPct),
        })),
        balances: row.usage.balances.map((balance): UsageBalance => ({
          id: balance.id,
          label: balance.label,
          used: balance.used,
          remaining: balance.remaining,
          limit: balance.limit,
          unit: "usd",
          resetsAt: epochToIso(balance.resetsAt),
          tone: sdkTone(balance.tone),
        })),
        details: row.usage.details.map((detail): UsageDetail => ({
          id: windowId(detail),
          label: detail,
          value: detail,
        })),
      };
    },
  };
}
