/** mainTipGateVerdict itself (Hourly full check part 1a/4): the gate command run fresh at
 * main's tip in the `_gate-main` mirror, for a twice-failed gate check that names no test. Green
 * when the gate command passes at the tip, red with the named tests when it fails, unavailable
 * when the check is skipped. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { mainTipGateVerdict } from "../src/baseline/main-red.js";
import { createMainWatch } from "../src/baseline/main-watch.js";
import { defaultConfig } from "../src/config/config.js";
import { projManifest, writeScript } from "./fakes/fake-commands.js";
import { mainSha, makeRepo, sh } from "./fixtures/repo-fixtures.js";

async function mainRepo(build: string | null): Promise<string> {
  const root = makeRepo();
  fs.mkdirSync(path.join(root, "node_modules", ".bin"), { recursive: true });
  fs.writeFileSync(path.join(root, "package.json"), projManifest({ build }));
  sh(root, "git", "add", "package.json");
  sh(root, "git", "commit", "-m", "declare the check");
  return root;
}

test("mainTipGateVerdict is green when the gate command passes at main's tip", async () => {
  const root = await mainRepo("exit 0");
  const v = await mainTipGateVerdict(root, "feature", "main", defaultConfig());
  assert.equal(v.status, "green");
});

test("mainTipGateVerdict is red with the failing tests when the gate command fails at main's tip", async () => {
  const root = await mainRepo("echo '✖ X (1ms)'; exit 1");
  const v = await mainTipGateVerdict(root, "feature", "main", defaultConfig());
  assert.equal(v.status, "red");
  assert.deepEqual(v.failingTests, ["X"]);
});

test("mainTipGateVerdict is unavailable when the check is skipped (no declared check)", async () => {
  const root = await mainRepo(null);
  const v = await mainTipGateVerdict(root, "feature", "main", defaultConfig());
  assert.equal(v.status, "unavailable");
  assert.equal(v.status === "unavailable" ? v.why : "", "it declares no check");
});

test("mainTipGateVerdict is red from the tip's recorded red when its fresh run is skipped", async () => {
  // A build that fails nameless today and skips as a toolchain failure once `flag` exists, so the
  // watch records a nameless red at the tip and the mirror's fresh run then reaches no verdict —
  // the environmental skip that must not re-convict a red main (BUGS.md 2026-12-03).
  const root = makeRepo();
  const flag = path.join(root, "skip-flag");
  fs.mkdirSync(path.join(root, "node_modules", ".bin"), { recursive: true });
  writeScript(
    path.join(root, "node_modules", ".bin", "buildcheck-tool"),
    `#!/bin/sh\nif [ -f '${flag}' ]; then echo 'xcrun: error: unable to find utility' >&2; exit 1; fi\necho 'error TS2345: boom' >&2\nexit 1\n`,
  );
  fs.writeFileSync(path.join(root, "package.json"), projManifest({ build: "buildcheck-tool" }));
  sh(root, "git", "add", "package.json");
  sh(root, "git", "commit", "-m", "declare a check that fails, then skips");
  fs.writeFileSync(path.join(root, "unique.txt"), `${process.pid}-${Date.now()}-${Math.random()}\n`);
  sh(root, "git", "add", "unique.txt");
  sh(root, "git", "commit", "-m", "main adds unique.txt");
  // The watch runs the full check at the tip and records its nameless red.
  const watch = createMainWatch(root, "main");
  watch.poll(mainSha(root), false, defaultConfig());
  await watch.idle();
  // From here every fresh run at the tip skips on the toolchain pattern: no verdict of its own.
  fs.writeFileSync(flag, "skip\n");
  const v = await mainTipGateVerdict(root, "feature", "main", defaultConfig());
  assert.equal(v.status, "red", "the tip's recorded red attributes what the skipped run could not");
  if (v.status === "red") assert.deepEqual(v.failingTests, []);
});
