import test from "node:test";
import assert from "node:assert/strict";
import { initProject } from "../src/init/init.js";
import { freshRunnerState, saveRunnerState } from "../src/runner/runner-state.js";
import { startLocalGui } from "./fixtures/gui-fixtures.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";

// The dispatch match rule src/gui/gui-gates.ts's parseRequestTarget docblock states:
// routing compares the exact pathname, never the raw target — the route table's
// `METHOD path` key lookup in src/gui/gui-server.ts. The docblock records two matching
// bugs answered from both sides: a startsWith on the raw target answered ANY path
// prefixing a route, and an equality check on the raw target missed query strings on
// exact routes. The query side is pinned by test/gui-server-api.test.ts's history fires;
// this test pins the exact-match side — a GET that merely extends a registered route's
// pathname lands on the miss branch, and the registered route itself still answers with
// an unrelated query attached. Status codes only: the miss body's shape (plain text, the
// JSON.stringify-quoted target) is test/gui-server-miss.test.ts's landed contract, so
// the two files share no criterion.

test("gui dispatch matches the exact pathname: near-miss extensions answer 404, queries stay off the key", async () => {
  const repo = makeRepo();
  await initProject(repo, "gui route match test");
  const state = freshRunnerState("clean");
  saveRunnerState(repo, state);
  const { server, base } = await startLocalGui(repo);
  try {
    // A path that merely extends a registered route's pathname lands on the miss
    // branch: a startsWith lookup would answer each with the prefix-matching route's
    // payload instead. Each assertion failure names the offending path.
    const suffix = await fetch(base + "/api/statusx");
    assert.equal(suffix.status, 404, "/api/statusx extends /api/status — it must miss");
    const trailing = await fetch(base + "/api/status/");
    assert.equal(trailing.status, 404, "/api/status/ is a trailing-slash variant — it must miss");
    const segment = await fetch(base + "/api/run/extra");
    assert.equal(segment.status, 404, "/api/run/extra extends /api/run — it must miss");

    // The registered route itself still answers with an unrelated query attached: the
    // query is not part of the lookup key, so a lookup keyed on the raw target with the
    // query included answers 404 here.
    const queried = await fetch(base + "/api/status?x=1");
    assert.equal(queried.status, 200, "the query is not part of the lookup key");

    // Keeps serving: the exact route answers 200 after the near misses.
    const exact = await fetch(base + "/api/status");
    assert.equal(exact.status, 200);
  } finally {
    server.close();
  }
});
