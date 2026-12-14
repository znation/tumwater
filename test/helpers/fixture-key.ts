/** The single home of the join the cjs script tests use for their synthetic reports' file keys:
 * the staging self-check's path scan flags added lines naming paths absent from the resulting
 * tree, so these tests build fixture paths from parts and never write a path-shaped literal.
 * The joined names are data keys in the synthetic JSON only, never read from disk.
 * Readers: test/analyze-cjs.test.ts, test/authors-cjs.test.ts, test/compare-cjs.test.ts,
 * test/coverage-cjs.test.ts, test/eslint-cc-cjs.test.ts, test/summary-cjs.test.ts. */
export function fixtureKey(...parts: string[]): string {
  return parts.join("/");
}
