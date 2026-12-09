import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  FEEDBACK_FILINGS_MAX,
  readFeedbackFilings,
  recordFiled,
  renderFilingsBlock,
  filingRows,
} from "../src/observer/feedback-filings.js";
import { feedbackFilingsPath } from "../src/paths.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { NOW } from "./fixtures/time-fixtures.js";

/** The `feedback` observer's per-install filing ledger (plans/feedback-role.md 2/2): what this
 * install already filed as GitHub issues on znation/tumwater, so a fresh session's charter
 * dedupes against a "previously filed" block instead of the network alone. Runtime state under
 * .tumwater/state/, degrading to empty on any missing or malformed file. */

function root(): string {
  const dir = tmpdir();
  fs.mkdirSync(path.join(dir, ".tumwater", "state"), { recursive: true });
  return dir;
}

test("recordFiled writes the ledger and readFeedbackFilings reads it back", () => {
  const dir = root();
  recordFiled(dir, 12, "a bug", NOW);
  const filings = readFeedbackFilings(dir);
  assert.equal(filings.length, 1);
  assert.deepEqual(filings[0], { issue: 12, title: "a bug", filedAt: NOW });
});

test("recordFiled keeps only the newest FEEDBACK_FILINGS_MAX entries", () => {
  const dir = root();
  const now = NOW;
  for (let i = 0; i < FEEDBACK_FILINGS_MAX + 10; i++) {
    recordFiled(dir, 1000 + i, `bug ${i}`, now + i);
  }
  const filings = readFeedbackFilings(dir);
  assert.equal(filings.length, FEEDBACK_FILINGS_MAX);
  // The newest entries survive, newest first.
  assert.equal(filings[0]!.issue, 1000 + FEEDBACK_FILINGS_MAX + 9);
  assert.equal(filings[filings.length - 1]!.issue, 1000 + 10);
});

test("a malformed ledger reads as empty", () => {
  const dir = root();
  fs.writeFileSync(feedbackFilingsPath(dir), "not json");
  assert.deepEqual(readFeedbackFilings(dir), []);
  fs.writeFileSync(feedbackFilingsPath(dir), JSON.stringify({ filings: "nope" }));
  assert.deepEqual(readFeedbackFilings(dir), []);
  fs.writeFileSync(feedbackFilingsPath(dir), JSON.stringify({ filings: [{ issue: "x" }] }));
  assert.deepEqual(readFeedbackFilings(dir), []);
});

test("a ledger entry whose filedAt is outside Date's instant range is dropped", () => {
  const dir = root();
  // A hand-edited stamp outside Date's instant range: 1e400 parses to Infinity and 1e16 is
  // finite but Invalid Date. Both slip a bare typeof check, and the Infinity one sorts to the
  // top of the newest-first order, hiding the real filings from the prompt's block. The raw
  // JSON text matters: JSON.stringify of Infinity emits null, which would test the wrong path.
  fs.writeFileSync(
    feedbackFilingsPath(dir),
    `{"filings": [{"issue": 1, "title": "real", "filedAt": ${NOW}}, ` +
      `{"issue": 2, "title": "inf", "filedAt": 1e400}, ` +
      `{"issue": 3, "title": "big", "filedAt": 1e16}]}`,
  );
  assert.deepEqual(readFeedbackFilings(dir), [{ issue: 1, title: "real", filedAt: NOW }]);
});

test("a ledger mixing well-formed and malformed entries keeps only the well-formed ones", () => {
  const dir = root();
  fs.writeFileSync(
    feedbackFilingsPath(dir),
    JSON.stringify({
      filings: [
        { issue: 12, title: "a bug", filedAt: NOW },
        { issue: "x" }, // malformed: no title/filedAt
        { issue: 9, title: "another", filedAt: 1_800_000_000_001 },
        null, // malformed: not an object
      ],
    }),
  );
  const filings = readFeedbackFilings(dir);
  assert.deepEqual(
    filings.map((f) => f.issue),
    [12, 9],
    "a partial corruption drops only the bad entries, so the prompt still dedupes the rest",
  );
});

test("an empty ledger renders no block; a non-empty one renders newest-first with ages", () => {
  const dir = root();
  assert.equal(renderFilingsBlock(readFeedbackFilings(dir)), undefined);
  const now = NOW;
  recordFiled(dir, 9, "old", now - 86400_000 * 2);
  recordFiled(dir, 4, "recent", now - 60_000);
  const block = renderFilingsBlock(readFeedbackFilings(dir), now)!;
  assert.ok(block.includes("Previously filed from this install:"));
  // Newest first.
  assert.ok(block.indexOf("#4 recent") < block.indexOf("#9 old"), block);
  assert.match(block, /#4 recent \(1m\)/);
  assert.match(block, /#9 old \(2d\)/);
});

test("filingRows orders newest-first and renderFilingsBlock maps it", () => {
  const now = NOW;
  // A ledger not already newest-first — as a hand-edited or torn file could be.
  const ledger = [
    { issue: 9, title: "old", filedAt: now - 86400_000 * 2 },
    { issue: 4, title: "recent", filedAt: now - 60_000 },
    { issue: 7, title: "same", filedAt: now - 60_000 }, // ties with 4: keeps ledger order
  ];
  const rows = filingRows(ledger);
  assert.deepEqual(rows.map((r) => r.issue), [4, 7, 9]);
  // Ties keep their ledger (insertion) order.
  assert.deepEqual(rows.map((r) => r.title), ["recent", "same", "old"]);
  assert.deepEqual(rows[1], { issue: 7, title: "same", filedAt: now - 60_000 });
  // renderFilingsBlock reads through the same ordering, newest-first with ages.
  const block = renderFilingsBlock(ledger, now)!;
  assert.ok(block.indexOf("#4 recent") < block.indexOf("#9 old"), block);
  assert.match(block, /#7 same \(1m\)/);
});
