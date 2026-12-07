/** The JSON-RPC transport (src/acp/acp-rpc.ts): line framing, the id echo, the -32700/-32601
 * answers, and the agent's own request id space. In-process over PassThrough pairs. */

import test from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import {
  INVALID_PARAMS_CODE,
  METHOD_NOT_FOUND_CODE,
  PARSE_ERROR_CODE,
  INTERNAL_ERROR_CODE,
  RpcError,
  methodNotFound,
  startRpcServer,
} from "../src/acp/acp-rpc.js";
import { acpClientOver } from "./helpers/acp-client.js";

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
const drain = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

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
