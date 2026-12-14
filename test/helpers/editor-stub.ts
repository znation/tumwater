/** The editor-stub factory the `$VISUAL`/`$EDITOR` tests share: writes a node script that
 * records the buffer the editor was handed (`file`, argv[2]) to `<name>.received`, then runs
 * `body` — JS with `fs`, `file`, and `text` (the recorded buffer) in scope. Returns the env
 * to hand to the CLI driver under `varName` (`EDITOR` by default; `VISUAL` for the tests that
 * pin the preferred half of the pair) plus the received-buffer path. `dir` places the stub's
 * script and received file in a scratch directory the test already holds; without it each
 * stub gets its own `tmpdir("tumwater-stub-")`.
 * Callers: cli.test.ts, cli-brief-command.test.ts, docs-cli-steer-prompt.test.ts,
 * docs-cli-steer-git.test.ts, docs-cli-steer-backlog-mutate.test.ts (VISUAL),
 * backlog-write-edit-editor.test.ts, questions-answer-editor.test.ts, prompt-commands.test.ts
 * (whose withEditor rig keeps its own env save/restore and null-body no-editor arm). */
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "../fixtures/repo-fixtures.js";

export function editorStub(
  name: string,
  body: string,
  opts?: { dir?: string; varName?: "EDITOR" | "VISUAL" },
): { env: NodeJS.ProcessEnv; received: string } {
  const dir = opts?.dir ?? tmpdir("tumwater-stub-");
  const received = path.join(dir, `${name}.received`);
  const script = path.join(dir, `${name}.cjs`);
  fs.writeFileSync(
    script,
    `const fs = require("fs"); const file = process.argv[2]; const text = fs.readFileSync(file, "utf8");\n` +
      `fs.writeFileSync(${JSON.stringify(received)}, text);\n${body}\n`,
  );
  const varName = opts?.varName ?? "EDITOR";
  return { env: { [varName]: `"${process.execPath}" "${script}"` }, received };
}
