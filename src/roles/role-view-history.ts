/** The role view's run-history fold — "what did this role recently do and cost?": the single
 * readEvents(root) call filtered once to the role's run_end events, then the outcome
 * projection keeps the newest valid 8 while the usage fold sums the whole window, so the two
 * per-role facts keep sharing one event-log read and cannot drift on what they cover. Split
 * out of role-view.ts so the collector stays a thin spread of named helpers. */

import type { RoleViewPayload } from "./role-view-types.js";
import { eventRole, eventTs, eventUsage, readEvents, runStartModel, runStartModelMap } from "../events/event-read.js";
import { runUsageText } from "../events/event-format-fragments.js";
import { finiteNumber } from "../files/json-object.js";
import { isNonEmptyString } from "../text/text.js";

/** The run-history fold — "what did this role recently do and cost?": the single
 * readEvents(root) call filtered once to this role's run_end events, then the outcome
 * projection keeps the newest valid 8 while the usage fold sums the whole window, so the two
 * per-role facts keep sharing one event-log read and cannot drift on what they cover. */
export function historyOf(
  root: string,
  role: string,
): {
  recentOutcomes: NonNullable<RoleViewPayload["recentOutcomes"]>;
  usage: NonNullable<RoleViewPayload["usage"]>;
} {
  // The role's recent run outcomes, read from the event log (readEvents) so the command
  // answers with the team stopped and never touches live state. readEvents returns the log's
  // newest events in file (chronological) order, so filtering to this role's run_end events
  // and taking the last 8 yields the newest 8, reversed to newest-first. Durations and
  // summaries ride along only when the event carried them (a torn or empty line drops them),
  // and an empty result is omitted so a never-run role carries no `recentOutcomes` at all.
  // One event-log read serves both per-role facts — the recent outcomes and the spend sum — so
  // the two cannot drift on what they cover: filtered to this role's run_end events once, then
  // the outcome projection keeps the newest valid 8 while the usage fold sums the whole window.
  const events = readEvents(root);
  const runModels = runStartModelMap(events);
  const runEnds = events.filter((ev) => ev.type === "run_end" && eventRole(ev) === role);
  // The event log is read without a shape filter, so a torn or hand-edited run_end line can
  // carry a foreign ts/durationMs or an empty result: the ts guard is the usable-instant test
  // eventTs holds for every event stamp — the usable-instant home, where absent, non-finite, or
  // finite past Date's ±8.64e15 ms range (like a hand edit's `1e16`) reads as no timestamp —
  // and durationMs through finiteNumber. A line whose ts carries no usable instant or result is
  // as unusable as an absent one: it contributes no outcome and no usage fold; a non-numeric
  // durationMs is dropped like a missing one.
  const recentOutcomes = runEnds
    .filter((ev) => {
      return eventTs(ev) !== null && isNonEmptyString(ev.result);
    })
    .slice(-8)
    .map((ev) => {
      // runUsageText includes a positive notionalCostUsd rendered as "<amount> est." (the
      // summary column's est. cost label), appended after any real cost.
      const usage = runUsageText(ev);
      const model = runStartModel(ev, runModels);
      return {
        ts: ev.ts,
        result: ev.result as string,
        ...(finiteNumber(ev.durationMs, null) !== null ? { durationMs: ev.durationMs as number } : {}),
        ...(isNonEmptyString(ev.summary) ? { summary: ev.summary } : {}),
        ...(usage !== "" ? { usage } : {}),
        ...(model !== null ? { model } : {}),
      };
    })
    .reverse();
  // The role's own spend over the same retained window, summed per-run_end through the shared
  // eventUsage guard (a torn or hand-edited run_end line contributes nothing: a non-numeric
  // field reads as 0, and a line without a usable ts is as unusable as an absent one, matching
  // recentOutcomes's drop rule so a torn run never silently spends). Omitted when the four
  // renderable sums (tokens, real cost, notional cost, prompt tokens) are all 0 — a share-only
  // sum (cache/pre-edit without a prompt total) is omitted too, since the Spend line renders
  // shares only under a prompt total — keeping a never-costly role's JSON unchanged (the
  // report's zero-means-absent convention).
  const usage = runEnds.reduce<{ tokens: number; costUsd: number; notionalCostUsd: number; promptTokens: number; cacheReadTokens: number; preEditPromptTokens: number }>(
    (acc, ev) => {
      if (eventTs(ev) === null) return acc;
      const u = eventUsage(ev);
      acc.tokens += u.tokens;
      acc.costUsd += u.costUsd;
      acc.notionalCostUsd += u.notionalCostUsd;
      acc.promptTokens += u.promptTokens;
      acc.cacheReadTokens += u.cacheReadTokens;
      acc.preEditPromptTokens += u.preEditPromptTokens;
      return acc;
    },
    { tokens: 0, costUsd: 0, notionalCostUsd: 0, promptTokens: 0, cacheReadTokens: 0, preEditPromptTokens: 0 },
  );
  return { recentOutcomes, usage };
}
