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

The steward's measure of the codebase, taken from main's tip by `npm run budgets`
(scripts/budgets.mjs) when touched.

- **Code size**: 592 src / ~152,308 lines; 987 test / ~305,151 lines.
- **Module-size ceiling**: 40 src files exceed 600 lines, 16 exceed 700, 6 exceed 800; the
  largest is src/cli/cli-help-text.ts at 1324. Hold it by extracting named helpers, not by
  shrinking files: a large file with small functions is fine.
- **Dependencies**: 0 runtime, 5 dev (typescript + its `typescript-native` alias, eslint,
  typescript-eslint, @types/node). The Paseo plugin under `paseo-plugin/` is its own package
  (`tumwater-paseo`, plans/paseo-plugin.md): its dev dependencies — the Paseo plugin SDK and the
  libraries Paseo supplies at runtime — install only there and are outside these counts, and it
  ships with no runtime dependency (user decision, 2026-12-07).
- **Per-function complexity**: 289 split-large-function plans have landed; the heading rule
  (`## Done` `### ` headings containing "is split into") reads 290 because the Budgets
  measurement plan's own heading quotes the count's grep command — not a split. Plan a split
  only when a named function is genuinely large and a name answers a reader's question better —
  never for a complexity-N number alone, and never re-split an already-small function to chase
  a line count.

_Last measured 2026-12-23 by the steward role from main's tip 26236a90e, via `npm run
budgets` (scripts/budgets.mjs, whose offline test pins every figure from a fixture's
inputs); the steward cross-checked the file counts, band counts, and largest file by
hand. 107 commits since 8295933a: src held 592 files and grew ~151,268→~152,308 lines;
test grew 981→987 files (~301,149→~305,151 lines), adding budgets-script,
cli-backlog-expect-title, cli-wake-expect-id, merge-backlog-repairs, seen-title-guard,
and tool-call-guard tests; the >600 band moved 37→40 (acp-commands.ts at 706,
prompt-commands.ts at 619, inbox.ts at 603 crossed it; none left), >700 moved 15→16
(acp-commands.ts), >800 held 6 with identical members, and cli-help-text.ts grew
1228→1324; dependencies held (0 runtime, 5 dev; plugin 0 runtime, 7 dev); the
split-heading count reads 290 — the new heading is the Budgets measurement plan itself,
not a split, so the family is still 289._
