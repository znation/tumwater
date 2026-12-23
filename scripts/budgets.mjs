// The Budgets block's (PRINCIPLES.md) single measurement home: prints every figure the block
// records — the src/ and test/ file and line counts, the three module-size bands with the
// largest src file, both packages' runtime and dev dependency counts, the landed
// split-large-function plan count, and the tip the figures were measured from — so every
// re-measurement is one command instead of six hand recipes, and a transcription slip between
// the measurement and the block cannot hide. Run as `node scripts/budgets.mjs [root]` (root
// defaults to the cwd) or `npm run budgets`. Read-only, node built-ins only, exit 0.
//
// The counting rules match the steward's past recipe so the figures keep matching his records:
// `*.ts` files only (a .tsx never counts), lines counted with `wc -l` semantics (newline
// characters), bands as strict exceedances (a file of exactly 600 lines sits outside the >600
// band), largest-file ties broken lexicographically so the naming is deterministic, dep counts
// as Object.keys of each package.json's dependencies/devDependencies (0 when the key is
// absent), and the split count as PLANS-DONE.md lines that start `### ` and carry "is split
// into" — the Budgets block's own heading rule, so a body mention never increments (a plain
// `grep -c` of the phrase read 291 where the heading rule reads 289).
//
// Thin trees degrade instead of failing: a missing src/ or test/ reads 0 files / 0 lines, a
// missing or unparseable package.json reads 0 / 0 deps, a missing PLANS-DONE.md reads 0
// splits, and no git or no HEAD reads the tip "unknown" (the stamp-build precedent — provenance
// reads as unknown and nothing else changes). The plugin's deps line prints only when
// paseo-plugin/package.json exists.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const root = process.argv[2] ?? process.cwd();

/** Every `*.ts` file under `dir`, recursively; a missing or unreadable directory reads as no
 * files. Only regular files count. */
function tsFilesUnder(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...tsFilesUnder(full));
    else if (entry.isFile() && entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

/** Lines the way `wc -l` counts them: newline characters. UTF-8 never hides a 0x0A inside a
 * multibyte sequence, so counting "\n" in the decoded text is the byte count; a final line
 * without its newline does not count, exactly as wc does. */
function lineCount(file) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return 0; // Vanished under us: nothing to count.
  }
  return text.split("\n").length - 1;
}

/** Dependency counts of `root`/`rel`'s package.json: Object.keys of each deps map, 0 when the
 * key is absent. A missing or unparseable file reads 0 / 0 — the script stays read-only and
 * exits 0 on a thin tree, naming nothing it cannot measure. */
function depCounts(rel) {
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(root, rel), "utf8"));
  } catch {
    return { runtime: 0, dev: 0 };
  }
  return {
    runtime: Object.keys(pkg.dependencies ?? {}).length,
    dev: Object.keys(pkg.devDependencies ?? {}).length,
  };
}

/** The short sha of `root`'s HEAD, or "unknown" when git or HEAD is unavailable (the
 * stamp-build precedent). spawnSync never throws on a missing binary — it reports the error. */
function shortTip(dir) {
  const r = spawnSync("git", ["-C", dir, "rev-parse", "--short", "HEAD"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  if (r.error !== undefined || r.status !== 0) return "unknown";
  const sha = r.stdout.trim();
  return sha === "" ? "unknown" : sha;
}

/** The landed split-large-function plan count: PLANS-DONE.md lines starting `### ` that carry
 * "is split into" — the Budgets block's own rule. A missing file reads 0. */
function splitCount() {
  let text;
  try {
    text = fs.readFileSync(path.join(root, "PLANS-DONE.md"), "utf8");
  } catch {
    return 0;
  }
  return text.split("\n").filter((line) => line.startsWith("### ") && line.includes("is split into")).length;
}

function measureTree(dir) {
  const files = tsFilesUnder(dir);
  let lines = 0;
  for (const file of files) lines += lineCount(file);
  return { files: files.length, lines };
}

const src = measureTree(path.join(root, "src"));
const test = measureTree(path.join(root, "test"));

// Bands as strict exceedances over the src/ tree, and the largest src file: most lines, ties
// broken lexicographically by the root-relative path so the naming is deterministic.
const srcCounts = tsFilesUnder(path.join(root, "src")).map((file) => ({
  rel: path.relative(root, file).split(path.sep).join("/"),
  lines: lineCount(file),
}));
const bands = [600, 700, 800].map(
  (limit) => srcCounts.filter((entry) => entry.lines > limit).length,
);
let largest = null;
for (const entry of srcCounts) {
  if (largest === null || entry.lines > largest.lines || (entry.lines === largest.lines && entry.rel < largest.rel)) {
    largest = entry;
  }
}

const rootDeps = depCounts("package.json");
const pluginPkgExists = fs.existsSync(path.join(root, "paseo-plugin", "package.json"));

const out = [
  `tip: ${shortTip(root)}`,
  `src: ${src.files} files / ${src.lines} lines`,
  `test: ${test.files} files / ${test.lines} lines`,
  `over 600 lines: ${bands[0]}`,
  `over 700 lines: ${bands[1]}`,
  `over 800 lines: ${bands[2]}`,
  largest === null ? "largest src file: none" : `largest src file: ${largest.rel} (${largest.lines} lines)`,
  `deps: ${rootDeps.runtime} runtime / ${rootDeps.dev} dev`,
];
if (pluginPkgExists) {
  const pluginDeps = depCounts(path.join("paseo-plugin", "package.json"));
  out.push(`plugin deps: ${pluginDeps.runtime} runtime / ${pluginDeps.dev} dev`);
}
out.push(`splits: ${splitCount()}`);
process.stdout.write(out.join("\n") + "\n");
