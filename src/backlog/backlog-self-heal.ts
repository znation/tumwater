/** Self-heal for mechanically-stale `Refused …` notes: a refusal whose own text names a
 * `part N/M` prerequisite that has since landed is not the operator's judgment, so the
 * running team lifts it itself (PLANS.md 2026-12-02). Any other refusal — a product or
 * design objection, a too-large note, a Needs-review note — waits for a person. */
import { plannedPlanEntries, openBugEntries } from "./backlog.js";
import { refusalNote, mergedPrerequisiteRanges } from "./backlog-eligibility.js";
import { plannedPartKeys, prerequisitesMerged } from "./backlog-parts.js";
import { tryReleaseEntry } from "./backlog-release.js";
import { commitOperatorBacklogEdit } from "./backlog-commit.js";
import fs from "node:fs";
import path from "node:path";
import { stampedSubject } from "../run/commit-message.js";
import { writeTextAtomic } from "../files/files.js";

/** How often the running team re-scans for stale refusals. An opinionated default;
 * no config key. */
export const REFUSAL_HEAL_INTERVAL_MS = 5 * 60_000;

const PART_TOKEN_RE = /\bpart\s+\d+[a-z]?\/\d+\b/i;
const PREREQUISITE_RE = /\b(?:prerequisit|requires?|landed)\b/i;

/** The file a `kind` releases: its open section lives in PLANS.md / BUGS.md. */
const KIND_FILE: Record<"plan" | "bug", "PLANS.md" | "BUGS.md"> = { plan: "PLANS.md", bug: "BUGS.md" };

interface ReleasedEntry {
  file: "PLANS.md" | "BUGS.md";
  title: string;
}

function readFileSafe(root: string, file: string): string | null {
  try {
    return fs.readFileSync(path.join(root, file), "utf8");
  } catch {
    return null;
  }
}

/** Lift every `Refused …` note whose own text names a `part N/M` prerequisite that has since
 * landed — an entry whose note says `part 1/2 has not landed` and whose prerequisite is in
 * `## Done` (live or archived, never retired). A note holding a part token for an unrelated
 * reason, or naming no prerequisite, is left alone. Best-effort: returns what was already
 * released and never throws — a failure releases nothing further. */
export async function releaseStaleRefusals(
  root: string,
): Promise<ReleasedEntry[]> {
  const released: ReleasedEntry[] = [];
  const kinds: Array<"plan" | "bug"> = ["plan", "bug"];
  try {
    const planned = plannedPlanEntries(root);
    const bugs = openBugEntries(root);
    const plannedParts = plannedPartKeys(planned);
    for (const kind of kinds) {
      const entries = kind === "plan" ? planned : bugs;
      const file = KIND_FILE[kind];
      let changed = false;
      // Iterate from the end so a lift never shifts the position of an earlier entry.
      for (let i = entries.length - 1; i >= 0; i--) {
        const entry = entries[i]!;
        const note = refusalNote(entry.body);
        if (note === null) continue;
        if (!PART_TOKEN_RE.test(note) || !PREREQUISITE_RE.test(note)) continue;
        const refs = prerequisitesMerged(entry.title, plannedParts);
        if (refs.length === 0) continue;
        const merged = mergedPrerequisiteRanges(root, entry.title);
        if (merged.length !== refs.length) continue;
        const outcome = tryReleaseEntry(root, kind, i + 1, entry.title);
        if (outcome.status !== "released") continue;
        changed = true;
        released.push({ file, title: entry.title });
      }
      if (changed) {
        const content = readFileSafe(root, file);
        const ok = await commitOperatorBacklogEdit(root, file, stampedSubject("operator", "Release stale refusals")); // vocabulary-ok: the tumwater(operator): commit prefix is a machine string
        // A commit that cannot land (no git, or off the base branch) restores the file; the
        // lift must survive regardless — the caller only cares that the lift is written.
        if (!ok && content !== null && readFileSafe(root, file) !== content) {
          writeTextAtomic(path.join(root, file), content);
        }
      }
    }
  } catch {
    // Best-effort: a failure returns what was already released.
  }
  return released;
}
