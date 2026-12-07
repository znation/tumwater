/** Backlog markdown fixtures shared across the split test/backlog-write*.test.ts suites. */

/** A BUGS.md with one quarantine entry for `test`, its body ending with `notes`. Shared by the
 * bug-waits and main-watch-quarantine suites, which both park the same flake shape. */
export function bugsWith(test: string, notes: string): string {
  return (
    `# Bugs\n\n## Open\n\n### \`${test}\` failed, then passed on the same tree (quarantined by tumwater 2026-10-24)\n\n` +
    `The check failed on this test and then passed on a re-run of the same tree.\n\n` +
    `**Progress 2026-10-24 by bugfix:** not reproduced.\n\n${notes}\n\n` +
    `### Another bug (found by qa 2026-11-01)\n\nStill open.\n\n## Fixed\n`
  );
}

/** A hand-written BUGS.md with three body-carrying entries, so the cancel and edit halves can
 * compare bytes before and after a write rather than only the readers' titles. */
export function seededBugs(): string {
  return [
    "# Bugs",
    "",
    "## Open",
    "",
    "### first (reported by the user 2026-10-01)",
    "",
    "body one",
    "",
    "### second (reported by the user 2026-10-02)",
    "",
    "body two",
    "",
    "### third (reported by the user 2026-10-03)",
    "",
    "body three",
    "",
    "## Fixed",
    "",
    "_None yet._",
    "",
  ].join("\n");
}
