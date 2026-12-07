/** The codex adapter's native-to-canonical stream translator (plans/codex-backend.md "The
 * stream translator and the rollout read that completes it"). `codex exec --json` emits one
 * JSON object per line whose vocabulary is nothing like pi's: `thread.started`, then item
 * start/completed events (`agent_message`, `command_execution`, `file_change`, `error`), and
 * finally `turn.completed` or `turn.failed`. Rather than teach ~fifteen readers a third
 * dialect, every native line is translated here into pi's vocabulary — the canonical stream —
 * so `PiStreamParser`, the raw log, the transcript, progress, and the GUI all stay unchanged.
 *
 * Pure translation: no spawn, no backend registration, no config. The factory keeps per-run
 * state (the open tool calls, the turn's usage fallback, the unmapped native types seen), so
 * call it once per run. Unmapped native types, the distinct text of `error` items, and a
 * command abandoned at the end of its turn are recorded once each on the seam's optional
 * `warnings()` — src/agent/agent-stream.ts forwards each as an `agent_unknown_event` warning
 * after the run. `sessionId()` reports the thread id once `thread.started` has named it.
 */

import { nonNegativeNumber, objectOrEmpty, parseJsonObject } from "../../files/json-object.js";
import { boundText, outputLimits } from "../../pi-extension/bounded-output.js";
import { secondsUntilUnixStamp } from "../../text/datetime.js";
import type { BackendFailureKind } from "../../pi/pi-failure.js";
import type { TumwaterKind } from "../../pi/pi-stream-types.js";
import type { StreamTranslator } from "../agent-backend.js";
import { SERVER_TRANSIENT_STATUS, QUOTA_LIMIT_TEXT, recordWarningOnce, replyDeltaLine, replyStartLine } from "../backend-traits.js";

type Json = Record<string, unknown>;

/** The codex translator, narrowed to the concrete return type whose extra methods part 7/9's
 * adapter reads. */
export interface CodexStreamTranslator extends StreamTranslator {
  warnings(): string[];
  /** The thread id once `thread.started` has named it, else undefined. */
  sessionId(): string | undefined;
  /** The stream's own `turn.completed.usage` figure, kept as a fallback when the rollout
   * cannot be read (plans/codex-backend.md finding 4: the stream's usage counts the whole
   * thread, so the rollout's per-turn figure replaces it when available). */
  turnCompletedUsage(): { input: number; cacheRead: number; cacheWrite: number; output: number } | undefined;
  /** Flag this run's usage as partial (the rollout read found nothing) so `warnings()`
   * reports `codex_usage_partial`. Part 7/9's afterRun calls it. */
  flagUsagePartial(): void;
  /** Flag that codex switched models behind the harness's back (finding 24: it can swap the
   * model on a usage limit), so `warnings()` reports `codex_model_switched {requested, ran}`.
   * Part 7/9's afterRun calls it once per switch. */
  flagModelSwitched(requested: string, ran: string): void;
  finalize(): string[];
}

/** How codex wraps every shell command — the prefix to strip (with its quoting) so the
 * canonical `bash` call carries the model's own command, which suite-rerun detection matches. */
const SHELL_WRAPPER = /^\/(?:bin\/)?(?:zsh|bash) -lc '(.*)'$/s;

/** A top-level `error` line that is Codex's own WebSocket/HTTPS reconnect ("Reconnecting...
 * n/m (reason)") — canonical `auto_retry_start`. */
const RECONNECT = /^Reconnecting\.\.\. (\d+)\/(\d+) /;

/** The item types dropped silently, with no canonical event and no `warnings()` entry
 * (design §5's `item.*` row): `todo_list` and `web_search`. */
const DROPPED_ITEM_TYPES = new Set(["todo_list", "web_search"]);

/** Strip codex's `/bin/zsh -lc '<cmd>'` (or `bash -lc`) wrapper and its quoting, returning
 * the model's own command — the argument suite-rerun detection matches. Passes a command the
 * capture did not wrap through unchanged. */
function innerCommand(command: string): string {
  const m = SHELL_WRAPPER.exec(command);
  return m ? m[1]! : command;
}

/** The canonical window type name for a window-minutes value (shared with the rollout reader
 * in codex-rollout.ts): Codex's 300-minute window reads as `five_hour`, its 10080-minute as
 * `seven_day`, so a reserve reads the same on claude and codex (decision 7). */
export function windowTypeName(windowMinutes: number): string {
  if (windowMinutes === 300) return "five_hour";
  if (windowMinutes === 10080) return "seven_day";
  return `${windowMinutes}_minute`;
}

/** One codex `error` item's distinct message → a run warning; repeated identical messages are
 * warned once (finding 11). */

/** The four fields `classifyTurnFailed` reads from a `turn.failed` inner JSON, each named by
 * source: `error.code`, `error.type`, `error.message` (falling back to `parsed.message`), and
 * `parsed.status`. */
interface TurnFailedFields {
  code: string | undefined;
  errType: string | undefined;
  message: string | undefined;
  status: number | undefined;
}

/** The classification `classifyTurnFailed` returns: the canonical `tumwaterKind`, the
 * `backendKind` for a transient backend, the inner error `message`, and (for the transient
 * rate-limit arm) the rejected rate-limit reading. */
interface TurnFailedClass {
  kind?: TumwaterKind;
  backendKind?: BackendFailureKind;
  errorMessage?: string;
  rateLimit?: Json;
}

/** Read the `turn.failed` inner JSON's four deciding fields. The inner `message` is a JSON
 * string carrying `status` and `error.type` / `error.code` (finding 11). */
function readTurnFailedFields(parsed: Json): TurnFailedFields {
  const error = objectOrEmpty(parsed.error);
  return {
    code: typeof error.code === "string" ? error.code : undefined,
    errType: typeof error.type === "string" ? error.type : undefined,
    message: typeof error.message === "string" ? error.message : typeof parsed.message === "string" ? parsed.message : undefined,
    status: nonNegativeNumber(parsed.status, undefined),
  };
}

/** Owns the context-window arm: a `context_window_exceeded` code, or a 400 whose message names
 * the context window, classifies as `contextExceeded`. */
function isContextExceeded({ code, errType, message, status }: TurnFailedFields): boolean {
  // The context-window signal is tested BEFORE the generic 400 `invalid_request_error`
  // branch (as claude's classifyResult tests "prompt is too long" before CONFIG_STATUS): a
  // `context_window_exceeded` code, or a 400 whose message names the context window, is
  // `contextExceeded`, never `configError`.
  const namesContextWindow = (t: string | undefined): boolean =>
    t !== undefined &&
    /context window|context length|too long|exceeds? (the )?(model'?s )?context|prompt is too long/i.test(t);
  return code === "context_window_exceeded" || (status === 400 && errType === "invalid_request_error" && namesContextWindow(message));
}

/** Owns the transient rate-limit arm: a `usage_limit_reached` / `rate_limit_exceeded` code, a
 * 429, or a plain-text quota refusal returns the rejected reading naming the used-up window,
 * else undefined. The plain-text arm covers a Codex subscription wall whose `turn.failed`
 * message is prose with no inner JSON (no `code`, no `status`) — the 2026-11-09 incident where
 * `You've hit your usage limit` matched none of the structured arms and cascaded into hundreds
 * of fake product bugs. */
function rateLimitReading(parsed: Json, { code, status, message }: TurnFailedFields): Json | undefined {
  if (code === "usage_limit_reached" || code === "rate_limit_exceeded" || status === 429 || QUOTA_LIMIT_TEXT.test(message ?? "")) {
    // Which window the account hit, from the error's own `rate_limit_reached_type` (else the
    // five-hour window, the one Plus exhausts first). The rejected reading's wait comes from
    // `resets_at`.
    const minutes = nonNegativeNumber(parsed.rate_limit_reached_type as number, undefined);
    const named = typeof parsed.rate_limit_reached_type === "string" ? parsed.rate_limit_reached_type : undefined;
    const resetsAt = nonNegativeNumber(parsed.resets_at, undefined);
    return {
      type: "rate_limit",
      rateLimitType: typeof named === "string" && /_minute$|_hour$|_day$/.test(named)
        ? named
        : windowTypeName(minutes ?? 300),
      status: "rejected",
      utilization: 1,
      // secondsUntilUnixStamp folds the unix-seconds resets stamp to epoch-ms, clamped at 0.
      ...(resetsAt === undefined
        ? {}
        : { resetsAt, retryAfterSeconds: secondsUntilUnixStamp(resetsAt, Date.now()) }),
    };
  }
  return undefined;
}

/** Owns the used-up-account arm: `usage_not_included` is a permanent config error, never a
 * transient retry. */
function isUsageNotIncluded({ code }: TurnFailedFields): boolean {
  return code === "usage_not_included";
}

/** Owns the server-status arm: any `SERVER_TRANSIENT_STATUS` is a transient backend. */
function isTransientServer({ status }: TurnFailedFields): boolean {
  return status !== undefined && SERVER_TRANSIENT_STATUS.has(status);
}

/** Owns the permanent-login arms: a reused/invalidated refresh token, a 401, and a 400
 * `invalid_request_error` are permanent config errors. */
function isPermanentLogin({ message, status, errType }: TurnFailedFields): boolean {
  // A refresh-token failure and an absent/invalid login are permanent config errors, which
  // the doctor names with the login command (design §5).
  if (/refresh_token_reused|invalidated refresh token/i.test(message ?? "")) return true;
  if (status === 401) return true;
  if (status === 400 && errType === "invalid_request_error") {
    // A 400 `invalid_request_error` names the model as unsupported on a ChatGPT account.
    return true;
  }
  return false;
}

/** How a `turn.failed` error message classifies into the canonical `tumwaterKind` (and, for a
 * transient backend, its kind), trusted by `PiStreamParser` before its text regexes. The inner
 * `message` is a JSON string carrying `status` and `error.type` / `error.code` (finding 11).
 * Returns the canonical lines to emit beside the closing `message_end`: a rejected rate-limit
 * reading when the error names a used-up window. The body is an ordered composition; each arm
 * lives in its named helper: `readTurnFailedFields` (the field reads), `isContextExceeded`,
 * `rateLimitReading`, `isUsageNotIncluded`, `isTransientServer` and `isPermanentLogin`. */
function classifyTurnFailed(parsed: Json): TurnFailedClass {
  const fields = readTurnFailedFields(parsed);
  const kind: TurnFailedClass = { errorMessage: fields.message };
  if (isContextExceeded(fields)) {
    kind.kind = "contextExceeded";
    return kind;
  }
  const rateLimit = rateLimitReading(parsed, fields);
  if (rateLimit !== undefined) {
    kind.kind = "transientRateLimit";
    kind.rateLimit = rateLimit;
    return kind;
  }
  if (isUsageNotIncluded(fields)) {
    kind.kind = "configError";
    return kind;
  }
  if (isTransientServer(fields)) {
    kind.kind = "transientBackend";
    kind.backendKind = "server";
    return kind;
  }
  if (isPermanentLogin(fields)) {
    kind.kind = "configError";
    return kind;
  }
  return kind;
}

/** Build a fresh per-run codex translator. `cwd` (optional) lands on the canonical `session`
 * event (design §5's `session {id, cwd}`) so part 7/9's adapter can stamp the run's own
 * directory; when omitted the session carries no `cwd`, like the opencode translator. */
export function codexTranslator(opts: { contextWindow?: unknown; cwd?: string } = {}): CodexStreamTranslator {
  const bashLimit = outputLimits(opts.contextWindow).bash;
  const cwd = opts.cwd;
  let sessionIdValue: string | undefined;
  let sawTurnCompleted = false;
  let sawTurnFailed = false;
  /** Tool calls open on this run, keyed by the item id that started them: command_execution
   * and file_change items. A call still open when the turn ends was abandoned (finding 19).
   * The value is the item type, so the abandonment close can name a command vs an edit. */
  const openCalls = new Map<string, string>();
  let warnedAbandoned = false;
  /** True while a model request's window is open and no reply content has answered it: opened
   * at thread start and when a tracked tool completes (its result goes back to the model), and
   * closed by the next agent_message's content or by a tool call starting (its message_end). */
  let awaitingAnswer = false;
  /** Open a model request's window: the request has gone out and no reply has answered it yet. */
  const openReplyWindow = (out: string[]): void => {
    awaitingAnswer = true;
    out.push(replyStartLine());
  };
  /** The last non-reconnecting top-level `error` message, held as the fallback text for a
   * following `turn.failed` whose own message is absent (design §5). */
  let pendingFailureText: string | undefined;
  let turnUsage: { input: number; cacheRead: number; cacheWrite: number; output: number } | undefined;
  const seenEvents = new Set<string>();
  const seenItems = new Set<string>();
  const warnings = new Set<string>();

  const recordEvent = (type: string): void => recordWarningOnce(seenEvents, warnings, type);
  const recordItem = (item: Json): void => {
    const key = `item:${typeof item.type === "string" ? item.type : "unknown"}`;
    recordWarningOnce(seenItems, warnings, key);
  };
  /** Record one distinct `error` item message as a run warning (never a failure). */
  const recordErrorItem = (message: string): void => {
    if (warnings.has(message)) return;
    warnings.add(message);
  };
  /** Close every still-open tool call as abandoned (the turn ended while they ran, finding
   * 19): the command's open `sleep` never completed. Returns the canonical close lines.
   * The `codex_command_abandoned` warning is recorded only when an open `command_execution`
   * was actually closed (design §5), so a clean run's `warnings()` stays empty and a
   * file_change abandoned on its own does not claim a command was. */
  const abandonOpenCalls = (): string[] => {
    const out: string[] = [];
    let abandonedCommand = false;
    for (const [id, type] of openCalls) {
      openCalls.delete(id);
      if (type === "command_execution") abandonedCommand = true;
      out.push(
        JSON.stringify({
          type: "tool_execution_end",
          toolCallId: id,
          isError: true,
          ...(type === "command_execution"
            ? { result: "abandoned: the run ended while this command was still running" }
            : {}),
        }),
      );
    }
    if (abandonedCommand && !warnedAbandoned) {
      warnedAbandoned = true;
      warnings.add("codex_command_abandoned");
    }
    return out;
  };

  /** The `thread.started` arm: announces the session and the agent start, or records the
   * unmapped event once when the thread id is missing. */
  const handleThreadStarted = (event: Json): string[] => {
    const id = typeof event.thread_id === "string" ? event.thread_id : undefined;
    if (id === undefined) {
      recordEvent("thread.started");
      return [];
    }
    sessionIdValue = id;
    const out: string[] = [];
    out.push(
      JSON.stringify({
        type: "session",
        id,
        ...(cwd !== undefined ? { cwd } : {}),
      }),
    );
    out.push(JSON.stringify({ type: "agent_start" }));
    // The run's first request goes out with the thread.
    openReplyWindow(out);
    return out;
  };
  /** The `turn.completed` arm: folds the usage block and abandons the open calls. */
  const handleTurnCompleted = (event: Json): string[] => {
    sawTurnCompleted = true;
    const usage = objectOrEmpty(event.usage);
    turnUsage =
      usage.input_tokens !== undefined || usage.output_tokens !== undefined
        ? {
            input: nonNegativeNumber(usage.input_tokens, 0),
            cacheRead: nonNegativeNumber(usage.cached_input_tokens, 0),
            cacheWrite: nonNegativeNumber(usage.cache_write_input_tokens, 0),
            output: nonNegativeNumber(usage.output_tokens, 0),
          }
        : undefined;
    return abandonOpenCalls();
  };
  /** The `turn.failed` arm: classifies the inner-JSON error and closes the turn. */
  const handleTurnFailed = (event: Json): string[] => {
    sawTurnFailed = true;
    // The error message is itself a JSON string (finding 11); fall back to the held
    // top-level error text when it is not.
    const raw = typeof event.error === "object" && event.error !== null && !Array.isArray(event.error)
      ? (event.error as Json).message
      : undefined;
    const inner = typeof raw === "string" ? (parseJsonObject(raw) as Json | undefined) : undefined;
    // A plain-text `turn.failed` message (no inner JSON — the 2026-11-09 Codex quota wall)
    // still reaches the classifier: synthesize a `parsed` from the raw text so
    // `classifyTurnFailed`'s quota arm can read it. The raw is its `message`, the one field
    // `rateLimitReading`'s plain-text arm tests; `code` and `status` stay undefined, so only
    // the quota text can match and the run ends on the rate-limit transient it is.
    const cls = inner ? classifyTurnFailed(inner) : typeof raw === "string" ? classifyTurnFailed({ message: raw }) : {};
    const errorMessage = cls.errorMessage ?? (typeof raw === "string" ? raw : pendingFailureText);
    const closes = abandonOpenCalls();
    const message: Json = { role: "assistant", content: [], stopReason: "error" };
    if (errorMessage !== undefined) message.errorMessage = errorMessage;
    const end: Json = {
      type: "message_end",
      message,
      ...(cls.kind !== undefined ? { tumwaterKind: cls.kind } : {}),
      ...(cls.backendKind !== undefined ? { backendKind: cls.backendKind } : {}),
    };
    if (cls.kind === "transientRateLimit" && typeof cls.rateLimit?.retryAfterSeconds === "number")
      end.retryAfterSeconds = cls.rateLimit.retryAfterSeconds;
    return [...(cls.rateLimit !== undefined ? [JSON.stringify(cls.rateLimit)] : []), ...closes, JSON.stringify(end)];
  };
  /** The top-level `error` arm: a reconnect text emits an `auto_retry_start`; any other
   * message is held as the next `turn.failed`'s fallback text. */
  const handleErrorLine = (event: Json): string[] => {
    const message = typeof event.message === "string" ? event.message : undefined;
    const reconnect = message === undefined ? undefined : RECONNECT.exec(message);
    if (reconnect) {
      return [
        JSON.stringify({
          type: "auto_retry_start",
          attempt: Number(reconnect[1]),
          maxAttempts: Number(reconnect[2]),
          errorMessage: message,
        }),
      ];
    }
    // Other top-level `error` lines are not fatal (design §5): held as the fallback text
    // for a following `turn.failed`.
    if (message !== undefined) pendingFailureText = message;
    return [];
  };
  /** The `item.started`/`item.completed` arm: reads the item and delegates by type to the
   * item handlers, dropping the silent types and warning once on the unknown tail. */
  const handleItem = (event: Json, started: boolean): string[] => {
    const item = objectOrEmpty(event.item);
    const itemType = typeof item.type === "string" ? item.type : "unknown";
    if (itemType === "command_execution") return handleCommandItem(item, started);
    if (itemType === "file_change") return handleFileChangeItem(item, started);
    if (itemType === "error") return handleErrorItem(item);
    if (itemType === "agent_message") return handleAgentMessageItem(item);
    if (DROPPED_ITEM_TYPES.has(itemType)) return [];
    // mcp_tool_call / reasoning and any unknown item shape map to nothing canonical; a
    // once-per-type warning only (design §5).
    recordItem(item);
    return [];
  };
  /** The `command_execution` item arm: opens or closes the bash call, capping the result. */
  const handleCommandItem = (item: Json, started: boolean): string[] => {
    const command = typeof item.command === "string" ? item.command : "";
    const out: string[] = [];
    if (started) {
      const id = typeof item.id === "string" ? item.id : `cmd-${openCalls.size}`;
      openCalls.set(id, "command_execution");
      const inner = innerCommand(command);
      // The tool call's message_end below answers the request, closing any open window.
      awaitingAnswer = false;
      out.push(
        JSON.stringify({
          type: "message_end",
          message: {
            role: "assistant",
            content: [{ type: "toolCall", id, name: "bash", arguments: { command: inner } }],
          },
        }),
      );
      out.push(
        JSON.stringify({
          type: "tool_execution_start",
          toolCallId: id,
          toolName: "bash",
          args: { command: inner },
        }),
      );
    } else {
      const id = typeof item.id === "string" ? item.id : "";
      const tracked = openCalls.delete(id);
      const aggregated = typeof item.aggregated_output === "string" ? item.aggregated_output : "";
      const exitCode = nonNegativeNumber(item.exit_code, undefined);
      out.push(
        JSON.stringify({
          type: "tool_execution_end",
          toolCallId: id,
          isError: exitCode !== undefined ? exitCode !== 0 : item.status !== "completed",
          result: boundText(aggregated, bashLimit),
        }),
      );
      // The result goes back to the model here and the next request follows: the wait opens now.
      if (tracked) openReplyWindow(out);
    }
    return out;
  };
  /** The `file_change` item arm: mirrors each change as an `edit` tool call. */
  const handleFileChangeItem = (item: Json, started: boolean): string[] => {
    const changes = Array.isArray(item.changes) ? item.changes.filter((c): c is Json => typeof c === "object" && c !== null) : [];
    const id = typeof item.id === "string" ? item.id : "";
    const out: string[] = [];
    if (!started) {
      const isError = typeof item.status === "string" && item.status !== "completed";
      let tracked = false;
      for (let i = 0; i < changes.length; i++) {
        const callId = `${id}-${i}`;
        if (openCalls.delete(callId)) tracked = true;
        out.push(JSON.stringify({ type: "tool_execution_end", toolCallId: callId, isError }));
      }
      if (tracked) openReplyWindow(out);
      return out;
    }
    const content: Json[] = changes.map((c, i) => ({
      type: "toolCall",
      id: `${id}-${i}`,
      name: "edit",
      arguments: {
        path: typeof c.path === "string" ? c.path : undefined,
        kind: typeof c.kind === "string" ? c.kind : undefined,
      },
    }));
    if (content.length === 0) return out; // no changes to mirror, nothing else to emit
    // The tool call's message_end below answers the request, closing any open window.
    awaitingAnswer = false;
    out.push(JSON.stringify({ type: "message_end", message: { role: "assistant", content } }));
    for (let i = 0; i < content.length; i++) {
      const callId = `${id}-${i}`;
      openCalls.set(callId, "file_change");
      out.push(
        JSON.stringify({
          type: "tool_execution_start",
          toolCallId: callId,
          toolName: "edit",
          args: (content[i] as Json).arguments,
        }),
      );
    }
    return out;
  };
  /** The `item.type === "error"` arm: a non-fatal notice warned once per distinct message. */
  const handleErrorItem = (item: Json): string[] => {
    const message = typeof item.message === "string" ? item.message : undefined;
    if (message !== undefined) recordErrorItem(message);
    return [];
  };
  /** The `agent_message` arm: the model's reply as one canonical `message_end`. */
  const handleAgentMessageItem = (item: Json): string[] => {
    const text = typeof item.text === "string" ? item.text : "";
    const out: string[] = [];
    // The first content of an open window answers its request: the content-bearing update.
    if (awaitingAnswer && text.trim() !== "") {
      awaitingAnswer = false;
      out.push(replyDeltaLine(text));
    }
    out.push(JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text }] } }));
    return out;
  };

  const translate = (line: string): string[] => {
    const parsed = parseJsonObject(line);
    if (!parsed) return []; // Non-JSON noise on stdout; ignore, as pi's parser does.
    const event = parsed as Json;
    const type = typeof event.type === "string" ? event.type : "unknown";
    switch (type) {
      case "thread.started": return handleThreadStarted(event);
      case "turn.started": return [];
      case "turn.completed": return handleTurnCompleted(event);
      case "turn.failed": return handleTurnFailed(event);
      case "error": return handleErrorLine(event);
      case "item.started":
      case "item.completed": return handleItem(event, type === "item.started");
      default: recordEvent(type); return [];
    }
  };

  return {
    translate,
    sessionId(): string | undefined {
      return sessionIdValue;
    },
    turnCompletedUsage(): { input: number; cacheRead: number; cacheWrite: number; output: number } | undefined {
      return turnUsage;
    },
    flagUsagePartial(): void {
      warnings.add("codex_usage_partial");
    },
    flagModelSwitched(requested: string, ran: string): void {
      warnings.add(`codex_model_switched requested=${requested} ran=${ran}`);
    },
    finalize(): string[] {
      // The stream ended with neither turn.completed nor turn.failed (a SIGTERM the harness
      // did not send, finding 12): report the turn never finished.
      if (sawTurnCompleted || sawTurnFailed) return [];
      return [
        JSON.stringify({
          type: "message_end",
          message: { role: "assistant", content: [], stopReason: "error", errorMessage: "codex exited without finishing its turn" },
        }),
      ];
    },
    warnings(): string[] {
      return [...warnings];
    },
  };
}
