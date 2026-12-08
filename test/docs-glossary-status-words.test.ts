// Pins docs/glossary.md's "## Status words" table's quoted display fragments — the words the
// dashboard, status table and event feed actually print — to the code that emits them. A quote
// that drifts from the emitting source fails the case naming the doc row and both strings.
// The labels' behavior is tested in test/event-labels.test.ts; this file only pins the doc.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { RUN_RESULT_LABELS, EVENT_TYPE_LABELS } from "../src/events/event-labels.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));
const GLOSSARY = fs.readFileSync(path.join(ROOT, "docs/glossary.md"), "utf8");

/** The Status-words table as a word → meaning map, from its `## ` heading to the next `## `. */
function statusWords(): Map<string, string> {
  const lines = GLOSSARY.split("\n");
  const start = lines.findIndex((l) => l.startsWith("## Status words"));
  assert.ok(start >= 0, "docs/glossary.md must have a '## Status words' section");
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if ((lines[i] ?? "").startsWith("## ")) {
      end = i;
      break;
    }
  }
  const rows = new Map<string, string>();
  for (const line of lines.slice(start + 1, end)) {
    const m = /^\|\s*([^|]+?)\s*\|\s*(.+?)\s*\|\s*$/.exec(line);
    if (m && m[1] !== "Word" && m[1] !== "---") rows.set(m[1] as string, m[2] as string);
  }
  return rows;
}

const ROWS = statusWords();

/** The meaning cell of a Status-words row, failing by name when the row is gone. */
function meaning(word: string): string {
  const m = ROWS.get(word);
  assert.ok(m !== undefined, `docs/glossary.md's Status-words table must have a '${word}' row`);
  return m as string;
}

/** The double-quoted fragments of a cell, in order. */
function quoted(text: string): string[] {
  return [...text.matchAll(/"([^"]+)"/g)].map((m) => m[1] as string);
}

/** The backticked fragments of a cell, in order. */
function codeSpans(text: string): string[] {
  return [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1] as string);
}

/** A src file's text, failing by name when the file is gone. */
function source(rel: string): string {
  const p = path.join(ROOT, rel);
  assert.ok(fs.existsSync(p), `the repo must contain ${rel}`);
  return fs.readFileSync(p, "utf8");
}

test("docs-glossary: the result-word rows equal RUN_RESULT_LABELS, case-sensitively", () => {
  // queued/user_aborted/aborted: the row's Word IS the label; quiet_killed: the row's quoted
  // fragment is the label ("stalled" is the row's word, its quote carries the emitted string).
  const rows: [keyof typeof RUN_RESULT_LABELS, string][] = [
    ["queued", "waiting to merge"],
    ["user_aborted", "stopped by you"],
    ["aborted", "interrupted"],
    ["quiet_killed", "stalled"],
  ];
  for (const [key, word] of rows) {
    const label = RUN_RESULT_LABELS[key];
    assert.ok(label !== undefined, `RUN_RESULT_LABELS must carry a '${key}' label`);
    assert.ok(ROWS.has(word), `docs/glossary.md's Status-words table must have a '${word}' row`);
    assert.equal(
      label,
      word === "stalled" ? quoted(meaning(word))[0] : word,
      `docs/glossary.md's '${word}' row must quote RUN_RESULT_LABELS.${key} exactly — ` +
        `code says ${JSON.stringify(label)}, the doc row says ` +
        JSON.stringify(word === "stalled" ? quoted(meaning(word))[0] : word),
    );
  }
});

test("docs-glossary: \"main's check is failing\" equals EVENT_TYPE_LABELS.main_red_hold", () => {
  assert.equal(
    EVENT_TYPE_LABELS.main_red_hold,
    "main's check is failing",
    `docs/glossary.md's row quotes the label EVENT_TYPE_LABELS.main_red_hold prints, ` +
      `but the code label is ${JSON.stringify(EVENT_TYPE_LABELS.main_red_hold)}`,
  );
  assert.ok(
    ROWS.has("main's check is failing"),
    "docs/glossary.md's Status-words table must have a 'main's check is failing' row",
  );
});

test("docs-glossary: the 'update available' row quotes badges.ts's lowercase template", () => {
  const badge = source("src/ui/badges.ts");
  assert.ok(
    badge.includes("update available (${commitsBehindPhrase(build.aheadCommits)})"),
    `docs/glossary.md's 'update available' row quotes the emitted 'update available (…)' string, ` +
      `but src/ui/badges.ts no longer builds it as ` +
      `"update available (\${commitsBehindPhrase(build.aheadCommits)})"`,
  );
  const frags = quoted(meaning("update available"));
  const frag = frags.find((f) => f.startsWith("update available ("));
  assert.ok(
    frag !== undefined,
    `docs/glossary.md's 'update available' row must quote the emitted lowercase ` +
      `'update available (…)' string, found ${JSON.stringify(frags)}`,
  );
});

test("docs-glossary: the 'update waiting' row's quote prefix appears verbatim in badges.ts", () => {
  const badge = source("src/ui/badges.ts");
  const frag = quoted(meaning("update waiting")).find((f) => f.startsWith("update waiting: main is "));
  assert.ok(
    frag !== undefined,
    `docs/glossary.md's 'update waiting' row must quote badges.ts's ` +
      `'update waiting: main is …' string`,
  );
  assert.ok(
    badge.includes("update waiting: main is "),
    `docs/glossary.md's 'update waiting' row quotes ${JSON.stringify(frag)} ` +
      `but src/ui/badges.ts no longer contains the literal "update waiting: main is "`,
  );
});

test("docs-glossary: the 'model jobs' row's `job · model · backend` is doctor-render's routing header", () => {
  const doc = source("docs/glossary.md");
  assert.ok(
    codeSpans(meaning("model jobs")).includes("job · model · backend"),
    `docs/glossary.md's 'model jobs' row must backtick \`job · model · backend\``,
  );
  assert.ok(
    source("src/doctor/doctor-render.ts").includes("routing: job · model · backend"),
    `docs/glossary.md's 'model jobs' row quotes the routing header \`job · model · backend\`, ` +
      `but src/doctor/doctor-render.ts no longer prints "routing: job · model · backend"`,
  );
  assert.ok(doc.includes("Status words"), "sanity: the glossary is readable");
});

test("docs-glossary: the 'priority' row's \"Priority: work\" matches role-render.ts's line", () => {
  assert.ok(
    quoted(meaning("priority")).includes("Priority: work"),
    `docs/glossary.md's 'priority' row must quote the "Priority: work" example`,
  );
  const render = source("src/roles/role-render.ts");
  assert.ok(
    render.includes("Priority: ") && render.includes('"work"'),
    `docs/glossary.md's 'priority' row quotes "Priority: work", but ` +
      `src/roles/role-render.ts no longer carries the literal "Priority: " and "work" halves`,
  );
});

test("docs-glossary: the 'sleeping' row's quotes appear in gui-client-roles.ts and cli-help-text.ts", () => {
  const text = meaning("sleeping");
  const frag = quoted(text).find((f) => f.startsWith("sleeping — next check in "));
  assert.ok(
    frag !== undefined,
    `docs/glossary.md's 'sleeping' row must quote the 'sleeping — next check in …' string`,
  );
  assert.ok(
    source("src/ui/gui/gui-client-roles.ts").includes("sleeping — next check in "),
    `docs/glossary.md's 'sleeping' row quotes ${JSON.stringify(frag)} but ` +
      `src/ui/gui/gui-client-roles.ts no longer contains the literal "sleeping — next check in "`,
  );
  assert.ok(
    quoted(text).includes("Wake sleeping roles"),
    `docs/glossary.md's 'sleeping' row must quote "Wake sleeping roles"`,
  );
  assert.ok(
    source("src/cli/cli-help-text.ts").includes("Wake sleeping roles"),
    `docs/glossary.md's 'sleeping' row quotes "Wake sleeping roles" but ` +
      `src/cli/cli-help-text.ts no longer contains that phrase`,
  );
});

test("docs-glossary: the 'idle: every role instance is busy' row halves appear in status-model.ts", () => {
  assert.ok(
    ROWS.has("idle: every role instance is busy"),
    `docs/glossary.md's Status-words table must have an ` +
      `'idle: every role instance is busy' row`,
  );
  const model = source("src/ui/status-model.ts");
  assert.ok(
    model.includes("idle: every ") && model.includes(" instance is busy"),
    `docs/glossary.md's 'idle: every role instance is busy' row prints the cell template ` +
      `"idle: every <role> instance is busy", but src/ui/status-model.ts no longer carries ` +
      `the literal halves "idle: every " and " instance is busy"`,
  );
});

test("docs-glossary: the 'waiting to start' row's prefix appears in status-model.ts", () => {
  assert.ok(
    ROWS.has("waiting to start"),
    `docs/glossary.md's Status-words table must have a 'waiting to start' row`,
  );
  assert.ok(
    source("src/ui/status-model.ts").includes("waiting to start "),
    `docs/glossary.md's 'waiting to start' row prints the "waiting to start …" cell, but ` +
      `src/ui/status-model.ts no longer contains the literal "waiting to start "`,
  );
});

test("docs-glossary: the 'finishing up' row quotes gui-client-team.ts's stop phrase", () => {
  const frags = quoted(meaning("finishing up"));
  assert.ok(
    frags.includes("finishes current work, then stops"),
    `docs/glossary.md's 'finishing up' row must quote the emitted phrase ` +
      `"finishes current work, then stops", found ${JSON.stringify(frags)}`,
  );
  assert.ok(
    source("src/ui/gui/gui-client-team.ts").includes("finishes current work, then stops"),
    `docs/glossary.md's 'finishing up' row quotes "finishes current work, then stops" but ` +
      `src/ui/gui/gui-client-team.ts no longer contains that phrase`,
  );
});
