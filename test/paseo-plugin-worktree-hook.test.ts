/** The pure half of the plugin's worktree hook (plans/paseo-plugin.md "Setup"): the argv the
 * `worktree.create.after` hook builds and its failure cascade — driven here without the SDK,
 * the way the agent-tool-map and provider-update tests drive their halves. The expected argv is
 * the wire contract src/cli/cli-paseo.ts's `worktree-created` parser reads (`--source` and
 * `--worktree`, exactly one each); the log sentence is what the plugin shows the operator when
 * the ignored `tumwater.json` copy did not happen, and the never-throw promise is the hook's
 * documented guarantee — a failed copy must not fail Paseo's worktree. */

import test from "node:test";
import assert from "node:assert/strict";
import {
  worktreeCreatedArgv,
  runWorktreeCopyHook,
  type WorktreeCopyAnswer,
} from "../paseo-plugin/shared/worktree-hook.js";

/** A run seam answering a fixed answer, recording the argv it was asked with. */
function runStub(answer: WorktreeCopyAnswer, calls: string[][]): (args: string[]) => Promise<WorktreeCopyAnswer> {
  return async (args) => {
    calls.push(args);
    return answer;
  };
}

test("worktreeCreatedArgv builds the worktree-created wire argv the CLI parser reads", () => {
  assert.deepEqual(
    worktreeCreatedArgv({ sourceCheckout: "/repo/main", path: "/repo/slots/5" }),
    ["paseo", "worktree-created", "--source", "/repo/main", "--worktree", "/repo/slots/5"],
  );
});

test("a copied tumwater.json stays silent: the ok answer logs nothing and resolves", async () => {
  const calls: string[][] = [];
  const logged: string[] = [];
  await runWorktreeCopyHook(
    { sourceCheckout: "/repo/main", path: "/repo/slots/5" },
    runStub({ ok: true, value: undefined }, calls),
    (message) => logged.push(message),
  );
  assert.deepEqual(calls, [["paseo", "worktree-created", "--source", "/repo/main", "--worktree", "/repo/slots/5"]]);
  assert.deepEqual(logged, []);
});

test("a failed answer logs the worktree path with the CLI's message and resolves", async () => {
  const logged: string[] = [];
  await runWorktreeCopyHook(
    { sourceCheckout: "/repo/main", path: "/repo/slots/5" },
    runStub({ ok: false, message: "tumwater paseo worktree-created needs --source <dir>" }, []),
    (message) => logged.push(message),
  );
  assert.deepEqual(logged, [
    "[tumwater] no tumwater.json copy into /repo/slots/5: tumwater paseo worktree-created needs --source <dir>",
  ]);
});

test("a thrown Error logs its message and the hook still resolves — the worktree is not failed", async () => {
  const logged: string[] = [];
  await runWorktreeCopyHook(
    { sourceCheckout: "/repo/main", path: "/repo/slots/5" },
    async () => {
      throw new Error("spawn tumwater ENOENT");
    },
    (message) => logged.push(message),
  );
  assert.deepEqual(logged, ["[tumwater] no tumwater.json copy into /repo/slots/5: spawn tumwater ENOENT"]);
});

test("a thrown non-Error logs its String and the hook still resolves", async () => {
  const logged: string[] = [];
  await runWorktreeCopyHook(
    { sourceCheckout: "/repo/main", path: "/repo/slots/5" },
    async () => {
      throw "the child refused";
    },
    (message) => logged.push(message),
  );
  assert.deepEqual(logged, ["[tumwater] no tumwater.json copy into /repo/slots/5: the child refused"]);
});
