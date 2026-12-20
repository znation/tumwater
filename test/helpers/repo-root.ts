import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

/** The tests' single home for "find the repo root from this test file" and "read a file under a
 * root": the suite runs both from test/ (node --test on the source) and from dist/test/ (the
 * compiled runner), so walk up from `from` to the directory that has package.json and src/.
 * Throws if there is none. */
export function repoRoot(from: string): string {
  let dir = from;
  for (;;) {
    if (fs.existsSync(path.join(dir, "package.json")) && fs.existsSync(path.join(dir, "src"))) return dir;
    const parent = path.dirname(dir);
    assert.notEqual(parent, dir, `no repo root above ${from}`);
    dir = parent;
  }
}

/** The text of the file at `root`/`rel`, read as UTF-8 — the tests' single home for the
 * readFileSync(path.join(root, rel), "utf8") idiom the doc-pin tests use to anchor a doc claim
 * to source text, where `root` is the repo root (or the src/ directory).
 * Readers: test/docs-cli-control-actions.test.ts, test/docs-cli-control-holds.test.ts,
 * test/docs-cli-history-listing.test.ts, test/docs-cli-history-trail.test.ts,
 * test/docs-cli-issues.test.ts,
 * test/docs-cli-logs-backlog.test.ts,
 * test/docs-cli-questions.test.ts, test/docs-cli-reviews-quarantine.test.ts,
 * test/docs-cli-role-reference.test.ts,
 * test/docs-cli-salvage.test.ts, test/docs-cli-salvage-mutate.test.ts,
 * test/docs-cli-status.test.ts,
 * test/docs-config-maintenance-mode-row.test.ts, test/docs-feature-doctor.test.ts,
 * test/docs-how-it-works-backlog-files.test.ts, test/docs-how-it-works-prompts.test.ts,
 * test/gitignore-runtime-state.test.ts, test/glossary-table-sync.test.ts,
 * test/live-archive-duplicates.test.ts, test/live-planned-duplicates.test.ts,
 * test/role-guidance.test.ts, test/stray-placeholders.test.ts. */
export function fileUnder(root: string, rel: string): string {
  return fs.readFileSync(path.join(root, rel), "utf8");
}
