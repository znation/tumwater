/** Prompt-token telemetry fold for the failure digest: per-role and per-start-model medians of
 * the prompt tokens a run sent, the share of those sent before the first edit, and the share
 * served from cache. Split from failure-data.ts (which owns the rest of the collection) — the
 * two builders share one fold, keyed by role or by start model. */
import type { HarnessEvent } from "../events/events.js";
import { eventRole, runStartModel, runStartModelMap } from "../events/event-read.js";
import { sortByRoleAscending, getOrCreate } from "../collections.js";
import { nonNegativeNumber } from "../files/json-object.js";
import type { PromptModelStatRow, PromptStatRow } from "./failure-types.js";

/** Median of a non-empty numeric list (the mean of the two middles for an even count). */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}

/** Per-role prompt-token stats from the window's run_end events. Runs without a
 * `promptTokens` reading contribute nothing (and skip a role entirely), so the section only
 * appears once some run ran on a build that records the field. Both reads go through
 * nonNegativeNumber like every other event-log number: a torn or hand-edited line whose
 * `promptTokens` is `1e999` (JSON parses to Infinity) would otherwise land in the median and
 * the `preEditSum / promptSum` ratio as a non-finite value no report can render. */
export function promptStatsFor(runs: HarnessEvent[]): PromptStatRow[] {
  return sortByRoleAscending(
    [...foldPromptRuns(runs, (ev) => eventRole(ev)).entries()].map(([role, acc]) => ({
      role,
      runs: acc.prompts.length,
      medianPromptTokens: median(acc.prompts),
      preEditShare: acc.preEditSum / acc.promptSum,
      ...(acc.cacheReadSum > 0 ? { cacheReadShare: acc.cacheReadSum / acc.promptSum } : {}),
    })),
  );
}

/** Per-start-model prompt-token stats: the model twin of promptStatsFor. Keyed by each run's
 * run_start model; a run whose start is missing or named no model contributes nothing (it
 * lands in the role rows only). Sorted by median prompt tokens descending, model ascending. */
export function promptModelStatsFor(runs: HarnessEvent[], allEvents: HarnessEvent[]): PromptModelStatRow[] {
  const models = runStartModelMap(allEvents);
  const folded = foldPromptRuns(runs, (ev) => runStartModel(ev, models));
  return [...folded.entries()]
    .map(([model, acc]) => ({
      model,
      runs: acc.prompts.length,
      medianPromptTokens: median(acc.prompts),
      preEditShare: acc.preEditSum / acc.promptSum,
      ...(acc.cacheReadSum > 0 ? { cacheReadShare: acc.cacheReadSum / acc.promptSum } : {}),
    }))
    .sort((a, b) => b.medianPromptTokens - a.medianPromptTokens || a.model.localeCompare(b.model));
}

interface PromptAcc {
  prompts: number[];
  promptSum: number;
  preEditSum: number;
  cacheReadSum: number;
}

/** The shared prompt fold behind both prompt builders: `keyOf` maps a run_end to its grouping
 * key (role, or start model); a null/empty key skips the run. Guards are the same
 * nonNegativeNumber reads the role builder used. */
function foldPromptRuns(runs: HarnessEvent[], keyOf: (ev: HarnessEvent) => string | null): Map<string, PromptAcc> {
  const byKey = new Map<string, PromptAcc>();
  for (const ev of runs) {
    const prompt = nonNegativeNumber(ev.promptTokens, 0);
    // Per-run clamp like every other prompt/cache surface (the report fold, history and the
    // run_end event formatter): a torn or hand-edited line must not push a run's cache read or
    // pre-edit prefix past its own prompt total, so a role's share never renders above 100%.
    const preEdit = Math.min(nonNegativeNumber(ev.preEditPromptTokens, 0), prompt);
    const cacheRead = Math.min(nonNegativeNumber(ev.cacheReadTokens, 0), prompt);
    if (prompt === 0 && preEdit === 0 && cacheRead === 0) continue;
    const key = keyOf(ev);
    if (key === null || key === "") continue;
    const acc = getOrCreate(byKey, key, () => ({ prompts: [], promptSum: 0, preEditSum: 0, cacheReadSum: 0 }));
    if (prompt > 0) {
      acc.prompts.push(prompt);
      acc.promptSum += prompt;
    }
    acc.preEditSum += preEdit;
    acc.cacheReadSum += cacheRead;
  }
  for (const [key, acc] of byKey) {
    if (acc.promptSum <= 0) byKey.delete(key);
  }
  return byKey;
}
