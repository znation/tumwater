import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { quotedClaim } from "./helpers/doc-claims.js";

/** docs/how-it-works.md's "More controls" section pins two of its claims about `gh` by measuring
 * the tree: that `gh` is spawned at exactly one site under src/ (`src/github/gh.ts`), and that
 * the doc sentence's "only … hold a runner" list names every surface that value-imports
 * `ghRunner` — including `tumwater issues --scan`, whose explicit `ghRunner(envPath())` the
 * measurement finds. A second literal-`gh` spawn call or a new value-import holder fails the
 * test by name and forces the doc sentence to follow. */

const DOC = fileURLToPath(new URL("../../docs/how-it-works.md", import.meta.url));
const SRC = fileURLToPath(new URL("../../src/", import.meta.url));

/** Every .ts file under src/ as a root-relative path, walked recursively. */
function srcFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) srcFiles(full, out);
    else if (entry.isFile() && entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

/** The "More controls" section from its heading to the next `##` heading (or end of file),
 * whitespace-collapsed so a wrapped sentence matches one regex; a missing heading fails. */
function sectionText(): string {
  const doc = fs.readFileSync(DOC, "utf8");
  const start = doc.indexOf("## More controls");
  assert.ok(start >= 0, "docs/how-it-works.md no longer has a `## More controls` heading");
  const next = doc.indexOf("\n## ", start + 5);
  const end = next > start ? next : doc.length;
  return doc.slice(start, end).replace(/\s+/g, " ");
}

/** Spawn-family calls in a source file whose program argument is the literal "gh" — the doc's
 * "spawned at one site" claim. Other doctor probes pass resolved bin variables, not literals. */
const GH_SPAWN = /\b(?:spawn|spawnSync|execFile|execFileSync|boundedProbe)\(\s*(?:"gh"|'gh')/;

/** The file→surface map the doc sentence's holder list must cover: every src file whose import
 * of `github/gh.js` brings in the value `ghRunner` (type-only imports excluded — issue-close.ts
 * receives its runner from the scan), mapped to the words the doc names that surface by. */
const HOLDER_SURFACES: Record<string, RegExp> = {
  "github/issue-scan.ts": /hourly scan/,
  "cli/cli-query-commands.ts": /tumwater issues --scan/,
  "doctor/doctor.ts": /doctor's/,
  "doctor/doctor-activity-checks.ts": /`github issues`/,
  "doctor/doctor-model-checks.ts": /`feedback filing`/,
};

/** Import clauses of a source file that import the value `ghRunner` from a `…/gh.js` path.
 * Named imports only, with `type` specifiers stripped, so `import type { GhRunner }` in
 * src/github/issue-close.ts is not a holder. */
function ghRunnerValueImportClauses(text: string): string[] {
  const clauses: string[] = [];
  const imports = text.matchAll(/import\s+\{([^}]*)\}\s+from\s+["'][^"']*\/gh\.js["']/g);
  for (const match of imports) {
    const names = (match[1] ?? "")
      .split(",")
      .map((name) => name.replace(/\btype\s+/, "").trim())
      .filter((name) => name.length > 0);
    if (names.includes("ghRunner")) clauses.push(match[1] ?? "");
  }
  return clauses;
}

test("gh is spawned at exactly one site under src/ — src/github/gh.ts", () => {
  const hits = srcFiles(SRC)
    .filter((file) => GH_SPAWN.test(fs.readFileSync(file, "utf8")))
    .map((file) => path.relative(SRC, file).split(path.sep).join("/"))
    .sort();
  assert.deepEqual(hits, ["github/gh.ts"], `the doc's "spawned at one site" claim drifted — gh-spawning files: ${hits.join(", ") || "none"}`);
});

test("the doc's gh-spawn sentence names every surface that value-imports ghRunner", () => {
  const holders = srcFiles(SRC)
    .filter((file) => ghRunnerValueImportClauses(fs.readFileSync(file, "utf8")).length > 0)
    .map((file) => path.relative(SRC, file).split(path.sep).join("/"))
    .sort();
  const expected = Object.keys(HOLDER_SURFACES).sort();
  assert.deepEqual(holders, expected, `the ghRunner holder set drifted — value-import files: ${holders.join(", ") || "none"}`);

  const section = sectionText();
  const sentence = quotedClaim(
    section,
    "docs more-controls: the gh-spawn sentence",
    /it never calls `gh` — in `src\/`, `gh` is spawned at one site \(`src\/github\/gh\.ts`\) and only ([^|]+?) hold a runner/,
  );
  const list = sentence[1] ?? "";
  assert.match(list, /close pass/, "the holder list no longer names the scan's close pass");
  for (const [file, surface] of Object.entries(HOLDER_SURFACES)) {
    assert.ok(surface.test(list), `the holder list no longer names ${file}'s surface — add it to the doc sentence`);
  }
});
