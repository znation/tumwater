// --- src/report/report-fold.ts: the base-role scoping helpers ---
// The report's role scoping has one home per rule: scopeBases reads the scope, foldBaseRoles
// folds instance keys into their base, roleSum sums a map over a scope, narrowToRole narrows a
// map with the zero-means-absent rule, scopedByRole picks "keep everything, or keep only the
// named bases", scopedSum is the scalar twin of scopedByRole for one number, and nonemptyObj
// guards the empty-map spread cells. These tests pin each helper arm-by-arm against its doc
// contract — the collectors reach them only through CLI-level report tests, so an arm regression
// here (a zero entry invented, a dedupe lost, a base mismatch) shows up nowhere else.

import test from "node:test";
import assert from "node:assert/strict";
import type { ReportTotals } from "../src/report/report-types.js";
import {
  nonemptyObj,
  scopeBases,
  foldBaseRoles,
  roleSum,
  narrowToRole,
  scopedByRole,
  scopedSum,
} from "../src/report/report-fold.js";
import { sumValues } from "../src/collections.js";

// scopeBases: undefined and an empty list mean no scope (the team report); otherwise each id
// folds through baseRoleOf, deduplicated in first-seen order.

test("scopeBases reads no scope from undefined and an empty list", () => {
  assert.equal(scopeBases(undefined), undefined);
  assert.equal(scopeBases([]), undefined);
});

test("scopeBases folds instance ids through baseRoleOf and dedupes in first-seen order", () => {
  // feature-2 and bare feature share the base feature, so one entry remains; bugfix stays its
  // own base. First-seen order: feature before bugfix.
  assert.deepEqual(scopeBases(["feature-2", "feature", "bugfix"]), ["feature", "bugfix"]);
});

test("scopeBases accepts a single id string and passes non-instance ids through", () => {
  assert.deepEqual(scopeBases("coverage-2"), ["coverage-2"]);
  assert.deepEqual(scopeBases("qa"), ["qa"]);
});

// foldBaseRoles: every key folds through baseRoleOf and the counts add up per base.

test("foldBaseRoles sums instance keys into their base role", () => {
  assert.deepEqual(foldBaseRoles({ "feature-2": 3, feature: 2, "bugfix-10": 5 }), {
    feature: 5,
    bugfix: 5,
  });
});

test("foldBaseRoles folds only instance ids, leaving other keys as their own", () => {
  assert.deepEqual(foldBaseRoles({ feature: 1, "feature-2": 2 }), { feature: 3 });
  // coverage-2 is not an instance id — baseRoleOf passes any id outside feature-N/bugfix-N
  // through unchanged, so it stays a distinct key.
  assert.deepEqual(foldBaseRoles({ coverage: 1, "coverage-2": 2 }), {
    coverage: 1,
    "coverage-2": 2,
  });
  assert.deepEqual(foldBaseRoles({}), {});
});

// roleSum: sum the values whose key's base role is in the scope; 0 when nothing matches.

test("roleSum sums over instance keys folded into the scoped base", () => {
  assert.equal(roleSum({ "feature-2": 3, feature: 4, bugfix: 100 }, ["feature"]), 7);
  assert.equal(
    roleSum({ "feature-2": 3, feature: 4, bugfix: 100 }, ["feature", "bugfix"]),
    107,
  );
});

test("roleSum returns 0 when no key's base role matches the scope", () => {
  // coverage-2 is not an instance of coverage: only feature and bugfix have instance ids.
  assert.equal(roleSum({ "coverage-2": 9, qa: 3 }, ["feature"]), 0);
  assert.equal(roleSum({ qa: 3 }, []), 0);
});

// narrowToRole: one entry per scoped base, keyed by base; a base with no nonzero total yields
// no entry — never a zero one.

test("narrowToRole keeps one entry per base and drops zero totals", () => {
  assert.deepEqual(narrowToRole({ "feature-2": 3, feature: 2, bugfix: 5 }, ["feature", "bugfix"]), {
    feature: 5,
    bugfix: 5,
  });
});

test("narrowToRole invents no entry for a base absent from the map", () => {
  // qa has no runs in the map, so the scoped report gets no qa entry at all.
  assert.deepEqual(narrowToRole({ feature: 2 }, ["feature", "qa"]), { feature: 2 });
  assert.deepEqual(narrowToRole({}, ["feature"]), {});
});

// scopedByRole: the full map as-is with no scope, else narrowToRole's rule.

test("scopedByRole returns the full map unchanged with no scope", () => {
  const record = { feature: 2, "coverage-2": 9 };
  assert.deepEqual(scopedByRole(record, undefined), record);
});

test("scopedByRole narrows to the scope's bases when a scope is set", () => {
  assert.deepEqual(scopedByRole({ feature: 2, "feature-3": 1, bugfix: 7 }, ["feature"]), {
    feature: 3,
  });
});

// scopedSum: the scalar twin of scopedByRole — the full map's sum with no scope, else roleSum
// over the bases, so the four totals sums in sinceScopedTotals read the scope rule one way.

test("scopedSum sums the whole map with no scope and only the bases' rows with a scope", () => {
  // feature-3 folds into feature (roleSum's instance-key rule); the sums differ per arm, so a
  // swapped branch or a lost fold changes the number.
  const record = { feature: 2, "feature-3": 1, bugfix: 7, qa: 5 };
  assert.equal(scopedSum(record, undefined), 15);
  assert.equal(scopedSum(record, ["feature"]), 3);
  assert.equal(scopedSum(record, ["feature", "qa"]), 8);
});

test("scopedSum equals the sum of scopedByRole's map for the same record and bases", () => {
  // The twin claim: the scalar and map sides of the scope rule cannot drift apart, so the two
  // helpers must agree on every scope shape — no scope, a matching scope, and a scope whose
  // base is absent from the map (zero-means-absent: both sides yield 0).
  const record = { feature: 2, "feature-3": 1, bugfix: 7 };
  for (const bases of [undefined, ["feature"], ["bugfix"], ["clean"]] as const) {
    assert.equal(
      scopedSum(record, bases),
      sumValues(scopedByRole(record, bases)),
      `scopedSum and scopedByRole disagree for bases ${JSON.stringify(bases)}`,
    );
  }
  assert.equal(scopedSum(record, ["clean"]), 0);
});

// nonemptyObj: one spread cell only when the map has entries, so an entry-free window omits the
// field instead of carrying an empty map.

test("nonemptyObj emits the cell only for a non-empty map", () => {
  // The caller's shape pins the key: notionalByBackend is a Record<string, number> cell of
  // ReportTotals, the same shape the window collectors spread into.
  const map: Record<string, number> = { feature: 2 };
  assert.deepEqual(nonemptyObj<ReportTotals>("notionalByBackend", map), { notionalByBackend: map });
  assert.deepEqual(nonemptyObj<ReportTotals>("notionalByBackend", {}), {});
});
