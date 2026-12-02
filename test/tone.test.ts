// Unit pins for the shared tone/classification vocabulary in src/ui/tone.ts: the phase and
// result tone maps, the eventKind classifier, and the isNotableEvent cull. The dashboard's
// browser twin is kept aligned by test/gui-client.test.ts; these pin the TS copy directly
// (including the arms that twin never drives, like the hard-coded attention types and the
// build_check routine set) so a regression in tone.ts reds the suite even though the page
// would still pass through its own copy.
import test from "node:test";
import assert from "node:assert/strict";
import { eventKind, isNotableEvent, phaseTone, resultTone } from "../src/ui/tone.js";

test("phaseTone maps the rank table to tones: live blue, attention red, paused yellow, else none", () => {
  assert.equal(phaseTone("working 1m"), "blue", "in-progress work is blue");
  assert.equal(phaseTone("waiting to start 2m"), "blue", "pipeline wait is blue");
  assert.equal(phaseTone("failing"), "red", "needs attention is red");
  assert.equal(phaseTone("paused"), "yellow", "paused is yellow");
  assert.equal(phaseTone("waiting: budget spent"), "yellow", "a hold is yellow");
  assert.equal(phaseTone("stopped"), undefined, "idle is uncolored");
});

test("resultTone maps every outcome family and leaves unknown results uncolored", () => {
  assert.equal(resultTone("changed"), "green");
  assert.equal(resultTone("queued"), "cyan");
  for (const r of ["error", "merge_conflict", "merge_blocked", "review_error"]) assert.equal(resultTone(r), "red", r);
  for (const r of ["refused", "rejected", "aborted", "quiet_killed", "withdrawn"]) assert.equal(resultTone(r), "yellow", r);
  assert.equal(resultTone("no_change"), undefined);
  assert.equal(resultTone("user_aborted"), undefined);
  assert.equal(resultTone(undefined), undefined);
  assert.equal(resultTone(null), undefined);
});

test("eventKind: merged is landing, the attention types beat the result arms, anything unrecognized is info", () => {
  assert.equal(eventKind("merged"), "landing");
  assert.equal(eventKind("question_posted"), "attention");
  assert.equal(eventKind("entry_refused"), "attention");
  assert.equal(eventKind("run_end", "error"), "problem");
  assert.equal(eventKind("run_end", "rejected"), "problem");
  assert.equal(eventKind("run_end", "refused"), "problem");
  assert.equal(eventKind("run_end", "aborted"), "problem");
  assert.equal(eventKind("run_end", "quiet_killed"), "problem");
  assert.equal(eventKind("run_end", "changed"), "routine");
  assert.equal(eventKind("run_end", "queued"), "routine");
  assert.equal(eventKind("run_end"), "routine", "an unrecognized run_end with no result is routine, by the result-undefined arm");
  assert.equal(eventKind("build_check", "passed"), "routine");
  assert.equal(eventKind("build_check", "skipped"), "routine");
  assert.equal(eventKind("build_check", "failed"), "problem");
  assert.equal(eventKind("build_check"), "problem", "a build_check with no result is a problem, not routine");
  assert.equal(eventKind("merge_failed"), "problem");
  assert.equal(eventKind("warning"), "problem");
  assert.equal(eventKind("run_start"), "routine");
  assert.equal(eventKind("wake"), "routine");
  assert.equal(eventKind("counters_reset"), "routine");
  assert.equal(eventKind("team_paused"), "info");
  assert.equal(eventKind("some_new_event"), "info", "an event this file predates is news, not routine");
});

test("isNotableEvent is exactly not-routine, sharing eventKind's precedence", () => {
  assert.equal(isNotableEvent("merged"), true);
  assert.equal(isNotableEvent("run_start"), false);
  assert.equal(isNotableEvent("run_end", "no_change"), false);
  assert.equal(isNotableEvent("run_end", "rejected"), true);
  assert.equal(isNotableEvent("build_check", "skipped"), false);
  assert.equal(isNotableEvent("build_check", "failed"), true);
  assert.equal(isNotableEvent("some_new_event"), true);
});
