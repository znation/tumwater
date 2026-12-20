import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  QA_FLOWS,
  QA_COVERAGE_STALE_MS,
  coverageRows,
  newestExercise,
  qaCoverageStalled,
  readQaCoverage,
  recordFlow,
  renderCoverageBlock,
} from "../src/observer/qa-coverage.js";
import type { QaCoverage, QaFlowResult } from "../src/observer/qa-coverage.js";
import { qaCoveragePath } from "../src/paths.js";
import { tmpdir, writeMalformedJson } from "./fixtures/repo-fixtures.js";
import { readJson } from "./helpers/json-read.js";
import { NOW } from "./fixtures/time-fixtures.js";

/** Unit coverage for src/observer/qa-coverage.ts — the `qa` observer's flow-coverage ledger
 * (plans/observer-roles.md 2/2). Every run is a fresh session and a passing cheap check
 * leaves nothing in the repo, so this runtime file is the only memory that rotates the flow
 * menu; its read path must degrade to "no data" rather than fail a run, and its render order
 * is load-bearing (never-exercised first, then oldest-first) because the prompt tells the
 * model to exercise the top row. */
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

test("QA_FLOWS mirrors the qa menu, cheapest-first, with the expensive real run last", () => {
  assert.deepEqual(QA_FLOWS, [
    "init",
    "status",
    "logs",
    "help",
    "version",
    "quarantine",
    "doctor",
    "report",
    "history",
    "diff",
    "reviews",
    "backlog",
    "questions",
    "issues",
    "salvage",
    "role",
    "guide",
    "completion",
    "brief",
    "config",
    "principles",
    "prompt",
    "reset-counters",
    "gui",
    "run",
    "run (real)",
  ]);
});

test("recordFlow writes an entry that readQaCoverage round-trips", () => {
  const root = tmpdir();
  recordFlow(root, "status", "passed", undefined, NOW);
  assert.deepEqual(readQaCoverage(root), {
    status: { lastRunAt: NOW, result: "passed" },
  });
  recordFlow(root, "run (real)", "bug", "status --json omits the fallback badge", NOW + 1);
  assert.deepEqual(readQaCoverage(root), {
    status: { lastRunAt: NOW, result: "passed" },
    "run (real)": {
      lastRunAt: NOW + 1,
      result: "bug",
      summary: "status --json omits the fallback badge",
    },
  });
  // The ledger lives under .tumwater/state and is never tracked — the path builder is the guard.
  assert.equal(qaCoveragePath(root), `${root}/.tumwater/state/qa-coverage.json`);
});

test("recordFlow replaces a flow's previous entry rather than appending", () => {
  const root = tmpdir();
  recordFlow(root, "logs", "passed", undefined, NOW);
  recordFlow(root, "logs", "bug", "logs -f drops the last line", NOW + 5 * MIN);
  assert.deepEqual(readQaCoverage(root).logs, {
    lastRunAt: NOW + 5 * MIN,
    result: "bug",
    summary: "logs -f drops the last line",
  });
});

test("recordFlow and readQaCoverage keep a flow named __proto__", () => {
  const root = tmpdir();
  // A qa model's FLOW line names the flow, so the name crosses an external boundary. A plain
  // `coverage[flow] = entry` (or `out[name] = entry`) with the key `__proto__` hits
  // Object.prototype's setter and rewrites the map's prototype instead of adding an own entry,
  // losing the flow from every reader and from the persisted JSON.
  recordFlow(root, "__proto__", "passed", undefined, NOW);
  const coverage = readQaCoverage(root);
  assert.ok(Object.hasOwn(coverage, "__proto__"), "the flow is an own entry, not the map's prototype");
  assert.deepEqual(Object.getOwnPropertyDescriptor(coverage, "__proto__")?.value, {
    lastRunAt: NOW,
    result: "passed",
  });
  const file = readJson(qaCoveragePath(root)) as { flows: unknown };
  assert.ok(Object.hasOwn(file.flows as object, "__proto__"), "the persisted file keeps the flow");
});

test("readQaCoverage reads a persisted flow named __proto__", () => {
  const root = tmpdir();
  fs.mkdirSync(`${root}/.tumwater/state`, { recursive: true });
  fs.writeFileSync(
    qaCoveragePath(root),
    JSON.stringify({ flows: { ["__proto__"]: { lastRunAt: NOW, result: "bug", summary: "boom" } } }),
  );
  const coverage = readQaCoverage(root);
  assert.ok(Object.hasOwn(coverage, "__proto__"), "the flow is an own entry");
  assert.deepEqual(Object.getOwnPropertyDescriptor(coverage, "__proto__")?.value, {
    lastRunAt: NOW,
    result: "bug",
    summary: "boom",
  });
});

test("readQaCoverage treats missing, torn, and wrong-shaped files as no data", () => {
  const root = tmpdir();
  assert.deepEqual(readQaCoverage(root), {}, "missing file");
  fs.mkdirSync(`${root}/.tumwater/state`, { recursive: true });
  writeMalformedJson(qaCoveragePath(root));
  assert.deepEqual(readQaCoverage(root), {}, "torn JSON");
  fs.writeFileSync(qaCoveragePath(root), JSON.stringify(["array"]));
  assert.deepEqual(readQaCoverage(root), {}, "array is not a ledger object");
  fs.writeFileSync(qaCoveragePath(root), JSON.stringify({ flows: "nope" }));
  assert.deepEqual(readQaCoverage(root), {}, "flows is not an object");
});

test("readQaCoverage drops malformed entries but keeps the well-formed ones", () => {
  const root = tmpdir();
  fs.mkdirSync(`${root}/.tumwater/state`, { recursive: true });
  fs.writeFileSync(
    qaCoveragePath(root),
    JSON.stringify({
      flows: {
        status: { lastRunAt: NOW, result: "passed" },
        logs: { lastRunAt: "soon", result: "passed" },
        gui: { lastRunAt: NOW, result: "maybe" },
        "custom-flow": null,
        prompt: { lastRunAt: NOW, result: "bug", summary: "the prompt box ate my text" },
      },
    }),
  );
  assert.deepEqual(readQaCoverage(root), {
    status: { lastRunAt: NOW, result: "passed" },
    prompt: { lastRunAt: NOW, result: "bug", summary: "the prompt box ate my text" },
  });
  // A second ledger written as raw JSON text (JSON.stringify of the Infinity literal would emit
  // null): a hand-edited stamp outside Date's instant range — 1e400 parses to Infinity (which
  // would sort the flow as most-recent and hide it from the coverage rotation) and 1e16 is finite
  // but past the range. Both drop the entry at the read.
  const goodRow = JSON.stringify({ lastRunAt: NOW, result: "passed" });
  fs.writeFileSync(
    qaCoveragePath(root),
    `{"flows": {"status": ${goodRow}, "init": {"lastRunAt": 1e400, "result": "passed"}, ` +
      `"reset-counters": {"lastRunAt": 1e16, "result": "passed"}}}`,
  );
  assert.deepEqual(
    readQaCoverage(root),
    { status: { lastRunAt: NOW, result: "passed" } },
    "out-of-range stamps drop their entries",
  );
});

test("qaCoverageStalled is false for an empty ledger and true only once the newest exercise is past the window", () => {
  // An empty ledger (missing file, or never ran qa) is never a stall — no record yet is not
  // stopped recording, the same rule ciParityStalled applies to a missing parity record.
  assert.equal(qaCoverageStalled({}, NOW), false);
  // A newest exercise exactly at the window boundary is not a stall.
  const boundary: QaCoverage = { status: { lastRunAt: NOW - QA_COVERAGE_STALE_MS, result: "passed" } };
  assert.equal(qaCoverageStalled(boundary, NOW), false);
  // One past the boundary is a stall.
  const stalled: QaCoverage = { status: { lastRunAt: NOW - QA_COVERAGE_STALE_MS - 1, result: "passed" } };
  assert.equal(qaCoverageStalled(stalled, NOW), true);
  // A ledger with one fresh entry among old ones is not a stall — the newest exercise is fresh.
  const mixed: QaCoverage = {
    status: { lastRunAt: NOW - 5 * DAY, result: "passed" },
    logs: { lastRunAt: NOW - HOUR, result: "passed" },
  };
  assert.equal(qaCoverageStalled(mixed, NOW), false);
  // A file whose only entry is malformed reads as empty through readQaCoverage, so not a stall.
  const root = tmpdir();
  fs.mkdirSync(`${root}/.tumwater/state`, { recursive: true });
  fs.writeFileSync(
    qaCoveragePath(root),
    JSON.stringify({ flows: { status: { lastRunAt: "soon", result: "passed" } } }),
  );
  assert.equal(qaCoverageStalled(readQaCoverage(root), NOW), false);
});

test("newestExercise names the flow with the greatest lastRunAt, null for an empty ledger, first entry on a tie", () => {
  // An empty ledger yields no flow name at all — the arm the doctor's "no qa flow coverage
  // recorded yet" row reads.
  assert.equal(newestExercise({}), null);
  // The greatest stamp wins regardless of insertion order: `logs`, one hour old and inserted
  // between them, beats `status` (one day, first) and `gui` (two days, last), so a fold that
  // took the last or the first entry instead of the newest would name the wrong flow on the
  // doctor's `qa coverage` row.
  const ledger: QaCoverage = {
    status: { lastRunAt: NOW - DAY, result: "passed" },
    logs: { lastRunAt: NOW - HOUR, result: "passed" },
    gui: { lastRunAt: NOW - 2 * DAY, result: "passed" },
  };
  assert.deepEqual(newestExercise(ledger), { flow: "logs", lastRunAt: NOW - HOUR });
  // A tie keeps the FIRST entry that reached the newest time — the rule both old hand-rolled
  // folds shared and the helper now owns: `status` is inserted before `prompt` and both carry
  // NOW, so `status` is the named flow. A `>=` comparison would name `prompt` instead.
  const tie: QaCoverage = {
    status: { lastRunAt: NOW, result: "passed" },
    prompt: { lastRunAt: NOW, result: "bug", summary: "prompt --list misnumbered" },
  };
  assert.deepEqual(newestExercise(tie), { flow: "status", lastRunAt: NOW });
});

test("renderCoverageBlock leads with never-exercised flows, then oldest-first", () => {
  const block = renderCoverageBlock(
    {
      status: { lastRunAt: NOW - 4 * HOUR, result: "passed" },
      prompt: { lastRunAt: NOW - 2 * DAY, result: "bug", summary: "prompt --list misnumbered" },
      gui: { lastRunAt: NOW - 4 * DAY, result: "passed" },
      "run (real)": { lastRunAt: NOW - 6 * DAY, result: "passed" },
    },
    NOW,
  );
  const lines = block.split("\n");
  // The header, then never-exercised menu flows in menu order, then exercised oldest-first.
  assert.match(lines[0]!, /least recently exercised first/);
  assert.deepEqual(lines.slice(1), [
    "  init — never exercised",
    "  logs — never exercised",
    "  help — never exercised",
    "  version — never exercised",
    "  quarantine — never exercised",
    "  doctor — never exercised",
    "  report — never exercised",
    "  history — never exercised",
    "  diff — never exercised",
    "  reviews — never exercised",
    "  backlog — never exercised",
    "  questions — never exercised",
    "  issues — never exercised",
    "  salvage — never exercised",
    "  role — never exercised",
    "  guide — never exercised",
    "  completion — never exercised",
    "  brief — never exercised",
    "  config — never exercised",
    "  principles — never exercised",
    "  reset-counters — never exercised",
    "  run — never exercised",
    "  run (real) — 6d ago, passed",
    "  gui — 4d ago, passed",
    '  prompt — 2d ago, bug filed (BUGS.md: "prompt --list misnumbered")',
    "  status — 4h ago, passed",
  ]);
});

test("renderCoverageBlock formats ages as minutes, hours, and days", () => {
  const block = renderCoverageBlock(
    {
      init: { lastRunAt: NOW - 12 * MIN, result: "passed" },
      status: { lastRunAt: NOW - 5 * HOUR, result: "passed" },
      logs: { lastRunAt: NOW - 3 * DAY, result: "passed" },
    },
    NOW,
  );
  assert.match(block, /init — 12m ago, passed/);
  assert.match(block, /status — 5h ago, passed/);
  assert.match(block, /logs — 3d ago, passed/);
});

test("renderCoverageBlock surfaces a recorded flow outside the built-in menu", () => {
  const block = renderCoverageBlock(
    { "deploy check": { lastRunAt: NOW - HOUR, result: "passed" } },
    NOW,
  );
  assert.match(block, /deploy check — 1h ago, passed/);
});

test("renderCoverageBlock on an empty ledger lists every flow as never exercised", () => {
  const block = renderCoverageBlock({}, NOW);
  for (const flow of QA_FLOWS) assert.match(block, new RegExp(`  ${flow.replace(/[()]/g, "\\$&")} — never exercised`));
});

test("coverageRows keeps the prompt block's order and shape", () => {
  // A coverage with a recent recorded `status` and no `gui` entry: the menu flow `gui`
  // (never exercised) must lead the recorded stalest-first flow, in the ordering the prompt
  // block and the operator views share from this one function.
  const coverage: QaCoverage = {
    status: { lastRunAt: NOW - 4 * HOUR, result: "passed" },
    prompt: { lastRunAt: NOW - 2 * DAY, result: "bug", summary: "prompt --list misnumbered" },
  };
  const rows = coverageRows(coverage, NOW);
  const gui = rows.find((r) => r.flow === "gui")!;
  const status = rows.find((r) => r.flow === "status")!;
  const prompt = rows.find((r) => r.flow === "prompt")!;
  assert.deepEqual(gui, { flow: "gui", lastRunAt: null, result: null });
  const statusResult: QaFlowResult = status.result!; // the exported result union is load-bearing
  assert.equal(statusResult, "passed");
  assert.deepEqual(status, { flow: "status", lastRunAt: NOW - 4 * HOUR, result: "passed" });
  assert.deepEqual(prompt, {
    flow: "prompt",
    lastRunAt: NOW - 2 * DAY,
    result: "bug",
    summary: "prompt --list misnumbered",
  });
  assert.ok(rows.indexOf(gui) < rows.indexOf(status), "never-exercised gui leads the exercised status");
  assert.ok(rows.indexOf(prompt) < rows.indexOf(status), "stalest exercised flow comes first");
  // The same coverage renders the same lines as the prompt block's existing cases — the
  // refactor maps renderCoverageBlock over these rows, so the block and the rows cannot drift.
  const block = renderCoverageBlock(
    { status: { lastRunAt: NOW - 4 * HOUR, result: "passed" }, prompt: { lastRunAt: NOW - 2 * DAY, result: "bug", summary: "prompt --list misnumbered" } },
    NOW,
  );
  assert.match(block, /  status — 4h ago, passed/);
  assert.match(block, /  prompt — 2d ago, bug filed \(BUGS\.md: "prompt --list misnumbered"\)/);
  assert.match(block, /  gui — never exercised/);
});
