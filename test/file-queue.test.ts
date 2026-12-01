/** The directory-of-timestamped-files queue convention shared by the director's prompt inbox
 * (inbox.ts) and the durable merge queue (merge-queue.ts): listing, naming, and ENOENT-tolerant
 * removal. Both queues are pinned through their own tests; this file pins the shared rules so
 * they cannot drift apart underneath them. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  highestStampName,
  listQueueFiles,
  lowestStampName,
  queueFileStamp,
  queueFileName,
  removeQueueFile,
} from "../src/files/file-queue.js";
import { runningAsRoot, tmpdir } from "./fixtures/repo-fixtures.js";

test("listQueueFiles reads a missing directory as an empty queue", () => {
  const dir = path.join(tmpdir(), "does-not-exist");
  assert.deepEqual(listQueueFiles(dir, ".json"), []);
});

test("listQueueFiles keeps only matching extensions, oldest-first by filename", () => {
  const dir = tmpdir();
  // Deliberately created out of order and interleaved with other extensions.
  for (const name of ["2000-000002-1.json", "1000-000003-1.json", "1000-000001-1.json", "notes.txt", "ENTRY.JSON"]) {
    fs.writeFileSync(path.join(dir, name), "");
  }
  assert.deepEqual(listQueueFiles(dir, ".json"), [
    path.join(dir, "1000-000001-1.json"),
    path.join(dir, "1000-000003-1.json"),
    path.join(dir, "2000-000002-1.json"),
  ]);
  // The extension filter is exact: the uppercase ENTRY.JSON and the .txt file are both excluded.
  assert.deepEqual(listQueueFiles(dir, ".txt"), [path.join(dir, "notes.txt")]);
});

test("queueFileName orders across processes and breaks ties with seq and pid", () => {
  const name = queueFileName(1700000000000, 7, ".json");
  assert.equal(name, `1700000000000-000007-${process.pid}.json`);
  // A later stamp sorts after an earlier one lexicographically (same-width millisecond stamps).
  assert.ok(queueFileName(1700000000001, 1, ".json") > queueFileName(1700000000000, 999999, ".json"));
  // Within one stamp, the zero-padded counter keeps 10 after 9 rather than before it.
  assert.ok(queueFileName(1700000000000, 10, ".json") > queueFileName(1700000000000, 9, ".json"));
});

test("queueFileStamp round-trips queueFileName's stamp and rejects non-conforming names", () => {
  // A real queue filename parses back to the stamp that named it.
  const name = queueFileName(1700000000000, 7, ".md");
  assert.equal(queueFileStamp(name), 1700000000000);
  // Hand-placed names have no stamp under the convention — and the parse does not guess one
  // from shorter digit runs (a hand-written `2026-notes.md` is not 2026 ms after the epoch).
  assert.equal(queueFileStamp("notes.md"), null);
  assert.equal(queueFileStamp("2026-notes.md"), null);
  assert.equal(queueFileStamp("12345678901234-x.md"), null); // 14 digits: not the convention.
  assert.equal(queueFileStamp(""), null);
  // 13 digits is the convention itself: epoch ms of any instant since 2001-09-09.
  assert.equal(queueFileStamp("1700000000000-x.md"), 1700000000000);
});

test("removeQueueFile reports true for a file it removed", () => {
  const dir = tmpdir();
  const file = path.join(dir, "entry.json");
  fs.writeFileSync(file, "x");
  assert.equal(removeQueueFile(file), true);
  assert.ok(!fs.existsSync(file));
});

test("removeQueueFile reports false for a file that already vanished", () => {
  const dir = tmpdir();
  const file = path.join(dir, "entry.json");
  assert.equal(removeQueueFile(file), false);
});

test("removeQueueFile rethrows errors other than ENOENT", () => {
  const dir = tmpdir();
  assert.throws(() => removeQueueFile(dir), (err: NodeJS.ErrnoException) => {
    assert.equal(err.code, "ERR_FS_EISDIR");
    return true;
  });
});

test("listQueueFiles reads a queue path that is a regular file as an empty queue", () => {
  // A directory listing can be surprised by a path that exists but is not a directory (a
  // stale file squatting where the queue dir should be): fs.existsSync returns true for a
  // regular file, so the guard passes and readdirSync then throws ENOTDIR. The missing-
  // reads-as-empty contract covers this shape too — a non-directory is, for listing
  // purposes, no queue — so it must degrade to [] rather than throwing out of the hot
  // inbox/merge-queue listing (a stuck role instead of an empty queue).
  const dir = tmpdir();
  const squat = path.join(dir, "not-a-dir");
  fs.writeFileSync(squat, "a stale file");
  assert.deepEqual(listQueueFiles(squat, ".json"), []);
});

test("listQueueFiles rethrows an unreadable queue directory instead of reading it as empty", (t) => {
  if (runningAsRoot()) {
    t.skip("root reads any directory, so there is no EACCES to provoke");
    return;
  }
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, "1000-000001-1.json"), "");
  fs.chmodSync(dir, 0o000);
  try {
    assert.throws(() => listQueueFiles(dir, ".json"), (err: NodeJS.ErrnoException) => {
      assert.equal(err.code, "EACCES");
      return true;
    });
  } finally {
    fs.chmodSync(dir, 0o755);
  }
});

test("lowestStampName names one stamp below the listed minimum, and steps lower past a taken name", () => {
  const dir = tmpdir();
  // The minimum is 6000, so the head entry is stamp 5999 and the name carries that stamp.
  assert.equal(path.basename(lowestStampName([6000, 7000], dir, ".md")), queueFileName(5999, 0, ".md"));
  // A concurrent writer already holds 5999, so the name steps one lower rather than overwrite it.
  fs.writeFileSync(path.join(dir, queueFileName(5999, 0, ".md")), "");
  assert.equal(path.basename(lowestStampName([6000, 7000], dir, ".md")), queueFileName(5998, 0, ".md"));
});

test("lowestStampName with no listed stamps names an entry just before now", () => {
  const before = Date.now();
  const stamp = queueFileStamp(path.basename(lowestStampName([], tmpdir(), ".md")));
  const after = Date.now();
  // One below the current time: before every hand-placed name, and never later than now.
  assert.ok(stamp !== null && stamp >= before - 1 && stamp <= after - 1, `stamp ${stamp} not within [${before - 1}, ${after - 1}]`);
});

test("highestStampName names one stamp above a future maximum, not one above now", () => {
  const dir = tmpdir();
  const future = Date.now() + 60_000;
  // The queue's newest entry is a minute ahead, so the new last entry must sort after it.
  assert.equal(path.basename(highestStampName([future], dir, ".md")), queueFileName(future + 1, 0, ".md"));
});

test("highestStampName never names below now, and steps higher past a taken name", () => {
  const dir = tmpdir();
  const before = Date.now();
  // A stale maximum (year 2001) puts the new last entry at the current time, not at 1000 + 1.
  const stamp = queueFileStamp(path.basename(highestStampName([1000], dir, ".md")));
  assert.ok(stamp !== null && stamp >= before, `stamp ${stamp} is below the time ${before}`);
  // A concurrent writer holds the next name, so the name steps higher instead of overwriting.
  const future = Date.now() + 60_000;
  fs.writeFileSync(path.join(dir, queueFileName(future + 1, 0, ".md")), "");
  assert.equal(path.basename(highestStampName([future], dir, ".md")), queueFileName(future + 2, 0, ".md"));
});
