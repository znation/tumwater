/** Newline-delimited JSON-RPC 2.0 over a Readable/Writable pair — the `tumwater acp`
 * transport. Hand-rolled like the backend stream parsers (no runtime dependency): one JSON
 * object per line in, one out. Requests carry an `id` (echoed back exactly, string or number),
 * notifications do not; a malformed line answers `-32700` and the reader keeps going, an
 * unknown method answers `-32601` (the handler throws `methodNotFound`). Requests the agent
 * sends (none yet) get their own id space (`agent-1`, `agent-2`, …) and settle when the peer's
 * response arrives. The peer's notification-channel errors are reported to stderr, never thrown
 * into the read loop — one bad notification cannot stop the server. */

import { StringDecoder } from "node:string_decoder";

export const PARSE_ERROR_CODE = -32700;
export const METHOD_NOT_FOUND_CODE = -32601;
export const INVALID_PARAMS_CODE = -32602;
export const INTERNAL_ERROR_CODE = -32603;

/** An error with a JSON-RPC error code, for the handler to throw so the transport answers it
 * with that code instead of the generic internal-error one. */
export class RpcError extends Error {
  constructor(readonly code: number, message: string) {
    super(message);
    this.name = "RpcError";
  }
}

/** The `-32601` an unknown method answers with. */
export function methodNotFound(method: string): RpcError {
  return new RpcError(METHOD_NOT_FOUND_CODE, `unknown method: ${method}`);
}

interface WireMessage {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
}

interface RpcHandlers {
  /** Answers one request; throws `RpcError` (or anything else — that answers `-32603`). */
  request(method: string, params: unknown): unknown;
  /** Handles one notification; a throw is reported and dropped, never answers anything. */
  notify(method: string, params: unknown): void;
}

export interface RpcServer {
  /** Sends one `session/update`-style notification to the peer. */
  sendNotification(method: string, params: unknown): void;
  /** Sends one request to the peer and settles with its result (or rejects with its error). */
  sendRequest(method: string, params: unknown): Promise<unknown>;
  /** Closes the reader; the peer's stream ending also closes it on its own. */
  stop(): void;
}

/** Starts the server over one stream pair. Returns the server's send surface; the read loop
 * runs until the input ends or `stop()` is called. Writes that fail (an EPIPE on stdout, the
 * peer gone) are swallowed here — the command layer owns the process's exit. */
export function startRpcServer(
  input: NodeJS.ReadableStream,
  output: NodeJS.WritableStream,
  handlers: RpcHandlers,
): RpcServer {
  const pending = new Map<string | number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  let agentRequestId = 0;
  let stopped = false;

  const writeLine = (message: Record<string, unknown>): void => {
    try {
      output.write(`${JSON.stringify(message)}\n`);
    } catch {
      // A dead peer: the read loop's own end handling takes it from here.
    }
  };

  const respondError = (id: string | number | null, code: number, message: string): void => {
    writeLine({ jsonrpc: "2.0", id, error: { code, message } });
  };

  const dispatchRequest = async (message: WireMessage): Promise<void> => {
    const method = message.method ?? "";
    let result: unknown;
    try {
      result = await handlers.request(method, message.params);
    } catch (err) {
      if (err instanceof RpcError) respondError(message.id ?? null, err.code, err.message);
      else respondError(message.id ?? null, INTERNAL_ERROR_CODE, err instanceof Error ? err.message : String(err));
      return;
    }
    writeLine({ jsonrpc: "2.0", id: message.id ?? null, result: result ?? null });
  };

  const handleLine = (line: string): void => {
    if (stopped) return;
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      respondError(null, PARSE_ERROR_CODE, "parse error");
      return;
    }
    if (typeof message !== "object" || message === null || Array.isArray(message)) {
      respondError(null, PARSE_ERROR_CODE, "parse error");
      return;
    }
    const wire = message as WireMessage;
    // A response to one of our requests: settle its pending id and stop there.
    if (typeof wire.id !== "undefined" && wire.method === undefined) {
      const entry = typeof wire.id === "string" || typeof wire.id === "number"
        ? pending.get(wire.id)
        : undefined;
      if (entry === undefined) return; // A response for an id we never sent: drop it.
      pending.delete(wire.id!);
      if (wire.error !== undefined) {
        entry.reject(new Error(wire.error.message ?? "peer error"));
      } else {
        entry.resolve(wire.result);
      }
      return;
    }
    if (typeof wire.method !== "string") {
      respondError(typeof wire.id === "string" || typeof wire.id === "number" ? wire.id : null,
        PARSE_ERROR_CODE, "parse error");
      return;
    }
    if (typeof wire.id !== "undefined" && wire.id !== null) {
      void dispatchRequest(wire); // Request: answered when the handler settles.
      return;
    }
    try {
      handlers.notify(wire.method, wire.params);
    } catch (err) {
      console.error(`acp: notification ${wire.method} failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  let buffer = "";
  // Lines are split off the accumulating buffer: a line may span stream chunks, and a chunk
  // may carry many lines; a trailing partial line stays buffered until its rest lands.
  // Chunks are decoded through a StringDecoder, not per-chunk `toString("utf8")`: chunk
  // boundaries are arbitrary stream framing, so a multi-byte UTF-8 character can straddle two
  // chunks, and per-chunk decoding would replace every split byte with U+FFFD — silently
  // corrupting a peer's prompt text inside an otherwise valid JSON line (the same hazard
  // gui-http-body.ts's readBody decodes once at the end for).
  const decoder = new StringDecoder("utf8");

  const onChunk = (chunk: Buffer | string): void => {
    buffer += typeof chunk === "string" ? chunk : decoder.write(chunk);
    let newline = buffer.indexOf("\n");
    while (newline !== -1) {
      handleLine(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf("\n");
    }
  };

  const onEnd = (): void => {
    stopped = true;
  };

  input.on("data", onChunk);
  input.once("end", onEnd);
  input.once("close", onEnd);
  input.once("error", onEnd);

  return {
    sendNotification(method, params) {
      writeLine({ jsonrpc: "2.0", method, params });
    },
    sendRequest(method, params) {
      const id = `agent-${++agentRequestId}`;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        writeLine({ jsonrpc: "2.0", id, method, params });
      });
    },
    stop() {
      stopped = true;
      input.removeListener("data", onChunk);
    },
  };
}
