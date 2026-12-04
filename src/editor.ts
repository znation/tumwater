// Open text in the operator's editor, the way `git commit` and `crontab -e` do. A general
// leaf I/O capability (it spawns $VISUAL/$EDITOR on a temp file and reads the result back),
// shared by the commands across the cli/ and inbox/ bodies — so it lives at the root tier
// beside terminal.ts (its only in-tree I/O dependency), not in the cli/ command layer.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fail } from "./terminal.js";
import { removeTree } from "./files/files.js";
import { errCode } from "./errno.js";
import { errorMessage } from "./text/text.js";

/** Signal number → name, for the shell's 128+n convention: a shell that does not re-raise a
 * signal-killed child (dash on Linux) exits with 128+signo, so node sees an exit status where
 * bash on macOS lets it see the signal. Keyed by number, so a later alias (SIGABRT over SIGIOT)
 * wins; any name is fine for the message. */
const SIGNAL_NAMES: Record<number, string> = Object.fromEntries(
  Object.entries(os.constants.signals).map(([name, n]) => [n, name]),
);

/** How an editor run ended, naming a signal even when the shell folded it into 128+n. A null
 * status (spawn error, signal) and a plain non-zero status fall through unchanged. */
function exitReason(r: { error?: Error; signal: NodeJS.Signals | null; status: number | null }): string {
  if (r.error) return r.error.message;
  if (r.signal) return `signal ${r.signal}`;
  // The editor value runs through `sh -c`, and sh reports a command it could not launch as
  // 127 (not found) or 126 (found but not executable) — most often the $EDITOR/$VISUAL value
  // itself is a typo or a path to a binary that is not installed. A bare "status 127" tells
  // the user only that sh refused, so name the likely cause and the env var to fix, the way
  // the no-editor arm does. Occasionally the 127/126 came from inside the editor's own shell
  // script rather than the editor command; an occasionally-missed guess still beats a bare
  // status code that never suggests anything.
  if (r.status === 127) return "the editor command was not found (exit 127) — check $EDITOR/$VISUAL";
  if (r.status === 126) return "the editor command was found but not executable (exit 126) — check $EDITOR/$VISUAL";
  const signalled = r.status !== null && r.status > 128 ? SIGNAL_NAMES[r.status - 128] : undefined;
  return signalled ? `signal ${signalled}` : `status ${r.status}`;
}

/** How long the editor may run before it is killed and the command fails the editor's way.
 * Generous on purpose: a human editing a long file in `code -w` waits longer than any bound
 * tighter than this. */
const EDITOR_TIMEOUT_MS = 15 * 60_000;

/** Write `initial` to a temp file named `fileName`, run `$VISUAL` (else `$EDITOR`) on it, and
 * return the saved text. `fileName` must be a plain base name: it is joined onto the temp dir,
 * so a path-shaped, empty, `.` or `..` name is refused before the temp dir is created. The
 * editor value runs through `sh -c` (git's convention) so one with arguments, like `code -w`,
 * works. There is no `vi` fallback: a script without a TTY must fail rather than hang. The spawn
 * is bounded by EDITOR_TIMEOUT_MS (an injectable seam): a wedged editor otherwise hangs the
 * command with no bound at all. A missing editor, an invalid `fileName`, a spawn error, a
 * non-zero exit, a signal, a timeout, or a failed read-back of the file after a clean editor
 * exit fails the command (`fallback` ends the no-editor message); the temp dir is removed
 * before the failure exits. */

export function editInEditor(
  initial: string,
  fileName: string,
  fallback = "pass the new text or --file <path>",
  timeoutMs = EDITOR_TIMEOUT_MS,
): string {
  const editor = (process.env.VISUAL || process.env.EDITOR || "").trim();
  if (editor === "") fail(`no editor: set $VISUAL or $EDITOR, or ${fallback}`);
  // fileName is joined onto the temp dir un-sanitized, so a caller that passes a path (or
  // "..", or an empty name) would write the buffer outside the temp dir. Every call site
  // passes a plain base name, so refuse anything else before the temp dir is created.
  if (
    fileName === "" ||
    fileName === "." ||
    fileName === ".." ||
    fileName.includes("/") ||
    fileName.includes("\\") ||
    path.basename(fileName) !== fileName
  ) {
    fail(`invalid editor file name ${JSON.stringify(fileName)}: pass a plain file name, not a path`);
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tumwater-edit-"));
  let saved: string | undefined;
  let failure: string | undefined;
  try {
    const file = path.join(dir, fileName);
    fs.writeFileSync(file, `${initial}\n`);
    const r = spawnSync("sh", ["-c", `${editor} "$1"`, "sh", file], {
      stdio: "inherit",
      timeout: timeoutMs,
      // SIGKILL, not TERM: a wedged editor that catches SIGTERM must still be stopped.
      killSignal: "SIGKILL",
    });
    if (errCode(r.error) === "ETIMEDOUT") {
      failure = `editor timed out after ${Math.round(timeoutMs / 1000)}s; nothing changed`;
    } else if (r.error || r.status !== 0) {
      failure = `editor exited with ${exitReason(r)}; nothing changed`;
    } else {
      try {
        saved = fs.readFileSync(file, "utf8");
      } catch (err) {
        failure = `editor succeeded but the temp file could not be read back: ${errorMessage(err)}`;
      }
    }
  } finally {
    removeTree(dir);
  }
  // fail() exits the process, which would skip the finally above, so it runs after cleanup.
  if (failure !== undefined) fail(failure);
  return saved as string;
}
