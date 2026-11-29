# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

### `tumwater history --role <base>` and `tumwater-team runs --role <base>` keep the base role's
    instances' runs too, like `logs`, `status` and `reviews --role` (planned 2026-11-29 by the plan role)

**Goal.** A base role id in a `--role` scope takes its instances everywhere else: `status
--role feature` and `reviews --role feature` keep `feature-2` through `roleInScope`
(src/roles/runner-ids.ts), `logs --role feature` does the same, and `report --role` folds
instances into their base. `history --role feature` does not. `runRows` (src/history/history-data.ts)
filters through `scopedEvents`, which keeps an event only when `wanted.has(e.source)`, so a
team running `feature` with `instances: 2` shows only `feature`'s own runs and silently drops
every `feature-2` run. `tumwater-team runs --role feature` (src/team-cli.ts `cmdRuns`) has the same
gap through the same `readRunRows`. The per-runner callers must stay exact: the dashboard role
drawer's recent runs (`/api/history?n=8&role=<runner>`, src/ui/gui/gui-client-drawer.ts),
`history <role> --last` (src/history/run-detail.ts) and `revert <role> --last`
(src/cli/cli-revert-command.ts) each name one runner.

**Approach.**
- src/history/history-data.ts: extend `RoleScope` with an opt-in object form
  `{ withInstances: readonly string[] }`. Replace `roleWantSet`'s Set with a source predicate.
  A string or array scope still matches the exact id. The object form matches through
  `roleInScope(source, withInstances)`, which accepts the id or its `baseRoleOf`.
  `scopedEvents` and `runRowEvidence` take that predicate, so the row scan and the merge-join
  read keep one rule. `readRunRows`'s window-memo key must tell the forms apart: prefix the
  object form, e.g. `+feature`, so it never shares a memo slot with the exact `feature` scope.
  `readRunRowsSince` and `runRows` accept the widened type unchanged.
- src/history/history.ts: wrap each `parseRoleListScope(root, …)` result that feeds
  `readRunRows`, `readRunRowsSince` or the follow's `runRows(buffer, 1, role)` as
  `role === null ? null : { withInstances: role }`. That covers the `-f` seed, the `--since`
  window, the count shape and the live follow, and `--summary`/`--json` read the same rows.
  Keep the empty-match prose naming the typed ids.
- src/team-cli.ts `cmdRuns`: pass `{ withInstances: [role] }`. Its `runnerIds` validation
  already accepts both base and instance ids.
- Leave every other caller passing its exact string: src/gui/gui-history-endpoints.ts, run-detail.ts,
  cli-revert-command.ts, cli-completion.ts and cli-start.ts. The dashboard History view's
  role picker lists each runner separately, so it needs no expansion.
- Help and docs: the history stanza's "--role takes a comma list, keeping the rows of any listed
  role" in src/cli/cli-help-text.ts gains ", a base role id taking its instances too". So do
  docs/cli.md's "Watch run history" row and the `runs` usage line in src/team-cli.ts
  (`USAGE` and the header comment).

**Files.** src/history/history-data.ts, src/history/history.ts, src/team-cli.ts,
src/cli/cli-help-text.ts, docs/cli.md, test/cli-history-filtering.test.ts (or
test/cli-history-model.test.ts, which holds the --role list cases), test/team-cli.test.ts,
test/history-data.test.ts.

**Acceptance criteria.**
- Use an event log holding completed runs from `feature` (run 1), `feature-2` (run 1) and `clean`
  (run 1), with `roles.feature.instances: 2` in tumwater.json. `tumwater history --role feature
  --json` lists both the `feature` row and the `feature-2` row, newest first, and no `clean` row.
  `tumwater history --role feature-2 --json` lists only the `feature-2` row.
- `tumwater history --role feature --since 1h` and `tumwater history --role feature --summary`
  over the same log both count the `feature-2` run.
- Over the same log, `tumwater-team runs --role feature` prints one line each for `feature #1`
  and `feature-2 #1`. `tumwater-team runs --role feature-2` prints only the `feature-2` line.
- `GET /api/history?n=8&role=feature` still answers only the `feature` row. The dashboard
  drawer's per-runner history is unchanged.
- `runRows(events, 10, "feature")` still returns only `feature`'s rows.
  `runRows(events, 10, { withInstances: ["feature"] })` returns `feature`'s and `feature-2`'s
  (test/history-data.test.ts).
- `tumwater help history` prints the base-id clause.

### `tumwater diff --overlaps --role <base>` and `tumwater prompt --list --role <base>` keep the
    base role's instances too, matching `logs`, `reviews` and `status` (planned 2026-11-29 by the plan role)

**Goal.** A base role id in a `--role` scope means "this role and its instances" for
`logs --role` (cli-log-commands.ts), `reviews --role` (cli-review-commands.ts) and
`status --role` (status-data.ts). All three use `roleInScope` (src/roles/runner-ids.ts). Its doc
comment calls it the one home for that rule. Two read filters still match ids exactly:

- `scopeChangeOverlaps` (src/change/change-data.ts) keeps an overlap only when
  `roles.includes(r)` for one of its holders. Holders are runner ids from
  `knownRoleIdsCached`, so `diff --overlaps --role feature` drops a file that only `feature-2`
  shares with `docs`.
- `promptListFrame` and the `--json` arm of `runPromptList` (src/inbox/prompt-commands.ts)
  filter rows with `listRoles.includes(row.role)`. Every runner has its own inbox, so
  `prompt --list --role feature` hides `feature-2`'s queued messages.

Same rule as the `history --role <base>` entry above, applied to these two filters. They are
independent: either can land first.

**Approach.**
- `scopeChangeOverlaps`: keep an overlap when `o.roles.some((r) => roleInScope(r, roles))`. Each
  kept entry still names every holder.
- `prompt-commands.ts`: one local helper, `scopedListRows(rows, listRoles)`, that filters with
  `roleInScope(row.role, listRoles)`. Use it in both `--list` paths so they cannot drift.
  Sections and each section's numbering stay per runner, so `--cancel <n> --role feature-2`
  still addresses what the list printed under `feature-2`. Keep the empty-inbox wording as it is.
- Leave `--cancel/--edit/--top/--bottom/--show --role <id>` exact. They address one inbox.
- Add "(a base role id takes its instances too)" to the `diff --overlaps` and `prompt --list`
  `--role` prose in src/cli/cli-help-text.ts and their rows in docs/cli.md. Use the wording the
  `status` row already uses.

**Files.** src/change/change-data.ts, src/inbox/prompt-commands.ts, src/cli/cli-help-text.ts,
docs/cli.md, test/change-render.test.ts, plus the prompt `--list` CLI test file (find it with
`grep -ln '"--list"' test/*.ts`).

**Acceptance criteria.**
- Overlaps `[{a.md: [feature-2, docs]}, {b.md: [clean, bugfix]}]` scoped to `["feature"]` keep
  only `a.md`, still naming both holders. Scoped to `["feature-2"]` they keep `a.md`. Scoped to
  `["docs"]` they keep `a.md` and not `b.md` (test/change-render.test.ts). The existing
  `scopeChangeOverlaps` test still passes.
- With one message queued for `feature` and one for `feature-2` (a config with
  `roles.feature.instances: 2`), `tumwater prompt --list --role feature` prints both sections,
  each numbered from 1. `--role feature-2` prints only the `feature-2` section. `--json --role
  feature` returns both rows.
- `tumwater prompt --cancel 1 --role feature` still removes only `feature`'s message.
- `tumwater help diff` and `tumwater help prompt` print the base-id clause.

## Done
