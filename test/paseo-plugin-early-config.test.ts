/** The early-or-real rule for ACP config changes (paseo-plugin/shared/early-config.ts, BUGS.md
 * "Opening a Tumwater agent in Paseo applies the mode Paseo remembered"). Paseo re-sends a
 * session's saved mode, model or thinking option when the session opens, before the session's
 * first config snapshot; a change before that snapshot must never reach tumwater, and a change
 * after it is a real pick and must. The rule keeps one record per session. The SDK shell
 * (server/early-config.ts) is not executed here: its deps may be absent, and it only forwards
 * these hooks. The expected answers come from the rule stated above, not from running the gate. */

import test from "node:test";
import assert from "node:assert/strict";
import { createEarlyConfigGate } from "../paseo-plugin/shared/early-config.js";

test("a saved mode re-sent before the session's first snapshot is handled, not passed on", () => {
  const gate = createEarlyConfigGate();
  assert.equal(gate.decide("session-1"), "handled");
});

test("a re-sent change for any config target is handled before the first snapshot", () => {
  // The rule takes any option: the mode, the model and the thinking option all wait for the
  // first snapshot, so the model picker's re-sends are caught the same way.
  const gate = createEarlyConfigGate();
  assert.equal(gate.decide("session-1"), "handled");
  assert.equal(gate.decide("session-1"), "handled");
});

test("a change after the session's first snapshot is a real pick and passes on", () => {
  const gate = createEarlyConfigGate();
  gate.noteConfig("session-1");
  assert.equal(gate.decide("session-1"), "pass");
});

test("a later snapshot leaves the session's record as it is: its picks still pass", () => {
  const gate = createEarlyConfigGate();
  gate.noteConfig("session-1");
  gate.noteConfig("session-1");
  assert.equal(gate.decide("session-1"), "pass");
});

test("one session's first snapshot does not let another session's early re-send through", () => {
  const gate = createEarlyConfigGate();
  gate.noteConfig("session-1");
  assert.equal(gate.decide("session-1"), "pass");
  assert.equal(gate.decide("session-2"), "handled");
});

test("two gates keep separate records", () => {
  const first = createEarlyConfigGate();
  const second = createEarlyConfigGate();
  first.noteConfig("session-1");
  assert.equal(second.decide("session-1"), "handled");
});
