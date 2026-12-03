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
  // Ignore SIGTERM and run for 3s: only the SIGKILL bound stops it promptly. With the default
  // killSignal the call would return after ~3s and the elapsed assertion below would fail.
  const wedge = path.join(dir, "wedge.cjs");
  fs.writeFileSync(
    wedge,
    'process.on("SIGTERM", () => {});\nconst end = Date.now() + 3000;\nwhile (Date.now() < end) {}\n',
  );
  process.env.VISUAL = `"${process.execPath}" "${wedge}"`;
  try {
    const started = Date.now();
    const out = attempt(() => editInEditor("initial text", "f.md", "pass --file <path>", 200));
    assert.ok(out.exited, "a wedged editor must not be waited out");
    assert.equal(out.code, 1);
    assert.ok(Date.now() - started < 2_000, "the SIGKILL bound, not a TERM the editor can ignore");
    assert.match(out.stderr, /editor timed out after/);
  } finally {
    if (savedVisual === undefined) delete process.env.VISUAL;
    else process.env.VISUAL = savedVisual;
    if (savedEditor === undefined) delete process.env.EDITOR;
    else process.env.EDITOR = savedEditor;
  }
});
