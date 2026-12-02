/** Unit tests for src/baseline/main-known-failures.ts — the open red spell's data home and the
 * two known-failure reads. Focused on the spell's offender narrowing (which no integration test
 * drives): a narrowed spell keeps the still-failing offenders, drops the rest, and lets a spell
 * with no remaining offenders drop the field entirely. */
import test from "node:test";
import assert from "node:assert/strict";
import {
  clearKnown,
  clearSpell,
  knownMainFailures,
  narrowStillFailing,
  seedKnownFailures,
  setKnownFailures,
  setKnownOffenders,
  setSpell,
  spellFor,
  spellOpen,
} from "../src/baseline/main-known-failures.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";

function root(): string {
  return tmpdir("main-known-failures-");
}

test("narrowStillFailing narrows offenders to still-open tests, keeping the opener and files", () => {
  const r = root();
  setSpell(r, "abc123", ["first", "second", "third"], { first: "a.ts" }, { first: ["x"], second: ["y"], third: ["z"] });
  narrowStillFailing(r, spellFor(r)!, ["first", "third"]);
  const spell = spellFor(r)!;
  assert.equal(spell.opener, "abc123", "the opener stays blamed");
  assert.deepEqual(spell.tests, ["first", "third"]);
  assert.deepEqual(spell.files, { first: "a.ts" }, "files survive a narrow");
  assert.deepEqual(spell.offenders, { first: ["x"], third: ["z"] }, "offenders narrow with the tests");
  assert.deepEqual(knownMainFailures(r), ["first", "third"]);
});

test("narrowStillFailing drops the offenders field entirely when no offender test is still open", () => {
  const r = root();
  setSpell(r, "abc123", ["first"], undefined, { first: ["x"] });
  narrowStillFailing(r, spellFor(r)!, []);
  const spell = spellFor(r)!;
  assert.equal(spell.offenders, undefined, "an emptied offender map is gone, not {}");
  assert.deepEqual(spell.tests, []);
  assert.deepEqual(knownMainFailures(r), []);
});

test("setSpell omits files/offenders when absent, so a re-settle does not resurrect them", () => {
  const r = root();
  setSpell(r, "abc123", ["first"], { first: "a.ts" }, { first: ["x"] });
  setSpell(r, "abc123", ["first"]); // a re-settle that names neither
  const spell = spellFor(r)!;
  assert.equal(spell.files, undefined);
  assert.equal(spell.offenders, undefined);
});

test("narrowStillFailing with no offenders keeps the field absent", () => {
  const r = root();
  setSpell(r, "abc123", ["first", "second"]);
  narrowStillFailing(r, spellFor(r)!, ["second"]);
  assert.equal(spellFor(r)!.offenders, undefined);
  assert.deepEqual(spellFor(r)!.tests, ["second"]);
});

test("spellOpen and clearSpell track the open spell; clearKnown empties the known-failure maps", () => {
  const r = root();
  assert.equal(spellOpen(r), false);
  setSpell(r, "abc123", ["first"]);
  setKnownOffenders(r, { first: ["x"] });
  setKnownFailures(r, ["first"]);
  assert.equal(spellOpen(r), true);
  clearSpell(r);
  assert.equal(spellOpen(r), false);
  assert.deepEqual(knownMainFailures(r), ["first"], "clearSpell does not touch the known-failure maps");
  clearKnown(r);
  assert.deepEqual(knownMainFailures(r), []);
});

test("knownMainFailures reads the open spell's tests, and the newest verdict when no spell is open", () => {
  const r = root();
  setKnownFailures(r, ["a"]);
  assert.deepEqual(knownMainFailures(r), ["a"]);
  setSpell(r, "abc", ["b", "c"]);
  assert.deepEqual(knownMainFailures(r), ["b", "c"], "the spell wins over the newest verdict");
});

test("seedKnownFailures seeds an unset map but leaves a settled one alone", () => {
  const r = root();
  seedKnownFailures(r, ["a", "b"]);
  assert.deepEqual(knownMainFailures(r), ["a", "b"]);
  setKnownFailures(r, ["settled"]);
  seedKnownFailures(r, ["stale"]);
  assert.deepEqual(knownMainFailures(r), ["settled"], "a settled verdict in this process wins");
});
