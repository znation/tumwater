/** The usage source's registration EXECUTED. test/paseo-plugin-usage-report.test.ts drives the
 * pure half (server/usage-report.ts) with an injected tone function and observed stamp; this
 * file runs the SDK shell's `createUsageSource` — the registration Paseo's Usage view reads —
 * over a fake env, pinning what only the shell decides: the identity fields and the input
 * schema, discovery's one account per remembered checkout with a team (none under a session
 * scope), and the fetch wiring: only the asked checkout's rows, the SDK's own `toneFromUsedPct`
 * for window tones — danger above 90, warning from 70, ok below, the thresholds the SDK
 * documents and the pure half takes injected — and the observed stamp taken at fetch time.
 *
 * The module imports zod and the SDK, which the root package holds neither of (Budgets): this
 * file loads the plugin's SOURCE usage.ts through test/helpers/plugin-schema-source.ts, whose
 * doc explains the resolve hook and the skip. Where the plugin's deps are absent — the check's
 * checkouts — or node cannot strip types, the tests skip instead of failing. */

import test from "node:test";
import assert from "node:assert/strict";
import { loadPluginSource, pluginSchemaSkip, type Schema } from "./helpers/plugin-schema-source.js";

/** The exports the tests execute from server/usage.ts, typed as the tests use them. */
interface UsageSourceRegistrationView {
  id: string;
  label: string;
  provider: string;
  providers: readonly string[];
  input: Schema;
  discover(scope: unknown): Promise<unknown[]>;
  fetch(input: unknown): Promise<unknown>;
}
interface UsageSourceModule {
  createUsageSource(env: {
    loadCheckouts(): { checkouts: readonly { cwd: string; tumwaterAgentIds: readonly string[] }[] };
    fetchRows(cwds: readonly string[]): Promise<unknown>;
  }): UsageSourceRegistrationView;
}

const usageSourceModule = await loadPluginSource<UsageSourceModule>("server/usage.ts");

/** The remembered-checkouts document the tests' env reads: alpha has a team, beta does not. */
const DOC = {
  checkouts: [
    { cwd: "/repos/alpha", tumwaterAgentIds: ["agent-1"] },
    { cwd: "/repos/beta", tumwaterAgentIds: [] },
  ],
};

/** A status row's usage block: three windows spanning the SDK's tone thresholds, one usd
 * balance whose badge tone reads `success`, one recorded detail. */
const ROW = {
  cwd: "/repos/alpha",
  toplevel: null,
  usage: {
    windows: [
      { label: "5h", usedPct: 95, resetsAt: 1765000000000 },
      { label: "weekly", usedPct: 75, resetsAt: null },
      { label: "monthly", usedPct: 50, resetsAt: 1765000000000 },
    ],
    balances: [
      {
        id: "daily",
        label: "Today's spend",
        used: 1.25,
        remaining: 3.75,
        limit: 5,
        unit: "usd",
        resetsAt: 1765000000000,
        tone: "success",
      },
    ],
    details: ["team idle 5m ago"],
  },
};

/** The ISO stamp epoch 1765000000000 reads as — the documented epoch-to-ISO conversion
 * (`new Date(ms).toISOString()`), not a captured output. */
const STAMP_ISO = new Date(1765000000000).toISOString();

/** An env whose rows answer is recorded, not used: the discovery and registration tests never
 * reach it, and the fetch tests replace it. */
function unusedEnv(): { loadCheckouts(): typeof DOC; fetchRows(cwds: readonly string[]): Promise<never> } {
  return {
    loadCheckouts: () => DOC,
    fetchRows: () => Promise.reject(new Error("unused")),
  };
}

test("the registration carries the Usage view's identity and an input that needs a cwd string", { skip: pluginSchemaSkip }, () => {
  const source = usageSourceModule?.createUsageSource(unusedEnv());
  assert.equal(source?.id, "tumwater");
  assert.equal(source?.label, "Tumwater");
  assert.equal(source?.provider, "tumwater");
  assert.deepEqual(source?.providers, ["tumwater"]);
  // The SDK hands an account's input back to fetch unvalidated; the registration's schema is
  // what keeps a non-string cwd out of the Usage view's fetch.
  assert.equal(source?.input.safeParse({ cwd: "/repos/alpha" }).success, true);
  assert.equal(source?.input.safeParse({}).success, false);
  assert.equal(source?.input.safeParse({ cwd: 42 }).success, false);
});

test("discover lists one account per remembered checkout with a team, and none under a session scope", { skip: pluginSchemaSkip }, async () => {
  const source = usageSourceModule?.createUsageSource(unusedEnv());
  const global = await source?.discover({ kind: "global" });
  // The account shape the SDK's UsageAccount reads: a stable key from the directory, the
  // directory's basename as the label, the provider hint, and the cwd the fetch asks with.
  // Beta carries no team, so it lists no account.
  assert.deepEqual(global, [
    { key: "tumwater-_repos_alpha", label: "alpha", provider: "tumwater", input: { cwd: "/repos/alpha" } },
  ]);
  // A session scope carries no checkout, so the Usage view shows the accounts under the
  // global scope only.
  const session = await source?.discover({ kind: "session", provider: "anthropic/claude" });
  assert.deepEqual(session, []);
});

test("fetch asks only the input's checkout and wires the SDK's tone thresholds and the fetch-time stamp", { skip: pluginSchemaSkip }, async () => {
  const asked: string[][] = [];
  const source = usageSourceModule?.createUsageSource({
    loadCheckouts: () => DOC,
    fetchRows: async (cwds) => {
      asked.push([...cwds]);
      return { ok: true, rows: [ROW] };
    },
  });
  const before = Date.now();
  const report = (await source?.fetch({ cwd: "/repos/alpha" })) as {
    status: string;
    observedAt: string;
    windows: unknown[];
    balances: unknown[];
    details: unknown[];
  };
  const after = Date.now();
  // Only the asked checkout's directory is the one asked — never the whole document's.
  assert.deepEqual(asked, [["/repos/alpha"]]);
  const { observedAt, ...rest } = report;
  assert.deepEqual(rest, {
    status: "available",
    // Window tones come from the SDK's own tone function the shell injects: danger above 90,
    // warning from 70, ok below — not from the badge-tone mapping the balances use.
    windows: [
      { id: "5h", label: "5h", usedPct: 95, resetsAt: STAMP_ISO, tone: "danger" },
      { id: "weekly", label: "weekly", usedPct: 75, resetsAt: null, tone: "warning" },
      { id: "monthly", label: "monthly", usedPct: 50, resetsAt: STAMP_ISO, tone: "ok" },
    ],
    // Balances keep the row's fields, render the reset stamp as ISO, and read the badge tone
    // through the SDK tone mapping (`success` reads `ok`).
    balances: [
      {
        id: "daily",
        label: "Today's spend",
        used: 1.25,
        remaining: 3.75,
        limit: 5,
        unit: "usd",
        resetsAt: STAMP_ISO,
        tone: "ok",
      },
    ],
    // A recorded detail is its own label and value, keyed from the text.
    details: [{ id: "team-idle-5m-ago", label: "team idle 5m ago", value: "team idle 5m ago" }],
  });
  // The observed stamp is taken when the fetch runs, not baked into the registration.
  const observed = Date.parse(observedAt);
  assert.ok(
    observed >= before && observed <= after,
    `the observed stamp ${observedAt} falls outside the fetch window [${before}, ${after}]`,
  );
});

test("fetch of an input naming no checkout errors with the parser's sentence and asks no rows", { skip: pluginSchemaSkip }, async () => {
  let calls = 0;
  const source = usageSourceModule?.createUsageSource({
    loadCheckouts: () => DOC,
    fetchRows: async () => {
      calls += 1;
      return { ok: true, rows: [ROW] };
    },
  });
  const report = await source?.fetch({});
  assert.deepEqual(report, {
    status: "error",
    error: "the Tumwater usage request named no checkout directory",
  });
  assert.equal(calls, 0);
});
