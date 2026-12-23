import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { POLICY_SCAN_DATA, POLICY_SCANS, buildDepGraph, fitBudget, gateLintTargets, selectAffected } from "./affected-tests.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { repoRoot } from "./helpers/repo-root.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";

// The affected-test selector behind `npm run test:gate` (test/affected-tests.ts), pinned on a
// synthetic checkout: TypeScript sources (whose existence maps compiled files back to them) and
// a hand-written dist/ in the shape tsc emits.

/** A checkout holding `files` (repo-relative path → content). Every `dist/<x>.js` also gets the
 * `<x>.ts` source it maps back to. */
function checkout(files: Record<string, string>): string {
  const root = tmpdir("affected-");
  for (const [rel, content] of Object.entries(files)) {
    writeFileDeep(path.join(root, rel), content);
    const source = /^dist\/(.+)\.js$/.exec(rel);
    if (source) {
      writeFileDeep(path.join(root, `${source[1]}.ts`), "");
    }
  }
  return root;
}

function select(root: string, changed: string[]) {
  return selectAffected(buildDepGraph(path.join(root, "dist"), root), changed);
}

/** A small product with two modules, a helper, and tests over each. */
function product(): string {
  return checkout({
    "dist/src/a.js": 'import { b } from "./b.js";\nexport const a = b;\n',
    "dist/src/b.js": "export const b = 1;\n",
    "dist/src/c.js": "export const c = 2;\n",
    "dist/test/helpers/h.js": 'export { a } from "../../src/a.js";\n',
    "dist/test/a.test.js": 'import { a } from "./helpers/h.js";\n',
    "dist/test/c.test.js": 'import { c } from "../src/c.js";\n',
    "dist/test/live.e2e.test.js": 'import { b } from "../src/b.js";\n',
  });
}

test("a change selects the tests whose imports reach it, through helpers, and nothing else", () => {
  const root = product();
  assert.deepEqual(select(root, ["src/b.ts"]).tests, ["test/a.test.ts"], "b → a → helper → a.test, never the e2e tier");
  assert.deepEqual(select(root, ["src/c.ts"]).tests, ["test/c.test.ts"]);
  assert.deepEqual(select(root, ["test/c.test.ts"]).tests, ["test/c.test.ts"], "a changed test selects itself");
  assert.deepEqual(select(root, ["src/gone.ts"]).tests, [], "a deleted module nothing imports reaches no test");
});

test("documentation and lint configuration select no tests; machinery and unmapped files select the full suite", () => {
  const root = product();
  assert.deepEqual(select(root, ["README.md", "docs/guide.md", "eslint.config.js"]).tests, []);
  assert.match(select(root, ["src/c.ts", "package.json"]).reason ?? "", /package\.json changed/);
  assert.match(select(root, ["test/test-runner.ts"]).reason ?? "", /test-runner\.ts changed/);
  assert.match(select(root, ["scripts/deploy.sh"]).reason ?? "", /no test's dependencies name it/);
  // The full suite comes back as the tests, and the mapped part of the change keeps its ranking.
  const mixed = select(root, ["scripts/deploy.sh", "src/c.ts"]);
  assert.deepEqual(mixed.tests, ["test/a.test.ts", "test/c.test.ts"]);
  assert.deepEqual([...mixed.distance], [["test/c.test.ts", 1]]);
});

test("each selected test carries its shortest import distance from the change", () => {
  const root = checkout({
    "dist/src/a.js": 'import { b } from "./b.js";\nexport const a = b;\n',
    "dist/src/b.js": "export const b = 1;\n",
    "dist/src/ext/one.js": "export {};\n",
    "dist/test/helpers/h.js": 'export { a } from "../../src/a.js";\n',
    "dist/test/a.test.js": 'import { a } from "./helpers/h.js";\nimport { b } from "../src/b.js";\n',
    "dist/test/far.test.js": 'import { a } from "./helpers/h.js";\n',
    "dist/test/tree.test.js": 'const EXT = new URL("../src/ext/", import.meta.url);\n',
    "dist/test/layering.test.js": 'import fs from "node:fs";\nfs.readdirSync(ROOT);\n',
  });
  const pick = select(root, ["src/b.ts", "src/ext/one.ts", "test/far.test.ts"]);
  assert.deepEqual(Object.fromEntries(pick.distance), {
    "test/a.test.ts": 1, // imports b directly, though its helper also reaches it in three hops
    "test/far.test.ts": 0, // a changed test file
    "test/layering.test.ts": 2, // a tree scanner reads every file, but ranks behind direct importers
    "test/tree.test.ts": 1, // names the changed file's directory
  });
  assert.equal(select(root, ["src/b.ts"]).distance.get("test/far.test.ts"), 3, "b → a → helper → far.test");
});

test("fitBudget keeps the nearest tests that fit, passing over a slow one for the cheaper ones behind it", () => {
  const cost: Record<string, number> = { near: 10, slow: 50, cheap: 5, far: 10, other: 1, rest: 2 };
  const pick = {
    tests: ["cheap", "far", "near", "other", "rest", "slow"],
    distance: new Map([["near", 1], ["slow", 0], ["cheap", 1], ["far", 3]]),
  };
  const fit = (budget: number) => fitBudget(pick, (t) => cost[t]!, budget);
  // slow (distance 0) does not fit 20, so cheap and near (1, cheapest first) go before far (3), and
  // the tests with no distance fill what is left, cheapest first.
  assert.deepEqual(fit(20), { run: ["cheap", "near", "other", "rest"], left: ["slow", "far"] });
  assert.deepEqual(fit(100).left, [], "everything fits a big enough budget");
  assert.deepEqual(fit(100).run, ["slow", "cheap", "near", "far", "other", "rest"], "in rank order");
  assert.deepEqual(fit(0).run, [], "a test that costs anything does not fit an empty budget");
});

test("a repo-wide policy scan ranks at distance 0 for a code change, ahead of a direct importer", () => {
  const root = checkout({
    "dist/src/a.js": "export const a = 1;\n",
    "dist/test/a.test.js": 'import { a } from "../src/a.js";\n',
    "dist/test/comment-width.test.js": 'import fs from "node:fs";\nfs.readdirSync(ROOT);\n',
  });
  const pick = select(root, ["src/a.ts"]);
  assert.equal(pick.distance.get("test/comment-width.test.ts"), 0, "the policy scan runs before a direct importer");
  assert.equal(pick.distance.get("test/a.test.ts"), 1);
  assert.deepEqual(
    select(root, ["NOTES.md"]).distance.get("test/comment-width.test.ts"),
    undefined,
    "a doc change no data map names reaches no scan",
  );
});

test("a data-file change ranks each scan that reads the file at distance 0, and no other scan", () => {
  // The data arm over the real compiled graph: a scan whose data set holds the changed file
  // ranks at distance 0 (force-kept by the budget like the code arm's), every other registered
  // scan carries no distance from a data-only change, and a code change still fires all of them
  // at 0. The map's read sets were verified from each scan's own file reads at filing time.
  const root = repoRoot(path.dirname(fileURLToPath(import.meta.url)));
  const graph = buildDepGraph(path.join(root, "dist"), root);
  const reads = (scan: string, file: string) =>
    (POLICY_SCAN_DATA.get(scan) ?? []).some((d) => d === "" || file === d || (d.endsWith("/") && file.startsWith(d)));
  for (const file of [
    "PLANS.md",
    "BUGS.md",
    "PLANS-DONE.md",
    "BUGS-FIXED.md",
    "QUESTIONS.md",
    "plans/agent-backends.md",
    "docs/glossary.md",
    "docs/invariants.md",
    "README.md",
  ]) {
    const pick = selectAffected(graph, [file]);
    for (const scan of POLICY_SCANS) {
      const expected = reads(scan, file);
      assert.equal(
        pick.distance.get(scan),
        expected ? 0 : undefined,
        `${file} → ${scan}: ${expected ? "the scan reads the file, so it ranks at 0" : "no data set names the file"}`,
      );
    }
  }
  // The code arm is preserved: any code change still gives every registered scan a finite
  // distance — 0 when nothing nearer reaches it, its import-chain distance otherwise, as the
  // existing arm has always ranked — so the budget force-keeps it.
  const code = selectAffected(graph, ["src/paths.ts"]);
  for (const scan of POLICY_SCANS)
    assert.ok(Number.isFinite(code.distance.get(scan) ?? NaN), `${scan} is reached by a code change`);
  // Registration: every data-map key is a registered scan, so the arm's guard skips no live key.
  for (const key of POLICY_SCAN_DATA.keys()) assert.ok(POLICY_SCANS.has(key), `${key} is a POLICY_SCANS member`);
});

test("a policy scan is in the gate's run even when the budget would crowd it out", () => {
  const scan = "test/comment-width.test.ts";
  const cost = (t: string) => (t === scan ? 700 : 1000);
  const others = Array.from({ length: 20 }, (_, i) => `test/other-${i}.test.ts`);
  const pick = {
    tests: [...others, scan],
    distance: new Map<string, number>([...others.map((t) => [t, 1] as const), [scan, 2]]),
  };
  // A 20 s budget fits all twenty distance-1 tests (20 x 1000 ms) and would leave the scan out,
  // but a change that adds a policy offender must fail its own gate, so the scan still runs.
  const fit = fitBudget(pick, cost, 20_000);
  assert.ok(fit.run.includes(scan), "the policy scan is force-kept, not crowded out");
  assert.equal(fit.left.includes(scan), false);
  // With no distance (an undecidable change prices every test the same way) the scan is not
  // force-kept, but it still ranks with the rest: it must be left out, never silently dropped.
  const noDistance = fitBudget(
    { tests: [scan, "test/other-0.test.ts"], distance: new Map([["test/other-0.test.ts", 1]]) },
    cost,
    1000,
  );
  assert.deepEqual(noDistance, { run: ["test/other-0.test.ts"], left: [scan] });
});

test("the real tree's registered policy scans survive a budget that fits only one file", () => {
  // The repository's own registered scans, read over the real compiled tree (BUGS.md 2026-11-19):
  // registration in POLICY_SCANS is the only thing lifting a scan above the budget, so an
  // unregistered scan ranks behind the change's direct importers and the gate passes over it —
  // how a raw-os.tmpdir() offender merged and left main red. A scan added to test/ joins this
  // list and POLICY_SCANS together: a name this list carries that POLICY_SCANS no longer
  // registers fails here. The pin cannot spot a scan registered in the set and left out of this
  // list, or one added to the tree and left out of both — POLICY_SCANS stays the one registration.
  const root = repoRoot(path.dirname(fileURLToPath(import.meta.url)));
  const graph = buildDepGraph(path.join(root, "dist"), root);
  const scans = [
    "test/archive-heading-duplicates.test.ts",
    "test/backlog-stamps.test.ts",
    "test/comment-width.test.ts",
    "test/design-doc-headers.test.ts",
    "test/exports.test.ts",
    "test/final-newline.test.ts",
    "test/fixed-validation-gaps.test.ts",
    "test/glossary-table-sync.test.ts",
    "test/help-brace-list-readers.test.ts",
    "test/invariants-doc.test.ts",
    "test/live-archive-duplicates.test.ts",
    "test/live-bug-duplicates.test.ts",
    "test/live-planned-duplicates.test.ts",
    "test/live-questions-duplicates.test.ts",
    "test/qa-menu-completeness.test.ts",
    "test/repo-fixtures.test.ts",
    "test/retired-names.test.ts",
    "test/runtime-deps.test.ts",
    "test/seen-title-guard.test.ts",
    "test/stray-placeholders.test.ts",
    "test/timing-bound.test.ts",
    "test/unlanded-series-claims.test.ts",
    "test/vocabulary.test.ts",
  ];
  const pick = selectAffected(graph, ["src/paths.ts"]);
  const fit = fitBudget(pick, () => 20_000, 20_000);
  for (const scan of scans) {
    assert.ok(graph.scanners.has(scan), `${scan} reads the tree, so the graph can rank it`);
    assert.ok(fit.run.includes(scan), `${scan} survives a budget that fits only one test file`);
    assert.equal(fit.left.includes(scan), false, `${scan} is never left for main's full check`);
  }
});

test("gateLintTargets lints the changed source files, or the whole tree when the lint's own inputs change", () => {
  const exists = (f: string) => !f.includes("gone");
  assert.deepEqual(
    gateLintTargets(["README.md", "src/a.ts", "test/a.test.ts", "src/gone.ts", "scripts/x.mjs", "docs/t.cjs", "src/ui/v.tsx"], exists),
    ["src/a.ts", "test/a.test.ts", "scripts/x.mjs", "docs/t.cjs", "src/ui/v.tsx"],
    "a deleted file has nothing to lint, and documentation is not linted",
  );
  assert.deepEqual(gateLintTargets(["PLANS.md"], exists), []);
  for (const input of ["eslint.config.js", "package.json", "package-lock.json", "tsconfig.json"])
    assert.equal(gateLintTargets(["src/a.ts", input], exists), null, input);
});

test("files named through new URL(…, import.meta.url) are dependencies, and a directory is a prefix", () => {
  const root = checkout({
    "docs/tool.cjs": 'module.exports = require("./lib.cjs");\n',
    "docs/lib.cjs": "module.exports = 1;\n",
    "dist/src/ext/one.js": "export {};\n",
    "dist/src/args.js": 'export const f = (n) => new URL(`../src/ext/${n}`, import.meta.url);\n',
    "dist/test/tool.test.js": 'const TOOL = new URL("../../docs/tool.cjs", import.meta.url);\n',
    "dist/test/plans.test.js": 'const P = new URL("../../PLANS.md", import.meta.url);\n',
    "dist/test/args.test.js": 'import { f } from "../src/args.js";\n',
    "dist/test/tree.test.js": 'const SRC = new URL("../src", import.meta.url);\n',
  });
  assert.deepEqual(select(root, ["docs/lib.cjs"]).tests, ["test/tool.test.ts"], "require edges inside docs/ count");
  assert.deepEqual(select(root, ["PLANS.md"]).tests, ["test/plans.test.ts"], "a doc a test reads is a dependency");
  assert.deepEqual(select(root, ["src/ext/one.ts"]).tests, ["test/args.test.ts", "test/tree.test.ts"], "template and directory URLs");
});

test("a test that scans the tree runs on any code change, but not on a doc change", () => {
  const root = checkout({
    "dist/src/a.js": "export const a = 1;\n",
    "dist/test/layering.test.js": 'import fs from "node:fs";\nfs.readdirSync(ROOT);\n',
    "dist/test/a.test.js": 'import { a } from "../src/a.js";\n',
  });
  assert.deepEqual(select(root, ["src/a.ts"]).tests, ["test/a.test.ts", "test/layering.test.ts"]);
  assert.deepEqual(select(root, ["NOTES.md"]).tests, []);
});

test("the CLI binary is resolved per command at each call site", () => {
  const root = checkout({
    "dist/src/cli.js": [
      'import { core } from "./core.js";',
      "switch (command) {",
      '    case "logs": {',
      '        const { cmdLogs } = await import("./logs.js");',
      "        break;",
      "    }",
      '    case "wake":',
      "    // the marker commands share one body",
      '    case "pause": {',
      '        await (await import("./markers.js")).run();',
      "        break;",
      "    }",
      '    case "status":',
      '        await (await import("./status.js")).cmdStatus();',
      "        break;",
      "}",
    ].join("\n"),
    "dist/src/core.js": "export const core = 1;\n",
    "dist/src/logs.js": "export {};\n",
    "dist/src/markers.js": "export {};\n",
    "dist/src/status.js": "export {};\n",
    "dist/test/helpers/cli-harness.js": 'export const CLI = new URL("../../src/cli.js", import.meta.url);\n',
    "dist/test/logs.test.js": [
      'import { cli, spawnCli } from "./helpers/cli-harness.js";',
      '// a comment naming the CLI and cli(dir, "status") is not a call',
      'test("the CLI prints logs", async () => { await cli(repo, "logs", "-n", "3"); spawnCli(repo, ["logs", "-f"]); });',
    ].join("\n"),
    "dist/test/wake.test.js": 'import { cliWithEnv } from "./helpers/cli-harness.js";\nawait cliWithEnv(repo, {}, ["wake"]);\n',
    "dist/test/status.test.js": 'import { CLI } from "./helpers/cli-harness.js";\nspawn(process.execPath, [CLI, "status"]);\n',
    "dist/test/any.test.js": 'import { cli } from "./helpers/cli-harness.js";\nfor (const c of cmds) await cli(repo, c);\n',
    "dist/test/direct.test.js": 'const BIN = new URL("../src/cli.js", import.meta.url);\n',
  });
  assert.deepEqual(select(root, ["src/logs.ts"]).tests, ["test/any.test.ts", "test/direct.test.ts", "test/logs.test.ts"]);
  assert.deepEqual(select(root, ["src/markers.ts"]).tests, ["test/any.test.ts", "test/direct.test.ts", "test/wake.test.ts"], "a fallthrough label shares its body's imports");
  assert.deepEqual(select(root, ["src/status.ts"]).tests, ["test/any.test.ts", "test/direct.test.ts", "test/status.test.ts"]);
  assert.deepEqual(
    select(root, ["src/core.ts"]).tests,
    ["test/any.test.ts", "test/direct.test.ts", "test/logs.test.ts", "test/status.test.ts", "test/wake.test.ts"],
    "the dispatcher's static imports load for every command",
  );
});

test("a command's handler function is part of its case, and running the command is as near as an import", () => {
  const root = checkout({
    "dist/src/cli.js": [
      "async function runShared(root) {",
      '    await import("./shared.js");',
      "}",
      "async function cmdLogsCase(root, args) {",
      "    // cmdUnusedCase(root) in a comment is not a call",
      "    await runShared(root);",
      '    await (await import("./logs.js")).cmdLogs(root, args);',
      "}",
      "async function cmdUnusedCase(root) {",
      '    await import("./unused.js");',
      "}",
      "async function main() {",
      "    switch (command) {",
      '        case "logs":',
      "            await cmdLogsCase(root, args);",
      "            break;",
      '        case "help":',
      "            say(HELP);",
      "    }",
      "}",
      "main().catch((err) => fail(err));",
    ].join("\n"),
    "dist/src/logs.js": "export {};\n",
    "dist/src/shared.js": "export {};\n",
    "dist/src/unused.js": "export {};\n",
    "dist/test/helpers/cli-harness.js": 'export const CLI = new URL("../../src/cli.js", import.meta.url);\n',
    "dist/test/logs.test.js": 'import { cli } from "./helpers/cli-harness.js";\nawait cli(repo, "logs");\n',
    "dist/test/help.test.js": 'import { cli } from "./helpers/cli-harness.js";\nawait cli(repo, "help");\n',
    "dist/test/any.test.js": 'import { cli } from "./helpers/cli-harness.js";\nfor (const c of cmds) await cli(repo, c);\n',
  });
  assert.deepEqual(Object.fromEntries(select(root, ["src/logs.ts"]).distance), {
    "test/any.test.ts": 2, // an unknown command is a wider net than an import
    "test/logs.test.ts": 1, // runs the command whose handler imports logs
  }, "the last case ends with main(), so main().catch(…) does not make help run every command");
  assert.deepEqual(select(root, ["src/shared.ts"]).tests, ["test/any.test.ts", "test/logs.test.ts"], "through the helper the handler calls");
  assert.deepEqual(select(root, ["src/unused.ts"]).tests, [], "a function no case calls belongs to no command");
});

test("every module the real CLI dispatcher imports lazily belongs to some command", () => {
  // The one test here that reads the real tree: a dispatcher refactor that hides a command's
  // import from cliCaseImports leaves that command's tests out of every gate, and nothing else
  // would notice.
  const text = fs.readFileSync(new URL("../src/cli.js", import.meta.url), "utf8");
  const lazy = [...text.matchAll(/\bimport\(\s*"(\.[^"]+)\.js"\s*\)/g)].map((m) => path.posix.join("src", `${m[1]!}.ts`));
  assert.ok(lazy.length > 10, "the dispatcher still imports its commands lazily");
  const root = checkout({ "dist/src/cli.js": text });
  const graph = buildDepGraph(path.join(root, "dist"), root);
  assert.deepEqual([...(graph.deps.get("cli:*") ?? [])].sort(), [...new Set(lazy)].sort());
});

test("a script that locates files from its own path depends on all of src/", () => {
  const root = checkout({
    "scripts/run.mjs": 'const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist", "src", "cli.js");\n',
    "dist/src/a.js": "export {};\n",
    "dist/test/script.test.js": 'const SCRIPT = new URL("../../scripts/run.mjs", import.meta.url);\n',
  });
  assert.deepEqual(select(root, ["src/a.ts"]).tests, ["test/script.test.ts"]);
  assert.deepEqual(select(root, ["scripts/run.mjs"]).tests, ["test/script.test.ts"]);
});
