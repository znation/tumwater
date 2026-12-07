import fs from "node:fs";
import path from "node:path";
import { salvageDir, salvagePendingDir } from "../../src/paths.js";

// Shared seeding for the salvage test files: the CLI list/apply/drop tests
// (test/cli-salvage.test.ts), the follow-view tests (test/cli-salvage-follow.test.ts), and the
// GUI salvage endpoint tests (test/gui-salvage.test.ts) all seed the same dir layout — kept
// patches under `.tumwater/salvage/` plus a `pending/<role>/x.patch` and a `notes.txt` that must
// both stay out of every list. The three files kept verbatim copies of that layout; this fixture
// is the one place it is written.

/** The classic two-patch bodies: a parseable one-file diff and a plain-text note. */
export const OLDER_TEXT = "--- a/f\n+++ b/f\n@@ -1 +1 @@\n-old\n+new\n";
export const NEWER_TEXT = "newer patch body\n";

/** Seed a repo's salvage dir with the given kept patches (name and age in ms, body defaulted to
 * `body of <name>`) plus a `pending/feature/x.patch` and a `notes.txt` that must both stay out
 * of the list. Returns a name → full-path map so callers can assert on file bytes. */
export function seedSalvage(repo: string, patches: { name: string; ageMs: number; text?: string }[]): Record<string, string> {
  fs.mkdirSync(salvageDir(repo), { recursive: true });
  fs.mkdirSync(salvagePendingDir(repo, "feature"), { recursive: true });
  fs.writeFileSync(path.join(salvagePendingDir(repo, "feature"), "x.patch"), "pending work");
  fs.writeFileSync(path.join(salvageDir(repo), "notes.txt"), "not a patch");
  const now = Date.now();
  const written: Record<string, string> = {};
  for (const { name, ageMs, text } of patches) {
    const file = path.join(salvageDir(repo), name);
    fs.writeFileSync(file, text ?? `body of ${name}\n`);
    fs.utimesSync(file, new Date(now - ageMs), new Date(now - ageMs));
    written[name] = file;
  }
  return written;
}

/** The standard two-patch pair the older-first ordering tests seed: `a.patch` three hours old
 * holding OLDER_TEXT (a parseable diff), `b.patch` 30 seconds old holding NEWER_TEXT. Returns
 * the two kept patch paths keyed by the tests' `older`/`newer` names. */
export function seedSalvagePair(repo: string): { older: string; newer: string } {
  const files = seedSalvage(repo, [
    { name: "a.patch", ageMs: 3 * 3600_000, text: OLDER_TEXT },
    { name: "b.patch", ageMs: 30_000, text: NEWER_TEXT },
  ]);
  return { older: files["a.patch"]!, newer: files["b.patch"]! };
}
