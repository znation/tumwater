import test from "node:test";
import assert from "node:assert/strict";
import { buildBacklogAlerts } from "../src/ui/team-alert-backlog.js";
import type { RefusedEntry } from "../src/backlog/backlog-eligibility.js";

// team-alert-backlog.ts's buildBacklogAlerts: the questions then refused banners, in that
// order. The shared detail/action helpers are pinned by team-alert-shared.test.ts, so this
// pins the per-arm wiring: the counts, the kind label, the opening action, and the
// question-before-refused emission order.

test("open questions and refused entries are both raised, questions first", () => {
  const refused: RefusedEntry[] = [
    { file: "plans", index: 2, title: "Subtract pin queue (planned 2026-11-30)" },
    { file: "bugs", index: 0, title: "Drop the queue file (filed 2026-11-28)" },
  ];
  const alerts = buildBacklogAlerts({ questions: ["Which repo?", "What cadence?"], refused });
  assert.deepEqual(alerts.map((a) => a.key), ["questions", "refused"]);
  const [questions, refusedAlert] = alerts;
  assert.equal(questions?.title, "2 questions need your answer");
  assert.equal(questions?.tone, "indigo");
  assert.deepEqual(questions?.actions, [{ label: "Answer", act: "questions" }]);
  assert.equal(refusedAlert?.tone, "indigo");
  assert.equal(refusedAlert?.title, "2 refused entries need your answer");
  assert.deepEqual(refusedAlert?.actions, [{ label: "Open backlog", act: "backlog", arg: "plans:2" }]);
});

test("a single question and a single refused entry use the singular wording", () => {
  const alerts = buildBacklogAlerts({
    questions: ["Which repo?"],
    refused: [{ file: "bugs", index: 1, title: "Stale drop (filed 2026-11-29)" }],
  });
  assert.equal(alerts[0]?.title, "1 question needs your answer");
  assert.equal(alerts[1]?.title, "1 refused entry needs your answer");
  // The detail names the first refused entry's kind (lowercase) and the shared list detail.
  assert.equal(alerts[1]?.detail, "Refused bug: Stale drop · release it or cancel it");
});

test("one question keeps its plain title and its detail", () => {
  const alerts = buildBacklogAlerts({ questions: ["Which repo?"], refused: [] });
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0]?.detail, "Which repo?");
});

test("an empty input raises nothing, and neither arm raises for an empty list", () => {
  assert.deepEqual(buildBacklogAlerts({ questions: [], refused: [] }), []);
  // A question with no refused entry, and a refused entry with no questions, each raise one arm.
  assert.deepEqual(buildBacklogAlerts({ questions: ["Which repo?"], refused: [] }).map((a) => a.key), ["questions"]);
  assert.deepEqual(
    buildBacklogAlerts({ questions: [], refused: [{ file: "plans", index: 0, title: "A plan" }] }).map((a) => a.key),
    ["refused"],
  );
});

test("the refused alert opens the first entry's row, not a later one", () => {
  const refused: RefusedEntry[] = [
    { file: "bugs", index: 4, title: "First (filed 2026-11-29)" },
    { file: "plans", index: 1, title: "Second (planned 2026-11-30)" },
  ];
  const [alert] = buildBacklogAlerts({ questions: [], refused });
  assert.deepEqual(alert?.actions, [{ label: "Open backlog", act: "backlog", arg: "bugs:4" }]);
  assert.equal(alert?.detail, "Refused bug: First — and 1 more · release it or cancel it");
});

test("a refused plan reads as a plan, not a bug", () => {
  const [alert] = buildBacklogAlerts({ questions: [], refused: [{ file: "plans", index: 0, title: "A plan" }] });
  assert.equal(alert?.detail, "Refused plan: A plan · release it or cancel it");
});
