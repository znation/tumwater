import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  SELF_CHECK_REVERTS_MAX,
  SELF_CHECK_REVERT_WINDOW_MS,
  readRevertRecords,
  recordRevertedFindings,
  revertKey,
} from "../src/run/self-check-reverts.js";
import { selfCheckRevertsPath } from "../src/paths.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";

/** A fresh root with no ledger yet: the ledger's own write creates .tumwater/state/. */
function tmpRoot(): string {
  return tmpdir();
}

const DAY = 24 * 60 * 60 * 1000;

test("a first revert recurs nothing; the same finding next time recurs with the earlier revert", () => {
  const root = tmpRoot();
  assert.deepEqual(recordRevertedFindings(root, "improve", ["finding a"], 1_000 * DAY), []);
  const recurring = recordRevertedFindings(root, "clean", ["finding b", "finding a"], 1_001 * DAY);
  assert.deepEqual(recurring, [{ finding: "finding a", prior: [{ role: "improve", at: 1_000 * DAY }] }]);
  assert.equal(readRevertRecords(root).length, 3);
});

test("findings that differ only in line numbers or whitespace match", () => {
  assert.equal(revertKey("x is named at: a.md:5410, b.ts:7:3"), revertKey("x  is named at: a.md:12, b.ts:9:1"));
  assert.notEqual(revertKey("x is named at: a.md:1"), revertKey("y is named at: a.md:1"));
});

test("a finding repeated inside one revert counts once and does not recur against itself", () => {
  const root = tmpRoot();
  assert.deepEqual(recordRevertedFindings(root, "improve", ["dup", "dup"], 1_000 * DAY), []);
  assert.equal(readRevertRecords(root).length, 1);
});

test("a revert older than the window is dropped and does not count", () => {
  const root = tmpRoot();
  recordRevertedFindings(root, "improve", ["old"], 1_000 * DAY);
  const later = 1_000 * DAY + SELF_CHECK_REVERT_WINDOW_MS;
  assert.deepEqual(recordRevertedFindings(root, "improve", ["old"], later), []);
  assert.equal(readRevertRecords(root).length, 1, "only the new record is kept");
});

test("the ledger keeps the newest records up to its cap", () => {
  const root = tmpRoot();
  const findings = Array.from({ length: SELF_CHECK_REVERTS_MAX + 5 }, (_, i) => `finding ${i}`);
  recordRevertedFindings(root, "improve", findings, 1_000 * DAY);
  const records = readRevertRecords(root);
  assert.equal(records.length, SELF_CHECK_REVERTS_MAX);
  assert.equal(records.at(-1)!.key, `finding ${SELF_CHECK_REVERTS_MAX + 4}`);
});

test("a malformed ledger reads as empty and is rewritten", () => {
  const root = tmpRoot();
  fs.mkdirSync(path.dirname(selfCheckRevertsPath(root)), { recursive: true });
  fs.writeFileSync(selfCheckRevertsPath(root), "{ not json");
  assert.deepEqual(readRevertRecords(root), []);
  assert.deepEqual(recordRevertedFindings(root, "improve", ["f"], 1_000 * DAY), []);
  assert.equal(readRevertRecords(root).length, 1);
});
