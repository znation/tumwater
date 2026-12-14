import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";

/** Pins table well-formedness across the shipped docs: every maximal run of consecutive
 * pipe-leading lines in every top-level docs/*.md file plus README.md (fenced code blocks
 * skipped) holds at least 2 lines and its second line is a GFM delimiter row — every cell
 * between the pipes holding only spaces, colons and at least one dash. A stray blank line
 * splitting a table mid-section, or a run of rows missing its delimiter, fails here by name
 * instead of silently mangling the doc in every GFM renderer. Tests only; no source change. */

const ROOT = repoRoot(fileURLToPath(import.meta.url));

/** The docs the pin covers: the top-level docs/*.md files (the docs/code-metrics/ directory's
 * files are not top-level and stay out) plus README.md. */
function shippedDocs(): string[] {
  const docs = fs
    .readdirSync(path.join(ROOT, "docs"))
    .filter((f) => f.endsWith(".md"))
    .map((f) => `docs/${f}`);
  return ["README.md", ...docs];
}

/** Whether `line` is a GFM delimiter row: pipe-leading, each cell between the pipes holding only
 * spaces, an optional leading/trailing colon and at least one dash. Leading indent is allowed —
 * a table inside a list item indents every row, delimiter included. */
function isDelimiterRow(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|")) return false;
  const body = trimmed.slice(1).replace(/\|\s*$/, "");
  return body.split("|").every((cell) => /^\s*:?-+:?\s*$/.test(cell));
}

/** One maximal run of consecutive pipe-leading lines: its 1-based start line and its lines. */
interface PipeRun {
  n: number;
  lines: string[];
}

/** The file's runs of consecutive pipe-leading lines outside fenced code blocks, in order. */
function pipeRuns(rel: string): PipeRun[] {
  const runs: PipeRun[] = [];
  let fenced = false;
  let run: PipeRun | null = null;
  fs.readFileSync(path.join(ROOT, rel), "utf8").split("\n").forEach((line, i) => {
    if (/^\s*```/.test(line)) {
      fenced = !fenced;
      run = null;
      return;
    }
    if (fenced || !/^\s*\|/.test(line)) {
      run = null;
      return;
    }
    if (run === null) {
      run = { n: i + 1, lines: [] };
      runs.push(run);
    }
    run.lines.push(line);
  });
  return runs;
}

test("every pipe run in the shipped docs is a well-formed GFM table", () => {
  const offenders: string[] = [];
  for (const rel of shippedDocs()) {
    for (const run of pipeRuns(rel)) {
      if (run.lines.length < 2) {
        offenders.push(
          `${rel}:${run.n}: a lone pipe-leading line — a table run needs a header row and a ` +
            `delimiter row (${JSON.stringify(run.lines[0])})`,
        );
        continue;
      }
      const second = run.lines[1] as string;
      if (!isDelimiterRow(second)) {
        offenders.push(
          `${rel}:${run.n}: the second line of a ${run.lines.length}-line pipe run is not a GFM ` +
            `delimiter row (${JSON.stringify(second)})`,
        );
      }
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `malformed table runs in the shipped docs:\n${offenders.join("\n")}`,
  );
});
