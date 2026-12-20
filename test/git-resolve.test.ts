import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { resolvedGitBin, gitTry, resetResolvedGit } from "../src/git/git-run.js";
import { loggingGit, tmpdir } from "./fixtures/repo-fixtures.js";
import { withWedgedXcrun, xcrunProbeUnsupported } from "./helpers/wedged-xcrun.js";

/** The one-time macOS `xcrun --find git` probe runs through a synchronous spawnSync, so a
 * wedged xcrun blocks the whole event loop — no timer or watchdog can run. This pins the
 * bound: a fake xcrun that never answers is abandoned at `timeoutMs` and the harness falls
 * back to spawning `git` by name. Before the fix the call waited out the fake and returned
 * after it exited on its own, so the elapsed-time assertion failed. */
test(
  "a wedged xcrun cannot freeze git resolution: the probe is bounded and git falls back to its PATH name",
  { skip: xcrunProbeUnsupported },
  () => {
    withWedgedXcrun("tw-xcrun-", () => {
      const started = Date.now();
      const resolved = resolvedGitBin(300);
      const elapsed = Date.now() - started;
      assert.equal(resolved, "git", "an unanswered probe falls back to spawning git by name");
      assert.ok(
        elapsed < 10_000, // timing-bound-ok: boundedness contract — the 300 ms probe bound
        `resolution took ${elapsed}ms; the probe was not bounded`,
      );
    });
  },
);

/** The resolve-once cache in git-run.ts is keyed to the PATH at first resolution: a binary
 * cached under the original PATH (here the xcrun-resolved absolute real git) bypasses any fake
 * a later test installs, so `loggingGit`'s log stays empty. This is the stage-check.test.ts
 * full-file red (BUGS.md 2026-12-06): the fake prepended mid-file was silently skipped because
 * an earlier test had warmed the cache. The fixture resets the cache both directions; this
 * test pins that. */
test("loggingGit intercepts the harness's git even when the resolved-git cache is warm", async () => {
  // Warm the cache under the original PATH so it holds an absolute binary (this host: the
  // xcrun-resolved real git) — the state a prior test in the same file leaves it in.
  resetResolvedGit();
  resolvedGitBin();
  const logFile = path.join(tmpdir("tw-gitlog-"), "git.log");
  const restore = loggingGit(logFile);
  try {
    await gitTry(process.cwd(), "rev-parse", "--git-dir");
  } finally {
    restore();
  }
  const log = fs.readFileSync(logFile, "utf8");
  assert.match(log, /rev-parse --git-dir/, `the fake git logged nothing:\n${log}`);
});
