/** codex's half of the write guard (src/agent/write-guard.ts holds the rule): a PreToolUse hook on
 * `apply_patch`, installed by part 6/9, refuses an `apply_patch` that writes under the team root
 * but outside the run's worktree. The entry point is codex-write-guard-hook.ts beside this file.
 *
 * Codex's hook takes no argument naming the worktree, unlike claude's: codex trusts a hook by a
 * hash of its whole definition, so a command constant per build needs one trust lookup, while a
 * per-worktree argument would need one per slot (plans/codex-write-guard.md finding 3). The run's
 * directory is the payload's `cwd`, which is codex's session cwd and cannot be moved by a shell
 * `cd`, since every shell call is its own `zsh -lc`; with no `cwd` the hook returns null and lets
 * the patch run. */

import { fileURLToPath } from "node:url";
import { guardToolPayload, HOOK_TIMEOUT_SECONDS, nodeFallbackExec, strayWriteRefusal } from "../write-guard.js";
import { patchWritePaths } from "./codex-patch-paths.js";

/** The tool a codex PreToolUse hook sees for file edits; anything else is not this hook's
 * business. */
const APPLY_PATCH = "apply_patch";

/** The refusal for one codex PreToolUse payload (the hook's stdin, parsed), or null to let the
 * patch run. It acts only when `tool_name` is `"apply_patch"` and `tool_input.command` is a
 * string; each path the patch writes is refused with `strayWriteRefusal(path, cwd)` in order if it
 * is under the team root but outside the worktree, a relative path resolving from `cwd` as
 * codex resolves it. A payload naming no `cwd`, or too broken to read, returns null and the patch
 * runs. */
export function codexWriteRefusal(payload: unknown): string | null {
  const parsed = guardToolPayload(payload);
  if (parsed === null) return null;
  if (parsed.tool !== APPLY_PATCH || parsed.cwd === null) return null;
  const command = parsed.input.command;
  if (typeof command !== "string") return null;
  for (const target of patchWritePaths(command)) {
    const refusal = strayWriteRefusal(target, parsed.cwd);
    if (refusal !== null) return refusal;
  }
  return null;
}

/** The matcher the PreToolUse hook is registered with; codex sends only `apply_patch` here. */
const HOOK_MATCHER = "^apply_patch$";

/** One PreToolUse hook definition: the matcher codex filters tool calls by, the shell command
 * that runs the hook, and its timeout in seconds. Shared by the write guard's and the kill
 * guard's definitions (codex-kill-guard.ts). */
export interface CodexHookDefinition {
  matcher: string;
  command: string;
  timeout: number;
}

/** `s` as a TOML basic string, escaping `\`, `"` and every control character (U+0000–U+001F
 * and DEL), so a nodeBin or hook path with any of them still round-trips through a `-c` value. */
export function tomlString(s: string): string {
  let out = '"';
  for (const ch of s) {
    const code = ch.codePointAt(0) as number;
    if (ch === "\\") out += "\\\\";
    else if (ch === '"') out += '\\"';
    else if (code < 0x20 || code === 0x7f) out += `\\u${code.toString(16).padStart(4, "0")}`;
    else out += ch;
  }
  return out + '"';
}

/** Build one codex PreToolUse hook definition from its matcher and the compiled hook file beside
 * this module: the hook runs with `nodeBin`'s node, falling back to `node` on PATH when that
 * binary has moved (as claude's and the notes shim do). The hook file sits beside this module
 * (as both codex hook files do), so the path resolves from this module's URL and a staged build
 * (.tumwater/build/<sha>) runs its own copy and gets its own trust hash. Readers:
 * codexWriteGuardDefinition (this module), codexKillGuardDefinition (codex-kill-guard.ts). */
export function codexHookDefinition(matcher: string, hookFile: string, nodeBin: string): CodexHookDefinition {
  const hook = fileURLToPath(new URL(`./${hookFile}`, import.meta.url));
  return { matcher, command: nodeFallbackExec(nodeBin, hook), timeout: HOOK_TIMEOUT_SECONDS };
}

/** The codex write guard's definition: the PreToolUse hook on `apply_patch` that runs the
 * compiled codex-write-guard-hook.js through codexHookDefinition. */
export function codexWriteGuardDefinition(nodeBin: string = process.execPath): CodexHookDefinition {
  return codexHookDefinition(HOOK_MATCHER, "codex-write-guard-hook.js", nodeBin);
}

/** The `-c` value that installs `definitions` as the session's PreToolUse hooks, in codex's
 * `hooks.PreToolUse=[{matcher=…,hooks=[{type="command",command=…,timeout=…}]},…]` inline-table
 * shape (finding 1). ALL definitions ride this ONE value: codex is last-wins on the same config
 * key (codex-args.ts's reserved-prefix comment), so a second `-c hooks.PreToolUse=…` would
 * replace the first group instead of adding to it. */
export function codexHookArg(definitions: CodexHookDefinition[]): string {
  const groups = definitions.map(
    (definition) =>
      `{matcher=${tomlString(definition.matcher)},hooks=[{type="command",command=${tomlString(definition.command)},timeout=${definition.timeout}}]}`,
  );
  return `hooks.PreToolUse=[${groups.join(",")}]`;
}

/** The `-c` value that trusts every hook identified by a `trust.key` at its `trust.hash`, in the
 * inline-table spelling `hooks.state={<key>={trusted_hash=<hash>},…}`. ALL trusts ride this ONE
 * value for the same last-wins reason as codexHookArg. The dotted
 * `hooks.state."<key>".trusted_hash=` spelling is ignored by codex because the key contains
 * dots (finding 2). */
export function codexHookTrustArg(trusts: { key: string; hash: string }[]): string {
  const entries = trusts.map(
    (trust) => `${tomlString(trust.key)}={trusted_hash=${tomlString(trust.hash)}}`,
  );
  return `hooks.state={${entries.join(",")}}`;
}
