# Principles

What a senior engineer on this team always does. Only the director and steward roles edit this
file; phrase each principle positively.

- Use node built-ins only at runtime; the dev-time TypeScript toolchain is the one exception, by
  user decision. Any new dependency needs a user decision recorded in Budgets.
- Run tests offline against a fake pi shim on PATH; never call a real model from a test.
- Leave every git operation to the harness: it owns commit/rebase/merge, and loop prompts forbid
  pi any state-changing git command.
- Ship one opinionated default before adding a knob.
- Make one small, complete, correct change per run. Focused means one theme, not one site: a fix
  applied everywhere it holds is one change. Return an entry a work role reports too large to
  the plan role to refine and split, not to the operator.
- Let the latest instruction win: a newer user request supersedes older bugs, plans, and docs —
  update them in place.
- Surface refusals as decisions: show a refused entry as a **Question** when it is the operator's
  call, or self-heal it when the system can settle it. Raise a UI warning only for what the
  operator must act on, and name the step they can take; a gap the team closes itself (such as
  an old last scan from a stopped team) is not a warning.
- Build the team to be steered through the backlog: the operator, usually via their own agent,
  writes, sharpens, reorders, and retires PLANS.md and BUGS.md entries. Treat an operator-written
  entry as their intent — build or refine it, raise a **Question** when it looks wrong — and keep
  docs, prompts, and UI describing a steered, never hands-off, team.

## Budgets

The steward's measure of the codebase, taken from the repo with `wc -l` and `find` when touched.

- **Code size**: 581 src / ~148,950 lines; 859 test / ~273,200 lines.
- **Module-size ceiling**: 36 src files exceed 600 lines, 14 exceed 700, 6 exceed 800; the
  largest is src/cli/cli-help-text.ts at 1230. Hold it by extracting named helpers, not by
  shrinking files: a large file with small functions is fine.
- **Dependencies**: 0 runtime, 5 dev (typescript + its `typescript-native` alias, eslint,
  typescript-eslint, @types/node). The Paseo plugin under `paseo-plugin/` is its own package
  (`tumwater-paseo`, plans/paseo-plugin.md): its dev dependencies — the Paseo plugin SDK and the
  libraries Paseo supplies at runtime — install only there and are outside these counts, and it
  ships with no runtime dependency (user decision, 2026-12-07).
- **Per-function complexity**: 289 split-large-function plans have landed (`## Done` `### `
  headings containing "is split into"). Plan a split only when a named function is genuinely
  large and a name answers a reader's question better — never for a complexity-N number alone,
  and never re-split an already-small function to chase a line count.

_Last measured 2026-12-16 by the steward role from main's tip 122005548 (code size,
module-size ceiling, split count, and dependencies from package.json and
paseo-plugin/package.json). 87 commits since 4a38856f: src held at 581 files
(~147,700→~148,950 lines; added merge-readded-archives.ts and self-check-reverts.ts,
deleted merge-post-review-drain.ts and merge-post-review-fix.ts), while test grew
848→859 files (~268,900→~273,200 lines) — the dashboard payload-to-render and
review-as-run wave, adding the four gui-client payload seam tests plus the
archive-heading-duplicates, help-brace-list-readers, merge-readded-archives,
self-check-reverts and backlog-write-checks tests and two fixture helpers; >600 rose
32→36, >700 12→14 (merge-drain.ts 809 and orchestrator-poll.ts 711 crossed) and
>800 5→6 as cli-help-text.ts grew 1146→1230, and split count (289) and dependencies
(0 runtime, 5 dev; plugin 0 runtime, 7 dev) held._
