// The dashboard's payload-to-render seam for the role-enable/role-disable pair — the Settings
// card's Disabled-roles Enable button and the drawer's two-click Disable — the asks the two
// controls actually post, fed into the very handlers the live server routes them to
// (handleRoleEnable and handleRoleDisable, named by src/gui/gui-routes.ts's "POST
// /api/role-enable"/"POST /api/role-disable"), and the documents those handlers serve answered
// back into the flashes the client paints. Each half is pinned in isolation elsewhere — the
// client side against hand-built replies (test/gui-client-settings.test.ts's enableRole pin and
// test/gui-client.test.ts's role-controls pin), the served side against hand-built bodies
// (test/gui-endpoints.test.ts's role-enable/role-disable pins) — so a one-sided shape change
// leaves every suite green while the toggle path degrades: renaming `role` in enableRole's
// postSetting body build, rowAction's disable body build, or readRoleFieldBody's role read posts
// a body the handler answers 400 "role required" on — the enabled key never written, the Enable
// arm's flash collapsing to undefined where the message should be, and the Disable arm falling to
// its "clean: done" fallback; renaming a "/api/role-enable" or "/api/role-disable" path string
// leaves the recorded asks and the route table disagreeing; renaming `message` in
// setRoleEnabled's sendJson (or `message` in serverMessage's read) degrades every flash to the
// fallback or undefined — the endpoints pins deep-equal against their own seeds and the client
// pins answer hand-built literals, so both move with the rename; and the repeat arm's unchanged
// wording is pinned only self-referentially, never off the client's own repeated ask. This file
// reddens instead. It creates no src change and edits no existing file.

import test from "node:test";
import assert from "node:assert/strict";
import type http from "node:http";
import { handleRoleEnable, handleRoleDisable } from "../src/gui/gui-endpoint-commands.js";
import { configPath } from "../src/paths.js";
import { writeJsonFile } from "../src/files/json-files.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { readJson } from "./helpers/json-read.js";
import { SETTINGS_REGIONS, clientScope, settingsStands } from "./helpers/gui-client-scope.js";

/** One recorded ask: the path a control posted and the body it posted. */
interface Ask {
  path: string;
  body: unknown;
}

/** The config's roles map as readJson sees it after the handler's write. */
interface RoleDisk {
  roles?: Record<string, { enabled?: boolean }>;
}

// The serve idiom of test/gui-endpoints.test.ts's role pins: the recorded ask's exact body
// through fakeReq(JSON.stringify(body)) into the handler over captureJson.
function serveToggle(
  handler: (req: http.IncomingMessage, res: http.ServerResponse, root: string) => Promise<void>,
  root: string,
  body: unknown,
) {
  return captureJson((res) => handler(fakeReq(JSON.stringify(body)), res, root));
}

test("the Enable button's and the drawer's Disable asks, the served toggle documents and the painted flashes agree", async () => {
  // The settings rig the enableRole pin of test/gui-client-settings.test.ts builds — the
  // SETTINGS_REGIONS chain handing back enableRole — with the pin's $ stubs for the five card
  // ids, a getJson that counts refetches and answers the empty disabled list, a postJson that
  // records { path, body } and answers the mutable served document, and a showFlash recorder.
  // The reply starts inert: pass one records the asks, the documents arrive from the handler
  // in pass two.
  const flashes: string[] = [];
  const posts: Ask[] = [];
  let refetched = 0;
  const state: { reply: unknown } = { reply: { ok: true, message: "" } };
  const els: Record<string, { innerHTML: string; dataset: Record<string, string> }> = {};
  for (const id of ["settings-view", "retirecard", "settingscard", "doctorbody", "briefcard"]) {
    els[id] = { innerHTML: "", dataset: {} };
  }
  const settings = clientScope<{ enableRole(role: string): Promise<void> }>(
    SETTINGS_REGIONS, ["enableRole"],
    {
      ...settingsStands,
      $: (id: string) => els[id],
      getJson: async () => { refetched++; return { roles: [] }; },
      postJson: async (path: string, body: unknown) => {
        posts.push({ path, body });
        return state.reply;
      },
      showFlash: (msg: string) => void flashes.push(msg),
    },
  );

  // The row-actions rig test/gui-client.test.ts's role-controls pin builds — clientScope over
  // ["format", "err-message", "post-action", "row-actions"] handing back rowAction — with that
  // pin's stands plus the closeDrawer recorder the disable arm's done callback calls (the
  // recorder test/docs-cli-control-actions.test.ts's actionsRig injects).
  const rowFlashes: string[] = [];
  const rowPosts: Ask[] = [];
  const drawerCloses = { n: 0 };
  const row = clientScope<{ rowAction(action: string, role: string, forSeconds?: number): Promise<void> }>(
    ["format", "err-message", "post-action", "row-actions"], ["rowAction"],
    {
      closeMenus: () => {},
      postJson: async (path: string, body: unknown) => {
        rowPosts.push({ path, body });
        return state.reply;
      },
      showFlash: (m: string) => rowFlashes.push(m),
      refresh: () => {},
      rerender: () => {},
      setTarget: () => {},
      focusComposer: () => {},
      setTimeout: () => 0,
      closeDrawer: () => { drawerCloses.n++; },
    },
  );

  // Pass one: drive the two controls and record their asks. The Enable runs twice — the second
  // call is the repeat arm, which pass two serves against the first write already landed.
  await settings.enableRole("improve");
  assert.equal(refetched, 1, "the card refetches so the enabled role drops off");
  await settings.enableRole("improve");
  assert.equal(refetched, 2, "one refetch per call");
  assert.deepEqual(posts, [
    { path: "/api/role-enable", body: { role: "improve" } },
    { path: "/api/role-enable", body: { role: "improve" } },
  ]);

  // The drawer's two-click Disable: the first click arms the slot and posts nothing; the second
  // disarms and posts the ask, its done callback closing the drawer once.
  await row.rowAction("disable", "clean");
  assert.equal(rowPosts.length, 0, "the first click arms and posts nothing");
  await row.rowAction("disable", "clean");
  assert.equal(drawerCloses.n, 1, "the done callback closes the drawer on the posted click");
  assert.deepEqual(rowPosts, [{ path: "/api/role-disable", body: { role: "clean" } }]);

  // Pass two: the shared tmpdir root seeded the way test/gui-endpoints.test.ts's role pins
  // seed them — improve disabled, clean enabled — and each recorded body fed into the very
  // handler the route table names, in ask order, over captureJson.
  const root = tmpdir();
  writeJsonFile(configPath(root), { roles: { improve: { enabled: false }, clean: { enabled: true } } });

  const enableSet = await serveToggle(handleRoleEnable, root, posts[0]!.body);
  assert.equal(enableSet.captured.status, 200);
  assert.deepEqual(enableSet.data, { ok: true, role: "improve", message: "improve: enabled" });
  let disk = readJson<RoleDisk>(configPath(root));
  assert.equal(disk.roles?.improve?.enabled, true, "the enable flipped the key on disk");

  // The repeat of the same ask once the first write landed: setConfigKey answers unchanged and
  // the served message is the "already enabled" wording.
  const enableRepeat = await serveToggle(handleRoleEnable, root, posts[1]!.body);
  assert.equal(enableRepeat.captured.status, 200);
  assert.deepEqual(enableRepeat.data, { ok: true, role: "improve", message: "improve: already enabled" });

  const disable = await serveToggle(handleRoleDisable, root, rowPosts[0]!.body);
  assert.equal(disable.captured.status, 200);
  assert.deepEqual(disable.data, { ok: true, role: "clean", message: "clean: disabled" });
  disk = readJson<RoleDisk>(configPath(root));
  assert.equal(disk.roles?.improve?.enabled, true, "the enable's flip stands");
  assert.equal(disk.roles?.clean?.enabled, false, "the disable flipped the key on disk");

  // Pass three: answer each served document itself back into the rigs' postJson and read the
  // painted flashes — the served messages verbatim, the refetch counter one per Enable call,
  // the closeDrawer recorder once on the Disable arm, and no client fallback wording.
  state.reply = enableSet.data;
  await settings.enableRole("improve");
  assert.equal(refetched, 3, "one refetch per call");
  state.reply = enableRepeat.data;
  await settings.enableRole("improve");
  assert.equal(refetched, 4, "one refetch per call");
  assert.deepEqual(flashes.slice(-2), ["improve: enabled", "improve: already enabled"]);

  rowFlashes.length = 0;
  drawerCloses.n = 0;
  state.reply = disable.data;
  await row.rowAction("disable", "clean");
  await row.rowAction("disable", "clean");
  assert.deepEqual(rowFlashes, ["clean: disabled"]);
  assert.equal(drawerCloses.n, 1, "the closeDrawer recorder fires once on the Disable arm");
  for (const fallback of ["clean: done", "improve: done"]) {
    assert.ok(!rowFlashes.includes(fallback), `the fallback "${fallback}" never paints`);
    assert.ok(!flashes.includes(fallback), `the fallback "${fallback}" never paints`);
  }
});
