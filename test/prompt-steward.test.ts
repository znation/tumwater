import test from "node:test";
import assert from "node:assert/strict";
import { buildRunPrompt } from "../src/prompt/prompt.js";
import { ROLES, roleById } from "../src/roles/roles.js";
import { oneLine } from "./helpers/oracles.js";

// Prompt contract for the steward role (plans/steward-role.md): a markdown-only curation
// role on a slow clock. Every run is a fresh session with no memory of earlier curation
// moves, so the find text must carry the move list, the markdown-only restriction, and its
// deletion/principles powers in prose; these assertions pin that contract. Same whitespace-
// collapsed matching as the refusal and questions contracts above — the prose is hard-wrapped
// and formatting runs reflow it, so assertions match content, not layout.

const steward = roleById("steward");

test("the steward role exists last in catalog order", () => {
  assert.ok(steward, "roleById('steward') returns a role");
  const ids = ROLES.map((r) => r.id);
  // The director is appended separately by allRoleIds(), so within the catalog the steward
  // sits right after improve — exactly the lowest tie-break priority planned.
  assert.equal(ids[ids.indexOf("improve") + 1], "steward", "steward sits right after improve");
  assert.equal(steward.title, "backlog curator");
});

test("the steward prompt makes ONE curation move from the planned list", () => {
  const find = oneLine(steward!.find);
  // It re-reads the durable state first — QUESTIONS.md only conditionally (init seeds it,
  // but older repos may not have it).
  assert.match(find, /Re-read the brief, PRINCIPLES\.md, PLANS\.md, BUGS\.md/);
  assert.match(find, /and QUESTIONS\.md if it exists/);
  assert.match(find, /skim the codebase's shape \(sizes, module list, test count\)/);
  // One move per run, and the five planned moves: prune plans (with an epitaph), flag
  // drift as a PLANS.md note, tighten or update a principle or complexity budget in
  // PRINCIPLES.md, record a structural risk in BUGS.md, promote a recurring gap tag.
  assert.match(find, /make ONE curation move, the most valuable one/);
  assert.match(
    find,
    /delete or merge stale\/duplicative\/superseded PLANS\.md entries: move each one under PLANS\.md's ## Done with a one-line epitaph as its body/,
  );
  assert.match(find, /flag drift between what is being built and the brief as a PLANS\.md note/);
  assert.match(find, /tighten or update a principle or complexity budget in PRINCIPLES\.md/);
  assert.match(find, /record a structural risk in BUGS\.md/);
  assert.match(
    find,
    /promote a recurring non-`none` `gap:` tag — three or more Fixed entries carrying it — into a PLANS\.md entry for the infrastructure that would retire it, citing those entries/,
  );
});

test("the steward prompt restricts writes to markdown", () => {
  // Markdown-only is what keeps the role review-exempt (the gate's *.md exemption) and
  // safe on a slow clock: its diffs can never break the build. LESSONS.md is markdown, so
  // the shared-store rule rides the same restriction.
  const find = oneLine(steward!.find);
  assert.match(find, /You edit only markdown — never source\./);
  assert.match(find, /LESSONS\.md is the steward's shared store, like PRINCIPLES\.md/);
  assert.match(find, /no other role writes to it/);
});

test("the steward's find list carries the lessons-grooming move, its promotion order, and the retire-after-merge rule", () => {
  // plans/tracked-lessons.md "The decision": two or more stores holding a lesson is the evidence
  // it is shared, a one-store lesson past the guard goes to its role's LESSONS.md section, every
  // promotion carries the provenance tag, and a store copy is retired only once its promotion is
  // on main — never in the run that promotes it.
  const find = oneLine(steward!.find);
  assert.match(find, /a lesson held by two or more stores is evidence it is shared/);
  assert.match(
    find,
    /a PLANS\.md or BUGS\.md entry to fix the cause, a PLANS\.md entry to put the fix in the failing check's message, a LESSONS\.md lesson, or the stores as they are/,
  );
  // The one-store rule: past the guard and still true, the lesson goes to its role's section.
  assert.match(
    find,
    /a lesson only one store holds, past the 3-day guard and still true, goes to its role's LESSONS\.md section; an episodic or untrue lesson is retired instead/,
  );
  // Every promotion carries the provenance tag.
  assert.match(find, /Every promotion ends with a ` \[from <store> L<n>, …\]` provenance tag naming the store lessons it came from/);
  // Retire only after the promotion is on main: a tag on main names the copy, and the promoting
  // run never retires.
  assert.match(
    find,
    /Never retire a store copy in the run that promotes it: retire only the copies a tag on main already names/,
  );
  assert.match(find, /keep a copy whose home is a PLANS\.md or BUGS\.md fix until that entry is done/);
  assert.match(find, /merge near-duplicates, retire a lesson main has made untrue, and correct a lesson that cites the wrong id/);
  assert.match(find, /Read the stores with `tumwater-notes lessons --all` — they never ride into the prompt/);
  // A retire-only grooming run leaves no diff and ends with the sentinel; a promoting run leaves
  // a LESSONS.md diff and merges like any steward change.
  assert.match(
    find,
    /A run that only retires store copies reports what it changed and ends with the nothing-to-do sentinel; a run that promotes leaves a LESSONS\.md diff and merges like any steward change/,
  );
});

// Finished history is archived, not curated (plans/backlog-archive.md): finished entries live in
// PLANS-DONE.md and BUGS-FIXED.md, which nothing reads whole, so the steward never compresses
// or trims them — that move, and its ten-entry window, is retired — and reads them only by
// search or by an entry's line range.

test("the steward reads the archive files only by search or range and never compresses them", () => {
  const find = oneLine(steward!.find);
  assert.match(find, /PLANS\.md and BUGS\.md hold open work, so read them whole when your move needs it/);
  assert.match(find, /Finished entries live in PLANS-DONE\.md and BUGS-FIXED\.md, newest first, and those files only grow: never read them whole/);
  assert.match(find, /Search them with `grep -n`, and read an entry by its line range only where your move needs its body/);
  assert.match(find, /Finished history is not curated: nothing reads the archive files whole, so they are never compressed or trimmed/);
  assert.doesNotMatch(find, /compress older ones to one line each/);
  assert.doesNotMatch(find, /records-overflow/);
  assert.doesNotMatch(find, /no archive file/);
});

test("the steward's epitaph keeps the entry's title for the citation guard and lets tumwater archive it", () => {
  const find = oneLine(steward!.find);
  assert.match(find, /\(tumwater archives it to PLANS-DONE\.md when your change commits\), keeping the entry's title/);
  assert.match(find, /`plans-citations\.test\.ts` fails when a `PLANS\.md "<title>"` citation/);
});

test("buildRunPrompt for steward carries the find text plus the shared rules", () => {
  const prompt = buildRunPrompt({ role: steward! });
  assert.match(prompt, /"steward" role \(backlog curator\)/);
  assert.ok(prompt.includes(steward!.find.trim()), "the full find text is embedded");
});

test("buildRunPrompt renders the lessons digest the steward's assembly supplies", () => {
  // The digest is computed by run-prompt.ts (run-prompt.test.ts plants the stores and checks
  // the assembled prompt); this pins the rendering seam: the line rides the task text when
  // supplied, and a role whose assembly supplies none is byte-identical without it.
  const prompt = buildRunPrompt({
    role: steward!,
    lessonsDigest: "Lessons digest: 2 of 3 stores at cap, 41 lessons held, 3 waiting, 1 promoted, last groomed 2026-12-10.",
  });
  assert.match(prompt, /Lessons digest: 2 of 3 stores at cap, 41 lessons held, 3 waiting, 1 promoted, last groomed 2026-12-10\./);
  assert.doesNotMatch(buildRunPrompt({ role: steward! }), /Lessons digest/);
});
