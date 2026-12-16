import test from "node:test";
import assert from "node:assert/strict";
import { handleBriefEdit } from "../src/gui/gui-endpoint-commands.js";
import { readBrief } from "../src/brief/brief.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { assertClean, initializedRepo, sh } from "./fixtures/repo-fixtures.js";
import { clientScope } from "./helpers/gui-client-scope.js";

// The Settings view's Brief-card write POST seam, joined both ways: the body saveBrief
// actually records through the settingsScope rig is fed into the very handleBriefEdit the
// live server routes POST /api/brief to (src/gui/gui-routes.ts), and the document that
// handler serves is answered back into a second rig so the painted flash reads the served
// document's own fields. The two halves are each pinned in isolation elsewhere — the
// client's recorded ask against hand-built replies (test/gui-client-settings.test.ts), the
// handler against hand-built bodies (test/gui-endpoints.test.ts,
// test/docs-cli-steer-git.test.ts) — so a one-sided shape change would leave every suite
// green while the card's save path silently degrades: renaming `prompt` in handleBriefEdit's
// requireStringField read (with the endpoint pin updated the way a one-sided change would)
// leaves the card posting { prompt } into a handler reading undefined — every save answers
// 400 and the brief is never replaced — renaming the "/api/brief" path string leaves the
// recorded ask and the route table disagreeing, and renaming `changed`, `committed` or
// `branch` in the handler's sendJson degrades the flashes ("Brief saved" over an unchanged
// brief, a branch never named, "committed to undefined"). This file reddens instead. It
// creates no src change and edits no existing file.

const POSTED = "Steered from the dashboard.";

interface BriefFns {
  saveBrief(form: { querySelector(sel: string): { value: string } }): Promise<void>;
}

// The settingsScope rig of test/gui-client-settings.test.ts, narrowed to saveBrief the way
// test/gui-client-settings-config-write-payload.test.ts's writeScope narrows to saveSetting
// and clearSetting: the same regions, the same confirmSlot/$/getJson({ entries: [] })/
// errorPanel defaults, and the injected postJson that records (or answers) the ask.
// showFlash captures the painted flash; flashError comes from the err-message region itself.
function briefScope(inject: Record<string, unknown> = {}): BriefFns {
  return clientScope<BriefFns>(
    ["panel-build", "err-message", "settings-view", "settings-cards", "format"],
    ["saveBrief"],
    {
      confirmSlot: (_repaint: unknown) => ({ armed: () => false, disarm: () => {}, arm: () => {} }),
      $: () => ({ innerHTML: "", dataset: {} }),
      getJson: async () => ({ entries: [] }),
      errorPanel: (title: string) => title,
      ...inject,
    },
  );
}

// The serve idiom of test/gui-endpoints.test.ts's POST /api/brief pin: the recorded ask's
// exact body through fakeReq(JSON.stringify(body)) into the handler over captureJson.
function serveBrief(root: string, body: unknown) {
  return captureJson((res) => handleBriefEdit(fakeReq(JSON.stringify(body)), res, root));
}

// Drive the Brief card's Save through the rig and hand back the ask it posted. This half
// asserts the ask, not the flash: the rig's postJson answers an empty object and showFlash
// is a no-op, so the served document only matters once it is fed through the handler and back.
async function recordedSave(typed: string): Promise<{ path: string; body: unknown }> {
  const asks: Array<{ path: string; body: unknown }> = [];
  const { saveBrief } = briefScope({
    postJson: async (path: string, body: unknown) => {
      asks.push({ path, body });
      return {};
    },
    showFlash: () => {},
  });
  await saveBrief({ querySelector: () => ({ value: typed }) });
  assert.equal(asks.length, 1, "one ask per Save");
  return asks[0]!;
}

test("saveBrief's recorded ask lands the posted prompt on disk through handleBriefEdit", async () => {
  const root = await initializedRepo();
  const ask = await recordedSave(POSTED);
  assert.equal(ask.path, "/api/brief");
  assert.deepEqual(ask.body, { prompt: POSTED });
  const served = await serveBrief(root, ask.body);
  assert.equal(served.captured.status, 200);
  assert.deepEqual(served.data, { file: "README.md", changed: true, committed: true, branch: "main" });
  // The filing the client's ask produced lands on disk: README.md's prompt block carries the
  // posted text, the one commit names the operator subject, and the tree is clean.
  assert.deepEqual(readBrief(root), { file: "README.md", prompt: POSTED });
  assert.equal(sh(root, "git", "log", "-1", "--format=%s"), "tumwater(operator): Edit brief");
  const subjects = sh(root, "git", "log", "--format=%s").split("\n").filter(Boolean);
  assert.equal(
    subjects.filter((s) => s === "tumwater(operator): Edit brief").length,
    1,
    "exactly one Edit brief commit on the branch",
  );
  assertClean(root);
});

test("the same prompt served again is the no-op with HEAD unmoved", async () => {
  const root = await initializedRepo();
  const ask = await recordedSave(POSTED);
  const first = await serveBrief(root, ask.body);
  assert.equal(first.captured.status, 200);
  const head = () => sh(root, "git", "rev-parse", "HEAD");
  const after = head();
  const repeat = await serveBrief(root, ask.body);
  assert.equal(repeat.captured.status, 200);
  assert.deepEqual(repeat.data, { file: "README.md", changed: false, committed: false, branch: null });
  assert.equal(head(), after);
});

test("the served document answered back into the rig paints the flashes from its own fields", async () => {
  const root = await initializedRepo();
  const ask = await recordedSave(POSTED);
  const served = await serveBrief(root, ask.body);
  assert.equal(served.captured.status, 200);
  // The queue is the handler's own served document and its two spreads — the flash wording
  // is pinned to the served document's fields, never a hand-built reply.
  const doc = served.data as { file: string; changed: boolean; committed: boolean; branch: string | null };
  const queue = [doc, { ...doc, changed: false }, { ...doc, committed: false }];
  const flashes: string[] = [];
  const { saveBrief } = briefScope({
    postJson: async () => queue.shift()!,
    showFlash: (msg: string) => void flashes.push(msg),
  });
  await saveBrief({ querySelector: () => ({ value: POSTED }) });
  await saveBrief({ querySelector: () => ({ value: POSTED }) });
  await saveBrief({ querySelector: () => ({ value: POSTED }) });
  assert.deepEqual(flashes, ["Brief saved (committed to main)", "Brief unchanged", "Brief saved"]);
});
