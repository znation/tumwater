import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { budgetBadge } from "../src/ui/badges.js";

/** The budget badge fragment docs/backends.md quotes must match what badges.ts's
 * `budgetBadge` actually emits while the over-cap fallback carries the team, so a rename
 * or reword of the badge's over-cap wording fails here and names the docs file. The
 * fixture is the doc's own reading: $10.02 spent against a $10 cap (so the gate is
 * engaged), no forecast, not free, one fallback pair. */

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const DOC = "docs/backends.md";
/** A backtick-quoted fragment starting `· budget:` and ending `(cost n/a)` — the one
 * badge reading the docs quote today (grep of README.md and docs/*.md names only this
 * file; if a second quoting doc appears, extend the scan here). */
const FRAGMENT_RE = /`(· budget:[^`]*\(cost n\/a\))`/g;

test("docs/backends.md quotes the budget badge exactly as budgetBadge emits it", () => {
  const text = fs.readFileSync(ROOT + DOC, "utf8");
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
