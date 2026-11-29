# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

### The dashboard role drawer's Lessons section gets a two-click Retire per lesson, so an
  operator drops the one lesson that has proved wrong without emptying the store — the browser
  twin of the planned `tumwater role <id> --retire-lesson L<n>` (planned 2026-11-29 by the plan role; touches src/gui/gui-operator-commands.ts src/gui/gui-endpoint-commands.ts src/gui/gui-server.ts src/ui/gui/gui-client-drawer.ts src/ui/gui/gui-client-boot.ts test/gui-endpoints.test.ts test/gui-client-drawer.test.ts test/gui-client-boot.test.ts docs/how-it-works.md)

**Goal.** The role drawer (src/ui/gui/gui-client-drawer.ts) shows a role's lessons as one `<pre>`
block with a single two-click Clear (`data-act='lesson-clear'`, `POST /api/role-lessons`,
`handleRoleLessons` in src/gui/gui-operator-commands.ts). Clear wipes every lesson, including the
good ones. Steering a role means dropping the one lesson that has proved wrong, and the drawer has
no way to do that. `retireRoleLesson` (src/roles/role-notes-write.ts) already drops one lesson
atomically and keeps the next-id counter. The entry above adds the CLI flag for it, and this entry
adds the drawer control. The two are independent: neither touches the other's files, and this one
calls `retireRoleLesson` directly, so it does not wait on the CLI flag.

**Approach.**
- Server: add `handleRoleLessonRetire(req, res, root)` beside `handleRoleLessons` in
  src/gui/gui-operator-commands.ts, export it through the src/gui/gui-endpoint-commands.ts barrel,
  and route it as `"POST /api/role-lesson-retire"` in `gui-server.ts`'s route table. Body:
  `{"role": "feature", "id": "L5"}`. Validate the role with `readRoleBody`, as `handleRoleLessons`
  does. The director answers 400 "the director has no lessons". An `id` that is not a string of
  exactly `L` followed by a positive integer (`/^L[1-9]\d*$/`) answers 400 with a message naming
  the `L<n>` shape. Read the store with `readRoleLessons`. A parse error (a hand-corrupted file)
  answers 400 carrying its message, and the file is left as it was. A well-formed id the store does
  not hold answers 409 `{ error: "no lesson <id> in <role>'s lessons — it may already be retired" }`.
  Check for this before calling `retireRoleLesson`, because that function's own error names the
  run-only `tumwater-notes` shim. On success, answer 200 `{ ok: true, message: "<id> retired" }`.
  The note file is never touched.
- Drawer: the drawer still reads the role view's `lessons` string (one `- L<n> (<date>): <text>`
  line per lesson, from `roleLessonsText`). Render each line as its own row: the line in mono text,
  plus, when `canEdit`, a small danger button `data-act='lesson-retire'` with
  `data-arg='<role>:<id>'`. Take the id from the line's `/^- (L[1-9]\d*) \(/` prefix, and give a
  line that does not match no button. The button reads "Retire", and "Click again to retire" while
  armed. Arm through a new `confirmSlot(repaintDrawerRole)` keyed `(role, id)`, separate from
  `lessonsClear`, so arming one lesson never arms another lesson or the Clear. Keep the
  section-level Clear as it is. A role without lessons still gets no section.
- Boot: in `runAct` (src/ui/gui/gui-client-boot.ts), add a `lesson-retire` arm beside
  `lesson-clear`. Split the arg on the first `:`. The first click arms the slot, and the second
  disarms it and calls `postAction("/api/role-lesson-retire", { role, id }, settingDone(() => {}, "<id> retired"))`,
  which reloads the drawer as the Clear does.
- docs/how-it-works.md: in the paragraph that names `--clear-lessons`, add one sentence saying the
  dashboard role drawer retires a single lesson with its per-lesson Retire, and the retired id is
  never reused.

**Acceptance criteria.**
- A feature store holding L1 and L2 (with a note saved): `POST /api/role-lesson-retire`
  `{role:"feature", id:"L1"}` answers 200 `{ ok: true, message: "L1 retired" }`. The store then
  holds L2 only, keeps its `<!-- next: L3 -->` marker, and the note's bytes are unchanged.
- `{id:"L9"}` on that store answers 409 with an error naming L9, and the store's bytes are
  unchanged. `{id:"1"}`, `{id:"l1"}`, `{id:"L0"}`, `{id:5}` and a missing id each answer 400 naming
  `L<n>` with no write. `{role:DIRECTOR_ROLE}` answers 400 "the director has no lessons", and an
  unknown role answers the `readRoleBody` refusal. None of these creates a store file that was absent.
- A corrupted store (a lesson line without the next-id marker) answers 400 mentioning the next-id
  marker, and the file is unchanged.
- The live server routes `POST /api/role-lesson-retire` to the handler, and a GET of that path
  is 404 (the `/api/role-lessons` routing test's shape).
- In test/gui-client-drawer.test.ts, a drawer whose role view has two lesson lines paints two
  `data-act='lesson-retire'` buttons, with `data-arg` `feature:L1` and `feature:L2`, plus the
  existing Clear. A role view with `lessons: null` paints no Lessons section and no Retire button.
- In test/gui-client-boot.test.ts, `runAct("lesson-retire", "feature:L2")` posts nothing on the
  first call. The second call posts exactly `["/api/role-lesson-retire", { role: "feature", id: "L2" }]`.

**Do not:** change `retireRoleLesson`, `handleRoleLessons` or the role view's `lessons` field shape;
add a CLI flag (the entry above carries it); add a lesson edit or replace control.
## Done
