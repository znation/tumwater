import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { initializedRepo, makeRepo, sh, teamWorkspace } from "./fixtures/repo-fixtures.js";
import { teamWorkspaceMessage } from "../src/gates/readiness-gates.js";
import { cli } from "./helpers/cli-harness.js";

test("principles prints the file, the usage line, and the text (trimmed)", async () => {
  const repo = await initializedRepo();
  fs.writeFileSync(path.join(repo, "PRINCIPLES.md"), "# Principles\n\n- Keep it small.\n");
  sh(repo, "git", "add", "PRINCIPLES.md");
  sh(repo, "git", "commit", "-q", "-m", "principles");
  const r = await cli(repo, "principles");
  assert.equal(r.code, 0);
  assert.equal(r.stdout, "PRINCIPLES.md\nprinciples: 30 of 4000 chars\n# Principles\n\n- Keep it small.\n");
});

test("principles --json prints file/text/chars/maxChars", async () => {
  const repo = await initializedRepo();
  fs.writeFileSync(path.join(repo, "PRINCIPLES.md"), "# Principles\n\n- Keep it small.\n");
  sh(repo, "git", "add", "PRINCIPLES.md");
  sh(repo, "git", "commit", "-q", "-m", "principles");
  const r = await cli(repo, "principles", "--json");
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), {
    file: "PRINCIPLES.md",
    text: "# Principles\n\n- Keep it small.",
    chars: 30,
    maxChars: 4000,
  });
});

test("principles prints the whole file even over the cap", async () => {
  const repo = await initializedRepo();
  const text = "x".repeat(4001);
  fs.writeFileSync(path.join(repo, "PRINCIPLES.md"), text + "\n");
  sh(repo, "git", "add", "PRINCIPLES.md");
  sh(repo, "git", "commit", "-q", "-m", "over-cap");
  const r = await cli(repo, "principles");
  assert.equal(r.code, 0);
  assert.equal(r.stdout, `PRINCIPLES.md\nprinciples: 4001 of 4000 chars\n${text}\n`);
});

test("principles fails when PRINCIPLES.md is missing, even with --json", async () => {
  const repo = makeRepo();
  let r = await cli(repo, "principles");
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /no PRINCIPLES\.md found — run tumwater init first/);
  r = await cli(repo, "principles", "--json");
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /no PRINCIPLES\.md found/);
  assert.equal(r.stdout, "");
});

test("principles in a team workspace names the owning team root", async () => {
  const { root, slot } = teamWorkspace();
  const r = await cli(slot, "principles");
  assert.equal(r.code, 1);
  assert.ok(r.stderr.includes(teamWorkspaceMessage(root)));
});

test("principles refuses unknown arguments and writes nothing", async () => {
  const repo = await initializedRepo();
  fs.writeFileSync(path.join(repo, "PRINCIPLES.md"), "# Principles\n");
  sh(repo, "git", "add", "PRINCIPLES.md");
  sh(repo, "git", "commit", "-q", "-m", "principles");
  const head = sh(repo, "git", "rev-parse", "HEAD");
  for (const args of [["--grep", "x"], ["extra"]]) {
    const r = await cli(repo, "principles", ...args);
    assert.notEqual(r.code, 0);
  }
  assert.equal(sh(repo, "git", "status", "--porcelain"), "");
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), head);
});
