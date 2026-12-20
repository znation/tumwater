import { andMore, quoteHeading, readBacklogChecked, staleWaitOutcome, REFUSAL_NOTE_MAX, STALE_QUESTION_DAYS, STALE_BUG_DAYS, fixedRecordsToCheck } from "./doctor-backlog.js";
import { truncate } from "../text/text.js";
import { plural, agree } from "../text/phrases.js";
import { ageInDays, filingDate, openBugEntries, openQuestionEntries, plannedPlanEntries } from "../backlog/backlog.js";
import { questionFilingDate } from "../backlog/backlog-question-answer.js";
import { duplicateOpenQuestions } from "../backlog/backlog-structure.js";
import { entryHoldAgainst, needsReviewNote, refusalNote } from "../backlog/backlog-eligibility.js";
import { plannedPartKeys, plansWaitingOn, prerequisitesMerged } from "../backlog/backlog-parts.js";
import { lastDate } from "../backlog/backlog-md.js";
import { BUGFIX_WAIT_QUIET_DAYS } from "../roles/role-guidance.js";
import { formatTimestamp } from "../text/datetime.js";
import { stringList } from "../files/json-object.js";
import { readEventsSince } from "../events/event-window.js";
import { warningMessage, type HarnessEvent } from "../events/events.js";
import { type CheckOutcome, okOutcome, warnOutcome } from "./doctor-outcome.js";

/** The doctor's open-bug and question checks, split out of doctor-backlog.ts: questions that
 * have waited too long for an answer (checkStaleQuestions), duplicate open questions
 * (checkDuplicateOpenQuestions), bugs left unfixed (checkStaleBugs), fixed records whose quoted
 * test regressed (checkRegressedFixes), and entries parked by a Refused note
 * (checkRefusedEntries). They import the shared helpers
 * (readBacklogChecked, andMore) from doctor-backlog.ts, plus the age/trim bounds, and
 * all warn instead of failing: a stale or
 * parked entry is operator signal, not a broken environment. doctor.ts composes them beside the
 * plan-structure and queue checks; the shared CheckOutcome shape is imported from
 * doctor-outcome.ts. */

/** Stale questions — open QUESTIONS.md questions that have waited more than 7 days for an
 * answer. A team can stay parked on a question for days while `tumwater doctor` reports
 * nothing; the `--list` age (`questionAgeSuffix` on `tumwater questions`) is the only other
 * place the wait shows, and only when the operator asks. Reads the tree at `root` — the
 * primary checkout IS main's tree — like checkRefusedEntries, reusing
 * `questionFilingDate`/`openQuestionEntries` (src/backlog) unchanged. The age is the whole
 * days between the heading's `(asked by …)` stamp and now through backlog.js's ageInDays,
 * the one age formula, floored at 0; an undated heading is skipped. A warn, never a fail —
 * the checkStalledEntries/checkRefusedEntries precedent: a question awaiting a human is
 * operator signal, not a broken environment. */
export function checkStaleQuestions(root: string): CheckOutcome {
  const doc = readBacklogChecked(root, "QUESTIONS.md");
  if (typeof doc !== "string") return doc;
  const stale = openQuestionEntries(root).flatMap((q) => {
    const stamp = questionFilingDate(q.title);
    if (stamp === null) return [];
    const days = ageInDays(stamp);
    return days >= STALE_QUESTION_DAYS ? [{ title: q.title, days }] : [];
  });
  return staleWaitOutcome(stale,
      "no open question has waited more than 7 days for an answer",
      "QUESTIONS.md question", "an answer",
      () => `a question that waits too long for a human answer is worth your attention`);
}

/** Duplicate open questions — two or more QUESTIONS.md `## Open` questions sharing one entry
 * key (the stamp-removed, collapsed, lowercased title) or one series part label: a hand-edited
 * or replayed twin the land fast-forward arm never repairs and no role prompt block reads.
 * The row is the on-demand surface for the shape the registered live-questions-duplicates scan
 * gates at the merge — the answer flow is position-keyed, so two open copies of one question
 * get answered twice. Warn, never a fail: the author who posted the extra copy retires it,
 * keeping the file-order survivor, the scan-first rhythm the bugs corner keeps. Reads the tree
 * at `root` through the same exported duplicateOpenQuestions the scan's findings call, with
 * the checkStaleQuestions read prologue. */
export function checkDuplicateOpenQuestions(root: string): CheckOutcome {
  const doc = readBacklogChecked(root, "QUESTIONS.md");
  if (typeof doc !== "string") return doc;
  const groups = duplicateOpenQuestions(doc);
  const [first, ...rest] = groups;
  if (first === undefined) {
    return okOutcome("no two ## Open questions share one entry key or series part label");
  }
  const survivor = quoteHeading(first.titles[0] ?? "");
  const held = first.titles.map((t) => quoteHeading(t)).join(", ");
  const more = andMore(rest, (g) => quoteHeading(g.titles[0] ?? ""));
  return warnOutcome(
    `QUESTIONS.md ## Open holds ${held} — ${plural(first.titles.length, "open question", "open questions")} ` +
      `share one entry key or series part label: retire the extra ${agree(first.titles.length - 1, "copy", "copies")} ` +
      `(keep ${survivor}, the file-order survivor) so the question is not answered twice${more}`);
}

/** Stale bugs — unrefused, unheld open BUGS.md bugs whose `(found by … YYYY-MM-DD)` or
 * `(reported …)` stamp is at least 3 days old. The bugfix role fixes a bug within hours, so one
 * that sits means no role is fixing it. Positions are the 1-based `bug --list` numbers; a refused
 * bug is skipped (checkRefusedEntries names it), a bug parked by a Needs-review note is skipped
 * (the note names what would make it fail, so it is not unfixed), and so is an undated heading.
 * A warn, never a fail. */
export function checkStaleBugs(root: string): CheckOutcome {
  const doc = readBacklogChecked(root, "BUGS.md");
  if (typeof doc !== "string") return doc;
  const stale = openBugEntries(root).flatMap((entry, index) => {
    if (refusalNote(entry.body) !== null || needsReviewNote(entry.body) !== null) return [];
    const stamp = filingDate(entry.title);
    if (stamp === null) return [];
    const days = ageInDays(stamp);
    return days >= STALE_BUG_DAYS ? [{ position: index + 1, title: entry.title, days }] : [];
  });
  return staleWaitOutcome(stale,
      "no open bug free for the bugfix role has waited more than 3 days for a fix",
      "BUGS.md bug", "a fix",
      (first) => `no role is fixing it: check that the bugfix role is enabled and not failing, ` +
          `or retract it with \`tumwater bug --cancel ${first.position}\``);
}

/** Held bugs — BUGS.md `## Open` has entries but every one is held (a Needs-review or Refused
 * note, or a prerequisite still planned), so the bugfix role skips every run (admit.ts's
 * standDownForNoWork) and does not hunt for latent bugs either, which it does only when `## Open`
 * is empty. checkStaleBugs and checkStalledEntries both leave out the bugfix role's own
 * wait-for-the-next-failure notes, so without this row a backlog of them idles every bugfix
 * runner while nothing says so (2026-10-30: 16 of 16 open bugs held, six runners idle for hours).
 * Holds are judged by entryHoldAgainst, the rule the scheduler applies. A warn, never a fail. */
export function checkHeldBugs(root: string): CheckOutcome {
  const doc = readBacklogChecked(root, "BUGS.md");
  if (typeof doc !== "string") return doc;
  const open = openBugEntries(root);
  if (open.length === 0) return okOutcome("no open bug, so the bugfix role hunts for one");
  const parts = plannedPartKeys(plannedPlanEntries(root));
  const holds = open.map((entry) => entryHoldAgainst(entry, parts));
  const free = holds.filter((hold) => hold === null).length;
  if (free > 0) {
    return okOutcome(`${free} of ${plural(open.length, "open bug")} ${agree(free, "is", "are")} free for the bugfix role`);
  }
  const review = holds.filter((hold) => hold === "needs-review").length;
  const recurrence = holds.filter((hold) => hold === "awaiting-recurrence").length;
  const refused = holds.filter((hold) => hold === "refused").length;
  const prerequisite = open.length - review - recurrence - refused;
  const counts = [
    recurrence > 0 ? `${recurrence} waiting for a recurrence` : "",
    review > 0 ? `${review} by a Needs review note` : "",
    refused > 0 ? `${refused} by a Refused note` : "",
    prerequisite > 0 ? `${prerequisite} by a planned prerequisite` : "",
  ].filter((c) => c !== "").join(", ");
  // A wait for a recurrence clears on its own (backlog-bug-waits.ts), so the row says when.
  const clears = recurrence > 0
    ? ` — a bug waiting for a recurrence is taken again when its test fails again, and closed after ` +
      `${BUGFIX_WAIT_QUIET_DAYS} days without one`
    : "";
  return warnOutcome(`every one of the ${plural(open.length, "open bug")} in BUGS.md is held (${counts}), so the bugfix role ` +
      `skips every run and hunts for no new bug${clears} — list them with \`tumwater bug --list\` and lift each note that no ` +
      `longer applies with \`tumwater bug --release <n>\``);
}

/** The first span between straight double quotes in a bug heading that is at least 12
 * characters long — the test name a flake bug's heading quotes — or null. The floor stops a
 * short quoted word from matching unrelated failures. */
export function quotedTestName(title: string): string | null {
  return /"([^"]{12,})"/.exec(title)?.[1] ?? null;
}

/** Local midnight at the end of a `YYYY-MM-DD` day, in ms: the earliest instant a failure can
 * be told apart from the one a same-day note or fix record was written about. NaN for a
 * malformed date. */
function dayAfterMs(date: string): number {
  return new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)) + 1).getTime();
}

/** True when `text` is a check-failure report that names `name` as a test that failed — the
 * doctors' recurrence/regression evidence. The recurrence scans must not count any line that
 * merely *contains* the quoted test name as the flake's return, or a warning that only quotes
 * it — a quarantine-release lifecycle line, an unfiled-flake or housekeeping warning, a
 * merge-blocked note, review prose — gets quoted as the failure that proves a recurrence or
 * regression. Only the actual failure shapes the harness writes count: a `✖ <name>`
 * failed-test line (which the gate's and merge's flake warnings quote verbatim — the `… failed
 * then passed on retry — flaky: ✖ <name>…` pair and `known-flaky failure, merge kept:` — and
 * which a check's own failing-test detail is built from), or a gate warning that lists `name`
 * among main's known failures (`… known failures: <names>`) or a stale base's already-failed
 * set (`… already failed, and main … is green: <names>`). Anything else names the test without
 * failing it. */
function isCheckFailure(text: string, name: string): boolean {
  if (!text.includes(name)) return false;
  return text.includes(`✖ ${name}`) || text.includes("known failures:") || text.includes("already failed");
}

/** Every event at or after `sinceMs` that records a failure naming `name`: a `warning` whose
 * message is a check-failure report naming it (gate and merge flake warnings, a check failed
 * for one retry, main's or a stale base's known-failure list), or a `review_rejected` with a
 * reason that is one (its text is the first such reason). A line that merely quotes the test
 * name in another context is not a failure (see isCheckFailure). In event order. */
export function failureMentions(events: readonly HarnessEvent[], name: string, sinceMs: number): { ts: number; text: string }[] {
  return events.flatMap((e) => {
    if (typeof e.ts !== "number" || e.ts < sinceMs) return [];
    const message = warningMessage(e);
    if (message !== null && isCheckFailure(message, name)) return [{ ts: e.ts, text: message }];
    if (e.type === "review_rejected") {
      const reason = stringList(e.reasons).find((r) => isCheckFailure(r, name));
      if (reason !== undefined) return [{ ts: e.ts, text: reason }];
    }
    return [];
  });
}

/** The newest failure report at or after `since` naming `name` — `failureMentions`'s last
 * mention — or undefined when none. The single home of the "did this flake come back after
 * its boundary?" step, shared by the regressed-fix match (matchedRegressedFixes), so both
 * keep the same last-mention rule. */
function lastFailureMention(events: readonly HarnessEvent[], name: string, sinceMs: number): { ts: number; text: string } | undefined {
  const mentions = failureMentions(events, name, sinceMs);
  return mentions[mentions.length - 1];
}

/** The read-events window (ms) that reaches the oldest of `sinces` — `Date.now()` minus the
 * oldest timestamp, floored at 0 — so a recurrence check reads events past every candidate's
 * `since`. The single home of the "oldest of a set of since-times" step, shared by
 * checkRegressedFixes, so those sites cannot drift on the clamp or the
 * time base. */
function sinceWindowMs(sinces: readonly number[]): number {
  return Math.max(0, Date.now() - Math.min(...sinces));
}

/** The regression candidates for the `regressed fixes` feed: a newest-`FIX_CLAIMS_CHECKED` BUGS.md
 * Fixed record (retired ones removed, via the shared fixedRecordsToCheck selection) whose heading
 * quotes a test name and carries a `YYYY-MM-DD` date, unless an Open
 * bug already quotes the same test (which means the regression is filed). Shared by the doctor's
 * `regressed fixes` row (checkRegressedFixes) and the always-on regressed-fixes alert, so the two
 * cannot drift on the selection. `since` is the day-after the fix date — the recurrence scan's
 * boundary (the heading carries only a date, so a same-day failure cannot be told from the one
 * the fix answered). Returns `[]` when no candidate has both a quoted test and a date. */
function regressedFixCandidates(root: string): RegressedFixCandidate[] {
  // A retired bug sits under `## Fixed` but was closed without being fixed; its heading's last
  // date is the retirement date, not a fix date, so it is not a regression candidate.
  const candidates = fixedRecordsToCheck(root)
    .flatMap((entry) => {
      const name = quotedTestName(entry.title);
      const date = lastDate(entry.title, /(\d{4}-\d{2}-\d{2})/);
      if (name === null || date === null) return [];
      const since = dayAfterMs(date);
      return Number.isNaN(since) ? [] : [{ title: entry.title, name, date, since }];
    });
  const open = candidates.length > 0 ? openBugEntries(root).map((e) => quotedTestName(e.title)) : [];
  return candidates.filter((c) => !open.includes(c.name));
}

/** The candidates whose quoted test actually failed again, in candidate order: one
 * `failureMentions` per candidate over `events`, keeping the last mention (the doctor's exact
 * match). The caller supplies the event window — the doctor reads back to the oldest candidate's
 * day-after, the always-on alert the trailing day. */
function matchedRegressedFixes(
  candidates: readonly RegressedFixCandidate[],
  events: readonly HarnessEvent[],
): RegressedFix[] {
  return candidates.flatMap((c) => {
    const newest = lastFailureMention(events, c.name, c.since);
    return newest ? [{ ...c, newest }] : [];
  });
}

/** The doctor's `regressed fixes` warn sentence, verbatim, or null when nothing regressed. */
function regressedFixesPhrase(regressed: readonly RegressedFix[]): string | null {
  const [first, ...rest] = regressed;
  if (!first) return null;
  const more = andMore(rest, (c) => quoteHeading(c.title));
  return `BUGS.md Fixed record ${quoteHeading(first.title)} quotes a test that failed again after its ${first.date} fix ` +
    `(${formatTimestamp(first.newest.ts)}: ${truncate(first.newest.text, REFUSAL_NOTE_MAX)})${more} — ` +
    "file it as a new bug with `tumwater bug`, quoting the test name and citing the Fixed record";
}

/** A Fixed record whose heading quotes a test name and carries a `YYYY-MM-DD` fix date — one
 * regressed-fix candidate that is not already filed as an Open bug. */
interface RegressedFixCandidate {
  title: string;
  name: string;
  date: string;
  since: number;
}

/** A RegressedFixCandidate whose quoted test actually failed again: the candidate plus the last
 * matching failure event (its ts and text). */
interface RegressedFix extends RegressedFixCandidate {
  newest: { ts: number; text: string };
}

/** Regressed fixes — a newest-10 BUGS.md Fixed record whose heading quotes a test name that a
 * gate or merge check has failed on since the day after its fix, unless an Open bug already
 * quotes the same test. A warn, never a fail, and doctor writes nothing to BUGS.md. */
export function checkRegressedFixes(root: string): CheckOutcome {
  const doc = readBacklogChecked(root, "BUGS.md");
  if (typeof doc !== "string") return doc;
  const candidates = regressedFixCandidates(root);
  if (candidates.length > 0) {
    const { events } = readEventsSince(root, sinceWindowMs(candidates.map((c) => c.since)));
    const phrase = regressedFixesPhrase(matchedRegressedFixes(candidates, events));
    if (phrase !== null) return warnOutcome(phrase);
  }
  return okOutcome("no recently Fixed bug's quoted test has failed since its fix");
}

/** Refused entries — planned plans and open bugs held by a **Refused …** note. No role clears
 * a Refused note, so the entry stays parked until a human or the director edits it, or an
 * operator releases it with `--release <n>`, and the
 * only other signs are the `[refused]` marks in the backlog listings. Reads the tree at `root`
 * — the primary checkout IS main's tree — like checkFixClaims, in `--list` order (PLANS.md
 * Planned, then BUGS.md Open). A warn, never a fail: a refusal is operator signal, not a broken
 * environment. The warning also counts the planned parts a refused series part holds. */
export function checkRefusedEntries(root: string): CheckOutcome {
  const planned = plannedPlanEntries(root);
  const parts = plannedPartKeys(planned);
  const sources = [
    { file: "PLANS.md", command: "plan", entries: planned },
    { file: "BUGS.md", command: "bug", entries: openBugEntries(root) },
  ];
  const held = sources.flatMap(({ file, command, entries }) =>
    entries.flatMap((entry, index) => {
      const note = refusalNote(entry.body);
      if (note === null) return [];
      const mergeDone = prerequisitesMerged(entry.title, parts);
      const waiting = file === "PLANS.md" ? plansWaitingOn(planned, index).length : 0;
      return [{ file, command, position: index + 1, title: entry.title, note, mergeDone, waiting }];
    }));
  const [first, ...rest] = held;
  if (!first) return okOutcome("no planned plan or open bug is held by a Refused note");
  const more = andMore(rest, (e) =>
    `${e.file} ${e.command} #${e.position} ${quoteHeading(e.title)}` +
    (e.mergeDone.length > 0 ? " [prerequisites no longer planned]" : "") +
    (e.waiting > 0 ? ` [${plural(e.waiting, "part waits on it", "parts wait on it")}]` : ""));
  const stale = first.mergeDone.length > 0
    ? `; its ${agree(first.mergeDone.length, "prerequisite", "prerequisites")} ${first.mergeDone.map((r) => `${r.series} ${r.part}/${r.of}`).join(", ")} ${agree(first.mergeDone.length, "is", "are")} no longer planned, so the refusal may be stale`
    : "";
  const waiting = first.waiting > 0
    ? `; ${plural(first.waiting, "planned part waits on it", "planned parts wait on it")}, directly or through an earlier part`
    : "";
  return warnOutcome(`${first.file} ${first.command} #${first.position} "${first.title}" is held by a Refused note ` +
      `(${truncate(first.note, REFUSAL_NOTE_MAX)})${stale}${waiting}${more} — no role takes a refused entry until it is edited: ` +
      `answer the objection and release the entry with \`tumwater ${first.command} --release ${first.position}\`, ` +
      `or retract it with \`tumwater ${first.command} --cancel ${first.position}\``);
}
