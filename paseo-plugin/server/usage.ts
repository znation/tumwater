/** The usage source (plans/paseo-plugin.md "Status at a glance", part 4/13): Paseo's Usage
 * view lists one Tumwater account per remembered team checkout, and each account's report is
 * that checkout's status row `usage` — the `usd` "Today's spend" balance against the cap, the
 * subscription windows when the team runs claude jobs, and the details tumwater recorded.
 * The figures and the tone are computed by src/paseo/paseo-status.ts; the translation into the
 * SDK's report shape lives in `usage-report.ts`, which touches neither the SDK nor zod, so the
 * suite drives it directly. This module is the thin shell that wires the SDK's source
 * registration, the checkout schema and the status CLI together. */

import { z } from "zod";
import {
  type UsageReport,
  type UsageSourceRegistration,
} from "@getpaseo/plugin/server";
import {
  toneFromUsedPct,
  type UsageAccount,
} from "@getpaseo/plugin/server/usage";
import { loadCheckoutsDocument, type CheckoutsDocument } from "../shared/settings.js";
import { fetchStatusRows } from "./status.js";
import { checkoutDirOf, usageAccounts, usageReportFromRows } from "./usage-report.js";

/** The environment the source reads: the remembered-checkouts document and the status rows. */
export interface UsageEnv {
  loadCheckouts(): CheckoutsDocument;
  fetchRows(
    cwds: readonly string[],
  ): Promise<{ ok: true; rows: import("../shared/status.js").StatusRow[] } | { ok: false; message: string }>;
}

/** Build the usage source. Global discovery lists one account per remembered checkout with a
 * team; a session scope carries no checkout, so the Usage view shows the accounts under the
 * global scope only. `fetch` runs the checkout's status row into the SDK's report shape. */
export function createUsageSource(env: UsageEnv): UsageSourceRegistration {
  return {
    id: "tumwater",
    label: "Tumwater",
    provider: "tumwater",
    providers: ["tumwater"],
    input: z.object({ cwd: z.string() }),
    async discover(scope): Promise<UsageAccount[]> {
      return usageAccounts(scope, env.loadCheckouts().checkouts);
    },
    async fetch(input): Promise<UsageReport> {
      const dir = checkoutDirOf(input);
      if (!dir.ok) return { status: "error", error: dir.message };
      const answer = await env.fetchRows([dir.cwd]);
      return usageReportFromRows(answer, dir.cwd, toneFromUsedPct, new Date().toISOString());
    },
  };
}
