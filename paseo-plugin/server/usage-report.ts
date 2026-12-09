/** The usage report over a status row (plans/paseo-plugin.md "Status at a glance", part 4/13):
 * the pure half of the usage-source glue — the account key and window ids, the badge-tone
 * translation, the checkout-directory check on a fetch input, and the status row's `usage`
 * read into the SDK's report shape. It sits apart from `usage.ts` because that module is the
 * one that touches the SDK, zod and the CLI at runtime; this one touches none of them (only
 * `node:path`), so the suite drives it with an injected tone function and an injected
 * observed stamp the way it drives the status glue's injected runner. The figures and the
 * tone are computed upstream by src/paseo/paseo-status.ts; this module only translates. */

import path from "node:path";

/** The SDK's tone vocabulary. The tumwater badge vocabulary differs by one word (`success` vs
 * `ok`) and the SDK has no `muted`/`info` — those read as `default`. */
export type SdkTone = "ok" | "warning" | "danger" | "default";

/** The badge-tone vocabulary the status row schema carries (shared/status.ts's `toneSchema`). */
export type RowTone = "success" | "warning" | "danger" | "muted" | "info";

/** A tumwater badge tone as the SDK tone for a usage window or balance. */
export function sdkTone(tone: RowTone): SdkTone {
  if (tone === "success") return "ok";
  if (tone === "warning") return "warning";
  if (tone === "danger") return "danger";
  return "default";
}

/** A stable account key from a directory: the SDK allows [A-Za-z0-9._-]{1,128}, never a raw
 * path. */
export function accountKey(cwd: string): string {
  const key = cwd.replace(/[^A-Za-z0-9._-]/gu, "_");
  return `tumwater-${key}`.slice(0, 128);
}

/** A stable window identity from its label. */
export function windowId(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "") || "window";
}

/** An epoch-millis stamp as the SDK's ISO string, or null when the stamp is not a representable
 * JS date (non-finite, or outside ±8.64e15 ms — a finite number the row schema accepts but
 * `new Date` rejects). The SDK reads a null reset as "no reset reported"; `toISOString`'s
 * RangeError must not escape the usage fetch on a stamp the CLI and plugin merely disagree on. */
export function epochToIso(ms: number): string | null {
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** One account the global discovery lists, as the SDK's usage account type reads it. */
export interface UsageAccountView {
  key: string;
  label: string;
  provider: "tumwater";
  input: { cwd: string };
}

/** The accounts the global scope lists: one per remembered checkout with a team, keyed and
 * labelled from the directory. A session scope carries no checkout — the SDK's session scope
 * names only the model provider and the provider's launch, never the session's directory — so
 * it lists none and the Usage view shows the accounts under the global scope only. */
export function usageAccounts(
  scope: { kind: string },
  checkouts: readonly { cwd: string; tumwaterAgentIds: readonly string[] }[],
): UsageAccountView[] {
  if (scope.kind !== "global") return [];
  return checkouts
    .filter((record) => record.tumwaterAgentIds.length > 0)
    .map((record) => ({
      key: accountKey(record.cwd),
      label: path.basename(record.cwd),
      provider: "tumwater",
      input: { cwd: record.cwd },
    }));
}

/** The status row's `usage` block, structurally what shared/status.ts's schema parses. */
export interface RowUsage {
  windows: readonly { label: string; usedPct: number; resetsAt: number | null }[];
  balances: readonly {
    id: string;
    label: string;
    used: number;
    remaining: number;
    limit: number;
    unit: "usd";
    resetsAt: number;
    tone: RowTone;
  }[];
  details: readonly string[];
}

/** A status row the report lookup can match on, structurally what the row schema parses. */
export interface StatusRowLike {
  cwd: string;
  toplevel: string | null;
  usage: RowUsage;
}

/** A rows answer, structurally what `fetchStatusRows` resolves to: the rows, or the sentence
 * to show the user when there are none. */
export type RowsAnswer = { ok: true; rows: readonly StatusRowLike[] } | { ok: false; message: string };

/** One usage window of the report, with the window tone's type carried by the SDK's own tone
 * function, which the shell injects. */
export interface UsageWindowReport<Tone> {
  id: string;
  label: string;
  usedPct: number;
  resetsAt: string | null;
  tone: Tone;
}

/** One usd balance of the report. */
export interface UsageBalanceReport {
  id: string;
  label: string;
  used: number;
  remaining: number;
  limit: number;
  unit: "usd";
  /** The reset instant, or null when the row's stamp is not a representable JS date. */
  resetsAt: string | null;
  tone: SdkTone;
}

/** One recorded detail of the report: the text is both its label and its value. */
export interface UsageDetailReport {
  id: string;
  label: string;
  value: string;
}

/** The available report, or the error the Usage view shows. */
export type UsageReportResult<Tone> =
  | {
      status: "available";
      observedAt: string;
      windows: UsageWindowReport<Tone>[];
      balances: UsageBalanceReport[];
      details: UsageDetailReport[];
    }
  | { status: "error"; error: string };

/** The checkout directory a fetch input names: the SDK hands the account's `input` back
 * unvalidated, so anything but a non-empty string cwd reads as the no-checkout error. */
export function checkoutDirOf(input: unknown): { ok: true; cwd: string } | { ok: false; message: string } {
  const record = (input ?? {}) as { cwd?: unknown };
  if (typeof record["cwd"] !== "string" || record["cwd"] === "")
    return { ok: false, message: "the Tumwater usage request named no checkout directory" };
  return { ok: true, cwd: record["cwd"] };
}

/** Read the asked checkout's status row into the SDK's report shape. The row matches on its
 * `cwd` or its git `toplevel` — a remembered checkout and the directory Paseo names can differ
 * by a symlink or a worktree path. A failed rows answer surfaces its message unchanged; a row
 * the answer does not carry reports as missing, naming the directory. Window tones come from
 * the injected SDK tone function; balance tones from `sdkTone`; reset stamps render from epoch
 * millis to ISO, and a stamp that is not a representable JS date (a window's `null`, a
 * balance's out-of-Date-range number) reads as `null` — "no reset reported". */
export function usageReportFromRows<Tone>(
  answer: RowsAnswer,
  cwd: string,
  toneFromUsedPct: (usedPct: number) => Tone,
  observedAt: string,
): UsageReportResult<Tone> {
  if (!answer.ok) return { status: "error", error: answer.message };
  const row = answer.rows.find((candidate) => candidate.cwd === cwd || candidate.toplevel === cwd);
  if (row === undefined) return { status: "error", error: `tumwater reported no status for ${cwd}` };
  return {
    status: "available",
    observedAt,
    windows: row.usage.windows.map((usageWindow) => ({
      id: windowId(usageWindow.label),
      label: usageWindow.label,
      usedPct: usageWindow.usedPct,
      resetsAt: usageWindow.resetsAt === null ? null : epochToIso(usageWindow.resetsAt),
      tone: toneFromUsedPct(usageWindow.usedPct),
    })),
    balances: row.usage.balances.map((balance): UsageBalanceReport => ({
      id: balance.id,
      label: balance.label,
      used: balance.used,
      remaining: balance.remaining,
      limit: balance.limit,
      unit: "usd",
      resetsAt: epochToIso(balance.resetsAt),
      tone: sdkTone(balance.tone),
    })),
    details: row.usage.details.map((detail): UsageDetailReport => ({
      id: windowId(detail),
      label: detail,
      value: detail,
    })),
  };
}

/** The usage source's fetch, in pure form: parse the input into a checkout directory, then read
 * that checkout's status row into the report shape. An input naming no checkout errors with the
 * parser's own sentence before any rows call fires — the Usage view shows that sentence — and a
 * valid input's directory is the only one asked, with the injected tone function and observed
 * stamp handed to usageReportFromRows. */
export async function fetchUsageReport<Tone>(
  input: unknown,
  fetchRows: (cwds: readonly string[]) => Promise<RowsAnswer>,
  toneFromUsedPct: (usedPct: number) => Tone,
  observedAt: string,
): Promise<UsageReportResult<Tone>> {
  const dir = checkoutDirOf(input);
  if (!dir.ok) return { status: "error", error: dir.message };
  const answer = await fetchRows([dir.cwd]);
  return usageReportFromRows(answer, dir.cwd, toneFromUsedPct, observedAt);
}
