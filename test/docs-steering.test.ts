import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { HELP, helpStanzas } from "../src/cli/cli-help.js";
import { GITHUB_ISSUES_KEYS } from "../src/config/config-schema.js";
import { isTrustedIssue } from "../src/github/issue-scan.js";
import { mirroredIssueNumbers, mirroredNumbersOf } from "../src/github/issue-mirrors.js";
import { nextIssuePrompt } from "../src/github/issue-queue.js";
import {
  issueRows,
  issuesHeader,
  renderIssueDetail,
  renderIssues,
} from "../src/github/github-issues-render.js";
import type { GithubIssuesLedger } from "../src/github/github-issues-state.js";
import { DEFAULT_DASHBOARD_PORT } from "../src/gui/gui-command.js";
import { oneLine } from "./helpers/oracles.js";

/** docs/steering.md against the code it names: every `tumwater <word>` the guide backticks is a
 * command `tumwater help` has a stanza for, every backticked long flag appears in the help text,
 * the merge-error strings the guide quotes appear verbatim in src/merge/merge-git.ts, and every
 * `githubIssues.<key>` the guide names is a real config key. Nine prose claims about shipped
 * behaviour get the same two-sided treatment — the guide still quotes the claim, and the code
 * still holds it: the `[blocked: with the director]` hold marker, the default-on
 * `githubIssues.close` gate, the issue trust rule, the closed-upstream ledger record, the
 * dashboard port, `tumwater land`'s exit-1 refusal on a code conflict, and the three mirroring
 * claims of the "Naming the GitHub issue an entry answers" section — the heading-phrase
 * examples' numbers, the heading-only rule, and the edit-in-place re-offer note. Tests only; no
 * source change. */

const DOC = fileURLToPath(new URL("../../docs/steering.md", import.meta.url));
const MERGE_GIT = fileURLToPath(new URL("../../src/merge/merge-git.ts", import.meta.url));
const ELIGIBILITY = fileURLToPath(new URL("../../src/backlog/backlog-eligibility.ts", import.meta.url));
const ISSUE_SCAN = fileURLToPath(new URL("../../src/github/issue-scan.ts", import.meta.url));
const MERGE_COMMAND_SRC = fileURLToPath(new URL("../../src/cli/cli-land-command.ts", import.meta.url));
const TERMINAL = fileURLToPath(new URL("../../src/terminal.ts", import.meta.url));

const doc = fs.readFileSync(DOC, "utf8");

const COMMAND = /`tumwater ([a-z][a-z-]*)/g;
const FLAG = /`(--[a-z][a-z-]*)/g;
const GH_KEY = /`githubIssues\.([a-zA-Z][a-zA-Z0-9]*)/g;

function backticked(pattern: RegExp, text: string): string[] {
  return [...new Set([...text.matchAll(pattern)].map((m) => m[1] as string))];
}

test("docs/steering.md names only commands `tumwater help` has a stanza for", () => {
  const named = backticked(COMMAND, doc);
  const known = new Set(helpStanzas(HELP).map((s) => s.command));
  const missing = named.filter((c) => !known.has(c));
  assert.deepEqual(
    missing,
    [],
    `docs/steering.md names ${missing.map((c) => `\`tumwater ${c}\``).join(", ")}, ` +
      `but no help stanza exists for ${missing.map((c) => `"${c}"`).join(", ")}`,
  );
});

test("every backticked flag in docs/steering.md appears in the help text", () => {
  const flags = backticked(FLAG, doc);
  const help = oneLine(HELP);
  const missing = flags.filter((f) => !help.includes(f));
  assert.deepEqual(
    missing,
    [],
    `docs/steering.md names the flag(s) ${missing.map((f) => `\`${f}\``).join(", ")}, ` +
      `which \`tumwater help\` does not contain`,
  );
});

test("the merge-error strings docs/steering.md quotes appear verbatim in merge-git.ts", () => {
  const quoted = ["main moved outside the merge lock", "fast-forward failed:"];
  const collapsedDoc = oneLine(doc);
  const source = fs.readFileSync(MERGE_GIT, "utf8");
  for (const str of quoted) {
    assert.ok(collapsedDoc.includes(str), `docs/steering.md no longer quotes "${str}" — this test is stale`);
    assert.ok(source.includes(str), `docs/steering.md quotes "${str}" but src/merge/merge-git.ts no longer produces it`);
  }
});

test("every githubIssues key docs/steering.md names is a real config key", () => {
  const keys = backticked(GH_KEY, doc);
  const real: readonly string[] = GITHUB_ISSUES_KEYS;
  const missing = keys.filter((k) => !real.includes(k));
  assert.deepEqual(
    missing,
    [],
    `docs/steering.md names githubIssues key(s) ${missing.map((k) => `\`${k}\``).join(", ")}, ` +
      `which GITHUB_ISSUES_KEYS in src/config/config-schema.ts does not hold`,
  );
});

test("docs/steering.md's `[blocked: with the director]` marker is what holdMark renders", () => {
  const marker = "[blocked: with the director]";
  assert.ok(doc.includes(marker), `docs/steering.md no longer quotes "${marker}" — this test is stale`);
  const source = fs.readFileSync(ELIGIBILITY, "utf8");
  assert.ok(
    source.includes(marker),
    `docs/steering.md quotes "${marker}" but src/backlog/backlog-eligibility.ts's holdMark ` +
      `no longer renders it for the "with-director" hold`,
  );
});

test("docs/steering.md's default-on githubIssues.close matches issue-scan.ts's close gate", () => {
  const claim = "`githubIssues.close` is on (the default)";
  assert.ok(oneLine(doc).includes(claim), `docs/steering.md no longer states "${claim}" — this test is stale`);
  const gate = "config.githubIssues?.close !== false";
  const source = fs.readFileSync(ISSUE_SCAN, "utf8");
  assert.ok(
    source.includes(gate),
    `docs/steering.md says githubIssues.close defaults on, but src/github/issue-scan.ts no ` +
      `longer gates closing on \`${gate}\``,
  );
});

test("the issue trust rule docs/steering.md states matches isTrustedIssue", () => {
  const rule =
    "its author is the repo's owner, a member, or a listed collaborator, or it carries the " +
    "configured `githubIssues.mirrorLabel`";
  assert.ok(oneLine(doc).includes(rule), `docs/steering.md no longer states the trust rule — this test is stale`);
  // The guide's "By default" sentence, mode by mode: the three maintainer associations, the mirror
  // label carrying an issue with no usable association, and the two untrusted cases.
  const mirrorLabel = "tumwater";
  const trustedByAssociation = (authorAssociation?: string) =>
    isTrustedIssue({ authorAssociation, labels: [] }, "collaborators", mirrorLabel);
  assert.ok(trustedByAssociation("OWNER"), "the repo's owner is trusted");
  assert.ok(trustedByAssociation("MEMBER"), "a member is trusted");
  assert.ok(trustedByAssociation("COLLABORATOR"), "a listed collaborator is trusted");
  assert.ok(
    isTrustedIssue({ authorAssociation: "VIEWER", labels: [mirrorLabel] }, "collaborators", mirrorLabel),
    "the mirror label is trusted even with an unknown association",
  );
  assert.ok(
    isTrustedIssue({ labels: [mirrorLabel] }, "collaborators", mirrorLabel),
    "the mirror label is trusted even with no association at all",
  );
  assert.ok(!trustedByAssociation("VIEWER"), "VIEWER without the label is not trusted");
  assert.ok(!trustedByAssociation(undefined), "a missing association without the label is not trusted");
  // `githubIssues.authors: "anyone"` is the non-default the guide's "By default" leaves room for:
  // every issue counts, label or association alike.
  assert.ok(
    isTrustedIssue({ authorAssociation: "VIEWER", labels: [] }, "anyone", mirrorLabel),
    `authors "anyone" trusts every issue regardless of label or association`,
  );
});

test("the closed-upstream record docs/steering.md describes is what the issues render prints", () => {
  const claim = "lists those rows last, under a `closed upstream` count in the header";
  assert.ok(oneLine(doc).includes(claim), `docs/steering.md no longer states "${claim}" — this test is stale`);
  const NOW = Date.parse("2026-12-09T12:00:00Z");
  // One open issue and one the mirror lost upstream: the ledger input alone decides what the
  // render must say — the header counts one closed upstream, the lost row lists after the open
  // one, and it is aged by when the mirror last saw it open, never with a close it cannot date.
  const ledger: GithubIssuesLedger = {
    repo: "acme/widgets",
    branch: "main",
    checkedAt: NOW - 60_000,
    gh: "ok",
    open: [
      {
        number: 4,
        title: "Open one",
        url: "https://github.com/acme/widgets/issues/4",
        author: "ann",
        trusted: true,
        mirrored: false,
        labels: [],
        updatedAt: "2026-12-09T11:00:00Z",
      },
    ],
    upstreamClosed: [
      {
        number: 9,
        title: "Lost one",
        url: "https://github.com/acme/widgets/issues/9",
        author: "bo",
        trusted: false,
        mirrored: false,
        labels: [],
        updatedAt: "2026-12-09T10:00:00Z",
        closedAt: NOW - 3_600_000,
      },
    ],
  };
  const rows = issueRows(ledger);
  const rendered = renderIssues(rows, issuesHeader(ledger), NOW);
  const lines = rendered.split("\n");
  const headerLine = lines[0] ?? "";
  assert.ok(
    headerLine.includes(", 1 closed upstream"),
    `the issues header for one lost issue reads "${headerLine}" — no ", 1 closed upstream" count`,
  );
  const openIdx = lines.findIndex((l) => l.startsWith("1. #4 "));
  const lostIdx = lines.findIndex((l) => l.startsWith("2. #9 "));
  assert.ok(openIdx !== -1 && lostIdx !== -1, `the rendered list lost the open or the lost row:\n${rendered}`);
  const lostLine = lines[lostIdx] ?? "";
  assert.ok(openIdx < lostIdx, "the closed-upstream row lists after the open row");
  assert.ok(
    lostLine.includes("last seen open"),
    `the lost row reads "${lostLine}" — not aged by "last seen open"`,
  );
  assert.ok(
    !lostLine.includes("closed "),
    `the lost row reads "${lostLine}" — a close tumwater cannot have is claimed`,
  );
  // The detail view names the loss in its own words: "closed upstream — last seen open <ago>".
  const lostRow = rows[1];
  assert.ok(lostRow !== undefined, "issueRows lost the upstreamClosed row");
  const detail = renderIssueDetail(lostRow, lostRow.position, NOW);
  assert.ok(
    detail.includes("closed upstream — last seen open"),
    `the lost issue's detail reads:\n${detail}\n— no "closed upstream — last seen open" line`,
  );
});

test("docs/steering.md's dashboard address equals DEFAULT_DASHBOARD_PORT", () => {
  const address = `http://127.0.0.1:${DEFAULT_DASHBOARD_PORT}`;
  assert.ok(
    doc.includes(address),
    `docs/steering.md no longer serves the dashboard at ${address} ` +
      `(DEFAULT_DASHBOARD_PORT in src/gui/gui-command.ts is ${DEFAULT_DASHBOARD_PORT}) — the guide's address is stale`,
  );
});

test("docs/steering.md's exit-1 land refusal still holds in the land chain", () => {
  const claim = "refusing (exit 1) a code conflict";
  assert.ok(oneLine(doc).includes(claim), `docs/steering.md no longer quotes "${claim}" — this test is stale`);
  const mergeCmdSrc = fs.readFileSync(MERGE_COMMAND_SRC, "utf8");
  assert.ok(
    mergeCmdSrc.includes("if (!result.ok) fail(result.error);"),
    `docs/steering.md quotes "${claim}", but src/cli/cli-land-command.ts no longer maps ` +
      `!result.ok to fail(...)`,
  );
  const terminal = fs.readFileSync(TERMINAL, "utf8");
  assert.ok(
    terminal.includes("throw new CliExit(1);"),
    `docs/steering.md quotes "${claim}", but fail() in src/terminal.ts no longer throws CliExit(1)`,
  );
});

test("docs/steering.md's mirroring phrase examples parse through mirroredNumbersOf to the numbers the section shows", () => {
  // The section's own examples, extracted from the doc text: the singular and plural forms the
  // guide shows in backticks. The plural wraps across doc lines, so the text is read collapsed.
  const examples = [...oneLine(doc).matchAll(/`(mirrors GitHub issues? #[0-9,# ]+)`/g)].map((m) => m[1] as string);
  // The numbers each form shows, read off the doc text — never from the parser's own output:
  // the singular example names #4, the plural names #4 and #9.
  const shown = new Map<string, number[]>([
    ["mirrors GitHub issue #4", [4]],
    ["mirrors GitHub issues #4, #9", [4, 9]],
  ]);
  assert.deepEqual(
    [...examples].sort(),
    [...shown.keys()].sort(),
    `docs/steering.md's mirroring examples read ${JSON.stringify(examples)} — the section no `
      + `longer shows exactly the singular and plural example forms it used to`,
  );
  for (const [phrase, numbers] of shown) {
    assert.deepEqual(
      mirroredNumbersOf(phrase),
      numbers,
      `\`${phrase}\` — the example the section shows — no longer parses to [${numbers.join(", ")}] `
        + `through mirroredNumbersOf`,
    );
  }
});

test("docs/steering.md's heading-only mirroring rule holds for its own example as heading versus body", () => {
  const rule = "Only a `### ` heading counts, so the same phrase in an entry's body mirrors nothing";
  assert.ok(oneLine(doc).includes(rule), `docs/steering.md no longer states "${rule}" — this test is stale`);
  // The section's example sentence: "names it in its `### ` heading with `mirrors GitHub issue
  // #4`". The phrase is extracted from that sentence, so the fixture is the doc's own example.
  const phrase = /heading with `(mirrors GitHub issue #\d+)`/.exec(oneLine(doc))?.[1];
  assert.ok(
    phrase !== undefined,
    "docs/steering.md no longer shows a singular mirroring example in its heading sentence — this test is stale",
  );
  // The doc's example entry, built twice over: the phrase in the `### ` heading, and quoted
  // again in the entry's body. Only the heading's number counts — and the example the section
  // shows names #4.
  const entry = [
    "## Planned",
    `### Repair the widget (${phrase})`,
    "",
    `Notes below the heading quote ${phrase} — the same phrase in an entry's body.`,
  ].join("\n");
  const found = [...mirroredIssueNumbers(entry)];
  assert.deepEqual(
    found,
    [4],
    `mirroredIssueNumbers over the doc's own example entry reads [${found}] — not only the heading's #4`,
  );
});

test("docs/steering.md's edit-in-place re-offer rule matches the prompt nextIssuePrompt composes for a moved mirror", () => {
  const rule = "goes back to the director to update its existing entry in place, rather than being mirrored a second time";
  assert.ok(oneLine(doc).includes(rule), `docs/steering.md no longer states "${rule}" — this test is stale`);
  const NOW = Date.parse("2026-12-13T12:00:00Z");
  // The section's own example number: #4, mirrored at a baseline, then its GitHub copy moved —
  // an edit or a comment, which GitHub bumps `updatedAt` for alike. The queue offers it back
  // to the director with the edit note, so the entry is updated in place, not mirrored twice.
  const baseline = "2026-12-13T08:00:00Z";
  const moved = "2026-12-13T09:00:00Z";
  const ledger: GithubIssuesLedger = {
    repo: "acme/widgets",
    branch: "main",
    checkedAt: NOW,
    gh: "ok",
    open: [
      {
        number: 4,
        title: "The widget breaks",
        url: "https://github.com/acme/widgets/issues/4",
        author: "ann",
        trusted: true,
        mirrored: true,
        labels: [],
        updatedAt: moved,
      },
    ],
    mirrored: { "4": { updatedAt: baseline, at: NOW - 3_600_000 } },
  };
  const offered = nextIssuePrompt(ledger, new Set([4]), [], NOW);
  assert.ok(offered !== null, "a mirrored issue whose copy moved is offered back, not skipped as merely mirrored");
  assert.equal(offered.issue, 4);
  assert.ok(
    offered.text.includes(
      `its backlog entry mirrors it, but the issue was edited or commented on afterwards (${moved})`,
    ),
    `the composed prompt reads:\n${offered.text}\n— no "edited or commented on afterwards (${moved})" note`,
  );
});
