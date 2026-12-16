// The dashboard's payload-to-render seam for the role drawer's six config editors — the daily
// cap, min-run-interval, parallel-instances, standing-instructions, quiet-hours and
// model-overrides save arms — the asks the arms actually post, fed into the very handlers the
// live server routes them to (handleRoleCap, handleRoleInterval, handleRoleInstances,
// handleRoleInstructions, handleRoleQuietHours and handleRoleModel, named by
// src/gui/gui-routes.ts), and the documents those handlers serve answered back into the flash
// the client paints. Each half is pinned in isolation elsewhere — the client side against
// hand-built replies (test/gui-client-boot.test.ts's six editor pins), the served side against
// hand-built bodies over serveRole* (test/gui-endpoints.test.ts) — so a one-sided shape change
// leaves every suite green while the drawer's config path degrades: renaming `maxDailyCostUsd`
// in cap-save's body build or in handleRoleCap's body read posts a body the handler answers 400
// "maxDailyCostUsd required" on every cap save and the per-role cap never writes; renaming
// `minRunIntervalSeconds`, `instances`, `text`, `window` or the model body's four field names on
// either side 400s that editor's every save the same way; renaming a "/api/role-*" path string
// leaves the recorded asks and the route table disagreeing; renaming `message` in a serving
// handler's sendJson (or `message` in serverMessage's read) degrades every flash of that editor
// to the client's fallback wording; dropping `unchanged` from unchangedFlag's spread into
// handleRoleCap's 200 leaves the no-op cap save flashing "Daily cap set to $2" where the
// operator should see "Daily cap unchanged". This file reddens instead. It creates no src
// change and edits no existing file.

import test from "node:test";
import assert from "node:assert/strict";
import type http from "node:http";
import {
  handleRoleCap,
  handleRoleInterval,
  handleRoleInstances,
  handleRoleInstructions,
  handleRoleModel,
  handleRoleQuietHours,
} from "../src/gui/gui-endpoint-commands.js";
import { configPath } from "../src/paths.js";
import { writeJsonFile } from "../src/files/json-files.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { readJson } from "./helpers/json-read.js";
import { byId, clientScope } from "./helpers/gui-client-scope.js";

interface RunActFns {
  runAct(act: string, arg: string): void;
}

/** One recorded ask: the path the save arm posted and the body it posted. */
interface RoleAsk {
  path: string;
  body: unknown;
}

// The run-act rig test/gui-client-boot.test.ts's six editor pins build — clientScope over
// ["run-act"] handing back runAct — with the union of the six save arms' injection set: `$`
// over the element records, the six editor close objects, inert loadDrawerRole/showFlash
// stand-ins (the save arms call them; no assertion here reads them), and the posts-recording
// postAction that answers the mutable `reply` through the arm's done callback and records the
// returned string as the painted flash. The save arms read no drawerRole; the *-edit acts that
// seed the editors stay out of scope.
function roleConfigScope(): {
  scope: RunActFns;
  asks: RoleAsk[];
  flashes: string[];
  els: Record<string, unknown>;
  state: { reply: unknown };
} {
  const asks: RoleAsk[] = [];
  const flashes: string[] = [];
  const els: Record<string, unknown> = {};
  const state: { reply: unknown } = { reply: {} };
  const scope = clientScope<RunActFns>(
    ["run-act"], ["runAct"],
    {
      $: byId(els),
      // The cap guard lives in the operator blob (shared-operator region), which this scope
      // does not load, so it stands in for it: the number for a plain-decimal field, undefined
      // otherwise. The guard's own wording is pinned where the real one runs
      // (test/gui-client.test.ts, capFieldValue).
      capFieldValue: (input: { value: string; validity: { badInput: boolean } }) => {
        if (input.validity.badInput || !/^[\d.]+$/.test(input.value)) return undefined;
        return Number(input.value);
      },
      fmtCap: (n: number) => "$" + n.toFixed(2).replace(/\.00$/, ""),
      capEdit: { close: () => {} },
      intervalEdit: { close: () => {} },
      instancesEdit: { close: () => {} },
      instructionsEdit: { close: () => {} },
      quietEdit: { close: () => {} },
      modelEdit: { close: () => {} },
      loadDrawerRole: () => {},
      // typedNumberValue flashes through showFlash when a guard refuses; no arm here types a
      // bad field, so the stand-in stays inert — a fired guard would post no ask and the
      // recorded-ask deep-equal would redden anyway.
      showFlash: () => {},
      postAction: (path: string, body: unknown, done: (d: unknown) => string) => {
        asks.push({ path, body });
        // postAction toasts the callback's message — record it as the flash.
        flashes.push(done(state.reply));
      },
    },
  );
  return { scope, asks, flashes, els, state };
}

// The serve idiom of test/gui-endpoints.test.ts's role-editor pins: the recorded ask's exact
// body through fakeReq(JSON.stringify(body)) into the handler over captureJson.
function serveRole(
  handler: (req: http.IncomingMessage, res: http.ServerResponse, root: string) => Promise<void>,
  root: string,
  body: unknown,
) {
  return captureJson((res) => handler(fakeReq(JSON.stringify(body)), res, root));
}

/** The five message-serving handlers' 200 fields the heading names: ok, role and message. */
function docFields(data: unknown): { ok: unknown; role: unknown; message: unknown } {
  const d = data as { ok?: unknown; role?: unknown; message?: unknown };
  return { ok: d.ok, role: d.role, message: d.message };
}

/** The shared role root's shape as read back: the per-role keys and the quiet-window map. */
interface RoleDisk {
  roles?: Record<string, Record<string, unknown>>;
  quietHoursPerRole?: Record<string, unknown>;
}

// The eight save drives, in the heading's order: the cap set then the same editor repeated for
// the unchanged arm, the interval set then the same editor's empty-input clear, then instances,
// instructions, quiet hours and the model set with only the model box filled. Each arm's
// `fields` sets the element records its input ids read through.
function armDrives(els: Record<string, unknown>): Array<{ act: string; arg: string; fields: () => void }> {
  return [
    { act: "cap-save", arg: "clean", fields: () => { els.capeditinput = { value: "2", validity: { badInput: false } }; } },
    { act: "cap-save", arg: "clean", fields: () => { els.capeditinput = { value: "2", validity: { badInput: false } }; } },
    { act: "interval-save", arg: "bugfix", fields: () => { els.intervaleditinput = { value: "300", validity: { badInput: false } }; } },
    { act: "interval-save", arg: "bugfix", fields: () => { els.intervaleditinput = { value: "", validity: { badInput: false } }; } },
    { act: "instances-save", arg: "feature", fields: () => { els.instanceseditinput = { value: "3", validity: { badInput: false } }; } },
    { act: "instructions-save", arg: "clean", fields: () => { els.instructionsedittext = { value: "new text" }; } },
    { act: "quiet-save", arg: "bugfix", fields: () => { els.quieteditinput = { value: "23:00-07:00" }; } },
    {
      act: "model-save", arg: "feature", fields: () => {
        els.modeleditprovider = { value: "" };
        els.modeleditmodel = { value: "gpt-5" };
        els.modeleditthinking = { value: "" };
        els.modeleditbackend = { value: "" };
      },
    },
  ];
}

test("the role drawer's six config editors' recorded asks land through the routed handlers and paint their served messages", async () => {
  const { scope, asks, flashes, els, state } = roleConfigScope();
  const arms = armDrives(els);

  // Pass one: drive each save arm once — the ask is recorded, the reply (an empty document,
  // ignored here) only feeds the flash the record pass discards.
  for (const arm of arms) {
    arm.fields();
    scope.runAct(arm.act, arm.arg);
  }
  assert.deepEqual(asks, [
    { path: "/api/role-cap", body: { role: "clean", maxDailyCostUsd: 2 } },
    { path: "/api/role-cap", body: { role: "clean", maxDailyCostUsd: 2 } },
    { path: "/api/role-interval", body: { role: "bugfix", minRunIntervalSeconds: 300 } },
    { path: "/api/role-interval", body: { role: "bugfix", minRunIntervalSeconds: null } },
    { path: "/api/role-instances", body: { role: "feature", instances: 3 } },
    { path: "/api/role-instructions", body: { role: "clean", text: "new text" } },
    { path: "/api/role-quiet-hours", body: { role: "bugfix", window: "23:00-07:00" } },
    { path: "/api/role-model", body: { role: "feature", provider: "", model: "gpt-5", thinking: "", backend: "" } },
  ]);

  // The roots, seeded the way test/gui-endpoints.test.ts's role-editor pins seed them: the cap
  // root carries the team cap, the model root an override the write replaces, the shared role
  // root bare. The interval clear runs against the shared root after the set, so the dotted
  // key is present and the served message is the "cleared" wording, not the not-set no-op.
  const capRoot = tmpdir();
  writeJsonFile(configPath(capRoot), { maxDailyCostUsd: 25 });
  const roleRoot = tmpdir();
  writeJsonFile(configPath(roleRoot), {});
  const modelRoot = tmpdir();
  writeJsonFile(configPath(modelRoot), { roles: { feature: { model: "old-model" } } });

  // Pass two: feed each recorded body into the very handler the route table names, in ask
  // order, and read back what the client's ask produced.
  const capSet = await serveRole(handleRoleCap, capRoot, asks[0]!.body);
  assert.equal(capSet.captured.status, 200);
  assert.deepEqual(capSet.data, { ok: true, role: "clean", maxDailyCostUsd: 2 });
  const capDisk = readJson(configPath(capRoot)) as { maxDailyCostUsdPerRole: Record<string, unknown> };
  assert.equal(capDisk.maxDailyCostUsdPerRole.clean, 2, "the per-role cap landed on disk");

  // The repeat of the same ask: the cap already in place answers unchanged: true.
  const capRepeat = await serveRole(handleRoleCap, capRoot, asks[1]!.body);
  assert.equal(capRepeat.captured.status, 200);
  assert.deepEqual(capRepeat.data, { ok: true, role: "clean", maxDailyCostUsd: 2, unchanged: true });

  const intervalSet = await serveRole(handleRoleInterval, roleRoot, asks[2]!.body);
  assert.equal(intervalSet.captured.status, 200);
  assert.deepEqual(docFields(intervalSet.data), { ok: true, role: "bugfix", message: "bugfix: min run interval set to 300s" });
  let roleDisk = readJson(configPath(roleRoot)) as RoleDisk;
  assert.equal(roleDisk.roles?.bugfix?.minRunIntervalSeconds, 300, "the interval override landed");

  const intervalClear = await serveRole(handleRoleInterval, roleRoot, asks[3]!.body);
  assert.equal(intervalClear.captured.status, 200);
  assert.deepEqual(docFields(intervalClear.data), { ok: true, role: "bugfix", message: "bugfix: min run interval cleared" });
  roleDisk = readJson(configPath(roleRoot)) as RoleDisk;
  assert.equal(roleDisk.roles?.bugfix?.minRunIntervalSeconds, undefined, "the clear removed the dotted key");

  const instances = await serveRole(handleRoleInstances, roleRoot, asks[4]!.body);
  assert.equal(instances.captured.status, 200);
  assert.deepEqual(docFields(instances.data), { ok: true, role: "feature", message: "feature: instances set to 3" });

  const instructions = await serveRole(handleRoleInstructions, roleRoot, asks[5]!.body);
  assert.equal(instructions.captured.status, 200);
  assert.deepEqual(docFields(instructions.data), { ok: true, role: "clean", message: "clean: instructions saved (8 chars)" });

  const quiet = await serveRole(handleRoleQuietHours, roleRoot, asks[6]!.body);
  assert.equal(quiet.captured.status, 200);
  assert.deepEqual(docFields(quiet.data), { ok: true, role: "bugfix", message: "bugfix: quiet hours set to 23:00-07:00" });

  roleDisk = readJson(configPath(roleRoot)) as RoleDisk;
  assert.equal(roleDisk.roles?.feature?.instances, 3, "the instance count landed");
  assert.equal(roleDisk.roles?.clean?.instructions, "new text", "the instructions landed");
  assert.equal(roleDisk.quietHoursPerRole?.bugfix, "23:00-07:00", "the quiet window landed");

  const model = await serveRole(handleRoleModel, modelRoot, asks[7]!.body);
  assert.equal(model.captured.status, 200);
  assert.deepEqual(docFields(model.data), { ok: true, role: "feature", message: "feature: model updated" });
  const modelDisk = readJson(configPath(modelRoot)) as { roles: Record<string, Record<string, unknown>> };
  assert.deepEqual(modelDisk.roles.feature, { model: "gpt-5" }, "the write replaced old-model and the \"\" fields left no key behind");

  // Pass three: answer each served document itself back into the rig and read the painted
  // flash — the served message verbatim, the cap arm's wording off the served `unchanged`
  // flag, and none of the five fallbacks.
  const served = [
    capSet.data, capRepeat.data, intervalSet.data, intervalClear.data,
    instances.data, instructions.data, quiet.data, model.data,
  ];
  const answered: string[] = [];
  for (let i = 0; i < arms.length; i++) {
    state.reply = served[i];
    arms[i]!.fields();
    scope.runAct(arms[i]!.act, arms[i]!.arg);
    answered.push(flashes[flashes.length - 1]!);
  }
  assert.deepEqual(answered, [
    "Daily cap set to $2",
    "Daily cap unchanged",
    "bugfix: min run interval set to 300s",
    "bugfix: min run interval cleared",
    "feature: instances set to 3",
    "clean: instructions saved (8 chars)",
    "bugfix: quiet hours set to 23:00-07:00",
    "feature: model updated",
  ]);
  for (const fallback of [
    "Min run interval updated", "Instances updated", "Instructions updated",
    "Quiet hours updated", "Model overrides updated",
  ]) {
    assert.ok(!answered.includes(fallback), `the fallback "${fallback}" never paints`);
  }
});
