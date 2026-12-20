/** The JSON-RPC transport (src/acp/acp-rpc.ts): line framing, the id echo, the -32700/-32601
 * answers, and the agent's own request id space. In-process over PassThrough pairs. */

import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import {
  INVALID_PARAMS_CODE,
  METHOD_NOT_FOUND_CODE,
  PARSE_ERROR_CODE,
  INTERNAL_ERROR_CODE,
  RpcError,
  methodNotFound,
  startRpcServer,
  MAX_LINE_BYTES,
} from "../src/acp/acp-rpc.js";
import { acpClientOver } from "./helpers/acp-client.js";
import { sleep } from "./helpers/wait.js";

interface Rig {
  client: ReturnType<typeof acpClientOver>;
  requests: Array<{ method: string; params: unknown }>;
  notifications: Array<{ method: string; params: unknown }>;
}

function rig(): Rig {
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  const requests: Array<{ method: string; params: unknown }> = [];
  const notifications: Array<{ method: string; params: unknown }> = [];
  startRpcServer(toAgent, fromAgent, {
    request(method, params) {
      requests.push({ method, params });
      if (method === "boom") throw new RpcError(INVALID_PARAMS_CODE, "bad params");
      if (method === "crash") throw new Error("unexpected");
      if (method === "stringthrow") throw "plain string"; // A non-Error throw takes the String() arm.
      if (method !== "say") throw methodNotFound(method); // The table's own unknown-method path.
      return { echo: params };
    },
    notify(method, params) {
      notifications.push({ method, params });
    },
  });
  return { client: acpClientOver(toAgent, fromAgent), requests, notifications };
}

/** Lets the stream machinery drain (the transport answers on the microtask/macrotask queue). */
const drain = (): Promise<void> => sleep(20);

test("a request answers with its result and the id echoed exactly", async () => {
  const { client, requests } = rig();
  const answer = await client.request("say", { n: 1 });
  assert.deepEqual(answer, { echo: { n: 1 } });
  assert.deepEqual(requests[0], { method: "say", params: { n: 1 } });
});

test("a numeric id echoes back as a number, a string id as a string", async () => {
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  const lines: string[] = [];
  fromAgent.on("data", (chunk: Buffer) => { lines.push(chunk.toString("utf8")); });
  startRpcServer(toAgent, fromAgent, { request: (method) => ({ m: method }), notify: () => {} });
  toAgent.write(`${JSON.stringify({ jsonrpc: "2.0", id: 7, method: "ping", params: {} })}\n`);
  toAgent.write(`${JSON.stringify({ jsonrpc: "2.0", id: "abc", method: "ping", params: {} })}\n`);
  await drain();
  const frames = lines.join("").trim().split("\n").map((line) => JSON.parse(line));
  assert.equal(frames[0]!.id, 7);
  assert.equal(frames[1]!.id, "abc");
});

test("a malformed line answers -32700 and the reader keeps going", async () => {
  const { client } = rig();
  client.writeRaw("{not json");
  const bad = await client.nextError();
  assert.equal(bad.code, PARSE_ERROR_CODE);
  assert.equal(bad.id, null);
  const good = await client.request("say", "still here");
  assert.deepEqual(good, { echo: "still here" });
});

test("an unknown method answers -32601", async () => {
  const { client } = rig();
  try {
    await client.request("no/such/method", {});
    assert.fail("an unknown method must not resolve");
  } catch (err) {
    assert.match((err as Error).message, /unknown method: no\/such\/method/);
  }
  const frame = await client.nextError();
  assert.equal(frame.code, METHOD_NOT_FOUND_CODE);
});

test("a handler's RpcError answers with its code; any other throw answers -32603", async () => {
  const { client } = rig();
  await assert.rejects(client.request("boom", {}), /bad params/);
  const bad = await client.nextError();
  assert.equal(bad.code, INVALID_PARAMS_CODE);
  await assert.rejects(client.request("crash", {}), /unexpected/);
  const crash = await client.nextError();
  assert.equal(crash.code, INTERNAL_ERROR_CODE);
});

test("a notification reaches the handler and answers nothing", async () => {
  const { client, notifications } = rig();
  client.notify("seen", { a: 1 });
  await drain();
  assert.deepEqual(notifications, [{ method: "seen", params: { a: 1 } }]);
});

test("a non-Error handler throw answers -32603 with its String() text", async () => {
  const { client } = rig();
  await assert.rejects(client.request("stringthrow", {}), /plain string/);
  const frame = await client.nextError();
  assert.equal(frame.code, INTERNAL_ERROR_CODE);
  assert.equal(frame.message, "plain string");
});

test("a peer error answer rejects the agent's request; a messageless one rejects 'peer error'", async () => {
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  const seen: string[] = [];
  fromAgent.on("data", (chunk: Buffer) => { seen.push(chunk.toString("utf8")); });
  const server = startRpcServer(toAgent, fromAgent, { request: () => null, notify: () => {} });
  const first = server.sendRequest("one", {});
  await drain();
  const id1 = JSON.parse(seen.join("")).id as string;
  toAgent.write(`${JSON.stringify({ jsonrpc: "2.0", id: id1, error: { code: -1, message: "peer says no" } })}\n`);
  await assert.rejects(first, /peer says no/);
  const second = server.sendRequest("two", {});
  await drain();
  const id2 = JSON.parse(seen[seen.length - 1]!).id as string;
  toAgent.write(`${JSON.stringify({ jsonrpc: "2.0", id: id2, error: { code: -1 } })}\n`);
  await assert.rejects(second, /peer error/);
});

test("a null or non-object error settles the pending request as peer error and the server survives", async () => {
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  const seen: string[] = [];
  fromAgent.on("data", (chunk: Buffer) => { seen.push(chunk.toString("utf8")); });
  const server = startRpcServer(toAgent, fromAgent, { request: () => null, notify: () => {} });
  const first = server.sendRequest("one", {});
  await drain();
  const id = JSON.parse(seen.join("")).id as string;
  toAgent.write(`${JSON.stringify({ jsonrpc: "2.0", id, error: null })}\n`);
  await assert.rejects(first, /peer error/);
  // The server is still alive: a well-formed request after the malformed answer settles.
  const second = server.sendRequest("two", {});
  await drain();
  const id2 = JSON.parse(seen[seen.length - 1]!).id as string;
  toAgent.write(`${JSON.stringify({ jsonrpc: "2.0", id: id2, result: "ok" })}\n`);
  assert.equal(await second, "ok");
  // Non-object errors take the same "peer error" fallback, never a throw.
  const third = server.sendRequest("three", {});
  await drain();
  const id3 = JSON.parse(seen[seen.length - 1]!).id as string;
  toAgent.write(`${JSON.stringify({ jsonrpc: "2.0", id: id3, error: "plain string" })}\n`);
  await assert.rejects(third, /peer error/);
});

test("a pending request rejects with a 'stream ended' error when the peer's stream ends", async () => {
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  const server = startRpcServer(toAgent, fromAgent, { request: () => null, notify: () => {} });
  const pending = server.sendRequest("one", {});
  // The rejection handler rides first: the stream ending rejects the promise on a later tick,
  // and a rejection no handler has seen yet reads as unhandled.
  const rejection = assert.rejects(pending, /stream ended/);
  toAgent.end(); // The peer is gone before it answers: the request must reject, never hang.
  await rejection;
  await drain();
});

test("stop() rejects a pending request instead of leaving it unsettled", async () => {
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  const server = startRpcServer(toAgent, fromAgent, { request: () => null, notify: () => {} });
  const pending = server.sendRequest("one", {});
  const rejection = assert.rejects(pending, /stopped/);
  server.stop();
  await rejection;
  await drain();
});

test("a request sent after the stream ended rejects at once instead of hanging", async () => {
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  const server = startRpcServer(toAgent, fromAgent, { request: () => null, notify: () => {} });
  toAgent.end();
  await drain(); // The end has landed: no answer can ever arrive now.
  await assert.rejects(server.sendRequest("late", {}), /stopped/);
  server.stop();
  await assert.rejects(server.sendRequest("later", {}), /stopped/);
});

test("an answer for an id we never sent is dropped and the real answer still settles", async () => {
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  const seen: string[] = [];
  fromAgent.on("data", (chunk: Buffer) => { seen.push(chunk.toString("utf8")); });
  const server = startRpcServer(toAgent, fromAgent, { request: () => null, notify: () => {} });
  const reply = server.sendRequest("hello", {});
  await drain();
  const id = JSON.parse(seen.join("")).id as string;
  toAgent.write(`${JSON.stringify({ jsonrpc: "2.0", id: "agent-999", error: { code: -1, message: "stray" } })}\n`);
  toAgent.write(`${JSON.stringify({ jsonrpc: "2.0", id, result: "ok" })}\n`);
  assert.equal(await reply, "ok");
});

test("a throwing notification handler reports to stderr and the server keeps answering", async (t: TestContext) => {
  const errors = t.mock.method(console, "error", () => {});
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  const requests: string[] = [];
  startRpcServer(toAgent, fromAgent, {
    request(method) { requests.push(method); return "ok"; },
    notify(method) { throw new Error(`bad ${method}`); },
  });
  const client = acpClientOver(toAgent, fromAgent);
  client.notify("splat", {});
  await drain();
  assert.equal(errors.mock.callCount(), 1);
  assert.match(String(errors.mock.calls[0]!.arguments[0]), /notification splat failed: bad splat/);
  assert.deepEqual(await client.request("after", {}), "ok"); // The bad notification cannot stop the server.
  assert.deepEqual(requests, ["after"]);
});

test("an id with a non-string method answers -32700 with the id echoed", async () => {
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  const lines: string[] = [];
  fromAgent.on("data", (chunk: Buffer) => { lines.push(chunk.toString("utf8")); });
  startRpcServer(toAgent, fromAgent, { request: () => null, notify: () => {} });
  toAgent.write(`${JSON.stringify({ jsonrpc: "2.0", id: 5, method: 42 })}\n`);
  await drain();
  const frame = JSON.parse(lines.join(""));
  assert.equal(frame.id, 5);
  assert.equal(frame.error.code, PARSE_ERROR_CODE);
});

test("a multi-byte character split across two chunks is decoded intact", async () => {
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  const requests: Array<{ method: string; params: unknown }> = [];
  startRpcServer(toAgent, fromAgent, {
    request(method, params) {
      requests.push({ method, params });
      return null;
    },
    notify() {},
  });
  // "é" is two bytes (0xC3 0xA9); split the wire frame between them so the first chunk ends
  // mid-character, the way a pipe or socket can frame a real peer's write.
  const line = Buffer.from(
    `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "say", params: { text: "h\u00e9llo" } })}\n`,
  );
  const split = line.indexOf(0xc3);
  assert.notEqual(split, -1);
  toAgent.write(line.subarray(0, split + 1));
  toAgent.write(line.subarray(split + 1));
  await drain();
  assert.deepEqual(requests, [{ method: "say", params: { text: "h\u00e9llo" } }]);
});

test("a line that is valid JSON but not an object answers -32700 with a null id", async () => {
  const { client } = rig();
  for (const raw of ["42", "null", "[1]"]) {
    client.writeRaw(raw);
    const bad = await client.nextError();
    assert.equal(bad.code, PARSE_ERROR_CODE);
    assert.equal(bad.id, null);
  }
  const good = await client.request("say", "still here"); // The reader keeps going.
  assert.deepEqual(good, { echo: "still here" });
});

test("stop() closes the reader: a request after it is neither answered nor dispatched", async () => {
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  const requests: string[] = [];
  const lines: string[] = [];
  fromAgent.on("data", (chunk: Buffer) => { lines.push(chunk.toString("utf8")); });
  const server = startRpcServer(toAgent, fromAgent, {
    request(method) { requests.push(method); return "ok"; },
    notify() {},
  });
  const ping = `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping", params: {} })}\n`;
  toAgent.write(ping);
  await drain();
  assert.deepEqual(requests, ["ping"]);
  const answered = lines.join("");
  server.stop();
  toAgent.write(ping);
  await drain();
  assert.deepEqual(requests, ["ping"]); // The handler never saw the second one.
  assert.equal(lines.join(""), answered); // And nothing new was written to the peer.
});

test("a frame arriving after the peer's stream errored is dropped, never dispatched", async () => {
  // onEnd (the "error" listener) sets the stopped flag but does not detach the data listener —
  // only stop() does — so a frame that arrives after the stream errored still reaches handleLine.
  // The stopped guard drops it: the request handler never sees it and nothing is written to the
  // peer. Driven over a bare emitter, the only shape that can emit "data" after "error".
  const fromAgent = new PassThrough();
  const dispatched: string[] = [];
  const lines: string[] = [];
  fromAgent.on("data", (chunk: Buffer) => { lines.push(chunk.toString("utf8")); });
  const input = new EventEmitter() as unknown as NodeJS.ReadableStream;
  startRpcServer(input, fromAgent, {
    request(method) { dispatched.push(method); return "ok"; },
    notify() {},
  });
  input.emit("error", Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }));
  input.emit("data", Buffer.from(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping", params: {} })}\n`));
  await drain();
  assert.deepEqual(dispatched, [], "the stopped guard drops the frame before dispatch");
  assert.equal(lines.join(""), "", "a dropped frame answers nothing on the peer's stream");
});

test("a write that throws synchronously is swallowed — the server survives a dead writer", async (t: TestContext) => {
  const toAgent = new PassThrough();
  const output = new PassThrough();
  t.mock.method(output, "write", () => {
    throw Object.assign(new Error("write EPIPE"), { code: "EPIPE" });
  });
  const requests: string[] = [];
  const server = startRpcServer(toAgent, output, {
    request(method) { requests.push(method); return "ok"; },
    notify() {},
  });
  assert.doesNotThrow(() => server.sendNotification("ping", {})); // The answer write is dead but swallowed.
  await drain();
  toAgent.write(`${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "ping", params: {} })}\n`);
  await drain();
  assert.deepEqual(requests, ["ping"]); // Requests still dispatch; only the answers die.
});

test("a line over the byte cap with no newline answers -32700 and resyncs on the next newline", async (t: TestContext) => {
  const errors = t.mock.method(console, "error", () => {});
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  const lines: string[] = [];
  fromAgent.on("data", (chunk: Buffer) => { lines.push(chunk.toString("utf8")); });
  startRpcServer(toAgent, fromAgent, { request: () => "ok", notify: () => {} });
  // A peer streaming bytes that never carry a newline: uncapped, the buffer would grow until
  // the process dies. Over the cap with no newline, the line is a framing violation — answer
  // -32700, warn, and discard through the next newline instead of buffering forever.
  toAgent.write("x".repeat(MAX_LINE_BYTES + 1));
  await drain();
  const frames = () => lines.join("").split("\n").filter((l) => l !== "").map((l) => JSON.parse(l));
  const first = frames();
  assert.equal(first.length, 1);
  assert.equal(first[0]!.id, null);
  assert.equal(first[0]!.error.code, PARSE_ERROR_CODE);
  assert.match(String(first[0]!.error.message), /without a newline/);
  assert.equal(errors.mock.callCount(), 1); // The overrun is reported, never silent.
  // The discarded tail runs through the first newline; lines after it are served again.
  toAgent.write(`\n${JSON.stringify({ jsonrpc: "2.0", id: 9, method: "say", params: { a: 1 } })}\n`);
  await drain();
  const after = frames().slice(first.length);
  assert.deepEqual(after, [{ jsonrpc: "2.0", id: 9, result: "ok" }]);
});

test("a multiline stream over the cap in BYTES answers -32700 even under it in code units", async (t: TestContext) => {
  const errors = t.mock.method(console, "error", () => {});
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  const lines: string[] = [];
  fromAgent.on("data", (chunk: Buffer) => { lines.push(chunk.toString("utf8")); });
  startRpcServer(toAgent, fromAgent, { request: () => "ok", notify: () => {} });
  // The cap counts UTF-8 bytes, not string length: MAX_LINE_BYTES/2+1 two-byte "é" characters
  // pass MAX_LINE_BYTES BYTES while staying far under MAX_LINE_BYTES code units, so a cap that
  // measures .length never fires and the buffer keeps growing past the named bound.
  toAgent.write("é".repeat(Math.floor(MAX_LINE_BYTES / 2) + 1));
  await drain();
  const frames = () => lines.join("").split("\n").filter((l) => l !== "").map((l) => JSON.parse(l));
  const first = frames();
  assert.equal(first.length, 1);
  assert.equal(first[0]!.id, null);
  assert.equal(first[0]!.error.code, PARSE_ERROR_CODE);
  assert.match(String(first[0]!.error.message), /without a newline/);
  assert.equal(errors.mock.callCount(), 1);
  // The same resync the ASCII cap test pins: the tail is discarded through the first newline
  // and the line after it is served again.
  toAgent.write(`\n${JSON.stringify({ jsonrpc: "2.0", id: 12, method: "say", params: {} })}\n`);
  await drain();
  const after = frames().slice(first.length);
  assert.deepEqual(after, [{ jsonrpc: "2.0", id: 12, result: "ok" }]);
});

test("an over-long line's continuation is discarded silently, and resync skips a non-empty garbage tail", async (t: TestContext) => {
  const errors = t.mock.method(console, "error", () => {});
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  const lines: string[] = [];
  fromAgent.on("data", (chunk: Buffer) => { lines.push(chunk.toString("utf8")); });
  startRpcServer(toAgent, fromAgent, { request: () => "ok", notify: () => {} });
  const frames = () => lines.join("").split("\n").filter((l) => l !== "").map((l) => JSON.parse(l));
  // One violation, one warning: a second over-cap chunk with no newline is still the SAME
  // over-long line's remainder — discarded without another -32700 or another stderr warning.
  toAgent.write("x".repeat(MAX_LINE_BYTES + 1));
  await drain();
  toAgent.write("y".repeat(MAX_LINE_BYTES + 1));
  await drain();
  assert.equal(frames().length, 1); // Only the first violation answers.
  assert.equal(frames()[0]!.error.code, PARSE_ERROR_CODE);
  assert.equal(errors.mock.callCount(), 1);
  // Resync discards through the FIRST newline — a non-empty garbage tail goes with it — and
  // the line after that newline is served again.
  toAgent.write(`garbage-tail\n${JSON.stringify({ jsonrpc: "2.0", id: 11, method: "say", params: {} })}\n`);
  await drain();
  const after = frames().slice(1);
  assert.deepEqual(after, [{ jsonrpc: "2.0", id: 11, result: "ok" }]);
  assert.equal(errors.mock.callCount(), 1); // The resync itself warns nothing.
});

test("a handler that answers undefined puts a null result on the wire", async () => {
  // The transport's contract: a request's answer always carries a `result` key, so a handler
  // returning nothing answers `result: null` — JSON-RPC's null result, not a missing field.
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  const lines: string[] = [];
  fromAgent.on("data", (chunk: Buffer) => { lines.push(chunk.toString("utf8")); });
  startRpcServer(toAgent, fromAgent, { request: () => undefined, notify: () => {} });
  toAgent.write(`${JSON.stringify({ jsonrpc: "2.0", id: 3, method: "ping", params: {} })}\n`);
  await drain();
  const frame = JSON.parse(lines.join(""));
  assert.ok("result" in frame, "the frame carries a result key even for an undefined answer");
  assert.equal(frame.result, null);
});

test("an answer whose id is neither string nor number is dropped, and the server keeps serving", async () => {
  // The peer-error path only settles a pending id it looked up: an id of another JSON type is
  // not one of ours, so the frame is dropped silently — never a parse-error answer. Read the
  // raw output, not the client helper: the helper only classifies an error frame whose id is a
  // string, number, or null, so a regression that answered the frame echoing the boolean id
  // would hide there — the raw line asserts "answered nothing" either way.
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  const lines: string[] = [];
  fromAgent.on("data", (chunk: Buffer) => { lines.push(chunk.toString("utf8")); });
  startRpcServer(toAgent, fromAgent, { request: (_method, params) => ({ echo: params }), notify: () => {} });
  const client = acpClientOver(toAgent, fromAgent);
  client.writeRaw(JSON.stringify({ jsonrpc: "2.0", id: true }));
  await drain();
  assert.deepEqual(lines.join(""), "", "the dropped frame answered nothing");
  const good = await client.request("say", "unaffected");
  assert.deepEqual(good, { echo: "unaffected" });
});

test("a notification with an explicit null id reaches the handler and answers nothing", async () => {
  // A request needs an id the answer can echo; an explicit null id is the notification shape,
  // so it dispatches to the notify handler like an absent-id notification does.
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  const lines: string[] = [];
  const notifications: string[] = [];
  fromAgent.on("data", (chunk: Buffer) => { lines.push(chunk.toString("utf8")); });
  startRpcServer(toAgent, fromAgent, { request: () => "ok", notify: (method) => { notifications.push(method); } });
  toAgent.write(`${JSON.stringify({ jsonrpc: "2.0", id: null, method: "seen", params: { a: 1 } })}\n`);
  await drain();
  assert.deepEqual(notifications, ["seen"]);
  assert.equal(lines.join(""), "", "a notification never answers, null id or not");
});

test("a request whose method and id are both non-strings answers -32700 with a null id", async () => {
  // The parse-error answer echoes the id only when it is a string or number; a boolean id on a
  // non-string method gets a null id, the same as an unframed malformed line.
  // Read the raw output line, not the client helper's nextError(): the helper only classifies
  // an error frame whose id is a string, number, or null, so a regression that echoed the
  // boolean id would hide the frame there — the raw line asserts the contract either way.
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  const lines: string[] = [];
  fromAgent.on("data", (chunk: Buffer) => { lines.push(chunk.toString("utf8")); });
  startRpcServer(toAgent, fromAgent, { request: () => "ok", notify: () => {} });
  toAgent.write(`${JSON.stringify({ jsonrpc: "2.0", id: true, method: 42 })}\n`);
  await drain();
  const frame = JSON.parse(lines.join(""));
  assert.equal(frame.error.code, PARSE_ERROR_CODE);
  assert.equal(frame.id, null);
});

test("the agent's own requests carry their own id space and settle on the reply", async () => {
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  const seen: string[] = [];
  const server = startRpcServer(toAgent, fromAgent, { request: () => null, notify: () => {} });
  fromAgent.on("data", (chunk: Buffer) => { seen.push(chunk.toString("utf8")); });
  const reply = server.sendRequest("hello", { n: 2 });
  await drain();
  const sent = JSON.parse(seen.join(""));
  assert.equal(sent.method, "hello");
  assert.equal(sent.id, "agent-1");
  toAgent.write(`${JSON.stringify({ jsonrpc: "2.0", id: sent.id, result: "hi" })}\n`);
  assert.equal(await reply, "hi");
});
