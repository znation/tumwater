/** The pure half of the usage-source glue (plans/paseo-plugin.md part 4/13): the account key
 * and window ids the SDK reads, the badge-tone translation, the checkout-directory check on a
 * fetch input, and the status row's `usage` read into the report shape. The tone function is
 * injected — the SDK's `toneFromUsedPct` (and zod, and @getpaseo) do not exist at the repo
 * root — and the observed stamp is injected so the report's timing is pinned, the way the
 * status glue's tests inject its CLI runner. The error sentences are the contract: the Usage
 * view shows them verbatim, and the row's `usage` shape is pinned to src/paseo's emission by
 * test/paseo-plugin.test.ts's text check over shared/status.ts, which this file mirrors. */

import test from "node:test";
import assert from "node:assert/strict";
import {
  accountKey,
  checkoutDirOf,
  epochToIso,
  fetchUsageReport,
  sdkTone,
  usageAccounts,
  usageReportFromRows,
  windowId,
  type StatusRowLike,
} from "../paseo-plugin/server/usage-report.js";

/** 2025-01-01T00:00:00Z in epoch millis — a stamp src/paseo/paseo-status.ts could emit. */
const EPOCH_2025 = 1735689600000;

/** One status row with the usage block the test hands it. */
function row(usage: StatusRowLike["usage"], cwd = "/repo", toplevel: string | null = cwd): StatusRowLike {
  return { cwd, toplevel, usage };
}

/** The report's tone: a stand-in for the SDK's `toneFromUsedPct`, so a test can see the
 * function's own output land on the window rather than any tone this module computes. */
const toneStub = (usedPct: number): string => (usedPct >= 80 ? "hot" : "mild");

test("checkoutDirOf: only a non-empty string cwd names a checkout", () => {
  for (const input of [undefined, null, {}, { cwd: 42 }, { cwd: "" }]) {
    assert.deepEqual(checkoutDirOf(input), {
      ok: false,
      message: "the Tumwater usage request named no checkout directory",
    });
  }
  assert.deepEqual(checkoutDirOf({ cwd: "/repo/a" }), { ok: true, cwd: "/repo/a" });
});

test("sdkTone: success reads ok, warning and danger keep, muted and info read default", () => {
  assert.equal(sdkTone("success"), "ok");
  assert.equal(sdkTone("warning"), "warning");
  assert.equal(sdkTone("danger"), "danger");
  assert.equal(sdkTone("muted"), "default");
  assert.equal(sdkTone("info"), "default");
});

test("accountKey: outside characters become underscores, the prefix stays, 128 caps the key", () => {
  assert.equal(accountKey("/repo/a"), "tumwater-_repo_a");
  assert.equal(accountKey("/Users/x/Code/my-repo_v1.2"), "tumwater-_Users_x_Code_my-repo_v1.2");
  const long = accountKey("a".repeat(200));
  assert.equal(long.length, 128);
  assert.ok(long.startsWith("tumwater-"));
});

test("windowId: labels lower-case to dashes, and an empty identity reads as window", () => {
  assert.equal(windowId("Claude 5-hour limit!"), "claude-5-hour-limit");
  assert.equal(windowId("plan: max"), "plan-max");
  assert.equal(windowId("!!!"), "window");
  assert.equal(windowId(""), "window");
});

test("epochToIso: epoch millis render as the SDK's ISO stamp", () => {
  assert.equal(epochToIso(EPOCH_2025), "2025-01-01T00:00:00.000Z");
});

test("epochToIso: a stamp outside the JS date range reads null instead of throwing", () => {
  // Finite but past ±8.64e15 ms: zod's z.number() accepts it, `new Date` rejects it.
  assert.equal(epochToIso(1e16), null);
  assert.equal(epochToIso(-1e16), null);
  assert.equal(epochToIso(NaN), null);
  assert.equal(epochToIso(Infinity), null);
});

test("a row's out-of-range reset stamps read null rather than throwing the report", () => {
  const usage = {
    windows: [{ label: "Claude 5h", usedPct: 42.5, resetsAt: 1e16 }],
    balances: [
      {
        id: "spend-today",
        label: "Today's spend",
        used: 1.25,
        remaining: 3.75,
        limit: 5,
        unit: "usd" as const,
        resetsAt: 1e16,
        tone: "muted" as const,
      },
    ],
    details: [],
  };
  const result = usageReportFromRows({ ok: true, rows: [row(usage)] }, "/repo", toneStub, "stamp");
  assert.equal(result["status"], "available");
  const windows = result["status"] === "available" ? result["windows"] : [];
  const balances = result["status"] === "available" ? result["balances"] : [];
  assert.equal(windows[0]?.resetsAt, null);
  assert.equal(balances[0]?.resetsAt, null);
});

test("usageAccounts: a session scope lists none, even with checkouts in hand", () => {
  const checkouts = [{ cwd: "/repo/alpha", tumwaterAgentIds: ["agent-1"] }];
  assert.deepEqual(usageAccounts({ kind: "session" }, checkouts), []);
});

test("usageAccounts: global lists one account per checkout with a team, keyed from the directory", () => {
  const checkouts = [
    { cwd: "/repo/beta", tumwaterAgentIds: [] },
    { cwd: "/repo/alpha", tumwaterAgentIds: ["agent-1"] },
  ];
  assert.deepEqual(usageAccounts({ kind: "global" }, checkouts), [
    { key: "tumwater-_repo_alpha", label: "alpha", provider: "tumwater", input: { cwd: "/repo/alpha" } },
  ]);
});

test("a failed rows answer surfaces its message unchanged", () => {
  const result = usageReportFromRows(
    { ok: false, message: "tumwater was not found on this machine's PATH" },
    "/repo",
    toneStub,
    "2026-12-07T00:00:00.000Z",
  );
  assert.deepEqual(result, {
    status: "error",
    error: "tumwater was not found on this machine's PATH",
  });
});

test("a row the answer does not carry reports as missing, naming the directory", () => {
  for (const rows of [[], [row({ windows: [], balances: [], details: [] }, "/other")]]) {
    const result = usageReportFromRows({ ok: true, rows }, "/repo", toneStub, "2026-12-07T00:00:00.000Z");
    assert.deepEqual(result, { status: "error", error: "tumwater reported no status for /repo" });
  }
});

test("the row matches on its cwd or on its git toplevel", () => {
  const usage = { windows: [], balances: [], details: [] };
  const byCwd = usageReportFromRows({ ok: true, rows: [row(usage)] }, "/repo", toneStub, "stamp");
  assert.equal(byCwd["status"], "available");
  const byToplevel = usageReportFromRows(
    { ok: true, rows: [row(usage, "/worktree/wt", "/repo")] },
    "/repo",
    toneStub,
    "stamp",
  );
  assert.equal(byToplevel["status"], "available");
});

test("the available report maps windows with the injected tone, ISO resets and the observed stamp", () => {
  const usage = {
    windows: [
      { label: "Claude 5h", usedPct: 42.5, resetsAt: null },
      { label: "Claude 7d", usedPct: 80, resetsAt: EPOCH_2025 },
    ],
    balances: [],
    details: [],
  };
  const result = usageReportFromRows({ ok: true, rows: [row(usage)] }, "/repo", toneStub, "2026-12-07T00:00:00.000Z");
  assert.deepEqual(result, {
    status: "available",
    observedAt: "2026-12-07T00:00:00.000Z",
    windows: [
      { id: "claude-5h", label: "Claude 5h", usedPct: 42.5, resetsAt: null, tone: "mild" },
      { id: "claude-7d", label: "Claude 7d", usedPct: 80, resetsAt: "2025-01-01T00:00:00.000Z", tone: "hot" },
    ],
    balances: [],
    details: [],
  });
});

test("balances carry the usd unit, ISO resets and the sdk tone; details are label, id and value", () => {
  const usage = {
    windows: [],
    balances: [
      {
        id: "spend-today",
        label: "Today's spend",
        used: 1.25,
        remaining: 3.75,
        limit: 5,
        unit: "usd" as const,
        resetsAt: EPOCH_2025,
        tone: "muted" as const,
      },
    ],
    details: ["plan: max"],
  };
  const result = usageReportFromRows({ ok: true, rows: [row(usage)] }, "/repo", toneStub, "stamp");
  assert.deepEqual(result, {
    status: "available",
    observedAt: "stamp",
    windows: [],
    balances: [
      {
        id: "spend-today",
        label: "Today's spend",
        used: 1.25,
        remaining: 3.75,
        limit: 5,
        unit: "usd",
        resetsAt: "2025-01-01T00:00:00.000Z",
        tone: "default",
      },
    ],
    details: [{ id: "plan-max", label: "plan: max", value: "plan: max" }],
  });
});

test("fetchUsageReport: an input naming no checkout errors with the parser's sentence, rows never asked", async () => {
  let rowsCalls = 0;
  const report = await fetchUsageReport(
    { cwd: "" },
    async () => {
      rowsCalls++;
      return { ok: true, rows: [] };
    },
    toneStub,
    "2026-12-07T00:00:00.000Z",
  );
  assert.deepEqual(report, {
    status: "error",
    error: "the Tumwater usage request named no checkout directory",
  });
  assert.equal(rowsCalls, 0);
});

test("fetchUsageReport: a valid input asks only that checkout and reports its row with the injected tone and stamp", async () => {
  const asked: string[][] = [];
  const report = await fetchUsageReport(
    { cwd: "/repo/alpha" },
    async (cwds) => {
      asked.push([...cwds]);
      return { ok: true, rows: [row({ windows: [{ label: "Claude 7d", usedPct: 90, resetsAt: EPOCH_2025 }], balances: [], details: [] }, "/repo/alpha")] };
    },
    toneStub,
    "2026-12-07T00:00:00.000Z",
  );
  assert.deepEqual(asked, [["/repo/alpha"]]);
  assert.deepEqual(report, {
    status: "available",
    observedAt: "2026-12-07T00:00:00.000Z",
    windows: [
      { id: "claude-7d", label: "Claude 7d", usedPct: 90, resetsAt: "2025-01-01T00:00:00.000Z", tone: "hot" },
    ],
    balances: [],
    details: [],
  });
});
