/** The early-or-real rule for ACP transformer `configure` hooks (Paseo model picker part 2/3 and
 * the Paseo mode re-send bug): a configure call before the session's first config hook is a
 * re-send Paseo made on open and must be answered handled, while a call after it is a real pick.
 * The rule takes any option id and keeps a separate record per session. Expected decisions come
 * from that contract, never from the module's own output. */

import test from "node:test";
import assert from "node:assert/strict";
import { createConfigureGate } from "../paseo-plugin/shared/configure-gate.js";

test("a configure call before the session's config hook is early and one after it is real", () => {
  const gate = createConfigureGate(["model", "thinking"]);
  assert.equal(gate.classify("session-a", "model"), "early");
  assert.equal(gate.classify("session-a", "thinking"), "early");
  gate.noteConfig("session-a");
  assert.equal(gate.classify("session-a", "model"), "real");
  assert.equal(gate.classify("session-a", "thinking"), "real");
});

test("an option id the gate does not own is other before and after the config hook", () => {
  const gate = createConfigureGate(["model", "thinking"]);
  assert.equal(gate.classify("session-a", "mode"), "other");
  gate.noteConfig("session-a");
  assert.equal(gate.classify("session-a", "mode"), "other");
  const modeGate = createConfigureGate(["mode"]);
  assert.equal(modeGate.classify("session-a", "mode"), "early");
  modeGate.noteConfig("session-a");
  assert.equal(modeGate.classify("session-a", "mode"), "real");
  assert.equal(modeGate.classify("session-a", "model"), "other");
});

test("one session's config hook does not let another session's early re-send through", () => {
  const gate = createConfigureGate(["model", "thinking"]);
  gate.noteConfig("session-a");
  assert.equal(gate.classify("session-a", "model"), "real");
  assert.equal(gate.classify("session-b", "model"), "early");
  assert.equal(gate.classify("session-b", "thinking"), "early");
  gate.noteConfig("session-b");
  assert.equal(gate.classify("session-b", "model"), "real");
});
