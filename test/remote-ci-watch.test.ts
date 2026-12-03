/** Unit coverage for src/observer/remote-ci-watch.ts — the remote-tracking base ref watch
 * that queues one ci wake a few minutes after a push's ref moves. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  REMOTE_CI_REF_POLL_MS,
  REMOTE_CI_WAKE_DELAY_MS,
  remoteRefWake,
  pollRemoteCiRef,
  type RemoteCiRefWatch,
} from "../src/observer/remote-ci-watch.js";
import { recordRemoteCi } from "../src/observer/remote-ci.js";
import { scheduledWakeDir } from "../src/paths.js";
import { defaultConfig } from "../src/config/config.js";
import type { TumwaterConfig } from "../src/config/config-schema.js";
import { makeRepo, sh } from "./fixtures/repo-fixtures.js";

function githubFixture(withWorkflows = true): string {
  const repo = makeRepo();
  if (withWorkflows) {
    const workflows = path.join(repo, ".github", "workflows");
    fs.mkdirSync(workflows, { recursive: true });
    fs.writeFileSync(path.join(workflows, "ci.yml"), "name: ci\n");
  }
  sh(repo, "git", "remote", "add", "origin", "https://github.com/znation/tumwater.git");
  return repo;
}

function wakeFiles(root: string): string[] {
  const dir = scheduledWakeDir(root);
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.endsWith(".json")).sort() : [];
}

function readWake(root: string): { roles: string[]; notBeforeMs: number } | null {
  const files = wakeFiles(root);
  if (files.length !== 1) return null;
  return JSON.parse(fs.readFileSync(path.join(scheduledWakeDir(root), files[0]!), "utf8"));
}

const NOW = 1_700_000_000_000;

// --- the pure decision.

test("remoteRefWake advances a fresh watch to the ref sha and wakes only when it differs from the ledger", () => {
  assert.deepEqual(remoteRefWake(undefined, "shaB", "shaA"), { seen: "shaB", wake: true });
  assert.deepEqual(remoteRefWake(undefined, "shaB", undefined), { seen: "shaB", wake: false });
  assert.deepEqual(remoteRefWake(undefined, "shaB", "shaB"), { seen: "shaB", wake: false });
});

test("remoteRefWake wakes on a move, suppresses when the ledger already checked the sha", () => {
  assert.deepEqual(remoteRefWake("shaA", "shaB", undefined), { seen: "shaB", wake: true });
  assert.deepEqual(remoteRefWake("shaA", "shaB", "shaB"), { seen: "shaB", wake: false });
  assert.deepEqual(remoteRefWake("shaA", "shaA", undefined), { seen: "shaA", wake: false });
});

// --- pollRemoteCiRef.

test("a fresh watch with an empty ledger writes no scheduled wake and seeds seenSha", async () => {
  const repo = githubFixture();
  const shaA = sh(repo, "git", "rev-parse", "HEAD");
  const state: RemoteCiRefWatch = { polledAt: 0 };
  await pollRemoteCiRef(repo, defaultConfig() as TumwaterConfig, state, {
    now: NOW,
    readRef: async () => shaA,
    wake: () => "",
  });
  assert.equal(state.seenSha, shaA);
  assert.equal(wakeFiles(repo).length, 0);
});

test("a fresh watch behind the ledger wakes once, then records the ref sha so a later poll is quiet", async () => {
  const repo = githubFixture();
  const shaA = "a".repeat(40);
  const shaB = "b".repeat(40);
  recordRemoteCi(repo, "znation/tumwater", "passed", NOW, shaA);
  const state: RemoteCiRefWatch = { polledAt: 0 };
  const wakes: string[] = [];
  const wake = (_r: string, _roles: string[], inMs?: number) => { wakes.push(String(inMs)); return ""; };
  await pollRemoteCiRef(repo, defaultConfig() as TumwaterConfig, state, {
    now: NOW,
    readRef: async () => shaB,
    wake,
  });
  assert.equal(wakes.length, 1, "the ref move wakes once");
  assert.equal(state.seenSha, shaB, "the watch records the ref sha, not the older ledger sha");
  await pollRemoteCiRef(repo, defaultConfig() as TumwaterConfig, state, {
    now: NOW + REMOTE_CI_REF_POLL_MS,
    readRef: async () => shaB,
    wake,
  });
  assert.equal(wakes.length, 1, "no second wake for the same sha");
});

test("a ref that advances writes exactly one wake; a later due call at the same sha writes none", async () => {
  const repo = githubFixture();
  const shaA = sh(repo, "git", "rev-parse", "HEAD");
  const shaB = "b".repeat(40);
  const state: RemoteCiRefWatch = { polledAt: 0, seenSha: shaA };
  // Use the real default wake (requestWake) so the file itself is asserted, with real time.
  const before = Date.now();
  const woke = await pollRemoteCiRef(repo, defaultConfig() as TumwaterConfig, state, {
    readRef: async () => shaB,
  });
  assert.equal(woke, true);
  const wake = readWake(repo);
  assert.ok(wake, "exactly one wake file");
  assert.deepEqual(wake!.roles, ["ci"]);
  assert.ok(wake!.notBeforeMs >= before + REMOTE_CI_WAKE_DELAY_MS && wake!.notBeforeMs <= Date.now() + REMOTE_CI_WAKE_DELAY_MS + 1000,
    `notBeforeMs ${wake!.notBeforeMs} within now + delay of this call`);
  // The next due call at the same sha writes no second file.
  const second = await pollRemoteCiRef(repo, defaultConfig() as TumwaterConfig, state, {
    now: nowPlus(60_000),
    readRef: async () => shaB,
  });
  assert.equal(second, false);
  assert.equal(wakeFiles(repo).length, 1, "no second wake file");
});

function nowPlus(ms: number): number {
  return Date.now() + ms;
}

test("the ledger's recorded sha suppresses a wake for that sha; a different repo does not", async () => {
  const repo = githubFixture();
  const shaA = sh(repo, "git", "rev-parse", "HEAD");
  const shaB = "b".repeat(40);
  recordRemoteCi(repo, "znation/tumwater", "passed", NOW, shaB);
  const state: RemoteCiRefWatch = { polledAt: 0, seenSha: shaA };
  const wakes: string[] = [];
  await pollRemoteCiRef(repo, defaultConfig() as TumwaterConfig, state, {
    now: NOW + 2 * REMOTE_CI_REF_POLL_MS,
    readRef: async () => shaB,
    wake: (_r, _roles, inMs) => { wakes.push(String(inMs)); return ""; },
  });
  assert.equal(wakes.length, 0, "ci already recorded sha B — no wake");
  assert.equal(state.seenSha, shaB);
  // A ledger record for a different repo is ignored.
  recordRemoteCi(repo, "someone/else", "passed", NOW, shaB);
  const state2: RemoteCiRefWatch = { polledAt: 0, seenSha: shaA };
  const wakes2: string[] = [];
  await pollRemoteCiRef(repo, defaultConfig() as TumwaterConfig, state2, {
    now: NOW + 3 * REMOTE_CI_REF_POLL_MS,
    readRef: async () => shaB,
    wake: (_r, _roles, inMs) => { wakes2.push(String(inMs)); return ""; },
  });
  assert.equal(wakes2.length, 1, "a different repo's record does not suppress the wake");
});

test("disabled ci, no workflow file, no ref — all write no wake and do not throw", async () => {
  const repo = githubFixture(false);
  const sha = sh(repo, "git", "rev-parse", "HEAD");
  const wakes: string[] = [];
  const wakeFn = (_r: string, _roles: string[], inMs?: number) => { wakes.push(String(inMs)); return ""; };
  let config = defaultConfig() as TumwaterConfig;
  config.roles!.ci = { enabled: true, remote: false };
  await pollRemoteCiRef(repo, config, { polledAt: 0 }, { now: NOW, readRef: async () => sha, wake: wakeFn });
  config = defaultConfig() as TumwaterConfig;
  config.roles!.ci = { enabled: false };
  await pollRemoteCiRef(repo, config, { polledAt: 0 }, { now: NOW, readRef: async () => sha, wake: wakeFn });
  // no workflow file (roles.ci.remote true, remote still GitHub):
  const config2 = defaultConfig() as TumwaterConfig;
  await pollRemoteCiRef(repo, config2, { polledAt: 0 }, { now: NOW, readRef: async () => sha, wake: wakeFn });
  // no ref:
  const repo2 = githubFixture();
  await pollRemoteCiRef(repo2, config2, { polledAt: 0 }, { now: NOW, readRef: async () => null, wake: wakeFn });
  assert.equal(wakes.length, 0);
});

test("two calls 59_999 ms apart read the ref once; a third at 60_000 ms reads it again", async () => {
  const repo = githubFixture();
  const sha = sh(repo, "git", "rev-parse", "HEAD");
  let reads = 0;
  const readRef = async () => { reads++; return sha; };
  const state: RemoteCiRefWatch = { polledAt: 0 };
  await pollRemoteCiRef(repo, defaultConfig() as TumwaterConfig, state, { now: NOW, readRef });
  await pollRemoteCiRef(repo, defaultConfig() as TumwaterConfig, state, { now: NOW + 59_999, readRef });
  assert.equal(reads, 1, "the second call is throttled");
  await pollRemoteCiRef(repo, defaultConfig() as TumwaterConfig, state, { now: NOW + 60_000, readRef });
  assert.equal(reads, 2, "the third call reads again");
});
