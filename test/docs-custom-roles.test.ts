import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import {
  CUSTOM_NAME_RE,
  CUSTOM_ROLE_KEYS,
  CUSTOM_TASK_MAX_CHARS,
} from "../src/config/config-schema.js";

/** Pins docs/feature-custom-roles.md's "Definition" claims to the code constants and
 * validation function they describe: the `name` regex, the `task` character cap, the
 * two-key-only rule, and the built-in-collision and uniqueness rules. The behaviour of
 * the collision/uniqueness checks lives in test/config-validation.test.ts; this file
 * pins the doc's wording and its cited constants, not the behavior. */

const DOC_PATH = fileURLToPath(new URL("../../docs/feature-custom-roles.md", import.meta.url));
const docText = fs.readFileSync(DOC_PATH, "utf8");

test("the doc's name regex equals CUSTOM_NAME_RE", () => {
  const m = /It must match `([^`]+)`/.exec(docText);
  assert.ok(m, "feature-custom-roles.md no longer quotes the name regex in backticks after 'It must match'");
  const docRegex = m[1] as string;
  assert.equal(
    docRegex,
    CUSTOM_NAME_RE.source,
    `doc name regex "${docRegex}" disagrees with CUSTOM_NAME_RE.source "${CUSTOM_NAME_RE.source}" in src/config/config-schema.ts`,
  );
});

test("the doc's task cap equals CUSTOM_TASK_MAX_CHARS", () => {
  assert.match(
    docText,
    /at most (\d+) characters/,
    "feature-custom-roles.md no longer states the task character cap as 'at most N characters'",
  );
  const m = /at most (\d+) characters/.exec(docText) as RegExpMatchArray;
  const docCap = Number(m[1]);
  assert.equal(
    docCap,
    CUSTOM_TASK_MAX_CHARS,
    `doc task cap ${docCap} disagrees with CUSTOM_TASK_MAX_CHARS ${CUSTOM_TASK_MAX_CHARS} in src/config/config-schema.ts`,
  );
});

test("the doc's allowed-keys claim matches CUSTOM_ROLE_KEYS", () => {
  assert.match(
    docText,
    /specifies exactly two keys, `name` and\s+`task`/,
    "feature-custom-roles.md no longer claims the entry has exactly the keys `name` and `task`",
  );
  const docKeys = ["name", "task"].sort();
  assert.deepEqual(
    [...CUSTOM_ROLE_KEYS].sort(),
    docKeys,
    `CUSTOM_ROLE_KEYS ${JSON.stringify(CUSTOM_ROLE_KEYS)} disagrees with the doc's exactly-two-keys claim (name, task)`,
  );
});

test("the doc states collision and uniqueness rules enforced by validateCustomRoles", () => {
  // The doc claims, verbatim, the two rules the validation code enforces.
  assert.match(
    docText,
    /must be unique within the\s+list and must not collide with any built-in role id/,
    "feature-custom-roles.md no longer states the uniqueness and built-in-collision rules",
  );
  // Structural pin: the rules are enforced by validateCustomRoles, called from
  // validateRolesAndCrossField — the entry point of the roles validation chain.
  const src = fs.readFileSync(
    fileURLToPath(new URL("../../src/config/config-validation-roles.ts", import.meta.url)),
    "utf8",
  );
  assert.match(src, /function validateCustomRoles\(/, "validateCustomRoles no longer exists in config-validation-roles.ts");
  assert.match(
    src,
    /validateRolesAndCrossField[\s\S]*?validateCustomRoles\(/,
    "validateRolesAndCrossField no longer calls validateCustomRoles — the collision/uniqueness chain has moved",
  );
  assert.match(
    src,
    /collides with a built-in role id/,
    "the built-in-collision message is gone from config-validation-roles.ts",
  );
  assert.match(
    src,
    /duplicated in customRoles — names must be unique/,
    "the uniqueness message is gone from config-validation-roles.ts",
  );
});
