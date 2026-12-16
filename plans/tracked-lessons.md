# Tracked lessons — every lesson that lasts ends up in git, reviewed, through the steward

Planned 2026-12-16 · requested by user, as a follow-up to [shared-lessons.md](shared-lessons.md)
· audited against main `334dca809`. Shared design for the two `Tracked lessons N/2` entries in
PLANS.md.

## The problem

A role's lessons live in `.tumwater/state/notes/lessons/<role>.md`, which is gitignored. No plan
chose that: the lessons store was put beside the role's note
([typed-role-notes.md](typed-role-notes.md)), and the note lives in state because it is a
scratchpad each run rewrites. The Shared lessons series added a tracked LESSONS.md, but only for
lessons two or more roles hold. A lesson only one role needs stays untracked forever.

Measured on this repo's live team on 2026-12-16: 25 stores (16 base roles) hold 193 lessons;
124 are older than 3 days and 121 older than a week. Every one of them:

- **is unreviewed.** A model wrote it, and every later run of that role reads it as an
  instruction. This is the article's "a loop can't rewrite its own instructions" principle:
  role lessons are the one self-written instruction no gate or reviewer ever sees.
- **has no history.** When a bad lesson starts steering runs, nothing says when it arrived, which
  run wrote it, or what it replaced.
- **can be lost.** Removing `.tumwater/`, recloning, or running the team from a second checkout
  starts every role with no lessons.

## The decision

Two layers, split by age, not by how many roles hold a lesson.

- **The role's store stays untracked: it is the inbox.** A role writes a lesson through
  `tumwater-notes`, outside its diff, so a lesson learned on a run whose change is rejected or
  fails the gate still survives. Those are the lessons most worth keeping; committing lessons
  with the run's change would throw them away with it.
- **LESSONS.md is the durable layer for every lesson, not only shared ones.** It gains one
  section per base role beside the all-roles lessons. A run's `<team-lessons>` block carries the
  all-roles lessons and its own role's section.
- **The steward promotes; nothing else writes LESSONS.md.** A store lesson that has outlasted the
  3-day guard and still holds moves into LESSONS.md: to the all-roles lessons (or a cheaper home)
  when two or more stores hold it, as today, otherwise to its role's section. Promotion is a
  LESSONS.md diff, so it passes the gate (INV-G7) and the post-merge review, and git keeps its
  history. The 3-day guard already in the steward's tools becomes the waiting period before
  promotion.
- **A store copy is retired only once its promotion is on main.** Today the steward retires the
  copies in the same run that writes the shared home. If that change is rejected, the lesson is
  lost from both places. A promoted lesson now carries a provenance tag naming the store lesson it
  came from, and the steward retires a store lesson only when LESSONS.md on main carries a tag
  naming it. This also fixes the existing two-or-more-stores rule.

Rejected: tracking the stores themselves (each new lesson becomes a commit through the gate, and a
lesson from a failed run dies with the change); committing the stores to a side ref (history and
durability, but still no review); a tracked file per role (one file per role for one writer gains
nothing over sections and spreads the INV-G7 rule over many paths).

## Shared design

**LESSONS.md format.** The shipped format stays valid; sections are added on top of it.

    <!-- next: L9 -->
    - L1 (2026-12-16): a lesson every role needs
    - L5 (2026-12-17): another all-roles lesson [from feature-2 L31, bugfix L12]

    ## feature
    - L4 (2026-12-17): a lesson only feature runs need [from feature-3 L18]

    ## plan
    - L8 (2026-12-18): a lesson only plan runs need [from plan L40]

- Lessons before the first `## ` heading are the all-roles lessons.
- A heading is `## <base role id>`. Instances share their base's section (`feature-2` reads
  `## feature`). Each heading appears at most once. A blank line may precede a heading and
  nowhere else. The gate checks only the id's shape. A section for a role the team does not run
  never rides into a prompt.
- One next-id marker serves the whole file. Ids are unique across the file and increase within
  each section, so a promotion into an earlier section can take the next id.
- Caps apply per section, the all-roles lessons included: 12 lessons, 300 bytes per lesson, and
  2 KB rendered. The file has no total cap, since a prompt reads at most two sections.
- **Provenance tag.** A promoted lesson may end with ` [from <store> L<n>, …]`, naming the store
  file's basename (the role id, instance suffix included) and the lesson id in it. The tag is the
  record of where a lesson came from and the signal that a store copy may be retired. It does not
  count toward the 300-byte cap and is removed when the lesson is rendered into a prompt.

**Prompt.** `<team-lessons>` carries the all-roles lessons, then the run's base-role section
under a `For the <base> role:` line, tags removed. The director gets the all-roles lessons and
`## director`. Either half may be empty; with both empty the block is omitted, as today. A
hand-edited over-cap file is cut per section with the visible truncation marker, so the block is
at most 4 KB. In steady state the role's untracked store drains into its section, so a role's
total lesson bytes stay near what they are today.

**Steward digest.** The one-line lessons digest gains two counts. Waiting: store lessons past
the 3-day guard that no tag in LESSONS.md names. Promoted: store lessons that a tag in LESSONS.md
names, and that the steward should now retire. Both are read from the repo root's LESSONS.md, the
same file `readTeamLessons` reads.

**Steward grooming.** The steward's `find` text changes in four places:
- A lesson two or more stores hold goes to the cheapest home, in the shipped order. A lesson only
  one store holds, past the guard and still true, goes to its role's section.
- Every promotion carries the tag.
- The steward never retires a store copy in the run that promotes it. It retires only the copies
  the digest's promoted count covers. A copy whose home is a PLANS.md or BUGS.md fix stays until
  that entry is done, since the store keeps teaching until the fix lands.
- A full section is groomed like a full store: merge, retire what main has made untrue.

A grooming run that promotes now leaves a LESSONS.md diff, so it merges like any steward change.
A run that only retires store copies still ends with the nothing-to-do sentinel.

## How we'll know

A week after part 2 merges, re-run the age count: store lessons older than 7 days should be near
zero, apart from any waiting on a promotion the gate or the reviewer rejected. Also check that
LESSONS.md's `git log` shows promotions, that the reviewer has rejected or amended at least one
(the review is doing work), and that no lesson disappeared from a store without its tag on main
(compare `lesson_groomed` retire events with tags).

## What this does not do

- It does not show a role's LESSONS.md section in `tumwater role <id>` or the dashboard drawer.
  The section is a tracked file the operator can read directly. File it if the gap matters.
- It does not change who may write LESSONS.md (steward and director) or the role store's caps.
- It does not move role notes. A note is one run's state and stays a scratchpad.
