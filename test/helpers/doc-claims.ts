/** Doc-claim pin helpers shared by the prose-pin tests: read a doc and collapse its whitespace
 * so a sentence wrapped across lines still matches one regex, and fail by name when a pinned
 * claim is gone from the doc. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { oneLine } from "./oracles.js";
import { repoRoot } from "./repo-root.js";

/** A doc file's text with every whitespace run collapsed to a single space, so prose claims
 * match one regex regardless of how the markdown wraps them.
 * Readers: test/docs-config-prose.test.ts, test/docs-how-it-works-scheduling.test.ts,
 * test/paseo-plugin-overview.test.ts. */
export function collapsedDocText(file: string): string {
  return oneLine(fs.readFileSync(file, "utf8"));
}

/** The first match of `pattern` in `text`, failing by name when the claim is gone, so a moved
 * sentence fails pointing at itself.
 * Readers: test/docs-config-prose.test.ts, test/docs-cli-salvage.test.ts,
 * test/docs-cli-salvage-mutate.test.ts, test/docs-cli-audit-doctor-checks.test.ts,
 * test/docs-cli-audit-doctor-repairs.test.ts, test/docs-cli-audit-report-tallies.test.ts,
 * test/docs-cli-audit-report-models.test.ts,
 * test/docs-cli-audit-report-usage.test.ts,
 * test/docs-cli-audit-report-forms.test.ts,
 * test/docs-cli-issues.test.ts, test/docs-cli-guide.test.ts, test/docs-cli-logs-backlog.test.ts,
 * test/docs-cli-principles.test.ts, test/docs-cli-questions.test.ts,
 * test/docs-cli-reviews-quarantine.test.ts, test/docs-cli-status.test.ts,
 * test/docs-cli-audit-row.test.ts, test/docs-cli-steer-git.test.ts,
 * test/docs-cli-steer-prompt.test.ts, test/docs-cli-control-holds.test.ts,
 * test/docs-cli-control-actions.test.ts,
 * test/docs-cli-steer-backlog-list.test.ts, test/docs-cli-watch-team.test.ts,
 * test/docs-cli-steer-backlog-mutate.test.ts,
 * test/docs-cli-steer-backlog-archive.test.ts, test/docs-cli-steer-backlog-drawer.test.ts,
 * test/docs-how-it-works-backlog-files.test.ts, test/docs-how-it-works-configuration.test.ts,
 * test/docs-how-it-works-gh-spawn.test.ts, test/docs-how-it-works-interruptions.test.ts,
 * test/docs-how-it-works-merge-pipeline.test.ts, test/docs-how-it-works-more-controls.test.ts,
 * test/docs-how-it-works-prompts.test.ts, test/docs-how-it-works-scheduling.test.ts,
 * test/docs-how-it-works-setup-run.test.ts, test/paseo-plugin-overview.test.ts and
 * test/docs-how-it-works-spend.test.ts. */
export function quotedClaim(text: string, label: string, pattern: RegExp): RegExpMatchArray {
  const match = pattern.exec(text);
  assert.ok(match, `${label}: the doc no longer contains /${pattern.source}/`);
  return match;
}

/** quotedClaim plus the backticked field tokens of the match's captured list (the pattern must
 * carry exactly one capture group), so a json field pin reads the doc's own enumeration instead
 * of a copy of it.
 * Readers: test/docs-cli-steer-git.test.ts, test/docs-cli-steer-prompt.test.ts. */
export function quotedFieldList(segment: string, label: string, pattern: RegExp): string[] {
  const match = quotedClaim(segment, label, pattern);
  const list = match[1];
  assert.ok(list !== undefined, `${label}: the row's field list did not capture`);
  return (list.match(/`[^`]+`/g) ?? []).map((token) => token.slice(1, -1));
}

/** The docs/cli.md table row's text: the one line opening with `| <rowLabel> |`,
 * whitespace-collapsed so a claim wrapped across the table's cell still matches one regex; a
 * moved or renamed row fails by name. The repo root comes from this module's location, so no
 * pin file re-derives it or the doc's path for the row read.
 * Readers: test/docs-cli-acp.test.ts, test/docs-cli-audit-row.test.ts,
 * test/docs-cli-configure.test.ts,
 * test/docs-cli-diff.test.ts,
 * test/docs-cli-guide.test.ts,
 * test/docs-cli-history-listing.test.ts, test/docs-cli-history-trail.test.ts,
 * test/docs-cli-issues.test.ts, test/docs-cli-logs-backlog.test.ts, test/docs-cli-paseo.test.ts,
 * test/docs-cli-principles.test.ts, test/docs-cli-questions.test.ts,
 * test/docs-cli-reviews-quarantine.test.ts, test/docs-cli-role.test.ts,
 * test/docs-cli-role-reference.test.ts,
 * test/docs-cli-salvage.test.ts, test/docs-cli-salvage-mutate.test.ts,
 * test/docs-cli-status.test.ts, test/docs-cli-steer-backlog-archive.test.ts,
 * test/docs-cli-watch-team.test.ts. The audit doc-pin family reads the "Audit" row through
 * auditRow() below, not this directly. */
export function cliDocRowText(rowLabel: string): string {
  const root = repoRoot(fileURLToPath(import.meta.url));
  const file = `${root}/docs/cli.md`;
  const row = fs
    .readFileSync(file, "utf8")
    .split("\n")
    .find((line) => line.startsWith(`| ${rowLabel} |`));
  assert.ok(row !== undefined, `${file} has no table row opening with \`| ${rowLabel} |\``);
  return oneLine(row);
}

/** The docs/config.md key-table row's text for one key, e.g. the
 * `` | `quietHoursPerRole` | …`` line, whitespace-collapsed like cliDocRowText; a moved or
 * renamed row fails by name. The repo root comes from this module's location, so no pin file
 * re-derives it or the doc's path for the row read.
 * Readers: test/docs-config-maintenance-mode-row.test.ts,
 * test/docs-config-per-role-gates.test.ts,
 * test/docs-config-table-claims.test.ts. */
export function configDocRowText(key: string): string {
  const root = repoRoot(fileURLToPath(import.meta.url));
  const file = `${root}/docs/config.md`;
  const row = fs
    .readFileSync(file, "utf8")
    .split("\n")
    .find((line) => line.startsWith(`| \`${key}\` `));
  assert.ok(row !== undefined, `${file} has no key-table row for \`${key}\``);
  return oneLine(row);
}

/** The docs/cli.md "Audit" row's text — the one row the audit doc-pin family pins its claims
 * against, so the family's seven files read the row through one named place instead of six
 * copies of `cliDocRowText("Audit")` plus two inline reads.
 * Readers: test/docs-cli-audit-row.test.ts,
 * test/docs-cli-audit-report-forms.test.ts, test/docs-cli-audit-report-models.test.ts,
 * test/docs-cli-audit-report-tallies.test.ts, test/docs-cli-audit-report-usage.test.ts,
 * test/docs-cli-audit-doctor-checks.test.ts, test/docs-cli-audit-doctor-repairs.test.ts. */
export function auditRow(): string {
  return cliDocRowText("Audit");
}

/** A whitespace-collapsed segment of a docs/cli.md table row between two marker clauses: from
 * `fromClause` (the row's start when null) up to `throughClause` (the row's end when null).
 * A moved or renamed boundary fails by name — naming the row, the clause and `segmentName` —
 * so a slice cannot silently widen into a sibling's claims.
 * Readers: test/docs-cli-steer-git.test.ts, test/docs-cli-steer-prompt.test.ts,
 * test/docs-cli-steer-backlog-list.test.ts, test/docs-cli-steer-backlog-mutate.test.ts,
 * test/docs-cli-steer-backlog-drawer.test.ts, test/docs-cli-control-holds.test.ts,
 * test/docs-cli-control-actions.test.ts, test/docs-cli-role-reference.test.ts. */
export function cliDocRowSegment(
  rowLabel: string,
  fromClause: string | null,
  throughClause: string | null,
  segmentName: string,
): string {
  const row = cliDocRowText(rowLabel);
  let start = 0;
  if (fromClause !== null) {
    start = row.indexOf(fromClause);
    assert.ok(start >= 0, `the ${rowLabel} row no longer carries ${fromClause} opening the ${segmentName} segment`);
  }
  let end = row.length;
  if (throughClause !== null) {
    end = row.indexOf(throughClause, start);
    assert.ok(end > start, `the ${rowLabel} row no longer carries ${throughClause} closing the ${segmentName} segment`);
  }
  return row.slice(start, end);
}

/** A doc's `## <heading>` section's text: from the heading line up to the next `##` heading or
 * end of file, whitespace-collapsed so a wrapped sentence still matches one regex; a moved or
 * removed heading fails by name.
 * Readers: test/docs-how-it-works-configuration.test.ts,
 * test/docs-how-it-works-gh-spawn.test.ts, test/docs-how-it-works-interruptions.test.ts,
 * test/docs-how-it-works-merge-pipeline.test.ts, test/docs-how-it-works-more-controls.test.ts,
 * test/docs-how-it-works-prompts.test.ts, test/docs-how-it-works-setup-run.test.ts,
 * test/docs-how-it-works-spend.test.ts, test/docs-how-it-works.test.ts. */
export function sectionText(file: string, heading: string): string {
  const doc = fs.readFileSync(file, "utf8");
  const start = doc.indexOf(`## ${heading}`);
  assert.ok(start >= 0, `${file} has no \`## ${heading}\` heading`);
  const next = doc.indexOf("\n## ", start + 5);
  const end = next >= 0 ? next : doc.length;
  return oneLine(doc.slice(start, end));
}
