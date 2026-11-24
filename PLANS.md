# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### `tumwater prompt --edit <n> --at <duration>` re-defers a queued prompt in place, and `--at now`
  delivers it at once, instead of making the operator cancel and re-queue it (planned 2026-11-23 by
  the plan role; independent of every other entry — no `## Planned` entry or unmerged change takes
  these files, and it adds no clause to a surface the post-review plans edit; touches
  src/cli/cli-command-args.ts src/inbox/inbox-edit.ts src/inbox/prompt-commands.ts
  src/cli/cli-help-text.ts docs/cli.md test/cli-command-args.test.ts test/prompt-commands.test.ts
  test/inbox-edit.test.ts test/help.test.ts)

**Goal.** `--at <duration>` is the only way to defer a prompt, and `assertPromptQueueOnlyFlags`
(src/cli/cli-command-args.ts) refuses it beside every queue verb: `refuseQueueOnlyFlag("--at",
scan.atFlag >= 0)` fires for `--edit` unconditionally, while `--file` and `--attach` there are
exempted with `&& scan.editFlag < 0`. So an operator who queued `--at 2h` and changes their mind
must `--cancel <n>` and re-enqueue: the re-queued prompt lands at the **back** of its role's queue
with a fresh enqueue stamp, and its `--attach` images must be re-read. `prompt --edit` already
carries the marker over unchanged — `editPromptAtFile` writes
`(deferral !== null ? notBeforeMarker(deferral) : "") + composed` after `const deferral =
notBeforeMs(oldFileText)` (src/inbox/inbox-edit.ts) — so the writer is one argument away from
*replacing* it. `grep -rn "re-defer\|redefer\|edit --at" PLANS-DONE.md BUGS-FIXED.md PLANS.md`
finds no entry that plans or shipped this; the two `--at`-in-edit assertions that exist
(test/cli-command-args.test.ts, `parsePromptArgs --edit refuses the sibling modes and --at` and
the `--edit … --file … --at` case) pin today's `--at only queues a prompt` refusal.

**Approach (one rule: `--at` on an edit replaces the deferral; `--at now` removes it).**

- src/cli/cli-command-args.ts:
  - `assertPromptQueueOnlyFlags`: `--at` moves to the `--file`/`--attach` shape,
    `refuseQueueOnlyFlag("--at", scan.atFlag >= 0 && scan.editFlag < 0)`, and the helper's doc
    comment's "`--file` and `--at` have nothing to mean in the read-only and destructive modes"
    sentence names `--edit` as the mode that accepts all three. `--list`, `--show`, `--cancel` and
    `--top` still refuse `--at` with the same wording.
  - `parsePromptDeferral`: accept the sentinel `now` before `parseDurationFlag` — when
    `args[atFlag + 1] === "now"` set `atDelayMs = 0`, else today's
    `parseDurationFlag("--at", …)` + `failOverDurationCap("--at", atDelayMs, PAUSE_FOR_MAX_MS)`.
    `0` means "deliver at once". Its doc comment's "an edit keeps the target prompt's existing
    deferral … so a --at alongside it has nothing to mean" is replaced by the new rule. A bare
    `--at` still fails `--at needs a value` and a bad value `--at needs a duration like 45s, 90m,
    1h30m, or 2d`; `now` bypasses both because it is checked before the parse.
  - `PromptArgs`: the `edit` member gains `atDelayMs: number | null` (the `enqueue` member keeps
    its own). `editPromptArgs` claims the pair in all three of its token accounting sites — add
    `...f.atClaim` to the `--file` branch's `failStrayArg`, to the preceding-token `continue`
    condition, and to the typed-text `textTokens` skip loop — so `--at 5m` never becomes
    replacement text and a token outside a claimed pair is still refused as
    `unexpected argument … — with --edit the replacement text comes after the position`.
- src/inbox/inbox-edit.ts: add `export type PromptDeferralEdit = { mode: "keep" } | { mode: "deliver" } | { mode: "defer"; atMs: number }`
  and a trailing optional parameter `deferral?: PromptDeferralEdit` (default `{ mode: "keep" }`) to
  `editPromptAtFile`, `editRolePrompt`, `editQueuedFile` and `editListedPrompt`. In
  `editPromptAtFile` the carried value becomes
  `const carried = deferral === undefined || deferral.mode === "keep" ? notBeforeMs(oldFileText) : deferral.mode === "deliver" ? null : deferral.atMs;`
  feeding the existing `(carried !== null ? notBeforeMarker(carried) : "") + composed` write, so
  the marker stays the writer's own shape and the image-reference and cap logic are untouched.
  `src/gui/gui-prompt-commands.ts`'s `/api/prompt-edit` handler keeps its five-argument
  `editQueuedFile` call, so the dashboard's edit keeps carrying the deferral over unchanged.
- src/inbox/prompt-commands.ts: `runPromptEdit`, `editTypedQueuedPrompt` and `editBareQueuedPrompt`
  take the parsed `atDelayMs: number | null`, map it to the writer's choice
  (`null` → `keep`, `0` → `deliver`, `> 0` → `{ mode: "defer", atMs: Date.now() + atDelayMs }` —
  the same `Date.now() + atDelayMs` `runPromptSubmit` uses), and pass it to `editQueuedFile`,
  `editRolePrompt` and `editListedPrompt`. In `editBareQueuedPrompt` the unchanged-buffer no-op
  guard becomes `after.trim() === body.trim() && images === undefined && atDelayMs === null`, so
  bare `--edit <n> --at 2h` opens the editor and a saved buffer that only re-defers still writes.
  `runPromptSubmit` treats a `0` delay as no deferral (`dueMs` stays `undefined`), so enqueue
  `--at now` queues deliverable and prints today's plain `added to … inbox` line.
- The reply, so the operator sees the new time: `sayPromptOutcome` gains an optional trailing
  `notBefore?: number | null` (the epoch ms the prompt will deliver at, or `null` for cleared).
  When present, the prose line appends ` — delivers in ${durationLabel(atDelayMs)}` for a set
  deferral or ` — delivers now` for a cleared one after the `edited: <preview>` text, and `--json`
  adds `notBefore` (the epoch ms, or `null`) to the same `{ position, role, status, preview }`
  object. Absent the argument, the cancel/top/deferral-less-edit replies stay byte-identical, and
  the `gone` and `noChange` branches print nothing extra.
- Docs and help, same commit: the three `tumwater prompt --edit …` stanzas in
  src/cli/cli-help-text.ts add `[--at <duration>]` to the usage line and one prose clause naming
  the replacement rule, the `now` sentinel and the 90d cap;
  docs/cli.md's `Steer the project` row — the one long table row carrying the whole
  `tumwater prompt --edit …` description, beside its existing `capped at 90d` for `--at` — gains
  the matching clause (the `cli-doc` cap scan searches the whole row, so the bound need not be
  repeated).

**Files touched:** src/cli/cli-command-args.ts, src/inbox/inbox-edit.ts, src/inbox/prompt-commands.ts,
src/cli/cli-help-text.ts, docs/cli.md, test/cli-command-args.test.ts, test/prompt-commands.test.ts,
test/inbox-edit.test.ts, test/help.test.ts.

**Acceptance criteria.**

- `parsePromptArgs(["--edit", "1", "new text", "--at", "5m"])` returns
  `{ mode: "edit", role: null, position: 1, text: "new text", attachPaths: [], atDelayMs: 300000, json: false }`
  — the `--at 5m` pair is claimed, never part of `text` — and
  `parsePromptArgs(["--edit", "1", "--at", "now"])` returns `atDelayMs: 0`. Every existing
  `deepEqual` on an edit-mode return in test/cli-command-args.test.ts gains `atDelayMs: null` and
  still passes; `--list`, `--cancel`, `--top` and `--show` with `--at 1h` still exit 1 with
  `--at only queues a prompt` (test/cli-prompt-strictness.test.ts's `--top` and `--show` loops
  unchanged).
- `tumwater prompt --edit 1 "new text" --at 2h` against a queue holding one prompt defers by two
  hours: `tumwater prompt --list --json` for that role reports the entry's `notBeforeMs` ≈ two
  hours ahead (a fresh value, not the one the entry carried), and the entry keeps the same
  position, the same queue-file name (hence the same enqueue stamp), and — when it carried an
  image — the same `[image attached: …]` line.
- stdout of that command matches `/^edited: new text — delivers in 2h$/` (the no-`--role` form
  prefixes `(role):` as today), and `--json` prints
  `{ position, role, status: "edited", preview, notBefore }` with `notBefore` the delivery time.
- An entry with a pending deferral edited with `--at now` comes back marker-free:
  `notBeforeMs(queue-file text)` is `null`, `--list` shows that row's `(queued <age> ago)` age
  suffix again instead of `(delivers in …)`, and a `--json` edit reply carries `notBefore: null`.
  With no `--at` at all, `test/prompt-commands.test.ts`'s "prompt --edit keeps a pending --at
  deferral: same countdown, not doubled or dropped" and test/inbox-edit.test.ts's
  "editRolePrompt carries a pending --at deferral over — same not-before time, new content, no
  doubled marker" pass unedited.
- Bare `tumwater prompt --edit 1 --at now` with an editor whose buffer is untouched writes the
  queue file marker-free and prints the `edited:` line, not `prompt 1 unchanged`; with a `--at`
  absent and an untouched buffer it still prints `prompt 1 unchanged` and writes nothing.
- `--at 91d` and `--at 0m` with `--edit` fail with today's messages (`--at is capped at 90d (got
  91d)` / `--at needs a duration like 45s, 90m, 1h30m, or 2d`), a bare `--at` fails `--at needs a
  value`, and in each case the queue file is byte-identical afterwards.
- `tumwater prompt --at now "text"` enqueues deliverable: `notBeforeMs` of the new file is `null`
  and stdout is today's `added to the director's inbox` (no `delivers in 0s`).
- `editQueuedFile(root, role, file, text)` and `editListedPrompt(root, scope, position, text)`
  called with four/five arguments behave exactly as today, so `/api/prompt-edit`'s response and
  test/gui-prompt-commands coverage gain no field.
- `tumwater help prompt` shows `[--at <duration>]` on each `--edit` form, and the `cli-doc`,
  `docs-commands`, `backlog-structure` and `stage` checks stay green with the docs/cli.md clause.

**Do not:** change `notBeforeMarker`/`notBeforeMs`/`stripNotBeforeMarker` or the marker's shape;
add an endpoint, dashboard control or `/api/prompt-edit` body field; let `--top` keep a deferral
that `--at` did not set; accept `--at` with `--list`, `--show`, `--cancel` or `--top`; add a
`--no-at`/`--clear` flag; print a `delivers in 0s` confirmation anywhere.

## Done
