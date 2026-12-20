import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "./fixtures/repo-fixtures.js";

/** The opencode backend's synchronous spawns (the root-commit probe behind opencodeSpillDir,
 * the session export, the version probe) carry a timeout whose kill signal must be SIGKILL:
 * spawnSync blocks the caller's whole process, so a child that traps or misses the default
 * SIGTERM survives the timeout and the block waits it out forever — a wedged `opencode session
 * export` would hang the role runner, and a wedged `git` the spill-dir read. The parent bound
 * here stands in for the harness: when the code under test hangs, the parent's own SIGKILL
 * timeout is what ends the run, and the status assertion is how the test fails. */
test("opencodeSpillDir's git probe is SIGKILL-bounded: a wedged git cannot hang the caller", () => {
  const dir = tmpdir("spill-sigkill-");
  // The wedge ignores SIGTERM and outlives every bound in play, so only a SIGKILL kill ends it.
  // Trap it in the shell, not a node process: node can still be starting when the parent bound
  // fires, so it would die from the default SIGTERM before it installed its own handler.
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin, { recursive: true });
  const fakeGit = path.join(bin, "git");
  fs.writeFileSync(fakeGit, "#!/bin/sh\ntrap '' TERM\nsleep 12\n");
  fs.chmodSync(fakeGit, 0o755);

  // The suite runs compiled from dist/test, so the module under test sits beside the fixtures.
  const backendJs = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "src",
    "agent",
    "opencode",
    "opencode-backend.js",
  );
  const script = `
    import { opencodeSpillDir } from ${JSON.stringify(pathToFileURL(backendJs).href)};
    process.env.PATH = ${JSON.stringify(bin)} + ":" + process.env.PATH;
    process.stdout.write(JSON.stringify(opencodeSpillDir(${JSON.stringify(dir)})));
  `;
  // The probe's own bound is 5 s; the parent's 10 s is slack for the child's startup and the
  // SIGKILL delivery, and well under the wedge's 12 s life — a hang shows up as the parent's
  // kill (status null), never as a slow success the wedge's own exit could mask.
  const started = Date.now();
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    encoding: "utf8",
    timeout: 10_000,
    killSignal: "SIGKILL",
  });
  const elapsed = Date.now() - started;
  assert.equal(
    child.error,
    undefined,
    `the child could not run at all: ${child.error?.message ?? child.error}`,
  );
  assert.equal(
    child.status,
    0,
    `the child must finish inside the bound, but it hung on the wedged git and was killed ` +
      `after ${elapsed} ms (signal ${child.signal}) — the probe's timeout is not SIGKILL-bounded`,
  );
  assert.ok(elapsed < 9_000, `the child took ${elapsed} ms; the 5 s probe bound must end it sooner`); // timing-bound-ok: boundedness contract — the 5 s probe bound plus kill margin
  // The safe fallback: no root commit read means no spill dir, and the callers skip spill work.
  assert.equal(child.stdout.trim(), '""', `opencodeSpillDir must fall back to the empty string`);
});
