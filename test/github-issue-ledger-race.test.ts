// The GitHub issues ledger keeps every writer's record when two of them run at once.
//
// The ledger has five writers on three different tasks: the hourly scan, the close pass and the
// queue run on the orchestrator's poll, while a director's verdict and its retry-hold release run
// on the runner's own task (src/runner/runner-run.ts). Each one read the whole file, spent seconds
// on `gh` and git, then wrote its own fields back from that stale snapshot, so the later writer's
// rewrite silently dropped whatever the other recorded in the window. The fault the operator sees
// is a loop that never ends: the scan overwrites a decline, the queue offers that refused issue
// again, and the director declines it again forever.
//
// These tests make the window real rather than assumed: the `gh` runner answers the one call that
// takes time by parking on an unsettled promise, so the scan or close pass is verifiably still
// inside its `gh` call (the returned promise unresolved) at the exact moment the other writer
// lands. Each test then asserts the later write kept the earlier record.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { loadConfig } from "../src/config/config.js";
import type { TumwaterConfig } from "../src/config/config-schema.js";
import { closeFixedIssues } from "../src/github/issue-close.js";
import { recordIssueOutcome, releaseIssueRetryHold } from "../src/github/issue-outcome.js";
import { queueOneIssue, scanGithubIssues } from "../src/github/issue-scan.js";
import {
  readGithubIssues,
  writeGithubIssues,
  type GithubIssueRow,
  type GithubIssuesLedger,
} from "../src/github/github-issues-state.js";
import type { GhRunner } from "../src/github/gh.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";

const T0 = Date.parse("2026-11-20T00:00:00Z");
/** Far from T0 and from every other instant here, so a value left by another writer or kept from a
 * stale snapshot can never pass by accident. */
const SCAN_AT = T0 + 3_600_000;
const DECLINE_AT = T0 + 60_000;
const FIX_AT = T0 + 90_000;
const CLOSE_AT = T0 + 120_000;

function row(n: number): GithubIssueRow {
  return {
    number: n,
    title: `Issue ${n}`,
    url: `https://github.com/o/r/issues/${n}`,
    author: "maintainer",
    trusted: true,
    mirrored: false,
    labels: [],
    updatedAt: "2026-11-20T00:00:00Z",
  };
}

/** A temp project whose checkout is a git repo with a GitHub remote (so
 * `githubTarget` resolves) and a ledger naming issues 7, 8 and 9. One commit is
 * made, and its sha is `fixSha`: a fix is recorded only when
 * `git merge-base --is-ancestor <sha> main` holds, and the close pass reads that
 * commit's subject, so the sha has to be real. The commit moves a mirror heading
 * for issue 7 into the finished archive: the pass cites that entry in its close
 * comment, so it needs one, and it is also the commit the pass's `git log -S`
 * pickaxe finds as issue 7's fix. */
function project(): { dir: string; config: TumwaterConfig; fixSha: string; cleanup: () => void } {
  const dir = tmpdir("gh-ledger-race-");
  const git = (...args: string[]): string => {
    const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], {
      cwd: dir,
      encoding: "utf8",
    });
    if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
    return r.stdout.trim();
  };
  git("init", "-q", "-b", "main");
  git("remote", "add", "origin", "https://github.com/o/r.git");
  fs.writeFileSync(path.join(dir, "PLANS.md"), "## Planned\n");
  fs.writeFileSync(path.join(dir, "BUGS.md"), "## Open\n\n");
  fs.writeFileSync(
    path.join(dir, "BUGS-FIXED.md"),
    "## Fixed\n\n### Heap OOM after the GUI starts (mirrors GitHub issue #7)\n\nBody.\n",
  );
  git("add", "-A");
  git("commit", "-q", "-m", "tumwater(bugfix): Cap the history read");
  const fixSha = git("rev-parse", "HEAD");
  return { dir, config: loadConfig(dir), fixSha, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

function seedLedger(dir: string, extra: Partial<GithubIssuesLedger> = {}): void {
  writeGithubIssues(dir, {
    repo: "o/r",
    branch: "main",
    checkedAt: T0,
    gh: "ok",
    open: [row(9), row(8), row(7)],
    ...extra,
  });
}

/** A `gh` runner that answers the readiness probes, the issue listing, and the compare/close calls,
 * but PARKS the call whose args match `parkOn` until `release()` settles it — so the caller is
 * provably inside that call while the test's other writer runs. Every args vector is recorded. */
function parkedGh(opts: {
  parkOn: (args: string[]) => boolean;
  /** What the parked call replies with once released. */
  then: { code: number; stdout: string };
  /** The open issues every `gh api` listing returns, when the test wants a listing at all. */
  issues?: unknown[];
}): { run: GhRunner; release: () => void; calls: string[][]; parked: Promise<void> } {
  const calls: string[][] = [];
  let settle: (() => void) | null = null;
  let announceParked!: () => void;
  const parked = new Promise<void>((resolve) => {
    announceParked = resolve;
  });
  const run: GhRunner = async (args) => {
    calls.push(args);
    if (opts.parkOn(args)) {
      announceParked();
      const gate = new Promise<void>((resolve) => {
        settle = resolve;
      });
      await gate;
      return opts.then;
    }
    if (args[0] === "--version") return { code: 0, stdout: "gh version 2.60.0\n" };
    if (args[0] === "auth") return { code: 0, stdout: "Logged in to github.com account t\n" };
    if (args[0] === "api") return { code: 0, stdout: JSON.stringify(opts.issues ?? []) };
    return { code: 0, stdout: "" };
  };
  return { run, release: () => settle?.(), calls, parked };
}

/** What a scan's parked listing call answers: only issue 9, so the scan's own rewrite is visible in
 * `open` and the writers' fields can be told apart. */
const LISTING = [
  {
    number: 9,
    title: "Issue 9",
    html_url: "https://github.com/o/r/issues/9",
    updated_at: "2026-11-20T00:00:00Z",
    author_association: "OWNER",
    user: { login: "maintainer" },
    labels: [],
    body: "",
  },
];

/** Every test: the ledger on disk is valid JSON with a trailing newline, never a
 * truncated write. */
function ledgerFileIsValid(dir: string): boolean {
  const raw = fs.readFileSync(path.join(dir, ".tumwater", "state", "github-issues.json"), "utf8");
  JSON.parse(raw);
  return raw.endsWith("\n");
}

/** Report whether `task` is still unresolved once its parked gh call is reached. The call's own
 * `parked` promise is the proof it got there: a writer that lands (or never reaches the call)
 * before then fails the test's own premise rather than passing vacuously. */
async function stillParked(
  task: Promise<unknown>,
  parked: Promise<void>,
  timeoutMs = 10_000,
): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<string>((resolve) => {
    timer = setTimeout(() => resolve("timeout"), timeoutMs);
  });
  try {
    const outcome = await Promise.race([
      task.then(() => "landed"),
      parked.then(() => "parked"),
      timeout,
    ]);
    return outcome === "parked";
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

test("a director's decline that lands while a scan is at gh survives the scan's rewrite", async () => {
  const p = project();
  try {
    seedLedger(p.dir);
    const gh = parkedGh({
      parkOn: (args) => args[0] === "api" && (args[1] ?? "").includes("/issues"),
      then: { code: 0, stdout: JSON.stringify(LISTING) },
    });
    const scan = scanGithubIssues(p.dir, p.config, gh.run, SCAN_AT);
    await gh.parked;
    // The scan is at its parked listing call: the returned promise is still unresolved.
    assert.ok(await stillParked(scan, gh.parked), "the scan must still be inside its gh listing call");
    await recordIssueOutcome(p.dir, { issue: 8, declined: "not a bug" }, "main", "pi", DECLINE_AT);
    gh.release();
    const written = await scan;
    assert.ok(written, "the scan returned a ledger");
    const after = readGithubIssues(p.dir)!;
    // Before the fix the scan spread the snapshot it read before `gh` and dropped the decline, so
    // isDeclinedHold read no hold, the queue offered issue 8 again, and the director declined it
    // again — the refused issue came back forever. After, the decline holds and the scan's own
    // fields still land.
    assert.deepEqual(after.declined?.["8"], { at: DECLINE_AT, updatedAt: "2026-11-20T00:00:00Z", reason: "not a bug" });
    assert.equal(after.checkedAt, SCAN_AT, "the scan wrote its own fields");
    assert.deepEqual(after.open.map((r) => r.number), [9], "the scan's listing is the one written");
    assert.ok(ledgerFileIsValid(p.dir));
  } finally {
    p.cleanup();
  }
});

test("a director's fix verdict that lands while a scan is at gh survives the scan's rewrite", async () => {
  const p = project();
  try {
    seedLedger(p.dir);
    const gh = parkedGh({
      parkOn: (args) => args[0] === "api" && (args[1] ?? "").includes("/issues"),
      then: { code: 0, stdout: JSON.stringify(LISTING) },
    });
    const scan = scanGithubIssues(p.dir, p.config, gh.run, SCAN_AT);
    await gh.parked;
    assert.ok(await stillParked(scan, gh.parked), "the scan must still be inside its gh listing call");
    await recordIssueOutcome(p.dir, { issue: 7, fixedIn: p.fixSha }, "main", "pi", FIX_AT);
    gh.release();
    const written = await scan;
    assert.ok(written);
    const after = readGithubIssues(p.dir)!;
    // The verdict is what the close pass later cites: dropped here, the issue is never closed and
    // the mirror's promise (an issue closes once its fix is filed) silently fails.
    assert.deepEqual(after.fixedIn?.["7"], { sha: p.fixSha, at: FIX_AT });
    assert.equal(after.checkedAt, SCAN_AT);
    assert.ok(ledgerFileIsValid(p.dir));
  } finally {
    p.cleanup();
  }
});

test("a director's decline that lands while the close pass is at gh survives the pass's rewrite", async () => {
  const p = project();
  try {
    seedLedger(p.dir, { fixedIn: { "7": { sha: p.fixSha, at: T0 } } });
    const gh = parkedGh({
      parkOn: (args) => (args[1] ?? "").includes("/compare/"),
      then: { code: 0, stdout: "ahead\n" },
    });
    const pass = closeFixedIssues(p.dir, p.config, gh.run, () => {}, CLOSE_AT);
    await gh.parked;
    assert.ok(await stillParked(pass, gh.parked), "the close pass must still be inside its gh compare call");
    await recordIssueOutcome(p.dir, { issue: 8, declined: "already handled" }, "main", "pi", DECLINE_AT);
    gh.release();
    await pass;
    const after = readGithubIssues(p.dir)!;
    // Before the fix the pass wrote back its whole pre-`gh` snapshot and the decline vanished, and
    // the queue offered issue 8 again.
    assert.deepEqual(after.declined?.["8"], { at: DECLINE_AT, updatedAt: "2026-11-20T00:00:00Z", reason: "already handled" });
    assert.ok(after.closed?.["7"], "the pass still closed its own issue");
    assert.deepEqual(after.closed?.["7"]?.shas, [p.fixSha]);
    assert.ok(ledgerFileIsValid(p.dir));
  } finally {
    p.cleanup();
  }
});

test("a scan and a close pass that overlap each keep the other's fields", async () => {
  const p = project();
  try {
    seedLedger(p.dir, { fixedIn: { "7": { sha: p.fixSha, at: T0 } } });
    const gh = parkedGh({
      parkOn: (args) => (args[1] ?? "").includes("/compare/"),
      then: { code: 0, stdout: "ahead\n" },
    });
    const pass = closeFixedIssues(p.dir, p.config, gh.run, () => {}, CLOSE_AT);
    await gh.parked;
    assert.ok(await stillParked(pass, gh.parked), "the close pass must still be inside its gh compare call");
    // The scan runs to completion inside the pass's window, with its own un-parked runner.
    const scanGh = parkedGh({ parkOn: () => false, then: { code: 0, stdout: "[]" }, issues: LISTING });
    const writtenByScan = await scanGithubIssues(p.dir, p.config, scanGh.run, SCAN_AT);
    assert.ok(writtenByScan);
    gh.release();
    await pass;
    const after = readGithubIssues(p.dir)!;
    // The pass's rewrite keeps the scan's listing and stamp — before the fix the pass re-stamped
    // the ledger back to its own snapshot and undid the scan entirely. The reverse direction is
    // the test below.
    assert.equal(after.checkedAt, SCAN_AT, "the close pass did not roll the scan's stamp back");
    assert.deepEqual(after.open.map((r) => r.number), [9], "the pass kept the scan's open list");
    assert.ok(after.closed?.["7"], "the pass's close landed");
    assert.ok(ledgerFileIsValid(p.dir));
  } finally {
    p.cleanup();
  }
});

test("a close record that lands while a scan is at gh survives the scan's rewrite", async () => {
  const p = project();
  try {
    seedLedger(p.dir, { fixedIn: { "7": { sha: p.fixSha, at: T0 } } });
    const gh = parkedGh({
      parkOn: (args) => args[0] === "api" && (args[1] ?? "").includes("/issues"),
      then: { code: 0, stdout: JSON.stringify(LISTING) },
    });
    const scan = scanGithubIssues(p.dir, p.config, gh.run, SCAN_AT);
    await gh.parked;
    assert.ok(await stillParked(scan, gh.parked), "the scan must still be inside its gh listing call");
    // The close pass runs to completion inside the scan's listing window, with its own un-parked
    // runner, so the close record is on disk before the scan's stale listing is written back.
    // Its `gh api .../compare/` call answers "ahead" so the close actually lands.
    const passGh = async (args: string[]) => {
      if (args[0] === "--version") return { code: 0, stdout: "gh version 2.60.0\n" };
      if (args[0] === "auth") return { code: 0, stdout: "Logged in to github.com account t\n" };
      if (args[0] === "api" && (args[1] ?? "").includes("/compare/"))
        return { code: 0, stdout: "ahead\n" };
      return { code: 0, stdout: "" };
    };
    await closeFixedIssues(p.dir, p.config, passGh, () => {}, CLOSE_AT);
    assert.ok(
      readGithubIssues(p.dir)?.closed?.["7"],
      "the pass's close landed before the scan wrote",
    );
    gh.release();
    await scan;
    const after = readGithubIssues(p.dir)!;
    // Before the fix the scan wrote the whole snapshot it read before its gh call, dropping the
    // close record and its row; after, the pass's record survives the scan's rewrite.
    assert.ok(after.closed?.["7"], "the scan's rewrite kept the pass's close record");
    assert.equal(after.checkedAt, SCAN_AT, "the scan wrote its own stamp");
    assert.ok(ledgerFileIsValid(p.dir));
  } finally {
    p.cleanup();
  }
});

test("a retry-hold release that lands while a scan is at gh survives the scan's rewrite", async () => {
  const p = project();
  try {
    seedLedger(p.dir);
    const queued = await queueOneIssue(p.dir, p.config, T0);
    assert.ok(queued, "the queue offered an issue");
    const gh = parkedGh({
      parkOn: (args) => args[0] === "api" && (args[1] ?? "").includes("/issues"),
      then: { code: 0, stdout: JSON.stringify(LISTING) },
    });
    const scan = scanGithubIssues(p.dir, p.config, gh.run, SCAN_AT);
    await gh.parked;
    assert.ok(await stillParked(scan, gh.parked), "the scan must still be inside its gh listing call");
    // The runner's task releases the hold on the issue its run left unsettled.
    assert.equal(releaseIssueRetryHold(p.dir, queued.text), true);
    gh.release();
    const written = await scan;
    assert.ok(written);
    const after = readGithubIssues(p.dir)!;
    assert.ok(after.queued?.[String(queued.issue)], "the queue record survived the scan");
    assert.ok((after.queued?.[String(queued.issue)]?.recheckAfterMs ?? 0) > 0, "the released hold survived the scan");
    assert.ok(ledgerFileIsValid(p.dir));
  } finally {
    p.cleanup();
  }
});

test("a director's decline that lands while the queue composes its prompt survives the queue's rewrite", async () => {
  const p = project();
  try {
    seedLedger(p.dir);
    const queue = queueOneIssue(p.dir, p.config, T0);
    // The queue read its snapshot before its remote/git lookups and is awaiting them here, so
    // the decline lands in the same window a stale write would overwrite.
    await recordIssueOutcome(p.dir, { issue: 8, declined: "not a bug" }, "main", "pi", DECLINE_AT);
    const picked = await queue;
    assert.ok(picked, "the queue offered an issue");
    const after = readGithubIssues(p.dir)!;
    // Before the fix the queue wrote back the snapshot it read before those lookups and dropped
    // the decline, so the refused issue came back on a later poll.
    assert.deepEqual(after.declined?.["8"], { at: DECLINE_AT, updatedAt: "2026-11-20T00:00:00Z", reason: "not a bug" });
    assert.ok(after.queued?.[String(picked.issue)], "the queue record landed");
    assert.ok(ledgerFileIsValid(p.dir));
  } finally {
    p.cleanup();
  }
});
