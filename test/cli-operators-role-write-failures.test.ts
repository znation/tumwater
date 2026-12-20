// The `tumwater role` config writes against a broken on-disk config. writeConfigMutation's
// load catch answers every role write that touches the config core with { ok: false, error }
// ("broken file: never overwrite it with defaults"), and cli-role-command's two !result.ok
// guards must surface that as one clean CLI failure: exit 1, the load error on stderr,
// nothing on stdout, and the broken file left byte-identical. Two arms — the clear half
// (clearRoleConfigKey, reached through --clear-cap) and the enable/disable half
// (writeEnableDisable, reached through --disable, whose already-in-state check also reads
// the broken config as absent). The /is not valid JSON/ wording is the repo's established
// oracle for a "{ not json" file (config-write.test.ts pins the same phrase for the same
// writeConfigMutation load catch).

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { initProject } from "../src/init/init.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { cli } from "./helpers/cli-harness.js";

const BROKEN = "{ not json";

test("role --clear-cap on a broken config exits 1 with the load error and leaves the file byte-identical", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli role broken config clear");
  const file = path.join(repo, "tumwater.json");
  fs.writeFileSync(file, BROKEN);
  // The ready-repo gate and the known-role check both degrade past the broken file (the
  // role resolves through defaultConfig), so the run reaches the write and fails there.
  const r = await cli(repo, "role", "feature", "--clear-cap");
  assert.equal(r.code, 1, "the write failure exits 1, not 0 and not a stack trace");
  assert.equal(r.stdout, "", "no acknowledgement prints before the failure");
  assert.match(r.stderr, /is not valid JSON/, "stderr carries the config core's load error");
  assert.equal(fs.readFileSync(file, "utf8"), BROKEN, "the broken file is never overwritten");
});

test("role --disable on a broken config exits 1 with the load error and leaves the file byte-identical", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli role broken config disable");
  const file = path.join(repo, "tumwater.json");
  fs.writeFileSync(file, BROKEN);
  // The already-in-state check reads the broken config as absent (config undefined), so
  // the run does not take the no-op shortcut and fails in setConfigKey's load catch.
  const r = await cli(repo, "role", "feature", "--disable");
  assert.equal(r.code, 1, "the write failure exits 1, not 0 and not a stack trace");
  assert.equal(r.stdout, "", "no acknowledgement prints before the failure");
  assert.match(r.stderr, /is not valid JSON/, "stderr carries the config core's load error");
  assert.equal(fs.readFileSync(file, "utf8"), BROKEN, "the broken file is never overwritten");
});
