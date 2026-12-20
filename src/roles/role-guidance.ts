/** Shared instruction fragments role prompts and prompt assembly embed verbatim. Pure
 * data: this module imports only the dependency-free legacy-role-ids, so prompt assembly
 * can depend on it without a cycle.
 * Split from roles.ts, whose catalog (now role-catalog.ts) find texts embed these fragments
 * while prompt.ts embeds them too — the wording is one concern, the catalog another. */
import { roleCommitGrep } from "./legacy-role-ids.js";

/** Shared guidance for any role about to record a plan or bug: split independent parts
 * into their own entries. Defined once so the director and role prompts cannot drift.
 * Lives here (not in prompt.ts) because two role `find` texts embed it — keeping this
 * module import-free, with the dependency running one way: prompt assembly → roles,
 * and the catalog → here. */
export const DECOMPOSITION_GUIDANCE = `Before recording a plan or bug, check whether it decomposes
into independent subparts (separate features, or separate bugs). If it does, record each part as
its own PLANS.md/BUGS.md entry that cross-references its siblings, so roles can pick them up
independently; if the parts are not truly independent, keep a single entry. A heading that carries
\`mirrors GitHub issue #<n>\` passes that phrase to every part it is split into, and to the survivor
of a duplicate retire.`;

/** Shared instruction for closing a backlog entry (the feature role moving a plan to Done,
 * the bugfix role moving a bug to Fixed). Written against the observed failure (PLANS.md
 * 2026-09-30, part 1/3): "move it to a Done section" reads as "create a section", and five
 * commits left PLANS.md with two `## Done` headings — so the wording names the file's EXISTING
 * resolved heading, forbids touching `## ` structure, and gives the verifiable invariant
 * (the same headings before and after). Lettered sub-steps, because the callers embed it as one
 * numbered step of their task. The pasted entry does not stay there: tumwater moves it to the top
 * of `archive` when the change commits (plans/backlog-archive.md), which the last line says so no
 * run opens the archive to do it by hand. Takes the file, section and archive names so the feature
 * and bugfix texts cannot drift apart; lives here with the other shared fragments. Also takes
 * the closing token ("done" for a finished plan, "fixed" for a BUGS.md record) chosen by the
 * caller, so the verb and the heading-key rule are named instead of left for the role to guess. */
export function backlogMoveGuidance(file: string, openSection: string, resolvedSection: string, archive: string, token: string): string {
  return `move the entry, step by step:
      a. cut the entry out of \`${openSection}\`;
      b. add the closing stamp to its \`### \` heading, at the end — \`— ${token} YYYY-MM-DD by the <role> role\`
         (a finished plan appends it after its existing \`(planned …)\` parenthetical; the heading
         text before its first \` (\` must not change, or the gate reads it as a brand-new entry
         under \`${resolvedSection}\` rather than a move);
      c. paste it as the first entry under the file's existing \`${resolvedSection}\` heading;
      d. if it was the last entry under \`${openSection}\`, leave a \`_None yet._\` placeholder
         there.
      Never add, remove, or rename a \`## \` heading: \`grep -n '^## ' ${file}\` must list the
      same headings before and after the edit. When your change commits, tumwater moves the
      pasted entry to the top of ${archive}; do not open or edit ${archive} yourself.`;
}

/** The heading clause requiredParts parses, spelled as the parser reads it. Interpolated because
 * a comment inside the template would become prompt text. Exported so the plan charter's retire
 * clause (part 6/6) names the same spelling. */
export const REQUIRES_PART_FORM = "requires part N/M landed"; // vocabulary-ok: requiredParts parses this heading syntax

/** Shared sizing rule for anyone writing a plan (the plan role and the director): the feature
 * role is one mid-sized local model working alone in one run, and the review gate rejects a
 * change that lands less than its entry promises — so a plan must fit that run. Oversized plans
 * were the pattern behind "half-done against its own plan" rejections. The last sentence is the
 * self-hosting build lag (BUGS.md 2026-09-23): plan 4b bundled "the merge preserves the live
 * tumwater.json" with the `git rm` that needed it, the running build predated the preservation,
 * and its own fast-forward deleted the config. */
export const PLAN_SIZING = `Size every plan to ONE implementation run by a mid-sized model working
alone: a handful of files, at most a few hundred lines of change including tests, and no design
question left open for the implementer. Anything larger is split into independently mergeable
sub-plans that cross-reference each other, each with its own acceptance criteria. A sub-plan that
depends on a sibling spells that dependency as ${REQUIRES_PART_FORM}, in quotes, in its
heading's trailing parenthetical; it is the only form the claim allocator reads, so a dependency
worded any other way (such as blocked by part 1/2, after part 1/2, or follows part 1/2) does not
hold the part until its prerequisite leaves ## Planned. Anchor plans on
file paths and symbol names — functions, types, constants, test names — never on line numbers or
ranges, because line anchors go stale with every merge. When tumwater is building itself,
every commit merges under the build that predates it, so a
change to how merges behave and any step that depends on it are separate sub-plans, the second
merge only once the first is the running build.`;

/** Shared guidance for anyone writing a plan (the plan role, the organize role, and the
 * director): a new plan joins the BACK of the `## Planned` queue, never the top. Part of the
 * define-once pattern of DECOMPOSITION_GUIDANCE/PLAN_SIZING — file order under `## Planned` IS
 * the work queue: claim assignment takes the first free entry in file order (`assignNext`,
 * src/scheduling/claims.ts), so an entry set at the top jumps ahead of work already waiting.
 * Lives here because three role `find` texts and the director's routing bullet embed it. */
export const PLAN_QUEUE_GUIDANCE = `A new plan joins the queue at the BACK: append the entry at the
END of \`## Planned\`, after every existing entry, never at the top. File order under
\`## Planned\` is the work queue — claim assignment takes the first free entry in that order
(\`assignNext\`, src/scheduling/claims.ts) — so an entry inserted at the top jumps ahead of work
already waiting.`;

/** The closed vocabulary for the validation-gap trace (plans/repair-traces.md): what made a bug
 * hard to *confirm*, which is the only evidence of where this project's test infrastructure is
 * weakest. Closed on purpose so the traces aggregate, and `none` is a written value rather than an
 * omitted line so a tally's denominator stays honest. Defined once so the bugfix and steward find
 * texts embed the same list; one query counts both the verbatim line and the compressed suffix. */
export const VALIDATION_GAP_TAGS: readonly string[] = [
  "none",
  "no-repro",
  "no-fake",
  "real-run-needed",
  "no-observability",
  "slow-check",
  "unclear-invariant",
];

/** Shared rendering of the validation-gap trace, embedded verbatim by the bugfix and steward find
 * texts (the define-once pattern of DECOMPOSITION_GUIDANCE/PLAN_SIZING). It carries the write form
 * and the meaning of every tag, one tag per line; the tally query lives in VALIDATION_GAP_TALLY. */
export const VALIDATION_GAP_GUIDANCE = `The validation-gap trace: every Fixed entry records what
made the bug hard to CONFIRM — not to fix — as one line, \`**Validation gap:** <tag> — <one sentence>\`.
<tag> is exactly one of:
   - none — the existing suite reproduced and confirmed it; nothing was missing
   - no-repro — could not reproduce it deterministically
   - no-fake — needed a fake or shim that did not exist
   - real-run-needed — no offline path covered it; a real bounded run was required
   - no-observability — the failure left no trace
   - slow-check — the only verification was slow enough to shape the fix
   - unclear-invariant — had to reconstruct what the code was supposed to guarantee first; record the reconstructed invariant in docs/invariants.md in the same commit so a later bug in that area does not reconstruct it again
When nothing fits exactly, use the closest tag and say so in the sentence — never invent a
tag. \`none\` is written, never omitted, so a tally has an honest denominator.`;

/** The one query that tallies validation-gap tags across BUGS.md and BUGS-FIXED.md (where fixed
 * bugs are archived), counting both the verbatim \`**Validation gap:**\` line bugfix writes and
 * the \`gap: <tag>\` suffix of the one-line records the steward used to compress older entries to.
 * Split from VALIDATION_GAP_GUIDANCE so only the steward — the one role that aggregates the
 * tags — carries it; a bugfix run writes one line and never needs the tally. */
export const VALIDATION_GAP_TALLY = `One query counts both the verbatim line and the older compressed
\`gap: <tag>\` suffix across BUGS.md and its archive: \`grep -sohE 'gap:[*]{0,2} ?[a-z-]+' BUGS.md BUGS-FIXED.md | sed -E 's/^gap:[*]{0,2} ?//' | sort | uniq -c\`.`;

/** The one query a *consumer* of the validation-gap traces — a role like coverage that picks its
 * next target from the record of what made past bugs hard to confirm — runs to pull the
 * recent, still-full-body entries. Split from VALIDATION_GAP_TALLY (the steward's aggregate
 * count) because this one lists the *entries*, newest-first: \`head\` not \`tail\`, since
 * \`## Fixed\` is newest-first, so the recent full-body entries sit at the top, for a role to
 * read each hit's free text. It reads BUGS.md's own section first, then BUGS-FIXED.md, where
 * fixed bugs are archived (plans/backlog-archive.md); \`-s\` keeps a missing archive quiet, and
 * each hit names its file and line. Built from the closed vocabulary (minus \`none\`, which
 * names nothing to build) so it cannot drift. */
export const VALIDATION_GAP_QUERY = `grep -snE '\\*\\*Validation gap:\\*\\* (${VALIDATION_GAP_TAGS.filter(
  (t) => t !== "none",
).join("|")})' BUGS.md BUGS-FIXED.md | head -20`;

/** Shared guidance for the role that confirms bugs (bugfix, embedded in both of its charters):
 * the shared confirm families standing behind the no-repro and no-fake validation-gap tags,
 * which kept paying for throwaway probes the families already cover. Named after its content
 * like its siblings: the three family paths, what each holds, and the grow-the-family rule — an
 * uncovered shape is built inside the family it belongs to with its pin extended, so the next
 * fixer finds a named reproducer instead of rebuilding one. */
export const CONFIRM_FAMILIES_GUIDANCE = `Before building a throwaway reproducer, fake, or temp
dir, check the shared confirm families first — each exists so the next fixer finds a named
reproducer instead of rebuilding one:
   - \`test/fixtures/race-fixtures.ts\` — deterministic reproducers for the time/load-window
     races behind \`no-repro\` bugs: \`holdChildUnderSaturation\` stands in for a saturated host,
     \`slowFirstCallShim\` delays a command's first call, and \`collisionPinnedCommit\` with
     \`RACE_COLLISION_STAMP\` collides two fixture commits in one wall-clock second; its header
     keeps two confirmations as recipes — the delay-injection mutation probe and the
     repeat-until-green confirmation.
   - \`test/fakes/\` — the catalog of test fakes and shims (the model shims, gh, the command
     runner, the fake clock, transient failures, and the rest) that retires the \`no-fake\` gap:
     \`test/fakes-catalog.test.ts\` pins every module's contract — the four model shims, gh, the
     command runner, the response capture, the process probe, the session record, the clock, the
     transient failures and the event log — so a changed shape reddens the pin, not a consumer.
   - \`tmpdir()\` in \`test/fixtures/repo-fixtures.ts\` — the sanctioned temp-dir helper, behind
     the leak scan that fails a raw \`mkdtempSync\` under \`os.tmpdir()\`.
When the shape you need is not covered, do not fork a one-off probe: build the new piece inside
the family it belongs to and extend that family's pin in the same change, so the next fixer
finds a named reproducer instead of rebuilding a throwaway one.`;

/** The literal prefix every Needs-review note starts with — with its optional bold span.
 * Exported so a reader that only recognizes the note (the backlog index's ` [blocked:
 * needs review]` mark) can match the prefix instead of parsing the date or the wording
 * out of the full template. The rejected-final-round note the feature role appends
 * (gate-notes.ts) also
 * begins with this prefix, so it reads as a Needs-review note and is classified by entryHold
 * accordingly. The leading `*{0,2}` is not cosmetic: a role that writes the note without the bold
 * span (a model dropping the `**` on `NEEDS_REVIEW_NOTE` / `PLAN_DEFECT_NOTE`) still writes a
 * note this matches, so a missing span never makes a hold invisible to the readers that match
 * on this prefix — the one home of the prefix is the one widened to accept both spellings. */
export const NEEDS_REVIEW_PREFIX = `**Needs review `;

/** True when the trimmed `line` is a Needs-review hold note: it starts with the optional bold
 * span (the `*{0,2}` matches the template's `**Needs review …**` **and** the same note written
 * without the span, `Needs review …`, which a model dropping the `**` writes) and the word after
 * `Needs review` is the `<YYYY-MM-DD>` a real note stamps. The date requirement keeps a prose
 * mention — a line whose word after `Needs review` is not a date (a template like
 * `**Needs review <YYYY-MM-DD> …**`, a quoted note, a charter's `Needs review …` phrase) from
 * holding an entry. The one home of the "this line is a Needs-review note" rule, so eligibility
 * (entryHold / withoutNeedsReviewNotes / noteText) and the doctor's stalled-entries scan cannot
 * drift on whether a span-less note is seen. */
export function isNeedsReviewNoteLine(line: string): boolean {
  const t = line.trimStart();
  const m = /^\*{0,2}Needs review\s+(\S+)/.exec(t);
  return m !== null && /^\d{4}-\d{2}-\d{2}$/.test(m[1]!);
}

/** True when the trimmed `line` is a director-handoff hold line: it starts with the optional
 * bold span and the word after `Director handoff` is a date, the rule isNeedsReviewNoteLine
 * applies to Needs-review notes (BUGS.md 2026-11-11). The closing bold span is optional and may
 * sit against the date (`**Director handoff 2026-11-11**`), so 0-2 trailing asterisks are
 * tolerated before the date check; a prose mention not shaped as a note never holds an entry. */
export function isDirectorHandoffLine(line: string): boolean {
  const t = line.trimStart();
  const m = /^\*{0,2}Director handoff\s+(\S+)/.exec(t);
  return m !== null && /^\d{4}-\d{2}-\d{2}\*{0,2}$/.test(m[1]!);
}

/** True when the trimmed `line` is a bugfix Progress note (the resolution reader, below, uses it
 * to tell a resolved handoff from an outstanding one). Matched as a bold-span-optional prefix, the
 * same convention as the other hold notes. */
export function isProgressLine(line: string): boolean {
  const t = line.trimStart();
  return t.startsWith("**Progress ") || t.startsWith("Progress ");
}

/** Whether an entry is held for the director: it carries a `**Director handoff <date>**` marker
 * line and no Progress or Needs-review line in its body. A `**Progress …**` note or a `**Needs
 * review …**` note the director appends in response supersedes the marker, so the entry is no
 * longer with the director and the index releases it. Placement is irrelevant — a resolution line
 * anywhere in the body clears the hold — so the reader never needs the marker to sit in a
 * particular spot. (BUGS.md 2026-11-11: the handoff used to be re-derived from the prose Progress
 * note each run, and a model that misread it kept an answered entry eligible and idled; the marker
 * makes the state a machine the index derives, and this reader is its one home.) */
export function withDirectorHold(body: string): boolean {
  const lines = body.split("\n").map((raw) => raw.trimStart());
  if (!lines.some(isDirectorHandoffLine)) return false;
  return !lines.some((t) => isProgressLine(t) || isNeedsReviewNoteLine(t));
}

/** How many days a bugfix wait (`**Needs review <date> by bugfix: …**`) may go without a
 * recurrence before tumwater closes its bug (backlog-bug-waits.ts). A week of hourly full checks
 * on main is well over a hundred runs of the test, so a flake that stays away that long is gone
 * or too rare to chase from evidence; if it comes back it is filed afresh. Shared with the bugfix
 * charter, which tells the role how its wait ends, and the doctor's `held bugs` row. */
export const BUGFIX_WAIT_QUIET_DAYS = 7;

/** The markdown note the feature role appends to a plan it cannot finish in one run, so the plan
 * role can split it. Mirrors the **Refused …** note convention: a note the next fresh run reads,
 * with no code parsing it. Defined once so the feature and plan texts and the director's routing
 * clause cannot drift. No writer carries a `(held <N>)` count anymore: a too-large note stays
 * flat, so a new hold never escalates to the operator's desk. */
export const NEEDS_REVIEW_NOTE = `${NEEDS_REVIEW_PREFIX}<YYYY-MM-DD> by feature: too large for one run**`;

/** The literal reason the automatic convergence hold writes into a held plan's note
 * (holdEntryAfterExhaustion, src/runner/runner-revision.ts, builds the note as
 * `**Needs review … by <role>: could not converge — <surviving objections>**`, INV-BH4).
 * Exported so the writer and the reader share one literal: it sits between holdEntryAfterExhaustion
 * (which writes the note) and the plan role's charter (role-catalog.ts `find`) which reads it, so
 * reason to recognize the automatic hold as distinct from the feature role's too-large
 * ${NEEDS_REVIEW_NOTE} note — it carries no `could not converge` text, so the charter routes
 * each hold to its own action without matching on a second literal. Add no second spelling of
 * this text. */
export const CONVERGENCE_HOLD_MARKER = "could not converge";

/** The literal marker the feature role writes inside a Needs-review note when a planned entry's
 * approach or acceptance criteria resists implementation, so the plan role re-specifies the plan
 * instead of the refusal landing on the human user's desk. Mirrors the convergence hold: the note
 * reads `**Needs review <YYYY-MM-DD> by feature: plan defect — <objection>**`, carrying this
 * text only in the note body after the prefix, so entryHold classes it as a plain needs-review
 * hold and the feature role (which reads a Needs-review note as a park) skips it. Exported so the
 * feature charter (which tells the feature role to write it) and the plan charter (which reads it
 * to replan) share one literal like the convergence marker does. Add no second spelling of this
 * text. */
export const PLAN_DEFECT_MARKER = "plan defect";

/** The template for the replan hand-back note the feature role appends to a planned entry whose
 * approach or criteria are wrong, routing it to the plan role instead of a Refused note. The
 * objection the feature role recorded goes after the marker's dash, so the plan charter can name
 * it (`the objection after the marker`) without parsing the note body itself. */
export const PLAN_DEFECT_NOTE = `${NEEDS_REVIEW_PREFIX}<YYYY-MM-DD> by feature: ${PLAN_DEFECT_MARKER} — <objection>**`;

/** The template for the first body line of a plan closed without being built: the plan role
 * retires it (plans/duplicate-plans.md "Decision" 2) — the heading takes the `retired` stamp the
 * structure rule and backlog readers of part 1/6 parse, and this line records who closed it and
 * the evidence. Defined once so the plan charter (which tells the plan role to write it) and the
 * staging evidence check of part 5/6 (which validates it) share one shape, the way
 * ${PLAN_DEFECT_NOTE} is shared by the feature and plan charters. */
export const RETIRED_NOTE = `**Retired <YYYY-MM-DD> by <role>: <evidence>**`;

/** How a role with no backlog (organize, clean, dedupe, perf, security, robustness, improve) finds
 * its one task, as numbered steps. Written against the observed failure: with nothing to point
 * at, a local model reads the codebase file by file — thirty whole-file reads, ~300 KB of tool
 * output — and then either fills its window or declares nothing-to-do (improve: 41 of 44 runs in
 * the first week of September landed nothing). Cheap signals shortlist candidates; a decision
 * deadline ends the search; the harness's own commit subjects (`tumwater(<role>): …`) are the
 * only cross-run memory of what the role did lately, so the text names them. Takes the role id
 * so the git command is literal, not a placeholder the model has to fill in. */
export function searchGuidance(roleId: string): string {
  return `How to search — do not read the codebase file by file: a whole-tree survey costs most of
the run and rarely finds anything a targeted look would not.
   1. Start from cheap signals, as sibling tool calls in one turn — turns, not tool calls, are
      the expensive unit: \`git log --stat -15\` (recent churn is where problems accumulate),
      \`wc -l\` over the source files (size outliers), and \`grep -rn\` for the specific pattern
      you are after.
   2. Skip what your own role handled lately: \`git log --oneline -15 ${roleCommitGrep(roleId)}\`
      lists it — tumwater's commit subjects say what each role did.
   3. Vary the slice you look at across runs (a different directory, module, or recency window)
      so successive runs do not all converge on the same files.
   4. Shortlist at most five candidate files and inspect them with \`grep -n\` and ranged reads;
      open a file whole only when it is under ~300 lines.
   5. Decide within ~15 tool calls, in a handful of turns: if no candidate clearly clears the bar
      by then, there is nothing to do — searching longer rarely changes the answer. The bar is
      real value, not size: a small change that is clearly correct and useful clears it.`;
}
