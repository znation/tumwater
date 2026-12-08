/** `tumwater paseo context`'s core (src/paseo/paseo-context.ts, part 10/13) on real temp
 * checkouts: the team's own provider and a directory without a git toplevel answer null, and an
 * initialized checkout answers the prompt naming its merge branch, `tumwater land` and the four
 * tool names. The branch's expected value comes from git itself, never from the builder. */

import test from "node:test";
import assert from "node:assert/strict";
import { sh, initializedRepo, tmpdir } from "./fixtures/repo-fixtures.js";
import { buildContextText, paseoContext } from "../src/paseo/paseo-context.js";
import { PASEO_AGENT_TOOLS } from "../src/paseo/paseo-tools.js";

test("provider tumwater gives null systemPrompt", async () => {
  assert.equal(await paseoContext(tmpdir(), "tumwater"), null);
});

test("a directory with no git toplevel answers null", async () => {
  assert.equal(await paseoContext(tmpdir(), "claude-code"), null);
});

test("an initialized checkout's prompt names its branch, tumwater land and the tools", async () => {
  const root = await initializedRepo();
  const branch = sh(root, "git", "symbolic-ref", "--short", "HEAD").trim();
  const prompt = await paseoContext(root, "claude-code");
  assert.notEqual(prompt, null);
  const text = prompt as string;
  assert.ok(text.includes(branch), `prompt should name the branch ${branch}: ${text}`);
  assert.ok(text.includes("tumwater land"), `prompt should name tumwater land: ${text}`);
  for (const tool of PASEO_AGENT_TOOLS)
    assert.ok(text.includes(tool), `prompt should name ${tool}: ${text}`);
});

test("buildContextText is pure over the branch it is given", () => {
  const text = buildContextText("trunk");
  assert.ok(text.startsWith("A tumwater team works in this repository and merges its work into trunk."));
});
