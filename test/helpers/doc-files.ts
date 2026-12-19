/** The shipped-doc sets shared by the docs scan tests: one home for "which files a doc scan
 * covers", so no scan test re-derives the list or the legacy-banner exclusion. The repo root
 * comes from this module's location, as in doc-claims.ts. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./repo-root.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));

/** The banner the pre-2026-10-16 plain-terms rename legacy docs carry in their opening lines:
 * the content scans skip those files (their pre-rename terms would fail the scans), while the
 * structure and existence scans cover them. */
const LEGACY_BANNER = "> Written before the 2026-10-16 plain-terms rename";

/** The top-level docs/*.md files as repo-relative paths (the docs/code-metrics/ directory's
 * files are not top-level and stay out). */
function topLevelDocs(): string[] {
  return fs
    .readdirSync(path.join(ROOT, "docs"))
    .filter((f) => f.endsWith(".md"))
    .map((f) => `docs/${f}`);
}

/** The current docs the content scans check — README.md, DEVELOPMENT.md and every top-level
 * docs/*.md, minus the legacy files whose first five lines carry the pre-rename banner.
 * Readers: test/docs-links.test.ts, test/docs-commands.test.ts. */
export function docFiles(): string[] {
  return ["README.md", "DEVELOPMENT.md", ...topLevelDocs()].filter((rel) => {
    const head = fs.readFileSync(path.join(ROOT, rel), "utf8").split("\n").slice(0, 5).join("\n");
    return !head.includes(LEGACY_BANNER);
  });
}

/** Every shipped doc: README.md and every top-level docs/*.md — no DEVELOPMENT.md and no banner
 * filter, so the structure and existence scans cover the legacy files too.
 * Readers: test/docs-table-structure.test.ts, test/docs-model-fallback-retired.test.ts. */
export function shippedDocs(): string[] {
  return ["README.md", ...topLevelDocs()];
}
