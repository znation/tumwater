// Pins docs/backends.md's "## OpenCode" section's shipped claims to the code they cite, so the
// prose cannot quote a dead fact: renaming a denied permission action, changing the
// OPENCODE_MIN_VERSION floor or the doctor's brew hint, moving opencodeDbPath or
// opencodeSpillDir, or flipping the FreeTierError classification fails the case that quotes it.
// The behavior itself is tested in test/opencode-run.test.ts and test/opencode-config.test.ts;
// this file only pins the doc.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { opencodeConfigContent } from "../src/agent/opencode/opencode-config.js";
import {
  opencodeBackend,
  OPENCODE_MIN_VERSION,
  opencodeSpillDir,
} from "../src/agent/opencode/opencode-backend.js";
import { opencodeDbPath } from "../src/paths.js";
import { tmpdir, makeRepo, headSha } from "./fixtures/repo-fixtures.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));

/** The OpenCode section of docs/backends.md: from its `## OpenCode` heading to the next `## `
 * heading, with newlines flattened to spaces so a sentence read across wrapped lines still
 * matches one regex. */
function openCodeSection(): string {
  const lines = fs.readFileSync(path.join(ROOT, "docs/backends.md"), "utf8").split("\n");
  const start = lines.findIndex((l) => l.startsWith("## OpenCode"));
  assert.ok(start >= 0, "docs/backends.md must contain a `## OpenCode` section");
  const end = lines.findIndex((l, i) => i > start && l.startsWith("## "));
  return lines.slice(start, end === -1 ? lines.length : end).join("\n").replace(/\s+/g, " ");
}

/** Parse the injected config opencodeConfigContent builds for `opts`. */
function buildConfig(opts: { cwd: string; operatorMcpNames: string[] }): {
  permissions: { action: string; effect: string }[];
  mcp?: { servers: Record<string, { disabled: boolean }> };
} {
  return JSON.parse(opencodeConfigContent(opts));
}

test("docs-backends-opencode: the section's denied-tool list matches the injected config's permissions", () => {
  const section = openCodeSection();
  const match = /denies (.+?) and (`[a-z]+`)\./.exec(section);
  assert.ok(match !== null, "docs/backends.md's OpenCode section must state the denied tools in one 'denies … and …' sentence");
  const docActions = [...`${match[1]}${match[2]}`.matchAll(/`([^`]+)`/g)].map((m) => m[1]);

  const config = buildConfig({ cwd: tmpdir(), operatorMcpNames: [] });
  const codeActions = config.permissions.filter((p) => p.effect === "deny").map((p) => p.action);
  assert.deepEqual(
    docActions,
    codeActions,
    `docs/backends.md's OpenCode section denies ${JSON.stringify(docActions)} but opencodeConfigContent's permissions deny ${JSON.stringify(codeActions)}`,
  );
  assert.ok(
    !codeActions.includes("read"),
    "docs/backends.md says the config never denies `read`, but the parsed config denies it",
  );
  assert.ok(
    section.includes('never denies `read`'),
    "docs/backends.md's OpenCode section must state `read` is never denied",
  );
});

test("docs-backends-opencode: every operator MCP server is disabled and none is added", () => {
  const section = openCodeSection();
  assert.ok(
    section.includes('disables every operator MCP server'),
    "docs/backends.md's OpenCode section must claim every operator MCP server is disabled",
  );
  const config = buildConfig({ cwd: tmpdir(), operatorMcpNames: ["funes", "tumwater"] });
  assert.ok(config.mcp !== undefined, "opencodeConfigContent must emit an mcp.servers block for operator MCP names");
  assert.deepEqual(
    config.mcp.servers,
    { funes: { disabled: true }, tumwater: { disabled: true } },
    "every operator MCP server entry in the injected config must be { disabled: true } — an addition would break the doc's 'disables every operator MCP server' claim",
  );
});

test("docs-backends-opencode: the version floor and the doctor's brew hint match the doc", () => {
  const section = openCodeSection();
  assert.ok(
    section.includes(`**${OPENCODE_MIN_VERSION} or later**`),
    `docs/backends.md's OpenCode section must quote the version floor; OPENCODE_MIN_VERSION is ${JSON.stringify(OPENCODE_MIN_VERSION)}`,
  );
  assert.ok(
    section.includes("`brew install opencode`"),
    "docs/backends.md's OpenCode section must name `brew install opencode` as the doctor's fix",
  );
  const doctorSource = fs.readFileSync(path.join(ROOT, "src/doctor/doctor-checks.ts"), "utf8");
  assert.ok(
    doctorSource.includes('"run `brew install opencode`"'),
    `src/doctor/doctor-checks.ts's opencode row must pass the hint "run \`brew install opencode\`" to minVersionOutcome; the doc quotes the hint \`${OPENCODE_MIN_VERSION}\` floor`,
  );
});

test("docs-backends-opencode: the shared session database path matches opencodeDbPath", () => {
  const section = openCodeSection();
  const dbPath = opencodeDbPath(tmpdir());
  assert.ok(
    section.includes(".tumwater/opencode/opencode.db"),
    "docs/backends.md's OpenCode section must cite `.tumwater/opencode/opencode.db`",
  );
  assert.ok(
    dbPath.endsWith(path.join(".tumwater", "opencode", "opencode.db")),
    `opencodeDbPath must end with .tumwater/opencode/opencode.db; it returned ${dbPath}`,
  );
});

test("docs-backends-opencode: the spill dir shape matches opencodeSpillDir for a real repo", () => {
  const section = openCodeSection();
  assert.ok(
    section.includes("~/.local/share/opencode/shell/<root commit>/"),
    "docs/backends.md's OpenCode section must cite the `~/.local/share/opencode/shell/<root commit>/` spill shape",
  );
  const repo = makeRepo();
  const spill = opencodeSpillDir(repo);
  const rootCommit = headSha(repo);
  assert.equal(
    spill,
    path.join(os.homedir(), ".local", "share", "opencode", "shell", rootCommit),
    `opencodeSpillDir must return ~/.local/share/opencode/shell/<root commit>; it returned ${JSON.stringify(spill)} for root commit ${rootCommit}`,
  );
});

test("docs-backends-opencode: the free-tier refusal claim matches classifyExit", () => {
  const section = openCodeSection();
  assert.ok(
    section.includes('free-tier refusal as a provider failure that moves the job to its tier\'s `fallback`'),
    "docs/backends.md's OpenCode section must claim a free-tier refusal moves the job to its fallback, never a config error",
  );
  const freeTier = opencodeBackend.classifyExit({
    code: 1,
    stderr: "403 FreeTierError: OpenCode's free tier can only be used from within OpenCode",
    killed: false,
  });
  assert.equal(
    freeTier.transientBackend,
    true,
    "a FreeTierError stderr must classify as a transient backend failure (the fallback move the doc claims)",
  );
  assert.equal(freeTier.configError, undefined, "a FreeTierError stderr must never classify as a config error");

  const modelUnavailable = opencodeBackend.classifyExit({
    code: 1,
    stderr: "Model unavailable: opencode/no-such-model",
    killed: false,
  });
  assert.equal(
    modelUnavailable.configError,
    true,
    "a `Model unavailable` stderr must classify as the config error the doc contrasts with the free-tier case",
  );
});
