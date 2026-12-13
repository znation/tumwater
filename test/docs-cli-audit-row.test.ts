// Pins docs/cli.md's "Audit" table row's no-declared-check claim to the product that emits
// it, so the row cannot drift back to the stale warn + amber `no-check` story (BUGS.md,
// found by the qa role 2026-12-13): the doctor `check` row reads ok, and the standing alert
// is the one blue info alert. Measured 2026-12-13 against checkBuildCheck in
// src/doctor/doctor-project-checks.ts (the ok row, by the operator's 2026-11-21 request:
// tumwater settles the no-check state itself) and pushNoCheckAlert/buildStandingAlerts in
// src/ui/team-alert-standings.ts (the blue "Declaring a build check" alert, whose detail is
// the `check` row's own sentence read whole). The behavior side is pinned by
// doctor-checks.test.ts's checkBuildCheck case and the status alert tests; this file pins
// the doc side of the same contract, including the same-table agreement with the "Check
// state" row the stale claim contradicted. Tests only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import { checkBuildCheck } from "../src/doctor/doctor-project-checks.js";
import { buildStandingAlerts } from "../src/ui/team-alert-standings.js";
import { defaultConfig } from "../src/config/config.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { cliDocRowText, quotedClaim } from "./helpers/doc-claims.js";

/** The `check` row's no-declared detail sentence — the contract doctor-checks.test.ts pins
 * and the standing alert's detail reads whole. */
const NO_CHECK_DETAIL =
  "none declared yet — tumwater is declaring one: the director finds this project's test, " +
  "typecheck or build command and declares it, and the review gate's build pre-check, the " +
  "red-main baseline and redeploy's green check turn on once it merges";

test("the doctor `check` row reads ok on a project with no declared check", () => {
  const row = checkBuildCheck(makeRepo());
  assert.equal(row.level, "ok", "the no-check `check` row is no longer ok, which the Audit row now promises");
  assert.equal(row.detail, NO_CHECK_DETAIL, "the no-check `check` row's detail no longer matches the contract");
});

test("the no-check standing alert is the one blue info alert, named after the row's state", () => {
  const root = makeRepo();
  const alerts = buildStandingAlerts({
    snap: { noDeclaredCheck: true },
    config: defaultConfig(),
    root,
  });
  const alert = alerts.find((a) => a.key === "no-check");
  assert.ok(alert, "buildStandingAlerts no longer raises the no-check alert off noDeclaredCheck");
  assert.equal(alert.tone, "blue", "the no-check alert is no longer the blue info tone");
  assert.equal(alert.title, "Declaring a build check", "the no-check alert's title no longer matches the docs");
  assert.equal(
    alert.detail,
    checkBuildCheck(root).detail,
    "the no-check alert's detail is no longer the `check` row's own sentence, read whole",
  );
});

test("the Audit row's no-check parenthetical describes the shipped ok + blue info state", () => {
  const row = cliDocRowText("Audit");
  quotedClaim(row, "docs cli.md Audit row: the no-check `check` row reads ok", /reads ok here/);
  quotedClaim(
    row,
    "docs cli.md Audit row: the orchestrator queues the director to declare one",
    /orchestrator queues the director/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the blue info alert",
    /standing blue `no-check` info alert \("Declaring a build check"\)/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the gates stay off until the declaration merges",
    /green check turn on/,
  );
  assert.ok(
    !row.includes("warns here and raises a standing amber"),
    "the Audit row still carries the stale warn + amber no-check claim",
  );
});

test("the Audit row and the Check state row name the same no-check alert title", () => {
  const audit = cliDocRowText("Audit");
  const checkState = cliDocRowText("Check state");
  const auditTitle = quotedClaim(
    audit,
    "docs cli.md Audit row: the no-check alert title",
    /\("Declaring a build check"\)/,
  )[0];
  const stateTitle = quotedClaim(
    checkState,
    "docs cli.md Check state row: the no-check alert title",
    /\("Declaring a build check"\)/,
  )[0];
  assert.equal(auditTitle, stateTitle, "the two rows of the same table no longer name the same alert");
});
