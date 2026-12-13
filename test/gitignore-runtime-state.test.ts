import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { repoRoot, fileUnder } from "./helpers/repo-root.js";

/** The repo root once tracked three runtime-state files no code reads or writes: the pi-shim
 * stub models.json, the feature-role note .note and the pre-migration notes dir .role-notes/
 * (BUGS.md 2026-12-13). The ignore entries keep the class out of version control for good: a
 * runtime rewrite of one — the pi shim writes models.json at the worktree root — can no longer
 * dirty the tree for the harness's next `git add -A` to sweep it back in. Dropping an entry
 * lets the class return with nothing to notice it, so this pin names each one. */
test("the repo .gitignore carries the runtime-state stray ignore entries", () => {
  const ignore = fileUnder(repoRoot(fileURLToPath(import.meta.url)), ".gitignore");
  const lines = ignore.split("\n");
  for (const pattern of ["models.json", ".note", ".role-notes/"]) {
    assert.ok(
      lines.includes(pattern),
      `.gitignore no longer carries the ignore entry ${pattern} — a runtime rewrite of the` +
        ` stray it covers would dirty the tree and a git add -A could re-commit it` +
        ` (BUGS.md 2026-12-13)`,
    );
  }
});
