import fs from "node:fs";
import path from "node:path";

/** Every `.ts` and `.tsx` file under `dir`, recursively, as joined paths: the one tree walk the
 * source-scanning tests (exports, comment-width, plan-citations, plans-citations) share, so they
 * all scan the same file set. Only regular files are kept; directories are descended into. */
export function tsFilesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...tsFilesUnder(full));
    else if (entry.isFile() && (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx"))) out.push(full);
  }
  return out;
}
