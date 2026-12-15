// Pins docs/cli.md's "Read the GitHub-issues mirror" table row's machine-checkable claims to the
// code that emits them, so a drifted refusal sentence, JSON field, list order, header clause,
// age segment or dashboard behavior breaks a named case instead of silently stale-ing the doc.
// Measured 2026-12-13 against: cmdIssues, refuseRivalStates, cmdIssuesShow, issuesTarget and the
// --scan refusal path in src/cli/cli-query-commands.ts; issueRows, grepIssueRows, ISSUE_STATES,
// isIssueState, stateIssueRows, issueAtPosition, issuesHeader, renderIssues, renderIssueDetail
// and issuesJson in src/github/github-issues-render.ts; the ledger shape in
// src/github/github-issues-state.ts; scanGithubIssues in src/github/issue-scan.ts;
// mirrorStates in src/github/issue-mirrors.ts; githubIssuesSummary in
// src/github/github-issues-state.ts and the standing banner in
// src/ui/team-alert-status.ts; handleIssuesList and handleIssuesShow in
// src/gui/gui-issues-commands.ts behind the GET /api/issues and /api/issues-show routes in
// src/gui/gui-routes.ts; and the Settings "GitHub issues" card in
// src/ui/gui/gui-client-settings-cards.ts. The row's behavior is pinned by
// cli-issues.test.ts, cli-issues-follow.test.ts, github-issues-render.test.ts,
// github-issues-state.test.ts and gui-client-settings.test.ts; this file pins the doc side of
// the same contract. Tests only; no behavior change.
import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fileUnder, repoRoot } from "./helpers/repo-root.js";
import { cliDocRowText, quotedClaim } from "./helpers/doc-claims.js";
import { makeRepo, sh, tmpdir } from "./fixtures/repo-fixtures.js";
import { initProject } from "../src/init/init.js";
import { githubIssuesPath } from "../src/paths.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";
import { writeScript } from "./fakes/fake-commands.js";
import { attemptAsync, captureStdout, expectFailAsync, expectOkAsync } from "./helpers/exit-capture.js";
import { captureJson } from "./fakes/fake-res.js";
import { sleep } from "./helpers/wait.js";
import { cmdIssues } from "../src/cli/cli-query-commands.js";
import {
  ISSUE_STATES,
  grepIssueRows,
  isIssueState,
  issueAtPosition,
  issueRows,
  issuesHeader,
  issuesJson,
  renderIssueDetail,
  renderIssues,
  stateIssueRows,
} from "../src/github/github-issues-render.js";
import type { IssueRow } from "../src/github/github-issues-render.js";
import { githubIssuesSummary } from "../src/github/github-issues-state.js";
import { mirrorStates } from "../src/github/issue-mirrors.js";
import { buildGithubScanAlerts } from "../src/ui/team-alert-status.js";
import { humanAgo } from "../src/text/datetime.js";
import { handleIssuesList, handleIssuesShow } from "../src/gui/gui-issues-commands.js";
import { GUI_CLIENT_SETTINGS_CARDS_JS } from "../src/ui/gui/gui-client-settings-cards.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));

/** The "Read the GitHub-issues mirror" table row with its whitespace collapsed, so a claim
 * wrapped across the table's cell still matches one regex; a moved row fails the file by name. */
function rowText(): string {
  return cliDocRowText("Read the GitHub-issues mirror");
}

/** The one capture of a quotedClaim match, or a failure naming the group: noUncheckedIndexedAccess
 * keeps `m[1]` a `string | undefined`, and a pattern whose group cannot match is a pattern bug. */
function firstCapture(m: RegExpMatchArray): string {
  const value = m[1];
  assert.ok(value !== undefined, "the claim's capture group did not match");
  return value;
}

/** The fixed instant the pure render cases pass as `now`, so every age they print is derived
 * from the ledger's own timestamps against it. */
const NOW = Date.parse("2026-12-13T12:00:00.000Z");

/** The age segment's shape: `humanAgo`'s `<n><unit> ago` phrase, one unit character per bucket. */
const AGO = /\d+[smhd] ago/;

interface RowFixture {
  number: number;
  title: string;
  trusted?: boolean;
  mirrored?: boolean;
  labels?: string[];
  updatedAt?: string;
  author?: string;
  authorAssociation?: string;
  bodyExcerpt?: string;
  closedAt?: number;
}

/** One ledger row, the shape `readGithubIssues` declares. `updatedAt` defaults to a fixed
 * instant so the pure cases' ages are deterministic against NOW. */
function issueRow(n: number, title: string, extra: Omit<RowFixture, "number" | "title"> = {}): Record<string, unknown> {
  return {
    number: n,
    title,
    url: `https://github.com/znation/proj/issues/${n}`,
    author: "outsider",
    trusted: false,
    mirrored: false,
    labels: [],
    updatedAt: new Date(NOW - 3_600_000).toISOString(),
    ...extra,
  };
}

/** The ledger the cases share: three open issues (numbers out of order on purpose, so the
 * list's number-ascending positions are a claim, not an accident), one row tumwater closed,
 * two rows GitHub lost upstream, and a director-reported fix on the trusted open issue — one
 * row in each state plus the markers, so a filter's subset and the header's three counts can
 * never be confused with each other. */
function ledgerFixture(): Record<string, unknown> {
  return {
    repo: "znation/proj",
    branch: "main",
    checkedAt: NOW - 120_000,
    gh: "ok",
    open: [
      issueRow(12, "A quiet request", { mirrored: true }),
      issueRow(3, "Report totals drift"),
      issueRow(7, "Reclaim leaves a stale lock", {
        trusted: true,
        mirrored: true,
        author: "zach",
        authorAssociation: "OWNER",
        labels: ["bug"],
        updatedAt: new Date(NOW - 7_200_000).toISOString(),
      }),
    ],
    closedRows: [issueRow(9, "A closed request", { updatedAt: new Date(NOW - 300_000).toISOString() })],
    closed: { "9": { at: NOW - 300_000, shas: ["abc1234"] } },
    upstreamClosed: [
      issueRow(10, "Another lost request", {
        closedAt: NOW - 400_000,
        updatedAt: new Date(NOW - 400_000).toISOString(),
      }),
      issueRow(8, "A lost request", {
        closedAt: NOW - 600_000,
        updatedAt: new Date(NOW - 600_000).toISOString(),
      }),
    ],
    fixedIn: { "7": { sha: "def5678", at: NOW - 100_000 } },
  };
}

/** A tmpdir root holding `ledgerFixture`, written the way a scan writes it — the read-only
 * cases need no git repo and no tumwater.json, because the read is gh-free and needs no ready
 * repo (the row's own claim). */
function seededRoot(): string {
  const root = tmpdir();
  writeFileDeep(githubIssuesPath(root), JSON.stringify(ledgerFixture()));
  return root;
}

/** An initialized project repo — what `--scan` needs: requireReadyRepo's gate (a
 * tumwater.json plus a commit) and loadConfigSafe's parse, the shape test/cli-issues.test.ts's
 * issuesRepo plays. */
async function issuesRepo(name: string): Promise<string> {
  const repo = makeRepo();
  await initProject(repo, name);
  return repo;
}

test("docs-cli-issues: the row's header claim is issuesHeader's repo, branch and open count with its conditional closed clauses and the scan age", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-issues: the header claim",
    /a header names the repo, branch, open count, `<n> closed by tumwater` whenever the ledger keeps rows for issues it closed, `<n> closed upstream` whenever the ledger records issues GitHub stopped listing while tumwater held them open, and the scan age/,
  );
  const ledger = ledgerFixture();
  const header = issuesHeader(ledger as never);
  // The header's facts are the ledger's own, passed through.
  assert.equal(header.repo, ledger.repo);
  assert.equal(header.branch, ledger.branch);
  assert.equal(header.checkedAt, ledger.checkedAt);
  assert.equal(header.gh, ledger.gh);
  // The counts name the ledger's three lists: 3 open, 1 closed row, 1 lost row.
  assert.equal(header.openCount, 3);
  assert.equal(header.closedCount, 1);
  assert.equal(header.upstreamClosedCount, 2);
  const first = renderIssues(issueRows(ledger as never), header, NOW).split("\n")[0] ?? "";
  assert.match(first, new RegExp(`^github issues — znation/proj \\(main\\): 3 open, 1 closed by tumwater, 2 closed upstream, checked ${AGO.source}$`));
  // "Whenever" is a condition: a ledger holding no closed or lost rows prints neither clause.
  const bare = { ...ledger, closedRows: [], upstreamClosed: [] };
  const bareFirst = renderIssues(issueRows(bare as never), issuesHeader(bare as never), NOW).split("\n")[0] ?? "";
  assert.match(bareFirst, new RegExp(`^github issues — znation/proj \\(main\\): 3 open, checked ${AGO.source}$`));
  assert.doesNotMatch(bareFirst, /closed by tumwater|closed upstream/);
});

test("docs-cli-issues: the row's open-list claim is issueRows' number-ascending positions with the trust, mirror and pre-age fixed markers", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-issues: the open-list claim",
    /then each open issue numbered 1\.\.N by issue number with its title, `trusted`\/`untrusted`, `mirrored`\/`not mirrored`, `fixed` for a row whose issue a director reported fixed \(before its age; `--show` still names the full sha\), and its age/,
  );
  const ledger = ledgerFixture();
  const rows = issueRows(ledger as never);
  // The open rows are numbered 1..N by issue number ascending: #3, #7, #12 — the ledger lists
  // them 12, 3, 7, so the order is the claim, not the input's.
  const openRows = rows.filter((r) => r.wasClosed !== true && r.upstreamClosed !== true);
  assert.deepEqual(
    openRows.map((r) => [r.position, r.number]),
    [[1, 3], [2, 7], [3, 12]],
  );
  const lines = renderIssues(rows, issuesHeader(ledger as never), NOW).split("\n").slice(1);
  // The trusted, mirrored issue with a director-reported fix carries `fixed` before its age.
  assert.match(lines[1] ?? "", /^2\. #7 — Reclaim leaves a stale lock — trusted, mirrored, fixed, updated /);
  // An untrusted, unmirrored issue carries both negative markers and no `fixed`.
  assert.match(lines[0] ?? "", /^1\. #3 — Report totals drift — untrusted, not mirrored, updated /);
  assert.doesNotMatch(lines[0] ?? "", /fixed/);
  // The mirrored-but-untrusted issue reads `untrusted, mirrored`.
  assert.match(lines[2] ?? "", /^3\. #12 — A quiet request — untrusted, mirrored, updated /);
  // Each open row's age is the `updated <ago>` segment, to the end of the line.
  for (const line of lines.slice(0, 3)) assert.match(line, new RegExp(`updated ${AGO.source}$`));
});

test("docs-cli-issues: the row's closed-then-lost claim is issueRows' trailing groups with the closed and last-seen-open age segments", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-issues: the closed-then-lost claim",
    /ending with the issues tumwater closed and then the ones lost upstream — each listed under the next position, a closed row's age segment reading `closed <ago>` and a lost row's reading `last seen open <ago>` in place of `updated <ago>`/,
  );
  const ledger = ledgerFixture();
  const rows = issueRows(ledger as never);
  // Positions run across all three lists: open #3/#7/#12 at 1..3, closed #9 at 4, then the
  // lost rows #8 and #10 (number-ascending) at 5 and 6 — closed issues last however low.
  assert.deepEqual(
    rows.map((r) => [r.position, r.number]),
    [[1, 3], [2, 7], [3, 12], [4, 9], [5, 8], [6, 10]],
  );
  assert.equal(rows[3]?.wasClosed, true, "the closed row carries wasClosed");
  assert.equal(rows[4]?.upstreamClosed, true, "the lost rows carry upstreamClosed");
  assert.equal(rows[5]?.upstreamClosed, true);
  const lines = renderIssues(rows, issuesHeader(ledger as never), NOW).split("\n").slice(1);
  // A closed row's age segment reads `closed <ago>`, never `updated <ago>`.
  assert.match(lines[3] ?? "", /^4\. #9 — A closed request — /);
  assert.match(lines[3] ?? "", new RegExp(`closed ${AGO.source}$`));
  assert.doesNotMatch(lines[3] ?? "", /updated /);
  // A lost row's reads `last seen open <ago>` in place of `updated <ago>`.
  for (const line of [lines[4] ?? "", lines[5] ?? ""]) {
    assert.match(line, new RegExp(`last seen open ${AGO.source}$`));
    assert.doesNotMatch(line, /updated /);
  }
  // The open row still reads `updated <ago>`.
  assert.match(lines[0] ?? "", new RegExp(`updated ${AGO.source}$`));
});

test("docs-cli-issues: the row's no-ledger line is the exact sentence cmdIssues prints when no ledger exists", async () => {
  const row = rowText();
  const m = quotedClaim(row, "docs-cli-issues: the no-ledger line", /no ledger prints `([^`]+)`;/);
  const sentence = firstCapture(m);
  // A plain tmpdir — not a git repo, no tumwater.json: the row's read needs no ready repo.
  const root = tmpdir();
  const out = await expectOkAsync(() => cmdIssues(root, []));
  assert.equal(out.stdout.trim(), sentence);
  assert.ok(!fs.existsSync(githubIssuesPath(root)), "the read never writes the ledger");
  // The Settings card's no-ledger empty line is the same sentence the row quotes.
  assert.ok(
    GUI_CLIENT_SETTINGS_CARDS_JS.includes(sentence),
    "the Settings card's empty line no longer carries the row's sentence",
  );
});

test("docs-cli-issues: the row's --grep claim is grepIssueRows' number-or-title match keeping whole-list numbers under the header's own counts", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-issues: the --grep claim",
    /`--grep <text>` keeps the issues whose number or title contains the text, each under its whole-list number, and the header keeps naming the mirror's own open and closed counts, not the kept rows/,
  );
  const rows = issueRows(ledgerFixture() as never);
  // A title match keeps the row under its whole-list position (2 of the six-row list).
  assert.deepEqual(grepIssueRows(rows, "lock").map((r) => [r.position, r.number]), [[2, 7]]);
  // The match is case-insensitive in the title.
  assert.deepEqual(grepIssueRows(rows, "DRIFT").map((r) => [r.position, r.number]), [[1, 3]]);
  // A numeric pattern matches the number itself (as a substring of its digits).
  assert.deepEqual(grepIssueRows(rows, "12").map((r) => [r.position, r.number]), [[3, 12]]);
  // Through the command: the kept row prints under its whole-list number while the header still
  // names the mirror's own counts — 3 open, 1 closed by tumwater, 2 closed upstream — not the
  // one kept row.
  const out = await expectOkAsync(() => cmdIssues(seededRoot(), ["--grep", "lock"]));
  const lines = out.stdout.trimEnd().split("\n");
  assert.match(
    lines[0] ?? "",
    new RegExp(`^github issues — znation/proj \\(main\\): 3 open, 1 closed by tumwater, 2 closed upstream, checked ${AGO.source}$`),
  );
  assert.match(lines[1] ?? "", /^2\. #7 — Reclaim leaves a stale lock — trusted, mirrored, fixed, updated /);
  assert.equal(lines.length, 2, "only the kept row prints under the header");
});

test("docs-cli-issues: the row's state-filter claim is stateIssueRows' one-state subsets under whole-list numbers", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-issues: the state-filter claim",
    /`--open`, `--closed` and `--lost` each keep one state of the mirror — `--closed` the issues tumwater closed \(listed last\), `--lost` the issues GitHub closed upstream \(listed after those\), `--open` the issues still open — each kept row under its whole-list number/,
  );
  const rows = issueRows(ledgerFixture() as never);
  // One state per filter, each kept row under its whole-list position.
  assert.deepEqual(
    stateIssueRows(rows, "open").map((r) => [r.position, r.number]),
    [[1, 3], [2, 7], [3, 12]],
  );
  assert.deepEqual(
    stateIssueRows(rows, "closed").map((r) => [r.position, r.number]),
    [[4, 9]],
  );
  assert.deepEqual(
    stateIssueRows(rows, "lost").map((r) => [r.position, r.number]),
    [[5, 8], [6, 10]],
  );
  // The three states are exactly the CLI's three flags and the endpoint's `?state=` vocabulary.
  assert.deepEqual([...ISSUE_STATES], ["open", "closed", "lost"]);
});

test("docs-cli-issues: the row's two-state refusal names each written pair in the doc's mutual-exclusion sentence", async () => {
  const row = rowText();
  const m = quotedClaim(
    row,
    "docs-cli-issues: the two-state refusal",
    /spelling any two is refused \(`([^`]+)` and its two sibling pairings\)/,
  );
  const docSentence = firstCapture(m);
  // The row quotes the --open/--lost pairing; the two sibling pairings share its shape, naming
  // the two flags actually written. Each refusal is the exact sentence, from the doc's quote for
  // the quoted pair and from the same shape for its siblings.
  const root = tmpdir();
  const pairs: readonly [string, string][] = [
    ["--open", "--closed"],
    ["--open", "--lost"],
    ["--closed", "--lost"],
  ];
  for (const [a, b] of pairs) {
    const sentence = `${a} and ${b} are mutually exclusive: each keeps the issues the other hides`;
    if (sentence === "--open and --lost are mutually exclusive: each keeps the issues the other hides")
      assert.equal(sentence, docSentence, "the doc quotes the --open/--lost pairing verbatim");
    // fail() prints the sentence under the CLI's own `tumwater: ` prefix; the row quotes the
    // sentence, so the emitted line is the prefix plus exactly it.
    const stderr = await expectFailAsync(() => cmdIssues(root, [a, b]));
    assert.equal(stderr.trim(), `tumwater: ${sentence}`);
  }
});

test("docs-cli-issues: the row's state empty lines are the exact sentences a non-empty mirror's empty state filter prints", async () => {
  const row = rowText();
  const m = quotedClaim(
    row,
    "docs-cli-issues: the state empty lines",
    /a state filter finding nothing in a non-empty mirror prints `([^`]+)`, `([^`]+)` or `([^`]+)`/,
  );
  const [openLine, closedLine, lostLine] = [firstCapture(m), m[2] ?? "", m[3] ?? ""];
  assert.ok(closedLine !== "" && lostLine !== "", "the row names all three empty lines");
  // A mirror holding only open issues: --closed and --lost each find nothing and say their line.
  const openOnly = tmpdir();
  writeFileDeep(
    githubIssuesPath(openOnly),
    JSON.stringify({ ...ledgerFixture(), closedRows: [], upstreamClosed: [], closed: {} }),
  );
  for (const [flag, expected] of [["--closed", closedLine], ["--lost", lostLine]] as const) {
    const out = await expectOkAsync(() => cmdIssues(openOnly, [flag]));
    assert.equal(out.stdout.trim(), expected);
  }
  // A mirror holding no open issues: --open finds nothing and says its line.
  const closedOnly = tmpdir();
  writeFileDeep(githubIssuesPath(closedOnly), JSON.stringify({ ...ledgerFixture(), open: [] }));
  const out = await expectOkAsync(() => cmdIssues(closedOnly, ["--open"]));
  assert.equal(out.stdout.trim(), openLine);
});

test("docs-cli-issues: the row's grep-miss claim is the exact match line that wins a state filter's empty line", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-issues: the grep-miss claim",
    /it composes with `--grep`, whose `no GitHub issues match "<text>"` line wins/,
  );
  // The doc's template with its <text> placeholder: the emitter's line is that template with
  // the pattern filled in, so a drifted sentence or a dropped placeholder breaks the case.
  const template = quotedClaim(
    row,
    "docs-cli-issues: the grep-miss template",
    /whose `(no GitHub issues match "<text>")` line wins/,
  );
  const pattern = "nothing-here";
  const expected = firstCapture(template).replace("<text>", pattern);
  const root = seededRoot();
  // The pattern's line wins the state filter's empty line: a mirror holding open issues only,
  // asked for closed issues that match nothing, prints the grep line, not the closed line.
  for (const args of [["--grep", pattern], ["--grep", pattern, "--closed"], ["--grep", pattern, "--lost"]] as const) {
    const out = await expectOkAsync(() => cmdIssues(root, [...args]));
    assert.equal(out.stdout.trim(), expected);
  }
});

test("docs-cli-issues: the row's --show refusal claim is the takes-no-arguments line a list flag beside --show answers", async () => {
  const row = rowText();
  const m = quotedClaim(
    row,
    "docs-cli-issues: the --show refusal claim",
    /a state flag beside `--show` is refused — the detail view takes no flags, so it answers `([^`]+)` and exits 1, exactly as it refuses `--grep` there/,
  );
  const docSentence = firstCapture(m);
  assert.equal(docSentence, 'tumwater issues takes no arguments (got "--closed")');
  const root = seededRoot();
  // A state flag beside --show answers the doc's exact sentence — under fail()'s `tumwater: `
  // prefix — and exits 1.
  const stderr = await expectFailAsync(() => cmdIssues(root, ["--show", "2", "--closed"]));
  assert.equal(stderr.trim(), `tumwater: ${docSentence}`);
  // And it refuses --grep there the same way, naming the token it took for a flag.
  const grepErr = await expectFailAsync(() => cmdIssues(root, ["--show", "1", "--grep", "x"]));
  assert.equal(grepErr.trim(), `tumwater: ${docSentence.replace('"--closed"', '"--grep"')}`);
});

test("docs-cli-issues: the row's --show fields claim is renderIssueDetail's url, author, labels, update time, every state line, mirror list and body excerpt", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-issues: the --show fields claim",
    /`--show <n>` prints the Nth issue in full — url, author and its association, labels, update time, tumwater's state \(queued, declined with its reason, fixed by a sha, closed, closed upstream with the instant it was last seen open, waiting for a push, or every mirroring entry retired\), each backlog entry \(file, section and heading\) whose `### ` heading mirrors the issue read at the ledger's branch tip \(a retired entry is named like any other\), and the body excerpt when one is kept/,
  );
  // A row holding every state the ledger can hold, so each state line prints beside the others.
  const detail: IssueRow = {
    number: 7,
    title: "Reclaim leaves a stale lock",
    url: "https://github.com/znation/proj/issues/7",
    author: "zach",
    authorAssociation: "OWNER",
    trusted: true,
    mirrored: true,
    labels: ["bug", "priority"],
    updatedAt: new Date(NOW - 7_200_000).toISOString(),
    bodyExcerpt: "first line\nsecond line",
    position: 2,
    closed: { at: NOW - 300_000, shas: ["abc1234"] },
    fixedIn: "def5678901234",
    waitingPush: ["aaa1111", "bbb2222"],
    queuedAt: NOW - 60_000,
    declinedAt: NOW - 90_000,
    reason: "not a bug",
    retiredOnly: true,
    upstreamClosed: true,
    closedAt: NOW - 150_000,
  };
  const text = renderIssueDetail(detail, 2, NOW, [
    { file: "PLANS.md", section: "Planned", heading: "Ship the renderer? (mirrors GitHub issue #7)", retired: false },
  ]);
  const lines = text.split("\n");
  assert.equal(lines[0], "issue 2: #7 — Reclaim leaves a stale lock");
  assert.ok(lines.includes("  url: https://github.com/znation/proj/issues/7"));
  assert.ok(lines.includes("  author: zach (OWNER)"));
  assert.ok(lines.includes("  labels: bug, priority"));
  assert.ok(lines.includes(`  updated: ${detail.updatedAt ?? ""}`));
  // Every state line the row's parenthetical enumerates, each only when the ledger holds it.
  assert.ok(lines.some((l) => /^  closed \d+[smhd] ago: abc1234$/.test(l)), "closed with its shas");
  assert.ok(
    lines.some((l) => l === `  closed upstream — last seen open ${humanAgo(NOW - 150_000, NOW)}`),
    "closed upstream with its last-seen instant",
  );
  assert.ok(lines.includes("  fixed by def5678901234"), "fixed by the full sha");
  assert.ok(lines.includes("  waiting for a push of aaa1111, bbb2222"));
  assert.ok(lines.some((l) => /^  queued \d+[smhd] ago$/.test(l)));
  assert.ok(lines.some((l) => /^  declined \d+[smhd] ago: not a bug$/.test(l)), "declined with its reason");
  assert.ok(lines.includes("  every mirroring entry is retired"));
  // The mirrored-heading list names file, section and heading.
  assert.ok(lines.includes("  mirrored by PLANS.md (Planned): Ship the renderer? (mirrors GitHub issue #7)"));
  // The body excerpt, indented under its label, each line kept.
  assert.ok(lines.includes("  body excerpt:"));
  assert.ok(lines.includes("    first line"));
  assert.ok(lines.includes("    second line"));
});

test("docs-cli-issues: the row's retired-mirror claim is mirrorStates' heading rule with retired entries named like any other", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-issues: the retired-mirror claim",
    /each backlog entry \(file, section and heading\) whose `### ` heading mirrors the issue read at the ledger's branch tip \(a retired entry is named like any other\)/,
  );
  const markdown = [
    "# Backlog",
    "",
    "## Planned",
    "",
    "### Ship the renderer? (mirrors GitHub issue #7)",
    "",
    "A body quoting mirrors GitHub issue #99 mirrors nothing — only headings count.",
    "",
    "## Done",
    "",
    "### Old cap? (mirrors GitHub issues #7, #8) — retired 2026-11-01 by the steward role",
    "",
  ].join("\n");
  const states = mirrorStates({ "PLANS.md": markdown });
  // A heading's `mirrors GitHub issue(s) #n` list keys every number it names.
  const forSeven = states.get(7) ?? [];
  assert.deepEqual(
    forSeven.map((e) => [e.file, e.section, e.heading]),
    [
      ["PLANS.md", "Planned", "Ship the renderer? (mirrors GitHub issue #7)"],
      ["PLANS.md", "Done", "Old cap? (mirrors GitHub issues #7, #8) — retired 2026-11-01 by the steward role"],
    ],
  );
  // The retired entry carries its stamp, and the detail view names it like any other: the same
  // `mirrored by <file> (<section>): <heading>` line, retired or not.
  assert.equal(forSeven[1]?.retired, true);
  assert.equal(forSeven[0]?.retired, false);
  assert.ok(!states.has(99), "a body quoting the phrase mirrors nothing");
  const retiredText = renderIssueDetail(
    { ...ledgerRowFor(7), position: 1 },
    1,
    NOW,
    [{ file: "PLANS.md", section: "Done", heading: "Old cap? (mirrors GitHub issues #7, #8) — retired 2026-11-01 by the steward role", retired: true }],
  );
  assert.ok(
    retiredText.includes("  mirrored by PLANS.md (Done): Old cap? (mirrors GitHub issues #7, #8) — retired 2026-11-01 by the steward role"),
    "a retired entry is named like any other",
  );
});

/** A minimal open row for the retired-mirror case's detail render. */
function ledgerRowFor(n: number): IssueRow {
  return {
    number: n,
    title: "Reclaim leaves a stale lock",
    url: `https://github.com/znation/proj/issues/${n}`,
    author: "outsider",
    trusted: false,
    mirrored: true,
    labels: [],
    updatedAt: new Date(NOW).toISOString(),
    position: 1,
  };
}

test("docs-cli-issues: the row's fixed-row claim is the summary fold and the standing banner both sparing a director-reported fix", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-issues: the fixed-row claim",
    /a row whose issue a director reported fixed is no longer counted as waiting to be mirrored — the standing banner and the fold both spare it/,
  );
  // The fold: a trusted, unmirrored open issue the ledger records as fixed is not `unmirrored`.
  const fixedLedger = {
    repo: "znation/proj",
    branch: "main",
    checkedAt: NOW,
    gh: "ok" as const,
    open: [
      issueRow(7, "Reclaim leaves a stale lock", { trusted: true }),
      issueRow(3, "Report totals drift", { trusted: true }),
    ],
    fixedIn: { "7": { sha: "def5678", at: NOW } },
  };
  const summary = githubIssuesSummary(fixedLedger as never, "tumwater");
  assert.equal(summary.unmirrored, 1, "only the unfixed trusted issue still waits");
  // The standing banner: over that summary's mirror-waiting count the banner still names the one
  // waiting issue; drop the fix record and the fold's count rises to 2 — the banner follows the
  // fold, so the fold sparing the row spares the banner.
  const alerts = buildGithubScanAlerts({ snap: { githubIssues: summary }, now: NOW });
  const mirror = alerts.find((a) => a.key === "github-mirror");
  assert.ok(mirror !== undefined, "the mirror-waiting banner prints for the unfixed issue");
  assert.match(mirror.detail, /1 open issue on znation\/proj is waiting for the director to mirror it/);
  const bothFixed = githubIssuesSummary(
    { ...fixedLedger, fixedIn: { "7": { sha: "def5678", at: NOW }, "3": { sha: "aaa1111", at: NOW } } } as never,
    "tumwater",
  );
  assert.equal(bothFixed.unmirrored, 0, "every trusted issue fixed leaves nothing waiting");
  assert.ok(
    !buildGithubScanAlerts({ snap: { githubIssues: bothFixed }, now: NOW }).some((a) => a.key === "github-mirror"),
    "with nothing waiting the banner prints no mirror clause",
  );
});

test("docs-cli-issues: the row's --json claim is issuesJson's payload shape with wasClosed, upstreamClosed and closedAt on their rows", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-issues: the --json claim",
    /`--json` prints `\{ read, repo, branch, checkedAt, gh, reason \(reason only when the gh probe was not ok\), issues: \[\.\.\.\] \}` — a mirror that has never been read prints `\{ read: false, repo, branch \}`, a closed issue's object carrying `wasClosed: true` and a lost one `upstreamClosed: true` with its `closedAt` instant/,
  );
  const ledger = ledgerFixture();
  const doc = issuesJson(issueRows(ledger as never), issuesHeader(ledger as never));
  // The payload's keys are exactly the six the row names, for an ok probe (the reason key only
  // appears when the probe was not ok).
  assert.deepEqual(Object.keys(doc).sort(), ["branch", "checkedAt", "gh", "issues", "read", "repo"]);
  assert.equal(doc.read, true);
  assert.equal(doc.repo, ledger.repo);
  assert.equal(doc.branch, ledger.branch);
  assert.equal(doc.checkedAt, ledger.checkedAt);
  assert.equal(doc.gh, ledger.gh);
  const issues = doc.issues as {
    number: number;
    position: number;
    wasClosed?: boolean;
    upstreamClosed?: boolean;
    closedAt?: number;
  }[];
  const closed = issues.find((i) => i.number === 9);
  const lost = issues.find((i) => i.number === 8);
  assert.equal(closed?.wasClosed, true, "a closed issue's object carries wasClosed: true");
  assert.equal(closed?.upstreamClosed, undefined, "and not upstreamClosed");
  assert.equal(lost?.upstreamClosed, true, "a lost one carries upstreamClosed: true");
  assert.equal(lost?.closedAt, NOW - 600_000, "with its closedAt instant");
  assert.equal(lost?.wasClosed, undefined, "and not wasClosed");
  // Through the command: the same document reaches stdout.
  const out = await expectOkAsync(() => cmdIssues(seededRoot(), ["--json"]));
  const served = JSON.parse(out.stdout) as Record<string, unknown>;
  assert.deepEqual(Object.keys(served).sort(), ["branch", "checkedAt", "gh", "issues", "read", "repo"]);
});

test("docs-cli-issues: the row's follow claim is the per-frame ledger re-read showing a landing scan and the --json refusal", async (t: TestContext) => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-issues: the follow claim",
    /`-f\/--follow` repaints the read every couple of seconds until Ctrl\+C or the process that started it exits, re-reading the ledger each frame so a scan that lands while it runs shows in the next repaint, and refuses `--json`/,
  );
  // "Every couple of seconds" is the one default cadence: followView's fixed constant, no knob.
  const follow = fileUnder(ROOT, "src/follow.ts");
  assert.match(follow, /const FOLLOW_VIEW_INTERVAL_MS = 2000;/);
  assert.match(follow, /seams\.intervalMs \?\? FOLLOW_VIEW_INTERVAL_MS/);
  // The per-frame re-read: the frame function reads the ledger file on every call, and the
  // repaint loop calls it per tick — so a ledger a scan lands between frames shows in the next.
  const query = fileUnder(ROOT, "src/cli/cli-query-commands.ts");
  assert.match(query, /const readIssues = \(\): \{[^}]*\} => \{\s*const ledger = readGithubIssues\(root\);/);
  assert.match(query, /await followView\(renderIssuesFrame, seams\);/);
  // Behaviorally: drive the follow on the mock clock, land a scan between frames, and the next
  // repaint carries it — the shape test/fixtures/follow-fixtures.ts's driveFollowedView drives
  // the family's follows in.
  const repo = makeRepo();
  await initProject(repo, "docs-cli-issues follow");
  writeFileDeep(
    githubIssuesPath(repo),
    JSON.stringify({
      repo: "znation/proj",
      branch: "main",
      checkedAt: Date.now(),
      gh: "ok",
      open: [issueRow(1, "First issue")],
    }),
  );
  const intervalMs = 5;
  const parent = { value: 4242 };
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: Date.now() });
  const cap = captureStdout();
  const promise = cmdIssues(repo, ["-f"], { ppid: () => parent.value, intervalMs, tty: false });
  try {
    // Wait in real time for the first frame: it renders from microtasks, before the mock
    // intervals exist.
    let out = cap.out();
    for (let i = 0; i < 3000 && out === ""; i++) {
      await sleep(10);
      out = cap.out();
    }
    assert.notEqual(out, "", "the first frame rendered");
    assert.match(out, /#1 — First issue/);
    assert.doesNotMatch(out, /#2 — Second issue/);
    // A scan lands while the follow runs: the next ledger write shows in the next repaint.
    writeFileDeep(
      githubIssuesPath(repo),
      JSON.stringify({
        repo: "znation/proj",
        branch: "main",
        checkedAt: Date.now(),
        gh: "ok",
        open: [issueRow(1, "First issue"), issueRow(2, "Second issue")],
      }),
    );
    parent.value = 1;
    t.mock.timers.tick(intervalMs); // retired-name-ok: node:test mock clock
    await promise;
    const frames = cap.out().split("\n\n").filter((f) => f.trim() !== "");
    const last = frames[frames.length - 1] ?? "";
    assert.match(last, /#2 — Second issue/, "the landed scan shows in the next repaint");
  } finally {
    parent.value = 1;
    t.mock.timers.tick(intervalMs); // retired-name-ok: node:test mock clock
    try {
      await promise;
    } catch {
      // The follow failed; whatever it printed is already captured.
    }
    t.mock.timers.reset();
    cap.restore();
  }
  // And the follow refuses --json, before any frame: the shared rival sentence names the view.
  const stderr = await expectFailAsync(() =>
    cmdIssues(repo, ["-f", "--json"], { ppid: () => 4242, intervalMs: 5 }),
  );
  assert.match(stderr, /issues --json prints one document; -f\/--follow repaints a live view — drop one of them/);
});

test("docs-cli-issues: the row's gh-free claim is the ledger-only read that works with gh nowhere on PATH", async () => {
  const row = rowText();
  const m = quotedClaim(
    row,
    "docs-cli-issues: the gh-free claim",
    /read from `\.tumwater\/state\/github-issues\.json` and never by calling `gh`, so it works with `gh` nowhere on `PATH`/,
  );
  assert.ok(m[0].includes(".tumwater/state/github-issues.json"), "the row names the ledger path");
  // The read goes through the ledger file alone: with an empty PATH the same list prints, and
  // the command's only gh path is the --scan branch, which builds the runner inside it.
  const root = seededRoot();
  const realPath = process.env.PATH;
  process.env.PATH = "";
  try {
    const out = await expectOkAsync(() => cmdIssues(root, []));
    assert.match(out.stdout, /^github issues — znation\/proj \(main\): 3 open, 1 closed by tumwater, 2 closed upstream, checked /);
    assert.match(out.stdout, /\n1\. #3 — Report totals drift — untrusted, not mirrored, updated /);
  } finally {
    process.env.PATH = realPath;
  }
  const query = fileUnder(ROOT, "src/cli/cli-query-commands.ts");
  assert.match(query, /if \(rest\.includes\("--scan"\)\) \{[\s\S]*?ghRunner\(envPath\(\)\)/);
});

test("docs-cli-issues: the row's --scan refusals are the exact three sentences the scan path answers", async () => {
  const row = rowText();
  const follow = quotedClaim(
    row,
    "docs-cli-issues: the --scan follow refusal",
    /it refuses `-f\/--follow` \(`([^`]+)`\)/,
  );
  const off = quotedClaim(
    row,
    "docs-cli-issues: the --scan disabled refusal",
    /a disabled mirror \(`([^`]+)`\)/,
  );
  const noRemote = quotedClaim(
    row,
    "docs-cli-issues: the --scan no-remote refusal",
    /a project with no GitHub remote \(`([^`]+)`\)/,
  );
  const followSentence = firstCapture(follow);
  const offSentence = firstCapture(off);
  const remoteSentence = firstCapture(noRemote);
  // The follow rival: a ready repo, so the refusal is the follow one — the doc's exact sentence
  // under fail()'s `tumwater: ` prefix.
  const ready = await issuesRepo("docs-cli-issues scan follow");
  const followErr = await expectFailAsync(() => cmdIssues(ready, ["--scan", "-f"]));
  assert.equal(followErr.trim(), `tumwater: ${followSentence}`);
  // The disabled mirror: the config's own key named in the sentence, and no ledger written.
  const disabled = await issuesRepo("docs-cli-issues scan disabled");
  writeFileDeep(path.join(disabled, "tumwater.json"), JSON.stringify({ githubIssues: { enabled: false } }));
  const offErr = await expectFailAsync(() => cmdIssues(disabled, ["--scan"]));
  assert.equal(offErr.trim(), `tumwater: ${offSentence}`);
  assert.ok(!fs.existsSync(githubIssuesPath(disabled)), "a disabled mirror scans nothing");
  // No GitHub remote: the initialized repo pushes nowhere, so the mirror has nothing to read.
  const remoteless = await issuesRepo("docs-cli-issues scan no remote");
  const remoteErr = await expectFailAsync(() => cmdIssues(remoteless, ["--scan"]));
  assert.equal(remoteErr.trim(), `tumwater: ${remoteSentence}`);
  assert.ok(!fs.existsSync(githubIssuesPath(remoteless)), "no remote creates no ledger");
});

test("docs-cli-issues: the row's probe-failure claim is the --scan read failing with the scan's own stored reason and printing no list", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-issues: the probe-failure claim",
    /a scan whose `gh` probe was not ok fails with the scan's own reason line and prints no list/,
  );
  // A ready repo with a GitHub remote and a fake gh whose auth probe fails: the scan stores the
  // unauthenticated state and its reason, and the command fails with that stored reason — the
  // sentence the fake gh's own failure produced, not a paraphrase — printing no list.
  const repo = await issuesRepo("docs-cli-issues scan probe");
  sh(repo, "git", "remote", "add", "origin", "https://github.com/znation/proj.git");
  const bin = path.join(repo, ".tumwater", "fake-bin");
  fs.mkdirSync(bin, { recursive: true });
  writeScript(
    path.join(bin, "gh"),
    ['if [ "$1" = "--version" ]; then echo "gh version 2.60.0"; exit 0; fi', "exit 1"].join("\n"),
  );
  const realPath = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${realPath ?? ""}`;
  try {
    const out = await attemptAsync(() => cmdIssues(repo, ["--scan"]));
    assert.ok(out.exited, "the failed probe fails the read");
    assert.equal(out.code, 1);
    // The reason the command fails with is the one the scan stored in the ledger it wrote.
    const ledger = JSON.parse(fs.readFileSync(githubIssuesPath(repo), "utf8")) as {
      gh: string;
      reason: string;
    };
    assert.equal(ledger.gh, "unauthenticated", "the fake gh's failing auth probe reads unauthenticated");
    assert.ok(ledger.reason !== "", "the scan stored a reason");
    // The command fails with the reason the scan stored — under fail()'s `tumwater: ` prefix —
    // the sentence the fake gh's own failure produced, not a paraphrase.
    assert.equal(out.stderr.trim(), `tumwater: ${ledger.reason}`);
    assert.ok(!out.stdout.includes("github issues —"), "the failed scan prints no list");
  } finally {
    process.env.PATH = realPath;
  }
});

test("docs-cli-issues: the row's dashboard claim is the endpoints' whole-mirror counts, state refusal and CLI-shared miss sentence", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-issues: the dashboard state claim",
    /refusing any other as `state must be one of open, closed, lost \(got "…"\)`/,
  );
  assert.ok(
    rowText().includes(`state must be one of ${[...ISSUE_STATES].join(", ")}`),
    "the row names the three states the CLI's flags take",
  );
  assert.deepEqual(ISSUE_STATES.filter(isIssueState), ["open", "closed", "lost"]);
  assert.equal(isIssueState("openn"), false);
  assert.equal(isIssueState("zzzz"), false);
  const root = seededRoot();
  // The state filter answers with the CLI's own filter, and the reply carries the whole mirror's
  // counts beside the kept rows — never a count of the kept rows.
  const list = await captureJson((res) => handleIssuesList(new URLSearchParams("state=closed"), res, root));
  assert.equal(list.captured.status, 200);
  const listData = list.data as {
    read: boolean;
    issues: { position: number; number: number; wasClosed?: boolean }[];
    openCount: number;
    closedCount: number;
    upstreamClosedCount: number;
    empty: boolean;
    state: string;
  };
  assert.equal(listData.read, true);
  assert.deepEqual(
    listData.issues.map((i) => [i.position, i.number]),
    [[4, 9]],
    "the kept row keeps its whole-list position",
  );
  assert.equal(listData.openCount, 3);
  assert.equal(listData.closedCount, 1);
  assert.equal(listData.upstreamClosedCount, 2);
  assert.equal(listData.empty, false);
  assert.equal(listData.state, "closed");
  // Any other state is refused with the row's sentence and no list sent.
  const refusal = await captureJson((res) => handleIssuesList(new URLSearchParams("state=zzzz"), res, root));
  assert.equal(refusal.captured.status, 400);
  assert.deepEqual(Object.keys(refusal.data as object), ["error"], "no list sent with the refusal");
  assert.deepEqual(refusal.data as { error: string }, { error: `state must be one of open, closed, lost (got "zzzz")` });
  // The detail endpoint states a position off the list through the same sentence the CLI's
  // --show fails with — one miss rule, both surfaces.
  const ledger = ledgerFixture();
  const count = issueRows(ledger as never).length;
  const cliMiss = issueAtPosition(ledger as never, 99);
  assert.ok("message" in cliMiss);
  const showMiss = await captureJson((res) => handleIssuesShow(new URLSearchParams("position=99"), res, root));
  assert.equal(showMiss.captured.status, 200);
  assert.deepEqual(showMiss.data, { ok: false, message: cliMiss.message });
  assert.equal(
    cliMiss.message,
    `no GitHub issue at position 99 (github issues mirror holds ${count} issues) — valid: 1-${count}`,
  );
  // A hit answers the position, number, title and the CLI's own detail text.
  const showHit = await captureJson((res) => handleIssuesShow(new URLSearchParams("position=1"), res, root));
  const hit = showHit.data as { position: number; number: number; title: string; text: string };
  assert.equal(hit.position, 1);
  assert.equal(hit.number, 3);
  assert.equal(hit.title, "Report totals drift");
  assert.match(hit.text, /^issue 1: #3 — Report totals drift/);
  // The card never calls gh: with a ledger whose probe was not ok the endpoint still answers
  // 200 from the file alone, and its handler module imports no gh runner or scan.
  const ghRoot = tmpdir();
  writeFileDeep(
    githubIssuesPath(ghRoot),
    JSON.stringify({ ...ledgerFixture(), gh: "missing", reason: "gh is not installed or cannot run" }),
  );
  const ghList = await captureJson((res) => handleIssuesList(new URLSearchParams("state=open"), res, ghRoot));
  assert.equal(ghList.captured.status, 200);
  assert.equal((ghList.data as { gh: string }).gh, "missing");
  const guiSrc = fileUnder(ROOT, "src/gui/gui-issues-commands.ts");
  const imports = guiSrc.split("\n").filter((l) => l.startsWith("import"));
  assert.ok(
    !imports.some((l) => /gh\.js|issue-scan/.test(l)),
    "the endpoint module imports no gh runner or scan — it reads the ledger file alone",
  );
});

test("docs-cli-issues: the row's View-button claim is the card's per-row read of the show endpoint", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-issues: the View-button claim",
    /each card row carries a View button that reads that issue's whole detail through GET \/api\/issues-show\?position=<n> — the browser twin of `--show <n>`, answering the same position numbering and, for a position off the list, the same miss sentence in `\{ ok: false, message \}` rather than an empty panel/,
  );
  // The card's every row carries the View button keyed by its whole-list position, and the click
  // reads the show endpoint with that position — the browser twin of `--show <n>`.
  assert.ok(GUI_CLIENT_SETTINGS_CARDS_JS.includes("data-action='issues-view'"));
  assert.ok(GUI_CLIENT_SETTINGS_CARDS_JS.includes("issues-view' data-position='"), "every row's View button carries its position");
  assert.ok(GUI_CLIENT_SETTINGS_CARDS_JS.includes('"/api/issues-show"'));
  assert.ok(GUI_CLIENT_SETTINGS_CARDS_JS.includes('path + "?position="'), "the click reads the show endpoint with the position");
  // The miss shape the endpoint answers for a position off the list ({ ok: false, message }) is
  // the shape the card's row slot renders — the server's own sentence, not an empty panel.
  assert.ok(
    GUI_CLIENT_SETTINGS_CARDS_JS.includes("d.ok === false"),
    "the card keeps the row open with the server's own sentence",
  );
});
