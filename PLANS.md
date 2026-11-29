# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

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
