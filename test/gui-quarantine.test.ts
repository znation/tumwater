import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  handleQuarantineRelease,
  handleQuarantineShow,
} from "../src/gui/gui-endpoint-commands.js";
import { loadQuarantine, quarantineTests } from "../src/review/known-flakes.js";
import { quarantinePath } from "../src/paths.js";
import { makeRepo, tmpdir } from "./fixtures/repo-fixtures.js";
import { postJson, startLocalGui } from "./fixtures/gui-fixtures.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";

// The dashboard's flake-quarantine endpoints (src/gui/gui-quarantine-commands.ts): the browser
// twins of `tumwater quarantine --release <test>` and `--show <test>`, driven the way
// test/gui-salvage.test.ts drives the salvage handlers — the real domain functions against a
// temp repo, captured through the shared fake request/response, no socket, plus one live-server
// routing test. The CLI, client-side and route-string pins leave this handler layer open: a
// wrong status, a dropped key, a skipped removal, or a route wired to the wrong handler would
// otherwise reach the operator unchallenged.
//
// The quarantine is seeded with quarantineTests, the production writer (the same call
// test/known-flakes.test.ts uses), and every expected value derives from the seeded input or
// the store read back — never from a previous response.

const RELEASED_MESSAGE = "released quarantined test: test/a.test.ts — the gate no longer excuses it";
const MISS_MESSAGE = "not in the flake quarantine: test/none.test.ts";
const NAME_REQUIRED = "a quarantined test name is required";

test("POST /api/quarantine-release removes the named quarantined test and answers ok:true naming it", async () => {
  const root = tmpdir();
  // The production writer records the test with its failing output, so the store starts with
  // exactly the one seeded entry.
  assert.deepEqual(quarantineTests(root, ["test/a.test.ts"], "boom a"), ["test/a.test.ts"]);
  assert.equal(loadQuarantine(root).length, 1);
  const { captured, data } = await captureJson((res) =>
    handleQuarantineRelease(fakeReq(JSON.stringify({ test: "test/a.test.ts" })), res, root),
  );
  assert.equal(captured.status, 200);
  assert.deepEqual(data, { ok: true, message: RELEASED_MESSAGE });
  // The real store, read back: the entry is gone, not just answered for. A handler that
  // replied ok:true without removing the entry fails here.
  assert.deepEqual(loadQuarantine(root), []);
});

test("POST /api/quarantine-release for a name not quarantined answers ok:false and writes nothing", async () => {
  const root = tmpdir();
  quarantineTests(root, ["test/a.test.ts"], "boom a");
  const before = fs.readFileSync(quarantinePath(root), "utf8");
  const { captured, data } = await captureJson((res) =>
    handleQuarantineRelease(fakeReq(JSON.stringify({ test: "test/none.test.ts" })), res, root),
  );
  assert.equal(captured.status, 200);
  assert.deepEqual(data, { ok: false, message: MISS_MESSAGE });
  // A miss is a no-op on the store: the file is byte-identical to before the call.
  assert.equal(fs.readFileSync(quarantinePath(root), "utf8"), before);
});

test("POST /api/quarantine-release answers 400 for a missing, empty or non-string test and leaves the store untouched", async () => {
  const root = tmpdir();
  quarantineTests(root, ["test/a.test.ts"], "boom a");
  const before = fs.readFileSync(quarantinePath(root), "utf8");
  // The three shapes the handler's own check rejects: the key absent, the key empty, the key
  // present but not a string.
  for (const body of ["{}", JSON.stringify({ test: "" }), JSON.stringify({ test: 7 })]) {
    const { captured, data } = await captureJson((res) =>
      handleQuarantineRelease(fakeReq(body), res, root),
    );
    assert.equal(captured.status, 400, `body ${body} must answer 400`);
    assert.deepEqual(data, { error: NAME_REQUIRED });
  }
  // A body that is valid JSON but not an object never reaches the handler's own check: the
  // shared reader (readPostBody → readJsonObject) answers its own 400, naming the shape.
  const notObject = await captureJson((res) => handleQuarantineRelease(fakeReq("[1]"), res, root));
  assert.equal(notObject.captured.status, 400);
  assert.deepEqual(notObject.data, { error: "body must be a JSON object like {}" });
  // Every rejected body left the store untouched: one byte-identical file at the end.
  assert.equal(fs.readFileSync(quarantinePath(root), "utf8"), before);
});

test("GET /api/quarantine-show answers the rendered detail of a quarantined test, addressed by its path", async () => {
  const root = tmpdir();
  quarantineTests(root, ["test/a.test.ts"], "boom a");
  const { captured, data } = await captureJson((res) =>
    handleQuarantineShow(new URLSearchParams({ test: "test/a.test.ts" }), res, root),
  );
  assert.equal(captured.status, 200);
  const body = data as { position: number; test: string; text: string };
  // The single seeded entry holds position 1 — the oldest-first numbering of the shared
  // quarantineRows sort — and the reply echoes the path it was addressed by.
  assert.equal(body.position, 1);
  assert.equal(body.test, "test/a.test.ts");
  // The text is renderQuarantineDetail's output for the entry: the whole test path on the
  // first line (never squashed, unlike the list row), the flake count, the filed-bug state,
  // and the seeded failing output verbatim under its "failing output:" line — the same
  // content `tumwater quarantine --show 1` prints, so browser and CLI cannot drift.
  const lines = body.text.split("\n");
  assert.equal(lines[0], "quarantined test 1: test/a.test.ts");
  assert.match(lines[1] ?? "", /^first seen \S+ ago, last seen \S+ ago, 1 flake$/);
  assert.equal(lines[2], "not filed");
  assert.ok(lines.includes("failing output:"));
  assert.ok(lines.includes("boom a"));
});

test("GET /api/quarantine-show answers ok:false for a name not quarantined and 400 for a missing or empty test", async () => {
  const root = tmpdir();
  quarantineTests(root, ["test/a.test.ts"], "boom a");
  const miss = await captureJson((res) =>
    handleQuarantineShow(new URLSearchParams({ test: "test/none.test.ts" }), res, root),
  );
  assert.equal(miss.captured.status, 200);
  assert.deepEqual(miss.data, { ok: false, message: MISS_MESSAGE });
  // The read is addressed by path, so a wrong or absent path is a client error, not a miss:
  // an empty `test` and a missing `test` both answer the shared 400.
  for (const query of [new URLSearchParams(), new URLSearchParams({ test: "" })]) {
    const bad = await captureJson((res) => handleQuarantineShow(query, res, root));
    assert.equal(bad.captured.status, 400);
    assert.deepEqual(bad.data, { error: NAME_REQUIRED });
  }
});

test("GET /api/quarantine-show reads the store without creating it: an absent quarantine.json answers the miss and stays absent", async () => {
  const root = tmpdir();
  assert.equal(fs.existsSync(quarantinePath(root)), false);
  const { captured, data } = await captureJson((res) =>
    handleQuarantineShow(new URLSearchParams({ test: "test/any.test.ts" }), res, root),
  );
  assert.equal(captured.status, 200);
  assert.deepEqual(data, { ok: false, message: "not in the flake quarantine: test/any.test.ts" });
  // The read-only claim: no quarantine file was created by answering.
  assert.equal(fs.existsSync(quarantinePath(root)), false);
});

test("the live server routes POST /api/quarantine-release to the release handler", async () => {
  const repo = makeRepo();
  quarantineTests(repo, ["test/a.test.ts"], "boom a");
  const { server, base } = await startLocalGui(repo);
  try {
    const res = await postJson(base, "/api/quarantine-release", { test: "test/a.test.ts" });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean; message: string };
    // The ok:true reply naming the test: the route reached the release handler (the show
    // handler has no POST twin, and a wrong mapping would answer 404 or a miss body).
    assert.equal(body.ok, true);
    assert.equal(body.message, RELEASED_MESSAGE);
    // And the removal is real over the socket: the store reads the test back absent.
    assert.deepEqual(loadQuarantine(repo), []);
  } finally {
    server.close();
  }
});
