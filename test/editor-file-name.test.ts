import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { editInEditor } from "../src/editor.js";
import { attempt } from "./helpers/exit-capture.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";

// fileName is joined onto the temp dir, so a path-shaped name would write the buffer
// outside it. Refusing it up front keeps the temp dir the only file this helper writes.

test("editInEditor refuses a path-shaped fileName before touching the temp dir", () => {
  const savedVisual = process.env.VISUAL;
  const savedEditor = process.env.EDITOR;
  process.env.VISUAL = "some-editor";
  try {
    for (const fileName of ["../evil.md", "a/b.md", "a\\b.md", ".", "..", ""]) {
      const out = attempt(() => editInEditor("initial", fileName));
      assert.ok(out.exited, `expected fail() for ${JSON.stringify(fileName)}`);
      assert.match(out.stderr, /invalid editor file name/);
    }
  } finally {
    if (savedVisual === undefined) delete process.env.VISUAL;
    else process.env.VISUAL = savedVisual;
    if (savedEditor === undefined) delete process.env.EDITOR;
    else process.env.EDITOR = savedEditor;
  }
});

test("editInEditor fails loudly when the editor exits 0 but the temp file cannot be read back", () => {
  const savedVisual = process.env.VISUAL;
  const savedEditor = process.env.EDITOR;
  const dir = tmpdir("editor-readback-");
  // The stub exits 0 but deletes the file it was handed, so the read-back fails.
  const stub = path.join(dir, "stub.cjs");
  fs.writeFileSync(
    stub,
    `const fs = require("fs"); fs.rmSync(process.argv[2]);`,
  );
  process.env.VISUAL = `"${process.execPath}" "${stub}"`;
  try {
    const out = attempt(() => editInEditor("initial", "f.md"));
    assert.ok(out.exited, "a missing read-back must fail");
    assert.match(out.stderr, /could not be read back/);
  } finally {
    if (savedVisual === undefined) delete process.env.VISUAL;
    else process.env.VISUAL = savedVisual;
    if (savedEditor === undefined) delete process.env.EDITOR;
    else process.env.EDITOR = savedEditor;
  }
});
