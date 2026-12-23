// The fail-open envelope (src/pi-extension/tool-call-guard.ts) the two bundled pi tool_call
// guards share. pi blocks a tool when a handler throws, so an unexpected failure inside a guard
// must let the call through rather than stop the run's tools — a broken guard cannot block the
// team's own checks. The guards' tests pin the block and pass arms through the guards; this file
// pins the envelope's contract directly — the input gate, the reason block, and the fail-open
// catch — so a refactor of the shared prologue cannot silently drop the fail-open both INV-CW1
// and INV-KG1 guarantee.
import test from "node:test";
import assert from "node:assert/strict";
import { failOpenGuard } from "../src/pi-extension/tool-call-guard.js";
import type { ToolCallLikeEvent } from "../src/pi-extension/tool-call-types.js";

const event = (input: unknown): ToolCallLikeEvent => ({ toolName: "bash", input });

test("an event whose input is not an object passes before the rule runs", () => {
  for (const input of [undefined, null, 7, "str", true, Symbol("s")]) {
    let calls = 0;
    const out = failOpenGuard(event(input), () => {
      calls++;
      return "refused";
    });
    assert.equal(out, undefined, String(input));
    assert.equal(calls, 0, "the rule must not run for a non-object input");
  }
});

test("an array input is an object and reaches the rule", () => {
  const seen: unknown[] = [];
  const out = failOpenGuard(event(["a"]), (input) => {
    seen.push(input);
    return null;
  });
  assert.equal(out, undefined);
  assert.deepEqual(seen, [["a"]], "the envelope passes the array through as the rule's record");
});

test("the rule receives the event's input and a reason blocks the call", () => {
  const input = { command: "pkill x" };
  let seen: unknown;
  const out = failOpenGuard({ toolName: "bash", input }, (record) => {
    seen = record;
    return "refused";
  });
  assert.equal(seen, input, "the rule receives the event's input as its record");
  assert.deepEqual(out, { block: true, reason: "refused" });
});

test("a rule that returns null lets the call run", () => {
  assert.equal(failOpenGuard(event({ command: "kill $!" }), () => null), undefined);
});

test("a rule that throws lets the call through (fail-open)", () => {
  // The envelope's whole reason to exist: pi blocks a tool when a handler throws, so a throw
  // inside the rule must pass the call rather than block every tool of the run.
  const out = failOpenGuard(event({ command: "pkill x" }), () => {
    throw new Error("boom");
  });
  assert.equal(out, undefined, "a throwing rule must pass the call, not block it");
});
