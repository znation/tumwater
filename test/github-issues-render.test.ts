import test from "node:test";
import assert from "node:assert/strict";
import {
  grepIssueRows,
  issueAtPosition,
  issueRowAt,
  issueRows,
  issuesHeader,
  renderIssueDetail,
  renderIssues,
  stateIssueRows,
} from "../src/github/github-issues-render.js";
import type { GithubIssuesLedger } from "../src/github/github-issues-state.js";

// The issues render module, unit-level: the arms the CLI test drives end-to-end are not
// re-asserted here; these cover the branches a hand-built ledger reaches more directly — the
// fold of the ledger's optional state maps onto its rows, a row whose timestamp is not a date,
// and the position rule shared by the list and the detail view.

const T = "2026-11-20T12:00:00.000Z";
const NOW = Date.parse(T);
const DAY_MS = 86_400_000;

function ledger(extra: Partial<GithubIssuesLedger> = {}): GithubIssuesLedger {
  return {
    repo: "znation/proj",
    branch: "main",
    checkedAt: Date.parse(T),
    gh: "ok",
    open: [
      {
        number: 10,
        title: "Ten",
        url: "https://github.com/znation/proj/issues/10",
        author: "zach",
        trusted: true,
        mirrored: false,
        labels: ["plan"],
        updatedAt: T,
      },
      {
        number: 2,
        title: "Two",
        url: "https://github.com/znation/proj/issues/2",
        author: "bot",
        trusted: false,
        mirrored: true,
        labels: [],
        updatedAt: "not-a-date",
      },
    ],
    ...extra,
  };
}

test("issueRows lists the closed rows last, positioned past the open ones, and flags them", () => {
  // Closed rows are appended after every open row, so a closed issue keeps its place in the list
  // however low its number is, and `wasClosed` is what separates it from an open issue that still
  // carries a stale `closed` marker after a reopen.
  const closedAt = NOW - 3 * DAY_MS;
  const l = ledger({
    open: [ledger().open[0]!],
    closedRows: [{ ...ledger().open[0]!, number: 9, title: "Closed nine", updatedAt: new Date(closedAt).toISOString() }],
    closed: { "9": { at: closedAt, shas: ["sha9999"] } },
  });
  const rows = issueRows(l);
  assert.deepEqual(
    rows.map((r) => [r.position, r.number]),
    [
      [1, 10],
      [2, 9],
    ],
    "open first ascending by number, then the closed rows ascending among themselves",
  );
  assert.equal(rows[0]!.wasClosed, undefined, "an open row carries no wasClosed");
  assert.equal(rows[1]!.wasClosed, true);
  assert.equal(rows[1]!.closed?.at, closedAt, "the closed row keeps the ledger's close marker");
  const text = renderIssues(rows, issuesHeader(l), NOW);
  assert.match(text, /^2\. #9 — Closed nine — trusted, not mirrored, closed 3d ago$/m, "a closed row reads as closed");
  assert.match(text, /^1\. #10 — Ten — trusted, not mirrored, updated 0s ago$/m, "an open row still reads as updated");
  assert.match(text, /^github issues — znation\/proj \(main\): 1 open, 1 closed by tumwater, checked 0s ago$/m, "the header counts both");
});

test("an open row whose issue still carries a closed marker is not flagged and reads as updated", () => {
  // A reopen: the scan lists the issue again, the close marker survives, and the row must not read
  // as closed — only a row from `closedRows` does.
  const l = ledger({
    closed: { "10": { at: NOW - 3 * DAY_MS, shas: ["sha1111"] } },
  });
  const row = issueRows(l).find((r) => r.number === 10)!;
  assert.equal(row.wasClosed, undefined);
  assert.equal(row.closed?.at, NOW - 3 * DAY_MS);
  const text = renderIssues(issueRows(l), issuesHeader(l), NOW);
  assert.match(text, /^2\. #10 — Ten — trusted, not mirrored, updated 0s ago$/m);
  assert.ok(!(text.includes(", closed by tumwater,")), "no closed rows on record, so the header names none");
});

test("the header counts the closed rows the ledger holds, and a foreign closedRows counts none", () => {
  const l = ledger({ closedRows: [{ ...ledger().open[0]!, number: 4 }, { ...ledger().open[0]!, number: 5 }] });
  assert.equal(issuesHeader(l).closedCount, 2);
  assert.equal(issuesHeader(ledger()).closedCount, 0, "a ledger with no closedRows key holds none");
  // A hand-edited closedRows that is not a list reads as no closed rows rather than throwing.
  const foreign = { ...ledger(), closedRows: "nope" } as unknown as GithubIssuesLedger;
  assert.equal(issuesHeader(foreign).closedCount, 0);
});

test("the header's counts are the ledger's, so a filtered frame restates nothing", () => {
  // `--grep` filters rows but numbers them by their whole-list position, and `-f/--follow`
  // re-renders each frame over a fresh read. So the header's two counts come from the ledger, and
  // a frame that kept one of the two lists cannot mix it with the other. The ledger here holds two
  // open issues (#10, #2) and one closed row (#9); the filter keeps only #10.
  const l = ledger({
    closedRows: [{ ...ledger().open[0]!, number: 9, title: "Closed nine" }],
  });
  const kept = grepIssueRows(issueRows(l), "TEN");
  assert.deepEqual(kept.map((r) => [r.position, r.number]), [[2, 10]], "the kept row keeps its whole-list position");
  const text = renderIssues(kept, issuesHeader(l), NOW);
  assert.match(
    text,
    /^github issues — znation\/proj \(main\): 2 open, 1 closed by tumwater, checked 0s ago$/m,
    "the filtered frame names the ledger's open count, not its kept-row count",
  );
  assert.match(text, /^2\. #10 — Ten — trusted, not mirrored, updated 0s ago$/m, "the kept row is listed");
  assert.ok(!(text.includes("Two")) && !(text.includes("Closed nine")), "the filtered-out issues never appear");
});

test("issueRows numbers the open list ascending by issue number and folds every state map in", () => {
  const rows = issueRows(
    ledger({
      queued: { "2": { at: 1_700_000_000_000, updatedAt: T } },
      declined: { "10": { at: 1_700_000_100_000, updatedAt: T, reason: "already planned" } },
      fixedIn: { "2": { sha: "abc1234", at: 1_700_000_200_000 } },
      closed: { "10": { at: 1_700_000_300_000, shas: ["def5678"] } },
      waitingPush: { "10": ["aaa1111"] },
      retiredOnly: [10],
    }),
  );
  assert.deepEqual(
    rows.map((r) => [r.position, r.number]),
    [
      [1, 2],
      [2, 10],
    ],
    "ascending by number, numbered from 1",
  );
  assert.equal(rows[0]!.queuedAt, 1_700_000_000_000);
  assert.equal(rows[0]!.fixedIn, "abc1234");
  assert.deepEqual(rows[1]!.closed, { at: 1_700_000_300_000, shas: ["def5678"] });
  assert.deepEqual(rows[1]!.waitingPush, ["aaa1111"]);
  assert.equal(rows[1]!.retiredOnly, true);
  assert.equal(rows[1]!.reason, "already planned");
});

test("issueRows omits every state key the ledger does not hold, and an empty waitingPush", () => {
  const rows = issueRows(ledger({ waitingPush: { "2": [] } }));
  for (const r of rows) {
    assert.ok(!("closed" in r) && !("queuedAt" in r) && !("reason" in r) && !("fixedIn" in r) && !("retiredOnly" in r));
  }
  assert.ok(!("waitingPush" in rows[0]!), "a state map holding no shas states nothing");
});

test("the list names a row whose updatedAt is not a date as updated unknown", () => {
  const l = ledger();
  const text = renderIssues(issueRows(l), issuesHeader(l), Date.parse(T));
  assert.match(text, /^1\. #2 — Two — untrusted, mirrored, updated unknown$/m, "a foreign timestamp is stated, not NaN");
});

test("the header states a non-ok gh probe with its reason and drops the reason when gh is ok", () => {
  const ok = ledger();
  assert.ok(!("reason" in issuesHeader(ok)), "an ok probe carries no reason");
  const off = ledger({ gh: "missing", reason: "gh is not installed", open: [] });
  const text = renderIssues(issueRows(off), issuesHeader(off), Date.parse(T));
  assert.equal(text, "github issues — znation/proj (main): 0 open, checked 0s ago\ngh missing: gh is not installed");
});

test("grepIssueRows keeps whole-list positions and issueRowAt addresses the unfiltered list", () => {
  const rows = issueRows(ledger());
  const kept = grepIssueRows(rows, "TEN");
  assert.deepEqual(
    kept.map((r) => [r.position, r.number]),
    [[2, 10]],
    "the kept row keeps the position the full list gives it",
  );
  assert.deepEqual(
    grepIssueRows(rows, "0").map((r) => r.number),
    [10],
    "a numeric pattern matches the issue number as a substring",
  );
  assert.deepEqual(grepIssueRows(rows, "nothing"), []);
  assert.equal(issueRowAt(ledger(), 1)!.number, 2);
  assert.equal(issueRowAt(ledger(), 3), null, "past the end");
  assert.equal(issueRowAt(ledger(), 0), null, "below 1");
});

test("stateIssueRows splits on wasClosed, not on a stale closed marker, keeping positions", () => {
  // #2 sits in closedRows and #10 is open but still carries the `closed` marker a reopen leaves
  // behind. Filtering on that marker instead of `wasClosed` would drop #10 from "open" and put it
  // in "closed"; the closed subset keeps #2's whole-list position 2, not a renumbered 1.
  const closedAt = NOW - 3 * DAY_MS;
  const l = ledger({
    open: [ledger().open[0]!],
    closed: { "10": { at: closedAt, shas: ["abc1234"] } },
    closedRows: [ledger().open[1]!],
  });
  const rows = issueRows(l);
  assert.deepEqual(
    stateIssueRows(rows, "closed").map((r) => [r.position, r.number]),
    [[2, 2]],
    "the closed subset keeps the whole-list position",
  );
  const openRows = stateIssueRows(rows, "open");
  assert.deepEqual(openRows.map((r) => r.number), [10], "a reopened issue stays in the open subset despite its closed marker");
  assert.deepEqual(stateIssueRows(openRows, "closed"), [], "the subsets do not overlap");
  assert.equal(openRows.length + stateIssueRows(rows, "closed").length, rows.length, "and together they are the list");
});

test("stateIssueRows keeps a lost row out of --open and --closed and alone under --lost", () => {
  // The third state, and the rule the two older ones now share: a row from `upstreamClosed` is
  // neither still open nor closed by tumwater, so it answers none of the older filters and its own
  // alone. The positions come from the whole list — open #10, closed #9, lost #8 and #12 — so
  // the lost subset keeps those whole-list positions 3 and 4, not a renumbered 1 and 2.
  const closedAt = NOW - 3 * DAY_MS;
  const l = ledger({
    open: [ledger().open[0]!],
    closedRows: [{ ...ledger().open[1]!, number: 9, title: "Closed nine", updatedAt: new Date(closedAt).toISOString() }],
    closed: { "9": { at: closedAt, shas: ["abc1234"] } },
    upstreamClosed: [
      { ...ledger().open[1]!, number: 8, title: "Lost eight", closedAt },
      { ...ledger().open[0]!, number: 12, title: "Lost twelve", closedAt },
    ],
  });
  const rows = issueRows(l);
  const subset = (state: "open" | "closed" | "lost") => stateIssueRows(rows, state).map((r) => [r.position, r.number]);
  assert.deepEqual(subset("lost"), [[3, 8], [4, 12]], "the lost rows, at their whole-list positions");
  assert.deepEqual(subset("closed"), [[2, 9]], "a lost row is not a row tumwater closed");
  assert.deepEqual(subset("open"), [[1, 10]], "and not an issue the mirror still holds");
  assert.equal(
    subset("open").length + subset("closed").length + subset("lost").length,
    rows.length,
    "the three states are the whole list, disjoint",
  );
});

test("stateIssueRows keeps a lost upstream row out of both the open and closed subsets", () => {
  // A lost issue is neither open nor closed by tumwater, so --open must not show it: the docs
  // promise the issues still open, and the unfiltered read lists it in its own trailing group.
  const base = ledger().open[0]!;
  const l = ledger({ open: [base], upstreamClosed: [{ ...base, number: 8, closedAt: NOW }] });
  const rows = issueRows(l);
  assert.deepEqual(stateIssueRows(rows, "open").map((r) => r.number), [10], "only the live issue is open");
  assert.deepEqual(stateIssueRows(rows, "closed"), [], "and none were closed by tumwater");
});


test("renderIssueDetail names only the states the ledger holds and prints the excerpt verbatim", () => {
  const l = ledger({
    declined: { "10": { at: Date.parse(T), updatedAt: T, reason: "already planned" } },
    open: [
      { ...ledger().open[0]!, bodyExcerpt: "line one\nline two" },
    ],
  });
  const row = issueRowAt(l, 1)!;
  const detail = renderIssueDetail(row, 1, Date.parse(T));
  assert.ok(detail.startsWith("issue 1: #10 — Ten\n"), detail);
  assert.ok(detail.includes("labels: plan"));
  assert.ok(detail.includes("declined 0s ago: already planned"));
  assert.ok(detail.includes("body excerpt:\n    line one\n    line two"), "the excerpt keeps its lines");
  assert.ok(!detail.includes("queued"), "no line for a state the ledger lacks");
  assert.ok(!detail.includes("closed"), "no close line for an issue the ledger never closed");
});

test("issueRows appends the upstream rows last, positioned past the closed ones, and flags them", () => {
  // Three lists, one numbering: open first ascending, then the issues tumwater closed, then the
  // issues GitHub stopped listing. `upstreamClosed` is what marks the last group — never
  // `wasClosed`, which means tumwater closed it and prints `closed <ago>`.
  const closedAt = NOW - 3 * DAY_MS;
  const base = ledger().open[0]!;
  const l = ledger({
    open: [base],
    closedRows: [{ ...base, number: 9, title: "Closed nine", updatedAt: new Date(closedAt).toISOString() }],
    upstreamClosed: [
      { ...base, number: 8, title: "Lost eight", updatedAt: new Date(closedAt).toISOString(), closedAt },
      { ...base, number: 10, title: "Ten", updatedAt: new Date(closedAt).toISOString(), closedAt },
    ],
  });
  const rows = issueRows(l);
  assert.deepEqual(
    rows.map((r) => [r.position, r.number]),
    [
      [1, 10],
      [2, 9],
      [3, 8],
      [4, 10],
    ],
    "each list stays ascending and the positions run across all three",
  );
  assert.equal(rows[2]!.upstreamClosed, true);
  assert.equal(rows[2]!.wasClosed, undefined, "a lost issue is not marked as one tumwater closed");
  assert.equal(rows[1]!.upstreamClosed, undefined, "and a closed row is not marked as lost");
  assert.equal(rows[2]!.closedAt, closedAt, "the row keeps the scan instant the ledger recorded");
});

test("the header counts the upstream rows above zero only, and a foreign upstreamClosed counts none", () => {
  const closedAt = NOW - DAY_MS;
  const base = ledger().open[0]!;
  const l = ledger({
    upstreamClosed: [
      { ...base, number: 8, closedAt },
      { ...base, number: 10, title: "Ten", closedAt },
    ],
  });
  assert.equal(issuesHeader(l).upstreamClosedCount, 2);
  assert.equal(issuesHeader(ledger()).upstreamClosedCount, 0, "a ledger with no such key holds none");
  const foreign = { ...ledger(), upstreamClosed: "nope" } as unknown as GithubIssuesLedger;
  assert.equal(issuesHeader(foreign).upstreamClosedCount, 0);
  const text = renderIssues(issueRows(l), issuesHeader(l), NOW);
  assert.match(
    text,
    /^github issues — znation\/proj \(main\): 2 open, 2 closed upstream, checked 0s ago$/m,
    "the header names the upstream segment and no closed-by-tumwater segment",
  );
});

test("a lost issue reads as last seen open, never as closed, and says so when the instant is foreign", () => {
  const closedAt = NOW - 3 * DAY_MS;
  const base = ledger().open[0]!;
  const l = ledger({
    open: [],
    upstreamClosed: [
      { ...base, number: 8, title: "Lost eight", updatedAt: new Date(closedAt).toISOString(), closedAt },
      { ...base, number: 9, title: "Lost nine", updatedAt: "not-a-date" },
    ],
  });
  const text = renderIssues(issueRows(l), issuesHeader(l), NOW);
  assert.match(text, /^1\. #8 — Lost eight — trusted, not mirrored, last seen open 3d ago$/m);
  assert.match(text, /^2\. #9 — Lost nine — trusted, not mirrored, last seen unknown$/m);
  assert.ok(!/, closed \d/m.test(text), "no age segment claims a close tumwater cannot back");
});

test("the list ages a lost row's last-seen phrase from closedAt, not the issue's updatedAt", () => {
  // The scan keeps the row's original GitHub updatedAt and stamps closedAt: now, so on a real
  // ledger the two differ. The phrase names the instant the last listing saw it open — closedAt —
  // and must agree with the detail view and the JSON, not age from the issue's last content update.
  const closedAt = NOW - 3 * DAY_MS;
  const updatedAt = NOW - 5 * DAY_MS;
  const base = ledger().open[0]!;
  const l = ledger({
    open: [],
    upstreamClosed: [{ ...base, number: 8, title: "Lost eight", updatedAt: new Date(updatedAt).toISOString(), closedAt }],
  });
  const text = renderIssues(issueRows(l), issuesHeader(l), NOW);
  assert.match(
    text,
    /^1\. #8 — Lost eight — trusted, not mirrored, last seen open 3d ago$/m,
    "the list ages from closedAt (3d), not updatedAt (5d)",
  );
  assert.ok(!text.includes("5d ago"), "the list never prints the issue's updatedAt age for a lost row");
  // The detail view of the same row reads the same phrase from the same clock.
  const detail = renderIssueDetail(issueRowAt(l, 1)!, 1, NOW);
  assert.ok(detail.includes("closed upstream — last seen open 3d ago"), detail);
});

test("the detail of a lost issue names the loss and its last-seen instant, with no close line", () => {
  const closedAt = NOW - 3 * DAY_MS;
  const base = ledger().open[0]!;
  const l = ledger({
    open: [],
    upstreamClosed: [{ ...base, number: 8, title: "Lost eight", updatedAt: new Date(closedAt).toISOString(), closedAt }],
  });
  const row = issueRowAt(l, 1)!;
  const detail = renderIssueDetail(row, 1, NOW);
  assert.ok(detail.startsWith("issue 1: #8 — Lost eight\n"), detail);
  assert.ok(detail.includes("  closed upstream — last seen open 3d ago"), detail);
  assert.ok(!/^  closed \d/m.test(detail), "a lost issue states no close tumwater cannot back");
  assert.ok(!detail.includes("queued") && !detail.includes("waiting for a push"), "and no other state line");
});

test("issueAtPosition answers the issue the whole list numbers at that position", () => {
  // The rule both detail front ends share: position N of the whole list, closed and lost rows
  // included, whatever filter the caller's list happened to carry.
  const l = ledger({
    closedRows: [{ ...ledger().open[0]!, number: 9, title: "Closed nine" }],
    upstreamClosed: [{ ...ledger().open[0]!, number: 8, title: "Lost eight" }],
  });
  const hit = issueAtPosition(l, 3);
  assert.ok("row" in hit);
  assert.deepEqual([hit.row.position, hit.row.number], [3, 9], "position 3 is the closed row, not an open one");
  const lost = issueAtPosition(l, 4);
  assert.ok("row" in lost);
  assert.equal(lost.row.number, 8, "a lost issue is addressed past the closed rows");
});

test("issueAtPosition's miss names the whole list count and its valid range on both front ends", () => {
  // The same sentence the CLI fails with and the dashboard endpoint answers with (INV-DE6): it
  // counts the whole mirror — the closed and lost rows as well as the open ones the scan listed —
  // and names the range, so a miss can never be read as a filtered list's positions.
  const l = ledger({
    closedRows: [{ ...ledger().open[0]!, number: 9, title: "Closed nine" }],
    upstreamClosed: [{ ...ledger().open[0]!, number: 8, title: "Lost eight" }],
  });
  const miss = issueAtPosition(l, 5);
  assert.ok("message" in miss);
  assert.equal(
    miss.message,
    "no GitHub issue at position 5 (github issues mirror holds 4 issues) — valid: 1-4",
  );
  // Below the list: position 0 and a negative position are misses, and a miss never carries a row.
  assert.ok("message" in issueAtPosition(l, 0));
  assert.ok("message" in issueAtPosition(l, -1));
});

test("issueAtPosition of a mirror never read is the empty mirror's miss, creating nothing", () => {
  // A null ledger is what readGithubIssues returns when no ledger file exists — the same stance
  // the list endpoint takes for it. The miss names 0 issues and states no range.
  const miss = issueAtPosition(null, 1);
  assert.ok("message" in miss);
  assert.equal(miss.message, "no GitHub issue at position 1 (github issues mirror holds 0 issues)");
});

test("renderIssueDetail names each mirroring entry after the state lines and before the excerpt", () => {
  const l = ledger();
  const row = issueRowAt(l, 1)!;
  const mirrors = [
    { file: "BUGS.md", section: "Open", heading: "Heap OOM (mirrors GitHub issue #10)", retired: false },
    { file: "PLANS-DONE.md", section: "Done", heading: "Ship the fix (mirrors GitHub issue #10) — done 2026-12-01", retired: false },
  ];
  const withExcerpt = { ...row, bodyExcerpt: "line one" };
  const detail = renderIssueDetail(withExcerpt, 1, NOW, mirrors);
  const stateIdx = detail.indexOf("mirrored by");
  assert.ok(stateIdx !== -1, detail);
  assert.ok(detail.includes("  mirrored by BUGS.md (Open): Heap OOM (mirrors GitHub issue #10)\n  mirrored by PLANS-DONE.md (Done): Ship the fix (mirrors GitHub issue #10) — done 2026-12-01\n"), detail);
  assert.ok(detail.indexOf("mirrored by") < detail.indexOf("body excerpt:"), "the mirror lines precede the excerpt");
  assert.equal(renderIssueDetail(row, 1, NOW), renderIssueDetail(row, 1, NOW, []), "no mirrors renders byte-identically");
});

test("a fixed open row names fixed before its age; closed and lost rows keep their text", () => {
  const T = "2026-11-20T12:00:00.000Z";
  const NOW = Date.parse(T);
  const l = ledger({
    fixedIn: { "10": { sha: "abc1234", at: NOW } },
  });
  const text = renderIssues(issueRows(l), issuesHeader(l), NOW);
  assert.match(text, /^2\. #10 — Ten — trusted, not mirrored, fixed, updated 0s ago$/m);
  assert.match(text, /^1\. #2 — Two — untrusted, mirrored, updated unknown$/m, "an untrusted mirrored row without fixedIn keeps today's text");

  const withClosedRow = ledger({
    open: [ledger().open[0]!],
    closedRows: [{ ...ledger().open[0]!, number: 9, title: "Closed nine", updatedAt: T }],
    fixedIn: { "9": { sha: "zzz9999", at: NOW } },
  });
  const text2 = renderIssues(issueRows(withClosedRow), issuesHeader(withClosedRow), NOW);
  assert.match(text2, /^2\. #9 — Closed nine — trusted, not mirrored, closed 0s ago$/m, "a closed row keeps its text even with fixedIn");

  const withLostRow = ledger({
    open: [ledger().open[0]!],
    upstreamClosed: [{ ...ledger().open[0]!, number: 8, title: "Lost eight", closedAt: NOW }],
    fixedIn: { "8": { sha: "yyy8888", at: NOW } },
  });
  const text3 = renderIssues(issueRows(withLostRow), issuesHeader(withLostRow), NOW);
  assert.match(text3, /^2\. #8 — Lost eight — trusted, not mirrored, last seen open 0s ago$/m, "a lost row keeps its text even with fixedIn");
});
