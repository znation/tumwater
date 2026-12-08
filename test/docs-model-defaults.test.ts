import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { routeModel } from "../src/config/config-model-selector.js";

/** The README's "Default models by backend" tier table is pinned to what `routeModel`
 * actually answers, so the table and the code cannot drift: if a backend tier default
 * changes in src/config/config-model-selector.ts (or the table is edited), this test
 * fails and names the backend, tier, README cell and the `routeModel` value. */

const ROOT = repoRoot(fileURLToPath(import.meta.url));
const TIERS = ["small", "default", "strong"] as const;

/** Extract the markdown table rows under the "**Default models by backend:**"
 * paragraph: each row becomes { backend, cells: string[] } keyed by the three tiers. */
function defaultTableRows(): { backend: string; cells: Record<string, string> }[] {
  const lines = fs.readFileSync(path.join(ROOT, "README.md"), "utf8").split("\n");
  const anchor = lines.findIndex((l) => l.startsWith("**Default models by backend:**"));
  assert.ok(anchor >= 0, 'README.md must contain a "**Default models by backend:**" paragraph');
  const header = lines.findIndex((l, i) => i > anchor && /^\|\s*backend\s*\|/.test(l));
  assert.ok(header >= 0, "the Default-models table must follow its anchor paragraph");
  const rows: { backend: string; cells: Record<string, string> }[] = [];
  for (let i = header + 2; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.trimStart().startsWith("|")) break;
    const cells = line
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((c) => c.trim());
    assert.equal(cells.length, 4, `table row ${line} must have backend + 3 tier cells`);
    const backend = (/^`(\w+)`$/.exec((cells[0] ?? "")))?.[1];
    assert.ok(backend !== undefined, `row backend cell must be a backticked id: ${cells[0]}`);
    const tierCells: Record<string, string> = {};
    TIERS.forEach((tier, j) => {
      tierCells[tier] = cells[j + 1] ?? "";
    });
    rows.push({ backend, cells: tierCells });
  }
  return rows;
}

/** The backtick-quoted model id a table cell carries, or undefined for no id. */
function cellModelId(cell: string): string | undefined {
  return (/`([^`]+)`/.exec(cell))?.[1];
}

test("docs-model-defaults: README tier table matches routeModel for every backend row", () => {
  const rows = defaultTableRows();
  const backends = rows.map((r) => r.backend);
  assert.deepEqual(backends, ["pi", "claude", "opencode", "codex"], "README table backend rows");

  for (const { backend, cells } of rows) {
    for (const tier of TIERS) {
      const cell = cells[tier] ?? "";
      const routed = routeModel(undefined, undefined, backend, tier).model;
      if (backend === "pi" || backend === "opencode") {
        assert.equal(
          routed,
          undefined,
          `README says ${backend} supplies no tier default, but routeModel(undefined, undefined, "${backend}", "${tier}") answers ${JSON.stringify(routed)}`,
        );
        // A backticked model id is one token with no space (claude-haiku-5-5, gpt-6.2-sol);
        // backticked prose like `pi default` mentions a command, not a model default.
        for (const token of cell.matchAll(/`([^`]+)`/g)) {
          const id = token[1] ?? "";
          assert.ok(
            id.includes(" "),
            `README ${backend}/${tier} cell claims a model id \`${id}\`, but ${backend} supplies no tier defaults`,
          );
        }
      } else {
        assert.equal(
          routed,
          cellModelId(cell),
          `README ${backend}/${tier} cell says \`${cell}\`, but routeModel(undefined, undefined, "${backend}", "${tier}") answers ${JSON.stringify(routed)}`,
        );
        assert.ok(
          typeof routed === "string",
          `${backend} must have a ${tier} tier default in the code to pin against`,
        );
      }
    }
  }
});

/** docs/backends.md's claude and codex sections also state the tier defaults in prose;
 * the same drift risk applies, so the ids named in each section's tier-default sentence
 * are pinned to `routeModel` the same way the README table is. */

/** The text of one backends.md section: from its heading line to the next `## ` heading. */
function backendSection(doc: string, headingPrefix: string): string {
  const lines = doc.split("\n");
  const start = lines.findIndex((l) => l.startsWith(headingPrefix));
  assert.ok(start >= 0, `docs/backends.md must contain a section heading ${JSON.stringify(headingPrefix)}`);
  const end = lines.findIndex((l, i) => i > start && l.startsWith("## "));
  return lines.slice(start, end === -1 ? lines.length : end).join(" ").replace(/\s+/g, " ");
}

test("docs-model-defaults: backends.md claude/codex tier-default ids match routeModel", () => {
  const doc = fs.readFileSync(path.join(ROOT, "docs", "backends.md"), "utf8");
  const sections: [string, string][] = [
    ["claude", "## Claude Code ("],
    ["codex", "## Codex ("],
  ];
  for (const [backend, headingPrefix] of sections) {
    const section = backendSection(doc, headingPrefix);
    const sentence = /`([^\s`]+)` strong[^\n]*?`([^\s`]+)` default and small/.exec(section);
    assert.ok(
      sentence !== null,
      `docs/backends.md ${backend} section names no backticked tier-default ids`,
    );
    const strongId = sentence?.[1] ?? "";
    const defaultSmallId = sentence?.[2] ?? "";
    const expected: Record<string, string | undefined> = {
      strong: routeModel(undefined, undefined, backend, "strong").model,
      default: routeModel(undefined, undefined, backend, "default").model,
      small: routeModel(undefined, undefined, backend, "small").model,
    };
    assert.equal(
      strongId,
      expected.strong,
      `docs/backends.md ${backend} strong id \`${strongId}\` disagrees with routeModel: ${JSON.stringify(expected.strong)}`,
    );
    assert.equal(
      defaultSmallId,
      expected.default,
      `docs/backends.md ${backend} default id \`${defaultSmallId}\` disagrees with routeModel: ${JSON.stringify(expected.default)}`,
    );
    assert.equal(
      defaultSmallId,
      expected.small,
      `docs/backends.md ${backend} small id \`${defaultSmallId}\` disagrees with routeModel: ${JSON.stringify(expected.small)}`,
    );
  }
});
