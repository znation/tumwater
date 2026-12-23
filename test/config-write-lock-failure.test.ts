// Tests for the lock-acquire failure arm the two whole-config writers share:
// withConfigLockResult (src/config/config-write-core.ts) owns the one
// "cannot acquire lock <path>: <cause>" sentence, and both setConfigKey (through
// writeConfigMutation) and replaceConfigText return it as `{ ok: false, error }`
// with the config file left byte-identical. test/config-write.test.ts's race test
// pins serialization — a writer waits for a held lock and then lands its update —
// but nothing pinned the failure arm: a lock that cannot be acquired at all must
// fail fast with the naming sentence, not wait out the ten-second budget. The
// induction is a read-only state directory: publishing the lock dir mkdirs inside
// `.tumwater/state`, and EACCES there is an errno waiting cannot fix, so
// acquireStep names it and fails now (src/concurrency/lock.ts's one throw rule).

import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { skipIfRoot, tmpdir } from "./fixtures/repo-fixtures.js";
import { setConfigKey } from "../src/config/config-write.js";
import { replaceConfigText } from "../src/config/config-write-whole.js";
import { defaultConfig, loadConfig, saveConfig } from "../src/config/config.js";

const CONFIG_LOCK = path.join(".tumwater", "state", "config.lock");

/** A root whose default config is on disk and whose `.tumwater/state` refuses new
 * entries (mode 0o555), so any lock publication inside it fails with EACCES.
 * Returns the root, the state dir, and the config file's exact pre-write bytes;
 * the caller restores the mode in a finally so the fixture cleanup can walk out
 * (the chmod-and-restore shape test/backlog-write.test.ts's 0o000 file uses). Both tests guard
 * with skipIfRoot: under root the chmod cannot hold, the lock publishes, and the refusal the
 * test asserts is a failure that cannot fire — the fixture's documented reason. */
function seedReadOnlyStateRoot(): { dir: string; stateDir: string; before: string } {
  const dir = tmpdir();
  saveConfig(dir, defaultConfig());
  const stateDir = path.join(dir, ".tumwater", "state");
  fs.mkdirSync(stateDir, { recursive: true });
  fs.chmodSync(stateDir, 0o555);
  const before = fs.readFileSync(path.join(dir, "tumwater.json"), "utf8");
  return { dir, stateDir, before };
}

/** The shared refusal contract: the naming sentence, the config lock's own path,
 * and the errno — never a bare "timed out … waiting for lock", which the lock's
 * throw rule reserves for a wait budget spent on contention. */
function assertLockRefusal(
  result: { ok: boolean; error?: string },
  dir: string,
): void {
  assert.equal(result.ok, false);
  const error = result.error ?? "";
  assert.ok(error.startsWith("cannot acquire lock "), `the naming sentence: ${error}`);
  assert.ok(
    error.includes(path.join(dir, CONFIG_LOCK)),
    `names the config lock path: ${error}`,
  );
  assert.match(error, /EACCES/, `names the errno: ${error}`);
}

test("setConfigKey answers the one cannot-acquire-lock sentence and leaves the file byte-identical when the lock cannot be published", (t: TestContext) => {
  if (skipIfRoot(t)) return;
  const { dir, stateDir, before } = seedReadOnlyStateRoot();
  try {
    const result = setConfigKey(dir, "maxDailyCostUsd", "42");
    assertLockRefusal(result, dir);
    assert.equal(
      fs.readFileSync(path.join(dir, "tumwater.json"), "utf8"),
      before,
      "the file is byte-identical",
    );
    assert.equal(loadConfig(dir).maxDailyCostUsd, 50, "the value never moved");
    assert.deepEqual(
      fs.readdirSync(stateDir),
      [],
      "no lock dir or acquiring temp remnant is left behind",
    );
  } finally {
    fs.chmodSync(stateDir, 0o755);
  }
});

test("replaceConfigText answers the same sentence when the lock cannot be published, and the two writers' refusals are one sentence", (t: TestContext) => {
  if (skipIfRoot(t)) return;
  const { dir, stateDir, before } = seedReadOnlyStateRoot();
  try {
    const candidate = { ...defaultConfig(), maxDailyCostUsd: 42 };
    const result = replaceConfigText(dir, JSON.stringify(candidate, null, 2) + "\n");
    assertLockRefusal(result, dir);
    assert.equal(
      fs.readFileSync(path.join(dir, "tumwater.json"), "utf8"),
      before,
      "the file is byte-identical",
    );
    assert.deepEqual(
      fs.readdirSync(stateDir),
      [],
      "no lock dir or acquiring temp remnant is left behind",
    );
    const viaKey = setConfigKey(dir, "maxDailyCostUsd", "42");
    const keyError = viaKey.ok ? "" : viaKey.error;
    const textError = result.ok ? "" : result.error;
    assert.equal(keyError, textError, "both writers fail through the one shared sentence");
  } finally {
    fs.chmodSync(stateDir, 0o755);
  }
});
