import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { readJson } from "./helpers/json-read.js";

/** Pin the packaging metadata that makes the npm package publishable and the two workflow
 * triggers, so the merge gate's `npm test` sees a broken allowlist or a missing `prepack`
 * on a metadata-only diff — a diff the suite would otherwise verify nothing about. */
const pkg = readJson(new URL("../../package.json", import.meta.url)) as {
  description?: string;
  keywords?: string[];
  files?: string[];
  scripts?: Record<string, string>;
  engines?: { node?: string; os?: string[] };
  bin?: Record<string, string>;
};

// The npm description is the first text a stranger reads (Operator steering part 5/5): it names
// steering the backlog rather than a hands-off team, and keywords keep `autonomous` for discovery.
test("the package description names steering, and keywords keep autonomous", () => {
  assert.match(pkg.description ?? "", /steer it through the backlog/);
  assert.match(pkg.description ?? "", /your own agent or the director/);
  assert.ok(pkg.keywords?.includes("autonomous"), "keywords keep autonomous");
});

test("files allowlist ships only the built package", () => {
  assert.deepEqual(pkg.files, ["dist/src", "dist/build-info.json", "README.md", "LICENSE"]);
  for (const entry of pkg.files ?? []) {
    assert.ok(!/^(test|src|plans|docs)\//.test(entry), `files must not ship ${entry}`);
    assert.ok(
      !["PLANS.md", "BUGS.md", "PRINCIPLES.md", "tsconfig.json", "tumwater.json"].includes(entry),
      `files must not ship ${entry}`,
    );
  }
});

test("prepack builds the tarball's dist/", () => {
  assert.equal(pkg.scripts?.prepack, "npm run build");
});

test("engines state the real floor and the supported platforms", () => {
  assert.equal(pkg.engines?.node, ">=20.3");
  for (const os of ["darwin", "linux"]) assert.ok(pkg.engines?.os?.includes(os), `missing ${os}`);
  assert.ok(!pkg.engines?.os?.includes("win32"), "win32 is out of scope");
});

test("bin points into dist/", () => {
  assert.ok(pkg.bin?.tumwater?.startsWith("dist/"), "bin.tumwater must point into dist/");
});

test("CI workflow carries the stable triggers", () => {
  const yml = fs.readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  for (const needle of ["pull_request", "ubuntu-latest"]) {
    assert.ok(yml.includes(needle), `ci.yml must mention ${needle}`);
  }
});

test("CI workflow runs the Paseo plugin check, before the suite", () => {
  const yml = fs.readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  const check = yml.indexOf("run: npm run paseo-plugin:check");
  assert.ok(check !== -1, "ci.yml's test job must run npm run paseo-plugin:check");
  // The check installs paseo-plugin/'s dependencies; the suite's plugin tests skip without them.
  assert.ok(check < yml.indexOf("- run: npm test\n"), "the plugin check must come before npm test, or its tests skip");
});

test("main pushes pack both packages on the release's Node and upload each tarball by name", () => {
  const yml = fs.readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  const job = yml.slice(yml.indexOf("  package:"));
  assert.ok(job.length < yml.length, "ci.yml must define the package job");
  assert.ok(job.includes("node-version: lts/*"), "packs on lts/*, as the test job and Release do");
  assert.ok(job.includes("working-directory: paseo-plugin"), "packs the Paseo plugin too");
  assert.ok(job.includes("name: tumwater-paseo-${{ github.sha }}"), "uploads the plugin's tarball as its own artifact");
  // A `tumwater-*.tgz` glob also matches tumwater-paseo-*.tgz, folding the plugin into
  // tumwater's artifact.
  const paths = job.split("\n").filter((line) => line.trim().startsWith("path:"));
  assert.equal(paths.length, 2, "one upload per package");
  for (const line of paths) assert.ok(!line.includes("*"), `each tarball is uploaded by its exact name, never a glob: ${line.trim()}`);
});

// Both packages publish to, and resolve from, the public registry. A developer's ~/.npmrc can name
// a private mirror. paseo-plugin/ is its own npm project, so the root .npmrc never reached it, and
// npm there resolved from the mirror. publishConfig pins `npm publish` whatever any npmrc says.
test("both packages publish to and resolve from registry.npmjs.org, never a mirror", () => {
  const NPMJS = "https://registry.npmjs.org/";
  for (const dir of ["", "paseo-plugin/"]) {
    const manifest = readJson(new URL(`../../${dir}package.json`, import.meta.url)) as {
      publishConfig?: { registry?: string };
    };
    assert.equal(manifest.publishConfig?.registry, NPMJS, `${dir}package.json publishes to npmjs.org`);
    const npmrc = fs.readFileSync(new URL(`../../${dir}.npmrc`, import.meta.url), "utf8");
    assert.ok(npmrc.split("\n").includes(`registry=${NPMJS}`), `${dir}.npmrc resolves from npmjs.org`);
    const lock = fs.readFileSync(new URL(`../../${dir}package-lock.json`, import.meta.url), "utf8");
    const hosts = new Set([...lock.matchAll(/"resolved": "(https:\/\/[^/]+\/)/gu)].map((m) => m[1]));
    assert.deepEqual([...hosts], [NPMJS], `${dir}package-lock.json resolves only from npmjs.org`);
  }
  const yml = fs.readFileSync(new URL("../../.github/workflows/release.yml", import.meta.url), "utf8");
  const urls = [...yml.matchAll(/registry-url: (\S+)/gu)].map((m) => m[1]);
  assert.deepEqual(urls, ["https://registry.npmjs.org", "https://registry.npmjs.org"], "both publish jobs");
});

test("release workflow is tag-driven on v*", () => {
  const yml = fs.readFileSync(
    new URL("../../.github/workflows/release.yml", import.meta.url),
    "utf8",
  );
  assert.ok(yml.includes("'v*'"), "release.yml must trigger on v* tags");
});

test("the README leads with the token warning", () => {
  const readme = fs.readFileSync(new URL("../../README.md", import.meta.url), "utf8");
  const title = readme.indexOf("# tumwater");
  const promptStart = readme.indexOf("<!-- tumwater:prompt:start -->");
  const warning = readme.search(/### ⚠️ Warning: tumwater eats tokens/);
  assert.ok(warning > -1, "README must carry the token warning heading");
  assert.ok(readme.includes("billion tokens a day or more"), "README must state the billion-token figure");
  assert.ok(
    warning > title && warning < promptStart,
    "the token warning must sit between the H1 and the prompt block",
  );
});

test("the README's prose outside the brief appendix steers, and its steering section sits between Install and Status", () => {
  const readme = fs.readFileSync(new URL("../../README.md", import.meta.url), "utf8");
  // Everything the README says outside the brief the operator owns.
  const outside = readme.slice(0, readme.indexOf("<!-- tumwater:prompt:start -->"));
  const install = outside.indexOf("\n## Install\n");
  const steering = outside.indexOf("\n## How you work with tumwater\n");
  const status = outside.indexOf("\n## Status\n");
  assert.ok(install > -1 && status > -1, "README must carry an Install and a Status section");
  assert.ok(
    steering > install && steering < status,
    "the steering section must sit between Install and Status",
  );
  const section = outside.slice(steering, status);
  assert.ok(section.includes("[docs/steering.md](docs/steering.md)"), "links the steering guide");
  assert.ok(section.includes("`tumwater guide`"), "names tumwater guide");
  assert.match(section, /your own agent/i, "puts the operator's own agent first");
  // A first-time reader must not learn hands-off is the design.
  assert.ok(!/(only write|write only) (the brief|the initial prompt)/.test(outside), "no hands-off framing");
  assert.ok(!outside.includes("always-on specialists"), "no hands-off framing");
});

test("every release prepends the token warning and the hand-written notes", () => {
  const yml = fs.readFileSync(
    new URL("../../.github/workflows/release.yml", import.meta.url),
    "utf8",
  );
  assert.ok(yml.includes("--generate-notes"), "release.yml must keep --generate-notes");
  assert.ok(yml.includes('--notes "$notes"'), "release.yml must pass the composed --notes");
  assert.ok(yml.includes("cat RELEASE_NOTES.md"), "release.yml must read RELEASE_NOTES.md");
  assert.ok(yml.includes("billion tokens a day or more"), "release.yml's warning must state the billion-token figure");
  assert.ok(yml.includes("Require release notes for this tag"), "release.yml must guard the notes before publishing");
});

test("a release publishes the Paseo plugin in its own job, only when its version is new on npm", () => {
  const yml = fs.readFileSync(
    new URL("../../.github/workflows/release.yml", import.meta.url),
    "utf8",
  );
  const job = yml.slice(yml.indexOf("  publish-paseo-plugin:"));
  assert.ok(job.length < yml.length, "release.yml must define the publish-paseo-plugin job");
  assert.ok(job.includes("needs: publish"), "the plugin publishes after tumwater's own publish");
  assert.ok(job.includes('if on_npm "$version"; then'), "a version already on npm is skipped");
  assert.ok(job.includes("npm publish --access public --provenance"), "OIDC publish with provenance, no token");
  assert.ok(job.includes("working-directory: paseo-plugin"), "published from the plugin's directory");
  assert.ok(!/NPM_TOKEN|NODE_AUTH_TOKEN/.test(job), "trusted publishing: no stored token");
  // A plugin-only release dispatches the same file (npm's trust pins release.yml), runs only the
  // plugin job, and never publishes tumwater itself off a tag.
  assert.ok(/^  workflow_dispatch:/m.test(yml), "release.yml must accept a manual dispatch");
  assert.ok(yml.includes("if: github.event_name == 'push'"), "tumwater's own publish runs only on a tag push");
  assert.ok(job.includes("needs.publish.result == 'skipped'"), "the plugin job runs when tumwater's publish is skipped");
});

// The plugin's release must hold to tumwater's standards (release-workflow-plugin.test.ts runs
// the plan and notes steps themselves): a dispatch publishes only a CI-green sha, a forgotten
// bump fails instead of skipping, and every publish leaves a release record.
test("a plugin publish needs green CI on a dispatch, fails a forgotten bump, and records a release", () => {
  const yml = fs.readFileSync(
    new URL("../../.github/workflows/release.yml", import.meta.url),
    "utf8",
  );
  const job = yml.slice(yml.indexOf("  publish-paseo-plugin:"));
  assert.ok(/^  actions: read$/m.test(yml), "the dispatch reads CI runs");
  assert.ok(job.includes("fetch-depth: 0"), "the plan step diffs against the published build commit");
  const gate = job.slice(job.indexOf("- name: Require a green CI run on this sha"));
  assert.ok(gate.includes("if: github.event_name == 'workflow_dispatch'"), "the CI gate guards dispatches");
  assert.ok(gate.includes('--commit "$GITHUB_SHA"'), "the gate reads CI on the exact sha it publishes");
  assert.ok(gate.includes('"completed success"'), "only a finished, green run passes");
  assert.ok(job.indexOf("Require a green CI run") < job.indexOf("Publish tumwater-paseo"), "the gate runs before the publish");
  const record = job.slice(job.indexOf("- name: Record the plugin release on GitHub"));
  assert.ok(record.includes("if: steps.plan.outputs.publish == 'true'"), "only a publish is recorded");
  assert.ok(record.includes('gh release create "tumwater-paseo-v${VERSION}"'), "the plugin's own tag, outside v*");
  assert.ok(record.includes("--latest=false"), "the latest release stays tumwater's");
  assert.ok(yml.includes("Require the notes to name a Paseo plugin version this tag publishes"), "a tag's notes name a new plugin");
});

// npm renders a package's README.md and ships its LICENSE from the package directory, never the
// repository root: tumwater-paseo 0.1.3 showed "No README data found" and carried no licence text.
test("the Paseo plugin ships its own README and the repository's LICENSE", () => {
  const license = fs.readFileSync(new URL("../../LICENSE", import.meta.url), "utf8");
  const pluginLicense = fs.readFileSync(new URL("../../paseo-plugin/LICENSE", import.meta.url), "utf8");
  assert.equal(pluginLicense, license, "paseo-plugin/LICENSE is a copy of the root LICENSE");
  const readme = fs.readFileSync(new URL("../../paseo-plugin/README.md", import.meta.url), "utf8");
  assert.match(readme, /^# tumwater-paseo$/m, "the README is headed with the package name");
  assert.ok(readme.includes("paseo plugin install npm:tumwater-paseo"), "the README says how to install it");
});

test("a release attaches only its own version's tarball", () => {
  const yml = fs.readFileSync(
    new URL("../../.github/workflows/release.yml", import.meta.url),
    "utf8",
  );
  const create = yml.split("\n").find((line) => line.includes("gh release create")) ?? "";
  assert.ok(create.endsWith(' "tumwater-${GITHUB_REF_NAME#v}.tgz"'), "attach the tag's own tarball by name");
  // v0.4.6 shipped a stale tumwater-0.4.5.tgz committed to the repo because the glob matched it.
  assert.ok(!create.includes("*.tgz"), "a tarball glob attaches any stray .tgz in the checkout");
});
