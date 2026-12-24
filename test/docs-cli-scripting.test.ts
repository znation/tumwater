// Pins docs/cli.md's "Scripting the writes" section's ack-object field claims to the field
// sets the emitting code prints, so a doc-side rename or drop fails a test instead of breaking
// the operator scripts that parse those objects. Measured 2026-12-12 against the ack
// constructions: src/cli/cli-backlog.ts (sayFiled {file, title, stamp}; releaseAndAnnounce
// {file, title, lifted, hold?}; topAndAnnounce {file, title, hold?}; bottomAndAnnounce
// {file, title}; cancelAndAnnounce {file, title, workingOn?, released?}; editAndAnnounce
// {file, title, hold?} with sayUnchangedEdit {file, title, changed: false}; retireAndAnnounce
// {file, title, retiredOn, reason?}), src/cli/cli-retire-command.ts's cmdRetire (dry run
// {role, dryRun: true, wouldRemove, skipped, objections}; committed {role, removed, skipped}),
// src/cli/cli-review-commands.ts's cmdReviewsAccept sayJson({ accepted: { role, commit,
// summary } }) and cmdReviewsRequeueDropped's RequeueDroppedResult
// ({ since, queued, skipped: { alreadyQueued, notOnMain, unresolved } }, shaped in
// src/review/post-merge-review-requeue.ts), and src/cli/cli-query-commands.ts's
// cmdQuarantineRelease sayJson({ released: { position, test } }), and
// src/cli/cli-salvage-command.ts's cmdSalvageDrop sayJson({ dropped: { position, file } }),
// cmdSalvageApply's sayJson({ applied: { position, file } }) and its dry-run
// { dryRun: true, position, file, applies }. The CLI tests that pin the
// printed payloads (backlog-write.test.ts, backlog-write-cancel.test.ts,
// backlog-write-edit.test.ts, backlog-write-retire.test.ts, operator-retire.test.ts,
// cli-reviews.test.ts, cli-reviews-requeue.test.ts and cli-salvage.test.ts) pin the code side;
// this file pins the doc side to that same contract. The prompt forms' ack fields live in the
// section's table,
// not in these bullets, and stay out of the pin. Tests only; no source change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";

const DOC_PATH = `${repoRoot(fileURLToPath(import.meta.url))}/docs/cli.md`;

/** One bullet's pin: the write form it documents (its first code span, matched exactly),
 * the backtick-quoted ack object literals it claims, and the extra backtick-quoted field
 * tokens it names for conditional fields. */
interface AckBulletPin {
  form: string;
  literals: string[];
  fields: string[];
}

/** The measured contract, one entry per bullet of "## Scripting the writes", in doc order. */
const BULLETS: AckBulletPin[] = [
  {
    form: 'tumwater plan "<title>" [body...] --json',
    literals: ["{ file, title, stamp }"],
    fields: ["file", "title", "stamp", "committed: false"],
  },
  {
    form: "--release <n> --json",
    literals: ["{ file, title, lifted }"],
    fields: ["lifted", "hold", "committed: false"],
  },
  { form: "--top <n> --json", literals: ["{ file, title }"], fields: ["hold", "committed: false"] },
  { form: "--bottom <n> --json", literals: ["{ file, title }"], fields: ["committed: false"] },
  {
    form: "--cancel <n> --json",
    literals: ["{ file, title }"],
    fields: ["workingOn", "released", "committed: false"],
  },
  {
    form: "--edit <n> ... --json",
    literals: ["{ file, title }", "{ file, title, changed: false }"],
    fields: ["hold", "committed: false"],
  },
  {
    form: "--retire <n> [--reason <text>] --json",
    literals: ["{ file, title, retiredOn }"],
    fields: ["reason", "committed: false"],
  },
  {
    form: "tumwater retire --role <id> [--force] [--dry-run] --json",
    literals: [
      "{ role, dryRun: true, wouldRemove, skipped, objections }",
      "{ role, removed, skipped }",
    ],
    fields: [],
  },
  {
    form: "tumwater reviews --accept <n> --json",
    literals: ["{ accepted: { role, commit, summary } }"],
    fields: [],
  },
  {
    form: "tumwater reviews --requeue-dropped --since <YYYY-MM-DD> [--json]",
    literals: ["{ since, queued, skipped: { alreadyQueued, notOnMain, unresolved } }"],
    fields: [],
  },
  {
    form: "tumwater quarantine --release <n> --json",
    literals: ["{ released: { position, test } }"],
    fields: [],
  },
  {
    form: "tumwater salvage --drop <n> --json",
    literals: ["{ dropped: { position, file } }"],
    fields: [],
  },
  {
    form: "tumwater salvage --apply <n> --json",
    literals: ["{ applied: { position, file } }", "{ dryRun: true, position, file, applies }"],
    fields: ["applies"],
  },
];

/** The section's text: from its heading to end of file (the doc's last section). */
function sectionText(): string {
  const doc = fs.readFileSync(DOC_PATH, "utf8");
  const start = doc.indexOf("## Scripting the writes");
  assert.notEqual(start, -1, "docs/cli.md no longer has a `## Scripting the writes` section");
  return doc.slice(start);
}

/** The section's bullet lines: each write form is one bullet on its own line. */
function bulletLines(): string[] {
  return sectionText()
    .split("\n")
    .filter((line) => line.startsWith("- `"));
}

/** The backtick-quoted code spans of one line, in order. */
function codeSpans(line: string): string[] {
  return [...line.matchAll(/`([^`]+)`/g)].map((m) => m[1]!);
}

/** A bullet's write form: its first code span. */
function bulletForm(line: string): string {
  const spans = codeSpans(line);
  assert.ok(spans.length > 0, `a bullet carries no code span: ${line.slice(0, 60)}`);
  return spans[0]!;
}

test("docs-cli-scripting: the section holds exactly the pinned bullets", () => {
  const lines = bulletLines();
  assert.equal(lines.length, BULLETS.length, "the bullet count drifted from the pin");
  const byForm = new Map(lines.map((line) => [bulletForm(line), line]));
  for (const pin of BULLETS)
    assert.ok(byForm.has(pin.form), `no bullet documents the form \`${pin.form}\``);
  const pinned = new Set(BULLETS.map((pin) => pin.form));
  for (const line of lines) {
    const form = bulletForm(line);
    assert.ok(pinned.has(form), `an unpinned bullet documents \`${form}\`; extend the pin`);
  }
});

test("docs-cli-scripting: every bullet claims exactly the ack fields the code prints", () => {
  const lines = bulletLines();
  for (const pin of BULLETS) {
    const line = lines.find((candidate) => bulletForm(candidate) === pin.form);
    assert.ok(line, `no bullet documents the form \`${pin.form}\``);
    const spans = codeSpans(line);
    for (const literal of pin.literals)
      assert.ok(spans.includes(literal), `the \`${pin.form}\` bullet must claim \`${literal}\``);
    for (const field of pin.fields)
      assert.ok(spans.includes(field), `the \`${pin.form}\` bullet must name the field \`${field}\``);
    // No ack object literal beyond the pinned ones: an added or renamed field inside a
    // literal, or a new literal, fails here naming the bullet and the stray literal.
    const literals = spans.filter((span) => span.startsWith("{ ") && span.endsWith(" }"));
    assert.deepEqual(
      literals,
      pin.literals,
      `the \`${pin.form}\` bullet claims ack literals the emitting code does not print`,
    );
  }
});

test("docs-cli-scripting: the pin sees the literals it claims", () => {
  // Guards the scan itself: each pin names at least one `{ ... }` literal, so a pass cannot
  // come from a code-span pattern that stopped matching object literals.
  for (const pin of BULLETS) assert.ok(pin.literals.length > 0, `${pin.form} pins no literal`);
  assert.ok(BULLETS.every((pin) => pin.literals.every((l) => l.startsWith("{ ") && l.endsWith(" }"))));
});
