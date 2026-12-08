import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { STATUS_START, STATUS_END } from "../src/brief/brief.js";
import { ROLES } from "../src/roles/roles.js";
import { defaultConfig } from "../src/config/config.js";
import { DEFAULT_INSTANCES } from "../src/roles/runner-ids.js";

/** The README status block (between the tumwater:status markers) carries five facts only the
 * code can keep true: the role catalog count and the enabled count, the opt-in role pair, the
 * default instance count, the GitHub-issues mirror default, and the version. This test pins
 * those facts — the regexes match numbers and ids, never whole sentences, so a rewording that
 * keeps the facts true passes and only a fact that stops matching the code fails. */

const ROOT = repoRoot(fileURLToPath(import.meta.url));

/** The status block as lines, each paired with its 1-based README line number, so a failure
 * points straight at the stale sentence. Only the block between the markers is scanned. */
function statusBlock(): { text: string; lines: { n: number; text: string }[] } {
  const readmeLines = fs.readFileSync(path.join(ROOT, "README.md"), "utf8").split("\n");
  const startIdx = readmeLines.findIndex((l) => l.includes(STATUS_START));
  assert.ok(startIdx >= 0, "README.md must contain the status-start marker");
  const endIdx = readmeLines.findIndex((l, i) => i > startIdx && l.includes(STATUS_END));
  assert.ok(endIdx > startIdx, "README.md must close the status block with the status-end marker");
  return {
    text: readmeLines.slice(startIdx, endIdx + 1).join("\n"),
    lines: readmeLines
      .slice(startIdx, endIdx + 1)
      .map((text, i) => ({ n: startIdx + i + 1, text })),
  };
}

test("docs-readme-status: the role counts in the status block match ROLES and defaultConfig", () => {
  const block = statusBlock();
  const flat = block.text.replace(/\n/g, " ");
  const claim = /(\d+) of the (\d+) roles/.exec(flat);
  assert.ok(claim !== null, "the status block must claim `N of the M roles`");
  const claimedEnabled = Number(claim?.[1]);
  const claimedCatalog = Number(claim?.[2]);
  const codeCatalog = ROLES.length;
  const codeEnabled = ROLES.filter((r) => defaultConfig().roles[r.id]?.enabled !== false).length;
  const line = block.lines.find((l) => /\d+ of the \d+ roles/.test(l.text))?.n;
  assert.equal(
    claimedCatalog,
    codeCatalog,
    `README.md:${line} claims "${claim?.[0]}" but the role catalog (src/roles/role-catalog.ts ROLES) has ${codeCatalog} roles`,
  );
  assert.equal(
    claimedEnabled,
    codeEnabled,
    `README.md:${line} claims "${claim?.[0]}" but defaultConfig() enables ${codeEnabled} of ${codeCatalog} roles`,
  );
});

test("docs-readme-status: the opt-in role ids named in the status block are exactly the ones defaultConfig disables", () => {
  const block = statusBlock();
  const flat = block.text.replace(/\n/g, " ");
  const named = new Set(
    [...flat.matchAll(/roles\.(\w+)\.enabled/g)].map((m) => m?.[1]).filter((id): id is string => id !== undefined),
  );
  const codeDisabled = new Set(
    ROLES.filter((r) => defaultConfig().roles[r.id]?.enabled === false).map((r) => r.id),
  );
  const line = block.lines.find((l) => /roles\.\w+\.enabled/.test(l.text))?.n;
  assert.deepEqual(
    [...named].sort(),
    [...codeDisabled].sort(),
    `README.md:${line} names roles.*.enabled for {${[...named].join(", ")}} but defaultConfig() disables {${[...codeDisabled].join(", ")}}`,
  );
});

test("docs-readme-status: the parallel-instance claim equals DEFAULT_INSTANCES", () => {
  const block = statusBlock();
  const flat = block.text.replace(/\n/g, " ");
  const claim = /each run (\d+) parallel work instances/.exec(flat);
  assert.ok(claim !== null, "the status block must claim `each run N parallel work instances`");
  const claimed = Number(claim?.[1]);
  const line = block.lines.find((l) => /each run \d+ parallel work instances/.test(l.text))?.n;
  assert.equal(
    claimed,
    DEFAULT_INSTANCES,
    `README.md:${line} claims "${claim?.[0]}" but DEFAULT_INSTANCES is ${DEFAULT_INSTANCES} (src/roles/runner-ids.ts)`,
  );
});

test("docs-readme-status: the GitHub-issues mirror default claim matches defaultConfig", () => {
  const block = statusBlock();
  const mirrorLine = block.lines.find((l) => l.text.includes("GitHub-issues mirror"));
  assert.ok(mirrorLine !== undefined, "the status block must mention the GitHub-issues mirror");
  const claim = /GitHub-issues mirror is (on|off) by default/.exec(mirrorLine.text);
  assert.ok(claim !== null, `README.md:${mirrorLine.n} must say whether the mirror is on or off by default`);
  const codeOn = defaultConfig().githubIssues?.enabled === true;
  assert.equal(
    claim?.[1] === "on",
    codeOn,
    `README.md:${mirrorLine.n} claims the GitHub-issues mirror is "${claim?.[1]} by default" but defaultConfig().githubIssues.enabled is ${codeOn}`,
  );
});

test("docs-readme-status: the block's version equals package.json's version", () => {
  const block = statusBlock();
  const claim = /\*\*v(\d+\.\d+\.\d+)\*\*/.exec(block.text);
  assert.ok(claim !== null, "the status block must open with **vX.Y.Z**");
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")) as { version: string };
  const line = block.lines.find((l) => /\*\*v\d+\.\d+\.\d+\*\*/.test(l.text))?.n;
  assert.equal(
    claim?.[1],
    pkg.version,
    `README.md:${line} claims "${claim?.[0]}" but package.json's version is ${pkg.version}`,
  );
});
