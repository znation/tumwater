import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loggingGit, tmpdir, gitRunner } from "./fixtures/repo-fixtures.js";
import { loadConfig } from "../src/config/config.js";
import type { TumwaterConfig } from "../src/config/config-schema.js";
import { readEvents } from "../src/events/event-read.js";
import { nextIssuePrompt } from "../src/github/issue-queue.js";
import { queueOneIssue, resetGithubTargetCache, scanGithubIssues } from "../src/github/issue-scan.js";
import { githubIssuesSummary, readGithubIssues, type GithubIssuesLedger, type GithubIssueRow } from "../src/github/github-issues-state.js";
import { DIRECTOR_PROMPT_MAX_CHARS } from "../src/inbox/inbox-submit.js";
import { readJsonFile } from "../src/files/json-files.js";
import { DIRECTOR_ROLE } from "../src/roles/roles.js";
import { freshRunnerState, saveRunnerState } from "../src/runner/runner-state.js";
import { loadRunnerState } from "../src/runner/runner-state-load.js";
import { wakeRequestPath } from "../src/paths.js";
import { fakeGh } from "./fakes/fake-gh.js";
import { readCapture } from "./helpers/read-capture.js";

const NOW = Date.parse("2026-11-21T12:00:00Z");
const HOUR = 60 * 60 * 1000;

function row(n: number, overrides: Partial<GithubIssueRow> = {}): GithubIssueRow {
  return {
    number: n,
    title: `Issue ${n}`,
    url: `https://github.com/o/r/issues/${n}`,
    author: "maintainer",
    trusted: true,
    mirrored: false,
    labels: [],
    updatedAt: "2026-11-20T00:00:00Z",
    ...overrides,
  };
}

function ledgerWith(open: GithubIssueRow[], extra: Partial<GithubIssuesLedger> = {}): GithubIssuesLedger {
  return { repo: "o/r", branch: "main", checkedAt: NOW, gh: "ok", open, ...extra };
}

test("with two trusted unmirrored issues the queue picks only the older, then the second once the first is mirrored and its prompt is gone", () => {
  // Listed newest-first, the order `gh api repos/<repo>/issues` returns, so the pick cannot just
  // take the array's first row.
  const ledger = ledgerWith([row(5), row(2)]);
  // The older one first; it is not mirrored and not blocked, so it is picked.
  const first = nextIssuePrompt(ledger, new Set(), [], NOW);
  assert.equal(first?.issue, 2);
  // While its prompt sits in the director queue, nothing else is offered.
  assert.equal(nextIssuePrompt(ledger, new Set(), ["dir prompt", "GitHub issue #2 on o/r …"], NOW), null);
  // Once the prompt is gone and the first is mirrored, the second is offered.
  assert.equal(nextIssuePrompt({ ...ledger, open: [row(5), row(2, { mirrored: true })] }, new Set([2]), [], NOW)?.issue, 5);
});

test("a queued issue is not re-offered within 24 h, then is offered again; a declined issue waits for its updatedAt; a fixed issue is never offered", () => {
  const base = ledgerWith([row(7)]);
  // Queued 2 h ago: held.
  assert.equal(nextIssuePrompt({ ...base, queued: { "7": { at: NOW - 2 * HOUR, updatedAt: "t" } } }, new Set(), [], NOW), null);
  // Queued 25 h ago: offered again (its prompt is gone).
  const again = nextIssuePrompt({ ...base, queued: { "7": { at: NOW - 25 * HOUR, updatedAt: "t" } } }, new Set(), [], NOW);
  assert.equal(again?.issue, 7);
  // Declined at the current updatedAt: held until GitHub's copy changes.
  assert.equal(nextIssuePrompt({ ...base, declined: { "7": { at: NOW, updatedAt: "2026-11-20T00:00:00Z", reason: "dup" } } }, new Set(), [], NOW), null);
  // Declined at an older updatedAt: a GitHub edit changed it, so it is offered again.
  const edited = nextIssuePrompt({ ...base, declined: { "7": { at: NOW, updatedAt: "2026-11-19T00:00:00Z", reason: "dup" } } }, new Set(), [], NOW);
  assert.equal(edited?.issue, 7);
  // Reported fixed: never offered.
  assert.equal(nextIssuePrompt({ ...base, fixedIn: { "7": { sha: "aaaa", at: NOW } } }, new Set(), [], NOW), null);
});

test("isDeclinedHold is the queue's only decline gate: a decline stamped with a foreign updatedAt never holds", () => {
  // The queue and the status fold share one gate (github-issues-state.ts `isDeclinedHold`), so the
  // banner and the prompt cannot disagree about a declined issue. The comparison is exact string
  // equality, so a decline whose recorded `updatedAt` matches nothing GitHub carries — a
  // hand-edited or foreign-generation ledger — fails open and the issue is offered again.
  const base = ledgerWith([row(7)]);
  assert.equal(
    nextIssuePrompt({ ...base, declined: { "7": { at: NOW, updatedAt: "2026-11-20T00:00:00Z", reason: "dup" } } }, new Set(), [], NOW),
    null,
  );
  assert.equal(
    nextIssuePrompt({ ...base, declined: { "7": { at: NOW, updatedAt: "not a timestamp", reason: "dup" } } }, new Set(), [], NOW)?.issue,
    7,
  );
  // A decline recorded for another issue holds nothing here.
  assert.equal(
    nextIssuePrompt({ ...base, declined: { "8": { at: NOW, updatedAt: "2026-11-20T00:00:00Z", reason: "dup" } } }, new Set(), [], NOW)?.issue,
    7,
  );
});

test("a mirrored issue whose baseline moved is offered again past the mirror skip, and its prompt names the edit", () => {
  // row()'s default updatedAt is 2026-11-20T00:00:00Z; the baseline records it and GitHub's copy
  // has since moved — an edit or a comment, which GitHub bumps `updated_at` for alike.
  const T1 = "2026-11-20T00:00:00Z";
  const T2 = "2026-11-21T06:00:00Z";
  const moved = ledgerWith([row(9, { mirrored: true, updatedAt: T2 })], {
    mirrored: { "9": { updatedAt: T1, at: NOW - HOUR } },
  });
  const picked = nextIssuePrompt(moved, new Set([9]), [], NOW);
  assert.equal(picked?.issue, 9, "the changed-mirrored issue is offered past the mirror skip");
  assert.ok(
    picked!.text.includes(`its backlog entry mirrors it, but the issue was edited or commented on afterwards (${T2})`),
    "the preamble names the edit/comment",
  );
  // An unchanged mirrored issue is still skipped.
  const quiet = ledgerWith([row(9, { mirrored: true })], {
    mirrored: { "9": { updatedAt: T1, at: NOW - HOUR } },
  });
  assert.equal(nextIssuePrompt(quiet, new Set([9]), [], NOW), null);
  // The existing gates still settle the re-offer: the queued hold, a decline at the current
  // updatedAt, and a director-reported fix each keep the queue silent.
  assert.equal(
    nextIssuePrompt({ ...moved, queued: { "9": { at: NOW - HOUR, updatedAt: T2 } } }, new Set([9]), [], NOW),
    null,
    "the 24 h hold still applies to the re-offer",
  );
  assert.equal(
    nextIssuePrompt({ ...moved, declined: { "9": { at: NOW, updatedAt: T2, reason: "dup" } } }, new Set([9]), [], NOW),
    null,
  );
  assert.equal(
    nextIssuePrompt({ ...moved, fixedIn: { "9": { sha: "aaaa", at: NOW } } }, new Set([9]), [], NOW),
    null,
    "a fixedIn record still settles it permanently",
  );
});

test("an unsettled run's shortened hold re-offers the issue next interval, and a broken value falls back to 24 h", () => {
  const base = ledgerWith([row(7)]);
  // The hold a director run leaves behind when it never settled the issue: one scan interval.
  // Queued 2 h ago under that hold: offered again, not held to the day.
  const retry = nextIssuePrompt(
    { ...base, queued: { "7": { at: NOW - 2 * HOUR, updatedAt: "t", recheckAfterMs: HOUR } } },
    new Set(),
    [],
    NOW,
  );
  assert.equal(retry?.issue, 7);
  // The same record 5 minutes old is still held: the shortened span is a span, not a free pass.
  assert.equal(
    nextIssuePrompt({ ...base, queued: { "7": { at: NOW - 5 * 60 * 1000, updatedAt: "t", recheckAfterMs: HOUR } } }, new Set(), [], NOW),
    null,
  );
  // A hand-edited record whose span is not a usable number keeps the full 24 h rather than
  // offering the issue on every poll.
  for (const bad of [-1, Number.NaN, "3600000"] as unknown as number[]) {
    assert.equal(
      nextIssuePrompt({ ...base, queued: { "7": { at: NOW - 2 * HOUR, updatedAt: "t", recheckAfterMs: bad } } }, new Set(), [], NOW),
      null,
      `a ${JSON.stringify(bad)} span must not shorten the hold`,
    );
  }
});

test("an untrusted issue's text is never offered", () => {
  const ledger = ledgerWith([row(9, { trusted: false })]);
  assert.equal(nextIssuePrompt(ledger, new Set(), [], NOW), null);
});

test("a reopened issue an closed entry mirrors is treated as unmirrored and re-offered", () => {
  const closedAt = NOW;
  const reopened = ledgerWith([row(10, { updatedAt: "2026-11-22T00:00:00Z" })], {
    closed: { "10": { at: closedAt, shas: ["abc1234"] } },
  });
  // It is in the mirror set (an old entry), but it was reopened after tumwater closed it, so the
  // queue treats it as unmirrored and offers it, with the reopened note in its preamble.
  const picked = nextIssuePrompt(reopened, new Set([10]), [], NOW);
  assert.equal(picked?.issue, 10);
  assert.ok(picked!.text.startsWith("GitHub issue #10 on o/r is open and no backlog entry mirrors it; it was reopened after tumwater closed it citing abc1234."), picked!.text);
});

test("the composed prompt keeps the preamble and the full ask under the prompt cap for a very long body", () => {
  const ledger = ledgerWith([row(11, { bodyExcerpt: "x".repeat(20_000) })]);
  const picked = nextIssuePrompt(ledger, new Set(), [], NOW);
  assert.ok(picked);
  assert.ok(picked.text.length <= DIRECTOR_PROMPT_MAX_CHARS, `prompt is ${picked.text.length} chars`);
  assert.ok(picked.text.startsWith("GitHub issue #11 on o/r is open and no backlog entry mirrors it."), "preamble kept");
  assert.ok(picked.text.endsWith("Never close or comment on the issue: tumwater closes it when the fix reaches GitHub."), "full ask kept");
});

/** A temp project whose checkout is a git repo with a GitHub remote and a committed backlog. */
function githubRepo(): { dir: string; config: TumwaterConfig; cleanup: () => void } {
  const dir = tmpdir("gh-queue-");
  const git = gitRunner(dir);
  git("init", "-q", "-b", "main");
  git("remote", "add", "origin", "https://github.com/o/r.git");
  fs.writeFileSync(path.join(dir, "BUGS.md"), "## Open\n\n");
  git("add", "-A");
  git("commit", "-q", "--allow-empty", "-m", "init");
  return {
    dir,
    config: loadConfig(dir),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

function issue(n: number): Record<string, unknown> {
  return {
    number: n,
    title: `Issue ${n}`,
    html_url: `https://github.com/o/r/issues/${n}`,
    body: "",
    updated_at: "2026-11-20T00:00:00Z",
    author_association: "OWNER",
    user: { login: "maintainer" },
    labels: [],
  };
}

test("queueOneIssue scans once, then queues one issue and records it; the next attempt queues nothing", async () => {
  const repo = githubRepo();
  try {
    // GitHub lists the newer issue first, so the ledger's open list is newest-first here too.
    const gh = fakeGh({ issues: [[issue(2), issue(1)]] });
    await scanGithubIssues(repo.dir, repo.config, gh.probe, NOW);
    // Two trusted unmirrored issues; the queue picks the older (#1, the lower number) only.
    const first = await queueOneIssue(repo.dir, repo.config, NOW);
    assert.equal(first?.issue, 1);
    const events = readEvents(repo.dir).filter((e) => e.type === "github_issue_queued");
    assert.equal(events.length, 1);
    assert.equal(events[0]?.issue, 1);
    const ledger = readGithubIssues(repo.dir)!;
    assert.deepEqual(ledger.queued, { "1": { at: NOW, updatedAt: "2026-11-20T00:00:00Z" } });
    // Its prompt still sits in the director queue, so nothing else queues now.
    assert.equal(await queueOneIssue(repo.dir, repo.config, NOW + HOUR), null);
    assert.equal(readEvents(repo.dir).filter((e) => e.type === "github_issue_queued").length, 1);
  } finally {
    repo.cleanup();
  }
});

test("queueOneIssue wakes the director so the mirror prompt runs at the first eligible poll", async () => {
  const repo = githubRepo();
  try {
    // A director state file with a clock parked in the future: with no team running, the
    // wake's offline arm rewrites it (clearBackoff), and the marker is what a live team
    // consumes within one poll.
    saveRunnerState(
      repo.dir,
      { ...freshRunnerState(DIRECTOR_ROLE), backoffSeconds: 600, nextRunAt: Date.now() + 3_600_000 },
    );
    const gh = fakeGh({ issues: [[issue(1)]] });
    await scanGithubIssues(repo.dir, repo.config, gh.probe, NOW);
    const picked = await queueOneIssue(repo.dir, repo.config, NOW);
    assert.equal(picked?.issue, 1);
    // The wake marker is on disk, naming the director...
    const marker = readJsonFile<{ roles: string[] }>(wakeRequestPath(repo.dir));
    assert.deepEqual(marker?.roles, [DIRECTOR_ROLE]);
    // ...and offline, the director's state file carries the cleared clock.
    const s = loadRunnerState(repo.dir, DIRECTOR_ROLE);
    assert.equal(s.backoffSeconds, 0, "backoff cleared");
    assert.ok(s.wokenAt !== undefined && s.wokenAt <= Date.now() + 1, "wokenAt stamped at the wake");
    assert.ok(s.nextRunAt <= Date.now() + 1, "nextRunAt pulled to now");
  } finally {
    repo.cleanup();
  }
});

/** How many `git config` a logging-git log names (githubTarget reads both keys with one spawn). */
function configReads(logFile: string): number {
  return readCapture(logFile)
    .split("\n")
    .filter((line) => line.includes("config") && (line.includes("--get") || line.includes("--get-regexp"))).length;
}

test("the queue's GitHub target is resolved once per throttle window: a repeat call in the window spawns no git config, and a later call re-reads it", async () => {
  const repo = githubRepo();
  resetGithubTargetCache();
  const logFile = path.join(tmpdir("gh-target-log-"), "git.log");
  const restore = loggingGit(logFile);
  try {
    const first = await queueOneIssue(repo.dir, repo.config, NOW);
    assert.equal(first, null, "an empty ledger queues nothing");
    const readsAfterFirst = configReads(logFile);
    assert.ok(readsAfterFirst > 0, "the first queue step reads the target from git config");

    // A later poll inside the window: same answer, no new git config spawns.
    const second = await queueOneIssue(repo.dir, repo.config, NOW + 30_000);
    assert.equal(second, null);
    assert.equal(configReads(logFile), readsAfterFirst, "a poll inside the window spawns no git config");

    // Past the window the target is re-read from git.
    await queueOneIssue(repo.dir, repo.config, NOW + 61_000);
    assert.ok(configReads(logFile) > readsAfterFirst, "past the window the target is re-read");
  } finally {
    restore();
    resetGithubTargetCache();
    repo.cleanup();
  }
});

test("the queue's cached target is handed out as a copy, so mutating a poll's answer cannot poison the next", async () => {
  const repo = githubRepo();
  resetGithubTargetCache();
  try {
    const { githubTargetForPoll } = await import("../src/github/issue-scan.js");
    const first = await githubTargetForPoll(repo.dir, repo.config, NOW);
    assert.deepEqual(first, { repo: "o/r", branch: "main" });
    first!.repo = "someone-else/repo";
    first!.branch = "feature";
    assert.deepEqual(
      await githubTargetForPoll(repo.dir, repo.config, NOW + 1_000),
      { repo: "o/r", branch: "main" },
      "the cached answer is untouched by the caller's edit",
    );
  } finally {
    resetGithubTargetCache();
    repo.cleanup();
  }
});

test("the queue's fixedIn skip and the summary's fold read one gate", () => {
  // isFixedHold is the single gate: both the queue and the fold use it.
  const base = ledgerWith([row(7)]);
  const withFixed = { ...base, fixedIn: { "7": { sha: "aaaa", at: NOW } } };
  assert.equal(nextIssuePrompt(withFixed, new Set(), [], NOW), null);
  // The summary's fold reads the same gate: the fixed issue is settled, not waiting.
  assert.equal(githubIssuesSummary(withFixed, "tumwater").unmirrored, 0);
  // Without the record the issue is offered and counted.
  assert.equal(nextIssuePrompt(base, new Set(), [], NOW)?.issue, 7);
  assert.equal(githubIssuesSummary(base, "tumwater").unmirrored, 1);
});
