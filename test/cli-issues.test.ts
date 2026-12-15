import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { initProject } from "../src/init/init.js";
import { githubIssuesPath } from "../src/paths.js";
import { makeRepo, sh } from "./fixtures/repo-fixtures.js";
import { cli, cliWithEnv } from "./helpers/cli-harness.js";
import { helpTopic } from "../src/cli/cli-help.js";
import { oneLine } from "./helpers/oracles.js";
import { assertFieldListDrift } from "./helpers/field-list-drift.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";
import { writeScript } from "./fakes/fake-commands.js";
import { teamWorkspaceMessage } from "../src/gates/readiness-gates.js";
import { teamWorkspace } from "./fixtures/repo-fixtures.js";

// The `issues` command: the GitHub-issues mirror read from its ledger file alone, via the CLI —
// an initialized repo, child-process runs, output assertions. Every ledger here is written with
// writeFileDeep at the path src/github/github-issues-state.ts reads, so no test shells out to
// `gh` or calls the scan (plans/github-issues.md invariant 2).

interface IssueRowFixture {
  number: number;
  title: string;
  url?: string;
  author?: string;
  trusted?: boolean;
  mirrored?: boolean;
  labels?: string[];
  updatedAt?: string;
  authorAssociation?: string;
  bodyExcerpt?: string;
  closedAt?: number;
}

function issueRow(n: number, title: string, extra: Partial<IssueRowFixture> = {}): IssueRowFixture {
  return {
    number: n,
    title,
    url: `https://github.com/znation/proj/issues/${n}`,
    author: "outsider",
    trusted: false,
    mirrored: false,
    labels: [],
    updatedAt: new Date(Date.UTC(2026, 10, 10, 12, 0, 0)).toISOString(),
    ...extra,
  };
}

function writeLedger(repo: string, ledger: unknown): void {
  writeFileDeep(githubIssuesPath(repo), JSON.stringify(ledger));
}

const REPO_LEDGER = {
  repo: "znation/proj",
  branch: "main",
  checkedAt: Date.parse("2026-11-20T12:00:00.000Z"),
  gh: "ok",
  open: [
    issueRow(7, "Reclaim leaves a stale lock", {
      trusted: true,
      mirrored: true,
      author: "zach",
      authorAssociation: "OWNER",
      labels: ["bug"],
      updatedAt: new Date(Date.UTC(2026, 10, 18, 8, 0, 0)).toISOString(),
    }),
    issueRow(3, "Report totals drift", { updatedAt: new Date(Date.UTC(2026, 10, 1, 8, 0, 0)).toISOString() }),
    issueRow(12, "A quiet request", { mirrored: true }),
  ],
};

/** The ledger the `--lost` tests share: open #7, closedRows #9, and upstreamClosed #8 and #10 —
 * one issue in each state plus a second loss, so a filter's subset and the header's three counts
 * can never be confused with each other. `seenAt` stamps the closed row's update and each lost
 * row's update and `closedAt`. */
function lostLedger(seenAt: number): Record<string, unknown> {
  return {
    ...REPO_LEDGER,
    open: [issueRow(7, "Reclaim leaves a stale lock")],
    closedRows: [issueRow(9, "A closed request", { updatedAt: new Date(seenAt).toISOString() })],
    closed: { "9": { at: seenAt, shas: ["abc1234"] } },
    upstreamClosed: [
      issueRow(8, "A lost request", { updatedAt: new Date(seenAt).toISOString(), closedAt: seenAt }),
      issueRow(10, "Another lost request", { updatedAt: new Date(seenAt).toISOString(), closedAt: seenAt }),
    ],
  };
}

async function issuesRepo(name: string): Promise<string> {
  const repo = makeRepo();
  await initProject(repo, name);
  return repo;
}

test("issues prints the not-read line and exits 0 with no ledger file", async () => {
  const repo = await issuesRepo("issues empty test");
  const r = await cli(repo, "issues");
  assert.equal(r.code, 0);
  assert.equal(r.stdout.trim(), "the GitHub issues mirror has not been read yet");
  assert.ok(!fs.existsSync(githubIssuesPath(repo)), "the read never writes the ledger");
});

test("issues --json with no ledger names read:false and the resolved target, not an error", async () => {
  const repo = await issuesRepo("issues empty json test");
  const r = await cli(repo, "issues", "--json");
  assert.equal(r.code, 0);
  const doc = JSON.parse(r.stdout) as { read: boolean; repo: string | null; branch: string | null };
  assert.equal(doc.read, false);
  // A makeRepo'd project pushes to no GitHub remote, so the mirror has no target to name.
  assert.equal(doc.repo, null);
  assert.equal(doc.branch, null);
  assert.ok(!("issues" in doc), "no issues key when nothing was read");
});

test("issues lists three open issues under a header naming repo and 3 open, numbered ascending", async () => {
  const repo = await issuesRepo("issues list test");
  writeLedger(repo, REPO_LEDGER);
  const r = await cli(repo, "issues");
  assert.equal(r.code, 0);
  const lines = r.stdout.trimEnd().split("\n");
  assert.equal(lines.length, 4, "header plus one line per row");
  assert.match(
    lines[0]!,
    /^github issues — znation\/proj \(main\): 3 open, checked \d+[smhd] ago$/,
    "the header names the repo, branch, open count and scan age",
  );
  // Ascending by issue number, so position 1 is the lowest number, not the ledger's order.
  assert.match(lines[1]!, /^1\. #3 — Report totals drift — untrusted, not mirrored, updated \d+[smhd] ago$/);
  assert.match(lines[2]!, /^2\. #7 — Reclaim leaves a stale lock — trusted, mirrored, updated \d+[smhd] ago$/);
  assert.match(lines[3]!, /^3\. #12 — A quiet request — untrusted, mirrored, updated \d+[smhd] ago$/);
});

test("issues --json serves the ledger's facts with each row's position", async () => {
  const repo = await issuesRepo("issues json test");
  writeLedger(repo, REPO_LEDGER);
  const r = await cli(repo, "issues", "--json");
  assert.equal(r.code, 0);
  const doc = JSON.parse(r.stdout) as {
    read: boolean;
    repo: string;
    branch: string;
    checkedAt: number;
    gh: string;
    issues: { position: number; number: number; trusted: boolean; mirrored: boolean }[];
  };
  assert.equal(doc.read, true);
  assert.equal(doc.repo, "znation/proj");
  assert.equal(doc.branch, "main");
  assert.equal(doc.checkedAt, REPO_LEDGER.checkedAt);
  assert.equal(doc.gh, "ok");
  assert.ok(!("reason" in doc), "an ok gh probe names no reason");
  assert.deepEqual(
    doc.issues.map((i) => [i.position, i.number, i.trusted, i.mirrored]),
    [
      [1, 3, false, false],
      [2, 7, true, true],
      [3, 12, false, true],
    ],
  );
});

test("issues --show <n> prints the issue the list numbered n, unsquashed, with the body excerpt", async () => {
  const repo = await issuesRepo("issues show test");
  const long = `Reclaim leaves a stale lock across ${"x".repeat(100)} worktrees`;
  writeLedger(repo, {
    ...REPO_LEDGER,
    open: [
      issueRow(7, long, {
        trusted: true,
        mirrored: true,
        author: "zach",
        authorAssociation: "OWNER",
        labels: ["bug", "gated"],
        bodyExcerpt: "the lock file survives\nand the next run refuses",
      }),
    ],
  });
  const list = await cli(repo, "issues");
  assert.ok(!list.stdout.includes(long), "the list squashes the long title");
  const before = fs.readFileSync(githubIssuesPath(repo), "utf8");
  const r = await cli(repo, "issues", "--show", "1");
  assert.equal(r.code, 0);
  assert.ok(r.stdout.includes(`issue 1: #7 — ${long}`), "detail prints the whole title");
  assert.ok(r.stdout.includes("url: https://github.com/znation/proj/issues/7"));
  assert.ok(r.stdout.includes("author: zach (OWNER)"));
  assert.ok(r.stdout.includes("labels: bug, gated"));
  assert.ok(r.stdout.includes("updated: 2026-11-10T12:00:00.000Z"), "the ISO update time prints");
  assert.ok(r.stdout.includes("body excerpt:"), "a trusted issue's excerpt prints");
  assert.ok(r.stdout.includes("the lock file survives"));
  assert.ok(!r.stdout.includes("declined"), "a plain open issue names no state it lacks");
  assert.ok(!r.stdout.includes("queued"));
  assert.ok(!r.stdout.includes("closed"));
  assert.equal(fs.readFileSync(githubIssuesPath(repo), "utf8"), before, "the ledger is byte-unchanged");
});

test("issues --show <n> names every state the ledger holds for that issue", async () => {
  const repo = await issuesRepo("issues show state test");
  writeLedger(repo, {
    ...REPO_LEDGER,
    open: [issueRow(7, "Reclaim leaves a stale lock", { trusted: true })],
    queued: { "7": { at: Date.parse("2026-11-19T12:00:00.000Z"), updatedAt: "2026-11-18T08:00:00.000Z" } },
    closed: { "7": { at: Date.parse("2026-11-01T12:00:00.000Z"), shas: ["abc1234"] } },
    waitingPush: { "7": ["def5678", "aaa1111"] },
    retiredOnly: [7],
  });
  const r = await cli(repo, "issues", "--show", "1");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /closed \d+[smhd] ago: abc1234/);
  assert.match(r.stdout, /waiting for a push of def5678, aaa1111/);
  assert.match(r.stdout, /queued \d+[smhd] ago/);
  assert.ok(r.stdout.includes("every mirroring entry is retired"));
  const declined = await issuesRepo("issues show declined test");
  writeLedger(declined, {
    ...REPO_LEDGER,
    open: [issueRow(9, "Out of scope", { trusted: true })],
    declined: { "9": { at: Date.parse("2026-11-19T12:00:00.000Z"), updatedAt: "2026-11-18T08:00:00.000Z", reason: "already covered by INV-T5" } },
  });
  const d = await cli(declined, "issues", "--show", "1");
  assert.match(d.stdout, /declined \d+[smhd] ago: already covered by INV-T5/);
});

test("issues --show <n> --json serves the positioned row", async () => {
  const repo = await issuesRepo("issues show json test");
  writeLedger(repo, REPO_LEDGER);
  const r = await cli(repo, "issues", "--show", "2", "--json");
  assert.equal(r.code, 0);
  const row = JSON.parse(r.stdout) as { position: number; number: number; title: string };
  assert.equal(row.position, 2);
  assert.equal(row.number, 7);
  assert.ok(!r.stdout.includes("issue 2:"), "--json prints no header text");
});

test("issues --show <n> past the end fails with the quarantine detail's wording", async () => {
  const repo = await issuesRepo("issues show range test");
  writeLedger(repo, REPO_LEDGER);
  const before = fs.readFileSync(githubIssuesPath(repo), "utf8");
  const r = await cli(repo, "issues", "--show", "4");
  assert.equal(r.code, 1);
  assert.ok(r.stderr.includes("no GitHub issue at position 4 (github issues mirror holds 3 issues) — valid: 1-3"), r.stderr);
  assert.equal(fs.readFileSync(githubIssuesPath(repo), "utf8"), before, "the ledger is byte-unchanged");
  const empty = await issuesRepo("issues show empty test");
  const e = await cli(empty, "issues", "--show", "1");
  assert.equal(e.code, 1, "no ledger degrades to an empty mirror, so position 1 is past the end");
  assert.ok(e.stderr.includes("no GitHub issue at position 1 (github issues mirror holds 0 issues)"), e.stderr);
  assert.ok(!e.stderr.includes("valid: 1-"), "an empty mirror names no range");
});

test("issues --show refuses --grep and a missing, zero or non-integer position", async () => {
  const repo = await issuesRepo("issues show flag test");
  writeLedger(repo, REPO_LEDGER);
  let r = await cli(repo, "issues", "--show", "1", "--grep", "drift");
  assert.equal(r.code, 1);
  assert.ok(r.stderr.includes("--grep"), "the refusal names --grep");
  r = await cli(repo, "issues", "--show");
  assert.equal(r.code, 1);
  assert.ok(r.stderr.includes("--show needs a position number (e.g. `--show 2`)"), "the shared position parse wording");
  r = await cli(repo, "issues", "--show", "0");
  assert.equal(r.code, 1);
  assert.ok(r.stderr.includes("positive integer"), r.stderr);
  r = await cli(repo, "issues", "--show", "abc");
  assert.equal(r.code, 1);
  assert.ok(r.stderr.includes("positive integer"), r.stderr);
});

test("issues --grep keeps whole-list positions so --show addresses the same issue", async () => {
  const repo = await issuesRepo("issues grep test");
  writeLedger(repo, REPO_LEDGER);
  const r = await cli(repo, "issues", "--grep", "DRIFT");
  assert.equal(r.code, 0);
  const lines = r.stdout.trimEnd().split("\n");
  assert.equal(lines.length, 2, "header plus the one kept row");
  assert.match(lines[1]!, /^1\. #3 — Report totals drift/, "a title match keeps its whole-list number");
  const byNumber = await cli(repo, "issues", "--grep", "12");
  const numLines = byNumber.stdout.trimEnd().split("\n");
  assert.match(
    numLines[1]!,
    /^3\. #12 — A quiet request — untrusted, mirrored, updated \d+d ago$/,
    "a numeric pattern matches the number and keeps its whole-list position; the age is a day span, since it reads off the real clock",
  );
  const none = await cli(repo, "issues", "--grep", "nothing-here");
  assert.equal(none.code, 0);
  assert.equal(none.stdout.trim(), 'no GitHub issues match "nothing-here"');
});

test("issues --grep with no value fails with the shared missing-value wording", async () => {
  const repo = await issuesRepo("issues grep novalue test");
  writeLedger(repo, REPO_LEDGER);
  const r = await cli(repo, "issues", "--grep");
  assert.equal(r.code, 1);
  assert.ok(r.stderr.includes("issues --grep needs text (usage: tumwater issues --grep <text>)"), r.stderr);
});

test("issues lists a mirror whose gh probe was not ok and names that state", async () => {
  const repo = await issuesRepo("issues gh state test");
  writeLedger(repo, { ...REPO_LEDGER, gh: "unauthenticated", reason: "gh is not logged in — run gh auth login" });
  const r = await cli(repo, "issues");
  assert.equal(r.code, 0);
  const lines = r.stdout.trimEnd().split("\n");
  assert.equal(lines[1], "gh unauthenticated: gh is not logged in — run gh auth login");
  assert.equal(lines.length, 5, "header + state line + three rows: the state line costs no row");
  const missing = await cli(repo, "issues", "--json");
  const doc = JSON.parse(missing.stdout) as { gh: string; reason: string };
  assert.equal(doc.gh, "unauthenticated");
  assert.equal(doc.reason, "gh is not logged in — run gh auth login");
});

// The issues topic's two --json brace lists — the read document's
// `{ read, repo, branch, checkedAt, gh, reason (reason only when the gh probe was not ok),
// issues: [...] }` and the never-read mirror's `{ read: false, repo, branch }` — are the
// contract a script reads when it takes the mirror as data. The payload values stay pinned by
// the file's whole-document deepEquals, but nothing tied the lists to the emitted keys: a
// top-level key added to any of the three forms without its list growing ships silent on the
// help side — the drift class the family's landed checks stop. All three forms measure through
// cli() on the file's existing seeds, in stanza order.

/** One parsed brace list: `keys` in list order with the annotation groups stripped, and
 * `conditional` naming the keys the (...) groups carry (issues' conditional reason). */
interface IssuesHelpList {
  keys: string[];
  conditional: string[];
}

/** Reduce one brace-list item to its leading identifier: the text before the first `:`, quote
 * or whitespace, so `read: false` and `issues: [...]` yield bare names. */
function issuesItemKey(item: string): string {
  return item.trim().split(/[\s:"]/)[0]!;
}

/** Parse one brace list's content: (...) annotation groups are stripped while the key each
 * names rides `conditional`; the remainder splits on commas and every item reduces to its
 * leading identifier. */
function parseIssuesHelpList(content: string): IssuesHelpList {
  const conditional: string[] = [];
  const bare = content.replace(/\(([^)]*)\)/g, (_all: string, group: string) => {
    const named = issuesItemKey(group);
    if (named.length > 0) conditional.push(named);
    return " ";
  });
  const keys = bare.split(",").map(issuesItemKey).filter((key) => key.length > 0);
  return { keys, conditional };
}

/** The issues topic's brace lists in help order, loud on a count other than two — a stanza
 * rewording that breaks the extraction fails here, never passing silently. */
function issuesHelpFieldLists(topic: string): [IssuesHelpList, IssuesHelpList] {
  const lists = [...topic.matchAll(/\{([^{}]*)\}/g)].map((match) => parseIssuesHelpList(match[1]!));
  assert.ok(
    lists.length === 2,
    `the issues topic carries ${lists.length} brace lists, expected exactly two`,
  );
  return [lists[0]!, lists[1]!];
}

/** The issues check's drift message, naming the payload whose keys moved. */
function assertIssuesFields(helpFields: string[], codeFields: string[], surface: string): void {
  assertFieldListDrift(
    `issues help's ${surface}`,
    "the measured payload's keys",
    helpFields,
    codeFields,
  );
}

test("issues help's two --json brace lists deepEqual the measured payloads' keys", async () => {
  const topic = helpTopic("issues");
  assert.ok(topic, "the issues help topic is missing");
  const [readList, neverReadList] = issuesHelpFieldLists(oneLine(topic!));

  // The gh-ok read document: the list test's fixture — the annotation-stripped base names it.
  const okRepo = await issuesRepo("issues keys-only ok test");
  writeLedger(okRepo, REPO_LEDGER);
  const ok = await cli(okRepo, "issues", "--json");
  assert.equal(ok.code, 0, ok.stderr);
  const okBase = readList.keys.filter((key) => !readList.conditional.includes(key));
  assertIssuesFields(okBase, Object.keys(JSON.parse(ok.stdout)), "gh-ok payload");

  // The gh-not-ok read document: reason rides between gh and issues, the annotation-extended
  // list deepEquals its keys in insertion order.
  const notOkRepo = await issuesRepo("issues keys-only not-ok test");
  writeLedger(notOkRepo, {
    ...REPO_LEDGER,
    gh: "unauthenticated",
    reason: "gh is not logged in — run gh auth login",
  });
  const notOk = await cli(notOkRepo, "issues", "--json");
  assert.equal(notOk.code, 0, notOk.stderr);
  assertIssuesFields(readList.keys, Object.keys(JSON.parse(notOk.stdout)), "gh-not-ok payload");

  // The never-read mirror: no ledger file — the second list against the read:false document.
  const emptyRepo = await issuesRepo("issues keys-only empty test");
  const empty = await cli(emptyRepo, "issues", "--json");
  assert.equal(empty.code, 0, empty.stderr);
  assertIssuesFields(neverReadList.keys, Object.keys(JSON.parse(empty.stdout)), "never-read payload");
});

test("issues reads the ledger with gh nowhere on PATH — the same list, no scan", async () => {
  const repo = await issuesRepo("issues no gh test");
  writeLedger(repo, REPO_LEDGER);
  const withGh = await cli(repo, "issues");
  assert.equal(withGh.code, 0);
  // A fake gh that would record a scan; with PATH emptied of every directory the real gh could
  // be on, the command must still print the ledger untouched.
  const bin = path.join(repo, ".tumwater", "fake-bin");
  fs.mkdirSync(bin, { recursive: true });
  const calls = path.join(repo, ".tumwater", "gh-calls.log");
  writeScript(path.join(bin, "gh"), `echo "$@" >> '${calls}'`);
  const r = await cliWithEnv(repo, { PATH: bin }, ["issues"]);
  assert.equal(r.code, 0);
  assert.equal(r.stdout, withGh.stdout, "no gh on PATH changes nothing in the output");
  assert.ok(!fs.existsSync(calls), "the read never invoked gh");
});

test("issues lists the issues tumwater closed after the open ones, under a header counting them", async () => {
  // A ledger whose closedRows holds #9 while #7 and #8 are open: the closed issue is listed last
  // however low its number, its age segment reads `closed <ago>`, and the header names the closed
  // count between the open count and the scan age.
  const repo = await issuesRepo("issues closed rows test");
  const closedAt = Date.parse("2026-11-10T12:00:00.000Z");
  writeLedger(repo, {
    ...REPO_LEDGER,
    open: [issueRow(7, "Reclaim leaves a stale lock"), issueRow(8, "A newer request")],
    closedRows: [issueRow(9, "A closed request", { updatedAt: new Date(closedAt).toISOString() })],
    closed: { "9": { at: closedAt, shas: ["abc1234"] } },
  });
  const r = await cli(repo, "issues");
  assert.equal(r.code, 0, r.stderr);
  const lines = r.stdout.trimEnd().split("\n");
  assert.equal(lines.length, 4, "header plus three rows");
  assert.match(lines[0]!, /^github issues — znation\/proj \(main\): 2 open, 1 closed by tumwater, checked \d+[smhd] ago$/);
  assert.match(lines[1]!, /^1\. #7 — Reclaim leaves a stale lock — untrusted, not mirrored, updated \d+[smhd] ago$/);
  assert.match(lines[2]!, /^2\. #8 — A newer request — untrusted, not mirrored, updated \d+[smhd] ago$/);
  assert.match(lines[3]!, /^3\. #9 — A closed request — untrusted, not mirrored, closed \d+[smhd] ago$/, "the closed row is listed last and reads as closed");

  const shown = await cli(repo, "issues", "--show", "3");
  assert.equal(shown.code, 0, shown.stderr);
  assert.ok(shown.stdout.includes("issue 3: #9 — A closed request"), shown.stdout);
  assert.match(shown.stdout, /closed \d+[smhd] ago: abc1234/, "the detail names the close instant and its sha");

  const json = await cli(repo, "issues", "--json");
  assert.equal(json.code, 0, json.stderr);
  const doc = JSON.parse(json.stdout) as { issues: { position: number; number: number; wasClosed?: boolean }[] };
  assert.deepEqual(
    doc.issues.map((i) => [i.position, i.number, i.wasClosed === true]),
    [
      [1, 7, false],
      [2, 8, false],
      [3, 9, true],
    ],
    "--json serves the closed row flagged, past the open ones",
  );

  const grep = await cli(repo, "issues", "--grep", "9");
  assert.equal(grep.code, 0, grep.stderr);
  const grepLines = grep.stdout.trimEnd().split("\n");
  assert.equal(grepLines.length, 2, "header plus the one kept row");
  assert.match(grepLines[1]!, /^3\. #9 — A closed request/, "the kept row keeps its whole-list position");
  assert.match(
    grepLines[0]!,
    /^github issues — znation\/proj \(main\): 2 open, 1 closed by tumwater, checked \d+[smhd] ago$/,
    "a filtered frame restates the ledger's own counts, not its kept rows",
  );
  const none = await cli(repo, "issues", "--grep", "nothing-here");
  assert.equal(none.stdout.trim(), 'no GitHub issues match "nothing-here"');

  // The list holds closed rows too, so a position past its end counts them without calling them
  // open: the refusal says what the list holds, not what GitHub holds.
  const past = await cli(repo, "issues", "--show", "4");
  assert.equal(past.code, 1, past.stdout);
  assert.ok(
    past.stderr.includes("no GitHub issue at position 4 (github issues mirror holds 3 issues) — valid: 1-3"),
    past.stderr,
  );
});

test("issues reads a ledger with no closedRows key, and one whose closedRows holds junk", async () => {
  // A ledger written before closed rows existed has no such key at all: its list and header are
  // exactly what they were. A hand-edited closedRows holding non-rows degrades to no closed rows
  // through the same row guard the open list passes, and never fails the read.
  const repo = await issuesRepo("issues no closedRows key test");
  writeLedger(repo, REPO_LEDGER);
  const before = await cli(repo, "issues");
  assert.equal(before.code, 0, before.stderr);
  assert.match(before.stdout, /^github issues — znation\/proj \(main\): 3 open, checked \d+[smhd] ago$/m, "no closed-count segment when none are on record");

  const junk = await issuesRepo("issues junk closedRows test");
  writeLedger(junk, { ...REPO_LEDGER, closedRows: ["not-a-row", null] });
  const r = await cli(junk, "issues");
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout, before.stdout, "junk closed rows cost the read nothing but themselves");
});

test("issues --open and --closed each keep one state, under whole-list positions", async () => {
  // The same ledger the closed-rows test writes: #7 and #8 open, #9 closed. The closed row keeps
  // position 3, which the filtered list keeps; the header keeps naming the ledger's own counts,
  // not the kept rows.
  const repo = await issuesRepo("issues state filter test");
  const closedAt = Date.parse("2026-11-10T12:00:00.000Z");
  writeLedger(repo, {
    ...REPO_LEDGER,
    open: [issueRow(7, "Reclaim leaves a stale lock"), issueRow(8, "A newer request")],
    closedRows: [issueRow(9, "A closed request", { updatedAt: new Date(closedAt).toISOString() })],
    closed: { "9": { at: closedAt, shas: ["abc1234"] } },
  });
  const closed = await cli(repo, "issues", "--closed");
  assert.equal(closed.code, 0, closed.stderr);
  const closedLines = closed.stdout.trimEnd().split("\n");
  assert.equal(closedLines.length, 2, "header plus the one closed row");
  assert.match(
    closedLines[0]!,
    /^github issues — znation\/proj \(main\): 2 open, 1 closed by tumwater, checked \d+[smhd] ago$/,
    "the header names the ledger's counts, not the kept rows",
  );
  assert.match(closedLines[1]!, /^3\. #9 — A closed request — untrusted, not mirrored, closed \d+[smhd] ago$/, "not renumbered to 1");

  const open = await cli(repo, "issues", "--open");
  assert.equal(open.code, 0, open.stderr);
  const openLines = open.stdout.trimEnd().split("\n");
  assert.equal(openLines.length, 3, "header plus the two open rows");
  assert.match(openLines[1]!, /^1\. #7 —/);
  assert.match(openLines[2]!, /^2\. #8 —/);
  assert.ok(!open.stdout.includes("#9"), "no closed row in the open subset");

  // --json narrows to the kept rows and carries no new key.
  const json = await cli(repo, "issues", "--closed", "--json");
  assert.equal(json.code, 0, json.stderr);
  const doc = JSON.parse(json.stdout) as { read: boolean; issues: { position: number; number: number; wasClosed?: boolean }[] };
  assert.equal(doc.read, true);
  assert.deepEqual(
    doc.issues.map((i) => [i.position, i.number, i.wasClosed === true]),
    [[3, 9, true]],
    "the closed subset only, at its whole-list position",
  );

  // A state flag never shifts what --show addresses, and beside --show it is refused — the detail
  // branch's gate takes no flags at all, so it names the state flag and exits 1 either way it is
  // spelled, exactly as it already refuses --grep there.
  const shown = await cli(repo, "issues", "--show", "3");
  assert.equal(shown.code, 0, shown.stderr);
  assert.ok(shown.stdout.includes("issue 3: #9 — A closed request"), shown.stdout);
  for (const flags of [["--closed", "--show", "3"], ["--show", "1", "--closed"]]) {
    const refused = await cli(repo, "issues", ...flags);
    assert.equal(refused.code, 1, refused.stderr);
    assert.ok(refused.stderr.includes('takes no arguments (got "--closed")'), refused.stderr);
  }

  const both = await cli(repo, "issues", "--open", "--closed");
  assert.equal(both.code, 1, both.stdout);
  assert.ok(
    both.stderr.includes("--open and --closed are mutually exclusive: each keeps the issues the other hides"),
    both.stderr,
  );

  // --grep composes with the state filter: the pattern decides what the kept subset matches, so
  // a pattern that only the hidden state satisfies takes the no-match line.
  const hit = await cli(repo, "issues", "--closed", "--grep", "9");
  assert.equal(hit.code, 0, hit.stderr);
  assert.match(hit.stdout, /^3\. #9 — A closed request/m);
  const miss = await cli(repo, "issues", "--closed", "--grep", "7");
  assert.equal(miss.stdout.trim(), 'no GitHub issues match "7"');
  // `--grep --closed` greps for the text, it does not ask for the closed subset — the same rule
  // that keeps `--grep --json` from reading as --json.
  const asText = await cli(repo, "issues", "--grep", "--closed");
  assert.equal(asText.code, 0, asText.stderr);
  assert.equal(asText.stdout.trim(), 'no GitHub issues match "--closed"');
});

test("issues --open/--closed name an empty state in words, and an empty mirror in its header", async () => {
  // Three empties, three answers: a ledger with no closedRows key, a ledger with no open issues,
  // and a ledger with neither list. Only the first two are filter results; the third mirror has
  // nothing on record and keeps its header alone, exactly as the unfiltered read does.
  const noClosed = await issuesRepo("issues closed empty test");
  writeLedger(noClosed, REPO_LEDGER);
  const r = await cli(noClosed, "issues", "--closed");
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout.trim(), "no closed GitHub issues");

  const noOpen = await issuesRepo("issues open empty test");
  writeLedger(noOpen, {
    repo: "znation/proj",
    branch: "main",
    checkedAt: REPO_LEDGER.checkedAt,
    gh: "ok",
    open: [],
    closedRows: [issueRow(9, "A closed request")],
  });
  const o = await cli(noOpen, "issues", "--open");
  assert.equal(o.code, 0, o.stderr);
  assert.equal(o.stdout.trim(), "no open GitHub issues");

  const bare = await issuesRepo("issues both empty test");
  writeLedger(bare, { repo: "znation/proj", branch: "main", checkedAt: REPO_LEDGER.checkedAt, gh: "ok", open: [] });
  for (const flag of ["--open", "--closed"]) {
    const b = await cli(bare, "issues", flag);
    assert.equal(b.code, 0, b.stderr);
    assert.match(
      b.stdout.trim(),
      /^github issues — znation\/proj \(main\): 0 open, checked \d+[smhd] ago$/,
      `${flag} on an empty mirror prints its header line alone, with no closed-count segment`,
    );
  }
});

test("issues refuses an unknown flag naming the command and its valid flags", async () => {
  const repo = await issuesRepo("issues unknown flag test");
  writeLedger(repo, REPO_LEDGER);
  const r = await cli(repo, "issues", "--bogus");
  assert.equal(r.code, 1);
  assert.ok(r.stderr.includes("unknown argument: --bogus (valid flags for tumwater issues:"), r.stderr);
  assert.ok(r.stderr.includes("--json") && r.stderr.includes("--grep"), "the valid-flag list names what it takes");
  const repeat = await cli(repo, "issues", "--open", "--open");
  assert.equal(repeat.code, 1, repeat.stdout);
  assert.ok(repeat.stderr.includes("--open may only be given once"), repeat.stderr);
});

test("issues run from a role worktree refuses the way quarantine does", async () => {
  const { root, slot } = teamWorkspace();
  for (const args of [["issues"], ["issues", "--show", "1"], ["issues", "--json"]]) {
    const r = await cli(slot, ...args);
    assert.equal(r.code, 1, args.join(" "));
    assert.ok(r.stderr.includes(teamWorkspaceMessage(root)), args.join(" "));
  }
});

test("issues drops a malformed row out of a hand-edited ledger instead of failing", async () => {
  // `readJsonFile` only checks "a plain object", so a hand-edited ledger can hold `null`, a
  // string, a half-written row or a row with a non-string label in its `open` list. Every reader
  // indexes the row straight out of that list, so the read boundary (readGithubIssues) drops what
  // is not a declared row: the mirror keeps the issues it can state.
  const repo = await issuesRepo("issues malformed rows test");
  writeLedger(repo, {
    ...REPO_LEDGER,
    open: [
      issueRow(3, "Report totals drift"),
      null,
      "not a row",
      { number: 9, title: "half a row" },
      { ...issueRow(12, "A quiet request"), labels: ["ok", 7] },
    ],
  });
  const r = await cli(repo, "issues");
  assert.equal(r.code, 0, r.stderr);
  const lines = r.stdout.trimEnd().split("\n");
  assert.equal(lines.length, 2, "the header plus only the well-formed row");
  assert.match(lines[0]!, /: 1 open, checked \d+[smhd] ago$/);
  assert.match(lines[1]!, /^1\. #3 — Report totals drift/, "positions count only kept rows");
  const shown = await cli(repo, "issues", "--show", "1");
  assert.equal(shown.code, 0, shown.stderr);
  assert.ok(shown.stdout.includes("#3 — Report totals drift"), shown.stdout);
  const past = await cli(repo, "issues", "--show", "2");
  assert.equal(past.code, 1);
  assert.ok(
    past.stderr.includes("github issues mirror holds 1 issue) — valid: 1-1"),
    past.stderr,
  );
});

test("issues reads a ledger whose open list is missing as an empty mirror", async () => {
  const repo = await issuesRepo("issues malformed test");
  writeLedger(repo, { repo: "znation/proj", branch: "main", checkedAt: REPO_LEDGER.checkedAt, gh: "ok" });
  const r = await cli(repo, "issues");
  assert.equal(r.code, 0);
  assert.match(r.stdout.trimEnd(), /^github issues — znation\/proj \(main\): 0 open, checked \d+[smhd] ago$/);
  const e = await cli(repo, "issues", "--show", "1");
  assert.equal(e.code, 1, "a mirror holding nothing has no position 1");
});

test("issues lists issues GitHub closed upstream last, under a header counting them", async () => {
  // open #7, closedRows #9, upstreamClosed #8 and #10: the lost issues come after both other
  // lists, numbered 3 and 4, and their age segment reads `last seen open <ago>`, never
  // `closed <ago>` — tumwater closed nothing here. The ages come out of the fixture's instants
  // relative to the real clock, so they are asserted as a span, not a fixed unit.
  const repo = await issuesRepo("issues upstream closed test");
  const seenAt = Date.parse("2026-11-17T12:00:00.000Z");
  writeLedger(repo, {
    ...REPO_LEDGER,
    open: [issueRow(7, "Reclaim leaves a stale lock")],
    closedRows: [issueRow(9, "A closed request", { updatedAt: new Date(seenAt).toISOString() })],
    closed: { "9": { at: seenAt, shas: ["abc1234"] } },
    upstreamClosed: [
      issueRow(8, "A lost request", { updatedAt: new Date(seenAt).toISOString(), closedAt: seenAt }),
      issueRow(10, "Another lost request", { updatedAt: new Date(seenAt).toISOString(), closedAt: seenAt }),
    ],
  } as unknown as Record<string, unknown>);
  const r = await cli(repo, "issues");
  assert.equal(r.code, 0, r.stderr);
  const lines = r.stdout.trimEnd().split("\n");
  assert.equal(lines.length, 5, "header plus four rows");
  assert.match(
    lines[0]!,
    /^github issues — znation\/proj \(main\): 1 open, 1 closed by tumwater, 2 closed upstream, checked \d+[smhd] ago$/,
  );
  assert.match(lines[3]!, /^3\. #8 — A lost request — untrusted, not mirrored, last seen open \d+[smhd] ago$/);
  assert.match(lines[4]!, /^4\. #10 — Another lost request — untrusted, not mirrored, last seen open \d+[smhd] ago$/);

  const shown = await cli(repo, "issues", "--show", "3");
  assert.equal(shown.code, 0, shown.stderr);
  assert.ok(shown.stdout.includes("issue 3: #8 — A lost request"), shown.stdout);
  assert.match(shown.stdout, /closed upstream — last seen open \d+[smhd] ago/);
  assert.ok(!/^  closed \d/m.test(shown.stdout), "a lost issue prints no close line of its own");

  const json = await cli(repo, "issues", "--json");
  assert.equal(json.code, 0, json.stderr);
  const doc = JSON.parse(json.stdout) as {
    issues: { position: number; number: number; wasClosed?: boolean; upstreamClosed?: boolean }[];
  };
  const lost = doc.issues.find((i) => i.number === 8)!;
  assert.equal(lost.position, 3, "the lost row keeps its whole-list position");
  assert.equal(lost.upstreamClosed, true);
  assert.ok(!("wasClosed" in lost), "and carries no closed-by-tumwater flag");
  assert.ok(doc.issues.some((i) => i.number === 7 && !("upstreamClosed" in i)), "an open row carries neither flag");
});

test("issues --lost keeps only the upstream-closed rows, at their whole-list positions", async () => {
  // Four rows: open #7 (1), closedRows #9 (2), upstreamClosed #8 (3) and #10 (4). Each state
  // filter keeps exactly one group, the header always names the mirror's own three counts, and
  // the numbering never follows the filter — so #8 stays at whole-list position 3. Ages are
  // asserted as a span, since they read off the real clock.
  const repo = await issuesRepo("issues lost filter test");
  const seenAt = Date.parse("2026-11-17T12:00:00.000Z");
  writeLedger(repo, lostLedger(seenAt));
  const HEADER = /^github issues — znation\/proj \(main\): 1 open, 1 closed by tumwater, 2 closed upstream, checked \d+[smhd] ago$/;

  const lost = await cli(repo, "issues", "--lost");
  assert.equal(lost.code, 0, lost.stderr);
  const lines = lost.stdout.trimEnd().split("\n");
  assert.equal(lines.length, 3, "header plus the two lost rows");
  assert.match(lines[0]!, HEADER, "the header names the mirror's counts, not the kept rows");
  assert.match(lines[1]!, /^3\. #8 — A lost request — untrusted, not mirrored, last seen open \d+[smhd] ago$/, "not renumbered to 1");
  assert.match(lines[2]!, /^4\. #10 — Another lost request — untrusted, not mirrored, last seen open \d+[smhd] ago$/);

  // A lost issue answers neither older filter, and the unfiltered read still prints all four.
  const open = await cli(repo, "issues", "--open");
  assert.equal(open.stdout.trimEnd().split("\n").length, 2, "header plus the one open row");
  assert.match(open.stdout, /^1\. #7 —/m);
  assert.ok(!open.stdout.includes("#8") && !open.stdout.includes("#10"), "no lost row behind --open");
  const closed = await cli(repo, "issues", "--closed");
  assert.equal(closed.stdout.trimEnd().split("\n").length, 2, "header plus the one closed row");
  assert.match(closed.stdout, /^2\. #9 —/m);
  assert.ok(!closed.stdout.includes("#8") && !closed.stdout.includes("#10"), "no lost row behind --closed");
  const all = await cli(repo, "issues");
  assert.match(all.stdout.trimEnd().split("\n")[0]!, HEADER);
  assert.equal(all.stdout.trimEnd().split("\n").length, 5, "the unfiltered read keeps every row");

  // --lost narrows --json's array to the lost rows and keeps their whole-list positions, their
  // upstreamClosed flag and the closedAt instant the loss was recorded, and adds no wasClosed.
  const json = await cli(repo, "issues", "--lost", "--json");
  assert.equal(json.code, 0, json.stderr);
  const doc = JSON.parse(json.stdout) as {
    read: boolean;
    issues: { position: number; number: number; upstreamClosed?: boolean; wasClosed?: boolean; closedAt?: number }[];
  };
  assert.equal(doc.read, true);
  assert.deepEqual(
    doc.issues.map((i) => [i.position, i.number, i.upstreamClosed === true, i.closedAt, "wasClosed" in i]),
    [
      [3, 8, true, seenAt, false],
      [4, 10, true, seenAt, false],
    ],
    "the lost subset only, at its whole-list position, carrying closedAt and no wasClosed",
  );
});

test("issues --lost composes with --show, --grep, the flag gate and the other states", async () => {
  const repo = await issuesRepo("issues lost pairs test");
  const seenAt = Date.parse("2026-11-17T12:00:00.000Z");
  writeLedger(repo, lostLedger(seenAt));

  // A state flag beside --show is refused by the detail branch's flag-free gate, naming the flag.
  for (const flags of [["--lost", "--show", "3"], ["--show", "1", "--lost"]]) {
    const refused = await cli(repo, "issues", ...flags);
    assert.equal(refused.code, 1, refused.stderr);
    assert.ok(refused.stderr.includes('takes no arguments (got "--lost")'), refused.stderr);
  }

  // Each pair of the three states is refused by name, and a repeat of one spelling is stopped by
  // the flag gate before the pair check runs.
  const pairs: readonly [string, string][] = [["--open", "--closed"], ["--open", "--lost"], ["--closed", "--lost"]];
  for (const [a, b] of pairs) {
    const both = await cli(repo, "issues", a, b);
    assert.equal(both.code, 1, both.stdout);
    assert.ok(
      both.stderr.includes(`${a} and ${b} are mutually exclusive: each keeps the issues the other hides`),
      both.stderr,
    );
  }
  const repeat = await cli(repo, "issues", "--lost", "--lost");
  assert.equal(repeat.code, 1, repeat.stdout);
  assert.ok(repeat.stderr.includes("--lost may only be given once"), repeat.stderr);

  // --grep wins the no-match line even beside --lost, and a state token in --grep's value slot is
  // pattern text, not the flag — the rule that already holds for --closed.
  const hit = await cli(repo, "issues", "--lost", "--grep", "lost");
  assert.equal(hit.code, 0, hit.stderr);
  assert.match(hit.stdout, /^3\. #8 — A lost request/m);
  const miss = await cli(repo, "issues", "--lost", "--grep", "7");
  assert.equal(miss.stdout.trim(), 'no GitHub issues match "7"');
  const asText = await cli(repo, "issues", "--grep", "--lost");
  assert.equal(asText.code, 0, asText.stderr);
  assert.equal(asText.stdout.trim(), 'no GitHub issues match "--lost"');

  // The unknown-flag refusal's valid-flag list carries the new flag, the gate's own vocabulary.
  const bogus = await cli(repo, "issues", "--bogus");
  assert.equal(bogus.code, 1, bogus.stdout);
  assert.ok(bogus.stderr.includes("--lost"), bogus.stderr);
});

test("issues --lost names an empty loss list in words, and an empty mirror in its header", async () => {
  // A mirror holding open issues but no upstream-closed rows answers in words, whether the ledger
  // omits the key or holds it empty — a filter result, not an empty mirror. A mirror with nothing
  // on record keeps its `0 open` header line, as the older state filters assert.
  const noKey = await issuesRepo("issues lost no key test");
  writeLedger(noKey, REPO_LEDGER);
  const r = await cli(noKey, "issues", "--lost");
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout.trim(), "no lost GitHub issues");

  const emptyKey = await issuesRepo("issues lost empty key test");
  writeLedger(emptyKey, { ...REPO_LEDGER, upstreamClosed: [] });
  const e = await cli(emptyKey, "issues", "--lost");
  assert.equal(e.code, 0, e.stderr);
  assert.equal(e.stdout.trim(), "no lost GitHub issues");

  const bare = await issuesRepo("issues lost bare mirror test");
  writeLedger(bare, { repo: "znation/proj", branch: "main", checkedAt: REPO_LEDGER.checkedAt, gh: "ok", open: [] });
  const b = await cli(bare, "issues", "--lost");
  assert.equal(b.code, 0, b.stderr);
  assert.match(
    b.stdout.trim(),
    /^github issues — znation\/proj \(main\): 0 open, checked \d+[smhd] ago$/,
    "--lost on an empty mirror prints its header line alone, with no upstream-count segment",
  );
});

test("issues degrades a hand-edited upstreamClosed holding a non-row to no upstream rows", async () => {
  // The one read every reader shares runs the row guard over this list too, exactly as over
  // `open` and `closedRows`: a foreign entry costs the mirror a record, not the command.
  const repo = await issuesRepo("issues upstream malformed test");
  writeLedger(repo, {
    ...REPO_LEDGER,
    open: [issueRow(7, "Reclaim leaves a stale lock")],
    upstreamClosed: [404, issueRow(8, "A lost request", { closedAt: REPO_LEDGER.checkedAt })],
  } as unknown as Record<string, unknown>);
  const r = await cli(repo, "issues");
  assert.equal(r.code, 0, r.stderr);
  const lines = r.stdout.trimEnd().split("\n");
  assert.equal(lines.length, 3, "header plus the open row and the one valid upstream row");
  assert.match(lines[0]!, /1 closed upstream/);
  assert.match(lines[2]!, /^2\. #8 — A lost request — untrusted, not mirrored, last seen open \d+[smhd] ago$/);
});

test("issues --show <n> names the backlog entries that mirror the issue, from the branch tip", async () => {
  const repo = await issuesRepo("issues show mirror test");
  fs.writeFileSync(path.join(repo, "BUGS.md"), "## Open\n\n### Heap OOM (mirrors GitHub issue #7)\n\n");
  fs.writeFileSync(path.join(repo, "PLANS-DONE.md"), "## Done\n\n### Ship the fix (mirrors GitHub issue #7) — done 2026-12-01\n\n");
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "seed mirrors");
  writeLedger(repo, {
    repo: "znation/proj",
    branch: "main",
    checkedAt: Date.parse("2026-11-20T12:00:00.000Z"),
    gh: "ok",
    open: [issueRow(7, "Reclaim leaves a stale lock", { trusted: true, mirrored: true })],
  });
  const r = await cli(repo, "issues", "--show", "1");
  assert.equal(r.code, 0);
  assert.ok(r.stdout.includes("  mirrored by BUGS.md (Open): Heap OOM (mirrors GitHub issue #7)\n"), r.stdout);
  assert.ok(r.stdout.includes("  mirrored by PLANS-DONE.md (Done): Ship the fix (mirrors GitHub issue #7) — done 2026-12-01\n"), r.stdout);
  const j = await cli(repo, "issues", "--show", "1", "--json");
  const doc = JSON.parse(j.stdout) as { mirrors?: Array<{ file: string; section: string; heading: string; retired: boolean }> };
  assert.deepEqual(doc.mirrors, [
    { file: "BUGS.md", section: "Open", heading: "Heap OOM (mirrors GitHub issue #7)", retired: false },
    { file: "PLANS-DONE.md", section: "Done", heading: "Ship the fix (mirrors GitHub issue #7) — done 2026-12-01", retired: false },
  ]);
});

test("issues --show <n> adds no mirror line for a row the ledger does not mark mirrored", async () => {
  const repo = await issuesRepo("issues show unmirrored test");
  fs.writeFileSync(path.join(repo, "PLANS.md"), "## Planned\n\n### Other (mirrors GitHub issue #7)\n\n");
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "seed mirror");
  writeLedger(repo, {
    repo: "znation/proj",
    branch: "main",
    checkedAt: Date.parse("2026-11-20T12:00:00.000Z"),
    gh: "ok",
    open: [issueRow(7, "Reclaim leaves a stale lock", { trusted: true, mirrored: false })],
  });
  const r = await cli(repo, "issues", "--show", "1");
  assert.equal(r.code, 0);
  assert.ok(!r.stdout.includes("mirrored by"), r.stdout);
});

// --- `issues --scan`: the operator's on-demand read of the mirror (one scan through the poll's
// own scan core, then the list). These tests drive a fake `gh` script on PATH — no test reaches
// a real gh (PRINCIPLES.md) — and the ledger they read back is the one the scan wrote.

/** A scanned repo: the fixture repo with a GitHub remote, a fake `gh` on PATH answering the
 * readiness probe and one page of issues, and the PATH the CLI child runs on (the fake first, the
 * real PATH after, so git still resolves for the scan's own reads). */
async function scanRepo(
  name: string,
  gh: { auth?: boolean } = {},
): Promise<{ repo: string; env: NodeJS.ProcessEnv }> {
  const repo = await issuesRepo(name);
  sh(repo, "git", "remote", "add", "origin", "https://github.com/znation/proj.git");
  const bin = path.join(repo, ".tumwater", "fake-bin");
  fs.mkdirSync(bin, { recursive: true });
  const auth = gh.auth ?? true;
  writeScript(
    path.join(bin, "gh"),
    [
      'if [ "$1" = "--version" ]; then echo "gh version 2.60.0"; exit 0; fi',
      `if [ "$1" = "auth" ] && [ "$2" = "status" ]; then exit ${auth ? 0 : 1}; fi`,
      `if [ "$1" = "api" ]; then printf '%s' '[{"number":14,"title":"Repro the flaky settle","html_url":"https://github.com/znation/proj/issues/14","body":"","updated_at":"2026-12-06T09:00:00Z","author_association":"OWNER","user":{"login":"zach"},"labels":["bug"]},{"number":15,"title":"Triage request","html_url":"https://github.com/znation/proj/issues/15","body":"","updated_at":"2026-12-05T09:00:00Z","author_association":"NONE","user":{"login":"outsider"},"labels":[]}]'; exit 0; fi`,
      "exit 0",
    ].join("\n"),
  );
  return { repo, env: { PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}` } };
}

test("issues --scan runs one scan now and prints the fresh rows", async () => {
  const { repo, env } = await scanRepo("issues scan test");
  const before = Date.now();
  const r = await cliWithEnv(repo, env, ["issues", "--scan"]);
  assert.equal(r.code, 0, r.stderr);
  const lines = r.stdout.trimEnd().split("\n");
  assert.match(lines[0]!, /^github issues — znation\/proj \(main\): 2 open, checked \d+[smhd] ago$/);
  assert.match(lines[1]!, /^1\. #14 — Repro the flaky settle — trusted, not mirrored, updated \d+[smhd] ago$/);
  assert.match(lines[2]!, /^2\. #15 — Triage request — untrusted, not mirrored, updated \d+[smhd] ago$/);
  // The scan wrote the ledger the list just printed: those rows, gh ok, checkedAt of now.
  const ledger = JSON.parse(fs.readFileSync(githubIssuesPath(repo), "utf8")) as {
    repo: string; branch: string; checkedAt: number; gh: string; open: { number: number }[];
  };
  assert.equal(ledger.repo, "znation/proj");
  assert.equal(ledger.branch, "main");
  assert.equal(ledger.gh, "ok");
  assert.deepEqual(ledger.open.map((row) => row.number), [14, 15]);
  assert.ok(ledger.checkedAt >= before && ledger.checkedAt <= Date.now(), `checkedAt of now: ${ledger.checkedAt}`);
});

test("issues --scan --json and --scan --grep serve the same fresh scan", async () => {
  const { repo, env } = await scanRepo("issues scan json grep test");
  const j = await cliWithEnv(repo, env, ["issues", "--scan", "--json"]);
  assert.equal(j.code, 0, j.stderr);
  const doc = JSON.parse(j.stdout) as { read: boolean; repo: string; branch: string; gh: string; issues: { position: number; number: number }[] };
  assert.equal(doc.read, true);
  assert.equal(doc.repo, "znation/proj");
  assert.equal(doc.branch, "main");
  assert.equal(doc.gh, "ok");
  assert.deepEqual(doc.issues.map((i) => [i.position, i.number]), [[1, 14], [2, 15]]);
  // The grep narrows the printed list under the whole-list numbers, on rows the scan just wrote.
  const g = await cliWithEnv(repo, env, ["issues", "--scan", "--grep", "settle"]);
  assert.equal(g.code, 0, g.stderr);
  const grepLines = g.stdout.trimEnd().split("\n");
  assert.equal(grepLines.length, 2, "header plus the one kept row");
  assert.match(grepLines[1]!, /^1\. #14 — Repro the flaky settle/, "the kept row keeps its whole-list position");
});

test("issues --scan with gh unauthenticated fails with the scan's reason and records the state", async () => {
  const { repo, env } = await scanRepo("issues scan unauth test", { auth: false });
  const r = await cliWithEnv(repo, env, ["issues", "--scan"]);
  assert.equal(r.code, 1);
  assert.ok(r.stderr.includes("gh is not logged in to github.com"), r.stderr);
  assert.ok(!r.stdout.includes("github issues —"), "the failed scan prints no list");
  // The ledger still records the outage, so the next plain read names that state.
  const ledger = JSON.parse(fs.readFileSync(githubIssuesPath(repo), "utf8")) as { gh: string; reason: string };
  assert.equal(ledger.gh, "unauthenticated");
  assert.equal(ledger.reason, "gh is not logged in to github.com");
});

test("issues --scan refuses a disabled mirror, no GitHub remote, -f/--follow and --show", async () => {
  // A disabled mirror: the refusal names the key, and no ledger is created.
  const off = await issuesRepo("issues scan disabled test");
  writeFileDeep(path.join(off, "tumwater.json"), JSON.stringify({ githubIssues: { enabled: false } }));
  const denied = await cli(off, "issues", "--scan");
  assert.equal(denied.code, 1);
  assert.ok(denied.stderr.includes("the GitHub issues mirror is off — githubIssues.enabled is false"), denied.stderr);
  assert.ok(!fs.existsSync(githubIssuesPath(off)), "a disabled mirror scans nothing");

  // No GitHub remote: the mirror has nothing to read, and no ledger is created.
  const noRemote = await issuesRepo("issues scan no remote test");
  const none = await cli(noRemote, "issues", "--scan");
  assert.equal(none.code, 1);
  assert.ok(
    none.stderr.includes("this project pushes to no GitHub repo — the mirror has nothing to read"),
    none.stderr,
  );
  assert.ok(!fs.existsSync(githubIssuesPath(noRemote)), "no remote creates no ledger");

  // The rivals: --follow repaints and --scan prints once, and --show's own gate takes no flags.
  const { repo } = await scanRepo("issues scan rivals test");
  const follow = await cliWithEnv(repo, { PATH: process.env.PATH ?? "" }, ["issues", "--scan", "-f"]);
  assert.equal(follow.code, 1);
  assert.ok(follow.stderr.includes("--scan runs one read and prints; -f/--follow repaints — drop one of them"), follow.stderr);
  const shown = await cli(repo, "issues", "--show", "1", "--scan");
  assert.equal(shown.code, 1);
  assert.ok(shown.stderr.includes('tumwater issues takes no arguments (got "--scan")'), shown.stderr);
});

test("issues --scan fails a corrupt tumwater.json with the parse error, before any scan", async () => {
  // requireReadyRepo only checks that tumwater.json exists, so a hand-corrupted file reaches the
  // scan block's loadConfigSafe guard: the refusal carries the parser's own wording (config.ts's
  // "<basename> is not valid JSON: <reason>") and no ledger appears — the guard fires before the
  // scan runs, so even a missing gh writes nothing here.
  const repo = await issuesRepo("issues scan corrupt config test");
  fs.writeFileSync(path.join(repo, "tumwater.json"), "{not json");
  const r = await cli(repo, "issues", "--scan");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /tumwater\.json is not valid JSON/);
  assert.ok(!fs.existsSync(githubIssuesPath(repo)), "the parse guard fires before the scan runs");
});

test("issues --grep --scan is the text \"--scan\", not the flag — the read stays gh-free", async () => {
  // The flag gate consumes --grep's value slot, and every flag of this command reads off `rest`
  // (the pattern token removed), so `--grep --scan` greps for the text "--scan" and never scans:
  // in a repo with no GitHub remote it prints the not-read line and exits 0, where a real --scan
  // would fail with the no-remote refusal.
  const repo = await issuesRepo("issues scan grep slot test");
  const r = await cli(repo, "issues", "--grep", "--scan");
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout.trim(), "the GitHub issues mirror has not been read yet");
  assert.ok(!fs.existsSync(githubIssuesPath(repo)), "a grep slot's --scan creates no ledger");
});
