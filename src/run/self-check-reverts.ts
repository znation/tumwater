/** The ledger of stage self-check findings that reverted a run's whole change, so the filer can
 * tell a recurring finding from a one-off.
 *
 * Every stage self-check finding describes the run's own change (stageCheckFindings returns
 * nothing for a clean tree), so once the fix-up reverts that change, main does not carry what
 * the finding names. One revert is therefore no work for the bugfix role: on 2026-12-15 one
 * reverted run filed six BUGS.md entries the bugfix role could only refuse, because the "fix" was
 * deleting live code on main. A finding that reverts a second change is different: either the
 * check misreads such changes or roles keep attempting a change the check correctly refuses, and
 * both are bugfix work. The ledger records each reverted finding so the second revert can be
 * recognized. It is gitignored runtime state under .tumwater/state/ and degrades to "no data" on
 * a missing or malformed file: a lost record only delays a filing by one revert. */

import { readJsonFile, writeJsonAtomic } from "../files/json-files.js";
import { isJsonObject } from "../files/json-object.js";
import { selfCheckRevertsPath } from "../paths.js";
import { isTimestamp } from "../text/datetime.js";
import { squash } from "../text/text.js";

/** The most records the ledger keeps; the oldest are dropped first. Reverts are rare (four in
 * the 16 MB event log of 2026-12-15), so this bounds the file, not the useful history. */
export const SELF_CHECK_REVERTS_MAX = 200;

/** How long a record counts toward a recurrence. A finding that reverted a change a month ago
 * and once more today is two unrelated slips, not one standing problem. */
export const SELF_CHECK_REVERT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

/** One reverted finding: its match key, the role whose change it reverted, and when. */
interface RevertRecord {
  key: string;
  role: string;
  at: number;
}

/** An earlier revert on the same finding, as recordRevertedFindings reports it. */
interface PriorRevert {
  role: string;
  at: number;
}

/** A finding the ledger has seen revert an earlier change, with those earlier reverts (oldest
 * first). */
export interface RecurringFinding {
  finding: string;
  prior: PriorRevert[];
}

/** The key two findings match on: whitespace collapsed and `:<line>` / `:<line>:<col>` suffixes
 * dropped, since an unrelated edit above a named reference moves its line between runs while
 * the finding stays the same. */
export function revertKey(finding: string): string {
  return squash(finding, 300).replace(/:\d+(?::\d+)?\b/g, "");
}

function isRecord(value: unknown): value is RevertRecord {
  return isJsonObject(value) && typeof value.key === "string" && typeof value.role === "string" && isTimestamp(value.at);
}

/** Read the ledger, keeping only well-formed records. A missing, torn or wrong-shaped file reads
 * as an empty ledger. */
export function readRevertRecords(root: string): RevertRecord[] {
  const reverts = readJsonFile<{ reverts?: unknown }>(selfCheckRevertsPath(root))?.reverts;
  return Array.isArray(reverts) ? reverts.filter(isRecord) : [];
}

/** Record that `findings` reverted a change of `role`'s at `now`, and return the findings an
 * earlier revert inside the window already recorded, in input order, with those reverts. Reads,
 * modifies and writes the whole ledger atomically, keeping only in-window records and the newest
 * SELF_CHECK_REVERTS_MAX. Throws only when the write fails; the caller treats that as no
 * recurrence. */
export function recordRevertedFindings(
  root: string,
  role: string,
  findings: readonly string[],
  now: number = Date.now(),
): RecurringFinding[] {
  const kept = readRevertRecords(root).filter((r) => now - r.at < SELF_CHECK_REVERT_WINDOW_MS);
  const recurring: RecurringFinding[] = [];
  const seen = new Set<string>();
  const added: RevertRecord[] = [];
  for (const finding of findings) {
    const key = revertKey(finding);
    if (seen.has(key)) continue;
    seen.add(key);
    const prior = kept.filter((r) => r.key === key).map((r) => ({ role: r.role, at: r.at }));
    if (prior.length > 0) recurring.push({ finding, prior: prior.sort((a, b) => a.at - b.at) });
    added.push({ key, role, at: now });
  }
  writeJsonAtomic(selfCheckRevertsPath(root), {
    reverts: [...kept, ...added].slice(-SELF_CHECK_REVERTS_MAX),
  });
  return recurring;
}
