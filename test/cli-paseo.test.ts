/** test/cli-paseo.test.ts — the CLI surface of `tumwater paseo status` and `… control`:
 * stdout is exactly one JSON value, the handshake with no `--cwd`, one row per `--cwd` in
 * order, and exit code 2 with the contract error document for a missing or unsupported
 * `--contract`. The `paseo` command is not in the harness's in-process allowlist, so these
 * spawn the built CLI like every other spawn-path test. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { cli } from "./helpers/cli-harness.js";
import { tmpdir, initializedRepo } from "./fixtures/repo-fixtures.js";
import { pausedPath } from "../src/paths.js";

test("status answers exactly one JSON value: the handshake with no --cwd", async () => {
  const res = await cli(tmpdir("paseo-handshake-"), "paseo", "status", "--contract", "1");
  assert.equal(res.code, 0);
  const value = JSON.parse(res.stdout);
  assert.equal(value.contract, 1);
  assert.equal(typeof value.tumwaterVersion, "string");
  assert.deepEqual(value.checkouts, []);
});

test("several --cwd give one row each in order", async () => {
  const repos = [await initializedRepo(), await initializedRepo()];
  const res = await cli(
    tmpdir("paseo-cwds-"),
    "paseo",
    "status",
    "--contract",
    "1",
    "--cwd",
    repos[0]!,
    "--cwd",
    repos[1]!,
  );
  assert.equal(res.code, 0);
  const value = JSON.parse(res.stdout);
  assert.equal(value.checkouts.length, 2);
  assert.equal(fs.realpathSync(value.checkouts[0].toplevel), fs.realpathSync(repos[0]!));
  assert.equal(fs.realpathSync(value.checkouts[1].toplevel), fs.realpathSync(repos[1]!));
});

test("a directory with no git answers state none", async () => {
  // A plain temp dir has no git toplevel: `none`. A git checkout without tumwater.json
  // answers `uninitialized` (paseo-status.test.ts pins that).
  const plain = tmpdir("paseo-none-cli-");
  const res = await cli(plain, "paseo", "status", "--contract", "1", "--cwd", plain);
  assert.equal(res.code, 0);
  const value = JSON.parse(res.stdout);
  assert.equal(value.checkouts[0].state, "none");
});

test("--contract 2 exits 2 with the contract error document", async () => {
  const res = await cli(tmpdir("paseo-bad-"), "paseo", "status", "--contract", "2");
  assert.equal(res.code, 2);
  const value = JSON.parse(res.stdout);
  assert.equal(value.error, "contract");
  assert.equal(value.asked, 2);
  assert.deepEqual(value.supported, [1]);
  assert.equal(typeof value.tumwaterVersion, "string");
});

test("a missing --contract exits 2 with asked null", async () => {
  const res = await cli(tmpdir("paseo-missing-"), "paseo", "status");
  assert.equal(res.code, 2);
  const value = JSON.parse(res.stdout);
  assert.equal(value.error, "contract");
  assert.equal(value.asked, null);
  assert.deepEqual(value.supported, [1]);
});

test("a non-decimal --contract (0x1, 1e0, padded) exits 2 with asked null, never coerced to 1", async () => {
  for (const raw of ["0x1", "1e0", " 1", "+1"]) {
    const res = await cli(tmpdir("paseo-raw-"), "paseo", "status", "--contract", raw);
    assert.equal(res.code, 2, `--contract ${JSON.stringify(raw)} should exit 2`);
    const value = JSON.parse(res.stdout);
    assert.equal(value.error, "contract", `--contract ${JSON.stringify(raw)}`);
    assert.equal(value.asked, null, `--contract ${JSON.stringify(raw)} names no integer`);
  }
});

test("control prints exactly one JSON value and writes the paused marker", async () => {
  const root = await initializedRepo();
  const res = await cli(
    tmpdir("paseo-control-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    root,
    "--action",
    "pause",
  );
  assert.equal(res.code, 0);
  const value = JSON.parse(res.stdout);
  assert.equal(value.contract, 1);
  assert.equal(value.ok, true);
  assert.equal(typeof value.message, "string");
  assert.ok(fs.existsSync(pausedPath(root)));
});

test("a missing or bad --action exits 2 with the usage error document", async () => {
  const root = await initializedRepo();
  const missing = await cli(tmpdir("paseo-ctl-noaction-"), "paseo", "control", "--contract", "1", "--cwd", root);
  assert.equal(missing.code, 2);
  const missingValue = JSON.parse(missing.stdout);
  assert.equal(missingValue.contract, 1);
  assert.equal(missingValue.error, "usage");
  assert.equal(typeof missingValue.message, "string");
  const bad = await cli(
    tmpdir("paseo-ctl-badaction-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    root,
    "--action",
    "destroy",
  );
  assert.equal(bad.code, 2);
  assert.equal(JSON.parse(bad.stdout).error, "usage");
});

test("control --contract 2 exits 2 with the contract error document", async () => {
  const root = await initializedRepo();
  const res = await cli(
    tmpdir("paseo-ctl-contract-"),
    "paseo",
    "control",
    "--contract",
    "2",
    "--cwd",
    root,
    "--action",
    "pause",
  );
  assert.equal(res.code, 2);
  const value = JSON.parse(res.stdout);
  assert.equal(value.error, "contract");
  assert.equal(value.asked, 2);
  assert.deepEqual(value.supported, [1]);
});

test("answer without its --question/--decision pair exits 2 with a usage error", async () => {
  const root = await initializedRepo();
  const res = await cli(
    tmpdir("paseo-ctl-answer-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    root,
    "--action",
    "answer",
  );
  assert.equal(res.code, 2);
  assert.equal(JSON.parse(res.stdout).error, "usage");
});
