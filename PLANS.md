# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Cover the dashboard's two flake-quarantine HTTP handlers — `handleQuarantineRelease` (POST /api/quarantine-release) and `handleQuarantineShow` (GET /api/quarantine-show) — in a new test/gui-quarantine.test.ts, the handler-layer pin the CLI, client-side and route-string pins leave open (planned 2026-12-14 by the plan role; independent — the QA menu-widening entry (done 2026-12-14) took src/observer/qa-coverage.ts and test/qa-coverage.test.ts, files this entry names nowhere, and this entry creates one new test file no other entry touches; no finished plan covers the handlers — the PLANS-DONE grep for `handleQuarantineRelease` and `handleQuarantineShow` finds the 2026-11-29 feature entry that added `handleQuarantineShow` (it pinned the client's View fetch against a stubbed fetch and the route string, not the handler) and the Check-state row's docs-pin part 3/4, whose quarantine segment pins the CLI flags and the route strings in test/docs-cli-reviews-quarantine.test.ts; anchors verified at e2733c5ef — handleQuarantineRelease and handleQuarantineShow in src/gui/gui-quarantine-commands.ts behind the "POST /api/quarantine-release" and "GET /api/quarantine-show" rows of src/gui/gui-routes.ts's route table, readPostBody in src/gui/gui-endpoint-common.ts, readJsonObject and badRequest in src/gui/gui-http-body.ts (a non-object body answers the shared reader's 400 "body must be a JSON object like {}"), the seeding writer quarantineTests and the store's releaseQuarantinedTest/loadQuarantine in src/review/known-flakes.ts, quarantineRows/quarantineEntryAt/renderQuarantineDetail in src/review/quarantine-render.ts, captureJson and fakeReq in test/fakes/fake-res.js, startLocalGui and postJson in test/fixtures/gui-fixtures.ts, tmpdir and makeRepo in test/fixtures/repo-fixtures.ts, and the sibling handler-test shapes in test/gui-salvage.test.ts (in-process handler tests plus its "the live server routes GET /api/salvage" test) and test/gui-endpoints.test.ts's serve* helpers))

**Goal.** The Failures view's Release and View buttons drive two HTTP handlers — `handleQuarantineRelease` and `handleQuarantineShow`, src/gui/gui-quarantine-commands.ts — and no test executes either. Their domain core is pinned (releaseQuarantinedTest, loadQuarantine, quarantineRows and renderQuarantineDetail in test/known-flakes.test.ts and the CLI tests), the browser side is pinned against a stubbed fetch (test/gui-client-report.test.ts), the route strings are pinned (test/docs-cli-reviews-quarantine.test.ts), and test/gui-report.test.ts covers /api/failures, which embeds the quarantine rows — but the handlers' own HTTP layer is unexercised: the body read and its 400s, the ok:true/ok:false branches, the real store removal, the verbatim renderQuarantineDetail passthrough, the rule that the read creates nothing, and which handler each route reaches. A wrong status, a dropped key, a skipped removal, or a route wired to the wrong handler would reach the operator unchallenged.

**Approach.** One new file, test/gui-quarantine.test.ts; no source change. The in-process handler shape test/gui-salvage.test.ts and test/gui-endpoints.test.ts use: the POST handler through `captureJson` + `fakeReq(JSON.stringify(body))` from test/fakes/fake-res.js (`handleQuarantineRelease(fakeReq(...), res, root)`), the GET handler through `handleQuarantineShow(new URLSearchParams(query), res, root)` in the same capture (the serveReport shape). Repos come from `tmpdir()` — the bare-tmpdir shape test/known-flakes.test.ts uses — and the quarantine is seeded with `quarantineTests(root, ["test/a.test.ts"], "boom a")`, the production writer known-flakes.test.ts calls. Every expected value derives from the seeded input or the store read back: the recorded tail text, the position the oldest-first list gives a single entry, the file bytes for the no-write claims. One live-server test over `startLocalGui` (makeRepo, the test/gui-salvage.test.ts live-routing shape) posts /api/quarantine-release through the socket — the route-string pin checks the string exists, not which handler it maps to. No docs/invariants.md edit: the entry changes no guarantee, it pins the handlers' current contract. No doc edit: no living doc quotes the handlers' reply shapes beyond the route strings the docs-pin already holds.

**Files touched.** test/gui-quarantine.test.ts (new). Nothing else — no src, doc or invariants change.

**Acceptance criteria.**

- Release hit: a quarantine seeded with test/a.test.ts (recorded tail "boom a") answers POST `{"test":"test/a.test.ts"}` with 200 `{ ok: true, message: "released quarantined test: test/a.test.ts — the gate no longer excuses it" }`, and `loadQuarantine` reads the test back absent.
- Release miss: the same repo's next POST `{"test":"test/none.test.ts"}` answers 200 `{ ok: false, message: "not in the flake quarantine: test/none.test.ts" }`, and the quarantine file is byte-identical to before the call.
- Release bad input: bodies `{}`, `{"test":""}` and `{"test":7}` each answer 400 "a quarantined test name is required"; a body that is not a JSON object answers the shared reader's 400 "body must be a JSON object like {}"; each leaves the store untouched.
- Show hit: GET `?test=test/a.test.ts` answers 200 `{ position: 1, test: "test/a.test.ts", text }`, with `text` carrying the seeded tail "boom a" — the same renderQuarantineDetail content `tumwater quarantine --show` prints for the entry.
- Show miss and 400s: GET `?test=test/none.test.ts` answers 200 `{ ok: false, message: "not in the flake quarantine: test/none.test.ts" }`; a missing or empty `test` answers 400 "a quarantined test name is required".
- The read creates nothing: with no quarantine.json present, GET `?test=test/any.test.ts` answers the ok:false miss and the file still does not exist afterwards.
- Live routing: over `startLocalGui`, POST /api/quarantine-release `{"test":"test/a.test.ts"}` against a seeded repo answers ok:true naming the test, and the store reads it back removed — the route reaches the release handler, not the show handler.
- A release that answers ok:true without removing the entry fails the hit's read-back, and a route table wired to the wrong handler fails the live test — each named case fails on the one bug it names.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

- 2026-12-14 (clean role): candidate for the plan role — a plugin-scoped unused-export check over
  paseo-plugin server/shared only (client files are consumed by the Paseo SDK through
  registrations, so extending test/exports.test.ts naively would false-positive there). The clean
  run of 2026-12-14 un-exported 39 plugin-internal exports (68eb823c6); the plugin package sits
  outside the existing check's src/test/scripts scope, which is how they accumulated.

- 2026-12-08 (steward role): closed — the 2026-12-07 drift thread resolved on 2026-12-07: the
  answered pruning question's work was already on main as 84fe8e7c1 (`pruneSettledPostReviews`
  in src/review/post-merge-review.ts; docs/invariants.md INV-BT11 pins the rule), so no plan
  was ever needed. The drift and resolution notes are retired with this line in their place;
  the stale `_None yet._` placeholder under `## Planned` (left over from the seeded template,
  stale since the first plan landed) is removed in the same change.

## Done
