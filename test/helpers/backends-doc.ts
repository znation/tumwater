import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { oneLine } from "./oracles.js";
import { repoRoot } from "./repo-root.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));

/** The text of the docs/backends.md paragraph that starts with `lead`, up to the first blank
 * line (the file separates paragraphs with blank lines). Shared by the docs-backends pin tests
 * (guards, codex-guards, tool-guards). */
export function backendsParagraph(lead: string): string {
  const lines = fs.readFileSync(path.join(ROOT, "docs/backends.md"), "utf8").split("\n");
  const anchor = lines.findIndex((l) => l.startsWith(lead));
  assert.ok(anchor >= 0, `docs/backends.md must contain the ${JSON.stringify(lead)} paragraph`);
  const body: string[] = [lines[anchor] ?? ""];
  for (let i = anchor + 1; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (line.trim() === "") break;
    body.push(line);
  }
  return body.join(" ");
}

/** One docs/backends.md section: from its `headingPrefix` heading line to the next `## `
 * heading (or end of file), with all whitespace runs collapsed to single spaces so a sentence
 * read across wrapped lines still matches one regex. Shared by the docs-backends pin tests.
 * `doc` is the file's text, so a caller reading it once for several sections pays one read. */
export function backendsSection(doc: string, headingPrefix: string): string {
  const lines = doc.split("\n");
  const start = lines.findIndex((l) => l.startsWith(headingPrefix));
  assert.ok(start >= 0, `docs/backends.md must contain a section heading ${JSON.stringify(headingPrefix)}`);
  const end = lines.findIndex((l, i) => i > start && l.startsWith("## "));
  return oneLine(lines.slice(start, end === -1 ? lines.length : end).join(" "));
}

/** The inline code spans (backtick fragments) of a docs/backends.md paragraph, in order. */
export function backendsCodeSpans(text: string): string[] {
  return [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? "");
}
