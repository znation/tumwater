// Shared harness for the four opt-in smoke scripts (smoke:claude / :opencode / :codex /
// :paseo in package.json): the named-check idiom every one of them prints, the dotted
// version comparison two of them do, the `--version` probe three of them run, and the
// throwaway git repo three of them set up. Every
// script carried byte-identical copies of the parts it used; this is their single home. Not a
// test fixture: these scripts run by hand against the compiled build and the real CLIs, which
// is why nothing here imports from dist/ — only the node built-ins the skeleton needs.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** A throwaway repo for one smoke run: a fresh tmpdir `root` holding a `repo/` git repo,
 * with the cwd resolved through symlinks — the backend CLIs resolve symlinks in their cwd, and
 * claude's project slug must match the adapter's run.cwd. Returns `{ root, cwd }`; the caller
 * removes `root` with `fs.rmSync(root, { recursive: true, force: true })` when the run ends.
 * Used by smoke-claude, smoke-codex and smoke-opencode; smoke-paseo builds its repo through
 * the product's own `tumwater init` instead of `git init`, so it keeps its own skeleton. */
export function makeSmokeRepo(name) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `tw-smoke-${name}-`));
  const repo = path.join(root, "repo");
  fs.mkdirSync(repo);
  spawnSync("git", ["init", "-q"], { cwd: repo });
  return { root, cwd: fs.realpathSync(repo) };
}

/** A named check that aborts the run on failure, so the first FAIL is the last output. */
export class SmokeFailure extends Error {}

/** The named check every smoke script prints: PASS on a true `ok`, else FAIL — naming
 * `detail` when given — then a SmokeFailure, so the run ends at its first failed check. */
export function check(name, ok, detail = "") {
  if (ok) {
    console.log(`PASS ${name}`);
    return;
  }
  console.log(`FAIL ${name}${detail ? `: ${detail}` : ""}`);
  throw new SmokeFailure(name);
}

/** Probe a resolved CLI binary's version: spawn `<bin> --version` and capture the first
 * dotted-semver token in stdout (opencode prints a `v` prefix; the capture sits outside it,
 * so one regex serves all three). Returns `{ version, detail }`: `version` is undefined when
 * the spawn failed or printed no semver, and `detail` is the failure text a check should name
 * — the spawn error when there is one, else the version-less stdout. The caller keeps its own
 * gate (a floor comparison or a major-version match). Used by smoke-claude, smoke-codex and
 * smoke-opencode. */
export function probeCliVersion(bin) {
  const versionOut = spawnSync(bin, ["--version"], { encoding: "utf8", timeout: 30_000 });
  const version = /(\d+\.\d+\.\d+)/.exec(versionOut.stdout ?? "")?.[1];
  const detail = versionOut.error?.message ?? `version=${version ?? versionOut.stdout?.trim() ?? "<none>"}`;
  return { version, detail };
}

/** Compare dotted numeric versions; 2.1.295 vs 2.1.280 -> positive. */
export function compareVersions(a, b) {
  const pa = String(a).split(".").map((n) => Number.parseInt(n, 10));
  const pb = String(b).split(".").map((n) => Number.parseInt(n, 10));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}
