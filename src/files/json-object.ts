/** True when `value` is a plain JSON object — not null, not an array, not a scalar. The one
 * definition of "a JSON object at this position" for every consumer that parses untrusted
 * JSON (the state/marker/info files, the harness event log, pi's stdout log lines, an HTTP
 * request body, tumwater.json's sections, a model's cost map, the qa coverage ledger), so the
 * three-part check cannot be spelled out slightly differently — or forgotten — at one site
 * while the others reject the same torn/foreign value. Narrows to an indexable object, which
 * also removes the `as Record<string, unknown>` cast each caller used to add after the check.
 *
 * JSON.parse("null") succeeds and yields null, and an array is an object in JS: both pass a
 * bare `typeof x === "object"` and then throw or misread when indexed, so the null and array
 * clauses are part of the definition, not extras. */
export function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Read an untrusted JSON field that should be a string list, returning its string entries
 * when it is an array and [] otherwise — the one home of the "an event/record field is the
 * list or it is nothing" read every formatter applies (event-format-review.ts's review_rejected
 * reasons, event-format-check-wait.ts's dep_install packages, event-format-config.ts's
 * config_changed keys; src/failure/failure-state-change.ts's
 * config_changed keys; failure-time-spend.ts's review-rejection reasons; team-state.ts's
 * paused-roles list). A torn or hand-edited line
 * never throws and never renders a placeholder: the field reads as absent, and the caller's
 * empty-list branch fires. Foreign entries inside an array are dropped for the same reason —
 * letting them through made `join` render "[object Object]" and handed
 * truncateExample's `.trim()` an object (a TypeError) — so every returned element is a
 * string. */
export function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/** Read an untrusted JSON field that should be a number, returning `fallback` when it is
 * absent, not a number, or not finite (NaN/±Infinity poison arithmetic and comparisons: a
 * NaN costUsd makes every budget-cap comparison false, so the cap never trips) — the one
 * home of the "the field is the number or it is nothing" read. The call sites, by the
 * fallback each passes: event-read.ts's eventRun (run → 0), eventUsage (tokens, costUsd,
 * notionalCostUsd → 0), eventTs (ts → null — the usable-instant home the run pairing, the
 * span's end guard, and the role view's history fold read through), and runStartMap (ts →
 * 0, on starts eventTs already passed); roles/role-view-history.ts's historyOf (durationMs
 * → null); event-format-fragments.ts's elapsed (ms → null), gigabytes (v → 0), minutes (ms
 * → 0), waitedSpan (waitedMs → 0), untilClockSuffix (until → null) and windowResetPhrase
 * (resetsAt → null); event-format-run.ts's permit_reserve (reserve → 0), runPromptSuffix
 * (promptTokens, cacheReadTokens, preEditPromptTokens → 0) and runCompactionSuffix
 * (compactions, checkpointCompactions → 0); event-format-image-restart.ts's restartMessage
 * (abortedRuns → 0); event-format-budget.ts's opencodeBillingEventMessage (costUsd → 0);
 * event-format-check-wait.ts's checkWaitEventMessage (limit → null); event-format-merge.ts's
 * mainCheckMessage (covered → null); phrases.ts's commitsBehindPhrase (aheadCommits → 0) and
 * budgetPhrase (spentUsd, capUsd → 0); build/build-info.ts's readBuildInfo (builtAt → 0);
 * team/team-orchestrator-info.ts's isFiniteNumber (v → undefined);
 * agent/codex/codex-catalog.ts's parseModelEntry (context_window,
 * effective_context_window_percent → Number.NaN); agent/subscription-account.ts's readWindow
 * and windowFromRun (utilization → undefined); doctor/doctor-backlog.ts's mergeWaitPhrase
 * (queuedMs → 0); doctor/doctor-contention-checks.ts's sumWaits, providerWaitContention and
 * checkWaitContention (waitedMs → 0); doctor/doctor-project-checks.ts's diskReclaimPhrase
 * (freedGB → 0) and durationPhrase (durationMs → 0); model-check/model-check.ts's
 * parseModelCheckEntry (retryMs, failures → 0); report/report-usage-fold.ts's folds (costUsd,
 * notionalCostUsd, durationMs, waitedMs, queuedMs and each per-backend notional amount → 0);
 * dateStamp in text/datetime.ts (the stamp counterpart, which floors through this file's
 * nonNegativeNumber before its range test); this file's own nonNegativeNumber (whose call
 * sites are enumerated below); and test/test-runner.ts's orderByDuration cost (→ Infinity,
 * the "no recorded duration" marker) and affectedTestFiles's costMs (→ UNTIMED_TEST_FILE_MS,
 * the 5 s estimate for a file the durations ledger has never timed). */
export function finiteNumber<T>(value: unknown, fallback: T): number | T {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Read an untrusted JSON field or wire number that must be non-negative, returning `fallback`
 * when it is absent, not a number, not finite, or negative — finiteness plus the >= 0 floor,
 * the shared base of every "a count or amount is unusable, read the fallback" site. A negative
 * amount is as poisonous as NaN: it runs a spend total backwards and makes every `>= cap`
 * comparison false, so the daily budget's safety valve would never trip. The call sites, by
 * the fallback each passes: budget/budget.ts's spendNumber (dayCostUsd/usd → 0),
 * runner/runner-state-load.ts's healNumber (every numeric RunnerState field → 0) and
 * healPairCosts (each per-pair spend entry drops when negative or non-finite),
 * run/run-usage.ts's counter (each persisted usage count → 0), pi/pi-stream.ts's usageNumber
 * (one wire usage number → 0), ui/progress-data.ts's message_end read (totalTokens → the
 * previous context, output and its peak floor → 0), failure-time-spend.ts's runDurationMs (an
 * event's durationMs → null, the "no own duration" marker) and its merge_blocked_deadline
 * example (the deadline-killed check's timeoutMs → 0, so a torn deadline prices as 0s, never
 * NaN); event-read.ts's eventUsage (promptTokens, cacheReadTokens, preEditPromptTokens → 0),
 * wrapped by the same file's clampedPromptUsage, whose clamped-share readers reach the three
 * only through these reads; report/report-usage-fold.ts's folds (compactions and
 * checkpointCompactions → 0); history/history-data.ts's runRowFromEnd (peakContextTokens,
 * compactions, checkpointCompactions → 0) and history/run-detail-data.ts's runCompactionFields
 * and runPeakContextOf (the same fields → 0); text/phrases.ts's restartHoldStagePhrase (a
 * drain's run count → null);
 * git/slots-state.ts's isSlotLease (pid → null) and merge/merge-slot.ts's isMergeChange
 * (stageSince → null); merge/merge-queue.ts's isMergeEntry (run, enqueuedAt, revisionRound,
 * notBefore, retryCount → null) and its isPriorReview (the counts entries → null);
 * pi-extension/context-budget.ts's contextNote (usedTokens, usedWindow → null),
 * pi-extension/context-window.ts's declaredWindow (window → null) and
 * pi-extension/context-shake.ts's percentOf (tokens, contextWindow → null) and
 * replacementFor (a read's offset → 1); dateStamp in text/datetime.ts (the stamp
 * counterpart — leases' `since`, slots' `pinnedAt`/`lastReleasedAt`, worktree-use's
 * `lastUsedAt`/`reclaimedAt`, the pause markers' `until`, and RunnerState's stamps — which
 * floors through this function before its range test); the backend translators —
 * agent/claude/claude-stream.ts's canonicalUsage (each wire usage number → 0) and its
 * result/retry/rate-limit reads (api_error_status, attempt, maxAttempts, error_status,
 * resetsAt, utilization, output_tokens, total_cost_usd → undefined),
 * agent/codex/codex-stream.ts's readTurnFailedFields (status → undefined),
 * rateLimitReading (the rate-limit minutes and resets_at → undefined) and codexTranslator
 * (usage input/cacheRead/cacheWrite/output → 0, exit_code → undefined),
 * agent/opencode/opencode-stream.ts's canonicalUsage (input, cache.read, cache.write,
 * output → 0), opencodeTranslator (a part's cost → 0) and opencodeExportLines (cost →
 * undefined, its token and cache counts → 0); and agent/codex/codex-rollout.ts's finite
 * (each wire number → undefined). */
export function nonNegativeNumber<T>(value: unknown, fallback: T): number | T {
  const n = finiteNumber(value, fallback);
  return typeof n === "number" && n >= 0 ? n : fallback;
}

/** `value` when it is a string, `undefined` otherwise — the one home of the "this field is
 * the wire string or it is no data" read the claude translator (claude-stream.ts's block
 * text/thinking/name/id, terminal_reason, api-key source, message id/stop_reason,
 * tool_use_id, api error strings and event type) and the codex rollout reader (codex-rollout.ts's
 * event/payload type, turn_id, model, plan_type and rate_limit_reached_type) apply. Those two
 * backends each spelled it out as their own local `str`; one shared helper keeps the"status is
 * null/absent reads as no signal" policy from drifting, the same way stringList and
 * nonNegativeNumber own their field reads. */
export function optionalString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** Parse `text` as JSON and require the result to be a plain object, returning null when
 * either half fails — the one home of the "read one JSON value or read it as no data" policy
 * every line-oriented parser here applies (parseEventLine on the harness event log,
 * parsePiEventLine on pi's log lines, PiStreamParser.feedLine on pi's stdout). A torn or
 * partial line, a non-JSON fragment, or a valid-JSON scalar/`null`/array is never a thrower
 * and never a truthy stand-in for data: it reads as nothing, exactly as isJsonObject's
 * definition above requires. Callers that need the parse ERROR (not just its absence) keep
 * their own try/catch, like config-write.ts. */
export function parseJsonObject(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return isJsonObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** `value` when it is a JSON object (isJsonObject), `{}` otherwise — the one home of the
 * "this section is the object or it is nothing" read, so a torn, hand-edited, or foreign value
 * at a nested position reads as an empty section instead of being indexed. */
export function objectOrEmpty(value: unknown): Record<string, unknown> {
  return isJsonObject(value) ? value : {};
}

/** The entries of `value` that pass `guard`, as a fresh record; `{}` when `value` is not a JSON
 * object. The one home of "keep the well-formed entries of an untrusted map, drop the foreign
 * ones" (the opencode-catalog cache, the per-pair daily spend map). Built with
 * `Object.fromEntries`, so a `__proto__` key stays an own property. */
export function validEntries<T>(value: unknown, guard: (entry: unknown) => entry is T): Record<string, T> {
  if (!isJsonObject(value)) return {};
  return Object.fromEntries(Object.entries(value).filter((kv): kv is [string, T] => guard(kv[1])));
}

/** Store one own property on `obj` under `key`. A plain `obj[key] = value` loses a key of
 * `__proto__`: the assignment hits Object.prototype's setter and rewrites the map's prototype
 * instead of adding an own entry, so the value vanishes from every reader and from the
 * persisted JSON. Handling untrusted keys, or a model/flow name crossing an external boundary,
 * means that case is real, so every site that stores under such a key defines the own property
 * instead — the one home of the `enumerable/writable/configurable: true` descriptor, so the
 * three flags cannot drift between sites. A named wrapper (`setWindow` on the account's
 * windows) keeps its domain meaning across its call sites; callers keep `setOwn` where the
 * key/value are generic, as the qa coverage ledger and budget.ts's per-pair spend do. */
export function setOwn<V>(obj: Record<string, V>, key: string, value: V): void {
  Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
}

/** Assemble a stream translator's canonical usage block from the four already-validated non-
 * negative counts and the USD cost — the one home of the shape both the claude and opencode
 * translators (agent/claude/claude-stream.ts, agent/opencode/opencode-stream.ts) build, so the
 * `totalTokens` sum and the `cost.total` envelope cannot drift between backends. The wire-
 * specific field-name reads stay in each translator; this owns only the identical assembly. */
export function canonicalUsageBlock(
  input: number,
  cacheRead: number,
  cacheWrite: number,
  output: number,
  costTotal: number,
): Record<string, unknown> {
  return {
    input,
    cacheRead,
    cacheWrite,
    output,
    totalTokens: input + cacheRead + cacheWrite + output,
    cost: { total: costTotal },
  };
}
