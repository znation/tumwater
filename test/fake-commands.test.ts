import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "./fixtures/repo-fixtures.js";

test("a compiled fake-commands copied outside the checkout refuses to import instead of leaving every fake a dangling symlink", () => {
  // BUGS.md 2026-09-30: SCRIPT_SHIM resolves relative to the compiled file
  // (../../../test/fixtures/script-shim), which exists only when the compiled tests sit inside
  // the checkout. A tree compiled to an --outDir elsewhere (the coverage role's /tmp build)
  // resolved it to a path that was not there, writeScript symlinked every fake to the missing
  // shim anyway, and PATH lookups fell through to the REAL binaries — 291 real `pi` agents
  // against a live backend. The module must fail on its first import with the rule, loudly.
  const compiled = fileURLToPath(new URL("./fakes/fake-commands.js", import.meta.url));
  // Three levels deep, like dist/test/fakes/ inside a checkout — so the ../../.. climb lands
  // outside.
  const relocatedDir = path.join(tmpdir("relocated-fakes-"), "dist", "test", "fakes");
  fs.mkdirSync(relocatedDir, { recursive: true });
  const relocated = path.join(relocatedDir, "fake-commands.js");
  fs.copyFileSync(compiled, relocated);
  // fake-commands imports the env helper; copy that dependency too so the child reaches the
  // SCRIPT_SHIM guard this test pins rather than dying on a missing import.
  const helperDir = path.join(relocatedDir, "..", "helpers");
  fs.mkdirSync(helperDir, { recursive: true });
  fs.copyFileSync(
    fileURLToPath(new URL("./helpers/env.js", import.meta.url)),
    path.join(helperDir, "env.js"),
  );

  const child = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", `await import(${JSON.stringify(pathToFileURL(relocated).href)});`],
    { encoding: "utf8", timeout: 30_000 },
  );
  assert.equal(child.error, undefined, `child failed to run: ${child.error}`);
  assert.notEqual(child.status, 0, "the relocated module must refuse to import");
  assert.match(child.stderr, /test fixtures not found/);
  assert.match(child.stderr, /dangling symlink/);
  assert.match(child.stderr, /inside the checkout/);
});

// ── cksumKey + the projManifest registry (the fake npm tests) ────────────────────────────────

import { cksumKey, projManifest, registerTestNpmManifest } from "./fakes/fake-commands.js";
import { setEnv } from "./helpers/env.js";
import { writeScript } from "./fakes/fake-commands.js";

function runFakeNpm(
  args: string[],
  { cwd, env: extraEnv }: { cwd: string; env?: Record<string, string | undefined> },
) {
  // The fake npm is the same script suiteEnv installs (test/fixtures/fake-npm.sh), written once
  // per call into a scratch dir; a stand-in real npm at a sibling dir logs that it ran, so tests
  // can tell "fell through to real npm" from "ran the fake" without needing the real npm.
  const fakeDir = tmpdir("fake-npm-bin-");
  writeScript(
    path.join(fakeDir, "npm"),
    fs.readFileSync(fileURLToPath(new URL("../../test/fixtures/fake-npm.sh", import.meta.url)), "utf8"),
  );
  const binDir = tmpdir("bin-");
  const realNpm = path.join(binDir, "npm");
  fs.writeFileSync(realNpm, "#!/bin/sh\necho real-npm-called-with:\"$@\"\n", { mode: 0o755 });
  const registry = tmpdir("npm-registry-");
  const env: NodeJS.ProcessEnv = {
    PATH: `${fakeDir}${path.delimiter}${binDir}${path.delimiter}${process.env.PATH ?? ""}`,
    TUMWATER_TEST_REAL_NPM: realNpm,
    TUMWATER_TEST_NPM_REGISTRY: registry,
    ...extraEnv,
  };
  const child = spawnSync(path.join(fakeDir, "npm"), args, {
    cwd,
    env,
    encoding: "utf8",
    timeout: 30_000,
  });
  return {
    status: child.status,
    signal: child.signal ?? undefined,
    stdout: child.stdout ?? "",
    stderr: child.stderr ?? "",
    registry,
  };
}

// registerTestNpmManifest is exercised directly; the registry lives in the test's own scratch.
test("cksumKey matches the cksum binary for ASCII, non-ASCII and empty strings", () => {
  for (const s of ["x\n", "hello", "héllo", ""]) {
    const expected = spawnSync("cksum", [], { input: s, encoding: "utf8" }).stdout.trim().split(/\s+/)[0];
    assert.equal(cksumKey(s), expected, `cksumKey(${JSON.stringify(s)}) must match cksum`);
  }
});

test("projManifest registers the manifest in the registry (byte-equal, one script file per non-null body)", () => {
  const registry = tmpdir("registry-");
  const restore = setEnv("TUMWATER_TEST_NPM_REGISTRY", registry);
  try {
    const manifest = projManifest({ test: "echo hello\n", build: null, empty: "" });
    const key = cksumKey(manifest);
    assert.equal(registerTestNpmManifest(manifest), key);
    const dir = path.join(registry, key);
    assert.equal(fs.readFileSync(path.join(dir, "package.json"), "utf8"), manifest);
    // One file per non-null script body; a null body leaves no file, while an empty-string body
    // is a real (no-op) script and is registered as an empty file. The trailing newline in the
    // body is written verbatim (reg_script file == the body string).
    assert.equal(fs.readFileSync(path.join(dir, "scripts", "test"), "utf8"), "echo hello\n");
    assert.equal(fs.readFileSync(path.join(dir, "scripts", "empty"), "utf8"), "");
    assert.equal(fs.existsSync(path.join(dir, "scripts", "build")), false);
  } finally {
    restore();
  }
});

test("registering a manifest never shows a concurrent fake npm a truncated script or a manifest ahead of its scripts", () => {
  // BUGS.md 2026-12-03/2026-12-04 gate-attribution flakes: every projManifest call re-registered
  // its manifest by truncate-and-write while fake npms in other test processes read the shared
  // registry, so one could `cat` an empty body and run `sh -c ""` — exit 0, a passed check for an
  // always-failing tool — or find the manifest before its scripts ("Missing script"). Each write
  // into the registry is replayed here as the truncate an open(O_TRUNC) does first, with a fake
  // npm run probing the registry at that point, after the write, and after each rename.
  const registry = tmpdir("registry-race-");
  const project = tmpdir("project-race-");
  const manifest = JSON.stringify({ name: "proj", version: "1.0.0", scripts: { build: "echo ran-build; exit 3" } });
  fs.writeFileSync(path.join(project, "package.json"), manifest);
  const probes: string[] = [];
  const probe = (when: string) => {
    const r = runFakeNpm(["run", "build", "--silent"], { cwd: project, env: { TUMWATER_TEST_NPM_REGISTRY: registry } });
    if (r.stdout.includes("real-npm-called-with")) probes.push("real npm");
    else if (r.status === 3 && r.stdout.includes("ran-build")) probes.push("registered body");
    else probes.push(`WRONG ${when}: status ${r.status}, stdout ${JSON.stringify(r.stdout)}, stderr ${JSON.stringify(r.stderr)}`);
  };
  const inRegistry = (file: unknown) => typeof file === "string" && file.startsWith(registry);
  const originalWrite = fs.writeFileSync;
  const originalRename = fs.renameSync;
  const write = originalWrite as (...a: unknown[]) => void;
  const rename = originalRename as (...a: unknown[]) => void;
  (fs as unknown as { writeFileSync: unknown }).writeFileSync = (...args: unknown[]) => {
    if (!inRegistry(args[0])) return write(...args);
    write(args[0], "");
    probe(`mid-write of ${path.relative(registry, args[0] as string)}`);
    write(...args);
    probe(`after writing ${path.relative(registry, args[0] as string)}`);
  };
  (fs as unknown as { renameSync: unknown }).renameSync = (...args: unknown[]) => {
    rename(...args);
    if (inRegistry(args[1])) probe(`after renaming onto ${path.relative(registry, args[1] as string)}`);
  };
  const restoreEnv = setEnv("TUMWATER_TEST_NPM_REGISTRY", registry);
  try {
    registerTestNpmManifest(manifest); // the first registration
    registerTestNpmManifest(manifest); // another test file registering the same manifest
  } finally {
    (fs as unknown as { writeFileSync: unknown }).writeFileSync = originalWrite;
    (fs as unknown as { renameSync: unknown }).renameSync = originalRename;
    restoreEnv();
  }
  probe("once registered");
  assert.deepEqual(probes.filter((p) => p.startsWith("WRONG")), [], probes.join("\n"));
  assert.equal(probes.at(-1), "registered body", "the finished registration dispatches to the body");
});

test("the fake npm runs a registered script with ancestor node_modules/.bin on PATH", () => {
  const root = tmpdir("fake-npm-root-");
  const project = path.join(root, "project");
  fs.mkdirSync(project, { recursive: true });
  const binDir = path.join(root, "node_modules", ".bin");
  fs.mkdirSync(binDir, { recursive: true });
  fs.writeFileSync(path.join(binDir, "tool"), "#!/bin/sh\necho tool-called\n", { mode: 0o755 });
  const manifest = projManifest({ test: "tool" });
  fs.writeFileSync(path.join(project, "package.json"), manifest);
  const registry = tmpdir("registry-");
  const key = (() => {
    const restore = setEnv("TUMWATER_TEST_NPM_REGISTRY", registry);
    try { return registerTestNpmManifest(manifest); } finally { restore(); }
  })();
  assert.ok(key);
  const r = runFakeNpm(["run", "test"], {
    cwd: project,
    env: { TUMWATER_TEST_NPM_REGISTRY: registry },
  });
  assert.equal(r.status, 0, `fake npm failed: ${r.stderr}`);
  assert.match(r.stdout, /tool-called/, "the ancestor .bin dir is on PATH for the script");
});

test("the fake npm adds no empty PATH component when no ancestor node_modules/.bin exists", () => {
  const root = tmpdir("fake-npm-nobin-");
  const manifest = projManifest({ test: 'case "$PATH" in :*) echo bad-leading-colon;; *) echo good-path;; esac' });
  fs.writeFileSync(path.join(root, "package.json"), manifest);
  const registry = tmpdir("registry-");
  const restore = setEnv("TUMWATER_TEST_NPM_REGISTRY", registry);
  try { registerTestNpmManifest(manifest); } finally { restore(); }
  const r = runFakeNpm(["run", "test"], {
    cwd: root,
    // Unset PATH: sh starts from its own default PATH, which the pre-guard unconditional prepend
    // turned into a leading empty component (`:<default>`). A set PATH fails the same way
    // (`:<old>`); unsetting it also pins the unset-PATH edge.
    env: { TUMWATER_TEST_NPM_REGISTRY: registry, PATH: undefined },
  });
  assert.equal(r.status, 0, `fake npm failed: ${r.stderr}`);
  assert.match(r.stdout, /good-path/, "no empty PATH component (cwd) is added");
});

test("`-- extra` args reach the script", () => {
  const root = tmpdir("fake-npm-args-");
  const manifest = projManifest({ test: "echo got-args:\"$1.$2.$3\"" });
  fs.writeFileSync(path.join(root, "package.json"), manifest);
  const registry = tmpdir("registry-");
  const restore = setEnv("TUMWATER_TEST_NPM_REGISTRY", registry);
  try { registerTestNpmManifest(manifest); } finally { restore(); }
  const r = runFakeNpm(["run", "test", "--", "a", "b", "c"], {
    cwd: root,
    env: { TUMWATER_TEST_NPM_REGISTRY: registry },
  });
  assert.equal(r.status, 0, `fake npm failed: ${r.stderr}`);
  assert.match(r.stdout, /got-args:a.b.c/, "extra args reach the script");
});

test("exit 3 exits 3 and kill -9 $$ reports SIGKILL", () => {
  const root = tmpdir("fake-npm-exit-");
  const manifest = projManifest({ test: "exit 3" });
  fs.writeFileSync(path.join(root, "package.json"), manifest);
  const registry = tmpdir("registry-");
  const restore = setEnv("TUMWATER_TEST_NPM_REGISTRY", registry);
  try { registerTestNpmManifest(manifest); } finally { restore(); }
  const r = runFakeNpm(["run", "test"], {
    cwd: root,
    env: { TUMWATER_TEST_NPM_REGISTRY: registry },
  });
  assert.equal(r.status, 3);

  const root2 = tmpdir("fake-npm-kill-");
  const manifest2 = projManifest({ test: "kill -9 $$" });
  fs.writeFileSync(path.join(root2, "package.json"), manifest2);
  const registry2 = tmpdir("registry-");
  const restore2 = setEnv("TUMWATER_TEST_NPM_REGISTRY", registry2);
  try { registerTestNpmManifest(manifest2); } finally { restore2(); }
  const r2 = runFakeNpm(["run", "test"], {
    cwd: root2,
    env: { TUMWATER_TEST_NPM_REGISTRY: registry2 },
  });
  // Real npm re-raises a child killed by a signal, so the harness reads the signal — exit 137 is
  // not what a real npm caller sees.
  assert.equal(r2.signal, "SIGKILL", `killed script must report SIGKILL, got status ${r2.status} signal ${r2.signal} (${r2.stdout}\n${r2.stderr})`);
});

test("a script that exits 128 keeps status 128, not a kill-diagnostic failure", () => {
  const root = tmpdir("fake-npm-exit-128-");
  const manifest = projManifest({ test: "exit 128" });
  fs.writeFileSync(path.join(root, "package.json"), manifest);
  const registry = tmpdir("registry-");
  const restore = setEnv("TUMWATER_TEST_NPM_REGISTRY", registry);
  try { registerTestNpmManifest(manifest); } finally { restore(); }
  const r = runFakeNpm(["run", "test"], {
    cwd: root,
    env: { TUMWATER_TEST_NPM_REGISTRY: registry },
  });
  // 128 is a plain exit, not signal 0: the shim must not rewrite it to a kill error (exit 2).
  assert.equal(r.status, 128, `exit 128 must stay 128, got status ${r.status} signal ${r.signal} (${r.stdout}\n${r.stderr})`);
});

test("the banner is printed and suppressed by --silent", () => {
  const root = tmpdir("fake-npm-banner-");
  const manifest = projManifest({ test: "echo ran" });
  fs.writeFileSync(path.join(root, "package.json"), manifest);
  const registry = tmpdir("registry-");
  const restore = setEnv("TUMWATER_TEST_NPM_REGISTRY", registry);
  try { registerTestNpmManifest(manifest); } finally { restore(); }
  const bang = runFakeNpm(["run", "test"], {
    cwd: root,
    env: { TUMWATER_TEST_NPM_REGISTRY: registry },
  });
  assert.match(bang.stdout, /^\n> proj@1\.0\.0 test\n> echo ran/, "banner printed");
  const silent = runFakeNpm(["run", "test", "--silent"], {
    cwd: root,
    env: { TUMWATER_TEST_NPM_REGISTRY: registry },
  });
  assert.doesNotMatch(silent.stdout, /proj@1\.0\.0/, "--silent suppresses the banner");
});

test("a missing script prints npm's line and exits 1", () => {
  const root = tmpdir("fake-npm-missing-");
  const manifest = projManifest({ test: "echo ran" });
  fs.writeFileSync(path.join(root, "package.json"), manifest);
  const registry = tmpdir("registry-");
  const restore = setEnv("TUMWATER_TEST_NPM_REGISTRY", registry);
  try { registerTestNpmManifest(manifest); } finally { restore(); }
  const r = runFakeNpm(["run", "nonexistent"], {
    cwd: root,
    env: { TUMWATER_TEST_NPM_REGISTRY: registry },
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /npm error Missing script: "nonexistent"/);
});

test("a manifest changed after registration falls through to real npm", () => {
  const root = tmpdir("fake-npm-changed-");
  const manifest = projManifest({ test: "echo ran" });
  fs.writeFileSync(path.join(root, "package.json"), manifest);
  const registry = tmpdir("registry-");
  const restore = setEnv("TUMWATER_TEST_NPM_REGISTRY", registry);
  try { registerTestNpmManifest(manifest); } finally { restore(); }
  // Changed after registration: the changed bytes give a different cksum key, so the fake finds
  // no registry entry and falls through. (The registry's cmp guard covers the residual
  // same-key-but-different-bytes case.)
  fs.writeFileSync(path.join(root, "package.json"), manifest.replace("echo ran", "echo changed"));
  const r = runFakeNpm(["run", "test"], {
    cwd: root,
    env: { TUMWATER_TEST_NPM_REGISTRY: registry },
  });
  assert.equal(r.status, 0, `fell through to real npm (${r.stderr})`);
  assert.match(r.stdout, /real-npm-called-with/, "the unchanged manifest falls through to the real npm");
});
