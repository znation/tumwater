import fs from "node:fs";
import path from "node:path";
import { briefCandidates } from "../paths.js";
import { statOrNull } from "../files/files.js";
import { errorMessage, truncateWithNote } from "../text/text.js";

/** The managed sections of the project brief (TUMWATER.md, with README.md as the
 * compatibility path — plans/portability.md §7a/7): marker constants, the templates a fresh
 * repo gets, and reading the project's brief text back out. */

/** Opening marker of the managed brief block (see managedSections and readBriefText). */
export const PROMPT_START = "<!-- tumwater:prompt:start -->";
/** Closing marker of the managed brief block. */
export const PROMPT_END = "<!-- tumwater:prompt:end -->";

/** Cap on the brief text (see readBriefText). The prompt is the project's reason to
 * exist and rides into EVERY run and director prompt, so unbounded text would be a standing
 * per-run prefill cost — the same budget customRoles.task and roles.<id>.instructions are
 * held to. `tumwater init` rejects an over-long prompt before it is committed (init.ts); this
 * constant is the shared bound so the read path and the init check cannot drift. */
export const BRIEF_TEXT_MAX_CHARS = 4096;
// The readme role and doctor's brief check target the resolved brief file, not a
// hardcoded README.md, so the status markers stay exported too.
/** Opening marker of the managed status block. */
export const STATUS_START = "<!-- tumwater:status:start -->";
/** Closing marker of the managed status block. */
export const STATUS_END = "<!-- tumwater:status:end -->";

/** The placeholder every fresh template seeds between the status markers. A brief still
 * carrying exactly this body (or an empty one) is "description incomplete"; once the readme
 * role replaces it with a real status the project's description is complete. Hoisted so the
 * template and the readme role's real-status replacement cannot drift on the wording. */
const EMPTY_STATUS = "_No status yet. The readme role keeps this section up to date._";

/** The two managed sections a fresh brief carries — the brief text in its prompt
 * markers, an empty status in its status markers — under the given H1. Both homes render
 * the identical body (README.md for a fresh repo, TUMWATER.md for an adopted one), so the
 * body lives here once and the two templates cannot drift on section wording or marker
 * placement; the H1 is the only difference between them. */
function managedSections(heading: string, briefText: string): string {
  return `# ${heading}

## Brief

${PROMPT_START}
${briefText.trim()}
${PROMPT_END}

## Status

${STATUS_START}
${EMPTY_STATUS}
${STATUS_END}
`;
}

/** The README.md a fresh repo starts with: the brief text and an empty status,
 * each in its managed section. */
export function readmeTemplate(projectName: string, briefText: string): string {
  return managedSections(projectName, briefText);
}

/** The TUMWATER.md an adopted repo gets (plans/portability.md §7a/7, written by 7b's adopt
 * path): the same two managed sections as the README template, under a brief heading —
 * so the resolution logic in this module is the only difference between the two homes. */
export function briefTemplate(projectName: string, briefText: string): string {
  return managedSections(`${projectName} — project brief`, briefText);
}

/** True when `text` carries a well-formed managed prompt block: opening marker, then a
 * closing one strictly after it (readBriefText's ordering guard). */
function ownsBrief(text: string): boolean {
  const start = text.indexOf(PROMPT_START);
  if (start < 0) return false;
  return text.includes(PROMPT_END, start + PROMPT_START.length);
}

/** The first brief candidate (TUMWATER.md before README.md) that exists on disk and whose
 * text `accepts` — its basename and text, or null when none does. The one home of the
 * candidate-order scan (skip missing files and symlinks, read the first present one) that
 * readBrief runs
 * once for both the file name and the prompt; the `accepts` predicate is the seam for a
 * caller that wants a different ownership test.
 *
 * A candidate that exists but cannot be read (README.md created as a directory, a
 * permission-lost file) is an operator-visible break, not a silent skip: the brief is
 * every role's reason to exist, read each run, so falling through to the next candidate
 * could run the team on the wrong brief and throwing raw would crash every run with an
 * errno that names neither the file nor the fix — the message below names both. */
function firstBriefText(
  root: string,
  accepts: (text: string) => boolean,
): { file: string; text: string } | null {
  for (const candidate of briefCandidates(root)) {
    // lstat, never follow: a symlinked candidate reads as absent — the line INV-G3 pins for
    // every prompt-input reader. The brief's resolved text rides to `tumwater brief`, the
    // doctor's brief check, init's re-init guard and the dashboard's GET /api/brief, so a
    // symlink at TUMWATER.md/README.md must not pull an outside file's text into any of them.
    // A candidate that is present but cannot be read (a directory, a permission-lost file)
    // stays the operator-visible throw below.
    try {
      if (fs.lstatSync(candidate).isSymbolicLink()) continue;
    } catch {
      continue; // Missing or an inaccessible path: the skip existsSync gave before.
    }
    let text: string;
    try {
      text = fs.readFileSync(candidate, "utf8");
    } catch (err) {
      throw new Error(
        `cannot read the project brief ${JSON.stringify(path.basename(candidate))}: ${errorMessage(err)} — every role reads this file's brief on each run, so make it a readable file carrying the ${PROMPT_START}/${PROMPT_END} markers (or move it aside)`,
      );
    }
    if (accepts(text)) return { file: path.basename(candidate), text };
  }
  return null;
}

/** Which file owns the project's managed sections — the basename of the first candidate
 * that carries a well-formed prompt block, or null when none does. Callers that only need
 * the prompt use readBriefText; this exists for the prompt builders (which name the
 * actual file) and doctor's brief check. */
export function briefFile(root: string): string | null {
  return readBrief(root)?.file ?? null;
}

/** True when a brief candidate EXISTS but none resolves to a usable prompt block — the
 * marker-less file, the unreadable candidate (a directory or permission-lost file), and the
 * marked block with no text between its markers (a hand edit that leaves the two markers
 * with nothing between them) — the always-on amber twin of the doctor `brief` row's warn.
 * A repo with no candidate at all (the pre-init state between `git clone` and
 * `tumwater init`) is deliberately false, so the always-on surfaces stay silent on an
 * on-purpose bare repo. An unreadable candidate counts: a brief that cannot be read is one
 * the roles cannot use, and the underlying firstBriefText throw is caught and reported as
 * true here — same subset doctor's `brief` warn covers, minus the bare-repo state that
 * doctor deems fine. Thin accessor over briefStatus, so this predicate and the snapshot's
 * shared flags share one implementation. */
export function briefBlockMissing(root: string): boolean {
  return briefStatus(root).missing;
}

/** True when the resolved brief block exceeds the read cap (BRIEF_TEXT_MAX_CHARS) — the
 * always-on amber twin of the doctor `brief` row's over-cap warn. extractPrompt truncates
 * such a block for every run (truncateWithNote), so each role's prompt carries only the
 * head plus a truncation marker, silently burning tokens on a degraded project prompt —
 * the third degraded state past `no-brief`, surfaced on the always-on surfaces. `readBrief`
 * resolves the same block extractPrompt truncates, and the appended truncateWithNote marker
 * makes an over-cap block's resolved length exceed the cap whether or not the cut backed off
 * a surrogate pair, while an at-cap block stays equal to it. A repo with no candidate
 * resolves null (0, false), and an unreadable candidate's readBrief throw is caught to false,
 * because briefBlockMissing already raises `no-brief` for that state; an empty block stays
 * briefBlockMissing's (its resolved length is 0). Thin accessor over briefStatus, so this
 * predicate and the snapshot's shared flags share one implementation. */
export function briefBlockOverCap(root: string): boolean {
  return briefStatus(root).overCap;
}

/** The always-on brief degraded-state flags, derived from ONE candidate scan and ONE file
 * read — the per-second status snapshot's `noBrief`/`briefTruncated` fields, and the single
 * implementation of both predicates: the standalone briefBlockMissing/briefBlockOverCap
 * accessors delegate here, so the shared and standalone paths cannot disagree. The snapshot
 * used to call those two accessors, each calling readBrief — which re-lists both candidates
 * and re-reads the whole brief file — twice per poll, on a file that changes only when a role
 * edits it. briefStatus is the degraded-state twin of readBrief's promise (briefFile +
 * readBriefText derive from one scan): the two flags share one read, and each flag applies the
 * value's own predicate. `missing` is true when a candidate exists but none resolves a
 * non-empty block (or the resolving read threw); `overCap` true when the resolved block
 * exceeds the cap. A repo with no candidate at all is neither (both false).
 *
 * The verdict is stat-cached per root (never per call), like principlesBlockOverCap's twin
 * in src/prompt/principles.ts: both dashboards poll snapshot() every second, but the brief
 * file changes only when a role edits it — an unchanged pair costs two stats per poll instead
 * of re-listing both candidates, re-reading the whole file, and re-parsing its markers. A
 * write to either candidate invalidates through the identity fields below (dev/ino/mtime/size
 * as stat-cache.ts compares, plus ctime: a chmod/ownership change alters readability without
 * touching any of those four, and the missing flag reports an unreadable candidate as
 * no-brief).
 *
 * An unreadable candidate — the directory-in-place or permission-lost state the missing flag
 * reports as no-brief — is returned fresh, never cached: a chmod back to readable changes
 * ctime (see the key below), and an unreadable state could otherwise serve a stale
 * no-brief (or hide one) until some other write bumped the identity. A repo with no
 * candidate at all stays a fresh verdict every poll: no file exists to stat, so no cache
 * key can be built. */
// Per-root verdict cache, keyed by the identity of BOTH candidates (backlogHolds' joined-key
// shape in src/backlog/backlog-eligibility.ts): the verdict depends on their resolution order
// and their combined readability, so one key must span the pair. Bounded like the other
// keyed caches so a long-lived process cannot grow it.
const BRIEF_STATUS_CACHE_MAX = 8;
const briefStatusCache = new Map<string, { missing: boolean; overCap: boolean }>();

/** The brief's two degraded flags in one read: `missing` (a candidate exists but no usable prompt
 * block resolves — see briefBlockMissing) and `overCap` (the resolved block exceeds
 * BRIEF_TEXT_MAX_CHARS — see briefBlockOverCap). A repo with no candidate at all reports neither.
 * Cached per root on the candidates' stat identity, so a steady-state poll costs one stat per
 * candidate and no re-read; the all-missing verdict is returned fresh, since there is no file to
 * key it on. status-data.ts takes both flags from this single scan. */
export function briefStatus(root: string): { missing: boolean; overCap: boolean } {
  const candidates = briefCandidates(root);
  // Stat each candidate once: these same stats serve both the all-missing check and the key,
  // so a steady-state poll costs exactly one stat per candidate.
  const stats = candidates.map((candidate) => statOrNull(candidate));
  const statKey = (st: ReturnType<typeof statOrNull>): string => {
    // A missing candidate participates in the key as the literal missing marker: one of the
    // pair appearing or vanishing is an observable change the key must re-derive.
    return st === null ? "-" : `${st.dev}:${st.ino}:${st.mtimeMs}:${st.size}:${st.ctimeMs}`;
  };
  // Every candidate missing: the one verdict no cache can serve, because there is no file to
  // stat — return it fresh (the pre-init state is neither degraded flag), exactly as the
  // uncached path did.
  if (stats.every((st) => st === null)) {
    return { missing: false, overCap: false };
  }
  const key = stats.map(statKey).join("\u0000");
  const hit = briefStatusCache.get(key);
  if (hit !== undefined) return { ...hit }; // A copy: callers may treat the result as their own.
  let prompt = "";
  try {
    prompt = readBrief(root)?.prompt ?? "";
  } catch {
    // Unreadable — the briefBlockMissing subset, folded through readBrief's throw.
    return { missing: true, overCap: false };
  }
  const verdict = { missing: prompt === "", overCap: prompt.length > BRIEF_TEXT_MAX_CHARS };
  if (briefStatusCache.size >= BRIEF_STATUS_CACHE_MAX) briefStatusCache.clear();
  briefStatusCache.set(key, verdict);
  return { ...verdict }; // A copy: callers may treat the result as their own.
}

/** The project's brief text, extracted from the resolved brief file's managed section —
 * TUMWATER.md when it exists with markers, else README.md (plans/portability.md §7a/7). The
 * closing marker is searched for only AFTER the opening one: an end marker mentioned in prose
 * before the real block (e.g. README docs explaining how to edit the prompt) must not make a
 * valid later block unreadable — every role would then run without its project prompt, and
 * init's guard would reject re-init as if the section were missing. */
export function readBriefText(root: string): string {
  return readBrief(root)?.prompt ?? "";
}

/** The full path of the file that owns the prompt block (the same candidate readBrief
 * resolves), or null when none does — so a writer edits the file every reader reads. */
export function briefPath(root: string): string | null {
  const found = firstBriefText(root, ownsBrief);
  return found ? path.join(root, found.file) : null;
}

/** `text` with the prompt block's content replaced by `prompt` (trimmed), every byte outside
 * the two markers kept; null when the text has no well-formed block. Finds the block by
 * extractPrompt's rule (first start marker, then the first end marker after it). */
export function replaceBriefText(text: string, prompt: string): string | null {
  const start = text.indexOf(PROMPT_START);
  if (start < 0) return null;
  const bodyStart = start + PROMPT_START.length;
  const end = text.indexOf(PROMPT_END, bodyStart);
  if (end < 0) return null;
  return `${text.slice(0, bodyStart)}\n${prompt.trim()}\n${text.slice(end)}`;
}

/** The trimmed, untruncated text between the first start marker and the first end marker after
 * it; null when `text` has no well-formed block. */
export function promptBlockOf(text: string): string | null {
  const start = text.indexOf(PROMPT_START);
  if (start < 0) return null;
  const end = text.indexOf(PROMPT_END, start + PROMPT_START.length);
  if (end < 0) return null;
  return text.slice(start + PROMPT_START.length, end).trim();
}

function extractPrompt(text: string): string | null {
  const prompt = promptBlockOf(text);
  if (prompt === null) return null;
  // A hand-edited brief can carry an over-long prompt past init's length check. Truncate it
  // for every run instead of injecting the whole thing (the same defensive cap readPrinciples
  // applies, through text.ts's truncateWithNote), with a visible note so the loss is not
  // silent. init rejects the normal path before it is committed, so this is the backstop.
  return truncateWithNote(prompt, BRIEF_TEXT_MAX_CHARS, "brief");
}

/** The operator's refusal when readBrief resolves null (no candidate file carries a prompt
 * block). One literal so `tumwater brief`, the Settings/Brief card's 404, and brief-edit's
 * error cannot drift; every reader lists here: cli-brief-command.ts, gui-admin-endpoints.ts,
 * brief-edit.ts. */
export const NO_BRIEF_MESSAGE = "no project brief with a prompt block found — run `tumwater init` first";

/** The resolved brief as one value: the owning file's basename (briefFile) and its extracted
 * brief text (readBriefText) from a SINGLE firstBriefText scan. Run prompt assembly
 * asks for both on every run, and briefFile + readBriefText each re-ran the candidate
 * scan and re-read the file — two whole-file reads per run for one file's worth of content.
 * readBriefText and briefFile now derive from this, so there is one read path; null when
 * no candidate carries a well-formed prompt block (both derived values are then empty/null). */
export function readBrief(root: string): { file: string; prompt: string } | null {
  const found = firstBriefText(root, ownsBrief);
  return found ? { file: found.file, prompt: extractPrompt(found.text) ?? "" } : null;
}

/** The brief's plain-text form: its file name, the usage line (`brief: N of 4096 chars`,
 * measured the same way the over-cap refusal measures it — `prompt.length`), then the brief
 * text — what `tumwater brief` prints and the Brief tab shows, so the two cannot drift. */
export function renderBrief(brief: { file: string; prompt: string }): string {
  return `${brief.file}\nbrief: ${brief.prompt.length} of ${BRIEF_TEXT_MAX_CHARS} chars\n${brief.prompt}`;
}
