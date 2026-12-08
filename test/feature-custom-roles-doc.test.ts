import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import {
  CUSTOM_NAME_RE,
  CUSTOM_TASK_MAX_CHARS,
  CUSTOM_ROLE_KEYS,
  ROLE_ENTRY_KEYS,
  TOP_LEVEL_KEYS,
} from "../src/config/config-schema.js";

/** docs/feature-custom-roles.md states the custom-role name and task limits an operator
 * hits; each quoted value must match the config-schema constant it quotes, so a schema
 * change that does not update the doc turns these tests red. Tests only; no source change. */

const ROOT = repoRoot(fileURLToPath(import.meta.url));
const DOC = fs.readFileSync(path.join(ROOT, "docs/feature-custom-roles.md"), "utf8");

test("docs/feature-custom-roles.md quotes the custom-role name regex exactly as CUSTOM_NAME_RE holds it", () => {
  assert.ok(
    DOC.includes(`\`${CUSTOM_NAME_RE.source}\``),
    `docs/feature-custom-roles.md no longer quotes \`${CUSTOM_NAME_RE.source}\` verbatim`,
  );
});

test("docs/feature-custom-roles.md quotes the task cap as CUSTOM_TASK_MAX_CHARS holds it", () => {
  assert.ok(
    DOC.includes(`at most ${CUSTOM_TASK_MAX_CHARS} characters`),
    `docs/feature-custom-roles.md no longer says "at most ${CUSTOM_TASK_MAX_CHARS} characters"`,
  );
});

test("docs/feature-custom-roles.md's two permitted entry keys are exactly CUSTOM_ROLE_KEYS", () => {
  assert.deepEqual(CUSTOM_ROLE_KEYS, ["name", "task"]);
  const lines = DOC.split("\n");
  const start = lines.findIndex((l) => l.includes("specifies exactly two keys"));
  assert.notEqual(start, -1, "docs/feature-custom-roles.md no longer has the 'exactly two keys' bullet");
  let bullet = "";
  for (let i = start; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (i > start && line.startsWith("  - ")) break;
    bullet += line;
  }
  for (const key of CUSTOM_ROLE_KEYS) {
    assert.ok(
      bullet.includes(`\`${key}\``),
      `docs/feature-custom-roles.md's two-keys bullet no longer names \`${key}\``,
    );
  }
});

test("docs/feature-custom-roles.md states the uniqueness and no-collision rule", () => {
  assert.ok(
    DOC.includes("unique within the") && DOC.includes("must not collide with any built-in role id"),
    "docs/feature-custom-roles.md no longer states the uniqueness / no-collision rule",
  );
});

test("docs/feature-custom-roles.md says customRoles is director-written, not an operator edit", () => {
  assert.ok(
    DOC.includes("written by the director") && DOC.includes("hand edit of tumwater.json"),
    "docs/feature-custom-roles.md no longer says the director writes customRoles",
  );
});

test("docs/feature-custom-roles.md's example role keys and customRoles key exist in the schema", () => {
  for (const key of ["model", "minRunIntervalSeconds", "enabled"]) {
    assert.ok(ROLE_ENTRY_KEYS.includes(key), `the doc's example uses \`${key}\` but ROLE_ENTRY_KEYS has no such key`);
  }
  assert.ok(TOP_LEVEL_KEYS.includes("customRoles"), "the doc is about `customRoles` but TOP_LEVEL_KEYS has no such key");
  assert.ok(DOC.includes("customRoles") && DOC.includes("minRunIntervalSeconds"));
});
