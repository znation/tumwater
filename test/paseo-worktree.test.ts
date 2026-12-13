/** test/paseo-worktree.test.ts — `tumwater paseo worktree-created` (plans/paseo-plugin.md
 * "Setup"): a new Paseo worktree of a repository whose `tumwater.json` is gitignored gets a
 * byte-identical copy from the checkout it was made from, while a tracked config, an existing
 * config and a source with none are each left alone with their reason. The repository is a real
 * temp git repo with a real `git worktree add` — the copy's rules read git's ignore state, so a
 * fake would test nothing. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { cli } from "./helpers/cli-harness.js";
import { tmpdir, makeRepo, sh } from "./fixtures/repo-fixtures.js";
import { copyTumwaterConfigToWorktree } from "../src/paseo/paseo-worktree.js";
import { dieMidWrite } from "./helpers/fs-faults.js";

const CONFIG_BODY = '{ "project": "wörktree", "ünïcode": true }\n';

/** A repo whose .gitignore ignores tumwater.json, plus a worktree of it on a new branch. The
 * source's own tumwater.json is written untracked (the ignored-config setup the copy serves). */
function ignoredConfigRepoWithWorktree(): { repo: string; wt: string } {
  const repo = makeRepo(tmpdir("paseo-worktree-"));
  fs.writeFileSync(path.join(repo, ".gitignore"), "tumwater.json\n");
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "ignore config");
  fs.writeFileSync(path.join(repo, "tumwater.json"), CONFIG_BODY);
  const wt = path.join(tmpdir("paseo-worktree-wt-"), "wt");
  sh(repo, "git", "worktree", "add", wt, "-b", "paseo-wt");
  return { repo, wt };
}

test("an ignored tumwater.json is copied byte-identically into the new worktree", async () => {
  const { repo, wt } = ignoredConfigRepoWithWorktree();
  const result = await copyTumwaterConfigToWorktree(repo, wt);
  assert.deepEqual(result, { copied: ["tumwater.json"] });
  const copied = fs.readFileSync(path.join(wt, "tumwater.json"));
  assert.deepEqual(copied, fs.readFileSync(path.join(repo, "tumwater.json")));
});

test("a copy killed mid-write leaves no truncated config and reports the failure", async () => {
  const { repo, wt } = ignoredConfigRepoWithWorktree();
  const target = path.join(wt, "tumwater.json");
  // The process dies partway through the copy's write: whatever writer the copy uses must
  // leave the target absent (a tmp+rename writer's tmp is cleaned up), never a truncated
  // config — a later run's copy would refuse the half-written file as `exists` forever.
  const undo = dieMidWrite();
  try {
    await assert.rejects(copyTumwaterConfigToWorktree(repo, wt), /killed mid-write/);
    assert.equal(fs.existsSync(target), false);
    const remnants = fs.readdirSync(wt).filter((f) => f.startsWith("tumwater.json.tmp-"));
    assert.deepEqual(remnants, []);
  } finally {
    undo();
  }
});

test("a source config that turns unreadable answers no-config instead of throwing", async () => {
  const { repo, wt } = ignoredConfigRepoWithWorktree();
  // The file exists (the existsSync check passes) but a permission change makes the read
  // fail: the copy must answer the contract's own no-config reason, never throw out of the
  // command — a throw would answer the plugin with prose on stderr instead of a JSON line.
  fs.chmodSync(path.join(repo, "tumwater.json"), 0o000);
  try {
    const result = await copyTumwaterConfigToWorktree(repo, wt);
    assert.deepEqual(result, { copied: [], reason: "no-config" });
    assert.equal(fs.existsSync(path.join(wt, "tumwater.json")), false);
  } finally {
    fs.chmodSync(path.join(repo, "tumwater.json"), 0o644);
  }
});

test("a tracked tumwater.json is left alone with reason tracked", async () => {
  const repo = makeRepo(tmpdir("paseo-worktree-tracked-"));
  fs.writeFileSync(path.join(repo, "tumwater.json"), CONFIG_BODY);
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "track config");
  const wt = path.join(tmpdir("paseo-worktree-tracked-wt-"), "wt");
  sh(repo, "git", "worktree", "add", wt, "-b", "paseo-wt-tracked");
  const result = await copyTumwaterConfigToWorktree(repo, wt);
  assert.deepEqual(result, { copied: [], reason: "tracked" });
  // The checkout brought the tracked config with it, unchanged.
  assert.equal(fs.readFileSync(path.join(wt, "tumwater.json"), "utf8"), CONFIG_BODY);
});

test("an existing tumwater.json in the worktree is left alone with reason exists", async () => {
  const { repo, wt } = ignoredConfigRepoWithWorktree();
  const own = '{ "own": "already here" }\n';
  fs.writeFileSync(path.join(wt, "tumwater.json"), own);
  const result = await copyTumwaterConfigToWorktree(repo, wt);
  assert.deepEqual(result, { copied: [], reason: "exists" });
  // Never overwrites: the worktree keeps its own bytes.
  assert.equal(fs.readFileSync(path.join(wt, "tumwater.json"), "utf8"), own);
});

test("a source checkout with no tumwater.json answers no-config", async () => {
  const repo = makeRepo(tmpdir("paseo-worktree-noconfig-"));
  const wt = path.join(tmpdir("paseo-worktree-noconfig-wt-"), "wt");
  sh(repo, "git", "worktree", "add", wt, "-b", "paseo-wt-noconfig");
  const result = await copyTumwaterConfigToWorktree(repo, wt);
  assert.deepEqual(result, { copied: [], reason: "no-config" });
  assert.equal(fs.existsSync(path.join(wt, "tumwater.json")), false);
});

test("the CLI answers {contract, copied} for the ignored case and the bytes match", async () => {
  const { repo, wt } = ignoredConfigRepoWithWorktree();
  const res = await cli(
    tmpdir("paseo-worktree-cli-"),
    "paseo",
    "worktree-created",
    "--contract",
    "1",
    "--source",
    repo,
    "--worktree",
    wt,
  );
  assert.equal(res.code, 0);
  const value = JSON.parse(res.stdout);
  assert.equal(value.contract, 1);
  assert.deepEqual(value.copied, ["tumwater.json"]);
  assert.deepEqual(
    fs.readFileSync(path.join(wt, "tumwater.json")),
    fs.readFileSync(path.join(repo, "tumwater.json")),
  );
});

test("worktree-created flag problems exit 2 with the contract or usage document", async () => {
  const { repo, wt } = ignoredConfigRepoWithWorktree();
  const badContract = await cli(
    tmpdir("paseo-worktree-ctl-"),
    "paseo",
    "worktree-created",
    "--contract",
    "2",
    "--source",
    repo,
    "--worktree",
    wt,
  );
  assert.equal(badContract.code, 2);
  assert.equal(JSON.parse(badContract.stdout).error, "contract");
  const missing = await cli(
    tmpdir("paseo-worktree-miss-"),
    "paseo",
    "worktree-created",
    "--contract",
    "1",
    "--source",
    repo,
  );
  assert.equal(missing.code, 2);
  const missingValue = JSON.parse(missing.stdout);
  assert.equal(missingValue.error, "usage");
  assert.equal(typeof missingValue.message, "string");
  // Nothing was copied for either refusal.
  assert.equal(fs.existsSync(path.join(wt, "tumwater.json")), false);
});
