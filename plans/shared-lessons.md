# Shared lessons — a lesson one role learns reaches every role, and the steward keeps the stores lean

Planned 2026-12-15 · requested by user, after a review of "Principles of Loop Engineering"
(jonathannen.com, HN 50903585) · audited against main `d3c2b989d`. Shared design for the four
`Shared lessons N/4` entries in PLANS.md. It builds on
[typed-role-notes.md](typed-role-notes.md), which gave each role its lessons store.

## The problem

Each role keeps up to 12 lessons (2,048 bytes) in `.tumwater/state/notes/lessons/<role>.md`, and
they ride verbatim into that role's next prompt. Nobody else reads them. Measured on this repo's
live team on 2026-12-15:

- 25 stores hold 194 lessons; at least 8 stores are within 5 bytes of the 2,048-byte cap, so
  each new lesson pushes an older one out.
- The same lesson about this repo's own checks was learned separately, each time by failing a
  run:
  - the comment-width rule (code points, not bytes; a trailing `//` on a code line is exempt):
    6 stores (bugfix, bugfix-3, feature, feature-2, feature-3, improve);
  - a raw backtick in a template literal or `String.raw` region ends it (TS1005): 6 stores;
  - the vocabulary scan and its `// vocabulary-ok: <reason>` marker: 4 stores;
  - the `../../../node_modules/.bin` PATH prefix for checks in a worktree: 3 stores;
  - retired-names (scans identifiers in src and test, locals included): 2 stores;
  - final-newline: 2 stores.
- The policy scans that teach most of these print only their rule's title and the offender
  (src/build/policy-offenders.ts's `reportPolicyOffenders`), never how to fix it.
- A role writes its own lessons and reads them back: no second reader checks that a lesson is
  right, current, or a copy of another role's. Self-edits show (feature's L32 opens "L41:").

The article's point is that fixing an instruction pays on every later change, while fixing a
single failure pays once. Here the same instruction is relearned once per role and then
evicted.

## The decision

Roles keep writing only their own store. A lesson becomes shared by promotion, never by the
role that learned it: the steward promotes a lesson that two or more roles hold, and removes
the copies. Letting each run choose "mine or everyone's" was rejected: a run that has just
failed overrates its own lesson, every shared lesson costs prompt bytes in every role
(including plan, steward and the observers, where a check-writing trick is noise), and a wrong
shared lesson misleads every role at once. Two roles holding the same lesson is evidence that
it is shared; a run's own judgment is not.

When the steward promotes, it picks the cheapest home that removes the need to learn it, in
this order:

1. **Fix the cause** in the tool or check, so nothing needs learning. It files a PLANS.md or
   BUGS.md entry, since the steward edits only markdown (the worktree PATH prefix is the likely
   first one).
2. **Put the fix in the failure message** of the check that teaches it (part 1 does this for
   the policy scans that exist today; later ones become PLANS.md entries).
3. **Write it to LESSONS.md**, the shared store, for what no check can enforce.
4. **Leave it** in the role's own store.

## Shared design

- **LESSONS.md (part 2).** A tracked file at the repo root, beside PRINCIPLES.md, so the
  shared lessons have history, review, and a revert path, and belong to the project whose checks
  they describe. Same format and caps as a role's store (`<!-- next: L<n> -->`, then
  `- L<n> (YYYY-MM-DD): text`; 12 lessons, 300 bytes each, 2,048 bytes whole), parsed by
  `parseRoleLessons`. Every run and director prompt carries it as a `<team-lessons>` block
  just before `<role-lessons>`. A missing file means no block; `tumwater init` does not seed
  one. Only the steward and director may edit it — the PRINCIPLES.md rule in
  src/review/protected-edits.ts — and the gate refuses a LESSONS.md that does not parse or
  is over a cap, so a malformed file never reaches a prompt.
- **Reading and grooming every store (part 3).** `tumwater-notes` gains a team view and
  cross-role edits, allowed only when the caller's own note is the steward's (the basename of
  `TUMWATER_NOTES_PATH`, so no new environment variable): `tumwater-notes lessons --all` prints
  every store under the notes directory's `lessons/`, grouped by role, with each store's usage
  line; `lesson replace --role <role> <id>` and `lesson retire --role <role> <id>` edit
  another role's store. Two guards:
  - A lesson dated within the last 3 days is not retired or replaced by another role, so the
    steward cannot undo what a role has just learned (the steward and the role would otherwise
    fight over the same lines — the "avoid cycles" principle).
  - Every store write, the role's own included, runs under a per-store lock, since a store now
    has two writers.

  Each cross-role edit logs a `lesson_groomed` event (store, id, action, by), so the change is
  visible in the event log, which lessons are not otherwise (`.tumwater/` is untracked).
  Lessons live in untracked state, so a steward run whose only move is grooming leaves no diff;
  it reports what it groomed in its reply and ends with the nothing-to-do sentinel, and the
  events record the work.
- **The steward's move (part 4).** The steward's prompt gains a one-line lessons digest (stores
  at their cap, lessons held, the date of the last `lesson_groomed` event) — never the stores
  themselves, which run to about 46 KB here; it reads them with `tumwater-notes lessons --all`
  when it picks this move. Its `find` list gains the grooming move, with the order above, the
  two-or-more-roles rule for promotion, removal of promoted copies, merging near-duplicates
  inside one store, and correcting a lesson that main has made untrue. The move is one of the
  steward's existing choices, not a new clock: the digest makes it the obvious pick when stores
  are full.

## How we'll know

Re-measure the numbers above a week after part 4 merges, by the same method: `grep -lE` for each
listed lesson over the stores, and `wc -c` for stores at the cap. Expect the six duplicated
lessons each to sit in at most one place (LESSONS.md, a failure message, or a fix), and fewer
stores at the cap. If a role relearns a promoted lesson into its own store, the promotion's home
was wrong (a LESSONS.md lesson that should have been a failure message, say).

## What this does not do

- No automatic promotion: deciding that two lessons say the same thing is judgment, so the
  steward does it, and the review gate sees the LESSONS.md diff.
- No change to the note (the 4 KB free-form half), or to how a role writes its own lessons.
- No per-role exclusion from `<team-lessons>`: the 2 KB cap keeps the block small enough for
  every role.
