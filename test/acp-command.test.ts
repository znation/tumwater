/** The EPIPE discipline of `tumwater acp` (src/acp/acp-command.ts's docstring): when stdout
 * breaks, the process ends promptly with exit 0 — nothing the acp process did is load-bearing
 * for anything it started. Both break shapes: a synchronous EPIPE thrown by the transport's
 * write (its wrapper owns the exit), and the async `error` event node emits on stdout instead.
 * The stdin-end happy path is pinned by the spawned-process test in test/acp-server.test.ts. */

import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { cmdAcp } from "../src/acp/acp-command.js";

const drain = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

/** Swaps process.stdin/process.stdout for controllable fakes and records process.exit calls. */
function fakeStdio(): {
  stdin: EventEmitter & { resume(): void };
  stdout: EventEmitter & { write(chunk: unknown): boolean };
  exits: number[];
  restore(): void;
} {
  const real = {
    stdin: Object.getOwnPropertyDescriptor(process, "stdin"),
    stdout: Object.getOwnPropertyDescriptor(process, "stdout"),
    exit: Object.getOwnPropertyDescriptor(process, "exit"),
  };
  const exits: number[] = [];
  const stdin = Object.assign(new EventEmitter(), { resume() {} });
  const stdout = Object.assign(new EventEmitter(), { write: () => true });
  Object.defineProperty(process, "stdin", { value: stdin, configurable: true, writable: true });
  Object.defineProperty(process, "stdout", { value: stdout, configurable: true, writable: true });
  Object.defineProperty(process, "exit", {
    value: (code?: number) => { exits.push(code ?? 0); },
    configurable: true, writable: true,
  });
  return {
    stdin,
    stdout,
    exits,
    restore() {
      for (const [key, descriptor] of Object.entries(real)) {
        if (descriptor) Object.defineProperty(process, key, descriptor);
      }
    },
  };
}

test("a non-EPIPE stdout error is ignored; an EPIPE one exits 0 and restores the guard", async () => {
  const rig = fakeStdio();
  const guardedWrite = rig.stdout.write;
  try {
    void cmdAcp();
    // The handler only acts on EPIPE: another stream error must not end the process.
    rig.stdout.emit("error", Object.assign(new Error("stream destroyed"), { code: "ERR_STREAM_DESTROYED" }));
    assert.deepEqual(rig.exits, []);
    rig.stdout.emit("error", Object.assign(new Error("write EPIPE"), { code: "EPIPE" }));
    assert.deepEqual(rig.exits, [0]);
    // finish() restores the patched write: the guard does not leak past the exit.
    assert.equal(rig.stdout.write, guardedWrite);
  } finally {
    rig.restore();
  }
});

test("a synchronous EPIPE thrown by stdout's write exits the process 0", async () => {
  const rig = fakeStdio();
  rig.stdout.write = (() => {
    throw Object.assign(new Error("write EPIPE"), { code: "EPIPE" });
  }) as never;
  try {
    void cmdAcp();
    // The server answers the request by writing — the write throws EPIPE, and the command's
    // output wrapper must catch it, finish (exit 0), not let it surface to the RPC layer.
    rig.stdin.emit("data", Buffer.from(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "no/such" }) + "\n"));
    await drain();
    assert.deepEqual(rig.exits, [0]);
  } finally {
    rig.restore();
  }
});

test("a non-EPIPE throw from stdout's write is rethrown, not an exit: EPIPE alone ends the process", async () => {
  const rig = fakeStdio();
  rig.stdout.write = (() => {
    throw Object.assign(new Error("read ENOENT"), { code: "ENOENT" });
  }) as never;
  try {
    void cmdAcp();
    rig.stdin.emit("data", Buffer.from(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "no/such" }) + "\n"));
    await drain();
    // The command's wrapper rethrows a non-EPIPE write failure (the RPC layer's own catch
    // swallows it); only EPIPE is the command's exit signal.
    assert.deepEqual(rig.exits, []);
  } finally {
    rig.restore();
  }
});
