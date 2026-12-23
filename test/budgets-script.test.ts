// scripts/budgets.mjs's figures pinned from fixture inputs: the script is the Budgets block's
// single measurement home, so every line it prints is asserted against the fixture's own counts
// — the src/ and test/ file and line totals (a same-tree .tsx never counts), the bands as strict
// exceedances (600 sits outside >600, 601 inside, same at each band), the largest-file naming
// with its lexicographic tie-break, both packages' dep counts, the split count under the
// heading rule (a body mention of "is split into" never counts — the 291-vs-289 gap a plain
// `grep -c` opened), and the tip ("unknown" without git, the fixture's sha in a repo).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { gitInit, seedCommit, sh, tmpdir } from "./fixtures/repo-fixtures.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";

// From dist/test/ this is the checkout's scripts/budgets.mjs.
const script = fileURLToPath(new URL("../../scripts/budgets.mjs", import.meta.url));

/** n lines, each ending in a newline: `wc -l` reads n, the script's own line count. */
function linesOf(n: number): string {
  return `${Array.from({ length: n }, (_, i) => `line ${i + 1}`).join("\n")}\n`;
}

/** Run the script over `root`, asserting the exit-0 contract, and return its stdout lines. */
function run(root: string): string[] {
  const r = spawnSync(process.execPath, [script, root], { encoding: "utf8" });
  assert.equal(r.status, 0, `budgets exited ${r.status}: ${r.stderr}`);
  return r.stdout.trimEnd().split("\n");
}

/** The full fixture: known src/ and test/ line counts at and past each band edge, a
 * largest-file tie, a .tsx that must never count, both package.json dep maps, and a
 * PLANS-DONE.md whose one `### ` heading carries the phrase beside two body mentions. */
function budgetFixture(): string {
  const root = tmpdir("budgets-");
  const src: Array<[string, number]> = [
    ["exact-600.ts", 600],
    ["over-600.ts", 601],
    ["exact-700.ts", 700],
    ["over-700.ts", 701],
    ["exact-800.ts", 800],
    ["over-800.ts", 801],
    ["a-tie.ts", 900],
    ["z-tie.ts", 900],
    ["plain.ts", 10],
  ];
  for (const [name, n] of src) writeFileDeep(path.join(root, "src", name), linesOf(n));
  writeFileDeep(path.join(root, "src", "not-counted.tsx"), linesOf(1000));
  writeFileDeep(path.join(root, "test", "one.ts"), linesOf(5));
  writeFileDeep(path.join(root, "test", "two.ts"), linesOf(7));
  fs.writeFileSync(
    path.join(root, "package.json"),
    JSON.stringify({ dependencies: { alpha: "^1" }, devDependencies: { beta: "^2", gamma: "^3" } }),
  );
  fs.mkdirSync(path.join(root, "paseo-plugin"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "paseo-plugin", "package.json"),
    JSON.stringify({ devDependencies: { sdk: "*", lib: "*" } }),
  );
  fs.writeFileSync(
    path.join(root, "PLANS-DONE.md"),
    [
      "# Done plans",
      "",
      "## Done",
      "",
      "### The foo module's body is split into named helpers (planned 2026-01-01 by the plan role; done 2026-01-02)",
      "",
      'The body of the split entry mentions "is split into" and must not count.',
      "",
      "### Rename baz (planned 2026-01-01 by the plan role)",
      "",
      "This entry carries no phrase in its heading.",
      "",
    ].join("\n"),
  );
  return root;
}

test("every Budgets figure comes from the fixture's inputs", () => {
  const lines = run(budgetFixture());
  // The tree is a tmpdir, not a git repo: provenance reads unknown, and everything else still
  // prints. src is 9 *.ts files totalling 6013 lines (the 1000-line .tsx never counts — with
  // it the totals would read 10 files / 7013 lines and the largest src file would be it); test
  // is 2 files / 12 lines.
  assert.ok(lines.includes("tip: unknown"));
  assert.ok(lines.includes("src: 9 files / 6013 lines"));
  assert.ok(lines.includes("test: 2 files / 12 lines"));
  // Strict exceedance, nested as the Budgets block's own figures are: >600 holds for every file
  // over 600 (601,700,701,800,801,900,900 = 7 — exact-600 sits outside, exact-700 inside),
  // >700 for 5 (701,800,801,900,900 — exact-700 outside), >800 for 3 (801,900,900).
  assert.ok(lines.includes("over 600 lines: 7"));
  assert.ok(lines.includes("over 700 lines: 5"));
  assert.ok(lines.includes("over 800 lines: 3"));
  // The 900-line tie breaks lexicographically: a-tie before z-tie.
  assert.ok(lines.includes("largest src file: src/a-tie.ts (900 lines)"));
  // Root package: 1 runtime / 2 dev; the plugin package: 0 runtime (key absent) / 2 dev.
  assert.ok(lines.includes("deps: 1 runtime / 2 dev"));
  assert.ok(lines.includes("plugin deps: 0 runtime / 2 dev"));
  // One `### ` heading carries the phrase; the two body mentions never count.
  assert.ok(lines.includes("splits: 1"));
});

test("a body mention of the phrase never increments the split count", () => {
  const root = budgetFixture();
  const before = run(root);
  assert.ok(before.includes("splits: 1"));
  // The regression the heading rule exists for: a plain `grep -c` of the phrase reads body
  // mentions too (291 where the rule reads 289). Adding body mentions must not move the count.
  fs.appendFileSync(path.join(root, "PLANS-DONE.md"), "\nA trailing note mentions \"is split into\".\n");
  const after = run(root);
  assert.ok(after.includes("splits: 1"));
  assert.equal(after.filter((line) => line.startsWith("splits: ")).length, 1);
});

test("a git root's tip is its short HEAD sha", () => {
  const root = budgetFixture();
  gitInit(root);
  seedCommit(root, "seed.txt", "seed\n", "seed");
  const expected = sh(root, "git", "rev-parse", "--short", "HEAD");
  const lines = run(root);
  assert.ok(lines.includes(`tip: ${expected}`));
  assert.ok(lines.includes("src: 9 files / 6013 lines"), "the tip read leaves the figures alone");
});

test("a bare root reads every figure zero and prints no plugin dep line", () => {
  const root = tmpdir("budgets-bare-");
  fs.writeFileSync(path.join(root, "package.json"), "{}");
  const lines = run(root);
  // No git, no src/ or test/, no PLANS-DONE.md, no paseo-plugin/package.json: every figure
  // reads zero, the plugin line is absent, and the script still exits 0.
  assert.ok(lines.includes("tip: unknown"));
  assert.ok(lines.includes("src: 0 files / 0 lines"));
  assert.ok(lines.includes("test: 0 files / 0 lines"));
  assert.ok(lines.includes("over 600 lines: 0"));
  assert.ok(lines.includes("over 700 lines: 0"));
  assert.ok(lines.includes("over 800 lines: 0"));
  assert.ok(lines.includes("largest src file: none"));
  assert.ok(lines.includes("deps: 0 runtime / 0 dev"));
  assert.ok(lines.includes("splits: 0"));
  assert.equal(lines.filter((line) => line.startsWith("plugin deps:")).length, 0);
});

test("npm run budgets runs the same script the test spawns", () => {
  const pkg = JSON.parse(
    fs.readFileSync(fileURLToPath(new URL("../../package.json", import.meta.url)), "utf8"),
  ) as { scripts: Record<string, string> };
  assert.equal(pkg.scripts.budgets, "node scripts/budgets.mjs");
});
