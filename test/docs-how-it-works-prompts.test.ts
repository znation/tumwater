import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { roleNotesPath, roleLessonsPath } from "../src/paths.js";
import { DOCTOR_CHECK_NAMES } from "../src/doctor/doctor-check-names.js";
import { CUSTOM_TASK_MAX_CHARS } from "../src/config/config-schema.js";
import { quotedClaim } from "./helpers/doc-claims.js";

/** docs/how-it-works.md's "Prompts" section — the guard that keeps the guide's
 * machine-checkable role-notes/lessons claims (the two notes paths, the two standing alert keys,
 * the doctor `role notes` row, the two `tumwater status --json` array fields and the
 * `task: N of 4096 chars` prefill wording) from drifting from the code that emits them. Each
 * test extracts the claim from the section text and compares it against the anchor, failing by
 * name when either side moves. The cap FIGURES (4 KB note, 12 lessons, 300 bytes, 2 KB store)
 * are deliberately left out — test/docs-how-it-works.test.ts pins them. */

const DOC = fileURLToPath(new URL("../../docs/how-it-works.md", import.meta.url));
const SRC = fileURLToPath(new URL("../../src/", import.meta.url));

/** The section between `## Prompts` and the next `##` heading, whitespace-collapsed so a
 * wrapped sentence still matches one regex; a moved heading fails the file, not silently passes. */
function sectionText(): string {
  const doc = fs.readFileSync(DOC, "utf8");
  const start = doc.indexOf("## Prompts");
  assert.ok(start >= 0, "docs/how-it-works.md no longer has a `## Prompts` heading");
  const next = doc.indexOf("\n## ", start + 5);
  assert.ok(next > start, "the Prompts section runs to the end of the file — no next heading");
  return doc.slice(start, next).replace(/\s+/g, " ");
}

/** A file's source under src/, read for the anchor-text assertions below. */
function srcText(rel: string): string {
  return fs.readFileSync(path.join(SRC, rel), "utf8");
}

/** The literal path fragments under the repo root, the tails the doc's paths name. */
function tailUnderRoot(full: string): string {
  const root = "/repo";
  assert.ok(full.startsWith(root + path.sep), `${full} is not under ${root}`);
  return full.slice(root.length + 1);
}

test("the section's two notes paths are what the path builders join", () => {
  const section = sectionText();
  const paths = quotedClaim(section, "docs prompts: the two notes paths", /They live at `([^`]+)` and `([^`]+)` respectively/);
  const note = paths[1];
  const lessons = paths[2];
  assert.ok(note && lessons, "the notes paths claim no longer matches");
  assert.equal(
    tailUnderRoot(roleNotesPath("/repo", "<role>")),
    note,
    `roleNotesPath builds ${tailUnderRoot(roleNotesPath("/repo", "<role>"))}, not the ${note} the doc names`,
  );
  assert.equal(
    tailUnderRoot(roleLessonsPath("/repo", "<role>")),
    lessons,
    `roleLessonsPath builds ${tailUnderRoot(roleLessonsPath("/repo", "<role>"))}, not the ${lessons} the doc names`,
  );
});

test("the section's two alert keys are the literals the standing alerts push", () => {
  const section = sectionText();
  const keys = quotedClaim(section, "docs prompts: the two standing alert keys", /standing amber alert \(`([^`]+)`, `([^`]+)`\)/);
  const noteKey = keys[1];
  const lessonsKey = keys[2];
  assert.ok(noteKey && lessonsKey, "the alert keys claim no longer matches");
  const standings = srcText("ui/team-alert-standings.ts");
  for (const key of [noteKey, lessonsKey]) {
    assert.match(
      standings,
      new RegExp(`"${key.replace(/-/g, "\\-")}"`),
      `team-alert-standings.ts no longer pushes a standing alert keyed ${key} — the doc's ${key} has drifted`,
    );
  }
});

test("the section's doctor row name is a check name wired to checkRoleNotes", () => {
  const section = sectionText();
  const row = quotedClaim(
    section,
    "docs prompts: the doctor `role notes` row",
    /doctor`'s `([^`]+)` row warns on that over-bound state/,
  )[1];
  assert.ok(
    DOCTOR_CHECK_NAMES.includes(row as (typeof DOCTOR_CHECK_NAMES)[number]),
    `doctor-check-names.ts no longer lists ${row} — the doc's row name has drifted`,
  );
  assert.match(
    srcText("doctor/doctor.ts"),
    new RegExp(`name: "${row}", run: \\(\\) => checkRoleNotes\\(`),
    `doctor.ts no longer wires the ${row} row to checkRoleNotes`,
  );
});

test("the section's two status fields exist on the snapshot and are emitted by the payload", () => {
  const section = sectionText();
  const fields = quotedClaim(
    section,
    "docs prompts: the two status --json array fields",
    /carries the over-bound roles as a `([^`]+)` array and the over-cap lessons stores as a `([^`]+)` array of `\{ ([^}]+) \}`/,
  );
  const notesField = fields[1];
  const lessonsField = fields[2];
  const shape = fields[3];
  assert.ok(notesField && lessonsField && shape, "the status fields claim no longer matches");
  const types = srcText("status/status-types.ts");
  assert.match(types, new RegExp(`${notesField}\\?:`), `status-types.ts no longer declares ${notesField} on the snapshot`);
  assert.match(types, new RegExp(`${lessonsField}\\?:`), `status-types.ts no longer declares ${lessonsField} on the snapshot`);
  const payload = srcText("ui/status-payload.ts");
  assert.match(
    payload,
    new RegExp(`${notesField}: snap\\.${notesField}`),
    `status-payload.ts no longer emits ${notesField}`,
  );
  assert.match(
    payload,
    new RegExp(`${lessonsField}: snap\\.${lessonsField}`),
    `status-payload.ts no longer emits ${lessonsField}`,
  );
  // The doc's `{ role, bytes, lessons }` shape describes the lessons entries: compare the
  // doc's field list against the interface the reader's array carries (status-role-notes.ts).
  const shapeFile = srcText("status/status-role-notes.ts");
  const iface = /export interface RoleLessonOverCap \{([^}]+)\}/.exec(shapeFile);
  assert.ok(iface, "status-role-notes.ts no longer exports the RoleLessonOverCap interface");
  const ifaceBody = iface[1];
  assert.ok(ifaceBody, "RoleLessonOverCap's body no longer matches");
  const docFields = shape.split(",").map((f) => f.trim());
  for (const field of docFields) {
    assert.match(
      ifaceBody,
      new RegExp(`${field}:`),
      `RoleLessonOverCap no longer carries a ${field} field — the doc's { ${shape} } shape has drifted`,
    );
  }
});

test("the section's task prefill wording is role-render's line against CUSTOM_TASK_MAX_CHARS", () => {
  const section = sectionText();
  const figures = quotedClaim(section, "docs prompts: the task prefill wording", /the (\d+)-character prefill cap \(`task: N of (\d+) chars`\)/);
  const capFigure = figures[1];
  const lineFigure = figures[2];
  assert.ok(capFigure && lineFigure, "the task prefill claim no longer matches");
  assert.equal(
    Number(capFigure),
    CUSTOM_TASK_MAX_CHARS,
    `CUSTOM_TASK_MAX_CHARS is ${CUSTOM_TASK_MAX_CHARS}, not the ${capFigure} the doc names`,
  );
  assert.equal(
    Number(lineFigure),
    CUSTOM_TASK_MAX_CHARS,
    `CUSTOM_TASK_MAX_CHARS is ${CUSTOM_TASK_MAX_CHARS}, not the ${lineFigure} in the doc's quoted line`,
  );
  assert.match(
    srcText("roles/role-render.ts"),
    /`task: \$\{p\.find\.length\} of \$\{CUSTOM_TASK_MAX_CHARS\} chars`/,
    "role-render.ts no longer builds the `task: N of <cap> chars` line from CUSTOM_TASK_MAX_CHARS",
  );
});
