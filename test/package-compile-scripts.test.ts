// Every package.json script that compiles through scripts/tsc.mjs must run a full emit. With
// `--incremental`, tsc trusts dist/tsconfig.tsbuildinfo and skips any output a deleted dist file
// left missing, so the gate would run against a dist/ with holes in it (ERR_MODULE_NOT_FOUND).
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const pkg = JSON.parse(
  fs.readFileSync(fileURLToPath(new URL("../../package.json", import.meta.url)), "utf8"),
) as { scripts: Record<string, string> };

const compileScripts = Object.entries(pkg.scripts).filter(([, cmd]) => cmd.includes("scripts/tsc.mjs"));

test("the compile scripts exist, so the check below is not vacuous", () => {
  assert.ok(compileScripts.some(([name]) => name === "test:gate"));
});

test("no compile script passes --incremental, which would trust a stale tsbuildinfo", () => {
  for (const [name, cmd] of compileScripts) {
    assert.equal(cmd.includes("--incremental"), false, `${name} runs an incremental compile`);
  }
});
