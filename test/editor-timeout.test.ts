import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { editInEditor } from "../src/editor.js";
import { attempt } from "./helpers/exit-capture.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";

test("editInEditor kills a wedged editor and fails loudly with a timeout instead of hanging", () => {
  const savedVisual = process.env.VISUAL;
  const savedEditor = process.env.EDITOR;
  const dir = tmpdir("editor-timeout-");
  const wedge = path.join(dir, "wedge.sh");
  fs.writeFileSync(wedge, "#!/bin/sh\nexec sleep 30\n");
  fs.chmodSync(wedge, 0o755);
  process.env.VISUAL = wedge;
  try {
    const started = Date.now();
    const out = attempt(() => editInEditor("initial text", "f.md", "pass --file <path>", 200));
    assert.ok(out.exited, "a wedged editor must not be waited out");
    assert.equal(out.code, 1);
    assert.ok(Date.now() - started < 10_000, "the bound is the point, not a slow pass");
    assert.match(out.stderr, /editor timed out after/);
  } finally {
    if (savedVisual === undefined) delete process.env.VISUAL;
    else process.env.VISUAL = savedVisual;
    if (savedEditor === undefined) delete process.env.EDITOR;
    else process.env.EDITOR = savedEditor;
  }
});
