/** Capture-directory loaders for the backend event fixtures (codex-events.ts,
 * opencode-events.ts): one home for the capture path resolution and the capture file reads, so
 * the two fixture files cannot drift apart (their copies' comments already had). */

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Absolute path of the `dirName` capture directory under test/fixtures/. The captures are
 * source assets tsc does not copy into dist, so resolve them from the test source tree: from
 * the compiled module (dist/test/fixtures) that is three levels up to the repo root, and from
 * the source module (test/fixtures) the existsSync probe fails and the local copy wins. Other
 * fixtures reach repo-root files (docs/, PLANS.md) the same upward way. */
function capturesDir(dirName: string): string {
  const fromDist = fileURLToPath(new URL(`../../../test/fixtures/${dirName}/`, import.meta.url));
  if (existsSync(fromDist)) return fromDist;
  return fileURLToPath(new URL(`./${dirName}/`, import.meta.url));
}

/** A loader returning the non-blank lines of one capture file in `dirName`, read verbatim. */
export function captureLines(dirName: string): (name: string) => string[] {
  const dir = capturesDir(dirName);
  return (name: string): string[] =>
    readFileSync(dir + name, "utf8").split(/\r?\n/).filter((l) => l.trim() !== "");
}

/** The verbatim text of one capture file `name` in `dirName` (no line filtering). */
export function readCaptureText(dirName: string, name: string): string {
  return readFileSync(capturesDir(dirName) + name, "utf8");
}
