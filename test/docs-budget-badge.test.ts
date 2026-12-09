import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { oneLine } from "./helpers/oracles.js";
import { budgetBadge, subscriptionWindowTone } from "../src/ui/badges.js";
import type { SubscriptionWindowBlock } from "../src/agent/subscription-account.js";

/** The budget badge fragment docs/backends.md quotes must match what badges.ts's
 * `budgetBadge` actually emits while the over-cap fallback carries the team, so a rename
 * or reword of the badge's over-cap wording fails here and names the docs file. The
 * fixture is the doc's own reading: $10.02 spent against a $10 cap (so the gate is
 * engaged), no forecast, not free, one fallback pair. */

const ROOT = repoRoot(fileURLToPath(import.meta.url));
const DOC = "docs/backends.md";
/** A backtick-quoted fragment starting `· budget:` and ending `(cost n/a)` — the one
 * badge reading the docs quote today (grep of README.md and docs/*.md names only this
 * file; if a second quoting doc appears, extend the scan here). */
const FRAGMENT_RE = /`(· budget:[^`]*\(cost n\/a\))`/g;

test("docs/backends.md quotes the budget badge exactly as budgetBadge emits it", () => {
  const text = fs.readFileSync(path.join(ROOT, DOC), "utf8");
  const quoted: Array<{ line: number; fragment: string }> = [];
  FRAGMENT_RE.lastIndex = 0;
  for (let m = FRAGMENT_RE.exec(text); m !== null; m = FRAGMENT_RE.exec(text)) {
    const lineNumber = text.slice(0, m.index).split("\n").length;
    quoted.push({ line: lineNumber, fragment: m[1]! });
  }
  assert.equal(
    quoted.length,
    1,
    `${DOC}: expected exactly one backtick-quoted \`· budget: … (cost n/a)\` fragment, found ${quoted.length}`,
  );

  // The badge's own formatting rules, worked out by hand: usd(10.02) is `$10.02`,
  // usdCap(10) drops the bare `.00` to `$10`, capHitAt null stands no forecast, and
  // fallbackDisplayPair renders a pair with a model (and no non-pi backend) as the bare
  // model, so the engaged fallback reads ` · over-cap model: <model> (cost n/a)`.
  const expected = "· budget: $10.02/$10 today · over-cap model: <model> (cost n/a)";

  const emitted = budgetBadge({
    spentUsd: 10.02,
    capUsd: 10,
    capHitAt: null,
    free: false,
    fallback: { model: "<model>" },
  });
  assert.equal(
    emitted,
    ` ${expected}`,
    `budgetBadge's fixture output drifted from its documented rules: ${JSON.stringify(emitted)}`,
  );

  assert.equal(
    quoted[0]!.fragment,
    expected,
    `${DOC}:${quoted[0]!.line}: the quoted badge fragment is stale\n  quoted:  ${quoted[0]!.fragment}\n  emitted: ${expected}`,
  );
});

// The usage-window prose (the second display claim the docs make): the doc's quoted
// `Claude 5h · 64% · resets in 4h 12m` fragment, the rejected-window `limited` wording,
// and the "window fragment alone replaces daily spend when every seam is free" rule must
// all match what badges.ts's `budgetBadge` emits, so a window-format edit fails here.

/** A fixed clock the fixtures are written against: resetsAt is exactly 4h 12m ahead of it, so
 * `untilReset` reads `4h 12m` (252 minutes: 4h 12m, hours < 24). */
const NOW = 1_730_000_000_000;
const RESETS_AT = NOW + (4 * 60 + 12) * 60_000;

/** The window block the doc's fragment describes: Claude's five-hour window at 64% usage,
 * resetting 4h 12m from NOW. Built the way test/badges.test.ts builds its blocks. */
function claudeWindowBlock(primary: NonNullable<SubscriptionWindowBlock["primary"]>) {
  return [
    {
      backend: "claude",
      label: "Claude",
      windows: [primary],
      primary,
    },
  ];
}

/** A priced, non-free budget block: the window fragment stands beside a real daily figure. */
const BUDGET = { spentUsd: 1.23, capUsd: 50, capHitAt: null, free: false, fallback: null };

test("docs/backends.md quotes the usage-window badge exactly as budgetBadge emits it", () => {
  const text = fs.readFileSync(path.join(ROOT, DOC), "utf8");
  // The doc's fragments containing `resets in`, each with its line-wrap whitespace collapsed;
  // the usage-window fragment the plan quotes is the one starting `Claude` (the Codex backend
  // section quotes its own `Codex 5h · 37% …` fragment, which this test does not pin).
  const fragments: Array<{ line: number; fragment: string }> = [];
  for (const m of text.matchAll(/`([^`]*resets in[^`]*)`/g)) {
    const collapsed = oneLine(m[1] ?? "").trim();
    if (collapsed.startsWith("Claude"))
      fragments.push({ line: text.slice(0, m.index).split("\n").length, fragment: collapsed });
  }
  assert.equal(
    fragments.length,
    1,
    `${DOC}: expected exactly one backtick-quoted \`Claude … resets in …\` window fragment, found ${fragments.length}`,
  );

  // Worked out by hand: label `Claude` (backendDisplayName), `5h` (windowLabel of
  // five_hour), `64` (utilizationPct of 0.64, rounded) + `%`, then `resets in 4h 12m`
  // (untilReset: 252 minutes = 4h 12m), joined with ` · ` after a leading ` · `.
  const emitted = budgetBadge(BUDGET, undefined, claudeWindowBlock({
    type: "five_hour",
    status: "allowed",
    utilization: 0.64,
    resetsAt: RESETS_AT,
    observedAt: 0,
  }), false, NOW);

  assert.ok(
    emitted.includes(fragments[0]!.fragment),
    `${DOC}:${fragments[0]!.line}: the quoted window fragment is stale\n  quoted:  ${fragments[0]!.fragment}\n  emitted: ${emitted}`,
  );
});

test("docs/backends.md's rejected-window `limited` wording matches what the badge emits", () => {
  // The doc: "a rejected window reads `limited` (red) until its reset and holds nothing" —
  // with no utilization reading the badge shows the status word and the reset, and nothing else.
  const blocks = claudeWindowBlock({
    type: "five_hour",
    status: "rejected",
    resetsAt: RESETS_AT,
    observedAt: 0,
  });
  const emitted = budgetBadge(BUDGET, undefined, blocks, false, NOW);

  assert.ok(
    emitted.includes("Claude 5h · limited · resets in 4h 12m"),
    `the rejected-window fragment lost its \`limited\` wording or reset: ${JSON.stringify(emitted)}`,
  );
  assert.ok(
    !emitted.includes("%"),
    `a rejected window with no utilization reading must not show a percent figure: ${JSON.stringify(emitted)}`,
  );
  assert.equal(
    subscriptionWindowTone(blocks),
    "red",
    "the doc quotes the rejected window as red; the tone must follow",
  );
});

test("the free-seam rule: with every seam free the window fragment replaces the daily spend", () => {
  // The doc: the window shows "in place of the daily spend when every seam is free and beside
  // it otherwise" — `only = true` returns the window fragment alone, with no `budget:` text.
  const blocks = claudeWindowBlock({
    type: "five_hour",
    status: "allowed",
    utilization: 0.64,
    resetsAt: RESETS_AT,
    observedAt: 0,
  });
  const alone = budgetBadge(BUDGET, undefined, blocks, true, NOW);
  assert.equal(alone, " · Claude 5h · 64% · resets in 4h 12m", "the window fragment must stand alone");
  assert.ok(!alone.includes("budget:"), `only = true must drop the budget text: ${JSON.stringify(alone)}`);

  const beside = budgetBadge(BUDGET, undefined, blocks, false, NOW);
  assert.ok(
    beside.includes("· budget:") && beside.includes(alone),
    `the window fragment must sit beside the budget text when only = false: ${JSON.stringify(beside)}`,
  );
});
