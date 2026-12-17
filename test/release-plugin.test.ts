/** scripts/release.mjs and the Paseo plugin (DEVELOPMENT.md "The Paseo plugin"). The plugin's
 * package.json carries the version npm last got until a cut bumps it, so an unbumped plugin
 * looks unchanged to the Release workflow, which then publishes nothing: 0.19.0/0.19.1 shipped
 * five plugin commits that way. --status reports the plugin's state, and the release path
 * refuses a plugin that changed since npm's version was built. Each test runs the script in a
 * throwaway repo with a fake `npm` (and a fake `gh` where the cut gets that far), so nothing
 * touches the network. The fake npm refuses any registry but npmjs.org, which is where the
 * workflow publishes: a lagging mirror would call a published version new. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { headSha, makeRepo, pushedRepo, seedCommit, seedPackage, sh, tmpdir } from "./fixtures/repo-fixtures.js";
import { pathPrepend, writeScript } from "./fakes/fake-commands.js";

const SCRIPT = fileURLToPath(new URL("../../scripts/release.mjs", import.meta.url));

function runRelease(root: string, args: string[]): { status: number | null; stdout: string; stderr: string } {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: root, encoding: "utf8" });
}

/** Commit a paseo-plugin/package.json at `version`: the commit a version-only fallback finds. */
function seedPlugin(root: string, version: string): string {
  fs.mkdirSync(path.join(root, "paseo-plugin"), { recursive: true });
  const manifest = `${JSON.stringify({ name: "tumwater-paseo", version }, null, 2)}\n`;
  seedCommit(root, "paseo-plugin/package.json", manifest, `plugin ${version}`);
  return headSha(root);
}

/** A fake npm whose `view` prints `stdout` and exits `code`, after checking it was asked the
 * npmjs.org registry. Returns the PATH restore function. */
function fakeNpm(stdout: string, code = 0): () => void {
  const dir = tmpdir("release-npm-");
  fs.writeFileSync(path.join(dir, "answer.json"), stdout);
  writeScript(
    path.join(dir, "npm"),
    `case "$*" in *"--registry https://registry.npmjs.org/"*) ;; *) echo "fake npm: wrong registry in: $*" >&2; exit 2;; esac
[ "$1" = "view" ] || { echo "fake npm: unexpected $*" >&2; exit 2; }
cat "${dir}/answer.json"; exit ${code}`,
  );
  return pathPrepend(dir);
}

const E404 = JSON.stringify({ error: { code: "E404", summary: "No match found for version 0.1.4" } });
/** npm 11 answers a version spec with an array of manifests. */
const published = (version: string, gitHead?: string): string =>
  JSON.stringify([{ name: "tumwater-paseo", version, ...(gitHead ? { gitHead } : {}) }]);

function status(root: string): string {
  const r = runRelease(root, ["--status"]);
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("--status prints no plugin line in a checkout without paseo-plugin/", () => {
  const root = makeRepo();
  seedPackage(root, "0.1.0");
  assert.doesNotMatch(status(root), /^plugin:/m);
});

test("--status says a plugin version npm lacks is published by the tag", () => {
  const root = makeRepo();
  seedPackage(root, "0.1.0");
  seedPlugin(root, "0.1.4");
  const restore = fakeNpm(E404, 1);
  try {
    assert.match(status(root), /^plugin: tumwater-paseo 0\.1\.4: not on npm yet — the tag publishes it$/m);
  } finally {
    restore();
  }
});

test("--status says a published plugin unchanged since its npm gitHead needs nothing", () => {
  const root = makeRepo();
  seedPackage(root, "0.1.0");
  const built = seedPlugin(root, "0.1.3");
  seedCommit(root, "src.txt", "outside the plugin\n", "a tumwater change");
  const restore = fakeNpm(published("0.1.3", built));
  try {
    assert.match(status(root), /^plugin: tumwater-paseo 0\.1\.3: on npm, unchanged since$/m);
  } finally {
    restore();
  }
});

test("--status says a published plugin changed since its npm gitHead must be bumped", () => {
  const root = makeRepo();
  seedPackage(root, "0.1.0");
  seedPlugin(root, "0.1.3");
  seedCommit(root, "paseo-plugin/index.server.ts", "// built\n", "plugin change npm got");
  const built = headSha(root);
  seedCommit(root, "paseo-plugin/index.server.ts", "// after\n", "plugin change after the publish");
  // The gitHead, not the version commit, is the baseline: the change before it is published.
  const restore = fakeNpm(published("0.1.3", built));
  try {
    assert.match(
      status(root),
      /^plugin: tumwater-paseo 0\.1\.3: on npm, but paseo-plugin\/ changed in 1 commit\(s\) since — bump it before the tag/m,
    );
  } finally {
    restore();
  }
});

test("--status falls back to the version commit when npm records no gitHead this clone has", () => {
  const root = makeRepo();
  seedPackage(root, "0.1.0");
  seedPlugin(root, "0.1.1");
  seedCommit(root, "paseo-plugin/index.server.ts", "// later\n", "plugin change");
  // A hand publish has no gitHead; an object answer is older npms' shape for one manifest.
  const restore = fakeNpm(JSON.stringify({ name: "tumwater-paseo", version: "0.1.1" }));
  try {
    assert.match(status(root), /^plugin: tumwater-paseo 0\.1\.1: on npm, but paseo-plugin\/ changed in 1 commit\(s\) since/m);
  } finally {
    restore();
  }
});

test("--status names an npm failure that is not a 404 instead of guessing", () => {
  const root = makeRepo();
  seedPackage(root, "0.1.0");
  seedPlugin(root, "0.1.3");
  const restore = fakeNpm(JSON.stringify({ error: { code: "ETIMEDOUT", summary: "request timed out" } }), 1);
  try {
    assert.match(status(root), /^plugin: tumwater-paseo 0\.1\.3: npm view tumwater-paseo@0\.1\.3 failed: request timed out$/m);
  } finally {
    restore();
  }
});

/** A pushed repo whose plugin is published at 0.1.3 and then changed, unpushed. */
function changedPluginRepo(): { root: string; origin: string; pushed: string } {
  const { root, origin } = pushedRepo("0.1.0");
  seedPlugin(root, "0.1.3");
  sh(root, "git", "push", "origin", "main");
  const pushed = headSha(root);
  seedCommit(root, "paseo-plugin/index.server.ts", "// unpublished\n", "plugin change");
  return { root, origin, pushed };
}

test("release refuses a plugin changed since npm got its version, before pushing or tagging", () => {
  const { root, origin, pushed } = changedPluginRepo();
  const restore = fakeNpm(published("0.1.3", pushed));
  try {
    const r = runRelease(root, ["patch"]);

    assert.equal(r.status, 1);
    assert.match(r.stderr, /paseo-plugin\/ changed in 1 commit\(s\) since/);
    assert.match(r.stderr, /plugin change/, "the refusal lists the unpublished commits");
    assert.match(r.stderr, /Bump paseo-plugin\/package\.json and its lockfile, merge it, then re-cut/);
    assert.equal(sh(root, "git", "tag", "-l", "v0.1.0"), "", "no local tag");
    assert.equal(sh(origin, "git", "rev-parse", "main"), pushed, "main was not pushed");
  } finally {
    restore();
  }
});

test("release refuses when npm cannot say whether the plugin is published", () => {
  const { root } = changedPluginRepo();
  const restore = fakeNpm("not json", 1);
  try {
    const r = runRelease(root, ["patch"]);

    assert.equal(r.status, 1);
    assert.match(r.stderr, /cannot check the Paseo plugin — tumwater-paseo 0\.1\.3: npm view tumwater-paseo@0\.1\.3 failed/);
    assert.equal(sh(root, "git", "tag", "-l", "v0.1.0"), "", "no local tag");
  } finally {
    restore();
  }
});

test("release tags when the changed plugin is bumped to a version npm lacks", () => {
  const { root } = changedPluginRepo();
  seedPlugin(root, "0.1.4");
  const restoreNpm = fakeNpm(E404, 1);
  const ghDir = tmpdir("release-gh-");
  const run = JSON.stringify({ databaseId: 4242, status: "completed", conclusion: "success" });
  writeScript(
    path.join(ghDir, "gh"),
    `if [ "$2" = "list" ]; then echo '[${run}]'; else echo '${run}'; fi`,
  );
  const restoreGh = pathPrepend(ghDir);
  try {
    const r = runRelease(root, ["patch"]);

    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /tag v0\.1\.0 pushed/);
  } finally {
    restoreGh();
    restoreNpm();
  }
});
