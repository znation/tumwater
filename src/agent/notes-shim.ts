/** Installing the per-team `tumwater-notes` shim every backend's run finds on its PATH
 * (plans/notes-command.md "Reaching it from a run"): agent-spawn calls `ensureNotesShim(root)`
 * before building each invocation, and the backend prepends the returned dir to the run's
 * PATH (backendBaseEnv's `binDir`, src/process/run-marker.ts). The shim is a two-line `sh`
 * script that execs the compiled notes CLI, so a model's shell — pi's, Claude Code's or
 * OpenCode's — runs the same command on every backend.
 *
 * The `<dist>` in the exec path is the shared distDir (src/build/build-info.ts), derived from
 * this module's own location so a staged build (.tumwater/build/<sha>) points its shim at its
 * own copy rather than the installed package's. The script is written
 * atomically and made executable, only when its content differs, so a redeploy re-points it
 * without churning the file. */

import fs from "node:fs";
import path from "node:path";
import { distDir } from "../build/build-info.js";
import { readTextOrNull, writeTextAtomic } from "../files/files.js";
import { notesShimDir } from "../paths.js";
import { nodeFallbackExec, shellQuote } from "./write-guard.js";

/** The shim's file name — the command name every run sees on its PATH. */
export const NOTES_SHIM_NAME = "tumwater-notes";
/** The read-only team view's shim name (Team context, part 2/2) — beside the notes shim. */
export const TEAM_SHIM_NAME = "tumwater-team";

/** Write one shim under `dir` with `body` as its exec line, atomically and only when its content
 * differs, then mark it executable. The body is the script after its `#!/bin/sh` line. */
function writeShim(dir: string, name: string, body: string): void {
  const target = path.join(dir, name);
  const content = `#!/bin/sh\n${body}\n`;
  const needsWrite = readTextOrNull(target) !== content; // absent or unreadable — write it
  if (needsWrite) {
    writeTextAtomic(target, content);
  }
  fs.chmodSync(target, 0o755);
}

/** Install the `tumwater-notes` and `tumwater-team` shims under `<root>/.tumwater/bin` and return
 * that directory. Each shim is written atomically with mode 0755, only when its content differs
 * from what is already there (a redeploy that changes `<dist>` rewrites it). Never throws: a
 * failure to write is the caller's to absorb — agent-spawn logs one warning and runs without
 * the shims. */
export function ensureNotesShim(root: string, execPath: string = process.execPath): string {
  const dir = notesShimDir(root);
  // Prefer the recorded node binary, falling back to `node` on PATH when it is gone — a
  // Homebrew node upgrade under the running team deletes the old keg while the team keeps
  // running on it, so `process.execPath` names a file that no longer exists (BUGS.md
  // 2026-10-21). The `[ -x "$n" ]` check answers at run time, so a shim written long ago
  // still survives an upgrade, and the running orchestrator's repeated rewrites stop
  // restoring the broken path.
  writeShim(dir, NOTES_SHIM_NAME, `${nodeFallbackExec(execPath, path.join(distDir(), "src", "notes-cli.js"))} "$@"`);
  // The team view reads its root from TUMWATER_TEAM_ROOT, baked in here (shellQuote survives a
  // quote or a space in the root) so every backend's run gets the same value with no env plumbing.
  writeShim(
    dir,
    TEAM_SHIM_NAME,
    `export TUMWATER_TEAM_ROOT=${shellQuote(root)}\n${nodeFallbackExec(execPath, path.join(distDir(), "src", "team-cli.js"))} "$@"`,
  );
  return dir;
}
