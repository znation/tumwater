import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { checkBacklogHeadings, checkDuplicateOpenBugs, checkFixClaims, checkPlanDependencies, checkStalledEntries, checkStrandedPlans, checkStrayPlaceholders, checkValidationGaps, fixClaimProblems, planDependencyProblem } from "../src/doctor/doctor-backlog-plans.js";
import { fixedRecordsToCheck, FIX_CLAIMS_CHECKED } from "../src/doctor/doctor-backlog.js";
import { checkDuplicateOpenQuestions, checkHeldBugs, checkRefusedEntries, checkRegressedFixes, checkStaleBugs, checkStaleQuestions, failureMentions, quotedTestName } from "../src/doctor/doctor-backlog-bugs.js";
import { checkPostReviews, atRiskPostReviews, atRiskPostReviewsPhrase, POST_REVIEW_AT_RISK_FAILURES, checkStalePrompts, checkStaleQueuedMerges, checkUncommittedBacklog, commitUncommittedBacklog, dirtyBacklogFiles, mergeWaitPhrase, backlogCommitLines, backlogCommitMessage } from "../src/doctor/doctor-backlog.js";
import type { DirtyBacklogFiles } from "../src/doctor/doctor-backlog.js";
import { logEvent } from "../src/events/events.js";
import { dateOf } from "./helpers/oracles.js";
import { FLAKY_WARNING_PREFIX, MERGE_FLAKY_WARNING_PREFIX } from "../src/review/known-flakes.js";
import type { HarnessEvent } from "../src/events/events.js";
import { writeMergeMarker } from "../src/merge/merge-slot.js";
import { enqueueRolePrompt } from "../src/inbox/inbox.js";
import { postReviewPath } from "../src/paths.js";
import { mergeRefName } from "../src/paths.js";
import { writeJsonFile } from "../src/files/json-files.js";
import { POST_REVIEW_FAILURE_LIMIT } from "../src/review/post-merge-review.js";
import { shortSpanPhrase } from "../src/text/phrases.js";
import { stampedSubject } from "../src/run/commit-message.js";
import { makeRepo, seedCommit, sh, tmpdir, headSha } from "./fixtures/repo-fixtures.js";
import { execFileSync } from "node:child_process";
import { vanishOnReadFile } from "./helpers/fs-faults.js";

// Unit coverage for the doctor's per-document backlog checks (split across
// src/doctor/doctor-backlog-plans.ts, doctor-backlog-bugs.ts and the shared-helper/queue
// module doctor-backlog.ts): the checks that read the tracked
// Markdown backlog rather than the environment. The environment checks' own coverage lives in
// test/doctor-checks.test.ts (the model-readiness checks in
// test/doctor-model-checks.test.ts); report composition, rendering, and
// the CLI wiring (`tumwater doctor` exit codes through main()) are pinned in
// test/doctor.test.ts, and the fixtures those files share live in test/fixtures/doctor-fixtures.ts.

// checkFixClaims — the standalone false-fix detector: the newest Fixed records of BUGS.md are
// re-verified against the tree with src/verdict/fix-claim.ts's parsing (the document shapes below
// follow test/fix-claim.test.ts). A record warns only when every symbol its Fix paragraph names is
// absent; the gate-strength rule (any missing symbol) belongs to md-only merges.

/** A fixture tree whose code defines `liveSymbol`, plus a BUGS.md whose Fixed section holds
 * one entry per given Fix paragraph, newest first (the template convention). */
function fixClaimsRepo(fixes: string[]): string {
  const root = tmpdir("doctor-fix-claims-");
  fs.mkdirSync(path.join(root, "src"));
  fs.writeFileSync(path.join(root, "src", "real.ts"), "export function liveSymbol() {}\n");
  const entries = fixes.map(
    (fix, i) => `### Entry ${i}: details (found by qa 2026-09-20, fixed 2026-09-21)\n\n**Symptom:** it broke.\n\n**Fix:** ${fix}\n`,
  );
  fs.writeFileSync(
    path.join(root, "BUGS.md"),
    `# Bugs\n\n## Open\n\n### Still broken (found by qa 2026-09-22)\n\n**Fix:** \`openOnlyPhantom\` someday.\n\n## Fixed\n\n${entries.join("\n")}`,
  );
  return root;
}

test("checkFixClaims reads ok for a record whose symbols exist — one live symbol is enough", () => {
  const r = checkFixClaims(fixClaimsRepo(["`liveSymbol()` now does it.", "`liveSymbol` and `renamedSinceThen` both changed."]));
  assert.equal(r.level, "ok", r.detail);
  assert.match(r.detail, /newest 2 Fixed record/);
});

test("checkFixClaims and fixClaimProblems agree on the false record", () => {
  // The doctor's row and the shared problem scanner share one scan (fixClaimProblems), so they
  // cannot name different records: the message must carry the same heading the check names.
  const root = fixClaimsRepo(["`liveSymbol` is real.", "`runScriptGroup` and `signalTree` vanished."]);
  const [first] = fixClaimProblems(root);
  assert.ok(first, "the fake record must be a problem for the agreement to be observable");
  const r = checkFixClaims(root);
  assert.equal(r.level, "warn");
  assert.ok(r.detail.includes(`"${first.heading}" as Fixed`), r.detail);
  assert.ok(r.detail.includes("runScriptGroup, signalTree"), r.detail);
});

test("checkFixClaims warns naming the heading and missing symbols of a record whose symbols are all absent", () => {
  const root = fixClaimsRepo([
    "`liveSymbol` is real.",
    "`runScriptGroup` now signals via `signalTree` in `src/build/build-check.ts`, bounded by `killAfter`.",
    "`anotherPhantom` merged.",
  ]);
  const r = checkFixClaims(root);
  assert.equal(r.level, "warn");
  assert.match(r.detail, /"Entry 1: details \(found by qa 2026-09-20, fixed 2026-09-21\)" as Fixed/);
  // Up to three names, falseFixReason's shape — the fourth is elided.
  assert.ok(r.detail.includes("runScriptGroup, signalTree, src/build/build-check.ts…"), r.detail);
  assert.ok(!r.detail.includes("killAfter"), r.detail);
  // A second suspect is still named, so fixing the first does not hide it.
  assert.match(r.detail, /and 1 more record: "Entry 2:/);
  assert.match(r.detail, /land the fix or keep the bug Open \/ refresh a stale record/);
  // Open entries are never verified — an Open bug has no fix to back.
  assert.ok(!r.detail.includes("openOnlyPhantom"), r.detail);
});

test("checkFixClaims verifies only the newest 10 Fixed records", () => {
  const live = Array.from({ length: 10 }, () => "`liveSymbol` fixed it.");
  const old = checkFixClaims(fixClaimsRepo([...live, "`longRenamedSymbol` fixed it."]));
  assert.equal(old.level, "ok", "a stale 11th record is outside the window");
  assert.match(old.detail, /newest 10 Fixed record/);
  const recent = checkFixClaims(fixClaimsRepo(["`longRenamedSymbol` fixed it.", ...live]));
  assert.equal(recent.level, "warn", "the same record as the newest is inside it");
  assert.match(recent.detail, /longRenamedSymbol/);
});

test("checkFixClaims reads ok with no BUGS.md and for a record naming no symbols", () => {
  assert.deepEqual(checkFixClaims(tmpdir("doctor-fix-claims-")), {
    level: "ok",
    detail: "no BUGS.md — nothing to verify",
  });
  // Pure-documentation fixes are legitimate: spans with whitespace are not symbols either.
  const r = checkFixClaims(fixClaimsRepo(["documented the behavior; `npm test` covers it."]));
  assert.equal(r.level, "ok", r.detail);
});

test("checkFixClaims skips a retired bug that was closed without being fixed", () => {
  // A retired entry sits under `## Fixed` but has no fix to verify: its body's symbols are the
  // bug's symptom, not a claim that code exists, so it must not warn (or consume the newest-ten
  // window) like a real Fixed record.
  const root = tmpdir("doctor-fix-claims-retired-");
  fs.mkdirSync(path.join(root, "src"));
  fs.writeFileSync(path.join(root, "src", "real.ts"), "export function liveSymbol() {}\n");
  fs.writeFileSync(
    path.join(root, "BUGS.md"),
    `# Bugs\n\n## Open\n\n## Fixed\n\n### Duplicate (found by qa 2026-11-01, retired 2026-11-08 by the user)\n\n**Retired 2026-11-08 by the user: duplicate**\n\nNames \`phantomSymbol\`.\n\n### Real fix (found by qa 2026-09-20, fixed 2026-09-21)\n\n**Fix:** \`liveSymbol\` does it.\n`,
  );
  const r = checkFixClaims(root);
  assert.equal(r.level, "ok", r.detail);
  assert.match(r.detail, /newest 1 Fixed record/);
});

test("fixedRecordsToCheck takes the newest FIX_CLAIMS_CHECKED records that still qualify, not the first N", () => {
  // The shared selection the three newest-first Fixed-record checks cannot drift on: retired
  // records are removed, THEN the bound rides the newest FIX_CLAIMS_CHECKED records that still
  // qualify. The retired record sits at index 8 (inside the first ten), with 8 reals before and
  // 3 after: filter-then-bound returns the 8 reals + the next 2 (11 qualify, oldest of the 11
  // dropped); bound-then-filter would return only the 8 reals (the retired slot wastes a bound
  // slot) — the two orderings differ exactly here.
  const root = tmpdir("doctor-fixed-records-selection-");
  const real = (i: number) => `### Real ${i} (found by qa 2026-09-20, fixed 2026-09-21)\n`;
  fs.writeFileSync(
    path.join(root, "BUGS.md"),
    `# Bugs\n\n## Open\n\n## Fixed\n\n` +
      Array.from({ length: 8 }, (_, i) => real(i)).join("\n") +
      `\n### Duplicate (found by qa 2026-11-01, retired 2026-11-08 by the user)\n\n` +
      [8, 9, 10].map(real).join("\n") +
      `\n`,
  );
  const titles = fixedRecordsToCheck(root).map((e) => e.title);
  assert.deepEqual(titles, [
    ...Array.from({ length: 8 }, (_, i) => `Real ${i} (found by qa 2026-09-20, fixed 2026-09-21)`),
    "Real 8 (found by qa 2026-09-20, fixed 2026-09-21)",
    "Real 9 (found by qa 2026-09-20, fixed 2026-09-21)",
  ]);
});

test("checkFixClaims takes an older real record into the window that a retired record freed", () => {
  // filter-then-bound: the retired record inside the newest window is removed first, so the 11th
  // (oldest) real record qualifies for a slot — a bound-before-filter implementation would leave
  // it outside the window and this assertion fails.
  const root = tmpdir("doctor-fix-claims-bounded-retired-");
  fs.mkdirSync(path.join(root, "src"));
  fs.writeFileSync(path.join(root, "src", "real.ts"), "export function liveSymbol() {}\n");
  fs.writeFileSync(
    path.join(root, "BUGS.md"),
    `# Bugs\n\n## Open\n\n## Fixed\n\n` +
      Array.from({ length: FIX_CLAIMS_CHECKED - 1 }, (_, i) =>
        `### Real ${i} (found by qa 2026-09-20, fixed 2026-09-21)\n\n**Fix:** \`liveSymbol\` does it.\n`)
        .join("\n") +
      `\n### Real 9 (found by qa 2026-09-20, fixed 2026-09-21)\n\n**Fix:** \`liveSymbol\` does it.\n\n### Duplicate (found by qa 2026-11-01, retired 2026-11-08 by the user)\n\nNames \`phantomSymbol\`.\n\n### Real 11 (found by qa 2026-09-20, fixed 2026-09-21)\n\n**Fix:** \`liveSymbol\` does it.\n`,
  );
  const r = checkFixClaims(root);
  assert.equal(r.level, "ok", r.detail);
  assert.match(r.detail, new RegExp(`newest ${FIX_CLAIMS_CHECKED} Fixed record`));
});

test("checkFixClaims warns on a stale record inside the window the retired record occupies, and spares the next stale one", () => {
  // filter-then-bound at the behavior level: the retired record at index 8 sits inside the first
  // ten, so a bound-before-filter window (the 8 reals + the retired, all live) reads ok — while
  // the filter-then-bound window takes the 10 qualifying records, the 10th of which is the stale
  // one. A swapped ordering reads ok and fails the warn below.
  const root = tmpdir("doctor-fix-claims-bound-swap-");
  fs.mkdirSync(path.join(root, "src"));
  fs.writeFileSync(path.join(root, "src", "real.ts"), "export function liveSymbol() {}\n");
  fs.writeFileSync(
    path.join(root, "BUGS.md"),
    `# Bugs\n\n## Open\n\n## Fixed\n\n` +
      Array.from({ length: 8 }, (_, i) =>
        `### Real ${i} (found by qa 2026-09-20, fixed 2026-09-21)\n\n**Fix:** \`liveSymbol\` does it.\n`)
        .join("\n") +
      `\n### Duplicate (found by qa 2026-11-01, retired 2026-11-08 by the user)\n\nNames \`phantomSymbol\`.\n\n` +
      `### Real 9 (found by qa 2026-09-20, fixed 2026-09-21)\n\n**Fix:** \`liveSymbol\` does it.\n\n` +
      `### Stale 9 (found by qa 2026-09-20, fixed 2026-09-21)\n\n**Fix:** \`goneSymbol\` does it.\n`,
  );
  const r = checkFixClaims(root);
  assert.equal(r.level, "warn", r.detail);
  assert.match(r.detail, /"Stale 9/);
  assert.match(r.detail, /goneSymbol/);
  assert.ok(!r.detail.includes("and 1 more"), r.detail); // the only suspect the window holds
  assert.ok(!r.detail.includes("Duplicate"), r.detail); // the retired record owes no fix claim
});

test("checkFixClaims warns instead of throwing when BUGS.md vanishes between the stat and the read", () => {
  // existsSync passes, then the file is gone when readFileSync throws — the rotation/race tail the
  // catch exists for (fs-faults.ts's vanishOnReadFile is that race, made deterministic). Without
  // the catch the check throws and takes the whole doctor run down.
  const root = fixClaimsRepo(["`liveSymbol` fixed it."]);
  const bugsPath = path.join(root, "BUGS.md");
  const undo = vanishOnReadFile(bugsPath);
  try {
    const r = checkFixClaims(root);
    assert.equal(r.level, "warn");
    assert.match(r.detail, /cannot read BUGS\.md — ENOENT/);
    assert.ok(!fs.existsSync(bugsPath), "the fault consumed the file");
  } finally {
    undo();
  }
});

// checkValidationGaps — the closed-vocabulary twin of checkFixClaims: the newest Fixed entries
// must each carry exactly one `**Validation gap:**` line whose tag is one of the closed
// vocabulary, `none` written rather than omitted (plans/repair-traces.md invariant 2). A missing
// line or an unrecognized tag warns the operator, bounded to the newest FIX_CLAIMS_CHECKED so
// pre-convention history never warns forever, and a recent `unclear-invariant` fix that names no
// docs/invariants.md section gets the pin-the-invariant nudge. Reads through
// validationGapTag, which is fence-aware.

/** A fixture tree whose BUGS.md Fixed section holds one full-body `### Entry N` record per given
 * tag (newest first, the template convention); a `null` item writes no **Validation gap:** line at
 * all, a string writes its tag. */
function validationGapsRepo(tags: (string | null)[]): string {
  const root = tmpdir("doctor-validation-gaps-");
  const entries = tags.map((tag, i) => {
    const line = tag === null
      ? ""
      : `- **Validation gap:** ${tag} — ${tag === "none" ? "the suite covered it" : "hard to confirm it"}.\n`;
    return `### Entry ${i}: details (found by qa 2026-09-20, fixed 2026-09-21)\n\n**Symptom:** it broke.\n\n${line}`;
  });
  fs.writeFileSync(
    path.join(root, "BUGS.md"),
    `# Bugs\n\n## Open\n\n### Still broken (found by qa 2026-09-22)\n\n**Fix:** someday.\n\n## Fixed\n\n${entries.join("\n")}`,
  );
  return root;
}

test("checkValidationGaps reads ok when the newest Fixed entries carry known tags", () => {
  const r = checkValidationGaps(validationGapsRepo(["none", "no-fake"]));
  assert.equal(r.level, "ok", r.detail);
  assert.match(r.detail, /newest 2 Fixed record\(s\) carry a known Validation gap tag/);
});

test("checkValidationGaps nudges an unclear-invariant fix that names no invariants section", () => {
  // An `unclear-invariant` fix should pin the reconstructed guarantee in docs/invariants.md in
  // the same commit; a recent one whose body never names that file warns with the nudge.
  const root = tmpdir("doctor-validation-gaps-unclear-");
  fs.writeFileSync(
    path.join(root, "BUGS.md"),
    `# Bugs\n\n## Open\n\n## Fixed\n\n### Entry 0: details (found by qa 2026-09-20, fixed 2026-09-21)\n\n**Symptom:** it broke.\n\n- **Validation gap:** unclear-invariant — had to reconstruct the guarantee first.\n`,
  );
  const r = checkValidationGaps(root);
  assert.equal(r.level, "warn");
  assert.match(r.detail, /"Entry 0: details/);
  assert.match(r.detail, /unclear-invariant.*docs\/invariants\.md/);
  assert.match(r.detail, /Pinned by/);
});

test("checkValidationGaps stays silent when an unclear-invariant fix names the section", () => {
  const root = tmpdir("doctor-validation-gaps-unclear-pinned-");
  fs.writeFileSync(
    path.join(root, "BUGS.md"),
    `# Bugs\n\n## Open\n\n## Fixed\n\n### Entry 0: details (found by qa 2026-09-20, fixed 2026-09-21)\n\n**Symptom:** it broke.\n\n- **Validation gap:** unclear-invariant — had to reconstruct the guarantee first.\n\nPinned the invariant as a "Pinned by" line in docs/invariants.md.\n`,
  );
  const r = checkValidationGaps(root);
  assert.equal(r.level, "ok", r.detail);
  assert.match(r.detail, /newest 1 Fixed record\(s\) carry a known Validation gap tag/);
});

test("checkValidationGaps ignores an unclear-invariant fix outside the newest 10 window", () => {
  // The pinned-invariant nudge is bounded like every other validation-gap concern: a pre-window
  // record predating the convention must not warn forever.
  const tagged = Array.from({ length: 10 }, () => "no-fake");
  const r = checkValidationGaps(validationGapsRepo([...tagged, "unclear-invariant"]));
  assert.equal(r.level, "ok", r.detail);
  assert.match(r.detail, /newest 10 Fixed record/);
});

test("checkValidationGaps warns naming the heading and an unrecognized tag", () => {
  const r = checkValidationGaps(validationGapsRepo(["no-reprod", "no-fake"]));
  assert.equal(r.level, "warn");
  assert.match(r.detail, /"Entry 0: details/);
  assert.match(r.detail, /unrecognized Validation gap tag "no-reprod"/);
  assert.match(r.detail, /no-repro, no-fake/);
  assert.match(r.detail, /plans\/repair-traces\.md/);
});

test("checkValidationGaps warns naming a newest record with no Validation gap line", () => {
  const r = checkValidationGaps(validationGapsRepo([null, "no-fake"]));
  assert.equal(r.level, "warn");
  assert.match(r.detail, /"Entry 0: details/);
  assert.match(r.detail, /has no \*\*Validation gap:\*\* line/);
});

test("checkValidationGaps skips a retired bug that was closed without being fixed", () => {
  // A retired bug owes no Validation gap trace: it is not a fix. Skip it before the newest-ten
  // bound so it neither warns itself nor pushes a real Fixed record out of the window.
  const root = tmpdir("doctor-validation-gaps-retired-");
  fs.writeFileSync(
    path.join(root, "BUGS.md"),
    `# Bugs\n\n## Open\n\n## Fixed\n\n### Duplicate (found by qa 2026-11-01, retired 2026-11-08 by the user)\n\n**Retired 2026-11-08 by the user: duplicate**\n\n### Real fix (found by qa 2026-09-20, fixed 2026-09-21)\n\n- **Validation gap:** none — the suite covered it.\n`,
  );
  const r = checkValidationGaps(root);
  assert.equal(r.level, "ok", r.detail);
  assert.match(r.detail, /newest 1 Fixed record/);
});

test("checkValidationGaps treats a tag inside a fenced block as missing", () => {
  // The body quotes a markdown template inside a fenced block: that **Validation gap:** line is
  // an example, not this entry's own trace, and must not count (the case validationGapTag's
  // fence-awareness exists for).
  const root = tmpdir("doctor-validation-gaps-fence-");
  fs.writeFileSync(
    path.join(root, "BUGS.md"),
    `# Bugs\n\n## Open\n\n## Fixed\n\n### Entry 0: details (found by qa 2026-09-20, fixed 2026-09-21)\n\n**Symptom:** it broke.\n\nQuoting the template:\n\n\`\`\`\n**Validation gap:** no-fake — an example, not this entry's trace.\n\`\`\`\n`,
  );
  const r = checkValidationGaps(root);
  assert.equal(r.level, "warn");
  assert.match(r.detail, /has no \*\*Validation gap:\*\* line/);
});

test("checkValidationGaps verifies only the newest 10 Fixed records", () => {
  const tagged = Array.from({ length: 10 }, () => "no-fake");
  const old = checkValidationGaps(validationGapsRepo([...tagged, null]));
  assert.equal(old.level, "ok", "an untagged 11th record is outside the window");
  assert.match(old.detail, /newest 10 Fixed record/);
  const recent = checkValidationGaps(validationGapsRepo([null, ...tagged]));
  assert.equal(recent.level, "warn", "the same untagged record as the newest is inside it");
  assert.match(recent.detail, /has no \*\*Validation gap:\*\* line/);
});

test("checkValidationGaps drops a retired record and takes the next qualifying one into the window", () => {
  // The same filter-then-bound contract as its fix-claims twin, through the tag scan: the retired
  // record inside the newest window is removed first, so the oldest qualifying record takes its
  // freed slot and (untagged) warns — bound-before-filter would keep it out of scope and read ok.
  const root = tmpdir("doctor-validation-gaps-bounded-retired-");
  const entry = (title: string, trace: string) => `### ${title}\n\n**Symptom:** it broke.\n\n${trace}`;
  const tagged = (title: string) => entry(title, "- **Validation gap:** none — the suite covered it.\n");
  const noTrace = (title: string) => entry(title, "");
  fs.writeFileSync(
    path.join(root, "BUGS.md"),
    `# Bugs\n\n## Open\n\n## Fixed\n\n` +
      Array.from({ length: FIX_CLAIMS_CHECKED - 2 }, (_, i) => tagged(`Real ${i} (found by qa 2026-09-20, fixed 2026-09-21)`))
        .join("\n") +
      `\n` +
      tagged("Real 8 (found by qa 2026-09-20, fixed 2026-09-21)") +
      `\n` +
      entry("Duplicate (found by qa 2026-11-01, retired 2026-11-08 by the user)", "**Retired 2026-11-08 by the user: duplicate**\n") +
      `\n` +
      noTrace("Real 9 (found by qa 2026-09-20, fixed 2026-09-21)") +
      `\n`,
  );
  const r = checkValidationGaps(root);
  // 10 qualifying records: the 9 tagged ones plus the untagged one the retired slot freed —
  // all inside the window, so the check warns naming exactly the untagged record.
  assert.equal(r.level, "warn", r.detail);
  assert.match(r.detail, /"Real 9/);
  assert.match(r.detail, /has no \*\*Validation gap:\*\* line/);
  assert.ok(!r.detail.includes("Duplicate"), r.detail);
});

test("checkValidationGaps reads ok with no BUGS.md", () => {
  assert.deepEqual(checkValidationGaps(tmpdir("doctor-validation-gaps-none-")), {
    level: "ok",
    detail: "no BUGS.md — nothing to verify",
  });
});

// checkStrandedPlans — the stranded-plan detector surfaced for the operator (plans part 3/4):
// plan headings filed under the wrong PLANS.md section warn, naming the heading and section.

test("checkStrandedPlans warns naming a stranded heading and stays silent on a clean file", () => {
  const dir = tmpdir("doctor-stranded-");
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    `# Plans\n\n## Planned\n\n_None yet._\n\n## Done\n\n### Timed pause support (planned 2026-09-25)\n`,
  );
  const warn = checkStrandedPlans(dir);
  assert.equal(warn.level, "warn");
  assert.match(warn.detail, /stranded under ## Done: "Timed pause support \(planned 2026-09-25\)"/);
  assert.match(warn.detail, /move it under ## Planned/);

  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    `# Plans\n\n## Planned\n\n_None yet._\n\n## Done\n\n### Merged (planned 2026-09-10, done 2026-09-11)\n`,
  );
  assert.deepEqual(checkStrandedPlans(dir), {
    level: "ok",
    detail: "no plan headings filed under the wrong PLANS.md section",
  });

  // The mirror direction: a done-stamped heading still sitting under ## Planned — finished
  // work the feature role may implement again. The remedy names the other section.
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    `# Plans\n\n## Planned\n\n### Old feature (planned 2026-09-01, done 2026-09-02)\n\n### Second stranded (planned 2026-09-03, done 2026-09-04)\n\n## Done\n\n_None yet._\n`,
  );
  const mirror = checkStrandedPlans(dir);
  assert.equal(mirror.level, "warn");
  assert.match(mirror.detail, /stranded under ## Planned: "Old feature \(planned 2026-09-01, done 2026-09-02\)"/);
  assert.match(mirror.detail, /\(and 1 more: "Second stranded \(planned 2026-09-03, done 2026-09-04\)"\)/);
  assert.match(mirror.detail, /move it under ## Done/);

  // No PLANS.md at all is a fine state too — nothing to verify.
  assert.deepEqual(checkStrandedPlans(tmpdir("doctor-stranded-none-")), {
    level: "ok",
    detail: "no PLANS.md — nothing to verify",
  });
});

test("checkStrandedPlans warns instead of throwing when PLANS.md cannot be read", () => {
  // A directory where the file belongs: existsSync passes, readFileSync hits EISDIR — the class
  // of filesystem damage a stray tool leaves behind. Without the catch the check throws and takes
  // the whole doctor run down; the contract is a warn, never a fail (checkFixClaims's
  // vanish-on-read twin above pins the same policy for BUGS.md).
  const dir = tmpdir("doctor-stranded-unreadable-");
  fs.mkdirSync(path.join(dir, "PLANS.md"));
  const r = checkStrandedPlans(dir);
  assert.equal(r.level, "warn");
  assert.match(r.detail, /^cannot read PLANS\.md — /);
});

// checkBacklogHeadings — the duplicate-heading half of the backlog-structure check surfaced for the
// operator (plans part 2/4): a `## ` heading already duplicated on main warns, naming the file and
// heading, so existing damage is visible. The wording must not overstate the gate: rule (a) fires
// only when a merge ADDS another copy (count exceeds the merge-base's), so a pre-existing duplicate
// is not blocked away by just any next edit.

test("checkBacklogHeadings warns on a duplicated heading and stays silent on a clean set", () => {
  const dir = tmpdir("doctor-headings-");
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    "## Done\n\n### A\n\n## Done\n\n### B\n\n## Planned\n\n_None yet._\n",
  );
  const warn = checkBacklogHeadings(dir);
  assert.equal(warn.level, "warn");
  assert.match(warn.detail, /PLANS\.md "## Done"/);
  assert.match(warn.detail, /appears more than once/);
  // The claim about the gate stays accurate: only an adding merge is blocked, so the message tells
  // the operator to remove the duplicate deliberately.
  assert.match(warn.detail, /blocks only a merge that adds another copy/);
  assert.doesNotMatch(warn.detail, /blocks the next edit/);

  // Clean across all three backlog files: ok, one line.
  fs.writeFileSync(path.join(dir, "PLANS.md"), "## Planned\n\n_None yet._\n\n## Done\n\n### A\n");
  fs.writeFileSync(path.join(dir, "BUGS.md"), "## Open\n\n## Fixed\n\n## Verified\n");
  fs.writeFileSync(path.join(dir, "QUESTIONS.md"), "## Open\n");
  assert.deepEqual(checkBacklogHeadings(dir), {
    level: "ok",
    detail: "no duplicated ## section headings in the backlog files",
  });

  // Absent files contribute nothing; a fenced duplicate is quoted content, not structure.
  fs.rmSync(path.join(dir, "BUGS.md"));
  fs.rmSync(path.join(dir, "QUESTIONS.md"));
  fs.writeFileSync(path.join(dir, "PLANS.md"), "## Planned\n\n```md\n## Done\n## Done\n```\n");
  assert.equal(checkBacklogHeadings(dir).level, "ok");
});

test("checkBacklogHeadings names an unreadable backlog file and still scans the readable ones", () => {
  // A directory where the file belongs: existsSync passes, readFileSync throws EISDIR. The
  // unreadable file is reported, not swallowed — its duplicate headings (if any) are now
  // invisible to every reader — and the scan continues, so one damaged file cannot mask
  // the damage in the readable ones.
  const dir = tmpdir("doctor-headings-unreadable-");
  fs.mkdirSync(path.join(dir, "PLANS.md"));
  fs.writeFileSync(path.join(dir, "BUGS.md"), "## Open\n\n## Open\n\n## Fixed\n");
  fs.writeFileSync(path.join(dir, "QUESTIONS.md"), "## Open\n");
  const r = checkBacklogHeadings(dir);
  assert.equal(r.level, "warn");
  assert.match(r.detail, /PLANS\.md \(unreadable\)/);
  // The doctor's row keeps BACKLOG_FILES order even when an unreadable file coexists with a
  // duplicate heading: the unreadable PLANS.md (first in BACKLOG_FILES) is named before the
  // BUGS.md duplicate, both as the named-first row and in the folded rest.
  assert.match(r.detail, /^PLANS\.md \(unreadable\)/);
  assert.ok(r.detail.indexOf("PLANS.md (unreadable)") < r.detail.indexOf('BUGS.md "## Open"'));
  assert.match(r.detail, /BUGS\.md "## Open"/);
});

// checkDuplicateOpenBugs — the bugs corner's duplicate-entry shape surfaced for the operator:
// two `## Open` bugs sharing one entry key warn, naming both titles in file order and the
// retire-the-later-copy step. The row reads duplicateOpenBugEntries only — a `## Planned` twin
// never reddens it (the plan role's every-run duplicate-plans block owns that corner), and the
// QUESTIONS.md `## Open` corner stays out (its merge-gate detector landed 2026-12-20).

test("checkDuplicateOpenBugs warns naming both titles in file order and the retire step", () => {
  const dir = tmpdir("doctor-dup-bugs-");
  fs.writeFileSync(
    path.join(dir, "BUGS.md"),
    "## Open\n\n### Runner crashes on save (found by qa 2026-12-01)\n\n### Runner crashes on save (found by qa 2026-12-03)\n\n## Fixed\n",
  );
  const warn = checkDuplicateOpenBugs(dir);
  assert.equal(warn.level, "warn");
  assert.match(warn.detail, /^BUGS\.md "## Open" holds duplicate entries: /);
  // Both titles in file order — the survivor first — stamps included.
  const first = warn.detail.indexOf("Runner crashes on save (found by qa 2026-12-01)");
  const second = warn.detail.indexOf("Runner crashes on save (found by qa 2026-12-03)");
  assert.ok(first >= 0 && second > first, warn.detail);
  assert.match(warn.detail, /retire the copy that is not the file-order survivor/);
  assert.match(warn.detail, /the live-bug-duplicates scan refuses a merge that adds another copy/);

  // A second group folds into andMore; a fenced twin is body text, never an entry.
  fs.writeFileSync(
    path.join(dir, "BUGS.md"),
    "## Open\n\n### A (found by qa 2026-12-01)\n\n### A (found by qa 2026-12-02)\n\n" +
      "### B (found by qa 2026-12-03)\n\n### B (found by qa 2026-12-04)\n\n" +
      "```\n### A (found by qa 2026-12-05)\n### A (found by qa 2026-12-06)\n```\n\n## Fixed\n",
  );
  const two = checkDuplicateOpenBugs(dir);
  assert.equal(two.level, "warn");
  assert.match(two.detail, /\(and 1 more: "B \(found by qa 2026-12-03\)" and "B \(found by qa 2026-12-04\)"\)/);
  assert.doesNotMatch(two.detail, /2026-12-05/);

  // Distinct keys: ok, one line. No BUGS.md: the shared no-file outcome.
  fs.writeFileSync(
    path.join(dir, "BUGS.md"),
    "## Open\n\n### One (found by qa 2026-12-01)\n\n### Two (found by qa 2026-12-02)\n\n## Fixed\n",
  );
  assert.deepEqual(checkDuplicateOpenBugs(dir), {
    level: "ok",
    detail: "no two BUGS.md ## Open entries share one entry key or series part label",
  });
  fs.rmSync(path.join(dir, "BUGS.md"));
  assert.deepEqual(checkDuplicateOpenBugs(dir), { level: "ok", detail: "no BUGS.md — nothing to verify" });
});

test("checkDuplicateOpenBugs stays ok on a PLANS.md twin — the row reads the bugs section only", () => {
  // The 2026-11-04 operator-directed part 4/6 scope: the plan role's every-run duplicate-plans
  // block owns the `## Planned` corner, so a Planned twin never reddens this row.
  const dir = tmpdir("doctor-dup-bugs-plans-");
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    "## Planned\n\n### Same feature (planned 2026-12-01)\n\n### Same feature (planned 2026-12-02)\n",
  );
  fs.writeFileSync(path.join(dir, "BUGS.md"), "## Open\n\n### One bug (found by qa 2026-12-01)\n\n## Fixed\n");
  assert.equal(checkDuplicateOpenBugs(dir).level, "ok");
});

test("checkDuplicateOpenBugs returns the shared read-error outcome when BUGS.md cannot be read", () => {
  // A directory where the file belongs: existsSync passes, readFileSync hits EISDIR. The
  // contract is a warn, never a fail (the checkStrandedPlans unreadable-file precedent).
  const dir = tmpdir("doctor-dup-bugs-unreadable-");
  fs.mkdirSync(path.join(dir, "BUGS.md"));
  const r = checkDuplicateOpenBugs(dir);
  assert.equal(r.level, "warn");
  assert.match(r.detail, /^cannot read BUGS\.md — /);
});

// checkStrayPlaceholders — the placeholder corner surfaced for the operator: a live backlog
// section holding the empty-section placeholder beside entries warns, naming the file, the
// section and the entry count. It reads placeholderSections — the rule the stray-placeholders
// scan and the staging finding read — so the row cannot drift from them, and it screens every
// PLACEHOLDER_FILES member (QUESTIONS.md included).

test("checkStrayPlaceholders warns naming the file, section, and entry count", () => {
  const dir = tmpdir("doctor-stray-ph-");
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    "## Planned\n\n_None yet._\n\n### Feature one (planned 2026-12-01)\n\n### Feature two (planned 2026-12-02)\n",
  );
  const warn = checkStrayPlaceholders(dir);
  assert.equal(warn.level, "warn");
  assert.match(
    warn.detail,
    /^PLANS\.md "## Planned" holds 2 entries beside the empty-section placeholder _None yet\._/,
  );
  assert.match(warn.detail, /a section holds the placeholder or its entries, not both; remove the placeholder line/);

  // BUGS.md joins the sweep in PLACEHOLDER_FILES order; the second hit folds into andMore,
  // naming its file and section.
  fs.writeFileSync(
    path.join(dir, "BUGS.md"),
    "## Open\n\n_None yet._\n\n### A bug (found by qa 2026-12-01)\n\n## Fixed\n_None yet._\n",
  );
  const two = checkStrayPlaceholders(dir);
  assert.equal(two.level, "warn");
  assert.match(two.detail, /^PLANS\.md "## Planned" holds 2 entries/);
  assert.match(two.detail, /\(and 1 more: BUGS\.md "## Open"\)/);

  // A singular count reads "1 entry": BUGS.md as the only hit, then QUESTIONS.md (the row
  // screens every PLACEHOLDER_FILES member, each naming its own file).
  fs.writeFileSync(path.join(dir, "PLANS.md"), "## Planned\n\n_None yet._\n");
  const one = checkStrayPlaceholders(dir);
  assert.match(one.detail, /^BUGS\.md "## Open" holds 1 entry beside the empty-section placeholder/);
  fs.rmSync(path.join(dir, "BUGS.md"));
  fs.writeFileSync(
    path.join(dir, "QUESTIONS.md"),
    "## Open\n\n_None yet._\n\n### One question (asked by user 2026-12-01)\n",
  );
  const q = checkStrayPlaceholders(dir);
  assert.match(q.detail, /^QUESTIONS\.md "## Open" holds 1 entry beside/);

  // A lone placeholder in an empty section, a fenced placeholder, and clean files are all
  // clean: the ok sentence. Absent files contribute nothing too.
  fs.writeFileSync(
    path.join(dir, "PLANS.md"),
    "## Planned\n\n_None yet._\n\n## Done\n\n### Merged (planned 2026-12-01, done 2026-12-02)\n",
  );
  fs.writeFileSync(path.join(dir, "BUGS.md"), "## Open\n\n```\n_None yet._\n```\n\n## Fixed\n_None yet._\n");
  fs.writeFileSync(path.join(dir, "QUESTIONS.md"), "## Open\n\n### One question (asked by user 2026-12-01)\n");
  assert.deepEqual(checkStrayPlaceholders(dir), {
    level: "ok",
    detail: "no backlog section holds the empty-section placeholder beside entries",
  });
  fs.rmSync(path.join(dir, "PLANS.md"));
  fs.rmSync(path.join(dir, "BUGS.md"));
  fs.rmSync(path.join(dir, "QUESTIONS.md"));
  assert.deepEqual(checkStrayPlaceholders(dir), {
    level: "ok",
    detail: "no backlog section holds the empty-section placeholder beside entries",
  });
});

test("checkStrayPlaceholders returns the shared read-error outcome when a backlog file cannot be read", () => {
  // A directory where BUGS.md belongs: existsSync passes, readFileSync hits EISDIR. The absent
  // PLANS.md contributes nothing; the unreadable BUGS.md returns the shared read-error outcome.
  const dir = tmpdir("doctor-stray-ph-unreadable-");
  fs.mkdirSync(path.join(dir, "BUGS.md"));
  const r = checkStrayPlaceholders(dir);
  assert.equal(r.level, "warn");
  assert.match(r.detail, /^cannot read BUGS\.md — /);
});

test("checkRefusedEntries warns naming the first refused entry, the rest, and how to release it", () => {
  const dir = tmpdir("doctor-refusals-");
  const note = "**Refused 2026-10-12 by feature: too big**";
  fs.writeFileSync(path.join(dir, "PLANS.md"),
    `# Plans\n\n## Planned\n\n### Eligible plan\n\nbody\n\n### Parked plan (planned 2026-10-12)\n${note}\n\n## Done\n\n### Old plan\n${note}\n`);
  fs.writeFileSync(path.join(dir, "BUGS.md"), `# Bugs\n\n## Open\n\n### Parked bug\n${note}\n\n## Fixed\n\n### Old bug\n${note}\n`);
  const out = checkRefusedEntries(dir);
  assert.equal(out.level, "warn");
  assert.match(out.detail, /PLANS\.md plan #2 "Parked plan \(planned 2026-10-12\)" is held by a Refused note \(Refused 2026-10-12 by feature: /);
  assert.ok(out.detail.includes('(and 1 more: BUGS.md bug #1 "Parked bug")'));
  assert.ok(out.detail.endsWith("release the entry with `tumwater plan --release 2`, or retract it with `tumwater plan --cancel 2`"));
});

test("checkRefusedEntries reads ok with no notes, with no files, and ignores Done and Fixed", () => {
  const ok = { level: "ok", detail: "no planned plan or open bug is held by a Refused note" };
  assert.deepEqual(checkRefusedEntries(tmpdir("doctor-refusals-none-")), ok);
  const dir = tmpdir("doctor-refusals-closed-");
  fs.writeFileSync(path.join(dir, "PLANS.md"), "## Planned\n\n### A\nbody\n\n## Done\n\n### B\n**Refused 2026-10-12 by x: y**\n");
  assert.deepEqual(checkRefusedEntries(dir), ok);
});

test("checkRefusedEntries flags a refusal whose prerequisites have left Planned", () => {
  const dir = tmpdir("doctor-refusals-stale-");
  const note = "**Refused 2026-10-12 by feature: part 1 missing**";
  const head = "### S, part 2/2: x (planned 2026-10-12; requires part 1/2 landed)";
  const write = (extra: string) => fs.writeFileSync(path.join(dir, "PLANS.md"),
    `## Planned\n\n${extra}${head}\n${note}\n\n### T, part 2/2: z (planned 2026-10-12; requires part 1/2 landed)\n${note}\n\n## Done\n`);
  write("");
  const stale = checkRefusedEntries(dir);
  assert.match(stale.detail, /S 1\/2 is no longer planned, so the refusal may be stale/);
  assert.ok(stale.detail.includes("[prerequisites no longer planned])"));
  write("### S, part 1/2: y\n\n");
  const live = checkRefusedEntries(dir);
  assert.match(live.detail, /Refused note/);
  assert.ok(!live.detail.includes("may be stale"));
});

test("checkRefusedEntries counts the planned parts that wait on a refused part", () => {
  const dir = tmpdir("doctor-refusals-waiting-");
  const note = "**Refused 2026-10-16 by feature: too big**";
  fs.writeFileSync(path.join(dir, "PLANS.md"),
    `## Planned\n\n### S, part 1/3: a\n${note}\n\n### S, part 2/3: b (requires part 1/3 landed)\n\n` +
    `### S, part 3/3: c (requires part 2/3 landed)\n\n### Solo\n${note}\n\n## Done\n`);
  const out = checkRefusedEntries(dir);
  assert.equal(out.level, "warn");
  assert.ok(out.detail.includes("; 2 planned parts wait on it, directly or through an earlier part"));
  assert.ok(out.detail.includes('(and 1 more: PLANS.md plan #4 "Solo")'));
});

// checkStalledEntries — plans or bugs parked by a Needs-review note until the
// plan role splits or replans them: the doctor names them so the state is one-line visible,
// without the plan role
// or any listing changing. Mirrors the checkRefusedEntries setup — the two are the same shape
// but a different hold, and refusal notes (a separate hold) never trip it.

test("checkStalledEntries warns naming the first stalled plan, its note, and the rest", () => {
  const dir = tmpdir("doctor-stalled-");
  fs.writeFileSync(path.join(dir, "PLANS.md"),
    `# Plans\n\n## Planned\n\n### Eligible plan\n\nbody\n\n### Parked plan (planned 2026-10-14)\n**Needs review 2026-10-14 by feature: too large for one run**\n`);
  const out = checkStalledEntries(dir);
  assert.equal(out.level, "warn");
  assert.match(out.detail, /PLANS\.md plan "Parked plan \(planned 2026-10-14\)" is held by a Needs review note \(Needs review 2026-10-14 by feature: /);
  assert.match(out.detail, /the plan role resolves it by splitting or replanning/);
});

test("checkStalledEntries warns on a final-round-rejection Needs-review note too", () => {
  const dir = tmpdir("doctor-stalled-replan-");
  fs.writeFileSync(path.join(dir, "PLANS.md"),
    `## Planned\n\n### Parked plan (planned 2026-10-14)\n**Needs review 2026-10-14 by feature: rejected after 2 review rounds**\n`);
  const out = checkStalledEntries(dir);
  assert.equal(out.level, "warn");
  assert.match(out.detail, /is held by a Needs review note \(Needs review 2026-10-14 by feature: /);
});

test("checkStalledEntries warns once when both kinds are present, naming the rest via andMore", () => {
  const dir = tmpdir("doctor-stalled-both-");
  fs.writeFileSync(path.join(dir, "PLANS.md"),
    `## Planned\n\n### First (planned 2026-10-14)\n**Needs review 2026-10-14 by feature: too large for one run**\n\n### Second (planned 2026-10-14)\n**Needs review 2026-10-14 by feature: rejected after 2 review rounds**\n`);
  const out = checkStalledEntries(dir);
  assert.equal(out.level, "warn");
  assert.match(out.detail, /"Second \(planned 2026-10-14\)"/);
});

test("checkStalledEntries warns on a note carrying an old held tag like any Needs review plan", () => {
  const dir = tmpdir("doctor-stalled-held-");
  fs.writeFileSync(path.join(dir, "PLANS.md"),
    `## Planned\n\n### Parked plan (planned 2026-10-14)\n**Needs review 2026-10-14 by feature: too large for one run (held 3)**\n`);
  const out = checkStalledEntries(dir);
  assert.equal(out.level, "warn");
  assert.match(out.detail, /PLANS\.md plan "Parked plan \(planned 2026-10-14\)" is held by a Needs review note \(Needs review 2026-10-14 by feature: /);
});

test("checkStalledEntries warns on a stalled bug like any Needs review one", () => {
  const dir = tmpdir("doctor-stalled-bug-");
  fs.writeFileSync(path.join(dir, "BUGS.md"),
    `# Bugs\n\n## Open\n\n### Parked bug (reported 2026-10-14)\n**Needs review 2026-10-14 by feature: too large for one run**\n`);
  const out = checkStalledEntries(dir);
  assert.equal(out.level, "warn");
  assert.match(out.detail, /BUGS\.md bug "Parked bug \(reported 2026-10-14\)" is held by a Needs review note/);
  const heldDir = tmpdir("doctor-stalled-bug-held-");
  fs.writeFileSync(path.join(heldDir, "BUGS.md"),
    `# Bugs\n\n## Open\n\n### Parked bug (reported 2026-10-14)\n**Needs review 2026-10-14 by feature: too large for one run (held 3)**\n`);
  const held = checkStalledEntries(heldDir);
  assert.equal(held.level, "warn");
  assert.match(held.detail, /BUGS\.md bug "Parked bug \(reported 2026-10-14\)" is held by a Needs review note/);
});

test("checkStalledEntries does not warn on a bugfix wait-for-the-next-failure note", () => {
  // A "by bugfix" Needs-review note is a wait for evidence that selfcheck clears, not the
  // plan role's stalled work: the doctor's stalled-entries row stays quiet for it.
  const dir = tmpdir("doctor-stalled-bugfix-wait-");
  fs.writeFileSync(path.join(dir, "BUGS.md"),
    `# Bugs\n\n## Open\n\n### Flaky bug (reported 2026-10-14)\n**Needs review 2026-10-26 by bugfix: the failure message names the cause**\n`);
  assert.equal(checkStalledEntries(dir).level, "ok");
});

test("checkStalledEntries reads ok with no notes, and ignores Done, Refused, and bodyless headings", () => {
  const ok = { level: "ok", detail: "no planned plan or open bug is held for the plan role by a Needs-review note" };
  assert.deepEqual(checkStalledEntries(tmpdir("doctor-stalled-none-")), ok);
  const dir = tmpdir("doctor-stalled-closed-");
  const note = "**Needs review 2026-10-14 by feature: too large for one run**";
  const refused = "**Refused 2026-10-12 by feature: too big**";
  fs.writeFileSync(path.join(dir, "PLANS.md"),
    `## Planned\n\n### Bodyless heading\n\n### Refused (planned 2026-10-12)\n${refused}\n\n## Done\n\n### Old plan\n${note}\n`);
  assert.deepEqual(checkStalledEntries(dir), ok);
});


// checkStaleQuestions — open questions that have waited too long for a human answer. The
// age (whole days from the heading's `(asked by …)` stamp) is the same formula the `--list`
// age suffix uses, so it is computed via backlog.ts's ageInDays, never hard-coded — the exact
// value drifts with the time of day. Mirrors the checkStalledEntries setup: a warn, and a
// missing QUESTIONS.md (or one with no stamps) reads ok.

/** A whole calendar day `n` days before `now`, as a `YYYY-MM-DD` filing stamp. */
function daysAgoStamp(n: number, now: number = Date.now()): string {
  return dateOf(new Date(now - n * 86400000));
}

/** The whole days a `YYYY-MM-DD` stamp is old — the same formula the entry-age suffix uses. */
function stampAge(stamp: string): number {
  return Math.max(0, Math.floor((Date.now() - Date.parse(stamp)) / 86400000));
}

test("checkStaleQuestions warns naming a question whose stamp is at least 7 days old", () => {
  const dir = tmpdir("doctor-stale-questions-");
  const stamp = daysAgoStamp(8);
  const days = stampAge(stamp);
  fs.writeFileSync(path.join(dir, "QUESTIONS.md"),
    `# Questions\n\n## Open\n\n### Retire old logs (asked by director ${stamp})\n\nbody\n`);
  const out = checkStaleQuestions(dir);
  assert.equal(out.level, "warn");
  assert.ok(out.detail.startsWith(`QUESTIONS.md question "Retire old logs (asked by director ${stamp})"`), out.detail);
  assert.ok(out.detail.includes(`has waited ${days} d for an answer`), out.detail);
});

test("checkStaleQuestions warns once on several stale questions, naming the rest via andMore", () => {
  const dir = tmpdir("doctor-stale-questions-multi-");
  fs.writeFileSync(path.join(dir, "QUESTIONS.md"),
    `## Open\n\n### First (asked by director ${daysAgoStamp(9)})\n\n### Second (asked by director ${daysAgoStamp(8)})\n`);
  const out = checkStaleQuestions(dir);
  assert.equal(out.level, "warn");
  assert.match(out.detail, /has waited \d+ d for an answer/);
  assert.ok(out.detail.includes('(and 1 more: "Second (asked by director '), out.detail);
});

test("checkStaleQuestions ignores undated and fresh headings, and a missing or sectionless QUESTIONS.md", () => {
  const ok = { level: "ok", detail: "no open question has waited more than 7 days for an answer" };
  assert.deepEqual(checkStaleQuestions(tmpdir("doctor-stale-questions-none-")), { level: "ok", detail: "no QUESTIONS.md — nothing to verify" });
  const dir = tmpdir("doctor-stale-questions-fresh-");
  fs.writeFileSync(path.join(dir, "QUESTIONS.md"),
    `## Open\n\n### Undated heading\n\n### Fresh (asked by director ${daysAgoStamp(0)})\n`);
  assert.deepEqual(checkStaleQuestions(dir), ok);
  const closed = tmpdir("doctor-stale-questions-closed-");
  fs.writeFileSync(path.join(closed, "QUESTIONS.md"), `## Answered\n\n### Old (asked by director 2026-01-01)\n`);
  assert.deepEqual(checkStaleQuestions(closed), ok);
});

// checkDuplicateOpenQuestions — the QUESTIONS.md `## Open` twin corner: a hand-edited or
// replayed duplicate the land fast-forward arm never repairs and no role prompt block reads.
// The row reads the exported duplicateOpenQuestions — the same identity the registered
// live-questions-duplicates scan reads — and warns with the retire-the-extra-copy step,
// keeping the file-order survivor. Warn, never a fail.

/** A QUESTIONS.md whose `## Open` holds one question twice under drifted asked-by stamps —
 * the re-asked-fork shape the scan's stale-twin fixture plants. The titles stay within the
 * 60-code-point quoteHeading bound so the row cites them verbatim. */
const QUESTIONS_STALE_TWIN = [
  "# Questions",
  "",
  "## Open",
  "",
  "### Keep the --role flag? (asked by the plan role 2026-12-15)",
  "",
  "### Keep the --role flag? (asked by plan 2026-12-16)",
  "",
].join("\n");

/** Two entries sharing one series part label under different titles — the split-while-
 * unmerged shape the scan's part-label fixture plants. */
const QUESTIONS_PART_LABEL = [
  "# Questions",
  "",
  "## Open",
  "",
  "### Logging, part 2m/3: feed flag (asked by plan 2026-12-16)",
  "",
  "### Logging, part 2m/3: filter flag (asked by plan 2026-12-16)",
  "",
].join("\n");

/** One `## Open` holding both duplicate groups above — the multi-group shape, each pair's
 * first title the file-order survivor. */
const QUESTIONS_MULTI = [
  "# Questions",
  "",
  "## Open",
  "",
  "### Keep the --role flag? (asked by the plan role 2026-12-15)",
  "",
  "### Keep the --role flag? (asked by plan 2026-12-16)",
  "",
  "### Logging, part 2m/3: feed flag (asked by plan 2026-12-16)",
  "",
  "### Logging, part 2m/3: filter flag (asked by plan 2026-12-16)",
  "",
].join("\n");

test("checkDuplicateOpenQuestions warns on two ## Open questions sharing one entry key under drifted stamps, naming both copies in file order and the retire step", () => {
  const dir = tmpdir("doctor-duplicate-questions-twin-");
  fs.writeFileSync(path.join(dir, "QUESTIONS.md"), QUESTIONS_STALE_TWIN);
  const out = checkDuplicateOpenQuestions(dir);
  assert.equal(out.level, "warn");
  const first = '"Keep the --role flag? (asked by the plan role 2026-12-15)"';
  const second = '"Keep the --role flag? (asked by plan 2026-12-16)"';
  assert.ok(out.detail.startsWith(`QUESTIONS.md ## Open holds ${first}`), out.detail);
  assert.ok(out.detail.indexOf(first) < out.detail.indexOf(second), out.detail);
  assert.ok(out.detail.includes("2 open questions share one entry key or series part label"), out.detail);
  assert.ok(out.detail.includes("retire the extra copy"), out.detail);
  assert.ok(out.detail.includes(`keep ${first}, the file-order survivor`), out.detail);
});

test("checkDuplicateOpenQuestions warns on a series part-label pair under different titles, naming both copies", () => {
  const dir = tmpdir("doctor-duplicate-questions-part-");
  fs.writeFileSync(path.join(dir, "QUESTIONS.md"), QUESTIONS_PART_LABEL);
  const out = checkDuplicateOpenQuestions(dir);
  assert.equal(out.level, "warn");
  assert.ok(out.detail.startsWith("QUESTIONS.md ## Open holds \"Logging, part 2m/3: feed flag"), out.detail);
  assert.ok(out.detail.includes('"Logging, part 2m/3: filter flag (asked by plan 2026-12-16)"'), out.detail);
  assert.ok(out.detail.includes("retire the extra copy"), out.detail);
});

test("checkDuplicateOpenQuestions warns once on several duplicate groups, naming the rest via andMore", () => {
  const dir = tmpdir("doctor-duplicate-questions-multi-");
  fs.writeFileSync(path.join(dir, "QUESTIONS.md"), QUESTIONS_MULTI);
  const out = checkDuplicateOpenQuestions(dir);
  assert.equal(out.level, "warn");
  assert.ok(out.detail.includes("(and 1 more:"), out.detail);
  assert.ok(out.detail.includes('"Logging, part 2m/3: feed flag (asked by plan 2026-12-16)"'), out.detail);
});

test("checkDuplicateOpenQuestions reads ok on distinct questions, a missing file, a sectionless file, and an ## Answered-only twin", () => {
  const ok = { level: "ok", detail: "no two ## Open questions share one entry key or series part label" };
  assert.deepEqual(checkDuplicateOpenQuestions(tmpdir("doctor-duplicate-questions-none-")),
    { level: "ok", detail: "no QUESTIONS.md — nothing to verify" });
  const single = tmpdir("doctor-duplicate-questions-single-");
  fs.writeFileSync(path.join(single, "QUESTIONS.md"),
    `# Questions\n\n## Open\n\n### Where do worktrees live? (asked by the plan role 2026-12-15)\n`);
  assert.deepEqual(checkDuplicateOpenQuestions(single), ok);
  const dir = tmpdir("doctor-duplicate-questions-clean-");
  fs.writeFileSync(path.join(dir, "QUESTIONS.md"),
    `# Questions\n\n## Open\n\n### Keep the --role flag? (asked by the plan role 2026-12-15)\n\n` +
    `### Where do worktrees live? (asked by the plan role 2026-12-15)\n`);
  assert.deepEqual(checkDuplicateOpenQuestions(dir), ok);
  const sectionless = tmpdir("doctor-duplicate-questions-sectionless-");
  fs.writeFileSync(path.join(sectionless, "QUESTIONS.md"), `# Questions\n\n_None yet._\n`);
  assert.deepEqual(checkDuplicateOpenQuestions(sectionless), ok);
  const answered = tmpdir("doctor-duplicate-questions-answered-");
  fs.writeFileSync(path.join(answered, "QUESTIONS.md"), QUESTIONS_STALE_TWIN.replace("## Open", "## Answered"));
  assert.deepEqual(checkDuplicateOpenQuestions(answered), ok);
});

test("checkDuplicateOpenQuestions warns instead of throwing when QUESTIONS.md cannot be read", () => {
  // A directory where the file belongs: existsSync passes, readFileSync hits EISDIR — the
  // class of filesystem damage a stray tool leaves behind (the checkStrandedPlans precedent).
  const dir = tmpdir("doctor-duplicate-questions-unreadable-");
  fs.mkdirSync(path.join(dir, "QUESTIONS.md"));
  const out = checkDuplicateOpenQuestions(dir);
  assert.equal(out.level, "warn");
  assert.match(out.detail, /^cannot read QUESTIONS\.md — /);
});

test("checkStaleBugs warns on an open bug stamped 3 or more days ago", () => {
  const dir = tmpdir("doctor-stale-bugs-");
  const stamp = daysAgoStamp(4);
  fs.writeFileSync(path.join(dir, "BUGS.md"), `## Open\n\n### Broken thing (found by bugfix ${stamp})\n\nbody\n`);
  const out = checkStaleBugs(dir);
  assert.equal(out.level, "warn");
  assert.ok(out.detail.startsWith('BUGS.md bug #1 "'), out.detail);
  assert.ok(out.detail.includes(`has waited ${stampAge(stamp)} d for a fix`), out.detail);
  assert.ok(out.detail.includes("tumwater bug --cancel 1"), out.detail);
});

test("checkStaleBugs warns once on several stale bugs, naming the first's position", () => {
  const dir = tmpdir("doctor-stale-bugs-multi-");
  fs.writeFileSync(path.join(dir, "BUGS.md"),
    `## Open\n\n### Fresh (reported ${daysAgoStamp(0)})\n\n### Old one (found by bugfix ${daysAgoStamp(5)})\n\n### Old two (found by bugfix ${daysAgoStamp(6)})\n`);
  const out = checkStaleBugs(dir);
  assert.equal(out.level, "warn");
  assert.ok(out.detail.startsWith('BUGS.md bug #2 "'), out.detail);
  assert.ok(out.detail.includes('(and 1 more: #3 "'), out.detail);
});

test("checkStaleBugs ignores refused, undated, fresh and fixed bugs, and a missing BUGS.md", () => {
  const ok = { level: "ok", detail: "no open bug free for the bugfix role has waited more than 3 days for a fix" };
  assert.deepEqual(checkStaleBugs(tmpdir("doctor-stale-bugs-none-")), { level: "ok", detail: "no BUGS.md — nothing to verify" });
  const dir = tmpdir("doctor-stale-bugs-ok-");
  fs.writeFileSync(path.join(dir, "BUGS.md"),
    `## Open\n\n### Refused (found by bugfix ${daysAgoStamp(9)})\n\n**Refused 2026-10-10 by bugfix: not a bug**\n\n### Undated heading\n\n### Fresh (found by bugfix ${daysAgoStamp(0)})\n\n## Fixed\n\n### Old (found by bugfix ${daysAgoStamp(20)})\n`);
  assert.deepEqual(checkStaleBugs(dir), ok);
});

test("checkHeldBugs warns when every open bug is held, counting each kind of hold", () => {
  // 2026-10-30: every open bug carried a bugfix wait note, so all six bugfix runners stood down
  // for hours while checkStaleBugs and checkStalledEntries — which both skip those notes — said
  // nothing.
  const dir = tmpdir("doctor-held-bugs-");
  fs.writeFileSync(path.join(dir, "PLANS.md"), "## Planned\n\n### Disk floor, part 1/2: first (planned 2026-10-20)\n\nbody\n");
  fs.writeFileSync(path.join(dir, "BUGS.md"),
    "## Open\n\n### Flake one\n\n**Needs review 2026-10-26 by bugfix: the next failure names the line**\n\n" +
    "### Parked\n\n**Needs review 2026-10-28 by director: the user decides the signal**\n\n" +
    "### Not a bug\n\n**Refused 2026-10-20 by bugfix: working as intended**\n\n" +
    "### Waits (found by bugfix 2026-10-21; requires Disk floor 1/2 landed)\n\nbody\n\n## Fixed\n\n### Old\n\nbody\n");
  const out = checkHeldBugs(dir);
  assert.equal(out.level, "warn");
  assert.equal(out.detail,
    "every one of the 4 open bugs in BUGS.md is held (1 waiting for a recurrence, 1 by a Needs review note, 1 by a Refused note, " +
    "1 by a planned prerequisite), so the bugfix role skips every run and hunts for no new bug — a bug waiting for a recurrence " +
    "is taken again when its test fails again, and closed after 7 days without one — list them with `tumwater bug --list` and " +
    "lift each note that no longer applies with `tumwater bug --release <n>`");
});

test("checkHeldBugs reads ok while any open bug is free, with none open, and with no BUGS.md", () => {
  assert.deepEqual(checkHeldBugs(tmpdir("doctor-held-bugs-none-")), { level: "ok", detail: "no BUGS.md — nothing to verify" });
  const empty = tmpdir("doctor-held-bugs-empty-");
  fs.writeFileSync(path.join(empty, "BUGS.md"), "## Open\n\n## Fixed\n\n### Old\n\n**Needs review 2026-10-01 by bugfix: x**\n");
  assert.deepEqual(checkHeldBugs(empty), { level: "ok", detail: "no open bug, so the bugfix role hunts for one" });
  const dir = tmpdir("doctor-held-bugs-free-");
  fs.writeFileSync(path.join(dir, "BUGS.md"),
    "## Open\n\n### Parked\n\n**Needs review 2026-10-26 by bugfix: the next failure names the line**\n\n### Free\n\nbody\n");
  assert.deepEqual(checkHeldBugs(dir), { level: "ok", detail: "1 of 2 open bugs is free for the bugfix role" });
});

// checkStaleQueuedMerges — a change that has sat in the durable merge queue too long without
// starting is the one queued-change health fact with no hook of its own: the header badge counts
// it and the dashboard's Merge queue card ages it, but nothing calls it out. This warns on the
// oldest queued merge that is NOT in-flight and has waited past the 6-hour threshold; a marker
// showing the role in-flight suppresses it, and an absent/unreadable marker or empty queue reads
// ok.

/** A git root for a merge-wait scenario: a real repository with one seed commit, so a merge pin
 * can resolve to a commit the doctor's pin view reads. */
function gitRoot(): string {
  return makeRepo();
}

/** Commit one file with the given subject and backdate it to `now - ageMs` (a fixed commit date
 * is the pin's age source — the doctor ages a pinned change by its commit date, not by the ref's
 * mtime), then pin the commit as the role's waiting merge. */
function pinAged(root: string, role: string, file: string, ageMs: number, now: number, subject: string): void {
  const iso = new Date(now - ageMs).toISOString();
  seedCommit(root, file, `${file}\n`, subject);
  execFileSync("git", ["commit", "--amend", "-m", subject], { cwd: root, env: { ...process.env, GIT_COMMITTER_DATE: iso, GIT_AUTHOR_DATE: iso } });
  sh(root, "git", "update-ref", mergeRefName(role), headSha(root));
}

test("checkStaleQueuedMerges reads ok for an empty queue and one whose entries are all fresh", async () => {
  const now = Date.now();
  assert.equal((await checkStaleQueuedMerges(gitRoot(), now)).level, "ok");
  const root = gitRoot();
  pinAged(root, "improve", "a.txt", 10 * 60 * 1000, now, "tidy parser");
  assert.equal((await checkStaleQueuedMerges(root, now)).level, "ok");
  // A pin well under the 6-hour threshold is not stale yet. (The commit date is second-granular,
  // so the old queue-file "exactly at the threshold" boundary is not reproducible here.)
  pinAged(root, "clean", "b.txt", 5 * 60 * 60 * 1000, now, "split module");
  assert.equal((await checkStaleQueuedMerges(root, now)).level, "ok");
});

test("checkStaleQueuedMerges warns naming the oldest stale role, its summary, and its age", async () => {
  const now = Date.now();
  const root = gitRoot();
  pinAged(root, "organize", "a.txt", 7 * 60 * 60 * 1000, now, "move the helpers");
  const out = await checkStaleQueuedMerges(root, now);
  assert.equal(out.level, "warn");
  assert.match(out.detail, /organize/);
  assert.match(out.detail, /move the helpers/);
  assert.match(out.detail, /has waited 7h to start/);
});

test("checkStaleQueuedMerges warns once, resting via andMore, and never flags an in-flight role", async () => {
  const now = Date.now();
  const root = gitRoot();
  pinAged(root, "clean", "a.txt", 8 * 60 * 60 * 1000, now, "split module");
  pinAged(root, "organize", "b.txt", 7 * 60 * 60 * 1000, now, "move helpers");
  // The freshest is the in-flight one: the marker shows `improve` being merged, so its pinned
  // change must not be flagged even though it too is older than the threshold.
  const sha = headSha(root);
  writeMergeMarker(root, {
    role: "improve", sha, summary: "tidy parser", startedAt: now - 1000, stage: "merging",
    changes: [{ role: "improve", sha, summary: "tidy parser", status: "merging", startedAt: now - 1000 }],
  });
  sh(root, "git", "update-ref", mergeRefName("improve"), sha);
  const out = await checkStaleQueuedMerges(root, now);
  assert.equal(out.level, "warn");
  // clean is the oldest of the two (8 h, 7 h) and reads first (oldest first), so the row names
  // the longest-waiting (most stalled) merge; organize rests in the "1 more"; improve is
  // in-flight and not flagged.
  assert.match(out.detail, /clean/);
  assert.ok(!out.detail.includes("improve"), "the in-flight role is not flagged");
  assert.match(out.detail, /and 1 more: organize/);
});

// checkStalePrompts — a prompt queued for a role that has not dequeued it within a day is
// operator signal: a paused, disabled, or failing role never reaches the run that would
// dequeue it, and only the Inbox views show its age, and only when the operator looks. This
// warns on the oldest due-but-undelivered prompt; a deferred one (its not-before time still
// in the future) is never stale, and a quiet inbox reads ok.

/** A root whose tumwater.json lists the given roles, so listWideScope resolves them as the
 * list-shaped views do. */
function promptRoot(roles: string[]): string {
  const root = tmpdir("doctor-stale-prompt-");
  fs.mkdirSync(path.join(root, ".tumwater"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "tumwater.json"),
    JSON.stringify({ roles: Object.fromEntries(roles.map((r) => [r, { enabled: true }])) }),
  );
  return root;
}

/** Enqueue a prompt for a role, then rename its queue file to an old 13-digit stamp
 * (`${stamp}-000000-1.md`, the name queueFileStamp parses into queuedAtMs) so the wait reads
 * as `oldStamp` instead of now. */
function stampPrompt(root: string, role: string, stamp: number, notBefore?: number): void {
  const file = enqueueRolePrompt(root, role, `prompt for ${role}`, notBefore);
  const dir = path.dirname(file);
  fs.renameSync(file, path.join(dir, `${stamp}-000000-1.md`));
}

const PROMPT_STALE_MS = 24 * 60 * 60 * 1000;

test("checkStalePrompts reads ok for an empty inbox and a prompt stamped but not yet stale", () => {
  const now = Date.now();
  const root = promptRoot(["feature"]);
  assert.equal(checkStalePrompts(root, now).level, "ok");
  // One queued exactly at the threshold (24 h, not strictly past it) is not stale yet.
  stampPrompt(root, "feature", now - PROMPT_STALE_MS);
  assert.equal(checkStalePrompts(root, now).level, "ok");
});

test("checkStalePrompts never flags a deferred prompt whose not-before time is still in the future", () => {
  const now = Date.now();
  const root = promptRoot(["feature"]);
  // A 25 h-old stamp, but still counting down: never stale.
  stampPrompt(root, "feature", now - 25 * 60 * 60 * 1000, now + 60 * 60 * 1000);
  assert.equal(checkStalePrompts(root, now).level, "ok");
});

test("checkStalePrompts warns naming the oldest stale role, its position, its age, and the fix", () => {
  const now = Date.now();
  const root = promptRoot(["feature"]);
  stampPrompt(root, "feature", now - 25 * 60 * 60 * 1000);
  const out = checkStalePrompts(root, now);
  assert.equal(out.level, "warn");
  assert.match(out.detail, /inbox prompt for feature #1/);
  assert.match(out.detail, /has waited 1d/);
  assert.match(out.detail, /tumwater prompt --cancel 1 --role feature/);
});

test("checkStalePrompts rests a second older stale prompt via andMore", () => {
  const now = Date.now();
  const root = promptRoot(["feature", "organize"]);
  stampPrompt(root, "feature", now - 26 * 60 * 60 * 1000);
  stampPrompt(root, "organize", now - 25 * 60 * 60 * 1000);
  const out = checkStalePrompts(root, now);
  assert.equal(out.level, "warn");
  assert.match(out.detail, /inbox prompt for feature #1/);
  assert.match(out.detail, /and 1 more: organize #1/);
});

// checkUncommittedBacklog — operator edits left uncommitted in the primary checkout.

function backlogRepo(): string {
  const root = makeRepo();
  seedCommit(root, "PLANS.md", "# Plans\n", "plans");
  seedCommit(root, "BUGS.md", "# Bugs\n", "bugs");
  seedCommit(root, "QUESTIONS.md", "# Questions\n", "questions");
  return root;
}

test("checkUncommittedBacklog reads ok on a clean checkout", async () => {
  const r = await checkUncommittedBacklog(backlogRepo(), undefined);
  assert.equal(r.level, "ok", r.detail);
});

test("checkUncommittedBacklog warns naming each modified backlog file", async () => {
  const root = backlogRepo();
  fs.appendFileSync(path.join(root, "QUESTIONS.md"), "edit\n");
  const one = await checkUncommittedBacklog(root, undefined);
  assert.equal(one.level, "warn");
  assert.match(one.detail, /QUESTIONS\.md has uncommitted changes/);
  fs.appendFileSync(path.join(root, "PLANS.md"), "edit\n");
  const r = await checkUncommittedBacklog(root, undefined);
  assert.equal(r.level, "warn");
  assert.match(r.detail, /PLANS\.md, QUESTIONS\.md have uncommitted changes/);
  assert.match(r.detail, /merge_blocked/);
  assert.match(r.detail, /tumwater doctor --commit-backlog/);
});

test("checkUncommittedBacklog ignores untracked and unwatched files", async () => {
  const root = backlogRepo();
  seedCommit(root, "other.txt", "x\n", "other");
  fs.writeFileSync(path.join(root, "other.txt"), "changed\n");
  fs.writeFileSync(path.join(root, "new.md"), "new\n");
  const r = await checkUncommittedBacklog(root, undefined);
  assert.equal(r.level, "ok", r.detail);
});

test("checkUncommittedBacklog skips a primary that is not on the base branch", async () => {
  const root = backlogRepo();
  sh(root, "git", "checkout", "-b", "other");
  fs.appendFileSync(path.join(root, "BUGS.md"), "edit\n");
  const r = await checkUncommittedBacklog(root, { baseBranch: "main" } as never);
  assert.equal(r.level, "ok");
  assert.match(r.detail, /not on/);
});

test("checkUncommittedBacklog counts the brief file", async () => {
  const root = backlogRepo();
  seedCommit(root, "README.md", "# x\n<!-- tumwater:prompt:start -->\nidea\n<!-- tumwater:prompt:end -->\n", "readme");
  fs.appendFileSync(path.join(root, "README.md"), "edit\n");
  const r = await checkUncommittedBacklog(root, undefined);
  assert.equal(r.level, "warn");
  assert.match(r.detail, /README\.md has uncommitted/);
});

// commitUncommittedBacklog — the `doctor --commit-backlog` recovery, sharing the dirty-file
// discovery and branch precedence above.

test("dirtyBacklogFiles lists the modified tracked backlog files with the base branch", async () => {
  const root = backlogRepo();
  fs.appendFileSync(path.join(root, "PLANS.md"), "edit\n");
  const d: DirtyBacklogFiles = await dirtyBacklogFiles(root, undefined);
  assert.equal(d.base, "main");
  assert.equal(d.primary, "main");
  assert.ok(d.watched.includes("PLANS.md"));
  assert.deepEqual(d.dirty, ["PLANS.md"]);
});

test("dirtyBacklogFiles' status read never writes the index — a read-only audit takes no optional lock", async () => {
  const root = backlogRepo();
  // Clean but racy: the edit leaves the content identical and only moves the file's mtime, so a
  // `git status` without --no-optional-locks refreshes the index's stat cache and rewrites
  // .git/index — the write that takes the lock and collides with a concurrent git writer while a
  // -f/--follow repaint re-runs this check.
  fs.utimesSync(path.join(root, "PLANS.md"), new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
  const index = path.join(root, ".git", "index");
  const before = fs.readFileSync(index);
  const d: DirtyBacklogFiles = await dirtyBacklogFiles(root, undefined);
  assert.deepEqual(d.dirty, [], "the clean read still answers with no dirty files");
  assert.deepEqual(fs.readFileSync(index), before,
    "the status read rewrote the index: without --no-optional-locks it takes the optional lock, and a repaint collides with any concurrent git writer on the repo (index.lock exists)");
});

test("commitUncommittedBacklog commits each dirty backlog file and the check reads ok afterwards", async () => {
  const root = backlogRepo();
  fs.appendFileSync(path.join(root, "PLANS.md"), "edit\n");
  fs.appendFileSync(path.join(root, "QUESTIONS.md"), "edit\n");
  const r = await commitUncommittedBacklog(root, { baseBranch: "main" } as never);
  assert.deepEqual(r.committed, ["PLANS.md", "QUESTIONS.md"]);
  assert.deepEqual(r.failed, []);
  assert.equal(r.skipped, null);
  assert.equal(sh(root, "git", "status", "--porcelain", "--", "PLANS.md", "QUESTIONS.md"), "");
  assert.equal(sh(root, "git", "log", "-1", "--format=%s"), stampedSubject("operator", "Commit uncommitted QUESTIONS.md"));
  const check = await checkUncommittedBacklog(root, undefined);
  assert.equal(check.level, "ok", check.detail);
});

test("commitUncommittedBacklog skips a primary that is not on the base branch", async () => {
  const root = backlogRepo();
  sh(root, "git", "checkout", "-b", "other");
  fs.appendFileSync(path.join(root, "BUGS.md"), "edit\n");
  const r = await commitUncommittedBacklog(root, { baseBranch: "main" } as never);
  assert.deepEqual(r.committed, []);
  assert.deepEqual(r.failed, []);
  assert.match(r.skipped as string, /not on/);
  assert.match(sh(root, "git", "status", "--porcelain", "--", "BUGS.md"), /BUGS\.md/);
});

test("commitUncommittedBacklog reports a failed commit and keeps going", async () => {
  const root = backlogRepo();
  fs.appendFileSync(path.join(root, "PLANS.md"), "edit\n");
  fs.appendFileSync(path.join(root, "QUESTIONS.md"), "edit\n");
  fs.writeFileSync(path.join(root, ".git", "index.lock"), "");
  const r = await commitUncommittedBacklog(root, { baseBranch: "main" } as never);
  assert.deepEqual(r.committed, []);
  assert.ok(r.failed.includes("PLANS.md"), JSON.stringify(r.failed));
  assert.ok(r.failed.includes("QUESTIONS.md"), JSON.stringify(r.failed));
  assert.match(sh(root, "git", "status", "--porcelain", "--", "PLANS.md"), /PLANS\.md/);
});

test("a failed commit in commitUncommittedBacklog leaves the file dirty with its edit intact", async () => {
  const root = backlogRepo();
  fs.appendFileSync(path.join(root, "PLANS.md"), "edit\n");
  // A failing hook fails the commit without touching index.lock, so the core's HEAD rollback
  // runs and succeeds — the repair must not let it destroy the dirty edit: the edit is
  // pre-existing operator work, and the failed-file sentence tells them to commit it by hand.
  const hook = path.join(root, ".git", "hooks", "pre-commit");
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, "#!/bin/sh\nexit 1\n");
  fs.chmodSync(hook, 0o755);
  const r = await commitUncommittedBacklog(root, { baseBranch: "main" } as never);
  assert.deepEqual(r.committed, []);
  assert.ok(r.failed.includes("PLANS.md"), JSON.stringify(r.failed));
  assert.match(sh(root, "git", "status", "--porcelain", "--", "PLANS.md"), /PLANS\.md/);
  assert.match(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), /edit/);
});

test("an unreadable brief off the base branch neither throws nor commits", async () => {
  const root = backlogRepo();
  seedCommit(root, "README.md", "# x\n<!-- tumwater:prompt:start -->\nidea\n<!-- tumwater:prompt:end -->\n", "readme");
  sh(root, "git", "checkout", "-b", "other");
  const undo = vanishOnReadFile(path.join(root, "README.md"));
  try {
    const c = await checkUncommittedBacklog(root, { baseBranch: "main" } as never);
    assert.equal(c.level, "ok");
    const r = await commitUncommittedBacklog(root, { baseBranch: "main" } as never);
    assert.deepEqual(r.committed, []);
    assert.deepEqual(r.failed, []);
    assert.match(r.skipped as string, /not on/);
  } finally {
    undo();
  }
});

test("an unreadable brief on the base branch is skipped, not fatal", async () => {
  const root = backlogRepo();
  seedCommit(root, "README.md", "# x\n<!-- tumwater:prompt:start -->\nidea\n<!-- tumwater:prompt:end -->\n", "readme");
  const undo = vanishOnReadFile(path.join(root, "README.md"));
  try {
    const c = await checkUncommittedBacklog(root, undefined);
    assert.equal(c.level, "ok", c.detail);
    const r = await commitUncommittedBacklog(root, undefined);
    assert.deepEqual(r.committed, []);
    assert.equal(r.skipped, null);
  } finally {
    undo();
  }
});

test("backlogCommitLines names each committed and failed file and the skip sentence", () => {
  const report = { base: "main", committed: ["PLANS.md"], failed: ["BUGS.md"], skipped: null };
  assert.deepEqual(backlogCommitLines(report), [
    "committed PLANS.md on main",
    "could not commit BUGS.md — commit it by hand",
  ]);
  assert.deepEqual(backlogCommitLines({ base: "main", committed: [], failed: [], skipped: "your checkout is not on main; nothing committed" }), [
    "your checkout is not on main; nothing committed",
  ]);
  assert.deepEqual(backlogCommitLines({ base: "main", committed: [], failed: [], skipped: null }), []);
  // backlogCommitMessage shares the same wording the dashboard handler and the CLI print:
  // the lines joined with "; ", or the nothing-to-commit sentence when the lists are empty and
  // there was no skip sentence.
  assert.equal(backlogCommitMessage(report), "committed PLANS.md on main; could not commit BUGS.md — commit it by hand");
  assert.equal(backlogCommitMessage({ base: "main", committed: [], failed: [], skipped: "your checkout is not on main; nothing committed" }), "your checkout is not on main; nothing committed");
  assert.equal(backlogCommitMessage({ base: "main", committed: [], failed: [], skipped: null }), "nothing to commit — every watched backlog or brief file is committed");
});

// checkPlanDependencies: cycles, dangling refs and unparsed requires clauses.

function plansWith(planned: string, done = ""): string {
  const dir = tmpdir("doctor-plandeps-");
  fs.writeFileSync(path.join(dir, "PLANS.md"), `# Plans\n\n## Planned\n\n${planned}\n## Done\n\n${done}`);
  return dir;
}

test("checkPlanDependencies is ok on a clean pair and when PLANS.md is absent", () => {
  const dir = plansWith("### S, part 2/2: b (requires part 1/2 landed)\n\nbody\n", "### S, part 1/2: a (done 2026-10-01)\n");
  assert.equal(checkPlanDependencies(dir).level, "ok");
  assert.equal(checkPlanDependencies(tmpdir("doctor-plandeps-none-")).level, "ok");
});

test("planDependencyProblem names a kind and message, or null for a clean pair", () => {
  // The shared problem-set/severity/wording source behind the check: the same
  // misworded clause the check warns on comes back as kind "misworded" with the same message,
  // and a clean series pair yields null.
  const misworded = planDependencyProblem(plansWith("### S, part 1/2: a\n\nbody\n\n### S, part 2/2: b (blocked by part 1/2 above)\n\nbody\n"));
  assert.equal(misworded?.kind, "misworded");
  assert.ok(misworded?.message.includes("names S 1/2 as a prerequisite"));
  const clean = planDependencyProblem(plansWith("### S, part 2/2: b (requires part 1/2 landed)\n\nbody\n", "### S, part 1/2: a (done 2026-10-01)\n"));
  assert.equal(clean, null);
});

test("checkPlanDependencies warns on a dangling ref", () => {
  const out = checkPlanDependencies(plansWith("### S, part 2/2: b (requires T 1/2 landed)\n\nbody\n"));
  assert.equal(out.level, "warn");
  assert.match(out.detail, /requires T 1\/2, which no PLANS\.md heading carries — the hold is void, so the plan is claimable now/);
});

test("checkPlanDependencies warns on a requires clause naming a retired part, not on a done one", () => {
  // A retired part was never built, so a `requires … landed` clause naming it dangles — the
  // retiring change must point its dependents at the survivor. A done part does not dangle.
  const out = checkPlanDependencies(
    plansWith("### S, part 2/2: b (requires part 1/2 landed)\n\nbody\n", "### S, part 1/2: a (planned 2026-11-01, retired 2026-11-04)\n"),
  );
  assert.equal(out.level, "warn");
  assert.match(out.detail, /requires S 1\/2, which no PLANS\.md heading carries — the hold is void, so the plan is claimable now/);
  const ok = checkPlanDependencies(
    plansWith("### S, part 2/2: b (requires part 1/2 landed)\n\nbody\n", "### S, part 1/2: a (planned 2026-11-01, done 2026-11-03)\n"),
  );
  assert.equal(ok.level, "ok");
});

test("checkPlanDependencies warns on a misworded dependency", () => {
  const out = checkPlanDependencies(plansWith("### S, part 1/2: a\n\nbody\n\n### S, part 2/2: b (blocked by part 1/2 above)\n\nbody\n"));
  assert.equal(out.level, "warn");
  assert.match(out.detail, /names S 1\/2 as a prerequisite/);
});

test("checkPlanDependencies warns on an unparsed clause", () => {
  const out = checkPlanDependencies(plansWith("### Plain plan (requires part 1/2 landed)\n\nbody\n"));
  assert.equal(out.level, "warn");
  assert.match(out.detail, /clause that names no part the allocator can read/);
});

test("checkPlanDependencies names a cycle first and counts the other kinds", () => {
  const out = checkPlanDependencies(plansWith(
    "### S, part 1/2: a (requires part 2/2 landed)\n\nx\n\n### S, part 2/2: b (requires part 1/2, T 1/1 landed)\n\nx\n",
  ));
  assert.equal(out.level, "warn");
  assert.match(out.detail, /plan dependency cycle: S 1\/2 → S 2\/2 → S 1\/2 — every part on it stays blocked forever/);
  assert.match(out.detail, /\(also 1 dangling ref\(s\), 0 unparsed clause\(s\), 0 misworded dependency\(ies\)\)/);
});

const NEEDS_REVIEW = `**Needs review ${daysAgoStamp(0)} by bugfix: the message names the pid**`;

test("checkStaleBugs skips a bug held by a Needs review note", () => {
  const dir = tmpdir("doctor-stale-bugs-needs-review-");
  fs.writeFileSync(path.join(dir, "BUGS.md"), `## Open\n\n### Held (found by bugfix ${daysAgoStamp(9)})\n\n${NEEDS_REVIEW}\n`);
  assert.deepEqual(checkStaleBugs(dir), { level: "ok", detail: "no open bug free for the bugfix role has waited more than 3 days for a fix" });
});

const FLAKY_TEST = "startParentDeathWatch takes a grandchild down";

test("quotedTestName returns the first long quoted span, else null", () => {
  assert.equal(quotedTestName('`test/x.test.ts` "startParentDeathWatch takes a grandchild down" flaked'), "startParentDeathWatch takes a grandchild down");
  assert.equal(quotedTestName("no quotes here"), null);
  assert.equal(quotedTestName('only a "short" one'), null);
});

test("failureMentions collects flake warnings and rejection reasons naming the test since the cutoff", () => {
  const ev = (e: Record<string, unknown>) => ({ source: "review", ...e }) as unknown as HarnessEvent;
  const events = [
    ev({ ts: 50, type: "warning", message: `${FLAKY_WARNING_PREFIX}✖ ${FLAKY_TEST}` }),
    ev({ ts: 100, type: "warning", message: `${FLAKY_WARNING_PREFIX}✖ ${FLAKY_TEST}` }),
    ev({ ts: 110, type: "warning", message: `${MERGE_FLAKY_WARNING_PREFIX}✖ ${FLAKY_TEST}` }),
    ev({ ts: 120, type: "review_rejected", reasons: ["other", `✖ ${FLAKY_TEST}`] }),
    ev({ ts: 130, type: "warning", message: "unrelated failure" }),
    ev({ ts: 140, type: "review_rejected", reasons: ["nothing relevant"] }),
  ];
  assert.deepEqual(failureMentions(events, FLAKY_TEST, 100).map((m) => m.ts), [100, 110, 120]);
  assert.equal(failureMentions(events, FLAKY_TEST, 100)[2]?.text, `✖ ${FLAKY_TEST}`);
});

test("failureMentions ignores a warning or prose that merely quotes the test name", () => {
  const ev = (e: Record<string, unknown>) => ({ source: "review", ...e }) as unknown as HarnessEvent;
  const quarantine = `quarantine released ${FLAKY_TEST}: its BUGS.md entry is no longer open`;
  const events = [
    ev({ ts: 100, type: "warning", message: quarantine }),
    ev({ ts: 110, type: "warning", message: `quarantined flaky tests are not filed in BUGS.md yet: ${FLAKY_TEST}` }),
    ev({ ts: 120, type: "review_rejected", reasons: [`revertSubjectsOn blames ${FLAKY_TEST}`] }),
    ev({ ts: 130, type: "warning", message: `${FLAKY_WARNING_PREFIX}✖ ${FLAKY_TEST}` }),
  ];
  assert.deepEqual(failureMentions(events, FLAKY_TEST, 0).map((m) => m.ts), [130]);
});

test("failureMentions counts the no-glyph gate warnings that list the test among real failures", () => {
  const ev = (e: Record<string, unknown>) => ({ source: "review", ...e }) as unknown as HarnessEvent;
  const events = [
    ev({ ts: 100, type: "warning", message: `gate check fails only main's known failures: ${FLAKY_TEST}, another` }),
    ev({ ts: 110, type: "warning", message: `gate check fails only tests its base abc already failed, and main def is green: other, ${FLAKY_TEST}; going on to review` }),
  ];
  assert.deepEqual(failureMentions(events, FLAKY_TEST, 0).map((m) => m.ts), [100, 110]);
});

test("checkRegressedFixes stays ok when only a quarantine-release warning names the fixed test", () => {
  const out = checkRegressedFixes(fixedRoot([fixedHeading(FLAKY_TEST, 2)], [`quarantine released ${FLAKY_TEST}: its BUGS.md entry is no longer open`]));
  assert.equal(out.level, "ok");
});

function fixedRoot(fixedHeadings: string[], failures: string[], open = ""): string {
  const dir = tmpdir("doctor-regressed-fixes-");
  fs.writeFileSync(path.join(dir, "BUGS.md"), `## Open\n\n${open}## Fixed\n\n${fixedHeadings.map((h) => `### ${h}\n\nFix.\n\n`).join("")}`);
  for (const f of failures) logEvent(dir, { source: "review", type: "warning", message: `${FLAKY_WARNING_PREFIX}${f}` });
  return dir;
}

const fixedHeading = (test: string, daysAgo: number) =>
  `\`test/x.test.ts\` "${test}" flaked (found by bugfix ${daysAgoStamp(5)}) — fixed ${daysAgoStamp(daysAgo)}`;

test("checkRegressedFixes warns when a Fixed record's test failed after its fix day", () => {
  const out = checkRegressedFixes(fixedRoot([fixedHeading(FLAKY_TEST, 2)], [`✖ ${FLAKY_TEST}`]));
  assert.equal(out.level, "warn");
  assert.match(out.detail, /failed again after its/);
  assert.match(out.detail, new RegExp(`✖ ${FLAKY_TEST}`));
  assert.match(out.detail, /tumwater bug/);
});

test("checkRegressedFixes stays ok for same-day, unrelated, filed, unquoted and undated records", () => {
  const ok = (dir: string) => assert.equal(checkRegressedFixes(dir).level, "ok");
  ok(fixedRoot([fixedHeading(FLAKY_TEST, 0)], [`✖ ${FLAKY_TEST}`]));
  ok(fixedRoot([fixedHeading(FLAKY_TEST, 2)], ["✖ some other test entirely"]));
  ok(fixedRoot([fixedHeading(FLAKY_TEST, 2)], [`✖ ${FLAKY_TEST}`], `### \`test/x.test.ts\` "${FLAKY_TEST}" flaked again (found by bugfix ${daysAgoStamp(0)})\n\n`));
  ok(fixedRoot([`no quote here — fixed ${daysAgoStamp(2)}`, '"short" — fixed ' + daysAgoStamp(2)], [`✖ ${FLAKY_TEST}`, "✖ short"]));
  ok(fixedRoot([`"${FLAKY_TEST}" flaked, date unknown`], [`✖ ${FLAKY_TEST}`]));
  assert.deepEqual(checkRegressedFixes(tmpdir("doctor-regressed-none-")), { level: "ok", detail: "no BUGS.md — nothing to verify" });
});

test("checkRegressedFixes skips a retired bug's heading", () => {
  // The heading's last date is the retirement date, not a fix date; a retired bug is not a fix
  // whose quoted test can regress.
  const retired = `\`test/x.test.ts\` "${FLAKY_TEST}" flaked (found by bugfix ${daysAgoStamp(5)}, retired ${daysAgoStamp(2)})`;
  assert.equal(checkRegressedFixes(fixedRoot([retired], [`✖ ${FLAKY_TEST}`])).level, "ok");
});

test("checkRegressedFixes names the first of several regressed records and counts the rest", () => {
  const other = "a later wake request leaves a pending wake";
  const out = checkRegressedFixes(fixedRoot([fixedHeading(FLAKY_TEST, 2), fixedHeading(other, 3)], [`✖ ${FLAKY_TEST}`, `✖ ${other}`]));
  assert.equal(out.level, "warn");
  assert.match(out.detail, /startParentDeathWatch/);
  assert.match(out.detail, /and 1 more/);
});

const done = (queuedMs?: number, extra: Record<string, unknown> = {}) =>
  ({ ts: Date.now(), source: "merge", type: "merge_done", ...(queuedMs === undefined ? {} : { queuedMs }), ...extra }) as unknown as HarnessEvent;

test("mergeWaitPhrase reports the lower median and longest of merge_done waits", () => {
  assert.equal(
    mergeWaitPhrase([done(600_000), done(60_000), done(180_000)]),
    `merges in the last 24h waited ${shortSpanPhrase(180_000)} median, ${shortSpanPhrase(600_000)} longest (3 merges)`,
  );
  assert.match(mergeWaitPhrase([done(60_000), done(600_000)])!, new RegExp(`waited ${shortSpanPhrase(60_000)} median`));
  assert.equal(mergeWaitPhrase([{ ...done(60_000), type: "merge_failed" } as HarnessEvent, done(), done(0), { ...done(60_000), type: "warning" } as HarnessEvent]), undefined);
});

test("checkStaleQueuedMerges appends the last 24h merge wait to its detail", async () => {
  const now = Date.now();
  const root = gitRoot();
  logEvent(root, { source: "merge", type: "merge_done", queuedMs: 60_000 });
  logEvent(root, { source: "merge", type: "merge_done", queuedMs: 120_000 });
  logEvent(root, { source: "merge", type: "merge_done", queuedMs: 9_000_000, ts: now - 48 * 3600_000 });
  const ok = await checkStaleQueuedMerges(root, now);
  assert.equal(ok.level, "ok");
  assert.match(ok.detail, / · merges in the last 24h waited .* \(2 merges\)$/);
  pinAged(root, "organize", "a.txt", 7 * 60 * 60 * 1000, now, "move the helpers");
  const warn = await checkStaleQueuedMerges(root, now);
  assert.equal(warn.level, "warn");
  assert.match(warn.detail, / · merges in the last 24h waited .* \(2 merges\)$/);
  assert.ok(!(await checkStaleQueuedMerges(gitRoot(), now)).detail.includes(" · merges"));
});

test("checkPostReviews warns one failed run before the drop and reads ok below the bar", () => {
  const commit = "ab12cd3e".padEnd(40, "f");
  const root = makeRepo();
  writeJsonFile(postReviewPath(root), { pending: [{ commit, role: "improve", summary: "add x", failures: POST_REVIEW_FAILURE_LIMIT - 1 }] });
  const out = checkPostReviews(root);
  assert.equal(out.level, "warn");
  assert.match(out.detail, /improve/);
  assert.match(out.detail, /ab12cd3e/);
  assert.match(out.detail, /commit stays on main unreviewed/);
  // A review below the bar and a missing file each read ok.
  writeJsonFile(postReviewPath(root), { pending: [{ commit, role: "improve", summary: "add x", failures: 1 }] });
  assert.equal(checkPostReviews(root).level, "ok");
  assert.equal(checkPostReviews(makeRepo()).level, "ok");
});

test("atRiskPostReviews and atRiskPostReviewsPhrase preserve order, exclude undefined failures, and read null on empty", () => {
  const root = makeRepo();
  writeJsonFile(postReviewPath(root), {
    pending: [
      { commit: "2".repeat(40), role: "feature", summary: "a", failures: POST_REVIEW_AT_RISK_FAILURES },
      { commit: "3".repeat(40), role: "improve", summary: "b" },
      { commit: "4".repeat(40), role: "clean", summary: "c", failures: POST_REVIEW_AT_RISK_FAILURES },
      { commit: "5".repeat(40), role: "feature", summary: "d", failures: POST_REVIEW_AT_RISK_FAILURES, rejected: ["no"] },
      { commit: "6".repeat(40), role: "clean", summary: "e", failures: POST_REVIEW_AT_RISK_FAILURES, fixed: "7".repeat(40) },
    ],
  });
  const rows = atRiskPostReviews(root);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => [r.role, r.failures]), [["feature", POST_REVIEW_AT_RISK_FAILURES], ["clean", POST_REVIEW_AT_RISK_FAILURES]]);
  assert.equal(atRiskPostReviewsPhrase([]), null);
  const phrase = atRiskPostReviewsPhrase([
    { commit: "ab12cd3e".padEnd(40, "f"), role: "feature", summary: "add y", failures: POST_REVIEW_AT_RISK_FAILURES },
  ]);
  assert.match(phrase ?? "", /feature ab12cd3e/);
  assert.match(phrase ?? "", /add y/);
  assert.match(phrase ?? "", new RegExp(`${POST_REVIEW_AT_RISK_FAILURES} times`));
  const multi = atRiskPostReviewsPhrase([
    { commit: "1".repeat(40), role: "feature", summary: "a", failures: 2 },
    { commit: "2".repeat(40), role: "improve", summary: "b", failures: 3 },
  ]);
  assert.match(multi ?? "", /and 1 more: improve 22222222/);
});

// checkStalePlans — planned entries that have waited 14+ days for a feature run with no hold,
// no live claim, and a stamp. Imported/derived per the plan: filingDate/ageInDays from backlog.js,
// entryHoldAgainst + plannedPartKeys from backlog-eligibility/backlog-parts, and the live-claim
// map from backlogInProgress.
import { checkStalePlans } from "../src/doctor/doctor-backlog-plans.js";
import { freshRunnerState, saveRunnerState } from "../src/runner/runner-state.js";
import { entryKey } from "../src/backlog/backlog-parts.js";

test("checkStalePlans warns naming a plan stamped 14+ days ago", () => {
  const dir = tmpdir("doctor-stale-plans-");
  const stamp = daysAgoStamp(15);
  fs.writeFileSync(path.join(dir, "PLANS.md"), `## Planned\n\n### Stuck plan (planned ${stamp})\n\nbody\n`);
  const out = checkStalePlans(dir);
  assert.equal(out.level, "warn");
  assert.ok(out.detail.startsWith(`PLANS.md plan #1 "Stuck plan (planned ${stamp})"`), out.detail);
  assert.ok(out.detail.includes(`has waited ${stampAge(stamp)} d for a run`), out.detail);
  assert.ok(out.detail.includes("tumwater plan --top 1"), out.detail);
  assert.ok(out.detail.includes("tumwater plan --cancel 1"), out.detail);
});

test("checkStalePlans warns once on several stale plans, naming the rest via andMore", () => {
  const dir = tmpdir("doctor-stale-plans-multi-");
  fs.writeFileSync(path.join(dir, "PLANS.md"),
    `## Planned\n\n### Fresh (planned ${daysAgoStamp(3)})\n\n### Old one (planned ${daysAgoStamp(15)})\n\n### Old two (planned ${daysAgoStamp(20)})\n`);
  const out = checkStalePlans(dir);
  assert.equal(out.level, "warn");
  assert.ok(out.detail.startsWith('PLANS.md plan #2 "Old one'), out.detail);
  assert.ok(out.detail.includes('(and 1 more: #3 "Old two'), out.detail);
});

test("checkStalePlans reads ok for fresh, undated, Refused, Needs-review and Done entries", () => {
  const ok = { level: "ok", detail: "no planned plan free for the feature role has waited more than 14 days for a run" };
  assert.deepEqual(checkStalePlans(tmpdir("doctor-stale-plans-none-")), { level: "ok", detail: "no PLANS.md — nothing to verify" });
  const dir = tmpdir("doctor-stale-plans-ok-");
  fs.writeFileSync(path.join(dir, "PLANS.md"),
    `## Planned\n\n### Fresh (planned ${daysAgoStamp(3)})\n\n### Undated heading\n\n### Refused (planned ${daysAgoStamp(20)})\n\n**Refused 2026-10-10 by feature: too big**\n\n### Needs review (planned ${daysAgoStamp(20)})\n\n**Needs review 2026-10-10 by feature: too large for one run**\n\n## Done\n\n### Old (planned ${daysAgoStamp(20)}) (done ${daysAgoStamp(1)})\n`);
  assert.deepEqual(checkStalePlans(dir), ok);
});

test("checkStalePlans skips a plan held by an unmerged prerequisite", () => {
  const dir = tmpdir("doctor-stale-plans-prereq-");
  fs.writeFileSync(path.join(dir, "PLANS.md"),
    `## Planned\n\n### Series, part 1/2: first (planned ${daysAgoStamp(20)})\n\n### Series, part 2/2: second (planned ${daysAgoStamp(20)}, requires part 1/2 landed)\n`);
  const out = checkStalePlans(dir);
  assert.equal(out.level, "warn");
  assert.ok(out.detail.startsWith('PLANS.md plan #1 "Series, part 1/2'), out.detail);
  assert.ok(!out.detail.includes('#2'), out.detail);
});

test("checkStalePlans skips a claimed plan", () => {
  const dir = tmpdir("doctor-stale-plans-claimed-");
  const title = `Claimed plan (planned ${daysAgoStamp(20)})`;
  fs.writeFileSync(path.join(dir, "PLANS.md"), `## Planned\n\n### ${title}\n`);
  saveRunnerState(dir, {
    ...freshRunnerState("feature-2"),
    claim: { file: "PLANS.md", key: entryKey(title), title, at: Date.now(), source: "assigned" },
  });
  assert.deepEqual(checkStalePlans(dir), { level: "ok", detail: "no planned plan free for the feature role has waited more than 14 days for a run" });
});
