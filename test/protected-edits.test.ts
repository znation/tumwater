import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { protectedEditReason } from "../src/review/protected-edits.js";
import { ensureWorktree } from "../src/git/worktree.js";
import { makeRepo, sh } from "./fixtures/repo-fixtures.js";

const block = (body: string) => `<!-- tumwater:prompt:start -->\n${body}\n<!-- tumwater:prompt:end -->\n`;
const BASE_README = `# T\n\n${block("the prompt")}\n## Status\n\nold\n`;

/** A repo whose main carries `base`, and a worktree whose working tree then gets `edit`
 * (a null value deletes the file); returns the reason for the changed files under `role`. */
async function reason(
  base: Record<string, string>,
  edit: Record<string, string | null>,
  role = "improve",
): Promise<string | undefined> {
  const root = makeRepo();
  for (const [f, c] of Object.entries(base)) fs.writeFileSync(path.join(root, f), c);
  sh(root, "git", "add", "-A");
  sh(root, "git", "commit", "-m", "base");
  const wt = await ensureWorktree(root, "improve", "main");
  for (const [f, c] of Object.entries(edit)) {
    if (c === null) fs.rmSync(path.join(wt, f));
    else fs.writeFileSync(path.join(wt, f), c);
  }
  return protectedEditReason(wt, "main", Object.keys(edit), role);
}

for (const file of ["README.md", "TUMWATER.md"]) {
  test(`${file}: a changed, removed, or deleted prompt block is rejected`, async () => {
    const base = { [file]: BASE_README };
    assert.match((await reason(base, { [file]: BASE_README.replace("the prompt", "other") }))!, new RegExp(`^${file.replace(".", "\\.")} changes the brief`));
    assert.ok(await reason(base, { [file]: "# T\n" }));
    assert.ok(await reason(base, { [file]: null }));
  });

  test(`${file}: an edit outside the markers, or a moved block, passes`, async () => {
    const base = { [file]: BASE_README };
    assert.equal(await reason(base, { [file]: BASE_README.replace("old", "new") }), undefined);
    assert.equal(await reason(base, { [file]: `${block("the prompt")}\n# T\n\n## Status\n\nold\n` }), undefined);
  });
}

test("a file whose base had no block may gain one", async () => {
  assert.equal(await reason({ "README.md": "# T\n" }, { "README.md": BASE_README }), undefined);
});

test("PRINCIPLES.md is editable only by the director and steward", async () => {
  const base = { "PRINCIPLES.md": "# P\n" };
  const edit = { "PRINCIPLES.md": "# P\n- x\n" };
  assert.match((await reason(base, edit, "improve"))!, /edited by the improve role/);
  assert.match((await reason(base, edit, "feature-2"))!, /edited by the feature-2 role/);
  assert.equal(await reason(base, edit, "director"), undefined);
  assert.equal(await reason(base, edit, "steward"), undefined);
});

const LESSONS_BASE = "<!-- next: L2 -->\n- L1 (2026-12-15): comment lines cap at 100 code points\n";
const LESSONS_GOOD_EDIT =
  "<!-- next: L3 -->\n- L1 (2026-12-15): comment lines cap at 100 code points\n- L2 (2026-12-16): run tsc unpiped\n";

test("LESSONS.md is editable only by the director and steward", async () => {
  const base = { "LESSONS.md": LESSONS_BASE };
  const edit = { "LESSONS.md": LESSONS_GOOD_EDIT };
  assert.match((await reason(base, edit, "feature"))!, /LESSONS.md is edited by the feature role/);
  assert.match((await reason(base, edit, "feature-2"))!, /LESSONS.md is edited by the feature-2 role/);
  assert.equal(await reason(base, edit, "director"), undefined);
  assert.equal(await reason(base, edit, "steward"), undefined);
});

test("a steward LESSONS.md edit is refused when the file does not parse or is over a cap", async () => {
  const base = { "LESSONS.md": LESSONS_BASE };
  // Thirteen lessons: a valid store one past the count cap — the refusal names the cap.
  const thirteen =
    `<!-- next: L14 -->\n${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((n) => `- L${n} (2026-12-15): lesson ${n}`).join("\n")}\n`;
  assert.match((await reason(base, { "LESSONS.md": thirteen }, "steward"))!, /at most 12 lessons/);
  // Twelve lessons past the whole-file cap, each under the per-lesson cap: the byte refusal names
  // the store cap.
  const big =
    `<!-- next: L13 -->\n${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => `- L${n} (2026-12-15): ${"x".repeat(170)}`).join("\n")}\n`;
  assert.match((await reason(base, { "LESSONS.md": big }, "steward"))!, /at most 2048 bytes/);
  // A file that does not parse is refused too.
  assert.match((await reason(base, { "LESSONS.md": "not lessons\n" }, "steward"))!, /does not parse/);
  // A well-formed edit under every cap passes.
  assert.equal(await reason(base, { "LESSONS.md": LESSONS_GOOD_EDIT }, "steward"), undefined);
});

test("a steward LESSONS.md edit with an over-cap section is refused naming the section", async () => {
  const base = { "LESSONS.md": LESSONS_BASE };
  // Thirteen lessons under `## feature` — one past the per-section count cap; the all-roles
  // lesson above stands under the cap, so the refusal names the over-cap section alone.
  const featureFull =
    `<!-- next: L16 -->\n- L1 (2026-12-15): comment lines cap at 100 code points\n\n## feature\n` +
    [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map((n) => `- L${n} (2026-12-15): lesson ${n}`).join("\n") +
    "\n";
  assert.match(
    (await reason(base, { "LESSONS.md": featureFull }, "steward"))!,
    /LESSONS.md's feature section holds 13 lessons — at most 12 lessons/,
  );
  // A sectioned file under every per-section cap passes the same gate.
  const sectioned =
    "<!-- next: L3 -->\n- L1 (2026-12-15): comment lines cap at 100 code points\n\n## feature\n- L2 (2026-12-16): run tsc unpiped\n";
  assert.equal(await reason(base, { "LESSONS.md": sectioned }, "steward"), undefined);
});

test("a change touching neither file returns undefined", async () => {
  assert.equal(await reason({ "a.md": "x\n" }, { "a.md": "y\n" }), undefined);
});
