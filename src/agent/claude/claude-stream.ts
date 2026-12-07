/** The claude adapter's native-to-canonical stream translator (plans/agent-backends.md
 * "Canonical event stream"). Claude Code's `--output-format stream-json` vocabulary differs
 * from pi's in every dimension the readers care about: one content block per `assistant`
 * event (with the same `message.id` and its usage repeated on each), tool calls named `Bash`/
 * `Read`/`File`-style, `file_path` rather than `path`, cost only in the final `result`, and
 * errors carried as `is_error` + `api_error_status` + `terminal_reason` rather than as prose
 * in a message. Rather than teach ~fifteen readers a second dialect, every native line is
 * translated here into pi's vocabulary — the canonical stream — so `PiStreamParser`, the raw
 * log, the transcript, progress, and the GUI all stay unchanged.
 *
 * Pure translation: no spawn, no backend registration, no config. The factory keeps per-run
 * state (the pending split-block assistant message, the unmapped native types seen, whether a
 * `run_cost` arrived), so call it once per run. Unmapped native types are recorded once each
 * on the seam's optional `warnings()` — src/agent/agent-stream.ts forwards each as an
 * `agent_unknown_event` warning after the run. `cost_unknown` is recorded the same way when a
 * run produced no authoritative `run_cost`. */

import { joinParts } from "../../text/text.js";
import { secondsUntilUnixStamp } from "../../text/datetime.js";
import { canonicalUsageBlock, isJsonObject, nonNegativeNumber, objectOrEmpty, optionalString, parseJsonObject } from "../../files/json-object.js";
import type { BackendFailureKind } from "../../pi/pi-failure.js";
import type { TumwaterKind } from "../../pi/pi-stream-types.js";
import type { StreamTranslator } from "../agent-backend.js";
import { SERVER_TRANSIENT_STATUS, recordWarningOnce, replyDeltaLine, replyStartLine, transientProseKind } from "../backend-traits.js";

type Json = Record<string, unknown>;

/** The claude translator, narrowed to the concrete return type whose `warnings()` the seam
 * now also declares optional (part 3c consumes it). */
export interface ClaudeStreamTranslator extends StreamTranslator {
  /** Native event types this run did not map, plus `cost_unknown`, each once and in first-seen
   * order. Empty on a fully-mapped run. */
  warnings(): string[];
}

interface ClaudeTranslatorOptions {
  /** True when the run targets a third-party provider (Bedrock, Vertex, or Foundry — see
   * `claudeThirdPartyProvider`, src/agent/claude/claude-env.ts): the run bills as API even
   * when `apiKeySource` is absent or `"none"`. */
  thirdPartyProvider?: boolean;
}

/** claude's tool names → the canonical pi names the readers already know. Glob/Grep are kept
 * lower-cased; MultiEdit collapses onto edit (pi has one edit tool). Anything else is
 * lower-cased so a future tool still reads as a name rather than as `undefined`. */
const TOOL_NAMES: Record<string, string> = {
  Bash: "bash",
  Read: "read",
  Edit: "edit",
  MultiEdit: "edit",
  Write: "write",
  Glob: "glob",
  Grep: "grep",
};

/** claude's HTTP status classes that mean a permanent configuration error. */
const CONFIG_STATUS = new Set([400, 401, 403, 404]);

/** claude's usage block → pi's canonical usage block, with `cost.total` 0 because the run's
 * authoritative cost rides the final `run_cost` event (a split-block message repeats its usage
 * on every event, so summing per event would double-count — the fold takes it once). The
 * wire-field reads stay here; the block's assembly is the shared canonicalUsageBlock. */
function canonicalUsage(usage: Json | undefined): Json {
  return canonicalUsageBlock(
    nonNegativeNumber(usage?.input_tokens, 0),
    nonNegativeNumber(usage?.cache_read_input_tokens, 0),
    nonNegativeNumber(usage?.cache_creation_input_tokens, 0),
    nonNegativeNumber(usage?.output_tokens, 0),
    0,
  );
}

/** One claude content block → one pi content block, or undefined for a block pi has no
 * vocabulary for (dropped, like any other unmapped native shape). `tool_use` becomes pi's
 * `toolCall` with the canonical name and an `arguments` object carrying claude's `input` plus
 * a `path` alias of `file_path` — `describeToolCall` reads either. */
function canonicalBlock(block: Json): Json | undefined {
  switch (block.type) {
    case "text":
      return { type: "text", text: optionalString(block.text) ?? "" };
    case "thinking":
      return { type: "thinking", thinking: optionalString(block.thinking) ?? optionalString(block.text) ?? "" };
    case "tool_use": {
      const input = objectOrEmpty(block.input);
      const args: Json = { ...input };
      if (typeof input.file_path === "string") args.path = input.file_path;
      const name = optionalString(block.name) ?? "";
      // Own-property test, not a bare index: a tool name like `constructor`, `toString`, or
      // `__proto__` would otherwise inherit a function (or Object.prototype) from the table's
      // prototype chain and bypass the lower-cased fallback — JSON.stringify then drops the
      // canonical event's toolName or turns it into an empty object. The same guard claude-args
      // applies to EFFORT_BY_THINKING.
      return {
        type: "toolCall",
        id: optionalString(block.id) ?? "",
        name: Object.hasOwn(TOOL_NAMES, name) ? (TOOL_NAMES[name]) : name.toLowerCase(),
        arguments: args,
      };
    }
    default:
      return undefined;
  }
}

interface ClaudeErrorClassification {
  kind?: TumwaterKind;
  backendKind?: BackendFailureKind;
}

/** `terminal === "aborted_tools"` is deliberate: the harness killed the run, so no provider
 * classification applies — the chain stops there. `error_max_budget_usd`, as a terminal
 * reason or in the text, caps the budget. */
function terminalAndBudgetClassification(
  terminal: string | undefined,
  text: string,
): ClaudeErrorClassification | undefined {
  if (terminal === "aborted_tools") return {};
  if (terminal === "error_max_budget_usd") return { kind: "budgetCapped" };
  if (/error_max_budget_usd/i.test(text)) return { kind: "budgetCapped" };
  return undefined;
}

function statusClassification(status: number | undefined): ClaudeErrorClassification | undefined {
  if (status === 429) return { kind: "transientRateLimit" };
  if (status !== undefined && SERVER_TRANSIENT_STATUS.has(status)) return { kind: "transientBackend", backendKind: "server" };
  return undefined;
}

/** The context-overflow text wins over a configuration status: claude reports an oversized
 * prompt as HTTP 400 ("prompt is too long"), whose status alone would read as configError. */
function contextOverflowClassification(text: string): ClaudeErrorClassification | undefined {
  if (/prompt is too long/i.test(text)) return { kind: "contextExceeded" };
  return undefined;
}

function configStatusClassification(status: number | undefined): ClaudeErrorClassification | undefined {
  if (status !== undefined && CONFIG_STATUS.has(status)) return { kind: "configError" };
  return undefined;
}

function resumeMissingClassification(text: string): ClaudeErrorClassification | undefined {
  if (/No conversation found with session ID/i.test(text)) return { kind: "resumeMissing" };
  return undefined;
}

function configTextClassification(text: string): ClaudeErrorClassification | undefined {
  if (/Not logged in|issue with the selected model|does not support this model/i.test(text))
    return { kind: "configError" };
  return undefined;
}

function transientTextClassification(text: string): ClaudeErrorClassification | undefined {
  if (/\b429\b|rate limit/i.test(text)) return { kind: "transientRateLimit" };
  if (/overloaded|internal server error|bad gateway|service unavailable|gateway timeout|\b5\d\d\b/i.test(text))
    return { kind: "transientBackend", backendKind: "server" };
  const prose = transientProseKind(text);
  return prose;
}

/** Text fallbacks, for the statuses claude leaves null or omits. */
function httpStatusTextClassification(text: string): ClaudeErrorClassification | undefined {
  if (/\b(400|401|403|404)\b/i.test(text)) return { kind: "configError" };
  return undefined;
}

/** How a `result` event's error signals classify into the canonical `tumwaterKind` (and, for
 * a transient backend, its kind), trusted by `PiStreamParser` before its text regexes. Empty
 * when the result is not an error or carries no signal the vocabulary names — a SIGTERM
 * (`terminal_reason: "aborted_tools"`) is deliberate: the harness killed the run, so no
 * provider classification applies. `status` is `api_error_status`, which is null on the
 * not-logged-in result, so the text checks carry that case. */
function classifyResult(result: Json): ClaudeErrorClassification {
  const terminal = optionalString(result.terminal_reason);
  const text = joinParts([optionalString(result.result), optionalString(result.error)], " ");
  const status = nonNegativeNumber(result.api_error_status, undefined);
  return (
    terminalAndBudgetClassification(terminal, text) ??
    statusClassification(status) ??
    contextOverflowClassification(text) ??
    configStatusClassification(status) ??
    resumeMissingClassification(text) ??
    configTextClassification(text) ??
    transientTextClassification(text) ??
    httpStatusTextClassification(text) ??
    {}
  );
}

/** The content-bearing delta of a message's first block: its text or thinking, or a non-blank
 * stand-in when the block carries neither (a tool call, or a block with no text). */
function firstDelta(block: Json | undefined): string {
  const text = block?.type === "thinking" ? block.thinking : block?.text;
  return typeof text === "string" && text.trim() !== "" ? text : "(model answering)";
}

/** Build a fresh per-run claude translator. */
export function claudeTranslator(opts: ClaudeTranslatorOptions = {}): ClaudeStreamTranslator {
  /** The split-block assistant message being folded: claude emits one event per content
   * block, so a text+tool_use turn arrives as two events with the same `message.id` and the
   * full usage repeated on each. */
  let pending: { id: string; content: Json[]; usage: Json; stopReason?: string } | undefined;
  let anonymous = 0;
  let sawRunCost = false;
  /** True once the run produced real work (an assistant turn or a result) — the signal that a
   * missing `run_cost` is a gap rather than the quiet of an eventless stream. */
  let sawActivity = false;
  const seen = new Set<string>();
  const warnings = new Set<string>();
  /** The model id the run resolved to, from `system/init` or the latest assistant message; a
   * request's `message_start` carries it so the unanswered wait can name its target. */
  let resolvedModel: string | undefined;

  /** Emit the pending assistant message (if any) as ONE canonical `message_end`. Tool calls
   * open separately, the moment their `tool_use` block is folded (see `startToolCall`): claude
   * emits the assistant message before it runs the tool, and the `tool_result` only after, so
   * opening the call here at message close would expose it to the open-call trackers only when
   * the closing `user` event carries the result — never while the tool is actually running. */
  const flush = (): string[] => {
    const message = pending;
    if (!message) return [];
    pending = undefined;
    return [
      JSON.stringify({
        type: "message_end",
        message: {
          role: "assistant",
          content: message.content,
          usage: message.usage,
          ...(message.stopReason !== undefined ? { stopReason: message.stopReason } : {}),
        },
      }),
    ];
  };

  /** One canonical `tool_execution_start`, emitted as soon as a `tool_use` block is folded —
   * while claude is still running the tool, before the `tool_result` arrives. The open-call
   * trackers (runPi's stall warning, the dashboard flag) only see a call while it is open, so
   * this is what lets them judge a claude call by its duration instead of its silence. */
  const startToolCall = (block: Json): string =>
    JSON.stringify({
      type: "tool_execution_start",
      toolCallId: block.id,
      toolName: block.name,
      args: block.arguments,
    });

  const record = (kind: string): void => recordWarningOnce(seen, warnings, kind);

  const handleSystem = (event: Json): string[] => {
    const subtype = optionalString(event.subtype);
    if (subtype === "init") {
      const out: string[] = [];
      const cwd = optionalString(event.cwd);
      const id = optionalString(event.session_id);
      resolvedModel = optionalString(event.model) ?? resolvedModel;
      out.push(JSON.stringify({ type: "session", ...(cwd !== undefined ? { cwd } : {}), ...(id !== undefined ? { id } : {}) }));
      out.push(JSON.stringify({ type: "agent_start" }));
      // The run's first request goes out with the session's start.
      out.push(replyStartLine(resolvedModel));
      const billing = billingOf(optionalString(event.apiKeySource), opts.thirdPartyProvider === true);
      if (billing) out.push(JSON.stringify({ type: "billing", billing }));
      return out;
    }
    if (subtype === "api_retry") {
      const attempt = nonNegativeNumber(event.attempt, undefined);
      const maxAttempts = nonNegativeNumber(event.max_retries, undefined);
      const status = nonNegativeNumber(event.error_status, undefined);
      const error = optionalString(event.error) ?? "";
      const errorMessage = joinParts([status !== undefined ? `status ${status}` : "", error], ": ");
      return [
        JSON.stringify({
          type: "auto_retry_start",
          ...(attempt !== undefined ? { attempt } : {}),
          ...(maxAttempts !== undefined ? { maxAttempts } : {}),
          errorMessage: errorMessage || "api retry",
        }),
      ];
    }
    // A compact_boundary marker appears only after claude has rewritten the context, so the
    // pair is emitted completed: the parser marks the session compacted on the end's result
    // (never on a start alone), and claude's marker carries no summary payload of its own.
    if (subtype === "compact_boundary")
      return [
        JSON.stringify({ type: "compaction_start" }),
        JSON.stringify({ type: "compaction_end", result: {} }),
      ];
    // A thinking-token estimate during extended thinking: known, carries nothing canonical.
    if (subtype === "thinking_tokens") return [];
    record(`system:${subtype ?? "unknown"}`);
    return [];
  };

  const handleAssistant = (event: Json): string[] => {
    sawActivity = true;
    const message = objectOrEmpty(event.message);
    const id = optionalString(message.id) ?? `anon-${anonymous++}`;
    resolvedModel = optionalString(message.model) ?? resolvedModel;
    const blocks = Array.isArray(message.content) ? message.content : [];
    const content = blocks.flatMap((raw) => {
      const block = isJsonObject(raw) ? canonicalBlock(raw) : undefined;
      return block ? [block] : [];
    });
    // A new id flushes the open message; a continuing one flushes nothing. Either way the
    // fresh or open pending then folds this event's content, usage, and stop reason the
    // same way — that shared fold is why both branches live on one path.
    let out: string[] = [];
    if (pending?.id !== id) {
      out = flush();
      pending = { id, content: [], usage: canonicalUsage(isJsonObject(message.usage) ? message.usage : undefined) };
      // The first event of a new message is the model answering its request: the content-bearing
      // update that closes the unanswered wait (plans/model-check.md).
      out.push(replyDeltaLine(firstDelta(content[0])));
    }
    for (const block of content) {
      pending.content.push(block);
      if (block.type === "toolCall") out.push(startToolCall(block));
    }
    // Usage repeats on every event of the same message; the last read wins and is counted
    // once because the fold emits one message_end per id.
    pending.usage = canonicalUsage(isJsonObject(message.usage) ? message.usage : undefined);
    const stopReason = optionalString(message.stop_reason);
    if (stopReason !== undefined) pending.stopReason = stopReason;
    return out;
  };

  const handleUser = (event: Json): string[] => {
    const out = flush();
    const message = objectOrEmpty(event.message);
    const blocks = Array.isArray(message.content) ? message.content : [];
    let returnedResults = false;
    for (const raw of blocks) {
      if (!isJsonObject(raw) || raw.type !== "tool_result") continue;
      returnedResults = true;
      out.push(
        JSON.stringify({
          type: "tool_execution_end",
          toolCallId: optionalString(raw.tool_use_id) ?? "",
          isError: raw.is_error === true,
        }),
      );
    }
    // claude hands its tool results back here and sends the next request from this point, so the
    // unanswered wait opens here, not while the tool runs.
    if (returnedResults) out.push(replyStartLine(resolvedModel));
    return out;
  };

  const handleRateLimitEvent = (event: Json): string[] => {
    const info = objectOrEmpty(event.rate_limit_info);
    const rateLimitType = optionalString(info.rateLimitType);
    const status = optionalString(info.status);
    return [
      JSON.stringify(claudeRateLimitReading(info, rateLimitType, status)),
      ...claudeRateLimitWindowReadings(info, rateLimitType),
    ];
  };

  const handleResult = (event: Json): string[] => {
    sawActivity = true;
    const out = flush();
    // The assistant events' usage is the message-start snapshot, so the result's total
    // is the run's real output-token count (thinking included).
    const outputTokens = nonNegativeNumber(objectOrEmpty(event.usage).output_tokens, undefined);
    if (outputTokens !== undefined) out.push(JSON.stringify({ type: "run_usage", outputTokens }));
    const total = nonNegativeNumber(event.total_cost_usd, undefined);
    if (total !== undefined) {
      sawRunCost = true;
      out.push(JSON.stringify({ type: "run_cost", total }));
    } else {
      warnings.add("cost_unknown");
    }
    if (event.is_error === true) {
      const { kind, backendKind } = classifyResult(event);
      const message: Json = {
        role: "assistant",
        content: [],
        stopReason: "error",
      };
      const errorMessage = optionalString(event.result) ?? optionalString(event.error);
      if (errorMessage !== undefined) message.errorMessage = errorMessage;
      // tumwaterKind/backendKind ride the canonical EVENT (not its message): the parser
      // reads event.tumwaterKind and trusts it before its text regexes.
      out.push(
        JSON.stringify({
          type: "message_end",
          message,
          ...(kind !== undefined ? { tumwaterKind: kind } : {}),
          ...(backendKind !== undefined ? { backendKind } : {}),
        }),
      );
    }
    return out;
  };

  const translate = (line: string): string[] => {
    const parsed = parseJsonObject(line);
    if (!parsed) return []; // Non-JSON noise on stdout; ignore, as pi's parser does.
    const event = parsed as Json;
    const type = optionalString(event.type);
    switch (type) {
      case "system": return handleSystem(event);
      case "assistant": return handleAssistant(event);
      case "user": return handleUser(event);
      case "rate_limit_event": return handleRateLimitEvent(event);
      case "result": return handleResult(event);
      case "tool_progress":
        // A 30 s heartbeat of a running tool call: known, and the open call already tracks
        // liveness.
        return [];
      default:
        record(type ?? "unknown");
        return [];
    }
  };

  return {
    translate,
    finalize(): string[] {
      // The stream ended (a completed run's result already flushed, a killed one did not):
      // emit whatever assistant message is still pending so the last turn is not lost.
      return flush();
    },
    warnings(): string[] {
      // A claude run's authoritative cost is the result's total_cost_usd; a stream that did
      // real work yet never produced that total has no trustworthy cost. Recorded lazily so a
      // killed run's translator still reports it.
      if (!sawRunCost && sawActivity) warnings.add("cost_unknown");
      return [...warnings];
    },
  };
}

/** One reading per sibling `unifiedWindows` window other than the binding window. */
function claudeRateLimitWindowReadings(info: Json, rateLimitType: string | undefined): string[] {
  // claude 2.1.295 reports every window's utilization and reset under `unifiedWindows`,
  // keyed by window type, and only the binding window's status at the top level.
  const windows: string[] = [];
  for (const [type, raw] of Object.entries(objectOrEmpty(info.unifiedWindows))) {
    if (type === rateLimitType || !isJsonObject(raw)) continue;
    const reading: Json = { type: "rate_limit", rateLimitType: type };
    const windowResets = nonNegativeNumber(raw.resetsAt, undefined);
    if (windowResets !== undefined) reading.resetsAt = windowResets;
    const windowUtil = nonNegativeNumber(raw.utilization, undefined);
    if (windowUtil !== undefined) reading.utilization = windowUtil;
    windows.push(JSON.stringify(reading));
  }
  return windows;
}

/** The binding window's own `unifiedWindows` record, if a rate-limit type was named. */
function claudeRateLimitOwnWindow(info: Json, rateLimitType: string | undefined): Json | undefined {
  return rateLimitType === undefined ? undefined : objectOrEmpty(objectOrEmpty(info.unifiedWindows)[rateLimitType]);
}

/** The binding window's reset time: the top-level `resetsAt` falling back to its own record. */
function claudeRateLimitResetsAt(info: Json, own: Json | undefined): number | undefined {
  return nonNegativeNumber(info.resetsAt, undefined) ?? nonNegativeNumber(own?.resetsAt, undefined);
}

/** The binding window's utilization: the top-level `utilization` falling back to its own record. */
function claudeRateLimitUtilization(info: Json, own: Json | undefined): number | undefined {
  return nonNegativeNumber(info.utilization, undefined) ?? nonNegativeNumber(own?.utilization, undefined);
}

/** The binding window's canonical reading: its optional fields, plus a rejected window's
 * retry-after. */
function claudeRateLimitReading(info: Json, rateLimitType: string | undefined, status: string | undefined): Json {
  const own = claudeRateLimitOwnWindow(info, rateLimitType);
  const resetsAt = claudeRateLimitResetsAt(info, own);
  const out: Json = { type: "rate_limit" };
  if (rateLimitType !== undefined) out.rateLimitType = rateLimitType;
  if (status !== undefined) out.status = status;
  if (resetsAt !== undefined) out.resetsAt = resetsAt;
  const utilization = claudeRateLimitUtilization(info, own);
  if (utilization !== undefined) out.utilization = utilization;
  const overageStatus = optionalString(info.overageStatus);
  if (overageStatus !== undefined) out.overageStatus = overageStatus;
  if (info.isUsingOverage === true) out.isUsingOverage = true;
  if (status === "rejected" && resetsAt !== undefined) {
    // resetsAt is a unix-seconds stamp; secondsUntilUnixStamp folds it to whole seconds.
    out.retryAfterSeconds = secondsUntilUnixStamp(resetsAt, Date.now());
  }
  return out;
}

/** The run's billing, from `system/init.apiKeySource`: claude.ai OAuth reports `"none"`, an
 * environment key reports `ANTHROPIC_API_KEY`, a helper reports `apiKeyHelper`. A
 * third-party provider overrides both — it is API billing even when the init omitted a
 * source. Undefined when the init named no source and no third-party flag applied. */
function billingOf(apiKeySource: string | undefined, thirdPartyProvider: boolean): "subscription" | "api" | undefined {
  if (thirdPartyProvider) return "api";
  if (apiKeySource === undefined || apiKeySource === "") return undefined;
  return apiKeySource === "none" ? "subscription" : "api";
}
