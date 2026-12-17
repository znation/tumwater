/** Parsing and shaping of git's textual output — the layer between the subprocess plumbing
 * in git.ts and its callers: porcelain-status path decoding, worktree change listing, and
 * ahead-of-main diff extraction (including its oversized-diff truncation). Everything here
 * interprets git output; spawning git stays in git.ts. */
import { changeBaseRev, gitLines } from "./git.js";
import { git, gitTry, gitTryOrEmpty } from "./git-run.js";
import { cutSplitsSurrogatePair } from "../text/text.js";

/** The one cap on a fetched change diff, shared by the repo-relative patch (aheadOfMainDiff,
 * revisionInterdiff) and the view half's uncommitted patch (change-data.ts) so neither side
 * of a reviewed change can print unbounded text and one bound is all they agree on. */
export const DIFF_MAX_BYTES = 200_000;

/** Git's C-quoting short escapes (its `sq_lookup` table) and the byte each decodes to. The
 * mapping was a nine-case switch that repeated `bytes += …; break;` per entry; keeping it as
 * data lets the decoder below handle the octal and literal fallbacks in one place. */
const C_QUOTE_ESCAPES: Record<string, string> = {
  n: "\n",
  t: "\t",
  r: "\r",
  a: "\x07",
  b: "\x08",
  f: "\x0c",
  v: "\x0b",
  "\\": "\\",
  '"': '"',
};

/** Decode a path from `git status --porcelain` output. Git C-quotes paths containing special
 * characters (control characters, quotes, non-ASCII under core.quotePath) and escapes them —
 * the decoded form is what callers pass back to git as a real path. Unquoted paths pass through.
 * Control characters git short-escapes (its `sq_lookup` table) all must be decoded: `\n`, `\t`,
 * `\r`, and the less common `\a` (BEL), `\b` (BS), `\f` (FF), `\v` (VT) — every other control
 * byte arrives as an octal escape.
 * Non-ASCII arrives one octal escape per UTF-8 byte, so the escapes are first collected into
 * a latin1 byte string and only then reassembled as UTF-8 (decoding each escape to a character
 * on its own yields mojibake — `héllo.md` would come back as `hÃ©llo.md`). Used by
 * conflictedFiles in merge-git.ts; changedFiles reads git's NUL-terminated `-z` format, which
 * emits paths verbatim (no quoting), so it has no encoded path to decode. */
export function unquotePorcelainPath(p: string): string {
  if (!p.startsWith('"')) return p;
  const end = p.lastIndexOf('"');
  if (end < 1) return p; // Malformed — keep as-is rather than drop the entry.
  let bytes = "";
  for (let i = 1; i < end; i++) {
    const c = p.charAt(i);
    if (c !== "\\") {
      bytes += c; // Raw characters in a quoted path are always safe ASCII.
      continue;
    }
    i++;
    const e = p.charAt(i);
    const short = C_QUOTE_ESCAPES[e];
    if (short !== undefined) {
      bytes += short;
    } else if (e >= "0" && e <= "7") {
      // Octal escape \NNN (the remaining control characters); anything else is kept literally.
      const chunk = p.slice(i, i + 3);
      if (/^[0-7]{3}$/.test(chunk)) {
        bytes += String.fromCharCode(Number.parseInt(chunk, 8));
        i += 2;
      } else {
        bytes += e;
      }
    } else {
      bytes += e;
    }
  }
  return Buffer.from(bytes, "latin1").toString("utf8");
}

/** Repo-relative paths from `git status --porcelain` line-format stdout (v1 records: two
 * status characters, a space, then the path). Records too short to hold `XY <path>` carry no
 * path and drop; untracked records (`?? `) drop unless `includeUntracked` asks for them.
 * The line home of this parse: dirtyBacklogFilesReason (backlog-archive.ts) and
 * dirtyBacklogFiles (doctor-backlog.ts) each held their own filter-and-slice. Quoted paths
 * pass through undecoded (unquotePorcelainPath is the decoder); a rename record's `from -> to`
 * tail is not split — changedFiles' `-z` parse is the rename-aware one. */
export function porcelainStatusPaths(
  status: string,
  opts: { includeUntracked?: boolean } = {},
): string[] {
  return status
    .split("\n")
    .filter((line) => line.length > 3 && (opts.includeUntracked === true || !line.startsWith("??")))
    .map((line) => line.slice(3));
}

/** Repo-relative paths of every change in the worktree — modified, untracked, and deleted, parsed
 * from `git status --porcelain -z` (paths only). The refusal path uses this to classify what a
 * refusing run left behind: markdown notes may be kept, everything else is discarded. A failed
 * `git status` throws: read as "no changes", it once sent a refusal's or a self-check's
 * decision down the path that drops the run's work (2026-10-21's spawn wedge), so a caller that
 * only reports (a view, a warning) catches it itself.
 *
 * The `-z` format is what git recommends for machine parsing: records are NUL-terminated and
 * paths are emitted verbatim, never C-quoted, so a path with whitespace, a quote, a control
 * byte, or non-ASCII survives byte-for-byte without the decode `unquotePorcelainPath` would
 * need. It also settles rename/copy entries, which the line format renders as
 * `XY <from> -> "<to>"`: a path containing ` -> ` made that ambiguous, and decoding the whole
 * `from -> to` field produced one path that exists nowhere (e.g. `old.txt -> new.txt`). With
 * `-z` a rename/copy is two records — `XY <to>\0<from>\0`, destination first — so this reads
 * the destination (the path that exists now) and skips the extra origin record. */
export async function changedFiles(wt: string): Promise<string[]> {
  // Read-only: a plain `git status` may take the index lock to refresh stat data, and runs read
  // the PRIMARY checkout with this (the stray-write check, runner-run.ts) while a merge's
  // `merge --ff-only` there needs that same lock. A collision failed the merge `merge_blocked`
  // ("Unable to create '…/.git/index.lock': File exists").
  const out = await git(wt, "--no-optional-locks", "status", "--porcelain", "-z");
  if (!out) return [];
  const files: string[] = [];
  const records = out.split("\0");
  for (let i = 0; i < records.length; i++) {
    // Porcelain v1 records are `XY <path>` — two status chars, a space, then the verbatim path.
    const record = records[i];
    if (record === undefined || record.length < 4) continue;
    const p = record.slice(3);
    if (p) files.push(p);
    // A rename/copy is followed by one extra record holding the origin path (no status
    // prefix); consume it so its raw text is never mistaken for a status line.
    if (record.startsWith("R") || record.startsWith("C")) i++;
  }
  return files;
}

/** Repo-relative paths changed between the branch's fork point from main and its HEAD —
 * everything a merge of this branch would bring in (the three-dot range diffs against the
 * merge-base, so commits main gained during the run are not included). A failed `git diff`
 * throws: an empty list is vacuously review-exempt (isExemptDiff), so the gate skipped its
 * reviewer and its build pre-check. A view catches it itself. */
export async function aheadOfMainFiles(wt: string, mainBranch: string): Promise<string[]> {
  const out = await git(wt, "diff", "--name-only", `${mainBranch}...HEAD`);
  // Decode git's C-quoted names (same convention as `git status --porcelain`): every caller
  // uses these as real worktree paths or matches them against plain HEAD-provided names, and
  // an undecoded `"h\303\251llo.md"` reads as a nonexistent file (hasConflictMarkers) and
  // does not match a `*.md` exemption, whose regex is anchored at the closing quote.
  return gitLines(out).map(unquotePorcelainPath);
}

/** Repo-relative paths whose content differs between the trees of two commits, decoded like
 * aheadOfMainFiles. Rename detection is off, so a file moved between directories reports both
 * its old and its new path. Otherwise a move from `src/` to `docs/` would read as a docs-only
 * difference. Returns null when git fails (an unknown commit), so a caller can tell "no answer"
 * from an empty difference (identical trees). */
export async function treeDiffFiles(cwd: string, from: string, to: string): Promise<string[] | null> {
  const out = await gitTry(cwd, "diff", "--name-only", "--no-renames", from, to);
  return out === null ? null : gitLines(out).map(unquotePorcelainPath);
}

/** Split a unified diff into one section per file, each starting at its own
 * `diff --git ` header line. Only real headers match: added lines start with "+" and context
 * lines with a space, so file content can never fake a boundary at column 0. Each section is
 * byte-identical to what `git diff <range> -- <file>` prints for that file — the per-file
 * spawn exists only for callers that need one file without fetching the rest. */
function splitDiffByFile(diff: string): string[] {
  const sections: string[] = [];
  let cur: string[] = [];
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ") && cur.length > 0) {
      sections.push(cur.join("\n"));
      cur = [];
    }
    cur.push(line);
  }
  if (cur.length > 0) sections.push(cur.join("\n"));
  return sections;
}

/** The combined ahead-of-main diff — everything a merge of this branch would bring in. Capped: over
 * `maxBytes`, the result is a truncation note plus `--stat` and the largest files' full diffs (an
 * oversized diff is itself reviewable information, and the reviewer can read any file in the
 * worktree directly). The per-file sections are split out of the one full diff already fetched —
 * spawning a diff per file would re-diff the entire range once per file for text we already hold in
 * memory (measured ~0.5 s of redundant git work on a 530 KB / 39-file run). Section byte length
 * ranks files at least as well as numstat's added+deleted: it is exactly what the reviewer will
 * see, and a binary file's short "Binary files differ" stub naturally ranks below any real text
 * change. A failed `git diff` throws: the reviewer handed an empty diff judged no change at
 * all. A view catches it itself. */
export async function aheadOfMainDiff(
  wt: string,
  mainBranch: string,
  maxBytes = DIFF_MAX_BYTES,
  pathspec: string[] = [],
): Promise<string> {
  const range = `${mainBranch}...HEAD`;
  const full = await git(wt, "diff", range, ...pathspec);
  const fullBytes = Buffer.byteLength(full, "utf8");
  if (fullBytes <= maxBytes) return full;
  // Over the cap: rank files by change size and include the largest while budget allows.
  const ranked = splitDiffByFile(full).sort((a, b) => b.length - a.length);
  let out =
    `[diff truncated: the full ahead-of-main diff is ${fullBytes} bytes; ` +
    `showing --stat plus the largest files]\n\n` + (await git(wt, "diff", "--stat", range, ...pathspec)) + "\n";
  // The budget is UTF-8 bytes (the constant names bytes), tracked incrementally so each section
  // is not re-encoded against the growing output.
  let outBytes = Buffer.byteLength(out, "utf8");
  for (const d of ranked) {
    // Account for the surrounding newlines in the budget check so the output never exceeds maxBytes
    // even when a section ends exactly on the boundary.
    const dBytes = Buffer.byteLength(d, "utf8");
    if (outBytes + dBytes + 2 > maxBytes) break;
    out += `\n${d}\n`;
    outBytes += dBytes + 2;
  }
  return out;
}

/** The interdiff between a rejected change and its revision, for the re-review prompt
 * (plans/revise-rejected.md part 2/2): `git range-diff` over each version's own
 * base..tip range, where the base is its merge-base with main (changeBaseRev). Because each
 * side is measured from its own base, main's movement between the versions is not shown as
 * part of the revision — only what the author changed in response. Capped like
 * aheadOfMainDiff; returns "" on any git failure, including a prior object that is gone, so
 * a vanished prior never throws into the gate. `--creation-factor=100` makes range-diff pair
 * the two versions even when the change is tiny: at the default 60% a two-line addition can
 * fail to pair and render as two unrelated commits (`<`/`>`), which is exactly the case a
 * small revision is. */
export async function revisionInterdiff(
  wt: string,
  mainBranch: string,
  priorSha: string,
  head: string,
  maxBytes = DIFF_MAX_BYTES,
): Promise<string> {
  try {
    const priorBase = await changeBaseRev(wt, mainBranch, priorSha);
    const headBase = await changeBaseRev(wt, mainBranch, head);
    const out = await gitTryOrEmpty(
      wt,
      "range-diff",
      "--creation-factor=100",
      `${priorBase}..${priorSha}`,
      `${headBase}..${head}`,
    );
    const outBytes = Buffer.byteLength(out, "utf8");
    if (outBytes <= maxBytes) return out;
    // Cap the total — note included — at maxBytes, like aheadOfMainDiff: counting the note
    // inside the budget keeps the old note-plus-full-prefix form from overshooting the cap by
    // the note's own length. The body is the longest UTF-8-byte prefix that fits the remaining
    // byte budget; a cut that would split an astral character's surrogate pair backs off one
    // unit, so the re-review prompt never carries a lone surrogate.
    const note = `[interdiff truncated: the full interdiff is ${outBytes} bytes; showing an initial prefix]\n`;
    const room = Math.max(0, maxBytes - Buffer.byteLength(note, "utf8"));
    let lo = 0;
    let hi = out.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (Buffer.byteLength(out.slice(0, mid), "utf8") <= room) lo = mid;
      else hi = mid - 1;
    }
    if (cutSplitsSurrogatePair(out, lo)) lo -= 1;
    return note + out.slice(0, lo);
  } catch {
    return "";
  }
}
