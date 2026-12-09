/** The provider installation logic (plans/paseo-plugin.md "Setup"): what `inspect` reports for
 * the installed `tumwater` binary and how `checkForUpdates` compares it against npm's newest
 * version. The logic runs on a recording runner fake — nothing here execs a real command. The
 * expectations come from the contract: the version trimmed off `tumwater --version`, the npm
 * query `npm view tumwater version --json`, the numeric part-by-part comparison, and the exact
 * unknown message when npm cannot answer. */

import test from "node:test";
import assert from "node:assert/strict";
import {
  checkTumwaterForUpdate,
  inspectTumwaterVersion,
  versionParts,
  type TumwaterVersionRunner,
} from "../paseo-plugin/shared/provider-update.js";

/** A runner that answers with a fixed stdout, or rejects, and records every call. */
function fakeRunner(outcome: { stdout: string } | Error): {
  runner: TumwaterVersionRunner;
  calls: Array<{ command: string; args: string[]; options: { timeout: number } }>;
} {
  const calls: Array<{ command: string; args: string[]; options: { timeout: number } }> = [];
  const runner: TumwaterVersionRunner = {
    async run(command, args, options) {
      calls.push({ command, args, options });
      if (outcome instanceof Error) throw outcome;
      return outcome;
    },
  };
  return { runner, calls };
}

test("inspect runs tumwater --version and reports the trimmed version", async () => {
  const { runner, calls } = fakeRunner({ stdout: "0.15.1\n" });
  const inspection = await inspectTumwaterVersion(runner);
  assert.deepEqual(inspection, { status: "installed", version: "0.15.1" });
  assert.deepEqual(calls, [
    { command: "tumwater", args: ["--version"], options: { timeout: 20_000 } },
  ]);
});

test("inspect reports installed without a version when the binary prints empty output", async () => {
  const { runner } = fakeRunner({ stdout: "   \n" });
  const inspection = await inspectTumwaterVersion(runner);
  assert.deepEqual(inspection, { status: "installed" });
});

test("inspect reports not_installed when the command cannot run", async () => {
  const { runner } = fakeRunner(new Error("spawn tumwater ENOENT"));
  const inspection = await inspectTumwaterVersion(runner);
  assert.deepEqual(inspection, { status: "not_installed" });
});

test("checkForUpdates asks npm for the newest version and reports available when it is newer", async () => {
  const { runner, calls } = fakeRunner({ stdout: JSON.stringify("0.15.2") });
  const check = await checkTumwaterForUpdate(runner, "0.15.1");
  assert.deepEqual(check, { status: "available", versions: ["0.15.2"] });
  assert.deepEqual(calls, [
    {
      command: "npm",
      args: ["view", "tumwater", "version", "--json"],
      options: { timeout: 30_000 },
    },
  ]);
});

test("the comparison is numeric part by part, so 1.10.0 is newer than 1.2.9", async () => {
  const { runner } = fakeRunner({ stdout: JSON.stringify("1.10.0") });
  const check = await checkTumwaterForUpdate(runner, "1.2.9");
  assert.deepEqual(check, { status: "available", versions: ["1.10.0"] });
});

test("checkForUpdates reports current when the installed version is newer or equal", async () => {
  const newer = await checkTumwaterForUpdate(fakeRunner({ stdout: JSON.stringify("0.15.1") }).runner, "0.15.2");
  assert.deepEqual(newer, { status: "current" });
  const equal = await checkTumwaterForUpdate(fakeRunner({ stdout: JSON.stringify("0.15.2") }).runner, "0.15.2");
  assert.deepEqual(equal, { status: "current" });
});

test("checkForUpdates reports unknown with its message when npm cannot answer", async () => {
  const { runner } = fakeRunner(new Error("npm exited 1"));
  const check = await checkTumwaterForUpdate(runner, "0.15.1");
  assert.deepEqual(check, {
    status: "unknown",
    message: "npm could not report the newest tumwater version",
  });
});

test("checkForUpdates reports unknown without a message when npm's answer parses to a non-string", async () => {
  for (const stdout of [JSON.stringify(1), JSON.stringify({ version: "1.0.0" }), JSON.stringify(null)]) {
    const check = await checkTumwaterForUpdate(fakeRunner({ stdout }).runner, "0.15.1");
    assert.deepEqual(check, { status: "unknown" });
  }
});

test("checkForUpdates reports unknown with its message when npm's answer is not JSON at all", async () => {
  const check = await checkTumwaterForUpdate(fakeRunner({ stdout: "not json" }).runner, "0.15.1");
  assert.deepEqual(check, {
    status: "unknown",
    message: "npm could not report the newest tumwater version",
  });
});

test("checkForUpdates reports unknown when no installed version was recorded", async () => {
  const check = await checkTumwaterForUpdate(fakeRunner({ stdout: JSON.stringify("0.15.2") }).runner, undefined);
  assert.deepEqual(check, { status: "unknown" });
});

test("checkForUpdates reports unknown when either version is not a plain x.y.z", async () => {
  for (const [latest, installed] of [
    ["0.15", "0.15.1"],
    ["0.15.1", "0.15.1.2"],
    ["v1.2.3", "1.2.3"],
    ["1.2.x", "1.2.3"],
  ] as const) {
    const check = await checkTumwaterForUpdate(
      fakeRunner({ stdout: JSON.stringify(latest) }).runner,
      installed,
    );
    assert.deepEqual(check, { status: "unknown" });
  }
});

test("versionParts parses a plain x.y.z and refuses anything else", () => {
  assert.deepEqual(versionParts("1.2.3"), [1, 2, 3]);
  assert.deepEqual(versionParts("0.0.0"), [0, 0, 0]);
  for (const bad of ["1.2", "1.2.3.4", "", "a.b.c", "1.2.x", "-1.2.3"]) {
    assert.equal(versionParts(bad), null);
  }
});
