import test from "node:test";
import assert from "node:assert/strict";
import { handleConfigSet, handleConfigUnset } from "../src/gui/gui-endpoint-commands.js";
import { writeJsonFile } from "../src/files/json-files.js";
import { configPath } from "../src/paths.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { readJson } from "./helpers/json-read.js";
import { clientScope } from "./helpers/gui-client-scope.js";

// The Settings view's config-write POST seam, joined both ways: the body saveSetting and
// clearSetting actually record through the settingsScope rig is fed into the very
// handleConfigSet/handleConfigUnset the live server routes POST /api/config-set and
// POST /api/config-unset to (src/gui/gui-routes.ts), and the documents those handlers serve
// are answered back into a second rig so the painted flash reads the served document's own
// fields. The two halves are each pinned in isolation elsewhere — the client's recorded asks
// against hand-built replies (test/gui-client-settings.test.ts), the handlers against their
// own seeds (test/gui-endpoints.test.ts) — so a one-sided shape change would leave every
// suite green while the Settings view's write path silently degrades: renaming `value` in
// handleConfigSet's parse leaves the client posting into a handler reading undefined (every
// Save answers 400 and writes nothing), renaming `oldValue` in handleConfigUnset's reply
// degrades every retraction flash to the no-op wording, renaming the unchanged flag paints
// "Saved" where the operator should see "already that value — nothing saved", and renaming
// either path string leaves the recorded ask and the route table disagreeing. This file
// reddens instead. It creates no src change and edits no existing file.

interface WriteFns {
  saveSetting(form: { dataset: Record<string, string>; querySelector(sel: string): { value: string } }): Promise<void>;
  clearSetting(form: { dataset: Record<string, string> }): Promise<void>;
}

// The settingsScope rig of test/gui-client-settings.test.ts, narrowed to the two POST names:
// the same regions, the same confirmSlot/$/getJson({ entries: [] })/errorPanel defaults, and
// the injected postJson that records (or answers) the ask. showFlash captures the painted
// flash; the Save/Clear refetches (fetchConfigDiff, fetchSettings) run against the defaults.
function writeScope(inject: Record<string, unknown> = {}): WriteFns {
  return clientScope<WriteFns>(
    ["panel-build", "err-message", "settings-view", "settings-cards", "format"],
    ["saveSetting", "clearSetting"],
    {
      confirmSlot: (_repaint: unknown) => ({ armed: () => false, disarm: () => {}, arm: () => {} }),
      $: () => ({ innerHTML: "", dataset: {} }),
      getJson: async () => ({ entries: [] }),
      errorPanel: (title: string) => title,
      ...inject,
    },
  );
}

// The serveConfigSet/serveConfigUnset idiom of test/gui-endpoints.test.ts: the recorded ask's
// exact body through fakeReq(JSON.stringify(body)) into the handler over captureJson.
function serveConfigSet(root: string, body: unknown) {
  return captureJson((res) => handleConfigSet(fakeReq(JSON.stringify(body)), res, root));
}

function serveConfigUnset(root: string, body: unknown) {
  return captureJson((res) => handleConfigUnset(fakeReq(JSON.stringify(body)), res, root));
}

// Drive one row's Save through the rig and hand back the ask it posted. This half asserts
// the ask, not the flash: the rig's postJson answers an empty object and showFlash is a
// no-op, so the served document only matters once it is fed through the handler and back.
async function recordedSave(key: string, typed: string): Promise<{ path: string; body: unknown }> {
  const asks: Array<{ path: string; body: unknown }> = [];
  const { saveSetting } = writeScope({
    postJson: async (path: string, body: unknown) => {
      asks.push({ path, body });
      return {};
    },
    showFlash: () => {},
  });
  await saveSetting({ dataset: { key }, querySelector: () => ({ value: typed }) });
  assert.equal(asks.length, 1, "one ask per Save");
  return asks[0]!;
}

test("saveSetting's recorded asks land their coerced values on disk through handleConfigSet", async () => {
  // The string key: the field's text rides the ask as the literal string.
  const modelRoot = tmpdir();
  writeJsonFile(configPath(modelRoot), { model: "gpt-4" });
  const modelAsk = await recordedSave("model", "gpt-5");
  assert.equal(modelAsk.path, "/api/config-set");
  assert.deepEqual(modelAsk.body, { key: "model", value: "gpt-5" });
  const modelSet = await serveConfigSet(modelRoot, modelAsk.body);
  assert.equal(modelSet.captured.status, 200);
  assert.deepEqual(modelSet.data, { ok: true, key: "model", value: "gpt-5", oldValue: "gpt-4" });
  // The write the client's ask produced lands on disk — the coerced value, not the text.
  const modelDisk = readJson(configPath(modelRoot)) as Record<string, unknown>;
  assert.equal(modelDisk.model, "gpt-5");

  // The numeric row: the browser's JSON.parse turns "12.50" into the number 12.5 before the ask.
  const capRoot = tmpdir();
  writeJsonFile(configPath(capRoot), { maxDailyCostUsd: 25 });
  const capAsk = await recordedSave("maxDailyCostUsd", "12.50");
  assert.equal(capAsk.path, "/api/config-set");
  assert.deepEqual(capAsk.body, { key: "maxDailyCostUsd", value: 12.5 });
  const capSet = await serveConfigSet(capRoot, capAsk.body);
  assert.equal(capSet.captured.status, 200);
  assert.deepEqual(capSet.data, { ok: true, key: "maxDailyCostUsd", value: 12.5, oldValue: 25 });
  const capDisk = readJson(configPath(capRoot)) as Record<string, unknown>;
  assert.equal(capDisk.maxDailyCostUsd, 12.5);

  // The dotted key: instances 3 lands under roles.feature in the file.
  const instRoot = tmpdir();
  writeJsonFile(configPath(instRoot), {});
  const instAsk = await recordedSave("roles.feature.instances", "3");
  assert.equal(instAsk.path, "/api/config-set");
  assert.deepEqual(instAsk.body, { key: "roles.feature.instances", value: 3 });
  const instSet = await serveConfigSet(instRoot, instAsk.body);
  assert.equal(instSet.captured.status, 200);
  // The file never held the key, so the served document omits oldValue — the shape the
  // endpoint pin (test/gui-endpoints.test.ts's instance-count round-trip) already proves.
  assert.deepEqual(instSet.data, { ok: true, key: "roles.feature.instances", value: 3 });
  const instDisk = readJson(configPath(instRoot)) as Record<string, unknown>;
  const roles = instDisk.roles as Record<string, Record<string, unknown>> | undefined;
  assert.equal(roles?.feature?.instances, 3);
});

test("the unchanged repeat's served flag flashes the no-op wording from the served document", async () => {
  const root = tmpdir();
  writeJsonFile(configPath(root), { model: "gpt-4" });
  const ask = await recordedSave("model", "gpt-5");
  // The first serve writes the new value; the repeat of the same ask is the no-op.
  const first = await serveConfigSet(root, ask.body);
  assert.equal(first.captured.status, 200);
  const repeat = await serveConfigSet(root, ask.body);
  assert.equal(repeat.captured.status, 200);
  assert.deepEqual(repeat.data, { ok: true, key: "model", value: "gpt-5", oldValue: "gpt-5", unchanged: true });
  // The served document answered back into a second rig's postJson paints the no-op wording —
  // read from the served document's own unchanged flag, never a hand-built reply.
  const flashes: string[] = [];
  const { saveSetting } = writeScope({
    postJson: async () => repeat.data,
    showFlash: (msg: string) => void flashes.push(msg),
  });
  await saveSetting({ dataset: { key: "model" }, querySelector: () => ({ value: "gpt-5" }) });
  assert.deepEqual(flashes, ["model is already that value — nothing saved"]);
});

test("clearSetting's recorded ask removes the key and the served oldValue paints the retraction", async () => {
  const root = tmpdir();
  writeJsonFile(configPath(root), { model: "old-model" });
  const asks: Array<{ path: string; body: unknown }> = [];
  const { clearSetting } = writeScope({
    postJson: async (path: string, body: unknown) => {
      asks.push({ path, body });
      return {};
    },
    showFlash: () => {},
  });
  await clearSetting({ dataset: { key: "model" } });
  assert.equal(asks.length, 1, "one ask per Clear");
  const ask = asks[0]!;
  assert.equal(ask.path, "/api/config-unset");
  assert.deepEqual(ask.body, { key: "model" });
  const served = await serveConfigUnset(root, ask.body);
  assert.equal(served.captured.status, 200);
  assert.deepEqual(served.data, { ok: true, key: "model", oldValue: "old-model" });
  // The unset removes the key from the file.
  const onDisk = readJson(configPath(root)) as Record<string, unknown>;
  assert.equal("model" in onDisk, false);
  // The served document answered back into a second rig's postJson paints the retraction —
  // read from the served document's own oldValue, never a hand-built reply.
  const flashes: string[] = [];
  const { clearSetting: answerClear } = writeScope({
    postJson: async () => served.data,
    showFlash: (msg: string) => void flashes.push(msg),
  });
  await answerClear({ dataset: { key: "model" } });
  assert.deepEqual(flashes, ['Unset model (was "old-model")']);
});
