/** Guards the `plans/*.md` design docs' status clauses against the archive: a doc whose header
 * block — the lines between its H1 and its first `## ` heading — claims `· not started` while
 * PLANS-DONE.md records `### <series>, part` headings for the series its H1 names is stale: its
 * series built and archived without the doc's clause following. The class is real — four docs
 * carried a false "never began" claim for weeks to months after their series fully built and
 * archived (fast-merge.md since 2026-10-19, fallback-chain.md since 2026-10-16), until a one-off
 * audit found them and the design-docs-status entry (2ac165a46) rewrote the four clauses to
 * `· landed` by hand. This scan makes a recurrence redden the gate that merges the archive: the
 * next `### <series>, part` heading for a series turns that doc's stale claim into a reported
 * offender, so a series completing without its doc's clause updated fails the gate that merges
 * it. Green on the tree today — zero `not started` header blocks at f93b7cccc — and it needs no
 * exemption list. It reads every plans/*.md, so it ranks as a scanner and joins POLICY_SCANS in
 * test/affected-tests.ts and the pin's scans list in test/affected-tests.test.ts (INV-DB1); it
 * reads the docs and PLANS-DONE.md, never writing either. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { policyOffenderLine, reportPolicyOffenders } from "../src/build/policy-offenders.js";
import { repoRoot } from "./helpers/repo-root.js";

/** The lines between a doc's H1 and its first `## ` heading: the block its status clause lives
 * in. A doc with no H1 has no header block; one with no `## ` heading after the H1 runs the
 * block to the end of the file. Pure, so a test can feed it planted markdown. */
function headerBlock(md: string): string[] {
  const lines = md.split("\n");
  const h1At = lines.findIndex((line) => line.startsWith("# "));
  if (h1At === -1) return [];
  const endAt = lines.findIndex((line, i) => i > h1At && line.startsWith("## "));
  return lines.slice(h1At + 1, endAt === -1 ? lines.length : endAt);
}

/** The series label a doc's H1 names: the title cut at its first `: ` or ` — `. The four docs'
 * titles are all `Title: description`, and the cuts — "CPU hot paths", "Test CPU", "Fast merge",
 * "Fallback chain" — equal the series labels PLANS-DONE.md records in its `### <series>, part`
 * headings exactly. Pure, so a test can feed it a planted H1 line. */
function seriesLabel(h1Line: string): string {
  const title = h1Line.replace(/^# /, "");
  const cut = title.search(/: | — /);
  return (cut === -1 ? title : title.slice(0, cut)).trim();
}

/** Whether PLANS-DONE.md records any part of `label`'s series, as a `### <label>, part` heading.
 * The comma after the label keeps the match exact: a "Widget chain" lookup matches
 * "### Widget chain, part …" but not "### Widget chain extra, part …". Pure, so a test can feed
 * it planted archive markdown. */
function hasArchivedParts(doneMd: string, label: string): boolean {
  const heading = `### ${label}, part`;
  return doneMd.split("\n").some((line) => line.startsWith(heading));
}

/** The findings for one doc: its H1's series has archived parts in PLANS-DONE.md while the doc's
 * header block still claims `· not started`. Any archived part falsifies the claim, so a
 * partially built series fails too; a mention of the clause below the first `## ` heading is
 * body text and fires nothing. Pure, so a test can feed it planted markdown. */
function staleHeaderFindings(rel: string, md: string, doneMd: string): string[] {
  const h1 = md.split("\n").find((line) => line.startsWith("# "));
  if (h1 === undefined) return [];
  if (!headerBlock(md).some((line) => line.includes("· not started"))) return [];
  const label = seriesLabel(h1);
  if (!hasArchivedParts(doneMd, label)) return [];
  const where = "has archived parts in PLANS-DONE.md";
  return [`${rel}: series "${label}" ${where} while its header claims · not started`];
}

/** Planted archive markdown: two series with recorded parts, and one heading for a series whose
 * label merely extends another's — the comma keeps the match exact. */
const PLANTED_DONE = [
  "### Widget chain, part 1/2: the widget runs in process",
  "### Widget chain extra, part 1/1: a different series",
  "### Other series, part 1/1: unrelated work",
  "",
].join("\n");

/** The archive with no recorded parts for the fixture's series. */
const DONE_WITHOUT_WIDGET = ["### Other series, part 1/1: unrelated work", ""].join("\n");

/** A planted stale doc, in the fallback-chain.md shape: a paragraph between the H1 and the
 * status clause, the clause inside the header block, and the same words again in the body below
 * the first `## ` heading. */
const STALE_DOC = [
  "# Widget chain: what runs when the widget window runs out",
  "",
  "**Mostly kept 2026-10-28** (user decision): a note between the H1 and the clause.",
  "",
  "Planned 2026-01-01 · requested by user · not started",
  "",
  "## Goal",
  "",
  "The body mentions · not started below the first heading, and must fire nothing.",
  "",
].join("\n");

/** The same doc with its header clause rewritten to `· landed` — the shape the four real docs
 * have now; the body mention stays, so the pair also pins that body text fires nothing. */
const CURRENT_DOC = STALE_DOC.replace("· not started", "· landed");

/** The same doc with its H1 cutting at ` — ` instead of `: `: the label resolves the same. */
const DASH_DOC = [
  "# Widget chain — what runs when the widget window runs out",
  "",
  "Planned 2026-01-01 · not started",
  "",
  "## Goal",
  "",
].join("\n");

const STALE_OFFENDER =
  'plans/widget-chain.md: series "Widget chain" has archived parts in PLANS-DONE.md while its header claims · not started';

const POLICY_TITLE =
  "no plans/ design doc's header block claims · not started while PLANS-DONE.md records its series";

test("this scan reports each offender on a machine-readable policy-offender line", () => {
  const line = policyOffenderLine(POLICY_TITLE, STALE_OFFENDER);
  assert.ok(line.startsWith(`tumwater-policy-offender\t${POLICY_TITLE}\t`), `contracted line: ${line}`);
  assert.ok(line.endsWith(STALE_OFFENDER), `contracted line: ${line}`);
});

test(POLICY_TITLE, () => {
  const root = repoRoot(path.dirname(fileURLToPath(import.meta.url)));
  const doneMd = fs.readFileSync(path.join(root, "PLANS-DONE.md"), "utf8");
  const dir = path.join(root, "plans");
  const names = fs.readdirSync(dir).filter((name) => name.endsWith(".md"));
  assert.ok(names.length > 0, "the design-doc scan found no plans/*.md files");
  const hits: string[] = [];
  for (const name of names.sort()) {
    const md = fs.readFileSync(path.join(dir, name), "utf8");
    hits.push(...staleHeaderFindings(`plans/${name}`, md, doneMd));
  }
  reportPolicyOffenders(
    POLICY_TITLE,
    hits,
    "the named doc's series has archived parts in PLANS-DONE.md while its header block still " +
      "claims · not started — update the header block to the status the archive records",
  );
  assert.deepEqual(hits, [], `stale design-doc status clauses (update the header's clause):\n${hits.join("\n")}`);
});

test("a stale header block against the archive reports naming doc and series", () => {
  assert.deepEqual(staleHeaderFindings("plans/widget-chain.md", STALE_DOC, PLANTED_DONE), [STALE_OFFENDER]);
});

test("the same doc reading · landed reports nothing", () => {
  assert.deepEqual(staleHeaderFindings("plans/widget-chain.md", CURRENT_DOC, PLANTED_DONE), []);
});

test("a · not started doc whose series has no archived parts reports nothing", () => {
  assert.deepEqual(staleHeaderFindings("plans/widget-chain.md", STALE_DOC, DONE_WITHOUT_WIDGET), []);
});

test("both H1 cut forms resolve the series label", () => {
  assert.equal(seriesLabel("# Widget chain: what runs"), "Widget chain");
  assert.equal(seriesLabel("# Widget chain — what runs"), "Widget chain");
  assert.deepEqual(staleHeaderFindings("plans/widget-chain.md", DASH_DOC, PLANTED_DONE), [STALE_OFFENDER]);
});

test("the archive match is exact: an extended label matches only its own parts", () => {
  assert.ok(hasArchivedParts(PLANTED_DONE, "Widget chain"), "the recorded series matches");
  assert.ok(!hasArchivedParts(PLANTED_DONE, "Widget chain ext"), "an unrecorded label does not");
});

test("the header block holds the clause in, the body's mention out", () => {
  const block = headerBlock(STALE_DOC);
  assert.ok(block.includes("Planned 2026-01-01 · requested by user · not started"), "the clause is inside");
  assert.ok(!block.some((line) => line.includes("below the first heading")), "the body mention is outside");
});
