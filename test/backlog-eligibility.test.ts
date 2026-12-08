import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { withoutNeedsReviewNotes, withoutRefusalNotes, backlogHolds, backlogInProgress, cancelledClaimNote, eligibleEntries, entryHold, holdMark, holdsBacklogReaders, inProgressMark, isPlanStalled, mergedPrerequisiteRanges, needsReviewNote, refusalNote, refusedEntries, recurrenceWaitDaysLeft, waitingPartRanges, bugfixWaitDate, type EligibleEntry, type EntryHold, stillHeldNote } from "../src/backlog/backlog-eligibility.js";
import { isNeedsReviewNoteLine } from "../src/roles/role-guidance.js";
import { entryKey, plannedPartKeys, prerequisitesMerged, planDependencyProblems, plansReleasedBy, plansWaitingOn, releasedPartsNote, requiredParts, seriesPart, type PartRef } from "../src/backlog/backlog-parts.js";
import { openBugEntries, plannedPlanEntries } from "../src/backlog/backlog.js";
import { openParenthetical, type BacklogEntry } from "../src/backlog/backlog-md.js";
import { saveRunnerState } from "../src/runner/runner-state.js";
import { loadRunnerState } from "../src/runner/runner-state-load.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";

/** Unit coverage for src/backlog/backlog-eligibility.ts (plans, parallel-work-instances,
 * part 2/7): a plan heading's prerequisite clause and the note holds decide which entries a
 * work role may take, and the backlog index renders the same verdicts as marks. */

function entry(title: string, body = ""): BacklogEntry {
  return { title, body };
}

test("entryKey strips the stamp suffix and lowercases, so done/refused stamps leave it unchanged", () => {
  assert.equal(entryKey("Ship it (planned 2026-10-01)"), "ship it");
  assert.equal(entryKey("Ship it (planned 2026-10-01, done 2026-10-02)"), "ship it");
  assert.equal(entryKey("Ship it (reported 2026-10-02)"), "ship it");
  assert.equal(entryKey("Two   spaced\nTitle"), "two spaced title");
});

test("seriesPart reads an entry's own series and part, including the historical lettered parts", () => {
  const ref: PartRef | null = seriesPart(
    "Parallel work instances, part 2/7: mark backlog entries (planned 2026-10-07 by operator)",
  );
  assert.deepEqual(ref, { series: "Parallel work instances", part: "2", of: 7 });
  assert.deepEqual(seriesPart("Legacy, part 2a/3: x"), { series: "Legacy", part: "2a", of: 3 });
  assert.equal(seriesPart("Ship it (planned 2026-10-01)"), null);
});

test("requiredParts reads the trailing parenthetical, expands ranges, and resolves bare refs to the own series", () => {
  assert.deepEqual(
    requiredParts("Worktree pool, part 3/5: x (planned 2026-10-06 by operator; requires part 2/5 landed)"),
    [{ series: "Worktree pool", part: "2", of: 5 }],
  );
  assert.deepEqual(
    requiredParts("Worktree pool, part 4/5: x (planned 2026-10-06 by operator; requires parts 1/5–3/5 landed)"),
    [
      { series: "Worktree pool", part: "1", of: 5 },
      { series: "Worktree pool", part: "2", of: 5 },
      { series: "Worktree pool", part: "3", of: 5 },
    ],
  );
  assert.deepEqual(
    requiredParts(
      "Worktree pool, part 2/5: x (planned 2026-10-06 by operator; requires Disk floor 2/4 and Worktree pool 1/5 landed)",
    ),
    [
      { series: "Disk floor", part: "2", of: 4 },
      { series: "Worktree pool", part: "1", of: 5 },
    ],
  );
  assert.deepEqual(
    requiredParts(
      "Parallel work instances, part 5/7: x (planned 2026-10-07 by operator; requires parts 3/7 and 4/7, Robust conflict landing 2/2 and Worktree pool 4/5 landed)",
    ),
    [
      { series: "Parallel work instances", part: "3", of: 7 },
      { series: "Parallel work instances", part: "4", of: 7 },
      { series: "Robust conflict landing", part: "2", of: 2 },
      { series: "Worktree pool", part: "4", of: 5 },
    ],
  );
  // The historical lettered sub-plans parse too.
  assert.deepEqual(requiredParts("Legacy, part 6/8: x (planned 2026-09-01; requires parts 5a/8 and 5b/8 landed)"), [
    { series: "Legacy", part: "5a", of: 8 },
    { series: "Legacy", part: "5b", of: 8 },
  ]);
});

test("requiredParts reads a corrupt or oversized requires range as no refs, not an unbounded expansion", () => {
  // A digit run past Number's precision is not a safe integer: it reads as no ref, the same
  // degrade an unparseable clause takes, instead of expanding a loop that never ends.
  const corrupt = "Worktree pool, part 4/5: x (planned 2026-12-08 by operator; requires parts 1/5–99999999999999999999/5 landed)";
  assert.deepEqual(requiredParts(corrupt), []);
  // Both ends corrupt, equal: pre-fix `p++` cannot increment past 2^53, so the loop never ends.
  const same = "Worktree pool, part 4/5: x (planned 2026-12-08 by operator; requires parts 99999999999999999999/5–99999999999999999999/5 landed)";
  assert.deepEqual(requiredParts(same), []);
  // A corrupt `of` total reads as no ref too — it could never match a real part's identity.
  assert.deepEqual(
    requiredParts("Worktree pool, part 4/5: x (planned 2026-12-08 by operator; requires part 1/99999999999999999999 landed)"),
    [],
  );
  // A legal-but-huge span over the bound reads as no refs as well.
  const huge = "Worktree pool, part 4/5: x (planned 2026-12-08 by operator; requires parts 1/5–100000/5 landed)";
  assert.deepEqual(requiredParts(huge), []);
  // The bound itself still expands: a span of exactly the max reads every part.
  const atBound = "Worktree pool, part 4/5: x (planned 2026-12-08 by operator; requires parts 1/5–1000/5 landed)";
  const refs = requiredParts(atBound);
  assert.equal(refs.length, 1000);
  assert.deepEqual(refs[0], { series: "Worktree pool", part: "1", of: 5 });
  assert.deepEqual(refs[999], { series: "Worktree pool", part: "1000", of: 5 });
});

test("requiredParts keeps the parts keyword out of a named series and bare refs inherit the clause's last named series", () => {
  // `<Series> parts a/n and b/n`: the keyword stays out of the series and the bare b/n inherits
  // the named series, not the entry's own.
  assert.deepEqual(
    requiredParts("Check-permit priority, part 2/2: x (planned 2026-10-23 by user; requires reviewer-as-role parts 1/4 and 3/4 landed)"),
    [
      { series: "reviewer-as-role", part: "1", of: 4 },
      { series: "reviewer-as-role", part: "3", of: 4 },
    ],
  );
  // `<Series> parts a/n, <Other> b/n`: a bare ref inherits the last named series.
  assert.deepEqual(
    requiredParts("Check-permit priority, part 2/2: x (planned 2026-10-23 by user; requires Disk floor parts 1/2 and 3/4 landed)"),
    [
      { series: "Disk floor", part: "1", of: 2 },
      { series: "Disk floor", part: "3", of: 4 },
    ],
  );
  // The same clause with a second named series directly follows one named range.
  assert.deepEqual(
    requiredParts("Check-permit priority, part 2/2: x (planned 2026-10-23 by user; requires reviewer-as-role parts 1/4, Worktree pool 3/4 landed)"),
    [
      { series: "reviewer-as-role", part: "1", of: 4 },
      { series: "Worktree pool", part: "3", of: 4 },
    ],
  );
  // A named range expands inclusively and still drops the keyword.
  assert.deepEqual(
    requiredParts("Check-permit priority, part 2/2: x (planned 2026-10-23 by user; requires reviewer-as-role parts 1/4–3/4 landed)"),
    [
      { series: "reviewer-as-role", part: "1", of: 4 },
      { series: "reviewer-as-role", part: "2", of: 4 },
      { series: "reviewer-as-role", part: "3", of: 4 },
    ],
  );
  // A named range followed by a bare one inherits the series for both.
  assert.deepEqual(
    requiredParts("Check-permit priority, part 2/2: x (planned 2026-10-23 by user; requires reviewer-as-role parts 1/4–2/4 and 3/4 landed)"),
    [
      { series: "reviewer-as-role", part: "1", of: 4 },
      { series: "reviewer-as-role", part: "2", of: 4 },
      { series: "reviewer-as-role", part: "3", of: 4 },
    ],
  );
});

test("requiredParts returns [] for a clause that does not parse and for a heading with no clause", () => {
  assert.deepEqual(requiredParts("Foo, part 1/2: x (planned 2026-10-01; merge that plan first)"), []);
  assert.deepEqual(requiredParts("Foo, part 1/2: x"), []);
  assert.deepEqual(requiredParts("Foo (planned 2026-10-01; requires something else entirely)"), []);
});

test("requiredParts reads a requires clause that a later appended stamp group no longer shadows", () => {
  // The operator-filing shape: the title already ends in a parenthetical, so appendOperatorEntry
  // appends a SECOND group. A trailing-only read saw only the stamp and dropped the requires
  // clause in the first group (BUGS.md 2026-11-16); the multi-group read keeps it.
  assert.deepEqual(
    requiredParts("S, part 2/2: B (requires S part 1/2 landed) (reported by the user 2026-11-16)"),
    [{ series: "S", part: "1", of: 2 }],
  );
  // A stamp group that opens with a stamp verb keeps the stamp-stripped title readable, so a
  // hand-written heading that folds the clause after the stamp in one group still parses.
  assert.deepEqual(
    requiredParts("S, part 2/2: B (planned 2026-11-16 by operator; requires S part 1/2 landed)"),
    [{ series: "S", part: "1", of: 2 }],
  );
  // A stray `)` in the heading TEXT (an unbalanced closer, e.g. a quoted typo) sits at depth 0
  // before any group opens — ignored, exactly as sibling openParenthetical ignores it — so the
  // real group after it is still read instead of the clause swallowing into a dropped group.
  assert.deepEqual(
    requiredParts('Fix the "a) b" typo, part 2/2: x (planned 2026-11-17 by operator; requires S part 1/2 landed)'),
    [{ series: "S", part: "1", of: 2 }],
  );
});

test("entryHold blocks a part whose requires clause an appended stamp group would otherwise shadow", () => {
  const title = "S, part 2/2: B (requires S part 1/2 landed) (reported by the user 2026-11-16)";
  const hold = entryHold(entry(title), [{ title: "S, part 1/2: A (planned 2026-11-16)", body: "" }]);
  assert.deepEqual(hold, { blockedBy: ["S 1/2"] });
  // With the prerequisite absent the part is ready, exactly as before.
  assert.equal(entryHold(entry(title), []), null);
});

test("entryHold resolves a <Series> parts a/n and b/n clause to the named series, not the entry's own", () => {
  const own = "Check-permit priority, part 2/2: x (requires Disk floor parts 1/4 and 3/4 landed)";
  // Dropped hold: the clause's named prerequisite blocks the plan (before the fix the bare 3/4
  // resolved to the entry's own series, so the real prerequisite never held).
  const hold = entryHold(entry(own), [{ title: "Disk floor, part 1/4: a (planned 2026-10-23)", body: "" }]);
  assert.deepEqual(hold, { blockedBy: ["Disk floor 1/4"] });
  // Self-hold: a chapter of the entry's own series the clause never mentions must not block it.
  assert.equal(
    entryHold(entry(own), [{ title: "Check-permit priority, part 3/4: z (planned 2026-10-23)", body: "" }]),
    null,
  );
  // And with the named prerequisite merged or absent, no hold sticks to the own series.
  assert.equal(entryHold(entry(own), []), null);
});

test("entryHold reports blocked, refused and needs-review, and null when eligible", () => {
  const planned: BacklogEntry[] = [{ title: "Disk floor, part 2/4: x (planned 2026-10-06)", body: "" }];
  const blocked = entryHold(
    entry("Worktree pool, part 2/5: x (planned 2026-10-06; requires Disk floor 2/4 landed)"),
    planned,
  );
  assert.deepEqual(blocked as EntryHold, { blockedBy: ["Disk floor 2/4"] });
  assert.equal(
    entryHold(entry("Worktree pool, part 2/5: x (planned 2026-10-06; requires part 2/5 landed)"), []),
    null,
  );
  assert.equal(entryHold(entry("Bug (reported 2026-10-02)", "**Refused 2026-10-07 by feature: no**"), []), "refused");
  assert.equal(
    entryHold(entry("Plan (planned 2026-10-01)", "**Needs review 2026-10-07 by feature: too large for one run**"), []),
    "needs-review",
  );
  // A plan rejected after its final revision round is written as one Needs-review note carrying
  // the reviewer's objections (gate-notes.ts), so it classifies needs-review, not a separate kind.
  assert.equal(
    entryHold(
      entry("Plan (planned 2026-10-01)", "**Needs review 2026-10-07 by feature: rejected after 2 review rounds**"),
      [],
    ),
    "needs-review",
  );
});

test("hold notes match only as their own line, and an indented note still holds", () => {
  const review = "**Needs review 2026-10-07 by feature: too large for one run**";
  const rejected = "**Needs review 2026-10-07 by feature: rejected after 2 review rounds**";
  // A prefix quoted inside prose is a mention, not a note.
  assert.equal(entryHold(entry("Plan", `the loop appends ${review} under the heading`), []), null);
  assert.equal(entryHold(entry("Plan", `the loop appends ${rejected} under the heading`), []), null);
  // Written on its own line — indented or not — it is the note it looks like.
  assert.equal(entryHold(entry("Plan", `body\n${review}`), []), "needs-review");
  assert.equal(entryHold(entry("Plan", `body\n  ${rejected}`), []), "needs-review");
});

test("a body mentioning 'requires' never blocks — only the heading's clause does", () => {
  assert.equal(entryHold(entry("Foo (planned 2026-10-01)", "This requires part 1/2 landed eventually."), []), null);
});

test("isPlanStalled is false for by-bugfix and by-director notes and keeps its true results", () => {
  // No note at all: not stalled with the plan role.
  assert.equal(isPlanStalled(entry("Plan (planned 2026-10-01)", "body")), false);
  // The feature role's too-large note parks with the plan role.
  assert.equal(
    isPlanStalled(entry("Plan (planned 2026-10-01)", "**Needs review 2026-10-07 by feature: too large for one run**")),
    true,
  );
  // A final-round rejection is plan-role work too.
  assert.equal(
    isPlanStalled(entry("Plan (planned 2026-10-01)", "**Needs review 2026-10-07 by feature: rejected after 2 review rounds**")),
    true,
  );
  // The bugfix role's wait-for-the-next-failure note is selfcheck's, not the plan role's.
  assert.equal(
    isPlanStalled(entry("Bug (reported 2026-10-02)", "**Needs review 2026-10-08 by bugfix: the next failure's message**")),
    false,
  );
  // The director's user fallback (the director-request handoff's final park) is not plan-role
  // work either: the director already reviewed it and the note names what the user decides.
  assert.equal(
    isPlanStalled(entry("Bug (reported 2026-10-02)", "**Needs review 2026-10-08 by director: user must pick a model**")),
    false,
  );
});

test("a Needs-review note parks the entry as needs-review at any held count", () => {
  assert.equal(entryHold(entry("Plan", `**Needs review 2026-10-23 by feature: too large for one run**`), []), "needs-review");
  assert.equal(entryHold(entry("Plan", `**Needs review 2026-10-23 by feature: too large for one run (held 3)**`), []), "needs-review");
  assert.equal(holdMark("needs-review"), " [blocked: needs review]");
});
// A model dropping the bold span still writes the note (BUGS.md 2026-11-11): the widened
// predicate must hold the entry and lift the note on release, exactly as the bold template
// does, so a span-less hold is never invisible to the eligibility/release readers.
test("a span-less Needs-review note holds the entry and lifts on release", () => {
  const bare = `Needs review 2026-11-11 by feature: plan defect — the approach is wrong`;
  assert.equal(isNeedsReviewNoteLine(bare), true);
  assert.equal(entryHold(entry("Plan", bare), []), "needs-review");
  assert.equal(isPlanStalled(entry("Plan", bare)), true);
  assert.equal(needsReviewNote(bare), bare);
  assert.deepEqual(withoutNeedsReviewNotes(["### Plan", "", bare, "", "body"]), ["### Plan", "", "body"]);
});
// The span-less bugfix wait is a wait for the next failure (awaiting-recurrence), not a
// plan-role hold — the widened BUGFIX_WAIT_RE must read its date off a span-less note so
// tumwater lifts/closes it on schedule instead of stranding the entry as needs-review.
test("a span-less bugfix wait note reads as awaiting-recurrence with its date", () => {
  const bare = `Needs review 2026-11-11 by bugfix: the next failure's message`;
  assert.equal(entryHold(entry("Bug", bare), []), "awaiting-recurrence");
  assert.equal(bugfixWaitDate(bare), "2026-11-11");
});
// A wait stamp the digit-shape regex admits but the calendar rejects (2026-13-01) must read
// the full quiet days, never NaN: one NaN here would print a false `(closes now unless it
// recurs)` tail in the bug list (NaN >= 1 is false).
test("recurrenceWaitDaysLeft counts down from the quiet days and never yields NaN", () => {
  const now = Date.parse("2026-10-13");
  const waited = `**Needs review 2026-10-10 by bugfix: the next failure's message**`;
  assert.equal(recurrenceWaitDaysLeft(waited, now), 4);
  const invalid = `**Needs review 2026-13-01 by bugfix: the next failure's message**`;
  assert.equal(recurrenceWaitDaysLeft(invalid, now), 7);
  assert.equal(recurrenceWaitDaysLeft("no wait note here", now), null);
});
// The director-handoff machine hold (BUGS.md 2026-11-11): a `**Director handoff <date>**`
// marker in the entry body holds it for the director so a model that would misread the prose
// does not keep it eligible; the director's Progress or Needs-review line clears it.
test("a director handoff marker holds the entry until the director's note clears it", () => {
  assert.equal(entryHold(entry("Bug", "**Director handoff 2026-11-11**"), []), "with-director");
  // Resolved: a Progress line below the marker.
  assert.equal(entryHold(entry("Bug", "**Director handoff 2026-11-11**\n**Progress 2026-11-12 by director: resolved**"), []), null);
  // Parked: a by-director Needs-review note reads as needs-review (a different branch),
  // not with-director.
  assert.equal(entryHold(entry("Bug", "**Director handoff 2026-11-11**\n**Needs review 2026-11-12 by director: needs a call**"), []), "needs-review");
  // A prose mention of the director is not a marker.
  assert.equal(entryHold(entry("Bug", "handed off to the director yesterday"), []), null);
  assert.equal(holdMark("with-director"), " [blocked: with the director]");
});
// A prose mention of "Needs review" with no stamp date is never a hold (the existing line-
// prefix rule, now date-anchored): the charter's `…**Needs review …**` phrase and a quoted
// template carry no date, so they must not hold an entry.
test("a prose mention of Needs review with no date never holds", () => {
  assert.equal(isNeedsReviewNoteLine("**Needs review <YYYY-MM-DD> by feature: plan defect — <objection>**"), false);
  assert.equal(isNeedsReviewNoteLine("skip entries already carrying a **Needs review …** note"), false);
  assert.equal(isNeedsReviewNoteLine("do not park it with a Needs review note"), false);
  assert.equal(entryHold(entry("Plan", "do not park it with a Needs review note"), []), null);
});

test("eligibleEntries drops held entries, keeps file order, and attaches the index line ranges", () => {
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    [
      "# Plans", // 1
      "## Planned", // 2
      "### Prereq, part 1/2: base (planned 2026-10-01)", // 3
      "body", // 4
      "### Later, part 2/2: x (planned 2026-10-02; requires Prereq 1/2 landed)", // 5
      "body", // 6
      "### Ready (planned 2026-10-03)", // 7
      "body", // 8
      "## Done", // 9
      "_None._", // 10
    ].join("\n"),
  );
  const eligible: EligibleEntry[] = eligibleEntries(dir, "feature");
  assert.deepEqual(eligible, [
    { key: "prereq, part 1/2: base", title: "Prereq, part 1/2: base (planned 2026-10-01)", start: 3, end: 4 },
    { key: "ready", title: "Ready (planned 2026-10-03)", start: 7, end: 8 },
  ]);
});

test("holdMark renders each hold as its bracket tag and the empty string when eligible", () => {
  assert.equal(holdMark(null), "");
  assert.equal(holdMark("refused"), " [blocked: refused]");
  assert.equal(holdMark("needs-review"), " [blocked: needs review]");
  assert.equal(holdMark({ blockedBy: ["Prereq 1/2", "Disk floor 2/4"] }), " [blocked: requires Prereq 1/2, Disk floor 2/4]");
});

test("backlogHolds marks plans and bugs parallel to the payload, leaving an eligible entry null", () => {
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    [
      "# Plans",
      "## Planned",
      "### Base, part 1/2: x (planned 2026-10-01)",
      "body",
      "### Later, part 2/2: y (planned 2026-10-02; requires Base 1/2 landed)",
      "body",
      "### Needs a look (planned 2026-10-03)",
      "**Needs review 2026-10-07 by feature: too large for one run**",
      "### Ready (planned 2026-10-04)",
      "body",
      "## Done",
      "_None._",
    ].join("\n"),
  );
  fs.writeFileSync(
    path.join(dir, "BUGS.md"),
    [
      "# Bugs",
      "## Open",
      "### Refused one (reported 2026-10-02)",
      "**Refused 2026-10-07 by bugfix: not reproducible**",
      "### Real (reported 2026-10-02)",
      "Repro.",
      "## Fixed",
      "_None._",
    ].join("\n"),
  );
  assert.deepEqual(backlogHolds(dir), {
    plans: [null, { blockedBy: ["Base 1/2"] }, "needs-review", null],
    bugs: ["refused", null],
  });
});

test("eligibleEntries reads BUGS.md's Open section for bugfix and drops a refused bug", () => {
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "BUGS.md"),
    [
      "# Bugs", // 1
      "## Open", // 2
      "### Real (reported 2026-10-02)", // 3
      "Repro.", // 4
      "### Refused one (reported 2026-10-02)", // 5
      "**Refused 2026-10-07 by bugfix: not reproducible**", // 6
      "## Fixed", // 7
      "_None._", // 8
    ].join("\n"),
  );
  assert.deepEqual(eligibleEntries(dir, "bugfix"), [
    { key: "real", title: "Real (reported 2026-10-02)", start: 3, end: 4 },
  ]);
});

test("eligibleEntries holds a plan another role's base has claimed, but keeps the owner's own claim", () => {
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    "# Plans\n## Planned\n### Volume slider (planned 2026-10-09)\nDrive it through the backend.\n## Done\n_None._\n",
  );
  // `feature` takes the plan the way a real run does (a queued merge keeps its claim until the
  // move tunes into main); a second plan-consuming role must not be handed the same entry.
  const owner = {
    ...loadRunnerState(dir, "feature"),
    claim: { file: "PLANS.md", key: "volume slider", title: "Volume slider", at: 1, source: "assigned" } as const,
  };
  saveRunnerState(dir, owner);
  // The owner's own base keeps the plan eligible (its release rules run unchanged)…
  assert.deepEqual(eligibleEntries(dir, "feature").map((e) => e.key), ["volume slider"]);
  // …while another base reads it as taken, so `improve` cannot re-implement it.
  assert.deepEqual(eligibleEntries(dir, "improve"), []);
  // A same-base sibling is also unaffected: the scheduling pass's own heldKeys owns that hold.
  assert.deepEqual(eligibleEntries(dir, "feature-2").map((e) => e.key), ["volume slider"]);
});

test("eligibleEntries holds a plan claimed by a parallel-work instance against every other base", () => {
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    "# Plans\n## Planned\n### Volume slider (planned 2026-10-09)\nDrive it through the backend.\n## Done\n_None._\n",
  );
  // The claim comes from the parallel-work instance `feature-2`, whose state file lives at
  // .tumwater/state/feature-2.json — outside the built-in catalog allRoleIds enumerates. It
  // must still hold the plan against every other base, or `improve` re-implements it.
  const owner = {
    ...loadRunnerState(dir, "feature-2"),
    claim: { file: "PLANS.md", key: "volume slider", title: "Volume slider", at: 1, source: "assigned" } as const,
  };
  saveRunnerState(dir, owner);
  // Another base reads the instance's claim as in flight…
  assert.deepEqual(eligibleEntries(dir, "improve"), []);
  // …while the instance's own base keeps it eligible for its release rules.
  assert.deepEqual(eligibleEntries(dir, "feature").map((e) => e.key), ["volume slider"]);
});

test("eligibleEntries caches an unchanged PLANS.md and re-reads a changed one", (t) => {
  const dir = tmpdir();
  const plans = path.join(dir, "PLANS.md");
  fs.writeFileSync(plans, "# Plans\n## Planned\n### Alpha (planned 2026-10-01)\nBody.\n## Done\n_None._\n");
  assert.deepEqual(eligibleEntries(dir, "feature").map((e) => e.key), ["alpha"]);

  // Cache hit: the file's stat is unchanged, so a repeat poll must serve the cached ranges
  // without re-reading the whole file. Count only this file's reads.
  const original = fs.readFileSync.bind(fs);
  let reads = 0;
  t.mock.method(fs, "readFileSync", ((...args: unknown[]) => {
    if (args[0] === plans) reads++;
    return original(...(args as [string | URL, "utf8"]));
  }) as typeof fs.readFileSync);
  try {
    assert.deepEqual(eligibleEntries(dir, "feature").map((e) => e.key), ["alpha"]);
  } finally {
    t.mock.restoreAll();
  }
  assert.equal(reads, 0, "an unchanged backlog file must not be re-read");

  // A larger rewrite guarantees a new size (and mtime) even on a filesystem with coarse
  // clocks, so the stat-keyed cache must miss and the fresh walk must yield the new entry.
  fs.writeFileSync(plans, "# Plans\n## Planned\n### Beta (planned 2026-10-02)\nA longer body line.\n## Done\n_None._\n");
  assert.deepEqual(eligibleEntries(dir, "feature").map((e) => e.key), ["beta"]);
});

test("backlogHolds caches an unchanged stat pair without re-running the readers, and re-derives when either file changes", (t) => {
  const dir = tmpdir();
  const plans = path.join(dir, "PLANS.md");
  const bugs = path.join(dir, "BUGS.md");
  fs.writeFileSync(plans, "# Plans\n## Planned\n### Alpha, part 1/2: x (planned 2026-10-01)\nbody\n## Done\n_None._\n");
  fs.writeFileSync(bugs, "# Bugs\n## Open\n### Real (reported 2026-10-02)\nRepro.\n## Fixed\n_None._\n");

  // Warm the holds cache: the first poll derives and caches both files' holds.
  assert.deepEqual(backlogHolds(dir), { plans: [null], bugs: [null] });

  // A repeat poll with unchanged files must be served from the holds cache without re-running
  // either reader — the 1-second /api/status poll and every status repaint hit this path. Both
  // readers are themselves stat-cached, so the only way the holds cache's win shows is by
  // counting whether the derivation re-invokes them at all on an unchanged stat pair.
  let planCalls = 0;
  let bugCalls = 0;
  t.mock.method(holdsBacklogReaders, "plannedPlanEntries", (r: string) => {
    planCalls++;
    return plannedPlanEntries(r);
  });
  t.mock.method(holdsBacklogReaders, "openBugEntries", (r: string) => {
    bugCalls++;
    return openBugEntries(r);
  });
  try {
    assert.deepEqual(backlogHolds(dir), { plans: [null], bugs: [null] });
  } finally {
    t.mock.restoreAll();
  }
  assert.equal(planCalls, 0, "an unchanged stat pair must not re-run the plans reader");
  assert.equal(bugCalls, 0, "an unchanged stat pair must not re-run the bugs reader");

  // A larger rewrite guarantees a new size (and mtime), so the stat-keyed cache must miss and
  // the fresh walk must yield the new hold.
  fs.writeFileSync(plans, "# Plans\n## Planned\n### Alpha, part 1/2: x (planned 2026-10-01; requires parts 1/2 landed)\nbody with a much longer line to guarantee a new size\n## Done\n_None._\n");
  assert.deepEqual(backlogHolds(dir), { plans: [{ blockedBy: ["Alpha 1/2"] }], bugs: [null] });
});

test("refusalNote returns the note line without its bold markers, and null for a mid-line mention", () => {
  assert.equal(
    refusalNote("intro\n  **Refused 2026-10-12 by feature: too big**\nmore"),
    "Refused 2026-10-12 by feature: too big",
  );
  assert.equal(refusalNote("prose quoting **Refused 2026-10-12 by x: y** inline"), null);
  assert.equal(refusalNote(""), null);
});

const WRAPPED = "Op writes, part 2/2: x (planned 2026-10-12 by plan; requires part 1/2 landed. It reuses part 1/2's module:";

test("requiredParts reads a parenthetical left open by a wrapped heading", () => {
  assert.deepEqual(requiredParts(WRAPPED), [{ series: "Op writes", part: "1", of: 2 }]);
  assert.deepEqual(requiredParts("Foo, part 1/2: x"), []);
});

test("entryHold blocks a wrapped heading while its prerequisite is planned", () => {
  const planned: BacklogEntry[] = [{ title: "Op writes, part 1/2: y (planned 2026-10-12)", body: "" }];
  assert.deepEqual(entryHold(entry(WRAPPED), planned), { blockedBy: ["Op writes 1/2"] });
  assert.equal(entryHold(entry(WRAPPED), []), null);
});

test("openParenthetical returns the outermost group still open", () => {
  assert.equal(openParenthetical("a (b) c"), "");
  assert.equal(openParenthetical("a (b (c))"), "");
  assert.equal(openParenthetical("no parens"), "");
  assert.equal(openParenthetical("a (b (c) d"), "b (c) d");
  assert.equal(openParenthetical("a) b (c"), "c");
});

test("prerequisitesMerged returns the refs only when none is still planned", () => {
  const title = "S, part 2/2: x (planned 2026-10-12; requires part 1/2 landed)";
  const refs = [{ series: "S", part: "1", of: 2 }];
  assert.deepEqual(prerequisitesMerged(title, new Set()), refs);
  const planned = plannedPartKeys([{ title: "S, part 1/2: y", body: "" }]);
  assert.deepEqual(prerequisitesMerged(title, planned), []);
  assert.deepEqual(prerequisitesMerged("S, part 2/2: x (planned 2026-10-12)", new Set()), []);
  assert.deepEqual(prerequisitesMerged("S, part 2/2: x (planned 2026-10-12; requires part 1/2 landed. More", new Set()), refs);
});

test("withoutRefusalNotes drops Refused note lines and the blank line after one between blanks", () => {
  const note = "**Refused 2026-10-12 by feature: x**";
  assert.deepEqual(withoutRefusalNotes(["### t", "", note, "", "**Goal.** g"]), ["### t", "", "**Goal.** g"]);
  assert.deepEqual(withoutRefusalNotes(["### t", "", `  ${note}`, "", "**Goal.** g"]), ["### t", "", "**Goal.** g"]);
  assert.deepEqual(withoutRefusalNotes(["### t", note, "g"]), ["### t", "g"]);
  const kept = ["### t", "see **Refused 2026** here", "**Needs review 2026-10-12 by feature: big**"];
  assert.deepEqual(withoutRefusalNotes(kept), kept);
});

test("planDependencyProblems does not dangle a <Series> parts a/n and b/n clause", () => {
  const e = (title: string): BacklogEntry => ({ title, body: "" }) as BacklogEntry;
  const plan = "Check-permit priority, part 2/2: x (requires reviewer-as-role parts 1/4 and 3/4 landed)";
  // Both refs resolve to the reviewer-as-role series, so with them done nothing dangles and no
  // self ref to Check-permit priority appears.
  const done = ["reviewer-as-role, part 1/4: a (done 2026-10-23)", "reviewer-as-role, part 3/4: b (done 2026-10-23)"];
  assert.deepEqual(planDependencyProblems([e(plan)], done).dangling, []);
  // When the named prerequisite is missing, only it dangles — never the entry's own series.
  assert.deepEqual(planDependencyProblems([e(plan)], []).dangling, [
    { title: plan, ref: "reviewer-as-role 1/4" },
    { title: plan, ref: "reviewer-as-role 3/4" },
  ]);
});

test("planDependencyProblems flags a still-planned prerequisite named without a requires clause", () => {
  const e = (title: string): BacklogEntry => ({ title, body: "" }) as BacklogEntry;
  const b = "S, part 2/2: b (planned 2026-10-14 by plan; blocked by part 1/2 above)";
  assert.deepEqual(planDependencyProblems([e("S, part 1/2: a"), e(b)], []).misworded, [{ title: b, ref: "S 1/2" }]);
  assert.deepEqual(planDependencyProblems([e(b)], ["S, part 1/2: a (done 2026-10-01)"]).misworded, []);
  const held = "S, part 2/2: b (requires part 1/2 landed; after part 1/2)"; // vocabulary-ok: PLANS.md heading syntax
  assert.deepEqual(planDependencyProblems([e("S, part 1/2: a"), e(held)], []).misworded, []);
  assert.deepEqual(planDependencyProblems([e("S, part 1/2: a"), e("Plain plan (after part 1/2)")], []).misworded, []);
  // a duplicated title's same misworded ref is reported once, not once per occurrence:
  // the dedup spans the whole planned list, matching the pre-split behavior
  assert.deepEqual(planDependencyProblems([e("S, part 1/2: a"), e(b), e(b)], []).misworded, [{ title: b, ref: "S 1/2" }]);
  // the verb may sit in an earlier group than the appended operator stamp: a trailing-only read
  // saw only the stamp group and reported nothing, leaving the misworded part unheld and unwarned
  const stamped = "S, part 2/2: b (planned 2026-10-14 by plan; blocked by part 1/2 above) (reported by the user 2026-10-14)";
  assert.deepEqual(planDependencyProblems([e("S, part 1/2: a"), e(stamped)], []).misworded, [{ title: stamped, ref: "S 1/2" }]);
});

test("planDependencyProblems finds dangling refs, unparsed clauses and cycles", () => {
  const e = (title: string): BacklogEntry => ({ title, body: "" }) as BacklogEntry;
  const done = ["S, part 1/3: a (done 2026-10-01)"];
  const ok = planDependencyProblems([e("S, part 2/3: b (requires part 1/3 landed)")], done);
  assert.deepEqual(ok, { cycle: null, dangling: [], unparsed: [], misworded: [] });
  const dangling = planDependencyProblems([e("S, part 2/3: b (requires T 1/3 landed)")], done);
  assert.deepEqual(dangling.dangling, [{ title: "S, part 2/3: b (requires T 1/3 landed)", ref: "T 1/3" }]);
  const unparsed = planDependencyProblems([e("Plain plan (requires part 1/2 landed)")], []);
  assert.deepEqual(unparsed.unparsed, ["Plain plan (requires part 1/2 landed)"]);
  const cyc = planDependencyProblems([
    e("S, part 1/2: a (requires part 2/2 landed)"),
    e("S, part 2/2: b (requires part 1/2 landed)"),
  ], []);
  assert.deepEqual(cyc.cycle, ["S 1/2", "S 2/2", "S 1/2"]);
  const self = planDependencyProblems([e("S, part 1/2: a (requires part 1/2 landed)")], []);
  assert.deepEqual(self.cycle, ["S 1/2", "S 1/2"]);
  assert.deepEqual(planDependencyProblems([e("Free plan")], []), { cycle: null, dangling: [], unparsed: [], misworded: [] });
});

test("planDependencyProblems: a requires clause naming a retired part dangles; the done one does not", () => {
  const e = (title: string): BacklogEntry => ({ title, body: "" }) as BacklogEntry;
  const dependent = "S, part 2/2: b (requires S part 1/2 landed)"; // vocabulary-ok: PLANS.md heading syntax
  // A done prerequisite counts as known: nothing dangles.
  assert.deepEqual(
    planDependencyProblems([e(dependent)], ["S, part 1/2: a (planned 2026-11-01, done 2026-11-03)"]).dangling,
    [],
  );
  // A retired prerequisite was never built: the clause is dangling.
  assert.deepEqual(
    planDependencyProblems([e(dependent)], ["S, part 1/2: a (planned 2026-11-01, retired 2026-11-04)"]).dangling,
    [{ title: dependent, ref: "S 1/2" }],
  );
  // The retired shape with the em-dash delimiter dangles too.
  assert.deepEqual(
    planDependencyProblems([e(dependent)], ["S, part 1/2: a (planned 2026-11-01) — retired 2026-11-04"]).dangling,
    [{ title: dependent, ref: "S 1/2" }],
  );
});

test("backlogInProgress names the runner holding each entry's claim; inProgressMark labels it", () => {
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    "# Plans\n## Planned\n### Volume slider (planned 2026-10-09)\nA.\n### Mute button (planned 2026-10-09)\nB.\n## Done\n_None._\n",
  );
  fs.writeFileSync(path.join(dir, "BUGS.md"), "# Bugs\n## Open\n### Crash on start (reported 2026-10-09)\nC.\n## Fixed\n_None._\n");
  assert.deepEqual(backlogInProgress(dir), { plans: [null, null], bugs: [null] });
  const claim = (key: string, title: string, file: "PLANS.md" | "BUGS.md") =>
    ({ file, key, title, at: 1, source: "assigned" }) as const;
  saveRunnerState(dir, { ...loadRunnerState(dir, "feature-2"), claim: claim("volume slider", "Volume slider", "PLANS.md") });
  saveRunnerState(dir, { ...loadRunnerState(dir, "bugfix"), claim: claim("crash on start", "Crash on start", "BUGS.md") });
  assert.deepEqual(backlogInProgress(dir), { plans: ["feature-2", null], bugs: ["bugfix"] });
  assert.equal(inProgressMark(null), "");
  assert.equal(inProgressMark("feature-2"), " [working on it: feature #2]");
});

test("cancelledClaimNote is empty unclaimed and names the role and the abort command", () => {
  assert.equal(cancelledClaimNote(null), "");
  const note = cancelledClaimNote("feature-2");
  assert.ok(note.includes("feature #2 is still working on it"), note);
  assert.ok(note.includes("`tumwater abort --role feature-2`"), note);
});

test("plansWaitingOn follows requires clauses transitively and stops on a cycle", () => {
  const entry = (title: string): BacklogEntry => ({ title, body: "" } as BacklogEntry);
  const planned = [
    "S, part 1/3: a",
    "S, part 2/3: b (requires part 1/3 landed)",
    "S, part 3/3: c (requires part 2/3 landed)",
    "Other",
    "T, part 1/1: d (requires S 1/3 landed)",
  ].map(entry);
  assert.equal(requiredParts(planned[1]!.title).length, 1);
  assert.deepEqual(plansWaitingOn(planned, 0), [1, 2, 4]);
  assert.deepEqual(plansWaitingOn(planned, 2), []);
  assert.deepEqual(plansWaitingOn(planned, 3), []);
  const cycle = [
    "X, part 1/2: a (requires part 2/2 landed)",
    "X, part 2/2: b (requires part 1/2 landed)",
  ].map(entry);
  assert.deepEqual(plansWaitingOn(cycle, 0), [1]);
});

test("mergedPrerequisiteRanges names each merged prerequisite's newest Done entry", () => {
  const dir = tmpdir();
  const c = "S, part 3/3: c (requires parts 1/3–2/3 landed)";
  const lines = [
    "# Plans", "## Planned", `### ${c}`, "body c", "## Done",
    "### s, part 2/3: b (done 2026-10-16)", "body b",
    "### S, part 1/3: a (done 2026-10-15)", "body a",
    "### S, part 1/3: a-old (done 2026-10-01)", "body old",
  ];
  fs.writeFileSync(path.join(dir, "PLANS.md"), lines.join("\n") + "\n");
  const got = mergedPrerequisiteRanges(dir, c);
  assert.deepEqual(
    got.map((e) => [e.title, e.start, e.end]),
    [
      ["S, part 1/3: a (done 2026-10-15)", 8, 9],
      ["s, part 2/3: b (done 2026-10-16)", 6, 7],
    ],
  );
  assert.deepEqual(mergedPrerequisiteRanges(dir, "Plain"), []);
  assert.deepEqual(mergedPrerequisiteRanges(dir, "S, part 3/3: c (requires part 9/9 landed)"), []);
  assert.deepEqual(mergedPrerequisiteRanges(tmpdir(), c), []);
});

test("mergedPrerequisiteRanges skips a retired Done entry and names the built survivor", () => {
  // A retired part was never built, so the assignment prompt must not call it an already-merged
  // prerequisite. With a built copy of the same part beside it, the built entry is still named.
  const dir = tmpdir();
  const c = "S, part 3/3: c (requires part 1/3 landed)";
  const lines = [
    "# Plans", "## Planned", `### ${c}`, "body c", "## Done",
    "### S, part 1/3: a (planned 2026-10-01, retired 2026-10-05)", "retired body",
    "### S, part 1/3: a (planned 2026-09-20, done 2026-09-25)", "built body",
  ];
  fs.writeFileSync(path.join(dir, "PLANS.md"), lines.join("\n") + "\n");
  assert.deepEqual(
    mergedPrerequisiteRanges(dir, c).map((e) => e.title),
    ["S, part 1/3: a (planned 2026-09-20, done 2026-09-25)"],
  );
  // Only a retired copy exists: nothing reads as a merged prerequisite.
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    ["# Plans", "## Planned", `### ${c}`, "body c", "## Done",
      "### S, part 1/3: a (planned 2026-10-01, retired 2026-10-05)", "retired body"].join("\n") + "\n",
  );
  assert.deepEqual(mergedPrerequisiteRanges(dir, c), []);
});

test("waitingPartRanges names the planned parts that wait on an entry, with their ranges", () => {
  const dir = tmpdir();
  const lines = [
    "# Plans", "## Planned",
    "### S, part 1/3: a", "body a",
    "### Unrelated plan", "body u",
    "### S, part 2/3: b (requires part 1/3 landed)", "body b",
    "### S, part 3/3: c (requires part 2/3 landed)", "body c",
    "## Done", "_None._",
  ];
  fs.writeFileSync(path.join(dir, "PLANS.md"), lines.join("\n") + "\n");
  assert.deepEqual(
    waitingPartRanges(dir, "S, part 1/3: a").map((e) => [e.title, e.start, e.end]),
    [
      ["S, part 2/3: b (requires part 1/3 landed)", 7, 8],
      ["S, part 3/3: c (requires part 2/3 landed)", 9, 10],
    ],
  );
  assert.deepEqual(waitingPartRanges(dir, "S, part 3/3: c (requires part 2/3 landed)"), []);
  assert.deepEqual(waitingPartRanges(dir, "Unrelated plan"), []);
  assert.deepEqual(waitingPartRanges(dir, "Not there"), []);
  assert.deepEqual(waitingPartRanges(tmpdir(), "S, part 1/3: a"), []);
});

test("refusedEntries lists the refused plans then the refused bugs, and [] with no backlog files", () => {
  const empty = tmpdir();
  assert.deepEqual(refusedEntries(empty), []);
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    [
      "# Plans",
      "## Planned",
      "### Ready (planned 2026-10-04)",
      "body",
      "### Dead plan (planned 2026-10-03)",
      "**Refused 2026-10-07 by feature: no**",
      "### Needs a look (planned 2026-10-03)",
      "**Needs review 2026-10-07 by feature: too large for one run**",
      "## Done",
      "_None._",
    ].join("\n"),
  );
  fs.writeFileSync(
    path.join(dir, "BUGS.md"),
    [
      "# Bugs",
      "## Open",
      "### Live (reported 2026-10-02)",
      "Repro.",
      "### Dead bug (reported 2026-10-02)",
      "**Refused 2026-10-07 by bugfix: not reproducible**",
      "## Fixed",
      "_None._",
    ].join("\n"),
  );
  assert.deepEqual(refusedEntries(dir), [
    { file: "plans", index: 1, title: "Dead plan (planned 2026-10-03)" },
    { file: "bugs", index: 1, title: "Dead bug (reported 2026-10-02)" },
  ]);
});

test("withoutNeedsReviewNotes drops every Needs-review note line and keeps the rest", () => {
  const lines = [
    "### Plan (planned 2026-10-03)",
    "",
    "**Needs review 2026-10-07 by feature: too large for one run**",
    "",
    "**Needs review 2026-10-08 by feature: too large for one run**",
    "",
    "**Goal.** g",
  ];
  assert.deepEqual(withoutNeedsReviewNotes(lines), [
    "### Plan (planned 2026-10-03)",
    "",
    "**Goal.** g",
  ]);
  // A note that still carries the legacy `(held N)` tag drops its `**Previously held N−1**`
  // marker too, so a release leaves no surviving marker orphaned behind it.
  const legacy = [
    "### Plan (planned 2026-10-03)",
    "",
    "**Needs review 2026-10-08 by feature: too large for one run (held 8)**",
    "**Previously held 7**",
    "",
    "**Goal.** g",
  ];
  assert.deepEqual(withoutNeedsReviewNotes(legacy), [
    "### Plan (planned 2026-10-03)",
    "",
    "**Goal.** g",
  ]);
  // A flat note (the current writer emits no `(held N)` tag) drops the legacy marker beside
  // it too, so a release leaves no orphan even without a tag to pair them by.
  const flat = [
    "### Plan (planned 2026-10-03)",
    "",
    "**Needs review 2026-10-08 by feature: too large for one run**",
    "",
    "**Previously held 1**",
    "",
    "**Goal.** g",
  ];
  assert.deepEqual(withoutNeedsReviewNotes(flat), [
    "### Plan (planned 2026-10-03)",
    "",
    "**Goal.** g",
  ]);
  const untagged = ["### Plan (planned 2026-10-03)", "body"];
  assert.deepEqual(withoutNeedsReviewNotes(untagged), untagged);
});

test("plansReleasedBy lists only direct dependents of a cancelled part, by post-cancel position", () => {
  const entry = (title: string): BacklogEntry => ({ title, body: "" } as BacklogEntry);
  const afterCancel = [
    "Other (planned 2026-10-01)",
    "S, part 2/3: b (planned 2026-10-02; requires part 1/3 landed)",
    "S, part 3/3: c (planned 2026-10-02; requires part 2/3 landed)",
  ].map(entry);
  assert.deepEqual(plansReleasedBy(afterCancel, "S, part 1/3: a (planned 2026-10-01)"), [
    { position: 2, title: "S, part 2/3: b" },
  ]);
  assert.deepEqual(plansReleasedBy(afterCancel, "Not a series (planned 2026-10-01)"), []);
  const stillCarried = [...afterCancel, entry("S, part 1/3: a again (planned 2026-10-03)")];
  assert.deepEqual(plansReleasedBy(stillCarried, "S, part 1/3: a (planned 2026-10-01)"), []);
});

test("releasedPartsNote words none, one and several released parts", () => {
  const tail = " — cancel what cannot stand alone with `tumwater plan --cancel <n>`";
  assert.equal(releasedPartsNote([]), "");
  assert.equal(
    releasedPartsNote([{ position: 4, title: "A" }]),
    `plan #4 required it and no longer waits on it: A${tail}`,
  );
  assert.equal(
    releasedPartsNote([{ position: 4, title: "A" }, { position: 6, title: "B" }]),
    `plans #4, #6 required it and no longer wait on them: A; B${tail}`,
  );
});

test("stillHeldNote words a hold as holdMark does and is empty for none", () => {
  assert.equal(stillHeldNote(null), "");
  assert.equal(
    stillHeldNote({ blockedBy: ["Export series 1/2"] }),
    "still held [blocked: requires Export series 1/2]: no role takes it until that clears",
  );
  assert.equal(stillHeldNote("needs-review"), "still held [blocked: needs review]: no role takes it until that clears");
});
