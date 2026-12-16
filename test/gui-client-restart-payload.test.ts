// The dashboard's payload-to-render seam for the build-stale alert's `Restart` button — the
// run-act region's act === "restart" branch in src/ui/gui/gui-client-run-act.ts, whose
// postAction("/api/restart", {}, …) is the button's one ask — fed into the very handleRestart
// the live server routes POST /api/restart to (src/gui/gui-routes.ts), over three roots: the
// live arm (a seeded team whose published build is stale), the fresh-build arm (the
// staleness gate's 409 refusal) and the not-live arm (the marker waiting for the next start's
// first poll). Each half is pinned elsewhere and never joined: the served side
// self-referentially in test/gui-endpoints.test.ts's three handleRestart pins (their own
// seeds, regex-matched messages), the button's rendering in test/gui-client-payload.test.ts's
// stale-build alerts pin and test/gui-client-sidebar.test.ts, and the client's ask by no
// recorded ask at all — so renaming "/api/restart" in the branch's postAction call leaves the
// recorded ask and the route table disagreeing with every suite green, and rewording
// requestRestart's confirmation or its staleness-gate error degrades the flash or the 409
// with every suite green — the served pins read the served document's own fields and move
// with the rename, and no pin reads the button's flash off the client's own ask. This file
// reddens instead. It edits no src file: the run-act region is already extracted by
// clientScope and handleRestart is already the handler the route table names.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { handleRestart } from "../src/gui/gui-endpoint-commands.js";
import { orchestratorStatePath, restartRequestPath } from "../src/paths.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { readJson } from "./helpers/json-read.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";
import { clientScope } from "./helpers/gui-client-scope.js";

// The three served documents, deep-equalled against the exact sentences requestRestart's
// three arms return — not regex fragments, so a reworded confirmation or flipped staleness
// gate reddens here: the live confirmation, the freshness refusal, the not-live confirmation.
const LIVE_DOC = {
  ok: true,
  message:
    "restart requested — the running team applies it within ~2s" +
    " (the restart cooldown is waived; a blocked restart still blocks)",
};
const FRESH_DOC = { error: "no update is waiting — tumwater is current with main" };
const NOT_LIVE_DOC = {
  ok: true,
  message: "restart requested — takes effect on the next `tumwater start` (tumwater is not running)",
};
// The branch's bare fallback wording — never a success flash: the served documents' own
// messages always answer it.
const FALLBACK = "Restart requested — tumwater applies it within one poll";

/** One recorded ask: the path the branch posted and the body it posted. */
interface RestartAsk {
  path: string;
  body: unknown;
}

interface RestartRig {
  asks: RestartAsk[];
  flashes: string[];
  state: { doc: unknown };
  run(): void;
}

/** The run-act rig: the boot pin's chain — clientScope(["run-act"], ["runAct"], stands) with
 * the showFlash/postAction stand-in injection set — with the postAction stand-in recording
 * { path, body } and answering from the state doc the test sets per arm. The stand-in mirrors
 * the core postAction's two branches: a 2xx answer paints done(doc) through the region's own
 * serverMessage(d) ?? fallback callback; a refusal — the served { error } document, which the
 * page's postJson turns into apiError's thrown "path failed: HTTP 409 — error" — paints
 * flashError's "error: " form, so the answer-back rig reads the served document like the page
 * does. */
function restartScope(): RestartRig {
  const asks: RestartAsk[] = [];
  const flashes: string[] = [];
  const state: { doc: unknown } = { doc: {} };
  const scope = clientScope<{ runAct(act: string, arg: string): void }>(
    ["run-act"],
    ["runAct"],
    {
      showFlash: (m: string) => void flashes.push(m),
      postAction: (path: string, body: unknown, done: (d: unknown) => string) => {
        asks.push({ path, body });
        const d = state.doc;
        const error = (d as { error?: unknown } | null)?.error;
        if (typeof error === "string") {
          flashes.push("error: " + path + " failed: HTTP 409 — " + error);
          return;
        }
        flashes.push(done(d));
      },
    },
  );
  return { asks, flashes, state, run: () => scope.runAct("restart", "") };
}

/** Seed an orchestrator info file whose pid is this test process (alive, by definition) with
 * the given published build — the staleness requestRestart consults (the seedTeam pattern of
 * test/gui-endpoints.test.ts). */
function seedTeam(root: string, build: Record<string, unknown>): void {
  writeFileDeep(orchestratorStatePath(root), JSON.stringify({ pid: process.pid, build }));
}

const staleBuild = { sha: "a".repeat(40), builtAt: 1, stale: true, aheadCommits: 3 };
const freshBuild = { sha: "a".repeat(40), builtAt: 1, stale: false };

/** The recorded body through fakeReq(JSON.stringify(body)) into the very handleRestart the
 * live server routes POST /api/restart to (the serveRestart pattern of the endpoint pins). */
function serveRestart(root: string, body: unknown) {
  return captureJson((res) => handleRestart(fakeReq(JSON.stringify(body)), res, root));
}

const messageOf = (data: unknown): string => (data as { message: string }).message;
const errorOf = (data: unknown): string => (data as { error: string }).error;

test("the build-stale alert's recorded ask drives handleRestart across the live, fresh-build and not-live arms", async () => {
  const root = makeRepo();
  seedTeam(root, staleBuild);
  const rig = restartScope();
  rig.run();
  // Pass 1 (record): the branch's one ask, exactly the shape the handler's front half reads.
  assert.deepEqual(rig.asks, [{ path: "/api/restart", body: {} }]);

  // Pass 2, arm 1 (live + stale): the serve call's clock brackets the marker's at, and the
  // served document deep-equals the confirmation requestRestart returns while the team is
  // alive and its published build is stale.
  const before = Date.now();
  const liveDoc = await serveRestart(root, rig.asks[0]!.body);
  const after = Date.now();
  assert.equal(liveDoc.captured.status, 200);
  assert.deepEqual(liveDoc.data, LIVE_DOC);
  const marker = readJson<{ at: number }>(restartRequestPath(root));
  assert.equal(typeof marker.at, "number", "the marker carries an at");
  assert.ok(marker.at >= before && marker.at <= after, "the marker's at rides the serve call's clock");

  // Pass 2, arm 2 (fresh build): the same root reseeded with a non-stale build. The live
  // arm's marker is removed first so "the refusal writes nothing" stays observable on the
  // shared root — the staleness gate itself must not touch the path.
  fs.rmSync(restartRequestPath(root), { force: true });
  seedTeam(root, freshBuild);
  const freshDoc = await serveRestart(root, rig.asks[0]!.body);
  assert.equal(freshDoc.captured.status, 409);
  assert.deepEqual(freshDoc.data, FRESH_DOC);
  assert.equal(fs.existsSync(restartRequestPath(root)), false, "the staleness gate writes no marker");

  // Pass 2, arm 3 (not-live): a bare root with no orchestrator state file — the marker is
  // written harmlessly, waiting for the next start's first poll.
  const bare = makeRepo();
  const notLiveDoc = await serveRestart(bare, rig.asks[0]!.body);
  assert.equal(notLiveDoc.captured.status, 200);
  assert.deepEqual(notLiveDoc.data, NOT_LIVE_DOC);
  assert.equal(
    fs.existsSync(restartRequestPath(bare)),
    true,
    "the not-live press writes the marker for the next start",
  );
});

test("the rig's flashes read the served documents verbatim — the bare fallback never the success flash", async () => {
  const root = makeRepo();
  seedTeam(root, staleBuild);
  const record = restartScope();
  record.run();
  const body = record.asks[0]!.body;
  const liveDoc = await serveRestart(root, body);
  seedTeam(root, freshBuild);
  const freshDoc = await serveRestart(root, body);
  const notLiveDoc = await serveRestart(makeRepo(), body);

  // Pass 3 (answer-back): the served documents themselves — not hand-built literals — paint
  // the flashes, each off its own arm's ask.
  const answer = restartScope();
  answer.state.doc = liveDoc.data;
  answer.run();
  assert.deepEqual(answer.asks.at(-1), { path: "/api/restart", body: {} });
  assert.equal(answer.flashes.at(-1), messageOf(liveDoc.data), "the live confirmation verbatim");

  answer.state.doc = freshDoc.data;
  answer.run();
  assert.equal(
    answer.flashes.at(-1),
    "error: /api/restart failed: HTTP 409 — " + errorOf(freshDoc.data),
    "the refusal paints in the boot pin's error form, off the served error",
  );

  answer.state.doc = notLiveDoc.data;
  answer.run();
  assert.equal(answer.flashes.at(-1), messageOf(notLiveDoc.data), "the not-live confirmation verbatim");

  // The success flashes carry what the bare fallback lacks — the "~2s" pickup window and the
  // not-running clause — and never collapse to the fallback wording.
  assert.ok(
    messageOf(liveDoc.data).includes("within ~2s"),
    "the live message names the pickup window the fallback lacks",
  );
  assert.ok(
    messageOf(notLiveDoc.data).includes("tumwater is not running"),
    "the not-live message names the dormant team the fallback lacks",
  );
  assert.ok(!answer.flashes.includes(FALLBACK), "the bare fallback never the whole flash");
});
