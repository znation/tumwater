/** Closing a mirrored GitHub issue once its fix is on GitHub's copy of the base branch
 * (plans/github-issues.md, decisions 6–8; part 5/5). `closeCandidates` is the pure verdict over
 * the ledger and the backlog's mirror entries. `closeFixedIssues` runs after each scan:
 * it cites the fix commits, checks each is on GitHub, and closes the issue as the operator's
 * `gh` login. */

import type { TumwaterConfig } from "../config/config-schema.js";
import { logEventBestEffort, TUMWATER_SOURCE } from "../events/events.js";
import { branchHead, subjectOfCommit } from "../git/git.js";
import { gitTry } from "../git/git-run.js";
import { githubTarget } from "../observer/remote-ci.js";
import { shortSha } from "../text/format.js";
import type { GhRunner } from "./gh.js";
import { isReopened, keepNewestIssueRows, readGithubIssues, updateGithubIssuesLedger, type GithubIssueRow, type GithubIssuesLedger } from "./github-issues-state.js";
import { isFinishedMirror, mirroredNumbersOf, mirrorsAtTip, type MirrorEntry } from "./issue-mirrors.js";

/** The finished archives whose commits record a fix: the commit that moved a mirror into one is the
 * fix commit (decision 7). */
const FIX_ARCHIVES = ["BUGS-FIXED.md", "PLANS-DONE.md"];

/** The diff-grep that selects the walk's commits: a change whose patch text holds the mirror phrase
 * on a `### ` heading line. Anchored to the heading because that is where the mirror phrase lives
 * (issue-mirrors.ts: only headings count) — an unanchored phrase also matched a commit that merely
 * QUOTES such a heading in prose, citing a docs commit as the fix and, since `closeOne` insists
 * every cited sha is on GitHub, holding the issue in `waitingPush` forever. git matches `-G`
 * against a changed line's own text, diff marker aside, which is why the pattern starts at
 * ``### ``, not ``+### ``: an anchored `-G"^\+### ..."` named no commit in this repo at all. */
const FIX_WALK_PATTERN = "^### [^[:cntrl:]]*mirrors GitHub issue";

/** The verdict over the ledger: the open issues to close now, and the open issues whose every
 * mirroring entry was retired (listed, never closed). */
interface CloseVerdict {
  close: number[];
  retiredOnly: number[];
}

/** One fix commit on the base branch: its full sha, subject, and when it was made (epoch ms). */
interface FixCommit {
  sha: string;
  subject: string;
  at: number;
}

/** The open issues that may close now (decisions 6 and 8). An issue closes when every entry that
 * mirrors it is finished and at least one is a real fix, or when a director reported its fix
 * (`fixedIn`). An issue tumwater closed at or after its current `updatedAt` is skipped, so a
 * reopen (a later `updatedAt`) becomes eligible again. */
export function closeCandidates(
  ledger: GithubIssuesLedger,
  mirrors: ReadonlyMap<number, MirrorEntry[]>,
): CloseVerdict {
  const verdict: CloseVerdict = { close: [], retiredOnly: [] };
  for (const row of ledger.open) {
    const key = String(row.number);
    if (ledger.closed?.[key] !== undefined && !isReopened(ledger, row)) continue;
    if (ledger.fixedIn?.[key]) {
      verdict.close.push(row.number);
      continue;
    }
    const entries = mirrors.get(row.number) ?? [];
    if (entries.length === 0 || !entries.every(isFinishedMirror)) continue;
    if (entries.every((entry) => entry.retired)) verdict.retiredOnly.push(row.number);
    else verdict.close.push(row.number);
  }
  return verdict;
}

/** The commits on `branch` that wrote an entry for issue `n` into a finished archive, newest first,
 * made after `since` (epoch ms) when given. One walk over the archives answers every issue at once,
 * so a commit that only files a live entry never counts as a fix, and it is served from a cache
 * while the branch tip is unchanged (the same tip-SHA keying as `mirrorsAtTip`).
 *
 * The old shape walked once per issue with `--pickaxe-regex -S`, and a pickaxe walk diffs every
 * commit against the archives: 62-66 s measured per issue on this repo's 11.5 MB of finished
 * archives as of 2026-11-23. The per-issue cache kept later passes at an unchanged tip free, but
 * the first close pass at each new tip paid it for every candidate — five open issues, all
 * `waitingPush`, was ~5.5 minutes of blocked orchestrator. The single `-G` diff-grep walk over the
 * same commits costs 0.95 s, and it attributes the same commits to the same issues in the same
 * order (checked issue by issue against the pickaxe output). It groups by the numbers
 * `mirroredNumbersOf` reads, the mirror's own numbering, so `#1` never matches `#12`. A hit hands
 * back a fresh array, so a caller's filter or prepend never touches the cached list. */
async function fixCommits(root: string, branch: string, n: number, since?: number): Promise<FixCommit[]> {
  const head = await branchHead(root, branch);
  let byIssue: Map<number, FixCommit[]> | null;
  if (head === null) {
    byIssue = await fixWalkByIssue(root, branch);
  } else {
    const key = `${root}\u0000${branch}`;
    let entry = fixCache.get(key);
    if (entry?.head !== head) {
      if (fixCache.size >= FIX_CACHE_MAX) fixCache.clear();
      entry = { head };
      fixCache.set(key, entry);
    }
    if (entry.commits === undefined) {
      const walked = await fixWalkByIssue(root, branch);
      // A walk whose git call failed groups to nothing. Caching that would answer "no fixes" for
      // the whole life of the tip, so it is not cached: the next pass at the same tip walks again.
      if (walked === null) return [];
      entry.commits = walked;
    }
    byIssue = entry.commits;
  }
  if (byIssue === null) return [];
  return newerThan(byIssue.get(n) ?? [], since);
}

/** How many (root, branch) fix walks the cache holds: the orchestrator closes on one or two
 * projects, so any list this long is stale entries from other roots, and clearing it wholesale
 * keeps the cache from growing for the life of the process. */
const FIX_CACHE_MAX = 32;

/** One branch tip's fix walk: the tip SHA it ran at, and the unfiltered commits per issue once it
 * has run (absent until it has, and still absent after a walk whose git call failed). */
interface FixCacheEntry {
  head: string;
  commits?: Map<number, FixCommit[]>;
}

const fixCache = new Map<string, FixCacheEntry>();

/** The cached list as a new array holding only commits made after `since` (epoch ms). */
function newerThan(commits: FixCommit[], since?: number): FixCommit[] {
  return since === undefined ? [...commits] : commits.filter((commit) => commit.at > since);
}

/** The uncached walk: every commit on `branch` that changed the number of finished-archive
 * `### ` headings holding the mirror phrase for an issue, grouped by the issue numbers those
 * headings name, newest first and unfiltered by date. One `git log -p -G` over the archives;
 * `--no-color --no-ext-diff --no-textconv` keep a user's diff config out of the patch this parses,
 * and `-U0` keeps the patch to its changed lines — the heading is all the walk reads.
 *
 * One walk answers every issue where the pickaxe shape answered one, and it keeps the pickaxe's
 * count rule: a commit counts only when the phrase's occurrence count for the issue changes. A
 * heading rewritten in place or moved between the archives adds one and removes one, so it nets
 * to no change and is not cited. That matters beyond matching the old shape — citing such a
 * commit would let a local-only archive edit hold the issue in `waitingPush` even after GitHub
 * has the fix, the failure mode the heading anchor already closes for prose quotes. */
async function fixWalkByIssue(root: string, branch: string): Promise<Map<number, FixCommit[]> | null> {
  const out = await gitTry(
    root,
    "log",
    "--format=%x01%H%x00%ct%x00%s",
    "--no-color",
    "--no-ext-diff",
    "--no-textconv",
    "-U0",
    "-p",
    `-G${FIX_WALK_PATTERN}`,
    branch,
    "--",
    ...FIX_ARCHIVES,
  );
  return groupFixWalk(out);
}

/** Group the walk's output by issue number: a `%x01`-led line opens a commit, and a changed
 * `### ` heading adds to or removes from that issue's count. A commit is cited only when its
 * added and removed counts differ, the pickaxe's rule (an in-place rewrite nets to zero). Null
 * when git failed, so a failed walk is told apart from an archive that holds no fix. */
function groupFixWalk(out: string | null): Map<number, FixCommit[]> | null {
  const byIssue = new Map<number, FixCommit[]>();
  if (out === null) return null;
  let commit: FixCommit | null = null;
  let added = new Map<number, number>();
  let removed = new Map<number, number>();
  const bump = (counts: Map<number, number>, n: number): void => {
    counts.set(n, (counts.get(n) ?? 0) + 1);
  };
  const flush = (): void => {
    if (commit === null) return;
    for (const n of new Set([...added.keys(), ...removed.keys()])) {
      if ((added.get(n) ?? 0) === (removed.get(n) ?? 0)) continue;
      byIssue.set(n, [...(byIssue.get(n) ?? []), commit]);
    }
    added = new Map();
    removed = new Map();
  };
  for (const line of out.split("\n")) {
    if (line.startsWith("\x01")) {
      flush();
      const [sha = "", seconds = "", subject = ""] = line.slice(1).split("\0");
      commit = { sha, subject, at: Number(seconds) * 1000 };
      continue;
    }
    if (commit === null) continue;
    // `-U0` leaves no context lines, so every content line carries a `+`/`-` diff marker. Read
    // only those, because a context line is not a change. File-header lines (`diff --git`,
    // `index`, `--- a/`, `+++ b/`, `@@`) never read as a heading once the marker is stripped.
    const counts = line.startsWith("+") ? added : line.startsWith("-") ? removed : null;
    if (counts === null) continue;
    const text = line.slice(1);
    if (!text.startsWith("### ")) continue;
    for (const n of mirroredNumbersOf(text.slice(4))) bump(counts, n);
  }
  flush();
  return byIssue;
}

/** The comment that cites the fix commits and the backlog entry that mirrored the issue. */
function closeComment(branch: string, commits: FixCommit[], entry: MirrorEntry): string {
  const fixed = commits.map((commit) => `${shortSha(commit.sha)} ("${commit.subject}")`).join(" and ");
  const title = entry.heading.split(" (")[0]?.trim() ?? entry.heading;
  const file = entry.file.startsWith("BUGS") ? "BUGS.md" : "PLANS.md";
  return `Fixed on ${branch} in ${fixed}. Closed by tumwater, which mirrored this issue as ${file} entry "${title}".`;
}

/** The fix commits for one candidate: the director's reported sha first when there is one, then the
 * archive commits newer than the previous close. */
async function commitsToCite(root: string, branch: string, ledger: GithubIssuesLedger, n: number): Promise<FixCommit[]> {
  const key = String(n);
  const reported = ledger.fixedIn?.[key];
  const commits = await fixCommits(root, branch, n, ledger.closed?.[key]?.at);
  if (!reported || commits.some((commit) => commit.sha === reported.sha)) return commits;
  return [{ sha: reported.sha, subject: await subjectOfCommit(root, reported.sha), at: reported.at }, ...commits];
}

/** Whether GitHub's copy of `branch` contains `sha`: the compare answers `ahead` (sha is an
 * ancestor of the branch) or `identical`. Any other answer, including a sha GitHub does not have
 * yet, means the commit is not pushed. */
async function onGithub(run: GhRunner, repo: string, branch: string, sha: string): Promise<boolean> {
  const reply = await run(["api", `repos/${repo}/compare/${sha}...${branch}`, "--jq", ".status"]);
  const status = reply?.code === 0 ? reply.stdout.trim() : "";
  return status === "ahead" || status === "identical";
}

/** Keep the row of the issue just closed, so `tumwater issues` can still name what it closed. The
 * row leaves `open` and joins `closedRows` with its `updatedAt` set to the close instant — that is
 * what makes the list read `closed <ago>` for it — keeping its title, url, author and body excerpt.
 * The list is trimmed to the `ISSUE_ROW_LIST_MAX` newest close instants. Mutates the ledger. */
function retainClosedRow(ledger: GithubIssuesLedger, n: number, key: string, now: number): void {
  const at = ledger.closed?.[key]?.at ?? now;
  const row = ledger.open.find((r) => r.number === n);
  ledger.open = ledger.open.filter((r) => r.number !== n);
  if (!row) return;
  const kept: GithubIssueRow = { ...row, updatedAt: new Date(at).toISOString() };
  // Newest close first for the trim, then back to ascending number so the file holds the list in
  // the reader's order (the render sorts anyway). A tie in close instant breaks toward the higher
  // issue number, the order a pass closes in, so a pass closing more than the cap keeps its last
  // closes rather than an arbitrary half of them.
  // A hand-edited or foreign-generation list costs the mirror the rows it cannot read, not the
  // close: keep the row just closed even when the carried list is not a list.
  const carried = Array.isArray(ledger.closedRows) ? ledger.closedRows : [];
  ledger.closedRows = keepNewestIssueRows(carried, [kept], (r) => Date.parse(r.updatedAt));
}

/** What one close pass decided. The pass runs on a snapshot taken before its git and `gh` calls;
 * these records are what it owns to change, and they are merged onto the ledger under the ledger
 * lock, so a verdict or a queue record written during the pass is never lost. */
interface ClosePass {
  /** Issues this pass closed. */
  closed: Record<string, { at: number; shas: string[] }>;
  /** Issues whose fixes are not on GitHub yet, with the shas waiting. */
  waitingPush: Record<string, string[]>;
  /** Issues this pass closed or stopped waiting on: their waiting record goes away. */
  unwaited: string[];
  /** The issue numbers this pass closed, in the order it closed them — each one's row moves from
   * `open` to `closedRows` inside the merge, so the ledger's own row is the one kept. */
  closedNumbers: number[];
}

/** Close one candidate issue, or record that its fix waits for a push. Records the outcome in
 * `pass`; the caller merges it into the ledger. */
async function closeOne(
  root: string,
  ledger: GithubIssuesLedger,
  target: { repo: string; branch: string },
  n: number,
  mirrors: ReadonlyMap<number, MirrorEntry[]>,
  run: GhRunner,
  warn: (message: string) => void,
  now: number,
  pass: ClosePass,
): Promise<void> {
  const key = String(n);
  const commits = await commitsToCite(root, target.branch, ledger, n);
  if (commits.length === 0) return;
  for (const commit of commits) {
    if (!(await onGithub(run, target.repo, target.branch, commit.sha))) {
      pass.waitingPush[key] = commits.map((c) => c.sha);
      return;
    }
  }
  const entry = (mirrors.get(n) ?? [])[0];
  if (!entry) return;
  const reply = await run([
    "issue", "close", key, "--repo", target.repo, "--reason", "completed",
    "--comment", closeComment(target.branch, commits, entry),
  ]);
  if (reply?.code !== 0) {
    warn(`could not close GitHub issue #${n}; the next scan retries`);
    return;
  }
  const shas = commits.map((commit) => commit.sha);
  pass.closed[key] = { at: now, shas };
  pass.unwaited.push(key);
  pass.closedNumbers.push(n);
  logEventBestEffort(root, { source: TUMWATER_SOURCE, type: "github_issue_closed", repo: target.repo, issue: n, shas });
}

/** One close pass after a scan: when `gh` read the issues, close every candidate whose fixes are on
 * GitHub, record the rest as waiting for a push, and list the retired-only issues. Rewrites the
 * ledger. A candidate whose fix commits cannot be found is skipped, so no close cites nothing. */
export async function closeFixedIssues(
  root: string,
  config: TumwaterConfig,
  run: GhRunner,
  warn: (message: string) => void,
  now: number = Date.now(),
): Promise<void> {
  const snapshot = readGithubIssues(root);
  const target = await githubTarget(root, config);
  if (snapshot?.gh !== "ok" || !target) return;
  const mirrors = await mirrorsAtTip(root, target.branch);
  const verdict = closeCandidates(snapshot, mirrors);
  const pass: ClosePass = { closed: {}, waitingPush: {}, unwaited: [], closedNumbers: [] };
  for (const n of verdict.close) {
    await closeOne(root, snapshot, { repo: target.repo, branch: target.branch }, n, mirrors, run, warn, now, pass);
  }
  // The merge runs under the ledger lock on the ledger as it is now, so a verdict the runner's own
  // task recorded while this pass was at `gh` and git survives it.
  updateGithubIssuesLedger(root, (current) => {
    if (!current) return null;
    if (verdict.retiredOnly.length) current.retiredOnly = verdict.retiredOnly;
    else delete current.retiredOnly;
    current.closed = { ...current.closed, ...pass.closed };
    // Only a pass that waited or stopped waiting touches the record, so a pass with neither leaves
    // the ledger's own `waitingPush` exactly as it was (including its absence).
    if (Object.keys(pass.waitingPush).length > 0 || pass.unwaited.length > 0) {
      const waiting = { ...current.waitingPush };
      for (const [key, shas] of Object.entries(pass.waitingPush)) waiting[key] = shas;
      for (const key of pass.unwaited) delete waiting[key];
      current.waitingPush = waiting;
    }
    for (const n of pass.closedNumbers) retainClosedRow(current, n, String(n), now);
    return current;
  });
}
