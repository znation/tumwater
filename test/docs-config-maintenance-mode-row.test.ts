import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { repoRoot, fileUnder } from "./helpers/repo-root.js";
import { configDocRowText } from "./helpers/doc-claims.js";

/** Pins docs/config.md's `maintenanceMode` row to the shipped maintenance-mode start gate, so
 * the row cannot drift back to a backlog-state claim (the 2026-12-19 staleness this file
 * guards: the row said the feature-role hold "is still in the backlog" after fa9fd0a7 landed
 * it). The row's two concrete claims — the recorded skip reason and the dashboard cell — are
 * extracted from the row and required to exist verbatim in the code that emits them, so a
 * doc claim without shipped behavior behind it goes red, and a row that drops the claims
 * fails the extraction by name. */

const root = repoRoot(fileURLToPath(import.meta.url));

/** The recorded skip reason the row names, extracted from the row itself. */
function rowSkipReason(): string {
  const row = configDocRowText("maintenanceMode");
  const match = /recorded `([^`]+)` skip reason/.exec(row);
  assert.ok(
    match !== null,
    "docs/config.md's `maintenanceMode` row must name a recorded skip reason",
  );
  return match[1]!;
}

/** The dashboard cell the row quotes, extracted from the row itself. */
function rowDashboardCell(): string {
  const row = configDocRowText("maintenanceMode");
  const match = /dashboard cell reading `([^`]+)`/.exec(row);
  assert.ok(
    match !== null,
    "docs/config.md's `maintenanceMode` row must quote a dashboard cell",
  );
  return match[1]!;
}

test("docs/config.md's maintenanceMode row does not claim the hold is still in the backlog", () => {
  assert.doesNotMatch(
    configDocRowText("maintenanceMode"),
    /still in the backlog/i,
    "docs/config.md's `maintenanceMode` row must not call the feature-role hold pending",
  );
});

test("docs/config.md's maintenanceMode row's skip reason ships in src/scheduling/skip.ts", () => {
  const reason = rowSkipReason();
  assert.ok(
    fileUnder(root, "src/scheduling/skip.ts").includes(`"${reason}"`),
    `src/scheduling/skip.ts must record the skip reason "${reason}" the row names`,
  );
});

test("docs/config.md's maintenanceMode row's dashboard cell ships in src/ui/status-model.ts", () => {
  const cell = rowDashboardCell();
  assert.ok(
    fileUnder(root, "src/ui/status-model.ts").includes(cell),
    `src/ui/status-model.ts must emit the dashboard cell "${cell}" the row quotes`,
  );
});
