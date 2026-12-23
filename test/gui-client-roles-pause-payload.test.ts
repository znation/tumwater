import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { handlePauseRole } from "../src/gui/gui-team-commands.js";
import { buildGuiRoutes } from "../src/gui/gui-routes.js";
import { initProject } from "../src/init/init.js";
import { pausedRolesPath } from "../src/paths.js";
import { runnerPaused } from "../src/roles/runner-ids.js";
import { captureJson, fakeReq, type Captured } from "./fakes/fake-res.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { readJson } from "./helpers/json-read.js";
import { clientScope, type RecordedAsk } from "./helpers/gui-client-scope.js";

// The Roles card's row pause controls' POST seam, joined both ways: the bodies rowAction
// records through the row-action rig are fed into the very handlePauseRole the live server
// routes POST /api/pause-role to (src/gui/gui-routes.ts), and the documents those handlers
// serve are answered back into the rig so the real postAction paints the flash from the
// served changed-state. The two halves are each pinned in isolation elsewhere — the client's
// recorded asks against hand-built { ok, changed } answers (test/gui-client.test.ts), the
// handler through the live server with hand-built bodies (test/gui-operator.test.ts) — so a
// one-sided shape change would leave every suite green while the row controls silently
// degrade: renaming `paused` on either side answers 400 on every ask, renaming `forSeconds`
// in the body build posts a deadlineless timed pause, renaming `changed` in the served
// document paints the wrong state sentence, and renaming the path string deadens the row's
// controls at runtime. This file reddens instead. It creates no src change and edits no
// existing file.

interface PauseRoleFns {
  rowAction(action: string, role: string, forSeconds?: number): Promise<void>;
  rolePauseMenuOpen(role: string): boolean;
}

interface PauseRoleDoc {
  ok: boolean;
  changed: boolean;
  paused: boolean;
  until?: number;
}

// The row-action rig test/gui-client.test.ts's pause pin already uses: the format, err-message,
// post-action and row-actions regions, exporting rowAction and rolePauseMenuOpen, with the
// same injection set — so the real postAction and flashError run over a record-and-answer
// postJson stand-in and a showFlash recorder.
function rolesPauseScope(inject: Record<string, unknown>): PauseRoleFns {
  return clientScope<PauseRoleFns>(
    ["format", "err-message", "post-action", "row-actions"],
    ["rowAction", "rolePauseMenuOpen"],
    {
      closeMenus: () => {},
      refresh: () => {},
      rerender: () => {},
      setTarget: () => {},
      focusComposer: () => {},
      setTimeout: () => 0,
      ...inject,
    },
  );
}

// The payload-seam serve idiom: the recorded body through fakeReq(JSON.stringify(body)) into
// the very handler the route table names, over captureJson.
function servePauseRole(
  root: string,
  body: unknown,
): Promise<{ captured: Captured; data: PauseRoleDoc }> {
  return captureJson((res) => handlePauseRole(fakeReq(JSON.stringify(body)), res, root)) as
    Promise<{ captured: Captured; data: PauseRoleDoc }>;
}

// A makeRepo + initProject root — the gui-operator pause-role pin's seed — fresh per test.
async function pauseRoleRoot(): Promise<string> {
  const repo = makeRepo();
  await initProject(repo, "gui roles pause payload test");
  return repo;
}

// The refusal mutations of the recorded bodies, the way the failures-release file mutates its
// hit body: the pause body with `paused` dropped (requirePausedFlag's 400), the resume body
// with forSeconds added (pauseForSecondsMs's 400), and the pause body's role replaced with an
// unconfigured id (requireRole's 400). Each stand-in answers the mutated body through the
// handler and rejects non-2xx with apiError's wrapper — "path failed: HTTP <status> — <error>",
// the shape the live postJson path throws and postAction's catch paints through flashError.
type RefusalMutation = (body: Record<string, unknown>) => Record<string, unknown>;

const DROP_PAUSED: RefusalMutation = (body) => {
  const { paused: _paused, ...rest } = body;
  return rest;
};
const ADD_SECONDS: RefusalMutation = (body) => ({ ...body, forSeconds: 60 });
const UNKNOWN_ROLE: RefusalMutation = (body) => ({ ...body, role: "nope" });

// A fresh seeded root per refusal arm: the mutated body must answer 400 with no marker written,
// and a fresh root keeps that reading unambiguous (the prior arm's marker cannot bleed in).
async function refusalScope(
  mutation: RefusalMutation,
): Promise<{ asks: RecordedAsk[]; flashes: string[]; scope: PauseRoleFns; root: string }> {
  const asks: RecordedAsk[] = [];
  const flashes: string[] = [];
  const root = await pauseRoleRoot();
  const scope = rolesPauseScope({
    postJson: async (path: string, body: unknown): Promise<unknown> => {
      asks.push({ path, body });
      const served = await servePauseRole(root, mutation(body as Record<string, unknown>));
      const detail = (served.data as { error?: unknown }).error;
      throw new Error(path + " failed: HTTP " + served.captured.status + " — " + String(detail));
    },
    showFlash: (message: string): void => { flashes.push(message); },
  });
  return { asks, flashes, scope, root };
}

test("the row's pause arms record the asks the route table names, and handlePauseRole answers them over a seeded root", async () => {
  const root = await pauseRoleRoot();
  const asks: RecordedAsk[] = [];
  const scope = rolesPauseScope({
    postJson: async (path: string, body: unknown): Promise<unknown> => {
      asks.push({ path, body });
      return { ok: true, changed: true };
    },
    showFlash: () => {},
  });

  // The five arms in drive order. The chooser-open arm posts nothing and leaves the menu open.
  await scope.rowAction("pause", "feature");
  await scope.rowAction("resume", "feature");
  await scope.rowAction("pause-for", "feature", 3600);
  await scope.rowAction("pause-for", "feature", 0);
  await scope.rowAction("pause-for", "feature");
  assert.equal(asks.length, 4, "the chooser-open arm records no ask");
  assert.equal(scope.rolePauseMenuOpen("feature"), true, "the chooser-open arm leaves the menu open");

  // Each arm records exactly the ask the route table names: an explicit target state, the
  // deadline only when positive (timed = pause-for && forSeconds > 0).
  assert.deepEqual(asks[0], { path: "/api/pause-role", body: { role: "feature", paused: true } });
  assert.deepEqual(asks[1], { path: "/api/pause-role", body: { role: "feature", paused: false } });
  assert.deepEqual(asks[2], { path: "/api/pause-role", body: { role: "feature", paused: true, forSeconds: 3600 } });
  assert.deepEqual(asks[3], { path: "/api/pause-role", body: { role: "feature", paused: true } },
    "the standing choice posts no forSeconds field");

  // The route-key join: every recorded path is a POST lookup key of buildGuiRoutes's table.
  const routes = buildGuiRoutes(root, null);
  for (const ask of asks) {
    assert.ok(Object.hasOwn(routes, "POST " + ask.path), `the route table names ${ask.path}`);
  }

  // The recorded bodies through the very handler the route table names, in drive order. The
  // expected documents are hand-written from handlePauseRole's sendJson and the pauseRole/
  // resumeRunnerKeys return contracts — never copied from the code's output.
  const pauseHit = await servePauseRole(root, asks[0].body);
  assert.equal(pauseHit.captured.status, 200);
  assert.deepEqual(pauseHit.data, { ok: true, changed: true, paused: true });
  assert.deepEqual(readJson<{ roles: string[] }>(pausedRolesPath(root)).roles, ["feature-1"],
    "the pause writes the row's pause key — instance 1's own, not the whole-role bare id");

  const rePause = await servePauseRole(root, asks[0].body);
  assert.equal(rePause.captured.status, 200);
  assert.deepEqual(rePause.data, { ok: true, changed: false, paused: true }, "re-pausing is idempotent");
  assert.deepEqual(readJson<{ roles: string[] }>(pausedRolesPath(root)).roles, ["feature-1"],
    "the idempotent repeat leaves one marker entry");

  const resumeHit = await servePauseRole(root, asks[1].body);
  assert.equal(resumeHit.captured.status, 200);
  assert.deepEqual(resumeHit.data, { ok: true, changed: true, paused: false });
  assert.equal(fs.existsSync(pausedRolesPath(root)), false, "the last removal deletes the marker");

  const reResume = await servePauseRole(root, asks[1].body);
  assert.equal(reResume.captured.status, 200);
  assert.deepEqual(reResume.data, { ok: true, changed: false, paused: false }, "re-resuming is idempotent");

  const before = Date.now();
  const timed = await servePauseRole(root, asks[2].body);
  const after = Date.now();
  assert.equal(timed.captured.status, 200);
  assert.equal(timed.data.ok, true);
  assert.equal(timed.data.changed, true);
  assert.equal(timed.data.paused, true);
  assert.ok(typeof timed.data.until === "number", "the timed ask serves a deadline");
  assert.ok(timed.data.until! >= before + 3_600_000 && timed.data.until! <= after + 3_600_000,
    "until is the posted seconds ahead, within the call's window");
  assert.equal(readJson<{ until: number }>(pausedRolesPath(root)).until, timed.data.until,
    "the marker carries the served deadline");

  // The refusal bodies mutate the recorded bodies the way the failures-release file mutates its
  // hit body: each answers 400 with the handler's own wording and writes no marker.
  const markerBefore = fs.readFileSync(pausedRolesPath(root), "utf8");
  const refusals: Array<[Record<string, unknown>, (err: string) => void]> = [
    [DROP_PAUSED(asks[0].body as Record<string, unknown>),
      (err) => assert.equal(err, "paused must be a boolean")],
    [ADD_SECONDS(asks[1].body as Record<string, unknown>),
      (err) => assert.equal(err, "forSeconds only applies when pausing (paused: true)")],
    [UNKNOWN_ROLE(asks[0].body as Record<string, unknown>),
      (err) => assert.ok(err.startsWith('unknown role "nope" (valid ids: '), err)],
  ];
  for (const [body, checkError] of refusals) {
    const bad = await servePauseRole(root, body);
    assert.equal(bad.captured.status, 400, JSON.stringify(body));
    checkError((bad.data as unknown as { error: string }).error);
    assert.equal(fs.readFileSync(pausedRolesPath(root), "utf8"), markerBefore,
      "the refusal writes no marker");
  }
});

test("the served documents answer back into the rig, and the painted flash reads the served changed-state", async () => {
  const root = await pauseRoleRoot();
  // Record the six drive arms' asks, then serve each recorded body: the five-arm chain on one
  // root in drive order (so the re-pause reads the first pause's marker and the resume arms
  // lift it), and the standing arm on a fresh root — its row shows Pause, so its standing
  // pause is a fresh join and serves changed: true.
  const asks: RecordedAsk[] = [];
  const recordScope = rolesPauseScope({
    postJson: async (path: string, body: unknown): Promise<unknown> => {
      asks.push({ path, body });
      return { ok: true, changed: true };
    },
    showFlash: () => {},
  });
  await recordScope.rowAction("pause", "feature");
  await recordScope.rowAction("pause", "feature");
  await recordScope.rowAction("resume", "feature");
  await recordScope.rowAction("resume", "feature");
  await recordScope.rowAction("pause-for", "feature", 3600);
  await recordScope.rowAction("pause-for", "feature", 0);
  assert.equal(asks.length, 6);

  const served: PauseRoleDoc[] = [];
  for (const ask of asks.slice(0, 5)) served.push((await servePauseRole(root, ask.body)).data);
  const standing = await servePauseRole(await pauseRoleRoot(), asks[5]!.body);
  assert.deepEqual(standing.data, { ok: true, changed: true, paused: true },
    "the standing choice on a live row is a fresh join");
  served.push(standing.data);

  // Answer the served documents back into the rig's postJson, in drive order: each arm re-fires
  // and the real postAction paints the flash from the served document — the changed branch
  // reads `changed` off the served document, so a renamed or dropped field paints the wrong
  // sentence here rather than silently deadening the control.
  const flashes: string[] = [];
  const reFired: RecordedAsk[] = [];
  const queue = [...served];
  const answerScope = rolesPauseScope({
    postJson: async (path: string, body: unknown): Promise<unknown> => {
      reFired.push({ path, body });
      return queue.shift();
    },
    showFlash: (message: string): void => { flashes.push(message); },
  });
  await answerScope.rowAction("pause", "feature");
  await answerScope.rowAction("pause", "feature");
  await answerScope.rowAction("resume", "feature");
  await answerScope.rowAction("resume", "feature");
  await answerScope.rowAction("pause-for", "feature", 3600);
  await answerScope.rowAction("pause-for", "feature", 0);
  assert.deepEqual(reFired, asks, "the answer-back re-fires the same asks");
  assert.equal(queue.length, 0, "every drive consumed its served document");
  assert.deepEqual(flashes, [
    "feature paused — it starts no new runs",
    "feature was already paused",
    "feature resumed",
    "feature was not paused",
    "feature paused for 1h",
    "feature paused — it starts no new runs",
  ]);
  assert.ok(flashes.every((f) => !f.includes("undefined")), "no flash reads a dropped field");

  // The refusal arms: the stand-in answers the mutated body through the handler and rejects
  // non-2xx with apiError's wrapper, so postAction's catch paints "error: " + the sentence
  // through flashError — the wrapper shape test/gui-client-restart-payload.test.ts mirrors.
  const pausedMissing = await refusalScope(DROP_PAUSED);
  await pausedMissing.scope.rowAction("pause", "feature");
  assert.deepEqual(pausedMissing.asks, [{ path: "/api/pause-role", body: { role: "feature", paused: true } }]);
  assert.deepEqual(pausedMissing.flashes,
    ["error: /api/pause-role failed: HTTP 400 — paused must be a boolean"]);
  assert.equal(fs.existsSync(pausedRolesPath(pausedMissing.root)), false, "the refusal wrote no marker");

  const resumeTimed = await refusalScope(ADD_SECONDS);
  await resumeTimed.scope.rowAction("resume", "feature");
  assert.deepEqual(resumeTimed.flashes,
    ["error: /api/pause-role failed: HTTP 400 — forSeconds only applies when pausing (paused: true)"]);
  assert.equal(fs.existsSync(pausedRolesPath(resumeTimed.root)), false, "the refusal wrote no marker");

  const unknown = await refusalScope(UNKNOWN_ROLE);
  await unknown.scope.rowAction("pause", "feature");
  assert.equal(unknown.flashes.length, 1);
  const unknownFlash = unknown.flashes[0]!;
  assert.ok(unknownFlash.startsWith(
    'error: /api/pause-role failed: HTTP 400 — unknown role "nope" (valid ids: '),
    unknownFlash);
  assert.equal(fs.existsSync(pausedRolesPath(unknown.root)), false, "the refusal wrote no marker");
});

test("the instance-1 row's pause writes the instance's own pause key and leaves sibling rows running", async () => {
  // The Roles card paints one row per runner (feature, feature #2, feature #3), so the
  // instance-1 row's Pause pauses that runner alone: under the default three instances the
  // marker key is `feature-1` (instancePauseKey, src/roles/runner-ids.ts — the same key the
  // streak gate writes, src/gates/gate-polls.ts), never the bare `feature` whole-role key,
  // which runnerPaused reads as pausing every sibling. The row's Resume lifts the key its
  // own Pause wrote; a sibling row and a single-runner role keep their own keys.
  const root = await pauseRoleRoot();
  const hit = await servePauseRole(root, { role: "feature", paused: true });
  assert.equal(hit.captured.status, 200);
  assert.deepEqual(hit.data, { ok: true, changed: true, paused: true });
  const marker = readJson<{ roles: string[] }>(pausedRolesPath(root)).roles;
  assert.deepEqual(marker, ["feature-1"],
    "instance 1 pauses under its own key, not the whole-role bare id");
  const paused = new Set(marker);
  assert.equal(runnerPaused(paused, "feature"), true, "the paused row itself reads paused");
  assert.equal(runnerPaused(paused, "feature-2"), false, "instance 2 keeps running");
  assert.equal(runnerPaused(paused, "feature-3"), false, "instance 3 keeps running");

  const resumed = await servePauseRole(root, { role: "feature", paused: false });
  assert.equal(resumed.captured.status, 200);
  assert.deepEqual(resumed.data, { ok: true, changed: true, paused: false });
  assert.equal(fs.existsSync(pausedRolesPath(root)), false, "the last removal deletes the marker");

  const sibling = await pauseRoleRoot();
  const sibHit = await servePauseRole(sibling, { role: "feature-2", paused: true });
  assert.equal(sibHit.captured.status, 200);
  assert.deepEqual(readJson<{ roles: string[] }>(pausedRolesPath(sibling)).roles, ["feature-2"],
    "a sibling row writes its own id");

  const single = await pauseRoleRoot();
  const cfgFile = path.join(single, "tumwater.json");
  const cfg = readJson<{ roles: Record<string, { instances?: number }> }>(cfgFile);
  cfg.roles.feature!.instances = 1;
  fs.writeFileSync(cfgFile, JSON.stringify(cfg));
  const singleHit = await servePauseRole(single, { role: "feature", paused: true });
  assert.equal(singleHit.captured.status, 200);
  assert.deepEqual(readJson<{ roles: string[] }>(pausedRolesPath(single)).roles, ["feature"],
    "a single runner pauses under its bare id — no siblings, no -1 key");
});
