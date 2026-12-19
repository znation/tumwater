/** Scans every comment under src/ and test/ for the one claim about a config key that goes
 * stale the moment the series it names merges: that the work has not landed yet — a comment
 * pairing a series part with a future landing, in one of the three shapes STALE_CLAIMS names.
 * The 2026-12-19 stale series-status comments in src/config (found by the readme role,
 * fixed by the bugfix role) were written that way while the no-decision and maintenance-mode
 * series were still planned, and every part that landed afterwards left the comment false. A
 * comment describes the behavior the code implements today; it cites a series part as a
 * citation of shipped work, never as an announcement. The three shapes are the ones the bug's
 * comments carried; nothing else in the tree's comments uses them today, and "ship in" /
 * "from now on" stay out — both read legitimately elsewhere (a widget ships in process;
 * --follow means "from now on"). It reads the tree, never writing it, so it ranks as a scanner
 * and joins POLICY_SCANS in test/affected-tests.ts and the pin's scans list in
 * test/affected-tests.test.ts (INV-DB1). */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { reportPolicyOffenders } from "../src/build/policy-offenders.js";
import { repoRoot } from "./helpers/repo-root.js";
import { tsFilesUnder } from "./helpers/ts-files.js";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));

const POLICY_TITLE = "no comment in src/ or test/ pairs a series part with work that has not landed";

/** The stale-claim shapes the scan forbids: each names a phrasing that pairs a series part
 * with work the comment says has not landed. Pure regexes over a comment run's collapsed
 * text; a run matching two shapes is an offender under each. */
const STALE_CLAIMS: ReadonlyArray<{ name: string; pattern: RegExp }> = [
  { name: "parts land", pattern: /\bparts? lands?\b/ },
  { name: "land in parts", pattern: /\blands? in parts?\b/ },
  { name: "bind it to", pattern: /\bbinds? it to\b/ },
];

/** One comment run: the consecutive comment lines of one comment — a block comment's lines or a
 * run of `//` lines, never both — joined with every whitespace run collapsed to a single
 * space, so a claim wrapped across lines still matches one regex. The classifier is the
 * width scan's: a line whose trimmed text starts with `//` or `/*`, or any line while a block
 * comment is open (a `* …` bullet in a template literal stays out of scope); a trailing `//`
 * on a code line is exempt. `start` is the run's first line, 1-based. */
function commentRuns(text: string): Array<{ start: number; collapsed: string }> {
  const runs: Array<{ start: number; collapsed: string }> = [];
  let inBlock = false;
  let run: string[] = [];
  let kind: "block" | "line" | null = null;
  let start = 0;
  const flush = (): void => {
    if (run.length > 0) runs.push({ start, collapsed: run.join(" ").replace(/\s+/g, " ") });
    run = [];
    kind = null;
  };
  text.split("\n").forEach((line, i) => {
    const trimmed = line.trimStart();
    const lineKind: "block" | "line" | null =
      inBlock || trimmed.startsWith("/*") ? "block" : trimmed.startsWith("//") ? "line" : null;
    if (lineKind === null) {
      flush();
    } else {
      if (kind !== lineKind) flush();
      kind = lineKind;
      if (run.length === 0) start = i + 1;
      run.push(line);
    }
    if (trimmed.startsWith("/*")) inBlock = true;
    if (inBlock && line.includes("*/")) inBlock = false;
  });
  flush();
  return runs;
}

/** The stale-claim shape names a text's comment runs match, in STALE_CLAIMS order. Pure, so a
 * unit test feeds it planted comment text. */
function staleClaimsIn(text: string): string[] {
  const names: string[] = [];
  for (const { collapsed } of commentRuns(text)) {
    for (const { name, pattern } of STALE_CLAIMS) {
      if (pattern.test(collapsed)) names.push(name);
    }
  }
  return names;
}

/** The offender lines of one file: the repo-relative path, the run's first line and the claim
 * shape it matched, in the width scan's `file:line (name)` form. */
function offendersInFile(root: string, file: string): string[] {
  const rel = path.relative(root, file).split(path.sep).join("/");
  const text = fs.readFileSync(file, "utf8");
  return commentRuns(text).flatMap(({ start, collapsed }) =>
    STALE_CLAIMS.filter(({ pattern }) => pattern.test(collapsed)).map(
      ({ name }) => `${rel}:${start} (${name})`,
    ),
  );
}

test(POLICY_TITLE, () => {
  const root = repoRoot(TEST_DIR);
  const files: string[] = [];
  for (const rootName of ["src", "test"]) {
    files.push(...tsFilesUnder(path.join(root, rootName)));
  }
  assert.ok(files.length > 0, "the scan found no sources under src/ or test/");
  const offenders: string[] = [];
  for (const file of files) offenders.push(...offendersInFile(root, file));
  // Name each offender as its own failing test, so a new offender on a red main is
  // distinguishable from main's own (the width scan's precedent, BUGS.md 2026-11-05).
  for (const offender of offenders) {
    test(`violation ${offender}`, () => {
      assert.ok(false, `comment claims work that has not landed: ${offender}`);
    });
  }
  // The offender lines themselves (policy-offenders.ts) print before the assertion fails, so
  // the check's complete output carries the list as well as this diff (BUGS.md 2026-11-08).
  reportPolicyOffenders(
    POLICY_TITLE,
    offenders,
    "reword the comment to describe the behavior the code implements today — a comment that " +
      "pairs a series part with work that has not landed goes stale the run the part merges",
  );
  assert.deepEqual(offenders, []);
});

test("commentRuns joins a wrapped claim across its lines and keeps code lines out", () => {
  const sample = [
    "const hold = true;",
    "// The feature-role hold is unchanged until the",
    "// parts land in part 2/3 of the series.",
    "const msg = 'the parts land never';",
  ].join("\n");
  assert.deepEqual(commentRuns(sample).map((run) => run.start), [2]);
  assert.deepEqual(staleClaimsIn(sample), ["parts land", "land in parts"]);
});

test("a present-tense part citation carries no stale-claim shape", () => {
  const sample = [
    "/** The bootstrap gate (plans/work-ratio.md, part 2/2) holds the maintenance roles until",
    " * this many plans have moved to PLANS.md's `## Done`; removing it ends bootstrap early. */",
    "// The scheduler holds maintenance roles once the window reaches it (part 1b/4).",
  ].join("\n");
  assert.deepEqual(commentRuns(sample).map((run) => run.start), [1, 3]);
  assert.deepEqual(staleClaimsIn(sample), []);
});
