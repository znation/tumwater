import fs from "node:fs";
import path from "node:path";

/** Affected-test selection for `npm run test:gate`, the review gate's per-change pre-check
 * (`check.gateCommand`, DEVELOPMENT.md "The gate runs the nearest tests"). The team ran the
 * whole suite before every model review, ~200 times a day, while most changes touch a handful of
 * modules. This finds the compiled test files a change can reach and how far each is from it,
 * and fitBudget keeps the nearest of them that fit the gate's time budget. The merge's in-lock
 * check runs the gate command too (`check.mergeCommand` falls back to it), so only the main
 * watch's full check after the merge runs the rest: a test this leaves out costs a red main
 * that the watch finds and ci heals forward.
 *
 * Reachability alone was not a bound. The orchestrator, merge and CLI modules import most of the
 * tree, so a typical change reached a quarter of the suite and one in ten nearly all of it; on a
 * loaded host gates ran 4–10 minutes and timed out (2026-10-29). Distance is what ranks them: a
 * test that imports the changed module runs before one that reaches it through five others.
 *
 * The graph is read from the compiled tree (plus scripts/ and the docs' .cjs tools), not from
 * TypeScript, so it is always the graph of the code about to run. A module depends on what it
 * imports (static, side-effect, literal dynamic imports and `require`) and on every file it
 * names through `new URL("…", import.meta.url)`: that is how the suite reaches the fixture shim,
 * the scripts and the docs it reads. A URL naming a directory, or built from a template literal,
 * depends on everything under its static prefix, and a script that derives paths from its own
 * location depends on all of src/. Tests that read directories or derive paths from
 * `import.meta` themselves can scan the tree (layering, plan citations, exports), so they run
 * whenever any code changes.
 *
 * The CLI is the one dependency resolved per call site. src/cli.ts imports each command's module
 * only inside that command's case or the handler function the case calls, and ~70 test files
 * reach the binary through test/helpers/cli-harness.ts. Depending on the binary as a whole would
 * select all of them for nearly any change in src/. So cli.ts contributes only its static
 * imports, and a file calling the harness (`cli(dir, "logs")`, `spawnCli(dir, ["run"])`,
 * `[CLI, "status"]`) depends on the modules of the commands it names, as near to them as an
 * import. A call whose command is not a literal, and any other path to the binary, depends on
 * every command.
 *
 * What cannot be mapped is not guessed at. A changed file that is neither code, nor named by any
 * module, nor documentation or lint configuration, and every change to the build and test
 * machinery (FULL_SUITE_FILES), selects the full suite, which the gate's budget then samples
 * cheapest first. All of it is pure over a file tree, so test/affected-tests.test.ts pins the
 * rules on a synthetic tree without git. */

/** Changes that can move any test's outcome: dependencies, compiler settings, and the runner
 * and this selector themselves. */
const FULL_SUITE_FILES = new Set([
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  ".npmrc",
  "test/test-runner.ts",
  "test/test-durations-reporter.ts",
  "test/affected-tests.ts",
]);

/** Files only the linter reads: `test:gate` lints the whole tree on every run, so a change to
 * one selects no tests — except the data arm's whole-tree reader, final-newline, whose read set
 * is every tracked file and whose `""` entry reaches a lint-only change too. */
const LINT_ONLY_FILES = new Set(["eslint.config.js"]);

/** Documentation: a change to one that no module names cannot reach a test. */
function isDoc(file: string): boolean {
  return file.endsWith(".md") || file.startsWith("docs/");
}

/** Source code the compiled tree is built from. */
function isCode(file: string): boolean {
  return /^(?:src|test)\/.+\.tsx?$/.test(file);
}

/** A test file the gate may select: the unit tier, never `*.e2e.test.ts` (test-runner.ts keeps that
 * tier out of the gating run). */
function isGatingTest(file: string): boolean {
  return /^test\/[^/]+\.test\.tsx?$/.test(file) && !/\.e2e\.test\.tsx?$/.test(file);
}

/** Reading a directory, or resolving a path from the module's own location, is how a test scans
 * the tree instead of importing from it. */
const SCANS_TREE = /\breaddirSync\b|import\.meta\.(?:dirname|filename)|fileURLToPath\(import\.meta\.url\)/;

/** A script locating files relative to itself. */
const SELF_LOCATING = /import\.meta\.(?:url|dirname|filename)|__dirname|__filename/;

const CLI_ENTRY = "src/cli.ts";
const CLI_HARNESS = "test/helpers/cli-harness.ts";
/** The node standing for every command module the CLI can load. */
const ALL_CLI_COMMANDS = "cli:*";

interface DepGraph {
  /** Id → ids it depends on. Ids are repo-relative source paths (`src/git/git.ts`,
   * `scripts/release.mjs`) or `cli:<command>` nodes for the modules one CLI command loads. */
  deps: Map<string, Set<string>>;
  /** Id → repo-relative directory prefixes (ending "/", or "" for the whole repository) it
   * depends on wholesale. */
  prefixDeps: Map<string, Set<string>>;
  /** Gating test files that scan the tree (SCANS_TREE). */
  scanners: Set<string>;
  /** Every gating test file in the compiled tree, by source id, sorted. */
  tests: string[];
}

/** The repo-relative id of `abs`: a compiled `dist/<x>.js` maps back to the `<x>.ts` (or `.tsx`)
 * it was built from, anything else to its own repo-relative path. A directory keeps a trailing
 * "/" so it reads as a prefix, and the whole repository is "". */
function sourceId(abs: string, distRoot: string, repoRoot: string, isDir: boolean): string {
  const inDist = abs === distRoot || abs.startsWith(distRoot + path.sep);
  const rel = (inDist ? path.relative(distRoot, abs) : path.relative(repoRoot, abs)).split(path.sep).join("/");
  if (isDir) return rel === "" ? "" : `${rel}/`;
  if (inDist && rel.endsWith(".js")) {
    const stem = rel.slice(0, -".js".length);
    return fs.existsSync(path.join(repoRoot, `${stem}.tsx`)) ? `${stem}.tsx` : `${stem}.ts`;
  }
  return rel;
}

function isDirectory(abs: string): boolean {
  try {
    return fs.statSync(abs).isDirectory();
  } catch {
    return false;
  }
}

/** Every file under `dir` whose name passes `keep`, recursively. */
function filesUnder(dir: string, keep: (name: string) => boolean): string[] {
  const out: string[] = [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...filesUnder(full, keep));
    else if (keep(e.name)) out.push(full);
  }
  return out;
}

const STATIC_SPECIFIERS = [/\bfrom\s*["']([^"']+)["']/g, /\bimport\s*["']([^"']+)["']/g, /\brequire\(\s*["']([^"']+)["']\s*\)/g];
const DYNAMIC_SPECIFIER = /\bimport\(\s*["']([^"']+)["']\s*\)/g;
const URL_LITERAL = /new URL\(\s*["']([^"']+)["']\s*,\s*import\.meta\.url\s*\)/g;
const URL_TEMPLATE = /new URL\(\s*`([^`$]*)\$\{[^`]*`\s*,\s*import\.meta\.url\s*\)/g;

/** The top-level argument texts of the call whose `(` is at `open` in `text`, or null when the
 * call does not close. String and template literals and nested brackets are skipped whole. */
function callArgs(text: string, open: number): string[] | null {
  const args: string[] = [];
  let depth = 0;
  let start = open + 1;
  for (let i = open; i < text.length; i++) {
    const c = text[i]!;
    if (c === '"' || c === "'" || c === "`") {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === "\\") i++;
    } else if (c === "(" || c === "[" || c === "{") {
      depth++;
    } else if (c === ")" || c === "]" || c === "}") {
      depth--;
      if (depth === 0) {
        const last = text.slice(start, i).trim();
        if (last !== "" || args.length > 0) args.push(last);
        return args;
      }
    } else if (c === "," && depth === 1) {
      args.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  return null;
}

/** The command a CLI argument names: a plain string literal's value, the first element of an
 * array literal, `null` for no argument at all (the bare binary prints its help), or undefined
 * when the text is not a literal this can read. */
function literalCommand(arg: string | undefined, inArray: boolean): string | null | undefined {
  if (arg === undefined) return null;
  let text = arg;
  if (inArray) {
    if (!text.startsWith("[")) return undefined;
    const first = callArgs(`(${text.slice(1, -1)})`, 0);
    if (first === null) return undefined;
    if (first.length === 0) return null;
    text = first[0]!;
  }
  const m = /^(["'])([^"'\\]*)\1$/.exec(text);
  return m ? m[2]! : undefined;
}

/** `text` with comments blanked and, with `blankStrings`, the contents of string and template
 * literals too, so a word inside either cannot read as code. Lengths are kept, so an index into
 * the result is an index into `text`. */
function codeOnly(text: string, blankStrings: boolean): string {
  // Verbatim runs are copied as slices, not a character at a time: appending each character
  // made this most of the gate's dependency-graph time.
  const parts: string[] = [];
  let verbatimFrom = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    const next = text[i + 1];
    if (c === "/" && (next === "/" || next === "*")) {
      const end = next === "/" ? text.indexOf("\n", i) : text.indexOf("*/", i + 2) + 2;
      const stop = end <= 0 || end - 2 < i ? text.length : end;
      parts.push(text.slice(verbatimFrom, i), text.slice(i, stop).replace(/[^\n]/g, " "));
      i = stop - 1;
      verbatimFrom = stop;
    } else if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      for (; j < text.length && text[j] !== c; j++) if (text[j] === "\\") j++;
      if (blankStrings) {
        const literal = text.slice(i, j + 1);
        parts.push(text.slice(verbatimFrom, i), c + literal.slice(1, -1).replace(/[^\n]/g, " ") + (j < text.length ? c : ""));
        verbatimFrom = j + 1;
      }
      i = j;
    }
  }
  parts.push(text.slice(verbatimFrom));
  return parts.join("");
}

/** The CLI commands `text` (a module that imports the CLI harness) runs, or undefined when one of
 * its uses names no literal command (the module then depends on every command). */
function cliCommandsUsed(text: string): Set<string> | undefined {
  const body = codeOnly(text.replace(/^import\s[^;]*;/gm, (s) => s.replace(/[^\n]/g, " ")), false);
  const identifiers = codeOnly(body, true);
  const used = new Set<string>();
  const calls: Array<[RegExp, number, boolean]> = [
    [/\b(?:cli|runCli)\(/g, 1, false],
    [/\bcliWithEnv\(/g, 2, true],
    [/\bspawnCli\(/g, 1, true],
  ];
  for (const [re, index, inArray] of calls) {
    for (const m of identifiers.matchAll(re)) {
      const args = callArgs(body, m.index + m[0].length - 1);
      if (args === null) return undefined;
      // cli and runCli take their command as a rest argument: an absent one is the bare binary.
      const command = literalCommand(args[index], inArray);
      if (command === undefined) return undefined;
      if (command !== null) used.add(command);
    }
  }
  for (const m of identifiers.matchAll(/\bCLI\b/g)) {
    const after = /^\s*,\s*(["'])([^"'\\]*)\1/.exec(body.slice(m.index + m[0].length));
    const before = body.slice(Math.max(0, m.index - 2), m.index);
    if (!after || !/\[\s*$/.test(before)) return undefined;
    used.add(after[2]!);
  }
  return used;
}

/** The modules each command of the compiled CLI dispatcher imports inside its case (or table
 * row), keyed by every label of that case (fallthrough labels share their body's imports). A case
 * or row that calls a function the dispatcher declares (`await cmdLogsCase(root, args)`) imports
 * what that function imports, and what the functions it calls import in turn: since src/cli.ts
 * moved each command's body into such a handler (2026-10-25), reading the case alone mapped half
 * the commands to no module, and a change to one reached none of the tests that run it. The
 * COMMAND_HANDLERS table (2026-10-31) is parsed the same way: each row's value is an inline arrow
 * or a reference to a const declared in the dispatcher, and `importsOf` resolves both. */
function cliCaseImports(text: string, resolve: (spec: string) => string | null): Map<string, Set<string>> {
  const code = codeOnly(text, false);
  const bare = codeOnly(text, true);
  // tsc emits a top-level function from column 0 and closes it with a `}` there.
  const functionEnd = (from: number) => {
    const close = bare.indexOf("\n}", from);
    return close === -1 ? text.length : close;
  };
  const functions = new Map<string, [number, number]>();
  for (const m of bare.matchAll(/^(?:export\s+)?(?:async\s+)?function\s+([\w$]+)\s*\(/gm)) {
    functions.set(m[1]!, [m.index, functionEnd(m.index)]);
  }
  // Top-level const declarations (arrow-function handlers like `markerCommandCase`): each ends
  // where the next top-level declaration begins, so the range covers the arrow body and any
  // import(...) it holds.
  const consts = new Map<string, [number, number]>();
  const constDecls = [...bare.matchAll(/^const\s+([\w$]+)\s*=/gm)];
  for (let i = 0; i < constDecls.length; i++) {
    const start = constDecls[i]!.index;
    const end = i + 1 < constDecls.length ? constDecls[i + 1]!.index : text.length;
    consts.set(constDecls[i]![1]!, [start, end]);
  }
  const importsOf = (start: number, end: number, modules: Set<string>, called: Set<string>) => {
    for (const m of code.slice(start, end).matchAll(DYNAMIC_SPECIFIER)) {
      const id = resolve(m[1]!);
      if (id !== null) modules.add(id);
    }
    for (const m of bare.slice(start, end).matchAll(/(?<![\w$.])([\w$]+)\s*\(/g)) {
      const range = functions.get(m[1]!);
      if (range === undefined || called.has(m[1]!)) continue;
      called.add(m[1]!);
      importsOf(range[0], range[1], modules, called);
    }
  };
  const byCommand = new Map<string, Set<string>>();
  const labels = [...code.matchAll(/\bcase\s+"([^"]+)"\s*:/g)];
  if (labels.length > 0) {
    let pending: string[] = [];
    for (let i = 0; i < labels.length; i++) {
      const label = labels[i]!;
      // The last case ends with the function holding the switch, not in what follows it (the
      // `main().catch(…)` call would read as running every command).
      const end = i + 1 < labels.length ? labels[i + 1]!.index : functionEnd(label.index);
      pending.push(label[1]!);
      if (code.slice(label.index + label[0].length, end).trim() === "") continue; // falls through to the next label's body
      const modules = new Set<string>();
      importsOf(label.index + label[0].length, end, modules, new Set());
      for (const name of pending) byCommand.set(name, modules);
      pending = [];
    }
  } else {
    // Table format: the COMMAND_HANDLERS object maps each token to an inline arrow or a
    // reference to a const handler. Parse the object's rows and attribute each row's imports
    // to its key, the same way the case-label path does.
    const tableDecl = /\bconst\s+COMMAND_HANDLERS\s*=\s*\{/.exec(code);
    if (tableDecl !== null) {
      // Find the object's closing brace by matching from the opening `{`.
      const openBrace = tableDecl.index + tableDecl[0].length - 1;
      let depth = 0;
      let closeBrace = text.length;
      for (let i = openBrace; i < text.length; i++) {
        if (code[i] === "{") depth++;
        else if (code[i] === "}") { depth--; if (depth === 0) { closeBrace = i + 1; break; } }
      }
      const bodyStart = openBrace + 1;
      const bodyEnd = closeBrace - 1;
      // Each row starts at a key (quoted or bare) followed by `:`.
      const keyRe = /(?:^|,)(?:\s*)(?:"([^"]+)"|([\w$-]+))\s*:/g;
      const keys: Array<{ name: string; colonEnd: number }> = [];
      for (const m of code.slice(bodyStart, bodyEnd).matchAll(keyRe)) {
        const name = m[1] ?? m[2]!;
        keys.push({ name, colonEnd: bodyStart + m.index + m[0].length });
      }
      for (let i = 0; i < keys.length; i++) {
        const { name, colonEnd } = keys[i]!;
        // The value ends at the next top-level `,` (or the object's close for the last row):
        // a depth-aware scan, so commas inside an inline arrow's braces stay in the value.
        let d = 0;
        let vEnd = bodyEnd;
        for (let j = colonEnd; j < bodyEnd; j++) {
          if (code[j] === "{" || code[j] === "(" || code[j] === "[") d++;
          else if (code[j] === "}" || code[j] === ")" || code[j] === "]") d--;
          else if (d === 0 && code[j] === ",") { vEnd = j; break; }
        }
        const valueText = code.slice(colonEnd, vEnd).trim();
        const modules = new Set<string>();
        if (/^[\w$]+$/.test(valueText)) {
          // Bare identifier: resolve to the const declaration's range.
          const range = consts.get(valueText);
          if (range !== undefined) importsOf(range[0], range[1], modules, new Set());
        } else {
          importsOf(colonEnd, vEnd, modules, new Set());
        }
        byCommand.set(name, modules);
      }
    }
  }
  return byCommand;
}

/** The dependency graph of the compiled tree under `distRoot` (src/ and test/) plus the
 * repository's scripts/ and docs/ tools, with ids relative to `repoRoot`. */
export function buildDepGraph(distRoot: string, repoRoot: string): DepGraph {
  const deps = new Map<string, Set<string>>();
  const prefixDeps = new Map<string, Set<string>>();
  const scanners = new Set<string>();
  const tests: string[] = [];
  const add = (map: Map<string, Set<string>>, from: string, to: string) => {
    let set = map.get(from);
    if (!set) map.set(from, (set = new Set()));
    set.add(to);
  };
  const files = [
    ...filesUnder(path.join(distRoot, "src"), (n) => n.endsWith(".js")),
    ...filesUnder(path.join(distRoot, "test"), (n) => n.endsWith(".js")),
    ...filesUnder(path.join(repoRoot, "scripts"), (n) => /\.[cm]?js$/.test(n)),
    ...filesUnder(path.join(repoRoot, "docs"), (n) => /\.[cm]?js$/.test(n)),
  ];
  const cliUsers = new Map<string, string>();
  for (const file of files) {
    const id = sourceId(file, distRoot, repoRoot, false);
    const text = fs.readFileSync(file, "utf8");
    const dir = path.dirname(file);
    const compiled = file.startsWith(distRoot + path.sep);
    if (isGatingTest(id)) {
      tests.push(id);
      if (SCANS_TREE.test(text)) scanners.add(id);
    }
    if (!compiled && SELF_LOCATING.test(text)) add(prefixDeps, id, "src/");
    const resolve = (spec: string): string | null =>
      spec.startsWith(".") ? sourceId(path.resolve(dir, spec), distRoot, repoRoot, false) : null;
    const target = (spec: string, template: boolean) => {
      if (!spec.startsWith(".")) return; // a package or node: builtin — package.json covers those
      const abs = path.resolve(dir, spec);
      if (template || spec.endsWith("/") || isDirectory(abs)) {
        const prefixDir = template && !spec.endsWith("/") ? path.dirname(abs) : abs;
        add(prefixDeps, id, sourceId(prefixDir, distRoot, repoRoot, true));
        return;
      }
      const to = sourceId(abs, distRoot, repoRoot, false);
      add(deps, id, to);
      // Any way to the binary other than the harness's call sites runs an unknown command.
      if (to === CLI_ENTRY && id !== CLI_HARNESS) add(deps, id, ALL_CLI_COMMANDS);
      if (to === CLI_HARNESS) cliUsers.set(id, text);
    };
    for (const re of STATIC_SPECIFIERS) for (const m of text.matchAll(re)) target(m[1]!, false);
    for (const m of text.matchAll(URL_LITERAL)) target(m[1]!, false);
    for (const m of text.matchAll(URL_TEMPLATE)) target(m[1]! === "" ? "./" : m[1]!, true);
    if (id === CLI_ENTRY) {
      const byCommand = cliCaseImports(text, resolve);
      for (const [command, modules] of byCommand) {
        for (const m of modules) {
          add(deps, `cli:${command}`, m);
          add(deps, ALL_CLI_COMMANDS, m);
        }
      }
    } else {
      for (const m of text.matchAll(DYNAMIC_SPECIFIER)) target(m[1]!, false);
    }
  }
  for (const [id, text] of cliUsers) {
    const commands = cliCommandsUsed(text);
    if (commands === undefined) add(deps, id, ALL_CLI_COMMANDS);
    else for (const command of commands) add(deps, id, `cli:${command}`);
  }
  tests.sort();
  return { deps, prefixDeps, scanners, tests };
}

/** The distance a tree scanner ranks at when nothing nearer reaches it. It reads every file, so
 * any change can break it, but a test that imports the changed module is the likelier one: at 1,
 * the ~60 scanners (many match SCANS_TREE only to find a fixture) crowded a change to a merge
 * module's own merger.test.ts out of the budget. */
const SCANNER_DISTANCE = 2;

/** The repo-wide policy scans: each reads every file in the tree and fails on any offender
 * anywhere, so a change that adds one must fail the gate that merges it. At SCANNER_DISTANCE they
 * ranked behind the dozens of direct importers of a change and the 20 s budget left them all out,
 * so new offenders merged and main stayed red (BUGS.md 2026-11-05). They are cheap (0.1–5 s,
 * measured) and are the only tests that catch a new policy offender, so a change that adds one
 * must fail the gate that merges it. A new policy scan joins the set here; one added later and
 * left out of it is silently skipped by the budgeted gate, which is how a raw-`os.tmpdir()`
 * offender merged and left main red (BUGS.md 2026-11-19). The set's registration is pinned on the
 * real tree in test/affected-tests.test.ts. A scan that reads data files joins POLICY_SCAN_DATA
 * beside this set, so a change to those files selects it too. */
export const POLICY_SCANS = new Set([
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
]);

/** The data files each registered policy scan reads as data: exact repo-relative paths, or
 * directory prefixes ending "/", and "" for the whole tree — final-newline's read set is every
 * tracked file (`git ls-files`), so any changed file, a lint-only one included, can drop a final
 * newline. A change to a file in a scan's set can add an offender only in that file, so
 * `selectAffected` ranks the scan at distance 0 for it, like the code arm. Each set was verified
 * from the scan's own file reads; the ten code-only readers stay on the code arm alone, and
 * `unlanded-series-claims`, which scans src/ and test/ comments, is one of them. Every key must
 * be a `POLICY_SCANS` member, pinned in test/affected-tests.test.ts. */
export const POLICY_SCAN_DATA = new Map<string, readonly string[]>([
  ["test/archive-heading-duplicates.test.ts", ["PLANS-DONE.md", "BUGS-FIXED.md"]],
  ["test/backlog-stamps.test.ts", ["PLANS.md", "BUGS.md", "QUESTIONS.md"]],
  ["test/design-doc-headers.test.ts", ["PLANS-DONE.md", "plans/"]],
  ["test/final-newline.test.ts", [""]],
  ["test/fixed-validation-gaps.test.ts", ["BUGS.md", "BUGS-FIXED.md"]],
  ["test/glossary-table-sync.test.ts", ["plans/", "docs/glossary.md"]],
  ["test/invariants-doc.test.ts", ["docs/invariants.md"]],
  ["test/live-archive-duplicates.test.ts", ["PLANS.md", "PLANS-DONE.md", "BUGS.md", "BUGS-FIXED.md"]],
  ["test/live-bug-duplicates.test.ts", ["BUGS.md"]],
  ["test/live-planned-duplicates.test.ts", ["PLANS.md"]],
  ["test/live-questions-duplicates.test.ts", ["QUESTIONS.md"]],
  ["test/stray-placeholders.test.ts", ["PLANS.md", "BUGS.md", "QUESTIONS.md"]],
]);

/** Whether a gating test is one of the repo-wide policy scans a budgeted gate must always run. */
function isPolicyScan(test: string): boolean {
  return POLICY_SCANS.has(test);
}

/** A `cli:<command>` node: it stands for the call site naming that command, so it adds no hop. A
 * test running `cli(dir, "role")` is as near to the role command's module as a test importing
 * it; through two hops it ranked behind dozens of cheap files and the budget left every
 * cli-operators-role* file out of a role-command change. `cli:*` keeps its hop: an unknown
 * command is a wider net than an import. */
function isCommandNode(id: string): boolean {
  return id.startsWith("cli:") && id !== ALL_CLI_COMMANDS;
}

/** What a change selects: the gating test files to run (source ids, sorted) and how far each is
 * from the change — 0 for a changed test file, 1 for a test that imports a changed file, names
 * its directory or runs the command that loads it, one more per import hop beyond, and
 * SCANNER_DISTANCE at most for a tree scanner (0 for the repo-wide policy scans — for any code
 * change and for any change to a data file they read — which a budgeted gate must always run).
 * When the change cannot be mapped, `reason` names the first change that forced it and `tests`
 * is the full suite; the tests the mapped part reached keep their distance, the rest have none. */
interface AffectedSelection {
  tests: string[];
  distance: ReadonlyMap<string, number>;
  reason?: string;
}

/** The gating tests `changed` (repo-relative paths, deleted ones included) can reach in `graph`,
 * found breadth-first so each carries its shortest distance. */
export function selectAffected(graph: DepGraph, changed: readonly string[]): AffectedSelection {
  const referenced = new Set<string>();
  for (const set of graph.deps.values()) for (const d of set) referenced.add(d);
  const prefixes = new Set<string>();
  for (const set of graph.prefixDeps.values()) for (const p of set) prefixes.add(p);
  const underPrefix = (file: string) => [...prefixes].some((p) => file.startsWith(p));

  const seeds: string[] = [];
  let codeChanged = false;
  let reason: string | undefined;
  for (const file of changed) {
    if (FULL_SUITE_FILES.has(file)) {
      reason ??= `${file} changed`;
    } else if (isCode(file)) {
      codeChanged = true;
      seeds.push(file);
    } else if (referenced.has(file) || underPrefix(file)) {
      seeds.push(file);
    } else if (!isDoc(file) && !LINT_ONLY_FILES.has(file)) {
      reason ??= `${file} changed, and no test's dependencies name it`;
    }
  }

  const dependents = new Map<string, string[]>();
  for (const [from, set] of graph.deps) {
    for (const to of set) {
      let list = dependents.get(to);
      if (!list) dependents.set(to, (list = []));
      list.push(from);
    }
  }
  // The queue stays ordered by distance: every seed (0) goes in before every directory dependent
  // (1), each later entry is one more than the entry that found it, and a command node, which adds
  // no hop, goes in right after the entry that found it.
  const distance = new Map<string, number>();
  const queue: string[] = [];
  const visit = (id: string, d: number) => {
    if (distance.has(id)) return;
    distance.set(id, d);
    queue.push(id);
  };
  // The data arm, before the seeds: a scan that reads a changed file as data can catch an
  // offender only in that file, so it ranks at distance 0 — and setting it first lets a URL
  // literal's import chain (docs/invariants.md edges invariants-doc at 1) not outrank the read.
  // An unregistered key is inert here; test/affected-tests.test.ts pins every key as a member.
  for (const [scan, data] of POLICY_SCAN_DATA) {
    if (!POLICY_SCANS.has(scan)) continue;
    if (changed.some((file) => data.some((d) => d === "" || file === d || (d.endsWith("/") && file.startsWith(d)))))
      visit(scan, 0);
  }
  for (const seed of seeds) visit(seed, 0);
  for (const seed of seeds) {
    for (const [from, set] of graph.prefixDeps) if ([...set].some((p) => seed.startsWith(p))) visit(from, 1);
  }
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i]!;
    const d = distance.get(id)!;
    for (const from of dependents.get(id) ?? []) {
      if (!isCommandNode(from)) visit(from, d + 1);
      else if (!distance.has(from)) {
        distance.set(from, d);
        queue.splice(i + 1, 0, from);
      }
    }
  }
  if (codeChanged) {
    for (const scanner of graph.scanners)
      if (!distance.has(scanner)) distance.set(scanner, isPolicyScan(scanner) ? 0 : SCANNER_DISTANCE);
  }

  const reached = graph.tests.filter((t) => distance.has(t));
  return {
    tests: reason === undefined ? reached : graph.tests,
    distance: new Map(reached.map((t) => [t, distance.get(t)!])),
    ...(reason === undefined ? {} : { reason }),
  };
}

/** The gate's time budget over a selection: rank the tests nearest first (by distance, then
 * cheapest, then name; a test with no distance after every one that has one) and take each that
 * still fits in `budgetMs` of `costMs`, passing over one that does not, so one slow file near the
 * change does not crowd out the cheaper ones behind it. The repo-wide policy scans are never
 * passed over: a change that adds a policy offender must fail its own gate, so a scan the budget
 * would leave out is kept anyway, ranked where it belongs. `run` is what fits, in rank order;
 * `left` is the rest, also in rank order, for main's full check. */
export function fitBudget(
  selection: Pick<AffectedSelection, "tests" | "distance">,
  costMs: (test: string) => number,
  budgetMs: number,
): { run: string[]; left: string[] } {
  const ranked = selection.tests
    .map((test) => ({ test, d: selection.distance.get(test) ?? Infinity, ms: costMs(test) }))
    // Two tests with no distance subtract to NaN, which reads as a tie.
    .sort((a, b) => a.d - b.d || a.ms - b.ms || (a.test < b.test ? -1 : a.test > b.test ? 1 : 0));
  // The policy scans rank first and are kept even when they no longer fit, so the budget spent
  // on the tests behind them is what is left once they are paid for. A scan with no distance
  // (no code and no mapped data file changed) cannot catch a new offender and is ranked like
  // every other test.
  const scans = ranked.filter((r) => isPolicyScan(r.test) && Number.isFinite(r.d));
  const rest = ranked.filter((r) => !scans.includes(r));
  const run: string[] = [];
  const left: string[] = [];
  let spent = 0;
  for (const r of scans) {
    run.push(r.test);
    spent += r.ms;
  }
  for (const r of rest) {
    if (spent + r.ms <= budgetMs) {
      spent += r.ms;
      run.push(r.test);
    } else {
      left.push(r.test);
    }
  }
  return { run, left };
}

/** Changes that can move the lint's verdict on files they do not touch: its config, its
 * dependencies, and the compiler settings its type-aware rules read. */
const WHOLE_LINT_FILES = new Set(["eslint.config.js", "package.json", "package-lock.json", "tsconfig.json"]);

/** What the gate lints for `changed` (repo-relative paths): the changed files eslint reads that
 * still exist (`exists` decides; a deleted path has nothing to lint), or null for the whole tree
 * when the lint's own inputs changed. `npm test` lints the whole tree; the gate does not need to,
 * because eslint's cache already re-lints only files whose own content changed, so a whole-tree
 * run in a gate mostly re-lints what main moved under the worktree. */
export function gateLintTargets(changed: readonly string[], exists: (file: string) => boolean): string[] | null {
  if (changed.some((f) => WHOLE_LINT_FILES.has(f))) return null;
  return changed.filter((f) => /\.(?:[cm]?js|tsx?)$/.test(f) && exists(f));
}
