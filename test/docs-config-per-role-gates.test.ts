import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { defaultConfig } from "../src/config/config.js";
import { validationError } from "./fixtures/config-fixtures.js";

/** The per-role-map rows in docs/config.md's key table are the operator's only map of the two
 * gates' rules: docs/config.md's `maxDailyCostUsdPerRole` and `quietHoursPerRole` rows must
 * state the shipped director exemption (src/gates/role-cap-gates.ts steps per runner with the
 * director exempt; src/scheduling/quiet-hours.ts's held-roles helper excludes the director) and
 * the unknown-key validation rule (`checkPerRoleMap` routes both sections through
 * `checkKnownRoleId` in src/config/config-validation-roles.ts, so a typo'd id fails validation
 * naming the key and id instead of silently no-opping the cap or window). The behavior the
 * rows claim is pinned here too — `validateConfig` rejects an unknown id in each section with an
 * error naming the key and id — so a doc claim without shipped behavior behind it goes red. */

const CONFIG_DOC_TEXT = fs.readFileSync(
  fileURLToPath(new URL("../../docs/config.md", import.meta.url)),
  "utf8",
);

/** The docs/config.md key-table row for one key, e.g. the `| \`quietHoursPerRole\` | …` line. */
function configRow(key: string): string {
  const row = CONFIG_DOC_TEXT.split("\n").find((line) => line.startsWith(`| \`${key}\` `));
  assert.ok(row !== undefined, `docs/config.md has no key-table row for \`${key}\``);
  return row as string;
}

for (const key of ["maxDailyCostUsdPerRole", "quietHoursPerRole"] as const) {
  test(`${key}'s docs/config.md row states the director exemption`, () => {
    assert.match(
      configRow(key),
      /director is exempt/i,
      `docs/config.md's \`${key}\` row must say the director is exempt — the gate code exempts the director`,
    );
  });

  test(`${key}'s docs/config.md row states the unknown-key validation rule`, () => {
    const row = configRow(key);
    assert.match(
      row,
      /unknown role id fails config validation/i,
      `docs/config.md's \`${key}\` row must say an unknown role id fails config validation`,
    );
    assert.match(
      row,
      /error naming the key and id/i,
      `docs/config.md's \`${key}\` row must say the validation error names the key and id`,
    );
  });
}

test("validateConfig rejects an unknown id in maxDailyCostUsdPerRole naming the key and id", () => {
  assert.match(
    validationError({ ...defaultConfig(), maxDailyCostUsdPerRole: { organiz: 1 } }),
    /maxDailyCostUsdPerRole\.organiz is not a known role/,
    "the docs' claim that a typo'd per-role cap id fails validation is not shipped behavior",
  );
});

test("validateConfig rejects an unknown id in quietHoursPerRole naming the key and id", () => {
  assert.match(
    validationError({ ...defaultConfig(), quietHoursPerRole: { organiz: "23:00-07:00" } }),
    /quietHoursPerRole\.organiz is not a known role/,
    "the docs' claim that a typo'd per-role window id fails validation is not shipped behavior",
  );
});
