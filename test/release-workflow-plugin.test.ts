/** The Release workflow's Paseo plugin steps (.github/workflows/release.yml), run for real: each
 * test lifts one step's `run:` script out of the workflow and runs it under bash -eo pipefail,
 * as Actions does, in a throwaway repo with a fake `npm` on PATH, so nothing touches the network.
 * packaging.test.ts pins the job's shape; this file pins what its shell decides:
 * - the plan step publishes a version npm lacks, does nothing for one it has when the plugin is
 *   unchanged since that version's build commit, and fails when the plugin changed but was not
 *   bumped (0.19.0/0.19.1 shipped plugin commits nowhere because that case was silent);
 * - a tag that publishes a new plugin version must name it in RELEASE_NOTES.md;
 * - an npm failure that is not a 404 stops either step instead of reading as "not published". */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { headSha, makeRepo, seedCommit, tmpdir } from "./fixtures/repo-fixtures.js";
import { pathPrepend, writeScript } from "./fakes/fake-commands.js";

const YML = fs.readFileSync(new URL("../../.github/workflows/release.yml", import.meta.url), "utf8");

/** The dedented `run: |` body of the step named `name`. */
function stepScript(name: string): string {
  const lines = YML.split("\n");
  const at = lines.findIndex((line) => line.trim() === `- name: ${name}`);
  assert.ok(at >= 0, `release.yml has a step named "${name}"`);
  const run = lines.findIndex((line, i) => i > at && line.trim() === "run: |");
  const body: string[] = [];
  let indent = -1;
  for (const line of lines.slice(run + 1)) {
    const lead = line.length - line.trimStart().length;
    if (line.trim() !== "" && indent < 0) indent = lead;
    if (line.trim() !== "" && lead < indent) break;
    body.push(line.slice(indent));
  }
  return body.join("\n");
}

/** A fake npm that knows `versions` of tumwater-paseo, each with an optional gitHead; the last
 * one is `latest`. `npm view <pkg>@<v> version|gitHead` prints that field or fails E404. */
function fakeNpm(versions: Array<{ version: string; gitHead?: string }>, failure?: string): () => void {
  const dir = tmpdir("release-yml-npm-");
  if (failure !== undefined) {
    writeScript(path.join(dir, "npm"), `echo "npm error code ${failure}" >&2; exit 1`);
    return pathPrepend(dir);
  }
  const cases = versions
    .map((v) => `  "tumwater-paseo@${v.version}") [ "$3" = gitHead ] && echo "${v.gitHead ?? ""}" || echo "${v.version}"; exit 0;;`)
    .join("\n");
  const latest = versions.at(-1)?.version;
  writeScript(
    path.join(dir, "npm"),
    `[ "$1" = "view" ] || { echo "fake npm: unexpected $*" >&2; exit 2; }
case "$2" in
${cases}
  "tumwater-paseo") ${latest ? `echo "${latest}"; exit 0` : "exit 1"};;
esac
echo "npm error code E404" >&2; exit 1`,
  );
  return pathPrepend(dir);
}

function runStep(root: string, name: string): { status: number | null; stdout: string; stderr: string; outputs: Record<string, string> } {
  const output = path.join(tmpdir("release-yml-out-"), "github-output");
  fs.writeFileSync(output, "");
  const r = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", stepScript(name)], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, GITHUB_OUTPUT: output },
  });
  const outputs = Object.fromEntries(
    fs.readFileSync(output, "utf8").split("\n").filter(Boolean).map((line) => line.split(/=(.*)/su).slice(0, 2) as [string, string]),
  );
  return { ...r, outputs };
}

function seedPlugin(root: string, version: string): string {
  fs.mkdirSync(path.join(root, "paseo-plugin"), { recursive: true });
  seedCommit(root, "paseo-plugin/package.json", `${JSON.stringify({ name: "tumwater-paseo", version }, null, 2)}\n`, `plugin ${version}`);
  return headSha(root);
}

const PLAN = "Plan the plugin publish";

test("the plan step does nothing for a published plugin unchanged since its build commit", () => {
  const root = makeRepo();
  const built = seedPlugin(root, "0.1.3");
  seedCommit(root, "src.txt", "outside the plugin\n", "a tumwater change");
  const restore = fakeNpm([{ version: "0.1.3", gitHead: built }]);
  try {
    const r = runStep(root, PLAN);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.outputs["publish"], "false");
  } finally {
    restore();
  }
});

test("the plan step fails a published plugin that changed without a bump, naming the commits", () => {
  const root = makeRepo();
  const built = seedPlugin(root, "0.1.3");
  seedCommit(root, "paseo-plugin/index.server.ts", "// unpublished\n", "unpublished plugin change");
  const restore = fakeNpm([{ version: "0.1.3", gitHead: built }]);
  try {
    const r = runStep(root, PLAN);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /tumwater-paseo@0\.1\.3 is on npm, but paseo-plugin\/ changed since it was built/);
    assert.match(r.stderr, /unpublished plugin change/);
    assert.equal(r.outputs["publish"], undefined, "nothing is planned for publishing");
  } finally {
    restore();
  }
});

test("the plan step falls back to the version commit when npm has no gitHead", () => {
  const root = makeRepo();
  seedPlugin(root, "0.1.1");
  seedCommit(root, "paseo-plugin/index.server.ts", "// later\n", "later plugin change");
  const restore = fakeNpm([{ version: "0.1.1" }]);
  try {
    const r = runStep(root, PLAN);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /later plugin change/);
  } finally {
    restore();
  }
});

test("the plan step publishes a version npm lacks and names the previous build commit", () => {
  const root = makeRepo();
  const built = seedPlugin(root, "0.1.3");
  seedCommit(root, "paseo-plugin/index.server.ts", "// new\n", "plugin change");
  seedPlugin(root, "0.1.4");
  const restore = fakeNpm([{ version: "0.1.3", gitHead: built }]);
  try {
    const r = runStep(root, PLAN);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(r.outputs, { version: "0.1.4", prior: built, publish: "true" });
  } finally {
    restore();
  }
});

const NOTES = "Require the notes to name a Paseo plugin version this tag publishes";

test("a tag that publishes a new plugin version needs a notes line naming it", () => {
  const root = makeRepo();
  seedPlugin(root, "0.1.4");
  const restore = fakeNpm([{ version: "0.1.3" }]);
  try {
    fs.writeFileSync(path.join(root, "RELEASE_NOTES.md"), "# tumwater 0.22.0\n\n## Fixes\n\n- A fix.\n");
    const missing = runStep(root, NOTES);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /add a line naming 'tumwater-paseo 0\.1\.4' to RELEASE_NOTES\.md/);

    fs.appendFileSync(path.join(root, "RELEASE_NOTES.md"), "- Paseo plugin: tumwater-paseo 0.1.4.\n");
    const named = runStep(root, NOTES);
    assert.equal(named.status, 0, named.stderr);
  } finally {
    restore();
  }
});

test("a tag that publishes no plugin needs no plugin line in its notes", () => {
  const root = makeRepo();
  seedPlugin(root, "0.1.3");
  const restore = fakeNpm([{ version: "0.1.3" }]);
  try {
    fs.writeFileSync(path.join(root, "RELEASE_NOTES.md"), "# tumwater 0.22.0\n\n- A fix.\n");
    const r = runStep(root, NOTES);
    assert.equal(r.status, 0, r.stderr);
  } finally {
    restore();
  }
});

test("an npm failure that is not a 404 stops the plan and notes steps, naming it", () => {
  const root = makeRepo();
  seedPlugin(root, "0.1.4");
  fs.writeFileSync(path.join(root, "RELEASE_NOTES.md"), "# tumwater 0.22.0\n\n- A fix.\n");
  const restore = fakeNpm([], "ETIMEDOUT");
  try {
    for (const step of [PLAN, NOTES]) {
      const r = runStep(root, step);
      assert.equal(r.status, 1, `${step} stops on the failure`);
      assert.match(r.stderr, /npm view tumwater-paseo@0\.1\.4 failed:\nnpm error code ETIMEDOUT/, step);
      assert.equal(r.outputs["publish"], undefined, "nothing is planned for publishing");
    }
  } finally {
    restore();
  }
});
