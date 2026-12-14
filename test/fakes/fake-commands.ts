// --- The fake-command machinery (writeScript/pathPrepend), split out of the old util.ts grab-bag
// ---
// Every fake command a test installs — fake git, fake npm, fake pi, fake build tools — is a
// symlink to one committed shim whose script body lives beside it, and tests point PATH at a
// directory holding the fakes they need. This module is that generic install machinery; the
// specific families built on it live in fake-pi.ts (fake pi) and the test files themselves
// (fake git/npm, build tools). runner-fixtures.ts also imports writeScript for its
// buildCheckFixture.

import { fileURLToPath } from "node:url";
import fs from "node:fs";
import path from "node:path";
import { setEnv } from "../helpers/env.js";

/** The suite's one committed executable (test/fixtures/script-shim): every fake command a
 * test installs through writeScript is a symlink to it. Resolved from the source tree, which
 * sits beside dist/ whenever the compiled tests run. */
const SCRIPT_SHIM = fileURLToPath(new URL("../../../test/fixtures/script-shim", import.meta.url));
// The shim path is relative to the compiled file, so it only exists when the compiled tests
// sit inside the checkout (dist/test beside the repo's test/). A tree compiled elsewhere
// (an --outDir under /tmp) resolves it to a path that is not there, and every writeScript
// fake becomes a dangling symlink: PATH lookups skip dangling entries and fall through to
// the REAL binaries — the suite reaches real agents, git, and npm (BUGS.md 2026-09-30: a
// coverage role's /tmp build ran 291 real `pi` agents against a live backend this way).
// Fail on the first import with the rule, instead of quietly disabling every fake.
if (!fs.existsSync(SCRIPT_SHIM)) {
  throw new Error(
    `test fixtures not found at ${SCRIPT_SHIM}\n` +
      "compiled tests must run from a dist/ inside the checkout (the fixture path resolves " +
      "relative to the compiled file); an --outDir elsewhere leaves every fake command a " +
      "dangling symlink that falls through to the real binary on PATH",
  );
}
// Read-only, so a test that writes to a fake's path (instead of calling writeScript again)
// fails on EACCES right there, rather than writing through the symlink and silently turning
// every other fake in the run into its body. Git records only the executable bit, so this
// never shows up as a change.
try {
  fs.chmodSync(SCRIPT_SHIM, 0o555);
} catch {
  // A read-only checkout already is; the fakes still run.
}

/** Install a fake command at `file` that runs `body` under /bin/sh exactly as a `#!/bin/sh`
 * script holding it would — same process, $0 and arguments — without creating a new
 * executable: macOS scans each newly created executable on its first exec (~150 ms apiece,
 * far more under load), which hundreds of per-test fakes turned into minutes of suite time.
 * `file` becomes a symlink to the committed script-shim, which sources `<file>.sh`. To change
 * a fake, call this again: writing to `file` itself would write through the link into the
 * shim. */
export function writeScript(file: string, body: string): void {
  fs.writeFileSync(`${file}.sh`, `${body}\n`);
  fs.rmSync(file, { force: true });
  fs.symlinkSync(SCRIPT_SHIM, file);
}

/** The manifest every test project writes to its package.json: same name and version across
 * the suite, with the caller's npm scripts. Single-homed so a shape change (a new field, a
 * different project name) lands in all ~30 fixture sites at once instead of one at a time. */
export function projManifest(scripts: Record<string, string | null>): string {
  const manifest = JSON.stringify({ name: "proj", version: "1.0.0", scripts });
  registerTestNpmManifest(manifest);
  return manifest;
}

/** The run-block marker the fake-command shims delimit each recorded run with: fake-pi's
 * logPromptsTo and the fake-claude replay both append one block per run, and readRunBlocks
 * splits on this exact string. Single home so every writer and the reader cannot drift. */
export const RUN_MARKER = "===RUN===";

/** Read back a run-block log written by logPromptsTo or the fake-claude replay: one string per
 * recorded run, blank blocks dropped, and an empty list for a missing file (no run was
 * captured). fake-pi's readPromptRuns and fake-claude's readRunBlocks each carried their own
 * copy of this split; shared here so the capture format's single home covers every writer and
 * reader. */
export function readRunBlocks(file: string): string[] {
  try {
    return fs.readFileSync(file, "utf8").split(RUN_MARKER).filter((b) => b.trim());
  } catch {
    return [];
  }
}

/** Put a directory at the front of PATH for the duration of a test, so executables dropped
 * into it shadow the real ones (the same technique behind every fake-* helper here).
 * Returns a restore function. */
export function pathPrepend(dir: string): () => void {
  const oldPath = process.env.PATH;
  process.env.PATH = `${dir}${path.delimiter}${oldPath ?? ""}`;
  return () => {
    process.env.PATH = oldPath;
  };
}

/** Replace PATH entirely for the duration of a test — the isolation the suite's "no npm on
 * PATH", "no git on PATH", and wrapper-only- resolves-pi tests need, where the real
 * executables must NOT stay reachable (pathPrepend cannot express that). Single home for the
 * save/replace/restore idiom those sites repeat, so a restore can never be forgotten and the
 * undefined-PATH edge (restore by deleting, two sites once hand-rolled differently from the
 * rest) cannot drift per site. Returns a restore function for the caller's finally. */
export function pathReplace(value: string | undefined): () => void {
  return setEnv("PATH", value);
}

/** The shared pairing of the fake backends' withXReplay wrappers (fake-claude's
 * withClaudeReplay, fake-codex's withCodexReplay, fake-opencode's withOpencodeReplay):
 * install the fake through `install`, hand it to the async `body`, and restore the fake
 * afterwards even when the body throws — the save/restore pairing the three wrappers once
 * spelled by hand, in one home so the twins cannot drift. `after` is an extra teardown
 * (withClaudeReplay's fresh temp $HOME) that runs after the restore, also when the body
 * throws. */
export async function withReplay<T, F extends { restore: () => void }>(
  install: () => F,
  body: (fake: F) => Promise<T>,
  after?: () => void,
): Promise<T> {
  const fake = install();
  try {
    return await body(fake);
  } finally {
    fake.restore();
    if (after !== undefined) after();
  }
}

/** The POSIX `cksum` algorithm (IEEE 1003.2): CRC-32 with polynomial 0x04C11DB7 (the 32-bit
 * lower half of x^32 + x^26 + x^23 + x^22 + x^16 + x^12 + x^11 + x^10 + x^8 + x^7 + x^5
 * + x^4 + x^2 + x + 1),
 * MSB-first, init 0 and complemented at the end — over the file bytes with the file's byte length
 * appended as a least-significant-octet-first binary little-endian integer (one byte for a zero
 * length). Exported so the fake `npm` (test/fixtures/fake-npm.sh) computes the same key with the
 * `cksum` binary. */
export function cksumKey(manifest: string): string {
  const buf = Buffer.from(manifest, "utf8");
  const lb = [];
  if (buf.length === 0) lb.push(0);
  else {
    let n = buf.length;
    while (n > 0) {
      lb.push(n & 0xff);
      n >>= 8;
    }
  }
  const full = Buffer.concat([buf, Buffer.from(lb)]);
  const G = 0x04c11db7;
  let reg = 0;
  for (const b of full) {
    reg ^= b << 24;
    for (let i = 0; i < 8; i++) {
      if (reg & 0x80000000) reg = ((reg << 1) ^ G) >>> 0;
      else reg = (reg << 1) >>> 0;
    }
  }
  return ((~reg) >>> 0).toString(10);
}

/** Register a `projManifest` manifest with the fake-npm registry: writes
 * `<registry>/<key>/package.json` (the exact string) and one `<registry>/<key>/scripts/<name>`
 * file per non-null script body, where `<key>` is `cksumKey(manifest)`. The fake `npm`
 * (suiteEnv's scratch `fake-npm/npm`, see test/fixtures/fake-npm.sh) reads the key the same
 * way — with the `cksum` binary — and dispatches registered manifests to the scripts here
 * instead of the real npm. Returns the key, or null when `TUMWATER_TEST_NPM_REGISTRY` is unset
 * (a test file run directly with `node --test` gets no registry and keeps real npm, which is
 * correct, just slower).
 *
 * The registry is shared by every test process of one suite run, and popular manifests (a
 * `build: "buildcheck-tool"` gate fixture) are registered from several files at once while
 * other processes' fake npm reads them. So an entry already registered whole is left alone,
 * and a new one is written script files first, manifest last, each through a tmp + rename:
 * the fake checks the manifest before it reads a script, so a matching manifest means every
 * script beside it is whole. A plain truncate-and-write once let a reader `cat` an empty body
 * and run `sh -c ""` — exit 0 — which passed an always-failing gate check (BUGS.md
 * 2026-12-03 and 2026-12-04 gate-attribution flakes). */
export function registerTestNpmManifest(manifest: string): string | null {
  const registry = process.env.TUMWATER_TEST_NPM_REGISTRY;
  if (!registry) return null;
  const key = cksumKey(manifest);
  const dir = path.join(registry, key);
  const manifestFile = path.join(dir, "package.json");
  if (registeredManifest(manifestFile) === manifest) return key;
  fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
  const scripts = JSON.parse(manifest).scripts ?? {};
  for (const [name, body] of Object.entries(scripts)) {
    if (typeof body === "string") writeWhole(path.join(dir, "scripts", name), body);
  }
  writeWhole(manifestFile, manifest);
  return key;
}

// The two registry file helpers stay local rather than importing src/files (readTextOrNull,
// writeTextAtomic): this module must import from a relocated copy holding only itself and
// helpers/env.js, so its SCRIPT_SHIM guard can refuse (test/fake-commands.test.ts).

/** The manifest a registry entry holds, or null when it has none yet. */
function registeredManifest(file: string): string | null {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

/** Write `text` to `file` through a pid-named tmp file + rename, so a fake npm in another test
 * process sees the old file, no file, or the whole new one — never a truncated one. */
function writeWhole(file: string, text: string): void {
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}
