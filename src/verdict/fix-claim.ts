/** False-fix detection for md-only BUGS.md edits (BUGS.md 2026-09-22): an md-only diff is
 * exempt from the review gate by design, so nothing else verifies that a bug it moves to
 * Fixed actually has code behind it — commit 9cea8c3 merged a Fix paragraph naming
 * `runScriptGroup`/`signalTree` with no source anywhere in main's history. This module
 * cross-checks the diff against the tree being merged: a `## Fixed` entry that is new in
 * the diff must name only symbols or paths that exist on the tree — identifier-like
 * backticked spans are substring-matched against the tree's code files, path-like spans
 * against the tree itself. An entry whose Fix paragraph names nothing checkable is left
 * alone: pure-documentation fixes are legitimate and must keep merging md-only.
 *
 * Two holes this check closed after its first merge (BUGS.md 2026-09-23): an ALREADY-Fixed
 * entry is skipped only when its body is untouched — an md-only edit that rewrites an
 * existing Fixed record's narrative (the exact shape a second phantom merge takes) faces
 * the same symbol check a new entry does; and the comparison base is the diff's own
 * merge-base, not main's tip, so a stacked batch's earlier change (which moved the entry
 * Fixed→Open) is what an Open→Fixed restoration is measured against.
 *
 * A third hole this check closed after those (BUGS.md 2026-09-25): both readers were
 * fence-blind. A `### ` line quoted inside a fenced code block counted as a Fixed heading,
 * and an entry body was cut at its own quoted fence — so base and head bodies truncated at
 * the same fence compared equal, and a rewrite confined to text after the fence (including
 * a Fix paragraph placed there) never faced the symbol check. Both readers now see fences
 * through parseEntryDetails — backlog-md.ts's fence-aware entry parser, the same one the
 * dashboards read — with one scanner serving headings and bodies alike (as of 2026-09-29,
 * replacing the earlier hand-rolled fenceTracker walk), so the two cannot drift apart.
 *
 * A fourth (BUGS.md 2026-10-13): the compressed one-line records below the newest-ten full
 * entries have no `### ` heading, so the parser read the whole block of records as the LAST full
 * entry's body. Every steward compression made a different entry last, so that entry's body
 * "changed"
 * and all ~170 records' names faced its symbol check — two prose names no code ever held
 * rejected three compressions in a row. fixedSection now ends an entry's own body at its first
 * one-line record and checks records on their own: a record the diff adds or edits may carry
 * forward any name the base's Fixed section already holds, and nothing else unbacked.
 *
 * Two false positives after those (BUGS.md 2026-10-23), which together rejected every md-only
 * BUGS.md edit the team made for two days:
 * - The base bodies were keyed by normalized heading in a map, so of two distinct Fixed
 *   entries sharing one (a bug fixed twice, by two roles), only the last one's body was kept.
 *   The other one read as rewritten on every edit, and its Fix paragraph named a symbol a later
 *   rename removed. An entry is now untouched when its body matches any base body under its
 *   heading.
 * - A `path:line` location (`status-roles.ts:66`) was checked as a symbol, and no file is named
 *   that. A location now claims its file, a bare line reference (`:368`) claims nothing, and a
 *   bare file name is backed by a file of that name anywhere in the walked source dirs.
 *
 * Another false positive (BUGS.md 2026-10-29): a commit id was checked as a symbol, and no code
 * file ever spells one. A dropped post-merge review is filed as a bug whose whole fix is a review
 * of the commit, so the Fix paragraph cites `17c0bbbc…` and nothing else — and six bugfix runners
 * resubmitted that close 29 times in five hours, each rejected the same way. A commit id is now
 * backed when it names a commit in the repository (withoutKnownCommits); a made-up one is still
 * rejected. */

import { existsSync, readFileSync, statSync } from "node:fs";
import type { Dirent } from "node:fs";
import { extname, join } from "node:path";
import {
  readDirTextOrEmpty,
  readRegularTextOrEmpty,
  readTextOrNull,
  statOrNull,
  walkFiles,
} from "../files/files.js";
import {
  fenceTracker,
  finishedArchiveOf,
  parseEntryDetails,
  sectionLines,
  trailingParenthetical,
  type BacklogEntry,
} from "../backlog/backlog-md.js";
import { changeBaseRev, commitExists, fileContentAt } from "../git/git.js";
import { collapseWhitespace, truncate } from "../text/text.js";

/** How much of a one-line record a rejection quotes: the record is one line by construction but
 * can run to several hundred characters, and the reason rides in a one-line event. */
const RECORD_QUOTE_MAX = 160;

/** Strip the provenance parentheticals and the `, fixed <date>` / `— fixed <date>
 * by the <role> role` suffixes a bugfix run appends when it moves an entry, so a heading
 * compares equal across the Open→Fixed move. A dash form requires whitespace before the
 * dash, so a hyphenated word such as `already-fixed` is title text, not a provenance tail.
 * The whitespace-normalize tail is text.ts's collapseWhitespace — the one home for that step,
 * shared with planHeadingKey's PLANS.md counterpart in backlog-structure.ts. */
export function normalizeFixedHeading(heading: string): string {
  return collapseWhitespace(
    heading
      .replace(/\([^)]*\)/g, "")
      .replace(/(?:,\s*|\s[-—–]\s*)fixed.*$/i, ""),
  );
}

/** Headings (as written, `### ` stripped) under the `## Fixed` section of a BUGS.md
 * document. Empty when the document has no Fixed section. Walks the section through
 * parseEntryDetails — backlog-md.ts's fence-aware entry parser, the same reader the dashboards
 * use — so this reader and the backlog browsers can never disagree about what is an entry
 * and what is quoted content: a `### ` line inside a fenced code block is body text, never
 * a Fixed entry. */
export function fixedHeadings(doc: string): string[] {
  return fixedEntries(doc).map((entry) => entry.title);
}

/** The `## Fixed` section's parsed entries, in document order, each with only its own body
 * (fixedSection) — one parse that headings and bodies both read from. Callers that need more
 * than one heading's body (falseFixReason's base-vs-head comparison, the doctor's
 * checkFixClaims) iterate this once instead of calling the per-heading lookups, each of which
 * re-parsed the whole document: with ~200 Fixed entries, building the base body map and
 * walking the head section re-parsed BUGS.md ~400 times per check, and the doctor's newest-10
 * scan re-parsed it once per heading. */
function fixedEntries(doc: string): BacklogEntry[] {
  return fixedSection(doc).entries;
}

/** Whether `line` is a compressed one-line Fixed record — the steward's
 * `- <headline> (<date clause>; commit <sha>; gap: <tag>)` form and the variants its rules allow
 * (src/roles/role-catalog.ts: no dates, no commit, no gap): a `- ` line whose trailing
 * parenthetical carries a `commit` reference or a `gap:` tag. The commit half is backlog-md.ts
 * entryDates' epitaph guard. A labelled body bullet (`- **Fix:** …`) never is one, whatever its
 * parenthetical says. */
export function isOneLineRecord(line: string): boolean {
  if (!line.startsWith("- ") || line.startsWith("- **")) return false;
  return /\bcommits?\b|\bgap:/.test(trailingParenthetical(line));
}

/** Where fixed bugs are archived (plans/backlog-archive.md): BUGS-FIXED.md, under the same
 * `## Fixed` heading, newest first. */
const BUGS_ARCHIVE = finishedArchiveOf("BUGS.md").archive;

/** The Fixed entries of the checkout at `root` as fixedEntries reads them, newest first:
 * BUGS.md's own section (normally empty), then BUGS-FIXED.md's. `bugsMd` is BUGS.md's text when
 * the caller has already read it. Doctor's newest-Fixed checks read through this. */
export function fixedEntriesAt(root: string, bugsMd?: string): BacklogEntry[] {
  const live = bugsMd ?? readDirTextOrEmpty(root, "BUGS.md");
  return [...fixedEntries(live), ...fixedEntries(readDirTextOrEmpty(root, BUGS_ARCHIVE))];
}

/** The `## Fixed` section split the way the false-fix check reads it: each `### ` entry with
 * only its OWN body, and the one-line records apart, trimmed, blank lines dropped. The parser
 * opens an entry only at a `### ` line, so the headingless records after the full entries parse
 * as the last full entry's body; here an entry's own body ends at its first unfenced one-line
 * record, and that line and every line after it up to the next heading are record lines. An
 * entry body's fence state starts closed (its heading line was outside any fence), so a fresh
 * tracker reads the body in step with the document. */
export function fixedSection(doc: string): { entries: BacklogEntry[]; records: string[] } {
  const entries: BacklogEntry[] = [];
  const records: string[] = [];
  for (const entry of parseEntryDetails(doc, "Fixed")) {
    const lines = entry.body.split("\n");
    const fenced = fenceTracker();
    const start = lines.findIndex((line) => !fenced.inside(line) && isOneLineRecord(line));
    if (start === -1) {
      entries.push(entry);
      continue;
    }
    entries.push({ title: entry.title, body: lines.slice(0, start).join("\n").trim() });
    for (const line of lines.slice(start)) if (line.trim()) records.push(line.trim());
  }
  return { entries, records };
}

/** The own body of one `### ` entry in a BUGS.md document: everything from after its heading to
 * the next `### ` or `## ` heading, or to its first one-line record (fixedSection). Empty when
 * the heading is absent. Fence-aware: a heading
 * line inside a fenced code block is quoted content, never a boundary, and a fence inside
 * the entry itself (an entry quoting a markdown template) is body content the entry keeps —
 * the body runs to the next heading outside the fence, not to the fence's first quoted
 * `## `/`### ` line.
 *
 * Read through parseEntryDetails like fixedHeadings (every caller looks up a heading
 * fixedHeadings produced, so the Fixed section is the only one that matters) instead of
 * hand-rolling a second fence-aware walk of the same document: one parser serves headings
 * and bodies alike, so the two lookups can never disagree about where an entry starts,
 * ends, or what is quoted content. */
export function bugEntryBody(doc: string, heading: string): string {
  return fixedEntries(doc).find((entry) => entry.title === heading)?.body ?? "";
}

/** A fix claim's label, in every shape the team actually writes one (BUGS.md 2026-11-21): the
 * exact `**Fix:**` was the only form recognised, while BUGS-FIXED.md holds `**Fix.**` ×27,
 * `**Fixed.**` ×8, `**Fixed 2026-11-19.**`, `**Fix (bugfix 2026-11-21).**` and more — 140 of its
 * 543 entries carry a Fix paragraph none of them recognised, so those entries were scanned
 * whole and a lock-file md5 quoted in their Symptom read as a missing commit.
 *
 * The label is matched at a `**` boundary and case-sensitively, so a lowercase "fix" in prose
 * and `**Fixup.**` never read as one. `**Fix sketch:**` and `**Fix direction:**` (10 of them)
 * are a plan for a fix, not a claim that one landed, so they are excluded by name: narrowing to
 * such a paragraph would put proposed names — which no code ever held — through the existence
 * check, the same false positive this module has closed five times over. */
const FIX_LABEL_RE = /\*\*Fix(?:ed)?(?![a-z])(?!\s*(?:sketch|direction))[^*\n]*\*\*/;

/** The backticked, whitespace-free spans of EVERY fix-claim paragraph (FIX_LABEL_RE) in an
 * entry's body (the whole body when the entry carries no such label), each with a trailing `()`
 * stripped so a call mention matches the identifier it names. The label-free fallback stays:
 * the compressed one-line records carry no label by construction (isOneLineRecord rejects a
 * `- **` bullet), and their names must still face the check. Every claim must be read, not
 * just the first: a body can hold a second `**Fix:**` paragraph — a headingless record
 * absorbed into it (BUGS.md 2026-10-08), or a narrative describing two fixes — and picking
 * the first match with `Array.find` let a later paragraph name symbols that exist nowhere on
 * the tree while `falseFixReason` passed on the first. Spans with whitespace inside —
 * `npm test`, `--days N`, `Ctrl+B` — are not symbols and never counted. A location span
 * claims its file (claimedName). */
export function fixSymbols(body: string): string[] {
  const fixes = body.split(/\n\s*\n/).filter((p) => FIX_LABEL_RE.test(p));
  return citedNames(fixes.length > 0 ? fixes.join("\n") : body);
}

/** Every backticked span `text` cites, normalized exactly as fixSymbols normalizes a fix claim's
 * names (wrapper stripped, trailing `()` dropped, a `path:line` location reduced to its file, a
 * span with whitespace inside dropped). fixSymbols reads only the fix-claim paragraphs, because
 * a body's Symptom section may quote content no code ever held; this reads the WHOLE text, which
 * is what a caller comparing two records' vocabularies wants — a record's `### ` heading cites
 * the names its defect is about. Exported so one normalization serves both readers: a second
 * copy of the span grammar would drift from the first. */
export function citedNames(text: string): string[] {
  const names: string[] = [];
  for (const span of text.matchAll(/`([^`\n]+)`/g)) {
    const name = claimedName(unwrapSymbol((span[1] ?? "").trim()).replace(/\(\)$/, ""));
    if (name && !/\s/.test(name)) names.push(name);
  }
  return names;
}

/** A `path:line` location — `src/a.ts:66`, `a.ts:66:3`, `a.ts:66-70` — whose path part ends in
 * a file extension. An address like `127.0.0.1:8000` has no extension there and stays a span. */
const LOCATION_RE = /^(.+\.[A-Za-z][\w-]*):\d+(?:[:-]\d+)?$/;

/** A bare line reference continuing an earlier location in the same sentence:
 * "`src/a.ts:390`, `:368`". */
const LINE_REF_RE = /^:\d+(?:[:-]\d+)?$/;

/** What a span claims exists: the file of a `path:line` location, nothing for a bare line
 * reference (dropped by fixSymbols' emptiness guard), and the span itself otherwise. Without
 * this, no file is named `status-roles.ts:66`, so a Fix paragraph citing where its fix lives read
 * as a phantom (BUGS.md 2026-10-23: 105 rejections of one bug close). */
function claimedName(span: string): string {
  if (LINE_REF_RE.test(span)) return "";
  return LOCATION_RE.exec(span)?.[1] ?? span;
}

/** A backticked span with a surrounding array/quote wrapper stripped: a Fix paragraph may
 * quote a name in the notation it was returned in — `["falseFixReason"]` — and checking the
 * raw span would report the brackets as missing when the name itself is on the tree. `[]`
 * unwraps to nothing and is dropped by fixSymbols' emptiness guard. */
function unwrapSymbol(span: string): string {
  let out = span;
  if (out.startsWith("[") && out.endsWith("]")) out = out.slice(1, -1);
  const quote = out[0];
  if (out.length >= 2 && (quote === '"' || quote === "'") && out.endsWith(quote))
    out = out.slice(1, -1);
  return out;
}

/** Whether a walked file is a markdown document — the one extension class the source haystack
 * excludes (the BUGS.md entry names its own symbols, so a doc haystack would back a false
 * claim). Shared by sourceHaystack and its stat signature so the two cannot drift on what
 * counts as a source file. */
function isDocPath(entry: Dirent): boolean {
  const docExts = new Set([".md", ".markdown"]);
  return docExts.has(extname(entry.name).toLowerCase());
}

/** The tree's code text: every non-documentation tracked-source-shaped file under src/,
 * test/, and scripts/, plus package.json and tsconfig.json, concatenated. The walk is
 * language-neutral — markdown is the one thing excluded, not a fixed source-extension list
 * — so a Rust, Python, or Go tree backs its symbols like a TypeScript one does; a JS/TS-only
 * haystack left every symbol in a non-JS project unbacked and blocked every md-only BUGS.md
 * Fixed edit there (BUGS.md 2026-10-06). Markdown is deliberately excluded — the BUGS.md
 * entry itself names the symbols it claims, so a doc haystack would back any claim including
 * a false one. */
export function sourceHaystack(root: string): string {
  const parts: string[] = [];
  walkSourceFiles(root, (p, entry) => {
    if (isDocPath(entry)) return;
    try {
      const st = statSync(p);
      if (!st.isFile() || st.size > MAX_HAYSTACK_FILE_BYTES) return;
      parts.push(readFileSync(p, "utf8"));
    } catch {
      // Unreadable file: contributes nothing rather than failing the check.
    }
  });
  for (const file of ["package.json", "tsconfig.json"]) {
    const text = readTextOrNull(join(root, file));
    if (text !== null) parts.push(text); // Missing or unreadable contributes nothing.
  }
  return parts.join("\n");
}

/** One held build of the haystack: the path+mtime+size signature each file's bytes were read
 * under, plus the concatenated text. The signature is what a later call compares; a match means
 * every file the haystack reads has the same identity/size it was read with, so the cached text
 * is returned without a single file read. (mtime+size misses a same-size overwrite within the
 * same clock tick, the same inherent limit every stat-keyed cache in the project shares.) */
interface HaystackCacheEntry {
  signature: string;
  text: string;
}

/** The module-level cache backing cachedSourceHaystack, keyed by root. Cleared wholesale past a
 * small cap, like the other stat caches (src/files/stat-cache.ts) — evicting only costs one
 * re-walk and re-read per tree on the next call. */
const sourceHaystackCache = new Map<string, HaystackCacheEntry>();
const HAYSTACK_CACHE_MAX = 64;

/** sourceHaystack with a stat-keyed cache so the always-on observer poll reads the tree only
 * when a file changed: the first call per root walks the tree once and, on every later call,
 * builds a signature from each file's path + mtimeMs + size (all stat-only, sorted so the walk
 * order cannot matter) and returns the cached text unchanged when the signature matches, or
 * re-reads on a change. Transparent — its return equals sourceHaystack(root) for the same tree —
 * so the merge gate keeps calling sourceHaystack and never notices the cache. */
export function cachedSourceHaystack(root: string): string {
  const signature = sourceHaystackSignature(root);
  const cached = sourceHaystackCache.get(root);
  if (cached?.signature === signature) return cached.text;
  const text = sourceHaystack(root);
  if (sourceHaystackCache.size >= HAYSTACK_CACHE_MAX) sourceHaystackCache.clear();
  sourceHaystackCache.set(root, { signature, text });
  return text;
}

/** The stat-only signature a cachedSourceHaystack call compares: every source file the haystack
 * reads (docs excluded, exactly as sourceHaystack does) plus package.json/tsconfig.json, each as
 * `path:mtimeMs:size`. Sorted so the walk order cannot matter; an unreadable or missing file
 * contributes nothing, the same way sourceHaystack skips it — except a file that is stat-able
 * but unreadable, which contributes its stat but read nothing: the cache then keys on a byte-for-
 * byte consistent shape, never stale text. */
function sourceHaystackSignature(root: string): string {
  const sigs: string[] = [];
  // Walks are bounded by the size ceiling because sourceHaystack skips an oversized file; the
  // two metadata files are read unconditionally, so key them on their stat regardless of size —
  // otherwise a package.json/tsconfig.json past the ceiling would leave the cache stale.
  const add = (p: string, bounded = true): void => {
    const st = statOrNull(p);
    if (st?.isFile() && (!bounded || st.size <= MAX_HAYSTACK_FILE_BYTES))
      sigs.push(`${p}:${st.mtimeMs}:${st.size}`);
  };
  walkSourceFiles(root, (p, entry) => {
    if (isDocPath(entry)) return;
    add(p);
  });
  for (const file of ["package.json", "tsconfig.json"]) add(join(root, file), false);
  sigs.sort();
  return sigs.join("|");
}

/** Files larger than this are skipped: a build artifact, a vendored dump, or a checked-in
 * archive must not be decoded into one UTF-8 string — the haystack backs symbols, not bytes. */
const MAX_HAYSTACK_FILE_BYTES = 1024 * 1024;

/** Every file under the tree the haystack reads — the whole root, so a project whose code lives
 * outside src//test//scripts/ (tools/, tests/, lib/, …) backs its symbols like a src/ one — with
 * build output, vendored code, VCS and harness state skipped at any depth: node_modules, dist,
 * .git, .tumwater and unambiguous build-output dirs (target, __pycache__, .next, .nuxt). A
 * directory merely named build or out is left to the size ceiling: it is often checked-in source
 * (this repo's own src/build), and dropping it would unback every symbol defined there. */
function walkSourceFiles(root: string, visit: Parameters<typeof walkFiles>[1]): void {
  const skipDirs = new Set([
    "node_modules",
    "dist",
    ".git",
    ".tumwater",
    // Build output at any depth: a Rust target/, a Python __pycache__, a Next/Nuxt output tree.
    "target",
    "__pycache__",
    ".next",
    ".nuxt",
  ]);
  walkFiles(root, visit, skipDirs);
}

/** A slash-free name with a file extension: `status-roles.ts`, not `src/a.ts` or `signalTree`. */
const FILE_NAME_RE = /^[^/]+\.[A-Za-z][\w-]*$/;

/** The symbols an entry names that exist nowhere on the tree: neither as a substring of the
 * code haystack nor as a file path on disk (`src/foo.ts`, `./test/foo.test.ts`). A bare file
 * name (`status-roles.ts`) is a path too: it is backed by a file of that name anywhere under the
 * source dirs, since code rarely spells its own module's name. */
export function unbackedSymbols(root: string, symbols: string[], haystack: string): string[] {
  // Walked only once a bare file name is not otherwise backed.
  let fileNames: Set<string> | undefined;
  return symbols.filter((s) => {
    if (haystack.includes(s) || existsSync(join(root, s.replace(/^\.\//, "")))) return false;
    if (!FILE_NAME_RE.test(s)) return true;
    if (fileNames === undefined) {
      const names = new Set<string>();
      walkSourceFiles(root, (_p, entry) => names.add(entry.name));
      fileNames = names;
    }
    return !fileNames.has(s);
  });
}

/** A commit id as a Fix paragraph cites one: 7 to 40 lowercase hex digits, optionally cut short
 * with a trailing ellipsis (`3c1c1c6176...`). Group 1 is the id itself. */
const COMMIT_REF_RE = /^([0-9a-f]{7,40})(?:\.\.\.|…)?$/;

/** Whether a Fix-paragraph span is shaped like a commit id: a citation of history rather than a
 * name code could hold. The doctor's synchronous scan cannot ask git, so it leaves these out of a
 * record's names; the gate checks them with withoutKnownCommits. */
export function isCommitRef(span: string): boolean {
  return COMMIT_REF_RE.test(span);
}

/** `missing` without the commit ids that name a commit in the repository at `wt`. No code file
 * ever spells a commit id, so the haystack could never back one: a Fix paragraph citing the
 * commit it reviewed or landed in read as a phantom fix. An id that names no commit stays
 * missing, so an invented one is still rejected. */
async function withoutKnownCommits(wt: string, missing: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const name of missing) {
    const sha = COMMIT_REF_RE.exec(name)?.[1];
    if (sha === undefined || !(await commitExists(wt, sha))) out.push(name);
  }
  return out;
}

/** The unbacked names for a one-line message: all of them when 3 or fewer, otherwise the
 * first 3 and an ellipsis — a doctor check or gate message has room for one line. */
export function missingSymbolNames(missing: string[]): string {
  return missing.length <= 3 ? missing.join(", ") : `${missing.slice(0, 3).join(", ")}…`;
}

/** The `## Fixed` heads of BUGS.md and its archive as read under the lstat policy: a deleted,
 * unreadable, or non-regular (symlinked) file reads as empty — there is no Fixed transition to
 * verify, so the gate's sibling structural check (backlog-structure.ts) reports the dropped
 * section instead. Reading a symlink raw would pull an outside host file's `## Fixed` heading
 * into the gate's verdict (the same lstat policy the backlog-conflict resolver and
 * backlogStructureReason pin under INV-G3), so a head is read only when lstat shows a regular
 * file; ENOENT and symlinks both read as empty. */
function readFixedHeads(wt: string): string[] {
  return ["BUGS.md", BUGS_ARCHIVE].map((f) => readRegularTextOrEmpty(join(wt, f)));
}

/** The base Fixed section bodies the diff's own merge-base holds, keyed by normalized heading.
 * The base is the diff's own merge-base, not main's tip: the gate diffs `mainBranch...HEAD`
 * against the merge-base, and the entry's Open/Fixed state lives in the tree the change builds
 * on — pre-batch main can still carry the record as (falsely) Fixed and make an Open→Fixed
 * restoration in a stacked batch compare as already done (BUGS.md 2026-09-23). Every base body
 * under a heading counts: two distinct entries can share one normalized heading, and keeping
 * only the last made the other read as rewritten (BUGS.md 2026-10-23). */
async function baseFixedBodies(
  wt: string,
  mainBranch: string,
): Promise<{ bases: string[]; bodies: Map<string, Set<string>> }> {
  const baseRev = await changeBaseRev(wt, mainBranch);
  const bases = [await fileContentAt(wt, baseRev, "BUGS.md"), await fileContentAt(wt, baseRev, BUGS_ARCHIVE)];
  const bodies = new Map<string, Set<string>>();
  for (const e of bases.flatMap((base) => fixedEntries(base))) {
    const key = normalizeFixedHeading(e.title);
    const known = bodies.get(key) ?? new Set<string>();
    known.add(e.body);
    bodies.set(key, known);
  }
  return { bases, bodies };
}

/** A changed full Fixed entry's rejection, or undefined when every changed entry backs its
 * symbols. An already-Fixed entry is skipped only when its body is unchanged: an md-only edit
 * that rewrites an existing Fixed record's narrative must face the symbol check too (BUGS.md
 * 2026-09-23 — the in-place narrative rewrite is how a second phantom merge evaded it). The
 * haystack is built lazily — only once a Fixed record's body actually changed — because it
 * walks and reads the entire source tree (~5 MB here), and the common BUGS.md edit moves
 * nothing to Fixed: an Open bug added, a narrative touched elsewhere, so the gate and the
 * in-lock recheck each paid that walk for a check that never reached a symbol. */
async function movedEntryReason(
  wt: string,
  entries: { title: string; body: string }[],
  bodies: Map<string, Set<string>>,
  getHaystack: () => string,
): Promise<string | undefined> {
  for (const { title: heading, body } of entries) {
    const knownBodies = bodies.get(normalizeFixedHeading(heading));
    if (knownBodies?.has(body)) continue;
    const missing = await withoutKnownCommits(wt, unbackedSymbols(wt, fixSymbols(body), getHaystack()));
    if (missing.length === 0) continue;
    const names = missingSymbolNames(missing);
    // The rejection says which shape it saw: the old message called every rewrite of an
    // already-Fixed entry a move "to Fixed", so an author could not find the move it named and
    // resubmitted the same diff as a false positive (BUGS.md 2026-10-13).
    return knownBodies === undefined
      ? `md-only BUGS.md edit moves "${heading}" to Fixed, but its Fix paragraph names code ` +
          `that exists nowhere on this tree: ${names} — include the fix in the same commit, ` +
          `or keep the bug Open until the code exists`
      : `md-only BUGS.md edit rewrites the already-Fixed entry "${heading}", and its Fix ` +
          `paragraph now names code that exists nowhere on this tree: ${names} — include that ` +
          `code in the same commit, or leave the entry's text as it was`;
  }
  return undefined;
}

/** An added or edited one-line Fixed record's rejection, or undefined when each record either
 * reproduces a base line or carries only names the base already holds. One-line records are
 * compressions of entries the base already holds as Fixed, and history keeps a renamed symbol's
 * old name, so a record the diff adds or edits may carry forward any name the base's Fixed
 * section already records. A name it introduces must exist on the tree: a bug moved straight
 * from Open into a one-line record faces the same check as a full entry. */
async function addedRecordReason(
  wt: string,
  records: string[],
  bases: string[],
  getHaystack: () => string,
): Promise<string | undefined> {
  const baseLines = bases.flatMap((base) => sectionLines(base, "Fixed")).map((line) => line.trim());
  const seen = new Set(baseLines);
  const baseText = baseLines.join("\n");
  for (const record of records) {
    if (seen.has(record)) continue;
    const introduced = fixSymbols(record).filter((symbol) => !baseText.includes(symbol));
    if (introduced.length === 0) continue;
    const missing = await withoutKnownCommits(wt, unbackedSymbols(wt, introduced, getHaystack()));
    if (missing.length === 0) continue;
    return (
      `md-only BUGS.md edit adds the one-line Fixed record "${truncate(record, RECORD_QUOTE_MAX)}", ` +
      `which names code that exists nowhere on this tree or in the base's Fixed section: ` +
      `${missingSymbolNames(missing)} — copy names from the entry it compresses, or include the ` +
      `code in the same commit`
    );
  }
  return undefined;
}

/** The first false-fix claim in an md-only diff that touches BUGS.md, or undefined when the
 * diff backs its Fixed transitions (or makes none). `files` is the ahead-of-main path list
 * of the diff merging on `mainBranch`; the worktree `wt` holds the tree being merged. */
export async function falseFixReason(
  wt: string,
  mainBranch: string,
  files: string[],
): Promise<string | undefined> {
  // Fixed entries live in BUGS.md's own section and in its archive, BUGS-FIXED.md
  // (plans/backlog-archive.md): tumwater moves a fixed bug there right before the commit, so a
  // fix claim reaches the gate as an archive edit, and an archived entry whose body is intact
  // is no claim at all. Both sides of the comparison read both files.
  if (!files.includes("BUGS.md") && !files.includes(BUGS_ARCHIVE)) return undefined;
  const heads = readFixedHeads(wt);
  if (!heads.some((head) => head.includes("## Fixed"))) return undefined;
  const { bases, bodies } = await baseFixedBodies(wt, mainBranch);
  const sections = heads.map((head) => fixedSection(head));
  const entries = sections.flatMap((section) => section.entries);
  const records = sections.flatMap((section) => section.records);
  // Built lazily, shared by both checks, only once a Fixed record's body actually changed: the
  // haystack walks and reads the entire source tree (~5 MB here), and the common BUGS.md edit
  // moves nothing to Fixed — an Open bug added, a narrative touched elsewhere — so the gate and
  // the in-lock recheck each paid that walk for a check that never reached a symbol.
  let haystack: string | undefined;
  const getHaystack = () => (haystack ??= sourceHaystack(wt));
  return (await movedEntryReason(wt, entries, bodies, getHaystack)) ?? (await addedRecordReason(wt, records, bases, getHaystack));
}
