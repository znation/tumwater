import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { NOTIFY_EVENT_TYPES } from "../src/events/event-notify.js";

/** The per-role spending docs' event-name pin: docs/feature-per-role-spending.md and
 * docs/implementation-per-role-spending.md must describe the shipped cap gate — one
 * `role_cap_paused` event (with a `role_cap_warning` at 80%) lifted at local midnight
 * or by a live config edit — and must not name `role_paused`, the pre-implementation
 * event both docs once claimed. The whole-token check below compares backtick tokens
 * exactly, so `role_cap_paused` never satisfies a `role_paused` demand. */

const DOC_RELATIVE_PATHS = [
  "../../docs/feature-per-role-spending.md",
  "../../docs/implementation-per-role-spending.md",
] as const;

/** Every backtick-delimited token in the text, e.g. [`role_cap_paused`]. */
function backtickTokens(text: string): string[] {
  return [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1] as string);
}

for (const relativePath of DOC_RELATIVE_PATHS) {
  const docName = relativePath.slice("../../docs/".length);
  const docText = fs.readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), "utf8");
  const tokens = backtickTokens(docText);

  test(`${docName} names the shipped cap events in backticks`, () => {
    for (const event of ["role_cap_paused", "role_cap_warning"]) {
      assert.ok(
        tokens.includes(event),
        `${docName} does not name ${event} in backticks — the docs must describe the shipped gate`,
      );
    }
  });

  test(`${docName} carries no backticked role_paused claim`, () => {
    const stale = tokens.filter((token) => token === "role_paused");
    assert.deepEqual(
      stale,
      [],
      `${docName} backtick-names role_paused — src/gates/role-cap-gates.ts emits role_cap_paused`,
    );
  });
}

test("role_cap_paused is a NOTIFY_EVENT_TYPES member", () => {
  assert.ok(
    (NOTIFY_EVENT_TYPES as readonly string[]).includes("role_cap_paused"),
    "src/events/event-notify.ts's NOTIFY_EVENT_TYPES no longer includes role_cap_paused — " +
      "the docs pin and the notify allowlist have drifted",
  );
});
