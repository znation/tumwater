/** The watch spawn glue's byte handling (plans/paseo-plugin.md part 3b/13, "The watcher"): the
 * argv the plugin starts each `tumwater paseo watch` child with, and what `wireWatchChild` does
 * with the child's bytes — stdout chunks split into lines with a partial tail held until its
 * newline, stderr forwarded verbatim, and the exit reported with the child's code and the run
 * time the registry's backoff reads. The glue module itself imports the Paseo SDK, which is not
 * installed for this suite, so these tests drive the pure half (`server/watch-streams.ts`) with
 * fake streams — the same injected-environment pattern the checkouts registry runs on. */

import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import {
  MAX_WATCH_LINE_CHARS,
  watchArgs,
  wireWatchChild,
} from "../paseo-plugin/server/watch-streams.js";
import { TUMWATER_CONTRACT } from "../paseo-plugin/shared/contract.js";
import type { WatchSpawn } from "../paseo-plugin/server/checkouts.js";

/** A stream stub: records the encodings set on it and emits data like a pipe would. */
interface FakeStream extends EventEmitter {
  setEncoding(encoding: string): void;
  encodings: string[];
}

function fakeStream(): FakeStream {
  const stream = new EventEmitter() as FakeStream;
  stream.encodings = [];
  stream.setEncoding = (encoding: string): void => {
    stream.encodings.push(encoding);
  };
  return stream;
}

/** A child stub: an EventEmitter carrying the two streams, as `WatchChildStreams` reads them. */
function fakeChild(): EventEmitter & { stdout: FakeStream; stderr: FakeStream } {
  const events = new EventEmitter();
  return Object.assign(events, { stdout: fakeStream(), stderr: fakeStream() });
}

/** The spawn recorder the wiring feeds. */
function recordingSpawn(): WatchSpawn & {
  lines: string[];
  stderr: string[];
  exits: Array<{ ranMs: number; code: number | null }>;
} {
  const lines: string[] = [];
  const stderr: string[] = [];
  const exits: Array<{ ranMs: number; code: number | null }> = [];
  return {
    cwd: "/fake/checkout",
    lines,
    stderr,
    exits,
    onLine: (raw: string): void => {
      lines.push(raw);
    },
    onStderr: (text: string): void => {
      stderr.push(text);
    },
    onExit: (ranMs: number, code: number | null): void => {
      exits.push({ ranMs, code });
    },
  };
}

test("watchArgs names the subcommand, the contract, and the checkout directory", () => {
  assert.deepEqual(watchArgs("/repo/team", undefined), [
    "paseo",
    "watch",
    "--contract",
    String(TUMWATER_CONTRACT),
    "--cwd",
    "/repo/team",
  ]);
});

test("watchArgs appends --since when the record carries a resume stamp", () => {
  assert.deepEqual(watchArgs("/repo/team", "2026-12-07T18:00:00.000Z"), [
    "paseo",
    "watch",
    "--contract",
    String(TUMWATER_CONTRACT),
    "--cwd",
    "/repo/team",
    "--since",
    "2026-12-07T18:00:00.000Z",
  ]);
});

test("wireWatchChild sets utf8 encoding on both pipes", () => {
  const child = fakeChild();
  wireWatchChild(child, recordingSpawn());
  assert.deepEqual(child.stdout.encodings, ["utf8"]);
  assert.deepEqual(child.stderr.encodings, ["utf8"]);
});

test("wireWatchChild splits stdout chunks into lines and holds a partial tail until its newline", () => {
  const child = fakeChild();
  const spawn = recordingSpawn();
  wireWatchChild(child, spawn);
  child.stdout.emit("data", "one\ntwo\nthr");
  assert.deepEqual(spawn.lines, ["one", "two"]);
  child.stdout.emit("data", "ee\n");
  assert.deepEqual(spawn.lines, ["one", "two", "three"]);
});

test("wireWatchChild delivers one chunk's several lines as separate lines", () => {
  const child = fakeChild();
  const spawn = recordingSpawn();
  wireWatchChild(child, spawn);
  child.stdout.emit("data", "alpha\nbeta\ngamma\n");
  assert.deepEqual(spawn.lines, ["alpha", "beta", "gamma"]);
});

test("wireWatchChild forwards every stderr chunk verbatim — no trimming, no line splitting", () => {
  const child = fakeChild();
  const spawn = recordingSpawn();
  wireWatchChild(child, spawn);
  child.stderr.emit("data", "  first  ");
  child.stderr.emit("data", "second\nthird\n");
  assert.deepEqual(spawn.stderr, ["  first  ", "second\nthird\n"]);
  assert.deepEqual(spawn.lines, []);
});

test("wireWatchChild discards an over-cap newline-less line through the next newline", () => {
  const child = fakeChild();
  const spawn = recordingSpawn();
  wireWatchChild(child, spawn);
  // A child streaming bytes with no newline would otherwise grow the buffer without bound in
  // the long-lived plugin server; over the cap the line is discarded and warned, not parsed.
  child.stdout.emit("data", "x".repeat(MAX_WATCH_LINE_CHARS + 1));
  assert.deepEqual(spawn.lines, []);
  assert.equal(spawn.stderr.length, 1);
  assert.match(spawn.stderr[0]!, /exceeded 16 MiB without a newline/);
  // The overflow discards through the FIRST newline (the giant line's remainder tail), then
  // resyncs: the line after it is delivered whole.
  child.stdout.emit("data", "remainder-of-the-giant-line\n");
  assert.deepEqual(spawn.lines, []);
  child.stdout.emit("data", '{"kind":"cursor","ts":7}\n');
  assert.deepEqual(spawn.lines, ['{"kind":"cursor","ts":7}']);
});

test("wireWatchChild keeps discarding across chunks while the giant line stays unterminated", () => {
  const child = fakeChild();
  const spawn = recordingSpawn();
  wireWatchChild(child, spawn);
  child.stdout.emit("data", "x".repeat(MAX_WATCH_LINE_CHARS + 1));
  // Chunks that carry no newline keep discarding without another warning — one overflow warns
  // once, not once per chunk.
  child.stdout.emit("data", "y".repeat(1024));
  child.stdout.emit("data", "\n");
  assert.equal(spawn.stderr.length, 1);
  assert.deepEqual(spawn.lines, []);
  // After resync, a valid line parses normally.
  child.stdout.emit("data", "one\n");
  assert.deepEqual(spawn.lines, ["one"]);
});

test("wireWatchChild reports the exit code with the run time since wiring started", () => {
  const child = fakeChild();
  const spawn = recordingSpawn();
  wireWatchChild(child, spawn);
  child.emit("exit", 0);
  assert.equal(spawn.exits.length, 1);
  const exit = spawn.exits[0]!;
  assert.equal(exit.code, 0);
  assert.equal(typeof exit.ranMs, "number");
  assert.ok(exit.ranMs >= 0);
});

test("wireWatchChild routes a spawn error to stderr and reports the exit exactly once", () => {
  const child = fakeChild();
  const spawn = recordingSpawn();
  wireWatchChild(child, spawn);
  // A failed spawn (ENOENT on the daemon's PATH) surfaces as an async error event: the wiring
  // must forward its text and report the exit with a null code, or Node takes the server down.
  child.emit("error", new Error("spawn ENOENT"));
  assert.deepEqual(spawn.stderr, ["spawn ENOENT\n"]);
  assert.equal(spawn.exits.length, 1);
  assert.equal(spawn.exits[0]!.code, null);
  assert.ok(spawn.exits[0]!.ranMs >= 0);
  // Whichever of the two arrives first, the other must not report a second exit.
  child.emit("exit", null);
  child.emit("error", new Error("later failure"));
  assert.equal(spawn.exits.length, 1, "exit reported once whichever of error and exit arrives");
  assert.deepEqual(spawn.stderr, ["spawn ENOENT\n", "later failure\n"]);
});

test("wireWatchChild passes a null exit code through — a signal death has none", () => {
  const child = fakeChild();
  const spawn = recordingSpawn();
  wireWatchChild(child, spawn);
  child.emit("exit", null);
  assert.equal(spawn.exits.length, 1);
  assert.equal(spawn.exits[0]!.code, null);
  assert.ok(spawn.exits[0]!.ranMs >= 0);
});
