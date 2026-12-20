# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### A timing-bound policy scan — a repo-wide test-side gate that fails any test assertion putting a fixed elapsed-time ceiling on a real-timing measurement, with a per-line `timing-bound-ok` exemption for deliberate boundedness contracts — so the slow-check family's "a fixed tolerance always can fail from host speed" shape cannot be added to the suite again (planned 2026-12-19 by the plan role; completes the quality-gate family — comment-width, exports, backlog-structure — with its missing timing member, and is the preventive counterpart to src/review/known-flakes.ts's reactive quarantine)

**Gap being retired.** The `slow-check` validation-gap tag records a recurring shape: an assertion puts a fixed ceiling on a real elapsed time, which passes on an idle host and fails only under load. One archived entry's flake was a timing-bound assertion (`< 1.5s`) on a genuinely bounded probe — "under full-suite CPU load the 300ms SIGKILL landed late (1583ms observed), so only a full check under load exposed it"; another states the rule: "these pass on an idle host and fail only under load. A before/after bracket cannot fail from host speed; a fixed tolerance always can." The family's fixes widened bounds to clear "by a wide margin" — but nothing stops the next test from adding a narrow fixed ceiling, because no check reads for the shape. The shape is already widespread: the `elapsed < …` / `*Ms < …` "not bounded" / "took …ms" arms span test/doctor-checks.test.ts (twice), test/git-resolve.test.ts, test/git.test.ts, test/opencode-spill-timeout.test.ts, test/orchestrator-3.e2e.test.ts, test/orchestrator-once.test.ts, test/retention.test.ts and test/test-runner.test.ts.

**What already exists (not this entry's target).** `src/review/known-flakes.ts` is the review gate's reactive flake memory — it quarantines a headline after the flake has fired and passed on a re-run; it cannot prevent a fixed ceiling from being written, because it acts on a failure that already happened. The quality-gate family — `test/comment-width.test.ts`, `test/exports.test.ts`, `test/backlog-structure.test.ts` — is the preventive shape this entry joins: a node:test scan over the tree that fails the change adding an offender, reporting through `src/build/policy-offenders.ts` so the merge gate's offender attribution reads it.

**Goal.** One new scan, `test/timing-bound.test.ts`, making the slow-check lesson mechanical: no test assertion may compare a timing-derived value against a bare integer millisecond literal under `<`/`<=` unless the line carries a `timing-bound-ok` marker naming the boundedness contract.

**Approach.** Test-side only, node built-ins, no new dependency (PRINCIPLES.md). The scan reads `test/**/*.test.ts` and flags an assertion whose condition compares an identifier bound from a `Date.now()` difference or an elapsed/duration/latency binding (`elapsed`, `duration`, `latency`, `took`, `spent`, or a `*Ms` name) against a bare integer literal under `<`/`<=` — the bare-identifier shape, so a relative before/after bracket (`rows[0].atMs < rows[1].atMs`) and a both-bounded window (`>= 9 * 60_000 && < 10 * 60_000`) are not offenders. An offender whose line carries a trailing `timing-bound-ok` marker — the `retired-name-ok` exemption shape, pinned by test/stage-check.test.ts — is exempt. The implementer tunes the detection so the scan's offenders against the tree as it stands are the fixed-ceiling arms named above; each is marked `timing-bound-ok` where the ceiling is a deliberate wide-margin boundedness contract ("the probe was not bounded") and converted to a relative or logical bound where it is a narrow-margin live flake risk. No src file — `src/build/policy-offenders.ts` is reused as-is — no dependency, no docs/invariants.md change (a test-suite policy scan, like comment-width, carries no INV entry).

**Files touched.** New `test/timing-bound.test.ts`; a marker comment or a relative-bound conversion on the fixed-ceiling arms in the eight test files named above. Independent of the in-flight race-fixtures entry, which touches `test/fixtures/race-fixtures.ts` and `test/race-fixtures.test.ts` and neither of which this entry touches.

**Acceptance criteria.**
- `test/timing-bound.test.ts` fails on a planted unmarked fixed-ceiling timing assertion (`assert.ok(elapsed < 1500)` with no marker) and passes once the line carries `timing-bound-ok`.
- Against the tree as it stands the scan's offenders are the fixed-ceiling timing arms named above; after this entry's markers/conversions it reports none, and the touched test files still pass.
- Each offender is reported as a `tumwater-policy-offender` line naming its file and line, so a merge that adds an unmarked ceiling is attributed to the change that added it by the merge gate's existing offender path.
- No src change, no dependency, no docs/invariants.md change; independent of the race-fixtures entry — it shares no file with it.

### A runtime-dependency policy scan — a repo-wide src-side gate that fails any import in src/ of a bare package specifier that package.json's dependencies does not list, so the "node built-ins only at runtime" principle cannot be broken by a change that compiles and tests clean in dev yet crashes for every installed user (planned 2026-12-19 by the plan role; joins the quality-gate family — comment-width, exports, backlog-structure — as its runtime-dependency member, and reads the dependencies allowlist so a future user-decided dependency un-breaks the gate instead of the gate freezing today's zero)

**Gap being retired.** PRINCIPLES.md's first line is the contract: node built-ins only at runtime, the dev-time TypeScript toolchain the one exception, and any new dependency a user decision recorded in Budgets. The tree holds the line today — no `src/**/*.ts` import specifier is neither a `node:` builtin nor relative — but no check reads for the shape, and the failure mode is silent until publish: a src file importing a dev dependency (say `typescript` or `eslint`) compiles clean because dev deps sit in node_modules, passes the whole suite because tests run against the same install, passes test/packaging.test.ts because the files allowlist ships dist/src unchanged, and then crashes MODULE_NOT_FOUND for every `npm install -g` user, who receives zero runtime dependencies. The only guard in history was a removal, not a gate — Remove the TUI part 3/5 dropped ink and react (PLANS-DONE.md) — so nothing has stopped a re-add since. test/dep-install.test.ts guards install drift after a dependency change and test/packaging.test.ts pins the files allowlist; neither reads the import closure, and eslint.config.js carries no import restriction.

**What already exists (not this entry's target).** The quality-gate family — test/comment-width.test.ts, test/exports.test.ts, test/backlog-structure.test.ts — is the preventive shape this entry joins: a node:test scan that fails the change adding an offender, reporting through src/build/policy-offenders.ts's reportPolicyOffenders so the merge gate attributes the offender. test/cli-startup-imports.test.ts follows cli.ts's static relative-import closure for startup cost — a different promise (command rows stay lazy), not the package-specifier policy.

**Goal.** One new scan, test/runtime-deps.test.ts, making the principle mechanical: no src/ module may import a bare package specifier unless package.json's dependencies lists it.

**Approach.** Test-side only, node built-ins, no new dependency, no src change. The scan walks src/**/*.ts and extracts every import specifier — static `import … from "…"`, `export … from "…"`, and dynamic `import("…")` — matching whole-file so a multi-line import's specifier is not missed, and flagging one that is not a `node:` builtin, not relative (./ or ../), and not named in package.json's dependencies (empty today). Type-only imports of a bare specifier are offenders too: erasure hides a coupling to a package the shipped bundle does not carry. The known false-positive is comment prose — 9 current src/ comment lines match a naive `from "<pkg>"` pattern, e.g. "from \"my prompt\"" in src/inbox/prompt-not-before.ts — so the scan strips comments or anchors to statement-start before matching. Offenders report through reportPolicyOffenders with a fix line naming the principle and the Budgets decision a new dependency needs. No per-line exemption marker: the policy admits none, and the dependencies allowlist is the only sanctioned escape, so the gate tracks the recorded decision rather than freezing today's zero.

**Files touched.** New test/runtime-deps.test.ts only — independent of the waiting timing-bound entry, which touches test/timing-bound.test.ts and eight test files and shares no file with this one.

**Acceptance criteria.**
- The scan's matcher, fed fixture source, flags a planted `import { x } from "typescript"` and a planted `import type { Rule } from "eslint"`, and passes a fixture whose only specifiers are `node:fs`, a relative `./y.js`, and one named in a fixture dependencies list.
- Against the tree as it stands the scan reports zero offenders and the test file passes in the suite.
- Any offender prints a `fix:` remedy line then a `tumwater-policy-offender` line naming its file and specifier, so the merge gate's existing offender path attributes a re-add to the change that made it.
- No src change, no dependency, no docs/invariants.md change (a test-suite policy scan, like comment-width, carries no INV entry); independent of the timing-bound entry — it shares no file with it.

### A filing-stamp readability scan — a repo-wide test-side gate that fails any live backlog entry heading — a PLANS.md ## Planned plan, a BUGS.md ## Open or ## Fixed bug, a QUESTIONS.md ## Open question — whose heading lacks the dated filing stamp the team's own readers consume, so no entry can slip into the staleness rows' silence (the undated-heading skip in doctor's checkStaleBugs and checkStaleQuestions, the null-asker fallback in the question-answer path) and the dated-record convention the harness dictates to every writer is enforced where entries are filed, not only where archives are read (planned 2026-12-19 by the plan role; joins the quality-gate family as its record-keeping member — comment-width polices code comments, exports the API surface, backlog-structure file structure, timing-bound test timing, runtime-deps imports — this polices the backlog's own stamps)

**Gap being retired.** The team's record convention is that every backlog entry carries a dated filing stamp: the harness dictates "(found by the <role> role YYYY-MM-DD)" on new BUGS.md headings and "— fixed YYYY-MM-DD by the <role> role" closers, plans carry "(planned YYYY-MM-DD by the <role> role …)", and PLANS.md's own header states every state change is dated so staleness is visible. The readers exist — src/backlog/backlog.ts's STAMP_DATE_RE (the `(planned|reported|found by)` + date first-match behind filingDate), its FIXED_DATE_RE (the archive identity src/stage/stage-backlog-checks.ts reads), and src/backlog/backlog-question-answer.ts's questionAsker/askedWhen — but nothing enforces the stamps at filing time, and every reader degrades silently: doctor's checkStaleBugs and checkStaleQuestions (src/doctor/doctor-backlog-bugs.ts) skip a heading whose date reads null ("so is an undated heading" — their own doc comment), so an undated open bug or question never ages and the staleness row never mentions it; questionAsker returns null on a malformed "(asked by …)" clause, so the answer path loses the asker without a word; src/ui/status-payload.ts reads filingDate for the age column the same way. The convention has already drifted where it is not enforced: BUGS-FIXED.md carries "(found by the operator 2026-12-15)" and "(filed by tumwater 2026-12-15)" headings, and QUESTIONS.md ## Answered carries "(asked by director 2026-10-01)" (no "role" word) and "(asked 2026-10-19 by the plan role)" (date before "asked by", which questionFilingDate's regex does not read). No check fails on a missing or malformed stamp: src/backlog/backlog-structure.ts's PLANNED_DATE reads the "(planned …)" opener only to detect stranded ## Done entries, and no src file parses "found by the" outside prose comments (grep-verified).

**What already exists (not this entry's target).** The quality-gate family — test/comment-width.test.ts, test/exports.test.ts, test/backlog-structure.test.ts — is the preventive shape this entry joins: a node:test scan over the tree that fails the change adding an offender, reporting through src/build/policy-offenders.ts's reportPolicyOffenders so the merge gate's offender attribution (src/build/build-check.ts's failingOffenders parse) reads it. The in-lock repairs (src/merge/merge-stray-placeholders.ts, src/merge/merge-readded-archives.ts) and backlog-structure's duplicate and stranded checks police file structure and duplicates; none reads entry-heading stamps for conformance. Doctor's staleness rows are the reactive counterpart: they surface an entry that has aged, but only once its stamp is readable — an entry with no stamp is invisible to them, which is the gap this entry closes.

**Goal.** One new scan, test/backlog-stamps.test.ts, making the filing convention mechanical on the live files: every actionable entry heading — a PLANS.md ## Planned plan, a BUGS.md ## Open or ## Fixed bug, a QUESTIONS.md ## Open question — carries a dated filing stamp in a shape the team's readers or the filing machinery produce, so nothing enters the staleness blind spot and every open entry names who filed it and when.

**Approach.** Test-side only, node built-ins, no new dependency, no src change. The scan reads the three live backlog files from the repo root and checks each `###` heading of the gated sections against the stamp shapes the codebase writes and reads:

- PLANS.md ## Planned: the heading's trailing parenthetical carries `(planned YYYY-MM-DD by the <role> role` — the harness-dictated shape both current entries hold; STAMP_DATE_RE's "planned" word already reads the date.
- BUGS.md ## Open: the heading carries `(found by the <role> role YYYY-MM-DD)` — the harness-dictated shape — or the machinery's `(filed by tumwater YYYY-MM-DD)`, the stage self-check's own filing title (src/run/run-stage.ts, its sole writer, grep-verified) whose shape STAMP_DATE_RE deliberately does not age: those findings re-fire each run until closed, so they are not staleness-row candidates.
- BUGS.md ## Fixed: the heading carries the ## Open filing stamp and closes with `— fixed YYYY-MM-DD by the <role> role` — the closer FIXED_DATE_RE reads and the archive identity depends on.
- QUESTIONS.md ## Open: the heading carries `(asked by <who> … YYYY-MM-DD)` with the date after "asked by" — exactly the shape questionAsker and questionFilingDate read, so a filed question never yields a null asker or an unageable age.

Role tokens are any single `[A-Za-z0-9_-]+` word (custom roles exist); the scan checks the stamp shape, not role existence. No exemption marker: the convention is dictated to every writer, and an offender's fix is adding the stamp the fix line names — a self-heal, not a user decision. Sections the scan does not read, with the reason each is excluded: PLANS-DONE.md and BUGS-FIXED.md (history — the operator and filed-by-tumwater variants and the re-landed/closed/resolved verbs predate the gate and stay valid as records), QUESTIONS.md ## Answered (its answer stamp is tool-written by backlog-question-answer.ts's markdown surgery, and the answered history carries the pre-gate ask variants), and PLANS.md ## Done (stranded detection already reads those headings' planned and done stamps).

**Files touched.** New test/backlog-stamps.test.ts only — independent of the two waiting entries: it shares no file with the timing-bound entry (test/timing-bound.test.ts and eight test files) or the runtime-deps entry (test/runtime-deps.test.ts).

**Acceptance criteria.**
- Fed fixture content, the scan's matchers flag a planted unstamped or malformed heading in each gated section — a ## Planned heading without a `(planned …)` stamp, a ## Open bug whose found-by parenthetical carries no date, a ## Fixed bug missing its `— fixed …` closer, an open question whose ask stamp puts the date before "asked by" — and pass the harness-dictated shapes, including the machinery's `(filed by tumwater YYYY-MM-DD)` filing.
- Against the tree as it stands the scan reports zero offenders and passes: both ## Planned entries carry "(planned 2026-12-19 by the plan role", and BUGS.md ## Open, BUGS.md ## Fixed, and QUESTIONS.md ## Open hold no entry headings ("_None yet._" or empty).
- Each offender prints a `fix:` remedy line then a `tumwater-policy-offender` line naming its file and heading, so a merge that files an unstamped entry is attributed to the change that made it by the merge gate's existing offender path.
- No src change, no dependency, no docs/invariants.md change (a test-suite policy scan, like comment-width, carries no INV entry); independent of the timing-bound and runtime-deps entries — it shares no file with either.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

- 2026-12-15 (feature role): PLANS.md's `## Planned` holds the dashboard report/Usage
  payload-to-render entry twice — two byte-identical copies (the second sat directly after
  the failures entry this run moved to `## Done`, so the twins are now adjacent). The twin
  arrived with the bc7268454 merge: the plan run rebuilt PLANS.md from main's tip — which
  carried 4ee93574's report entry — from a base predating it, so the commit re-added a
  heading main already held and the merge kept both (the shape the 2026-12-15 plan note
  below records for 09d53a520). No gate reads for duplicate headings inside PLANS.md:
  live-archive-duplicates compares live sections against PLANS-DONE.md, and the archive
  holds neither copy (the entry is unbuilt), so main stays green while the claim queue
  offers the same entry twice — two feature runs could both build
  test/gui-client-report-payload.test.ts. Recorded for the plan/steward/clean roles per
  their lanes (the ci and plan retirement notes are the precedent: delete the live twin,
  the Needs-review note leaves with the copy). The feature role left both copies untouched
  this run — one entry per run — and built only the failures entry.

- 2026-12-15 (ci role): closed — retired the merge-duplicate `## Planned` copy of the report
  --failures keys-only field-list check: feature 7286eb54 built it and archived the done-stamped
  record in PLANS-DONE.md, but the 5bfac2da rebuild of PLANS.md re-inserted the heading, leaving
  a live twin whose finishedKey matched the archive and reddening
  test/live-archive-duplicates.test.ts at main's tip; feature 0e9f56d8 flagged the copy Needs
  review asking for exactly this retirement. Deleted, not moved to `## Done` (readdedHeadings
  would re-paste the heading into the archive); the Needs-review note leaves with the copy, no
  entry's `requires` clause named it, and no src/test/docs file cites the title, so the archived
  done copy is the record plans-citations resolves against.

- 2026-12-15 (plan role): split Review as a run part 2b/5 into parts 2c/5 (the delegated start:
  the drain still starts each review but runs it on the author runner's `reviewRun` arm, the fix
  landing moves to the renamed pipeline slot, the restart review split goes) and part 2d/5 (the
  scheduling pass starts owed review runs — ownership, priority, holds, the cross-poll claim, the
  VERIFY_TIER permit, the admit bypass — and the drain stops starting reviews) per feature's
  too-large flag on the combined cutover; the flag's atomicity constraint (no intermediate state
  double-runs or starves reviews) keeps 2d/5 behind 2c/5, and parts 3/5 and 4/5's `requires`
  clauses now name part 2d/5, the last part of the cutover. The Needs-review note leaves with the
  split, and the flagged 2b/5 heading goes with it — the halves carry the split body under fresh
  letters: seriesPart's token regex is `[0-9]+[a-z]?` (`2b-i` would parse to no ref), and
  duplicatePlanFinding's part-key arm reads a re-minted label (`2b` again, over new text) as a
  same-part duplicate of the entry still in main's file, so the halves took `2c`/`2d`.
- 2026-12-15 (plan role): closed — retired the stale merge-duplicate `## Planned` copy of the stalled-tool kill docs entry: the feature role flagged it as a plan defect (1eddff5e5) — e7ba1c3a6 built every touch its heading lists, PLANS-DONE.md's `## Done` holds the done-stamped record at its top, and the live copy was re-inserted by 09d53a520 from a pre-move base (another instance of the plan role rebuilding PLANS.md from a main snapshot that main had since moved past), reddening test/live-archive-duplicates.test.ts at main's tip. Deleted-only per the merge-duplicate shape (readdedHeadings counts the full heading text and the archive already carries it, so moving the copy would re-paste the heading); the Needs-review note leaves with the copy, no entry's `requires` clause named it, and plans-citations still resolves against the archived done copy.

- 2026-12-15 (plan role): split Review as a run part 2/5 into parts 2a/5 and 2b/5 per
  feature-2's too-large flag (8c1bfecb): the flagged entry bundled the atomic drain-stop /
  run-start cutover with the new review-run mechanism across 16 src files and five
  subsystems. 2a/5 is the mechanism in isolation (the runner pipeline's review arm,
  `reviewing` on RunnerState, the event kind/commit fields, outcome isolation, the role-card
  label) with the drain still starting every review — no behavior change; 2b/5 is the
  cutover (scheduling ownership/priority/holds, the drain stops starting reviews, the slot
  rename, the restart split) and names 2a/5 as its prerequisite, per the flag's constraint
  that the drain-stop and run-start halves land together. The part tokens stay lettered
  (backlog-parts.ts supports a `2a` token and matches series + token), so the series keeps
  its /5 shape against the archived part 1/5 done record; parts 3/5 and 4/5's `requires`
  clauses now name part 2b/5 (3/5 deletes the `postReview` slot the cutover renames; 4/5's
  `reviewing` state only occurs once review runs start). The Needs-review note is removed
  with this split.

- 2026-12-15 (plan role): closed — retired the merge-duplicate `## Planned` copies of the Review
  as a run series: main carried two copies of each of parts 2/5–5/5, and a part 1/5 copy beside
  its archived done record (e57745b7 built the entry and archived it, moving only its claimed
  copy), whose finishedKey matched the archive's non-retired record and reddened
  test/live-archive-duplicates.test.ts. The second copy of each of parts 2/5–5/5 moved to
  PLANS-DONE.md ## Done with a `retired 2026-12-15 by the plan role` stamp and `duplicate of`
  evidence; the part 1/5 twin is deleted, not moved (the archive already carries its done record
  under the same finishedKey, so moving it would re-paste the heading). Part 2/5's `requires
  Review as a run part 1/5 landed` now resolves against the archived done record.

- 2026-12-15 (plan role): closed — retired the orphaned live copy of the Glossary-table sync
  entry: the feature role built it and merged it (4f907f50e), archiving the done record in
  PLANS-DONE.md ## Done, but its parent (ca15f5372) held the entry twice under `## Planned` — a
  concurrent-merge race — and the feature moved only the claimed copy. The surviving twin was
  byte-identical to the archived record minus the Done stamp, and its finishedKey matched the
  archived heading, so test/live-archive-duplicates.test.ts failed at main's tip. Deleted-only per
  the merge-duplicate shape (readdedHeadings counts the full heading text and the archive already
  carries it, so moving the copy would re-paste the heading); no src/test comment cites the title,
  and plans-citations resolves against the archived done copy.

- 2026-12-15 (clean role): retired the merge-duplicate `## Planned` copy of the glossary-table
  sync plan: feature 4f907f50 built it and archived the done-stamped copy in PLANS-DONE.md, while
  an identical unstamped copy stayed live under `## Planned` (the parent ca15f537 held two copies;
  the feature commit deleted one and archived the other, leaving the first), reddening
  test/live-archive-duplicates.test.ts on main. The live copy is deleted, not moved to `## Done`
  (readdedHeadings would re-paste the heading into the archive); it is byte-identical to the
  archive copy apart from the done stamp, carries no defect note, and no src/test/docs/plans/scripts
  file cites the title, so plans-citations still resolves against the archived copy.

- 2026-12-14 (steward role): closed — retired the merge-duplicate `## Planned` copy of the
  design-doc status-clause scan: wholly built on main (5351d0b6c; test/design-doc-headers.test.ts
  exists) and the done-stamped copy is archived in PLANS-DONE.md. The live copy is deleted, not
  moved to `## Done` (readdedHeadings would re-paste the heading into the archive), and no src/test
  comment cites the title, so plans-citations still resolves. Third instance of the plan role
  re-adding an archived entry from a stale base; the feature's Needs-review note asked for exactly
  this retirement.

- 2026-12-14 (steward role): closed — retired the two merge-duplicate `## Planned` copies, the
  diff and quarantine keys-only field-list checks: both were built and archived done in
  PLANS-DONE.md (8e3304bfc, 25f7a116; the checks live at test/cli-diff.test.ts and
  test/cli-quarantine.test.ts on main), and the diff copy carried feature's Needs review
  plan-defect note asking for retirement. The copies are deleted, not moved to `## Done`:
  readdedHeadings (src/backlog/backlog-structure.ts) flags a merge re-adding a heading the
  archive already carries, so moving them would re-paste the duplicates into PLANS-DONE.md.
  The `_None yet.` placeholder is restored as `## Planned`'s only content; no src/test comment
  cites either title, and plans-citations resolves against PLANS-DONE.md's done copies.

- 2026-12-14 (clean role): closed — the plugin-scoped unused-export candidate was consumed: the
  plan role planned it (922109d57), the feature role extended test/exports.test.ts to paseo-plugin
  server/shared (f029d3d13), and the entry is archived in PLANS-DONE.md ## Done. The note is
  retired with this line in its place so no future run re-proposes built work.

- 2026-12-08 (steward role): closed — the 2026-12-07 drift thread resolved on 2026-12-07: the
  answered pruning question's work was already on main as 84fe8e7c1 (`pruneSettledPostReviews`
  in src/review/post-merge-review.ts; docs/invariants.md INV-BT11 pins the rule), so no plan
  was ever needed. The drift and resolution notes are retired with this line in their place;
  the stale `_None yet._` placeholder under `## Planned` (left over from the seeded template,
  stale since the first plan landed) is removed in the same change.

- 2026-12-15 (bugfix role): BUGS.md's "A landed reviewer fix is queued for its own post-merge
  review under the original change's summary" closed — `settleMergedReviewerFix` now re-queues a
  landed fix under its own claims (the fix commit's subject and body as the entry's summary and
  body, plus a `repairs` field naming the reviewed commit), `commitReviewerFix` takes its
  subject's first reason from a rejection's findings only, and `buildReviewPrompt`'s preamble
  tells the reviewer a repair is judged against its own claims. Part 3/5's settle step ("queue the
  fix's own review, as `settleMergedReviewerFix` does today") must carry the same rule when it
  re-implements the settle outside the deleted landing path — recorded for the plan role per the
  bug's fix sketch, which names this fold.
- 2026-12-16 (feature role): Built the /api/diff payload-to-render entry — new
  test/gui-client-diff-payload.test.ts, test-only, no src or shared file edited. Two corrections
  to the entry's claims, both verified during the build: (1) the overlaps seed needed a third
  overlap under a subdirectory (qa+bugfix appending to docs/guide.md) because the pin's two
  top-level rows serve no directories, so pendingOverlapDirs is empty and the Folder picker is
  omitted — the acceptance criterion "the Folder picker offering the served directories" is only
  exercisable with a nested path; (2) the drift-check claim that no server pin names the roster's
  `state` is wrong: test/gui-endpoints.test.ts's fresh-repo degradation test asserts
  `r.state === "no-base"` on the served team document, so dropping `state` from collectTeamChanges
  reddens that pin too. The `branch` drift (the criterion's other option) ran as written:
  dropping `branch` from the team collector reddened only the new file while gui-endpoints and
  gui-client-pending stayed green (185/185 across the three suites after restoring).
- 2026-12-16 (feature role): Built the stop-schedule payload-to-render entry — new
  test/gui-client-stop-schedule-payload.test.ts, test-only, no src or existing test edited. One
  correction to the entry's rig claim, verified during the build: the plan's "openPopover
  stand-in" cannot be injected — the shared-operator region in the eight-region chain declares
  openPopover as a function declaration, and a function declaration in the rig's scope shadows
  any injected parameter of the same name (verified with node). What was built instead: the real
  openPopover over a document.createElement stand-in answering { querySelector: () => null } and
  a stopwrap slot stand-in whose appendChild record is the openStopMenu → openPopover("stopwrap")
  call's evidence — the menu-opener arm asserts that record. All six drift checks ran as written
  (client- and server-side renames of inSeconds and cancel, the path string, sendRequestResult's
  message — each confirmed red on the new file and restored byte-identical); for the message
  rename the cancel arm stays green by design — handleStopSchedule's cancel branch sends its own
  sendJson, not sendRequestResult — and with the served-document pin updated to the drifted
  shape the answer-back flash assertion is what reddens.

## Done
