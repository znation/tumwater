/** Pins for spawnReadyChild's two rejection paths (test/helpers/child-process.ts): a child that
 * dies before reporting ready must reject at once with its exit status and stderr tail — the
 * same "a startup failure must not read as a bare miss" rule spawnCli's waitFor follows — while a
 * merely-slow child still rejects with the plain missingMessage after the spin budget. */

import test from "node:test";
import assert from "node:assert/strict";
import { spawnReadyChild, stopChild } from "./helpers/child-process.js";

test("a child that dies before ready rejects with its exit status and stderr tail", async () => {
  const child = spawnReadyChild(
    'console.error("boom on stderr"); process.exit(3);',
    () => false,
    "the holder child never reported ready",
  );
  try {
    await assert.rejects(child.ready, (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /the holder child never reported ready/);
      assert.match(err.message, /the child exited \(code 3\) before reporting ready/);
      assert.match(err.message, /boom on stderr/);
      return true;
    });
  } finally {
    await stopChild(child);
  }
});

test("a signal-killed child rejects naming the signal", async () => {
  const child = spawnReadyChild(
    "process.kill(process.pid, 'SIGTERM'); setInterval(() => {}, 1000);",
    () => false,
    "the holder child never reported ready",
  );
  try {
    await assert.rejects(child.ready, (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /the child exited \(signal SIGTERM\) before reporting ready/);
      return true;
    });
  } finally {
    await stopChild(child);
  }
});

test("a slow but alive child rejects with the plain missingMessage after the spin budget", async () => {
  const child = spawnReadyChild(
    "setInterval(() => {}, 1000);",
    () => false,
    "the holder child never reported ready",
    3,
  );
  try {
    await assert.rejects(child.ready, (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.equal(err.message, "the holder child never reported ready");
      return true;
    });
  } finally {
    await stopChild(child);
  }
});

test("a child that writes the ready file resolves even when it then exits", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR ?? "/tmp", "ready-child-"));
  const ready = path.join(dir, "ready");
  const child = spawnReadyChild(
    `require("node:fs").writeFileSync(${JSON.stringify(ready)}, "1"); process.exit(0);`,
    () => fs.existsSync(ready),
    "the holder child never reported ready",
  );
  try {
    await child.ready;
    await child.exited;
  } finally {
    await stopChild(child);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
